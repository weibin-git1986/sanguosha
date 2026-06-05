/**
 * Deck 单元测试
 *
 * 覆盖：
 *  - 构造（按 DECK_CONFIG 数量生成卡牌）
 *  - shuffle 不丢牌（洗牌后元素不变）
 *  - draw 抽牌（牌数减少）
 *  - drawMultiple 抽多张
 *  - discard / discardMultiple（弃牌堆增加）
 *  - 牌堆空时 reshuffleDiscard 兜底
 *  - getRemainingCount / getDiscardCount
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Deck, Card } from '../../src/models/Deck.js';
import { DECK_CONFIG } from '../../src/config/deck_config.js';

describe('Deck.constructor', () => {
    it('builds deck with DECK_CONFIG length', () => {
        const deck = new Deck();
        expect(deck.cards).toHaveLength(DECK_CONFIG.length);
    });

    it('starts with empty discard pile', () => {
        const deck = new Deck();
        expect(deck.discardPile).toEqual([]);
    });

    it('each card is a Card instance', () => {
        const deck = new Deck();
        for (const c of deck.cards) {
            expect(c).toBeInstanceOf(Card);
        }
    });

    it('warns on unknown cardKey (smoke check via DECK_CONFIG consistency)', () => {
        // 配置里如果未来引用了不存在的模板，Deck 构造时 buildDeck 会 console.warn。
        // 这里只验证 DECK_CONFIG 当前所有 cardKey 都能找到模板。
        // 注意：Card 模板是 Deck.js 内部 const，无法直接 import，所以用间接验证：
        // 构建后的 deck 中每张牌都有合法的 .name。
        const deck = new Deck();
        for (const c of deck.cards) {
            expect(c.name).toBeTruthy();
            expect(c.name).not.toBe('未知卡牌');
        }
    });
});

describe('Deck.shuffle', () => {
    it('preserves all elements (multiset equality)', () => {
        const deck = new Deck();
        const before = [...deck.cards].map((c) => c.id).sort();
        deck.shuffle();
        const after = [...deck.cards].map((c) => c.id).sort();
        expect(after).toEqual(before);
    });

    it('does not change the card count', () => {
        const deck = new Deck();
        const count = deck.cards.length;
        deck.shuffle();
        expect(deck.cards).toHaveLength(count);
    });

    it('produces a different order at least once in 10 trials (probabilistic)', () => {
        // 至少在 10 次中产生 1 次不同顺序。100+ 张牌的牌堆几乎不可能完全相同的顺序。
        const original = new Deck();
        const originalOrder = original.cards.map((c) => c.id).join(',');
        let foundDifferent = false;
        for (let i = 0; i < 10; i++) {
            const d = new Deck();
            if (d.cards.map((c) => c.id).join(',') !== originalOrder) {
                foundDifferent = true;
                break;
            }
        }
        expect(foundDifferent).toBe(true);
    });
});

describe('Deck.draw / drawMultiple', () => {
    let deck;
    beforeEach(() => {
        deck = new Deck();
    });

    it('draw returns the top card and reduces remaining count by 1', () => {
        const before = deck.cards.length;
        const card = deck.draw();
        expect(card).toBeInstanceOf(Card);
        expect(deck.cards).toHaveLength(before - 1);
    });

    it('drawMultiple returns exactly the requested count', () => {
        const cards = deck.drawMultiple(5);
        expect(cards).toHaveLength(5);
    });

    it('drawMultiple with 0 returns empty array', () => {
        expect(deck.drawMultiple(0)).toEqual([]);
    });

    it('drawing more than deck size returns whatever is left', () => {
        const total = deck.cards.length;
        const cards = deck.drawMultiple(total + 100);
        // 第一轮全部抽走，可能触发 reshuffleDiscard（弃牌堆为空时 draw 返回 undefined）
        expect(cards.length).toBeLessThanOrEqual(total);
    });
});

describe('Deck.discard / discardMultiple / reshuffleDiscard', () => {
    it('discard adds one card to the discard pile', () => {
        const deck = new Deck();
        const card = deck.draw();
        expect(deck.discardPile).toHaveLength(0);
        deck.discard(card);
        expect(deck.discardPile).toEqual([card]);
    });

    it('discardMultiple spreads all cards to the discard pile', () => {
        const deck = new Deck();
        const cards = deck.drawMultiple(3);
        expect(deck.discardPile).toHaveLength(0);
        deck.discardMultiple(cards);
        expect(deck.discardPile).toHaveLength(3);
    });

    it('getRemainingCount and getDiscardCount reflect state', () => {
        const deck = new Deck();
        const initial = deck.getRemainingCount();
        const drawn = deck.drawMultiple(5);
        deck.discardMultiple(drawn);
        expect(deck.getRemainingCount()).toBe(initial - 5);
        expect(deck.getDiscardCount()).toBe(5);
    });

    it('reshuffleDiscard moves discardPile back into cards and clears it', () => {
        const deck = new Deck();
        const drawn = deck.drawMultiple(10);
        deck.discardMultiple(drawn);
        const beforeReshuffle = deck.getRemainingCount();
        deck.reshuffleDiscard();
        expect(deck.getRemainingCount()).toBe(beforeReshuffle + 10);
        expect(deck.getDiscardCount()).toBe(0);
    });

    it('reshuffleDiscard is a no-op when discardPile is empty', () => {
        const deck = new Deck();
        const before = deck.getRemainingCount();
        deck.reshuffleDiscard();
        expect(deck.getRemainingCount()).toBe(before);
    });
});

describe('Card', () => {
    it('toJSON round-trips through Card.fromJSON', () => {
        const original = new Card({
            key: 'sha',
            name: '杀',
            suit: 'spade',
            rank: '7',
            color: 'black',
        });
        const json = original.toJSON();
        const restored = Card.fromJSON(json);
        expect(restored).toBeInstanceOf(Card);
        expect(restored.key).toBe('sha');
        expect(restored.suit).toBe('spade');
        expect(restored.rank).toBe('7');
    });

    it('generates an id if not provided', () => {
        const c = new Card({ key: 'sha', name: '杀' });
        expect(c.id).toMatch(/^card_/);
    });
});
