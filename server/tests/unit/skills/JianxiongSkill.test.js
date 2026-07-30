/**
 * JianxiongSkill.test.js
 *
 * 测试 JianxiongSkill（奸雄）的完整功能：
 * 1. 构造与元数据
 * 2. onAfterDamage 时点逻辑
 *    - ctx.skillId 过滤
 *    - 时机点检查（lastDamageCard 存在）
 *    - 玩家取消发动 → 不获得牌
 *    - 单张伤害牌：获得 1 张
 *    - 转化牌（convertedCards）：获得多张
 *    - lastDamageSourceCards 备用字段
 *    - 暗双将亮将
 *    - log + emit skill_activated + emit card_transfer
 * 3. AI 决策（保持现状=总是发动）
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 dispatchTiming('afterDamage') 触发
 * 6. **无 isBlack 限制**（官方规则无颜色限制）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { JianxiongSkill, JIANXIONG_META } from '../../../src/skills/skills/JianxiongSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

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
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        faction: opts.faction || 'qun', team: opts.team || opts.faction || 'qun',
        skills: opts.skills || ['奸雄'],
        lastDamageCard: opts.lastDamageCard || null,
        lastDamageSourceCards: opts.lastDamageSourceCards || null,
        hasSkill(skillId) { return this.skills?.includes(skillId); }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { jianxiong: false },
        deck: opts.deck || { discardPile: [], drawMultiple: vi.fn() },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        gainCardsAsync: opts.gainCardsAsync || vi.fn(async (player, card) => { player.handCards.push(card); }),
        // 第 28 批修复（2026-07-09）：新增 gainCardsToHandAsync mock（JianxiongSkill 改用统一入口）
        gainCardsToHandAsync: opts.gainCardsToHandAsync || vi.fn(async (player, cards) => {
            if (!Array.isArray(cards)) cards = [cards];
            for (const c of cards) player.handCards.push(c);
            return cards;
        }),
        log: vi.fn(), emit: vi.fn(), checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        getAlivePlayers: vi.fn(() => e.players.filter(p => !p.isDead))
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(JIANXIONG_META, JianxiongSkill);
    });
    return e;
}

describe('JianxiongSkill - 构造与元数据', () => {
    it('元数据应正确（afterDamage + maxUses=null）', () => {
        expect(JIANXIONG_META.id).toBe('jianxiong');
        expect(JIANXIONG_META.name).toBe('奸雄');
        expect(JIANXIONG_META.source).toBe(SKILL_SOURCES.HERO);
        expect(JIANXIONG_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(JIANXIONG_META.triggers).toEqual(['afterDamage']);
    });

    it('应继承 ActiveSkill', () => {
        const e = makeEngine();
        const skill = new JianxiongSkill(JIANXIONG_META, e);
        expect(skill.id).toBe('jianxiong');
        expect(skill.triggers).toEqual(['afterDamage']);
    });
});

describe('JianxiongSkill - onAfterDamage 时点逻辑', () => {
    let e, player, source, ctx, damageCard;
    beforeEach(() => {
        damageCard = makeCard({ suit: 'spade', id: 'damage_1', name: '♠杀' });
        player = makePlayer('p1', { name: '曹操', hp: 3, handCards: [], lastDamageCard: damageCard, faction: 'wei' });
        source = makePlayer('p2', { name: '关羽', hp: 4, handCards: [], faction: 'shu' });
        e = makeEngine({ players: [player, source] });
        ctx = { target: player, source, amount: 1, type: 'normal' };
    });

    it('没有 lastDamageCard → return', async () => {
        player.lastDamageCard = null;
        await new JianxiongSkill(JIANXIONG_META, e).onAfterDamage(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消发动 → 不获得牌', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new JianxiongSkill(JIANXIONG_META, e).onAfterDamage(ctx, player);
        expect(e.gainCardsToHandAsync).not.toHaveBeenCalled();
    });

    it('**单张伤害牌场景**：获得 1 张 damageCard', async () => {
        await new JianxiongSkill(JIANXIONG_META, e).onAfterDamage(ctx, player);
        expect(e.gainCardsToHandAsync).toHaveBeenCalledTimes(1);
        expect(e.gainCardsToHandAsync).toHaveBeenCalledWith(player, [damageCard], expect.objectContaining({ reason: 'jianxiong' }));
    });

    it('**无 isBlack 限制**：黑色伤害牌也能获得（官方规则无颜色限制）', async () => {
        const blackDamage = makeCard({ suit: 'spade', id: 'damage_black', name: '♠杀' });
        player.lastDamageCard = blackDamage;
        await new JianxiongSkill(JIANXIONG_META, e).onAfterDamage(ctx, player);
        expect(e.gainCardsToHandAsync).toHaveBeenCalledWith(player, [blackDamage], expect.objectContaining({ reason: 'jianxiong' }));
    });

    it('**转化牌场景**：获得所有 convertedCards（多张）', async () => {
        const conv1 = makeCard({ suit: 'heart', id: 'conv_1', name: '♥转化牌1' });
        const conv2 = makeCard({ suit: 'heart', id: 'conv_2', name: '♥转化牌2' });
        const transDamageCard = makeCard({ id: 'damage_trans', convertedCards: [conv1, conv2] });
        player.lastDamageCard = transDamageCard;
        await new JianxiongSkill(JIANXIONG_META, e).onAfterDamage(ctx, player);
        expect(e.gainCardsToHandAsync).toHaveBeenCalledTimes(2);
        expect(e.gainCardsToHandAsync).toHaveBeenNthCalledWith(1, player, [conv1], expect.objectContaining({ reason: 'jianxiong' }));
        expect(e.gainCardsToHandAsync).toHaveBeenNthCalledWith(2, player, [conv2], expect.objectContaining({ reason: 'jianxiong' }));
    });

    it('**lastDamageSourceCards 备用字段**：取该数组', async () => {
        const src1 = makeCard({ id: 'src_1' });
        const src2 = makeCard({ id: 'src_2' });
        player.lastDamageCard = makeCard({ id: 'damage_no_conv' });  // 无 convertedCards
        player.lastDamageSourceCards = [src1, src2];
        await new JianxiongSkill(JIANXIONG_META, e).onAfterDamage(ctx, player);
        expect(e.gainCardsToHandAsync).toHaveBeenCalledTimes(2);
        expect(e.gainCardsToHandAsync).toHaveBeenNthCalledWith(1, player, [src1], expect.objectContaining({ reason: 'jianxiong' }));
        expect(e.gainCardsToHandAsync).toHaveBeenNthCalledWith(2, player, [src2], expect.objectContaining({ reason: 'jianxiong' }));
        // 清理备用字段
        expect(player.lastDamageSourceCards).toBeNull();
    });

    it('**暗双将亮将**：发动时调用', async () => {
        await new JianxiongSkill(JIANXIONG_META, e).onAfterDamage(ctx, player);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '奸雄');
    });

    it('**取消时不亮将**', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new JianxiongSkill(JIANXIONG_META, e).onAfterDamage(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('**log + emit skill_activated + emit card_transfer**：单张场景', async () => {
        await new JianxiongSkill(JIANXIONG_META, e).onAfterDamage(ctx, player);
        expect(e.log).toHaveBeenCalledWith(
            expect.stringContaining('发动【奸雄】'),
            'skill',
            expect.objectContaining({ playerId: 'p1', skill: 'jianxiong' })
        );
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: 'p1', skillId: 'jianxiong', result: expect.objectContaining({ success: true, cardCount: 1 })
        }));
        expect(e.emit).toHaveBeenCalledWith('card_transfer', expect.objectContaining({
            fromId: 'discard', toId: 'p1', reason: 'jianxiong'
        }));
    });

    // ===== 2026-07-28 新增：虚拟卡牌无关联牌场景（离间虚拟决斗 bug 修复）=====
    it('**虚拟卡牌无关联牌**：isVirtual=true 且无 convertedCards → 不获得牌（离间虚拟决斗场景）', async () => {
        const virtualCard = makeCard({
            id: 'lijian_juedou_1', key: 'juedou', name: '决斗',
            suit: null, rank: null, isVirtual: true, fromSkill: 'lijian'
        });
        player.lastDamageCard = virtualCard;
        await new JianxiongSkill(JIANXIONG_META, e).onAfterDamage(ctx, player);
        // 不应询问发动，不应获得牌
        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(e.gainCardsToHandAsync).not.toHaveBeenCalled();
        // 应记录无法发动日志
        expect(e.log).toHaveBeenCalledWith(
            expect.stringContaining('无法发动【奸雄】'),
            'skill',
            expect.objectContaining({ playerId: 'p1', skill: 'jianxiong', reason: 'virtual_card_without_source' })
        );
    });

    it('**转化卡牌无关联牌**：isConvertedCard=true 且无 convertedCards → 不获得牌', async () => {
        const convertedCard = makeCard({
            id: 'virtual_1', key: 'sha', name: '杀',
            suit: null, rank: null, isConvertedCard: true
        });
        player.lastDamageCard = convertedCard;
        await new JianxiongSkill(JIANXIONG_META, e).onAfterDamage(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(e.gainCardsToHandAsync).not.toHaveBeenCalled();
    });

    it('**转化卡牌有关联牌**：isConvertedCard=true 且有 convertedCards → 正常获得源牌', async () => {
        // 乱击场景：2张同花色手牌当万箭齐发，有 convertedCards
        const conv1 = makeCard({ suit: 'heart', id: 'conv_1', name: '♥杀' });
        const conv2 = makeCard({ suit: 'heart', id: 'conv_2', name: '♥杀' });
        const transDamageCard = makeCard({
            id: 'wanjian_1', key: 'wanjian', name: '万箭齐发',
            isConvertedCard: true, convertedCards: [conv1, conv2]
        });
        player.lastDamageCard = transDamageCard;
        await new JianxiongSkill(JIANXIONG_META, e).onAfterDamage(ctx, player);
        expect(e.gainCardsToHandAsync).toHaveBeenCalledTimes(2);
        expect(e.gainCardsToHandAsync).toHaveBeenNthCalledWith(1, player, [conv1], expect.objectContaining({ reason: 'jianxiong' }));
        expect(e.gainCardsToHandAsync).toHaveBeenNthCalledWith(2, player, [conv2], expect.objectContaining({ reason: 'jianxiong' }));
    });
});

describe('JianxiongSkill - AI 决策', () => {
    it('aiShouldActivate: 没有 lastDamageCard → 不发动', () => {
        const e = makeEngine();
        const skill = new JianxiongSkill(JIANXIONG_META, e);
        const player = makePlayer('p1', { lastDamageCard: null });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_damage_card');
    });

    it('aiShouldActivate: 有 lastDamageCard → 发动（用户决定：保持现状=总是发动）', () => {
        const e = makeEngine();
        const skill = new JianxiongSkill(JIANXIONG_META, e);
        const player = makePlayer('p1', { lastDamageCard: makeCard() });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
    });

    // 2026-07-28 新增：虚拟卡牌无关联牌 → AI 不发动
    it('aiShouldActivate: 虚拟卡牌无关联牌 → 不发动（离间虚拟决斗场景）', () => {
        const e = makeEngine();
        const skill = new JianxiongSkill(JIANXIONG_META, e);
        const virtualCard = makeCard({
            id: 'lijian_juedou_1', key: 'juedou', name: '决斗',
            isVirtual: true, fromSkill: 'lijian'
        });
        const player = makePlayer('p1', { lastDamageCard: virtualCard });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('virtual_card_without_source');
    });

    it('aiShouldActivate: 转化卡牌有关联牌 → 正常发动', () => {
        const e = makeEngine();
        const skill = new JianxiongSkill(JIANXIONG_META, e);
        const conv1 = makeCard({ id: 'conv_1' });
        const convertedCard = makeCard({
            id: 'trans_1', isConvertedCard: true, convertedCards: [conv1]
        });
        const player = makePlayer('p1', { lastDamageCard: convertedCard });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
    });
});

describe('JianxiongSkill - 与 SkillRegistry 集成', () => {
    it('端到端：dispatchTiming("afterDamage") + skillMigration.jianxiong=true 走新类', async () => {
        const damageCard = makeCard({ id: 'damage_1' });
        const player = makePlayer('p1', { lastDamageCard: damageCard });
        const source = makePlayer('p2');
        const e = makeEngine({ players: [player, source], skillMigration: { jianxiong: true } });
        e.skillRegistry.attachToPlayer(player, ['jianxiong']);
        const ctx = { target: player, source, amount: 1, type: 'normal' };
        await e.skillRegistry.dispatchTiming('afterDamage', ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
        // 第 28 批修复（2026-07-09）：改用 gainCardsToHandAsync 统一入口
        expect(e.gainCardsToHandAsync).toHaveBeenCalledWith(player, [damageCard], expect.objectContaining({ reason: 'jianxiong' }));
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '奸雄');
    });
});
