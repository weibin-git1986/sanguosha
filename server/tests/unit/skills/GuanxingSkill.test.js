/**
 * GuanxingSkill.test.js
 *
 * 测试 GuanxingSkill（观星）的完整功能
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GuanxingSkill, GUANXING_META } from '../../../src/skills/skills/GuanxingSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha', name: opts.name || opts.key || '杀',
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
        skills: opts.skills || ['观星'],
        hasSkill(skillId) { return this.skills?.includes(skillId); }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { guanxing: false },
        deck: opts.deck || {
            cards: opts.deckCards || [],
            drawMultiple: vi.fn((count) => {
                const drawn = [];
                for (let i = 0; i < count && e.deck.cards.length > 0; i++) {
                    drawn.push(e.deck.cards.pop());
                }
                return drawn;
            })
        },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        // 人类玩家观星选牌：默认全部放顶，顺序不变
        requestPlayerChoice: opts.requestPlayerChoice || vi.fn(async (player, type, options) => {
            const cards = options?.emitData?.guanxingCards || [];
            return {
                confirmed: true,
                topCardIds: cards.map(c => c.id),
                bottomCardIds: []
            };
        }),
        log: vi.fn(), emit: vi.fn(), checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        getAlivePlayers: vi.fn(() => e.players.filter(p => !p.isDead))
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(GUANXING_META, GuanxingSkill);
    });
    return e;
}

describe('GuanxingSkill - 构造与元数据', () => {
    it('元数据应正确（turnStartOn + maxUses=null）', () => {
        expect(GUANXING_META.id).toBe('guanxing');
        expect(GUANXING_META.name).toBe('观星');
        expect(GUANXING_META.triggers).toEqual(['turnStartOn']);
    });

    it('应继承 ActiveSkill', () => {
        const e = makeEngine();
        const skill = new GuanxingSkill(GUANXING_META, e);
        expect(skill.id).toBe('guanxing');
    });
});

describe('GuanxingSkill - onTurnStartOn 时点逻辑', () => {
    let e, player, ctx, skill;
    beforeEach(() => {
        player = makePlayer('p1', { name: '诸葛亮' });
        e = makeEngine({
            players: [player, makePlayer('p2'), makePlayer('p3')],
            deckCards: [
                makeCard({ key: 'tao', id: 'c1' }),
                makeCard({ key: 'shan', id: 'c2' }),
                makeCard({ key: 'bingliang', id: 'c3' }),
                makeCard({ key: 'sha', id: 'c4' }),
                makeCard({ key: 'wuzhongshengyou', id: 'c5' })
            ]
        });
        // 架构修复：通过 attachToPlayer + getPlayerSkill 获取已 attach 的实例
        //   确保 _owner = player，isOwnedBy(ctx.player) 检查才能通过
        e.skillRegistry.attachToPlayer(player, ['guanxing']);
        skill = e.skillRegistry.getPlayerSkill(player, 'guanxing');
        ctx = { player, additionalData: {} };
    });

    it('玩家取消发动 → 不看牌不调整牌堆', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const before = e.deck.cards.length;
        await skill.onTurnStartOn(ctx, player);
        expect(e.deck.drawMultiple).not.toHaveBeenCalled();
        expect(e.deck.cards.length).toBe(before);
    });

    it('**X = min(存活角色数, 5)**：3 玩家存活 → 观看 3 张', async () => {
        await skill.onTurnStartOn(ctx, player);
        expect(e.deck.drawMultiple).toHaveBeenCalledWith(3);
    });

    it('**X = min(存活角色数, 5)**：6 玩家存活 → 观看 5 张', async () => {
        e.players = [];
        for (let i = 0; i < 6; i++) e.players.push(makePlayer(`p${i}`));
        await skill.onTurnStartOn(ctx, player);
        expect(e.deck.drawMultiple).toHaveBeenCalledWith(5);
    });

    it('**暗双将亮将**：发动时调用', async () => {
        await skill.onTurnStartOn(ctx, player);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '观星');
    });

    it('**log + emit skill_activated + emit guanxing_arranged**：发动时同步', async () => {
        await skill.onTurnStartOn(ctx, player);
        expect(e.log).toHaveBeenCalledWith(
            expect.stringContaining('发动【观星】'),
            'skill',
            expect.objectContaining({ playerId: 'p1', skill: 'guanxing', viewCount: 3 })
        );
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: 'p1', skillId: 'guanxing',
            result: expect.objectContaining({ success: true, viewCount: 3 })
        }));
        expect(e.emit).toHaveBeenCalledWith('guanxing_arranged', expect.objectContaining({
            playerId: 'p1', viewCount: 3
        }));
    });

    it('**玩家手动选顺序**：requestPlayerChoice 返回 topCardIds 指定顺序', async () => {
        // deck.cards = [c1, c2, c3, c4, c5]，drawMultiple(3) pop 顺序: c5, c4, c3
        // viewCards = [c5, c4, c3]
        const c3 = e.deck.cards[2];  // bingliang
        const c4 = e.deck.cards[3];  // sha
        const c5 = e.deck.cards[4];  // wuzhongshengyou
        // 玩家指定顶部顺序: [c3, c5, c4] → c3 最先摸
        e.requestPlayerChoice = vi.fn().mockResolvedValue({
            confirmed: true,
            topCardIds: [c3.id, c5.id, c4.id],
            bottomCardIds: []
        });
        await skill.onTurnStartOn(ctx, player);
        // 观星抽 3 张 + push 3 张回顶 = deck.cards 长度不变（5）
        expect(e.deck.cards.length).toBe(5);
        // topOrder = [c3, c5, c4]，反向 push: push(c4), push(c5), push(c3)
        // deck 末尾 3 张 = [c4, c5, c3]，pop() 顺序: c3 → c5 → c4
        const top3 = e.deck.cards.slice(-3).map(c => c.id);
        expect(top3).toEqual([c4.id, c5.id, c3.id]);
    });

    it('玩家死亡 → return 不发动', async () => {
        player.isDead = true;
        await skill.onTurnStartOn(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

describe('GuanxingSkill - AI 决策（关键牌置顶/废牌置底）', () => {
    it('aiArrangeCards: 关键牌（tao/sha/shan/wuzhongshengyou 等）置顶', () => {
        const e = makeEngine();
        const skill = new GuanxingSkill(GUANXING_META, e);
        const cards = [
            makeCard({ key: 'tao', id: 't1' }),
            makeCard({ key: 'sha', id: 's1' }),
            makeCard({ key: 'shan', id: 'sh1' }),
            makeCard({ key: 'wuzhongshengyou', id: 'w1' })
        ];
        const result = skill.aiArrangeCards(makePlayer('p1'), cards);
        expect(result.topOrder).toHaveLength(4);
        expect(result.bottomOrder).toHaveLength(0);
    });

    it('aiArrangeCards: 废牌（bingliang/shandian/tiesuo/lebusishu）置底', () => {
        const e = makeEngine();
        const skill = new GuanxingSkill(GUANXING_META, e);
        const cards = [
            makeCard({ key: 'bingliang', id: 'b1' }),
            makeCard({ key: 'shandian', id: 'sd1' }),
            makeCard({ key: 'lebusishu', id: 'lb1' })
        ];
        const result = skill.aiArrangeCards(makePlayer('p1'), cards);
        expect(result.topOrder).toHaveLength(0);
        expect(result.bottomOrder).toHaveLength(3);
    });

    it('aiArrangeCards: 混合场景（顶=关键+中间, 底=废）', () => {
        const e = makeEngine();
        const skill = new GuanxingSkill(GUANXING_META, e);
        const cards = [
            makeCard({ key: 'tao', id: 't1' }),       // 关键 → 顶
            makeCard({ key: 'bingliang', id: 'b1' }), // 废 → 底
            makeCard({ key: 'sha', id: 's1' }),      // 关键 → 顶
            makeCard({ key: 'tiesuolianhuan', id: 'ts1' })  // 废 → 底
        ];
        const result = skill.aiArrangeCards(makePlayer('p1'), cards);
        expect(result.topOrder.map(c => c.key).sort()).toEqual(['sha', 'tao']);
        expect(result.bottomOrder.map(c => c.key).sort()).toEqual(['bingliang', 'tiesuolianhuan']);
    });

    it('aiShouldActivate: 总是 true（观星无 AI 限制）', () => {
        const e = makeEngine();
        const skill = new GuanxingSkill(GUANXING_META, e);
        expect(skill.aiShouldActivate(makePlayer('p1'), {}, {}).activate).toBe(true);
    });
});

describe('GuanxingSkill - 与 SkillRegistry 集成', () => {
    it('端到端：dispatchTiming("turnStartOn") 触发完整流程', async () => {
        const player = makePlayer('p1', { name: '诸葛亮', isAI: true });
        const c1 = makeCard({ id: 'c1' });
        const c2 = makeCard({ id: 'c2' });
        const e = makeEngine({
            players: [player, makePlayer('p2')],
            deckCards: [c1, c2],
            skillMigration: { guanxing: true }
        });
        e.skillRegistry.attachToPlayer(player, ['guanxing']);
        const ctx = { player };
        await e.skillRegistry.dispatchTiming('turnStartOn', ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
        // 观星抽 2 张 + AI 决策全部置顶 + push 2 张回顶 = deck.cards 长度不变（2）
        expect(e.deck.cards.length).toBe(2);
        // deck.cards = [c1, c2]（c2 在末尾=牌堆顶，pop() 先摸 c2）
        // AI topOrder = [c2, c1]（viewCards 顺序），反向 push: push(c1), push(c2)
        expect(e.deck.cards.map(c => c.id)).toEqual([c1.id, c2.id]);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '观星');
    });
});
