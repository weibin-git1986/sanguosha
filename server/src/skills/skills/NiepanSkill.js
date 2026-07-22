/**
 * NiepanSkill - 涅槃（庞统）
 *
 * 技能描述：限定技，当你处于濒死状态时，你可以弃置你区域里的所有牌，回复体力至3点，
 *           摸三张牌，将武将牌翻至正面朝上并重置武将牌上的所有铁索连环状态。
 * 技能类型：**限定技** + 濒死特殊技能
 * 触发时点：onDyingAskSpecialty（濒死救援技能时点）
 *
 * 官方规则对齐（[三国杀完整规则.md]）：
 * - 限定技：整局游戏只能使用一次（TurnManager.SKILL_LIMITS['niepan'] = { limit: 1, scope: 'game' }）
 * - 濒死状态才能发动（dyingTarget.hp <= 0）
 * - 弃置**所有区域**的牌：手牌 + 装备区 + 判定区
 * - 回复体力至 3 点（不能超过 maxHp）
 * - 摸三张牌
 * - 翻回正面（flipped = false）
 * - 重置铁索连环状态（chained = false）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 旧实现 SkillExecutor.executeNiepan (line 1175-1254) + OnlineSkillHandler.executeNiepan (line 589-630)
 * - 新类化后：完整执行弃所有牌 + 摸3张 + hp=3 + 翻面 + 重置连环
 * - 触发时点：onDyingAskSpecialty（与急救/酒诗分离，用户决定 2026-06-11）
 *   - onDyingAskCard = 救援卡（桃/酒/红色手牌当桃/酒诗当酒）
 *   - onDyingAskSpecialty = 救援技能（限定技/觉醒技/特殊机制：涅盘）
 *
 * 卡牌处理（统一入口）：
 * - 手牌弃置走 `e.loseCardsFromHandAsync(player, cards, { destination: 'discard', reason: 'niepan' })`
 * - 装备区/判定区走 `e.discardCard(player, card, { reason: 'niepan', from: 'equip'/'judge' })`
 * - 摸牌走 `e.gainCardsToHandAsync(player, cards, { reason: 'niepan' })`
 *
 * AI 决策（用户决定 2026-06-11）：
 * - 濒死目标是自己 + 本局未用过涅盘 + 有牌可弃 → 发动
 *
 * 旧实现位置（将被替换）：
 * - SkillExecutor.executeNiepan (SkillExecutor.js:1175-1254) → 死代码清理
 * - OnlineSkillHandler.executeNiepan (OnlineSkillHandler.js:589-630) → 死代码清理
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端需补 NiepanSkill 等价类 + onDyingAskSpecialty 时点订阅
 * - 客户端 AI 策略需对齐服务端
 */

import { LimitedSkill, SKILL_SOURCES, SKILL_BEHAVIORS, SKILL_TYPES } from '../BaseSkill.js';

