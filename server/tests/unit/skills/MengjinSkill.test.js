/**
 * MengjinSkill.test.js
 *
 * 测试 MengjinSkill（猛进）的完整功能：
 * 1. 构造与元数据
 * 2. onAfterShaDodged 时点逻辑
 *    - 触发条件（attacker 有猛进 + 杀被闪抵消）
 *    - 收集 target 的所有牌（手牌 + 装备）
 *    - 询问发动
 *    - 选牌弃置
 * 3. AI 决策
 * 4. 与 SkillRegistry 集成
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MengjinSkill, MENGJIN_META } from '../../../src/skills/skills/MengjinSkill.js';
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
        toJSON: opts.toJSON || function() { return { key: this.key, name: this.name, id: this.id }; },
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
        handCards: opts.handCards || [makeCard()],
        equipments: opts.equipments || {},
        skills: opts.skills || ['猛进'],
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
        skillMigration: opts.skillMigration || { mengjin: false },
        skillExecutor: opts.skillExecutor || {
            askSkillUse: vi.fn().mockResolvedValue(true),
            requestPlayerChoice: vi.fn().mockResolvedValue({ card: null })
        },
        discardCard: opts.discardCard || vi.fn().mockResolvedValue(undefined),
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(MENGJIN_META, MengjinSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('MengjinSkill - 构造与元数据', () => {
    it('元数据应正确（afterShaDodged 时点）', () => {
        expect(MENGJIN_META.id).toBe('mengjin');
        expect(MENGJIN_META.name).toBe('猛进');
        expect(MENGJIN_META.source).toBe(SKILL_SOURCES.HERO);
        expect(MENGJIN_META.type).toBe('active');
        expect(MENGJIN_META.triggers).toEqual(['afterShaDodged']);
        expect(MENGJIN_META.revealBehavior).toBe('prompt');
    });

    it('应继承 ActiveSkill，triggers 包含 afterShaDodged', () => {
        const e = makeEngine();
        const skill = new MengjinSkill(MENGJIN_META, e);
        expect(skill.id).toBe('mengjin');
        expect(skill.name).toBe('猛进');
        expect(skill.triggers).toEqual(['afterShaDodged']);
    });

    it('应注册到 afterShaDodged 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1', { skills: ['猛进'] }), ['mengjin']);
        expect(e.skillRegistry.getSubscribedSkillIds('afterShaDodged')).toContain('mengjin');
    });
});

// ==================== 2. onAfterShaDodged 触发条件 ====================
describe('MengjinSkill - onAfterShaDodged 触发条件', () => {
    let e, source, target;
    beforeEach(() => {
        source = makePlayer('p1', { name: '庞德' });
        target = makePlayer('p2', { name: '对手' });
        e = makeEngine({ players: [source, target] });
    });

    it('source 死亡 → 跳过', async () => {
        source.isDead = true;
        await new MengjinSkill(MENGJIN_META, e).onAfterShaDodged({ target, source }, source);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('target 死亡 → 跳过', async () => {
        target.isDead = true;
        await new MengjinSkill(MENGJIN_META, e).onAfterShaDodged({ target, source }, source);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });

    it('target 无任何牌（手牌+装备都空）→ 跳过', async () => {
        target.handCards = [];
        target.equipments = {};
        await new MengjinSkill(MENGJIN_META, e).onAfterShaDodged({ target, source }, source);
        expect(e.skillExecutor.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 3. onAfterShaDodged 发动流程 ====================
describe('MengjinSkill - onAfterShaDodged 发动流程', () => {
    let e, source, target, handCard, equipCard;
    beforeEach(() => {
        source = makePlayer('p1', { name: '庞德' });
        handCard = makeCard({ key: 'shan', name: '闪' });
        equipCard = makeCard({ key: 'bagua', name: '八卦阵' });
        target = makePlayer('p2', { name: '对手', handCards: [handCard], equipments: { armor: equipCard } });
        e = makeEngine({ players: [source, target] });
    });

    it('玩家取消发动 → 不弃牌', async () => {
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        await new MengjinSkill(MENGJIN_META, e).onAfterShaDodged({ target, source }, source);
        expect(e.discardCard).not.toHaveBeenCalled();
    });

    it('发动 → 收集 target 手牌+装备', async () => {
        e.skillExecutor.requestPlayerChoice = vi.fn().mockResolvedValue({ card: handCard });
        await new MengjinSkill(MENGJIN_META, e).onAfterShaDodged({ target, source }, source);
        const passed = e.skillExecutor.requestPlayerChoice.mock.calls[0][1];
        expect(passed.candidates).toHaveLength(2);
        expect(passed.candidates).toContain(handCard);
        expect(passed.candidates).toContain(equipCard);
    });

    it('发动 → 弃置所选牌', async () => {
        e.skillExecutor.requestPlayerChoice = vi.fn().mockResolvedValue({ card: handCard });
        await new MengjinSkill(MENGJIN_META, e).onAfterShaDodged({ target, source }, source);
        expect(e.discardCard).toHaveBeenCalledWith(target, handCard, { reason: 'mengjin' });
    });

    it('发动 → emit skill_activated', async () => {
        e.skillExecutor.requestPlayerChoice = vi.fn().mockResolvedValue({ card: equipCard });
        await new MengjinSkill(MENGJIN_META, e).onAfterShaDodged({ target, source }, source);
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({ skillId: 'mengjin' }));
    });

    it('选牌结果无效 → 不弃牌', async () => {
        e.skillExecutor.requestPlayerChoice = vi.fn().mockResolvedValue({ card: null });
        await new MengjinSkill(MENGJIN_META, e).onAfterShaDodged({ target, source }, source);
        expect(e.discardCard).not.toHaveBeenCalled();
    });
});

// ==================== 4. AI 决策 ====================
describe('MengjinSkill - AI 决策', () => {
    let e, source, target;
    beforeEach(() => {
        source = makePlayer('p1', { name: '庞德' });
        target = makePlayer('p2', { name: '对手' });
        e = makeEngine({ players: [source, target] });
    });

    it('无 target → 不发动', () => {
        const result = new MengjinSkill(MENGJIN_META, e).aiShouldActivate(source, {});
        expect(result.activate).toBe(false);
    });

    it('target 死亡 → 不发动', () => {
        target.isDead = true;
        const result = new MengjinSkill(MENGJIN_META, e).aiShouldActivate(source, { target });
        expect(result.activate).toBe(false);
    });

    it('target 无任何牌 → 不发动', () => {
        target.handCards = [];
        target.equipments = {};
        const result = new MengjinSkill(MENGJIN_META, e).aiShouldActivate(source, { target });
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_cards_to_discard');
    });

    it('target 有牌 → 倾向发动', () => {
        target.handCards = [makeCard()];
        const result = new MengjinSkill(MENGJIN_META, e).aiShouldActivate(source, { target });
        expect(result.activate).toBe(true);
    });
});

// ==================== 5. SkillRegistry 集成 ====================
describe('MengjinSkill - SkillRegistry 集成', () => {
    it('通过 dispatchTiming("afterShaDodged") 触发', async () => {
        const source = makePlayer('p1', { name: '庞德' });
        const handCard = makeCard();
        const target = makePlayer('p2', { name: '对手', handCards: [handCard] });
        const e = makeEngine({ players: [source, target] });
        e.skillMigration.mengjin = true;
        e.skillRegistry.attachToPlayer(source, ['mengjin']);
        e.skillExecutor.askSkillUse = vi.fn().mockResolvedValue(false);
        await e.skillRegistry.dispatchTiming('afterShaDodged', { target, source }, source);
        expect(e.skillExecutor.askSkillUse).toHaveBeenCalled();
    });
});
