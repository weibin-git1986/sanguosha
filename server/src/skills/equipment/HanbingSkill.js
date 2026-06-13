/**
 * HanbingSkill - 寒冰剑（武器装备技能）
 *
 * 技能描述：装备后，当你使用【杀】对目标角色造成伤害时，你可以防止此伤害，
 *          改为弃置其两张牌。
 * 技能类型：装备技能（半主动 — 攻击者选择触发）
 * 触发时点：beforeShaHit（命中伤害前时点）
 *
 * 设计说明（P25 装备技能类化迁移 — 批次 2）：
 * - 完美复刻 ShaUseSystem.handleTimingBeforeShaHit 中的寒冰剑分支 (ShaUseSystem.js:427-457)
 *   旧实现：
 *     if (attacker.equipments.weapon && attacker.equipments.weapon.key === 'hanbing') {
 *         const targetCards = e.getTargetCards(target);
 *         if (targetCards.length > 0) {
 *             const useHanbing = await e.skillExecutor.askSkillUse(attacker, { ... });
 *             if (useHanbing) { ... 随机弃2张 + skipDamage = true ... }
 *         }
 *     }
 * - 修复：旧实现依赖 e.skillExecutor.askSkillUse（SkillExecutor 的方法），
 *   装备类通过 e.emit('response_required') + e.waitForResponse 替代
 * - 通过 EquipmentSkill.isEquipped() 自动过滤
 * - attacker 视角 dispatch（攻击者装备寒冰剑 → 自己的杀命中时询问）
 *
 * 官方规则：
 * - 寒冰剑：装备后使用【杀】对目标造成伤害前，可防止伤害改弃置目标 2 张牌
 * - "可" = 攻击者选择是否发动
 * - 目标无牌可弃 → 不发动
 * - 弃 2 张牌不分类别（手牌 + 装备 + 判定都算）
 * - 防止伤害：ctx.skipDamage = true（ShaUseSystem 不再走 dealDamageAsync 流程）
 *
 * 时点设计：
 * - beforeShaHit 时点（已存在，ShaUseSystem.handleTimingBeforeShaHit 触发）
 *   ctx = { attacker, target, damage, damageElement, skipDamage }
 * - 寒冰剑命中 → ctx.skipDamage = true + 弃 2 张目标牌
 * - 玩家交互：emit('response_required') + waitForResponse（与 QingnangSkill 同模式）
 *
 * AI 决策：player.isAI = true → 自动选择发动（与 askSkillUse 默认行为一致）
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - ShaUseSystem.handleTimingBeforeShaHit 中的寒冰剑分支（已在 P25 批次 2 迁移完成）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class HanbingSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['beforeShaHit']
        }, engine);
    }

    /**
     * 检查玩家是否装备寒冰剑
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.weapon &&
            player.equipments.weapon.key === 'hanbing'
        );
    }

    /**
     * beforeShaHit 时点：装备寒冰剑 → 询问攻击者是否改弃 2 张牌代替伤害
     * @param {object} ctx - beforeShaHit 上下文
     *   关键字段：attacker, target, damage, damageElement, skipDamage
     * @param {Player} player - 攻击者（寒冰剑装备者）
     */
    async onBeforeShaHit(ctx, player) {
        if (!ctx || !player) return;
        if (ctx.skipDamage) return;

        const e = this.engine;
        const { target } = ctx;
        if (!target || target.isDead) return;

        const targetCards = e.getTargetCards(target);
        if (targetCards.length === 0) return;

        // P25 修复：旧实现用 e.skillExecutor.askSkillUse（依赖 SkillExecutor）
        // 新实现用 e.emit('response_required') + e.waitForResponse（与 QingnangSkill/LuanjiSkill 同模式）
        let useHanbing = false;
        if (player.isAI) {
            // AI 默认发动（与原 askSkillUse 行为一致）
            useHanbing = true;
        } else {
            e.emit('response_required', {
                playerId: player.id,
                responseType: 'hanbing_choice',
                reason: '是否使用【寒冰剑】效果，改为弃置目标2张牌而非造成伤害？',
                targetId: target.id,
                availableCards: targetCards.map(c => ({
                    cardId: c.cardId,
                    card: c.card.toJSON ? c.card.toJSON() : c.card,
                    zone: c.zone,
                    slot: c.slot
                })),
                timeout: e.TIMEOUT_CONFIG?.COUNTDOWN_TIMES?.DEFAULT
            });
            const resp = await e.waitForResponse(player.id, 'hanbing_choice', e.TIMEOUT_CONFIG?.RESPONSE_TIMEOUTS?.DEFAULT);
            useHanbing = Boolean(resp && (resp.response === 'use' || resp.response === 'hanbing_choice'));
        }

        if (!useHanbing) return;

        // 随机弃 2 张目标牌（与原内联代码完全等价）
        const discarded = [];
        for (let i = 0; i < 2 && targetCards.length > 0; i++) {
            const idx = Math.floor(Math.random() * targetCards.length);
            const cardInfo = targetCards.splice(idx, 1)[0];
            await e.removeCardFromTarget(target, cardInfo);
            discarded.push(cardInfo.card.toJSON ? cardInfo.card.toJSON() : cardInfo.card);
        }
        e.emit('equip_effect', {
            playerId: player.id,
            equip: '寒冰剑',
            message: '寒冰剑：弃置目标两张牌代替伤害',
            discarded
        });
        e.log(`${e.getPlayerLogName(player)} 发动【寒冰剑】弃置了 ${e.getPlayerLogName(target)} 的两张牌代替伤害`, 'skill');

        ctx.skipDamage = true;
    }
}

/**
 * 寒冰剑技能元数据
 */
export const HANBING_META = {
    id: 'hanbing',
    name: '寒冰剑',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['beforeShaHit'],
    revealBehavior: 'auto',
    description: '装备后，当你使用【杀】对目标造成伤害时，可防止伤害改弃置其两张牌。'
};
