import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { GameEngine, GAME_PHASES, GAME_MODES } from '../src/services/GameEngine.js';
import { GameEventRouter } from '../src/services/GameEventRouter.js';
import { TurnManager } from '../src/services/TurnManager.js';
import { TIMEOUT_CONFIG } from '../src/config/timeout_config.js';
import { AIGameRunner } from '../src/services/AIBrain.js';

// 出牌阶段超时时长以配置为准，避免测试硬编码
const PLAY_PHASE_TIMEOUT_MS = TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.PLAY_PHASE;

class MockRoom {
    constructor(id, options = {}) {
        this.id = id;
        this.options = options;
        this.players = [];
    }
    addPlayer(playerData) { this.players.push({ ...playerData, id: playerData.id }); }
    getPlayers() { return this.players; }
    getAIPlayers() { return this.players.filter(p => p.isAI); }
}

function createRouterContext(playerIds) {
    const emitted = [];
    const room = { getPlayers: () => playerIds.map(id => ({ id })) };
    const io = {
        to: (target) => ({
            emit: (eventName, payload) => emitted.push({ to: target, eventName, payload })
        })
    };
    const engine = {
        heroSelectCandidates: new Map(),
        getGameState: (viewerId) => ({ viewerId, handCards: [`hand-of-${viewerId}`] })
    };
    const roomManager = { getRoom: () => room };
    const broadcastToRoom = (eventName, data, targetPlayerId = null, excludePlayerId = null) => {
        for (const player of room.getPlayers()) {
            if (targetPlayerId && player.id !== targetPlayerId) continue;
            if (excludePlayerId && player.id === excludePlayerId) continue;
            io.to(player.id).emit(eventName, {
                ...data,
                gameState: engine.getGameState(player.id),
                yourPlayerId: player.id
            });
        }
    };
    const router = new GameEventRouter({ io, roomId: 'room-1', engine, roomManager, broadcastToRoom });
    return { router, emitted };
}

afterEach(() => {
    vi.useRealTimers();
});

describe('联机多玩家 - 信息隐藏', () => {
    it('card_draw 只把具体牌发给摸牌者，其他玩家仅收到数量', () => {
        const { router, emitted } = createRouterContext(['p1', 'p2', 'p3']);

        router.onCardDraw({
            playerId: 'p1',
            cardCount: 2,
            cards: [{ key: 'sha' }, { key: 'shan' }]
        });

        const toP1 = emitted.find(e => e.to === 'p1');
        const toP2 = emitted.find(e => e.to === 'p2');
        const toP3 = emitted.find(e => e.to === 'p3');

        expect(toP1.payload.cards).toHaveLength(2);
        expect(toP2.payload.cards).toBeUndefined();
        expect(toP3.payload.cards).toBeUndefined();
        expect(toP2.payload.cardCount).toBe(2);
        // 每个客户端只拿到自己的 gameState
        expect(toP2.payload.gameState.viewerId).toBe('p2');
    });

    it('card_draw 无 cards 时仍广播给所有人', () => {
        const { router, emitted } = createRouterContext(['p1', 'p2']);
        router.onCardDraw({ playerId: 'p1', cardCount: 1 });
        expect(emitted).toHaveLength(2);
        expect(emitted.every(e => e.payload.cardCount === 1)).toBe(true);
    });

    it('hero_select_complete 非暗将模式按 viewer 下发 gameState，不泄露他人手牌', () => {
        const { router, emitted } = createRouterContext(['p1', 'p2', 'p3']);
        router.onHeroSelectComplete({
            players: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }],
            gameState: { handCards: ['all-hands'] }
        });

        expect(emitted).toHaveLength(3);
        for (const entry of emitted) {
            expect(entry.payload.gameState.viewerId).toBe(entry.to);
            expect(entry.payload.gameState.handCards).toEqual([`hand-of-${entry.to}`]);
        }
    });
});

