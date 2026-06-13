/**
 * GameEngine基础接口.test.js
 *
 * 测试 2026-06-11 第 8 批补正新增的 4 组基础接口：
 * 1. isAlly / isEnemy（身份派系判断）
 * 2. isElementDamage / hasElementDamage（属性伤害判断）
 * 3. getShaCards / getCurrentShaCount / getAvailableShaCount（杀合集）
 * 4. isJudgementCard / getJudgementCards / hasJudgement（判定区判断，2026-06-11 新增）
 *
 * 这是服务端基础接口全集（2026-06-11），客户端需同步实现等价接口
 */

import { describe, it, expect } from 'vitest';
import { GameEngine } from '../../src/services/GameEngine.js';

function makeEngine(opts = {}) {
    const e = new GameEngine();
    e.gameMode = opts.gameMode || 'identity';
    if (opts.gameState) e.gameState = opts.gameState;
    return e;
}

function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isDead: opts.isDead ?? false,
        hp: opts.hp ?? 4,
        handCards: opts.handCards || [],
        faction: opts.faction || 'qun',
        team: opts.team || null,
        role: opts.role || null,
        judgeCards: opts.judgeCards || [],
        ...opts
    };
}

// ==================== 1. isAlly / isEnemy ====================
describe('GameEngine基础接口 - isAlly / isEnemy（身份派系）', () => {
    it('自己永远是自己人', () => {
        const e = makeEngine();
        const p1 = makePlayer('p1', { role: 'lord' });
        expect(e.isAlly(p1, p1)).toBe(true);
    });

    it('identity 模式：主公 vs 忠臣 → 友方', () => {
        const e = makeEngine({ gameMode: 'identity' });
        const lord = makePlayer('p1', { role: 'lord' });
        const loyalist = makePlayer('p2', { role: 'loyalist' });
        expect(e.isAlly(lord, loyalist)).toBe(true);
        expect(e.isEnemy(lord, loyalist)).toBe(false);
    });

    it('identity 模式：主公 vs 反贼 → 敌对', () => {
        const e = makeEngine({ gameMode: 'identity' });
        const lord = makePlayer('p1', { role: 'lord' });
        const rebel = makePlayer('p2', { role: 'rebel' });
        expect(e.isAlly(lord, rebel)).toBe(false);
        expect(e.isEnemy(lord, rebel)).toBe(true);
    });

    it('identity 模式：主公 vs 内奸 → 敌对', () => {
        const e = makeEngine({ gameMode: 'identity' });
        const lord = makePlayer('p1', { role: 'lord' });
        const traitor = makePlayer('p2', { role: 'traitor' });
        expect(e.isAlly(lord, traitor)).toBe(false);
    });

    it('identity 模式：忠臣 vs 主公 → 友方（双向）', () => {
        const e = makeEngine({ gameMode: 'identity' });
        const lord = makePlayer('p1', { role: 'lord' });
        const loyalist = makePlayer('p2', { role: 'loyalist' });
        expect(e.isAlly(loyalist, lord)).toBe(true);
    });

    it('identity 模式：忠臣 vs 忠臣 → 友方', () => {
        const e = makeEngine({ gameMode: 'identity' });
        const loyalist1 = makePlayer('p1', { role: 'loyalist' });
        const loyalist2 = makePlayer('p2', { role: 'loyalist' });
        expect(e.isAlly(loyalist1, loyalist2)).toBe(true);
    });

    it('identity 模式：忠臣 vs 反贼 → 敌对', () => {
        const e = makeEngine({ gameMode: 'identity' });
        const loyalist = makePlayer('p1', { role: 'loyalist' });
        const rebel = makePlayer('p2', { role: 'rebel' });
        expect(e.isAlly(loyalist, rebel)).toBe(false);
    });

    it('identity 模式：反贼 vs 反贼 → 友方', () => {
        const e = makeEngine({ gameMode: 'identity' });
        const rebel1 = makePlayer('p1', { role: 'rebel' });
        const rebel2 = makePlayer('p2', { role: 'rebel' });
        expect(e.isAlly(rebel1, rebel2)).toBe(true);
    });

    it('identity 模式：内奸 vs 任何角色 → 敌对（独自为战）', () => {
        const e = makeEngine({ gameMode: 'identity' });
        const traitor = makePlayer('p1', { role: 'traitor' });
        expect(e.isAlly(traitor, makePlayer('p2', { role: 'lord' }))).toBe(false);
        expect(e.isAlly(traitor, makePlayer('p3', { role: 'rebel' }))).toBe(false);
        expect(e.isAlly(traitor, makePlayer('p4', { role: 'loyalist' }))).toBe(false);
    });

    it('2v2 模式：基于 team 阵营', () => {
        const e = makeEngine({ gameMode: '2v2' });
        const p1 = makePlayer('p1', { team: 'A' });
        const p2 = makePlayer('p2', { team: 'A' });
        const p3 = makePlayer('p3', { team: 'B' });
        expect(e.isAlly(p1, p2)).toBe(true);
        expect(e.isAlly(p1, p3)).toBe(false);
    });

    it('其他模式（无 gameMode）→ id 不同即敌对', () => {
        const e = makeEngine({ gameMode: 'unknown' });
        const p1 = makePlayer('p1');
        const p2 = makePlayer('p2');
        expect(e.isAlly(p1, p2)).toBe(false);
    });

    it('null player → false', () => {
        const e = makeEngine();
        const p1 = makePlayer('p1');
        expect(e.isAlly(null, p1)).toBe(false);
        expect(e.isAlly(p1, null)).toBe(false);
    });
});

