import { GAME_PHASES } from './GameEngine.js';
import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { Utils } from '../utils/Utils.js';

export class TurnManager {
    constructor(engine) {
        this.engine = engine;

        this.phaseRegistry = [
            { name: 'judge',   method: 'executeJudgePhase',   skippable: true,  timingBefore: 'judgeBefore',   timingAfter: 'judgeAfter',   extraInsertable: true },
            { name: 'draw',    method: 'executeDrawPhase',    skippable: true,  timingBefore: 'drawPhaseBegin', timingAfter: 'drawPhaseEnd', extraInsertable: true },
            { name: 'play',    method: 'executePlayPhase',    skippable: true,  timingBefore: 'playPhaseBegin', timingAfter: 'playAfter',   extraInsertable: true },
            { name: 'discard', method: 'executeDiscardPhase', skippable: true,  timingBefore: 'discardBefore',  timingAfter: 'discardAfter',  extraInsertable: true },
            { name: 'end',     method: 'executeEndPhase',     skippable: false, timingBefore: 'turnEndBefore', timingAfter: 'turnEndAfter', extraInsertable: false }
        ];

        this.skipPhasePlayers = new Map();
        this._phaseInsertions = [];
        this._extraTurnQueue = [];

        this._isExtraTurn = false;
        this._isProcessingEndTurn = null;
        // 出牌阶段兜底超时定时器（防止真人玩家 AFK 导致整局卡死）
        this._playPhaseTimer = null;
        // 出牌阶段开始后的客户端动画宽限定时器（宽限期间不计入出牌时间）
        this._playPhaseGraceTimer = null;
    }

    /**
     * API 1: registerPhase(phaseDef)
     * 永久注册一个新阶段（未来扩展用，如"额外出牌阶段"）
     */
    registerPhase(phaseDef) {
        if (!phaseDef.name || !phaseDef.method) {
            console.warn('[TurnManager] registerPhase: phaseDef needs name and method');
            return;
        }
        const existing = this.phaseRegistry.find(p => p.name === phaseDef.name);
        if (existing) return;
        this.phaseRegistry.push({
            name: phaseDef.name,
            method: phaseDef.method,
            skippable: phaseDef.skippable !== false,
            timingBefore: phaseDef.timingBefore || null,
            timingAfter: phaseDef.timingAfter || null,
            extraInsertable: phaseDef.extraInsertable !== false
        });
    }

    /**
     * API 2: markPhaseSkip(playerId, phaseName)
     * 标记某一回合跳过某个阶段
     */
    markPhaseSkip(playerId, phaseName) {
        if (!this.skipPhasePlayers.has(playerId)) {
            this.skipPhasePlayers.set(playerId, new Set());
        }
        this.skipPhasePlayers.get(playerId).add(phaseName);
    }

    /**
     * API 3: insertPhase({ phaseName, scope })
     * 在当前/持久回合中插入一个完整阶段
     */
    insertPhase({ phaseName, scope = 'current_turn' }) {
        const phaseDef = this.phaseRegistry.find(p => p.name === phaseName);
        if (!phaseDef) {
            console.warn(`[TurnManager] insertPhase: phase '${phaseName}' not registered`);
            return;
        }
        this._phaseInsertions.push({ phaseName, scope, consumed: false });
    }

    /**
     * API 4: enqueueExtraTurn({ playerId, position, reason })
     * 排队一个额外完整回合
     */
    enqueueExtraTurn({ playerId, position = 'after_current_turn', reason }) {
        this._extraTurnQueue.push({ playerId, position, reason, consumed: false });
    }

