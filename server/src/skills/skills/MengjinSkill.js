/**
 * MengjinSkill - 猛进（庞德）
 *
 * 技能描述：当你使用的【杀】被其他角色使用的【闪】抵消时，你可以弃置该角色的一张牌。
 *
 * 技能类型：主动技（杀被闪抵消时询问发动）
 * 触发时点：afterShaDodged（杀被闪抵消后时点）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.js:2651-2700 的 executeMengjin 实现
 * - **P1 bug 修复**：[v2:95](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L95) 旧实现
 *   `target.cannotBeTargeted` 错 — 实际是检查 target.handCards 缺失场景
 *   新类化重写更直接：扫描 target.handCards + target.equipments 收集 allCards，过滤空
 * - **触发条件**：attacker 有猛进 + 杀被闪抵消（afterShaDodged 时点已隐含"被闪抵消"语义）
 * - **目标选择**：target 的一张牌（手牌 + 装备）
 * - **执行依赖**：调用 GameEngine.discardCard 弃置
 *
 * 时点设计（2026-06-11 用户确认）：
 * - 用 afterShaDodged（已存在，2026-06-10 项目补正）
 * - shared/skills.js trigger='shaDodged' 是其别名
 * - 实际触发位置：ShaUseSystem.handleTimingAfterShaDodged
 * - 需要加 skillMigration.mengjin 守卫
 *
 * AI 决策：
 * - 旧实现 AI 策略：target.handCards.length === 0 && 装备齐全 → 发动弃装备
 * - 新类化保留同样策略
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.mengjin 开关切换）：
 * - SkillExecutor.executeMengjin (SkillExecutor.js:2651)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='shaDodged'（与服务端 afterShaDodged 同义）
 * - 客户端 cannotBeTargeted 错（[v2:95](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L95)）— 新类化已修复
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

const EQUIP_SLOTS = ['weapon', 'armor', 'horseMinus', 'horsePlus'];

export class MengjinSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['afterShaDodged']  // 杀被闪抵消后
        }, engine);
    }

    /**
     * 暗将状态下允许时点触发（2026-07-25 架构修复）
     * 猛进亮将时机=杀被闪抵消时询问发动（玩家选择发动时由 checkAndRevealForSkill 亮将）
     * 重写返回 true，让 _collectTimingCandidates 的 isHidden 守卫放行
     * isOwnedBy 检查确保只有出杀者（猛进拥有者）才执行逻辑
     */
    shouldDispatchWhenHidden() {
        return true;
    }

    /**
     * 杀被闪抵消时点：猛进发动逻辑
     * 完美复刻 SkillExecutor.executeMengjin
     *
     * 拥有者检查（2026-07-25 架构修复）：
     * - triggerTiming 阶段2 按座次遍历所有玩家，每个玩家的猛进实例都会被调用
     * - 必须检查 this.isOwnedBy(source)，确保只有猛进拥有者（出杀者）才执行逻辑
     * - source 参数 = 被遍历的玩家（dispatchTiming 第三参数）
     *
     * @param {object} ctx - afterShaDodged 上下文 { attacker, target, card, damageElement, forceHit, ... }
     * @param {Player} source - 被遍历的玩家（应等于杀的使用者即猛进持有者才执行）
     */
    async onAfterShaDodged(ctx, source) {
        // 1. 必传字段检查
        if (!source || source.isDead) return;
        const { target } = ctx || {};
        if (!target || target.isDead) return;
        const e = this.engine;

        // 1.1 拥有者检查（2026-07-25 架构修复，2026-07-28 修复字段名 bug）：
        //     triggerTiming 阶段2 遍历所有玩家，每个玩家的猛进实例都会被调用
        //     必须检查 this.isOwnedBy(ctx.attacker)，确保只有出杀者（猛进拥有者）才执行
        //     注意：不能检查 this.isOwnedBy(source)，因为 source 参数 = 被遍历的玩家 = this._owner，
        //           该检查恒为 true，无法过滤非拥有者触发的场景
        //     复用 BaseSkill.isOwnedBy 公共辅助函数
        //     修复：原代码用 ctx.source，但 afterShaDodged 时点 ctx 中字段名为 attacker（见 ShaUseSystem.js:177），
        //           ctx.source 恒为 undefined → isOwnedBy(undefined) 恒为 false → 猛进永远不触发
        if (!this.isOwnedBy(ctx.attacker)) return;

        // 2. 收集 target 的所有牌（手牌 + 装备）
        const allCards = [
            ...(target.handCards || []),
            ...EQUIP_SLOTS.map(slot => target.equipments?.[slot]).filter(c => c)
        ];

        if (allCards.length === 0) {
            return { success: true, triggered: false, reason: 'no_cards_to_discard' };
        }

        // 3. 询问发动
        // 修复（2026-07-28）：补传 extraEmitData.targetId，让 askSkillUse 能为 AI 构建
        //   完整的 context（含 target），否则 aiShouldActivate 因 context.target 为 null
        //   直接返回 { activate: false }，AI 永远不发动猛进
        //   与潜袭（QianxiSkill.js:104）、铁骑（TiejiSkill.js:102）、法恩（FaenSkill.js:64）保持一致
        const useMengjin = await e.askSkillUse(source, {
            responseType: 'mengjin',
            skillName: '猛进',
            reason: `是否发动【猛进】弃置${target.name}的一张牌？`,
            extraEmitData: { targetId: target.id }
        });
        if (!useMengjin) return;

        // 4. 暗双将亮将
        e.checkAndRevealForSkill(source, '猛进');

        // 5. log + emit
        e.log(`${e.getPlayerLogName(source)} 发动【猛进】`, 'skill', { playerId: source.id, skill: 'mengjin' });
        e.emit('skill_activated', {
            playerId: source.id,
            skillId: 'mengjin',
            targets: [target.id],
            timestamp: Date.now()
        });

        // 6. 选择 target 的哪张牌弃置
        // 客户端识别 responseType='mengjin_select'（非 'mengjin_card'）
        // emitData.availableCards 每项格式 { card, zone, slot }，与 GameResponseDialog 期望一致
        const availableCards = [
            ...(target.handCards || []).map(c => ({ card: c, zone: 'hand', slot: null })),
            ...EQUIP_SLOTS
                .map(slot => ({ slot, card: target.equipments?.[slot] }))
                .filter(item => item.card)
                .map(item => ({ card: item.card, zone: 'equip', slot: item.slot }))
        ];

        const pickResult = await e.requestPlayerChoice(source, 'mengjin_select', {
            emitData: {
                reason: `发动【猛进】，请选择弃置${target.name}的哪张牌`,
                targetId: target.id,
                targetName: target.name,
                availableCards: availableCards.map(item => ({
                    card: item.card.toJSON ? item.card.toJSON() : item.card,
                    zone: item.zone,
                    slot: item.slot
                }))
            },
            parseResponse: (resp) => {
                if (resp.cardId) {
                    const card = allCards.find(c => c.id === resp.cardId);
                    if (card) return { card };
                }
                return { fallback: true };
            },
            aiChoice: () => {
                // 使用通用辅助函数：弃置对方 1 张牌，选价值最高
                // 装备走持有者修饰器，手牌未展示用默认值（通用函数自动处理）
                const best = this.pickBestCardsForAction(allCards, {
                    target,
                    scenario: 'dismantle',
                    count: 1,
                    pick: 'high',
                    context: { evaluator: source, gameState: this.engine?.getGameState?.() }
                });
                return { card: best[0] || allCards[0] };
            }
        });
        if (!pickResult?.card) return;
        const discardedCard = pickResult.card;

        // 7. 弃置该牌
        // 第 28 批修复（2026-07-09）：
        //   - silentLog: true 避免与下方汇总日志重复（手牌分支会输出"弃置了N张牌"）
        //   - 装备区分支走 discardEquip 不输出日志，需由本处汇总日志统一覆盖
        //   - 与制衡/定品/结姻等技能模式一致：技能类负责输出汇总日志含弃牌明细
        //   - 结果日志不重复"发动【猛进】"前缀（激活日志已在上方输出），与刚烈模式一致
        e.log(`【猛进】${e.getPlayerLogName(source)} 弃置了${e.getPlayerLogName(target)}的${Utils.formatCard(discardedCard)}`, 'card', {
            playerId: source.id,
            targetId: target.id,
            card: discardedCard.toJSON ? discardedCard.toJSON() : discardedCard
        });
        await e.discardCard(target, discardedCard, { reason: 'mengjin', silentLog: true });

        return {
            success: true,
            triggered: true,
            discardedCard: discardedCard.toJSON ? discardedCard.toJSON() : discardedCard
        };
    }

    /**
     * AI 决策：默认发动（弃置对方一张牌是收益高的）
     * - 目标无牌时（手牌 + 装备 = 0）已在外层拦截（allCards.length === 0）
     */
    aiShouldActivate(player, context, gameState) {
        const target = context?.target;
        if (!target || target.isDead) {
            return { activate: false, reason: 'no_valid_target' };
        }
        // target 至少有一张牌
        const hasHandCard = target.handCards && target.handCards.length > 0;
        const hasEquip = EQUIP_SLOTS.some(slot => target.equipments?.[slot]);
        if (!hasHandCard && !hasEquip) {
            return { activate: false, reason: 'no_cards_to_discard' };
        }
        return { activate: true, reason: 'discard_opponent_card' };
    }
}

/**
 * 猛进技能元数据
 * 与 shared/skills.js 中的 mengjin 元数据完全一致
 */
export const MENGJIN_META = {
    id: 'mengjin',
    name: '猛进',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['afterShaDodged'],
    revealBehavior: 'prompt',
    description: '当你使用的【杀】被其他角色使用的【闪】抵消时，你可以弃置该角色的一张牌。'
};
