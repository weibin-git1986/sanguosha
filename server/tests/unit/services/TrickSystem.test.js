/**
 * TrickSystem.test.js
 *
 * 验证 TrickSystem 顶层路由的参数传递正确性，特别是 AOE（nanman/wanjian）的 card 参数。
 *
 * 历史 bug（2026-06-27 修复）：
 *   TrickSystem.executeCardEffect('nanman', player, targets, card) 曾把 args[1]（targets 数组）
 *   当作 card 传给 AOETrickSystem.executeAOE，导致 beforeTargeted 时点里 card 是数组（无 .type/.suit），
 *   帷幕等依赖花色的技能永远不触发。
 *
 *   修复：args[1]（targets，AOE 内部自动过滤不用）→ args[2]（card）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TrickSystem } from '../../../src/services/TrickSystem.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead || false,
        hp: opts.hp ?? 3,
        maxHp: opts.maxHp ?? 3,
        handCards: opts.handCards || [],
        ...opts
    };
}

function makeCard(opts = {}) {
    return {
        key: opts.key || 'nanman',
        name: opts.name || '南蛮入侵',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        type: opts.type || 'trick',
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        ...opts
    };
}

function makeEngineWithMocks() {
    const aoeExecuteAOE = vi.fn().mockResolvedValue({ success: true });
    const taoyuanExecute = vi.fn().mockResolvedValue({ success: true });

    // 构造 AOETrickSystem mock
    const aoeTrickSystem = {
        executeAOE: aoeExecuteAOE,
        executeTaoyuan: taoyuanExecute
    };

    const engine = {
        players: [],
        log: vi.fn(),
        emit: vi.fn(),
        getPlayerLogName: vi.fn((p) => `[${p.name}]`)
    };

    const trickSystem = new TrickSystem(engine);
    // 替换子系统为 mock
    trickSystem._aoe = aoeTrickSystem;

    return { trickSystem, engine, aoeExecuteAOE, taoyuanExecute };
}

// ==================== 1. AOE 参数传递 ====================
describe('TrickSystem - AOE 参数传递修复', () => {
    it('executeCardEffect("nanman", player, targets, card) → card 正确传给 AOETrickSystem（非 targets）', async () => {
        const { trickSystem, aoeExecuteAOE } = makeEngineWithMocks();
        const player = makePlayer('p1');
        const targets = [makePlayer('p2'), makePlayer('p3')];
        const card = makeCard({ key: 'nanman', suit: 'spade', name: '南蛮入侵' });

        await trickSystem.executeCardEffect('nanman', player, targets, card);

        expect(aoeExecuteAOE).toHaveBeenCalledTimes(1);
        const [playerArg, cardArg, optionsArg] = aoeExecuteAOE.mock.calls[0];
        expect(playerArg).toBe(player);
        // 关键断言：第二参数是 card 对象（有 suit/type），不是 targets 数组
        expect(cardArg).toBe(card);
        expect(cardArg.suit).toBe('spade');
        expect(cardArg.type).toBe('trick');
        expect(Array.isArray(cardArg)).toBe(false);
        expect(optionsArg).toMatchObject({ requireSha: true, cardKey: 'nanman' });
    });

    it('executeCardEffect("wanjian", player, targets, card) → card 正确传给 AOETrickSystem', async () => {
        const { trickSystem, aoeExecuteAOE } = makeEngineWithMocks();
        const player = makePlayer('p1');
        const targets = [makePlayer('p2')];
        const card = makeCard({ key: 'wanjian', suit: 'club', name: '万箭齐发' });

        await trickSystem.executeCardEffect('wanjian', player, targets, card);

        expect(aoeExecuteAOE).toHaveBeenCalledTimes(1);
        const [playerArg, cardArg, optionsArg] = aoeExecuteAOE.mock.calls[0];
        expect(playerArg).toBe(player);
        expect(cardArg).toBe(card);
        expect(cardArg.suit).toBe('club');
        expect(Array.isArray(cardArg)).toBe(false);
        expect(optionsArg).toMatchObject({ requireShan: true, cardKey: 'wanjian' });
    });

    it('黑色南蛮入侵的 card 带 spade 花色（帷幕触发前提）', async () => {
        const { trickSystem, aoeExecuteAOE } = makeEngineWithMocks();
        const player = makePlayer('p1');
        const card = makeCard({ key: 'nanman', suit: 'spade', type: 'trick' });

        await trickSystem.executeCardEffect('nanman', player, [], card);

        const cardArg = aoeExecuteAOE.mock.calls[0][1];
        expect(cardArg.suit).toBe('spade');
        expect(cardArg.type).toBe('trick');
    });

    it('红色万箭齐发的 card 带 heart 花色（帷幕不触发）', async () => {
        const { trickSystem, aoeExecuteAOE } = makeEngineWithMocks();
        const player = makePlayer('p1');
        const card = makeCard({ key: 'wanjian', suit: 'heart', type: 'trick' });

        await trickSystem.executeCardEffect('wanjian', player, [], card);

        const cardArg = aoeExecuteAOE.mock.calls[0][1];
        expect(cardArg.suit).toBe('heart');
        expect(cardArg.type).toBe('trick');
    });
});

// ==================== 2. 帷幕 + AOE 集成（beforeTargeted 过滤） ====================
describe('TrickSystem - 帷幕 + AOE 黑色锦囊集成', () => {
    /**
     * 集成测试：构造真实 AOETrickSystem，mock engine.triggerTiming 模拟 beforeTargeted 时点，
     * 让有帷幕的目标在黑色锦囊时被过滤（模拟 handleTimingBeforeTargeted + WeimuSkill 行为）。
     */
    function makeAOEEngine(players) {
        const engine = {
            players,
            log: vi.fn(),
            emit: vi.fn(),
            sleep: vi.fn().mockResolvedValue(undefined),
            getPlayerLogName: vi.fn((p) => `[${p.name}]`),
            askForWuxieForTarget: vi.fn().mockResolvedValue(false),
            executeShaResponse: vi.fn().mockResolvedValue({ dodged: false }),
            executeShanResponse: vi.fn().mockResolvedValue({ dodged: false }),
            dealDamageAsync: vi.fn().mockResolvedValue(undefined),
            // 模拟 GameEngine.getCounterClockwiseTargets：从 fromPlayer 下家开始按座次逆时针排列的存活玩家（不含 fromPlayer）
            getCounterClockwiseTargets: (fromPlayer) => {
                const idx = players.findIndex(p => p.id === fromPlayer.id);
                if (idx === -1) return players.filter(p => !p.isDead && p.id !== fromPlayer.id);
                const result = [];
                for (let i = 1; i <= players.length; i++) {
                    const p = players[(idx + i) % players.length];
                    if (!p.isDead && p.id !== fromPlayer.id) result.push(p);
                }
                return result;
            },
            // 模拟 beforeTargeted 时点：有帷幕 + 黑色锦囊 → cancelled
            triggerTiming: vi.fn().mockImplementation(async (timing, ctx) => {
                if (timing !== 'beforeTargeted') return;
                const { target, card } = ctx;
                if (!target || !card) return;
                // 模拟 WeimuSkill.canBeTargetedByCard 逻辑
                const hasWeimu = target.skills && target.skills.includes('帷幕');
                const isTrick = card.type === 'trick' || card.type === 'delayTrick';
                const suit = card.suit;
                const isBlack = suit === 'spade' || suit === 'club';
                if (hasWeimu && isTrick && isBlack) {
                    ctx.cancelled = true;
                    ctx.cancelReason = '目标有帷幕，不能成为黑色锦囊的目标';
                }
            })
        };
        return engine;
    }

    it('黑色南蛮入侵：帷幕玩家不被选为目标（不要求出杀、不受伤害）', async () => {
        const source = makePlayer('p1', { name: '使用者' });
        const weimuPlayer = makePlayer('p2', { name: '贾诩', skills: ['帷幕'] });
        const normalPlayer = makePlayer('p3', { name: '普通玩家' });
        const players = [source, weimuPlayer, normalPlayer];
        const engine = makeAOEEngine(players);

        const { AOETrickSystem } = await import('../../../src/services/AOETrickSystem.js');
        const aoe = new AOETrickSystem(engine);
        const blackCard = makeCard({ key: 'nanman', suit: 'spade', type: 'trick', name: '南蛮入侵' });

        await aoe.executeAOE(source, blackCard, { requireSha: true, damageType: 'normal', cardKey: 'nanman' });

        // 帷幕玩家：不要求出杀
        const shaCalls = engine.executeShaResponse.mock.calls;
        const shaTargets = shaCalls.map(c => c[0]);
        expect(shaTargets).not.toContain(weimuPlayer);
        // 帷幕玩家：不受伤害
        const damageCalls = engine.dealDamageAsync.mock.calls;
        const damageTargets = damageCalls.map(c => c[0]);
        expect(damageTargets).not.toContain(weimuPlayer);
        // 普通玩家：被要求出杀
        expect(shaTargets).toContain(normalPlayer);
    });

    it('黑色万箭齐发：帷幕玩家不被选为目标', async () => {
        const source = makePlayer('p1', { name: '使用者' });
        const weimuPlayer = makePlayer('p2', { name: '贾诩', skills: ['帷幕'] });
        const normalPlayer = makePlayer('p3', { name: '普通玩家' });
        const players = [source, weimuPlayer, normalPlayer];
        const engine = makeAOEEngine(players);

        const { AOETrickSystem } = await import('../../../src/services/AOETrickSystem.js');
        const aoe = new AOETrickSystem(engine);
        const blackCard = makeCard({ key: 'wanjian', suit: 'club', type: 'trick', name: '万箭齐发' });

        await aoe.executeAOE(source, blackCard, { requireShan: true, damageType: 'normal', cardKey: 'wanjian' });

        const shanCalls = engine.executeShanResponse.mock.calls;
        const shanTargets = shanCalls.map(c => c[0]);
        expect(shanTargets).not.toContain(weimuPlayer);

        const damageCalls = engine.dealDamageAsync.mock.calls;
        const damageTargets = damageCalls.map(c => c[0]);
        expect(damageTargets).not.toContain(weimuPlayer);
        expect(shanTargets).toContain(normalPlayer);
    });

    it('红色万箭齐发：帷幕玩家仍被选为目标（帷幕只防黑色）', async () => {
        const source = makePlayer('p1', { name: '使用者' });
        const weimuPlayer = makePlayer('p2', { name: '贾诩', skills: ['帷幕'] });
        const players = [source, weimuPlayer];
        const engine = makeAOEEngine(players);

        const { AOETrickSystem } = await import('../../../src/services/AOETrickSystem.js');
        const aoe = new AOETrickSystem(engine);
        const redCard = makeCard({ key: 'wanjian', suit: 'heart', type: 'trick', name: '万箭齐发' });

        await aoe.executeAOE(source, redCard, { requireShan: true, damageType: 'normal', cardKey: 'wanjian' });

        const shanTargets = engine.executeShanResponse.mock.calls.map(c => c[0]);
        expect(shanTargets).toContain(weimuPlayer);
    });

    it('所有目标都有帷幕时返回 success=false（无可作用目标）', async () => {
        const source = makePlayer('p1', { name: '使用者' });
        const weimuPlayer1 = makePlayer('p2', { name: '贾诩A', skills: ['帷幕'] });
        const weimuPlayer2 = makePlayer('p3', { name: '贾诩B', skills: ['帷幕'] });
        const players = [source, weimuPlayer1, weimuPlayer2];
        const engine = makeAOEEngine(players);

        const { AOETrickSystem } = await import('../../../src/services/AOETrickSystem.js');
        const aoe = new AOETrickSystem(engine);
        const blackCard = makeCard({ key: 'nanman', suit: 'spade', type: 'trick', name: '南蛮入侵' });

        const result = await aoe.executeAOE(source, blackCard, { requireSha: true, damageType: 'normal', cardKey: 'nanman' });

        expect(result.success).toBe(false);
        expect(engine.executeShaResponse).not.toHaveBeenCalled();
        expect(engine.dealDamageAsync).not.toHaveBeenCalled();
    });
});
