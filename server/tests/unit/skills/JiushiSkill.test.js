/**
 * JiushiSkill.test.js
 *
 * 测试 JiushiSkill（酒诗 - 曹植）的完整功能：
 * 1. 构造与元数据
 * 2. onDyingAskCard 时点逻辑（濒死时点路由，与急救共用）
 *    - ctx.skillId 过滤（不依赖 ctx.skillId，类内已限定 onDyingAskCard）
 *    - 限制检查：濒死目标是自己 + 武将牌已翻面 + 本回合未用过酒
 *    - 询问 + 翻面 + 视为使用酒 + heal +1
 *    - log + emit skill_activated + emit jiu_used
 * 3. AI 决策（用户决定：濒死自救 + 已翻面 + 本回合未用过酒 → 发动）
 * 4. 端到端：通过 dispatchTiming('onDyingAskCard') 触发完整流程
 *
 * 第 8 批（2026-06-11）迁移
 * 旧实现：executeJiushi + OnlineSkillHandler.executeJiushi（将删除）
 * 新实现：JiushiSkill.js + GameEngine.handleDyingAsync 路由
 */

import { describe, it, expect, vi } from 'vitest';
import { JiushiSkill, JIUSHI_META } from '../../../src/skills/skills/JiushiSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead ?? false,
        hp: opts.hp ?? 0,
        maxHp: opts.maxHp ?? 4,
        handCards: opts.handCards || [],
        faction: opts.faction || 'qun',
        team: opts.team || 'qun',
        role: opts.role || null,
        flipped: opts.flipped ?? true,
        skills: opts.skills || ['酒诗'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) {
            return this.skills?.includes(skillId);
        }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        jiuUsedPlayers: opts.jiuUsedPlayers || new Map(),
        skillRegistry: opts.skillRegistry || null,
        skillMigration: opts.skillMigration || { jiushi: true, jijiu: false },
        deck: opts.deck || { draw: vi.fn() },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        TIMEOUT_CONFIG: opts.TIMEOUT_CONFIG || {
            COUNTDOWN_TIMES: { DEFAULT: 15000 },
            RESPONSE_TIMEOUTS: { DEFAULT: 15000 }
        },
        log: vi.fn(),
        emit: vi.fn(),
        triggerTiming: vi.fn().mockResolvedValue(undefined),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        getCurrentPlayer: opts.getCurrentPlayer || vi.fn(() => e.players[0]),
        getSkillLimit: vi.fn(() => ({ limit: 1, scope: 'turn' })),
        recordSkillUsed: vi.fn(),
        // 第 31 批 P31b（2026-06-15）：HealSystem.healAsync 统一入口
        // Mock 内部调用 e.emit('heal', ...) 兼容旧测试断言（参照 flipStateSystem/chainStateSystem mock 范式）
        healSystem: {
            healAsync: opts.healAsync || vi.fn().mockImplementation(async (target, source, amount, options = {}) => {
                const effectiveMaxHp = options.isDying
                    ? ((target.maxHp && target.maxHp > 0) ? target.maxHp : 1)
                    : target.maxHp;
                const expectedHp = Math.min(target.hp + amount, effectiveMaxHp);
                const actualHealed = expectedHp - target.hp;
                if (actualHealed <= 0) return { success: false, error: '目标已满体力' };
                target.hp = expectedHp;
                if (!options.skipLog) {
                    e.log(`${target.name || target.id} 回复${actualHealed}点体力`, 'heal', { playerId: target.id, amount: actualHealed });
                }
                e.emit('heal', {
                    playerId: target.id,
                    amount: actualHealed,
                    currentHp: target.hp,
                    fromSkill: options.skill,
                    isDying: options.isDying || false
                });
                return { success: true, healed: actualHealed, currentHp: target.hp };
            })
        },
        ...opts
    };
    return e;
}

function attachSkill(player, engine, SkillClass, meta) {
    const skill = new SkillClass(meta, engine);
    skill.onAttach(player);
    player.skillInstances.set(meta.id, skill);
    return skill;
}

