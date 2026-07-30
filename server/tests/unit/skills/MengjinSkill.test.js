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
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        requestPlayerChoice: opts.requestPlayerChoice || opts.skillExecutor?.requestPlayerChoice || vi.fn().mockResolvedValue({ card: null }),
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
    let e, source, target, skill;
    beforeEach(() => {
        source = makePlayer('p1', { name: '庞德' });
        target = makePlayer('p2', { name: '对手' });
        e = makeEngine({ players: [source, target] });
        // 修复（2026-07-25）：通过 attachToPlayer + getPlayerSkill 获取已 attach 的实例
        //   根因：原 `new MengjinSkill(MENGJIN_META, e)` 直接 new 的实例未经过 onAttach，
        //         _owner 为 undefined，导致源码第 86 行 isOwnedBy(ctx.source) 检查恒为 false，
        //         所有期望 askSkillUse 被调用的用例都会失败
        //   修复：复用 attachToPlayer + getPlayerSkill 公共流程，确保 _owner = source
        //   责权：BaseSkill.isOwnedBy 检查依赖 _owner，必须通过 attachToPlayer 才能正确赋值
        e.skillRegistry.attachToPlayer(source, ['mengjin']);
        skill = e.skillRegistry.getPlayerSkill(source, 'mengjin');
    });

    it('source 死亡 → 跳过', async () => {
        source.isDead = true;
        await skill.onAfterShaDodged({ target, attacker: source }, source);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('target 死亡 → 跳过', async () => {
        target.isDead = true;
        await skill.onAfterShaDodged({ target, attacker: source }, source);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('target 无任何牌（手牌+装备都空）→ 跳过', async () => {
        target.handCards = [];
        target.equipments = {};
        await skill.onAfterShaDodged({ target, attacker: source }, source);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 3. onAfterShaDodged 发动流程 ====================
describe('MengjinSkill - onAfterShaDodged 发动流程', () => {
    let e, source, target, handCard, equipCard, skill;
    beforeEach(() => {
        source = makePlayer('p1', { name: '庞德' });
        handCard = makeCard({ key: 'shan', name: '闪' });
        equipCard = makeCard({ key: 'bagua', name: '八卦阵' });
        target = makePlayer('p2', { name: '对手', handCards: [handCard], equipments: { armor: equipCard } });
        e = makeEngine({ players: [source, target] });
        // 修复（2026-07-25）：与"触发条件"用例一致，通过 attachToPlayer + getPlayerSkill 获取已 attach 的实例
        e.skillRegistry.attachToPlayer(source, ['mengjin']);
        skill = e.skillRegistry.getPlayerSkill(source, 'mengjin');
    });

    it('玩家取消发动 → 不弃牌', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await skill.onAfterShaDodged({ target, attacker: source }, source);
        expect(e.discardCard).not.toHaveBeenCalled();
    });

    it('发动 → 收集 target 手牌+装备', async () => {
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ card: handCard });
        await skill.onAfterShaDodged({ target, attacker: source }, source);
        // 新 API：requestPlayerChoice(player, responseType, options)
        // responseType 应为 'mengjin_select'（与客户端 GameResponseDialog 对齐）
        const passedResponseType = e.requestPlayerChoice.mock.calls[0][1];
        const passedOptions = e.requestPlayerChoice.mock.calls[0][2];
        expect(passedResponseType).toBe('mengjin_select');
        // emitData.availableCards 应包含 target 的手牌+装备（带 zone/slot）
        const availableCards = passedOptions.emitData.availableCards;
        expect(availableCards).toHaveLength(2);
        const cardIds = availableCards.map(item => item.card.id);
        expect(cardIds).toContain(handCard.id);
        expect(cardIds).toContain(equipCard.id);
        // 手牌 zone='hand'，装备 zone='equip' + slot='armor'
        const handEntry = availableCards.find(item => item.card.id === handCard.id);
        expect(handEntry.zone).toBe('hand');
        const equipEntry = availableCards.find(item => item.card.id === equipCard.id);
        expect(equipEntry.zone).toBe('equip');
        expect(equipEntry.slot).toBe('armor');
    });

    it('发动 → 弃置所选牌', async () => {
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ card: handCard });
        await skill.onAfterShaDodged({ target, attacker: source }, source);
        expect(e.discardCard).toHaveBeenCalledWith(target, handCard, { reason: 'mengjin', silentLog: true });
    });

    it('发动 → emit skill_activated', async () => {
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ card: equipCard });
        await skill.onAfterShaDodged({ target, attacker: source }, source);
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({ skillId: 'mengjin' }));
    });

    it('选牌结果无效 → 不弃牌', async () => {
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ card: null });
        await skill.onAfterShaDodged({ target, attacker: source }, source);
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
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await e.skillRegistry.dispatchTiming('afterShaDodged', { target, attacker: source }, source);
        expect(e.askSkillUse).toHaveBeenCalled();
    });
});
