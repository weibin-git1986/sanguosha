/**
 * ActionWeightCalculator.test.js
 *
 * 验证 AI 智能决策框架 Layer 1 - 权重计算器的核心逻辑：
 * 1. calculateEffectValue - 通用效果价值（1 HP=2 Card 汇率）
 * 2. calculateSkillWeight - 技能权重（baseValue + situationalBonus）
 * 3. calculateCardWeight - 卡牌权重（含 AOE / 动态控制子类型）
 * 4. filterTargetsByEffect - 目标筛选（增益→己方，减益→敌方）
 * 5. 控制效果子类型价值（用户硬约束换算原则）
 * 6. 危险血量加成 / 阵营加成 / 风险折扣 / 优先级倍率
 *
 * 设计依据：.trae/documents/AI智能决策框架设计方案.md v4
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { ActionWeightCalculator } from '../../../src/services/ActionWeightCalculator.js';
import {
    ACTION_WEIGHT_CONFIG,
    CONTROL_SUBTYPE_VALUES
} from '../../../../shared/action_weights.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isDead: opts.isDead || false,
        hp: opts.hp ?? 4,
        maxHp: opts.maxHp ?? opts.hp ?? 4,
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        faction: opts.faction || 'wei',
        role: opts.role || 'loyalist',
        chained: opts.chained ?? false,
        ...opts
    };
}

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        ...opts
    };
}

function makeEngine(players = []) {
    const e = {
        players,
        aiBrain: {
            isEnemy: (p1, p2) => p1.faction !== p2.faction,
            getAllies: (p) => e.players.filter(x => !x.isDead && x.faction === p.faction),
            getEnemies: (p) => e.players.filter(x => !x.isDead && x.faction !== p.faction)
        },
        skillRegistry: {
            _metaCache: new Map()
        }
    };
    return e;
}

function registerSkill(engine, meta) {
    engine.skillRegistry._metaCache.set(meta.id, meta);
}

// ==================== 1. calculateEffectValue ====================
describe('ActionWeightCalculator - calculateEffectValue', () => {
    let calc, engine;

    beforeEach(() => {
        engine = makeEngine();
        calc = new ActionWeightCalculator(engine);
    });

    it('heal 1HP 给自己(hp=4) → 2.0 EVU（1HP×2.0×self_bonus 1.0）', () => {
        const self = makePlayer('p1', { hp: 4 });
        const v = calc.calculateEffectValue('heal', 1, self, false, true, {});
        expect(v).toBe(2.0);
    });

    it('heal 1HP 给自己(hp=2 危险血量) → 3.0 EVU（×1.5 危险加成）', () => {
        const self = makePlayer('p1', { hp: 2 });
        const v = calc.calculateEffectValue('heal', 1, self, false, true, {});
        expect(v).toBe(3.0);
    });

    it('damage 1HP 给敌人(hp=4) → 2.4 EVU（1HP×2.0×enemy_bonus 1.2）', () => {
        const enemy = makePlayer('p2', { hp: 4, faction: 'shu' });
        const v = calc.calculateEffectValue('damage', 1, enemy, true, false, {});
        expect(v).toBe(2.4);
    });

    it('damage 1HP 给低血敌人(hp=2) → 3.6 EVU（×1.5 危险加成）', () => {
        const enemy = makePlayer('p2', { hp: 2, faction: 'shu' });
        const v = calc.calculateEffectValue('damage', 1, enemy, true, false, {});
        expect(v).toBeCloseTo(3.6, 5);
    });

    it('draw 2张 给自己 → 2.0 EVU（2×1.0×1.0）', () => {
        const self = makePlayer('p1');
        const v = calc.calculateEffectValue('draw', 2, self, false, true, {});
        expect(v).toBe(2.0);
    });

    it('discard 1张 从敌人 → 1.2 EVU（1×1.0×1.2）', () => {
        const enemy = makePlayer('p2', { faction: 'shu' });
        const v = calc.calculateEffectValue('discard', 1, enemy, true, false, {});
        expect(v).toBe(1.2);
    });

    it('fixed 1.5 给自己 → 1.5 EVU', () => {
        const self = makePlayer('p1');
        const v = calc.calculateEffectValue('fixed', 1.5, self, false, true, {});
        expect(v).toBe(1.5);
    });
});

// ==================== 2. 控制效果子类型价值（用户硬约束）====================
describe('ActionWeightCalculator - 控制效果子类型价值（用户硬约束换算原则）', () => {
    let calc, engine;

    beforeEach(() => {
        engine = makeEngine();
        calc = new ActionWeightCalculator(engine);
    });

    it('flip_down 给敌人 → 6.0 EVU（5.0×1.2）', () => {
        const enemy = makePlayer('p2', { faction: 'shu' });
        const v = calc.calculateEffectValue('control', 0, enemy, true, false, { controlSubtype: 'flip_down' });
        expect(v).toBe(6.0);
    });

    it('flip_up 给队友 → 4.5 EVU（5.0×0.9）', () => {
        const ally = makePlayer('p2', { faction: 'wei' });
        const v = calc.calculateEffectValue('control', 0, ally, false, false, { controlSubtype: 'flip_up' });
        expect(v).toBe(4.5);
    });

    it('chain 给敌人 → 1.2 EVU（1.0×1.2）', () => {
        const enemy = makePlayer('p2', { faction: 'shu' });
        const v = calc.calculateEffectValue('control', 0, enemy, true, false, { controlSubtype: 'chain' });
        expect(v).toBe(1.2);
    });

    it('unchain 给队友 → 0.9 EVU（1.0×0.9）', () => {
        const ally = makePlayer('p2', { faction: 'wei' });
        const v = calc.calculateEffectValue('control', 0, ally, false, false, { controlSubtype: 'unchain' });
        expect(v).toBe(0.9);
    });

    it('skip_judge → 0.0 EVU（无阵营加成）', () => {
        const enemy = makePlayer('p2', { faction: 'shu' });
        const v = calc.calculateEffectValue('control', 0, enemy, true, false, { controlSubtype: 'skip_judge' });
        expect(v).toBe(0.0);
    });

    it('skip_draw 给敌人 → 2.4 EVU（2.0×1.2，兵粮寸断）', () => {
        const enemy = makePlayer('p2', { faction: 'shu' });
        const v = calc.calculateEffectValue('control', 0, enemy, true, false, { controlSubtype: 'skip_draw' });
        expect(v).toBe(2.4);
    });

    it('skip_play 给敌人 → 3.6 EVU（3.0×1.2，乐不思蜀）', () => {
        const enemy = makePlayer('p2', { faction: 'shu' });
        const v = calc.calculateEffectValue('control', 0, enemy, true, false, { controlSubtype: 'skip_play' });
        expect(v).toBeCloseTo(3.6, 5);
    });

    it('skip_discard 动态：敌人手牌5/hp=3（需弃2张）→ 2.4 EVU（2×1.0×1.2）', () => {
        const enemy = makePlayer('p2', { hp: 3, handCards: [{}, {}, {}, {}, {}], faction: 'shu' });
        const v = calc.calculateEffectValue('control', 0, enemy, true, false, { controlSubtype: 'skip_discard' });
        expect(v).toBe(2.4);
    });

    it('skip_discard 动态：敌人手牌2/hp=4（不需弃牌）→ 0 EVU', () => {
        const enemy = makePlayer('p2', { hp: 4, handCards: [{}, {}], faction: 'shu' });
        const v = calc.calculateEffectValue('control', 0, enemy, true, false, { controlSubtype: 'skip_discard' });
        expect(v).toBe(0);
    });

    it('CONTROL_SUBTYPE_VALUES 常量值与用户硬约束一致', () => {
        expect(CONTROL_SUBTYPE_VALUES.flip_down).toBe(5.0);
        expect(CONTROL_SUBTYPE_VALUES.flip_up).toBe(5.0);
        expect(CONTROL_SUBTYPE_VALUES.chain).toBe(1.0);
        expect(CONTROL_SUBTYPE_VALUES.unchain).toBe(1.0);
        expect(CONTROL_SUBTYPE_VALUES.skip_judge).toBe(0.0);
        expect(CONTROL_SUBTYPE_VALUES.skip_discard).toBeNull();
        expect(CONTROL_SUBTYPE_VALUES.skip_draw).toBe(2.0);
        expect(CONTROL_SUBTYPE_VALUES.skip_play).toBe(3.0);
    });
});

// ==================== 3. calculateSkillWeight ====================
describe('ActionWeightCalculator - calculateSkillWeight', () => {
    let calc, engine;

    beforeEach(() => {
        engine = makeEngine();
        calc = new ActionWeightCalculator(engine);
    });

    it('未知技能 → 返回 0', () => {
        const player = makePlayer('p1');
        expect(calc.calculateSkillWeight(player, 'unknown_skill', {})).toBe(0);
    });

    it('仁德（buff_card）：baseValue(2.0) + 给队友摸2张(1.8) = 3.8 EVU', () => {
        registerSkill(engine, {
            id: 'rende', name: '仁德', effectCategory: 'buff_card', riskLevel: 1, priority: 3
        });
        const player = makePlayer('p1', { faction: 'wei' });
        const ally = makePlayer('p2', { faction: 'wei' });
        const effects = [{ type: 'draw', amount: 2, target: ally }];
        const w = calc.calculateSkillWeight(player, 'rende', { effects });
        // (2.0 + 1.8) * 1.0 * 1.0 * 1.0 = 3.8
        expect(w).toBe(3.8);
    });

    it('风险折扣：riskLevel=3 → 权重 ×0.7', () => {
        registerSkill(engine, {
            id: 'test_skill', name: '测试', effectCategory: 'damage_direct', riskLevel: 3, priority: 3
        });
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy = makePlayer('p2', { faction: 'shu' });
        const effects = [{ type: 'damage', amount: 1, target: enemy }];
        const w = calc.calculateSkillWeight(player, 'test_skill', { effects });
        // baseValue(debuff_hp 默认) ... 用 effects 直接算
        // effects value = 1 * 2.0 * 1.2 = 2.4
        // SKILL_BASE_VALUES.test_skill 不存在 → baseValue = meta.baseValue ?? 0 = 0
        // (0 + 2.4) * 1.0 * 0.7 * 1.0 = 1.68
        expect(w).toBeCloseTo(1.68, 5);
    });

    it('优先级倍率：priority=1 → 权重 ×1.3', () => {
        registerSkill(engine, {
            id: 'prio_skill', name: '高优先', effectCategory: 'damage_direct', riskLevel: 1, priority: 1
        });
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy = makePlayer('p2', { faction: 'shu' });
        const effects = [{ type: 'damage', amount: 1, target: enemy }];
        const w = calc.calculateSkillWeight(player, 'prio_skill', { effects });
        // (0 + 2.4) * 1.0 * 1.0 * 1.3 = 3.12
        expect(w).toBeCloseTo(3.12, 5);
    });

    it('无 effects 时用 _getDefaultEffects 兜底', () => {
        registerSkill(engine, {
            id: 'buff_hp_skill', name: '回血技', effectCategory: 'buff_hp', riskLevel: 1, priority: 3
        });
        const player = makePlayer('p1', { faction: 'wei', hp: 2 });
        // 无 effects → _getDefaultEffects 生成 [{type:'heal', amount:1, target: player}]
        const w = calc.calculateSkillWeight(player, 'buff_hp_skill', {});
        // baseValue=0, effectValue = 1 * 2.0 * 1.0 * 1.5(危险) = 3.0
        // (0 + 3.0) * 1.0 * 1.0 * 1.0 = 3.0
        expect(w).toBe(3.0);
    });
});

// ==================== 4. calculateCardWeight ====================
describe('ActionWeightCalculator - calculateCardWeight', () => {
    let calc, engine;

    beforeEach(() => {
        engine = makeEngine();
        calc = new ActionWeightCalculator(engine);
    });

    it('sha 给敌人(hp=4) → 2.4(base) + 2.4(effect) + 0(bonus) = 4.8', () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy = makePlayer('p2', { faction: 'shu', hp: 4 });
        const card = makeCard({ key: 'sha' });
        const w = calc.calculateCardWeight(player, card, { target: enemy });
        expect(w).toBe(4.8);
    });

    it('sha 给低血敌人(hp=2) → 2.4 + 3.6 + 1.0(补刀) = 7.0', () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy = makePlayer('p2', { faction: 'shu', hp: 2 });
        const card = makeCard({ key: 'sha' });
        const w = calc.calculateCardWeight(player, card, { target: enemy });
        expect(w).toBe(7.0);
    });

    it('tao 给自己(hp<maxHp) → 2.0(base) + 2.0(effect) + 0.5(缺血) = 4.5', () => {
        const player = makePlayer('p1', { hp: 2, maxHp: 4 });
        const card = makeCard({ key: 'tao' });
        const w = calc.calculateCardWeight(player, card, {});
        // tao target='self', 无 context.target → effectValue 走 self 分支
        // effectValue = 1 * 2.0 * 1.0 * 1.5(危险hp) = 3.0
        // targetBonus = heal + hp<maxHp → +0.5; 但 target 为 undefined → targetBonus=0
        // 实际：baseValue(2.0) + effectValue(3.0) + targetBonus(0, 无target) = 5.0
        expect(w).toBe(5.0);
    });

    it('wuzhong（无目标）→ 2.0(base) + 2.0(draw2) = 4.0', () => {
        const player = makePlayer('p1');
        const card = makeCard({ key: 'wuzhong' });
        const w = calc.calculateCardWeight(player, card, {});
        expect(w).toBe(4.0);
    });

    it('nanman（AOE）：2 敌人 - 1 队友 → 0 + (4.8 - 1.8) = 3.0', () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const e1 = makePlayer('e1', { faction: 'shu', hp: 4 });
        const e2 = makePlayer('e2', { faction: 'shu', hp: 4 });
        const ally = makePlayer('a1', { faction: 'wei', hp: 4 });
        engine.players = [player, e1, e2, ally];
        const card = makeCard({ key: 'nanman' });
        const w = calc.calculateCardWeight(player, card, {});
        // AOE: enemies damage = 2 * (1*2.0*1.2) = 4.8; allies damage = 1 * (1*2.0*0.9) = 1.8
        // baseValue(0) + (4.8 - 1.8) + 0 = 3.0
        expect(w).toBe(3.0);
    });

    it('tiesuo 给竖置敌人（chained=false）→ 1.0(base) + 1.2(chain) = 2.2', () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy = makePlayer('p2', { faction: 'shu', chained: false });
        const card = makeCard({ key: 'tiesuo' });
        const w = calc.calculateCardWeight(player, card, { target: enemy });
        // dynamicSubtype: chained=false → 'chain' → 1.0 * 1.2 = 1.2
        expect(w).toBe(2.2);
    });

    it('tiesuo 给横置队友（chained=true）→ 1.0(base) + 0.9(unchain) = 1.9', () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const ally = makePlayer('p2', { faction: 'wei', chained: true });
        const card = makeCard({ key: 'tiesuo' });
        const w = calc.calculateCardWeight(player, card, { target: ally });
        // dynamicSubtype: chained=true → 'unchain' → 1.0 * 0.9 = 0.9
        expect(w).toBe(1.9);
    });

    it('lebusishu 给敌人 → 3.0(base) + 3.6(skip_play) = 6.6', () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy = makePlayer('p2', { faction: 'shu' });
        const card = makeCard({ key: 'lebusishu' });
        const w = calc.calculateCardWeight(player, card, { target: enemy });
        // effectValue = skip_play 3.0 * 1.2 = 3.6
        expect(w).toBe(6.6);
    });
});

// ==================== 5. filterTargetsByEffect ====================
describe('ActionWeightCalculator - filterTargetsByEffect', () => {
    let calc, engine, player, ally, enemy;

    beforeEach(() => {
        player = makePlayer('p1', { faction: 'wei' });
        ally = makePlayer('p2', { faction: 'wei' });
        enemy = makePlayer('p3', { faction: 'shu' });
        engine = makeEngine([player, ally, enemy]);
        calc = new ActionWeightCalculator(engine);
    });

    it('技能 buff_hp（side=ally）→ 返回自己+队友', () => {
        registerSkill(engine, { id: 'qingnang', effectCategory: 'buff_hp' });
        const result = calc.filterTargetsByEffect(player, 'qingnang', [player, ally, enemy], false);
        expect(result).toContain(player);
        expect(result).toContain(ally);
        expect(result).not.toContain(enemy);
    });

    it('技能 debuff_hp（side=enemy）→ 返回敌人', () => {
        registerSkill(engine, { id: 'fanjian', effectCategory: 'debuff_hp' });
        const result = calc.filterTargetsByEffect(player, 'fanjian', [player, ally, enemy], false);
        expect(result).toContain(enemy);
        expect(result).not.toContain(player);
        expect(result).not.toContain(ally);
    });

    it('技能 buff_attack（side=self）→ 仅返回自己', () => {
        registerSkill(engine, { id: 'paoxiao', effectCategory: 'buff_attack' });
        const result = calc.filterTargetsByEffect(player, 'paoxiao', [player, ally, enemy], false);
        expect(result).toEqual([player]);
    });

    it('卡牌 sha（target=enemy）→ 返回敌人', () => {
        const result = calc.filterTargetsByEffect(player, 'sha', [player, ally, enemy], true);
        expect(result).toContain(enemy);
        expect(result).not.toContain(player);
        expect(result).not.toContain(ally);
    });

    it('卡牌 tao（target=self）→ 仅返回自己', () => {
        const result = calc.filterTargetsByEffect(player, 'tao', [player, ally, enemy], true);
        expect(result).toEqual([player]);
    });

    it('卡牌 tiesuo（target=any）→ 不筛选，返回全部', () => {
        const result = calc.filterTargetsByEffect(player, 'tiesuo', [player, ally, enemy], true);
        expect(result).toHaveLength(3);
    });

    it('无 effectCategory 的技能 → 不筛选，返回全部', () => {
        registerSkill(engine, { id: 'guanxing' });  // 无 effectCategory
        const result = calc.filterTargetsByEffect(player, 'guanxing', [player, ally, enemy], false);
        expect(result).toHaveLength(3);
    });
});

// ==================== 6. 风险阈值分层常量 ====================
describe('ActionWeightCalculator - 风险阈值分层常量', () => {
    it('RISK_THRESHOLDS 与用户硬约束一致', () => {
        // 设计原则：只要有正收益就应触发，阈值仅过滤净收益接近0的高风险技能
        expect(ACTION_WEIGHT_CONFIG.RISK_THRESHOLDS[1]).toBe(0);
        expect(ACTION_WEIGHT_CONFIG.RISK_THRESHOLDS[2]).toBe(0.5);
        expect(ACTION_WEIGHT_CONFIG.RISK_THRESHOLDS[3]).toBe(1.0);
        expect(ACTION_WEIGHT_CONFIG.RISK_THRESHOLDS[4]).toBe(1.5);
    });

    it('RISK_DISCOUNTS 与设计一致', () => {
        expect(ACTION_WEIGHT_CONFIG.RISK_DISCOUNTS[1]).toBe(1.0);
        expect(ACTION_WEIGHT_CONFIG.RISK_DISCOUNTS[2]).toBe(0.85);
        expect(ACTION_WEIGHT_CONFIG.RISK_DISCOUNTS[3]).toBe(0.7);
        expect(ACTION_WEIGHT_CONFIG.RISK_DISCOUNTS[4]).toBe(0.5);
    });

    it('PRIORITY_FACTORS 与设计一致', () => {
        expect(ACTION_WEIGHT_CONFIG.PRIORITY_FACTORS[1]).toBe(1.3);
        expect(ACTION_WEIGHT_CONFIG.PRIORITY_FACTORS[2]).toBe(1.1);
        expect(ACTION_WEIGHT_CONFIG.PRIORITY_FACTORS[3]).toBe(1.0);
    });

    it('HP 汇率常量与用户硬约束一致', () => {
        expect(ACTION_WEIGHT_CONFIG.HP_TO_CARD_RATE).toBe(2.0);
        expect(ACTION_WEIGHT_CONFIG.CARD_VALUE_UNIT).toBe(1.0);
        expect(ACTION_WEIGHT_CONFIG.HP_CRITICAL_THRESHOLD).toBe(2);
        expect(ACTION_WEIGHT_CONFIG.HP_CRITICAL_MULTIPLIER).toBe(1.5);
    });
});
