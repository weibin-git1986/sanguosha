/**
 * ChainStateSystem.test.js
 *
 * 第 19 批（2026-06-12）：横置状态系统测试
 *
 * 测试覆盖：
 * 1. 构造
 * 2. chainPlayerAsync（横置）
 * 3. unchainPlayerAsync（解除横置）
 * 4. toggleChainAsync
 * 5. isChained
 * 6. 4 个时点（beforeChain / afterChain / beforeUnchain / afterUnchain）
 * 7. 取消机制（beforeCtx.cancelled）
 * 8. 事件 + log
 * 9. 边界情况（玩家死亡/已横置/已非横置）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ChainStateSystem } from '../../../src/services/ChainStateSystem.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isDead: opts.isDead || false,
        chained: opts.chained ?? false,
        ...opts
    };
}

function makeEngine(opts = {}) {
    const e = {
        log: vi.fn(),
        emit: vi.fn(),
        getPlayerLogName: (p) => `[${p.name}]`,
        getGameState: vi.fn().mockReturnValue({}),
        triggerTiming: vi.fn().mockImplementation(async (timing, ctx) => {
            // 模拟 before 守卫支持取消
            if (timing === 'beforeChain' || timing === 'beforeUnchain') {
                if (opts.shouldCancel) {
                    ctx.cancelled = true;
                }
            }
        }),
        _timingHandlers: new Map()
    };
    e.chainStateSystem = new ChainStateSystem(e);
    return e;
}

// ==================== 1. 构造 ====================
describe('ChainStateSystem - 构造', () => {
    it('实例化时 engine 绑定', () => {
        const e = makeEngine();
        expect(e.chainStateSystem.engine).toBe(e);
    });
});

// ==================== 2. chainPlayerAsync ====================
describe('ChainStateSystem - chainPlayerAsync（横置）', () => {
    it('横置未横置玩家', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: false });
        const result = await e.chainStateSystem.chainPlayerAsync(player, { reason: 'tiesuo' });

        expect(result.success).toBe(true);
        expect(result.chained).toBe(true);
        expect(player.chained).toBe(true);
    });

    it('已横置玩家：跳过（不重复触发）', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: true });
        const result = await e.chainStateSystem.chainPlayerAsync(player, { reason: 'tiesuo' });

        expect(result.success).toBe(true);
        expect(result.reason).toBe('already_chained');
        expect(e.triggerTiming).not.toHaveBeenCalled();
    });

    it('死亡玩家：跳过（不触发）', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { isDead: true });
        const result = await e.chainStateSystem.chainPlayerAsync(player, { reason: 'tiesuo' });

        expect(result.success).toBe(false);
        expect(result.reason).toBe('player_dead');
        expect(player.chained).toBe(false);
    });

    it('null player：返回错误', async () => {
        const e = makeEngine();
        const result = await e.chainStateSystem.chainPlayerAsync(null);

        expect(result.success).toBe(false);
        expect(result.reason).toBe('invalid_player');
    });

    it('触发 beforeChain + afterChain 时点', async () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        await e.chainStateSystem.chainPlayerAsync(player, { reason: 'tiesuo', source: { id: 'p0' } });

        const calls = e.triggerTiming.mock.calls.map(c => c[0]);
        expect(calls).toContain('beforeChain');
        expect(calls).toContain('afterChain');
    });

    it('emit player_chain + chain_change + chain_bind', async () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        await e.chainStateSystem.chainPlayerAsync(player, { reason: 'tiesuo' });

        const events = e.emit.mock.calls.map(c => c[0]);
        expect(events).toContain('player_chain');
        expect(events).toContain('chain_change');
        expect(events).toContain('chain_bind');
    });

    it('emit + log 包含正确字段', async () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        await e.chainStateSystem.chainPlayerAsync(player, { reason: 'tiesuo', source: { id: 'p0' } });

        // 找 player_chain 事件
        const playerChainCall = e.emit.mock.calls.find(c => c[0] === 'player_chain');
        expect(playerChainCall[1]).toMatchObject({
            playerId: 'p1',
            chained: true,
            reason: 'tiesuo',
            sourceId: 'p0'
        });
    });
});

// ==================== 3. unchainPlayerAsync ====================
describe('ChainStateSystem - unchainPlayerAsync（解除横置）', () => {
    it('解除已横置玩家', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: true });
        const result = await e.chainStateSystem.unchainPlayerAsync(player, { reason: 'tiesuo_propagate' });

        expect(result.success).toBe(true);
        expect(result.chained).toBe(false);
        expect(player.chained).toBe(false);
    });

    it('已非横置玩家：跳过', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: false });
        const result = await e.chainStateSystem.unchainPlayerAsync(player, { reason: 'tiesuo_propagate' });

        expect(result.success).toBe(true);
        expect(result.reason).toBe('already_unchained');
        expect(e.triggerTiming).not.toHaveBeenCalled();
    });

    it('死亡玩家：跳过（不触发）', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { isDead: true, chained: true });
        const result = await e.chainStateSystem.unchainPlayerAsync(player, { reason: 'tiesuo_propagate' });

        expect(result.success).toBe(false);
        expect(result.reason).toBe('player_dead');
        expect(player.chained).toBe(true);
    });

    it('触发 beforeUnchain + afterUnchain 时点', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: true });
        await e.chainStateSystem.unchainPlayerAsync(player, { reason: 'tiesuo_propagate' });

        const calls = e.triggerTiming.mock.calls.map(c => c[0]);
        expect(calls).toContain('beforeUnchain');
        expect(calls).toContain('afterUnchain');
    });

    it('emit player_chain + chain_change + chain_unbind', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: true });
        await e.chainStateSystem.unchainPlayerAsync(player, { reason: 'tiesuo_propagate' });

        const events = e.emit.mock.calls.map(c => c[0]);
        expect(events).toContain('player_chain');
        expect(events).toContain('chain_change');
        expect(events).toContain('chain_unbind');
    });
});

// ==================== 4. toggleChainAsync ====================
describe('ChainStateSystem - toggleChainAsync（toggle 双向）', () => {
    it('未横置 → 横置', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: false });
        await e.chainStateSystem.toggleChainAsync(player, { reason: 'tiesuo' });

        expect(player.chained).toBe(true);
    });

    it('已横置 → 解除横置', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: true });
        await e.chainStateSystem.toggleChainAsync(player, { reason: 'tiesuo' });

        expect(player.chained).toBe(false);
    });

    it('null player：返回错误', async () => {
        const e = makeEngine();
        const result = await e.chainStateSystem.toggleChainAsync(null);

        expect(result.success).toBe(false);
        expect(result.reason).toBe('invalid_or_dead');
    });

    it('死亡玩家：返回错误', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { isDead: true });
        const result = await e.chainStateSystem.toggleChainAsync(player);

        expect(result.success).toBe(false);
        expect(result.reason).toBe('invalid_or_dead');
    });
});

// ==================== 5. isChained ====================
describe('ChainStateSystem - isChained（状态查询）', () => {
    it('横置玩家返回 true', () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: true });
        expect(e.chainStateSystem.isChained(player)).toBe(true);
    });

    it('未横置玩家返回 false', () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: false });
        expect(e.chainStateSystem.isChained(player)).toBe(false);
    });

    it('null player 返回 false', () => {
        const e = makeEngine();
        expect(e.chainStateSystem.isChained(null)).toBe(false);
    });
});

// ==================== 6. 4 个时点验证 ====================
describe('ChainStateSystem - 4 个时点验证', () => {
    it('chainPlayerAsync 触发 beforeChain + afterChain，不触发 unchain 时点', async () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        await e.chainStateSystem.chainPlayerAsync(player, { reason: 'tiesuo' });

        const calls = e.triggerTiming.mock.calls.map(c => c[0]);
        expect(calls).toContain('beforeChain');
        expect(calls).toContain('afterChain');
        expect(calls).not.toContain('beforeUnchain');
        expect(calls).not.toContain('afterUnchain');
    });

    it('unchainPlayerAsync 触发 beforeUnchain + afterUnchain，不触发 chain 时点', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: true });
        await e.chainStateSystem.unchainPlayerAsync(player, { reason: 'tiesuo_propagate' });

        const calls = e.triggerTiming.mock.calls.map(c => c[0]);
        expect(calls).toContain('beforeUnchain');
        expect(calls).toContain('afterUnchain');
        expect(calls).not.toContain('beforeChain');
        expect(calls).not.toContain('afterChain');
    });

    it('时点 ctx 包含 fromChained/toChained 字段', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: false });
        await e.chainStateSystem.chainPlayerAsync(player, { reason: 'tiesuo' });

        const beforeChainCall = e.triggerTiming.mock.calls.find(c => c[0] === 'beforeChain');
        expect(beforeChainCall[1]).toMatchObject({
            fromChained: false,
            toChained: true,
            reason: 'tiesuo'
        });
    });
});

// ==================== 7. 取消机制 ====================
describe('ChainStateSystem - 取消机制', () => {
    it('beforeChain cancelled 时不设状态 + 返回 cancelled_by_skill', async () => {
        const e = makeEngine({ shouldCancel: true });
        // 自定义 triggerTiming 设置 cancelled
        e.triggerTiming = vi.fn().mockImplementation(async (timing, ctx) => {
            if (timing.startsWith('before')) {
                ctx.cancelled = true;
            }
        });
        const player = makePlayer('p1', { chained: false });
        const result = await e.chainStateSystem.chainPlayerAsync(player, { reason: 'tiesuo' });

        expect(result.success).toBe(false);
        expect(result.reason).toBe('cancelled_by_skill');
        expect(player.chained).toBe(false);
    });

    it('beforeUnchain cancelled 时不解除 + 返回 cancelled_by_skill', async () => {
        const e = makeEngine();
        e.triggerTiming = vi.fn().mockImplementation(async (timing, ctx) => {
            if (timing.startsWith('before')) {
                ctx.cancelled = true;
            }
        });
        const player = makePlayer('p1', { chained: true });
        const result = await e.chainStateSystem.unchainPlayerAsync(player, { reason: 'tiesuo_propagate' });

        expect(result.success).toBe(false);
        expect(result.reason).toBe('cancelled_by_skill');
        expect(player.chained).toBe(true);
    });
});

// ==================== 8. 边界情况 ====================
describe('ChainStateSystem - 边界情况', () => {
    it('toggle 多次：true → false → true → false', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { chained: false });

        await e.chainStateSystem.toggleChainAsync(player);
        expect(player.chained).toBe(true);

        await e.chainStateSystem.toggleChainAsync(player);
        expect(player.chained).toBe(false);

        await e.chainStateSystem.toggleChainAsync(player);
        expect(player.chained).toBe(true);

        await e.chainStateSystem.toggleChainAsync(player);
        expect(player.chained).toBe(false);
    });

    it('missing getGameState 时仍可工作（兼容性）', async () => {
        const e = {
            log: vi.fn(),
            emit: vi.fn(),
            triggerTiming: vi.fn()
            // 故意无 getGameState
        };
        e.chainStateSystem = new ChainStateSystem(e);
        const player = makePlayer('p1');
        const result = await e.chainStateSystem.chainPlayerAsync(player, { reason: 'tiesuo' });

        expect(result.success).toBe(true);
        expect(player.chained).toBe(true);
    });

    it('missing triggerTiming 时仍可工作（兜底兼容）', async () => {
        const e = {
            log: vi.fn(),
            emit: vi.fn(),
            getPlayerLogName: (p) => `[${p.name}]`,
            getGameState: vi.fn().mockReturnValue({})
            // 故意无 triggerTiming
        };
        e.chainStateSystem = new ChainStateSystem(e);
        const player = makePlayer('p1');
        const result = await e.chainStateSystem.chainPlayerAsync(player, { reason: 'tiesuo' });

        expect(result.success).toBe(true);
        expect(player.chained).toBe(true);
    });
});
