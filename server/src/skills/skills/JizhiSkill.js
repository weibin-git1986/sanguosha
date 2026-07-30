/**
 * JizhiSkill - 集智（黄月英）
 *
 * 技能描述：当你使用普通锦囊牌时，你可以摸一张牌。
 * 技能类型：主动技（使用普通锦囊后询问发动）
 * 触发时点：onUseTrick（使用锦囊牌时）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 GameEngine.handleTimingOnUseTrick 中的集智分支 (GameEngine.js:5223-5251)
 * - **官方规则修复**：[三国杀技能规则对齐审核报告_v2.md:227](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L227)
 *   旧实现未限"普通锦囊"（card.type==='trick' 包含延时锦囊），新类加 trickType==='normal' 限制
 * - 不限次（maxUses: null）
 * - 复用 GameEngine.drawCardsAsync 摸牌通用操作（P5 摸牌统一入口）
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 *
 * 时点设计：
 * - 用 onUseTrick（使用锦囊牌时点，已存在）
 * - GameEngine.handleTimingOnUseTrick 加 skillMigration.jizhi 守卫
 *
 * AI 决策（默认：使用普通锦囊时几乎无成本，摸 1 张牌是白拿）
 * 旧实现没有 AI 决策，集智总是询问人类玩家；新类 aiShouldActivate 保持"几乎总是 true"
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.jizhi 开关切换）：
 * - GameEngine.handleTimingOnUseTrick 中的 '集智' case (GameEngine.js:5227-5250)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='useTrick'（无 'normal' 限制）
 * - 服务端类化用 onUseTrick + trickType==='normal' 限制
 * - 客户端 handleJizhi 错把 effect 标 'card_conversion'（[v2:117](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L117)）
 * - 客户端未限"普通锦囊"（[v2:227](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L227)）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class JizhiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onUseTrick']  // 使用锦囊牌时
        }, engine);
    }

    /**
     * 使用锦囊时点：集智发动逻辑
     * 完美复刻 GameEngine.handleTimingOnUseTrick 中的集智分支
     *
     * @param {object} ctx - onUseTrick 上下文 { player, card, cardKey, ... }
     * @param {Player} player - 使用锦囊的玩家
     */
    async onUseTrick(ctx, player) {
        // 1. 必传字段检查
        if (!player || player.isDead) return;
        const { card, cardKey } = ctx || {};
        if (!card) return;

        // 架构修复（P1）：triggerTiming 阶段2 按座次遍历所有玩家
        // 集智只对"使用锦囊的玩家"生效，非使用锦囊玩家的集智实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;

        // 2. **官方规则限制：仅普通锦囊触发**（修复 v2:227 bug）
        //    - card.trickType === 'normal' → 普通锦囊
        //    - card.trickType === 'delay'  → 延时锦囊（不含）
        //    - 兼容：如果字段缺失，按 type==='trick' + 不是延时锦囊 key 兜底判断
        const delayCardKeys = ['lebusishu', 'bingliang', 'shandian'];
        const isNormalTrick = card.trickType === 'normal'
            || (card.type === 'trick' && !delayCardKeys.includes(cardKey));
        if (!isNormalTrick) return;

        const e = this.engine;

        // 3. 询问发动
        const useJizhi = await e.askSkillUse(player, {
            responseType: 'jizhi',
            skillName: '集智',
            reason: '是否发动【集智】摸一张牌？'
        });
        if (!useJizhi) return;

        // 4. 暗双将亮将
        e.checkAndRevealForSkill(player, '集智');

        // 第 27 批修复（2026-07-09）：日志时序对齐 + 去重
        // 原实现：先 drawCardsAsync（内部输出摸牌日志）后输出"发动【集智】，摸一张牌"
        //   → 时序颠倒（摸牌日志在技能发动日志之前）+ 摸牌信息重复
        // 修复：先输出"发动【集智】"日志，再 drawCardsAsync（摸牌日志由 drawCardsAsync 统一输出）
        e.log(`${e.getPlayerLogName(player)} 发动【集智】`, 'skill', {
            playerId: player.id,
            skill: 'jizhi'
        });
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jizhi',
            result: { success: true, triggered: true }
        });

        // 5. 摸一张牌（P5 摸牌流程统一，2026-06-11：走 executeDraw 触发完整时点）
        await e.drawCardsAsync(player, 1, {
            phase: 'skill',
            reason: 'jizhi'
        });
    }

    /**
     * AI 决策：使用普通锦囊时几乎无成本（摸 1 张牌是白拿），所以几乎总是发动
     * - 仅当牌堆可能为空时（剩余牌 < 1）才不发动
     */
    aiShouldActivate(player, context, gameState) {
        // 检查牌堆剩余牌数（context 中可能传入 deckSize）
        const deckSize = (this.engine && this.engine.deck && this.engine.deck.cards)
            ? this.engine.deck.cards.length
            : (context && context.deckSize) || 999;
        if (deckSize < 1) {
            return { activate: false, reason: 'deck_empty' };
        }
        return { activate: true, reason: 'free_card' };
    }
}

/**
 * 集智技能元数据
 * 与 shared/skills.js 中的 jizhi 元数据完全一致
 */
export const JIZHI_META = {
    id: 'jizhi',
    name: '集智',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['onUseTrick'],  // 使用锦囊牌时
    revealBehavior: 'prompt',
    description: '当你使用一张非延时性锦囊牌时，你可以摸一张牌。'
};
