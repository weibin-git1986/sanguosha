/**
 * BaseSkill.test.js
 *
 * 测试 BaseSkill 及其子类的基础行为：
 * 1. 构造与元数据冻结
 * 2. Markers 嵌套访问（setMarker/getMarker/clearMarkers）
 * 3. 跨系统效果默认 no-op（getDamageBonus/getDamageReduction/canUseSha/canRespondShan/getDistanceModifier）
 * 4. AI 决策默认行为
 * 5. 子类特性：LockedSkill 永远激活 / LordSkill 仅主公或忠臣生效 / LimitedSkill 整局游戏限一次 / AwakeningSkill 觉醒前后分离
 * 6. 工厂函数 createSkillByType 自动选择子类
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
    BaseSkill,
    ActiveSkill,
    PassiveSkill,
    LockedSkill,
    LordSkill,
    LimitedSkill,
    AwakeningSkill,
    EquipmentSkill,
    DelayedTrickSkill,
    createSkillByType,
    SKILL_SOURCES,
    SKILL_TYPES,
    SKILL_BEHAVIORS
} from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助：Mock Player ====================
function createMockPlayer(id = 'p1') {
    return {
        id,
        markers: {},
        skillInstances: new Map()
    };
}

function createMockEngine() {
    return {
        players: [],
        skillUsedInGame: new Set()
    };
}

const baseMeta = {
    id: 'test_skill',
    name: '测试技能',
    source: SKILL_SOURCES.HERO,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.ACTIVE,
    triggers: ['canRespondShan', 'afterDamage'],
    description: '测试用'
};

describe('BaseSkill', () => {
    let engine;
    beforeEach(() => {
        engine = createMockEngine();
    });

    // ==================== 1. 构造与元数据 ====================
    describe('构造与元数据', () => {
        it('应正确初始化元数据', () => {
            const skill = new BaseSkill(baseMeta, engine);
            expect(skill.id).toBe('test_skill');
            expect(skill.name).toBe('测试技能');
            expect(skill.source).toBe(SKILL_SOURCES.HERO);
            expect(skill.type).toBe(SKILL_TYPES.NORMAL);
            expect(skill.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
            expect(skill.triggers).toEqual(['canRespondShan', 'afterDamage']);
        });

        it('缺 id 应抛错', () => {
            expect(() => new BaseSkill({}, engine)).toThrow('requires meta.id');
        });

        it('meta 应当被冻结（不可变）', () => {
            const skill = new BaseSkill(baseMeta, engine);
            expect(() => { skill.meta.id = 'changed'; }).toThrow();
        });

        it('triggers 应是独立数组（不影响原 meta）', () => {
            const meta = { ...baseMeta, triggers: ['a', 'b'] };
            const skill1 = new BaseSkill(meta, engine);
            const skill2 = new BaseSkill(meta, engine);
            skill1.triggers.push('c');
            expect(skill2.triggers).toEqual(['a', 'b']);
        });

        it('默认值（无 type/behavior/source）', () => {
            const skill = new BaseSkill({ id: 'x' }, engine);
            expect(skill.source).toBe(SKILL_SOURCES.HERO);
            expect(skill.type).toBe(SKILL_TYPES.NORMAL);
            expect(skill.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        });
    });

    // ==================== 2. Markers 嵌套访问 ====================
    describe('Markers 嵌套', () => {
        let skill;
        let player;
        beforeEach(() => {
            skill = new BaseSkill(baseMeta, engine);
            player = createMockPlayer();
        });

        it('onAttach 应初始化 markers 命名空间', () => {
            skill.onAttach(player);
            expect(player.markers.test_skill).toEqual({});
        });

        it('setMarker 应写入嵌套值', () => {
            skill.onAttach(player);
            skill.setMarker(player, 'used', true);
            expect(player.markers.test_skill.used).toBe(true);
        });

        it('getMarker 应读取嵌套值（无值时返回 defaultValue）', () => {
            skill.onAttach(player);
            expect(skill.getMarker(player, 'used')).toBeUndefined();
            expect(skill.getMarker(player, 'used', false)).toBe(false);
            skill.setMarker(player, 'used', 3);
            expect(skill.getMarker(player, 'used')).toBe(3);
        });

        it('getMarkers 应自动创建命名空间', () => {
            const markers = skill.getMarkers(player);
            expect(markers).toEqual({});
            expect(player.markers.test_skill).toEqual({});
        });

        it('clearMarkers 应清空所有字段', () => {
            skill.onAttach(player);
            skill.setMarker(player, 'a', 1);
            skill.setMarker(player, 'b', 2);
            skill.clearMarkers(player);
            expect(player.markers.test_skill).toEqual({});
        });

        it('同一技能可存多个 marker（嵌套）', () => {
            skill.onAttach(player);
            skill.setMarker(player, 'a', 1);
            skill.setMarker(player, 'b', 'string');
            skill.setMarker(player, 'c', true);
            expect(player.markers.test_skill).toEqual({ a: 1, b: 'string', c: true });
        });

        it('不同技能的 markers 互不干扰', () => {
            const skill2 = new BaseSkill({ id: 'other_skill' }, engine);
            skill.onAttach(player);
            skill2.onAttach(player);
            skill.setMarker(player, 'x', 1);
            skill2.setMarker(player, 'x', 2);
            expect(player.markers.test_skill.x).toBe(1);
            expect(player.markers.other_skill.x).toBe(2);
        });
    });

    // ==================== 3. 跨系统效果默认 no-op ====================
    describe('跨系统效果默认实现', () => {
        let skill;
        let player;
        let target;
        beforeEach(() => {
            skill = new BaseSkill(baseMeta, engine);
            player = createMockPlayer();
            target = createMockPlayer('p2');
        });

        it('getDamageBonus 默认 0', () => {
            expect(skill.getDamageBonus(player, target, { amount: 1 })).toBe(0);
        });

        it('getDamageReduction 默认 0', () => {
            expect(skill.getDamageReduction(player, target, { amount: 1 })).toBe(0);
        });

        it('canUseSha 默认 true', () => {
            expect(skill.canUseSha(player, target, {})).toBe(true);
        });

        it('canRespondShan 默认 true', () => {
            expect(skill.canRespondShan(player, target, {})).toBe(true);
        });

        it('getDistanceModifier 默认 0', () => {
            expect(skill.getDistanceModifier(player, target, {})).toBe(0);
        });
    });

    // ==================== 4. AI 决策默认行为 ====================
    describe('AI 决策默认行为', () => {
        it('主动技默认不发动', () => {
            const skill = new ActiveSkill(baseMeta, engine);
            const result = skill.aiShouldActivate({}, {}, {});
            expect(result.activate).toBe(false);
        });

        it('被动技默认发动', () => {
            const skill = new PassiveSkill({ ...baseMeta, behavior: SKILL_BEHAVIORS.PASSIVE }, engine);
            const result = skill.aiShouldActivate({}, {}, {});
            expect(result.activate).toBe(true);
        });

        it('aiSelectTarget 默认 null', () => {
            const skill = new BaseSkill(baseMeta, engine);
            expect(skill.aiSelectTarget({}, [], {}, {})).toBeNull();
        });

        it('aiSelectCard 默认 null', () => {
            const skill = new BaseSkill(baseMeta, engine);
            expect(skill.aiSelectCard({}, [], {}, {})).toBeNull();
        });
    });

    // ==================== 5. 生命周期钩子 ====================
    describe('生命周期钩子', () => {
        let skill;
        let player;
        beforeEach(() => {
            skill = new BaseSkill(baseMeta, engine);
            player = createMockPlayer();
        });

        it('onTurnStart 默认 no-op', () => {
            expect(() => skill.onTurnStart(player)).not.toThrow();
        });

        it('onTurnEnd 默认 no-op', () => {
            expect(() => skill.onTurnEnd(player)).not.toThrow();
        });

        it('onPhaseBegin 默认 no-op', () => {
            expect(() => skill.onPhaseBegin(player, 'draw')).not.toThrow();
        });

        it('onPhaseEnd 默认 no-op', () => {
            expect(() => skill.onPhaseEnd(player, 'end')).not.toThrow();
        });

        it('onDetach 应清除 markers', () => {
            skill.onAttach(player);
            skill.setMarker(player, 'x', 1);
            skill.onDetach(player);
            expect(player.markers.test_skill).toBeUndefined();
        });
    });

    // ==================== 6. 序列化 ====================
    describe('序列化', () => {
        it('toJSON 应返回基础字段', () => {
            const skill = new BaseSkill(baseMeta, engine);
            const json = skill.toJSON();
            expect(json).toEqual({
                id: 'test_skill',
                name: '测试技能',
                source: SKILL_SOURCES.HERO,
                type: SKILL_TYPES.NORMAL
            });
        });
    });
});

describe('ActiveSkill', () => {
    it('应将 behavior 设为 ACTIVE', () => {
        const skill = new ActiveSkill({ id: 'a' });
        expect(skill.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
    });
});

describe('PassiveSkill', () => {
    it('应将 behavior 设为 PASSIVE', () => {
        const skill = new PassiveSkill({ id: 'a' });
        expect(skill.behavior).toBe(SKILL_BEHAVIORS.PASSIVE);
    });

    it('aiShouldActivate 应返回 activate=true', () => {
        const skill = new PassiveSkill({ id: 'a' });
        expect(skill.aiShouldActivate({}, {}, {}).activate).toBe(true);
    });
});

describe('LockedSkill', () => {
    let engine;
    beforeEach(() => {
        engine = createMockEngine();
    });

    it('应将 type 设为 LOCKED', () => {
        const skill = new LockedSkill({ id: 'a' });
        expect(skill.type).toBe(SKILL_TYPES.LOCKED);
    });

    it('aiShouldActivate 永远 true', () => {
        const skill = new LockedSkill({ id: 'a' });
        expect(skill.aiShouldActivate({}, {}, {}).activate).toBe(true);
    });

    it('revealBehavior 默认 auto（继承基类默认）', () => {
        const skill = new LockedSkill({ id: 'a', revealBehavior: 'auto' });
        expect(skill.revealBehavior).toBe('auto');
    });
});

describe('LordSkill', () => {
    let engine;
    let player;
    beforeEach(() => {
        engine = createMockEngine();
        player = { id: 'p1', role: 'lord' };
        engine.players = [player, { id: 'p2', role: 'rebel' }];
    });

    it('应将 type 设为 LORD', () => {
        const skill = new LordSkill({ id: 'a' });
        expect(skill.type).toBe(SKILL_TYPES.LORD);
    });

    it('主公存活且玩家为主公时生效', () => {
        const skill = new LordSkill({ id: 'jijiang' }, engine);
        expect(skill.isLordSkillActive(player, {})).toBe(true);
    });

    it('主公死亡时不生效（即使玩家是主公自己）', () => {
        player.isDead = true;
        const skill = new LordSkill({ id: 'a' }, engine);
        expect(skill.isLordSkillActive(player, {})).toBe(false);
    });

    it('忠臣可在主公存活时使用', () => {
        const loyalist = { id: 'p3', role: 'loyalist' };
        engine.players.push(loyalist);
        const skill = new LordSkill({ id: 'a' }, engine);
        expect(skill.isLordSkillActive(loyalist, {})).toBe(true);
    });

    it('反贼不能使用主公技', () => {
        const rebel = { id: 'p4', role: 'rebel' };
        engine.players.push(rebel);
        const skill = new LordSkill({ id: 'a' }, engine);
        expect(skill.isLordSkillActive(rebel, {})).toBe(false);
    });
});

describe('LimitedSkill', () => {
    let engine;
    let player;
    beforeEach(() => {
        engine = createMockEngine();
        player = createMockPlayer();
    });

    it('应将 type 设为 LIMITED', () => {
        const skill = new LimitedSkill({ id: 'a' });
        expect(skill.type).toBe(SKILL_TYPES.LIMITED);
    });

    it('onAttach 应初始化 usedInGame=false', () => {
        const skill = new LimitedSkill({ id: 'a' }, engine);
        skill.onAttach(player);
        expect(player.markers.a.usedInGame).toBe(false);
    });

    it('canUse 初始为 true', () => {
        const skill = new LimitedSkill({ id: 'a' }, engine);
        skill.onAttach(player);
        expect(skill.canUse(player)).toBe(true);
    });

    it('markUsed 后 canUse 为 false', () => {
        const skill = new LimitedSkill({ id: 'a' }, engine);
        skill.onAttach(player);
        skill.markUsed(player);
        expect(skill.canUse(player)).toBe(false);
    });

    it('markUsed 仅设置 marker，不操作 engine.skillUsedInGame（由 activateSkill 统一维护）', () => {
        const skill = new LimitedSkill({ id: 'a' }, engine);
        skill.onAttach(player);
        skill.markUsed(player);
        // markUsed 只负责设置 marker（用于 canUse 判断）
        expect(player.markers.a.usedInGame).toBe(true);
        // skillUsedInGame 由 GameEngine.activateSkill → recordSkillUsed 统一维护，markUsed 不再重复操作
        expect(engine.skillUsedInGame.has(`${player.id}:a`)).toBe(false);
    });
});

describe('AwakeningSkill', () => {
    let engine;
    let player;
    beforeEach(() => {
        engine = createMockEngine();
        player = createMockPlayer();
    });

    it('应将 type 设为 AWAKENING', () => {
        const skill = new AwakeningSkill({ id: 'a' });
        expect(skill.type).toBe(SKILL_TYPES.AWAKENING);
    });

    it('onAttach 应初始化 awakened=false', () => {
        const skill = new AwakeningSkill({ id: 'a' }, engine);
        skill.onAttach(player);
        expect(player.markers.a.awakened).toBe(false);
    });

    it('默认 checkAwakeningCondition 返回 false', () => {
        const skill = new AwakeningSkill({ id: 'a' }, engine);
        expect(skill.checkAwakeningCondition(player, {})).toBe(false);
    });

    it('onAwaken 应设置 awakened=true', () => {
        const skill = new AwakeningSkill({ id: 'a' }, engine);
        skill.onAttach(player);
        skill.onAwaken(player, {});
        expect(skill.isAwakened(player)).toBe(true);
    });
});

describe('EquipmentSkill', () => {
    it('应将 source 设为 EQUIPMENT', () => {
        const skill = new EquipmentSkill({ id: 'a' });
        expect(skill.source).toBe(SKILL_SOURCES.EQUIPMENT);
    });

    it('revealBehavior 应固定为 auto', () => {
        const skill = new EquipmentSkill({ id: 'a', revealBehavior: 'prompt' });
        expect(skill.revealBehavior).toBe('auto');
    });

    it('默认 isEquipped 返回 false', () => {
        const skill = new EquipmentSkill({ id: 'a' });
        expect(skill.isEquipped({})).toBe(false);
    });
});

describe('DelayedTrickSkill', () => {
    it('应将 source 设为 DELAYED_TRICK', () => {
        const skill = new DelayedTrickSkill({ id: 'a' });
        expect(skill.source).toBe(SKILL_SOURCES.DELAYED_TRICK);
    });
});

describe('createSkillByType', () => {
    it('type=locked → LockedSkill', () => {
        const skill = createSkillByType({ id: 'a', type: SKILL_TYPES.LOCKED });
        expect(skill).toBeInstanceOf(LockedSkill);
    });

    it('type=lord → LordSkill', () => {
        const skill = createSkillByType({ id: 'a', type: SKILL_TYPES.LORD });
        expect(skill).toBeInstanceOf(LordSkill);
    });

    it('type=limited → LimitedSkill', () => {
        const skill = createSkillByType({ id: 'a', type: SKILL_TYPES.LIMITED });
        expect(skill).toBeInstanceOf(LimitedSkill);
    });

    it('type=awakening → AwakeningSkill', () => {
        const skill = createSkillByType({ id: 'a', type: SKILL_TYPES.AWAKENING });
        expect(skill).toBeInstanceOf(AwakeningSkill);
    });

    it('type=delayed_trick → DelayedTrickSkill', () => {
        const skill = createSkillByType({ id: 'a', type: SKILL_TYPES.DELAYED_TRICK });
        expect(skill).toBeInstanceOf(DelayedTrickSkill);
    });

    it('type=normal + behavior=active → ActiveSkill', () => {
        const skill = createSkillByType({ id: 'a', type: SKILL_TYPES.NORMAL, behavior: SKILL_BEHAVIORS.ACTIVE });
        expect(skill).toBeInstanceOf(ActiveSkill);
    });

    it('type=normal + behavior=passive → PassiveSkill', () => {
        const skill = createSkillByType({ id: 'a', type: SKILL_TYPES.NORMAL, behavior: SKILL_BEHAVIORS.PASSIVE });
        expect(skill).toBeInstanceOf(PassiveSkill);
    });

    it('type=normal + 无 behavior → ActiveSkill（默认）', () => {
        const skill = createSkillByType({ id: 'a', type: SKILL_TYPES.NORMAL });
        expect(skill).toBeInstanceOf(ActiveSkill);
    });

    it('未知 type → ActiveSkill（兜底）', () => {
        const skill = createSkillByType({ id: 'a', type: 'unknown' });
        expect(skill).toBeInstanceOf(ActiveSkill);
    });
});
