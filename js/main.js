document.addEventListener('DOMContentLoaded', function() {
    initForceLandscape();
    try {
        initGame();
    } catch (e) {
        console.error('[initGame] 初始化失败:', e);
        hideLoadingOverlay();
    }
});

function initForceLandscape() {
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent)
        || (navigator.maxTouchPoints > 0 && window.innerWidth < 1024);
    if (!isMobile) return;

    let style = document.getElementById('force-landscape-style');
    if (!style) {
        style = document.createElement('style');
        style.id = 'force-landscape-style';
        document.head.appendChild(style);
    }

    function applyLandscape() {
        const startScreen = document.getElementById('start-screen');
        const inGame = !startScreen || startScreen.style.display === 'none';
        const isPortrait = window.innerHeight > window.innerWidth * 1.1;

        if (inGame && isPortrait) {
            const w = window.innerWidth;
            const h = window.innerHeight;
            style.textContent = `
                html, body {
                    width: ${h}px !important;
                    height: ${w}px !important;
                    overflow: hidden !important;
                    margin: 0 !important;
                    padding: 0 !important;
                }
                body {
                    position: fixed !important;
                    top: 0 !important;
                    left: 0 !important;
                    transform-origin: top left !important;
                    transform: rotate(90deg) translateY(-100%) !important;
                }
                /* 确保容器正确定位 */
                #game-container,
                #random-hero-select-screen,
                #waiting-hero-select,
                #game-over-screen {
                    position: fixed !important;
                    top: 0 !important;
                    left: 0 !important;
                    width: 100% !important;
                    height: 100% !important;
                }
                /* 确保随机选将界面不滚动 */
                #random-hero-select-screen {
                    overflow-y: hidden !important;
                }
            `;
        } else {
            style.textContent = '';
        }
    }

    window.addEventListener('resize', applyLandscape);
    window.addEventListener('orientationchange', function() {
        setTimeout(applyLandscape, 100);
        setTimeout(applyLandscape, 300);
    });

    const observer = new MutationObserver(function() {
        setTimeout(applyLandscape, 50);
    });
    const startScreen = document.getElementById('start-screen');
    if (startScreen) {
        observer.observe(startScreen, { attributes: true, attributeFilter: ['style'] });
    }
}

function initGame() {
    window.game = new Game();

    window.game.initManagers();

    if (typeof soundManager !== 'undefined') {
        window.soundManager = soundManager;
        soundManager.init();
    } else if (typeof SoundManager !== 'undefined') {
        window.soundManager = new SoundManager();
        window.soundManager.init();
    }

    if (typeof assetManager !== 'undefined') {
        window.assetManager = assetManager;
        assetManager.init();
    }

    if (typeof TestMode !== 'undefined') {
        window.testMode = new TestMode(window.game);
        window.testMode.init();
    }

    if (typeof DebugPanel !== 'undefined') {
        window.debugPanel = new DebugPanel(window.game);
        window.debugPanel.init();
    }

    // 初始化移动端触控增强（长按卡牌放大、禁用触屏 hover）
    if (typeof TouchEnhancer !== 'undefined') {
        window.touchEnhancer = new TouchEnhancer(window.game);
    }

    initOnlineMode();

    // 初始化完成，隐藏加载遮罩
    hideLoadingOverlay();

    console.log('三国杀网页版已初始化 (支持联机模式)');
}

function hideLoadingOverlay() {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
        overlay.style.opacity = '0';
        setTimeout(() => {
            overlay.style.display = 'none';
        }, 400);
    }
}

function getServerUrl() {
    const currentOrigin = window.location.origin;
    const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
    if (currentOrigin.startsWith('file://') || currentOrigin === 'null' || currentOrigin.includes('localhost') || currentOrigin.includes('127.0.0.1')) {
        return 'http://localhost:3000';
    }
    const hostname = window.location.hostname;
    return `${protocol}//${hostname}:3000`;
}

function initOnlineMode() {
    const hasModules = typeof NetworkClient !== 'undefined' &&
                       typeof GameNetworkAdapter !== 'undefined' &&
                       typeof NetworkGameMixin !== 'undefined' &&
                       typeof OnlineGameProxy !== 'undefined' &&
                       typeof OnlineUIManager !== 'undefined';

    if (!hasModules) {
        console.warn('网络模块未加载，联机模式不可用');
        return;
    }

    const serverUrl = getServerUrl();

    window.onlineProxy = new OnlineGameProxy(window.game);
    window.game.onlineProxy = window.onlineProxy;

    window.game.onlineUI = new OnlineUIManager(window.game);

    setupOnlineEventHandlers();

    window.onlineProxy.connect(serverUrl).then(() => {
        console.log('联机模式初始化成功 (OnlineGameProxy)');
        window.gameAdapter = window.onlineProxy.adapter;
        window.game.onlineUI.showChatInOnlineMode();
    }).catch((error) => {
        console.warn('联机模式初始化失败，将以单机模式运行:', error.message);
    });
}

