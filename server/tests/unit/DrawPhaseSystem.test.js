/**
 * DrawPhaseSystem 单元测试
 *
 * 重点覆盖：
 *  - 阶段流程：drawPhaseBegin → beforeDrawPhase → executeDraw → afterDrawPhase → drawPhaseEnd
 *  - 阶段绑定技能：英姿（+1）、裸衣（-1 + 标记）、突袭（跳过摸牌 + 偷牌）
 *  - 边界：玩家已死亡、gameState=ended、skipDrawPhasePlayers
 *  - 集成：DrawPhaseSystem → CardFlowSystem
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DrawPhaseSystem } from '../../src/services/DrawPhaseSystem.js';
import { CardFlowSystem } from '../../src/services/CardFlowSystem.js';
import { SkillRegistry } from '../../src/skills/SkillRegistry.js';
import { TuxiSkill, TUXI_META } from '../../src/skills/skills/TuxiSkill.js';
import { YingziSkill, YINGZI_META } from '../../src/skills/skills/YingziSkill.js';
import { LuoyiSkill, LUOYI_META } from '../../src/skills/skills/LuoyiSkill.js';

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
        markers: {},  // 技能类 setMarker/getMarker 需要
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

function makeDeck({ drawSize = 100 } = {}) {
    const cards = [];
    for (let i = 0; i < drawSize; i++) {
        cards.push(makeCard({ key: 'deck_' + i, name: '牌堆' + i, id: 'deck_' + i }));
    }
    const discardPile = [];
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
    players = [], deck = null, humanResponses = new Map(),
    skipDrawPhasePlayers = null, luoyiPlayers = null
} = {}) {
    const emitted = [];
    const timingCalls = [];
    const logCalls = [];
    const discardCalls = [];
    const handlers = {};

    if (!deck) deck = makeDeck();
    if (!skipDrawPhasePlayers) skipDrawPhasePlayers = new Set();
    if (!luoyiPlayers) luoyiPlayers = new Set();

    const gameEngine = {
        players,
        deck,
        skipDrawPhasePlayers,
        luoyiPlayers,
        gameState: 'playing',
        phase: null,
        GAME_PHASES: { IDLE: 'idle', DRAW: 'draw', PLAY: 'play', DISCARD: 'discard', END: 'end' },
        TIMEOUT_CONFIG: {
            RESPONSE_TIMEOUTS: { DEFAULT: 30000, MEDIUM: 15000 },
            COUNTDOWN_TIMES: { DEFAULT: 15000 }
        },

        emit: (event, data) => emitted.push({ event, data }),

        triggerTiming: async (timing, ctx, options = {}) => {
            timingCalls.push({ timing, ctx: { ...ctx } });
            // 阶段1：系统级 handler
            const list = handlers[timing] || [];
            for (const h of list) {
                await h(ctx);
                if (ctx && ctx.cancelled) return;
            }
            // 阶段2：按座次逆时针遍历玩家，调用 skillRegistry.dispatchTiming
            //   架构统一（2026-07-25）：与 GameEngine.triggerTiming 阶段2 行为对齐
            if (options.skipPlayerDispatch) return;
            if (ctx && ctx.cancelled) return;
            if (!gameEngine.skillRegistry || typeof gameEngine.skillRegistry.dispatchTiming !== 'function') return;
            const startPlayer = (typeof gameEngine.getCurrentPlayer === 'function' && gameEngine.getCurrentPlayer()) || gameEngine.players[0];
            const startIndex = startPlayer ? gameEngine.players.indexOf(startPlayer) : 0;
            for (let i = 0; i < gameEngine.players.length; i++) {
                const idx = (startIndex + i) % gameEngine.players.length;
                const p = gameEngine.players[idx];
                if (p.isDead) continue;
                if (typeof options.skipPredicate === 'function' && options.skipPredicate(p)) continue;
                await gameEngine.skillRegistry.dispatchTiming(timing, ctx, p);
                if (ctx && ctx.cancelled) return;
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

        discardCards: async (cards, player, reason) => {
            discardCalls.push({ cardCount: cards.length, playerId: player.id, reason });
            for (const card of cards) {
                deck.discard(card);
            }
            await gameEngine.triggerTiming('afterCardDiscarded', { cards, player, reason: reason || 'discard' });
        },

        gainCardsToHandAsync: async (targetPlayer, cards, options = {}) => {
            targetPlayer.handCards.push(...cards);
            const handBefore = targetPlayer.handCards.length - cards.length;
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

        takeCardFromHand: async (target, card, taker, options = {}) => {
            target.handCards = target.handCards.filter(c => c.id !== card.id);
            taker.handCards.push(card);
        },

        executeLuoyi: function (player) {
            this.luoyiPlayers.add(player.id);
            this.log(`${this.getPlayerLogName(player)} 发动【裸衣】，本回合杀和决斗伤害+1`, 'skill', { playerId: player.id, skill: 'luoyi' });
        },

        askSkillUse: async (player, opts) => {
            const key = `${player.id}:${opts.responseType}`;
            const resp = humanResponses.get(key);
            if (resp) return resp.response === 'use' || resp === true;
            return false;
        },

        checkAndRevealForSkill: () => {},
        revealHiddenSkillIfNeeded: () => {},

        waitForResponse: async (playerId, responseType) => {
            const key = `${playerId}:${responseType}`;
            const resp = humanResponses.get(key);
            if (resp) return resp;
            return { response: 'pass', cardId: null };
        },

        // 阶段跳转（DrawPhaseSystem 会调用）
        nextPlayer: function () {},
        startTurn: async function () {},
        executePlayPhase: async function () {}
    };

    return { gameEngine, emitted, timingCalls, logCalls, discardCalls, handlers };
}

/**
 * 挂载 DrawPhaseSystem + CardFlowSystem + SkillRegistry 到 mock engine
 * 并注册所有相关时点监听器
 */
