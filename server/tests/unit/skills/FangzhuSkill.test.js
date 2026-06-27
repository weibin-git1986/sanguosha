/**
 * FangzhuSkill.test.js
 *
 * 第 18 批迁移放逐（fangzhu）的综合测试：
 * 1. 构造与元数据
 * 2. onAfterDamage 守卫（玩家死亡/非自己受伤/未发动）
 * 3. 完整发动流程（询问 → 选目标 → 翻面 → 摸 lostHp 张）
 * 4. AI 决策
 * 5. SkillRegistry 集成
 * 6. 时点路由（afterDamage）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FangzhuSkill, FANGZHU_META } from '../../../src/skills/skills/FangzhuSkill.js';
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
        heroKey: opts.heroKey || 'caopi',
        gender: opts.gender || 'male',
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        judgeCards: opts.judgeCards || [],
        skills: opts.skills || ['放逐'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        flipped: opts.flipped ?? false,
        hasSkill(skillName) {
            return this.skills?.includes(skillName);
        }
    };
}

function makeEngine(opts = {}) {
    const players = opts.players || [];
    const e = {
        players,
        skillMigration: opts.skillMigration || { fangzhu: true },
        skillRegistry: null,
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        requestPlayerChoice: opts.requestPlayerChoice || opts.skillExecutor?.requestPlayerChoice || vi.fn().mockResolvedValue({ targetId: null }),
        log: vi.fn(),
        emit: vi.fn(),
        getPlayerLogName: opts.getPlayerLogName || ((p) => `[${p.name}]`),
        checkAndRevealForSkill: vi.fn(),
        drawCardsAsync: opts.drawCardsAsync || vi.fn().mockImplementation(async (player, count) => {
            const drawn = [];
            for (let i = 0; i < count; i++) {
                drawn.push(makeCard({ id: `drawn_${i}` }));
            }
            player.handCards.push(...drawn);
            return { cards: drawn };
        }),
        isTeammate: opts.isTeammate || vi.fn().mockReturnValue(false),
        getPlayer: (id) => players.find(p => p.id === id),
        triggerTiming: vi.fn().mockResolvedValue(undefined),
        _timingHandlers: new Map(),
        registerTimingHandler(name, handler) { this._timingHandlers.set(name, handler); }
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(FANGZHU_META, FangzhuSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('放逐 (fangzhu) - 构造与元数据', () => {
    it('FANGZHU_META 元数据正确（ActiveSkill + afterDamage）', () => {
        expect(FANGZHU_META.id).toBe('fangzhu');
        expect(FANGZHU_META.name).toBe('放逐');
        expect(FANGZHU_META.source).toBe(SKILL_SOURCES.HERO);
        expect(FANGZHU_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(FANGZHU_META.triggers).toEqual(['afterDamage']);
        expect(FANGZHU_META.revealBehavior).toBe('prompt');
        expect(FANGZHU_META.heroId).toBe('caopi');
    });

    it('FangzhuSkill 实例构造正常', () => {
        const e = makeEngine();
        const skill = new FangzhuSkill(FANGZHU_META, e);
        expect(skill.id).toBe('fangzhu');
        expect(skill.engine).toBe(e);
        expect(skill.triggers).toEqual(['afterDamage']);
    });
});

// ==================== 2. onAfterDamage 守卫 ====================
describe('放逐 (fangzhu) - onAfterDamage 守卫', () => {
    it('玩家死亡时跳过', async () => {
        const e = makeEngine();
        const caopi = makePlayer('p1', { hp: 1, maxHp: 4, skills: ['放逐'], role: 'lord' });
        const target = makePlayer('p2');
        e.players.push(caopi, target);
        caopi.isDead = true;

        const skill = new FangzhuSkill(FANGZHU_META, e);
        await skill.onAfterDamage({ target, source: target, damage: 1 }, caopi);

        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('非自己受伤时跳过', async () => {
        const e = makeEngine();
        const caopi = makePlayer('p1', { hp: 1, maxHp: 4, skills: ['放逐'], role: 'lord' });
        const target = makePlayer('p2');
        e.players.push(caopi, target);

        const skill = new FangzhuSkill(FANGZHU_META, e);
        // ctx.target !== caopi
        await skill.onAfterDamage({ target, source: caopi, damage: 1 }, caopi);

        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('无其他存活角色时跳过', async () => {
        const e = makeEngine();
        const caopi = makePlayer('p1', { hp: 1, maxHp: 4, skills: ['放逐'], role: 'lord' });
        e.players.push(caopi);
        // 只有 caopi 自己

        const skill = new FangzhuSkill(FANGZHU_META, e);
        await skill.onAfterDamage({ target: caopi, source: caopi, damage: 1 }, caopi);

        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('未损失体力时跳过（lostHp=0）', async () => {
        const e = makeEngine();
        const caopi = makePlayer('p1', { hp: 4, maxHp: 4, skills: ['放逐'], role: 'lord' });
        const target = makePlayer('p2');
        e.players.push(caopi, target);

        const skill = new FangzhuSkill(FANGZHU_META, e);
        await skill.onAfterDamage({ target: caopi, source: target, damage: 1 }, caopi);

        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('玩家不发动时直接返回（askSkillUse=false）', async () => {
        const e = makeEngine();
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const caopi = makePlayer('p1', { hp: 1, maxHp: 4, skills: ['放逐'], role: 'lord' });
        const target = makePlayer('p2');
        e.players.push(caopi, target);

        const skill = new FangzhuSkill(FANGZHU_META, e);
        await skill.onAfterDamage({ target: caopi, source: target, damage: 1 }, caopi);

        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
        expect(e.requestPlayerChoice).not.toHaveBeenCalled();
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('玩家确认发动但未选目标时返回（requestPlayerChoice=null）', async () => {
        const e = makeEngine();
        // askSkillUse 默认返回 true
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ targetId: null });
        const caopi = makePlayer('p1', { hp: 1, maxHp: 4, skills: ['放逐'], role: 'lord' });
        const target = makePlayer('p2');
        e.players.push(caopi, target);

        const skill = new FangzhuSkill(FANGZHU_META, e);
        await skill.onAfterDamage({ target: caopi, source: target, damage: 1 }, caopi);

        // 已确认发动 → 亮将已调用
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(caopi, '放逐');
        // 但未选目标 → 不翻面不摸牌
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });
});

// ==================== 3. 完整发动流程 ====================
describe('放逐 (fangzhu) - 完整发动流程', () => {
    it('翻面+摸 lostHp 张（默认 AI 选敌）', async () => {
        const caopi = makePlayer('p1', { hp: 1, maxHp: 4, skills: ['放逐'], role: 'lord' });
        const enemy = makePlayer('p2', { role: 'rebel', hp: 3, maxHp: 3 });
        const e = makeEngine({
            requestPlayerChoice: vi.fn().mockResolvedValue({ targetId: 'p2' })
        });
        e.players.push(caopi, enemy);
        // 敌方
        e.isTeammate = vi.fn((a, b) => a === b);

        const skill = new FangzhuSkill(FANGZHU_META, e);
        await skill.onAfterDamage({ target: caopi, source: enemy, damage: 1 }, caopi);

        // 翻面
        expect(enemy.flipped).toBe(true);
        // 摸 lostHp = 4 - 1 = 3 张
        expect(e.drawCardsAsync).toHaveBeenCalledWith(enemy, 3, expect.objectContaining({ reason: 'fangzhu' }));
        // 暗双将
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(caopi, '放逐');
        // 触发 afterFlipOrChain
        expect(e.triggerTiming).toHaveBeenCalledWith('afterFlipOrChain', { affectedPlayerId: 'p2' });
        // emit
        expect(e.emit).toHaveBeenCalledWith('player_flip', expect.objectContaining({ playerId: 'p2', flipped: true }));
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({ skillId: 'fangzhu' }));
    });

    it('cancel / timeout 不选目标时（targetId=null）不翻面', async () => {
        const caopi = makePlayer('p1', { hp: 1, maxHp: 4, skills: ['放逐'], role: 'lord' });
        const enemy = makePlayer('p2', { role: 'rebel' });
        const e = makeEngine({
            requestPlayerChoice: vi.fn().mockResolvedValue({ targetId: null })
        });
        e.players.push(caopi, enemy);

        const skill = new FangzhuSkill(FANGZHU_META, e);
        await skill.onAfterDamage({ target: caopi, source: enemy, damage: 1 }, caopi);

        expect(enemy.flipped).toBe(false);
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('只翻面不重复触发 afterFlipOrChain 多次', async () => {
        const caopi = makePlayer('p1', { hp: 1, maxHp: 4, skills: ['放逐'], role: 'lord' });
        const enemy = makePlayer('p2', { role: 'rebel' });
        const e = makeEngine({
            requestPlayerChoice: vi.fn().mockResolvedValue({ targetId: 'p2' })
        });
        e.players.push(caopi, enemy);

        const skill = new FangzhuSkill(FANGZHU_META, e);
        await skill.onAfterDamage({ target: caopi, source: enemy, damage: 1 }, caopi);

        expect(e.triggerTiming).toHaveBeenCalledTimes(1);
    });
});

// ==================== 4. AI 决策 ====================
describe('放逐 (fangzhu) - AI 决策', () => {
    it('玩家存活且有其他角色时默认发动', () => {
        const e = makeEngine();
        const caopi = makePlayer('p1', { skills: ['放逐'] });
        const enemy = makePlayer('p2');
        e.players.push(caopi, enemy);

        const skill = new FangzhuSkill(FANGZHU_META, e);
        const result = skill.aiShouldActivate(caopi, {}, { players: e.players });
        expect(result.activate).toBe(true);
        expect(result.reason).toContain('fangzhu');
    });

    it('玩家死亡时返回 activate=false', () => {
        const e = makeEngine();
        const caopi = makePlayer('p1', { skills: ['放逐'], isDead: true });
        const enemy = makePlayer('p2');
        e.players.push(caopi, enemy);

        const skill = new FangzhuSkill(FANGZHU_META, e);
        const result = skill.aiShouldActivate(caopi, {}, { players: e.players });
        expect(result.activate).toBe(false);
    });

    it('场上无其他角色时返回 activate=false', () => {
        const e = makeEngine();
        const caopi = makePlayer('p1', { skills: ['放逐'] });
        e.players.push(caopi);

        const skill = new FangzhuSkill(FANGZHU_META, e);
        const result = skill.aiShouldActivate(caopi, {}, { players: e.players });
        expect(result.activate).toBe(false);
    });
});

// ==================== 5. SkillRegistry 集成 ====================
describe('放逐 (fangzhu) - SkillRegistry 集成', () => {
    it('attachToPlayer + hasPlayerSkill 集成', () => {
        const e = makeEngine();
        const caopi = makePlayer('p1', { skills: ['放逐'] });
        e.players.push(caopi);

        e.skillRegistry.attachToPlayer(caopi, ['fangzhu']);
        expect(e.skillRegistry.hasPlayerSkill(caopi, 'fangzhu')).toBe(true);
    });

    it('dispatchTiming("afterDamage") 路由到 onAfterDamage', async () => {
        const e = makeEngine();
        const caopi = makePlayer('p1', { hp: 1, maxHp: 4, skills: ['放逐'], role: 'lord' });
        const enemy = makePlayer('p2', { role: 'rebel' });
        e.players.push(caopi, enemy);
        e.skillRegistry.attachToPlayer(caopi, ['fangzhu']);

        await e.skillRegistry.dispatchTiming('afterDamage', { target: caopi, source: enemy, damage: 1 }, caopi);

        expect(e.askSkillUse).toHaveBeenCalled();
    });
});

// ==================== 6. 时点路由（afterDamage） ====================
describe('放逐 (fangzhu) - 时点路由', () => {
    it('未发动时不调用 drawCardsAsync', async () => {
        const e = makeEngine();
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const caopi = makePlayer('p1', { hp: 1, maxHp: 4, skills: ['放逐'], role: 'lord' });
        const enemy = makePlayer('p2', { role: 'rebel' });
        e.players.push(caopi, enemy);
        e.skillRegistry.attachToPlayer(caopi, ['fangzhu']);

        await e.skillRegistry.dispatchTiming('afterDamage', { target: caopi, source: enemy, damage: 1 }, caopi);

        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('已经迁移路径 + onAfterDamage + skillMigration 守卫', async () => {
        const e = makeEngine({ skillMigration: { fangzhu: true } });
        const caopi = makePlayer('p1', { hp: 1, maxHp: 4, skills: ['放逐'], role: 'lord' });
        const enemy = makePlayer('p2', { role: 'rebel' });
        e.players.push(caopi, enemy);
        e.skillRegistry.attachToPlayer(caopi, ['fangzhu']);

        // 通过 skillRegistry 路由
        await e.skillRegistry.dispatchTiming('afterDamage', { target: caopi, source: enemy, damage: 1 }, caopi);

        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.askSkillUse.mock.calls[0][1].responseType).toBe('fangzhu_ask');
    });
});
