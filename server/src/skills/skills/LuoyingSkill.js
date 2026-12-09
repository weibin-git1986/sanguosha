/**
 * LuoyingSkill - 落英（曹植）
 *
 * 技能描述：弃牌阶段开始时，你可以将其他角色弃置的牌中的梅花牌收入手牌。
 * 技能类型：主动技（弃牌阶段实时扫描梅花牌）
 * 触发时点：afterCardDiscarded（牌被弃后时点）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 GameEngine.handleTimingAfterCardDiscarded 中的落英分支 (GameEngine.js:4794-4858)
 * - **时点选择变更**（2026-06-11 用户确认）：
 *   - 原计划用 `discardPhaseBegin` 普通阶段时点（符合官方"弃牌阶段开始时"语义）
 *   - **实际选择** `afterCardDiscarded`：保留旧实现"实时扫描"模式
 *   - 因为项目数据模型不支持 owner 追踪（Deck.discardPile 中牌无 fromPlayerId 标签），
 *     用 `discardPhaseBegin` 扫描整个弃牌堆无法区分"其他角色弃置的"
 *   - 旧实现 + afterCardDiscarded 实时扫描虽然与官方"弃牌阶段开始时"语义不完全对齐，
 *     但保留了"刚弃的牌被回收"的实际体验
 * - **P1 bug 修复**：[v2:228](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L228)
 *   旧实现 `card.suit !== 'club'` 不处理 `suit` 是对象 `{name:'club'}` 情况
 *   新类用 normalizeSuit() 兼容两种 suit 格式
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 *
 * 时点设计：
 * - 用 afterCardDiscarded（牌被弃后时点，已存在）
 * - GameEngine.handleTimingAfterCardDiscarded 加 skillMigration.luoying 守卫 → dispatchTiming
 * - 触发上下文：{ cards, player, reason }
 * - 排除 'use'/'play' 原因（用过的牌不应该触发）
 * - 排除延时锦囊（乐不思蜀/兵粮寸断/闪电）
 *
 * AI 决策（默认：获得弃牌堆的梅花牌是白拿，收益高）
 * 旧实现没有 AI 决策，落英总是询问人类玩家；新类 aiShouldActivate 保持"几乎总是 true"
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.luoying 开关切换）：
 * - GameEngine.handleTimingAfterCardDiscarded 中的 '落英' case (GameEngine.js:4800-4857)
 * - SkillExecutor.executeLuoying (SkillExecutor.js:2286)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='discardPhase'（"弃牌阶段开始时"）
 * - 服务端类化用 afterCardDiscarded 实时扫描（因 owner 追踪限制）
 * - 客户端未修复 suit 对象/字符串兼容（[v2:228](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L228)）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS, isDiscardReason } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

// 延时锦囊本身（乐不思蜀/兵粮寸断/闪电）在判定完成后进入弃牌堆，
// 不属于"其他角色弃置的梅花"，落英不应获得。
// 但判定动作产生的判定牌（翻出的牌）为梅花时，落英可以获得（reason='judge'）。
const DELAY_CARD_KEYS = ['lebusishu', 'bingliang', 'shandian'];

// 官方规则对齐（2026-07-14 用户纠正）：
//   落英可获得"其他角色弃置的牌中的梅花牌"，包括判定动作产生的梅花判定牌。
//   但延时锦囊本身使用完毕进入弃牌堆，不属于"弃置的梅花"，落英不应获得。

export class LuoyingSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['afterCardDiscarded']  // 牌被弃后时点
        }, engine);
    }

    /**
     * 牌被弃后时点：落英发动逻辑
     * 完美复刻 GameEngine.handleTimingAfterCardDiscarded 中的落英分支
     *
     * @param {object} ctx - afterCardDiscarded 上下文 { cards, player, reason }
     * @param {Player} player - 弃牌的角色（source）
     */
    async onAfterCardDiscarded(ctx, player) {
        // 1. 必传字段检查
        //    - `player` 参数 = 落英持有者（dispatchTiming 第 3 参传入）
        //    - `ctx.player` = 弃牌者（source 角色，由 handleTimingAfterCardDiscarded 传入）
        if (!player || player.isDead) return;
        const { cards, reason, player: sourcePlayer } = ctx || {};
        if (!Array.isArray(cards) || cards.length === 0) return;

        // 2. 排除非"弃置"原因
        //    官方规则对齐：落英获得"其他角色**弃置**的牌中的梅花牌"
        //    - "弃置"= 主动丢弃行为（弃牌阶段/技能弃牌/死亡弃牌/判定牌进弃牌堆）
        //    - "使用/转化"≠ 弃置（乱击/国色/连环/奇袭等将手牌当其他牌使用的代价牌不应触发）
        //    - 使用 isDiscardReason 公共辅助函数判断 reason 语义（shared/card_flow_reasons.js）
        if (!isDiscardReason(reason)) return;

        const e = this.engine;

        // 3. 检查：自己弃的牌不触发（"其他角色"语义）
        if (player.id === sourcePlayer?.id) return;

        // 4. **P1 bug 修复**：suit 兼容字符串和对象 {name:'club'}
        //    官方规则对齐（2026-07-14 用户纠正）：
        //      - 判定动作产生的判定牌（reason='judge'）为梅花 → 落英可获得
        //      - 延时锦囊本身（lebusishu/bingliang/shandian）进入弃牌堆 → 不属于"弃置的梅花"，不触发
        const clubCards = cards.filter(card => {
            if (this._normalizeSuit(card.suit) !== 'club') return false;
            if (DELAY_CARD_KEYS.includes(card.key)) return false;
            return true;
        });
        if (clubCards.length === 0) return;

        // 5. 询问发动（落英持有者 = player）
        const useLuoying = await e.askSkillUse(player, {
            responseType: 'luoying',
            skillName: '落英',
            reason: '是否发动【落英】获得这些梅花牌？'
        });
        if (!useLuoying) return;

        // 6. 暗双将亮将
        e.checkAndRevealForSkill(player, '落英');

        // 7. 从弃牌堆中真正找到对应的牌对象
        const gainedCards = [];
        for (const card of clubCards) {
            const foundCard = e.deck.discardPile.find(c => c.id === card.id);
            if (foundCard) {
                e.deck.discardPile = e.deck.discardPile.filter(c => c.id !== card.id);
                gainedCards.push(foundCard);
            }
        }

        // 8. 技能动画先行：确认发动后立即 emit，再执行获得牌结算
        // 9. 走卡牌转移系统统一入口（获得侧）
        if (gainedCards.length > 0) {
            e.emit('skill_activated', {
                playerId: player.id,
                skillId: 'luoying',
                result: { success: true, triggered: true, acquiredCards: gainedCards.map(c => c.toJSON ? c.toJSON() : c) }
            });

            await e.gainCardsToHandAsync(player, gainedCards, {
                reason: 'luoying',
                source: 'discard',
                fromPlayer: sourcePlayer
            });

            const cardsDesc = gainedCards.map(c => Utils.formatCard(c)).join('、');
            e.log(`${e.getPlayerLogName(player)} 发动【落英】，获得${sourcePlayer ? e.getPlayerLogName(sourcePlayer) : '弃牌堆'}的 ${gainedCards.length} 张梅花牌：${cardsDesc}`, 'skill', {
                playerId: player.id,
                skill: 'luoying',
                cards: gainedCards.map(c => c.toJSON ? c.toJSON() : c)
            });

            e.emit('card_transfer', {
                fromId: sourcePlayer?.id || null,
                toId: player.id,
                cards: gainedCards.map(c => c.toJSON ? c.toJSON() : c),
                reason: 'luoying',
                timestamp: Date.now()
            });
        }
    }

    /**
     * suit 字段兼容：可能是字符串 'club' 也可能是对象 {name:'club'}
     * 修复 v2 报告 P1 bug
     */
    _normalizeSuit(suit) {
        if (!suit) return null;
        if (typeof suit === 'string') return suit;
        if (typeof suit === 'object' && suit.name) return suit.name;
        return null;
    }

    /**
     * AI 决策：获得弃牌堆中的梅花牌是白拿，收益高
     * - 优先级 1：手牌数 < 3（手牌少急需补牌）
     * - 优先级 2：弃牌堆中 club 牌越多越好
     * - 仅当弃牌堆中没有 club 牌时不发动
     */
    aiShouldActivate(player, context, gameState) {
        // 检查弃牌堆中是否有 club 牌
        // 官方规则对齐（2026-07-14 用户纠正）：
        //   判定动作产生的梅花判定牌 → 可获得
        //   延时锦囊本身（lebusishu/bingliang/shandian）→ 不属于"弃置的梅花"，不触发
        const e = this.engine;
        const discardPile = e && e.deck && e.deck.discardPile || [];
        const clubCount = discardPile.filter(card => {
            if (this._normalizeSuit(card.suit) !== 'club') return false;
            if (DELAY_CARD_KEYS.includes(card.key)) return false;
            return true;
        }).length;

        if (clubCount === 0) {
            return { activate: false, reason: 'no_club_cards' };
        }
        // 手牌越少越值得发动
        const handCount = player.handCards.length;
        if (handCount >= 5) {
            // 手牌已满或较多，但仍可发动（拿牌可能有用）
            return { activate: clubCount >= 2, reason: 'hand_full_need_2plus' };
        }
        return { activate: true, reason: 'free_club_cards' };
    }
}

/**
 * 落英技能元数据
 * 与 shared/skills.js 中的 luoying 元数据完全一致
 */
export const LUOYING_META = {
    id: 'luoying',
    name: '落英',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['afterCardDiscarded'],
    revealBehavior: 'prompt',
    description: '弃牌阶段开始时，你可以将其他角色弃置的牌中的梅花牌收入手牌。'
};
