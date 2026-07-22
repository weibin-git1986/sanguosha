/**
 * SkillConvertHelper.test.js
 *
 * 验证转化牌技能公共辅助函数的行为：
 * 1. CONVERT_FILTER_FUNCTIONS 各过滤函数（red/black/club/shan）
 * 2. getConvertibleCards 基于元数据过滤手牌
 * 3. createEffectiveCard 构造转化后的卡牌
 * 4. getValidConvertTargets 获取有效目标
 * 5. getMaxTargetsFor 获取最大目标数
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    CONVERT_FILTER_FUNCTIONS,
    getConvertFilterFn,
    getConvertibleCards,
    createEffectiveCard,
    getValidConvertTargets,
    getMaxTargetsFor
} from '../../../../js/utils/SkillConvertHelper.js';

// ==================== 测试辅助：Mock 全局常量 ====================
// SkillConvertHelper 依赖 CARD_DATABASE / SUITS / Utils，在 Node 环境需 mock

function mockGlobals() {
    global.CARD_DATABASE = {
        'sha': { name: '杀', type: 'basic', targetFilter: 'enemyInRange' },
        'guohe': { name: '过河拆桥', type: 'trick', targetFilter: 'enemyWithCards' },
        'tiesuo': { name: '铁索连环', type: 'trick', targetFilter: 'anyPlayer' }
    };
    global.SUITS = {
        SPADE: { name: '♠', color: 'black' },
        HEART: { name: '♥', color: 'red' },
        CLUB: { name: '♣', color: 'black' },
        DIAMOND: { name: '♦', color: 'red' }
    };
    global.Utils = {
        isInAttackRange: (game, from, to) => true  // 简化：总在范围内
    };
}

function restoreGlobals() {
    delete global.CARD_DATABASE;
    delete global.SUITS;
    delete global.Utils;
}

// ==================== Mock 卡牌 ====================

function makeCard(id, key, suit, rank = 'A') {
    return { id, key, name: key, suit, rank };
}

function makeRedCard(id, key = 'tao') {
    return makeCard(id, key, SUITS.HEART, 'A');
}

function makeBlackCard(id, key = 'juedou') {
    return makeCard(id, key, SUITS.SPADE, 'A');
}

function makeClubCard(id, key = 'sha') {
    return makeCard(id, key, SUITS.CLUB, 'A');
}

function makeShanCard(id) {
    return makeCard(id, 'shan', SUITS.HEART, '2');
}

// ==================== 测试用例 ====================

describe('SkillConvertHelper', () => {
    beforeEach(() => {
        mockGlobals();
    });

    afterEach(() => {
        restoreGlobals();
    });

    describe('CONVERT_FILTER_FUNCTIONS', () => {
        it('red 过滤函数应识别红色牌（红桃/方块）', () => {
            const fn = CONVERT_FILTER_FUNCTIONS['red'];
            expect(fn(makeCard('c1', 'tao', SUITS.HEART))).toBe(true);
            expect(fn(makeCard('c2', 'tao', SUITS.DIAMOND))).toBe(true);
            expect(fn(makeCard('c3', 'sha', SUITS.SPADE))).toBe(false);
            expect(fn(makeCard('c4', 'sha', SUITS.CLUB))).toBe(false);
        });

        it('black 过滤函数应识别黑色牌（黑桃/梅花）', () => {
            const fn = CONVERT_FILTER_FUNCTIONS['black'];
            expect(fn(makeCard('c1', 'juedou', SUITS.SPADE))).toBe(true);
            expect(fn(makeCard('c2', 'juedou', SUITS.CLUB))).toBe(true);
            expect(fn(makeCard('c3', 'tao', SUITS.HEART))).toBe(false);
            expect(fn(makeCard('c4', 'tao', SUITS.DIAMOND))).toBe(false);
        });

        it('club 过滤函数应识别梅花牌', () => {
            const fn = CONVERT_FILTER_FUNCTIONS['club'];
            expect(fn(makeCard('c1', 'sha', SUITS.CLUB))).toBe(true);
            expect(fn(makeCard('c2', 'sha', SUITS.SPADE))).toBe(false);
            expect(fn(makeCard('c3', 'tao', SUITS.HEART))).toBe(false);
        });

        it('shan 过滤函数应识别闪牌', () => {
            const fn = CONVERT_FILTER_FUNCTIONS['shan'];
            expect(fn(makeCard('c1', 'shan', SUITS.HEART))).toBe(true);
            expect(fn(makeCard('c2', 'sha', SUITS.SPADE))).toBe(false);
        });

        it('未知 filterKey 应返回 null', () => {
            expect(getConvertFilterFn('unknown')).toBeNull();
        });
    });

    describe('getConvertibleCards', () => {
        it('武圣（red）应过滤出手牌中的红色牌', () => {
            const player = {
                hand: [
                    makeCard('c1', 'tao', SUITS.HEART),    // 红色 ✓
                    makeCard('c2', 'sha', SUITS.SPADE),    // 黑色 ✗
                    makeCard('c3', 'juedou', SUITS.CLUB),  // 黑色 ✗
                    makeCard('c4', 'tao', SUITS.DIAMOND)   // 红色 ✓
                ]
            };
            const skillMeta = { convertFilter: 'red' };
            const cards = getConvertibleCards(player, skillMeta);
            expect(cards.length).toBe(2);
            expect(cards[0].id).toBe('c1');
            expect(cards[1].id).toBe('c4');
        });

        it('龙胆（shan）应过滤出手牌中的闪牌', () => {
            const player = {
                hand: [
                    makeCard('c1', 'shan', SUITS.HEART),   // 闪 ✓
                    makeCard('c2', 'sha', SUITS.SPADE),    // 杀 ✗
                    makeCard('c3', 'shan', SUITS.CLUB)     // 闪 ✓
                ]
            };
            const skillMeta = { convertFilter: 'shan' };
            const cards = getConvertibleCards(player, skillMeta);
            expect(cards.length).toBe(2);
        });

        it('奇袭（black）应过滤出手牌中的黑色牌', () => {
            const player = {
                hand: [
                    makeCard('c1', 'tao', SUITS.HEART),    // 红色 ✗
                    makeCard('c2', 'sha', SUITS.SPADE),    // 黑色 ✓
                    makeCard('c3', 'juedou', SUITS.CLUB)   // 黑色 ✓
                ]
            };
            const skillMeta = { convertFilter: 'black' };
            const cards = getConvertibleCards(player, skillMeta);
            expect(cards.length).toBe(2);
        });

        it('连环（club）应过滤出手牌中的梅花牌', () => {
            const player = {
                hand: [
                    makeCard('c1', 'sha', SUITS.CLUB),     // 梅花 ✓
                    makeCard('c2', 'sha', SUITS.SPADE),    // 黑桃 ✗
                    makeCard('c3', 'tao', SUITS.CLUB)      // 梅花 ✓
                ]
            };
            const skillMeta = { convertFilter: 'club' };
            const cards = getConvertibleCards(player, skillMeta);
            expect(cards.length).toBe(2);
        });

        it('无可转化牌时应返回空数组', () => {
            const player = { hand: [makeCard('c1', 'sha', SUITS.SPADE)] };
            const skillMeta = { convertFilter: 'red' };
            const cards = getConvertibleCards(player, skillMeta);
            expect(cards.length).toBe(0);
        });

        it('缺少 player/hand/skillMeta 时应返回空数组', () => {
            expect(getConvertibleCards(null, {})).toEqual([]);
            expect(getConvertibleCards({ hand: [] }, {})).toEqual([]);
            expect(getConvertibleCards({ hand: [] }, null)).toEqual([]);
        });
    });

    describe('createEffectiveCard', () => {
        it('武圣转化：红色牌 → 杀', () => {
            const sourceCard = makeCard('c1', 'tao', SUITS.HEART, '5');
            const skillMeta = { id: 'wusheng', convertTo: 'sha' };
            const eff = createEffectiveCard(sourceCard, skillMeta);

            expect(eff.key).toBe('sha');
            expect(eff.name).toBe('杀');
            expect(eff.type).toBe('basic');
            expect(eff.isConvertedCard).toBe(true);
            expect(eff.convertedBy).toBe('wusheng');
            expect(eff.convertedCards).toHaveLength(1);
            expect(eff.convertedCards[0].id).toBe('c1');
            expect(eff.convertedCards[0].key).toBe('tao');
            // 源牌的 suit/rank 应保留
            expect(eff.suit).toBe(SUITS.HEART);
        });

        it('奇袭转化：黑色牌 → 过河拆桥', () => {
            const sourceCard = makeCard('c1', 'sha', SUITS.SPADE, '7');
            const skillMeta = { id: 'qixi', convertTo: 'guohe' };
            const eff = createEffectiveCard(sourceCard, skillMeta);

            expect(eff.key).toBe('guohe');
            expect(eff.name).toBe('过河拆桥');
            expect(eff.type).toBe('trick');
            expect(eff.convertedBy).toBe('qixi');
        });

        it('连环转化：梅花牌 → 铁索连环', () => {
            const sourceCard = makeCard('c1', 'sha', SUITS.CLUB, '3');
            const skillMeta = { id: 'lianhuan', convertTo: 'tiesuo' };
            const eff = createEffectiveCard(sourceCard, skillMeta);

            expect(eff.key).toBe('tiesuo');
            expect(eff.name).toBe('铁索连环');
            expect(eff.convertedBy).toBe('lianhuan');
        });

        it('缺少 convertTo 时应返回源牌', () => {
            const sourceCard = makeCard('c1', 'tao', SUITS.HEART);
            const skillMeta = { id: 'test' };
            const eff = createEffectiveCard(sourceCard, skillMeta);
            expect(eff).toBe(sourceCard);
        });
    });

    describe('getValidConvertTargets', () => {
        function makePlayer(id, opts = {}) {
            return {
                id,
                isDead: opts.isDead || false,
                hand: opts.hand || [],
                equips: opts.equips || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
                judging: opts.judging || []
            };
        }

        function makeGame(players) {
            return { players };
        }

        it('杀（enemyInRange）：应返回攻击范围内的存活其他角色', () => {
            const player = makePlayer('p1');
            const target = makePlayer('p2');
            const dead = makePlayer('p3', { isDead: true });
            const self = player;
            const game = makeGame([player, target, dead]);

            const eff = { data: { targetFilter: 'enemyInRange' } };
            const validTargets = getValidConvertTargets(eff, player, game);

            expect(validTargets.length).toBe(1);
            expect(validTargets[0].id).toBe('p2');
        });

        it('过河拆桥（enemyWithCards）：应返回有牌的其他角色', () => {
            const player = makePlayer('p1');
            const withHand = makePlayer('p2', { hand: [makeCard('c1', 'sha', SUITS.SPADE)] });
            const withEquip = makePlayer('p3', { equips: { weapon: { id: 'e1' }, armor: null, horseMinus: null, horsePlus: null } });
            const noCards = makePlayer('p4');
            const game = makeGame([player, withHand, withEquip, noCards]);

            const eff = { data: { targetFilter: 'enemyWithCards' } };
            const validTargets = getValidConvertTargets(eff, player, game);

            expect(validTargets.length).toBe(2);
            expect(validTargets.map(t => t.id).sort()).toEqual(['p2', 'p3']);
        });

        it('铁索连环（anyPlayer）：应返回所有存活角色（包括自己）', () => {
            const player = makePlayer('p1');
            const other = makePlayer('p2');
            const dead = makePlayer('p3', { isDead: true });
            const game = makeGame([player, other, dead]);

            const eff = { data: { targetFilter: 'anyPlayer' } };
            const validTargets = getValidConvertTargets(eff, player, game);

            expect(validTargets.length).toBe(2);
            expect(validTargets.map(t => t.id).sort()).toEqual(['p1', 'p2']);
        });
    });

    describe('getMaxTargetsFor', () => {
        it('杀类卡牌应返回 1', () => {
            expect(getMaxTargetsFor('sha')).toBe(1);
            expect(getMaxTargetsFor('huosha')).toBe(1);
            expect(getMaxTargetsFor('leisha')).toBe(1);
        });

        it('过河拆桥应返回 1', () => {
            expect(getMaxTargetsFor('guohe')).toBe(1);
        });

        it('铁索连环应返回 2', () => {
            expect(getMaxTargetsFor('tiesuo')).toBe(2);
        });

        it('未知卡牌应返回 1（默认值）', () => {
            expect(getMaxTargetsFor('unknown')).toBe(1);
        });
    });
});