    /**
     * 开始一个回合（编排器入口）
     */
    async startTurn() {
        this._clearPlayPhaseTimeout();
        const e = this.engine;
        if (e.gameState === 'ended') return;

        const currentPlayer = e.getCurrentPlayer();
        if (currentPlayer.isDead) {
            e.nextPlayer();
            return await this.startTurn();
        }

        if (currentPlayer.flipped) {
            // 官方规则对齐（2026-07-14 用户确认）：
            //   翻面检查时机：回合开始之前
            //   翻面状态处理：翻回正面，直接跳过整个回合，不会再触发关于回合的任何时点
            //   （turnStartBefore/turnStartOn/turnStartAfter/turnEndBefore/turnEndOn/turnEndAfter 均不触发）
            //   afterFlipOrChain 是状态变更时点（法恩等技能），不是回合时点，应保留
            e.log(`${e.getPlayerLogName(currentPlayer)} 翻面跳过本回合`, 'system');
            e.emit('player_flip', { playerId: currentPlayer.id, flipped: false, skipped: true });

            // 翻面重置（翻回正面）
            currentPlayer.flipped = false;

            // 修复（2026-07-23 Bug 1b）：翻面跳过回合时也需重置该玩家的回次限制
            //   原问题：翻面跳过整个回合时未调用 resetTurnLimits，导致 jiuUsedPlayers 等回次标记
            //   持续保留到下一个非翻面回合。若玩家在翻面期间通过【酒诗】濒死自救用过酒，
            //   jiuUsedPlayers 不会被清空，下次濒死时 DeathSystem 路由会因 !e.jiuUsedPlayers.get()
            //   直接跳过酒诗，导致"正面状态下再次濒死不触发酒诗"。
            //   修复：翻面跳过时同样重置回次限制（与正常回合 startTurn 行为一致）。
            this.resetTurnLimits(currentPlayer);

            // 修复（2026-07-24 Bug 3）：翻面跳过也是新回合开始，需重置所有玩家的 lostCardsThisTurn
            //   与正常回合 startTurn 的 for 循环保持一致
            for (const p of e.players) {
                p.lostCardsThisTurn = 0;
            }

            // 状态变更时点（法恩等"翻面或横置时"触发的技能）
            await e.triggerTiming('afterFlipOrChain', { affectedPlayerId: currentPlayer.id });

            if (e.gameState === 'ended') return;
            e.nextPlayer();
            if (e.gameState === 'ended') return;
            return await this.startTurn();
        }

        for (const p of e.players) {
            e.shaCount.set(p.id, 0);
            e.shanCount.set(p.id, 0);
            e.ignoreArmorInDamage.delete(p.id);
            // 修复（2026-07-24 Bug 3）：lostCardsThisTurn 是"本回合失去过牌"的计数，
            //   语义相对于当前回合而非玩家自身，应在回合开始时重置所有玩家
            //   原问题：只重置当前回合玩家，其他玩家上一回合的 lostCardsThisTurn 残留，
            //   导致绝策（李儒）在乐不思蜀下无法出牌时仍误判其他玩家"本回合失去过牌"
            p.lostCardsThisTurn = 0;
            // 修复（2026-07-14）：天义字段迁移到 markers.tianyi，由 TianyiSkill.onTurnEndAfter 自管清理
            //   原 tianyiActive/tianyiWon/shaDisabled 裸字段清理已删除
        }
        // 清理上一轮残留的 pendingResponses，防止过期响应导致本轮 waitForResponse 立即返回
        if (e.pendingResponses && e.pendingResponses.length > 0) {
            console.warn(`[startTurn] 清理 ${e.pendingResponses.length} 条残留 pendingResponse:`, e.pendingResponses.map(r => ({ playerId: r.playerId, responseType: r.responseType, response: r.response })));
            e.pendingResponses = [];
        }
        // 清理上一轮残留的 discardCallbacks/discardTimers，防止过期弃牌响应导致本轮 waitForDiscard 立即返回
        // （与 pendingResponses 清理对称；resolve 残留 callback 会导致孤儿 executeDiscardPhase 继续 nextPlayer 形成循环，因此只清理不 resolve）
        if (e.discardCallbacks && e.discardCallbacks.size > 0) {
            console.warn(`[startTurn] 清理 ${e.discardCallbacks.size} 条残留 discardCallback`);
            if (e.discardTimers) {
                e.discardTimers.forEach(timer => clearTimeout(timer));
                e.discardTimers.clear();
            }
            e.discardCallbacks.clear();
        }
        this.resetTurnLimits(currentPlayer);

        e.phase = GAME_PHASES.JUDGE;
        const turnStartState = Utils.getPlayerStateSummary(currentPlayer);
        // testMode：回合开始日志附加玩家状态摘要，便于快速审查
        const turnStartMsg = `${e.getPlayerLogName(currentPlayer)} 的回合开始`;
        e.log(
            e.testMode ? `${turnStartMsg} ${turnStartState.format()}` : turnStartMsg,
            'system',
            {
                playerId: currentPlayer.id,
                phase: GAME_PHASES.JUDGE,
                state: turnStartState
            }
        );

        e.emit('turn_start', {
            playerId: currentPlayer.id,
            playerName: e.getPlayerLogName(currentPlayer),
            phase: e.phase,
            turnCount: e.turnCount,
            gameState: e.getGameState()
        });
        e.emit('phase_change', {
            playerId: currentPlayer.id,
            playerName: e.getPlayerLogName(currentPlayer),
            phase: 'judge',
            turnCount: e.turnCount
        });

        await e.triggerTiming('turnStartBefore', { player: currentPlayer });
        await e.triggerTiming('turnStartOn', { player: currentPlayer });
        await e.triggerTiming('turnStartAfter', { player: currentPlayer });

        // P29a 修复（2026-06-14）：阶段插入在回合开始时点之后、链式入口之前处理
        // 用途：当先（廖化）— 在回合开始后插入额外出牌阶段
        // P30b（2026-06-14）：额外出牌阶段出口机制
        //   出牌阶段默认出口 endTurn → executeDiscardPhase → executeEndPhase → nextPlayer
        //   额外出牌阶段出口 resolve Promise → 回到 startTurn 继续 executeJudgePhase
        const insertions = this._phaseInsertions.filter(i => !i.consumed);
        for (const ins of insertions) {
            ins.consumed = true;
            const phaseDef = this.phaseRegistry.find(p => p.name === ins.phaseName);
            if (phaseDef) {
                if (phaseDef.timingBefore) {
                    await e.triggerTiming(phaseDef.timingBefore, { player: currentPlayer });
                }

                if (phaseDef.method === 'executePlayPhase') {
                    const extraPhaseDone = new Promise((resolve) => {
                        e._extraPhaseCallback = () => {
                            e._isExtraPlayPhase = false;
                            e._extraPhaseCallback = null;
                            resolve();
                        };
                    });
                    e._isExtraPlayPhase = true;
                    await this.executePlayPhase(currentPlayer);
                    if (e._isExtraPlayPhase) {
                        await extraPhaseDone;
                    }
                    if (e.gameState === 'ended' || currentPlayer.isDead) return;
                } else {
                    await this[phaseDef.method](currentPlayer);
                }

                if (phaseDef.timingAfter) {
                    await e.triggerTiming(phaseDef.timingAfter, { player: currentPlayer });
                }
            }
            if (e.gameState === 'ended') return;
        }

        // P29a 修复：不使用编排器循环。
        // 现有架构是链式调用：executeJudgePhase 内部调 executeDrawPhase → executePlayPhase → executeDiscardPhase → executeEndPhase → nextPlayer → startTurn
        // 编排器循环会导致 executeJudgePhase 返回后再次调用 executeDrawPhase（双倍执行）。
        // 扩展点（跳过/插入/额外回合）保留在各阶段方法内部和 startTurn 入口处。
        // 链式入口：executeJudgePhase → 判定完成 → executeDrawPhase → executePlayPhase → executeDiscardPhase → executeEndPhase → nextPlayer
        await this.executeJudgePhase(currentPlayer);
    }

