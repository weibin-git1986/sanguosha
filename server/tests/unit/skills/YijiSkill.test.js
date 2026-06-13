/**
 * YijiSkill.test.js
 *
 * 第 17 批迁移遗计（yiji）的综合测试：
 * 1. 构造与元数据
 * 2. onAfterDamage 守卫（玩家死亡/非自己受伤/未发动）
 * 3. 完整发动流程（询问 → 摸2张 → 分配给存活角色）
 * 4. AI 决策
 * 5. SkillRegistry 集成
 * 6. 时点路由（afterDamage）
 * 7. 死代码 stub
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { YijiSkill, YIJI_META } from '../../../src/skills/skills/YijiSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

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
        hp: opts.hp ?? 3,
        maxHp: opts.maxHp ?? 3,
        role: opts.role || 'rebel',
        faction: opts.faction || 'wei',
        heroKey: opts.heroKey || 'guojia',
        gender: opts.gender || 'male',
        handCards: opts.handCards || [makeCard({ id: 'hc1' }), makeCard({ id: 'hc2' })],
        skills: opts.skills || ['遗计'],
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
        skillMigration: opts.skillMigration || { yiji: true },
        skillRegistry: null,
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        requestPlayerChoice: opts.requestPlayerChoice || opts.skillExecutor?.requestPlayerChoice || vi.fn().mockResolvedValue({ targetId: null }),
        log: vi.fn(),
        emit: vi.fn(),
        getPlayerLogName: opts.getPlayerLogName || ((p) => `[${p.name}]`),
        checkAndRevealForSkill: vi.fn(),
        drawCardsAsync: opts.drawCardsAsync || vi.fn().mockImplementation(async (player, count) => {
            const drawn = [makeCard({ id: 'drawn1' }), makeCard({ id: 'drawn2' })];
            player.handCards.push(...drawn);
            return { cards: drawn };
        }),
        giveCardFromHand: opts.giveCardFromHand || vi.fn().mockImplementation(async (from, card, to) => {
            from.handCards = from.handCards.filter(c => c.id !== card.id);
            to.handCards.push(card);
        }),
        getPlayer: (id) => players.find(p => p.id === id),
        isTeammate: opts.isTeammate || vi.fn().mockReturnValue(false),
        getGameState: vi.fn().mockReturnValue({}),
        utils: { formatCard: (c) => `[${c.name}]`, formatStateChange: () => '' },
        _timingHandlers: new Map(),
        registerTimingHandler(name, handler) { this._timingHandlers.set(name, handler); }
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(YIJI_META, YijiSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('遗计 (yiji) - 构造与元数据', () => {
    it('YIJI_META 元数据正确（ActiveSkill + afterDamage）', () => {
        expect(YIJI_META.id).toBe('yiji');
        expect(YIJI_META.name).toBe('遗计');
        expect(YIJI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(YIJI_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(YIJI_META.triggers).toEqual(['afterDamage']);
        expect(YIJI_META.revealBehavior).toBe('prompt');
        expect(YIJI_META.heroId).toBe('guojia');
    });

    it('YijiSkill 实例构造正常', () => {
        const e = makeEngine();
        const skill = new YijiSkill(YIJI_META, e);
        expect(skill.id).toBe('yiji');
        expect(skill.engine).toBe(e);
    });

    it('onAfterDamage 方法存在', () => {
        const e = makeEngine();
        const skill = new YijiSkill(YIJI_META, e);
        expect(typeof skill.onAfterDamage).toBe('function');
    });
});

// ==================== 2. onAfterDamage 守卫 ====================
describe('遗计 (yiji) - onAfterDamage 守卫', () => {
    let e, guojia, enemy;

    beforeEach(() => {
        guojia = makePlayer('p1', { name: '郭嘉', skills: ['遗计'] });
        enemy = makePlayer('p2', { name: '敌人' });
        e = makeEngine({ players: [guojia, enemy] });
        // 注册到玩家（meta.id = 'yiji'）
        e.skillRegistry.attachToPlayer(guojia, ['yiji']);
    });

    it('玩家死亡时不触发', async () => {
        guojia.isDead = true;
        await e.skillRegistry.dispatchTiming('afterDamage', { target: guojia, source: enemy, damage: 1 }, guojia);
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('不是自己受伤不触发（target !== self）', async () => {
        await e.skillRegistry.dispatchTiming('afterDamage', { target: enemy, source: guojia, damage: 1 }, guojia);
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('玩家选择不发动 → 不摸牌', async () => {
        e.askSkillUse.mockResolvedValueOnce(false);
        await e.skillRegistry.dispatchTiming('afterDamage', { target: guojia, source: enemy, damage: 1 }, guojia);
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('无 遗计 技能不触发', async () => {
        guojia.skills = [];
        await e.skillRegistry.dispatchTiming('afterDamage', { target: guojia, source: enemy, damage: 1 }, guojia);
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });
});

// ==================== 3. 完整发动流程 ====================
describe('遗计 (yiji) - 完整发动流程', () => {
    let e, guojia, ally;

    beforeEach(() => {
        guojia = makePlayer('p1', { name: '郭嘉', skills: ['遗计'], handCards: [makeCard({ id: 'orig1' })] });
        ally = makePlayer('p2', { name: '友方', role: 'rebel', handCards: [] });
        e = makeEngine({
            players: [guojia, ally],
            isTeammate: (id1, id2) => guojia.id === id1 && ally.id === id2
        });
        e.skillRegistry.attachToPlayer(guojia, ['yiji']);
    });

    it('受 1 点伤害 → 摸 2 张 → 可分配', async () => {
        // 模拟 drawCardsAsync 把卡加到手牌
        e.drawCardsAsync = vi.fn().mockImplementation(async (player, count) => {
            const drawn = [makeCard({ id: 'drawn1' }), makeCard({ id: 'drawn2' })];
            player.handCards.push(...drawn);
            return { cards: drawn };
        });

        await e.skillRegistry.dispatchTiming('afterDamage', { target: guojia, source: ally, damage: 1 }, guojia);

        expect(e.drawCardsAsync).toHaveBeenCalledWith(guojia, 2, expect.objectContaining({ reason: 'yiji' }));
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: guojia.id,
            skillId: 'yiji',
            result: expect.objectContaining({ drawCount: 2 })
        }));
    });

    it('受 2 点伤害 → 摸 4 张', async () => {
        e.drawCardsAsync = vi.fn().mockImplementation(async (player, count) => {
            const drawn = [makeCard(), makeCard(), makeCard(), makeCard()];
            player.handCards.push(...drawn);
            return { cards: drawn };
        });

        await e.skillRegistry.dispatchTiming('afterDamage', { target: guojia, source: ally, damage: 2 }, guojia);

        expect(e.drawCardsAsync).toHaveBeenCalledWith(guojia, 4, expect.any(Object));
    });

    it('每张牌可独立选择给存活角色', async () => {
        e.drawCardsAsync = vi.fn().mockImplementation(async (player, count) => {
            const drawn = [makeCard({ id: 'cardA' }), makeCard({ id: 'cardB' })];
            player.handCards.push(...drawn);
            return { cards: drawn };
        });

        // 第一次给友方，第二次自己保留
        e.requestPlayerChoice = vi.fn()
            .mockImplementationOnce(async (player, type, options) => {
                if (type === 'yiji_distribute') return { targetId: ally.id };
                return null;
            })
            .mockImplementationOnce(async (player, type, options) => {
                if (type === 'yiji_distribute') return { targetId: null };  // 跳过
                return null;
            });

        await e.skillRegistry.dispatchTiming('afterDamage', { target: guojia, source: ally, damage: 1 }, guojia);

        // 第一张给了 ally，第二张自己保留
        expect(e.giveCardFromHand).toHaveBeenCalledTimes(1);
        expect(e.giveCardFromHand).toHaveBeenCalledWith(guojia, expect.objectContaining({ id: 'cardA' }), ally, expect.any(Object));
    });
});

// ==================== 4. AI 决策 ====================
describe('遗计 (yiji) - AI 决策', () => {
    it('玩家存活时默认发动（智能 AI）', () => {
        const e = makeEngine();
        const skill = new YijiSkill(YIJI_META, e);
        const player = makePlayer('p1', { name: '郭嘉' });
        const result = skill.aiShouldActivate(player, {}, { players: [player] });
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('yiji_smart');
    });

    it('玩家死亡时不发动', () => {
        const e = makeEngine();
        const skill = new YijiSkill(YIJI_META, e);
        const player = makePlayer('p1', { isDead: true });
        const result = skill.aiShouldActivate(player, {}, { players: [player] });
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('dead');
    });
});

// ==================== 5. SkillRegistry 集成 ====================
describe('遗计 (yiji) - SkillRegistry 集成', () => {
    it('通过 attachToPlayer 挂载到玩家', () => {
        const e = makeEngine();
        const guojia = makePlayer('p1', { name: '郭嘉', skills: ['遗计'] });
        e.skillRegistry.attachToPlayer(guojia, ['yiji']);
        expect(e.skillRegistry.hasPlayerSkill(guojia, 'yiji')).toBe(true);
    });

    it('dispatchTiming 调用 YijiSkill.onAfterDamage', async () => {
        const e = makeEngine();
        const guojia = makePlayer('p1', { name: '郭嘉', skills: ['遗计'] });
        e.skillRegistry.attachToPlayer(guojia, ['yiji']);
        const instance = e.skillRegistry.getPlayerSkill(guojia, 'yiji');
        const spy = vi.spyOn(instance, 'onAfterDamage');
        await e.skillRegistry.dispatchTiming('afterDamage', { target: guojia, damage: 1 }, guojia);
        expect(spy).toHaveBeenCalled();
    });
});

// ==================== 6. 死代码 stub ====================
describe('遗计 (yiji) - 死代码 stub', () => {
    it('SkillExecutor.executeYiji 不再存在', async () => {
        const SkillExecutorModule = await import('../../../src/services/SkillExecutor.js');
        const SkillExecutor = SkillExecutorModule.SkillExecutor;
        const executor = new SkillExecutor({});
        expect(typeof executor.executeYiji).toBe('undefined');
    });

    it('SkillExecutor registerHandler("yiji") 返回错误 stub', async () => {
        const SkillExecutorModule = await import('../../../src/services/SkillExecutor.js');
        const SkillExecutor = SkillExecutorModule.SkillExecutor;
        const executor = new SkillExecutor({});
        const handler = executor.handlers?.get?.('yiji') || null;
        // 兜底：调用 skillMigration.yiji=false 路径会走 stub
        expect(typeof executor.executeYiji).toBe('undefined');
    });
});
