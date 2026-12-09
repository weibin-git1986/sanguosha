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
     * 官方规则对齐（2026-07-14 修复）：
     *   天妒"判定牌生效后"时点优先于判定牌进入弃牌堆，判定牌尚未进入弃牌堆。
     *   天妒直接从 ctx.resultCard 获得判定牌，不从弃牌堆查找。
     *   若天妒获得，设置 ctx.takenByTiandu=true，JudgeSystem 据此跳过 discardCards，
     *   判定牌不进入弃牌堆（落英不触发）。
     *   若天妒不获得，JudgeSystem 才走 discardCards 让判定牌进入弃牌堆触发落英。
     *
     * @param {object} ctx - judgeAfter 上下文 { player, judgeCard, resultCard, takenByTiandu }
     *   - player: 判定者
     *   - judgeCard: 触发判定的延时锦囊
     *   - resultCard: 最终判定牌（尚未进入弃牌堆）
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

        // 3. 询问发动（判定牌尚未进入弃牌堆，直接使用 ctx.resultCard）
        // 修复（2026-07-15，Bug #1）：补传 extraEmitData.resultCard，让 askSkillUse 构建
        //   AI 决策 context 时携带 resultCard，使 aiShouldActivate 能正确返回 activate:true。
        //   对齐 GuidaoSkill.js:104-108 的传参方式。修复前 40 场测试 0 次触发。
        const resultCardJson = resultCard.toJSON ? resultCard.toJSON() : resultCard;
        const useTiandu = await e.askSkillUse(self, {
            responseType: 'tiandu',
            skillName: '天妒',
            reason: `判定牌为${resultCard.suit === 'heart' ? '红桃' : resultCard.suit === 'spade' ? '黑桃' : resultCard.suit === 'club' ? '草花' : '方块'}${resultCard.rank}，是否发动【天妒】获得此牌？`,
            extraEmitData: { resultCard: resultCardJson }
        });
        if (!useTiandu) return;

        // 4. 暗双将亮将
        e.checkAndRevealForSkill(self, '天妒');

        // 5. 技能动画先行：确认发动后立即 emit，再执行获得判定牌结算
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'tiandu',
            result: { success: true, triggered: true, cardCount: 1 }
        });

        // 6. 判定牌直接到手牌（走统一入口 gainCardsToHandAsync，触发 5 个新时点）
        //    判定牌尚未进入弃牌堆，无需从弃牌堆移除
        await e.gainCardsToHandAsync(self, [resultCard], {
            reason: 'judge_gain',
            source: 'judge',
            fromPlayer: self
        });

        // 7. 日志
        e.log(`${e.getPlayerLogName(self)} 发动【天妒】，获得判定牌`, 'skill', {
            playerId: self.id,
            skill: 'tiandu',
            cardId: resultCard.id
        });
        e.emit('card_transfer', {
            fromId: null,
            toId: self.id,
            cards: [resultCard.toJSON ? resultCard.toJSON() : resultCard],
            cardCount: 1,
            reason: 'tiandu',
            timestamp: Date.now()
        });

        // 7. 标记 takenByTiandu（JudgeSystem 据此跳过 discardCards，判定牌不进入弃牌堆）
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
    revealBehavior: 'auto',  // 与 shared/skills.js 对齐：handler 先询问"是否发动"，确认后再亮将
    description: '当你的判定牌生效后，你可以获得此判定牌。'
};
