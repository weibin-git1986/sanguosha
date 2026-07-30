/**
 * LianyingSkill.test.js
 *
 * 测试 LianyingSkill（连营）的完整功能：
 * 1. 构造与元数据
 * 2. onCardLost_After 时点逻辑
 *    - **官方规则触发条件**：失去最后一张手牌时（handCards.length === 0）
 *    - 询问 → 摸 1 张牌 + log + emit
 *    - 不发动 → 不摸牌
 *    - 还有手牌 → 不触发
 * 3. AI 决策
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 dispatchTiming('cardLost_after') 触发
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LianyingSkill, LIANYING_META } from '../../../src/skills/skills/LianyingSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES } from '../../../src/skills/BaseSkill.js';

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'spade',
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
        skills: opts.skills || ['连营'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) {
            return this.skills?.includes(skillId);
        }
    };
}

function makeEngine(opts = {}) {
    const drawCardsAsync = opts.drawCardsAsync || vi.fn().mockResolvedValue({
        drawn: 1, cards: [makeCard({ key: 'sha' })], source: 'top', skipped: false
    });
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { lianying: false },
        deck: opts.deck || { draw: vi.fn() },
        drawCardsAsync,
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(LIANYING_META, LianyingSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('LianyingSkill - 构造与元数据', () => {
    it('元数据应正确（cardLost_after 时点）', () => {
        expect(LIANYING_META.id).toBe('lianying');
        expect(LIANYING_META.name).toBe('连营');
        expect(LIANYING_META.source).toBe(SKILL_SOURCES.HERO);
        expect(LIANYING_META.type).toBe('active');
        expect(LIANYING_META.triggers).toEqual(['cardLost_after']);
        expect(LIANYING_META.revealBehavior).toBe('prompt');
    });

    it('应继承 ActiveSkill，triggers 包含 cardLost_after', () => {
        const e = makeEngine();
        const skill = new LianyingSkill(LIANYING_META, e);
        expect(skill.id).toBe('lianying');
        expect(skill.triggers).toEqual(['cardLost_after']);
    });

    it('应注册到 cardLost_after 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1'), ['lianying']);
        expect(e.skillRegistry.getSubscribedSkillIds('cardLost_after')).toContain('lianying');
    });
});

// ==================== 2. onCardLost_After 时点逻辑（核心）====================
describe('LianyingSkill - onCardLost_After 触发逻辑', () => {
    let e, player, skill;
    beforeEach(() => {
        player = makePlayer('p1', { name: '陆逊', handCards: [] });
        e = makeEngine({ players: [player] });
        // 修复（2026-07-25）：通过 attachToPlayer + getPlayerSkill 获取已 attach 的实例
        //   确保 _owner = player，isOwnedBy(ctx.player) 检查才能通过
        e.skillRegistry.attachToPlayer(player, ['lianying']);
        skill = e.skillRegistry.getPlayerSkill(player, 'lianying');
    });

    it('失去最后一张手牌（handCards.length=0）→ 询问 + 摸 1 张', async () => {
        const cards = [makeCard({ key: 'sha' })];
        await skill.onCardLost_After({ player, cards }, player);
        expect(e.askSkillUse).toHaveBeenCalledWith(player, expect.objectContaining({
            responseType: 'lianying',
            skillName: '连营'
        }));
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 1, expect.objectContaining({ reason: 'lianying' }));
    });

    it('**官方规则触发条件**：还有手牌 → 不触发', async () => {
        player.handCards = [makeCard({ key: 'shan' })];
        const cards = [makeCard({ key: 'sha' })];
        await skill.onCardLost_After({ player, cards }, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家不发动 → 不摸牌', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const cards = [makeCard({ key: 'sha' })];
        await skill.onCardLost_After({ player, cards }, player);
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('玩家已死亡 → 不触发', async () => {
        player.isDead = true;
        const cards = [makeCard({ key: 'sha' })];
        await skill.onCardLost_After({ player, cards }, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('cards 为空数组 → 不触发', async () => {
        await skill.onCardLost_After({ player, cards: [] }, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('发动后应亮将 + emit skill_activated', async () => {
        const cards = [makeCard({ key: 'sha' })];
        await skill.onCardLost_After({ player, cards }, player);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '连营');
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: player.id, skillId: 'lianying'
        }));
    });
});

// ==================== 3. AI 决策 ====================
describe('LianyingSkill - AI 决策', () => {
    it('AI: 牌堆 >= 1 → 发动（手牌 0 是刚需）', () => {
        const e = makeEngine();
        const skill = new LianyingSkill(LIANYING_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1', { handCards: [] }), {}, {});
        expect(result.activate).toBe(true);
    });

    it('AI: 牌堆空 → 不发动', () => {
        const e = makeEngine({ deck: { cards: [], draw: vi.fn() } });
        const skill = new LianyingSkill(LIANYING_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1', { handCards: [] }), {}, {});
        expect(result.activate).toBe(false);
    });
});

// ==================== 4. 端到端集成 ====================
describe('LianyingSkill - 端到端（dispatchTiming 路由）', () => {
    it('skillMigration.lianying=true + hasPlayerSkill → 走新类', async () => {
        const player = makePlayer('p1', { skills: ['连营'], handCards: [] });
        const e = makeEngine({ players: [player], skillMigration: { lianying: true } });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['lianying']);

        const cards = [makeCard({ key: 'sha' })];
        await e.skillRegistry.dispatchTiming('cardLost_after', { player, cards }, player);
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 1, expect.objectContaining({ reason: 'lianying' }));
    });

    it('还有手牌 → 不触发', async () => {
        const player = makePlayer('p1', { skills: ['连营'], handCards: [makeCard({ key: 'shan' })] });
        const e = makeEngine({ players: [player], skillMigration: { lianying: true } });
        e.skillRegistry.attachToPlayer(player, ['lianying']);

        const cards = [makeCard({ key: 'sha' })];
        await e.skillRegistry.dispatchTiming('cardLost_after', { player, cards }, player);
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });
});
