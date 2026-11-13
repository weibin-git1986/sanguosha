/**
 * 场上局势规则表（双端共享）
 *
 * 设计原则：
 * - 基于 gameState 快照判断场上局势，返回卡牌价值修饰器
 * - 修饰器格式与技能钩子一致：{ playBonus?, keepBonus?, clampMin?, clampMax?, reason }
 * - 表中尽量用 playBonus/keepBonus，少用 clamp（clamp 主要留给技能钩子和前置依赖）
 * - 当前回合玩家状态从 gameState.currentPlayer 读取（shaUsed/jiuUsed）
 * - 敌友判断从 context.enemies/context.allies 读取（由 AIBrain 调用时注入）
 *
 * 规则结构：
 *   {
 *     id: 规则 ID,
 *     cardKey: 适用卡牌 key（'sha'/'jiu'/'nanman' 等，或 '*' 表示通配）,
 *     condition: (gameState, owner, context) => boolean,
 *     modifier: (gameState, owner, context) => 修饰器对象,
 *     priority: 优先级（数字越大越先匹配，默认 0）
 *   }
 *
 * 应用方式：
 * - 遍历所有规则，对每张卡牌收集所有满足 condition 的规则返回的修饰器
 * - 多条规则修饰器叠加（加法累加，clamp 取最值）
 * - 与技能修饰器并行收集，统一在 SkillRegistry.evaluateCardWithModifiers 中合并
 *
 * 敌友判断说明：
 * - context.enemies: Player[] 敌方玩家列表（由 AIBrain.getEnemies 注入）
 * - context.allies: Player[] 友方玩家列表（由 AIBrain.getAllies 注入）
 * - 如果 context 中没有 enemies/allies（非 AI 场景），相关规则降级处理
 */
