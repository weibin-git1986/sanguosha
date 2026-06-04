class NetworkClient {
    constructor(serverUrl) {
        this.serverUrl = serverUrl;
        this.socket = null;
        this.connected = false;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.reconnectDelay = 3000;
        this.heartbeatInterval = null;
        this.lastHeartbeat = 0;
        this.latency = 0;
        this.eventHandlers = new Map();
        this.pendingCallbacks = new Map();
        this.messageQueue = [];
        this.autoReconnect = true;
        this.usingWebSocket = false;
        this.connectionResolve = null;
        this.connectionReject = null;
    }

    connect() {
        return new Promise((resolve, reject) => {
            this.connectionResolve = resolve;
            this.connectionReject = reject;
            try {
                if (typeof io !== 'undefined') {
                    this.useSocketIO();
                } else {
                    console.warn('[NetworkClient] socket.io not found, using native WebSocket');
                    this.useNativeWebSocket();
                }
            } catch (error) {
                reject(error);
            }
        });
    }

    useSocketIO() {
        this.socket = io(this.serverUrl, {
            transports: ['websocket', 'polling'],
            reconnection: false,
            timeout: 10000,
            forceNew: true
        });

        this.socket.on('connect', () => {
            console.log('[NetworkClient] Socket.IO connected');
            this.connected = true;
            this.reconnectAttempts = 0;
            this.startHeartbeat();
            this.flushMessageQueue();
            this.emit('connected', { serverUrl: this.serverUrl });
            if (this.connectionResolve) {
                this.connectionResolve();
                this.connectionResolve = null;
            }
        });

        this.socket.on('disconnect', (reason) => {
            console.log('[NetworkClient] Socket.IO disconnected:', reason);
            this.connected = false;
            this.stopHeartbeat();
            this.emit('disconnected', { reason });
        });

        this.socket.on('connect_error', (error) => {
            console.error('[NetworkClient] Connection error:', error);
            this.emit('error', { error });
            if (this.connectionReject) {
                this.connectionReject(error);
                this.connectionReject = null;
            }
        });

        this.socket.on('reconnect_attempt', (attemptNumber) => {
            console.log(`[NetworkClient] Reconnect attempt ${attemptNumber}`);
            this.emit('reconnecting', { attempt: attemptNumber });
        });

        this.socket.on('reconnect_failed', () => {
            console.error('[NetworkClient] Reconnect failed');
            this.emit('reconnect_failed', {});
        });

        this.setupMessageHandlers();
    }

    useNativeWebSocket() {
        const wsUrl = this.serverUrl.replace(/^http/, 'ws');
        console.log('[NetworkClient] Connecting to WebSocket:', wsUrl);
        this.socket = new WebSocket(wsUrl);
        this.usingWebSocket = true;

        this.socket.onopen = () => {
            console.log('[NetworkClient] WebSocket connected');
            this.connected = true;
            this.reconnectAttempts = 0;
            this.startHeartbeat();
            this.flushMessageQueue();
            this.emit('connected', { serverUrl: this.serverUrl });
            if (this.connectionResolve) {
                this.connectionResolve();
                this.connectionResolve = null;
            }
        };

        this.socket.onclose = (event) => {
            console.log('[NetworkClient] WebSocket disconnected:', event.reason || 'connection closed');
            this.connected = false;
            this.stopHeartbeat();
            this.emit('disconnected', { reason: event.reason || 'connection closed' });

            if (this.autoReconnect && this.reconnectAttempts < this.maxReconnectAttempts && this.socket.readyState !== WebSocket.OPEN) {
                this.scheduleReconnect();
            }
        };

        this.socket.onerror = (error) => {
            console.error('[NetworkClient] WebSocket error:', error);
            this.emit('error', { error });
            if (this.connectionReject) {
                this.connectionReject(error);
                this.connectionReject = null;
            }
        };

        this.socket.onmessage = (event) => {
            try {
                if (!event.data) return;
                const message = JSON.parse(event.data);
                if (!message) return;
                const type = message.type || message.event;
                const data = message.data || message.payload || message;
                this.handleMessage(type, data);
            } catch (e) {
                console.error('[NetworkClient] Failed to parse message:', e);
            }
        };
    }

    setupMessageHandlers() {
        if (this.usingWebSocket) {
            return;
        }

        this.socket.on('room_created', (data) => this.handleMessage('room_created', data));
        this.socket.on('room_joined', (data) => this.handleMessage('room_joined', data));
        this.socket.on('room_left', (data) => this.handleMessage('room_left', data));
        this.socket.on('room_update', (data) => this.handleMessage('room_update', data));
        this.socket.on('room_error', (data) => this.handleMessage('room_error', data));
        this.socket.on('player_joined', (data) => this.handleMessage('player_joined', data));
        this.socket.on('player_left', (data) => this.handleMessage('player_left', data));
        this.socket.on('player_ready', (data) => this.handleMessage('player_ready', data));
        this.socket.on('player_disconnect', (data) => this.handleMessage('player_disconnect', data));
        this.socket.on('all_ready', (data) => this.handleMessage('all_ready', data));
        this.socket.on('host_transfer', (data) => this.handleMessage('host_transfer', data));

        this.socket.on('game_start', (data) => this.handleMessage('game_start', data));
        this.socket.on('hero_select_start', (data) => this.handleMessage('hero_select_start', data));
        this.socket.on('hero_selected', (data) => this.handleMessage('hero_selected', data));
        this.socket.on('hero_select_complete', (data) => this.handleMessage('hero_select_complete', data));
        this.socket.on('turn_start', (data) => this.handleMessage('turn_start', data));
        this.socket.on('turn_end', (data) => this.handleMessage('turn_end', data));
        this.socket.on('phase_change', (data) => this.handleMessage('phase_change', data));
        this.socket.on('card_play', (data) => this.handleMessage('card_play', data));
        this.socket.on('card_played', (data) => this.handleMessage('card_played', data));
        this.socket.on('card_use', (data) => this.handleMessage('card_use', data));
        this.socket.on('card_used', (data) => this.handleMessage('card_used', data));
        this.socket.on('card_draw', (data) => this.handleMessage('card_draw', data));
        this.socket.on('card_shown', (data) => this.handleMessage('card_shown', data));
        this.socket.on('card_stolen', (data) => this.handleMessage('card_stolen', data));
        this.socket.on('card_removed', (data) => this.handleMessage('card_removed', data));
        this.socket.on('cards_discarded', (data) => this.handleMessage('cards_discarded', data));
        this.socket.on('skill_activated', (data) => this.handleMessage('skill_activated', data));
        this.socket.on('damage', (data) => this.handleMessage('damage', data));
        this.socket.on('player_damaged', (data) => this.handleMessage('player_damaged', data));
        this.socket.on('player_death', (data) => this.handleMessage('player_death', data));
        this.socket.on('player_dying', (data) => this.handleMessage('player_dying', data));
        this.socket.on('heal', (data) => this.handleMessage('heal', data));
        this.socket.on('lose_hp', (data) => this.handleMessage('lose_hp', data));
        this.socket.on('sha_dodged', (data) => this.handleMessage('sha_dodged', data));
        this.socket.on('discard_required', (data) => this.handleMessage('discard_required', data));
        this.socket.on('equip_effect', (data) => this.handleMessage('equip_effect', data));
        this.socket.on('equip_change', (data) => this.handleMessage('equip_change', data));
        this.socket.on('chain_bind', (data) => this.handleMessage('chain_bind', data));
        this.socket.on('chain_unbind', (data) => this.handleMessage('chain_unbind', data));
        this.socket.on('wugu_cards', (data) => this.handleMessage('wugu_cards', data));
        this.socket.on('wugu_reveal', (data) => this.handleMessage('wugu_reveal', data));
        this.socket.on('wugu_selecting', (data) => this.handleMessage('wugu_selecting', data));
        this.socket.on('wugu_selected', (data) => this.handleMessage('wugu_selected', data));
        this.socket.on('wugu_complete', (data) => this.handleMessage('wugu_complete', data));
        this.socket.on('judge_retouch', (data) => this.handleMessage('judge_retouch', data));
        this.socket.on('player_flip', (data) => this.handleMessage('player_flip', data));
        this.socket.on('timing', (data) => this.handleMessage('timing', data));
        this.socket.on('judge_start', (data) => this.handleMessage('judge_start', data));
        this.socket.on('judge_result', (data) => this.handleMessage('judge_result', data));
        this.socket.on('player_response', (data) => this.handleMessage('player_response', data));
        this.socket.on('response_required', (data) => this.handleMessage('response_required', data));
        this.socket.on('game_end', (data) => this.handleMessage('game_end', data));
        this.socket.on('game_error', (data) => this.handleMessage('game_error', data));
        this.socket.on('game_log', (data) => this.handleMessage('game_log', data));
        this.socket.on('action_result', (data) => this.handleMessage('action_result', data));
        this.socket.on('option_selected', (data) => this.handleMessage('option_selected', data));
        this.socket.on('target_selected', (data) => this.handleMessage('target_selected', data));
        this.socket.on('tianyi_win', (data) => this.handleMessage('tianyi_win', data));
        this.socket.on('tianyi_lose', (data) => this.handleMessage('tianyi_lose', data));
        this.socket.on('pindian_start', (data) => this.handleMessage('pindian_start', data));
        this.socket.on('pindian_cards_selected', (data) => this.handleMessage('pindian_cards_selected', data));
        this.socket.on('pindian_result', (data) => this.handleMessage('pindian_result', data));
        this.socket.on('card_transfer', (data) => this.handleMessage('card_transfer', data));
        this.socket.on('chain_change', (data) => this.handleMessage('chain_change', data));
        this.socket.on('guanxing_cards', (data) => this.handleMessage('guanxing_cards', data));
        this.socket.on('response_countdown', (data) => this.handleMessage('response_countdown', data));
        this.socket.on('response_timeout', (data) => this.handleMessage('response_timeout', data));
        this.socket.on('player_disconnected', (data) => this.handleMessage('player_disconnected', data));
        this.socket.on('fanjian_suit_selected', (data) => this.handleMessage('fanjian_suit_selected', data));
        this.socket.on('fanjian_card_reveal', (data) => this.handleMessage('fanjian_card_reveal', data));

        this.socket.on('heartbeat_ack', (data) => {
            this.latency = Date.now() - this.lastHeartbeat;
            this.emit('latency_update', { latency: this.latency });
        });
    }

    handleMessage(type, data) {
        this._debugLog(`[NetworkClient] Received: ${type}`, data);
        const handlers = this.eventHandlers.get(type) || [];
        for (const handler of handlers) {
            try {
                handler(data);
            } catch (error) {
                console.error(`[NetworkClient] Handler error for ${type}:`, error);
                console.error(`[NetworkClient] Handler error stack:`, error.stack);
                console.error(`[NetworkClient] Data that caused error:`, JSON.stringify(data, null, 2).substring(0, 500));
            }
        }
    }

    startHeartbeat() {
        this.heartbeatInterval = setInterval(() => {
            if (this.connected) {
                this.lastHeartbeat = Date.now();
                if (this.usingWebSocket) {
                    this.send('heartbeat', { timestamp: this.lastHeartbeat });
                } else {
                    this.socket.emit('heartbeat', { timestamp: this.lastHeartbeat });
                }
            }
        }, 25000);
    }

    stopHeartbeat() {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = null;
        }
    }

    scheduleReconnect() {
        this.reconnectAttempts++;
        console.log(`[NetworkClient] Scheduling reconnect in ${this.reconnectDelay}ms (attempt ${this.reconnectAttempts})`);

        setTimeout(() => {
            if (!this.connected && this.autoReconnect) {
                console.log('[NetworkClient] Attempting reconnect...');
                if (typeof io !== 'undefined') {
                    this.socket.connect();
                } else {
                    this.useNativeWebSocket();
                }
            }
        }, this.reconnectDelay);
    }

    send(type, data = {}) {
        const message = {
            type,
            payload: data,
            timestamp: Date.now()
        };

        if (this.connected && this.socket) {
            if (this.usingWebSocket) {
                this.socket.send(JSON.stringify(message));
            } else {
                this.socket.emit(type, data);
            }
            return true;
        } else {
            this.messageQueue.push(message);
            return false;
        }
    }

    flushMessageQueue() {
        while (this.messageQueue.length > 0) {
            const message = this.messageQueue.shift();
            this.send(message.type, message.payload);
        }
    }

    createRoom(options = {}) {
        return this.sendWithCallback('create_room', options, 'room_created');
    }

    joinRoom(roomId, password = null, playerInfo = {}) {
        return this.sendWithCallback('join_room', { roomId, password, playerInfo }, 'room_joined');
    }

    leaveRoom() {
        return this.send('leave_room');
    }

    setPlayerReady(ready = true) {
        return this.send('player_ready', { ready });
    }

    startGame(heroSelectMode = 'random') {
        return this.send('start_game', { heroSelectMode });
    }

    selectHero(heroKey) {
        return this.send('hero_select', { heroKey });
    }

    useCard(cardId, targetIds = [], additionalData = {}) {
        return this.send('use_card', { cardId, targetIds, additionalData });
    }

    useSkill(skillId, targetIds = [], cardIds = [], additionalData = {}) {
        return this.send('use_skill', { skillId, targetIds, cardIds, additionalData });
    }

    sendResponse(response, cardId = null, extraData = null) {
        // 优先使用调用方显式传入的 responseType；否则使用当前跟踪的 responseType（由
        // 最近的 response_required 事件/弹窗设置）；都没有时回退为 response 动作本身。
        let type = response;
        if (extraData && extraData.responseType) {
            type = extraData.responseType;
        } else if (this._currentResponseType) {
            type = this._currentResponseType;
        }
        const data = { response, cardId, responseType: type };
        if (extraData) {
            Object.assign(data, extraData);
            // 确保 extraData 中的 responseType 不会覆盖解析后的 type
            data.responseType = type;
        }
        this._debugLog('[NetworkClient] sendResponse:', data);
        return this.send('respond', data);
    }

    setCurrentResponseType(type) {
        this._currentResponseType = type || null;
    }

    clearCurrentResponseType() {
        this._currentResponseType = null;
    }

    discardCards(cardIds) {
        return this.send('discard', { cardIds });
    }

    endTurn() {
        return this.send('end_turn');
    }

    selectOption(optionId) {
        return this.send('select_option', { optionId });
    }

    selectTarget(targetIds) {
        return this.send('select_target', { targetIds });
    }

    sendWithCallback(type, data, responseType, timeout = 10000) {
        return new Promise((resolve, reject) => {
            const timeoutId = setTimeout(() => {
                this.off(responseType, handler);
                reject(new Error(`Timeout waiting for ${responseType}`));
            }, timeout);

            const handler = (data) => {
                clearTimeout(timeoutId);
                this.off(responseType, handler);
                resolve(data);
            };

            this.on(responseType, handler);
            this.send(type, data);
        });
    }

    on(event, handler) {
        if (!this.eventHandlers.has(event)) {
            this.eventHandlers.set(event, []);
        }
        this.eventHandlers.get(event).push(handler);
        return () => this.off(event, handler);
    }

    off(event, handler) {
        if (!this.eventHandlers.has(event)) return;
        const handlers = this.eventHandlers.get(event);
        const index = handlers.indexOf(handler);
        if (index > -1) {
            handlers.splice(index, 1);
        }
    }

    once(event, handler) {
        const wrapper = (data) => {
            this.off(event, wrapper);
            handler(data);
        };
        return this.on(event, wrapper);
    }

    isConnected() {
        return this.connected;
    }

    getLatency() {
        return this.latency;
    }

    emit(event, data) {
        const handlers = this.eventHandlers.get(event) || [];
        for (const handler of handlers) {
            try {
                handler(data);
            } catch (error) {
                console.error(`[NetworkClient] Emit error for ${event}:`, error);
            }
        }
    }

    disconnect(reason = 'user_disconnect') {
        this.autoReconnect = false;
        this.stopHeartbeat();

        if (this.socket) {
            if (this.usingWebSocket) {
                this.socket.close();
            } else {
                this.socket.disconnect();
            }
            this.socket = null;
        }

        this.connected = false;
        this.emit('disconnected', { reason });
    }

    destroy() {
        this.disconnect('destroy');
        this.eventHandlers.clear();
        this.pendingCallbacks.clear();
        this.messageQueue = [];
    }
}

window.NetworkClient = NetworkClient;