    async endTurn(playerId) {
        this._clearPlayPhaseTimeout();
        const e = this.engine;
        if (e.gameState === 'ended') return { success: false, error: '游戏已结束' };

        // V10（2026-12-08）：结算出牌阶段交互并广播 interaction_cancelled，
        // 让客户端清理出牌交互状态（幂等：客户端主动结束回合时已本地完结）。
        if (typeof e.settlePlayPhaseInteraction === 'function') {
            e.settlePlayPhaseInteraction(playerId, 'turn_end');
        }

        // 防重入：如果该玩家的 endTurn 正在处理中（通常卡在 waitForDiscard 等待弃牌），
        // 直接返回，避免并发 executeDiscardPhase 导致 discardCallbacks 被覆盖、Promise 链错乱
        if (this._isProcessingEndTurn === playerId) {
            console.warn(`[endTurn] 防重入拦截：玩家 ${playerId} 的结束回合正在处理中`);
            return { success: false, error: '正在处理回合结束' };
        }

        // P30b（2026-06-14）：额外出牌阶段出口拦截
        // 不走 executeDiscardPhase → executeEndPhase → nextPlayer
        // 直接 resolve Promise → startTurn 插入循环继续 → executeJudgePhase
        if (e._isExtraPlayPhase && e._extraPhaseCallback) {
            e._extraPhaseCallback();
            return { success: true };
        }

        const currentPlayer = e.getCurrentPlayer();
        if (currentPlayer.id !== playerId) {
            return { success: false, error: '不是你的回合' };
        }

        this._isProcessingEndTurn = playerId;
        try {
            await e.triggerTiming('playAfter', { player: currentPlayer });

            // Bug #6 修复：玩家在出牌阶段中死亡（如刚烈自杀循环）时，
            //   不再输出"出牌阶段结束"日志，避免死亡玩家残留回合日志
            if (!currentPlayer.isDead) {
                // 修复（2026-07-13）：补全"出牌阶段结束"日志标记
                //   符合 project_memory 中"draw/play/discard 阶段需输出明确的开始/结束标记日志"的规范
                e.log(`${e.getPlayerLogName(currentPlayer)} 的出牌阶段结束`, 'system', { playerId: currentPlayer.id, phase: 'play_end' });
            }

            // Bug #6 修复：玩家死亡后跳过弃牌阶段，直接进入结束阶段
            //   executeEndPhase 内部已有 isDead 检查会处理 nextPlayer
            if (currentPlayer.isDead) {
                await this.executeEndPhase(currentPlayer);
                return { success: true };
            }

            const handLimit = this.getHandLimit(currentPlayer);
            const excess = currentPlayer.handCards.length - handLimit;
            const pendingDiscard = excess > 0 && !currentPlayer.isAI;

            await this.executeDiscardPhase(currentPlayer);

            return { success: true, pendingDiscard };
        } finally {
            this._isProcessingEndTurn = null;
        }
    }

