/**
 * LongdanSkill.test.js
 *
 * 测试 LongdanSkill（龙胆）的完整功能
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LongdanSkill, LONGDAN_META } from '../../../src/skills/skills/LongdanSkill.js';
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
        skills: opts.skills || ['龙胆'],
        hasSkill(skillId) { return this.skills?.includes(skillId); }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { longdan: false },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        requestPlayerChoice: opts.requestPlayerChoice || opts.skillExecutor?.requestPlayerChoice || vi.fn().mockResolvedValue({}),
        useCard: opts.useCard || vi.fn().mockResolvedValue({ success: true }),
        isInAttackRange: opts.isInAttackRange || vi.fn().mockReturnValue(true),
        log: vi.fn(), emit: vi.fn(), checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(LONGDAN_META, LongdanSkill);
    });
    return e;
}

describe('LongdanSkill - 构造与元数据', () => {
    it('元数据应正确（onActivateSkill + isConvert=true）', () => {
        expect(LONGDAN_META.id).toBe('longdan');
        expect(LONGDAN_META.name).toBe('龙胆');
        expect(LONGDAN_META.triggers).toEqual(['onActivateSkill']);
        expect(LONGDAN_META.isConvert).toBe(true);
    });

    it('应继承 ActiveSkill 且 isConvert=true', () => {
        const e = makeEngine();
        const skill = new LongdanSkill(LONGDAN_META, e);
        expect(skill.isConvert).toBe(true);
    });
});

describe('LongdanSkill - 卡牌转换协议 4 接口', () => {
    let skill;
    beforeEach(() => {
        const e = makeEngine();
        skill = new LongdanSkill(LONGDAN_META, e);
    });

    it('canConvert: sha/shan → true', () => {
        expect(skill.canConvert(makeCard({ key: 'sha' }))).toBe(true);
        expect(skill.canConvert(makeCard({ key: 'shan' }))).toBe(true);
    });

    it('canConvert: 其它牌（tao/juedou 等）→ false', () => {
        expect(skill.canConvert(makeCard({ key: 'tao' }))).toBe(false);
        expect(skill.canConvert(makeCard({ key: 'juedou' }))).toBe(false);
    });

    it('canConvert: null → false', () => {
        expect(skill.canConvert(null)).toBe(false);
    });

    it('getConvertibleCards: 手牌 + 装备区中的 sha/shan', () => {
        const sha = makeCard({ key: 'sha', id: 's1' });
        const shan = makeCard({ key: 'shan', id: 'sh1' });
        const tao = makeCard({ key: 'tao', id: 't1' });
        const equipSha = makeCard({ key: 'sha', id: 'eq1' });
        const player = makePlayer('p1', {
            handCards: [sha, tao, shan],
            equipments: { weapon: equipSha, armor: null, horseMinus: null, horsePlus: null }
        });
        const result = skill.getConvertibleCards(player);
        expect(result).toHaveLength(3);
        expect(result.map(c => c.id).sort()).toEqual(['eq1', 's1', 'sh1']);
    });

    it('getConvertTo: 杀→闪、闪→杀（动态）', () => {
        expect(skill.getConvertTo(makeCard({ key: 'sha' }))).toBe('shan');
        expect(skill.getConvertTo(makeCard({ key: 'shan' }))).toBe('sha');
        expect(skill.getConvertTo(makeCard({ key: 'tao' }))).toBe(null);
        expect(skill.getConvertTo(null)).toBe(null);
    });
});

describe('LongdanSkill - onActivateSkill 时点逻辑', () => {
    let e, player, enemy, ctx, shaCard, shanCard, taoCard;
    beforeEach(() => {
        shaCard = makeCard({ key: 'sha', name: '♠杀', id: 's1' });
        shanCard = makeCard({ key: 'shan', name: '♥闪', id: 'sh1' });
        taoCard = makeCard({ key: 'tao', name: '♥桃', id: 't1' });
        player = makePlayer('p1', { name: '赵云', handCards: [shaCard, shanCard, taoCard] });
        enemy = makePlayer('p2', { name: '敌人', handCards: [] });
        e = makeEngine({ players: [player, enemy] });
        ctx = { player, skillId: 'longdan', additionalData: {} };
    });

    it('ctx.skillId 不是 longdan → 不处理', async () => {
        ctx.skillId = 'wusheng';
        await new LongdanSkill(LONGDAN_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('没有 sha/shan 牌 → return', async () => {
        player.handCards = [taoCard];
        await new LongdanSkill(LONGDAN_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消发动 → 不转换', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new LongdanSkill(LONGDAN_META, e).onActivateSkill(ctx, player);
        expect(e.useCard).not.toHaveBeenCalled();
    });

    it('**杀当闪**：出牌阶段不支持（杀→闪是响应时打出）→ cancelled', async () => {
        ctx.additionalData = { cardId: 's1' };
        ctx.targets = [enemy];
        await new LongdanSkill(LONGDAN_META, e).onActivateSkill(ctx, player);
        expect(ctx.cancelled).toBe(true);
        expect(ctx.cancelReason).toBe('sha_to_shan_not_playable');
        expect(e.useCard).not.toHaveBeenCalled();
    });

    it('**闪当杀**：选 shan → 调用 useCard 完成完整执行', async () => {
        ctx.additionalData = { cardId: 'sh1' };
        ctx.targets = [enemy];
        await new LongdanSkill(LONGDAN_META, e).onActivateSkill(ctx, player);
        expect(e.useCard).toHaveBeenCalledWith('p1', 'sh1', ['p2'], {
            useAs: 'sha',
            convertedBy: 'longdan'
        });
    });

    it('**不修改原 card.key**：useCard 统一入口处理转换', async () => {
        ctx.additionalData = { cardId: 'sh1' };
        ctx.targets = [enemy];
        await new LongdanSkill(LONGDAN_META, e).onActivateSkill(ctx, player);
        // 原 shanCard.key 仍是 'shan'，未被修改
        expect(shanCard.key).toBe('shan');
    });

    it('P47：**暗双将亮将** 发动时不再调用（由 activateSkill 入口统一处理）', async () => {
        ctx.additionalData = { cardId: 'sh1' };
        ctx.targets = [enemy];
        await new LongdanSkill(LONGDAN_META, e).onActivateSkill(ctx, player);
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('**选牌+选目标**：ctx.additionalData.cardId 和 ctx.targets 均已指定 → 跳过 requestPlayerChoice', async () => {
        ctx.additionalData = { cardId: 'sh1' };
        ctx.targets = [enemy];
        await new LongdanSkill(LONGDAN_META, e).onActivateSkill(ctx, player);
        expect(e.requestPlayerChoice).not.toHaveBeenCalled();
    });

    it('**选牌**：未指定 cardId → 调用 requestPlayerChoice', async () => {
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ card: shanCard });
        ctx.targets = [enemy];
        await new LongdanSkill(LONGDAN_META, e).onActivateSkill(ctx, player);
        expect(e.requestPlayerChoice).toHaveBeenCalled();
    });

    it('**useCard 失败** → ctx.cancelled', async () => {
        e.useCard = vi.fn().mockResolvedValue({ success: false, error: 'test_error' });
        ctx.additionalData = { cardId: 'sh1' };
        ctx.targets = [enemy];
        await new LongdanSkill(LONGDAN_META, e).onActivateSkill(ctx, player);
        expect(ctx.cancelled).toBe(true);
        expect(ctx.cancelReason).toBe('test_error');
    });

    it('**设置 ctx.result**：useCard 成功后设置结果', async () => {
        ctx.additionalData = { cardId: 'sh1' };
        ctx.targets = [enemy];
        await new LongdanSkill(LONGDAN_META, e).onActivateSkill(ctx, player);
        expect(ctx.result).toEqual(expect.objectContaining({
            success: true, triggered: true,
            sourceCardId: 'sh1', targetKey: 'sha', isVirtual: true
        }));
    });
});

describe('LongdanSkill - AI 决策', () => {
    it('aiShouldActivate: 无 sha/shan → 不发动', () => {
        const e = makeEngine();
        const skill = new LongdanSkill(LONGDAN_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ key: 'tao' })] });
        expect(skill.aiShouldActivate(player, {}, {}).activate).toBe(false);
    });

    it('aiShouldActivate: 有闪 + 无杀 + 有杀目标 + 未达杀次数 → 发动', () => {
        const enemy = makePlayer('p2', { handCards: [makeCard()] });
        const e = makeEngine({ players: [enemy] });
        e.shaCount = new Map([['p1', 0]]);
        e.getShaLimit = () => 1;
        e.isInAttackRange = () => true;
        const skill = new LongdanSkill(LONGDAN_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ key: 'shan' })] });
        expect(skill.aiShouldActivate(player, {}, {}).activate).toBe(true);
    });
});

describe('LongdanSkill - 与 SkillRegistry 集成', () => {
    it('端到端：dispatchTiming("onActivateSkill") 触发闪当杀', async () => {
        const shanCard = makeCard({ key: 'shan', id: 'sh1' });
        const player = makePlayer('p1', { handCards: [shanCard] });
        const enemy = makePlayer('p2', { handCards: [] });
        const e = makeEngine({ players: [player, enemy], skillMigration: { longdan: true } });
        e.skillRegistry.attachToPlayer(player, ['longdan']);
        const ctx = { player, skillId: 'longdan', additionalData: { cardId: 'sh1' }, targets: [enemy] };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.useCard).toHaveBeenCalledWith('p1', 'sh1', ['p2'], {
            useAs: 'sha',
            convertedBy: 'longdan'
        });
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });
});
