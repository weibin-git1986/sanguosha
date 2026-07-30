/**
 * TiejiSkill.test.js
 *
 * 测试 TiejiSkill（铁骑）的完整功能：
 * 1. 构造与元数据
 * 2. onCanRespondShan 时点逻辑
 *    - sourcePlayer 死亡 → 不触发
 *    - context.responded=false → 不重复触发
 *    - 玩家取消 → 不发动
 *    - 玩家确认 + 判定红色 → context.responded = false
 *    - 玩家确认 + 判定黑色 → context.responded 不变
 *    - performJudge 失败 → 不设置
 * 3. AI 决策
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 SkillRegistry.dispatchTiming 触发完整流程
 *
 * #10 统一 dispatchTiming 签名（2026-06-27）+ 2026-07-25 架构修复：
 * - isOwnedBy 检查已下沉到技能类内部（BaseSkill.isOwnedBy 公共辅助函数）
 *   原因：triggerTiming 阶段2 按座次遍历所有玩家，每个玩家的实例都会被调用，
 *         必须在 onXxx 开头过滤"非拥有者触发"的场景，避免场上其他玩家的实例被误触发
 * - 测试用例必须通过 attachToPlayer + getPlayerSkill 获取已 attach 的实例，
 *   确保实例的 _owner 被正确赋值，isOwnedBy 检查才能通过
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TiejiSkill, TIEJI_META } from '../../../src/skills/skills/TiejiSkill.js';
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
        skills: opts.skills || ['铁骑'],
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
        skillMigration: opts.skillMigration || { tieji: false },
        TIMEOUT_CONFIG: { RESPONSE_TIMEOUTS: { DEFAULT: 30000 } },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        performJudge: vi.fn().mockResolvedValue(makeCard({ suit: 'heart', name: '判定' })),
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(TIEJI_META, TiejiSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('TiejiSkill - 构造与元数据', () => {
    it('元数据应正确', () => {
        expect(TIEJI_META.id).toBe('tieji');
        expect(TIEJI_META.name).toBe('铁骑');
        expect(TIEJI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(TIEJI_META.type).toBe('active');
        expect(TIEJI_META.triggers).toEqual(['canRespondShan']);
        expect(TIEJI_META.revealBehavior).toBe('prompt');  // 与 shared/skills.js 对齐
    });

    it('应继承 ActiveSkill，triggers=[canRespondShan]', () => {
        const e = makeEngine();
        const skill = new TiejiSkill(TIEJI_META, e);
        expect(skill.id).toBe('tieji');
        expect(skill.triggers).toEqual(['canRespondShan']);
    });
});

// ==================== 2. onCanRespondShan 时点逻辑 ====================
describe('TiejiSkill - onCanRespondShan', () => {
    let e, skill, sourcePlayer, target, context;
    beforeEach(() => {
        sourcePlayer = makePlayer('p1', { name: '马超', skills: ['tieji'] });
        target = makePlayer('p2', { name: '关羽' });
        e = makeEngine({ players: [sourcePlayer, target] });
        e.skillRegistry.attachToPlayer(sourcePlayer, ['tieji']);
        // 修复（2026-07-25）：通过 getPlayerSkill 获取已 attach 的实例
        //   根因：原 `new TiejiSkill(TIEJI_META, e)` 直接 new 的实例未经过 onAttach，
        //         _owner 为 undefined，导致源码第 95 行 isOwnedBy(sourcePlayer) 检查恒为 false，
        //         所有期望 askSkillUse 被调用的用例都会失败
        //   修复：复用 attachToPlayer + getPlayerSkill 公共流程，确保 _owner = sourcePlayer
        //   责权：BaseSkill.isOwnedBy 检查依赖 _owner，必须通过 attachToPlayer 才能正确赋值
        skill = e.skillRegistry.getPlayerSkill(sourcePlayer, 'tieji');
        context = {
            player: target,
            sourcePlayer: sourcePlayer,
            card: makeCard({ name: '杀' }),
            responded: true
        };
    });

    it('sourcePlayer 死亡 → 不触发', async () => {
        sourcePlayer.isDead = true;
        await skill.onCanRespondShan(context, target);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('context.responded=false → 不重复触发', async () => {
        context.responded = false;
        await skill.onCanRespondShan(context, target);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('sourcePlayer 没有铁骑 → 不触发（isOwnedBy 检查拦截非拥有者）', async () => {
        // 2026-07-25 架构修复后：isOwnedBy 检查已下沉到技能类内部
        // 本用例验证：若手动调用了绑定到 sourcePlayer(p1) 的铁骑实例，但 ctx.sourcePlayer 改为别人(sp2)，
        //   isOwnedBy(sp2) 返回 false，源码会提前 return，不会调用 askSkillUse
        // 这是预期行为：避免场上其他玩家的铁骑实例被错误触发（triggerTiming 阶段2 遍历所有玩家）
        const sp2 = makePlayer('p3', { name: '关羽', skills: ['武圣'] });
        context.sourcePlayer = sp2;
        await skill.onCanRespondShan(context, target);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消 → 不发动', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await skill.onCanRespondShan(context, target);
        expect(e.performJudge).not.toHaveBeenCalled();
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('玩家确认 + 判定红色（heart）→ context.responded = false', async () => {
        e.performJudge = vi.fn().mockResolvedValue(makeCard({ suit: 'heart' }));
        await skill.onCanRespondShan(context, target);
        expect(context.responded).toBe(false);
        // 第 24 批修复（2026-07-09）：reason 改用中文名，避免日志暴露英文 ID
        expect(context.reason).toBe('铁骑');
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(sourcePlayer, '铁骑');
    });

    it('玩家确认 + 判定红色（diamond）→ context.responded = false', async () => {
        e.performJudge = vi.fn().mockResolvedValue(makeCard({ suit: 'diamond' }));
        await skill.onCanRespondShan(context, target);
        expect(context.responded).toBe(false);
    });

    it('玩家确认 + 判定黑色（spade）→ context.responded 不变', async () => {
        e.performJudge = vi.fn().mockResolvedValue(makeCard({ suit: 'spade' }));
        await skill.onCanRespondShan(context, target);
        expect(context.responded).toBe(true);  // 不变
    });

    it('玩家确认 + 判定黑色（club）→ context.responded 不变', async () => {
        e.performJudge = vi.fn().mockResolvedValue(makeCard({ suit: 'club' }));
        await skill.onCanRespondShan(context, target);
        expect(context.responded).toBe(true);
    });

    it('performJudge 返回 null（牌堆为空）→ 不修改 context', async () => {
        e.performJudge = vi.fn().mockResolvedValue(null);
        const before = context.responded;
        await skill.onCanRespondShan(context, target);
        expect(context.responded).toBe(before);
    });

    it('发动时输出日志和 emit 事件', async () => {
        await skill.onCanRespondShan(context, target);
        expect(e.log).toHaveBeenCalled();
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: 'p1',
            skillId: 'tieji'
        }));
    });
});

// ==================== 4. AI 决策 ====================
describe('TiejiSkill - AI 决策', () => {
    it('aiShouldActivate 无 sourcePlayer → 不发动', () => {
        const e = makeEngine();
        const skill = new TiejiSkill(TIEJI_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), {}, {});
        expect(result.activate).toBe(false);
    });

    it('aiShouldActivate 已被其他技能封锁 → 不发动', () => {
        const e = makeEngine();
        const skill = new TiejiSkill(TIEJI_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), { responded: false }, {});
        expect(result.activate).toBe(false);
    });

    it('aiShouldActivate 正常情况 → 发动', () => {
        const e = makeEngine();
        const skill = new TiejiSkill(TIEJI_META, e);
        const target = makePlayer('p2');
        const result = skill.aiShouldActivate(makePlayer('p1'), { target }, {});
        expect(result.activate).toBe(true);
    });

    it('aiSelectTarget 返回 null（无目标选择）', () => {
        const e = makeEngine();
        const skill = new TiejiSkill(TIEJI_META, e);
        const result = skill.aiSelectTarget(makePlayer('p1'), [makePlayer('p2')], {}, {});
        expect(result).toBeNull();
    });
});

// ==================== 5. 与 SkillRegistry 集成 ====================
describe('TiejiSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['tieji']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'tieji')).toBe(true);
    });

    it('端到端：getPlayerSkill 触发 AI 完整流程（红色判定）', async () => {
        const sourcePlayer = makePlayer('p1', { name: '马超', isAI: true });
        const target = makePlayer('p2', { name: '关羽' });
        const e = makeEngine({ players: [sourcePlayer, target], skillMigration: { tieji: true } });
        e.skillRegistry.attachToPlayer(sourcePlayer, ['tieji']);
        e.performJudge = vi.fn().mockResolvedValue(makeCard({ suit: 'heart' }));

        const context = { player: target, sourcePlayer, card: makeCard(), responded: true };
        // 模拟 GameEngine.handleTimingCanRespondShan 守卫逻辑
        const tiejiInstance = e.skillRegistry.getPlayerSkill(sourcePlayer, 'tieji');
        await tiejiInstance.onCanRespondShan(context, target);

        expect(context.responded).toBe(false);
        // 第 24 批修复（2026-07-09）：reason 改用中文名，避免日志暴露英文 ID
        expect(context.reason).toBe('铁骑');
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(sourcePlayer, '铁骑');
    });

    it('端到端：getPlayerSkill 触发 AI 完整流程（黑色判定）', async () => {
        const sourcePlayer = makePlayer('p1', { name: '马超', isAI: true });
        const target = makePlayer('p2', { name: '关羽' });
        const e = makeEngine({ players: [sourcePlayer, target], skillMigration: { tieji: true } });
        e.skillRegistry.attachToPlayer(sourcePlayer, ['tieji']);
        e.performJudge = vi.fn().mockResolvedValue(makeCard({ suit: 'spade' }));

        const context = { player: target, sourcePlayer, card: makeCard(), responded: true };
        const tiejiInstance = e.skillRegistry.getPlayerSkill(sourcePlayer, 'tieji');
        await tiejiInstance.onCanRespondShan(context, target);

        expect(context.responded).toBe(true);  // 不变
    });
});
