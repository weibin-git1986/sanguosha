/**
 * YijiSkill - 遗计（郭嘉）
 *
 * 技能描述：你受到1点伤害后，可以摸两张牌，然后你可以将这两张牌交给任意角色。
 *
 * 技能类型：ActiveSkill（"可以"语义主动发动）+ 触发型
 * 触发时点：afterDamage（受到伤害后时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 17 批 17.1）：
 * - 完美复刻 SkillExecutor.executeYiji 旧实现（SkillExecutor.js:757-821, 64 行）
 * - **官方规则完全对齐**（2026-06-12 用户硬约束审核，三国杀完整规则.md:216）：
 *   - ✅ "你受到1点伤害后"（每次伤害触发）
 *   - ✅ "可以"语义 → 询问玩家
 *   - ✅ "摸两张牌"（按伤害点数的两倍，amount=1 时摸 2）
 *   - ✅ "然后你可以将这两张牌交给任意角色"——每张牌可独立选择任意存活角色
 *   - ✅ revealBehavior = 'prompt'（与元数据一致）
 * - **P5 摸牌流程统一**（2026-06-11）：摸 2 张走 drawCardsAsync 触发完整 6 个时点
 *
 * 死代码清理（已完成，2026-06-12 第 17 批）：
 * - SkillExecutor.executeYiji (SkillExecutor.js:757-821) 64 行旧函数体完全删除
 * - SkillExecutor.registerHandler('yiji') 旧绑定 → 改为 lambda 返回错误 stub
 * - GameEngine.handleTimingAfterDamage 中 '遗计' 内联代码（GameEngine.js:5564-5575, 12 行）完全删除
 * - 改为统一 dispatchTiming('afterDamage', context, target) 路由 + skillMigration.yiji 守卫
 *
 * AI 决策（用户决定 2026-06-12：智能 AI）：
 * - 发动条件：摸到牌后至少 1 张仍在手
 * - 给牌策略：优先给"友方"（isTeammate），按 (hp*10 - handCards.length) 排序（hp 低 + 手牌少优先）
 * - 若无友方：可以自己保留（targetId=null）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md 第 17 批记录）：
 * - 客户端 trigger='afterDamage'（与服务端元数据一致）
 * - 客户端 responseType='yiji' 需对齐（已记录在 clientMemory）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

export class YijiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: 'active',
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['afterDamage']
        }, engine);
    }

    /**
     * 暗将状态下允许时点触发（2026-07-25 架构修复）
     * 遗计亮将时机=自己受到伤害后询问发动（onAfterDamage 内部 checkAndRevealForSkill 亮将）
     * 重写返回 true，让 _collectTimingCandidates 的 isHidden 守卫放行
     */
    shouldDispatchWhenHidden() {
        return true;
    }

    /**
     * 受到伤害后时点：遗计发动
     * @param {object} ctx - afterDamage 上下文
     *   - target: 受到伤害的角色
     *   - source: 伤害来源
     *   - amount: 伤害值（按 2 倍摸牌）
     * @param {Player} self - 遗计拥有者（郭嘉）
     */
    async onAfterDamage(ctx, self) {
        if (!self || self.isDead) return;
        if (!self.hasSkill('遗计')) return;
        if (ctx.target?.id !== self.id) return;  // 仅自己受到伤害触发

        const e = this.engine;
        // 修复（2026-07-14）：原读 ctx.damage，但 DamageSystem.dealDamageAsync 触发 afterDamage
        //   时传递的 ctx 字段是 amount（见 DamageSystem.js:127），导致 ctx.damage 永远 undefined
        //   回退为 1，遗计只能按 1 点伤害摸 2 张，无法按实际伤害点数摸牌
        const damage = ctx.amount || 1;
        const drawCount = damage * 2;

        // 1. 询问（"可以"语义：玩家主动选择是否发动）
        const useYiji = await e.askSkillUse(self, {
            responseType: 'yiji',
            skillName: '遗计',
            reason: `你受到了${damage}点伤害，是否发动【遗计】摸${drawCount}张牌？`,
            sourcePlayerId: ctx.source?.id
        });
        if (!useYiji) return;

        // 2. 暗双将亮将
        e.checkAndRevealForSkill(self, '遗计');

        // 第 31 批修复（2026-07-10）：技能声明日志在效果之前输出（与 JizhiSkill 第 27 批修复一致）
        // 摸牌细节由 drawCardsAsync 内部统一输出
        e.log(`${e.getPlayerLogName(self)} 发动【遗计】`, 'skill', {
            playerId: self.id,
            skill: 'yiji',
            drawCount
        });
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'yiji',
            targets: [],
            result: { success: true, triggered: true, drawCount },
            timestamp: Date.now()
        });

        // 3. 摸 2*damage 张牌（走 P5 统一入口 drawCardsAsync 触发完整 6 个时点）
        const handBefore = self.handCards.length;
        const drawResult = await e.drawCardsAsync(self, drawCount, {
            phase: 'skill',
            reason: 'yiji'
        });
        const drawnCards = drawResult.cards;

        // 4. 可选分配（每张牌独立选择任意存活角色）
        const validTargets = e.players.filter(p => !p.isDead);
        if (validTargets.length === 0) return;

        for (const card of drawnCards) {
            // 检查卡牌是否仍在手牌
            const stillInHand = self.handCards.find(c => c.id === card.id);
            if (!stillInHand) continue;

            const targetResp = await e.requestPlayerChoice(self, 'yiji_distribute', {
                emitData: {
                    reason: `【遗计】请选择将${Utils.formatCard(card)}交给哪位玩家，或跳过自己保留`,
                    cardId: card.id,
                    cardName: card.name,
                    availableTargets: validTargets.map(p => ({ id: p.id, name: p.name }))
                },
                aiChoice: () => {
                    const allies = validTargets.filter(p => p.id !== self.id && e.isTeammate(self.id, p.id));
                    if (allies.length === 0) return { targetId: null };
                    allies.sort((a, b) => (a.hp * 10 - a.handCards.length) - (b.hp * 10 - b.handCards.length));
                    return { targetId: allies[0].id };
                },
                parseResponse: (resp) => {
                    if (resp.response === 'use' || resp.response === 'yiji_distribute') {
                        return { targetId: resp.targetId || null };
                    }
                    return { targetId: null };
                }
            });

            if (targetResp && targetResp.targetId && targetResp.targetId !== self.id) {
                const target = e.getPlayer(targetResp.targetId);
                if (target && !target.isDead) {
                    await this._giveCard(self, target, card, e);
                }
            }
        }
    }

    /**
     * 给牌辅助：走 P3 transfer 统一接口
     */
    async _giveCard(self, target, card, e) {
        const hb = self.handCards.length;
        await e.giveCardFromHand(self, card, target, { reason: 'yiji' });
        e.log(`${e.getPlayerLogName(self)} 将${Utils.formatCard(card)}交给了${e.getPlayerLogName(target)}`, 'skill', {
            playerId: self.id,
            skill: 'yiji',
            targetId: target.id
        });
        e.emit('card_transfer', {
            fromId: self.id,
            toId: target.id,
            cards: [card.toJSON ? card.toJSON() : card],
            reason: 'yiji',
            gameState: e.getGameState(),
            timestamp: Date.now()
        });
    }

    /**
     * AI 决策：受到伤害后默认发动（增益卡牌）
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        if (player.isDead) return { activate: false, reason: 'dead' };
        // 遗计是增益型技能，受伤后默认发动
        return { activate: true, reason: 'yiji_smart' };
    }
}

export const YIJI_META = {
    id: 'yiji',
    name: '遗计',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'ALLY',
    triggers: ['afterDamage'],
    revealBehavior: 'prompt',
    description: '你受到1点伤害后，可以摸两张牌，然后你可以将这两张牌交给任意角色。',
    heroId: 'guojia',
    isLordSkill: false
};
