/**
 * ImmediateTrickSystem.test.js
 *
 * P39 回归测试：AI 玩家使用过河拆桥/顺手牵羊时，必须能成功从目标玩家处弃/拿牌
 *
 * 根因（修复前）：
 *   - executeGuohe / executeShunshou 的 aiDecide 返回 `{ card: available[...] }`
 *   - `available[i]` 是 CardQueryService.getTargetCards 返回的包装对象 { card, cardId, zone, slot }
 *   - 包装对象没有 .id 字段
 *   - requestResponse 读 `decision.card?.id` 始终为 undefined
 *   - 后续 `if (shunshouResp.cardId)` 走不到 takeCardFromPlayer / removeCardFromTarget
 *
 * 修复：aiDecide 改为返回 `{ card: available[...].card }`（真 Card 对象）
 *
 * 回归测试覆盖：
 * 1. AI 顺手牵羊 → 获得目标的真实手牌
 * 2. AI 过河拆桥 → 弃置目标的真实手牌
 * 3. AI 顺手牵羊 → 装备牌
 * 4. AI 顺手牵羊 → 目标无牌时安全返回（不会因 .card 报错）
 * 5. AI 过河拆桥 → 判定牌
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ImmediateTrickSystem } from '../../src/services/ImmediateTrickSystem.js';

// ==================== 测试辅助 ====================
function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        type: opts.type || 'basic',
        toJSON() {
            return { key: this.key, name: this.name, id: this.id, suit: this.suit, rank: this.rank };
        },
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead || false,
        hp: opts.hp ?? 4,
        maxHp: opts.maxHp ?? 4,
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null, treasure: null },
        judgeCards: opts.judgeCards || [],
        skills: opts.skills || [],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) { return this.skills?.includes(skillId); },
        serializeState() { return { id: this.id, name: this.name, isDead: this.isDead, handCards: this.handCards.map(c => c.toJSON ? c.toJSON() : c) }; }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        deck: opts.deck || { discard: vi.fn() },
        judgeCards: opts.judgeCards || new Map(),
        log: vi.fn(),
        emit: vi.fn(),
        triggerTiming: opts.triggerTiming || vi.fn().mockResolvedValue(undefined),
        getPlayerLogName: vi.fn(p => p.name || p.id),
        aiWait: vi.fn().mockResolvedValue(undefined),
        // requestResponse: 模拟真实 requestResponse 行为（读 decision.card.id）
        requestResponse: vi.fn(async (player, options) => {
            if (player.isAI && options.aiDecide) {
                const decision = await options.aiDecide();
                if (!decision) return { response: 'pass', cardId: null };
                return {
                    response: options.responseType,
                    cardId: decision.card?.id || null,
                    cardIds: decision.cardIds || (decision.extraCards ? [decision.card.id, ...decision.extraCards.map(c => c.id)] : null),
                    raw: decision
                };
            }
            return { response: 'pass', cardId: null };
        }),
        // getTargetCards: 模拟 CardQueryService.getTargetCards
        getTargetCards: opts.getTargetCards || vi.fn((target) => {
            const cards = [];
            for (const c of target.handCards) {
                cards.push({ card: c, cardId: c.id, zone: 'hand' });
            }
            for (const [slot, equip] of Object.entries(target.equipments)) {
                if (equip) cards.push({ card: equip, cardId: equip.id, zone: 'equip', slot });
            }
            const judgeList = e.judgeCards.get(target.id) || [];
            for (const jc of judgeList) {
                cards.push({ card: jc, cardId: jc.id || jc.key, zone: 'judge' });
            }
            return cards;
        }),
        takeCardFromPlayer: opts.takeCardFromPlayer || vi.fn().mockResolvedValue({ success: true }),
        removeCardFromTarget: opts.removeCardFromTarget || vi.fn().mockResolvedValue({ success: true }),
        gainCardsToHandAsync: opts.gainCardsToHandAsync || vi.fn().mockResolvedValue({ success: true }),
        drawCardsAsync: opts.drawCardsAsync || vi.fn().mockResolvedValue({ success: true, cards: [] }),
        discardCard: opts.discardCard || vi.fn().mockResolvedValue({ success: true }),
        getGameState: opts.getGameState || vi.fn(() => ({ phase: 'play', players: [] }))
    };
    return e;
}

// ==================== P39 回归测试 ====================
describe('ImmediateTrickSystem - P39 修复：AI 顺手牵羊/过河拆桥能正确抽牌', () => {
    let e, ts, ai, target, targetCard;

    beforeEach(() => {
        targetCard = makeCard({ key: 'sha', name: '杀', id: 'target_card_1' });
        target = makePlayer('target', {
            name: '黄盖',
            isAI: true,
            handCards: [targetCard]
        });
        ai = makePlayer('ai', {
            name: '曹丕',
            isAI: true,
            handCards: [makeCard({ key: 'shunshou', name: '顺手牵羊', id: 'shunshou_1' })]
        });
        e = makeEngine({ players: [ai, target] });
        ts = new ImmediateTrickSystem(e);
    });

    // ==================== 顺手牵羊 ====================
    describe('executeShunshou - AI 路径', () => {
        it('P39-1: AI 顺手牵羊 → 应正确获得目标的真实手牌（有 cardId）', async () => {
            // 修复前：aiDecide 返回包装对象，cardId 为 undefined → takeCardFromPlayer 不会被调用
            // 修复后：aiDecide 返回真 Card，cardId 有值 → takeCardFromPlayer 被调用
            await ts.executeShunshou(ai, target, ai.handCards[0]);

            expect(e.requestResponse).toHaveBeenCalled();
            // requestResponse 的 aiDecide 内部应该返回 decision.card.id = 'target_card_1'
            const reqCall = e.requestResponse.mock.calls[0];
            const aiDecide = reqCall[1].aiDecide;
            const decision = await aiDecide();
            expect(decision.card).toBeDefined();
            expect(decision.card.id).toBe('target_card_1');  // 真 Card 的 id
            expect(decision.card.name).toBe('杀');
        });

        it('P39-2: AI 顺手牵羊 → 模拟 requestResponse 完整流程 → takeCardFromPlayer 被调用', async () => {
            // 更接近真实场景的测试：让 mock requestResponse 执行 aiDecide
            // 验证最终的 takeCardFromPlayer 会被调用
            await ts.executeShunshou(ai, target, ai.handCards[0]);

            // 关键：takeCardFromPlayer 必须被调用
            // 修复前 cardId 为 null → 不会进入 if 分支 → takeCardFromPlayer 不被调用
            // 修复后 cardId 有效 → 进入 if 分支 → takeCardFromPlayer 被调用
            expect(e.takeCardFromPlayer).toHaveBeenCalledWith(
                target,
                expect.objectContaining({ id: 'target_card_1', name: '杀' }),
                ai,
                expect.objectContaining({ reason: 'shunshou' })
            );
        });

        it('P39-3: AI 顺手牵羊 → 目标装备牌 → 正确拿走装备', async () => {
            const equip = makeCard({ key: 'zhugeliannu', name: '诸葛连弩', id: 'equip_1' });
            target.handCards = [];
            target.equipments.weapon = equip;

            await ts.executeShunshou(ai, target, ai.handCards[0]);

            expect(e.takeCardFromPlayer).toHaveBeenCalledWith(
                target,
                expect.objectContaining({ id: 'equip_1', name: '诸葛连弩' }),
                ai,
                expect.objectContaining({ reason: 'shunshou' })
            );
        });

        it('P39-4: AI 顺手牵羊 → 目标无牌 → 安全返回不报错', async () => {
            target.handCards = [];
            target.equipments = { weapon: null, armor: null, horseMinus: null, horsePlus: null, treasure: null };

            // 不应抛错（修复前 .card 也不会报错因为 available.length === 0 时直接 return）
            const result = await ts.executeShunshou(ai, target, ai.handCards[0]);
            expect(result.success).toBe(true);
            expect(e.takeCardFromPlayer).not.toHaveBeenCalled();
        });
    });

    // ==================== 过河拆桥 ====================
    describe('executeGuohe - AI 路径', () => {
        it('P39-5: AI 过河拆桥 → 应正确弃置目标的真实手牌（有 cardId）', async () => {
            await ts.executeGuohe(ai, target, ai.handCards[0]);

            expect(e.requestResponse).toHaveBeenCalled();
            const reqCall = e.requestResponse.mock.calls[0];
            const aiDecide = reqCall[1].aiDecide;
            const decision = await aiDecide();
            expect(decision.card).toBeDefined();
            expect(decision.card.id).toBe('target_card_1');
            expect(decision.card.name).toBe('杀');
        });

        it('P39-6: AI 过河拆桥 → 模拟 requestResponse 完整流程 → removeCardFromTarget 被调用', async () => {
            await ts.executeGuohe(ai, target, ai.handCards[0]);

            // 关键：removeCardFromTarget 必须被调用
            expect(e.removeCardFromTarget).toHaveBeenCalledWith(
                target,
                expect.objectContaining({ cardId: 'target_card_1' })
            );
        });

        it('P39-7: AI 过河拆桥 → 判定牌 → 正确弃置判定牌', async () => {
            const judgeCard = makeCard({ key: 'lebusishu', name: '乐不思蜀', id: 'judge_1', type: 'delay' });
            target.handCards = [];
            e.judgeCards.set(target.id, [judgeCard]);

            await ts.executeGuohe(ai, target, ai.handCards[0]);

            expect(e.removeCardFromTarget).toHaveBeenCalledWith(
                target,
                expect.objectContaining({ cardId: 'judge_1', zone: 'judge' })
            );
        });

        it('P39-8: AI 过河拆桥 → 目标无牌 → 安全返回不报错', async () => {
            target.handCards = [];
            target.equipments = { weapon: null, armor: null, horseMinus: null, horsePlus: null, treasure: null };

            const result = await ts.executeGuohe(ai, target, ai.handCards[0]);
            expect(result.success).toBe(true);
            expect(e.removeCardFromTarget).not.toHaveBeenCalled();
        });
    });

    // ==================== 接口契约验证 ====================
    describe('接口契约：aiDecide 返回值', () => {
        it('P39-9: aiDecide 返回的 decision.card 必须是真 Card（有 .id .name .suit），不是包装对象', async () => {
            await ts.executeShunshou(ai, target, ai.handCards[0]);

            const reqCall = e.requestResponse.mock.calls[0];
            const aiDecide = reqCall[1].aiDecide;
            const decision = await aiDecide();

            // 真 Card 有这些字段
            expect(decision.card).toHaveProperty('id');
            expect(decision.card).toHaveProperty('name');
            expect(decision.card).toHaveProperty('suit');
            // 包装对象有的 zone/slot/cardId 字段不应该出现在真 Card 上
            expect(decision.card).not.toHaveProperty('zone');
            expect(decision.card).not.toHaveProperty('cardId');
        });
    });
});
