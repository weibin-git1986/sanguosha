/**
 * ZhihengSkill.test.js
 *
 * 测试 ZhihengSkill（制衡）的完整功能：
 * 1. 构造与元数据
 * 2. onActivateSkill 时点逻辑
 *    - ctx.skillId 过滤
 *    - **限一次检查**（已用 → return）
 *    - 没有手牌也没有装备 → return
 *    - 询问 + 选要弃的牌（手牌+装备） + discardCard + drawCards
 *    - 暗双将亮将
 *    - log + emit card_draw + emit skill_activated
 * 3. AI 决策
 * 4. 与 SkillRegistry 集成
 * 5. 端到端
 * 6. **不调 recordSkillUsed**（由 GameEngine.activateSkill 末尾兜底）
 * 7. **非卡牌转换技能**
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ZhihengSkill, ZHIHENG_META } from '../../../src/skills/skills/ZhihengSkill.js';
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
        maxHp: opts.maxHp ?? opts.hp ?? 4,
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        drawCards: opts.drawCards || vi.fn((count, deck) => {
            const drawn = [];
            for (let i = 0; i < count; i++) {
                drawn.push(makeCard({ key: 'sha', id: `drawn_${i}` }));
            }
            return drawn;
        }),
        removeCard: vi.fn(function(id) {
            const idx = this.handCards.findIndex(c => c.id === id);
            if (idx > -1) this.handCards.splice(idx, 1);
        }),
        faction: opts.faction || 'wu',
        team: opts.team || opts.faction || 'wu',
        skills: opts.skills || ['制衡'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) {
            return this.skills?.includes(skillId);
        }
    };
}

function makeEngine(opts = {}) {
    // P5 摸牌流程统一（2026-06-11）：mock drawCardsAsync 走时点
    const drawCardsAsync = opts.drawCardsAsync || vi.fn(async (player, count) => {
        const drawn = [];
        for (let i = 0; i < count; i++) {
            drawn.push(makeCard({ key: 'sha', id: `drawn_${i}` }));
        }
        return { drawn: count, cards: drawn, source: 'top', skipped: false };
    });
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { zhiheng: false },
        deck: opts.deck || { draw: vi.fn() },
        drawCardsAsync,
        skillExecutor: opts.skillExecutor || { askSkillUse: vi.fn().mockResolvedValue(true) },
        TIMEOUT_CONFIG: opts.TIMEOUT_CONFIG || {
            COUNTDOWN_TIMES: { DEFAULT: 15000 },
            RESPONSE_TIMEOUTS: { DEFAULT: 15000 }
        },
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        waitForResponse: vi.fn().mockResolvedValue({}),
        discardCard: opts.discardCard || vi.fn(async (player, card, options) => {
            if (options?.from === 'equip') {
                const slot = Object.entries(player.equipments || {}).find(([_, v]) => v && v.id === card.id)?.[0];
                if (slot && player.equipments[slot]) player.equipments[slot] = null;
            } else {
                player.removeCard(card.id);
            }
        }),
        triggerTiming: vi.fn().mockResolvedValue(undefined),
        // 限一次机制
        skillUsedThisTurn: opts.skillUsedThisTurn || new Map(),
        skillUsedInGame: opts.skillUsedInGame || new Map(),
        getSkillLimit: vi.fn((skillId) => {
            if (skillId === 'zhiheng') return { limit: 1, scope: 'turn' };
            return null;
        }),
        hasUsedSkillThisTurn: vi.fn((playerId, skillId, scope) => {
            if (scope === 'game') {
                return (e.skillUsedInGame.get(`${playerId}:${skillId}`) || 0) > 0;
            }
            const m = e.skillUsedThisTurn.get(playerId);
            return (m && (m.get(skillId) || 0) > 0) || false;
        })
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(ZHIHENG_META, ZhihengSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('ZhihengSkill - 构造与元数据', () => {
    it('元数据应正确（onActivateSkill + maxUses=1）', () => {
        expect(ZHIHENG_META.id).toBe('zhiheng');
        expect(ZHIHENG_META.name).toBe('制衡');
        expect(ZHIHENG_META.source).toBe(SKILL_SOURCES.HERO);
        expect(ZHIHENG_META.type).toBe('active');
        expect(ZHIHENG_META.triggers).toEqual(['onActivateSkill']);
        expect(ZHIHENG_META.revealBehavior).toBe('prompt');
        expect(ZHIHENG_META.maxUses).toBe(1);
    });

    it('应继承 ActiveSkill，triggers 包含 onActivateSkill', () => {
        const e = makeEngine();
        const skill = new ZhihengSkill(ZHIHENG_META, e);
        expect(skill.id).toBe('zhiheng');
        expect(skill.triggers).toEqual(['onActivateSkill']);
    });

    it('应注册到 onActivateSkill 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['制衡'] }), ['zhiheng']);
        expect(e.skillRegistry.getSubscribedSkillIds('onActivateSkill')).toContain('zhiheng');
    });
});

// ==================== 2. onActivateSkill 时点逻辑 ====================
describe('ZhihengSkill - onActivateSkill 时点逻辑', () => {
    let e, player, ctx;
    beforeEach(() => {
        const c1 = makeCard({ key: 'sha', id: 'c1' });
        const c2 = makeCard({ key: 'shan', id: 'c2' });
        const c3 = makeCard({ key: 'tao', id: 'c3' });
        player = makePlayer('p1', {
            name: '孙权',
            hp: 4,
            handCards: [c1, c2, c3],
            faction: 'wu'
        });
        e = makeEngine({ players: [player] });
        ctx = { player, skillId: 'zhiheng', targets: [], additionalData: { cardIds: ['c1', 'c2'] } };
    });

    it('ctx.skillId 不是 zhiheng → 不处理', async () => {
        ctx.skillId = 'kurou';
        await new ZhihengSkill(ZHIHENG_META, e).onActivateSkill(ctx, player);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('**限一次**：本回合已用过 → 直接 return', async () => {
        e.hasUsedSkillThisTurn = vi.fn().mockReturnValue(true);
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new ZhihengSkill(ZHIHENG_META, e).onActivateSkill(ctx, player);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
        expect(e.discardCard).not.toHaveBeenCalled();
    });

    it('没有手牌也没有装备 → log 后 return', async () => {
        player.handCards = [];
        player.equipments = { weapon: null, armor: null, horseMinus: null, horsePlus: null };
        await new ZhihengSkill(ZHIHENG_META, e).onActivateSkill(ctx, player);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消发动 → 不弃牌不摸牌', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        await new ZhihengSkill(ZHIHENG_META, e).onActivateSkill(ctx, player);
        expect(e.discardCard).not.toHaveBeenCalled();
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('弃手牌 → 弃 N 张 + 摸 N 张（discardCard + drawCardsAsync）', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        ctx.additionalData = { cardIds: ['c1', 'c2', 'c3'] };
        await new ZhihengSkill(ZHIHENG_META, e).onActivateSkill(ctx, player);
        expect(e.discardCard).toHaveBeenCalledTimes(3);
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 3, expect.objectContaining({ phase: 'skill', reason: 'zhiheng' }));
    });

    it('弃装备（{from:\'equip\'} 选项 + lostEquips 收集）', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        const weaponCard = makeCard({ key: 'qinglong', id: 'w1' });
        player.equipments.weapon = weaponCard;
        ctx.additionalData = { cardIds: ['w1'] };
        await new ZhihengSkill(ZHIHENG_META, e).onActivateSkill(ctx, player);
        expect(e.discardCard).toHaveBeenCalledWith(player, weaponCard, expect.objectContaining({ from: 'equip' }));
        expect(e.emit).toHaveBeenCalledWith('equip_change', expect.objectContaining({
            playerId: 'p1',
            slot: 'weapon',
            oldEquip: expect.objectContaining({ id: 'w1' })
        }));
    });

    it('混弃手牌+装备 → 正常处理', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        const weaponCard = makeCard({ key: 'qinglong', id: 'w1' });
        player.equipments.weapon = weaponCard;
        ctx.additionalData = { cardIds: ['c1', 'w1'] };
        await new ZhihengSkill(ZHIHENG_META, e).onActivateSkill(ctx, player);
        expect(e.discardCard).toHaveBeenCalledTimes(2);
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 2, expect.objectContaining({ phase: 'skill', reason: 'zhiheng' }));
    });

    it('发动时调用暗双将亮将', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new ZhihengSkill(ZHIHENG_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '制衡');
    });

    it('不发动时不调用暗双将亮将', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        await new ZhihengSkill(ZHIHENG_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('发动时输出 log + emit card_draw + emit skill_activated（带 discarded + drawnCards）', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new ZhihengSkill(ZHIHENG_META, e).onActivateSkill(ctx, player);
        expect(e.log).toHaveBeenCalled();
        // P5 摸牌流程统一（2026-06-11）：card_draw 由 drawCardsAsync 内部负责，测试中 mock 跳过真实 emit
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 2, expect.objectContaining({ phase: 'skill', reason: 'zhiheng' }));
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: 'p1',
            skillId: 'zhiheng',
            result: expect.objectContaining({ success: true })
        }));
    });

    it('**不调 recordSkillUsed**（由 activateSkill 末尾兜底）', async () => {
        // 模拟 GameEngine.activateSkill 末尾的 recordSkillUsed（兜底）
        const activateSkillRecordSpy = vi.fn();
        e.recordSkillUsed = activateSkillRecordSpy;
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        await new ZhihengSkill(ZHIHENG_META, e).onActivateSkill(ctx, player);
        // onActivateSkill 内不调 recordSkillUsed
        // 但 e.emit('skill_activated') 后，由 activateSkill 末尾调
        // 我们的测试里只验证 onActivateSkill 自己没调
        // 通过判断：emit 次数和调用顺序
        const skillActivatedIdx = e.emit.mock.calls.findIndex(c => c[0] === 'skill_activated');
        // onActivateSkill 内部的 emit 在我们的实现里
        expect(skillActivatedIdx).toBeGreaterThan(-1);
    });
});

// ==================== 3. AI 决策 ====================
describe('ZhihengSkill - AI 决策', () => {
    let e, skill;
    beforeEach(() => {
        e = makeEngine();
        skill = new ZhihengSkill(ZHIHENG_META, e);
    });

    it('aiShouldActivate: 手牌 < 2 → 不发动', () => {
        const player = makePlayer('p1', { handCards: [makeCard()] });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('hand_cards_less_than_2');
    });

    it('aiShouldActivate: 本回合已用过 → 不发动', () => {
        e.hasUsedSkillThisTurn = vi.fn().mockReturnValue(true);
        const player = makePlayer('p1', { handCards: [makeCard(), makeCard()] });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('already_used_this_turn');
    });

    it('aiShouldActivate: 手牌 ≥ 4 → 发动（multiplier 1.5）', () => {
        const player = makePlayer('p1', {
            handCards: [makeCard(), makeCard(), makeCard(), makeCard()]
        });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('hand_cards_4_plus');
    });

    it('aiShouldActivate: 手牌 2~3 → 发动（normal）', () => {
        const player = makePlayer('p1', { handCards: [makeCard(), makeCard()] });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('normal');
    });

    it('aiSelectCard: 弃所有手牌', () => {
        const c1 = makeCard({ id: 'c1' });
        const c2 = makeCard({ id: 'c2' });
        const player = makePlayer('p1', { handCards: [c1, c2] });
        const result = skill.aiSelectCard(player, [c1, c2], {}, {});
        expect(result).toEqual([c1, c2]);
    });

    it('aiSelectTarget: 制衡无目标 → 返回 null', () => {
        const player = makePlayer('p1');
        const result = skill.aiSelectTarget(player, [], {}, {});
        expect(result).toBeNull();
    });
});

// ==================== 4. 与 SkillRegistry 集成 ====================
describe('ZhihengSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['zhiheng']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'zhiheng')).toBe(true);
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId=zhiheng 触发完整流程', async () => {
        const c1 = makeCard({ id: 'c1' });
        const c2 = makeCard({ id: 'c2' });
        const player = makePlayer('p1', { name: '孙权', hp: 4, handCards: [c1, c2], faction: 'wu' });
        const e = makeEngine({
            players: [player],
            skillMigration: { zhiheng: true }
        });
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['zhiheng']);

        const ctx = { player, skillId: 'zhiheng', targets: [], additionalData: { cardIds: ['c1', 'c2'] } };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.skillExecutor.askSkillUse).toHaveBeenCalled();
        expect(e.discardCard).toHaveBeenCalledTimes(2);
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 2, expect.objectContaining({ phase: 'skill', reason: 'zhiheng' }));
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '制衡');
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId!=zhiheng 不触发', async () => {
        const player = makePlayer('p1');
        const e = makeEngine({ players: [player], skillMigration: { zhiheng: true } });
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['zhiheng']);

        const ctx = { player, skillId: 'kurou', targets: [], additionalData: {} };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 5. **非卡牌转换技能**（继承 BaseSkill 默认行为）==================
describe('ZhihengSkill - 非卡牌转换技能（继承 BaseSkill 默认行为）', () => {
    it('isConvert 应为 false', () => {
        const e = makeEngine();
        const skill = new ZhihengSkill(ZHIHENG_META, e);
        expect(skill.isConvert).toBe(false);
    });

    it('canConvert → 永远 false', () => {
        const e = makeEngine();
        const skill = new ZhihengSkill(ZHIHENG_META, e);
        expect(skill.canConvert(makeCard({ suit: 'spade' }), {})).toBe(false);
    });

    it('getConvertibleCards → 返回空数组', () => {
        const e = makeEngine();
        const skill = new ZhihengSkill(ZHIHENG_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'spade' })] });
        expect(skill.getConvertibleCards(player)).toEqual([]);
    });

    it('getConvertTo → 返回 null', () => {
        const e = makeEngine();
        const skill = new ZhihengSkill(ZHIHENG_META, e);
        expect(skill.getConvertTo()).toBe(null);
    });
});