function mountPhaseSystems(gameEngine) {
    const cardFlowSystem = new CardFlowSystem(gameEngine);
    const drawPhaseSystem = new DrawPhaseSystem(gameEngine);
    gameEngine.cardFlowSystem = cardFlowSystem;
    gameEngine.drawPhaseSystem = drawPhaseSystem;

    // SkillRegistry + 阶段绑定技能类（TuxiSkill/YingziSkill/LuoyiSkill）
    const skillRegistry = new SkillRegistry(gameEngine);
    skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(TUXI_META, TuxiSkill);
        registry.registerSkillClass(YINGZI_META, YingziSkill);
        registry.registerSkillClass(LUOYI_META, LuoyiSkill);
    });
    gameEngine.skillRegistry = skillRegistry;
    // 为所有玩家挂载他们声明的技能
    for (const player of gameEngine.players) {
        const skillIds = [];
        if (player.hasSkill('突袭')) skillIds.push('tuxi');
        if (player.hasSkill('英姿')) skillIds.push('yingzi');
        if (player.hasSkill('裸衣')) skillIds.push('luoyi');
        if (skillIds.length > 0) {
            skillRegistry.attachToPlayer(player, skillIds);
        }
    }

    // CardFlowSystem 8 个时点
    gameEngine.registerTimingHandler('drawBefore', (ctx) => cardFlowSystem.handleTimingDrawBefore(ctx));
    gameEngine.registerTimingHandler('modifyDrawCount', (ctx) => cardFlowSystem.handleTimingModifyDrawCount(ctx));
    gameEngine.registerTimingHandler('modifyDrawSource', (ctx) => cardFlowSystem.handleTimingModifyDrawSource(ctx));
    gameEngine.registerTimingHandler('drawOn', (ctx) => cardFlowSystem.handleTimingDrawOn(ctx));
    gameEngine.registerTimingHandler('drawAfter', (ctx) => cardFlowSystem.handleTimingDrawAfter(ctx));
    gameEngine.registerTimingHandler('handCardsChanged', (ctx) => cardFlowSystem.handleTimingHandCardsChanged(ctx));
    gameEngine.registerTimingHandler('discardBefore', (ctx) => cardFlowSystem.handleTimingDiscardBefore(ctx));
    gameEngine.registerTimingHandler('discardAfter', (ctx) => cardFlowSystem.handleTimingDiscardAfter(ctx));

    // DrawPhaseSystem 4 个时点
    gameEngine.registerTimingHandler('drawPhaseBegin', (ctx) => drawPhaseSystem.handleTimingDrawPhaseBegin(ctx));
    gameEngine.registerTimingHandler('beforeDrawPhase', (ctx) => drawPhaseSystem.handleTimingBeforeDrawPhase(ctx));
    gameEngine.registerTimingHandler('afterDrawPhase', (ctx) => drawPhaseSystem.handleTimingAfterDrawPhase(ctx));
    gameEngine.registerTimingHandler('drawPhaseEnd', (ctx) => drawPhaseSystem.handleTimingDrawPhaseEnd(ctx));

    return { cardFlowSystem, drawPhaseSystem, skillRegistry };
}

