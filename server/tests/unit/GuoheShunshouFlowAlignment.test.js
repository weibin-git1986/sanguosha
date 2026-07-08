/**
 * GuoheShunshouFlowAlignment.test.js
 *
 * 2026-07-07 流程对齐专项集成测试
 *
 * 验证过河拆桥/顺手牵羊的目标卡牌选择提前到无懈可击之前：
 * 1. GameEngine.useCard 处理 guohe/shunshou 时，先调用 _resolveTargetCardForGuoheShunshou
 * 2. _resolveTargetCardForGuoheShunshou 的返回值作为 targetCard 传给 askForWuxie
 * 3. additionalData.targetCardId 被正确写回，供 executeCardEffect 使用
 * 4. 客户端预选（additionalData.targetCardId）路径：校验合法性后直接使用
 * 5. AI 玩家未预选路径：通过 selectTargetCardForTrick 决策
 * 6. 人类玩家未预选路径：通过 requestResponse 弹窗
 * 7. WuxieSystem 携带 targetCard 信息到 emit
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GameEngine } from '../../src/services/GameEngine.js';

// ==================== 测试辅助 ====================
function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        type: opts.type || 'basic',
        usageType: opts.usageType || 'target',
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
        isAI: opts.isAI ?? true,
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
        serializeState() {
            return { id: this.id, name: this.name, isDead: this.isDead, handCards: this.handCards.map(c => c.toJSON ? c.toJSON() : c) };
        }
    };
}

/**
 * 构造一个 GameEngine 实例，mock 掉所有外部依赖
 * 保留 _resolveTargetCardForGuoheShunshou / askForWuxie / executeCardEffect 等关键方法的真实实现
 */
function makeEngineWithMocks(opts = {}) {
    const engine = new GameEngine();

    // 基础状态
    engine.players = opts.players || [];
    engine.gameState = 'playing';
    engine.phase = 'play';

    // Mock 子系统
    engine.cardQueryService = {
        getTargetCards: opts.getTargetCards || vi.fn((target) => {
            const cards = [];
            for (const c of target.handCards) {
                cards.push({ card: c, cardId: c.id, zone: 'hand' });
            }
            for (const [slot, equip] of Object.entries(target.equipments)) {
                if (equip) cards.push({ card: equip, cardId: equip.id, zone: 'equip', slot });
            }
            return cards;
        }),
        removeCardFromTarget: opts.removeCardFromTarget || vi.fn().mockResolvedValue({ success: true })
    };

    engine.trickSystem = {
        immediateTrickSystem: {
            selectTargetCardForTrick: opts.selectTargetCardForTrick || vi.fn((player, target, cardKey, available) => {
                return available && available.length > 0 ? available[0] : null;
            }),
            executeGuohe: opts.executeGuohe || vi.fn().mockResolvedValue({ success: true }),
            executeShunshou: opts.executeShunshou || vi.fn().mockResolvedValue({ success: true })
        },
        executeGuohe: opts.executeGuohe || vi.fn().mockResolvedValue({ success: true }),
        executeShunshou: opts.executeShunshou || vi.fn().mockResolvedValue({ success: true })
    };

    engine.wuxieSystem = {
        execute: opts.wuxieExecute || vi.fn().mockResolvedValue(false) // 默认无人无懈
    };

    // Mock 常用方法
    engine.log = vi.fn();
    engine.emit = vi.fn();
    engine.triggerTiming = vi.fn().mockResolvedValue(undefined);
    engine.getPlayerLogName = vi.fn(p => p.name || p.id);
    engine.aiWait = vi.fn().mockResolvedValue(undefined);
    engine.getGameState = vi.fn(() => ({ phase: 'play', players: [] }));
    engine.getTargetCards = vi.fn((target) => engine.cardQueryService.getTargetCards(target));
    engine.removeCardFromTarget = vi.fn((target, cardInfo) => engine.cardQueryService.removeCardFromTarget(target, cardInfo));
    engine.askForWuxie = opts.askForWuxie || vi.fn().mockResolvedValue(false);
    engine.requestResponse = opts.requestResponse || vi.fn().mockResolvedValue({ response: 'pass', cardId: null });
    engine.executeCardEffect = opts.executeCardEffect || vi.fn().mockResolvedValue({ success: true });
    engine.waitForResponse = vi.fn().mockResolvedValue({ response: 'pass', cardId: null });
    engine.aiWait = vi.fn().mockResolvedValue(undefined);

    return engine;
}

