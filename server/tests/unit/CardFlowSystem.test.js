/**
 * CardFlowSystem 单元测试
 *
 * 重点覆盖：
 *  - executeDraw 基础摸牌流程（6 步时点：drawBefore → modifyDrawCount → modifyDrawSource → drawOn → drawAfter → handCardsChanged）
 *  - executeDraw 跳过摸牌（drawBefore 中 ctx.skip = true）
 *  - 修正摸牌数量（modifyDrawCount 时点）
 *  - 修正摸牌源（modifyDrawSource 时点：top/bottom/discard/otherHand）
 *  - executeDiscard 基础弃牌流程（3 步时点：discardBefore → discardAfter → handCardsChanged）
 *  - executeDiscard 推送弃牌堆 + afterCardDiscarded 时点
 *  - handCardsChanged 时点（摸牌 + 弃牌后都触发）
 *  - 不含阶段绑定技能（突袭/英姿/裸衣已迁移到 DrawPhaseSystem）
 *  - 不再返回 luoyiUsed 字段（裸衣标记由 DrawPhaseSystem 自己负责）
 *  - 边界：死亡玩家、gameState=ended、空牌堆、空手牌
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CardFlowSystem } from '../../src/services/CardFlowSystem.js';

function makeCard({ key = 'sha', name = '杀', id = 'card_' + Math.random().toString(36).slice(2) } = {}) {
    return { key, name, type: 'basic', id, toJSON() { return { key, name, type: 'basic', id }; } };
}

function makePlayer({
    id, name, isAI = false, role = '', faction = '', hp = 4, maxHp = 4,
    handCards = [], equipments = {}, skills = [], isDead = false
} = {}) {
    return {
        id, name, isAI, role, faction, hp, maxHp, handCards, equipments, skills,
        isDead,
        hasSkill(s) { return this.skills.includes(s); },
        drawCards(count, deck) {
            const drawn = [];
            for (let i = 0; i < count; i++) {
                const card = deck.draw();
                if (card) {
                    this.handCards.push(card);
                    drawn.push(card);
                }
            }
            return drawn;
        }
    };
}

function makeDeck({ drawSize = 100, discardSize = 0 } = {}) {
    const cards = [];
    for (let i = 0; i < drawSize; i++) {
        cards.push(makeCard({ key: 'deck_' + i, name: '牌堆' + i, id: 'deck_' + i }));
    }
    const discardPile = [];
    for (let i = 0; i < discardSize; i++) {
        discardPile.push(makeCard({ key: 'dis_' + i, name: '弃' + i, id: 'dis_' + i }));
    }
    return {
        cards,
        discardPile,
        draw() {
            if (this.cards.length === 0) {
                this.reshuffleDiscard();
            }
            return this.cards.pop();
        },
        discard(card) { this.discardPile.push(card); },
        reshuffleDiscard() {
            if (this.discardPile.length === 0) return;
            this.cards.push(...this.discardPile);
            this.discardPile = [];
        }
    };
}

function makeEngine({
    players = [], deck = null, humanResponses = new Map()
} = {}) {
    const emitted = [];
    const timingCalls = [];
    const logCalls = [];
    const discardCalls = [];
    const handlers = {};

    if (!deck) {
        deck = makeDeck();
    }

    const gameEngine = {
        players,
        deck,
        gameState: 'playing',
        TIMEOUT_CONFIG: {
            RESPONSE_TIMEOUTS: { DEFAULT: 30000, MEDIUM: 15000 },
            COUNTDOWN_TIMES: { DEFAULT: 15000 }
        },

        emit: (event, data) => emitted.push({ event, data }),

        triggerTiming: async (timing, ctx) => {
            timingCalls.push({ timing, ctx: { ...ctx } });
            const list = handlers[timing] || [];
            for (const h of list) {
                await h(ctx);
            }
        },

        registerTimingHandler(timing, handler) {
            if (!handlers[timing]) handlers[timing] = [];
            handlers[timing].push(handler);
        },

        log: (msg, type, data) => logCalls.push({ msg, type, data }),

        getPlayerLogName: (player) => player.name || player.id,
        getGameState: () => ({}),

        Utils: {
            formatStateChange: () => ''
        },

        // GameEngine.discardCards 的 stub
        discardCards: async (cards, player, reason) => {
            discardCalls.push({ cardCount: cards.length, playerId: player.id, reason });
            for (const card of cards) {
                deck.discard(card);
            }
            await gameEngine.triggerTiming('afterCardDiscarded', { cards, player, reason: reason || 'discard' });
        },

        // 第 5 批卡牌转移系统：gainCardsToHandAsync 统一入口 stub
        gainCardsToHandAsync: async (targetPlayer, cards, options = {}) => {
            const handBefore = targetPlayer.handCards.length;
            targetPlayer.handCards.push(...cards);
            const handAfter = targetPlayer.handCards.length;
            if (!options.skipHandCardsChanged) {
                await gameEngine.triggerTiming('handCardsChanged', {
                    player: targetPlayer,
                    changeType: 'gain',
                    addedCards: cards,
                    removedCards: [],
                    delta: cards.length,
                    reason: options.reason || 'gain',
                    source: options.source,
                    handBefore,
                    handAfter,
                    timestamp: Date.now()
                });
            }
        },

        // 第 5 批卡牌转移系统：loseCardsFromHandAsync 统一入口 stub
        //   模拟 GameEngine.loseCardsFromHandAsync 的行为：
        //   - destination='discard' 时：推到弃牌堆 + 触发 afterCardDiscarded + 记录 discardCalls
        //   - destination='hand' 时：转移到目标玩家
        loseCardsFromHandAsync: async (targetPlayer, cards, options = {}) => {
            const handBefore = targetPlayer.handCards.length;
            const cardIds = new Set(cards.map(c => c.id));
            targetPlayer.handCards = targetPlayer.handCards.filter(c => !cardIds.has(c.id));
            const handAfter = targetPlayer.handCards.length;
            if (options.destination === 'discard') {
                discardCalls.push({ cardCount: cards.length, playerId: targetPlayer.id, reason: options.reason });
                for (const card of cards) {
                    deck.discard(card);
                }
                await gameEngine.triggerTiming('afterCardDiscarded', { cards, player: targetPlayer, reason: options.reason || 'discard' });
            }
            if (!options.skipHandCardsChanged) {
                await gameEngine.triggerTiming('handCardsChanged', {
                    player: targetPlayer,
                    changeType: 'lose',
                    addedCards: [],
                    removedCards: cards,
                    delta: -cards.length,
                    reason: options.reason || 'lose',
                    destination: options.destination,
                    handBefore,
                    handAfter,
                    timestamp: Date.now()
                });
            }
            return cards;
        },

        waitForResponse: async (playerId, responseType) => {
            const key = `${playerId}:${responseType}`;
            const resp = humanResponses.get(key);
            if (resp) return resp;
            return { response: 'pass', cardId: null };
        }
    };

    return { gameEngine, emitted, timingCalls, logCalls, discardCalls, handlers };
}

/**
 * 挂载 CardFlowSystem 到 mock engine 并注册 8 个时点监听器
 */
