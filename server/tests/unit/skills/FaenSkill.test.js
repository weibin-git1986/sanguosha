/**
 * FaenSkill.test.js
 *
 * 第 19 批（2026-06-12）：法恩时点分离 — 改测 afterFlip + afterChain
 * 第 18 批：法恩初始迁移
 *
 * 测试覆盖：
 * 1. 构造与元数据
 * 2. onAfterFlip 守卫（玩家死亡/affected 死亡/未发动）
 * 3. onAfterChain 守卫
 * 4. 完整发动流程（翻面+横置）
 * 5. AI 决策
 * 6. SkillRegistry 集成
 * 7. 时点路由（afterFlip / afterChain）
 * 8. 验证：不再监听 afterFlipOrChain / afterUnchain
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FaenSkill, FAEN_META } from '../../../src/skills/skills/FaenSkill.js';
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
        heroKey: opts.heroKey || 'chenqun',
        gender: opts.gender || 'male',
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        judgeCards: opts.judgeCards || [],
        skills: opts.skills || ['法恩'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        flipped: opts.flipped ?? false,
        chained: opts.chained ?? false,
        hasSkill(skillName) {
            return this.skills?.includes(skillName);
        }
    };
}

function makeEngine(opts = {}) {
    const players = opts.players || [];
    const e = {
        players,
        skillMigration: opts.skillMigration || { faen: true },
        skillRegistry: null,
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        log: vi.fn(),
        emit: vi.fn(),
        getPlayerLogName: opts.getPlayerLogName || ((p) => `[${p.name}]`),
        checkAndRevealForSkill: vi.fn(),
        drawCardsAsync: opts.drawCardsAsync || vi.fn().mockImplementation(async (player, count) => {
            const drawn = [makeCard({ id: 'drawn1' })];
            player.handCards.push(...drawn);
            return { cards: drawn };
        }),
        getPlayer: (id) => players.find(p => p.id === id),
        _timingHandlers: new Map(),
        registerTimingHandler(name, handler) { this._timingHandlers.set(name, handler); }
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(FAEN_META, FaenSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('法恩 (faen) - 构造与元数据', () => {
    it('FAEN_META 元数据正确（ActiveSkill + afterFlip + afterChain）', () => {
        expect(FAEN_META.id).toBe('faen');
        expect(FAEN_META.name).toBe('法恩');
        expect(FAEN_META.source).toBe(SKILL_SOURCES.HERO);
        expect(FAEN_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        // 第 19 批：分离时点
        expect(FAEN_META.triggers).toEqual(['afterFlip', 'afterChain']);
        expect(FAEN_META.revealBehavior).toBe('prompt');
        expect(FAEN_META.heroId).toBe('chenqun');
    });

    it('FaenSkill 实例构造正常', () => {
        const e = makeEngine();
        const skill = new FaenSkill(FAEN_META, e);
        expect(skill.id).toBe('faen');
        expect(skill.engine).toBe(e);
        expect(skill.triggers).toEqual(['afterFlip', 'afterChain']);
    });
});

// ==================== 2. onAfterFlip 守卫 ====================
describe('法恩 (faen) - onAfterFlip 守卫', () => {
    it('ctx.player 死亡时跳过', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        const other = makePlayer('p2', { isDead: true });
        e.players.push(chenqun, other);

        const skill = new FaenSkill(FAEN_META, e);
        const result = await skill.onAfterFlip({ player: other, flipped: true }, chenqun);

        expect(result).toBeNull();
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('陈群死亡时跳过', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'], isDead: true });
        const other = makePlayer('p2');
        e.players.push(chenqun, other);

        const skill = new FaenSkill(FAEN_META, e);
        await skill.onAfterFlip({ player: other, flipped: true }, chenqun);

        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('未发动时直接返回', async () => {
        const e = makeEngine();
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        const other = makePlayer('p2');
        e.players.push(chenqun, other);

        const skill = new FaenSkill(FAEN_META, e);
        await skill.onAfterFlip({ player: other, flipped: true }, chenqun);

        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });
});

// ==================== 3. onAfterChain 守卫 ====================
describe('法恩 (faen) - onAfterChain 守卫', () => {
    it('ctx.player 死亡时跳过', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        const other = makePlayer('p2', { isDead: true });
        e.players.push(chenqun, other);

        const skill = new FaenSkill(FAEN_META, e);
        const result = await skill.onAfterChain({ player: other, chained: true }, chenqun);

        expect(result).toBeNull();
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('陈群死亡时跳过', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'], isDead: true });
        const other = makePlayer('p2');
        e.players.push(chenqun, other);

        const skill = new FaenSkill(FAEN_META, e);
        await skill.onAfterChain({ player: other, chained: true }, chenqun);

        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('未发动时直接返回', async () => {
        const e = makeEngine();
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        const other = makePlayer('p2');
        e.players.push(chenqun, other);

        const skill = new FaenSkill(FAEN_META, e);
        await skill.onAfterChain({ player: other, chained: true }, chenqun);

        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });
});

// ==================== 4. 完整发动流程 ====================
describe('法恩 (faen) - 完整发动流程（翻面 + 横置）', () => {
    it('陈群发动法恩：翻面后摸 1 张', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        const other = makePlayer('p2');
        e.players.push(chenqun, other);

        const skill = new FaenSkill(FAEN_META, e);
        const result = await skill.onAfterFlip({ player: other, flipped: true }, chenqun);

        // 摸 1 张（reason 含 'faen_flip'）
        expect(e.drawCardsAsync).toHaveBeenCalledWith(other, 1, expect.objectContaining({ reason: 'faen_flip' }));
        // 暗双将
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(chenqun, '法恩');
        // 询问
        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.askSkillUse.mock.calls[0][1].responseType).toBe('faen');
        expect(e.askSkillUse.mock.calls[0][1].extraEmitData.faenType).toBe('flip');
        // emit
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({ skillId: 'faen', result: expect.objectContaining({ faenType: 'flip' }) }));
        // 返回
        expect(result.triggered).toBe(true);
        expect(result.type).toBe('flip');
    });

    it('陈群发动法恩：横置后摸 1 张', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        const other = makePlayer('p2');
        e.players.push(chenqun, other);

        const skill = new FaenSkill(FAEN_META, e);
        const result = await skill.onAfterChain({ player: other, chained: true }, chenqun);

        // 摸 1 张（reason 含 'faen_chain'）
        expect(e.drawCardsAsync).toHaveBeenCalledWith(other, 1, expect.objectContaining({ reason: 'faen_chain' }));
        // 暗双将
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(chenqun, '法恩');
        // 询问
        expect(e.askSkillUse.mock.calls[0][1].extraEmitData.faenType).toBe('chain');
        // emit
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({ skillId: 'faen', result: expect.objectContaining({ faenType: 'chain' }) }));
        // 返回
        expect(result.triggered).toBe(true);
        expect(result.type).toBe('chain');
    });

    it('陈群自己翻面时也能发动（任意角色）', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        e.players.push(chenqun);

        const skill = new FaenSkill(FAEN_META, e);
        await skill.onAfterFlip({ player: chenqun, flipped: true }, chenqun);

        expect(e.drawCardsAsync).toHaveBeenCalledWith(chenqun, 1, expect.any(Object));
    });

    it('陈群自己被横置时也能发动（任意角色）', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        e.players.push(chenqun);

        const skill = new FaenSkill(FAEN_META, e);
        await skill.onAfterChain({ player: chenqun, chained: true }, chenqun);

        expect(e.drawCardsAsync).toHaveBeenCalledWith(chenqun, 1, expect.any(Object));
    });
});

// ==================== 5. AI 决策 ====================
describe('法恩 (faen) - AI 决策', () => {
    it('默认发动（有 affected 且为友军）', async () => {
        const e = makeEngine();
        // 修复 P0 后法恩需检查目标是否友军，mock aiBrain.isTeammate 返回 true
        e.aiBrain = { isTeammate: () => true, isEnemy: () => false };
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        e.players.push(chenqun);

        const skill = new FaenSkill(FAEN_META, e);
        // askSkillUse 统一将目标玩家放入 ctx.target（由 extraEmitData.targetId 转换）
        const result = await skill.aiShouldActivate(chenqun, { target: { id: 'p2' } }, e);
        expect(result.activate).toBe(true);
        expect(result.reason).toContain('faen');
    });

    it('目标是敌人时不发动（P0 修复）', async () => {
        const e = makeEngine();
        e.aiBrain = { isTeammate: () => false, isEnemy: () => true };
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        e.players.push(chenqun);

        const skill = new FaenSkill(FAEN_META, e);
        const result = await skill.aiShouldActivate(chenqun, { target: { id: 'p2' } }, e);
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('target_is_enemy');
    });

    it('陈群死亡时返回 activate=false', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'], isDead: true });
        e.players.push(chenqun);

        const skill = new FaenSkill(FAEN_META, e);
        const result = await skill.aiShouldActivate(chenqun, { target: { id: 'p2' } }, e);
        expect(result.activate).toBe(false);
    });

    it('无 affected 时返回 activate=false', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        e.players.push(chenqun);

        const skill = new FaenSkill(FAEN_META, e);
        const result = await skill.aiShouldActivate(chenqun, {}, e);
        expect(result.activate).toBe(false);
    });
});

// ==================== 6. SkillRegistry 集成 ====================
describe('法恩 (faen) - SkillRegistry 集成', () => {
    it('attachToPlayer + hasPlayerSkill 集成', () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        e.players.push(chenqun);

        e.skillRegistry.attachToPlayer(chenqun, ['faen']);
        expect(e.skillRegistry.hasPlayerSkill(chenqun, 'faen')).toBe(true);
    });

    it('dispatchTiming("afterFlip") 路由到 onAfterFlip', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        const other = makePlayer('p2');
        e.players.push(chenqun, other);
        e.skillRegistry.attachToPlayer(chenqun, ['faen']);

        await e.skillRegistry.dispatchTiming('afterFlip', { player: other, flipped: true }, chenqun);

        expect(e.askSkillUse).toHaveBeenCalled();
    });

    it('dispatchTiming("afterChain") 路由到 onAfterChain', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        const other = makePlayer('p2');
        e.players.push(chenqun, other);
        e.skillRegistry.attachToPlayer(chenqun, ['faen']);

        await e.skillRegistry.dispatchTiming('afterChain', { player: other, chained: true }, chenqun);

        expect(e.askSkillUse).toHaveBeenCalled();
    });
});

// ==================== 7. 时点路由（独立验证） ====================
describe('法恩 (faen) - 时点路由（独立验证）', () => {
    it('未发动时（afterFlip）不调用 drawCardsAsync', async () => {
        const e = makeEngine();
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        const other = makePlayer('p2');
        e.players.push(chenqun, other);
        e.skillRegistry.attachToPlayer(chenqun, ['faen']);

        await e.skillRegistry.dispatchTiming('afterFlip', { player: other, flipped: true }, chenqun);

        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('未发动时（afterChain）不调用 drawCardsAsync', async () => {
        const e = makeEngine();
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        const other = makePlayer('p2');
        e.players.push(chenqun, other);
        e.skillRegistry.attachToPlayer(chenqun, ['faen']);

        await e.skillRegistry.dispatchTiming('afterChain', { player: other, chained: true }, chenqun);

        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });
});

// ==================== 8. 验证：不再监听 afterFlipOrChain / afterUnchain ====================
describe('法恩 (faen) - 时点分离验证', () => {
    it('dispatchTiming("afterFlipOrChain") 不会触发法恩（已分离）', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        const other = makePlayer('p2');
        e.players.push(chenqun, other);
        e.skillRegistry.attachToPlayer(chenqun, ['faen']);

        await e.skillRegistry.dispatchTiming('afterFlipOrChain', { affectedPlayerId: other.id }, chenqun);

        // 法恩已不在 afterFlipOrChain 上
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('dispatchTiming("afterUnchain") 不会触发法恩（按官方规则）', async () => {
        const e = makeEngine();
        const chenqun = makePlayer('p1', { skills: ['法恩'] });
        const other = makePlayer('p2');
        e.players.push(chenqun, other);
        e.skillRegistry.attachToPlayer(chenqun, ['faen']);

        await e.skillRegistry.dispatchTiming('afterUnchain', { player: other, chained: false }, chenqun);

        // 按官方规则"翻面或横置"——"解除横置"不触发法恩
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});
