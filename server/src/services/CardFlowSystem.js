// 卡牌流转系统 — 从 GameEngine 拆分出的独立模块
// 处理"单次摸牌"和"单次弃牌"的完整流程（含时点）
//
// ⚠️ 重要：摸牌阶段（executeDrawPhase）由 DrawPhaseSystem 调度，
// 阶段里调用本系统的 executeDraw / executeDiscard 触发完整时点流程
// 本系统只处理"单次摸 N 张"和"单次弃 N 张"，**不**包含阶段调度
// 本系统**不**包含任何阶段绑定技能（如突袭/英姿/裸衣），那些技能归 DrawPhaseSystem 管
//
// 时点列表：
//   摸牌流程：
//     1. drawBefore         摸牌前（是否跳过本张摸牌；可设置 ctx.skip = true）
//     2. modifyDrawCount    修正摸牌数量（通用：增减数量；阶段绑定技能如英姿归 DrawPhaseSystem）
//     3. modifyDrawSource   修正摸牌源（'top' | 'bottom' | 'discard' | 'otherHand'）
//                          默认 'top'，未来可扩展为从牌堆底/弃牌堆/其他玩家手牌摸
//     4. drawOn             摸牌中触发特效（通用特效；阶段绑定技能如裸衣归 DrawPhaseSystem）
//     5. drawAfter          摸牌后（通用：连破、激将奖励等）
//     6. handCardsChanged   手牌改变（摸牌后触发，统一通告手牌变化）
//   弃牌流程：
//     1. discardBefore      弃牌前
//     2. discardAfter       弃牌后
//     3. handCardsChanged   手牌改变（弃牌后触发，统一通告手牌变化）
//
// 设计不变量：
//   - executeDraw 返回结果统一为 { drawn, cards, source, skipped, skipReason }
//   - executeDiscard 返回 { discarded, cards }
//   - 底层 Player.drawCards / deck.draw 保留为同步方法（不触发任何时点）
//   - 直接调用 player.drawCards(N, deck) 的地方（奖惩/特殊奖励）不走时点；
//     走时点的统一通过本系统的 executeDraw 触发
//   - 阶段绑定技能（如英姿 +1 / 裸衣 -1 / 突袭 跳过摸牌）必须放在 DrawPhaseSystem，
//     因为它们只在摸牌阶段触发，不能影响奖励/技能触发的非阶段摸牌

// 第 24 批（2026-06-12）：补 import { Utils }
// 原 line 100 误用 e.Utils.formatStateChange（e 是 GameEngine 实例，实例上无 Utils 属性）
// 导致摸牌流程崩溃：TypeError: Cannot read properties of undefined (reading 'formatStateChange')
// 修复：改为模块级 Utils.formatStateChange（与 GameEngine.js 风格一致）
import { Utils } from '../utils/Utils.js';

