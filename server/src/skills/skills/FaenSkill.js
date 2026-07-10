/**
 * FaenSkill.js — 陈群【法恩】
 *
 * 第 18 批（2026-06-12）：初始迁移 — ActiveSkill + afterFlipOrChain
 * 第 19 批（2026-06-12）：翻面/横置分离 — 改挂 afterFlip + afterChain 两个独立时点
 *
 * 官方规则（三国杀完整规则.md:222）：
 *   "每当一名角色的武将牌翻面或横置时，你可以令其摸一张牌。"
 *
 * 关键决策（用户 2026-06-12）：
 *   - 翻面和横置是两种不同状态，需各自单独时点
 *   - 法恩分别监听 `afterFlip`（翻面后）+ `afterChain`（横置后）
 *   - 不再监听 `afterFlipOrChain`（已废弃为兼容时点）
 *   - **不**监听 `afterUnchain`（按官方规则"翻面或横置"——"解除横置"不触发法恩）
 *   - **不**监听死亡清理横置（按用户规则：死亡不触发法恩）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class FaenSkill extends ActiveSkill {
    /**
     * 翻面后触发法恩
     * @param {Object} ctx - { player, flipped, reason, source, skill }
     * @param {Player} self - 陈群（法恩拥有者）
     */
    async onAfterFlip(ctx, self) {
        // 统一守卫：受影响玩家存在 + 存活
        const target = ctx?.player;
        if (!target || target.isDead) return null;
        // 法恩对受影响的角色生效
        await this._activateFaen(target, 'flip', self);
        return { triggered: true, target: target.id, type: 'flip' };
    }

    /**
     * 横置后触发法恩
     * @param {Object} ctx - { player, chained, reason, source, skill }
     * @param {Player} self - 陈群
     */
    async onAfterChain(ctx, self) {
        const target = ctx?.player;
        if (!target || target.isDead) return null;
        await this._activateFaen(target, 'chain', self);
        return { triggered: true, target: target.id, type: 'chain' };
    }

    /**
     * 法恩内部统一实现：询问 + 暗双将 + 摸 1 张
     * @param {Player} target - 受影响的角色
     * @param {'flip' | 'chain'} type - 触发类型（用于日志/响应）
     * @param {Player} self - 陈群
     */
    async _activateFaen(target, type, self) {
        const e = this.engine;
        if (!self || self.isDead) return;

        // 询问陈群是否发动法恩
        const useFaen = await e.askSkillUse(self, {
            responseType: 'faen',
            skillName: '法恩',
            reason: type === 'flip'
                ? `${target.name}的武将牌翻面，是否发动【法恩】令其摸一张牌？`
                : `${target.name}的武将牌被横置，是否发动【法恩】令其摸一张牌？`,
            extraEmitData: { targetId: target.id, faenType: type }
        });

        if (useFaen) {
            e.checkAndRevealForSkill(self, '法恩');
            // 第 30 批修复（2026-07-10）：技能声明日志在效果之前输出（与 JizhiSkill 第 27 批修复一致）
            // 摸牌细节由 drawCardsAsync 内部统一输出，此处不重复
            e.log(`${e.getPlayerLogName(self)} 发动【法恩】`, 'skill', {
                playerId: self.id,
                skill: 'faen',
                targetId: target.id,
                faenType: type
            });
            e.emit('skill_activated', {
                playerId: self.id,
                skillId: 'faen',
                result: { success: true, triggered: true, faenType: type }
            });
            // P5 摸牌流程统一（2026-06-11）：走 executeDraw 触发完整 6 个时点
            await e.drawCardsAsync(target, 1, {
                phase: 'skill',
                reason: `faen_${type}`
            });
        }
    }

    /**
     * AI 决策：法恩是否应该发动
     * @returns {{activate: boolean, reason?: string}}
     */
    aiShouldActivate(player, ctx, engine) {
        // 玩家死亡时不能发动
        if (player.isDead) {
            return { activate: false, reason: 'self_dead' };
        }
        // askSkillUse 统一将目标玩家放入 ctx.target（由 extraEmitData.targetId 转换而来）
        // 原 ctx?.player 字段不存在，导致法恩永远 0 触发
        const target = ctx?.target;
        if (!target) {
            return { activate: false, reason: 'no_target' };
        }
        // 修复 P0：原永远 true，未检查目标是否队友
        // 法恩触发场景通常是角色被翻面/横置，若目标是敌人则不应给其摸牌
        if (!this.isAlly(player, target)) {
            return { activate: false, reason: 'target_is_enemy' };
        }
        return { activate: true, reason: 'faen_smart' };
    }
}

export const FAEN_META = {
    id: 'faen',
    name: '法恩',
    source: SKILL_SOURCES.HERO,
    behavior: SKILL_BEHAVIORS.ACTIVE,
    triggers: ['afterFlip', 'afterChain'], // 第 19 批：分离翻面/横置时点
    revealBehavior: 'prompt',
    targetType: 'OTHER',  // 任意其他角色
    heroId: 'chenqun'
};