function mountCardFlowSystem(gameEngine) {
    const cardFlowSystem = new CardFlowSystem(gameEngine);
    gameEngine.cardFlowSystem = cardFlowSystem;
    gameEngine.registerTimingHandler('drawBefore', (ctx) => cardFlowSystem.handleTimingDrawBefore(ctx));
    gameEngine.registerTimingHandler('modifyDrawCount', (ctx) => cardFlowSystem.handleTimingModifyDrawCount(ctx));
    gameEngine.registerTimingHandler('modifyDrawSource', (ctx) => cardFlowSystem.handleTimingModifyDrawSource(ctx));
    gameEngine.registerTimingHandler('drawOn', (ctx) => cardFlowSystem.handleTimingDrawOn(ctx));
    gameEngine.registerTimingHandler('drawAfter', (ctx) => cardFlowSystem.handleTimingDrawAfter(ctx));
    gameEngine.registerTimingHandler('handCardsChanged', (ctx) => cardFlowSystem.handleTimingHandCardsChanged(ctx));
    gameEngine.registerTimingHandler('discardBefore', (ctx) => cardFlowSystem.handleTimingDiscardBefore(ctx));
    gameEngine.registerTimingHandler('discardAfter', (ctx) => cardFlowSystem.handleTimingDiscardAfter(ctx));
    return cardFlowSystem;
}

