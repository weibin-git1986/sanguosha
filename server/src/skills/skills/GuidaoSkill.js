/**
 * GuidaoSkill - 鬼道（张角）
 *
 * 技能描述：当一名角色的判定牌生效前，你可以打出一张黑色牌替换之。
 * 技能类型：主动技（判定前可发动）
 * 触发时点：judgeOn（判定进行时 = 抽完判定牌后、改判生效前）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 JudgeSystem.performJudge 中的鬼道分支 (JudgeSystem.js:178-253)
 * - **黑色牌（手牌+装备区）**：支持手牌+装备区黑色牌（用户决定 2026-06-10）
 * - **任意角色判定**：可对任意角色的判定牌发动
 * - **"替换之"机制**：打出新牌代替旧判定牌，被换下的原判定牌被张角拿回手里
 *   - 官方规则对齐（2026-07-16 用户确认）："替换之"= 新牌代替旧牌 + 旧牌拿回手里
 *   - 与鬼才"代替"不同：鬼才作废原判定牌（进弃牌堆），鬼道获得原判定牌（拿回手里）
 *
 * 时点设计：
 * - 用 judgeOn（判定进行时）
 * - JudgeSystem.performJudge 加 skillMigration.guidao 守卫
 * - 鬼才/鬼道按"逆时针顺序"结算（从判定者开始），每人一次机会
 *
 * AI 决策（用户决定 2026-06-10：按建议改进）
 * - 选择能控制判定结果的黑色牌（针对乐不思蜀/兵粮寸断/闪电不同策略）
 * - 例如：乐不思蜀（红桃才生效）→ 选黑桃/草花替换
 * - 例如：闪电（黑桃 2-9 才生效）→ 选手牌中非黑桃 2-9 的黑桃
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.guidao 开关切换）：
 * - JudgeSystem.performJudge 中的鬼道分支 (JudgeSystem.js:178-253)
 * - 旧实现错：原判定牌进入弃牌堆（应当张角获得）
 * - SkillExecutor.executeGuidao (SkillExecutor.js:662) 是 stub（仅返 canModify:true）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='beforeJudge'
 * - 服务端类化用 judgeOn
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

// 复用公共花色映射（Utils.SUIT_TO_SYMBOL / Utils.formatSuit），避免重复造轮子
// 第 24 批修复（2026-07-09）：统一服务端花色规范为"红桃/方块/黑桃/梅花"，原"草花"不符合规范

export class GuidaoSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['judgeOn']  // 判定进行时时点
        }, engine);
    }

    /**
     * 判定进行时时点：鬼道发动逻辑
     * 完美复刻 JudgeSystem.performJudge 中的鬼道分支（含官方解释修复）
     *
     * @param {object} ctx - judgeOn 上下文 { player, judgeCard, resultCard, ... }
     *   - player: 判定者
     *   - judgeCard: 触发判定的延时锦囊
     *   - resultCard: 当前判定牌（可能已被鬼才替换过）
     * @param {Player} self - 鬼道拥有者（张角）
     * @returns {object|null} 若发动成功返回新判定牌 { card, replaced: true, replacedCard }
     */
    async onJudgeOn(ctx, self) {
        if (!self || self.isDead) return null;
        if (!self.hasSkill('鬼道')) return null;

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

        // 1. 收集可用黑色牌（手牌 + 装备区）
        const handBlackCards = (self.handCards || []).filter(c => c.suit === 'spade' || c.suit === 'club');
        const equipBlackCards = Object.values(self.equipments || {}).filter(eq => eq && (eq.suit === 'spade' || eq.suit === 'club'));
        const blackCards = [...handBlackCards, ...equipBlackCards];
        if (blackCards.length === 0) return null;

        // 2. 构造 reason（包含判定牌花色与点数，与鬼才提示格式对齐）
        // 复用公共花色映射 Utils.SUIT_TO_SYMBOL / Utils.formatSuit
        const judgeName = judgeCard.name || judgeCard.key || '';
        const suitIcon = Utils.SUIT_TO_SYMBOL[resultCard.suit] || '';
        const suitNameCN = Utils.formatSuit(resultCard.suit);
        const reason = `【${judgeName}】判定结果为${suitIcon}${resultCard.rank}【${resultCard.name}】（${suitNameCN}），是否使用【鬼道】打出一张黑色牌替换之？`;
        const judgeCardJson = e.judgeSystem?._toJSON ? e.judgeSystem._toJSON(judgeCard) : judgeCard;
        const resultCardJson = e.judgeSystem?._toJSON ? e.judgeSystem._toJSON(resultCard) : resultCard;
        const availableCardsJson = blackCards.map(c => {
            const cardData = (c.toJSON ? c.toJSON() : c);
            const isEquip = Object.values(self.equipments || {}).includes(c);
            if (isEquip) {
                const slot = Object.keys(self.equipments).find(key => self.equipments[key] === c);
                return { ...cardData, zone: 'equip', slot };
            }
            return cardData;
        });

        // 3. 询问发动 + 选牌
        let replaceCard;
        if (self.isAI) {
            // AI：先询问是否发动（AI 默认发动），再用智能选牌
            const useGuidao = await e.askSkillUse(self, {
                responseType: 'guidao',
                skillName: '鬼道',
                reason,
                sourcePlayerId: player.id,
                extraEmitData: {
                    judgeCard: judgeCardJson,
                    resultCard: resultCardJson,
                    availableCards: availableCardsJson
                }
            });
            if (!useGuidao) return null;
            replaceCard = this._aiSelectReplaceCard(self, player, blackCards, judgeCard, resultCard, e);
        } else {
            // 人类玩家：askAndPick 二合一选牌（玩家选一张黑色牌 = 决定发动 + 选哪张牌）
            const pickResult = await e.askAndPick(self, {
                responseType: 'guidao',
                skillName: '鬼道',
                reason,
                sourcePlayerId: player.id,
                pickFrom: 'card',
                extraEmitData: {
                    judgeCard: judgeCardJson,
                    resultCard: resultCardJson,
                    availableCards: availableCardsJson
                }
            });
            if (!pickResult.used || !pickResult.cardId) return null;
            replaceCard = blackCards.find(c => c.id === pickResult.cardId);
        }
        if (!replaceCard) return null;

        // 4. 暗双将亮将（触发技走非 activateSkill 路径，需在技能类内部调用亮将）
        e.checkAndRevealForSkill?.(self, '鬼道');

        // 5. 日志 + 事件（在弃牌之前输出）
        //    第 35 批修复（2026-07-10）：日志移到 discardCard/gainCardsToHandAsync 之前，保证 afterCardDiscarded 时点触发的日志在弃牌日志之后
        e.log(`${e.getPlayerLogName(self)} 发动【鬼道】，用${Utils.formatCard(replaceCard)}替换判定牌，获得被换下的${Utils.formatCard(resultCard)}`, 'skill', {
            playerId: self.id,
            skill: 'guidao',
            originalCardId: resultCard.id,
            newCardId: replaceCard.id
        });
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'guidao',
            targets: [player.id],
            result: { success: true, triggered: true, originalCardId: resultCard.id, newCardId: replaceCard.id }
        });
        e.emit('card_shown', {
            playerId: self.id,
            card: (replaceCard.toJSON ? replaceCard.toJSON() : replaceCard),
            reason: 'guidao',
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

        // 6. 判断是否装备区 + 移除牌（手牌 or 装备区）
        const isEquipCard = Object.values(self.equipments || {}).includes(replaceCard);
        if (isEquipCard) {
            // 装备区牌：调用 engine.discardCard
            await e.discardCard(self, replaceCard, { from: 'equip', silentLog: true });
        } else {
            // 手牌：直接 filter
            self.handCards = self.handCards.filter(c => c.id !== replaceCard.id);
        }

        // 7. 鬼道"替换之"机制：被换下的原判定牌被张角拿回手里
        //    官方规则对齐（2026-07-16 用户确认）："替换之"表示打出新牌代替旧判定牌，
        //    旧判定牌被拿回手里（而非进入弃牌堆）
        //    走统一入口 gainCardsToHandAsync 触发完整时点（cardTransfer_before/cardGain_* / handCardsChanged）
        await e.gainCardsToHandAsync(self, [resultCard], {
            reason: 'judge_replacement',
            source: 'judge',
            fromPlayer: player
        });

        return { card: replaceCard, replaced: true, replacedCard: resultCard };
    }

    /**
     * AI 选牌：根据阵营关系选择改判策略（鬼道只能用黑桃/梅花）
     *
     * 修复（2026-07-14，Bug 4A）：原实现无阵营意识，永远让判定失效，导致：
     *   - 反贼张角用鬼道让主公的闪电失效（保护敌军主公）
     *   - 主公张角用鬼道让忠臣的兵粮寸断生效（伤害友军忠臣）
     *   修复策略：同鬼才，根据阵营关系决定改判方向
     *     - 友军/自己 → 让判定失效（保护）
     *     - 敌军 → 让判定生效（伤害）
     *     - 中立 → 不改判
     *
     * 修复（2026-07-14，Bug 4A 附带）：兵粮寸断注释/逻辑错误
     *   原注释："兵粮寸断：草花才生效 → 黑桃失效"（完全反了）
     *   规则：兵粮寸断"非梅花→生效，梅花→失效"
     *   要让其失效需选梅花；要让其生效需选黑桃（非梅花）
     *
     * @param {Player} self - 技能拥有者（鬼道的张角）
     * @param {Player} judgePlayer - 判定目标角色
     * @param {Card[]} blackCards - 可用的黑色牌（黑桃/梅花）
     * @param {Card} judgeCard - 延时锦囊
     * @param {Card} resultCard - 当前判定结果牌
     * @param {GameEngine} e
     * @returns {Card|null} 用于替换的牌，null = 不改判
     */
    _aiSelectReplaceCard(self, judgePlayer, blackCards, judgeCard, resultCard, e) {
        const checkJudgeEffectiveness = e.judgeSystem?.checkJudgeEffectiveness
            ? (j, r) => e.judgeSystem.checkJudgeEffectiveness(j, r)
            : null;

        if (!checkJudgeEffectiveness) {
            return blackCards[0]; // 兜底
        }

        const isCurrentlyEffective = checkJudgeEffectiveness(judgeCard, resultCard);

        // 阵营判断
        const isSelf = judgePlayer && judgePlayer.id === self.id;
        const isAlly = !isSelf && judgePlayer && this.isAlly && this.isAlly(self, judgePlayer);
        const isEnemy = judgePlayer && this.isEnemy && this.isEnemy(self, judgePlayer);
        if (!isSelf && !isAlly && !isEnemy) {
            return null;  // 中立 → 不改判
        }

        const wantEffective = isEnemy;  // 敌军希望判定生效

        // 当前判定状态已符合需求 → 不改判
        if (isCurrentlyEffective === wantEffective) {
            return null;
        }

        // 鬼道只能用黑桃/梅花（blackCards 已过滤）
        // 各锦囊"生效"所需花色（鬼道可选范围）：
        //   乐不思蜀：非红桃生效 → 黑桃/梅花（都生效）
        //   兵粮寸断：非梅花生效 → 黑桃生效，梅花失效
        //   闪电：黑桃 2-9 生效，其他失效
        if (judgeCard.key === 'lebusishu') {
            // 乐不思蜀：黑桃/梅花都让其生效
            if (wantEffective) {
                return blackCards[0];  // 任何黑桃/梅花都生效
            } else {
                // 乐不思蜀生效需要非红桃，鬼道只能出黑色牌（都生效），无法让其失效
                return null;
            }
        } else if (judgeCard.key === 'bingliang') {
            // 兵粮寸断：黑桃生效，梅花失效
            if (wantEffective) {
                // 选黑桃（非梅花）让其生效
                const spade = blackCards.find(c => c.suit === 'spade');
                if (spade) return spade;
                return null;  // 没有黑桃 → 无法让其生效
            } else {
                // 选梅花让其失效
                const club = blackCards.find(c => c.suit === 'club');
                if (club) return club;
                return null;  // 没有梅花 → 无法让其失效
            }
        } else if (judgeCard.key === 'shandian') {
            // 闪电：黑桃 2-9 生效，其他失效
            if (wantEffective) {
                // 选黑桃 2-9 让其生效
                const dangerousSpade = blackCards.find(c =>
                    c.suit === 'spade' && ['2','3','4','5','6','7','8','9'].includes(String(c.rank))
                );
                if (dangerousSpade) return dangerousSpade;
                return null;  // 没有黑桃 2-9 → 无法让其生效
            } else {
                // 选非黑桃 2-9 的黑色牌让其失效
                // 优先梅花（绝对安全），其次黑桃但 rank 不在 2-9
                const club = blackCards.find(c => c.suit === 'club');
                if (club) return club;
                const safeSpade = blackCards.find(c =>
                    c.suit === 'spade' && !['2','3','4','5','6','7','8','9'].includes(String(c.rank))
                );
                if (safeSpade) return safeSpade;
                return null;
            }
        } else if (judgeCard.key === 'leiji') {
            // H1 修复：雷击判定 — 黑桃生效（造成2点雷电伤害），其他花色失效
            // 鬼道是张角专属技能，雷击+鬼道是张角核心 combo
            // 官方规则：雷击判定为黑桃 → 生效（造成伤害）；非黑桃 → 失效（无伤害）
            if (wantEffective) {
                // 敌军目标：选黑桃让其生效（造成伤害）
                const spade = blackCards.find(c => c.suit === 'spade');
                if (spade) return spade;
                return null;  // 没有黑桃 → 无法让其生效
            } else {
                // 友军/自己：选梅花让其失效（避免伤害）
                const club = blackCards.find(c => c.suit === 'club');
                if (club) return club;
                return null;  // 没有梅花 → 无法让其失效
            }
        }

        // 未知锦囊 → 不改判
        return null;
    }

    /**
     * AI 决策：是否应该发动鬼道
     */
    aiShouldActivate(self, context, gameState) {
        const handBlackCards = (self.handCards || []).filter(c => c.suit === 'spade' || c.suit === 'club');
        const equipBlackCards = Object.values(self.equipments || {}).filter(eq => eq && (eq.suit === 'spade' || eq.suit === 'club'));
        const blackCards = [...handBlackCards, ...equipBlackCards];
        if (blackCards.length === 0) {
            return { activate: false, reason: 'no_black_cards' };
        }
        const { judgeCard, resultCard } = context || {};
        if (!judgeCard || !resultCard) {
            return { activate: false, reason: 'no_judge_info' };
        }
        return { activate: true, reason: 'have_replacement' };
    }
}

/**
 * 鬼道技能元数据
 * 与 shared/skills.js 中的 guidao 元数据完全一致
 */
export const GUIDAO_META = {
    id: 'guidao',
    name: '鬼道',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['judgeOn'],  // 判定进行时时点
    revealBehavior: 'auto',  // 与 shared/skills.js 对齐：handler 先询问"是否发动"，确认后再亮将
    description: '当一名角色的判定牌生效前，你可以打出一张黑色牌替换之。'
};
