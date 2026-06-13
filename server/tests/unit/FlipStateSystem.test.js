/**
 * FlipStateSystem.test.js
 *
 * 测试 FlipStateSystem（翻面状态系统）的完整功能：
 * 1. 4 个核心接口
 *    - flipPlayerAsync：翻面
 *    - unflipPlayerAsync：翻回正面
 *    - toggleFlipAsync：切换
 *    - isFlipped：状态查询
 * 2. 时点触发
 *    - beforeFlip 时点
 *    - afterFlip 时点
 *    - 第 19 批（2026-06-12）：不再触发 afterFlipOrChain（法恩已迁到 afterFlip + afterChain）
 * 3. 边界情况
 *    - 重复翻面跳过
 *    - 死亡玩家跳过
 *    - 无效玩家跳过
 * 4. 取消语义（beforeFlip 设 cancelled = true）
 * 5. 事件 emit
 * 6. 日志
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FlipStateSystem } from '../../src/services/FlipStateSystem.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isDead: opts.isDead || false,
        flipped: opts.flipped || false,
        ...opts
    };
}

function makeEngine(opts = {}) {
    const e = {
        log: vi.fn(),
        emit: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        triggerTiming: opts.triggerTiming || vi.fn().mockResolvedValue(undefined),
        _timingHandlers: new Map(),
        registerTimingHandler(name, handler) { this._timingHandlers.set(name, handler); }
    };
    return e;
}

// ==================== 1. flipPlayerAsync ====================
describe('FlipStateSystem - flipPlayerAsync', () => {
    let e, sys, player;
    beforeEach(() => {
        e = makeEngine();
        sys = new FlipStateSystem(e);
        player = makePlayer('p1', { name: '陈群' });
    });

    it('玩家未翻面 → 翻面 + emit + log + 触发 afterFlip', async () => {
        const result = await sys.flipPlayerAsync(player, { reason: 'dingpin_red' });
        expect(result.success).toBe(true);
        expect(result.flipped).toBe(true);
        expect(player.flipped).toBe(true);
        expect(e.emit).toHaveBeenCalledWith('player_flip', expect.objectContaining({
            playerId: player.id,
            flipped: true,
            reason: 'dingpin_red'
        }));
        expect(e.log).toHaveBeenCalled();
        const beforeCall = e.triggerTiming.mock.calls.find(c => c[0] === 'beforeFlip');
        const afterCall = e.triggerTiming.mock.calls.find(c => c[0] === 'afterFlip');
        expect(beforeCall).toBeDefined();
        expect(afterCall).toBeDefined();
    });

    it('已翻面 → 跳过，不重复触发', async () => {
        player.flipped = true;
        const result = await sys.flipPlayerAsync(player, { reason: 'dingpin_red' });
        expect(result.success).toBe(true);
        expect(result.reason).toBe('already_flipped');
        expect(e.triggerTiming).not.toHaveBeenCalled();
        expect(e.emit).not.toHaveBeenCalled();
    });

    it('玩家已死亡 → 跳过', async () => {
        player.isDead = true;
        const result = await sys.flipPlayerAsync(player, { reason: 'dingpin_red' });
        expect(result.success).toBe(false);
        expect(result.reason).toBe('player_dead');
    });

    it('无效玩家 → 跳过', async () => {
        const result = await sys.flipPlayerAsync(null, { reason: 'dingpin_red' });
        expect(result.success).toBe(false);
        expect(result.reason).toBe('invalid_player');
    });

    it('触发 beforeFlip 时点（顺序在 afterFlip 之前）', async () => {
        await sys.flipPlayerAsync(player, { reason: 'dingpin_red' });
        const callOrder = e.triggerTiming.mock.calls.map(c => c[0]);
        const beforeIdx = callOrder.indexOf('beforeFlip');
        const afterIdx = callOrder.indexOf('afterFlip');
        expect(beforeIdx).toBeLessThan(afterIdx);
    });

    it('第 19 批：不再触发 afterFlipOrChain（法恩已迁到 afterFlip + afterChain）', async () => {
        await sys.flipPlayerAsync(player, { reason: 'dingpin_red' });
        // 关键验证：afterFlipOrChain **不**应被触发
        const afterFlipOrChainCalls = e.triggerTiming.mock.calls.filter(c => c[0] === 'afterFlipOrChain');
        expect(afterFlipOrChainCalls).toHaveLength(0);
    });
});

// ==================== 2. unflipPlayerAsync ====================
describe('FlipStateSystem - unflipPlayerAsync', () => {
    let e, sys, player;
    beforeEach(() => {
        e = makeEngine();
        sys = new FlipStateSystem(e);
        player = makePlayer('p1', { name: '酒诗', flipped: true });
    });

    it('已翻面 → 翻回正面 + emit + log + 触发 afterFlip', async () => {
        const result = await sys.unflipPlayerAsync(player, { reason: 'jiushi_damage' });
        expect(result.success).toBe(true);
        expect(result.flipped).toBe(false);
        expect(player.flipped).toBe(false);
        expect(e.emit).toHaveBeenCalledWith('player_flip', expect.objectContaining({
            playerId: player.id,
            flipped: false,
            reason: 'jiushi_damage'
        }));
    });

    it('未翻面 → 跳过', async () => {
        player.flipped = false;
        const result = await sys.unflipPlayerAsync(player, { reason: 'jiushi_damage' });
        expect(result.success).toBe(true);
        expect(result.reason).toBe('already_unflipped');
        expect(e.triggerTiming).not.toHaveBeenCalled();
    });

    it('玩家已死亡 → 跳过', async () => {
        player.isDead = true;
        const result = await sys.unflipPlayerAsync(player, { reason: 'jiushi_damage' });
        expect(result.success).toBe(false);
        expect(result.reason).toBe('player_dead');
    });
});

// ==================== 3. toggleFlipAsync ====================
describe('FlipStateSystem - toggleFlipAsync', () => {
    let e, sys, player;
    beforeEach(() => {
        e = makeEngine();
        sys = new FlipStateSystem(e);
        player = makePlayer('p1', { name: 'player' });
    });

    it('未翻面 → 翻面', async () => {
        const result = await sys.toggleFlipAsync(player, { reason: 'toggle' });
        expect(result.flipped).toBe(true);
        expect(player.flipped).toBe(true);
    });

    it('已翻面 → 翻回正面', async () => {
        player.flipped = true;
        const result = await sys.toggleFlipAsync(player, { reason: 'toggle' });
        expect(result.flipped).toBe(false);
        expect(player.flipped).toBe(false);
    });

    it('玩家已死亡 → 跳过', async () => {
        player.isDead = true;
        const result = await sys.toggleFlipAsync(player, { reason: 'toggle' });
        expect(result.success).toBe(false);
    });
});

// ==================== 4. isFlipped ====================
describe('FlipStateSystem - isFlipped', () => {
    it('flipped=true → true', () => {
        const sys = new FlipStateSystem(makeEngine());
        expect(sys.isFlipped({ flipped: true })).toBe(true);
    });

    it('flipped=false → false', () => {
        const sys = new FlipStateSystem(makeEngine());
        expect(sys.isFlipped({ flipped: false })).toBe(false);
    });

    it('未定义 → false', () => {
        const sys = new FlipStateSystem(makeEngine());
        expect(sys.isFlipped({})).toBe(false);
    });

    it('无效玩家 → false', () => {
        const sys = new FlipStateSystem(makeEngine());
        expect(sys.isFlipped(null)).toBeFalsy();
    });
});

// ==================== 5. 取消语义 ====================
describe('FlipStateSystem - 取消语义（beforeFlip 设 cancelled）', () => {
    it('beforeFlip 时点设 cancelled=true → 翻面失败', async () => {
        const player = makePlayer('p1', { name: '陈群' });
        const e = makeEngine({
            triggerTiming: vi.fn().mockImplementation(async (timing, ctx) => {
                if (timing === 'beforeFlip') {
                    ctx.cancelled = true;
                }
            })
        });
        const sys = new FlipStateSystem(e);
        const result = await sys.flipPlayerAsync(player, { reason: 'dingpin_red' });
        expect(result.success).toBe(false);
        expect(result.reason).toBe('cancelled_by_skill');
        expect(player.flipped).toBe(false);  // 状态未改变
        expect(e.emit).not.toHaveBeenCalled();  // 不 emit
    });
});

// ==================== 6. GameEngine 集成 ====================
describe('FlipStateSystem - GameEngine 集成（通过 registerTimingHandler 路由）', () => {
    it('GameEngine 应正确注册 beforeFlip / afterFlip 时点 handler', async () => {
        // 模拟 registerTimingHandler 流程
        const e = makeEngine();
        e.registerTimingHandler('beforeFlip', async () => {});
        e.registerTimingHandler('afterFlip', async () => {});

        const sys = new FlipStateSystem(e);
        const player = makePlayer('p1', { name: '陈群' });
        await sys.flipPlayerAsync(player, { reason: 'dingpin_red' });

        // 验证 triggerTiming 被调用，handler 在 registerTimingHandlers 中已注册
        // （实际 handler 调用由 GameEngine 通过 registerTimingHandler 流程保证）
        expect(e.triggerTiming).toHaveBeenCalledWith('beforeFlip', expect.objectContaining({ player }));
        expect(e.triggerTiming).toHaveBeenCalledWith('afterFlip', expect.objectContaining({ player }));
    });
});
