/**
 * 目标价值评估表（双端共享）
 *
 * 设计原则：
 * - 同一张卡牌针对不同目标使用时有不同价值，此表定义基础目标价值增量
 * - 修饰器格式与技能钩子/局势规则一致：{ playBonus?, keepBonus?, clampMin?, clampMax?, reason }
 * - 表中尽量用 playBonus/keepBonus，少用 clamp
 * - 技能定制（如武圣对关羽给红牌）由技能钩子 getTargetModifier 处理
 *
 * 规则结构：
 *   {
 *     id: 规则 ID,
 *     cardKey: 使用的卡牌 key（'sha'/'shunshou'/'juedou' 等，'*' 表示通配）,
 *     condition: (target, gameState, context) => boolean  目标是否满足条件,
 *     modifier: (target, gameState, context) => 修饰器对象,
 *     priority: 优先级（数字越大越先匹配，默认 0）
 *   }
 *
 * 应用方式：
 * - 调用 SkillRegistry.evaluateCardValueForTarget(card, player, target, context)
 * - 遍历所有规则，对目标收集满足 condition 的修饰器（多条规则可叠加，playBonus 累加）
 * - 与技能钩子 getTargetModifier 返回的修饰器统一合并
 * - 返回的修饰器叠加到卡牌基础价值上（playBonus 角度）
 *
 * 注意：
 * - 目标价值评估独立于持有者价值评估，不涉及 keepBonus
 * - 多条规则同时适用时 playBonus 累加、clamp 取最值（不互斥）
 * - context 含 owner（卡牌使用者）/ card / gameState 等字段
 * - 杀是总称，包含普通杀(sha)、火杀(huosha)、雷杀(leisha)
 * - invertForTarget: true 表示该规则命中时，对 target 的效果类型（buff↔debuff）反转；
 *   用于 wuxie 决策的 target 视角评估（如过河拆桥拆友方判定区的乐不思蜀，从 debuff 反转为 buff）
 */
