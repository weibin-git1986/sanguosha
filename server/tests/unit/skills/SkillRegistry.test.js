/**
 * SkillRegistry.test.js
 *
 * 测试 SkillRegistry：
 * 1. 注册技能类（registerSkillClass / registerFromDatabase / bootstrap）
 * 2. 时点索引构建（getSubscribedSkillIds）
 * 3. 玩家挂载/卸载（attachToPlayer / detachFromPlayer / addSkillToPlayer / removeSkillFromPlayer）
 * 4. 时点分发（dispatchTiming — 多时点、多玩家、异步返回值）
 * 5. 统一查询（getDamageBonuses / getDamageReductions / canUseSha / canRespondShan / getDistanceModifier）
 * 6. AI 协调（aiShouldActivate / aiSelectTarget / aiSelectCard）
 * 7. 生命周期路由（onTurnStart / onTurnEnd / onPhaseBegin / onPhaseEnd）
 * 8. 通用查询（has / get / getPlayerSkill / hasPlayerSkill / getPlayerSkills / getSkillsBySource / getSkillsByType）
 * 9. 装备技能过滤（不装备时跳过）
 * 10. 限定技检查（已用则跳过）
 * 11. 时点名 → 方法名转换
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import {
    BaseSkill,
    ActiveSkill,
    LockedSkill,
    LimitedSkill,
    EquipmentSkill,
    SKILL_SOURCES,
    SKILL_TYPES,
    SKILL_BEHAVIORS
} from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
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
        skillUsedInGame: new Set(),
        // 模拟 GameEngine.triggerTiming
        // SkillRegistry.dispatchTiming 内部不调用此方法
    };
}

// ==================== 1. 注册技能类 ====================
describe('SkillRegistry - 注册技能类', () => {
    let registry;
    let engine;
    beforeEach(() => {
        engine = createMockEngine();
        registry = new SkillRegistry(engine);
    });

    it('应能注册技能类', () => {
        registry.registerSkillClass({ id: 'a', triggers: ['canRespondShan'] });
        expect(registry.has('a')).toBe(true);
        expect(registry.get('a').id).toBe('a');
    });

    it('缺 id 应抛错', () => {
        expect(() => registry.registerSkillClass({})).toThrow('requires meta.id');
    });

    it('应自动构建时点索引', () => {
        registry.registerSkillClass({ id: 'a', triggers: ['t1', 't2'] });
        registry.registerSkillClass({ id: 'b', triggers: ['t2', 't3'] });
        expect(registry.getSubscribedSkillIds('t1')).toEqual(['a']);
        expect(registry.getSubscribedSkillIds('t2').sort()).toEqual(['a', 'b']);
        expect(registry.getSubscribedSkillIds('t3')).toEqual(['b']);
        expect(registry.getSubscribedSkillIds('t4')).toEqual([]);
    });

    it('缺 triggers 字段时不应报错', () => {
        expect(() => registry.registerSkillClass({ id: 'a' })).not.toThrow();
        expect(registry.getSubscribedSkillIds('any')).toEqual([]);
    });

    it('registerFromDatabase 应批量注册', () => {
        registry.registerFromDatabase({
            a: { id: 'a', triggers: ['t1'] },
            b: { id: 'b', triggers: ['t2'] }
        });
        expect(registry.has('a')).toBe(true);
        expect(registry.has('b')).toBe(true);
    });

    it('bootstrap 接受函数', () => {
        const bootstrapFn = (reg) => {
            reg.registerSkillClass({ id: 'fn_skill', triggers: ['t1'] });
        };
        registry.bootstrap(bootstrapFn);
        expect(registry.has('fn_skill')).toBe(true);
    });

    it('bootstrap 接受数组', () => {
        registry.bootstrap([
            { meta: { id: 'arr_skill_1', triggers: ['t1'] } },
            { meta: { id: 'arr_skill_2', triggers: ['t2'] }, class: ActiveSkill }
        ]);
        expect(registry.has('arr_skill_1')).toBe(true);
        expect(registry.has('arr_skill_2')).toBe(true);
    });

    it('bootstrap 接受 object（当数据库用）', () => {
        registry.bootstrap({
            db_skill: { id: 'db_skill', triggers: ['t1'] }
        });
        expect(registry.has('db_skill')).toBe(true);
    });

    it('bootstrap 应返回 this（支持链式调用）', () => {
        const result = registry.bootstrap((reg) => reg.registerSkillClass({ id: 'a' }));
        expect(result).toBe(registry);
    });
});

// ==================== 2. 玩家挂载/卸载 ====================
describe('SkillRegistry - 玩家挂载/卸载', () => {
    let registry;
    let engine;
    let player;
    beforeEach(() => {
        engine = createMockEngine();
        registry = new SkillRegistry(engine);
        player = createMockPlayer();
    });

    it('attachToPlayer 应创建技能实例', () => {
        registry.registerSkillClass({ id: 'a', triggers: [] });
        registry.attachToPlayer(player, ['a']);
        expect(player.skillInstances.has('a')).toBe(true);
        expect(player.markers.a).toEqual({});
    });

    it('attachToPlayer 应跳过未注册的 skillId', () => {
        registry.attachToPlayer(player, ['not_registered']);
        expect(player.skillInstances.size).toBe(0);
    });

    it('attachToPlayer 应自动初始化 markers 和 skillInstances', () => {
        const p = { id: 'p2' }; // 缺 markers/skillInstances
        registry.registerSkillClass({ id: 'a', triggers: [] });
        registry.attachToPlayer(p, ['a']);
        expect(p.markers).toBeDefined();
        expect(p.skillInstances).toBeInstanceOf(Map);
    });

    it('attachToPlayer 应调用 onAttach 钩子', () => {
        const onAttach = vi.fn();
        class TestSkill extends BaseSkill {
            onAttach(p) {
                super.onAttach(p);
                onAttach(p);
            }
        }
        registry.registerSkillClass({ id: 'a', triggers: [] }, TestSkill);
        registry.attachToPlayer(player, ['a']);
        expect(onAttach).toHaveBeenCalledWith(player);
    });

    it('detachFromPlayer 应调用 onDetach 并清除实例', () => {
        const onDetach = vi.fn();
        class TestSkill extends BaseSkill {
            onDetach(p) {
                super.onDetach(p);
                onDetach(p);
            }
        }
        registry.registerSkillClass({ id: 'a', triggers: [] }, TestSkill);
        registry.attachToPlayer(player, ['a']);
        registry.detachFromPlayer(player);
        expect(onDetach).toHaveBeenCalledWith(player);
        expect(registry._playerSkills.has(player.id)).toBe(false);
    });

    it('addSkillToPlayer 应动态添加单个技能', () => {
        registry.registerSkillClass({ id: 'a', triggers: [] });
        const instance = registry.addSkillToPlayer(player, 'a');
        expect(instance).toBeInstanceOf(BaseSkill);
        expect(player.skillInstances.get('a')).toBe(instance);
    });

    it('addSkillToPlayer 重复添加应返回已有实例', () => {
        registry.registerSkillClass({ id: 'a', triggers: [] });
        const inst1 = registry.addSkillToPlayer(player, 'a');
        const inst2 = registry.addSkillToPlayer(player, 'a');
        expect(inst1).toBe(inst2);
    });

    it('removeSkillFromPlayer 应清除单个技能', () => {
        registry.registerSkillClass({ id: 'a', triggers: [] });
        registry.attachToPlayer(player, ['a']);
        registry.removeSkillFromPlayer(player, 'a');
        expect(player.skillInstances.has('a')).toBe(false);
        expect(player.markers.a).toBeUndefined();
    });
});

// ==================== 3. 时点分发 ====================
describe('SkillRegistry - 时点分发', () => {
    let registry;
    let engine;
    let player;
    beforeEach(() => {
        engine = createMockEngine();
        registry = new SkillRegistry(engine);
        player = createMockPlayer();
    });

    it('dispatchTiming 应调用对应时点的方法', async () => {
        const handler = vi.fn().mockReturnValue('result');
        class TestSkill extends BaseSkill {
            onCanRespondShan() { return handler(); }
        }
        registry.registerSkillClass({ id: 'a', triggers: ['canRespondShan'] }, TestSkill);
        registry.attachToPlayer(player, ['a']);
        const results = await registry.dispatchTiming('canRespondShan', {}, player);
        expect(handler).toHaveBeenCalled();
        expect(results).toEqual([{ skillId: 'a', result: 'result' }]);
    });

    it('dispatchTiming 应正确转换时点名 → 方法名', async () => {
        const handler = vi.fn();
        class TestSkill extends BaseSkill {
            onAfterDamage() { handler(); }
            onTurnEnd() { handler(); }
        }
        registry.registerSkillClass({
            id: 'a',
            triggers: ['afterDamage', 'turnEnd']
        }, TestSkill);
        registry.attachToPlayer(player, ['a']);
        await registry.dispatchTiming('afterDamage', {}, player);
        await registry.dispatchTiming('turnEnd', {}, player);
        expect(handler).toHaveBeenCalledTimes(2);
    });

    it('dispatchTiming 应支持 "onXxx" 形式直接调用', async () => {
        const handler = vi.fn();
        class TestSkill extends BaseSkill {
            onCustomTiming() { handler(); }
        }
        registry.registerSkillClass({ id: 'a', triggers: ['onCustomTiming'] }, TestSkill);
        registry.attachToPlayer(player, ['a']);
        await registry.dispatchTiming('onCustomTiming', {}, player);
        expect(handler).toHaveBeenCalled();
    });

    it('dispatchTiming 无 player 时返回空数组', async () => {
        const results = await registry.dispatchTiming('t', {}, null);
        expect(results).toEqual([]);
    });

    it('dispatchTiming 无订阅技能时返回空数组', async () => {
        const results = await registry.dispatchTiming('unrelated', {}, player);
        expect(results).toEqual([]);
    });

    it('dispatchTiming 多个订阅技能应都调用', async () => {
        const h1 = vi.fn();
        const h2 = vi.fn();
        class S1 extends BaseSkill { onTest() { h1(); } }
        class S2 extends BaseSkill { onTest() { h2(); } }
        registry.registerSkillClass({ id: 's1', triggers: ['test'] }, S1);
        registry.registerSkillClass({ id: 's2', triggers: ['test'] }, S2);
        registry.attachToPlayer(player, ['s1', 's2']);
        const results = await registry.dispatchTiming('test', {}, player);
        expect(h1).toHaveBeenCalled();
        expect(h2).toHaveBeenCalled();
        expect(results.length).toBe(2);
    });

    it('dispatchTiming 子类未实现方法时跳过（不报错）', async () => {
        const handler = vi.fn();
        class S1 extends BaseSkill { onTest() { handler(); } }
        class S2 extends BaseSkill {} // 无 onTest
        registry.registerSkillClass({ id: 's1', triggers: ['test'] }, S1);
        registry.registerSkillClass({ id: 's2', triggers: ['test'] }, S2);
        registry.attachToPlayer(player, ['s1', 's2']);
        await registry.dispatchTiming('test', {}, player);
        expect(handler).toHaveBeenCalledTimes(1);
    });

    it('dispatchTiming 子类抛错应被捕获（不影响其他技能）', async () => {
        const handler = vi.fn();
        class Bad extends BaseSkill { onTest() { throw new Error('boom'); } }
        class Good extends BaseSkill { onTest() { handler(); } }
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        registry.registerSkillClass({ id: 'bad', triggers: ['test'] }, Bad);
        registry.registerSkillClass({ id: 'good', triggers: ['test'] }, Good);
        registry.attachToPlayer(player, ['bad', 'good']);
        await registry.dispatchTiming('test', {}, player);
        expect(handler).toHaveBeenCalled();
        expect(errorSpy).toHaveBeenCalled();
        errorSpy.mockRestore();
    });

    it('dispatchTiming 应支持 async 方法', async () => {
        const handler = vi.fn().mockResolvedValue('async_result');
        class S extends BaseSkill {
            async onTest() { return handler(); }
        }
        registry.registerSkillClass({ id: 's', triggers: ['test'] }, S);
        registry.attachToPlayer(player, ['s']);
        const results = await registry.dispatchTiming('test', {}, player);
        expect(results[0].result).toBe('async_result');
    });
});

// ==================== 4. 统一查询接口 ====================
describe('SkillRegistry - 统一查询接口', () => {
    let registry;
    let engine;
    let player;
    let target;
    beforeEach(() => {
        engine = createMockEngine();
        registry = new SkillRegistry(engine);
        player = createMockPlayer();
        target = createMockPlayer('p2');
    });

    it('getDamageBonuses 应聚合所有技能的加成', () => {
        class S1 extends BaseSkill { getDamageBonus() { return 1; } }
        class S2 extends BaseSkill { getDamageBonus() { return 2; } }
        class S3 extends BaseSkill {} // 不实现
        registry.registerSkillClass({ id: 's1' }, S1);
        registry.registerSkillClass({ id: 's2' }, S2);
        registry.registerSkillClass({ id: 's3' }, S3);
        registry.attachToPlayer(player, ['s1', 's2', 's3']);
        expect(registry.getDamageBonuses(player, target, {})).toBe(3);
    });

    it('getDamageReductions 应聚合所有减伤', () => {
        class S1 extends BaseSkill { getDamageReduction() { return 1; } }
        registry.registerSkillClass({ id: 's1' }, S1);
        registry.attachToPlayer(player, ['s1']);
        expect(registry.getDamageReductions(player, target, {})).toBe(1);
    });

    it('canUseSha 任一技能返回 false 即整体 false', () => {
        class S1 extends BaseSkill { canUseSha() { return true; } }
        class S2 extends BaseSkill { canUseSha() { return false; } }
        registry.registerSkillClass({ id: 's1' }, S1);
        registry.registerSkillClass({ id: 's2' }, S2);
        registry.attachToPlayer(player, ['s1', 's2']);
        expect(registry.canUseSha(player, target, {})).toBe(false);
    });

    it('canUseSha 所有技能返回 true 即整体 true', () => {
        class S1 extends BaseSkill { canUseSha() { return true; } }
        class S2 extends BaseSkill { canUseSha() { return true; } }
        registry.registerSkillClass({ id: 's1' }, S1);
        registry.registerSkillClass({ id: 's2' }, S2);
        registry.attachToPlayer(player, ['s1', 's2']);
        expect(registry.canUseSha(player, target, {})).toBe(true);
    });

    it('canRespondShan 任一技能返回 false 即整体 false', () => {
        class S1 extends BaseSkill { canRespondShan() { return true; } }
        class S2 extends BaseSkill { canRespondShan() { return false; } }
        registry.registerSkillClass({ id: 's1' }, S1);
        registry.registerSkillClass({ id: 's2' }, S2);
        registry.attachToPlayer(player, ['s1', 's2']);
        expect(registry.canRespondShan(player, target, {})).toBe(false);
    });

    it('getDistanceModifier 应聚合所有距离修正', () => {
        class S1 extends BaseSkill { getDistanceModifier() { return -1; } }
        class S2 extends BaseSkill { getDistanceModifier() { return 1; } }
        registry.registerSkillClass({ id: 's1' }, S1);
        registry.registerSkillClass({ id: 's2' }, S2);
        registry.attachToPlayer(player, ['s1', 's2']);
        expect(registry.getDistanceModifier(player, target, {})).toBe(0);
    });
});

// ==================== 5. AI 协调入口 ====================
describe('SkillRegistry - AI 协调入口', () => {
    let registry;
    let engine;
    let player;
    beforeEach(() => {
        engine = createMockEngine();
        registry = new SkillRegistry(engine);
        player = createMockPlayer();
    });

    it('aiShouldActivate 应委托给技能实例', () => {
        class S extends BaseSkill {
            aiShouldActivate() { return { activate: true, reason: 'test' }; }
        }
        registry.registerSkillClass({ id: 'a' }, S);
        registry.attachToPlayer(player, ['a']);
        const result = registry.aiShouldActivate(player, 'a', {}, {});
        expect(result.activate).toBe(true);
        expect(result.reason).toBe('test');
    });

    it('aiShouldActivate 无实例时返回 activate=false', () => {
        const result = registry.aiShouldActivate(player, 'unknown', {}, {});
        expect(result.activate).toBe(false);
    });

    it('aiSelectTarget 应委托给技能实例', () => {
        const target = createMockPlayer('p2');
        class S extends BaseSkill {
            aiSelectTarget(p, candidates) { return candidates[0]; }
        }
        registry.registerSkillClass({ id: 'a' }, S);
        registry.attachToPlayer(player, ['a']);
        expect(registry.aiSelectTarget(player, 'a', [target], {}, {})).toBe(target);
    });

    it('aiSelectCard 应委托给技能实例', () => {
        const card = { id: 'c1' };
        class S extends BaseSkill {
            aiSelectCard(p, candidates) { return candidates[0]; }
        }
        registry.registerSkillClass({ id: 'a' }, S);
        registry.attachToPlayer(player, ['a']);
        expect(registry.aiSelectCard(player, 'a', [card], {}, {})).toBe(card);
    });
});

// ==================== 6. 生命周期路由 ====================
describe('SkillRegistry - 生命周期路由', () => {
    let registry;
    let engine;
    let player;
    beforeEach(() => {
        engine = createMockEngine();
        registry = new SkillRegistry(engine);
        player = createMockPlayer();
    });

    it('onTurnStart 应调用所有技能', () => {
        const h1 = vi.fn();
        const h2 = vi.fn();
        class S1 extends BaseSkill { onTurnStart(p) { h1(p); } }
        class S2 extends BaseSkill { onTurnStart(p) { h2(p); } }
        registry.registerSkillClass({ id: 's1' }, S1);
        registry.registerSkillClass({ id: 's2' }, S2);
        registry.attachToPlayer(player, ['s1', 's2']);
        registry.onTurnStart(player);
        expect(h1).toHaveBeenCalledWith(player);
        expect(h2).toHaveBeenCalledWith(player);
    });

    it('onTurnEnd 应调用所有技能', () => {
        const h1 = vi.fn();
        class S extends BaseSkill { onTurnEnd(p) { h1(p); } }
        registry.registerSkillClass({ id: 's' }, S);
        registry.attachToPlayer(player, ['s']);
        registry.onTurnEnd(player);
        expect(h1).toHaveBeenCalledWith(player);
    });

    it('onPhaseBegin 应传递 phase 参数', () => {
        const h1 = vi.fn();
        class S extends BaseSkill { onPhaseBegin(p, phase) { h1(p, phase); } }
        registry.registerSkillClass({ id: 's' }, S);
        registry.attachToPlayer(player, ['s']);
        registry.onPhaseBegin(player, 'draw');
        expect(h1).toHaveBeenCalledWith(player, 'draw');
    });

    it('onPhaseEnd 应传递 phase 参数', () => {
        const h1 = vi.fn();
        class S extends BaseSkill { onPhaseEnd(p, phase) { h1(p, phase); } }
        registry.registerSkillClass({ id: 's' }, S);
        registry.attachToPlayer(player, ['s']);
        registry.onPhaseEnd(player, 'end');
        expect(h1).toHaveBeenCalledWith(player, 'end');
    });

    it('生命周期钩子抛错不应影响其他技能', () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const h = vi.fn();
        class Bad extends BaseSkill { onTurnStart() { throw new Error('boom'); } }
        class Good extends BaseSkill { onTurnStart() { h(); } }
        registry.registerSkillClass({ id: 'bad' }, Bad);
        registry.registerSkillClass({ id: 'good' }, Good);
        registry.attachToPlayer(player, ['bad', 'good']);
        registry.onTurnStart(player);
        expect(h).toHaveBeenCalled();
        expect(errorSpy).toHaveBeenCalled();
        errorSpy.mockRestore();
    });
});

// ==================== 7. 通用查询 ====================
describe('SkillRegistry - 通用查询', () => {
    let registry;
    let engine;
    let player;
    beforeEach(() => {
        engine = createMockEngine();
        registry = new SkillRegistry(engine);
        player = createMockPlayer();
    });

    it('has / get / hasPlayerSkill', () => {
        registry.registerSkillClass({ id: 'a' });
        registry.attachToPlayer(player, ['a']);
        expect(registry.has('a')).toBe(true);
        expect(registry.has('z')).toBe(false);
        expect(registry.get('a').id).toBe('a');
        expect(registry.hasPlayerSkill(player, 'a')).toBe(true);
        expect(registry.hasPlayerSkill(player, 'z')).toBe(false);
    });

    it('getPlayerSkill / getPlayerSkills', () => {
        registry.registerSkillClass({ id: 'a' });
        registry.registerSkillClass({ id: 'b' });
        registry.attachToPlayer(player, ['a', 'b']);
        expect(registry.getPlayerSkill(player, 'a').id).toBe('a');
        expect(registry.getPlayerSkills(player).length).toBe(2);
    });

    it('getSkillsBySource 应按来源过滤', () => {
        registry.registerSkillClass({ id: 'hero_skill', source: SKILL_SOURCES.HERO });
        registry.registerSkillClass({ id: 'equip_skill', source: SKILL_SOURCES.EQUIPMENT });
        registry.attachToPlayer(player, ['hero_skill', 'equip_skill']);
        const heroSkills = registry.getSkillsBySource(player, SKILL_SOURCES.HERO);
        const equipSkills = registry.getSkillsBySource(player, SKILL_SOURCES.EQUIPMENT);
        expect(heroSkills.length).toBe(1);
        expect(heroSkills[0].id).toBe('hero_skill');
        expect(equipSkills.length).toBe(1);
        expect(equipSkills[0].id).toBe('equip_skill');
    });

    it('getSkillsByType 应按类型过滤', () => {
        registry.registerSkillClass({ id: 'locked', type: SKILL_TYPES.LOCKED });
        registry.registerSkillClass({ id: 'lord', type: SKILL_TYPES.LORD });
        registry.attachToPlayer(player, ['locked', 'lord']);
        const lockedSkills = registry.getSkillsByType(player, SKILL_TYPES.LOCKED);
        expect(lockedSkills.length).toBe(1);
        expect(lockedSkills[0].id).toBe('locked');
    });

    it('getAllRegisteredIds 应返回所有已注册 ID', () => {
        registry.registerSkillClass({ id: 'a' });
        registry.registerSkillClass({ id: 'b' });
        expect(registry.getAllRegisteredIds().sort()).toEqual(['a', 'b']);
    });

    it('clear 应重置所有数据', () => {
        registry.registerSkillClass({ id: 'a' });
        registry.attachToPlayer(player, ['a']);
        registry.clear();
        expect(registry.has('a')).toBe(false);
        expect(registry._playerSkills.size).toBe(0);
    });
});

// ==================== 8. 装备技能过滤 ====================
describe('SkillRegistry - 装备技能过滤', () => {
    let registry;
    let engine;
    let player;
    beforeEach(() => {
        engine = createMockEngine();
        registry = new SkillRegistry(engine);
        player = createMockPlayer();
    });

    it('未装备的装备技能应在时点分发时被跳过', async () => {
        const handler = vi.fn();
        class EquipSkill extends EquipmentSkill {
            isEquipped() { return false; }
            onTest() { handler(); }
        }
        registry.registerSkillClass({ id: 'equip', triggers: ['test'] }, EquipSkill);
        registry.attachToPlayer(player, ['equip']);
        await registry.dispatchTiming('test', {}, player);
        expect(handler).not.toHaveBeenCalled();
    });

    it('已装备的装备技能应正常触发', async () => {
        const handler = vi.fn();
        class EquipSkill extends EquipmentSkill {
            isEquipped() { return true; }
            onTest() { handler(); }
        }
        registry.registerSkillClass({ id: 'equip', triggers: ['test'] }, EquipSkill);
        registry.attachToPlayer(player, ['equip']);
        await registry.dispatchTiming('test', {}, player);
        expect(handler).toHaveBeenCalled();
    });

    it('未装备的装备技能不应参与统一查询（伤害加成）', () => {
        class EquipSkill extends EquipmentSkill {
            isEquipped() { return false; }
            getDamageBonus() { return 5; }
        }
        registry.registerSkillClass({ id: 'equip' }, EquipSkill);
        registry.attachToPlayer(player, ['equip']);
        const target = createMockPlayer('p2');
        expect(registry.getDamageBonuses(player, target, {})).toBe(0);
    });
});

// ==================== 9. 限定技检查 ====================
describe('SkillRegistry - 限定技检查', () => {
    let registry;
    let engine;
    let player;
    beforeEach(() => {
        engine = createMockEngine();
        registry = new SkillRegistry(engine);
        player = createMockPlayer();
    });

    it('限定技未使用时可触发', async () => {
        const handler = vi.fn();
        class TestLimited extends LimitedSkill {
            onTest() { handler(); }
        }
        registry.registerSkillClass({ id: 'limited', triggers: ['test'] }, TestLimited);
        registry.attachToPlayer(player, ['limited']);
        await registry.dispatchTiming('test', {}, player);
        expect(handler).toHaveBeenCalled();
    });

    it('限定技已使用后应跳过', async () => {
        const handler = vi.fn();
        class TestLimited extends LimitedSkill {
            onTest() { handler(); }
        }
        registry.registerSkillClass({ id: 'limited', triggers: ['test'] }, TestLimited);
        registry.attachToPlayer(player, ['limited']);
        const inst = registry.getPlayerSkill(player, 'limited');
        inst.markUsed(player);
        await registry.dispatchTiming('test', {}, player);
        expect(handler).not.toHaveBeenCalled();
    });
});

// ==================== 10. 时点命名转换 ====================
describe('SkillRegistry - 时点命名转换', () => {
    let registry;
    beforeEach(() => {
        registry = new SkillRegistry(createMockEngine());
    });

    it('camelCase → onCamelCase', () => {
        expect(registry._timingToMethodName('canRespondShan')).toBe('onCanRespondShan');
        expect(registry._timingToMethodName('afterDamage')).toBe('onAfterDamage');
        expect(registry._timingToMethodName('turnEnd')).toBe('onTurnEnd');
    });

    it('已是 onXxx 形式 → 不重复加 on', () => {
        expect(registry._timingToMethodName('onCustomTiming')).toBe('onCustomTiming');
    });

    it('多词驼峰 → 各部分首字母大写', () => {
        expect(registry._timingToMethodName('afterCardDiscarded')).toBe('onAfterCardDiscarded');
        expect(registry._timingToMethodName('beforeShaResolve')).toBe('onBeforeShaResolve');
    });
});

// ==================== 11. 来源类型排序（P26 官方规则对齐） ====================
// 官方规则：同一时点、同一角色下多技能触发时，按来源类型排序
// 战法 (FORMATION) > 武将技能 (HERO) > 装备技能 (EQUIPMENT) > 其他
describe('SkillRegistry - 来源类型排序（P26 官方规则对齐）', () => {
    let registry;
    let engine;
    let player;
    beforeEach(() => {
        engine = createMockEngine();
        registry = new SkillRegistry(engine);
        player = createMockPlayer();
    });

    it('装备技能（EQUIPMENT）+ 武将技能（HERO）→ 武将先触发', async () => {
        const order = [];
        class HeroSkill extends BaseSkill {
            onTest() { order.push('hero'); }
        }
        class EquipSkill extends EquipmentSkill {
            isEquipped() { return true; }
            onTest() { order.push('equip'); }
        }
        registry.registerSkillClass({ id: 'hero_skill', source: SKILL_SOURCES.HERO, triggers: ['test'] }, HeroSkill);
        registry.registerSkillClass({ id: 'equip_skill', source: SKILL_SOURCES.EQUIPMENT, triggers: ['test'] }, EquipSkill);
        // 故意先注册装备技能（验证排序而非注册顺序）
        registry.attachToPlayer(player, ['equip_skill', 'hero_skill']);
        await registry.dispatchTiming('test', {}, player);
        expect(order).toEqual(['hero', 'equip']);
    });

    it('战法 (FORMATION) > 武将技能 (HERO) > 装备技能 (EQUIPMENT)', async () => {
        const order = [];
        class FormationSkill extends BaseSkill {
            onTest() { order.push('formation'); }
        }
        class HeroSkill extends BaseSkill {
            onTest() { order.push('hero'); }
        }
        class EquipSkill extends EquipmentSkill {
            isEquipped() { return true; }
            onTest() { order.push('equip'); }
        }
        registry.registerSkillClass({ id: 'formation_skill', source: SKILL_SOURCES.FORMATION, triggers: ['test'] }, FormationSkill);
        registry.registerSkillClass({ id: 'hero_skill', source: SKILL_SOURCES.HERO, triggers: ['test'] }, HeroSkill);
        registry.registerSkillClass({ id: 'equip_skill', source: SKILL_SOURCES.EQUIPMENT, triggers: ['test'] }, EquipSkill);
        // 故意先注册装备+武将+战法
        registry.attachToPlayer(player, ['equip_skill', 'hero_skill', 'formation_skill']);
        await registry.dispatchTiming('test', {}, player);
        expect(order).toEqual(['formation', 'hero', 'equip']);
    });

    it('同 source 内保留注册顺序（与官方规则"同来源由该角色自己决定"对齐）', async () => {
        const order = [];
        class S1 extends BaseSkill { onTest() { order.push('s1'); } }
        class S2 extends BaseSkill { onTest() { order.push('s2'); } }
        class S3 extends BaseSkill { onTest() { order.push('s3'); } }
        registry.registerSkillClass({ id: 's1', source: SKILL_SOURCES.HERO, triggers: ['test'] }, S1);
        registry.registerSkillClass({ id: 's2', source: SKILL_SOURCES.HERO, triggers: ['test'] }, S2);
        registry.registerSkillClass({ id: 's3', source: SKILL_SOURCES.HERO, triggers: ['test'] }, S3);
        registry.attachToPlayer(player, ['s1', 's3', 's2']);
        await registry.dispatchTiming('test', {}, player);
        // 同 source 内按注册顺序（addSkillToPlayer 顺序）：s1, s3, s2
        expect(order).toEqual(['s1', 's3', 's2']);
    });

    it('未注册的 source 类型应放在最后', async () => {
        const order = [];
        class OtherSkill extends BaseSkill { onTest() { order.push('other'); } }
        class HeroSkill extends BaseSkill { onTest() { order.push('hero'); } }
        registry.registerSkillClass({ id: 'other_skill', source: SKILL_SOURCES.OTHER, triggers: ['test'] }, OtherSkill);
        registry.registerSkillClass({ id: 'hero_skill', source: SKILL_SOURCES.HERO, triggers: ['test'] }, HeroSkill);
        registry.attachToPlayer(player, ['other_skill', 'hero_skill']);
        await registry.dispatchTiming('test', {}, player);
        expect(order).toEqual(['hero', 'other']);
    });

    it('_getSourcePriority 应正确返回优先级数字', () => {
        expect(registry._getSourcePriority(SKILL_SOURCES.FORMATION)).toBe(0);
        expect(registry._getSourcePriority(SKILL_SOURCES.HERO)).toBe(1);
        expect(registry._getSourcePriority(SKILL_SOURCES.EQUIPMENT)).toBe(2);
        expect(registry._getSourcePriority(SKILL_SOURCES.DELAYED_TRICK)).toBe(3);
        expect(registry._getSourcePriority(SKILL_SOURCES.MARK)).toBe(4);
        expect(registry._getSourcePriority(SKILL_SOURCES.OTHER)).toBe(5);
        expect(registry._getSourcePriority('unknown')).toBe(5);
    });
});
