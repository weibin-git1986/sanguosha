/**
 * TuxiSkill.test.js
 *
 * 测试 TuxiSkill（突袭）的完整功能：
 * 1. 构造与元数据
 * 2. onBeforeDraw_SkipPhase 流程节点时点逻辑
 *    - 有效目标检查（手牌数 > 0 的其他角色）
 *    - 询问（emit response_required + waitForResponse）
 *    - AI 决策复用 _decideTuxiForAI
 *    - 发动 → 偷 1 张 + skip=true
 *    - 不发动 → 不动任何状态
 * 3. AI 决策（_decideTuxiForAI，2026-06-28 更激进策略：敌人大于等于1才发动）
 *    - 0 个目标 → null
 *    - 至少 1 个有效目标（有手牌的敌人）→ 发动，取前 N 个
 *    - 旧策略（enemyHandCount < 3 且 目标 < 2 → null）已废弃（太保守）
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 SkillRegistry.dispatchTiming('beforeDraw_skipPhase') 触发完整流程
 *
 * 时点设计（2026-06-10 修正）：
 * - 时点名采用流程节点语义：`beforeDraw_skipPhase`（不含技能名）
 * - 验证时点已被正确注册到 _timingIndex
 * - 验证旧专属时点 `beforeDrawPhaseTuxi` 不再被订阅
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TuxiSkill, TUXI_META } from '../../../src/skills/skills/TuxiSkill.js';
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
        skills: opts.skills || ['突袭'],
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
        skillMigration: opts.skillMigration || { tuxi: false },
        TIMEOUT_CONFIG: { RESPONSE_TIMEOUTS: { DEFAULT: 30000 }, COUNTDOWN_TIMES: { DEFAULT: 30000 } },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        log: vi.fn(),
        emit: vi.fn(),
        waitForResponse: vi.fn().mockResolvedValue({ response: 'tuxi' }),
        takeCardFromHand: vi.fn().mockResolvedValue(undefined),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(TUXI_META, TuxiSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('TuxiSkill - 构造与元数据', () => {
    it('元数据应正确（流程节点时点，不含技能名）', () => {
        expect(TUXI_META.id).toBe('tuxi');
        expect(TUXI_META.name).toBe('突袭');
        expect(TUXI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(TUXI_META.type).toBe('active');
        // 关键：流程节点时点，不含技能名
        expect(TUXI_META.triggers).toEqual(['beforeDraw_skipPhase']);
        // 旧的以技能名命名的时点不应再出现
        expect(TUXI_META.triggers).not.toContain('beforeDrawPhaseTuxi');
        expect(TUXI_META.revealBehavior).toBe('prompt');  // 与 shared/skills.js 对齐
    });

    it('应继承 ActiveSkill，triggers 包含流程节点时点', () => {
        const e = makeEngine();
        const skill = new TuxiSkill(TUXI_META, e);
        expect(skill.id).toBe('tuxi');
        expect(skill.triggers).toEqual(['beforeDraw_skipPhase']);
        expect(skill.triggers).not.toContain('beforeDrawPhaseTuxi');
    });

    it('应注册到 beforeDraw_skipPhase 流程节点时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['突袭'] }), ['tuxi']);
        // 验证流程节点时点已注册
        expect(e.skillRegistry.getSubscribedSkillIds('beforeDraw_skipPhase')).toContain('tuxi');
        // 验证旧专属时点不再存在
        expect(e.skillRegistry.getSubscribedSkillIds('beforeDrawPhaseTuxi')).not.toContain('tuxi');
    });
});

// ==================== 2. AI 决策（_decideTuxiForAI） ====================
describe('TuxiSkill - _decideTuxiForAI（2026-06-28 用户指示：更激进，敌人大于等于1才发动）', () => {
    it('0 个目标 → 返回 null', () => {
        const e = makeEngine();
        const skill = new TuxiSkill(TUXI_META, e);
        const result = skill._decideTuxiForAI(makePlayer('p1'), []);
        expect(result).toBeNull();
    });

    it('1 个目标 + 敌人手牌 1 张 → 返回 1 个目标（更激进策略：>=1 即发动）', () => {
        const e = makeEngine();
        const skill = new TuxiSkill(TUXI_META, e);
        const t1 = makePlayer('t1', { handCards: [makeCard()] });  // 1 张
        const result = skill._decideTuxiForAI(makePlayer('p1'), [t1]);
        expect(result).toEqual({ targetIds: ['t1'] });
    });

    it('1 个目标 + 敌人手牌 2 张 → 返回 1 个目标', () => {
        const e = makeEngine();
        const skill = new TuxiSkill(TUXI_META, e);
        const t1 = makePlayer('t1', { handCards: [makeCard(), makeCard()] });  // 2 张
        const result = skill._decideTuxiForAI(makePlayer('p1'), [t1]);
        expect(result).toEqual({ targetIds: ['t1'] });
    });

    it('1 个目标 + 敌人手牌 >= 3 → 返回 1 个目标', () => {
        const e = makeEngine();
        const skill = new TuxiSkill(TUXI_META, e);
        const t1 = makePlayer('t1', { handCards: [makeCard(), makeCard(), makeCard()] });  // 3 张
        const result = skill._decideTuxiForAI(makePlayer('p1'), [t1]);
        expect(result).toEqual({ targetIds: ['t1'] });
    });

    it('2 个目标 + 敌人手牌 2 张 → 返回 2 个目标', () => {
        const e = makeEngine();
        const skill = new TuxiSkill(TUXI_META, e);
        const t1 = makePlayer('t1', { handCards: [makeCard()] });
        const t2 = makePlayer('t2', { handCards: [makeCard()] });
        const result = skill._decideTuxiForAI(makePlayer('p1'), [t1, t2]);
        expect(result).toEqual({ targetIds: ['t1', 't2'] });
    });

    it('3 个目标 → 返回前 2 个', () => {
        const e = makeEngine();
        const skill = new TuxiSkill(TUXI_META, e);
        const t1 = makePlayer('t1', { handCards: [makeCard(), makeCard()] });
        const t2 = makePlayer('t2', { handCards: [makeCard(), makeCard()] });
        const t3 = makePlayer('t3', { handCards: [makeCard(), makeCard()] });
        const result = skill._decideTuxiForAI(makePlayer('p1'), [t1, t2, t3]);
        expect(result).toEqual({ targetIds: ['t1', 't2'] });
    });
});

// ==================== 3. aiShouldActivate / aiSelectTarget ====================
describe('TuxiSkill - AI 决策统一入口', () => {
    it('aiShouldActivate 0 目标 → 不发动', () => {
        const e = makeEngine();
        const skill = new TuxiSkill(TUXI_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), {}, { players: [] });
        expect(result.activate).toBe(false);
    });

    it('aiShouldActivate 有目标 → 发动', () => {
        const e = makeEngine();
        const skill = new TuxiSkill(TUXI_META, e);
        const t1 = makePlayer('t1', { handCards: [makeCard(), makeCard(), makeCard()] });
        const result = skill.aiShouldActivate(makePlayer('p1'), {}, { players: [t1] });
        expect(result.activate).toBe(true);
    });

    it('aiSelectTarget 返回前 N 个候选', () => {
        const e = makeEngine();
        const skill = new TuxiSkill(TUXI_META, e);
        const t1 = makePlayer('t1');
        const t2 = makePlayer('t2');
        const t3 = makePlayer('t3');
        const result = skill.aiSelectTarget(makePlayer('p1'), [t1, t2, t3], {}, {});
        expect(result).toHaveLength(2);
        expect(result[0].id).toBe('t1');
    });
});

// ==================== 4. onBeforeDraw_SkipPhase 行为（AI 路径） ====================
describe('TuxiSkill - onBeforeDraw_SkipPhase（AI 路径）', () => {
    it('AI 自动跳过（无有效目标）', async () => {
        const player = makePlayer('p1', { isAI: true });
        const e = makeEngine({ players: [player] });
        const context = { drawCount: 2, skip: false };
        const skill = new TuxiSkill(TUXI_META, e);
        await skill.onBeforeDraw_SkipPhase(context, player);
        expect(context.skip).toBe(false);
        expect(e.takeCardFromHand).not.toHaveBeenCalled();
    });

    it('AI 自动决策 + 偷 1 张 + skip=true', async () => {
        const player = makePlayer('p1', { isAI: true });
        const t1 = makePlayer('t1', { handCards: [makeCard(), makeCard(), makeCard()] });
        const e = makeEngine({ players: [player, t1] });
        const context = { drawCount: 2, skip: false };
        const skill = new TuxiSkill(TUXI_META, e);
        await skill.onBeforeDraw_SkipPhase(context, player);
        expect(context.skip).toBe(true);
        expect(context.skipReason).toBe('tuxi');
        expect(e.takeCardFromHand).toHaveBeenCalledWith(t1, expect.anything(), player, expect.objectContaining({ reason: 'tuxi' }));
    });

    it('AI 决策返回 null 时不发动（0 个有效目标）', async () => {
        const player = makePlayer('p1', { isAI: true });
        const t1 = makePlayer('t1', { handCards: [] });  // 0 张手牌，不是有效目标
        const e = makeEngine({ players: [player, t1] });
        const context = { drawCount: 2, skip: false };
        const skill = new TuxiSkill(TUXI_META, e);
        await skill.onBeforeDraw_SkipPhase(context, player);
        expect(context.skip).toBe(false);
    });
});

// ==================== 5. onBeforeDraw_SkipPhase 行为（人类玩家路径） ====================
describe('TuxiSkill - onBeforeDraw_SkipPhase（人类玩家路径）', () => {
    it('玩家取消 → 不发动', async () => {
        const player = makePlayer('p1', { isAI: false });
        const t1 = makePlayer('t1', { handCards: [makeCard()] });
        const e = makeEngine({ players: [player, t1] });
        e.waitForResponse = vi.fn().mockResolvedValue({ response: 'cancel' });
        const context = { drawCount: 2, skip: false };
        const skill = new TuxiSkill(TUXI_META, e);
        await skill.onBeforeDraw_SkipPhase(context, player);
        expect(context.skip).toBe(false);
    });

    it('玩家确认 + 1 个目标 → 偷 1 张 + skip=true', async () => {
        const player = makePlayer('p1', { isAI: false });
        const t1 = makePlayer('t1', { handCards: [makeCard(), makeCard()] });
        const e = makeEngine({ players: [player, t1] });
        e.waitForResponse = vi.fn().mockResolvedValue({ response: 'tuxi' });
        const context = { drawCount: 2, skip: false };
        const skill = new TuxiSkill(TUXI_META, e);
        await skill.onBeforeDraw_SkipPhase(context, player);
        expect(context.skip).toBe(true);
        expect(e.takeCardFromHand).toHaveBeenCalled();
    });

    it('人类玩家有多目标时进入选目标流程', async () => {
        const player = makePlayer('p1', { isAI: false });
        const t1 = makePlayer('t1', { handCards: [makeCard()] });
        const t2 = makePlayer('t2', { handCards: [makeCard()] });
        const e = makeEngine({ players: [player, t1, t2] });
        e.waitForResponse = vi.fn()
            .mockResolvedValueOnce({ response: 'tuxi' })
            .mockResolvedValueOnce({ response: 'tuxi_target', targetIds: ['t1', 't2'] });
        const context = { drawCount: 2, skip: false };
        const skill = new TuxiSkill(TUXI_META, e);
        await skill.onBeforeDraw_SkipPhase(context, player);
        expect(e.takeCardFromHand).toHaveBeenCalledTimes(2);
    });
});

// ==================== 6. 与 SkillRegistry 集成 ====================
describe('TuxiSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['tuxi']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'tuxi')).toBe(true);
    });

    it('端到端：dispatchTiming("beforeDraw_skipPhase") 触发 AI 完整流程', async () => {
        const player = makePlayer('p1', { isAI: true });
        const t1 = makePlayer('t1', { handCards: [makeCard(), makeCard(), makeCard()] });
        const e = makeEngine({ players: [player, t1], skillMigration: { tuxi: true } });
        e.skillRegistry.attachToPlayer(player, ['tuxi']);

        const context = { drawCount: 2, skip: false };
        // 关键：使用流程节点时点 beforeDraw_skipPhase 而非以技能名命名的专属时点
        await e.skillRegistry.dispatchTiming('beforeDraw_skipPhase', context, player);
        expect(context.skip).toBe(true);
        expect(e.takeCardFromHand).toHaveBeenCalled();
    });

    it('dispatchTiming("beforeDrawPhaseTuxi") 不应再触发（旧专属时点已废弃）', async () => {
        const player = makePlayer('p1', { isAI: true });
        const t1 = makePlayer('t1', { handCards: [makeCard(), makeCard(), makeCard()] });
        const e = makeEngine({ players: [player, t1], skillMigration: { tuxi: true } });
        e.skillRegistry.attachToPlayer(player, ['tuxi']);

        const context = { drawCount: 2, skip: false };
        // 旧专属时点已废弃，应该不会触发任何东西
        await e.skillRegistry.dispatchTiming('beforeDrawPhaseTuxi', context, player);
        expect(context.skip).toBe(false);
        expect(e.takeCardFromHand).not.toHaveBeenCalled();
    });
});
