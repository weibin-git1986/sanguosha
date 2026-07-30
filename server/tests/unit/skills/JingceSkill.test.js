/**
 * JingceSkill.test.js
 *
 * 测试 JingceSkill（精策）的完整功能：
 * 1. 构造与元数据
 * 2. onPlayAfter 时点逻辑
 *    - 条件判断（cardsUsedThisTurn >= player.hp）
 *    - 询问（askSkillUse）
 *    - 发动 → drawCards(2) + log + emit
 *    - 不发动 → 不摸牌
 *    - 条件不满足 → 不询问
 * 3. AI 决策（aiShouldActivate）
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 SkillRegistry.dispatchTiming('playAfter') 触发
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { JingceSkill, JINGCE_META } from '../../../src/skills/skills/JingceSkill.js';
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
        handCards: opts.handCards || [],
        skills: opts.skills || ['精策'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        cardsUsedThisTurn: opts.cardsUsedThisTurn ?? 0,
        drawCards: vi.fn((count, deck) => {
            const drawn = [];
            for (let i = 0; i < count; i++) {
                const card = makeCard({ key: 'sha', name: '杀' });
                drawn.push(card);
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
        cards: [makeCard({ key: 'sha', name: '杀' }), makeCard({ key: 'shan', name: '闪' })],
        source: 'top',
        skipped: false
    });
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { jingce: false },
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
        registry.registerSkillClass(JINGCE_META, JingceSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('JingceSkill - 构造与元数据', () => {
    it('元数据应正确（playAfter 时点）', () => {
        expect(JINGCE_META.id).toBe('jingce');
        expect(JINGCE_META.name).toBe('精策');
        expect(JINGCE_META.source).toBe(SKILL_SOURCES.HERO);
        expect(JINGCE_META.type).toBe('active');
        expect(JINGCE_META.triggers).toEqual(['playAfter']);
        expect(JINGCE_META.revealBehavior).toBe('prompt');
        expect(JINGCE_META.description).toContain('出牌阶段结束时');
    });

    it('应继承 ActiveSkill，triggers 包含 playAfter', () => {
        const e = makeEngine();
        const skill = new JingceSkill(JINGCE_META, e);
        expect(skill.id).toBe('jingce');
        expect(skill.name).toBe('精策');
        expect(skill.triggers).toEqual(['playAfter']);
    });

    it('应注册到 playAfter 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['精策'] }), ['jingce']);
        expect(e.skillRegistry.getSubscribedSkillIds('playAfter')).toContain('jingce');
    });
});

// ==================== 2. onPlayAfter 条件判断 ====================
describe('JingceSkill - onPlayAfter 条件判断', () => {
    let e, player, skill, context;
    beforeEach(() => {
        player = makePlayer('p1', { name: '郭淮' });
        e = makeEngine({ players: [player] });
        // 修复（2026-07-25）：通过 attachToPlayer + getPlayerSkill 获取已 attach 的实例
        //   确保 _owner = player，isOwnedBy(phaseCtx.player) 检查才能通过
        e.skillRegistry.attachToPlayer(player, ['jingce']);
        skill = e.skillRegistry.getPlayerSkill(player, 'jingce');
        context = { player };
    });

    it('使用牌数 < HP → 不询问', async () => {
        player.hp = 4;
        player.cardsUsedThisTurn = 2;  // 2 < 4
        await skill.onPlayAfter(context, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('使用牌数 == HP → 询问', async () => {
        player.hp = 4;
        player.cardsUsedThisTurn = 4;
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await skill.onPlayAfter(context, player);
        expect(e.askSkillUse).toHaveBeenCalled();
    });

    it('使用牌数 > HP → 询问', async () => {
        player.hp = 2;
        player.cardsUsedThisTurn = 5;
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await skill.onPlayAfter(context, player);
        expect(e.askSkillUse).toHaveBeenCalled();
    });

    it('cardsUsedThisTurn 未初始化为 0 → 当 0 处理', async () => {
        player.hp = 0;  // 已死亡会被前面 if 过滤掉
        // 这里直接测条件判断：cardsUsedThisTurn=undefined, hp=1 → 0 < 1 → 不询问
        player.hp = 1;
        player.cardsUsedThisTurn = undefined;
        await skill.onPlayAfter(context, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('HP=1 + cardsUsed=0 → 0 >= 1 不成立，不询问', async () => {
        player.hp = 1;
        player.cardsUsedThisTurn = 0;
        await skill.onPlayAfter(context, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 3. onPlayAfter 发动逻辑 ====================
describe('JingceSkill - onPlayAfter 发动逻辑', () => {
    let e, player, skill, context;
    beforeEach(() => {
        player = makePlayer('p1', { name: '郭淮', hp: 3, cardsUsedThisTurn: 3 });
        e = makeEngine({ players: [player] });
        // 修复（2026-07-25）：通过 attachToPlayer + getPlayerSkill 获取已 attach 的实例
        //   确保 _owner = player，isOwnedBy(phaseCtx.player) 检查才能通过
        e.skillRegistry.attachToPlayer(player, ['jingce']);
        skill = e.skillRegistry.getPlayerSkill(player, 'jingce');
        context = { player };
    });

    it('玩家确认发动 → drawCardsAsync(2)', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await skill.onPlayAfter(context, player);
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 2, expect.objectContaining({ phase: 'skill', reason: 'jingce' }));
    });

    it('玩家取消发动 → 不摸牌', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await skill.onPlayAfter(context, player);
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('发动时调用暗双将亮将', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await skill.onPlayAfter(context, player);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '精策');
    });

    it('不发动时不调用暗双将亮将', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await skill.onPlayAfter(context, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('发动时输出 log + emit skill_activated + emit card_draw', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await skill.onPlayAfter(context, player);
        expect(e.log).toHaveBeenCalled();
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: 'p1',
            skillId: 'jingce',
            result: expect.objectContaining({ drawCount: 2 })
        }));
        // P5 摸牌流程统一（2026-06-11）：card_draw 由 drawCardsAsync 内部负责，测试中 mock 跳过真实 emit
        // 验证 drawCardsAsync 被调用即可
        expect(e.drawCardsAsync).toHaveBeenCalled();
    });

    it('不发动时只 emit skill_activated？不应该有 emit（被 cancel 拦截）', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await skill.onPlayAfter(context, player);
        expect(e.emit).not.toHaveBeenCalledWith('skill_activated', expect.objectContaining({ skillId: 'jingce' }));
    });
});

// ==================== 4. AI 决策 ====================
describe('JingceSkill - AI 决策', () => {
    it('aiShouldActivate 条件不满足 → 不发动', () => {
        const e = makeEngine();
        const skill = new JingceSkill(JINGCE_META, e);
        const player = makePlayer('p1', { hp: 4, cardsUsedThisTurn: 2 });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('cards_used_less_than_hp');
    });

    it('aiShouldActivate 条件满足 → 发动', () => {
        const e = makeEngine();
        const skill = new JingceSkill(JINGCE_META, e);
        const player = makePlayer('p1', { hp: 3, cardsUsedThisTurn: 3 });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('draw_extra_cards');
    });

    it('aiSelectTarget 返回 null（无目标）', () => {
        const e = makeEngine();
        const skill = new JingceSkill(JINGCE_META, e);
        const result = skill.aiSelectTarget(makePlayer('p1'), [], {}, {});
        expect(result).toBeNull();
    });
});

// ==================== 5. 与 SkillRegistry 集成 ====================
describe('JingceSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['jingce']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'jingce')).toBe(true);
    });

    it('端到端：dispatchTiming("playAfter") 触发完整流程', async () => {
        const player = makePlayer('p1', { hp: 3, cardsUsedThisTurn: 3 });
        const e = makeEngine({ players: [player], skillMigration: { jingce: true } });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['jingce']);

        const context = { player };
        await e.skillRegistry.dispatchTiming('playAfter', context, player);

        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 2, expect.objectContaining({ phase: 'skill', reason: 'jingce' }));
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '精策');
    });

    it('端到端：条件不满足 → 不询问', async () => {
        const player = makePlayer('p1', { hp: 4, cardsUsedThisTurn: 2 });
        const e = makeEngine({ players: [player], skillMigration: { jingce: true } });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['jingce']);

        const context = { player };
        await e.skillRegistry.dispatchTiming('playAfter', context, player);

        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });
});
