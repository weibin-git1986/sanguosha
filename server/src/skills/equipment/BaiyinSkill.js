/**
 * BaiyinSkill - 白银狮子（防具装备技能）
 *
 * 技能描述：
 * 1. 装备后，每次受到的伤害至多为 1 点。
 * 2. 失去该装备时若未满血则回复 1 点体力。
 *
 * 技能类型：装备技能（被动）
 * 触发时点：
 * - onReceivingDamage（受到伤害时，减伤 1）
 * - afterEquipLost（装备被丢失后时点，回血 1）
 *
 * 设计说明（P1 装备技能类化迁移 + 2026-07-15 减伤效果补全 + 2026-07-22 规则对齐）：
 * - 减伤效果原先缺失（BaiyinSkill 未重写任何减伤钩子），现已通过 onReceivingDamage 时点补全
 * - 与藤甲（TengjiaSkill）保持一致，均走 onReceivingDamage 时点修改 ctx.amount
 * - 青釭剑无视防具：通过 e.ignoreArmorInDamage.has(source.id) 检查
 * - 2026-07-22 规则对齐：官方规则"每次受到的伤害至多为1点"，原实现"减1"不符合规则，
 *   现改为 cap at 1（ctx.amount = 1）
 *
 * AI 决策：装备技能，自动触发，无需 aiShouldActivate
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class BaiyinSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['onReceivingDamage', 'afterEquipLost']
        }, engine);
    }

    /**
     * 白银狮子的"已装备"由 lostCard.key / equipments.armor.key 决定
     * onReceivingDamage 由 SkillRegistry.dispatchTiming 按装备者分发，已过滤
     * onAfterEquipLost 内部判断 lostCard.key
     */
    isEquipped(player) {
        return Boolean(player);
    }

    /**
     * onReceivingDamage 时点（伤害结算路径）：装备白银狮子 → 伤害至多为 1 点
     * @param {object} ctx - onReceivingDamage 上下文
     *   关键字段：target, source, amount, type, card
     * @param {Player} player - 白银狮子装备者（受到伤害的目标）
     *
     * 官方规则（2026-07-22 规则对齐）：
     * - 每次受到的伤害至多为 1 点（cap at 1，不是"减1"）
     * - 伤害 ≤ 1 时不处理
     *
     * 青釭剑无视防具：
     * - ignoreArmorInDamage 含 source.id 时跳过（与 TengjiaSkill 保持一致）
     */
    async onReceivingDamage(ctx, player) {
        if (!ctx || !player || player.isDead) return;
        // 仅对白银狮子装备者受到伤害时生效
        if (ctx.target !== player) return;
        // 官方规则：伤害至多为 1 点，伤害 ≤ 1 时不处理
        if (ctx.amount <= 1) return;

        const e = this.engine;

        // 青釭剑无视防具（与 TengjiaSkill.onReceivingDamage 保持一致）
        if (e.ignoreArmorInDamage?.has(ctx.source?.id)) return;

        const originalAmount = ctx.amount;
        ctx.amount = 1;
        e.emit('equip_effect', {
            playerId: player.id,
            equip: '白银狮子',
            message: `白银狮子：伤害从${originalAmount}点减少到${ctx.amount}点`
        });
        e.log(`${e.getPlayerLogName(player)} 的【白银狮子】减伤效果：伤害从${originalAmount}点减少到${ctx.amount}点`, 'skill', {
            playerId: player.id,
            equip: 'baiyin',
            originalAmount,
            newAmount: ctx.amount
        });
    }

    /**
     * afterEquipLost 时点：丢失白银狮子 + 未满血 → 回复 1 点体力
     * 第 31 批 P31b（2026-06-15）：改为 async，统一调 HealSystem.healAsync
     * @param {object} ctx - afterEquipLost 上下文 { playerId, slot, lostCard }
     * @param {Player} player - 丢失装备的玩家
     */
    async onAfterEquipLost(ctx, player) {
        if (!player || player.isDead) return;
        const { lostCard } = ctx || {};
        if (!lostCard || lostCard.key !== 'baiyin') return;

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 白银狮子只对"失去装备的玩家"生效，非失去装备玩家的白银狮子实例直接跳过
        // 注：afterEquipLost 时点 ctx 仅含 playerId（无 player 对象），用 id 比较
        if (ctx.playerId && this._owner?.id !== ctx.playerId) return;

        if (player.hp >= player.maxHp) return;

        const e = this.engine;
        await e.healSystem.healAsync(player, player, 1, {
            reason: 'baiyin',
            skill: 'baiyin',
            skipLog: true  // 保留下方统一日志
        });
        e.log(`${e.getPlayerLogName(player)} 失去【白银狮子】，回复1点体力`, 'heal', {
            playerId: player.id,
            amount: 1,
            currentHp: player.hp
        });
    }
}

/**
 * 白银狮子技能元数据
 */
export const BAIYIN_META = {
    id: 'baiyin',
    name: '白银狮子',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['onReceivingDamage', 'afterEquipLost'],
    revealBehavior: 'auto',
    description: '装备后，每次受到的伤害至多为 1 点；失去该装备时若未满血则回复 1 点体力。'
};
