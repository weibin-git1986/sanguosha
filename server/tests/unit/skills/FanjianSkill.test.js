/**
 * FanjianSkill.test.js
 *
 * 测试 FanjianSkill（反间）的完整功能：
 * 1. 构造与元数据
 * 2. onActivateSkill 时点逻辑
 *    - ctx.skillId 过滤
 *    - **限一次**（已用 → return）
 *    - 没有手牌 → return
 *    - 玩家取消发动 → 不问花色
 *    - 询问 + 选目标 + 目标选花色 + 目标选牌
 *    - 给牌 + 比较花色 + 不同则 dealDamageAsync
 *    - 暗双将亮将
 *    - log + emit skill_activated + emit fanjian_suit_selected + emit fanjian_card_reveal
 * 3. AI 决策
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 dispatchTiming('onActivateSkill') 触发
 * 6. **不调 recordSkillUsed**（由 GameEngine.activateSkill 末尾兜底）
 * 7. **非卡牌转换技能**（继承 BaseSkill 默认）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FanjianSkill, FANJIAN_META } from '../../../src/skills/skills/FanjianSkill.js';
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
        toJSON: opts.toJSON || function() { return { key: this.key, name: this.name, id: this.id, suit: this.suit, rank: this.rank }; },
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
        judgeCards: opts.judgeCards || [],
        faction: opts.faction || 'wu',
        team: opts.team || opts.faction || 'wu',
        gender: opts.gender ?? 'male',
        skills: opts.skills || ['反间'],
        markers: opts.markers || {},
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
        skillMigration: opts.skillMigration || { fanjian: false },
        deck: opts.deck || { draw: vi.fn() },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        requestPlayerChoice: opts.requestPlayerChoice || opts.skillExecutor?.requestPlayerChoice || vi.fn().mockResolvedValue({ card: null }),
        TIMEOUT_CONFIG: opts.TIMEOUT_CONFIG || {
            COUNTDOWN_TIMES: { DEFAULT: 15000 },
            RESPONSE_TIMEOUTS: { DEFAULT: 15000 }
        },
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
        dealDamageAsync: opts.dealDamageAsync || vi.fn(async (target, source, amount, element) => {
            target.hp = Math.max(0, target.hp - amount);
            return { amount, source, target: target.id };
        }),
        triggerTiming: vi.fn().mockResolvedValue(undefined),
        // 限一次机制
        skillUsedThisTurn: opts.skillUsedThisTurn || new Map(),
        skillUsedInGame: opts.skillUsedInGame || new Map(),
        getSkillLimit: vi.fn((skillId) => {
            if (skillId === 'fanjian') return { limit: 1, scope: 'turn' };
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
        registry.registerSkillClass(FANJIAN_META, FanjianSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('FanjianSkill - 构造与元数据', () => {
    it('元数据应正确（onActivateSkill + maxUses=1）', () => {
        expect(FANJIAN_META.id).toBe('fanjian');
        expect(FANJIAN_META.name).toBe('反间');
        expect(FANJIAN_META.source).toBe(SKILL_SOURCES.HERO);
        expect(FANJIAN_META.type).toBe('active');
        expect(FANJIAN_META.triggers).toEqual(['onActivateSkill']);
        expect(FANJIAN_META.revealBehavior).toBe('prompt');
        expect(FANJIAN_META.maxUses).toBe(1);
    });

    it('应继承 ActiveSkill，triggers 包含 onActivateSkill', () => {
        const e = makeEngine();
        const skill = new FanjianSkill(FANJIAN_META, e);
        expect(skill.id).toBe('fanjian');
        expect(skill.triggers).toEqual(['onActivateSkill']);
    });

    it('应注册到 onActivateSkill 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['反间'] }), ['fanjian']);
        expect(e.skillRegistry.getSubscribedSkillIds('onActivateSkill')).toContain('fanjian');
    });
});

// ==================== 2. onActivateSkill 时点逻辑 ====================
describe('FanjianSkill - onActivateSkill 时点逻辑', () => {
    let e, player, target, ctx, c1, c2;
    beforeEach(() => {
        c1 = makeCard({ suit: 'spade', name: '♠杀', id: 'c1' });
        c2 = makeCard({ suit: 'heart', name: '♥桃', id: 'c2' });
        player = makePlayer('p1', { name: '周瑜', hp: 4, handCards: [c1, c2], faction: 'wu' });
        target = makePlayer('p2', { name: '曹操', hp: 4, handCards: [], faction: 'wei' });
        e = makeEngine({ players: [player, target] });
        // 默认 mock：target 选 spade，选 c1（♠杀，匹配花色，hp 不变）
        e.requestPlayerChoice = vi.fn().mockImplementation((target, type) => {
            if (type === 'fanjian_suit') return { suit: 'spade' };
            if (type === 'fanjian_card') return { card: c1 };
            return {};
        });
        ctx = {
            player,
            skillId: 'fanjian',
            targets: [target],
            additionalData: {}
        };
    });

    it('ctx.skillId 不是 fanjian → 不处理', async () => {
        ctx.skillId = 'kurou';
        await new FanjianSkill(FANJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('**限一次**：本回合已用过 → 直接 return', async () => {
        e.hasUsedSkillThisTurn = vi.fn().mockReturnValue(true);
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new FanjianSkill(FANJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(e.dealDamageAsync).not.toHaveBeenCalled();
    });

    it('没有手牌 → log 后 return', async () => {
        player.handCards = [];
        await new FanjianSkill(FANJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消发动 → 不问花色不取牌', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new FanjianSkill(FANJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.requestPlayerChoice).not.toHaveBeenCalled();
    });

    it('**花色相同**：target 选 spade，card 是 spade → target 不掉血', async () => {
        e.requestPlayerChoice = vi.fn().mockImplementation((target, type) => {
            if (type === 'fanjian_suit') return { suit: 'spade' };
            if (type === 'fanjian_card') return { card: makeCard({ suit: 'spade', id: 'c1' }) };
            return {};
        });
        ctx.additionalData = { suit: 'spade', cardId: 'c1' };
        const hpBefore = target.hp;
        await new FanjianSkill(FANJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.dealDamageAsync).not.toHaveBeenCalled();
        expect(target.hp).toBe(hpBefore);
    });

    it('**花色不同**：target 选 heart，card 是 spade → target 掉 1 点血', async () => {
        e.requestPlayerChoice = vi.fn().mockImplementation((target, type) => {
            if (type === 'fanjian_suit') return { suit: 'heart' };
            if (type === 'fanjian_card') return { card: makeCard({ suit: 'spade', id: 'c1' }) };
            return {};
        });
        ctx.additionalData = { suit: 'heart', cardId: 'c1' };
        const hpBefore = target.hp;
        await new FanjianSkill(FANJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.dealDamageAsync).toHaveBeenCalledWith(target, player, 1, 'normal');
        expect(target.hp).toBe(hpBefore - 1);
    });

    it('**给牌**：giveCardFromHand（player → target）', async () => {
        ctx.additionalData = { suit: 'spade', cardId: 'c1' };
        e.requestPlayerChoice = vi.fn().mockImplementation((target, type) => {
            if (type === 'fanjian_suit') return { suit: 'spade' };
            if (type === 'fanjian_card') return { card: c1 };
            return {};
        });
        await new FanjianSkill(FANJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.giveCardFromHand).toHaveBeenCalledWith(player, c1, target, { reason: 'fanjian' });
    });

    it('P47：发动时不再调用 checkAndRevealForSkill（已由 activateSkill 入口统一处理）', async () => {
        ctx.additionalData = { suit: 'spade', cardId: 'c1' };
        await new FanjianSkill(FANJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('不发动时不调用暗双将亮将', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new FanjianSkill(FANJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('发动时输出 log + emit skill_activated + fanjian_suit_selected + fanjian_card_reveal', async () => {
        ctx.additionalData = { suit: 'heart', cardId: 'c1' };
        e.requestPlayerChoice = vi.fn().mockImplementation((target, type) => {
            if (type === 'fanjian_suit') return { suit: 'heart' };
            if (type === 'fanjian_card') return { card: makeCard({ suit: 'spade', id: 'c1' }) };
            return {};
        });
        await new FanjianSkill(FANJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.log).toHaveBeenCalled();
        expect(e.emit).toHaveBeenCalledWith('fanjian_suit_selected', expect.objectContaining({
            playerId: 'p1',
            targetId: 'p2',
            suit: 'heart'
        }));
        expect(e.emit).toHaveBeenCalledWith('fanjian_card_reveal', expect.objectContaining({
            playerId: 'p1',
            targetId: 'p2',
            suit: 'heart'
        }));
        // P45 修复：不再直接 emit skill_activated，改为设置 ctx.result
        expect(ctx.result).toEqual(expect.objectContaining({ success: true, damaged: true }));
    });
});

// ==================== 3. AI 决策 ====================
describe('FanjianSkill - AI 决策', () => {
    let e, skill;
    beforeEach(() => {
        e = makeEngine();
        skill = new FanjianSkill(FANJIAN_META, e);
    });

    it('aiShouldActivate: 本回合已用过 → 不发动', () => {
        e.hasUsedSkillThisTurn = vi.fn().mockReturnValue(true);
        const player = makePlayer('p1', { handCards: [makeCard()] });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('already_used_this_turn');
    });

    it('aiShouldActivate: 没有手牌 → 不发动', () => {
        const player = makePlayer('p1', { handCards: [] });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_hand_cards');
    });

    it('aiShouldActivate: 手牌 < 2 → 不发动（2026-06-10 AI 改进）', () => {
        const player = makePlayer('p1', { handCards: [makeCard()], faction: 'wu' });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('hand_cards_too_few');
    });

    it('aiShouldActivate: 没有敌对角色 → 不发动', () => {
        const player = makePlayer('p1', { handCards: [makeCard(), makeCard()], faction: 'wu' });
        const friend = makePlayer('p2', { faction: 'wu' });
        e.players = [player, friend];
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_enemy');
    });

    it('aiShouldActivate: 有手牌(>=2) + 有敌对角色 → 发动', () => {
        const player = makePlayer('p1', { handCards: [makeCard(), makeCard()], faction: 'wu' });
        const enemy = makePlayer('p2', { faction: 'wei' });
        e.players = [player, enemy];
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
    });

    it('aiSelectCard: 返回 null（反间无源牌选择）', () => {
        const player = makePlayer('p1');
        const result = skill.aiSelectCard(player, [], {}, {});
        expect(result).toBeNull();
    });

    it('aiSelectTarget: 选 hp 最低 + 手牌最少的敌对角色', () => {
        const me = makePlayer('p1', { faction: 'wu' });
        const e1 = makePlayer('p2', { hp: 2, handCards: [makeCard(), makeCard()], faction: 'wei' });
        const e2 = makePlayer('p3', { hp: 1, handCards: [makeCard()], faction: 'wei' });  // hp 最低
        e.players = [me, e1, e2];
        const result = skill.aiSelectTarget(me, [], {}, {});
        expect(result).toBe(e2);
    });
});

// ==================== 4. 与 SkillRegistry 集成 ====================
describe('FanjianSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['fanjian']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'fanjian')).toBe(true);
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId=fanjian 触发完整流程', async () => {
        const card = makeCard({ suit: 'spade', id: 'c1' });
        const player = makePlayer('p1', { name: '周瑜', hp: 4, handCards: [card], faction: 'wu' });
        const target = makePlayer('p2', { name: '曹操', hp: 4, handCards: [], faction: 'wei' });
        const e = makeEngine({
            players: [player, target],
            skillMigration: { fanjian: true }
        });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.requestPlayerChoice = vi.fn().mockImplementation((target, type) => {
            if (type === 'fanjian_suit') return { suit: 'heart' };
            if (type === 'fanjian_card') return { card };
            return {};
        });
        e.skillRegistry.attachToPlayer(player, ['fanjian']);

        const hpBefore = target.hp;
        const ctx = { player, skillId: 'fanjian', targets: [target], additionalData: { suit: 'heart', cardId: 'c1' } };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.giveCardFromHand).toHaveBeenCalledWith(player, card, target, { reason: 'fanjian' });
        expect(e.dealDamageAsync).toHaveBeenCalledWith(target, player, 1, 'normal');
        expect(target.hp).toBe(hpBefore - 1);
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId!=fanjian 不触发', async () => {
        const player = makePlayer('p1');
        const e = makeEngine({ players: [player], skillMigration: { fanjian: true } });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['fanjian']);

        const ctx = { player, skillId: 'lijian', targets: [], additionalData: {} };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 5. **非卡牌转换技能**（继承 BaseSkill 默认行为）==================
describe('FanjianSkill - 非卡牌转换技能（继承 BaseSkill 默认行为）', () => {
    it('isConvert 应为 false', () => {
        const e = makeEngine();
        const skill = new FanjianSkill(FANJIAN_META, e);
        expect(skill.isConvert).toBe(false);
    });

    it('canConvert → 永远 false', () => {
        const e = makeEngine();
        const skill = new FanjianSkill(FANJIAN_META, e);
        expect(skill.canConvert(makeCard({ suit: 'spade' }), {})).toBe(false);
    });

    it('getConvertibleCards → 返回空数组', () => {
        const e = makeEngine();
        const skill = new FanjianSkill(FANJIAN_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'spade' })] });
        expect(skill.getConvertibleCards(player)).toEqual([]);
    });

    it('getConvertTo → 返回 null', () => {
        const e = makeEngine();
        const skill = new FanjianSkill(FANJIAN_META, e);
        expect(skill.getConvertTo()).toBe(null);
    });
});
