/**
 * ActionWeightCalculator - 动作权重计算器（Layer 1）
 *
 * 设计依据：.trae/documents/AI智能决策框架设计方案.md v4
 *
 * 职责：
 * 1. 计算技能权重（calculateSkillWeight）
 * 2. 计算卡牌权重（calculateCardWeight）
 * 3. 通用效果价值计算（calculateEffectValue，按 1 HP=2 Card 汇率）
 * 4. 目标筛选器（filterTargetsByEffect，增益→己方，减益→敌方）
 * 5. 控制效果子类型价值（按 CONTROL_SUBTYPE_VALUES）
 *
 * 权重单位：EVU（Effect Value Unit）
 *   - 1 Card = 1.0 EVU
 *   - 1 HP   = 2.0 EVU
 *
 * 纯计算，无副作用。复用 AIBrain.isEnemy/getAllies/getEnemies 做阵营判定。
 */

import {
    ACTION_WEIGHT_CONFIG,
    CONTROL_SUBTYPE_VALUES,
    EFFECT_CATEGORY_REGISTRY,
    CARD_EFFECT_MAP,
    SKILL_BASE_VALUES
} from '../../../shared/action_weights.js';

export class ActionWeightCalculator {
    /**
     * @param {object} gameEngine - GameEngine 引用
     */
    constructor(gameEngine) {
        this.engine = gameEngine;
    }

    // ==================== 技能权重 ====================

    /**
     * 计算技能对玩家的总权重
     * @param {Player} player - AI 玩家
     * @param {string} skillId - 技能 ID
     * @param {object} context - 决策上下文（含 effects/target/amount 等）
     * @returns {number} 权重分数（EVU，越高越优先）
     */
    calculateSkillWeight(player, skillId, context = {}) {
        const meta = this._getSkillMeta(skillId);
        if (!meta) return 0;

        const cfg = ACTION_WEIGHT_CONFIG;
        // baseValue 优先从 SKILL_BASE_VALUES 取（新尺度），fallback 到 meta
        const baseValue = SKILL_BASE_VALUES[skillId] ?? meta.baseValue ?? 0;

        // 多目标多效果计算（v4 核心：支持仁德等复杂技能）
        const effects = context.effects || this._getDefaultEffects(player, meta, context);
        const situationalBonus = this._calculateEffectsValue(player, effects, context);

        const identityMult = this._getIdentityMultiplier(meta, player);
        const riskFactor = cfg.RISK_DISCOUNTS[meta.riskLevel || 1] ?? 1.0;
        const priorityFactor = cfg.PRIORITY_FACTORS[meta.priority || 3] ?? 1.0;

        return (baseValue + situationalBonus) * identityMult * riskFactor * priorityFactor;
    }

    // ==================== 卡牌权重 ====================

    /**
     * 计算卡牌权重
     * @param {Player} player - AI 玩家
     * @param {object} card - 卡牌对象（含 key/id）
     * @param {object} context - 决策上下文（含 target）
     * @returns {number} 权重分数（EVU）
     */
    calculateCardWeight(player, card, context = {}) {
        const cfg = ACTION_WEIGHT_CONFIG;
        const cardEffect = CARD_EFFECT_MAP[card.key] || {
            baseValue: 1.0, effectType: 'fixed', fixedValue: 1.0, target: 'any'
        };
        const baseValue = cardEffect.baseValue;

        let effectValue = 0;
        const target = context.target;

        if (cardEffect.isAoe) {
            // AOE：累加所有敌人效果 - 累加所有友军损失
            effectValue = this._calculateAoeValue(player, cardEffect);
        } else if (cardEffect.target === 'self') {
            effectValue = this.calculateEffectValue(
                cardEffect.effectType, cardEffect.amount || cardEffect.fixedValue,
                player, false, true, { controlSubtype: cardEffect.controlSubtype }
            );
        } else if (cardEffect.target === 'enemy' && target) {
            effectValue = this.calculateEffectValue(
                cardEffect.effectType, cardEffect.amount || cardEffect.fixedValue,
                target, true, false, { controlSubtype: cardEffect.controlSubtype }
            );
        } else if (cardEffect.target === 'any' && target) {
            // 铁索连环等：目标可能是敌人也可能是队友
            const isEnemy = this.engine.aiBrain.isEnemy(player, target);
            const isSelf = target.id === player.id;
            effectValue = this.calculateEffectValue(
                cardEffect.effectType, cardEffect.amount || cardEffect.fixedValue,
                target, isEnemy, isSelf,
                { controlSubtype: this._resolveDynamicSubtype(cardEffect, target) }
            );
        }

        const targetBonus = target ? this._getTargetBonus(player, target, cardEffect) : 0;
        return baseValue + effectValue + targetBonus;
    }

