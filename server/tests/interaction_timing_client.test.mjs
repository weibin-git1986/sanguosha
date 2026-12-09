import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const adapters = [];

function deferred() {
    let resolve;
    const promise = new Promise(res => { resolve = res; });
    return { promise, resolve };
}

async function flushTimers(ms = 0) {
    await vi.advanceTimersByTimeAsync(ms);
    for (let i = 0; i < 6; i++) await Promise.resolve();
}

function loadClientClasses() {
    const sandbox = {
        console: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
        setTimeout,
        clearTimeout,
        Promise,
        CARD_TYPES: { EQUIP: 'equip' },
        CARD_DATABASE: {},
        SUITS: {},
        window: {
            TIMEOUT_CONFIG: { COUNTDOWN_TIMES: { DEFAULT: 30 } },
            RESPONSE_TYPES: {}
        }
    };
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    const classes = [
        ['js/network/NetworkClient.js', 'NetworkClient'],
        ['js/network/GameNetworkAdapter.js', 'GameNetworkAdapter'],
        ['js/network/ClientEventRouter.js', 'ClientEventRouter'],
        ['js/network/OnlineGameProxy.js', 'OnlineGameProxy'],
        ['js/core/Game.js', 'Game'],
        ['js/network/NetworkGameMixin.js', 'NetworkGameMixin']
    ];
    for (const [relativePath, className] of classes) {
        const code = fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
        vm.runInContext(`${code}\nthis.${className} = ${className};`, sandbox, { filename: relativePath });
    }
    return sandbox;
}

function createNetwork(events) {
    const handlers = new Map();
    return {
        handlers,
        on(eventName, handler) {
            if (!handlers.has(eventName)) handlers.set(eventName, []);
            handlers.get(eventName).push(handler);
            return () => {};
        },
        emit(eventName, data) {
            for (const handler of handlers.get(eventName) || []) handler(data);
        },
        sendInteractionReady: vi.fn((interactionId, kind) => {
            events.push(`ready:${interactionId}:${kind}`);
            return true;
        }),
        sendResponse: vi.fn((response, cardId, extraData, interactionId) => {
            events.push(`response:${interactionId}:${response}`);
            return true;
        }),
        discardCards: vi.fn((cardIds, interactionId) => {
            events.push(`discard:${interactionId}:${cardIds.join(',')}`);
            return true;
        }),
        send: vi.fn(() => true),
        setCurrentResponseType: vi.fn(),
        clearCurrentResponseType: vi.fn()
    };
}

function createHarness() {
    const sandbox = loadClientClasses();
    const events = [];
    const game = {
        localPlayerId: 'p1',
        humanPlayer: { id: 'p1' },
        players: [],
        animationManager: {
            isQueueEmpty: () => true,
            waitForQueueEmpty: () => Promise.resolve()
        },
        onlineUI: {
            startResponseTimer: vi.fn(),
            stopResponseTimer: vi.fn(),
            hideWaitingIndicator: vi.fn()
        },
        onlineProxy: { _clearResponseTimer: vi.fn() },
        cancelOnlineInteraction: vi.fn(),
        onResponseRequired: vi.fn(data => events.push(`mount:${data.interactionId}`)),
        onDiscardRequired: vi.fn(data => events.push(`discard-mount:${data.interactionId}`)),
        onServerDisconnected: vi.fn(),
        onOnlineGameEnd: vi.fn(),
        updateUI: vi.fn(),
        log: vi.fn()
    };
    const network = createNetwork(events);
    const adapter = new sandbox.GameNetworkAdapter(game);
    adapter.networkClient = network;
    adapter.playerId = 'p1';
    adapters.push(adapter);
    game.networkAdapter = adapter;
    const router = new sandbox.ClientEventRouter(adapter);
    router.registerAll(network);
    return { sandbox, events, game, network, adapter, router };
}

