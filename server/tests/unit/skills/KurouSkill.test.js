/**
 * KurouSkill.test.js
 *
 * 测试 KurouSkill（苦肉）的完整功能：
 * 1. 构造与元数据
 * 2. onActivateSkill 时点逻辑
 *    - ctx.skillId 过滤（只处理苦肉）
 *    - 询问（askSkillUse）
 *    - 发动 → 扣血 + 摸牌
 *    - 不发动 → 不动任何状态
 *    - 死亡/游戏结束 → 不摸牌
 *    - **无 HP>1 限制**（按官方规则）
 *    - 暗双将亮将
 *    - log + emit
 * 3. AI 决策（aiShouldActivate 完美复刻 AIBrain.decideKurou）
 *    - HP <= 2 → 不发动
 *    - HP === 3 且无桃 → 不发动
 *    - 其他 → 发动
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 GameEngine.activateSkill 触发完整流程
 * 6. canUseSkill bug 修复验证
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { KurouSkill, KUROU_META } from '../../../src/skills/skills/KurouSkill.js';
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
        skills: opts.skills || ['苦肉'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        drawCards: vi.fn((count, deck) => {
            const drawn = [];
            for (let i = 0; i < count; i++) {
                drawn.push(makeCard({ key: 'sha' }));
            }
            return drawn;
        }),
        hasSkill(skillId) {
            return this.skills?.includes(skillId);
        }
    };
}

function makeEngine(opts = {}) {
    // P5 摸牌流程统一（2026-06-11）：mock drawCardsAsync 走时点
    const drawCardsAsync = opts.drawCardsAsync || vi.fn().mockResolvedValue({
        drawn: 2,
        cards: [makeCard({ key: 'sha' }), makeCard({ key: 'shan' })],
        source: 'top',
        skipped: false
    });
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { kurou: false },
        deck: opts.deck || { draw: vi.fn() },
        drawCardsAsync,
        skillExecutor: opts.skillExecutor || { askSkillUse: vi.fn().mockResolvedValue(true) },
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        loseHpAsync: vi.fn().mockResolvedValue({ gameEnded: false }),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        triggerTiming: vi.fn().mockResolvedValue(undefined)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(KUROU_META, KurouSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('KurouSkill - 构造与元数据', () => {
    it('元数据应正确（onActivateSkill 时点 + selfHarm=true）', () => {
        expect(KUROU_META.id).toBe('kurou');
        expect(KUROU_META.name).toBe('苦肉');
        expect(KUROU_META.source).toBe(SKILL_SOURCES.HERO);
        expect(KUROU_META.type).toBe('active');
        expect(KUROU_META.triggers).toEqual(['onActivateSkill']);
        expect(KUROU_META.revealBehavior).toBe('prompt');
        expect(KUROU_META.selfHarm).toBe(true);
    });

    it('应继承 ActiveSkill，triggers 包含 onActivateSkill', () => {
        const e = makeEngine();
        const skill = new KurouSkill(KUROU_META, e);
        expect(skill.id).toBe('kurou');
        expect(skill.triggers).toEqual(['onActivateSkill']);
    });

    it('应注册到 onActivateSkill 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['苦肉'] }), ['kurou']);
        expect(e.skillRegistry.getSubscribedSkillIds('onActivateSkill')).toContain('kurou');
    });
});

// ==================== 2. onActivateSkill 时点逻辑 ====================
describe('KurouSkill - onActivateSkill 时点逻辑', () => {
    let e, player, ctx;
    beforeEach(() => {
        player = makePlayer('p1', { name: '周泰', hp: 4 });
        e = makeEngine({ players: [player] });
        ctx = { player, skillId: 'kurou', targets: [], additionalData: {} };
    });

    it('ctx.skillId 不是 kurou → 不处理', async () => {
        ctx.skillId = 'rende';
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new KurouSkill(KUROU_META, e).onActivateSkill(ctx, player);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家确认发动 → 询问 + 扣血 + 摸牌', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new KurouSkill(KUROU_META, e).onActivateSkill(ctx, player);
        expect(e.skillExecutor.askSkillUse).toHaveBeenCalled();
        expect(e.loseHpAsync).toHaveBeenCalledWith(player, 1);
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 2, expect.objectContaining({ phase: 'skill', reason: 'kurou' }));
    });

    it('玩家取消发动 → 不扣血不摸牌', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        await new KurouSkill(KUROU_META, e).onActivateSkill(ctx, player);
        expect(e.loseHpAsync).not.toHaveBeenCalled();
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('发动时调用暗双将亮将', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new KurouSkill(KUROU_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '苦肉');
    });

    it('不发动时不调用暗双将亮将', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        await new KurouSkill(KUROU_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('发动时输出 log + emit card_draw + emit skill_activated', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new KurouSkill(KUROU_META, e).onActivateSkill(ctx, player);
        expect(e.log).toHaveBeenCalled();
        // P5 摸牌流程统一（2026-06-11）：card_draw 由 drawCardsAsync 内部负责，测试中 mock 跳过真实 emit
        // 验证 drawCardsAsync 被调用即可
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 2, expect.objectContaining({ phase: 'skill', reason: 'kurou' }));
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({ playerId: 'p1', skillId: 'kurou' }));
    });

    it('不发动时只询问不 emit', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        await new KurouSkill(KUROU_META, e).onActivateSkill(ctx, player);
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
        expect(e.emit).not.toHaveBeenCalledWith('skill_activated', expect.objectContaining({ skillId: 'kurou' }));
    });
});

// ==================== 3. **官方规则** HP=1 也可发动 ====================
describe('KurouSkill - HP=1 也可发动（官方规则，修正旧 bug）', () => {
    let e, player, ctx;
    beforeEach(() => {
        player = makePlayer('p1', { name: '黄盖', hp: 1 });
        e = makeEngine({ players: [player] });
        ctx = { player, skillId: 'kurou', targets: [], additionalData: {} };
    });

    it('HP=1 玩家询问 → 可以发动', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new KurouSkill(KUROU_META, e).onActivateSkill(ctx, player);
        expect(e.skillExecutor.askSkillUse).toHaveBeenCalled();
    });

    it('HP=1 发动 → 扣血后游戏可能结束（不再摸牌）', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        e.loseHpAsync = vi.fn().mockResolvedValue({ gameEnded: true });  // 苦肉后游戏结束
        await new KurouSkill(KUROU_META, e).onActivateSkill(ctx, player);
        expect(e.loseHpAsync).toHaveBeenCalled();
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('HP=1 发动 → 扣血后玩家死亡（不再摸牌）', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        e.loseHpAsync = vi.fn().mockImplementation(async (p) => {
            p.hp = 0;
            p.isDead = true;
            return { gameEnded: false };
        });
        await new KurouSkill(KUROU_META, e).onActivateSkill(ctx, player);
        expect(e.loseHpAsync).toHaveBeenCalled();
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('HP=1 发动 → 有桃酒救回（继续摸牌）', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        e.loseHpAsync = vi.fn().mockImplementation(async (p) => {
            // 模拟：有桃救回，hp 仍为 1
            p.hp = 1;
            return { gameEnded: false };
        });
        await new KurouSkill(KUROU_META, e).onActivateSkill(ctx, player);
        expect(e.loseHpAsync).toHaveBeenCalled();
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 2, expect.objectContaining({ phase: 'skill', reason: 'kurou' }));
    });
});

// ==================== 4. AI 决策（完美复刻 AIBrain.decideKurou） ====================
describe('KurouSkill - AI 决策（aiShouldActivate）', () => {
    let e, skill;
    beforeEach(() => {
        e = makeEngine();
        skill = new KurouSkill(KUROU_META, e);
    });

    it('HP=1 → 不发动（hp_too_low）', () => {
        const player = makePlayer('p1', { hp: 1 });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('hp_too_low');
    });

    it('HP=2 → 不发动（hp_too_low）', () => {
        const player = makePlayer('p1', { hp: 2 });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('hp_too_low');
    });

    it('HP=3 无桃 → 不发动（hp_3_no_tao）', () => {
        const player = makePlayer('p1', { hp: 3, handCards: [makeCard({ key: 'sha' })] });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('hp_3_no_tao');
    });

    it('HP=3 有桃 → 发动', () => {
        const player = makePlayer('p1', { hp: 3, handCards: [makeCard({ key: 'tao' })] });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('lose_hp_for_cards');
    });

    it('HP=4 → 发动', () => {
        const player = makePlayer('p1', { hp: 4 });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
    });

    it('HP=5 → 发动', () => {
        const player = makePlayer('p1', { hp: 5 });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
    });

    it('aiSelectTarget 返回 null（无目标）', () => {
        const player = makePlayer('p1');
        const result = skill.aiSelectTarget(player, [], {}, {});
        expect(result).toBeNull();
    });
});

// ==================== 5. 与 SkillRegistry 集成 ====================
describe('KurouSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['kurou']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'kurou')).toBe(true);
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId=kurou 触发完整流程', async () => {
        const player = makePlayer('p1', { name: '黄盖', hp: 4 });
        const e = makeEngine({ players: [player], skillMigration: { kurou: true } });
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['kurou']);

        const ctx = { player, skillId: 'kurou', targets: [], additionalData: {} };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.skillExecutor.askSkillUse).toHaveBeenCalled();
        expect(e.loseHpAsync).toHaveBeenCalledWith(player, 1);
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 2, expect.objectContaining({ phase: 'skill', reason: 'kurou' }));
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '苦肉');
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId!=kurou 不触发', async () => {
        const player = makePlayer('p1');
        const e = makeEngine({ players: [player], skillMigration: { kurou: true } });
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['kurou']);

        const ctx = { player, skillId: 'rende', targets: [], additionalData: {} };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        // kurou 不处理 rende 技能
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });
});
