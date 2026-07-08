/**
 * ImmediateTrickSystem.test.js
 *
 * P39 回归测试：AI 玩家使用过河拆桥/顺手牵羊时，必须能成功从目标玩家处弃/拿牌
 *
 * 2026-07-07 流程对齐更新：
 *   - 目标卡牌选择提前到无懈可击之前（GameEngine._resolveTargetCardForGuoheShunshou）
 *   - executeGuohe / executeShunshou 现在接受 additionalData.targetCardId（预选卡牌）
 *   - 兜底路径改为调用 selectTargetCardForTrick（AI 决策，不再弹窗 requestResponse）
 *   - 测试用例同步更新：覆盖"预选路径"与"兜底路径"两种调用方式
 *
 * 回归测试覆盖：
 * 1. AI 顺手牵羊 → 传入预选 targetCardId → 获得目标的真实手牌
 * 2. AI 顺手牵羊 → 未预选 → 兜底 selectTargetCardForTrick → takeCardFromPlayer 被调用
 * 3. AI 顺手牵羊 → 装备牌
 * 4. AI 顺手牵羊 → 目标无牌时安全返回
 * 5. AI 过河拆桥 → 传入预选 targetCardId → 弃置目标的真实手牌
 * 6. AI 过河拆桥 → 未预选 → 兜底 selectTargetCardForTrick → removeCardFromTarget 被调用
 * 7. AI 过河拆桥 → 判定牌
 * 8. AI 过河拆桥 → 目标无牌时安全返回
 * 9. selectTargetCardForTrick 返回的 cardInfo 结构正确（包含真 Card）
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
        // 2026-07-07 流程对齐：executeGuohe/Shunshou 不再调用 requestResponse，保留 mock 以便验证不被调用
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
        getGameState: opts.getGameState || vi.fn(() => ({ phase: 'play', players: [] })),
        // skillRegistry: 默认不提供，使 selectTargetCardForTrick 走随机兜底
        skillRegistry: opts.skillRegistry || null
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
        it('P39-1: AI 顺手牵羊 → 传入预选 targetCardId → 应正确获得目标的真实手牌', async () => {
            // 2026-07-07 流程对齐：目标卡牌由 GameEngine._resolveTargetCardForGuoheShunshou 预选
            // executeShunshou 通过 additionalData.targetCardId 接收预选结果
            await ts.executeShunshou(ai, target, ai.handCards[0], { targetCardId: 'target_card_1' });

            // 预选路径不应调用 requestResponse（已由上层 _resolveTargetCardForGuoheShunshou 完成）
            expect(e.requestResponse).not.toHaveBeenCalled();
            // takeCardFromPlayer 必须被调用，且参数是真 Card
            expect(e.takeCardFromPlayer).toHaveBeenCalledWith(
                target,
                expect.objectContaining({ id: 'target_card_1', name: '杀' }),
                ai,
                expect.objectContaining({ reason: 'shunshou' })
            );
        });

        it('P39-2: AI 顺手牵羊 → 未预选 → 兜底 selectTargetCardForTrick → takeCardFromPlayer 被调用', async () => {
            // 兜底路径：不传 additionalData.targetCardId，executeShunshou 内部调用 selectTargetCardForTrick
            await ts.executeShunshou(ai, target, ai.handCards[0]);

            // 兜底路径不应调用 requestResponse（改为 selectTargetCardForTrick，避免重复弹窗）
            expect(e.requestResponse).not.toHaveBeenCalled();
            // takeCardFromPlayer 必须被调用（兜底也会选一张）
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

            await ts.executeShunshou(ai, target, ai.handCards[0], { targetCardId: 'equip_1' });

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

            const result = await ts.executeShunshou(ai, target, ai.handCards[0]);
            expect(result.success).toBe(true);
            expect(e.takeCardFromPlayer).not.toHaveBeenCalled();
        });
    });

    // ==================== 过河拆桥 ====================
    describe('executeGuohe - AI 路径', () => {
        it('P39-5: AI 过河拆桥 → 传入预选 targetCardId → 应正确弃置目标的真实手牌', async () => {
            await ts.executeGuohe(ai, target, ai.handCards[0], { targetCardId: 'target_card_1' });

            expect(e.requestResponse).not.toHaveBeenCalled();
            expect(e.removeCardFromTarget).toHaveBeenCalledWith(
                target,
                expect.objectContaining({ cardId: 'target_card_1' })
            );
        });

        it('P39-6: AI 过河拆桥 → 未预选 → 兜底 selectTargetCardForTrick → removeCardFromTarget 被调用', async () => {
            await ts.executeGuohe(ai, target, ai.handCards[0]);

            expect(e.requestResponse).not.toHaveBeenCalled();
            expect(e.removeCardFromTarget).toHaveBeenCalledWith(
                target,
                expect.objectContaining({ cardId: 'target_card_1' })
            );
        });

        it('P39-7: AI 过河拆桥 → 判定牌 → 正确弃置判定牌', async () => {
            const judgeCard = makeCard({ key: 'lebusishu', name: '乐不思蜀', id: 'judge_1', type: 'delay' });
            target.handCards = [];
            e.judgeCards.set(target.id, [judgeCard]);

            await ts.executeGuohe(ai, target, ai.handCards[0], { targetCardId: 'judge_1' });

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

    // ==================== selectTargetCardForTrick 接口契约验证 ====================
    describe('接口契约：selectTargetCardForTrick 返回值', () => {
        it('P39-9: selectTargetCardForTrick 返回的 cardInfo 必须包含真 Card（有 .id .name .suit）', async () => {
            // 2026-07-07 流程对齐：selectTargetCardForTrick 是公共 AI 决策方法
            // 返回 { card, cardId, zone, slot? }，其中 card 必须是真 Card 对象
            const cardInfo = ts.selectTargetCardForTrick(ai, target, 'shunshou');

            expect(cardInfo).toBeDefined();
            expect(cardInfo.card).toBeDefined();
            // 真 Card 有这些字段
            expect(cardInfo.card).toHaveProperty('id');
            expect(cardInfo.card).toHaveProperty('name');
            expect(cardInfo.card).toHaveProperty('suit');
            // cardInfo 包装对象有的 zone/cardId 字段
            expect(cardInfo).toHaveProperty('zone');
            expect(cardInfo).toHaveProperty('cardId');
            // 但 card 本身不应有 zone/cardId（它是真 Card，不是包装对象）
            expect(cardInfo.card).not.toHaveProperty('zone');
            expect(cardInfo.card).not.toHaveProperty('cardId');
        });
    });
});
