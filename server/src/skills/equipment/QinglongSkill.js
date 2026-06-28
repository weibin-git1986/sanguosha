/**
 * QinglongSkill - 青龙偃月刀（武器装备技能）
 *
 * 技能描述：装备后，当你使用的【杀】被闪抵消时，你可以追加一张【杀】（无视距离限制且计入出牌阶段杀的使用次数）。
 * 技能类型：装备技能（半主动 — 攻击者选择触发 + 选追加的杀）
 * 触发时点：afterShaDodged（杀被闪抵消后时点）
 *
 * 设计说明（P25 装备技能类化迁移 — 批次 3）：
 * - 复用 skillExecutor.askAndPick 统一接口（与原 ShaUseSystem 内联代码同模式）
 * - 无需修改，原代码已经用 askAndPick(pickFrom: 'card', aiPick)（line 330-340）
 *
 * 官方规则：
 * - 青龙偃月刀：装备后使用【杀】被闪抵消时，可对相同目标追加一张【杀】
 * - "可" = 攻击者选择是否发动
 * - 追加的【杀】不计入本回合出杀次数限制（特殊规则）
 * - 手牌无【杀】时不能发动
 * - 发动后 ctx.continueSha = true + ctx.continueShaCardId = 选中的杀 id
 *   （ShaUseSystem 继续走 executeSha 流程使用选中的杀）
 *
 * 时点设计：
 * - afterShaDodged 时点（已存在，ShaUseSystem.handleTimingAfterShaDodged 触发）
 *   ctx = { attacker, target, card, damageElement, forceHit, continueSha, continueShaCardId }
 * - 青龙偃月刀命中 → 选追加的杀 → ctx.continueSha = true + ctx.continueShaCardId
 *
 * 玩家交互：复用 e.askAndPick 统一接口
 *   - AI 用 aiPick 回调（默认选第一张可用的杀）
 *   - 玩家：emit('response_required') + waitForResponse（统一封装）
 *   - 选 card 模式：返回 cardId
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - ShaUseSystem.handleTimingAfterShaDodged 中的青龙偃月刀分支（line 327-349）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class QinglongSkill extends EquipmentSkill {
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
     * 检查玩家是否装备青龙偃月刀
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.weapon &&
            player.equipments.weapon.key === 'qinglong'
        );
    }

    /**
     * afterShaDodged 时点：装备青龙偃月刀 → 询问攻击者是否续杀 + 选哪张杀
     * 复用 skillExecutor.askAndPick 统一接口
     *
     * @param {object} ctx - afterShaDodged 上下文 { attacker, target, card, damageElement, forceHit, continueSha, continueShaCardId }
     * @param {Player} player - 攻击者（青龙偃月刀装备者）
     */
    async onAfterShaDodged(ctx, player) {
        if (!ctx || !player || player.isDead) return;
        if (ctx.continueSha) return;  // 已被其他技能续杀

        const e = this.engine;
        const { target } = ctx;
        if (!target || target.isDead) return;

        // 通过统一接口获取所有可用杀牌（含转换牌：龙胆闪→杀、武圣红牌→杀等）
        // 不硬编码技能 ID，完全数据驱动（与 SKILL_CONVERT_MAP.sha 对应）
        const availableCards = e.skillRegistry?.getAvailableShaCards(player) || [];
        if (availableCards.length === 0) return;

        // 复用 askAndPick 统一接口（与原内联代码同模式）
        const qinglongResp = await e.askAndPick(player, {
            responseType: 'qinglong_continue',
            skillName: '青龙偃月刀',
            reason: '青龙偃月刀：是否继续出杀？',
            extraEmitData: {
                targetId: target.id,
                availableCards: availableCards.map(({ card }) => card.toJSON ? card.toJSON() : card)
            },
            pickFrom: 'card',
            // AI 默认选第一张可用的杀
            aiPick: () => ({ used: true, cardId: availableCards[0].card.id })
        });

        const continueSha = qinglongResp.used && qinglongResp.cardId;
        const continueShaCardId = qinglongResp.cardId || null;

        if (continueSha) {
            ctx.continueSha = true;
            ctx.continueShaCardId = continueShaCardId;
            // 反查 convertedBy（通过统一接口），供 ShaUseSystem 续杀分支标记转换
            const found = availableCards.find(({ card }) => card.id === continueShaCardId);
            ctx.continueShaConvertedBy = found ? found.convertedBy : null;
        }
    }
}

/**
 * 青龙偃月刀技能元数据
 */
export const QINGLONG_META = {
    id: 'qinglong',
    name: '青龙偃月刀',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['afterShaDodged'],
    revealBehavior: 'auto',
    description: '装备后，当你使用的【杀】被闪抵消时，你可以追加一张【杀】（对相同目标）。'
};
