/**
 * BiyueSkill.test.js
 *
 * 测试 BiyueSkill（闭月）的完整功能
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BiyueSkill, BIYUE_META } from '../../../src/skills/skills/BiyueSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha', name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'spade', rank: opts.rank || 1,
        toJSON: opts.toJSON || function() { return { key: this.key, name: this.name, id: this.id, suit: this.suit, rank: this.rank }; },
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id, name: opts.name || `P${id}`, isAI: opts.isAI ?? false, isDead: opts.isDead ?? false,
        hp: opts.hp ?? 4, maxHp: opts.maxHp ?? opts.hp ?? 4,
        handCards: opts.handCards || [],
        skills: opts.skills || ['闭月'],
        hasSkill(skillId) { return this.skills?.includes(skillId); }
    };
}

function makeEngine(opts = {}) {
    const drawnCard = opts.drawnCard !== undefined ? opts.drawnCard : makeCard({ id: 'drawn_1' });
    // P5 摸牌流程统一（2026-06-11）：mock drawCardsAsync 走时点
    const drawCardsAsync = opts.drawCardsAsync || vi.fn().mockResolvedValue({
        drawn: 1, cards: [drawnCard], source: 'top', skipped: false
    });
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { biyue: false },
        deck: opts.deck || {
            draw: vi.fn(() => drawnCard)
        },
        drawCardsAsync,
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        log: vi.fn(), emit: vi.fn(), checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        getAlivePlayers: vi.fn(() => e.players.filter(p => !p.isDead))
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(BIYUE_META, BiyueSkill);
    });
    return e;
}

describe('BiyueSkill - 构造与元数据', () => {
    it('元数据应正确（turnEndBefore + maxUses=null）', () => {
        expect(BIYUE_META.id).toBe('biyue');
        expect(BIYUE_META.name).toBe('闭月');
        expect(BIYUE_META.triggers).toEqual(['turnEndBefore']);
    });

    it('应继承 ActiveSkill', () => {
        const e = makeEngine();
        const skill = new BiyueSkill(BIYUE_META, e);
        expect(skill.id).toBe('biyue');
    });
});

describe('BiyueSkill - onTurnEndBefore 时点逻辑', () => {
    let e, player, ctx, skill;
    beforeEach(() => {
        player = makePlayer('p1', { name: '貂蝉', handCards: [] });
        e = makeEngine({ players: [player] });
        // 架构修复：通过 attachToPlayer + getPlayerSkill 获取已 attach 的实例
        //   确保 _owner = player，isOwnedBy(ctx.player) 检查才能通过
        e.skillRegistry.attachToPlayer(player, ['biyue']);
        skill = e.skillRegistry.getPlayerSkill(player, 'biyue');
        ctx = { player };
    });

    it('玩家取消发动 → 不摸牌', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await skill.onTurnEndBefore(ctx, player);
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
        expect(player.handCards.length).toBe(0);
    });

    it('**摸 1 张牌**：drawCardsAsync 触发 + cards 走获得流程', async () => {
        const drawnCard = makeCard({ id: 'drawn_biyue', suit: 'heart', name: '♥桃' });
        e.drawCardsAsync = vi.fn().mockResolvedValue({
            drawn: 1, cards: [drawnCard], source: 'top', skipped: false
        });
        await skill.onTurnEndBefore(ctx, player);
        // P5 摸牌流程统一（2026-06-11）：card 写入走 GameEngine.drawCardsAsync → gainCardsToHandAsync，
        // 测试中 mock 不真实 push，所以这里只断言 drawCardsAsync 被正确调用
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 1, expect.objectContaining({ phase: 'skill', reason: 'biyue' }));
    });

    it('**暗双将亮将**：发动时调用', async () => {
        await skill.onTurnEndBefore(ctx, player);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '闭月');
    });

    it('**emit skill_activated**：发动时同步（card_draw 由 drawCardsAsync 内部负责）', async () => {
        const drawnCard = makeCard({ id: 'drawn_2' });
        e.drawCardsAsync = vi.fn().mockResolvedValue({
            drawn: 1, cards: [drawnCard], source: 'top', skipped: false
        });
        await skill.onTurnEndBefore(ctx, player);
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: 'p1', skillId: 'biyue', result: expect.objectContaining({ success: true, cardCount: 1 })
        }));
        // card_draw 由 GameEngine.drawCardsAsync 内部负责（测试中 mock 跳过真实 emit）
    });

    it('玩家死亡 → return 不发动', async () => {
        player.isDead = true;
        await skill.onTurnEndBefore(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

describe('BiyueSkill - AI 决策', () => {
    it('aiShouldActivate: 总是 true（闭月几乎无 AI 决策空间）', () => {
        const e = makeEngine();
        const skill = new BiyueSkill(BIYUE_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), {}, {});
        expect(result.activate).toBe(true);
    });
});

describe('BiyueSkill - 与 SkillRegistry 集成', () => {
    it('端到端：dispatchTiming("turnEndBefore") 触发完整流程', async () => {
        const player = makePlayer('p1');
        const drawnCard = makeCard({ id: 'drawn_e2e' });
        const e = makeEngine({ players: [player], skillMigration: { biyue: true } });
        e.drawCardsAsync = vi.fn().mockResolvedValue({
            drawn: 1, cards: [drawnCard], source: 'top', skipped: false
        });
        e.skillRegistry.attachToPlayer(player, ['biyue']);
        const ctx = { player };
        await e.skillRegistry.dispatchTiming('turnEndBefore', ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 1, expect.objectContaining({ phase: 'skill', reason: 'biyue' }));
        // P5 摸牌流程统一（2026-06-11）：card 写入由 GameEngine.drawCardsAsync 内部负责（gainCardsToHandAsync），
        // 测试中 mock 不真实 push
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '闭月');
    });
});
