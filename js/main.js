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

    // 物理屏幕方向判定：必须用 screen.orientation / screen 尺寸，
    // 不能用 innerWidth/innerHeight —— 强制横屏激活后 viewport meta 宽度
    // 会被改为屏幕高度值，innerWidth/innerHeight 不再反映物理方向，
    // 若用其判定会造成"激活→恢复→激活"的自激振荡闪烁
    // V13：设备方向判断已并入 applyLandscape（以可视区几何为主），
    // 原独立 isPhysicalPortrait 已删除（screen.orientation API 在部分平板/内嵌
    // 浏览器上横置后不更新，不能作为唯一依据）

    // 可见视口高度缓存：激活前测量（此时 viewport meta 未被修改，innerHeight/visualViewport
    // 反映真实可视区），激活期间只减不增，退出旋转时清空
    let cachedVisibleH = null;

    // 部分内嵌浏览器（夸克/千问等）的页面可视区被顶部地址栏/底部工具栏遮挡，
    // 可视高度 ≈ screen.height - 工具栏高度。若按 screen.height 排版，旋转后
    // 右缘内容（右侧玩家面板）会排进被遮挡区，表现为"右边的玩家面板看不到"。
    // innerHeight 也可能虚报，取其与 visualViewport.height 的较小值。
    function measureVisibleHeight(screenH) {
        let vh = window.innerHeight || screenH;
        try {
            const vv = window.visualViewport;
            if (vv && vv.height > 0) {
                vh = Math.min(vh, Math.round(vv.height));
            }
        } catch (e) { /* 忽略 */ }
        return Math.min(Math.max(vh, 320), screenH);
    }

    // 旋转激活期间将 layout viewport 宽度改为"屏幕高度值"（如 390x844 竖屏 -> width=844），
    // 使 CSS 媒体查询按旋转后的等效横屏宽度评估：<=768/<=480 的移动端网格布局规则
    // 自动失效，玩家面板走桌面环绕定位（与电脑一致的布局）。退出旋转时恢复原 meta。
    function setViewportForLandscape(active, screenWidth) {
        const meta = document.querySelector('meta[name="viewport"]');
        if (!meta) return;
        if (active) {
            if (!meta.dataset.originalContent) {
                meta.dataset.originalContent = meta.getAttribute('content') || 'width=device-width, initial-scale=1.0';
            }
            meta.setAttribute('content', 'width=' + screenWidth + ', initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
        } else if (meta.dataset.originalContent) {
            meta.setAttribute('content', meta.dataset.originalContent);
            delete meta.dataset.originalContent;
        }
    }

    function applyLandscape() {
        const startScreen = document.getElementById('start-screen');
        const inGame = !startScreen || startScreen.style.display === 'none';

        // V13（2026-12-08）：以"可视区实际几何"为主判断，screen.orientation API 仅作降级。
        // 平板/部分内嵌浏览器横置后 orientation API 不更新（stale portrait），按旧逻辑
        // 会维持旋转态——横屏设备上画面被再转 90°（用户报"画面变形"）。
        // 可视区宽>=高（已呈横屏形态）时不旋转，任何设备横置都能自然退出旋转。
        const vw = window.innerWidth || 0;
        const vh = window.innerHeight || 0;
        const isPortrait = vh > vw;

        // V13：短边 >=769（可直接容纳桌面环绕布局档）的设备（平板）不旋转——
        // 平板竖屏按 769-1024 桌面横排档渲染、横置自然切横屏布局，
        // 避免 force-landscape 旋转时 zoom=短边/长边<1 引发的画面缩放错位变形。
        const shortSide = Math.min(screen.width || vw, screen.height || vh);
        const canRotate = shortSide < 769;

        if (inGame && isPortrait && canRotate) {
            // 短边 = 旋转后内容高度（竖屏物理宽度，工具栏不遮挡左右）
            const w = Math.min(screen.width || 390, screen.height || 844);
            const screenH = Math.max(screen.width || 390, screen.height || 844);
            // 长边（旋转后 stage 宽度）用"可见视口高度"而非 screen.height：
            // 首次激活时（meta 未改）测量并缓存；激活期间 visualViewport 高度只减不增
            // （meta 改后 innerHeight 受缩放影响不可回读），退出旋转时清空重测
            if (cachedVisibleH === null) {
                cachedVisibleH = measureVisibleHeight(screenH);
            } else {
                try {
                    const vv = window.visualViewport;
                    if (vv && vv.height > 0) {
                        cachedVisibleH = Math.min(cachedVisibleH, Math.max(320, Math.round(vv.height)));
                    }
                } catch (e) { /* 忽略 */ }
            }
            const h = cachedVisibleH;
            style.textContent = `
                html, body {
                    width: ${h}px !important;
                    height: ${w}px !important;
                    /* 压制 main.css 的 body { min-height: 100vh }：min-height 是最终尺寸约束，
                       旋转后视口 vh 值异常放大，会把 body 撑爆到远超 ${w}px，导致旋转后内容溢出屏幕 */
                    min-height: 0 !important;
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
            // viewport meta 宽度仍用物理屏幕高度值：保证 CSS 媒体查询按等效横屏宽度
            // （≥769px 桌面规则）评估，与 stage 实际宽度解耦
            setViewportForLandscape(true, screenH);
            // V13：旋转态下 layout viewport 宽（=screenH）> 视觉宽（=w），页面存在
            // 横向平移空间——浏览器聚焦/误拖平移后画面错位，右缘内容被裁
            // （用户报"横屏时最右侧显示不全"）。强制归零 + scroll 监听持续归零。
            window.scrollTo(0, 0);
            // 标记强制横屏态：CSS 据此应用矮横屏紧凑布局（防止面板在等效 844x390 视口重叠）
            document.documentElement.classList.add('force-landscape');
            // 旋转态下 vh 单位基于竖屏 ICB 高（844 或更高），远大于实际内容高（w），
            // 全屏容器内的 max-height:*vh 规则会把滚动区/弹窗推出可视区。
            // --fl-h 提供"一个横屏内容高"的基准，供 CSS calc() 替代 vh。
            document.documentElement.style.setProperty('--fl-h', w + 'px');
        } else {
            style.textContent = '';
            setViewportForLandscape(false);
            document.documentElement.classList.remove('force-landscape');
            document.documentElement.style.removeProperty('--fl-h');
            // 退出旋转：清空可见高度缓存，下次激活重新测量
            cachedVisibleH = null;
            // V13：退出旋转同样归零滚动位置，避免退出后停留在平移过的位置
            window.scrollTo(0, 0);
        }
    }

    window.addEventListener('resize', applyLandscape);
    // 工具栏显隐会改变可视区高度（如地址栏收起/弹出），联动 stage 宽度收缩
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', applyLandscape);
        // V13：旋转态 layout viewport 宽 > 视觉宽，浏览器聚焦/拖动引发平移时
        // 画面错位（右缘被裁）——持续归零
        window.visualViewport.addEventListener('scroll', function() {
            if (document.documentElement.classList.contains('force-landscape') &&
                (window.visualViewport.offsetLeft > 1 || window.visualViewport.offsetTop > 1)) {
                window.scrollTo(0, 0);
            }
        });
    }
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
    if (currentOrigin.startsWith('file://') || currentOrigin === 'null' || currentOrigin.includes('localhost') || currentOrigin.includes('127.0.0.1')) {
        return 'http://localhost:3000';
    }
    // 远程/局域网访问：服务端与页面同源部署，端口跟随实际访问地址（含 HTTPS 反代场景）
    return currentOrigin;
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

    // V14（2026-12-08）：turn_start / turn_end / phase_change 的直连监听已删除。
    //   原实现绕过动作队列（socket 事件到达即弹提示框），导致"AI 出牌动画还没播完、
    //   阶段推进提示框已经弹出"的时序错乱。现统一移入 ClientEventRouter 的
    //   _onTurnStart / _onTurnEnd / _onPhaseChange 队列内触发：
    //   - 回合指示器：updateUI → updateRemoteWaitingIndicator 链路在队列内自动更新
    //   - 阶段推进提示框（showPhaseTransition）在 _onPhaseChange 队列项内触发，
    //     保证前一动作的动画 await 完成后才推进提示，时序与画面一致。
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

    // V14（2026-12-08）：damage / heal 的直连 popup 已删除。
    //   原实现同样绕过动作队列——贾诩"乱武"等多目标 AOE 结算时，技能动画还在播放，
    //   全部目标的伤害 popup 就已经同时弹出（socket 事件一到就显示）。
    //   队列内的 handleRemoteDamage → Game.showDamage / showHeal 已包含飘字动画
    //   （Game.js: "showDamage 内部已委托 playDamageAnimation 播放飘字，不可再调
    //   onlineUI.showDamagePopup"），popup 与伤害动画在队列内串行，时序正确。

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
