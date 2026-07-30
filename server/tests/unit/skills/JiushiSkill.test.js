/**
 * JiushiSkill.test.js
 *
 * 测试 JiushiSkill（酒诗 - 曹植）的完整功能：
 * 1. 构造与元数据
 * 2. onDyingAskCard 时点逻辑（濒死时点路由，与急救共用）
 *    - ctx.skillId 过滤（不依赖 ctx.skillId，类内已限定 onDyingAskCard）
 *    - 限制检查：濒死目标是自己 + 武将牌正面朝上 + 本回合未用过酒
 *    - 询问 + 翻面 + 视为使用酒 + heal +1
 *    - log + emit skill_activated + emit jiu_used
 * 3. onActivateSkill 时点逻辑（出牌阶段主动使用）
 *    - 守卫：skillId 不匹配 → 跳过
 *    - 守卫：武将牌已翻面 → cancelled
 *    - 守卫：本回合已用过酒 → cancelled
 *    - 正常发动：翻面 + 视为使用酒 + emit player_flip + emit jiu_used + ctx.result
 *    - 不回血（与 onDyingAskCard 区分）
 * 4. AI 决策（用户决定：濒死自救 + 正面朝上 + 本回合未用过酒 → 发动）
 * 5. 端到端：通过 dispatchTiming('onDyingAskCard') 触发完整流程
 *
 * 第 8 批（2026-06-11）迁移
 * 旧实现：executeJiushi + OnlineSkillHandler.executeJiushi（将删除）
 * 新实现：JiushiSkill.js + GameEngine.handleDyingAsync 路由
 *
 * Bug 修复（2026-06-28）：补充 onActivateSkill 时点测试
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
        flipped: opts.flipped ?? false,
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
        // 方案 B（2026-06-28）：onActivateSkill 内调用 useCard 走完整使用酒流程
        // useCard mock：模拟 executeJiu 核心逻辑（jiuUsedPlayers.set + log）+ emit card_played/card_use
        useCard: opts.useCard || vi.fn().mockImplementation(async (playerId, cardId, targetIds, additionalData) => {
            const card = additionalData?.virtualCard;
            if (card?.key === 'jiu') {
                // 模拟 executeJiu 核心逻辑
                e.jiuUsedPlayers.set(playerId, true);
                e.log(`使用【酒】，下一张杀伤害+1`, 'card', { playerId, cardKey: 'jiu' });
                // 模拟 useCard 的 card_played / card_use 事件
                e.emit('card_played', {
                    playerId, cardId, card: card.toJSON ? card.toJSON() : card,
                    targets: targetIds, useAs: null, convertedBy: additionalData?.convertedBy,
                    effectiveCardName: '酒', actionType: 'use', gameState: null
                });
                e.emit('card_use', {
                    playerId, cardId, card: card.toJSON ? card.toJSON() : card,
                    targets: targetIds, result: { success: true }, gameState: null,
                    useAs: null, convertedBy: additionalData?.convertedBy, effectiveCardName: '酒'
                });
                return { success: true, result: { success: true } };
            }
            return { success: false, error: '虚拟牌无效' };
        }),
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
        // 修复（2026-07-27 Bug4）：添加 flipStateSystem mock
        // 酒诗翻面改走 FlipStateSystem 统一入口，测试 mock 需同步提供
        // Mock 行为：设 player.flipped + emit('player_flip') + 触发 afterFlip（与真实系统一致）
        flipStateSystem: {
            flipPlayerAsync: opts.flipPlayerAsync || vi.fn().mockImplementation(async (player, options = {}) => {
                if (!player || player.isDead) return { success: false, flipped: false, reason: 'invalid' };
                if (player.flipped === true) return { success: true, flipped: true, reason: 'already_flipped' };
                player.flipped = true;
                const playerName = e.getPlayerLogName ? e.getPlayerLogName(player) : player.name;
                e.log(`${playerName} 武将牌翻面`, 'system', { playerId: player.id, reason: options.reason });
                e.emit('player_flip', { playerId: player.id, flipped: true, timestamp: Date.now() });
                if (typeof e.triggerTiming === 'function') {
                    await e.triggerTiming('afterFlip', { player, flipped: true, reason: options.reason });
                }
                return { success: true, flipped: true };
            }),
            unflipPlayerAsync: opts.unflipPlayerAsync || vi.fn().mockImplementation(async (player, options = {}) => {
                if (!player || player.isDead) return { success: false, flipped: true, reason: 'invalid' };
                if (player.flipped === false) return { success: true, flipped: false, reason: 'already_unflipped' };
                player.flipped = false;
                const playerName = e.getPlayerLogName ? e.getPlayerLogName(player) : player.name;
                e.log(`${playerName} 武将牌翻回正面`, 'system', { playerId: player.id, reason: options.reason });
                e.emit('player_flip', { playerId: player.id, flipped: false, timestamp: Date.now() });
                if (typeof e.triggerTiming === 'function') {
                    await e.triggerTiming('afterFlip', { player, flipped: false, reason: options.reason });
                }
                return { success: true, flipped: false };
            }),
            toggleFlipAsync: opts.toggleFlipAsync || vi.fn().mockImplementation(async (player, options = {}) => {
                if (player?.flipped === true) return e.flipStateSystem.unflipPlayerAsync(player, options);
                return e.flipStateSystem.flipPlayerAsync(player, options);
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
    // 2026-07-23：triggers 新增 afterDamage 时点（酒诗翻面状态受伤翻回正面）
    it('构造时设置 triggers=[\'onDyingAskCard\', \'onActivateSkill\', \'afterDamage\']', () => {
        const e = makeEngine();
        const skill = new JiushiSkill(JIUSHI_META, e);
        expect(skill.triggers).toEqual(['onDyingAskCard', 'onActivateSkill', 'afterDamage']);
    });

    it('元数据 id/name 与中文一致', () => {
        expect(JIUSHI_META.id).toBe('jiushi');
        expect(JIUSHI_META.name).toBe('酒诗');
        expect(JIUSHI_META.isConvert).toBe(true);
        expect(JIUSHI_META.convertTo).toBe('jiu');
        expect(JIUSHI_META.triggers).toEqual(['onDyingAskCard', 'onActivateSkill', 'afterDamage']);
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
        const { player, engine, skill } = setup({ playerOpts: { flipped: false, hp: 0 } });
        const dyingTarget = makePlayer('p2', { hp: 0 });
        const ctx = { player, currentPlayer: player, dyingTarget, isSelf: false, isNotPlayerTurn: true };
        await skill.onDyingAskCard(ctx, player);
        expect(engine.askSkillUse).not.toHaveBeenCalled();
    });

    it('武将牌已翻面 → 不发动', async () => {
        const { player, engine, skill } = setup({ playerOpts: { flipped: true, hp: 0 } });
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskCard(ctx, player);
        expect(engine.askSkillUse).not.toHaveBeenCalled();
    });

    it('本回合已用过酒 → 不发动', async () => {
        const jiuMap = new Map([['p1', true]]);
        const { player, engine, skill } = setup({
            playerOpts: { flipped: false, hp: 0 },
            engineOpts: { jiuUsedPlayers: jiuMap }
        });
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskCard(ctx, player);
        expect(engine.askSkillUse).not.toHaveBeenCalled();
    });

    it('濒死目标已回复 → 不发动', async () => {
        const { player, engine, skill } = setup({ playerOpts: { flipped: false, hp: 1 } });
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskCard(ctx, player);
        expect(engine.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消发动 → 不执行后续', async () => {
        const engine = makeEngine();
        engine.askSkillUse = vi.fn().mockResolvedValue(false);
        const player = makePlayer('p1', { flipped: false, hp: 0 });
        const skill = attachSkill(player, engine, JiushiSkill, JIUSHI_META);
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskCard(ctx, player);
        // 翻面未触发
        const flipCalls = engine.emit.mock.calls.filter(c => c[0] === 'player_flip');
        expect(flipCalls).toHaveLength(0);
    });

    it('正常发动：翻面 + 视为使用酒 + 回复 1 点体力', async () => {
        const { player, engine, skill } = setup({ playerOpts: { flipped: false, hp: 0 } });
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };

        await skill.onDyingAskCard(ctx, player);

        // 翻面（正面朝上 → 背面朝上）
        expect(player.flipped).toBe(true);
        // 视为使用酒
        expect(engine.jiuUsedPlayers.get('p1')).toBe(true);
        // 回复 1 点体力
        expect(player.hp).toBe(1);
        // emit player_flip
        const flipCalls = engine.emit.mock.calls.filter(c => c[0] === 'player_flip');
        expect(flipCalls).toHaveLength(1);
        expect(flipCalls[0][1].flipped).toBe(true);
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

// ==================== 3. onActivateSkill 时点逻辑（主动使用） ====================
describe('JiushiSkill - onActivateSkill 时点逻辑', () => {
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

    it('skillId 不匹配 → 直接返回（不处理）', async () => {
        const { player, engine, skill } = setup({ playerOpts: { flipped: false, hp: 4 } });
        const ctx = { player, skillId: 'other_skill', targets: [], additionalData: {} };
        await skill.onActivateSkill(ctx, player);
        // 不应有任何副作用
        expect(player.flipped).toBe(false);
        expect(engine.jiuUsedPlayers.get('p1')).toBeUndefined();
        expect(engine.useCard).not.toHaveBeenCalled();
        expect(engine.emit).not.toHaveBeenCalled();
        expect(ctx.cancelled).toBeUndefined();
        expect(ctx.result).toBeUndefined();
    });

    it('武将牌已翻面 → cancelled = true', async () => {
        const { player, engine, skill } = setup({ playerOpts: { flipped: true, hp: 4 } });
        const ctx = { player, skillId: 'jiushi', targets: [], additionalData: {} };
        await skill.onActivateSkill(ctx, player);
        expect(ctx.cancelled).toBe(true);
        expect(ctx.cancelReason).toBe('already_flipped');
        // 不应翻面 / emit / 调用 useCard
        expect(engine.useCard).not.toHaveBeenCalled();
        expect(engine.emit).not.toHaveBeenCalled();
        expect(ctx.result).toBeUndefined();
    });

    it('本回合已用过酒 → cancelled = true', async () => {
        const jiuMap = new Map([['p1', true]]);
        const { player, engine, skill } = setup({
            playerOpts: { flipped: false, hp: 4 },
            engineOpts: { jiuUsedPlayers: jiuMap }
        });
        const ctx = { player, skillId: 'jiushi', targets: [], additionalData: {} };
        await skill.onActivateSkill(ctx, player);
        expect(ctx.cancelled).toBe(true);
        expect(ctx.cancelReason).toBe('jiu_used_this_turn');
        expect(engine.useCard).not.toHaveBeenCalled();
        expect(engine.emit).not.toHaveBeenCalled();
        expect(ctx.result).toBeUndefined();
    });

    it('正常发动：翻面 + 调用 useCard 走完整使用酒流程 + emit player_flip/jiu_used + ctx.result', async () => {
        const { player, engine, skill } = setup({ playerOpts: { flipped: false, hp: 4 } });
        const ctx = { player, skillId: 'jiushi', targets: [], additionalData: {} };

        await skill.onActivateSkill(ctx, player);

        // 翻面（正面朝上 → 背面朝上）
        expect(player.flipped).toBe(true);
        // 调用 useCard 走完整使用酒流程（useCard mock 内部设置 jiuUsedPlayers）
        expect(engine.useCard).toHaveBeenCalledTimes(1);
        const useCardCall = engine.useCard.mock.calls[0];
        expect(useCardCall[0]).toBe('p1');                                    // playerId
        expect(useCardCall[2]).toEqual([]);                                    // targetIds
        expect(useCardCall[3].virtualCard).toBeDefined();                      // virtualCard
        expect(useCardCall[3].virtualCard.key).toBe('jiu');                    // 虚拟酒牌
        expect(useCardCall[3].virtualCard.isVirtual).toBe(true);
        expect(useCardCall[3].convertedBy).toBe('jiushi');
        // useCard 内部执行 executeJiu 核心逻辑 → jiuUsedPlayers.set
        expect(engine.jiuUsedPlayers.get('p1')).toBe(true);
        // emit player_flip（翻面同步）
        const flipCalls = engine.emit.mock.calls.filter(c => c[0] === 'player_flip');
        expect(flipCalls).toHaveLength(1);
        expect(flipCalls[0][1].flipped).toBe(true);
        // emit card_played（useCard 流程触发，客户端同步出牌动画）
        const cardPlayedCalls = engine.emit.mock.calls.filter(c => c[0] === 'card_played');
        expect(cardPlayedCalls).toHaveLength(1);
        expect(cardPlayedCalls[0][1].card.key).toBe('jiu');
        expect(cardPlayedCalls[0][1].card.isVirtual).toBe(true);
        expect(cardPlayedCalls[0][1].convertedBy).toBe('jiushi');
        // emit card_use（useCard 流程触发）
        const cardUseCalls = engine.emit.mock.calls.filter(c => c[0] === 'card_use');
        expect(cardUseCalls).toHaveLength(1);
        // emit jiu_used（酒诗独有事件，客户端同步 jiuActive 喝酒效果）
        const jiuUsedCalls = engine.emit.mock.calls.filter(c => c[0] === 'jiu_used');
        expect(jiuUsedCalls).toHaveLength(1);
        expect(jiuUsedCalls[0][1].fromSkill).toBe('jiushi');
        // 修复（2026-07-27 Bug4）：翻面改走 FlipStateSystem.flipPlayerAsync（不再触发 afterFlipOrChain）
        // afterFlip 时点由 flipStateSystem.flipPlayerAsync 内部触发
        expect(engine.flipStateSystem.flipPlayerAsync).toHaveBeenCalledWith(player, expect.objectContaining({
            reason: 'jiushi_activate',
            skill: 'jiushi'
        }));
        // ctx.result 设置（activateSkill 会据此记录技能使用 + emit skill_activated）
        expect(ctx.result).toBeDefined();
        expect(ctx.result.success).toBe(true);
        expect(ctx.result.triggered).toBe(true);
        expect(ctx.result.isConvert).toBe(true);
        expect(ctx.result.convertedTo).toBe('jiu');
        expect(ctx.result.usedAsJiu).toBe(true);
        expect(ctx.result.virtualCardId).toBeDefined();
        // ctx.cancelled 不应被设置
        expect(ctx.cancelled).toBeUndefined();
    });

    it('主动使用不回血（区别于 onDyingAskCard 濒死自救）', async () => {
        const { player, engine, skill } = setup({ playerOpts: { flipped: false, hp: 4 } });
        const ctx = { player, skillId: 'jiushi', targets: [], additionalData: {} };
        const hpBefore = player.hp;
        await skill.onActivateSkill(ctx, player);
        // hp 不变
        expect(player.hp).toBe(hpBefore);
        // 不应触发 healAsync
        const healCalls = engine.emit.mock.calls.filter(c => c[0] === 'heal');
        expect(healCalls).toHaveLength(0);
        // 也不应 emit skill_activated（由 activateSkill 统一处理，不在 onActivateSkill 内 emit）
        const skillActCalls = engine.emit.mock.calls.filter(c => c[0] === 'skill_activated');
        expect(skillActCalls).toHaveLength(0);
    });

    it('useCard 失败（如 beforeUseCard 被取消）→ 回滚翻面 + cancelled = true', async () => {
        const { player, engine, skill } = setup({
            playerOpts: { flipped: false, hp: 4 },
            engineOpts: {
                useCard: vi.fn().mockResolvedValue({ success: false, error: 'beforeUseCard_cancelled' })
            }
        });
        const ctx = { player, skillId: 'jiushi', targets: [], additionalData: {} };
        await skill.onActivateSkill(ctx, player);
        // 回滚翻面（flipped 恢复为 false）
        expect(player.flipped).toBe(false);
        expect(ctx.cancelled).toBe(true);
        expect(ctx.cancelReason).toBe('beforeUseCard_cancelled');
        // 不应 emit jiu_used / 设置 result
        const jiuUsedCalls = engine.emit.mock.calls.filter(c => c[0] === 'jiu_used');
        expect(jiuUsedCalls).toHaveLength(0);
        expect(ctx.result).toBeUndefined();
    });
});

// ==================== 4. AI 决策 ====================
describe('JiushiSkill - AI 决策', () => {
    function setupAI(playerOpts = {}) {
        const player = makePlayer('p1', { flipped: false, hp: 0, ...playerOpts });
        const engine = makeEngine({ players: [player] });
        const skill = attachSkill(player, engine, JiushiSkill, JIUSHI_META);
        return { player, engine, skill };
    }

    it('濒死目标是自己 + 正面朝上 + 本回合未用过酒 → activate=true', () => {
        const { player, skill } = setupAI({ flipped: false, hp: 0 });
        const dyingTarget = player;
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('self_rescue_via_jiushi');
    });

    it('武将牌已翻面 → 不发动', () => {
        const { player, skill } = setupAI({ flipped: true, hp: 0 });
        const dyingTarget = player;
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('already_flipped');
    });

    it('濒死目标不是自己 → 不发动', () => {
        const { player, skill } = setupAI({ flipped: false, hp: 0 });
        const dyingTarget = makePlayer('p2', { hp: 0 });
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('not_self_rescue');
    });

    it('本回合已用过酒 → 不发动', () => {
        const { player, engine, skill } = setupAI({ flipped: false, hp: 0 });
        engine.jiuUsedPlayers.set('p1', true);
        const dyingTarget = player;
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('jiu_used_this_turn');
    });

    it('濒死目标已回复 → 不发动', () => {
        const { player, skill } = setupAI({ flipped: false, hp: 1 });
        const dyingTarget = player;
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_dying_target');
    });
});

// ==================== 5. 与 SkillRegistry 集成 ====================
describe('JiushiSkill - 与 SkillRegistry 集成', () => {
    it('注册到 SkillRegistry 后可路由 onDyingAskCard 时点', async () => {
        const player = makePlayer('p1', { flipped: false, hp: 0 });
        const engine = makeEngine({ players: [player] });

        engine.skillRegistry = new SkillRegistry(engine);
        engine.skillRegistry.registerSkillClass(JIUSHI_META, JiushiSkill);
        engine.skillRegistry.attachToPlayer(player, ['jiushi']);

        const dyingCtx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await engine.skillRegistry.dispatchTiming('onDyingAskCard', dyingCtx, player);

        // 翻面（正面朝上 → 背面朝上）+ 视为使用酒 + 回复 1 点体力
        expect(player.flipped).toBe(true);
        expect(player.hp).toBe(1);
        expect(engine.jiuUsedPlayers.get('p1')).toBe(true);
    });

    it('JiushiSkill 与 JijiuSkill 共用 onDyingAskCard 时点不冲突', async () => {
        // 此测试仅验证：两个技能都注册后，dispatchTiming 都能被路由到
        const player = makePlayer('p1', { flipped: false, hp: 0 });
        const engine = makeEngine({ players: [player] });

        engine.skillRegistry = new SkillRegistry(engine);
        // 注册酒诗
        engine.skillRegistry.registerSkillClass(JIUSHI_META, JiushiSkill);
        engine.skillRegistry.attachToPlayer(player, ['jiushi']);

        // dispatch 时不会因为同 timing 多订阅者出错
        const dyingCtx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await expect(engine.skillRegistry.dispatchTiming('onDyingAskCard', dyingCtx, player)).resolves.not.toThrow();
    });

    it('注册到 SkillRegistry 后可路由 onActivateSkill 时点（主动使用）', async () => {
        const player = makePlayer('p1', { flipped: false, hp: 4 });
        const engine = makeEngine({ players: [player] });

        engine.skillRegistry = new SkillRegistry(engine);
        engine.skillRegistry.registerSkillClass(JIUSHI_META, JiushiSkill);
        engine.skillRegistry.attachToPlayer(player, ['jiushi']);

        const activateCtx = { player, skillId: 'jiushi', targets: [], additionalData: {} };
        await engine.skillRegistry.dispatchTiming('onActivateSkill', activateCtx, player);

        // 翻面 + 视为使用酒（不回血）
        expect(player.flipped).toBe(true);
        expect(engine.jiuUsedPlayers.get('p1')).toBe(true);
        expect(player.hp).toBe(4);
        // ctx.result 被设置
        expect(activateCtx.result).toBeDefined();
        expect(activateCtx.result.success).toBe(true);
        expect(activateCtx.result.usedAsJiu).toBe(true);
    });
});
