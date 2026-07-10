/**
 * HuangtianSkill - 黄天（张角 - 主公技）
 *
 * 技能描述：主公技，其他群势力角色出牌阶段限一次，可以将一张【闪】交给你。
 *
 * 技能类型：LordSkill（主公技） + ActiveSkill（主动发动）
 * 触发方式：onActivateSkill 时点（2026-06-11 第 13 批，与第 12 批模式一致）
 *
 * 设计说明（方案 E：技能类化迁移，第 13 批主公技）：
 * - onActivateSkill 主动发动 + 完整守卫
 * - player.markers.huangtian.used 标记本阶段限一次
 * - turnEndAfter 清理跨回合状态
 * - **官方规则完全对齐**（2026-06-11 用户硬约束审核）：
 *   - ✅ 支持【闪】+【闪电】（官方规则："交给你一张【闪】或【闪电】"）
 *   - ✅ 缺闪/闪电则不能发动
 *   - ✅ 本阶段限一次
 *   - ✅ 仅群势力 + 仅张角主公
 *   - ✅ 张角存活检查
 * - **扩展性设计**：本类挂 onActivateSkill 时点（玩家主动发动），不引入特殊时点。
 *   未来如需"非当前玩家主动发动"模式（如别人回合帮触发），可在 BaseSkill 新增
 *   `onOtherPlayerActivateSkill` 时点并在 GameEngine.activateSkill 放宽 playerId 检查。
 *
 * 旧实现位置（已完全删除，2026-06-11 第 13 批）：
 * - SkillExecutor.executeHuangtian (SkillExecutor.js:1729-1735, stub 保留以防反射调用)
 * - SkillExecutor.registerHandler('huangtian') 旧绑定 → 改为 lambda 返回错误
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'（UI 分类字段）
 * - 元数据已统一为 LORD 类型
 */

import { BaseSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS, SHARE_SCOPES } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

