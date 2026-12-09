import { describe, it, expect, vi, afterEach } from 'vitest';
import { GameEngine, GAME_PHASES } from '../src/services/GameEngine.js';
import { GameEventRouter } from '../src/services/GameEventRouter.js';
import { INTERACTION_READY_TIMEOUT_MS } from '../src/config/timeout_config.js';

const engines = [];

function createEngine() {
    const engine = new GameEngine();
    engine.fastMode = true;
    engines.push(engine);
    return engine;
}

function beginResponse(engine, {
    playerId = 'p1',
    responseType = 'shan',
    kind = 'response',
    timeout = 30000
} = {}) {
    const registration = engine.registerInteraction({ playerId, kind, responseType });
    const record = engine.interactionRecords.get(registration.interactionId);
    const waiting = engine.waitForResponse(playerId, responseType, timeout);
    return { ...registration, record, waiting };
}

function deferred() {
    let resolve;
    const promise = new Promise(res => { resolve = res; });
    return { promise, resolve };
}

afterEach(() => {
    for (const engine of engines.splice(0)) {
        engine.cancelAllInteractions('test_cleanup');
        engine.removeAllListeners();
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('联机交互时序 - 服务端 Ready 握手', () => {
    it('Ready 前不倒计时、不接受响应；Ready 后才启动业务超时', async () => {
        vi.useFakeTimers();
        const engine = createEngine();
        const countdowns = [];
        const timeouts = [];
        engine.on('response_countdown', data => countdowns.push(data));
        engine.on('response_timeout', data => timeouts.push(data));

        const { record, interactionId, waiting } = beginResponse(engine, { timeout: 1000 });
        expect(record.status).toBe('waiting_ready');
        expect(countdowns).toHaveLength(0);
        expect(engine.handleResponse(
            'p1', 'shan', 'card-1', 'shan', null,
            { strict: true, interactionId }
        )).toBe(false);

        await vi.advanceTimersByTimeAsync(999);
        expect(record.status).toBe('waiting_ready');
        expect(countdowns).toHaveLength(0);

        expect(engine.handleInteractionReady('p1', interactionId, 'response')).toEqual({
            success: true,
            interactionId
        });
        expect(record.status).toBe('waiting_response');
        expect(countdowns).toHaveLength(1);
        expect(countdowns[0]).toMatchObject({ interactionId, timeout: 1 });

        const responseTimer = record.responseTimer;
        expect(engine.handleInteractionReady('p1', interactionId, 'response')).toEqual({
            success: true,
            duplicate: true,
            interactionId
        });
        expect(record.responseTimer).toBe(responseTimer);

        await vi.advanceTimersByTimeAsync(999);
        expect(record.status).toBe('waiting_response');
        await vi.advanceTimersByTimeAsync(1);

        await expect(waiting).resolves.toMatchObject({
            response: 'timeout',
            interactionId,
            timeoutStage: 'response'
        });
        expect(timeouts).toHaveLength(1);
        expect(timeouts[0].timeoutStage).toBe('response');
    });

    it(' emitted 阶段提前收到 Ready 时，等待注册完成后立即激活且只发一次倒计时', () => {
        vi.useFakeTimers();
        const engine = createEngine();
        const countdowns = [];
        engine.on('response_countdown', data => countdowns.push(data));
        const { interactionId } = engine.registerInteraction({
            playerId: 'p1', kind: 'response', responseType: 'shan'
        });

        expect(engine.handleInteractionReady('p1', interactionId, 'response')).toEqual({
            success: true,
            pending: true,
            interactionId
        });
        expect(countdowns).toHaveLength(0);

        const waiting = engine.waitForResponse('p1', 'shan', 5000);
        const record = engine.interactionRecords.get(interactionId);
        expect(record.status).toBe('waiting_response');
        expect(countdowns).toHaveLength(1);
        expect(engine.handleInteractionReady('p1', interactionId, 'response').duplicate).toBe(true);
        expect(countdowns).toHaveLength(1);

        expect(engine.handleResponse(
            'p1', 'pass', null, 'shan', null,
            { strict: true, interactionId }
        )).toBe(true);
        return expect(waiting).resolves.toMatchObject({ response: 'pass', interactionId });
    });

    it('Ready 看门狗独立于正常操作倒计时', async () => {
        vi.useFakeTimers();
        const engine = createEngine();
        const countdowns = [];
        engine.on('response_countdown', data => countdowns.push(data));
        const { interactionId, waiting } = beginResponse(engine, { timeout: 1000 });

        await vi.advanceTimersByTimeAsync(1000);
        expect(countdowns).toHaveLength(0);
        expect(engine.interactionRecords.has(interactionId)).toBe(true);

        await vi.advanceTimersByTimeAsync(INTERACTION_READY_TIMEOUT_MS - 1000);
        await expect(waiting).resolves.toMatchObject({
            response: 'timeout',
            interactionId,
            timeoutStage: 'ready'
        });
        expect(countdowns).toHaveLength(0);
    });

    it('陈旧、重复、跨玩家和跨类型响应均被拒绝，且不触发转换牌亮将副作用', async () => {
        vi.useFakeTimers();
        const engine = createEngine();
        engine.players = [{ id: 'p1', isAI: false }];
        engine.checkAndRevealForSkill = vi.fn();

        const first = beginResponse(engine);
        expect(engine.handleResponse(
            'p1', 'shan', 'card-1', 'shan', { convertedBy: 'longdan' },
            { strict: true, interactionId: first.interactionId }
        )).toBe(false);
        expect(engine.checkAndRevealForSkill).not.toHaveBeenCalled();

        engine.handleInteractionReady('p1', first.interactionId, 'response');
        expect(engine.handleResponse(
            'p2', 'shan', 'card-1', 'shan', null,
            { strict: true, interactionId: first.interactionId }
        )).toBe(false);
        expect(engine.handleResponse(
            'p1', 'shan', 'card-1', 'sha', null,
            { strict: true, interactionId: first.interactionId }
        )).toBe(false);
        expect(first.record.status).toBe('waiting_response');

        expect(engine.handleResponse(
            'p1', 'shan', 'card-1', 'shan', { convertedBy: 'longdan' },
            { strict: true, interactionId: first.interactionId }
        )).toBe(true);
        await expect(first.waiting).resolves.toMatchObject({ response: 'shan', cardId: 'card-1' });
        expect(engine.checkAndRevealForSkill).toHaveBeenCalledTimes(1);

        const second = beginResponse(engine);
        expect(engine.handleResponse(
            'p1', 'shan', 'card-2', 'shan', { convertedBy: 'longdan' },
            { strict: true, interactionId: first.interactionId }
        )).toBe(false);
        expect(engine.handleResponse(
            'p1', 'shan', 'card-2', 'shan', null,
            { strict: true, interactionId: first.interactionId }
        )).toBe(false);
        expect(second.record.status).toBe('waiting_ready');
        expect(engine.checkAndRevealForSkill).toHaveBeenCalledTimes(1);

        engine.handleInteractionReady('p1', second.interactionId, 'response');
        expect(engine.handleResponse(
            'p1', 'pass', null, 'shan', null,
            { strict: true, interactionId: second.interactionId }
        )).toBe(true);
        await expect(second.waiting).resolves.toMatchObject({ response: 'pass' });
    });

    it('AI 响应取消网络交互，不等待客户端 Ready', async () => {
        vi.useFakeTimers();
        const engine = createEngine();
        engine.players = [{ id: 'ai', isAI: true, handCards: [] }];
        vi.spyOn(engine, 'getAIResponse').mockReturnValue({ playerId: 'ai', response: 'pass', cardId: null });
        const countdowns = [];
        engine.on('response_countdown', data => countdowns.push(data));

        const registration = engine.registerInteraction({ playerId: 'ai', kind: 'response', responseType: 'shan' });
        const waiting = engine.waitForResponse('ai', 'shan', 30000);
        expect(engine.interactionRecords.has(registration.interactionId)).toBe(false);
        expect(countdowns).toHaveLength(0);

        await vi.runAllTimersAsync();
        await expect(waiting).resolves.toMatchObject({ playerId: 'ai', response: 'pass' });
        expect(engine.handleInteractionReady('ai', registration.interactionId, 'response').success).toBe(false);
    });

    it('玩家断线会结算其挂起交互，其他玩家交互不受影响', async () => {
        vi.useFakeTimers();
        const engine = createEngine();
        engine.players = [
            { id: 'p1', name: '玩家1', isAI: false, isConnected: true, isDead: false, wasOriginallyAI: false, handCards: [] },
            { id: 'p2', name: '玩家2', isAI: false, isConnected: true, isDead: false, wasOriginallyAI: false, handCards: [] }
        ];
        engine.gameState = 'playing';
        engine.phase = GAME_PHASES.JUDGE;
        engine.log = vi.fn();
        engine.getPlayerLogName = player => player.name;

        const first = beginResponse(engine, { playerId: 'p1' });
        const second = beginResponse(engine, { playerId: 'p2' });
        engine.handlePlayerDisconnect('p1');

        await expect(first.waiting).resolves.toMatchObject({
            response: 'disconnect', reason: 'disconnect', cancelled: true
        });
        expect(second.record.status).toBe('waiting_ready');
        expect(engine.interactionRecords.has(second.interactionId)).toBe(true);
        engine._cancelInteraction(second.record, 'test_cleanup');
        await expect(second.waiting).resolves.toMatchObject({ cancelled: true });
    });
});

describe('联机交互时序 - 严格弃牌', () => {
    it('Ready 前和错误卡牌不移牌，结算中的重复提交不会重复移牌', async () => {
        vi.useFakeTimers();
        const engine = createEngine();
        const cards = [
            { id: 'card-1', key: 'sha' },
            { id: 'card-2', key: 'shan' }
        ];
        engine.players = [{ id: 'p1', isAI: false, handCards: [...cards] }];

        const registration = engine.registerInteraction({ playerId: 'p1', kind: 'discard', responseType: 'discard' });
        const record = engine.interactionRecords.get(registration.interactionId);
        const waiting = engine.waitForDiscard('p1', 1, 5000);

        expect((await engine.discardCardsByIds('p1', ['card-1'], {
            strict: true, interactionId: registration.interactionId
        })).success).toBe(false);
        expect(engine.players[0].handCards).toHaveLength(2);

        engine.handleInteractionReady('p1', registration.interactionId, 'discard');
        expect((await engine.discardCardsByIds('p1', ['missing-card'], {
            strict: true, interactionId: registration.interactionId
        })).success).toBe(false);
        expect(record.status).toBe('waiting_response');
        expect(engine.players[0].handCards).toHaveLength(2);

        const moving = deferred();
        engine.loseCardsFromHandAsync = vi.fn(async (player, cardsToRemove) => {
            await moving.promise;
            player.handCards = player.handCards.filter(card => !cardsToRemove.includes(card));
            return cardsToRemove;
        });

        const submitting = engine.discardCardsByIds('p1', ['card-1'], {
            strict: true, interactionId: registration.interactionId
        });
        expect(record.status).toBe('settling');
        expect((await engine.discardCardsByIds('p1', ['card-2'], {
            strict: true, interactionId: registration.interactionId
        })).success).toBe(false);
        expect(engine.loseCardsFromHandAsync).toHaveBeenCalledTimes(1);

        moving.resolve();
        await expect(submitting).resolves.toMatchObject({ success: true });
        await expect(waiting).resolves.toMatchObject({
            response: 'discard', cardIds: ['card-1'], interactionId: registration.interactionId
        });
        expect(engine.players[0].handCards.map(card => card.id)).toEqual(['card-2']);
    });
});

describe('联机交互时序 - 服务端事件注册', () => {
    it('持续 play_phase 通知不注册 Ready，一次性响应、弃牌和亮将提示注入正确 ID 与类型', () => {
        const engine = createEngine();
        const emitted = [];
        const ctx = {
            engine,
            io: { to: target => ({ emit: (eventName, payload) => emitted.push({ target, eventName, payload }) }) },
            broadcastToRoom: (eventName, payload, targetPlayerId = null) => {
                emitted.push({ target: targetPlayerId, eventName, payload });
            }
        };
        const router = new GameEventRouter(ctx);

        router.onResponseRequired({ playerId: 'p1', requestType: 'play_phase' });
        expect(emitted[0].payload.interactionId).toBeUndefined();
        expect(engine.interactionRecords.size).toBe(0);

        router.onResponseRequired({ playerId: 'p1', requestType: 'response', responseType: 'shan' });
        router.onDiscardRequired({ playerId: 'p1', discardCount: 1 });
        router.onRevealHeroPrompt({ playerId: 'p1' });

        expect(emitted[1].payload).toMatchObject({ interactionKind: 'response', responseType: 'shan' });
        expect(emitted[2].payload).toMatchObject({ interactionKind: 'discard', responseType: 'discard' });
        expect(emitted[3].payload).toMatchObject({ interactionKind: 'reveal_hero', responseType: 'reveal_hero' });
        expect(emitted.slice(1).every(entry => entry.payload.interactionId)).toBe(true);
        expect(engine.interactionRecords.size).toBe(3);
    });
});
