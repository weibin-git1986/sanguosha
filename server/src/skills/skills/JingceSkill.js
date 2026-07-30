/**
 * JingceSkill - 精策（郭淮/孙资）
 *
 * 技能描述：出牌阶段结束时，若你本回合使用的牌数量大于或等于你当前体力值，
 *           你可以摸两张牌。
 * 技能类型：主动技（type: 'active'，元数据字段 type 为 active）
 * 触发时点：playAfter（出牌阶段结束时点）
 * 触发条件：本回合使用的牌数 cardsUsedThisTurn >= player.hp
 * 效果：摸两张牌
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 GameEngine.handleTimingPlayAfter 中精策的完整逻辑
 * - 旧实现位置在 GameEngine.js:4881-4914（硬编码反模式）
 * - 状态：每出牌阶段自动检查 + 询问，不需持久化状态
 * - 复用 SkillExecutor.askSkillUse 通用网络通信
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将基础设施
 * - 复用 player.drawCards 摸牌通用操作
 *
 * 时点设计：
 * - 用 `playAfter`（出牌阶段结束时点，已存在）
 * - 跟英姿/裸衣共用 `beforeDrawPhase` 类似，技能自管阶段时点的子逻辑
 * - 玩家无需主动发动（不像苦肉/英姿），是"阶段结束自动检测 + 条件满足时询问"
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.jingce 开关切换）：
 * - GameEngine.handleTimingPlayAfter (GameEngine.js:4881-4914)
 * - SkillExecutor.executeJingce (SkillExecutor.js:2552-, 已死代码)
 * - OnlineSkillHandler.executeJingce (OnlineSkillHandler.js:511-, 已死代码)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 UI 显隐由 trigger 决定（trigger=endPhase），本技能 trigger='endPhase'，
 *   客户端会在出牌阶段结束时显示提示——不影响服务端类化逻辑。
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class JingceSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['playAfter']  // 出牌阶段结束时点
        }, engine);
    }

    /**
     * 出牌阶段结束：精策发动逻辑
     * 完美复刻 GameEngine.handleTimingPlayAfter 中精策的完整流程
     *
     * @param {object} phaseCtx - 出牌阶段上下文 { player, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onPlayAfter(phaseCtx, player) {
        const e = this.engine;

        // 架构修复（P2）：triggerTiming 阶段2 按座次遍历所有玩家
        // 精策只对"当前回合玩家"生效，非回合玩家的精策实例直接跳过
        if (!this.isOwnedBy(phaseCtx.player)) return;

        // 1. 触发条件：本回合使用牌数 >= 体力值
        const cardsUsedThisTurn = player.cardsUsedThisTurn || 0;
        if (cardsUsedThisTurn < player.hp) return;

        // 2. 询问发动
        const useJingce = await e.askSkillUse(player, {
            responseType: 'jingce',
            skillName: '精策',
            reason: `是否发动【精策】摸两张牌？`
        });

        if (!useJingce) return;

        // 3. 暗双将亮将
        e.checkAndRevealForSkill(player, '精策');

        // 第 31 批修复（2026-07-10）：技能声明日志在效果之前输出（与 JizhiSkill 第 27 批修复一致）
        // 摸牌细节由 drawCardsAsync 内部统一输出
        e.log(`${e.getPlayerLogName(player)} 发动【精策】`, 'skill', {
            playerId: player.id,
            skill: 'jingce',
            cardsUsed: cardsUsedThisTurn
        });
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jingce',
            result: { success: true, triggered: true, drawCount: 2 }
        });

        // 4. 摸两张牌（P5 摸牌流程统一，2026-06-11：走 executeDraw 触发完整时点）
        const drawResult = await e.drawCardsAsync(player, 2, {
            phase: 'skill',
            reason: 'jingce'
        });
        const drawn = drawResult.cards || [];
    }

    /**
     * AI 决策
     * 精策没有专门的 AI 决策（默认走 askSkillUse 通用 AI 决策）。
     * 满足条件（cardsUsedThisTurn >= player.hp）时 AI 默认发动摸牌。
     */
    aiShouldActivate(player, context, gameState) {
        const cardsUsedThisTurn = player.cardsUsedThisTurn || 0;
        if (cardsUsedThisTurn < player.hp) {
            return { activate: false, reason: 'cards_used_less_than_hp' };
        }
        // 满足条件，默认发动（白拿2张牌）
        return { activate: true, reason: 'draw_extra_cards' };
    }

    /**
     * 精策无目标（对自身发动）
     */
    aiSelectTarget(player, candidates, context, gameState) {
        return null;
    }
}

/**
 * 精策技能元数据
 * 与 shared/skills.js 中的 jingce 元数据完全一致
 */
export const JINGCE_META = {
    id: 'jingce',
    name: '精策',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'SELF',
    triggers: ['playAfter'],  // 出牌阶段结束时点
    revealBehavior: 'prompt',
    description: '出牌阶段结束时，若你本回合使用的牌数量大于或等于你当前体力值，你可以摸两张牌。'
};
