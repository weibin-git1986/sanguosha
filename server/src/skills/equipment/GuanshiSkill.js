/**
 * GuanshiSkill - 贯石斧（武器装备技能）
 *
 * 技能描述：装备后，当你使用的【杀】被闪抵消时，你可以弃置两张牌，强制使此【杀】命中。
 * 技能类型：装备技能（半主动 — 攻击者选择触发）
 * 触发时点：afterShaDodged（杀被闪抵消后时点）
 *
 * 设计说明（P25 装备技能类化迁移 — 批次 3）：
 * - 复用 skillExecutor.askSkillUse 统一接口（与原 ShaUseSystem 内联代码同模式）
 * - 无需修改，原代码已经用 askSkillUse（line 302-307）
 *
 * 官方规则：
 * - 贯石斧：装备后使用【杀】被闪抵消时，可弃 2 张牌强制命中
 * - "可" = 攻击者选择是否发动
 * - 弃 2 张牌不分类别（手牌 + 装备 + 判定都算）
 * - 手牌 < 2：不能发动
 * - 发动后 ctx.forceHit = true（ShaUseSystem 跳过闪检查，强制造成伤害）
 *
 * 时点设计：
 * - afterShaDodged 时点（已存在，ShaUseSystem.handleTimingAfterShaDodged 触发）
 *   ctx = { attacker, target, card, damageElement, forceHit, continueSha, continueShaCardId }
 * - 贯石斧命中 → ctx.forceHit = true + 弃 2 张攻击者牌
 *
 * 玩家交互：复用 e.askSkillUse 统一接口
 *   - AI 默认 true（强制命中是纯收益，askSkillUse 内部处理）
 *   - 玩家：emit('response_required') + waitForResponse（统一封装）
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - ShaUseSystem.handleTimingAfterShaDodged 中的贯石斧分支（line 301-325）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

export class GuanshiSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['afterShaDodged']
        }, engine);
    }

    /**
     * 检查玩家是否装备贯石斧
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.weapon &&
            player.equipments.weapon.key === 'guanshi'
        );
    }

    /**
     * afterShaDodged 时点：装备贯石斧 → 询问攻击者是否弃 2 牌强制命中
     * 复用 skillExecutor.askSkillUse 统一接口
     *
     * @param {object} ctx - afterShaDodged 上下文 { attacker, target, card, damageElement, forceHit, continueSha, continueShaCardId }
     * @param {Player} player - 攻击者（贯石斧装备者）
     */
    async onAfterShaDodged(ctx, player) {
        if (!ctx || !player || player.isDead) return;
        if (ctx.forceHit) return;  // 已被其他技能强制命中

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 贯石斧只对"攻击者"生效，非攻击者的贯石斧实例直接跳过
        if (!this.isOwnedBy(ctx.attacker)) return;

        // 手牌 < 2：不能发动（贯石斧需弃 2 张牌）
        const handCards = player.handCards || [];
        if (handCards.length < 2) return;

        const e = this.engine;
        const { target } = ctx;
        if (!target) return;

        // 复用 askSkillUse 统一接口（与原内联代码同模式）
        const useGuanshi = await e.askSkillUse(player, {
            responseType: 'guanshi_activate',
            skillName: '贯石斧',
            reason: '贯石斧：是否弃置两张牌强制造成伤害？',
            extraEmitData: { targetId: target.id }
        });

        if (!useGuanshi) return;

        // 修复 P0：原随机弃 2 张手牌，改为按价值最低弃置（避免弃掉闪/桃等关键牌）
        // 走 player 的技能修饰器（self_discard 场景）
        const luoyingCards = this.pickLowestValueCards(handCards, player, 2, {
            evaluator: player,
            scenario: 'self_discard',
            gameState: e.getGameState?.()
        });
        const discarded = luoyingCards.map(c => c.toJSON ? c.toJSON() : c);
        e.log(`${e.getPlayerLogName(player)} 发动【贯石斧】，弃置${luoyingCards.map(c => Utils.formatCard(c)).join('、')}强制命中`, 'skill', {
            playerId: player.id,
            skill: 'guanshi',
            discardedCards: discarded
        });
        for (const c of luoyingCards) {
            await e.discardCard(player, c, { reason: 'guanshi', silentLog: true });
        }
        e.emit('equip_effect', {
            playerId: player.id,
            equip: '贯石斧',
            message: '贯石斧：弃置两张牌强制命中',
            discarded
        });
        ctx.forceHit = true;
    }
}

/**
 * 贯石斧技能元数据
 */
export const GUANSHI_META = {
    id: 'guanshi',
    name: '贯石斧',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['afterShaDodged'],
    revealBehavior: 'auto',
    description: '装备后，当你使用的【杀】被闪抵消时，你可以弃置两张牌，强制使此【杀】命中。'
};
