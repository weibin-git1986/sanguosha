/**
 * GuicaiSkill - 鬼才（司马懿）
 *
 * 技能描述：当一名角色的判定牌生效前，你可以打出一张手牌代替之。
 * 技能类型：主动技（判定前可发动）
 * 触发时点：judgeOn（判定进行时 = 抽完判定牌后、改判生效前）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 JudgeSystem.performJudge 中的鬼才分支 (JudgeSystem.js:134-176)
 * - **手牌限制**：必须用手牌替换（不能装备区）
 * - **任意角色判定**：可对任意角色的判定牌发动（不仅自己）
 * - 旧实现错：仅返 desiredSuit（[三国杀技能规则对齐审核报告_v2.md:105](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L105)）
 *
 * 时点设计：
 * - 用 judgeOn（判定进行时）
 * - JudgeSystem.performJudge 加 skillMigration.guicai 守卫
 * - JudgeSystem 在抽完判定牌后、`judgeOn` 时点触发鬼才/鬼道改判
 * - 鬼才/鬼道按"逆时针顺序"结算（从判定者开始），每人一次机会
 *
 * AI 决策（用户决定 2026-06-10：按建议改进）
 * - 选择能改变判定生效/失效的牌（保留 checkJudgeEffectiveness 过滤）
 * - 例如：乐不思蜀判定红桃才生效 → 选黑桃/草花替换使其失效
 * - 例如：闪电判定黑桃 2-9 才生效 → 选其他替换使其失效
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.guicai 开关切换）：
 * - JudgeSystem.performJudge 中的鬼才分支 (JudgeSystem.js:134-176)
 * - SkillExecutor.executeGuicai (SkillExecutor.js:654) 是 stub（仅返 canModify:true）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='beforeJudge'
 * - 服务端类化用 judgeOn
 *
 * Bug 修复（2026-06-27）：
 * - 人类玩家分支由"取第一张手牌"改为 askAndPick 二合一选牌（符合官方"打出一张手牌"语义）
 * - reason 中显式包含判定牌的花色与点数（用户反馈：鬼才询问时应在消息中显示花色）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

const SUIT_NAMES = {
    heart: '♥', spade: '♠', club: '♣', diamond: '♦'
};
const SUIT_NAMES_CN = {
    heart: '红桃', spade: '黑桃', club: '草花', diamond: '方块'
};

export class GuicaiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['judgeOn']  // 判定进行时时点
        }, engine);
    }

    /**
     * 判定进行时时点：鬼才发动逻辑
     * 完美复刻 JudgeSystem.performJudge 中的鬼才分支
     *
     * @param {object} ctx - judgeOn 上下文 { player, judgeCard, resultCard, ... }
     *   - player: 判定者
     *   - judgeCard: 触发判定的延时锦囊（如 lebusishu/shandian）
     *   - resultCard: 翻出的判定牌
     * @param {Player} self - 鬼才拥有者（司马懿）
     * @returns {object|null} 若发动成功返回新判定牌 { card, replaced: true }，否则返回 null
     */
    async onJudgeOn(ctx, self) {
        if (!self || self.isDead) return null;
        if (!self.hasSkill('鬼才')) return null;

        const e = this.engine;
        const { player, judgeCard, resultCard } = ctx;
        if (!player || !judgeCard || !resultCard) return null;

        // 1. 检查手牌（鬼才限手牌）
        if (!self.handCards || self.handCards.length === 0) return null;

        // 2. 构造 reason（包含判定牌花色与点数）
        const judgeName = judgeCard.name || judgeCard.key || '';
        const suitIcon = SUIT_NAMES[resultCard.suit] || '';
        const suitNameCN = SUIT_NAMES_CN[resultCard.suit] || resultCard.suit;
        const reason = `【${judgeName}】判定结果为${suitIcon}${resultCard.rank}【${resultCard.name}】（${suitNameCN}），是否使用【鬼才】打出一张手牌代替之？`;
        const judgeCardJson = e.judgeSystem?._toJSON ? e.judgeSystem._toJSON(judgeCard) : judgeCard;
        const resultCardJson = e.judgeSystem?._toJSON ? e.judgeSystem._toJSON(resultCard) : resultCard;

        // 3. 询问发动 + 选牌
        let replaceCard;
        if (self.isAI) {
            // AI：先询问是否发动（AI 默认发动），再用智能选牌
            const useGuicai = await e.askSkillUse(self, {
                responseType: 'guicai',
                skillName: '鬼才',
                reason,
                sourcePlayerId: player.id,
                extraEmitData: {
                    judgeCard: judgeCardJson,
                    resultCard: resultCardJson
                }
            });
            if (!useGuicai) return null;
            replaceCard = this._aiSelectReplaceCard(self, judgeCard, resultCard, e);
        } else {
            // 人类玩家：askAndPick 二合一选牌（玩家选一张手牌 = 决定发动 + 选哪张牌）
            const pickResult = await e.askAndPick(self, {
                responseType: 'guicai',
                skillName: '鬼才',
                reason,
                sourcePlayerId: player.id,
                pickFrom: 'card',
                extraEmitData: {
                    judgeCard: judgeCardJson,
                    resultCard: resultCardJson,
                    availableCards: self.handCards.map(c => e.judgeSystem?._toJSON ? e.judgeSystem._toJSON(c) : c)
                }
            });
            if (!pickResult.used || !pickResult.cardId) return null;
            replaceCard = self.handCards.find(c => c.id === pickResult.cardId);
        }
        if (!replaceCard) return null;

        // 4. 暗双将亮将（触发技走非 activateSkill 路径，需在技能类内部调用亮将）
        e.checkAndRevealForSkill?.(self, '鬼才');

        // 5. 日志 + 事件（在弃牌之前输出）
        //    第 35 批修复（2026-07-10）：日志移到 discardCards 之前，保证 afterCardDiscarded 时点触发的日志在弃牌日志之后
        e.log(`${e.getPlayerLogName(self)} 发动【鬼才】，用${Utils.formatCard(replaceCard)}代替判定牌`, 'skill', {
            playerId: self.id,
            skill: 'guicai',
            originalCardId: resultCard.id,
            newCardId: replaceCard.id
        });

        // 6. 移除手牌
        self.handCards = self.handCards.filter(c => c.id !== replaceCard.id);

        // 7. 原判定牌作废（鬼才是"代替"，原判定牌进入弃牌堆 — 与鬼道的"替换"不同）
        await e.discardCards([resultCard], player);
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'guicai',
            targets: [player.id],
            result: { success: true, triggered: true, originalCardId: resultCard.id, newCardId: replaceCard.id }
        });
        e.emit('card_shown', {
            playerId: self.id,
            card: replaceCard.toJSON ? replaceCard.toJSON() : replaceCard,
            reason: 'guicai',
            message: `${self.name || self.id} 打出替换牌`
        });
        e.emit('judge_retouch', {
            playerId: self.id,
            originalCard: (e.judgeSystem?._toJSON ? e.judgeSystem._toJSON(resultCard) : resultCard),
            newCard: (replaceCard.toJSON ? replaceCard.toJSON() : replaceCard)
        });

        return { card: replaceCard, replaced: true, replacedCard: resultCard };
    }

    /**
     * AI 选牌：选择能改变判定生效/失效的牌
     * 例如：乐不思蜀判定红桃生效 → 选黑桃/草花替换使其失效
     *      闪电判定黑桃 2-9 生效 → 选红桃/方块替换使其失效
     *      兵粮寸断判定草花生效 → 选红桃/方块替换使其失效
     */
    _aiSelectReplaceCard(self, judgeCard, resultCard, e) {
        // 检查当前 resultCard 是否让判定生效
        const checkJudgeEffectiveness = e.judgeSystem?.checkJudgeEffectiveness
            ? (j, r) => e.judgeSystem.checkJudgeEffectiveness(j, r)
            : null;

        if (!checkJudgeEffectiveness) {
            return self.handCards[0]; // 兜底
        }

        const isCurrentlyEffective = checkJudgeEffectiveness(judgeCard, resultCard);

        // 1. 如果当前 resultCard 让判定失效（无需改判），直接返回 null
        if (!isCurrentlyEffective) {
            return null;
        }

        // 2. 当前 resultCard 让判定生效 → 选一张能让判定失效的牌
        const desiredSuit = judgeCard.key === 'lebusishu' ? ['spade', 'club']
            : judgeCard.key === 'bingliang' ? ['heart', 'diamond']
            : judgeCard.key === 'shandian' ? ['heart', 'diamond'] // 闪电需要避免黑桃 2-9
            : null;

        if (desiredSuit) {
            const suitMatch = self.handCards.find(c => desiredSuit.includes(c.suit));
            if (suitMatch) return suitMatch;
        }

        // 3. 兜底：返回第一张
        return self.handCards[0];
    }

    /**
     * AI 决策：是否应该发动鬼才
     */
    aiShouldActivate(self, context, gameState) {
        if (!self.handCards || self.handCards.length === 0) {
            return { activate: false, reason: 'no_hand_cards' };
        }
        const { judgeCard, resultCard } = context || {};
        if (!judgeCard || !resultCard) {
            return { activate: false, reason: 'no_judge_info' };
        }
        return { activate: true, reason: 'have_replacement' };
    }
}

/**
 * 鬼才技能元数据
 * 与 shared/skills.js 中的 guicai 元数据完全一致
 */
export const GUICAI_META = {
    id: 'guicai',
    name: '鬼才',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['judgeOn'],  // 判定进行时时点
    revealBehavior: 'prompt',  // 与 shared/skills.js 对齐：玩家选择是否发动
    description: '当一名角色的判定牌生效前，你可以打出一张手牌代替之。'
};
