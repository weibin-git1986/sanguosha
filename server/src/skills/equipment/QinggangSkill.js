/**
 * QinggangSkill - 青釭剑（武器装备技能）
 *
 * 技能描述：装备后，你使用的【杀】无视目标防具。
 * 技能类型：装备技能（被动，ctx 修改型）
 * 触发时点：beforeShaResolve（杀是否有效时点 — 杀流程第 3 步）
 *
 * 设计说明（P25 装备技能类化迁移 — 批次 1）：
 * - 完美复刻 ShaUseSystem.handleTimingBeforeShaResolve 中的青釭剑分支 (ShaUseSystem.js:258-261)
 *   旧实现：
 *     if (attacker.equipments.weapon && attacker.equipments.weapon.key === 'qinggang') {
 *         context.ignoreArmor = true;
 *         e.emit('equip_effect', ...);
 *     }
 * - 通过 EquipmentSkill.isEquipped() 自动过滤
 * - attacker 视角 dispatch（攻击者装备青釭剑 → 自己的杀无视防具）
 *
 * 官方规则：
 * - 青釭剑：使用【杀】指定目标后，【杀】无视防具（藤甲/八卦阵/仁王盾等都失效）
 * - 仅影响"是否被防具抵消"，不影响防具是否装备
 * - 不影响杀的其他特性（伤害、元素等）
 *
 * 时点设计：
 * - beforeShaResolve 时点（已存在，ShaUseSystem.handleTimingBeforeShaResolve 触发）
 * - ctx = { attacker, target, card, cardColor, damageElement, ignoreArmor, ... }
 * - 青釭剑命中 → ctx.ignoreArmor = true（让 renwang/tengjia 内部 if (!context.ignoreArmor) 跳过）
 *
 * AI 决策：装备技能，自动触发，无需 aiShouldActivate
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - ShaUseSystem.handleTimingBeforeShaResolve 中的青釭剑分支（已在 P25 批次 1 迁移完成）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class QinggangSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['beforeShaResolve', 'selectTargets_filter']
        }, engine);
    }

    /**
     * 检查玩家是否装备青釭剑
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.weapon &&
            player.equipments.weapon.key === 'qinggang'
        );
    }

    /**
     * beforeShaResolve 时点：装备青釭剑 → 攻击者的【杀】无视目标防具
     * @param {object} ctx - beforeShaResolve 上下文 { attacker, target, card, ignoreArmor, ... }
     * @param {Player} player - 攻击者（青釭剑装备者）
     *
     * 防错（P37 修复 — 2026-06-16）：
     * - ShaUseSystem.handleTimingBeforeShaResolve 会**双 dispatch**（attacker + target），
     *   仅靠 isEquipped(player) 过滤会出现"target 装备青釭剑 → 别人的杀也能无视自己防具"的错误
     * - 防御：青釭剑是"武器"，仅 attacker 视角生效
     *   → 如果 player === ctx.target（不是出杀的人），直接 return
     */
    onBeforeShaResolve(ctx, player) {
        if (!ctx || !player) return;
        if (ctx.cancelled) return;

        // 防御性判断（P37）：青釭剑仅对 attacker 生效
        // beforeShaResolve 时点会 dispatch 给 attacker 和 target 双方
        // target 装备的青釭剑不应该影响"别人的杀"对其的伤害
        if (player !== ctx.attacker) return;

        const e = this.engine;
        ctx.ignoreArmor = true;
        e.emit('equip_effect', {
            playerId: player.id,
            equip: '青釭剑',
            message: '青釭剑：无视防具'
        });
    }

    /**
     * B10 修复4（2026-07-22）：选目标时点注入 ignoreArmor modifier
     *   目的：让 AI 评估阶段通过 getMultiTargetConfig 收集到青钢剑的 ignoreArmor
     *   设计：与天义 onSelectTargets_Filter 一致的 modifier 传递模式
     *   用户硬约束：所有无视防具的技能最终通过 context.ignoreArmor 标志生效，
     *     不在 target_rules 中硬编码检查特定技能字段
     *
     * @param {object} ctx - selectTargets_filter 上下文 { player, handCards, modifiers }
     * @param {Player} player - 当前玩家
     */
    onSelectTargets_Filter(ctx, player) {
        if (!ctx || !player) return;
        if (!Array.isArray(ctx.modifiers)) return;

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 青釭剑只对"出杀的玩家"生效，非出杀玩家的青釭剑实例直接跳过
        // 注：isEquipped(player) 不能替代 owner 检查，因 player === this._owner 恒成立
        if (!this.isOwnedBy(ctx.player)) return;

        if (!this.isEquipped(player)) return;

        ctx.modifiers.push({
            id: 'qinggang',
            effectName: '青釭剑',
            ignoreArmor: true
        });
    }
}

/**
 * 青釭剑技能元数据
 */
export const QINGGANG_META = {
    id: 'qinggang',
    name: '青釭剑',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['beforeShaResolve', 'selectTargets_filter'],
    revealBehavior: 'auto',
    description: '装备后，你使用的【杀】无视目标防具。'
};