export class NiepanSkill extends LimitedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: SKILL_TYPES.LIMITED,        // 限定技
            behavior: SKILL_BEHAVIORS.ACTIVE, // 玩家主动发动
            triggers: ['onDyingAskSpecialty'] // 濒死特殊技能时点
        }, engine);
    }

    /**
     * 濒死特殊技能时点：涅盘发动逻辑
     *
     * GameEngine.rescueDyingAsync 在濒死时路由调用：
     *   await this.triggerTiming('onDyingAskSpecialty', { player, currentPlayer, dyingTarget, isSelf, isNotPlayerTurn })
     *
     * @param {object} ctx - 激活上下文
     * @param {Player} player - 发动技能的玩家
     */
    async onDyingAskSpecialty(ctx, player) {
        const e = this.engine;
        const currentPlayer = ctx.currentPlayer || e.getCurrentPlayer();
        const dyingTarget = ctx.dyingTarget || ctx.target;

        if (!dyingTarget || dyingTarget.isDead || dyingTarget.hp > 0) {
            return; // 濒死已解除
        }

        // 1. 限制：仅限濒死目标自己
        const isSelf = player.id === dyingTarget.id;
        if (!isSelf) return;

        // 2. 限定技检查（基类 LimitedSkill.canUse 已检查 usedInGame，但 GameEngine 仍走 checkSkillLimit 兜底）
        if (!this.canUse(player)) {
            return; // 已使用过涅盘
        }

        // 3. 暗双将亮将
        e.checkAndRevealForSkill(player, '涅槃');

        // 4. 询问发动
        // 修复（2026-07-21 Bug 11 P2）：传 sourcePlayerId + extraEmitData.dyingPlayerId
        //   让 askSkillUse 自动注入 context.dyingTarget，aiShouldActivate 只读不补
        const useNiepan = await e.askSkillUse(player, {
            responseType: 'niepan',
            skillName: '涅槃',
            reason: `你处于濒死状态，是否发动【涅槃】？弃所有牌，回复体力至3，摸3张牌`,
            sourcePlayerId: dyingTarget.id,
            extraEmitData: { dyingPlayerId: dyingTarget.id }
        });
        if (!useNiepan) return;

        // 第 31 批修复（2026-07-10）：技能声明日志在所有效果之前输出（与 JizhiSkill 第 27 批修复一致）
        // 原问题：汇总日志在弃牌+翻面+摸牌+回血之后输出，导致摸牌日志先于技能声明日志
        e.log(`${e.getPlayerLogName(player)} 发动【涅槃】`, 'skill', {
            playerId: player.id,
            skill: 'niepan'
        });
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'niepan',
            targets: [],
            message: '涅槃：濒死自救',
            result: { success: true, triggered: true, isLimited: true }
        });

        // 5. 收集所有需要弃置的牌
        const handCardsToDiscard = [...(player.handCards || [])];
        const equipCardsToDiscard = [];
        if (player.equipments) {
            for (const slot of ['weapon', 'armor', 'horsePlus', 'horseMinus']) {
                const card = player.equipments[slot];
                if (card) equipCardsToDiscard.push({ card, from: 'equip' });
            }
        }
        const judgeCardsToDiscard = [];
        if (player.judgeCards && player.judgeCards.length > 0) {
            for (const card of [...player.judgeCards]) {
                judgeCardsToDiscard.push({ card, from: 'judge' });
            }
        }

        // 6. 弃置手牌（走统一入口 loseCardsFromHandAsync）
        if (handCardsToDiscard.length > 0) {
            await e.loseCardsFromHandAsync(player, handCardsToDiscard, {
                reason: 'niepan',
                destination: 'discard',
                // 第 31 批修复（2026-07-10）：声明日志已提前输出，此处不重复输出弃牌日志
                silentLog: true
            });
        }

        // 7. 弃置装备/判定区（不通过 loseCardsFromHandAsync，直接 e.discardCard）
        for (const { card, from } of [...equipCardsToDiscard, ...judgeCardsToDiscard]) {
            await e.discardCard(player, card, { reason: 'niepan', from });
        }

        // 8. 翻面（flipped → false）+ 重置铁索连环
        // 第 19 批（2026-06-12）：涅盘重置连环走 ChainStateSystem（按用户对涅盘的"按效果描述处理"决策）
        // - 涅盘重置连环是涅盘自己定义的效果，**应**触发 beforeUnchain / afterUnchain 时点
        // - 走 unchainPlayerAsync 会触发法恩等技能（如果实现）
        // - 当前**没有**技能监听 afterUnchain（按官方规则"翻面或横置"——"解除横置"不触发法恩）
        if (player.flipped) {
            await e.flipStateSystem.unflipPlayerAsync(player, {
                reason: 'niepan',
                source: player,
                skill: 'niepan'
            });
        }
        if (player.chained) {
            await e.chainStateSystem.unchainPlayerAsync(player, {
                reason: 'niepan',
                source: player,
                skill: 'niepan'
            });
        }

        // 9. 摸 3 张牌
        // 第 28 批修复（2026-07-09）：改用统一入口 drawCardsAsync
        //   - 旧实现走 e.deck.draw() + gainCardsToHandAsync，违反 P5 硬约束"禁止 deck.draw + handCards.push 模式"
        //   - drawCardsAsync 委托给 CardFlowSystem.executeDraw，触发完整 6 个摸牌时点 + emit card_draw
        //   - 内部已调 gainCardsToHandAsync，不需要再单独调
        const drawResult = await e.drawCardsAsync(player, 3, {
            phase: 'skill',
            reason: 'niepan'
        });
        const drawnCards = drawResult.cards || [];

        // 10. 回复体力至 3 点（特殊 amount = 恢复至满血）
        //     第 31 批 P31b（2026-06-15）：统一调 HealSystem.healAsync（amount=3），不再硬编码
        //     涅槃是"恢复至 3 点"语义（不是 +1 点），amount = maxHp(3) - hp
        const targetMaxHp = 3;  // 涅槃固定回至 3 点
        const healAmount = Math.max(0, targetMaxHp - player.hp);
        // 始终调 healAsync（让 maxHp 修正统一走底层）；amount=0 时底层会跳过
        await e.healSystem.healAsync(player, player, targetMaxHp - player.hp, {
            reason: 'niepan',
            skill: 'niepan'
            // 第 31 批修复（2026-07-10）：移除 skipLog=true，让 HealSystem 输出回血日志
            // 原汇总日志已移除（声明日志提前），回血信息由 HealSystem 统一输出
        });

        // 11. [已移除] 汇总日志 + emit — 第 31 批修复（2026-07-10）
        //   声明日志和 emit 已提前到步骤4（询问通过后），此处不再重复
        //   摸牌细节由 drawCardsAsync 内部统一输出，回血细节由 HealSystem 统一输出

        // 12. 标记限定技已使用（基类 LimitedSkill 维护）
        this.markUsed(player);

        // 13. 记录技能使用（兼容旧 TurnManager.checkSkillLimit 路径）
        const limit = e.getSkillLimit('niepan');
        if (limit) {
            e.recordSkillUsed(player.id, 'niepan', limit.scope);
        }
    }

    /**
     * AI 决策（用户决定 2026-06-11）：
     * - 濒死目标是自己 + 本局未用过涅盘 → 发动
     * - 不发动条件：濒死目标不是自己 / 已用过涅盘
     */
    aiShouldActivate(player, context, gameState) {
        const e = this.engine;
        // 修复（2026-07-21 Bug 11 P2）：直接读 context.dyingTarget（askSkillUse 已统一注入）
        //   原实现：`context?.dyingTarget || context?.source` 兼容读取（hack）
        //   修复：onDyingAskSpecialty 调 askSkillUse 时已传 extraEmitData.dyingPlayerId，
        //     askSkillUse 自动解析注入 context.dyingTarget，技能类只读不补
        const dyingTarget = context?.dyingTarget;

        // 1. 濒死目标检查
        if (!dyingTarget || dyingTarget.isDead || dyingTarget.hp > 0) {
            return { activate: false, reason: 'no_dying_target' };
        }

        // 2. 仅限自救
        if (dyingTarget.id !== player.id) {
            return { activate: false, reason: 'not_self_rescue' };
        }

        // 3. 限定技检查
        if (!this.canUse(player)) {
            return { activate: false, reason: 'limited_skill_used' };
        }

        return { activate: true, reason: 'self_rescue_via_niepan' };
    }
}

/**
 * 涅槃技能元数据
 * 与 shared/skills.js 中的 niepan 元数据完全一致
 */
export const NIEPAN_META = {
    id: 'niepan',
    name: '涅槃',
    source: SKILL_SOURCES.HERO,
    type: 'limited',                // 限定技
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'dying_self',
    triggers: ['onDyingAskSpecialty'],  // 濒死特殊技能时点
    revealBehavior: 'prompt',
    isConvert: false,                // 涅盘不是卡牌转换
    isLordSkill: false,
    isLimited: true,
    description: '限定技，当你处于濒死状态时，你可以弃置你区域里的所有牌，回复体力至3点，摸三张牌，将武将牌翻至正面朝上并重置武将牌上的所有铁索连环状态。'
};
