/**
 * BiyueSkill - 闭月（貂蝉）
 *
 * 技能描述：回合结束阶段，你可以摸一张牌。
 * 技能类型：主动技（结束阶段自动询问发动）
 * 触发时点：turnEndBefore（回合结束前 = 结束阶段）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 GameEngine.handleTimingTurnEndBefore 中的闭月分支 (GameEngine.js:4971-4986)
 * - 不限次（maxUses: null）
 * - 复用 GameEngine.deck.draw 摸牌通用操作
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 *
 * 时点设计：
 * - 用 turnEndBefore（回合结束前时点，已存在）
 * - GameEngine.handleTimingTurnEndBefore 加 skillMigration.biyue 守卫
 *
 * AI 决策（默认：被动摸牌，几乎无 AI 决策空间）
 * 旧实现没有 AI 决策（闭月总是询问），新类保持一致
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.biyue 开关切换）：
 * - GameEngine.handleTimingTurnEndBefore 中的 '闭月' case (GameEngine.js:4971-4986)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='endPhase'，maxUses: null
 * - 服务端类化用 turnEndBefore
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class BiyueSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['turnEndBefore']  // 回合结束前时点
        }, engine);
    }

    /**
     * 回合结束前时点：闭月发动逻辑
     * 完美复刻 GameEngine.handleTimingTurnEndBefore 中的闭月分支
     *
     * @param {object} ctx - turnEndBefore 上下文 { player, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onTurnEndBefore(ctx, player) {
        if (!player || player.isDead) return;

        // 架构修复（P2）：triggerTiming 阶段2 按座次遍历所有玩家
        // 闭月只对"当前回合玩家"生效，非回合玩家的闭月实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;

        const e = this.engine;

        // 1. 询问发动
        const useBiyue = await e.askSkillUse(player, {
            responseType: 'biyue',
            skillName: '闭月',
            reason: '是否发动【闭月】摸一张牌？'
        });
        if (!useBiyue) return;

        // 2. 暗双将亮将
        e.checkAndRevealForSkill(player, '闭月');

        // 第 27 批修复（2026-07-09）：补充技能发动日志，与其他技能（集智/苦肉等）保持一致
        e.log(`${e.getPlayerLogName(player)} 发动【闭月】`, 'skill', {
            playerId: player.id,
            skill: 'biyue'
        });

        // 3. 摸一张牌（P5 摸牌流程统一，2026-06-11：走 executeDraw 触发完整时点）
        const drawResult = await e.drawCardsAsync(player, 1, {
            phase: 'skill',
            reason: 'biyue'
        });
        if (drawResult.cards && drawResult.cards.length > 0) {
            e.emit('skill_activated', {
                playerId: player.id,
                skillId: 'biyue',
                result: { success: true, triggered: true, cardCount: drawResult.cards.length }
            });
            // drawCardsAsync 内部已 emit('card_draw')
        }
    }

    /**
     * AI 决策（默认：闭月几乎无 AI 决策空间，总是可以发动）
     *
     * 修复：闭月只在 turnEndBefore 时点发动（engine.phase='end'）。
     * 出牌阶段（engine.phase='play'）的技能候选收集不应返回闭月，
     * 否则 AI 会在 play 阶段循环发动闭月（activateSkill 无 handler 默认 success）。
     */
    aiShouldActivate(player, context, gameState) {
        if (this.engine?.phase === 'play') {
            return { activate: false, reason: 'not_in_play_phase' };
        }
        return { activate: true, reason: 'free_card' };
    }
}

/**
 * 闭月技能元数据
 * 与 shared/skills.js 中的 biyue 元数据完全一致
 */
export const BIYUE_META = {
    id: 'biyue',
    name: '闭月',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['turnEndBefore'],  // 回合结束前时点
    revealBehavior: 'prompt',
    description: '回合结束阶段，你可以摸一张牌。'
};