(function() {
    'use strict';

    const CLAMP_PRESETS = Object.freeze({
        MUST_PLAY: 3.0,
        STRONGLY_RECOMMEND: 2.5,
        ENSURE_MEDIUM: 1.5,
        AVOID: 0.3,
        BAN: 0.1
    });

    // ===== 注入卡牌价值表，用于复用 isDelayTrick 标记（避免硬编码卡牌清单）=====
    // 兼容浏览器 window.CARD_TABLE 和 Node.js module.exports 两种加载方式
    const __CARD_TABLE = (typeof window !== 'undefined' && window.CARD_TABLE)
        || (typeof module !== 'undefined' && module.exports && require('./card_values.js').CARD_TABLE)
        || {};
    function isDelayTrickCard(card) {
        if (!card) return false;
        const key = card.key || card.name;
        const entry = __CARD_TABLE[key];
        return entry?.isDelayTrick === true;
    }

    // ===== 内部辅助：阵营判定（基于身份角色 + 动态同盟） =====
    // 三国杀身份场：lord/loyalist 同阵营，rebel 反阵营，traitor 独立
    // 此处不依赖 AIBrain（shared 文件无法访问服务端实例）
    // 动态同盟规则 → shared/identity_utils.js
    // 本文件通过薄的身份+自检包装调用统一接口

    const IDENTITY_UTILS = (typeof module !== 'undefined' && module.exports)
        ? require('./identity_utils.js')
        : (typeof window !== 'undefined' && window.IDENTITY_UTILS) || {};

    function isEnemy(owner, target, players) {
        if (!owner || !target || owner.id === target.id) return false;
        const traitorAllyMode = IDENTITY_UTILS.getTraitorAllyMode
            ? IDENTITY_UTILS.getTraitorAllyMode(players) : 'none';
        return IDENTITY_UTILS.isIdentityEnemy
            ? IDENTITY_UTILS.isIdentityEnemy(owner.role, target.role, traitorAllyMode)
            : (owner.role === 'traitor' ? true : target.role === 'rebel');
    }

    function isAlly(owner, target, players) {
        if (!owner || !target) return false;
        if (owner.id === target.id) return true;
        const traitorAllyMode = IDENTITY_UTILS.getTraitorAllyMode
            ? IDENTITY_UTILS.getTraitorAllyMode(players) : 'none';
        return IDENTITY_UTILS.isIdentityAlly
            ? IDENTITY_UTILS.isIdentityAlly(owner.role, target.role, traitorAllyMode)
            : target.role === owner.role;
    }

    // 判断目标是否装备指定防具
    function hasArmor(target, armorKey) {
        return target?.equipments?.armor?.key === armorKey;
    }

    // B10 修复4（2026-07-22）：判断使用者是否无视防具（统一标志检查）
    // 原实现：硬编码 IGNORE_ARMOR_WEAPON_KEYS = ['qinggang']，违反"不硬编码"规则
    // 修复：只检查通用标志 context.ignoreArmor
    //   用户硬约束：ignoreArmor 是玩家身上的标志，所有无视防具的技能（天义/青钢剑等）
    //   最终都要落实到 context.ignoreArmor 这个标志来才能生效
    //   评估阶段：ActionDecisionEngine 通过 getMultiTargetConfig 收集 modifier 中的
    //   ignoreArmor（天义/青钢剑通过 onSelectTargets_Filter 注入），设置到 context
    //   运行时：ShaUseSystem/QinggangSkill 通过 onBeforeShaResolve 设置 ctx.ignoreArmor
    function ownerIgnoresArmor(context) {
        return context?.ignoreArmor === true;
    }

    // 判断卡牌是否为黑色（spade/club）
    function isBlackCard(card) {
        return card && (card.suit === 'spade' || card.suit === 'club');
    }

    // 判断卡牌是否为杀类（普通杀/火杀/雷杀）
    function isShaCard(card) {
        const key = card?.key;
        return key === 'sha' || key === 'huosha' || key === 'leisha';
    }

    // 计算装备数
    function countEquipments(target) {
        if (!target?.equipments) return 0;
        return Object.values(target.equipments).filter(e => e).length;
    }

    // 判断判定区是否有延时类锦囊（乐不思蜀/兵粮寸断/闪电）
    // 复用 CARD_TABLE 的 isDelayTrick 标记，避免硬编码卡牌清单
    function hasDelayJudge(target) {
        if (!target?.judgeCards || target.judgeCards.length === 0) return false;
        return target.judgeCards.some(c => c && isDelayTrickCard(c));
    }

    // 摸牌技能 ID 清单（用于兵粮寸断规则判断目标是否有摸牌技能）
    // 这些技能在摸牌阶段或额外摸牌时生效，被兵粮寸断跳过摸牌阶段后损失更大
    const DRAW_PHASE_SKILL_IDS = new Set([
        'yingzi',  // 英姿：摸牌阶段多摸一张
        'tuxi'     // 突袭：摸牌阶段改为从两名玩家手牌各摸一张
    ]);

    function hasDrawPhaseSkill(target) {
        if (!target?.skills) return false;
        return target.skills.some(s => {
            if (typeof s === 'string') return DRAW_PHASE_SKILL_IDS.has(s);
            return DRAW_PHASE_SKILL_IDS.has(s.id) || DRAW_PHASE_SKILL_IDS.has(s.name);
        });
    }

    // ===== 铁索连环横置计数辅助（Bug 5，2026-07-15）=====
    // 复用公共基础设施：shared/chain_damage_evaluator.js 的 countChainedBySide
    // 优先用 context.allies/context.enemies（AIBrain 注入的真实 Player 对象，含 .chained）；
    // 未注入时回退到 gameState.players（序列化状态，同样含 .chained/.role）。
    // 友方横置包含使用者自身（自身横置时同样被属性杀传导）。
    const CHAIN_DAMAGE_EVALUATOR = (typeof module !== 'undefined' && module.exports)
        ? require('./chain_damage_evaluator.js')
        : (typeof window !== 'undefined' && window.CHAIN_DAMAGE_EVALUATOR) || {};

    function countChainedBySide(owner, context, gameState) {
        if (!owner) return { ally: 0, enemy: 0 };
        const allies = context?.allies;
        const enemies = context?.enemies;
        if (allies && enemies && CHAIN_DAMAGE_EVALUATOR.countChainedBySide) {
            // 构造合并的 players 数组 + isEnemyFn 回调，委托给公共函数
            const players = [...allies, ...enemies];
            const enemyIds = new Set(enemies.map(e => e.id));
            const isEnemyFn = (src, tgt) => enemyIds.has(tgt.id);
            return CHAIN_DAMAGE_EVALUATOR.countChainedBySide(owner, players, isEnemyFn);
        }
        // 回退：gameState.players + identity 判断
        const players = gameState?.players;
        if (!Array.isArray(players)) return { ally: 0, enemy: 0 };
        const isEnemyFn = (src, tgt) => isEnemy(src, tgt, players);
        if (CHAIN_DAMAGE_EVALUATOR.countChainedBySide) {
            return CHAIN_DAMAGE_EVALUATOR.countChainedBySide(owner, players, isEnemyFn);
        }
        // 兜底（公共函数未加载时）：原内联实现
        let ally = 0, enemy = 0;
        if (owner.chained) ally++;
        for (const p of players) {
            if (!p || p.isDead || !p.chained) continue;
            if (p.id === owner.id) continue;
            if (isEnemy(owner, p, players)) enemy++;
            else ally++;
        }
        return { ally, enemy };
    }

    /**
     * 目标价值规则表
     *
     * 参数说明：
     * - target: 目标玩家
     * - gameState: 游戏状态快照
     * - context: 评估上下文（含 card/owner/gameState 等）
     */
    const TARGET_RULES = [
        // ============================================
        // ===== 杀类卡牌的目标价值 =====
        // ============================================

        // 杀对极低血量目标提权（hp≤1，可能直接击杀）
        {
            id: 'sha_target_low_hp_1',
            cardKey: 'sha',
            priority: 8,
            condition: (target) => target && target.hp <= 1,
            modifier: () => ({ playBonus: 1.5, reason: 'sha_target_low_hp_1' })
        },
        // 杀对低血量目标提权（hp=2，一击致命可能）
        {
            id: 'sha_target_low_hp_2',
            cardKey: 'sha',
            priority: 7,
            condition: (target) => target && target.hp === 2,
            modifier: () => ({ playBonus: 0.8, reason: 'sha_target_low_hp_2' })
        },
        // 杀对空手牌目标提权（无法闪避）
        {
            id: 'sha_target_no_hand',
            cardKey: 'sha',
            priority: 6,
            condition: (target) => target && (!target.handCards || target.handCards.length === 0),
            modifier: () => ({ playBonus: 1.0, reason: 'sha_target_no_hand' })
        },

        // ===== C5 修复（2026-07-27）：忠臣致死主公统一保护 =====
        // 用户硬约束（2026-07-08）：对主公造成致命伤害的行为应使收益值最大化，
        //   导致忠臣收益变为负收益最大化，反贼等敌人收益最大化，符合游戏规则
        // 设计：
        //   - 忠臣/主公对主公造成致命伤害（hp<=伤害值）→ BAN（禁止）
        //   - 忠臣/主公对主公造成危险伤害（hp<=伤害值+1）→ 大幅降权
        //   - 反贼/内奸对主公造成致命伤害 → 提权（鼓励击杀）
        // 复用 isAlly/isEnemy 通用阵营判定（不硬编码身份）
        // 通配规则，condition 内精确判断卡牌 key（杀/火杀/雷杀/决斗/火攻）
        // 注：伤害值估算简化为 1（实际可能因酒/裸衣等增加，但 BAN 保护已足够保守）

        // 忠臣/主公对主公致命伤害 BAN（杀类，含属性杀）
        {
            id: 'sha_lord_fatal_ban_loyalist',
            cardKey: '*',
            priority: 10,
            condition: (target, gameState, context) => {
                if (!target || !context?.card || !context?.owner) return false;
                const cardKey = context.card.key;
                // 仅杀类（含属性杀）触发
                if (cardKey !== 'sha' && cardKey !== 'huosha' && cardKey !== 'leisha') return false;
                // 目标必须是主公
                if (target.role !== 'lord') return false;
                // 使用者必须是忠臣或主公自身（同阵营）
                if (!isAlly(context.owner, target, gameState?.players)) return false;
                // 主公 hp <= 1：杀 1 点伤害可能直接击杀 → BAN
                return target.hp <= 1;
            },
            modifier: () => ({ clampMax: CLAMP_PRESETS.BAN, reason: 'sha_lord_fatal_ban_loyalist' })
        },
        // 忠臣/主公对主公危险伤害降权（杀类，主公 hp=2）
        {
            id: 'sha_lord_danger_devalue_loyalist',
            cardKey: '*',
            priority: 9,
            condition: (target, gameState, context) => {
                if (!target || !context?.card || !context?.owner) return false;
                const cardKey = context.card.key;
                if (cardKey !== 'sha' && cardKey !== 'huosha' && cardKey !== 'leisha') return false;
                if (target.role !== 'lord') return false;
                if (!isAlly(context.owner, target, gameState?.players)) return false;
                // 主公 hp = 2：杀后进入 1 血危险区 → 大幅降权
                return target.hp === 2;
            },
            modifier: () => ({ playBonus: -1.5, reason: 'sha_lord_danger_devalue_loyalist' })
        },

        // 决斗对主公致命伤害 BAN（忠臣/主公视角）
        {
            id: 'juedou_lord_fatal_ban_loyalist',
            cardKey: 'juedou',
            priority: 10,
            condition: (target, gameState, context) => {
                if (!target || !context?.owner) return false;
                if (target.role !== 'lord') return false;
                if (!isAlly(context.owner, target, gameState?.players)) return false;
                // 主公 hp <= 2：决斗失败可能损失 1-2 血致命 → BAN
                return target.hp <= 2;
            },
            modifier: () => ({ clampMax: CLAMP_PRESETS.BAN, reason: 'juedou_lord_fatal_ban_loyalist' })
        },

        // 火攻对主公致命伤害 BAN（忠臣/主公视角）
        {
            id: 'huogong_lord_fatal_ban_loyalist',
            cardKey: 'huogong',
            priority: 10,
            condition: (target, gameState, context) => {
                if (!target || !context?.owner) return false;
                if (target.role !== 'lord') return false;
                if (!isAlly(context.owner, target, gameState?.players)) return false;
                // 主公 hp <= 1：火攻 1 点伤害可能直接击杀 → BAN
                return target.hp <= 1;
            },
            modifier: () => ({ clampMax: CLAMP_PRESETS.BAN, reason: 'huogong_lord_fatal_ban_loyalist' })
        },
        // 火攻对主公危险伤害降权（忠臣/主公视角，主公 hp=2）
        {
            id: 'huogong_lord_danger_devalue_loyalist',
            cardKey: 'huogong',
            priority: 9,
            condition: (target, gameState, context) => {
                if (!target || !context?.owner) return false;
                if (target.role !== 'lord') return false;
                if (!isAlly(context.owner, target, gameState?.players)) return false;
                // 主公 hp = 2：火攻后进入 1 血危险区 → 大幅降权
                return target.hp === 2;
            },
            modifier: () => ({ playBonus: -1.5, reason: 'huogong_lord_danger_devalue_loyalist' })
        },

        // 火杀对藤甲目标提权（藤甲受火杀伤害+1）
        {
            id: 'huosha_target_tengjia',
            cardKey: 'huosha',
            priority: 8,
            condition: (target) => hasArmor(target, 'tengjia'),
            modifier: () => ({ playBonus: 1.5, reason: 'huosha_target_tengjia' })
        },

        // 火攻对藤甲目标提权（火攻造成火焰伤害，藤甲+1）
        {
            id: 'huogong_target_tengjia',
            cardKey: 'huogong',
            priority: 8,
            condition: (target) => hasArmor(target, 'tengjia'),
            modifier: () => ({ playBonus: 1.5, reason: 'huogong_target_tengjia' })
        },

        // ============================================
        // ===== 兵粮寸断的目标价值 =====
        // ============================================

        // 兵粮寸断对具备摸牌技能的目标提权（跳过摸牌阶段，损失更大）
        {
            id: 'bingliang_target_draw_skill',
            cardKey: 'bingliang',
            priority: 6,
            condition: (target) => hasDrawPhaseSkill(target),
            modifier: () => ({ playBonus: 1.0, reason: 'bingliang_target_draw_skill' })
        },

        // ============================================
        // ===== 顺手牵羊的目标价值 =====
        // ============================================

        // 顺手牵羊对有装备的敌人提权（可获取装备）
        {
            id: 'shunshou_target_enemy_equip',
            cardKey: 'shunshou',
            priority: 6,
            condition: (target, gameState, context) => {
                if (!isEnemy(context?.owner, target, gameState?.players)) return false;
                return countEquipments(target) >= 1;
            },
            modifier: () => ({ playBonus: 0.8, reason: 'shunshou_target_enemy_equip' })
        },
        // 顺手牵羊对手牌1张的敌人提权（命中率高，使其空手）
        {
            id: 'shunshou_target_enemy_1_hand',
            cardKey: 'shunshou',
            priority: 7,
            condition: (target, gameState, context) => {
                if (!isEnemy(context?.owner, target, gameState?.players)) return false;
                return target?.handCards?.length === 1;
            },
            modifier: () => ({ playBonus: 1.0, reason: 'shunshou_target_enemy_1_hand' })
        },
        // 顺手牵羊对手牌2张的敌人提权（命中率高）
        {
            id: 'shunshou_target_enemy_2_hand',
            cardKey: 'shunshou',
            priority: 5,
            condition: (target, gameState, context) => {
                if (!isEnemy(context?.owner, target, gameState?.players)) return false;
                return target?.handCards?.length === 2;
            },
            modifier: () => ({ playBonus: 0.5, reason: 'shunshou_target_enemy_2_hand' })
        },
        // 顺手牵羊对判定区有乐不思蜀/兵粮寸断的队友提权（帮队友解除负面判定）
        {
            id: 'shunshou_target_ally_judge',
            cardKey: 'shunshou',
            priority: 8,
            condition: (target, gameState, context) => {
                if (!isAlly(context?.owner, target, gameState?.players)) return false;
                return hasDelayJudge(target);
            },
            modifier: () => ({ playBonus: 1.5, reason: 'shunshou_target_ally_judge' })
        },
        // 顺手牵羊对判定区有延时锦囊的目标反转标记（用于 wuxie 决策的 target 视角评估）
        // 不加分，只标记反转：target 被拆掉负面延时锦囊 = 受益，从 debuff 反转为 buff
        // 与 shunshou_target_ally_judge 独立：后者仅 source 视角选目标用，此规则供 target 视角评估用
        {
            id: 'shunshou_judge_invert',
            cardKey: 'shunshou',
            priority: 9,
            condition: (target) => hasDelayJudge(target),
            modifier: () => ({ invertForTarget: true, reason: 'shunshou_judge_invert' })
        },

        // ============================================
        // ===== 过河拆桥的目标价值（与顺手牵羊对称） =====
        // ============================================

        // 过河拆桥对有装备的敌人提权
        {
            id: 'guohe_target_enemy_equip',
            cardKey: 'guohe',
            priority: 6,
            condition: (target, gameState, context) => {
                if (!isEnemy(context?.owner, target, gameState?.players)) return false;
                return countEquipments(target) >= 1;
            },
            modifier: () => ({ playBonus: 0.8, reason: 'guohe_target_enemy_equip' })
        },
        // 过河拆桥对手牌1张的敌人提权
        {
            id: 'guohe_target_enemy_1_hand',
            cardKey: 'guohe',
            priority: 7,
            condition: (target, gameState, context) => {
                if (!isEnemy(context?.owner, target, gameState?.players)) return false;
                return target?.handCards?.length === 1;
            },
            modifier: () => ({ playBonus: 1.0, reason: 'guohe_target_enemy_1_hand' })
        },
        // 过河拆桥对手牌2张的敌人提权
        {
            id: 'guohe_target_enemy_2_hand',
            cardKey: 'guohe',
            priority: 5,
            condition: (target, gameState, context) => {
                if (!isEnemy(context?.owner, target, gameState?.players)) return false;
                return target?.handCards?.length === 2;
            },
            modifier: () => ({ playBonus: 0.5, reason: 'guohe_target_enemy_2_hand' })
        },
        // 过河拆桥对判定区有乐不思蜀/兵粮寸断的队友提权（帮队友解除负面判定）
        {
            id: 'guohe_target_ally_judge',
            cardKey: 'guohe',
            priority: 8,
            condition: (target, gameState, context) => {
                if (!isAlly(context?.owner, target, gameState?.players)) return false;
                return hasDelayJudge(target);
            },
            modifier: () => ({ playBonus: 1.5, reason: 'guohe_target_ally_judge' })
        },
        // 过河拆桥对判定区有延时锦囊的目标反转标记（用于 wuxie 决策的 target 视角评估）
        // 不加分，只标记反转：target 被拆掉负面延时锦囊 = 受益，从 debuff 反转为 buff
        // 与 guohe_target_ally_judge 独立：后者仅 source 视角选目标用，此规则供 target 视角评估用
        {
            id: 'guohe_judge_invert',
            cardKey: 'guohe',
            priority: 9,
            condition: (target) => hasDelayJudge(target),
            modifier: () => ({ invertForTarget: true, reason: 'guohe_judge_invert' })
        },

        // ============================================
        // ===== 决斗的目标价值 =====
        // ============================================

        // 决斗对空手牌目标提权（无法打出杀响应）
        {
            id: 'juedou_target_no_hand',
            cardKey: 'juedou',
            priority: 8,
            condition: (target) => target && (!target.handCards || target.handCards.length === 0),
            modifier: () => ({ playBonus: 1.5, reason: 'juedou_target_no_hand' })
        },

        // 决斗对手牌差优势提权（自己手牌比目标多 2+ 时，拼杀更可能获胜）
        // 对齐 AIBrain.evaluateJuedou 的 handDiff>2 ×1.2 倍率逻辑（2026-07-23 移除回退路径后补充）
        // 语义：手牌差≥2 时 source 视角净收益提升 0.5 EVU（约等于 1 张杀的博弈优势）
        {
            id: 'juedou_target_hand_diff',
            cardKey: 'juedou',
            priority: 7,
            condition: (target, gameState, context) => {
                if (!target || !context?.owner) return false;
                const ownerHand = context.owner.handCards?.length || 0;
                const targetHand = target.handCards?.length || 0;
                return (ownerHand - targetHand) >= 2;
            },
            modifier: () => ({ playBonus: 0.5, reason: 'juedou_target_hand_diff' })
        },

        // ============================================
        // ===== 乐不思蜀的目标价值 =====
        // ============================================

        // 乐不思蜀对手牌数≥血量-1 的敌人提权（手牌囤积型目标，跳过出牌阶段损失大）
        {
            id: 'lebusishu_target_hand_ge_hp_minus_1',
            cardKey: 'lebusishu',
            priority: 6,
            condition: (target, gameState, context) => {
                if (!isEnemy(context?.owner, target, gameState?.players)) return false;
                if (!target || target.hp <= 0) return false;
                const handCount = target.handCards?.length || 0;
                return handCount >= target.hp - 1;
            },
            modifier: () => ({ playBonus: 1.5, reason: 'lebusishu_target_hand_ge_hp_minus_1' })
        },

        // ============================================
        // ===== 铁索连环的目标价值（多规则可叠加） =====
        // ============================================
        // 用户期望优先级：竖置藤甲敌人(1.5) > 横置队友(1.2) > 普通竖置敌人(1.0)
        // 通过三条独立规则叠加实现

        // 铁索连环对竖置敌人提权（连接敌人，传递伤害）
        {
            id: 'tiesuo_target_vertical_enemy',
            cardKey: 'tiesuo',
            priority: 6,
            condition: (target, gameState, context) => {
                if (!isEnemy(context?.owner, target, gameState?.players)) return false;
                return target && target.chained === false;
            },
            modifier: () => ({ playBonus: 1.0, reason: 'tiesuo_target_vertical_enemy' })
        },
        // 铁索连环对横置队友提权（解除队友横置状态，避免被传递伤害）
        // invertForTarget: true 标记对 target 而言是"受益"（解除横置），从 debuff 反转为 buff
        // 用于 target 视角评估：sourceView = isEnemy ? -targetView : targetView，正确得到正值（收益）
        {
            id: 'tiesuo_target_chained_ally',
            cardKey: 'tiesuo',
            priority: 7,
            condition: (target, gameState, context) => {
                if (!isAlly(context?.owner, target, gameState?.players)) return false;
                return target && target.chained === true;
            },
            modifier: () => ({ playBonus: 1.2, invertForTarget: true, reason: 'tiesuo_target_chained_ally' })
        },
        // 铁索连环对藤甲敌人额外提权（藤甲受火伤+1，连接后传火伤收益大）
        // 与 tiesuo_target_vertical_enemy 叠加：竖置藤甲敌人总 +1.5
        {
            id: 'tiesuo_target_tengjia_enemy',
            cardKey: 'tiesuo',
            priority: 5,
            condition: (target, gameState, context) => {
                if (!isEnemy(context?.owner, target, gameState?.players)) return false;
                return hasArmor(target, 'tengjia');
            },
            modifier: () => ({ playBonus: 0.5, reason: 'tiesuo_target_tengjia_enemy' })
        },
        // 铁索连环对低血量目标提权（hp≤2，横置后受传导伤害更可能致命）
        // 用户需求：针对所有目标（竖置敌人/横置队友）均有低血量加成
        // 与 tiesuo_target_vertical_enemy / tiesuo_target_chained_ally 叠加
        {
            id: 'tiesuo_target_low_hp',
            cardKey: 'tiesuo',
            priority: 4,
            condition: (target) => target && target.hp <= 2,
            modifier: () => ({ playBonus: 0.3, reason: 'tiesuo_target_low_hp' })
        },

        // ============================================
        // ===== 属性杀（火杀/雷杀）铁索连环风险规则（Bug 5，2026-07-15）=====
        // ============================================
        // 官方规则：属性杀对横置目标造成属性伤害时，伤害沿铁索连环传导给所有横置角色。
        // 当友方横置多于敌方时，传导伤害更多落在己方身上，对使用者整体为负收益。
        //
        // 规则 2（权值反转）：属性杀指向横置目标 + 队友横置数 > 敌人横置数 → 权值反转
        //   - 复用 invertForTarget 机制：在 evaluateCardImpactForTarget step4 反转 targetView 符号，
        //     经 _evaluateCardNetValue 阵营反转后，sourceView 由正变负（收益→损失）
        //   - 属性杀非锦囊，wuxie 不会调用 evaluateCardImpactForTarget，故无无懈副作用
        //   - 队友横置数严格大于敌人横置数（用户要求"大于"）
        {
            id: 'elemental_sha_chain_invert',
            cardKey: '*',
            priority: 9,
            condition: (target, gameState, context) => {
                const card = context?.card;
                if (!card || (card.key !== 'huosha' && card.key !== 'leisha')) return false;
                if (!target || target.chained !== true) return false;
                const owner = context?.owner;
                if (!owner) return false;
                const { ally, enemy } = countChainedBySide(owner, context, gameState);
                return ally > enemy;
            },
            modifier: () => ({ invertForTarget: true, reason: 'elemental_sha_chain_invert' })
        },
        // 规则 3（低血队友保护）：属性杀指向横置目标 + 横置队友有 hp≤1 → 适用度 -1.5
        //   - 传导伤害可能直接击杀低血队友，风险极高，强降权
        //   - 横置队友包含使用者自身（自身横置且 hp≤1 时同样触发）
        {
            id: 'elemental_sha_chain_ally_critical',
            cardKey: '*',
            priority: 10,
            condition: (target, gameState, context) => {
                const card = context?.card;
                if (!card || (card.key !== 'huosha' && card.key !== 'leisha')) return false;
                if (!target || target.chained !== true) return false;
                const owner = context?.owner;
                if (!owner) return false;
                // 检查是否存在 hp≤1 的横置队友（含使用者自身）
                const allies = context?.allies;
                if (allies) {
                    const selfCritical = owner.chained && owner.hp <= 1;
                    const allyCritical = allies.some(a => !a.isDead && a.chained && a.hp <= 1);
                    return selfCritical || allyCritical;
                }
                // 回退：gameState.players
                const players = gameState?.players;
                if (!Array.isArray(players)) return false;
                return players.some(p =>
                    !p.isDead && p.chained && p.hp <= 1 &&
                    (p.id === owner.id || isAlly(owner, p, players))
                );
            },
            modifier: () => ({ playBonus: -1.5, reason: 'elemental_sha_chain_ally_critical' })
        },
        // 规则 4（主公致命风险，Bug4 修复 2026-07-27）：
        //   官方规则对齐：属性杀对横置目标造成属性伤害时，伤害沿铁索连环传导给所有横置角色。
        //   当主公也处于横置状态且血量危险时，传导伤害可能直接击杀主公导致游戏结束。
        //   用户需求：让对主公造成致命伤害的行为收益值最大化
        //     - 忠臣视角：负收益最大化（clampMax: BAN 禁止该行为）
        //     - 反贼视角：正收益最大化（playBonus: 3.0 强鼓励）
        //     - 内奸视角：适度鼓励（playBonus: 1.0，内奸希望主公死但需谨慎）
        //     - 主公自身：自伤强降权（playBonus: -2.0）
        //   设计原则：基于 owner.role 数据驱动身份判断，不硬编码技能名/卡牌名
        //   复用设施：isAlly/isEnemy 公共辅助函数（shared/identity_utils.js）
        {
            id: 'elemental_sha_chain_lord_critical',
            cardKey: '*',
            priority: 12,  // 高于 elemental_sha_chain_ally_critical (10)，主公保护优先级最高
            condition: (target, gameState, context) => {
                const card = context?.card;
                if (!card || (card.key !== 'huosha' && card.key !== 'leisha')) return false;
                if (!target || target.chained !== true) return false;
                const owner = context?.owner;
                if (!owner) return false;
                // 场上必须有存活且横置的主公（与目标同链）
                const players = gameState?.players;
                if (!Array.isArray(players)) return false;
                const lord = players.find(p => !p.isDead && p.role === 'lord' && p.chained);
                if (!lord) return false;
                // 主公血量危险（hp ≤ 2 视为致命风险区间）
                if (lord.hp > 2) return false;
                return true;
            },
            modifier: (target, gameState, context) => {
                const owner = context?.owner;
                if (!owner) return {};
                const players = gameState?.players || [];
                const lord = players.find(p => !p.isDead && p.role === 'lord');
                if (!lord) return {};
                // owner 是主公自身：自伤强降权
                if (owner.role === 'lord') {
                    return { playBonus: -2.0, reason: 'elemental_sha_chain_lord_self_damage' };
                }
                // owner 是忠臣（与主公同阵营）：禁止该行为
                if (isAlly(owner, lord, players)) {
                    return { clampMax: CLAMP_PRESETS.BAN, reason: 'elemental_sha_chain_would_kill_lord_loyalist' };
                }
                // owner 是反贼（与主公敌对阵营）：强鼓励
                if (isEnemy(owner, lord, players)) {
                    return { playBonus: 3.0, reason: 'elemental_sha_chain_would_kill_lord_rebel' };
                }
                // owner 是内奸：适度鼓励（内奸希望主公死亡以进入 1v1）
                return { playBonus: 1.0, reason: 'elemental_sha_chain_would_kill_lord_traitor' };
            }
        },

        // ============================================
        // ===== 火攻铁索连环风险规则（Bug 2/5，2026-07-15）=====
        // ============================================
        // 官方规则：火攻造成火焰伤害，对横置目标造成伤害时，伤害沿铁索连环传导给所有横置角色。
        //   与属性杀规则一致，当友方横置多于敌方时，传导伤害更多落在己方身上。
        //   复用公共基础设施：chain_damage_evaluator.countChainedBySide
        // 规则 1（权值反转）：火攻指向横置目标 + 队友横置数 > 敌人横置数 → 权值反转
        //   - 与 elemental_sha_chain_invert 逻辑一致，避免火攻误伤横置队友
        {
            id: 'huogong_chain_invert',
            cardKey: 'huogong',
            priority: 9,
            condition: (target, gameState, context) => {
                if (!target || target.chained !== true) return false;
                const owner = context?.owner;
                if (!owner) return false;
                const { ally, enemy } = countChainedBySide(owner, context, gameState);
                return ally > enemy;
            },
            modifier: () => ({ invertForTarget: true, reason: 'huogong_chain_invert' })
        },
        // 规则 2（低血队友保护）：火攻指向横置目标 + 横置队友有 hp≤1 → 适用度 -1.5
        //   - 传导伤害可能直接击杀低血队友，风险极高，强降权
        //   - 横置队友包含使用者自身（自身横置且 hp≤1 时同样触发）
        {
            id: 'huogong_chain_ally_critical',
            cardKey: 'huogong',
            priority: 10,
            condition: (target, gameState, context) => {
                if (!target || target.chained !== true) return false;
                const owner = context?.owner;
                if (!owner) return false;
                const allies = context?.allies;
                if (allies) {
                    const selfCritical = owner.chained && owner.hp <= 1;
                    const allyCritical = allies.some(a => !a.isDead && a.chained && a.hp <= 1);
                    return selfCritical || allyCritical;
                }
                const players = gameState?.players;
                if (!Array.isArray(players)) return false;
                return players.some(p =>
                    !p.isDead && p.chained && p.hp <= 1 &&
                    (p.id === owner.id || isAlly(owner, p, players))
                );
            },
            modifier: () => ({ playBonus: -1.5, reason: 'huogong_chain_ally_critical' })
        },
        // 规则 3（主公致命风险，Bug4 修复 2026-07-27）：
        //   与 elemental_sha_chain_lord_critical 逻辑一致，针对火攻卡牌
        //   火攻对横置目标造成火焰伤害时，伤害沿铁索连环传导给所有横置角色
        //   复用 isAlly/isEnemy 公共辅助函数，基于 owner.role 数据驱动身份判断
        {
            id: 'huogong_chain_lord_critical',
            cardKey: 'huogong',
            priority: 12,
            condition: (target, gameState, context) => {
                if (!target || target.chained !== true) return false;
                const owner = context?.owner;
                if (!owner) return false;
                const players = gameState?.players;
                if (!Array.isArray(players)) return false;
                const lord = players.find(p => !p.isDead && p.role === 'lord' && p.chained);
                if (!lord) return false;
                if (lord.hp > 2) return false;
                return true;
            },
            modifier: (target, gameState, context) => {
                const owner = context?.owner;
                if (!owner) return {};
                const players = gameState?.players || [];
                const lord = players.find(p => !p.isDead && p.role === 'lord');
                if (!lord) return {};
                if (owner.role === 'lord') {
                    return { playBonus: -2.0, reason: 'huogong_chain_lord_self_damage' };
                }
                if (isAlly(owner, lord, players)) {
                    return { clampMax: CLAMP_PRESETS.BAN, reason: 'huogong_chain_would_kill_lord_loyalist' };
                }
                if (isEnemy(owner, lord, players)) {
                    return { playBonus: 3.0, reason: 'huogong_chain_would_kill_lord_rebel' };
                }
                return { playBonus: 1.0, reason: 'huogong_chain_would_kill_lord_traitor' };
            }
        },

        // ============================================
        // ===== 防具降权规则（通配，对杀类卡牌生效） =====
        // ============================================
        // 无视防具武器：condition 中判断使用者是否装备了无视防具的武器（青钢剑等）
        // 有无视防具 → 不降权；无 → 执行降权

        // 仁王盾免疫黑色杀（普通杀/火杀/雷杀中的黑色牌面）
        // 通配规则，condition 中精确判断卡牌是否为杀类 + 是否为黑色
        {
            id: 'renwang_black_sha',
            cardKey: '*',
            priority: 10,
            condition: (target, gameState, context) => {
                if (!hasArmor(target, 'renwang')) return false;
                if (ownerIgnoresArmor(context)) return false;  // 无视防具
                const card = context?.card;
                if (!isShaCard(card)) return false;
                return isBlackCard(card);
            },
            modifier: () => ({ clampMax: CLAMP_PRESETS.BAN, reason: 'renwang_black_sha' })
        },
        // 藤甲免疫普通杀（仅普通杀 sha，不含火杀/雷杀）
        // 火杀对藤甲伤害+1（已在 huosha_target_tengjia 提权）；雷杀对藤甲正常伤害
        {
            id: 'tengjia_normal_sha',
            cardKey: 'sha',
            priority: 10,
            condition: (target, gameState, context) => {
                if (!hasArmor(target, 'tengjia')) return false;
                if (ownerIgnoresArmor(context)) return false;  // 无视防具
                return true;  // 仅普通杀 sha 触发
            },
            modifier: () => ({ clampMax: CLAMP_PRESETS.BAN, reason: 'tengjia_normal_sha' })
        },
        // 八卦阵概率闪避杀（普通杀/火杀/雷杀）：降权（不归零，因概率生效）
        {
            id: 'bagua_sha',
            cardKey: '*',
            priority: 8,
            condition: (target, gameState, context) => {
                if (!hasArmor(target, 'bagua')) return false;
                if (ownerIgnoresArmor(context)) return false;  // 无视防具
                return isShaCard(context?.card);
            },
            modifier: () => ({ playBonus: -0.5, reason: 'bagua_sha' })
        },

        // ============================================
        // ===== AOE 伤害类锦囊的目标价值（南蛮入侵/万箭齐发） =====
        // ============================================
        // 源自旧 evaluateAOE 的规则点：
        //   - 低血队友（hp≤2）受伤可能直接死亡 → 大幅降权
        //   - 低血敌人（hp≤2）受伤可能直接击杀 → 提权
        // 这些是 per-target 规则，AOE 累加时通过 _evaluateCardNetValue 自动生效
        // 注：source-side 整体局势判断（敌人数对比、自己无响应等）属于 context_rules 范畴

        // 南蛮入侵对低血量队友降权（避免误杀友军）
        {
            id: 'nanman_target_low_hp_ally',
            cardKey: 'nanman',
            priority: 9,
            condition: (target, gameState, context) => {
                if (!isAlly(context?.owner, target, gameState?.players)) return false;
                return target && target.hp <= 2;
            },
            modifier: () => ({ playBonus: -1.5, reason: 'nanman_target_low_hp_ally' })
        },
        // 万箭齐发对低血量队友降权（避免误杀友军）
        {
            id: 'wanjian_target_low_hp_ally',
            cardKey: 'wanjian',
            priority: 9,
            condition: (target, gameState, context) => {
                if (!isAlly(context?.owner, target, gameState?.players)) return false;
                return target && target.hp <= 2;
            },
            modifier: () => ({ playBonus: -1.5, reason: 'wanjian_target_low_hp_ally' })
        },
        // 南蛮入侵对低血量敌人提权（可能直接击杀）
        {
            id: 'nanman_target_low_hp_enemy',
            cardKey: 'nanman',
            priority: 7,
            condition: (target, gameState, context) => {
                if (!isEnemy(context?.owner, target, gameState?.players)) return false;
                return target && target.hp <= 2;
            },
            modifier: () => ({ playBonus: 1.0, reason: 'nanman_target_low_hp_enemy' })
        },
        // 万箭齐发对低血量敌人提权（可能直接击杀）
        {
            id: 'wanjian_target_low_hp_enemy',
            cardKey: 'wanjian',
            priority: 7,
            condition: (target, gameState, context) => {
                if (!isEnemy(context?.owner, target, gameState?.players)) return false;
                return target && target.hp <= 2;
            },
            modifier: () => ({ playBonus: 1.0, reason: 'wanjian_target_low_hp_enemy' })
        },

        // ============================================
        // ===== 桃（tao）的目标价值（M5 修复，2026-07-27）=====
        // ============================================
        // 根因分析：
        //   - AI 决策用桃时，_filterCardTargets 根据 effectType='buff' 推断 side='ally'
        //   - _filterBySide 筛选己方所有玩家作为候选（包括满血玩家）
        //   - target_rules.js 缺少桃的满血目标降权规则 → 满血目标价值评估为正常值
        //   - AI 可能选择满血目标用桃（canUseCard 在执行时拦截，但 AI 决策浪费且可能绕过）
        // 修复策略（遵循硬性规则 1/6：不硬编码，通过规则表配置 AI 决策）：
        //   - 桃对满血目标降权 clampMax=AVOID（与 taoyuan_target_full_hp 一致）
        //   - 桃对受伤队友提权（最大化治疗收益，与 taoyuan_target_wounded_ally 对称）
        //   - 桃对低血量队友额外提权（紧急救援，与 taoyuan_target_hp1/hp2 对称）
        // 复用 taoyuan 同款规则模式，保持双端一致

        // 桃对满血目标降权（治疗无收益）
        {
            id: 'tao_target_full_hp',
            cardKey: 'tao',
            priority: 8,
            condition: (target) => target && target.hp >= target.maxHp,
            modifier: () => ({ clampMax: CLAMP_PRESETS.AVOID, reason: 'tao_target_full_hp' })
        },
        // 桃对受伤队友提权（最大化治疗收益）
        {
            id: 'tao_target_wounded_ally',
            cardKey: 'tao',
            priority: 7,
            condition: (target, gameState, context) => {
                if (!isAlly(context?.owner, target, gameState?.players)) return false;
                return target && target.hp < target.maxHp;
            },
            modifier: () => ({ playBonus: 1.0, reason: 'tao_target_wounded_ally' })
        },
        // 桃对血量=1目标提权（非满血时生效，紧急救援）
        {
            id: 'tao_target_hp1',
            cardKey: 'tao',
            priority: 5,
            condition: (target) => target && target.hp <= 1 && target.hp < target.maxHp,
            modifier: () => ({ playBonus: 0.7, reason: 'tao_target_hp1' })
        },
        // 桃对血量=2目标提权（非满血时生效）
        {
            id: 'tao_target_hp2',
            cardKey: 'tao',
            priority: 4,
            condition: (target) => target && target.hp === 2 && target.hp < target.maxHp,
            modifier: () => ({ playBonus: 0.3, reason: 'tao_target_hp2' })
        },
        // 桃对主公血量=1额外提权（非满血时生效，忠臣保护主公）
        {
            id: 'tao_target_lord_hp1',
            cardKey: 'tao',
            priority: 8,
            condition: (target, gameState, context) => {
                return target && target.role === 'lord' && target.hp <= 1 && target.hp < target.maxHp;
            },
            modifier: () => ({ playBonus: 2.0, reason: 'tao_target_lord_hp1' })
        },
        // 桃对主公血量=2额外提权（非满血时生效）
        {
            id: 'tao_target_lord_hp2',
            cardKey: 'tao',
            priority: 7,
            condition: (target, gameState, context) => {
                return target && target.role === 'lord' && target.hp === 2 && target.hp < target.maxHp;
            },
            modifier: () => ({ playBonus: 0.5, reason: 'tao_target_lord_hp2' })
        },

        // ============================================
        // ===== 桃园结义的目标价值 =====
        // ============================================
        // 源自旧 evaluateTaoyuan 的规则点：
        //   - 满血目标无治疗收益 → 降权（接近 0 价值）
        //   - 受伤队友有治疗收益 → 提权

        // 桃园结义对满血目标降权（治疗无收益）
        {
            id: 'taoyuan_target_full_hp',
            cardKey: 'taoyuan',
            priority: 8,
            condition: (target) => target && target.hp >= target.maxHp,
            modifier: () => ({ clampMax: CLAMP_PRESETS.AVOID, reason: 'taoyuan_target_full_hp' })
        },
        // 桃园结义对受伤队友提权（最大化治疗收益）
        {
            id: 'taoyuan_target_wounded_ally',
            cardKey: 'taoyuan',
            priority: 7,
            condition: (target, gameState, context) => {
                if (!isAlly(context?.owner, target, gameState?.players)) return false;
                return target && target.hp < target.maxHp;
            },
            modifier: () => ({ playBonus: 1.0, reason: 'taoyuan_target_wounded_ally' })
        },
        // 桃园结义对血量=1目标提权（非满血时生效）
        {
            id: 'taoyuan_target_hp1',
            cardKey: 'taoyuan',
            priority: 5,
            condition: (target) => target && target.hp <= 1 && target.hp < target.maxHp,
            modifier: () => ({ playBonus: 0.7, reason: 'taoyuan_target_hp1' })
        },
        // 桃园结义对血量=2目标提权（非满血时生效）
        {
            id: 'taoyuan_target_hp2',
            cardKey: 'taoyuan',
            priority: 4,
            condition: (target) => target && target.hp === 2 && target.hp < target.maxHp,
            modifier: () => ({ playBonus: 0.3, reason: 'taoyuan_target_hp2' })
        },
        // 桃园结义对主公血量=1额外提权（非满血时生效）
        {
            id: 'taoyuan_target_lord_hp1',
            cardKey: 'taoyuan',
            priority: 8,
            condition: (target, gameState, context) => {
                return target && target.role === 'lord' && target.hp <= 1 && target.hp < target.maxHp;
            },
            modifier: () => ({ playBonus: 2.0, reason: 'taoyuan_target_lord_hp1' })
        },
        // 桃园结义对主公血量=2额外提权（非满血时生效）
        {
            id: 'taoyuan_target_lord_hp2',
            cardKey: 'taoyuan',
            priority: 7,
            condition: (target, gameState, context) => {
                return target && target.role === 'lord' && target.hp === 2 && target.hp < target.maxHp;
            },
            modifier: () => ({ playBonus: 0.5, reason: 'taoyuan_target_lord_hp2' })
        },
        // 桃园结义：内奸自身hp=1时强制使用（高额提权确保self sourceView压倒敌人负值）
        {
            id: 'taoyuan_traitor_self_critical',
            cardKey: 'taoyuan',
            priority: 10,
            condition: (target, gameState, context) => {
                const owner = context?.owner;
                if (!owner || owner.role !== 'traitor') return false;
                if (owner.id !== target.id) return false;
                return owner.hp <= 1;
            },
            modifier: () => ({ playBonus: 15.0, reason: 'taoyuan_traitor_self_critical' })
        },

        // ============================================
        // ===== 阵营保护规则（B03/B04/B09，2026-07-22）=====
        // ============================================
        // 用户需求：避免 AI 用攻击性卡牌误伤队友 + 避免铁索连环连接竖置队友
        // 设计原则：通过 clampMax=BAN（0.1）钳制目标价值，使 AI 几乎不会选择盟友作为攻击目标
        // 复用已有基础设施：__CARD_TABLE（卡牌属性表）、isAlly（阵营判定）、isDelayTrickCard（延时锦囊判定）

        // 规则 1：直接攻击类卡牌禁盟友
        // 覆盖范围：杀类(sha/huosha/leisha)、决斗(juedou)、火攻(huogong)、借刀杀人(jiedao)
        //   — 这些卡牌 effectType='debuff' 且无 isAoe/isDelayTrick/filterSide='any' 标记
        // 排除范围：
        //   - AOE（nanman/wanjian）：已有 nanman/wanjian_target_low_hp_ally 降权规则
        //   - 延时锦囊（lebusishu/bingliang/shandian）：可对敌人使用，不应禁盟友（内奸场景）
        //   - 铁索连环（tiesuo）：filterSide='any'，有单独的 tiesuo_ban_vertical_ally 规则
        //   - 顺手牵羊(shunshou)/过河拆桥(guohe)：可拆盟友判定区负面锦囊，已有 _target_ally_judge 正向规则
        // 自身也包括在盟友内（isAlly 对 owner.id===target.id 返回 true），禁自己攻击自己
        {
            id: 'direct_attack_ban_ally',
            cardKey: '*',
            priority: 10,
            condition: (target, gameState, context) => {
                if (!isAlly(context?.owner, target, gameState?.players)) return false;
                const card = context?.card;
                if (!card) return false;
                const entry = __CARD_TABLE[card.key];
                if (!entry || entry.effectType !== 'debuff') return false;
                if (entry.isAoe) return false;
                if (isDelayTrickCard(card)) return false;
                if (entry.filterSide === 'any') return false;
                // 顺手牵羊/过河拆桥可拆盟友判定区负面锦囊（已有正向规则 _target_ally_judge）
                if (card.key === 'shunshou' || card.key === 'guohe') return false;
                return true;
            },
            modifier: () => ({ filter: true, clampMax: CLAMP_PRESETS.BAN, reason: 'direct_attack_ban_ally' })
        },

        // 规则 2：铁索连环禁竖置盟友
        // 官方规则：铁索连环可横置/解除横置目标。对竖置盟友使用 = 横置盟友（负面，使其受传导伤害）
        // 对横置盟友使用 = 解除横置（正面，已有 tiesuo_target_chained_ally playBonus:1.2 提权）
        // 本规则仅禁"竖置盟友"（target.chained===false），不影响"横置盟友"解除操作
        {
            id: 'tiesuo_ban_vertical_ally',
            cardKey: 'tiesuo',
            priority: 10,
            condition: (target, gameState, context) => {
                if (!isAlly(context?.owner, target, gameState?.players)) return false;
                return target && target.chained === false;
            },
            modifier: () => ({ filter: true, clampMax: CLAMP_PRESETS.BAN, reason: 'tiesuo_ban_vertical_ally' })
        },
        // 规则 3：铁索连环禁横置敌人
        // 对横置敌人使用 = 解除横置（负面，帮敌人脱离传导链，对己方有害）
        // 与 tiesuo_ban_vertical_ally 对称：竖置盟友禁、横置敌人禁
        // 仅允许：横置盟友（解除）+ 竖置敌人（横置）两类正收益目标
        {
            id: 'tiesuo_ban_chained_enemy',
            cardKey: 'tiesuo',
            priority: 10,
            condition: (target, gameState, context) => {
                if (!isEnemy(context?.owner, target, gameState?.players)) return false;
                return target && target.chained === true;
            },
            modifier: () => ({ filter: true, clampMax: CLAMP_PRESETS.BAN, reason: 'tiesuo_ban_chained_enemy' })
        }
    ];

    // ===== 公共辅助函数：硬过滤判定 =====
    // 检查目标是否被任何 target_rule 标记为 filter:true（硬过滤）
    // 与 clampMax 软钳制不同，filter:true 表示目标完全不合法，应在候选收集阶段直接排除
    // 复用场景：ActionDecisionEngine._getValidCardTargets 候选过滤、BaseSkill 目标选择等
    function isTargetHardBanned(owner, target, card, players) {
        if (!owner || !target || !card) return false;
        const gameState = { players: players || [] };
        const context = { owner, card };
        for (const rule of TARGET_RULES) {
            if (rule.cardKey !== '*' && rule.cardKey !== card.key) continue;
            if (rule.condition && rule.condition(target, gameState, context)) {
                const mod = rule.modifier ? rule.modifier(target, gameState, context) : {};
                if (mod.filter === true) return true;
            }
        }
        return false;
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { TARGET_RULES, CLAMP_PRESETS, isTargetHardBanned };
    } else {
        window.TARGET_RULES = TARGET_RULES;
        window.CLAMP_PRESETS = CLAMP_PRESETS;
        window.isTargetHardBanned = isTargetHardBanned;
    }
})();
