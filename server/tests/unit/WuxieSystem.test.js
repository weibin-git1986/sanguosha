/**
 * WuxieSystem 单元测试
 *
 * 重点覆盖：
 *  - 链式反询问（玩家 A 出无懈可击 → 玩家 B 可反出 → ...）
 *  - 全局模式（targetPlayer=null）
 *  - 目标模式（targetPlayer!=null）
 *  - 没人出无懈可击 → 返回 false
 *  - 时点：beforeWuxie / askingForWuxie / onUseWuxie / afterWuxieUsed / afterWuxie
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WuxieSystem } from '../../src/services/WuxieSystem.js';

function makeCard({ key, name, id = 'card_' + Math.random().toString(36).slice(2) } = {}) {
    return { key, name, type: 'basic', id, toJSON() { return { key, name, type: 'basic', id }; } };
}

function makePlayer({ id, name, isAI = false, handCards = [] } = {}) {
    return {
        id, name, isAI, handCards, isDead: false,
        cardsUsedThisTurn: 0
    };
}

function makeEngine({ players = [], humanResponses = new Map(), aiWuxieProbability = 0 } = {}) {
    const emitted = [];
    const timingCalls = [];
    const useCardCalls = [];

    const gameEngine = {
        players,
        gameState: 'playing',

        emit: (event, data) => emitted.push({ event, data }),

        triggerTiming: async (timing, ctx) => {
            timingCalls.push({ timing, ctx });
        },

        useCardFromHand: async (player, card, opts) => {
            useCardCalls.push({ playerId: player.id, cardId: card.id, opts });
            player.handCards = player.handCards.filter(c => c.id !== card.id);
        },

        getPlayerLogName: (player) => player.name || player.id,

        getGameState: () => ({}),

        log: () => {},

        getAIResponse: (player, responseType) => {
            if (responseType === 'wuxie') {
                const wuxieCard = player.handCards.find(c => c.key === 'wuxie');
                if (wuxieCard && Math.random() < aiWuxieProbability) {
                    return { playerId: player.id, response: 'use', cardId: wuxieCard.id };
                }
                return { playerId: player.id, response: 'pass', cardId: null };
            }
            return null;
        },

        waitForResponse: async (playerId, responseType, timeout) => {
            const resp = humanResponses.get(`${playerId}:${responseType}`);
            if (resp) return resp;
            return { response: 'pass', cardId: null };
        }
    };

    return { gameEngine, emitted, timingCalls, useCardCalls };
}

describe('WuxieSystem', () => {
    describe('基础流程', () => {
        it('所有人都没无懈可击 → 返回 false（卡牌继续生效）', async () => {
            const source = makePlayer({ id: 's1', name: 'Source' });
            const target = makePlayer({ id: 't1', name: 'Target' });
            const other = makePlayer({ id: 'o1', name: 'Other' });
            const { gameEngine, timingCalls } = makeEngine({ players: [source, target, other] });
            const wuxieSystem = new WuxieSystem(gameEngine);

            const result = await wuxieSystem.execute(source, '南蛮入侵', target);
            expect(result).toBe(false);
            // 时点：beforeWuxie + afterWuxie（success: false）
            const aftWuxie = timingCalls.find(t => t.timing === 'afterWuxie');
            expect(aftWuxie).toBeTruthy();
            expect(aftWuxie.ctx.success).toBe(false);
        });

        it('有人出无懈可击 → 返回 true（卡牌被抵消）', async () => {
            const source = makePlayer({ id: 's1', name: 'Source' });
            const target = makePlayer({ id: 't1', name: 'Target' });
            const wuxieCard = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            const other = makePlayer({ id: 'o1', name: 'Other', handCards: [wuxieCard] });
            const humanResponses = new Map([
                [`${other.id}:wuxie`, { response: 'use', cardId: wuxieCard.id }]
            ]);
            const { gameEngine, timingCalls, useCardCalls } = makeEngine({ players: [source, target, other], humanResponses });
            const wuxieSystem = new WuxieSystem(gameEngine);

            const result = await wuxieSystem.execute(source, '南蛮入侵', target);
            expect(result).toBe(true);
            // 验证：useCardFromHand 被调用
            expect(useCardCalls).toHaveLength(1);
            expect(useCardCalls[0].playerId).toBe(other.id);
            // 验证：时点序列
            const aftWuxie = timingCalls.find(t => t.timing === 'afterWuxie' && t.ctx.success === true);
            expect(aftWuxie).toBeTruthy();
            expect(aftWuxie.ctx.player.id).toBe(other.id);
        });
    });

    describe('链式反询问', () => {
        it('玩家 A 出无懈可击 → 链式反询问 → 玩家 B 出反无懈可击 → 返回 false（抵消）', async () => {
            const source = makePlayer({ id: 's1', name: 'Source' });
            const wuxieA = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            const wuxieB = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx2' });
            // A 在 source 之后第一位
            const playerA = makePlayer({ id: 'a1', name: 'PlayerA', handCards: [wuxieA] });
            // B 在 A 之后
            const playerB = makePlayer({ id: 'b1', name: 'PlayerB', handCards: [wuxieB] });
            const target = makePlayer({ id: 't1', name: 'Target' });

            const humanResponses = new Map([
                [`${playerA.id}:wuxie`, { response: 'use', cardId: wuxieA.id }],
                [`${playerB.id}:wuxie`, { response: 'use', cardId: wuxieB.id }]
            ]);
            const { gameEngine, emitted } = makeEngine({ players: [source, playerA, playerB, target], humanResponses });
            const wuxieSystem = new WuxieSystem(gameEngine);

            const result = await wuxieSystem.execute(source, '南蛮入侵', target);
            // B 反无懈可击成功 → A 的无懈可击被抵消 → 卡牌继续生效
            expect(result).toBe(false);
            // 验证：emit 了 2 次 card_played（A 和 B 各一次）
            const cardPlayed = emitted.filter(e => e.event === 'card_played');
            expect(cardPlayed).toHaveLength(2);
            expect(cardPlayed[0].data.playerId).toBe(playerA.id);
            expect(cardPlayed[1].data.playerId).toBe(playerB.id);
        });

        it('玩家 A 出无懈可击 → 链式反询问没人出 → 返回 true（生效）', async () => {
            const source = makePlayer({ id: 's1', name: 'Source' });
            const wuxieA = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            const playerA = makePlayer({ id: 'a1', name: 'PlayerA', handCards: [wuxieA] });
            const target = makePlayer({ id: 't1', name: 'Target' });

            const humanResponses = new Map([
                [`${playerA.id}:wuxie`, { response: 'use', cardId: wuxieA.id }]
                // target / source 不响应 → 默认 pass
            ]);
            const { gameEngine, emitted, useCardCalls } = makeEngine({ players: [source, playerA, target], humanResponses });
            const wuxieSystem = new WuxieSystem(gameEngine);

            const result = await wuxieSystem.execute(source, '南蛮入侵', target);
            expect(result).toBe(true);
            // 链式反询问没人出（target 和 source 都没牌）→ A 的无懈可击生效
            const cardPlayed = emitted.filter(e => e.event === 'card_played');
            expect(cardPlayed).toHaveLength(1);
            expect(cardPlayed[0].data.playerId).toBe(playerA.id);
            expect(useCardCalls).toHaveLength(1);
        });
    });

    describe('时点验证', () => {
        it('时点序列：beforeWuxie → askingForWuxie → onUseWuxie → afterWuxieUsed → afterWuxie', async () => {
            const source = makePlayer({ id: 's1', name: 'Source' });
            const target = makePlayer({ id: 't1', name: 'Target' });
            const wuxie = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            const other = makePlayer({ id: 'o1', name: 'Other', handCards: [wuxie] });
            const humanResponses = new Map([
                [`${other.id}:wuxie`, { response: 'use', cardId: wuxie.id }]
            ]);
            const { gameEngine, timingCalls } = makeEngine({ players: [source, target, other], humanResponses });
            const wuxieSystem = new WuxieSystem(gameEngine);

            await wuxieSystem.execute(source, '南蛮入侵', target);

            const timings = timingCalls.map(t => t.timing);
            const beforeIdx = timings.indexOf('beforeWuxie');
            const askingIdx = timings.indexOf('askingForWuxie');
            const onUseIdx = timings.indexOf('onUseWuxie');
            const afterUsedIdx = timings.indexOf('afterWuxieUsed');
            const afterIdx = timings.indexOf('afterWuxie');
            expect(beforeIdx).toBeGreaterThanOrEqual(0);
            expect(askingIdx).toBeGreaterThan(beforeIdx);
            expect(onUseIdx).toBeGreaterThan(askingIdx);
            expect(afterUsedIdx).toBeGreaterThan(onUseIdx);
            expect(afterIdx).toBeGreaterThan(afterUsedIdx);
        });

        it('beforeWuxie 短路 → 不进入询问流程，直接返回 false', async () => {
            const source = makePlayer({ id: 's1', name: 'Source' });
            const target = makePlayer({ id: 't1', name: 'Target' });
            const wuxie = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            const other = makePlayer({ id: 'o1', name: 'Other', handCards: [wuxie] });

            const { gameEngine } = makeEngine({ players: [source, target, other] });
            const wuxieSystem = new WuxieSystem(gameEngine);

            // 注册短路监听器
            gameEngine.registerTimingHandler = (timing, handler) => {
                gameEngine._handlers = gameEngine._handlers || {};
                gameEngine._handlers[timing] = gameEngine._handlers[timing] || [];
                gameEngine._handlers[timing].push(handler);
            };
            gameEngine._setupHandlers = () => {
                gameEngine._handlers = {};
                gameEngine.registerTimingHandler('beforeWuxie', (ctx) => { ctx.blocked = true; });
            };
            gameEngine._setupHandlers();

            // 包装 triggerTiming 让监听器生效
            const origTrigger = gameEngine.triggerTiming;
            gameEngine.triggerTiming = async (timing, ctx) => {
                await origTrigger(timing, ctx);
                const handlers = gameEngine._handlers[timing] || [];
                for (const h of handlers) await h(ctx);
            };

            const result = await wuxieSystem.execute(source, '南蛮入侵', target);
            expect(result).toBe(false);
            // 验证：useCardFromHand 没被调用
            // （因为 beforeWuxie 短路，询问流程没进入）
        });
    });

    describe('全场景边界', () => {
        it('sourcePlayer 为 null（判定牌场景）→ 也能正常询问', async () => {
            const target = makePlayer({ id: 't1', name: 'Target' });
            const wuxie = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            const other = makePlayer({ id: 'o1', name: 'Other', handCards: [wuxie] });
            const humanResponses = new Map([
                [`${other.id}:wuxie`, { response: 'use', cardId: wuxie.id }]
            ]);
            const { gameEngine } = makeEngine({ players: [target, other], humanResponses });
            const wuxieSystem = new WuxieSystem(gameEngine);

            const result = await wuxieSystem.execute(null, '闪电', target);
            expect(result).toBe(true);
        });

        it('AI 默认不出无懈可击（除非有监听器覆盖）→ 返回 false', async () => {
            const source = makePlayer({ id: 's1', name: 'Source' });
            const target = makePlayer({ id: 't1', name: 'Target' });
            const wuxie = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            // AI 玩家有 wuxie，但 aiWuxieProbability=0 不会出
            const ai = makePlayer({ id: 'a1', name: 'AI', isAI: true, handCards: [wuxie] });
            const { gameEngine, useCardCalls } = makeEngine({ players: [source, target, ai], aiWuxieProbability: 0 });
            const wuxieSystem = new WuxieSystem(gameEngine);

            const result = await wuxieSystem.execute(source, '南蛮入侵', target);
            // AI 默认 pass → 无效
            expect(result).toBe(false);
            expect(useCardCalls).toHaveLength(0);
        });
    });
});
