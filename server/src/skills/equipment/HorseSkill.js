/**
 * HorseSkill - 坐骑（+1 马 / -1 马 距离装备）
 *
 * 技能描述：
 * - +1 马（horsePlus）：装备后，其他角色与你的距离 +1
 * - -1 马（horseMinus）：装备后，你与其他角色的距离 -1
 * 技能类型：装备技能（被动，距离计算时生效）
 * 触发时点：modifyDistance（距离计算时点）
 *
 * 设计说明（P1 装备技能类化迁移）：
 * - 完美复刻 GameEngine.calculateDistance 中的坐骑分支 (GameEngine.js:741-742)
 *   旧实现：
 *     if (from.equipments.horseMinus) distance -= 1;
 *     if (to.equipments.horsePlus) distance += 1;
 * - 通过 EquipmentSkill.isEquipped() 自动过滤
 * - 奇才/其他技能也通过 SkillRegistry.getDistanceModifier 累加
 *
 * 时点设计：
 * - modifyDistance 时点（已存在，GameEngine.calculateDistance 触发）
 * - 该时点的 ctx = { from, to, distance }
 *
 * 关键规则（官方）：
 * - 进攻马（+1 马，horsePlus）：装备者"被攻击距离 +1"
 *   含义：其他角色到装备者的距离 +1（即 to = 装备者时）
 * - 防守马（-1 马，horseMinus）：装备者"攻击距离 -1"
 *   含义：装备者到其他角色的距离 -1（即 from = 装备者时）
 *
 * AI 决策：装备技能，自动触发，无需 aiShouldActivate
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - GameEngine.calculateDistance 中的坐骑分支（已在 P1 阶段迁移完成）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class HorsePlusSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            id: 'horsePlus',
            name: '+1 马',
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['modifyDistance']
        }, engine);
    }

    /**
     * 检查玩家是否装备 +1 马
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.horsePlus
        );
    }

    /**
     * modifyDistance 时点：装备 +1 马 → 其他角色到装备者的距离 +1
     * 含义：to = 装备者时，距离 +1
     */
    onModifyDistance(ctx, player) {
        if (!ctx || !player) return;
        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // +1 马只对"被计算距离的目标"生效，非目标玩家的 +1 马实例直接跳过
        if (!this.isOwnedBy(ctx.to)) return;
        ctx.distance += 1;
    }
}

export class HorseMinusSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            id: 'horseMinus',
            name: '-1 马',
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['modifyDistance']
        }, engine);
    }

    /**
     * 检查玩家是否装备 -1 马
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.horseMinus
        );
    }

    /**
     * modifyDistance 时点：装备 -1 马 → 装备者到其他角色的距离 -1
     * 含义：from = 装备者时，距离 -1
     */
    onModifyDistance(ctx, player) {
        if (!ctx || !player) return;
        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // -1 马只对"计算距离的发起者"生效，非发起者的 -1 马实例直接跳过
        if (!this.isOwnedBy(ctx.from)) return;
        ctx.distance -= 1;
    }
}

/**
 * 坐骑技能元数据
 * - horsePlus：+1 马（防守马）
 * - horseMinus：-1 马（进攻马）
 */
export const HORSE_PLUS_META = {
    id: 'horsePlus',
    name: '+1 马',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['modifyDistance'],
    revealBehavior: 'auto',
    description: '装备后，其他角色与你的距离 +1。'
};

export const HORSE_MINUS_META = {
    id: 'horseMinus',
    name: '-1 马',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['modifyDistance'],
    revealBehavior: 'auto',
    description: '装备后，你与其他角色的距离 -1。'
};
