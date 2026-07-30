/**
 * RenwangSkill - 仁王盾（防具装备技能）
 *
 * 技能描述：装备后，黑色【杀】对你无效。
 * 技能类型：装备技能（被动，ctx 修改型 — 黑色杀直接 cancelled）
 * 触发时点：beforeShaResolve（杀是否有效时点 — 杀流程第 3 步）
 *
 * 设计说明（P25 装备技能类化迁移 — 批次 1）：
 * - 完美复刻 ShaUseSystem.handleTimingBeforeShaResolve 中的仁王盾分支 (ShaUseSystem.js:267-272)
 *   旧实现：
 *     if (armorKey === 'renwang' && context.cardColor === 'black') {
 *         e.emit('equip_effect', ...);
 *         context.cancelled = true;
 *         context.cancelReason = 'renwang';
 *         return;
 *     }
 * - 通过 EquipmentSkill.isEquipped() 自动过滤
 * - **target 视角 dispatch**（防具生效对象是"成为杀目标的人"）
 *   - 现有 dispatch 流程：ShaUseSystem 在 triggerTiming('beforeShaResolve') 之外调用
 *     skillRegistry.dispatchTiming('beforeShaResolve', ctx, target) 让 target 的防具技能被处理
 *
 * 官方规则：
 * - 仁王盾：黑色【杀】对装备者无效（黑色 = 黑桃/梅花）
 * - 红色【杀】（红桃/方块）正常生效
 * - 青釭剑可无视仁王盾（ctx.ignoreArmor = true → 跳过此检查）
 * - 寒冰剑/古锭刀等与仁王盾独立（仁王盾不防寒冰剑减伤 / 古锭刀增伤）
 *
 * 时点设计：
 * - beforeShaResolve 时点（已存在，ShaUseSystem.handleTimingBeforeShaResolve 触发）
 * - ctx = { target, card, cardColor, ignoreArmor, cancelled, cancelReason, ... }
 * - 仁王盾命中 → ctx.cancelled = true + ctx.cancelReason = 'renwang'
 *   （与旧实现语义一致，ShaUseSystem 在 cancelled = true 时直接 return）
 *
 * AI 决策：装备技能，自动触发，无需 aiShouldActivate
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - ShaUseSystem.handleTimingBeforeShaResolve 中的仁王盾分支（已在 P25 批次 1 迁移完成）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class RenwangSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['beforeShaResolve']
        }, engine);
    }

    /**
     * 检查玩家是否装备仁王盾
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.armor &&
            player.equipments.armor.key === 'renwang'
        );
    }

    /**
     * beforeShaResolve 时点：装备仁王盾 → 黑色【杀】对自己无效
     * @param {object} ctx - beforeShaResolve 上下文
     *   关键字段：cardColor ('red' | 'black'), ignoreArmor (青釭剑标记), cancelled, cancelReason
     * @param {Player} player - 装备仁王盾的玩家（成为杀目标的玩家）
     *
     * 防错（P37 修复 — 2026-06-16）：
     * - ShaUseSystem.handleTimingBeforeShaResolve 会**双 dispatch**（attacker + target），
     *   仅靠 isEquipped(player) 过滤会出现"attacker 装备仁王盾 → 黑色杀被自己取消"的错误
     * - 防御：仁王盾是"防具"，仅 target 视角生效
     *   → 如果 player === ctx.attacker（不是被杀的人），直接 return
     */
    onBeforeShaResolve(ctx, player) {
        if (!ctx || !player) return;
        if (ctx.cancelled) return;

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 仁王盾只对"被指定的目标"生效，非目标玩家的仁王盾实例直接跳过
        // 注：beforeShaResolve 时点会 dispatch 给 attacker 和 target 双方，
        //     attacker 装备的仁王盾不应该影响"自己使用的黑色杀"对别人的效果
        if (!this.isOwnedBy(ctx.target)) return;

        // 青釭剑已无视防具 → 跳过
        if (ctx.ignoreArmor) return;

        // 仁王盾仅防黑色杀
        if (ctx.cardColor !== 'black') return;

        const e = this.engine;
        e.emit('equip_effect', {
            playerId: player.id,
            equip: '仁王盾',
            message: `仁王盾：对${player.name}的黑色杀无效`
        });
        e.log(`${e.getPlayerLogName(player)} 的【仁王盾】使黑色【杀】无效`, 'system');

        ctx.cancelled = true;
        ctx.cancelReason = 'renwang';
    }
}

/**
 * 仁王盾技能元数据
 */
export const RENWANG_META = {
    id: 'renwang',
    name: '仁王盾',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['beforeShaResolve'],
    revealBehavior: 'auto',
    description: '装备后，黑色【杀】对你无效。'
};
