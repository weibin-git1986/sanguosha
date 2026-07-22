/**
 * GuoseSkill.test.js
 *
 * 测试 GuoseSkill（国色）的完整功能：
 * 1. 构造与元数据（isConvert=true, convertTo='lebusishu', convertFilter='diamond'）
 * 2. **卡牌转换协议 3 个标准接口**（第 2 个 isConvert=true 技能）
 *    - isConvert getter（必须 true）
 *    - canConvert(card, player)：方块牌（diamond）true，其他 false
 *    - getConvertibleCards(player)：手牌+装备中的方块牌
 *    - getConvertTo()：返回 'lebusishu'
 * 3. onActivateSkill 时点逻辑
 *    - ctx.skillId 过滤
 *    - 没有方块牌 → log 后 return
 *    - 询问 + 选目标 + 选源牌
 *    - 弃源牌（手牌→discardCard，装备→discardEquip）
 *    - 转换卡牌（key='lebusishu'）+ 放目标判定区
 *    - 暗双将亮将
 *    - log + emit skill_activated + emit card_placed
 * 4. AI 决策
 * 5. 与 SkillRegistry 集成
 * 6. 端到端
 * 7. **isConvert=true 的外部可见性**（与奇袭对比）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GuoseSkill, GUOSE_META } from '../../../src/skills/skills/GuoseSkill.js';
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
        removeCard: vi.fn(function(id) {
            const idx = this.handCards.findIndex(c => c.id === id);
            if (idx > -1) this.handCards.splice(idx, 1);
        }),
        faction: opts.faction || 'wu',
        team: opts.team || opts.faction || 'wu',
        skills: opts.skills || ['国色'],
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
        skillMigration: opts.skillMigration || { guose: false },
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
        discardCard: vi.fn(async (player, card, options) => {
            if (options?.from === 'equip') {
                const slot = Object.entries(player.equipments || {}).find(([_, v]) => v && v.id === card.id)?.[0];
                if (slot && player.equipments[slot]) player.equipments[slot] = null;
            } else {
                player.removeCard(card.id);
            }
        }),
        discardEquip: vi.fn(async (player, card, reason) => {
            const slot = Object.entries(player.equipments || {}).find(([_, v]) => v && v.id === card.id)?.[0];
            if (slot && player.equipments[slot]) player.equipments[slot] = null;
        }),
        triggerTiming: vi.fn().mockResolvedValue(undefined),
        // 修复（2026-07-21 B3）：GuoseSkill.onActivateSkill 改为走 useCard 统一入口
        //   原实现：手牌走 useCard，装备区走独立处理（discardEquip + 构造虚拟牌 + executeDelayTrick）
        //   修复后：两路径统一走 useCard，通过 fromEquip 标志区分消耗方式
        //   useCard mock 模拟真实 useCard 关键行为：
        //     - 转化分支 emit 'skill_activated'（与真实 useCard 行 1714 一致，不 emit 'card_conversion'）
        //     - 设置 card.isConvertedCard/convertedBy/effectiveName（不修改 card.key/card.name，与真实 useCard 一致）
        //     - 消耗源牌（手牌走 discardCard，装备走 discardEquip，reason='use'）
        //     - emit 'card_played'
        //     - 执行效果：lebusishu → 放判定区（与 DelayTrickSystem.executeDelayTrick B0 修复一致，
        //       push 时以 cardKey 为准构造判定区牌，覆盖源牌 key）
        //     - 触发 beforeUseCard/afterUseCard 时点
        useCard: opts.useCard || vi.fn().mockImplementation(async (playerId, cardId, targetIds = [], options = {}) => {
            const player = e.players.find(p => p.id === playerId);
            if (!player) return { success: false, error: '玩家不存在' };

            const fromEquip = options.fromEquip === true;
            let card;
            if (options.virtualCard) {
                card = options.virtualCard;
            } else if (fromEquip) {
                card = Object.values(player.equipments || {}).find(c => c && c.id === cardId);
            } else {
                card = (player.handCards || []).find(c => c.id === cardId);
            }
            if (!card) return { success: false, error: '卡牌不存在' };

            const useAs = options.useAs || null;
            const convertedBy = options.convertedBy || null;
            let cardKey = useAs || card.key;

            // 转化分支：emit 'skill_activated'（与真实 useCard 行 1714 一致，不 emit 'card_conversion'）
            // 设置转化标记（不修改 card.key/card.name，与真实 useCard 一致）
            if (useAs && useAs !== card.key) {
                cardKey = useAs;
                card.isConvertedCard = true;
                card.convertedBy = convertedBy;
                card.effectiveName = '乐不思蜀';
                // 转化日志（与真实 useCard 行 1708 一致）
                e.log(`${e.getPlayerLogName(player)} 发动【${convertedBy}】，将${card.name || card.key}当【乐不思蜀】使用`, 'skill', {
                    playerId,
                    skillId: convertedBy,
                    originalCardKey: card.key,
                    useAs: useAs
                });
                e.emit('skill_activated', {
                    playerId,
                    skillId: convertedBy,
                    skillName: convertedBy,
                    cardId: card.id,
                    originalCardKey: card.key,
                    useAs: useAs,
                    targets: targetIds
                });
            }

            // 触发 beforeUseCard 时点
            if (e.triggerTiming) {
                await e.triggerTiming('beforeUseCard', { player, card, targets: [], useAs, convertedBy, cardKey });
            }

            // 消耗源牌（手牌走 discardCard，装备走 discardEquip，reason='use'，与真实 useCard 行 1774-1778 一致）
            if (!options.virtualCard && !fromEquip) {
                await e.discardCard(player, card, { reason: 'use', destination: 'discard' });
            } else if (fromEquip) {
                await e.discardEquip(player, card, 'use');
            }

            // emit 'card_played'
            e.emit('card_played', {
                playerId,
                cardId,
                card: card.toJSON ? card.toJSON() : card,
                targets: targetIds,
                useAs: useAs,
                convertedBy: convertedBy
            });

            // 执行卡牌效果：lebusishu → 放判定区（与 DelayTrickSystem.executeDelayTrick B0 修复一致）
            if (cardKey === 'lebusishu') {
                const target = e.players.find(p => p.id === targetIds[0]);
                if (target) {
                    // 同步 target.judgeCards 与 e.judgeCards（兼容测试直接设置 target.judgeCards 的场景）
                    let existingList = e.judgeCards.get(target.id);
                    if (!existingList) {
                        existingList = target.judgeCards ? [...target.judgeCards] : [];
                        e.judgeCards.set(target.id, existingList);
                    }
                    // 重复检查（与 DelayTrickSystem 行 36 一致）
                    if (existingList.some(c => c.key === 'lebusishu')) {
                        return { success: false, error: '目标判定区已有相同延时锦囊，无法叠加' };
                    }
                    // push 判定区牌（以 cardKey 为准，与 B0 修复一致）
                    const isConverted = card.isConvertedCard === true || card.key !== cardKey;
                    const judgeCard = {
                        ...card,
                        key: 'lebusishu',
                        name: '乐不思蜀',
                        ownerId: target.id,
                        isConvertedCard: isConverted,
                        convertedBy: convertedBy,
                        originalKey: isConverted ? card.key : undefined
                    };
                    existingList.push(judgeCard);
                    e.judgeCards.set(target.id, existingList);
                    target.judgeCards = existingList;
                    e.emit('judge_placed', {
                        playerId,
                        targetId: target.id,
                        cardKey: 'lebusishu',
                        card: card.toJSON ? card.toJSON() : card
                    });
                }
            }

            // 触发 afterUseCard 时点
            if (e.triggerTiming) {
                await e.triggerTiming('afterUseCard', { player, card, targets: [], useAs });
            }

            return { success: true };
        })
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(GUOSE_META, GuoseSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('GuoseSkill - 构造与元数据', () => {
    it('元数据应正确（isConvert=true + convertTo=lebusishu + convertFilter=diamond）', () => {
        expect(GUOSE_META.id).toBe('guose');
        expect(GUOSE_META.name).toBe('国色');
        expect(GUOSE_META.source).toBe(SKILL_SOURCES.HERO);
        expect(GUOSE_META.type).toBe('active');
        expect(GUOSE_META.triggers).toEqual(['onActivateSkill']);
        expect(GUOSE_META.revealBehavior).toBe('prompt');
        expect(GUOSE_META.isConvert).toBe(true);
        expect(GUOSE_META.convertTo).toBe('lebusishu');
        expect(GUOSE_META.convertFilter).toBe('diamond');
    });

    it('应继承 ActiveSkill，triggers 包含 onActivateSkill', () => {
        const e = makeEngine();
        const skill = new GuoseSkill(GUOSE_META, e);
        expect(skill.id).toBe('guose');
        expect(skill.triggers).toEqual(['onActivateSkill']);
    });

    it('应注册到 onActivateSkill 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['国色'] }), ['guose']);
        expect(e.skillRegistry.getSubscribedSkillIds('onActivateSkill')).toContain('guose');
    });
});

// ==================== 2. **卡牌转换协议 3 个标准接口**（第 2 个 isConvert=true）==================
describe('GuoseSkill - 卡牌转换协议 3 个标准接口', () => {
    let skill;
    beforeEach(() => {
        const e = makeEngine();
        skill = new GuoseSkill(GUOSE_META, e);
    });

    it('isConvert 必须返回 true', () => {
        expect(skill.isConvert).toBe(true);
    });

    it('canConvert(♦ 方块) → true', () => {
        expect(skill.canConvert(makeCard({ suit: 'diamond' }), {})).toBe(true);
    });

    it('canConvert(♠ 黑桃) → false', () => {
        expect(skill.canConvert(makeCard({ suit: 'spade' }), {})).toBe(false);
    });

    it('canConvert(♣ 梅花) → false', () => {
        expect(skill.canConvert(makeCard({ suit: 'club' }), {})).toBe(false);
    });

    it('canConvert(♥ 红桃) → false', () => {
        expect(skill.canConvert(makeCard({ suit: 'heart' }), {})).toBe(false);
    });

    it('canConvert(suit 为对象 {name:"diamond"}) → true（兼容）', () => {
        expect(skill.canConvert({ suit: { name: 'diamond' } }, {})).toBe(true);
    });

    it('canConvert(null/undefined) → false', () => {
        expect(skill.canConvert(null, {})).toBe(false);
        expect(skill.canConvert(undefined, {})).toBe(false);
    });

    it('getConvertibleCards → 手牌 + 装备中的方块牌', () => {
        const handDiamond = makeCard({ suit: 'diamond', id: 'h1' });
        const equipDiamond = makeCard({ suit: 'diamond', id: 'e1' });
        const handSpade = makeCard({ suit: 'spade', id: 'h2' });
        const player = makePlayer('p1', {
            handCards: [handDiamond, handSpade],
            equipments: {
                weapon: equipDiamond,
                armor: null,
                horseMinus: null,
                horsePlus: null
            }
        });
        const convertible = skill.getConvertibleCards(player);
        expect(convertible.length).toBe(2);
        expect(convertible.every(c => c.suit === 'diamond')).toBe(true);
    });

    it('getConvertibleCards → 没有方块牌时返回空数组', () => {
        const player = makePlayer('p1', {
            handCards: [makeCard({ suit: 'spade' })],
            equipments: { weapon: makeCard({ suit: 'club' }), armor: null, horseMinus: null, horsePlus: null }
        });
        expect(skill.getConvertibleCards(player)).toEqual([]);
    });

    it('getConvertibleCards → player 为 null → 返回空数组', () => {
        expect(skill.getConvertibleCards(null)).toEqual([]);
        expect(skill.getConvertibleCards(undefined)).toEqual([]);
    });

    it('getConvertTo → 返回 "lebusishu"', () => {
        expect(skill.getConvertTo()).toBe('lebusishu');
    });
});

// ==================== 3. onActivateSkill 时点逻辑 ====================
describe('GuoseSkill - onActivateSkill 时点逻辑', () => {
    let e, player, target, ctx;
    beforeEach(() => {
        const diamondCard = makeCard({ suit: 'diamond', name: '♦桃', id: 'c1' });
        player = makePlayer('p1', { name: '大乔', hp: 4, handCards: [diamondCard], faction: 'wu' });
        target = makePlayer('p2', { name: '曹操', hp: 4, handCards: [], faction: 'wei' });
        e = makeEngine({ players: [player, target] });
        ctx = { player, skillId: 'guose', targets: [target], additionalData: { cardId: 'c1' }, sourceCard: diamondCard };
    });

    it('ctx.skillId 不是 guose → 不处理', async () => {
        ctx.skillId = 'kurou';
        await new GuoseSkill(GUOSE_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('没有方块牌 → log 后 return', async () => {
        player.handCards = [makeCard({ suit: 'spade' })];
        ctx.sourceCard = null;
        ctx.additionalData = {};
        await new GuoseSkill(GUOSE_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家确认发动 + ctx.sourceCard 已有 + ctx.targets 已有 → 询问 + 弃牌 + 放判定区', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new GuoseSkill(GUOSE_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
        // 修复（2026-07-21 B3）：useCard 不修改源牌 key/name（与真实 useCard 一致），
        //   仅设置转化标记 isConvertedCard/convertedBy/effectiveName
        //   判定区牌的 key 由 DelayTrickSystem 以 cardKey 为准构造（B0 修复）
        expect(ctx.sourceCard.isConvertedCard).toBe(true);
        expect(ctx.sourceCard.convertedBy).toBe('guose');
        // 放目标判定区（判定区牌 key='lebusishu'，由 B0 修复保证）
        expect(target.judgeCards.some(c => c.key === 'lebusishu')).toBe(true);
    });

    it('玩家取消发动 → 不弃牌不放判定区', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new GuoseSkill(GUOSE_META, e).onActivateSkill(ctx, player);
        expect(target.judgeCards.some(c => c.key === 'lebusishu')).toBe(false);
    });

    it('弃源牌（手牌）→ discardCard（手牌路径）', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new GuoseSkill(GUOSE_META, e).onActivateSkill(ctx, player);
        // 手牌从 handCards 移除
        expect(player.handCards.includes(ctx.sourceCard)).toBe(false);
    });

    it('弃源牌（装备）→ discardEquip', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        const equipDiamond = makeCard({ suit: 'diamond', name: '♦装备', id: 'e1' });
        player.handCards = [];
        player.equipments.weapon = equipDiamond;
        ctx.sourceCard = equipDiamond;
        ctx.additionalData = { cardId: 'e1' };
        await new GuoseSkill(GUOSE_META, e).onActivateSkill(ctx, player);
        // 修复（2026-07-21 B3）：useCard 内部调用 discardEquip，reason='use'（与真实 useCard 行 1777 一致）
        expect(e.discardEquip).toHaveBeenCalledWith(player, equipDiamond, 'use');
        // 装备被清空
        expect(player.equipments.weapon).toBeNull();
    });

    it('目标已有乐不思蜀 → 不重复放', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        target.judgeCards = [makeCard({ key: 'lebusishu', name: '乐不思蜀' })];
        // 修复（2026-07-21 B3）：useCard mock 通过 e.judgeCards 检查重复，
        //   需同步 e.judgeCards 与 target.judgeCards（与真实 DelayTrickSystem 行 35 一致）
        e.judgeCards.set(target.id, [...target.judgeCards]);
        await new GuoseSkill(GUOSE_META, e).onActivateSkill(ctx, player);
        // 仍只 1 个乐不思蜀
        expect(target.judgeCards.filter(c => c.key === 'lebusishu').length).toBe(1);
    });

    it('P47：发动时不再调用 checkAndRevealForSkill（已由 activateSkill 入口统一处理）', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new GuoseSkill(GUOSE_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('不发动时不调用暗双将亮将', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new GuoseSkill(GUOSE_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('发动时输出 log + 设置 ctx.result + emit judge_placed', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new GuoseSkill(GUOSE_META, e).onActivateSkill(ctx, player);
        expect(e.log).toHaveBeenCalled();
        // P45 修复：不再直接 emit skill_activated，改为设置 ctx.result
        expect(ctx.result).toEqual(expect.objectContaining({
            success: true,
            targetId: 'p2'
        }));
        // 修复（2026-07-21 B3）：useCard → DelayTrickSystem.executeDelayTrick emit 'judge_placed'
        //   原 'card_placed' 事件是旧实现直接 emit 的，B3 后改为统一走 useCard → DelayTrickSystem
        expect(e.emit).toHaveBeenCalledWith('judge_placed', expect.objectContaining({
            targetId: 'p2',
            cardKey: 'lebusishu'
        }));
    });
});

// ==================== 4. AI 决策 ====================
describe('GuoseSkill - AI 决策', () => {
    let e, skill;
    beforeEach(() => {
        e = makeEngine();
        skill = new GuoseSkill(GUOSE_META, e);
    });

    it('aiShouldActivate: 没有方块牌 → 不发动', () => {
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'spade' })] });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_diamond_card');
    });

    it('aiShouldActivate: 有方块牌但所有敌对角色都已有乐不思蜀 → 不发动', () => {
        const me = makePlayer('p1', { faction: 'wu', handCards: [makeCard({ suit: 'diamond' })] });
        const enemy = makePlayer('p2', {
            faction: 'wei',
            judgeCards: [makeCard({ key: 'lebusishu' })]
        });
        e.players = [me, enemy];
        const result = skill.aiShouldActivate(me, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_valid_target');
    });

    it('aiShouldActivate: 有方块牌 + 有效目标 → 发动', () => {
        const me = makePlayer('p1', { faction: 'wu', handCards: [makeCard({ suit: 'diamond' })] });
        const enemy = makePlayer('p2', { faction: 'wei' });
        e.players = [me, enemy];
        const result = skill.aiShouldActivate(me, {}, {});
        expect(result.activate).toBe(true);
    });

    it('aiSelectCard: 选第一张可转换的方块牌', () => {
        const c1 = makeCard({ suit: 'spade', id: 'c1' });
        const c2 = makeCard({ suit: 'diamond', id: 'c2' });
        const player = makePlayer('p1', { handCards: [c1, c2] });
        const result = skill.aiSelectCard(player, [c1, c2], {}, {});
        expect(result).toBe(c2);
    });

    it('aiSelectTarget: 选手牌最多的敌对角色', () => {
        const me = makePlayer('p1', { faction: 'wu' });
        const e1 = makePlayer('p2', { handCards: [makeCard()], faction: 'wei' });  // 1
        const e2 = makePlayer('p3', { handCards: [makeCard(), makeCard()], faction: 'wei' });  // 2
        e.players = [me, e1, e2];
        const result = skill.aiSelectTarget(me, [], {}, {});
        expect(result).toBe(e2);
    });

    it('aiSelectTarget: 没有有效目标 → 返回 null', () => {
        const me = makePlayer('p1', { faction: 'wu' });
        const enemy = makePlayer('p2', {
            faction: 'wei',
            judgeCards: [makeCard({ key: 'lebusishu' })]
        });
        e.players = [me, enemy];
        const result = skill.aiSelectTarget(me, [], {}, {});
        expect(result).toBeNull();
    });
});

// ==================== 5. 与 SkillRegistry 集成 ====================
describe('GuoseSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['guose']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'guose')).toBe(true);
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId=guose 触发完整流程', async () => {
        const diamondCard = makeCard({ suit: 'diamond', name: '♦桃', id: 'c1' });
        const player = makePlayer('p1', { name: '大乔', hp: 4, handCards: [diamondCard], faction: 'wu' });
        const target = makePlayer('p2', { name: '曹操', hp: 4, handCards: [], faction: 'wei' });
        const e = makeEngine({
            players: [player, target],
            skillMigration: { guose: true }
        });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['guose']);

        const ctx = { player, skillId: 'guose', targets: [target], additionalData: { cardId: 'c1' }, sourceCard: diamondCard };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.askSkillUse).toHaveBeenCalled();
        // 修复（2026-07-21 B3）：useCard 不修改源牌 key（与真实 useCard 一致），
        //   源牌 diamondCard.key 保持不变，仅设置 isConvertedCard/convertedBy 标记
        //   判定区牌的 key 由 DelayTrickSystem 以 cardKey 为准构造（B0 修复）
        expect(diamondCard.isConvertedCard).toBe(true);
        expect(diamondCard.convertedBy).toBe('guose');
        expect(target.judgeCards.some(c => c.key === 'lebusishu')).toBe(true);
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId!=guose 不触发', async () => {
        const player = makePlayer('p1');
        const e = makeEngine({ players: [player], skillMigration: { guose: true } });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['guose']);

        const ctx = { player, skillId: 'qixi', targets: [], additionalData: {} };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 6. **isConvert=true 的外部可见性**（与奇袭对比）==================
describe('GuoseSkill - isConvert=true 的外部可见性', () => {
    it('外部可通过 skill.isConvert 判断技能是否为卡牌转换技能', () => {
        const e = makeEngine();
        const skill = new GuoseSkill(GUOSE_META, e);
        expect(skill.isConvert).toBe(true);
    });

    it('外部可通过 skill.getConvertibleCards(player) 拿到可选源牌（手牌+装备）', () => {
        const e = makeEngine();
        const skill = new GuoseSkill(GUOSE_META, e);
        const player = makePlayer('p1', {
            handCards: [makeCard({ suit: 'diamond' }), makeCard({ suit: 'spade' })],
            equipments: { weapon: makeCard({ suit: 'diamond' }), armor: null, horseMinus: null, horsePlus: null }
        });
        const sources = skill.getConvertibleCards(player);
        expect(sources.length).toBe(2);
    });

    it('外部可通过 skill.getConvertTo() 拿到转换目标', () => {
        const e = makeEngine();
        const skill = new GuoseSkill(GUOSE_META, e);
        expect(skill.getConvertTo()).toBe('lebusishu');
    });

    it('与奇袭（isConvert=true）对比：2 个 isConvert=true 技能的统一接口', async () => {
        const { QixiSkill, QIXI_META } = await import('../../../src/skills/skills/QixiSkill.js');
        const e = makeEngine();
        const qixi = new QixiSkill(QIXI_META, e);
        const guose = new GuoseSkill(GUOSE_META, e);
        // 两者都实现 isConvert=true
        expect(qixi.isConvert).toBe(true);
        expect(guose.isConvert).toBe(true);
        // 两者都实现 canConvert
        expect(typeof qixi.canConvert).toBe('function');
        expect(typeof guose.canConvert).toBe('function');
        // 两者都实现 getConvertibleCards
        expect(typeof qixi.getConvertibleCards).toBe('function');
        expect(typeof guose.getConvertibleCards).toBe('function');
        // 两者都实现 getConvertTo
        expect(qixi.getConvertTo()).toBe('guohe');
        expect(guose.getConvertTo()).toBe('lebusishu');
    });
});
