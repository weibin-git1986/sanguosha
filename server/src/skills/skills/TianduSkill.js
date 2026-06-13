/**
 * TianduSkill - 天妒（郭嘉）
 *
 * 技能描述：当你的判定牌生效后，你可以获得此判定牌。
 * 技能类型：主动技（判定后可发动）
 * 触发时点：judgeAfter（判定完成后）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 GameEngine.handleTimingAfterJudgeResolved 中的天妒分支 (GameEngine.js:4515-4541)
 * - **仅自己判定**：仅当自己是判定者时（`ctx.player === self`）
 * - **仅生效后**：判定牌确定后才可发动（`resultCard` 已定）
 * - **不区分黑桃/红桃**：任何判定牌都可获得
 * - 判定牌原本应该进入弃牌堆 → 天妒把它拿回手牌
 *
 * 时点设计：
 * - 用 judgeAfter（判定完成后时点）
 * - GameEngine 加 skillMigration.tiandu 守卫
 * - 仍走 `afterJudgeResolved` 时点（保留 takenByTiandu 防重复触发）
 * - 顺手修复 handleTimingJudgeAfter 函数未定义的项目级 bug
 *
 * AI 决策（用户决定 2026-06-10：保持现状=总是发动）
 * 旧实现没有 AI 决策（天妒总是询问）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.tiandu 开关切换）：
 * - GameEngine.handleTimingAfterJudgeResolved 中的天妒分支 (GameEngine.js:4515-4541)
 * - SkillExecutor.executeTiandu (SkillExecutor.js:1544) 是 stub（仅返 success:true）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='afterJudge'
 * - 服务端类化用 judgeAfter
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class TianduSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['judgeAfter']  // 判定完成后时点
        }, engine);
    }

    /**
     * 判定完成后时点：天妒发动逻辑
     * 完美复刻 GameEngine.handleTimingAfterJudgeResolved 中的天妒分支
     *
     * @param {object} ctx - judgeAfter 上下文 { player, judgeCard, resultCard, ... }
     *   - player: 判定者
     *   - judgeCard: 触发判定的延时锦囊
     *   - resultCard: 最终判定牌
     * @param {Player} self - 天妒拥有者（郭嘉）
     */
    async onJudgeAfter(ctx, self) {
        if (!self || self.isDead) return;
        if (!self.hasSkill('天妒')) return;

        const e = this.engine;
        const { player, resultCard, takenByTiandu } = ctx || {};
        if (!player || !resultCard) return;

        // 1. 仅自己的判定：ctx.player === self
        if (player.id !== self.id) return;

        // 2. 防重复（天妒每场判定只能发动一次）
        if (takenByTiandu) return;

        // 3. 在弃牌堆找判定牌（项目实现细节）
        const foundCard = e.deck?.discardPile?.find(c => c.id === resultCard.id);
        if (!foundCard) return;

        // 4. 询问发动
        const useTiandu = await e.skillExecutor.askSkillUse(self, {
            responseType: 'tiandu',
            skillName: '天妒',
            reason: `判定牌为${foundCard.suit === 'heart' ? '红桃' : foundCard.suit === 'spade' ? '黑桃' : foundCard.suit === 'club' ? '草花' : '方块'}${foundCard.rank}，是否发动【天妒】获得此牌？`
        });
        if (!useTiandu) return;

        // 5. 暗双将亮将
        e.checkAndRevealForSkill(self, '天妒');

        // 6. 从弃牌堆移除 + 加入手牌（走统一入口 gainCardsToHandAsync，触发 5 个新时点）
        e.deck.discardPile = e.deck.discardPile.filter(c => c.id !== resultCard.id);
        await e.gainCardsToHandAsync(self, [foundCard], {
            reason: 'judge_gain',
            source: 'discard',
            fromPlayer: self
        });

        // 7. 日志 + 事件
        e.log(`${e.getPlayerLogName(self)} 发动【天妒】，获得判定牌`, 'skill', {
            playerId: self.id,
            skill: 'tiandu',
            cardId: foundCard.id
        });
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'tiandu',
            result: { success: true, triggered: true, cardCount: 1 }
        });
        e.emit('card_transfer', {
            fromId: null,
            toId: self.id,
            cards: [foundCard.toJSON ? foundCard.toJSON() : foundCard],
            cardCount: 1,
            reason: 'tiandu',
            timestamp: Date.now()
        });

        // 8. 标记 takenByTiandu（防重复触发）
        if (ctx) {
            ctx.takenByTiandu = true;
        }
    }

    /**
     * AI 决策（用户决定 2026-06-10：保持现状=总是发动）
     * 旧 executeTiandu 没有 AI 决策，天妒总是发动（无前置条件）
     */
    aiShouldActivate(player, context, gameState) {
        const { resultCard } = context || {};
        if (!resultCard) {
            return { activate: false, reason: 'no_result_card' };
        }
        return { activate: true, reason: 'free_card' };
    }
}

/**
 * 天妒技能元数据
 * 与 shared/skills.js 中的 tiandu 元数据完全一致
 */
export const TIANDU_META = {
    id: 'tiandu',
    name: '天妒',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['judgeAfter'],  // 判定完成后时点
    revealBehavior: 'auto',
    description: '当你的判定牌生效后，你可以获得此判定牌。'
};
