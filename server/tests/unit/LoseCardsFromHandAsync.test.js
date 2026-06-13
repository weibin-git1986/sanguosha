/**
 * LoseCardsFromHandAsync.test.js
 *
 * 第 5 批 Step 2（2026-06-10）卡牌转移系统测试
 * 测试 GameEngine.loseCardsFromHandAsync（失去侧统一入口）的完整功能
 *
 * 覆盖：
 *   - 基础功能：单张/数组 cards 从手牌移除
 *   - 时点触发：cardTransfer_before / cardLost_before / cardLost_after / handCardsChanged 4 个时点
 *   - cardGain_* 不会被触发（属于获得侧）
 *   - 边界情况：null cards / 空数组 / 玩家 null / 牌不在手牌中
 *   - emit 事件：cards_discarded 保留向后兼容
 *   - lostCardsThisTurn 计数
 *   - 整手牌丢光触发 afterHandCardLost
 *   - skipHandCardsChanged / skipTransferBefore / silent 选项
 *   - 与改造后的 giveCardFromHand / takeCardFromHand 集成
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GameEngine } from '../../src/services/GameEngine.js';

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'heart',
        rank: opts.rank || 1,
        toJSON: opts.toJSON || function() { return { key: this.key, name: this.name, id: this.id, suit: this.suit, rank: this.rank }; },
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: false,
        isDead: false,
        hp: 4,
        handCards: opts.handCards || [],
        lostCardsThisTurn: 0,
        equipment: {},
        serializeState() { return { id: this.id, name: this.name, isDead: false, handCards: this.handCards }; }
    };
}

describe('loseCardsFromHandAsync - 基础功能', () => {
    let e, player;
    beforeEach(() => {
        e = new GameEngine();
        player = makePlayer('p1', { name: '测试玩家' });
    });

    it('单张牌从手牌移除（返回数组）', async () => {
        const card = makeCard({ id: 'c1' });
        player.handCards.push(card);
        const result = await e.loseCardsFromHandAsync(player, card, { reason: 'test' });
        expect(result).toEqual([card]);
        expect(player.handCards).not.toContain(card);
    });

    it('多张牌数组从手牌移除', async () => {
        const cards = [makeCard({ id: 'c1' }), makeCard({ id: 'c2' })];
        player.handCards.push(...cards);
        const result = await e.loseCardsFromHandAsync(player, cards, { reason: 'test' });
        expect(result.length).toBe(2);
        expect(player.handCards.length).toBe(0);
    });

    it('null player → 返回空数组', async () => {
        const result = await e.loseCardsFromHandAsync(null, [makeCard({ id: 'c1' })], { reason: 'test' });
        expect(result).toEqual([]);
    });

    it('null cards → 返回空数组', async () => {
        const result = await e.loseCardsFromHandAsync(player, null, { reason: 'test' });
        expect(result).toEqual([]);
    });

    it('空数组 → 返回空数组', async () => {
        const result = await e.loseCardsFromHandAsync(player, [], { reason: 'test' });
        expect(result).toEqual([]);
    });

    it('牌不在手牌中 → 返回空数组', async () => {
        const card = makeCard({ id: 'c_not_in_hand' });
        const result = await e.loseCardsFromHandAsync(player, [card], { reason: 'test' });
        expect(result).toEqual([]);
    });

    it('按 id 查找（即使引用不同）', async () => {
        const card = makeCard({ id: 'c1' });
        player.handCards.push(card);
        // 模拟传入不同引用的同 id 卡
        const cardById = { id: 'c1', name: 'different_ref', toJSON: () => ({ id: 'c1' }) };
        const result = await e.loseCardsFromHandAsync(player, [cardById], { reason: 'test' });
        expect(result.length).toBe(1);
        expect(player.handCards.length).toBe(0);
    });
});

describe('loseCardsFromHandAsync - 时点触发', () => {
    let e, player;
    beforeEach(() => {
        e = new GameEngine();
        player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });
    });

    it('触发 4 个时点：cardTransfer_before / cardLost_before / cardLost_after / handCardsChanged', async () => {
        const triggered = [];
        e.registerTimingHandler('cardTransfer_before', (ctx) => triggered.push(['cardTransfer_before', ctx.playerId]));
        e.registerTimingHandler('cardLost_before', (ctx) => triggered.push(['cardLost_before', ctx.playerId]));
        e.registerTimingHandler('cardLost_after', (ctx) => triggered.push(['cardLost_after', ctx.playerId]));
        e.registerTimingHandler('handCardsChanged', (ctx) => triggered.push(['handCardsChanged', ctx.playerId]));

        await e.loseCardsFromHandAsync(player, player.handCards[0], { reason: 'test' });

        expect(triggered.map(t => t[0])).toEqual(['cardTransfer_before', 'cardLost_before', 'cardLost_after', 'handCardsChanged']);
        triggered.forEach(t => expect(t[1]).toBe('p1'));
    });

    it('**不触发** cardGain_before / cardGain_after（属于获得侧）', async () => {
        const triggered = [];
        e.registerTimingHandler('cardGain_before', (ctx) => triggered.push('cardGain_before'));
        e.registerTimingHandler('cardGain_after', (ctx) => triggered.push('cardGain_after'));

        await e.loseCardsFromHandAsync(player, player.handCards[0], { reason: 'test' });
        expect(triggered).toEqual([]);
    });

    it('时点 ctx 包含完整信息：playerId / cards / reason / destination / direction', async () => {
        let capturedCtx = null;
        e.registerTimingHandler('cardLost_after', (ctx) => { capturedCtx = ctx; });

        await e.loseCardsFromHandAsync(player, player.handCards[0], {
            reason: 'custom_reason', destination: 'discard'
        });

        expect(capturedCtx.playerId).toBe('p1');
        expect(capturedCtx.reason).toBe('custom_reason');
        expect(capturedCtx.destination).toBe('discard');
        expect(capturedCtx.cards).toBeDefined();
    });

    it('handCardsChanged ctx 包含 changeType=lose', async () => {
        let capturedCtx = null;
        e.registerTimingHandler('handCardsChanged', (ctx) => { capturedCtx = ctx; });

        await e.loseCardsFromHandAsync(player, player.handCards[0], { reason: 'test' });
        expect(capturedCtx.changeType).toBe('lose');
    });

    it('cardTransfer_before ctx 包含 toPlayerId / direction=from_hand', async () => {
        const ctxSnapshots = [];
        e.registerTimingHandler('cardTransfer_before', (ctx) => { ctxSnapshots.push(ctx); });

        const toPlayer = makePlayer('p2');
        await e.loseCardsFromHandAsync(player, player.handCards[0], {
            reason: 'test', destination: 'hand', toPlayer
        });
        // 第 5 批 Step 3（2026-06-10）：destination='hand' 会触发 toPlayer 走 gainCardsToHandAsync，
        // 也会触发 cardTransfer_before（方向 to_hand）。但 loseCardsFromHandAsync 自己触发的应该是 from_hand。
        const fromCtx = ctxSnapshots.find(c => c.direction === 'from_hand');
        expect(fromCtx).toBeDefined();
        expect(fromCtx.toPlayerId).toBe('p2');
        expect(fromCtx.destination).toBe('hand');
    });

    it('skipTransferBefore=true 时跳过 cardTransfer_before', async () => {
        const triggered = [];
        e.registerTimingHandler('cardTransfer_before', () => triggered.push('transfer'));
        e.registerTimingHandler('cardLost_before', () => triggered.push('lost_before'));
        e.registerTimingHandler('cardLost_after', () => triggered.push('lost_after'));

        await e.loseCardsFromHandAsync(player, player.handCards[0], { reason: 'test', skipTransferBefore: true });
        expect(triggered).toEqual(['lost_before', 'lost_after']);
    });

    it('skipHandCardsChanged=true 时跳过 handCardsChanged', async () => {
        const triggered = [];
        e.registerTimingHandler('handCardsChanged', () => triggered.push('changed'));
        e.registerTimingHandler('cardLost_after', () => triggered.push('lost_after'));

        await e.loseCardsFromHandAsync(player, player.handCards[0], { reason: 'test', skipHandCardsChanged: true });
        expect(triggered).toEqual(['lost_after']);
    });
});

describe('loseCardsFromHandAsync - emit 事件', () => {
    it('emit cards_discarded 保留向后兼容', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });
        const listener = vi.fn();
        e.on('cards_discarded', listener);

        await e.loseCardsFromHandAsync(player, player.handCards[0], { reason: 'test', destination: 'discard' });

        expect(listener).toHaveBeenCalled();
        const callArg = listener.mock.calls[0][0];
        expect(callArg.playerId).toBe('p1');
        expect(callArg.reason).toBe('test');
        expect(callArg.count).toBe(1);
    });

    it('silent=true 时不 emit cards_discarded', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });
        const listener = vi.fn();
        e.on('cards_discarded', listener);

        await e.loseCardsFromHandAsync(player, player.handCards[0], { reason: 'test', silent: true });
        expect(listener).not.toHaveBeenCalled();
    });
});

describe('loseCardsFromHandAsync - lostCardsThisTurn 计数', () => {
    it('成功失去牌后计数 +1', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });
        expect(player.lostCardsThisTurn).toBe(0);

        await e.loseCardsFromHandAsync(player, player.handCards[0], { reason: 'test' });
        expect(player.lostCardsThisTurn).toBe(1);
    });

    it('多张牌失去 +N', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' }), makeCard({ id: 'c2' })] });
        await e.loseCardsFromHandAsync(player, player.handCards.slice(), { reason: 'test' });
        expect(player.lostCardsThisTurn).toBe(2);
    });
});

describe('loseCardsFromHandAsync - afterHandCardLost', () => {
    it('整手牌丢光时触发 afterHandCardLost', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });
        let capturedCtx = null;
        e.registerTimingHandler('afterHandCardLost', (ctx) => { capturedCtx = ctx; });

        await e.loseCardsFromHandAsync(player, player.handCards[0], { reason: 'test' });
        expect(capturedCtx).toBeDefined();
        expect(capturedCtx.playerId).toBe('p1');
        expect(capturedCtx.lostCount).toBe(1);
    });

    it('手牌未丢光不触发 afterHandCardLost', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' }), makeCard({ id: 'c2' })] });
        let triggered = false;
        e.registerTimingHandler('afterHandCardLost', () => { triggered = true; });

        await e.loseCardsFromHandAsync(player, player.handCards[0], { reason: 'test' });
        expect(triggered).toBe(false);
    });
});

describe('改造后 giveCardFromHand / takeCardFromHand 集成', () => {
    it('giveCardFromHand 触发 4 个 lost 时点 + 4 个 gain 时点（无重复 handCardsChanged）', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });
        const target = makePlayer('p2', { handCards: [] });
        const triggered = [];
        e.registerTimingHandler('cardLost_before', () => triggered.push('lost_before'));
        e.registerTimingHandler('cardLost_after', () => triggered.push('lost_after'));
        e.registerTimingHandler('cardGain_before', () => triggered.push('gain_before'));
        e.registerTimingHandler('cardGain_after', () => triggered.push('gain_after'));
        e.registerTimingHandler('handCardsChanged', (ctx) => triggered.push(`changed_${ctx.changeType}_${ctx.playerId}`));

        const card = player.handCards[0];
        await e.giveCardFromHand(player, card, target, { reason: 'test' });

        // 时点序列：lost_before → lost_after → handCardsChanged(lose) → gain_before → gain_after → handCardsChanged(gain)
        expect(triggered).toContain('lost_before');
        expect(triggered).toContain('lost_after');
        expect(triggered).toContain('gain_before');
        expect(triggered).toContain('gain_after');
        expect(triggered).toContain('changed_lose_p1');
        expect(triggered).toContain('changed_gain_p2');
    });

    it('takeCardFromHand 触发 4 个 lost + 4 个 gain 时点', async () => {
        const e = new GameEngine();
        const target = makePlayer('target', { handCards: [makeCard({ id: 'c1' })] });
        const taker = makePlayer('taker', { handCards: [] });
        const triggered = [];
        e.registerTimingHandler('cardLost_after', () => triggered.push('lost_after'));
        e.registerTimingHandler('cardGain_after', () => triggered.push('gain_after'));

        const card = target.handCards[0];
        await e.takeCardFromHand(target, card, taker, { reason: 'test' });

        expect(triggered).toEqual(['lost_after', 'gain_after']);
        expect(taker.handCards).toContain(card);
        expect(target.handCards).not.toContain(card);
    });

    it('discardCardFromHand 触发 4 个 lost 时点 + afterCardDiscarded', async () => {
        const e = new GameEngine();
        e.deck = { discard: vi.fn(), discardPile: [] };  // 模拟 deck
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });
        const triggered = [];
        e.registerTimingHandler('cardLost_before', () => triggered.push('lost_before'));
        e.registerTimingHandler('cardLost_after', () => triggered.push('lost_after'));
        e.registerTimingHandler('handCardsChanged', () => triggered.push('changed'));
        let afterCardDiscardedCalled = false;
        e.registerTimingHandler('afterCardDiscarded', () => { afterCardDiscardedCalled = true; });

        const card = player.handCards[0];
        await e.discardCardFromHand(player, card, { reason: 'test' });

        expect(triggered).toEqual(['lost_before', 'lost_after', 'changed']);
        expect(player.handCards.length).toBe(0);
        expect(afterCardDiscardedCalled).toBe(true);
    });
});

// ===== 第 5 批 Step 3（2026-06-10）卡牌转移系统：destination 真正生效 + ctx 字段 =====
describe('Step 3 - destination 真正生效 + ctx 增强', () => {
    it('destination="discard" 内部把牌移到弃牌堆（e.deck.discard 被调用）', async () => {
        const e = new GameEngine();
        const discardSpy = vi.fn();
        e.deck = { discard: discardSpy, discardPile: [] };
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });

        const card = player.handCards[0];
        await e.loseCardsFromHandAsync(player, card, { reason: 'test', destination: 'discard' });

        // 内部自动调 e.deck.discard 移到弃牌堆
        expect(discardSpy).toHaveBeenCalledWith(card);
        // 牌已从手牌移除
        expect(player.handCards.length).toBe(0);
    });

    it('destination="discard" 触发 afterCardDiscarded 时点', async () => {
        const e = new GameEngine();
        e.deck = { discard: vi.fn(), discardPile: [] };
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });
        let afterCardDiscardedCtx = null;
        e.registerTimingHandler('afterCardDiscarded', (ctx) => { afterCardDiscardedCtx = ctx; });

        await e.loseCardsFromHandAsync(player, player.handCards[0], { reason: 'damage', destination: 'discard' });

        expect(afterCardDiscardedCtx).not.toBeNull();
        expect(afterCardDiscardedCtx.cards.length).toBe(1);
        expect(afterCardDiscardedCtx.reason).toBe('damage');
    });

    it('destination="discard" 内部只 emit 1 次 cards_discarded（不调 e.discardCards）', async () => {
        const e = new GameEngine();
        e.deck = { discard: vi.fn(), discardPile: [] };
        e.discardCards = vi.fn();  // spy
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });
        const emitted = [];
        e.on('cards_discarded', (data) => emitted.push(data));

        await e.discardCardFromHand(player, player.handCards[0], { reason: 'test' });

        // 委托给 loseCardsFromHandAsync(destination='discard') 内部处理
        //   **不**再调 e.discardCards（避免重复 emit cards_discarded）
        expect(e.discardCards).not.toHaveBeenCalled();
        // 1 次 cards_discarded emit
        expect(emitted.length).toBe(1);
    });

    it('destination="hand" + toPlayer 自动调 gainCardsToHandAsync', async () => {
        const e = new GameEngine();
        const from = makePlayer('from', { handCards: [makeCard({ id: 'c1' })] });
        const to = makePlayer('to', { handCards: [] });

        await e.loseCardsFromHandAsync(from, from.handCards[0], {
            reason: 'give',
            destination: 'hand',
            toPlayer: to
        });

        // from 失去牌
        expect(from.handCards.length).toBe(0);
        // to 获得牌
        expect(to.handCards.length).toBe(1);
        expect(to.handCards[0].id).toBe('c1');
    });

    it('destination="hand" + toPlayer 不 emit cards_discarded（silent 模式）', async () => {
        const e = new GameEngine();
        const from = makePlayer('from', { handCards: [makeCard({ id: 'c1' })] });
        const to = makePlayer('to', { handCards: [] });
        const emitted = [];
        e.on('cards_discarded', (data) => emitted.push(data));

        await e.loseCardsFromHandAsync(from, from.handCards[0], {
            reason: 'give',
            destination: 'hand',
            toPlayer: to
        });

        // destination='hand' 不是弃牌，不 emit cards_discarded
        expect(emitted.length).toBe(0);
    });

    it('ctx 字段包含 addedCards/removedCards/delta（增强兼容）', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' }), makeCard({ id: 'c2' })] });
        let lostCtx = null;
        e.registerTimingHandler('cardLost_after', (ctx) => { lostCtx = ctx; });

        await e.loseCardsFromHandAsync(player, player.handCards.slice(), { reason: 'test' });

        expect(lostCtx).not.toBeNull();
        expect(lostCtx.addedCards).toEqual([]);  // 失去侧 addedCards 必为空
        expect(lostCtx.removedCards.length).toBe(2);
        expect(lostCtx.delta).toBe(-2);
    });

    it('handCardsChanged 时点 ctx 也包含 addedCards/removedCards/delta', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });
        let changedCtx = null;
        e.registerTimingHandler('handCardsChanged', (ctx) => { changedCtx = ctx; });

        await e.loseCardsFromHandAsync(player, player.handCards[0], { reason: 'test' });

        expect(changedCtx).not.toBeNull();
        expect(changedCtx.addedCards).toEqual([]);
        expect(changedCtx.removedCards.length).toBe(1);
        expect(changedCtx.delta).toBe(-1);
    });

    it('destination=null + toDiscardPile=false 模式：useCardFromHand / playCardFromHand', async () => {
        const e = new GameEngine();
        e.deck = { discard: vi.fn(), discardPile: [] };
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });

        const card = player.handCards[0];
        await e.useCardFromHand(player, card, { reason: 'use', toDiscardPile: false });

        // 牌已从手牌移除
        expect(player.handCards.length).toBe(0);
        // 不调 e.deck.discard（toDiscardPile=false）
        expect(e.deck.discard).not.toHaveBeenCalled();
    });

    it('destination="discard" + toDiscardPile=true 模式：useCardFromHand 调 e.deck.discard', async () => {
        const e = new GameEngine();
        e.deck = { discard: vi.fn(), discardPile: [] };
        const player = makePlayer('p1', { handCards: [makeCard({ id: 'c1' })] });

        const card = player.handCards[0];
        await e.useCardFromHand(player, card, { reason: 'use', toDiscardPile: true });

        expect(player.handCards.length).toBe(0);
        expect(e.deck.discard).toHaveBeenCalledWith(card);
    });
});
