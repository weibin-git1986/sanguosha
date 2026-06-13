/**
 * TiejiSkill.test.js
 *
 * 测试 TiejiSkill（铁骑）的完整功能：
 * 1. 构造与元数据
 * 2. onCanRespondShan 时点逻辑
 *    - sourcePlayer 死亡 / 无铁骑 → 不触发
 *    - context.responded=false → 不重复触发
 *    - 玩家取消 → 不发动
 *    - 玩家确认 + 判定红色 → context.responded = false
 *    - 玩家确认 + 判定黑色 → context.responded 不变
 *    - performJudge 失败 → 不设置
 * 3. _isOwnedBy 拥有者判断
 * 4. AI 决策
 * 5. 与 SkillRegistry 集成
 * 6. 端到端：通过 SkillRegistry.dispatchTiming 触发完整流程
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
        skillExecutor: opts.skillExecutor || { askSkillUse: vi.fn().mockResolvedValue(true) },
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
        expect(TIEJI_META.revealBehavior).toBe('auto');
    });

    it('应继承 ActiveSkill，triggers=[canRespondShan]', () => {
        const e = makeEngine();
        const skill = new TiejiSkill(TIEJI_META, e);
        expect(skill.id).toBe('tieji');
        expect(skill.triggers).toEqual(['canRespondShan']);
    });
});

// ==================== 2. _isOwnedBy ====================
describe('TiejiSkill - _isOwnedBy', () => {
    it('玩家在 skillInstances 中 → true', () => {
        const e = makeEngine();
        const skill = new TiejiSkill(TIEJI_META, e);
        const player = makePlayer('p1');
        player.skillInstances.set('tieji', skill);
        expect(skill._isOwnedBy(player)).toBe(true);
    });

    it('玩家 skills 数组包含 "tieji" → true', () => {
        const e = makeEngine();
        const skill = new TiejiSkill(TIEJI_META, e);
        const player = makePlayer('p1', { skills: ['tieji'] });
        expect(skill._isOwnedBy(player)).toBe(true);
    });

    it('玩家没有铁骑 → false', () => {
        const e = makeEngine();
        const skill = new TiejiSkill(TIEJI_META, e);
        const player = makePlayer('p1', { skills: ['马术'] });  // 不同技能
        expect(skill._isOwnedBy(player)).toBe(false);
    });
});

// ==================== 3. onCanRespondShan 时点逻辑 ====================
describe('TiejiSkill - onCanRespondShan', () => {
    let e, skill, sourcePlayer, target, context;
    beforeEach(() => {
        sourcePlayer = makePlayer('p1', { name: '马超', skills: ['tieji'] });
        target = makePlayer('p2', { name: '关羽' });
        e = makeEngine({ players: [sourcePlayer, target] });
        e.skillRegistry.attachToPlayer(sourcePlayer, ['tieji']);
        skill = new TiejiSkill(TIEJI_META, e);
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
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('context.responded=false → 不重复触发', async () => {
        context.responded = false;
        await skill.onCanRespondShan(context, target);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('sourcePlayer 没有铁骑 → 不触发', async () => {
        // 重新 attach 不带铁骑
        const sp2 = makePlayer('p3', { name: '关羽', skills: ['武圣'] });
        e.skillRegistry.attachToPlayer(sp2, ['武圣']);
        context.sourcePlayer = sp2;
        await skill.onCanRespondShan(context, target);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消 → 不发动', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        await skill.onCanRespondShan(context, target);
        expect(e.performJudge).not.toHaveBeenCalled();
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('玩家确认 + 判定红色（heart）→ context.responded = false', async () => {
        e.performJudge = vi.fn().mockResolvedValue(makeCard({ suit: 'heart' }));
        await skill.onCanRespondShan(context, target);
        expect(context.responded).toBe(false);
        expect(context.reason).toBe('tieqi');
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
        expect(context.reason).toBe('tieqi');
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
