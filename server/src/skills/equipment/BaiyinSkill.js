/**
 * BaiyinSkill - 白银狮子（防具装备技能）
 *
 * 技能描述：装备后，失去该装备时若未满血则回复 1 点体力。
 * 技能类型：装备技能（被动，丢失时触发效果）
 * 触发时点：afterEquipLost（装备被丢失后时点）
 *
 * 设计说明（P1 装备技能类化迁移）：
 * - 完美复刻 GameEngine.handleTimingAfterEquipLost 中的白银狮子分支 (GameEngine.js:4842-4846)
 *   旧实现：if (lostCard && lostCard.key === 'baiyin' && player.hp < player.maxHp) { player.hp = ...; }
 * - 通过 EquipmentSkill.isEquipped() 自动过滤（不依赖时点，改为 lostCard.key === 'baiyin' 检查）
 * - 不触发亮将
 *
 * 时点设计：
 * - afterEquipLost 时点（已存在，枭姬也在该时点）
 * - 本类只处理"丢白银狮子"分支，与枭姬/其他装备丢失逻辑共存
 *
 * AI 决策：装备技能，自动触发，无需 aiShouldActivate
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - GameEngine.handleTimingAfterEquipLost 中的白银狮子分支（已在 P1 阶段迁移完成）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class BaiyinSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['afterEquipLost']
        }, engine);
    }

    /**
     * 白银狮子的"已装备"由 lostCard.key 决定（时点语义：丢牌）
     * 这里返回 true（让时点统一路由过来），具体由 onAfterEquipLost 内部判断 lostCard.key
     */
    isEquipped(player) {
        return Boolean(player);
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
    triggers: ['afterEquipLost'],
    revealBehavior: 'auto',
    description: '装备后，失去该装备时若未满血则回复 1 点体力。'
};
