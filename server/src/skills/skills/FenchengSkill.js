/**
 * FenchengSkill - 焚城（李儒）
 *
 * 技能描述：限定技，出牌阶段，你可以令所有其他角色依次选择弃置X张手牌或受到2点火焰伤害（X为上一个选择弃置的角色弃置的牌数+1）。
 *
 * 技能类型：LimitedSkill（限定技，整局游戏只能使用一次）+ ActiveSkill
 * 触发时点：onActivateSkill（出牌阶段发动）
 *
 * 设计说明（方案 E：技能类化迁移，第 18 批 18.3）：
 * - 完美复刻 SkillExecutor.executeFencheng 旧实现（SkillExecutor.js:1635-1696, 61 行）
 * - **官方规则完全对齐**（2026-06-12 用户硬约束审核）：
 *   - ⚠️ 三国杀完整规则.md + 三国杀规则流程细则.md **无焚城记录**（官方主文档空缺）
 *   - ✅ 三国杀规则审核与测试案例.md:1258-1277（**仅作参考**）："限定技+弃X张/受2点火伤"
 *   - ✅ 限定技限制：checkSkillLimit('fencheng', player.id) 检查
 *   - ✅ revealBehavior = 'prompt'（与元数据一致）
 * - **P0 BUG 修复**：旧实现 executeFencheng **没有限定技检查**（checkSkillLimit 缺失），新 Skill 类补上
 *
 * 死代码清理（已完成，2026-06-12 第 18 批）：
 * - SkillExecutor.executeFencheng (SkillExecutor.js:1635-1696) 61 行旧函数体完全删除
 * - SkillExecutor.registerHandler('fencheng') 旧绑定 → 改为 lambda 返回错误 stub
 * - 改为统一 dispatchTiming('onActivateSkill', context, player) 路由 + skillMigration.fencheng 守卫
 *
 * AI 决策（用户决定 2026-06-12：智能 AI）：
 * - 发动条件：场上至少 2 个其他角色（避免无意义）
 * - 默认智能发动（限定技，关键控场）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md 第 18 批记录）：
 * - 客户端 trigger='phaseUse'（与 shared/skills.js:629 一致）
 * - 客户端 `handleFencheng` 联机分支调旧 executeFencheng，需走 SkillRegistry
 * - 客户端可能无限定技检查（已记入 client 文档）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS, SKILL_TYPES } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

// AOE 目标间展示延时（fastMode 下 sleep 自动短路为 0）
const AOE_TARGET_DELAY = TIMEOUT_CONFIG.GAME_FLOW_DELAYS.AOE_TARGET;

export class FenchengSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: 'limited',
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']
        }, engine);
    }

    /**
     * 出牌阶段时点：焚城发动（限定技）
     * @param {object} ctx - onActivateSkill 上下文
     *   - player: 发动者
     *   - skillId: 技能 ID
     *   - additionalData: 附加数据（P47 confirmed 等）
     * @param {Player} self - 焚城拥有者（李儒）
     *
     * 注：phase 守卫已由 GameEngine.activateSkill 入口统一检查（L3319: phase !== PLAY → 拒绝）
     *     此处不再重复检查 ctx.phase（activateCtx 不含 phase 字段，旧守卫导致技能永远不执行）
     */
    async onActivateSkill(ctx, self) {
        // onActivateSkill 是通用时点（多个技能类都会订阅），必须先按 ctx.skillId 过滤
        if (ctx?.skillId !== 'fencheng') return;
        if (!self || self.isDead) return;
        if (!self.hasSkill('焚城')) return;
        if (ctx?.player?.id !== self.id) return;  // 仅自己发动

        const e = this.engine;

        // 1. 限定技检查（修复旧实现 P0 BUG）
        const limitCheck = e.checkSkillLimit ? e.checkSkillLimit('fencheng', self.id) : { allowed: true };
        if (!limitCheck.allowed) {
            ctx.cancelled = true;
            ctx.cancelReason = 'already_used';
            return;
        }

        // 场上至少 1 个其他角色才能发动
        const otherPlayers = e.players.filter(p => !p.isDead && p.id !== self.id);
        if (otherPlayers.length === 0) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_other_players';
            return;
        }

        // 2. 询问（"可以"语义）
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useFencheng = true;
        if (!ctx.additionalData?.confirmed) {
            useFencheng = await e.askSkillUse(self, {
                responseType: 'fencheng',
                skillName: '焚城',
                reason: `是否发动限定技【焚城】令所有其他角色依次选择弃牌或受火伤？`
            });
        }
        if (!useFencheng) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 3. 标记限定技已用
        if (e.markSkillLimit) e.markSkillLimit('fencheng', self.id);

        // 技能激活日志由技能类自行输出
        e.log(`${e.getPlayerLogName(self)} 发动限定技【焚城】`, 'skill', {
            playerId: self.id,
            skillId: 'fencheng'
        });

        // 5. 依次处理其他角色
        const currentIndex = e.players.findIndex(p => p.id === self.id);
        const orderedOthers = [];
        for (let i = 1; i < e.players.length; i++) {
            const idx = (currentIndex + i) % e.players.length;
            if (!e.players[idx].isDead) {
                orderedOthers.push(e.players[idx]);
            }
        }

        let lastDiscardCount = 0;
        const results = [];
        let isFirstFenchengTarget = true;

        for (const target of orderedOthers) {
            // 第 25 批重构（2026-07-09）：游戏结束守卫双重保险
            // 1. 核心入口（dealDamageAsync/discardCard）在 gameState='ended' 时返回 {success:false}
            // 2. 时点系统统一拦截，不再 dispatch 任何时点
            // 3. 此处保留前置检查作为显式 break 点，避免循环继续做无意义工作
            if (e.gameState === 'ended') break;
            if (target.isDead) continue;

            // AOE 目标间展示延时（第一个目标除外），让客户端有足够时间展示每个目标的选择/伤害/弃牌
            if (!isFirstFenchengTarget) {
                await e.sleep(AOE_TARGET_DELAY);
            }
            isFirstFenchengTarget = false;

            const minDiscard = lastDiscardCount + 1;
            const handCount = target.handCards?.length || 0;
            const canDiscard = handCount >= minDiscard;

            let choice = canDiscard ? 'discard' : 'damage';
            let discardedCount = 0;

            if (choice === 'discard') {
                // 玩家选择：可主动选弃 X 张（X >= minDiscard），或受 2 火伤
                const resp = await e.requestPlayerChoice(target, 'fencheng_choice', {
                    emitData: {
                        reason: `【焚城】请选择：弃${minDiscard}张手牌或受 2 点火焰伤害`,
                        minDiscard,
                        handCount,
                        canDiscard: true
                    },
                    aiChoice: () => ({ choice: 'discard' }),
                    parseResponse: (r) => ({ choice: r.choice || 'discard' })
                });

                if (resp && resp.choice === 'damage') {
                    choice = 'damage';
                } else {
                    // 弃 minDiscard 张
                    // 复用 pickLowestValueCards 统一入口（self_discard 场景，选价值最低的牌）
                    // 避免随机 slice(-n) 弃掉高价值牌（桃/无懈可击等）
                    const n = Math.min(handCount, minDiscard);
                    discardedCount = n;
                    if (n > 0) {
                        const discarded = this.pickLowestValueCards(target.handCards, target, n, {
                            reason: 'fencheng'
                        });
                        e.log(`${e.getPlayerLogName(target)} 弃置了${n}张牌：${discarded.map(c => Utils.formatCard(c)).join('、')}`, 'card', {
                            playerId: target.id,
                            cards: discarded.map(c => ({ id: c.id, name: c.name, suit: c.suit, rank: c.rank }))
                        });
                        for (const c of discarded) {
                            await e.discardCard(target, c, { reason: 'fencheng', silentLog: true });
                        }
                    }
                    lastDiscardCount = n;
                }
            }

            if (choice === 'damage') {
                // 第 24 批修复（2026-07-09）：dealDamageAsync 内部已输出详细伤害日志
                // （含来源、类型、剩余体力），此处不再重复输出简略伤害日志
                await e.dealDamageAsync(target, self, 2, 'fire');
                lastDiscardCount = 0;
            }

            results.push({
                playerId: target.id,
                choice,
                discardedCount
            });
        }

        ctx.result = {
            success: true,
            triggered: true,
            results,
            limited: true
        };

        return { success: true, triggered: true, results, limited: true };
    }

    /**
     * AI 决策：限定技默认发动（关键控场）
     *
     * 注意：实际是否发动由 ActionDecisionEngine 通过 customEvaluate 的净收益
     * + riskLevel=4 阈值（5.0 EVU）双重过滤决定。这里只做基础可用性检查。
     *
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        if (player.isDead) return { activate: false, reason: 'dead' };
        const others = (gameState?.players || this.engine?.players || []).filter(p => !p.isDead && p.id !== player.id);
        if (others.length === 0) return { activate: false, reason: 'no_targets' };
        return { activate: true, reason: 'fencheng_smart' };
    }

    /**
     * 自定义评估函数（v4：专门评估焚城的 AOE 净收益）
     *
     * 评估逻辑（基于官方规则）：
     * - 焚城令所有其他角色依次选择：弃X张手牌 或 受2点火焰伤害
     * - X = 上一个选择弃置的角色弃置的牌数 + 1（首个角色 X=1）
     * - 选择受伤害 → lastDiscardCount 重置为 0
     * - 选择弃牌 → lastDiscardCount = 该角色实际弃牌数
     *
     * AI 选择策略（损失最小化）：
     * - 弃X张损失 = X × 1.0 EVU（CARD_VALUE_UNIT）
     * - 受2火伤损失 = 2 × 2.0 EVU × (低血?1.5:1.0)（HP_TO_CARD_RATE + HP_CRITICAL_MULTIPLIER）
     * - 取较小值作为该角色的实际损失
     * - 若手牌不足 minDiscard → 必受2火伤
     *
     * 净收益计算：
     * - 敌人损失为正收益（自己净赚）
     * - 友军损失为负收益（自己净亏）
     * - 自身不参与焚城，无影响
     *
     * 重构（2026-07-15，公共设施复用）：
     *   铁索连环传导评估逻辑已提取为公共基础设施 shared/chain_damage_evaluator.js，
     *   通过 SkillRegistry 统一入口调用：
     *   - shouldAbortByChainRisk：横置队友比敌人少至少N个才允许发动
     *   - getEffectiveElementalDamage：防具修正后的实际属性伤害
     *   - evaluateChainDamageNetValue：传导伤害净收益计算
     *   后续新增属性伤害技能可直接复用同一套接口，无需重复实现。
     *
     * @param {Player} player - 发动者
     * @param {object} context - 决策上下文
     * @param {object} calculator - ActionWeightCalculator 实例
     * @returns {number} 净收益权重（EVU），≤0 返回 0（不建议发动）
     */
    customEvaluate(player, context, calculator) {
        const aiBrain = this.engine?.aiBrain;
        if (!aiBrain) return 0;

        // 按行动顺序遍历其他角色（与 onActivateSkill 一致）
        const others = this._getOrderedOthers(player);
        if (others.length === 0) return 0;

        const HP_VALUE = 2.0;       // 1 HP = 2.0 EVU（HP_TO_CARD_RATE）
        const CARD_VALUE = 1.0;    // 1 Card = 1.0 EVU
        const LOW_HP_THRESHOLD = 2;
        const LOW_HP_MULT = 1.5;
        const BASE_FIRE_DAMAGE = 2; // 焚城基础火伤2点

        // 复用公共基础设施：shared/chain_damage_evaluator.js（通过 SkillRegistry 统一入口）
        const skillRegistry = this.engine?.skillRegistry;
        const isEnemyFn = (src, tgt) => aiBrain.isEnemy(src, tgt);

        // 传导评估需包含自身（用户要求 2026-07-22：不用特别检测自身，以友方跟敌方对比）
        // others 仅含其他角色（焚城主循环用），allPlayers 含自身（传导评估用）
        const allPlayers = (this.engine?.players || []).filter(p => !p.isDead);

        // 发动条件（用户硬约束）：横置队友数比横置敌人少至少 2 个时才发动
        // 焚城造成火焰伤害会沿铁索传导，若己方横置角色多则传导风险大于收益
        if (skillRegistry?.shouldAbortByChainRisk) {
            if (skillRegistry.shouldAbortByChainRisk(player, allPlayers, isEnemyFn, 2)) return 0;
        }

        let netValue = 0;
        let lastDiscardCount = 0;

        for (const p of others) {
            const minDiscard = lastDiscardCount + 1;
            const handCount = p.handCards?.length || 0;
            const canDiscard = handCount >= minDiscard;

            // 复用公共函数：getEffectiveElementalDamage（防具修正——藤甲火伤+1、白银狮子伤害上限1）
            const fireDamage = skillRegistry?.getEffectiveElementalDamage
                ? skillRegistry.getEffectiveElementalDamage(p, BASE_FIRE_DAMAGE, 'fire')
                : BASE_FIRE_DAMAGE;

            // 该角色的损失值（EVU，正数）
            let lossValue;
            let willTakeFireDamage = false;
            if (!canDiscard) {
                // 手牌不足 → 必受火伤
                lossValue = fireDamage * HP_VALUE * (p.hp <= LOW_HP_THRESHOLD ? LOW_HP_MULT : 1.0);
                lastDiscardCount = 0;  // 受伤重置 X
                willTakeFireDamage = true;
            } else {
                // 可选择：弃X张 vs 受火伤，AI 取损失较小者
                const discardLoss = minDiscard * CARD_VALUE;
                const damageLoss = fireDamage * HP_VALUE * (p.hp <= LOW_HP_THRESHOLD ? LOW_HP_MULT : 1.0);
                if (discardLoss <= damageLoss) {
                    lossValue = discardLoss;
                    lastDiscardCount = minDiscard;
                } else {
                    lossValue = damageLoss;
                    lastDiscardCount = 0;  // 选择受伤害，重置 X
                    willTakeFireDamage = true;
                }
            }

            // 敌人损失为正收益，友军损失为负收益
            const isEnemy = aiBrain.isEnemy(player, p);
            netValue += isEnemy ? lossValue : -lossValue;

            // 铁索连环传导——若该角色受火伤且横置，传导到其他横置角色
            // 复用公共函数：evaluateChainDamageNetValue（含防具修正，自身自然归入友方对比）
            // baseDamage 传该目标的已修正火伤值，传导目标防具在公共函数内独立修正（与原实现一致）
            // players 传 allPlayers（含自身）：用户要求不以特别检测自身的方式评估传导风险
            if (willTakeFireDamage && p.chained && skillRegistry?.evaluateChainDamageNetValue) {
                netValue += skillRegistry.evaluateChainDamageNetValue({
                    source: player,
                    originTarget: p,
                    players: allPlayers,
                    baseDamage: fireDamage,
                    damageType: 'fire',
                    isEnemyFn: isEnemyFn,
                    hpValue: HP_VALUE,
                    lowHpThreshold: LOW_HP_THRESHOLD,
                    lowHpMult: LOW_HP_MULT
                });
            }
        }

        return netValue > 0 ? netValue : 0;
    }

    /**
     * 按行动顺序获取其他存活角色（与 onActivateSkill 一致）
     * @param {Player} player - 发动者
     * @returns {Player[]}
     */
    _getOrderedOthers(player) {
        const e = this.engine;
        if (!e?.players) return [];
        const currentIndex = e.players.findIndex(p => p.id === player.id);
        if (currentIndex === -1) return [];
        const ordered = [];
        for (let i = 1; i < e.players.length; i++) {
            const idx = (currentIndex + i) % e.players.length;
            if (!e.players[idx].isDead) {
                ordered.push(e.players[idx]);
            }
        }
        return ordered;
    }
}

export const FENCHENG_META = {
    id: 'fencheng',
    name: '焚城',
    source: SKILL_SOURCES.HERO,
    type: 'limited',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'ALL_OTHERS',
    triggers: ['onActivateSkill'],
    revealBehavior: 'prompt',
    description: '限定技，出牌阶段，你可以令所有其他角色依次选择弃置X张手牌或受到2点火焰伤害（X为上一个选择弃置的角色弃置的牌数+1）。',
    heroId: 'liru',
    isLordSkill: false,
    isLimited: true
};
