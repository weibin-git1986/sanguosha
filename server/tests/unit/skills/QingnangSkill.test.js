/**
 * QingnangSkill.test.js
 *
 * 测试 QingnangSkill（青囊）的完整功能：
 * 1. 构造与元数据
 * 2. onActivateSkill 时点逻辑
 *    - ctx.skillId 过滤
 *    - **限一次检查**（已用 → return）
 *    - 询问 + 选手牌 + 选目标
 *    - 弃牌 + 回复 1 点体力
 *    - 暗双将亮将
 *    - log + emit
 * 3. AI 决策（aiShouldActivate / aiSelectCard / aiSelectTarget）
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 dispatchTiming('onActivateSkill') 触发完整流程
 * 6. **非卡牌转换技能**（isConvert=false / canConvert=false / getConvertTo=null）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QingnangSkill, QINGNANG_META } from '../../../src/skills/skills/QingnangSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        toJSON: opts.toJSON || function() { return { key: this.key, name: this.name, id: this.id }; },
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead ?? false,
        hp: opts.hp ?? 4,
        maxHp: opts.maxHp ?? opts.hp ?? 4,
        handCards: opts.handCards || [],
        faction: opts.faction || 'wei',
        team: opts.team || opts.faction || 'wei',
        skills: opts.skills || ['青囊'],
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
        // AI 决策 mock：复用 faction/team 逻辑供 isEnemy/isAlly 调用
        aiBrain: {
            isEnemy: (p1, p2) => p1.faction !== p2.faction || p1.team !== p2.team,
            isTeammate: (p1, p2) => p1.id === p2.id || p1.faction === p2.faction || p1.team === p2.team
        },
        skillMigration: opts.skillMigration || { qingnang: false },
        deck: opts.deck || { draw: vi.fn() },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        TIMEOUT_CONFIG: opts.TIMEOUT_CONFIG || {
            COUNTDOWN_TIMES: { DEFAULT: 15000 },
            RESPONSE_TIMEOUTS: { DEFAULT: 15000 }
        },
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        waitForResponse: vi.fn().mockResolvedValue({}),
        discardCards: opts.discardCards || vi.fn().mockResolvedValue(undefined),
        // 第 24 批修复（2026-07-09）：青囊弃牌改用 loseCardsFromHandAsync 统一入口
        loseCardsFromHandAsync: opts.loseCardsFromHandAsync || vi.fn().mockResolvedValue(undefined),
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
        triggerTiming: vi.fn().mockResolvedValue(undefined),
        triggerTimingSync: vi.fn(),
        // 限一次机制
        skillUsedThisTurn: opts.skillUsedThisTurn || new Map(),
        skillUsedInGame: opts.skillUsedInGame || new Map(),
        getSkillLimit: vi.fn((skillId) => {
            if (skillId === 'qingnang') return { limit: 1, scope: 'turn' };
            return null;
        }),
        getSkillUsedCount: vi.fn((playerId, skillId, scope) => {
            if (scope === 'game') {
                return e.skillUsedInGame.get(`${playerId}:${skillId}`) || 0;
            }
            const m = e.skillUsedThisTurn.get(playerId);
            return (m && m.get(skillId)) || 0;
        }),
        hasUsedSkillThisTurn: vi.fn((playerId, skillId, scope) => {
            if (scope === 'game') {
                return (e.skillUsedInGame.get(`${playerId}:${skillId}`) || 0) > 0;
            }
            const m = e.skillUsedThisTurn.get(playerId);
            return (m && (m.get(skillId) || 0) > 0) || false;
        }),
        recordSkillUsed: vi.fn((playerId, skillId, scope) => {
            if (scope === 'game') {
                e.skillUsedInGame.set(`${playerId}:${skillId}`, (e.skillUsedInGame.get(`${playerId}:${skillId}`) || 0) + 1);
            } else {
                if (!e.skillUsedThisTurn.has(playerId)) e.skillUsedThisTurn.set(playerId, new Map());
                const m = e.skillUsedThisTurn.get(playerId);
                m.set(skillId, (m.get(skillId) || 0) + 1);
            }
        })
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(QINGNANG_META, QingnangSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('QingnangSkill - 构造与元数据', () => {
    it('元数据应正确（onActivateSkill + maxUses=1）', () => {
        expect(QINGNANG_META.id).toBe('qingnang');
        expect(QINGNANG_META.name).toBe('青囊');
        expect(QINGNANG_META.source).toBe(SKILL_SOURCES.HERO);
        expect(QINGNANG_META.type).toBe('active');
        expect(QINGNANG_META.triggers).toEqual(['onActivateSkill']);
        expect(QINGNANG_META.revealBehavior).toBe('prompt');
        expect(QINGNANG_META.maxUses).toBe(1);
    });

    it('应继承 ActiveSkill，triggers 包含 onActivateSkill', () => {
        const e = makeEngine();
        const skill = new QingnangSkill(QINGNANG_META, e);
        expect(skill.id).toBe('qingnang');
        expect(skill.triggers).toEqual(['onActivateSkill']);
    });

    it('应注册到 onActivateSkill 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['青囊'] }), ['qingnang']);
        expect(e.skillRegistry.getSubscribedSkillIds('onActivateSkill')).toContain('qingnang');
    });
});

// ==================== 2. onActivateSkill 时点逻辑 ====================
describe('QingnangSkill - onActivateSkill 时点逻辑', () => {
    let e, player, target, ctx;
    beforeEach(() => {
        const card = makeCard({ key: 'sha', name: '杀', id: 'c1' });
        player = makePlayer('p1', {
            name: '华佗',
            hp: 4,
            handCards: [card],
            faction: 'wei'
        });
        target = makePlayer('p2', {
            name: '曹操',
            hp: 3,
            maxHp: 4,
            handCards: [],
            faction: 'wei'
        });
        e = makeEngine({ players: [player, target] });
        ctx = { player, skillId: 'qingnang', targets: [target], additionalData: {}, sourceCard: card };
    });

    it('ctx.skillId 不是 qingnang → 不处理', async () => {
        ctx.skillId = 'rende';
        await new QingnangSkill(QINGNANG_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家确认发动 + ctx.sourceCard 已有 + ctx.targets 已有 → 询问 + 弃牌 + 回复', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new QingnangSkill(QINGNANG_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
        // 第 24 批修复（2026-07-09）：弃牌改用 loseCardsFromHandAsync 统一入口
        expect(e.loseCardsFromHandAsync).toHaveBeenCalledWith(player, [ctx.sourceCard], expect.objectContaining({ reason: 'qingnang', destination: 'discard' }));
        expect(e.healSystem.healAsync).toHaveBeenCalledWith(target, player, 1, expect.objectContaining({ reason: 'qingnang', skill: 'qingnang' }));
        // 第 24 批（2026-06-12）：recordSkillUsed 由 GameEngine.activateSkill 末尾统一兜底
        // 本类内不调，避免与兜底冲突导致 usedCount 翻倍
    });

    it('玩家取消发动 → 不弃牌不回复', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new QingnangSkill(QINGNANG_META, e).onActivateSkill(ctx, player);
        expect(e.loseCardsFromHandAsync).not.toHaveBeenCalled();
        expect(e.healSystem.healAsync).not.toHaveBeenCalled();
        expect(e.recordSkillUsed).not.toHaveBeenCalled();
    });

    it('**限一次**：本回合已用过 → 直接 return', async () => {
        // 模拟本回合已用过
        e.hasUsedSkillThisTurn = vi.fn().mockReturnValue(true);
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new QingnangSkill(QINGNANG_META, e).onActivateSkill(ctx, player);
        // 已用过时根本不应询问
        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(e.loseCardsFromHandAsync).not.toHaveBeenCalled();
    });

    it('目标体力已满（hp >= maxHp）→ 兜底分支，不弃牌不回复', async () => {
        target.hp = 4;
        target.maxHp = 4;
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new QingnangSkill(QINGNANG_META, e).onActivateSkill(ctx, player);
        expect(e.discardCards).not.toHaveBeenCalled();
        expect(e.healSystem.healAsync).not.toHaveBeenCalled();
    });

    it('没有可回复体力的目标（全部满血）→ 兜底分支 return', async () => {
        // 重置玩家手牌和 target，让 validTargets 为空
        player.handCards = [makeCard({ id: 'c1' })];
        ctx.targets = [];
        ctx.sourceCard = null;
        e.players.forEach(p => { p.hp = p.maxHp; });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.waitForResponse = vi.fn().mockResolvedValue({});
        await new QingnangSkill(QINGNANG_META, e).onActivateSkill(ctx, player);
        // 没有可选目标时直接 return（不弃牌不回复）
        expect(e.loseCardsFromHandAsync).not.toHaveBeenCalled();
    });

    it('P47：发动时不再调用 checkAndRevealForSkill（已由 activateSkill 入口统一处理）', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new QingnangSkill(QINGNANG_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('不发动时不调用暗双将亮将', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new QingnangSkill(QINGNANG_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('发动时输出 log + 设置 ctx.result（带 targetId + healAmount）', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.healSystem.healAsync = vi.fn().mockResolvedValue({ success: true, healed: 1 });
        await new QingnangSkill(QINGNANG_META, e).onActivateSkill(ctx, player);
        expect(e.log).toHaveBeenCalled();
        // P45 修复：不再直接 emit skill_activated，改为设置 ctx.result
        expect(ctx.result).toEqual(expect.objectContaining({
            success: true,
            targetId: 'p2',
            healAmount: 1
        }));
    });
});

// ==================== 3. AI 决策 ====================
describe('QingnangSkill - AI 决策（aiShouldActivate / aiSelectCard / aiSelectTarget）', () => {
    let e, skill;
    beforeEach(() => {
        e = makeEngine();
        skill = new QingnangSkill(QINGNANG_META, e);
    });

    it('aiShouldActivate: 队伍内有伤员 + 有手牌 → 发动', () => {
        const me = makePlayer('p1', {
            handCards: [makeCard()],
            faction: 'wei'
        });
        const injured = makePlayer('p2', {
            hp: 2, maxHp: 4,
            faction: 'wei'
        });
        e.players = [me, injured];
        const result = skill.aiShouldActivate(me, {}, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('can_heal_teammate');
    });

    it('aiShouldActivate: 没人掉血 → 不发动（no_injured_teammate）', () => {
        const me = makePlayer('p1', {
            handCards: [makeCard()],
            faction: 'wei'
        });
        const fullHp = makePlayer('p2', {
            hp: 4, maxHp: 4,
            faction: 'wei'
        });
        e.players = [me, fullHp];
        const result = skill.aiShouldActivate(me, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_injured_teammate');
    });

    it('aiShouldActivate: 没有手牌 → 不发动（no_hand_card）', () => {
        const me = makePlayer('p1', { handCards: [], faction: 'wei' });
        const injured = makePlayer('p2', { hp: 2, maxHp: 4, faction: 'wei' });
        e.players = [me, injured];
        const result = skill.aiShouldActivate(me, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_hand_card');
    });

    it('aiShouldActivate: 本回合已用过 → 不发动（already_used_this_turn）', () => {
        e.hasUsedSkillThisTurn = vi.fn().mockReturnValue(true);
        const me = makePlayer('p1', { handCards: [makeCard()], faction: 'wei' });
        const result = skill.aiShouldActivate(me, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('already_used_this_turn');
    });

    it('aiSelectCard: 选第一张手牌', () => {
        const c1 = makeCard({ id: 'c1' });
        const c2 = makeCard({ id: 'c2' });
        const player = makePlayer('p1', { handCards: [c1, c2] });
        const result = skill.aiSelectCard(player, [c1, c2], {}, {});
        expect(result).toBe(c1);
    });

    it('aiSelectCard: 没有手牌 → 返回 null', () => {
        const player = makePlayer('p1', { handCards: [] });
        const result = skill.aiSelectCard(player, [], {}, {});
        expect(result).toBeNull();
    });

    it('aiSelectTarget: 选 hp 最低的队伍内角色', () => {
        const me = makePlayer('p1', { faction: 'wei' });
        const teammate1 = makePlayer('p2', { hp: 3, maxHp: 4, faction: 'wei' });
        const teammate2 = makePlayer('p3', { hp: 1, maxHp: 4, faction: 'wei' });
        e.players = [me, teammate1, teammate2];
        const result = skill.aiSelectTarget(me, [], {}, {});
        expect(result).toBe(teammate2);
    });

    it('aiSelectTarget: 队伍内无人受伤 → 返回 null', () => {
        const me = makePlayer('p1', { faction: 'wei' });
        const full = makePlayer('p2', { hp: 4, maxHp: 4, faction: 'wei' });
        e.players = [me, full];
        const result = skill.aiSelectTarget(me, [], {}, {});
        expect(result).toBeNull();
    });
});

// ==================== 4. 与 SkillRegistry 集成 ====================
describe('QingnangSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['qingnang']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'qingnang')).toBe(true);
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId=qingnang 触发完整流程', async () => {
        const card = makeCard({ id: 'c1' });
        const player = makePlayer('p1', { name: '华佗', hp: 4, handCards: [card], faction: 'wei' });
        const target = makePlayer('p2', { name: '曹操', hp: 3, maxHp: 4, faction: 'wei' });
        const e = makeEngine({
            players: [player, target],
            skillMigration: { qingnang: true }
        });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['qingnang']);

        const ctx = { player, skillId: 'qingnang', targets: [target], additionalData: {}, sourceCard: card };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.askSkillUse).toHaveBeenCalled();
        // 第 24 批修复（2026-07-09）：弃牌改用 loseCardsFromHandAsync 统一入口
        expect(e.loseCardsFromHandAsync).toHaveBeenCalledWith(player, [card], expect.objectContaining({ reason: 'qingnang', destination: 'discard' }));
        expect(e.healSystem.healAsync).toHaveBeenCalledWith(target, player, 1, expect.objectContaining({ reason: 'qingnang', skill: 'qingnang' }));
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
        // 第 24 批（2026-06-12）：recordSkillUsed 由 GameEngine.activateSkill 末尾统一兜底
        // 端到端测试只验证 skillRegistry.dispatchTiming 内部逻辑，不验证 GameEngine 兜底
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId!=qingnang 不触发', async () => {
        const player = makePlayer('p1');
        const e = makeEngine({ players: [player], skillMigration: { qingnang: true } });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['qingnang']);

        const ctx = { player, skillId: 'rende', targets: [], additionalData: {} };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 5. **非卡牌转换技能**（默认 isConvert=false）==================
describe('QingnangSkill - 非卡牌转换技能（继承 BaseSkill 默认行为）', () => {
    it('isConvert 应为 false（青囊不是卡牌转换技能）', () => {
        const e = makeEngine();
        const skill = new QingnangSkill(QINGNANG_META, e);
        expect(skill.isConvert).toBe(false);
    });

    it('canConvert → 永远 false', () => {
        const e = makeEngine();
        const skill = new QingnangSkill(QINGNANG_META, e);
        expect(skill.canConvert(makeCard({ suit: 'spade' }), {})).toBe(false);
        expect(skill.canConvert(makeCard({ suit: 'heart' }), {})).toBe(false);
    });

    it('getConvertibleCards → 返回空数组', () => {
        const e = makeEngine();
        const skill = new QingnangSkill(QINGNANG_META, e);
        const player = makePlayer('p1', {
            handCards: [makeCard({ suit: 'spade' }), makeCard({ suit: 'heart' })]
        });
        expect(skill.getConvertibleCards(player)).toEqual([]);
    });

    it('getConvertTo → 返回 null', () => {
        const e = makeEngine();
        const skill = new QingnangSkill(QINGNANG_META, e);
        expect(skill.getConvertTo()).toBe(null);
    });
});