describe('CardFlowSystem', () => {
    describe('executeDraw - 基础流程', () => {
        it('默认从牌堆顶摸 2 张牌（6 步时点全触发）', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2, { phase: 'draw' });

            expect(result.drawn).toBe(2);
            expect(result.cards).toHaveLength(2);
            expect(result.source).toBe('top');
            expect(result.skipped).toBe(false);
            expect(player.handCards).toHaveLength(2);
            // 验证 6 步时点按顺序触发
            const timings = timingCalls.map(t => t.timing);
            expect(timings).toContain('drawBefore');
            expect(timings).toContain('modifyDrawCount');
            expect(timings).toContain('modifyDrawSource');
            expect(timings).toContain('drawOn');
            expect(timings).toContain('drawAfter');
            expect(timings).toContain('handCardsChanged');
        });

        it('摸 0 张 → 立即返回', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 0);
            expect(result.drawn).toBe(0);
            expect(result.cards).toHaveLength(0);
        });

        it('死亡玩家 → 跳过摸牌（除非 skipCheck=true）', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1', isDead: true });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2);
            expect(result.drawn).toBe(0);
            expect(result.skipped).toBe(true);
            expect(result.reason).toBe('player_dead');
            // 时点没有触发
            expect(timingsOf(timingCalls, 'drawBefore')).toHaveLength(0);
        });

        it('gameState=ended → 跳过摸牌', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);
            gameEngine.gameState = 'ended';

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2);
            expect(result.drawn).toBe(0);
            expect(result.skipped).toBe(true);
            expect(result.reason).toBe('game_ended');
        });

        it('时点顺序：drawBefore → modifyDrawCount → modifyDrawSource → drawOn → drawAfter → handCardsChanged', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            await gameEngine.cardFlowSystem.executeDraw(player, 1);

            const order = ['drawBefore', 'modifyDrawCount', 'modifyDrawSource', 'drawOn', 'drawAfter', 'handCardsChanged'];
            const indices = order.map(name => timingCalls.findIndex(t => t.timing === name));
            // 每个时点都被找到
            indices.forEach(i => expect(i).toBeGreaterThanOrEqual(0));
            // 顺序递增
            for (let i = 1; i < indices.length; i++) {
                expect(indices[i]).toBeGreaterThan(indices[i - 1]);
            }
        });
    });

    describe('executeDraw - 修正摸牌数量', () => {
        it('modifyDrawCount 监听器：+1 → drawCount 增加', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            // 额外的 modifyDrawCount 监听器：+1
            gameEngine.registerTimingHandler('modifyDrawCount', (ctx) => {
                ctx.drawCount += 1;
            });

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2);
            expect(result.drawn).toBe(3);
        });

        it('modifyDrawCount 监听器：-1（到 0）→ 摸 0 张', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            gameEngine.registerTimingHandler('modifyDrawCount', (ctx) => {
                ctx.drawCount -= 5;
            });

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2);
            expect(result.drawn).toBe(0);
        });
    });

    describe('executeDraw - 修正摸牌源（通用时点）', () => {
        it('默认 source = top', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 1);
            expect(result.source).toBe('top');
        });

        it('source = bottom → 从牌堆底摸', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const deck = makeDeck();
            const bottomCard = makeCard({ key: 'bottom1', name: '底牌', id: 'b1' });
            deck.cards.unshift(bottomCard); // 放到最底部（数组最前）
            const { gameEngine } = makeEngine({ players: [player], deck });
            mountCardFlowSystem(gameEngine);

            gameEngine.registerTimingHandler('modifyDrawSource', (ctx) => {
                ctx.source = 'bottom';
            });

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 1);
            expect(result.source).toBe('bottom');
            expect(result.cards[0].id).toBe('b1');
        });

        it('source = discard → 从弃牌堆摸', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const disCard1 = makeCard({ key: 'd1', name: '弃1', id: 'd1' });
            const disCard2 = makeCard({ key: 'd2', name: '弃2', id: 'd2' });
            const deck = makeDeck();
            deck.discardPile.push(disCard1, disCard2);
            const { gameEngine } = makeEngine({ players: [player], deck });
            mountCardFlowSystem(gameEngine);

            gameEngine.registerTimingHandler('modifyDrawSource', (ctx) => {
                ctx.source = 'discard';
            });

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2);
            expect(result.source).toBe('discard');
            expect(result.cards).toHaveLength(2);
            expect(deck.discardPile).toHaveLength(0);
        });

        it('source = otherHand → 从其他玩家手牌摸（需要 _drawSourceOther）', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const other = makePlayer({ id: 'p2', name: 'P2', handCards: [makeCard({ id: 'oh1' }), makeCard({ id: 'oh2' })] });
            const { gameEngine } = makeEngine({ players: [player, other] });
            mountCardFlowSystem(gameEngine);
            gameEngine._drawSourceOther = other;

            gameEngine.registerTimingHandler('modifyDrawSource', (ctx) => {
                ctx.source = 'otherHand';
            });

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2);
            expect(result.source).toBe('otherHand');
            expect(result.cards).toHaveLength(2);
            expect(other.handCards).toHaveLength(0);
        });
    });

    describe('executeDraw - 摸牌前跳过', () => {
        it('drawBefore 监听器设置 ctx.skip=true → 跳过摸牌', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            gameEngine.registerTimingHandler('drawBefore', (ctx) => {
                ctx.skip = true;
                ctx.skipReason = 'test_skip';
            });

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2);
            expect(result.drawn).toBe(0);
            expect(result.skipped).toBe(true);
            // drawOn/handCardsChanged 不触发
            expect(timingsOf(timingCalls, 'drawOn')).toHaveLength(0);
            expect(timingsOf(timingCalls, 'handCardsChanged')).toHaveLength(0);
        });
    });

    describe('executeDraw - handCardsChanged 时点', () => {
        it('摸 2 张 → handCardsChanged 触发，changeType=draw', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            await gameEngine.cardFlowSystem.executeDraw(player, 2);

            const hccCalls = timingsOf(timingCalls, 'handCardsChanged');
            expect(hccCalls).toHaveLength(1);
            expect(hccCalls[0].ctx.player).toBe(player);
            expect(hccCalls[0].ctx.changeType).toBe('draw');
            expect(hccCalls[0].ctx.addedCards).toHaveLength(2);
            expect(hccCalls[0].ctx.removedCards).toHaveLength(0);
            expect(hccCalls[0].ctx.delta).toBe(2);
        });

        it('摸 0 张 → handCardsChanged 不触发', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            await gameEngine.cardFlowSystem.executeDraw(player, 0);

            expect(timingsOf(timingCalls, 'handCardsChanged')).toHaveLength(0);
        });
    });

    describe('executeDraw - 不含阶段绑定技能（已迁移到 DrawPhaseSystem）', () => {
        it('玩家有英姿技能 → 不会在 CardFlowSystem 中触发英姿', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1', skills: ['英姿'] });
            const { gameEngine, emitted } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2);
            // 英姿已迁移到 DrawPhaseSystem.beforeDrawPhase，CardFlowSystem 中不应触发
            expect(result.drawn).toBe(2);
            expect(emitted.some(e => e.data && e.data.skillId === 'yingzi')).toBe(false);
        });

        it('玩家有裸衣技能 → 不会在 CardFlowSystem 中触发裸衣', async () => {
            const sha = makeCard({ key: 'sha', name: '杀' });
            const player = makePlayer({ id: 'p1', name: 'P1', skills: ['裸衣'], handCards: [sha] });
            const { gameEngine, emitted } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2);
            expect(result.drawn).toBe(2);
            expect(emitted.some(e => e.data && e.data.skillId === 'luoyi')).toBe(false);
            // result 不再有 luoyiUsed 字段
            expect(result.luoyiUsed).toBeUndefined();
        });

        it('玩家有突袭技能 → 不会在 CardFlowSystem 中触发突袭', async () => {
            const target1Hand = [makeCard({ id: 't1c1' })];
            const player = makePlayer({ id: 'p1', name: 'P1', isAI: true, skills: ['突袭'] });
            const t1 = makePlayer({ id: 't1', name: 'T1', isAI: true, handCards: target1Hand });
            const { gameEngine, emitted } = makeEngine({ players: [player, t1] });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2);
            // 突袭已迁移，CardFlowSystem 不应触发
            expect(result.drawn).toBe(2);
            expect(result.skipped).toBe(false);
            expect(emitted.some(e => e.event === 'skill_activated' && e.data.skillId === 'tuxi')).toBe(false);
        });
    });

    describe('executeDiscard - 基础流程', () => {
        it('弃 2 张手牌 → 推送弃牌堆 + 触发 afterCardDiscarded + handCardsChanged', async () => {
            const card1 = makeCard({ id: 'c1', name: 'C1' });
            const card2 = makeCard({ id: 'c2', name: 'C2' });
            const player = makePlayer({ id: 'p1', name: 'P1', handCards: [card1, card2] });
            const { gameEngine, timingCalls, discardCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDiscard(player, [card1, card2], { reason: 'phase' });

            expect(result.discarded).toBe(2);
            expect(player.handCards).toHaveLength(0);
            // discardCards 被调用
            expect(discardCalls).toHaveLength(1);
            expect(discardCalls[0].reason).toBe('phase');
            // afterCardDiscarded 时点触发
            expect(timingsOf(timingCalls, 'afterCardDiscarded')).toHaveLength(1);
            // handCardsChanged 时点触发
            const hccCalls = timingsOf(timingCalls, 'handCardsChanged');
            expect(hccCalls).toHaveLength(1);
            expect(hccCalls[0].ctx.changeType).toBe('discard');
            expect(hccCalls[0].ctx.removedCards).toHaveLength(2);
            expect(hccCalls[0].ctx.delta).toBe(-2);
        });

        it('弃 0 张牌 → 立即返回，handCardsChanged 不触发', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine, timingCalls, discardCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDiscard(player, [], { reason: 'phase' });
            expect(result.discarded).toBe(0);
            expect(discardCalls).toHaveLength(0);
            expect(timingsOf(timingCalls, 'handCardsChanged')).toHaveLength(0);
        });

        it('时点：discardBefore → afterCardDiscarded → afterHandCardLost → discardAfter → handCardsChanged', async () => {
            const card1 = makeCard({ id: 'c1', name: 'C1' });
            const player = makePlayer({ id: 'p1', name: 'P1', handCards: [card1] });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            await gameEngine.cardFlowSystem.executeDiscard(player, [card1], { reason: 'phase' });

            const timings = timingCalls.map(t => t.timing);
            const discardBeforeIdx = timings.indexOf('discardBefore');
            const afterCardDiscardedIdx = timings.indexOf('afterCardDiscarded');
            const afterHandCardLostIdx = timings.indexOf('afterHandCardLost');
            const discardAfterIdx = timings.indexOf('discardAfter');
            const handCardsChangedIdx = timings.indexOf('handCardsChanged');
            expect(discardBeforeIdx).toBeGreaterThanOrEqual(0);
            expect(afterCardDiscardedIdx).toBeGreaterThan(discardBeforeIdx);
            expect(afterHandCardLostIdx).toBeGreaterThan(afterCardDiscardedIdx);
            expect(discardAfterIdx).toBeGreaterThan(afterHandCardLostIdx);
            expect(handCardsChangedIdx).toBeGreaterThan(discardAfterIdx);
        });

        it('手牌部分弃牌（不丢光） → 不触发 afterHandCardLost + handCardsChanged 仍触发', async () => {
            const card1 = makeCard({ id: 'c1', name: 'C1' });
            const card2 = makeCard({ id: 'c2', name: 'C2' });
            const card3 = makeCard({ id: 'c3', name: 'C3' });
            const player = makePlayer({ id: 'p1', name: 'P1', handCards: [card1, card2, card3] });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            await gameEngine.cardFlowSystem.executeDiscard(player, [card1], { reason: 'phase' });

            expect(timingsOf(timingCalls, 'afterHandCardLost')).toHaveLength(0);
            // handCardsChanged 仍然触发（因为弃了 1 张）
            expect(timingsOf(timingCalls, 'handCardsChanged')).toHaveLength(1);
        });

        it('弃装备区的牌 → 从装备区移除 + 推送弃牌堆 + handCardsChanged', async () => {
            const card1 = makeCard({ id: 'wp1', name: '武器' });
            const player = makePlayer({ id: 'p1', name: 'P1', equipments: { weapon: card1 } });
            const { gameEngine, discardCalls, timingCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDiscard(player, [card1], { reason: 'damage' });
            expect(result.discarded).toBe(1);
            expect(player.equipments.weapon).toBeNull();
            expect(discardCalls[0].reason).toBe('damage');
            // handCardsChanged 触发（changeType=discard，removedCards 包含该牌）
            const hcc = timingsOf(timingCalls, 'handCardsChanged')[0];
            expect(hcc.ctx.removedCards[0].id).toBe('wp1');
        });

        it('弃的牌不在手牌/装备区 → 不会出现在 discarded', async () => {
            const card1 = makeCard({ id: 'c1', name: 'C1' });
            const unknown = makeCard({ id: 'unk', name: 'Unknown' });
            const player = makePlayer({ id: 'p1', name: 'P1', handCards: [card1] });
            const { gameEngine } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDiscard(player, [card1, unknown], { reason: 'phase' });
            expect(result.discarded).toBe(1);
        });

        it('skipTiming=true → 不触发 discardBefore/After，但 handCardsChanged 仍触发（来自摸/弃流程内部）', async () => {
            const card1 = makeCard({ id: 'c1', name: 'C1' });
            const player = makePlayer({ id: 'p1', name: 'P1', handCards: [card1] });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            await gameEngine.cardFlowSystem.executeDiscard(player, [card1], { reason: 'phase', skipTiming: true });
            expect(timingsOf(timingCalls, 'discardBefore')).toHaveLength(0);
            expect(timingsOf(timingCalls, 'discardAfter')).toHaveLength(0);
            // afterCardDiscarded 仍然触发（在 discardCards 内部）
            expect(timingsOf(timingCalls, 'afterCardDiscarded')).toHaveLength(1);
            // handCardsChanged 也仍然触发（因为有牌弃出）
            expect(timingsOf(timingCalls, 'handCardsChanged')).toHaveLength(1);
        });
    });

    describe('executeDiscard - 死亡/已结束', () => {
        it('死亡玩家 → 跳过弃牌', async () => {
            const card1 = makeCard({ id: 'c1', name: 'C1' });
            const player = makePlayer({ id: 'p1', name: 'P1', isDead: true, handCards: [card1] });
            const { gameEngine } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDiscard(player, [card1]);
            expect(result.discarded).toBe(0);
        });

        it('gameState=ended → 跳过弃牌', async () => {
            const card1 = makeCard({ id: 'c1', name: 'C1' });
            const player = makePlayer({ id: 'p1', name: 'P1', handCards: [card1] });
            const { gameEngine } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);
            gameEngine.gameState = 'ended';

            const result = await gameEngine.cardFlowSystem.executeDiscard(player, [card1]);
            expect(result.discarded).toBe(0);
        });
    });

    describe('executeDiscard - GameEngine 集成', () => {
        it('executeDiscardPhase 调 executeDiscard → 从手牌移到弃牌堆', async () => {
            const card1 = makeCard({ id: 'c1', name: 'C1' });
            const card2 = makeCard({ id: 'c2', name: 'C2' });
            const card3 = makeCard({ id: 'c3', name: 'C3' });
            const player = makePlayer({ id: 'p1', name: 'P1', handCards: [card1, card2, card3] });
            const deck = makeDeck();
            const { gameEngine } = makeEngine({ players: [player], deck });
            mountCardFlowSystem(gameEngine);

            await gameEngine.cardFlowSystem.executeDiscard(player, [card1, card2], { reason: 'phase' });
            expect(player.handCards).toHaveLength(1);
            expect(player.handCards[0].id).toBe('c3');
            // 弃牌堆收到 2 张
            expect(gameEngine.deck.discardPile).toHaveLength(2);
        });
    });

    describe('边界场景', () => {
        it('空牌堆摸牌（无弃牌堆）→ 不报错', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const deck = makeDeck({ drawSize: 0, discardSize: 0 });
            const { gameEngine } = makeEngine({ players: [player], deck });
            mountCardFlowSystem(gameEngine);

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2);
            expect(result.drawn).toBe(0);
        });

        it('摸负数 → ctx.drawCount 转 0', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine } = makeEngine({ players: [player] });
            mountCardFlowSystem(gameEngine);

            gameEngine.registerTimingHandler('modifyDrawCount', (ctx) => {
                ctx.drawCount = -5;
            });

            const result = await gameEngine.cardFlowSystem.executeDraw(player, 2);
            expect(result.drawn).toBe(0);
        });
    });
});

// 辅助函数：从 timingCalls 中筛出指定 timing
function timingsOf(timingCalls, name) {
    return timingCalls.filter(t => t.timing === name);
}