    async executeEndPhase(player) {
        const e = this.engine;
        if (e.gameState === 'ended') return;

        if (player.isDead) {
            // P30b（2026-06-14）：额外阶段中玩家死亡，resolve Promise 避免悬挂
            if (e._isExtraPlayPhase && e._extraPhaseCallback) {
                e._extraPhaseCallback();
            }
            e.nextPlayer();
            if (e.gameState === 'ended') return;
            await this.startTurn();
            return;
        }

        e.shaCount.set(player.id, 0);
        e.shanCount.set(player.id, 0);
        e.jiuUsedPlayers.delete(player.id);
        // 修复（2026-07-21 Bug 3）：同步清理 jiuBuffPlayers（酒 buff 待消耗标记）
        e.jiuBuffPlayers.delete(player.id);
        e.ignoreArmorInDamage.clear();
        // 修复（2026-07-14）：天义字段迁移到 markers.tianyi，由 TianyiSkill.onTurnEndAfter 自管清理
        //   原 tianyiActive/tianyiWon/shaDisabled 裸字段清理已删除

        // 修复（2026-07-14）：原遍历所有玩家清理天义字段也属于硬编码，已删除
        //   TianyiSkill.onTurnEndAfter 仅清理当前回合玩家（天义状态只在当前回合玩家的出牌阶段内生效）

        e.phase = GAME_PHASES.END;
        e.emit('phase_change', { playerId: player.id, phase: GAME_PHASES.END, gameState: e.getGameState() });

        await e.triggerTiming('turnEndBefore', { player });

        // 修复（2026-07-21 Bug 16）：状态摘要捕获移到 turnEndBefore 之后
        //   原实现：在 turnEndBefore 之前捕获，导致裸衣等即将被清理的状态显示为脏数据
        //     （审计日志中 [状态: 裸衣] 在回合结束日志中显示，但实际裸衣已被 LuoyiSkill.onTurnEndBefore 清理）
        //   修复：turnEndBefore 是清理时点（裸衣等在此清理 active marker），
        //     捕获移到 turnEndBefore 之后，状态摘要反映"回合结束后"的实际状态
        //   注意：天义等在 turnEndAfter 清理的状态仍会显示（合理，因为这些状态在回合结束时仍存在）
        //   复用 Utils.getPlayerStateSummary 公共方法（不重复造轮子）
        const turnEndState = Utils.getPlayerStateSummary(player);
        // testMode：回合结束日志附加玩家状态摘要，便于快速审查
        const turnEndMsg = `${e.getPlayerLogName(player)} 的回合结束`;
        e.log(
            e.testMode ? `${turnEndMsg} ${turnEndState.format()}` : turnEndMsg,
            'system',
            {
                playerId: player.id,
                phase: GAME_PHASES.END,
                state: turnEndState
            }
        );

        await e.triggerTiming('turnEndOn', { player });
        await e.triggerTiming('turnEndAfter', { player });

        if (e.gameState === 'ended') return;

        // 死代码清理（2026-07-21 Bug 16）：e.luoyiPlayers 是旧的全局 Set
        //   LuoyiSkill 已改用 player.markers.luoyi.active 自管状态（onTurnEndBefore 清理）
        //   按硬约束"死代码直接删不修"，删除此行 + GameEngine 中的初始化/清理

        e.emit('turn_end', {
            playerId: player.id,
            turnCount: e.turnCount,
            gameState: e.getGameState()
        });

        const entries = this._extraTurnQueue.filter(t => t.position === 'before_next_player' && !t.consumed);
        for (const entry of entries) {
            entry.consumed = true;
            const extraPlayer = e.getPlayer(entry.playerId);
            if (extraPlayer) {
                e.log(`${e.getPlayerLogName(extraPlayer)} 执行额外回合`, 'system');
                this._isExtraTurn = true;
                await this.startTurn();
                this._isExtraTurn = false;
            }
        }

        e.nextPlayer();
        if (e.gameState === 'ended') return;
        await this.startTurn();
    }

    // ========== 阶段方法 ==========

    async executeJudgePhase(player, _isFirstCall = true) {
        const e = this.engine;
        if (e.gameState === 'ended') return;

        if (this._checkPhaseSkip(player, 'judge')) {
            e.log(`${e.getPlayerLogName(player)} 跳过判定阶段`, 'system', { playerId: player.id, skipped: 'judge' });
            await this.executeDrawPhase(player);
            return;
        }

        // 官方规则对齐（2026-07-14 用户确认）：
        //   翻面检查在 startTurn 回合开始之前处理，executeJudgePhase 不再检查 isFlipped
        //   （翻面跳过整个回合，不会进入 executeJudgePhase）
        //   isDead 检查保留：玩家可能在递归调用中死亡（如闪电判定致死）
        if (player.isDead) {
            this._nextTurn(player);
            return;
        }

        const judgeList = e.judgeCards.get(player.id) || [];
        if (judgeList.length === 0) {
            await this.executeDrawPhase(player);
            return;
        }

        const judgeCard = judgeList[0];
        e.phase = GAME_PHASES.JUDGE;

        // 修复（2026-07-13）：多判定牌时"判定阶段开始"只在首次调用时输出一次
        // 原实现：每处理一张判定牌都递归调用 executeJudgePhase，导致重复输出
        if (_isFirstCall) {
            e.log(`${e.getPlayerLogName(player)} 的判定阶段开始`, 'system', { playerId: player.id, phase: 'judge' });
        }

        await e.triggerTiming('judgeBefore', { player, judgeCard });

        const isCancelled = await e.askForWuxie(null, judgeCard.name, player, {
            cardKey: judgeCard.key,
            card: judgeCard
        });

        if (isCancelled) {
            e.handleWuxieEffect(player, judgeCard);
        } else {
            const result = await e.performJudge(player, judgeCard);
            await e.applyJudgeResult(player, judgeCard, result);
        }

        judgeList.shift();
        e.judgeCards.set(player.id, judgeList);
        player.judgeCards = player.judgeCards.filter(c => (c.id || c.key) !== (judgeCard.id || judgeCard.key));

        await e.triggerTiming('judgeAfter', { player, judgeCard });

        if (player.isDead) {
            e.checkAndHandlePlayerDeath(player);
            if (e.gameState === 'ended') return;
            e.nextPlayer();
            await this.startTurn();
            return;
        }

        const remainingJudge = e.judgeCards.get(player.id) || [];
        if (remainingJudge.length > 0) {
            await this.executeJudgePhase(player, false);
        } else {
            // Bug #12 修复（2026-07-15）：补全"判定阶段结束"日志标记
            //   原问题：有"判定阶段开始"但无"判定阶段结束"，与摸牌/出牌/弃牌阶段的日志格式不对齐
            //   修复：在所有判定牌处理完毕、进入摸牌阶段前输出结束日志
            //   复用已有日志格式，phase 字段与"开始"日志的 'judge' 对齐
            e.log(`${e.getPlayerLogName(player)} 的判定阶段结束`, 'system', { playerId: player.id, phase: 'judge_end' });
            await this.executeDrawPhase(player);
        }
    }