export class CardFlowSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 单次摸牌流程（异步）
     * @param {Object} player      摸牌玩家
     * @param {number} count       摸牌数量
     * @param {Object} options     扩展选项
     *   - phase:         'draw' | 'skill' | 'reward' | ...（仅日志标记）
     *   - skipCheck:     boolean 是否跳过死亡检查
     * @returns {Object} { drawn, cards, source, skipped, skipReason }
     */
    async executeDraw(player, count, options = {}) {
        const e = this.engine;
        if (!options.skipCheck && (!player || player.isDead)) {
            return { drawn: 0, cards: [], source: 'top', skipped: true, reason: 'player_dead' };
        }
        if (e.gameState === 'ended') {
            return { drawn: 0, cards: [], source: 'top', skipped: true, reason: 'game_ended' };
        }

        // 上下文统一管理：所有时点共享同一个 ctx 对象
        const ctx = {
            player,
            drawCount: count,
            source: 'top',           // 'top' | 'bottom' | 'discard' | 'otherHand'（可由 modifyDrawSource 改写）
            skip: false,             // 是否跳过本次摸牌
            cards: [],               // 实际摸到的牌
            phase: options.phase || 'draw',
            ...options               // 允许外部覆盖任意字段
        };

        // 1. 摸牌前：是否跳过
        await e.triggerTiming('drawBefore', ctx);
        if (ctx.skip) {
            e.log(`${e.getPlayerLogName(player)} 跳过摸牌（${ctx.skipReason || '技能/条件'}）`, 'system', { playerId: player.id });
            return { drawn: 0, cards: [], source: ctx.source, skipped: true, skipReason: ctx.skipReason };
        }

        // 2. 修正数量
        await e.triggerTiming('modifyDrawCount', ctx);

        // 3. 修正来源
        await e.triggerTiming('modifyDrawSource', ctx);

        // 4. 摸牌中：特效
        await e.triggerTiming('drawOn', ctx);

        const finalCount = Math.max(0, ctx.drawCount);
        const source = ctx.source || 'top';

        // 5. 实际摸牌 — 第 5 批 Step 3（2026-06-10）卡牌转移系统兼容：
        //    改走 gainCardsToHandAsync（统一入口），用 skipHandCardsChanged=true 避免末尾重复触发
        const rawCards = this._drawFromSourceRaw(player, finalCount, source);
        if (rawCards.length > 0) {
            await e.gainCardsToHandAsync(player, rawCards, {
                reason: 'draw',
                source: source,
                skipHandCardsChanged: true
            });
        }
        const cards = player.handCards.slice(-rawCards.length);
        ctx.cards = cards;

        // 日志
        const handBefore = player.handCards.length - cards.length;
        e.log(`${e.getPlayerLogName(player)} 从${this._sourceLabel(source)}摸了${cards.length}张牌${Utils.formatStateChange(player, { handBefore })}`, 'card', {
            playerId: player.id,
            drawCount: cards.length,
            source,
            phase: ctx.phase,
            cardIds: cards.map(c => c.id),
            cardNames: cards.map(c => c.name)
        });

        // 6. 摸牌后
        await e.triggerTiming('drawAfter', ctx);

        // 7. 手牌改变时点（统一通告：摸到了 N 张牌）
        if (cards.length > 0) {
            await e.triggerTiming('handCardsChanged', {
                player,
                changeType: 'draw',
                addedCards: cards,
                removedCards: [],
                delta: cards.length,
                source,
                phase: ctx.phase
            });
        }

        return {
            drawn: cards.length,
            cards,
            source,
            skipped: false
        };
    }

    /**
     * 单次弃牌流程（异步）
     * @param {Object} player      弃牌玩家
     * @param {Array}  cards       要弃的牌
     * @param {Object} options     扩展选项
     *   - reason:        'discard' | 'damage' | 'skill' | 'phase' | 'phase_timeout' | ...
     *   - skipCheck:     boolean
     *   - skipTiming:    boolean 是否跳过 discardBefore/After 时点（GameEngine.discardCards 兼容入口）
     *   - silentLog:     boolean 透传给 loseCardsFromHandAsync，控制人类可读日志输出
     * @returns {Object} { discarded, cards }
     */
    async executeDiscard(player, cards, options = {}) {
        const e = this.engine;
        if (!cards || cards.length === 0) {
            return { discarded: 0, cards: [] };
        }
        if (!options.skipCheck && (!player || player.isDead)) {
            return { discarded: 0, cards: [], reason: 'player_dead' };
        }
        if (e.gameState === 'ended') {
            return { discarded: 0, cards: [], reason: 'game_ended' };
        }

        const ctx = {
            player,
            cards: [...cards],
            reason: options.reason || 'discard',
            ...options
        };

        if (!options.skipTiming) {
            await e.triggerTiming('discardBefore', ctx);
        }

        // 第 5 批 Step 3（2026-06-10）卡牌转移系统兼容：
        //   手牌部分走 loseCardsFromHandAsync(destination='discard')，触发完整 4 时点 + 移到弃牌堆
        //   装备部分单独处理（不走 loseCardsFromHandAsync，因为是 equip→discard 而不是 hand→discard）
        const handCardsToDiscard = [];
        const equipCardsToDiscard = [];
        for (const card of ctx.cards) {
            const handIdx = player.handCards.findIndex(c => c.id === card.id);
            if (handIdx >= 0) {
                handCardsToDiscard.push(card);
                continue;
            }
            if (player.equipments) {
                for (const slot of Object.keys(player.equipments)) {
                    if (player.equipments[slot] && player.equipments[slot].id === card.id) {
                        equipCardsToDiscard.push({ card, slot });
                        break;
                    }
                }
            }
        }

        // 1. 手牌部分走 loseCardsFromHandAsync（统一入口，内部处理移到弃牌堆 + afterCardDiscarded）
        //    用 skipHandCardsChanged=true 避免末尾重复触发
        //    透传 silentLog：由上层调用方决定是否输出人类可读日志
        let discarded = [];
        if (handCardsToDiscard.length > 0) {
            const handLost = await e.loseCardsFromHandAsync(player, handCardsToDiscard, {
                reason: ctx.reason,
                destination: 'discard',
                skipHandCardsChanged: true,
                silentLog: options.silentLog
            });
            discarded.push(...handLost);
        }

        // 2. 装备部分单独处理（直接调 e.discardCards 触发 afterCardDiscarded）
        if (equipCardsToDiscard.length > 0) {
            for (const { card, slot } of equipCardsToDiscard) {
                player.equipments[slot] = null;
                discarded.push(card);
            }
            if (discarded.length > 0 || equipCardsToDiscard.length > 0) {
                const equipOnly = equipCardsToDiscard.map(item => item.card);
                await e.discardCards(equipOnly, player, ctx.reason);
                // discardCards 也会 emit cards_discarded（与 loseCardsFromHandAsync 重复），但是装备区弃牌目前没有统一入口
                // 保留 emit 是为了不破坏 GameEventRouter.onCardsDiscarded 监听
            }
        }

        // 触发 afterHandCardLost（如果手牌丢光）
        if (discarded.length > 0 && player.handCards.length === 0) {
            await e.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: discarded.length });
        }

        if (!options.skipTiming) {
            await e.triggerTiming('discardAfter', ctx);
        }

        // 手牌改变时点（统一通告：弃掉了 N 张牌）— 与 loseCardsFromHandAsync 内部的手牌部分互补
        if (discarded.length > 0) {
            await e.triggerTiming('handCardsChanged', {
                player,
                changeType: 'discard',
                addedCards: [],
                removedCards: discarded,
                delta: -discarded.length,
                reason: ctx.reason
            });
        }

        return { discarded: discarded.length, cards: discarded };
    }

    /**
     * 重铸卡牌统一流程（异步）
     * 将原卡牌弃置，然后摸一张牌，触发完整重铸时点。
     *
     * 官方规则：重铸不视为使用或打出该牌，因此原卡牌不应触发语音/使用动画。
     * 时点列表：
     *   1. recast_before   重铸前（可被技能拦截）
     *   2. recast_on       重铸中（已弃牌+已摸牌，可获取 drawnCards）
     *   3. recast_after    重铸后
     *   4. afterUseCard    使用卡牌后（统一时点，与其他卡牌使用一致）
     *
     * 内部复用 executeDiscard（弃牌）+ executeDraw（摸牌），确保走完整时点流程。
     *
     * @param {Object} player      重铸玩家
     * @param {Object} card        被重铸的卡牌
     * @param {Object} options     扩展选项（预留，未来可添加 reason 等）
     * @returns {Object} { success, drawnCard }
     */
    async recastCard(player, card, options = {}) {
        const e = this.engine;
        if (!player || player.isDead) {
            return { success: false, reason: 'player_dead' };
        }
        if (e.gameState === 'ended') {
            return { success: false, reason: 'game_ended' };
        }
        if (!card) {
            return { success: false, reason: 'invalid_card' };
        }

        // 1. 重铸前时点（可被技能拦截）
        await e.triggerTiming('recast_before', { player, card });

        // 2. 弃置原卡牌（走 executeDiscard 统一入口，内部处理手牌移除 + 弃牌时点）
        // 修复（2026-07-26）：删除多余的 player.removeCard 调用
        //   根因：先 removeCard 再 executeDiscard，导致 executeDiscard 内部 findIndex 找不到卡牌，
        //         卡牌无法进入弃牌堆，弃牌动画也不触发（联机模式下连环重铸无弃牌现象）
        //   修复：由 executeDiscard 统一处理卡牌移除与弃置（复用统一入口，责权明确）
        await this.executeDiscard(player, [card], { reason: 'recast' });

        // 3. 摸一张牌（走 executeDraw 统一入口，触发完整 6 时点）
        const drawResult = await this.executeDraw(player, 1, {
            phase: 'skill',
            reason: 'recast'
        });
        const drawnCard = drawResult.cards && drawResult.cards.length > 0 ? drawResult.cards[0] : null;

        // 4. 重铸中时点（已弃牌+已摸牌，供技能获取 drawnCards）
        await e.triggerTiming('recast_on', { player, card, drawnCards: drawnCard ? [drawnCard] : [] });

        // 5. 重铸后时点
        await e.triggerTiming('recast_after', { player, card });

        return { success: true, drawnCard };
    }

    // ===== 私有方法 =====

    /**
     * 从指定源摸 N 张牌（**不**自动 push 到 player.handCards）— 第 5 批 Step 3 卡牌转移系统兼容
     * 由 executeDraw 配合 gainCardsToHandAsync 统一入口使用
     * @param {string} source  'top' | 'bottom' | 'discard' | 'otherHand'
     */
    _drawFromSourceRaw(player, count, source) {
        const e = this.engine;
        switch (source) {
            case 'top':
                return this._drawFromTopRaw(player, count, e.deck);
            case 'bottom':
                return this._drawFromBottomRaw(player, count, e.deck);
            case 'discard':
                return this._drawFromDiscardPileRaw(player, count, e.deck);
            case 'otherHand':
                return this._drawFromOtherHandRaw(player, count, e._drawSourceOther || null);
            default:
                // 未知 source 退化为牌堆顶
                return this._drawFromTopRaw(player, count, e.deck);
        }
    }

    _drawFromTopRaw(player, count, deck) {
        const cards = [];
        for (let i = 0; i < count; i++) {
            const card = deck.draw();
            if (card) cards.push(card);
            else break;
        }
        return cards;
    }

    _drawFromBottomRaw(player, count, deck) {
        // 未来扩展：从牌堆底摸（如奇策、闪电某些场景）
        const cards = [];
        for (let i = 0; i < count; i++) {
            if (deck.cards.length === 0) {
                deck.reshuffleDiscard();
            }
            const card = deck.cards.shift(); // 从底部取
            if (card) cards.push(card);
            else break;
        }
        return cards;
    }

    _drawFromDiscardPileRaw(player, count, deck) {
        // 未来扩展：从弃牌堆摸
        const cards = [];
        for (let i = 0; i < count; i++) {
            if (deck.discardPile && deck.discardPile.length > 0) {
                cards.push(deck.discardPile.pop());
            } else {
                break;
            }
        }
        return cards;
    }

    _drawFromOtherHandRaw(player, count, target) {
        // 未来扩展：从其他玩家手牌摸（突袭目前在 DrawPhaseSystem.beforeDrawPhase 中处理）
        if (!target || !target.handCards || target.handCards.length === 0) {
            return [];
        }
        const cards = [];
        for (let i = 0; i < count && target.handCards.length > 0; i++) {
            const idx = Math.floor(Math.random() * target.handCards.length);
            const card = target.handCards[idx];
            target.handCards.splice(idx, 1);
            cards.push(card);
        }
        return cards;
    }

    /**
     * 从指定源摸 N 张牌（旧版，**会**直接 push 到 player.handCards）— 保留向后兼容
     * @deprecated 推荐使用 _drawFromSourceRaw + gainCardsToHandAsync 统一入口
     * @param {string} source  'top' | 'bottom' | 'discard' | 'otherHand'
     */
    _drawFromSource(player, count, source) {
        const e = this.engine;
        switch (source) {
            case 'top':
                return player.drawCards(count, e.deck);
            case 'bottom':
                return this._drawFromBottom(player, count);
            case 'discard':
                return this._drawFromDiscardPile(player, count);
            case 'otherHand':
                return this._drawFromOtherHand(player, count, e._drawSourceOther || null);
            default:
                // 未知 source 退化为牌堆顶
                return player.drawCards(count, e.deck);
        }
    }

    _drawFromBottom(player, count) {
        // 未来扩展：从牌堆底摸（如奇策、闪电某些场景）
        const e = this.engine;
        const cards = [];
        for (let i = 0; i < count; i++) {
            if (e.deck.cards.length === 0) {
                e.deck.reshuffleDiscard();
            }
            const card = e.deck.cards.shift(); // 从底部取
            if (card) {
                player.handCards.push(card);
                cards.push(card);
            }
        }
        return cards;
    }

    _drawFromDiscardPile(player, count) {
        // 未来扩展：从弃牌堆摸
        const e = this.engine;
        const cards = [];
        for (let i = 0; i < count; i++) {
            if (e.deck.discardPile && e.deck.discardPile.length > 0) {
                const card = e.deck.discardPile.pop();
                player.handCards.push(card);
                cards.push(card);
            } else {
                break;
            }
        }
        return cards;
    }

    _drawFromOtherHand(player, count, target) {
        // 未来扩展：从其他玩家手牌摸（突袭目前在 DrawPhaseSystem.beforeDrawPhase 中处理）
        if (!target || !target.handCards || target.handCards.length === 0) {
            return [];
        }
        const cards = [];
        for (let i = 0; i < count && target.handCards.length > 0; i++) {
            const idx = Math.floor(Math.random() * target.handCards.length);
            const card = target.handCards[idx];
            target.handCards.splice(idx, 1);
            player.handCards.push(card);
            cards.push(card);
        }
        return cards;
    }

    _sourceLabel(source) {
        const labels = {
            top: '牌堆顶',
            bottom: '牌堆底',
            discard: '弃牌堆',
            otherHand: '其他角色手牌'
        };
        return labels[source] || '牌堆';
    }

    // ===== 时点监听器（全部为默认空 stub） =====
    // 阶段绑定技能（如突袭/英姿/裸衣）已迁移到 DrawPhaseSystem
    // 通用技能（如观星改写 source）可在将来注册到这些时点

    async handleTimingDrawBefore(context) {
        // 默认空 stub — 通用摸牌前拦截（未来可能：被某些技能效果阻止）
    }

    async handleTimingModifyDrawCount(context) {
        // 默认空 stub — 通用摸牌数量修正
    }

    async handleTimingModifyDrawSource(context) {
        // 默认空 stub — 通用摸牌源修正（如观星让 player 从底摸）
    }

    async handleTimingDrawOn(context) {
        // 默认空 stub — 通用摸牌中特效
    }

    async handleTimingDrawAfter(context) {
        // 默认空 stub — 通用摸牌后效果（如连破、激将奖励等）
    }

    async handleTimingDiscardBefore(context) {
        // 默认空 stub — 通用弃牌前拦截
    }

    async handleTimingDiscardAfter(context) {
        // 默认空 stub — 通用弃牌后效果
    }

    async handleTimingHandCardsChanged(context) {
        // 默认空 stub — 通用手牌变化监听（如手杀、集智等技能未来可监听此事件）
    }
}
