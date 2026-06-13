/**
 * GainCardsToHandAsync.test.js
 *
 * 第 5 批 Step 1（2026-06-10）卡牌转移系统测试
 * 测试 GameEngine.gainCardsToHandAsync（获得侧统一入口）的完整功能
 *
 * 覆盖：
 *   - 基础功能：单张/数组 cards 加入手牌
 *   - 时点触发：cardTransfer_before / cardGain_before / cardGain_after / handCardsChanged 4 个时点
 *   - cardLost_* 不会被触发（属于失去侧）
 *   - 边界情况：null cards / 空数组 / 玩家 null / 牌 owner 设置
 *   - emit 事件：card_gained 保留向后兼容
 *   - 与旧 gainCardsAsync 兼容（wrapper）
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
        equipment: {},
        serializeState() { return { id: this.id, name: this.name, isDead: false, handCards: this.handCards }; }
    };
}

describe('gainCardsToHandAsync - 基础功能', () => {
    let e, player;
    beforeEach(() => {
        e = new GameEngine();
        player = makePlayer('p1', { name: '测试玩家' });
    });

    it('单张牌加入手牌（返回数组）', async () => {
        const card = makeCard({ id: 'c1' });
        const result = await e.gainCardsToHandAsync(player, card, { reason: 'test' });
        expect(result).toEqual([card]);
        expect(player.handCards).toContain(card);
    });

    it('多张牌数组加入手牌', async () => {
        const cards = [makeCard({ id: 'c1' }), makeCard({ id: 'c2' })];
        const result = await e.gainCardsToHandAsync(player, cards, { reason: 'test' });
        expect(result.length).toBe(2);
        expect(player.handCards.length).toBe(2);
    });

    it('设置 card.owner = player', async () => {
        const card = makeCard({ id: 'c1' });
        await e.gainCardsToHandAsync(player, card, { reason: 'test' });
        expect(card.owner).toBe(player);
    });

    it('null player → 返回空数组', async () => {
        const result = await e.gainCardsToHandAsync(null, [makeCard({ id: 'c1' })], { reason: 'test' });
        expect(result).toEqual([]);
    });

    it('null cards → 返回空数组', async () => {
        const result = await e.gainCardsToHandAsync(player, null, { reason: 'test' });
        expect(result).toEqual([]);
    });

    it('空数组 → 返回空数组', async () => {
        const result = await e.gainCardsToHandAsync(player, [], { reason: 'test' });
        expect(result).toEqual([]);
    });

    it('空数组（含 null）→ 过滤后处理', async () => {
        const result = await e.gainCardsToHandAsync(player, [null, null], { reason: 'test' });
        expect(result).toEqual([]);
        expect(player.handCards.length).toBe(0);
    });
});

describe('gainCardsToHandAsync - 时点触发', () => {
    let e, player;
    beforeEach(() => {
        e = new GameEngine();
        player = makePlayer('p1');
    });

    it('触发 4 个时点：cardTransfer_before / cardGain_before / cardGain_after / handCardsChanged', async () => {
        const triggered = [];
        e.registerTimingHandler('cardTransfer_before', (ctx) => triggered.push(['cardTransfer_before', ctx.playerId]));
        e.registerTimingHandler('cardGain_before', (ctx) => triggered.push(['cardGain_before', ctx.playerId]));
        e.registerTimingHandler('cardGain_after', (ctx) => triggered.push(['cardGain_after', ctx.playerId]));
        e.registerTimingHandler('handCardsChanged', (ctx) => triggered.push(['handCardsChanged', ctx.playerId]));

        const card = makeCard({ id: 'c1' });
        await e.gainCardsToHandAsync(player, card, { reason: 'test' });

        expect(triggered.map(t => t[0])).toEqual(['cardTransfer_before', 'cardGain_before', 'cardGain_after', 'handCardsChanged']);
        triggered.forEach(t => expect(t[1]).toBe('p1'));
    });

    it('**不触发** cardLost_before / cardLost_after（属于失去侧）', async () => {
        const triggered = [];
        e.registerTimingHandler('cardLost_before', (ctx) => triggered.push('cardLost_before'));
        e.registerTimingHandler('cardLost_after', (ctx) => triggered.push('cardLost_after'));

        await e.gainCardsToHandAsync(player, [makeCard({ id: 'c1' })], { reason: 'test' });
        expect(triggered).toEqual([]);
    });

    it('时点 ctx 包含完整信息：playerId / cards / reason / source', async () => {
        let capturedCtx = null;
        e.registerTimingHandler('cardGain_after', (ctx) => { capturedCtx = ctx; });

        const card = makeCard({ id: 'c1', name: '测试牌' });
        await e.gainCardsToHandAsync(player, [card], { reason: 'custom_reason', source: 'discard' });

        expect(capturedCtx.playerId).toBe('p1');
        expect(capturedCtx.reason).toBe('custom_reason');
        expect(capturedCtx.source).toBe('discard');
        expect(capturedCtx.cards).toBeDefined();
    });

    it('handCardsChanged ctx 包含 changeType=gain', async () => {
        let capturedCtx = null;
        e.registerTimingHandler('handCardsChanged', (ctx) => { capturedCtx = ctx; });

        await e.gainCardsToHandAsync(player, [makeCard({ id: 'c1' })], { reason: 'test' });
        expect(capturedCtx.changeType).toBe('gain');
    });

    it('skipTransferBefore=true 时跳过 cardTransfer_before', async () => {
        const triggered = [];
        e.registerTimingHandler('cardTransfer_before', () => triggered.push('transfer'));
        e.registerTimingHandler('cardGain_before', () => triggered.push('gain_before'));
        e.registerTimingHandler('cardGain_after', () => triggered.push('gain_after'));

        await e.gainCardsToHandAsync(player, [makeCard({ id: 'c1' })], { reason: 'test', skipTransferBefore: true });
        expect(triggered).toEqual(['gain_before', 'gain_after']);
    });

    it('cardTransfer_before ctx 包含 fromPlayerId / direction=to_hand', async () => {
        let capturedCtx = null;
        e.registerTimingHandler('cardTransfer_before', (ctx) => { capturedCtx = ctx; });

        const fromPlayer = makePlayer('source');
        await e.gainCardsToHandAsync(player, [makeCard({ id: 'c1' })], {
            reason: 'test', source: 'hand', fromPlayer
        });
        expect(capturedCtx.fromPlayerId).toBe('source');
        expect(capturedCtx.direction).toBe('to_hand');
        expect(capturedCtx.source).toBe('hand');
    });
});

describe('gainCardsToHandAsync - emit 事件', () => {
    it('emit card_gained 保留向后兼容', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1');
        const listener = vi.fn();
        e.on('card_gained', listener);

        const card = makeCard({ id: 'c1' });
        await e.gainCardsToHandAsync(player, [card], { reason: 'test', source: 'discard' });

        expect(listener).toHaveBeenCalled();
        const callArg = listener.mock.calls[0][0];
        expect(callArg.playerId).toBe('p1');
        expect(callArg.reason).toBe('test');
        expect(callArg.source).toBe('discard');
    });
});

describe('gainCardsToHandAsync - 异常处理', () => {
    it('单张牌 push 异常 → 跳过该张继续处理', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1');
        // 模拟 push 异常
        const origPush = player.handCards.push;
        let callCount = 0;
        player.handCards.push = function(card) {
            callCount++;
            if (callCount === 1) {
                throw new Error('simulated push error');
            }
            return origPush.call(this, card);
        };

        const card1 = makeCard({ id: 'c1' });
        const card2 = makeCard({ id: 'c2' });
        const result = await e.gainCardsToHandAsync(player, [card1, card2], { reason: 'test' });

        expect(result.length).toBe(1); // 只有 card2 成功
        expect(player.handCards).toContain(card2);
        player.handCards.push = origPush; // 恢复
    });
});

describe('gainCardsAsync - 向后兼容 wrapper', () => {
    it('调用旧函数应等价于调 gainCardsToHandAsync', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1');
        const card = makeCard({ id: 'c1' });

        await e.gainCardsAsync(player, card, { reason: 'test' });
        expect(player.handCards).toContain(card);
        expect(card.owner).toBe(player);
    });

    it('gainCardsAsync 也应触发 5 个时点', async () => {
        const e = new GameEngine();
        const player = makePlayer('p1');
        const triggered = [];
        e.registerTimingHandler('cardTransfer_before', () => triggered.push('t1'));
        e.registerTimingHandler('cardGain_before', () => triggered.push('t2'));
        e.registerTimingHandler('cardGain_after', () => triggered.push('t3'));
        e.registerTimingHandler('handCardsChanged', () => triggered.push('t4'));

        await e.gainCardsAsync(player, makeCard({ id: 'c1' }), { reason: 'test' });
        expect(triggered).toEqual(['t1', 't2', 't3', 't4']);
    });
});
