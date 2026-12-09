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
        this._lastFailedAction = null; // 缓存因 UNAUTHENTICATED 而失败的操作，用于 reauth 后重试
        this.connectionReject = null;
        this.token = null;
        this.user = null;
        // 自动从 localStorage 恢复 token (auto-guest)
        try {
            const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('sgs_auth') : null;
            if (raw) {
                const obj = JSON.parse(raw);
                if (obj && obj.token) {
                    this.token = obj.token;
                    this.user = obj.user || null;
                }
            }
        } catch (_) { /* 忽略解析错误 */ }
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
        const ioOpts = {
            transports: ['websocket', 'polling'],
            // 启用内置重连：配合服务端 connectionStateRecovery，短暂掉线后可保留 socket.id 与房间，
            // 重连后由服务端取消 AI 托管并同步状态
            reconnection: true,
            reconnectionAttempts: this.maxReconnectAttempts,
            reconnectionDelay: this.reconnectDelay,
            timeout: 10000,
            forceNew: true
        };
        // 把 token 透传给服务端 io.use 中间件 (handshake.auth.token)
        if (this.token) ioOpts.auth = { token: this.token };
        this.socket = io(this.serverUrl, ioOpts);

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
        this.socket.on('jiu_used', (data) => this.handleMessage('jiu_used', data));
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
        this.socket.on('player_saved', (data) => this.handleMessage('player_saved', data));
        this.socket.on('player_reconnected', (data) => this.handleMessage('player_reconnected', data));
        this.socket.on('fanjian_suit_selected', (data) => this.handleMessage('fanjian_suit_selected', data));
        this.socket.on('fanjian_card_reveal', (data) => this.handleMessage('fanjian_card_reveal', data));
        this.socket.on('reauth_result', (data) => this.handleMessage('reauth_result', data));
        this.socket.on('reveal_hero_prompt', (data) => this.handleMessage('reveal_hero_prompt', data));
        this.socket.on('hero_revealed', (data) => this.handleMessage('hero_revealed', data));
        this.socket.on('teams_assigned', (data) => this.handleMessage('teams_assigned', data));

        this.socket.on('heartbeat_ack', (data) => {
            this.latency = Date.now() - this.lastHeartbeat;
            this.emit('latency_update', { latency: this.latency });
        });
    }

    handleMessage(type, data) {
        // V10（2026-12-08）：带服务端时间戳的事件统一回报，供 adapter 测量回放滞后
        if (data && typeof data === 'object' && data._ts && typeof this.onServerTimestamp === 'function') {
            try { this.onServerTimestamp(data._ts); } catch (e) { /* 滞后统计失败不影响消息分发 */ }
        }
        console.log(`[NetworkClient] Received: ${type}`, data);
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

    // 需要认证的游戏操作类型列表（与服务端 requireAuth 门控对齐）
    static get AUTH_REQUIRED_EVENTS() {
        return ['use_card', 'use_skill', 'respond', 'discard', 'end_turn', 'interaction_ready',
                'select_option', 'select_target', 'reveal_hero',
                'debug_add_card', 'debug_set_identity', 'debug_set_hero',
                'debug_set_dual_hero', 'debug_set_primary_hero', 'debug_set_secondary_hero'];
    }

    send(type, data = {}) {
        const message = {
            type,
            payload: data,
            timestamp: Date.now()
        };

        // 缓存需要认证的操作，以便 UNAUTHENTICATED 后自动重试
        if (NetworkClient.AUTH_REQUIRED_EVENTS.includes(type)) {
            this._lastFailedAction = { type, data };
        }

        if (this.connected && this.socket) {
            if (this.usingWebSocket) {
                this.socket.send(JSON.stringify(message));
            } else {
                this.socket.emit(type, data);
            }
            // 发送成功则清除缓存（如果该类型匹配的话）
            if (this._lastFailedAction && this._lastFailedAction.type === type) {
                // 注意：不在这里清除，因为 send 成功只是发出去了，
                // 服务端仍可能返回 UNAUTHENTICATED。
                // _lastFailedAction 会在 reauth 重试后或新操作覆盖时清除。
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

    sendInteractionReady(interactionId, interactionKind) {
        return this.send('interaction_ready', { interactionId, interactionKind });
    }

    sendResponse(response, cardId = null, extraData = null, interactionId = null) {
        // 协议层标准化（2026-06 重构）：见 shared/network_protocol.js
        //   - 必传字段：response, cardId, responseType
        //   - 8 字段标准化返回（server 端 requestResponse 已对齐）：response, cardId, cardIds, virtual, viaSkill, useAs, convertedBy, raw
        //   - 虚拟牌响应（酒诗→酒等）必须带 virtual + viaSkill；实牌转化可带 convertedBy + useAs
        // 优先使用调用方显式传入的 responseType；否则使用当前跟踪的 responseType（由
        // 最近的 response_required 事件/弹窗设置）；都没有时回退为 response 动作本身。
        let type = response;
        if (extraData && extraData.responseType) {
            type = extraData.responseType;
        } else if (this._currentResponseType) {
            type = this._currentResponseType;
        }
        const data = { response, cardId, responseType: type, interactionId };
        if (extraData) {
            // 仅复制 REQUEST_RESPONSE_FIELDS 标准化字段，避免业务侧散字段污染（同时保持向后兼容：
            // 未在白名单里的字段也会被透传，方便后续扩展，但新代码应使用标准字段）
            const knownFields = (typeof window !== 'undefined' && window.REQUEST_RESPONSE_FIELDS) || [];
            const whitelist = new Set([...knownFields, 'responseType', 'targetId', 'targetIds', 'suit', 'cardIndex', 'slot', 'cardIds']);
            for (const key of Object.keys(extraData)) {
                if (whitelist.has(key)) {
                    data[key] = extraData[key];
                } else {
                    // 未识别字段：仍透传（兼容老调用），但 development 环境下给出 warn
                    data[key] = extraData[key];
                    if (typeof console !== 'undefined' && this._debugLogEnabled) {
                        console.warn(`[NetworkClient] sendResponse: extraData.${key} 不在 REQUEST_RESPONSE_FIELDS 白名单中（${(knownFields || []).join(',')}）`);
                    }
                }
            }
            // 确保 extraData 中的 responseType 不会覆盖解析后的 type
            data.responseType = type;
        }
        // 虚拟牌响应：response 不等于 responseType 且不是 'use'/'pass' 时，自动补上 virtual 字段
        // （与 server 端 requestResponse 的 isVirtualUse 判定对齐，见 GameEngine.js#requestResponse）
        if (data.virtual) {
            // 调用方已显式提供 virtual，无需推断
        } else if (type && data.response && data.response !== type && data.response !== 'use' && data.response !== 'pass') {
            data.virtual = { key: data.response, name: data.response };
            data.viaSkill = data.response;
        }
        console.log('[NetworkClient] sendResponse:', data);
        return this.send('respond', data);
    }

    setCurrentResponseType(type) {
        this._currentResponseType = type || null;
    }

    clearCurrentResponseType() {
        this._currentResponseType = null;
    }

    discardCards(cardIds, interactionId = null) {
        return this.send('discard', { cardIds, interactionId });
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

    // ============================================================
    // 自动游客认证 (auto-guest auth)
    // 客户端没有登录 UI；这里在首次连接时自动注册一个 guest_<random> 用户，
    // 并把 token+user 存到 localStorage。后续刷新页面复用同一个 token。
    // ============================================================
    static _generateGuestCreds() {
        // 用 crypto.getRandomValues (带 Math.random fallback)，符合项目 Utils 规范
        let rndHex = '';
        if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
            const buf = new Uint8Array(8);
            crypto.getRandomValues(buf);
            rndHex = Array.from(buf).map(b => b.toString(16).padStart(2, '0')).join('');
        } else {
            rndHex = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
        }
        // username 3-20 字符；password 8+ 含字母+数字
        return {
            username: 'g_' + rndHex.slice(0, 12),
            password: 'gp_' + rndHex.slice(0, 8) + 'A1'
        };
    }

    static async _postJSON(url, body) {
        const resp = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        let data = null;
        try { data = await resp.json(); } catch (_) {}
        return { ok: resp.ok, status: resp.status, data };
    }

    static async ensureAuth(serverUrl) {
        // 1) 先尝试从 localStorage 读取已存的 token
        try {
            const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('sgs_auth') : null;
            if (raw) {
                const obj = JSON.parse(raw);
                if (obj && obj.token) {
                    return { token: obj.token, user: obj.user || null, reused: true };
                }
            }
        } catch (_) { /* ignore */ }

        // 2) 没存过 -> 自动注册一个 guest 用户
        const base = String(serverUrl || '').replace(/\/$/, '');
        const creds = NetworkClient._generateGuestCreds();
        let reg;
        try {
            reg = await NetworkClient._postJSON(base + '/api/auth/register', creds);
        } catch (e) {
            reg = { ok: false, status: 0, data: { error: e.message } };
        }
        if (reg.ok && reg.data && reg.data.success) {
            const stored = { token: reg.data.token, user: reg.data.user || null };
            try { if (typeof localStorage !== 'undefined') localStorage.setItem('sgs_auth', JSON.stringify(stored)); } catch (_) {}
            return Object.assign({}, stored, { reused: false });
        }

        // 3) 注册失败 -> 尝试登录
        try {
            const login = await NetworkClient._postJSON(base + '/api/auth/login', creds);
            if (login.ok && login.data && login.data.success) {
                const stored = { token: login.data.token, user: login.data.user || null };
                try { if (typeof localStorage !== 'undefined') localStorage.setItem('sgs_auth', JSON.stringify(stored)); } catch (_) {}
                return Object.assign({}, stored, { reused: false });
            }
        } catch (_) { /* ignore */ }

        throw new Error('auto-guest auth failed: ' + (reg.data && reg.data.error ? reg.data.error : ('http ' + reg.status)));
    }

    static clearAuth() {
        try { if (typeof localStorage !== 'undefined') localStorage.removeItem('sgs_auth'); } catch (_) {}
    }

    /**
     * 重新认证：清除旧 token，重新执行 auto-guest 注册/登录。
     * 用于 token 过期（UNAUTHENTICATED）后的自动恢复。
     * 成功后返回新 token，调用方应断开旧 socket 并用新 token 重连。
     */
    static async reauth(serverUrl) {
        console.log('[NetworkClient] reauth: clearing stale token and re-registering...');
        NetworkClient.clearAuth();
        // ensureAuth 内部会走 register → login 流程
        const result = await NetworkClient.ensureAuth(serverUrl);
        console.log('[NetworkClient] reauth: success, new token obtained');
        return result;
    }
}

window.NetworkClient = NetworkClient;