function setupOnlineEventHandlers() {
    const proxy = window.onlineProxy;
    const game = window.game;

    // 注意：GameNetworkAdapter.setupEventHandlers() 已处理数据同步和 game.onTurnStart/onTurnEnd/onPhaseChange
    // 这里只处理额外的 UI 指示器逻辑，避免重复调用 game 方法

    proxy.on('turn_start', (data) => {
        if (data && game.isOnlineMode) {
            const isLocal = data.playerId === game.localPlayerId;
            if (game.onlineUI) {
                game.onlineUI.showTurnIndicator(data.playerName || '', isLocal);
                game.onlineUI.hideWaitingIndicator();
            }
            const remoteIndicator = document.getElementById('remote-waiting-indicator');
            if (remoteIndicator) remoteIndicator.style.display = 'none';
        }
    });
    proxy.on('turn_end', (data) => {
        if (game.onlineUI) game.onlineUI.hideWaitingIndicator();
    });
    proxy.on('phase_change', (data) => {
        if (data && data.phase && game.isOnlineMode) {
            const player = game.players ? game.players.find(p => p && p.id === data.playerId) : null;
            const playerName = player ? player.name : (data.playerName || '');
            const isLocal = data.playerId === game.localPlayerId;
            if (!isLocal && game.onlineUI) {
                game.onlineUI.showPhaseTransition(data.phase, playerName);
            } else if (isLocal && game.onlineUI) {
                game.onlineUI.hideWaitingIndicator();
                const remoteIndicator = document.getElementById('remote-waiting-indicator');
                if (remoteIndicator) remoteIndicator.style.display = 'none';
            }
        }
    });
    proxy.on('game_end', (data) => {
        if (game.onlineUI) {
            game.onlineUI.hideWaitingIndicator();
            game.onlineUI.stopResponseTimer();
            game.onlineUI.hideChat();
        }
        const remoteIndicator = document.getElementById('remote-waiting-indicator');
        if (remoteIndicator) remoteIndicator.style.display = 'none';
    });

    proxy.on('room_created', (data) => { if (game.onRoomCreated) game.onRoomCreated(data); });
    proxy.on('room_joined', (data) => { if (game.onRoomJoined) game.onRoomJoined(data); });
    proxy.on('room_left', (data) => { if (game.onRoomLeft) game.onRoomLeft(data); });
    proxy.on('player_joined', (data) => { if (game.onPlayerJoined) game.onPlayerJoined(data); });
    proxy.on('player_left', (data) => { if (game.onPlayerLeft) game.onPlayerLeft(data); });
    proxy.on('player_ready', (data) => { if (game.onPlayerReady) game.onPlayerReady(data); });
    proxy.on('player_disconnect', (data) => { if (game.onPlayerDisconnected) game.onPlayerDisconnected(data); });
    proxy.on('all_ready', (data) => { if (game.onAllReady) game.onAllReady(data); });
    proxy.on('host_transfer', (data) => { if (game.onHostTransfer) game.onHostTransfer(data); });
    proxy.on('action_result', (data) => { if (game.onActionResult) game.onActionResult(data); });
    proxy.on('ai_players_added', (data) => { if (game.onAIPlayersAdded) game.onAIPlayersAdded(data); });

    proxy.on('connected', (data) => { if (game.onServerConnected) game.onServerConnected(data); });
    proxy.on('disconnected', (data) => { if (game.onServerDisconnected) game.onServerDisconnected(data); });
    proxy.on('reconnecting', (data) => { if (game.onServerReconnecting) game.onServerReconnecting(data); });

    proxy.on('response_required', (data) => {
        if (data && data.responseType) {
            const isForLocal = data.playerId === game.localPlayerId ||
                               (data.yourPlayerId && data.yourPlayerId === game.localPlayerId);
            if (isForLocal && game.onlineUI) {
                const defaultTimeout = window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30;
                game.onlineUI.startResponseTimer(data.timeout || defaultTimeout);
                game.onlineUI.hideWaitingIndicator();
                const remoteIndicator = document.getElementById('remote-waiting-indicator');
                if (remoteIndicator) remoteIndicator.style.display = 'none';
            } else if (!isForLocal && game.onlineUI) {
                const targetPlayer = game.players ? game.players.find(p => p && p.id === data.playerId) : null;
                const playerName = targetPlayer ? targetPlayer.name : (data.playerName || '对方');
                const responseType = data.responseType || 'default';
                game.onlineUI.showWaitingIndicator(playerName, responseType);
            }
        }
    });

    proxy.on('damage', (data) => {
        if (data && game.isOnlineMode && game.onlineUI) {
            const targetId = data.targetId || data.playerId;
            if (targetId) {
                game.onlineUI.showDamagePopup(targetId, data.amount || data.damage || 1, data.damageType || data.type || 'normal');
            }
        }
    });

    proxy.on('heal', (data) => {
        if (data && game.isOnlineMode && game.onlineUI) {
            const targetId = data.targetId || data.playerId;
            if (targetId) {
                game.onlineUI.showHealPopup(targetId, data.amount || 1);
            }
        }
    });

    proxy.on('hero_select_start', (data) => {
        // game.handleOnlineHeroSelectStart 已由 GameNetworkAdapter 调用
    });
    proxy.on('hero_selected', (data) => {
        // game.handleOnlineHeroSelected 已由 GameNetworkAdapter 调用
    });
    proxy.on('hero_select_complete', (data) => {
        // game.handleOnlineHeroSelectComplete 已由 GameNetworkAdapter 调用
    });

    proxy.on('discard_required', (data) => {
        // game.onDiscardRequired 已由 GameNetworkAdapter 调用
    });
}

// 联机操作已通过 Game 实例的 onlineProxy 直接调用，不再需要 window 全局桥接函数
