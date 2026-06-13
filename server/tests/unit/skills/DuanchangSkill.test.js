/**
 * DuanchangSkill.test.js
 *
 * 第 17 批迁移断肠（duanchang）的综合测试：
 * 1. 构造与元数据（LockedSkill + auto reveal）
 * 2. onDeath 守卫（自己死亡/不是自己死亡/killer 死亡）
 * 3. 完整发动流程：自己死亡时击杀者失去所有技能
 * 4. SkillRegistry 集成
 * 5. 死代码 stub
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DuanchangSkill, DUANCHANG_META } from '../../../src/skills/skills/DuanchangSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead || false,
        hp: opts.hp ?? 3,
        maxHp: opts.maxHp ?? 3,
        role: opts.role || 'rebel',
        faction: opts.faction || 'wei',
        heroKey: opts.heroKey || 'caiwenji',
        gender: opts.gender || 'female',
        handCards: opts.handCards || [],
        skills: opts.skills || ['断肠'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillName) {
            return this.skills?.includes(skillName);
        }
    };
}

function makeEngine(opts = {}) {
    const players = opts.players || [];
    const e = {
        players,
        skillMigration: opts.skillMigration || { duanchang: true },
        skillRegistry: null,
        skillExecutor: opts.skillExecutor || {
            askSkillUse: vi.fn().mockResolvedValue(true)
        },
        log: vi.fn(),
        emit: vi.fn(),
        getPlayerLogName: opts.getPlayerLogName || ((p) => `[${p.name}]`),
        revealHiddenSkillIfNeeded: vi.fn(),
        _timingHandlers: new Map(),
        registerTimingHandler(name, handler) { this._timingHandlers.set(name, handler); }
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(DUANCHANG_META, DuanchangSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('断肠 (duanchang) - 构造与元数据', () => {
    it('DUANCHANG_META 元数据正确（LockedSkill + auto + onDeath）', () => {
        expect(DUANCHANG_META.id).toBe('duanchang');
        expect(DUANCHANG_META.name).toBe('断肠');
        expect(DUANCHANG_META.source).toBe(SKILL_SOURCES.HERO);
        expect(DUANCHANG_META.revealBehavior).toBe('auto');
        expect(DUANCHANG_META.triggers).toEqual(['onDeath']);
    });

    it('DuanchangSkill 实例构造正常', () => {
        const e = makeEngine();
        const skill = new DuanchangSkill(DUANCHANG_META, e);
        expect(skill.id).toBe('duanchang');
        expect(skill.type).toBe('locked');
    });
});

// ==================== 2. onDeath 守卫 ====================
describe('断肠 (duanchang) - onDeath 守卫', () => {
    let e, caiwenji, killer;

    beforeEach(() => {
        caiwenji = makePlayer('p1', { name: '蔡文姬', isDead: true, skills: ['断肠'] });
        killer = makePlayer('p2', { name: '凶手', skills: ['反馈', '刚烈'] });
        e = makeEngine({ players: [caiwenji, killer] });
        e.skillRegistry.attachToPlayer(caiwenji, ['duanchang']);
    });

    it('非自己死亡不触发', async () => {
        // 其他玩家死亡
        killer.isDead = true;
        await e.skillRegistry.dispatchTiming('onDeath', { player: killer, killer: caiwenji }, caiwenji);
        // caiwenji.skills 仍存在（自己没死，无断肠）
        expect(caiwenji.lostAllSkills).toBeUndefined();
    });

    it('无 killer 不触发', async () => {
        await e.skillRegistry.dispatchTiming('onDeath', { player: caiwenji, killer: null }, caiwenji);
        expect(killer.lostAllSkills).toBeUndefined();
    });

    it('killer 已死亡不触发', async () => {
        killer.isDead = true;
        await e.skillRegistry.dispatchTiming('onDeath', { player: caiwenji, killer }, caiwenji);
        expect(killer.lostAllSkills).toBeUndefined();
    });

    it('无 断肠 技能不触发', async () => {
        caiwenji.skills = [];
        await e.skillRegistry.dispatchTiming('onDeath', { player: caiwenji, killer }, caiwenji);
        expect(killer.lostAllSkills).toBeUndefined();
    });
});

// ==================== 3. 完整发动流程 ====================
describe('断肠 (duanchang) - 完整发动流程', () => {
    it('自己死亡时击杀者失去所有武将技能', async () => {
        const caiwenji = makePlayer('p1', { name: '蔡文姬', isDead: true, skills: ['断肠'] });
        const killer = makePlayer('p2', { name: '凶手', skills: ['反馈', '刚烈', '马术'] });
        const e = makeEngine({ players: [caiwenji, killer] });
        e.skillRegistry.attachToPlayer(caiwenji, ['duanchang']);

        await e.skillRegistry.dispatchTiming('onDeath', { player: caiwenji, killer }, caiwenji);

        // 凶手失去所有武将技能
        expect(killer.skills).toEqual([]);
        expect(killer.lostAllSkills).toBe(true);
        // 暗双将亮将
        expect(e.revealHiddenSkillIfNeeded).toHaveBeenCalledWith(caiwenji, '断肠');
        // 事件
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: caiwenji.id,
            skillId: 'duanchang',
            targets: [killer.id]
        }));
    });

    it('AI 决策：锁定技自动发动', () => {
        const e = makeEngine();
        const skill = new DuanchangSkill(DUANCHANG_META, e);
        const player = makePlayer('p1', { isDead: true });
        const result = skill.aiShouldActivate(player, {}, { players: [player] });
        // 锁定技默认 activate=true
        expect(result.activate).toBe(true);
    });
});

// ==================== 4. SkillRegistry 集成 ====================
describe('断肠 (duanchang) - SkillRegistry 集成', () => {
    it('通过 attachToPlayer 挂载到玩家', () => {
        const e = makeEngine();
        const caiwenji = makePlayer('p1', { name: '蔡文姬' });
        e.skillRegistry.attachToPlayer(caiwenji, ['duanchang']);
        expect(e.skillRegistry.hasPlayerSkill(caiwenji, 'duanchang')).toBe(true);
    });

    it('dispatchTiming 调用 DuanchangSkill.onDeath', async () => {
        const caiwenji = makePlayer('p1', { name: '蔡文姬', isDead: true, skills: ['断肠'] });
        const killer = makePlayer('p2', { name: '凶手' });
        const e = makeEngine({ players: [caiwenji, killer] });
        e.skillRegistry.attachToPlayer(caiwenji, ['duanchang']);
        const instance = e.skillRegistry.getPlayerSkill(caiwenji, 'duanchang');
        const spy = vi.spyOn(instance, 'onDeath');
        await e.skillRegistry.dispatchTiming('onDeath', { player: caiwenji, killer }, caiwenji);
        expect(spy).toHaveBeenCalled();
    });
});

// ==================== 5. 死代码 stub ====================
describe('断肠 (duanchang) - 死代码 stub', () => {
    it('SkillExecutor.executeDuanchang 不再存在', async () => {
        const SkillExecutorModule = await import('../../../src/services/SkillExecutor.js');
        const SkillExecutor = SkillExecutorModule.SkillExecutor;
        const executor = new SkillExecutor({});
        expect(typeof executor.executeDuanchang).toBe('undefined');
    });
});
