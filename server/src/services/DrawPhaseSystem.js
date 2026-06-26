// 摸牌阶段系统 — 从 GameEngine 拆分出的独立模块
// 调度"摸牌阶段"的完整流程：摸牌阶段开始时 → 摸牌阶段时点 → 实际摸牌 → 摸牌阶段结束时
//
// ⚠️ 重要：摸牌阶段是回合的第三个阶段（回合开始 → 判定阶段 → 摸牌阶段 → 出牌阶段 → 弃牌阶段 → 回合结束）
// 本系统只负责"摸牌阶段"这一个阶段，**不**管其他阶段
// 阶段内的"实际摸牌"操作通过 CardFlowSystem.executeDraw 完成
//
// 流程图：
//   executeDrawPhase(player):
//     ┌────────────────────────────────────────────────────────────┐
//     │ 1. 摸牌阶段开始时 (drawPhaseBegin)                            │
//     ├────────────────────────────────────────────────────────────┤
//     │ 2. 摸牌阶段时点 (beforeDrawPhase) — 阶段绑定技能可在此拦截     │
//     │    ├─ 突袭：ctx.skip = true，跳过默认摸牌                      │
//     │    ├─ 英姿：ctx.drawCount += 1                               │
//     │    └─ 裸衣：ctx.drawCount -= 1，并设置本回合伤害+1 标志        │
//     │                                                              │
//     │    如果 ctx.skip === true：                                  │
//     │       → 跳过 CardFlowSystem.executeDraw                     │
//     │    否则：                                                    │
//     │       → 调用 cardFlowSystem.executeDraw(player, drawCount,  │
//     │         { phase: 'draw', source: ctx.source })                │
//     │                                                              │
//     │ 3. 摸牌阶段后时点 (afterDrawPhase) — 未来扩展                 │
//     ├────────────────────────────────────────────────────────────┤
//     │ 4. 摸牌阶段结束时 (drawPhaseEnd)                              │
//     └────────────────────────────────────────────────────────────┘
//
// 时点列表：
//   阶段级时点（4 个）：
//     1. drawPhaseBegin     摸牌阶段开始时
//     2. beforeDrawPhase    摸牌阶段时点（阶段绑定技能监听点）
//                          监听技能：突袭（ctx.skip）、英姿（ctx.drawCount+1）、裸衣（ctx.drawCount-1 + luoyi 标记）
//     3. afterDrawPhase     摸牌阶段后时点（未来扩展：洛神、观星等也可在这里）
//     4. drawPhaseEnd       摸牌阶段结束时
//
// 设计不变量：
//   - 阶段绑定技能（突袭/英姿/裸衣）**只**在摸牌阶段触发，不能影响其他非阶段摸牌（奖励/技能触发的）
//   - 阶段绑定技能的标记（如裸衣的伤害+1）由技能自己负责设置（暂用 engine.luoyiPlayers Set，
//     后续技能类化方案 E 落地后改用 skill class 内部状态）
//   - 阶段内的实际摸牌操作完全委托给 CardFlowSystem

import { TIMEOUT_CONFIG } from '../config/timeout_config.js';