    async executeDrawPhase(player) {
        const e = this.engine;
        if (e.gameState === 'ended') return;

        if (player.isDead) {
            e.nextPlayer();
            if (e.gameState === 'ended') return;
            await this.startTurn();
            return;
        }

        if (this._checkPhaseSkip(player, 'draw')) {
            e.log(`${e.getPlayerLogName(player)} 跳过摸牌阶段`, 'system', { playerId: player.id, skipped: 'draw' });
            if (e.gameState === 'ended') return;
            await this.executePlayPhase(player);
            return;
        }

        return e.drawPhaseSystem.executeDrawPhase(player);
    }

    async executePlayPhase(player) {
        const e = this.engine;
        if (e.gameState === 'ended') return;

        if (player.isDead) {
            e.nextPlayer();
            if (e.gameState === 'ended') return;
            await this.startTurn();
            return;
        }

        if (this._checkPhaseSkip(player, 'play')) {
            // P30b（2026-06-14）：额外阶段的跳过不走弃牌链，直接 resolve Promise
            if (e._isExtraPlayPhase && e._extraPhaseCallback) {
                e.log(`${e.getPlayerLogName(player)} 跳过额外出牌阶段`, 'system', { playerId: player.id, skipped: 'extraPlay' });
                e._extraPhaseCallback();
                return;
            }
            e.log(`${e.getPlayerLogName(player)} 跳过出牌阶段`, 'system', { playerId: player.id, skipped: 'play' });
            if (e.gameState === 'ended') return;
            await this.executeDiscardPhase(player);
            return;
        }

        e.phase = GAME_PHASES.PLAY;

        e.log(`${e.getPlayerLogName(player)} 的出牌阶段开始`, 'system', { playerId: player.id, phase: 'play' });

        await e.triggerTiming('playPhaseBegin', { player });
        await e.triggerTiming('playBefore', { player });

        e.emit('phase_change', {
            playerId: player.id,
            phase: 'play',
            gameState: e.getGameState()
        });

        // V10（2026-12-08）：真人玩家的出牌阶段升级为 interaction 协议（Ready 握手）。
        // 服务端 60s 出牌计时从客户端 Ready（UI 实际挂载）后才开始，消除
        // "客户端回放积压 > 计时窗口 → 玩家没看到出牌阶段就被自动结束回合"。
        // AI 回合与 fastMode（无浏览器客户端的测试环境）保持旧路径。
        let playInteractionId = null;
        if (!player.isAI && !e.fastMode && typeof e.registerInteraction === 'function') {
            const reg = e.registerInteraction({
                playerId: player.id,
                kind: 'play_phase',
                responseType: null,
                timeout: TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.PLAY_PHASE
            });
            playInteractionId = reg?.interactionId || null;
        }

        e.emit('response_required', {
            playerId: player.id,
            requestType: 'play_phase',
            interactionId: playInteractionId || undefined,
            interactionKind: playInteractionId ? 'play_phase' : undefined,
            canUseSkills: e.getUsableSkills(player),
            canUseCards: e.getUsableCards(player),
            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.PLAY_PHASE
        });

        // 计时起点：
        //   - 交互路径：Ready 前 30s 兜底（客户端断线/积压极端情况），Ready 后 onPlayPhaseReady
        //     重置为正常 60s 计时；
        //   - 旧路径（AI/fastMode）：保持 3s 宽限原行为。
        this._schedulePlayPhaseTimeout(
            player,
            playInteractionId ? TIMEOUT_CONFIG.INTERACTION_READY_TIMEOUT_MS : TIMEOUT_CONFIG.PLAY_PHASE_READY_GRACE_MS
        );
    }

    /**
     * V10（2026-12-08）：客户端出牌阶段 UI 挂载完成并发送 Ready 后回调。
     * 清除 Ready 前的兜底计时，按正常 60s 出牌窗口重新计时。
     */
    onPlayPhaseReady(playerId) {
        const e = this.engine;
        if (e.gameState !== 'playing' || e.phase !== GAME_PHASES.PLAY) return;
        const current = e.getCurrentPlayer();
        if (!current || current.id !== playerId || current.isAI || current.isDead) return;
        this._clearPlayPhaseTimeout();
        this._schedulePlayPhaseTimeout(current, 0);
    }

