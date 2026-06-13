/**
 * FenchengSkill.test.js
 *
 * 第 18 批迁移焚城（fencheng）的综合测试：
 * 1. 构造与元数据
 * 2. onActivateSkill 守卫（玩家死亡/skillId 错误/phase 错误/限定技已用）
 * 3. 完整发动流程（限定技检查 → 询问 → 标记已用 → 依次处理其他角色）
 * 4. AI 决策
 * 5. SkillRegistry 集成
 * 6. 时点路由（onActivateSkill）
 * 7. P0 BUG 修复验证：旧实现没有 checkSkillLimit 限定技检查
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FenchengSkill, FENCHENG_META } from '../../../src/skills/skills/FenchengSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        type: opts.type || 'basic',
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        toJSON: opts.toJSON || function () {
            return { key: this.key, name: this.name, id: this.id, type: this.type, suit: this.suit, rank: this.rank };
        },
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead || false,
        hp: opts.hp ?? 3,
        maxHp: opts.maxHp ?? 3,
        role: opts.role || 'lord',
        faction: opts.faction || 'wei',
        heroKey: opts.heroKey || 'liru',
        gender: opts.gender || 'male',
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        judgeCards: opts.judgeCards || [],
        skills: opts.skills || ['焚城'],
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
        skillMigration: opts.skillMigration || { fencheng: true },
        skillRegistry: null,
        skillExecutor: opts.skillExecutor || {
            askSkillUse: vi.fn().mockResolvedValue(true),
            requestPlayerChoice: vi.fn().mockResolvedValue({ choice: 'discard' })
        },
        skillLimit: opts.skillLimit || new Map(),
        checkSkillLimit: opts.checkSkillLimit || vi.fn().mockReturnValue({ allowed: true }),
        markSkillLimit: opts.markSkillLimit || vi.fn(),
        log: vi.fn(),
        emit: vi.fn(),
        getPlayerLogName: opts.getPlayerLogName || ((p) => `[${p.name}]`),
        checkAndRevealForSkill: vi.fn(),
        discardCard: opts.discardCard || vi.fn().mockResolvedValue(undefined),
        dealDamageAsync: opts.dealDamageAsync || vi.fn().mockResolvedValue(undefined),
        getPlayer: (id) => players.find(p => p.id === id),
        _timingHandlers: new Map(),
        registerTimingHandler(name, handler) { this._timingHandlers.set(name, handler); }
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(FENCHENG_META, FenchengSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('焚城 (fencheng) - 构造与元数据', () => {
    it('FENCHENG_META 元数据正确（LimitedSkill + onActivateSkill）', () => {
        expect(FENCHENG_META.id).toBe('fencheng');
        expect(FENCHENG_META.name).toBe('焚城');
        expect(FENCHENG_META.source).toBe(SKILL_SOURCES.HERO);
        expect(FENCHENG_META.type).toBe('limited');
        expect(FENCHENG_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(FENCHENG_META.triggers).toEqual(['onActivateSkill']);
        expect(FENCHENG_META.isLimited).toBe(true);
        expect(FENCHENG_META.heroId).toBe('liru');
    });

    it('FenchengSkill 实例构造正常', () => {
        const e = makeEngine();
        const skill = new FenchengSkill(FENCHENG_META, e);
        expect(skill.id).toBe('fencheng');
        expect(skill.engine).toBe(e);
        expect(skill.triggers).toEqual(['onActivateSkill']);
    });
});

// ==================== 2. onActivateSkill 守卫 ====================
describe('焚城 (fencheng) - onActivateSkill 守卫', () => {
    it('李儒死亡时跳过', async () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'], isDead: true });
        const other = makePlayer('p2');
        e.players.push(liru, other);

        const skill = new FenchengSkill(FENCHENG_META, e);
        await skill.onActivateSkill(
            { phase: 'phaseUse', player: liru, skillId: 'fencheng' },
            liru
        );

        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('skillId 不是焚城时跳过', async () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'] });
        const other = makePlayer('p2');
        e.players.push(liru, other);

        const skill = new FenchengSkill(FENCHENG_META, e);
        await skill.onActivateSkill(
            { phase: 'phaseUse', player: liru, skillId: 'kurou' },  // 错误的 skillId
            liru
        );

        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('phase 不是 phaseUse 时跳过', async () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'] });
        const other = makePlayer('p2');
        e.players.push(liru, other);

        const skill = new FenchengSkill(FENCHENG_META, e);
        await skill.onActivateSkill(
            { phase: 'phaseJudge', player: liru, skillId: 'fencheng' },  // 错误的 phase
            liru
        );

        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('ctx.player !== self 时跳过（非自己发动）', async () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'] });
        const other = makePlayer('p2');
        e.players.push(liru, other);

        const skill = new FenchengSkill(FENCHENG_META, e);
        await skill.onActivateSkill(
            { phase: 'phaseUse', player: other, skillId: 'fencheng' },  // 其他玩家
            liru
        );

        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('限定技已用时跳过（P0 BUG 修复验证）', async () => {
        const e = makeEngine();
        e.checkSkillLimit = vi.fn().mockReturnValue({ allowed: false, reason: 'limited_used' });
        const liru = makePlayer('p1', { skills: ['焚城'] });
        const other = makePlayer('p2');
        e.players.push(liru, other);

        const skill = new FenchengSkill(FENCHENG_META, e);
        await skill.onActivateSkill(
            { phase: 'phaseUse', player: liru, skillId: 'fencheng' },
            liru
        );

        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('场上无其他角色时跳过', async () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'] });
        e.players.push(liru);
        // 只有 liru 自己

        const skill = new FenchengSkill(FENCHENG_META, e);
        await skill.onActivateSkill(
            { phase: 'phaseUse', player: liru, skillId: 'fencheng' },
            liru
        );

        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('未发动时直接返回（不标记已用）', async () => {
        const e = makeEngine();
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        const liru = makePlayer('p1', { skills: ['焚城'] });
        const other = makePlayer('p2');
        e.players.push(liru, other);

        const skill = new FenchengSkill(FENCHENG_META, e);
        await skill.onActivateSkill(
            { phase: 'phaseUse', player: liru, skillId: 'fencheng' },
            liru
        );

        expect(e.markSkillLimit).not.toHaveBeenCalled();
        expect(e.dealDamageAsync).not.toHaveBeenCalled();
    });
});

// ==================== 3. 完整发动流程 ====================
describe('焚城 (fencheng) - 完整发动流程', () => {
    it('弃 1 张：X=1，所有其他角色各弃 1 张', async () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'], role: 'lord' });
        const other1 = makePlayer('p2', {
            handCards: [makeCard({ id: 'c1' }), makeCard({ id: 'c2' })],
            role: 'rebel'
        });
        const other2 = makePlayer('p3', {
            handCards: [makeCard({ id: 'c3' })],
            role: 'rebel'
        });
        e.players.push(liru, other1, other2);

        const skill = new FenchengSkill(FENCHENG_META, e);
        const result = await skill.onActivateSkill(
            { phase: 'phaseUse', player: liru, skillId: 'fencheng' },
            liru
        );

        // 标记限定技已用
        expect(e.markSkillLimit).toHaveBeenCalledWith('fencheng', liru.id);
        // 暗双将
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(liru, '焚城');
        // emit
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({ skillId: 'fencheng', result: expect.objectContaining({ limited: true }) }));
        // result
        expect(result.success).toBe(true);
        expect(result.limited).toBe(true);
        expect(result.results).toHaveLength(2);
    });

    it('受 2 点火伤：手牌不够 X 张时受火伤', async () => {
        const e = makeEngine();
        e.skillExecutor.requestPlayerChoice = vi.fn().mockResolvedValue({ choice: 'damage' });
        const liru = makePlayer('p1', { skills: ['焚城'], role: 'lord' });
        const other = makePlayer('p2', {
            handCards: [],  // 0 张
            role: 'rebel'
        });
        e.players.push(liru, other);

        const skill = new FenchengSkill(FENCHENG_META, e);
        await skill.onActivateSkill(
            { phase: 'phaseUse', player: liru, skillId: 'fencheng' },
            liru
        );

        // 受 2 点火焰伤害
        expect(e.dealDamageAsync).toHaveBeenCalledWith(other, liru, 2, 'fire');
    });

    it('弃 X 张或受火伤：玩家主动选', async () => {
        const e = makeEngine();
        e.skillExecutor.requestPlayerChoice = vi.fn()
            .mockResolvedValueOnce({ choice: 'discard' })  // p2 弃
            .mockResolvedValueOnce({ choice: 'damage' });  // p3 受火伤
        const liru = makePlayer('p1', { skills: ['焚城'], role: 'lord' });
        const other1 = makePlayer('p2', {
            handCards: [makeCard({ id: 'c1' }), makeCard({ id: 'c2' })],
            role: 'rebel'
        });
        const other2 = makePlayer('p3', {
            handCards: [makeCard({ id: 'c3' })],
            role: 'rebel'
        });
        e.players.push(liru, other1, other2);

        const skill = new FenchengSkill(FENCHENG_META, e);
        await skill.onActivateSkill(
            { phase: 'phaseUse', player: liru, skillId: 'fencheng' },
            liru
        );

        // p2 弃 1 张
        expect(e.discardCard).toHaveBeenCalled();
        // p3 受火伤
        expect(e.dealDamageAsync).toHaveBeenCalledWith(other2, liru, 2, 'fire');
    });
});

// ==================== 4. AI 决策 ====================
describe('焚城 (fencheng) - AI 决策', () => {
    it('有其他角色时默认发动', () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'] });
        const other = makePlayer('p2');
        e.players.push(liru, other);

        const skill = new FenchengSkill(FENCHENG_META, e);
        const result = skill.aiShouldActivate(liru, {}, { players: e.players });
        expect(result.activate).toBe(true);
        expect(result.reason).toContain('fencheng');
    });

    it('李儒死亡时返回 activate=false', () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'], isDead: true });
        const other = makePlayer('p2');
        e.players.push(liru, other);

        const skill = new FenchengSkill(FENCHENG_META, e);
        const result = skill.aiShouldActivate(liru, {}, { players: e.players });
        expect(result.activate).toBe(false);
    });

    it('场上无其他角色时返回 activate=false', () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'] });
        e.players.push(liru);

        const skill = new FenchengSkill(FENCHENG_META, e);
        const result = skill.aiShouldActivate(liru, {}, { players: e.players });
        expect(result.activate).toBe(false);
    });
});

// ==================== 5. SkillRegistry 集成 ====================
describe('焚城 (fencheng) - SkillRegistry 集成', () => {
    it('attachToPlayer + hasPlayerSkill 集成', () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'] });
        e.players.push(liru);

        e.skillRegistry.attachToPlayer(liru, ['fencheng']);
        expect(e.skillRegistry.hasPlayerSkill(liru, 'fencheng')).toBe(true);
    });

    it('dispatchTiming("onActivateSkill") 路由到 onActivateSkill', async () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'], role: 'lord' });
        const other = makePlayer('p2', { handCards: [makeCard({ id: 'c1' })], role: 'rebel' });
        e.players.push(liru, other);
        e.skillRegistry.attachToPlayer(liru, ['fencheng']);

        await e.skillRegistry.dispatchTiming(
            'onActivateSkill',
            { phase: 'phaseUse', player: liru, skillId: 'fencheng' },
            liru
        );

        expect(e.skillExecutor.askSkillUse).toHaveBeenCalled();
    });
});

// ==================== 6. 时点路由（onActivateSkill） ====================
describe('焚城 (fencheng) - 时点路由', () => {
    it('限定技触发：markSkillLimit + limited: true', async () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'], role: 'lord' });
        const other = makePlayer('p2', { handCards: [makeCard({ id: 'c1' })], role: 'rebel' });
        e.players.push(liru, other);
        e.skillRegistry.attachToPlayer(liru, ['fencheng']);

        await e.skillRegistry.dispatchTiming(
            'onActivateSkill',
            { phase: 'phaseUse', player: liru, skillId: 'fencheng' },
            liru
        );

        expect(e.markSkillLimit).toHaveBeenCalledWith('fencheng', liru.id);
    });
});

// ==================== 7. P0 BUG 修复验证 ====================
describe('焚城 (fencheng) - P0 BUG 修复验证', () => {
    it('checkSkillLimit 必须被调用（旧实现缺失）', async () => {
        const e = makeEngine();
        const liru = makePlayer('p1', { skills: ['焚城'], role: 'lord' });
        const other = makePlayer('p2', { handCards: [makeCard({ id: 'c1' })], role: 'rebel' });
        e.players.push(liru, other);

        const skill = new FenchengSkill(FENCHENG_META, e);
        await skill.onActivateSkill(
            { phase: 'phaseUse', player: liru, skillId: 'fencheng' },
            liru
        );

        // 关键验证：checkSkillLimit 必须被调用
        expect(e.checkSkillLimit).toHaveBeenCalledWith('fencheng', liru.id);
    });

    it('限定技已用时直接返回（不询问）', async () => {
        const e = makeEngine();
        e.checkSkillLimit = vi.fn().mockReturnValue({ allowed: false, reason: 'limited_used' });
        const liru = makePlayer('p1', { skills: ['焚城'], role: 'lord' });
        const other = makePlayer('p2', { handCards: [makeCard({ id: 'c1' })], role: 'rebel' });
        e.players.push(liru, other);

        const skill = new FenchengSkill(FENCHENG_META, e);
        await skill.onActivateSkill(
            { phase: 'phaseUse', player: liru, skillId: 'fencheng' },
            liru
        );

        // 限定技已用：不调用 askSkillUse、不标记、不扣血
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
        expect(e.markSkillLimit).not.toHaveBeenCalled();
        expect(e.dealDamageAsync).not.toHaveBeenCalled();
    });
});