describe('联机多玩家 - 断线与重连', () => {
    it('handlePlayerReconnect 取消 AI 托管并广播 player_reconnected', () => {
        const room = new MockRoom('reconnect-room', {
            gameMode: GAME_MODES.FREE,
            heroSelectCount: 4
        });
        room.addPlayer({ id: 'p1', nickname: '玩家1', isAI: false, socketId: 'p1' });
        room.addPlayer({ id: 'p2', nickname: '玩家2', isAI: true, socketId: 'p2' });

        const engine = new GameEngine();
        engine.initGame(room, 'random');
        for (const player of engine.players) {
            engine.aiSelectHero(player.id);
        }
        engine.gameState = 'playing';
        engine.phase = GAME_PHASES.PLAY;

        const player = engine.getPlayer('p1');
        player.isAI = true;
        player.isConnected = false;

        const events = [];
        engine.on('player_reconnected', (data) => events.push(data));

        const result = engine.handlePlayerReconnect('p1');

        expect(result).toBe(true);
        expect(player.isAI).toBe(false);
        expect(player.isConnected).toBe(true);
        expect(events).toHaveLength(1);
        expect(events[0].playerId).toBe('p1');

        engine.removeAllListeners();
    });

    it('选将阶段掉线登记自动选将兜底，重连后取消', () => {
        const room = new MockRoom('hero-select-reconnect', {
            gameMode: GAME_MODES.FREE,
            heroSelectCount: 4
        });
        room.addPlayer({ id: 'p1', nickname: '玩家1', isAI: false, socketId: 'p1' });
        room.addPlayer({ id: 'p2', nickname: '玩家2', isAI: false, socketId: 'p2' });

        const engine = new GameEngine();
        engine.initGame(room, 'random');
        expect(engine.phase).toBe(GAME_PHASES.HERO_SELECT);

        engine.handlePlayerDisconnect('p1');
        expect(engine._heroSelectFallbackTimers.has('p1')).toBe(true);

        engine.handlePlayerReconnect('p1');
        expect(engine._heroSelectFallbackTimers.has('p1')).toBe(false);
        expect(engine.getPlayer('p1').isAI).toBe(false);

        engine._heroSelectFallbackTimers.forEach(timer => clearTimeout(timer));
        engine._heroSelectFallbackTimers.clear();
        engine.removeAllListeners();
    });

    it('原本就是 AI 的玩家不会被重连逻辑接管', () => {        const room = new MockRoom('reconnect-room-2', {
            gameMode: GAME_MODES.FREE,
            heroSelectCount: 4
        });
        room.addPlayer({ id: 'p1', nickname: '玩家1', isAI: true, socketId: 'p1' });
        room.addPlayer({ id: 'p2', nickname: '玩家2', isAI: true, socketId: 'p2' });

        const engine = new GameEngine();
        engine.initGame(room, 'random');
        for (const player of engine.players) {
            engine.aiSelectHero(player.id);
        }
        engine.gameState = 'playing';

        const result = engine.handlePlayerReconnect('p1');
        expect(result).toBe(false);
        expect(engine.getPlayer('p1').isAI).toBe(true);

        engine.removeAllListeners();
    });
});

describe('联机多玩家 - 出牌阶段兜底超时', () => {
    function createTurnManagerStub() {
        const currentPlayer = { id: 'p1', isAI: false, isDead: false };
        const engine = {
            fastMode: false,
            gameState: 'playing',
            phase: GAME_PHASES.PLAY,
            responseCallbacks: new Map(),
            discardCallbacks: new Map(),
            hasPendingInteractions: vi.fn(() => false),
            getCurrentPlayer: () => currentPlayer,
            getPlayerLogName: () => '玩家1',
            log: vi.fn()
        };
        const turnManager = new TurnManager(engine);
        const endTurn = vi.fn(async () => {});
        turnManager.endTurn = endTurn;
        return { engine, turnManager, currentPlayer, endTurn };
    }

    it('超时后自动结束同一玩家的出牌阶段', async () => {
        vi.useFakeTimers();
        const { turnManager, currentPlayer, endTurn } = createTurnManagerStub();

        turnManager._schedulePlayPhaseTimeout(currentPlayer);
        await vi.advanceTimersByTimeAsync(PLAY_PHASE_TIMEOUT_MS + 1);

        expect(endTurn).toHaveBeenCalledWith('p1');
    });

    it('换人后超时不再触发', async () => {
        vi.useFakeTimers();
        const { engine, turnManager, currentPlayer, endTurn } = createTurnManagerStub();
        engine.getCurrentPlayer = () => ({ id: 'p2', isAI: false, isDead: false });

        turnManager._schedulePlayPhaseTimeout(currentPlayer);
        await vi.advanceTimersByTimeAsync(PLAY_PHASE_TIMEOUT_MS + 1);

        expect(endTurn).not.toHaveBeenCalled();
    });

    it('存在挂起响应时不自动结束回合', async () => {
        vi.useFakeTimers();
        const { engine, turnManager, currentPlayer, endTurn } = createTurnManagerStub();
        engine.responseCallbacks.set('p1', () => {});

        turnManager._schedulePlayPhaseTimeout(currentPlayer);
        await vi.advanceTimersByTimeAsync(PLAY_PHASE_TIMEOUT_MS + 1);

        expect(endTurn).not.toHaveBeenCalled();
    });

    it('交互等待 Ready 或响应时不自动结束回合', async () => {
        vi.useFakeTimers();
        const { engine, turnManager, currentPlayer, endTurn } = createTurnManagerStub();
        engine.hasPendingInteractions.mockReturnValue(true);

        turnManager._schedulePlayPhaseTimeout(currentPlayer);
        await vi.advanceTimersByTimeAsync(PLAY_PHASE_TIMEOUT_MS + 1);

        expect(endTurn).not.toHaveBeenCalled();
        expect(engine.hasPendingInteractions).toHaveBeenCalled();
    });

    it('clear 后不再触发', async () => {
        vi.useFakeTimers();
        const { turnManager, currentPlayer, endTurn } = createTurnManagerStub();

        turnManager._schedulePlayPhaseTimeout(currentPlayer);
        turnManager._clearPlayPhaseTimeout();
        await vi.advanceTimersByTimeAsync(PLAY_PHASE_TIMEOUT_MS + 1);

        expect(endTurn).not.toHaveBeenCalled();
    });

    it('宽限期内不计入出牌时间', async () => {
        vi.useFakeTimers();
        const { turnManager, currentPlayer, endTurn } = createTurnManagerStub();

        turnManager._schedulePlayPhaseTimeout(currentPlayer, TIMEOUT_CONFIG.PLAY_PHASE_READY_GRACE_MS);
        // 宽限 + 正时长之前不应结束回合
        await vi.advanceTimersByTimeAsync(PLAY_PHASE_TIMEOUT_MS);
        expect(endTurn).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(TIMEOUT_CONFIG.PLAY_PHASE_READY_GRACE_MS + 1);
        expect(endTurn).toHaveBeenCalledWith('p1');
    });

    it('出牌后 refresh 会重置（延长）出牌时间', async () => {
        vi.useFakeTimers();
        const { turnManager, currentPlayer, endTurn } = createTurnManagerStub();

        turnManager._schedulePlayPhaseTimeout(currentPlayer);
        await vi.advanceTimersByTimeAsync(PLAY_PHASE_TIMEOUT_MS - 1000);

        turnManager.refreshPlayPhaseTimeout();
        await vi.advanceTimersByTimeAsync(PLAY_PHASE_TIMEOUT_MS - 1000);
        expect(endTurn).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(2000);
        expect(endTurn).toHaveBeenCalledWith('p1');
    });
});