    /**
     * 出牌阶段兜底超时：真人玩家长时间无操作时自动结束回合，避免全房间永久等待。
     * 只在仍是同一玩家的出牌阶段、且没有挂起的响应/弃牌时触发。
     * @param {object} player 当前回合玩家
     * @param {number} graceMs 宽限时间（客户端阶段过渡/动画），宽限结束后才开始计时并下发倒计时
     */
    _schedulePlayPhaseTimeout(player, graceMs = 0) {
        this._clearPlayPhaseTimeout();
        const e = this.engine;
        if (!player || player.isAI || player.isDead || e.fastMode) return;

        const timeoutMs = TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.PLAY_PHASE;
        const startCountdown = () => {
            this._playPhaseGraceTimer = null;
            if (!this._isPlayPhaseTimeoutValid(player)) return;

            // 广播倒计时：客户端只用于 UI 展示，结算仍以服务端为准
            this._emitPlayPhaseCountdown(player, timeoutMs);

            this._playPhaseTimer = setTimeout(async () => {
                this._playPhaseTimer = null;
                if (!this._isPlayPhaseTimeoutValid(player)) return;

                e.log(`${e.getPlayerLogName(player)} 出牌阶段超时，自动结束回合`, 'system', {
                    playerId: player.id,
                    phase: 'play_timeout'
                });
                try {
                    await this.endTurn(player.id);
                } catch (err) {
                    console.error('[TurnManager] 出牌阶段超时结束回合失败:', err);
                }
            }, timeoutMs);
            if (this._playPhaseTimer && typeof this._playPhaseTimer.unref === 'function') {
                this._playPhaseTimer.unref();
            }
        };

        if (graceMs > 0) {
            this._playPhaseGraceTimer = setTimeout(startCountdown, graceMs);
            if (typeof this._playPhaseGraceTimer.unref === 'function') {
                this._playPhaseGraceTimer.unref();
            }
            return;
        }
        startCountdown();
    }

    /** 出牌阶段超时是否仍然有效（同一玩家、仍在出牌阶段、无挂起交互） */
    _isPlayPhaseTimeoutValid(player) {
        const e = this.engine;
        if (e.gameState !== 'playing' || e.phase !== GAME_PHASES.PLAY) return false;
        const current = e.getCurrentPlayer();
        if (!current || current.id !== player.id || current.isDead || current.isAI) return false;
        if (e.responseCallbacks.size > 0 || e.discardCallbacks.size > 0) return false;
        if (typeof e.hasPendingInteractionsExcluding === 'function'
            ? e.hasPendingInteractionsExcluding('play_phase')
            : (typeof e.hasPendingInteractions === 'function' && e.hasPendingInteractions())) return false;
        return true;
    }

    /** 广播出牌阶段倒计时（客户端据此显示倒计时 UI） */
    _emitPlayPhaseCountdown(player, timeoutMs) {
        if (!this.engine || typeof this.engine.emit !== 'function') return;
        this.engine.emit('response_countdown', {
            playerId: player.id,
            requestType: 'play_phase',
            timeout: Math.ceil(timeoutMs / 1000),
            timestamp: Date.now()
        });
    }

    /**
     * 玩家在出牌阶段完成一次出牌/技能后调用：重置出牌倒计时（相当于延长出牌时间）。
     * 由 GameEngine.useCard / activateSkill 成功后触发。
     */
    refreshPlayPhaseTimeout() {
        const e = this.engine;
        if (!e || e.gameState !== 'playing' || e.phase !== GAME_PHASES.PLAY) return;
        const current = e.getCurrentPlayer();
        if (!current || current.isAI || current.isDead) return;
        if (!this._isPlayPhaseTimeoutValid(current)) return;
        this._schedulePlayPhaseTimeout(current, 0);
    }

    _clearPlayPhaseTimeout() {
        if (this._playPhaseGraceTimer) {
            clearTimeout(this._playPhaseGraceTimer);
            this._playPhaseGraceTimer = null;
        }
        if (this._playPhaseTimer) {
            clearTimeout(this._playPhaseTimer);
            this._playPhaseTimer = null;
        }
    }

    async executeDiscardPhase(player) {
        const e = this.engine;
        if (e.gameState === 'ended') return;

        if (player.isDead) {
            e.nextPlayer();
            if (e.gameState === 'ended') return;
            await this.startTurn();
            return;
        }

        if (this._checkPhaseSkip(player, 'discard')) {
            e.log(`${e.getPlayerLogName(player)} 跳过弃牌阶段`, 'system', { playerId: player.id, skipped: 'discard' });
            if (e.gameState === 'ended') return;
            await this.executeEndPhase(player);
            return;
        }

        e.phase = GAME_PHASES.DISCARD;

        e.log(`${e.getPlayerLogName(player)} 的弃牌阶段开始`, 'system', { playerId: player.id, phase: 'discard' });

        e.emit('phase_change', { playerId: player.id, phase: GAME_PHASES.DISCARD, gameState: e.getGameState() });

        const handLimit = this.getHandLimit(player);
        const excess = player.handCards.length - handLimit;

        if (excess > 0) {
            if (player.isAI) {
                await e.aiWait(1200, 600, 600);
                const toDiscard = this.aiSelectDiscard(player, excess);
                await e.cardFlowSystem.executeDiscard(player, toDiscard, { reason: 'phase' });
            } else {
                e.emit('discard_required', {
                    playerId: player.id,
                    handCardCount: player.handCards.length,
                    handLimit,
                    discardCount: excess
                });

                await e.waitForDiscard(player.id, excess);

                const afterExcess = player.handCards.length - handLimit;
                if (afterExcess > 0) {
                    const autoDiscard = this.aiSelectDiscard(player, afterExcess);
                    // 日志由 loseCardsFromHandAsync 统一输出（包含卡牌名称，reason='phase_timeout' 体现在 data 中）
                    await e.cardFlowSystem.executeDiscard(player, autoDiscard, { reason: 'phase_timeout' });
                }
            }
        }

        if (e.gameState === 'ended') return;

        // 修复（2026-07-13）：补全"弃牌阶段结束"日志标记
        //   符合 project_memory 中"draw/play/discard 阶段需输出明确的开始/结束标记日志"的规范
        e.log(`${e.getPlayerLogName(player)} 的弃牌阶段结束`, 'system', { playerId: player.id, phase: 'discard_end' });

        await this.executeEndPhase(player);
    }

