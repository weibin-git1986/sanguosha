// 游戏主类模块

class Game {
    constructor() {
        this.players = [];
        this.deck = null;
        this.currentPlayerIndex = 0;
        this.turnCount = 1;
        this.roundStartIndex = 0;
        this.gameState = 'waiting';
        this.selectedCard = null;
        this.selectedTarget = null;
        this.phase = '';
        this.humanPlayer = null;
        this.activeSkill = null;
        this.skillTargets = [];
        this.skillStep = 0;
        this.targetLineElements = [];
        this.gameMode = 'free';
        this.selectedHero = null;
        this.identityPlayerCount = 4;
        this.selectedPlayerCount = null;
        this.identityConfig = {
            2: { lord: 1, loyalist: 0, rebel: 1, traitor: 0 },
            3: { lord: 1, loyalist: 0, rebel: 1, traitor: 1 },
            4: { lord: 1, loyalist: 0, rebel: 2, traitor: 1 },
            5: { lord: 1, loyalist: 1, rebel: 2, traitor: 1 },
            6: { lord: 1, loyalist: 1, rebel: 3, traitor: 1 },
            7: { lord: 1, loyalist: 2, rebel: 3, traitor: 1 },
            8: { lord: 1, loyalist: 2, rebel: 4, traitor: 1 }
        };
        this.playerLayouts = {
            2: ['bottom', 'top'],
            3: ['bottom',  'top', 'right'],
            4: ['bottom', 'left', 'top', 'right'],
            5: ['bottom', 'left', 'top-center-left', 'top-center-right', 'right'],
            6: ['bottom', 'left-bottom', 'top-center-left', 'top', 'top-center-right', 'right-top'],
            7: ['bottom', 'left-top', 'left-bottom', 'top-center-left', 'top-center-right', 'right-top', 'right'],
            8: ['bottom', 'left-top', 'left-bottom', 'top-center-left', 'top', 'top-center-right', 'right-top', 'right']
        };
        this.currentTimingContext = null;

        this.testMode = false;
        this.testModeLog = [];
        this.testModeInputVisible = false;
        
        this.targetSelector = null;
        this.animationManager = null;
        this.skillAnimationManager = null;
        this.skillArrowManager = null;
        this.skillManager = null;
        this.cardEffectHandler = null;
        
        this.identitySubMode = null;
        this.customConfig = null;
        this.randomHeroOptions = [];
        this.playerIdentity = null;
        
        this._isProcessing = false;
        
        this.isDualHeroMode = false;
        this.selectedHeroes = [];
        this.primaryHeroKey = null;
        this.secondaryHeroKey = null;
        this.dualHeroOptions = [];
        this.dualHeroSubMode = null;
        this.heroesPerPlayer = 1;
        this.onlineSelectedHeroes = [];
        this.onlineHeroSelectStep = 0;
        this.teamsAssigned = false;

        this.isOnlineMode = false;
        this.roomId = null;
        this.localPlayerId = null;
        this.networkAdapter = null;
        this.waitingForRemote = false;
        this.remoteActionResolvers = new Map();
        this._isCreatingRoom = false;
        this.playerSlotMap = {}; // playerId -> slot index (固定映射，避免重排序导致面板跳动)
        this.playerPositionMap = {}; // playerId -> { elementId, positionClass } (身份模式下固定映射，避免数组重排导致面板跳动)

        this._pendingOptimisticUpdate = null;
        this._recentlyPlayedCards = new Map();
        
        // 回合计时器
        this.turnTimer = null;
        this.turnTimeLeft = 60; // 默认60秒

        // 技能执行重入锁：技能流程（含动画 await）未结束时忽略重复点击
        this._skillActivating = false;
        this._skillActivatingTimer = null;
    }

    _normalizePath(path) {
        if (!path) return path;
        return path.startsWith('/') ? path.substring(1) : path;
    }
    
    initManagers() {
        this.responseDialog = new GameResponseDialog(this);
        this.ui = new GameUI(this);
        this.targetSelector = new TargetSelector(this);
        this.animationManager = new AnimationManager(this);
        this.skillAnimationManager = new SkillAnimationManager(this);
        this.skillArrowManager = new SkillArrowManager(this);
        this.skillManager = new SkillManager(this);
        this.cardEffectHandler = new CardEffectHandler(this);
        this.heroSelectManager = new HeroSelectManager(this);
        // 新增：操作按钮统一管理器 + 手牌框模式管理器 + 持久操作提示条
        this.actionButtonManager = new ActionButtonManager(this);
        this.handAreaModeManager = new HandAreaModeManager(this);
        this.operationContextBar = new OperationContextBar();

        // 快捷键：Enter 确认 / Esc 取消 / 双击手牌出牌
        this.bindKeyboardShortcuts();
    }

    /**
     * 绑定键盘与双击快捷操作
     * - Enter：优先确认响应对话框，其次点击底部“确定”
     * - Esc：优先取消响应对话框，否则等价于 cancelAction
     * - 双击手牌：选中并确认出牌（仅在本地玩家出牌阶段）
     */
    bindKeyboardShortcuts() {
        if (this._keyboardShortcutsBound) return;
        this._keyboardShortcutsBound = true;

        const isEditableTarget = (target) => {
            if (!target) return false;
            const tag = target.tagName ? target.tagName.toLowerCase() : '';
            return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable === true;
        };

        // 注意：position:fixed 元素的 offsetParent 恒为 null，不能用它判断可见性
        const isVisible = (el) => {
            if (!el || el.classList.contains('hidden')) return false;
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
                return false;
            }
            return el.getClientRects().length > 0;
        };

        document.addEventListener('keydown', (e) => {
            if (isEditableTarget(e.target)) return;

            if (e.key === 'Enter') {
                if (e.repeat) return;
                const responseConfirm = document.getElementById('response-confirm');
                if (isVisible(responseConfirm)) {
                    e.preventDefault();
                    responseConfirm.click();
                    return;
                }
                const confirmBtn = document.getElementById('btn-confirm');
                if (isVisible(confirmBtn)) {
                    e.preventDefault();
                    if (typeof this.confirmAction === 'function') {
                        this.confirmAction();
                    }
                }
                return;
            }

            if (e.key === 'Escape') {
                const responseCancel = document.getElementById('response-cancel');
                if (isVisible(responseCancel)) {
                    e.preventDefault();
                    responseCancel.click();
                    return;
                }
                e.preventDefault();
                if (typeof this.cancelAction === 'function') {
                    this.cancelAction();
                }
            }
        });
    }

    /**
     * 双击手牌：等价于选中该牌并点击确定
     * 选牌模式（仁德/制衡/弃牌等）不自动确认，避免绕过数量校验
     */
    onHandCardDoubleClick(cardElement, card) {
        const currentPlayer = this.players[this.currentPlayerIndex];
        if (!currentPlayer || currentPlayer.isDead) return;
        if (this.gameState !== 'playing' || this.phase !== 'play' || this._isProcessing) return;
        if (this.isOnlineMode && !this.isLocalPlayerTurn()) return;
        if (this.activeSkill) return;
        if (this.handAreaModeManager && this.handAreaModeManager.isSelectMode()) return;

        // 双击前的两次 click 可能已把该牌取消选中，这里重新选中
        if (!this.selectedCard || this.selectedCard.id !== card.id) {
            this.selectCard(cardElement, card);
        }
        if (this.selectedCard && this.selectedCard.id === card.id) {
            this.confirmAction();
        }
    }
    
    async triggerTiming(timing, context = {}) {
        this.currentTimingContext = { timing, ...context };
        const player = context.player || this.players[this.currentPlayerIndex];
        
        const eventData = { timing, player, game: this, ...context };
        
        const eventResults = await eventManager.emit(`game:${timing}`, eventData);
        
        const result = {
            cancelled: false,
            skipped: false,
            modified: false,
            data: {}
        };
        
        for (const eventResult of eventResults) {
            if (eventResult) {
                if (eventResult.cancelled) result.cancelled = true;
                if (eventResult.skipped) result.skipped = true;
                if (eventResult.modified) result.modified = true;
                if (eventResult.data) result.data = { ...result.data, ...eventResult.data };
            }
        }
        
        for (const p of this.players) {
            if (p.isDead) continue;
            
            for (const skill of p.skills) {
                if (skill.trigger === timing) {
                    const skillResult = await this.executeSkillAtTiming(p, skill, timing, context);
                    if (skillResult) {
                        if (skillResult.cancelled) result.cancelled = true;
                        if (skillResult.skipped) result.skipped = true;
                        if (skillResult.modified) result.modified = true;
                        if (skillResult.data) result.data = { ...result.data, ...skillResult.data };
                    }
                }
            }
        }
        
        return result;
    }
    
    async executeSkillAtTiming(player, skill, timing, context) {
        return null;
    }
    
    getRankNumber(rank) {
        if (rank === 'A') return 1;
        if (rank === 'J') return 11;
        if (rank === 'Q') return 12;
        if (rank === 'K') return 13;
        return parseInt(rank);
    }
    
    renderCardFront(card) {
        return CardRenderer.renderFront(card);
    }
    
    renderCardBack() {
        return CardRenderer.renderBack();
    }
    
    selectMode(mode) {
        this.gameMode = mode;
        document.getElementById('mode-select').style.display = 'none';
        document.getElementById('identity-player-select').style.display = 'none';
        document.getElementById('hero-select-screen').style.display = 'flex';
        
        if (!this.heroSelectManager) {
            this.heroSelectManager = new HeroSelectManager(this);
        }
        this.heroSelectManager.reset();
        this.heroSelectManager.init();
    }

    backToModeSelect() {
        document.getElementById('hero-select-screen').style.display = 'none';
        document.getElementById('mode-select').style.display = 'flex';
        if (this.heroSelectManager) {
            this.heroSelectManager.reset();
        }
        this.selectedHero = null;
    }

    initOnlineMode(roomData) {
        this.isOnlineMode = true;
        this.roomId = roomData.roomId || roomData.id;
        this.localPlayerId = roomData.playerId;
        this.networkAdapter = window.gameAdapter || window.gameNetworkAdapter || null;
        this.waitingForRemote = false;
        this.remoteActionResolvers.clear();
        this._gameEndHandled = false;

        if (window.onlineProxy) {
            this.onlineProxy = window.onlineProxy;
        }
        if (window.onlineUI || this.onlineUI) {
            this.onlineUI = this.onlineUI || window.onlineUI;
        } else {
            this.onlineUI = new OnlineUIManager(this);
        }

        document.body.classList.add('online-game-active');

        this.log('联机模式已初始化', 'system');
    }

    syncGameState(serverState) {
        if (!serverState) return;

        this.gameState = serverState.gameState || this.gameState;
        this.gameMode = serverState.gameMode || this.gameMode;
        this.turnCount = serverState.turnCount !== undefined ? serverState.turnCount : this.turnCount;
        this.roundStartIndex = serverState.roundStartIndex !== undefined ? serverState.roundStartIndex : this.roundStartIndex;
        this.phase = serverState.phase || this.phase;

        if (serverState.currentPlayerIndex !== undefined) {
            this.currentPlayerIndex = serverState.currentPlayerIndex;
        }
        if (serverState.currentPlayerId) {
            const idx = this.players.findIndex(p => p.id === serverState.currentPlayerId);
            if (idx !== -1) this.currentPlayerIndex = idx;
        }

        if (serverState.players) {
            for (const playerState of serverState.players) {
                const player = this.players.find(p => p.id === playerState.id);
                if (!player) continue;

                player.hp = playerState.hp;
                player.maxHp = playerState.maxHp;
                player.isDead = playerState.isDead || false;

                if (playerState.handCards) {
                    if (player.id === this.localPlayerId) {
                        player.hand = playerState.handCards.map(card => {
                            if (!card) return card;
                            return Card.ensureMethods(card);
                        });
                    } else {
                        player.hand = playerState.handCards.map(card => {
                            if (!card) return card;
                            return Card.ensureMethods(card);
                        });
                    }
                    player.handCards = player.hand;
                    player.handCardCount = playerState.handCards.length;
                } else if (playerState.handCardCount !== undefined) {
                    player.handCardCount = playerState.handCardCount;
                    if (player.id !== this.localPlayerId) {
                        player.hand = [];
                        player.handCards = player.hand;
                    }
                }

                if (playerState.equipments) {
                    player.equipments = playerState.equipments;
                    const equips = { weapon: null, armor: null, horseMinus: null, horsePlus: null };
                    for (const [slot, equipCard] of Object.entries(playerState.equipments)) {
                        if (!equipCard) {
                            equips[slot] = null;
                            continue;
                        }
                        if (equipCard && typeof equipCard === 'object') {
                            equips[slot] = Card.ensureMethods(equipCard);
                        } else {
                            equips[slot] = equipCard;
                        }
                    }
                    player.equips = equips;
                }
                if (playerState.skills) {
                    player.skills = playerState.skills;
                }
                if (playerState.judgeCards) {
                    player.judging = playerState.judgeCards;
                }
            }
        }

        // Sync game log from server for authoritative record
        if (serverState.gameLog && Array.isArray(serverState.gameLog)) {
            this.syncGameLogFromServer(serverState.gameLog);
        }

        this.updateUI();
    }

    broadcastAction(action) {
        if (!this.isOnlineMode || !this.networkAdapter) return;

        switch (action.type) {
            case 'useCard':
                this.networkAdapter.useCard(action.cardId, action.targetIds, action.additionalData || {});
                break;
            case 'useSkill':
                this.networkAdapter.useSkill(action.skillId, action.targetIds, action.cardIds || [], action.additionalData || {});
                
                if (action.skillName && this.currentPlayer) {
                    const skill = this.currentPlayer.skills.find(s => s.name === action.skillName);
                    if (skill && skill.limit) {
                        skill.used = (skill.used || 0) + 1;
                        this._lastUsedSkill = action.skillName;
                    }
                }
                break;
            case 'respond':
                this.networkAdapter.sendResponse(action.response, action.cardId);
                break;
            case 'discard':
                this.networkAdapter.discardCards(action.cardIds);
                break;
            case 'endTurn':
                this.networkAdapter.endTurn();
                break;
        }
    }

    handleRemoteAction(action) {
        switch (action.type) {
            case 'useCard':
                this.handleRemoteUseCard(action);
                break;
            case 'useSkill':
                this.handleRemoteUseSkill(action);
                break;
            case 'damage':
                this.handleRemoteDamage(action);
                break;
            case 'death':
                this.handleRemotePlayerDeath(action);
                break;
            case 'judge':
                this.handleRemoteJudge(action);
                break;
            case 'response':
                this.handleRemoteResponse(action);
                break;
            case 'stateSync':
                this.syncGameState(action.gameState);
                break;
        }
    }

    waitForRemoteAction(playerId, actionType) {
        return new Promise((resolve) => {
            this.waitingForRemote = true;
            this.remoteActionResolvers.set(`${playerId}_${actionType}`, resolve);
            this.log(`等待 ${this.players.find(p => p.id === playerId)?.name || playerId} 操作...`, 'system');
            this.updateUI();
        });
    }

    async handleRemoteUseCard(data) {
        console.log('[Game] handleRemoteUseCard:', data);
        const { playerId, card, cardId, targets, result } = data;
        const player = this.players.find(p => p.id === playerId);
        if (!player) return;

        if (this._pendingOptimisticUpdate && this._pendingOptimisticUpdate.playerId === playerId) {
            console.log('[Game] Confirming optimistic update for card use');
            this._pendingOptimisticUpdate = null;
        }

        if (playerId !== this.localPlayerId && card) {
            const targetIds = targets || [];
            const targetPlayers = targetIds.map(tid => this.players.find(p => p && p.id === tid)).filter(p => p);

            const playerEl = this.getPlayerElement(player);
            if (playerEl) {
                // Bug6 修复：await 卡牌飞行动画，确保动画完成后再返回（让 _onCardUsed 的 handler 正确等待动画）
                //   原实现不 await，导致卡牌飞行尚未完成就进入下一个事件（如伤害/回血），视觉顺序错乱
                // 装备牌不飞向中央牌堆（会被误读为弃置），装备反馈由 equip_effect 的装备动画承担
                if (card.type !== 'equip') {
                    await this.animateCardFly(card, playerEl, null, 800, targetPlayers, player);
                }
            }
        }

        this.updateUI();
    }

    showRemoteCardAnimation(player, card, targetIds) {
        const playerEl = this.getPlayerElement(player);
        if (!playerEl || !card) return;

        const targetPlayers = (targetIds || []).map(tid => this.players.find(p => p && p.id === tid)).filter(p => p);

        if (this.animateCardFly) {
            this.animateCardFly(card, playerEl, null, 800, targetPlayers, player);
        }
    }

    async handleRemoteCardTransfer(data) {
        const { fromId, toId, cards, reason } = data;
        const fromPlayer = (fromId && fromId !== 'discard' && fromId !== 'deck') ? this.players.find(p => p.id === fromId) : null;
        const toPlayer = this.players.find(p => p.id === toId);
        if (!toPlayer) return;

        const fromEl = fromPlayer ? this.getPlayerElement(fromPlayer) : null;
        const toEl = this.getPlayerElement(toPlayer);
        if (!toEl || !cards || cards.length === 0) return;

        let actualFromEl = fromEl;
        let isTempElement = false;
        if (!actualFromEl) {
            if (fromId === 'discard' || reason === 'jianxiong' || reason === 'mieji') {
                const discardArea = document.getElementById('discard-area');
                if (discardArea) {
                    actualFromEl = discardArea;
                }
            }
            if (!actualFromEl) {
                const centerEl = document.createElement('div');
                centerEl.style.position = 'fixed';
                centerEl.style.left = '50%';
                centerEl.style.top = '50%';
                centerEl.style.transform = 'translate(-50%, -50%)';
                centerEl.style.width = '1px';
                centerEl.style.height = '1px';
                document.body.appendChild(centerEl);
                actualFromEl = centerEl;
                isTempElement = true;
            }
        }

        const enrichedCards = cards.map(card => GameNetworkAdapter.enrichCard(card));

        if (fromId === 'discard' && reason === 'jianxiong' && toPlayer) {
            this.log(`${toPlayer.name} 从弃牌堆获得了${enrichedCards.length}张牌`, 'skill');
        } else if (fromId === 'deck' && toPlayer) {
            this.log(`${toPlayer.name} 摸了${enrichedCards.length}张牌`, 'card');
        }

        if (this.animateCardFlyFromTo) {
            // Bug 修复：原 IIFE fire-and-forget，多张转移时卡与卡之间存在"零动画间隙"，
            //   动作队列可能在间隙判定动画已清空而提前处理下一个事件，导致动画重叠；
            //   改为直接 await 顺序播放（每张已由 playCardFlyFromToAnimation 内部注册追踪）
            for (const card of enrichedCards) {
                await this.animateCardFlyFromTo(card, actualFromEl, toEl, 500);
            }
            if (isTempElement && actualFromEl && actualFromEl.parentNode) {
                actualFromEl.parentNode.removeChild(actualFromEl);
            }
        }
    }

    rollbackOptimisticUpdate() {
        if (!this._pendingOptimisticUpdate) return;

        console.log('[Game] Rolling back optimistic update:', this._pendingOptimisticUpdate);
        const { playerId, originalHand, originalHandCardCount, cardId } = this._pendingOptimisticUpdate;
        const player = this.players.find(p => p.id === playerId);

        if (player) {
            player.hand = originalHand;
            player.handCards = originalHand;
            player.handCardCount = originalHandCardCount;
            this.log('操作失败，已恢复手牌', 'system');
        }

        this._pendingOptimisticUpdate = null;
        this.updateUI();
    }

    confirmOptimisticUpdate(playerId, cardId) {
        if (!this._pendingOptimisticUpdate) return;
        if (this._pendingOptimisticUpdate.playerId === playerId && this._pendingOptimisticUpdate.cardId === cardId) {
            console.log('[Game] Optimistic update confirmed');
            this._pendingOptimisticUpdate = null;
        }
    }

    async handleRemoteUseSkill(data) {
        console.log('[Game] handleRemoteUseSkill:', data);
        const skillId = data.skillId || data.skill;
        const { playerId, targets, result } = data;
        const player = this.players.find(p => p.id === playerId);
        if (!player) return;

        const skill = player.skills.find(s => {
            const id = s.id || this.getSkillId(s.name) || s.name;
            return id === skillId || s.name === skillId;
        });

        if (playerId === this.localPlayerId && this._lastUsedSkill) {
            this._lastUsedSkill = null;
        }

        if (skill && result && result.success !== false && playerId !== this.localPlayerId) {
            if (!data.gameState) {
                skill.used = (skill.used || 0) + 1;
            }
        }

        const skillName = this._getSkillName(skillId);
        const targetPlayers = (targets || []).map(tid => this.players.find(p => p && p.id === tid)).filter(p => p);
        const animations = [];

        if (playerId !== this.localPlayerId) {
            if (skillId === 'luanji' && data.luanjiCards) {
                const luanjiCards = data.luanjiCards.map(c => GameNetworkAdapter.enrichCard(c)).filter(c => c);
                this.log(`【${player.name}】发动【乱击】，将${luanjiCards.map(c => '【' + c.name + '】').join('和')}当作【万箭齐发】使用`, 'skill');
                for (const card of luanjiCards) {
                    animations.push(this.animateResponseCard(card, player));
                }
            } else if (targetPlayers.length > 0) {
                this.log(`【${player.name}】发动【${skillName}】对 ${targetPlayers.map(p => p.name).join('、')}`, 'skill');
            } else {
                this.log(`【${player.name}】发动了【${skillName}】`, 'skill');
            }

            animations.push(this.showSkillEffect(player, skillName, { targets: targetPlayers, animationType: 'active' }));
        } else {
            if (targetPlayers.length > 0) {
                this.log(`你发动了【${skillName}】对 ${targetPlayers.map(p => p.name).join('、')}`, 'skill');
            } else {
                this.log(`你发动了【${skillName}】`, 'skill');
            }
            animations.push(this.showSkillEffect(player, skillName, { targets: targetPlayers, animationType: 'active' }));
        }

        this.updateUI();
        await Promise.all(animations);
    }

    async handleFanjianStart(data) {
        const { playerId, targets } = data;
        if (playerId === this.localPlayerId) return;

        const player = this.players.find(p => p.id === playerId);
        if (!player) return;

        const targetPlayers = (targets || []).map(tid => this.players.find(p => p && p.id === tid)).filter(p => p);

        this.log(`【${player.name}】发动【反间】${targetPlayers.length > 0 ? ` 对 ${targetPlayers.map(p => p.name).join('、')}` : ''}`, 'skill');
        await this.showSkillEffect(player, '反间', { targets: targetPlayers, animationType: 'active' });
        this.updateUI();
    }

    handleFanjianSuitSelected(data) {
        const { playerId, targetId, suit } = data;
        if (playerId === this.localPlayerId) return;
        if (targetId === this.localPlayerId) return;

        const player = this.players.find(p => p.id === playerId);
        const target = this.players.find(p => p && p.id === targetId);
        if (!player || !target) return;

        const suitLabels = {
            'spade': '黑桃',
            'heart': '红桃',
            'club': '梅花',
            'diamond': '方块'
        };
        const suitSymbols = {
            'spade': '♠',
            'heart': '♥',
            'club': '♣',
            'diamond': '♦'
        };
        const suitColors = {
            'spade': '#2c3e50',
            'heart': '#e74c3c',
            'club': '#2c3e50',
            'diamond': '#e74c3c'
        };

        const suitLabel = suitLabels[suit] || suit;
        const suitSymbol = suitSymbols[suit] || '';
        const suitColor = suitColors[suit] || '#2c3e50';

        this.log(`${target.name} 选择了花色：${suitLabel}`, 'system');

        const suitBanner = document.createElement('div');
        suitBanner.className = 'fanjian-suit-banner';
        suitBanner.innerHTML = `
            <div class="fanjian-suit-content">
                <div class="fanjian-suit-symbol" style="color: ${suitColor};">${suitSymbol}</div>
                <div class="fanjian-suit-label">${suitLabel}</div>
                <div class="fanjian-suit-info">${target.name} 猜测的花色</div>
            </div>
        `;
        document.body.appendChild(suitBanner);
        requestAnimationFrame(() => suitBanner.classList.add('visible'));

        const visibleDuration = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000;
        const cleanupDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500;
        const animation = new Promise(resolve => {
            setTimeout(() => {
                suitBanner.classList.remove('visible');
                setTimeout(() => {
                    if (suitBanner.parentNode) suitBanner.parentNode.removeChild(suitBanner);
                    resolve();
                }, cleanupDelay);
            }, visibleDuration);
        });

        this.updateUI();
        return this.animationManager?.track
            ? this.animationManager.track(animation)
            : animation;
    }

    async handleFanjianCardReveal(data) {
        const { playerId, targetId, card, suit } = data;
        if (playerId === this.localPlayerId) return;

        const player = this.players.find(p => p.id === playerId);
        const target = this.players.find(p => p && p.id === targetId);
        if (!player || !target) return;

        const enrichedCard = GameNetworkAdapter.enrichCard(card);
        if (!enrichedCard) return;

        const suitLabels = {
            'spade': '黑桃',
            'heart': '红桃',
            'club': '梅花',
            'diamond': '方块'
        };
        const suitLabel = suitLabels[suit] || suit;

        this.log(`${player.name} 展示了手牌：【${enrichedCard.name}】（${enrichedCard.suit ? (suitLabels[enrichedCard.suit] || enrichedCard.suit) : ''}）`, 'system');

        await this.showRevealCardDialog({
            player,
            cards: [enrichedCard],
            title: '反间 - 揭示手牌',
            context: 'fanjian',
            hint: `猜测花色：${suitLabel}`,
            autoCloseMs: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY) || 2500,
            showConfirmButton: false
        });

        this.updateUI();
    }

    handleFanjianEnd(data) {
        const { playerId, targets, suit, cardSuit, givenCard, damaged } = data;
        if (playerId === this.localPlayerId) return;

        const player = this.players.find(p => p.id === playerId);
        const targetPlayers = (targets || []).map(tid => this.players.find(p => p && p.id === tid)).filter(p => p);

        const suitLabels = {
            'spade': '黑桃',
            'heart': '红桃',
            'club': '梅花',
            'diamond': '方块'
        };

        if (targetPlayers.length > 0) {
            const target = targetPlayers[0];
            if (damaged) {
                this.log(`${target.name} 猜错花色，受到1点伤害`, 'system');
            } else {
                this.log(`${target.name} 猜对花色，免受伤害`, 'system');
            }
        }

        this.updateUI();
    }

    async handleRemoteDamage(data) {
        console.log('[Game] handleRemoteDamage:', data);
        const { playerId, targetId, damage, amount, sourceId, damageType } = data;
        const effectivePlayerId = playerId || targetId;
        const damageAmount = damage || amount || 1;
        const type = damageType || 'normal';
        const player = this.players.find(p => p.id === effectivePlayerId);
        if (!player) return;

        player.hp = Math.max(0, player.hp - damageAmount);
        // Bug6 修复：await showDamage 确保伤害动画完成后再返回（让 _onDamage 的 handler 正确等待动画）
        // 注：showDamage 内部已委托 playDamageAnimation 播放飘字，此处不可再调 onlineUI.showDamagePopup，
        //     否则同一次伤害会出现两个重叠的“-N”飘字。
        await this.showDamage(player, damageAmount, type);

        this.updateUI();
    }

    async handleRemotePlayerDeath(data) {
        console.log('[Game] handleRemotePlayerDeath:', data);
        const { playerId, discardedCards, role } = data;
        const player = this.players.find(p => p.id === playerId);
        if (!player) return;

        if (role) {
            player.role = role;
        }

        player.isDead = true;
        if (typeof soundManager !== 'undefined' && soundManager.playDeath) {
            soundManager.playDeath();
        }
        const playerElement = this.getPlayerElement(player);
        if (playerElement) {
            playerElement.style.transition = 'opacity 0.8s ease-out, filter 0.8s ease-out';
            playerElement.style.opacity = '0.5';
            playerElement.style.filter = 'grayscale(100%)';
            setTimeout(() => {
                if (playerElement) {
                    playerElement.style.transition = '';
                }
            }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.TRANSFER_HIGHLIGHT_DELAY) + 100 || 900);
        }

        const animations = [];
        if (discardedCards && discardedCards.length > 0 && playerElement) {
            const equipCards = discardedCards.filter(c => c.zone === 'equip');
            const judgeCards = discardedCards.filter(c => c.zone === 'judge');
            const handCount = discardedCards.filter(c => c.zone === 'hand').length;

            for (const card of equipCards) {
                const enriched = this._enrichCardForAnimation(card);
                animations.push(this.animateDiscardCard(enriched, playerElement, 800));
            }
            for (const card of judgeCards) {
                const enriched = this._enrichCardForAnimation(card);
                animations.push(this.animateDiscardCard(enriched, playerElement, 800));
            }
            if (handCount > 0) {
                for (let i = 0; i < Math.min(handCount, 5); i++) {
                    animations.push(this.animateDiscardCardFaceDown({}, playerElement, 800));
                }
            }
        }

        await Promise.all(animations);
        this.updateUI();
    }

    async handleRemoteJudge(data) {
        console.log('[Game] handleRemoteJudge:', data);
        const { playerId, judgeCard, resultCard, card, judgeType } = data;
        const player = this.players.find(p => p && p.id === playerId);
        const judgmentCard = judgeCard || card;
        if (player && judgmentCard) {
            await this.showJudgmentAnimation(player, judgmentCard, resultCard);
        }
        this.updateUI();
    }

    handleRemoteJudgeResult(data) {
        console.log('[Game] handleRemoteJudgeResult:', data);
        const { playerId, judgeCard, resultCard, effective, result, judgeType } = data;
        const player = this.players.find(p => p && p.id === playerId);
        const finalCard = resultCard || judgeCard;
        
        if (player && finalCard) {
            const suitName = typeof finalCard.suit === 'object' ? finalCard.suit.name : (finalCard.suit || '');
            const suitColorName = (typeof finalCard.suit === 'object' ? finalCard.suit.color : null) === 'red' ? '红' : '黑';
            const rank = finalCard.rank || '';
            const cardName = finalCard.name || '';
            const suitIcon = this._getSuitIcon(suitName);
            const effectiveStr = effective === false || result === false ? '判定无效' : '判定生效';
            const judgeTypeName = judgeType || '判定';
            
            this.log(`${player.name} ${judgeTypeName}结果：${suitIcon}${rank}（${suitColorName}）【${cardName}】— ${effectiveStr}`, 'system');
            this.showTip(`${player.name} ${judgeTypeName}结果：${suitIcon}${rank}（${suitColorName}）【${cardName}】— ${effectiveStr}`);
        }
        
        this.updateUI();
    }

    showJudgmentAnimation(player, judgeCard, resultCard) {
        const card = resultCard || judgeCard;
        if (!card) return;
        return this.skillAnimationManager.playJudgeAnimation(player, card);
    }

    async handleRemoteResponse(data) {
        console.log('[Game] handleRemoteResponse:', data);
        const { playerId, response, cardId, card, responseType, useAs, convertedBy, effectiveCardName } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player && (responseType || response || card)) {
            const effectiveKey = useAs || card?.key;
            let responseCard = card || (cardId && player.handCards ? player.handCards.find(c => c.id === cardId) : null);
            if (responseCard && playerId !== this.localPlayerId) {
                if (useAs) {
                    const convertedType = ['sha', 'shan', 'tao', 'jiu', 'huosha', 'leisha', 'bing_sha'].includes(effectiveKey) ? 'basic' : 'trick';
                    responseCard = { ...responseCard, key: effectiveKey, name: effectiveCardName || effectiveKey, type: convertedType };
                }
                // Bug7 修复：await animateResponseCard 确保飞牌动画完成后再 updateUI
                //   原实现不 await，updateUI 在动画启动后立即调用，可能重新渲染玩家面板
                //   导致 card-animation-layer 中的飞牌元素被影响，动画不可见
                //   与 _onCardUsed await handleRemoteUseCard / _onDamage await handleRemoteDamage 模式一致
                await this.animateResponseCard(responseCard, player);
                if (typeof soundManager !== 'undefined') {
                    if (effectiveKey === 'sha' || ['huosha', 'leisha', 'bing_sha'].includes(effectiveKey)) {
                        soundManager.playSha();
                    } else if (effectiveKey === 'shan') {
                        soundManager.playShan();
                    } else if (effectiveKey === 'tao') {
                        soundManager.playTao();
                    }
                    if (['sha', 'shan', 'tao', 'huosha', 'leisha', 'bing_sha'].includes(effectiveKey)) {
                        soundManager.playCardVoice(effectiveKey);
                    }
                }
            }
        }
        this.updateUI();
    }

    async handleRemoteDiscard(data) {
        console.log('[Game] handleRemoteDiscard:', data);
        const { playerId, cards, count } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player) {
            // 将弃牌添加到本地弃牌堆
            if (cards && cards.length > 0 && this.deck && this.deck.discardPile) {
                for (const card of cards) {
                    const suitMap = {
                        spade: {name:'♠',symbol:'♠',color:'black'},
                        heart: {name:'♥',symbol:'♥',color:'red'},
                        club: {name:'♣',symbol:'♣',color:'black'},
                        diamond: {name:'♦',symbol:'♦',color:'red'}
                    };
                    let suit;
                    if (card.suit) {
                        if (typeof card.suit === 'string') {
                            suit = suitMap[card.suit] || {name: card.suit, symbol: card.suit, color: 'black'};
                        } else if (typeof card.suit === 'object') {
                            const suitKey = card.suit.name || card.suit.symbol || '';
                            const mapped = suitMap[suitKey];
                            if (mapped) {
                                suit = mapped;
                            } else {
                                const isRed = suitKey === '♥' || suitKey === '♦' || suitKey === 'heart' || suitKey === 'diamond' || card.suit.color === 'red';
                                suit = {name: suitKey, symbol: suitKey, color: isRed ? 'red' : 'black'};
                            }
                        } else {
                            suit = {name:'', symbol:'', color:'black'};
                        }
                    } else {
                        suit = {name:'', symbol:'', color:'black'};
                    }
                    this.deck.discardPile.push({
                        key: card.key,
                        name: card.name,
                        type: card.type,
                        suit: suit,
                        rank: card.rank,
                        color: suit.color
                    });
                }
            }
            if (playerId === this.localPlayerId || playerId === this.humanPlayer?.id) {
                this.discardCount = data.discardCount || (this.deck && this.deck.discardPile ? this.deck.discardPile.length : 0);
                this.updateUI();
                return;
            }
            const discardCards = cards || [];
            if (discardCards.length > 0) {
                const playerEl = this.getPlayerElement(player);
                if (playerEl) {
                    await this.animateCardsToDiscard(discardCards, playerEl);
                }
            }
        }
        if (data.discardCount !== undefined) {
            this.discardCount = data.discardCount;
        } else if (data.gameState && data.gameState.discardCount !== undefined) {
            this.discardCount = data.gameState.discardCount;
        }
        // 确保弃牌堆数量同步
        if (this.deck && this.deck.discardPile) {
            this.discardCount = this.deck.discardPile.length;
        }
        this.updateUI();
    }

    onTurnStart(data) {
        console.log('[Game] onTurnStart:', data);
        if (data.gameState) {
            this.syncGameState(data.gameState);
        }
        
        this.stopTurnTimer();
        
        for (const p of this.players) {
            // 修复（2026-07-14）：天义状态迁移到 markers.tianyi，清理改为 delete 命名空间
            if (p.markers) delete p.markers.tianyi;
            p.shaCount = 0;
        }
        const currentPlayer = this.players[this.currentPlayerIndex];
        if (currentPlayer) {
            currentPlayer.resetTurnLimits();
        }
        
        if (this.isLocalPlayerTurn()) {
            this.waitingForRemote = false;
            if (currentPlayer) {
                // 在线模式：由服务端在真正进入出牌阶段后下发倒计时，避免判定/摸牌/动画占用出牌时间
                if (!this.isOnlineMode) this.startTurnTimer();
                else this.resetTurnTimerDisplay();
                this.log(`=== ${currentPlayer.name} 的回合 ===`, 'system');
                this.showPhase('start', currentPlayer);
            }
        } else {
            this.waitingForRemote = true;
            if (currentPlayer) {
                this.log(`等待 ${currentPlayer.name} 操作...`, 'system');
            }
        }
        
        this.updateUI();
    }

    onTurnEnd(data) {
        console.log('[Game] onTurnEnd:', data);
        if (data.gameState) {
            this.syncGameState(data.gameState);
        }
        
        this.stopTurnTimer();
        // 出牌阶段倒计时同时停止（共用圆形倒计时 UI）
        if (this.onlineUI && typeof this.onlineUI.stopResponseTimer === 'function') {
            this.onlineUI.stopResponseTimer();
        }
        if (this.isOnlineMode) {
            const endingPlayerId = data.playerId;
            if (endingPlayerId !== this.localPlayerId) {
                this.waitingForRemote = true;
            }
            // 本地玩家回合结束时，等待指示器保持当前状态直到下一个 turn_start
        }
        
        this.updateUI();
    }

    onPhaseChange(data) {
        console.log('[Game] onPhaseChange:', data);
        if (data.gameState) {
            this.syncGameState(data.gameState);
        }
        this.phase = data.phase || this.phase;
        // 联机模式：离开出牌阶段即停止倒计时（服务端同时会清理出牌阶段超时）
        if (this.isOnlineMode && this.phase !== 'play') {
            this.stopTurnTimer();
            if (this.onlineUI && typeof this.onlineUI.stopResponseTimer === 'function') {
                this.onlineUI.stopResponseTimer();
            }
        }
        this.updateUI();
    }

    syncGameState(gameState) {
        if (!gameState) return;
        
        if (gameState.gameState !== undefined) {
            this.gameState = gameState.gameState;
        }
        if (gameState.currentPlayerId !== undefined) {
            this.currentPlayerIndex = this.players.findIndex(p => p && p.id === gameState.currentPlayerId);
            if (this.currentPlayerIndex === -1) this.currentPlayerIndex = 0;
        } else if (gameState.currentPlayerIndex !== undefined && !this.isOnlineMode) {
            this.currentPlayerIndex = gameState.currentPlayerIndex;
        }
        if (gameState.phase !== undefined) {
            this.phase = gameState.phase;
        }
        if (gameState.turnCount !== undefined) {
            this.turnCount = gameState.turnCount;
        }
        if (gameState.roundStartIndex !== undefined) {
            this.roundStartIndex = gameState.roundStartIndex;
        }
        if (gameState.deckCount !== undefined) {
            if (this.deck) {
                this.deck.deckCount = gameState.deckCount;
            }
            this.deckCount = gameState.deckCount;
        }
        if (gameState.discardCount !== undefined) {
            if (this.deck) {
                this.deck.discardCount = gameState.discardCount;
            }
            this.discardCount = gameState.discardCount;
        }
        // 联机模式同步弃牌堆内容
        if (gameState.discardPile && Array.isArray(gameState.discardPile) && this.deck) {
            if (!this.deck.discardPile) this.deck.discardPile = [];
            // 仅在数量不同时更新，避免频繁重建
            if (this.deck.discardPile.length !== gameState.discardPile.length) {
                this.deck.discardPile = gameState.discardPile.map(c => {
                    const suitMap = {
                        spade: {name:'♠',symbol:'♠',color:'black'},
                        heart: {name:'♥',symbol:'♥',color:'red'},
                        club: {name:'♣',symbol:'♣',color:'black'},
                        diamond: {name:'♦',symbol:'♦',color:'red'}
                    };
                    let suit;
                    if (c.suit) {
                        if (typeof c.suit === 'string') {
                            suit = suitMap[c.suit] || {name: c.suit, symbol: c.suit, color: (c.suit === 'heart' || c.suit === 'diamond') ? 'red' : 'black'};
                        } else if (typeof c.suit === 'object') {
                            const suitKey = c.suit.name || c.suit.symbol || '';
                            const mapped = suitMap[suitKey];
                            if (mapped) {
                                suit = mapped;
                            } else {
                                const isRed = suitKey === '♥' || suitKey === '♦' || suitKey === 'heart' || suitKey === 'diamond' || c.suit.color === 'red';
                                suit = {name: suitKey, symbol: suitKey, color: isRed ? 'red' : 'black'};
                            }
                        } else {
                            suit = {name:'', symbol:'', color:'black'};
                        }
                    } else {
                        suit = {name:'', symbol:'', color:'black'};
                    }
                    return {
                        key: c.key,
                        name: c.name,
                        type: c.type,
                        suit: suit,
                        rank: c.rank,
                        color: suit.color
                    };
                });
            }
        }
        if (gameState.gameLog && Array.isArray(gameState.gameLog)) {
            // Merge server logs with local logs, avoiding duplicates
            const localTimestamps = new Set(this.gameLog?.map(l => l.timestamp) || []);
            const newLogs = gameState.gameLog.filter(l => !localTimestamps.has(l.timestamp));
            if (newLogs.length > 0) {
                this.gameLog = [...(this.gameLog || []), ...newLogs];
            }
        }
    }

    resolveRemoteAction(playerId, actionType, result) {
        const key = `${playerId}_${actionType}`;
        const resolver = this.remoteActionResolvers.get(key);
        if (resolver) {
            this.remoteActionResolvers.delete(key);
            this.waitingForRemote = this.remoteActionResolvers.size > 0;
            resolver(result);
            this.updateUI();
        }
    }

    isLocalPlayerTurn() {
        if (!this.isOnlineMode) return true;
        const currentPlayer = this.players[this.currentPlayerIndex];
        return currentPlayer && currentPlayer.id === this.localPlayerId;
    }

    canPerformAction(actionType) {
        if (!this.isOnlineMode) return true;
        if (!this.isLocalPlayerTurn()) return false;

        const currentPlayer = this.players[this.currentPlayerIndex];
        if (!currentPlayer || currentPlayer.isDead) return false;

        switch (actionType) {
            case 'selectCard':
            case 'selectTarget':
            case 'confirmAction':
                return this.phase === 'play' || this.phase === 'discard';
            case 'activateSkill':
                return this.phase === 'play';
            case 'endTurn':
                return this.phase === 'play' || this.phase === 'discard';
            case 'respond':
                return true;
            default:
                return true;
        }
    }

    /**
     * 判断当前是否处于"手牌框选牌/响应流程"中
     * 覆盖两个统一入口：
     *   - askForResponseHandSelect（响应选牌，如 sha/shan/tao/wuxie）→ 设置 _responseHandSelect
     *   - askForHandSelect（通用选牌，如 鬼道/制衡/悲歌弃牌）→ 进入 handAreaModeManager 选牌模式
     * 用于在线模式下判断是否豁免 canPerformAction 回合检查（回合外响应场景）
     * 提取为公共辅助函数避免散落判断（符合"提取公共辅助函数"原则）
     */
    _isInHandAreaResponseFlow() {
        return !!(this._responseHandSelect ||
            (this.handAreaModeManager && this.handAreaModeManager.isSelectMode()));
    }

    isSkillOnCooldown(player, skill) {
        if (!skill || !skill.limit) return false;
        
        const skillType = skill.type;
        
        if (skillType === 'limited') {
            return skill.used >= skill.limit;
        }
        
        return skill.used >= skill.limit;
    }

    showOnlineModePanel() {
        document.getElementById('mode-select').style.display = 'none';
        document.getElementById('online-mode-panel').style.display = 'flex';
        this.updateOnlineStatus();
        if (this.onlineProxy?.isConnected()) {
            this.refreshRoomList();
        }
    }

    hideOnlineModePanel() {
        document.getElementById('online-mode-panel').style.display = 'none';
        document.getElementById('online-room-panel').style.display = 'none';
        document.getElementById('mode-select').style.display = 'flex';
    }

    onServerConnected(data) {
        console.log('[Game] Server connected:', data);
        this.updateOnlineStatus();
        if (this.showTip) {
            this.showTip('已连接到服务器');
        }
    }

    onServerDisconnected(data) {
        console.log('[Game] Server disconnected:', data);
        this.updateOnlineStatus();
        if (this.showTip) {
            this.showTip('已断开服务器连接');
        }
    }

    updateOnlineStatus() {
        const statusIndicator = document.getElementById('server-status-indicator');
        const statusText = document.getElementById('server-status-text');
        const serverUrlDisplay = document.getElementById('server-url-display');
        const statusDot = document.querySelector('.status-dot');
        const btnCreate = document.getElementById('btn-create-room');
        const btnJoin = document.getElementById('btn-join-room');

        if (this.onlineProxy?.isConnected()) {
            statusIndicator?.classList.add('connected');
            statusText.textContent = '已连接';
            statusDot?.classList.add('connected');
            statusDot?.classList.remove('disconnected');
            btnCreate.disabled = false;
            btnJoin.disabled = false;
            if (serverUrlDisplay) {
                const url = this.getServerUrl();
                serverUrlDisplay.textContent = url.replace('http://', '').replace('https://', '');
            }
        } else {
            statusIndicator?.classList.remove('connected');
            statusText.textContent = '未连接';
            statusDot?.classList.remove('connected');
            statusDot?.classList.add('disconnected');
            btnCreate.disabled = true;
            btnJoin.disabled = true;
            if (serverUrlDisplay) {
                const url = this.getServerUrl();
                serverUrlDisplay.textContent = url.replace('http://', '').replace('https://', '');
            }
        }
    }

    getServerUrl() {
        const currentOrigin = window.location.origin;
        if (currentOrigin.startsWith('file://') || currentOrigin === 'null' || currentOrigin.includes('localhost') || currentOrigin.includes('127.0.0.1')) {
            return 'http://localhost:3000';
        }
        // 远程/局域网访问：服务端与页面同源部署，端口跟随实际访问地址（含 HTTPS 反代场景）
        return currentOrigin;
    }

    async refreshRoomList() {
        try {
            const response = await fetch(`${this.getServerUrl()}/api/rooms`);
            const data = await response.json();
            const roomList = document.getElementById('room-list');
            const roomListEmpty = document.getElementById('room-list-empty');
            const roomListArea = document.getElementById('online-room-list-area');
            const roomCountBadge = document.getElementById('room-count-badge');
            const quickStartHint = document.getElementById('quick-start-hint');

            const roomCount = data.rooms ? data.rooms.length : 0;
            if (roomCountBadge) {
                roomCountBadge.textContent = roomCount;
            }

            if (data.rooms && data.rooms.length > 0) {
                roomListArea.style.display = 'block';
                roomListEmpty.style.display = 'none';
                quickStartHint.style.display = 'none';
                roomList.innerHTML = data.rooms.map(room => {
                    const modeName = this.getGameModeName(room.options?.gameMode || 'free');
                    const isFull = (room.playerCount || 0) >= (room.maxPlayers || 8);
                    return `
                        <div class="room-item ${isFull ? 'room-full' : ''}" onclick="game.quickJoinRoom('${room.id}')">
                            <div class="room-info">
                                <div class="room-name">
                                    ${room.hostName || '房主'}的房间
                                    ${room.options?.password ? '🔒' : ''}
                                </div>
                                <div class="room-players">
                                    <span class="player-icon">👥</span>
                                    ${room.playerCount || 0}/${room.maxPlayers || 8} 人
                                    ${isFull ? '<span class="full-tag">已满</span>' : ''}
                                </div>
                                <div class="room-mode-tag">${modeName}</div>
                            </div>
                            <button class="room-join-btn" ${isFull ? 'disabled' : ''}>
                                ${isFull ? '已满' : '加入'}
                            </button>
                        </div>
                    `;
                }).join('');
            } else {
                roomListArea.style.display = 'block';
                roomListEmpty.style.display = 'block';
                quickStartHint.style.display = 'flex';
                roomList.innerHTML = '';
            }
        } catch (error) {
            console.error('获取房间列表失败:', error);
        }
    }

    getGameModeName(mode) {
        const modeNames = {
            'free': '⚔️ 混战',
            '2v2': '👥 2V2',
            'identity': '🎭 身份'
        };
        return modeNames[mode] || mode;
    }

    getGameModeDetails(mode, playerCount) {
        const modeDetails = {
            'free': `${playerCount}人自由对战`,
            '2v2': '4人双队伍对抗',
            'identity': `${playerCount}人身份游戏`
        };
        return modeDetails[mode] || `${playerCount}人游戏`;
    }

    quickJoinRoom(roomId) {
        document.getElementById('join-room-code').value = roomId;
        this.showJoinRoomDialog();
    }

    showCreateRoomDialog() {
        // 每次打开重置为默认值：上次创建的选项不应残留
        // （否则离开 2V2 房后再次打开，模式下拉仍停在 2V2，用户以为创建混战房实际创建的是 2V2 房）
        document.getElementById('create-room-mode').value = 'free';
        document.getElementById('create-room-max-players').value = '5';
        document.getElementById('create-player-count-display').textContent = '5';
        document.getElementById('create-room-hero-count').value = '6';
        document.getElementById('create-hero-count-display').textContent = '6';
        document.getElementById('create-room-hero-mode').value = 'single';
        const passwordInput = document.getElementById('create-room-password');
        if (passwordInput) passwordInput.value = '';
        this.onCreateRoomModeChange();
        document.getElementById('create-room-dialog').style.display = 'flex';
        this.validateHeroSelection();
    }

    closeCreateRoomDialog() {
        document.getElementById('create-room-dialog').style.display = 'none';
    }

    onCreateRoomModeChange() {
        const mode = document.getElementById('create-room-mode').value;
        const playerCountGroup = document.getElementById('create-room-player-count-group');
        const maxPlayersSelect = document.getElementById('create-room-max-players');

        if (mode === '2v2') {
            maxPlayersSelect.value = '4';
            playerCountGroup.style.display = 'none';
        } else {
            playerCountGroup.style.display = 'block';
        }
    }

    async confirmCreateRoom() {
        console.log('[Game] confirmCreateRoom called');
        
        // 验证武将数量限制
        if (!this.validateHeroSelection()) {
            console.log('[Game] Hero selection validation failed');
            this.showTip('可选武将数 × 玩家人数不能超过总武将数（36）！');
            this.log('创建房间失败：武将数量验证失败', 'system');
            return;
        }
        
        if (this._isCreatingRoom) {
            console.log('[Game] Already creating room, returning');
            this.showTip('正在创建房间，请稍候...');
            return;
        }

        if (this.isOnlineMode && this.roomId) {
            console.log('[Game] Already in room:', this.roomId);
            this.showTip('你已经在房间中了');
            return;
        }

        this._isCreatingRoom = true;
        console.log('[Game] Starting room creation, _isCreatingRoom = true');

        try {
            const mode = document.getElementById('create-room-mode').value;
            const playerCount = parseInt(document.getElementById('create-room-max-players').value);
            const password = document.getElementById('create-room-password').value;
            const heroSelectCount = parseInt(document.getElementById('create-room-hero-count').value);
            const heroMode = document.getElementById('create-room-hero-mode').value;

            const options = {
                gameMode: mode,
                playerCount: playerCount,
                maxPlayers: playerCount,
                heroSelectCount: heroSelectCount
            };

            // 处理武将模式
            if (heroMode === 'dual-mingzhu') {
                options.isDualHeroMode = true;
                options.dualHeroSubMode = 'mingzhu';
            } else if (heroMode === 'dual-an') {
                options.isDualHeroMode = true;
                options.dualHeroSubMode = 'an';
            } else {
                options.isDualHeroMode = false;
                options.dualHeroSubMode = null;
            }

            if (password) {
                options.password = password;
            }

            console.log('[Game] Creating room with options:', options);

            const result = await this.onlineProxy?.createRoom(options);

            console.log('[Game] Room creation result:', result);

            if (result.success) {
                console.log('[Game] Room created successfully, room ID:', result.room?.id);
                this.closeCreateRoomDialog();
                if (result.room) {
                    this.showOnlineRoomPanel(result.room);
                } else if (result.existingRoomId) {
                    this.log('你已经在房间中', 'system');
                    this.showTip('你已经在房间中');
                    return;
                }
                this.log('房间创建成功', 'system');
                this.showTip('房间创建成功!');
            } else {
                console.log('[Game] Room creation failed:', result.message);
                this.showTip(result.message || '创建房间失败');
                this.log(result.message || '创建房间失败', 'system');
            }
        } catch (error) {
            console.error('[Game] Room creation error:', error);
            console.error('[Game] Error stack:', error.stack);
            const errorMessage = error.message || '创建房间失败';
            this.showTip(errorMessage);
            this.log('创建房间失败: ' + errorMessage, 'system');
        } finally {
            this._isCreatingRoom = false;
            console.log('[Game] Room creation finished, _isCreatingRoom = false');
        }
    }

    showJoinRoomDialog() {
        document.getElementById('join-room-dialog').style.display = 'flex';
    }

    closeJoinRoomDialog() {
        document.getElementById('join-room-dialog').style.display = 'none';
    }

    async confirmJoinRoom() {
        console.log('[Game] confirmJoinRoom called');
        
        const roomCode = document.getElementById('join-room-code').value.trim().toUpperCase();
        const password = document.getElementById('join-room-password').value;

        if (!roomCode) {
            console.log('[Game] Room code is empty');
            this.showTip('请输入房间号');
            this.log('请输入房间号', 'system');
            return;
        }

        console.log('[Game] Joining room:', roomCode);

        try {
            const result = await this.onlineProxy?.joinRoom(roomCode, password);
            console.log('[Game] Join room result:', result);
            
            if (result.success) {
                console.log('[Game] Successfully joined room:', result.room?.id);
                this.closeJoinRoomDialog();
                this.showOnlineRoomPanel(result.room);
                this.log('加入房间成功', 'system');
                this.showTip('加入房间成功!');
            } else {
                console.log('[Game] Failed to join room:', result.message);
                this.showTip(result.message || '加入房间失败');
                this.log(result.message || '加入房间失败', 'system');
            }
        } catch (error) {
            console.error('[Game] Join room error:', error);
            this.showTip(error.message || '加入房间失败');
            this.log('加入房间失败: ' + error.message, 'system');
        }
    }

    async leaveOnlineRoom() {
        console.log('[Game] leaveOnlineRoom called');
        
        try {
            const result = await this.onlineProxy?.leaveRoom();
            console.log('[Game] Leave room result:', result);
            
            document.getElementById('online-room-panel').style.display = 'none';
            document.getElementById('online-mode-panel').style.display = 'flex';
            this.updateOnlineStatus();
            this.log('已离开房间', 'system');
            this.showTip('已离开房间');
        } catch (error) {
            console.error('[Game] Leave room error:', error);
            this.showTip(error.message || '离开房间失败');
            this.log('离开房间失败: ' + error.message, 'system');
        }
    }

    showOnlineRoomPanel(room) {
        document.getElementById('online-mode-panel').style.display = 'none';
        document.getElementById('online-room-panel').style.display = 'flex';
        document.getElementById('online-room-id').textContent = room.id;
        document.getElementById('share-room-code').textContent = room.id;
        document.getElementById('room-player-count').textContent = room.playerCount;
        document.getElementById('room-max-players').textContent = room.targetPlayerCount || room.maxPlayers;

        // 更新游戏模式显示
        const gameMode = room.options?.gameMode || 'free';
        const targetPlayerCount = room.targetPlayerCount || room.maxPlayers || 8;
        document.getElementById('room-mode-display').textContent = this.getGameModeName(gameMode);
        document.getElementById('room-mode-details').textContent = this.getGameModeDetails(gameMode, targetPlayerCount);

        const hostBadge = document.getElementById('room-host-badge');
        const readyArea = document.getElementById('online-ready-area');
        const startBtn = document.getElementById('btn-start-game');

        if (this.onlineProxy?.isHostPlayer()) {
            hostBadge.style.display = 'block';
            readyArea.style.display = 'flex';
            startBtn.style.display = 'flex';
        } else {
            hostBadge.style.display = 'none';
            readyArea.style.display = 'flex';
            startBtn.style.display = 'none';
        }

        this.updateOnlinePlayerList(room.players);
    }

    updateOnlinePlayerList(players) {
        const playerList = document.getElementById('online-player-list');
        if (!playerList) return;

        playerList.innerHTML = (players || []).map(player => {
            const isHost = player.id === this.onlineProxy?.getRoomId()?.hostId;
            const isMe = player.id === this.onlineProxy?.getPlayerId();
            const status = player.isReady ? 'ready' : 'waiting';
            const statusText = player.isReady ? '已准备' : '等待中';
            const hostText = isHost ? ' | 房主' : '';

            return `
                <div class="online-player-item">
                    <div class="player-avatar">${player.heroKey ? '🎭' : '👤'}</div>
                    <div class="player-info">
                        <div class="player-name">${player.name || '玩家'}${isMe ? ' (我)' : ''}</div>
                        <div class="player-status ${status}">${statusText}${hostText}</div>
                    </div>
                </div>
            `;
        }).join('');

        document.getElementById('room-player-count').textContent = players?.length || 0;
    }

    async toggleOnlineReady() {
        try {
            const isReady = await this.onlineProxy?.setReady(true);
            const readyBtn = document.getElementById('btn-ready');
            const readyText = readyBtn?.querySelector('.ready-text');

            if (isReady) {
                readyBtn?.classList.add('ready');
                if (readyText) readyText.textContent = '已准备';
            }
        } catch (error) {
            this.log('准备失败: ' + error.message, 'system');
        }
    }

    async startOnlineGame(heroSelectMode = 'random') {
        try {
            if (this.onlineProxy?.isHostPlayer()) {
                try {
                    await this.onlineProxy?.setReady(true);
                } catch (e) {
                    console.log('[Game] Auto-ready host:', e.message);
                }
            }
            await this.onlineProxy?.startGame(heroSelectMode);
        } catch (error) {
            this.log('开始游戏失败: ' + error.message, 'system');
        }
    }

    onRoomCreated(data) {
        console.log('[Game] Room created:', data);
        if (data.room) {
            this.showOnlineRoomPanel(data.room);
            if (this.showTip) {
                this.showTip('房间创建成功');
            }
        }
    }

    onRoomJoined(data) {
        console.log('[Game] Room joined:', data);
        if (data.room) {
            this.showOnlineRoomPanel(data.room);
            if (this.showTip) {
                this.showTip('成功加入房间');
            }
        }
    }

    onRoomLeft(data) {
        console.log('[Game] Room left:', data);
        this.hideOnlineModePanel();
        if (this.showTip) {
            if (data.reason === 'kicked') {
                this.showTip('你被房主踢出了房间');
            } else {
                this.showTip('已离开房间');
            }
        }
    }

    onPlayerJoined(data) {
        console.log('[Game] Player joined:', data);
        if (data.room) {
            this.updateOnlinePlayerList(data.room.players);
            document.getElementById('room-player-count').textContent = data.room.playerCount;
            if (this.showTip) {
                this.showTip(`${data.player?.name || '玩家'} 加入了房间`);
            }
        }
    }

    onPlayerLeft(data) {
        console.log('[Game] Player left:', data);
        if (data.room) {
            this.updateOnlinePlayerList(data.room.players);
            document.getElementById('room-player-count').textContent = data.room.playerCount;
            
            if (data.kicked && this.showTip) {
                this.showTip('有玩家被踢出了房间');
            }
        }
    }

    onPlayerReady(data) {
        console.log('[Game] Player ready:', data);
        if (data.room) {
            this.updateOnlinePlayerList(data.room.players);
        }
    }

    onRoomUpdate(data) {
        console.log('[Game] Room update:', data);
        if (data.room) {
            this.updateOnlinePlayerList(data.room.players);
            document.getElementById('room-player-count').textContent = data.room.playerCount;
            
            // 更新游戏模式显示
            const gameMode = data.room.options?.gameMode || 'free';
            const targetPlayerCount = data.room.targetPlayerCount || data.room.maxPlayers || 8;
            const modeDisplay = document.getElementById('room-mode-display');
            const modeDetails = document.getElementById('room-mode-details');
            if (modeDisplay) {
                modeDisplay.textContent = this.getGameModeName(gameMode);
            }
            if (modeDetails) {
                modeDetails.textContent = this.getGameModeDetails(gameMode, targetPlayerCount);
            }
        }
    }

    onHostTransfer(data) {
        console.log('[Game] Host transferred:', data);
        if (data.newHostId === this.onlineProxy?.getPlayerId()) {
            const hostBadge = document.getElementById('room-host-badge');
            const startBtn = document.getElementById('btn-start-game');
            if (hostBadge) hostBadge.style.display = 'block';
            if (startBtn) startBtn.style.display = 'flex';
            if (this.showTip) {
                this.showTip('你成为了新的房主');
            }
        }
    }

    handlePlayerDisconnect(data) {
        console.log('[Game] Player disconnected:', data);
        if (data.room) {
            this.updateOnlinePlayerList(data.room.players);
            document.getElementById('room-player-count').textContent = data.room.playerCount;
            if (this.showTip) {
                this.showTip('有玩家断开连接');
            }
        }
    }

    handleOnlineHeroSelectStart(data) {
        console.log('[Game] Hero select started:', data);
        const localPlayerData = data.players.find(p => p.id === this.localPlayerId);
        this.heroSelectCandidates = localPlayerData?.candidates || [];
        this.playerIdentity = localPlayerData?.identity || null;
        this.playerTeam = localPlayerData?.team || null;
        this.heroSelectMode = data.mode;
        this.onlinePlayers = data.players;
        
        if (data.gameMode) {
            this.gameMode = data.gameMode;
        }
        if (data.heroSelectCount) {
            this.heroSelectCount = data.heroSelectCount;
        }
        if (data.isDualHeroMode !== undefined) {
            this.isDualHeroMode = data.isDualHeroMode;
        }
        if (data.dualHeroSubMode) {
            this.dualHeroSubMode = data.dualHeroSubMode;
        }
        if (data.heroesPerPlayer) {
            this.heroesPerPlayer = data.heroesPerPlayer;
        }
        
        this.showOnlineHeroSelectScreen();
    }

    showOnlineHeroSelectScreen() {
        console.log('[Game.showOnlineHeroSelectScreen] Called with heroSelectCandidates:', this.heroSelectCandidates, 'isDualHeroMode:', this.isDualHeroMode);

        const startScreen = document.getElementById('start-screen');
        const gameContainer = document.getElementById('game-container');
        if (startScreen) startScreen.style.display = 'none';
        if (gameContainer) gameContainer.style.display = 'flex';
        
        const identityNames = {
            lord: { name: '主公', color: '#ff6b6b' },
            loyalist: { name: '忠臣', color: '#4ecdc4' },
            rebel: { name: '反贼', color: '#ffe66d' },
            traitor: { name: '内奸', color: '#c44dff' }
        };
        
        const identityReveal = document.getElementById('random-identity-reveal');
        let revealHTML = '';
        
        if (this.gameMode === 'identity' && this.playerIdentity) {
            const identityInfo = identityNames[this.playerIdentity];
            revealHTML = `
                <span style="color: #ccc;">你的身份是</span>
                <span style="font-size: 20px; font-weight: bold; color: ${identityInfo.color}; text-shadow: 1px 1px 3px rgba(0,0,0,0.5); margin-left: 8px;">${identityInfo.name}</span>
            `;
        } else if (this.gameMode === '2v2') {
            if (this.isDualHeroMode && this.dualHeroSubMode === 'an') {
                revealHTML = `
                    <span style="color: #9b59b6; font-weight: bold;">暗双将模式</span>
                    <span style="color: #ccc; margin-left: 8px;">队伍待定</span>
                    <span style="color: #888; font-size: 12px; margin-left: 8px;">亮将后根据势力动态分队</span>
                `;
            } else if (this.playerTeam) {
                const teamColor = this.playerTeam === 'blue' ? '#3498db' : '#e74c3c';
                const teamName = this.playerTeam === 'blue' ? '蓝队' : '红队';
                const teammate = this.onlinePlayers?.find(p => p.team === this.playerTeam && p.id !== this.localPlayerId);
                revealHTML = `
                    <span style="color: #ccc;">你的队伍</span>
                    <span style="font-size: 20px; font-weight: bold; color: ${teamColor}; text-shadow: 1px 1px 3px rgba(0,0,0,0.5); margin-left: 8px;">${teamName}</span>
                    ${teammate ? `<span style="color: #aaa; margin-left: 8px;">队友: ${teammate.name}</span>` : ''}
                `;
            }
        } else {
            revealHTML = '<span style="color: #aaa;">混战模式</span>';
        }
        
        identityReveal.innerHTML = revealHTML;
        
        const modeTitles = {
            'free': '混战模式',
            '2v2': '2V2模式',
            'identity': '身份模式'
        };
        
        const heroesToSelect = this.isDualHeroMode ? 2 : 1;
        this.onlineHeroSelectStep = 0;
        this.onlineSelectedHeroes = [];
        
        const subModeLabel = this.isDualHeroMode ? 
            (this.dualHeroSubMode === 'an' ? '（暗双将）' : this.dualHeroSubMode === 'mingzhu' ? '（明主双将）' : '（双武将）') : '';
        
        document.getElementById('random-select-title').textContent = `联机${modeTitles[this.gameMode] || '模式'}${subModeLabel} - 选择武将`;
        document.getElementById('random-select-hint').textContent = `请从以下${this.heroSelectCandidates.length}名随机武将中选择${heroesToSelect}名：`;
        document.getElementById('random-selected-label').textContent = this.isDualHeroMode ? '已选择武将' : '已选择武将';
        
        this.randomHeroOptions = [...this.heroSelectCandidates];
        this.selectedHero = null;
        
        console.log('[Game.showOnlineHeroSelectScreen] Calling renderRandomHeroGrid()...');
        this.renderRandomHeroGrid();
        console.log('[Game.showOnlineHeroSelectScreen] renderRandomHeroGrid() done');
        
        const confirmBtn = document.getElementById('random-hero-confirm-btn');
        confirmBtn.onclick = () => this.confirmOnlineHeroSelection();
        confirmBtn.textContent = this.isDualHeroMode ? '确认选择' : '确认选择';
        
        console.log('[Game.showOnlineHeroSelectScreen] Setting display: flex on random-hero-select-screen...');
        const screen = document.getElementById('random-hero-select-screen');
        screen.style.display = 'flex';
        console.log('[Game.showOnlineHeroSelectScreen] screen.style.display:', screen.style.display);
        
        document.getElementById('random-selected-hero-info').style.display = 'none';
        confirmBtn.style.opacity = '0.5';
        confirmBtn.style.pointerEvents = 'none';
    }

    confirmOnlineHeroSelection() {
        if (this.isDualHeroMode) {
            this.confirmOnlineDualHeroSelection();
            return;
        }
        
        if (!this.selectedHero) {
            this.log('请先选择一个武将', 'system');
            return;
        }
        
        this.onlineProxy?.selectHero(this.selectedHero);
        
        document.getElementById('random-hero-select-screen').style.display = 'none';
        document.getElementById('waiting-hero-select').style.display = 'flex';
    }

    confirmOnlineDualHeroSelection() {
        if (this.onlineSelectedHeroes.length === 0) {
            this.showTip('请先选择武将！');
            return;
        }
        
        if (this.onlineSelectedHeroes.length < 2) {
            this.showTip('请选择2名武将！');
            return;
        }
        
        document.getElementById('random-hero-select-screen').style.display = 'none';
        document.getElementById('waiting-hero-select').style.display = 'flex';
        
        const sendHeroSelections = async () => {
            for (const heroKey of this.onlineSelectedHeroes) {
                try {
                    await this.onlineProxy?.selectHero(heroKey);
                    await new Promise(resolve => setTimeout(resolve, 300));
                } catch (e) {
                    console.error('[confirmOnlineDualHeroSelection] Error selecting hero:', heroKey, e);
                }
            }
        };
        
        sendHeroSelections();
    }

    handleOnlineHeroSelected(data) {
        console.log('[Game] Hero selected:', data);
    }

    handleOnlineHeroSelectComplete(data) {
        console.log('[Game] Hero select complete:', data);
        this.log('所有玩家已完成选将，游戏即将开始', 'system');

        if (document.getElementById('waiting-hero-select')) {
            document.getElementById('waiting-hero-select').style.display = 'none';
        }
        if (document.getElementById('random-hero-select-screen')) {
            document.getElementById('random-hero-select-screen').style.display = 'none';
        }

        const startScreen = document.getElementById('start-screen');
        const gameContainer = document.getElementById('game-container');
        if (startScreen) {
            startScreen.style.display = 'none';
        }
        if (gameContainer) {
            gameContainer.style.display = 'flex';
        }

        if (!this.deck) {
            this.deck = new Deck(this);
        }

        if (data && data.gameState) {
            console.log('[Game] Syncing game state from hero_select_complete');
            console.log('[Game] gameState.players count:', data.gameState.players ? data.gameState.players.length : 0);
            if (data.gameState.players) {
                for (const ps of data.gameState.players) {
                    console.log(`[Game] Server player: id=${ps.id}, name=${ps.name}, hp=${ps.hp}, maxHp=${ps.maxHp}, isDualHeroMode=${ps.isDualHeroMode}, dualHeroSubMode=${ps.dualHeroSubMode}, heroKeys=${ps.heroKeys}`);
                }
            }

            if (data.gameState.players) {
                this.syncPlayersFromOnlineState(data.gameState.players);
            }

            console.log('[Game] After syncPlayersFromOnlineState:');
            for (const p of this.players) {
                console.log(`[Game] Local player: id=${p.id}, name=${p.name}, hp=${p.hp}, maxHp=${p.maxHp}, isDualHeroMode=${p.isDualHeroMode}, dualHeroSubMode=${p.dualHeroSubMode}`);
            }

            this.syncGameState(data.gameState);

            this.gameState = 'playing';

            this.setupPlayerPositions(this.players.length);
        }

        this._forceRefreshAllPlayerPanels();

        this.updateUI();

        // 2V2 常规模式：选将完成、牌桌就绪后播放组队动画
        if (this.gameMode === '2v2') {
            const teams = this.getTeamFormationTeams();
            if (teams.blue.length && teams.red.length) {
                this.playTeamFormationAnimation(teams);
            }
        }
    }

    onGameError(data) {
        const message = data.message || data.code || '未知错误';
        this.log('游戏错误: ' + message, 'system');
        
        if (data.code === 'SKILL_LIMIT' && this.currentPlayer && this._lastUsedSkill) {
            const skill = this.currentPlayer.skills.find(s => s.name === this._lastUsedSkill);
            if (skill && skill.used > 0) {
                skill.used--;
            }
            this._lastUsedSkill = null;
        }
    }

    onActionResult(data) {
        if (data.success) return;

        const errorMsg = data.error || '操作失败';
        this.log('操作失败: ' + errorMsg, 'system');

        if (this._pendingOptimisticUpdate && this._pendingOptimisticUpdate.originalHand) {
            const player = this.humanPlayer;
            if (player) {
                player.hand = [...this._pendingOptimisticUpdate.originalHand];
                player.handCards = player.hand;
                player.handCardCount = player.hand.length;
            }
            this._pendingOptimisticUpdate = null;
        }

        // P45 修复：技能发动失败时回滚 skill.used 乐观更新
        // broadcastAction 对 skill.limit 技能递增 skill.used 并设置 _lastUsedSkill
        // 服务端 activateSkill 返回 { success: false } 时（如玩家取消、超时、未选牌），
        // 通过 action_result 通知客户端，此处回滚乐观更新
        if (this._lastUsedSkill && this.currentPlayer) {
            const skill = this.currentPlayer.skills.find(s => s.name === this._lastUsedSkill);
            if (skill && skill.used > 0) {
                skill.used--;
            }
            this._lastUsedSkill = null;
        }

        this._isProcessing = false;
        this.updateUI();
    }

    syncPlayersFromOnlineState(serverPlayers) {
        console.log('[Game] syncPlayersFromOnlineState called with:', serverPlayers);
        
        // First pass: update existing players and track their order
        const playerOrder = [];
        
        for (const playerState of serverPlayers) {
            let player = this.players.find(p => p && p.id === playerState.id);
            
            const heroKey = playerState.heroKey || playerState.heroKeys?.[0];
            
            if (!player) {
                const isDualHero = !!(playerState.isDualHeroMode && playerState.heroKeys && playerState.heroKeys.length >= 2);
                const heroKeysForInit = isDualHero ? playerState.heroKeys : heroKey;
                const dualSubMode = playerState.dualHeroSubMode || null;
                player = new Player(
                    playerState.id,
                    heroKeysForInit,
                    !!(playerState.isAI),
                    isDualHero,
                    playerState.name || null,
                    dualSubMode
                );
                console.log(`[syncPlayersFromOnlineState] Created new Player: id=${player.id}, name=${player.name}, hp=${player.hp}, maxHp=${player.maxHp}, isDualHeroMode=${player.isDualHeroMode}, dualHeroSubMode=${player.dualHeroSubMode}`);
            }
            
            playerOrder.push(player);
            
            if (playerState.hp !== undefined) {
                player.hp = playerState.hp;
            }
            if (playerState.maxHp !== undefined) {
                player.maxHp = playerState.maxHp;
            }
            player.isDead = playerState.isDead;
            player.role = playerState.role;
            player.team = playerState.team;
            
            if (playerState.name && playerState.name !== player.name) {
                player.customName = playerState.name;
            }
            
            if (playerState.isDualHeroMode && playerState.dualHeroSubMode === 'an' && (!playerState.heroKeys || playerState.heroKeys.length === 0)) {
                player.isDualHeroMode = true;
                player.dualHeroSubMode = 'an';
                player.heroes = [
                    { key: null, data: null, status: 'hidden', slot: 'primary' },
                    { key: null, data: null, status: 'hidden', slot: 'secondary' }
                ];
                player.heroStatuses = [
                    { key: null, status: 'hidden' },
                    { key: null, status: 'hidden' }
                ];
                player.name = playerState.name || '???/???';
                player.faction = '未知';
                player.gender = '未知';
                player.maxHp = playerState.maxHp !== undefined ? playerState.maxHp : 3;
                player.hp = playerState.hp !== undefined ? playerState.hp : 3;
                player.skills = [];
                console.log('[Game] Dark dual hero (other player) initialized:', player.name);
            } else if (playerState.isDualHeroMode && playerState.dualHeroSubMode === 'an' && playerState.heroKeys && playerState.heroKeys.length === 1) {
                player.isDualHeroMode = true;
                player.dualHeroSubMode = 'an';
                player.heroKeys = playerState.heroKeys;
                player.heroKey = playerState.heroKeys[0];
                const primaryHeroData = HERO_DATABASE[playerState.heroKeys[0]];
                if (primaryHeroData) {
                    player.heroes = [
                        { key: playerState.heroKeys[0], data: primaryHeroData, status: 'revealed', slot: 'primary' },
                        { key: null, data: null, status: 'hidden', slot: 'secondary' }
                    ];
                    player.heroStatuses = [
                        { key: playerState.heroKeys[0], status: 'revealed' },
                        { key: null, status: 'hidden' }
                    ];
                    player.hero = primaryHeroData;
                    player.heroData = primaryHeroData;
                    player.name = playerState.name || `${primaryHeroData.name}/???`;
                    player.faction = primaryHeroData.faction;
                    player.gender = primaryHeroData.gender;
                    player.maxHp = playerState.maxHp !== undefined ? playerState.maxHp : primaryHeroData.hp;
                    player.hp = playerState.hp !== undefined ? playerState.hp : player.maxHp;
                    const allSkills = [];
                    primaryHeroData.skills.forEach(s => {
                        allSkills.push({...s, used: 0, heroKey: playerState.heroKeys[0], slot: 'primary', hidden: false});
                    });
                    player.skills = allSkills;
                }
                console.log('[Game] Dark dual hero (primary revealed, other player) initialized:', player.name);
            } else if (playerState.isDualHeroMode && playerState.heroKeys && playerState.heroKeys.length >= 2) {
                console.log('[Game] Setting dual heroes for player', player.id, 'to', playerState.heroKeys, 'playerState.hp=', playerState.hp, 'playerState.maxHp=', playerState.maxHp);
                const primaryHeroData = HERO_DATABASE[playerState.heroKeys[0]];
                const secondaryHeroData = HERO_DATABASE[playerState.heroKeys[1]];
                
                if (primaryHeroData && secondaryHeroData) {
                    const dualHeroSubMode = playerState.dualHeroSubMode || this.dualHeroSubMode || null;
                    const isAnMode = dualHeroSubMode === 'an';
                    
                    player.isDualHeroMode = true;
                    player.dualHeroSubMode = dualHeroSubMode;
                    player.heroKeys = playerState.heroKeys;
                    player.heroKey = playerState.heroKeys[0];
                    
                    player.heroes = [
                        { 
                            key: playerState.heroKeys[0], 
                            data: primaryHeroData, 
                            status: isAnMode ? (playerState.heroes?.[0]?.status || 'hidden') : 'revealed',
                            slot: 'primary' 
                        },
                        { 
                            key: playerState.heroKeys[1], 
                            data: secondaryHeroData, 
                            status: playerState.heroes?.[1]?.status || 'hidden',
                            slot: 'secondary' 
                        }
                    ];
                    
                    player.heroStatuses = player.heroes.map(h => ({ key: h.key, status: h.status }));
                    
                    if (isAnMode) {
                        const revealedPrimary = player.heroes[0].status === 'revealed';
                        const revealedSecondary = player.heroes[1].status === 'revealed';
                        
                        if (!revealedPrimary && !revealedSecondary) {
                            player.name = playerState.name || '???/???';
                            player.faction = '未知';
                            player.gender = '未知';
                            player.maxHp = playerState.maxHp !== undefined ? playerState.maxHp : 3;
                        } else if (revealedPrimary && !revealedSecondary) {
                            player.hero = primaryHeroData;
                            player.heroData = primaryHeroData;
                            player.name = playerState.name || `${primaryHeroData.name}/???`;
                            player.faction = primaryHeroData.faction;
                            player.gender = primaryHeroData.gender;
                            player.maxHp = playerState.maxHp !== undefined ? playerState.maxHp : primaryHeroData.hp;
                        } else {
                            player.hero = primaryHeroData;
                            player.heroData = primaryHeroData;
                            player.name = playerState.name || `${primaryHeroData.name}/${secondaryHeroData.name}`;
                            player.faction = primaryHeroData.faction;
                            player.gender = primaryHeroData.gender;
                            player.maxHp = playerState.maxHp !== undefined ? playerState.maxHp : (primaryHeroData.hp + secondaryHeroData.hp - 2);
                        }
                    } else {
                        player.hero = primaryHeroData;
                        player.heroData = primaryHeroData;
                        player.name = playerState.name || `${primaryHeroData.name}/${secondaryHeroData.name}`;
                        player.faction = primaryHeroData.faction;
                        player.gender = primaryHeroData.gender;
                        player.maxHp = playerState.maxHp !== undefined ? playerState.maxHp : (primaryHeroData.hp + secondaryHeroData.hp - 2);
                    }
                    
                    player.hp = playerState.hp !== undefined ? playerState.hp : player.maxHp;
                    
                    const allSkills = [];
                    primaryHeroData.skills.forEach(s => {
                        allSkills.push({...s, used: 0, heroKey: playerState.heroKeys[0], slot: 'primary', hidden: player.heroes[0].status !== 'revealed'});
                    });
                    secondaryHeroData.skills.forEach(s => {
                        allSkills.push({...s, used: 0, heroKey: playerState.heroKeys[1], slot: 'secondary', hidden: player.heroes[1].status !== 'revealed'});
                    });
                    player.skills = allSkills;
                    
                    console.log('[Game] Dual hero initialized:', player.name, player.faction, player.skills.length, 'skills');
                }
            } else if (heroKey && HERO_DATABASE[heroKey]) {
                console.log('[Game] Setting hero for player', player.id, 'to', heroKey);
                const heroData = HERO_DATABASE[heroKey];
                
                // 像 Player 构造函数那样完整初始化
                player.heroKey = heroKey;
                player.hero = heroData;
                player.heroData = heroData;
                player.name = heroData.name;
                player.faction = heroData.faction;
                player.gender = heroData.gender;
                
                // 初始化技能
                player.skills = heroData.skills.map(s => ({
                    ...s,
                    used: 0,
                    heroKey: heroKey,
                    slot: 'primary'
                }));
                
                player.heroes = [{
                    key: heroKey,
                    data: heroData,
                    status: 'revealed',
                    slot: 'primary'
                }];
                player.heroStatuses = [{ key: heroKey, status: 'revealed' }];
                
                console.log('[Game] Hero initialized:', player.name, player.faction, player.skills.length);
            }
            
            if (playerState.handCards) {
                player.hand = playerState.handCards.map(card => {
                    if (!card) return card;
                    return Card.ensureMethods(card);
                });
                player.handCards = player.hand;
                player.handCardCount = player.hand.length;
            } else if (playerState.handCardCount !== undefined) {
                player.handCardCount = playerState.handCardCount;
                player.hand = player.hand || [];
                player.handCards = player.handCards || player.hand || [];
            }
            
            const equipments = playerState.equipments || playerState.equips;
            if (equipments) {
                const equips = {};
                for (const [slot, equipCard] of Object.entries(equipments)) {
                    if (!equipCard) continue;
                    equips[slot] = Card.ensureMethods(equipCard);
                }
                player.equips = equips;
            }
            
            if (playerState.judgeCards) {
                player.judging = playerState.judgeCards.map(c => {
                    if (typeof c === 'string') {
                        const cardData = CARD_DATABASE[c];
                        return {
                            key: c,
                            name: cardData ? cardData.name : c,
                            type: cardData ? cardData.type : 'trick'
                        };
                    }
                    return {
                        key: c.key,
                        name: c.name || c.key,
                        type: c.type || 'trick',
                        suit: c.suit,
                        rank: c.rank
                    };
                });
            }
            
            if (player.id === this.localPlayerId) {
                this.humanPlayer = player;
            }
        }
        
        // Update players array - 始终保持现有玩家顺序，避免面板跳动
        const oldPlayerCount = this.players.length;
        const oldPlayerIds = this.players.map(p => p.id).join(',');
        const hasExistingPlayers = this.players && this.players.length > 0;
        
        if (hasExistingPlayers) {
            const existingIds = this.players.filter(p => p).map(p => p.id);
            const serverIds = new Set(playerOrder.map(p => p.id));
            const newPlayers = [];
            for (const oldId of existingIds) {
                if (serverIds.has(oldId)) {
                    const p = this.players.find(pl => pl && pl.id === oldId);
                    if (p) newPlayers.push(p);
                }
            }
            for (const ps of playerOrder) {
                if (!existingIds.includes(ps.id)) {
                    newPlayers.push(ps);
                }
            }
            this.players = newPlayers;
        } else if (this.isOnlineMode && this.localPlayerId && playerOrder.length > 1) {
            const localIndex = playerOrder.findIndex(p => p && p.id === this.localPlayerId);
            if (localIndex > 0) {
                this.players = playerOrder.slice(localIndex).concat(playerOrder.slice(0, localIndex));
            } else {
                this.players = playerOrder;
            }
        } else {
            this.players = playerOrder;
        }

        // 身份模式联机：确保本地玩家始终在 index 0（bottom 位置）
        if (this.gameMode === 'identity' && this.isOnlineMode && this.localPlayerId && this.players.length > 1) {
            const localIdx = this.players.findIndex(p => p && p.id === this.localPlayerId);
            if (localIdx > 0) {
                console.warn('[Game] syncPlayersFromOnlineState: Local player not at index 0 (at', localIdx, '), reordering');
                const localPlayer = this.players[localIdx];
                const reordered = [localPlayer];
                for (let i = 0; i < this.players.length; i++) {
                    if (i !== localIdx) reordered.push(this.players[i]);
                }
                this.players = reordered;
            }
        }
        
        // 如果玩家数组发生变化（人数变化或顺序变化），需要重新建立位置映射
        const newPlayerCount = this.players.length;
        const newPlayerIds = this.players.map(p => p.id).join(',');
        if (oldPlayerCount !== newPlayerCount || oldPlayerIds !== newPlayerIds) {
            console.log('[Game] Players array changed, rebuilding positions. Old:', oldPlayerCount, 'New:', newPlayerCount);
            // 清除所有面板的渲染缓存，强制下次全量重建
            for (let i = 0; i <= 9; i++) {
                const el = document.getElementById(`player-${i}`);
                if (el) {
                    el._lastRenderedPlayerId = null;
                    el._lastRenderedHeroKey = null;
                }
            }
            // 重新建立位置映射
            this.setupPlayerPositions(newPlayerCount);
        }
        
        console.log('[Game] After sync, players order:', this.players.map(p => p.name));
    }

    copyRoomCode() {
        const code = document.getElementById('share-room-code').textContent;
        navigator.clipboard.writeText(code).then(() => {
            const copyBtn = document.querySelector('.copy-btn');
            if (copyBtn) {
                copyBtn.classList.add('copied');
                copyBtn.innerHTML = '<span>✓</span> 已复制';
                setTimeout(() => {
                    copyBtn.classList.remove('copied');
                    copyBtn.innerHTML = '<span>📋</span> 复制';
                }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000);
            }
            this.log('房间号已复制到剪贴板', 'system');
        }).catch(() => {
            this.log('复制失败，请手动复制', 'system');
        });
    }

    async reconnectToServer() {
        const btn = document.getElementById('btn-reconnect');
        if (btn) {
            btn.innerHTML = '<span>🔄</span> 连接中...';
            btn.disabled = true;
        }
        
        try {
            if (window.onlineProxy) {
                await window.onlineProxy.connect(this.getServerUrl());
                this.updateOnlineStatus();
                this.showTip('重新连接成功');
            }
        } catch (error) {
            this.showTip('连接失败: ' + error.message);
        } finally {
            if (btn) {
                btn.innerHTML = '<span>重新连接</span>';
                btn.disabled = false;
            }
        }
    }

    adjustPlayerCount(delta) {
        const display = document.getElementById('create-player-count-display');
        const select = document.getElementById('create-room-max-players');
        if (!display || !select) return;
        
        let currentValue = parseInt(display.textContent);
        let newValue = currentValue + delta;
        
        if (newValue >= 2 && newValue <= 8) {
            select.value = newValue;
            display.textContent = newValue;
            this.validateHeroSelection();
        }
    }

    adjustHeroCount(delta) {
        const display = document.getElementById('create-hero-count-display');
        const select = document.getElementById('create-room-hero-count');
        if (!display) return;
        
        let currentValue = parseInt(display.textContent);
        let newValue = currentValue + delta;
        
        if (newValue >= 4 && newValue <= 8) {
            display.textContent = newValue;
            if (select) select.value = newValue;
            this.validateHeroSelection();
        }
    }

    validateHeroSelection() {
        const playerCount = parseInt(document.getElementById('create-player-count-display').textContent);
        const heroCount = parseInt(document.getElementById('create-hero-count-display').textContent);
        const totalHeroes = 36; // 总武将数
        const validationEl = document.getElementById('hero-count-validation');
        const validationText = validationEl?.querySelector('.validation-text');
        
        const totalNeeded = playerCount * heroCount;
        const isValid = totalNeeded <= totalHeroes;
        
        if (validationEl && validationText) {
            if (isValid) {
                validationEl.style.display = 'none';
            } else {
                const maxHeroCount = Math.floor(totalHeroes / playerCount);
                validationText.textContent = `武将数量 × 玩家数 = ${totalNeeded}，超过可用武将总数 ${totalHeroes}。建议武将数不超过 ${maxHeroCount} 个`;
                validationEl.style.display = 'block';
            }
        }
        
        return isValid;
    }

    togglePasswordVisibility(inputId, btn) {
        const input = document.getElementById(inputId);
        if (!input) return;
        
        if (input.type === 'password') {
            input.type = 'text';
            btn.textContent = '🙈';
        } else {
            input.type = 'password';
            btn.textContent = '👁️';
        }
    }

    cancelOnlineReady() {
        const readyBtn = document.getElementById('btn-ready');
        const cancelBtn = document.getElementById('btn-cancel-ready');
        const readyText = readyBtn?.querySelector('.ready-text');
        
        if (readyBtn) {
            readyBtn.classList.remove('is-ready');
            if (readyText) readyText.textContent = '准备';
            readyBtn.style.display = 'flex';
        }
        if (cancelBtn) {
            cancelBtn.style.display = 'none';
        }
        
        this.onlineProxy?.setReady(false)?.catch(err => {
            this.log('取消准备失败: ' + err.message, 'system');
        });
    }

    async addAIPlayers() {
        if (!this.onlineProxy?.isHostPlayer()) {
            this.showTip('只有房主才能添加AI');
            return;
        }
        
        const roomId = this.onlineProxy?.getRoomId();
        if (!roomId) return;
        
        try {
            const result = await window.onlineProxy.adapter.addAI(1);
            if (result.success) {
                this.showTip('已添加1个AI玩家');
            } else {
                this.showTip(result.message || '添加AI失败');
            }
        } catch (error) {
            this.showTip('添加AI失败: ' + error.message);
        }
    }

    showKickPlayerDialog() {
        if (!this.onlineProxy?.isHostPlayer()) {
            this.showTip('只有房主才能踢人');
            return;
        }
        
        const players = window.onlineProxy?.getRoomPlayers?.();
        if (!players || players.length === 0) {
            this.showTip('没有可踢出的玩家');
            return;
        }
        
        const nonAiPlayers = players.filter(p => !p.isAI && p.id !== this.onlineProxy?.getPlayerId());
        if (nonAiPlayers.length === 0) {
            this.showTip('没有可踢出的玩家');
            return;
        }
        
        const playerNames = nonAiPlayers.map((p, i) => `${i + 1}. ${p.name}`).join('\n');
        const choice = prompt(`选择要踢出的玩家:\n${playerNames}\n\n输入序号:`);
        
        if (choice) {
            const index = parseInt(choice) - 1;
            if (index >= 0 && index < nonAiPlayers.length) {
                const playerId = nonAiPlayers[index].id;
                this.kickPlayer(playerId);
            }
        }
    }

    async kickPlayer(playerId) {
        if (!this.onlineProxy?.isHostPlayer()) return;
        
        try {
            const result = await window.onlineProxy.adapter.kickPlayer(playerId);
            if (result.success) {
                this.showTip('已踢出玩家');
            } else {
                this.showTip(result.message || '踢人失败');
            }
        } catch (error) {
            this.showTip('踢人失败: ' + error.message);
        }
    }

    showRoomSettings() {
        if (!this.onlineProxy?.isHostPlayer()) {
            this.showTip('只有房主才能修改设置');
            return;
        }
        this.showTip('房间设置功能开发中...');
    }
    
    showIdentityModeSelect() {
        document.getElementById('mode-select').style.display = 'none';
        document.getElementById('identity-player-select').style.display = 'flex';
        document.getElementById('identity-config-info').style.display = 'none';
        // 默认5人，随机模式
        this.selectedPlayerCount = 5;
        this.identitySubMode = 'random';
        this.updateSlotDisplay();
        this.updateModeSwitchUI();
        this.updateIdentityConfigInfo(5);
    }
    
    changePlayerCount(delta) {
        const newCount = this.selectedPlayerCount + delta;
        if (newCount >= 2 && newCount <= 8) {
            this.selectedPlayerCount = newCount;
            this.updateSlotDisplay();
            this.updateIdentityConfigInfo(newCount);
            // 添加滚动动画效果
            const slotNumber = document.getElementById('slot-number');
            slotNumber.style.transform = delta > 0 ? 'translateY(-10px)' : 'translateY(10px)';
            slotNumber.style.opacity = '0.5';
            setTimeout(() => {
                slotNumber.style.transform = 'translateY(0)';
                slotNumber.style.opacity = '1';
            }, 150);
        }
    }
    
    updateSlotDisplay() {
        const slotNumber = document.getElementById('slot-number');
        if (slotNumber) {
            slotNumber.textContent = this.selectedPlayerCount;
        }
    }
    
    toggleIdentityMode() {
        // 切换模式
        this.identitySubMode = this.identitySubMode === 'random' ? 'custom' : 'random';
        this.updateModeSwitchUI();
    }
    
    updateModeSwitchUI() {
        const switchWrapper = document.querySelector('.mode-switch-wrapper');
        const thumbIcon = document.getElementById('thumb-icon');
        const switchLabel = document.getElementById('mode-switch-label');
        const switchDesc = document.getElementById('mode-switch-desc');
        const confirmBtn = document.getElementById('confirm-identity-btn');
        
        if (this.identitySubMode === 'custom') {
            switchWrapper.classList.add('custom');
            thumbIcon.textContent = '⚙️';
            switchLabel.textContent = '自定义模式';
            switchDesc.textContent = '手动配置身份和武将';
        } else {
            switchWrapper.classList.remove('custom');
            thumbIcon.textContent = '🎲';
            switchLabel.textContent = '随机模式';
            switchDesc.textContent = '系统随机分配身份和武将';
        }
        
        // 启用开始按钮（人数已默认选中）
        if (confirmBtn) {
            confirmBtn.disabled = false;
        }
    }
    
    hideIdentityModeSelect() {
        document.getElementById('identity-player-select').style.display = 'none';
        document.getElementById('mode-select').style.display = 'flex';
        this.selectedPlayerCount = null;
        this.identitySubMode = null;
    }

    updateIdentityConfigInfo(count) {
        const config = this.identityConfig[count];
        const infoDiv = document.getElementById('identity-config-info');
        
        let rolesHtml = '<div class="role-distribution">';
        
        if (config.lord > 0) {
            rolesHtml += `<span class="role-badge role-lord">主公 ×${config.lord}</span>`;
        }
        if (config.loyalist > 0) {
            rolesHtml += `<span class="role-badge role-loyalist">忠臣 ×${config.loyalist}</span>`;
        }
        if (config.rebel > 0) {
            rolesHtml += `<span class="role-badge role-rebel">反贼 ×${config.rebel}</span>`;
        }
        if (config.traitor > 0) {
            rolesHtml += `<span class="role-badge role-traitor">内奸 ×${config.traitor}</span>`;
        }
        
        rolesHtml += '</div>';
        
        let victoryHtml = '<div class="victory-conditions">';
        victoryHtml += '<div class="victory-item"><span class="role-dot role-lord"></span> 主公：消灭所有反贼和内奸</div>';
        victoryHtml += '<div class="victory-item"><span class="role-dot role-loyalist"></span> 忠臣：保护主公，消灭所有反贼和内奸</div>';
        victoryHtml += '<div class="victory-item"><span class="role-dot role-rebel"></span> 反贼：杀死主公</div>';
        victoryHtml += '<div class="victory-item"><span class="role-dot role-traitor"></span> 内奸：在主公存活的情况下，消灭其他所有人，最后杀死主公</div>';
        victoryHtml += '</div>';
        
        infoDiv.querySelector('.role-distribution').innerHTML = rolesHtml;
        infoDiv.querySelector('.victory-conditions').innerHTML = victoryHtml;
        infoDiv.style.display = 'block';
    }
    
    confirmIdentityMode() {
        if (!this.selectedPlayerCount) {
            this.showTip('请先选择游戏人数！');
            return;
        }
        
        if (!this.identitySubMode) {
            this.showTip('请选择游戏方式（随机模式或自定义模式）！');
            return;
        }
        
        this.gameMode = 'identity';
        this.identityPlayerCount = this.selectedPlayerCount;
        document.getElementById('identity-player-select').style.display = 'none';
        
        if (this.isDualHeroMode) {
            if (this.identitySubMode === 'custom') {
                this.showCustomConfigScreen();
                this.renderDualHeroCustomPlayerConfigs();
            } else if (this.identitySubMode === 'random') {
                this.showDualHeroRandomSelectScreen();
            }
        } else {
            if (this.identitySubMode === 'custom') {
                this.showCustomConfigScreen();
            } else if (this.identitySubMode === 'random') {
                this.showRandomHeroSelectScreen();
            }
        }
    }
    
    // ==================== 自定义模式相关方法 ====================
    
    showCustomConfigScreen() {
        const screen = document.getElementById('custom-config-screen');
        screen.style.display = 'flex';
        this.renderCustomPlayerConfigs();
    }
    
    renderCustomPlayerConfigs() {
        const container = document.getElementById('custom-player-configs');
        container.innerHTML = '';
        
        const count = this.identityPlayerCount;
        const config = this.identityConfig[count];
        
        // 初始化自定义配置
        if (!this.customConfig) {
            this.customConfig = {
                players: []
            };
            for (let i = 0; i < count; i++) {
                this.customConfig.players.push({
                    index: i,
                    isAI: i !== 0,
                    identity: i === 0 ? 'lord' : null,
                    hero: null
                });
            }
        }
        
        // 创建玩家配置行
        for (let i = 0; i < count; i++) {
            const playerConfig = this.customConfig.players[i];
            const row = document.createElement('div');
            row.style.cssText = 'display: flex; align-items: center; gap: 15px; padding: 12px; background: rgba(0,0,0,0.4); border-radius: 8px; border: 1px solid #8b4513;';
            
            const playerLabel = i === 0 ? '玩家' : `电脑 ${i}`;
            const identityOptions = this.getIdentityOptions(config);
            
            // 获取已选武将信息
            const selectedHero = playerConfig.hero ? HERO_DATABASE[playerConfig.hero] : null;
            const factionColors = {
                shu: '#c0392b',
                wei: '#2c3e50',
                wu: '#27ae60',
                qun: '#7f8c8d'
            };
            
            row.innerHTML = `
                <div style="width: 80px; font-weight: bold; color: #ffd700;">${playerLabel}</div>
                <div style="flex: 1;">
                    <select id="identity-select-${i}" onchange="game.updateCustomIdentity(${i}, this.value)" 
                        style="padding: 8px 12px; background: rgba(0,0,0,0.5); border: 1px solid #8b4513; border-radius: 5px; color: #fff; font-size: 14px; cursor: pointer;">
                        ${identityOptions.map(opt => `<option value="${opt.value}" ${playerConfig.identity === opt.value ? 'selected' : ''}>${opt.label}</option>`).join('')}
                    </select>
                </div>
                <div style="flex: 2; cursor: pointer;" onclick="game.openHeroSelectModal(${i})">
                    <div id="hero-display-${i}" style="padding: 8px 12px; background: rgba(0,0,0,0.5); border: 1px solid #8b4513; border-radius: 5px; display: flex; align-items: center; gap: 10px; min-height: 44px;">
                        ${selectedHero ? `
                            <div style="width: 32px; height: 32px; border-radius: 50%; background: ${factionColors[selectedHero.faction]}; display: flex; align-items: center; justify-content: center; font-size: 14px; color: white; font-weight: bold;">
                                ${selectedHero.name[0]}
                            </div>
                            <div style="flex: 1;">
                                <div style="color: #ffd700; font-weight: bold;">${selectedHero.name}</div>
                                <div style="font-size: 11px; color: #aaa;">${GAME_CONSTANTS.FACTION_NAMES[selectedHero.faction]} | ${selectedHero.hp}血 | ${selectedHero.skills.map(s => s.name).join(' ')}</div>
                            </div>
                        ` : `
                            <div style="color: #888; font-style: italic;">点击选择武将（随机）</div>
                        `}
                    </div>
                </div>
            `;
            
            container.appendChild(row);
        }
    }
    
    getIdentityOptions(config) {
        const options = [{ value: '', label: '随机身份' }];
        if (config.lord > 0) options.push({ value: 'lord', label: '主公' });
        if (config.loyalist > 0) options.push({ value: 'loyalist', label: '忠臣' });
        if (config.rebel > 0) options.push({ value: 'rebel', label: '反贼' });
        if (config.traitor > 0) options.push({ value: 'traitor', label: '内奸' });
        return options;
    }
    
    updateCustomIdentity(playerIndex, identity) {
        if (!this.customConfig) return;
        this.customConfig.players[playerIndex].identity = identity || null;
        this.hideCustomConfigError();
    }
    
    // 武将选择浮动窗口相关方法
    openHeroSelectModal(playerIndex) {
        this.currentSelectingPlayerIndex = playerIndex;
        this.currentHeroFilter = 'all';
        this.tempSelectedHero = null;
        
        const modal = document.getElementById('hero-select-modal');
        modal.style.display = 'flex';
        
        this.renderHeroModalGrid();
        this.updateHeroModalSelected();
    }
    
    closeHeroSelectModal() {
        const modal = document.getElementById('hero-select-modal');
        modal.style.display = 'none';
        this.currentSelectingPlayerIndex = null;
        this.currentSelectingSlot = null;
        this.tempSelectedHero = null;
    }
    
    /**
     * 选将阶段武将详情弹窗：点击选将卡片后展示完整技能描述。
     * 复用 #hero-info-modal（z-index 11000，高于选将界面 10000），
     * 数据直接取 HERO_DATABASE，不依赖对局中的玩家实例
     */
    showHeroSelectInfo(heroKey) {
        const heroData = HERO_DATABASE[heroKey];
        if (!heroData) return;

        const nameEl = document.getElementById('hero-info-name');
        const bodyEl = document.getElementById('hero-info-body');

        nameEl.textContent = heroData.name;
        nameEl.className = `faction-text-${heroData.faction}`;

        const avatarContent = heroData.avatar
            ? `<img src="${heroData.avatar}" alt="${heroData.name}" onerror="this.parentElement.innerText='${heroData.name[0]}'">`
            : heroData.name[0];

        bodyEl.innerHTML = `
            <div class="hero-info-avatar faction-${heroData.faction}">${avatarContent}</div>

            <div class="hero-info-section">
                <div class="hero-info-section-title">基本信息</div>
                <div>
                    <span class="hero-info-badge faction-${heroData.faction}">${GAME_CONSTANTS.FACTION_NAMES[heroData.faction]}</span>
                    <span class="hero-info-badge" style="background: rgba(139, 69, 19, 0.4); color: #e67e22; border: 1px solid #d35400;">${heroData.hp}血</span>
                    <span class="hero-info-badge" style="background: rgba(52, 152, 219, 0.4); color: #3498db; border: 1px solid #2980b9;">${heroData.gender === 'male' ? '♂ 男' : '♀ 女'}</span>
                </div>
            </div>

            <div class="hero-info-section">
                <div class="hero-info-section-title">技能</div>
                ${heroData.skills.map(skill => `
                    <div class="hero-info-skill">
                        <div class="hero-info-skill-name">${skill.name}</div>
                        <div class="hero-info-skill-desc">${skill.description}</div>
                    </div>
                `).join('')}
            </div>

            <div class="hero-info-footer">点击空白处或 × 关闭，继续选择武将</div>
        `;

        const modal = document.getElementById('hero-info-modal');
        modal.style.display = 'flex';
    }

    /** V12：势力边框色（选将卡仿真实卡牌样式） */
    _factionBorderColor(faction) {
        const colors = { wei: '#4a7fa8', shu: '#b03a2e', wu: '#1e8449', qun: '#7f8c8d' };
        return colors[faction] || '#8b4513';
    }

    /**
     * V12：技能标签绑定 tooltip。
     * PC 端鼠标悬停即显即隐；触屏端按住即显、松手后约 0.5s 隐藏。
     * 点按技能标签本身不会触发卡片选中（stopPropagation）。
     */
    _bindSkillChipTooltip(chip) {
        if (!chip || chip._skillTooltipBound) return;
        chip._skillTooltipBound = true;
        chip.addEventListener('click', (e) => e.stopPropagation());

        const show = () => {
            if (this._activeSkillChip) this._activeSkillChip.classList.remove('tooltip-active');
            chip.classList.add('tooltip-active');
            this._activeSkillChip = chip;
            const card = chip.closest('.random-hero-card, .dual-hero-card');
            const heroKey = card && card.dataset.heroKey;
            const skillName = chip.dataset.skillName;
            const hero = (heroKey && typeof HERO_DATABASE !== 'undefined') ? HERO_DATABASE[heroKey] : null;
            const skill = hero && hero.skills ? hero.skills.find(s => s.name === skillName) : null;
            this._showSkillTooltip(chip, skill ? {
                name: skill.name,
                description: skill.description || ''
            } : null);
        };
        const hide = () => {
            this._hideSkillTooltip();
            if (this._activeSkillChip) { this._activeSkillChip.classList.remove('tooltip-active'); this._activeSkillChip = null; }
        };

        chip.addEventListener('mouseenter', show);
        chip.addEventListener('mouseleave', hide);
        // 触屏：按住即显，松手稍候隐藏（留出读屏时间）
        chip.addEventListener('touchstart', show, { passive: true });
        chip.addEventListener('touchend', () => setTimeout(hide, 500), { passive: true });
        chip.addEventListener('touchcancel', hide, { passive: true });
    }

    _showSkillTooltip(anchorEl, skill) {
        this._hideSkillTooltip();
        if (!skill || !anchorEl) return;

        const tip = document.createElement('div');
        tip.className = 'hero-skill-tooltip';
        tip.innerHTML = `
            <div class="hst-name">${skill.name}</div>
            <div class="hst-desc">${skill.description}</div>
        `;
        // 挂 FxLayer（documentElement 下、body 之外）：强制横屏旋转态下 fixed 定位
        // 坐标 = 视觉坐标，getBoundingClientRect 可直接定位，且 DOM 顺序压过弹窗层
        const layer = (typeof FxLayer !== 'undefined' && FxLayer.get) ? FxLayer.get() : document.body;
        layer.appendChild(tip);
        this._skillTooltipEl = tip;

        const rect = anchorEl.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const tw = Math.min(280, vw - 16);
        tip.style.width = tw + 'px';
        const th = tip.offsetHeight || 120;
        let x = Math.min(Math.max(8, rect.left), vw - tw - 8);
        let y = rect.bottom + 6;
        if (y + th > vh - 8) {
            y = Math.max(8, rect.top - th - 6);
        }
        tip.style.left = x + 'px';
        tip.style.top = y + 'px';
    }

    _hideSkillTooltip() {
        if (this._skillTooltipEl && this._skillTooltipEl.parentNode) {
            this._skillTooltipEl.parentNode.removeChild(this._skillTooltipEl);
        }
        this._skillTooltipEl = null;
    }

    showHeroInfo(playerId, slot) {
        // 目标选择期间禁止弹出武将信息弹窗，否则会遮挡并吞掉目标点击
        const isSelectingTarget = (this.skillTargetIds && this.skillTargetIds.length > 0)
            || (this.cardTargetIds && this.cardTargetIds.length > 0);
        if (isSelectingTarget) {
            this.showTip('请先完成当前目标选择');
            return;
        }
        const player = this.players.find(p => p.id === playerId);
        if (!player) return;
        
        const isSelf = this.humanPlayer && player.id === this.humanPlayer.id;
        let heroData = null;
        
        if (slot && player.isDualHeroMode) {
            const heroInfo = player.heroes.find(h => h.slot === slot);
            if (heroInfo) {
                heroData = heroInfo.data;
            }
        } else if (player.hero) {
            heroData = player.hero;
        }
        
        if (!heroData) {
            this.showTip('武将信息未解锁');
            return;
        }
        
        const nameEl = document.getElementById('hero-info-name');
        const bodyEl = document.getElementById('hero-info-body');
        
        nameEl.textContent = heroData.name;
        nameEl.className = `faction-text-${heroData.faction}`;
        
        const avatarContent = heroData.avatar 
            ? `<img src="${heroData.avatar}" alt="${heroData.name}" onerror="this.parentElement.innerText='${heroData.name[0]}'">`
            : heroData.name[0];
        
        bodyEl.innerHTML = `
            <div class="hero-info-avatar faction-${heroData.faction}">${avatarContent}</div>
            
            <div class="hero-info-section">
                <div class="hero-info-section-title">基本信息</div>
                <div>
                    <span class="hero-info-badge faction-${heroData.faction}">${GAME_CONSTANTS.FACTION_NAMES[heroData.faction]}</span>
                    <span class="hero-info-badge" style="background: rgba(139, 69, 19, 0.4); color: #e67e22; border: 1px solid #d35400;">${heroData.hp}血</span>
                    <span class="hero-info-badge" style="background: rgba(52, 152, 219, 0.4); color: #3498db; border: 1px solid #2980b9;">${heroData.gender === 'male' ? '♂ 男' : '♀ 女'}</span>
                </div>
            </div>
            
            <div class="hero-info-section">
                <div class="hero-info-section-title">技能</div>
                ${heroData.skills.map(skill => `
                    <div class="hero-info-skill">
                        <div class="hero-info-skill-name">${skill.name}</div>
                        <div class="hero-info-skill-desc">${skill.description}</div>
                    </div>
                `).join('')}
            </div>
            
            <div class="hero-info-footer">
                ${player.isDualHeroMode && slot ? (slot === HERO_SLOT.PRIMARY ? '主将' : '副将') : '单武将'} | ${player.name}
            </div>
        `;
        
        const modal = document.getElementById('hero-info-modal');
        modal.style.display = 'flex';
    }
    
    closeHeroInfo() {
        const modal = document.getElementById('hero-info-modal');
        modal.style.display = 'none';
    }
    
    filterHeroModal(faction) {
        this.currentHeroFilter = faction;
        
        // 更新按钮状态
        document.querySelectorAll('.hero-modal-filter').forEach(btn => {
            btn.classList.remove('active');
            if (btn.dataset.filter === faction) {
                btn.classList.add('active');
            }
        });
        
        this.renderHeroModalGrid();
    }
    
    renderHeroModalGrid() {
        const grid = document.getElementById('hero-modal-grid');
        grid.innerHTML = '';
        
        const factionColors = {
            shu: '#c0392b',
            wei: '#2c3e50',
            wu: '#27ae60',
            qun: '#7f8c8d'
        };
        
        // 获取已使用的武将
        const usedHeroes = new Set();
        if (this.customConfig) {
            this.customConfig.players.forEach((p, idx) => {
                if (p.hero && idx !== this.currentSelectingPlayerIndex) {
                    usedHeroes.add(p.hero);
                }
            });
        }
        
        // 筛选武将
        let heroes = Object.entries(HERO_DATABASE);
        if (this.currentHeroFilter !== 'all') {
            heroes = heroes.filter(([key, hero]) => hero.faction === this.currentHeroFilter);
        }
        
        heroes.forEach(([heroKey, hero]) => {
            const isUsed = usedHeroes.has(heroKey);
            const isSelected = this.tempSelectedHero === heroKey;
            
            const card = document.createElement('div');
            card.className = `hero-modal-card faction-${hero.faction}`;
            card.style.cssText = `
                background: linear-gradient(145deg, rgba(44,24,16,0.9), rgba(26,15,8,0.9));
                border: 2px solid ${isSelected ? '#ffd700' : (isUsed ? '#555' : '#8b4513')};
                border-radius: 10px;
                padding: 12px;
                cursor: ${isUsed ? 'not-allowed' : 'pointer'};
                transition: all 0.3s;
                opacity: ${isUsed ? '0.5' : '1'};
            `;
            
            card.innerHTML = `
                <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 8px;">
                    <div style="width: 50px; height: 50px; border-radius: 50%; background: ${factionColors[hero.faction]}; display: flex; align-items: center; justify-content: center; font-size: 20px; color: white; font-weight: bold; flex-shrink: 0;">
                        ${hero.avatar ? `<img src="${hero.avatar}" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;" onerror="this.parentElement.innerText='${hero.name[0]}'">` : hero.name[0]}
                    </div>
                    <div style="flex: 1; min-width: 0;">
                        <div style="font-size: 16px; font-weight: bold; color: #ffd700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${hero.name}</div>
                        <div style="font-size: 11px; color: #aaa;">${GAME_CONSTANTS.FACTION_NAMES[hero.faction]} | ${hero.hp}血</div>
                    </div>
                </div>
                <div style="font-size: 11px; color: #888; line-height: 1.4;">
                    ${hero.skills.map(s => `<span style="color: #d4af37;">${s.name}</span>: ${s.description}`).join('<br>')}
                </div>
                ${isUsed ? '<div style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); background: rgba(0,0,0,0.8); padding: 5px 10px; border-radius: 5px; font-size: 12px; color: #e74c3c;">已被选择</div>' : ''}
            `;
            
            if (!isUsed) {
                card.onclick = () => this.selectHeroInModal(heroKey);
            }
            
            grid.appendChild(card);
        });
    }
    
    selectHeroInModal(heroKey) {
        this.tempSelectedHero = heroKey;
        this.renderHeroModalGrid();
        this.updateHeroModalSelected();
    }
    
    updateHeroModalSelected() {
        const selectedDiv = document.getElementById('hero-modal-selected');
        
        if (!this.tempSelectedHero) {
            selectedDiv.style.display = 'none';
            return;
        }
        
        const hero = HERO_DATABASE[this.tempSelectedHero];
        const factionColors = {
            shu: '#c0392b',
            wei: '#2c3e50',
            wu: '#27ae60',
            qun: '#7f8c8d'
        };
        
        document.getElementById('hero-modal-selected-avatar').style.background = factionColors[hero.faction];
        document.getElementById('hero-modal-selected-avatar').innerHTML = hero.avatar ? 
            `<img src="${hero.avatar}" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;" onerror="this.parentElement.innerText='${hero.name[0]}'">` : 
            hero.name[0];
        document.getElementById('hero-modal-selected-name').textContent = hero.name;
        document.getElementById('hero-modal-selected-info').textContent = `${GAME_CONSTANTS.FACTION_NAMES[hero.faction]} | ${hero.hp}血 | ${hero.skills.map(s => s.name).join(' ')}`;
        
        selectedDiv.style.display = 'block';
    }
    
    confirmHeroModalSelection() {
        if (!this.tempSelectedHero || this.currentSelectingPlayerIndex === null) return;
        
        // 根据单双武将模式调用不同的确认方法
        if (this.isDualHeroMode) {
            this.confirmDualHeroModalSelection();
        } else {
            // 单武将模式
            this.customConfig.players[this.currentSelectingPlayerIndex].hero = this.tempSelectedHero;
            this.renderCustomPlayerConfigs();
            this.hideCustomConfigError();
            this.closeHeroSelectModal();
        }
    }
    
    showCustomConfigError(message) {
        const errorDiv = document.getElementById('custom-config-error');
        errorDiv.textContent = message;
        errorDiv.style.display = 'block';
    }
    
    hideCustomConfigError() {
        const errorDiv = document.getElementById('custom-config-error');
        errorDiv.style.display = 'none';
    }
    
    validateCustomConfig() {
        const count = this.identityPlayerCount;
        const config = this.identityConfig[count];
        const players = this.customConfig.players;
        
        // 检查每个玩家是否都有身份和武将
        for (let i = 0; i < count; i++) {
            const player = players[i];
            if (!player.identity) {
                return { valid: false, message: `请为${i === 0 ? '玩家' : '电脑 ' + i}选择身份` };
            }
            if (!player.hero) {
                return { valid: false, message: `请为${i === 0 ? '玩家' : '电脑 ' + i}选择武将` };
            }
        }
        
        // 统计身份数量
        const identityCounts = { lord: 0, loyalist: 0, rebel: 0, traitor: 0 };
        players.forEach(p => {
            if (p.identity) identityCounts[p.identity]++;
        });
        
        // 验证必须有且只有1个主公
        if (identityCounts.lord !== 1) {
            return { valid: false, message: '必须且只能有1名主公' };
        }
        
        // 验证身份数量是否符合规则
        if (identityCounts.loyalist !== config.loyalist) {
            return { valid: false, message: `忠臣数量应为 ${config.loyalist} 名` };
        }
        if (identityCounts.rebel !== config.rebel) {
            return { valid: false, message: `反贼数量应为 ${config.rebel} 名` };
        }
        if (identityCounts.traitor !== config.traitor) {
            return { valid: false, message: `内奸数量应为 ${config.traitor} 名` };
        }
        
        // 检查武将是否重复
        const heroKeys = players.map(p => p.hero);
        const uniqueHeroes = [...new Set(heroKeys)];
        if (uniqueHeroes.length !== heroKeys.length) {
            return { valid: false, message: '不能选择重复的武将' };
        }
        
        return { valid: true };
    }
    
    async confirmCustomConfig() {
        if (this.isDualHeroMode) {
            // 自动填充AI玩家的随机配置
            this.autoFillDualHeroCustomConfig();
            
            const validation = this.validateDualHeroCustomConfig();
            if (!validation.valid) {
                this.showCustomConfigError(validation.message);
                return;
            }
            
            document.getElementById('custom-config-screen').style.display = 'none';
            document.getElementById('start-screen').style.display = 'none';
            document.getElementById('game-container').style.display = 'flex';
            
            try {
                soundManager.init();
                soundManager.resume();
            } catch (e) {
                console.log('声效初始化失败:', e);
            }
            
            try {
                this.initGameWithDualHeroCustomConfig();
                this.gameState = 'playing';
                this.log('游戏开始！', 'system');
                await this.startTurn();
            } catch (e) {
                console.error('游戏初始化失败:', e);
                alert('游戏初始化失败，请刷新页面重试');
            }
            return;
        }
        
        this.autoFillCustomConfig();
        
        const validation = this.validateCustomConfig();
        if (!validation.valid) {
            this.showCustomConfigError(validation.message);
            return;
        }
        
        this.selectedHero = this.customConfig.players[0].hero;
        document.getElementById('custom-config-screen').style.display = 'none';
        document.getElementById('start-screen').style.display = 'none';
        document.getElementById('game-container').style.display = 'flex';
        
        try {
            soundManager.init();
            soundManager.resume();
        } catch (e) {
            console.log('声效初始化失败:', e);
        }
        
        try {
            this.initGameWithCustomConfig();
            this.gameState = 'playing';
            this.log('游戏开始！', 'system');
            await this.startTurn();
        } catch (e) {
            console.error('游戏初始化失败:', e);
            alert('游戏初始化失败，请刷新页面重试');
        }
    }
    
    // 自动填充未指定的身份和武将
    autoFillCustomConfig() {
        const count = this.identityPlayerCount;
        const config = this.identityConfig[count];
        const players = this.customConfig.players;
        const allHeroes = Object.keys(HERO_DATABASE);
        
        // 收集已选择的武将
        const usedHeroes = new Set();
        players.forEach(p => {
            if (p.hero) usedHeroes.add(p.hero);
        });
        
        // 收集已选择的身份
        const usedIdentities = { lord: 0, loyalist: 0, rebel: 0, traitor: 0 };
        players.forEach(p => {
            if (p.identity) usedIdentities[p.identity]++;
        });
        
        // 计算还需要的身份数量
        const neededIdentities = {
            lord: config.lord - usedIdentities.lord,
            loyalist: config.loyalist - usedIdentities.loyalist,
            rebel: config.rebel - usedIdentities.rebel,
            traitor: config.traitor - usedIdentities.traitor
        };
        
        // 为未指定身份的玩家随机分配身份
        const unassignedPlayers = players.filter(p => !p.identity);
        const availableIdentities = [];
        Object.entries(neededIdentities).forEach(([identity, count]) => {
            for (let i = 0; i < count; i++) {
                availableIdentities.push(identity);
            }
        });
        
        // 随机打乱身份
        const shuffledIdentities = Utils.shuffle([...availableIdentities]);
        unassignedPlayers.forEach((player, index) => {
            if (index < shuffledIdentities.length) {
                player.identity = shuffledIdentities[index];
            }
        });
        
        // 为未指定武将的玩家随机分配武将
        const unassignedHeroPlayers = players.filter(p => !p.hero);
        const availableHeroes = allHeroes.filter(h => !usedHeroes.has(h));
        const shuffledHeroes = Utils.shuffle([...availableHeroes]);
        
        unassignedHeroPlayers.forEach((player, index) => {
            if (index < shuffledHeroes.length) {
                player.hero = shuffledHeroes[index];
                usedHeroes.add(shuffledHeroes[index]);
            }
        });
        
        // 更新UI显示
        this.updateCustomConfigUI();
    }
    
    // 更新自定义配置界面
    updateCustomConfigUI() {
        const players = this.customConfig.players;
        players.forEach((player, index) => {
            const identitySelect = document.getElementById(`identity-select-${index}`);
            const heroSelect = document.getElementById(`hero-select-${index}`);
            if (identitySelect && player.identity) {
                identitySelect.value = player.identity;
            }
            if (heroSelect && player.hero) {
                heroSelect.value = player.hero;
            }
        });
    }
    
    backFromCustomConfig() {
        document.getElementById('custom-config-screen').style.display = 'none';
        document.getElementById('identity-player-select').style.display = 'flex';
        this.customConfig = null;
        this.hideCustomConfigError();
    }
    
    // ==================== 随机模式相关方法 ====================
    
    showRandomHeroSelectScreen() {
        const roles = this.generateRoles(this.identityPlayerCount);
        const randomIndex = Utils.randomInt(0, roles.length - 1);
        this.playerIdentity = roles[randomIndex];
        
        const identityNames = {
            lord: { name: '主公', color: '#ff6b6b' },
            loyalist: { name: '忠臣', color: '#4ecdc4' },
            rebel: { name: '反贼', color: '#ffe66d' },
            traitor: { name: '内奸', color: '#c44dff' }
        };
        const identityInfo = identityNames[this.playerIdentity];
        document.getElementById('random-identity-reveal').innerHTML = `
            <span style="color: #ccc;">你的身份是</span>
            <span style="font-size: 20px; font-weight: bold; color: ${identityInfo.color}; text-shadow: 1px 1px 3px rgba(0,0,0,0.5); margin-left: 8px;">${identityInfo.name}</span>
        `;
        
        document.getElementById('random-select-title').textContent = '随机模式 - 选择武将';
        document.getElementById('random-select-hint').textContent = '请从以下6名随机武将中选择1名：';
        document.getElementById('random-selected-label').textContent = '已选择武将';
        
        const allHeroes = Object.keys(HERO_DATABASE);
        this.randomHeroOptions = Utils.shuffle([...allHeroes]).slice(0, 6);
        this.selectedHero = null;
        
        this.renderRandomHeroGrid();
        
        document.getElementById('random-hero-select-screen').style.display = 'flex';
        document.getElementById('random-selected-hero-info').style.display = 'none';
        document.getElementById('random-hero-confirm-btn').style.opacity = '0.5';
        document.getElementById('random-hero-confirm-btn').style.pointerEvents = 'none';
        document.getElementById('start-screen').style.display = 'none';
        document.getElementById('game-container').style.display = 'flex';
    }
    
    renderRandomHeroGrid() {
        const grid = document.getElementById('random-hero-grid');
        grid.innerHTML = '';

        const factionColors = {
            shu: '#c0392b',
            wei: '#2c3e50',
            wu: '#27ae60',
            qun: '#7f8c8d'
        };

        this.randomHeroOptions.forEach(heroKey => {
            const hero = HERO_DATABASE[heroKey];
            const card = document.createElement('div');
            card.className = `random-hero-card faction-${hero.faction}`;
            card.dataset.heroKey = heroKey;
            card.style.cssText = `
                background: linear-gradient(160deg, rgba(58,38,22,0.95), rgba(28,17,9,0.95));
                border: 2px solid ${this._factionBorderColor(hero.faction)};
                border-radius: 10px;
                padding: 6px;
                cursor: pointer;
                transition: all 0.3s;
                display: flex;
                gap: 8px;
                align-items: stretch;
                overflow: hidden;
                position: relative;
            `;

            // V12：仿真实三国杀卡牌 —— 左侧头像大图+势力徽章（点击头像弹出武将详情），
            // 右侧武将名+勾玉血量+技能名标签（PC 悬停/触屏按住技能看描述）。
            // 点卡片本体只做选中，不再弹详情（用户反馈：选将时老是弹窗很烦）。
            card.innerHTML = `
                <div class="rh-avatar-wrap" title="点击查看武将详情">
                    ${hero.avatar ? `<img src="${hero.avatar}" alt="${hero.name}" onerror="this.style.display='none'">` : `<span class="rh-avatar-fallback">${hero.name[0]}</span>`}
                </div>
                <div class="rh-info">
                    <div class="rh-name-row">
                        <span class="rh-faction-badge fb-${hero.faction}">${GAME_CONSTANTS.FACTION_NAMES[hero.faction]}</span>
                        <span class="rh-name">${hero.name}</span>
                        <span class="rh-hp" title="体力上限">${'●'.repeat(Math.max(1, Math.min(hero.hp, 6)))}<span class="rh-hp-num">${hero.hp}</span></span>
                    </div>
                    <div class="rh-skills">
                        ${hero.skills.map(s => `<span class="hero-skill-chip" data-skill-name="${s.name}" title="">${s.name}</span>`).join('')}
                    </div>
                    <div class="rh-detail-hint">点头像看详情 · 悬停/按住技能看说明</div>
                </div>
            `;

            card.onclick = () => this.selectRandomHero(heroKey, card);

            // 头像点击 → 武将详情弹窗（与卡身选中分离）
            const avatarWrap = card.querySelector('.rh-avatar-wrap');
            avatarWrap.onclick = (ev) => {
                ev.stopPropagation();
                this.showHeroSelectInfo(heroKey);
            };

            // 技能标签：PC 悬停 / 触屏按住 显示技能描述 tooltip
            card.querySelectorAll('.hero-skill-chip').forEach(chip => this._bindSkillChipTooltip(chip));

            grid.appendChild(card);
        });
    }
    
    selectRandomHero(heroKey, cardElement) {
        const isOnlineMode = this.isOnlineMode;
        const isDualHero = isOnlineMode ? this.isDualHeroMode : this.isDualHeroMode;
        
        if (isDualHero) {
            this.selectRandomHeroDual(heroKey, cardElement);
            return;
        }
        
        // 移除其他卡片的选中状态（V13：恢复势力色边框，同步 selected class 与已选角标）
        document.querySelectorAll('.random-hero-card').forEach(card => {
            const hk = card.dataset.heroKey;
            const f = (hk && typeof HERO_DATABASE !== 'undefined' && HERO_DATABASE[hk]) ? HERO_DATABASE[hk].faction : null;
            card.style.borderColor = f ? this._factionBorderColor(f) : '#8b4513';
            card.style.transform = 'scale(1)';
            card.style.boxShadow = 'none';
            card.classList.remove('selected');
            const badge = card.querySelector('.hero-selected-badge');
            if (badge) badge.remove();
        });

        // 添加选中状态
        cardElement.style.borderColor = '#ffd700';
        cardElement.style.transform = 'scale(1.05)';
        cardElement.style.boxShadow = '0 0 20px rgba(255, 215, 0, 0.5)';
        cardElement.classList.add('selected');
        if (!cardElement.querySelector('.hero-selected-badge')) {
            const selBadge = document.createElement('div');
            selBadge.className = 'hero-selected-badge';
            selBadge.style.cssText = 'position: absolute; top: 4px; right: 4px; background: #ffd700; color: #000; padding: 1px 8px; border-radius: 9px; font-size: 10px; font-weight: bold; z-index: 2;';
            selBadge.textContent = '已选';
            cardElement.appendChild(selBadge);
        }

        this.selectedHero = heroKey;
        
        // 显示已选择信息
        const hero = HERO_DATABASE[heroKey];
        document.getElementById('random-selected-hero-name').textContent = hero.name;
        document.getElementById('random-selected-hero-info').style.display = 'block';

        // V12：点卡片只选中，不再弹详情（详情改由点击头像触发、技能描述由悬浮/长按触发）

        // 启用确认按钮
        const confirmBtn = document.getElementById('random-hero-confirm-btn');
        confirmBtn.style.opacity = '1';
        confirmBtn.style.pointerEvents = 'auto';
    }
    
    selectRandomHeroDual(heroKey, cardElement) {
        const selectedHeroes = this.isOnlineMode ? this.onlineSelectedHeroes : (this.selectedHeroes || []);
        const maxHeroes = 2;
        
        if (selectedHeroes.includes(heroKey)) {
            selectedHeroes.splice(selectedHeroes.indexOf(heroKey), 1);
            // V15（2026-12-09）：取消选中同步移除 selected class（选中态的 DOM 可判定标记，
            //   自动选将/外部脚本据此区分"已选/未选"，避免反复点击同一张卡死循环）
            cardElement.classList.remove('selected');
            const f = (typeof HERO_DATABASE !== 'undefined' && HERO_DATABASE[heroKey]) ? HERO_DATABASE[heroKey].faction : null;
            cardElement.style.borderColor = f ? this._factionBorderColor(f) : '#8b4513';
            cardElement.style.transform = 'scale(1)';
            cardElement.style.boxShadow = 'none';
            
            const stepBadge = cardElement.querySelector('.dual-hero-step-badge');
            if (stepBadge) stepBadge.remove();
            
            this.updateDualHeroBadges();
        } else {
            if (selectedHeroes.length >= maxHeroes) {
                this.showTip('最多选择2名武将！');
                return;
            }
            
            selectedHeroes.push(heroKey);
            cardElement.classList.add('selected');
            cardElement.style.borderColor = '#ffd700';
            cardElement.style.transform = 'scale(1.05)';
            cardElement.style.boxShadow = '0 0 20px rgba(255, 215, 0, 0.5)';
            
            const badge = document.createElement('div');
            badge.className = 'dual-hero-step-badge';
            badge.style.cssText = 'position: absolute; top: 5px; right: 5px; background: #ffd700; color: #000; width: 22px; height: 22px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: bold;';
            badge.textContent = selectedHeroes.length;
            cardElement.style.position = 'relative';
            cardElement.appendChild(badge);

            // V12：选中不再弹详情（详情改由点击头像触发）
        }
        
        if (this.isOnlineMode) {
            this.onlineSelectedHeroes = selectedHeroes;
        } else {
            this.selectedHeroes = selectedHeroes;
        }
        
        const selectedNames = selectedHeroes.map(key => HERO_DATABASE[key]?.name || key).join('、');
        document.getElementById('random-selected-hero-name').textContent = selectedNames || '未选择';
        document.getElementById('random-selected-hero-info').style.display = 'block';
        
        const confirmBtn = document.getElementById('random-hero-confirm-btn');
        if (selectedHeroes.length === maxHeroes) {
            confirmBtn.style.opacity = '1';
            confirmBtn.style.pointerEvents = 'auto';
        } else {
            confirmBtn.style.opacity = '0.5';
            confirmBtn.style.pointerEvents = 'none';
        }
    }
    
    updateDualHeroBadges() {
        const selectedHeroes = this.isOnlineMode ? this.onlineSelectedHeroes : (this.selectedHeroes || []);
        document.querySelectorAll('.random-hero-card').forEach(card => {
            const heroKey = card.dataset.heroKey;
            // V15：重绘角标时同步 selected class（DOM 可判定的选中态，与视觉边框一致）
            card.classList.toggle('selected', selectedHeroes.includes(heroKey));
            const existingBadge = card.querySelector('.dual-hero-step-badge');
            if (existingBadge) existingBadge.remove();
            
            if (selectedHeroes.includes(heroKey)) {
                const badge = document.createElement('div');
                badge.className = 'dual-hero-step-badge';
                badge.style.cssText = 'position: absolute; top: 5px; right: 5px; background: #ffd700; color: #000; width: 22px; height: 22px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: bold;';
                badge.textContent = selectedHeroes.indexOf(heroKey) + 1;
                card.appendChild(badge);
            }
        });
    }
    
    async confirmRandomHeroSelection() {
        if (this.isDualHeroMode) {
            this.confirmDualHeroRandomSelection();
            return;
        }
        
        if (!this.selectedHero) {
            this.showTip('请先选择一个武将！');
            return;
        }
        
        document.getElementById('random-hero-select-screen').style.display = 'none';
        document.getElementById('start-screen').style.display = 'none';
        document.getElementById('game-container').style.display = 'flex';
        
        try {
            soundManager.init();
            soundManager.resume();
        } catch (e) {
            console.log('声效初始化失败:', e);
        }
        
        try {
            this.initGameWithRandomMode();
            this.gameState = 'playing';
            this.log('游戏开始！', 'system');
            await this.startTurn();
        } catch (e) {
            console.error('游戏初始化失败:', e);
            alert('游戏初始化失败，请刷新页面重试');
        }
    }
    
    backFromRandomHeroSelect() {
        document.getElementById('random-hero-select-screen').style.display = 'none';
        document.getElementById('game-container').style.display = 'none';
        document.getElementById('start-screen').style.display = 'flex';
        document.getElementById('identity-player-select').style.display = 'flex';
        this.selectedHero = null;
        this.playerIdentity = null;
        this.randomHeroOptions = [];
        this.selectedHeroes = [];
        this.primaryHeroKey = null;
        this.secondaryHeroKey = null;
        this.dualHeroOptions = [];
    }
    
    async startGame() {
        console.log('startGame called');
        if (!this.selectedHero) {
            this.showTip('请先选择一个武将！');
            return;
        }
        
        console.log('selectedHero:', this.selectedHero);
        
        // 在用户点击后初始化音频（浏览器策略要求）
        try {
            if (soundManager) {
                soundManager.init();
                soundManager.resume();
            }
        } catch (e) {
            console.log('声效初始化失败:', e);
        }
        
        try {
            console.log('hiding start screen');
            document.getElementById('start-screen').style.display = 'none';
            console.log('showing game container');
            document.getElementById('game-container').style.display = 'flex';
            
            console.log('initializing game');
            this.initGame();
            console.log('setting game state');
            this.gameState = 'playing';
            // 2V2：开局先播组队动画（跟随 AnimationSpeed 加速，但不提供跳过）
            if (this.gameMode === '2v2') {
                const teams = this.getTeamFormationTeams();
                if (teams.blue.length && teams.red.length) {
                    await this.playTeamFormationAnimation(teams);
                }
            }
            this.log('游戏开始！', 'system');
            console.log('starting turn');
            await this.startTurn();
            console.log('startGame complete');
        } catch (e) {
            console.error('游戏初始化失败:', e);
            alert('游戏初始化失败，请刷新页面重试');
        }
    }
    
    initGame() {
        this.deck = new Deck(this);
        
        const heroKeys = Object.keys(HERO_DATABASE);
        let selectedHeroes = [];
        
        let playerCount = CONFIG.PLAYER_COUNT;
        if (this.gameMode === 'identity') {
            playerCount = this.identityPlayerCount;
        }
        
        selectedHeroes.push(this.selectedHero);
        
        const remainingHeroes = heroKeys.filter(k => k !== this.selectedHero);
        const otherHeroes = Utils.shuffle(remainingHeroes).slice(0, playerCount - 1);
        selectedHeroes = selectedHeroes.concat(otherHeroes);
        
        let positions = [0, 1, 2, 3];
        let shuffledPositions = [];
        if (this.gameMode === '2v2') {
            shuffledPositions = Utils.shuffle([...positions]);
        }
        
        let roles = [];
        if (this.gameMode === 'identity') {
            roles = this.generateRoles(playerCount);
        }
        
        for (let i = 0; i < playerCount; i++) {
            const isAI = i !== 0;
            const player = new Player(i, selectedHeroes[i], isAI);
            
            if (this.gameMode === '2v2') {
                const positionInShuffle = shuffledPositions.indexOf(i);
                if (positionInShuffle === 0 || positionInShuffle === 2) {
                    player.team = 'blue';
                    player.role = 'loyalist';
                } else {
                    player.team = 'red';
                    player.role = 'rebel';
                }
            }
            
            if (this.gameMode === 'identity') {
                player.role = roles[i];
                if (player.role === 'lord') {
                    player.maxHp += 1;
                    player.hp = player.maxHp;
                }
            }
            
            this.players.push(player);
            
            if (!isAI) {
                this.humanPlayer = player;
            }
        }
        
        // 先设置玩家位置，再摸牌（确保动画目标位置正确）
        this.setupPlayerPositions(playerCount);
        
        // 初始摸牌
        for (const player of this.players) {
            player.draw(this.deck, CONFIG.INITIAL_CARDS, this);
        }
        
        // 身份模式：由主公开始；非身份模式：随机选择起始玩家
        if (this.gameMode === 'identity') {
            // 找到主公的索引
            const lordIndex = this.players.findIndex(p => p.role === 'lord');
            if (lordIndex !== -1) {
                this.currentPlayerIndex = lordIndex;
            }
            this.players.forEach(p => {
                if (p.isAI && p.advancedAI) {
                    p.advancedAI.initIdentityProbabilities(this);
                }
            });
        } else {
            // 非身份模式：随机选择起始玩家
            this.currentPlayerIndex = Math.floor(Math.random() * this.players.length);
        }
        this.roundStartIndex = this.currentPlayerIndex;
        
        this.updateUI();
    }
    
    // 自定义模式游戏初始化
    initGameWithCustomConfig() {
        this.deck = new Deck(this);
        const playerCount = this.identityPlayerCount;
        
        // 使用自定义配置创建玩家
        for (let i = 0; i < playerCount; i++) {
            const config = this.customConfig.players[i];
            const isAI = i !== 0;
            const player = new Player(i, config.hero, isAI);
            
            // 设置身份
            player.role = config.identity;
            if (player.role === 'lord') {
                player.maxHp += 1;
                player.hp = player.maxHp;
            }
            
            this.players.push(player);
            
            if (!isAI) {
                this.humanPlayer = player;
            }
        }
        
        // 先设置玩家位置，再摸牌（确保动画目标位置正确）
        this.setupPlayerPositions(playerCount);
        
        // 初始摸牌
        for (const player of this.players) {
            player.draw(this.deck, CONFIG.INITIAL_CARDS, this);
        }
        
        // 身份模式：由主公开始
        const lordIndex = this.players.findIndex(p => p.role === 'lord');
        if (lordIndex !== -1) {
            this.currentPlayerIndex = lordIndex;
        }
        this.roundStartIndex = this.currentPlayerIndex;
        
        // 初始化AI身份推理
        this.players.forEach(p => {
            if (p.isAI && p.advancedAI) {
                p.advancedAI.initIdentityProbabilities(this);
            }
        });
        
        this.updateUI();
    }
    
    // 随机模式游戏初始化
    initGameWithRandomMode() {
        this.players = [];
        this.deck = new Deck(this);
        const playerCount = this.identityPlayerCount;
        
        // 生成身份分配（玩家身份已确定）
        const roles = this.generateRolesWithFixedPlayerIdentity(playerCount, this.playerIdentity);
        
        // 准备武将列表
        const heroKeys = Object.keys(HERO_DATABASE);
        let selectedHeroes = [];
        
        // 玩家武将已选择
        selectedHeroes.push(this.selectedHero);
        
        // 为AI随机选择武将（排除玩家已选的）
        const remainingHeroes = heroKeys.filter(k => k !== this.selectedHero);
        const otherHeroes = Utils.shuffle(remainingHeroes).slice(0, playerCount - 1);
        selectedHeroes = selectedHeroes.concat(otherHeroes);
        
        // 创建玩家
        for (let i = 0; i < playerCount; i++) {
            const isAI = i !== 0;
            const player = new Player(i, selectedHeroes[i], isAI);
            
            // 设置身份
            player.role = roles[i];
            if (player.role === 'lord') {
                player.maxHp += 1;
                player.hp = player.maxHp;
            }
            
            this.players.push(player);
            
            if (!isAI) {
                this.humanPlayer = player;
            }
        }
        
        // 先设置玩家位置，再摸牌（确保动画目标位置正确）
        this.setupPlayerPositions(playerCount);
        
        // 初始摸牌
        for (const player of this.players) {
            player.draw(this.deck, CONFIG.INITIAL_CARDS, this);
        }
        
        // 身份模式：由主公开始
        const lordIndex = this.players.findIndex(p => p.role === 'lord');
        if (lordIndex !== -1) {
            this.currentPlayerIndex = lordIndex;
        }
        this.roundStartIndex = this.currentPlayerIndex;
        
        // 初始化AI身份推理
        this.players.forEach(p => {
            if (p.isAI && p.advancedAI) {
                p.advancedAI.initIdentityProbabilities(this);
            }
        });
        
        this.updateUI();
    }
    
    toggleDualHeroMode() {
        this.isDualHeroMode = !this.isDualHeroMode;
        this.updateDualHeroModeUI();
    }
    
    updateDualHeroModeUI() {
        const toggle = document.getElementById('dual-hero-toggle');
        const label = document.getElementById('dual-hero-label');
        
        if (toggle) {
            toggle.checked = this.isDualHeroMode;
        }
        if (label) {
            label.textContent = this.isDualHeroMode ? '双武将' : '单武将';
        }
    }
    
    showDualHeroRandomSelectScreen() {
        const roles = this.generateRoles(this.identityPlayerCount);
        const randomIndex = Utils.randomInt(0, roles.length - 1);
        this.playerIdentity = roles[randomIndex];
        
        const identityNames = {
            lord: { name: '主公', color: '#ff6b6b' },
            loyalist: { name: '忠臣', color: '#4ecdc4' },
            rebel: { name: '反贼', color: '#ffe66d' },
            traitor: { name: '内奸', color: '#c44dff' }
        };
        const identityInfo = identityNames[this.playerIdentity];
        document.getElementById('random-identity-reveal').innerHTML = `
            <span style="color: #ccc;">你的身份是</span>
            <span style="font-size: 20px; font-weight: bold; color: ${identityInfo.color}; text-shadow: 1px 1px 3px rgba(0,0,0,0.5); margin-left: 8px;">${identityInfo.name}</span>
        `;
        
        document.getElementById('random-select-title').textContent = '双武将随机模式 - 选择武将';
        document.getElementById('random-select-hint').textContent = `请从以下${DUAL_HERO_CONFIG.RANDOM_HERO_OPTIONS_COUNT}名随机武将中选择2名（第一个选中的为主将）：`;
        document.getElementById('random-selected-label').textContent = '已选择武将组合';
        
        const allHeroes = Object.keys(HERO_DATABASE);
        this.dualHeroOptions = Utils.shuffle([...allHeroes]).slice(0, DUAL_HERO_CONFIG.RANDOM_HERO_OPTIONS_COUNT);
        this.selectedHeroes = [];
        this.primaryHeroKey = null;
        this.secondaryHeroKey = null;
        
        this.renderDualHeroRandomGrid();
        
        document.getElementById('random-hero-select-screen').style.display = 'flex';
        document.getElementById('random-selected-hero-info').style.display = 'none';
        document.getElementById('random-hero-confirm-btn').style.opacity = '0.5';
        document.getElementById('random-hero-confirm-btn').style.pointerEvents = 'none';
        document.getElementById('start-screen').style.display = 'none';
        document.getElementById('game-container').style.display = 'flex';
    }
    
    renderDualHeroRandomGrid() {
        const grid = document.getElementById('random-hero-grid');
        grid.innerHTML = '';

        this.dualHeroOptions.forEach(heroKey => {
            const hero = HERO_DATABASE[heroKey];
            const isSelected = this.selectedHeroes.includes(heroKey);
            const isPrimary = this.primaryHeroKey === heroKey;
            const isSecondary = this.secondaryHeroKey === heroKey;

            const card = document.createElement('div');
            // V15（2026-12-09）：补 selected class——双将卡选中态此前只有金色边框（style 内联），
            //   自动选将与外部脚本无法通过 DOM 状态判断已选卡，会反复点击同一张卡
            //   导致永远选不满两张、选将流程卡死（单将卡 V13 已修，双将卡是独立渲染路径）
            card.className = `dual-hero-card faction-${hero.faction}${isSelected ? ' selected' : ''}`;
            card.dataset.heroKey = heroKey;
            card.style.cssText = `
                background: linear-gradient(160deg, rgba(58,38,22,0.95), rgba(28,17,9,0.95));
                border: 2px solid ${isSelected ? '#ffd700' : this._factionBorderColor(hero.faction)};
                border-radius: 10px;
                padding: 6px;
                cursor: pointer;
                transition: all 0.3s;
                display: flex;
                gap: 8px;
                align-items: stretch;
                overflow: hidden;
                position: relative;
                ${isSelected ? 'box-shadow: 0 0 20px rgba(255, 215, 0, 0.5);' : ''}
            `;

            let selectionBadge = '';
            if (isPrimary) {
                selectionBadge = '<div style="position: absolute; top: 3px; right: 3px; background: #ff6b6b; color: white; padding: 1px 7px; border-radius: 10px; font-size: 10px; z-index: 2;">主将</div>';
            } else if (isSecondary) {
                selectionBadge = '<div style="position: absolute; top: 3px; right: 3px; background: #3498db; color: white; padding: 1px 7px; border-radius: 10px; font-size: 10px; z-index: 2;">副将</div>';
            }

            // V12：与单将选将卡同款仿真实卡牌结构（头像+势力徽章=详情入口，技能 chip=悬浮/长按描述）
            card.innerHTML = `
                ${selectionBadge}
                <div class="rh-avatar-wrap" title="点击查看武将详情">
                    ${hero.avatar ? `<img src="${hero.avatar}" alt="${hero.name}" onerror="this.style.display='none'">` : `<span class="rh-avatar-fallback">${hero.name[0]}</span>`}
                </div>
                <div class="rh-info">
                    <div class="rh-name-row">
                        <span class="rh-faction-badge fb-${hero.faction}">${GAME_CONSTANTS.FACTION_NAMES[hero.faction]}</span>
                        <span class="rh-name">${hero.name}</span>
                        <span class="rh-hp" title="体力上限">${'●'.repeat(Math.max(1, Math.min(hero.hp, 6)))}<span class="rh-hp-num">${hero.hp}</span></span>
                    </div>
                    <div class="rh-skills">
                        ${hero.skills.map(s => `<span class="hero-skill-chip" data-skill-name="${s.name}">${s.name}</span>`).join('')}
                    </div>
                    <div class="rh-detail-hint">点头像看详情 · 悬停/按住技能看说明</div>
                </div>
            `;

            card.onclick = () => this.selectDualHero(heroKey, card);

            const avatarWrap = card.querySelector('.rh-avatar-wrap');
            avatarWrap.onclick = (ev) => {
                ev.stopPropagation();
                this.showHeroSelectInfo(heroKey);
            };

            card.querySelectorAll('.hero-skill-chip').forEach(chip => this._bindSkillChipTooltip(chip));

            grid.appendChild(card);
        });
    }
    
    selectDualHero(heroKey, cardElement) {
        if (this.selectedHeroes.includes(heroKey)) {
            if (this.primaryHeroKey === heroKey) {
                this.primaryHeroKey = this.secondaryHeroKey;
                this.secondaryHeroKey = null;
                this.selectedHeroes = this.selectedHeroes.filter(k => k !== heroKey);
            } else if (this.secondaryHeroKey === heroKey) {
                this.secondaryHeroKey = null;
                this.selectedHeroes = this.selectedHeroes.filter(k => k !== heroKey);
            }
        } else {
            if (this.selectedHeroes.length < 2) {
                this.selectedHeroes.push(heroKey);
                if (!this.primaryHeroKey) {
                    this.primaryHeroKey = heroKey;
                } else {
                    this.secondaryHeroKey = heroKey;
                }
                // V12：选中不再弹详情（详情改由点击头像触发）
            }
        }
        
        this.renderDualHeroRandomGrid();
        this.updateDualHeroSelectionInfo();
    }
    
    updateDualHeroSelectionInfo() {
        const infoDiv = document.getElementById('random-selected-hero-info');
        const nameDiv = document.getElementById('random-selected-hero-name');
        const confirmBtn = document.getElementById('random-hero-confirm-btn');
        
        if (this.selectedHeroes.length === 2 && this.primaryHeroKey && this.secondaryHeroKey) {
            const primaryHero = HERO_DATABASE[this.primaryHeroKey];
            const secondaryHero = HERO_DATABASE[this.secondaryHeroKey];
            const heroesData = [primaryHero, secondaryHero];
            const totalHp = calculateDualHeroHP(heroesData);
            
            nameDiv.innerHTML = `
                <div style="display: flex; align-items: center; justify-content: center; gap: 10px;">
                    <span style="color: #ff6b6b;">${primaryHero.name}(主)</span>
                    <span style="color: #aaa;">+</span>
                    <span style="color: #3498db;">${secondaryHero.name}(副)</span>
                </div>
                <div style="font-size: 14px; color: #aaa; margin-top: 5px;">总血量: ${totalHp}</div>
            `;
            infoDiv.style.display = 'block';
            confirmBtn.style.opacity = '1';
            confirmBtn.style.pointerEvents = 'auto';
        } else if (this.selectedHeroes.length === 1) {
            const hero = HERO_DATABASE[this.selectedHeroes[0]];
            nameDiv.innerHTML = `已选择: ${hero.name}，请再选择一个武将`;
            infoDiv.style.display = 'block';
            confirmBtn.style.opacity = '0.5';
            confirmBtn.style.pointerEvents = 'none';
        } else {
            infoDiv.style.display = 'none';
            confirmBtn.style.opacity = '0.5';
            confirmBtn.style.pointerEvents = 'none';
        }
    }
    
    async confirmDualHeroRandomSelection() {
        if (this.selectedHeroes.length !== 2 || !this.primaryHeroKey || !this.secondaryHeroKey) {
            this.showTip('请选择2个武将！');
            return;
        }
        
        this.selectedHero = [this.primaryHeroKey, this.secondaryHeroKey];
        
        document.getElementById('random-hero-select-screen').style.display = 'none';
        document.getElementById('start-screen').style.display = 'none';
        document.getElementById('game-container').style.display = 'flex';
        
        try {
            soundManager.init();
            soundManager.resume();
        } catch (e) {
            console.log('声效初始化失败:', e);
        }
        
        try {
            this.initGameWithDualHeroRandomMode();
            this.gameState = 'playing';
            this.log('游戏开始！', 'system');
            await this.startTurn();
        } catch (e) {
            console.error('游戏初始化失败:', e);
            console.error('错误堆栈:', e.stack);
            alert('游戏初始化失败: ' + e.message + '\n请打开浏览器控制台查看详细错误');
        }
    }
    
    initGameWithDualHeroRandomMode() {
        this.deck = new Deck(this);
        const playerCount = this.identityPlayerCount;
        
        const roles = this.generateRolesWithFixedPlayerIdentity(playerCount, this.playerIdentity);
        
        const heroKeys = Object.keys(HERO_DATABASE);
        const usedHeroKeys = new Set(this.selectedHeroes);
        
        for (let i = 0; i < playerCount; i++) {
            const isAI = i !== 0;
            let playerHeroes;
            
            if (!isAI) {
                playerHeroes = [this.primaryHeroKey, this.secondaryHeroKey];
            } else {
                const availableHeroes = heroKeys.filter(k => !usedHeroKeys.has(k));
                if (availableHeroes.length < 2) {
                    usedHeroKeys.clear();
                    this.selectedHeroes.forEach(key => usedHeroKeys.add(key));
                    availableHeroes.push(...heroKeys.filter(k => !usedHeroKeys.has(k)));
                }
                const shuffledAvailable = Utils.shuffle([...availableHeroes]);
                playerHeroes = [shuffledAvailable[0], shuffledAvailable[1]];
                usedHeroKeys.add(playerHeroes[0]);
                usedHeroKeys.add(playerHeroes[1]);
            }
            const player = new Player(i, playerHeroes, isAI, true);
            
            if (isAI) {
                player.initAdvancedAI();
            }
            
            player.role = roles[i];
            if (player.role === 'lord') {
                player.maxHp += 1;
                player.hp = player.maxHp;
            }
            
            this.players.push(player);
            
            if (!isAI) {
                this.humanPlayer = player;
            }
        }
        
        this.setupPlayerPositions(playerCount);
        
        for (const player of this.players) {
            player.draw(this.deck, CONFIG.INITIAL_CARDS, this);
        }
        
        const lordIndex = this.players.findIndex(p => p.role === 'lord');
        if (lordIndex !== -1) {
            this.currentPlayerIndex = lordIndex;
        }
        this.roundStartIndex = this.currentPlayerIndex;
        
        this.players.forEach(p => {
            if (p.isAI && p.advancedAI) {
                p.advancedAI.initIdentityProbabilities(this);
            }
        });
        
        this.updateUI();
    }
    
    showDualHeroCustomSelectScreen() {
        this.showCustomConfigScreen();
    }
    
    renderDualHeroCustomPlayerConfigs() {
        const container = document.getElementById('custom-player-configs');
        container.innerHTML = '';
        
        const count = this.identityPlayerCount;
        const config = this.identityConfig[count];
        
        if (!this.customConfig) {
            this.customConfig = {
                players: []
            };
            for (let i = 0; i < count; i++) {
                this.customConfig.players.push({
                    index: i,
                    isAI: i !== 0,
                    identity: i === 0 ? 'lord' : null,
                    heroes: [],
                    primaryHero: null,
                    secondaryHero: null
                });
            }
        }
        
        for (let i = 0; i < count; i++) {
            const playerConfig = this.customConfig.players[i];
            const row = document.createElement('div');
            row.style.cssText = 'display: flex; align-items: center; gap: 15px; padding: 12px; background: rgba(0,0,0,0.4); border-radius: 8px; border: 1px solid #8b4513;';
            
            const playerLabel = i === 0 ? '玩家' : `电脑 ${i}`;
            const identityOptions = this.getIdentityOptions(config);
            
            const primaryHero = playerConfig.primaryHero ? HERO_DATABASE[playerConfig.primaryHero] : null;
            const secondaryHero = playerConfig.secondaryHero ? HERO_DATABASE[playerConfig.secondaryHero] : null;
            
            row.innerHTML = `
                <div style="width: 80px; font-weight: bold; color: #ffd700;">${playerLabel}</div>
                <div style="flex: 1;">
                    <select id="identity-select-${i}" onchange="game.updateCustomIdentity(${i}, this.value)" 
                        style="padding: 8px 12px; background: rgba(0,0,0,0.5); border: 1px solid #8b4513; border-radius: 5px; color: #fff; font-size: 14px; cursor: pointer;">
                        ${identityOptions.map(opt => `<option value="${opt.value}" ${playerConfig.identity === opt.value ? 'selected' : ''}>${opt.label}</option>`).join('')}
                    </select>
                </div>
                <div style="flex: 2; cursor: pointer; display: flex; gap: 5px;">
                    <div id="hero-primary-${i}" style="flex: 1; padding: 8px 12px; background: rgba(0,0,0,0.5); border: 1px solid #8b4513; border-radius: 5px; min-height: 44px;" onclick="game.openDualHeroSelectModal(${i}, 'primary')">
                        ${primaryHero ? `
                            <div style="color: #ff6b6b; font-weight: bold;">主: ${primaryHero.name}</div>
                            <div style="font-size: 11px; color: #aaa;">${GAME_CONSTANTS.FACTION_NAMES[primaryHero.faction]} | ${primaryHero.hp}血</div>
                        ` : `<div style="color: #888; font-style: italic;">选择主将</div>`}
                    </div>
                    <div id="hero-secondary-${i}" style="flex: 1; padding: 8px 12px; background: rgba(0,0,0,0.5); border: 1px solid #8b4513; border-radius: 5px; min-height: 44px;" onclick="game.openDualHeroSelectModal(${i}, 'secondary')">
                        ${secondaryHero ? `
                            <div style="color: #3498db; font-weight: bold;">副: ${secondaryHero.name}</div>
                            <div style="font-size: 11px; color: #aaa;">${GAME_CONSTANTS.FACTION_NAMES[secondaryHero.faction]} | ${secondaryHero.hp}血</div>
                        ` : `<div style="color: #888; font-style: italic;">选择副将</div>`}
                    </div>
                </div>
            `;
            
            container.appendChild(row);
        }
    }
    
    openDualHeroSelectModal(playerIndex, slot) {
        this.currentSelectingPlayerIndex = playerIndex;
        this.currentSelectingSlot = slot;
        this.currentHeroFilter = 'all';
        this.tempSelectedHero = null;
        
        const modal = document.getElementById('hero-select-modal');
        modal.style.display = 'flex';
        
        this.renderDualHeroModalGrid();
        this.updateHeroModalSelected();
    }
    
    renderDualHeroModalGrid() {
        const grid = document.getElementById('hero-modal-grid');
        grid.innerHTML = '';
        
        const factionColors = {
            shu: '#c0392b',
            wei: '#2c3e50',
            wu: '#27ae60',
            qun: '#7f8c8d'
        };
        
        const usedHeroes = new Set();
        if (this.customConfig) {
            this.customConfig.players.forEach((p, idx) => {
                // 其他玩家已选的武将都不能选
                if (idx !== this.currentSelectingPlayerIndex) {
                    if (p.primaryHero) usedHeroes.add(p.primaryHero);
                    if (p.secondaryHero) usedHeroes.add(p.secondaryHero);
                }
                // 当前玩家：主副将不能相同
                if (idx === this.currentSelectingPlayerIndex) {
                    if (this.currentSelectingSlot === 'primary' && p.secondaryHero) {
                        usedHeroes.add(p.secondaryHero);
                    } else if (this.currentSelectingSlot === 'secondary' && p.primaryHero) {
                        usedHeroes.add(p.primaryHero);
                    }
                }
            });
        }
        
        let heroes = Object.entries(HERO_DATABASE);
        if (this.currentHeroFilter !== 'all') {
            heroes = heroes.filter(([key, hero]) => hero.faction === this.currentHeroFilter);
        }
        
        heroes.forEach(([heroKey, hero]) => {
            const isUsed = usedHeroes.has(heroKey);
            const isSelected = this.tempSelectedHero === heroKey;
            
            const card = document.createElement('div');
            card.className = `hero-modal-card faction-${hero.faction}`;
            card.style.cssText = `
                background: linear-gradient(145deg, rgba(44,24,16,0.9), rgba(26,15,8,0.9));
                border: 2px solid ${isSelected ? '#ffd700' : (isUsed ? '#555' : '#8b4513')};
                border-radius: 10px;
                padding: 12px;
                cursor: ${isUsed ? 'not-allowed' : 'pointer'};
                transition: all 0.3s;
                opacity: ${isUsed ? '0.5' : '1'};
            `;
            
            card.innerHTML = `
                <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 8px;">
                    <div style="width: 50px; height: 50px; border-radius: 50%; background: ${factionColors[hero.faction]}; display: flex; align-items: center; justify-content: center; font-size: 20px; color: white; font-weight: bold; flex-shrink: 0;">
                        ${hero.avatar ? `<img src="${hero.avatar}" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;" onerror="this.parentElement.innerText='${hero.name[0]}'">` : hero.name[0]}
                    </div>
                    <div style="flex: 1; min-width: 0;">
                        <div style="font-size: 16px; font-weight: bold; color: #ffd700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${hero.name}</div>
                        <div style="font-size: 11px; color: #aaa;">${GAME_CONSTANTS.FACTION_NAMES[hero.faction]} | ${hero.hp}血</div>
                    </div>
                </div>
                <div style="font-size: 11px; color: #888; line-height: 1.4;">
                    ${hero.skills.map(s => `<span style="color: #d4af37;">${s.name}</span>: ${s.description}`).join('<br>')}
                </div>
                ${isUsed ? '<div style="position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); background: rgba(0,0,0,0.8); padding: 5px 10px; border-radius: 5px; font-size: 12px; color: #e74c3c;">已被选择</div>' : ''}
            `;
            
            if (!isUsed) {
                card.onclick = () => this.selectHeroInModal(heroKey);
            }
            
            grid.appendChild(card);
        });
    }
    
    confirmDualHeroModalSelection() {
        if (!this.tempSelectedHero || this.currentSelectingPlayerIndex === null || !this.currentSelectingSlot) return;
        
        const playerConfig = this.customConfig.players[this.currentSelectingPlayerIndex];
        
        // 检查主副将是否相同
        if (this.currentSelectingSlot === 'primary' && this.tempSelectedHero === playerConfig.secondaryHero) {
            this.showTip('主将和副将不能选择相同的武将！');
            return;
        }
        if (this.currentSelectingSlot === 'secondary' && this.tempSelectedHero === playerConfig.primaryHero) {
            this.showTip('主将和副将不能选择相同的武将！');
            return;
        }
        
        if (this.currentSelectingSlot === 'primary') {
            playerConfig.primaryHero = this.tempSelectedHero;
        } else {
            playerConfig.secondaryHero = this.tempSelectedHero;
        }
        
        if (playerConfig.primaryHero && playerConfig.secondaryHero) {
            playerConfig.heroes = [playerConfig.primaryHero, playerConfig.secondaryHero];
        }
        
        this.renderDualHeroCustomPlayerConfigs();
        this.hideCustomConfigError();
        this.closeHeroSelectModal();
    }
    
    validateDualHeroCustomConfig() {
        const count = this.identityPlayerCount;
        const config = this.identityConfig[count];
        const players = this.customConfig.players;
        
        for (let i = 0; i < count; i++) {
            const player = players[i];
            if (!player.identity) {
                return { valid: false, message: `请为${i === 0 ? '玩家' : '电脑 ' + i}选择身份` };
            }
            if (!player.primaryHero || !player.secondaryHero) {
                return { valid: false, message: `请为${i === 0 ? '玩家' : '电脑 ' + i}选择主将和副将` };
            }
        }
        
        const identityCounts = { lord: 0, loyalist: 0, rebel: 0, traitor: 0 };
        players.forEach(p => {
            if (p.identity) identityCounts[p.identity]++;
        });
        
        if (identityCounts.lord !== 1) {
            return { valid: false, message: '必须且只能有1名主公' };
        }
        
        if (identityCounts.loyalist !== config.loyalist) {
            return { valid: false, message: `忠臣数量应为 ${config.loyalist} 名` };
        }
        if (identityCounts.rebel !== config.rebel) {
            return { valid: false, message: `反贼数量应为 ${config.rebel} 名` };
        }
        if (identityCounts.traitor !== config.traitor) {
            return { valid: false, message: `内奸数量应为 ${config.traitor} 名` };
        }
        
        const allHeroKeys = [];
        players.forEach(p => {
            if (p.primaryHero) allHeroKeys.push(p.primaryHero);
            if (p.secondaryHero) allHeroKeys.push(p.secondaryHero);
        });
        const uniqueHeroes = [...new Set(allHeroKeys)];
        if (uniqueHeroes.length !== allHeroKeys.length) {
            return { valid: false, message: '不能选择重复的武将' };
        }
        
        return { valid: true };
    }
    
    autoFillDualHeroCustomConfig() {
        const count = this.identityPlayerCount;
        const config = this.identityConfig[count];
        const players = this.customConfig.players;
        
        // 收集已使用的武将
        const usedHeroes = new Set();
        players.forEach(p => {
            if (p.primaryHero) usedHeroes.add(p.primaryHero);
            if (p.secondaryHero) usedHeroes.add(p.secondaryHero);
        });
        
        // 收集已分配的身份
        const usedIdentities = { lord: false, loyalist: 0, rebel: 0, traitor: 0 };
        let lordIndex = -1;
        players.forEach((p, idx) => {
            if (p.identity === 'lord') {
                usedIdentities.lord = true;
                lordIndex = idx;
            } else if (p.identity) {
                usedIdentities[p.identity]++;
            }
        });
        
        // 为每个AI玩家自动填充
        for (let i = 0; i < count; i++) {
            const player = players[i];
            
            // 自动分配身份
            if (!player.identity) {
                if (i === 0 && !usedIdentities.lord) {
                    // 玩家默认主公
                    player.identity = 'lord';
                    usedIdentities.lord = true;
                } else {
                    // 随机分配剩余身份
                    const availableIdentities = [];
                    if (!usedIdentities.lord) availableIdentities.push('lord');
                    if (usedIdentities.loyalist < config.loyalist) availableIdentities.push('loyalist');
                    if (usedIdentities.rebel < config.rebel) availableIdentities.push('rebel');
                    if (usedIdentities.traitor < config.traitor) availableIdentities.push('traitor');
                    
                    if (availableIdentities.length > 0) {
                        const randomIdentity = availableIdentities[Math.floor(Math.random() * availableIdentities.length)];
                        player.identity = randomIdentity;
                        if (randomIdentity === 'lord') {
                            usedIdentities.lord = true;
                        } else {
                            usedIdentities[randomIdentity]++;
                        }
                    }
                }
            }
            
            // 自动随机选择武将
            const allHeroKeys = Object.keys(HERO_DATABASE);
            const availableHeroes = allHeroKeys.filter(key => !usedHeroes.has(key));
            
            // 选择主将
            if (!player.primaryHero && availableHeroes.length > 0) {
                const randomIndex = Math.floor(Math.random() * availableHeroes.length);
                player.primaryHero = availableHeroes[randomIndex];
                usedHeroes.add(player.primaryHero);
                availableHeroes.splice(randomIndex, 1);
            }
            
            // 选择副将
            if (!player.secondaryHero && availableHeroes.length > 0) {
                const randomIndex = Math.floor(Math.random() * availableHeroes.length);
                player.secondaryHero = availableHeroes[randomIndex];
                usedHeroes.add(player.secondaryHero);
            }
        }
        
        // 更新UI显示
        this.renderDualHeroCustomPlayerConfigs();
    }
    
    initGameWithDualHeroCustomConfig() {
        this.deck = new Deck(this);
        const playerCount = this.identityPlayerCount;
        
        for (let i = 0; i < playerCount; i++) {
            const config = this.customConfig.players[i];
            const isAI = i !== 0;
            const playerHeroes = [config.primaryHero, config.secondaryHero];
            
            const player = new Player(i, playerHeroes, isAI, true);
            
            if (isAI) {
                player.initAdvancedAI();
            }
            
            player.role = config.identity;
            if (player.role === 'lord') {
                player.maxHp += 1;
                player.hp = player.maxHp;
            }
            
            this.players.push(player);
            
            if (!isAI) {
                this.humanPlayer = player;
            }
        }
        
        this.setupPlayerPositions(playerCount);
        
        for (const player of this.players) {
            player.draw(this.deck, CONFIG.INITIAL_CARDS, this);
        }
        
        const lordIndex = this.players.findIndex(p => p.role === 'lord');
        if (lordIndex !== -1) {
            this.currentPlayerIndex = lordIndex;
        }
        this.roundStartIndex = this.currentPlayerIndex;
        
        this.players.forEach(p => {
            if (p.isAI && p.advancedAI) {
                p.advancedAI.initIdentityProbabilities(this);
            }
        });
        
        this.updateUI();
    }
    
    generateRolesWithFixedPlayerIdentity(count, playerIdentity) {
        const config = this.identityConfig[count];
        let roles = [];
        
        // 先生成完整的身份列表
        roles.push('lord');
        for (let i = 0; i < config.loyalist; i++) roles.push('loyalist');
        for (let i = 0; i < config.rebel; i++) roles.push('rebel');
        for (let i = 0; i < config.traitor; i++) roles.push('traitor');
        
        // 确保玩家身份在列表中
        const playerIdentityIndex = roles.indexOf(playerIdentity);
        if (playerIdentityIndex === -1) {
            // 如果玩家身份不在列表中（异常情况），使用默认生成
            return this.generateRoles(count);
        }
        
        // 移除玩家身份
        roles.splice(playerIdentityIndex, 1);
        
        // 随机打乱剩余身份
        const shuffled = Utils.shuffle(roles);
        
        // 将玩家身份放在第0位
        shuffled.unshift(playerIdentity);
        
        return shuffled;
    }
    
    generateRoles(count) {
        const config = this.identityConfig[count];
        let roles = [];
        
        roles.push('lord');
        
        for (let i = 0; i < config.loyalist; i++) {
            roles.push('loyalist');
        }
        for (let i = 0; i < config.rebel; i++) {
            roles.push('rebel');
        }
        for (let i = 0; i < config.traitor; i++) {
            roles.push('traitor');
        }
        
        const lord = roles.shift();
        const shuffled = Utils.shuffle(roles);
        shuffled.unshift(lord);
        
        return shuffled;
    }
    
    setupPlayerPositions(count) {
        // 写入人数槽位标记：force-landscape CSS 据此区分 7/8 人局的双列缩放布局
        // （不能用 :has 判断槽位 class——隐藏槽位的初始 class 会导致误判）
        const mainAreaEl = document.getElementById('main-area');
        if (mainAreaEl) {
            mainAreaEl.dataset.slotCount = String(count);
        }
        // 同步到 body：#game-info-panel / #game-log 挂在 game-container 下（main-area 之外），
        // 后代选择器够不到 main-area 的标记，用 body 级标记控制 6 人局的专属定位
        document.body.dataset.slotCount = String(count);
        for (let i = 0; i <= 9; i++) {
            const el = document.getElementById(`player-${i}`);
            if (el) {
                el.style.display = 'none';
            }
        }
        
        this.positionMap = [];
        
        const existingSlotCount = this.playerSlotMap ? Object.keys(this.playerSlotMap).length : 0;
        let slotMapValid;
        if (this.isOnlineMode) {
            slotMapValid = existingSlotCount === count && this.players.every(p => p && this.playerSlotMap[p.id] !== undefined);
        } else {
            slotMapValid = existingSlotCount === count && this.players.every((p, i) => p && this.playerSlotMap[p.id] === i);
        }
        
        if (!slotMapValid) {
            this.playerSlotMap = {};
        }
        
        if (this.gameMode !== 'identity') {
            const simpleLayouts = {
                2: ['bottom', 'top'],
                3: ['bottom', 'right', 'top'],
                4: ['bottom', 'right', 'top', 'left']
            };
            const layout = simpleLayouts[count] || this.playerLayouts[count];
            
            for (let i = 0; i < count; i++) {
                const elementId = `player-${i}`;
                const el = document.getElementById(elementId);
                if (el) {
                    el.style.display = 'block';
                    el.className = 'player-position';
                    el.classList.add(layout[i]);
                    this.positionMap[i] = elementId;
                }
                if (!slotMapValid && this.players[i]) {
                    this.playerSlotMap[this.players[i].id] = i;
                }
            }
        } else {
            const layout = this.playerLayouts[count];
            const existingPositionCount = this.playerPositionMap ? Object.keys(this.playerPositionMap).length : 0;
            const allHaveEntry = existingPositionCount === count && this.players.every(p => p && this.playerPositionMap[p.id]);
            let positionMapValid = allHaveEntry;
            
            if (positionMapValid && this.isOnlineMode && this.localPlayerId && this.playerPositionMap[this.localPlayerId]) {
                const localPosInfo = this.playerPositionMap[this.localPlayerId];
                if (localPosInfo.positionClass !== 'bottom') {
                    positionMapValid = false;
                }
            }
            
            if (!positionMapValid) {
                this.playerPositionMap = {};
            }
            
            for (let i = 0; i < count; i++) {
                const positionClass = layout[i];
                let elementId;
                
                switch(positionClass) {
                    case 'bottom': elementId = 'player-0'; break;
                    case 'right-bottom': elementId = 'player-1'; break;
                    case 'right': elementId = 'player-2'; break;
                    case 'right-top': elementId = 'player-3'; break;
                    case 'top-center-right': elementId = 'player-4'; break;
                    case 'top': elementId = 'player-5'; break;
                    case 'top-center-left': elementId = 'player-6'; break;
                    case 'left-top': elementId = 'player-7'; break;
                    case 'left': elementId = 'player-8'; break;
                    case 'left-bottom': elementId = 'player-9'; break;
                    default: elementId = `player-${i}`;
                }
                
                const el = document.getElementById(elementId);
                if (el) {
                    el.style.display = 'block';
                    el.className = 'player-position';
                    el.classList.add(positionClass);
                    this.positionMap[i] = elementId;
                }
                if (!slotMapValid && this.players[i]) {
                    this.playerSlotMap[this.players[i].id] = i;
                }
                if (!positionMapValid && this.players[i]) {
                    this.playerPositionMap[this.players[i].id] = { elementId, positionClass };
                }
            }
        }
    }
    
    async startTurn() {
        const player = this.players[this.currentPlayerIndex];
        
        // 新回合开始时清理所有临时状态
        this.activeSkill = null;
        this.zhangbaSelectedCards = [];
        this.selectedCard = null;
        this.selectedCardIsConverted = false;
        this.selectedEffectiveCard = null;
        this.selectedTarget = null;
        this.multiTargets = [];
        this.multiTargetConfig = null;
        this.jieyinUsedThisTurn = false;
        this.clearTargetSelection();
        this._isProcessing = false;
        
        for (const p of this.players) {
            if (p.skills) {
                for (const skill of p.skills) {
                    if (skill.type !== 'limited') {
                        skill.used = 0;
                    }
                }
            }
        }
        
        if (player.isDead) {
            if (this.isOnlineMode) {
                this.log(`${this._getPlayerLogName(player)} 已阵亡，跳过回合`, 'system');
                this.updateUI();
                return;
            }
            await this.nextTurn();
            return;
        }
        
        if (player.flipped) {
            this.log(`${this._getPlayerLogName(player)} 武将牌翻面，跳过本回合`, 'system');
            player.flip();
            if (this.isOnlineMode) {
                this.updateUI();
                return;
            }
            await this.nextTurn();
            return;
        }

        if (this.isOnlineMode && !this.isLocalPlayerTurn()) {
            this.waitingForRemote = true;
            this.log(`等待 ${this._getPlayerLogName(player)} 操作...`, 'system');
            this.updateUI();
            return;
        }
        
        this.waitingForRemote = false;
        
        this.stopTurnTimer();
        
        for (const p of this.players) {
            p.shaCount = 0;
            // 修复（2026-07-14）：天义状态迁移到 markers.tianyi，清理改为 delete 命名空间
            if (p.markers) delete p.markers.tianyi;
        }
        player.resetTurnLimits();
        this.log(`=== ${this._getPlayerLogName(player)} 的回合 ===`, 'system');

        // 在线模式不在此启动倒计时（改为进入出牌阶段后由服务端倒计时驱动）
        if (!this.isOnlineMode) this.startTurnTimer();
        
        // 仅 AI 在本回合开始时自动决定亮副将；真人玩家由技能/手动入口自主决定
        if (player.isAI && player.isDualHeroMode && !player.isHeroRevealed(HERO_SLOT.SECONDARY)) {
            const shouldReveal = this.aiShouldRevealSecondaryHero(player);
            if (shouldReveal) {
                // 统一走 revealHeroBySlot，确保亮将动画/首亮奖励/分队检查完整
                // await 确保亮将动画播放完毕后再进入回合主流程
                await this.revealHeroBySlot(player.id, HERO_SLOT.SECONDARY);
            }
        }
        
        try {
            await this.triggerTiming('turnStartBefore', { player });
            
            this.showPhase('start', player);
            this.updateUI();
            
            await this.triggerTiming('turnStartOn', { player });
            
            await this.triggerStartPhase(player);
            
            await this.triggerTiming('turnStartAfter', { player });
            
            await Utils.delay(1000);
            
            if (player.isAI) {
                // 修复（2026-07-29）：添加 await，确保 AI 完整回合（含弃牌+结束阶段）执行完毕
                await player.aiThink();
            } else {
                await this.startHumanTurn(player);
            }
        } catch (e) {
            console.error('[startTurn] 回合开始流程出错:', e);
            this.log(`回合开始出错: ${e.message}`, 'system');
            this._isProcessing = false;
            this.updateUI();
            if (!this.isOnlineMode && this.gameState === 'playing') {
                await this.nextTurn();
            }
        }
    }
    
    aiShouldRevealSecondaryHero(player) {
        return this.aiShouldRevealHeroForSkill(player, player.getSecondaryHero());
    }

    /**
     * AI 是否愿意为发动技能亮将（主将/副将通用）。
     * 原实现只支持副将，导致暗双将模式下 AI 主将的时点触发型技能无法亮将。
     * @param {Player} player
     * @param {Object|null} heroInfo - player.heroes 中的武将信息
     */
    aiShouldRevealHeroForSkill(player, heroInfo) {
        if (!player.isDualHeroMode) return false;
        if (!heroInfo || !heroInfo.data || !heroInfo.data.skills) return false;
        if (player.isHeroRevealed(heroInfo.slot)) return false;

        const hasUsefulSkill = heroInfo.data.skills.some(skill => {
            const trigger = skill.trigger;
            return trigger === 'phaseUse' || 
                   trigger === 'drawPhase' || 
                   trigger === 'afterDamage' ||
                   trigger === 'shaLimit' ||
                   trigger === 'cardConvert';
        });
        
        if (hasUsefulSkill) {
            const hpRatio = player.hp / player.maxHp;
            const handCount = player.hand.length;
            
            if (hpRatio <= 0.5 || handCount <= 2) {
                return true;
            }
            
            if (Math.random() < 0.3) {
                return true;
            }
        }
        
        return false;
    }

    async triggerStartPhase(player) {
        // 观星：时点触发型非锁定技，暗将时需先询问亮将（Fix 2a，2026-08-01）
        const guanxing = player.skills.find(s => s.name === '观星');
        if (guanxing) {
            let canUseGuanxing = player.canUseSkill(guanxing);
            if (!canUseGuanxing && player.isDualHeroMode && this.skillManager) {
                canUseGuanxing = await this.skillManager.askRevealForSkill(player, guanxing, this);
            }
            if (canUseGuanxing) {
                const aliveCount = this.players.filter(p => !p.isDead).length;
                const viewCount = Math.min(aliveCount, 5);

                let shouldUse = true;
                if (!player.isAI) {
                    shouldUse = await this.askForYesNo('观星', `是否发动【观星】，观看牌堆顶的${viewCount}张牌？`);
                }

                if (shouldUse) {
                    // revealBehavior='auto'：确认发动后亮将（亮将时机=发动时机）
                    if (this.skillManager) this.skillManager.ensureSkillRevealed(player, guanxing);
                    this.log(`${player.name} 发动【观星】`, 'skill');
                    this.showSkillEffect(player, '观星');

                    const cards = this.deck.draw(viewCount);
                    if (cards.length > 0) {
                        if (!player.isAI) {
                            await this.handleGuanxingHuman(player, cards);
                        } else {
                            await this.handleGuanxingAI(player, cards);
                        }
                    }
                    this.updateUI();
                }
            }
        }
    }

    async handleGuanxingHuman(player, cards) {
        return new Promise((resolve) => {
            const overlay = document.getElementById('modal-overlay');
            const dialog = document.getElementById('card-select-dialog');
            const titleEl = document.getElementById('card-select-title');
            const messageEl = document.getElementById('card-select-message');
            const cardsContainer = document.getElementById('card-select-cards');

            // Defensive: if static dialog was removed from DOM, recreate it
            if (!dialog || !titleEl || !messageEl || !cardsContainer) {
                console.warn('[Game] card-select-dialog elements missing in handleGuanxingHuman, recreating...');
                this._ensureCardSelectDialogExists();
                this.handleGuanxingHuman(player, cards).then(resolve);
                return;
            }

            titleEl.textContent = '【观星】';
            messageEl.textContent = '点击卡牌在顶/底之间移动；点击两张同区卡牌调换顺序（也可拖拽），点击确认完成';

            const bottomPileCards = [];
            const allCards = [...cards];

            let draggedCard = null;
            let draggedFromLocation = null;

            // 点选交换状态（移动端友好：HTML5 拖拽在触屏不可用，用"点两张卡调换"替代）
            let tappedCard = null;
            let tappedElement = null;

            const clearTapSelection = () => {
                if (tappedElement) {
                    tappedElement.style.outline = '';
                    tappedElement.style.boxShadow = '';
                }
                tappedCard = null;
                tappedElement = null;
            };
            
            const renderGuanxingUI = () => {
                cardsContainer.innerHTML = `
                    <div style="margin-bottom: 20px;">
                        <div style="font-size: 14px; color: #aaa; margin-bottom: 10px; text-align: center; border-bottom: 1px solid #666; padding-bottom: 5px;">牌堆顶部（左侧先摸；先点一张卡，再点另一张即可调换/移动）</div>
                        <div id="guanxing-hand" style="min-height: 110px; display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; padding: 10px; background: rgba(0,0,0,0.2); border-radius: 10px; border: 2px dashed #666;"></div>
                    </div>

                    <div style="margin-bottom: 20px;">
                        <div style="font-size: 14px; color: #aaa; margin-bottom: 10px; text-align: center; border-bottom: 1px solid #666; padding-bottom: 5px;">牌堆底部（左侧先摸底部牌）</div>
                        <div id="guanxing-bottom" style="min-height: 110px; display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; padding: 10px; background: rgba(0,0,0,0.2); border-radius: 10px; border: 2px dashed #666;"></div>
                    </div>
                `;
                
                const setupDropZone = (container, location) => {
                    container.addEventListener('dragover', (e) => {
                        e.preventDefault();
                        if (draggedCard && draggedFromLocation !== location) {
                            container.style.borderColor = '#ffd700';
                            container.style.backgroundColor = 'rgba(255, 215, 0, 0.1)';
                        }
                    });
                    
                    container.addEventListener('dragleave', () => {
                        container.style.borderColor = '#666';
                        container.style.backgroundColor = 'rgba(0,0,0,0.2)';
                    });
                    
                    container.addEventListener('drop', (e) => {
                        e.preventDefault();
                        container.style.borderColor = '#666';
                        container.style.backgroundColor = 'rgba(0,0,0,0.2)';
                        
                        if (draggedCard && draggedFromLocation !== location) {
                            moveCard(draggedCard, draggedFromLocation, location);
                        }
                    });
                };
                
                const renderCardInLocation = (card, location, index) => {
                    let typeClass = '';
                    // 不根据卡牌类型添加类名，保持所有卡牌外观一致
                    const cardEl = document.createElement('div');
                    cardEl.className = `response-card-option`;
                    cardEl.dataset.index = allCards.indexOf(card);
                    cardEl.dataset.location = location;
                    cardEl.dataset.cardIndex = index;
                    cardEl.innerHTML = this.renderCardFront(card);
                    cardEl.style.cursor = 'pointer';
                    cardEl.draggable = true;
                    
                    cardEl.onclick = () => {
                        const currentLocation = cardEl.dataset.location;

                        // 1) 点击已选中的卡 → 取消选中
                        if (tappedCard === card) {
                            clearTapSelection();
                            return;
                        }

                        // 2) 有选中且点击同区另一张 → 调换两张位置
                        if (tappedCard && tappedElement && tappedElement.dataset.location === currentLocation) {
                            const first = tappedCard;
                            clearTapSelection();
                            swapCardsInSameLocation(card, first, currentLocation);
                            return;
                        }

                        // 3) 有选中且点击跨区卡 → 把选中的卡移动到当前卡所在区域
                        if (tappedCard && tappedElement && tappedElement.dataset.location !== currentLocation) {
                            const first = tappedCard;
                            const fromLocation = tappedElement.dataset.location;
                            clearTapSelection();
                            moveCard(first, fromLocation, currentLocation);
                            return;
                        }

                        // 4) 无选中 → 选中该卡（金色高亮，等待第二次点击）
                        tappedCard = card;
                        tappedElement = cardEl;
                        cardEl.style.outline = '3px solid #ffd700';
                        cardEl.style.boxShadow = '0 0 12px rgba(255, 215, 0, 0.8)';
                    };

                    cardEl.addEventListener('dragstart', (e) => {
                        clearTapSelection();
                        draggedCard = card;
                        draggedFromLocation = location;
                        cardEl.style.opacity = '0.5';
                        e.dataTransfer.effectAllowed = 'move';
                    });
                    
                    cardEl.addEventListener('dragend', () => {
                        cardEl.style.opacity = '1';
                        draggedCard = null;
                        draggedFromLocation = null;
                    });
                    
                    cardEl.addEventListener('dragover', (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (draggedCard && draggedCard !== card && draggedFromLocation === location) {
                            cardEl.style.border = '3px solid #ffd700';
                        }
                    });
                    
                    cardEl.addEventListener('dragleave', () => {
                        cardEl.style.border = '';
                    });
                    
                    cardEl.addEventListener('drop', (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        cardEl.style.border = '';
                        
                        if (draggedCard && draggedCard !== card && draggedFromLocation === location) {
                            swapCardsInSameLocation(card, draggedCard, location);
                        }
                    });
                    
                    return cardEl;
                };
                
                const moveCard = (card, fromLocation, toLocation) => {
                    if (fromLocation === 'bottom') {
                        const idx = bottomPileCards.indexOf(card);
                        if (idx > -1) bottomPileCards.splice(idx, 1);
                    }
                    
                    if (toLocation === 'bottom') {
                        bottomPileCards.push(card);
                    }
                    
                    renderGuanxingUI();
                };
                
                const swapCardsInSameLocation = (card1, card2, location) => {
                    let cardArray;
                    if (location === 'bottom') {
                        cardArray = bottomPileCards;
                        const idx1 = cardArray.indexOf(card1);
                        const idx2 = cardArray.indexOf(card2);
                        if (idx1 > -1 && idx2 > -1) {
                            const temp = cardArray[idx1];
                            cardArray[idx1] = cardArray[idx2];
                            cardArray[idx2] = temp;
                        }
                    } else {
                        const idx1 = allCards.indexOf(card1);
                        const idx2 = allCards.indexOf(card2);
                        if (idx1 > -1 && idx2 > -1) {
                            const temp = allCards[idx1];
                            allCards[idx1] = allCards[idx2];
                            allCards[idx2] = temp;
                        }
                    }

                    renderGuanxingUI();
                };
                
                const remainingHandCards = allCards.filter(c => !bottomPileCards.includes(c));
                remainingHandCards.forEach((card, i) => {
                    document.getElementById('guanxing-hand').appendChild(renderCardInLocation(card, 'hand', i));
                });
                
                setupDropZone(document.getElementById('guanxing-hand'), 'hand');
                
                bottomPileCards.forEach((card, i) => {
                    document.getElementById('guanxing-bottom').appendChild(renderCardInLocation(card, 'bottom', i));
                });
                
                setupDropZone(document.getElementById('guanxing-bottom'), 'bottom');
            };
            
            renderGuanxingUI();
            
            overlay.classList.remove('hidden');
            overlay.style.display = '';
            dialog.classList.remove('hidden');
            dialog.style.display = '';
            
            const confirmGuanxing = () => {
                document.getElementById('card-select-confirm').onclick = null;
                document.getElementById('card-select-cancel').onclick = null;
                
                overlay.classList.add('hidden');
                overlay.style.display = 'none';
                dialog.classList.add('hidden');
                dialog.style.display = 'none';
                
                const remainingHandCards = allCards.filter(c => !bottomPileCards.includes(c));
                for (let i = remainingHandCards.length - 1; i >= 0; i--) {
                    this.deck.cards.push(remainingHandCards[i]);
                }

                // 底部牌正向 unshift：与 UI 提示"左侧先摸"一致
                for (let i = 0; i < bottomPileCards.length; i++) {
                    this.deck.cards.unshift(bottomPileCards[i]);
                }
                
                this.log(`${player.name} 完成【观星】`, 'skill');
                resolve();
            };
            
            const cancelGuanxing = () => {
                document.getElementById('card-select-confirm').onclick = null;
                document.getElementById('card-select-cancel').onclick = null;
                
                overlay.classList.add('hidden');
                overlay.style.display = 'none';
                dialog.classList.add('hidden');
                dialog.style.display = 'none';
                
                for (let i = allCards.length - 1; i >= 0; i--) {
                    this.deck.cards.push(allCards[i]);
                }
                
                this.log(`${player.name} 取消【观星】`, 'skill');
                resolve();
            };
            
            document.getElementById('card-select-confirm').onclick = confirmGuanxing;
            document.getElementById('card-select-cancel').onclick = cancelGuanxing;
        });
    }

    async handleGuanxingAI(player, cards) {
        if (player.skillDecisionMaker) {
            player.skillDecisionMaker.setGame(this);
            const evaluation = player.skillDecisionMaker.evaluateSkillUse({ id: 'guanxing' });

            if (evaluation.shouldUse) {
                const topCount = Math.ceil(cards.length / 2);
                const bottomCount = cards.length - topCount;

                const sortedCards = this.sortGuanxingCards(cards);

                for (let i = 0; i < sortedCards.top.length; i++) {
                    const card = sortedCards.top[i];
                    const targetIndex = cards.findIndex(c => c.id === card.id);
                    if (targetIndex !== -1 && targetIndex >= topCount) {
                        const temp = cards[topCount - 1];
                        cards[topCount - 1] = cards[targetIndex];
                        cards[targetIndex] = temp;
                    }
                }

                console.log(`[AI技能决策] ${player.name} 观星优化: 顶部${topCount}张, 底部${bottomCount}张`);
            }
        }

        for (let i = cards.length - 1; i >= 0; i--) {
            this.deck.cards.push(cards[i]);
        }
        this.log(`${player.name} 完成【观星】`, 'skill');
    }

    async handleRemoteGuanxingCards(data) {
        console.log('[Game] handleRemoteGuanxingCards:', data);
        
        const { playerId, cards, viewCount } = data;
        let player = this.players.find(p => p && p.id === playerId);
        if (!player) {
            player = this.players.find(p => p && p.id === this.localPlayerId);
        }
        
        if (!player) {
            console.error('[Game] handleRemoteGuanxingCards: no player found');
            return;
        }
        
        if (!cards || cards.length === 0) {
            console.error('[Game] handleRemoteGuanxingCards: invalid cards data');
            return;
        }

        this.log(`${player.name} 发动【观星】`, 'skill');
        await this.showSkillEffect(player, '观星');
        
        this._guanxingData = {
            playerId: player.id,
            cards: [...cards],
            viewCount: viewCount || cards.length,
            player
        };
        
        console.log('[Game] handleRemoteGuanxingCards: _guanxingData set, cards count:', cards.length);
    }

    showGuanxingArrangeDialog() {
        return this.ui.showGuanxingArrangeDialog();
    }

    sortGuanxingCards(cards) {
        const top = [];
        const bottom = [];

        cards.sort((a, b) => {
            if (a.isSha && !b.isSha) return -1;
            if (!a.isSha && b.isSha) return 1;
            if (a.isShan && !b.isShan) return -1;
            if (!a.isShan && b.isShan) return 1;
            return 0;
        });

        const topCount = Math.ceil(cards.length / 2);
        for (let i = 0; i < cards.length; i++) {
            if (i < topCount) {
                top.push(cards[i]);
            } else {
                bottom.push(cards[i]);
            }
        }

        return { top, bottom };
    }
    
    async startHumanTurn(player) {
        this.phase = 'judge';
        player.currentPhase = 'judge';
        player.jiuUsedInPhase = '';
        
        if (player.judging.length > 0) {
            this.showPhase('judge', player);
            await this.handleHumanJudge(player);
        } else {
            await this.proceedToDraw(player);
        }
    }
    
    async handleHumanJudge(player) {
        const card = player.judging[player.judging.length - 1];
        // 不再使用 showTip，统一使用 judge-info 显示判定信息
        
        const isCancelled = await this.askForWuxie(null, card.name, player);
        if (isCancelled) {
            player.judging.pop();
            this.updateUI(); // 立即更新界面，移除锦囊标识
            this.log(`【${card.getFullName()}】被无懈可击抵消！`, 'system');
            
            // 闪电被无懈可击后，转移到下家判定区（而不是弃置）
            if (card.key === 'shandian') {
                this.log('【闪电】判定被抵消，移到下家', 'system');
                
                const currentIndex = this.players.indexOf(player);
                let nextIndex = (currentIndex + 1) % this.players.length;
                let checkedCount = 0;
                
                while (checkedCount < this.players.length) {
                    const nextPlayer = this.players[nextIndex];
                    if (!nextPlayer.isDead && !nextPlayer.judging.some(c => c.key === 'shandian')) {
                        break;
                    }
                    nextIndex = (nextIndex + 1) % this.players.length;
                    checkedCount++;
                }
                
                if (checkedCount < this.players.length) {
                    const nextPlayer = this.players[nextIndex];
                    if (nextPlayer !== player) {
                        nextPlayer.judging.push(card);
                        this.log(`【闪电】移到 ${nextPlayer.name} 的判定区`, 'system');
                    } else {
                        await this.discardJudgeCard(card, player, 'judge');
                        this.log('所有存活玩家判定区都有闪电，【闪电】被弃置', 'system');
                    }
                } else {
                    await this.discardJudgeCard(card, player, 'judge');
                }
            } else {
                await this.discardJudgeCard(card, player, 'judge');
            }
            
            if (player.judging.length > 0) {
                await this.handleHumanJudge(player);
            } else {
                await this.proceedToDraw(player);
            }
            return;
        }
        
        await Utils.delay(500);
        
        const result = await this.judge(player, null, null, card.name);

        let resultMsg = '';
        if (card.key === 'lebusishu') {
            if (result.suit !== SUITS.HEART) {
                resultMsg = '判定失败，跳过出牌阶段';
                this.log('【乐不思蜀】判定失败，跳过出牌阶段', 'system');
                player.skipPlayPhase = true;
                player.skipPlayPhaseReason = '【乐不思蜀】判定失败';
            } else {
                resultMsg = '判定成功';
                this.log('【乐不思蜀】判定成功', 'system');
            }
            player.judging.pop();
            await this.discardJudgeCard(card, player, 'judge');
            this.updateUI();
        } else if (card.key === 'bingliang') {
            if (result.suit !== SUITS.CLUB) {
                resultMsg = '判定失败，跳过摸牌阶段';
                this.log('【兵粮寸断】判定失败，跳过摸牌阶段', 'system');
                player.skipDrawPhase = true;
            } else {
                resultMsg = '判定成功';
                this.log('【兵粮寸断】判定成功', 'system');
            }
            player.judging.pop();
            await this.discardJudgeCard(card, player, 'judge');
            this.updateUI();
        } else if (card.key === 'shandian') {
            const rankNum = this.getRankNumber(result.rank);
            const isLightning = result.suit === SUITS.SPADE && rankNum >= 2 && rankNum <= 9;
            
            if (isLightning) {
                resultMsg = '判定成功，闪电生效，受到3点雷电伤害！';
                this.log('【闪电】判定成功！', 'skill');

                player.judging.pop();
                await this.discardJudgeCard(card, player, 'judge');

                const damage = await player.takeDamage(3, null, card, 'thunder');
                this.updateUI();
            } else {
                resultMsg = '判定失败，移到下家';
                this.log('【闪电】判定失败，移到下家', 'system');
                
                player.judging.pop();
                this.updateUI(); // 立即更新界面，移除闪电标识
                
                const currentIndex = this.players.indexOf(player);
                let nextIndex = (currentIndex + 1) % this.players.length;
                let checkedCount = 0;
                
                while (checkedCount < this.players.length) {
                    const nextPlayer = this.players[nextIndex];
                    if (!nextPlayer.isDead && !nextPlayer.judging.some(c => c.key === 'shandian')) {
                        break;
                    }
                    nextIndex = (nextIndex + 1) % this.players.length;
                    checkedCount++;
                }
                
                if (checkedCount < this.players.length) {
                    const nextPlayer = this.players[nextIndex];
                    if (nextPlayer !== player) {
                        nextPlayer.judging.push(card);
                        this.log(`【闪电】移到 ${nextPlayer.name} 的判定区`, 'system');
                    } else {
                        await this.discardJudgeCard(card, player, 'judge');
                        this.log('所有存活玩家判定区都有闪电，【闪电】被弃置', 'system');
                    }
                } else {
                    await this.discardJudgeCard(card, player, 'judge');
                }
            }
        }

        // 检查玩家是否已死亡，如果死亡则不再继续流程
        if (player.isDead) {
            return;
        }

        if (player.judging.length > 0) {
            await this.handleHumanJudge(player);
        } else {
            await this.proceedToDraw(player);
        }
    }
    
    async proceedToDraw(player) {
        // 检查玩家是否已死亡
        if (player.isDead) {
            return;
        }
        
        if (player.skipDrawPhase) {
            this.log('跳过摸牌阶段', 'system');
            player.skipDrawPhase = false;
            
            if (player.skipPlayPhase) {
                const reason = player.skipPlayPhaseReason;
                player.skipPlayPhase = false;
                player.skipPlayPhaseReason = '';
                this.proceedToSkipPlayPhase(player, reason);
            } else {
                this.phase = 'play';
                player.currentPhase = 'play';
                player.jiuUsedInPhase = '';
                this.showPhase('play', player);
                this.showTip('请选择要使用的卡牌');
            }
            return;
        }
        
        await this.triggerTiming('drawBefore', { player });
        
        this.phase = 'draw';
        player.currentPhase = 'draw';
        player.jiuUsedInPhase = '';
        this.showPhase('draw', player);
        
        // 突袭/裸衣：时点触发型非锁定技，暗将时需先询问亮将（Fix 2b/2c，2026-08-01）
        const hasTuxi = player.skills.find(s => s.name === '突袭');
        const hasLuoyi = player.skills.find(s => s.name === '裸衣');
        let canUseTuxi = hasTuxi ? player.canUseSkill(hasTuxi) : false;
        if (!canUseTuxi && hasTuxi && player.isDualHeroMode && this.skillManager) {
            canUseTuxi = await this.skillManager.askRevealForSkill(player, hasTuxi, this);
        }
        let canUseLuoyi = hasLuoyi ? player.canUseSkill(hasLuoyi) : false;
        if (!canUseLuoyi && hasLuoyi && player.isDualHeroMode && this.skillManager) {
            canUseLuoyi = await this.skillManager.askRevealForSkill(player, hasLuoyi, this);
        }

        let useSkill = null;

        if (canUseTuxi) {
            const validTargets = this.players.filter(p => p !== player && !p.isDead && p.hand.length > 0);
            if (validTargets.length > 0) {
                const result = await this.askForYesNo(
                    '突袭',
                    '是否发动【突袭】？放弃摸牌，获得至多两名其他角色各一张手牌。'
                );
                if (result) {
                    useSkill = 'tuxi';
                    // revealBehavior='auto'：确认发动后亮将（亮将时机=发动时机）
                    if (this.skillManager) this.skillManager.ensureSkillRevealed(player, hasTuxi);
                }
            }
        }

        if (!useSkill && canUseLuoyi) {
            const result = await this.askForYesNo(
                '裸衣',
                '是否发动【裸衣】？少摸一张牌，本回合使用【杀】或【决斗】造成的伤害+1。'
            );
            if (result) {
                useSkill = 'luoyi';
                // revealBehavior='auto'：确认发动后亮将（亮将时机=发动时机）
                if (this.skillManager) this.skillManager.ensureSkillRevealed(player, hasLuoyi);
            }
        }
        
        const drawResult = await this.triggerTiming('drawOn', { player, useSkill });
        
        if (useSkill === 'tuxi') {
            if (!player.isAI) {
                await this.executeTuxi(player);
            } else {
                const validTargets = this.players.filter(p => p !== player && !p.isDead && p.hand.length > 0);
                const maxTargets = Math.min(2, validTargets.length);
                
                const selectedTargets = [];
                for (let i = 0; i < maxTargets; i++) {
                    const remainingTargets = validTargets.filter(t => !selectedTargets.includes(t));
                    if (remainingTargets.length === 0) break;
                    const target = remainingTargets[Utils.randomInt(0, remainingTargets.length - 1)];
                    selectedTargets.push(target);
                }
                
                this.log(`${player.name} 发动【突袭】`, 'skill');
                this.showSkillEffect(player, '突袭', { targets: selectedTargets });
                
                for (const target of selectedTargets) {
                    if (target.hand.length > 0) {
                        const card = target.hand[Utils.randomInt(0, target.hand.length - 1)];
                        const playerHandBefore = player.hand.length;
                        const targetHandBefore = target.hand.length;
                        await target.takeCardFromHand(card, this, player, { reason: 'tuxi' });
                        this.log(`${player.name} 获得 ${target.name} 的【${card.getFullName()}】${Utils.formatStateChange(player, { handBefore: playerHandBefore })}${Utils.formatStateChange(target, { handBefore: targetHandBefore })}`, 'system');
                    }
                }
            }
            
        } else if (useSkill === 'luoyi') {
            this.log(`${player.name} 发动【裸衣】`, 'skill');
            this.showSkillEffect(player, '裸衣');
            player.luoyiActive = true;
            
            const count = 1;
            const handBefore = player.hand.length;
            player.draw(this.deck, count, this);
            this.log(`摸了 ${count} 张牌${Utils.formatStateChange(player, { handBefore })}`, 'system');
            
        } else {
            let count = 2;
            // 英姿：时点触发型非锁定技，暗将时需先询问亮将（Fix 2d，2026-08-01）
            const yingzi = player.skills.find(s => s.name === '英姿');
            let canUseYingzi = yingzi ? player.canUseSkill(yingzi) : false;
            if (!canUseYingzi && yingzi && player.isDualHeroMode && this.skillManager) {
                canUseYingzi = await this.skillManager.askRevealForSkill(player, yingzi, this);
            }
            if (canUseYingzi) {
                let useYingzi = true;
                if (!player.isAI && !player.isRemote) {
                    useYingzi = await this.askForYesNo('英姿', '是否发动【英姿】多摸一张牌？');
                }
                if (useYingzi) {
                    // revealBehavior='auto'：确认发动后亮将（亮将时机=发动时机）
                    if (this.skillManager) this.skillManager.ensureSkillRevealed(player, yingzi);
                    count = 3;
                    this.log('发动【英姿】多摸一张牌', 'skill');
                    this.showSkillEffect(player, '英姿');
                }
            }

            const handBefore = player.hand.length;
            player.draw(this.deck, count, this);
            this.log(`摸了 ${count} 张牌${Utils.formatStateChange(player, { handBefore })}`, 'system');
        }
        
        await this.triggerTiming('drawAfter', { player });
        
        this.updateUI();
        
        if (this._playPhaseTimer) {
            clearTimeout(this._playPhaseTimer);
            this._playPhaseTimer = null;
        }
        this._playPhaseTimer = setTimeout(() => {
            this._playPhaseTimer = null;
            // 回合归属校验：丢弃上一回合遗留的定时器，避免其污染当前回合
            if (this.gameState !== 'playing') return;
            if (this.players[this.currentPlayerIndex] !== player) return;
            // 清理所有临时状态，包括丈八蛇矛等技能状态
            this.activeSkill = null;
            this.zhangbaSelectedCards = [];
            this.selectedCard = null;
            this.selectedCardIsConverted = false;
            this.selectedEffectiveCard = null;
            this.selectedTarget = null;
            this.multiTargets = [];
            this.multiTargetConfig = null;
            this.clearTargetSelection();
            document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
            // 按钮显隐由 ActionButtonManager 在 updateUI 中状态驱动

            if (player.skipPlayPhase) {
                const reason = player.skipPlayPhaseReason;
                player.skipPlayPhase = false;
                player.skipPlayPhaseReason = '';
                this.proceedToSkipPlayPhase(player, reason);
            } else {
                this.phase = 'play';
                player.currentPhase = 'play';
                player.jiuUsedInPhase = '';
                this.showPhase('play', player);
                this.showTip('请选择要使用的卡牌');
            }
            this.updateUI();
        }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500);
    }

    /** 清理阶段推进定时器（回合切换时必须调用，防止跨回合串扰） */
    _clearPhaseTimers() {
        if (this._playPhaseTimer) {
            clearTimeout(this._playPhaseTimer);
            this._playPhaseTimer = null;
        }
        if (this._skipPlayTimer) {
            clearTimeout(this._skipPlayTimer);
            this._skipPlayTimer = null;
        }
    }
    
    proceedToSkipPlayPhase(player, reason = '') {
        this.log('跳过出牌阶段', 'system');
        this.showTip(reason ? `${reason}，跳过出牌阶段` : '跳过出牌阶段');
        this.showPhase('discard', player);
        
        if (this._skipPlayTimer) {
            clearTimeout(this._skipPlayTimer);
            this._skipPlayTimer = null;
        }
        this._skipPlayTimer = setTimeout(() => {
            this._skipPlayTimer = null;
            // 回合归属校验：避免上一回合的跳过定时器结束掉新回合
            if (this.gameState !== 'playing') return;
            if (this.players[this.currentPlayerIndex] !== player) return;
            this.endTurn(true);
        }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000);
    }
    
    showPhase(phase, player) {
        const indicator = document.getElementById('phase-indicator');
        const iconEl = indicator.querySelector('.phase-icon');
        const textEl = indicator.querySelector('.phase-text');
        const playerEl = indicator.querySelector('.phase-player');
        
        const phaseKey = phase.toUpperCase();
        const info = GAME_CONSTANTS.PHASES[phaseKey] || { icon: '⏳', text: '进行中' };
        
        iconEl.textContent = info.icon;
        textEl.textContent = info.text;
        playerEl.textContent = player.name;
        
        indicator.classList.remove('hidden');
        
        setTimeout(() => {
            indicator.classList.add('hidden');
        }, GAME_CONSTANTS.UI.PHASE_DISPLAY_DURATION);
    }
    
    async judge(player, delayCard = null, resultMessage = null, judgeEffectName = null) {
        const card = this.deck.draw(1)[0];
        
        // 统一判定动画入口（包含闪电 warning 动画）
        const _judgeResultMessage = resultMessage || (() => {
            const suitColor = (typeof card.suit === 'object' ? card.suit.color : null) === 'red' ? '#e74c3c' : '#2c3e50';
            const suitSymbol = typeof card.suit === 'object' ? card.suit.name : card.suit;
            return `<span class="judge-suit-color" style="color:${suitColor}">${suitSymbol}${card.rank}</span>`;
        })();
        await this.skillAnimationManager.playJudgeAnimation(player, card, {
            judgeEffectName,
            flipDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_FLIP_DELAY) || 500,
            resultDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY) || 2500,
            cleanupDelay: 0,  // playJudgeAnimation 内部会处理 cleanup, 这里不再重复
            resultMessage: _judgeResultMessage,
            showResult: true,
            withWarning: true,
            warningDelay: 500
        });

        this.log(`判定结果：（${card.suit.name} ${card.rank}）【${card.name}】`, 'system');
        
        const actionDelay = this.animationManager ? this.animationManager.aiActionDelay : 500;
        await Utils.delay(actionDelay);
        
        let finalCard = card;
        let judgeModified = false;
        
        const currentPlayerIndex = this.players.indexOf(player);
        const playersInOrder = [];
        for (let i = 0; i < this.players.length; i++) {
            const idx = (currentPlayerIndex + i) % this.players.length;
            playersInOrder.push(this.players[idx]);
        }
        
        for (const p of playersInOrder) {
            if (p.isDead || judgeModified) continue;

            // 鬼才：档 2 时点触发型非锁定技 —— 暗将时先询问亮将（联机模式由服务端驱动）
            const guicaiSkill = p.hand.length > 0
                ? await this.skillManager.getPlayerSkillWithReveal(p, 'guicai', this)
                : null;
            if (guicaiSkill) {
                if (!p.isAI) {
                    const effectLabel = judgeEffectName ? `【${judgeEffectName}】` : '';
                    const result = await this.askForYesNo(
                        '鬼才',
                        `${effectLabel}判定原判定牌为【${card.getFullName()}】(${card.suit.name}${card.rank})，是否使用【鬼才】用一张手牌代替判定牌？`
                    );

                    if (result) {
                        const cardResult = await this.askForHandSelect({
                            title: '鬼才',
                            minCount: 1,
                            maxCount: 1,
                            cardFilter: (c) => true
                        });

                        if (cardResult.confirmed && cardResult.card) {
                            finalCard = cardResult.card;
                            p.loseHandAndTrigger(finalCard, this);
                            await this.discardJudgeCard(card, player, 'judge');
                            this.log(`${p.name} 发动【鬼才】，用【${finalCard.getFullName()}】代替了判定牌`, 'skill');
                            this.showSkillEffect(p, '鬼才', { targets: [player] });
                            judgeModified = true;
                        }
                    }
                } else {
                    const shouldUseGuicai = this.aiShouldModifyJudge(p, player, card);
                    if (shouldUseGuicai) {
                        const guicaiCard = p.hand[Math.floor(Math.random() * p.hand.length)];
                        finalCard = guicaiCard;
                        p.loseHandAndTrigger(finalCard, this);
                        await this.discardJudgeCard(card, player, 'judge');
                        this.log(`${p.name} 发动【鬼才】，用【${finalCard.getFullName()}】代替了判定牌`, 'skill');
                        this.showSkillEffect(p, '鬼才', { targets: [player] });
                        judgeModified = true;
                    }
                }
                continue;
            }

            // 防御性过滤：确保卡牌对象有 isBlack 方法（防止网络反序列化遗漏）
            const handBlackCards = p.hand.filter(c => typeof c.isBlack === 'function' ? c.isBlack() : c.suit?.color === 'black');
            const equipBlackCards = Object.values(p.equips).filter(e => e && (typeof e.isBlack === 'function' ? e.isBlack() : e.suit?.color === 'black'));
            const blackCards = [...handBlackCards, ...equipBlackCards];
            // 鬼道：档 2 时点触发型非锁定技 —— 暗将时先询问亮将（联机模式由服务端驱动）
            const guidaoSkill = (blackCards.length > 0 && !judgeModified)
                ? await this.skillManager.getPlayerSkillWithReveal(p, 'guidao', this)
                : null;
            if (guidaoSkill) {
                if (!p.isAI) {
                    const effectLabel = judgeEffectName ? `【${judgeEffectName}】` : '';
                    const result = await this.askForYesNo(
                        '鬼道',
                        `${effectLabel}判定原判定牌为【${card.getFullName()}】(${card.suit.name}${card.rank})，是否使用【鬼道】用一张黑色牌替换判定牌？`
                    );

                    if (result) {
                        const cardResult = await this.askForHandSelect({
                            title: '鬼道',
                            minCount: 1,
                            maxCount: 1,
                            includeEquips: true,
                            cardFilter: (c) => typeof c.isBlack === 'function' ? c.isBlack() : c.suit?.color === 'black',
                            equipFilter: (eq) => typeof eq.isBlack === 'function' ? eq.isBlack() : eq.suit?.color === 'black'
                        });

                        if (cardResult.confirmed && cardResult.card) {
                            const oldCard = finalCard;
                            finalCard = cardResult.card;
                            const item = cardResult.item;
                            if (item && item.zone === 'equip' && item.slot) {
                                await p.loseEquip(item.slot, this, 'skill');
                                await this.deck.discard(finalCard, { type: 'player', player: p, from: 'equip' }, 'use');
                            } else {
                                await p.loseHandAndTrigger(finalCard, this);
                            }
                            const newCard = new Card(oldCard.key, oldCard.suit, oldCard.rank);
                            await this.animateCardFly(newCard, document.getElementById('center-area'), this.getPlayerElement(p), 500);
                            const guidaoHandBefore = p.hand.length;
                            p.gainCards(newCard);
                            this.log(`${p.name} 发动【鬼道】，用【${finalCard.getFullName()}】替换了判定牌，并获得了【${oldCard.getFullName()}】${Utils.formatStateChange(p, { handBefore: guidaoHandBefore })}`, 'skill');
                            this.showSkillEffect(p, '鬼道', { targets: [player] });
                            judgeModified = true;
                        }
                    }
                } else {
                    const shouldUseGuidao = this.aiShouldModifyJudge(p, player, card);
                    if (shouldUseGuidao) {
                        const guidaoCard = blackCards[Math.floor(Math.random() * blackCards.length)];
                        const oldCard = finalCard;
                        finalCard = guidaoCard;
                        const isEquipCard = Object.values(p.equips).includes(finalCard);
                        if (isEquipCard) {
                            const slot = Object.keys(p.equips).find(key => p.equips[key] === finalCard);
                            if (slot) await p.loseEquip(slot, this, 'skill');
                            await this.deck.discard(finalCard, { type: 'player', player: p, from: 'equip' }, 'use');
                        } else {
                            await p.loseHandAndTrigger(finalCard, this);
                        }
                        const newCard = new Card(oldCard.key, oldCard.suit, oldCard.rank);
                        const guidaoAIHandBefore = p.hand.length;
                        p.gainCards(newCard);
                        this.log(`${p.name} 发动【鬼道】，用【${finalCard.getFullName()}】替换了判定牌，并获得了【${oldCard.getFullName()}】${Utils.formatStateChange(p, { handBefore: guidaoAIHandBefore })}`, 'skill');
                        this.showSkillEffect(p, '鬼道', { targets: [player] });
                        judgeModified = true;
                    }
                }
            }
        }
        
        await this.triggerAfterJudge(player, finalCard);
        
        return finalCard;
    }

    aiShouldModifyJudge(skillOwner, judgeTarget, currentJudgeCard) {
        const judgeCard = judgeTarget.judging.length > 0 ? judgeTarget.judging[judgeTarget.judging.length - 1] : null;
        if (!judgeCard) return false;
        
        const isAlly = this.isTeammate(skillOwner, judgeTarget);
        const isEnemy = !isAlly && skillOwner !== judgeTarget;
        
        if (judgeCard.key === 'lebusishu') {
            if (isEnemy && currentJudgeCard.suit !== SUITS.HEART) {
                return false;
            }
            if (isAlly && currentJudgeCard.suit === SUITS.HEART) {
                return false;
            }
            return true;
        }
        
        if (judgeCard.key === 'bingliang') {
            if (isEnemy && currentJudgeCard.suit === SUITS.CLUB) {
                return false;
            }
            if (isAlly && currentJudgeCard.suit !== SUITS.CLUB) {
                return false;
            }
            return true;
        }
        
        if (judgeCard.key === 'shandian') {
            const isLightningHit = currentJudgeCard.suit === SUITS.SPADE && 
                ['2', '3', '4', '5', '6', '7', '8', '9'].includes(currentJudgeCard.rank);
            if (isEnemy && isLightningHit) {
                return false;
            }
            if (isAlly && !isLightningHit) {
                return false;
            }
            return true;
        }
        
        return false;
    }
    
    async useZhangba(playerId) {
        if (typeof playerId === 'string' && !isNaN(Number(playerId))) {
            playerId = parseInt(playerId);
        }
        if (this.phase !== 'play') {
            this.showTip('只能在出牌阶段使用丈八蛇矛！');
            return;
        }

        const player = this.players.find(p => p.id === playerId);
        if (!player || player.isDead || player.isAI) return;

        if (!player.equips.weapon || player.equips.weapon.key !== 'zhangba') {
            this.showTip('你没有装备丈八蛇矛！');
            return;
        }

        if (player.hand.length < 2) {
            this.showTip('你需要至少两张手牌才能使用丈八蛇矛！');
            return;
        }

        if (!player.canUseSha()) {
            const reason = player.getCannotUseShaReason();
            this.showTip(reason || '本回合你已经使用过杀了！');
            return;
        }

        this.activeSkill = { type: 'zhangba', player };
        this.zhangbaSelectedCards = [];
        this.showTip('请选择两张手牌当作杀使用');

        // 改造：进入手牌框选牌模式（融合到手牌框）
        this.handAreaModeManager.enterMode(HAND_AREA_MODES.ZHANGBA, {
            minCount: 2,
            maxCount: 2,
            onComplete: (cards) => {
                // 同步到 zhangbaSelectedCards 以兼容 confirmZhangba 旧逻辑
                this.zhangbaSelectedCards = cards || [];
                this.confirmZhangba();
            },
            onCancel: () => {
                this.clearSkillState();
                this.zhangbaSelectedCards = [];
                this.updateUI();
            }
        });

        this.updateUI();
    }
    
    activateSkill(playerId, skillIndex) {
        if (typeof playerId === 'string' && !isNaN(Number(playerId))) {
            playerId = parseInt(playerId);
        }

        // 响应手牌选牌模式下，技能按钮点击 → 切换 filter 或进入待亮将转化牌选择
        if (this._responseHandSelect) {
            const player = this.players.find(p => p.id === playerId) || this.humanPlayer;
            const skill = player && player.skills ? player.skills[skillIndex] : null;
            if (!skill) {
                this.showTip('响应阶段无法发动此技能');
                return;
            }
            // 已亮将的转化技且有转化牌 → 切换 filter（现有逻辑）
            if (skill.activatable && skill.isConvert
                && !skill.hidden
                && this._responseHandSelect.convertGroups[skill.id]) {
                this.switchResponseConvertFilter(skill.id);
                return;
            }
            // 未亮将的转化技但当前响应类型有对应转化规则 → 进入待亮将转化牌选择模式
            // 流程：点击技能按钮 → 选转化牌 → 确认 → 此时才触发亮将 + 卡牌使用
            // 如果取消选择，则不亮将（符合用户需求：未使用转化牌则不亮将）
            // toggle 逻辑：再次点击同一技能 → 切回正常牌（取消待亮将状态）
            if (skill.isConvert && skill.hidden
                && this._responseHandSelect.revealableConverts?.[skill.id]) {
                // 如果该技能已激活（待亮将状态），再次点击 → 取消，切回正常牌
                if (this._responseHandSelect.activeSkillId === skill.id
                    && this._responseHandSelect._pendingRevealSkill) {
                    this._cancelRevealableConvertSelectMode();
                    return;
                }
                this._enterRevealableConvertSelectMode(player, skill);
                return;
            }
            // 响应模式下非转化技能不可发动
            this.showTip('响应阶段无法发动此技能');
            return;
        }

        if (this.isOnlineMode && !this.canPerformAction('activateSkill')) {
            this.showTip('不是你的回合，无法发动技能！');
            return;
        }

        // 重入守卫：技能流程（含动画 await）结束前忽略重复点击
        if (this._skillActivating) {
            this.showTip('技能处理中，请稍候...');
            return;
        }

        if (this.phase !== 'play') {
            this.showTip('只能在出牌阶段发动技能！');
            return;
        }

        const player = this.players.find(p => p.id === playerId);
        if (!player || player.isDead || player.isAI) return;

        const currentPlayer = this.players[this.currentPlayerIndex];
        if (player !== currentPlayer) {
            this.showTip('只能在自己的回合发动技能！');
            return;
        }

        const skill = player.skills[skillIndex];
        if (!skill) return;

        if (this.isSkillOnCooldown(player, skill)) {
            const skillType = skill.type === 'limited' ? '限定技' : '此技能';
            const limitType = skill.type === 'limited' ? '整局游戏' : '本回合';
            this.showTip(`${skill.name}(${skillType})${limitType}已使用过！`);
            return;
        }

        // 2026-07-26 修复（Bug 2）：可主动亮将锁定技（如马术）走专门路径
        // 此类技能无主动效果，点击按钮仅触发亮将，亮将后由各自钩子（距离修正等）自然生效
        // 根因：GameUI 已根据 skill.manualReveal 渲染"亮将"按钮，但 activateSkill 缺失对应分支，
        //       导致点击走通用未亮将技能分支，亮将后调用 continueActivateSkill（马术无主动效果，看起来"不可用"）
        // 修复：从 Game_check.js 迁移 manualReveal 专门处理逻辑到 Game.js（实际生产文件）
        // 设计原则：
        //   - 不硬编码技能名：通过 skill.manualReveal 字段判定
        //   - 复用基础设施：走 askRevealForSkill 统一亮将询问入口
        //   - 责权明确：本路径只管"亮将"，不调用 continueActivateSkill（无效果可执行）
        //   - 入口统一：与主动技共用 activateSkill 入口，服务端同步识别 manualReveal
        if (skill.manualReveal === true) {
            if (player.isDualHeroMode && !player.canUseSkill(skill)) {
                const heroInfo = player.heroes.find(h => h.key === skill.heroKey);
                if (heroInfo && heroInfo.status === HERO_STATUS.HIDDEN) {
                    this.skillManager.askRevealForSkill(player, skill, this).then(canUse => {
                        if (canUse) {
                            // 联机模式：发送 useSkill 到服务端，服务端识别 manualReveal 仅亮将不触发效果
                            // 复用 networkAdapter.useSkill 统一入口（与主动技广播一致）
                            if (this.isOnlineMode && this.networkAdapter) {
                                this.networkAdapter.useSkill(skill.id, [], [], { manualReveal: true });
                            }
                            this.showTip(`${skill.name} 已亮将`);
                            this.updateUI();
                        } else {
                            this.showTip('该武将尚未登场，无法亮将！');
                        }
                    });
                    return;
                }
                this.showTip('该武将尚未登场，无法亮将！');
                return;
            }
            // 已亮将：不应走到此分支（UI 不显示已亮将的 manualReveal 按钮），兜底提示
            this.showTip(`${skill.name} 已亮将`);
            return;
        }

        // 出牌阶段：未亮将技能统一走亮将询问流程
        // 亮将成功后继续发动技能；亮将失败/拒绝则不发动
        // 覆盖所有可主动发动的技能（转化技 + phaseUse 主动技）
        if (player.isDualHeroMode && !player.canUseSkill(skill)) {
            const heroInfo = player.heroes.find(h => h.key === skill.heroKey);
            if (heroInfo && heroInfo.status === HERO_STATUS.HIDDEN) {
                const slotLabel = heroInfo.slot === HERO_SLOT.PRIMARY ? '主将' : '副将';
                const heroName = heroInfo.data ? heroInfo.data.name : slotLabel;
                this.skillManager.askRevealForSkill(player, skill, this).then(canUse => {
                    if (canUse) {
                        this.continueActivateSkill(player, skill, skillIndex);
                    } else {
                        this.showTip('该武将尚未登场，无法发动技能！');
                    }
                }).catch(err => {
                    // Bug1/Bug2 修复（方案B）：捕获 askRevealForSkill 异常，避免 Promise reject 被静默吞没
                    console.error('[Game] askRevealForSkill error:', err);
                    this.showTip('亮将失败，无法发动技能！');
                });
                return;
            } else {
                this.showTip('该武将尚未登场，无法发动技能！');
                return;
            }
        }

        this.continueActivateSkill(player, skill, skillIndex);
    }

    /**
     * 取消未亮将转化技的待亮将选择模式（toggle off）
     * 清除临时转化标记 + 切回正常牌 filter + 清除 _pendingRevealSkill/activeSkillId
     * 不触发亮将（符合用户需求：未使用转化牌则不亮将）
     */
    _cancelRevealableConvertSelectMode() {
        const ctx = this._responseHandSelect;
        if (!ctx) return;

        // 清除临时转化标记
        const player = ctx._config?.player;
        if (player) {
            const hand = player.hand || player.handCards || [];
            for (const c of hand) {
                if (c._convertedBy) {
                    delete c._convertedBy;
                    delete c._convertTo;
                }
            }
        }

        ctx._pendingRevealSkill = null;
        ctx.activeSkillId = null;
        this.handAreaModeManager.clearSelection();
        this.handAreaModeManager.updateSelectableFilter((card) => this.isNormalResponseCard(card, ctx.normalKeys, ctx.normalFaces));

        const subtext = '选择手牌进行响应，或点击技能按钮切换';
        this.updateOperationTip(`${ctx.responseType === 'shan' ? '需要打出【闪】' : ctx.responseType === 'sha' ? '需要打出【杀】' : '需要响应'}${ctx.serverCountdown ? '' : `（剩余 ${ctx.timeLeft} 秒）`}`, { subtext, icon: '🛡️', tone: 'warn' });
        this.updateUI();
    }

    /**
     * 响应阶段：未亮将转化技的"选牌后确认才亮将"流程
     * 用户需求：未亮将转化牌必须通过技能按钮点击后才能选择，选牌并确认后才触发亮将+卡牌使用；
     *           如果未使用转化牌技能（取消选择），则不亮将。
     *
     * 流程：
     *   1. 点击技能按钮 → 临时收集该技能可转化的源牌（不计入 convertGroups，避免绕过亮将机制）
     *   2. 切换 filter 显示这些源牌为可选（mode-convert-selectable 样式）
     *   3. 玩家选牌并确认 → 此时时点才触发亮将：
     *      a. 调用 askRevealForSkill 询问玩家是否亮将
     *      b. 确认 → revealHeroBySlot 亮将 → 完成 onResponseComplete（带 convertInfo）
     *      c. 拒绝 → 取消选择，回到原状态（不亮将，转化牌仍灰显）
     *   4. 玩家取消选择 → 回到原状态（不亮将）
     */
    async _enterRevealableConvertSelectMode(player, skill) {
        const ctx = this._responseHandSelect;
        if (!ctx || !skill) return;

        // 1. 临时收集该技能可转化的源牌（不修改 ctx.convertGroups，避免绕过亮将机制）
        //    数据驱动：从 SKILL_CONVERT_MAP 读取规则，按 rule.from 过滤手牌
        const rule = ctx.revealableConverts?.[skill.id]?.rule;
        if (!rule) {
            this.showTip('未找到转化规则');
            return;
        }

        const hand = player.hand || player.handCards || [];
        const isRed = (c) => (typeof c.isRed === 'function' ? c.isRed() : (c.color === 'red' || (c.suit && (typeof c.suit === 'object' ? c.suit.color === 'red' : (c.suit === 'heart' || c.suit === 'diamond')))));
        const SHA_KEYS_SET = (typeof window !== 'undefined' && window.SHA_KEYS_SET) || new Set(['sha', 'huosha', 'leisha', 'bing_sha']);
        const isShaCard = (c) => SHA_KEYS_SET.has(c.key);

        // 临时源牌（带 _convertedBy/_convertTo 标记，用于 UI 渲染和后续 convertInfo 构造）
        // 清理上次临时标记
        for (const c of hand) {
            if (c._convertedBy === skill.id) {
                delete c._convertedBy;
                delete c._convertTo;
            }
        }
        const tempConvertCards = [];
        const responseType = ctx.responseType;
        if (rule.from === 'red_non_sha' && responseType === 'sha') {
            for (const c of hand) {
                if (isRed(c) && !isShaCard(c)) {
                    c._convertedBy = skill.id;
                    c._convertTo = 'sha';
                    tempConvertCards.push(c);
                }
            }
        } else if (rule.from === 'shan' && responseType === 'sha') {
            for (const c of hand) {
                if (c.key === 'shan') {
                    c._convertedBy = skill.id;
                    c._convertTo = 'sha';
                    tempConvertCards.push(c);
                }
            }
        } else if (rule.from === 'sha' && responseType === 'shan') {
            for (const c of hand) {
                if (isShaCard(c)) {
                    c._convertedBy = skill.id;
                    c._convertTo = 'shan';
                    tempConvertCards.push(c);
                }
            }
        } else if (rule.from === 'red_non_tao' && responseType === 'tao') {
            const sourceCards = rule.includeEquips
                ? [...hand, ...(player.equips ? Object.values(player.equips).filter(e => e) : [])]
                : hand;
            for (const c of sourceCards) {
                if (isRed(c) && c.key !== 'tao') {
                    c._convertedBy = skill.id;
                    c._convertTo = 'tao';
                    tempConvertCards.push(c);
                }
            }
        }

        if (tempConvertCards.length === 0) {
            this.showTip(`没有可发动【${skill.name}】的牌`);
            return;
        }

        // 2. 切换 filter 显示临时源牌为可选
        ctx.activeSkillId = skill.id;
        ctx._pendingRevealSkill = skill;  // 标记待亮将状态，供 onComplete 检测
        const convertKeys = new Set(tempConvertCards.map(c => this.handAreaModeManager.getCardKey(c)));
        this.handAreaModeManager.clearSelection();
        this.handAreaModeManager.updateSelectableFilter((card) => convertKeys.has(this.handAreaModeManager.getCardKey(card)));

        const skillName = skill.name;
        const convertToName = ctx.revealableConverts[skill.id].convertTo
            ? (this._getCardName ? this._getCardName(ctx.revealableConverts[skill.id].convertTo) : ctx.revealableConverts[skill.id].convertTo)
            : '';
        const subtext = `【${skillName}】选择一张牌当作【${convertToName}】使用（确认后将亮将）`;
        this.updateOperationTip(`【${skillName}】${ctx.serverCountdown ? '' : `（剩余 ${ctx.timeLeft} 秒）`}`, { subtext, icon: '✨', tone: 'skill' });

        this.updateUI();
    }
    
    continueActivateSkill(player, skill, skillIndex) {
        // 上锁：防止动画/选牌 await 期间连点导致技能重复结算
        this._skillActivating = true;
        if (this._skillActivatingTimer) {
            clearTimeout(this._skillActivatingTimer);
        }
        this._skillActivatingTimer = setTimeout(() => {
            // 兜底：异常路径未调用 clearSkillState 时自动解锁
            this._skillActivating = false;
            this._skillActivatingTimer = null;
        }, 10000);

        this.clearTargetSelection();
        this.selectedCard = null;
        document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));

        // 转化牌技能统一入口（武圣/龙胆/奇袭/连环等）
        // 由元数据驱动：skill.activatable && skill.isConvert → 走 activateConvertSkill
        // 避免每个转化牌技能都写一个 case（不硬编码）
        if (skill.activatable && skill.isConvert) {
            this.activateConvertSkill(player, skill);
            return;
        }

        switch (skill.name) {
            case '仁德':
                this.activateRende(player, skill);
                break;
            case '制衡':
                this.activateZhiheng(player, skill);
                break;
            case '反间':
                this.activateFanjian(player, skill);
                break;
            case '离间':
                this.activateLijian(player, skill);
                break;
            case '乱击':
                this.activateLuanji(player, skill);
                break;
            case '青囊':
                this.activateQingnang(player, skill);
                break;
            case '苦肉':
                this.activateKurou(player, skill);
                break;
            case '激将':
                this.activateJijiang(player, skill);
                break;
            case '黄天':
                this.activateHuangtian(player, skill);
                break;
            case '酒诗':
                this.activateJiushi(player, skill);
                break;
            case '国色':
                this.activateGuose(player, skill);
                break;
            case '天义':
                this.activateTianyi(player, skill);
                break;
            case '结姻':
                this.activateJieyin(player, skill);
                break;
            case '定品':
                this.activateDingpin(player, skill);
                break;
            case '乱武':
                this.activateLuanwu(player, skill);
                break;
            case '灭计':
                this.activateMieji(player, skill);
                break;
            case '焚城':
                this.activateFencheng(player, skill);
                break;
            default:
                this.showTip(`${skill.name} 技能正在开发中`);
        }
    }
    
    /**
     * 显示技能目标选择面板
     * 支持两种模式：
     *   - 单选模式（maxTargets=1，默认）：点击目标即提交，callback(player)
     *   - 多选模式（maxTargets>1）：点选切换选中 + 确定按钮提交，callback(selectedPlayers)
     * @param {Array<Player>} players 可选目标列表
     * @param {Function} callback 提交回调（单选接收 player，多选接收 selectedPlayers 数组）
     * @param {Object} options { maxTargets=1, onSelectChange(selectedIds) }
     */
    showSkillTargets(players, callback, options = {}) {
        const maxTargets = options.maxTargets || 1;
        const onSelectChange = options.onSelectChange;
        const onCancel = options.onCancel;

        const targetIds = players.map(p => p.id);

        this.skillTargetIds = targetIds;
        this.skillTargetCallback = callback;
        this.skillTargetMax = maxTargets;
        this.skillTargetSelectedIds = [];
        this.skillTargetOnSelectChange = onSelectChange;
        this.skillTargetOnCancel = onCancel || null;

        this.players.forEach((player) => {
            if (player.isDead) return;
            const container = this.getPlayerElement(player);
            const panel = container ? container.querySelector('.player-panel') : null;
            if (targetIds.includes(player.id)) {
                if (panel) {
                    panel.classList.add('selectable');
                    panel.setAttribute('data-skill-target', 'true');
                }
            }
        });

        if (!this.skillTargetClickHandler) {
            this.skillTargetClickHandler = (e) => {
                const panel = e.target.closest('.player-panel[data-skill-target="true"]');
                if (panel && this.skillTargetCallback) {
                    const rawId = panel.getAttribute('data-player-id');
                    const playerId = rawId && !isNaN(Number(rawId)) ? parseInt(rawId) : rawId;
                    const player = this.players.find(p => p.id === playerId);
                    if (player && this.skillTargetIds && this.skillTargetIds.includes(playerId)) {
                        this._handleSkillTargetClick(player);
                    }
                }
            };
            const mainArea = document.getElementById('main-area');
            if (mainArea) mainArea.addEventListener('click', this.skillTargetClickHandler);
        }
    }

    /**
     * 处理技能目标面板点击（内部方法）
     * 单选模式：点击即提交
     * 多选模式：点选切换选中状态
     */
    _handleSkillTargetClick(player) {
        if (!this.skillTargetIds || !this.skillTargetIds.includes(player.id)) return;

        // 单选模式：点击即提交
        if (!this.skillTargetMax || this.skillTargetMax <= 1) {
            const cb = this.skillTargetCallback;
            this.clearTargetSelection();
            if (cb) cb(player);
            return;
        }

        // 多选模式：点选切换
        const idx = this.skillTargetSelectedIds.indexOf(player.id);
        if (idx >= 0) {
            this.skillTargetSelectedIds.splice(idx, 1);
        } else if (this.skillTargetSelectedIds.length < this.skillTargetMax) {
            this.skillTargetSelectedIds.push(player.id);
        }

        this._updateSkillTargetSelection();

        if (this.skillTargetOnSelectChange) {
            this.skillTargetOnSelectChange(this.skillTargetSelectedIds);
        }

        this.updateUI();
    }

    /**
     * 更新技能目标面板的选中视觉状态（内部方法）
     */
    _updateSkillTargetSelection() {
        this.players.forEach(player => {
            if (player.isDead) return;
            const container = this.getPlayerElement(player);
            const panel = container ? container.querySelector('.player-panel') : null;
            if (panel && panel.getAttribute('data-skill-target') === 'true') {
                if (this.skillTargetSelectedIds && this.skillTargetSelectedIds.includes(player.id)) {
                    panel.classList.add('selected-target');
                } else {
                    panel.classList.remove('selected-target');
                }
            }
        });
    }

    async askForTargetSelect(validTargets, tipMessage = '请选择目标') {
        return new Promise((resolve) => {
            // 防止重复 resolve（确认与取消可能同时到达）
            let settled = false;
            const finish = (target) => {
                if (settled) return;
                settled = true;
                resolve(target);
            };
            // 公共选目标入口：改用持久提示，避免瞬时 showTip 2s 后消失
            this.setOperationTip(tipMessage, { icon: '🎯', tone: 'skill' });
            this.showSkillTargets(validTargets, (target) => {
                this.clearTargetSelection();
                finish(target);
            }, {
                // 取消必须 resolve(null)，否则 await 该 Promise 的技能流程会永久悬挂
                onCancel: () => finish(null)
            });
        });
    }
    
    clearSkillState() {
        // 释放技能执行重入锁
        this._skillActivating = false;
        if (this._skillActivatingTimer) {
            clearTimeout(this._skillActivatingTimer);
            this._skillActivatingTimer = null;
        }
        this.activeSkill = null;
        this.skillTargets = [];
        this.skillStep = 0;
        // 清理手牌框选牌模式（如有）
        // 仅清理技能流程拥有的模式：弃牌(discard)/响应(response)是独立的交互通道，
        // 技能结束时的通用清理不能把它们一起关掉，否则会出现点击手牌无反应、只能等超时。
        let keepSelectMode = false;
        if (this.handAreaModeManager && this.handAreaModeManager.isSelectMode()) {
            const selectOwner = this.handAreaModeManager.getOwner();
            if (selectOwner === 'discard' || selectOwner === 'response') {
                keepSelectMode = true;
            } else {
                this.handAreaModeManager.exitMode();
            }
        }
        this.clearTargetSelection();
        // 清理持久操作提示（技能流程结束时一并清空，避免残留）
        // 弃牌/响应选牌仍在进行时提示条归它们所有，不能被技能清理误删
        if (!keepSelectMode) {
            this.clearOperationTip();
        }
    }

    // ========== 持久操作提示（OperationContextBar）统一入口 ==========
    // 设计目的：替代散落在技能发动流程中的瞬时 showTip（"请选择目标"等），
    //          改为在手牌框上方持续显示，直到操作流程结束。
    // 责权划分：
    //   - showTip（瞬时，2s 淡出）：用于错误/拒绝类提示（"不是你的回合"等）
    //   - setOperationTip（持久）：用于流程进行中提示（"请选择目标"等）
    // 入口统一：业务代码统一调本方法，不直接接触 OperationContextBar DOM。

    setOperationTip(text, options = {}) {
        if (this.operationContextBar) {
            this.operationContextBar.show(text, options);
        }
    }

    updateOperationTip(text, options = {}) {
        if (this.operationContextBar && this.operationContextBar.isVisible()) {
            this.operationContextBar.update(text, options);
        } else if (this.operationContextBar) {
            this.operationContextBar.show(text, options);
        }
    }

    clearOperationTip() {
        if (this.operationContextBar) {
            this.operationContextBar.hide();
        }
    }

    async activateGuose(player, skill) {
        // 兼容 card.suit 为 SUITS 对象或字符串两种形态（联机 enrichCard / 服务端快照）
        const isDiamond = (c) => !!c && (c.suit?.name === '♦' || c.suit === 'diamond' || c.suit === SUITS.DIAMOND);
        const handDiamondCards = player.hand.filter(isDiamond);
        const equipDiamondCards = Object.values(player.equips).filter(e => e !== null && isDiamond(e));
        const diamondCards = [...handDiamondCards, ...equipDiamondCards];
        if (diamondCards.length === 0) {
            this.showTip('你没有方块牌可以使用国色！');
            return;
        }

        this.activeSkill = { skill, player, type: 'guose' };
        this.skillStep = 1;

        const result = await this.askForHandSelect({
            title: '国色',
            includeEquips: true,
            cardFilter: isDiamond,
            equipFilter: isDiamond
        });

        if (!result.confirmed || !result.card) {
            this.clearSkillState();
            return;
        }

        this.activeSkill.selectedCard = result.card;
        this.skillStep = 2;

        // 持久提示：引导玩家选择乐不思蜀的目标
        this.setOperationTip('请选择【乐不思蜀】的目标', { icon: '🎯', tone: 'skill' });
        const validTargets = this.players.filter(p => {
            if (p === player || p.isDead) return false;
            if (p.judging.some(j => j.key === 'lebusishu')) return false;
            const qianxun = p.skills.find(s => s.name === '谦逊');
            if (qianxun && p.canUseSkill(qianxun)) {
                this.skillManager.ensureSkillRevealed(p, qianxun);  // 锁定技：亮将时机=触发时机
                return false;
            }
            return true;
        });

        if (validTargets.length === 0) {
            this.showTip('没有可选的目标！');
            this.clearSkillState();
            return;
        }

        this.showSkillTargets(validTargets, async (target) => {
            await this.executeGuose(player, skill, result.card, target, result.item);
        });
    }

    async executeGuose(player, skill, card, target, item = null) {
        if (this.isOnlineMode) {
            // 联机模式：card/target 由服务端 askSkillUse 流程获取，此处可能为 null
            this.log(`${player.name} 发动【国色】`, 'skill');
            // 联机动画由服务端确认后的 skill_activated 统一播放，客户端不再乐观播放，避免同一发动出现两次
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            // P38 修复：移除 skill.used 递增，broadcastAction 内部已对 skill.limit 技能递增并设置 _lastUsedSkill
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: target ? [target.id] : [],
                cardIds: card ? [card.id] : [],
                additionalData: {
                    confirmed: true,
                    // 服务端 GuoseSkill 读取 ctx.additionalData.cardId 解析源牌；
                    // 缺失会再次弹出选牌询问，导致客户端已 clearSkillState 后超时
                    cardId: card ? card.id : null,
                    cardIds: card ? [card.id] : []
                }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

        this.log(`${player.name} 发动【国色】，将【${card.getFullName()}】当作【乐不思蜀】对 ${target.name} 使用`, 'skill');
        // 技能动画先行：横幅入场后再使用牌
        await this.showSkillEffect(player, '国色', { targets: [target], entranceOnly: true });

        const isEquipCard = item && item.zone === 'equip';
        if (isEquipCard) {
            const slot = item.slot;
            if (slot) {
                await player.loseEquip(slot, this, 'guose');
            }
        } else {
            await player.useCardFromHand(card, this, { reason: 'use', toDiscardPile: false });
        }

        const originalCardInfo = { id: card.id, key: card.key, name: card.name, suit: card.suit, rank: card.rank, element: card.element, color: card.color };
        card.key = 'lebusishu';
        card.name = '乐不思蜀';
        card.data = { ...CARD_DATABASE['lebusishu'] };
        card.isConvertedCard = true;
        card.convertedBy = 'guose';
        card.convertedCards = [originalCardInfo];

        target.judging.push(card);

        const jizhi = player.skills.find(s => s.name === '集智');
        if (jizhi && player.canUseSkill(jizhi)) {
            this.log(`${player.name} 发动【集智】，摸一张牌`, 'skill');
            this.showSkillEffect(player, '集智');
            const handBefore = player.hand.length;
            player.draw(this.deck, 1, this);
            this.log(`${player.name} 摸了一张牌${Utils.formatStateChange(player, { handBefore })}`, 'system');
        }

        this.clearSkillState();
        this.updateUI();
    }
    
    async activateRende(player, skill) {
        if (player.hand.length === 0) {
            this.showTip('你没有手牌可以交给其他角色！');
            return;
        }

        this.activeSkill = { skill, player, type: 'rende' };
        this.skillStep = 1;

        // 流程进行中：改用持久提示，避免瞬时 showTip 2s 后消失导致用户不知当前在做什么
        this.setOperationTip('请选择要交给手牌的目标角色', { icon: '🤝', tone: 'skill' });

        const validTargets = this.players.filter(p => p !== player && !p.isDead);
        console.log(`[activateRende] validTargets: ${validTargets.map(p => p.name).join(', ')}`);
        this.showSkillTargets(validTargets, (target) => {
            console.log(`[activateRende] target clicked: ${target.name}, calling rendeSelectTarget`);
            this.rendeSelectTarget(player, skill, target);
        });
    }

    async rendeSelectTarget(player, skill, target) {
        console.log(`[rendeSelectTarget] called with target: ${target ? target.name : 'null'}`);
        this.activeSkill.target = target;
        this.skillStep = 2;

        this.clearTargetSelection();

        // 改造：进入手牌框选牌模式（融合到手牌框，不再弹独立选牌框）
        this.handAreaModeManager.enterMode(HAND_AREA_MODES.RENDE, {
            minCount: 1,
            maxCount: 1,
            onComplete: async (cards) => {
                if (cards && cards.length > 0) {
                    await this.executeRende(player, skill, target, cards[0]);
                } else {
                    this.clearSkillState();
                }
            },
            onCancel: () => {
                this.clearSkillState();
                this.updateUI();
            }
        });
        // 进入选牌后，更新持久提示为更具体的下一步指引
        this.setOperationTip(`选择要交给 ${target.name} 的牌`, {
            subtext: '选完点击"确定"',
            icon: '🤝',
            tone: 'skill'
        });
        this.updateUI();
    }
    
    async executeRende(player, skill, target, card) {
        // **C 修正**（2026-06-11，详见 MIGRATION_CLIENT_TODO.md 记录 3.1）：
        //   仁德累计给出牌数：从 `player.rendeCardsGiven`（顶层）→ `player.markers.rende.cardsGivenThisTurn`（嵌套）
        //   与服务端 RendeSkill.onActivateSkill 的状态路径完全一致
        if (!player.markers) player.markers = {};
        if (!player.markers.rende) player.markers.rende = {};
        if (typeof player.markers.rende.cardsGivenThisTurn === 'undefined') {
            player.markers.rende.cardsGivenThisTurn = 0;
        }
        const prevCount = player.markers.rende.cardsGivenThisTurn;

        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            // P38 修复：target/card 由服务端 askSkillUse 流程获取，此处可能为 null
            this.log(`${player.name} 发动【仁德】`, 'skill');
            // 联机动画由服务端 skill_activated 播放，避免客户端重复播放

            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: target ? [target.id] : [],
                cardIds: card ? [card.id] : [],
                additionalData: { confirmed: true }
            });

            this.clearSkillState();
            this.updateUI();
            return;
        }
        
        // 技能动画先行：横幅入场后再交牌结算
        await this.showSkillEffect(player, '仁德', { targets: [target], entranceOnly: true });

        const playerHandBefore = player.hand.length;
        const targetHandBefore = target.hand.length;
        await player.giveCardFromHand(card, this, target, { reason: 'rende' });
        player.markers.rende.cardsGivenThisTurn++;
        
        this.log(`${player.name} 发动【仁德】，交给 ${target.name} 【${card.getFullName()}】${Utils.formatStateChange(player, { handBefore: playerHandBefore })}${Utils.formatStateChange(target, { handBefore: targetHandBefore })}`, 'skill');
        
        
        if (prevCount < 2 && player.markers.rende.cardsGivenThisTurn >= 2 && player.hp < player.maxHp) {
            await player.heal(1, null);
            this.showHeal(player, 1);
            this.log(`${player.name} 【仁德】给出的牌首次达到两张，回复1点体力`, 'skill');
        }
        
        this.clearSkillState();
        this.updateUI();
    }
    
    async activateJijiang(player, skill) {
        if (skill.used >= (skill.limit || Infinity)) {
            this.showTip('本回合已发动过【激将】！');
            return;
        }

        if (player.role !== 'lord') {
            this.showTip('只有主公才能使用主公技【激将】！');
            return;
        }
        
        if (!player.canUseSha()) {
            const reason = player.getCannotUseShaReason();
            this.showTip(reason || '本回合已经使用过【杀】了！');
            return;
        }

        const helperPlayers = this.players.filter(p =>
            p !== player &&
            p.hp > 0 &&
            p.heroData &&
            p.heroData.faction === 'shu'
        );
        
        if (helperPlayers.length === 0) {
            this.showTip('没有蜀势力角色可以响应【激将】！');
            return;
        }
        
        const validTargets = this.players.filter(p => {
            if (p === player || p.isDead) return false;
            const distance = Utils.calculateDistance(this, player, p);
            const attackRange = player.getAttackRange();
            return distance <= attackRange;
        });
        
        if (validTargets.length === 0) {
            this.showTip('没有有效的【杀】目标！');
            return;
        }
        
        this.showTip('请选择杀的目标！');
        this.activeSkill = { skill, player, type: 'jijiang' };
        
        this.showSkillTargets(validTargets, async (target) => {
            this.clearTargetSelection();
            
            this.log(`${player.name} 发动主公技【激将】！`, 'skill');
            if (!this.isOnlineMode) {
                await this.showSkillEffect(player, '激将', { targets: [target], entranceOnly: true });
            }
            // 联机动画由服务端 skill_activated 播放，避免客户端重复播放

            if (this.isOnlineMode) {
                const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
                skill.used = (skill.used || 0) + 1;
                this.broadcastAction({
                    type: 'useSkill',
                    skillId: skillId,
                    skillName: skill.name,
                    targetIds: [target.id],
                    cardIds: [],
                    additionalData: {}
                });
                this.clearSkillState();
                this.updateUI();
                return;
            }
            
            let jijiangSuccess = false;
            let responseCard = null;
            let responder = null;
            
            for (const helper of helperPlayers) {
                if (helper.isAI) {
                    const isTeammate = this.isTeammate(helper, player);
                    
                    if (!isTeammate) {
                        continue;
                    }
                    
                    const shaCard = helper.hand.find(c => isShaCard(c));
                    const wushengSkill = this.skillManager.getPlayerSkill(helper, 'wusheng');
                    const longdanSkill = this.skillManager.getPlayerSkill(helper, 'longdan');

                    let foundCard = shaCard;

                    if (!foundCard && longdanSkill) {
                        foundCard = helper.findCard('shan');
                    }

                    if (!foundCard && wushengSkill) {
                        foundCard = helper.hand.find(c => typeof c.isRed === 'function' ? c.isRed() : c.suit?.color === 'red');
                    }
                    
                    if (foundCard) {
                        let shouldHelp = true;
                        
                        if (helper.hand.length <= 2) {
                            if (helper.hp <= 2) {
                                shouldHelp = false;
                            }
                        }
                        
                        if (shouldHelp) {
                            this.log(`${helper.name} 响应【激将】！`, 'skill');
                            await this.animateResponseCard(foundCard, helper);
                            await helper.useCardFromHand(foundCard, this, { reason: 'use' });
                            responseCard = foundCard;
                            responder = helper;
                            jijiangSuccess = true;
                            break;
                        }
                    }
                } else {
                    const customMsg = `${player.name} 发动【激将】，是否帮忙打出【杀】？`;
                    const response = await this.askForResponse(helper, 'sha', '激将', player, null, customMsg);
                    if (response.confirmed && response.card) {
                        this.log(`${helper.name} 响应【激将】！`, 'skill');
                        responseCard = response.card;
                        responder = helper;
                        jijiangSuccess = true;
                        break;
                    }
                }
            }
            
            if (jijiangSuccess && responseCard) {
                player.shaCount++;
                this.log(`${player.name} 对 ${target.name} 使用【杀】（通过【激将】）`, 'battle');
                await player.handleShaResponse(target, responseCard);
                this.updateUI();
            } else {
                this.showTip('没有蜀势力角色响应【激将】');
            }
            
            this.clearSkillState();
        });
    }

    async activateHuangtian(player, skill) {
        const zhangjiaoPlayer = this.players.find(p => 
            p.heroData && p.heroData.id === 'zhangjiao' && p.role === 'lord'
        );
        
        if (!zhangjiaoPlayer) {
            this.showTip('场上没有张角主公！');
            return;
        }
        
        if (!player.heroData || player.heroData.faction !== 'qun') {
            this.showTip('只有群势力角色才能发动【黄天】！');
            return;
        }
        
        if (player === zhangjiaoPlayer) {
            this.showTip('不能对自己发动【黄天】！');
            return;
        }
        
        const shanOrShandian = player.hand.filter(c => 
            c.key === 'shan' || c.key === 'shandian'
        );
        
        if (shanOrShandian.length === 0) {
            this.showTip('你没有【闪】或【闪电】可以交给张角！');
            return;
        }

        this.activeSkill = { skill, player, type: 'huangtian' };

        const result = await this.askForHandSelect({
            title: '黄天',
            minCount: 1,
            maxCount: 1,
            cardFilter: (c) => c.key === 'shan' || c.key === 'shandian'
        });

        if (result.confirmed && result.card) {
            const card = result.card;

            // 技能动画先行：横幅入场后再交牌（联机由服务端 skill_activated 播放）
            if (!this.isOnlineMode) {
                await this.showSkillEffect(player, '黄天', { targets: [zhangjiaoPlayer], entranceOnly: true });
            }

            if (this.isOnlineMode) {
                const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
                this.broadcastAction({
                    type: 'useSkill',
                    skillId: skillId,
                    skillName: skill.name,
                    targetIds: [zhangjiaoPlayer.id],
                    cardIds: [card.id],
                    additionalData: { confirmed: true }
                });
                this.clearSkillState();
                this.updateUI();
                return;
            }

            const playerHandBefore = player.hand.length;
            const targetHandBefore = zhangjiaoPlayer.hand.length;
            await player.giveCardFromHand(card, this, zhangjiaoPlayer, { reason: 'huangtian' });
            this.log(`${player.name} 发动【黄天】，将【${card.getFullName()}】交给 ${zhangjiaoPlayer.name}${Utils.formatStateChange(player, { handBefore: playerHandBefore })}${Utils.formatStateChange(zhangjiaoPlayer, { handBefore: targetHandBefore })}`, 'skill');
        }

        this.clearSkillState();
    }

    async activateJiushi(player, skill) {
        if (skill.used >= (skill.limit || Infinity)) {
            this.showTip('本回合已发动过【酒诗】！');
            return;
        }

        if (player.flipped) {
            this.showTip('武将牌已翻面，无法发动【酒诗】！');
            return;
        }

        if (!this.isOnlineMode && player.jiuUsedInPhase === player.currentPhase) {
            this.showTip('本阶段已经使用过【酒】了！');
            return;
        }

        // 联机模式：P38 早退模式 — 基本守卫后立即早退，只广播 useSkill 请求
        // 服务端流程：activateSkill → onActivateSkill → 翻面 + 构造虚拟酒牌 + useCard 走完整使用酒流程
        // 客户端通过事件同步：player_flip（翻面）、card_played/card_use（使用酒）、jiu_used（喝酒效果）、skill_activated（技能计数）
        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [],
                cardIds: [],
                additionalData: {}
            });
            this.clearSkillState();
            return;
        }

        // 调用SkillManager中的executeJiushi方法
        if (this.skillManager) {
            await this.skillManager.executeJiushi(this, player);
            skill.used = (skill.used || 0) + 1;
        }

        this.clearSkillState();
        this.updateUI();
    }
    
    async activateZhiheng(player, skill) {
        if (skill.used >= (skill.limit || Infinity)) {
            this.showTip('本回合已发动过【制衡】！');
            return;
        }

        const handCards = player.hand;
        const equipCards = Object.values(player.equips).filter(e => e !== null);

        if (handCards.length === 0 && equipCards.length === 0) {
            this.showTip('你没有牌可以制衡！');
            return;
        }

        this.activeSkill = { skill, player, type: 'zhiheng' };

        // 进入手牌框选牌模式（融合到手牌框，含装备卡）
        this.handAreaModeManager.enterMode(HAND_AREA_MODES.ZHIHENG, {
            minCount: 1,
            maxCount: 0, // 0 表示不限上限
            includeEquips: true,
            onComplete: async (result) => {
                // result 可能是 cards 数组（旧模式）或 items 数组（includeEquips 模式）
                let items;
                if (Array.isArray(result) && result.length > 0 && result[0].card) {
                    items = result;
                } else {
                    items = (result || []).map(c => ({ card: c, zone: 'hand' }));
                }
                if (items && items.length > 0) {
                    await this.executeZhiheng(player, skill, items);
                } else {
                    this.clearSkillState();
                }
            },
            onCancel: () => {
                this.clearSkillState();
                this.updateUI();
            }
        });
        // 进入选牌后显示持久提示（手牌+装备皆可选）
        this.setOperationTip('选择要制衡的牌', {
            subtext: '可选手牌与装备，选完点击"确定"',
            icon: '♻',
            tone: 'skill'
        });
        this.updateUI();
    }
    
    async executeZhiheng(player, skill, items) {
        const count = items.length;

        const handCards = [];
        const equipCards = [];

        items.forEach(item => {
            if (item.zone === 'equip') {
                equipCards.push(item.card);
            } else {
                handCards.push(item.card);
            }
        });

        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            const cardIds = items.map(i => i.card.id);

            this.log(`${player.name} 发动【制衡】，弃置 ${count} 张牌`, 'skill');
            // 联机动画由服务端 skill_activated 播放，避免客户端重复播放
            // P45 修复：移除冗余的 skill.used 递增
            // broadcastAction 内部已对 skill.limit 的技能递增 skill.used 并设置 _lastUsedSkill
            // 此处再递增会导致双倍计数，且失败时 onActionResult 只能回滚一次

            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [],
                cardIds: cardIds,
                additionalData: { confirmed: true }
            });

            this.clearSkillState();
            this.updateUI();
            return;
        }
        
        // 技能动画先行：先展示横幅入场，再结算弃牌与摸牌
        await this.showSkillEffect(player, '制衡', { entranceOnly: true });

        const handBefore = player.hand.length;
        for (const card of handCards) {
            await player.discardCard(card, this, { reason: 'zhiheng' });
        }
        
        for (const card of equipCards) {
            await player.discardCard(card, this, { reason: 'zhiheng' });
        }
        
        skill.used = (skill.used || 0) + 1;
        
        this.log(`${player.name} 发动【制衡】，弃置 ${count} 张牌${Utils.formatStateChange(player, { handBefore: handBefore })}`, 'skill');
        
        const drawHandBefore = player.hand.length;
        player.draw(this.deck, count, this);
        this.log(`${player.name} 摸了 ${count} 张牌${Utils.formatStateChange(player, { handBefore: drawHandBefore })}`, 'card');
        
        this.clearSkillState();
        this.updateUI();
    }
    
    async activateFanjian(player, skill) {
        if (skill.used >= (skill.limit || Infinity)) {
            this.showTip('本回合已发动过【反间】！');
            return;
        }

        if (player.hand.length === 0) {
            this.showTip('你没有手牌可以用于反间！');
            return;
        }
        
        this.activeSkill = { skill, player, type: 'fanjian' };
        this.skillStep = 1;

        this.showTip('请选择反间的目标角色');
        
        const validTargets = this.players.filter(p => p !== player && !p.isDead);
        this.showSkillTargets(validTargets, (target) => {
            this.fanjianSelectTarget(player, skill, target);
        });
    }
    
    async fanjianSelectTarget(player, skill, target) {
        this.clearTargetSelection();

        if (player.hand.length === 0) {
            this.showTip('周瑜没有手牌！');
            this.clearSkillState();
            return;
        }

        // 联机模式：花色与手牌均由服务端驱动（目标选花色 → 目标选牌）
        // 客户端只上报目标，避免发动者代替目标完成选择
        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            this.activeSkill = { skill, player, type: 'fanjian', target };
            this.log(`${player.name} 发动【反间】`, 'skill');
            // 联机动画由服务端 skill_activated 播放，避免客户端重复播放
            this.broadcastAction({
                type: 'useSkill',
                skillId,
                skillName: skill.name,
                targetIds: [target.id],
                cardIds: [],
                additionalData: { confirmed: true }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

        this.activeSkill = { skill, player, type: 'fanjian', step: 'selectSuit', target };
        this.log(`${player.name} 发动【反间】`, 'skill');
        // 技能动画先行：横幅入场后再进入选花色/结算流程
        await this.showSkillEffect(player, '反间', { targets: [target], entranceOnly: true });

        const suits = ['红桃', '方块', '黑桃', '梅花'];

        if (target.isAI) {
            const selectedSuit = suits[Utils.randomInt(0, 3)];
            this.log(`${target.name} 猜测花色：${selectedSuit}`, 'system');
            await this.executeFanjianStep2(player, skill, target, selectedSuit);
        } else {
            this.skillStep = 2;
            this.showTip('请选择一种花色（猜周瑜手牌的花色）');

            const result = await this.askForSuitSelect('反间', `请选择一种花色（猜周瑜手牌的花色）`, suits);

            if (!result) {
                this.clearSkillState();
                return;
            }

            this.log(`${target.name} 猜测花色：${result}`, 'system');
            await this.executeFanjianStep2(player, skill, target, result);
        }
    }

    async executeFanjianStep2(player, skill, target, guessedSuit) {
        this.activeSkill = { skill, player, type: 'fanjian', step: 'selectCard', target, guessedSuit };

        if (player.hand.length === 0) {
            this.showTip('周瑜没有手牌了！');
            this.clearSkillState();
            return;
        }

        if (target.isAI) {
            const randomCard = player.hand[Utils.randomInt(0, player.hand.length - 1)];
            await this.executeFanjianStep3(player, skill, target, guessedSuit, randomCard);
        } else {
            this.skillStep = 3;
            this.showTip('请选择周瑜的一张手牌');

            const result = await this.askForCardSelect(
                '反间',
                '请选择周瑜的一张手牌',
                player.hand,
                player.hand  // hiddenCards: 所有手牌显示为牌背，与顺手牵羊选对方手牌时一致
            );

            if (!result.confirmed || !result.card) {
                this.clearSkillState();
                return;
            }

            await this.executeFanjianStep3(player, skill, target, guessedSuit, result.card);
        }
    }

    async executeFanjianStep3(player, skill, target, guessedSuit, selectedCard) {
        this.activeSkill = { skill, player, type: 'fanjian', step: 'reveal', target, guessedSuit, card: selectedCard };

        // 联机模式已在 fanjianSelectTarget 提前返回，此处仅处理单机流程
        const playerHandBefore = player.hand.length;
        const targetHandBefore = target.hand.length;
        await player.giveCardFromHand(selectedCard, this, target, { reason: 'fanjian' });

        this.log(`${target.name} 猜测花色：${guessedSuit}，周瑜交出：【${selectedCard.getFullName()}】${Utils.formatStateChange(player, { handBefore: playerHandBefore })}${Utils.formatStateChange(target, { handBefore: targetHandBefore })}`, 'system');

        skill.used++;

        await this.executeFanjianStep4(player, skill, target, guessedSuit, selectedCard);
    }

    async executeFanjianStep4(player, skill, target, guessedSuit, selectedCard) {
        const suitToChinese = {
            [SUITS.HEART.name]: '红桃',
            [SUITS.DIAMOND.name]: '方块',
            [SUITS.SPADE.name]: '黑桃',
            [SUITS.CLUB.name]: '梅花'
        };
        const chineseToSuitName = {
            '红桃': SUITS.HEART.name,
            '方块': SUITS.DIAMOND.name,
            '黑桃': SUITS.SPADE.name,
            '梅花': SUITS.CLUB.name
        };

        const guessedSuitName = chineseToSuitName[guessedSuit];
        const actualSuitName = selectedCard.suit.name;
        const actualSuitChinese = suitToChinese[actualSuitName];

        this.showTip(`展示结果：${actualSuitChinese}`);
        this.log(`展示结果：${actualSuitChinese}`, 'system');

        if (guessedSuitName !== actualSuitName) {
            await target.takeDamage(1, player);
            this.updateUI();
        } else {
            this.log(`${target.name} 猜对花色，免受伤害`, 'system');
            this.updateUI();
        }

        this.clearSkillState();
    }
    
    async activateLijian(player, skill) {
        if (skill.used >= (skill.limit || Infinity)) {
            this.showTip('本回合已发动过【离间】！');
            return;
        }

        if (player.hand.length === 0) {
            this.showTip('你需要弃置一张牌来发动离间！');
            return;
        }
        
        // 与服务端 LijianSkill 保持一致：使用玩家级 gender，避免暗将/双武将 heroData 为空时漏掉合法目标
        const males = this.players.filter(p => p !== player && !p.isDead && p.gender === 'male');
        if (males.length < 2) {
            this.showTip('需要至少两名其他男性角色才能发动离间！');
            return;
        }
        
        this.activeSkill = { skill, player, type: 'lijian', males };
        this.skillStep = 1;

        this.showTip('请选择第一名男性角色（决斗发起者）');
        this.showSkillTargets(males, (target1) => {
            this.lijianSelectTarget1(player, skill, target1, males);
        });
    }
    
    async lijianSelectTarget1(player, skill, target1, males) {
        this.activeSkill.target1 = target1;
        this.skillStep = 2;
        
        const remainingMales = males.filter(m => m !== target1);
        this.clearTargetSelection();
        
        this.showTip(`请选择第二名男性角色（决斗对象，${target1.name} 将对其决斗）`);
        this.showSkillTargets(remainingMales, (target2) => {
            this.lijianSelectTarget2(player, skill, target1, target2);
        });
    }
    
    async lijianSelectTarget2(player, skill, target1, target2) {
        this.clearTargetSelection();

        const result = await this.askForHandSelect({
            title: '离间',
            minCount: 1,
            maxCount: 1
        });

        if (result.confirmed && result.card) {
            await this.executeLijian(player, skill, target1, target2, result.card);
        } else {
            this.clearSkillState();
        }
    }
    
    async executeLijian(player, skill, target1, target2, discardCard) {
        if (this.isOnlineMode) {
            // 联机模式：target1/target2/discardCard 由服务端 askSkillUse 流程获取，此处可能为 null
            this.log(`${player.name} 发动【离间】`, 'skill');
            // 联机动画由服务端 skill_activated 播放，避免客户端重复播放
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            // P38 修复：移除 skill.used 递增，broadcastAction 内部已对 skill.limit 技能递增并设置 _lastUsedSkill
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: target1 && target2 ? [target1.id, target2.id] : [],
                cardIds: discardCard ? [discardCard.id] : [],
                additionalData: { confirmed: true }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

        // 技能动画先行：横幅入场后再弃牌并结算决斗
        await this.showSkillEffect(player, '离间', { targets: [target1, target2], entranceOnly: true });

        skill.used++;

        const handBefore = player.hand.length;
        await player.discardCard(discardCard, this, { reason: 'lijian' });
        this.log(`${player.name} 发动【离间】，弃置【${discardCard.getFullName()}】${Utils.formatStateChange(player, { handBefore })}`, 'skill');

        if (!target1.isDead && !target2.isDead) {
            this.log(`${target1.name} 对 ${target2.name} 发起决斗`, 'battle');
            await target1.handleJuedou(target2);
        }
        
        this.clearSkillState();
        this.updateUI();
    }

    async activateLuanji(player, skill) {
        if (player.hand.length < 2) {
            this.showTip('你需要至少两张手牌才能发动【乱击】！');
            return;
        }

        this.activeSkill = { skill, player, type: 'luanji' };

        this.showTip('请选择两张相同花色的手牌');

        // 仅允许选择「本手牌中总数 >= 2」的花色，避免玩家先选错再被拒绝、无法重试
        const suitKey = (card) => {
            if (!card || !card.suit) return '';
            return typeof card.suit === 'object' ? card.suit.name : card.suit;
        };
        const suitCounts = new Map();
        for (const c of player.hand) {
            const k = suitKey(c);
            suitCounts.set(k, (suitCounts.get(k) || 0) + 1);
        }

        const result = await this.askForHandSelect({
            title: '乱击',
            minCount: 2,
            maxCount: 2,
            cardFilter: (c) => (suitCounts.get(suitKey(c)) || 0) >= 2
        });

        if (result.confirmed && result.cards.length === 2) {
            if (suitKey(result.cards[0]) !== suitKey(result.cards[1])) {
                this.showTip('必须选择两张相同花色的手牌！');
                this.clearSkillState();
                return;
            }
            await this.executeLuanji(player, skill, result.cards);
        } else {
            this.clearSkillState();
        }
    }

    /**
     * 转化牌技能统一处理器（武圣/龙胆/奇袭/连环等）
     * 由 continueActivateSkill 中 skill.activatable && skill.isConvert 条件路由到此
     * 流程：获取可转化手牌 → askForHandSelect 选源牌 → [连环: 使用/重铸选择] → 构造 effectiveCard → 单机/联机分支
     *
     * 设计原则：
     *   1. 元数据驱动：转化条件/目标/过滤由 SKILL_DATABASE 的 convertTo/convertFilter 字段驱动
     *   2. 复用基础设施：复用 askForHandSelect、processNormalCardSelect、showSkillTargets、broadcastAction
     *   3. 责权清晰：本方法只负责"主动发动流程编排"，转化逻辑由 SkillConvertHelper 提供
     *   4. 入口统一：所有转化牌技能走同一个处理器，避免 switch-case 硬编码
     */
    async activateConvertSkill(player, skill) {
        // 从 SkillConvertHelper 获取公共辅助函数（元数据驱动的转化协议）
        const { getConvertibleCards, createEffectiveCard, getValidConvertTargets, getMaxTargetsFor } = window.SkillConvertHelper || {};

        // 1. 获取技能元数据（优先从 SKILL_DATABASE 获取完整元数据）
        const skillMeta = (typeof SKILL_DATABASE !== 'undefined' && SKILL_DATABASE[skill.id]) || skill;
        if (!skillMeta.isConvert || !skillMeta.convertTo) {
            this.showTip(`【${skill.name}】不是转化牌技能`);
            return;
        }

        // 2. 过滤可转化的手牌（由 SkillConvertHelper 基于元数据驱动）
        const convertibleCards = getConvertibleCards ? getConvertibleCards(player, skillMeta) : [];
        if (convertibleCards.length === 0) {
            const label = skillMeta.convertSourceLabel || '符合条件的牌';
            this.showTip(`没有${label}可发动【${skill.name}】`);
            return;
        }

        this.activeSkill = { skill, player, type: 'convert' };

        // 3. 选 1 张源牌（复用 askForHandSelect 进入手牌区选牌模式）
        const result = await this.askForHandSelect({
            title: skill.name,
            minCount: 1,
            maxCount: 1,
            cardFilter: c => convertibleCards.some(cc => cc.id === c.id)
        });

        if (!result.confirmed || !result.card) {
            this.clearSkillState();
            return;
        }

        const sourceCard = result.card;

        // 4. 连环特殊处理：选牌后弹出"使用/重铸"选择
        if (skillMeta.convertRecastable) {
            const choice = await this.askForLianhuanChoice(sourceCard);
            if (choice === 'recast') {
                // 重铸：复用现有 executeLianhuanRecast（已处理联机）
                await this.executeLianhuanRecast(player, sourceCard, this._findCardEl(sourceCard));
                return;
            }
            if (choice !== 'use') {
                // 取消
                this.clearSkillState();
                return;
            }
            // choice === 'use'：继续走转化使用流程
        }

        // 5. 构造转化后的 effectiveCard（由 SkillConvertHelper 基于元数据驱动）
        const effectiveCard = createEffectiveCard ? createEffectiveCard(sourceCard, skillMeta) : sourceCard;
        const skillName = skill.name;
        const targetCardName = effectiveCard.name;
        this.log(`${player.name} 发动【${skillName}】，将${sourceCard.getFullName ? sourceCard.getFullName() : `【${sourceCard.name}】`}当作【${targetCardName}】使用`, 'skill');
        // 动画统一在"确认目标并实际使用"后由执行分支播放，避免选目标前先播一次、出牌时再播一次
        // 改用持久提示：玩家可清晰看到转化效果，直到选完目标或取消
        this.setOperationTip(`【${skillName}】将 ${sourceCard.name} 当作【${targetCardName}】使用`, {
            subtext: '请选择目标',
            icon: '⚡',
            tone: 'skill'
        });

        // 6. 分支：单机 / 联机
        if (this.isOnlineMode) {
            // 联机模式：选目标 → broadcastAction({type:'useSkill'}) → 服务端 onActivateSkill 执行
            const validTargets = getValidConvertTargets ? getValidConvertTargets(effectiveCard, player, this) : [];
            if (validTargets.length === 0) {
                this.showTip('没有可选的目标');
                this.clearSkillState();
                return;
            }
            const maxTargets = getMaxTargetsFor ? getMaxTargetsFor(skillMeta.convertTo) : 1;
            this.showSkillTargets(validTargets, async (selectedTargets) => {
                const targetIds = Array.isArray(selectedTargets)
                    ? selectedTargets.map(p => p.id)
                    : [selectedTargets.id];
                this.broadcastAction({
                    type: 'useSkill',
                    skillId: skillMeta.id,
                    skillName: skillName,
                    targetIds: targetIds,
                    cardIds: [sourceCard.id],
                    additionalData: {
                        confirmed: true,
                        cardId: sourceCard.id,
                        actionType: 'use'
                    }
                });
                this.clearSkillState();
                this.updateUI();
            }, { maxTargets });
        } else {
            // 单机模式：构造 effectiveCard → processNormalCardSelect 复用现有出牌流程
            // （选目标/校验/执行/消耗/弃置全复用，零新增执行代码）
            // 进入标准出牌流程前清除 activeSkill：此后流程与正常出牌完全一致（正常出牌 activeSkill 恒为 null）。
            // 若不清除，取消/确认出牌后 activeSkill 残留 → isConfirmingSkill 恒真 → 取消按钮常显、结束回合按钮被遮挡。
            // （activeSkill 的提示条清理由 clearTargetSelection → clearOperationTip 负责，此处不重复处理）
            this.activeSkill = null;
            const cardEl = this._findCardEl(sourceCard);
            this.processNormalCardSelect(sourceCard, cardEl, effectiveCard, true);
        }
    }

    /**
     * 根据卡牌 id 查找手牌区的 DOM 元素
     * 用于从技能按钮发动时（非手牌点击）获取 cardElement
     * @param {Object} card - 卡牌对象
     * @returns {HTMLElement|null} 手牌元素，查不到返回 null
     */
    _findCardEl(card) {
        if (!card || !card.id) return null;
        return document.querySelector(`.hand-card[data-card-id="${card.id}"]`);
    }

    async executeLuanji(player, skill, cards) {
        if (this.isOnlineMode) {
            // 联机模式：cards 由服务端 askSkillUse 流程获取，此处可能为 []
            this.log(`${player.name} 发动【乱击】`, 'skill');
            // 联机动画由服务端 skill_activated 播放，避免客户端重复播放
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [],
                cardIds: Array.isArray(cards) ? cards.map(c => c.id) : [],
                additionalData: {
                    confirmed: true,
                    // 服务端 LuanjiSkill._selectPair 读取 ctx.additionalData.cardIds；
                    // 缺失会再次弹出选牌询问，导致客户端已 clearSkillState 后超时
                    cardIds: Array.isArray(cards) ? cards.map(c => c.id) : []
                }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

        this.log(`${player.name} 发动【乱击】，将两张【${cards[0].getFullName()}】和【${cards[1].getFullName()}】当作【万箭齐发】使用`, 'skill');
        // 技能动画先行：横幅入场后再结算用牌
        await this.showSkillEffect(player, '乱击', { entranceOnly: true });

        skill.used++;

        const hadOneCard = player.hand.length === 2;
        cards.forEach(card => player.loseHand(card));

        for (const card of cards) {
            await this.deck.discard(card, { type: 'player', player, from: 'hand' }, 'use');
        }

        if (hadOneCard) {
            await player.checkAndTriggerLianying(this);
        }

        const jizhi = player.skills.find(s => s.name === '集智');
        if (jizhi && player.canUseSkill(jizhi)) {
            this.log(`${player.name} 发动【集智】，摸一张牌`, 'skill');
            this.showSkillEffect(player, '集智');
            const handBefore = player.hand.length;
            player.draw(this.deck, 1, this);
            this.log(`${player.name} 摸了一张牌${Utils.formatStateChange(player, { handBefore })}`, 'system');
            this.updateUI();
        }

        // 2. 创建虚拟万箭齐发卡牌用于动画和效果结算
        const wanjianCard = new Card('wanjian', cards[0].suit, cards[0].rank);
        wanjianCard.owner = player;
        wanjianCard.isConvertedCard = true;
        wanjianCard.convertedBy = 'luanji';
        wanjianCard.convertedCards = cards;
        wanjianCard.data = CARD_DATABASE['wanjian'];

        // 获取AOE目标（与万箭齐发一致）
        let targetPlayers = this.players.filter(p => p !== player && !p.isDead);
        if (this.skillManager) {
            targetPlayers = this.skillManager.filterTargets(wanjianCard, player, targetPlayers);
        }

        // 高亮显示目标
        const targetElements = [];
        targetPlayers.forEach((p) => {
            const tElement = this.getPlayerElement(p);
            if (tElement) {
                targetElements.push(tElement);
                const tPanel = tElement.querySelector('.player-panel');
                if (tPanel) {
                    tPanel.classList.add('selected-target');
                }
            }
        });

        // 播放万箭齐发音效
        if (typeof soundManager !== 'undefined') {
            soundManager.playTrick();
        }

        // 3. 显示与万箭齐发完全一致的动画（包括飞向目标和箭头线）
        const playerEl = this.getPlayerElement(player);
        if (playerEl) {
            await this.animateCardFly(wanjianCard, playerEl, null, 1000, targetPlayers, player);
        }

        // 清除目标高亮
        targetElements.forEach(el => {
            const panel = el.querySelector('.player-panel');
            if (panel) {
                panel.classList.remove('selected-target');
            }
        });

        // 4. 执行万箭齐发效果
        await player.handleAOEResponse(wanjianCard, 'shan', '闪');

        this.clearSkillState();
        this.updateUI();
    }

    async activateQingnang(player, skill) {
        if (skill.used >= (skill.limit || Infinity)) {
            this.showTip('本回合已发动过【青囊】！');
            return;
        }

        if (player.hand.length === 0) {
            this.showTip('你需要至少一张手牌才能发动【青囊】！');
            return;
        }

        this.activeSkill = { skill, player, type: 'qingnang' };

        this.showTip('请选择一名角色');

        const validTargets = this.players.filter(p => !p.isDead && p.hp < p.maxHp);
        if (validTargets.length === 0) {
            this.showTip('没有需要回血的角色！');
            this.clearSkillState();
            return;
        }

        this.showSkillTargets(validTargets, (target) => {
            this.qingnangSelectTarget(player, skill, target);
        });
    }

    async qingnangSelectTarget(player, skill, target) {
        this.clearTargetSelection();

        const result = await this.askForHandSelect({
            title: '青囊',
            minCount: 1,
            maxCount: 1
        });

        if (result.confirmed && result.card) {
            await this.executeQingnang(player, skill, target, result.card);
        } else {
            this.clearSkillState();
        }
    }

    async executeQingnang(player, skill, target, discardCard) {
        if (this.isOnlineMode) {
            // 联机模式：target/discardCard 由服务端 askSkillUse 流程获取，此处可能为 null
            this.log(`${player.name} 发动【青囊】`, 'skill');
            // 联机动画由服务端 skill_activated 播放，避免客户端重复播放
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            // P38 修复：移除 skill.used 递增，broadcastAction 内部已对 skill.limit 技能递增并设置 _lastUsedSkill
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: target ? [target.id] : [],
                cardIds: discardCard ? [discardCard.id] : [],
                additionalData: { confirmed: true }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

        // 技能动画先行：横幅入场后再弃牌并回复体力
        await this.showSkillEffect(player, '青囊', { targets: [target], entranceOnly: true });

        skill.used++;

        const handBefore = player.hand.length;
        await player.discardCard(discardCard, this, { reason: 'qingnang' });
        this.log(`${player.name} 发动【青囊】，弃置【${discardCard.getFullName()}】${Utils.formatStateChange(player, { handBefore })}`, 'skill');

        await target.heal(1, player);
        this.showHeal(target, 1);

        this.clearSkillState();
        this.updateUI();
    }

    async activateKurou(player, skill) {
        if (player.hp <= 0) {
            this.showTip('你当前体力不足，无法发动【苦肉】！');
            return;
        }

        this.activeSkill = { skill, player, type: 'kurou' };

        if (this.isOnlineMode) {
            // 联机模式：直接走 executeKurou（内部 broadcastAction）
            // 服务端 askSkillUse 会弹"亮将并发动"对话框（取消由该对话框的"不发动"按钮处理）
            await this.executeKurou(player, skill);
            return;
        }

        // 单机模式：本地弹"是否发动"对话框
        const result = await this.askForYesNo(
            '苦肉',
            `是否发动【苦肉】，失去1点体力并摸两张牌？`
        );

        if (result) {
            await this.executeKurou(player, skill);
        } else {
            this.clearSkillState();
        }
    }

    async executeKurou(player, skill) {
        this.log(`${player.name} 发动【苦肉】`, 'skill');
        // 技能动画先行：先展示【苦肉】横幅入场，再失去体力并摸牌（联机由服务端 skill_activated 播放）
        if (!this.isOnlineMode) {
            await this.showSkillEffect(player, '苦肉', { entranceOnly: true });
        }

        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [],
                cardIds: [],
                additionalData: {}
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

        skill.used++;

        await player.loseHp(1);

        const handBefore = player.hand.length;
        const drawnCards = await player.draw(this.deck, 2, this);
        this.log(`${player.name} 摸两张牌${Utils.formatStateChange(player, { handBefore })}`, 'draw');

        this.clearSkillState();
        this.updateUI();
    }

    async activateTianyi(player, skill) {
        if (skill.used >= (skill.limit || Infinity)) {
            this.showTip('本回合已发动过【天义】！');
            return;
        }

        if (player.hand.length === 0) {
            this.showTip('你没有手牌，无法发动【天义】！');
            return;
        }

        const validTargets = this.players.filter(p => 
            p !== player && !p.isDead && p.hand.length > 0
        );

        if (validTargets.length === 0) {
            this.showTip('没有可以进行拼点的目标！');
            return;
        }

        this.activeSkill = { skill, player, type: 'tianyi' };

        const target = await this.askForTargetSelect(
            validTargets,
            '请选择一名角色进行拼点'
        );

        if (target) {
            await this.executeTianyi(player, target, skill);
        } else {
            this.clearSkillState();
        }
    }

    async executeTianyi(player, target, skill) {
        if (this.isOnlineMode) {
            // 联机模式：target 由服务端 askSkillUse 流程获取，此处可能为 null
            this.log(`${player.name} 发动【天义】`, 'skill');
            // 联机动画由服务端 skill_activated 播放，避免客户端重复播放
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            // P38 修复：移除 skill.used 递增，broadcastAction 内部已对 skill.limit 技能递增并设置 _lastUsedSkill
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: target ? [target.id] : [],
                cardIds: [],
                additionalData: { confirmed: true }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

        this.log(`${player.name} 对 ${target.name} 发动【天义】`, 'skill');
        // 技能动画先行：横幅入场后再进行拼点
        await this.showSkillEffect(player, '天义', { targets: [target], entranceOnly: true });

        skill.used++;

        const result = await this.executePindian(player, target, {
            skillName: '天义',
            initiatorPrompt: '请选择一张手牌进行拼点',
            targetPrompt: '请选择一张手牌进行拼点',
            showAnimation: true
        });

        if (result.isCancelled) {
            this.clearSkillState();
            this.updateUI();
            return;
        }

        if (result.winner === player) {
            this.log(`${player.name} 拼点胜利！本回合使用【杀】可额外选择一个目标、无视距离、无视防具`, 'skill');
            // 修复（2026-07-14）：天义状态迁移到 markers.tianyi 命名空间（与服务端对齐）
            if (!player.markers) player.markers = {};
            player.markers.tianyi = { won: true };
        } else {
            this.log(`${player.name} 拼点失败！本回合不能使用【杀】`, 'skill');
            if (!player.markers) player.markers = {};
            player.markers.tianyi = { shaDisabled: true };
        }

        this.clearSkillState();
        this.updateUI();
    }

    async activateJieyin(player, skill) {
        if (skill.used >= (skill.limit || Infinity)) {
            this.showTip('本回合已使用过结姻');
            return;
        }

        // 需要至少2张手牌
        if (player.hand.length < 2) {
            this.showTip('你需要至少两张手牌才能发动【结姻】！');
            return;
        }

        // 需要存在已受伤的男性角色
        const validTargets = this.players.filter(p => 
            p !== player && 
            !p.isDead && 
            p.gender === 'male' && 
            p.hp < p.maxHp
        );

        if (validTargets.length === 0) {
            this.showTip('没有已受伤的男性角色！');
            return;
        }

        this.activeSkill = { skill, player, type: 'jieyin' };

        const target = await this.askForTargetSelect(
            validTargets,
            '请选择一名已受伤的男性角色'
        );

        if (target) {
            await this.jieyinSelectTarget(player, skill, target);
        } else {
            this.clearSkillState();
        }
    }

    async jieyinSelectTarget(player, skill, target) {
        this.clearTargetSelection();

        // 选择两张手牌弃置
        const result = await this.askForHandSelect({
            title: '结姻',
            minCount: 2,
            maxCount: 2
        });

        if (!result.confirmed || !result.cards || result.cards.length !== 2) {
            this.clearSkillState();
            return;
        }

        await this.executeJieyin(player, skill, target, result.cards);
    }

    async executeJieyin(player, skill, target, discardCards) {
        if (this.isOnlineMode) {
            // 联机模式：target/discardCards 由服务端 askSkillUse 流程获取，此处可能为 null/[]
            this.log(`${player.name} 发动【结姻】`, 'skill');
            // 联机动画由服务端 skill_activated 播放，避免客户端重复播放
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            // P38 修复：移除 skill.used 递增，broadcastAction 内部已对 skill.limit 技能递增并设置 _lastUsedSkill
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: target ? [target.id] : [],
                cardIds: Array.isArray(discardCards) ? discardCards.map(c => c.id) : [],
                additionalData: { confirmed: true }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

        this.log(`${player.name} 发动【结姻】`, 'skill');
        // 技能动画先行：横幅入场后再弃牌并回复体力
        await this.showSkillEffect(player, '结姻', { targets: [target], entranceOnly: true });

        skill.used++;

        const handBefore = player.hand.length;
        for (const c of discardCards) await player.discardCard(c, this, { reason: 'jieyin' });
        this.log(`${player.name} 弃置了两张手牌${Utils.formatStateChange(player, { handBefore })}`, 'card');

        // 回复体力
        if (player.hp < player.maxHp) {
            await player.heal(1, player);
            this.showHeal(player, 1);
        }

        if (target.hp < target.maxHp) {
            await target.heal(1, player);
            this.showHeal(target, 1);
        }

        this.clearSkillState();
        this.updateUI();
    }

    async activateDingpin(player, skill) {
        const result = this.skillManager.handleDingpin({ player, game: this });
        
        if (!result || !result.canTrigger) {
            this.showTip('无法发动【定品】：没有符合条件的牌或目标');
            return;
        }
        
        if (result.availableCards.length === 0) {
            this.showTip('你没有可以弃置的牌（需要与本回合使用/弃置的牌类别不同）');
            return;
        }
        
        if (result.validTargets.length === 0) {
            this.showTip('没有可以发动的目标（需要已受伤且本回合未对其发动过定品）');
            return;
        }
        
        this.activeSkill = { skill, player, type: 'dingpin', availableCards: result.availableCards, validTargets: result.validTargets };

        const target = await this.askForTargetSelect(
            result.validTargets,
            '请选择一名已受伤的角色发动【定品】'
        );
        
        if (!target) {
            this.clearSkillState();
            return;
        }
        
        await this.dingpinSelectTarget(player, skill, target, result.availableCards);
    }

    async dingpinSelectTarget(player, skill, target, availableCards) {
        this.clearTargetSelection();
        
        const cardResult = await this.askForHandSelect({
            title: '定品',
            minCount: 1,
            maxCount: 1,
            cardFilter: (c) => availableCards.includes(c)
        });
        
        if (!cardResult.confirmed || !cardResult.card) {
            this.clearSkillState();
            return;
        }
        
        await this.executeDingpin(player, skill, target, cardResult.card);
    }

    async executeDingpin(player, skill, target, card) {
        if (this.isOnlineMode) {
            // 联机模式：target/card 由服务端 askSkillUse 流程获取，此处可能为 null
            this.log(`${player.name} 发动【定品】`, 'skill');
            // 联机动画由服务端 skill_activated 播放，避免客户端重复播放
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            // P38 修复：skill.used 由 broadcastAction 内部对 skill.limit 技能递增，此处无需重复
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: target ? [target.id] : [],
                cardIds: card ? [card.id] : [],
                additionalData: { confirmed: true }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

        this.log(`${player.name} 发动【定品】`, 'skill');
        // 技能动画先行：横幅入场后再弃牌并判定
        await this.showSkillEffect(player, '定品', { targets: [target], entranceOnly: true });

        skill.used++;
        
        const handBefore = player.hand.length;
        await player.discardCard(card, this, { reason: 'dingpin' });
        
        if (!player.discardedCardTypesThisTurn) player.discardedCardTypesThisTurn = [];
        if (!player.discardedCardTypesThisTurn.includes(card.type)) {
            player.discardedCardTypesThisTurn.push(card.type);
        }
        
        this.log(`${player.name} 弃置了【${card.getFullName()}】${Utils.formatStateChange(player, { handBefore })}`, 'card');
        
        const judgeCard = this.deck.draw(1)[0];
        
        await this.skillAnimationManager.playJudgeAnimation(player, judgeCard, {
            judgeEffectName: '定品',
            showResult: false,
            flipDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_FLIP_DELAY) || 500,
            cleanupDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000
        });

        this.log(`判定牌为【${judgeCard.getFullName()}】`, 'card');
        
        const isBlack = judgeCard.suit === SUITS.SPADE || judgeCard.suit === SUITS.CLUB;
        
        if (isBlack) {
            const lostHp = target.maxHp - target.hp;
            const targetHandBefore = target.hand.length;
            target.draw(this.deck, lostHp, this);
            this.log(`${target.name} 摸了${lostHp}张牌${Utils.formatStateChange(target, { handBefore: targetHandBefore })}`, 'card');
            
            if (!player.dingpinUsedOnTargets) {
                player.dingpinUsedOnTargets = [];
            }
            player.dingpinUsedOnTargets.push(target.id);
        } else {
            player.flip();
            this.log(`${player.name} 的武将牌被翻面`, 'system');
        }

        this.clearSkillState();
        this.updateUI();
    }

    async activateLuanwu(player, skill) {
        if (skill.used >= (skill.limit || Infinity)) {
            this.showTip('本回合已发动过【乱武】！');
            return;
        }

        const result = this.skillManager.handleLuanwu({ player, game: this });
        
        if (!result || !result.canTrigger) {
            this.showTip('无法发动【乱武】');
            return;
        }
        
        const otherPlayers = this.players.filter(p => p !== player && !p.isDead);
        if (otherPlayers.length === 0) {
            this.showTip('没有其他角色可以发动【乱武】');
            return;
        }

        this.activeSkill = { skill, player, type: 'luanwu' };

        const confirm = await this.askForYesNo('乱武', `是否发动【乱武】？这将令除你外的所有角色依次对与其距离最近的角色使用一张【杀】，无法做到者失去1点体力。`);

        if (confirm) {
            this.log(`${player.name} 发动【乱武】`, 'skill');
            if (!this.isOnlineMode) {
                await this.showSkillEffect(player, '乱武', { entranceOnly: true });
            }
            // 联机动画由服务端 skill_activated 播放，避免客户端重复播放

            if (this.isOnlineMode) {
                const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
                // P38 修复：移除 skill.used 递增，broadcastAction 内部已对 skill.limit 技能递增并设置 _lastUsedSkill
                this.broadcastAction({
                    type: 'useSkill',
                    skillId: skillId,
                    skillName: skill.name,
                    targetIds: [],
                    cardIds: [],
                    additionalData: { confirmed: true }
                });
                this.clearSkillState();
                this.updateUI();
                return;
            }

            await this.skillManager.executeLuanwu(this, player);
            this.clearSkillState();
            this.updateUI();
        } else {
            // 取消发动：清理技能流程状态，避免取消按钮与操作提示常驻
            this.clearSkillState();
            this.updateUI();
        }
    }
    
    async activateMieji(player, skill) {
        if (skill.used >= (skill.limit || Infinity)) {
            this.showTip('本回合已发动过【灭计】！');
            return;
        }

        const result = this.skillManager.handleMieji({ player, game: this });

        if (!result || !result.canTrigger) {
            this.showTip('无法发动【灭计】');
            return;
        }

        this.activeSkill = { skill, player, type: 'mieji' };

        // 选择黑色锦囊牌
        const blackTrickCards = result.blackTrickCards;

        const cardResult = await this.askForHandSelect({
            title: '灭计',
            minCount: 1,
            maxCount: 1,
            cardFilter: (c) => blackTrickCards.includes(c)
        });

        if (!cardResult.confirmed || !cardResult.card) {
            return;
        }

        // 选择目标
        const validTargets = result.validTargets;
        const target = await this.askForTargetSelect(validTargets, '请选择一名有牌的其他角色');

        if (!target) {
            return;
        }

        this.log(`${player.name} 发动【灭计】`, 'skill');
        // 技能动画先行：横幅入场后再结算弃牌（联机由服务端 skill_activated 播放）
        if (!this.isOnlineMode) {
            await this.showSkillEffect(player, '灭计', { targets: [target], entranceOnly: true });
        }

        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            // P38 修复：移除 skill.used 递增，broadcastAction 内部已对 skill.limit 技能递增并设置 _lastUsedSkill
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [target.id],
                cardIds: [cardResult.card.id],
                additionalData: { confirmed: true }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

        skill.used = (skill.used || 0) + 1;
        await this.skillManager.executeMieji(this, player, target, cardResult.card);
        this.clearSkillState();
        this.updateUI();
    }
    
    async activateFencheng(player, skill) {
        if (skill.used >= (skill.limit || Infinity)) {
            this.showTip('本回合已发动过【焚城】！');
            return;
        }

        const result = this.skillManager.handleFencheng({ player, game: this });

        if (!result || !result.canTrigger) {
            this.showTip('无法发动【焚城】');
            return;
        }

        this.activeSkill = { skill, player, type: 'fencheng' };

        const confirm = await this.askForYesNo('焚城', `是否发动【焚城】？这将令所有其他角色依次选择弃置至少X张牌或受到2点火焰伤害（X为其上家弃置的牌数+1）。`);

        if (confirm) {
            this.log(`${player.name} 发动【焚城】`, 'skill');
            // 联机由服务端 skill_activated 播放，避免客户端重复播放
            if (!this.isOnlineMode) {
                await this.showSkillEffect(player, '焚城', { entranceOnly: true });
            }

            if (this.isOnlineMode) {
                const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
                // P38 修复：移除 skill.used 递增，broadcastAction 内部已对 skill.limit 技能递增并设置 _lastUsedSkill
                this.broadcastAction({
                    type: 'useSkill',
                    skillId: skillId,
                    skillName: skill.name,
                    targetIds: [],
                    cardIds: [],
                    additionalData: { confirmed: true }
                });
                this.clearSkillState();
                this.updateUI();
                return;
            }

            skill.used = (skill.used || 0) + 1;
            await this.skillManager.executeFencheng(this, player);
            this.clearSkillState();
            this.updateUI();
        }
    }
    
    async selectLuanwuTarget(player, targets) {
        this.activeSkill = { player, type: 'luanwu', targets };
        
        const target = await this.askForTargetSelect(
            targets,
            '【乱武】请选择距离最近的一名角色'
        );
        
        return target;
    }

    async executeShaEffect(source, target, card) {
        const response = await this.askForResponse(target, 'shan', '杀', source, card);
        
        if (response.confirmed && response.card) {
            const hasLongdan = target.skills.some(s => s.name === '龙胆');
            const usedLongdan = hasLongdan && isShaCard(response.card);
            
            if (usedLongdan) {
                this.log(`${target.name} 发动【龙胆】，将${response.card.getFullName ? response.card.getFullName() : `【${response.card.name}】`}当【闪】打出`, 'skill');
                this.showSkillEffect(target, '龙胆');
            } else {
                this.log(`${target.name} 打出【闪】抵挡了【杀】`, 'card');
            }
            await this.animateResponseCard(response.card, target);
            await target.useCard(response.card, source, 'play');
            
            if (this.skillManager.getPlayerSkill(source, 'mengjin')) {
                const mengjinResult = await this.skillManager.handleMengjin({ player: source, target, game: this });
                if (mengjinResult && mengjinResult.canTrigger) {
                    if (!source.isAI) {
                        const useMengjin = await this.askForYesNo('猛进', `${target.name}使用【闪】抵消了你的【杀】，是否发动【猛进】弃置其一张牌？`);
                        if (useMengjin) {
                            await this.skillManager.executeMengjin(this, source, target);
                        }
                    } else {
                        await this.skillManager.executeMengjin(this, source, target);
                    }
                }
            }
            return { success: true, dodged: true };
        } else {
            await target.takeDamage(1, source, card);
            return { success: true, dodged: false };
        }
    }

    async executePindian(initiator, target, options = {}) {
        const {
            skillName = '拼点',
            initiatorPrompt = '请选择一张手牌进行拼点',
            targetPrompt = '请选择一张手牌进行拼点',
            showAnimation = true,
            animationDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000
        } = options;

        const initiatorCard = await this.selectPindianCard(initiator, skillName, initiatorPrompt);
        if (!initiatorCard) {
            this.log(`${initiator.name} 取消了${skillName}`, 'system');
            return { winner: null, initiatorCard: null, targetCard: null, isCancelled: true };
        }

        let targetCard = await this.selectPindianCard(target, skillName, targetPrompt);
        if (!targetCard) {
            targetCard = target.hand[Utils.randomInt(0, target.hand.length - 1)];
        }

        let animationResult = null;
        if (showAnimation) {
            animationResult = await this.playPindianAnimation(initiator, target, initiatorCard, targetCard, skillName);
        }

        const initiatorRank = this.getRankNumber(initiatorCard.rank);
        const targetRank = this.getRankNumber(targetCard.rank);
        const isTie = initiatorRank === targetRank;

        let winner = null;
        if (initiatorRank > targetRank) {
            winner = initiator;
        } else if (targetRank > initiatorRank) {
            winner = target;
        }

        if (showAnimation && animationResult) {
            await this.showPindianResult(winner, isTie, initiator, target);
        }

        this.log(`${initiator.name} 拼点牌：${initiatorCard.getFullName()}（点数${initiatorRank}）`, 'battle');
        this.log(`${target.name} 拼点牌：${targetCard.getFullName()}（点数${targetRank}）`, 'battle');

        if (isTie) {
            this.log(`${skillName}：双方点数相同，平局！`, 'system');
        } else if (winner === initiator) {
            this.log(`${initiator.name} ${skillName}胜利！`, 'skill');
        } else {
            this.log(`${target.name} ${skillName}胜利！`, 'skill');
        }

        await initiator.discardCard(initiatorCard, this, { reason: 'pindian' });
        await target.discardCard(targetCard, this, { reason: 'pindian' });

        return {
            winner,
            initiatorCard,
            targetCard,
            isTie,
            initiatorRank,
            targetRank,
            isCancelled: false
        };
    }

    async selectPindianCard(player, skillName, prompt) {
        if (!player.isAI) {
            const result = await this.askForHandSelect({
                title: skillName,
                minCount: 1,
                maxCount: 1
            });
            if (result.confirmed && result.card) {
                return result.card;
            }
            return null;
        } else {
            let bestCard = player.hand[0];
            let bestRank = this.getRankNumber(bestCard.rank);
            for (const card of player.hand) {
                const rank = this.getRankNumber(card.rank);
                if (rank > bestRank) {
                    bestRank = rank;
                    bestCard = card;
                }
            }
            return bestCard;
        }
    }

    async playPindianAnimation(initiator, target, initiatorCard, targetCard, skillName) {
        return this.skillAnimationManager.playPindianAnimation(initiator, target, initiatorCard, targetCard, skillName);
    }

    async showPindianResult(winner, isTie, initiator, target) {
        return this.skillAnimationManager.showPindianResult(winner, isTie, initiator, target);
    }
    
    async handleBeige(beigePlayer, injuredPlayer) {
        let useBeige = false;
        let discardCard = null;
        let isEquipCard = false;

        const handCards = [...beigePlayer.hand];
        const equipCards = Object.values(beigePlayer.equips).filter(e => e !== null);
        const allCards = [...handCards, ...equipCards];

        if (!beigePlayer.isAI) {
            if (allCards.length === 0) return;

            const result = await this.askForYesNo(
                '悲歌',
                `是否发动【悲歌】，弃置一张牌令 ${injuredPlayer.name} 判定？`
            );

            if (result) {
                const cardResult = await this.askForHandSelect({
                    title: '悲歌',
                    includeEquips: true
                });
                if (cardResult.confirmed && cardResult.card) {
                    useBeige = true;
                    discardCard = cardResult.card;
                    isEquipCard = cardResult.item && cardResult.item.zone === 'equip';
                }
            }
        } else {
            const isAlly = beigePlayer.advancedAI && beigePlayer.advancedAI.isAlly 
                ? beigePlayer.advancedAI.isAlly(injuredPlayer) 
                : false;
            
            const damageSource = injuredPlayer.lastDamageSource;
            const sourceIsEnemy = damageSource && beigePlayer.advancedAI && beigePlayer.advancedAI.isAlly
                ? !beigePlayer.advancedAI.isAlly(damageSource)
                : false;
            
            if (isAlly) {
                useBeige = true;
            } else if (sourceIsEnemy && damageSource && damageSource.hand.length >= 2) {
                useBeige = Math.random() > 0.3;
            } else {
                useBeige = Math.random() > 0.7;
            }
            
            if (useBeige && allCards.length > 0) {
                discardCard = allCards[Utils.randomInt(0, allCards.length - 1)];
                isEquipCard = equipCards.includes(discardCard);
            }
        }

        if (useBeige && discardCard) {
            const beigeHandBefore = beigePlayer.hand.length;

            // 技能动画先行：确认发动后先播动画，再结算弃牌/判定
            this.showSkillEffect(beigePlayer, '悲歌');

            await beigePlayer.discardCard(discardCard, this, { reason: 'beige' });

            this.log(`${beigePlayer.name} 发动【悲歌】，弃置【${discardCard.getFullName()}】${Utils.formatStateChange(beigePlayer, { handBefore: beigeHandBefore })}`, 'skill');

            const judgeResult = await this.judge(injuredPlayer, null, null, '悲歌');

            if (judgeResult.suit === SUITS.SPADE) {
                this.log(`判定结果为黑桃！伤害来源被翻面！`, 'skill');
                const sourcePlayer = injuredPlayer.lastDamageSource;
                if (sourcePlayer && !sourcePlayer.isDead) {
                    sourcePlayer.flip();
                }
            } else if (judgeResult.suit === SUITS.HEART) {
                this.log(`判定结果为红桃！${injuredPlayer.name} 回复1点体力！`, 'skill');
                await injuredPlayer.heal(1, beigePlayer);
                this.showHeal(injuredPlayer, 1);
            } else if (judgeResult.suit === SUITS.DIAMOND) {
                const injuredHandBefore = injuredPlayer.hand.length;
                injuredPlayer.draw(this.deck, 2, this);
                this.log(`判定结果为方块！${injuredPlayer.name} 摸两张牌！${Utils.formatStateChange(injuredPlayer, { handBefore: injuredHandBefore })}`, 'skill');
            } else if (judgeResult.suit === SUITS.CLUB) {
                this.log(`判定结果为梅花！伤害来源弃置两张牌！`, 'skill');
                const source = injuredPlayer.lastDamageSource;
                if (source && !source.isDead) {
                    const getSourceCards = () => {
                        const handCards = source.hand.slice();
                        const equipCards = Object.values(source.equips).filter(e => e !== null);
                        return [...handCards, ...equipCards];
                    };
                    const allSourceCards = getSourceCards();
                    const maxDiscard = Math.min(2, allSourceCards.length);
                    if (maxDiscard > 0) {
                        let discardedCount = 0;
                        if (source.isAI) {
                            for (let i = 0; i < maxDiscard; i++) {
                                const cards = getSourceCards();
                                if (cards.length === 0) break;
                                await source.discardCard(cards[0], this, { reason: 'beige' });
                                discardedCount++;
                            }
                        } else {
                            const cardResult = await this.askForHandSelect({
                                title: '悲歌-弃牌',
                                minCount: maxDiscard,
                                maxCount: maxDiscard,
                                includeEquips: true,
                                cardFilter: c => c.suit?.name === '♣' || c.suit === 'club',
                                equipFilter: (eq) => eq.suit?.name === '♣' || eq.suit === 'club'
                            });
                            if (cardResult.confirmed && cardResult.items) {
                                for (const item of cardResult.items) {
                                    await source.discardCard(item.card, this, { reason: 'beige' });
                                    discardedCount++;
                                }
                            }
                        }
                        this.log(`${source.name} 弃置了${discardedCount}张牌`, 'skill');
                    }
                }
            }

            this.updateUI();
        }
    }
    
    async selectFangzhuTarget(player, validTargets) {
        return new Promise((resolve) => {
            this.showTip('请选择要放逐的目标（点击玩家头像选择）');
            
            let resolved = false;
            
            this.showSkillTargets(validTargets, (target) => {
                if (resolved) return;
                resolved = true;
                this.clearTargetSelection();
                this.clearTip();
                resolve(target);
            });
            
            this.skillCancelCallback = () => {
                if (resolved) return;
                resolved = true;
                this.clearTargetSelection();
                this.clearTip();
                resolve(null);
            };
        });
    }
    
    async executeTuxi(player) {
        const validTargets = this.players.filter(p => p !== player && !p.isDead && p.hand.length > 0);
        const maxTargets = Math.min(2, validTargets.length);
        
        if (maxTargets === 0) {
            this.log('没有可突袭的目标！', 'system');
            return;
        }
        
        const selectedTargets = [];
        
        // 选择第一个目标
        const target1 = await this.selectTuxiTarget(player, validTargets, '请选择突袭目标');
        if (target1) {
            selectedTargets.push(target1);
            
            this.log(`${player.name} 发动【突袭】`, 'skill');
            this.showSkillEffect(player, '突袭', { targets: selectedTargets });
            
            // 随机获得目标一张手牌
            const card1 = target1.hand[Utils.randomInt(0, target1.hand.length - 1)];
            const playerHandBefore1 = player.hand.length;
            const target1HandBefore = target1.hand.length;
            target1.loseHand(card1);
            await this.animateCardTransfer(card1, target1, player);
            player.gainCards(card1);
            this.log(`${player.name} 获得 ${target1.name} 的【${card1.getFullName()}】${Utils.formatStateChange(player, { handBefore: playerHandBefore1 })}${Utils.formatStateChange(target1, { handBefore: target1HandBefore })}`, 'system');
            this.updateUI();
            
            // 如果还可以选择第二个目标
            if (maxTargets > 1) {
                const remainingTargets = validTargets.filter(t => t !== target1);
                if (remainingTargets.length > 0) {
                    const target2 = await this.selectTuxiTarget(player, remainingTargets, '请选择第二个突袭目标，或点击"取消"结束');
                    if (target2) {
                        selectedTargets.push(target2);
                        
                        // 随机获得第二张手牌
                        const card2 = target2.hand[Utils.randomInt(0, target2.hand.length - 1)];
                        const playerHandBefore2 = player.hand.length;
                        const target2HandBefore = target2.hand.length;
                        target2.loseHand(card2);
                        await this.animateCardTransfer(card2, target2, player);
                        player.gainCards(card2);
                        this.log(`${player.name} 获得 ${target2.name} 的【${card2.getFullName()}】${Utils.formatStateChange(player, { handBefore: playerHandBefore2 })}${Utils.formatStateChange(target2, { handBefore: target2HandBefore })}`, 'system');
                        this.updateUI();
                    }
                }
            }
        }
    }
    
    async selectTuxiTarget(player, validTargets, tipMessage) {
        return new Promise((resolve) => {
            this.showTip(tipMessage);
            
            let resolved = false;
            
            // 显示可选择的目标
            this.showSkillTargets(validTargets, (target) => {
                if (resolved) return;
                resolved = true;
                this.clearTargetSelection();
                resolve(target);
            });
            
            // 显示取消按钮，让玩家可以选择结束
            this.showCancelButton(() => {
                if (resolved) return;
                resolved = true;
                this.clearTargetSelection();
                resolve(null);
            });
        });
    }
    
    showCancelButton(onCancel) {
        return this.ui.showCancelButton(onCancel);
    }
    
    async askForContinueSha(player, target) {
        return await this.askForYesNo(
            '青龙偃月刀',
            `【杀】被【闪】抵消，是否继续使用【杀】攻击 ${target.name}？`,
            '继续出杀',
            '不继续'
        );
    }
    
    async askForMultiCardSelect(title, message, cards, requiredCount = null) {
        return new Promise((resolve) => {
            this.openMultiCardSelectDialog(title, message, cards, requiredCount, (result) => resolve(result));
        });
    }
    
    openMultiCardSelectDialog(title, message, cards, requiredCount = null, callback) {
        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('card-select-dialog');
        const titleEl = document.getElementById('card-select-title');
        const messageEl = document.getElementById('card-select-message');
        const cardsContainer = document.getElementById('card-select-cards');
        const confirmBtn = document.getElementById('card-select-confirm');
        const cancelBtn = document.getElementById('card-select-cancel');

        // Defensive: if static dialog was removed from DOM, recreate it
        if (!dialog || !titleEl || !messageEl || !cardsContainer || !confirmBtn || !cancelBtn) {
            console.warn('[Game] card-select-dialog elements missing from DOM, recreating...');
            this._ensureCardSelectDialogExists();
            // Re-query after recreation
            return this.openMultiCardSelectDialog(title, message, cards, requiredCount, callback);
        }

        titleEl.textContent = title;
        if (requiredCount) {
            messageEl.textContent = message + `（需要选择 ${requiredCount} 张，点击确定完成）`;
        } else {
            messageEl.textContent = message + '（可多选，点击确定完成）';
        }
        
        this.multiCardSelectSelectedCards = [];
        this.multiCardSelectCallback = callback;
        this.multiCardSelectRequiredCount = requiredCount;
        
        cardsContainer.innerHTML = '';
        
        confirmBtn.onclick = () => {
            const cb = this.multiCardSelectCallback;
            const selectedCards = this.multiCardSelectSelectedCards || [];
            
            if (this.multiCardSelectRequiredCount && selectedCards.length !== this.multiCardSelectRequiredCount) {
                this.showTip(`需要选择 ${this.multiCardSelectRequiredCount} 张牌！`);
                return;
            }
            
            this.closeCardSelectDialog();
            if (cb) {
                cb({ confirmed: true, cards: selectedCards });
            }
        };
        
        cancelBtn.onclick = () => {
            const cb = this.multiCardSelectCallback;
            this.closeCardSelectDialog();
            if (cb) {
                cb({ confirmed: false, cards: [] });
            }
        };
        
        cards.forEach((card, index) => {
            const cardEl = document.createElement('div');
            
            let typeClass = '';
            // 不根据卡牌类型添加类名，保持所有卡牌外观一致
            cardEl.className = `response-card-option`;
            cardEl.dataset.index = index;
            
            cardEl.innerHTML = this.renderCardFront(card);
            
            cardEl.onclick = () => {
                const idx = this.multiCardSelectSelectedCards.indexOf(card);
                if (idx > -1) {
                    this.multiCardSelectSelectedCards.splice(idx, 1);
                    cardEl.classList.remove('selected');
                } else {
                    this.multiCardSelectSelectedCards.push(card);
                    cardEl.classList.add('selected');
                }
            };
            
            cardsContainer.appendChild(cardEl);
        });
        
        overlay.classList.remove('hidden');
        overlay.style.display = '';
        dialog.classList.remove('hidden');
        dialog.style.display = '';
    }
    
    confirmCardSelect() {
        console.log(`[confirmCardSelect] cardSelectCallback exists: ${!!this.cardSelectCallback}, selectedCard: ${this.cardSelectSelectedCard ? this.cardSelectSelectedCard.name : 'null'}`);
        
        if (this.suitSelectCallback) {
            const callback = this.suitSelectCallback;
            const suit = this.selectedSuit;
            this.closeCardSelectDialog();
            if (callback) callback(suit);
            return;
        }
        
        if (this.multiCardSelectCallback) {
            const callback = this.multiCardSelectCallback;
            const cards = this.multiCardSelectSelectedCards || [];
            
            if (this.multiCardSelectRequiredCount && cards.length !== this.multiCardSelectRequiredCount) {
                this.showTip(`需要选择 ${this.multiCardSelectRequiredCount} 张牌！`);
                return;
            }
            
            this.closeCardSelectDialog();
            if (callback) callback({ confirmed: true, cards });
            return;
        }
        
        if (!this.cardSelectSelectedCard) {
            this.showTip('请先选择一张卡牌！');
            return;
        }
        
        const callback = this.cardSelectCallback;
        const selectedCard = this.cardSelectSelectedCard;
        
        this.closeCardSelectDialog();
        
        if (callback) {
            callback({ confirmed: true, card: selectedCard });
        }
    }
    
    cancelCardSelect() {
        if (this.suitSelectCallback) {
            const callback = this.suitSelectCallback;
            this.closeCardSelectDialog();
            if (callback) callback(null);
            return;
        }
        
        if (this.multiCardSelectCallback) {
            const callback = this.multiCardSelectCallback;
            this.closeCardSelectDialog();
            if (callback) callback({ confirmed: false, cards: [] });
            return;
        }
        
        const callback = this.cardSelectCallback;
        this.closeCardSelectDialog();
        
        if (callback) {
            callback({ confirmed: false, card: null });
        }
    }
    
    closeCardSelectDialog() {
        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('card-select-dialog');

        if (overlay) {
            overlay.classList.add('hidden');
            overlay.style.display = 'none';
        }
        if (dialog) {
            dialog.classList.add('hidden');
            dialog.style.display = 'none';
        }

        // 重置 confirm/cancel 按钮显隐状态（清理脏状态）
        // showCardSelectDialog（点击即确认模式）会隐藏 confirm 按钮，
        // 关闭时若不重置，后续复用同一对话框的场景（观星/多卡选择/花色选择）将丢失"确定"按钮
        const confirmBtn = document.getElementById('card-select-confirm');
        const cancelBtn = document.getElementById('card-select-cancel');
        if (confirmBtn) confirmBtn.style.display = '';
        if (cancelBtn) cancelBtn.style.display = '';

        this.cardSelectCallback = null;
        this.cardSelectSelectedCard = null;
        this.multiCardSelectCallback = null;
        this.multiCardSelectSelectedCards = [];
        this.suitSelectCallback = null;
        this.selectedSuit = null;
    }

    /**
     * Recreate the card-select-dialog in the DOM if it was accidentally removed.
     * This is a safety net for cases where NetworkGameMixin's closeCardSelectDialog()
     * removed the static HTML dialog elements.
     */
    _ensureCardSelectDialogExists() {
        if (document.getElementById('card-select-dialog')) return;

        const dialog = document.createElement('div');
        dialog.id = 'card-select-dialog';
        dialog.className = 'response-dialog hidden';

        dialog.innerHTML = `
            <div class="response-title" id="card-select-title">选择卡牌</div>
            <div class="response-message" id="card-select-message">请选择一张卡牌</div>
            <div class="response-cards" id="card-select-cards"></div>
            <div class="response-buttons">
                <button class="response-btn confirm" id="card-select-confirm">确定</button>
                <button class="response-btn cancel" id="card-select-cancel">取消</button>
            </div>
        `;

        // Insert after modal-overlay or at end of game-container
        const overlay = document.getElementById('modal-overlay');
        if (overlay && overlay.parentNode) {
            overlay.parentNode.insertBefore(dialog, overlay.nextSibling);
        } else {
            const gameContainer = document.getElementById('game-container');
            if (gameContainer) {
                gameContainer.appendChild(dialog);
            } else {
                document.body.appendChild(dialog);
            }
        }
    }

    _ensureResponseDialogExists() {
        return this.responseDialog._ensureResponseDialogExists();
    }

    async askForSuitSelect(title, message, suits) {
        return new Promise((resolve) => {
            this.openSuitSelectDialog(title, message, suits, (result) => resolve(result));
        });
    }
    
    openSuitSelectDialog(title, message, suits, callback) {
        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('card-select-dialog');
        const titleEl = document.getElementById('card-select-title');
        const messageEl = document.getElementById('card-select-message');
        const cardsContainer = document.getElementById('card-select-cards');
        const confirmBtn = document.getElementById('card-select-confirm');
        const cancelBtn = document.getElementById('card-select-cancel');

        // Defensive: if static dialog was removed from DOM, recreate it
        if (!dialog || !titleEl || !messageEl || !cardsContainer || !confirmBtn || !cancelBtn) {
            console.warn('[Game] card-select-dialog elements missing from DOM in openSuitSelectDialog, recreating...');
            this._ensureCardSelectDialogExists();
            return this.openSuitSelectDialog(title, message, suits, callback);
        }

        titleEl.textContent = title;
        messageEl.textContent = message;
        
        this.suitSelectCallback = callback;
        this.selectedSuit = null;
        
        cardsContainer.innerHTML = '';
        
        confirmBtn.onclick = () => {
            if (!this.selectedSuit) {
                this.showTip('请先选择一种花色！');
                return;
            }
            
            const cb = this.suitSelectCallback;
            const suit = this.selectedSuit;
            this.closeCardSelectDialog();
            
            if (cb) {
                cb(suit);
            }
        };
        
        cancelBtn.onclick = () => {
            const cb = this.suitSelectCallback;
            this.closeCardSelectDialog();
            if (cb) {
                cb(null);
            }
        };
        
        const suitColors = {
            '红桃': '#e74c3c',
            '方块': '#e74c3c',
            '黑桃': '#2c3e50',
            '梅花': '#2c3e50'
        };
        
        const suitSymbols = {
            '红桃': '♥',
            '方块': '♦',
            '黑桃': '♠',
            '梅花': '♣'
        };
        
        suits.forEach(suit => {
            const suitEl = document.createElement('div');
            suitEl.className = 'response-card-option';
            suitEl.style.background = 'linear-gradient(145deg, #f5f5dc, #e8dcc0)';
            suitEl.innerHTML = `
                <div style="font-size: 48px; color: ${suitColors[suit]};">${suitSymbols[suit]}</div>
                <div style="position: absolute; bottom: 10px; font-size: 14px; font-weight: bold; color: #2c1810;">${suit}</div>
            `;
            
            suitEl.onclick = () => {
                cardsContainer.querySelectorAll('.response-card-option').forEach(el => el.classList.remove('selected'));
                suitEl.classList.add('selected');
                this.selectedSuit = suit;
            };
            
            cardsContainer.appendChild(suitEl);
        });
        
        overlay.classList.remove('hidden');
        overlay.style.display = '';
        dialog.classList.remove('hidden');
        dialog.style.display = '';
    }
    
    // 关闭选项选择对话框
    closeChoiceDialog() {
        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('choice-dialog');
        
        overlay.classList.add('hidden');
        dialog.classList.add('hidden');
        
        this.choiceCallback = null;
    }
    
    // 询问玩家选择选项
    async askForChoice(title, message, options) {
        return new Promise((resolve) => {
            this.openChoiceDialog(title, message, options, (result) => resolve(result));
        });
    }
    
    // 打开选项选择对话框
    openChoiceDialog(title, message, options, callback) {
        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('choice-dialog');
        const titleEl = document.getElementById('choice-title');
        const messageEl = document.getElementById('choice-message');
        const optionsContainer = document.getElementById('choice-options');
        
        titleEl.textContent = title;
        messageEl.textContent = message;
        
        this.choiceCallback = callback;
        
        optionsContainer.innerHTML = '';
        
        options.forEach(option => {
            const btn = document.createElement('button');
            btn.className = 'choice-option-btn';
            btn.textContent = option.label;
            btn.onclick = () => {
                const cb = this.choiceCallback;
                this.closeChoiceDialog();
                if (cb) {
                    cb(option.value);
                }
            };
            optionsContainer.appendChild(btn);
        });
        
        overlay.classList.remove('hidden');
        overlay.style.display = '';
        dialog.classList.remove('hidden');
        dialog.style.display = '';
    }
    
    drawTargetLines(sourcePlayer, targetPlayers, currentCardX, currentCardY, cachedCenters = null) {
        const linesLayer = document.getElementById('target-lines-layer');
        if (!linesLayer) return;

        let defs = linesLayer.querySelector('defs');
        if (!defs) {
            defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');

            // 蓝色渐变 - 流动效果
            const blueGradient = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient');
            blueGradient.setAttribute('id', 'gradient-blue');
            blueGradient.setAttribute('x1', '0%');
            blueGradient.setAttribute('y1', '0%');
            blueGradient.setAttribute('x2', '100%');
            blueGradient.setAttribute('y2', '0%');
            blueGradient.innerHTML = `
                <stop offset="0%" stop-color="#00d2ff" stop-opacity="0.9"/>
                <stop offset="50%" stop-color="#3a7bd5" stop-opacity="1"/>
                <stop offset="100%" stop-color="#00d2ff" stop-opacity="0.9"/>
            `;
            defs.appendChild(blueGradient);

            // 红色渐变 - 流动效果
            const redGradient = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient');
            redGradient.setAttribute('id', 'gradient-red');
            redGradient.setAttribute('x1', '0%');
            redGradient.setAttribute('y1', '0%');
            redGradient.setAttribute('x2', '100%');
            redGradient.setAttribute('y2', '0%');
            redGradient.innerHTML = `
                <stop offset="0%" stop-color="#ff416c" stop-opacity="0.9"/>
                <stop offset="50%" stop-color="#ff4b2b" stop-opacity="1"/>
                <stop offset="100%" stop-color="#ff416c" stop-opacity="0.9"/>
            `;
            defs.appendChild(redGradient);

            // 蓝色箭头
            const blueArrow = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
            blueArrow.setAttribute('id', 'arrow-blue');
            blueArrow.setAttribute('markerWidth', '14');
            blueArrow.setAttribute('markerHeight', '14');
            blueArrow.setAttribute('refX', '12');
            blueArrow.setAttribute('refY', '7');
            blueArrow.setAttribute('orient', 'auto');
            blueArrow.innerHTML = '<path d="M0,1 L10,7 L0,13 L3,7 Z" fill="url(#gradient-blue)" stroke="#00d2ff" stroke-width="0.8"/>';
            defs.appendChild(blueArrow);

            // 红色箭头
            const redArrow = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
            redArrow.setAttribute('id', 'arrow-red');
            redArrow.setAttribute('markerWidth', '16');
            redArrow.setAttribute('markerHeight', '16');
            redArrow.setAttribute('refX', '14');
            redArrow.setAttribute('refY', '8');
            redArrow.setAttribute('orient', 'auto');
            redArrow.innerHTML = '<path d="M0,1 L12,8 L0,15 L4,8 Z" fill="url(#gradient-red)" stroke="#ff416c" stroke-width="1"/>';
            defs.appendChild(redArrow);

            // 强发光滤镜
            const filter = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
            filter.setAttribute('id', 'line-glow');
            filter.setAttribute('x', '-50%');
            filter.setAttribute('y', '-50%');
            filter.setAttribute('width', '200%');
            filter.setAttribute('height', '200%');
            filter.innerHTML = `
                <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="blur"/>
                <feMerge>
                    <feMergeNode in="blur"/>
                    <feMergeNode in="SourceGraphic"/>
                </feMerge>
            `;
            defs.appendChild(filter);

            linesLayer.appendChild(defs);
        }

        let lineIdx = 0;

        if (sourcePlayer) {
            const sourceEl = this.getPlayerElement(sourcePlayer);
            if (sourceEl) {
                // 飞牌动画帧回调会高频调用本方法，优先使用调用方预计算的中心点，避免逐帧布局读取
                let sourceX, sourceY;
                if (cachedCenters && cachedCenters.source) {
                    sourceX = cachedCenters.source.x;
                    sourceY = cachedCenters.source.y;
                } else {
                    const sourceRect = sourceEl.getBoundingClientRect();
                    sourceX = sourceRect.left + sourceRect.width / 2;
                    sourceY = sourceRect.top + sourceRect.height / 2;
                }

                let sourceLine = this.targetLineElements[0];
                if (!sourceLine) {
                    sourceLine = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                    sourceLine.setAttribute('fill', 'none');
                    sourceLine.setAttribute('stroke', 'url(#gradient-blue)');
                    sourceLine.setAttribute('stroke-width', '3');
                    sourceLine.setAttribute('stroke-linecap', 'round');
                    sourceLine.setAttribute('stroke-linejoin', 'round');
                    sourceLine.setAttribute('marker-end', 'url(#arrow-blue)');
                    sourceLine.setAttribute('filter', 'url(#line-glow)');
                    sourceLine.style.transition = 'all 0.15s ease-out';
                    this.targetLineElements[0] = sourceLine;
                    linesLayer.appendChild(sourceLine);
                }

                const midX = (sourceX + currentCardX) / 2;
                const offset = 15;
                const pathD = `M${sourceX},${sourceY} Q${midX},${sourceY - offset} ${currentCardX},${currentCardY}`;
                sourceLine.setAttribute('d', pathD);

                lineIdx = 1;
            }
        }

        if (targetPlayers && targetPlayers.length > 0) {
            targetPlayers.forEach((player, idx) => {
                const playerEl = this.getPlayerElement(player);
                if (!playerEl) return;

                let targetX, targetY;
                if (cachedCenters && cachedCenters.targets && cachedCenters.targets[idx]) {
                    targetX = cachedCenters.targets[idx].x;
                    targetY = cachedCenters.targets[idx].y;
                } else {
                    const playerRect = playerEl.getBoundingClientRect();
                    targetX = playerRect.left + playerRect.width / 2;
                    targetY = playerRect.top + playerRect.height / 2;
                }

                const actualLineIdx = lineIdx + idx;
                let line = this.targetLineElements[actualLineIdx];
                if (!line) {
                    line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                    line.setAttribute('fill', 'none');
                    line.setAttribute('stroke', 'url(#gradient-red)');
                    line.setAttribute('stroke-width', '4');
                    line.setAttribute('stroke-linecap', 'round');
                    line.setAttribute('stroke-linejoin', 'round');
                    line.setAttribute('marker-end', 'url(#arrow-red)');
                    line.setAttribute('filter', 'url(#line-glow)');
                    line.style.transition = 'all 0.15s ease-out';
                    this.targetLineElements[actualLineIdx] = line;
                    linesLayer.appendChild(line);
                }

                const midX = (currentCardX + targetX) / 2;
                const offset = 20;
                const pathD = `M${currentCardX},${currentCardY} Q${midX},${targetY + offset} ${targetX},${targetY}`;
                line.setAttribute('d', pathD);
            });
        }

        const totalLines = 1 + (targetPlayers ? targetPlayers.length : 0);
        for (let i = totalLines; i < this.targetLineElements.length; i++) {
            if (this.targetLineElements[i]) {
                this.targetLineElements[i].remove();
                this.targetLineElements[i] = null;
            }
        }
    }
    
    clearTargetLines() {
        const linesLayer = document.getElementById('target-lines-layer');
        if (linesLayer) {
            linesLayer.innerHTML = '';
        }
        this.targetLineElements = [];
    }
    
    async animateCardFly(card, fromElement, toElement, stayDuration = 1000, targetPlayers = [], sourcePlayer = null) {
        return this.ui.animateCardFly(card, fromElement, toElement, stayDuration, targetPlayers, sourcePlayer);
    }
    
    async animateCardFlyFromTo(card, fromElement, toElement, duration = 1000) {
        return this.ui.animateCardFlyFromTo(card, fromElement, toElement, duration);
    }
    
    animateDiscardCard(card, playerOrElement, duration = 800) {
        return this.ui.animateDiscardCard(card, playerOrElement, duration);
    }

    animateDiscardCardFaceDown(card, playerOrElement, duration = 800) {
        // 统一入口：委托给 SkillAnimationManager.playDiscardAnimation（faceDown 模式）
        // 原裸 DOM 实现未注册 AnimationManager（动作队列不等待），且与 playDiscardAnimation 重复
        return this.ui.animateDiscardCardFaceDown(card, playerOrElement, duration);
    }

    async animateCardTransfer(card, fromPlayer, toPlayer) {
        return this.ui.animateCardTransfer(card, fromPlayer, toPlayer);
    }

    async animateCardTransferFaceDown(card, fromPlayer, toPlayer) {
        return this.ui.animateCardTransferFaceDown(card, fromPlayer, toPlayer);
    }

    async showCardUseAnimation(card, playerElement) {
        return this.ui.showCardUseAnimation(card, playerElement);
    }

    async showCardToDiscardAnimation(card, fromElement) {
        return this.ui.showCardToDiscardAnimation(card, fromElement);
    }

    async discardJudgeCard(card, player, reason = 'judge') {
        // 修复（2026-07-29，转化牌永久改变属性 bug）：
        //   官方规则：转化效果仅限一次使用，卡牌进弃牌堆后应恢复原属性。
        //   国色/奇袭等转化技把源牌当延时锦囊使用，判定后进弃牌堆前需还原为原牌属性。
        //   与服务端 Utils.restoreCardAttributes 对齐（服务端方案 A 创建新对象，客户端保持原地修改 + 弃置前还原）。
        if (card && card.isConvertedCard && card.convertedCards && card.convertedCards.length > 0) {
            const original = card.convertedCards[0];
            card.key = original.key;
            card.name = original.name;
            if (original.element !== undefined) card.element = original.element;
            if (original.color !== undefined) card.color = original.color;
            delete card.isConvertedCard;
            delete card.convertedBy;
            delete card.convertedCards;
            delete card.effectiveName;
            if (card.data && original.key) {
                card.data = { ...CARD_DATABASE[original.key] };
            }
        }
        await this.deck.discard(card, { type: 'player', player, from: 'judging' }, 'judge');
    }

    animateCardsToDiscard(cards, fromElement) {
        // Bug 修复：注册到 AnimationManager 统一管理
        //   原实现未注册，部分调用方（handleRemoteDiscard / NetworkGameMixin 弃牌流程）fire-and-forget，
        //   动作队列（_processActionQueue 的 isQueueEmpty 检查）不会等待多张弃牌飞行动画，导致时序错乱
        const p = this._animateCardsToDiscardImpl(cards, fromElement);
        return (this.animationManager && this.animationManager.track) ? this.animationManager.track(p) : p;
    }

    /**
     * 强制横屏时 fx 层（card-animation-layer）不随 body 旋转，
     * 竖版卡牌内容需补转 90° 与界面朝向一致（委托 FxLayer.orientTransform；桌面原样返回）
     */
    _orientFxTransform(base) {
        return (typeof FxLayer !== 'undefined' && FxLayer.orientTransform)
            ? FxLayer.orientTransform(base)
            : (base || '');
    }

    async _animateCardsToDiscardImpl(cards, fromElement) {
        if (!Array.isArray(cards) || cards.length === 0) return;
        
        const discardArea = document.getElementById('discard-area');
        const animationLayer = document.getElementById('card-animation-layer');
        
        if (!animationLayer || !fromElement || !discardArea) return;
        
        const fromRect = fromElement.getBoundingClientRect();
        const discardRect = discardArea.getBoundingClientRect();
        
        const startX = fromRect.left + fromRect.width / 2 - 40;
        const startY = fromRect.top + fromRect.height / 2 - 56;
        const endX = discardRect.left + discardRect.width / 2 - 40;
        const endY = discardRect.top + discardRect.height / 2 - 56;
        
        const flyingCards = [];
        const cardCount = cards.length;
        
        for (let i = 0; i < cardCount; i++) {
            const card = cards[i];
            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';
            flyingCard.innerHTML = this.renderCardFront(card);
            
            const angle = (i - (cardCount - 1) / 2) * 15;
            const rad = angle * Math.PI / 180;
            const offsetX = Math.sin(rad) * 30;
            const offsetY = Math.cos(rad) * 10;
            
            flyingCard.style.left = `${startX + offsetX}px`;
            flyingCard.style.top = `${startY + offsetY}px`;
            // 强制横屏：fx 层不随 body 旋转，卡牌需补转 90° 与界面朝向一致
            flyingCard.style.transform = this._orientFxTransform(`rotate(${angle}deg)`);
            flyingCard.style.zIndex = i;
            
            animationLayer.appendChild(flyingCard);
            flyingCards.push({ element: flyingCard, offsetX, offsetY, angle });
        }
        
        if (typeof soundManager !== 'undefined') {
            soundManager.playCardUse();
        }
        
        await new Promise(resolve => setTimeout(resolve, 50));
        
        flyingCards.forEach((item, index) => {
            const { element, offsetX, offsetY, angle } = item;
            
            const targetOffsetX = (index - (cardCount - 1) / 2) * 15;
            const targetOffsetY = Math.abs(index - (cardCount - 1) / 2) * 5;
            
            element.style.left = `${endX + targetOffsetX}px`;
            element.style.top = `${endY + targetOffsetY}px`;
            element.style.transform = this._orientFxTransform(`rotate(${angle * 0.5}deg) scale(0.6)`);
        });
        
        await new Promise(resolve => setTimeout(resolve, 600));
        
        flyingCards.forEach(item => {
            item.element.style.opacity = '0';
            item.element.style.transform += ' scale(0.3)';
        });
        
        await new Promise(resolve => setTimeout(resolve, 300));
        
        flyingCards.forEach(item => {
            item.element.remove();
        });
    }
    
    async animateResponseCard(card, sourcePlayer) {
        const playerElement = this.getPlayerElement(sourcePlayer);
        
        if (!playerElement) return;
        
        const enrichedCard = this._enrichCardForAnimation(card);
        await this.animateCardFly(enrichedCard, playerElement, null, 1000, [], sourcePlayer);
        this.clearTargetLines();
    }
    
    _enrichCardForAnimation(card) {
        if (!card) return card;
        const enriched = { ...card };
        if (enriched.type === CARD_TYPES.EQUIP) {
            if (!enriched.subtype && enriched.data?.subtype) {
                enriched.subtype = enriched.data.subtype;
            }
            if (!enriched.horseType && enriched.data?.horseType) {
                enriched.horseType = enriched.data.horseType;
            }
            if (!enriched.range && enriched.data?.range) {
                enriched.range = enriched.data.range;
            }
        }
        if (!enriched.suit && enriched.data?.suit) {
            enriched.suit = enriched.data.suit;
        }
        return enriched;
    }
    
    renderOpponentHand(player) {
        return this.ui.renderOpponentHand(player);
    }
    
    renderHandCards() {
        return this.ui.renderHandCards();
    }
    
    outputAIStrategy(player) {
        if (!player.isAI) {
            console.log('该玩家不是AI玩家');
            return;
        }
        
        console.log('\n' + '='.repeat(60));
        console.log(`【AI策略分析】${player.name} (${player.hero.name})`);
        console.log('='.repeat(60));
        
        console.log('\n【基本信息】');
        console.log(`身份: ${this.getRoleName(player.role)}`);
        console.log(`体力: ${player.hp}/${player.maxHp}`);
        console.log(`手牌数: ${player.hand.length}`);
        console.log(`装备: ${this.getEquipsDesc(player)}`);
        console.log(`技能: ${player.skills.map(s => s.name).join(', ') || '无'}`);
        
        const threshold = player.getCardValueThreshold();
        console.log(`\n【决策参数】`);
        console.log(`卡牌价值阈值: ${threshold}`);
        
        const evaluation = player.advancedAI?.evaluateSituation(this);
        if (evaluation) {
            console.log(`\n【局势评估】`);
            console.log(`游戏阶段: ${evaluation.gamePhase}`);
            console.log(`最大威胁: ${evaluation.biggestThreat?.name || '无'}`);
            console.log(`最脆弱目标: ${evaluation.weakestTarget?.name || '无'}`);
            if (evaluation.lord) {
                console.log(`主公状态: ${evaluation.lord.name} (HP: ${evaluation.lord.hp}/${evaluation.lord.maxHp})`);
            }
        }
        
        console.log(`\n【手牌价值评估】`);
        if (player.hand.length === 0) {
            console.log('无手牌');
        } else {
            const cardValues = player.hand.map(card => {
                const cardData = CARD_DATABASE[card.key];
                const baseValue = cardData?.strengthScore || 20;
                let identityMultiplier = 1.0;
                
                if (player.advancedAI && evaluation) {
                    identityMultiplier = player.advancedAI.evaluateLoyalistCardMultiplier?.(card, this, evaluation) || 1.0;
                }
                
                const finalValue = Math.floor(baseValue * identityMultiplier);
                return {
                    name: card.name,
                    type: card.type,
                    baseValue,
                    identityMultiplier: identityMultiplier.toFixed(2),
                    finalValue,
                    willUse: finalValue >= threshold
                };
            });
            
            cardValues.sort((a, b) => b.finalValue - a.finalValue);
            
            cardValues.forEach((cv, i) => {
                const status = cv.willUse ? '✓ 会使用' : '✗ 不使用';
                console.log(`${i + 1}. ${cv.name} [${cv.type}] - 基础:${cv.baseValue} × 身份系数:${cv.identityMultiplier} = ${cv.finalValue} ${status}`);
            });
        }
        
        console.log(`\n【目标选择策略】`);
        if (player.advancedAI && evaluation) {
            const alivePlayers = this.players.filter(p => !p.isDead && p !== player);
            
            const shaCard = { key: 'sha', type: 'basic' };
            const attackTarget = player.advancedAI.selectBestTarget(this, shaCard, evaluation);
            console.log(`攻击牌目标: ${attackTarget?.name || '无合适目标'}`);
            
            const guoheCard = { key: 'guohe', type: 'trick' };
            const controlTarget = player.advancedAI.selectBestTarget(this, guoheCard, evaluation);
            console.log(`控制牌目标: ${controlTarget?.name || '无合适目标'}`);
            
            const taoCard = { key: 'tao', type: 'basic' };
            const healTarget = player.advancedAI.selectBestTarget(this, taoCard, evaluation);
            console.log(`治疗牌目标: ${healTarget?.name || '无合适目标'}`);
        }
        
        console.log(`\n【技能使用策略】`);
        if (player.skills.length === 0) {
            console.log('无技能');
        } else {
            player.skills.forEach(skill => {
                const skillMeta = SKILL_DATABASE[this.getSkillId(skill.name)];
                if (skillMeta) {
                    const idMultiplier = skillMeta.identityMultipliers?.[player.role] || 1.0;
                    console.log(`- ${skill.name}: 基础价值=${skillMeta.baseValue}, 身份系数=${idMultiplier}, 触发时机=${skillMeta.trigger}`);
                } else {
                    console.log(`- ${skill.name}: 无元数据`);
                }
            });
        }
        
        console.log('\n' + '='.repeat(60) + '\n');
    }
    
    getRoleName(role) {
        const names = { lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' };
        return names[role] || role;
    }
    
    getEquipsDesc(player) {
        const equips = [];
        if (player.equips.weapon) equips.push(player.equips.weapon.name);
        if (player.equips.armor) equips.push(player.equips.armor.name);
        if (player.equips.horseMinus) equips.push(player.equips.horseMinus.name);
        if (player.equips.horsePlus) equips.push(player.equips.horsePlus.name);
        return equips.length > 0 ? equips.join(', ') : '无';
    }
    
    getSkillId(skillName) {
        // P42 改造：nameToId 改为从 SKILL_DATABASE 自动生成（保留硬编码兜底）
        // 优先从 window.SharedSkills.SKILL_DATABASE 查（数据驱动）
        if (typeof window !== 'undefined' && window.SharedSkills && window.SharedSkills.SKILL_DATABASE) {
            const db = window.SharedSkills.SKILL_DATABASE;
            // 1) 精确匹配 id
            if (db[skillName]) return skillName;
            // 2) 匹配中文名
            const found = Object.values(db).find(s => s.name === skillName);
            if (found) return found.id;
        }
        // 兜底：硬编码 nameToId（60+ 字符串，向后兼容）
        const nameToId = {
            '仁德': 'rende', '激将': 'jijiang', '武圣': 'wusheng', '咆哮': 'paoxiao',
            '龙胆': 'longdan', '奸雄': 'jianxiong', '护驾': 'hujia', '反馈': 'fankui',
            '鬼才': 'guicai', '制衡': 'zhiheng', '救援': 'jiuyuan', '英姿': 'yingzi',
            '反间': 'fanjian', '无双': 'wushuang', '离间': 'lijian', '闭月': 'biyue',
            '观星': 'guanxing', '空城': 'kongcheng', '集智': 'jizhi', '奇才': 'qicai',
            '马术': 'mashu', '铁骑': 'tieji', '裸衣': 'luoyi', '天妒': 'tiandu',
            '遗计': 'yiji', '刚烈': 'ganglie', '突袭': 'tuxi', '谦逊': 'qianxun',
            '连营': 'lianying', '奇袭': 'qixi', '苦肉': 'kurou', '国色': 'guose',
            '流离': 'liuli', '青囊': 'qingnang', '急救': 'jijiu', '雷击': 'leiji',
            '鬼道': 'guidao', '黄天': 'huangtian', '乱击': 'luanji', '悲歌': 'beige',
            '断肠': 'duanchang', '行殇': 'hangshang', '放逐': 'fangzhu', '颂威': 'songwei',
            '落英': 'luoying', '酒诗': 'jiushi', '天义': 'tianyi',
            '枭姬': 'xiaoji', '结姻': 'jieyin', '潜袭': 'qianxi',
            '精策': 'jingce', '定品': 'dingpin', '法恩': 'faen',
            '连环': 'lianhuan', '涅槃': 'niepan', '完杀': 'wansha',
            '乱武': 'luanwu', '帷幕': 'weimu',
            '猛进': 'mengjin',
            '绝策': 'juece', '灭计': 'mieji', '焚城': 'fencheng',
            '双雄': 'shuangxiong', '克己': 'keji'
        };
        return nameToId[skillName] || skillName.toLowerCase();
    }
    
    _buildHeroBackgroundHtml(player, isSelf) {
        return this.ui._buildHeroBackgroundHtml(player, isSelf);
    }
    
    renderPlayerPanel(container, player, isActive) {
        return this.ui.renderPlayerPanel(container, player, isActive);
    }
    
    /**
     * 增量更新：只修改变化的子区域，不销毁重建DOM
     */
    _updatePlayerPanelInPlace(panel, player, isActive, isSelf, container) {
        return this.ui._updatePlayerPanelInPlace(panel, player, isActive, isSelf, container);
    }
    
    /**
     * 全量构建：首次渲染，创建完整面板HTML
     */
    _buildPlayerPanelFull(container, player, isActive, isSelf) {
        return this.ui._buildPlayerPanelFull(container, player, isActive, isSelf);
    }
    
    /**
     * 验证并修复面板容器的位置类完整性
     * 防止在濒死/恢复等状态切换过程中位置类被意外移除
     */
    _verifyPositionClasses(panel, playerIndex) {
        return this.ui._verifyPositionClasses(panel, playerIndex);
    }
    
    _ensurePositionClass(panel, positionClass) {
        if (!panel.classList.contains('player-position')) {
            panel.classList.add('player-position');
        }
        if (!panel.classList.contains(positionClass)) {
            const allPositionClasses = ['bottom', 'top', 'left', 'right', 'top-left', 'top-right', 
                'top-center-left', 'top-center-right', 'bottom-left', 'bottom-right', 
                'left-top', 'left-bottom', 'right-top', 'right-bottom'];
            allPositionClasses.forEach(cls => panel.classList.remove(cls));
            panel.classList.add(positionClass);
        }
    }
    
    _ensureSlotPositionClass(panel, slotIndex, playerCount) {
        return this.ui._ensureSlotPositionClass(panel, slotIndex, playerCount);
    }
    
    _ensurePlayerPositionMap() {
        if (!this.playerPositionMap) this.playerPositionMap = {};
        
        const count = this.players.length;
        const allHaveEntry = count > 0 && this.players.every(p => p && this.playerPositionMap[p.id]);
        const entryCount = Object.keys(this.playerPositionMap).length;
        
        if (allHaveEntry && entryCount === count) {
            if (this.isOnlineMode && this.localPlayerId && this.playerPositionMap[this.localPlayerId]) {
                const localPosInfo = this.playerPositionMap[this.localPlayerId];
                if (localPosInfo.positionClass !== 'bottom') {
                    console.warn('[Game] _ensurePlayerPositionMap: local player mapped to', localPosInfo.positionClass, 'instead of bottom - rebuilding');
                } else {
                    return;
                }
            } else {
                return;
            }
        }
        
        const layout = this.playerLayouts[count];
        if (!layout) {
            console.error('[Game] _ensurePlayerPositionMap: no layout for count', count);
            return;
        }
        
        this.playerPositionMap = {};
        for (let i = 0; i < count; i++) {
            if (!this.players[i]) continue;
            const positionClass = layout[i];
            let elementId;
            switch(positionClass) {
                case 'bottom': elementId = 'player-0'; break;
                case 'right-bottom': elementId = 'player-1'; break;
                case 'right': elementId = 'player-2'; break;
                case 'right-top': elementId = 'player-3'; break;
                case 'top-center-right': elementId = 'player-4'; break;
                case 'top': elementId = 'player-5'; break;
                case 'top-center-left': elementId = 'player-6'; break;
                case 'left-top': elementId = 'player-7'; break;
                case 'left': elementId = 'player-8'; break;
                case 'left-bottom': elementId = 'player-9'; break;
                default: elementId = `player-${i}`;
            }
            this.playerPositionMap[this.players[i].id] = { elementId, positionClass };
        }
        

    }
    
    /**
     * 生成装备区的hash key用于变化检测
     */
    _getEquipsKey(player) {
        return this.ui._getEquipsKey(player);
    }
    
    /**
     * 生成判定区的hash key用于变化检测
     */
    _getJudgingKey(player) {
        return this.ui._getJudgingKey(player);
    }
    
    /**
     * 生成技能区的hash key用于变化检测
     */
    _getSkillsKey(player) {
        return this.ui._getSkillsKey(player);
    }

    /**
     * 获取用于渲染的技能列表（委托给 GameUI）
     * 修复（2026-07-28）：GameUI._buildSkillsHtml 与 _getSkillsKey 通过 g=this.game 调用本方法，
     *   但 Game 缺少对应 wrapper 导致 TypeError（架构对接遗漏，非函数本身问题）
     */
    _getDisplaySkillsForRender(player, isSelf) {
        return this.ui._getDisplaySkillsForRender(player, isSelf);
    }
    
    /**
     * 获取玩家显示名称
     */
    _getPlayerDisplayName(player, isSelf) {
        return this.ui._getPlayerDisplayName(player, isSelf);
    }

    _getPlayerLogName(player) {
        if (!player) return '???';
        if (player.isDualHeroMode && player.dualHeroSubMode === 'an') {
            return player.customName || '玩家';
        }
        return player.name;
    }
    
    /**
     * 构建装备区HTML
     */
    _buildEquipsHtml(player, isSelf) {
        return this.ui._buildEquipsHtml(player, isSelf);
    }

    _buildJudgingHtml(player) {
        return this.ui._buildJudgingHtml(player);
    }
    
    /**
     * 构建技能区HTML
     */
    _buildSkillsHtml(player, isSelf) {
        return this.ui._buildSkillsHtml(player, isSelf);
    }
    
    /**
     * 生成身份/阵营徽章的hash key用于变化检测
     */
    _getRoleKey(player, isSelf) {
        return this.ui._getRoleKey(player, isSelf);
    }
    
    /**
     * 构建身份/阵营徽章HTML
     */
    _buildRoleBadgeHtml(player, isSelf) {
        return this.ui._buildRoleBadgeHtml(player, isSelf);
    }
    
    async revealSecondaryHero(playerId, force = false) {
        if (typeof playerId === 'string' && !isNaN(Number(playerId))) {
            playerId = parseInt(playerId);
        }
        const player = this.players.find(p => p.id === playerId);
        if (!player || !player.isDualHeroMode) return false;

        if (!force) {
            const currentPlayer = this.players[this.currentPlayerIndex];
            if (currentPlayer !== player) {
                this.showTip('只能在你的回合让副将登场！');
                return false;
            }
        }

        if (this.isOnlineMode) {
            if (this.networkAdapter) {
                this.networkAdapter.sendRevealHero(HERO_SLOT.SECONDARY);
            }
            return true;
        }

        // 单机模式：统一走 revealHeroBySlot，确保亮将动画/首亮奖励/分队检查完整
        // 避免直接调用 player.revealHero 绕过统一入口导致动画缺失
        return await this.revealHeroBySlot(playerId, HERO_SLOT.SECONDARY);
    }

    async requestRevealHero(playerId, slot) {
        const player = this.players.find(p => p.id === playerId);
        if (!player || !player.isDualHeroMode) return;

        if (this.isOnlineMode) {
            if (this.networkAdapter) {
                this.networkAdapter.sendRevealHero(slot);
            }
            return;
        }

        await this.revealHeroBySlot(playerId, slot);
    }
    
    async revealHeroBySlot(playerId, slot) {
        const player = this.players.find(p => p.id === playerId);
        if (!player || !player.isDualHeroMode) return false;

        const heroInfo = player.heroes.find(h => h.slot === slot);
        if (!heroInfo || heroInfo.status !== HERO_STATUS.HIDDEN) {
            return false;
        }

        // 暗双将模式：检查首亮奖励
        if (player.dualHeroSubMode === 'an') {
            // 检查是否是全场第一个亮将
            const anyHeroRevealed = this.players.some(p =>
                p.heroes.some(h => h.status === HERO_STATUS.REVEALED)
            );

            if (!anyHeroRevealed) {
                // 首亮奖励：摸三张牌
                const handBefore = player.hand.length;
                player.draw(this.deck, 3, this);
                this.log(`${player.name} 成为第一个亮将的玩家，获得摸三张牌的奖励！${Utils.formatStateChange(player, { handBefore })}`, 'skill');
            }
        }

        if (player.revealHero(slot, this)) {
            const heroName = heroInfo.data ? heroInfo.data.name : (slot === HERO_SLOT.PRIMARY ? '主将' : '副将');
            this.log(`${player.name} 的${heroName}登场！`, 'skill');
            this.showSkillEffect(player, '登场', { heroKey: heroInfo.key });

            // 播放亮将动画（await 确保动画播放期间不进行后续动作）
            const heroType = slot === HERO_SLOT.PRIMARY ? 'primary' : 'secondary';
            if (heroInfo.data) {
                try {
                    await this.playRevealHeroAnimation(player, heroInfo.data, heroType);
                } catch (err) {
                    console.warn('[Game] 亮将动画播放失败:', err);
                }
            }

            // 2V2暗双将模式：检查是否需要动态分队
            if (this.gameMode === 'team' && player.dualHeroSubMode === 'an') {
                this.checkDynamicTeamDivision();
            }

            this.updateUI();
            return true;
        }
        return false;
    }
    
    aiShouldRevealHero(player, slot) {
        // AI逻辑：默认亮将
        return true;
    }
    
    /**
     * 显示亮将选择弹窗（当两个武将都未亮将时）
     * @param {string} playerId - 玩家ID
     */
    async showRevealHeroChoice(playerId) {
        const player = this.players.find(p => p.id === playerId);
        if (!player || !player.isDualHeroMode) return;
        
        const hiddenHeroes = player.heroes.filter(h => h.status === HERO_STATUS.HIDDEN);
        if (hiddenHeroes.length === 0) return;
        
        if (hiddenHeroes.length === 1) {
            // 只有一个未亮将，直接亮将
            await this.requestRevealHero(playerId, hiddenHeroes[0].slot);
            return;
        }

        // 两个都未亮将，弹出选择
        const primaryHero = hiddenHeroes.find(h => h.slot === HERO_SLOT.PRIMARY);
        const secondaryHero = hiddenHeroes.find(h => h.slot === HERO_SLOT.SECONDARY);

        const primaryName = primaryHero && primaryHero.data ? primaryHero.data.name : '主将';
        const secondaryName = secondaryHero && secondaryHero.data ? secondaryHero.data.name : '副将';

        const choice = await this.askForChoice(
            '选择亮将',
            '请选择要亮出的武将：',
            [
                { value: 'primary', label: `亮出主将：${primaryName}` },
                { value: 'secondary', label: `亮出副将：${secondaryName}` }
            ]
        );

        if (choice === 'primary' && primaryHero) {
            await this.requestRevealHero(playerId, HERO_SLOT.PRIMARY);
        } else if (choice === 'secondary' && secondaryHero) {
            await this.requestRevealHero(playerId, HERO_SLOT.SECONDARY);
        }
    }
    
    checkDynamicTeamDivision() {
        // 2V2暗双将模式动态分队规则
        // 1. 首先亮明属于相同势力的两位玩家为红队，另外两位玩家为蓝队
        // 2. 如果四位玩家都亮明势力且都不相同，则首先亮明势力的两位玩家为红队，后亮势力的两位玩家为蓝队
        
        if (this.teamsAssigned) return; // 分队已完成，不再改变
        
        const revealedPlayers = this.players.filter(p => 
            !p.isDead && p.heroes.some(h => h.status === HERO_STATUS.REVEALED)
        );
        
        // 检查是否至少有两位玩家亮明了势力
        if (revealedPlayers.length < 2) return;
        
        // 统计各势力的玩家
        const factionMap = {};
        const revealOrder = [];
        
        revealedPlayers.forEach(player => {
            const revealedHero = player.heroes.find(h => h.status === HERO_STATUS.REVEALED);
            if (revealedHero && revealedHero.data) {
                const faction = revealedHero.data.faction;
                if (!factionMap[faction]) {
                    factionMap[faction] = [];
                }
                factionMap[faction].push(player);
                revealOrder.push({ player, faction, heroKey: revealedHero.key });
            }
        });
        
        // 规则1：找相同势力的两位玩家
        for (const faction in factionMap) {
            if (factionMap[faction].length >= 2) {
                // 找到相同势力的两位玩家，设为红队
                const redTeam = factionMap[faction].slice(0, 2);
                const blueTeam = this.players.filter(p => !p.isDead && !redTeam.includes(p));
                
                this.assignTeams(redTeam, blueTeam);
                return;
            }
        }
        
        // 规则2：如果四位玩家都亮明势力且都不相同
        if (revealOrder.length >= 4) {
            const redTeam = revealOrder.slice(0, 2).map(item => item.player);
            const blueTeam = revealOrder.slice(2, 4).map(item => item.player);
            
            this.assignTeams(redTeam, blueTeam);
        }
    }
    
    assignTeams(redTeam, blueTeam) {
        redTeam.forEach(player => {
            player.team = 'red';
            player.role = 'rebel';
        });
        blueTeam.forEach(player => {
            player.team = 'blue';
            player.role = 'loyalist';
        });
        
        this.teamsAssigned = true;
        this.log('分队完成！红队：' + redTeam.map(p => p.name).join('、') + ' | 蓝队：' + blueTeam.map(p => p.name).join('、'), 'system');
        
        this.updateUI();

        // 动态分队完成：播放升级后的组队动画
        this.playTeamFormationAnimation(this.getTeamFormationTeams());
    }

    /**
     * 汇总当前 2V2 队伍成员 ID（供组队动画使用）
     * @returns {{blue: Array, red: Array}}
     */
    getTeamFormationTeams() {
        const teams = { blue: [], red: [] };
        this.players.forEach(p => {
            if (p && (p.team === 'blue' || p.team === 'red')) {
                teams[p.team].push(p.id);
            }
        });
        return teams;
    }
    
    getPlayerElement(player) {
        if (this.gameMode === 'identity' && this.isOnlineMode && this.playerPositionMap && this.playerPositionMap[player.id]) {
            return document.getElementById(this.playerPositionMap[player.id].elementId);
        }
        if (this.gameMode === 'identity' && this.positionMap) {
            const playerIndex = this.players.indexOf(player);
            if (this.positionMap[playerIndex]) {
                return document.getElementById(this.positionMap[playerIndex]);
            }
        }
        if (this.isOnlineMode && this.playerSlotMap && this.playerSlotMap[player.id] !== undefined) {
            const slotIndex = this.playerSlotMap[player.id];
            return document.getElementById(`player-${slotIndex}`);
        }
        const playerIndex = this.players.indexOf(player);
        return document.getElementById(`player-${playerIndex}`);
    }
    
    isTeammate(player1, player2) {
        if (!player1 || !player2) return false;
        if (player1 === player2) return true;
        
        if (this.gameMode === 'identity') {
            if ((player1.role === 'lord' || player1.role === 'loyalist') && 
                (player2.role === 'lord' || player2.role === 'loyalist')) {
                return true;
            }
            if (player1.role === 'rebel' && player2.role === 'rebel') {
                return true;
            }
            return false;
        }
        
        if (this.gameMode === '2v2') {
            return player1.team === player2.team;
        }
        
        return false;
    }
    
    updateUI() {
        if (this.gameMode === 'identity' && this.isOnlineMode && this.players.length > 0) {
            this._ensurePlayerPositionMap();
        }
        
        const centerDeck = document.getElementById('center-deck');
        if (centerDeck) {
            if (this.isOnlineMode) {
                centerDeck.textContent = this.deckCount !== undefined ? this.deckCount : '-';
            } else if (this.deck && typeof this.deck.getCount === 'function') {
                centerDeck.textContent = this.deck.getCount();
            } else if (typeof this.deckCount === 'number') {
                centerDeck.textContent = this.deckCount;
            } else {
                centerDeck.textContent = '-';
            }
        }
        
        this.updateGameInfoPanel();

        this.updateRemoteWaitingIndicator();

        this.updateDiscardDisplay();
        
        if (this.gameMode === 'identity' && this.positionMap) {
            this.players.forEach((player, index) => {
                let panel;
                let positionClass;
                if (this.isOnlineMode && this.playerPositionMap && this.playerPositionMap[player.id]) {
                    const posInfo = this.playerPositionMap[player.id];
                    panel = document.getElementById(posInfo.elementId);
                    positionClass = posInfo.positionClass;
                } else if (this.isOnlineMode && this.playerPositionMap) {
                    const elementId = this.positionMap[index];
                    panel = document.getElementById(elementId);
                } else {
                    const elementId = this.positionMap[index];
                    panel = document.getElementById(elementId);
                }
                if (panel) {
                    if (positionClass) {
                        this._ensurePositionClass(panel, positionClass);
                    } else {
                        this._verifyPositionClasses(panel, index);
                    }
                    panel.style.display = 'block';
                    this.renderPlayerPanel(panel, player, index === this.currentPlayerIndex);
                }
            });
        } else {
            const activeSlotIds = new Set();
            this.players.forEach((player, index) => {
                let panel;
                let slotIndex;
                if (this.isOnlineMode && this.playerSlotMap && this.playerSlotMap[player.id] !== undefined) {
                    slotIndex = this.playerSlotMap[player.id];
                    panel = document.getElementById(`player-${slotIndex}`);
                    activeSlotIds.add(slotIndex);
                } else {
                    slotIndex = index;
                    panel = document.getElementById(`player-${index}`);
                    activeSlotIds.add(index);
                }
                if (panel) {
                    if (this.isOnlineMode && this.playerSlotMap) {
                        this._ensureSlotPositionClass(panel, slotIndex, this.players.length);
                    }
                    panel.style.display = 'block';
                    this.renderPlayerPanel(panel, player, index === this.currentPlayerIndex);
                }
            });
            if (this.isOnlineMode && this.playerSlotMap && Object.keys(this.playerSlotMap).length > 0) {
                for (let i = 0; i <= 9; i++) {
                    if (!activeSlotIds.has(i)) {
                        const el = document.getElementById(`player-${i}`);
                        if (el) el.style.display = 'none';
                    }
                }
            }
        }
        
        if (this.humanPlayer) {
            this.renderHandCards();
        }

        // 同步操作按钮状态并更新显隐
        this._syncActionButtonFlags();
        if (this.actionButtonManager) {
            this.actionButtonManager.update();
        }
    }

    /**
     * 同步 ActionButtonManager 所需的状态标记
     * 将散落的 selectedCard/selectedTarget/zhangba/multiTargets 等状态集中同步到管理器
     */
    _syncActionButtonFlags() {
        const abm = this.actionButtonManager;
        if (!abm) return;

        // 已选手牌
        const hasSelectedCard = !!(this.selectedCard);
        // 已选目标（单目标或多目标）
        const hasSelectedTarget = !!(this.selectedTarget) ||
                                  !!(this.multiTargets && this.multiTargets.length > 0);
        // 丈八蛇矛已选满 2 张
        const hasZhangbaFull = !!(this.activeSkill && this.activeSkill.type === 'zhangba' &&
                                  this.zhangbaSelectedCards && this.zhangbaSelectedCards.length >= 2);
        // 当前选中的牌可重铸
        let hasRecastableCard = false;
        if (this.selectedCard) {
            const card = this.selectedCard;
            const multiConfig = this.getMultiTargetConfig && this.getMultiTargetConfig(this.players[this.currentPlayerIndex], card);
            if (multiConfig && multiConfig.canRecast) {
                hasRecastableCard = true;
            } else if (card.canRecast) {
                hasRecastableCard = true;
            }
        }
        // 选中的牌是否无需选择目标即可确定使用（AOE：南蛮/万箭/桃园/五谷）
        // 与 handleCardSelection 的 AOE 分支保持一致：仅在无多目标配置时成立
        // （铁索连环等多目标牌走 multiTargets 流程，其确定按钮由 hasSelectedTarget 驱动）
        let selectedCardNoTargetNeeded = false;
        if (this.selectedCard) {
            const effCard = this.selectedEffectiveCard || this.selectedCard;
            const cardData = effCard.data || (typeof CARD_DATABASE !== 'undefined' && CARD_DATABASE[effCard.key]) || {};
            if (cardData.usageType === CARD_USAGE_TYPES.AOE &&
                !(this.getMultiTargetConfig && this.getMultiTargetConfig(this.players[this.currentPlayerIndex], effCard))) {
                selectedCardNoTargetNeeded = true;
            }
        }
        // 技能选目标流程中
        const isSelectingSkillTarget = !!(this.skillTargetIds && this.skillTargetIds.length > 0 && this.skillTargetCallback);
        // 已选技能目标数（多选模式从 skillTargetSelectedIds 取，单选模式从 selectedTarget 取）
        let skillTargetCount = 0;
        let skillTargetMax = 0;
        if (isSelectingSkillTarget) {
            skillTargetMax = this.skillTargetMax || 1;
            if (skillTargetMax > 1) {
                skillTargetCount = (this.skillTargetSelectedIds && this.skillTargetSelectedIds.length) || 0;
            } else if (this.selectedTarget) {
                skillTargetCount = 1;
            }
        }

        // 手牌区选牌模式状态（DISCARD/RENDE/ZHIHENG/CUSTOM 等）
        // 同步到 flags 供 ActionButtonManager 决定确定/取消按钮可见性，避免 ActionButtonManager 直接耦合 HandAreaModeManager
        const handAreaModeManager = this.handAreaModeManager;
        const isInHandAreaMode = !!(handAreaModeManager && handAreaModeManager.isSelectMode());
        const handAreaMeetsMin = isInHandAreaMode && handAreaModeManager.meetsMinCount();
        const handAreaHasSelection = isInHandAreaMode && handAreaModeManager.getSelectedCount() > 0;

        abm.setFlags({
            hasSelectedCard,
            hasSelectedTarget,
            hasZhangbaFull,
            hasRecastableCard,
            selectedCardNoTargetNeeded,
            isConfirmingSkill: !!(this.activeSkill),
            isSelectingSkillTarget,
            skillTargetCount,
            skillTargetMax,
            // 手牌区选牌模式相关标志
            isInHandAreaMode,
            handAreaMeetsMin,
            handAreaHasSelection
        });
    }

    updateRemoteWaitingIndicator() {
        // 隐藏旧的 remote-waiting-indicator（屏幕中央等待提示框已取消）
        const indicator = document.getElementById('remote-waiting-indicator');
        if (indicator) indicator.style.display = 'none';

        // 改为通过 onlineUI 更新顶部回合指示器，统一在顶部显示当前回合状态
        if (this.isOnlineMode && this.onlineUI && this.onlineUI.updateTurnIndicator) {
            this.onlineUI.updateTurnIndicator();
        }
    }

    /**
     * 启动回合倒计时（仅负责 UI 展示；是否本地到点强制结束由 options.enforce 控制）
     * @param {number} [durationSeconds] 倒计时秒数，缺省取出牌阶段默认值
     * @param {{enforce?: boolean}} [options] enforce=false 时只展示不本地结算（联机以服务端为准）
     */
    startTurnTimer(durationSeconds, options = {}) {
        // 先清理旧定时器，避免重复调用叠加多个 interval 导致时间双倍流逝
        this.stopTurnTimer();

        const fallbackSeconds = (typeof TIMEOUT_CONFIG !== 'undefined' && TIMEOUT_CONFIG.COUNTDOWN_TIMES.PLAY_PHASE) || 60;
        this.turnTimeLeft = Math.max(0, Math.floor(durationSeconds || fallbackSeconds));
        const enforceLocally = options.enforce !== false;

        this.updateTurnTimerDisplay();

        this.turnTimer = setInterval(() => {
            this.turnTimeLeft--;
            this.updateTurnTimerDisplay();

            if (this.turnTimeLeft <= 0) {
                this.stopTurnTimer();
                if (enforceLocally && this.isOnlineMode && this.isLocalPlayerTurn()) {
                    this.showTip('时间到！自动结束回合');
                    this.endTurn(true);
                }
            }
        }, 1000);
    }

    /**
     * 出牌阶段倒计时：由服务端 response_countdown(play_phase) 驱动，仅用于 UI 展示，
     * 超时结算以服务端为准（本地不再提前 endTurn，避免与服务端双计时器竞争）。
     */
    startPlayPhaseCountdown(seconds) {
        const fallbackSeconds = (typeof TIMEOUT_CONFIG !== 'undefined' && TIMEOUT_CONFIG.COUNTDOWN_TIMES.PLAY_PHASE) || 60;
        this.startTurnTimer(seconds || fallbackSeconds, { enforce: false });
    }

    stopTurnTimer() {
        if (this.turnTimer) {
            clearInterval(this.turnTimer);
            this.turnTimer = null;
        }
    }

    updateTurnTimerDisplay() {
        // 只在本地玩家回合时更新计时器显示
        if (this.isOnlineMode && !this.isLocalPlayerTurn()) {
            return;
        }
        
        const currentPlayer = this.players[this.currentPlayerIndex];
        if (!currentPlayer) return;
        
        const timerEl = document.getElementById(`turn-timer-${currentPlayer.id}`);
        if (timerEl) {
            timerEl.textContent = this.turnTimeLeft;
            
            // 根据剩余时间改变样式类
            if (this.turnTimeLeft <= 10) {
                timerEl.className = 'turn-timer urgent';
            } else if (this.turnTimeLeft <= 20) {
                timerEl.className = 'turn-timer warning';
            } else {
                timerEl.className = 'turn-timer normal';
            }
        }
    }

    /** 重置为初始占位显示（联机模式在服务端倒计时到达前不显示旧数字） */
    resetTurnTimerDisplay() {
        const currentPlayer = this.players[this.currentPlayerIndex];
        if (!currentPlayer) return;
        const timerEl = document.getElementById(`turn-timer-${currentPlayer.id}`);
        if (timerEl) {
            timerEl.textContent = '⏱';
            timerEl.className = 'turn-timer';
        }
    }

    updateGameInfoPanel() {
        const modeEl = document.getElementById('info-game-mode');
        if (modeEl) {
            const modeNames = {
                'free': '自由',
                'identity': '身份',
                '2v2': '2v2',
                'melee': '混战'
            };
            const modeLabel = this.isOnlineMode ? '联机' : '';
            const baseMode = modeNames[this.gameMode] || this.gameMode || '自由';
            // 双将/暗将模式后缀（复用 GameUI 中已有的判定逻辑）
            const dualSuffix = this.isDualHeroMode
                ? (this.dualHeroSubMode === 'an' ? '·暗双将' : '·双武将')
                : '';
            modeEl.textContent = modeLabel + baseMode + dualSuffix;
        }

        const turnEl = document.getElementById('info-turn');
        if (turnEl) {
            turnEl.textContent = this.turnCount;
        }

        const phaseEl = document.getElementById('info-phase');
        if (phaseEl) {
            const phaseNames = {
                'play': '出牌',
                'draw': '摸牌',
                'discard': '弃牌',
                'start': '开始',
                'end': '结束',
                '': '-'
            };
            phaseEl.textContent = phaseNames[this.phase] || this.phase || '-';
        }

        const currentPlayerEl = document.getElementById('info-current-player');
        if (currentPlayerEl) {
            if (this.players && this.players.length > 0 && this.currentPlayerIndex >= 0) {
                const currentPlayer = this.players[this.currentPlayerIndex];
                currentPlayerEl.textContent = currentPlayer ? currentPlayer.name : '-';
            } else {
                currentPlayerEl.textContent = '-';
            }
        }

        const deckCountEl = document.getElementById('info-deck-count');
        if (deckCountEl) {
            if (this.isOnlineMode) {
                deckCountEl.textContent = this.deckCount || (this.deck && typeof this.deck.getCount === 'function' ? this.deck.getCount() : 0);
            } else if (this.deck && typeof this.deck.getCount === 'function') {
                deckCountEl.textContent = this.deck.getCount();
            } else if (typeof this.deckCount === 'number') {
                deckCountEl.textContent = this.deckCount;
            } else {
                deckCountEl.textContent = 0;
            }
        }

        const identityStatsEl = document.getElementById('identity-stats-toggle');
        if (identityStatsEl) {
            if (this.gameMode === 'identity' && this.players && this.players.length > 0) {
                identityStatsEl.style.display = 'block';

                let lordCount = 0;
                let loyalistCount = 0;
                let rebelCount = 0;
                let traitorCount = 0;

                this.players.forEach(player => {
                    // 修复（2026-07-24 Bug 2）：身份统计只显示存活玩家
                    if (player.isDead) return;
                    switch (player.role) {
                        case 'lord': lordCount++; break;
                        case 'loyalist': loyalistCount++; break;
                        case 'rebel': rebelCount++; break;
                        case 'traitor': traitorCount++; break;
                    }
                });

                const lordEl = document.getElementById('info-lord-count');
                const loyalistEl = document.getElementById('info-loyalist-count');
                const rebelEl = document.getElementById('info-rebel-count');
                const traitorEl = document.getElementById('info-traitor-count');

                if (lordEl) lordEl.textContent = lordCount;
                if (loyalistEl) loyalistEl.textContent = loyalistCount;
                if (rebelEl) rebelEl.textContent = rebelCount;
                if (traitorEl) traitorEl.textContent = traitorCount;
            } else {
                identityStatsEl.style.display = 'none';
            }
        }
    }

    toggleIdentityStats() {
        const countsEl = document.getElementById('identity-counts');
        const iconEl = document.getElementById('identity-toggle-icon');
        if (countsEl && iconEl) {
            if (countsEl.style.display === 'none') {
                countsEl.style.display = 'block';
                iconEl.textContent = '▲';
            } else {
                countsEl.style.display = 'none';
                iconEl.textContent = '▼';
            }
        }
    }

    updateDiscardDisplay(animate = false) {
        const discardDisplay = document.getElementById('discard-display');
        const discardCount = document.getElementById('discard-pile-count');

        if (!discardDisplay || !discardCount) return;

        if (!this.deck || !this.deck.discardPile) {
            const count = this.discardCount || 0;
            if (count === 0) {
                discardDisplay.innerHTML = '<div class="discard-placeholder">暂无弃牌</div>';
                discardCount.textContent = '共 0 张';
            } else {
                discardDisplay.innerHTML = '<div class="discard-placeholder" style="color: #aaa;">' + count + ' 张弃牌</div>';
                discardCount.textContent = '共 ' + count + ' 张';
            }
            return;
        }
        
        const pile = this.deck.discardPile;
        
        if (pile.length === 0) {
            discardDisplay.innerHTML = '<div class="discard-placeholder">暂无弃牌</div>';
            discardCount.textContent = '共 0 张';
            return;
        }
        
        discardCount.textContent = `共 ${pile.length} 张`;
        
        const lastCard = pile[pile.length - 1];
        const source = lastCard.discardSource || { type: 'unknown' };
        let sourceText = '';
        
        switch (source.type) {
            case 'deck':
                sourceText = '来自牌堆';
                break;
            case 'player':
                const playerName = source.player ? source.player.name : '某玩家';
                switch (source.from) {
                    case 'hand':
                        sourceText = `${playerName}的手牌`;
                        break;
                    case 'equip':
                        sourceText = `${playerName}的装备`;
                        break;
                    case 'judging':
                        sourceText = `${playerName}的判定区`;
                        break;
                    default:
                        sourceText = `${playerName}`;
                }
                break;
            default:
                sourceText = '未知来源';
        }
        
        const animateClass = animate ? ' animate-in' : '';
        
        const cardFrontHtml = this.renderCardFront(lastCard);
        
        discardDisplay.innerHTML = `
            <div class="discard-card${animateClass}">
                ${cardFrontHtml}
                <div class="card-source">${sourceText}</div>
            </div>
        `;
    }

    showDiscardPile() {
        const pile = this.deck.discardPile;
        if (!pile || pile.length === 0) {
            // 联机模式下可能还没有同步到弃牌堆数据，尝试从数量判断
            if (this.isOnlineMode && this.discardCount > 0) {
                this.showTip(`弃牌堆有 ${this.discardCount} 张牌（数据同步中...）`);
            } else {
                this.showTip('弃牌堆为空');
            }
            return;
        }

        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0,0,0,0.8);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 1000;
        `;

        const dialog = document.createElement('div');
        dialog.className = 'discard-pile-dialog';
        dialog.style.cssText = `
            background: linear-gradient(145deg, #2c3e50, #1a252f);
            border: 2px solid #8b4513;
            border-radius: 15px;
            padding: 20px;
            max-width: 80%;
            max-height: 80%;
            overflow-y: auto;
            position: relative;
        `;

        const title = document.createElement('div');
        title.textContent = `弃牌堆 (${pile.length} 张)`;
        title.style.cssText = `
            color: #ffd700;
            font-size: 20px;
            font-weight: bold;
            text-align: center;
            margin-bottom: 15px;
        `;
        dialog.appendChild(title);

        const closeBtn = document.createElement('button');
        closeBtn.textContent = '✕';
        closeBtn.style.cssText = `
            position: absolute;
            top: 10px;
            right: 10px;
            background: #e74c3c;
            color: white;
            border: none;
            border-radius: 50%;
            width: 30px;
            height: 30px;
            cursor: pointer;
            font-size: 16px;
        `;
        closeBtn.onclick = () => overlay.remove();
        dialog.appendChild(closeBtn);

        const cardsContainer = document.createElement('div');
        cardsContainer.style.cssText = `
            display: flex;
            flex-wrap: wrap;
            gap: 10px;
            justify-content: center;
            padding: 10px;
        `;

        [...pile].reverse().forEach((card, index) => {
            const cardEl = document.createElement('div');
            cardEl.style.cssText = `
                width: 70px;
                height: 98px;
                background: linear-gradient(145deg, #f5f5dc, #e8dcc0);
                border: 2px solid #8b4513;
                border-radius: 8px;
                cursor: default;
                transform: scale(0.9);
            `;
            cardEl.innerHTML = this.renderCardFront(card);
            
            const suitName = card.suit ? (card.suit.name || card.suit.symbol || card.suit) : '';
            const rankName = card.rank || '';
            cardEl.title = `${card.name} (${suitName}${rankName})`;
            
            cardsContainer.appendChild(cardEl);
        });

        dialog.appendChild(cardsContainer);
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);

        overlay.onclick = (e) => {
            if (e.target === overlay) {
                overlay.remove();
            }
        };
    }

    async triggerAfterJudge(player, judgeCard) {
        for (const p of this.players) {
            if (p.isDead) continue;
            await p.onAfterJudge(judgeCard, player);
        }
    }

    async triggerAfterUseShan(player, shanCard) {
        for (const p of this.players) {
            if (p.isDead) continue;
            await p.onAfterUseShan(player, shanCard);
        }
    }

    async triggerOnDeath(deadPlayer, killer) {
        for (const p of this.players) {
            if (p.isDead || p === deadPlayer) continue;

            // 行殇：支持暗将亮将询问；联机模式返回 null（由服务端驱动，客户端不重复执行）
            const xingshangSkill = await this.skillManager.getPlayerSkillWithReveal(p, 'hangshang', this);
            if (!xingshangSkill) continue;

            // 收集死者三类牌：手牌 + 装备 + 判定区（与服务端 HangshangSkill 对齐）
            const handCards = [...deadPlayer.hand];
            const equipCards = Object.values(deadPlayer.equips).filter(Boolean);
            const judgeCards = [...deadPlayer.judging];
            const allCards = [...handCards, ...equipCards, ...judgeCards];
            if (allCards.length === 0) continue;  // 无牌可拿，不弹无意义询问

            let useXingshang = false;
            if (!p.isAI) {
                useXingshang = await this.askForYesNo(
                    '行殇',
                    `是否发动【行殇】，获得 ${deadPlayer.name} 的所有牌（共 ${allCards.length} 张）？`
                );
            } else {
                // 对齐服务端 AI：获得的牌 >= 2 张才发动
                useXingshang = allCards.length >= 2;
            }

            if (useXingshang) {
                const handBefore = p.hand.length;

                // 技能动画先行：确认发动后先播动画，再结算获得牌
                this.showSkillEffect(p, '行殇');

                // 判定区牌：走 takeCardFromJudge（还原转化牌属性 + 飞牌动画 + CARD_LOST 时点）
                for (const card of judgeCards) {
                    await deadPlayer.takeCardFromJudge(card, this, p, { reason: 'hangshang' });
                }

                // 手牌 + 装备：先播放飞牌动画，再转移
                for (const card of [...handCards, ...equipCards]) {
                    if (typeof this.animateCardTransfer === 'function') {
                        await this.animateCardTransfer(card, deadPlayer, p);
                    }
                }
                deadPlayer.hand = [];
                deadPlayer.handCardCount = 0;
                deadPlayer.equips = { weapon: null, armor: null, horseMinus: null, horsePlus: null };
                if (handCards.length > 0 || equipCards.length > 0) {
                    p.gainCards([...handCards, ...equipCards]);
                }

                this.log(`${p.name} 发动【行殇】，获得了 ${deadPlayer.name} 的 ${allCards.length} 张牌${Utils.formatStateChange(p, { handBefore })}`, 'skill');
                this.updateUI();
            }
        }
        
        if (this.gameMode === 'identity' && killer && killer !== deadPlayer && !killer.isDead) {
            if (deadPlayer.role === 'rebel') {
                const handBefore = killer.hand.length;
                const cards = killer.draw(this.deck, 3, this);
                this.log(`${deadPlayer.name} 是反贼，${killer.name} 获得3张牌${Utils.formatStateChange(killer, { handBefore })}`, 'system');
                this.showSkillEffect(killer, '摸牌');
                this.updateUI();
            }
            
            if (deadPlayer.role === 'loyalist' && killer.role === 'lord') {
                const handBefore = killer.hand.length;
                if (killer.hand.length > 0) {
                    const handCards = [...killer.hand];
                    killer.hand = [];
                    killer.handCardCount = 0;
                    for (const card of handCards) {
                        await this.deck.discard(card, { type: 'player', player: killer, from: 'hand' });
                    }
                }
                const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
                for (const slot of equipSlots) {
                    if (killer.equips[slot]) {
                        const equip = await killer.loseEquip(slot, this, 'penalty');
                        if (equip) {
                            await this.deck.discard(equip, { type: 'player', player: killer, from: 'equip' });
                        }
                    }
                }
                this.log(`${killer.name} 杀死了忠臣${deadPlayer.name}，弃置所有牌！${Utils.formatStateChange(killer, { handBefore })}`, 'system');
                this.showSkillEffect(killer, '弃牌');
                this.updateUI();
            }
        }
        
        const duanchang = deadPlayer.skills.find(s => s.name === '断肠');
        if (duanchang && deadPlayer.canUseSkill(duanchang) && killer && killer !== deadPlayer && !killer.isDead) {
            this.skillManager.ensureSkillRevealed(deadPlayer, duanchang);  // 锁定技：亮将时机=触发时机
            this.log(`${deadPlayer.name} 发动【断肠】！`, 'skill');
            this.showSkillEffect(deadPlayer, '断肠');
            
            killer.skills.forEach(s => s.locked = true);
            this.log(`${killer.name} 失去所有武将技能！`, 'skill');
            
            this.updateUI();
        }
    }
    
    async nextTurn() {
        // 回合切换前清理上一回合的阶段推进定时器，防止跨回合串扰
        this._clearPhaseTimers();
        // do-while 中无法 await，改为 while 循环
        this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.players.length;
        if (this.currentPlayerIndex === this.roundStartIndex) {
            this.turnCount++;
        }
        while (this.players[this.currentPlayerIndex].isDead) {
            const ended = await this.checkGameEnd();
            if (ended) return;
            this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.players.length;
            if (this.currentPlayerIndex === this.roundStartIndex) {
                this.turnCount++;
            }
        }

        const ended = await this.checkGameEnd();
        if (!ended) {
            this.updateUI();
            if (this.isOnlineMode) {
                this.waitingForRemote = true;
                const player = this.players[this.currentPlayerIndex];
                if (player) {
                    this.log(`等待 ${this._getPlayerLogName(player)} 操作...`, 'system');
                }
            } else {
                await this.startTurn();
            }
        }
    }
    
    // 当玩家死亡时强制结束当前回合并进入下一阶段
    async endTurnAndProceed() {
        const player = this.players[this.currentPlayerIndex];
        if (!player || !player.isDead) return;
        
        this.log(`${player.name} 已阵亡，回合结束`, 'system');

        for (const p of this.players) {
            // 修复（2026-07-14）：天义状态迁移到 markers.tianyi，清理改为 delete 命名空间
            if (p.markers) delete p.markers.tianyi;
        }

        await this.triggerTiming('turnEndBefore', { player });
        await this.triggerTiming('turnEndOn', { player });
        await this.triggerTiming('turnEndAfter', { player });
        
        if (!this.isOnlineMode) {
            await this.nextTurn();
        }
    }
    
    /**
     * 游戏结束前展示所有未亮将的武将（双将模式）
     * 遍历所有玩家（含已死亡），将未亮的武将 status 设置为 REVEALED
     * 不播放亮将动画（用户要求：游戏结束时不用展示亮将动画，在结算界面显示头像即可）
     * 不调用 player.revealHero：避免触发 _handleSecondaryHeroReveal 的血量计算副作用
     *   （联机模式下其他玩家 heroes[i].data 可能为 null，血量计算会失败或产生错误结果）
     * 仅设置 status 字段，让 UI 在结算界面能读取到 status='revealed' 渲染头像
     */
    _revealAllHiddenHeroesBeforeGameOver() {
        for (const player of this.players) {
            if (!player || !player.isDualHeroMode) continue;
            const hiddenHeroes = player.heroes.filter(h => h.status === HERO_STATUS.HIDDEN);
            for (const heroInfo of hiddenHeroes) {
                heroInfo.status = HERO_STATUS.REVEALED;
                // 同步更新 heroStatuses
                const statusInfo = player.heroStatuses && player.heroStatuses.find(s => s.key === heroInfo.key);
                if (statusInfo) statusInfo.status = HERO_STATUS.REVEALED;
                // 同步更新 skills 的 hidden 标记
                if (player.skills) {
                    player.skills.forEach(s => {
                        if (s.heroKey === heroInfo.key) s.hidden = false;
                    });
                }
                const heroName = heroInfo.data ? heroInfo.data.name : (heroInfo.slot === HERO_SLOT.PRIMARY ? '主将' : '副将');
                const slotLabel = heroInfo.slot === HERO_SLOT.PRIMARY ? '主将' : '副将';
                this.log(`${player.name} 的${slotLabel}展示：${heroName}`, 'skill');
            }
        }
        this._forceRefreshAllPlayerPanels();
        this.updateUI();
    }

    async checkGameEnd() {
        // 防止游戏结束后重复触发（如死亡结算链中多次调用）
        if (this.gameState === 'ended') return true;

        const alivePlayers = this.players.filter(p => !p.isDead);
        let shouldEnd = false;
        let endHandler = null;

        if (this.gameMode === 'identity') {
            const aliveLord = alivePlayers.find(p => p.role === 'lord');
            const aliveLoyalists = alivePlayers.filter(p => p.role === 'loyalist');
            const aliveRebels = alivePlayers.filter(p => p.role === 'rebel');
            const aliveTraitors = alivePlayers.filter(p => p.role === 'traitor');

            if (!aliveLord) {
                if (aliveTraitors.length === 1 && alivePlayers.length === 1) {
                    shouldEnd = true;
                    endHandler = () => this.showGameOverIdentity('traitor', aliveTraitors[0]);
                } else {
                    shouldEnd = true;
                    endHandler = () => this.showGameOverIdentity('rebel', null);
                }
            } else if (aliveRebels.length === 0 && aliveTraitors.length === 0) {
                shouldEnd = true;
                endHandler = () => this.showGameOverIdentity('lord', null);
            } else if (alivePlayers.length === 1 && alivePlayers[0].role === 'traitor') {
                shouldEnd = true;
                endHandler = () => this.showGameOverIdentity('traitor', alivePlayers[0]);
            }
        } else if (this.gameMode === '2v2') {
            const aliveRoles = new Set(alivePlayers.map(p => p.role));

            if (aliveRoles.size === 1 && alivePlayers.length > 0) {
                const winningRole = aliveRoles.values().next().value;
                shouldEnd = true;
                endHandler = () => this.showGameOver(alivePlayers, null, winningRole);
            } else if (alivePlayers.length === 0) {
                shouldEnd = true;
                endHandler = () => this.showGameOver(null);
            }
        } else {
            if (alivePlayers.length <= 1) {
                shouldEnd = true;
                endHandler = () => this.showGameOver(alivePlayers[0] || null);
            } else {
                const factions = new Set(alivePlayers.map(p => p.faction));
                if (factions.size === 1 && alivePlayers.length > 1) {
                    shouldEnd = true;
                    endHandler = () => this.showGameOver(alivePlayers);
                }
            }
        }

        if (shouldEnd) {
            this.gameState = 'ended';
            // 游戏结束必须停止回合计时器，否则结算界面下倒计时继续，归零后会误触发 endTurn
            this.stopTurnTimer();
            // 先展示所有暗将（双将模式），让玩家看到对手身份
            // 方法已改为同步（不播放动画），无需 await
            this._revealAllHiddenHeroesBeforeGameOver();
            // 再弹出游戏结束画面
            endHandler();
            return true;
        }
        return false;
    }
    
    showGameOverIdentity(winningSide, traitorWinner = null) {
        const roleNames = {
            lord: '主公',
            loyalist: '忠臣',
            rebel: '反贼',
            traitor: '内奸'
        };
        
        let title, message, isVictory = false, winners = [];
        
        if (winningSide === 'lord') {
            title = '游戏结束';
            message = '🎉 主公和忠臣获胜！';
            winners = this.players.filter(p => p.role === 'lord' || p.role === 'loyalist');
            isVictory = !this.humanPlayer.isDead && (this.humanPlayer.role === 'lord' || this.humanPlayer.role === 'loyalist');
        } else if (winningSide === 'rebel') {
            title = '游戏结束';
            message = '🔥 反贼获胜！';
            winners = this.players.filter(p => p.role === 'rebel');
            isVictory = !this.humanPlayer.isDead && this.humanPlayer.role === 'rebel';
        } else if (winningSide === 'traitor') {
            title = '游戏结束';
            message = `👑 ${traitorWinner.name}（内奸）获胜！`;
            winners = [traitorWinner];
            isVictory = !this.humanPlayer.isDead && this.humanPlayer.role === 'traitor';
        }
        
        this.renderGameOverScreen(title, message, isVictory, winners, roleNames);
    }
    
    showGameOver(winner, teamName = null, winningRole = null) {
        let title, message, isVictory = false, winners = [];
        
        if (winningRole) {
            title = '游戏结束';
            message = `🏆 ${winningRole}获胜！`;
            winners = winner || [];
            isVictory = !this.humanPlayer.isDead && winner.some(p => p === this.humanPlayer);
        } else if (teamName) {
            title = '游戏结束';
            message = `🏆 ${teamName}获胜！`;
            winners = winner || [];
            isVictory = !this.humanPlayer.isDead && winner.some(p => p === this.humanPlayer);
        } else if (Array.isArray(winner)) {
            title = '游戏结束';
            message = `🎉 ${this.getFactionName(winner[0].faction)}阵营获胜！`;
            winners = winner;
            isVictory = !this.humanPlayer.isDead && winner.some(p => p === this.humanPlayer);
        } else if (winner) {
            title = '胜利！';
            message = `👑 ${winner.name} 获得胜利！`;
            winners = [winner];
            isVictory = winner === this.humanPlayer;
        } else {
            title = '平局';
            message = '🤝 所有玩家同归于尽！';
        }
        
        this.renderGameOverScreen(title, message, isVictory, winners);
    }
    
    renderGameOverScreen(title, message, isVictory, winners, roleNames = null) {
        return this.ui.renderGameOverScreen(title, message, isVictory, winners, roleNames);
    }
    
    calculateMVP() {
        // MVP评分规则：
        // 击杀：30分/个
        // 造成伤害：2分/点
        // 使用卡牌：3分/张
        // 摸牌数：1分/张
        // 治疗量：5分/点
        
        let maxScore = 0;
        let mvpPlayer = null;
        
        this.players.forEach(p => {
            const score = 
                p.stats.kills * 30 +
                p.stats.damageDealt * 2 +
                p.stats.cardsUsed * 3 +
                p.stats.cardsDrawn * 1 +
                p.stats.healsGiven * 5;
            
            if (score > maxScore) {
                maxScore = score;
                mvpPlayer = p;
            }
        });
        
        return { player: mvpPlayer, score: maxScore };
    }
    
    getFactionName(faction) {
        const names = { wei: '魏', shu: '蜀', wu: '吴', qun: '群' };
        return names[faction] || faction;
    }
    
    selectCard(cardElement, card) {
        if (!this.skillManager) {
            return;
        }

        // 选牌模式（弃牌/响应/仁德/制衡/丈八等）优先处理：
        //   根因修复：原实现把 _isProcessing 与联机回合检查放在最前面，
        //   弃牌阶段/回合外响应一旦 _isProcessing 为 true，点击手牌会被静默丢弃，
        //   表现为"点击手牌完全没反应，只能超时"。选牌模式是模式自身持有的交互通道，
        //   不应被通用处理锁拦截。
        if (this.handAreaModeManager && this.handAreaModeManager.isSelectMode()) {
            soundManager.playSelect();
            this.handleModeCardSelect(cardElement, card);
            return;
        }

        if (this._isProcessing) {
            return;
        }

        if (this.isOnlineMode && !this._isInHandAreaResponseFlow() && !this.canPerformAction('selectCard')) {
            this.showTip('不是你的回合，无法操作！');
            return;
        }

        soundManager.playSelect();

        if (this.phase !== 'play') {
            // 原实现静默 return，导致选牌模式失效时玩家完全得不到反馈
            this.showTip('当前阶段不能选择手牌');
            return;
        }

        // 检查游戏状态，如果在濒死状态，只有濒死的玩家可以使用手牌
        if (this.gameState === 'dying') {
            // 找到濒死的玩家
            const dyingPlayer = this.players.find(p => p.hp <= 0 && !p.isDead);
            if (!dyingPlayer) {
                this.showTip('当前没有濒死的玩家');
                return;
            }
            // 只有濒死玩家可以使用自己的手牌（桃、酒等）
            if (this.humanPlayer !== dyingPlayer) {
                this.showTip('当前处于濒死状态，只有濒死玩家可以使用手牌');
                return;
            }
        } else if (this.gameState !== 'playing') {
            // 如果游戏状态不是playing或dying，不能使用手牌
            this.showTip('当前不能使用手牌');
            return;
        }

        // 检查是否是当前回合玩家
        const currentPlayer = this.players[this.currentPlayerIndex];
        // 使用 player.id 比较而不是对象引用比较，避免双武将模式下引用不一致的问题
        if (!this.humanPlayer || !currentPlayer || this.humanPlayer.id !== currentPlayer.id) {
            this.showTip('当前不是你的回合，无法使用手牌');
            return;
        }

        // 检查当前玩家是否已死亡
        if (currentPlayer.isDead) {
            this.showTip('您已阵亡，无法使用卡牌');
            return;
        }

        // 不可用卡牌点击提示原因（复用 CardPlayabilityChecker）
        if (typeof CardPlayabilityChecker !== 'undefined') {
            const check = CardPlayabilityChecker.checkCard(card, currentPlayer, this);
            if (!check.playable) {
                this.showTip(check.reason || '该牌当前不可使用');
                return;
            }
        }

        if (this.activeSkill && this.activeSkill.type === 'zhangba') {
            this.handleZhangbaCardSelect(cardElement, card);
            return;
        }

        // 朱雀羽扇转化：装备卡，保持"点击杀时提示转火杀"的现有行为
        // （朱雀羽扇不是武将技能，不走技能按钮路径）
        // 武圣/龙胆/奇袭/连环的转化已改为"技能按钮主动发动"，不再在此处检测
        const hasZhuque = currentPlayer.equips.weapon && currentPlayer.equips.weapon.key === 'zhuque';
        if (hasZhuque && card.key === 'sha') {
            this.askForConversion(card, cardElement, 'zhuque').catch(err => console.error('[Game] askForConversion error:', err));
            return;
        }

        this.processNormalCardSelect(card, cardElement);
    }

    /**
     * 手牌框选牌模式下的卡牌点击处理
     * 由 HandAreaModeManager 驱动，统一处理 rende/zhiheng/zhangba 等模式
     */
    handleModeCardSelect(cardElement, card) {
        const modeManager = this.handAreaModeManager;
        if (!modeManager || !modeManager.isSelectMode()) return;

        // 判断点击的是装备虚拟卡还是手牌
        const isEquipCard = cardElement && cardElement.dataset && cardElement.dataset.zone === 'equip';
        const slot = isEquipCard ? cardElement.dataset.slot : null;

        let result;
        if (isEquipCard && slot) {
            result = modeManager.toggleEquip(card, slot);
        } else {
            result = modeManager.toggleCard(card);
        }

        if (result === null) {
            // 达到上限
            const params = modeManager.getParams();
            this.showTip(`最多选择 ${params.maxCount} 张牌`);
            return;
        }

        const params = modeManager.getParams();
        const count = modeManager.getSelectedCount();
        const mode = modeManager.getMode();

        // 根据模式给出提示
        let tipMessage = '';
        if (mode === HAND_AREA_MODES.ZHANGBA) {
            tipMessage = `请选择两张手牌当作杀使用（已选${count}/2）`;
        } else if (mode === HAND_AREA_MODES.RENDE) {
            const target = this.activeSkill && this.activeSkill.target ? this.activeSkill.target : null;
            const targetName = target ? target.name : '目标';
            tipMessage = `已选 ${count} 张牌交给 ${targetName}`;
        } else if (mode === HAND_AREA_MODES.ZHIHENG) {
            tipMessage = `已选 ${count} 张牌制衡`;
        } else if (mode === HAND_AREA_MODES.DISCARD) {
            tipMessage = `已选 ${count}/${params.maxCount} 张牌弃置`;
        } else {
            const label = params.title || '选牌';
            const minCount = params.minCount || 1;
            const maxCount = params.maxCount || 0;
            if (maxCount > 0) {
                tipMessage = `${label}（已选 ${count}/${maxCount}）`;
            } else {
                tipMessage = `${label}（已选 ${count}，至少 ${minCount} 张）`;
            }
        }
        this.showTip(tipMessage);

        // 触发 UI 更新（重新渲染手牌以反映选中状态 + 更新按钮）
        this.updateUI();
    }
    
    async askForConversion(card, cardElement, convertOption) {
        const currentPlayer = this.players[this.currentPlayerIndex];
        let convertTo, originalEffect;
        
        if (convertOption === 'wusheng') {
            convertTo = '杀';
            originalEffect = card.name;
        } else if (convertOption === 'longdan') {
            convertTo = '杀';
            originalEffect = card.name;
        } else if (convertOption === 'qixi') {
            convertTo = '过河拆桥';
            originalEffect = card.name;
        } else if (convertOption === 'zhuque') {
            convertTo = '火杀';
            originalEffect = card.name;
        }
        
        const result = await this.askForYesNo(
            '技能选择',
            `是否将【${originalEffect}】当作【${convertTo}】使用？\n（点击"否"则使用原本效果）`
        );
        
        if (result) {
            let effectiveCard;
            const originalCardInfo = { id: card.id, key: card.key, name: card.name, suit: card.suit, rank: card.rank };
            if (convertOption === 'wusheng') {
                effectiveCard = { ...card, key: 'sha', name: '杀', type: CARD_DATABASE['sha'].type || 'basic', data: { ...CARD_DATABASE['sha'] }, _convertedBy: 'wusheng', isConvertedCard: true, convertedBy: 'wusheng', convertedCards: [originalCardInfo] };
                this.showTip('【武圣】：将红色牌当作【杀】使用');
            } else if (convertOption === 'longdan') {
                effectiveCard = { ...card, key: 'sha', name: '杀', type: CARD_DATABASE['sha'].type || 'basic', data: { ...CARD_DATABASE['sha'] }, _convertedBy: 'longdan', isConvertedCard: true, convertedBy: 'longdan', convertedCards: [originalCardInfo] };
                this.showTip('【龙胆】：将【闪】当作【杀】使用');
            } else if (convertOption === 'qixi') {
                effectiveCard = { ...card, key: 'guohe', name: '过河拆桥', type: CARD_DATABASE['guohe'].type || 'trick', data: { ...CARD_DATABASE['guohe'] }, _convertedBy: 'qixi', isConvertedCard: true, convertedBy: 'qixi', convertedCards: [originalCardInfo] };
                this.showTip('【奇袭】：将黑色牌当作【过河拆桥】使用');
            } else if (convertOption === 'zhuque') {
                effectiveCard = { ...card, key: 'huosha', name: '火杀', type: CARD_DATABASE['huosha'].type || 'basic', data: { ...CARD_DATABASE['huosha'] }, _convertedBy: 'zhuque', isConvertedCard: true, convertedBy: 'zhuque', convertedCards: [originalCardInfo] };
                this.showTip('【朱雀羽扇】：将普通【杀】当作【火杀】使用');
            }
            this.processNormalCardSelect(card, cardElement, effectiveCard, true);
        } else {
            this.processNormalCardSelect(card, cardElement);
        }
    }
    
    // 连环技能：主动触发，提供使用/重铸/原效果三个选项
    async askForLianhuanConversion(card, cardElement) {
        const currentPlayer = this.players[this.currentPlayerIndex];
        
        const result = await this.askForLianhuanChoice(card);
        
        if (result === 'use') {
            const originalCardInfo = { id: card.id, key: card.key, name: card.name, suit: card.suit, rank: card.rank };
            const effectiveCard = { 
                ...card, 
                key: 'tiesuo', 
                name: '铁索连环', 
                type: CARD_DATABASE['tiesuo'].type || 'trick',
                data: { ...CARD_DATABASE['tiesuo'] },
                isConverted: true,
                isConvertedCard: true,
                convertedBy: 'lianhuan',
                originalCard: card,
                convertedCards: [originalCardInfo],
                _convertedBy: 'lianhuan'
            };
            this.log(`${currentPlayer.name} 发动【连环】，将${card.getFullName ? card.getFullName() : `【${card.name}】`}当作【铁索连环】使用`, 'skill');
            this.showTip('【连环】：将梅花牌当作【铁索连环】使用');
            this.processNormalCardSelect(card, cardElement, effectiveCard, true);
        } else if (result === 'recast') {
            // 重铸：弃置此牌，摸一张牌
            await this.executeLianhuanRecast(currentPlayer, card, cardElement);
        } else {
            // 使用原牌效果
            this.processNormalCardSelect(card, cardElement);
        }
    }
    
    async askForLianhuanChoice(card) {
        return new Promise((resolve) => {
            // 先关闭之前可能存在的响应框，清理状态
            this.closeResponseDialog();
            
            const overlay = document.getElementById('modal-overlay');
            const dialog = document.getElementById('response-dialog');
            const messageEl = document.getElementById('response-message');
            const cardsEl = document.getElementById('response-cards');
            const timerEl = document.getElementById('response-timer');
            
            const titleEl = dialog ? dialog.querySelector('.response-title') : null;
            if (titleEl) titleEl.textContent = '连环';
            if (messageEl) messageEl.innerHTML = this._formatResponseMessage(`是否将【${card.name}】当作【铁索连环】使用，或重铸此牌？`);
            if (cardsEl) {
                cardsEl.innerHTML = '';
                cardsEl.style.display = '';
            }
            if (timerEl) timerEl.style.display = 'none';
            
            // 使用统一的按钮样式
            const confirmBtn = document.getElementById('response-confirm');
            const cancelBtn = document.getElementById('response-cancel');
            
            // 检查并移除之前可能存在的重铸按钮
            let recastBtn = document.getElementById('lianhuan-recast-btn');
            if (recastBtn) {
                recastBtn.remove();
            }
            
            // 创建重铸按钮（放在取消按钮之前）
            recastBtn = document.createElement('button');
            recastBtn.id = 'lianhuan-recast-btn';
            recastBtn.textContent = '重铸';
            recastBtn.className = 'btn btn-secondary';
            recastBtn.style.marginRight = '10px';
            
            // 将重铸按钮插入到确认按钮和取消按钮之间
            const buttonContainer = cancelBtn ? cancelBtn.parentNode : null;
            if (buttonContainer) buttonContainer.insertBefore(recastBtn, cancelBtn);
            
            if (confirmBtn) confirmBtn.textContent = '使用';
            if (cancelBtn) cancelBtn.textContent = '取消';
            
            const originalConfirmOnclick = confirmBtn ? confirmBtn.getAttribute('onclick') : null;
            const originalCancelOnclick = cancelBtn ? cancelBtn.getAttribute('onclick') : null;

            // 还原按钮行为：必须清空 onclick 属性（property），不能只 setAttribute。
            // 原因：给 el.onclick 赋值后 property 会遮蔽 inline onclick 属性，setAttribute 不会移除 property，
            //       导致后续 askForYesNo（只改文案、依赖 inline onclick）点「是」时执行本处旧闭包，全部失效。
            const restoreButtons = () => {
                if (confirmBtn) {
                    confirmBtn.onclick = null;
                    if (originalConfirmOnclick) confirmBtn.setAttribute('onclick', originalConfirmOnclick);
                }
                if (cancelBtn) {
                    cancelBtn.onclick = null;
                    if (originalCancelOnclick) cancelBtn.setAttribute('onclick', originalCancelOnclick);
                }
            };

            // 使用按钮点击事件
            confirmBtn.onclick = () => {
                recastBtn.remove();
                restoreButtons();
                // Bug1/Bug2 修复（方案B）：先 resolve 再 close
                resolve('use');
                this.closeResponseDialog();
            };

            recastBtn.onclick = () => {
                recastBtn.remove();
                restoreButtons();
                // Bug1/Bug2 修复（方案B）：先 resolve 再 close
                resolve('recast');
                this.closeResponseDialog();
            };

            cancelBtn.onclick = () => {
                recastBtn.remove();
                restoreButtons();
                // Bug1/Bug2 修复（方案B）：先 resolve 再 close
                resolve('cancel');
                this.closeResponseDialog();
            };
            
            if (overlay) {
                overlay.classList.remove('hidden');
                overlay.style.display = '';
            }
            if (dialog) {
                dialog.classList.remove('hidden');
                dialog.style.display = '';
            }
        });
    }
    
    async executeLianhuanRecast(player, card, cardElement) {
        this.showSkillEffect(player, '连环');
        
        if (this.isOnlineMode) {
            const cardId = card.id;
            // 乐观更新：广播前保存手牌快照，服务端拒绝时由 rollbackOptimisticUpdate 恢复
            const originalHand = player.hand ? [...player.hand] : [];
            const originalHandCardCount = player.handCardCount;
            this._pendingOptimisticUpdate = {
                type: 'useSkill',
                cardId: cardId,
                playerId: player.id,
                originalHand: originalHand,
                originalHandCardCount: originalHandCardCount,
                card: card,
                targetIds: [],
                timestamp: Date.now()
            };
            this.log(`${player.name} 发动【连环】重铸`, 'skill');
            this.broadcastAction({
                type: 'useSkill',
                skillId: 'lianhuan',
                skillName: '连环',
                cardIds: [card.id],
                additionalData: {
                    actionType: 'recast',
                    cardId: card.id
                }
            });
            player.loseHand(card);
            if (cardElement) {
                cardElement.classList.remove('selected');
            }
            this.selectedCard = null;
            this.selectedCardIsConverted = false;
            this.selectedEffectiveCard = null;
            this.updateUI();
            // 服务端 3s 内未回包时清理乐观状态，避免阻断后续操作
            setTimeout(() => {
                if (this._pendingOptimisticUpdate && this._pendingOptimisticUpdate.cardId === cardId) {
                    this._pendingOptimisticUpdate = null;
                }
            }, 3000);
            return;
        }

        const handBefore = player.hand.length;
        await player.recastCard(card, this);
        this.log(`${player.name} 发动【连环】重铸${Utils.formatStateChange(player, { handBefore })}`, 'skill');
        
        if (cardElement) {
            cardElement.classList.remove('selected');
        }
        this.selectedCard = null;
        this.selectedCardIsConverted = false;
        this.selectedEffectiveCard = null;
    }
    
    async askForYesNo(title, message, yesText = '是', noText = '否', timeout = 0) {
        if (this.responseTimer) {
            clearInterval(this.responseTimer);
            this.responseTimer = null;
        }
        this.closeResponseDialog();

        if (this.animationManager) {
            await this.animationManager.waitForQueueEmpty();
        }

        return new Promise((resolve) => {
            let overlay = document.getElementById('modal-overlay');
            let dialog = document.getElementById('response-dialog');

            if (!dialog) {
                console.warn('[Game] askForYesNo: response-dialog element not found, recreating...');
                this._ensureResponseDialogExists();
                dialog = document.getElementById('response-dialog');
                overlay = document.getElementById('modal-overlay');
            }

            if (!dialog) {
                console.error('[Game] askForYesNo: failed to recreate response-dialog, auto-declining');
                resolve(false);
                return;
            }

            const messageEl = document.getElementById('response-message');
            const cardsEl = document.getElementById('response-cards');
            const timerEl = document.getElementById('response-timer');
            const titleEl = dialog.querySelector('.response-title');
            
            if (titleEl) titleEl.textContent = title;
            if (messageEl) messageEl.innerHTML = this._formatResponseMessage(message);
            if (cardsEl) cardsEl.innerHTML = '';
            
            this.responseCallback = resolve;
            this.isYesNoMode = true;
            
            if (overlay) {
                overlay.classList.remove('hidden');
                overlay.style.display = '';
            }
            if (dialog) {
                dialog.classList.remove('hidden');
                dialog.style.display = '';
            }
            
            const confirmBtn = document.getElementById('response-confirm');
            const cancelBtn = document.getElementById('response-cancel');
            if (confirmBtn) confirmBtn.textContent = yesText;
            if (cancelBtn) cancelBtn.textContent = noText;
            
            if (timeout > 0) {
                if (timerEl) timerEl.style.display = 'block';
                let timeLeft = timeout;
                if (timerEl) {
                    timerEl.textContent = `剩余时间: ${timeLeft}秒`;
                    timerEl.classList.remove('urgent');
                }

                this.responseTimer = setInterval(() => {
                    timeLeft--;
                    if (timerEl) timerEl.textContent = `剩余时间: ${timeLeft}秒`;

                    if (timeLeft <= 5 && timerEl) {
                        timerEl.classList.add('urgent');
                    }

                    if (timeLeft <= 0) {
                        // Bug1/Bug2 修复（方案B）：先 resolve 再 close，避免 closeResponseDialog 抢先用 cancelled resolve
                        resolve(false);
                        this.closeResponseDialog();
                    }
                }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000);
            } else {
                if (timerEl) timerEl.style.display = 'none';
            }
        });
    }
    
    processNormalCardSelect(card, cardElement, effectiveCard = null, isConverted = false) {
        const currentPlayer = this.players[this.currentPlayerIndex];
        
        if (!effectiveCard) {
            effectiveCard = card;
        }
        
        const cardData = effectiveCard.data || CARD_DATABASE[effectiveCard.key] || {};
        if (cardData.usageType === CARD_USAGE_TYPES.RESPONSE) {
            this.showTip(`【${effectiveCard.name || cardData.name || '未知'}】只能在响应时使用`);
            return;
        }
        
        const isShaCard = SHA_KEYS.includes(effectiveCard.key);
        if (isShaCard) {
            if (!currentPlayer.canUseSha()) {
                const reason = currentPlayer.getCannotUseShaReason();
                this.showTip(reason || '本回合已经使用过【杀】了');
                return;
            }
        }
        
        if (effectiveCard.key === 'tao') {
            if (currentPlayer.hp >= currentPlayer.maxHp) {
                this.showTip('你已满血，不能使用【桃】');
                return;
            }
        }
        
        if (this.selectedCard === card) {
            this.selectedCard = null;
            this.selectedCardIsConverted = false;
            this.clearTargetSelection();
            document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
            this.updateUI();
            return;
        }
        
        document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
        this.clearTargetSelection();
        
        this.selectedCard = card;
        this.selectedCardIsConverted = isConverted;
        this.selectedEffectiveCard = effectiveCard;
        cardElement.classList.add('selected');
        
        this.handleCardSelection(effectiveCard);
        // 统一更新按钮状态（确定/取消由 ActionButtonManager 状态驱动，不再散落 style.display 操作）
        this.updateUI();
    }
    
    handleZhangbaCardSelect(cardElement, card) {
        const player = this.activeSkill.player;
        
        // 使用card.id来查找已选择的牌
        const index = this.zhangbaSelectedCards.findIndex(c => c.id === card.id);
        if (index > -1) {
            this.zhangbaSelectedCards.splice(index, 1);
            cardElement.classList.remove('selected');
        } else {
            if (this.zhangbaSelectedCards.length < 2) {
                this.zhangbaSelectedCards.push(card);
                cardElement.classList.add('selected');
            }
        }
        
        if (this.zhangbaSelectedCards.length === 2) {
            this.showTip('已选择两张牌，请点击"确定"使用丈八蛇矛');
        } else {
            this.showTip(`请选择两张手牌当作杀使用（已选择${this.zhangbaSelectedCards.length}/2）`);
        }
        this.updateUI();
    }
    
    handleCardSelection(card) {
        if (!card || !card.data) {
            console.warn('[Game] handleCardSelection called with invalid card:', card);
            return;
        }
        const usageType = card.data.usageType;
        
        if (usageType === CARD_USAGE_TYPES.RESPONSE) {
            this.showTip(`【${card.name}】只能在被使用锦囊牌时响应使用`);
            return;
        }
        
        if (card.key === 'shandian') {
            this.selectedTarget = this.players[this.currentPlayerIndex];
            this.showTip(`点击"确定"使用【闪电】`);
            return;
        }
        
        if (card.key === 'jiedao') {
            this.showTip(`【借刀杀人】第一步：请选择装备了武器的角色`);
            this.showValidTargets(card);
            this.jiedaoStep = 1;
            this.jiedaoTargetA = null;
            this.jiedaoTargetB = null;
            return;
        }
        
        const currentPlayer = this.players[this.currentPlayerIndex];
        const multiConfig = this.getMultiTargetConfig(currentPlayer, card);
        if (multiConfig) {
            this.multiTargets = [];
            this.multiTargetConfig = multiConfig;
            this.showValidTargets(card);
            if (multiConfig.canRecast) {
                this.showTip(`请选择1-${multiConfig.maxTargets}名角色连环，或点击"重铸"摸一张牌`);
                const recastBtn = document.getElementById('btn-recast');
                if (recastBtn) recastBtn.style.display = 'inline-block';
            } else {
                this.showTip(`【${multiConfig.effectName}】请选择1-${multiConfig.maxTargets}名目标（已选0/${multiConfig.maxTargets}）`);
            }
            return;
        }

        this.multiTargetConfig = null;
        this.multiTargets = [];

        const isConvertedEquip = (card.type === 'equip' || (card.data && card.data.type === 'equip')) && !this.selectedCardIsConverted && !card._convertedBy;
        if (usageType === CARD_USAGE_TYPES.SELF || isConvertedEquip) {
            this.selectedTarget = currentPlayer;
            const label = isConvertedEquip && card.type === 'equip' ? '装备' : '使用';
            this.showTip(`点击"确定"对自己${label}【${card.name}】`);
            return;
        }
        
        switch (usageType) {
            case CARD_USAGE_TYPES.SELF:
                this.selectedTarget = currentPlayer;
                this.showTip(`点击"确定"对自己使用【${card.name}】`);
                break;
                
            case CARD_USAGE_TYPES.TARGET:
                this.showTip(`请选择【${card.name}】的目标`);
                this.showValidTargets(card);
                break;
                
            case CARD_USAGE_TYPES.AOE:
                this.showTip(`点击"确定"使用【${card.name}】（影响所有角色）`);
                break;
                
            case CARD_USAGE_TYPES.DELAY:
                this.showTip(`请选择【${card.name}】的目标`);
                this.showValidTargets(card);
                break;
                
            default:
                this.showValidTargets(card);
        }
    }
    
    showValidTargets(card) {
        this.clearTargetSelection();
        
        if (!card) {
            return;
        }
        
        const currentPlayer = this.players[this.currentPlayerIndex];
        const targetFilter = card.data ? card.data.targetFilter : null;
        const validTargetIds = [];
        
        this.players.forEach((player, index) => {
            if (player.isDead) return;
            
            const container = this.getPlayerElement(player);
            const panel = container ? container.querySelector('.player-panel') : null;
            let isValid = false;
            
            switch (targetFilter) {
                case 'enemyInRange':
                    const distCheck = Utils.calculateDistance(game, currentPlayer, player);
                    const weaponRangeCheck = currentPlayer.equips.weapon ? currentPlayer.equips.weapon.data.range : 1;
                    let inRange = Utils.isInAttackRange(game, currentPlayer, player);
                    
                    if (this.multiTargetConfig && this.multiTargetConfig.ignoreDistance) {
                        inRange = true;
                    }
                    
                    isValid = player !== currentPlayer && inRange;
                    break;
                    
                case 'injured':
                    isValid = player === currentPlayer && player.hp < player.maxHp;
                    break;
                    
                case 'enemy':
                    isValid = player !== currentPlayer;
                    break;
                    
                case 'anyPlayer':
                    isValid = !player.isDead;
                    break;
                    
                case 'enemyWithCards':
                    // 过河拆桥目标：有手牌、有装备、或有判定区延时锦囊的玩家
                    const hasHandCards = player.hand.length > 0;
                    const hasEquips = Object.values(player.equips).some(e => e);
                    const hasJudges = player.judging && player.judging.length > 0;
                    isValid = player !== currentPlayer && (hasHandCards || hasEquips || hasJudges);
                    break;

                case 'enemyWithHandCards':
                    isValid = player !== currentPlayer && player.hand.length > 0;
                    break;

                case 'anyWithHandCards':
                    // 火攻目标：任何有手牌的角色（包括自己）
                    isValid = player.hand.length > 0;
                    break;

                case 'enemyInDistance1':
                    const qicai = currentPlayer.skills.find(s => s.name === '奇才');
                    // 暗将奇才不生效：可用时自动亮将（锁定技，亮将时机=触发时机）
                    const qicaiActive = !!qicai && currentPlayer.canUseSkill(qicai);
                    if (qicaiActive && this.skillManager) this.skillManager.ensureSkillRevealed(currentPlayer, qicai);
                    const isTrickCard = card.type === CARD_TYPES.TRICK;
                    if (qicaiActive && isTrickCard) {
                        isValid = player !== currentPlayer;
                    } else {
                        isValid = player !== currentPlayer && Utils.calculateDistance(game, currentPlayer, player) === 1;
                    }
                    break;

                case 'enemyInDistance1WithCards':
                    // 顺手牵羊目标：距离为1且有牌（手牌/装备/判定区）的敌人
                    const qicai2 = currentPlayer.skills.find(s => s.name === '奇才');
                    // 暗将奇才不生效：可用时自动亮将
                    const qicai2Active = !!qicai2 && currentPlayer.canUseSkill(qicai2);
                    if (qicai2Active && this.skillManager) this.skillManager.ensureSkillRevealed(currentPlayer, qicai2);
                    const isTrickCard2 = card.type === CARD_TYPES.TRICK;
                    let distanceValid2;
                    if (qicai2Active && isTrickCard2) {
                        distanceValid2 = true;
                    } else {
                        distanceValid2 = Utils.calculateDistance(game, currentPlayer, player) === 1;
                    }
                    const hasHandCards2 = player.hand.length > 0;
                    const hasEquips2 = Object.values(player.equips).some(e => e);
                    const hasJudges2 = player.judging && player.judging.length > 0;
                    isValid = player !== currentPlayer && distanceValid2 && (hasHandCards2 || hasEquips2 || hasJudges2);
                    break;
                    
                case 'enemyWithWeapon':
                    isValid = player !== currentPlayer && player.equips.weapon;
                    break;

                case 'enemyWithoutDelay':
                    if (card.key === 'lebusishu') {
                        isValid = player !== currentPlayer && !player.judging.some(c => c.key === 'lebusishu');
                    } else if (card.key === 'bingliang') {
                        isValid = player !== currentPlayer && !player.judging.some(c => c.key === 'bingliang');
                    } else if (card.key === 'shandian') {
                        isValid = !player.judging.some(c => c.key === 'shandian');
                    } else {
                        isValid = player !== currentPlayer;
                    }
                    break;
                    
                case 'enemyInDistance1WithoutDelay':
                    const qicai3 = currentPlayer.skills.find(s => s.name === '奇才');
                    // 暗将奇才不生效：可用时自动亮将
                    const qicai3Active = !!qicai3 && currentPlayer.canUseSkill(qicai3);
                    if (qicai3Active && this.skillManager) this.skillManager.ensureSkillRevealed(currentPlayer, qicai3);
                    const isTrickCard3 = card.type === CARD_TYPES.TRICK;
                    
                    let hasDelayCheck = false;
                    if (card.key === 'bingliang') {
                        hasDelayCheck = player.judging.some(c => c.key === 'bingliang');
                    } else if (card.key === 'lebusishu') {
                        hasDelayCheck = player.judging.some(c => c.key === 'lebusishu');
                    } else if (card.key === 'shandian') {
                        hasDelayCheck = player.judging.some(c => c.key === 'shandian');
                    }
                    
                    if (qicai3Active && isTrickCard3) {
                        isValid = player !== currentPlayer && !hasDelayCheck;
                    } else {
                        isValid = player !== currentPlayer 
                            && Utils.calculateDistance(game, currentPlayer, player) === 1
                            && !hasDelayCheck;
                    }
                    break;
                    
                default:
                    isValid = player !== currentPlayer;
            }
            
            if (isValid) {
                const kongcheng = player.skills.find(s => s.name === '空城');
                const isShaOrJuedou = [...SHA_KEYS, 'juedou'].includes(card.key);

                if (kongcheng && isShaOrJuedou && player.hand.length === 0 && player.canUseSkill(kongcheng)) {
                    this.skillManager.ensureSkillRevealed(player, kongcheng);  // 锁定技：亮将时机=触发时机
                    isValid = false;
                }
            }

            if (isValid) {
                const qianxun = player.skills.find(s => s.name === '谦逊');
                const isLebusishuOrShunshou = ['lebusishu', 'shunshou'].includes(card.key);

                if (qianxun && isLebusishuOrShunshou && player.canUseSkill(qianxun)) {
                    this.skillManager.ensureSkillRevealed(player, qianxun);  // 锁定技：亮将时机=触发时机
                    isValid = false;
                }
            }

            // 帷幕：不能成为黑色锦囊的目标
            if (isValid) {
                const weimu = player.skills.find(s => s.name === '帷幕');
                const isTrickCard = card.type === CARD_TYPES.TRICK;
                const isBlackCard = card.suit === SUITS.SPADE || card.suit === SUITS.CLUB;

                if (weimu && isTrickCard && isBlackCard && player.canUseSkill(weimu)) {
                    this.skillManager.ensureSkillRevealed(player, weimu);  // 锁定技：亮将时机=触发时机
                    isValid = false;
                }
            }
            
            // 使用统一的目标过滤机制（通过SkillManager）
            // 这允许技能动态地过滤目标，支持扩展
            if (isValid && this.skillManager) {
                const filteredTargets = this.skillManager.filterTargets(
                    card, 
                    currentPlayer, 
                    [player]
                );
                isValid = filteredTargets.includes(player);
            }
            
            if (isValid) {
                if (panel) {
                    panel.classList.add('selectable');
                    panel.onclick = () => this.selectTarget(player, panel);
                }
                validTargetIds.push(player.id);
            }
        });

        this.cardTargetIds = validTargetIds.length > 0 ? validTargetIds : null;
    }
    
    selectTarget(player, panel) {
        if (this.isOnlineMode && !this.canPerformAction('selectTarget')) {
            this.showTip('不是你的回合，无法选择目标！');
            return;
        }

        const card = this.selectedCard;
        const effectiveCard = this.selectedEffectiveCard || card;
        
        if (this.multiTargetConfig) {
            this.handleMultiTargetSelect(player, panel, this.multiTargetConfig);
            return;
        }
        
        if (effectiveCard && effectiveCard.key === 'jiedao') {
            if (this.jiedaoStep === 1) {
                if (!player.equips.weapon) {
                    this.showTip('该角色没有装备武器，请选择装备了武器的角色');
                    return;
                }
                this.jiedaoTargetA = player;
                this.jiedaoStep = 2;
                document.querySelectorAll('.player-panel').forEach(el => el.classList.remove('selected-target'));
                panel.classList.add('selected-target');
                
                this.clearTargetHighlight();
                const attackRange = player.getAttackRange();
                let hasValidB = false;
                this.players.forEach(p => {
                    if (p === player || p.isDead) return;
                    const dist = Utils.calculateDistance(this, player, p);
                    if (dist <= attackRange) {
                        hasValidB = true;
                        const container = this.getPlayerElement(p);
                        const pPanel = container ? container.querySelector('.player-panel') : null;
                        if (pPanel) {
                            pPanel.classList.add('selectable');
                            pPanel.onclick = () => this.selectTarget(p, pPanel);
                        }
                    }
                });
                
                if (!hasValidB) {
                    this.showTip(`${player.name} 攻击范围内没有其他角色，无法使用【借刀杀人】`);
                    this.showValidTargets(effectiveCard);
                    this.jiedaoStep = 1;
                    this.jiedaoTargetA = null;
                    this.jiedaoTargetB = null;
                    return;
                }
                
                this.showTip(`【借刀杀人】第二步：请选择 ${player.name} 攻击范围内的目标`);
                document.getElementById('btn-confirm').style.display = 'none';
                return;
            }
            
            if (this.jiedaoStep === 2) {
                const targetA = this.jiedaoTargetA;
                const attackRange = targetA.getAttackRange();
                const dist = Utils.calculateDistance(this, targetA, player);
                if (dist > attackRange) {
                    this.showTip(`该角色不在 ${targetA.name} 的攻击范围内，请重新选择`);
                    return;
                }
                
                this.jiedaoTargetB = player;
                document.querySelectorAll('.player-panel').forEach(el => el.classList.remove('selected-target'));
                panel.classList.add('selected-target');
                this.selectedTarget = targetA;
                document.getElementById('btn-confirm').style.display = 'inline-block';
                this.showTip(`已选择：对 ${targetA.name} 使用，令其对 ${player.name} 出杀，点击"确定"`);
                return;
            }
            
            return;
        }
        
        const currentPlayer = this.players[this.currentPlayerIndex];

        if (effectiveCard && effectiveCard.data && effectiveCard.data.usageType === CARD_USAGE_TYPES.SELF) {
            if (player !== currentPlayer) {
                this.showTip(`【${effectiveCard.name || card.name}】只能对自己使用`);
                return;
            }
            document.querySelectorAll('.player-panel').forEach(el => el.classList.remove('selected-target'));
            panel.classList.add('selected-target');
            this.selectedTarget = player;
            document.getElementById('btn-confirm').style.display = 'inline-block';
            this.showTip(`点击"确定"对自己使用【${effectiveCard.name || card.name}】`);
            return;
        }

        const equipCardType = effectiveCard?.type || (effectiveCard?.data ? effectiveCard.data.type : null) || (card?.data ? card.data.type : null);
        if (equipCardType === 'equip') {
            if (player !== currentPlayer) {
                this.showTip(`【${effectiveCard?.name || card?.name || '装备'}】只能对自己使用`);
                return;
            }
            document.querySelectorAll('.player-panel').forEach(el => el.classList.remove('selected-target'));
            panel.classList.add('selected-target');
            this.selectedTarget = player;
            document.getElementById('btn-confirm').style.display = 'inline-block';
            this.showTip(`点击"确定"对自己装备【${effectiveCard?.name || card?.name || '装备'}】`);
            return;
        }
        
        document.querySelectorAll('.player-panel').forEach(el => el.classList.remove('selected-target'));
        panel.classList.add('selected-target');
        this.selectedTarget = player;
        document.getElementById('btn-confirm').style.display = 'inline-block';
        this.showTip(`已选择 ${player.name}，点击"确定"使用`);
    }
    
    clearTargetSelection() {
        document.querySelectorAll('.player-panel').forEach(el => {
            el.classList.remove('selectable', 'selected-target');
            el.removeAttribute('data-skill-target');
            el.onclick = null;
        });
        this.selectedTarget = null;
        this.skillTargetIds = null;
        this.cardTargetIds = null;
        this.skillTargetCallback = null;
        this.skillTargetMax = 0;
        this.skillTargetSelectedIds = null;
        this.skillTargetOnSelectChange = null;
        this.skillTargetOnCancel = null;
        this.jiedaoStep = 0;
        this.jiedaoTargetA = null;
        this.jiedaoTargetB = null;
        // 按钮显隐统一由 ActionButtonManager 在 updateUI 中状态驱动
        // 清理突袭技能的取消按钮
        const cancelBtn = document.getElementById('tuxi-cancel-btn');
        if (cancelBtn) {
            cancelBtn.remove();
        }
        // 清理持久操作提示（选目标流程结束时一并清空）
        // 注意：clearSkillState 也会调用本方法，因此放在这里能覆盖两种场景
        this.clearOperationTip();
    }
    
    getShaTargetModifiers(player, card) {
        if (!card || !player) return [];
        const isShaCard = SHA_KEYS.includes(card.key);
        if (!isShaCard) return [];

        const modifiers = [];

        // 修复（2026-07-14）：天义状态读取改为通过 player.isTianyiActive/isTianyiWon 方法
        //   原 player.tianyiActive && player.tianyiWon 裸字段已迁移到 markers.tianyi.won
        if (player.isTianyiActive() && player.isTianyiWon()) {
            modifiers.push({
                id: 'tianyi',
                effectName: '天义',
                extraTargets: 1,
                ignoreDistance: true,
                ignoreArmor: true
            });
        }

        if (player.equips && player.equips.weapon && player.equips.weapon.key === 'fangtian' && player.hand.length === 1) {
            modifiers.push({
                id: 'fangtian',
                effectName: '方天画戟',
                extraTargets: 2,
                ignoreDistance: false,
                ignoreArmor: false
            });
        }

        return modifiers;
    }

    getMultiTargetConfig(player, card) {
        if (!card || !player) return null;

        const shaModifiers = this.getShaTargetModifiers(player, card);
        if (shaModifiers.length > 0) {
            let maxTargets = 1;
            let ignoreDistance = false;
            let ignoreArmor = false;
            const effectNames = [];

            for (const mod of shaModifiers) {
                maxTargets += mod.extraTargets;
                if (mod.ignoreDistance) ignoreDistance = true;
                if (mod.ignoreArmor) ignoreArmor = true;
                effectNames.push(mod.effectName);
            }

            const primaryMod = shaModifiers[0];
            return {
                mode: primaryMod.id,
                minTargets: 1,
                maxTargets: maxTargets,
                effectName: effectNames.join('、'),
                cardCategory: 'sha',
                ignoreDistance: ignoreDistance,
                ignoreArmor: ignoreArmor,
                canRecast: false,
                modifiers: shaModifiers
            };
        }

        if (card.key === 'tiesuo') {
            return { mode: 'tiesuo', minTargets: 1, maxTargets: 2, effectName: '铁索连环', cardCategory: 'trick', ignoreDistance: false, ignoreArmor: false, canRecast: card.canRecast !== undefined ? card.canRecast : true, modifiers: [] };
        }

        if (card.canRecast) {
            return { mode: 'recast', minTargets: 0, maxTargets: 0, effectName: card.name, cardCategory: card.type, ignoreDistance: true, ignoreArmor: false, canRecast: true, modifiers: [] };
        }

        return null;
    }

    handleMultiTargetSelect(player, panel, config) {
        if (!this.multiTargets) this.multiTargets = [];

        const index = this.multiTargets.indexOf(player);
        if (index > -1) {
            this.multiTargets.splice(index, 1);
            panel.classList.remove('selected-target');
        } else {
            if (this.multiTargets.length < config.maxTargets) {
                this.multiTargets.push(player);
                panel.classList.add('selected-target');
            } else {
                const firstPanel = this.getPlayerElement(this.multiTargets[0])?.querySelector('.player-panel');
                if (firstPanel) firstPanel.classList.remove('selected-target');
                this.multiTargets.shift();
                this.multiTargets.push(player);
                panel.classList.add('selected-target');
            }
        }

        if (this.multiTargets.length > 0) {
            document.getElementById('btn-confirm').style.display = 'inline-block';
            const names = this.multiTargets.map(p => p.name).join('、');
            if (config.mode === 'tiesuo') {
                this.showTip(`已选择 ${names}，点击"确定"使用或继续选择`);
            } else {
                this.showTip(`【${config.effectName}】已选 ${names}（已选${this.multiTargets.length}/${config.maxTargets}）`);
            }
        } else {
            document.getElementById('btn-confirm').style.display = 'none';
            if (config.mode === 'tiesuo') {
                this.showTip(`请选择1-${config.maxTargets}名角色连环，或点击"重铸"摸一张牌`);
            } else {
                this.showTip(`【${config.effectName}】请选择1-${config.maxTargets}名目标（已选0/${config.maxTargets}）`);
            }
        }
    }

    clearTargetHighlight() {
        document.querySelectorAll('.player-panel').forEach(el => {
            el.classList.remove('selectable');
            el.onclick = null;
        });
        this.cardTargetIds = null;
    }
    
    async confirmAction() {
        if (this._isProcessing) {
            this.showTip('正在处理中，请稍候...');
            return;
        }

        // 技能选目标（多选模式）允许回合外响应，跳过回合检查
        const isSkillTargetMultiSelect = !!(this.skillTargetIds && this.skillTargetCallback && this.skillTargetMax > 1);
        if (this.isOnlineMode && !isSkillTargetMultiSelect && !this._isInHandAreaResponseFlow() && !this.canPerformAction('confirmAction')) {
            this.showTip('不是你的回合，无法确认操作！');
            return;
        }

        // 手牌框选牌模式下的确定：触发模式完成回调
        // 注意：triggerComplete 内部会自动 exitMode 并触发回调
        // 不要在调用 triggerComplete 之前手动 exitMode，否则 _onComplete 会被清空导致回调丢失
        if (this.handAreaModeManager && this.handAreaModeManager.isSelectMode()) {
            if (!this.handAreaModeManager.meetsMinCount()) {
                const params = this.handAreaModeManager.getParams();
                this.showTip(`请至少选择 ${params.minCount} 张牌`);
                return;
            }
            // triggerComplete 内部会：1) 获取已选 cards/items  2) exitMode 清空状态  3) 触发 onComplete 回调
            // onComplete 内部（如 executeLuanji/executeRende/confirmZhangba）会负责 updateUI
            this.handAreaModeManager.triggerComplete();
            return;
        }

        // 技能选目标（多选模式）下的确定：触发 callback 提交已选目标
        if (this.skillTargetIds && this.skillTargetCallback && this.skillTargetMax > 1) {
            if (!this.skillTargetSelectedIds || this.skillTargetSelectedIds.length === 0) {
                this.showTip('请至少选择 1 个目标');
                return;
            }
            const selectedPlayers = this.skillTargetSelectedIds
                .map(id => this.players.find(p => p && p.id === id))
                .filter(p => p);
            const cb = this.skillTargetCallback;
            this.clearTargetSelection();
            if (cb) cb(selectedPlayers);
            return;
        }

        if (this.activeSkill && this.activeSkill.type === 'zhangba') {
            await this.confirmZhangba();
            return;
        }
        
        if (this.activeSkill && this.activeSkill.type === 'zhangba_target') {
            await this.executeZhangbaSha();
            return;
        }
        
        if (!this.selectedCard) return;
        
        this._isProcessing = true;
        
        try {
            const currentPlayer = this.players[this.currentPlayerIndex];
            const card = this.selectedCard;
            const effectiveCard = this.selectedEffectiveCard || card;
            const isConverted = this.selectedCardIsConverted || false;
            
            if (this.isOnlineMode) {
                const currentPlayer = this.players[this.currentPlayerIndex];
                const usageType = effectiveCard.data ? effectiveCard.data.usageType : null;
                const cardType = isConverted ? (effectiveCard.data ? effectiveCard.data.type : null) : (effectiveCard.type || (effectiveCard.data ? effectiveCard.data.type : null));
                const isSelfTarget = usageType === CARD_USAGE_TYPES.SELF || (!isConverted && cardType === 'equip');
                const multiConfig = this.multiTargetConfig;
                let targetIds;

                if (multiConfig && this.multiTargets && this.multiTargets.length > 0) {
                    targetIds = this.multiTargets.map(t => t.id);
                } else if (effectiveCard.key === 'jiedao' && this.jiedaoTargetA && this.jiedaoTargetB) {
                    targetIds = [this.jiedaoTargetA.id, this.jiedaoTargetB.id];
                } else if (isSelfTarget) {
                    targetIds = [currentPlayer.id];
                } else {
                    targetIds = this.selectedTarget ? [this.selectedTarget.id] : [];
                }
                const cardId = card.id;

                if (multiConfig) {
                    if (!this.multiTargets || this.multiTargets.length === 0) {
                        if (multiConfig.canRecast) {
                            this.showTip('请选择至少1名目标或点击重铸！');
                        } else {
                            this.showTip(`请先选择${multiConfig.effectName}目标！`);
                        }
                        this._isProcessing = false;
                        return;
                    }
                } else if (effectiveCard.key === 'jiedao') {
                    if (!this.jiedaoTargetA || !this.jiedaoTargetB) {
                        this.showTip('请先选择有武器的目标和其攻击范围内的目标！');
                        this._isProcessing = false;
                        return;
                    }
                } else if (usageType === CARD_USAGE_TYPES.TARGET || usageType === CARD_USAGE_TYPES.DELAY) {
                    if (!this.selectedTarget && card.key !== 'shandian') {
                        this.showTip('请先选择目标！');
                        this._isProcessing = false;
                        return;
                    }
                }

                const cardName = effectiveCard.getFullName ? effectiveCard.getFullName() : effectiveCard.name;

                // Optimistic update: remove card from local hand immediately for better UX
                // Store original state for potential rollback
                const originalHand = currentPlayer.hand ? [...currentPlayer.hand] : [];
                const originalHandCardCount = currentPlayer.handCardCount;
                if (currentPlayer.hand && cardId) {
                    currentPlayer.hand = currentPlayer.hand.filter(c => c && c.id !== cardId);
                    if (currentPlayer.handCards) {
                        currentPlayer.handCards = currentPlayer.hand;
                    }
                    if (currentPlayer.handCardCount !== undefined) {
                        currentPlayer.handCardCount = currentPlayer.hand.length;
                    }
                }

                // Store pending optimistic update for confirmation/rollback
                this._pendingOptimisticUpdate = {
                    type: 'useCard',
                    cardId: cardId,
                    playerId: currentPlayer.id,
                    originalHand: originalHand,
                    originalHandCardCount: originalHandCardCount,
                    card: card,
                    targetIds: targetIds,
                    timestamp: Date.now()
                };

                // Build additionalData for cards that need extra info
                const additionalData = {};
                if (effectiveCard.key === 'huogong') {
                    additionalData.cardColor = this.huogongCardColor || null;
                }
                if (isShaCard(effectiveCard)) {
                    additionalData.element = effectiveCard.element || 'normal';
                    additionalData.cardColor = effectiveCard.color || null;
                }
                if (multiConfig && multiConfig.cardCategory === 'sha' && this.multiTargets && this.multiTargets.length > 0) {
                    additionalData.multiTarget = true;
                    additionalData.ignoreDistance = multiConfig.ignoreDistance;
                    additionalData.ignoreArmor = multiConfig.ignoreArmor;
                    for (const mod of multiConfig.modifiers) {
                        if (mod.id === 'tianyi') additionalData.tianyiWon = true;
                        if (mod.id === 'fangtian') additionalData.fangtianEffect = true;
                    }
                }
                if (isConverted && effectiveCard.key !== card.key) {
                    additionalData.convertedBy = effectiveCard._convertedBy || null;
                    additionalData.useAs = effectiveCard.key;
                }

                const playerEl = this.getPlayerElement(currentPlayer);
                const targetPlayers = targetIds.map(tid => this.players.find(p => p && p.id === tid)).filter(p => p);
                
                // 播放音效和语音 - 与单机模式一致
                if (typeof soundManager !== 'undefined') {
                    if (effectiveCard.key === 'sha') {
                        soundManager.playSha();
                    } else if (effectiveCard.key === 'shan') {
                        soundManager.playShan();
                    } else if (effectiveCard.key === 'tao') {
                        soundManager.playTao();
                    } else if (effectiveCard.key === 'wuxie') {
                        soundManager.playTrick();
                    } else if (effectiveCard.type === 'trick') {
                        soundManager.playTrick();
                    } else if (effectiveCard.type === 'equip') {
                        soundManager.playEquip();
                    } else {
                        soundManager.playCardUse();
                    }
                    // 播放卡牌语音
                    if (['sha', 'shan', 'juedou', 'wanjian', 'nanman', 'shunshou', 'guohe', 'wuzhong', 'taoyuan', 'wugu', 'tiesuo', 'wuxie', 'lebusishu', 'bingliang', 'huogong', 'huosha', 'leisha', 'bing_sha'].includes(effectiveCard.key)) {
                        soundManager.playCardVoice(effectiveCard.key);
                    }
                }
                
                // 装备牌不飞向中央牌堆（与单机模式一致：会被误读为弃置）
                if (playerEl && effectiveCard && effectiveCard.type !== 'equip') {
                    this.animateCardFly(effectiveCard, playerEl, null, 800, targetPlayers, currentPlayer);
                }

                this.broadcastAction({ type: 'useCard', cardId, targetIds, additionalData });

                if (isShaCard(effectiveCard)) {
                    currentPlayer.shaCount++;
                }

                this.selectedCard = null;
                this.selectedCardIsConverted = false;
                this.selectedEffectiveCard = null;
                this.multiTargets = [];
                this.multiTargetConfig = null;
                this.clearTargetSelection();
                document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
                document.getElementById('btn-recast').style.display = 'none';
                this.updateUI();
                
                // Set a timeout to auto-clear the processing flag and rollback if no response
                setTimeout(() => {
                    if (this._pendingOptimisticUpdate && this._pendingOptimisticUpdate.cardId === cardId) {
                        console.log('[Game] useCard response timeout, clearing pending state');
                        this._pendingOptimisticUpdate = null;
                    }
                    this._isProcessing = false;
                }, 5000);
                return;
            }
            const usageType = effectiveCard.data.usageType;
            
            const multiConfig = this.multiTargetConfig;
            if (multiConfig) {
                if (!this.multiTargets || this.multiTargets.length === 0) {
                    if (multiConfig.canRecast) {
                        this.showTip('请选择至少1名目标！');
                    } else {
                        this.showTip(`请先选择${multiConfig.effectName}目标！`);
                    }
                    return;
                }
                
                const targets = [...this.multiTargets];
                
                if (multiConfig.mode === 'tiesuo') {
                    await currentPlayer.useTiesuoWithTargets(this.selectedCard, targets, this);
                } else if (multiConfig.cardCategory === 'sha') {
                    const shaCard = this.selectedCard;
                    
                    if (typeof soundManager !== 'undefined') {
                        soundManager.playSha();
                        soundManager.playCardVoice(shaCard.key);
                    }
                    
                    if (targets.length > 1) {
                        for (const mod of multiConfig.modifiers) {
                            game.showSkillEffect(currentPlayer, mod.effectName, mod.id === 'fangtian' ? { equipKey: '方天画戟' } : undefined);
                        }
                        game.log(`${currentPlayer.name} 发动【${multiConfig.effectName}】，对 ${targets.map(p => p.name).join('、')} 使用【${shaCard.name}】`, 'skill');
                    } else {
                        game.log(`${currentPlayer.name} 对 ${targets[0].name} 使用【${shaCard.name}】`, 'battle');
                    }
                    
                    await currentPlayer.useCardFromHand(shaCard, game, { reason: 'use' });
                    currentPlayer.shaCount++;
                    
                    const hasJiuEffect = currentPlayer.jiuActive;
                    for (let i = 0; i < targets.length; i++) {
                        const target = targets[i];
                        if (!target.isDead) {
                            await currentPlayer.handleShaResponse(target, shaCard);
                            if (hasJiuEffect && i < targets.length - 1) {
                                currentPlayer.jiuActive = true;
                            }
                        }
                    }
                }
                
                this.selectedCard = null;
                this.selectedCardIsConverted = false;
                this.selectedEffectiveCard = null;
                this.multiTargets = [];
                this.multiTargetConfig = null;
                this.clearTargetSelection();
                document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
                const recastBtn3 = document.getElementById('btn-recast');
                if (recastBtn3) recastBtn3.style.display = 'none';
                this.updateUI();
                return;
            }
            
            if (effectiveCard.key === 'jiedao') {
                if (!this.jiedaoTargetA || !this.jiedaoTargetB) {
                    this.showTip('请先选择有武器的目标和其攻击范围内的目标！');
                    return;
                }
                
                const jiedaoCard = this.selectedCard;
                const targetA = this.jiedaoTargetA;
                const targetB = this.jiedaoTargetB;
                
                this.selectedCard = null;
                this.selectedCardIsConverted = false;
                this.selectedEffectiveCard = null;
                this.jiedaoStep = 0;
                this.jiedaoTargetA = null;
                this.jiedaoTargetB = null;
                this.clearTargetSelection();
                document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
                
                await this.cardEffectHandler.executeCard(jiedaoCard, currentPlayer, targetA, targetB);
                
                this.updateUI();
                return;
            }
            
            switch (usageType) {
                case CARD_USAGE_TYPES.TARGET:
                case CARD_USAGE_TYPES.DELAY:
                    if (!this.selectedTarget || (this.selectedTarget === currentPlayer && card.key !== 'shandian')) {
                        this.showTip('请先选择目标！');
                        return;
                    }
                    break;

                case CARD_USAGE_TYPES.SELF:
                    if (card.key === 'tao') {
                        const target = this.selectedTarget || currentPlayer;
                        if (target !== currentPlayer) {
                            this.showTip('【桃】只能在出牌阶段对自己使用！');
                            return;
                        }
                    }
                    break;
                case CARD_USAGE_TYPES.AOE:
                    break;

                default:
                    if (card.data.needTarget && !this.selectedTarget) {
                        this.showTip('请先选择目标！');
                        return;
                    }
            }
            
            if (isConverted) {
                const originalKey = card.key;
                const originalName = card.name;
                const originalData = card.data;

                const longdanSkill = this.skillManager.getPlayerSkill(currentPlayer, 'longdan');
                const qixiSkill = this.skillManager.getPlayerSkill(currentPlayer, 'qixi');
                const convertedByZhuque = effectiveCard._convertedBy === 'zhuque' || effectiveCard.convertedBy === 'zhuque';

                if (qixiSkill && effectiveCard.key === 'guohe') {
                    card.key = 'guohe';
                    card.name = '过河拆桥';
                    card.data = { ...CARD_DATABASE['guohe'] };
                    this.log(`${currentPlayer.name} 发动【奇袭】`, 'skill');
                    this.showSkillEffect(currentPlayer, '奇袭');

                    const jizhiSkill = this.skillManager.getPlayerSkill(currentPlayer, 'jizhi');
                    if (jizhiSkill) {
                        this.log(`${currentPlayer.name} 发动【集智】，摸一张牌`, 'skill');
                        this.showSkillEffect(currentPlayer, '集智');
                        const handBefore = currentPlayer.hand.length;
                        currentPlayer.draw(this.deck, 1, this);
                        this.log(`${currentPlayer.name} 摸了一张牌${Utils.formatStateChange(currentPlayer, { handBefore })}`, 'system');
                        this.updateUI();
                    }
                } else if (convertedByZhuque && effectiveCard.key === 'huosha') {
                    card.key = 'huosha';
                    card.name = '火杀';
                    card.data = { ...CARD_DATABASE['huosha'] };
                    this.log(`${currentPlayer.name} 发动【朱雀羽扇】，将普通【杀】当作【火杀】使用`, 'skill');
                    this.showSkillEffect(currentPlayer, '朱雀羽扇', { equipKey: '朱雀羽扇' });
                } else {
                    card.key = 'sha';
                    card.name = '杀';
                    card.data = { ...CARD_DATABASE['sha'] };
                    
                    if (longdanSkill && originalKey === 'shan') {
                        this.log(`${currentPlayer.name} 发动【龙胆】`, 'skill');
                        this.showSkillEffect(currentPlayer, '龙胆');
                    } else {
                        this.log(`${currentPlayer.name} 发动【武圣】`, 'skill');
                        this.showSkillEffect(currentPlayer, '武圣');
                    }
                }
                
                await currentPlayer.useCard(card, this.selectedTarget);
                
                card.key = originalKey;
                card.name = originalName;
                card.data = originalData;
            } else {
                await currentPlayer.useCard(card, this.selectedTarget);
            }
            
            this.selectedCard = null;
            this.selectedCardIsConverted = false;
            this.selectedEffectiveCard = null;
            this.multiTargets = [];
            this.multiTargetConfig = null;
            this.clearTargetSelection();
            document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
            const recastBtn = document.getElementById('btn-recast');
            if (recastBtn) recastBtn.style.display = 'none';
            this.updateUI();
        } finally {
            this._isProcessing = false;
        }
    }

    async handleTiesuoWithAnimation(player, targets) {
        for (const target of targets) {
            if (target.chained) {
                await this.playChainUnbindAnimation(target);
                target.chained = false;
                this.log(`${target.name} 解除连环状态`, 'system');
            } else {
                target.chained = true;
                this.log(`${target.name} 进入连环状态`, 'system');
                this.updateUI();
                await this.playChainBindAnimation(target);
                
                // 法恩只在横置时触发，重置时不触发
                if (this.skillManager) {
                    for (const p of this.players) {
                        if (!p.isDead && this.skillManager.getPlayerSkill(p, 'faen')) {
                            await this.skillManager.executeFaen(this, p, target);
                        }
                    }
                }
            }
        }
        this.updateUI();
    }

    async playChainBindAnimation(player) {
        return this.skillAnimationManager.playChainBindAnimation(player);
    }

    async playChainUnbindAnimation(player) {
        return this.skillAnimationManager.playChainUnbindAnimation(player);
    }

    async confirmZhangba() {
        // 防止重复点击
        if (this._isProcessing) {
            this.showTip('正在处理中，请稍候...');
            return;
        }
        
        const player = this.activeSkill.player;
        
        if (this.zhangbaSelectedCards.length !== 2) {
            this.showTip('请选择两张手牌！');
            return;
        }
        
        this._isProcessing = true;
        
        try {
            const suits = [SUITS.SPADE, SUITS.HEART, SUITS.CLUB, SUITS.DIAMOND];
            const dummyCard = new Card('sha', suits[0], 'A');
            dummyCard.owner = player;
            dummyCard.data = { ...CARD_DATABASE['sha'] };
            
            this.selectedCard = dummyCard;
            this.selectedEffectiveCard = dummyCard;
            
            this.activeSkill = { 
                skill: this.activeSkill.skill, 
                player: player, 
                type: 'zhangba_target',
                selectedCards: [...this.zhangbaSelectedCards]
            };
            
            this.showTip('请选择【杀】的目标');
            this.showValidTargets(dummyCard);
        } finally {
            this._isProcessing = false;
        }
    }
    
    async executeZhangbaSha() {
        if (this._isProcessing) {
            this.showTip('正在处理中，请稍候...');
            return;
        }

        const player = this.activeSkill.player;

        const currentPlayer = this.players[this.currentPlayerIndex];
        if (player !== currentPlayer) {
            this.showTip('只能在自己的回合使用丈八蛇矛！');
            this.activeSkill = null;
            this.zhangbaSelectedCards = [];
            document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
            this.updateUI();
            return;
        }

        const selectedCards = this.activeSkill.selectedCards;
        const target = this.selectedTarget;
        const dummyCard = this.selectedCard;

        if (!target) {
            this.showTip('请选择目标！');
            return;
        }

        this._isProcessing = true;

        try {
            this.log(`${player.name} 发动【丈八蛇矛】`, 'skill');
            this.showSkillEffect(player, '丈八蛇矛', { equipKey: '丈八蛇矛' });

            if (this.isOnlineMode) {
                const cardIds = selectedCards.map(c => c.id);
                const targetIds = [target.id];

                const originalHand = currentPlayer.hand ? [...currentPlayer.hand] : [];
                const originalHandCardCount = currentPlayer.handCardCount;
                for (const card of selectedCards) {
                    currentPlayer.hand = currentPlayer.hand.filter(c => c && c.id !== card.id);
                }
                if (currentPlayer.handCards) {
                    currentPlayer.handCards = currentPlayer.hand;
                }
                if (currentPlayer.handCardCount !== undefined) {
                    currentPlayer.handCardCount = currentPlayer.hand.length;
                }

                this._pendingOptimisticUpdate = {
                    type: 'useSkill',
                    cardIds: cardIds,
                    playerId: currentPlayer.id,
                    originalHand: originalHand,
                    originalHandCardCount: originalHandCardCount,
                    targetIds: targetIds,
                    timestamp: Date.now()
                };

                this.broadcastAction({
                    type: 'useSkill',
                    skillId: 'zhangba',
                    targetIds: targetIds,
                    cardIds: cardIds
                });

                player.shaCount++;
                this.log(`${player.name} 对 ${target.name} 使用【杀】（通过【丈八蛇矛】）`, 'battle');

                this.activeSkill = null;
                this.zhangbaSelectedCards = [];
                this.selectedCard = null;
                this.selectedEffectiveCard = null;
                this.selectedTarget = null;
                this.clearTargetSelection();
                document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
                document.getElementById('btn-confirm').style.display = 'none';
                this.updateUI();

                setTimeout(() => {
                    if (this._pendingOptimisticUpdate && this._pendingOptimisticUpdate.cardIds === cardIds) {
                        console.log('[Game] zhangba response timeout, clearing pending state');
                        this._pendingOptimisticUpdate = null;
                    }
                    this._isProcessing = false;
                }, 5000);
                return;
            }

            const playerElement = this.getPlayerElement(player);
            if (playerElement) {
                for (const card of selectedCards) {
                    await this.animateCardFly(card, playerElement, null, 300);
                }
            }

            const hadOneCard = player.hand.length === selectedCards.length;
            player.loseHand(selectedCards);
            dummyCard.isConvertedCard = true;
            dummyCard.convertedBy = 'zhangba';
            dummyCard.convertedCards = selectedCards;

            this.activeSkill = null;
            this.zhangbaSelectedCards = [];
            document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));

            player.shaCount++;
            this.log(`${player.name} 对 ${target.name} 使用【杀】（通过【丈八蛇矛】）`, 'battle');
            await player.handleShaResponse(target, dummyCard);

            for (const card of selectedCards) {
                if (!card.claimed) {
                    await this.deck.discard(card, { type: 'player', player: player, from: 'hand' }, 'use');
                }
            }
            
            if (hadOneCard) {
                await player.checkAndTriggerLianying(this);
            }

            this.selectedCard = null;
            this.selectedEffectiveCard = null;
            this.selectedTarget = null;
            this.clearTargetSelection();
            document.getElementById('btn-confirm').style.display = 'none';

            this.updateUI();
        } finally {
            if (!this.isOnlineMode) {
                this._isProcessing = false;
            }
        }
    }
    
    async recastCard() {
        if (this._isProcessing) {
            this.showTip('正在处理中，请稍候...');
            return;
        }
        
        if (!this.selectedCard) return;
        
        this._isProcessing = true;
        
        const currentPlayer = this.players[this.currentPlayerIndex];
        const card = this.selectedCard;
        
        if (this.isOnlineMode) {
            const cardId = card.id;
            const handBefore = currentPlayer.hand.length;
            
            const originalHand = currentPlayer.hand ? [...currentPlayer.hand] : [];
            const originalHandCardCount = currentPlayer.handCardCount;
            if (currentPlayer.hand && cardId) {
                currentPlayer.hand = currentPlayer.hand.filter(c => c && c.id !== cardId);
                if (currentPlayer.handCards) {
                    currentPlayer.handCards = currentPlayer.hand;
                }
                if (currentPlayer.handCardCount !== undefined) {
                    currentPlayer.handCardCount = currentPlayer.hand.length;
                }
            }
            
            this.log(`${currentPlayer.name} 重铸了【${card.getFullName ? card.getFullName() : card.name}】${Utils.formatStateChange(currentPlayer, { handBefore })}`, 'system');
            
            this._pendingOptimisticUpdate = {
                type: 'useCard',
                cardId: cardId,
                playerId: currentPlayer.id,
                originalHand: originalHand,
                originalHandCardCount: originalHandCardCount,
                card: card,
                targetIds: [],
                timestamp: Date.now()
            };
            
            this.broadcastAction({
                type: 'useCard',
                cardId,
                targetIds: [],
                additionalData: { usageType: 'recast' }
            });
            
            this.selectedCard = null;
            this.selectedCardIsConverted = false;
            this.selectedEffectiveCard = null;
            this.multiTargets = [];
            this.multiTargetConfig = null;
            this.clearTargetSelection();
            document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
            const recastBtnOnline = document.getElementById('btn-recast');
            if (recastBtnOnline) recastBtnOnline.style.display = 'none';
            this.updateUI();
            
            setTimeout(() => {
                if (this._pendingOptimisticUpdate && this._pendingOptimisticUpdate.cardId === cardId) {
                    console.log('[Game] recastCard response timeout, clearing pending state');
                    this._pendingOptimisticUpdate = null;
                }
                this._isProcessing = false;
            }, 3000);
            return;
        }
        
        try {
            await currentPlayer.recastCard(card, this);
            
            this.selectedCard = null;
            this.selectedCardIsConverted = false;
            this.selectedEffectiveCard = null;
            this.multiTargets = [];
            this.multiTargetConfig = null;
            this.clearTargetSelection();
            document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
            const recastBtn4 = document.getElementById('btn-recast');
            if (recastBtn4) recastBtn4.style.display = 'none';
        } finally {
            if (!this.isOnlineMode) {
                this._isProcessing = false;
            }
        }
    }
    
    cancelAction() {
        if (this._isProcessing) {
            this.showTip('卡牌已使用，无法取消');
            return;
        }

        // 手牌框选牌模式下的取消：触发取消回调
        // 注意：triggerCancel 内部会自动 exitMode 并触发回调
        // 不要在调用 triggerCancel 之前手动 exitMode，否则 _onCancel 会被清空导致回调丢失
        if (this.handAreaModeManager && this.handAreaModeManager.isSelectMode()) {
            this.handAreaModeManager.triggerCancel();
            return;
        }

        // 技能选目标（单选/多选）下的取消：必须触发取消回调，
        // 否则 await 选目标 Promise 的技能流程（天义/结姻/定品/绝策/流离等）会永久悬挂
        if (this.skillTargetIds && this.skillTargetCallback) {
            // clearTargetSelection 会清空 skillTargetOnCancel，需先取出
            const onCancel = this.skillTargetOnCancel;
            this.clearTargetSelection();
            if (onCancel) onCancel();
            this.updateUI();
            return;
        }

        if (this.activeSkill && this.activeSkill.type === 'zhangba') {
            this.activeSkill = null;
            this.zhangbaSelectedCards = [];
            document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
            this.updateUI();
            return;
        }
        
        if (this.activeSkill && this.activeSkill.type === 'zhangba_target') {
            this.activeSkill = { 
                skill: this.activeSkill.skill, 
                player: this.activeSkill.player, 
                type: 'zhangba' 
            };
            this.selectedCard = null;
            this.selectedEffectiveCard = null;
            this.selectedTarget = null;
            this.clearTargetSelection();
            this.showTip('请选择两张手牌当作杀使用');
            this.updateUI();
            return;
        }
        
        this.selectedCard = null;
        this.selectedCardIsConverted = false;
        this.selectedEffectiveCard = null;
        this.clearTargetSelection();
        document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
        // 取消后同步刷新操作按钮：否则按钮停留在取消前状态（确定/取消常显、结束回合被隐藏）。
        // 正常出牌流程取消后按钮本就处于空闲态不受影响；转化技能等经过手牌选牌模式的流程取消后必须重算。
        // 技能流程中途取消：必须清空 activeSkill / skillStep / 持久提示，
        // 否则取消按钮与操作提示常驻，后续技能发动也会被残留状态干扰。
        if (this.activeSkill) {
            this.clearSkillState();
        }
        this.updateUI();
    }

    updatePlayPhaseUI() {
        console.log('[Game] updatePlayPhaseUI: Enabling play phase for online mode');
        this.waitingForRemote = false;
        this._isProcessing = false;
        
        this.updateUI();
    }
    
    async endTurn(skipConfirm = false) {
        if (this._isProcessing) {
            this.showTip('正在处理中，请稍候...');
            return;
        }
        
        const player = this.players[this.currentPlayerIndex];
        
        // 游戏未开始或玩家已死亡
        if (this.gameState !== 'playing') {
            this.showTip('游戏未开始，无法结束回合！');
            return;
        }

        // 联机模式下检查是否是本地玩家回合
        if (this.isOnlineMode && !this.isLocalPlayerTurn()) {
            this.showTip('不是你的回合，无法结束回合！');
            return;
        }
        
        // 玩家已死亡
        if (player.isDead) {
            this.showTip('您已阵亡，无法进行操作');
            return;
        }
        
        // 非联机模式下，不允许结束 AI 玩家的回合
        if (!this.isOnlineMode && player.isAI) {
            this.showTip('AI 回合无法手动结束！');
            return;
        }
        
        // 用户主动结束回合时二次确认，避免与相邻的“重铸”按钮误触
        if (!skipConfirm && !player.isAI && this.phase === 'play') {
            const confirmed = await this.askForYesNo('结束回合', '确认结束回合？');
            if (!confirmed) {
                this.updateUI();
                return;
            }
        }

        this._clearPhaseTimers();
        this._isProcessing = true;
        
        try {
            if (this.isOnlineMode) {
                this.stopTurnTimer();
                this.broadcastAction({ type: 'endTurn' });
                // V10（2026-12-08）：本地完结出牌阶段交互（与服务端 endTurn 的结算幂等），
                // 解除动作队列阻塞，让后续服务器事件（弃牌阶段等）正常回放
                if (this.networkAdapter && typeof this.networkAdapter.completePlayPhaseInteraction === 'function') {
                    this.networkAdapter.completePlayPhaseInteraction();
                }
                player.shaCount = 0;
                player.jiuUsedInPhase = '';
                // 修复（2026-07-14）：天义状态迁移到 markers.tianyi，清理改为 delete 命名空间
                if (player.markers) delete player.markers.tianyi;
                this.log(`${this._getPlayerLogName(player)} 结束回合`, 'system');
                // 保持 _isProcessing = true，防止重复点击发送多个 end_turn 导致服务端并发 executeDiscardPhase
                // _isProcessing 会在 onDiscardRequired（需要弃牌）或 onActionResult（服务端响应）中释放
                // 兜底：5s 内无服务端响应则解锁，避免界面永久卡在“处理中”
                const endTurnToken = (this._onlineEndTurnToken || 0) + 1;
                this._onlineEndTurnToken = endTurnToken;
                setTimeout(() => {
                    if (this._onlineEndTurnToken !== endTurnToken) return;
                    if (!this._isProcessing) return;
                    this._isProcessing = false;
                    this.showTip('结束回合请求超时，已恢复操作');
                    this.updateUI();
                }, 5000);
                this.updateUI();
                return;
            }

            await eventManager.emit(EVENT_TYPES.PLAY_PHASE_END, { player, game: this });

            player.shaCount = 0;
            player.jiuUsedInPhase = '';
            // 修复（2026-07-14）：天义状态迁移到 markers.tianyi，清理改为 delete 命名空间
            if (player.markers) delete player.markers.tianyi;

            // 精策技能处理
            if (this.skillManager) {
                const jingceResult = await this.skillManager.handleJingce({ player, game: this });
                if (jingceResult && jingceResult.canTrigger) {
                    await this.skillManager.executeJingce(this, player);
                }
            }
            
            await this.triggerTiming('discardBefore', { player });
            
            const maxHand = player.hp;
            if (player.hand.length > maxHand) {
                this.phase = 'discard';
                const needDiscard = player.hand.length - maxHand;
                // 弃牌阶段提示由 askForDiscard → askForHandSelect 内部统一接管（持久显示）
                // 这里保留瞬时 showTip 仅作为弃牌阶段开始的高亮通知
                this.showTip(`需要弃置 ${needDiscard} 张牌`);

                await this.triggerTiming('discardOn', { player, needDiscard });

                if (!player.isAI) {
                    let result;
                    // 弃牌阶段必须临时释放处理锁：ActionButtonManager 在 _isProcessing=true 时
                    // 会隐藏确定/取消按钮，单机流程下会导致选完牌后无法确认、回合永久卡死。
                    // （联机 onDiscardRequired 同样是先置 false 再调用 askForDiscard）
                    this._isProcessing = false;
                    try {
                        do {
                            result = await this.askForDiscard(player, needDiscard);
                            if (!result.confirmed) {
                                // askForDiscard onCancel 会 clearOperationTip，下一轮循环重新进入会再次显示
                                this.showTip('必须弃置手牌才能继续！');
                            }
                        } while (!result.confirmed || result.cards.length !== needDiscard);
                    } finally {
                        this._isProcessing = true;
                    }
                    
                    const toDiscard = result.cards;
                    const handBefore = player.hand.length;
                    for (const c of toDiscard) await player.discardCard(c, this, { reason: 'discardPhase' });
                    this.log(`弃置了 ${toDiscard.length} 张牌：${toDiscard.map(c => c.name).join(', ')}${Utils.formatStateChange(player, { handBefore })}`, 'system');
                } else {
                    const toDiscard = player.hand.slice(-needDiscard);
                    const handBefore = player.hand.length;
                    for (const c of toDiscard) await player.discardCard(c, this, { reason: 'discardPhase' });
                    this.log(`弃置了 ${toDiscard.length} 张牌：${toDiscard.map(c => c.name).join(', ')}${Utils.formatStateChange(player, { handBefore })}`, 'system');
                }
            }
            
            await this.triggerTiming('discardAfter', { player });

            // 修复（2026-07-29）：添加 await，确保结束阶段（含闭月）完整执行后再释放 _isProcessing
            //   原问题：未 await 导致 _isProcessing 立即释放，阶段切换与闭月动画异步执行，
            //   UI 时序错乱（用户看到"闭月后又进入弃牌"）。
            await this.proceedToEndPhase(player);
        } finally {
            this._isProcessing = false;
        }
    }
    
    /**
     * 通用手牌框选牌方法（替代 askForCardSelect / askForMultiCardSelect）
     * 在手牌框内选牌，不弹独立模态框
     * 支持装备卡虚拟牌（通过 options.includeEquips + options.equipFilter）
     *
     * @param {Object} options - 选牌参数
     * @param {string} options.title - 提示标题
     * @param {number} [options.minCount=1] - 最少选牌数
     * @param {number} [options.maxCount=1] - 最多选牌数（0=不限）
     * @param {Function} [options.cardFilter] - 手牌可选性判断 (card, player, game) => boolean
     * @param {boolean} [options.includeEquips=false] - 是否包含装备区卡牌
     * @param {Function} [options.equipFilter] - 装备卡可选性判断 (equipCard, slot, player, game) => boolean
     * @param {string} [options.mode] - 模式（默认 CUSTOM，可传 DISCARD 等）
     * @param {string} [options.tipSubtext] - 自定义副提示文案（覆盖默认推导的"选 N 张牌"）
     * @param {string} [options.tipIcon] - 自定义提示图标
     * @param {string} [options.tipTone] - 自定义提示语调：'info'|'warn'|'skill'
     * @returns {Promise<{confirmed: boolean, card?: Object, cards?: Array, items?: Array}>}
     *   单选(maxCount=1): {confirmed, card, item}
     *   多选(maxCount>1或minCount>1): {confirmed, cards, items}
     *   items 格式: [{card, zone:'hand'|'equip', slot?}]
     */
    async askForHandSelect(options = {}) {
        const {
            title = '选牌',
            minCount = 1,
            maxCount = 1,
            cardFilter = null,
            includeEquips = false,
            equipFilter = null,
            mode = null,
            tipSubtext = null,
            tipIcon = '✋',
            tipTone = 'skill',
            owner = 'card_select',
            interactionId = null
        } = options;

        const selectMode = mode || HAND_AREA_MODES.CUSTOM;
        const isMulti = maxCount > 1 || minCount > 1;

        // 推导默认提示文案（调用方可通过 tipSubtext 覆盖）
        const subtext = tipSubtext || this._buildHandSelectSubtext(minCount, maxCount);
        this.setOperationTip(title, { subtext, icon: tipIcon, tone: tipTone });

        return new Promise((resolve) => {
            const entered = this.handAreaModeManager.enterMode(selectMode, {
                title,
                minCount,
                maxCount,
                selectableFilter: cardFilter,
                includeEquips,
                equipFilter,
                owner,
                interactionId,
                onComplete: (result) => {
                    // result 可能是 cards 数组（旧模式）或 items 数组（CUSTOM/includeEquips）
                    let items;
                    if (Array.isArray(result) && result.length > 0 && result[0].card) {
                        items = result;
                    } else {
                        items = (result || []).map(c => ({ card: c, zone: 'hand' }));
                    }
                    const cards = items.map(item => item.card);

                    // 选牌完成，清理持久提示（调用方如需显示后续提示可自行 setOperationTip）
                    this.clearOperationTip();

                    // 修复（2026-11-21）：无论单选/多选都返回 cards/items。
                    //   原实现单选时只返回 card/item，导致所有读 result.cards 的调用方
                    //   （弃牌阶段、联机 onDiscardRequired）拿到 undefined，误判为"没选牌"
                    //   而反复重新弹出弃牌提示，最终只能等服务端超时自动弃牌。
                    resolve({
                        confirmed: true,
                        cards,
                        items,
                        card: isMulti ? null : (cards[0] || null),
                        item: isMulti ? null : (items[0] || null)
                    });
                },
                onCancel: () => {
                    // 取消选牌，清理持久提示
                    this.clearOperationTip();
                    resolve({ confirmed: false, cards: [], items: [], card: null, item: null });
                }
            });

            // 进入模式失败（未知模式等）：enterMode 已触发 onCancel，这里仅兜底防悬挂
            if (!entered) {
                this.clearOperationTip();
                resolve({ confirmed: false, cards: [], items: [], card: null, item: null });
                return;
            }

            this.updateUI();
        });
    }

    /**
     * 根据选牌数量约束生成副提示文案
     * 抽取为公共辅助函数，避免各技能重复拼接
     * @param {number} minCount
     * @param {number} maxCount - 0 表示不限上限
     * @returns {string}
     */
    _buildHandSelectSubtext(minCount, maxCount) {
        if (maxCount === 1 && minCount === 1) {
            return '选 1 张牌';
        }
        if (maxCount > 0 && maxCount === minCount) {
            return `选 ${maxCount} 张牌`;
        }
        if (maxCount === 0) {
            return `至少选 ${minCount} 张牌`;
        }
        if (minCount <= 0) {
            return `最多选 ${maxCount} 张牌`;
        }
        return `选 ${minCount}~${maxCount} 张牌`;
    }

    // ========== 响应手牌区选牌统一入口 ==========
    // 设计目的：替代 showResponseDialog 弹窗，将卡牌响应（sha/shan/tao/wuxie）
    //          统一为手牌区选牌模式 + 技能面板按钮切换可选牌池。
    // 责权划分：
    //   - 本方法：流程编排（收集牌、进入模式、启动计时器）
    //   - HandAreaModeManager：选牌状态与可选性判断
    //   - GameUI.renderSkillItem：技能按钮渲染（响应模式高亮）
    //   - ActionButtonManager：确定/取消按钮显隐
    //   - OperationContextBar：持久提示
    // 入口统一：单机 askForResponse / 在线 NetworkGameMixin 均调本方法

    /**
     * 响应手牌区选牌（统一入口）
     * @param {Object} config
     * @param {string} config.responseType - 'sha'|'shan'|'tao'|'wuxie'
     * @param {string} config.title - 提示标题
     * @param {string} [config.message] - 提示副文本
     * @param {number} [config.timeout] - 超时秒数
     * @param {Object} config.player - 本地玩家
     * @param {Function} [config.hasSkill] - 技能检查函数（支持双将）
     * @param {Object} [config.context] - 额外上下文（isNotMyTurn, isSavingSelf 等）
     * @param {Array} [config.extraCards] - 额外可选牌（如酒诗的酒牌）
     * @param {Array} [config.extraButtons] - 特殊按钮 [{id, label, className}]
     * @returns {Promise<{confirmed, card, convertInfo, extraAction, timeout}>}
     */
    /**
     * 卡牌"牌面键"：key + 花色 + 点数。
     * 用于响应选牌过滤的兜底匹配：联机同步重建手牌后卡牌 id 可能变化，
     * 仅按 id 匹配会导致玩家手中明明有【杀】/【闪】却无法选中（响应失败）。
     */
    _buildCardFaceKey(card) {
        if (!card) return '';
        const suit = typeof card.suit === 'object' ? card.suit?.name : card.suit;
        return `${card.key || ''}|${suit || ''}|${card.rank == null ? '' : card.rank}`;
    }

    /**
     * 判断卡牌是否属于本次响应可选的"正常牌"集合。
     * 优先按 id 精确匹配；id 失效（同步重建产生新 id）时按牌面键兜底匹配。
     */
    isNormalResponseCard(card, normalKeys, normalFaces) {
        if (!card) return false;
        if (normalKeys && normalKeys.has(this.handAreaModeManager.getCardKey(card))) return true;
        return !!(normalFaces && normalFaces.has(this._buildCardFaceKey(card)));
    }

    askForResponseHandSelect(config) {
        const {
            responseType, title, message, timeout = 30,
            player, hasSkill, context = {},
            extraCards = [], extraButtons = [],
            preCollectedCards = null
        } = config;

        // 1. 收集所有可用响应牌（复用统一接口，数据驱动）
        // 支持调用方传入已收集的牌（避免重复收集）
        const allCards = preCollectedCards || this.responseDialog._collectResponseCardsWithConverts(responseType, player, { hasSkill, ...context });
        // 追加额外牌（如酒诗：酒当桃自救）
        for (const c of extraCards) {
            if (!allCards.includes(c)) allCards.push(c);
        }

        // 2. 分离正常牌 / 转化牌（按 _convertedBy 分组）
        const normalCards = allCards.filter(c => !c._convertedBy);
        const convertGroups = {};
        for (const c of allCards) {
            if (c._convertedBy) {
                if (!convertGroups[c._convertedBy]) {
                    convertGroups[c._convertedBy] = { convertTo: c._convertTo, cards: [] };
                }
                convertGroups[c._convertedBy].cards.push(c);
            }
        }

        // 2.1 收集未亮将的转化技信息（revealableConverts）
        // 复用公共辅助函数 _collectRevealableConverts，与 GameResponseDialog.show() 共享同一逻辑
        const revealableConverts = this._collectRevealableConverts(responseType, player, context);

        // 3. 返回 Promise，与 askForHandSelect 风格一致
        return new Promise((resolve) => {
            // 无任何可用牌且无特殊按钮且无可亮将转化技 → auto-pass
            if (allCards.length === 0 && extraButtons.length === 0 && Object.keys(revealableConverts).length === 0) {
                // 修复（2026-11-22）：不再静默跳过响应。原实现直接 resolve(false)，
                //   玩家只会看到自己莫名受到伤害，误以为"系统根本没让我响应（BUG）"。
                //   这里明确告知无法响应的原因，同时保持规则行为不变（确实没有可打出的牌）。
                const cardName = (typeof CARD_DATABASE !== 'undefined' && CARD_DATABASE[responseType]?.name)
                    || (typeof this._getCardName === 'function' ? this._getCardName(responseType) : responseType);
                this.log(`没有可打出的【${cardName}】，无法响应`, 'system');
                this.showTip(`没有可打出的【${cardName}】`);
                resolve({ confirmed: false, card: null, convertInfo: null, timeout: false });
                return;
            }

            const normalKeys = new Set(normalCards.map(c => this.handAreaModeManager.getCardKey(c)));
            const normalFaces = new Set(normalCards.map(c => this._buildCardFaceKey(c)));
            const self = this;

            // 4. 存储响应上下文（供 activateSkill / renderSkillItem / confirmAction 读取）
            // 2026-07-26 修复（Bug 2）：存储 _resolveFn 以便联机模式下兜底清理时能 resolve Promise
            //   根因：联机模式下服务端超时后推进游戏（发送 turn_start/phase_change），
            //         客户端 _responseHandSelect 未清理导致技能按钮在出牌阶段被禁用。
            //         原 endResponseHandSelect 只清理状态不 resolve Promise，造成 pending Promise 泄漏。
            //   修复：存储 resolve 函数，新增 forceEndResponseHandSelect 在回合/阶段切换时兜底清理
            this._responseHandSelect = {
                responseType,
                normalCards,
                normalKeys,
                normalFaces,
                convertGroups,
                revealableConverts,  // 未亮将的转化技（点击触发亮将询问）
                activeSkillId: null,
                allCards,
                extraButtons,
                timer: null,
                timeLeft: timeout,
                serverCountdown: !!this.networkAdapter?.getActiveInteractionId?.('response'),
                _resolveFn: null,  // 兜底清理用：存储 Promise resolve 函数
                _resolved: false,   // 防止重复 resolve
                // 保留 config 供亮将后重新收集转化牌使用
                _config: { responseType, title, message, player, hasSkill, context, extraCards, extraButtons }
            };

            // 响应上下文引用（供 onComplete/onCancel 回调访问 _pendingRevealSkill/revealableConverts/normalKeys 等字段）
            const ctx = this._responseHandSelect;

            // 2026-07-26 修复（Bug 2）：存储 resolve 函数（防重复 resolve 包装）
            //   用途：联机模式下回合/阶段切换时 forceEndResponseHandSelect 可调用以 resolve Promise
            ctx._resolveFn = (result) => {
                if (ctx._resolved) return;  // 防止重复 resolve
                ctx._resolved = true;
                resolve(result);
            };

            // 5. 清理完成方法（内部复用）
            const cleanup = () => {
                this.endResponseHandSelect();
            };

            // 6. 进入 CUSTOM 模式，初始 filter = 正常牌
            //    转化牌不进入初始 filter：
            //    - 已亮将转化牌：需点击技能按钮切换 filter（区分转化牌/原牌意图）
            //    - 未亮将转化牌：保持灰显，需点击技能按钮触发亮将询问
            const initialFilter = (card) => this.isNormalResponseCard(card, normalKeys, normalFaces);

            this.handAreaModeManager.enterMode(HAND_AREA_MODES.CUSTOM, {
                title,
                minCount: 1,
                maxCount: 1,
                selectableFilter: initialFilter,
                owner: 'response',
                interactionId: this.networkAdapter?.getActiveInteractionId?.('response') || null,
                onComplete: async (items) => {
                    const card = Array.isArray(items) && items[0] ? (items[0].card || items[0]) : null;
                    if (card) {
                        const convertInfo = card._convertedBy
                            ? { convertedBy: card._convertedBy, convertTo: card._convertTo }
                            : null;

                        // 未亮将转化技的"确认后才亮将"流程
                        // 如果当前是待亮将转化技选择模式（_pendingRevealSkill），需先询问亮将
                        // 亮将成功 → 完成响应；拒绝/失败 → 不亮将，回到选择状态
                        if (ctx._pendingRevealSkill && convertInfo) {
                            const revealSkill = ctx._pendingRevealSkill;
                            ctx._pendingRevealSkill = null;  // 清除标记
                            const canUse = await self.skillManager.askRevealForSkill(player, revealSkill, self);
                            if (!canUse) {
                                // 拒绝亮将：清除临时转化标记，并结束本次响应
                                // 注意：onComplete 回调触发时 handAreaModeManager 已 exitMode，
                                //      此时再 updateSelectableFilter 是无效操作，会导致响应 Promise 永久悬挂
                                delete card._convertedBy;
                                delete card._convertTo;
                                ctx.activeSkillId = null;
                                self.showTip('未亮将，无法发动该转化技');
                                cleanup();
                                ctx._resolveFn({ confirmed: false, card: null, convertInfo: null, timeout: false });
                                return;
                            }
                            // 亮将成功：清除待亮将标记，移除 revealableConverts 中的该技能
                            if (ctx.revealableConverts) {
                                delete ctx.revealableConverts[revealSkill.id];
                            }
                        }

                        cleanup();
                        ctx._resolveFn({ confirmed: true, card, convertInfo, timeout: false });
                    } else {
                        cleanup();
                        ctx._resolveFn({ confirmed: false, card: null, convertInfo: null, timeout: false });
                    }
                },
                onCancel: () => {
                    // 取消选择时清除待亮将标记（未使用转化牌，不亮将）
                    if (ctx._pendingRevealSkill) {
                        ctx._pendingRevealSkill = null;
                        ctx.activeSkillId = null;
                        // 清除临时转化标记
                        const hand = player.hand || player.handCards || [];
                        for (const c of hand) {
                            if (c._convertedBy) {
                                delete c._convertedBy;
                                delete c._convertTo;
                            }
                        }
                    }
                    cleanup();
                    ctx._resolveFn({ confirmed: false, card: null, convertInfo: null, timeout: false });
                }
            });

            // 7. 显示 OperationContextBar；新协议的倒计时由服务端 countdown 统一驱动。
            const subtext = message || '选择手牌进行响应，或点击技能按钮切换';
            const initialTitle = ctx.serverCountdown ? title : `${title}（剩余 ${timeout} 秒）`;
            this.setOperationTip(initialTitle, { subtext, icon: '🛡️', tone: 'warn' });

            // 8. 单机及旧协议保留本地超时，新协议由统一响应计时器处理。
            if (!ctx.serverCountdown) {
                this._responseHandSelect.timer = setInterval(() => {
                    this._responseHandSelect.timeLeft--;
                    const tl = this._responseHandSelect.timeLeft;
                    if (tl > 0) {
                        this.updateOperationTip(`${title}（剩余 ${tl} 秒）`, { subtext, icon: '🛡️', tone: 'warn' });
                    } else {
                        clearInterval(this._responseHandSelect.timer);
                        this._responseHandSelect.timer = null;
                        this.endResponseHandSelect();
                        ctx._resolveFn({ confirmed: false, card: null, convertInfo: null, timeout: true });
                    }
                }, 1000);
            }

            // 9. 渲染特殊按钮（酒诗/涅槃等）
            if (extraButtons.length > 0) {
                this._renderResponseExtraButtons(extraButtons, (actionId) => {
                    cleanup();
                    ctx._resolveFn({ confirmed: false, card: null, convertInfo: null, extraAction: actionId, timeout: false });
                });
            }

            // 10. 刷新 UI（技能面板按钮状态 + 手牌区 + 操作按钮）
            this.updateUI();
        });
    }

    /**
     * 根据 SKILL_CONVERT_MAP 规则推导转化目标 key
     * 用于 revealableConverts 的 convertTo 字段（未亮将转化技无实际转化牌，需从规则推导）
     */
    _convertFromKey(rule, responseType) {
        // responseType 即为转化目标（sha/shan/tao）
        // 规则中的 from 描述源牌，responseType 描述目标牌
        return responseType;
    }

    /**
     * 收集未亮将的转化技信息（revealableConverts）
     * 公共辅助函数：供 askForResponseHandSelect 和 GameResponseDialog.show() 共享
     * 数据源：window.SKILL_CONVERT_MAP[responseType] 中玩家拥有但 hidden 的转化技
     *
     * @param {string} responseType - 'sha'|'shan'|'tao'|'wuxie'
     * @param {Object} player - 玩家对象（需有 isDualHeroMode/skills 字段）
     * @param {Object} context - 上下文（含 isNotMyTurn 等 restrict 检查字段）
     * @returns {Object} revealableConverts 映射表 { [skillId]: { convertTo, skillName, rule } }
     */
    _collectRevealableConverts(responseType, player, context = {}) {
        const revealableConverts = {};
        if (!player || !player.isDualHeroMode) return revealableConverts;
        if (typeof window === 'undefined' || !window.SKILL_CONVERT_MAP) return revealableConverts;

        const rules = window.SKILL_CONVERT_MAP[responseType] || [];
        for (const rule of rules) {
            if (rule.combine) continue;  // 合牌技能单独处理
            // 玩家拥有该技能但未亮将
            const skill = player.skills.find(s =>
                (s.id === rule.skillId || s.name === rule.skillId) && s.hidden === true
            );
            if (!skill) continue;
            // 检查 restrict（如急救 isNotMyTurn）
            if (rule.restrict === 'isNotMyTurn' && !context.isNotMyTurn) continue;
            // 记录转化规则，供 UI 渲染和亮将询问使用
            revealableConverts[rule.skillId] = {
                convertTo: this._convertFromKey(rule, responseType),
                skillName: rule.name || skill.name,
                rule
            };
        }
        return revealableConverts;
    }

    /**
     * 响应模式下切换转化牌 filter（技能按钮点击时调用）
     * toggle 逻辑：再次点击同一技能 → 切回正常牌
     * @param {string} skillId
     */
    switchResponseConvertFilter(skillId) {
        const ctx = this._responseHandSelect;
        if (!ctx) return;

        const group = ctx.convertGroups[skillId];
        if (!group) return;

        // 清空已选（避免残留不可选的牌）
        this.handAreaModeManager.clearSelection();

        if (ctx.activeSkillId === skillId) {
            // 取消激活 → 切回正常牌
            ctx.activeSkillId = null;
            this.handAreaModeManager.updateSelectableFilter((card) => this.isNormalResponseCard(card, ctx.normalKeys, ctx.normalFaces));
            const subtext = '选择手牌进行响应，或点击技能按钮切换';
            this.updateOperationTip(`${ctx.responseType === 'shan' ? '需要打出【闪】' : ctx.responseType === 'sha' ? '需要打出【杀】' : '需要响应'}${ctx.serverCountdown ? '' : `（剩余 ${ctx.timeLeft} 秒）`}`, { subtext, icon: '🛡️', tone: 'warn' });
        } else {
            // 激活技能 → 显示该技能的转化牌
            ctx.activeSkillId = skillId;
            const convertKeys = new Set(group.cards.map(c => this.handAreaModeManager.getCardKey(c)));
            const convertFaces = new Set(group.cards.map(c => this._buildCardFaceKey(c)));
            this.handAreaModeManager.updateSelectableFilter((card) =>
                convertKeys.has(this.handAreaModeManager.getCardKey(card)) ||
                convertFaces.has(this._buildCardFaceKey(card)));
            const skillName = this._getSkillName ? this._getSkillName(skillId) : skillId;
            const convertToName = group.convertTo ? (this._getCardName ? this._getCardName(group.convertTo) : group.convertTo) : '';
            const subtext = `已发动【${skillName}】，选择一张牌当作【${convertToName}】使用`;
            this.updateOperationTip(`【${skillName}】${ctx.serverCountdown ? '' : `（剩余 ${ctx.timeLeft} 秒）`}`, { subtext, icon: '✨', tone: 'skill' });
        }

        this.updateUI();
    }

    /**
     * 结束响应手牌选牌模式（清理所有状态）
     */
    endResponseHandSelect() {
        const ctx = this._responseHandSelect;
        if (!ctx) return;

        if (ctx.timer) {
            clearInterval(ctx.timer);
            ctx.timer = null;
        }

        this._responseHandSelect = null;

        // 退出手牌区模式（仅清理响应流程自己拥有的模式，避免误杀弃牌/通用选牌）
        if (this.handAreaModeManager && this.handAreaModeManager.isOwnedBy('response')) {
            this.handAreaModeManager.exitMode();
        }

        this.clearOperationTip();
        this._removeResponseExtraButtons();
        this.updateUI();
    }

    /**
     * 强制结束响应手牌选牌模式（联机模式兜底清理）
     *
     * 2026-07-26 修复（Bug 2）：联机模式下服务端超时后推进游戏（发送 turn_start/phase_change），
     *   客户端 _responseHandSelect 可能未清理，导致技能按钮在出牌阶段被禁用（isMyPlayPhase 判定失败）。
     *   本方法在回合/阶段切换时被调用，强制 resolve Promise 并清理状态。
     *
     * 设计原则：
     *   - 复用 endResponseHandSelect 清理状态（不重复造轮子）
     *   - 责权明确：本方法只管"兜底清理"，正常流程仍走 endResponseHandSelect
     *   - 防重复 resolve：通过 _resolved 标志避免 Promise 二次 resolve
     */
    forceEndResponseHandSelect() {
        const ctx = this._responseHandSelect;
        if (!ctx) return;
        // 先 resolve Promise（在清理 _responseHandSelect 之前获取引用）
        if (ctx._resolveFn && !ctx._resolved) {
            ctx._resolveFn({ confirmed: false, card: null, convertInfo: null, timeout: false });
        }
        // 再清理状态
        this.endResponseHandSelect();
    }

    /**
     * 渲染响应特殊按钮（酒诗/涅槃等）
     * @param {Array} buttons - [{id, label, className}]
     * @param {Function} onAction - 点击回调 (actionId) => void
     */
    _renderResponseExtraButtons(buttons, onAction) {
        this._removeResponseExtraButtons();
        const container = document.createElement('div');
        container.id = 'response-extra-buttons';
        container.style.cssText = 'position:fixed;bottom:calc(var(--hand-area-bottom, 10px) + var(--hand-area-min-height, 120px) + 60px);left:50%;transform:translateX(-50%);display:flex;gap:10px;z-index:185;';
        for (const btn of buttons) {
            const el = document.createElement('button');
            el.className = `response-extra-btn ${btn.className || ''}`;
            el.textContent = btn.label;
            el.onclick = () => onAction(btn.id);
            container.appendChild(el);
        }
        document.body.appendChild(container);
    }

    /**
     * 移除响应特殊按钮
     */
    _removeResponseExtraButtons() {
        const el = document.getElementById('response-extra-buttons');
        if (el) el.remove();
    }

    async askForDiscard(player, count, options = {}) {
        // 弃牌阶段迁入手牌框模式（仅手牌，不含装备）
        // 使用定制副提示，更精确表达"需弃置 N 张"
        // owner='discard'：让响应/回合清理逻辑不会误杀弃牌选牌模式
        return this.askForHandSelect({
            title: '弃牌阶段',
            minCount: count,
            maxCount: count,
            mode: HAND_AREA_MODES.DISCARD,
            tipSubtext: `需弃置 ${count} 张手牌`,
            tipIcon: '🗑',
            tipTone: 'warn',
            owner: 'discard',
            interactionId: options.interactionId || null
        });
    }

    async askForCardSelect(title, message, cards, hiddenCards = []) {
        console.log(`[askForCardSelect] title=${title}, message=${message}, cards count=${cards ? cards.length : 0}`);
        
        if (this.animationManager) {
            await this.animationManager.waitForQueueEmpty();
        }
        
        return new Promise((resolve) => {
            this.openCardSelectDialog(title, message, cards, hiddenCards, (result) => {
                console.log(`[askForCardSelect] callback fired with result: confirmed=${result.confirmed}, card=${result.card ? result.card.name : 'null'}`);
                resolve(result);
            });
        });
    }

    async askForWuguCardSelect(title, message, allCards, disabledCards = []) {
        if (this.animationManager) {
            await this.animationManager.waitForQueueEmpty();
        }
        
        return new Promise((resolve) => {
            this.openWuguCardSelectDialog(title, message, allCards, disabledCards, (result) => resolve(result));
        });
    }

    async proceedToEndPhase(player) {
        this.phase = 'end';
        player.currentPhase = 'end';
        player.shaCount = 0;
        player.jiuUsedInPhase = '';

        // 修复（2026-07-29）：阶段切换后立即更新 UI，确保用户看到"结束阶段"再触发闭月
        //   原问题：proceedToEndPhase 未被调用方 await，且 phase='end' 后未 updateUI，
        //     导致 UI 仍显示"弃牌阶段"时闭月已触发，用户误以为"闭月后又进入弃牌"。
        this.updateUI();

        for (const p of this.players) {
            // 修复（2026-07-14）：天义状态迁移到 markers.tianyi，清理改为 delete 命名空间
            if (p.markers) delete p.markers.tianyi;
        }

        await this.triggerTiming('turnEndBefore', { player });

        // 闭月等结束阶段时点技能已由 SkillManager 注册为 eventManager hook，
        // 上面的 triggerTiming('turnEndBefore') 已完成分发（含暗将亮将询问）。
        // 此处不可再调用 skillManager.triggerHooks，否则同一技能会触发两次（闭月会摸两张牌）。
        if (typeof eventManager === 'undefined' || typeof EVENT_TYPES === 'undefined' || !this.skillManager) {
            const biyue = player.skills.find(s => s.name === '闭月');
            if (biyue && player.canUseSkill(biyue)) {
                this.log('发动【闭月】', 'skill');
                this.showSkillEffect(player, '闭月');
                player.draw(this.deck, 1, this);
                this.updateUI();
            }
        }
        
        // 触发【绝策】技能（结束阶段）
        if (this.skillManager.getPlayerSkill(player, 'juece')) {
            const jueceResult = await this.skillManager.handleJuece({ player, game: this });
            if (jueceResult && jueceResult.canTrigger && jueceResult.validTargets.length > 0) {
                // 询问是否发动绝策
                let useJuece = false;
                if (!player.isAI) {
                    useJuece = await this.askForYesNo('绝策', `是否发动【绝策】？本回合有${jueceResult.validTargets.length}名角色失去过牌。`);
                } else {
                    // AI判断：有目标就发动
                    useJuece = true;
                }
                
                if (useJuece) {
                    let selectedTarget = null;
                    
                    if (!player.isAI) {
                        selectedTarget = await this.askForTargetSelect(jueceResult.validTargets, '请选择一名本回合失去过牌的角色造成1点伤害');
                    } else {
                        // AI选择体力值最低的目标
                        selectedTarget = jueceResult.validTargets.reduce((min, p) => p.hp < min.hp ? p : min, jueceResult.validTargets[0]);
                    }
                    
                    if (selectedTarget) {
                        await this.skillManager.executeJuece(this, player, selectedTarget);
                    }
                }
            }
        }
        
        await this.triggerTiming('turnEndOn', { player });
        await this.triggerTiming('turnEndAfter', { player });
        
        if (!this.isOnlineMode) {
            await this.nextTurn();
        }
    }
    
    async showDamage(player, amount, damageType) {
        return this.ui.showDamage(player, amount, damageType);
    }

    showHeal(player, amount) {
        return this.ui.showHeal(player, amount);
    }

    async showRevealCardDialog(options = {}) {
        return this.ui.showRevealCardDialog(options = {});
    }

    async showShownCard(player, card) {
        const suitChineseMap = { heart: '红桃', diamond: '方块', club: '梅花', spade: '黑桃', '♥': '红桃', '♦': '方块', '♣': '梅花', '♠': '黑桃' };
        const suitName = typeof card.suit === 'object' ? card.suit.name : card.suit;
        const suitCN = suitChineseMap[suitName] || suitName;
        return this.showRevealCardDialog({
            player,
            cards: [card],
            context: 'huogong',
            hint: `花色：${suitCN}（需要弃置相同花色的牌才能造成伤害）`,
            autoCloseMs: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000
        });
    }

    animateDrawCard(player, count) {
        return this.ui.animateDrawCard(player, count);
    }
    
    animateCardToDeck(card, playerIndex) {
        return this.ui.animateCardToDeck(card, playerIndex);
    }
    
    animateCardToPlayer(card, fromPlayerIndex, toPlayerIndex) {
        return this.ui.animateCardToPlayer(card, fromPlayerIndex, toPlayerIndex);
    }
    
    showSkillEffect(player, skillName, options = {}) {
        // 跳过动画：网络事件中的翻面/天义/重置等场景只切换状态，不需要 2 秒头部动画
        if (options.skipAnimation) return;

        // 技能箭头统一由 SkillAnimationManager 播放（playActiveSkillAnimation 内部委托 SkillArrowManager）
        // 仅在动画管理器不可用时回退直连，避免同一箭头重复播放
        if (!this.skillAnimationManager && this.skillArrowManager && options.targets && options.targets.length > 0) {
            this.skillArrowManager.playSkillArrow(skillName, player, options.targets);
        }

        if (this.skillAnimationManager) {
            const skillMeta = SKILL_DATABASE ?
                Object.values(SKILL_DATABASE).find(s => s.name === skillName) : null;
            let animationType = skillMeta ? skillMeta.type : 'active';
            if (options.equipKey || (options.targets && options.targets.length > 0)) {
                animationType = 'active';
            }
            animationType = options.animationType || animationType;
            
            let heroKey = null;
            if (options.equipKey) {
                heroKey = null;
            } else if (skillMeta && skillMeta.heroId) {
                heroKey = skillMeta.heroId;
            } else if (options.heroKey) {
                heroKey = options.heroKey;
            } else if (player.isDualHeroMode && player.skills) {
                const playerSkill = player.skills.find(s => s.name === skillName);
                if (playerSkill && playerSkill.heroKey) {
                    heroKey = playerSkill.heroKey;
                }
            }

            const effectiveSkillId = options.equipKey || (skillMeta ? skillMeta.id : skillName);

            const animationData = this.skillAnimationManager.initSkillAnimation({
                skillId: effectiveSkillId,
                skillName: skillName,
                source: player,
                targets: options.targets || [],
                animationType: animationType,
                heroKey: heroKey,
                equipKey: options.equipKey || null,
                options: {
                    ...options.animationOptions,
                    skipQueue: true
                }
            });

            const animationPromise = this.skillAnimationManager.playSkillAnimationImmediate(animationData);
            if (!options.entranceOnly) {
                return animationPromise;
            }
            // 入场回执：横幅入场可见后即返回，全时长动画交由管理器后台继续播放
            animationPromise.catch(() => {});
            const entranceMs = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.SKILL_ENTRANCE_MS) || 600;
            return Promise.race([animationPromise, Utils.delay(entranceMs)]);
        }
    }
    
    /**
     * 卡牌效果动画统一入口（区别于技能动画：展示卡牌本身而非武将头像）
     * 卡牌定义可通过 card.data.effectAnimation 声明需要的特效类型，动画模块不硬编码具体卡牌。
     * @param {Player} player - 卡牌使用者（可为 null，表示无明确来源）
     * @param {Object|string} card - 卡牌对象或卡牌 key
     * @param {Object} options - { targets, duration }
     */
    showCardEffect(player, card, options = {}) {
        if (options.skipAnimation) return;

        let cardObj = card;
        if (typeof card === 'string') {
            const cardData = (typeof CARD_DATABASE !== 'undefined' && CARD_DATABASE[card]) || null;
            cardObj = {
                key: card,
                name: cardData ? cardData.name : card,
                type: cardData ? cardData.type : 'trick',
                data: cardData || {}
            };
        }
        if (!cardObj) return;

        if (this.skillAnimationManager && this.skillAnimationManager.playCardEffectAnimation) {
            return this.skillAnimationManager.playCardEffectAnimation({
                card: cardObj,
                source: player || null,
                targets: options.targets || [],
                options
            });
        }
    }

    showTip(message) {
        console.log('[Game] showTip called with:', message);
        
        if (!message) return;
        
        const tip = document.getElementById('game-tip');
        if (!tip) {
            console.warn('[Game] game-tip element not found, creating it');
            const newTip = document.createElement('div');
            newTip.id = 'game-tip';
            document.body.appendChild(newTip);
        }
        
        const tipElement = document.getElementById('game-tip');
        tipElement.textContent = message;
        tipElement.style.display = 'block';
        tipElement.style.opacity = '1';
        tipElement.style.visibility = 'visible';
        
        // 清理上一条提示的隐藏定时器，避免旧定时器提前隐藏新提示
        if (this._tipTimer) {
            clearTimeout(this._tipTimer);
        }
        this._tipTimer = setTimeout(() => {
            tipElement.style.display = 'none';
            tipElement.style.opacity = '0';
            this._tipTimer = null;
        }, 3000);
    }

    showCardDisplay(options = {}) {
        return this.ui.showCardDisplay(options);
    }

    updateCardDisplay(options = {}) {
        return this.ui.updateCardDisplay(options);
    }

    closeCardDisplay() {
        return this.ui.closeCardDisplay();
    }

    enableCardDisplayConfirm() {
        return this.ui.enableCardDisplayConfirm();
    }

    async showRevealedCards(cards, title, selectedCards = [], cardOwners = {}, currentPlayer = null, isMyTurn = false, onCardSelect = null, autoResolveDelay = 500) {
        const currentPlayerId = currentPlayer ? currentPlayer.id : null;
        const adaptedCardOwners = {};
        for (const [cardId, owner] of Object.entries(cardOwners)) {
            adaptedCardOwners[cardId] = typeof owner === 'object' ? owner.id : owner;
        }
        this.showCardDisplay({
            cards,
            title,
            cardOwners: adaptedCardOwners,
            currentPlayerId,
            isMyTurn,
            onCardSelect,
            onConfirm: onCardSelect ? (card) => {} : null,
            mode: 'select'
        });
        return new Promise((resolve) => {
            if (!isMyTurn && autoResolveDelay > 0) {
                setTimeout(() => resolve({ confirmed: false }), autoResolveDelay);
            }
        });
    }

    updateRevealedCardsUI(cards, selectedCards, cardOwners, statusMessage = null) {
        const adaptedCardOwners = {};
        for (const [cardId, owner] of Object.entries(cardOwners)) {
            adaptedCardOwners[cardId] = typeof owner === 'object' ? owner.id : owner;
        }
        this.updateCardDisplay({
            cardOwners: adaptedCardOwners,
            statusMessage
        });
    }

    enableWuguConfirmButton() {
        this.enableCardDisplayConfirm();
    }

    clearRevealedCards() {
        this.closeCardDisplay();
    }

    _getSuitChinese(card) {
        if (!card || !card.suit) return '';
        const suitName = typeof card.suit === 'object' ? card.suit.name : card.suit;
        const suitMap = { heart: '红桃', diamond: '方块', club: '梅花', spade: '黑桃', '♥': '红桃', '♦': '方块', '♣': '梅花', '♠': '黑桃' };
        return suitMap[suitName] || suitName;
    }

    async revealCardsAsync(options = {}) {
        const {
            player,
            cards: preselectedCards = null,
            cardCount = 1,
            source = null,
            context = '',
            title = '',
            hint = '',
            forceSelect = true,
            viewers = 'all'
        } = options;

        if (!player || player.hand.length === 0) {
            this.log(`${player ? player.name : '未知'} 没有手牌可展示`, 'system');
            return { success: false, cards: [] };
        }

        let selectedCards = [];

        if (preselectedCards && preselectedCards.length > 0) {
            selectedCards = preselectedCards;
        } else if (!player.isAI) {
            const result = await this.askForHandSelect({
                title: context || '亮牌',
                minCount: 1,
                maxCount: 1
            });
            if (result.confirmed && result.card) {
                selectedCards = [result.card];
            } else if (forceSelect) {
                selectedCards = [player.hand[0]];
            }
        } else {
            for (let i = 0; i < Math.min(cardCount, player.hand.length); i++) {
                const idx = Utils.randomInt(0, player.hand.length - 1);
                selectedCards.push(player.hand[idx]);
            }
        }

        if (selectedCards.length === 0) {
            return { success: false, cards: [] };
        }

        await this.triggerTiming('revealBefore', { player, cards: selectedCards, context });

        const cardDescs = selectedCards.map(c => {
            const suitName = this._getSuitChinese(c);
            return `${suitName}${c.rank || ''} ${c.name}`;
        });
        this.log(`${player.name} 展示了手牌：${cardDescs.join('、')}`, 'system');

        await this.showRevealCardDialog({
            player,
            cards: selectedCards,
            context,
            hint,
            autoCloseMs: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY) || 2500
        });

        await this.triggerTiming('revealAfter', { player, cards: selectedCards, context });

        return { success: true, cards: selectedCards };
    }

    showRoleMarkSelector(playerId, event) {
        event.stopPropagation();
        
        if (typeof playerId === 'string' && !isNaN(Number(playerId))) {
            playerId = parseInt(playerId);
        }
        const player = this.players.find(p => p.id === playerId);
        if (!player) return;
        
        // V14（2026-12-08）：移除 player.isDead 限制——阵亡玩家身份已对所有人公开，
        //   允许给阵亡玩家标记身份是核心需求（死者的身份标记出来方便整局记忆）。
        //   仅保留：游戏已结束 / 主公身份公开可见（无需标记）两种禁止场景。
        if (this.gameState === 'ended' || player.role === 'lord') {
            return;
        }
        
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0,0,0,0.5);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 2000;
        `;
        
        const dialog = document.createElement('div');
        dialog.style.cssText = `
            background: linear-gradient(145deg, #2c1810, #1a0f08);
            border: 2px solid #d4af37;
            border-radius: 12px;
            padding: 20px;
            min-width: 200px;
            text-align: center;
        `;
        
        const title = document.createElement('div');
        title.textContent = '标记身份';
        title.style.cssText = `
            color: #ffd700;
            font-size: 18px;
            font-weight: bold;
            margin-bottom: 15px;
        `;
        dialog.appendChild(title);
        
        const roles = [
            { key: 'loyalist', name: '忠臣', color: '#27ae60' },
            { key: 'rebel', name: '反贼', color: '#e74c3c' },
            { key: 'traitor', name: '内奸', color: '#9b59b6' }
        ];
        
        const buttonsContainer = document.createElement('div');
        buttonsContainer.style.cssText = `
            display: flex;
            gap: 10px;
            justify-content: center;
            flex-wrap: wrap;
        `;
        
        roles.forEach(role => {
            const btn = document.createElement('button');
            btn.textContent = role.name;
            btn.style.cssText = `
                padding: 10px 20px;
                border: 2px solid ${role.color};
                background: ${player.roleMark === role.key ? role.color : 'transparent'};
                color: ${player.roleMark === role.key ? '#fff' : role.color};
                border-radius: 6px;
                cursor: pointer;
                font-size: 14px;
                font-weight: bold;
                transition: all 0.2s;
            `;
            btn.onmouseover = () => {
                if (player.roleMark !== role.key) {
                    btn.style.background = role.color + '33';
                }
            };
            btn.onmouseout = () => {
                if (player.roleMark !== role.key) {
                    btn.style.background = 'transparent';
                }
            };
            btn.onclick = () => {
                player.roleMark = role.key;
                this._saveRoleMark(player.id, role.key);
                this.updateUI();
                overlay.remove();
            };
            buttonsContainer.appendChild(btn);
        });
        
        const clearBtn = document.createElement('button');
        clearBtn.textContent = '清除标记';
        clearBtn.style.cssText = `
            padding: 10px 20px;
            border: 2px solid #666;
            background: transparent;
            color: #999;
            border-radius: 6px;
            cursor: pointer;
            font-size: 14px;
            margin-top: 10px;
        `;
        clearBtn.onmouseover = () => {
            clearBtn.style.background = '#66666633';
        };
        clearBtn.onmouseout = () => {
            clearBtn.style.background = 'transparent';
        };
        clearBtn.onclick = () => {
            player.roleMark = null;
            this._saveRoleMark(player.id, null);
            this.updateUI();
            overlay.remove();
        };
        
        dialog.appendChild(buttonsContainer);
        dialog.appendChild(clearBtn);
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);
        
        overlay.onclick = (e) => {
            if (e.target === overlay) {
                overlay.remove();
            }
        };
    }
    
    // ============================================================
    // V14（2026-12-08）：身份场手动标记的持久化（仅联机房间）。
    //   - 按房间号隔离存储到 localStorage，页面刷新/断线重连后自动恢复
    //   - 离线局不持久化（每局身份重新随机，标记仅本局内存有效，避免跨局串味）
    //   - 恢复走 _restoreRoleMarks（幂等，syncPlayersFromState 末尾调用）：
    //     只补缺失的标记，不覆盖本局刚设置的值
    // ============================================================
    _roleMarksStorageKey() {
        return this.roomId ? 'sgs_roleMarks_' + this.roomId : null;
    }

    _saveRoleMark(playerId, roleKey) {
        const key = this._roleMarksStorageKey();
        if (!key) return;
        if (!this._roleMarkCache) {
            try { this._roleMarkCache = JSON.parse(localStorage.getItem(key) || '{}'); }
            catch (e) { this._roleMarkCache = {}; }
        }
        const marks = this._roleMarkCache;
        if (roleKey) marks[String(playerId)] = roleKey;
        else delete marks[String(playerId)];
        try { localStorage.setItem(key, JSON.stringify(marks)); } catch (e) { /* 存储异常时忽略 */ }
    }

    _restoreRoleMarks() {
        const key = this._roleMarksStorageKey();
        if (!key) return;
        if (!this._roleMarkCache) {
            try { this._roleMarkCache = JSON.parse(localStorage.getItem(key) || '{}'); }
            catch (e) { this._roleMarkCache = {}; }
        }
        const marks = this._roleMarkCache;
        if (!marks || typeof marks !== 'object') return;
        for (const p of this.players) {
            if (p && marks[String(p.id)] && !p.roleMark) {
                p.roleMark = marks[String(p.id)];
            }
        }
    }

    showEquipDetail(playerId, slot) {
        return this.ui.showEquipDetail(playerId, slot);
    }
    
    clearTip() {
        return this.ui.clearTip();
    }
    
    log(message, type = 'system', data = null) {
        const timestamp = Date.now();
        const logEntry = {
            timestamp,
            message,
            type,
            data
        };

        // Maintain gameLog array for data synchronization
        if (!this.gameLog) {
            this.gameLog = [];
        }
        this.gameLog.push(logEntry);

        const logContent = document.getElementById('log-content');
        const logModalContent = document.getElementById('log-modal-content');
        const logPreview = document.getElementById('log-preview');
        const entry = document.createElement('div');
        entry.className = `log-entry log-${type}`;

        const time = new Date(timestamp).toLocaleTimeString('zh-CN', { hour12: false });
        let icon = '';

        switch(type) {
            case 'battle': icon = '⚔️'; break;
            case 'skill': icon = '✨'; break;
            case 'card': icon = '🃏'; break;
            case 'system': icon = 'ℹ️'; break;
            case 'damage': icon = '💔'; break;
            case 'heal': icon = '❤️'; break;
        }

        entry.innerHTML = `<span class="log-time">[${time}]</span> ${icon} ${message}`;

        // 添加到主日志
        if (logContent) {
            if (logContent.firstChild) {
                logContent.insertBefore(entry.cloneNode(true), logContent.firstChild);
            } else {
                logContent.appendChild(entry.cloneNode(true));
            }

            while (logContent.children.length > 50) {
                logContent.removeChild(logContent.lastChild);
            }
        }

        // 添加到弹窗日志
        if (logModalContent) {
            const modalEntry = document.createElement('div');
            modalEntry.className = `log-entry log-${type}`;
            modalEntry.innerHTML = `<span class="log-time">[${time}]</span> ${icon} ${message}`;

            if (logModalContent.firstChild) {
                logModalContent.insertBefore(modalEntry, logModalContent.firstChild);
            } else {
                logModalContent.appendChild(modalEntry);
            }

            while (logModalContent.children.length > 200) {
                logModalContent.removeChild(logModalContent.lastChild);
            }
        }

        // 更新预览
        if (logPreview) {
            logPreview.textContent = message;
        }
    }

    syncNewLogEntriesOnly(serverGameLog) {
        if (!serverGameLog || !Array.isArray(serverGameLog)) return;

        if (!this.gameLog) {
            this.gameLog = [];
        }

        for (const entry of serverGameLog) {
            if (!entry || !entry.message) continue;

            const exists = this.gameLog.some(l => 
                (l.message === entry.message && Math.abs(l.timestamp - entry.timestamp) < 1000)
            );
            
            if (!exists) {
                this.gameLog.push(entry);
                this.updateLogUI(entry);
            }
        }
    }

    syncGameLogFromServer(serverGameLog) {
        if (!serverGameLog || !Array.isArray(serverGameLog)) return;

        if (!this.gameLog) {
            this.gameLog = [];
        }

        if (serverGameLog.length === 1) {
            const entry = serverGameLog[0];
            if (entry && entry.message) {
                const exists = this.gameLog.some(l => 
                    (l.message === entry.message && Math.abs(l.timestamp - entry.timestamp) < 1000)
                );
                
                if (!exists) {
                    this.gameLog.push(entry);
                    this.updateLogUI(entry);
                }
            }
            return;
        }

        // 多个日志条目：检查是否需要完全替换
        const serverLength = serverGameLog.length;
        const clientLength = this.gameLog.length;
        
        // 如果服务器日志明显更完整，或者本地日志为空，则完全替换
        if (serverLength > clientLength * 1.5 || clientLength === 0) {
            console.log(`[Game] Replacing local log (${clientLength}) with server log (${serverLength})`);
            
            // 清空本地日志UI
            const logContent = document.getElementById('log-content');
            const logModalContent = document.getElementById('log-modal-content');
            if (logContent) logContent.innerHTML = '';
            if (logModalContent) logModalContent.innerHTML = '';
            
            // 替换为服务器日志
            this.gameLog = [...serverGameLog];
            
            // 重新渲染所有日志
            for (const entry of this.gameLog) {
                this.updateLogUI(entry);
            }
            
            return;
        }

        // 否则只添加缺失的日志
        let newEntriesAdded = 0;
        for (const entry of serverGameLog) {
            if (!entry || !entry.message) continue;
            const exists = this.gameLog.some(l => 
                l.message === entry.message && Math.abs(l.timestamp - entry.timestamp) < 1000
            );
            if (!exists) {
                this.gameLog.push(entry);
                this.updateLogUI(entry);
                newEntriesAdded++;
            }
        }

        // Sort by timestamp to maintain order
        this.gameLog.sort((a, b) => a.timestamp - b.timestamp);

        if (newEntriesAdded > 0) {
            console.log(`[Game] Synced ${newEntriesAdded} new log entries from server`);
        }
    }

    updateLogUI(entry) {
        return this.ui.updateLogUI(entry);
    }

    clearGameLog() {
        this.gameLog = [];
        const logContent = document.getElementById('log-content');
        const logModalContent = document.getElementById('log-modal-content');
        if (logContent) logContent.innerHTML = '';
        if (logModalContent) logModalContent.innerHTML = '';
    }

    showLogModal() {
        return this.ui.showLogModal();
    }

    closeLogModal() {
        return this.ui.closeLogModal();
    }
    
    async askForPeach(savior, dyingPlayer) {
        const neededPeaches = 1 - dyingPlayer.hp;

        const jiushiSkill = this.skillManager.getPlayerSkill(savior, 'jiushi');
        const hasJiushi = savior === dyingPlayer && jiushiSkill && !savior.flipped;

        const response = await this.askForResponse(savior, 'tao', dyingPlayer.name, null, null, null, neededPeaches, hasJiushi);

        if (response.jiushi) {
            // 使用flip()方法翻面，以触发法恩等技能
            savior.flip();
            this.log(`${savior.name} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】`, 'skill');
            this.showSkillEffect(savior, '酒诗');

            const healed = await dyingPlayer.heal(1, savior);
            this.showHeal(dyingPlayer, healed);
            return true;
        }

        if (response.confirmed && response.card) {
            const jijiuSkill = this.skillManager.getPlayerSkill(savior, 'jijiu');
            const isNotPlayerTurn = this.players[this.currentPlayerIndex] !== savior;
            const isRedCardButNotTao = (typeof response.card.isRed === 'function' ? response.card.isRed() : response.card.suit?.color === 'red') && response.card.key !== 'tao';

            if (jijiuSkill && isNotPlayerTurn && isRedCardButNotTao) {
                this.log(`${savior.name} 发动【急救】，将【${response.card.getFullName()}】当作【桃】使用`, 'skill');
                this.showSkillEffect(savior, '急救');

                const originalKey = response.card.key;
                const originalName = response.card.name;
                const originalData = response.card.data;

                response.card.key = 'tao';
                response.card.name = '桃';
                response.card.data = { ...CARD_DATABASE['tao'] };

                await this.animateResponseCard(response.card, savior);
                await savior.useCard(response.card, dyingPlayer);

                response.card.key = originalKey;
                response.card.name = originalName;
                response.card.data = originalData;

                return true;
            }

            await this.animateResponseCard(response.card, savior);
            await savior.useCard(response.card, dyingPlayer);
            return true;
        }

        return false;
    }
    
    _formatResponseMessage(message) {
        return this.responseDialog._formatResponseMessage(message);
    }

    showResponseDialog(title, message, cards, timeout = (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30), hasJiushi = false, hasNiepan = false) {
        return this.responseDialog.showResponseDialog(title, message, cards, timeout, hasJiushi, hasNiepan);
    }

    selectResponseCard(cardEl, card) {
        return this.responseDialog.selectResponseCard(cardEl, card);
    }

    confirmResponse() {
        return this.responseDialog.confirmResponse();
    }

    cancelResponse() {
        return this.responseDialog.cancelResponse();
    }

    closeResponseDialog() {
        return this.responseDialog.closeResponseDialog();
    }

    showOnlineResponseDialog(options) {
        return this.responseDialog.showOnlineResponseDialog(options);
    }

    _getSkillName(skillId) {
        if (SKILL_DATABASE && SKILL_DATABASE[skillId] && SKILL_DATABASE[skillId].name) {
            return SKILL_DATABASE[skillId].name;
        }
        if (SKILL_DATABASE) {
            const found = Object.values(SKILL_DATABASE).find(s => s.id === skillId);
            if (found && found.name) return found.name;
        }
        const nameMap = {
            'wusheng': '武圣', 'longdan': '龙胆', 'qixi': '奇袭',
            'guose': '国色', 'lianhuan': '连环', 'luanji': '乱击',
            'zhangba': '丈八蛇矛', 'guanxing': '观星', 'luoyi': '裸衣',
            'lianying': '连营', 'biyue': '闭月', 'juece': '绝策',
            'guicai': '鬼才', 'tiandu': '天妒', 'guidao': '鬼道',
            'huangtian': '黄天', 'kongcheng': '空城', 'mengjin': '猛进',
            'yingzi': '英姿', 'rende': '仁德', 'jijiang': '激将',
            'jizhi': '集智', 'qingnang': '青囊', 'kurou': '苦肉',
            'tianyi': '天义', 'jieyin': '结姻', 'dingpin': '定品',
            'beige': '悲歌', 'fanjian': '反间', 'zhiheng': '制衡',
            'wuxie': '无懈可击', 'tuxi': '突袭', 'yiji': '遗计',
            'ganglie': '刚烈', 'fankui': '反馈', 'guicai_fate': '鬼才',
            'leiji': '雷击', 'huangtian_leader': '黄天',
            'jianxiong': '奸雄', 'hujia': '护驾', 'badao': '霸刀',
            'wushuang': '无双', 'lvbu_skill': '无双',
            'fangzhu': '放逐', 'shensu': '神速', 'qingcheng': '倾城',
            'qianxun': '谦逊', 'lianying_huo': '连营',
            'guhuo': '蛊惑', 'jijiu': '急救', 'jiushi': '酒诗',
            'luanwu': '乱武', 'weimu': '帷幕', 'shuangxiong': '双雄',
            'qianxi': '潜袭', 'mashu': '马术',
            'xiaoji': '枭姬', 'jingce': '精策', 'faen': '法恩',
            'niepan': '涅槃', 'wansha': '完杀', 'mieji': '灭计',
            'fencheng': '焚城', 'paoxiao': '咆哮', 'songwei': '颂威',
            'zhuque': '朱雀羽扇', 'zhangba': '丈八蛇矛', 'fangtian': '方天画戟',
            'luoying': '落英', 'duanchang': '断肠', 'hangshang': '行殇',
            'liuli': '流离', 'keji': '克己', 'tieji': '铁骑',
            'qicai': '奇才', 'jiuyuan': '救援', 'lijian': '离间'
        };
        return nameMap[skillId] || skillId;
    }

    _getSuitIcon(suitName) {
        const suitIconMap = {
            'spade': '♠', 'heart': '♥', 'club': '♣', 'diamond': '♦',
            '♠': '♠', '♥': '♥', '♣': '♣', '♦': '♦'
        };
        return suitIconMap[suitName] || suitName || '';
    }

    _getCardName(cardKey) {
        const nameMap = {
            'sha': '杀', 'shan': '闪', 'tao': '桃',
            'guohe': '过河拆桥', 'lebusishu': '乐不思蜀',
            'tiesuo': '铁索连环', 'wanjian': '万箭齐发'
        };
        return nameMap[cardKey] || cardKey;
    }
    
    async handleRemoteCardPlayed(data) {
        console.log('[Game] Remote card played:', data);
        const { playerId, card, targets, gameState, useAs, convertedBy, effectiveCardName, reason, actionType } = data;

        const player = this.players.find(p => p && p.id === playerId);
        if (!player) return;

        const effectiveKey = useAs || card?.key;
        const cardName = effectiveCardName || card?.name || '未知';
        const isEquip = card?.type === 'equip' && !useAs;
        const isTrick = !useAs && (card?.type === 'trick' || ['guohe', 'shunshou', 'juedou', 'wuzhong', 'huogong', 'jiedao', 'tiesuo', 'nanman', 'wanjian', 'taoyuan', 'wugu'].includes(effectiveKey)) && !isEquip;
        const targetIds = targets || [];
        const targetPlayers = isEquip ? [] : targetIds.map(tid => this.players.find(p => p && p.id === tid)).filter(p => p);

        const isResponsePlay = reason === 'play';
        // 重铸不视为使用或打出该牌，跳过原卡牌语音和使用动画
        const isRecast = actionType === 'recast';

        if (playerId !== this.localPlayerId) {
            if (!isResponsePlay && !isRecast && card && typeof soundManager !== 'undefined') {
                if (effectiveKey === 'sha') {
                    soundManager.playSha();
                } else if (effectiveKey === 'shan') {
                    soundManager.playShan();
                } else if (effectiveKey === 'tao') {
                    soundManager.playTao();
                } else if (effectiveKey === 'wuxie') {
                    soundManager.playTrick();
                } else if (isTrick) {
                    soundManager.playTrick();
                } else if (isEquip) {
                    soundManager.playEquip();
                } else {
                    soundManager.playCardUse();
                }
                if (['sha', 'shan', 'juedou', 'wanjian', 'nanman', 'shunshou', 'guohe', 'wuzhong', 'taoyuan', 'wugu', 'tiesuo', 'wuxie', 'lebusishu', 'bingliang', 'huogong', 'huosha', 'leisha', 'bing_sha'].includes(effectiveKey)) {
                    soundManager.playCardVoice(effectiveKey);
                }
            }

            if (!isResponsePlay && !isRecast && !isEquip) {
                const playerEl = this.getPlayerElement(player);
                if (playerEl && card) {
                    let animCard = card;
                    if (useAs) {
                        const convertedType = ['sha', 'shan', 'tao', 'jiu', 'huosha', 'leisha', 'bing_sha'].includes(effectiveKey) ? 'basic' : 'trick';
                        animCard = { ...card, key: effectiveKey, name: cardName, type: convertedType };
                    }
                    const enrichedCard = this._enrichCardForAnimation(animCard);
                    // 卡牌可通过 effectAnimation 声明自己的效果动画（如铁索连环），
                    // 走统一的卡牌动画入口，而不是武将技能头像动画。
                    const effectAnimation = (animCard.data && animCard.data.effectAnimation)
                        || (typeof CARD_DATABASE !== 'undefined' && CARD_DATABASE[effectiveKey] && CARD_DATABASE[effectiveKey].effectAnimation);
                    if (effectAnimation) {
                        await this.showCardEffect(player, enrichedCard, { targets: targetPlayers });
                    } else {
                        const duration = isTrick ? 1200 : 800;
                        await this.animateCardFly(enrichedCard, playerEl, null, duration, targetPlayers, player);
                    }
                }
            }
        }

        // 本地玩家自己的卡牌使用：服务端回放时上面分支不走（避免重复飞牌），
        // 但声明了卡牌效果动画的牌（如铁索连环）仍应展示卡牌动画，保证本地也有反馈。
        if (playerId === this.localPlayerId && !isResponsePlay && !isRecast && !isEquip && card) {
            const effectAnimation = (card.data && card.data.effectAnimation)
                || (typeof CARD_DATABASE !== 'undefined' && CARD_DATABASE[effectiveKey] && CARD_DATABASE[effectiveKey].effectAnimation);
            if (effectAnimation) {
                const animCard = useAs
                    ? { ...card, key: effectiveKey, name: cardName, type: 'trick' }
                    : card;
                await this.showCardEffect(player, this._enrichCardForAnimation(animCard), { targets: targetPlayers });
            }
        }

        if (this._recentlyPlayedCards) {
            this._recentlyPlayedCards.set(card?.id || data.cardId, Date.now());
        }
        
        if (this.isOnlineMode) {
            if (gameState) {
                if (gameState.deckCount !== undefined) {
                    this.deckCount = gameState.deckCount;
                    if (this.deck) this.deck.deckCount = gameState.deckCount;
                }
                if (gameState.discardCount !== undefined) {
                    this.discardCount = gameState.discardCount;
                    if (this.deck) this.deck.discardCount = gameState.discardCount;
                }
            }
        } else {
            if (gameState && gameState.discardCount !== undefined && this.deck) {
                this.deck.discardCount = gameState.discardCount;
            }
            if (card && this.deck && this.deck.discardPile && card.type !== 'equip') {
                this.deck.discardPile.push(card);
            }
        }
        
        this.updateUI();
    }
    
    handleRemoteShaDodged(data) {
        console.log('[Game] Remote sha dodged:', data);
        const { attackerId, targetId, card } = data;
        
        const target = this.players.find(p => p && p.id === targetId);
        const attacker = this.players.find(p => p && p.id === attackerId);
        
        if (target) {
            const shanCard = card || { key: 'shan', name: '闪', suit: {name:'♦',symbol:'♦',color:'red'}, rank: '7', type: 'basic' };
        }
        
        this.updateUI();
    }
    
    async handleRemoteEquipEffect(data) {
        console.log('[Game] Remote equip effect:', data);
        const { playerId, equip, message } = data;

        const player = this.players.find(p => p && p.id === playerId);
        if (player && equip) {
            await this.showSkillEffect(player, equip, { equipKey: equip });
        }

        this.updateUI();
    }

    handleRemoteCardUse(data) {
        console.log('[Game] Remote card use:', data);
        const { playerId, card, targets, result } = data;
        
        const player = this.players.find(p => p && p.id === playerId);
        if (!player) return;
        
        const targetIds = targets || [];
        const cardId = card?.id || data.cardId;
        
        if (this._recentlyPlayedCards && cardId) {
            this._recentlyPlayedCards.set(cardId, Date.now());
        }
        
        this.updateUI();
    }

    handleRemotePlayerDying(data) {
        console.log('[Game] Remote player dying:', data);
        const { playerId } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player) {
            if (typeof soundManager !== 'undefined' && soundManager.playDying) {
                soundManager.playDying();
            }
        }
        this.updateUI();
    }

    clearRevealHeroPrompt() {
        if (this._revealHeroPromptTimer) {
            clearTimeout(this._revealHeroPromptTimer);
            this._revealHeroPromptTimer = null;
        }
        if (typeof document !== 'undefined') {
            document.querySelectorAll('.reveal-hero-overlay').forEach(overlay => overlay.remove());
        }
    }

    handleRevealHeroPrompt(data) {
        console.log('[Game] Reveal hero prompt received:', data);
        const { playerId, hiddenHeroes, timing } = data;

        if (playerId !== this.localPlayerId) return;

        this.clearRevealHeroPrompt();

        const timingLabel = timing === 'dying_start' ? '濒死阶段开始' : '濒死阶段结束';

        const overlay = document.createElement('div');
        overlay.className = 'reveal-hero-overlay';
        overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);z-index:10000;display:flex;align-items:center;justify-content:center;';

        const dialog = document.createElement('div');
        dialog.style.cssText = 'background:#2a1a0a;border:2px solid #c8a84e;border-radius:12px;padding:24px;min-width:320px;max-width:480px;text-align:center;color:#e8d5a3;font-family:"Microsoft YaHei",sans-serif;';

        let heroButtonsHtml = '';
        for (const hero of hiddenHeroes) {
            const slotLabel = hero.slot === 'primary' ? '主将' : '副将';
            heroButtonsHtml += `
                <button class="reveal-hero-choice-btn" data-hero-slot="${hero.slot}" style="display:block;width:100%;padding:12px 16px;margin:8px 0;background:linear-gradient(135deg,#4a3520,#6b4c2a);border:1px solid #c8a84e;border-radius:8px;color:#e8d5a3;font-size:16px;cursor:pointer;transition:all 0.2s;">
                    亮出${slotLabel}：${hero.name}
                </button>
            `;
        }

        dialog.innerHTML = `
            <div style="font-size:18px;font-weight:bold;margin-bottom:16px;color:#ffd700;">${timingLabel} - 选择亮将</div>
            <div style="font-size:14px;margin-bottom:16px;color:#b8a070;">你处于濒死状态，可以选择亮出一个暗将</div>
            <div id="reveal-hero-choices">${heroButtonsHtml}</div>
            <button id="reveal-hero-skip-btn" style="display:block;width:100%;padding:10px 16px;margin:12px 0 0;background:linear-gradient(135deg,#333,#555);border:1px solid #666;border-radius:8px;color:#999;font-size:14px;cursor:pointer;transition:all 0.2s;">
                不亮将
            </button>
        `;

        overlay.appendChild(dialog);
        document.body.appendChild(overlay);

        const revealTimeout = data.interactionId ? null : setTimeout(() => {
            if (!document.body.contains(overlay)) return;
            if (data.interactionId &&
                !this.networkAdapter?.isInteractionActive(data.interactionId, 'reveal_hero')) {
                this.clearRevealHeroPrompt();
                return;
            }
            console.log('[Game] Reveal hero prompt timed out');
            if (this.networkAdapter) {
                this.networkAdapter.sendResponse('timeout', null, { responseType: 'reveal_hero' });
            }
            this.clearRevealHeroPrompt();
        }, (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.HERO_SELECT : 30000));
        this._revealHeroPromptTimer = revealTimeout;

        const choiceBtns = dialog.querySelectorAll('.reveal-hero-choice-btn');
        choiceBtns.forEach(btn => {
            btn.addEventListener('mouseenter', () => {
                btn.style.background = 'linear-gradient(135deg,#6b4c2a,#8b6c3a)';
                btn.style.transform = 'scale(1.02)';
            });
            btn.addEventListener('mouseleave', () => {
                btn.style.background = 'linear-gradient(135deg,#4a3520,#6b4c2a)';
                btn.style.transform = 'scale(1)';
            });
            btn.addEventListener('click', () => {
                const heroSlot = btn.dataset.heroSlot;
                console.log(`[Game] Player chose to reveal hero slot: ${heroSlot}`);
                clearTimeout(revealTimeout);
                if (this.networkAdapter) {
                    this.networkAdapter.sendRevealHero(heroSlot);
                }
                this.clearRevealHeroPrompt();
            });
        });

        const skipBtn = dialog.querySelector('#reveal-hero-skip-btn');
        skipBtn.addEventListener('click', () => {
            console.log('[Game] Player chose to skip reveal hero');
            clearTimeout(revealTimeout);
            if (this.networkAdapter) {
                this.networkAdapter.sendResponse('pass', null, { responseType: 'reveal_hero' });
            }
            this.clearRevealHeroPrompt();
        });
    }

    async handleHeroRevealed(data) {
        console.log('[Game] Hero revealed:', data);
        const { playerId, heroKey, slot, heroName, isFirstReveal, reason } = data;

        const player = this.players.find(p => p && p.id === playerId);
        if (player) {
            const isAnMode = player.isDualHeroMode && player.dualHeroSubMode === 'an';
            const logDisplayName = isAnMode
                ? (player.customName || '玩家')
                : player.name;
            const slotLabel = slot === 'primary' ? '主将' : '副将';
            this.log(`${logDisplayName} 亮出${slotLabel}：${heroName}`, 'skill');

            if (player.isDualHeroMode && player.dualHeroSubMode === 'an') {
                const heroSlot = slot === 'primary' ? HERO_SLOT.PRIMARY : HERO_SLOT.SECONDARY;
                const heroInfo = player.heroes.find(h => h.slot === heroSlot);

                // 修复（2026-07-21）：删除客户端 SWAP 兜底死代码
                //   根因：syncPlayersFromState 已用 heroKeys 重建 heroes 数组为新顺序，
                //   heroInfo.key === heroKey 永远成立，兜底 SWAP 永不触发。
                //   且客户端无 _hasSwappedHeroes 字段，条件与服务端不一致。
                //   SWAP 完全归服务端职责（revealHeroForPlayer），客户端不应重复实现。
                //   符合"责权明确"硬约束 + "死代码直接删不修"客户端修复原则。

                if (heroInfo && heroInfo.status === HERO_STATUS.HIDDEN) {
                    if (heroInfo.data) {
                        player.revealHero(heroSlot, this);
                    } else {
                        heroInfo.status = HERO_STATUS.REVEALED;
                        heroInfo.key = heroKey;
                        const heroData = HERO_DATABASE[heroKey];
                        if (heroData) {
                            heroInfo.data = heroData;
                        }
                        const statusInfo = player.heroStatuses.find(s => s.key === heroKey);
                        if (statusInfo) {
                            statusInfo.status = HERO_STATUS.REVEALED;
                        } else {
                            player.heroStatuses.push({ key: heroKey, status: HERO_STATUS.REVEALED });
                        }
                        player.skills.forEach(s => {
                            if (s.heroKey === heroKey || s.slot === heroSlot) {
                                s.hidden = false;
                            }
                        });
                        if (heroData) {
                            if (slot === 'primary') {
                                player.hero = heroData;
                                player.heroData = heroData;
                                player.heroKey = heroKey;
                                player.faction = heroData.faction;
                                player.gender = heroData.gender;
                                const secondaryHero = player.getSecondaryHero();
                                player.heroDisplayName = `${heroData.name}/${secondaryHero && secondaryHero.data ? secondaryHero.data.name : '???'}`;
                                let newMaxHp = heroData.hp;
                                if (player.role === 'lord') newMaxHp += 1;
                                const hpIncrease = newMaxHp - player.maxHp;
                                player.maxHp = newMaxHp;
                                if (hpIncrease > 0) {
                                    player.hp += hpIncrease;
                                } else {
                                    player.hp = Math.min(player.hp, player.maxHp);
                                }
                            } else {
                                const primaryHero = player.getPrimaryHero();
                                if (primaryHero && primaryHero.data) {
                                    let newMaxHp = primaryHero.data.hp + heroData.hp - 2;
                                    if (player.role === 'lord') newMaxHp += 1;
                                    const hpIncrease = newMaxHp - player.maxHp;
                                    player.maxHp = newMaxHp;
                                    if (hpIncrease > 0) {
                                        player.hp += hpIncrease;
                                    } else {
                                        player.hp = Math.min(player.hp, player.maxHp);
                                    }
                                    player.heroDisplayName = `${primaryHero.data.name}/${heroData.name}`;
                                }
                            }
                        }
                    }
                }
                // 播放亮将动画（await 确保动画播放期间不进行后续动作）
                // 当 HERO_DATABASE 未命中导致 heroInfo.data 缺失时，用服务端传来的 heroName 构造 fallback
                const heroDataForAnim = heroInfo.data || (heroName ? { name: heroName, id: heroKey } : null);
                if (heroDataForAnim) {
                    this.showSkillEffect(player, '登场', { heroKey: heroInfo.key });
                    try {
                        await this.playRevealHeroAnimation(player, heroDataForAnim, slot === 'primary' ? 'primary' : 'secondary');
                    } catch (err) {
                        console.warn('[Game] 亮将动画播放失败:', err);
                    }
                }
            } else if (player.isDualHeroMode) {
                const heroSlot = slot === 'primary' ? HERO_SLOT.PRIMARY : HERO_SLOT.SECONDARY;
                const heroInfo = player.heroes.find(h => h.slot === heroSlot);
                if (heroInfo && heroInfo.status === HERO_STATUS.HIDDEN) {
                    player.revealHero(heroSlot, this);
                }
                const heroDataForAnim = (heroInfo && heroInfo.data) || (heroName ? { name: heroName, id: heroKey } : null);
                if (heroDataForAnim) {
                    this.showSkillEffect(player, '登场', { heroKey: heroInfo.key });
                    try {
                        await this.playRevealHeroAnimation(player, heroDataForAnim, slot === 'primary' ? 'primary' : 'secondary');
                    } catch (err) {
                        console.warn('[Game] 亮将动画播放失败:', err);
                    }
                }
            }
        }

        if (isFirstReveal && reason !== 'death_auto') {
            const logDisplayName2 = (player && player.isDualHeroMode && player.dualHeroSubMode === 'an')
                ? (player.customName || '玩家')
                : (player ? player.name : '玩家');
            this.log(`${logDisplayName2} 首次亮将，摸3张牌${Utils.formatStateChange(player, { handBefore: player.hand.length })}`, 'skill');
        }

        this._forceRefreshAllPlayerPanels();
        this.updateUI();
    }

    handleTeamsAssigned(data) {
        console.log('[Game] Teams assigned:', data);
        const { teams } = data;

        if (teams && Array.isArray(teams)) {
            for (const teamInfo of teams) {
                const player = this.players.find(p => p && p.id === teamInfo.playerId);
                if (player) {
                    player.team = teamInfo.team;
                    if (teamInfo.team === 'blue') {
                        player.role = 'loyalist';
                    } else if (teamInfo.team === 'red') {
                        player.role = 'rebel';
                    }
                }
            }
        }

        this.log('暗双将模式：势力已明朗，动态分队完成', 'system');
        this._forceRefreshAllPlayerPanels();
        this.updateUI();

        // 2V2 暗双将：动态分队结果广播后播放组队动画
        const teamFormation = this.getTeamFormationTeams();
        if (teamFormation.blue.length && teamFormation.red.length) {
            this.playTeamFormationAnimation(teamFormation);
        }
    }

    _forceRefreshAllPlayerPanels() {
        if (this.networkAdapter && this.networkAdapter._forceRefreshAllPlayerPanels) {
            this.networkAdapter._forceRefreshAllPlayerPanels();
        }
    }

    async handleRemoteEquipChange(data) {
        console.log('[Game] Remote equip change:', data);
        const { playerId, slot, card } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player && card) {
            
            const playerEl = this.getPlayerElement(player);
            if (playerEl && card) {
                await this.animateCardFlyFromTo(card, playerEl, playerEl, 900);
            }
        }
        this.updateUI();
    }

    async handleRemoteCardStolen(data) {
        console.log('[Game] Remote card stolen:', data);
        const { sourceId, targetId, cardId, card, zone } = data;
        const sourcePlayer = this.players.find(p => p && p.id === sourceId);
        const targetPlayer = this.players.find(p => p && p.id === targetId);
        
        if (sourcePlayer && targetPlayer) {
            if (zone === 'hand') {
                this.log(`【${sourcePlayer.name}】从【${targetPlayer.name}】处获得了手牌${Utils.formatStateChange(sourcePlayer, { handBefore: sourcePlayer.hand.length })}${Utils.formatStateChange(targetPlayer, { handBefore: targetPlayer.hand.length })}`, 'card');
                await this.animateCardTransferFaceDown(card, targetPlayer, sourcePlayer);
            } else if (card) {
                const zoneName = zone === 'equip' ? '装备' : '判定区的牌';
                this.log(`【${sourcePlayer.name}】从【${targetPlayer.name}】处获得了${zoneName}`, 'card');
                await this.animateCardFlyFromTo(this._enrichCardForAnimation(card), this.getPlayerElement(targetPlayer), this.getPlayerElement(sourcePlayer), 800);
            }
        }
        this.updateUI();
    }

    async handleRemoteCardRemoved(data) {
        console.log('[Game] Remote card removed:', data);
        const { targetId, cardId, card, zone } = data;
        const player = this.players.find(p => p && p.id === targetId);
        
        if (player) {
            const zoneName = zone === 'hand' ? '手牌' : (zone === 'equip' ? '装备' : '牌');
            this.log(`【${player.name}】失去了一张${zoneName}`, 'system');
            
            const playerEl = this.getPlayerElement(player);
            if (playerEl && card) {
                if (zone === 'hand') {
                    await this.animateDiscardCardFaceDown(card, playerEl, 800);
                } else {
                    await this.animateDiscardCard(this._enrichCardForAnimation(card), playerEl, 800);
                }
            }
        }
        this.updateUI();
    }

    async handleRemoteCardShown(data) {
        console.log('[Game] Remote card shown:', data);
        const { playerId, targetId, card, cards, suit, suitIcon, suitNameCN, message, reason, context } = data;
        
        const sourcePlayer = this.players.find(p => p && p.id === playerId);
        if (sourcePlayer) {
            const revealCards = (cards && cards.length > 0) ? cards : (card ? [card] : []);
            const enrichedCards = revealCards.map(c => this._enrichCardForAnimation(c)).filter(c => c);
            
            if (enrichedCards.length > 0) {
                const playerEl = this.getPlayerElement(sourcePlayer);
                if (playerEl && enrichedCards[0]) {
                    await this.animateResponseCard(enrichedCards[0], sourcePlayer);
                }
                
                const cardSuitIcon = suitIcon || this._getSuitIcon(typeof enrichedCards[0].suit === 'object' ? enrichedCards[0].suit.name : enrichedCards[0].suit);
                const cardRank = enrichedCards[0].rank || '';
                const cardName = enrichedCards[0].name || '';
                this.log(message || `${sourcePlayer.name} 展示了${cardSuitIcon}${cardRank}【${cardName}】`, 'card');
                this.showTip(`${sourcePlayer.name} 展示了${cardSuitIcon}${cardRank}【${cardName}】`);
                
                await this.showRevealCardDialog({
                    player: sourcePlayer,
                    cards: enrichedCards,
                    context: context || reason || '',
                    autoCloseMs: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY) || 2500,
                    showConfirmButton: false
                });
            }
        }
        this.updateUI();
    }

    async handleRemoteChainBind(data) {
        console.log('[Game] Remote chain bind:', data);
        const { playerId } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player) {
            // 修复：字段名应为 chained（Player.js:36 初始化 this.chained = false）
            // 原 isChained 是 typo，chainIndicator / 横置传导判定都读 chained
            player.chained = true;
            // 横置状态动画由 chain_bind 事件统一负责；"铁索连环"的卡牌使用动画已在
            // card_played（cards.effectAnimation='chain'）中统一播放，这里不再重复。
            if (this.playChainBindAnimation) {
                await this.playChainBindAnimation(player);
            }
        }
        this.updateUI();
    }

    async handleRemoteChainUnbind(data) {
        console.log('[Game] Remote chain unbind:', data);
        const { playerId } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player) {
            player.chained = false;
            // 修复（2026-07-26 联机动画方向错误）：补齐 unbind 动画播放
            if (this.playChainUnbindAnimation) {
                await this.playChainUnbindAnimation(player);
            }
        }
        this.updateUI();
    }

    async handleRemoteLoseHp(data) {
        console.log('[Game] Remote lose hp:', data);
        const { playerId, amount } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player && playerId !== this.localPlayerId) {
            await this.showDamage(player, amount, 'magic');
            if (typeof soundManager !== 'undefined') {
                soundManager.playLoseHp();
            }
        }
        this.updateUI();
    }

    async handleRemoteMaxHpChange(data) {
        console.log('[Game] Remote max hp change:', data);
        const { playerId, maxHp, hp, reason, sourceId } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (!player) return;

        const oldMaxHp = player.maxHp;
        player.maxHp = maxHp;
        if (hp !== undefined) {
            player.hp = hp;
        } else if (player.hp > player.maxHp) {
            player.hp = player.maxHp;
        }

        if (maxHp < oldMaxHp) {
            const source = sourceId ? this.players.find(p => p && p.id === sourceId) : null;
            const sourceName = source ? source.name : '未知';
            this.log(`${player.name} 体力上限减少至 ${maxHp}（来源：${sourceName}）`, 'skill');
            if (playerId !== this.localPlayerId) {
                await this.showSkillEffect(player, '体力上限', { direction: 'down' });
            }
        } else if (maxHp > oldMaxHp) {
            this.log(`${player.name} 体力上限增加至 ${maxHp}`, 'skill');
        }

        this.updateUI();
    }

    handleRemoteWuguReveal(data) {
        console.log('[Game] Remote wugu reveal:', data);
        const { cards, selectingOrder } = data;
        if (cards && cards.length > 0) {
            this.log(`【五谷丰登】展示了 ${cards.length} 张牌`, 'card');
            this.showCardDisplay({
                cards,
                title: '五谷丰登',
                cardOwners: {},
                currentPlayerId: selectingOrder && selectingOrder.length > 0 ? selectingOrder[0] : null,
                isMyTurn: false,
                mode: 'select'
            });
        }
        this.updateUI();
    }

    handleRemoteWuguSelecting(data) {
        console.log('[Game] Remote wugu selecting:', data);
        const { playerId, cardOwners } = data;
        const player = this.players.find(p => p && p.id === playerId);
        this.updateCardDisplay({
            cardOwners: cardOwners || {},
            currentPlayerId: playerId,
            isMyTurn: false,
            statusMessage: player ? `等待 ${player.name} 选择...` : '等待其他玩家选择...'
        });
        this.updateUI();
    }

    async handleRemoteWuguSelected(data) {
        console.log('[Game] Remote wugu selected:', data);
        const { playerId, cardId, card, cardOwners, autoAssigned } = data;

        const player = this.players.find(p => p && p.id === playerId);
        if (player && card) {
            if (autoAssigned) {
                this.log(`${player.name} 超时未选择，自动获得【${card.name}】${Utils.formatStateChange(player, { handBefore: player.hand.length })}`, 'system');
            } else {
                this.log(`${player.name} 选择了【${card.name}】${Utils.formatStateChange(player, { handBefore: player.hand.length })}`, 'system');
            }

            if (this.animateCardFly) {
                const playerEl = this.getPlayerElement(player);
                if (playerEl) {
                    await this.animateCardFly(card, null, playerEl, 800);
                }
            }
        }

        if (cardOwners) {
            this.updateCardDisplay({
                cardOwners,
                autoAssignedPlayerId: autoAssigned ? playerId : null,
                statusMessage: player && card ? `${player.name} ${autoAssigned ? '超时自动获得' : '选择了'} 【${card.name}】` : null
            });
        }

        this.updateUI();
    }

    handleRemoteWuguComplete(data) {
        console.log('[Game] Remote wugu complete:', data);
        this.closeCardDisplay();
        this.updateUI();
    }

    async handleRemoteJudgeRetouch(data) {
        console.log('[Game] Remote judge retouch:', data);
        const { playerId, originalCard, newCard } = data;
        const player = this.players.find(p => p && p.id === playerId);
        
        if (player && newCard) {
            const enrichedNewCard = this._enrichCardForAnimation(newCard);
            const playerEl = this.getPlayerElement(player);
            if (playerEl) {
                await this.animateResponseCard(enrichedNewCard, player);
            }
            
            const originalSuitName = originalCard ? (typeof originalCard.suit === 'object' ? originalCard.suit.name : originalCard.suit) : '';
            const originalRank = originalCard ? originalCard.rank : '';
            const originalName = originalCard ? originalCard.name : '';
            const newSuitName = typeof newCard.suit === 'object' ? newCard.suit.name : newCard.suit;
            const newRank = newCard.rank || '';
            const newName = newCard.name || '';
            
            const originalSuitIcon = this._getSuitIcon(originalSuitName);
            const newSuitIcon = this._getSuitIcon(newSuitName);
            
            this.log(`${player.name} 将判定牌从 ${originalSuitIcon}${originalRank}【${originalName}】替换为 ${newSuitIcon}${newRank}【${newName}】`, 'skill');
            this.showTip(`${player.name} 将判定牌替换为 ${newSuitIcon}${newRank}【${newName}】`);
        }
        
        this.updateUI();
    }

    handleRemotePlayerFlip(data) {
        console.log('[Game] Remote player flip:', data);
        const { playerId, flipped, skipped } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player) {
            if (flipped !== undefined) {
                player.flipped = flipped;
            }
            this.showSkillEffect(player, '翻面', { skipAnimation: true });
        }
        this.updateUI();
    }

    async handleRemoteJiuUsed(data) {
        // 酒诗主动使用：服务端 emit jiu_used，客户端同步喝酒效果
        const { playerId, fromSkill } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player) {
            player.jiuActive = true;
            player.jiuUsedInPhase = player.currentPhase;
            if (fromSkill === 'jiushi') {
                this.log(`${player.name} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】`, 'skill');
                await this.showSkillEffect(player, '酒诗');
            }
        }
        this.updateUI();
    }

    handleRemoteTianyiWin(data) {
        const { playerId, targetId } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (!player) return;
        const currentPlayer = this.players[this.currentPlayerIndex];
        if (player.id !== currentPlayer.id || this.phase !== 'play') {
            return;
        }
        // 修复（2026-07-14）：天义状态迁移到 markers.tianyi 命名空间（与服务端对齐）
        if (!player.markers) player.markers = {};
        player.markers.tianyi = { won: true };
        this.showSkillEffect(player, '天义', { skipAnimation: true });
        this.log(`${player.name} 天义拼点获胜！本回合可以继续出杀`, 'skill');
    }

    handleRemoteTianyiLose(data) {
        const { playerId, targetId } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (!player) return;
        const currentPlayer = this.players[this.currentPlayerIndex];
        if (player.id !== currentPlayer.id || this.phase !== 'play') {
            return;
        }
        if (!player.markers) player.markers = {};
        player.markers.tianyi = { shaDisabled: true };
        this.showSkillEffect(player, '天义', { skipAnimation: true });
        this.log(`${player.name} 天义拼点失败！本回合不能使用杀`, 'skill');
    }

    openCardSelectDialog(title, message, cards, hiddenCards = [], callback) {
        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('card-select-dialog');
        const titleEl = document.getElementById('card-select-title');
        const messageEl = document.getElementById('card-select-message');
        const cardsContainer = document.getElementById('card-select-cards');
        const confirmBtn = document.getElementById('card-select-confirm');
        const cancelBtn = document.getElementById('card-select-cancel');

        // Defensive: if static dialog was removed from DOM, recreate it
        if (!dialog || !titleEl || !messageEl || !cardsContainer || !confirmBtn || !cancelBtn) {
            console.warn('[Game] card-select-dialog elements missing in openCardSelectDialog, recreating...');
            this._ensureCardSelectDialogExists();
            return this.openCardSelectDialog(title, message, cards, hiddenCards, callback);
        }

        titleEl.textContent = title;
        messageEl.textContent = message;
        
        cardsContainer.innerHTML = '';
        this.cardSelectSelectedCard = null;
        this.cardSelectCallback = callback;
        
        confirmBtn.onclick = () => {
            if (!this.cardSelectSelectedCard) {
                this.showTip('请先选择一张卡牌！');
                return;
            }
            
            const cb = this.cardSelectCallback;
            const selectedCard = this.cardSelectSelectedCard;
            this.closeCardSelectDialog();
            
            if (cb) {
                cb({ confirmed: true, card: selectedCard });
            }
        };
        
        cancelBtn.onclick = () => {
            const cb = this.cardSelectCallback;
            this.closeCardSelectDialog();
            
            if (cb) {
                cb({ confirmed: false, card: null });
            }
        };
        
        cards.forEach(card => {
            const cardEl = document.createElement('div');
            
            const isHidden = hiddenCards.includes(card);
            
            if (isHidden) {
                cardEl.className = 'response-card-option';
                cardEl.style.padding = '0';
                cardEl.style.overflow = 'hidden';
                cardEl.innerHTML = this.renderCardBack();
            } else {
                cardEl.className = 'response-card-option';
                
                cardEl.innerHTML = this.renderCardFront(card);
            }
            
            cardEl.onclick = () => {
                cardsContainer.querySelectorAll('.response-card-option').forEach(el => {
                    el.classList.remove('selected');
                });
                cardEl.classList.add('selected');
                this.cardSelectSelectedCard = card;
            };
            
            cardsContainer.appendChild(cardEl);
        });
        
        overlay.classList.remove('hidden');
        overlay.style.display = '';
        dialog.classList.remove('hidden');
        dialog.style.display = '';
        
        console.log(`[openCardSelectDialog] dialog shown, title=${title}, message=${message}, cards=${cards.length}, overlay hidden=${overlay.classList.contains('hidden')}, dialog hidden=${dialog.classList.contains('hidden')}`);
    }

    openWuguCardSelectDialog(title, message, allCards, disabledCards = [], callback) {
        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('card-select-dialog');
        const titleEl = document.getElementById('card-select-title');
        const messageEl = document.getElementById('card-select-message');
        const cardsContainer = document.getElementById('card-select-cards');
        const confirmBtn = document.getElementById('card-select-confirm');
        const cancelBtn = document.getElementById('card-select-cancel');

        titleEl.textContent = title;
        messageEl.textContent = message;

        cardsContainer.innerHTML = '';
        this.cardSelectSelectedCard = null;
        this.cardSelectCallback = callback;

        confirmBtn.onclick = () => {
            if (!this.cardSelectSelectedCard) {
                this.showTip('请先选择一张卡牌！');
                return;
            }

            const cb = this.cardSelectCallback;
            const selectedCard = this.cardSelectSelectedCard;
            this.closeCardSelectDialog();

            if (cb) {
                cb({ confirmed: true, card: selectedCard });
            }
        };

        cancelBtn.onclick = () => {
            const cb = this.cardSelectCallback;
            this.closeCardSelectDialog();

            if (cb) {
                cb({ confirmed: false, card: null });
            }
        };

        // 过滤掉已禁用的卡牌，只显示可选的卡牌
        const availableCards = allCards.filter(card => !disabledCards.includes(card));

        availableCards.forEach(card => {
            const cardEl = document.createElement('div');

            let typeClass = '';
            // 不根据卡牌类型添加类名，保持所有卡牌外观一致
            cardEl.className = `response-card-option`;

            cardEl.innerHTML = this.renderCardFront(card);

            cardEl.onclick = () => {
                cardsContainer.querySelectorAll('.response-card-option').forEach(el => {
                    el.classList.remove('selected');
                });
                cardEl.classList.add('selected');
                this.cardSelectSelectedCard = card;
            };

            cardsContainer.appendChild(cardEl);
        });

        overlay.classList.remove('hidden');
        overlay.style.display = '';
        dialog.classList.remove('hidden');
        dialog.style.display = '';
    }

    async askForResponse(player, responseType, reason, sourcePlayer = null, sourceCard = null, customMessage = null, neededPeaches = 0, hasJiushi = false, skipBagua = false) {
        return this.responseDialog.askForResponse(player, responseType, reason, sourcePlayer, sourceCard, customMessage, neededPeaches, hasJiushi, skipBagua);
    }
    
    async checkLordSkill(player, responseType, reason, sourcePlayer) {
        if (player.role !== 'lord') {
            return null;
        }
        
        if (responseType === 'sha') {
            const jijiangSkill = player.skills.find(s => s.name === '激将' && s.isLordSkill);
            if (jijiangSkill) {
                const helperPlayers = this.players.filter(p => 
                    p !== player && 
                    p.hp > 0 && 
                    p.heroData && 
                    p.heroData.faction === 'shu'
                );
                
                if (helperPlayers.length === 0) {
                    return null;
                }
                
                let useJijiang = false;
                if (!player.isAI) {
                    const result = await this.askForYesNo('激将', '是否发动主公技【激将】，令蜀势力角色帮你出【杀】？');
                    useJijiang = result;
                } else {
                    useJijiang = true;
                }
                
                if (useJijiang) {
                    this.log(`${player.name} 发动主公技【激将】！`, 'skill');
                    this.showSkillEffect(player, '激将');
                    
                    for (const helper of helperPlayers) {
                        if (helper.isAI) {
                            const isTeammate = this.isTeammate(helper, player);

                            if (!isTeammate) {
                                continue;
                            }

                            const shaCard = helper.hand.find(c => isShaCard(c));
                            const wushengSkill = this.skillManager.getPlayerSkill(helper, 'wusheng');
                            const longdanSkill = this.skillManager.getPlayerSkill(helper, 'longdan');

                            let foundCard = shaCard;

                            if (!foundCard && longdanSkill) {
                                foundCard = helper.findCard('shan');
                            }

                            if (!foundCard && wushengSkill) {
                                foundCard = helper.hand.find(c => typeof c.isRed === 'function' ? c.isRed() : c.suit?.color === 'red');
                            }
                            
                            if (foundCard) {
                                let shouldHelp = true;
                                
                                if (helper.hand.length <= 2) {
                                    if (helper.hp <= 2) {
                                        shouldHelp = false;
                                    }
                                }
                                
                                if (foundCard.key === 'sha' && helper.hand.some(c => ['huosha', 'leisha', 'bing_sha'].includes(c.key))) {
                                    if (Math.random() > 0.7) {
                                        const betterSha = helper.hand.find(c => ['huosha', 'leisha', 'bing_sha'].includes(c.key));
                                        if (betterSha) {
                                            foundCard = betterSha;
                                        }
                                    }
                                }
                                
                                if (shouldHelp) {
                                    this.log(`${helper.name} 响应【激将】！`, 'skill');
                                    await this.animateResponseCard(foundCard, helper);
                                    await helper.useCardFromHand(foundCard, this, { reason: 'use' });
                                    return { confirmed: true, card: foundCard };
                                }
                            }
                        } else {
                            const customMsg = `${player.name} 发动【激将】，是否帮忙打出【杀】？`;
                            const response = await this.askForResponse(helper, 'sha', '激将', sourcePlayer, null, customMsg);
                            if (response.confirmed && response.card) {
                                this.log(`${helper.name} 响应【激将】！`, 'skill');
                                return response;
                            }
                        }
                    }
                }
            }
        }
        
        if (responseType === 'shan') {
            const hujiaSkill = player.skills.find(s => s.name === '护驾' && s.isLordSkill);
            if (hujiaSkill) {
                const helperPlayers = this.players.filter(p => 
                    p !== player && 
                    p.hp > 0 && 
                    p.heroData && 
                    p.heroData.faction === 'wei'
                );
                
                if (helperPlayers.length === 0) {
                    return null;
                }
                
                let useHujia = false;
                if (!player.isAI) {
                    const result = await this.askForYesNo('护驾', '是否发动主公技【护驾】，令魏势力角色帮你出【闪】？');
                    useHujia = result;
                } else {
                    useHujia = true;
                }
                
                if (useHujia) {
                    this.log(`${player.name} 发动主公技【护驾】！`, 'skill');
                    this.showSkillEffect(player, '护驾');

                    for (const helper of helperPlayers) {
                        if (helper.isAI) {
                            const isTeammate = this.isTeammate(helper, player);

                            if (!isTeammate) {
                                continue;
                            }

                            const shanCard = helper.findCard('shan');
                            const longdanSkill = this.skillManager.getPlayerSkill(helper, 'longdan');

                            let foundCard = shanCard;

                            if (!foundCard && longdanSkill) {
                                foundCard = helper.findCard('sha');
                            }
                            
                            if (foundCard) {
                                let shouldHelp = true;
                                
                                if (helper.hand.length <= 2) {
                                    if (helper.hp <= 2) {
                                        shouldHelp = false;
                                    }
                                }
                                
                                if (sourcePlayer && this.isTeammate(sourcePlayer, helper) === false) {
                                    if (helper.hand.length <= 3 && helper.hp <= 2) {
                                        shouldHelp = false;
                                    }
                                }
                                
                                if (shouldHelp) {
                                    this.log(`${helper.name} 响应【护驾】！`, 'skill');
                                    await this.animateResponseCard(foundCard, helper);
                                    await helper.useCardFromHand(foundCard, this, { reason: 'use' });
                                    return { confirmed: true, card: foundCard };
                                }
                            }
                        } else {
                            const customMsg = `${player.name} 发动【护驾】，是否帮忙打出【闪】？`;
                            const response = await this.askForResponse(helper, 'shan', '护驾', sourcePlayer, null, customMsg);
                            if (response.confirmed && response.card) {
                                this.log(`${helper.name} 响应【护驾】！`, 'skill');
                                return response;
                            }
                        }
                    }
                }
            }
        }
        
        return null;
    }
    
    aiAutoResponse(player, responseType, reason, sourcePlayer, sourceCard, hasJiushi = false) {
        if (!this.skillManager) {
            return { confirmed: false, card: null, noCard: true };
        }

        let shouldRespond = true;
        let card = null;

        const longdanSkill = this.skillManager.getPlayerSkill(player, 'longdan');
        const wushengSkill = this.skillManager.getPlayerSkill(player, 'wusheng');
        const jijiuSkill = this.skillManager.getPlayerSkill(player, 'jijiu');
        const isNotPlayerTurn = this.players[this.currentPlayerIndex] !== player;

        switch (responseType) {
            case 'shan':
                card = player.findCard('shan');
                if (!card && longdanSkill) {
                    card = player.hand.find(c => isShaCard(c));
                }
                if (card) {
                    if (player.hp <= 1) {
                        shouldRespond = true;
                    } else if (player.hand.length <= 2) {
                        shouldRespond = Math.random() > 0.3;
                    }
                }
                break;

            case 'sha':
                card = player.hand.find(c => isShaCard(c));
                if (!card && longdanSkill) {
                    card = player.findCard('shan');
                }
                if (!card && wushengSkill) {
                    card = player.hand.find(c => typeof c.isRed === 'function' ? c.isRed() : c.suit?.color === 'red');
                }
                shouldRespond = !!card;
                break;

            case 'tao':
                const dyingPlayer = this.players.find(p => p.name === reason);
                const isSavingSelf = player === dyingPlayer;

                const shouldSave = this.aiShouldSavePlayer(player, dyingPlayer);
                if (!shouldSave) {
                    return { confirmed: false, card: null };
                }

                card = player.findCard('tao');
                if (!card && isSavingSelf) {
                    card = player.findCard('jiu');
                }
                if (!card && jijiuSkill && isNotPlayerTurn) {
                    card = player.hand.find(c => typeof c.isRed === 'function' ? c.isRed() : c.suit?.color === 'red');
                }
                if (!card && hasJiushi) {
                    return { confirmed: false, card: null, jiushi: true };
                }
                shouldRespond = !!card;
                break;

            case 'wuxie':
                card = player.findCard('wuxie');
                if (card) {
                    console.log(`[AI无懈检查] ${player.name} 有无懈可击，检查是否使用`);
                    if (player.wuxieDecisionMaker) {
                        console.log(`[AI无懈检查] ${player.name} 有 wuxieDecisionMaker`);
                        player.wuxieDecisionMaker.setGame(this);
                        const shouldUse = player.wuxieDecisionMaker.shouldUseWuxie(sourcePlayer, reason, null);
                        shouldRespond = shouldUse;
                        console.log(`[AI无懈决策] ${player.name} 决定使用无懈可击: ${reason}, 结果: ${shouldUse}`);
                        if (shouldRespond) {
                            console.log(`[AI无懈决策] ${player.name} 决定使用无懈可击: ${reason}`);
                        }
                    } else {
                        console.log(`[AI无懈检查] ${player.name} 没有 wuxieDecisionMaker，使用旧逻辑`);
                        const importantTricks = ['lebusishu', 'shunshou', 'guohe', 'juedou'];
                        shouldRespond = importantTricks.includes(reason);

                        if (sourcePlayer && player.advancedAI) {
                            const isAlly = player.advancedAI.isAlly(this, sourcePlayer);
                            if (isAlly) {
                                shouldRespond = false;
                            }
                        }
                    }
                } else {
                    console.log(`[AI无懈检查] ${player.name} 没有无懈可击`);
                }
                break;

            default:
                shouldRespond = false;
        }

        if (shouldRespond && card) {
            return { confirmed: true, card: card, timeout: false };
        }

        return { confirmed: false, card: null };
    }
    
    aiShouldSavePlayer(savior, dyingPlayer) {
        if (!dyingPlayer) return false;
        if (savior === dyingPlayer) return true;
        
        const saviorRole = savior.role;
        const dyingRole = dyingPlayer.role;
        
        if (saviorRole === 'lord' || saviorRole === 'loyalist') {
            if (dyingRole === 'lord' || dyingRole === 'loyalist') {
                return true;
            }
            if (dyingRole === 'rebel' || dyingRole === 'traitor') {
                return false;
            }
        }
        
        if (saviorRole === 'rebel') {
            if (dyingRole === 'rebel') {
                return true;
            }
            if (dyingRole === 'lord' || dyingRole === 'loyalist') {
                return false;
            }
        }
        
        if (saviorRole === 'traitor') {
            const alivePlayers = this.players.filter(p => !p.isDead);
            const aliveCount = alivePlayers.length;
            
            if (aliveCount <= 2) {
                return dyingRole === 'lord';
            }
            
            if (aliveCount === 3) {
                const rebels = alivePlayers.filter(p => p.role === 'rebel');
                const loyalists = alivePlayers.filter(p => p.role === 'loyalist');
                
                if (rebels.length === 0 && loyalists.length === 0) {
                    return dyingRole === 'lord';
                }
                
                if (dyingRole === 'lord') {
                    return false;
                }
            }
            
            if (dyingRole === 'lord' && aliveCount > 3) {
                return false;
            }
        }
        
        return true;
    }

    // ==================== 2026-07-07 流程对齐：过河拆桥/顺手牵羊目标卡牌预选 ====================
    // 官方规则：使用方声明使用时即选定目标卡牌，无懈者可看到具体被针对的卡牌
    // 单机模式由客户端预选（人类弹窗 / AI 决策），联机模式由服务端 _resolveTargetCardForGuoheShunshou 驱动

    /**
     * 获取目标玩家所有可被过河拆桥/顺手牵羊指定的卡牌
     * 镜像服务端 CardQueryService.getTargetCards，返回统一的 { card, cardId, zone, slot? } 结构
     * @param {Player} target 目标玩家
     * @returns {Array<{card, cardId, zone, slot?}>}
     */
    getTargetCardsForTrick(target) {
        if (!target || target.isDead) return [];
        const result = [];
        // 手牌
        for (const card of target.hand) {
            result.push({ card, cardId: card.id, zone: 'hand' });
        }
        // 装备
        for (const slot of ['weapon', 'armor', 'horseMinus', 'horsePlus']) {
            const equip = target.equips[slot];
            if (equip) {
                result.push({ card: equip, cardId: equip.id, zone: 'equip', slot });
            }
        }
        // 判定牌
        for (const card of target.judging) {
            result.push({ card, cardId: card.id, zone: 'judge' });
        }
        return result;
    }

    /**
     * AI 决策：为过河拆桥/顺手牵羊选择目标卡牌
     * 镜像服务端 ImmediateTrickSystem.selectTargetCardForTrick
     * 复用客户端 AdvancedAI.evaluateCardValue 进行手牌价值评估；装备/判定牌按优先级
     * @param {Player} player   使用方
     * @param {Player} target   目标
     * @param {string} cardKey  'guohe' 或 'shunshou'
     * @param {Array}  available 可选卡牌列表（getTargetCardsForTrick 返回值）；若不传则内部调用
     * @returns {Object|null} cardInfo { card, cardId, zone, slot? }
     */
    selectTargetCardForTrick(player, target, cardKey, available = null) {
        if (!target) return null;
        const list = available || this.getTargetCardsForTrick(target);
        if (list.length === 0) return null;

        // 装备优先级（参考 AdvancedAI.selectEquipTarget）
        const equipPriority = { weapon: 100, armor: 90, horsePlus: 70, horseMinus: 60 };

        let best = null;
        let bestScore = -Infinity;

        for (const item of list) {
            let score = 50; // 手牌基础分
            if (item.zone === 'equip') {
                score = equipPriority[item.slot] || 50;
                // 顺手牵羊：装备直接到手，价值更高
                if (cardKey === 'shunshou') score += 10;
            } else if (item.zone === 'judge') {
                // 判定牌：乐不思蜀/兵粮寸断/闪电
                score = 80;
                if (item.card.key === 'shandian') score = 95; // 闪电高价值
            } else if (item.zone === 'hand' && player.advancedAI) {
                // 手牌：用 AdvancedAI.evaluateCardValue 评估
                score = player.advancedAI.evaluateCardValue(item.card, this, { alivePlayers: this.players.filter(p => !p.isDead) });
            }

            if (score > bestScore) {
                bestScore = score;
                best = item;
            }
        }

        return best || list[0];
    }

    /**
     * 过河拆桥/顺手牵羊：在无懈可击询问前预选目标卡牌
     * 镜像服务端 GameEngine._resolveTargetCardForGuoheShunshou（单机模式版）
     * - 人类玩家：弹出 askForCardSelect 让玩家选择
     * - AI 玩家：调用 selectTargetCardForTrick 决策
     * @param {Player} player   使用方
     * @param {Player} target   目标
     * @param {string} cardKey  'guohe' 或 'shunshou'
     * @returns {Promise<Object|null>} cardInfo { card, cardId, zone, slot? }
     */
    async _resolveTargetCardForGuoheShunshou(player, target, cardKey) {
        if (!target || target.isDead) return null;
        const available = this.getTargetCardsForTrick(target);
        if (available.length === 0) return null;

        if (!player.isAI) {
            // 人类玩家：弹窗选择
            const handCards = target.hand;
            const allCards = available.map(c => c.card);
            const result = await this.askForCardSelect(
                cardKey === 'guohe' ? '过河拆桥' : '顺手牵羊',
                cardKey === 'guohe'
                    ? `请选择要弃置 ${target.name} 的哪张牌`
                    : `请选择要获得 ${target.name} 的哪张牌（必须选择一张）`,
                allCards,
                handCards
            );
            if (result.confirmed && result.card) {
                return available.find(c => c.card === result.card);
            }
            // 取消或超时：取首张兜底，避免流程卡住
            return available[0];
        }

        // AI：决策
        return this.selectTargetCardForTrick(player, target, cardKey, available);
    }

    /**
     * 格式化目标卡牌描述（用于无懈可击询问消息）
     * 镜像服务端 WuxieSystem._formatTargetCardDesc
     * - 手牌：仅显示"一张手牌"（不暴露具体内容）
     * - 装备/判定牌：显示具体名称
     */
    _formatTargetCardDesc(targetCard) {
        if (!targetCard) return '';
        if (targetCard.zone === 'hand') return '一张手牌';
        if (targetCard.zone === 'equip') {
            const name = targetCard.card?.name || '装备';
            return `装备区【${name}】`;
        }
        if (targetCard.zone === 'judge') {
            const name = targetCard.card?.name || '判定牌';
            return `判定区【${name}】`;
        }
        return '';
    }

    async askForWuxie(sourcePlayer, cardName, targetPlayer = null, targetCard = null) {
        if (!this.skillManager) {
            return false;
        }

        console.log(`[无懈可击] 开始询问无懈可击: cardName=${cardName}, sourcePlayer=${sourcePlayer ? sourcePlayer.name : 'null'}, targetPlayer=${targetPlayer ? targetPlayer.name : 'null'}, targetCardId=${targetCard ? targetCard.cardId : 'null'}`);

        const startIdx = sourcePlayer ? (this.players.indexOf(sourcePlayer) + 1) % this.players.length : 0;
        const playerCount = this.players.length;

        for (let i = 0; i < playerCount; i++) {
            const idx = (startIdx + i) % playerCount;
            const player = this.players[idx];

            if (player.isDead) continue;

            const wuxieCards = player.hand.filter(c => c.key === 'wuxie');
            console.log(`[无懈可击] 检查 ${player.name}: 有 ${wuxieCards.length} 张无懈可击, isAI=${player.isAI}`);
            if (wuxieCards.length === 0) continue;

            let message;
            const targetCardDesc = targetCard ? this._formatTargetCardDesc(targetCard) : '';
            if (!sourcePlayer) {
                message = `正在对 ${targetPlayer ? targetPlayer.name : '某角色'} 的【${cardName}】进行判定，是否使用【无懈可击】抵消？`;
            } else if (targetPlayer && targetPlayer !== sourcePlayer) {
                message = targetCardDesc
                    ? `${sourcePlayer.name} 对 ${targetPlayer.name} 使用【${cardName}】（指定${targetCardDesc}），是否使用【无懈可击】抵消？`
                    : `${sourcePlayer.name} 对 ${targetPlayer.name} 使用【${cardName}】，是否使用【无懈可击】抵消？`;
            } else {
                message = `${sourcePlayer.name} 使用【${cardName}】，是否使用【无懈可击】抵消？`;
            }

            const result = await this.askForResponse(player, 'wuxie', cardName, sourcePlayer, null, message);

            if (result.confirmed && result.card) {
                await this.animateResponseCard(result.card, player);
                await player.useCardFromHand(result.card, this, { reason: 'use' });
                this.log(`${player.name} 使用【无懈可击】抵消了【${cardName}】`, 'skill');
                
                player.cardsUsedThisTurn = (player.cardsUsedThisTurn || 0) + 1;
                if (!player.usedCardTypesThisTurn) player.usedCardTypesThisTurn = [];
                if (!player.usedCardTypesThisTurn.includes('trick')) {
                    player.usedCardTypesThisTurn.push('trick');
                }

                const jizhi = player.skills.find(s => s.name === '集智');
                if (jizhi && player.canUseSkill(jizhi)) {
                    this.log(`${player.name} 发动【集智】，摸一张牌`, 'skill');
                    this.showSkillEffect(player, '集智');
                    const handBefore = player.hand.length;
                    player.draw(this.deck, 1, this);
                    this.log(`${player.name} 摸了一张牌${Utils.formatStateChange(player, { handBefore })}`, 'system');
                    this.updateUI();
                }

                const counterWuxie = await this.askForWuxie(player, '无懈可击', null);
                if (counterWuxie) {
                    this.log('【无懈可击】被抵消，锦囊牌继续生效', 'system');
                    return false;
                }

                return true;
            }
        }

        return false;
    }

    async handleYijiHuman(player, cards) {
        const alivePlayers = this.players.filter(p => !p.isDead);
        
        for (const card of cards) {
            const result = await this.askForCardAndTarget(
                '遗计',
                `请选择要将【${card.name}】交给哪位玩家`,
                [card],
                alivePlayers
            );
            
            if (result.confirmed && result.target) {
                const playerHandBefore = player.hand.length;
                const targetHandBefore = result.target.hand.length;
                await this.animateCardTransfer(card, player, result.target);
                result.target.gainCards(card);
                this.log(`${player.name} 将【${card.getFullName()}】交给了 ${result.target.name}${Utils.formatStateChange(player, { handBefore: playerHandBefore })}${Utils.formatStateChange(result.target, { handBefore: targetHandBefore })}`, 'system');
            } else {
                player.gainCards(card);
            }
        }
    }

    async handleYijiAI(player, cards) {
        // 确保advancedAI已初始化
        if (!player.advancedAI) {
            player.initAdvancedAI();
        }
        
        const allies = player.advancedAI.getAllies(this);
        const alliesWithSelf = [player, ...allies];
        
        for (const card of cards) {
            let target;
            if (allies.length > 0) {
                const sortedAllies = player.advancedAI.sortTargetsByPriority(allies, SKILL_DATABASE['yiji'], this);
                target = sortedAllies[0];
            } else {
                target = player;
            }
            
            const playerHandBefore = player.hand.length;
            const targetHandBefore = target.hand.length;
            await this.animateCardTransfer(card, player, target);
            target.gainCards(card);
            this.log(`${player.name} 将【${card.getFullName()}】交给了 ${target.name}${Utils.formatStateChange(player, { handBefore: playerHandBefore })}${Utils.formatStateChange(target, { handBefore: targetHandBefore })}`, 'system');
        }
    }

    async askForCardAndTarget(skillName, message, cards, targets) {
        return new Promise(async (resolve) => {
            let selectedCard = cards.length > 0 ? cards[0] : null;
            let selectedTarget = null;
            let confirmed = false;

            const overlay = document.getElementById('modal-overlay');
            const dialog = document.getElementById('card-select-dialog');
            const titleEl = document.getElementById('card-select-title');
            const messageEl = document.getElementById('card-select-message');
            const cardsContainer = document.getElementById('card-select-cards');
            const confirmBtn = document.getElementById('card-select-confirm');
            const cancelBtn = document.getElementById('card-select-cancel');
            
            // 设置标题和消息
            titleEl.textContent = `【${skillName}】`;
            messageEl.innerHTML = `${message}<br><br><div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin-top: 15px;" id="target-selection"></div>`;
            
            // 渲染目标选择按钮
            const targetContainer = messageEl.querySelector('#target-selection');
            targetContainer.innerHTML = targets.map((target, i) => `
                <button class="yiji-target" data-player="${target.id}" data-index="${i}" style="padding: 10px 20px; background: rgba(0,0,0,0.5); border: 2px solid #666; border-radius: 10px; color: white; cursor: pointer; font-weight: bold; transition: all 0.3s;">${target.name}</button>
            `).join('');
            
            // 渲染卡牌 - 使用统一的卡牌样式
            cardsContainer.innerHTML = '';
            cards.forEach((card, i) => {
                const cardEl = document.createElement('div');
                cardEl.className = `hand-card ${i === 0 ? 'selected' : ''}`;
                cardEl.style.cssText = 'width: 90px; height: 126px; cursor: pointer;' + (i === 0 ? 'box-shadow: 0 0 20px rgba(255, 215, 0, 0.9);' : '');
                cardEl.innerHTML = this.renderCardFront(card);
                cardEl.dataset.index = i;
                
                cardEl.onclick = () => {
                    selectedCard = cards[i];
                    cardsContainer.querySelectorAll('.hand-card').forEach(x => {
                        x.style.boxShadow = '';
                        x.classList.remove('selected');
                    });
                    cardEl.style.boxShadow = '0 0 20px rgba(255, 215, 0, 0.9)';
                    cardEl.classList.add('selected');
                };
                
                cardsContainer.appendChild(cardEl);
            });
            
            // 目标选择事件
            targetContainer.querySelectorAll('.yiji-target').forEach((el, i) => {
                el.onclick = () => {
                    selectedTarget = targets[i];
                    targetContainer.querySelectorAll('.yiji-target').forEach(x => {
                        x.style.borderColor = '#666';
                        x.style.background = 'rgba(0,0,0,0.5)';
                    });
                    el.style.borderColor = '#ffd700';
                    el.style.background = 'rgba(255,215,0,0.3)';
                };
            });
            
            // 确认按钮事件
            confirmBtn.onclick = () => {
                if (!selectedTarget) {
                    this.showTip('请先选择一名目标玩家！');
                    return;
                }
                confirmed = true;
                this.closeCardSelectDialog();
                resolve({ confirmed: true, card: selectedCard, target: selectedTarget });
            };
            
            // 取消按钮事件
            cancelBtn.onclick = () => {
                this.closeCardSelectDialog();
                resolve({ confirmed: false, card: null, target: null });
            };
            
            // 显示对话框
            overlay.classList.remove('hidden');
            overlay.style.display = '';
            dialog.classList.remove('hidden');
            dialog.style.display = '';
        });
    }
    
    async askForWuxieForTarget(sourcePlayer, cardName, targetPlayer) {
        const startIdx = (this.players.indexOf(sourcePlayer) + 1) % this.players.length;
        const playerCount = this.players.length;

        for (let i = 0; i < playerCount; i++) {
            const idx = (startIdx + i) % playerCount;
            const player = this.players[idx];

            if (player.isDead) continue;

            const wuxieCards = player.hand.filter(c => c.key === 'wuxie');
            if (wuxieCards.length === 0) continue;

            const message = `${sourcePlayer.name} 使用【${cardName}】，是否使用【无懈可击】抵消对 ${targetPlayer.name} 的效果？`;

            const wuxieContext = {
                cardName: cardName,
                sourcePlayer: sourcePlayer,
                targetPlayer: targetPlayer
            };

            const result = await this.askForResponse(player, 'wuxie', cardName, sourcePlayer, null, message, 0, false, wuxieContext);

            if (result.confirmed && result.card) {
                await this.animateResponseCard(result.card, player);
                await player.useCardFromHand(result.card, this, { reason: 'use' });
                this.log(`${player.name} 使用【无懈可击】抵消了【${cardName}】对 ${targetPlayer.name} 的效果`, 'skill');

                player.cardsUsedThisTurn = (player.cardsUsedThisTurn || 0) + 1;
                if (!player.usedCardTypesThisTurn) player.usedCardTypesThisTurn = [];
                if (!player.usedCardTypesThisTurn.includes('trick')) {
                    player.usedCardTypesThisTurn.push('trick');
                }

                const jizhi = player.skills.find(s => s.name === '集智');
                if (jizhi && player.canUseSkill(jizhi)) {
                    this.log(`${player.name} 发动【集智】，摸一张牌`, 'skill');
                    this.showSkillEffect(player, '集智');
                    const handBefore = player.hand.length;
                    player.draw(this.deck, 1, this);
                    this.log(`${player.name} 摸了一张牌${Utils.formatStateChange(player, { handBefore })}`, 'system');
                    this.updateUI();
                }

                const counterWuxie = await this.askForWuxie(player, '无懈可击', null);
                if (counterWuxie) {
                    this.log(`【无懈可击】被抵消，【${cardName}】对 ${targetPlayer.name} 的效果继续`, 'system');
                    return false;
                }

                return true;
            }
        }

        return false;
    }

    /**
     * 播放亮将动画
     * @param {Object} player - 玩家对象
     * @param {Object} hero - 武将数据
     * @param {string} heroType - 武将类型 'primary' 或 'secondary'
     */
    async playRevealHeroAnimation(player, hero, heroType) {
        console.log('[Game] playRevealHeroAnimation called:', player.name, hero.name, heroType);
        
        if (this.skillAnimationManager && typeof this.skillAnimationManager.playRevealHeroAnimation === 'function') {
            await this.skillAnimationManager.playRevealHeroAnimation(player, hero, heroType);
        }
    }

    /**
     * 播放分队动画
     * @param {Object} teams - 队伍数据 { blue: [playerIds], red: [playerIds] }
     */
    async playTeamFormationAnimation(teams) {
        console.log('[Game] playTeamFormationAnimation called:', teams);
        // 2V2 组队动画已独立为 TeamFormationAnimation（电影化演出）。
        // 仍复用 _trackAnimation 注册，保持动作队列“等动画播完再推进”的契约。
        if (typeof TeamFormationAnimation !== 'undefined' && this.skillAnimationManager) {
            return this.skillAnimationManager._trackAnimation(
                new TeamFormationAnimation(this).play(teams)
            );
        }
        if (this.skillAnimationManager && typeof this.skillAnimationManager.playTeamFormationAnimation === 'function') {
            await this.skillAnimationManager.playTeamFormationAnimation(teams);
        }
    }
}

// 导出
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Game };
}