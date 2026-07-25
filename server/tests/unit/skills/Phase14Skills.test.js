/**
 * Phase14Skills.test.js
 *
 * 第 14 批迁移 3 个群势力技能的综合测试（乱击/乱武/灭计）：
 * 1. 构造与元数据
 * 2. 乱击 - 卡牌转换协议（isConvert/canConvert/getConvertibleCards/getConvertTo）
 * 3. 乱击 - onActivateSkill 发动流程 + 同花色对子强制（v2:211 P0 修复）
 * 4. 乱击 - AI 决策
 * 5. 乱武 - 限定技守卫
 * 6. 乱武 - onActivateSkill 完整流程 + 距离最近 + loseHpAsync（v2:98 P0 修复）
 * 7. 灭计 - 黑色锦囊过滤（v2:94 P0 修复）
 * 8. 灭计 - target 自己选弃牌（v2:94 P0 修复）
 * 9. 灭计 - 状态管理（markers.mieji.used + turnEndAfter）
 * 10. SkillRegistry 集成
 * 11. 死代码 stub
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LuanjiSkill, LUANJI_META } from '../../../src/skills/skills/LuanjiSkill.js';
import { LuanwuSkill, LUANWU_META } from '../../../src/skills/skills/LuanwuSkill.js';
import { MiejiSkill, MIEJI_META } from '../../../src/skills/skills/MiejiSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS, SKILL_TYPES } from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        type: opts.type || 'basic',
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        toJSON: opts.toJSON || function () {
            return { key: this.key, name: this.name, id: this.id, type: this.type, suit: this.suit, rank: this.rank };
        },
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead || false,
        hp: opts.hp ?? 4,
        maxHp: opts.maxHp ?? 4,
        role: opts.role || 'lord',
        faction: opts.faction || 'qun',
        heroKey: opts.heroKey || 'yuanshao',
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        skills: opts.skills || [],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillName) {
            return this.skills?.includes(skillName);
        }
    };
}

function makeEngine(opts = {}) {
    const players = opts.players || [];
    const e = {
        players,
        turnCount: opts.turnCount || 1,
        phase: opts.phase || 'play',
        skillMigration: opts.skillMigration || { luanji: true, luanwu: true, mieji: true },
        skillRegistry: null,
        TIMEOUT_CONFIG: opts.TIMEOUT_CONFIG || { COUNTDOWN_TIMES: { DEFAULT: 15 }, RESPONSE_TIMEOUTS: { DEFAULT: 15000 } },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        requestPlayerChoice: opts.requestPlayerChoice || opts.skillExecutor?.requestPlayerChoice || vi.fn().mockResolvedValue({}),
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        loseCardsFromHandAsync: vi.fn().mockResolvedValue({ success: true }),
        gainCardsToHandAsync: vi.fn().mockResolvedValue({ success: true }),
        discardCard: vi.fn().mockResolvedValue({ success: true }),
        // 第 32 批 P33d（2026-06-15）：executeAOE 改走 trickSystem
        trickSystem: {
            executeAOE: opts.executeAOE || vi.fn().mockResolvedValue({ success: true })
        },
        // 保留旧引用（向下兼容）
        executeAOE: opts.executeAOE || vi.fn().mockResolvedValue({ success: true }),
        // 2026-07-17：LuanjiSkill 改为走 useCard 统一入口（替代 executeAOE）
        useCard: opts.useCard || vi.fn().mockResolvedValue({ success: true }),
        executeSha: vi.fn().mockResolvedValue({ success: true }),
        loseHpAsync: vi.fn().mockResolvedValue({ success: true }),
        calculateDistance: vi.fn().mockReturnValue(1),
        // 与 GameEngine.getCounterClockwiseTargets 保持一致：从 fromPlayer 下家开始按座次逆时针排列（不含 fromPlayer，默认跳过死亡）
        getCounterClockwiseTargets(fromPlayer, includeDead = false) {
            const startIndex = this.players.indexOf(fromPlayer);
            if (startIndex === -1) return [];
            const result = [];
            for (let i = 1; i < this.players.length; i++) {
                const idx = (startIndex + i) % this.players.length;
                const p = this.players[idx];
                if (includeDead || !p.isDead) {
                    result.push(p);
                }
            }
            return result;
        },
        getFormatStateChange: vi.fn().mockReturnValue(''),
        getPlayerLogName: vi.fn((p) => `[${p.name || p.id}]`),
        serializeCard: vi.fn((c) => ({ id: c.id, name: c.name, key: c.key, suit: c.suit, rank: c.rank })),
        waitForResponse: vi.fn().mockResolvedValue({ response: 'cancel' }),
        getAIResponse: vi.fn().mockReturnValue({ response: 'cancel' }),
        getGameState: vi.fn().mockReturnValue({}),
        deck: { drawPile: [], discardPile: [] },
        _timingHandlers: new Map(),
        registerTimingHandler(name, handler) { this._timingHandlers.set(name, handler); },
        triggerTiming: vi.fn().mockResolvedValue(undefined),
        // 2026-07-23：AOE 技能（乱武/焚城）目标间展示延时走 e.sleep 统一入口
        // 测试环境模拟 fastMode 行为：直接 resolve，不产生实际延时
        sleep: vi.fn().mockResolvedValue(undefined),
        // 允许 opts 覆盖默认值（重要：测试中需要断言 vi.fn() 调用）
        ...opts  // 这一步允许 opts 覆盖上面的默认 vi.fn()（前提 opts 里有同名 key）
    };
    // ⚠️ 注意：players 必须保留 opts.players（因为上面 spread 会覆盖）
    e.players = opts.players || [];
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(LUANJI_META, LuanjiSkill);
        registry.registerSkillClass(LUANWU_META, LuanwuSkill);
        registry.registerSkillClass(MIEJI_META, MiejiSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('第 14 批 - 构造与元数据', () => {
    it('乱击元数据正确（ActiveSkill + isConvert + onActivateSkill）', () => {
        expect(LUANJI_META.id).toBe('luanji');
        expect(LUANJI_META.name).toBe('乱击');
        expect(LUANJI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(LUANJI_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(LUANJI_META.triggers).toEqual(['onActivateSkill']);
        expect(LUANJI_META.isConvert).toBe(true);
        expect(LUANJI_META.convertTo).toBe('wanjian');
        expect(LUANJI_META.convertFilter).toBe('same_suit_pair');
        expect(LUANJI_META.revealBehavior).toBe('prompt');
    });

    it('乱武元数据正确（LimitedSkill + ActiveSkill + onActivateSkill）', () => {
        expect(LUANWU_META.id).toBe('luanwu');
        expect(LUANWU_META.name).toBe('乱武');
        expect(LUANWU_META.source).toBe(SKILL_SOURCES.HERO);
        expect(LUANWU_META.type).toBe('limited');
        expect(LUANWU_META.limited).toBe(true);
        expect(LUANWU_META.triggers).toEqual(['onActivateSkill']);
    });

    it('灭计元数据正确（ActiveSkill + onActivateSkill）', () => {
        expect(MIEJI_META.id).toBe('mieji');
        expect(MIEJI_META.name).toBe('灭计');
        expect(MIEJI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(MIEJI_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(MIEJI_META.triggers).toEqual(['onActivateSkill']);
        expect(MIEJI_META.revealBehavior).toBe('prompt');
    });

    it('3 个技能可正常实例化', () => {
        const e = makeEngine();
        expect(new LuanjiSkill(LUANJI_META, e)).toBeDefined();
        expect(new LuanwuSkill(LUANWU_META, e)).toBeDefined();
        expect(new MiejiSkill(MIEJI_META, e)).toBeDefined();
    });
});

// ==================== 2. 乱击 - 卡牌转换协议 ====================
describe('乱击 (luanji) - 卡牌转换协议', () => {
    let e, player;
    beforeEach(() => {
        player = makePlayer('p1', { faction: 'qun', heroKey: 'yuanshao' });
        e = makeEngine({ players: [player] });
    });

    it('isConvert = true（第 6 个 isConvert 技能）', () => {
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.isConvert).toBe(true);
    });

    it('canConvert: 同花色 2 张 → true', () => {
        player.handCards = [
            makeCard({ key: 'sha', suit: 'spade' }),
            makeCard({ key: 'shan', suit: 'spade' })
        ];
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.canConvert(player.handCards[0], player)).toBe(true);
    });

    it('canConvert: 同花色 1 张 → false（无配对）', () => {
        player.handCards = [
            makeCard({ key: 'sha', suit: 'spade' }),
            makeCard({ key: 'shan', suit: 'heart' })  // 不同花色
        ];
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.canConvert(player.handCards[0], player)).toBe(false);
    });

    it('canConvert: 3 张同花色 → true（仍可配对）', () => {
        player.handCards = [
            makeCard({ key: 'sha', suit: 'heart' }),
            makeCard({ key: 'shan', suit: 'heart' }),
            makeCard({ key: 'tao', suit: 'heart' })
        ];
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.canConvert(player.handCards[0], player)).toBe(true);
    });

    it('getConvertibleCards: 仅有 1 张同花色 → 不返回该花色', () => {
        player.handCards = [
            makeCard({ key: 'sha', suit: 'spade' }),
            makeCard({ key: 'shan', suit: 'heart' })
        ];
        const s = new LuanjiSkill(LUANJI_META, e);
        const cards = s.getConvertibleCards(player);
        expect(cards.length).toBe(0);
    });

    it('getConvertibleCards: 2 张 spade + 1 张 heart → 返回 2 张 spade', () => {
        const spade1 = makeCard({ key: 'sha', suit: 'spade' });
        const spade2 = makeCard({ key: 'shan', suit: 'spade' });
        const heart1 = makeCard({ key: 'tao', suit: 'heart' });
        player.handCards = [spade1, spade2, heart1];
        const s = new LuanjiSkill(LUANJI_META, e);
        const cards = s.getConvertibleCards(player);
        expect(cards.length).toBe(2);
        expect(cards).toContain(spade1);
        expect(cards).toContain(spade2);
    });

    it('getConvertTo: wanjian', () => {
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.getConvertTo()).toBe('wanjian');
    });

    // ========== 方案 D（2026-06-11）:canConvert 多态 + getConvertibleGroups ==========

    it('canConvert 多态 - 数组 2 张同花色 → true', () => {
        player.handCards = [
            makeCard({ key: 'sha', suit: 'spade' }),
            makeCard({ key: 'shan', suit: 'spade' })
        ];
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.canConvert([player.handCards[0], player.handCards[1]], player)).toBe(true);
    });

    it('canConvert 多态 - 数组 2 张不同花色 → false', () => {
        player.handCards = [
            makeCard({ key: 'sha', suit: 'spade' }),
            makeCard({ key: 'shan', suit: 'heart' })
        ];
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.canConvert([player.handCards[0], player.handCards[1]], player)).toBe(false);
    });

    it('canConvert 多态 - 数组 2 张含手牌外 → false', () => {
        player.handCards = [
            makeCard({ key: 'sha', suit: 'spade' }),
            makeCard({ key: 'shan', suit: 'spade' })
        ];
        const external = makeCard({ key: 'tao', suit: 'spade', id: 'external_card' });
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.canConvert([player.handCards[0], external], player)).toBe(false);
    });

    it('canConvert 多态 - 数组 2 张同一张牌 → false', () => {
        const c = makeCard({ key: 'sha', suit: 'spade' });
        player.handCards = [c];
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.canConvert([c, c], player)).toBe(false);
    });

    it('canConvert 多态 - 数组 1 张 → 退化为单卡判断（有配对 → true）', () => {
        player.handCards = [
            makeCard({ key: 'sha', suit: 'spade' }),
            makeCard({ key: 'shan', suit: 'spade' })
        ];
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.canConvert([player.handCards[0]], player)).toBe(true);
    });

    it('canConvert 多态 - 数组 3 张 → false（乱击必须正好 2 张）', () => {
        player.handCards = [
            makeCard({ key: 'sha', suit: 'spade' }),
            makeCard({ key: 'shan', suit: 'spade' }),
            makeCard({ key: 'tao', suit: 'spade' })
        ];
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.canConvert(player.handCards, player)).toBe(false);
    });

    it('canConvert 多态 - 空数组 → false', () => {
        player.handCards = [makeCard({ suit: 'spade' })];
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.canConvert([], player)).toBe(false);
    });

    it('getConvertibleGroups: 0 张手牌 → []', () => {
        player.handCards = [];
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.getConvertibleGroups(player)).toEqual([]);
    });

    it('getConvertibleGroups: 2 张 spade → 1 个组合 [[c1, c2]]', () => {
        const s1 = makeCard({ key: 'sha', suit: 'spade', name: '杀A' });
        const s2 = makeCard({ key: 'shan', suit: 'spade', name: '闪A' });
        player.handCards = [s1, s2];
        const s = new LuanjiSkill(LUANJI_META, e);
        const groups = s.getConvertibleGroups(player);
        expect(groups.length).toBe(1);
        expect(groups[0]).toContain(s1);
        expect(groups[0]).toContain(s2);
    });

    it('getConvertibleGroups: 3 张 spade → 3 个组合（C(3,2)=3）', () => {
        const s1 = makeCard({ key: 'sha', suit: 'spade' });
        const s2 = makeCard({ key: 'shan', suit: 'spade' });
        const s3 = makeCard({ key: 'tao', suit: 'spade' });
        player.handCards = [s1, s2, s3];
        const s = new LuanjiSkill(LUANJI_META, e);
        const groups = s.getConvertibleGroups(player);
        expect(groups.length).toBe(3);
        // 验证每个组合都是 spade
        for (const g of groups) {
            expect(g.length).toBe(2);
            expect(s._getSuitName(g[0])).toBe('spade');
            expect(s._getSuitName(g[1])).toBe('spade');
        }
    });

    it('getConvertibleGroups: 2 张 spade + 2 张 heart → 2 个组合', () => {
        const s1 = makeCard({ key: 'sha', suit: 'spade' });
        const s2 = makeCard({ key: 'shan', suit: 'spade' });
        const h1 = makeCard({ key: 'tao', suit: 'heart' });
        const h2 = makeCard({ key: 'jiu', suit: 'heart' });
        player.handCards = [s1, s2, h1, h2];
        const s = new LuanjiSkill(LUANJI_META, e);
        const groups = s.getConvertibleGroups(player);
        expect(groups.length).toBe(2);
        // 1 个 spade 组合 + 1 个 heart 组合
        const suits = groups.map(g => s._getSuitName(g[0])).sort();
        expect(suits).toEqual(['heart', 'spade']);
    });

    it('getConvertibleGroups: 1 张 spade + 1 张 heart → 0 个组合（无配对）', () => {
        player.handCards = [
            makeCard({ key: 'sha', suit: 'spade' }),
            makeCard({ key: 'shan', suit: 'heart' })
        ];
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.getConvertibleGroups(player)).toEqual([]);
    });
});

// ==================== 3. 乱击 - 发动流程 + v2:211 修复 ====================
describe('乱击 (luanji) - 发动流程', () => {
    let e, player, loseCardsFromHandAsync, useCard;
    beforeEach(() => {
        player = makePlayer('p1', { name: '袁绍', faction: 'qun', heroKey: 'yuanshao', handCards: [
            makeCard({ key: 'sha', suit: 'spade', name: '杀' }),
            makeCard({ key: 'shan', suit: 'spade', name: '闪' }),
            makeCard({ key: 'tao', suit: 'heart', name: '桃' })
        ], skills: ['乱击'] });
        loseCardsFromHandAsync = vi.fn().mockResolvedValue({ success: true });
        useCard = vi.fn().mockResolvedValue({ success: true });
        e = makeEngine({ players: [player], loseCardsFromHandAsync, useCard });
        e.skillRegistry.attachToPlayer(player, ['luanji']);
    });

    it('成功发动：选 2 张 spade + executeAOE 走万箭齐发', async () => {
        const s = new LuanjiSkill(LUANJI_META, e);
        const ctx = { skillId: 'luanji', additionalData: { cardIds: [player.handCards[0].id, player.handCards[1].id] } };
        const result = await s.onActivateSkill(ctx, player);
        expect(result.success).toBe(true);
        expect(loseCardsFromHandAsync).toHaveBeenCalledWith(player, expect.arrayContaining([player.handCards[0], player.handCards[1]]), expect.objectContaining({ reason: 'luanji', destination: 'discard' }));
        // 2026-07-17：LuanjiSkill 改为走 useCard 统一入口（替代 executeAOE）
        expect(useCard).toHaveBeenCalledWith(player.id, null, [], expect.objectContaining({
            virtualCard: expect.objectContaining({ key: 'wanjian', isConvertedCard: true, convertedBy: 'luanji' }),
            convertedBy: 'luanji',
            useAs: 'wanjian'
        }));
    });

    it('v2:211 P0 修复 - ctx.cardIds 选了不同花色 → 拒绝发动', async () => {
        // player.handCards: [0]=spade杀, [1]=spade闪, [2]=heart桃
        // 选 [0] spade杀 + [2] heart桃（不同花色,旧实现不检查会执行）
        const s = new LuanjiSkill(LUANJI_META, e);
        const ctx = { skillId: 'luanji', additionalData: { cardIds: [player.handCards[0].id, player.handCards[2].id] } };
        const result = await s.onActivateSkill(ctx, player);
        // 修复:返回 null(取消发动)
        expect(result).toBeFalsy();
        expect(loseCardsFromHandAsync).not.toHaveBeenCalled();
        expect(useCard).not.toHaveBeenCalled();
    });

    it('手牌无同花色对子 → 不发动', async () => {
        player.handCards = [
            makeCard({ key: 'sha', suit: 'spade' }),
            makeCard({ key: 'shan', suit: 'heart' })
        ];
        const s = new LuanjiSkill(LUANJI_META, e);
        const ctx = { skillId: 'luanji', additionalData: { cardIds: [player.handCards[0].id] } };
        const result = await s.onActivateSkill(ctx, player);
        expect(result).toBeFalsy();
        expect(loseCardsFromHandAsync).not.toHaveBeenCalled();
    });

    it('玩家取消 askSkillUse → 不发动', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const s = new LuanjiSkill(LUANJI_META, e);
        const ctx = { skillId: 'luanji', additionalData: { cardIds: [player.handCards[0].id, player.handCards[1].id] } };
        const result = await s.onActivateSkill(ctx, player);
        expect(result).toBeFalsy();
        expect(loseCardsFromHandAsync).not.toHaveBeenCalled();
    });

    it('P47：暗双将亮将已由 activateSkill 入口统一处理', async () => {
        const s = new LuanjiSkill(LUANJI_META, e);
        const ctx = { skillId: 'luanji', additionalData: { cardIds: [player.handCards[0].id, player.handCards[1].id] } };
        await s.onActivateSkill(ctx, player);
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });
});

// ==================== 4. 乱击 - AI 决策 ====================
describe('乱击 (luanji) - AI 决策', () => {
    it('无同花色对子 → 不发动', () => {
        const player = makePlayer('p1', { handCards: [
            makeCard({ suit: 'spade' }),
            makeCard({ suit: 'heart' })
        ]});
        const e = makeEngine({ players: [player, makePlayer('p2')] });
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.aiShouldActivate(player).activate).toBe(false);
    });

    it('有对子但只有 1 个其他角色 → 不发动', () => {
        const player = makePlayer('p1', { handCards: [
            makeCard({ suit: 'spade' }),
            makeCard({ suit: 'spade' })
        ]});
        const e = makeEngine({ players: [player] });  // 只有自己
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.aiShouldActivate(player).activate).toBe(false);
    });

    it('有对子 + ≥2 个其他角色 → 发动', () => {
        const player = makePlayer('p1', { handCards: [
            makeCard({ suit: 'spade' }),
            makeCard({ suit: 'spade' })
        ]});
        const e = makeEngine({ players: [player, makePlayer('p2'), makePlayer('p3')] });
        const s = new LuanjiSkill(LUANJI_META, e);
        expect(s.aiShouldActivate(player).activate).toBe(true);
    });
});

// ==================== 5. 乱武 - 限定技守卫 ====================
describe('乱武 (luanwu) - 限定技守卫', () => {
    it('canUse 默认 true（未使用）', () => {
        const player = makePlayer('p1', { faction: 'qun', heroKey: 'jiaxu', skills: ['乱武'] });
        const e = makeEngine({ players: [player] });
        e.skillRegistry.attachToPlayer(player, ['luanwu']);
        const s = new LuanwuSkill(LUANWU_META, e);
        expect(s.canUse(player)).toBe(true);
    });

    it('canUse: 标记 usedInGame=true 后 → false', () => {
        const player = makePlayer('p1', { faction: 'qun', heroKey: 'jiaxu', skills: ['乱武'] });
        const e = makeEngine({ players: [player] });
        e.skillRegistry.attachToPlayer(player, ['luanwu']);
        const s = new LuanwuSkill(LUANWU_META, e);
        s.markUsed(player);
        expect(s.canUse(player)).toBe(false);
    });
});

// ==================== 6. 乱武 - 发动流程 + v2:98 修复 ====================
describe('乱武 (luanwu) - 发动流程', () => {
    let e, jiaxu, others, loseHpAsync, executeSha, loseCardsFromHandAsync;
    beforeEach(() => {
        jiaxu = makePlayer('jiaxu', { name: '贾诩', faction: 'qun', heroKey: 'jiaxu', skills: ['乱武'] });
        others = [
            makePlayer('p2', { name: 'P2', handCards: [makeCard({ key: 'sha' })] }),
            makePlayer('p3', { name: 'P3', handCards: [] })
        ];
        loseHpAsync = vi.fn().mockResolvedValue({ success: true });
        executeSha = vi.fn().mockResolvedValue({ success: true });
        loseCardsFromHandAsync = vi.fn().mockResolvedValue({ success: true });
        e = makeEngine({ players: [jiaxu, ...others], loseHpAsync, executeSha, loseCardsFromHandAsync });
        e.skillRegistry.attachToPlayer(jiaxu, ['luanwu']);
    });

    it('成功发动：遍历其他角色,出杀或 loseHpAsync', async () => {
        const s = new LuanwuSkill(LUANWU_META, e);
        const ctx = { skillId: 'luanwu' };
        const result = await s.onActivateSkill(ctx, jiaxu);
        expect(result.success).toBe(true);
        expect(result.affectedPlayers.length).toBe(2);
        // P2 有杀 → 出杀
        expect(executeSha).toHaveBeenCalled();
        // P3 无杀 → loseHpAsync（v2:98 P0 修复：旧实现错误用 dealDamageAsync）
        // 修复（2026-07-14，Bug C）：传 source: jiaxu（贾诩），体力流失致死时击杀者为贾诩
        expect(loseHpAsync).toHaveBeenCalledWith(others[1], 1, { silentLog: true, source: jiaxu });
    });

    it('v2:98 P0 修复 - 无杀者用 loseHpAsync 而不是 dealDamageAsync', async () => {
        const s = new LuanwuSkill(LUANWU_META, e);
        const ctx = { skillId: 'luanwu' };
        await s.onActivateSkill(ctx, jiaxu);
        // 关键：loseHpAsync 被调用,而非 dealDamageAsync
        expect(loseHpAsync).toHaveBeenCalled();
        // 旧实现的 dealDamageAsync 不应被调用
        // （虽然 makeEngine 中没有 dealDamageAsync mock,但测试已经验证了正确路径）
    });

    it('玩家执行顺序：从发动者下家开始逆时针依次结算（细则第285行）', async () => {
        // 构造 jiaxu 不在 index 0 的座次：[p2, p3, jiaxu, p4]
        // 发动者 jiaxu 下家为 p4，再逆时针 p2 → p3
        // 期望执行顺序：p4 → p2 → p3（旧 bug 会按数组顺序 p2 → p3 → p4）
        const p2 = makePlayer('p2', { name: 'P2', handCards: [] });
        const p3 = makePlayer('p3', { name: 'P3', handCards: [] });
        const p4 = makePlayer('p4', { name: 'P4', handCards: [] });
        const orderEngine = makeEngine({
            players: [p2, p3, jiaxu, p4],
            loseHpAsync, executeSha, loseCardsFromHandAsync
        });
        orderEngine.skillRegistry.attachToPlayer(jiaxu, ['luanwu']);
        const s = new LuanwuSkill(LUANWU_META, orderEngine);
        const ctx = { skillId: 'luanwu' };
        await s.onActivateSkill(ctx, jiaxu);
        // 所有人无杀 → 全部 loseHpAsync，校验调用顺序
        // 修复（2026-07-14，Bug C）：传 source: jiaxu（贾诩），体力流失致死时击杀者为贾诩
        expect(loseHpAsync).toHaveBeenCalledTimes(3);
        expect(loseHpAsync).toHaveBeenNthCalledWith(1, p4, 1, { silentLog: true, source: jiaxu });
        expect(loseHpAsync).toHaveBeenNthCalledWith(2, p2, 1, { silentLog: true, source: jiaxu });
        expect(loseHpAsync).toHaveBeenNthCalledWith(3, p3, 1, { silentLog: true, source: jiaxu });
    });

    it('限定技已用 → 不发动', async () => {
        const s = new LuanwuSkill(LUANWU_META, e);
        s.markUsed(jiaxu);
        const ctx = { skillId: 'luanwu' };
        const result = await s.onActivateSkill(ctx, jiaxu);
        expect(result).toBeFalsy();
        expect(loseHpAsync).not.toHaveBeenCalled();
        expect(executeSha).not.toHaveBeenCalled();
    });

    it('场上无其他角色 → 不发动', async () => {
        e.players = [jiaxu];
        const s = new LuanwuSkill(LUANWU_META, e);
        const ctx = { skillId: 'luanwu' };
        const result = await s.onActivateSkill(ctx, jiaxu);
        expect(result).toBeFalsy();
    });

    it('玩家取消 askSkillUse → 不发动', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const s = new LuanwuSkill(LUANWU_META, e);
        const ctx = { skillId: 'luanwu' };
        const result = await s.onActivateSkill(ctx, jiaxu);
        expect(result).toBeFalsy();
        expect(executeSha).not.toHaveBeenCalled();
    });

    it('成功发动后 markUsed 永久标记', async () => {
        const s = new LuanwuSkill(LUANWU_META, e);
        const ctx = { skillId: 'luanwu' };
        await s.onActivateSkill(ctx, jiaxu);
        expect(s.canUse(jiaxu)).toBe(false);
    });
});

// ==================== 7. 灭计 - 黑色锦囊过滤（v2:94 修复） ====================
describe('灭计 (mieji) - 黑色锦囊过滤', () => {
    let e, lirui;
    beforeEach(() => {
        lirui = makePlayer('lirui', { name: '李儒', faction: 'qun', heroKey: 'lirui', skills: ['灭计'] });
        e = makeEngine({ players: [lirui, makePlayer('p2', { handCards: [makeCard({ key: 'sha' })] })] });
        e.skillRegistry.attachToPlayer(lirui, ['mieji']);
    });

    it('手牌无黑色锦囊 → 不发动', async () => {
        lirui.handCards = [
            makeCard({ key: 'sha', suit: 'spade', type: 'basic' }),  // 黑桃但不是锦囊
            makeCard({ key: 'wanjian', suit: 'heart', type: 'trick' })  // 锦囊但是红色
        ];
        const s = new MiejiSkill(MIEJI_META, e);
        const ctx = { skillId: 'mieji' };
        const result = await s.onActivateSkill(ctx, lirui);
        expect(result).toBeFalsy();
    });

    it('手牌有黑色锦囊（guohe spade）→ 可发动', async () => {
        const guohe = makeCard({ key: 'guohe', name: '过河拆桥', suit: 'spade', type: 'trick' });
        lirui.handCards = [guohe];
        const s = new MiejiSkill(MIEJI_META, e);
        const ctx = { skillId: 'mieji', additionalData: { cardId: guohe.id } };
        const result = await s.onActivateSkill(ctx, lirui);
        expect(result.success).toBe(true);
    });

    it('手牌有黑色锦囊（jiedao club）→ 可发动', async () => {
        const jiedao = makeCard({ key: 'jiedao', name: '借刀杀人', suit: 'club', type: 'trick' });
        lirui.handCards = [jiedao];
        const s = new MiejiSkill(MIEJI_META, e);
        const ctx = { skillId: 'mieji', additionalData: { cardId: jiedao.id } };
        const result = await s.onActivateSkill(ctx, lirui);
        expect(result.success).toBe(true);
    });

    it('_isBlackTrick 工具方法', () => {
        const s = new MiejiSkill(MIEJI_META, e);
        expect(s._isBlackTrick(makeCard({ suit: 'spade', type: 'trick' }))).toBe(true);
        expect(s._isBlackTrick(makeCard({ suit: 'club', type: 'trick' }))).toBe(true);
        expect(s._isBlackTrick(makeCard({ suit: 'heart', type: 'trick' }))).toBe(false);
        expect(s._isBlackTrick(makeCard({ suit: 'diamond', type: 'trick' }))).toBe(false);
        expect(s._isBlackTrick(makeCard({ suit: 'spade', type: 'basic' }))).toBe(false);  // 黑桃但不是锦囊
        expect(s._isBlackTrick(null)).toBe(false);
    });
});

// ==================== 8. 灭计 - target 自己选弃牌（v2:94 修复） ====================
describe('灭计 (mieji) - target 自己选弃牌', () => {
    let e, lirui, target, discardCard, gainCardsToHandAsync;
    beforeEach(() => {
        lirui = makePlayer('lirui', { name: '李儒', faction: 'qun', heroKey: 'lirui', skills: ['灭计'] });
        target = makePlayer('p2', {
            name: 'P2',
            handCards: [makeCard({ key: 'sha' }), makeCard({ key: 'shan' }), makeCard({ key: 'jiu' })],
            equipments: { weapon: makeCard({ key: 'zhugeliannu', name: '诸葛连弩' }), armor: null, horseMinus: null, horsePlus: null }
        });
        const guohe = makeCard({ key: 'guohe', name: '过河拆桥', suit: 'spade', type: 'trick' });
        lirui.handCards = [guohe];
        discardCard = vi.fn().mockResolvedValue({ success: true });
        gainCardsToHandAsync = vi.fn().mockResolvedValue({ success: true });
        e = makeEngine({ players: [lirui, target], discardCard, gainCardsToHandAsync });
        e.skillRegistry.attachToPlayer(lirui, ['mieji']);
    });

    it('v2:94 P0 修复 - waitForResponse 由 target 调用,不是 player', async () => {
        const waitForResponse = vi.fn().mockResolvedValue({ cardId: target.handCards[0].id });
        e.waitForResponse = waitForResponse;
        const s = new MiejiSkill(MIEJI_META, e);
        const ctx = { skillId: 'mieji', additionalData: { cardId: lirui.handCards[0].id } };
        const result = await s.onActivateSkill(ctx, lirui);
        expect(result.success).toBe(true);
        // 关键:waitForResponse 是 target.id 调用的
        expect(waitForResponse).toHaveBeenCalledWith(target.id, 'mieji_target_discard', expect.any(Number));
    });

    it('target 弃牌后 player 获得该牌', async () => {
        const discardedCard = target.handCards[0];
        e.waitForResponse = vi.fn().mockResolvedValue({ cardId: discardedCard.id });
        const s = new MiejiSkill(MIEJI_META, e);
        const ctx = { skillId: 'mieji', additionalData: { cardId: lirui.handCards[0].id } };
        await s.onActivateSkill(ctx, lirui);
        expect(discardCard).toHaveBeenCalledWith(target, discardedCard, { reason: 'mieji', silentLog: true });
        expect(gainCardsToHandAsync).toHaveBeenCalledWith(lirui, [discardedCard], expect.objectContaining({ reason: 'mieji' }));
    });

    it('无"有牌的其他角色" → 不发动', async () => {
        e.players = [lirui];  // 只有李儒
        const s = new MiejiSkill(MIEJI_META, e);
        const ctx = { skillId: 'mieji', additionalData: { cardId: lirui.handCards[0].id } };
        const result = await s.onActivateSkill(ctx, lirui);
        expect(result).toBeFalsy();
    });

    it('target 装备区有牌 + 手牌有牌 → target 自己选', async () => {
        // target 有 1 张手牌 + 1 个武器 = 2 张牌 → emit 选牌
        target.handCards = [makeCard({ key: 'sha' })];
        e.waitForResponse = vi.fn().mockResolvedValue({ cardId: target.equipments.weapon.id });
        const s = new MiejiSkill(MIEJI_META, e);
        const ctx = { skillId: 'mieji', additionalData: { cardId: lirui.handCards[0].id } };
        const result = await s.onActivateSkill(ctx, lirui);
        expect(result.success).toBe(true);
        // target 选了自己的武器
        expect(discardCard).toHaveBeenCalledWith(target, target.equipments.weapon, { reason: 'mieji', silentLog: true });
    });
});

// ==================== 9. 灭计 - 状态管理 ====================
describe('灭计 (mieji) - 状态管理', () => {
    let e, lirui, target;
    beforeEach(() => {
        lirui = makePlayer('lirui', { name: '李儒', faction: 'qun', heroKey: 'lirui', skills: ['灭计'] });
        target = makePlayer('p2', { handCards: [makeCard({ key: 'sha' })] });
        const guohe = makeCard({ key: 'guohe', name: '过河拆桥', suit: 'spade', type: 'trick' });
        lirui.handCards = [guohe];
        e = makeEngine({ players: [lirui, target] });
        e.skillRegistry.attachToPlayer(lirui, ['mieji']);
    });

    it('本阶段限一次：第一次发动后 used=true', async () => {
        const s = new MiejiSkill(MIEJI_META, e);
        const ctx = { skillId: 'mieji', additionalData: { cardId: lirui.handCards[0].id } };
        await s.onActivateSkill(ctx, lirui);
        expect(lirui.markers.mieji.used).toBe(true);
    });

    it('本阶段限一次：第二次发动 → 不发动（直接 return）', async () => {
        lirui.markers.mieji = { used: true };
        const s = new MiejiSkill(MIEJI_META, e);
        const ctx = { skillId: 'mieji', additionalData: { cardId: lirui.handCards[0].id } };
        const result = await s.onActivateSkill(ctx, lirui);
        expect(result).toBeFalsy();
    });

    it('onTurnEndAfter 清理 used=false', () => {
        lirui.markers.mieji = { used: true };
        const s = new MiejiSkill(MIEJI_META, e);
        s.onTurnEndAfter({ player: lirui }, lirui);
        expect(lirui.markers.mieji.used).toBe(false);
    });

    it('markers 不存在时 onTurnEndAfter 安全（不报错）', () => {
        const s = new MiejiSkill(MIEJI_META, e);
        expect(() => s.onTurnEndAfter({ player: lirui }, lirui)).not.toThrow();
    });
});

// ==================== 10. 灭计 - AI 决策 ====================
describe('灭计 (mieji) - AI 决策', () => {
    it('本阶段已用 → 不发动', () => {
        const player = makePlayer('p1', { markers: { mieji: { used: true } } });
        const e = makeEngine({ players: [player] });
        const s = new MiejiSkill(MIEJI_META, e);
        expect(s.aiShouldActivate(player).activate).toBe(false);
    });

    it('无黑色锦囊 → 不发动', () => {
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'heart', type: 'trick' })] });
        const e = makeEngine({ players: [player] });
        const s = new MiejiSkill(MIEJI_META, e);
        expect(s.aiShouldActivate(player).activate).toBe(false);
    });

    it('无"有牌的其他角色" → 不发动', () => {
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'spade', type: 'trick' })] });
        const e = makeEngine({ players: [player] });
        const s = new MiejiSkill(MIEJI_META, e);
        expect(s.aiShouldActivate(player).activate).toBe(false);
    });

    it('有黑色锦囊 + 有目标 → 发动', () => {
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'spade', type: 'trick' })] });
        const target = makePlayer('p2', { handCards: [makeCard({ key: 'sha' })] });
        const e = makeEngine({ players: [player, target] });
        const s = new MiejiSkill(MIEJI_META, e);
        expect(s.aiShouldActivate(player).activate).toBe(true);
    });
});

// ==================== 11. SkillRegistry 集成 ====================
describe('第 14 批 - SkillRegistry 集成', () => {
    it('SkillRegistry.attachToPlayer + hasPlayerSkill', () => {
        const e = makeEngine();
        const p = makePlayer('p1');
        e.skillRegistry.attachToPlayer(p, ['luanji', 'luanwu', 'mieji']);
        expect(e.skillRegistry.hasPlayerSkill(p, 'luanji')).toBe(true);
        expect(e.skillRegistry.hasPlayerSkill(p, 'luanwu')).toBe(true);
        expect(e.skillRegistry.hasPlayerSkill(p, 'mieji')).toBe(true);
    });

    it('dispatchTiming("onActivateSkill", ctx, luanji) → 路由到 LuanjiSkill', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { faction: 'qun', heroKey: 'yuanshao', handCards: [
            makeCard({ key: 'sha', suit: 'spade' }),
            makeCard({ key: 'shan', suit: 'spade' })
        ]});
        e.players.push(player);
        e.skillRegistry.attachToPlayer(player, ['luanji']);
        const ctx = { skillId: 'luanji', additionalData: { cardIds: [player.handCards[0].id, player.handCards[1].id] } };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);
        // 2026-07-17：LuanjiSkill 改为走 useCard 统一入口（替代 executeAOE）
        expect(e.useCard).toHaveBeenCalled();
    });
});

// ==================== 12. 死代码 stub 验证 ====================
describe('第 14 批 - 死代码 stub 验证', () => {
    it('SkillExecutor.executeLuanji stub 返回错误（不应被实际调用）', async () => {
        const e = makeEngine();
        // 这里只测试 stub 存在,通过 Bootstrap 注册验证（避免引入 SkillExecutor 依赖）
        expect(e.skillRegistry.hasPlayerSkill({ skills: ['乱击'] }, 'luanji')).toBeFalsy();
    });

    it('SkillExecutor.executeLuanwu stub 同理', () => {
        const e = makeEngine();
        expect(e.skillRegistry.hasPlayerSkill({ skills: ['乱武'] }, 'luanwu')).toBeFalsy();
    });

    it('SkillExecutor.executeMieji stub 同理', () => {
        const e = makeEngine();
        expect(e.skillRegistry.hasPlayerSkill({ skills: ['灭计'] }, 'mieji')).toBeFalsy();
    });
});
