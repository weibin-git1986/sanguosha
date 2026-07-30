/**
 * MashuSkill.test.js
 *
 * 测试 MashuSkill（马术）的完整功能：
 * 1. 构造与元数据
 * 2. getDistanceModifier 距离修正
 *    - from 存活 + from != to → -1
 *    - from 死亡 → 0
 *    - from == to → 0
 * 3. 不需时点监听（triggers=[]）
 * 4. 与 SkillRegistry 集成（getDistanceModifier 聚合查询）
 * 5. 端到端：模拟 GameEngine.handleTimingModifyDistance 完整流程
 * 6. 亮将逻辑（2026-07-24 修复）
 *    - shouldRevealForCardUse 返回 false（取消用牌前自动询问）
 *    - canRevealManually 返回 true（改为玩家主动亮将）
 *    - manualReveal 元数据标记
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { MashuSkill, MASHU_META } from '../../../src/skills/skills/MashuSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { BaseSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead ?? false,
        handCards: opts.handCards || [],
        skills: opts.skills || ['马术'],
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
        skillMigration: opts.skillMigration || { mashu: false },
        log: () => {},
        emit: () => {},
        revealHiddenSkillIfNeeded: () => {}
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(MASHU_META, MashuSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('MashuSkill - 构造与元数据', () => {
    it('元数据应正确', () => {
        expect(MASHU_META.id).toBe('mashu');
        expect(MASHU_META.name).toBe('马术');
        expect(MASHU_META.source).toBe(SKILL_SOURCES.HERO);
        expect(MASHU_META.type).toBe('locked');
        expect(MASHU_META.triggers).toEqual([]);  // 不监听时点
        expect(MASHU_META.revealBehavior).toBe('prompt');
        // 2026-07-24 修正：马术改为主动亮将（manualReveal: true）
        expect(MASHU_META.manualReveal).toBe(true);
        expect(MASHU_META.description).toBe('锁定技，你计算与其他角色的距离-1。');
    });

    it('应继承 LockedSkill，triggers=[]', () => {
        const e = makeEngine();
        const skill = new MashuSkill(MASHU_META, e);
        expect(skill.id).toBe('mashu');
        expect(skill.triggers).toEqual([]);
    });
});

// ==================== 6. 亮将逻辑（2026-07-24 修复） ====================
describe('MashuSkill - 亮将逻辑（2026-07-24 修复）', () => {
    let e, skill;
    beforeEach(() => {
        e = makeEngine();
        skill = new MashuSkill(MASHU_META, e);
    });

    it('shouldRevealForCardUse 应返回 false（取消用牌前自动询问）', () => {
        // 原逻辑：对距离限制卡牌（杀/顺手牵羊/兵粮寸断）返回 true
        // 问题：对距离1的目标出杀也会触发亮将询问，不合理
        // 修复：改为返回 false，由玩家主动点击马术按钮亮将
        expect(skill.shouldRevealForCardUse({ key: 'sha' }, 'sha')).toBe(false);
        expect(skill.shouldRevealForCardUse({ key: 'shunshou' }, 'shunshou')).toBe(false);
        expect(skill.shouldRevealForCardUse({ key: 'bingliang' }, 'bingliang')).toBe(false);
        expect(skill.shouldRevealForCardUse({ key: 'guohe' }, 'guohe')).toBe(false);
    });

    it('canRevealManually 应返回 true（支持玩家主动亮将）', () => {
        // 2026-07-24 新增：马术可由玩家在出牌阶段主动点击亮将
        // 亮将后距离修正自然生效（getDistanceModifier 的 isHidden 守卫放行）
        expect(skill.canRevealManually()).toBe(true);
    });

    it('manualReveal 元数据应正确同步到技能实例', () => {
        expect(skill.manualReveal).toBe(true);
    });

    it('BaseSkill 默认 canRevealManually 应返回 false', () => {
        // 验证 BaseSkill 默认行为：普通锁定技不显示主动亮将按钮
        const defaultSkill = new BaseSkill({ id: 'test_skill' }, e);
        expect(defaultSkill.canRevealManually()).toBe(false);
    });
});

// ==================== 2. getDistanceModifier 距离修正 ====================
describe('MashuSkill - getDistanceModifier', () => {
    let e, skill, from, to;
    beforeEach(() => {
        e = makeEngine();
        skill = new MashuSkill(MASHU_META, e);
        from = makePlayer('p1', { name: '马超' });
        to = makePlayer('p2', { name: '关羽' });
        // 2026-07-26 修复（Bug 3）：通过 onAttach 设置 _owner，使 isOwnedBy 检查通过
        skill.onAttach(from);
    });

    it('from 存活 + from != to → 距离 -1', () => {
        const result = skill.getDistanceModifier(from, to, {});
        expect(result).toBe(-1);
    });

    it('from 死亡 → 0（不生效）', () => {
        from.isDead = true;
        const result = skill.getDistanceModifier(from, to, {});
        expect(result).toBe(0);
    });

    it('from == to → 0（不对自己生效）', () => {
        const result = skill.getDistanceModifier(from, from, {});
        expect(result).toBe(0);
    });

    it('接受 ctx 参数（不抛错）', () => {
        const ctx = { phase: 'use' };
        expect(() => skill.getDistanceModifier(from, to, ctx)).not.toThrow();
    });

    // 2026-07-26 新增（Bug 3 回归测试）：非技能拥有者不获得距离修正
    it('非技能拥有者 → 0（Bug 3 修复：owner 检查）', () => {
        // skill 的 owner 是 from（马超），但传入 otherPlayer 作为起点
        // 修复前：缺少 isOwnedBy 检查，otherPlayer 也能获得 -1 距离修正
        // 修复后：仅技能拥有者享受距离修正
        const otherPlayer = makePlayer('p3', { name: '黄月英' });
        const result = skill.getDistanceModifier(otherPlayer, to, {});
        expect(result).toBe(0);
    });
});

// ==================== 3. 不需时点监听 ====================
describe('MashuSkill - 不需时点监听', () => {
    it('dispatchTiming("canRespondShan") 不应触发马术', async () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['mashu']);

        const context = { responded: true };
        await e.skillRegistry.dispatchTiming('canRespondShan', context, player);
        // 没有任何效果
    });
});

// ==================== 4. 与 SkillRegistry 集成 ====================
describe('MashuSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['mashu']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'mashu')).toBe(true);
    });

    it('getDistanceModifier 聚合调用（模拟 GameEngine.handleTimingModifyDistance）', () => {
        const e = makeEngine();
        const from = makePlayer('p1');
        const to = makePlayer('p2');
        e.skillRegistry.attachToPlayer(from, ['mashu']);

        const modifier = e.skillRegistry.getDistanceModifier(from, to, {});
        expect(modifier).toBe(-1);
    });
});

// ==================== 5. 端到端：模拟 handleTimingModifyDistance 守卫路径 ====================
describe('MashuSkill - 端到端：handleTimingModifyDistance 守卫', () => {
    it('skillMigration.mashu=false → 走旧逻辑（无新类干扰）', () => {
        const e = makeEngine({ skillMigration: { mashu: false } });
        const from = makePlayer('p1');
        const to = makePlayer('p2');
        e.skillRegistry.attachToPlayer(from, ['mashu']);

        // 模拟旧路径：直接 hasSkill 判断
        let distance = 2;
        if (from.hasSkill('马术')) {
            distance -= 1;
        }
        expect(distance).toBe(1);
    });

    it('skillMigration.mashu=true → 走新类 getDistanceModifier', () => {
        const e = makeEngine({ skillMigration: { mashu: true } });
        const from = makePlayer('p1');
        const to = makePlayer('p2');
        e.skillRegistry.attachToPlayer(from, ['mashu']);

        // 模拟新路径：聚合查询
        let distance = 2;
        if (e.skillMigration?.mashu && e.skillRegistry?.hasPlayerSkill(from, 'mashu')) {
            const modifier = e.skillRegistry.getDistanceModifier(from, to, {});
            distance += modifier;
        }
        expect(distance).toBe(1);
    });

    it('玩家没有马术时，modifier = 0', () => {
        const e = makeEngine({ skillMigration: { mashu: true } });
        const from = makePlayer('p1', { skills: [] });  // 无马术
        const to = makePlayer('p2');
        // 不 attach 马术
        const modifier = e.skillRegistry.getDistanceModifier(from, to, {});
        expect(modifier).toBe(0);
    });
});
