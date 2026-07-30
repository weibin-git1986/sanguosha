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
     * 2026-07-01 升级：支持合牌续杀（如丈八蛇矛 2 张手牌当杀续杀）
     * - 检测 availableCards 中的合牌项（isCombine=true）
     * - 合牌项时切换为 pickFrom='cards' + maxPick=2 模式
     * - AI 用 ZhangbaSkill.aiSelectCard 选 2 张
     *
     * @param {object} ctx - afterShaDodged 上下文 { attacker, target, card, damageElement, forceHit, continueSha, continueShaCardId }
     * @param {Player} player - 攻击者（青龙偃月刀装备者）
     */
    async onAfterShaDodged(ctx, player) {
        if (!ctx || !player || player.isDead) return;
        if (ctx.continueSha) return;  // 已被其他技能续杀

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 青龙偃月刀只对"攻击者"生效，非攻击者的青龙偃月刀实例直接跳过
        if (!this.isOwnedBy(ctx.attacker)) return;

        const e = this.engine;
        const { target } = ctx;
        if (!target || target.isDead) return;

        // 通过统一接口获取所有可用杀牌（含转换牌：龙胆闪→杀、武圣红牌→杀、丈八蛇矛合牌→杀等）
        // 不硬编码技能 ID，完全数据驱动
        const availableCards = e.skillRegistry?.getAvailableShaCards(player) || [];
        if (availableCards.length === 0) return;

        // 分离单卡项和合牌项
        const singleCards = availableCards.filter(item => !item.isCombine);
        const combineItems = availableCards.filter(item => item.isCombine);

        // 优先使用单卡（真杀/单卡转换），无单卡时才用合牌（丈八蛇矛）
        let pickFrom = 'card';
        let maxPick = 1;
        let emitAvailableCards = singleCards;
        let aiPickFn = null;

        if (singleCards.length > 0) {
            // 单卡模式
            pickFrom = 'card';
            maxPick = 1;
            emitAvailableCards = singleCards.map(({ card }) => card.toJSON ? card.toJSON() : card);
            aiPickFn = () => ({ used: true, cardId: singleCards[0].card.id });
        } else if (combineItems.length > 0) {
            // 合牌模式（仅丈八蛇矛）
            const combineItem = combineItems[0];
            const zhangbaInstance = e.skillRegistry?.getPlayerSkill?.(player, combineItem.convertedBy);
            pickFrom = 'cards';
            maxPick = 2;
            // 合牌模式下 availableCards 为全部手牌（由客户端 UI 让玩家选 2 张）
            emitAvailableCards = (player.handCards || []).map(c => c.toJSON ? c.toJSON() : c);
            // AI 用丈八蛇矛的 aiSelectCard 选 2 张
            if (zhangbaInstance && typeof zhangbaInstance.aiSelectCard === 'function') {
                aiPickFn = () => {
                    const selected = zhangbaInstance.aiSelectCard(player, player.handCards, {}, {});
                    if (!selected || selected.length < 2) return { used: false };
                    return { used: true, cardIds: selected.map(c => c.id), convertedBy: combineItem.convertedBy };
                };
            } else {
                aiPickFn = () => {
                    // 兜底：选前 2 张
                    if (player.handCards.length < 2) return { used: false };
                    return { used: true, cardIds: [player.handCards[0].id, player.handCards[1].id], convertedBy: combineItem.convertedBy };
                };
            }
        } else {
            return;  // 无可用杀
        }

        // 复用 askAndPick 统一接口
        const qinglongResp = await e.askAndPick(player, {
            responseType: 'qinglong_continue',
            skillName: '青龙偃月刀',
            reason: '青龙偃月刀：是否继续出杀？',
            extraEmitData: {
                targetId: target.id,
                availableCards: emitAvailableCards
            },
            pickFrom,
            maxPick,
            aiPick: aiPickFn
        });

        if (pickFrom === 'card') {
            // 单卡模式
            const continueSha = qinglongResp.used && qinglongResp.cardId;
            const continueShaCardId = qinglongResp.cardId || null;
            if (continueSha) {
                ctx.continueSha = true;
                ctx.continueShaCardId = continueShaCardId;
                // 反查 convertedBy（通过统一接口），供 ShaUseSystem 续杀分支标记转换
                const found = singleCards.find(({ card }) => card && card.id === continueShaCardId);
                ctx.continueShaConvertedBy = found ? found.convertedBy : null;
            }
        } else {
            // 合牌模式
            const continueSha = qinglongResp.used && qinglongResp.cardIds && qinglongResp.cardIds.length >= 2;
            const continueShaCardIds = qinglongResp.cardIds || null;
            if (continueSha) {
                ctx.continueSha = true;
                ctx.continueShaCardIds = continueShaCardIds;  // 合牌用 cardIds（复数）
                ctx.continueShaConvertedBy = combineItems[0].convertedBy;
                ctx.continueShaIsCombine = true;  // 标记合牌续杀
            }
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
