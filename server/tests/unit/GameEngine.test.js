/**
 * GameEngine 单元测试
 *
 * 重点覆盖 S-6 修复：nextPlayer 在全死局下不应死循环
 * 也覆盖普通情况下跳过死亡玩家前进到下一位存活玩家
 */
import { describe, it, expect } from 'vitest';
import { GameEngine, GAME_PHASES } from '../../src/services/GameEngine.js';

/**
 * 构造一个最小可用的 mock player。
 * GameEngine.getGameState → player.serializeState() 是必经路径，所以 mock 也要实现。
 */
function mockPlayer(id, name, isDead = false) {
    return {
        id,
        name,
        isDead,
        handCards: [],
        equipments: {},
        serializeState() {
            return { id: this.id, name: this.name, isDead: this.isDead, handCards: [] };
        },
    };
}

describe('GameEngine.constructor', () => {
    it('initializes with default idle state', () => {
        const e = new GameEngine();
        expect(e.gameState).toBe('idle');
        expect(e.phase).toBe(GAME_PHASES.IDLE);
        expect(e.players).toEqual([]);
        expect(e.currentPlayerIndex).toBe(0);
        expect(e.turnCount).toBe(1);
    });
});

describe('GameEngine.nextPlayer (S-6 修复)', () => {
    it('全死局下 gameState 变为 ended，且调用在 100ms 内完成（不死循环）', () => {
        const engine = new GameEngine();
        engine.players = [mockPlayer('p1', 'A', true), mockPlayer('p2', 'B', true)];
        engine.currentPlayerIndex = 0;
        // 避免 round_end 事件触发的 getGameState 路径：把 roundStartIndex 错开
        engine.roundStartIndex = -1;

        const start = Date.now();
        engine.nextPlayer();
        const elapsed = Date.now() - start;

        expect(elapsed).toBeLessThan(100);
        expect(engine.gameState).toBe('ended');
        expect(engine.phase).toBe(GAME_PHASES.IDLE);
    });

    it('单玩家死亡：nextPlayer 跳过该玩家，停在死亡位置（do/while 守卫正确）', () => {
        const engine = new GameEngine();
        engine.players = [mockPlayer('p1', 'A', true), mockPlayer('p2', 'B', false)];
        engine.currentPlayerIndex = 0;
        engine.roundStartIndex = -1;

        engine.nextPlayer();
        // 从 0 前进：currentPlayerIndex = 1（p2 存活）
        // while 条件 isDead[1]=false → 退出
        expect(engine.currentPlayerIndex).toBe(1);
    });

    it('连续多名死亡：nextPlayer 跳到第一个存活玩家', () => {
        const engine = new GameEngine();
        engine.players = [
            mockPlayer('p1', 'A', false),
            mockPlayer('p2', 'B', true),
            mockPlayer('p3', 'C', true),
            mockPlayer('p4', 'D', false),
        ];
        engine.currentPlayerIndex = 0;
        engine.roundStartIndex = -1;

        engine.nextPlayer();
        // 0 → 1（死）→ 2（死）→ 3（活）→ 退出
        expect(engine.currentPlayerIndex).toBe(3);
    });

    it('极端情况：所有玩家中只有 1 个存活，nextPlayer 跳到该位置', () => {
        const engine = new GameEngine();
        engine.players = [
            mockPlayer('p1', 'A', true),
            mockPlayer('p2', 'B', true),
            mockPlayer('p3', 'C', false),
        ];
        engine.currentPlayerIndex = 0;
        engine.roundStartIndex = -1;

        engine.nextPlayer();
        // 0 → 1（死）→ 2（活）→ 退出
        expect(engine.currentPlayerIndex).toBe(2);
    });

    it('S-6 修复后所有玩家都死亡时 round_end / round_start 事件不会发出', () => {
        const engine = new GameEngine();
        engine.players = [mockPlayer('p1', 'A', true), mockPlayer('p2', 'B', true)];
        engine.currentPlayerIndex = 0;
        engine.roundStartIndex = 0;

        const events = [];
        engine.on('round_end', (d) => events.push(['round_end', d]));
        engine.on('round_start', (d) => events.push(['round_start', d]));

        engine.nextPlayer();
        expect(events).toEqual([]);
    });
});

describe('GameEngine event emitter', () => {
    it('extends EventEmitter and supports on/emit', () => {
        const engine = new GameEngine();
        let received = null;
        engine.on('test', (data) => { received = data; });
        engine.emit('test', { foo: 'bar' });
        // V10（2026-12-08）：emit 统一为游戏事件标注 _seq（单调序号）与 _ts（服务端时间戳），
        // 供客户端测量回放滞后。原有载荷字段保持不变。
        expect(received).toEqual(expect.objectContaining({ foo: 'bar' }));
        expect(received._seq).toBe(1);
        expect(typeof received._ts).toBe('number');
    });

    it('does not re-stamp events that already carry _seq', () => {
        const engine = new GameEngine();
        let received = null;
        engine.on('test', (data) => { received = data; });
        engine.emit('test', { foo: 'bar', _seq: 42, _ts: 123456 });
        expect(received._seq).toBe(42);
        expect(received._ts).toBe(123456);
    });
});

describe('GameEngine imports (回归: secureShuffledCopy 未定义导致 START_GAME_ERROR)', () => {
    it('GameEngine 模块加载时必须能解析 secureShuffledCopy（不能是 undefined）', async () => {
        // 静态 import 后，函数引用必须就绪。
        const mod = await import('../../src/services/GameEngine.js');
        const engine = new mod.GameEngine();
        // 触发 prepareHeroSelection 入口（关键行就是 secureShuffledCopy 调用）
        // 用空 players 验证仅 secureShuffledCopy 这一行不会抛 ReferenceError
        engine.players = [];
        try {
            engine.prepareHeroSelection();
        } catch (e) {
            // 接受后续业务错误（无玩家、无英雄池等），但不允许 ReferenceError
            expect(e).not.toBeInstanceOf(ReferenceError);
            // 进一步：核心报错不能包含 "secureShuffledCopy is not defined"
            expect(String(e.message || e)).not.toMatch(/secureShuffledCopy is not defined/);
        }
    });
});
