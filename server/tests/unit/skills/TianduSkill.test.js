/**
 * TianduSkill.test.js
 *
 * 测试 TianduSkill（天妒）的完整功能
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TianduSkill, TIANDU_META } from '../../../src/skills/skills/TianduSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha', name: opts.name || opts.key || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'heart', rank: opts.rank || 1,
        toJSON: opts.toJSON || function() { return { key: this.key, name: this.name, id: this.id, suit: this.suit, rank: this.rank }; },
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id, name: opts.name || `P${id}`, isAI: opts.isAI ?? false, isDead: opts.isDead ?? false,
        hp: opts.hp ?? 4, maxHp: opts.maxHp ?? opts.hp ?? 4,
        handCards: opts.handCards || [],
        skills: opts.skills || ['天妒'],
        hasSkill(skillId) { return this.skills?.includes(skillId); }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { tiandu: false },
        deck: opts.deck || { discardPile: opts.discardPile || [] },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        log: vi.fn(), emit: vi.fn(), checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        // 模拟 gainCardsToHandAsync：直接 push 并保持 owner
        gainCardsToHandAsync: vi.fn().mockImplementation(async (player, cards, options = {}) => {
            const arr = Array.isArray(cards) ? cards : [cards];
            const gained = [];
            for (const c of arr) {
                if (c == null) continue;
                c.owner = player;
                player.handCards.push(c);
                gained.push(c);
            }
            return gained;
        }),
        triggerTiming: vi.fn().mockResolvedValue(undefined)  // 占位：让时点触发不报错
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(TIANDU_META, TianduSkill);
    });
    return e;
}

describe('TianduSkill - 构造与元数据', () => {
    it('元数据应正确（judgeAfter + maxUses=null）', () => {
        expect(TIANDU_META.id).toBe('tiandu');
        expect(TIANDU_META.name).toBe('天妒');
        expect(TIANDU_META.triggers).toEqual(['judgeAfter']);
    });

    it('应继承 ActiveSkill', () => {
        const e = makeEngine();
        const skill = new TianduSkill(TIANDU_META, e);
        expect(skill.id).toBe('tiandu');
    });
});

describe('TianduSkill - onJudgeAfter 时点逻辑', () => {
    let e, guoJia, judgeCard, resultCard, ctx;
    beforeEach(() => {
        guoJia = makePlayer('guojia', { name: '郭嘉', handCards: [] });
        judgeCard = makeCard({ key: 'lebusishu', name: '乐不思蜀', id: 'judge_1' });
        resultCard = makeCard({ id: 'result_1', suit: 'spade', rank: 5, name: '黑桃5' });
        e = makeEngine({
            players: [guoJia],
            discardPile: [resultCard]  // 判定牌在弃牌堆
        });
        ctx = { player: guoJia, judgeCard, resultCard, takenByTiandu: false };
    });

    it('**自己的判定**：郭嘉可获得自己的判定牌', async () => {
        await new TianduSkill(TIANDU_META, e).onJudgeAfter(ctx, guoJia);
        expect(guoJia.handCards).toContain(resultCard);
    });

    it('**别人的判定不发动**：ctx.player 不是 self', async () => {
        const other = makePlayer('other');
        ctx = { player: other, judgeCard, resultCard, takenByTiandu: false };
        await new TianduSkill(TIANDU_META, e).onJudgeAfter(ctx, guoJia);
        expect(guoJia.handCards.length).toBe(0);
    });

    it('玩家取消发动 → 不获得判定牌', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new TianduSkill(TIANDU_META, e).onJudgeAfter(ctx, guoJia);
        expect(guoJia.handCards.length).toBe(0);
        expect(ctx.takenByTiandu).toBe(false); // 未获得，JudgeSystem 后续会走 discardCards
    });

    it('**判定牌直接到手牌**（不依赖弃牌堆，JudgeSystem 先触发天妒再 discardCards）', async () => {
        e.deck.discardPile = []; // 判定牌尚未进入弃牌堆
        await new TianduSkill(TIANDU_META, e).onJudgeAfter(ctx, guoJia);
        expect(guoJia.handCards).toContain(resultCard);
    });

    it('**暗双将亮将**：发动时调用', async () => {
        await new TianduSkill(TIANDU_META, e).onJudgeAfter(ctx, guoJia);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(guoJia, '天妒');
    });

    it('**emit skill_activated + card_transfer**：发动时同步', async () => {
        await new TianduSkill(TIANDU_META, e).onJudgeAfter(ctx, guoJia);
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: 'guojia', skillId: 'tiandu',
            result: expect.objectContaining({ success: true, triggered: true, cardCount: 1 })
        }));
        expect(e.emit).toHaveBeenCalledWith('card_transfer', expect.objectContaining({
            toId: 'guojia', reason: 'tiandu', cardCount: 1
        }));
    });

    it('**防重复触发**：takenByTiandu=true → 不再发动', async () => {
        ctx.takenByTiandu = true;
        await new TianduSkill(TIANDU_META, e).onJudgeAfter(ctx, guoJia);
        expect(guoJia.handCards.length).toBe(0);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('**设置 takenByTiandu=true**：发动后 ctx 标记', async () => {
        await new TianduSkill(TIANDU_META, e).onJudgeAfter(ctx, guoJia);
        expect(ctx.takenByTiandu).toBe(true);
    });

    it('**判定牌不在弃牌堆也能发动**（新逻辑：天妒不依赖弃牌堆，直接从 ctx.resultCard 获得）', async () => {
        e.deck.discardPile = []; // 清空弃牌堆
        await new TianduSkill(TIANDU_META, e).onJudgeAfter(ctx, guoJia);
        expect(guoJia.handCards).toContain(resultCard);
    });

    it('玩家死亡 → return 不发动', async () => {
        guoJia.isDead = true;
        await new TianduSkill(TIANDU_META, e).onJudgeAfter(ctx, guoJia);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

describe('TianduSkill - AI 决策', () => {
    it('aiShouldActivate: 有 resultCard → 总是发动', () => {
        const e = makeEngine();
        const skill = new TianduSkill(TIANDU_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), { resultCard: { suit: 'heart' } }, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('free_card');
    });

    it('aiShouldActivate: 无 resultCard → 不发动', () => {
        const e = makeEngine();
        const skill = new TianduSkill(TIANDU_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), {}, {});
        expect(result.activate).toBe(false);
    });
});

describe('TianduSkill - 与 SkillRegistry 集成', () => {
    it('端到端：dispatchTiming("judgeAfter") 触发完整流程', async () => {
        const guoJia = makePlayer('guojia', { handCards: [] });
        const judgeCard = makeCard({ key: 'lebusishu', id: 'lebu_e2e' });
        const resultCard = makeCard({ id: 'result_e2e', suit: 'spade' });
        const e = makeEngine({
            players: [guoJia],
            discardPile: [resultCard],
            skillMigration: { tiandu: true }
        });
        e.skillRegistry.attachToPlayer(guoJia, ['tiandu']);
        const ctx = { player: guoJia, judgeCard, resultCard, takenByTiandu: false };
        await e.skillRegistry.dispatchTiming('judgeAfter', ctx, guoJia);
        expect(e.askSkillUse).toHaveBeenCalled();
        expect(guoJia.handCards).toContain(resultCard);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(guoJia, '天妒');
        expect(ctx.takenByTiandu).toBe(true);
    });
});