    // ==================== 通用效果价值计算 ====================

    /**
     * 计算单个效果的价值（按 1 HP=2 Card 汇率）
     * @param {string} effectType - 'heal'/'damage'/'draw'/'discard'/'control'/'fixed'
     * @param {number} amount - 数量
     * @param {Player} target - 目标
     * @param {boolean} isEnemy - 是否对敌人
     * @param {boolean} isSelf - 是否对自己
     * @param {object} context - 含 controlSubtype（控制类专用）
     * @returns {number} 效果价值（EVU）
     */
    calculateEffectValue(effectType, amount, target, isEnemy, isSelf, context = {}) {
        const cfg = ACTION_WEIGHT_CONFIG;
        let value = 0;
        const sideBonus = isSelf ? cfg.SELF_EFFECT_BONUS
                        : (isEnemy ? cfg.ENEMY_DEBUFF_BONUS : cfg.ALLY_BUFF_BONUS);

        switch (effectType) {
            case 'heal':
                // 治疗：1 HP = 2.0 EVU
                value = amount * cfg.HP_TO_CARD_RATE * sideBonus;
                if (target && target.hp <= cfg.HP_CRITICAL_THRESHOLD) {
                    value *= cfg.HP_CRITICAL_MULTIPLIER;
                }
                break;

            case 'damage':
                // 伤害：1 HP = 2.0 EVU
                value = amount * cfg.HP_TO_CARD_RATE * sideBonus;
                if (target && target.hp <= cfg.HP_CRITICAL_THRESHOLD) {
                    value *= cfg.HP_CRITICAL_MULTIPLIER;
                }
                break;

            case 'draw':
                // 摸牌：1 Card = 1.0 EVU
                value = amount * cfg.CARD_VALUE_UNIT * sideBonus;
                break;

            case 'discard':
                // 弃牌：1 Card = 1.0 EVU
                value = amount * cfg.CARD_VALUE_UNIT * sideBonus;
                break;

            case 'control':
                // 控制效果：按 controlSubtype 细分（v4 用户硬约束）
                value = this._calculateControlValue(
                    context.controlSubtype, target, sideBonus, context
                );
                break;

            case 'fixed':
                // 固定估值
                value = amount * cfg.CARD_VALUE_UNIT * sideBonus;
                break;
        }
        return value;
    }

    // ==================== 目标筛选器 ====================

    /**
     * 按 effectCategory 筛选目标（增益→己方，减益→敌方）
     * @param {Player} player - AI 玩家
     * @param {string} actionId - 技能 ID 或卡牌 key
     * @param {Player[]} candidates - 候选目标列表
     * @param {boolean} isCard - true=卡牌，false=技能
     * @returns {Player[]} 筛选后的目标列表
     */
    filterTargetsByEffect(player, actionId, candidates, isCard = false) {
        if (isCard) {
            return this._filterCardTargets(player, actionId, candidates);
        }
        return this._filterSkillTargets(player, actionId, candidates);
    }

    _filterSkillTargets(player, skillId, candidates) {
        const meta = this._getSkillMeta(skillId);
        if (!meta || !meta.effectCategory) return candidates;
        const registry = EFFECT_CATEGORY_REGISTRY[meta.effectCategory];
        if (!registry) return candidates;
        return this._filterBySide(player, candidates, registry.side);
    }