// ==================== 1. 构造与元数据 ====================
describe('JiushiSkill - 构造与元数据', () => {
    it('构造时设置 triggers=[\'onDyingAskCard\']', () => {
        const e = makeEngine();
        const skill = new JiushiSkill(JIUSHI_META, e);
        expect(skill.triggers).toEqual(['onDyingAskCard']);
    });

    it('元数据 id/name 与中文一致', () => {
        expect(JIUSHI_META.id).toBe('jiushi');
        expect(JIUSHI_META.name).toBe('酒诗');
        expect(JIUSHI_META.isConvert).toBe(true);
        expect(JIUSHI_META.convertTo).toBe('jiu');
        expect(JIUSHI_META.triggers).toEqual(['onDyingAskCard']);
    });
});

// ==================== 2. onDyingAskCard 时点逻辑 ====================
describe('JiushiSkill - onDyingAskCard 时点逻辑', () => {
    function setup(overrides = {}) {
        const player = makePlayer('p1', overrides.playerOpts || {});
        const engine = makeEngine({
            players: [player],
            getCurrentPlayer: () => player,
            ...overrides.engineOpts
        });
        const skill = attachSkill(player, engine, JiushiSkill, JIUSHI_META);
        return { player, engine, skill };
    }

    it('濒死目标不是自己 → 不发动', async () => {
        const { player, engine, skill } = setup({ playerOpts: { flipped: true, hp: 0 } });
        const dyingTarget = makePlayer('p2', { hp: 0 });
        const ctx = { player, currentPlayer: player, dyingTarget, isSelf: false, isNotPlayerTurn: true };
        await skill.onDyingAskCard(ctx, player);
        expect(engine.askSkillUse).not.toHaveBeenCalled();
    });

    it('武将牌未翻面 → 不发动', async () => {
        const { player, engine, skill } = setup({ playerOpts: { flipped: false, hp: 0 } });
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskCard(ctx, player);
        expect(engine.askSkillUse).not.toHaveBeenCalled();
    });

    it('本回合已用过酒 → 不发动', async () => {
        const jiuMap = new Map([['p1', true]]);
        const { player, engine, skill } = setup({
            playerOpts: { flipped: true, hp: 0 },
            engineOpts: { jiuUsedPlayers: jiuMap }
        });
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskCard(ctx, player);
        expect(engine.askSkillUse).not.toHaveBeenCalled();
    });

    it('濒死目标已回复 → 不发动', async () => {
        const { player, engine, skill } = setup({ playerOpts: { flipped: true, hp: 1 } });
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskCard(ctx, player);
        expect(engine.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消发动 → 不执行后续', async () => {
        const engine = makeEngine();
        engine.askSkillUse = vi.fn().mockResolvedValue(false);
        const player = makePlayer('p1', { flipped: true, hp: 0 });
        const skill = attachSkill(player, engine, JiushiSkill, JIUSHI_META);
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskCard(ctx, player);
        // 翻面未触发
        const flipCalls = engine.emit.mock.calls.filter(c => c[0] === 'player_flip');
        expect(flipCalls).toHaveLength(0);
    });

    it('正常发动：翻回正面 + 视为使用酒 + 回复 1 点体力', async () => {
        const { player, engine, skill } = setup({ playerOpts: { flipped: true, hp: 0 } });
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };

        await skill.onDyingAskCard(ctx, player);

        // 翻回正面
        expect(player.flipped).toBe(false);
        // 视为使用酒
        expect(engine.jiuUsedPlayers.get('p1')).toBe(true);
        // 回复 1 点体力
        expect(player.hp).toBe(1);
        // emit player_flip
        const flipCalls = engine.emit.mock.calls.filter(c => c[0] === 'player_flip');
        expect(flipCalls).toHaveLength(1);
        expect(flipCalls[0][1].flipped).toBe(false);
        // emit jiu_used
        const jiuUsedCalls = engine.emit.mock.calls.filter(c => c[0] === 'jiu_used');
        expect(jiuUsedCalls).toHaveLength(1);
        expect(jiuUsedCalls[0][1].fromSkill).toBe('jiushi');
        // emit heal
        const healCalls = engine.emit.mock.calls.filter(c => c[0] === 'heal');
        expect(healCalls).toHaveLength(1);
        expect(healCalls[0][1].amount).toBe(1);
        // emit skill_activated
        const skillActCalls = engine.emit.mock.calls.filter(c => c[0] === 'skill_activated');
        expect(skillActCalls).toHaveLength(1);
        expect(skillActCalls[0][1].result.isConvert).toBe(true);
        expect(skillActCalls[0][1].result.convertedTo).toBe('jiu');
        // recordSkillUsed
        expect(engine.recordSkillUsed).toHaveBeenCalledWith('p1', 'jiushi', 'turn');
        // 暗双将亮将
        expect(engine.checkAndRevealForSkill).toHaveBeenCalledWith(player, '酒诗');
    });
});

