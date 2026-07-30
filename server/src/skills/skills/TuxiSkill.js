/**
 * TuxiSkill - 突袭（张辽）
 *
 * 技能描述：摸牌阶段，你可以放弃摸牌，然后从至多两名其他角色的手牌中各获得一张牌。
 * 技能类型：主动技（type: 'active'）
 * 触发时点：摸牌阶段的 `beforeDraw_skipPhase`（流程节点时点：在摸牌前判断是否跳过默认摸牌）
 * 效果：
 *   1. 跳过摸牌（context.skip = true）
 *   2. 从至多 2 名其他角色手牌中各随机获得一张
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 DrawPhaseSystem.handleTimingBeforeDrawPhase 中突袭的处理逻辑
 * - AI 决策逻辑（2026-06-28 用户指示：更激进策略）：
 *     - 至少 1 个有效目标（有手牌的敌人）即发动
 *     - 旧策略（enemyHandCount < 3 且 目标数 < 2 → 不发动）已废弃（太保守）
 *     - 取前 N 个目标（N=min(2, validTargets.length)）
 * - 状态：每摸牌阶段询问，不需持久化状态
 * - 复用 SkillExecutor.askSkillUse + emit('response_required') 通用网络通信
 * - 复用 GameEngine.takeCardFromHand 拿牌通用操作
 *
 * 时点设计（2026-06-10 修正）：
 * - 时点名采用**流程节点语义**：`beforeDraw_skipPhase`（摸牌前 → 跳过摸牌判断）
 *   - 不含技能名（避免 `beforeDrawPhaseTuxi` 这种以技能名命名时点的反模式）
 *   - 下划线分隔"阶段"+"动作/节点"，体现这是流程节点时点
 *   - 任何"会跳过摸牌"的技能（如未来扩展）都应挂载到此节点
 * - 突袭只是这个时点的一个具体实现，未来若有其他"跳过摸牌"技能
 *   （如甄姬的"洛神"特殊模式）也可挂载到同一时点
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.tuxi 开关切换）：
 * - DrawPhaseSystem.handleTimingBeforeDrawPhase (DrawPhaseSystem.js)
 * - GameEngine.executeTuxi (GameEngine.js:4091-4099, 已死代码)
 * - SkillExecutor.executeTuxi (SkillExecutor.js:540-585, 已死代码)
 * - AIBrain.decideTuxi (AIBrain.js:671-686)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 UI 显隐由 trigger 决定（trigger=phaseUse），本技能 trigger='drawPhase'，
 *   所以客户端不会显示"发动"按钮——但技能在摸牌阶段自动询问玩家，不影响功能。
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';
import { Utils } from '../../utils/Utils.js';

export class TuxiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['beforeDraw_skipPhase']  // 流程节点时点：摸牌前判断是否跳过摸牌
        }, engine);
    }

    /**
     * 摸牌阶段节点：判断是否跳过摸牌（突袭的具体实现）
     * 完美复刻 DrawPhaseSystem.handleTimingBeforeDrawPhase 中突袭的完整流程
     *
     * @param {object} phaseCtx - 摸牌阶段上下文 { player, skip, drawCount, skipReason, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onBeforeDraw_SkipPhase(phaseCtx, player) {
        const e = this.engine;

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 突袭只对"当前回合玩家"生效，非回合玩家的突袭实例直接跳过
        if (!this.isOwnedBy(phaseCtx.player)) return;

        // 1. 筛选有效目标（其他存活且手牌数 > 0 的角色）
        const validTargets = e.players.filter(p =>
            !p.isDead && p.id !== player.id && p.handCards.length > 0
        );
        if (validTargets.length < 1) return; // 没有目标，不询问

        // 2. 询问发动
        if (player.isAI) {
            // AI：统一走 aiShouldActivate 钩子决策（参考 LiuliSkill 模式）
            const aiResult = this.aiShouldActivate(player, {}, { players: e.players });
            if (!aiResult.activate) return;
            const targetIds = aiResult.targetIds || [];
            if (targetIds.length === 0) return;
            await this._executeTuxi(player, targetIds, phaseCtx);
        } else {
            // 人类玩家：弹框询问
            e.emit('response_required', {
                playerId: player.id,
                responseType: 'tuxi',
                reason: '【突袭】是否放弃摸牌，改为从其他角色处获得牌？',
                availableTargets: validTargets.map(p => ({ id: p.id, name: p.name })),
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const resp = await e.waitForResponse(
                player.id,
                'tuxi',
                TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT
            );

            if (resp.response !== 'tuxi' && resp.response !== 'use') return;

            // 3. 选择目标（人类玩家）
            const maxTargets = Math.min(2, validTargets.length);
            let selectedTargetIds = [];

            if (validTargets.length === 1 || maxTargets === 1) {
                selectedTargetIds = [validTargets[0].id];
            } else {
                e.emit('response_required', {
                    playerId: player.id,
                    responseType: 'tuxi_target',
                    reason: `请选择至多${maxTargets}名突袭目标`,
                    availableTargets: validTargets.map(p => ({ id: p.id, name: p.name })),
                    maxTargets: maxTargets,
                    timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
                });
                const targetResp = await e.waitForResponse(
                    player.id,
                    'tuxi_target',
                    TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT
                );
                if (targetResp.response === 'tuxi_target' || targetResp.response === 'use') {
                    if (targetResp.targetIds && targetResp.targetIds.length > 0) {
                        selectedTargetIds = targetResp.targetIds.slice(0, maxTargets);
                    } else if (targetResp.targetId) {
                        selectedTargetIds = [targetResp.targetId];
                    } else {
                        selectedTargetIds = [validTargets[0].id];
                    }
                } else {
                    selectedTargetIds = [validTargets[0].id];
                }
            }

            await this._executeTuxi(player, selectedTargetIds, phaseCtx);
        }
    }

    /**
     * 执行突袭：拿牌 + 设置 skip
     */
    async _executeTuxi(player, targetIds, phaseCtx) {
        const e = this.engine;
        e.checkAndRevealForSkill(player, '突袭');

        // 第 28 批修复（2026-07-09）：将"发动【突袭】"激活日志从循环内移到循环前
        //   避免多目标时输出多次"发动【突袭】"冗余日志
        //   循环内只输出"获得 X 的 Y牌"结果日志
        e.log(`${e.getPlayerLogName(player)} 发动【突袭】`, 'skill', { playerId: player.id, skill: 'tuxi' });

        const tuxiTargets = [];
        for (const targetId of targetIds) {
            const target = e.players.find(p => p.id === targetId);
            if (target && !target.isDead && target.handCards.length > 0) {
                tuxiTargets.push(target);
                const randomIndex = Math.floor(Math.random() * target.handCards.length);
                const stolenCard = target.handCards[randomIndex];
                await e.takeCardFromHand(target, stolenCard, player, { reason: 'tuxi' });
                e.log(
                    `【突袭】${e.getPlayerLogName(player)} 获得 ${e.getPlayerLogName(target)} 的${Utils.formatCard(stolenCard)}`,
                    'skill',
                    { playerId: player.id, skill: 'tuxi', targetId: target.id }
                );
            }
        }

        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'tuxi',
            targets: tuxiTargets.map(t => t.id),
            result: { success: true, triggered: true }
        });

        // 跳过摸牌
        phaseCtx.skip = true;
        phaseCtx.skipReason = 'tuxi';
    }

    /**
     * AI 决策（2026-06-28 用户指示：更激进，敌人大于等于1才发动）
     * 条件：
     *   - 至少 1 个有效目标（有手牌的敌人）才发动
     *   - 移除旧的 enemyHandCount < 3 限制（太保守）
     *   - 取前 N 个目标（N=min(2, validTargets.length)）
     *
     * 策略（2026-07-24 用户指示）：
     *   - 必须选 2 家非队友（有手牌的敌人），不足 2 家则不发动
     *   - 优先选手牌最多的敌人（偷牌收益最大化）
     *
     * 旧策略（已废弃）：
     *   - enemyHandCount < 3 && validTargets.length < 2 → 不发动（太保守）
     *   - 敌人大于等于 1 才发动（太激进，只偷 1 家收益低且暴露）
     */
    _decideTuxiForAI(player, validTargets) {
        // 必须有 2 家非队友（有手牌的敌人）才发动
        if (validTargets.length < 2) return null;

        // 按手牌数降序排序，优先偷手牌最多的敌人（收益最大化）
        const sorted = [...validTargets].sort((a, b) =>
            (b.handCards?.length || 0) - (a.handCards?.length || 0)
        );
        const targets = sorted.slice(0, 2);
        return { targetIds: targets.map(t => t.id) };
    }

    /**
     * AI 决策统一入口
     * 2026-07-24 用户指示：必须选 2 家非队友，不足则不发动
     */
    aiShouldActivate(player, context, gameState) {
        // 提取有效目标：有手牌的敌人（修复 P0：原未过滤敌我，可能偷友军牌）
        const validTargets = (gameState?.players || this.engine.players).filter(p =>
            !p.isDead && p.id !== player.id && p.handCards.length > 0 && this.isEnemy(player, p)
        );
        const decision = this._decideTuxiForAI(player, validTargets);
        return decision
            ? { activate: true, reason: 'enough_targets', targetIds: decision.targetIds }
            : { activate: false, reason: 'no_enough_targets' };
    }

    /**
     * AI 选择目标
     * 返回手牌最多的 2 个目标
     */
    aiSelectTarget(player, candidates, context, gameState) {
        if (!candidates || candidates.length < 2) return null;
        // 按手牌数降序，选前 2 个
        const sorted = [...candidates].sort((a, b) =>
            (b.handCards?.length || 0) - (a.handCards?.length || 0)
        );
        return sorted.slice(0, 2);
    }
}

/**
 * 突袭技能元数据
 * 与 shared/skills.js 中的 tuxi 元数据完全一致
 */
export const TUXI_META = {
    id: 'tuxi',
    name: '突袭',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'ENEMY',
    triggers: ['beforeDraw_skipPhase'],  // 流程节点时点：摸牌前判断是否跳过摸牌
    revealBehavior: 'prompt',  // 与 shared/skills.js 对齐：玩家选择是否发动（checkAndRevealForSkill）
    description: '摸牌阶段，你可以放弃摸牌，然后从至多两名其他角色的手牌中各获得一张牌。'
};
