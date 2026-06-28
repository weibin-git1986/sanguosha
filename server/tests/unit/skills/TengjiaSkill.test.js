/**
 * TengjiaSkill.test.js
 *
 * 藤甲技能集成测试：
 * 1. 构造与元数据
 * 2. 普通杀无效（beforeShaResolve）
 * 3. 南蛮入侵/万箭齐发无效（beforeTargeted）
 * 4. 火焰伤害+1（onReceivingDamage）— 本次修复重点
 * 5. 青釭剑无视防具
 * 6. SkillRegistry 集成
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TengjiaSkill, TENGJIA_META } from '../../../src/skills/equipment/TengjiaSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES, SKILL_TYPES } from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead || false,
        hp: opts.hp ?? 3,
        maxHp: opts.maxHp ?? 3,
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        skills: opts.skills || [],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        flipped: opts.flipped ?? false,
        damageTaken: 0,
        hasSkill(name) { return this.skills?.includes(name); }
    };
}

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        type: opts.type || 'basic',
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        ...opts
    };
}

function makeEngine(opts = {}) {
    const players = opts.players || [];
    const e = {
        players,
        log: vi.fn(),
        emit: vi.fn(),
        sleep: vi.fn().mockResolvedValue(undefined),
        getPlayerLogName: vi.fn((p) => `[${p.name}]`),
        ignoreArmorInDamage: new Set(),
        triggerTiming: vi.fn().mockResolvedValue(undefined),
        triggerTimingSync: vi.fn(),
        // 伤害系统 mock（记录最终伤害）
        dealDamageAsync: vi.fn().mockImplementation(async (target, source, amount, type) => {
            target.hp -= amount;
            target.damageTaken += amount;
            return { success: true, remainingHp: target.hp };
        }),
        getCounterClockwiseTargets(fromPlayer) {
            return players.filter(p => p.id !== fromPlayer.id && !p.isDead);
        }
    };

    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(TENGJIA_META, TengjiaSkill);
    });

    return e;
}

function makeEngineWithTengjia(player) {
    const e = makeEngine({ players: [player] });
    e.skillRegistry.addSkillToPlayer(player, 'tengjia');
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('藤甲 (tengjia) - 构造与元数据', () => {
    it('TENGJIA_META 元数据正确', () => {
        expect(TENGJIA_META.id).toBe('tengjia');
        expect(TENGJIA_META.name).toBe('藤甲');
        expect(TENGJIA_META.source).toBe(SKILL_SOURCES.EQUIPMENT);
        expect(TENGJIA_META.triggers).toEqual(['beforeShaResolve', 'beforeTargeted', 'onReceivingDamage']);
    });

    it('TengjiaSkill 实例构造正常', () => {
        const e = makeEngine();
        const skill = new TengjiaSkill(TENGJIA_META, e);
        expect(skill.id).toBe('tengjia');
        expect(skill.triggers).toEqual(['beforeShaResolve', 'beforeTargeted', 'onReceivingDamage']);
    });

    it('isEquipped 检查 armor.key === tengjia', () => {
        const e = makeEngine();
        const skill = new TengjiaSkill(TENGJIA_META, e);
        const equipped = makePlayer('p1', { equipments: { armor: { key: 'tengjia' } } });
        const notEquipped = makePlayer('p2', { equipments: { armor: null } });
        const otherArmor = makePlayer('p3', { equipments: { armor: { key: 'bagua' } } });
        expect(skill.isEquipped(equipped)).toBe(true);
        expect(skill.isEquipped(notEquipped)).toBe(false);
        expect(skill.isEquipped(otherArmor)).toBe(false);
    });
});

// ==================== 2. 普通杀无效（beforeShaResolve） ====================
describe('藤甲 (tengjia) - 普通杀无效', () => {
    it('普通杀 → ctx.cancelled = true', () => {
        const e = makeEngine();
        const player = makePlayer('p1', { equipments: { armor: { key: 'tengjia' } } });
        e.skillRegistry.addSkillToPlayer(player, 'tengjia');

        const ctx = {
            target: player,
            attacker: makePlayer('p2'),
            card: makeCard({ key: 'sha' }),
            damageElement: 'normal',
            ignoreArmor: false,
            cancelled: false
        };
        e.skillRegistry.dispatchTiming('beforeShaResolve', ctx, player);

        expect(ctx.cancelled).toBe(true);
        expect(ctx.cancelReason).toBe('tengjia');
    });

    it('火杀 → 不取消（藤甲不防火杀）', () => {
        const e = makeEngine();
        const player = makePlayer('p1', { equipments: { armor: { key: 'tengjia' } } });
        e.skillRegistry.addSkillToPlayer(player, 'tengjia');

        const ctx = {
            target: player,
            attacker: makePlayer('p2'),
            card: makeCard({ key: 'huosha' }),
            damageElement: 'fire',
            ignoreArmor: false,
            cancelled: false
        };
        e.skillRegistry.dispatchTiming('beforeShaResolve', ctx, player);

        expect(ctx.cancelled).toBe(false);
    });
});

// ==================== 3. AOE 无效（beforeTargeted） ====================
describe('藤甲 (tengjia) - 南蛮入侵/万箭齐发无效', () => {
    it('南蛮入侵 → ctx.cancelled = true', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { equipments: { armor: { key: 'tengjia' } } });
        e.skillRegistry.addSkillToPlayer(player, 'tengjia');

        const ctx = {
            source: makePlayer('p2'),
            target: player,
            cardKey: 'nanman',
            card: makeCard({ key: 'nanman', type: 'trick' }),
            cancelled: false
        };
        await e.skillRegistry.dispatchTiming('beforeTargeted', ctx, player);

        expect(ctx.cancelled).toBe(true);
        expect(ctx.cancelReason).toBe('tengjia');
    });

    it('万箭齐发 → ctx.cancelled = true', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { equipments: { armor: { key: 'tengjia' } } });
        e.skillRegistry.addSkillToPlayer(player, 'tengjia');

        const ctx = {
            source: makePlayer('p2'),
            target: player,
            cardKey: 'wanjian',
            card: makeCard({ key: 'wanjian', type: 'trick' }),
            cancelled: false
        };
        await e.skillRegistry.dispatchTiming('beforeTargeted', ctx, player);

        expect(ctx.cancelled).toBe(true);
    });

    it('非 AOE 卡牌 → 不取消', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { equipments: { armor: { key: 'tengjia' } } });
        e.skillRegistry.addSkillToPlayer(player, 'tengjia');

        const ctx = {
            source: makePlayer('p2'),
            target: player,
            cardKey: 'guohe',
            card: makeCard({ key: 'guohe', type: 'trick' }),
            cancelled: false
        };
        await e.skillRegistry.dispatchTiming('beforeTargeted', ctx, player);

        expect(ctx.cancelled).toBe(false);
    });
});

// ==================== 4. 火焰伤害+1（onReceivingDamage）— 修复重点 ====================
describe('藤甲 (tengjia) - 火焰伤害+1（修复重点）', () => {
    it('火焰伤害 → amount+1', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { hp: 5, equipments: { armor: { key: 'tengjia' } } });
        e.skillRegistry.addSkillToPlayer(player, 'tengjia');

        const ctx = {
            target: player,
            source: makePlayer('p2'),
            amount: 1,
            type: 'fire',
            card: makeCard({ key: 'huosha' })
        };
        await e.skillRegistry.dispatchTiming('onReceivingDamage', ctx, player);

        expect(ctx.amount).toBe(2);  // 1 + 1 = 2
    });

    it('普通伤害 → amount 不变', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { hp: 5, equipments: { armor: { key: 'tengjia' } } });
        e.skillRegistry.addSkillToPlayer(player, 'tengjia');

        const ctx = {
            target: player,
            source: makePlayer('p2'),
            amount: 1,
            type: 'normal',
            card: makeCard({ key: 'sha' })
        };
        await e.skillRegistry.dispatchTiming('onReceivingDamage', ctx, player);

        expect(ctx.amount).toBe(1);  // 不变
    });

    it('雷电伤害 → amount 不变', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { hp: 5, equipments: { armor: { key: 'tengjia' } } });
        e.skillRegistry.addSkillToPlayer(player, 'tengjia');

        const ctx = {
            target: player,
            source: makePlayer('p2'),
            amount: 1,
            type: 'thunder',
            card: makeCard({ key: 'leisha' })
        };
        await e.skillRegistry.dispatchTiming('onReceivingDamage', ctx, player);

        expect(ctx.amount).toBe(1);  // 不变
    });

    it('未装备藤甲 → amount 不变', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { hp: 5, equipments: { armor: null } });
        // 不 addSkillToPlayer

        const ctx = {
            target: player,
            source: makePlayer('p2'),
            amount: 1,
            type: 'fire',
            card: makeCard({ key: 'huosha' })
        };
        await e.skillRegistry.dispatchTiming('onReceivingDamage', ctx, player);

        expect(ctx.amount).toBe(1);  // 不变
    });

    it('青釭剑无视防具 → amount 不变', async () => {
        const e = makeEngine();
        const attacker = makePlayer('p2');
        const player = makePlayer('p1', { hp: 5, equipments: { armor: { key: 'tengjia' } } });
        e.skillRegistry.addSkillToPlayer(player, 'tengjia');
        // 模拟青釭剑：ignoreArmorInDamage 含 attacker.id
        e.ignoreArmorInDamage.add(attacker.id);

        const ctx = {
            target: player,
            source: attacker,
            amount: 1,
            type: 'fire',
            card: makeCard({ key: 'huosha' })
        };
        await e.skillRegistry.dispatchTiming('onReceivingDamage', ctx, player);

        expect(ctx.amount).toBe(1);  // 青釭剑无视防具，不变
    });

    it('火焰伤害+1 后 DamageSystem 读取修改后的 amount', async () => {
        // 模拟 DamageSystem.dealDamageAsync 的关键流程
        const e = makeEngine();
        const attacker = makePlayer('p2');
        const player = makePlayer('p1', { hp: 5, equipments: { armor: { key: 'tengjia' } } });
        e.players.push(attacker, player);
        e.skillRegistry.addSkillToPlayer(player, 'tengjia');

        // 模拟 dealDamageAsync 内部流程
        let amount = 1;
        const type = 'fire';

        // onReceivingDamage 装备视角（复刻 DamageSystem.js:60-67）
        const equipCtx = { target: player, source: attacker, amount, type, card: makeCard({ key: 'huosha' }), skillType: 'equip' };
        await e.skillRegistry.dispatchTiming('onReceivingDamage', equipCtx, player);
        amount = equipCtx.amount;  // 同步回局部变量

        expect(amount).toBe(2);  // 火伤+1
    });
});

// ==================== 5. SkillRegistry 集成 ====================
describe('藤甲 (tengjia) - SkillRegistry 集成', () => {
    it('addSkillToPlayer + hasPlayerSkill', () => {
        const e = makeEngine();
        const player = makePlayer('p1', { equipments: { armor: { key: 'tengjia' } } });
        e.skillRegistry.addSkillToPlayer(player, 'tengjia');
        expect(e.skillRegistry.hasPlayerSkill(player, 'tengjia')).toBe(true);
    });

    it('未装备藤甲时 dispatchTiming 不触发', async () => {
        const e = makeEngine();
        const player = makePlayer('p1', { equipments: { armor: null } });
        e.skillRegistry.addSkillToPlayer(player, 'tengjia');

        const ctx = {
            target: player,
            source: makePlayer('p2'),
            cardKey: 'nanman',
            cancelled: false
        };
        await e.skillRegistry.dispatchTiming('beforeTargeted', ctx, player);

        // isEquipped 返回 false → dispatchTiming 跳过
        expect(ctx.cancelled).toBe(false);
    });
});
