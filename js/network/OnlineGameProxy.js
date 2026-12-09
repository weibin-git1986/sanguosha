class OnlineGameProxy {
    constructor(game) {
        this.game = game;
        this.networkClient = null;
        this.adapter = null;
        this.connected = false;
        this.inRoom = false;
        this.isHost = false;
        this.roomId = null;
        this.playerId = null;
        this.localPlayerId = null;
        this.latency = 0;
        this.responseTimers = new Map();
        this.pendingResponses = new Map();
        this.chatMessages = [];
        this.maxChatMessages = 100;
        this._eventHandlers = new Map();
        this._coreHandlersSetup = false;
    }

    connect(serverUrl) {
        // 如果已经在连接中，返回现有的 Promise
        if (this._connectionPromise) {
            console.log('[OnlineGameProxy] Connection already in progress, returning existing promise');
            return this._connectionPromise;
        }
        
        // 如果已连接，直接返回
        if (this.connected && this.networkClient) {
            console.log('[OnlineGameProxy] Already connected, returning resolved promise');
            return Promise.resolve();
        }

        this._connectionPromise = new Promise((resolve, reject) => {
            if (typeof NetworkClient === 'undefined') {
                reject(new Error('NetworkClient 未加载'));
                return;
            }
            if (typeof GameNetworkAdapter === 'undefined') {
                reject(new Error('GameNetworkAdapter 未加载'));
                return;
            }

            // 先自动获取/复用 token (auto-guest)，确保后续 socket.io 握手带上 auth.token
            this._ensureAuthAndCreateClient(serverUrl).then(() => {
                if (!this._coreHandlersSetup) {
                    this._setupCoreHandlers();
                    this._coreHandlersSetup = true;
                }
                this._continueConnectionSetup(resolve, reject);
            }).catch((setupErr) => {
                this._connectionPromise = null;
                reject(setupErr);
            });
        });
        
        return this._connectionPromise;
    }

    _setupCoreHandlers() {
        const coreEvents = [
            'connected', 'disconnected', 'reconnecting',
            'room_created', 'room_joined', 'room_left', 'room_update', 'room_error',
            'player_joined', 'player_left', 'player_ready', 'player_disconnect', 'player_disconnected',
            'all_ready', 'host_transfer', 'ai_players_added',
            'game_start', 'hero_select_start', 'hero_selected', 'hero_select_complete',
            'turn_start', 'turn_end', 'phase_change',
            'card_played', 'card_used', 'card_draw', 'card_shown', 'card_stolen', 'card_removed',
            'cards_discarded', 'skill_activated', 'damage', 'player_damaged', 'player_death',
            'player_dying', 'heal', 'lose_hp', 'sha_dodged',
            'discard_required', 'equip_effect', 'equip_change',
            'chain_bind', 'chain_unbind', 'wugu_cards', 'wugu_reveal', 'wugu_selecting', 'wugu_selected', 'wugu_complete', 'judge_retouch',
            'player_flip', 'jiu_used', 'timing', 'judge_start', 'judge_result',
            'player_response', 'response_required', 'option_selected', 'target_selected',
            'game_end', 'game_error', 'game_log', 'action_result',
            'latency_update', 'heartbeat_ack',
            'response_countdown', 'response_timeout', 'chat',
            'fanjian_suit_selected', 'fanjian_card_reveal',
            'debug_card_added', 'debug_identity_set', 'debug_hero_set',
            'debug_dual_hero_set', 'debug_primary_hero_set', 'debug_secondary_hero_set',
            'reauth_result'
        ];

        for (const event of coreEvents) {
            this.networkClient.on(event, (data) => {
                this._dispatchEvent(event, data);
            });
        }
    }

    async _ensureAuthAndCreateClient(serverUrl) {
        let ensuredToken = null;
        let ensuredUser = null;
        try {
            const ensured = await NetworkClient.ensureAuth(serverUrl);
            ensuredToken = ensured && ensured.token;
            ensuredUser = ensured && ensured.user;
        } catch (authErr) {
            console.warn('[OnlineGameProxy] ensureAuth failed, falling back to localStorage:', authErr?.message || authErr);
        }

        this.networkClient = new NetworkClient(serverUrl);
        if (ensuredToken) this.networkClient.token = ensuredToken;
        if (ensuredUser) this.networkClient.user = ensuredUser;
        if (!this.networkClient.token) {
            try {
                const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('sgs_auth') : null;
                if (raw) {
                    const obj = JSON.parse(raw);
                    if (obj?.token) {
                        this.networkClient.token = obj.token;
                        this.networkClient.user = obj.user || null;
                        console.log('[OnlineGameProxy] Restored token from localStorage fallback');
                    }
                }
            } catch (_) {}
        }
        if (!this.networkClient.token) {
            console.error('[OnlineGameProxy] No auth token available — game operations will fail with UNAUTHENTICATED. Refresh the page to retry auto-guest.');
        }
        this.adapter = new GameNetworkAdapter(this.game);

        // 重要：把 networkClient 赋值给 adapter！
        this.adapter.networkClient = this.networkClient;

        // 关键：在 NetworkClient 上注册 adapter 的所有事件处理器
        // 这样 card_draw, card_used, damage, heal 等事件才能到达 Game.handleRemoteXxx()
        this.adapter.setupEventHandlers();
    }

    _continueConnectionSetup(resolve, reject) {
        console.log('[OnlineGameProxy] Starting connection to:', this.networkClient.serverUrl);
        console.log('[OnlineGameProxy] networkClient created:', !!this.networkClient);
        console.log('[OnlineGameProxy] adapter created:', !!this.adapter);

        this.networkClient.connect()
            .then(() => {
                this.connected = true;
                console.log('[OnlineGameProxy] Connection established, this.connected = true');
                // 立即刷新联机状态 UI（头部状态文字/连接卡片/创建加入按钮）
                // 此处 'connected' 事件 handler 尚未注册（_setupProxyHandlers 在下方才执行），
                // 不主动刷新的话头部状态会停留在"未连接"，直到下一次 room 事件才被间接刷新
                this._updateOnlineStatusUI();
                // 注意：TCP连接成功不等于进入联机游戏模式
                // isOnlineMode 应该在收到 game_start 事件后才设为 true
                // 参见 GameNetworkAdapter.handleGameStart
                this.game.networkAdapter = this.adapter;

                if (typeof NetworkGameMixin !== 'undefined') {
                    try {
                        const mixin = new NetworkGameMixin(this.game);
                        // 复制原型上的方法（class 方法定义在 prototype 上，Object.assign 不会复制）
                        // 方法内部使用 this.game 引用 Game 实例，需绑定到 mixin 实例
                        const proto = Object.getPrototypeOf(mixin);
                        const methodNames = Object.getOwnPropertyNames(proto).filter(
                            name => name !== 'constructor' && typeof proto[name] === 'function'
                        );
                        for (const name of methodNames) {
                            // mixin 方法的目的是覆盖 Game 的同名方法
                            this.game[name] = proto[name].bind(mixin);
                        }
                        console.log('[OnlineGameProxy] NetworkGameMixin methods applied:', methodNames);
                    } catch (e) {
                        console.warn('[OnlineGameProxy] NetworkGameMixin apply failed:', e);
                    }
                }

                this._setupProxyHandlers();
                this._connectionPromise = null;
                resolve();
            })
            .catch(error => {
                this.connected = false;
                console.error('[OnlineGameProxy] Connection failed, this.connected = false:', error);
                this._updateOnlineStatusUI();
                this._connectionPromise = null;
                reject(error);
            });
    }

    _setupProxyHandlers() {
        this.on('connected', (data) => {
            this.connected = true;
            this._updateOnlineStatusUI();
            if (this.game.onServerConnected) this.game.onServerConnected(data);
        });

        this.on('disconnected', (data) => {
            this.connected = false;
            this.inRoom = false;
            this.game.isOnlineMode = false;
            this._clearAllTimers();
            if (this.game.onlineUI) this.game.onlineUI.stopResponseTimer();
            this._updateOnlineStatusUI();
            if (this.game.onServerDisconnected) this.game.onServerDisconnected(data);
        });

        this.on('latency_update', (data) => {
            if (data && typeof data.latency === 'number') {
                this.latency = data.latency;
                this._updateLatencyUI();
            }
        });

        this.on('room_created', (data) => {
            if (data && data.success) {
                this.roomId = data.room.id;
                this.playerId = data.playerId;
                this.localPlayerId = data.playerId;
                this.isHost = true;
                this.inRoom = true;
                this.game.localPlayerId = data.playerId;
                this.game.roomId = data.room.id;
            }
            this._updateOnlineStatusUI();
            this._updateOnlineRoomPanel();
        });

        this.on('room_joined', (data) => {
            if (data && data.success) {
                this.roomId = data.room.id;
                this.playerId = data.playerId;
                this.localPlayerId = data.playerId;
                this.isHost = data.room.hostId === data.playerId;
                this.inRoom = true;
                this.game.localPlayerId = data.playerId;
                this.game.roomId = data.room.id;
            }
            this._updateOnlineStatusUI();
            this._updateOnlineRoomPanel();
        });

        this.on('room_left', () => {
            this.inRoom = false;
            this.roomId = null;
            this.isHost = false;
            this.game.roomId = null;
            this._updateOnlineStatusUI();
        });

        this.on('host_transfer', (data) => {
            if (data && data.newHostId === this.playerId) {
                this.isHost = true;
            }
            this._updateOnlineRoomPanel();
        });

        this.on('response_required', (data) => {
            if (data) this._handleResponseRequired(data);
        });

        this.on('response_countdown', (data) => {
            if (!data || data.playerId !== this.localPlayerId) return;

            const { interactionId, interactionKind, responseType } = data;
            if (interactionId && !this.adapter?.isInteractionActive?.(interactionId, interactionKind)) {
                return;
            }

            const defaultTimeout = window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30;
            const timeout = Number(data.timeout);
            const seconds = Number.isFinite(timeout) && timeout > 0 ? timeout : defaultTimeout;

            // 出牌阶段倒计时：驱动 UI 展示（圆形倒计时 + 面板计时器），超时由服务端结算，本地不自动 pass
            if (data.requestType === 'play_phase') {
                if (this.game.onlineUI) this.game.onlineUI.startResponseTimer(seconds);
                if (typeof this.game.startPlayPhaseCountdown === 'function') {
                    this.game.startPlayPhaseCountdown(seconds);
                }
                return;
            }

            if (this.game.onlineUI) this.game.onlineUI.startResponseTimer(seconds);

            // 普通响应保留客户端自动 pass 兜底；弃牌和亮将由服务端权威超时处理。
            if (!interactionKind || interactionKind === 'response') {
                this._startResponseTimer(data.playerId, responseType, seconds, interactionId || null);
            }
        });

        this.on('response_timeout', (data) => {
            if (!data || data.playerId !== this.localPlayerId) return;
            this._clearResponseTimer(data.playerId, data.interactionId || null);

            // 新协议由 Adapter 先按 ID 取消并关闭对应 UI，陈旧 timeout 不得关闭新交互。
            if (data.interactionId) return;
            if (this.game.onlineUI) this.game.onlineUI.stopResponseTimer();
            if (this.game.closeCardSelectDialog) this.game.closeCardSelectDialog();
            this.game._currentCardSelectDialog = null;
        });

        this.on('chat', (data) => {
            if (data && data.message) {
                this.addChatMessage(data);
                if (this.game.onlineUI) {
                    this.game.onlineUI.addChatMessage(data);
                }
            }
        });

        this.on('game_end', () => {
            this._clearAllTimers();
            if (this.game.onlineUI) this.game.onlineUI.stopResponseTimer();
        });
    }

    _dispatchEvent(event, data) {
        const handlers = this._eventHandlers.get(event) || [];
        for (const handler of handlers) {
            try {
                handler(data);
            } catch (error) {
                console.error(`[OnlineGameProxy] Handler error for ${event}:`, error);
            }
        }
    }

    on(event, handler) {
        if (!this._eventHandlers.has(event)) {
            this._eventHandlers.set(event, []);
        }
        this._eventHandlers.get(event).push(handler);
        return () => this.off(event, handler);
    }

    off(event, handler) {
        if (!this._eventHandlers.has(event)) return;
        const handlers = this._eventHandlers.get(event);
        const index = handlers.indexOf(handler);
        if (index > -1) handlers.splice(index, 1);
    }

    _handleResponseRequired(data) {
        const { playerId, responseType } = data;
        const isForLocalPlayer = playerId === this.localPlayerId ||
                                  playerId === (this.game.humanPlayer ? this.game.humanPlayer.id : null) ||
                                  data.yourPlayerId === this.localPlayerId;

        if (!isForLocalPlayer) return;

        // 协议层校验（2026-06 重构）：responseType 必须在 RESPONSE_TYPES 白名单内（debug 模式 warn）
        if (window.RESPONSE_TYPES && typeof window.RESPONSE_TYPES === 'object' && responseType) {
            const knownTypes = Object.values(window.RESPONSE_TYPES);
            if (!knownTypes.includes(responseType)) {
                const isDebug = (typeof location !== 'undefined') && (location.hostname === 'localhost' || location.hostname === '127.0.0.1' || location.search.includes('debug=1'));
                if (isDebug) {
                    console.warn(`[OnlineGameProxy] _handleResponseRequired: 未识别的 responseType='${responseType}'（可能为业务侧扩展，未在 RESPONSE_TYPES 白名单中）`);
                }
            }
        }
    }

    _startResponseTimer(playerId, responseType, timeoutSeconds, interactionId = null) {
        if (!responseType) return false;
        const key = playerId + '_' + (interactionId || responseType);
        if (interactionId && this.responseTimers.has(key)) return false;

        this._clearResponseTimer(playerId);
        // V10（2026-12-08）：本地自动 pass 提前 1.5s 触发。服务端与客户端的超时
        // 时长相同，若本地在整点到点才发 pass，网络延迟会让服务端先超时结算，
        // 客户端响应被"拒绝无效或陈旧响应"丢弃（实测 run1/run2 均复现）。
        // 提前量必须覆盖往返延迟 + 服务端处理耗时。
        const timeoutMs = Math.max(3000, timeoutSeconds * 1000 - 1500);
        const entry = {
            playerId,
            responseType,
            interactionId,
            timer: null
        };
        entry.timer = setTimeout(() => {
            if (this.responseTimers.get(key) !== entry) return;
            this.responseTimers.delete(key);
            console.warn(`[OnlineGameProxy] Response timeout for ${responseType}`);
            this._autoRespond(playerId, responseType, interactionId);
        }, timeoutMs);

        this.responseTimers.set(key, entry);
        return true;
    }

    _clearResponseTimer(playerId, interactionId = null) {
        let cleared = false;
        for (const [key, entry] of this.responseTimers.entries()) {
            const timer = entry && typeof entry === 'object' && 'timer' in entry ? entry.timer : entry;
            const entryPlayerId = entry && typeof entry === 'object' ? entry.playerId : null;
            const entryInteractionId = entry && typeof entry === 'object' ? entry.interactionId : null;
            const playerMatches = entryPlayerId ? entryPlayerId === playerId : key.startsWith(playerId + '_');
            const interactionMatches = !interactionId || entryInteractionId === interactionId;
            if (playerMatches && interactionMatches) {
                clearTimeout(timer);
                this.responseTimers.delete(key);
                cleared = true;
            }
        }
        return cleared;
    }

    _clearAllTimers() {
        for (const entry of this.responseTimers.values()) {
            clearTimeout(entry && typeof entry === 'object' && 'timer' in entry ? entry.timer : entry);
        }
        this.responseTimers.clear();
    }

    _autoRespond(playerId, responseType, interactionId = null) {
        if (!this.adapter) return false;
        if (interactionId && !this.adapter.isInteractionActive?.(interactionId, 'response')) {
            return false;
        }
        console.log(`[OnlineGameProxy] Auto-responding 'pass' for ${responseType}`);
        return this.adapter.sendResponse('pass', null, { responseType });
    }

    _updateOnlineStatusUI() {
        try {
            const statusIndicator = document.getElementById('server-status-indicator');
            const statusText = document.getElementById('server-status-text');
            const serverUrlDisplay = document.getElementById('server-url-display');
            const statusDot = document.querySelector('.status-dot');
            const btnCreate = document.getElementById('btn-create-room');
            const btnJoin = document.getElementById('btn-join-room');

            if (statusIndicator) {
                if (this.connected) {
                    statusIndicator.classList.add('connected');
                } else {
                    statusIndicator.classList.remove('connected');
                }
            }
            if (statusText) {
                statusText.textContent = this.connected ? '已连接' : '未连接';
            }
            // 头部联机状态文字（online-status-text）与连接卡片状态（server-status-text）保持一致
            const headerStatusText = document.getElementById('online-status-text');
            if (headerStatusText) {
                headerStatusText.textContent = this.connected ? '已连接' : '未连接';
            }
            if (serverUrlDisplay && this.serverUrl) {
                serverUrlDisplay.textContent = this.serverUrl.replace('http://', '').replace('https://', '');
            }
            if (statusDot) {
                if (this.connected) {
                    statusDot.classList.add('connected');
                    statusDot.classList.remove('disconnected');
                } else {
                    statusDot.classList.remove('connected');
                    statusDot.classList.add('disconnected');
                }
            }
            if (btnCreate) btnCreate.disabled = !this.connected;
            if (btnJoin) btnJoin.disabled = !this.connected;
        } catch (e) {
            console.warn('[OnlineGameProxy] UI update failed:', e);
        }
    }

    _updateLatencyUI() {
        try {
            let latencyEl = document.getElementById('online-latency');
            if (!latencyEl) {
                const statusArea = document.getElementById('online-status-text');
                if (statusArea && statusArea.parentElement) {
                    latencyEl = document.createElement('span');
                    latencyEl.id = 'online-latency';
                    latencyEl.style.cssText = 'margin-left: 8px; font-size: 11px; color: #aaa;';
                    statusArea.parentElement.appendChild(latencyEl);
                }
            }
            if (latencyEl) {
                const color = this.latency < 100 ? '#2ecc71' : this.latency < 300 ? '#f39c12' : '#e74c3c';
                const text = document.createTextNode('');
                latencyEl.textContent = '';
                const span = document.createElement('span');
                span.style.color = color;
                span.textContent = `\u23F1 ${this.latency}ms`;
                latencyEl.appendChild(span);
            }
        } catch (e) {
            console.warn('[OnlineGameProxy] Latency UI update failed:', e);
        }
    }

    _updateOnlineRoomPanel() {
        try {
            if (this.isHost) {
                const badge = document.getElementById('room-host-badge');
                if (badge) badge.style.display = 'inline-block';
                const startBtn = document.getElementById('btn-start-game');
                if (startBtn) startBtn.style.display = 'inline-block';
            }
        } catch (e) {
            console.warn('[OnlineGameProxy] Room panel update failed:', e);
        }
    }

    async createRoom(options = {}) {
        console.log('[OnlineGameProxy] createRoom called with options:', options);
        console.log('[OnlineGameProxy] adapter exists:', !!this.adapter);
        
        if (!this.adapter) {
            const error = new Error('未连接到服务器');
            console.error('[OnlineGameProxy] Adapter not found:', error.message);
            throw error;
        }
        
        try {
            const result = await this.adapter.createRoom(options);
            console.log('[OnlineGameProxy] createRoom result:', result);
            return result;
        } catch (error) {
            console.error('[OnlineGameProxy] createRoom error:', error);
            throw error;
        }
    }

    async joinRoom(roomId, password = null) {
        console.log('[OnlineGameProxy] joinRoom called with roomId:', roomId);
        console.log('[OnlineGameProxy] adapter exists:', !!this.adapter);
        
        if (!this.adapter) {
            const error = new Error('未连接到服务器');
            console.error('[OnlineGameProxy] Adapter not found:', error.message);
            throw error;
        }
        
        try {
            const result = await this.adapter.joinRoom(roomId, password);
            console.log('[OnlineGameProxy] joinRoom result:', result);
            return result;
        } catch (error) {
            console.error('[OnlineGameProxy] joinRoom error:', error);
            throw error;
        }
    }

    async leaveRoom() {
        if (!this.adapter) return { success: true };
        return await this.adapter.leaveRoom();
    }

    async setReady(ready = true) {
        if (!this.adapter) throw new Error('未连接到服务器');
        return await this.adapter.setReady(ready);
    }

    async startGame(heroSelectMode = 'random') {
        if (!this.adapter) throw new Error('未连接到服务器');
        return await this.adapter.startGame(heroSelectMode);
    }

    selectHero(heroKey) {
        if (!this.adapter) throw new Error('未连接到服务器');
        return this.adapter.selectHero(heroKey);
    }

    useCard(cardId, targetIds = [], additionalData = {}) {
        if (!this.adapter) return;
        return this.adapter.useCard(cardId, targetIds, additionalData);
    }

    useSkill(skillId, targetIds = [], cardIds = []) {
        if (!this.adapter) return;
        return this.adapter.useSkill(skillId, targetIds, cardIds);
    }

    sendResponse(response, cardId = null, extraData = null) {
        if (!this.adapter) return;
        if (this.adapter._protocolMode) {
            return this.adapter.sendResponse(response, cardId, extraData);
        }

        this._clearResponseTimer(this.localPlayerId);
        if (this.game.onlineUI) this.game.onlineUI.stopResponseTimer();
        return this.adapter.sendResponse(response, cardId, extraData);
    }

    discardCards(cardIds) {
        if (!this.adapter) return;
        return this.adapter.discardCards(cardIds);
    }

    endTurn() {
        if (!this.adapter) return;
        return this.adapter.endTurn();
    }

    selectOption(optionId) {
        if (!this.adapter) return;
        return this.adapter.selectOption(optionId);
    }

    selectTarget(targetIds) {
        if (!this.adapter) return;
        return this.adapter.selectTarget(targetIds);
    }

    sendChat(message) {
        if (!this.networkClient || !this.connected) return;
        this.networkClient.send('chat', { message, playerId: this.playerId });
    }

    addChatMessage(data) {
        this.chatMessages.push({
            playerId: data.playerId,
            playerName: data.playerName || '未知',
            message: data.message,
            timestamp: data.timestamp || Date.now()
        });
        if (this.chatMessages.length > this.maxChatMessages) {
            this.chatMessages.shift();
        }
    }

    isConnected() {
        return this.connected;
    }

    isInRoom() {
        return this.inRoom;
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

    getLatency() {
        return this.latency;
    }

    async disconnect() {
        this._clearAllTimers();
        if (this.adapter) {
            try { await this.adapter.disconnect(); } catch (e) { /* ignore */ }
        }
        this.connected = false;
        this.inRoom = false;
        this.roomId = null;
        this.playerId = null;
        this.isHost = false;
    }

    getRoomPlayers() {
        if (this.adapter && this.adapter.currentRoom) {
            return this.adapter.currentRoom.players || [];
        }
        return [];
    }

    getCurrentRoom() {
        return this.adapter?.currentRoom || null;
    }

    static enrichCard(card) {
        if (typeof GameNetworkAdapter !== 'undefined' && GameNetworkAdapter.enrichCard) {
            return GameNetworkAdapter.enrichCard(card);
        }
        return card;
    }
}

window.OnlineGameProxy = OnlineGameProxy;
