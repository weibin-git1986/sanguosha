/**
 * QianxiSkill.test.js
 *
 * 测试 QianxiSkill（潜袭）的完整功能：
 * 1. 构造与元数据
 * 2. onBeforeDamage 时点逻辑
 *    - 触发条件（距离 1 + 有潜袭）
 *    - 询问发动
 *    - 判定：红桃 → 不触发
 *    - 判定：非红桃 → 减 1 maxHp + 设 ctx.skipDamage
 *    - maxHp 最低 1 保护
 * 3. AI 决策
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 beforeDamage 时点触发
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QianxiSkill, QIANXI_META } from '../../../src/skills/skills/QianxiSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES } from '../../../src/skills/BaseSkill.js';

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
        isDead: opts.isDead || false,
        hp: opts.hp ?? 4,
        maxHp: opts.maxHp ?? 4,
        handCards: opts.handCards || [],
        skills: opts.skills || ['潜袭'],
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
        skillMigration: opts.skillMigration || { qianxi: false },
        skillExecutor: opts.skillExecutor || {
            askSkillUse: vi.fn().mockResolvedValue(true)
        },
        calculateDistance: opts.calculateDistance || vi.fn(() => 1),
        performJudge: opts.performJudge || vi.fn().mockResolvedValue(makeCard({ suit: 'spade' })),
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(QIANXI_META, QianxiSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('QianxiSkill - 构造与元数据', () => {
    it('元数据应正确（beforeDamage 时点）', () => {
        expect(QIANXI_META.id).toBe('qianxi');
        expect(QIANXI_META.name).toBe('潜袭');
        expect(QIANXI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(QIANXI_META.type).toBe('active');
        expect(QIANXI_META.triggers).toEqual(['beforeDamage']);
        expect(QIANXI_META.revealBehavior).toBe('prompt');
    });

    it('应继承 ActiveSkill，triggers 包含 beforeDamage', () => {
        const e = makeEngine();
        const skill = new QianxiSkill(QIANXI_META, e);
        expect(skill.id).toBe('qianxi');
        expect(skill.name).toBe('潜袭');
        expect(skill.triggers).toEqual(['beforeDamage']);
    });

    it('应注册到 beforeDamage 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['潜袭'] }), ['qianxi']);
        expect(e.skillRegistry.getSubscribedSkillIds('beforeDamage')).toContain('qianxi');
    });
});

// ==================== 2. onBeforeDamage 触发条件 ====================
describe('QianxiSkill - onBeforeDamage 触发条件', () => {
    let e, source, target;
    beforeEach(() => {
        source = makePlayer('p1', { name: '马岱' });
        target = makePlayer('p2', { name: '对手' });
        e = makeEngine({ players: [source, target] });
    });

    it('source 死亡 → 跳过', async () => {
        source.isDead = true;
        await new QianxiSkill(QIANXI_META, e).onBeforeDamage({ target, source }, source);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('target 死亡 → 跳过', async () => {
        target.isDead = true;
        await new QianxiSkill(QIANXI_META, e).onBeforeDamage({ target, source }, source);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('target 缺失 → 跳过', async () => {
        await new QianxiSkill(QIANXI_META, e).onBeforeDamage({ source }, source);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('距离 !== 1 → 跳过', async () => {
        e.calculateDistance = vi.fn(() => 2);
        await new QianxiSkill(QIANXI_META, e).onBeforeDamage({ target, source }, source);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('距离 === 1 + 都存活 → 询问发动', async () => {
        e.calculateDistance = vi.fn(() => 1);
        await new QianxiSkill(QIANXI_META, e).onBeforeDamage({ target, source }, source);
        expect(e.skillExecutor.askSkillUse).toHaveBeenCalled();
    });
});

// ==================== 3. onBeforeDamage 发动 + 判定结果 ====================
describe('QianxiSkill - onBeforeDamage 发动 + 判定结果', () => {
    let e, source, target;
    beforeEach(() => {
        source = makePlayer('p1', { name: '马岱' });
        target = makePlayer('p2', { name: '对手', hp: 3, maxHp: 4 });
        e = makeEngine({ players: [source, target] });
        e.calculateDistance = vi.fn(() => 1);
    });

    it('玩家取消发动 → 不调 performJudge', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        await new QianxiSkill(QIANXI_META, e).onBeforeDamage({ target, source }, source);
        expect(e.performJudge).not.toHaveBeenCalled();
    });

    it('判定红桃 → 效果不触发，不减 maxHp，不设 skipDamage', async () => {
        e.performJudge = vi.fn().mockResolvedValue(makeCard({ suit: 'heart' }));
        const ctx = { target, source, skipDamage: false };
        await new QianxiSkill(QIANXI_META, e).onBeforeDamage(ctx, source);
        expect(target.maxHp).toBe(4);
        expect(ctx.skipDamage).toBe(false);
    });

    it('判定非红桃 → 减 1 maxHp + 设 ctx.skipDamage=true', async () => {
        e.performJudge = vi.fn().mockResolvedValue(makeCard({ suit: 'spade' }));
        const ctx = { target, source, skipDamage: false };
        await new QianxiSkill(QIANXI_META, e).onBeforeDamage(ctx, source);
        expect(target.maxHp).toBe(3);
        expect(ctx.skipDamage).toBe(true);
        expect(e.emit).toHaveBeenCalledWith('max_hp_change', expect.objectContaining({ reason: 'qianxi' }));
    });

    it('maxHp 最低 1 保护', async () => {
        target.maxHp = 1;
        e.performJudge = vi.fn().mockResolvedValue(makeCard({ suit: 'spade' }));
        const ctx = { target, source, skipDamage: false };
        await new QianxiSkill(QIANXI_META, e).onBeforeDamage(ctx, source);
        expect(target.maxHp).toBe(1);
        expect(ctx.skipDamage).toBe(true);
    });

    it('hp > maxHp 时自动下调 hp', async () => {
        target.maxHp = 4;
        target.hp = 4;
        e.performJudge = vi.fn().mockResolvedValue(makeCard({ suit: 'spade' }));
        const ctx = { target, source, skipDamage: false };
        await new QianxiSkill(QIANXI_META, e).onBeforeDamage(ctx, source);
        expect(target.maxHp).toBe(3);
        expect(target.hp).toBe(3);
    });

    it('判定 suit 为对象 {name:"heart"} → 识别为红桃', async () => {
        e.performJudge = vi.fn().mockResolvedValue(makeCard({ suit: { name: 'heart' } }));
        const ctx = { target, source, skipDamage: false };
        await new QianxiSkill(QIANXI_META, e).onBeforeDamage(ctx, source);
        expect(target.maxHp).toBe(4);
        expect(ctx.skipDamage).toBe(false);
    });
});

// ==================== 4. AI 决策 ====================
describe('QianxiSkill - AI 决策', () => {
    let e, source, target;
    beforeEach(() => {
        source = makePlayer('p1', { name: '马岱' });
        target = makePlayer('p2', { name: '对手' });
        e = makeEngine({ players: [source, target] });
    });

    it('无 target → 不发动', () => {
        const result = new QianxiSkill(QIANXI_META, e).aiShouldActivate(source, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_target');
    });

    it('target.maxHp <= 1 → 不发动', () => {
        target.maxHp = 1;
        const result = new QianxiSkill(QIANXI_META, e).aiShouldActivate(source, { target });
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('target_already_min_hp');
    });

    it('target.maxHp > 2 → 发动', () => {
        target.maxHp = 4;
        const result = new QianxiSkill(QIANXI_META, e).aiShouldActivate(source, { target });
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('high_max_hp_target');
    });

    it('target.maxHp === 2 → 按概率', () => {
        target.maxHp = 2;
        const result = new QianxiSkill(QIANXI_META, e).aiShouldActivate(source, { target });
        expect(['medium_max_hp_target']).toContain(result.reason);
    });
});

// ==================== 5. SkillRegistry 集成 ====================
describe('QianxiSkill - SkillRegistry 集成', () => {
    it('通过 dispatchTiming("beforeDamage") 触发', async () => {
        const source = makePlayer('p1', { name: '马岱' });
        const target = makePlayer('p2', { name: '对手' });
        const e = makeEngine({ players: [source, target] });
        e.skillMigration.qianxi = true;
        e.skillRegistry.attachToPlayer(source, ['qianxi']);
        e.calculateDistance = vi.fn(() => 1);
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        await e.skillRegistry.dispatchTiming('beforeDamage', { target, source, skipDamage: false }, source);
        expect(e.skillExecutor.askSkillUse).toHaveBeenCalled();
    });
});
