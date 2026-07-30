/**
 * ZhugeSkill - 诸葛连弩（武器装备技能）
 *
 * 技能描述：装备后，使用【杀】的次数无限制。
 * 技能类型：装备技能（被动，装备即生效）
 * 触发时点：modifyShaLimit（修改使用杀的次数上限时点）
 *
 * 设计说明（P1 装备技能类化迁移）：
 * - 完美复刻 GameEngine.handleTimingModifyShaLimit 中的诸葛连弩分支 (GameEngine.js:5048-5051)
 *   旧实现：if (player.equipments.weapon && player.equipments.weapon.key === 'zhuge') { context.shaLimit = 999; }
 * - 通过 EquipmentSkill.isEquipped() 自动过滤未装备玩家
 * - 不触发亮将（EquipmentSkill base 默认 revealBehavior: 'auto'）
 *
 * 时点设计：
 * - modifyShaLimit 时点（已存在，咆哮/技能等都在该时点修改 shaLimit）
 * - 装备诸葛连弩 → 强制 shaLimit = Infinity（无限制）
 *
 * AI 决策：装备技能，无主动选择，无需 aiShouldActivate
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - GameEngine.handleTimingModifyShaLimit 中的诸葛连弩分支（已在 P1 阶段迁移完成）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class ZhugeSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['modifyShaLimit']
        }, engine);
    }

    /**
     * 检查玩家是否装备诸葛连弩
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.weapon &&
            player.equipments.weapon.key === 'zhuge'
        );
    }

    /**
     * modifyShaLimit 时点：装备诸葛连弩 → shaLimit = Infinity（无限制）
     * @param {object} ctx - modifyShaLimit 上下文 { player, shaLimit, ... }
     * @param {Player} player - 使用杀的玩家
     */
    onModifyShaLimit(ctx, player) {
        if (!ctx || !player) return;

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 诸葛连弩只对"出杀的玩家"生效，非出杀玩家的诸葛连弩实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;

        ctx.shaLimit = Infinity;
    }
}

/**
 * 诸葛连弩技能元数据
 */
export const ZHUGE_META = {
    id: 'zhuge',
    name: '诸葛连弩',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['modifyShaLimit'],
    revealBehavior: 'auto',
    description: '装备后，使用【杀】的次数无限制。'
};