// ==================== 2. isElementDamage / hasElementDamage ====================
describe('GameEngine基础接口 - isElementDamage / hasElementDamage（属性伤害）', () => {
    const e = makeEngine();
    const makeCard = (opts) => ({ key: 'sha', suit: 'spade', rank: 1, ...opts });

    it('isElementDamage(普通杀) → false', () => {
        expect(e.isElementDamage(makeCard({ key: 'sha', element: 'normal' }))).toBe(false);
    });

    it('isElementDamage(火杀 element=fire) → true', () => {
        expect(e.isElementDamage(makeCard({ key: 'sha', element: 'fire' }))).toBe(true);
    });

    it('isElementDamage(雷杀 element=thunder) → true', () => {
        expect(e.isElementDamage(makeCard({ key: 'sha', element: 'thunder' }))).toBe(true);
    });

    it('isElementDamage(冰杀 element=ice) → true', () => {
        expect(e.isElementDamage(makeCard({ key: 'sha', element: 'ice' }))).toBe(true);
    });

    it('isElementDamage(火杀 key=huosha) → true', () => {
        expect(e.isElementDamage(makeCard({ key: 'huosha' }))).toBe(true);
    });

    it('isElementDamage(雷杀 key=leisha) → true', () => {
        expect(e.isElementDamage(makeCard({ key: 'leisha' }))).toBe(true);
    });

    it('isElementDamage(冰杀 key=icesha) → true', () => {
        expect(e.isElementDamage(makeCard({ key: 'icesha' }))).toBe(true);
    });

    it('isElementDamage(火攻 key=huogong) → true', () => {
        expect(e.isElementDamage(makeCard({ key: 'huogong' }))).toBe(true);
    });

    it('isElementDamage(决斗 juedou) → false（决斗非属性伤害）', () => {
        expect(e.isElementDamage(makeCard({ key: 'juedou' }))).toBe(false);
    });

    it('isElementDamage(null) → false', () => {
        expect(e.isElementDamage(null)).toBe(false);
    });

    it('hasElementDamage(手牌有火杀) → true', () => {
        const p = makePlayer('p1', { handCards: [makeCard({ key: 'sha' }), makeCard({ key: 'huosha' })] });
        expect(e.hasElementDamage(p)).toBe(true);
    });

    it('hasElementDamage(手牌无属性伤害) → false', () => {
        const p = makePlayer('p1', { handCards: [makeCard({ key: 'sha' }), makeCard({ key: 'shan' })] });
        expect(e.hasElementDamage(p)).toBe(false);
    });

    it('hasElementDamage(null player) → false', () => {
        expect(e.hasElementDamage(null)).toBe(false);
    });
});

// ==================== 3. getShaCards / getCurrentShaCount / getAvailableShaCount ====================
describe('GameEngine基础接口 - getShaCards / getShaCount（杀合集）', () => {
    const e = makeEngine();
    const makeCard = (opts) => ({ key: 'sha', suit: 'spade', rank: 1, ...opts });

    it('getShaCards(手牌有基础杀) → 返回基础杀', () => {
        const p = makePlayer('p1', { handCards: [makeCard({ key: 'sha', id: 's1' })] });
        const shas = e.getShaCards(p);
        expect(shas).toHaveLength(1);
        expect(shas[0].id).toBe('s1');
    });

    it('getShaCards(手牌有火杀 key=huosha) → 返回火杀', () => {
        const p = makePlayer('p1', { handCards: [makeCard({ key: 'huosha', id: 'hs1' })] });
        const shas = e.getShaCards(p);
        expect(shas).toHaveLength(1);
        expect(shas[0].id).toBe('hs1');
    });

    it('getShaCards(手牌有雷杀 key=leisha) → 返回雷杀', () => {
        const p = makePlayer('p1', { handCards: [makeCard({ key: 'leisha', id: 'ls1' })] });
        const shas = e.getShaCards(p);
        expect(shas).toHaveLength(1);
        expect(shas[0].id).toBe('ls1');
    });

    it('getShaCards(手牌混合 杀/闪/桃) → 仅返回杀类', () => {
        const p = makePlayer('p1', {
            handCards: [
                makeCard({ key: 'sha', id: 's1' }),
                makeCard({ key: 'shan', id: 'sh1' }),
                makeCard({ key: 'tao', id: 't1' }),
                makeCard({ key: 'huosha', id: 'hs1' })
            ]
        });
        const shas = e.getShaCards(p);
        expect(shas).toHaveLength(2);
        expect(shas.map(c => c.id)).toEqual(['s1', 'hs1']);
    });

    it('getShaCards(key=sha + element=fire) → 返回（兼容）', () => {
        const p = makePlayer('p1', { handCards: [makeCard({ key: 'sha', element: 'fire', id: 's1' })] });
        const shas = e.getShaCards(p);
        expect(shas).toHaveLength(1);
    });

    it('getShaCards(虚拟杀 isVirtual) → 返回', () => {
        const p = makePlayer('p1', { handCards: [{ key: 'sha', isVirtual: true, isSha: true, id: 'v1' }] });
        const shas = e.getShaCards(p);
        expect(shas).toHaveLength(1);
    });

    it('getShaCards(转化杀卡 isConvertedCard) → 返回', () => {
        const p = makePlayer('p1', { handCards: [{ key: 'sha', isConvertedCard: true, convertedTo: 'sha', id: 'c1' }] });
        const shas = e.getShaCards(p);
        expect(shas).toHaveLength(1);
    });

    it('getShaCards(null player) → 空数组', () => {
        expect(e.getShaCards(null)).toEqual([]);
    });

    it('getShaCards(player 无手牌) → 空数组', () => {
        const p = makePlayer('p1', { handCards: [] });
        expect(e.getShaCards(p)).toEqual([]);
    });

    it('getCurrentShaCount(无已用) → 0', () => {
        const p = makePlayer('p1');
        expect(e.getCurrentShaCount(p)).toBe(0);
    });
});

