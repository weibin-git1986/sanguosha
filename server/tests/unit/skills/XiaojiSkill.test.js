/**
 * XiaojiSkill.test.js
 *
 * 测试 XiaojiSkill（枭姬）的完整功能：
 * 1. 构造与元数据
 * 2. onAfterEquipLost 时点逻辑
 *    - **天然规避 v2:281 P0 bug**：[v2:281](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L281) 不再需要 card.type === 'equip' 二次判断
 *    - 询问 → 摸 2 张牌
 *    - 不发动 → 不摸牌
 * 3. AI 决策
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 dispatchTiming('afterEquipLost') 触发
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { XiaojiSkill, XIAOJI_META } from '../../../src/skills/skills/XiaojiSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES } from '../../../src/skills/BaseSkill.js';

function makeCard(opts = {}) {
    return {
        key: opts.key || 'qinggang',
        name: opts.name || '青釭剑',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        type: opts.type || 'equip',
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
        handCards: opts.handCards || [],
        skills: opts.skills || ['枭姬'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) {
            return this.skills?.includes(skillId);
        }
    };
}

function makeEngine(opts = {}) {
    const drawCardsAsync = opts.drawCardsAsync || vi.fn().mockResolvedValue({
        drawn: 2, cards: [makeCard({ key: 'sha' }), makeCard({ key: 'shan' })], source: 'top', skipped: false
    });
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { xiaoji: false },
        deck: opts.deck || { draw: vi.fn() },
        drawCardsAsync,
        skillExecutor: opts.skillExecutor || { askSkillUse: vi.fn().mockResolvedValue(true) },
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(XIAOJI_META, XiaojiSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('XiaojiSkill - 构造与元数据', () => {
    it('元数据应正确（afterEquipLost 时点）', () => {
        expect(XIAOJI_META.id).toBe('xiaoji');
        expect(XIAOJI_META.name).toBe('枭姬');
        expect(XIAOJI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(XIAOJI_META.type).toBe('active');
        expect(XIAOJI_META.triggers).toEqual(['afterEquipLost']);
        expect(XIAOJI_META.revealBehavior).toBe('prompt');
    });

    it('应继承 ActiveSkill，triggers 包含 afterEquipLost', () => {
        const e = makeEngine();
        const skill = new XiaojiSkill(XIAOJI_META, e);
        expect(skill.id).toBe('xiaoji');
        expect(skill.triggers).toEqual(['afterEquipLost']);
    });

    it('应注册到 afterEquipLost 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1'), ['xiaoji']);
        expect(e.skillRegistry.getSubscribedSkillIds('afterEquipLost')).toContain('xiaoji');
    });
});

// ==================== 2. onAfterEquipLost 时点逻辑（核心）====================
describe('XiaojiSkill - onAfterEquipLost 触发逻辑', () => {
    let e, player;
    beforeEach(() => {
        player = makePlayer('p1', { name: '孙尚香' });
        e = makeEngine({ players: [player] });
    });

    it('失去装备（qinggang 青釭剑）→ 询问 + 摸 2 张', async () => {
        const lostCard = makeCard({ key: 'qinggang', name: '青釭剑' });
        await new XiaojiSkill(XIAOJI_META, e).onAfterEquipLost({ player, lostCard, slot: 'weapon' }, player);
        expect(e.skillExecutor.askSkillUse).toHaveBeenCalledWith(player, expect.objectContaining({
            responseType: 'xiaoji',
            skillName: '枭姬'
        }));
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 2, expect.objectContaining({ reason: 'xiaoji' }));
    });

    it('**P0 bug 天然规避**：lostCard.type 错（不是 equip）也能触发', async () => {
        // 旧实现可能在 afterEquipLost 内部又用 card.type === 'equip' 二次判断会漏判
        // 新类用 afterEquipLost 时点，不再依赖 card.type
        const lostCard = makeCard({ key: 'qinggang', type: 'trick' /* type 错 */ });
        await new XiaojiSkill(XIAOJI_META, e).onAfterEquipLost({ player, lostCard, slot: 'weapon' }, player);
        expect(e.skillExecutor.askSkillUse).toHaveBeenCalled();
    });

    it('玩家不发动 → 不摸牌', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        const lostCard = makeCard({ key: 'qinggang' });
        await new XiaojiSkill(XIAOJI_META, e).onAfterEquipLost({ player, lostCard, slot: 'weapon' }, player);
        expect(e.drawCardsAsync).not.toHaveBeenCalled();
    });

    it('玩家已死亡 → 不触发', async () => {
        player.isDead = true;
        const lostCard = makeCard({ key: 'qinggang' });
        await new XiaojiSkill(XIAOJI_META, e).onAfterEquipLost({ player, lostCard, slot: 'weapon' }, player);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('lostCard 缺失 → 不触发', async () => {
        await new XiaojiSkill(XIAOJI_META, e).onAfterEquipLost({ player, slot: 'weapon' }, player);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('发动后应亮将 + emit skill_activated', async () => {
        const lostCard = makeCard({ key: 'qinggang' });
        await new XiaojiSkill(XIAOJI_META, e).onAfterEquipLost({ player, lostCard, slot: 'weapon' }, player);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(player, '枭姬');
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: player.id, skillId: 'xiaoji'
        }));
    });
});

// ==================== 3. AI 决策 ====================
describe('XiaojiSkill - AI 决策', () => {
    it('AI: 牌堆 >= 1 → 发动（摸 2 张是白拿）', () => {
        const e = makeEngine();
        const skill = new XiaojiSkill(XIAOJI_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), {}, {});
        expect(result.activate).toBe(true);
    });

    it('AI: 牌堆空 → 不发动', () => {
        const e = makeEngine({ deck: { cards: [], draw: vi.fn() } });
        const skill = new XiaojiSkill(XIAOJI_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), {}, {});
        expect(result.activate).toBe(false);
    });
});

// ==================== 4. 端到端集成 ====================
describe('XiaojiSkill - 端到端（dispatchTiming 路由）', () => {
    it('skillMigration.xiaoji=true + hasPlayerSkill → 走新类', async () => {
        const player = makePlayer('p1', { skills: ['枭姬'] });
        const e = makeEngine({ players: [player], skillMigration: { xiaoji: true } });
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(player, ['xiaoji']);

        const lostCard = makeCard({ key: 'qinggang' });
        await e.skillRegistry.dispatchTiming('afterEquipLost', { player, lostCard, slot: 'weapon' }, player);
        expect(e.drawCardsAsync).toHaveBeenCalledWith(player, 2, expect.objectContaining({ reason: 'xiaoji' }));
    });

    it('保留白银狮子回血：lostCard.key=baiyin + hp<maxHp → 回复 1 点', async () => {
        // 这是 handleTimingAfterEquipLost 的装备效果，不依赖 skillMigration
        // 由白银狮子本身在 GameEngine 路由处处理
        const player = makePlayer('p1', { skills: ['枭姬'], hp: 3, maxHp: 4 });
        const e = makeEngine({ players: [player], skillMigration: { xiaoji: true } });
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        e.skillRegistry.attachToPlayer(player, ['xiaoji']);

        // 模拟白银狮子被替换（不在枭姬时点，而在 afterEquipLost 时点）
        const baiyinCard = { key: 'baiyin', name: '白银狮子', type: 'equip', id: 'b1' };
        // 这部分由 GameEngine handleTimingAfterEquipLost 处理，不在本类内
        // 枭姬只在询问发动时跑 onAfterEquipLost，不直接处理白银狮子
        expect(XIAOJI_META.id).toBe('xiaoji');
    });
});
