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
        const e = this.engine;
        if (e.gameState === 'ended') return;

        const currentPlayer = e.getCurrentPlayer();
        if (currentPlayer.isDead) {
            e.nextPlayer();
            return await this.startTurn();
        }

        if (currentPlayer.flipped) {
            currentPlayer.flipped = false;
            e.log(`${e.getPlayerLogName(currentPlayer)} 翻面跳过本回合`, 'system');
            e.emit('player_flip', { playerId: currentPlayer.id, flipped: false, skipped: true });
            await e.triggerTiming('afterFlipOrChain', { affectedPlayerId: currentPlayer.id });
            e.nextPlayer();
            if (e.gameState === 'ended') return;
            return await this.startTurn();
        }

        for (const p of e.players) {
            e.shaCount.set(p.id, 0);
            e.shanCount.set(p.id, 0);
            e.ignoreArmorInDamage.delete(p.id);
            p.tianyiActive = false;
            p.tianyiWon = false;
            p.shaDisabled = false;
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
        e.log(`${e.getPlayerLogName(currentPlayer)} 的回合开始`, 'system', {
            playerId: currentPlayer.id,
            phase: GAME_PHASES.JUDGE,
            state: turnStartState
        });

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
        const e = this.engine;
        if (e.gameState === 'ended') return { success: false, error: '游戏已结束' };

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
        e.ignoreArmorInDamage.clear();
        player.tianyiActive = false;
        player.tianyiWon = false;
        player.shaDisabled = false;

        for (const p of e.players) {
            p.tianyiActive = false;
            p.tianyiWon = false;
            p.shaDisabled = false;
        }

        e.phase = GAME_PHASES.END;
        const turnEndState = Utils.getPlayerStateSummary(player);
        e.log(`${e.getPlayerLogName(player)} 的回合结束`, 'system', {
            playerId: player.id,
            phase: GAME_PHASES.END,
            state: turnEndState
        });

        e.emit('phase_change', { playerId: player.id, phase: GAME_PHASES.END, gameState: e.getGameState() });

        await e.triggerTiming('turnEndBefore', { player });
        await e.triggerTiming('turnEndOn', { player });
        await e.triggerTiming('turnEndAfter', { player });

        if (e.gameState === 'ended') return;

        e.luoyiPlayers.delete(player.id);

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

    async executeJudgePhase(player) {
        const e = this.engine;
        if (e.gameState === 'ended') return;

        if (this._checkPhaseSkip(player, 'judge')) {
            e.log(`${e.getPlayerLogName(player)} 跳过判定阶段`, 'system', { playerId: player.id, skipped: 'judge' });
            await this.executeDrawPhase(player);
            return;
        }

        const judgeList = e.judgeCards.get(player.id) || [];
        if (judgeList.length === 0) {
            await this.executeDrawPhase(player);
            return;
        }

        const judgeCard = judgeList[0];
        e.phase = GAME_PHASES.JUDGE;

        e.log(`${e.getPlayerLogName(player)} 的判定阶段开始`, 'system', { playerId: player.id, phase: 'judge' });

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
            await this.executeJudgePhase(player);
        } else {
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

        e.emit('response_required', {
            playerId: player.id,
            requestType: 'play_phase',
            canUseSkills: e.getUsableSkills(player),
            canUseCards: e.getUsableCards(player),
            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
        });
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
        await this.executeEndPhase(player);
    }

    // ========== 回合限制（保留 + 加固） ==========

    resetTurnLimits(player) {
        const e = this.engine;
        e.shanCount.set(player.id, 0);
        e.shaCount.set(player.id, 0);
        e.jiuUsedPlayers.delete(player.id);
        e.luoyiPlayers.delete(player.id);
        e.ignoreArmorInDamage.delete(player.id);
        player.shaDisabled = false;
        player.tianyiWon = false;
        player.tianyiActive = false;
        if (player.markers && player.markers.rende) {
            player.markers.rende.cardsGivenThisTurn = 0;
        }
        // 第 25 批修复（2026-07-09）：裸衣 per-turn 状态清理
        // 官方规则："本回合你使用【杀】或【决斗】造成的伤害+1"——仅本回合生效
        // 原实现：LuoyiSkill.setMarker(player, 'active', true) 设置后回合结束未清除
        //   导致后续回合裸衣伤害+1 仍然生效（跨回合泄漏 bug）
        // 修复：回合结束时清除 luoyi.active marker
        if (player.markers && player.markers.luoyi) {
            player.markers.luoyi.active = false;
        }
        // P50 修复：定品 per-turn 状态清理（usedOnTargets/usedCategories 应每回合重置）
        // 官方规则："你本回合不能再对其发动定品" + "与你本回合使用或弃置的牌类别均不同"
        if (player.markers && player.markers.dingpin) {
            player.markers.dingpin.usedCategories = new Set();
            player.markers.dingpin.usedOnTargets = new Set();
        }
        player.lostCardsThisTurn = 0;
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

        return registry.pickBestCardsForAction(player.handCards, {
            target: player,
            scenario: 'self_discard',
            count,
            pick: 'low',
            context: { phase: 'discard' }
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
