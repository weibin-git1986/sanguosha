/**
 * YingziSkill.test.js
 *
 * 测试 YingziSkill（英姿）的完整功能：
 * 1. 构造与元数据
 * 2. onBeforeDrawPhase 时点逻辑（与裸衣共用同一时点）
 *    - 询问（askSkillUse）
 *    - 发动 → drawCount += 1
 *    - 不发动 → 不动任何状态
 *    - 暗双将亮将
 *    - log + emit
 * 3. aiShouldActivate（默认 true）
 * 4. aiSelectTarget（无目标）
 * 5. 与 SkillRegistry 集成
 * 6. 端到端：通过 SkillRegistry.dispatchTiming('beforeDrawPhase') 触发完整流程
 *
 * 时点设计（2026-06-10 修正）：
 * - 英姿与裸衣共用 `beforeDrawPhase` 时点
 * - 端到端测试也用 `dispatchTiming('beforeDrawPhase')` 验证
 * - 验证不存在的专属时点 `beforeDrawPhaseYingzi` 不再被订阅
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { YingziSkill, YINGZI_META } from '../../../src/skills/skills/YingziSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead ?? false,
        handCards: opts.handCards || [],
        skills: opts.skills || ['英姿'],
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
        skillMigration: opts.skillMigration || { yingzi: false },
        TIMEOUT_CONFIG: { RESPONSE_TIMEOUTS: { MEDIUM: 30000 } },
        skillExecutor: opts.skillExecutor || { askSkillUse: vi.fn().mockResolvedValue(true) },
        log: vi.fn(),
        emit: vi.fn(),
        revealHiddenSkillIfNeeded: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(YINGZI_META, YingziSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('YingziSkill - 构造与元数据', () => {
    it('元数据应正确（共用 beforeDrawPhase 时点）', () => {
        expect(YINGZI_META.id).toBe('yingzi');
        expect(YINGZI_META.name).toBe('英姿');
        expect(YINGZI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(YINGZI_META.type).toBe('active');
        // 关键：与裸衣共用同一时点，不再有专属时点
        expect(YINGZI_META.triggers).toEqual(['beforeDrawPhase']);
        expect(YINGZI_META.revealBehavior).toBe('auto');
        expect(YINGZI_META.description).toBe('摸牌阶段，你可以多摸一张牌。');
    });

    it('应继承 ActiveSkill，triggers 包含 beforeDrawPhase', () => {
        const e = makeEngine();
        const skill = new YingziSkill(YINGZI_META, e);
        expect(skill.id).toBe('yingzi');
        expect(skill.name).toBe('英姿');
        expect(skill.triggers).toEqual(['beforeDrawPhase']);
        // 不再有专属时点
        expect(skill.triggers).not.toContain('beforeDrawPhaseYingzi');
    });

    it('不应再订阅专属时点 beforeDrawPhaseYingzi', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['yingzi'] }), ['yingzi']);
        // 验证 beforeDrawPhase 时点已注册
        expect(e.skillRegistry.getSubscribedSkillIds('beforeDrawPhase')).toContain('yingzi');
        // 验证专属时点不再存在
        expect(e.skillRegistry.getSubscribedSkillIds('beforeDrawPhaseYingzi')).not.toContain('yingzi');
    });
});

// ==================== 2. onBeforeDrawPhase 时点逻辑 ====================
describe('YingziSkill - onBeforeDrawPhase（与裸衣共用时点）', () => {
    let e, player, context;
    beforeEach(() => {
        player = makePlayer('p1', { name: '周瑜' });
        e = makeEngine({ players: [player] });
        context = { drawCount: 2, skip: false };
    });

    it('玩家确认发动 → drawCount += 1', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new YingziSkill(YINGZI_META, e).onBeforeDrawPhase(context, player);
        expect(context.drawCount).toBe(3);
    });

    it('玩家取消发动 → drawCount 不变', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        const initialCount = context.drawCount;
        await new YingziSkill(YINGZI_META, e).onBeforeDrawPhase(context, player);
        expect(context.drawCount).toBe(initialCount);
    });

    it('发动时调用暗双将亮将', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new YingziSkill(YINGZI_META, e).onBeforeDrawPhase(context, player);
        expect(e.revealHiddenSkillIfNeeded).toHaveBeenCalledWith(player, '英姿');
    });

    it('不发动时不调用暗双将亮将', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        await new YingziSkill(YINGZI_META, e).onBeforeDrawPhase(context, player);
        expect(e.revealHiddenSkillIfNeeded).not.toHaveBeenCalled();
    });

    it('发动时输出日志和 emit 事件', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new YingziSkill(YINGZI_META, e).onBeforeDrawPhase(context, player);
        expect(e.log).toHaveBeenCalled();
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: 'p1',
            skillId: 'yingzi',
            message: '英姿：多摸一张牌'
        }));
    });

    it('玩家取消时不应 emit', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        await new YingziSkill(YINGZI_META, e).onBeforeDrawPhase(context, player);
        expect(e.emit).not.toHaveBeenCalled();
    });

    it('drawCount 累加（连续 2 次发动）', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        const skill = new YingziSkill(YINGZI_META, e);
        await skill.onBeforeDrawPhase(context, player);
        await skill.onBeforeDrawPhase(context, player);
        expect(context.drawCount).toBe(4);
    });

    it('drawCount 最小为 1 时仍能累加', async () => {
        context.drawCount = 1;
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new YingziSkill(YINGZI_META, e).onBeforeDrawPhase(context, player);
        expect(context.drawCount).toBe(2);
    });
});

// ==================== 3. AI 决策 ====================
describe('YingziSkill - AI 决策', () => {
    it('aiShouldActivate 默认 true（英姿对自己总是有利）', () => {
        const e = makeEngine();
        const skill = new YingziSkill(YINGZI_META, e);
        const player = makePlayer('p1');
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
    });

    it('aiSelectTarget 返回 null（无目标）', () => {
        const e = makeEngine();
        const skill = new YingziSkill(YINGZI_META, e);
        const player = makePlayer('p1');
        const result = skill.aiSelectTarget(player, [player, makePlayer('p2')], {}, {});
        expect(result).toBeNull();
    });
});

// ==================== 4. 与 SkillRegistry 集成 ====================
describe('YingziSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['yingzi']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'yingzi')).toBe(true);
    });

    it('端到端：dispatchTiming("beforeDrawPhase") 触发完整流程', async () => {
        const e = makeEngine({ skillMigration: { yingzi: true } });
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['yingzi']);

        const context = { drawCount: 2 };
        // 关键：使用共用时点 beforeDrawPhase 而非专属时点
        await e.skillRegistry.dispatchTiming('beforeDrawPhase', context, player);

        expect(context.drawCount).toBe(3);
        expect(e.revealHiddenSkillIfNeeded).toHaveBeenCalledWith(player, '英姿');
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: 'p1',
            skillId: 'yingzi'
        }));
    });

    it('AI 玩家也能通过 dispatchTiming("beforeDrawPhase") 触发', async () => {
        const e = makeEngine({ skillMigration: { yingzi: true } });
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        const player = makePlayer('p1', { isAI: true });
        e.skillRegistry.attachToPlayer(player, ['yingzi']);

        const context = { drawCount: 2 };
        await e.skillRegistry.dispatchTiming('beforeDrawPhase', context, player);
        expect(context.drawCount).toBe(3);
    });

    it('dispatchTiming("beforeDrawPhaseYingzi") 不应再触发英姿（旧专属时点已废弃）', async () => {
        const e = makeEngine({ skillMigration: { yingzi: true } });
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['yingzi']);

        const context = { drawCount: 2 };
        // 旧专属时点已废弃，应该不会触发任何东西
        await e.skillRegistry.dispatchTiming('beforeDrawPhaseYingzi', context, player);
        expect(context.drawCount).toBe(2);
    });
});
