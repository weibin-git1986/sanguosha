/**
 * QilinSkill - 麒麟弓（武器装备技能）
 *
 * 技能描述：装备后，当你使用【杀】对目标角色造成伤害时，你可以弃置其装备区的一张坐骑牌。
 * 技能类型：装备技能（半主动 — 攻击者选择触发）
 * 触发时点：afterShaHit（命中伤害后时点）
 *
 * 设计说明（P25 装备技能类化迁移 — 批次 2）：
 * - 完美复刻 ShaUseSystem.handleTimingAfterShaHit 中的麒麟弓分支 (ShaUseSystem.js:473-512)
 *   旧实现：
 *     if (attacker.equipments.weapon && attacker.equipments.weapon.key === 'qilin') {
 *         const hasHorse = target.equipments.horseMinus || target.equipments.horsePlus;
 *         if (hasHorse) {
 *             // 玩家/AI 选坐骑 → discardCard(target, card, { from: 'equip' })
 *             ...
 *         }
 *     }
 * - 通过 EquipmentSkill.isEquipped() 自动过滤
 * - attacker 视角 dispatch（攻击者装备麒麟弓 → 自己的杀命中后询问）
 *
 * 官方规则：
 * - 麒麟弓：装备后使用【杀】对目标造成伤害时，可弃置目标一张坐骑牌
 * - "坐骑牌"= +1马（horsePlus）+ -1马（horseMinus）
 * - 目标没坐骑 → 不发动
 * - 玩家有多匹坐骑时玩家选；玩家超时默认选 horseMinus
 * - AI 优先选 horseMinus（距离更短，对己方更不利的马是 -1马）
 *
 * 时点设计：
 * - afterShaHit 时点（已存在，ShaUseSystem.handleTimingAfterShaHit 触发）
 *   ctx = { attacker, target, damage, element }
 * - 麒麟弓命中 → 选坐骑 → e.discardCard(target, card, { from: 'equip' })
 * - 玩家交互：emit('response_required', { responseType: 'qilin_discard', ... }) + waitForResponse
 * - 字段传输：availableHorses [{ slot, card }]
 *
 * AI 决策：player.isAI = true → 自动选 horseMinus（与原内联代码一致）
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - ShaUseSystem.handleTimingAfterShaHit 中的麒麟弓分支（已在 P25 批次 2 迁移完成）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class QilinSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['afterShaHit']
        }, engine);
    }

    /**
     * 检查玩家是否装备麒麟弓
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.weapon &&
            player.equipments.weapon.key === 'qilin'
        );
    }

    /**
     * afterShaHit 时点：装备麒麟弓 → 询问攻击者是否弃置目标一张坐骑
     * @param {object} ctx - afterShaHit 上下文
     *   关键字段：attacker, target, damage, element
     * @param {Player} player - 攻击者（麒麟弓装备者）
     */
    async onAfterShaHit(ctx, player) {
        if (!ctx || !player) return;

        const e = this.engine;
        const { target } = ctx;
        if (!target || target.isDead) return;

        const hasHorse = target.equipments.horseMinus || target.equipments.horsePlus;
        if (!hasHorse) return;

        // 收集所有可弃的坐骑
        const horses = [];
        if (target.equipments.horseMinus) horses.push({ slot: 'horseMinus', card: target.equipments.horseMinus });
        if (target.equipments.horsePlus) horses.push({ slot: 'horsePlus', card: target.equipments.horsePlus });

        let discardHorse = null;
        if (player.isAI) {
            // AI 优先弃 horseMinus（与原内联代码一致）
            if (target.equipments.horseMinus) {
                discardHorse = horses.find(h => h.slot === 'horseMinus');
            } else {
                discardHorse = horses[0];
            }
        } else {
            // 玩家：emit 选坐骑
            e.emit('response_required', {
                playerId: player.id,
                responseType: 'qilin_discard',
                reason: '麒麟弓：是否弃置目标一张坐骑？',
                targetId: target.id,
                availableHorses: horses.map(h => ({ slot: h.slot, card: h.card.toJSON ? h.card.toJSON() : h.card })),
                timeout: e.TIMEOUT_CONFIG?.COUNTDOWN_TIMES?.DEFAULT ?? 15000
            });
            const resp = await e.waitForResponse(player.id, 'qilin_discard', e.TIMEOUT_CONFIG?.RESPONSE_TIMEOUTS?.DEFAULT ?? 15000);
            if (resp && (resp.response === 'use' || resp.response === 'qilin_discard')) {
                if (resp.slot) {
                    discardHorse = { slot: resp.slot, card: target.equipments[resp.slot] };
                } else {
                    // 超时/无效 → 默认弃第一匹
                    discardHorse = horses[0];
                }
            }
        }

        if (!discardHorse || !discardHorse.card) return;

        await e.discardCard(target, discardHorse.card, { from: 'equip' });
        e.log(`${e.getPlayerLogName(player)} 发动【麒麟弓】弃置了 ${e.getPlayerLogName(target)} 的【${discardHorse.card.name}】`, 'skill');
        e.emit('equip_effect', {
            playerId: player.id,
            equip: '麒麟弓',
            message: '麒麟弓：弃置目标坐骑',
            discardedHorse: discardHorse.card.toJSON ? discardHorse.card.toJSON() : discardHorse.card
        });
    }
}

/**
 * 麒麟弓技能元数据
 */
export const QILIN_META = {
    id: 'qilin',
    name: '麒麟弓',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['afterShaHit'],
    revealBehavior: 'auto',
    description: '装备后，当你使用【杀】对目标造成伤害时，可弃置其装备区的一张坐骑牌。'
};
