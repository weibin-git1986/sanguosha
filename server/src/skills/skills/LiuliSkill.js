/**
 * LiuliSkill - 流离（大乔）
 *
 * 技能描述：当你成为【杀】的目标后，你可以弃置一张牌并选择你攻击范围内的一名其他角色，
 *          将此【杀】转移给该角色。
 *
 * 技能类型：ActiveSkill（主动发动型）
 * 触发方式：afterTargeted 时点
 *
 * 设计说明（方案 E：技能类化迁移，第 22 批）：
 * - 挂 afterTargeted 时点（杀成为目标后）
 * - **官方规则完全对齐**：
 *   - 触发时点：成为【杀】的目标**之后**（afterTargeted）
 *   - "弃置一张牌" = 主动弃 1 张（手牌/装备）
 *   - 选择大乔**攻击范围内**的一名其他角色（除大乔自己 + 杀的使用者）
 *   - 将此【杀】**转移**给新目标（不影响使用者、卡牌）
 *   - **连续转移**：用户决策 2026-06-12 - "不限制，可连续转移"（不阻止新目标再次流离）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.liuli 开关切换）：
 * - GameEngine.handleTimingAfterTargeted (GameEngine.js:5304-5374, 内联 ~60 行)
 * - ShaUseSystem.js:75-82 消费 context.newTarget 重新调用 executeSha
 *
 * 转移机制（与现有实现保持一致）：
 * - 设置 context.redirected = true; context.newTarget = newTarget
 * - ShaUseSystem 检测后递归调用 e.executeSha(attacker, newTarget, { ..., liuliRedirected: true })
 * - 新目标重新走 beforeTargeted → onTargeted → afterTargeted 流程
 * - **递归流离**：如新目标也是大乔 + 满足条件，可再次流离（用户决策不限制）
 *
 * AI 策略（用户决定 2026-06-12：智能 AI）：
 * - 是否发动：成为杀目标 + 有可弃的牌 + 攻击范围内有可转移的角色 → 发动
 * - 目标选择：选 hp 最少的攻击范围内其他角色
 * - 弃牌选择：选价值最低的牌
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='becomeTarget'（UI 分类字段）
 * - 客户端 AI 是 random → 现 Skill 类已完善为智能 AI
 * - 元数据已统一为 ACTIVE 类型
 */

import { BaseSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

export class LiuliSkill extends BaseSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: SKILL_TYPES.ACTIVE,
            behavior: SKILL_BEHAVIORS.TRIGGER,
            triggers: ['afterTargeted']
        }, engine);
    }

    /**
     * 暗将状态下允许时点触发（2026-07-25 架构修复）
     * 流离亮将时机=成为杀目标时询问发动（玩家选择发动时由 checkAndRevealForSkill 亮将）
     * 重写返回 true，让 _collectTimingCandidates 的 isHidden 守卫放行
     * isOwnedBy 检查确保只有被杀目标（流离拥有者）才执行逻辑
     */
    shouldDispatchWhenHidden() {
        return true;
    }

    /**
     * 杀成为目标时点
     * 完美复刻 官方规则"当你成为【杀】的目标后，你可以弃置一张牌并选择你攻击范围内的一名其他角色，将此【杀】转移给该角色"
     *
     * 拥有者检查（2026-07-25 架构修复）：
     * - triggerTiming 阶段2 按座次遍历所有玩家，每个玩家的流离实例都会被调用
     * - 必须检查 this.isOwnedBy(player)，确保只有流离拥有者（被杀目标）才执行逻辑
     * - player 参数 = 被遍历的玩家（dispatchTiming 第三参数）
     *
     * @param {object} ctx - afterTargeted context
     *   { source, target, cardKey, card, redirected, newTarget }
     * @param {Player} player - 被遍历的玩家（应等于 ctx.target 即被杀目标才执行）
     */
    async onAfterTargeted(ctx, player) {
        if (!ctx || !player || player.isDead) return;
        if (ctx.cardKey !== 'sha') return;
        if (ctx.redirected) return;  // 已被流离转移过的不再处理（避免循环）

        // 拥有者检查（2026-07-25 架构修复）：
        // triggerTiming 阶段2 遍历所有玩家，每个玩家的流离实例都会被调用
        // 必须检查 this.isOwnedBy(ctx.target)，确保只有被杀目标（流离拥有者）才执行
        // 注意：不能检查 this.isOwnedBy(player)，因为 player 参数 = 被遍历的玩家 = this._owner，
        //       该检查恒为 true，无法过滤非拥有者触发的场景
        // 复用 BaseSkill.isOwnedBy 公共辅助函数
        if (!this.isOwnedBy(ctx.target)) return;

        const source = ctx.source;
        if (!source || source.id === player.id) return;

        // 检查大乔是否有可弃的牌
        const handCards = player.handCards || [];
        const equipCards = Object.values(player.equipments || {}).filter(e => e !== null);
        const allCards = [...handCards, ...equipCards];
        if (allCards.length === 0) return;

        // 找大乔攻击范围内**其他**角色（除自己 + 杀使用者）
        const validTargets = (this.engine?.players || []).filter(p =>
            !p.isDead && p.id !== player.id && p.id !== source.id &&
            this._isInAttackRange(player, p)
        );
        if (validTargets.length === 0) return;

        // 询问大乔是否发动
        let activate = false;
        if (player.isAI) {
            const aiResult = this.aiShouldActivate(player, ctx, { source, validTargets });
            activate = aiResult.activate;
        } else {
            activate = await this.engine.askSkillUse(player, {
                responseType: 'liuli',
                skillName: '流离',
                reason: '是否发动【流离】将杀转移给其他角色？',
                extraEmitData: {
                    availableTargets: validTargets.map(p => ({ id: p.id, name: p.name })),
                    sourcePlayerId: source.id
                }
            });
        }
        if (!activate) return;

        // 暗双将模式：玩家确认发动流离后亮将（AI + 人类统一覆盖）
        this.engine.checkAndRevealForSkill(player, '流离');

        // AI 选择目标
        let newTarget = null;
        if (player.isAI) {
            newTarget = this.aiSelectTarget(player, validTargets, ctx, { source });
        } else {
            const targetResp = await this.engine.askAndPick?.(player, {
                responseType: 'liuli_target',
                skillName: '流离',
                reason: '请选择将杀转移给哪名角色？',
                extraEmitData: {
                    availableTargets: validTargets.map(p => ({ id: p.id, name: p.name })),
                    sourcePlayerId: source.id
                },
                pickFrom: 'target'
            });
            if (targetResp?.targetId) {
                newTarget = this.engine.getPlayer?.(targetResp.targetId);
            }
        }
        if (!newTarget || newTarget.isDead) return;

        // AI / 人类玩家：选择弃牌
        let discardCard = null;
        if (player.isAI) {
            discardCard = this.aiSelectCard(player, allCards, ctx, {});
        } else {
            const cardResp = await this.engine.askAndPick?.(player, {
                responseType: 'liuli_card',
                skillName: '流离',
                reason: '请选择一张牌弃置（包括手牌和装备）',
                extraEmitData: {
                    handCardIds: handCards.map(c => c.id),
                    equipCardIds: equipCards.map(c => c.id)
                },
                pickFrom: 'card'
            });
            if (cardResp?.cardId) {
                discardCard = handCards.find(c => c.id === cardResp.cardId) ||
                              equipCards.find(c => c.id === cardResp.cardId);
            }
            if (!discardCard) discardCard = handCards[0] || equipCards[0];
        }
        if (!discardCard) return;

        // 技能动画先行：确认发动后立即 emit，再执行弃牌与转移结算
        this.engine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'liuli',
            targets: [source.id, newTarget.id],
            discardedCard: discardCard.toJSON ? discardCard.toJSON() : discardCard
        });

        // 弃牌（先输出日志，再实际弃置 — 保证落英等 afterCardDiscarded 时点触发的日志在弃牌日志之后）
        this.engine.log(`${player.name} 发动【流离】，弃置${Utils.formatCard(discardCard)}，将杀转移给 ${newTarget.name}`, 'skill');
        await this.engine.discardCard(player, discardCard, { reason: 'liuli', silentLog: true });

        // 标记 context 为已重定向
        ctx.redirected = true;
        ctx.newTarget = newTarget;

        // 如果是手牌，触发 afterHandCardLost 时点（连营可能触发）
        const isEquipCard = equipCards.includes(discardCard);
        if (!isEquipCard && player.handCards.length === 0) {
            await this.engine.triggerTiming?.('afterHandCardLost', { playerId: player.id, lostCount: 1 });
        }
    }

    /**
     * 检查大乔是否在攻击范围内能到 target
     * 复用 engine.isInAttackRange（与现有 GameEngine 内联实现一致）
     */
    _isInAttackRange(from, to) {
        if (typeof this.engine?.isInAttackRange === 'function') {
            return this.engine.isInAttackRange(from, to);
        }
        // 兜底：座位距离 <= 1
        const players = this.engine?.players || [];
        const fromIdx = players.findIndex(p => p.id === from.id);
        const toIdx = players.findIndex(p => p.id === to.id);
        if (fromIdx === -1 || toIdx === -1) return false;
        const n = players.length;
        const cw = (toIdx - fromIdx + n) % n;
        const ccw = (fromIdx - toIdx + n) % n;
        return Math.min(cw, ccw) === 1;
    }

    /**
     * AI 是否应该发动
     * M8 优化（2026-07-27）：增加阵营判断
     *   - 有敌人可转移 → 发动（优先伤害敌人）
     *   - 只有队友可转移 → 谨慎：
     *       - 队友是主公 → 不发动（不能害主公）
     *       - 队友血量比自己高很多 → 可考虑（队友更能扛）
     *       - 其他情况 → 不发动（避免伤害队友）
     */
    aiShouldActivate(player, context, gameState) {
        const handCards = player.handCards || [];
        const equipCards = Object.values(player.equipments || {}).filter(e => e !== null);
        if (handCards.length === 0 && equipCards.length === 0) {
            return { activate: false, reason: 'no_cards_to_discard' };
        }
        if (!gameState?.validTargets || gameState.validTargets.length === 0) {
            return { activate: false, reason: 'no_valid_targets' };
        }
        const e = this.engine;
        const aiBrain = e?.aiBrain;

        if (aiBrain) {
            const enemies = gameState.validTargets.filter(p => aiBrain.isEnemy(player, p));
            const allies = gameState.validTargets.filter(p => aiBrain.isAlly(player, p));

            // 有敌人可转移 → 发动（优先选敌人中最弱的）
            if (enemies.length > 0) {
                return { activate: true, reason: 'has_enemy_targets' };
            }

            // 只有队友可转移 → 谨慎判断
            if (allies.length > 0) {
                // 队友中有主公 → 不发动（不能害主公）
                const hasLord = allies.some(p => p.role === 'lord');
                if (hasLord) {
                    return { activate: false, reason: 'only_lord_ally_target' };
                }
                // 队友血量都比自己高 2 点以上 → 可考虑转移（队友更能扛）
                const muchStrongerAllies = allies.filter(p => p.hp >= player.hp + 2);
                if (muchStrongerAllies.length > 0) {
                    return { activate: true, reason: 'much_stronger_ally' };
                }
                // 其他情况：不发动（避免伤害队友）
                return { activate: false, reason: 'only_ally_targets' };
            }
        }

        // 兜底：无 aiBrain 时按原逻辑
        const weakerTargets = gameState.validTargets.filter(p => p.hp <= player.hp);
        if (weakerTargets.length === 0) {
            return { activate: false, reason: 'no_weaker_targets' };
        }
        return { activate: true, reason: 'has_weaker_targets' };
    }

    /**
     * AI 选择目标（v4：用户硬约束 — 优先转移给非队友，无目标才给队友）
     *
     * 策略：
     *  1. 优先：非队友（敌人）中 hp 最低的（最大化击杀概率）
     *  2. 次选：队友中 hp 最高的（最小化队友死亡概率）
     *  3. 兜底：null（不转移，自己承受杀）
     *
     * @param {Player} player - 大乔（发动者）
     * @param {Player[]} candidates - 攻击范围内的其他角色（已过滤）
     * @returns {Player|null} 单个目标玩家，null = 不转移
     */
    aiSelectTarget(player, candidates, context, gameState) {
        if (!candidates || candidates.length === 0) return null;
        const e = this.engine;
        if (!e?.aiBrain) {
            // 兜底：无 aiBrain 时按原逻辑选 hp 最低
            const sorted = [...candidates].sort((a, b) => a.hp - b.hp);
            return sorted[0];
        }
        const aiBrain = e.aiBrain;

        // 1. 优先：非队友（敌人）中 hp 最低的
        const enemies = candidates.filter(p => aiBrain.isEnemy(player, p));
        if (enemies.length > 0) {
            return enemies.sort((a, b) => a.hp - b.hp)[0];
        }

        // 2. 次选：队友中 hp 最高的（最能扛）
        const allies = candidates.filter(p => !aiBrain.isEnemy(player, p));
        if (allies.length > 0) {
            return allies.sort((a, b) => b.hp - a.hp)[0];
        }

        // 3. 兜底：null（不转移）
        return null;
    }

    /**
     * AI 选择弃牌
     * 策略：选价值最低的牌（手牌/装备）
     */
    aiSelectCard(player, candidates, context, gameState) {
        if (!candidates || candidates.length === 0) return null;
        // 简化：弃第一张（实际可优化为按"是否关键装备"或"花色价值"评估）
        return candidates[0];
    }
}

/**
 * 流离技能元数据
 * 与 shared/skills.js 中的 liuli 元数据完全一致
 */
export const LIULI_META = {
    id: 'liuli',
    name: '流离',
    source: SKILL_SOURCES.HERO,
    type: SKILL_TYPES.ACTIVE,
    behavior: SKILL_BEHAVIORS.TRIGGER,
    targetType: 'SELF',
    triggers: ['afterTargeted'],
    revealBehavior: 'prompt',  // 触发时由玩家决定
    description: '当你成为【杀】的目标后，你可以弃置一张牌并选择你攻击范围内的一名其他角色，将此【杀】转移给该角色。',
    heroId: 'daqiao'
};
