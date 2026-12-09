class GameNetworkAdapter {
    constructor(game) {
        this.game = game;
        this.networkClient = null;
        this.roomId = null;
        this.playerId = null;
        this.isHost = false;
        this.isOnlineMode = false;
        this.remoteActionQueue = [];
        this.pendingResponse = null;
        this._eventHandlersSetup = false;
        this._actionQueue = [];
        this._isProcessingAction = false;
        this._isBlocked = false;
        this._blockResolver = null;
        this._blockingInteraction = null;
        this._interactions = new Map();
        this._activeInteraction = null;
        this._protocolMode = false;
        this._animationDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.CARD_FADE_OUT_DURATION) || 600;
        this._sequenceId = 0;
        // V10 时序统一（2026-12-08）：回放滞后跟踪 + 快进模式。
        // 服务端事件带 _ts（服务端时间戳）；滞后 = 本地时间 - _ts。
        // V11 语义修正：滞后 > 8s 进入快进（= 全局加速播放，画面照常展示），
        // < 2s 退出（迟滞防抖）；积压消化完毕也会自动退出。
        this._serverLagMs = 0;
        this._fastForward = false;
        this._timingEventCount = 0;
        this._lastMessageAt = 0;
    }

    /** 服务端时间戳回报（NetworkClient.handleMessage 统一挂钩） */
    noteServerLag(serverTs) {
        if (!serverTs) return;
        this._lastMessageAt = Date.now();
        const lag = Date.now() - serverTs;
        if (lag < 0) return;
        this._serverLagMs = lag;
        if (!this._fastForward && lag > 8000) {
            this._setFastForwardState(true, `回放滞后 ${Math.round(lag / 1000)}s`);
        } else if (this._fastForward && lag < 2000) {
            this._setFastForwardState(false, `回放滞后 ${Math.round(lag / 1000)}ms`);
        }
    }

    /**
     * V11：快进状态切换的唯一入口。
     * 快进 = "加速播放"而非"跳过画面"：
     *   - AnimationSpeed.setFast 缩放 ANIMATION_CONFIG 时长/过渡 + Utils.delay；
     *   - animationManager.aiActionDelay 是构造时快照（普通属性），此处同步为缩放值；
     *   - ClientEventRouter._visual 不再跳过，视觉回放照常执行。
     */
    _setFastForwardState(on, reason) {
        if (this._fastForward === on) return;
        this._fastForward = on;
        if (typeof AnimationSpeed !== 'undefined') {
            AnimationSpeed.setFast(on);
        }
        if (this.game && this.game.animationManager && typeof ANIMATION_CONFIG !== 'undefined') {
            this.game.animationManager.aiActionDelay = ANIMATION_CONFIG.AI_ACTION_DELAY;
        }
        if (on) {
            console.warn(`[ActionStream] 进入快进模式（加速播放）：${reason}`);
        } else {
            console.log(`[ActionStream] 退出快进模式：${reason}`);
        }
    }

    /**
     * 积压消化完毕后自动退出快进，避免快进模式滞留（表现为整局 3 倍速）。
     * 条件：动作队列与动画队列均已清空，且（滞后已回落 或 近 3s 无新消息——
     * 服务端正在等待本客户端 Ready 等场景，不存在可追赶的积压）。
     */
    _maybeExitFastForward() {
        if (!this._fastForward) return;
        const animEmpty = !this.game?.animationManager || this.game.animationManager.isQueueEmpty();
        if (!animEmpty || this._actionQueue.length > 0) return;
        const idleMs = Date.now() - (this._lastMessageAt || 0);
        if (this._serverLagMs < 2000 || idleMs > 3000) {
            this._setFastForwardState(false, `积压已消化（空闲 ${idleMs}ms，滞后 ${Math.round(this._serverLagMs)}ms）`);
        }
    }

    isFastForward() {
        return this._fastForward === true;
    }

    /** 诊断计数：被跳过排队的 timing 事件数量 */
    noteTimingEvent() {
        this._timingEventCount++;
    }

    /** 强制进入快进（仅交互挂载看门狗第一阶段使用） */
    forceFastForward(reason = 'manual') {
        this._setFastForwardState(true, reason);
    }

    get animationDelay() {
        if (this.game && this.game.animationManager) {
            return this.game.animationManager.aiActionDelay;
        }
        return this._animationDelay;
    }

    queueAction(eventName, handler, options = {}) {
        const seqId = ++this._sequenceId;
        const actionItem = {
            eventName,
            handler,
            blocking: options.blocking || false,
            interaction: options.interaction || null,
            seqId,
            timestamp: Date.now()
        };
        this._actionQueue.push(actionItem);
        console.log(`[ActionStream] Enqueued #${seqId} ${eventName} (blocking=${actionItem.blocking}, queueLen=${this._actionQueue.length})`);
        if (!this._isProcessingAction) {
            this._processActionQueue();
        }
        return actionItem;
    }

    /**
     * 一次性联机交互复用动作队列：到队首后挂载 UI，再发送 Ready。
     * UI 初始化期间的同步自动提交会先暂存，确保服务端先收到 Ready。
     */
    queueInteraction(eventName, data, handler, options = {}) {
        if (!data?.interactionId) {
            this.queueAction(eventName, handler, options);
            return null;
        }
        if (this._interactions.has(data.interactionId)) {
            return this._interactions.get(data.interactionId);
        }

        this._protocolMode = true;
        const record = {
            interactionId: data.interactionId,
            kind: data.interactionKind || options.kind || 'response',
            responseType: data.responseType || null,
            data,
            status: 'queued',
            submission: null,
            onCancel: options.onCancel || null,
            action: null
        };
        this._interactions.set(record.interactionId, record);

        // 挂载看门狗（V10 两阶段，2026-12-08 重构）：
        //   旧实现 10s 后直接把交互动作 unshift 到队首——会跳过前面排队的动画事件，
        //   造成"AI 还没出杀，客户端已提示出闪"的因果序错乱（8 人场高负载下必现）。
        //   阶段 1（10s）：不插队，进入快进模式尽快消化积压 + 释放陈旧阻塞（死锁防护）；
        //   阶段 2（再 10s）：快进后仍未挂载才视为队列死锁，插队强制激活（保底保留）。
        record._mountWatchdog = setTimeout(() => {
            record._mountWatchdog = null;
            if (record.status !== 'queued') return;
            console.warn(`[Interaction] ${record.interactionId} 入队 10s 未挂载，进入快进模式 (${eventName})`);
            this.forceFastForward('mount-watchdog-stage1');
            this.releaseStaleBlock('mount-watchdog-stage1');
            if (!this._isProcessingAction) {
                this._processActionQueue();
            }
            record._mountWatchdog = setTimeout(() => {
                record._mountWatchdog = null;
                if (record.status !== 'queued') return;
                console.warn(`[Interaction] ${record.interactionId} 快进后仍未挂载，强制激活（死锁兜底） (${eventName})`);
                const idx = this._actionQueue.indexOf(record.action);
                if (idx > -1) {
                    this._actionQueue.splice(idx, 1);
                    this._actionQueue.unshift(record.action);
                }
                this.releaseStaleBlock('mount-watchdog-stage2');
                if (!this._isProcessingAction) {
                    this._processActionQueue();
                }
            }, 10000);
        }, 10000);

        record.action = this.queueAction(eventName, async () => {
            if (record.status !== 'queued') {
                // 修复（2026-11-22）：该交互在排队期间已被取消/结算（如服务端超时、
                //   response_timeout、断线、game_end），此时动作队列已为本条动作置位阻塞
                //   （_processActionQueue 在处理前就 blockActionStream），若不在这里释放，
                //   动作队列将永久卡死：后续所有事件（含 response_required）都不再挂载 UI，
                //   表现为"对手对我用【决斗】却从不让我响应，直接结算伤害"。
                if (this._blockingInteraction === record) {
                    this._blockingInteraction = null;
                    this.unblockActionStream();
                }
                return;
            }
            record.status = 'activating';
            if (record._mountWatchdog) { clearTimeout(record._mountWatchdog); record._mountWatchdog = null; }
            this._activeInteraction = record;
            if (record.kind !== 'play_phase') {
                this.pendingResponse = data;
            }
            try {
                await handler(record);
            } catch (error) {
                console.error(`[Interaction] ${eventName} 初始化失败:`, error);
                const submission = record.kind === 'discard'
                    ? { type: 'discard', cardIds: [] }
                    : { type: 'response', response: 'pass', cardId: null, extraData: { responseType: record.responseType } };
                this._submitInteraction(record, submission);
            }

            if (record.status !== 'activating' || this._activeInteraction !== record) return;
            if (!this.networkClient) {
                this.cancelInteraction(record.interactionId, 'network_unavailable');
                return;
            }

            record.status = 'waiting_response';
            const readyResult = this.networkClient.sendInteractionReady(record.interactionId, record.kind);
            if (readyResult === false) {
                this.cancelInteraction(record.interactionId, 'network_unavailable');
                return;
            }
            // V10：出牌阶段交互只阻塞到"UI 挂载 + Ready 发出"为止。
            // 出牌阶段期间服务器事件（自己出牌的动画、伤害等）必须继续回放，
            // 否则玩家整个出牌阶段画面冻结。交互记录保持 waiting_response，
            // 由玩家点结束回合（completePlayPhaseInteraction）或服务端
            // interaction_cancelled（超时/结算）收尾。
            if (record.kind === 'play_phase') {
                if (this._blockingInteraction === record) {
                    this._blockingInteraction = null;
                    this.unblockActionStream();
                }
                return;
            }
            this._flushInteractionSubmission(record);
        }, { blocking: true, interaction: record });
        return record;
    }

    _submitInteraction(record, submission) {
        if (!record || this._activeInteraction !== record ||
            !['activating', 'waiting_response'].includes(record.status) ||
            record.submission) {
            return false;
        }

        // activating 阶段只暂存；queueInteraction 会在 Ready 发出后 flush。
        record.submission = submission;
        if (record.status === 'activating') return true;
        return this._flushInteractionSubmission(record);
    }

    _flushInteractionSubmission(record) {
        if (!record || this._activeInteraction !== record ||
            record.status !== 'waiting_response' || !record.submission) {
            return false;
        }
        if (!this.networkClient) {
            this.cancelInteraction(record.interactionId, 'network_unavailable');
            return false;
        }

        const playerId = this.game.localPlayerId || this.game.humanPlayer?.id;
        if (playerId) {
            this.game.onlineProxy?._clearResponseTimer?.(playerId, record.interactionId);
        }

        const submission = record.submission;
        let result;
        try {
            if (submission.type === 'discard') {
                result = this.networkClient.discardCards(submission.cardIds, record.interactionId);
            } else if (submission.type === 'reveal_hero') {
                result = this.networkClient.send('reveal_hero', {
                    heroSlot: submission.heroSlot,
                    interactionId: record.interactionId
                });
            } else {
                result = this.networkClient.sendResponse(
                    submission.response,
                    submission.cardId,
                    submission.extraData,
                    record.interactionId
                );
            }
        } catch (error) {
            console.error(`[Interaction] ${record.interactionId} 提交失败:`, error);
            this.cancelInteraction(record.interactionId, 'submit_error');
            return false;
        }

        if (result === false) {
            this.cancelInteraction(record.interactionId, 'network_unavailable');
            return false;
        }
        this.game.onlineUI?.stopResponseTimer?.();
        this._completeInteraction(record);
        return result;
    }

    _completeInteraction(record) {
        if (!record || this._interactions.get(record.interactionId) !== record ||
            ['settled', 'cancelled'].includes(record.status)) {
            return false;
        }
        if (record._mountWatchdog) { clearTimeout(record._mountWatchdog); record._mountWatchdog = null; }

        record.status = 'settled';
        this._interactions.delete(record.interactionId);
        if (this.pendingResponse?.interactionId === record.interactionId) {
            this.pendingResponse = null;
        }
        if (this._activeInteraction === record) {
            this._activeInteraction = null;
            this.clearCurrentResponseType();
        }
        if (this._blockingInteraction === record) {
            this._blockingInteraction = null;
            this.unblockActionStream();
        }
        return true;
    }

    cancelInteraction(interactionId, reason = 'cancelled') {
        const record = this._interactions.get(interactionId);
        if (!record || ['settled', 'cancelled'].includes(record.status)) return false;
        if (record._mountWatchdog) { clearTimeout(record._mountWatchdog); record._mountWatchdog = null; }

        const wasActive = this._activeInteraction === record;
        record.status = 'cancelled';
        this._interactions.delete(interactionId);

        const playerId = this.game.localPlayerId || this.game.humanPlayer?.id;
        if (playerId) {
            this.game.onlineProxy?._clearResponseTimer?.(playerId, interactionId);
        }
        if (this.pendingResponse?.interactionId === interactionId) {
            this.pendingResponse = null;
        }

        try {
            if (wasActive) {
                this._activeInteraction = null;
                this.clearCurrentResponseType();
                this.game.onlineUI?.stopResponseTimer?.();
                // 先关闭 UI 并 resolve 旧 Promise，再解封队列；旧回调无法误投到新交互。
                record.onCancel?.(record, reason);
            }
        } catch (error) {
            console.error(`[Interaction] ${interactionId} 取消清理失败:`, error);
        } finally {
            if (this._blockingInteraction === record) {
                this._blockingInteraction = null;
                this.unblockActionStream();
            }
        }
        return true;
    }

    cancelAllInteractions(reason = 'cancelled') {
        const interactionIds = [...this._interactions.keys()];
        for (const interactionId of interactionIds) {
            this.cancelInteraction(interactionId, reason);
        }
    }

    /**
     * V10（2026-12-08）：玩家点击结束回合时本地完结出牌阶段交互。
     * 与服务端 endTurn 的 settlePlayPhaseInteraction 幂等（双端先到先结算）。
     */
    completePlayPhaseInteraction() {
        for (const record of this._interactions.values()) {
            if (record.kind === 'play_phase' && ['activating', 'waiting_response'].includes(record.status)) {
                return this._completeInteraction(record);
            }
        }
        return false;
    }

    isInteractionActive(interactionId, kind = null) {
        const record = this._interactions.get(interactionId);
        return !!record && this._activeInteraction === record &&
            ['activating', 'waiting_response'].includes(record.status) &&
            (!kind || record.kind === kind);
    }

    getActiveInteractionId(kind = null) {
        const record = this._activeInteraction;
        return record && ['activating', 'waiting_response'].includes(record.status) &&
            (!kind || record.kind === kind) ? record.interactionId : null;
    }

    blockActionStream() {
        if (this._isBlocked) return;
        this._isBlocked = true;
        console.log(`[ActionStream] Blocked (queueLen=${this._actionQueue.length})`);
    }

    unblockActionStream() {
        // 协议交互只能由相同 interactionId 完成或取消，旧分支不能误解封新交互。
        if (this._blockingInteraction) return false;
        if (!this._isBlocked) return true;
        this._isBlocked = false;
        console.log(`[ActionStream] Unblocked (queueLen=${this._actionQueue.length})`);
        if (this._blockResolver) {
            this._blockResolver();
            this._blockResolver = null;
        }
        if (!this._isProcessingAction && this._actionQueue.length > 0) {
            this._processActionQueue();
        }
        return true;
    }

    async _waitForUnblock() {
        if (!this._isBlocked) return;
        return new Promise(resolve => {
            this._blockResolver = resolve;
        });
    }

    /**
     * 释放"陈旧阻塞"：仅当阻塞中的交互已不在有效状态（被取消/结算/已移除）时才解封。
     * 修复（2026-11-22）：服务端 response_timeout（旧协议无 interactionId 分支）只调用了
     *   unblockActionStream()，但该方法在 _blockingInteraction 仍存在时直接返回 false，
     *   导致动作队列永久卡死：后续所有事件（含 response_required）都不再挂载 UI，
     *   表现为"对手对我使用【决斗】却从不让我响应，直接结算伤害"。
     * @param {string} reason - 释放原因（日志用）
     * @returns {boolean} 是否已释放
     */
    releaseStaleBlock(reason = 'stale') {
        const record = this._blockingInteraction;
        if (!record) {
            this.unblockActionStream();
            return true;
        }
        const stillValid = this._interactions.get(record.interactionId) === record &&
            ['activating', 'waiting_response'].includes(record.status);
        if (stillValid) return false;
        console.warn(`[ActionStream] 释放陈旧阻塞 ${record.interactionId} (${reason})`);
        this._blockingInteraction = null;
        this.unblockActionStream();
        return true;
    }

    async _processActionQueue() {
        if (this._isProcessingAction) return;
        this._isProcessingAction = true;

        try {
            while (this._actionQueue.length > 0) {
                await this._waitForUnblock();
                if (this._actionQueue.length === 0) break;

                const action = this._actionQueue.shift();
                const { eventName, handler, blocking, interaction, seqId } = action;
                if (interaction && interaction.status !== 'queued') {
                    console.log(`[ActionStream] Skip cancelled #${seqId} ${eventName}`);
                    continue;
                }
                console.log(`[ActionStream] Processing #${seqId} ${eventName} (blocking=${blocking}, remaining=${this._actionQueue.length})`);

                this._blockingInteraction = blocking ? interaction : null;
                if (blocking) this.blockActionStream();

                try {
                    await handler();
                } catch (error) {
                    console.error(`[ActionStream] Error processing #${seqId} ${eventName}:`, error);
                    if (blocking && !interaction) this.unblockActionStream();
                }

                // 修复（2026-11-22）：交互处理期间被取消/结算（handler 抛错后被上层取消等）
                //   时必须释放阻塞，否则动作队列永久卡死、后续响应 UI 全部无法挂载
                if (interaction && ['cancelled', 'settled'].includes(interaction.status) &&
                    this._blockingInteraction === interaction) {
                    this._blockingInteraction = null;
                    this.unblockActionStream();
                }

                // V11：快进时也等待动画队列（动画已被 AnimationSpeed 缩放到 ~1/3 时长），
                //      保证每个动作画面都完整展示后再播下一个（V10 的跳过导致画面缺失）
                if (this.game && this.game.animationManager && !this.game.animationManager.isQueueEmpty()) {
                    await this.game.animationManager.waitForQueueEmpty();
                }

                this._maybeExitFastForward();

                if (!blocking) {
                    // V11：快进期间动画时长本身已缩短提供节奏，间隔保持 0 以尽快消化积压
                    const gap = this._fastForward ? 0 : 50;
                    if (gap > 0) await new Promise(resolve => setTimeout(resolve, gap));
                }
            }
        } finally {
            this._isProcessingAction = false;
            if (this._actionQueue.length === 0) {
                console.log(`[ActionStream] Queue empty, processing complete`);
            }
        }
    }

    queueAnimationEvent(eventName, handler, options = {}) {
        this.queueAction(eventName, handler, options);
    }

    static enrichCard(card) {
        if (!card) return null;
        if (typeof card !== 'object') return card;

        if (typeof card.suit === 'string') {
            const suitMap = {
                'spade': SUITS.SPADE,
                'heart': SUITS.HEART,
                'club': SUITS.CLUB,
                'diamond': SUITS.DIAMOND
            };
            card.suit = suitMap[card.suit] || card.suit;
        }

        if (!card.data) {
            const cardData = CARD_DATABASE[card.key];
            if (cardData) {
                card.data = { ...cardData };
            } else {
                card.data = {
                    key: card.key,
                    name: card.name,
                    type: card.type,
                    subtype: card.subtype,
                    usageType: card.usageType,
                    targetType: card.targetType,
                    needTarget: card.needTarget,
                    description: card.description,
                    element: card.element,
                    range: card.range,
                    damage: card.damage,
                    distance: card.distance,
                    suit: card.suit,
                    rank: card.rank
                };
            }
        }

        // 确保 card 本身有 canRecast 字段，因为 getMultiTargetConfig 检查 card.canRecast
        if (card.canRecast === undefined && card.data && card.data.canRecast !== undefined) {
            card.canRecast = card.data.canRecast;
        }
        // 如果服务器发送了 canRecast，直接使用
        if (card.canRecast === undefined && card.key === 'tiesuo') {
            card.canRecast = true;
        }

        if (card.type === CARD_TYPES.EQUIP && card.data) {
            if (card.data.subtype && (!card.subtype || card.subtype !== card.data.subtype)) {
                card.subtype = card.data.subtype;
            }
            if (card.data.horseType && !card.horseType) {
                card.horseType = card.data.horseType;
            }
            if (card.data.range && !card.range) {
                card.range = card.data.range;
            }
        }

        if (!card.getFullName) {
            card.getFullName = function() {
                const suitName = this.suit?.name || '';
                const rank = this.rank || '';
                const name = this.name || '未知';
                if (suitName && rank) {
                    return `${suitName}${rank} ${name}`;
                }
                return name;
            };
        }
        if (!card.isRed) {
            card.isRed = function() {
                return this.suit?.color === 'red';
            };
        }
        if (!card.isBlack) {
            card.isBlack = function() {
                return this.suit?.color === 'black';
            };
        }
        return card;
    }

    get responseTimeout() {
        return window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT : 30000;
    }

    async connect(serverUrl) {
        if (this.networkClient && this.networkClient.isConnected()) {
            return;
        }

        // 在创建 NetworkClient 之前自动获取/复用 token (auto-guest)
        try {
            const ensured = await NetworkClient.ensureAuth(serverUrl);
            this.networkClient = new NetworkClient(serverUrl);
            this.networkClient.token = ensured.token;
            this.networkClient.user = ensured.user || null;
            // V10：统一滞后挂钩——所有带服务端时间戳的事件回报回放滞后
            this.networkClient.onServerTimestamp = (ts) => this.noteServerLag(ts);
        } catch (authErr) {
            console.warn('[GameNetworkAdapter] ensureAuth failed, falling back to localStorage:', authErr?.message || authErr);
            this.networkClient = new NetworkClient(serverUrl);
            if (!this.networkClient.token) {
                try {
                    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('sgs_auth') : null;
                    if (raw) {
                        const obj = JSON.parse(raw);
                        if (obj?.token) {
                            this.networkClient.token = obj.token;
                            this.networkClient.user = obj.user || null;
                            console.log('[GameNetworkAdapter] Restored token from localStorage fallback');
                        }
                    }
                } catch (_) {}
            }
            if (!this.networkClient.token) {
                console.error('[GameNetworkAdapter] No auth token available — game operations will fail with UNAUTHENTICATED. Refresh the page to retry auto-guest.');
            }
        }
        this.setupEventHandlers();

        return new Promise((resolve, reject) => {
            this.networkClient.connect()
                .then(() => {
                    this.isOnlineMode = true;
                    resolve();
                })
                .catch(error => {
                    console.error('[GameNetworkAdapter] Connection failed:', error);
                    reject(error);
                });
        });
    }

    setupEventHandlers() {
        if (this._eventHandlersSetup) {
            return;
        }
        this._eventHandlersSetup = true;
        // I-11 修复：60+ 个手写 networkClient.on 路由抽到 ClientEventRouter.js
        new ClientEventRouter(this).registerAll(this.networkClient);
    }

    handleGameStart(data) {
        const { gameState, players, yourPlayerId } = data;

        this.game.isOnlineMode = true;
        this.game.localPlayerId = yourPlayerId || this.playerId;
        this.game.networkAdapter = this;
        this.game.gameState = 'playing';
        this.game.gameMode = data.gameMode || gameState.gameMode || 'free';
        this.game.turnCount = gameState.turnCount || 1;
        this.game.phase = gameState.phase || 'idle';
        this.game.currentPlayerIndex = gameState.currentPlayerIndex || 0;
        this.game.heroSelectMode = data.heroSelectMode || 'random';
        this.game.heroSelectCount = data.heroSelectCount || 6;

        if (data.isDualHeroMode !== undefined) {
            this.game.isDualHeroMode = data.isDualHeroMode;
        }
        if (data.dualHeroSubMode) {
            this.game.dualHeroSubMode = data.dualHeroSubMode;
        }
        if (data.heroesPerPlayer) {
            this.game.heroesPerPlayer = data.heroesPerPlayer;
        }

        const isHeroSelectPhase = gameState.phase === 'hero_select' || data.heroSelectCandidates;

        if (!isHeroSelectPhase) {
            const startScreen = document.getElementById('start-screen');
            const gameContainer = document.getElementById('game-container');
            if (startScreen) startScreen.style.display = 'none';
            if (gameContainer) gameContainer.style.display = 'flex';
        }

        const playersArray = (gameState && gameState.players) ? gameState.players : (players || []);

        if (isHeroSelectPhase) {
            for (const playerState of playersArray) {
                if (!playerState || !playerState.id) continue;
                let existingPlayer = this.game.players.find(p => p && p.id === playerState.id);
                if (!existingPlayer) {
                    const isHuman = playerState.id === this.game.localPlayerId;
                    const heroKey = playerState.heroKey || null;
                    const customName = playerState.name || (isHuman ? '玩家' : playerState.id.substring(0, 8));
                    let playerName = customName;
                    const isAnModeInit = !!(playerState.isDualHeroMode && playerState.dualHeroSubMode === 'an');
                    if (!isAnModeInit && heroKey && HERO_DATABASE[heroKey]) {
                        playerName = HERO_DATABASE[heroKey].name;
                    } else if (!isAnModeInit && playerState.heroName) {
                        playerName = playerState.heroName;
                    }
                    const newPlayer = new Player(
                        playerState.id,
                        heroKey,
                        !isHuman,
                        false,
                        playerName
                    );
                    newPlayer.customName = customName;
                    newPlayer.isDualHeroMode = !!(playerState.isDualHeroMode || data.isDualHeroMode);
                    newPlayer.dualHeroSubMode = playerState.dualHeroSubMode || data.dualHeroSubMode || null;
                    if (newPlayer.isDualHeroMode && newPlayer.dualHeroSubMode === 'an') {
                        newPlayer.maxHp = 3;
                        newPlayer.hp = 3;
                    }
                    if (playerState.role) newPlayer.role = playerState.role;
                    if (playerState.team) newPlayer.team = playerState.team;
                    this.game.players.push(newPlayer);
                    if (isHuman) {
                        this.game.humanPlayer = newPlayer;
                    }
                }
            }
        } else {
            this.syncPlayersFromState(playersArray);
        }
        
        let heroSelectCandidates = null;
        if (data.heroSelectCandidates && typeof data.heroSelectCandidates === 'object') {
            if (data.heroSelectCandidates instanceof Map) {
                heroSelectCandidates = data.heroSelectCandidates.get(this.game.localPlayerId);
            } else if (Array.isArray(data.heroSelectCandidates)) {
                if (data.heroSelectCandidates.length > 0 && typeof data.heroSelectCandidates[0] === 'string') {
                    heroSelectCandidates = data.heroSelectCandidates;
                } else {
                    const entry = data.heroSelectCandidates.find(c => c.playerId === this.game.localPlayerId);
                    heroSelectCandidates = entry ? entry.candidates : null;
                }
            } else {
                heroSelectCandidates = data.heroSelectCandidates[this.game.localPlayerId];
            }
        }
        
        if (!heroSelectCandidates && gameState.heroSelectCandidates) {
            if (Array.isArray(gameState.heroSelectCandidates)) {
                if (gameState.heroSelectCandidates.length > 0 && typeof gameState.heroSelectCandidates[0] === 'string') {
                    heroSelectCandidates = gameState.heroSelectCandidates;
                } else {
                    const entry = gameState.heroSelectCandidates.find(c => c.playerId === this.game.localPlayerId);
                    heroSelectCandidates = entry ? entry.candidates : null;
                }
            } else {
                heroSelectCandidates = gameState.heroSelectCandidates[this.game.localPlayerId];
            }
        }
        
        const hasHeroCandidates = heroSelectCandidates && heroSelectCandidates.length > 0;

        if (hasHeroCandidates) {
            this.game.phase = 'hero_select';
            
            const localPlayer = playersArray.find(p => p && p.id === this.game.localPlayerId);
            
            this.game.heroSelectCandidates = heroSelectCandidates;
            this.game.playerIdentity = localPlayer?.role || null;
            this.game.playerTeam = localPlayer?.team || null;
            this.game.onlinePlayers = playersArray;
            
            if (!this._heroSelectScreenShown) {
                this._heroSelectScreenShown = true;
                setTimeout(() => {
                    try {
                        this.game.showOnlineHeroSelectScreen();
                    } catch (e) {
                        console.error('[GameNetworkAdapter] showOnlineHeroSelectScreen() ERROR:', e);
                    }
                }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.CARD_FLY_LAUNCH_DELAY) || 100);
            }
        } else if (gameState.phase === 'hero_select') {
            this.game.phase = 'hero_select';
            this.game.heroSelectCandidates = [];
            this.game.playerIdentity = playersArray.find(p => p && p.id === this.game.localPlayerId)?.role || null;
            this.game.playerTeam = playersArray.find(p => p && p.id === this.game.localPlayerId)?.team || null;
        } else {
            this.game.updateUI();
        }

        if (this.game.onOnlineGameStart) {
            this.game.onOnlineGameStart(data);
        }
    }

    _forceRefreshAllPlayerPanels() {
        const playerPositions = document.querySelectorAll('.player-position');
        playerPositions.forEach(container => {
            delete container._lastRenderedPlayerId;
            delete container._lastRenderedHeroKey;
            delete container._lastRenderedRoleKey;
            delete container._lastRenderedSkillsKey;
            delete container._lastRenderedEquipsKey;
            delete container._lastRenderedJudgingKey;
            delete container._lastRenderedHp;
            delete container._lastRenderedMaxHp;
            delete container._lastRenderedHandCount;
            delete container._lastRenderedDead;
            delete container._lastRenderedFaceUp;
            delete container._lastRenderedChained;
            delete container._lastRenderedActive;
            delete container._lastRenderedName;
            delete container._lastRenderedAvatar;
            delete container._lastRenderedDualHeroState;
        });

        const handArea = document.getElementById('hand-cards');
        if (handArea) {
            delete handArea._lastRenderedCardsKey;
        }
    }

    syncPlayersFromState(serverPlayers, gameState = null) {
        if (!serverPlayers || !Array.isArray(serverPlayers)) return;
        
        // Sync game-level state from gameState
        if (gameState) {
            if (gameState.deckCount !== undefined) {
                if (this.game.deck) {
                    this.game.deck.deckCount = gameState.deckCount;
                }
                this.game.deckCount = gameState.deckCount;
            }
            if (gameState.discardCount !== undefined) {
                if (this.game.deck) {
                    this.game.deck.discardCount = gameState.discardCount;
                }
                this.game.discardCount = gameState.discardCount;
            }
            // 同步弃牌堆内容
            if (gameState.discardPile && Array.isArray(gameState.discardPile) && this.game.deck) {
                if (!this.game.deck.discardPile) this.game.deck.discardPile = [];
                if (this.game.deck.discardPile.length !== gameState.discardPile.length) {
                    const suitMap = { spade: SUITS.SPADE, heart: SUITS.HEART, club: SUITS.CLUB, diamond: SUITS.DIAMOND };
                    this.game.deck.discardPile = gameState.discardPile.map(c => {
                        const suit = suitMap[c.suit] || {name: c.suit || '', symbol: c.suit || '', color: 'black'};
                        return {
                            key: c.key, name: c.name, type: c.type, suit: suit,
                            rank: c.rank, color: (c.suit === 'heart' || c.suit === 'diamond') ? 'red' : 'black'
                        };
                    });
                    this.game.discardCount = this.game.deck.discardPile.length;
                }
            }
            if (gameState.turnCount !== undefined) {
                this.game.turnCount = gameState.turnCount;
            }
            if (gameState.phase !== undefined) {
                this.game.phase = gameState.phase;
            }
            if (gameState.currentPlayerId !== undefined) {
                this.game.currentPlayerId = gameState.currentPlayerId;
                this.game.currentPlayerIndex = this.game.players.findIndex(p => p && p.id === gameState.currentPlayerId);
            }
            if (gameState.gameLog && Array.isArray(gameState.gameLog)) {
                // Use server-authoritative log synchronization
                if (this.game.syncNewLogEntriesOnly) {
                    this.game.syncNewLogEntriesOnly(gameState.gameLog);
                } else if (this.game.syncGameLogFromServer) {
                    this.game.syncGameLogFromServer(gameState.gameLog);
                } else {
                    // Fallback: only add new log entries that don't exist yet
                    const existingMessages = new Set(this.game.gameLog?.map(l => l.message) || []);
                    for (const logEntry of gameState.gameLog) {
                        if (logEntry && logEntry.message && !existingMessages.has(logEntry.message)) {
                            if (!this.game.gameLog) this.game.gameLog = [];
                            this.game.gameLog.push(logEntry);
                        }
                    }
                }
            }
        }
        
        // Track player order from server
        const playerOrder = [];
        
        for (const playerState of serverPlayers) {
            let existingPlayer = this.game.players.find(p => p && p.id === playerState.id);
            
            if (!existingPlayer) {
                const isHuman = playerState.id === this.game.localPlayerId;
                const isAI = !isHuman;
                const heroKey = playerState.heroKey || null;
                const customName = playerState.name || (isHuman ? '玩家' : playerState.id.substring(0, 8));
                let playerName = customName;
                const isAnMode = !!(playerState.isDualHeroMode && playerState.dualHeroSubMode === 'an');
                if (!isAnMode && heroKey && HERO_DATABASE[heroKey]) {
                    playerName = HERO_DATABASE[heroKey].name;
                } else if (!isAnMode && playerState.heroName) {
                    playerName = playerState.heroName;
                }
                
                const newPlayer = new Player(
                    playerState.id,
                    heroKey,
                    isAI,
                    false,
                    playerName
                );
                
                // Store original AI name (e.g., "水镜先生") for hover display
                newPlayer.customName = customName;

                // V14（2026-12-08）：新建玩家时同步存活状态。
                //   断线重连/中途进房时若场上有已阵亡玩家，新建 Player 不带 isDead 会导致
                //   阵亡玩家面板显示为存活（身份徽章不公开、血量显示异常）。
                if (playerState.isDead !== undefined) {
                    newPlayer.isDead = playerState.isDead;
                }
                if (playerState.role) {
                    newPlayer.role = playerState.role;
                }
                if (playerState.team) {
                    newPlayer.team = playerState.team;
                }
                if (playerState.hp !== undefined) {
                    newPlayer.hp = playerState.hp;
                }
                if (playerState.maxHp !== undefined) {
                    newPlayer.maxHp = playerState.maxHp;
                }
                
                existingPlayer = newPlayer;
                
                // Set humanPlayer if this is the local player
                if (isHuman) {
                    this.game.humanPlayer = newPlayer;
                }
            }
            
            playerOrder.push(existingPlayer);
            
            if (playerState.name) {
                existingPlayer.customName = playerState.name;
            }
            
            const isGameDualHeroMode = this.game.isDualHeroMode;
            const isGameAnMode = this.game.dualHeroSubMode === 'an';
            const playerWasDualHero = existingPlayer.isDualHeroMode;
            
            if (playerState.hp !== undefined && !(isGameDualHeroMode && playerState.hp <= 0 && existingPlayer.hp > 0)) {
                existingPlayer.hp = playerState.hp;
            }
            if (playerState.maxHp !== undefined && !(isGameDualHeroMode && playerState.maxHp <= 0 && existingPlayer.maxHp > 0)) {
                existingPlayer.maxHp = playerState.maxHp;
            }
            if (playerState.isDead !== undefined) {
                existingPlayer.isDead = playerState.isDead;
            }
            if (playerState.role !== undefined) {
                existingPlayer.role = playerState.role;
            }
            if (playerState.team !== undefined) {
                existingPlayer.team = playerState.team;
            }
            if (playerState.chained !== undefined) {
                existingPlayer.chained = playerState.chained;
            }
            if (playerState.flipped !== undefined) {
                existingPlayer.flipped = playerState.flipped;
            }
            if (playerState.equipments !== undefined) {
                if (!existingPlayer.equipments) {
                    existingPlayer.equipments = {};
                }
                if (playerState.equipments.weapon !== undefined) {
                    existingPlayer.equipments.weapon = playerState.equipments.weapon;
                }
                if (playerState.equipments.armor !== undefined) {
                    existingPlayer.equipments.armor = playerState.equipments.armor;
                }
                if (playerState.equipments.horsePlus !== undefined) {
                    existingPlayer.equipments.horsePlus = playerState.equipments.horsePlus;
                }
                if (playerState.equipments.horseMinus !== undefined) {
                    existingPlayer.equipments.horseMinus = playerState.equipments.horseMinus;
                }
            }
            const isOtherPlayerAnDualHero = playerState.isDualHeroMode && playerState.dualHeroSubMode === 'an' && playerState.id !== this.game.localPlayerId;

            if (isOtherPlayerAnDualHero && (!playerState.heroKeys || playerState.heroKeys.length === 0)) {
                existingPlayer.isDualHeroMode = true;
                existingPlayer.dualHeroSubMode = 'an';
                if (!existingPlayer.heroes || existingPlayer.heroes.length === 0) {
                    existingPlayer.heroes = [
                        { key: null, data: null, status: 'hidden', slot: 'primary' },
                        { key: null, data: null, status: 'hidden', slot: 'secondary' }
                    ];
                }
                existingPlayer.heroStatuses = [
                    { key: null, status: 'hidden' },
                    { key: null, status: 'hidden' }
                ];
                existingPlayer.name = '???/???';
                existingPlayer.faction = '未知';
                existingPlayer.gender = '未知';
                if (playerState.hp !== undefined) existingPlayer.hp = playerState.hp;
                if (playerState.maxHp !== undefined) existingPlayer.maxHp = playerState.maxHp;
                if (playerState.skills) {
                    existingPlayer.skills = playerState.skills;
                }
            } else if (playerState.isDualHeroMode && playerState.heroKeys && playerState.heroKeys.length === 2) {
                existingPlayer.isDualHeroMode = true;
                existingPlayer.dualHeroSubMode = playerState.dualHeroSubMode || null;
                existingPlayer.heroKeys = playerState.heroKeys;
                existingPlayer.heroKey = playerState.heroKeys[0];

                const primaryHeroData = HERO_DATABASE[playerState.heroKeys[0]];
                const secondaryHeroData = HERO_DATABASE[playerState.heroKeys[1]];

                if (primaryHeroData && secondaryHeroData) {
                    const dualHeroSubMode = playerState.dualHeroSubMode || null;

                    existingPlayer.heroes = [
                        {
                            key: playerState.heroKeys[0],
                            data: primaryHeroData,
                            status: dualHeroSubMode === 'an' ? 'hidden' : 'revealed',
                            slot: 'primary'
                        },
                        {
                            key: playerState.heroKeys[1],
                            data: secondaryHeroData,
                            status: 'hidden',
                            slot: 'secondary'
                        }
                    ];
                    existingPlayer.heroStatuses = [
                        { key: playerState.heroKeys[0], status: dualHeroSubMode === 'an' ? 'hidden' : 'revealed' },
                        { key: playerState.heroKeys[1], status: 'hidden' }
                    ];

                    if (playerState.heroes) {
                        // 修复（2026-07-21）：改为按 slot 匹配，对齐服务端权威状态
                        //   根因：服务端 revealHeroForPlayer 的 SWAP 逻辑只更新 heroes[i].slot 字段
                        //   和 heroKeys 顺序，未重排 heroes 数组本身。SWAP 后 heroes[i] 与 heroKeys[i]
                        //   不对应，按索引匹配会导致 status 错位，引发"无法亮出/亮出后卡死"
                        //   改为按 slot 匹配（slot 字段始终可靠，不受 SWAP 影响）
                        for (const serverHero of playerState.heroes) {
                            const clientHero = existingPlayer.heroes.find(h => h.slot === serverHero.slot);
                            if (clientHero) {
                                clientHero.status = serverHero.status;
                            }
                        }
                        if (playerState.heroStatuses) {
                            existingPlayer.heroStatuses = playerState.heroStatuses;
                        }
                    }

                    const revealedPrimary = existingPlayer.heroes[0].status === 'revealed';
                    const revealedSecondary = existingPlayer.heroes.length > 1 && existingPlayer.heroes[1].status === 'revealed';

                    if (dualHeroSubMode === 'an') {
                        if (!revealedPrimary && !revealedSecondary) {
                            existingPlayer.name = '???/???';
                            existingPlayer.faction = '未知';
                            existingPlayer.gender = '未知';
                            existingPlayer.maxHp = playerState.maxHp !== undefined ? playerState.maxHp : 3;
                        } else if (revealedPrimary && !revealedSecondary) {
                            existingPlayer.hero = primaryHeroData;
                            existingPlayer.heroData = primaryHeroData;
                            existingPlayer.name = `${primaryHeroData.name}/???`;
                            existingPlayer.faction = primaryHeroData.faction;
                            existingPlayer.gender = primaryHeroData.gender;
                            existingPlayer.maxHp = playerState.maxHp !== undefined ? playerState.maxHp : primaryHeroData.hp;
                        } else {
                            existingPlayer.hero = primaryHeroData;
                            existingPlayer.heroData = primaryHeroData;
                            existingPlayer.name = `${primaryHeroData.name}/${secondaryHeroData.name}`;
                            existingPlayer.faction = primaryHeroData.faction;
                            existingPlayer.gender = primaryHeroData.gender;
                            existingPlayer.maxHp = playerState.maxHp !== undefined ? playerState.maxHp : (primaryHeroData.hp + secondaryHeroData.hp - 2);
                        }
                    } else {
                        existingPlayer.hero = primaryHeroData;
                        existingPlayer.heroData = primaryHeroData;
                        existingPlayer.name = `${primaryHeroData.name}/${secondaryHeroData.name}`;
                        existingPlayer.faction = primaryHeroData.faction;
                        existingPlayer.gender = primaryHeroData.gender;
                        existingPlayer.maxHp = playerState.maxHp !== undefined ? playerState.maxHp : (primaryHeroData.hp + secondaryHeroData.hp - 2);
                    }

                    existingPlayer.hp = playerState.hp !== undefined ? playerState.hp : existingPlayer.maxHp;

                    const prevUsedMap = {};
                    existingPlayer.skills.forEach(s => {
                        const key = s.id || s.name;
                        if (key && s.used !== undefined) prevUsedMap[key] = s.used;
                    });
                    const serverSkillMap = {};
                    if (playerState.skills && Array.isArray(playerState.skills)) {
                        playerState.skills.forEach(s => {
                            if (typeof s === 'object') {
                                const key = s.id || s.name;
                                if (key) serverSkillMap[key] = s;
                            }
                        });
                    }
                    const allSkills = [];
                    primaryHeroData.skills.forEach(s => {
                        const skillId = s.id || s.name;
                        const heroState = playerState.heroes?.find(h => h.key === playerState.heroKeys[0]);
                        const serverSkill = serverSkillMap[skillId];
                        allSkills.push({
                            ...s,
                            used: serverSkill ? (serverSkill.used || 0) : (prevUsedMap[skillId] !== undefined ? prevUsedMap[skillId] : 0),
                            heroKey: playerState.heroKeys[0],
                            slot: 'primary',
                            hidden: dualHeroSubMode === 'an' && heroState?.status === 'hidden'
                        });
                    });
                    secondaryHeroData.skills.forEach(s => {
                        const skillId = s.id || s.name;
                        const heroState = playerState.heroes?.find(h => h.key === playerState.heroKeys[1]);
                        const serverSkill = serverSkillMap[skillId];
                        allSkills.push({
                            ...s,
                            used: serverSkill ? (serverSkill.used || 0) : (prevUsedMap[skillId] !== undefined ? prevUsedMap[skillId] : 0),
                            heroKey: playerState.heroKeys[1],
                            slot: 'secondary',
                            hidden: !revealedSecondary
                        });
                    });
                    existingPlayer.skills = allSkills;
                }
            } else if (playerState.isDualHeroMode && playerState.dualHeroSubMode === 'an' && playerState.heroKeys && playerState.heroKeys.length === 1) {
                existingPlayer.isDualHeroMode = true;
                existingPlayer.dualHeroSubMode = 'an';
                existingPlayer.heroKeys = playerState.heroKeys;
                existingPlayer.heroKey = playerState.heroKeys[0];

                const primaryHeroData = HERO_DATABASE[playerState.heroKeys[0]];
                if (primaryHeroData) {
                    existingPlayer.heroes = [
                        { key: playerState.heroKeys[0], data: primaryHeroData, status: 'revealed', slot: 'primary' },
                        { key: null, data: null, status: 'hidden', slot: 'secondary' }
                    ];
                    existingPlayer.heroStatuses = [
                        { key: playerState.heroKeys[0], status: 'revealed' },
                        { key: null, status: 'hidden' }
                    ];
                    existingPlayer.hero = primaryHeroData;
                    existingPlayer.heroData = primaryHeroData;
                    existingPlayer.name = `${primaryHeroData.name}/???`;
                    existingPlayer.faction = primaryHeroData.faction;
                    existingPlayer.gender = primaryHeroData.gender;
                    existingPlayer.maxHp = playerState.maxHp !== undefined ? playerState.maxHp : primaryHeroData.hp;
                    existingPlayer.hp = playerState.hp !== undefined ? playerState.hp : existingPlayer.maxHp;

                    if (playerState.skills) {
                        existingPlayer.skills = playerState.skills;
                    } else {
                        const allSkills = [];
                        primaryHeroData.skills.forEach(s => {
                            allSkills.push({...s, used: 0, heroKey: playerState.heroKeys[0], slot: 'primary', hidden: false});
                        });
                        existingPlayer.skills = allSkills;
                    }
                }
            } else if (playerState.heroKey) {
                existingPlayer.heroKey = playerState.heroKey;
                if (HERO_DATABASE[playerState.heroKey]) {
                    const heroData = HERO_DATABASE[playerState.heroKey];
                    existingPlayer.name = heroData.name;
                    existingPlayer.hero = heroData;
                    existingPlayer.heroData = heroData;
                    existingPlayer.faction = heroData.faction;
                    existingPlayer.gender = heroData.gender;
                    
                    if (playerState.skills && Array.isArray(playerState.skills) && playerState.skills.length > 0) {
                        const serverSkillMap = {};
                        playerState.skills.forEach(s => {
                            if (typeof s === 'object') {
                                const key = s.id || s.name;
                                if (key) serverSkillMap[key] = s;
                            }
                        });
                        existingPlayer.skills = playerState.skills.map(s => {
                            if (typeof s === 'string') {
                                const skillDef = heroData.skills.find(hs => (hs.id || hs.name) === s || hs.name === s);
                                return { ...(skillDef || {name: s}), used: 0, heroKey: playerState.heroKey, slot: 'primary' };
                            }
                            // 优先使用服务器传来的 used 字段，没有则保持 0
                            const skillId = s.id || s.name;
                            const origSkill = heroData.skills.find(hs => (hs.id || hs.name) === skillId || hs.name === skillId);
                            return { 
                                ...(origSkill || s), 
                                ...s,
                                used: s.used !== undefined ? s.used : 0, 
                                heroKey: s.heroKey || playerState.heroKey, 
                                slot: s.slot || 'primary' 
                            };
                        });
                    } else {
                        const prevUsedMap = {};
                        const serverSkillMap = {};
                        if (playerState.skills && Array.isArray(playerState.skills)) {
                            playerState.skills.forEach(s => {
                                if (typeof s === 'object') {
                                    const key = s.id || s.name;
                                    if (key) serverSkillMap[key] = s;
                                }
                            });
                        }
                        existingPlayer.skills.forEach(s => {
                            const key = s.id || s.name;
                            if (key && s.used !== undefined) prevUsedMap[key] = s.used;
                        });
                        existingPlayer.skills = heroData.skills.map(s => {
                            const skillId = s.id || s.name;
                            const serverSkill = serverSkillMap[skillId];
                            return {
                                ...s,
                                used: serverSkill && serverSkill.used !== undefined ? serverSkill.used : 
                                      (prevUsedMap[skillId] !== undefined ? prevUsedMap[skillId] : 0),
                                heroKey: playerState.heroKey,
                                slot: 'primary'
                            };
                        });
                    }
                    
                    existingPlayer.heroes = [{
                        key: playerState.heroKey,
                        data: heroData,
                        status: 'revealed',
                        slot: 'primary'
                    }];
                    existingPlayer.heroStatuses = [{ key: playerState.heroKey, status: 'revealed' }];
                }
            }
            // Update customName if server provides a different name (for AI players)
            // Always update customName for AI players to ensure AI name (e.g., "水镜先生") is displayed on hover
            if (playerState.name) {
                if (playerState.name !== existingPlayer.name) {
                    // Server name is different from player name, store it as customName (AI name)
                    existingPlayer.customName = playerState.name;
                } else {
                    // Server name equals player name (both are hero names), use a default AI name
                    existingPlayer.customName = 'AI玩家' + existingPlayer.id.substring(0, 6);
                }
            }

            if (playerState.handCards) {
                existingPlayer.hand = playerState.handCards.map(card => {
                    if (!card) return null;
                    if (typeof card === 'string') {
                        const cardKey = card;
                        const cardData = CARD_DATABASE[cardKey];
                        return GameNetworkAdapter.enrichCard({
                            key: cardKey,
                            data: cardData,
                            id: Math.random().toString(36).substring(2, 11),
                            type: cardData ? cardData.type : 'basic',
                            name: cardData ? cardData.name : cardKey
                        });
                    }
                    // enrichCard will handle missing card.data for server-sent cards
                    return GameNetworkAdapter.enrichCard(card);
                }).filter(c => c !== null);
                existingPlayer.handCards = existingPlayer.hand;
                existingPlayer.handCardCount = existingPlayer.hand.length;
            } else if (playerState.handCardCount !== undefined) {
                existingPlayer.handCardCount = playerState.handCardCount;
                existingPlayer.hand = existingPlayer.hand || [];
                existingPlayer.handCards = existingPlayer.handCards || [];
                
                // 如果 handCardCount 和 hand.length 不一致，更新 hand 数组以匹配
                if (existingPlayer.handCardCount !== existingPlayer.hand.length) {
                    const newHand = [];
                    for (let i = 0; i < existingPlayer.handCardCount; i++) {
                        if (existingPlayer.hand[i]) {
                            newHand.push(existingPlayer.hand[i]);
                        } else {
                            // 创建占位卡牌
                            newHand.push({ key: 'back', name: '手牌', id: 'placeholder_' + i });
                        }
                    }
                    existingPlayer.hand = newHand;
                    existingPlayer.handCards = newHand;
                }
            }

            if (playerState.equipments) {
                const equips = {};
                const equipments = {};
                for (const [slot, equipCard] of Object.entries(playerState.equipments)) {
                    if (!equipCard) continue;
                    if (typeof equipCard === 'string') {
                        const cardData = CARD_DATABASE[equipCard];
                        const cardObj = GameNetworkAdapter.enrichCard({
                            key: equipCard,
                            data: cardData,
                            id: Math.random().toString(36).substring(2, 11),
                            type: cardData ? cardData.type : 'equip',
                            name: cardData ? cardData.name : equipCard
                        });
                        equips[slot] = cardObj;
                        equipments[slot] = cardObj;
                    } else {
                        // enrichCard will handle missing card.data for server-sent cards
                        equips[slot] = GameNetworkAdapter.enrichCard(equipCard);
                        equipments[slot] = GameNetworkAdapter.enrichCard(equipCard);
                    }
                }
                existingPlayer.equips = equips;
                existingPlayer.equipments = equipments;
            }
            if (playerState.skills) {
                existingPlayer.skills = playerState.skills;
            }
            if (playerState.judgeCards !== undefined) {
                existingPlayer.judging = playerState.judgeCards.map(c => {
                    if (typeof c === 'string') {
                        const cardData = CARD_DATABASE[c];
                        return {
                            key: c,
                            id: c,
                            name: cardData ? cardData.name : c,
                            type: cardData ? cardData.type : 'trick'
                        };
                    }
                    return { key: c.key, id: c.id || c.key, name: c.name || c.key, type: c.type || 'trick', suit: c.suit, rank: c.rank };
                });
            }
        }
        
        // Update players array - 始终保持现有玩家顺序，避免面板跳动
        const hasExistingPlayers = this.game.players && this.game.players.length > 0;
        if (hasExistingPlayers) {
            const oldPlayerIds = this.game.players.filter(p => p).map(p => p.id);
            const serverIds = new Set(playerOrder.map(p => p.id));
            const newPlayers = [];
            for (const oldId of oldPlayerIds) {
                if (serverIds.has(oldId)) {
                    const p = this.game.players.find(pl => pl && pl.id === oldId);
                    if (p) newPlayers.push(p);
                }
            }
            for (const playerState of playerOrder) {
                if (!oldPlayerIds.includes(playerState.id)) {
                    newPlayers.push(playerState);
                }
            }
            const newPlayerIds = newPlayers.map(p => p.id).join(',');
            if (oldPlayerIds.join(',') !== newPlayerIds) {
                this.game.players = newPlayers;
            }
        } else if (this.game.isOnlineMode && this.game.localPlayerId && playerOrder.length > 1) {
            const localIndex = playerOrder.findIndex(p => p && p.id === this.game.localPlayerId);
            if (localIndex > 0) {
                const reordered = playerOrder.slice(localIndex).concat(playerOrder.slice(0, localIndex));
                this.game.players = reordered;
            } else {
                this.game.players = playerOrder;
            }
        } else {
            this.game.players = playerOrder;
        }

        // 身份模式联机：确保本地玩家始终在 index 0（bottom 位置）
        if (this.game.gameMode === 'identity' && this.game.isOnlineMode && this.game.localPlayerId && this.game.players.length > 1) {
            const localIdx = this.game.players.findIndex(p => p && p.id === this.game.localPlayerId);
            if (localIdx > 0) {
                console.warn('[GameNetworkAdapter] Local player not at index 0 (at', localIdx, '), reordering to fix position mapping');
                const localPlayer = this.game.players[localIdx];
                const reordered = [localPlayer];
                for (let i = 0; i < this.game.players.length; i++) {
                    if (i !== localIdx) reordered.push(this.game.players[i]);
                }
                this.game.players = reordered;
            }
        }

        // Fix currentPlayerIndex after reordering
        if (this.game.currentPlayerId) {
            this.game.currentPlayerIndex = this.game.players.findIndex(p => p && p.id === this.game.currentPlayerId);
        } else if (this.game.currentPlayerIndex >= 0 && this.game.currentPlayerIndex < this.game.players.length) {
            const currentId = playerOrder[this.game.currentPlayerIndex]?.id;
            if (currentId) {
                this.game.currentPlayerIndex = this.game.players.findIndex(p => p && p.id === currentId);
            }
        }

        // Sync humanPlayer reference to point to the same object in players array
        if (this.game.localPlayerId) {
            const localPlayerInArray = this.game.players.find(p => p && p.id === this.game.localPlayerId);
            if (localPlayerInArray) {
                this.game.humanPlayer = localPlayerInArray;
            }
        }

        // V14（2026-12-08）：恢复身份场手动标记（localStorage 持久化，幂等补缺）。
        //   页面刷新/断线重连后 syncPlayersFromState 是所有状态恢复的必经点，
        //   在此恢复"？"标记，保证阵亡/存活玩家的身份标记不丢。
        if (this.game._restoreRoleMarks) {
            this.game._restoreRoleMarks();
        }

    }

    handleRemoteCardUse(data) {
        if (this.game.handleRemoteUseCard) {
            this.game.handleRemoteUseCard(data);
        }
    }

    async createRoom(options = {}) {
        if (!this.networkClient) {
            throw new Error('未连接到服务器');
        }

        if (this.roomId) {
            return { success: true, message: '已在房间中', existingRoomId: this.roomId };
        }

        if (this._isCreatingRoom) {
            return { success: false, message: '正在创建房间，请稍候' };
        }

        this._isCreatingRoom = true;

        try {
            const result = await this.networkClient.createRoom(options);

            if (result && result.success) {
                this.roomId = result.room.id;
                this.isHost = true;
            }

            return result;
        } finally {
            this._isCreatingRoom = false;
        }
    }

    async joinRoom(roomId, password = null) {
        if (!this.networkClient) {
            throw new Error('未连接到服务器');
        }
        return await this.networkClient.joinRoom(roomId, password, {
            name: this.game.humanPlayer?.name || '玩家',
            heroKey: this.game.selectedHero
        });
    }

    async leaveRoom() {
        if (!this.networkClient) {
            return { success: true };
        }
        return await this.networkClient.leaveRoom();
    }

    async setReady(ready = true) {
        if (!this.networkClient) {
            throw new Error('未连接到服务器');
        }
        return await this.networkClient.setPlayerReady(ready);
    }

    async startGame(heroSelectMode = 'random') {
        if (!this.networkClient) {
            throw new Error('未连接到服务器');
        }
        return await this.networkClient.startGame(heroSelectMode);
    }

    selectHero(heroKey) {
        if (!this.networkClient) {
            throw new Error('未连接到服务器');
        }
        return this.networkClient.selectHero(heroKey);
    }

    useCard(cardId, targetIds = [], additionalData = {}) {
        if (!this.networkClient) {
            return;
        }
        return this.networkClient.useCard(cardId, targetIds, additionalData);
    }

    useSkill(skillId, targetIds = [], cardIds = [], additionalData = {}) {
        if (!this.networkClient) {
            return;
        }
        return this.networkClient.useSkill(skillId, targetIds, cardIds, additionalData);
    }

    sendResponse(response, cardId = null, extraData = null) {
        const record = this._activeInteraction;
        if (this._protocolMode) {
            if (!record || !['response', 'reveal_hero'].includes(record.kind)) return false;
            const requestedType = extraData?.responseType || this.networkClient?._currentResponseType || response;
            if (requestedType !== record.responseType) {
                console.warn(`[Interaction] 响应类型不匹配: expected=${record.responseType}, actual=${requestedType}`);
                return false;
            }
            return this._submitInteraction(record, {
                type: 'response',
                response,
                cardId,
                extraData: { ...(extraData || {}), responseType: record.responseType }
            });
        }

        if (!this.networkClient) return;
        if (this.game?.onlineProxy?._clearResponseTimer) {
            const playerId = this.game.localPlayerId || this.game.humanPlayer?.id;
            if (playerId) this.game.onlineProxy._clearResponseTimer(playerId);
        }
        const result = this.networkClient.sendResponse(response, cardId, extraData);
        this.unblockActionStream();
        return result;
    }

    // 同步当前 responseType 到 NetworkClient，确保 sendResponse('use'/'pass', null)
    // 能正确回退到最近一次 response_required 的 responseType。
    // 修复 2026-06-18：此前该方法缺失，导致 _currentResponseType 始终为 null，
    // 所有 yesNo 弹窗的 sendResponse('use', null) 都发送 responseType:'use'，
    // 服务器无法匹配 playerId:<skill> 回调，技能静默失效。
    setCurrentResponseType(type) {
        if (this.networkClient) {
            this.networkClient.setCurrentResponseType(type);
        }
    }

    clearCurrentResponseType() {
        if (this.networkClient) {
            this.networkClient.clearCurrentResponseType();
        }
    }

    discardCards(cardIds) {
        const record = this._activeInteraction;
        if (this._protocolMode) {
            if (!record || record.kind !== 'discard') return false;
            return this._submitInteraction(record, { type: 'discard', cardIds });
        }

        if (!this.networkClient) return;
        const result = this.networkClient.discardCards(cardIds);
        this.unblockActionStream();
        return result;
    }

    endTurn() {
        if (!this.networkClient) {
            return;
        }
        return this.networkClient.endTurn();
    }

    selectOption(optionId) {
        if (!this.networkClient) {
            return;
        }
        return this.networkClient.selectOption(optionId);
    }

    selectTarget(targetIds) {
        if (!this.networkClient) {
            return;
        }
        return this.networkClient.selectTarget(targetIds);
    }

    sendRevealHero(heroSlot) {
        const record = this._activeInteraction;
        if (record?.kind === 'reveal_hero') {
            return this._submitInteraction(record, { type: 'reveal_hero', heroSlot });
        }

        // 技能响应中的主动亮将只是副作用，不能完成或解封当前响应交互。
        if (!this.networkClient) return;
        const result = this.networkClient.send('reveal_hero', { heroSlot });
        if (!this._protocolMode) this.unblockActionStream();
        return result;
    }

    isConnected() {
        return this.networkClient && this.networkClient.isConnected();
    }

    isInRoom() {
        return this.roomId !== null;
    }

    isHostPlayer() {
        return this.isHost;
    }

    getRoomId() {
        return this.roomId;
    }

    getPlayerId() {
        return this.playerId;
    }

    on(event, handler) {
        if (this.networkClient) {
            return this.networkClient.on(event, handler);
        }
        return () => {};
    }

    async disconnect() {
        this.cancelAllInteractions('disconnect');
        this.unblockActionStream();
        if (this.networkClient) {
            this.networkClient.destroy();
            this.networkClient = null;
        }
        this.isOnlineMode = false;
        this.roomId = null;
        this.playerId = null;
        this.isHost = false;
    }

    async kickPlayer(playerId) {
        if (!this.isHost) {
            return { success: false, message: '只有房主才能踢人' };
        }
        if (!this.networkClient || !this.roomId) {
            return { success: false, message: '未连接到房间' };
        }
        
        return new Promise((resolve) => {
            const timeout = setTimeout(() => {
                resolve({ success: false, message: '请求超时' });
            }, 5000);
            
            this.networkClient.once('player_kicked', (data) => {
                clearTimeout(timeout);
                if (data.success) {
                    resolve({ success: true });
                } else {
                    resolve({ success: false, message: data.message || '踢人失败' });
                }
            });
            
            this.networkClient.send('kick_player', { roomId: this.roomId, playerId });
        });
    }

    async addAI(count = 1) {
        if (!this.isHost) {
            return { success: false, message: '只有房主才能添加AI' };
        }
        if (!this.networkClient || !this.roomId) {
            return { success: false, message: '未连接到房间' };
        }
        
        return new Promise((resolve) => {
            const timeout = setTimeout(() => {
                resolve({ success: false, message: '请求超时' });
            }, 5000);
            
            this.networkClient.once('ai_added', (data) => {
                clearTimeout(timeout);
                if (data.success) {
                    resolve({ success: true, count: data.count || count });
                } else {
                    resolve({ success: false, message: data.message || '添加AI失败' });
                }
            });
            
            this.networkClient.send('add_ai', { roomId: this.roomId, count });
        });
    }

    async setRoomOptions(options) {
        if (!this.isHost) {
            return { success: false, message: '只有房主才能修改设置' };
        }
        if (!this.networkClient || !this.roomId) {
            return { success: false, message: '未连接到房间' };
        }
        
        return new Promise((resolve) => {
            const timeout = setTimeout(() => {
                resolve({ success: false, message: '请求超时' });
            }, 5000);
            
            this.networkClient.once('room_options_updated', (data) => {
                clearTimeout(timeout);
                if (data.success) {
                    resolve({ success: true });
                } else {
                    resolve({ success: false, message: data.message || '设置更新失败' });
                }
            });
            
            this.networkClient.send('set_room_options', { roomId: this.roomId, options });
        });
    }
}

window.GameNetworkAdapter = GameNetworkAdapter;