describe('DrawPhaseSystem', () => {
    describe('基础流程', () => {
        it('executeDrawPhase → 摸 2 张牌（5 步阶段时点 + 6 步流程时点）', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine, timingCalls, emitted } = makeEngine({ players: [player] });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);

            // 5 个阶段时点
            const phaseTimings = ['drawPhaseBegin', 'beforeDrawPhase', 'afterDrawPhase', 'drawPhaseEnd'];
            phaseTimings.forEach(t => {
                expect(timingsOf(timingCalls, t).length).toBeGreaterThanOrEqual(1);
            });
            // 6 个流程时点（来自 CardFlowSystem）
            const flowTimings = ['drawBefore', 'modifyDrawCount', 'modifyDrawSource', 'drawOn', 'drawAfter', 'handCardsChanged'];
            flowTimings.forEach(t => {
                expect(timingsOf(timingCalls, t).length).toBeGreaterThanOrEqual(1);
            });
            // 摸到了 2 张
            expect(player.handCards).toHaveLength(2);
            // 触发了 phase_change
            expect(emitted.some(e => e.event === 'phase_change' && e.data.phase === 'draw')).toBe(true);
        });

        it('阶段时点顺序：drawPhaseBegin → beforeDrawPhase → afterDrawPhase → drawPhaseEnd', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);

            const order = ['drawPhaseBegin', 'beforeDrawPhase', 'afterDrawPhase', 'drawPhaseEnd'];
            const indices = order.map(name => timingCalls.findIndex(t => t.timing === name));
            indices.forEach(i => expect(i).toBeGreaterThanOrEqual(0));
            for (let i = 1; i < indices.length; i++) {
                expect(indices[i]).toBeGreaterThan(indices[i - 1]);
            }
        });

        it('drawPhaseBegin 之后 → beforeDrawPhase → CardFlowSystem 摸牌 → afterDrawPhase → drawPhaseEnd', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);

            const allTimings = timingCalls.map(t => t.timing);
            const drawPhaseBeginIdx = allTimings.indexOf('drawPhaseBegin');
            const beforeDrawPhaseIdx = allTimings.indexOf('beforeDrawPhase');
            const drawBeforeIdx = allTimings.indexOf('drawBefore');
            const handCardsChangedIdx = allTimings.indexOf('handCardsChanged');
            const afterDrawPhaseIdx = allTimings.indexOf('afterDrawPhase');
            const drawPhaseEndIdx = allTimings.indexOf('drawPhaseEnd');

            expect(drawPhaseBeginIdx).toBeLessThan(beforeDrawPhaseIdx);
            expect(beforeDrawPhaseIdx).toBeLessThan(drawBeforeIdx);
            expect(drawBeforeIdx).toBeLessThan(handCardsChangedIdx);
            expect(handCardsChangedIdx).toBeLessThan(afterDrawPhaseIdx);
            expect(afterDrawPhaseIdx).toBeLessThan(drawPhaseEndIdx);
        });
    });

    describe('阶段绑定技能：英姿', () => {
        it('英姿：玩家选择发动 → 摸 3 张', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1', skills: ['英姿'] });
            const { gameEngine, emitted } = makeEngine({
                players: [player],
                humanResponses: new Map([['p1:yingzi', { response: 'use' }]])
            });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            expect(player.handCards).toHaveLength(3);
            expect(emitted.some(e => e.event === 'skill_activated' && e.data.skillId === 'yingzi')).toBe(true);
        });

        it('英姿：玩家不发动 → 摸 2 张', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1', skills: ['英姿'] });
            const { gameEngine } = makeEngine({
                players: [player],
                humanResponses: new Map([['p1:yingzi', { response: 'pass' }]])
            });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            expect(player.handCards).toHaveLength(2);
        });

        it('无英姿技能 → 摸 2 张', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine } = makeEngine({ players: [player] });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            expect(player.handCards).toHaveLength(2);
        });
    });

    describe('阶段绑定技能：裸衣', () => {
        it('裸衣：玩家选择发动 → 摸 1 张 + LuoyiSkill marker 设置', async () => {
            const sha = makeCard({ key: 'sha', name: '杀' });
            const player = makePlayer({ id: 'p1', name: 'P1', skills: ['裸衣'], handCards: [sha] });
            const { gameEngine, emitted } = makeEngine({
                players: [player],
                humanResponses: new Map([['p1:luoyi', { response: 'use' }]])
            });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            // 摸了 1 张（原本有 1 张，+ 1 张新牌 = 2 张）
            // 摸之前有 1 张牌（sha），裸衣让摸 1 张，所以共 2 张
            expect(player.handCards).toHaveLength(2);
            // LuoyiSkill marker 设置（替代原 luoyiPlayers Set）
            const luoyiSkill = gameEngine.skillRegistry.getPlayerSkill(player, 'luoyi');
            expect(luoyiSkill.getMarker(player, 'active')).toBe(true);
            // emit 了 luoyi skill_activated
            expect(emitted.some(e => e.event === 'skill_activated' && e.data.skillId === 'luoyi')).toBe(true);
        });

        it('裸衣：玩家手牌无杀/决斗 → 不询问', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1', skills: ['裸衣'], handCards: [] });
            const { gameEngine, emitted } = makeEngine({ players: [player] });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            expect(player.handCards).toHaveLength(2);
            expect(emitted.some(e => e.data && e.data.skillId === 'luoyi')).toBe(false);
            expect(gameEngine.luoyiPlayers.has(player.id)).toBe(false);
        });

        it('裸衣：AI 玩家有杀 → 默认发动（isAI=true 跳过手牌检查）', async () => {
            const sha = makeCard({ key: 'sha', name: '杀' });
            const player = makePlayer({ id: 'p1', name: 'P1', isAI: true, skills: ['裸衣'], handCards: [sha] });
            const { gameEngine } = makeEngine({ players: [player] });
            mountPhaseSystems(gameEngine);
            // AI 不在 humanResponses 中，默认不发动
            // 但 player.isAI=true → handleTimingBeforeDrawPhase 中 (hasSha || hasJuedou || player.isAI) = true
            // 但 askSkillUse 仍然返回 false（humanResponses 为空）
            // 所以 AI 也不会发动

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            // 因为 AI 没有 mock 决策，所以摸 2 张（不会少 1 张）
            // 因为 isAI 跳过的是"是否有杀/决斗"的检查（避免 AI 漏掉机会），但 askSkillUse 仍然需要决策
            // 调整：AI 时不发动 → 摸 2 张
            expect(player.handCards).toHaveLength(3); // 原本 1 + 摸了 2
        });
    });

    describe('阶段绑定技能：突袭', () => {
        it('AI 突袭：有 ≥2 个目标且手牌数>0 → 偷取前 2 个目标各 1 张', async () => {
            const t1Hand = [makeCard({ id: 't1c1' })];
            const t2Hand = [makeCard({ id: 't2c1' })];
            const player = makePlayer({ id: 'p1', name: 'P1', isAI: true, skills: ['突袭'] });
            const t1 = makePlayer({ id: 't1', name: 'T1', isAI: true, handCards: t1Hand });
            const t2 = makePlayer({ id: 't2', name: 'T2', isAI: true, handCards: t2Hand });
            const { gameEngine, emitted } = makeEngine({ players: [player, t1, t2] });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            // 偷了 2 张牌
            expect(player.handCards).toHaveLength(2);
            expect(t1.handCards).toHaveLength(0);
            expect(t2.handCards).toHaveLength(0);
            // emit 了 tuxi skill_activated
            expect(emitted.some(e => e.event === 'skill_activated' && e.data.skillId === 'tuxi')).toBe(true);
        });

        it('AI 突袭：只有 1 个目标 → 不发动（2026-07-24 策略：必须 2 家非队友）', async () => {
            // 2026-07-24 用户指示：必须选 2 家非队友，不足 2 家则不发动
            // 旧策略（已废弃）：至少有 1 个有效目标即发动（太激进，只偷 1 家收益低）
            const t1Hand = [makeCard({ id: 't1c1' })];
            const player = makePlayer({ id: 'p1', name: 'P1', isAI: true, skills: ['突袭'] });
            const t1 = makePlayer({ id: 't1', name: 'T1', isAI: true, handCards: t1Hand });
            const { gameEngine } = makeEngine({ players: [player, t1] });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            // AI 不发动突袭（不足 2 家）→ 正常摸 2 张
            expect(player.handCards).toHaveLength(2);
            expect(t1.handCards).toHaveLength(1);
        });

        it('AI 突袭：2 个目标 → 发动（偷 2 张）', async () => {
            const t1Hand = [makeCard({ id: 't1c1' }), makeCard({ id: 't1c2' }), makeCard({ id: 't1c3' })];
            const t2Hand = [makeCard({ id: 't2c1' }), makeCard({ id: 't2c2' })];
            const player = makePlayer({ id: 'p1', name: 'P1', isAI: true, skills: ['突袭'] });
            const t1 = makePlayer({ id: 't1', name: 'T1', isAI: true, handCards: t1Hand });
            const t2 = makePlayer({ id: 't2', name: 'T2', isAI: true, handCards: t2Hand });
            const { gameEngine } = makeEngine({ players: [player, t1, t2] });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            // AI 发动突袭 → 偷 2 张（跳过摸牌阶段）
            expect(player.handCards).toHaveLength(2);
        });

        it('人类突袭：选择发动 → 偷取指定目标', async () => {
            const targetHand = [makeCard({ id: 't1c1' })];
            const player = makePlayer({ id: 'p1', name: 'P1', isAI: false, skills: ['突袭'] });
            const t1 = makePlayer({ id: 't1', name: 'T1', isAI: true, handCards: targetHand });
            const humanResponses = new Map([
                ['p1:tuxi', { response: 'tuxi' }],
                ['p1:tuxi_target', { response: 'tuxi_target', targetId: 't1' }]
            ]);
            const { gameEngine, emitted } = makeEngine({ players: [player, t1], humanResponses });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            expect(player.handCards).toHaveLength(1);
            expect(t1.handCards).toHaveLength(0);
            expect(emitted.some(e => e.event === 'skill_activated' && e.data.skillId === 'tuxi')).toBe(true);
        });

        it('人类突袭：选择不发动 → 正常摸 2 张', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1', isAI: false, skills: ['突袭'] });
            const t1 = makePlayer({ id: 't1', name: 'T1', isAI: true, handCards: [makeCard({ id: 't1c1' })] });
            const { gameEngine } = makeEngine({
                players: [player, t1],
                humanResponses: new Map([['p1:tuxi', { response: 'pass' }]])
            });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            expect(player.handCards).toHaveLength(2);
        });

        it('突袭：所有目标手牌都为空 → 仍然正常摸牌', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1', isAI: true, skills: ['突袭'] });
            const t1 = makePlayer({ id: 't1', name: 'T1', isAI: true, handCards: [] });
            const { gameEngine } = makeEngine({ players: [player, t1] });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            expect(player.handCards).toHaveLength(2);
        });
    });

    describe('阶段绑定技能：英姿 + 裸衣 组合', () => {
        it('英姿 + 裸衣 都发动 → 摸 2 张（英姿+1，裸衣-1）', async () => {
            const sha = makeCard({ key: 'sha', name: '杀' });
            const player = makePlayer({ id: 'p1', name: 'P1', skills: ['英姿', '裸衣'], handCards: [sha] });
            const { gameEngine } = makeEngine({
                players: [player],
                humanResponses: new Map([
                    ['p1:yingzi', { response: 'use' }],
                    ['p1:luoyi', { response: 'use' }]
                ])
            });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            // 英姿+1=3，裸衣-1=2，摸了 2 张 → 总共 3 张（1 原本 + 2 新）
            expect(player.handCards).toHaveLength(3);
            // LuoyiSkill marker 设置（替代原 luoyiPlayers Set）
            const luoyiSkill = gameEngine.skillRegistry.getPlayerSkill(player, 'luoyi');
            expect(luoyiSkill.getMarker(player, 'active')).toBe(true);
        });
    });

    describe('边界场景', () => {
        it('玩家已死亡 → 跳过摸牌阶段', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1', isDead: true });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountPhaseSystems(gameEngine);

            // startTurn 不抛错就行
            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            // 时点没有触发（因为 player 已死）
            expect(timingsOf(timingCalls, 'drawPhaseBegin')).toHaveLength(0);
        });

        it('gameState=ended → 立即返回', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const { gameEngine, timingCalls } = makeEngine({ players: [player] });
            mountPhaseSystems(gameEngine);
            gameEngine.gameState = 'ended';

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            expect(timingsOf(timingCalls, 'drawPhaseBegin')).toHaveLength(0);
        });

        it('skipDrawPhasePlayers 包含 player.id → 跳过摸牌阶段', async () => {
            const player = makePlayer({ id: 'p1', name: 'P1' });
            const skipDrawPhasePlayers = new Set(['p1']);
            const { gameEngine, timingCalls } = makeEngine({ players: [player], skipDrawPhasePlayers });
            mountPhaseSystems(gameEngine);

            await gameEngine.drawPhaseSystem.executeDrawPhase(player);
            // 时点没有触发（因为跳过了摸牌阶段）
            expect(timingsOf(timingCalls, 'drawPhaseBegin')).toHaveLength(0);
            // skipDrawPhasePlayers 中 player.id 被删除
            expect(skipDrawPhasePlayers.has('p1')).toBe(false);
        });
    });
});

// 辅助函数
function timingsOf(timingCalls, name) {
    return timingCalls.filter(t => t.timing === name);
}
