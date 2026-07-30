/**
 * CixiongSkill - 雌雄双股剑（武器装备技能）
 *
 * 技能描述：装备后，当你使用【杀】指定异性目标后，该目标可以弃置一张手牌，或让你摸一张牌。
 * 技能类型：装备技能（半主动 — 被指定的目标选择触发）
 * 触发时点：afterTargeted（杀指定目标后时点）
 *
 * 设计说明（P25 装备技能类化迁移 — 批次 3）：
 * - 复用 GameEngine.requestResponse 统一接口（与现有"选手牌"调用同模式）
 * - 修复问题：原实现自行 emit response_required + waitForResponse（line 98-106），未走统一路径
 * - 选牌逻辑（line 115-120）已用 requestResponse，保留
 * - 让攻击者摸牌改用 GameEngine.drawCardsAsync 统一入口（走完整 6 个时点）
 *
 * 官方规则：
 * - 雌雄双股剑：装备后使用【杀】指定异性目标后，目标选一项
 * - "异性"= 攻击者与目标性别不同
 * - 目标手牌 = 0：只能让攻击者摸牌
 * - 目标弃手牌：弃任意一张手牌
 * - 目标让摸牌：攻击者摸一张牌
 *
 * 时点设计：
 * - afterTargeted 时点（已存在，ShaUseSystem.executeSha 中 triggerTiming 触发）
 * - dispatch 给 attacker（攻击者），CixiongSkill 是装备技能挂在 attacker 身上
 * - attacker 视角：判断是否装备 cixiong + 目标是否异性 + 询问 target
 *
 * 玩家交互：复用 GameEngine.requestResponse 统一接口
 *   - AI 用 aiDecide 回调（手牌 > 0 弃牌，否则让摸）
 *   - 玩家：emit('response_required') + waitForResponse（统一封装）
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - ShaUseSystem.executeSha 中的雌雄双股剑分支（line 91-139）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS, isShaCard } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

export class CixiongSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['afterTargeted']
        }, engine);
    }

    /**
     * 检查玩家是否装备雌雄双股剑
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.weapon &&
            player.equipments.weapon.key === 'cixiong'
        );
    }

    /**
     * afterTargeted 时点：装备雌雄双股剑 → 让目标选弃手牌/让摸
     * 复用 GameEngine.requestResponse 统一接口（与 LiuliSkill/原内联代码选牌同模式）
     *
     * @param {object} ctx - afterTargeted 上下文
     *   { source, target, cardKey, card, redirected, newTarget }
     * @param {Player} player - 攻击者（雌雄双股剑装备者）
     */
    async onAfterTargeted(ctx, player) {
        if (!ctx || !player || player.isDead) return;
        // 修复（2026-07-14）：原硬编码 ctx.cardKey !== 'sha' 只匹配普通杀，
        // 遗漏火杀(huosha)/雷杀(leisha)/冰杀(bing_sha)。改用 isShaCard 公共设施统一判断。
        if (!isShaCard(ctx.cardKey)) return;
        if (ctx.redirected) return;  // 已被流离转移的杀不再触发（避免循环）

        const { source, target } = ctx;
        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 雌雄双股剑只对"攻击者"生效，非攻击者的雌雄双股剑实例直接跳过
        if (!this.isOwnedBy(source)) return;
        if (!target || target.isDead) return;

        // 检查目标是否异性
        if (player.gender === undefined || target.gender === undefined) return;
        if (player.gender === target.gender) return;

        const e = this.engine;
        // Bug 13（2026-07-25）：完善触发日志，补充目标信息
        e.log(`${e.getPlayerLogName(player)} 装备【雌雄双股剑】，对${e.getPlayerLogName(target)}触发效果`, 'skill', {
            playerId: player.id, targetId: target.id, skillId: 'cixiong'
        });

        const targetHandCards = target.handCards || [];

        // 复用 GameEngine.requestResponse 统一接口（与 LiuliSkill 选牌同模式）
        const cixiongResp = await e.requestResponse(target, {
            responseType: 'cixiong',
            reason: `${player.name} 对你发动【雌雄双股剑】，请选择一项：弃置一张手牌，或让对方摸一张牌`,
            extraEmitData: {
                yesText: '弃置一张手牌',
                noText: '让对方摸一张牌',
                hasHandCards: targetHandCards.length > 0
            },
            aiDecide: async () => {
                // AI 优先弃手牌（白送一张比自己手牌更划算 — 让对方摸牌是负收益）
                if (targetHandCards.length > 0) {
                    return { response: 'discard' };
                }
                return { response: 'draw' };
            }
        });

        const choice = cixiongResp.response === 'discard' ? 'discard' : 'draw';

        if (choice === 'discard' && targetHandCards.length > 0) {
            // 选哪张手牌
            const pickResp = await e.requestResponse(target, {
                responseType: 'cixiong_discard',
                reason: '雌雄双股剑效果：请选择一张手牌弃置',
                extraEmitData: { handCardIds: targetHandCards.map(c => c.id) },
                aiDecide: async () => {
                    // 修复 P0：原随机选一张，改为选价值最低的（目标自己弃牌，保留高价值牌）
                    // 走目标的技能修饰器（self_discard 场景）
                    const lowest = this.pickLowestValueCards(targetHandCards, target, 1, {
                        evaluator: target,
                        scenario: 'self_discard',
                        gameState: this.engine?.getGameState?.()
                    });
                    return { card: lowest[0] || targetHandCards[0] };
                }
            });
            let discardCard = pickResp.cardId ? targetHandCards.find(c => c.id === pickResp.cardId) : null;
            if (!discardCard) discardCard = targetHandCards[0];

            // Bug 13（2026-07-25）：补齐选择日志（因果顺序：先选择后弃置）
            e.log(`${e.getPlayerLogName(target)} 选择弃置一张手牌`, 'card', {
                playerId: target.id, skillId: 'cixiong', choice: 'discard'
            });

            if (discardCard) {
                e.log(`${e.getPlayerLogName(target)} 弃置了${Utils.formatCard(discardCard)}`, 'card', {
                    playerId: target.id, cardId: discardCard.id
                });
                await e.discardCard(target, discardCard, { reason: 'cixiong', silentLog: true });
            }
        } else {
            // Bug 13（2026-07-25）：修正日志顺序（先选择后摸牌），让因果顺序合理
            //   原实现先 drawCardsAsync 后输出选择日志，导致"摸牌日志"出现在"选择日志"之前，因果倒置
            //   新实现：先输出选择日志，再走 drawCardsAsync（摸牌日志由 CardFlowSystem.executeDraw 内部输出）
            e.log(`${e.getPlayerLogName(target)} 选择让${e.getPlayerLogName(player)}摸一张牌`, 'card', {
                playerId: target.id, skillId: 'cixiong', choice: 'draw'
            });
            // 走 drawCardsAsync 统一入口（触发完整 6 个时点，并由内部输出摸牌日志含具体牌信息）
            await e.drawCardsAsync(player, 1, { reason: 'cixiong' });
        }
    }
}

/**
 * 雌雄双股剑技能元数据
 */
export const CIXIONG_META = {
    id: 'cixiong',
    name: '雌雄双股剑',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['afterTargeted'],
    revealBehavior: 'auto',
    description: '装备后，当你使用【杀】指定异性目标后，该目标可以弃置一张手牌，或让你摸一张牌。'
};