    // ========== 回合限制（保留 + 加固） ==========

    resetTurnLimits(player) {
        const e = this.engine;
        e.shanCount.set(player.id, 0);
        e.shaCount.set(player.id, 0);
        e.jiuUsedPlayers.delete(player.id);
        // 修复（2026-07-21 Bug 3）：同步清理 jiuBuffPlayers（酒 buff 待消耗标记）
        e.jiuBuffPlayers.delete(player.id);
        // 修复（2026-07-14）：裸衣已迁移到 player.markers.luoyi，由 LuoyiSkill.onTurnEndBefore 自管清理
        //   e.luoyiPlayers 是旧的全局 Set，已无任何写入点（LuoyiSkill 改用 setMarker），属死代码
        e.ignoreArmorInDamage.delete(player.id);
        // 修复（2026-07-14）：天义字段迁移到 markers.tianyi，由 TianyiSkill.onTurnEndAfter 自管清理
        //   原 player.shaDisabled/tianyiWon/tianyiActive 裸字段清理已删除
        // 修复（2026-07-14）：仁德 markers.rende 由 RendeSkill.onTurnEndAfter 通过
        //   this.clearMarkers(player) 自管清理（符合技能类化设计原则），此处硬编码为冗余重复，已删除
        // 修复（2026-07-14）：定品 markers.dingpin 由 DingpinSkill.onTurnEndAfter 通过
        //   this.resetTurnState(player) 自管清理（符合技能类化设计原则），此处硬编码为冗余重复，已删除
        // 修复（2026-07-24 Bug 3）：lostCardsThisTurn 移至 startTurn 的 for 循环统一重置所有玩家
        //   此处为单玩家回次限制重置，lostCardsThisTurn 是全玩家语义，不属于此处
        player.resetTurnState();
        player.cardsUsedThisTurn = 0;
        e.skillUsedThisTurn.delete(player.id);

        player.skills.forEach(skill => {
            if (typeof skill === 'object' && skill.used !== undefined) {
                skill.used = 0;
            }
        });
    }

    getSkillLimit(skillId) {
        const SKILL_LIMITS = {
            'jijiang': { limit: 1, scope: 'turn' },
            'zhiheng': { limit: 1, scope: 'turn' },
            'fanjian': { limit: 1, scope: 'turn' },
            'lijian': { limit: 1, scope: 'turn' },
            'qingnang': { limit: 1, scope: 'turn' },
            'jiushi': { limit: 1, scope: 'turn' },
            'tianyi': { limit: 1, scope: 'turn' },
            'jieyin': { limit: 1, scope: 'turn' },
            'mieji': { limit: 1, scope: 'turn' },
            'niepan': { limit: 1, scope: 'game' },
            'luanwu': { limit: 1, scope: 'game' },
            'fencheng': { limit: 1, scope: 'game' }
        };
        return SKILL_LIMITS[skillId] || null;
    }

    getSkillUsedCount(playerId, skillId, scope) {
        const e = this.engine;
        if (scope === 'game') {
            const gameKey = `${playerId}:${skillId}`;
            return e.skillUsedInGame.get(gameKey) || 0;
        }
        const turnMap = e.skillUsedThisTurn.get(playerId);
        if (!turnMap) return 0;
        return turnMap.get(skillId) || 0;
    }

    recordSkillUsed(playerId, skillId, scope) {
        const e = this.engine;
        if (scope === 'game') {
            const gameKey = `${playerId}:${skillId}`;
            e.skillUsedInGame.set(gameKey, (e.skillUsedInGame.get(gameKey) || 0) + 1);
        } else {
            if (!e.skillUsedThisTurn.has(playerId)) {
                e.skillUsedThisTurn.set(playerId, new Map());
            }
            const turnMap = e.skillUsedThisTurn.get(playerId);
            turnMap.set(skillId, (turnMap.get(skillId) || 0) + 1);
        }

        const player = e.getPlayer(playerId);
        if (player) {
            const skill = player.skills.find(s => {
                const id = s.id || s.name;
                return id === skillId || e.getPlayerLogName({name: id}) === skillId;
            });
            if (skill) {
                skill.used = (skill.used || 0) + 1;
            }
        }
    }

    checkSkillLimit(skillId, playerId) {
        const limit = this.getSkillLimit(skillId);
        if (!limit) return { allowed: true };

        const usedCount = this.getSkillUsedCount(playerId, skillId, limit.scope);
        if (usedCount >= limit.limit) {
            const skillName = skillId;
            return { allowed: false, reason: `${skillName}本${limit.scope === 'game' ? '局' : '回合'}已使用${limit.limit}次`, limit: limit.limit, used: usedCount };
        }
        return { allowed: true };
    }

