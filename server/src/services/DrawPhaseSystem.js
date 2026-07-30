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
//   - 阶段绑定技能的标记（如裸衣的伤害+1）由技能自己负责设置（已迁移到 player.markers.luoyi.active，
//     由 LuoyiSkill 自管状态/亮将/清理，不再使用 engine.luoyiPlayers 全局 Set）
//   - 阶段内的实际摸牌操作完全委托给 CardFlowSystem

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

        // 修复（2026-07-13）：补全"摸牌阶段开始/结束"日志标记
        //   符合 project_memory 中"draw/play/discard 阶段需输出明确的开始/结束标记日志"的规范
        e.log(`${e.getPlayerLogName(player)} 的摸牌阶段开始`, 'system', { playerId: player.id, phase: 'draw' });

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

        // 2. 摸牌阶段前 - 流程节点时点（突袭等"跳过摸牌"技能）
        //    架构统一（2026-07-25）：从 handleTimingBeforeDrawPhase 内部提取为独立时点
        //      原实现：handleTimingBeforeDrawPhase 内部 dispatchTiming('beforeDraw_skipPhase', ctx, player)
        //      问题：beforeDraw_skipPhase 未走 triggerTiming 入口，违反统一入口原则
        //      修复：由调用方 triggerTiming('beforeDraw_skipPhase') 触发，阶段2自动按座次派发
        await e.triggerTiming('beforeDraw_skipPhase', phaseCtx);

        // 3. 摸牌阶段时点（英姿/裸衣等修改 drawCount 的技能）
        //    仅在未跳过摸牌时触发（突袭跳过后英姿/裸衣不执行）
        if (!phaseCtx.skip) {
            await e.triggerTiming('beforeDrawPhase', phaseCtx);
        }

        // 4. 实际摸牌（除非被阶段绑定技能跳过）
        if (!phaseCtx.skip) {
            await e.cardFlowSystem.executeDraw(player, phaseCtx.drawCount, {
                phase: 'draw',
                source: phaseCtx.source
            });
        }

        // 5. 摸牌阶段后时点
        await e.triggerTiming('afterDrawPhase', { player, phaseCtx });

        // 6. 摸牌阶段结束时
        await e.triggerTiming('drawPhaseEnd', { player, phaseCtx });

        // 修复（2026-07-13）：补全"摸牌阶段结束"日志标记
        e.log(`${e.getPlayerLogName(player)} 的摸牌阶段结束`, 'system', { playerId: player.id, phase: 'draw_end' });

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
        // 架构统一（2026-07-25）：移除内部 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   原实现：内部 dispatchTiming('beforeDraw_skipPhase') + dispatchTiming('beforeDrawPhase')
        //   问题1：beforeDraw_skipPhase 未走 triggerTiming 入口，违反统一入口原则
        //   问题2：beforeDrawPhase 与阶段2 重复派发
        //   修复：
        //     - beforeDraw_skipPhase 改为 executeDrawPhase 中独立 triggerTiming 调用
        //     - beforeDrawPhase 由阶段2 自动按座次逆时针遍历所有玩家
        //   顺序依赖（突袭跳过后英姿/裸衣不执行）由 executeDrawPhase 中的 if (!phaseCtx.skip) 判断保证
        //   技能类自行判断触发条件：
        //     - TuxiSkill.onBeforeDraw_SkipPhase: self === player + 摸牌阶段开始时
        //     - YingziSkill/LuoyiSkill.onBeforeDrawPhase: self === player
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