describe('联机多玩家 - 回合轮转', () => {
    it('4 名 AI 玩家按座位顺序轮转回合', async () => {
        const room = new MockRoom('turn-order-room', {
            gameMode: GAME_MODES.FREE,
            heroSelectCount: 4
        });
        for (let i = 0; i < 4; i++) {
            room.addPlayer({ id: `p${i}`, nickname: `玩家${i}`, isAI: true, socketId: `p${i}` });
        }

        const engine = new GameEngine();
        engine.fastMode = true;
        const aiRunner = new AIGameRunner(engine, new Map(), { fastMode: true });

        const turns = [];
        engine.on('turn_start', (data) => turns.push(data.playerId));

        engine.initGame(room, 'random');
        for (const player of engine.players) {
            engine.aiSelectHero(player.id);
        }

        const deadline = Date.now() + 10000;
        while (turns.length < 5 && engine.gameState === 'playing' && Date.now() < deadline) {
            const currentPlayer = engine.getCurrentPlayer();
            if (!currentPlayer || !currentPlayer.isAI) break;
            await aiRunner.runAITurnForPlayer(currentPlayer);
            await new Promise(resolve => setTimeout(resolve, 5));
        }

        engine.removeAllListeners();

        expect(turns.length).toBeGreaterThanOrEqual(3);

        const seatOrder = engine.players.map(p => p.id);
        for (let i = 1; i < turns.length; i++) {
            const prevIdx = seatOrder.indexOf(turns[i - 1]);
            expect(prevIdx).toBeGreaterThanOrEqual(0);
            // 下一个回合玩家应为座位顺序中紧随其后的存活玩家
            let expectedIdx = (prevIdx + 1) % seatOrder.length;
            let guard = 0;
            while (engine.players[expectedIdx].isDead && guard < seatOrder.length) {
                expectedIdx = (expectedIdx + 1) % seatOrder.length;
                guard++;
            }
            expect(turns[i]).toBe(seatOrder[expectedIdx]);
        }
    }, 30000);
});

describe('联机多玩家 - 客户端事件注册（静态校验）', () => {
    const readClientFile = (relativePath) => fs.readFileSync(
        new URL(`../../js/${relativePath}`, import.meta.url),
        'utf8'
    );

    it('ClientEventRouter 注册房间断线/被救/重连事件', () => {
        const source = readClientFile('network/ClientEventRouter.js');
        expect(source).toContain("'player_disconnect'");
        expect(source).toContain("'player_saved'");
        expect(source).toContain("'player_reconnected'");
    });

    it('NetworkClient 监听 player_saved / player_reconnected 并启用重连', () => {
        const source = readClientFile('network/NetworkClient.js');
        expect(source).toContain("this.socket.on('player_saved'");
        expect(source).toContain("this.socket.on('player_reconnected'");
        expect(source).toContain('reconnection: true');
    });

    it('服务端启用 connectionStateRecovery 并保留断线玩家房间映射', () => {
        const serverIndex = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
        const roomHandler = fs.readFileSync(new URL('../src/handlers/RoomHandler.js', import.meta.url), 'utf8');
        expect(serverIndex).toContain('connectionStateRecovery');
        expect(serverIndex).toContain('handlePlayerReconnect');
        // 对局中断线不再删除 playerRooms 映射（供连接恢复时找回房间）
        expect(roomHandler).toContain('保留 playerRooms 映射');
    });
});