    _filterCardTargets(player, cardKey, candidates) {
        const cardEffect = CARD_EFFECT_MAP[cardKey];
        if (!cardEffect) return candidates;
        const target = cardEffect.target;
        if (target === 'self') {
            return candidates.filter(t => t.id === player.id);
        }
        if (target === 'enemy' || target === 'all_enemies') {
            return candidates.filter(t => this.engine.aiBrain.isEnemy(player, t));
        }
        if (target === 'all_allies') {
            return candidates.filter(t =>
                t.id === player.id || !this.engine.aiBrain.isEnemy(player, t)
            );
        }
        return candidates; // 'all' / 'any' 不筛选
    }

    _filterBySide(player, candidates, side) {
        switch (side) {
            case 'self':
                return candidates.filter(t => t.id === player.id);
            case 'ally':
                return candidates.filter(t =>
                    t.id === player.id || !this.engine.aiBrain.isEnemy(player, t)
                );
            case 'enemy':
                return candidates.filter(t => this.engine.aiBrain.isEnemy(player, t));
            default: // 'any'
                return candidates;
        }
    }

    // ==================== 内部方法 ====================

    /**
     * 多效果累加（v4 核心：支持仁德等复杂技能）
     */
    _calculateEffectsValue(player, effects, context) {
        let total = 0;
        for (const eff of effects) {
            const isSelf = eff.target?.id === player.id;
            const isEnemy = !isSelf && eff.target && this.engine.aiBrain.isEnemy(player, eff.target);
            total += this.calculateEffectValue(
                eff.type, eff.amount || 0, eff.target, isEnemy, isSelf,
                { controlSubtype: eff.controlSubtype }
            );
        }
        return total;
    }

    /**
     * 控制效果价值计算（按 controlSubtype 细分）
     * 用户硬约束换算原则：
     *   - flip_down/flip_up: 5.0 EVU（失去/获得摸牌+出牌）
     *   - chain/unchain: 1.0 EVU（传导不确定性）
     *   - skip_judge: 0.0 EVU
     *   - skip_discard: 动态=需弃牌数×1.0
     *   - skip_draw: 2.0 EVU
     *   - skip_play: 3.0 EVU
     */
    _calculateControlValue(subtype, target, sideBonus, context) {
        switch (subtype) {
            case 'flip_down':
                return CONTROL_SUBTYPE_VALUES.flip_down * sideBonus;
            case 'flip_up':
                return CONTROL_SUBTYPE_VALUES.flip_up * sideBonus;
            case 'chain':
                return CONTROL_SUBTYPE_VALUES.chain * sideBonus;
            case 'unchain':
                return CONTROL_SUBTYPE_VALUES.unchain * sideBonus;
            case 'skip_judge':
                return CONTROL_SUBTYPE_VALUES.skip_judge;
            case 'skip_discard': {
                // 动态：需弃牌数 × 1.0
                const discardCount = context.discardCount || this._getExpectedDiscardCount(target);
                return discardCount * 1.0 * sideBonus;
            }
            case 'skip_draw':
                return CONTROL_SUBTYPE_VALUES.skip_draw * sideBonus;
            case 'skip_play':
                return CONTROL_SUBTYPE_VALUES.skip_play * sideBonus;
            default:
                // 通用控制：默认按 skip_play 算
                return CONTROL_SUBTYPE_VALUES.skip_play * sideBonus;
        }
    }

    /**
     * 估算玩家需弃牌数 = 手牌数 - 体力值（若为正）
     */
    _getExpectedDiscardCount(player) {
        if (!player) return 0;
        const excess = (player.handCards?.length || 0) - player.hp;
        return Math.max(0, excess);
    }

