/**
 * FangtianSkill - 方天画戟（武器装备技能）
 *
 * 技能描述：装备后，当你使用【杀】指定一个目标后，若你手牌数等于 1，此【杀】可以额外指定至多两个目标。
 * 技能类型：装备技能（被动，使用杀时影响目标数）
 * 触发时点：selectTargets_filter（选目标 - 过滤节点时点）
 *
 * 设计说明（P1 装备技能类化迁移）：
 * - 完美复刻 GameEngine.getShaTargetModifiers 中的方天画戟分支 (GameEngine.js:1337-1345)
 *   旧实现：
 *     if (player.equips.weapon.key === 'fangtian' && player.handCards.length === 1) {
 *         modifiers.push({ id: 'fangtian', extraTargets: 2, ... });
 *     }
 * - 通过 EquipmentSkill.isEquipped() 自动过滤
 *
 * 官方规则：
 * - 装备方天画戟 + 手牌数 = 1 → 【杀】可额外指定至多 2 个目标（最多 3 个目标）
 *
 * 时点设计：
 * - selectTargets_filter 时点（项目时点语义：选目标 → 过滤节点，已存在）
 * - 该时点由 getShaTargetModifiers 触发
 * - ctx 需包含 { player, handCards, modifiers }
 * - 本类将方天画戟 modifier push 到 ctx.modifiers
 *
 * AI 决策：装备技能，自动触发，无需 aiShouldActivate
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - GameEngine.getShaTargetModifiers 中的方天画戟分支（已在 P1 阶段迁移完成）
 *
 * 注意：项目 P3 阶段 3.3 之后会统一为统一的 selectTargets_filter 时点
 * 现阶段 GameEngine.getShaTargetModifiers 仍需遍历 modifier 列表
 * 所以本类提供 pushToModifiers 接口（兼容旧 modifier 模式）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class FangtianSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['selectTargets_filter']
        }, engine);
    }

    /**
     * 检查玩家是否装备方天画戟
     */
    isEquipped(player) {
        return Boolean(
            player && (player.equipments?.weapon || player.equips?.weapon) &&
            (player.equipments?.weapon?.key === 'fangtian' || player.equips?.weapon?.key === 'fangtian')
        );
    }

    /**
     * selectTargets_filter 时点：装备方天画戟 + 手牌数 = 1 → 杀额外 +2 目标
     * @param {object} ctx - selectTargets_filter 上下文 { player, handCards, modifiers }
     * @param {Player} player - 使用杀的玩家
     */
    onSelectTargets_Filter(ctx, player) {
        if (!ctx || !player) return;
        if (!Array.isArray(ctx.modifiers)) return;

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 方天画戟只对"出杀的玩家"生效，非出杀玩家的方天画戟实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;

        if (player.handCards && player.handCards.length !== 1) return;

        ctx.modifiers.push({
            id: 'fangtian',
            effectName: '方天画戟',
            extraTargets: 2,
            ignoreDistance: false,
            ignoreArmor: false
        });
    }
}

/**
 * 方天画戟技能元数据
 */
export const FANGTIAN_META = {
    id: 'fangtian',
    name: '方天画戟',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['selectTargets_filter'],
    revealBehavior: 'auto',
    description: '装备后，当你使用【杀】指定一个目标后，若你手牌数等于 1，此【杀】可以额外指定至多两个目标。'
};