(function() {
    'use strict';

    // 引用 CLAMP_PRESETS（与 card_values.js 同源，此处重新定义避免循环依赖）
    const CLAMP_PRESETS = Object.freeze({
        MUST_PLAY: 3.0,
        STRONGLY_RECOMMEND: 2.5,
        ENSURE_MEDIUM: 1.5,
        AVOID: 0.3,
        BAN: 0.1
    });

    // 复用公共基础设施：shared/chain_damage_evaluator.js
    // 属性伤害铁索连环传导评估器，提供横置角色按阵营统计的统一接口
    const CHAIN_DAMAGE_EVALUATOR = (typeof module !== 'undefined' && module.exports)
        ? require('./chain_damage_evaluator.js')
        : (typeof window !== 'undefined' && window.CHAIN_DAMAGE_EVALUATOR) || {};

    // B10 修复2/3（2026-07-22）：注入卡牌价值表，用于装备替换成本计算
    // 复用 target_rules.js 同款注入模式（避免硬编码装备价值）
    const __CARD_TABLE = (typeof window !== 'undefined' && window.CARD_TABLE)
        || (typeof module !== 'undefined' && module.exports && require('./card_values.js').CARD_TABLE)
        || {};

    /**
     * 统计场上横置角色按阵营分布（复用公共函数）
     * 友方横置包含使用者自身（自身横置时同样被属性杀传导）。
     * @param {Player} owner - 卡牌持有者
     * @param {object} context - 评估上下文（含 context.allies / context.enemies）
     * @returns {{ ally: number, enemy: number }}
     */
    function countChainedBySide(owner, context) {
        if (!owner) return { ally: 0, enemy: 0 };
        const allies = context?.allies;
        const enemies = context?.enemies;
        if (!allies || !enemies) return { ally: 0, enemy: 0 };
        if (CHAIN_DAMAGE_EVALUATOR.countChainedBySide) {
            const players = [...allies, ...enemies];
            const enemyIds = new Set(enemies.map(e => e.id));
            const isEnemyFn = (src, tgt) => enemyIds.has(tgt.id);
            return CHAIN_DAMAGE_EVALUATOR.countChainedBySide(owner, players, isEnemyFn);
        }
        // 兜底（公共函数未加载时）：原内联实现
        return {
            ally: (owner.chained ? 1 : 0) + allies.filter(a => !a.isDead && a.chained).length,
            enemy: enemies.filter(e => !e.isDead && e.chained).length
        };
    }

    /**
     * 场上局势规则表
     *
     * condition 参数说明：
     * - gameState: GameEngine.getGameState() 返回的快照
     *   - gameState.currentPlayer: { id, shaUsed, jiuUsed }（当前回合玩家状态）
     *   - gameState.players: 所有玩家序列化状态
     *   - gameState.phase: 当前阶段
     * - owner: 卡牌持有者（真实 Player 对象）
     * - context: 评估上下文
     *   - context.scenario: 场景（'self_use'/'self_discard'/'self_keep'/'self_anti_waste' 等）
     *   - context.card: 当前评估的卡牌对象
     *   - context.enemies: 敌方玩家列表（由 AIBrain 注入，可能不存在）
     *   - context.allies: 友方玩家列表（由 AIBrain 注入，可能不存在）
     *
     * 注意：shaUsed/jiuUsed 仅对当前回合玩家有意义，非当前回合玩家不受此约束
     */
    const CONTEXT_RULES = [
        // ===== 酒+可击杀目标提权 =====
        // 当前回合玩家有杀、能出杀、且有可击杀目标（1血敌人）时，酒价值提升
        // "能出杀" = 未出过杀（或多杀能力可豁免）
        // 注意：杀是总称，包含普通杀/火杀/雷杀
        {
            id: 'jiu_with_killable_target',
            cardKey: 'jiu',
            priority: 5,
            condition: (gameState, owner, context) => {
                if (!gameState?.currentPlayer || !owner) return false;
                if (gameState.currentPlayer.id !== owner.id) return false;
                // 检查能否出杀：未出过杀，或有多杀能力（诸葛连弩/咆哮等）
                if (gameState.currentPlayer.shaUsed > 0) {
                    const hasMultiSha = owner.hasEquipment?.('zhuge') ||
                        owner.equipments?.weapon?.key === 'zhuge';
                    if (!hasMultiSha) return false;
                }
                // 手牌有杀
                const hasSha = owner.handCards.some(c => c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha');
                if (!hasSha) return false;
                // 存在 1 血敌人
                const enemies = context?.enemies;
                if (enemies) {
                    return enemies.some(p => !p.isDead && p.hp <= 1);
                }
                // 降级：无 enemies 时用 gameState.players 简单判断
                return gameState.players.some(p =>
                    p.id !== owner.id && !p.isDead && p.hp <= 1
                );
            },
            modifier: () => ({ playBonus: 1.5, reason: 'jiu_with_killable_target' })
        },

        // ===== 酒满血降权 =====
        // 官方规则：酒用于回血时需 HP < maxHp；满血时酒仅可作为杀的增强使用
        // AI 决策：满血时大幅降低酒的出牌适用度（playFit 1.1 - 0.8 = 0.3，AVOID 级别）
        // 与 jiu_with_killable_target 规则叠加：
        //   - 满血 + 无击杀目标/无杀：0.3（几乎不出，避免满血浪费酒）
        //   - 满血 + 有击杀目标且有杀：0.3 + 1.5 = 1.8（仍可用于杀增强）
        {
            id: 'jiu_full_hp_devalue',
            cardKey: 'jiu',
            priority: 3,
            condition: (gameState, owner, context) => {
                if (!owner) return false;
                // 满血判定：HP 达到上限时酒无法回血，仅剩杀增强用途
                return owner.hp >= owner.maxHp;
            },
            modifier: () => ({ playBonus: -0.8, reason: 'jiu_full_hp_devalue' })
        },

        // ===== 桃满血降权（与 jiu_full_hp_devalue 对称，修复 Bug 12 时新增）=====
        // 官方规则：桃仅在 HP < maxHp 时可使用（满体力时无效果）
        // 防御性双保险：
        //   - 主拦截：GameEngine.canUseCard 通过 CARD_TABLE.tao.requiresHpLtMax 硬性拦截
        //   - 辅助规则：本规则在 AI 评估阶段再次降权，确保即使拦截被绕过也不会选中满血用桃
        //   - 规则对称：与 jiu_full_hp_devalue 保持配置对称（酒/桃同属回血类基本牌）
        {
            id: 'tao_full_hp_devalue',
            cardKey: 'tao',
            priority: 3,
            condition: (gameState, owner, context) => {
                if (!owner) return false;
                return owner.hp >= owner.maxHp;
            },
            modifier: () => ({ playBonus: -2.0, reason: 'tao_full_hp_no_effect' })
        },

        // ===== AOE 伤害类锦囊（考虑友军误伤）=====
        // 敌方低血目标多于友军低血目标时，AOE 伤害锦囊提权
        // 净收益 = 敌方低血(≤2)数 - 友军低血(≤2)数，>0 时按净收益提权
        {
            id: 'aoe_enemy_low_hp',
            cardKey: '*',  // 通配，需在 condition 中精确判断卡牌
            priority: 5,
            condition: (gameState, owner, context) => {
                if (!gameState || !owner || !context?.card) return false;
                const cardKey = context.card.key;
                if (cardKey !== 'nanman' && cardKey !== 'wanjian') return false;
                const enemies = context?.enemies;
                const allies = context?.allies;
                if (enemies && allies) {
                    const enemyLow = enemies.filter(p => !p.isDead && p.hp <= 2).length;
                    const allyLow = allies.filter(p => !p.isDead && p.hp <= 2).length;
                    return enemyLow > allyLow;
                }
                // 降级：无 enemies/allies 时只看敌方
                const players = gameState.players;
                if (!Array.isArray(players)) return false;
                return players.some(p =>
                    p.id !== owner.id && !p.isDead && p.hp <= 2
                );
            },
            modifier: (gameState, owner, context) => {
                const enemies = context?.enemies;
                const allies = context?.allies;
                if (enemies && allies) {
                    const enemyLow = enemies.filter(p => !p.isDead && p.hp <= 2).length;
                    const allyLow = allies.filter(p => !p.isDead && p.hp <= 2).length;
                    return { playBonus: enemyLow - allyLow, reason: 'aoe_enemy_low_hp' };
                }
                return { playBonus: 1.0, reason: 'aoe_enemy_low_hp' };
            }
        },

        // ===== 桃的留存价值（分档）=====
        // hp≤1 时留存价值更高（保命），hp≤2 时留存价值中等
        {
            id: 'tao_low_hp_keep',
            cardKey: 'tao',
            priority: 5,
            condition: (gameState, owner, context) => {
                if (!owner) return false;
                return owner.hp <= 1;
            },
            modifier: () => ({ keepBonus: 1.5, reason: 'tao_critical_hp_keep' })
        },
        {
            id: 'tao_low_hp_keep_2',
            cardKey: 'tao',
            priority: 4,
            condition: (gameState, owner, context) => {
                if (!owner) return false;
                return owner.hp === 2;
            },
            modifier: () => ({ keepBonus: 1.0, reason: 'tao_low_hp_keep' })
        },

        // B20（2026-07-22）：低血量桃自补提权（playBonus）
        // 原问题：低血量时仅有 keepBonus（留存），缺少 playBonus（使用）
        //   → AI 在 hp=1-2 时可能留桃不用，错过自补时机
        // 修复：hp≤2 且非满血时增加 playBonus，让 AI 更积极自补
        //   hp=1 时 +2.0（紧急自补），hp=2 时 +1.0（适度自补）
        {
            id: 'tao_low_hp_self_heal',
            cardKey: 'tao',
            priority: 5,
            condition: (gameState, owner, context) => {
                if (!owner) return false;
                return owner.hp <= 2 && owner.hp < owner.maxHp;
            },
            modifier: (gameState, owner) => {
                const bonus = owner.hp <= 1 ? 2.0 : 1.0;
                return { playBonus: bonus, reason: 'tao_low_hp_self_heal' };
            }
        },

        // ===== 闪的留存价值（分档）=====
        // hp≤1 时留存价值更高（保命），hp≤2 时留存价值中等
        {
            id: 'shan_critical_hp_keep',
            cardKey: 'shan',
            priority: 5,
            condition: (gameState, owner, context) => {
                if (!owner) return false;
                return owner.hp <= 1;
            },
            modifier: () => ({ keepBonus: 1.2, reason: 'shan_critical_hp_keep' })
        },
        {
            id: 'shan_low_hp_keep',
            cardKey: 'shan',
            priority: 3,
            condition: (gameState, owner, context) => {
                if (!owner) return false;
                return owner.hp === 2;
            },
            modifier: () => ({ keepBonus: 0.8, reason: 'shan_low_hp_keep' })
        },

        // ===== 桃身份感知规则 =====

        // P1: 忠臣自身HP < 主公HP → 先保自己
        {
            id: 'tao_loyalist_self_lower_than_lord',
            cardKey: 'tao',
            condition: (gameState, owner, context) => {
                if (!owner || owner.role !== 'loyalist') return false;
                const lord = context?.lordPlayer;
                return lord && !lord.isDead && owner.hp < lord.hp;
            },
            modifier: () => ({ playBonus: 1.2, keepBonus: -0.3, reason: 'tao_self_lower_than_lord' })
        },

        // P2: 忠臣 + 主公HP=1 → 留桃救主
        {
            id: 'tao_loyalist_lord_hp1',
            cardKey: 'tao',
            condition: (gameState, owner, context) => {
                if (!owner || owner.role !== 'loyalist') return false;
                const lord = context?.lordPlayer;
                return lord && !lord.isDead && lord.hp === 1;
            },
            modifier: () => ({ playBonus: -0.5, keepBonus: 1.5, reason: 'tao_lord_hp1' })
        },

        // P3: 忠臣 + 主公HP=2 → 适度留桃
        {
            id: 'tao_loyalist_lord_hp2',
            cardKey: 'tao',
            condition: (gameState, owner, context) => {
                if (!owner || owner.role !== 'loyalist') return false;
                const lord = context?.lordPlayer;
                return lord && !lord.isDead && lord.hp === 2;
            },
            modifier: () => ({ playBonus: -0.3, keepBonus: 0.7, reason: 'tao_lord_hp2' })
        },

        // P4: 队友HP≤1 + 自身HP≥2 + 非内奸 → 留桃救队友
        {
            id: 'tao_ally_critical_hp_keep',
            cardKey: 'tao',
            condition: (gameState, owner, context) => {
                if (!owner) return false;
                if (owner.role === 'traitor') return false;
                if (owner.hp < 2) return false;
                const allies = context?.allies;
                if (!allies || !Array.isArray(allies)) return false;
                return allies.some(a => !a.isDead && a.hp <= 1);
            },
            modifier: () => ({ playBonus: -0.4, keepBonus: 1.0, reason: 'tao_ally_critical_hp' })
        },

        // P5: 内奸 + 主公HP=1 → 留桃
        // 仅在存在第三方势力 + 主忠方手牌紧缺时生效
        // 手牌紧缺判定：主公手牌数 + 所有存活的忠臣手牌数 ≤ 主忠总人数
        // 此条件自然覆盖 1v1 场景（仅主公存活时 = 主公手牌数 ≤ 1）
        {
            id: 'tao_traitor_lord_critical',
            cardKey: 'tao',
            condition: (gameState, owner, context) => {
                if (!owner || owner.role !== 'traitor') return false;
                const lord = context?.lordPlayer;
                if (!lord || lord.isDead || lord.hp !== 1) return false;
                const players = gameState?.players;
                if (!Array.isArray(players)) return false;
                const alive = players.filter(p => !p.isDead);
                const loyalistPlayers = alive.filter(p => p.role === 'loyalist');
                const totalHand = lord.handCards?.length || 0
                    + loyalistPlayers.reduce((s, p) => s + (p.handCards?.length || 0), 0);
                const totalCount = 1 + loyalistPlayers.length;
                return totalHand <= totalCount;
            },
            modifier: () => ({ playBonus: -0.5, keepBonus: 1.0, reason: 'tao_traitor_lord_critical' })
        },

        // ===== 桃园结义规则（Bug 6，2026-07-25）=====
        // 用户需求：当没有其他队友时，大幅提高桃园结义适用度
        // 场景：1v1 / 内奸后期 / 主公孤军奋战 等无队友局面
        //   桃园结义对全场回血，无队友时 mostly 给自己回血（敌方也回血但相对净收益仍正）
        //   无队友时玩家通常处于劣势，需要积极使用桃园结义保命
        //   有队友时由 AOE 净收益评估自动计算（友方回血-敌方回血）
        // 复用：context.allies（由 AIBrain.getAllies 注入，不含自己）
        //   allies 为空数组或长度为 0 视为"无队友"
        //   allies 未注入（undefined，非 AI 场景）跳过此规则避免误判
        {
            id: 'taoyuan_no_ally_boost',
            cardKey: 'taoyuan',
            priority: 8,
            condition: (gameState, owner, context) => {
                if (!owner) return false;
                const allies = context?.allies;
                if (!Array.isArray(allies)) return false;  // 未注入时跳过
                return allies.filter(a => !a.isDead).length === 0;
            },
            modifier: () => ({ playBonus: 1.5, keepBonus: 0.8, reason: 'taoyuan_no_ally_boost' })
        },

        // ===== 闪电规则（Bug 11，2026-07-25 + H6优化 2026-07-27 + Bug 2 调整 2026-07-31）=====
        // 用户需求：正常情况下当己方优势局才不使用闪电，否则的话都会提高闪电的适用度
        // 战略逻辑：闪电是随机性延时锦囊，平均分配伤害但方差大
        //   - 队友数 < 敌方数时（劣势）：闪电的不确定性更有利于弱势方，提权较高
        //   - 队友数 = 敌方数时（均势）：闪电的随机性可打破僵局，提权使其易被使用
        //   - 闪电可视为"以小博大"的战略牌：劣势/均势方期待随机性带来转机
        //   - 优势方应避免闪电（不确定性会损失优势）
        // 复用：context.allies + context.enemies（由 AIBrain 注入）
        //   不含自己的 allies 数量 <= enemies 数量时触发
        //   未注入 allies/enemies 时跳过（非 AI 场景）
        // 注：闪电基础 playFit=0.5 + keepFit=0.5 均较低，此规则通过 playBonus 提升
        //   Bug 2 调整（2026-07-31）：原提权幅度不足以让均势局使用闪电
        //     （均势 +0.3 → finalFit=0.8 < MIN_CARD_PLAY_FIT=1.0，仍被过滤）。
        //     现提权幅度确保均势局 finalFit >= 1.2（易被使用），劣势局更高。
        //     优势局规则不触发（finalFit=0.5 < 1.0，不使用）。
        {
            id: 'shandian_fewer_allies_boost',
            cardKey: 'shandian',
            priority: 7,
            condition: (gameState, owner, context) => {
                if (!owner) return false;
                const allies = context?.allies;
                const enemies = context?.enemies;
                if (!Array.isArray(allies) || !Array.isArray(enemies)) return false;
                const aliveAllies = allies.filter(a => !a.isDead).length;
                const aliveEnemies = enemies.filter(e => !e.isDead).length;
                // H6 优化（2026-07-27）：覆盖均势局（aliveAllies === aliveEnemies）
                return aliveAllies <= aliveEnemies;
            },
            modifier: (gameState, owner, context) => {
                const allies = context?.allies || [];
                const enemies = context?.enemies || [];
                const aliveAllies = allies.filter(a => !a.isDead).length;
                const aliveEnemies = enemies.filter(e => !e.isDead).length;
                const diff = aliveEnemies - aliveAllies;
                // Bug 2 调整（2026-07-31）：提权幅度确保均势/劣势局 finalFit >= 1.2
                //   - 均势局（diff=0）：+0.7 → finalFit=1.2（易被使用，打破僵局）
                //   - 劣势 1（diff=1）：+1.0 → finalFit=1.5
                //   - 劣势 2（diff=2）：+1.3 → finalFit=1.8
                //   - 劣势 ≥3（diff≥3）：+1.6（上限）→ finalFit=2.1
                if (diff === 0) {
                    return { playBonus: 0.7, keepBonus: 0.3, reason: 'shandian_balanced_boost' };
                }
                // 劣势局：差距越大提权越高
                const bonus = Math.min(0.7 + diff * 0.3, 1.6);
                return { playBonus: bonus, keepBonus: bonus * 0.5, reason: 'shandian_fewer_allies_boost' };
            }
        },

        // ===== AOE 内奸规则 =====

        // P6: 内奸 + 主公安全(hp>1) → AOE 意愿提高
        {
            id: 'aoe_traitor_lord_safe',
            cardKey: '*',
            condition: (gameState, owner, context) => {
                if (!owner || owner.role !== 'traitor') return false;
                const card = context?.card;
                if (!card || (card.key !== 'nanman' && card.key !== 'wanjian')) return false;
                const lord = context?.lordPlayer;
                return !lord || lord.isDead || lord.hp > 1;
            },
            modifier: () => ({ playBonus: 0.6, reason: 'aoe_traitor_safe' })
        },

        // P7: 内奸 + 主公危险(hp≤1) → AOE 完全压制
        {
            id: 'aoe_traitor_lord_unsafe',
            cardKey: '*',
            condition: (gameState, owner, context) => {
                if (!owner || owner.role !== 'traitor') return false;
                const card = context?.card;
                if (!card || (card.key !== 'nanman' && card.key !== 'wanjian')) return false;
                const lord = context?.lordPlayer;
                return lord && !lord.isDead && lord.hp <= 1;
            },
            modifier: () => ({ clampMax: CLAMP_PRESETS.AVOID, reason: 'aoe_traitor_unsafe' })
        },

        // ===== 决斗（juedou）规则 =====
        // 官方规则对齐（2026-07-14 用户纠正）：
        //   AI 在自己无杀时也可以发动决斗，规则上允许。
        //   只不过无杀时拼杀必败，应通过降低意愿来体现，而不是直接禁止。
        //   对方手牌多时也降低意愿（拼杀不利）。
        //   注：硬性禁止（clampMax=BAN）违反规则 —— 决斗允许无杀者发动。
        //   注：决斗与杀的组合关系已由 card_synergy.js 的 juedou_synergy_sha 规则处理
        //   （手牌有杀时决斗价值提升 playBonus: 0.3），此处不再重复定义。

        // ===== 火攻（huogong）手牌数优势提权 =====
        // 对齐 AIBrain.evaluateHuogong 的手牌数渐进倍率逻辑（≥6 ×1.6，≥4 ×1.3，≥3 ×1.1）
        //   （2026-07-23 移除回退路径后补充，避免智能决策引擎丢失此维度）
        // 语义：火攻需展示手牌一张并弃置，手牌多时选择空间大、博弈更优
        //   手牌≥6 → playBonus +0.5（对应回退路径 ×1.6 的优势增量）
        //   手牌≥4 → playBonus +0.3（对应 ×1.3 的优势增量）
        //   手牌≥3 → playBonus +0.1（对应 ×1.1 的轻微优势）
        // 注：花色覆盖不足的降权已由 card_synergy.js 的火攻分档降权规则处理
        //   - huogong_suit_coverage_critical（花色≤1, -1.5）
        //   - huogong_suit_coverage_low（花色=2, -0.8）
        //   - 花色≥3 不降权（命中率≥58%）
        // 注：火攻目标的铁索传导风险已由 target_rules.js 的 huogong_chain_* 规则处理
        {
            id: 'huogong_hand_count_bonus',
            cardKey: 'huogong',
            priority: 5,
            condition: (gameState, owner, context) => {
                if (!owner?.handCards) return false;
                return owner.handCards.length >= 6;
            },
            modifier: () => ({ playBonus: 0.5, reason: 'huogong_hand_count_ge6' })
        },
        {
            id: 'huogong_hand_count_bonus_mid',
            cardKey: 'huogong',
            priority: 4,
            condition: (gameState, owner, context) => {
                if (!owner?.handCards) return false;
                const n = owner.handCards.length;
                return n >= 4 && n < 6;
            },
            modifier: () => ({ playBonus: 0.3, reason: 'huogong_hand_count_ge4' })
        },
        {
            id: 'huogong_hand_count_bonus_low',
            cardKey: 'huogong',
            priority: 3,
            condition: (gameState, owner, context) => {
                if (!owner?.handCards) return false;
                const n = owner.handCards.length;
                return n >= 3 && n < 4;
            },
            modifier: () => ({ playBonus: 0.1, reason: 'huogong_hand_count_ge3' })
        },

        // ===== 诸葛连弩装备决策（Bug 8 真正根因修复，2026-07-14）=====
        // 根因调研结论：连弩的 getShaLimit 能正确返回 999（日志曹丕连出 4 杀反证），
        //   "装连弩不出杀"的真正原因是 AI 装备决策不合理：
        //   - 场景 1：手牌无杀时仍装连弩（装了也用不了，白占装备栏）
        //   - 场景 2：攻击距离 1 内全是队友时仍装连弩（降低攻击距离反而失去原武器优势）
        // 修复策略：在装备评估时通过 context_rules 降低连弩在不能发挥作用时的价值
        //   - 手牌无杀 → 大幅降权（playBonus: -2.0，从 2.5 降到 0.5，AVOID 级别）
        //   - 本规则只针对连弩装备牌（cardKey: 'zhuge'），不影响其他卡牌
        //   - 仅出牌场景生效（self_play），留存/弃牌场景不受影响
        {
            id: 'zhuge_no_sha_in_hand',
            cardKey: 'zhuge',
            priority: 8,
            condition: (gameState, owner, context) => {
                if (!owner?.handCards) return false;
                // 仅出牌场景生效
                if (context?.scenario === 'self_discard' || context?.scenario === 'self_keep') return false;
                // 检查手牌是否有杀类卡牌（sha/huosha/leisha）
                const hasSha = owner.handCards.some(c =>
                    c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha'
                );
                return !hasSha;
            },
            modifier: () => ({ playBonus: -2.0, reason: 'zhuge_no_sha_in_hand' })
        },

        // 修复（2026-07-14，Bug I 方案 2）：诸葛连弩攻击距离 1 内无敌人时降权
        // 根因：诸葛连弩 range=1，若攻击距离内无敌人，装了也用不了杀，白占装备栏
        //   且可能替换掉原武器（降低攻击距离），属于装备决策不合理
        // 修复策略：通过 SkillRegistry.collectContextRuleModifiers 注入 hasEnemyInEquipRange
        //   （通用字段，不硬编码装备名），condition 检查该字段判断是否降权
        //   - hasEnemyInEquipRange === false → 降权（playBonus: -1.5，从 2.5 降到 1.0）
        //   - hasEnemyInEquipRange === undefined（客户端或未注入）→ 跳过（向后兼容）
        //   注：与 zhuge_no_sha_in_hand 叠加，两者独立判断
        {
            id: 'zhuge_no_enemy_in_range',
            cardKey: 'zhuge',
            priority: 8,
            condition: (gameState, owner, context) => {
                if (!owner) return false;
                // 仅出牌场景生效
                if (context?.scenario === 'self_discard' || context?.scenario === 'self_keep') return false;
                // hasEnemyInEquipRange 由 SkillRegistry.collectContextRuleModifiers 注入
                // undefined 表示未注入（客户端或无 engine），跳过不降权（向后兼容）
                if (context?.hasEnemyInEquipRange === undefined) return false;
                return context.hasEnemyInEquipRange === false;
            },
            modifier: () => ({ playBonus: -1.5, reason: 'zhuge_no_enemy_in_range' })
        },

        // ===== 属性杀（火杀/雷杀）铁索连环风险规则（Bug 5，2026-07-15）=====
        // 官方规则：属性杀对横置（连环）目标造成伤害时，伤害沿铁索连环传导给所有横置角色。
        //   若友方横置数量 ≥ 敌方横置数量，使用属性杀会导致传导伤害更多落在己方身上，
        //   整体属于不利局势 → 属性杀出牌适用度降低 0.3。
        // 说明：
        // - 属性杀 = 火杀(huosha) + 雷杀(leisha)，冰杀(bing_sha)无属性不传导，普通杀(sha)亦不传导
        // - "友方横置"包含使用者自身（自身横置时也会被传导）
        // - 此为 owner 级别整体局势降权，与 target_rules 中的目标级反转/降权规则叠加生效
        {
            id: 'elemental_sha_chain_risk',
            cardKey: '*',
            priority: 6,
            condition: (gameState, owner, context) => {
                if (!owner || !context?.card) return false;
                const cardKey = context.card.key;
                // 仅属性杀（火杀/雷杀）触发
                if (cardKey !== 'huosha' && cardKey !== 'leisha') return false;
                const allies = context.allies;
                const enemies = context.enemies;
                // allies/enemies 由 AIBrain 注入；未注入时（非 AI 场景）跳过，避免误判
                if (!allies || !enemies) return false;
                // 复用公共函数：countChainedBySide（含自身横置统计）
                const { ally: allyChained, enemy: enemyChained } = countChainedBySide(owner, context);
                return allyChained >= enemyChained;
            },
            modifier: () => ({ playBonus: -0.3, reason: 'elemental_sha_chain_risk' })
        },

        // ===== AOE 主公安全保护规则（Bug #3，2026-07-15）=====
        // 官方规则对齐：主公死亡直接导致游戏结束（反贼获胜）。
        //   忠臣使用 AOE 伤害类锦囊（南蛮入侵/万箭齐发）时，必须优先保护主公。
        //   - 主公 hp ≤ AOE 伤害值（南蛮1/万箭1）时，AOE 可能直接击杀主公 → BAN
        //   - 主公 hp ≤ AOE 伤害值 + 1 时，AOE 后主公进入危险血量 → 大幅降权
        // 说明：
        // - 仅对 lord 角色（主公）生效，其他角色不受此规则影响
        // - 仅对 AOE 伤害类锦囊（nanman/wanjian）生效，桃园结义（taoyuan）是治疗不降权
        // - 通过 lordPlayer 字段判断主公（由 AIBrain 注入到 context）
        // - 此规则与 aoe_traitor_lord_unsafe（内奸主公危险时 AOE 压制）独立，两者可叠加
        {
            id: 'aoe_lord_safety_ban',
            cardKey: '*',
            priority: 10,
            condition: (gameState, owner, context) => {
                if (!owner || !context?.card) return false;
                const cardKey = context.card.key;
                // 仅 AOE 伤害类锦囊
                if (cardKey !== 'nanman' && cardKey !== 'wanjian') return false;
                // 非主公方（反贼/内奸）不受此规则约束
                if (owner.role !== 'loyalist' && owner.role !== 'lord') return false;
                const lord = context?.lordPlayer;
                if (!lord || lord.isDead) return false;
                // 主公 hp ≤ 1：AOE 1点伤害可能直接击杀 → BAN
                return lord.hp <= 1;
            },
            modifier: () => ({ clampMax: CLAMP_PRESETS.BAN, reason: 'aoe_lord_safety_ban' })
        },
        {
            id: 'aoe_lord_safety_devalue',
            cardKey: '*',
            priority: 9,
            condition: (gameState, owner, context) => {
                if (!owner || !context?.card) return false;
                const cardKey = context.card.key;
                if (cardKey !== 'nanman' && cardKey !== 'wanjian') return false;
                if (owner.role !== 'loyalist' && owner.role !== 'lord') return false;
                const lord = context?.lordPlayer;
                if (!lord || lord.isDead) return false;
                // 主公 hp = 2：AOE 后进入 1 血危险区 → 大幅降权
                return lord.hp === 2;
            },
            modifier: () => ({ playBonus: -1.5, reason: 'aoe_lord_safety_devalue' })
        },

        // ===== AOE 铁索连环传导风险规则（Bug #4，2026-07-15）=====
        // 官方规则：AOE 伤害类锦囊对横置目标造成伤害时，伤害沿铁索连环传导。
        //   火属性 AOE（如 future 扩展）会触发属性传导，普通 AOE（南蛮/万箭）不触发属性传导。
        //   但未来若有火属性 AOE，此处规则会生效。
        //   当前规则仅针对：友方横置数 ≥ 敌方时，AOE 整体降权（传导风险大于收益）
        // 说明：
        // - 此规则与 elemental_sha_chain_risk 类似，但针对 AOE 卡牌而非属性杀
        // - AOE 伤害对所有目标生效，若友方横置多则传导伤害更多落在己方
        // - 友方横置包含使用者自身
        {
            id: 'aoe_chain_risk',
            cardKey: '*',
            priority: 7,
            condition: (gameState, owner, context) => {
                if (!owner || !context?.card) return false;
                const cardKey = context.card.key;
                // 仅 AOE 伤害类锦囊
                if (cardKey !== 'nanman' && cardKey !== 'wanjian') return false;
                const allies = context.allies;
                const enemies = context.enemies;
                if (!allies || !enemies) return false;
                // 复用公共函数：countChainedBySide（含自身横置统计）
                const { ally: allyChained, enemy: enemyChained } = countChainedBySide(owner, context);
                // 友方横置 ≥ 敌方横置 → 传导风险大（且至少有1个友方横置）
                return allyChained >= enemyChained && allyChained > 0;
            },
            modifier: () => ({ playBonus: -0.8, reason: 'aoe_chain_risk' })
        },

        // ===== P0-3+P1-7 修复（2026-07-22）：AOE 友方击杀保护 =====
        // 问题：主公使用 AOE 击杀忠臣（弃所有牌惩罚）、忠臣 AOE 伤主公、反贼 AOE 伤队友
        // 根因：AOE 净收益评估累加正负值，当敌方收益 > 友方损失时仍会使用 AOE，即使可能击杀友方
        // 修复策略：通过 CONTEXT_RULES 添加泛化的友方保护规则（不限于主公）
        //   - 友方濒危（hp≤1）→ clampMax=BAN（AOE 1点伤害可能直接击杀）
        //   - 友方低血（hp≤2）→ playBonus=-1.0（AOE 后友方进入危险血量）
        // 复用：context.allies（由 AIBrain.getAllies 注入，不含自己），不硬编码身份
        // 与 aoe_lord_safety_ban/devalue 的关系：新规则更泛化（保护所有友方），
        //   现有规则仅保护主公（忠臣视角），两者方向一致可叠加
        {
            id: 'aoe_ally_critical_ban',
            cardKey: '*',
            priority: 10,
            condition: (gameState, owner, context) => {
                if (!owner || !context?.card) return false;
                const cardKey = context.card.key;
                // 仅 AOE 伤害类锦囊（南蛮入侵/万箭齐发）
                if (cardKey !== 'nanman' && cardKey !== 'wanjian') return false;
                const allies = context?.allies;
                if (!allies || !Array.isArray(allies)) return false;
                // 检查是否有友方（不含自己）hp ≤ 1，AOE 1点伤害可能直接击杀
                return allies.some(a => !a.isDead && a.hp <= 1);
            },
            modifier: () => ({ clampMax: CLAMP_PRESETS.BAN, reason: 'aoe_ally_critical_ban' })
        },
        {
            id: 'aoe_ally_low_hp_devalue',
            cardKey: '*',
            priority: 8,
            condition: (gameState, owner, context) => {
                if (!owner || !context?.card) return false;
                const cardKey = context.card.key;
                if (cardKey !== 'nanman' && cardKey !== 'wanjian') return false;
                const allies = context?.allies;
                if (!allies || !Array.isArray(allies)) return false;
                // 检查是否有友方（不含自己）hp ≤ 2，AOE 后进入 1 血危险区
                return allies.some(a => !a.isDead && a.hp <= 2);
            },
            modifier: () => ({ playBonus: -1.0, reason: 'aoe_ally_low_hp_devalue' })
        },

        // ===== B10 修复2（2026-07-22）：装备替换成本规则 =====
        // 问题：原评估体系不考虑装备槽已占用的情况，AI 可能用差装备替换好装备
        // 修复：当装备槽已占用时，新装备 playBonus 扣减旧装备的完整价值（替换成本）
        // 复用：__CARD_TABLE 查询新装备 effectValue（单位对齐用），不硬编码装备价值数值
        // 设计：仅在出牌场景生效（self_play），弃牌/留存场景不影响
        //
        // L1+M1/M2 修复（2026-07-29，用户方案）：老装备完整走规则算价值
        // 原方案：只用 effectValue 简化版，未反映 playFit/keepFit/局势规则的综合价值
        //   → 仁王盾(2.0) 被白银狮子(1.9) 替换时成本仅 -2.0，叠加低血加成后误替换
        // 新方案：老装备完整价值 = SkillRegistry 注入的 oldEquipFullValue（含 context_rules + 技能钩子）
        //   - 老装备会自动走 armor_low_hp_boost/weapon_no_sha_devalue 等局势规则
        //   - 同 key 装备自然不会替换（新老装备完整价值相同，净收益为 0 或负）
        //   - 不同装备在特定场景下通过规则差异自然区分优劣
        // 单位对齐：playBonus 是 playFit 系数，老装备完整价值是 EVU
        //   playBonus = -oldFullValue / newEffectValue
        //   新装备最终价值 = newEffectValue × (newPlayFit - oldFullValue/newEffectValue)
        //                 = newEffectValue × newPlayFit - oldFullValue（净收益）
        // fallback：客户端或无 SkillRegistry 注入时，用 effectValue 简化版（兼容双端）
        {
            id: 'equip_slot_occupied_penalty',
            cardKey: '*',
            priority: 7,
            condition: (gameState, owner, context) => {
                if (!owner || !context?.card) return false;
                if (context.card.type !== 'equip') return false;
                // 仅出牌场景生效
                if (context?.scenario === 'self_discard' || context?.scenario === 'self_keep') return false;
                // L1+M1/M2 修复（2026-07-29）：递归评估老装备时跳过（避免老装备扣减自己价值）
                if (context?._skipEquipPenalty === true) return false;
                const slot = context.card.subtype;
                return slot && owner.equipments?.[slot]; // 槽位已占用才触发
            },
            modifier: (gameState, owner, context) => {
                const slot = context.card.subtype;
                const oldEquip = owner.equipments?.[slot];
                if (!oldEquip) return {};
                // 复用 __CARD_TABLE 查询新装备 effectValue（单位对齐用）
                const newEntry = __CARD_TABLE[context.card.key] || __CARD_TABLE[context.card.subtype];
                const newEffectValue = newEntry?.effectValue || 1.5;
                // 优先用 SkillRegistry 注入的老/新装备完整价值（含 context_rules + 技能钩子）
                // 升级判定（新>老）：不扣减，让新装备自然通过阈值（避免阻止有益升级）
                // 降级/同级（新<=老）：扣减老装备完整价值，使净收益为 0 或负
                if (typeof context.oldEquipFullValue === 'number' &&
                    typeof context.newEquipFullValue === 'number') {
                    if (context.newEquipFullValue > context.oldEquipFullValue) {
                        return { playBonus: 0, reason: 'equip_upgrade_no_penalty' };
                    }
                    return {
                        playBonus: -context.oldEquipFullValue / newEffectValue,
                        reason: 'equip_slot_occupied_penalty'
                    };
                }
                // fallback：客户端或无 SkillRegistry 场景，用 effectValue 简化版
                const oldEntry = __CARD_TABLE[oldEquip.key] || __CARD_TABLE[oldEquip.subtype];
                const oldValue = oldEntry?.effectValue || 1.5;
                return { playBonus: -oldValue, reason: 'equip_slot_occupied_penalty' };
            }
        },

        // ===== B10 修复3（2026-07-22）：3 条关键装备局势规则 =====

        // 修复3-1：泛化武器无杀降权（参考 zhuge_no_sha_in_hand，扩展到所有武器）
        // 问题：仅诸葛连弩有无杀降权规则，其他武器无此规则
        // 修复：手牌无杀时，所有武器降权（但幅度小于连弩，因普通武器还有攻击距离价值）
        {
            id: 'weapon_no_sha_devalue',
            cardKey: '*',
            priority: 6,
            condition: (gameState, owner, context) => {
                if (!owner?.handCards || !context?.card) return false;
                if (context.card.type !== 'equip' || context.card.subtype !== 'weapon') return false;
                // 仅出牌场景生效
                if (context?.scenario === 'self_discard' || context?.scenario === 'self_keep') return false;
                // 诸葛连弩已有专用规则 zhuge_no_sha_in_hand，此处跳过避免叠加
                if (context.card.key === 'zhuge') return false;
                const hasSha = owner.handCards.some(c =>
                    c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha'
                );
                return !hasSha;
            },
            modifier: () => ({ playBonus: -0.8, reason: 'weapon_no_sha_devalue' })
        },

        // 修复3-2：低血量防具提权
        // 问题：防具价值不随血量变化，低血时防具价值更高
        // 修复：hp≤2 时装备防具 playBonus +1.0（低血时防具价值更高）
        {
            id: 'armor_low_hp_boost',
            cardKey: '*',
            priority: 5,
            condition: (gameState, owner, context) => {
                if (!owner || !context?.card) return false;
                if (context.card.type !== 'equip' || context.card.subtype !== 'armor') return false;
                // 仅出牌场景生效
                if (context?.scenario === 'self_discard' || context?.scenario === 'self_keep') return false;
                return owner.hp <= 2 && owner.hp < owner.maxHp;
            },
            modifier: () => ({ playBonus: 1.0, reason: 'armor_low_hp_boost' })
        },

        // 修复3-3：-1马无攻击目标时降权
        // 问题：-1马价值不随攻击目标变化，无攻击意图时价值降低
        // 修复：攻击距离内无敌人时，-1马降权（参考 zhuge_no_enemy_in_range 的 hasEnemyInEquipRange 注入）
        {
            id: 'horse_minus_no_enemy_in_range',
            cardKey: '*',
            priority: 5,
            condition: (gameState, owner, context) => {
                if (!owner || !context?.card) return false;
                if (context.card.type !== 'equip' || context.card.subtype !== 'horseMinus') return false;
                // 仅出牌场景生效
                if (context?.scenario === 'self_discard' || context?.scenario === 'self_keep') return false;
                // 复用 hasEnemyInEquipRange 注入字段（与 zhuge_no_enemy_in_range 一致）
                if (context?.hasEnemyInEquipRange === undefined) return false;
                return context.hasEnemyInEquipRange === false;
            },
            modifier: () => ({ playBonus: -1.0, reason: 'horse_minus_no_enemy_in_range' })
        },

        // ===== 防浪费场景软提升（2026-07-23）=====
        // 触发场景：弃牌阶段前 AIBrain.executeAntiWasteStrategy 注入 scenario='self_anti_waste'
        // 设计意图：替代原硬编码阈值 `cardValue * 0.8 >= cardValue * 0.7`（恒真 bug）
        //   - 原 bug 实现：遍历 trick 牌 → 硬编码 if/else 分支 → 阈值恒真 → 几乎所有 trick 都打出
        //   - 新实现：通过 playBonus +0.3 让 fit 在 [0.7, 1.0) 区间的边缘卡牌越过
        //     ActionDecisionEngine.MIN_CARD_PLAY_FIT=1.0 阈值，与原"0.7 阈值"意图等价
        //   - 不影响 self_play 主出牌阶段（仅 self_anti_waste 触发）
        //   - 不影响 self_discard/self_keep（弃牌选择仍按价值排序，不被本规则提升）
        //   - 装备规则（equip_slot_occupied_penalty 等）在 self_anti_waste 中照常生效，
        //     防止"为减手牌而替换好装备"的劣质出牌
        //   - 责权划分：阈值与提升由 context_rules 统一管理，AIBrain 不再硬编码
        {
            id: 'anti_waste_soft_boost',
            cardKey: '*',
            priority: 1,
            condition: (gameState, owner, context) => {
                return context?.scenario === 'self_anti_waste';
            },
            modifier: () => ({ playBonus: 0.3, reason: 'anti_waste_soft_boost' })
        },

        // ===== M3 修复（2026-07-27）：制衡/弃牌场景下关键牌保留修饰器 =====
        // 根因分析：
        //   - 制衡调用 pickLowestValueCards(handCards, player, count, { scenario: 'self_discard' })
        //   - _evaluateCardInternal 在 self_discard 场景下 baseFit = adjustedKeepFit
        //   - 计算公式：value = effectValue × keepFit
        //   - 关键锦囊和装备牌的 keepFit 较低（设计为"打出即生效，不留手牌"）：
        //     * 无中生有: keepFit=1.0, value=1.5×1.0=1.5（易被错误弃置）
        //     * 诸葛连弩: keepFit=0.6, value=2.5×0.6=1.5（易被错误弃置）
        //     * 决斗:     keepFit=1.0, value=1.0×1.0=1.0（易被错误弃置）
        //   - 制衡选最低价值弃 → 关键牌被识别为"低价值"优先弃置
        // 修复策略（遵循硬性规则 1/6：不硬编码，通过规则表配置 AI 决策）：
        //   - 规则1：self_discard 场景下装备牌保留修饰器（通过 card.type === 'equip' 识别）
        //     装备牌应装备而非弃置（弃装备会破坏已装备状态，影响战局）
        //   - 规则2：self_discard 场景下高价值增益锦囊保留修饰器
        //     （通过 effectType='buff' && effectValue>=1.5 识别，覆盖无中生有/桃园等摸牌类锦囊）
        //     "打出即获取收益"的锦囊弃置会损失净收益（无中生有净+1牌）
        // 注：仅 self_discard 场景生效，不影响 self_play（出牌）和 self_keep（留存）场景
        // 注：攻击类锦囊（决斗/火攻/顺手/过河）不在此规则范围，它们弃置是合理的（需合适目标才能发挥）

        // M3 规则1：装备牌在弃牌场景下保留修饰器
        // 复用 __CARD_TABLE 查询卡牌属性，不硬编码卡牌名
        {
            id: 'equip_self_discard_keep',
            cardKey: '*',
            priority: 5,
            condition: (gameState, owner, context) => {
                if (!owner || !context?.card) return false;
                // 仅弃牌场景生效
                if (context?.scenario !== 'self_discard') return false;
                // 通过 card.type 识别装备牌（通用，不硬编码装备名）
                return context.card.type === 'equip';
            },
            modifier: () => ({ keepBonus: 1.0, reason: 'equip_self_discard_keep' })
        },

        // M3 规则2：高价值增益锦囊在弃牌场景下保留修饰器
        // 通过 effectType='buff' && effectValue>=1.5 识别"打出即获取收益"的锦囊
        //   - 无中生有: effectValue=1.5, effectType='buff' ✓
        //   - 桃园结义: effectValue=1.0, effectType='buff' ✗（不在范围，桃园需要队友配合）
        //   - 五谷丰登: effectValue=1.1, effectType='buff' ✗（不在范围，五谷双方都摸）
        //   - 桃:        effectValue=2.0, effectType='buff' ✓（已在 keepFit=1.8 高价值，叠加保留）
        {
            id: 'high_value_buff_trick_self_discard_keep',
            cardKey: '*',
            priority: 5,
            condition: (gameState, owner, context) => {
                if (!owner || !context?.card) return false;
                // 仅弃牌场景生效
                if (context?.scenario !== 'self_discard') return false;
                // 装备牌已有专用规则，此处跳过避免叠加
                if (context.card.type === 'equip') return false;
                // 复用 __CARD_TABLE 查询卡牌属性（不硬编码卡牌名）
                const cardKey = context.card.key || context.card.name;
                const entry = __CARD_TABLE[cardKey];
                if (!entry) return false;
                // 高价值增益锦囊：effectType='buff' 且 effectValue >= 1.5
                return entry.effectType === 'buff' && entry.effectValue >= 1.5;
            },
            modifier: () => ({ keepBonus: 0.8, reason: 'high_value_buff_trick_self_discard_keep' })
        }
    ];

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { CONTEXT_RULES, CLAMP_PRESETS };
    } else {
        window.CONTEXT_RULES = CONTEXT_RULES;
        window.CLAMP_PRESETS = CLAMP_PRESETS;
    }
})();
