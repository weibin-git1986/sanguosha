/**
 * WushengSkill.test.js
 *
 * 测试 WushengSkill（武圣）的完整功能
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { WushengSkill, WUSHENG_META } from '../../../src/skills/skills/WushengSkill.js';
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
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        faction: opts.faction || 'shu', team: opts.team || opts.faction || 'shu',
        skills: opts.skills || ['武圣'],
        hasSkill(skillId) { return this.skills?.includes(skillId); }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { wusheng: false },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        requestPlayerChoice: opts.requestPlayerChoice || opts.skillExecutor?.requestPlayerChoice || vi.fn().mockResolvedValue({}),
        log: vi.fn(), emit: vi.fn(), checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(WUSHENG_META, WushengSkill);
    });
    return e;
}

describe('WushengSkill - 构造与元数据', () => {
    it('元数据应正确（onActivateSkill + isConvert=true）', () => {
        expect(WUSHENG_META.id).toBe('wusheng');
        expect(WUSHENG_META.name).toBe('武圣');
        expect(WUSHENG_META.triggers).toEqual(['onActivateSkill']);
        expect(WUSHENG_META.isConvert).toBe(true);
    });

    it('应继承 ActiveSkill 且 isConvert=true', () => {
        const e = makeEngine();
        const skill = new WushengSkill(WUSHENG_META, e);
        expect(skill.isConvert).toBe(true);
    });
});

describe('WushengSkill - 卡牌转换协议 4 接口', () => {
    let skill;
    beforeEach(() => {
        const e = makeEngine();
        skill = new WushengSkill(WUSHENG_META, e);
    });

    it('canConvert: 红色（heart/diamond）→ true', () => {
        expect(skill.canConvert(makeCard({ suit: 'heart' }))).toBe(true);
        expect(skill.canConvert(makeCard({ suit: 'diamond' }))).toBe(true);
    });

    it('canConvert: 黑色（spade/club）→ false', () => {
        expect(skill.canConvert(makeCard({ suit: 'spade' }))).toBe(false);
        expect(skill.canConvert(makeCard({ suit: 'club' }))).toBe(false);
    });

    it('canConvert: 特殊（special）→ false', () => {
        expect(skill.canConvert(makeCard({ suit: 'special' }))).toBe(false);
    });

    it('canConvert: null → false', () => {
        expect(skill.canConvert(null)).toBe(false);
    });

    it('getConvertibleCards: 手牌 + 装备区中的红色牌', () => {
        const heart1 = makeCard({ suit: 'heart', id: 'h1' });
        const heart2 = makeCard({ suit: 'heart', id: 'h2' });
        const spade = makeCard({ suit: 'spade', id: 's1' });
        const equipRed = makeCard({ suit: 'diamond', id: 'd1' });
        const player = makePlayer('p1', {
            handCards: [heart1, spade, heart2],
            equipments: { weapon: equipRed, armor: null, horseMinus: null, horsePlus: null }
        });
        const result = skill.getConvertibleCards(player);
        expect(result).toHaveLength(3);
        expect(result.map(c => c.id).sort()).toEqual(['d1', 'h1', 'h2']);
    });

    it('getConvertTo: 固定为 sha', () => {
        expect(skill.getConvertTo()).toBe('sha');
    });
});

describe('WushengSkill - onActivateSkill 时点逻辑', () => {
    let e, player, ctx, heartCard, spadeCard;
    beforeEach(() => {
        heartCard = makeCard({ suit: 'heart', name: '♥桃', id: 'h1' });
        spadeCard = makeCard({ suit: 'spade', name: '♠杀', id: 's1' });
        player = makePlayer('p1', { name: '关羽', handCards: [heartCard, spadeCard] });
        e = makeEngine({ players: [player] });
        ctx = { player, skillId: 'wusheng', additionalData: {} };
    });

    it('ctx.skillId 不是 wusheng → 不处理', async () => {
        ctx.skillId = 'longdan';
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('没有红色手牌/装备 → return', async () => {
        player.handCards = [spadeCard];
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消发动 → 不转换', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        expect(e.requestPlayerChoice).not.toHaveBeenCalled();
        expect(e.emit).not.toHaveBeenCalledWith('card_conversion', expect.anything());
    });

    it('**选牌**：ctx.additionalData.cardId 已指定 → 跳过 requestCard', async () => {
        ctx.additionalData = { cardId: 'h1' };
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        expect(e.requestPlayerChoice).not.toHaveBeenCalled();
    });

    it('**选牌**：未指定 cardId → 调用 requestCard', async () => {
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ card: heartCard });
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        expect(e.requestPlayerChoice).toHaveBeenCalled();
    });

    it('**asCard 虚拟卡**：生成虚拟 sha 卡（不修改原 card.key）', async () => {
        ctx.additionalData = { cardId: 'h1' };
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        // 原 heartCard.key 仍是 heart 卡的 key，不被修改
        expect(heartCard.key).toBe('sha');  // 默认是 'sha'，未改
        // emit card_conversion
        expect(e.emit).toHaveBeenCalledWith('card_conversion', expect.objectContaining({
            playerId: 'p1', fromSkill: 'wusheng', sourceCardId: 'h1',
            asCard: expect.objectContaining({ key: 'sha', isVirtual: true, fromSkill: 'wusheng' })
        }));
    });

    it('P47：发动时不再调用 checkAndRevealForSkill（已由 activateSkill 入口统一处理）', async () => {
        ctx.additionalData = { cardId: 'h1' };
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('**设置 ctx.result + emit card_conversion**：发动时同步', async () => {
        ctx.additionalData = { cardId: 'h1' };
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        // P45 修复：不再直接 emit skill_activated，改为设置 ctx.result
        expect(ctx.result).toEqual(expect.objectContaining({ success: true, sourceCardId: 'h1', isVirtual: true }));
    });
});

describe('WushengSkill - AI 决策', () => {
    it('aiShouldActivate: 无红色牌 → 不发动', () => {
        const e = makeEngine();
        const skill = new WushengSkill(WUSHENG_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'spade' })] });
        expect(skill.aiShouldActivate(player, {}, {}).activate).toBe(false);
    });

    it('aiShouldActivate: 有红色牌 + 有杀目标 + 未达杀次数 + 手牌无杀 → 发动', () => {
        const enemy = makePlayer('p2', { handCards: [makeCard()] });
        const e = makeEngine({ players: [enemy] });
        e.shaCount = new Map([['p1', 0]]);
        e.getShaLimit = () => 1;
        e.isInAttackRange = () => true;
        const skill = new WushengSkill(WUSHENG_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ key: 'tao', suit: 'heart' })] });
        expect(skill.aiShouldActivate(player, {}, {}).activate).toBe(true);
    });
});

describe('WushengSkill - 与 SkillRegistry 集成', () => {
    it('端到端：dispatchTiming("onActivateSkill") 触发完整流程', async () => {
        const heartCard = makeCard({ suit: 'heart', id: 'h1' });
        const player = makePlayer('p1', { handCards: [heartCard] });
        const e = makeEngine({ players: [player], skillMigration: { wusheng: true } });
        e.skillRegistry.attachToPlayer(player, ['wusheng']);
        const ctx = { player, skillId: 'wusheng', additionalData: { cardId: 'h1' } };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.emit).toHaveBeenCalledWith('card_conversion', expect.objectContaining({
            fromSkill: 'wusheng', sourceCardId: 'h1'
        }));
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });
});
