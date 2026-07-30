/**
 * JizhiSkill.test.js
 *
 * 测试 JizhiSkill（集智）的完整功能：
 * 1. 构造与元数据
 * 2. onUseTrick 时点逻辑
 *    - **官方规则修复**：[v2:227](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L227) 普通锦囊限制
 *    - 延时锦囊（乐不思蜀/兵粮寸断/闪电）不触发集智
 *    - 询问 → 摸 1 张牌 + log + emit
 *    - 不发动 → 不摸牌
 * 3. AI 决策
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 dispatchTiming('onUseTrick') 触发
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { JizhiSkill, JIZHI_META } from '../../../src/skills/skills/JizhiSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES } from '../../../src/skills/BaseSkill.js';

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        type: opts.type || 'trick',
        trickType: opts.trickType,  // 'normal' | 'delay' | undefined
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
        handCards: opts.handCards || [],
        skills: opts.skills || ['集智'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) {
            return this.skills?.includes(skillId);
        }
    };
}

function makeEngine(opts = {}) {
    const drawCardsAsync = opts.drawCardsAsync || vi.fn().mockResolvedValue({
        drawn: 1, cards: [makeCard({ key: 'sha', name: '杀' })], source: 'top', skipped: false
    });
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { jizhi: false },
        deck: opts.deck || { draw: vi.fn(), cards: opts.deckCards || [{ id: 'c1', toJSON: () => ({ id: 'c1' }) }] },
        drawCardsAsync,
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(JIZHI_META, JizhiSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('JizhiSkill - 构造与元数据', () => {
    it('元数据应正确（onUseTrick 时点）', () => {
        expect(JIZHI_META.id).toBe('jizhi');
        expect(JIZHI_META.name).toBe('集智');
        expect(JIZHI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(JIZHI_META.type).toBe('active');
        expect(JIZHI_META.triggers).toEqual(['onUseTrick']);
        expect(JIZHI_META.revealBehavior).toBe('prompt');
    });

    it('应继承 ActiveSkill，triggers 包含 onUseTrick', () => {
        const e = makeEngine();
        const skill = new JizhiSkill(JIZHI_META, e);
        expect(skill.id).toBe('jizhi');
        expect(skill.triggers).toEqual(['onUseTrick']);
    });

    it('应注册到 onUseTrick 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1'), ['jizhi']);
        expect(e.skillRegistry.getSubscribedSkillIds('onUseTrick')).toContain('jizhi');
    });
});

// ==================== 2. onUseTrick 时点逻辑（核心）====================
describe('JizhiSkill - onUseTrick 触发逻辑', () => {
    let e, player, skill;
    beforeEach(() => {
        player = makePlayer('p1', { name: '黄月英' });
        e = makeEngine({ players: [player] });
        // 修复（2026-07-25）：通过 attachToPlayer + getPlayerSkill 获取已 attach 的实例
        //   确保 _owner = player，isOwnedBy(ctx.player) 检查才能通过
        e.skillRegistry.attachToPlayer(player, ['jizhi']);
        skill = e.skillRegistry.getPlayerSkill(player, 'jizhi');
    });

    it('**P1 bug 修复**：使用延时锦囊（lebusishu）→ 不触发', async () => {
        const card = makeCard({ key: 'lebusishu', name: '乐不思蜀', trickType: 'delay' });
        await skill.onUseTrick({ player, card, cardKey: 'lebusishu' }, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('**P1 bug 修复**：使用延时锦囊（bingliang）→ 不触发', async () => {
        const card = makeCard({ key: 'bingliang', name: '兵粮寸断', trickType: 'delay' });
        await skill.onUseTrick({ player, card, cardKey: 'bingliang' }, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('**P1 bug 修复**：使用延时锦囊（shandian）→ 不触发', async () => {
        const card = makeCard({ key: 'shandian', name: '闪电', trickType: 'delay' });
        await skill.onUseTrick({ player, card, cardKey: 'shandian' }, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('使用普通锦囊（wuzhong 无中生有）→ 询问 + 摸 1 张', async () => {
        const card = makeCard({ key: 'wuzhong', name: '无中生有', trickType: 'normal' });
        await skill.onUseTrick({ player, card, cardKey: 'wuzhong' }, player);
        expect(e.askSkillUse).toHaveBeenCalledWith(player, expect.objectContaining({
            responseType: 'jizhi',
            skillName: '集智'
        }));
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 1, expect.objectContaining({ reason: 'jizhi' }));
    });

    it('使用普通锦囊（juedou 决斗）→ 触发', async () => {
        const card = makeCard({ key: 'juedou', name: '决斗', trickType: 'normal' });
        await skill.onUseTrick({ player, card, cardKey: 'juedou' }, player);
        expect(e.askSkillUse).toHaveBeenCalled();
    });

    it('玩家不发动 → 不摸牌', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const card = makeCard({ key: 'wuzhong', trickType: 'normal' });
        await skill.onUseTrick({ player, card, cardKey: 'wuzhong' }, player);
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('玩家已死亡 → 不触发', async () => {
        player.isDead = true;
        const card = makeCard({ key: 'wuzhong', trickType: 'normal' });
        await skill.onUseTrick({ player, card, cardKey: 'wuzhong' }, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('发动后应亮将 + emit skill_activated', async () => {
        const card = makeCard({ key: 'wuzhong', trickType: 'normal' });
        await skill.onUseTrick({ player, card, cardKey: 'wuzhong' }, player);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '集智');
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: player.id, skillId: 'jizhi'
        }));
    });
});

// ==================== 3. AI 决策 ====================
describe('JizhiSkill - AI 决策', () => {
    it('AI: 牌堆 >= 1 → 发动', () => {
        const e = makeEngine();
        const skill = new JizhiSkill(JIZHI_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), {}, {});
        expect(result.activate).toBe(true);
    });

    it('AI: 牌堆空 → 不发动', () => {
        const e = makeEngine({ deck: { cards: [], draw: vi.fn() } });
        const skill = new JizhiSkill(JIZHI_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), {}, {});
        expect(result.activate).toBe(false);
    });
});

// ==================== 4. 端到端集成 ====================
describe('JizhiSkill - 端到端（dispatchTiming 路由）', () => {
    it('skillMigration.jizhi=true + hasPlayerSkill → 走新类', async () => {
        const player = makePlayer('p1', { skills: ['集智'] });
        const e = makeEngine({ players: [player], skillMigration: { jizhi: true } });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['jizhi']);

        const card = makeCard({ key: 'wuzhong', trickType: 'normal' });
        await e.skillRegistry.dispatchTiming('onUseTrick', { card, cardKey: 'wuzhong', player }, player);
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 1, expect.objectContaining({ reason: 'jizhi' }));
    });

    it('skillMigration.jizhi=false → 兜底（不在本测试范围内）', () => {
        const e = makeEngine({ skillMigration: { jizhi: false } });
        expect(e.skillMigration.jizhi).toBe(false);
    });
});