    getHandLimit(player) {
        let limit = player.hp;
        const e = this.engine;
        e.triggerTimingSync('modifyHandLimit', { player, limit });
        return Math.max(0, limit);
    }

    aiSelectDiscard(player, count) {
        if (!player.isAI || !player.handCards || player.handCards.length === 0) return [];

        // 复用 SkillRegistry.pickBestCardsForAction 统一入口（self_discard 场景，选价值最低）
        // 与 BaseSkill.pickLowestValueCards 走同一套评估（含 keepFit + keepDiminishing + 技能修饰器）
        const registry = this.engine?.skillRegistry;
        if (!registry || typeof registry.pickBestCardsForAction !== 'function') {
            // 兜底：registry 不可用时按类型粗排
            const fallback = [...player.handCards].sort((a, b) =>
                (a.type === 'equip' ? 2.0 : 1.0) - (b.type === 'equip' ? 2.0 : 1.0)
            );
            return fallback.slice(0, count);
        }

        // 修复（2026-07-13）：原 context 仅传 { phase: 'discard' }，
        //   导致 shared/context_rules.js 中 4 条身份感知桃留存规则失效：
        //   - tao_loyalist_lord_hp1（忠臣+主公HP=1→留桃救主，keepBonus +1.5）
        //   - tao_loyalist_lord_hp2（忠臣+主公HP=2→适度留桃，keepBonus +0.7）
        //   - tao_ally_critical_hp_keep（队友HP≤1→留桃救队友，keepBonus +1.0）
        //   - tao_traitor_lord_critical（内奸+主公HP=1→留桃，keepBonus +1.0）
        //   这些规则的 condition 依赖 context.lordPlayer / context.allies / gameState.players，
        //   缺失时返回 false，keepBonus 不生效，导致忠臣在主公濒死时仍弃桃。
        //   修复：补全 context 字段（参考 ZhihengSkill.aiSelectCard 的正确写法）。
        const aiBrain = this.engine?.aiBrain;
        const lordPlayer = (this.engine?.players || []).find(p => p.role === 'lord' && !p.isDead) || null;
        return registry.pickBestCardsForAction(player.handCards, {
            target: player,
            scenario: 'self_discard',
            count,
            pick: 'low',
            context: {
                phase: 'discard',
                gameState: this.engine?.getGameState?.(),
                allies: aiBrain?.getAllies?.(player) || [],
                enemies: aiBrain?.getEnemies?.(player) || [],
                lordPlayer
            }
        });
    }

    // ========== 内部辅助 ==========

    _isPhaseSkipped(player, phase) {
        if (!phase.skippable) return false;
        const skipSet = this.skipPhasePlayers.get(player.id);
        if (!skipSet) return false;
        const name = phase.name;
        if (skipSet.has(name)) return true;
        const altNames = [];
        if (name === 'play') { altNames.push('playPhase', 'play_phase'); }
        else if (name === 'draw') { altNames.push('drawPhase'); }
        else if (name === 'discard') { altNames.push('discardPhase'); }
        else if (name === 'judge') { altNames.push('judgePhase'); }
        return altNames.some(a => skipSet.has(a));
    }

    _markPhaseSkipped(player, phase) {
        const skipSet = this.skipPhasePlayers.get(player.id);
        if (skipSet) {
            skipSet.delete(phase.name);
            if (phase.name === 'play') skipSet.delete('playPhase');
            if (phase.name === 'draw') skipSet.delete('drawPhase');
            if (phase.name === 'discard') skipSet.delete('discardPhase');
            if (phase.name === 'judge') skipSet.delete('judgePhase');
            if (skipSet.size === 0) {
                this.skipPhasePlayers.delete(player.id);
            }
        }
    }

    /**
     * P30 统一阶段跳过检测
     * 优先级：① markPhaseSkip（巧变等新技能用）② 旧 skipDrawPhasePlayers/skipPlayPhasePlayers Set（乐不思蜀/兵粮寸断）
     * @returns {boolean} true = 跳过
     */
    _checkPhaseSkip(player, phaseName) {
        const skipSet = this.skipPhasePlayers.get(player.id);
        if (skipSet?.has(phaseName)) {
            this._markPhaseSkippedStr(player, phaseName);
            return true;
        }

        if (phaseName === 'play' && this.engine.skipPlayPhasePlayers?.has(player.id)) {
            this.engine.skipPlayPhasePlayers.delete(player.id);
            return true;
        }
        if (phaseName === 'draw' && this.engine.skipDrawPhasePlayers?.has(player.id)) {
            this.engine.skipDrawPhasePlayers.delete(player.id);
            return true;
        }
        return false;
    }

    _markPhaseSkippedStr(player, phaseName) {
        const skipSet = this.skipPhasePlayers.get(player.id);
        if (skipSet) {
            skipSet.delete(phaseName);
            if (phaseName === 'play') { skipSet.delete('playPhase'); skipSet.delete('play_phase'); }
            if (phaseName === 'draw') skipSet.delete('drawPhase');
            if (phaseName === 'discard') skipSet.delete('discardPhase');
            if (phaseName === 'judge') skipSet.delete('judgePhase');
            if (skipSet.size === 0) this.skipPhasePlayers.delete(player.id);
        }
    }
}
