/**
 * NiepanSkill.test.js
 *
 * 测试 NiepanSkill（涅槃 - 庞统）的完整功能：
 * 1. 构造与元数据（限定技 + onDyingAskSpecialty 时点）
 * 2. 限定技检查（canUse / markUsed）
 * 3. onDyingAskSpecialty 时点逻辑（濒死时点路由）
 *    - 限制检查：濒死目标是自己 + 未用过涅盘
 *    - 询问 + 弃所有牌（手牌/装备/判定）+ 摸3张 + hp=3 + 翻面 + 重置连环
 *    - log + emit skill_activated
 *    - markUsed (基类 LimitedSkill 维护)
 *    - recordSkillUsed (兼容旧 TurnManager 路径)
 * 4. AI 决策（用户决定：濒死自救 + 未用过涅盘 → 发动）
 * 5. 端到端：通过 dispatchTiming('onDyingAskSpecialty') 触发完整流程
 *
 * 第 8 批（2026-06-11）迁移
 * 旧实现：executeNiepan + OnlineSkillHandler.executeNiepan（将删除）
 * 新实现：NiepanSkill.js + GameEngine.handleDyingAsync 路由
 */

import { describe, it, expect, vi } from 'vitest';
import { NiepanSkill, NIEPAN_META } from '../../../src/skills/skills/NiepanSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead ?? false,
        hp: opts.hp ?? 0,
        maxHp: opts.maxHp ?? 3,
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horsePlus: null, horseMinus: null },
        judgeCards: opts.judgeCards || [],
        faction: opts.faction || 'qun',
        team: opts.team || 'qun',
        role: opts.role || null,
        flipped: opts.flipped ?? true,
        chained: opts.chained ?? true,
        skills: opts.skills || ['涅槃'],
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
        skillMigration: opts.skillMigration || { niepan: true },
        deck: opts.deck || { draw: vi.fn(() => ({ key: 'sha', id: `c${Math.random()}` })) },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        loseCardsFromHandAsync: opts.loseCardsFromHandAsync || vi.fn().mockResolvedValue(undefined),
        // 第 28 批修复（2026-07-09）：新增 drawCardsAsync mock（NiepanSkill 改用统一入口）
        drawCardsAsync: opts.drawCardsAsync || vi.fn().mockImplementation((p, count) => {
            const cards = [];
            for (let i = 0; i < count; i++) {
                cards.push({ key: 'sha', id: `draw_${i}_${Math.random()}` });
            }
            p.handCards.push(...cards);
            return Promise.resolve({ drawn: count, cards, source: 'top', skipped: false });
        }),
        gainCardsToHandAsync: opts.gainCardsToHandAsync || vi.fn().mockImplementation((p, cards) => {
            p.handCards.push(...cards);
            return Promise.resolve();
        }),
        discardCard: opts.discardCard || vi.fn().mockImplementation((p, card) => {
            // 模拟丢弃：装备区
            if (p.equipments) {
                for (const slot of Object.keys(p.equipments)) {
                    if (p.equipments[slot]?.id === card.id) {
                        p.equipments[slot] = null;
                        return Promise.resolve();
                    }
                }
            }
            // 判定区
            if (p.judgeCards) {
                const idx = p.judgeCards.findIndex(c => c.id === card.id);
                if (idx >= 0) {
                    p.judgeCards.splice(idx, 1);
                }
            }
            return Promise.resolve();
        }),
        // 第 19 批（2026-06-12）：flipStateSystem / chainStateSystem mock
        // NiepanSkill 改造后重置连环走 chainStateSystem.unchainPlayerAsync
        // 翻面走 flipStateSystem.unflipPlayerAsync
        // Mock 内部调用 engine.emit 以兼容旧测试断言
        flipStateSystem: opts.flipStateSystem || {
            unflipPlayerAsync: vi.fn().mockImplementation(async (p) => {
                p.flipped = false;
                e.emit('player_flip', { playerId: p.id, flipped: false });
                return { success: true, flipped: false };
            })
        },
        chainStateSystem: opts.chainStateSystem || {
            unchainPlayerAsync: vi.fn().mockImplementation(async (p) => {
                p.chained = false;
                e.emit('player_chained', { playerId: p.id, chained: false });
                return { success: true, chained: false };
            })
        },
        // Bug 12（2026-07-25）：NiepanSkill 改用 heroStateSystem.resetHeroCardAsync 统一入口
        // 内部委托 flipStateSystem.unflipPlayerAsync + chainStateSystem.unchainPlayerAsync
        heroStateSystem: opts.heroStateSystem || {
            resetHeroCardAsync: vi.fn().mockImplementation(async (p, options = {}) => {
                if (!p || p.isDead) return { success: false, flipped: true, chained: true };
                if (p.flipped) await e.flipStateSystem.unflipPlayerAsync(p, options);
                if (p.chained) await e.chainStateSystem.unchainPlayerAsync(p, options);
                return { success: true, flipped: p.flipped, chained: p.chained };
            })
        },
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
        getSkillLimit: vi.fn(() => ({ limit: 1, scope: 'game' })),
        recordSkillUsed: vi.fn(),
        // 第 31 批 P31b（2026-06-15）：HealSystem.healAsync 统一入口
        // Mock 内部调用 e.emit('heal', ...) 兼容旧测试断言（参照 flipStateSystem/chainStateSystem mock 范式）
        healSystem: {
            healAsync: opts.healAsync || vi.fn().mockImplementation(async (target, source, amount, options = {}) => {
                const hpBefore = target.hp;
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
describe('NiepanSkill - 构造与元数据', () => {
    it('构造时设置 triggers=[\'onDyingAskSpecialty\']', () => {
        const e = makeEngine();
        const skill = new NiepanSkill(NIEPAN_META, e);
        expect(skill.triggers).toEqual(['onDyingAskSpecialty']);
    });

    it('是限定技 (SKILL_TYPES.LIMITED)', () => {
        const e = makeEngine();
        const skill = new NiepanSkill(NIEPAN_META, e);
        expect(skill.type).toBe('limited');
    });

    it('元数据 id/name/type/triggers 与中文一致', () => {
        expect(NIEPAN_META.id).toBe('niepan');
        expect(NIEPAN_META.name).toBe('涅槃');
        expect(NIEPAN_META.type).toBe('limited');
        expect(NIEPAN_META.isLimited).toBe(true);
        expect(NIEPAN_META.triggers).toEqual(['onDyingAskSpecialty']);
    });

    it('canUse 初始为 true', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        const skill = new NiepanSkill(NIEPAN_META, e);
        skill.onAttach(player);
        expect(skill.canUse(player)).toBe(true);
    });

    it('markUsed 后 canUse 为 false', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        const skill = new NiepanSkill(NIEPAN_META, e);
        skill.onAttach(player);
        skill.markUsed(player);
        expect(skill.canUse(player)).toBe(false);
    });
});

// ==================== 2. onDyingAskSpecialty 时点逻辑 ====================
describe('NiepanSkill - onDyingAskSpecialty 时点逻辑', () => {
    function setup(overrides = {}) {
        const player = makePlayer('p1', {
            handCards: [makePlayer.id && { key: 'sha', id: 'h1', name: '杀' }, { key: 'shan', id: 'h2', name: '闪' }].filter(Boolean),
            ...overrides.playerOpts
        });
        const engine = makeEngine({
            players: [player],
            getCurrentPlayer: () => player,
            ...overrides.engineOpts
        });
        const skill = attachSkill(player, engine, NiepanSkill, NIEPAN_META);
        return { player, engine, skill };
    }

    it('濒死目标不是自己 → 不发动', async () => {
        const { player, engine, skill } = setup();
        const dyingTarget = makePlayer('p2', { hp: 0 });
        const ctx = { player, currentPlayer: player, dyingTarget, isSelf: false, isNotPlayerTurn: true };
        await skill.onDyingAskSpecialty(ctx, player);
        expect(engine.askSkillUse).not.toHaveBeenCalled();
    });

    it('涅盘已用过（canUse=false）→ 不发动', async () => {
        const { player, engine, skill } = setup();
        skill.markUsed(player);
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskSpecialty(ctx, player);
        expect(engine.askSkillUse).not.toHaveBeenCalled();
    });

    it('濒死目标已回复 → 不发动', async () => {
        const { player, engine, skill } = setup({ playerOpts: { hp: 1 } });
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskSpecialty(ctx, player);
        expect(engine.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消发动 → 不执行后续', async () => {
        const engine = makeEngine();
        engine.askSkillUse = vi.fn().mockResolvedValue(false);
        const player = makePlayer('p1', { handCards: [{ key: 'sha', id: 'h1' }] });
        const skill = attachSkill(player, engine, NiepanSkill, NIEPAN_META);
        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskSpecialty(ctx, player);
        // 没有 skill_activated
        const skillActCalls = engine.emit.mock.calls.filter(c => c[0] === 'skill_activated');
        expect(skillActCalls).toHaveLength(0);
    });

    it('正常发动：弃所有牌 + 摸3张 + hp=3 + 翻面 + 重置连环', async () => {
        const player = makePlayer('p1', {
            hp: 0,
            maxHp: 3,
            handCards: [
                { key: 'sha', id: 'h1', name: '杀' },
                { key: 'shan', id: 'h2', name: '闪' }
            ],
            equipments: { weapon: { key: 'qinggang', id: 'w1', name: '青钢剑' }, armor: null, horsePlus: null, horseMinus: null },
            judgeCards: [{ key: 'lebusishu', id: 'j1', name: '乐不思蜀' }],
            flipped: true,
            chained: true
        });
        const engine = makeEngine({ players: [player], getCurrentPlayer: () => player });
        const skill = attachSkill(player, engine, NiepanSkill, NIEPAN_META);

        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskSpecialty(ctx, player);

        // 弃所有手牌（走统一入口 loseCardsFromHandAsync）
        expect(engine.loseCardsFromHandAsync).toHaveBeenCalledWith(
            player,
            expect.any(Array),
            expect.objectContaining({ reason: 'niepan', destination: 'discard' })
        );
        // 弃装备
        expect(player.equipments.weapon).toBeNull();
        // 弃判定
        expect(player.judgeCards).toHaveLength(0);
        // 摸 3 张
        expect(player.handCards.length).toBeGreaterThanOrEqual(3);
        // hp = 3
        expect(player.hp).toBe(3);
        // 翻面
        expect(player.flipped).toBe(false);
        // 重置连环
        expect(player.chained).toBe(false);
        // emit player_flip
        const flipCalls = engine.emit.mock.calls.filter(c => c[0] === 'player_flip');
        expect(flipCalls).toHaveLength(1);
        // emit player_chained
        const chainCalls = engine.emit.mock.calls.filter(c => c[0] === 'player_chained');
        expect(chainCalls).toHaveLength(1);
        // emit heal
        const healCalls = engine.emit.mock.calls.filter(c => c[0] === 'heal');
        expect(healCalls).toHaveLength(1);
        // emit skill_activated
        const skillActCalls = engine.emit.mock.calls.filter(c => c[0] === 'skill_activated');
        expect(skillActCalls).toHaveLength(1);
        expect(skillActCalls[0][1].result.isLimited).toBe(true);
        // markUsed
        expect(skill.canUse(player)).toBe(false);
        // recordSkillUsed
        expect(engine.recordSkillUsed).toHaveBeenCalledWith('p1', 'niepan', 'game');
        // 暗双将亮将
        expect(engine.checkAndRevealForSkill).toHaveBeenCalledWith(player, '涅槃');
    });

    it('没有装备/判定区时仍正常发动', async () => {
        const player = makePlayer('p1', {
            hp: 0,
            handCards: [{ key: 'sha', id: 'h1', name: '杀' }],
            equipments: { weapon: null, armor: null, horsePlus: null, horseMinus: null },
            judgeCards: [],
            flipped: false,
            chained: false
        });
        const engine = makeEngine({ players: [player] });
        const skill = attachSkill(player, engine, NiepanSkill, NIEPAN_META);

        const ctx = { player, currentPlayer: player, dyingTarget: player, isSelf: true, isNotPlayerTurn: true };
        await skill.onDyingAskSpecialty(ctx, player);

        // 摸 3 张 + hp = 3
        expect(player.hp).toBe(3);
        expect(player.handCards.length).toBe(4); // 弃1+摸3 = 4 (loseCardsFromHandAsync 是 mock，没有真正从数组移除)
    });
});

// ==================== 3. AI 决策 ====================
describe('NiepanSkill - AI 决策', () => {
    function setupAI(playerOpts = {}) {
        const player = makePlayer('p1', { hp: 0, ...playerOpts });
        const engine = makeEngine({ players: [player] });
        const skill = attachSkill(player, engine, NiepanSkill, NIEPAN_META);
        return { player, engine, skill };
    }

    it('濒死目标是自己 + 未用过涅盘 → activate=true', () => {
        const { player, skill } = setupAI();
        const dyingTarget = player;
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('self_rescue_via_niepan');
    });

    it('濒死目标不是自己 → 不发动', () => {
        const { player, skill } = setupAI();
        const dyingTarget = makePlayer('p2', { hp: 0 });
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('not_self_rescue');
    });

    it('已用过涅盘 → 不发动', () => {
        const { player, skill } = setupAI();
        skill.markUsed(player);
        const dyingTarget = player;
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('limited_skill_used');
    });

    it('濒死目标已回复 → 不发动', () => {
        const { player, skill } = setupAI({ hp: 1 });
        const dyingTarget = player;
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_dying_target');
    });
});

// ==================== 4. 端到端：dispatchTiming 集成 ====================
describe('NiepanSkill - 端到端：dispatchTiming("onDyingAskSpecialty") 模拟濒死路由', () => {
    it('hasPlayerSkill → 走新类', async () => {
        const player = makePlayer('p1', {
            hp: 0,
            handCards: [{ key: 'sha', id: 'h1', name: '杀' }],
            flipped: true,
            chained: true
        });
        const engine = makeEngine({ players: [player], getCurrentPlayer: () => player });
        engine.skillRegistry = new SkillRegistry(engine);
        engine.skillRegistry.registerSkillClass(NIEPAN_META, NiepanSkill);
        engine.skillRegistry.attachToPlayer(player, ['niepan']);

        await engine.skillRegistry.dispatchTiming('onDyingAskSpecialty', {
            player,
            currentPlayer: player,
            dyingTarget: player,
            isSelf: true,
            isNotPlayerTurn: true
        }, player);

        // 弃手牌 + 摸3张 + hp=3 + 翻面 + 重置连环
        expect(player.hp).toBe(3);
        expect(player.flipped).toBe(false);
        expect(player.chained).toBe(false);
        expect(engine.loseCardsFromHandAsync).toHaveBeenCalled();
        // 第 28 批修复（2026-07-09）：涅槃摸牌改用 drawCardsAsync 统一入口
        expect(engine.drawCardsAsync).toHaveBeenCalledWith(player, 3, expect.objectContaining({ reason: 'niepan' }));
    });
});
