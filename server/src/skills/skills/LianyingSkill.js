/**
 * LianyingSkill - 连营（陆逊）
 *
 * 技能描述：每当你失去最后一张手牌时，你可以摸一张牌。
 * 技能类型：主动技（失去最后一张手牌时询问发动）
 * 触发时点：cardLost_after（卡牌转移系统新增的"失去手牌后"时点）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 GameEngine.js:5071-5090 的散落实现（原 isHandCardsEmpty 判断 + askSkillUse）
 * - **时点路由修复**：原实现散落在多处（afterHandCardLost、useCardFromHand 等），
 *   新类统一挂 cardLost_after 时点，覆盖所有"失去手牌"路径
 * - 触发条件：handCards.length === 0（即"失去最后一张手牌"）
 * - 复用 GameEngine.drawCardsAsync 摸牌通用操作（P5 摸牌统一入口）
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 *
 * 时点设计：
 * - 用 cardLost_after（卡牌转移系统第 5 批新增，2026-06-10）
 * - 现有实现是空占位（[CardFlowSystem.js:4741](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/CardFlowSystem.js#L4741)），
 *   需要在 GameEngine.js 中真正路由到 SkillRegistry
 * - GameEngine.handleTimingCardLostAfter 加 skillMigration.lianying 守卫
 *
 * AI 决策（默认：手牌 0 是刚需，摸 1 张牌是白拿）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.lianying 开关切换）：
 * - GameEngine.js:5071-5090 散落实现
 * - SkillExecutor.executeLianying (SkillExecutor.js:1493)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端实现 lianying 是 useCardFromHand 路径，未覆盖其他失去手牌场景
 * - 客户端 trigger='playPhase' 不准确（应是 "loseLastHandCard"）
 * - 服务端类化用 cardLost_after + handCards.length === 0 触发，覆盖全路径
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class LianyingSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.TRIGGER,  // 触发技：失去最后手牌时触发，非出牌阶段主动发动
            triggers: ['cardLost_after']  // 失去手牌后时点
        }, engine);
    }

    /**
     * 失去手牌后时点：连营发动逻辑
     * 完美复刻 GameEngine.js:5071-5090 的散落实现
     *
     * 注意：时点名 `cardLost_after` 含下划线，对应方法名 `onCardLost_After`（下划线保留）
     * 由 SkillRegistry._timingToMethodName 自动转换
     *
     * @param {object} ctx - cardLost_after 上下文 { player, cards, destination, ... }
     * @param {Player} player - 失去手牌的玩家
     */
    async onCardLost_After(ctx, player) {
        // 1. 必传字段检查
        if (!player || player.isDead) return;
        const { cards } = ctx || {};
        if (!Array.isArray(cards) || cards.length === 0) return;

        // 架构修复（P1）：triggerTiming 阶段2 按座次遍历所有玩家
        // 连营只对"失去手牌的玩家"生效，非失去牌玩家的连营实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;

        // 2. **官方规则触发条件：失去最后一张手牌**
        //    失去 1 张及以上牌后，handCards 长度为 0（原来可能只有 cards.length 张）
        if (player.handCards.length !== 0) return;

        // 3. 排除自损路径（如果没有源/接受方时跳过 — 项目特殊规则）
        //    官方规则不限制 source/destination（弃牌、被夺、给人均可触发）
        //    但项目中有"被使用"时也触发，会导致"用完最后一张杀也能连营"
        //    → 保持宽口径：只要 handCards.length===0 即可触发

        const e = this.engine;

        // 4. 询问发动
        const useLianying = await e.askSkillUse(player, {
            responseType: 'lianying',
            skillName: '连营',
            reason: '是否发动【连营】摸一张牌？'
        });
        if (!useLianying) return;

        // 5. 暗双将亮将
        e.checkAndRevealForSkill(player, '连营');

        // 第 31 批修复（2026-07-10）：技能声明日志在效果之前输出（与 JizhiSkill 第 27 批修复一致）
        // 摸牌细节由 drawCardsAsync 内部统一输出
        // 原问题：声明日志在 drawCardsAsync 之后且包在 if(cards.length>0) 内，导致时序颠倒+摸0张时声明日志缺失
        e.log(`${e.getPlayerLogName(player)} 发动【连营】`, 'skill', {
            playerId: player.id,
            skill: 'lianying'
        });
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'lianying',
            result: { success: true, triggered: true }
        });

        // 6. 摸一张牌（P5 摸牌流程统一，2026-06-11：走 executeDraw 触发完整时点）
        const drawResult = await e.drawCardsAsync(player, 1, {
            phase: 'skill',
            reason: 'lianying'
        });
    }

    /**
     * AI 决策：手牌 0 → 摸 1 张牌是刚需，无脑发动
     * - 仅当牌堆可能为空时不发动
     */
    aiShouldActivate(player, context, gameState) {
        const deckSize = (this.engine && this.engine.deck && this.engine.deck.cards)
            ? this.engine.deck.cards.length
            : (context && context.deckSize) || 999;
        if (deckSize < 1) {
            return { activate: false, reason: 'deck_empty' };
        }
        return { activate: true, reason: 'hand_empty_need_card' };
    }
}

/**
 * 连营技能元数据
 * 与 shared/skills.js 中的 lianying 元数据完全一致
 */
export const LIANYING_META = {
    id: 'lianying',
    name: '连营',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.TRIGGER,  // 触发技：失去最后手牌时触发，非出牌阶段主动发动
    targetType: null,
    triggers: ['cardLost_after'],
    revealBehavior: 'prompt',
    description: '每当你失去最后一张手牌时，你可以摸一张牌。'
};