// ==================== 4. isJudgementCard / getJudgementCards / hasJudgement ====================
// 2026-06-11 新增判定区基础接口（AI 决策高频复用）
describe('GameEngine基础接口 - isJudgementCard / getJudgementCards / hasJudgement（判定区）', () => {
    const e = makeEngine();
    const makeCard = (opts) => ({ key: 'lebusishu', suit: 'spade', rank: 1, type: 'delay_trick', ...opts });

    it('isJudgementCard(type=delay_trick) → true', () => {
        expect(e.isJudgementCard(makeCard({ key: 'lebusishu', type: 'delay_trick' }))).toBe(true);
    });

    it('isJudgementCard(key=lebusishu) → true', () => {
        expect(e.isJudgementCard({ key: 'lebusishu' })).toBe(true);
    });

    it('isJudgementCard(key=shandian) → true', () => {
        expect(e.isJudgementCard({ key: 'shandian' })).toBe(true);
    });

    it('isJudgementCard(key=bingliang) → true', () => {
        expect(e.isJudgementCard({ key: 'bingliang' })).toBe(true);
    });

    it('isJudgementCard(基础杀 key=sha) → false', () => {
        expect(e.isJudgementCard({ key: 'sha' })).toBe(false);
    });

    it('isJudgementCard(桃 key=tao) → false', () => {
        expect(e.isJudgementCard({ key: 'tao' })).toBe(false);
    });

    it('isJudgementCard(null) → false', () => {
        expect(e.isJudgementCard(null)).toBe(false);
    });

    it('getJudgementCards(player 有判定区) → 返回所有判定牌', () => {
        const p = makePlayer('p1', {
            judgeCards: [
                { key: 'lebusishu', id: 'j1' },
                { key: 'shandian', id: 'j2' }
            ]
        });
        const cards = e.getJudgementCards(p);
        expect(cards).toHaveLength(2);
        expect(cards.map(c => c.id)).toEqual(['j1', 'j2']);
    });

    it('getJudgementCards(player 无判定区) → 空数组', () => {
        const p = makePlayer('p1', { judgeCards: [] });
        expect(e.getJudgementCards(p)).toEqual([]);
    });

    it('getJudgementCards(null player) → 空数组', () => {
        expect(e.getJudgementCards(null)).toEqual([]);
    });

    it('hasJudgement(player 无判定区) → false', () => {
        const p = makePlayer('p1', { judgeCards: [] });
        expect(e.hasJudgement(p)).toBe(false);
    });

    it('hasJudgement(player 有判定区) → true', () => {
        const p = makePlayer('p1', { judgeCards: [{ key: 'lebusishu', id: 'j1' }] });
        expect(e.hasJudgement(p)).toBe(true);
    });

    it('hasJudgement(指定 key=shandian 存在) → true', () => {
        const p = makePlayer('p1', { judgeCards: [{ key: 'lebusishu' }, { key: 'shandian' }] });
        expect(e.hasJudgement(p, 'shandian')).toBe(true);
    });

    it('hasJudgement(指定 key=bingliang 不存在) → false', () => {
        const p = makePlayer('p1', { judgeCards: [{ key: 'lebusishu' }] });
        expect(e.hasJudgement(p, 'bingliang')).toBe(false);
    });

    it('hasJudgement(null player) → false', () => {
        expect(e.hasJudgement(null)).toBe(false);
    });

    it('hasJudgement(null player + 指定 key) → false', () => {
        expect(e.hasJudgement(null, 'shandian')).toBe(false);
    });
});