export class HuangtianSkill extends BaseSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: SKILL_TYPES.LORD,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']
        }, engine);
    }

    /**
     * 主动发动时点
     * @param {object} ctx - onActivateSkill 上下文
     * @param {Player} player - 当前发动玩家（非拥有者，群势力）
     */
    async onActivateSkill(ctx, player) {
        if (!this._canActivate(player)) {
            ctx.cancelled = true;
            ctx.cancelReason = this._lastReason || 'cannot_activate';
            return { activate: false, reason: this._lastReason };
        }

        // 询问玩家是否发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let askResult = true;
        if (!ctx.additionalData?.confirmed) {
            askResult = await this.engine.askSkillUse(player, 'huangtian');
        }
        if (!askResult) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return { activate: false, reason: 'cancelled' };
        }

        // 第 38 批修复：通过父子关系找到父技能拥有者，不再硬编码检查张角
        const lord = this._findSkillOwner();
        if (!lord) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_lord';
            return { activate: false, reason: 'no_lord' };
        }

        // 选可交的牌（闪/闪电，官方规则：【闪】或【闪电】）
        const giftCards = player.handCards.filter(c => c.key === 'shan' || c.key === 'shandian');
        if (giftCards.length === 0) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_gift_card';
            return { activate: false, reason: 'no_gift_card' };
        }

        // P47 修复：客户端已收集卡牌时，直接用 ctx.additionalData.cardIds
        let selectedCard = null;
        const ctxCardIds = ctx.additionalData?.cardIds || (ctx.additionalData?.cardId ? [ctx.additionalData.cardId] : []);
        if (ctxCardIds.length > 0) {
            selectedCard = giftCards.find(c => c.id === ctxCardIds[0]);
        }
        if (!selectedCard) {
            if (giftCards.length === 1) {
                selectedCard = giftCards[0];
            } else {
                // 修复（2026-06-29）：requestPlayerChoice 第三参数应为 { aiChoice, emitData, parseResponse }
                // 原 candidates 为顶层字段非有效选项；AI 玩家无 aiChoice 时返回 null
                const choice = await this.engine.requestPlayerChoice(player, 'huangtian_discard', {
                    emitData: {
                        reason: '请选择一张【闪】或【闪电】交给主公',
                        availableCards: giftCards.map(c => c.toJSON ? c.toJSON() : c)
                    },
                    aiChoice: () => {
                        // AI 策略：选第一张
                        return { card: giftCards[0] };
                    },
                    parseResponse: (resp) => {
                        if (resp.cardId) {
                            const c = giftCards.find(x => x.id === resp.cardId);
                            if (c) return { card: c };
                        }
                        return { fallback: true };
                    }
                });
                if (!choice || !choice.card) {
                    ctx.cancelled = true;
                    ctx.cancelReason = 'player_declined';
                    return { activate: false, reason: 'cancelled' };
                }
                selectedCard = choice.card;
            }
        }

        // 给父技能拥有者交牌
        await this.engine.giveCardFromHand(player, selectedCard, lord, { reason: 'huangtian' });

        // 标记本阶段已用
        if (!player.markers.huangtian) {
            player.markers.huangtian = {};
        }
        player.markers.huangtian.used = true;

        this.engine.log(`${player.name} 发动【黄天】，将${Utils.formatCard(selectedCard)}交给${lord.name}`, 'skill', { playerId: player.id, skill: 'huangtian' });
        ctx.result = {
            success: true,
            triggered: true,
            targets: [lord.id],
            timestamp: Date.now()
        };

        return { activate: true, transferredCard: selectedCard, lordId: lord.id };
    }

    /**
     * 回合结束清理（避免跨回合状态泄露）
     */
    onTurnEndAfter(ctx, player) {
        if (player.markers.huangtian) {
            player.markers.huangtian.used = false;
        }
    }

    /**
     * 检查是否可以发动
     * @returns {boolean} + 设置 _lastReason
     */
    _canActivate(player) {
        if (!player) return false;
        if (player.isDead) { this._lastReason = 'dead'; return false; }
        // 第 38 批修复：父技能拥有者自己不能发动黄天（主公不能给自己交牌）
        if (!this.isSharedChild) { this._lastReason = 'is_owner_self'; return false; }
        if (player.faction !== 'qun') { this._lastReason = 'not_qun'; return false; }
        if (player.markers.huangtian?.used) { this._lastReason = 'used_this_phase'; return false; }
        // 第 38 批修复：通过父子关系检查父技能拥有者状态，不再硬编码检查张角
        const lord = this._findSkillOwner();
        if (!lord) { this._lastReason = 'no_owner'; return false; }
        if (lord.isDead) { this._lastReason = 'owner_dead'; return false; }
        // 检查父技能拥有者是否仍有该技能（可能被断肠等移除）
        if (!lord.hasSkill('huangtian') && !lord.hasSkill('黄天')) { this._lastReason = 'owner_lost_skill'; return false; }
        const giftCards = player.handCards.filter(c => c.key === 'shan' || c.key === 'shandian');
        if (giftCards.length === 0) { this._lastReason = 'no_gift_card'; return false; }
        return true;
    }

    /**
     * 第 38 批修复：通过父子关系找到父技能拥有者
     * 不再硬编码检查张角，而是通过 parentOwnerId 找到技能拥有者
     * 子技能是镜像，通过此方法找到父技能拥有者（即接收牌的角色）
     */
    _findSkillOwner() {
        if (!this.parentOwnerId) return null;
        const players = this.engine?.players || [];
        return players.find(p => p.id === this.parentOwnerId) || null;
    }

    /**
     * AI 是否应该发动黄天（v4 新增）
     *
     * 第 38 批修复：不再硬编码检查张角，改用父子关系判断
     * 判断逻辑：
     *   1. 必须是子技能（isSharedChild），父技能拥有者自己不能发动
     *   2. player 必须是群势力（与其他群势力同派）
     *   3. 父技能拥有者必须存活且仍有该技能
     *   4. 本阶段未用过
     *   5. 必须有闪/闪电可交
     *
     * @param {Player} player - 当前 AI 玩家（其他群势力角色）
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        if (!player || player.isDead) {
            return { activate: false, reason: 'dead' };
        }
        // 1. 父技能拥有者自己不能发动黄天
        if (!this.isSharedChild) {
            return { activate: false, reason: 'is_owner_self' };
        }
        // 2. 必须是群势力
        if (player.faction !== 'qun') {
            return { activate: false, reason: 'not_qun' };
        }
        // 3. 父技能拥有者必须存活且仍有该技能
        const lord = this._findSkillOwner();
        if (!lord || lord.isDead) {
            return { activate: false, reason: 'owner_dead' };
        }
        if (!lord.hasSkill('huangtian') && !lord.hasSkill('黄天')) {
            return { activate: false, reason: 'owner_lost_skill' };
        }
        // 4. 本阶段未用过
        if (player.markers.huangtian?.used) {
            return { activate: false, reason: 'used_this_phase' };
        }
        // 5. 必须有闪/闪电可交
        const giftCards = player.handCards.filter(c => c.key === 'shan' || c.key === 'shandian');
        if (giftCards.length === 0) {
            return { activate: false, reason: 'no_gift_card' };
        }
        return { activate: true, reason: 'owner_present' };
    }
}

/**
 * 黄天技能元数据
 */
export const HUANGTIAN_META = {
    id: 'huangtian',
    name: '黄天',
    source: SKILL_SOURCES.HERO,
    type: SKILL_TYPES.LORD,
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'SELF',
    triggers: ['onActivateSkill'],
    revealBehavior: 'prompt',  // 主动发动
    description: '主公技，其他群势力角色出牌阶段限一次，可以将一张【闪】或【闪电】交给你。',
    heroId: 'zhangjiao',
    // 第 37 批新增：共享给同势力（群）的其他角色，使其可主动发动黄天
    shareScope: SHARE_SCOPES.SAME_FACTION
};
