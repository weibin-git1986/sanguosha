/**
 * LianhuanSkill.test.js
 *
 * 测试 LianhuanSkill（连环 - 庞统）的完整功能：
 * 1. 构造与元数据
 * 2. 卡牌转换协议 4 个标准接口（isConvert / canConvert / getConvertibleCards / getConvertTo）
 * 3. onActivateSkill 时点逻辑
 *    - ctx.skillId 过滤
 *    - 无梅花牌时跳过
 *    - 询问 + 选牌 + 选动作（使用/重铸）
 *    - 选 1-2 个目标（使用分支）
 *    - 暗双将亮将
 *    - log + emit skill_activated
 * 4. AI 决策（aiShouldActivate / aiSelectCard / aiSelectTarget）
 * 5. 与 SkillRegistry 集成
 * 6. 端到端：通过 dispatchTiming('onActivateSkill') 触发完整流程
 *
 * 第 8 批（2026-06-11）迁移：第 5 个 isConvert=true 技能
 * 双端不一致修复：旧实现无 ♣ 过滤，本测试覆盖 ♣ 过滤
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LianhuanSkill, LIANHUAN_META } from '../../../src/skills/skills/LianhuanSkill.js';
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
        color: opts.color || null,  // 部分卡牌有 color 字段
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
        faction: opts.faction || 'qun',
        team: opts.team || opts.faction || 'qun',
        chained: opts.chained ?? false,
        skills: opts.skills || ['连环'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) {
            return this.skills?.includes(skillId);
        }
    };
}

function makeEngine(opts = {}) {
    // 第 32 批 P33d（2026-06-15）：executeTiesuo 改走 trickSystem
    // 两个引用指向同一 vi.fn 实例（保证 mock.calls 共享）
    const _executeTiesuoMock = opts.executeTiesuo || vi.fn().mockResolvedValue({ success: true, chained: [], unchained: [] });
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { lianhuan: false },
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
        getCurrentPlayer: vi.fn(() => e.players[0]),
        getSkillLimit: vi.fn(() => null),
        recordSkillUsed: vi.fn(),
        // 第 32 批 P33d（2026-06-15）：executeTiesuo 改走 trickSystem
        // 两个引用指向同一 vi.fn 实例（_executeTiesuoMock，保证 mock.calls 共享）
        trickSystem: {
            executeTiesuo: _executeTiesuoMock
        },
        // 保留旧引用（向下兼容）
        executeTiesuo: _executeTiesuoMock,
        recastCardAsync: opts.recastCardAsync || vi.fn().mockResolvedValue({ success: true, drawnCard: makeCard() }),
        loseCardsFromHandAsync: opts.loseCardsFromHandAsync || vi.fn().mockImplementation(async (player, cards) => {
            for (const c of cards) {
                const idx = player.handCards.indexOf(c);
                if (idx >= 0) player.handCards.splice(idx, 1);
            }
            return cards;
        }),
        waitForResponse: vi.fn().mockResolvedValue({}),
        // P50：连环改用 requestPlayerChoice 统一入口
        // mock 行为：AI 玩家走 aiChoice 回调；人类玩家走 waitForResponse + parseResponse
        // 注：测试可在 makeEngine 后重赋 e.waitForResponse 来模拟不同响应
        requestPlayerChoice: vi.fn().mockImplementation(async (player, responseType, options) => {
            if (player.isAI && typeof options?.aiChoice === 'function') {
                return options.aiChoice();
            }
            const timeout = e.TIMEOUT_CONFIG?.RESPONSE_TIMEOUTS?.DEFAULT || 15000;
            const resp = await e.waitForResponse(player.id, responseType, timeout);
            if (typeof options?.parseResponse === 'function') {
                return options.parseResponse(resp);
            }
            return resp;
        }),
        // 2026-06-11 第 8 批补正：3 个基础接口 mock
        isAlly: opts.isAlly || vi.fn((p1, p2) => p1.faction === p2.faction),
        isElementDamage: opts.isElementDamage || vi.fn((c) =>
            c?.element && c.element !== 'normal' || ['huosha', 'leisha', 'icesha', 'huogong'].includes(c?.key)
        ),
        hasElementDamage: opts.hasElementDamage || vi.fn((p) =>
            p?.handCards?.some(c => ['huosha', 'leisha', 'icesha', 'huogong'].includes(c.key) || (c.element && c.element !== 'normal'))
        ),
        // 2026-07-28 修复：连环目标选择改用 getValidTrickTargets，依赖 engine.getValidTargets
        //   mock 行为：返回所有存活的其他玩家（模拟无锁定技过滤的场景）
        getValidTargets: opts.getValidTargets || vi.fn((playerId, cardKey, card) => {
            return e.players
                .filter(p => !p.isDead && p.id !== playerId)
                .map(p => ({ id: p.id, name: p.name, distance: 1 }));
        }),
        getPlayer: opts.getPlayer || vi.fn((id) => e.players.find(p => p.id === id)),
        // v4: aiBrain mock（用于 aiSelectTarget 阵营判定）
        aiBrain: opts.aiBrain || {
            isEnemy: (p1, p2) => p1.faction !== p2.faction,
            getAllies: (p) => e.players.filter(x => !x.isDead && x.faction === p.faction),
            getEnemies: (p) => e.players.filter(x => !x.isDead && x.faction !== p.faction)
        },
        // 修复（2026-07-21）：LianhuanSkill._handleUse 已迁移到 useCard 统一入口
        //   useCard mock 模拟真实 useCard 关键行为：
        //     - 转化分支设置 isConvertedCard/convertedBy + emit 'skill_activated' + log
        //     - 消耗源牌（走 loseCardsFromHandAsync，与 LianhuanSkill 测试已有 mock 一致）
        //     - 执行效果：tiesuo → trickSystem.executeTiesuo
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
                card.effectiveName = '铁索连环';
                e.log(`${e.getPlayerLogName(player)} 发动【${convertedBy}】，将${card.name || card.key}当【铁索连环】使用`, 'skill', {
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

            // 消耗源牌（走 loseCardsFromHandAsync，与 LianhuanSkill 测试已有 mock 一致）
            await e.loseCardsFromHandAsync(player, [card], { reason: 'use', destination: 'discard' });

            // emit 'card_played'
            e.emit('card_played', {
                playerId,
                cardId,
                card: card.toJSON ? card.toJSON() : card,
                targets: targetIds,
                useAs: useAs,
                convertedBy: convertedBy
            });

            // 执行卡牌效果：tiesuo → trickSystem.executeTiesuo
            // 注意：传给 executeTiesuo 的 card 需 key='tiesuo'（与真实 useCard 转化分支后 cardKey='tiesuo' 一致）
            let result;
            if (cardKey === 'tiesuo') {
                const targets = e.players.filter(p => targetIds.includes(p.id));
                const convertedCard = { ...card, key: 'tiesuo', name: '铁索连环' };
                result = await e.trickSystem.executeTiesuo(player, targets, convertedCard);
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
        registry.registerSkillClass(LIANHUAN_META, LianhuanSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('LianhuanSkill - 构造与元数据', () => {
    it('元数据应正确（onActivateSkill + isConvert=true + convertTo=tiesuo）', () => {
        expect(LIANHUAN_META.id).toBe('lianhuan');
        expect(LIANHUAN_META.name).toBe('连环');
        expect(LIANHUAN_META.source).toBe(SKILL_SOURCES.HERO);
        expect(LIANHUAN_META.type).toBe('active');
        expect(LIANHUAN_META.triggers).toEqual(['onActivateSkill']);
        expect(LIANHUAN_META.revealBehavior).toBe('prompt');
        expect(LIANHUAN_META.isConvert).toBe(true);
        expect(LIANHUAN_META.convertTo).toBe('tiesuo');
        expect(LIANHUAN_META.convertFilter).toBe('club');
    });

    it('应继承 ActiveSkill 并注册到 onActivateSkill 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['连环'] }), ['lianhuan']);
        expect(e.skillRegistry.getSubscribedSkillIds('onActivateSkill')).toContain('lianhuan');
    });
});

// ==================== 2. 卡牌转换协议 4 个接口 ====================
describe('LianhuanSkill - 卡牌转换协议', () => {
    let skill;
    beforeEach(() => {
        const e = makeEngine();
        skill = new LianhuanSkill(LIANHUAN_META, e);
    });

    it('isConvert 必须返回 true', () => {
        expect(skill.isConvert).toBe(true);
    });

    it('canConvert(♣ 梅花) → true', () => {
        expect(skill.canConvert(makeCard({ suit: 'club' }), {})).toBe(true);
    });

    it('canConvert(♠/♥/♦) → false', () => {
        expect(skill.canConvert(makeCard({ suit: 'spade' }), {})).toBe(false);
        expect(skill.canConvert(makeCard({ suit: 'heart' }), {})).toBe(false);
        expect(skill.canConvert(makeCard({ suit: 'diamond' }), {})).toBe(false);
    });

    it('canConvert 支持 suit 为对象（{name: "club"}）', () => {
        expect(skill.canConvert(makeCard({ suit: { name: 'club' } }), {})).toBe(true);
    });

    it('canConvert(null) → false', () => {
        expect(skill.canConvert(null, {})).toBe(false);
    });

    it('getConvertibleCards → 仅返回手牌中的梅花牌', () => {
        const player = makePlayer('p1', {
            handCards: [
                makeCard({ suit: 'spade', name: '♠杀' }),
                makeCard({ suit: 'heart', name: '♥桃' }),
                makeCard({ suit: 'club', name: '♣闪' }),
                makeCard({ suit: 'diamond', name: '♦无懈' })
            ]
        });
        const convertible = skill.getConvertibleCards(player);
        expect(convertible.length).toBe(1);
        expect(convertible[0].suit).toBe('club');
    });

    it('getConvertTo → 始终返回 "tiesuo"', () => {
        expect(skill.getConvertTo()).toBe('tiesuo');
    });
});

// ==================== 3. onActivateSkill 时点逻辑 ====================
describe('LianhuanSkill - onActivateSkill 时点逻辑', () => {
    it('ctx.skillId !== "lianhuan" 时不触发', async () => {
        const e = makeEngine();
        const skill = new LianhuanSkill(LIANHUAN_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'club' })] });
        await skill.onActivateSkill({ skillId: 'guose', player }, player);
        expect(e.trickSystem.executeTiesuo).not.toHaveBeenCalled();
        expect(e.recastCardAsync).not.toHaveBeenCalled();
    });

    it('无梅花牌 → log 提示并返回', async () => {
        const e = makeEngine();
        const skill = new LianhuanSkill(LIANHUAN_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'heart' })] });
        await skill.onActivateSkill({ skillId: 'lianhuan', player }, player);
        expect(e.log).toHaveBeenCalledWith(expect.stringContaining('没有梅花牌'), 'skill');
        expect(e.trickSystem.executeTiesuo).not.toHaveBeenCalled();
    });

    it('玩家拒绝发动 → 不执行铁索连环', async () => {
        const e = makeEngine();
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const skill = new LianhuanSkill(LIANHUAN_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'club' })] });
        await skill.onActivateSkill({ skillId: 'lianhuan', player, targets: [makePlayer('p2')] }, player);
        expect(e.trickSystem.executeTiesuo).not.toHaveBeenCalled();
    });

    it('使用分支 → 选 1-2 个目标 + 暗双将亮将 + log + emit', async () => {
        const e = makeEngine();
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.waitForResponse = vi.fn().mockResolvedValue({ targetIds: ['p2', 'p3'] });

        const skill = new LianhuanSkill(LIANHUAN_META, e);
        const player = makePlayer('p1', {
            handCards: [makeCard({ suit: 'club', id: 'c1' })],
            faction: 'qun', team: 'qun'
        });
        const p2 = makePlayer('p2', { chained: false });
        const p3 = makePlayer('p3', { chained: true });
        e.players = [player, p2, p3];

        const ctx = {
            skillId: 'lianhuan',
            player,
            sourceCard: player.handCards[0],
            additionalData: { actionType: 'use' }
        };
        await skill.onActivateSkill(ctx, player);

        // P47：checkAndRevealForSkill 已由 activateSkill 入口统一处理，skill 类内不再调用
        expect(e.checkAndRevealForSkill).not.toHaveBeenCalled();
        expect(e.loseCardsFromHandAsync).toHaveBeenCalled();
        expect(e.trickSystem.executeTiesuo).toHaveBeenCalledWith(player, expect.any(Array), expect.objectContaining({ key: 'tiesuo' }));
        // P45 修复：技能通过 ctx.result 返回结果，由 GameEngine.activateSkill 统一 emit skill_activated
        expect(ctx.result).toEqual(expect.objectContaining({
            success: true,
            actionType: 'use',
            targetIds: expect.arrayContaining(['p2', 'p3'])
        }));
    });

    it('重铸分支 → 调 recastCardAsync + log + emit', async () => {
        const e = makeEngine();
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.waitForResponse = vi.fn().mockResolvedValue({ action: 'recast' });

        const skill = new LianhuanSkill(LIANHUAN_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'club', id: 'c1' })] });
        e.players = [player];

        const ctx = { skillId: 'lianhuan', player };
        await skill.onActivateSkill(ctx, player);

        expect(e.recastCardAsync).toHaveBeenCalled();
        // P45 修复：技能通过 ctx.result 返回结果，由 GameEngine.activateSkill 统一 emit skill_activated
        expect(ctx.result).toEqual(expect.objectContaining({
            success: true,
            actionType: 'recast'
        }));
    });
});

// ==================== 4. AI 决策 ====================
describe('LianhuanSkill - AI 决策', () => {
    let skill, player;
    beforeEach(() => {
        const e = makeEngine();
        skill = new LianhuanSkill(LIANHUAN_META, e);
        player = makePlayer('p1', { handCards: [makeCard({ suit: 'club' })] });
    });

    it('无梅花牌 → 不发动', () => {
        const noClub = makePlayer('p2', { handCards: [makeCard({ suit: 'heart' })] });
        const result = skill.aiShouldActivate(noClub, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_club_card');
    });

    it('< 2 个未连环敌对 → recast 模式', () => {
        const e = skill.engine;
        e.players = [
            player,
            makePlayer('p2', { chained: true })  // 已连环
        ];
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
        expect(result.actionType).toBe('recast');
    });

    it('≥ 2 个未连环敌对 + 有火属性牌 → use 模式', () => {
        const e = skill.engine;
        e.players = [
            player,
            makePlayer('p2', { chained: false, faction: 'wei', team: 'wei' }),
            makePlayer('p3', { chained: false, faction: 'wei', team: 'wei' })
        ];
        player.handCards.push(makeCard({ key: 'juedou', element: 'fire' }));
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
        expect(result.actionType).toBe('use');
    });

    it('≥ 2 个未连环敌对 + 无任何可配合的伤害 → 不发动（保守）', () => {
        const e = skill.engine;
        e.players = [
            player,
            makePlayer('p2', { chained: false, faction: 'wei' }),
            makePlayer('p3', { chained: false, faction: 'wei' })
        ];
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_damage_to_chain');
    });

    it('≥ 2 个未连环敌对 + 队友有属性伤害 → use 模式（为队友火杀铺垫）', () => {
        const e = skill.engine;
        const ally = makePlayer('ally', { chained: false, faction: 'qun', team: 'qun' });
        const ally2 = makePlayer('ally2', { chained: false, faction: 'qun', team: 'qun' });
        ally.handCards = [makeCard({ key: 'huosha' })];
        e.players = [
            player,
            makePlayer('p2', { chained: false, faction: 'wei' }),
            makePlayer('p3', { chained: false, faction: 'wei' }),
            ally,
            ally2
        ];
        e.isAlly = vi.fn((p1, p2) => p1.faction === p2.faction);
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('ally_has_element_damage');
        expect(result.actionType).toBe('use');
    });

    it('≥ 2 个未连环敌对 + 手牌有非属性锦囊（南蛮/万箭）→ use 模式（连环+锦囊配合）', () => {
        const e = skill.engine;
        player.handCards.push(makeCard({ key: 'nanman' }));  // 南蛮入侵（非属性锦囊）
        e.players = [
            player,
            makePlayer('p2', { chained: false, faction: 'wei' }),
            makePlayer('p3', { chained: false, faction: 'wei' })
        ];
        const result = skill.aiShouldActivate(player, {}, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('has_trick_for_chain');
    });

    it('aiSelectTarget → 优先竖置敌人（v4：返回单个 Player）', () => {
        const e = skill.engine;
        // 场景：1 个未连环敌对 → 优先选竖置敌人（返回单个 Player）
        const e1 = makePlayer('e1', { chained: false, faction: 'wei', hp: 3 });
        e.players = [player, e1];
        const result = skill.aiSelectTarget(player, [], {}, {});
        // v4：返回单个 Player（与 BaseSkill 接口一致），优先竖置敌人
        expect(result).not.toBeNull();
        expect(result.id).toBe('e1');
    });

    it('aiSelectTarget → 无竖置敌人 + 自己横置 → 解除自己横置', () => {
        const e = skill.engine;
        // 场景：所有敌对都已连环（无竖置敌人），自己已横置 → 解除自己横置
        const e1 = makePlayer('e1', { chained: true, faction: 'wei' });
        player.chained = true;  // 自己已横置
        e.players = [player, e1];
        const result = skill.aiSelectTarget(player, [], {}, {});
        // v4：次选横置队友/自己，优先解除自己的横置
        expect(result).not.toBeNull();
        expect(result.id).toBe('p1');
    });

    it('aiSelectTarget → 无竖置敌人 + 无横置队友 → 返回 null', () => {
        const e = skill.engine;
        // 场景：所有敌对都已连环，自己未横置 → 无可选目标
        const e1 = makePlayer('e1', { chained: true, faction: 'wei' });
        player.chained = false;
        e.players = [player, e1];
        const result = skill.aiSelectTarget(player, [], {}, {});
        // v4：兜底返回 null
        expect(result).toBeNull();
    });

    it('使用分支 → validTargets 包含自己（铁索连环可以对自己使用）', async () => {
        const e = makeEngine();
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.waitForResponse = vi.fn().mockResolvedValue({ targetIds: ['p1'] });  // 选自己

        const skill = new LianhuanSkill(LIANHUAN_META, e);
        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'club', id: 'c1' })] });
        const p2 = makePlayer('p2', { chained: false });
        e.players = [player, p2];

        await skill.onActivateSkill({
            skillId: 'lianhuan',
            player,
            sourceCard: player.handCards[0],
            additionalData: { actionType: 'use' }
        }, player);

        // 目标应包含自己
        expect(e.trickSystem.executeTiesuo).toHaveBeenCalled();
        const callArgs = e.executeTiesuo.mock.calls[0];
        expect(callArgs[1]).toContain(player);  // targets 包含自己
    });

    it('aiSelectCard → 返回第一张可转换的梅花牌', () => {
        const result = skill.aiSelectCard(player, player.handCards, {}, {});
        expect(result).toBe(player.handCards[0]);
    });

    it('aiSelectTarget → 多个竖置敌人 → 选 hp 最低的（v4：返回单个 Player）', () => {
        const e = skill.engine;
        const e1 = makePlayer('e1', { chained: false, faction: 'wei', hp: 4 });
        const e2 = makePlayer('e2', { chained: false, faction: 'wei', hp: 2 });
        const e3 = makePlayer('e3', { chained: true, faction: 'wei', hp: 1 });
        e.players = [player, e1, e2, e3];
        const result = skill.aiSelectTarget(player, [], {}, {});
        // v4：优先竖置敌人，选 hp 最低的（e2 hp=2）
        expect(result).not.toBeNull();
        expect(result.id).toBe('e2');
    });
});

// ==================== 5. 端到端：dispatchTiming 集成 ====================
describe('LianhuanSkill - 端到端：dispatchTiming("onActivateSkill")', () => {
    it('skillMigration.lianhuan=true + hasPlayerSkill → 走新类', async () => {
        const e = makeEngine({ skillMigration: { lianhuan: true } });
        e.askSkillUse = vi.fn().mockResolvedValue(true);

        const player = makePlayer('p1', { handCards: [makeCard({ suit: 'club', id: 'c1' })] });
        const p2 = makePlayer('p2', { chained: false });
        e.players = [player, p2];
        e.skillRegistry.attachToPlayer(player, ['lianhuan']);

        await e.skillRegistry.dispatchTiming('onActivateSkill', {
            skillId: 'lianhuan',
            player,
            sourceCard: player.handCards[0],
            additionalData: { actionType: 'use' },
            targets: [p2]
        }, player);

        expect(e.trickSystem.executeTiesuo).toHaveBeenCalled();
    });
});
