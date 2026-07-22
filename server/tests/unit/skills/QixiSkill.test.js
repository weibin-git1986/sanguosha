/**
 * QixiSkill.test.js
 *
 * 测试 QixiSkill（奇袭）的完整功能：
 * 1. 构造与元数据
 * 2. **卡牌转换协议 3 个标准接口**（2026-06-10 新增）
 *    - isConvert getter（必须 true）
 *    - canConvert(card, player)：黑色牌（spade/club）true，红色牌 false
 *    - getConvertibleCards(player)：过滤手牌中可被转换的牌
 *    - getConvertTo()：返回 'guohe'
 * 3. onActivateSkill 时点逻辑
 *    - ctx.skillId 过滤
 *    - 询问 + 选黑色手牌 + 选目标 + 调用 e.executeGuohe
 *    - 暗双将亮将
 *    - log + emit skill_activated
 * 4. AI 决策（aiShouldActivate / aiSelectCard / aiSelectTarget）
 * 5. 与 SkillRegistry 集成
 * 6. 端到端：通过 dispatchTiming('onActivateSkill') 触发完整流程
 * 7. **卡牌转换协议在外部系统中的可见性**（如：activateSkill 流程可用 getConvertTo）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QixiSkill, QIXI_META } from '../../../src/skills/skills/QixiSkill.js';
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
        faction: opts.faction || 'wei',
        team: opts.team || opts.faction || 'wei',
        skills: opts.skills || ['奇袭'],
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
        skillMigration: opts.skillMigration || { qixi: false },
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
        // 第 32 批 P33d（2026-06-15）：executeGuohe 改走 trickSystem
        trickSystem: {
            executeGuohe: opts.executeGuohe || vi.fn().mockResolvedValue({ success: true, discarded: [] })
        },
        // 源牌消耗：mock useCardFromHand（实际从手牌移除并加入弃牌堆）
        useCardFromHand: opts.useCardFromHand || vi.fn(async (player, card) => {
            const idx = player.handCards?.findIndex(c => c.id === card.id);
            if (idx !== -1) player.handCards.splice(idx, 1);
            return card;
        }),
        // 保留旧引用（向下兼容）
        executeGuohe: opts.executeGuohe || vi.fn().mockResolvedValue({ success: true, discarded: [] }),
        waitForResponse: vi.fn().mockResolvedValue({}),
        // 修复（2026-07-21）：QixiSkill.onActivateSkill 已迁移到 useCard 统一入口
        //   useCard mock 模拟真实 useCard 关键行为：
        //     - 转化分支设置 isConvertedCard/convertedBy + emit 'skill_activated' + log
        //     - 消耗源牌（走 useCardFromHand）
        //     - 执行效果：guohe → trickSystem.executeGuohe
        //     - 触发 beforeUseCard/afterUseCard 时点 + emit card_played
        useCard: opts.useCard || vi.fn().mockImplementation(async (playerId, cardId, targetIds = [], options = {}) => {
            const player = e.players.find(p => p.id === playerId);
            if (!player) return { success: false, error: '玩家不存在' };

            const card = (player.handCards || []).find(c => c.id === cardId);
            if (!card) return { success: false, error: '卡牌不存在' };

            const useAs = options.useAs || null;
            const convertedBy = options.convertedBy || null;
            let cardKey = useAs || card.key;

            // 转化分支：设置转化标记 + emit 'skill_activated' + log（与真实 useCard 行 1708-1722 一致）
            if (useAs && useAs !== card.key) {
                cardKey = useAs;
                card.isConvertedCard = true;
                card.convertedBy = convertedBy;
                card.effectiveName = '过河拆桥';
                e.log(`${e.getPlayerLogName(player)} 发动【${convertedBy}】，将${card.name || card.key}当【过河拆桥】使用`, 'skill', {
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

            // 消耗源牌（走 useCardFromHand）
            await e.useCardFromHand(player, card);

            // emit 'card_played'
            e.emit('card_played', {
                playerId,
                cardId,
                card: card.toJSON ? card.toJSON() : card,
                targets: targetIds,
                useAs: useAs,
                convertedBy: convertedBy
            });

            // 执行卡牌效果：guohe → trickSystem.executeGuohe
            let result;
            if (cardKey === 'guohe') {
                const target = e.players.find(p => p.id === targetIds[0]);
                if (target) {
                    result = await e.trickSystem.executeGuohe(player, target, card);
                }
            }

            // 触发 afterUseCard 时点
            if (e.triggerTiming) {
                await e.triggerTiming('afterUseCard', { player, card, targets: [], useAs });
            }

            return { success: true, result };
        }),
        triggerTiming: vi.fn().mockResolvedValue(undefined)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(QIXI_META, QixiSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('QixiSkill - 构造与元数据', () => {
    it('元数据应正确（onActivateSkill + isConvert=true + convertTo=guohe）', () => {
        expect(QIXI_META.id).toBe('qixi');
        expect(QIXI_META.name).toBe('奇袭');
        expect(QIXI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(QIXI_META.type).toBe('active');
        expect(QIXI_META.triggers).toEqual(['onActivateSkill']);
        expect(QIXI_META.revealBehavior).toBe('prompt');
        expect(QIXI_META.isConvert).toBe(true);
        expect(QIXI_META.convertTo).toBe('guohe');
        expect(QIXI_META.convertFilter).toBe('black');
    });

    it('应继承 ActiveSkill，triggers 包含 onActivateSkill', () => {
        const e = makeEngine();
        const skill = new QixiSkill(QIXI_META, e);
        expect(skill.id).toBe('qixi');
        expect(skill.triggers).toEqual(['onActivateSkill']);
    });

    it('应注册到 onActivateSkill 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['奇袭'] }), ['qixi']);
        expect(e.skillRegistry.getSubscribedSkillIds('onActivateSkill')).toContain('qixi');
    });
});

// ==================== 2. **卡牌转换协议 3 个标准接口**（2026-06-10 新增）==================
describe('QixiSkill - 卡牌转换协议 3 个标准接口（isConvert / canConvert / getConvertibleCards / getConvertTo）', () => {
    let skill;
    beforeEach(() => {
        const e = makeEngine();
        skill = new QixiSkill(QIXI_META, e);
    });

    // ------ 2.1 isConvert getter ------
    it('isConvert 必须返回 true（标记为卡牌转换技能）', () => {
        expect(skill.isConvert).toBe(true);
    });

    // ------ 2.2 canConvert(card, player) ------
    it('canConvert(♠ 黑桃) → true', () => {
        const card = makeCard({ suit: 'spade' });
        expect(skill.canConvert(card, {})).toBe(true);
    });

    it('canConvert(♣ 梅花) → true', () => {
        const card = makeCard({ suit: 'club' });
        expect(skill.canConvert(card, {})).toBe(true);
    });

    it('canConvert(♥ 红桃) → false', () => {
        const card = makeCard({ suit: 'heart' });
        expect(skill.canConvert(card, {})).toBe(false);
    });

    it('canConvert(♦ 方块) → false', () => {
        const card = makeCard({ suit: 'diamond' });
        expect(skill.canConvert(card, {})).toBe(false);
    });

    it('canConvert(null/undefined) → false', () => {
        expect(skill.canConvert(null, {})).toBe(false);
        expect(skill.canConvert(undefined, {})).toBe(false);
    });

    // ------ 2.3 getConvertibleCards(player) ------
    it('getConvertibleCards → 仅返回手牌中的黑色牌', () => {
        const player = makePlayer('p1', {
            handCards: [
                makeCard({ suit: 'spade', name: '♠杀' }),
                makeCard({ suit: 'heart', name: '♥桃' }),
                makeCard({ suit: 'club', name: '♣闪' }),
                makeCard({ suit: 'diamond', name: '♦无懈' })
            ]
        });
        const convertible = skill.getConvertibleCards(player);
        expect(convertible.length).toBe(2);
        expect(convertible.every(c => c.suit === 'spade' || c.suit === 'club')).toBe(true);
    });

    it('getConvertibleCards → 没有手牌时返回空数组', () => {
        const player = makePlayer('p1', { handCards: [] });
        expect(skill.getConvertibleCards(player)).toEqual([]);
    });

    it('getConvertibleCards → 没有黑色牌时返回空数组', () => {
        const player = makePlayer('p1', {
            handCards: [
                makeCard({ suit: 'heart' }),
                makeCard({ suit: 'diamond' })
            ]
        });
        expect(skill.getConvertibleCards(player)).toEqual([]);
    });

    it('getConvertibleCards → player 为 null/undefined 时返回空数组', () => {
        expect(skill.getConvertibleCards(null)).toEqual([]);
        expect(skill.getConvertibleCards(undefined)).toEqual([]);
    });

    it('getConvertibleCards → player.handCards 为 null 时返回空数组', () => {
        const player = { handCards: null };
        expect(skill.getConvertibleCards(player)).toEqual([]);
    });

    // ------ 2.4 getConvertTo() ------
    it('getConvertTo → 返回 "guohe"', () => {
        expect(skill.getConvertTo()).toBe('guohe');
    });
});

// ==================== 2.x **BaseSkill 默认行为对照**（普通技能不能转换）==================
describe('BaseSkill - 普通技能默认 isConvert=false / canConvert=false / getConvertTo=null', () => {
    it('普通技能（非卡牌转换）的 isConvert 应为 false', async () => {
        const { KurouSkill, KUROU_META } = await import('../../../src/skills/skills/KurouSkill.js');
        const e = makeEngine();
        const skill = new KurouSkill(KUROU_META, e);
        expect(skill.isConvert).toBe(false);
        expect(skill.canConvert(makeCard(), {})).toBe(false);
        expect(skill.getConvertTo()).toBe(null);
    });
});

// ==================== 3. onActivateSkill 时点逻辑 ====================
describe('QixiSkill - onActivateSkill 时点逻辑', () => {
    let e, player, target, ctx;
    beforeEach(() => {
        const spadeCard = makeCard({ suit: 'spade', name: '♠杀', id: 'c1' });
        player = makePlayer('p1', {
            name: '甘宁',
            hp: 4,
            handCards: [spadeCard],
            faction: 'wu'
        });
        target = makePlayer('p2', { name: '曹操', hp: 4, handCards: [], faction: 'wei' });
        e = makeEngine({ players: [player, target] });
        ctx = { player, skillId: 'qixi', targets: [target], additionalData: {}, sourceCard: spadeCard };
    });

    it('ctx.skillId 不是 qixi → 不处理', async () => {
        ctx.skillId = 'rende';
        await new QixiSkill(QIXI_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家确认发动 + ctx.sourceCard 已有黑色牌 + ctx.targets 已有目标 → 询问 + 调用 executeGuohe', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new QixiSkill(QIXI_META, e).onActivateSkill(ctx, player);
        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.trickSystem.executeGuohe).toHaveBeenCalledWith(player, target, ctx.sourceCard);
    });

    it('玩家取消发动 → 不调用 executeGuohe', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new QixiSkill(QIXI_META, e).onActivateSkill(ctx, player);
        expect(e.trickSystem.executeGuohe).not.toHaveBeenCalled();
    });

    it('P47：发动时不再调用暗双将亮将（由 activateSkill 入口统一处理）', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new QixiSkill(QIXI_META, e).onActivateSkill(ctx, player);
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('不发动时不调用暗双将亮将', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new QixiSkill(QIXI_META, e).onActivateSkill(ctx, player);
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('发动时输出 log + 设置 ctx.result（带 convertTo=guohe + targetId）', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new QixiSkill(QIXI_META, e).onActivateSkill(ctx, player);
        expect(e.log).toHaveBeenCalled();
        // P45 修复：不再直接 emit skill_activated，改为设置 ctx.result
        expect(ctx.result).toEqual(expect.objectContaining({
            success: true,
            convertTo: 'guohe',
            targetId: 'p2'
        }));
    });

    it('没有黑色牌可转换 → log 后 return（兜底分支）', async () => {
        player.handCards = [makeCard({ suit: 'heart', name: '♥桃' })];
        ctx.sourceCard = null;
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        await new QixiSkill(QIXI_META, e).onActivateSkill(ctx, player);
        expect(e.trickSystem.executeGuohe).not.toHaveBeenCalled();
    });
});

// ==================== 4. AI 决策 ====================
describe('QixiSkill - AI 决策（aiShouldActivate / aiSelectCard / aiSelectTarget）', () => {
    let e, skill;
    beforeEach(() => {
        e = makeEngine();
        skill = new QixiSkill(QIXI_META, e);
    });

    it('aiShouldActivate: 有黑色牌 + 有可拆目标 → 发动（have_black_card）', () => {
        const enemy = makePlayer('p2', { handCards: [makeCard()] });
        e.players = [enemy];
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'spade' })] });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('have_black_card');
    });

    it('aiShouldActivate: 没有黑色牌 → 不发动（no_black_card）', () => {
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'heart' })] });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_black_card');
    });

    it('aiShouldActivate: 没有手牌 → 不发动', () => {
        const player = makePlayer('p1', { handCards: [] });
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
    });

    it('aiSelectCard: 选第一张可转换的牌（黑色牌）', () => {
        const heart = makeCard({ suit: 'heart', id: 'h1' });
        const spade = makeCard({ suit: 'spade', id: 's1' });
        const player = makePlayer('p1', { handCards: [heart, spade] });
        const result = skill.aiSelectCard(player, [heart, spade], {}, {});
        expect(result).toBe(spade);
    });

    it('aiSelectTarget: 选手牌最多的目标', () => {
        const a = makePlayer('a', { handCards: [makeCard(), makeCard()] });  // 2 张
        const b = makePlayer('b', { handCards: [makeCard()] });  // 1 张
        const result = skill.aiSelectTarget(makePlayer('me'), [a, b], {}, {});
        expect(result).toBe(a);
    });

    it('aiSelectTarget: 没有候选目标 → 返回 null', () => {
        const result = skill.aiSelectTarget(makePlayer('me'), [], {}, {});
        expect(result).toBeNull();
    });
});

// ==================== 5. 与 SkillRegistry 集成 ====================
describe('QixiSkill - 与 SkillRegistry 集成', () => {
    it('通过 SkillRegistry 注册 + hasPlayerSkill 验证', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.attachToPlayer(player, ['qixi']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'qixi')).toBe(true);
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId=qixi 触发完整流程', async () => {
        const spadeCard = makeCard({ suit: 'spade', id: 'c1' });
        const player = makePlayer('p1', { name: '甘宁', hp: 4, handCards: [spadeCard] });
        const target = makePlayer('p2', { name: '曹操', hp: 4, handCards: [] });
        const e = makeEngine({
            players: [player, target],
            skillMigration: { qixi: true }
        });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['qixi']);

        const ctx = { player, skillId: 'qixi', targets: [target], additionalData: {}, sourceCard: spadeCard };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.trickSystem.executeGuohe).toHaveBeenCalledWith(player, target, spadeCard);
        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
    });

    it('端到端：dispatchTiming("onActivateSkill") + skillId!=qixi 不触发', async () => {
        const player = makePlayer('p1');
        const e = makeEngine({ players: [player], skillMigration: { qixi: true } });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['qixi']);

        const ctx = { player, skillId: 'rende', targets: [], additionalData: {} };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, player);

        // qixi 不处理 rende 技能
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 6. **卡牌转换协议在外部系统中的可见性** ====================
describe('QixiSkill - 卡牌转换协议在外部系统的可见性', () => {
    it('外部可通过 skill.isConvert 判断技能是否为卡牌转换技能', () => {
        const e = makeEngine();
        const skill = new QixiSkill(QIXI_META, e);
        // 模拟外部系统查询：是否要展示"卡牌转换"UI
        if (skill.isConvert) {
            // 是卡牌转换技能，走卡牌转换 UI
            expect(skill.getConvertTo()).toBe('guohe');
        } else {
            throw new Error('奇袭应被识别为卡牌转换技能');
        }
    });

    it('外部可通过 skill.getConvertibleCards(player) 拿到可选源牌', () => {
        const e = makeEngine();
        const skill = new QixiSkill(QIXI_META, e);
        const player = makePlayer('p1', {
            handCards: [
                makeCard({ suit: 'spade' }),
                makeCard({ suit: 'heart' }),
                makeCard({ suit: 'club' }),
                makeCard({ suit: 'diamond' })
            ]
        });
        const sources = skill.getConvertibleCards(player);
        expect(sources.length).toBe(2);
    });

    it('外部可通过 skill.getConvertTo() 拿到转换目标', () => {
        const e = makeEngine();
        const skill = new QixiSkill(QIXI_META, e);
        // 模拟外部 useCard 流程：根据 convertTo 决定走哪条效果路径
        const convertTo = skill.getConvertTo();
        expect(convertTo).toBe('guohe');
    });
});
