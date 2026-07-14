/**
 * TianyiSkill.test.js
 *
 * 测试 TianyiSkill（天义）的完整功能：
 * 1. 构造与元数据
 * 2. onActivateSkill 时点逻辑
 *    - 限次检查（出牌阶段限一次）
 *    - 询问发动
 *    - 选目标
 *    - 手牌检查
 *    - 拼点赢 → 设 tianyiActive/tianyiWon + 触发 sha 多目标/无视距离/防具
 *    - 拼点输 → 设 shaDisabled
 *    - 拼点平局 → 设 shaDisabled
 *    - 回合失效保护
 * 3. AI 决策（aiShouldActivate）
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 onActivateSkill 时点触发
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TianyiSkill, TIANYI_META } from '../../../src/skills/skills/TianyiSkill.js';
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
        handCards: opts.handCards || [makeCard()],
        skills: opts.skills || ['天义'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        // 修复（2026-07-14）：天义状态迁移到 markers.tianyi 命名空间
        //   原 tianyiActive/tianyiWon/shaDisabled 裸字段已删除
        hasSkill(skillId) {
            return this.skills?.includes(skillId);
        }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        turnCount: opts.turnCount || 1,
        phase: opts.phase || 'play',
        skillMigration: opts.skillMigration || { tianyi: false },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        requestPlayerChoice: opts.requestPlayerChoice || opts.skillExecutor?.requestPlayerChoice || vi.fn().mockResolvedValue({ target: opts.targets?.[0] || null }),
        executePindian: opts.executePindian || vi.fn().mockResolvedValue({
            success: true,
            winner: opts.winner || null,
            isTie: opts.isTie || false
        }),
        getCurrentPlayer: opts.getCurrentPlayer || vi.fn(() => opts.players?.[0] || null),
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(TIANYI_META, TianyiSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('TianyiSkill - 构造与元数据', () => {
    it('元数据应正确（onActivateSkill + selectTargets_filter + turnEndAfter 时点）', () => {
        expect(TIANYI_META.id).toBe('tianyi');
        expect(TIANYI_META.name).toBe('天义');
        expect(TIANYI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(TIANYI_META.type).toBe('active');
        expect(TIANYI_META.triggers).toEqual(['onActivateSkill', 'selectTargets_filter', 'turnEndAfter']);
        expect(TIANYI_META.revealBehavior).toBe('prompt');
        expect(TIANYI_META.maxUses).toBe(1);
    });

    it('应继承 ActiveSkill，triggers 包含 onActivateSkill + selectTargets_filter + turnEndAfter', () => {
        const e = makeEngine();
        const skill = new TianyiSkill(TIANYI_META, e);
        expect(skill.id).toBe('tianyi');
        expect(skill.name).toBe('天义');
        expect(skill.triggers).toEqual(['onActivateSkill', 'selectTargets_filter', 'turnEndAfter']);
    });

    it('应注册到 onActivateSkill 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['天义'] }), ['tianyi']);
        expect(e.skillRegistry.getSubscribedSkillIds('onActivateSkill')).toContain('tianyi');
    });
});

// ==================== 2. onActivateSkill 限次检查 ====================
describe('TianyiSkill - onActivateSkill 限次检查', () => {
    let e, player;
    beforeEach(() => {
        player = makePlayer('p1', { name: '太史慈' });
        e = makeEngine({ players: [player] });
    });

    it('本阶段已发动过 → 不再询问', async () => {
        player.markers.tianyi = { usedThisPhase: true };
        await new TianyiSkill(TIANYI_META, e).onActivateSkill({ player }, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('无其他玩家 → 跳过', async () => {
        const emptyEngine = makeEngine({ players: [player] });
        await new TianyiSkill(TIANYI_META, emptyEngine).onActivateSkill({ player }, player);
        expect(emptyEngine.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家已死亡 → 跳过', async () => {
        player.isDead = true;
        await new TianyiSkill(TIANYI_META, e).onActivateSkill({ player }, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 3. onActivateSkill 发动流程 ====================
describe('TianyiSkill - onActivateSkill 发动流程', () => {
    let e, player, target;
    beforeEach(() => {
        player = makePlayer('p1', { name: '太史慈' });
        target = makePlayer('p2', { name: '对手' });
        e = makeEngine({ players: [player, target] });
    });

    it('玩家取消发动 → 不调拼点', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new TianyiSkill(TIANYI_META, e).onActivateSkill({ player }, player);
        expect(e.executePindian).not.toHaveBeenCalled();
    });

    it('发动 → 调 executePindian', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ target });
        await new TianyiSkill(TIANYI_META, e).onActivateSkill({ player }, player);
        expect(e.executePindian).toHaveBeenCalledWith(
            player,
            target,
            expect.objectContaining({ skillName: '天义' })
        );
    });

    it('选目标后 target 无手牌 → 跳过拼点', async () => {
        target.handCards = [];
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ target });
        await new TianyiSkill(TIANYI_META, e).onActivateSkill({ player }, player);
        expect(e.executePindian).not.toHaveBeenCalled();
    });

    it('玩家无手牌 → 跳过拼点', async () => {
        player.handCards = [];
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ target });
        await new TianyiSkill(TIANYI_META, e).onActivateSkill({ player }, player);
        expect(e.executePindian).not.toHaveBeenCalled();
    });

    it('拼点成功后标记限次', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ target });
        await new TianyiSkill(TIANYI_META, e).onActivateSkill({ player }, player);
        expect(player.markers.tianyi.usedThisPhase).toBe(true);
    });
});

// ==================== 4. 拼点结果处理 ====================
describe('TianyiSkill - 拼点结果处理', () => {
    let e, player, target;
    beforeEach(() => {
        player = makePlayer('p1', { name: '太史慈' });
        target = makePlayer('p2', { name: '对手' });
        e = makeEngine({ players: [player, target] });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ target });
    });

    it('拼点赢 → 设 markers.tianyi.won=true + emit tianyi_win', async () => {
        e.executePindian = vi.fn().mockResolvedValue({ success: true, winner: player, isTie: false });
        await new TianyiSkill(TIANYI_META, e).onActivateSkill({ player }, player);
        // 修复（2026-07-14）：状态迁移到 markers.tianyi.won（合并原 tianyiActive + tianyiWon）
        expect(player.markers.tianyi.won).toBe(true);
        expect(player.markers.tianyi.shaDisabled).toBeUndefined();
        expect(e.emit).toHaveBeenCalledWith('tianyi_win', expect.objectContaining({ playerId: player.id }));
    });

    it('拼点输 → 设 markers.tianyi.shaDisabled=true + emit tianyi_lose', async () => {
        e.executePindian = vi.fn().mockResolvedValue({ success: true, winner: target, isTie: false });
        await new TianyiSkill(TIANYI_META, e).onActivateSkill({ player }, player);
        // 修复（2026-07-14）：状态迁移到 markers.tianyi.shaDisabled
        expect(player.markers.tianyi.shaDisabled).toBe(true);
        expect(player.markers.tianyi.won).toBeUndefined();
        expect(e.emit).toHaveBeenCalledWith('tianyi_lose', expect.objectContaining({ playerId: player.id }));
    });

    it('拼点平局 → 设 markers.tianyi.shaDisabled=true', async () => {
        e.executePindian = vi.fn().mockResolvedValue({ success: true, winner: null, isTie: true });
        await new TianyiSkill(TIANYI_META, e).onActivateSkill({ player }, player);
        expect(player.markers.tianyi.shaDisabled).toBe(true);
    });

    it('拼点失败 → 不设状态', async () => {
        e.executePindian = vi.fn().mockResolvedValue({ success: false });
        await new TianyiSkill(TIANYI_META, e).onActivateSkill({ player }, player);
        expect(player.markers?.tianyi?.won).toBeFalsy();
        expect(player.markers?.tianyi?.shaDisabled).toBeFalsy();
    });
});

// ==================== 5. 回合失效保护 ====================
describe('TianyiSkill - 回合失效保护', () => {
    it('拼点异步后回合已变更 → 状态不设 + 返回 expired', async () => {
        const player = makePlayer('p1', { name: '太史慈' });
        const target = makePlayer('p2', { name: '对手' });
        const e = makeEngine({ players: [player, target] });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ target });
        e.executePindian = vi.fn().mockResolvedValue({ success: true, winner: player, isTie: false });
        e.getCurrentPlayer = vi.fn(() => makePlayer('p3', { name: '其他' }));  // 拼点后当前玩家变了
        const result = await new TianyiSkill(TIANYI_META, e).onActivateSkill({ player }, player);
        expect(result.expired).toBe(true);
        expect(player.markers?.tianyi?.won).toBeFalsy();
        expect(player.markers?.tianyi?.shaDisabled).toBeFalsy();
    });
});

// ==================== 6. AI 决策 ====================
describe('TianyiSkill - AI 决策', () => {
    let e, player, target;
    beforeEach(() => {
        player = makePlayer('p1', { name: '太史慈' });
        target = makePlayer('p2', { name: '对手' });
        e = makeEngine({ players: [player, target] });
    });

    it('本阶段已发动过 → 不再发动', () => {
        player.markers.tianyi = { usedThisPhase: true };
        const result = new TianyiSkill(TIANYI_META, e).aiShouldActivate(player);
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('already_used_this_phase');
    });

    it('无手牌 → 不发动', () => {
        player.handCards = [];
        const result = new TianyiSkill(TIANYI_META, e).aiShouldActivate(player);
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_hand_cards');
    });

    it('所有对手无手牌 → 不发动', () => {
        target.handCards = [];
        const result = new TianyiSkill(TIANYI_META, e).aiShouldActivate(player);
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_valid_targets');
    });

    it('手牌数充足 → 倾向发动', () => {
        player.handCards = [makeCard(), makeCard(), makeCard()];
        const result = new TianyiSkill(TIANYI_META, e).aiShouldActivate(player);
        expect(result.activate).toBe(true);
    });
});

// ==================== 7. SkillRegistry 集成 ====================
describe('TianyiSkill - SkillRegistry 集成', () => {
    it('通过 dispatchTiming("onActivateSkill") 触发', async () => {
        const player = makePlayer('p1', { name: '太史慈' });
        const target = makePlayer('p2', { name: '对手' });
        const e = makeEngine({ players: [player, target] });
        e.skillMigration.tianyi = true;
        e.skillRegistry.attachToPlayer(player, ['tianyi']);
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await e.skillRegistry.dispatchTiming('onActivateSkill', { player }, player);
        expect(e.askSkillUse).toHaveBeenCalled();
    });
});
