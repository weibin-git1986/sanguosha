/**
 * QilinSkill - 麒麟弓（武器装备技能）
 *
 * 技能描述：装备后，当你使用【杀】对目标角色造成伤害时，你可以弃置其装备区的一张坐骑牌。
 * 技能类型：装备技能（半主动 — 攻击者选择触发）
 * 触发时点：afterShaHit（命中伤害后时点）
 *
 * 设计说明（P25 装备技能类化迁移 — 批次 2 修复版）：
 * - 复用 skillExecutor.askAndPick 统一接口（与青龙偃月刀同模式）
 * - 修复问题：原实现自行 emit response_required + waitForResponse，未走统一路径
 *
 * 官方规则：
 * - 麒麟弓：装备后使用【杀】对目标造成伤害时，可弃置目标一张坐骑牌
 * - "坐骑牌"= +1马（horsePlus）+ -1马（horseMinus）
 * - 目标没坐骑 → 不发动
 * - 玩家有多匹坐骑时玩家选；玩家超时默认选 horsePlus（+1马）
 * - AI 优先选 horseMinus（-1马，让目标攻击范围-1）
 *
 * 超时策略（用户 2026-06-13 决策）：首选 +1马（horsePlus），次选 -1马（horseMinus）
 *   理由：弃 +1马 让目标防御-1（更容易被打），对攻击者更优
 *
 * 时点设计：
 * - afterShaHit 时点（已存在，ShaUseSystem.handleTimingAfterShaHit 触发）
 *   ctx = { attacker, target, damage, element }
 * - 麒麟弓命中 → 选坐骑 → e.discardCard(target, card, { from: 'equip' })
 *
 * 玩家交互：复用 e.askAndPick（统一 askAndPick 网络通信）
 *   - AI 用 aiPick 回调（默认选 horseMinus，保留原 AI 行为）
 *   - 玩家：emit('response_required') + waitForResponse（统一封装）
 *   - 自动 checkAndRevealForSkill（虽然装备技能不亮将，但走统一接口更安全）
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - ShaUseSystem.handleTimingAfterShaHit 中的麒麟弓分支（已在 P25 批次 2 迁移完成）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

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
     * afterShaHit 时点：装备麒麟弓 → 弃置目标一张坐骑
     * 复用 skillExecutor.askAndPick 统一接口（与青龙偃月刀同模式）
     *
     * @param {object} ctx - afterShaHit 上下文 { attacker, target, damage, element }
     * @param {Player} player - 攻击者（麒麟弓装备者）
     */
    async onAfterShaHit(ctx, player) {
        if (!ctx || !player) return;

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 麒麟弓只对"攻击者"生效，非攻击者的麒麟弓实例直接跳过
        if (!this.isOwnedBy(ctx.attacker)) return;

        const e = this.engine;
        const { target } = ctx;
        if (!target || target.isDead) return;

        // 收集所有可弃的坐骑
        const horses = [];
        if (target.equipments.horseMinus) horses.push({ slot: 'horseMinus', card: target.equipments.horseMinus });
        if (target.equipments.horsePlus) horses.push({ slot: 'horsePlus', card: target.equipments.horsePlus });

        if (horses.length === 0) return;

        // 单匹马：直接选
        let discardHorse = null;
        if (horses.length === 1) {
            discardHorse = horses[0];
        } else {
            // 两匹：复用 askAndPick 统一接口（与青龙偃月刀同模式）
            const pickResp = await e.askAndPick(player, {
                responseType: 'qilin_choose',
                skillName: '麒麟弓',
                reason: '麒麟弓：选择要弃置的坐骑（首选 +1马）',
                extraEmitData: {
                    targetId: target.id,
                    availableCards: horses.map(h => ({
                        cardId: h.card.id,
                        name: h.card.name,
                        slot: h.slot
                    }))
                },
                pickFrom: 'card',
                // AI 优先选 -1马（让目标攻击范围-1，保护己方）
                aiPick: () => {
                    const minus = horses.find(h => h.slot === 'horseMinus');
                    return minus ? { used: true, cardId: minus.card.id } : { used: true, cardId: horses[0].card.id };
                }
            });

            if (pickResp.used && pickResp.cardId) {
                // 玩家选了：根据 cardId 找 slot
                const chosen = horses.find(h => h.card.id === pickResp.cardId);
                if (chosen) {
                    discardHorse = chosen;
                } else {
                    // 异常：用户决策 = 首选 +1马
                    discardHorse = horses.find(h => h.slot === 'horsePlus') || horses[0];
                }
            } else {
                // 超时/取消：用户决策（2026-06-13）= 首选 +1马（horsePlus），次选 -1马
                discardHorse = horses.find(h => h.slot === 'horsePlus') || horses[0];
            }
        }

        if (!discardHorse || !discardHorse.card) return;

        // 第 35 批修复（2026-07-10）：日志移到 discardCard 之前，保证 afterCardDiscarded 时点触发的日志在弃牌日志之后
        e.log(`${e.getPlayerLogName(player)} 发动【麒麟弓】弃置了 ${e.getPlayerLogName(target)} 的${Utils.formatCard(discardHorse.card)}`, 'skill');
        await e.discardCard(target, discardHorse.card, { from: 'equip', silentLog: true });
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
