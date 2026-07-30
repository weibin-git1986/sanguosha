/**
 * LuoyiSkill.test.js
 *
 * 测试 LuoyiSkill（裸衣）的完整功能：
 * 1. 构造与元数据
 * 2. onBeforeDrawPhase 时点逻辑
 *    - 手牌条件检查（杀变体/决斗/AI）
 *    - 询问（复用 askSkillUse）
 *    - 发动效果（4 步：checkAndRevealForSkill / drawCount-1 / setMarker / log+emit）
 *    - 不发动时不动任何状态
 *    - drawCount 最小为 1
 * 3. getDamageBonus 伤害加成
 * 4. aiShouldActivate 完美复刻 AIBrain.decideLuoyi
 * 5. 与 SkillRegistry 集成
 * 6. 端到端：通过 SkillRegistry.dispatchTiming 触发完整流程
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LuoyiSkill, LUOYI_META } from '../../../src/skills/skills/LuoyiSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import {
    SKILL_SOURCES,
    SKILL_TYPES,
    SKILL_BEHAVIORS
} from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead ?? false,
        handCards: opts.handCards || [],
        skills: opts.skills || ['裸衣'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) {
            if (typeof skillId === 'string') {
                return this.skills?.includes(skillId) || this.skills?.some(s => s?.id === skillId || s === skillId);
            }
            return false;
        }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { luoyi: false },
        luoyiPlayers: opts.luoyiPlayers || new Set(),
        skillUsedInGame: new Set(),
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(false),
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(LUOYI_META, LuoyiSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('LuoyiSkill - 构造与元数据', () => {
    it('元数据应正确', () => {
        expect(LUOYI_META.id).toBe('luoyi');
        expect(LUOYI_META.name).toBe('裸衣');
        expect(LUOYI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(LUOYI_META.type).toBe('active');
        // 修复（2026-07-14，Bug 4）：增加 turnEndBefore 时点用于回合结束清除裸衣状态
        expect(LUOYI_META.triggers).toEqual(['beforeDrawPhase', 'turnEndBefore']);
        expect(LUOYI_META.revealBehavior).toBe('auto');
    });

    it('应继承 ActiveSkill（type=active, behavior=active）', () => {
        const e = makeEngine();
        const skill = new LuoyiSkill(LUOYI_META, e);
        expect(skill.type).toBe('active');
        expect(skill.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
    });

    it('triggers 应包含 beforeDrawPhase', () => {
        const e = makeEngine();
        const skill = new LuoyiSkill(LUOYI_META, e);
        expect(skill.triggers).toContain('beforeDrawPhase');
    });
});

// ==================== 2. onBeforeDrawPhase 时点逻辑 ====================
describe('LuoyiSkill - onBeforeDrawPhase 手牌条件', () => {
    let e;
    let skill;
    beforeEach(() => {
        e = makeEngine({ skillMigration: { luoyi: true } });
        skill = e.skillRegistry._createInstance(LUOYI_META);
    });

    it('手牌无杀/决斗且非 AI → 不询问，不发动', async () => {
        const player = makePlayer('p1', { handCards: [makeCard({ key: 'shan' })] });
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        skill = e.skillRegistry.getPlayerSkill(player, 'luoyi');
        const ctx = { player, drawCount: 2 };
        await skill.onBeforeDrawPhase(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(skill.getMarker(player, 'active')).toBeFalsy();
    });

    it('手牌有杀（普通）→ 询问', async () => {
        const player = makePlayer('p1', { handCards: [makeCard({ key: 'sha' })] });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        skill = e.skillRegistry.getPlayerSkill(player, 'luoyi');
        const ctx = { player, drawCount: 2 };
        await skill.onBeforeDrawPhase(ctx, player);
        expect(e.askSkillUse).toHaveBeenCalledWith(player, expect.objectContaining({
            responseType: 'luoyi',
            skillName: '裸衣'
        }));
    });

    it('手牌有火杀 → 询问（变体）', async () => {
        const player = makePlayer('p1', { handCards: [makeCard({ key: 'huosha' })] });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        skill = e.skillRegistry.getPlayerSkill(player, 'luoyi');
        const ctx = { player, drawCount: 2 };
        await skill.onBeforeDrawPhase(ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
    });

    it('手牌有雷杀 → 询问（变体）', async () => {
        const player = makePlayer('p1', { handCards: [makeCard({ key: 'leisha' })] });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        skill = e.skillRegistry.getPlayerSkill(player, 'luoyi');
        const ctx = { player, drawCount: 2 };
        await skill.onBeforeDrawPhase(ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
    });

    it('手牌有冰杀 → 询问（变体）', async () => {
        const player = makePlayer('p1', { handCards: [makeCard({ key: 'bing_sha' })] });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        skill = e.skillRegistry.getPlayerSkill(player, 'luoyi');
        const ctx = { player, drawCount: 2 };
        await skill.onBeforeDrawPhase(ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
    });

    it('手牌有决斗 → 询问', async () => {
        const player = makePlayer('p1', { handCards: [makeCard({ key: 'juedou' })] });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        skill = e.skillRegistry.getPlayerSkill(player, 'luoyi');
        const ctx = { player, drawCount: 2 };
        await skill.onBeforeDrawPhase(ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
    });

    it('AI 玩家无杀/决斗 → 仍会询问（AI 跳过手牌检查）', async () => {
        const player = makePlayer('p1', { isAI: true, handCards: [makeCard({ key: 'shan' })] });
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        skill = e.skillRegistry.getPlayerSkill(player, 'luoyi');
        const ctx = { player, drawCount: 2 };
        await skill.onBeforeDrawPhase(ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
    });

    it('人类玩家无杀/决斗 → 不询问', async () => {
        const player = makePlayer('p1', { isAI: false, handCards: [makeCard({ key: 'shan' })] });
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        skill = e.skillRegistry.getPlayerSkill(player, 'luoyi');
        const ctx = { player, drawCount: 2 };
        await skill.onBeforeDrawPhase(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 3. onBeforeDrawPhase 发动效果 ====================
describe('LuoyiSkill - onBeforeDrawPhase 发动效果', () => {
    let e;
    let skill;
    let ctx;
    let player;
    beforeEach(() => {
        e = makeEngine({ skillMigration: { luoyi: true } });
        player = makePlayer('p1', { handCards: [makeCard({ key: 'sha' })] });
        // 修复（2026-07-25）：通过 attachToPlayer + getPlayerSkill 获取已 attach 的实例
        //   确保 _owner = player，isOwnedBy(phaseCtx.player) 检查才能通过
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        skill = e.skillRegistry.getPlayerSkill(player, 'luoyi');
        ctx = { player, drawCount: 2 };
    });

    it('玩家确认发动 → 4 步效果全执行', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await skill.onBeforeDrawPhase(ctx, player);

        // 3.1 checkAndRevealForSkill
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '裸衣');
        // 3.2 drawCount -1
        expect(ctx.drawCount).toBe(1);
        // 3.3 setMarker('active', true)
        expect(skill.getMarker(player, 'active')).toBe(true);
        // 3.4 log
        expect(e.log).toHaveBeenCalledWith(expect.stringContaining('发动【裸衣】'), 'skill', expect.any(Object));
        // 3.4 emit
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: 'p1',
            skillId: 'luoyi',
            message: expect.stringContaining('裸衣')
        }));
    });

    it('玩家不发动 → 不动任何状态', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await skill.onBeforeDrawPhase(ctx, player);

        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
        expect(ctx.drawCount).toBe(2);
        expect(skill.getMarker(player, 'active')).toBeFalsy();
        expect(e.emit).not.toHaveBeenCalled();
    });

    it('drawCount 最小为 1（即使原 drawCount=2 -1=1）', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        ctx.drawCount = 2;
        await skill.onBeforeDrawPhase(ctx, player);
        expect(ctx.drawCount).toBe(1);
    });

    it('drawCount 原为 1 时减 1 仍为 1（最小 1）', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        ctx.drawCount = 1;
        await skill.onBeforeDrawPhase(ctx, player);
        expect(ctx.drawCount).toBe(1); // 最小 1，不会变成 0
    });

    it('log 内容应包含"少摸一张牌"和"伤害+1"', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await skill.onBeforeDrawPhase(ctx, player);
        const logCall = e.log.mock.calls[0];
        expect(logCall[0]).toContain('少摸一张牌');
        expect(logCall[0]).toContain('伤害+1');
    });

    it('emit 的 message 应与旧逻辑一致', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await skill.onBeforeDrawPhase(ctx, player);
        const emitCall = e.emit.mock.calls.find(c => c[0] === 'skill_activated');
        expect(emitCall[1].message).toBe('裸衣：少摸一张牌，本回合杀/决斗伤害+1');
    });
});

// ==================== 4. getDamageBonus ====================
describe('LuoyiSkill - getDamageBonus 伤害加成', () => {
    let e;
    let skill;
    beforeEach(() => {
        e = makeEngine({ skillMigration: { luoyi: true } });
        skill = e.skillRegistry._createInstance(LUOYI_META);
    });

    it('未发动（无 marker）→ 0', () => {
        const player = makePlayer('p1');
        const target = makePlayer('p2');
        expect(skill.getDamageBonus(player, target, { damageType: 'normal', card: { key: 'sha' } })).toBe(0);
    });

    it('已发动（active=true）且 card=sha → 1', () => {
        const player = makePlayer('p1');
        skill.setMarker(player, 'active', true);
        const target = makePlayer('p2');
        expect(skill.getDamageBonus(player, target, { damageType: 'normal', card: { key: 'sha' } })).toBe(1);
    });

    it('已发动（active=true）且 card=juedou → 1', () => {
        const player = makePlayer('p1');
        skill.setMarker(player, 'active', true);
        const target = makePlayer('p2');
        expect(skill.getDamageBonus(player, target, { damageType: 'normal', card: { key: 'juedou' } })).toBe(1);
    });

    it('已发动（active=true）且 card=huosha → 1（杀变体）', () => {
        const player = makePlayer('p1');
        skill.setMarker(player, 'active', true);
        const target = makePlayer('p2');
        expect(skill.getDamageBonus(player, target, { damageType: 'fire', card: { key: 'huosha' } })).toBe(1);
    });

    it('已发动（active=true）但 card=tao → 0（非杀/决斗）', () => {
        const player = makePlayer('p1');
        skill.setMarker(player, 'active', true);
        const target = makePlayer('p2');
        expect(skill.getDamageBonus(player, target, { damageType: 'normal', card: { key: 'tao' } })).toBe(0);
    });

    it('已发动（active=true）但无 card → 0（无法判断）', () => {
        const player = makePlayer('p1');
        skill.setMarker(player, 'active', true);
        const target = makePlayer('p2');
        expect(skill.getDamageBonus(player, target, { damageType: 'normal' })).toBe(0);
    });

    it('已发动但 active=false → 0', () => {
        const player = makePlayer('p1');
        skill.setMarker(player, 'active', false);
        const target = makePlayer('p2');
        expect(skill.getDamageBonus(player, target, { card: { key: 'sha' } })).toBe(0);
    });
});

// ==================== 5. aiShouldActivate 完美复刻 AIBrain.decideLuoyi ====================
describe('LuoyiSkill - aiShouldActivate 完美复刻 AIBrain.decideLuoyi', () => {
    let e;
    let skill;
    beforeEach(() => {
        e = makeEngine({ skillMigration: { luoyi: true } });
        skill = e.skillRegistry._createInstance(LUOYI_META);
    });

    it('手牌数 < 2 → false, reason=hand_too_small', () => {
        const player = makePlayer('p1', { handCards: [makeCard({ key: 'sha' })] });
        const r = skill.aiShouldActivate(player, {}, {});
        expect(r.activate).toBe(false);
        expect(r.reason).toBe('hand_too_small');
    });

    it('手牌数 = 1 → false（手牌<2）', () => {
        const player = makePlayer('p1', { handCards: [makeCard({ key: 'sha' })] });
        const r = skill.aiShouldActivate(player, {}, {});
        expect(r.activate).toBe(false);
    });

    it('手牌数 = 0 → false', () => {
        const player = makePlayer('p1', { handCards: [] });
        const r = skill.aiShouldActivate(player, {}, {});
        expect(r.activate).toBe(false);
        expect(r.reason).toBe('hand_too_small');
    });

    it('手牌>=2 但无强攻牌 → false, reason=no_strong_attack', () => {
        const player = makePlayer('p1', {
            handCards: [makeCard({ key: 'shan' }), makeCard({ key: 'tao' })]
        });
        const r = skill.aiShouldActivate(player, {}, {});
        expect(r.activate).toBe(false);
        expect(r.reason).toBe('no_strong_attack');
    });

    it('手牌>=2 且有 sha → true, reason=has_strong_attack', () => {
        const player = makePlayer('p1', {
            handCards: [makeCard({ key: 'sha' }), makeCard({ key: 'shan' })]
        });
        const r = skill.aiShouldActivate(player, {}, {});
        expect(r.activate).toBe(true);
        expect(r.reason).toBe('has_strong_attack');
    });

    it('手牌>=2 且有 juedou → true', () => {
        const player = makePlayer('p1', {
            handCards: [makeCard({ key: 'juedou' }), makeCard({ key: 'shan' })]
        });
        const r = skill.aiShouldActivate(player, {}, {});
        expect(r.activate).toBe(true);
    });

    it('手牌>=2 且有 nanman → true', () => {
        const player = makePlayer('p1', {
            handCards: [makeCard({ key: 'nanman' }), makeCard({ key: 'shan' })]
        });
        const r = skill.aiShouldActivate(player, {}, {});
        expect(r.activate).toBe(true);
    });

    it('手牌>=2 有 火杀 → false（旧 AI 决策不识别变体）', () => {
        // 注意：AIBrain.decideLuoyi 的 hasStrongAttack 用 === 比较 'sha'/'juedou'/'nanman'
        // 火杀变体（huosha/leisha/bing_sha）不被识别为强攻牌
        // 这是旧逻辑的边界情况，LuoyiSkill 应保持一致
        const player = makePlayer('p1', {
            handCards: [makeCard({ key: 'huosha' }), makeCard({ key: 'shan' })]
        });
        const r = skill.aiShouldActivate(player, {}, {});
        expect(r.activate).toBe(false);
        expect(r.reason).toBe('no_strong_attack');
    });
});

// ==================== 6. aiSelectTarget ====================
describe('LuoyiSkill - aiSelectTarget', () => {
    it('应返回 null（裸衣无目标，对自身发动）', () => {
        const e = makeEngine();
        const skill = e.skillRegistry._createInstance(LUOYI_META);
        const player = makePlayer('p1');
        const candidates = [makePlayer('p2')];
        expect(skill.aiSelectTarget(player, candidates, {}, {})).toBeNull();
    });
});

// ==================== 7. 与 SkillRegistry 集成 ====================
describe('LuoyiSkill - 与 SkillRegistry 集成', () => {
    it('注册到 SkillRegistry 后 attachToPlayer 应创建 LuoyiSkill 实例', () => {
        const e = makeEngine();
        const player = makePlayer('p1', { skills: ['裸衣'] });
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        expect(player.skillInstances.has('luoyi')).toBe(true);
        const inst = player.skillInstances.get('luoyi');
        expect(inst).toBeInstanceOf(LuoyiSkill);
    });

    it('onAttach 应初始化 markers 命名空间', () => {
        const e = makeEngine();
        const player = makePlayer('p1', { skills: ['裸衣'] });
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        expect(player.markers.luoyi).toBeDefined();
    });

    it('hasPlayerSkill 应能正确查询', () => {
        const e = makeEngine();
        const player = makePlayer('p1', { skills: ['裸衣'] });
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'luoyi')).toBe(true);
    });

    it('dispatchTiming("beforeDrawPhase") 应路由到 LuoyiSkill.onBeforeDrawPhase', async () => {
        const e = makeEngine({ skillMigration: { luoyi: true } });
        const player = makePlayer('p1', { skills: ['裸衣'], handCards: [makeCard({ key: 'sha' })] });
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        e.askSkillUse = vi.fn().mockResolvedValue(true);

        const ctx = { player, drawCount: 2 };
        const results = await e.skillRegistry.dispatchTiming('beforeDrawPhase', ctx, player);

        expect(results).toHaveLength(1);
        expect(results[0].skillId).toBe('luoyi');
        expect(e.askSkillUse).toHaveBeenCalled();
        expect(ctx.drawCount).toBe(1);
    });
});

// ==================== 8. 端到端：完整迁移流程 ====================
describe('LuoyiSkill - 端到端完整流程', () => {
    it('玩家选择发动 → 摸牌-1 + 标记 + 伤害+1 完整链路', async () => {
        const e = makeEngine({ skillMigration: { luoyi: true } });
        const player = makePlayer('p1', { skills: ['裸衣'], handCards: [makeCard({ key: 'sha' })] });
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        e.askSkillUse = vi.fn().mockResolvedValue(true);

        // 1. 摸牌阶段发动
        const ctx = { player, drawCount: 2 };
        await e.skillRegistry.dispatchTiming('beforeDrawPhase', ctx, player);
        expect(ctx.drawCount).toBe(1);

        // 2. 伤害计算（裸衣只对杀/决斗 +1）
        const target = makePlayer('p2');
        const skill = e.skillRegistry.getPlayerSkill(player, 'luoyi');
        const bonus = skill.getDamageBonus(player, target, { damageType: 'normal', card: { key: 'sha' } });
        expect(bonus).toBe(1);
    });

    it('玩家不发动 → 摸牌-2（不触发）+ 伤害+0（无加成）', async () => {
        const e = makeEngine({ skillMigration: { luoyi: true } });
        const player = makePlayer('p1', { skills: ['裸衣'], handCards: [makeCard({ key: 'sha' })] });
        e.skillRegistry.attachToPlayer(player, ['luoyi']);
        e.askSkillUse = vi.fn().mockResolvedValue(false);

        const ctx = { player, drawCount: 2 };
        await e.skillRegistry.dispatchTiming('beforeDrawPhase', ctx, player);
        expect(ctx.drawCount).toBe(2);

        const target = makePlayer('p2');
        const skill = e.skillRegistry.getPlayerSkill(player, 'luoyi');
        const bonus = skill.getDamageBonus(player, target, {});
        expect(bonus).toBe(0);
    });

    it('手牌无杀且非 AI → 整个流程跳过', async () => {
        const e = makeEngine({ skillMigration: { luoyi: true } });
        const player = makePlayer('p1', {
            isAI: false,
            skills: ['裸衣'],
            handCards: [makeCard({ key: 'shan' })]
        });
        e.skillRegistry.attachToPlayer(player, ['luoyi']);

        const ctx = { player, drawCount: 2 };
        await e.skillRegistry.dispatchTiming('beforeDrawPhase', ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(ctx.drawCount).toBe(2);
    });
});
