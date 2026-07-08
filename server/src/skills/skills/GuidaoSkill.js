/**
 * GuidaoSkill - 鬼道（张角）
 *
 * 技能描述：当一名角色的判定牌生效前，你可以用一张黑色牌代替之。
 * 技能类型：主动技（判定前可发动）
 * 触发时点：judgeOn（判定进行时 = 抽完判定牌后、改判生效前）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 JudgeSystem.performJudge 中的鬼道分支 (JudgeSystem.js:178-253)
 * - **黑色牌（手牌+装备区）**：支持手牌+装备区黑色牌（用户决定 2026-06-10）
 * - **任意角色判定**：可对任意角色的判定牌发动
 * - **关键修复**：鬼道是"替换"机制 — 获得"被换下的判定牌"（官方解释对齐 2026-06-10）
 *   - 与"鬼才"（代替）不同：鬼才作废原判定牌，鬼道**张角获得被换下的判定牌**
 *   - 例如：原判定牌 A → 鬼才改成判定牌 B → 鬼道用 C 替换 → 张角**获得 B**（鬼才的牌），C 生效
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

const SUIT_NAMES = {
    heart: '♥', spade: '♠', club: '♣', diamond: '♦'
};
const SUIT_NAMES_CN = {
    heart: '红桃', spade: '黑桃', club: '草花', diamond: '方块'
};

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

        // 1. 收集可用黑色牌（手牌 + 装备区）
        const handBlackCards = (self.handCards || []).filter(c => c.suit === 'spade' || c.suit === 'club');
        const equipBlackCards = Object.values(self.equipments || {}).filter(eq => eq && (eq.suit === 'spade' || eq.suit === 'club'));
        const blackCards = [...handBlackCards, ...equipBlackCards];
        if (blackCards.length === 0) return null;

        // 2. 构造 reason（包含判定牌花色与点数，与鬼才提示格式对齐）
        const judgeName = judgeCard.name || judgeCard.key || '';
        const suitIcon = SUIT_NAMES[resultCard.suit] || '';
        const suitNameCN = SUIT_NAMES_CN[resultCard.suit] || resultCard.suit;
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
                    judgeResult: resultCardJson,
                    availableCards: availableCardsJson
                }
            });
            if (!useGuidao) return null;
            replaceCard = this._aiSelectReplaceCard(self, blackCards, judgeCard, resultCard, e);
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
                    judgeResult: resultCardJson,
                    availableCards: availableCardsJson
                }
            });
            if (!pickResult.used || !pickResult.cardId) return null;
            replaceCard = blackCards.find(c => c.id === pickResult.cardId);
        }
        if (!replaceCard) return null;

        // 4. 暗双将亮将（触发技走非 activateSkill 路径，需在技能类内部调用亮将）
        e.checkAndRevealForSkill?.(self, '鬼道');

        // 5. 判断是否装备区
        const isEquipCard = Object.values(self.equipments || {}).includes(replaceCard);

        // 6. 移除牌（手牌 or 装备区）
        if (isEquipCard) {
            // 装备区牌：调用 engine.discardCard
            await e.discardCard(self, replaceCard, { from: 'equip' });
        } else {
            // 手牌：直接 filter
            self.handCards = self.handCards.filter(c => c.id !== replaceCard.id);
        }

        // 7. **关键修复（官方解释对齐 2026-06-10）**：
        //    鬼道是"替换"机制 — 张角获得"被换下的判定牌"（resultCard）
        //    与鬼才的"代替"（原判定牌进入弃牌堆）不同
        // 走统一入口 gainCardsToHandAsync 触发 5 个新时点（cardTransfer_before/cardGain_* / handCardsChanged）
        await e.gainCardsToHandAsync(self, [resultCard], {
            reason: 'judge_replacement',
            source: 'judge',
            fromPlayer: player
        });
        e.log(`${e.getPlayerLogName(self)} 发动【鬼道】，获得被换下的判定牌${Utils.formatCard(resultCard)}`, 'skill', {
            playerId: self.id,
            skill: 'guidao',
            replacedCardId: resultCard.id
        });

        // 8. 日志 + 事件
        e.log(`${e.getPlayerLogName(self)} 发动【鬼道】，用${Utils.formatCard(replaceCard)}替换判定牌`, 'skill', {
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

        return { card: replaceCard, replaced: true, replacedCard: resultCard };
    }

    /**
     * AI 选牌：选择能改变判定生效/失效的黑色牌
     * 例如：乐不思蜀（红桃才生效）→ 选黑桃/草花替换使其失效
     *      闪电（黑桃 2-9 才生效）→ 选手牌中非黑桃 2-9 的黑桃
     *      兵粮寸断（草花才生效）→ 选黑桃替换
     */
    _aiSelectReplaceCard(self, blackCards, judgeCard, resultCard, e) {
        const checkJudgeEffectiveness = e.judgeSystem?.checkJudgeEffectiveness
            ? (j, r) => e.judgeSystem.checkJudgeEffectiveness(j, r)
            : null;

        if (!checkJudgeEffectiveness) {
            return blackCards[0]; // 兜底
        }

        const isCurrentlyEffective = checkJudgeEffectiveness(judgeCard, resultCard);

        // 1. 如果当前 resultCard 让判定失效（无需改判），直接返回 null
        if (!isCurrentlyEffective) {
            return null;
        }

        // 2. 当前 resultCard 让判定生效 → 选一张能让判定失效的黑色牌
        //    注意：鬼道只能用黑桃/草花
        let desiredRanks = null;
        if (judgeCard.key === 'lebusishu') {
            // 乐不思蜀：红桃才生效 → 黑桃/草花都失效
            desiredRanks = null; // 任何黑桃/草花都失效
        } else if (judgeCard.key === 'bingliang') {
            // 兵粮寸断：草花才生效 → 黑桃失效
            desiredRanks = null; // 任何黑桃都失效
        } else if (judgeCard.key === 'shandian') {
            // 闪电：黑桃 2-9 才生效 → 选非黑桃 2-9 的黑桃（鬼道只能用黑桃/草花）
            // 黑桃但 rank 不在 2-9
            const safeSpade = blackCards.find(c =>
                c.suit === 'spade' && !['2','3','4','5','6','7','8','9'].includes(String(c.rank))
            );
            if (safeSpade) return safeSpade;
            // 或者任何草花（都安全）
            const club = blackCards.find(c => c.suit === 'club');
            if (club) return club;
        }

        // 3. 兜底：返回第一张
        return blackCards[0];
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
    revealBehavior: 'auto',
    description: '当一名角色的判定牌生效前，你可以用一张黑色牌或【闪电】代替之。'
};
