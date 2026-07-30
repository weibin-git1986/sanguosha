/**
 * LijianSkill.test.js
 *
 * 测试 LijianSkill（离间）的完整功能：
 * 1. 构造与元数据
 * 2. onActivateSkill 时点逻辑
 *    - ctx.skillId 过滤
 *    - **限一次**（已用 → return）
 *    - 没有手牌 → return
 *    - 玩家取消发动 → 不选目标不弃牌
 *    - **性别限制**：ctx.targets 含女性 → return
 *    - **目标已死亡**：ctx.targets 含死亡 → return
 *    - **男性 < 2** → return
 *    - 询问 + 选目标 + 选手牌
 *    - 弃牌 + 发起决斗
 *    - 暗双将亮将
 *    - log + emit skill_activated
 * 3. AI 决策
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 dispatchTiming('onActivateSkill') 触发
 * 6. **不调 recordSkillUsed**（由 GameEngine.activateSkill 末尾兜底）
 * 7. **非卡牌转换技能**（继承 BaseSkill 默认）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LijianSkill, LIJIAN_META } from '../../../src/skills/skills/LijianSkill.js';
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
        faction: opts.faction || 'qun',
        team: opts.team || opts.faction || 'qun',
        gender: opts.gender ?? 'male',
        skills: opts.skills || ['离间'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) {
            return this.skills?.includes(skillId);
        }
    };
}

function makeEngine(opts = {}) {
    // 第 32 批 P33d（2026-06-15）：executeJuedou 改走 trickSystem
    // 两个引用指向同一 vi.fn 实例（保证 mock.calls 共享）
    const _executeJuedouMock = opts.executeJuedou || vi.fn(async (t1, t2, card) => ({ success: true, initiator: t1.id, target: t2.id, card }));
    const e = {
        players: opts.players || [],
        // AI 决策 mock：复用 faction/team 逻辑供 isEnemy/isAlly 调用
        aiBrain: {
            isEnemy: (p1, p2) => p1.faction !== p2.faction || p1.team !== p2.team,
            isTeammate: (p1, p2) => p1.id === p2.id || p1.faction === p2.faction || p1.team === p2.team
        },
        skillMigration: opts.skillMigration || { lijian: false },
        deck: opts.deck || { draw: vi.fn() },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        requestPlayerChoice: opts.requestPlayerChoice || opts.skillExecutor?.requestPlayerChoice || vi.fn().mockResolvedValue({ card: null }),
        // P50 修复：onActivateSkill 改走 askAndPick 统一入口（与 zhiheng 对齐）
        askAndPick: opts.askAndPick || opts.skillExecutor?.askAndPick || vi.fn().mockResolvedValue({ used: true, cardIds: [] }),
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
            const idx = player.handCards.indexOf(card);
            if (idx > -1) player.handCards.splice(idx, 1);
        }),
        // 第 32 批 P33d（2026-06-15）：executeJuedou 改走 trickSystem
        // 两个引用指向同一 vi.fn 实例（_executeJuedouMock，保证 mock.calls 共享）
        trickSystem: {
            executeJuedou: _executeJuedouMock
        },
        // 保留旧引用（向下兼容）
        executeJuedou: _executeJuedouMock,
        triggerTiming: vi.fn().mockResolvedValue(undefined),
        // 限一次机制
        skillUsedThisTurn: opts.skillUsedThisTurn || new Map(),
        skillUsedInGame: opts.skillUsedInGame || new Map(),
        getSkillLimit: vi.fn((skillId) => {
            if (skillId === 'lijian') return { limit: 1, scope: 'turn' };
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
        registry.registerSkillClass(LIJIAN_META, LijianSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('LijianSkill - 构造与元数据', () => {
    it('元数据应正确（onActivateSkill + maxUses=1 + targetType=OTHER）', () => {
        expect(LIJIAN_META.id).toBe('lijian');
        expect(LIJIAN_META.name).toBe('离间');
        expect(LIJIAN_META.source).toBe(SKILL_SOURCES.HERO);
        expect(LIJIAN_META.type).toBe('active');
        expect(LIJIAN_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(LIJIAN_META.triggers).toEqual(['onActivateSkill']);
        expect(LIJIAN_META.targetType).toBe('OTHER');
        expect(LIJIAN_META.revealBehavior).toBe('prompt');
        expect(LIJIAN_META.maxUses).toBe(1);
    });

    it('应继承 ActiveSkill，triggers 包含 onActivateSkill', () => {
        const e = makeEngine();
        const skill = new LijianSkill(LIJIAN_META, e);
        expect(skill.id).toBe('lijian');
        expect(skill.triggers).toEqual(['onActivateSkill']);
    });

    it('应注册到 onActivateSkill 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['离间'] }), ['lijian']);
        expect(e.skillRegistry.getSubscribedSkillIds('onActivateSkill')).toContain('lijian');
    });
});

// ==================== 2. onActivateSkill 时点逻辑 ====================
describe('LijianSkill - onActivateSkill 时点逻辑', () => {
    let e, player, target1, target2, ctx, c1, c2;
    beforeEach(() => {
        c1 = makeCard({ suit: 'spade', name: '♠杀', id: 'c1' });
        c2 = makeCard({ suit: 'heart', name: '♥桃', id: 'c2' });
        player = makePlayer('p1', {
            name: '貂蝉', hp: 4, handCards: [c1, c2], faction: 'qun', team: 'qun', gender: 'female'
        });
        target1 = makePlayer('p2', {
            name: '吕布', hp: 4, handCards: [], faction: 'qun', team: 'qun', gender: 'male'
        });
        target2 = makePlayer('p3', {
            name: '张飞', hp: 4, handCards: [], faction: 'shu', team: 'shu', gender: 'male'
        });
        e = makeEngine({ players: [player, target1, target2] });
        // 默认 mock：requestPlayerChoice 按 responseType 分流返回
        // - 'lijian_selectTargets' → 返回目标 ID 数组（目标选择）
        // - 其他 → 返回 { card: c1 }（兼容旧测试的卡牌选择路径）
        e.requestPlayerChoice = vi.fn().mockImplementation((p, responseType, options) => {
            if (responseType === 'lijian_selectTargets') {
                return Promise.resolve({ targetIds: [target1.id, target2.id] });
            }
            return Promise.resolve({ card: c1 });
        });
        // 默认 mock：askAndPick 返回第一张手牌（c1）—— 与 onActivateSkill 实际调用路径对齐
        e.askAndPick = vi.fn().mockResolvedValue({ used: true, cardIds: [c1.id] });
        // 默认 mock：waitForResponse 返回 [target1, target2]（保留向下兼容，部分测试仍用）
        e.waitForResponse = vi.fn().mockResolvedValue({ targetIds: [target1.id, target2.id] });
        ctx = {
            player,
            skillId: 'lijian',
            targets: null,
            additionalData: {}
        };
    });

    it('ctx.skillId 不是 lijian → 不处理', async () => {
        ctx.skillId = 'fanjian';
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('**限一次**：本回合已用过 → 直接 return', async () => {
        e.hasUsedSkillThisTurn = vi.fn().mockReturnValue(true);
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(e.discardCard).not.toHaveBeenCalled();
        expect(e.trickSystem.executeJuedou).not.toHaveBeenCalled();
    });

    it('没有手牌 → log 后 return', async () => {
        player.handCards = [];
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消发动 → 不选目标不弃牌不决斗 + log cancelled', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.askAndPick).not.toHaveBeenCalled();
        expect(e.discardCard).not.toHaveBeenCalled();
        expect(e.trickSystem.executeJuedou).not.toHaveBeenCalled();
        // 2026-06-10 与放逐对齐：取消时显式 log
        expect(e.log).toHaveBeenCalledWith(
            expect.stringContaining('取消了【离间】'),
            'skill',
            expect.objectContaining({
                playerId: 'p1',
                skill: 'lijian',
                cancelled: true
            })
        );
    });

    it('**性别限制**：ctx.targets 含女性 → return', async () => {
        const female = makePlayer('p4', { name: '甄姬', gender: 'female' });
        ctx.targets = [target1, female];
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.discardCard).not.toHaveBeenCalled();
        expect(e.trickSystem.executeJuedou).not.toHaveBeenCalled();
    });

    it('**目标已死亡**：ctx.targets 含死亡 → return', async () => {
        const dead = makePlayer('p4', { name: '关羽', isDead: true, gender: 'male' });
        ctx.targets = [target1, dead];
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.discardCard).not.toHaveBeenCalled();
        expect(e.trickSystem.executeJuedou).not.toHaveBeenCalled();
    });

    it('**男性 < 2**：e.players 男性不足 → return', async () => {
        e.players = [player, makePlayer('p4', { name: '甄姬', gender: 'female' })];
        ctx.targets = null;
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.discardCard).not.toHaveBeenCalled();
        expect(e.trickSystem.executeJuedou).not.toHaveBeenCalled();
    });

    it('**选牌**：ctx.additionalData.cardId 已指定 → 跳过 askAndPick', async () => {
        ctx.additionalData = { cardId: 'c1' };
        ctx.targets = [target1, target2];
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.askAndPick).not.toHaveBeenCalled();
        expect(e.discardCard).toHaveBeenCalledWith(player, c1, { reason: 'lijian', silentLog: true });
    });

    it('**选牌**：ctx.additionalData.cardIds[0] 已指定 → 跳过 askAndPick', async () => {
        ctx.additionalData = { cardIds: ['c1'] };
        ctx.targets = [target1, target2];
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.askAndPick).not.toHaveBeenCalled();
        expect(e.discardCard).toHaveBeenCalledWith(player, c1, { reason: 'lijian', silentLog: true });
    });

    it('**选牌**：未指定 cardId → 调用 askAndPick 选牌', async () => {
        ctx.additionalData = {};
        ctx.targets = [target1, target2];
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.askAndPick).toHaveBeenCalledWith(player, expect.objectContaining({
            responseType: 'lijian_card',
            reason: '发动【离间】，请选择一张手牌弃置'
        }));
        expect(e.discardCard).toHaveBeenCalled();
    });

    it('**弃牌**：discardCard 调用', async () => {
        ctx.additionalData = { cardId: 'c1' };
        ctx.targets = [target1, target2];
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.discardCard).toHaveBeenCalledWith(player, c1, { reason: 'lijian', silentLog: true });
    });

    it('**发起决斗**：executeJuedou 调用，target1 对 target2', async () => {
        ctx.additionalData = { cardId: 'c1' };
        ctx.targets = [target1, target2];
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.trickSystem.executeJuedou).toHaveBeenCalledTimes(1);
        const [t1, t2, juedouCard] = e.executeJuedou.mock.calls[0];
        expect(t1).toBe(target1);
        expect(t2).toBe(target2);
        // 2026-07-28 修复：离间虚拟决斗无关联牌，suit/rank 为 null，isVirtual=true
        // 离间弃置的牌是 cost（发动代价），不是转化牌的源牌，故虚拟决斗无 convertedCards
        expect(juedouCard).toMatchObject({
            key: 'juedou', name: '决斗', type: 'trick', suit: null, rank: null, isVirtual: true, fromSkill: 'lijian'
        });
        expect(juedouCard.id).toMatch(/^lijian_juedou_/);
    });

    it('**AI 选目标**：requestPlayerChoice 返回 [target1, target2] → 选这两人', async () => {
        ctx.additionalData = { cardId: 'c1' };
        ctx.targets = null;
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.requestPlayerChoice).toHaveBeenCalledWith(
            player, 'lijian_selectTargets', expect.objectContaining({
                emitData: expect.any(Object)
            })
        );
        expect(e.trickSystem.executeJuedou).toHaveBeenCalledWith(target1, target2, expect.objectContaining({ key: 'juedou' }));
        expect(e.discardCard).toHaveBeenCalledWith(player, c1, { reason: 'lijian', silentLog: true });
    });

    it('**AI 选目标兜底**：requestPlayerChoice 返回空 → 取消发动（不选盟友，修复旧 bug）', async () => {
        const otherMale = makePlayer('p4', { name: '马超', gender: 'male' });
        e.players = [player, target1, target2, otherMale];
        // 模拟 requestPlayerChoice 返回空 targetIds（如 AI 无有效敌对目标）
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ targetIds: [] });
        ctx.additionalData = { cardId: 'c1' };
        ctx.targets = null;
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        // 修复后：不再 fallback 到前 2 个男性（可能选到盟友），而是取消发动
        expect(e.trickSystem.executeJuedou).not.toHaveBeenCalled();
        expect(ctx.cancelled).toBe(true);
    });

    it('P47：发动时不再调用 checkAndRevealForSkill（已由 activateSkill 入口统一处理）', async () => {
        ctx.additionalData = { cardId: 'c1' };
        ctx.targets = [target1, target2];
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('不发动时不调用暗双将亮将', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('发动时输出 log + 设置 ctx.result', async () => {
        const card = makeCard({ suit: 'spade', id: 'c1' });
        ctx.additionalData = { cardId: 'c1' };
        ctx.targets = [target1, target2];
        await new LijianSkill(LIJIAN_META, e).onActivateSkill(ctx, player);
        expect(e.log).toHaveBeenCalledWith(
            expect.stringContaining('发动【离间】'),
            'skill',
            expect.objectContaining({
                playerId: 'p1',
                skill: 'lijian',
                targetIds: ['p2', 'p3'],
                discardedCard: expect.objectContaining({ id: 'c1' })
            })
        );
        // P45 修复：不再直接 emit skill_activated，改为设置 ctx.result
        expect(ctx.result).toEqual(expect.objectContaining({
            success: true,
            targetIds: ['p2', 'p3'],
            discardedCard: expect.objectContaining({ id: 'c1' })
        }));
    });
});

// ==================== 3. AI 决策 ====================
describe('LijianSkill - AI 决策', () => {
    let e, skill;
    beforeEach(() => {
        e = makeEngine();
        skill = new LijianSkill(LIJIAN_META, e);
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

    it('aiShouldActivate: 男性敌对角色 < 2 → 不发动', () => {
        const player = makePlayer('p1', { handCards: [makeCard()], faction: 'qun' });
        const friend1 = makePlayer('p2', { faction: 'qun', gender: 'male' });
        const friend2 = makePlayer('p3', { faction: 'qun', gender: 'male' });
        const enemy1 = makePlayer('p4', { faction: 'shu', gender: 'male' });
        e.players = [player, friend1, friend2, enemy1];
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('not_enough_male_enemies');
    });

    it('aiShouldActivate: 有手牌 + 2 名男性敌对 → 发动', () => {
        const player = makePlayer('p1', { handCards: [makeCard()], faction: 'qun' });
        const enemy1 = makePlayer('p2', { faction: 'shu', gender: 'male' });
        const enemy2 = makePlayer('p3', { faction: 'wei', gender: 'male' });
        e.players = [player, enemy1, enemy2];
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('have_2_male_enemies_and_hand_cards');
    });

    it('aiSelectCard: 返回手牌第一张', () => {
        const card = makeCard({ id: 'c_first' });
        const player = makePlayer('p1', { handCards: [card, makeCard({ id: 'c_second' })] });
        const result = skill.aiSelectCard(player, [], {}, {});
        expect(result).toBe(card);
    });

    it('aiSelectTarget: 选手牌最多的两名男性敌对角色', () => {
        const me = makePlayer('p1', { faction: 'qun' });
        const e1 = makePlayer('p2', { handCards: [makeCard(), makeCard()], faction: 'shu', gender: 'male' });
        const e2 = makePlayer('p3', { handCards: [makeCard()], faction: 'wei', gender: 'male' });
        const e3 = makePlayer('p4', { handCards: [makeCard(), makeCard(), makeCard()], faction: 'shu', gender: 'male' });
        e.players = [me, e1, e2, e3];
        const result = skill.aiSelectTarget(me, [], {}, {});
        expect(result).toHaveLength(2);
        // 排序：手牌数 3 > 2 > 1
        expect(result[0]).toBe(e3);
        expect(result[1]).toBe(e1);
    });

    it('aiSelectTarget: 男性敌对 < 2 → 返回 null', () => {
        const me = makePlayer('p1', { faction: 'qun' });
        const friend = makePlayer('p2', { faction: 'qun', gender: 'male' });
        e.players = [me, friend];
        const result = skill.aiSelectTarget(me, [], {}, {});
        expect(result).toBeNull();
    });
});

// ==================== 4. 与 SkillRegistry 集成 ====================
describe('LijianSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['lijian']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'lijian')).toBe(true);
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId=lijian 触发完整流程', async () => {
        const card = makeCard({ suit: 'spade', id: 'c1' });
        const player = makePlayer('p1', { name: '貂蝉', hp: 4, handCards: [card], faction: 'qun', gender: 'female' });
        const t1 = makePlayer('p2', { name: '吕布', hp: 4, handCards: [], faction: 'qun', gender: 'male' });
        const t2 = makePlayer('p3', { name: '张飞', hp: 4, handCards: [], faction: 'shu', gender: 'male' });
        const e = makeEngine({
            players: [player, t1, t2],
            skillMigration: { lijian: true }
        });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['lijian']);

        const ctx = {
            player,
            skillId: 'lijian',
            targets: [t1, t2],
            additionalData: { cardId: 'c1' }
        };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.discardCard).toHaveBeenCalledWith(player, card, { reason: 'lijian', silentLog: true });
        expect(e.trickSystem.executeJuedou).toHaveBeenCalledWith(t1, t2, expect.objectContaining({ key: 'juedou' }));
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId!=lijian 不触发', async () => {
        const player = makePlayer('p1');
        const e = makeEngine({ players: [player], skillMigration: { lijian: true } });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['lijian']);

        const ctx = { player, skillId: 'fanjian', targets: [], additionalData: {} };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 5. **非卡牌转换技能**（继承 BaseSkill 默认行为）==================
describe('LijianSkill - 非卡牌转换技能（继承 BaseSkill 默认行为）', () => {
    it('isConvert 应为 false', () => {
        const e = makeEngine();
        const skill = new LijianSkill(LIJIAN_META, e);
        expect(skill.isConvert).toBe(false);
    });

    it('canConvert → 永远 false', () => {
        const e = makeEngine();
        const skill = new LijianSkill(LIJIAN_META, e);
        expect(skill.canConvert(makeCard({ suit: 'spade' }), {})).toBe(false);
    });

    it('getConvertibleCards → 返回空数组', () => {
        const e = makeEngine();
        const skill = new LijianSkill(LIJIAN_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'spade' })] });
        expect(skill.getConvertibleCards(player)).toEqual([]);
    });

    it('getConvertTo → 返回 null', () => {
        const e = makeEngine();
        const skill = new LijianSkill(LIJIAN_META, e);
        expect(skill.getConvertTo()).toBe(null);
    });
});