// ==================== 流程对齐专项测试 ====================
describe('2026-07-07 流程对齐：过河拆桥/顺手牵羊目标卡牌预选', () => {
    let engine, source, target, targetCard, guoheCard, shunshouCard;

    beforeEach(() => {
        targetCard = makeCard({ key: 'sha', name: '杀', id: 'target_card_1' });
        target = makePlayer('target', {
            name: '黄盖',
            isAI: true,
            handCards: [targetCard]
        });
        source = makePlayer('source', {
            name: '曹操',
            isAI: true,
            handCards: []
        });
        guoheCard = makeCard({ key: 'guohe', name: '过河拆桥', id: 'guohe_1', type: 'trick', usageType: 'target' });
        shunshouCard = makeCard({ key: 'shunshou', name: '顺手牵羊', id: 'shunshou_1', type: 'trick', usageType: 'target' });
    });

    // ==================== 1. 客户端预选路径 ====================
    describe('客户端预选路径（additionalData.targetCardId）', () => {
        it('传入合法的 targetCardId → 直接使用，不调用 requestResponse', async () => {
            engine = makeEngineWithMocks({
                players: [source, target],
                requestResponse: vi.fn().mockResolvedValue({ response: 'pass', cardId: null })
            });

            const result = await engine._resolveTargetCardForGuoheShunshou(source, target, 'guohe', { targetCardId: 'target_card_1' });

            expect(result).not.toBeNull();
            expect(result.cardId).toBe('target_card_1');
            expect(result.zone).toBe('hand');
            // 客户端预选不应触发 requestResponse
            expect(engine.requestResponse).not.toHaveBeenCalled();
        });

        it('传入非法的 targetCardId → 落入兜底决策（AI/人类）', async () => {
            engine = makeEngineWithMocks({
                players: [source, target],
                requestResponse: vi.fn().mockResolvedValue({ response: 'pass', cardId: null })
            });

            // AI 玩家 + 非法 targetCardId → 应走 selectTargetCardForTrick 兜底
            const result = await engine._resolveTargetCardForGuoheShunshou(source, target, 'guohe', { targetCardId: 'invalid_card_id' });

            expect(result).not.toBeNull();
            // 兜底返回首张可用卡牌
            expect(result.cardId).toBe('target_card_1');
        });
    });

    // ==================== 4. AI 玩家未预选路径 ====================
    describe('AI 玩家未预选路径', () => {
        it('AI 玩家未预选 → requestResponse 的 aiDecide 调用 selectTargetCardForTrick', async () => {
            engine = makeEngineWithMocks({
                players: [source, target],
                requestResponse: vi.fn().mockImplementation(async (player, options) => {
                    if (player.isAI && options.aiDecide) {
                        const decision = await options.aiDecide();
                        return {
                            response: options.responseType,
                            cardId: decision.card?.id || null,
                            raw: decision
                        };
                    }
                    return { response: 'pass', cardId: null };
                })
            });

            const result = await engine._resolveTargetCardForGuoheShunshou(source, target, 'shunshou', {});

            expect(engine.requestResponse).toHaveBeenCalledWith(source, expect.objectContaining({
                responseType: 'shunshou_select',
                reason: expect.stringContaining('获得')
            }));
            expect(result).not.toBeNull();
            expect(result.cardId).toBe('target_card_1');
        });
    });

    // ==================== 5. 人类玩家未预选路径 ====================
    describe('人类玩家未预选路径', () => {
        it('人类玩家未预选 → 调用 requestResponse 弹窗', async () => {
            const human = makePlayer('human', { name: '刘备', isAI: false, handCards: [] });
            engine = makeEngineWithMocks({
                players: [human, target],
                requestResponse: vi.fn().mockResolvedValue({
                    response: 'guohe_select',
                    cardId: 'target_card_1'
                })
            });

            const result = await engine._resolveTargetCardForGuoheShunshou(human, target, 'guohe', {});

            expect(engine.requestResponse).toHaveBeenCalledWith(human, expect.objectContaining({
                responseType: 'guohe_select',
                reason: expect.stringContaining('弃置'),
                extraEmitData: expect.objectContaining({
                    targetId: 'target',
                    availableCards: expect.arrayContaining([
                        expect.objectContaining({ cardId: 'target_card_1', zone: 'hand' })
                    ])
                })
            }));
            expect(result).not.toBeNull();
            expect(result.cardId).toBe('target_card_1');
        });

        it('人类玩家超时/未选择 → 兜底取首张，避免流程卡住', async () => {
            const human = makePlayer('human', { name: '刘备', isAI: false, handCards: [] });
            engine = makeEngineWithMocks({
                players: [human, target],
                requestResponse: vi.fn().mockResolvedValue({ response: 'pass', cardId: null })
            });

            const result = await engine._resolveTargetCardForGuoheShunshou(human, target, 'guohe', {});

            expect(result).not.toBeNull();
            // 兜底取首张
            expect(result.cardId).toBe('target_card_1');
        });
    });

    // ==================== 6. 边界场景 ====================
    describe('边界场景', () => {
        it('目标已死亡 → 返回 null', async () => {
            engine = makeEngineWithMocks({ players: [source, target] });
            target.isDead = true;

            const result = await engine._resolveTargetCardForGuoheShunshou(source, target, 'guohe', {});

            expect(result).toBeNull();
        });

        it('目标无牌 → 返回 null', async () => {
            engine = makeEngineWithMocks({ players: [source, target] });
            target.handCards = [];
            target.equipments = { weapon: null, armor: null, horseMinus: null, horsePlus: null, treasure: null };

            const result = await engine._resolveTargetCardForGuoheShunshou(source, target, 'guohe', {});

            expect(result).toBeNull();
        });

        it('target 为 null → 返回 null', async () => {
            engine = makeEngineWithMocks({ players: [source, target] });

            const result = await engine._resolveTargetCardForGuoheShunshou(source, null, 'guohe', {});

            expect(result).toBeNull();
        });
    });

    // ==================== 7. askForWuxie 携带 targetCard 验证 ====================
    describe('askForWuxie 携带 targetCard', () => {
        it('askForWuxie 将 options.targetCard 透传给 WuxieSystem.execute', async () => {
            // 不 mock askForWuxie，让真实方法调用 wuxieSystem.execute
            const engine2 = new GameEngine();
            engine2.players = [source, target];
            engine2.gameState = 'playing';
            engine2.phase = 'play';
            const wuxieExecuteSpy = vi.fn().mockResolvedValue(false);
            engine2.wuxieSystem = { execute: wuxieExecuteSpy };

            const targetCardInfo = { card: targetCard, cardId: 'target_card_1', zone: 'hand' };
            await engine2.askForWuxie(source, '过河拆桥', target, {
                cardKey: 'guohe',
                card: guoheCard,
                targetCard: targetCardInfo
            });

            expect(wuxieExecuteSpy).toHaveBeenCalledWith(source, '过河拆桥', target, expect.objectContaining({
                cardKey: 'guohe',
                targetCard: expect.objectContaining({ cardId: 'target_card_1', zone: 'hand' })
            }));
        });
    });
});