afterEach(() => {
    for (const adapter of adapters.splice(0)) {
        adapter.cancelAllInteractions('test_cleanup');
        adapter.unblockActionStream();
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('联机交互时序 - NetworkClient 传输协议', () => {
    it('Ready 按协议发送 interactionId 和 interactionKind', () => {
        const { sandbox } = createHarness();
        const client = new sandbox.NetworkClient('http://localhost');
        client.send = vi.fn(() => true);

        expect(client.sendInteractionReady('int-ready', 'discard')).toBe(true);
        expect(client.send).toHaveBeenCalledWith('interaction_ready', {
            interactionId: 'int-ready',
            interactionKind: 'discard'
        });
    });

    it('响应顶层携带 interactionId，并保留转换牌、虚拟牌和扩展数据', () => {
        const { sandbox } = createHarness();
        const client = new sandbox.NetworkClient('http://localhost');
        client.send = vi.fn(() => true);

        client.sendResponse('sha', 'card-red', {
            responseType: 'sha',
            convertedBy: 'wusheng',
            useAs: 'sha',
            cardIds: ['card-red'],
            targetIds: ['p2']
        }, 'int-convert');
        client.sendResponse('jiu', null, {
            responseType: 'jiushi',
            virtual: { key: 'jiu', name: '酒' },
            viaSkill: 'jiushi',
            slot: 1
        }, 'int-virtual');

        expect(client.send).toHaveBeenNthCalledWith(1, 'respond', {
            response: 'sha',
            cardId: 'card-red',
            responseType: 'sha',
            interactionId: 'int-convert',
            convertedBy: 'wusheng',
            useAs: 'sha',
            cardIds: ['card-red'],
            targetIds: ['p2']
        });
        expect(client.send).toHaveBeenNthCalledWith(2, 'respond', {
            response: 'jiu',
            cardId: null,
            responseType: 'jiushi',
            interactionId: 'int-virtual',
            virtual: { key: 'jiu', name: '酒' },
            viaSkill: 'jiushi',
            slot: 1
        });
    });

    it('弃牌顶层携带 interactionId', () => {
        const { sandbox } = createHarness();
        const client = new sandbox.NetworkClient('http://localhost');
        client.send = vi.fn(() => true);

        client.discardCards(['card-1', 'card-2'], 'int-discard');
        expect(client.send).toHaveBeenCalledWith('discard', {
            cardIds: ['card-1', 'card-2'],
            interactionId: 'int-discard'
        });
    });
});

describe('联机交互时序 - 客户端动作队列', () => {
    it('前序动画未结束时不挂载 UI、不 Ready；动画结束后才激活交互', async () => {
        vi.useFakeTimers();
        const { events, game, adapter, router } = createHarness();
        const animation = deferred();
        let animationPending = true;
        game.animationManager = {
            isQueueEmpty: () => !animationPending,
            waitForQueueEmpty: () => animation.promise
        };

        adapter.queueAction('previous_animation', () => events.push('animation:start'));
        router._onResponseRequired({
            playerId: 'p1', responseType: 'shan', interactionId: 'int-1', interactionKind: 'response'
        });
        await flushTimers();

        expect(events).toEqual(['animation:start']);
        expect(game.onResponseRequired).not.toHaveBeenCalled();
        expect(adapter.networkClient.sendInteractionReady).not.toHaveBeenCalled();

        animationPending = false;
        animation.resolve();
        await flushTimers(60);

        expect(events).toEqual(['animation:start', 'mount:int-1', 'ready:int-1:response']);
        expect(adapter.isInteractionActive('int-1', 'response')).toBe(true);
    });

    it('UI 初始化期间的同步自动提交先暂存，严格按 Ready 后发送响应', async () => {
        vi.useFakeTimers();
        const { events, game, adapter, router } = createHarness();
        game.onResponseRequired = vi.fn(data => {
            events.push(`mount:${data.interactionId}`);
            adapter.sendResponse('pass', null, { responseType: data.responseType });
            events.push('ui-submit-attempt');
        });

        router._onResponseRequired({
            playerId: 'p1', responseType: 'shan', interactionId: 'int-auto', interactionKind: 'response'
        });
        await flushTimers();

        expect(events).toEqual([
            'mount:int-auto',
            'ui-submit-attempt',
            'ready:int-auto:response',
            'response:int-auto:pass'
        ]);
        expect(adapter._interactions.size).toBe(0);
        expect(adapter._blockingInteraction).toBeNull();
    });

    it('非本地玩家的交互通知不弹窗、不 Ready、不阻塞队列', async () => {
        vi.useFakeTimers();
        const { game, adapter, router } = createHarness();
        router._onResponseRequired({
            playerId: 'p2', yourPlayerId: 'p2', responseType: 'shan',
            interactionId: 'int-remote', interactionKind: 'response'
        });
        await flushTimers();

        expect(game.onResponseRequired).not.toHaveBeenCalled();
        expect(adapter.networkClient.sendInteractionReady).not.toHaveBeenCalled();
        expect(adapter._interactions.size).toBe(0);
        expect(adapter._isBlocked).toBe(false);
    });

    it('旧交互完成和陈旧 timeout 不能解封或取消新交互', async () => {
        vi.useFakeTimers();
        const { game, network, adapter, router } = createHarness();
        router._onResponseRequired({
            playerId: 'p1', responseType: 'shan', interactionId: 'int-old', interactionKind: 'response'
        });
        router._onResponseRequired({
            playerId: 'p1', responseType: 'shan', interactionId: 'int-new', interactionKind: 'response'
        });
        await flushTimers();

        const oldRecord = adapter._interactions.get('int-old');
        expect(adapter.sendResponse('pass', null, { responseType: 'shan' })).toBe(true);
        await flushTimers();
        expect(adapter.isInteractionActive('int-new', 'response')).toBe(true);

        expect(adapter._completeInteraction(oldRecord)).toBe(false);
        expect(adapter.unblockActionStream()).toBe(false);
        network.emit('response_timeout', { playerId: 'p1', interactionId: 'int-old' });
        expect(adapter.isInteractionActive('int-new', 'response')).toBe(true);
        expect(game.cancelOnlineInteraction).not.toHaveBeenCalled();

        network.emit('response_timeout', { playerId: 'p1', interactionId: 'int-new' });
        expect(adapter.isInteractionActive('int-new', 'response')).toBe(false);
        expect(game.cancelOnlineInteraction).toHaveBeenCalledTimes(1);
        expect(adapter._blockingInteraction).toBeNull();
    });

    it.each([
        ['response_timeout', { playerId: 'p1', interactionId: 'int-cancel' }],
        ['disconnected', {}],
        ['game_end', { winner: 'p2' }]
    ])('%s 控制面事件无需等待前序动画即可取消排队交互', async (eventName, data) => {
        vi.useFakeTimers();
        const { game, network, adapter, router } = createHarness();
        const animation = deferred();
        game.animationManager = {
            isQueueEmpty: () => false,
            waitForQueueEmpty: () => animation.promise
        };
        adapter.queueAction('previous_animation', () => {});
        router._onResponseRequired({
            playerId: 'p1', responseType: 'shan', interactionId: 'int-cancel', interactionKind: 'response'
        });
        await flushTimers();
        expect(adapter._interactions.get('int-cancel').status).toBe('queued');

        network.emit(eventName, data);
        expect(adapter._interactions.has('int-cancel')).toBe(false);
        expect(game.onResponseRequired).not.toHaveBeenCalled();
        expect(adapter.networkClient.sendInteractionReady).not.toHaveBeenCalled();
        if (eventName === 'game_end') expect(game.onOnlineGameEnd).not.toHaveBeenCalled();
    });

    it('Router 等待观星动画的真实 Promise 后才挂载排牌交互', async () => {
        vi.useFakeTimers();
        const { events, game, network, router } = createHarness();
        const animation = deferred();
        game.handleRemoteGuanxingCards = vi.fn(() => {
            events.push('guanxing:start');
            return animation.promise;
        });

        router._onGuanxingCards({ playerId: 'p1', cards: [{ key: 'sha', data: {} }] });
        router._onResponseRequired({
            playerId: 'p1', requestType: 'guanxing_arrange', responseType: 'guanxing_arrange',
            interactionId: 'int-guanxing', interactionKind: 'response'
        });
        await flushTimers();
        expect(events).toEqual(['guanxing:start']);

        animation.resolve();
        await flushTimers(60);
        expect(events).toEqual([
            'guanxing:start',
            'mount:int-guanxing',
            'ready:int-guanxing:response'
        ]);
        expect(network.sendInteractionReady).toHaveBeenCalledTimes(1);
    });
});

describe('联机交互时序 - 倒计时与动画 Promise', () => {
    it('Proxy 忽略陈旧 countdown，重复 countdown 不重置计时，陈旧 timeout 不清新交互', () => {
        vi.useFakeTimers();
        const { sandbox, game } = createHarness();
        const proxy = new sandbox.OnlineGameProxy(game);
        proxy.localPlayerId = 'p1';
        proxy.adapter = {
            isInteractionActive: vi.fn(id => id === 'int-new'),
            sendResponse: vi.fn(() => true)
        };
        proxy._setupProxyHandlers();

        proxy._dispatchEvent('response_countdown', {
            playerId: 'p1', responseType: 'shan', interactionId: 'int-old', interactionKind: 'response', timeout: 2
        });
        expect(game.onlineUI.startResponseTimer).not.toHaveBeenCalled();
        expect(proxy.responseTimers.size).toBe(0);

        proxy._dispatchEvent('response_countdown', {
            playerId: 'p1', responseType: 'shan', interactionId: 'int-new', interactionKind: 'response', timeout: 2
        });
        const entry = proxy.responseTimers.get('p1_int-new');
        expect(entry).toBeDefined();
        expect(game.onlineUI.startResponseTimer).toHaveBeenCalledWith(2);

        proxy._dispatchEvent('response_countdown', {
            playerId: 'p1', responseType: 'shan', interactionId: 'int-new', interactionKind: 'response', timeout: 2
        });
        expect(proxy.responseTimers.get('p1_int-new')).toBe(entry);

        proxy._dispatchEvent('response_timeout', { playerId: 'p1', interactionId: 'int-old' });
        expect(proxy.responseTimers.get('p1_int-new')).toBe(entry);
        proxy._dispatchEvent('response_timeout', { playerId: 'p1', interactionId: 'int-new' });
        expect(proxy.responseTimers.size).toBe(0);
        proxy._clearAllTimers();
    });

    it('核心观星处理器等待技能动画完成后才设置排牌数据', async () => {
        const { sandbox } = createHarness();
        const animation = deferred();
        const game = Object.create(sandbox.Game.prototype);
        Object.assign(game, {
            players: [{ id: 'p1', name: '诸葛亮' }],
            localPlayerId: 'p1',
            log: vi.fn(),
            showSkillEffect: vi.fn(() => animation.promise)
        });

        const handling = game.handleRemoteGuanxingCards({ playerId: 'p1', cards: [{ id: 'card-1' }] });
        await Promise.resolve();
        expect(game._guanxingData).toBeUndefined();
        animation.resolve();
        await handling;
        expect(game._guanxingData.cards).toEqual([{ id: 'card-1' }]);
    });

    it('联机 Mixin 的伤害处理器等待动画，并保留伤害类型', async () => {
        const { sandbox } = createHarness();
        const animation = deferred();
        const game = {
            players: [{ id: 'p2', hp: 3 }],
            showDamage: vi.fn(() => animation.promise),
            updateUI: vi.fn()
        };
        const mixin = new sandbox.NetworkGameMixin(game);
        const handling = mixin.handleRemoteDamage({
            targetId: 'p2', amount: 1, type: 'fire', currentHp: 2
        });
        await Promise.resolve();
        expect(game.updateUI).not.toHaveBeenCalled();
        animation.resolve();
        await handling;
        expect(game.showDamage).toHaveBeenCalledWith(game.players[0], 1, 'fire');
        expect(game.updateUI).toHaveBeenCalledTimes(1);
    });
});
