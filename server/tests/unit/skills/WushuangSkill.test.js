/**
 * WushuangSkill.test.js
 *
 * 第 24 批（2026-06-12）：无双测试覆盖
 *
 * 官方规则：
 * - 锁定技，你使用【杀】时，目标需使用两张【闪】才能抵消
 * - 与你【决斗】的角色每次需打出两张【杀】
 *
 * 测试重点：
 * 1. WUSHUANG_META 元数据正确性
 * 2. getRequiredShanCountForSha = 2（杀场景无双生效）
 * 3. getRequiredShaCountForJuedou = 2（决斗场景无双生效）
 * 4. BaseSkill 默认实现 = 1（无无双技能时标准）
 * 5. SkillRegistry.getRequiredShaCountForSha/Juedou 聚合 max
 * 6. 死亡用户返回 1（边界 case）
 * 7. aiShouldActivate 永远 true（锁定技）
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WushuangSkill, WUSHUANG_META } from '../../../src/skills/skills/WushuangSkill.js';
import { BaseSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

// ==================== Mock 辅助 ====================
function createMockPlayer(id, options = {}) {
    return {
        id,
        isDead: options.isDead || false,
        skills: [],
        skillInstances: new Map()
    };
}

function createMockCard(name = 'sha') {
    return { name, key: name };
}

function createMockEngine() {
    return {
        players: [],
        skillUsedInGame: new Set()
    };
}

// ==================== 测试 ====================
describe('WushuangSkill', () => {
    let engine;
    let user;
    let target;

    beforeEach(() => {
        engine = createMockEngine();
        user = createMockPlayer('p1');
        target = createMockPlayer('p2');
    });

    describe('WUSHUANG_META 元数据', () => {
        it('id 和中文名正确', () => {
            expect(WUSHUANG_META.id).toBe('wushuang');
            expect(WUSHUANG_META.name).toBe('无双');
        });

        it('源为 HERO 武将技能', () => {
            expect(WUSHUANG_META.source).toBe(SKILL_SOURCES.HERO);
        });

        it('类型为 LOCKED 锁定技', () => {
            expect(WUSHUANG_META.type).toBe('locked');
            expect(WUSHUANG_META.behavior).toBe(SKILL_BEHAVIORS.PASSIVE);
        });

        it('triggers 包含 beforeTargeted（被决斗指定时亮将）', () => {
            // 2026-07-16 修正：无双改为主动亮将，增加 beforeTargeted 时点
            expect(WUSHUANG_META.triggers).toEqual(['beforeTargeted']);
        });

        it('revealBehavior 为 prompt（主动亮将）', () => {
            // 2026-07-16 修正：无双改为主动亮将（shouldRevealForCardUse + onBeforeTargeted）
            expect(WUSHUANG_META.revealBehavior).toBe('prompt');
        });

        it('description 包含两条规则', () => {
            expect(WUSHUANG_META.description).toContain('两张【闪】');
            expect(WUSHUANG_META.description).toContain('两张【杀】');
        });
    });

    describe('WushuangSkill 类', () => {
        it('extends LockedSkill（行为验证：behavior=PASSIVE）', () => {
            const skill = new WushuangSkill(WUSHUANG_META, engine);
            expect(skill.behavior).toBe(SKILL_BEHAVIORS.PASSIVE);
        });

        it('aiShouldActivate 永远 true（锁定技）', () => {
            const skill = new WushuangSkill(WUSHUANG_META, engine);
            expect(skill.aiShouldActivate(user, {}).activate).toBe(true);
            expect(skill.aiShouldActivate(target, {}).activate).toBe(true);
        });

        it('meta 锁定技→aiShouldActivate 返回 reason=locked（LockedSkill 重写）', () => {
            const skill = new WushuangSkill(WUSHUANG_META, engine);
            const result = skill.aiShouldActivate(user, {});
            expect(result.reason).toBe('locked');
        });
    });

    describe('getRequiredShanCountForSha（无双·杀场景）', () => {
        it('无双用户使用【杀】→ 目标需 2 张闪', () => {
            const skill = new WushuangSkill(WUSHUANG_META, engine);
            const card = createMockCard('sha');
            const count = skill.getRequiredShanCountForSha(user, target, card, {});
            expect(count).toBe(2);
        });

        it('无双用户已死亡 → 返回 1（不生效）', () => {
            const skill = new WushuangSkill(WUSHUANG_META, engine);
            const deadUser = createMockPlayer('p1', { isDead: true });
            const card = createMockCard('sha');
            const count = skill.getRequiredShanCountForSha(deadUser, target, card, {});
            expect(count).toBe(1);
        });

        it('无卡牌时也能返回 2（无双独立于卡牌）', () => {
            const skill = new WushuangSkill(WUSHUANG_META, engine);
            const count = skill.getRequiredShanCountForSha(user, target, null, {});
            expect(count).toBe(2);
        });
    });

    describe('getRequiredShaCountForJuedou（无双·决斗场景）', () => {
        it('无双为 attacker → defender 需 2 张杀', () => {
            const skill = new WushuangSkill(WUSHUANG_META, engine);
            const card = createMockCard('juedou');
            const count = skill.getRequiredShaCountForJuedou(user, target, card, {});
            expect(count).toBe(2);
        });

        it('无双为 defender → attacker 需 2 张杀（无双对自己决斗也生效）', () => {
            const skill = new WushuangSkill(WUSHUANG_META, engine);
            const card = createMockCard('juedou');
            const count = skill.getRequiredShaCountForJuedou(target, user, card, {});
            expect(count).toBe(2);
        });

        it('无双双方都无 → 默认 1', () => {
            const baseSkill = new BaseSkill({ id: 'dummy', name: '假' }, engine);
            const card = createMockCard('juedou');
            const count = baseSkill.getRequiredShaCountForJuedou(user, target, card, {});
            expect(count).toBe(1);
        });

        it('无双 attacker 已死亡 → 返回 1', () => {
            const skill = new WushuangSkill(WUSHUANG_META, engine);
            const deadUser = createMockPlayer('p1', { isDead: true });
            const card = createMockCard('juedou');
            const count = skill.getRequiredShaCountForJuedou(deadUser, target, card, {});
            expect(count).toBe(1);
        });

        it('无双 defender 已死亡 → 返回 1（不生效，第 24 批修复）', () => {
            const skill = new WushuangSkill(WUSHUANG_META, engine);
            const deadDefender = createMockPlayer('p2', { isDead: true });
            const card = createMockCard('juedou');
            const count = skill.getRequiredShaCountForJuedou(user, deadDefender, card, {});
            expect(count).toBe(1);
        });
    });

    describe('BaseSkill 默认实现', () => {
        it('默认 getRequiredShanCountForSha = 1（无双默认未装备）', () => {
            const baseSkill = new BaseSkill({ id: 'dummy', name: '假' }, engine);
            const count = baseSkill.getRequiredShanCountForSha(user, target, createMockCard('sha'), {});
            expect(count).toBe(1);
        });

        it('默认 getRequiredShaCountForJuedou = 1（无双默认未装备）', () => {
            const baseSkill = new BaseSkill({ id: 'dummy', name: '假' }, engine);
            const count = baseSkill.getRequiredShaCountForJuedou(user, target, createMockCard('juedou'), {});
            expect(count).toBe(1);
        });
    });

    describe('SkillRegistry 聚合（getRequiredShaCountForSha/Juedou）', () => {
        // 直接 import SkillRegistry 但用 mock 的 _playerSkills
        it('无双在场 → 杀需要 2 张闪', async () => {
            const { SkillRegistry } = await import('../../../src/skills/SkillRegistry.js');
            const registry = new SkillRegistry(engine);
            // 模拟注册 WushuangSkill 到 user
            const wushuang = new WushuangSkill(WUSHUANG_META, engine);
            const instanceMap = new Map();
            instanceMap.set('wushuang', wushuang);
            registry._playerSkills.set(user.id, instanceMap);

            const count = registry.getRequiredShanCountForSha(user, target, createMockCard('sha'), {});
            expect(count).toBe(2);
        });

        it('无双不在场 → 杀需要 1 张闪', async () => {
            const { SkillRegistry } = await import('../../../src/skills/SkillRegistry.js');
            const registry = new SkillRegistry(engine);
            // user 没有任何技能
            const count = registry.getRequiredShanCountForSha(user, target, createMockCard('sha'), {});
            expect(count).toBe(1);
        });

        it('无双为 attacker → 决斗 defender 需要 2 张杀', async () => {
            const { SkillRegistry } = await import('../../../src/skills/SkillRegistry.js');
            const registry = new SkillRegistry(engine);
            const wushuang = new WushuangSkill(WUSHUANG_META, engine);
            const instanceMap = new Map();
            instanceMap.set('wushuang', wushuang);
            registry._playerSkills.set(user.id, instanceMap);

            const count = registry.getRequiredShaCountForJuedou(user, target, createMockCard('juedou'), {});
            expect(count).toBe(2);
        });

        it('无双为 defender → 决斗 attacker 也需要 2 张杀', async () => {
            const { SkillRegistry } = await import('../../../src/skills/SkillRegistry.js');
            const registry = new SkillRegistry(engine);
            const wushuang = new WushuangSkill(WUSHUANG_META, engine);
            const instanceMap = new Map();
            instanceMap.set('wushuang', wushuang);
            registry._playerSkills.set(target.id, instanceMap);

            const count = registry.getRequiredShaCountForJuedou(user, target, createMockCard('juedou'), {});
            expect(count).toBe(2);
        });

        it('双方都无双 → 仍取 max = 2', async () => {
            const { SkillRegistry } = await import('../../../src/skills/SkillRegistry.js');
            const registry = new SkillRegistry(engine);
            const w1 = new WushuangSkill(WUSHUANG_META, engine);
            const w2 = new WushuangSkill(WUSHUANG_META, engine);
            registry._playerSkills.set(user.id, new Map([['wushuang', w1]]));
            registry._playerSkills.set(target.id, new Map([['wushuang', w2]]));

            const count = registry.getRequiredShaCountForJuedou(user, target, createMockCard('juedou'), {});
            expect(count).toBe(2);
        });
    });
});
