/**
 * RendeSkill.test.js
 *
 * 测试 RendeSkill（仁德）的完整功能：
 * 1. 构造与元数据
 * 2. onActivateSkill 时点逻辑
 *    - ctx.skillId 过滤
 *    - **累计 ≥ 2 张时回复 1 点体力**（首次达标）
 *    - 累计 ≥ 2 张但 hp=maxHp → 不回复
 *    - 累计 ≥ 2 张但 prevCount 已 ≥ 2 → 不再回复（已回复过）
 *    - 选目标 + 选手牌 + giveCardFromHand
 *    - 暗双将亮将
 *    - log + emit
 * 3. AI 决策（aiShouldActivate / aiSelectCard / aiSelectTarget）
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 dispatchTiming('onActivateSkill') 触发
 * 6. **非卡牌转换技能**（isConvert=false）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { RendeSkill, RENDE_META } from '../../../src/skills/skills/RendeSkill.js';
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
        faction: opts.faction || 'shu',
        team: opts.team || opts.faction || 'shu',
        rendeCardsGiven: opts.rendeCardsGiven ?? 0,  // 历史字段（仅兼容旧 SkillExecutor.executeRende 兜底）
        markers: Object.assign({ rende: { cardsGivenThisTurn: opts.rendeCardsGiven ?? 0 } }, opts.markers || {}),  // 仁德状态自管（project_memory 规则）
        skills: opts.skills || ['仁德'],
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) {
            return this.skills?.includes(skillId);
        }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        // AI 决策 mock：复用 faction/team 逻辑供 isEnemy/isAlly 调用
        aiBrain: {
            isEnemy: (p1, p2) => p1.faction !== p2.faction || p1.team !== p2.team,
            isTeammate: (p1, p2) => p1.id === p2.id || p1.faction === p2.faction || p1.team === p2.team
        },
        skillMigration: opts.skillMigration || { rende: false },
        deck: opts.deck || { draw: vi.fn() },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        TIMEOUT_CONFIG: opts.TIMEOUT_CONFIG || {
            COUNTDOWN_TIMES: { DEFAULT: 15000 },
            RESPONSE_TIMEOUTS: { DEFAULT: 15000 }
        },
        judgeCards: new Map(),
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        waitForResponse: vi.fn().mockResolvedValue({}),
        giveCardFromHand: vi.fn(async (player, card, target, options) => {
            const idx = player.handCards.indexOf(card);
            if (idx > -1) player.handCards.splice(idx, 1);
            target.handCards.push(card);
        }),
        // 第 31 批 P31b（2026-06-15）：HealSystem.healAsync 统一入口
        // Mock 内部调用 e.emit('heal', ...) 兼容旧测试断言（参照 flipStateSystem/chainStateSystem mock 范式）
        healSystem: {
            healAsync: opts.healAsync || vi.fn().mockImplementation(async (target, source, amount, options = {}) => {
                const effectiveMaxHp = options.isDying
                    ? ((target.maxHp && target.maxHp > 0) ? target.maxHp : 1)
                    : target.maxHp;
                const expectedHp = Math.min(target.hp + amount, effectiveMaxHp);
                const actualHealed = expectedHp - target.hp;
                if (actualHealed <= 0) return { success: false, error: '目标已满体力' };
                target.hp = expectedHp;
                if (!options.skipLog) {
                    e.log(`${target.name || target.id} 回复${actualHealed}点体力`, 'heal', { playerId: target.id, amount: actualHealed });
                }
                e.emit('heal', {
                    playerId: target.id,
                    amount: actualHealed,
                    currentHp: target.hp,
                    fromSkill: options.skill,
                    isDying: options.isDying || false
                });
                return { success: true, healed: actualHealed, currentHp: target.hp };
            })
        },
        triggerTiming: vi.fn().mockResolvedValue(undefined)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(RENDE_META, RendeSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('RendeSkill - 构造与元数据', () => {
    it('元数据应正确（onActivateSkill + playPhaseBegin + playAfter + target=OTHER + 无 maxUses）', () => {
        expect(RENDE_META.id).toBe('rende');
        expect(RENDE_META.name).toBe('仁德');
        expect(RENDE_META.source).toBe(SKILL_SOURCES.HERO);
        expect(RENDE_META.type).toBe('active');
        expect(RENDE_META.triggers).toEqual(['onActivateSkill', 'playPhaseBegin', 'playAfter']);
        expect(RENDE_META.revealBehavior).toBe('prompt');
    });

    it('应继承 ActiveSkill，triggers 包含 onActivateSkill + playPhaseBegin + playAfter', () => {
        const e = makeEngine();
        const skill = new RendeSkill(RENDE_META, e);
        expect(skill.id).toBe('rende');
        expect(skill.triggers).toEqual(['onActivateSkill', 'playPhaseBegin', 'playAfter']);
    });

    it('应注册到 onActivateSkill 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['仁德'] }), ['rende']);
        expect(e.skillRegistry.getSubscribedSkillIds('onActivateSkill')).toContain('rende');
    });
});

// ==================== 2. onActivateSkill 时点逻辑 ====================
describe('RendeSkill - onActivateSkill 时点逻辑', () => {
    let e, player, target, ctx;
    beforeEach(() => {
        const c1 = makeCard({ key: 'sha', id: 'c1' });
        const c2 = makeCard({ key: 'shan', id: 'c2' });
        player = makePlayer('p1', { name: '刘备', hp: 3, maxHp: 4, handCards: [c1, c2], faction: 'shu' });
        target = makePlayer('p2', { name: '关羽', hp: 4, maxHp: 4, handCards: [], faction: 'shu' });
        e = makeEngine({ players: [player, target] });
        ctx = {
            player,
            skillId: 'rende',
            targets: [target],
            additionalData: { cardIds: ['c1', 'c2'] },
            sourceCard: null
        };
    });

    it('ctx.skillId 不是 rende → 不处理', async () => {
        ctx.skillId = 'kurou';
        await new RendeSkill(RENDE_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('没有手牌 → log 后 return', async () => {
        player.handCards = [];
        await new RendeSkill(RENDE_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消发动 → 不给牌', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new RendeSkill(RENDE_META, e).onActivateSkill(ctx, player);
        expect(e.giveCardFromHand).not.toHaveBeenCalled();
    });

    it('**累计 ≥ 2 张时回复 1 点体力**（首次达标）', async () => {
        player.markers.rende.cardsGivenThisTurn = 0;
        player.hp = 3;
        player.maxHp = 4;
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new RendeSkill(RENDE_META, e).onActivateSkill(ctx, player);
        expect(e.giveCardFromHand).toHaveBeenCalledTimes(2);
        expect(player.markers.rende.cardsGivenThisTurn).toBe(2);
        expect(e.healSystem.healAsync).toHaveBeenCalledWith(player, player, 1, expect.objectContaining({ reason: 'rende', skill: 'rende' }));
    });

    it('累计 ≥ 2 张但 hp 已满 → 不回复', async () => {
        player.markers.rende.cardsGivenThisTurn = 0;
        player.hp = 4;
        player.maxHp = 4;
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new RendeSkill(RENDE_META, e).onActivateSkill(ctx, player);
        expect(e.healSystem.healAsync).not.toHaveBeenCalled();
    });

    it('累计 ≥ 2 张但 prevCount 已 ≥ 2 → 不再回复（已回复过）', async () => {
        player.markers.rende.cardsGivenThisTurn = 1;  // prevCount=1
        // 给 1 张 → rendeCardsGiven=2 → 首次达标
        ctx.additionalData = { cardIds: ['c1'] };
        player.hp = 3;
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new RendeSkill(RENDE_META, e).onActivateSkill(ctx, player);
        // 这次达标应该回复
        expect(e.healSystem.healAsync).toHaveBeenCalled();

        // 第二次：rendeCardsGiven=2 → prevCount=2
        e.healSystem.healAsync.mockClear();
        await new RendeSkill(RENDE_META, e).onActivateSkill(ctx, player);
        expect(e.healSystem.healAsync).not.toHaveBeenCalled();
    });

    it('只给 1 张牌 → 不回复（未达 2）', async () => {
        player.markers.rende.cardsGivenThisTurn = 0;
        player.hp = 3;
        ctx.additionalData = { cardIds: ['c1'] };
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new RendeSkill(RENDE_META, e).onActivateSkill(ctx, player);
        expect(e.giveCardFromHand).toHaveBeenCalledTimes(1);
        expect(e.healSystem.healAsync).not.toHaveBeenCalled();
    });

    it('P47：发动时不再调用暗双将亮将（由 activateSkill 入口统一处理）', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new RendeSkill(RENDE_META, e).onActivateSkill(ctx, player);
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('不发动时不调用暗双将亮将', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new RendeSkill(RENDE_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('发动时输出 log + 设置 ctx.result（带 targetId + givenCount + healed）', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new RendeSkill(RENDE_META, e).onActivateSkill(ctx, player);
        expect(e.log).toHaveBeenCalled();
        // P45 修复：不再直接 emit skill_activated，改为设置 ctx.result
        expect(ctx.result).toEqual(expect.objectContaining({
            success: true,
            targetId: 'p2',
            givenCount: 2,
            healed: true
        }));
    });

    it('发动时调用 giveCardFromHand N 次（每张牌）', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new RendeSkill(RENDE_META, e).onActivateSkill(ctx, player);
        expect(e.giveCardFromHand).toHaveBeenCalledTimes(2);
    });
});

// ==================== 3. AI 决策 ====================
describe('RendeSkill - AI 决策', () => {
    let e, skill;
    beforeEach(() => {
        e = makeEngine();
        skill = new RendeSkill(RENDE_META, e);
    });

    it('aiShouldActivate: 手牌 < 2 → 不发动', () => {
        const me = makePlayer('p1', { handCards: [makeCard()] });
        const result = skill.aiShouldActivate(me, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('hand_cards_less_than_2');
    });

    it('aiShouldActivate: 没友军 → 不发动', () => {
        const me = makePlayer('p1', {
            handCards: [makeCard(), makeCard()],
            faction: 'shu'
        });
        e.players = [me, makePlayer('p2', { faction: 'wei' })];  // 没友军
        const result = skill.aiShouldActivate(me, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_ally');
    });

    it('aiShouldActivate: 有友军 + 手牌 ≥ 2 → 发动', () => {
        const me = makePlayer('p1', {
            handCards: [makeCard(), makeCard()],
            faction: 'shu'
        });
        e.players = [me, makePlayer('p2', { faction: 'shu' })];
        const result = skill.aiShouldActivate(me, {}, {});
        expect(result.activate).toBe(true);
    });

    it('aiSelectCard: 选前 2 张手牌', () => {
        const c1 = makeCard({ id: 'c1' });
        const c2 = makeCard({ id: 'c2' });
        const c3 = makeCard({ id: 'c3' });
        const me = makePlayer('p1', { handCards: [c1, c2, c3] });
        const result = skill.aiSelectCard(me, [c1, c2, c3], {}, {});
        expect(result).toEqual([c1, c2]);
    });

    it('aiSelectTarget: 选 hp 缺口最大 + 手牌最少的友军', () => {
        const me = makePlayer('p1', { faction: 'shu' });
        const ally1 = makePlayer('p2', {
            hp: 2, maxHp: 4,  // 缺 2
            handCards: [makeCard(), makeCard()],
            faction: 'shu'
        });
        const ally2 = makePlayer('p3', {
            hp: 1, maxHp: 4,  // 缺 3（最大）
            handCards: [makeCard()],
            faction: 'shu'
        });
        e.players = [me, ally1, ally2];
        const result = skill.aiSelectTarget(me, [], {}, {});
        expect(result).toBe(ally2);
    });
});

// ==================== 4. 与 SkillRegistry 集成 ====================
describe('RendeSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['rende']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'rende')).toBe(true);
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId=rende 触发完整流程', async () => {
        const c1 = makeCard({ id: 'c1' });
        const c2 = makeCard({ id: 'c2' });
        const player = makePlayer('p1', { name: '刘备', hp: 3, maxHp: 4, handCards: [c1, c2], faction: 'shu' });
        const target = makePlayer('p2', { name: '关羽', hp: 4, maxHp: 4, handCards: [], faction: 'shu' });
        const e = makeEngine({
            players: [player, target],
            skillMigration: { rende: true }
        });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['rende']);

        const ctx = { player, skillId: 'rende', targets: [target], additionalData: { cardIds: ['c1', 'c2'] } };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.giveCardFromHand).toHaveBeenCalledTimes(2);
        expect(player.markers.rende.cardsGivenThisTurn).toBe(2);
        expect(e.healSystem.healAsync).toHaveBeenCalledWith(player, player, 1, expect.objectContaining({ reason: 'rende', skill: 'rende' }));
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId!=rende 不触发', async () => {
        const player = makePlayer('p1');
        const e = makeEngine({ players: [player], skillMigration: { rende: true } });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['rende']);

        const ctx = { player, skillId: 'kurou', targets: [], additionalData: {} };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 5. **非卡牌转换技能**（继承 BaseSkill 默认行为）==================
describe('RendeSkill - 非卡牌转换技能（继承 BaseSkill 默认行为）', () => {
    it('isConvert 应为 false（仁德不是卡牌转换技能）', () => {
        const e = makeEngine();
        const skill = new RendeSkill(RENDE_META, e);
        expect(skill.isConvert).toBe(false);
    });

    it('canConvert → 永远 false', () => {
        const e = makeEngine();
        const skill = new RendeSkill(RENDE_META, e);
        expect(skill.canConvert(makeCard({ suit: 'spade' }), {})).toBe(false);
    });

    it('getConvertibleCards → 返回空数组', () => {
        const e = makeEngine();
        const skill = new RendeSkill(RENDE_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'spade' })] });
        expect(skill.getConvertibleCards(player)).toEqual([]);
    });

    it('getConvertTo → 返回 null', () => {
        const e = makeEngine();
        const skill = new RendeSkill(RENDE_META, e);
        expect(skill.getConvertTo()).toBe(null);
    });
});