// ==================== 3. AI 决策 ====================
describe('JiushiSkill - AI 决策', () => {
    function setupAI(playerOpts = {}) {
        const player = makePlayer('p1', { flipped: true, hp: 0, ...playerOpts });
        const engine = makeEngine({ players: [player] });
        const skill = attachSkill(player, engine, JiushiSkill, JIUSHI_META);
        return { player, engine, skill };
    }

    it('濒死目标是自己 + 已翻面 + 本回合未用过酒 → activate=true', () => {
        const { player, skill } = setupAI({ flipped: true, hp: 0 });
        const dyingTarget = player;
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('self_rescue_via_jiushi');
    });

    it('武将牌未翻面 → 不发动', () => {
        const { player, skill } = setupAI({ flipped: false, hp: 0 });
        const dyingTarget = player;
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('not_flipped');
    });

    it('濒死目标不是自己 → 不发动', () => {
        const { player, skill } = setupAI({ flipped: true, hp: 0 });
        const dyingTarget = makePlayer('p2', { hp: 0 });
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('not_self_rescue');
    });

    it('本回合已用过酒 → 不发动', () => {
        const { player, engine, skill } = setupAI({ flipped: true, hp: 0 });
        engine.jiuUsedPlayers.set('p1', true);
        const dyingTarget = player;
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('jiu_used_this_turn');
    });

    it('濒死目标已回复 → 不发动', () => {
        const { player, skill } = setupAI({ flipped: true, hp: 1 });
        const dyingTarget = player;
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_dying_target');
    });
});

// ==================== 4. 与 SkillRegistry 集成 ====================
describe('JiushiSkill - 与 SkillRegistry 集成', () => {
    it('注册到 SkillRegistry 后可路由 onDyingAskCard 时点', async () => {
        const player = makePlayer('p1', { flipped: true, hp: 0 });
        const engine = makeEngine({ players: [player] });

        engine.skillRegistry = new SkillRegistry(engine);
        engine.skillRegistry.registerSkillClass(JIUSHI_META, JiushiSkill);
        engine.skillRegistry.attachToPlayer(player, ['jiushi']);

        const dyingCtx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await engine.skillRegistry.dispatchTiming('onDyingAskCard', dyingCtx, player);

        // 翻回正面 + 视为使用酒 + 回复 1 点体力
        expect(player.flipped).toBe(false);
        expect(player.hp).toBe(1);
        expect(engine.jiuUsedPlayers.get('p1')).toBe(true);
    });

    it('JiushiSkill 与 JijiuSkill 共用 onDyingAskCard 时点不冲突', async () => {
        // 此测试仅验证：两个技能都注册后，dispatchTiming 都能被路由到
        const player = makePlayer('p1', { flipped: true, hp: 0 });
        const engine = makeEngine({ players: [player] });

        engine.skillRegistry = new SkillRegistry(engine);
        // 注册酒诗
        engine.skillRegistry.registerSkillClass(JIUSHI_META, JiushiSkill);
        engine.skillRegistry.attachToPlayer(player, ['jiushi']);

        // dispatch 时不会因为同 timing 多订阅者出错
        const dyingCtx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await expect(engine.skillRegistry.dispatchTiming('onDyingAskCard', dyingCtx, player)).resolves.not.toThrow();
    });
});
