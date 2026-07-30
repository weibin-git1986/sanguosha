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
        useCard: opts.useCard || vi.fn().mockResolvedValue({ success: true }),
        isInAttackRange: opts.isInAttackRange || vi.fn().mockReturnValue(true),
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
    let e, player, enemy, ctx, heartCard, spadeCard;
    beforeEach(() => {
        heartCard = makeCard({ key: 'tao', suit: 'heart', name: '♥桃', id: 'h1' });
        spadeCard = makeCard({ key: 'sha', suit: 'spade', name: '♠杀', id: 's1' });
        player = makePlayer('p1', { name: '关羽', handCards: [heartCard, spadeCard] });
        enemy = makePlayer('p2', { name: '敌人', handCards: [] });
        e = makeEngine({ players: [player, enemy] });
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
        expect(e.useCard).not.toHaveBeenCalled();
    });

    it('**选牌+选目标**：ctx.additionalData.cardId 和 ctx.targets 均已指定 → 跳过 requestPlayerChoice', async () => {
        ctx.additionalData = { cardId: 'h1' };
        ctx.targets = [enemy];
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        expect(e.requestPlayerChoice).not.toHaveBeenCalled();
    });

    it('**选牌**：未指定 cardId → 调用 requestPlayerChoice', async () => {
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ card: heartCard });
        ctx.targets = [enemy];
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        expect(e.requestPlayerChoice).toHaveBeenCalled();
    });

    it('**红色牌当杀**：选 heart → 调用 useCard 完成完整执行', async () => {
        ctx.additionalData = { cardId: 'h1' };
        ctx.targets = [enemy];
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        // 2026-07-28 修复：新增 fromEquip 参数（与国色装备源牌模式对齐）
        expect(e.useCard).toHaveBeenCalledWith('p1', 'h1', ['p2'], {
            useAs: 'sha',
            convertedBy: 'wusheng',
            fromEquip: false  // h1 是手牌
        });
    });

    it('**不修改原 card.key**：useCard 统一入口处理转换', async () => {
        ctx.additionalData = { cardId: 'h1' };
        ctx.targets = [enemy];
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        // 原 heartCard.key 仍是 'tao'，未被修改
        expect(heartCard.key).toBe('tao');
    });

    it('P47：发动时不再调用 checkAndRevealForSkill（已由 activateSkill 入口统一处理）', async () => {
        ctx.additionalData = { cardId: 'h1' };
        ctx.targets = [enemy];
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('**useCard 失败** → ctx.cancelled', async () => {
        e.useCard = vi.fn().mockResolvedValue({ success: false, error: 'test_error' });
        ctx.additionalData = { cardId: 'h1' };
        ctx.targets = [enemy];
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        expect(ctx.cancelled).toBe(true);
        expect(ctx.cancelReason).toBe('test_error');
    });

    it('**设置 ctx.result**：useCard 成功后设置结果', async () => {
        ctx.additionalData = { cardId: 'h1' };
        ctx.targets = [enemy];
        await new WushengSkill(WUSHENG_META, e).onActivateSkill(ctx, player);
        expect(ctx.result).toEqual(expect.objectContaining({
            success: true, triggered: true,
            sourceCardId: 'h1', isVirtual: true
        }));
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
        const heartCard = makeCard({ key: 'tao', suit: 'heart', id: 'h1' });
        const player = makePlayer('p1', { handCards: [heartCard] });
        const enemy = makePlayer('p2', { handCards: [] });
        const e = makeEngine({ players: [player, enemy], skillMigration: { wusheng: true } });
        e.skillRegistry.attachToPlayer(player, ['wusheng']);
        const ctx = { player, skillId: 'wusheng', additionalData: { cardId: 'h1' }, targets: [enemy] };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.useCard).toHaveBeenCalledWith('p1', 'h1', ['p2'], {
            useAs: 'sha',
            convertedBy: 'wusheng',
            fromEquip: false  // 2026-07-28 修复：新增 fromEquip 参数
        });
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });
});