    /**
     * AOE 效果价值计算
     *
     * 区分有益/有害效果（修复语义反转 bug）：
     * - 有害效果（damage）：敌人受伤=正收益(+)，友军受伤=负收益(-)，发动者自己不受影响（AOE 伤害不含自己）
     * - 有益效果（heal/draw）：友军获益=正收益(+)，自己获益=正收益(+)，敌人获益=负收益(-)
     *   （五谷丰登/桃园结义包含发动者自己）
     */
    _calculateAoeValue(player, cardEffect) {
        const aiBrain = this.engine.aiBrain;
        const enemies = aiBrain ? aiBrain.getEnemies(player) : [];
        const allies = aiBrain ? aiBrain.getAllies(player).filter(a => a.id !== player.id) : [];

        // 判断效果是有益还是有害
        const isBeneficial = ['heal', 'draw', 'buff'].includes(cardEffect.effectType);

        let value = 0;
        if (isBeneficial) {
            // 有益效果（五谷/桃园）：友军+、自己+、敌人-
            for (const a of allies) {
                value += this.calculateEffectValue(
                    cardEffect.effectType, cardEffect.amount, a, false, false,
                    { controlSubtype: cardEffect.controlSubtype }
                );
            }
            // 发动者自己也受益
            value += this.calculateEffectValue(
                cardEffect.effectType, cardEffect.amount, player, false, true,
                { controlSubtype: cardEffect.controlSubtype }
            );
            for (const e of enemies) {
                value -= this.calculateEffectValue(
                    cardEffect.effectType, cardEffect.amount, e, true, false,
                    { controlSubtype: cardEffect.controlSubtype }
                );
            }
        } else {
            // 有害效果（南蛮/万箭）：敌人+、友军-、自己不受影响
            for (const e of enemies) {
                value += this.calculateEffectValue(
                    cardEffect.effectType, cardEffect.amount, e, true, false,
                    { controlSubtype: cardEffect.controlSubtype }
                );
            }
            for (const a of allies) {
                value -= this.calculateEffectValue(
                    cardEffect.effectType, cardEffect.amount, a, false, false,
                    { controlSubtype: cardEffect.controlSubtype }
                );
            }
        }
        return value;
    }

    /**
     * 目标情境加成
     */
    _getTargetBonus(player, target, cardEffect) {
        let bonus = 0;
        if (cardEffect.effectType === 'damage') {
            // 敌人低血补刀加成
            if (target.hp <= 2) bonus += 1.0;
            if (target.hp <= 1) bonus += 2.0;
        }
        if (cardEffect.effectType === 'heal') {
            // 队友缺血治疗加成
            if (target.hp < target.maxHp) bonus += 0.5;
        }
        return bonus;
    }

    /**
     * 解析动态控制子类型（铁索连环：竖置→chain，横置→unchain）
     */
    _resolveDynamicSubtype(cardEffect, target) {
        if (!cardEffect.dynamicSubtype) return cardEffect.controlSubtype;
        if (cardEffect.effectType === 'control') {
            return target.chained ? 'unchain' : 'chain';
        }
        return cardEffect.controlSubtype;
    }

    /**
     * 默认效果列表（根据 effectCategory 生成单效果）
     */
    _getDefaultEffects(player, meta, context) {
        const registry = EFFECT_CATEGORY_REGISTRY[meta.effectCategory];
        if (!registry) return [];
        const target = context.target || player;
        const amount = context.amount || this._getDefaultAmount(meta);
        const effects = [{
            type: registry.effectType,
            amount: amount,
            target: target
        }];
        // 控制类附加 controlSubtype（默认 skip_play）
        if (registry.effectType === 'control') {
            effects[0].controlSubtype = context.controlSubtype || 'skip_play';
        }
        // 固定估值类
        if (registry.effectType === 'fixed' && registry.fixedValue !== undefined) {
            effects[0].amount = registry.fixedValue;
        }
        return effects;
    }

    _getDefaultAmount(meta) {
        const defaults = {
            buff_hp: 1, debuff_hp: 1, damage_direct: 1, damage_aoe: 1,
            damage_elemental: 1, buff_card: 2, debuff_card: 1,
            buff_attack: 1, buff_defense: 1, buff_special: 1,
            debuff_action: 1, debuff_control: 1, neutral_utility: 1
        };
        return defaults[meta.effectCategory] || 1;
    }

    _getIdentityMultiplier(meta, player) {
        const mults = meta.identityMultipliers;
        if (!mults || !player.role) return 1.0;
        return mults[player.role] ?? 1.0;
    }

    /**
     * 获取技能元数据（从 SkillRegistry 缓存）
     */
    _getSkillMeta(skillId) {
        return this.engine.skillRegistry?._metaCache?.get(skillId) || null;
    }
}

export { ACTION_WEIGHT_CONFIG, CONTROL_SUBTYPE_VALUES, EFFECT_CATEGORY_REGISTRY, CARD_EFFECT_MAP, SKILL_BASE_VALUES };
