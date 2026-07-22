/**
 * JijiuSkill.test.js
 *
 * 测试 JijiuSkill（急救 - 华佗）的完整功能：
 * 1. 构造与元数据
 * 2. 卡牌转换协议 4 个标准接口（isConvert / canConvert / getConvertibleCards / getConvertTo）
 * 3. onDyingAskCard 时点逻辑（统一设计方案 B：技能类化路径）
 *    - 守卫检查（回合外 + 红色手牌 + 濒死目标）
 *    - 暗双将亮将
 *    - AI：askSkillUse + aiSelectCard
 *    - 人类：askAndPick 二合一选牌
 *    - 弃牌 + card_conversion + skill_activated + heal +1
 * 4. AI 决策（用户决定：只在濒死目标是友方时发动）
 * 5. 端到端：dispatchTiming('onDyingAskCard') 触发完整流程
 *
 * 统一设计方案 B（2026-06-28 用户指示：采用统一技能类化路径）：
 * - 急救与酒诗走同一条 onDyingAskCard 时点路径
 * - 急救逻辑完全由 JijiuSkill 自包含处理
 * - DeathSystem 协议 C 通用 tao 弹窗不再内联急救逻辑
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { JijiuSkill, JIJIU_META } from '../../../src/skills/skills/JijiuSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES } from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        color: opts.color || null,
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
        faction: opts.faction || 'qun',
        team: opts.team || opts.faction || 'qun',
        skills: opts.skills || ['急救'],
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
        skillMigration: opts.skillMigration || { jijiu: false },
        deck: opts.deck || { draw: vi.fn() },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        TIMEOUT_CONFIG: opts.TIMEOUT_CONFIG || {
            COUNTDOWN_TIMES: { DEFAULT: 15000 },
            RESPONSE_TIMEOUTS: { DEFAULT: 15000 }
        },
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        getCurrentPlayer: opts.getCurrentPlayer || vi.fn(() => e.players[0]),
        getSkillLimit: vi.fn(() => null),
        recordSkillUsed: vi.fn(),
        isAlly: opts.isAlly || vi.fn((p1, p2) => p1.faction === p2.faction),
        loseCardsFromHandAsync: opts.loseCardsFromHandAsync || vi.fn().mockImplementation(async (player, cards) => {
            for (const c of cards) {
                const idx = player.handCards.indexOf(c);
                if (idx >= 0) player.handCards.splice(idx, 1);
            }
            return cards;
        }),
        waitForResponse: vi.fn().mockResolvedValue({}),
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
        triggerTiming: vi.fn().mockResolvedValue(undefined),
        // 修复（2026-07-21 B1）：JijiuSkill.onDyingAskCard 改为走 useCard 统一入口
        //   原实现：手动 loseCardsFromHandAsync + emit card_conversion/skill_activated + healAsync
        //   修复后：调用 e.useCard(player.id, cardId, [targetId], { useAs:'tao', convertedBy:'jijiu', ... })
        //   useCard mock 模拟真实 useCard 关键行为：
        //     - 转化分支 emit 'skill_activated'（不 emit 'card_conversion'，与真实 useCard 一致）
        //     - 消耗源牌（手牌走 loseCardsFromHandAsync）
        //     - emit 'card_played'
        //     - 执行效果：tao → healAsync（透传 options 含 isDying/skill）
        //     - 触发 beforeUseCard/afterUseCard 时点
        useCard: opts.useCard || vi.fn().mockImplementation(async (playerId, cardId, targetIds = [], options = {}) => {
            const player = e.players.find(p => p.id === playerId);
            if (!player) return { success: false, error: '玩家不存在' };

            // 找到源牌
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
            const cardKey = useAs || card.key;

            // 转化分支：emit 'skill_activated'（与真实 useCard 行 1714 一致，不 emit 'card_conversion'）
            if (useAs && useAs !== card.key) {
                card.isConvertedCard = true;
                card.convertedBy = convertedBy;
                card.effectiveName = useAs;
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

            // 消耗源牌（手牌走 useCardFromHand → loseCardsFromHandAsync）
            if (!options.virtualCard && !fromEquip) {
                await e.loseCardsFromHandAsync(player, [card], { reason: 'use', destination: 'discard' });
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

            // 执行卡牌效果：tao → executeTao → healAsync（透传 options 含 isDying/skill）
            if (cardKey === 'tao') {
                const target = e.players.find(p => p.id === targetIds[0]) || player;
                await e.healSystem.healAsync(target, player, 1, {
                    reason: 'tao',
                    cardKey: 'tao',
                    ...options
                });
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
        registry.registerSkillClass(JIJIU_META, JijiuSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('JijiuSkill - 构造与元数据', () => {
    it('元数据应正确（triggers=[onDyingAskCard] + isConvert=true + convertTo=tao）', () => {
        expect(JIJIU_META.id).toBe('jijiu');
        expect(JIJIU_META.name).toBe('急救');
        expect(JIJIU_META.source).toBe(SKILL_SOURCES.HERO);
        expect(JIJIU_META.type).toBe('active');
        expect(JIJIU_META.triggers).toEqual(['onDyingAskCard']);  // 统一设计方案 B：与酒诗共用时点
        expect(JIJIU_META.revealBehavior).toBe('prompt');
        expect(JIJIU_META.isConvert).toBe(true);
        expect(JIJIU_META.convertTo).toBe('tao');
        expect(JIJIU_META.convertFilter).toBe('red');
    });

    it('应继承 ActiveSkill 并注册到 onDyingAskCard 时点（统一设计方案 B）', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['急救'] }), ['jijiu']);
        expect(e.skillRegistry.getSubscribedSkillIds('onDyingAskCard')).toContain('jijiu');
    });
});

// ==================== 2. 卡牌转换协议 4 个接口 ====================
describe('JijiuSkill - 卡牌转换协议', () => {
    let skill;
    beforeEach(() => {
        const e = makeEngine();
        skill = new JijiuSkill(JIJIU_META, e);
    });

    it('isConvert 必须返回 true', () => {
        expect(skill.isConvert).toBe(true);
    });

    it('canConvert(♥ 红桃) → true', () => {
        expect(skill.canConvert(makeCard({ suit: 'heart' }), {})).toBe(true);
    });

    it('canConvert(♦ 方块) → true', () => {
        expect(skill.canConvert(makeCard({ suit: 'diamond' }), {})).toBe(true);
    });

    it('canConvert(♠/♣ 黑色) → false', () => {
        expect(skill.canConvert(makeCard({ suit: 'spade' }), {})).toBe(false);
        expect(skill.canConvert(makeCard({ suit: 'club' }), {})).toBe(false);
    });

    it('canConvert(color="red" 无 suit → false，isRedCard 只看实际花色)', () => {
        // P0-2 修复（2026-07-22）：isRedCard 不再检查 card.color 模板字段，只看实际 suit
        //   旧实现 card.color === 'red' 先于 suit 检查，导致过河拆桥（♠但 template.color='red'）被误判为红牌
        expect(skill.canConvert(makeCard({ color: 'red' }), {})).toBe(false);
    });

    it('canConvert(桃本身) → false（不需急救）', () => {
        expect(skill.canConvert(makeCard({ key: 'tao', suit: 'heart' }), {})).toBe(false);
    });

    it('canConvert 支持 suit 为对象', () => {
        expect(skill.canConvert(makeCard({ suit: { name: 'heart' } }), {})).toBe(true);
    });

    it('getConvertibleCards → 仅返回红色非桃手牌', () => {
        const player = makePlayer('p1', {
            handCards: [
                makeCard({ key: 'sha', suit: 'spade', name: '♠杀' }),
                makeCard({ key: 'jiu', suit: 'heart', name: '♥酒' }),
                makeCard({ key: 'sha', suit: 'heart', name: '♥杀' }),  // 红色非桃
                makeCard({ key: 'tao', suit: 'heart', name: '♥桃' })   // 桃本身
            ]
        });
        const convertible = skill.getConvertibleCards(player);
        expect(convertible.length).toBe(1);
        expect(convertible[0].suit).toBe('heart');
        expect(convertible[0].key).not.toBe('tao');
    });

    it('getConvertTo → 始终返回 "tao"', () => {
        expect(skill.getConvertTo()).toBe('tao');
    });
});

// ==================== 3. onDyingAskCard 时点逻辑（统一设计方案 B：技能类化路径）====================
describe('JijiuSkill - onDyingAskCard 时点逻辑（统一设计方案 B）', () => {
    it('濒死目标已死亡 → 不触发', async () => {
        const e = makeEngine();
        const skill = new JijiuSkill(JIJIU_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'heart' })] });
        const target = makePlayer('p2', { hp: 0, isDead: true });
        await skill.onDyingAskCard({
            player,
            currentPlayer: makePlayer('p3'),
            dyingTarget: target, isSelf: false, isNotPlayerTurn: true
        }, player);
        expect(e.loseCardsFromHandAsync).not.toHaveBeenCalled();
    });

    it('自己回合内（currentPlayer===player）→ 不触发（回合外限制）', async () => {
        const e = makeEngine();
        const skill = new JijiuSkill(JIJIU_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'heart' })] });
        const target = makePlayer('p2', { hp: 0 });
        await skill.onDyingAskCard({
            player,
            currentPlayer: player,  // 自己回合
            dyingTarget: target, isSelf: false, isNotPlayerTurn: false
        }, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('无红色手牌 → 不触发', async () => {
        const e = makeEngine();
        const skill = new JijiuSkill(JIJIU_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'spade' })] });
        const target = makePlayer('p2', { hp: 0 });
        await skill.onDyingAskCard({
            player,
            currentPlayer: makePlayer('p3'),
            dyingTarget: target, isSelf: false, isNotPlayerTurn: true
        }, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('AI 完整流程：亮将 + 询问 + 选牌 + useCard 转化 + heal +1（2026-07-21 B1 修复后走 useCard）', async () => {
        const e = makeEngine();
        e.askSkillUse = vi.fn().mockResolvedValue(true);

        const skill = new JijiuSkill(JIJIU_META, e);
        const player = makePlayer('p1', { isAI: true, handCards: [makeCard({ suit: 'heart', id: 'h1', name: '♥杀' })] });
        const target = makePlayer('p2', { hp: 0 });
        e.players = [player, target];

        await skill.onDyingAskCard({
            player,
            currentPlayer: makePlayer('p3'),
            dyingTarget: target, isSelf: false, isNotPlayerTurn: true
        }, player);

        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '急救');
        // B1 修复后走 useCard 统一入口：useCard 内部调用 loseCardsFromHandAsync 消耗源牌
        expect(e.useCard).toHaveBeenCalledWith(
            player.id, 'h1', [target.id],
            expect.objectContaining({
                useAs: 'tao',
                convertedBy: 'jijiu',
                isDying: true,
                skill: 'jijiu',
                fromEquip: false
            })
        );
        expect(e.loseCardsFromHandAsync).toHaveBeenCalledWith(
            player, [expect.objectContaining({ suit: 'heart' })],
            expect.objectContaining({ reason: 'use', destination: 'discard' })
        );
        // useCard 转化分支 emit 'skill_activated'（不 emit 'card_conversion'，与真实 useCard 一致）
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            skillId: 'jijiu',
            useAs: 'tao'
        }));
        expect(e.emit).toHaveBeenCalledWith('card_played', expect.objectContaining({
            playerId: player.id,
            useAs: 'tao',
            convertedBy: 'jijiu'
        }));
        expect(e.emit).toHaveBeenCalledWith('heal', expect.objectContaining({ playerId: 'p2', amount: 1 }));
        expect(target.hp).toBe(1);
    });

    it('AI 拒绝发动 → 不发动', async () => {
        const e = makeEngine();
        e.askSkillUse = vi.fn().mockResolvedValue(false);

        const skill = new JijiuSkill(JIJIU_META, e);
        const player = makePlayer('p1', { isAI: true, handCards: [makeCard({ suit: 'heart' })] });
        const target = makePlayer('p2', { hp: 0 });
        e.players = [player, target];

        await skill.onDyingAskCard({
            player,
            currentPlayer: makePlayer('p3'),
            dyingTarget: target, isSelf: false, isNotPlayerTurn: true
        }, player);

        expect(e.loseCardsFromHandAsync).not.toHaveBeenCalled();
        expect(target.hp).toBe(0);
    });

    it('人类玩家：askAndPick 选牌 → 完整流程（2026-07-21 B1 修复后走 useCard）', async () => {
        const e = makeEngine();
        // mock askAndPick 返回选中的红色牌
        e.askAndPick = vi.fn().mockResolvedValue({ used: true, cardId: 'h1' });

        const skill = new JijiuSkill(JIJIU_META, e);
        const player = makePlayer('p1', { isAI: false, handCards: [makeCard({ suit: 'heart', id: 'h1', name: '♥杀' })] });
        const target = makePlayer('p2', { hp: 0 });
        e.players = [player, target];

        await skill.onDyingAskCard({
            player,
            currentPlayer: makePlayer('p3'),
            dyingTarget: target, isSelf: false, isNotPlayerTurn: true
        }, player);

        expect(e.askAndPick).toHaveBeenCalledWith(player, expect.objectContaining({
            responseType: 'jijiu',
            pickFrom: 'card'
        }));
        // B1 修复后走 useCard 统一入口
        expect(e.useCard).toHaveBeenCalledWith(
            player.id, 'h1', [target.id],
            expect.objectContaining({ useAs: 'tao', convertedBy: 'jijiu' })
        );
        expect(e.loseCardsFromHandAsync).toHaveBeenCalled();
        // useCard 转化分支 emit 'skill_activated'（不 emit 'card_conversion'）
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({ skillId: 'jijiu', useAs: 'tao' }));
        expect(target.hp).toBe(1);
    });

    it('人类玩家：askAndPick 取消 → 不发动', async () => {
        const e = makeEngine();
        e.askAndPick = vi.fn().mockResolvedValue({ used: false, cardId: null });

        const skill = new JijiuSkill(JIJIU_META, e);
        const player = makePlayer('p1', { isAI: false, handCards: [makeCard({ suit: 'heart' })] });
        const target = makePlayer('p2', { hp: 0 });
        e.players = [player, target];

        await skill.onDyingAskCard({
            player,
            currentPlayer: makePlayer('p3'),
            dyingTarget: target, isSelf: false, isNotPlayerTurn: true
        }, player);

        expect(e.loseCardsFromHandAsync).not.toHaveBeenCalled();
        expect(target.hp).toBe(0);
    });
});

// ==================== 4. AI 决策（用户决定：只在濒死目标是友方时发动）====================
describe('JijiuSkill - AI 决策（项目硬约束：只在濒死目标是友方/自己时发动）', () => {
    let skill, e, player;
    beforeEach(() => {
        e = makeEngine();
        skill = new JijiuSkill(JIJIU_META, e);
        player = makePlayer('p1', { handCards: [makeCard({ suit: 'heart' })] });
        e.players = [player, makePlayer('p2'), makePlayer('p3')];
    });

    it('无红色手牌 → 不发动', () => {
        const noRed = makePlayer('p4', { handCards: [makeCard({ suit: 'spade' })] });
        const result = skill.aiShouldActivate(noRed, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_red_card');
    });

    it('自己回合内 → 不发动', () => {
        e.getCurrentPlayer = vi.fn(() => player);
        const dyingTarget = makePlayer('p2', { hp: 0, faction: 'qun', team: 'qun' });
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('in_own_turn');
    });

    it('濒死目标是自己 → 发动（自救）', () => {
        e.getCurrentPlayer = vi.fn(() => makePlayer('p3'));
        const selfDying = makePlayer(player.id, { handCards: player.handCards, hp: 0 });  // hp=0 模拟濒死
        const result = skill.aiShouldActivate(player, { dyingTarget: selfDying }, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('self_rescue');
    });

    it('濒死目标是友方（faction 相同）→ 发动', () => {
        e.getCurrentPlayer = vi.fn(() => makePlayer('p3'));
        const ally = makePlayer('p2', { hp: 0, faction: 'qun', team: 'qun' });
        e.isAlly = vi.fn(() => true);
        const result = skill.aiShouldActivate(player, { dyingTarget: ally }, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('rescue_ally');
    });

    it('濒死目标是敌对 → 不发动（保留红色手牌）', () => {
        e.getCurrentPlayer = vi.fn(() => makePlayer('p3'));
        const enemy = makePlayer('p2', { hp: 0, faction: 'wei' });
        e.isAlly = vi.fn(() => false);
        const result = skill.aiShouldActivate(player, { dyingTarget: enemy }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('preserve_red_cards_against_enemy');
    });

    it('濒死目标已恢复 → 不发动', () => {
        e.getCurrentPlayer = vi.fn(() => makePlayer('p3'));
        const dyingTarget = makePlayer('p2', { hp: 2 });  // 已恢复
        const result = skill.aiShouldActivate(player, { dyingTarget }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_dying_target');
    });
});

// ==================== 5. 端到端：dispatchTiming 集成 ====================
describe('JijiuSkill - 端到端：dispatchTiming("onDyingAskCard") 模拟濒死路由（统一设计方案 B）', () => {
    it('hasPlayerSkill → 走技能类 onDyingAskCard', async () => {
        const e = makeEngine({ skillMigration: { jijiu: true } });
        e.askSkillUse = vi.fn().mockResolvedValue(true);

        const player = makePlayer('p1', { isAI: true, handCards: [makeCard({ suit: 'heart', id: 'h1' })] });
        const ally = makePlayer('p2', { hp: 0 });
        e.players = [player, ally, makePlayer('p3')];
        e.skillRegistry.attachToPlayer(player, ['jijiu']);

        // 模拟 DeathSystem.rescueDyingAsync 路由
        await e.skillRegistry.dispatchTiming('onDyingAskCard', {
            player,
            currentPlayer: e.players[2],
            dyingTarget: ally,
            isSelf: false,
            isNotPlayerTurn: true
        }, player);

        expect(e.loseCardsFromHandAsync).toHaveBeenCalled();
        expect(ally.hp).toBe(1);
    });
});
