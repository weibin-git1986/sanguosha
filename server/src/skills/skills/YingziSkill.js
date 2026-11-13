/**
 * YingziSkill - 英姿（周瑜）
 *
 * 技能描述：摸牌阶段，你可以多摸一张牌。
 * 技能类型：主动技（type: 'active'）
 * 触发时点：摸牌阶段的 beforeDrawPhase（与裸衣共用同一时点，按注册顺序处理）
 * 效果：摸牌数 +1
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 DrawPhaseSystem.handleTimingBeforeDrawPhase 中英姿的处理逻辑
 * - AI 决策：手牌数 >= 1（标准主动技默认决策）
 * - 状态：每摸牌阶段询问，不需持久化状态
 * - 复用 SkillExecutor.askSkillUse 通用网络通信基础设施
 * - 复用 GameEngine.revealHiddenSkillIfNeeded 暗双将亮将基础设施
 *
 * 时点设计（2026-06-10 修正）：
 * - 英姿与裸衣共用 `beforeDrawPhase` 时点，由 SkillRegistry.dispatchTiming 统一调度
 * - 同一时点中所有技能按注册顺序在 SkillRegistry 实例 Map 中依次处理
 * - 不为单个技能新增专属时点，避免时点爆炸
 * - 突袭（会跳过摸牌）使用专属时点 `beforeDrawPhaseTuxi`，因为它的行为会拦截掉其他技能
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.yingzi 开关切换）：
 * - DrawPhaseSystem.handleTimingBeforeDrawPhase (DrawPhaseSystem.js)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 UI 显隐由 trigger 决定（trigger=phaseUse），本技能 trigger='drawPhase'，
 *   所以客户端不会显示"发动"按钮——但技能在摸牌阶段自动询问玩家，不影响功能。
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class YingziSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['beforeDrawPhase']  // 与裸衣共用同一时点
        }, engine);
    }

    /**
     * 摸牌阶段时点：英姿发动逻辑
     * 完美复刻 DrawPhaseSystem.handleTimingBeforeDrawPhase 中英姿的处理
     *
     * @param {object} phaseCtx - 摸牌阶段上下文 { player, skip, drawCount, source, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onBeforeDrawPhase(phaseCtx, player) {
        const e = this.engine;

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 英姿只对"当前回合玩家"生效，非回合玩家的英姿实例直接跳过
        if (!this.isOwnedBy(phaseCtx.player)) return;

        // 询问发动（复用 SkillExecutor 通用网络基础设施）
        // 注意：timeout 参数为毫秒，不传则使用默认 RESPONSE_TIMEOUTS.DEFAULT (30000ms)
        const useYingzi = await e.askSkillUse(player, {
            responseType: 'yingzi',
            skillName: '英姿',
            reason: `是否发动【英姿】多摸一张牌？`
        });

        if (!useYingzi) return;

        // 摸牌数 +1
        phaseCtx.drawCount += 1;

        // 暗双将模式自动亮将检查
        e.revealHiddenSkillIfNeeded(player, '英姿');

        // log + emit
        e.log(`${e.getPlayerLogName(player)} 发动【英姿】多摸一张牌`, 'skill');
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'yingzi',
            message: '英姿：多摸一张牌'
        });
    }

    /**
     * AI 决策
     * 英姿没有专门的 AI 决策（默认让 AI 自动确认发动），
     * 主动技默认不自动发动，依赖 askSkillUse 走默认 AI 决策。
     */
    aiShouldActivate(player, context, gameState) {
        // 英姿对自己总是有利的（多摸一张牌），AI 默认发动
        return { activate: true, reason: 'draw_extra_card' };
    }

    /**
     * 英姿无目标（对自身发动）
     */
    aiSelectTarget(player, candidates, context, gameState) {
        return null;
    }
}

/**
 * 英姿技能元数据
 * 与 shared/skills.js 中的 yingzi 元数据完全一致
 */
export const YINGZI_META = {
    id: 'yingzi',
    name: '英姿',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'SELF',
    triggers: ['beforeDrawPhase'],  // 与裸衣共用同一时点
    revealBehavior: 'auto',  // 与 shared/skills.js 对齐：handler 先询问"是否发动"，确认后再亮将
    description: '摸牌阶段，你可以多摸一张牌。'
};