export class DrawPhaseSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 执行摸牌阶段（异步）
     * @param {Object} player 当前回合玩家
     */
    async executeDrawPhase(player) {
        const e = this.engine;

        // 边界检查：游戏已结束
        if (e.gameState === 'ended') return;

        // 跳过阶段：玩家已死亡
        if (player.isDead) {
            await e.nextPlayer();
            if (e.gameState === 'ended') return;
            await e.startTurn();
            return;
        }

        // 跳过摸牌阶段标记（被某些技能显式设置，如兵粮寸断）
        // 标准路径由 TurnManager.executeDrawPhase 先检查，此处为直接调用方（单元测试）提供兜底
        if (e.skipDrawPhasePlayers && e.skipDrawPhasePlayers.has(player.id)) {
            e.skipDrawPhasePlayers.delete(player.id);
            e.log(`${e.getPlayerLogName(player)} 跳过摸牌阶段`, 'system', { playerId: player.id, skipped: 'draw' });
            await e.executePlayPhase(player);
            return;
        }

        // 设置阶段
        e.phase = 'draw';
        e.emit('phase_change', {
            playerId: player.id,
            phase: 'draw',
            gameState: e.getGameState()
        });

        // 阶段上下文：阶段绑定技能可读/写
        const phaseCtx = {
            player,
            skip: false,           // 是否跳过默认摸牌（突袭可设 true）
            skipReason: null,      // 跳过原因（用于日志）
            drawCount: 2,          // 实际摸牌数量（英姿+1 / 裸衣-1）
            source: 'top'          // 摸牌源（默认牌堆顶；未来可改）
        };

        // 1. 摸牌阶段开始时
        await e.triggerTiming('drawPhaseBegin', { player, phaseCtx });

        // 2. 摸牌阶段时点（阶段绑定技能监听点）
        await e.triggerTiming('beforeDrawPhase', phaseCtx);

        // 3. 实际摸牌（除非被阶段绑定技能跳过）
        if (!phaseCtx.skip) {
            await e.cardFlowSystem.executeDraw(player, phaseCtx.drawCount, {
                phase: 'draw',
                source: phaseCtx.source
            });
        }

        // 4. 摸牌阶段后时点
        await e.triggerTiming('afterDrawPhase', { player, phaseCtx });

        // 5. 摸牌阶段结束时
        await e.triggerTiming('drawPhaseEnd', { player, phaseCtx });

        if (e.gameState === 'ended') return;
        await e.executePlayPhase(player);
    }

    // ===== 时点监听器（阶段绑定技能） =====
    // 这些是 DrawPhaseSystem 自带的默认监听器，对应"在摸牌阶段触发的技能"
    // 后续技能类化方案 E 落地后，这些逻辑会迁移到独立的 Skill 类中

    /**
     * 摸牌阶段开始时 — 默认空 stub
     */
    async handleTimingDrawPhaseBegin(context) {
        // 未来扩展：技能可在摸牌阶段开始时介入
    }

    /**
     * 摸牌阶段时点 — 阶段绑定技能监听点
     * 当前注册的技能：
     *   - 突袭：可放弃摸牌，从其他角色各获得一张牌（流程节点时点 beforeDraw_skipPhase）
     *   - 英姿：可多摸一张牌（与裸衣共用 beforeDrawPhase 时点）
     *   - 裸衣：可少摸一张牌，本回合杀/决斗伤害+1（与英姿共用 beforeDrawPhase 时点）
     *
     * 时点设计（2026-06-10 修正）：
     *   - `beforeDraw_skipPhase`：**流程节点时点**（命名体现"摸牌前 → 跳过摸牌"流程节点作用）
     *     - 不含技能名（避免以技能名命名时点的反模式）
     *     - 任何"会跳过摸牌"的技能都应挂载到此节点
     *   - `beforeDrawPhase`：**普通阶段时点**，英姿/裸衣等仅修改 drawCount 的技能都挂载到这里
     *     - 由 SkillRegistry.dispatchTiming 统一调度，按注册顺序处理
     *   - 顺序：先 beforeDraw_skipPhase（流程节点） → skip 判断 → 再 dispatchTiming('beforeDrawPhase') 调度英姿/裸衣
     */
    async handleTimingBeforeDrawPhase(context) {
        const e = this.engine;
        const { player } = context;
        if (!player || player.isDead) return;

        // ==================== 第 1 步：流程节点时点 beforeDraw_skipPhase ====================
        // 任何"会跳过摸牌"的技能（突袭等）都挂载到这里；先抢断，再判断是否还有摸牌流程
        // 第 23 批（2026-06-12）：移除 skillMigration 守卫
        if (player.hasSkill('突袭')) {
            if (e.skillRegistry?.hasPlayerSkill(player, 'tuxi')) {
                // 走新类 TuxiSkill.onBeforeDraw_SkipPhase
                await e.skillRegistry.dispatchTiming('beforeDraw_skipPhase', context, player);
            } else {
                // 旧逻辑（保留作为兜底）
                const validTargets = e.players.filter(p => !p.isDead && p.id !== player.id && p.handCards.length > 0);
                if (validTargets.length >= 1) {
                    if (player.isAI) {
                        e.checkAndRevealForSkill(player, '突袭');
                        let targets = [];
                        if (validTargets.length >= 2) {
                            targets = validTargets.slice(0, 2);
                        } else {
                            targets = validTargets.slice(0, 1);
                        }

                        for (const target of targets) {
                            if (target.handCards.length > 0) {
                                const randomIndex = Math.floor(Math.random() * target.handCards.length);
                                const stolenCard = target.handCards[randomIndex];
                                await e.takeCardFromHand(target, stolenCard, player, { reason: 'tuxi' });
                                e.log(`${e.getPlayerLogName(player)} 发动【突袭】，获得 ${e.getPlayerLogName(target)} 的一张牌`, 'skill', {
                                    playerId: player.id,
                                    skill: 'tuxi',
                                    targetId: target.id
                                });
                            }
                        }
                        e.emit('skill_activated', {
                            playerId: player.id,
                            skillId: 'tuxi',
                            targets: targets.map(t => t.id),
                            result: { success: true, triggered: true }
                        });
                        context.skip = true;
                        context.skipReason = 'tuxi';
                    } else {
                        e.emit('response_required', {
                            playerId: player.id,
                            responseType: 'tuxi',
                            reason: '【突袭】是否放弃摸牌，改为从其他角色处获得牌？',
                            availableTargets: validTargets.map(p => ({ id: p.id, name: p.name })),
                            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
                        });
                        const resp = await e.waitForResponse(player.id, 'tuxi', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
                        if (resp.response === 'tuxi' || resp.response === 'use') {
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
                                const targetResp = await e.waitForResponse(player.id, 'tuxi_target', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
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

                            e.checkAndRevealForSkill(player, '突袭');
                            const tuxiTargets = [];
                            for (const targetId of selectedTargetIds) {
                                const target = e.players.find(p => p.id === targetId);
                                if (target && !target.isDead && target.handCards.length > 0) {
                                    tuxiTargets.push(target);
                                    const randomIndex = Math.floor(Math.random() * target.handCards.length);
                                    const stolenCard = target.handCards[randomIndex];
                                    await e.takeCardFromHand(target, stolenCard, player, { reason: 'tuxi' });
                                    e.log(`${e.getPlayerLogName(player)} 发动【突袭】，获得 ${e.getPlayerLogName(target)} 的一张牌`, 'skill', {
                                        playerId: player.id,
                                        skill: 'tuxi',
                                        targetId: target.id
                                    });
                                }
                            }
                            e.emit('skill_activated', {
                                playerId: player.id,
                                skillId: 'tuxi',
                                targets: tuxiTargets.map(t => t.id),
                                result: { success: true, triggered: true }
                            });
                            context.skip = true;
                            context.skipReason = 'tuxi';
                        }
                    }
                }
            }
        }

        // 突袭跳过后，英姿/裸衣都不应执行
        if (context.skip) return;

        // ==================== 第 2 步：英姿 + 裸衣（共用 beforeDrawPhase 时点） ====================
        // 由 SkillRegistry.dispatchTiming 统一调度，英姿和裸衣在同一个时点中按注册顺序处理
        // 不为单个技能新增专属时点，避免时点爆炸
        // 第 23 批（2026-06-12）：移除 skillMigration 守卫
        const hasYingzi = e.skillRegistry?.hasPlayerSkill(player, 'yingzi');
        const hasLuoyi = e.skillRegistry?.hasPlayerSkill(player, 'luoyi');
        if (hasYingzi || hasLuoyi) {
            // 走新类：通过 dispatchTiming 统一调度所有订阅 beforeDrawPhase 的技能
            await e.skillRegistry.dispatchTiming('beforeDrawPhase', context, player);
            return;  // 新类已处理完整逻辑，跳过下面的旧实现
        }

        // ==================== 第 3 步：英姿/裸衣旧逻辑兜底（开关未开启时） ====================
        // 英姿（+1 摸牌数量）
        if (!hasYingzi && player.hasSkill('英姿')) {
            const useYingzi = await e.askSkillUse(player, {
                responseType: 'yingzi',
                skillName: '英姿',
                reason: `是否发动【英姿】多摸一张牌？`,
                timeout: TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.MEDIUM
            });
            if (useYingzi) {
                context.drawCount += 1;
                e.revealHiddenSkillIfNeeded(player, '英姿');
                e.log(`${e.getPlayerLogName(player)} 发动【英姿】多摸一张牌`, 'skill');
                e.emit('skill_activated', { playerId: player.id, skillId: 'yingzi', message: '英姿：多摸一张牌' });
            }
        }

        // 裸衣（-1 摸牌数量 + 本回合杀/决斗伤害+1）
        if (!hasLuoyi && player.hasSkill('裸衣')) {
            const hasSha = player.handCards.some(c => ['sha', 'huosha', 'leisha', 'bing_sha'].includes(c.key));
            const hasJuedou = player.handCards.some(c => c.key === 'juedou');
            if (hasSha || hasJuedou || player.isAI) {
                const useLuoyi = await e.askSkillUse(player, {
                    responseType: 'luoyi',
                    skillName: '裸衣',
                    reason: '【裸衣】是否少摸一张牌，使本回合【杀】或【决斗】伤害+1？'
                });
                if (useLuoyi) {
                    e.checkAndRevealForSkill(player, '裸衣');
                    context.drawCount = Math.max(1, context.drawCount - 1);
                    // 标记本回合伤害+1（暂用 engine.luoyiPlayers Set；后续技能类化后改用 LuoyiSkill 内部状态）
                    e.executeLuoyi(player);
                    e.log(`${e.getPlayerLogName(player)} 发动【裸衣】，少摸一张牌，本回合杀/决斗伤害+1`, 'skill');
                    e.emit('skill_activated', { playerId: player.id, skillId: 'luoyi', message: '裸衣：少摸一张牌，本回合杀/决斗伤害+1' });
                }
            }
        }
    }

    /**
     * 摸牌阶段后时点 — 默认空 stub
     * 未来扩展：某些技能可能在摸牌后做特殊事（如洛神判定）
     */
    async handleTimingAfterDrawPhase(context) {
        // 未来扩展：技能可在摸牌阶段后介入
    }

    /**
     * 摸牌阶段结束时 — 默认空 stub
     */
    async handleTimingDrawPhaseEnd(context) {
        // 未来扩展：技能可在摸牌阶段结束时介入
    }
}
