/**
 * HangshangSkill.test.js
 *
 * 第 17 批迁移行殇（hangshang）的综合测试：
 * 1. 构造与元数据
 * 2. onDeath 守卫（玩家死亡/自己死亡/无死亡玩家/无牌可拿/不发动）
 * 3. 完整发动流程：其他角色死亡时获得所有牌
 * 4. AI 决策
 * 5. SkillRegistry 集成
 * 6. 死代码 stub
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { HangshangSkill, HANGSHANG_META } from '../../../src/skills/skills/HangshangSkill.js';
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
        heroKey: opts.heroKey || 'caopi',
        gender: opts.gender || 'male',
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        judgeCards: opts.judgeCards || [],
        skills: opts.skills || ['行殇'],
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
        skillMigration: opts.skillMigration || { hangshang: true },
        skillRegistry: null,
        skillExecutor: opts.skillExecutor || {
            askSkillUse: vi.fn().mockResolvedValue(true)
        },
        log: vi.fn(),
        emit: vi.fn(),
        getPlayerLogName: opts.getPlayerLogName || ((p) => `[${p.name}]`),
        checkAndRevealForSkill: vi.fn(),
        gainCardsToHandAsync: opts.gainCardsToHandAsync || vi.fn().mockImplementation(async (player, cards) => {
            player.handCards.push(...cards);
        }),
        _timingHandlers: new Map(),
        registerTimingHandler(name, handler) { this._timingHandlers.set(name, handler); }
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(HANGSHANG_META, HangshangSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('行殇 (hangshang) - 构造与元数据', () => {
    it('HANGSHANG_META 元数据正确（ActiveSkill + onDeath）', () => {
        expect(HANGSHANG_META.id).toBe('hangshang');
        expect(HANGSHANG_META.name).toBe('行殇');
        expect(HANGSHANG_META.source).toBe(SKILL_SOURCES.HERO);
        expect(HANGSHANG_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(HANGSHANG_META.triggers).toEqual(['onDeath']);
        expect(HANGSHANG_META.revealBehavior).toBe('prompt');
        expect(HANGSHANG_META.heroId).toBe('caopi');
    });

    it('HangshangSkill 实例构造正常', () => {
        const e = makeEngine();
        const skill = new HangshangSkill(HANGSHANG_META, e);
        expect(skill.id).toBe('hangshang');
        expect(skill.engine).toBe(e);
    });
});

// ==================== 2. onDeath 守卫 ====================
describe('行殇 (hangshang) - onDeath 守卫', () => {
    let e, caopi, dead;

    beforeEach(() => {
        caopi = makePlayer('p1', { name: '曹丕', skills: ['行殇'] });
        dead = makePlayer('p2', { name: '死者', isDead: true, handCards: [makeCard({ id: 'd1' })] });
        e = makeEngine({ players: [caopi, dead] });
        e.skillRegistry.attachToPlayer(caopi, ['hangshang']);
    });

    it('玩家死亡时不触发', async () => {
        caopi.isDead = true;
        await e.skillRegistry.dispatchTiming('onDeath', { player: dead, allCardsToDiscard: [] }, caopi);
        expect(e.gainCardsToHandAsync).not.toHaveBeenCalled();
    });

    it('自己死亡时不触发', async () => {
        await e.skillRegistry.dispatchTiming('onDeath', { player: caopi, allCardsToDiscard: [] }, caopi);
        expect(e.gainCardsToHandAsync).not.toHaveBeenCalled();
    });

    it('死亡玩家未死亡不触发', async () => {
        dead.isDead = false;
        await e.skillRegistry.dispatchTiming('onDeath', { player: dead, allCardsToDiscard: [] }, caopi);
        expect(e.gainCardsToHandAsync).not.toHaveBeenCalled();
    });

    it('玩家选择不发动不拿牌', async () => {
        e.skillExecutor.askSkillUse.mockResolvedValueOnce(false);
        await e.skillRegistry.dispatchTiming('onDeath', { player: dead, allCardsToDiscard: [{ card: makeCard({ id: 'd2' }) }] }, caopi);
        expect(e.gainCardsToHandAsync).not.toHaveBeenCalled();
    });

    it('无 行殇 技能不触发', async () => {
        caopi.skills = [];
        await e.skillRegistry.dispatchTiming('onDeath', { player: dead, allCardsToDiscard: [] }, caopi);
        expect(e.gainCardsToHandAsync).not.toHaveBeenCalled();
    });
});

// ==================== 3. 完整发动流程 ====================
describe('行殇 (hangshang) - 完整发动流程', () => {
    it('其他角色死亡时获得其所有牌', async () => {
        const deadCard = makeCard({ id: 'd1' });
        const caopi = makePlayer('p1', { name: '曹丕', skills: ['行殇'], handCards: [] });
        const dead = makePlayer('p2', { name: '死者', isDead: true, handCards: [deadCard] });
        const e = makeEngine({ players: [caopi, dead] });
        e.skillRegistry.attachToPlayer(caopi, ['hangshang']);

        const allCardsToDiscard = [{ card: deadCard }];
        await e.skillRegistry.dispatchTiming('onDeath', { player: dead, allCardsToDiscard }, caopi);

        expect(e.gainCardsToHandAsync).toHaveBeenCalledWith(caopi, [deadCard], expect.objectContaining({
            reason: 'hangshang',
            source: 'discard',
            fromPlayer: dead
        }));
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: caopi.id,
            skillId: 'hangshang',
            targets: [dead.id]
        }));
        // 清空 allCardsToDiscard
        expect(allCardsToDiscard.length).toBe(0);
    });

    it('死亡者无牌时也走流程（不报错）', async () => {
        const caopi = makePlayer('p1', { name: '曹丕', skills: ['行殇'] });
        const dead = makePlayer('p2', { name: '死者', isDead: true, handCards: [] });
        const e = makeEngine({ players: [caopi, dead] });
        e.skillRegistry.attachToPlayer(caopi, ['hangshang']);

        await e.skillRegistry.dispatchTiming('onDeath', { player: dead, allCardsToDiscard: [] }, caopi);

        expect(e.gainCardsToHandAsync).not.toHaveBeenCalled();
    });
});

// ==================== 4. AI 决策 ====================
describe('行殇 (hangshang) - AI 决策', () => {
    it('死亡者有 ≥ 2 张牌时发动', () => {
        const e = makeEngine();
        const skill = new HangshangSkill(HANGSHANG_META, e);
        const caopi = makePlayer('p1', { name: '曹丕' });
        const dead = makePlayer('p2', {
            isDead: true,
            handCards: [makeCard(), makeCard()],
            equipments: { weapon: makeCard(), armor: null, horseMinus: null, horsePlus: null }
        });
        const result = skill.aiShouldActivate(caopi, { player: dead }, { players: [caopi, dead] });
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('hangshang_smart');
    });

    it('自己死亡时不发动', () => {
        const e = makeEngine();
        const skill = new HangshangSkill(HANGSHANG_META, e);
        const caopi = makePlayer('p1', { name: '曹丕' });
        const result = skill.aiShouldActivate(caopi, { player: caopi }, { players: [caopi] });
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('self_death');
    });

    it('死亡者无牌不发动', () => {
        const e = makeEngine();
        const skill = new HangshangSkill(HANGSHANG_META, e);
        const caopi = makePlayer('p1', { name: '曹丕' });
        const dead = makePlayer('p2', { isDead: true, handCards: [] });
        const result = skill.aiShouldActivate(caopi, { player: dead }, { players: [caopi, dead] });
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_cards');
    });
});

// ==================== 5. SkillRegistry 集成 ====================
describe('行殇 (hangshang) - SkillRegistry 集成', () => {
    it('通过 attachToPlayer 挂载到玩家', () => {
        const e = makeEngine();
        const caopi = makePlayer('p1', { name: '曹丕' });
        e.skillRegistry.attachToPlayer(caopi, ['hangshang']);
        expect(e.skillRegistry.hasPlayerSkill(caopi, 'hangshang')).toBe(true);
    });

    it('dispatchTiming 调用 HangshangSkill.onDeath', async () => {
        const caopi = makePlayer('p1', { name: '曹丕' });
        const dead = makePlayer('p2', { name: '死者', isDead: true });
        const e = makeEngine({ players: [caopi, dead] });
        e.skillRegistry.attachToPlayer(caopi, ['hangshang']);
        const instance = e.skillRegistry.getPlayerSkill(caopi, 'hangshang');
        const spy = vi.spyOn(instance, 'onDeath');
        await e.skillRegistry.dispatchTiming('onDeath', { player: dead, allCardsToDiscard: [] }, caopi);
        expect(spy).toHaveBeenCalled();
    });
});

// ==================== 6. 死代码 stub ====================
describe('行殇 (hangshang) - 死代码 stub', () => {
    it('SkillExecutor.executeHangshang 不再存在', async () => {
        const SkillExecutorModule = await import('../../../src/services/SkillExecutor.js');
        const SkillExecutor = SkillExecutorModule.SkillExecutor;
        const executor = new SkillExecutor({});
        expect(typeof executor.executeHangshang).toBe('undefined');
    });
});
