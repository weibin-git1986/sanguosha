/**
 * SongweiSkill - 颂威（曹丕主公技）
 *
 * 技能描述：主公技，其他魏势力角色的判定牌结果为黑色且生效后，你可以摸一张牌。
 *
 * 技能类型：LordSkill（主公技，仅主公可发动） + ActiveSkill（"可以"语义，玩家主动选择）
 * 触发时点：afterJudge（与 shared/skills.js 元数据 trigger='afterJudge' 一致）
 *
 * 设计说明（方案 E：技能类化迁移，第 15 批）：
 * - 完美复刻 GameEngine.handleTimingAfterJudgeResolved 中 2 处颂威内联分支
 *   （GameEngine.js:4920-4951 天妒兜底分支 + 4988-5020 通用分支）
 * - **官方规则完全对齐**（2026-06-12 用户硬约束审核）：
 *   - ✅ 主公技（self.role === 'lord'）
 *   - ✅ 仅其他角色判定（ctx.player !== self）
 *   - ✅ 其他魏势力角色（ctx.player.faction === 'wei'）
 *   - ✅ 判定牌为黑色（suit === 'spade' || suit === 'club'）
 *   - ✅ "可以"语义 → 询问玩家（人类玩家弹确认框，AI 默认 true）
 *   - ✅ revealBehavior = 'prompt'（与元数据一致）
 * - **P5 摸牌流程统一**（2026-06-11）：走 `e.drawCardsAsync` 触发完整 6 个时点
 *
 * 时点设计：
 * - 用 `afterJudge`（与 shared/skills.js trigger 字段一致）
 * - GameEngine 新增 registerTimingHandler('afterJudge', handleTimingAfterJudge)
 *   由 handleTimingAfterJudgeResolved 在天妒/颂威旧逻辑删除后改为 dispatchTiming('afterJudge', ctx, lordPlayer)
 *
 * AI 决策（用户决定 2026-06-12：默认总是发动）
 * - 颂威在魏势力角色判定黑牌时是"纯补牌"收益，无负面效果
 * - 不分 AI/人类，始终主动发动
 *
 * 旧实现位置（已完全删除，2026-06-12 第 15 批）：
 * - SkillExecutor.executeSongwei (SkillExecutor.js:1951-1992) 整段删除
 * - SkillExecutor.registerHandler('songwei') 旧绑定 → 改为 lambda 返回错误
 * - GameEngine.handleTimingAfterJudgeResolved 中 2 处颂威内联代码（line 4920-4951 + 4988-5020）完全删除
 * - 改为统一 dispatchTiming('afterJudge', ctx, lordPlayer)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md 第 15 批记录）：
 * - 客户端 trigger='afterJudge'（UI 分类字段，与服务端元数据一致）
 * - 客户端摸牌流程走 `player.draw(deck, 1)`（不走 6 个时点）— 客户端待修点
 * - 客户端 LordSkillHandlers.SongweiHandler 保留为实代码（与官方规则一致）
 */

import {
    LordSkill,
    ActiveSkill,
    SKILL_SOURCES,
    SKILL_BEHAVIORS
} from '../BaseSkill.js';

/**
 * SongweiSkill 组合主公技 + 主动技
 * - LordSkill 表明身份限制（self.role === 'lord' 才能发动）
 * - ActiveSkill 表明 "可以" 语义（玩家主动选择，AI 可默认 true）
 */
export class SongweiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: 'lord',  // LordSkill 基类要求 type='lord'，覆盖默认值
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['afterJudge']  // 判定完成后时点（与 shared/skills.js trigger 一致）
        }, engine);
    }

    /**
     * 判定完成后时点：颂威发动逻辑
     * 完美复刻 GameEngine.handleTimingAfterJudgeResolved 中 2 处颂威内联分支
     *
     * @param {object} ctx - afterJudge 上下文
     *   - player: 判定者（被动方）
     *   - judgeCard: 触发判定的延时锦囊
     *   - resultCard: 最终判定牌（含 suit/rank）
     * @param {Player} self - 颂威拥有者（曹丕主公）
     */
    async onAfterJudge(ctx, self) {
        if (!self || self.isDead) return;
        if (!self.hasSkill('颂威')) return;

        const e = this.engine;
        const { player, resultCard, judgeCard } = ctx || {};
        if (!player || !resultCard) return;

        // 1. 守卫：仅自己不是判定者（"其他角色"语义）
        if (player.id === self.id) return;

        // 2. 守卫：主公身份（LordSkill 语义：仅主公能发动）
        if (self.role !== 'lord') return;

        // 3. 守卫：判定者必须是魏势力（"其他魏势力角色"语义）
        if (player.faction !== 'wei') return;

        // 4. 守卫：判定牌为黑色（♠ 或 ♣）
        const suitName = typeof resultCard.suit === 'object'
            ? resultCard.suit.name
            : resultCard.suit;
        if (suitName !== 'spade' && suitName !== 'club') return;

        // 5. 询问（"可以"语义：玩家自主选择）
        const useSongwei = await e.skillExecutor.askSkillUse(self, {
            responseType: 'songwei',
            skillName: '颂威',
            reason: `${player.name}的判定牌为黑色，是否发动主公技【颂威】摸一张牌？`
        });
        if (!useSongwei) return;

        // 6. 暗双将亮将
        e.checkAndRevealForSkill(self, '颂威');

        // 7. 摸 1 张牌（走 P5 统一入口 drawCardsAsync 触发完整 6 个时点）
        const handBefore = self.handCards?.length || 0;
        const drawResult = await e.drawCardsAsync(self, 1, {
            phase: 'skill',
            reason: 'songwei'
        });
        const drawnCards = drawResult.cards || [];

        // 8. 日志 + 事件
        e.log(`${e.getPlayerLogName(self)} 发动主公技【颂威】，摸一张牌`, 'skill', {
            playerId: self.id,
            skill: 'songwei',
            targetId: player.id
        });
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'songwei',
            targets: [player.id],
            result: { success: true, triggered: true, drawnCards: drawnCards.map(c => c.toJSON ? c.toJSON() : c) },
            timestamp: Date.now()
        });
        // 注：drawCardsAsync 内部已 emit('card_draw')，不需要再补
    }

    /**
     * AI 决策：颂威是"纯补牌"收益，默认总是发动
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        return { activate: true, reason: 'songwei_always' };
    }
}

/**
 * 颂威技能元数据
 * 与 shared/skills.js 中 'songwei' 字段保持一致
 */
export const SONGWEI_META = {
    id: 'songwei',
    name: '颂威',
    source: SKILL_SOURCES.HERO,
    type: 'lord',  // LordSkill
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'SELF',
    triggers: ['afterJudge'],
    revealBehavior: 'prompt',  // "可以"语义
    description: '主公技，其他魏势力角色的判定牌结果为黑色且生效后，你可以摸一张牌。',
    heroId: 'caopi',
    isLordSkill: true
};
