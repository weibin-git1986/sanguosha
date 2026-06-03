class OnlineUIManager {
    constructor(game) {
        this.game = game;
        this.chatVisible = false;
        this.chatMessages = [];
        this.maxMessages = 100;
        this.responseTimerInterval = null;
        this.responseTimeLeft = 0;
        this.responseMaxTime = 0;
        this._initialized = false;
    }

    init() {
        if (this._initialized) return;
        this._createOnlineOverlay();
        this._createChatPanel();
        this._createResponseTimer();
        this._initialized = true;
    }

    _createOnlineOverlay() {
        let overlay = document.getElementById('online-overlay');
        if (overlay) return;

        overlay = document.createElement('div');
        overlay.id = 'online-overlay';
        overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:9999;';
        document.body.appendChild(overlay);
    }

    showWaitingIndicator(playerName, reason) {
        let indicator = document.getElementById('online-waiting-indicator');

        if (!indicator) {
            indicator = document.createElement('div');
            indicator.id = 'online-waiting-indicator';
            indicator.style.cssText = `
                position: fixed;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                padding: 16px 32px;
                border-radius: 16px;
                z-index: 9997;
                font-size: 15px;
                font-weight: bold;
                pointer-events: none;
                white-space: nowrap;
                background: linear-gradient(145deg, rgba(44,24,16,0.92), rgba(26,15,8,0.92));
                border: 2px solid #d4af37;
                color: #ffd700;
                box-shadow: 0 4px 20px rgba(0,0,0,0.5);
                transition: opacity 0.3s ease;
            `;
            document.body.appendChild(indicator);
        }

        const reasonMap = {
            'shan': '等待打出【闪】',
            'sha': '等待打出【杀】',
            'tao': '等待使用【桃】',
            'wuxie': '等待【无懈可击】',
            'guicai': '等待【鬼才】判定',
            'huogong_show': '等待展示手牌',
            'huogong_match': '等待弃牌响应',
            'judge': '等待判定',
            'dying': '濒死求桃中',
            'aoe': '等待AOE响应',
            'default': '等待操作中'
        };
        const reasonText = reasonMap[reason] || reason || reasonMap['default'];

        indicator.innerHTML = `<span style="display:inline-flex;align-items:center;gap:8px;">
            <span style="animation:pulse 1.5s ease-in-out infinite;">⏳</span>
            <span>等待 <span style="color:#fff;text-shadow:0 0 8px rgba(255,215,0,0.5);">${playerName || '对方'}</span> ${reasonText}</span>
        </span>`;
        indicator.style.display = 'block';
        indicator.style.opacity = '1';
    }

    hideWaitingIndicator() {
        const indicator = document.getElementById('online-waiting-indicator');
        if (indicator) {
            indicator.style.opacity = '0';
            setTimeout(() => {
                if (indicator.parentNode) {
                    indicator.style.display = 'none';
                }
            }, 300);
        }
    }

    showTurnIndicator(playerName, isLocalPlayer) {
        let indicator = document.getElementById('online-turn-indicator');

        if (!indicator) {
            indicator = document.createElement('div');
            indicator.id = 'online-turn-indicator';
            indicator.style.cssText = `
                position: fixed;
                top: 10px;
                left: 50%;
                transform: translateX(-50%);
                padding: 8px 25px;
                border-radius: 20px;
                z-index: 9998;
                font-size: 15px;
                font-weight: bold;
                transition: all 0.3s ease;
                pointer-events: none;
                white-space: nowrap;
            `;
            document.body.appendChild(indicator);
        }

        // 从 game 对象获取当前阶段和等待状态信息
        const game = this.game;
        const phaseNames = {
            'judge': '判定阶段',
            'draw': '摸牌阶段',
            'play': '出牌阶段',
            'discard': '弃牌阶段',
            'end': '回合结束',
            'start': '回合开始',
            'hero_select': '选将阶段'
        };
        const phaseText = game && game.phase ? (phaseNames[game.phase] || game.phase) : '';
        const isWaiting = game && game.waitingForRemote;

        if (isLocalPlayer) {
            indicator.style.background = 'linear-gradient(145deg, rgba(39,174,96,0.6), rgba(34,153,84,0.6))';
            indicator.style.border = '2px solid #2ecc71';
            indicator.style.color = '#fff';
            const phaseHtml = phaseText ? `<span style="font-size:13px;opacity:0.85;margin-left:8px;">▸ ${phaseText}</span>` : '';
            indicator.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;">⚔️ 你的回合${phaseHtml}</span>`;
        } else {
            indicator.style.background = 'linear-gradient(145deg, rgba(44,24,16,0.6), rgba(26,15,8,0.6))';
            indicator.style.border = '2px solid #8b4513';
            indicator.style.color = '#ffd700';
            const phaseHtml = phaseText ? `<span style="font-size:13px;opacity:0.8;margin-left:8px;">▸ ${phaseText}</span>` : '';
            const waitHtml = isWaiting ? `<span style="font-size:12px;color:#aaa;margin-left:8px;">等待操作中…</span>` : '';
            indicator.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px;">⏳ ${playerName} 的回合${phaseHtml}${waitHtml}</span>`;
        }

        indicator.style.display = 'block';
        indicator.style.opacity = '1';
    }

    updateTurnIndicator() {
        // 动态更新顶部回合指示器的阶段和等待状态（不存在时会自动创建）
        const game = this.game;
        if (!game) return;

        const currentPlayer = game.players[game.currentPlayerIndex];
        if (!currentPlayer) return;

        const isLocalPlayer = game.isLocalPlayerTurn ? game.isLocalPlayerTurn() : false;
        this.showTurnIndicator(currentPlayer.name, isLocalPlayer);
    }

    _createChatPanel() {
        let chatPanel = document.getElementById('online-chat-panel');
        if (chatPanel) return;

        chatPanel = document.createElement('div');
        chatPanel.id = 'online-chat-panel';
        chatPanel.style.cssText = `
            position: fixed;
            bottom: 80px;
            left: 10px;
            width: 280px;
            max-height: 350px;
            background: linear-gradient(145deg, rgba(44,24,16,0.95), rgba(26,15,8,0.95));
            border: 2px solid #8b4513;
            border-radius: 10px;
            z-index: 9990;
            display: none;
            flex-direction: column;
            overflow: hidden;
            box-shadow: 0 4px 20px rgba(0,0,0,0.5);
        `;

        chatPanel.innerHTML = `
            <div style="padding:8px 12px;border-bottom:1px solid #8b4513;display:flex;justify-content:space-between;align-items:center;">
                <span style="color:#ffd700;font-size:13px;font-weight:bold;">💬 聊天</span>
                <button onclick="game.onlineUI.toggleChat()" style="background:none;border:none;color:#aaa;cursor:pointer;font-size:14px;">✕</button>
            </div>
            <div id="online-chat-messages" style="flex:1;overflow-y:auto;padding:8px;max-height:250px;font-size:12px;"></div>
            <div style="padding:8px;border-top:1px solid #8b4513;display:flex;gap:6px;">
                <input id="online-chat-input" type="text" placeholder="输入消息..." maxlength="100"
                    style="flex:1;padding:6px 10px;background:rgba(0,0,0,0.5);border:1px solid #8b4513;border-radius:5px;color:#fff;font-size:12px;"
                    onkeydown="if(event.key==='Enter')game.onlineUI.sendChatMessage();">
                <button onclick="game.onlineUI.sendChatMessage()"
                    style="padding:6px 12px;background:linear-gradient(145deg,#d4af37,#b8941f);border:none;border-radius:5px;color:#1a1a2e;font-size:12px;cursor:pointer;font-weight:bold;">发送</button>
            </div>
        `;
        document.body.appendChild(chatPanel);

        let chatToggle = document.getElementById('online-chat-toggle');
        if (!chatToggle) {
            chatToggle = document.createElement('button');
            chatToggle.id = 'online-chat-toggle';
            chatToggle.style.cssText = `
                position: fixed;
                bottom: 80px;
                left: 10px;
                width: 44px;
                height: 44px;
                border-radius: 50%;
                background: linear-gradient(145deg, #d4af37, #b8941f);
                border: 2px solid #ffd700;
                color: #1a1a2e;
                font-size: 18px;
                cursor: pointer;
                z-index: 9989;
                display: none;
                box-shadow: 0 2px 10px rgba(0,0,0,0.4);
                transition: transform 0.2s;
            `;
            chatToggle.innerHTML = '💬';
            chatToggle.onclick = () => this.toggleChat();
            chatToggle.onmouseenter = () => chatToggle.style.transform = 'scale(1.1)';
            chatToggle.onmouseleave = () => chatToggle.style.transform = 'scale(1)';
            document.body.appendChild(chatToggle);
        }
    }

    toggleChat() {
        this.chatVisible = !this.chatVisible;
        const chatPanel = document.getElementById('online-chat-panel');
        const chatToggle = document.getElementById('online-chat-toggle');
        if (chatPanel) {
            chatPanel.style.display = this.chatVisible ? 'flex' : 'none';
        }
        if (chatToggle) {
            chatToggle.style.display = this.chatVisible ? 'none' : 'block';
        }
    }

    sendChatMessage() {
        const input = document.getElementById('online-chat-input');
        if (!input) return;
        const message = input.value.trim();
        if (!message) return;

        if (this.game && this.game.onlineProxy) {
            this.game.onlineProxy.sendChat(message);
        } else if (window.onlineProxy) {
            window.onlineProxy.sendChat(message);
        }

        const localPlayerName = (this.game && this.game.humanPlayer) ? this.game.humanPlayer.name : '你';
        this.addChatMessage({
            playerId: (this.game && this.game.localPlayerId) || 'local',
            playerName: localPlayerName,
            message: message
        });

        input.value = '';
    }

    addChatMessage(data) {
        this.chatMessages.push({
            playerId: data.playerId,
            playerName: data.playerName || '未知',
            message: data.message,
            timestamp: data.timestamp || Date.now()
        });
        if (this.chatMessages.length > this.maxMessages) {
            this.chatMessages.shift();
        }
        this._renderChatMessages();
    }

    _renderChatMessages() {
        const container = document.getElementById('online-chat-messages');
        if (!container) return;

        const isLocalPlayer = (name) => name === '你' || name === (this.game.humanPlayer?.name);

        container.innerHTML = this.chatMessages.slice(-30).map(msg => {
            const local = isLocalPlayer(msg.playerName);
            const nameColor = local ? '#ffd700' : '#87ceeb';
            return `<div style="margin-bottom:4px;${local ? 'text-align:right;' : ''}">
                <span style="color:${nameColor};font-weight:bold;">${msg.playerName}:</span>
                <span style="color:#ddd;margin-left:4px;">${this._escapeHtml(msg.message)}</span>
            </div>`;
        }).join('');

        container.scrollTop = container.scrollHeight;
    }

    _escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    showChatInOnlineMode() {
        const chatToggle = document.getElementById('online-chat-toggle');
        if (chatToggle && this.game.isOnlineMode) {
            chatToggle.style.display = 'block';
        }
    }

    hideChat() {
        this.chatVisible = false;
        const chatPanel = document.getElementById('online-chat-panel');
        const chatToggle = document.getElementById('online-chat-toggle');
        if (chatPanel) chatPanel.style.display = 'none';
        if (chatToggle) chatToggle.style.display = 'none';
    }

    _createResponseTimer() {
        let timerEl = document.getElementById('online-response-timer');
        if (timerEl) return;

        timerEl = document.createElement('div');
        timerEl.id = 'online-response-timer';
        timerEl.style.cssText = `
            position: fixed;
            top: 50%;
            right: 20px;
            transform: translateY(-50%);
            width: 60px;
            height: 60px;
            border-radius: 50%;
            background: linear-gradient(145deg, rgba(44,24,16,0.95), rgba(26,15,8,0.95));
            border: 3px solid #d4af37;
            display: none;
            align-items: center;
            justify-content: center;
            z-index: 10001;
            box-shadow: 0 4px 15px rgba(0,0,0,0.5);
        `;
        timerEl.innerHTML = `
            <svg width="50" height="50" viewBox="0 0 50 50" style="position:absolute;transform:rotate(-90deg);">
                <circle cx="25" cy="25" r="22" fill="none" stroke="rgba(212,175,55,0.2)" stroke-width="3"/>
                <circle id="response-timer-circle" cx="25" cy="25" r="22" fill="none" stroke="#d4af37" stroke-width="3"
                    stroke-dasharray="138.23" stroke-dashoffset="0" stroke-linecap="round"/>
            </svg>
            <span id="response-timer-text" style="color:#ffd700;font-size:14px;font-weight:bold;position:relative;z-index:1;">15</span>
        `;
        document.body.appendChild(timerEl);
    }

    startResponseTimer(seconds) {
        this.responseMaxTime = seconds;
        this.responseTimeLeft = seconds;

        const timerEl = document.getElementById('online-response-timer');
        if (timerEl) timerEl.style.display = 'flex';

        this._updateTimerDisplay();

        if (this.responseTimerInterval) {
            clearInterval(this.responseTimerInterval);
        }

        this.responseTimerInterval = setInterval(() => {
            this.responseTimeLeft--;
            this._updateTimerDisplay();

            if (this.responseTimeLeft <= 0) {
                this.stopResponseTimer();
            }
        }, 1000);
    }

    _updateTimerDisplay() {
        const textEl = document.getElementById('response-timer-text');
        const circleEl = document.getElementById('response-timer-circle');

        if (textEl) {
            textEl.textContent = Math.max(0, this.responseTimeLeft);
            if (this.responseTimeLeft <= 5) {
                textEl.style.color = '#e74c3c';
            } else if (this.responseTimeLeft <= 10) {
                textEl.style.color = '#f39c12';
            } else {
                textEl.style.color = '#ffd700';
            }
        }

        if (circleEl && this.responseMaxTime > 0) {
            const circumference = 2 * Math.PI * 22;
            const progress = this.responseTimeLeft / this.responseMaxTime;
            circleEl.style.strokeDashoffset = circumference * (1 - progress);

            if (this.responseTimeLeft <= 5) {
                circleEl.style.stroke = '#e74c3c';
            } else if (this.responseTimeLeft <= 10) {
                circleEl.style.stroke = '#f39c12';
            } else {
                circleEl.style.stroke = '#d4af37';
            }
        }
    }

    stopResponseTimer() {
        if (this.responseTimerInterval) {
            clearInterval(this.responseTimerInterval);
            this.responseTimerInterval = null;
        }
        const timerEl = document.getElementById('online-response-timer');
        if (timerEl) timerEl.style.display = 'none';
    }

    showPhaseTransition(phase, playerName) {
        const phaseConfig = {
            'judge': { icon: '⚖️', name: '判定阶段', color: '#9b59b6' },
            'draw': { icon: '🃏', name: '摸牌阶段', color: '#3498db' },
            'play': { icon: '⚔️', name: '出牌阶段', color: '#e74c3c' },
            'discard': { icon: '🗑️', name: '弃牌阶段', color: '#f39c12' },
            'end': { icon: '🏁', name: '回合结束', color: '#2ecc71' },
            'hero_select': { icon: '🎭', name: '选将阶段', color: '#e67e22' }
        };

        const config = phaseConfig[phase];
        if (!config) return;

        let transition = document.createElement('div');
        transition.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%) scale(0.5);
            background: linear-gradient(145deg, rgba(44,24,16,0.95), rgba(26,15,8,0.95));
            border: 2px solid ${config.color};
            border-radius: 15px;
            padding: 20px 40px;
            z-index: 10002;
            text-align: center;
            opacity: 0;
            transition: all 0.3s ease;
            box-shadow: 0 0 30px ${config.color}33;
        `;
        transition.innerHTML = `
            <div style="font-size:32px;margin-bottom:8px;">${config.icon}</div>
            <div style="font-size:18px;color:${config.color};font-weight:bold;">${config.name}</div>
            <div style="font-size:13px;color:#aaa;margin-top:4px;">${playerName}</div>
        `;
        document.body.appendChild(transition);

        requestAnimationFrame(() => {
            transition.style.opacity = '1';
            transition.style.transform = 'translate(-50%, -50%) scale(1)';
        });

        setTimeout(() => {
            transition.style.opacity = '0';
            transition.style.transform = 'translate(-50%, -50%) scale(1.2)';
            setTimeout(() => transition.remove(), 300);
        }, 1200);
    }

    showDamagePopup(targetId, amount, type) {
        if (!this.game || !this.game.players) return;
        const player = this.game.players.find(p => p && p.id === targetId);
        if (!player) return;

        const playerEl = typeof this.game.getPlayerElement === 'function'
            ? this.game.getPlayerElement(player)
            : document.getElementById(`player-${player.id}`);
        if (!playerEl) return;

        const typeColors = {
            'normal': '#e74c3c',
            'fire': '#ff6600',
            'thunder': '#9b59b6',
            'poison': '#27ae60'
        };

        const typeNames = {
            'normal': '',
            'fire': '🔥',
            'thunder': '⚡',
            'poison': '☠️'
        };

        const color = typeColors[type] || typeColors.normal;
        const icon = typeNames[type] || '';

        const popup = document.createElement('div');
        popup.style.cssText = `
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            font-size: ${Math.min(24 + amount * 4, 40)}px;
            font-weight: bold;
            color: ${color};
            text-shadow: 0 0 10px ${color}, 2px 2px 4px rgba(0,0,0,0.8);
            z-index: 1000;
            pointer-events: none;
            animation: damageFloat 1.2s ease-out forwards;
        `;
        popup.textContent = `${icon}-${amount}`;
        
        const playerRect = playerEl.getBoundingClientRect();
        popup.style.position = 'fixed';
        popup.style.top = `${playerRect.top + playerRect.height / 2}px`;
        popup.style.left = `${playerRect.left + playerRect.width / 2}px`;
        popup.style.transform = 'translate(-50%, -50%)';
        document.body.appendChild(popup);

        setTimeout(() => popup.remove(), 1200);
    }

    showHealPopup(targetId, amount) {
        if (!this.game || !this.game.players) return;
        const player = this.game.players.find(p => p && p.id === targetId);
        if (!player) return;

        const playerEl = typeof this.game.getPlayerElement === 'function'
            ? this.game.getPlayerElement(player)
            : document.getElementById(`player-${player.id}`);
        if (!playerEl) return;

        const popup = document.createElement('div');
        popup.style.cssText = `
            position: absolute;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            font-size: 28px;
            font-weight: bold;
            color: #2ecc71;
            text-shadow: 0 0 10px #2ecc71, 2px 2px 4px rgba(0,0,0,0.8);
            z-index: 1000;
            pointer-events: none;
            animation: damageFloat 1.2s ease-out forwards;
        `;
        popup.textContent = `+${amount}`;

        const playerRect = playerEl.getBoundingClientRect();
        popup.style.position = 'fixed';
        popup.style.top = `${playerRect.top + playerRect.height / 2}px`;
        popup.style.left = `${playerRect.left + playerRect.width / 2}px`;
        popup.style.transform = 'translate(-50%, -50%)';
        document.body.appendChild(popup);

        setTimeout(() => popup.remove(), 1200);
    }

    updateOnlinePlayerList(players) {
        const listEl = document.getElementById('online-player-list');
        if (!listEl) return;

        listEl.innerHTML = players.map(p => {
            const isLocal = p.id === this.game.localPlayerId;
            const isHost = p.isHost;
            const statusText = p.ready ? '✅ 已准备' : '⏳ 未准备';
            const statusColor = p.ready ? '#2ecc71' : '#f39c12';

            return `<div style="display:flex;align-items:center;gap:10px;padding:8px 12px;background:rgba(0,0,0,0.3);border-radius:8px;margin-bottom:6px;border:1px solid ${isLocal ? '#d4af37' : '#8b4513'};">
                <div style="width:32px;height:32px;border-radius:50%;background:${isLocal ? '#27ae60' : '#555'};display:flex;align-items:center;justify-content:center;font-size:14px;color:#fff;">
                    ${isLocal ? '👤' : '🤖'}
                </div>
                <div style="flex:1;">
                    <div style="color:${isLocal ? '#ffd700' : '#ddd'};font-size:13px;font-weight:bold;">
                        ${p.name || p.id.substring(0,8)} ${isLocal ? '(你)' : ''} ${isHost ? '👑' : ''}
                    </div>
                    <div style="color:${statusColor};font-size:11px;">${statusText}</div>
                </div>
            </div>`;
        }).join('');

        const countEl = document.getElementById('room-player-count');
        if (countEl) countEl.textContent = players.length;
    }

    destroy() {
        this.stopResponseTimer();
        this.hideChat();
        this.hideWaitingIndicator();
        this.hidePindianAnimation();

        const elements = [
            'online-overlay', 'online-waiting-indicator', 'online-turn-indicator',
            'online-chat-panel', 'online-chat-toggle', 'online-response-timer',
            'pindian-overlay', 'pindian-container', 'pindian-result'
        ];
        for (const id of elements) {
            const el = document.getElementById(id);
            if (el) el.remove();
        }
        this._initialized = false;
    }

    showPindianStart(data) {
        const skillName = data.skillName || '拼点';
        const overlay = document.createElement('div');
        overlay.className = 'pindian-overlay';
        document.body.appendChild(overlay);

        const banner = document.createElement('div');
        banner.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            font-size: 36px;
            font-weight: bold;
            color: #ffd700;
            text-shadow: 0 0 20px rgba(255, 215, 0, 0.8), 0 0 40px rgba(255, 215, 0, 0.4);
            background: linear-gradient(145deg, rgba(44,24,16,0.95), rgba(26,15,8,0.95));
            padding: 20px 50px;
            border: 3px solid #d4af37;
            border-radius: 15px;
            z-index: 3001;
            animation: pindianStartPulse 0.8s ease-in-out;
        `;
        banner.textContent = `${data.initiatorName} 对 ${data.targetName} 发起${skillName}`;
        document.body.appendChild(banner);

        const style = document.createElement('style');
        style.id = 'pindian-start-style';
        style.textContent = `
            @keyframes pindianStartPulse {
                0% { transform: translate(-50%, -50%) scale(0.5); opacity: 0; }
                50% { transform: translate(-50%, -50%) scale(1.1); opacity: 1; }
                100% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
            }
        `;
        document.head.appendChild(style);

        setTimeout(() => {
            overlay.remove();
            banner.remove();
            const startStyle = document.getElementById('pindian-start-style');
            if (startStyle) startStyle.remove();
        }, 1500);
    }

    showPindianAnimation(data) {
        this.hidePindianAnimation();

        const initiatorCard = this._buildPindianCardData(data.initiatorCard);
        const targetCard = this._buildPindianCardData(data.targetCard);

        this.game.playPindianAnimation(
            { name: data.initiatorName },
            { name: data.targetName },
            initiatorCard,
            targetCard,
            data.skillName || '拼点'
        );
    }

    showPindianResult(data) {
        const isTie = data.isTie;
        const winner = isTie ? null : (data.winnerId === data.initiatorId
            ? { name: data.initiatorName }
            : { name: data.targetName });
        const initiator = { name: data.initiatorName };
        const target = { name: data.targetName };

        this.game.showPindianResult(winner, isTie, initiator, target);
    }

    _buildPindianCardData(cardData) {
        if (!cardData) return { suit: { name: '♠', color: 'black' }, rank: '?', name: '未知', type: 'basic' };
        const suitMap = {
            heart: { name: '♥', color: 'red' },
            diamond: { name: '♦', color: 'red' },
            spade: { name: '♠', color: 'black' },
            club: { name: '♣', color: 'black' },
            '♥': { name: '♥', color: 'red' },
            '♦': { name: '♦', color: 'red' },
            '♠': { name: '♠', color: 'black' },
            '♣': { name: '♣', color: 'black' }
        };
        const suit = suitMap[cardData.suit] || { name: cardData.suit || '♠', color: 'black' };
        return {
            suit,
            rank: cardData.rank || '?',
            name: cardData.name || '未知',
            type: cardData.type || 'basic',
            key: cardData.key || ''
        };
    }

    hidePindianAnimation() {
        const overlay = document.getElementById('pindian-overlay');
        const container = document.getElementById('pindian-container');
        const result = document.getElementById('pindian-result');
        const startOverlay = document.getElementById('pindian-start-overlay');
        const startStyle = document.getElementById('pindian-start-style');

        if (overlay) overlay.remove();
        if (container) container.remove();
        if (result) result.remove();
        if (startOverlay) startOverlay.remove();
        if (startStyle) startStyle.remove();
    }

    _getSuitIcon(suit) {
        const suitIcons = {
            heart: '♥',
            spade: '♠',
            club: '♣',
            diamond: '♦'
        };
        return suitIcons[suit] || '';
    }
}
