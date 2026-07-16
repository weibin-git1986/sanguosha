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

        // 修复（2026-07-16 Bug #6）：同一玩家同时拥有鬼才和鬼道时，避免重复改判
        //   根因：dispatchTiming 对同一玩家的多个技能依次调用，ctx.resultCard 未被更新，
        //         导致第二个技能操作的 resultCard 是旧值，且 JudgeSystem for 循环 break 导致
        //         只取第一个结果，第二个技能消耗了手牌但结果被忽略。
        //   修复：检查 ctx.judgeReplacedBy（由前一个改判技能设置），若已被其他技能改判则不发动。
        //   官方规则：每次判定只有一次改判机会，玩家只能选择发动其中一个。
        if (ctx.judgeReplacedBy && ctx.judgeReplacedBy !== self.id) {
            return null;
        }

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
            replaceCard = this._aiSelectReplaceCard(self, player, judgeCard, resultCard, e);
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

        // 修复（2026-07-16 Bug #6）：改判成功后更新 ctx，防止同玩家其他改判技能重复发动
        ctx.judgeReplacedBy = self.id;
        ctx.resultCard = replaceCard;

        return { card: replaceCard, replaced: true, replacedCard: resultCard };
    }

    /**
     * AI 选牌：根据阵营关系选择改判策略
     *
     * 修复（2026-07-14，Bug 4A）：原实现无阵营意识，永远让判定失效，导致：
     *   - 反贼司马懿用鬼才让主公的闪电失效（保护敌军主公）
     *   - 主公张角用鬼道让忠臣的兵粮寸断失效被改为生效（伤害友军忠臣）
     *   修复策略：根据判定目标（player）与技能拥有者（self）的阵营关系决定改判方向
     *     - 友军/自己 → 让判定失效（保护）
     *     - 敌军 → 让判定生效（伤害）
     *     - 中立（如内奸对主公）→ 不改判（return null）
     *
     * 修复（2026-07-14，Bug 4A 附带）：兵粮寸断 desiredSuit 错误
     *   原代码：bingliang → ['heart', 'diamond']（红桃/方块）
     *   规则：兵粮寸断"非梅花→生效，梅花→失效"，要让其失效应选梅花
     *   修复：bingliang → ['club']
     *
     * @param {Player} self - 技能拥有者（鬼才的司马懿）
     * @param {Player} judgePlayer - 判定目标角色
     * @param {Card} judgeCard - 延时锦囊（lebusishu/bingliang/shandian）
     * @param {Card} resultCard - 当前判定结果牌
     * @param {GameEngine} e
     * @returns {Card|null} 用于替换的牌，null = 不改判
     */
    _aiSelectReplaceCard(self, judgePlayer, judgeCard, resultCard, e) {
        const checkJudgeEffectiveness = e.judgeSystem?.checkJudgeEffectiveness
            ? (j, r) => e.judgeSystem.checkJudgeEffectiveness(j, r)
            : null;

        if (!checkJudgeEffectiveness) {
            return self.handCards[0]; // 兜底
        }

        const isCurrentlyEffective = checkJudgeEffectiveness(judgeCard, resultCard);

        // 阵营判断：判断目标与技能拥有者的关系
        const isSelf = judgePlayer && judgePlayer.id === self.id;
        const isAlly = !isSelf && judgePlayer && this.isAlly && this.isAlly(self, judgePlayer);
        const isEnemy = judgePlayer && this.isEnemy && this.isEnemy(self, judgePlayer);
        // 中立（内奸对非内奸）→ 不改判
        if (!isSelf && !isAlly && !isEnemy) {
            return null;
        }

        // 改判方向：友军/自己 → 让判定失效（保护）；敌军 → 让判定生效（伤害）
        const wantEffective = isEnemy;  // 敌军希望判定生效

        // 当前判定状态已符合需求 → 不改判
        if (isCurrentlyEffective === wantEffective) {
            return null;
        }

        // 需要改变判定状态
        // 各锦囊"生效"所需花色：
        //   乐不思蜀：非红桃（黑桃/方块/梅花）生效，红桃失效
        //   兵粮寸断：非梅花（黑桃/红桃/方块）生效，梅花失效
        //   闪电：黑桃 2-9 生效，其他失效
        const desiredSuit = judgeCard.key === 'lebusishu'
            ? (wantEffective ? ['spade', 'diamond', 'club'] : ['heart'])
            : judgeCard.key === 'bingliang'
                ? (wantEffective ? ['spade', 'heart', 'diamond'] : ['club'])
                : judgeCard.key === 'shandian'
                    ? (wantEffective
                        ? ['spade']  // 还需检查 rank 2-9
                        : ['heart', 'diamond', 'club'])
                    : null;

        if (desiredSuit) {
            // 闪电特殊处理：需要黑桃且 rank 在 2-9
            if (judgeCard.key === 'shandian' && wantEffective) {
                const dangerousSpade = self.handCards.find(c =>
                    c.suit === 'spade' && ['2','3','4','5','6','7','8','9'].includes(String(c.rank))
                );
                if (dangerousSpade) return dangerousSpade;
                // 没有合适的黑桃 2-9 → 无法让闪电生效 → 不改判
                return null;
            }
            const suitMatch = self.handCards.find(c => desiredSuit.includes(c.suit));
            if (suitMatch) return suitMatch;
        }

        // 3. 兜底：无法找到合适花色 → 不改判
        return null;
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
