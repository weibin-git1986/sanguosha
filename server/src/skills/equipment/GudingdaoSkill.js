/**
 * GudingdaoSkill - 古锭刀（武器装备技能）
 *
 * 技能描述：装备后，若目标角色没有手牌，你对其造成的【杀】伤害+1。
 * 技能类型：装备技能（被动，伤害加成型）
 * 触发时点：onCausingDamage（造成伤害时点 — 由 DamageSystem 触发）
 *
 * 设计说明（P25 装备技能类化迁移 — 批次 1）：
 * - 完美复刻 DamageSystem.dealDamageAsync 中的古锭刀分支 (DamageSystem.js:47-52)
 *   旧实现：
 *     if (source.equipments.weapon && source.equipments.weapon.key === 'gudingdao') {
 *         if (target && target.handCards && target.handCards.length === 0) {
 *             amount += 1;
 *             e.log(...);
 *         }
 *     }
 * - 通过 EquipmentSkill.isEquipped() 自动过滤
 * - attacker 视角 dispatch（攻击者装备古锭刀 → 自己造成的伤害 +1）
 *
 * 官方规则：
 * - 古锭刀：装备后，对没手牌的角色使用【杀】造成伤害时，伤害+1
 * - "没手牌"= 0 张手牌（不是 ≤1 张）
 * - 仅【杀】造成的伤害（其他伤害源不触发，本类通过 ctx.card?.key === 'sha' 过滤）
 * - 火杀/雷杀/冰杀等元素杀也算【杀】（关键判断是 cardKey 而非 element）
 *
 * 时点设计：
 * - onCausingDamage 时点（已存在，DamageSystem.dealDamageAsync 触发）
 * - ctx = { source, target, amount, type, card, skillType, ... }
 * - 古锭刀命中 → ctx.amount += 1
 *   - 注意：本时点目前是同步触发，amount 是局部变量，需要 dispatch 后再读取
 *   - DamageSystem 的实现是 await this.triggerTiming('onCausingDamage', ctx) + 后续访问 ctx.amount
 *   - 已通过 ctx 引用传递实现，dispatch 内部修改 amount 会被外面读到
 *
 * AI 决策：装备技能，自动触发，无需 aiShouldActivate
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - DamageSystem.dealDamageAsync 中的古锭刀分支（已在 P25 批次 1 迁移完成）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS, SHA_KEYS } from '../BaseSkill.js';

export class GudingdaoSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['onCausingDamage']
        }, engine);
    }

    /**
     * 检查玩家是否装备古锭刀
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.weapon &&
            player.equipments.weapon.key === 'gudingdao'
        );
    }

    /**
     * onCausingDamage 时点：装备古锭刀 → 对无手牌目标使用【杀】伤害+1
     * @param {object} ctx - onCausingDamage 上下文
     *   关键字段：source, target, amount, type, card, skillType
     * @param {Player} player - 攻击者（古锭刀装备者）
     */
    onCausingDamage(ctx, player) {
        if (!ctx || !player) return;
        if (!ctx.card) return;

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 古锭刀只对"攻击者"生效，非攻击者的古锭刀实例直接跳过
        if (!this.isOwnedBy(ctx.source)) return;

        // 仅【杀】（含火杀/雷杀/冰杀）的伤害才触发
        const isSha = SHA_KEYS.includes(ctx.card.key);
        if (!isSha) return;

        // 目标必须有手牌 = 0
        if (!ctx.target || !ctx.target.handCards || ctx.target.handCards.length !== 0) return;

        const e = this.engine;
        ctx.amount += 1;
        e.log(`${e.getPlayerLogName(player)} 装备【古锭刀】，目标无手牌，伤害+1`, 'skill');
    }
}

/**
 * 古锭刀技能元数据
 */
export const GUDINGDAO_META = {
    id: 'gudingdao',
    name: '古锭刀',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['onCausingDamage'],
    revealBehavior: 'auto',
    description: '装备后，若目标角色没有手牌，你对其造成的【杀】伤害+1。'
};
