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
    }

    _normalizePath(path) {
        if (!path) return path;
        return path.startsWith('/') ? path.substring(1) : path;
    }
    
    initManagers() {
        this.ui = new GameUI(this);
        this.targetSelector = new TargetSelector(this);
        this.animationManager = new AnimationManager(this);
        this.skillAnimationManager = new SkillAnimationManager(this);
        this.skillArrowManager = new SkillArrowManager(this);
        this.skillManager = new SkillManager(this);
        this.cardEffectHandler = new CardEffectHandler(this);
        this.heroSelectManager = new HeroSelectManager(this);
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
                            if (card.suit && typeof card.suit === 'string') {
                                const suitMap = { spade: SUITS.SPADE, heart: SUITS.HEART, club: SUITS.CLUB, diamond: SUITS.DIAMOND };
                                card.suit = suitMap[card.suit] || { name: card.suit, color: (card.suit === 'heart' || card.suit === 'diamond') ? 'red' : 'black' };
                            }
                            if (!card.data) {
                                card.data = CARD_DATABASE[card.key] || null;
                            }
                            return card;
                        });
                    } else {
                        player.hand = playerState.handCards;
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
                            let suit = equipCard.suit;
                            if (suit && typeof suit === 'string') {
                                const suitObj = Object.values(SUITS).find(s => s.name === suit || s.key === suit);
                                suit = suitObj || { name: suit, key: suit, color: (suit === 'heart' || suit === 'diamond') ? 'red' : 'black' };
                            }
                            const cardObj = {
                                id: equipCard.id,
                                key: equipCard.key,
                                name: equipCard.name || '未知装备',
                                suit: suit,
                                rank: equipCard.rank || '',
                                type: equipCard.type || 'equip',
                                data: CARD_DATABASE[equipCard.key] || null,
                                color: equipCard.color || '',
                                description: equipCard.description || ''
                            };
                            cardObj.isRed = function() { return this.suit?.color === 'red'; };
                            cardObj.isBlack = function() { return this.suit?.color === 'black'; };
                            cardObj.getFullName = function() {
                                const suitName = this.suit?.name || '';
                                const rank = this.rank || '';
                                const name = this.name || '未知';
                                if (suitName && rank) { return `（${suitName} ${rank}）【${name}】`; }
                                return `【${name}】`;
                            };
                            equips[slot] = cardObj;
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

    handleRemoteUseCard(data) {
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
                this.animateCardFly(card, playerEl, null, 800, targetPlayers, player);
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

    handleRemoteCardTransfer(data) {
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
            (async () => {
                for (const card of enrichedCards) {
                    await this.animateCardFlyFromTo(card, actualFromEl, toEl, 500);
                }
                if (isTempElement && actualFromEl && actualFromEl.parentNode) {
                    actualFromEl.parentNode.removeChild(actualFromEl);
                }
            })();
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

    handleRemoteUseSkill(data) {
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

        if (playerId !== this.localPlayerId) {
            if (skillId === 'luanji' && data.luanjiCards) {
                const luanjiCards = data.luanjiCards.map(c => GameNetworkAdapter.enrichCard(c)).filter(c => c);
                this.log(`【${player.name}】发动【乱击】，将${luanjiCards.map(c => '【' + c.name + '】').join('和')}当作【万箭齐发】使用`, 'skill');
                for (const card of luanjiCards) {
                    this.animateResponseCard(card, player);
                }
            } else if (targetPlayers.length > 0) {
                this.log(`【${player.name}】发动【${skillName}】对 ${targetPlayers.map(p => p.name).join('、')}`, 'skill');
            } else {
                this.log(`【${player.name}】发动了【${skillName}】`, 'skill');
            }

            this.showSkillEffect(player, skillName, { targets: targetPlayers, animationType: 'active' });
        } else {
            if (targetPlayers.length > 0) {
                this.log(`你发动了【${skillName}】对 ${targetPlayers.map(p => p.name).join('、')}`, 'skill');
            } else {
                this.log(`你发动了【${skillName}】`, 'skill');
            }
            this.showSkillEffect(player, skillName, { targets: targetPlayers, animationType: 'active' });
        }

        this.updateUI();
    }

    handleFanjianStart(data) {
        const { playerId, targets } = data;
        if (playerId === this.localPlayerId) return;

        const player = this.players.find(p => p.id === playerId);
        if (!player) return;

        const targetPlayers = (targets || []).map(tid => this.players.find(p => p && p.id === tid)).filter(p => p);

        this.log(`【${player.name}】发动【反间】${targetPlayers.length > 0 ? ` 对 ${targetPlayers.map(p => p.name).join('、')}` : ''}`, 'skill');
        this.showSkillEffect(player, '反间', { targets: targetPlayers, animationType: 'active' });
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

        setTimeout(() => {
            suitBanner.classList.remove('visible');
            setTimeout(() => {
                if (suitBanner.parentNode) suitBanner.parentNode.removeChild(suitBanner);
            }, 500);
        }, 2000);

        this.updateUI();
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
            autoCloseMs: 2500,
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

    handleRemoteDamage(data) {
        console.log('[Game] handleRemoteDamage:', data);
        const { playerId, targetId, damage, amount, sourceId, damageType } = data;
        const effectivePlayerId = playerId || targetId;
        const damageAmount = damage || amount || 1;
        const type = damageType || 'normal';
        const player = this.players.find(p => p.id === effectivePlayerId);
        if (!player) return;

        player.hp = Math.max(0, player.hp - damageAmount);
        this.showDamage(player, damageAmount, type);

        if (this.onlineUI) {
            this.onlineUI.showDamagePopup(player.id, damageAmount, type);
        }

        this.updateUI();
    }

    handleRemotePlayerDeath(data) {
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
            }, 900);
        }

        if (discardedCards && discardedCards.length > 0 && playerElement) {
            const equipCards = discardedCards.filter(c => c.zone === 'equip');
            const judgeCards = discardedCards.filter(c => c.zone === 'judge');
            const handCount = discardedCards.filter(c => c.zone === 'hand').length;

            for (const card of equipCards) {
                const enriched = this._enrichCardForAnimation(card);
                this.animateDiscardCard(enriched, playerElement, 800);
            }
            for (const card of judgeCards) {
                const enriched = this._enrichCardForAnimation(card);
                this.animateDiscardCard(enriched, playerElement, 800);
            }
            if (handCount > 0) {
                for (let i = 0; i < Math.min(handCount, 5); i++) {
                    this.animateDiscardCardFaceDown({}, playerElement, 800);
                }
            }
        }

        this.updateUI();
    }

    handleRemoteJudge(data) {
        console.log('[Game] handleRemoteJudge:', data);
        const { playerId, judgeCard, resultCard, card, judgeType } = data;
        const player = this.players.find(p => p && p.id === playerId);
        const judgmentCard = judgeCard || card;
        if (player && judgmentCard) {
            this.showJudgmentAnimation(player, judgmentCard, resultCard);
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
        const container = document.getElementById('judge-animation-container');
        const judgeCardFront = document.getElementById('judge-card-front');
        const judgeInfo = document.getElementById('judge-info');
        const judgeCardEl = document.getElementById('judge-card');
        const judgeResult = document.getElementById('judge-result');

        if (!container || !judgeCardFront) return;

        const card = resultCard || judgeCard;
        if (!card) return;

        judgeInfo.textContent = `${player.name} 进行判定`;
        judgeInfo.style.display = 'block';

        judgeCardFront.innerHTML = this.renderCardFront(card);

        if (judgeCardEl) judgeCardEl.classList.remove('flipped');
        if (judgeResult) judgeResult.style.display = 'none';

        container.classList.add('show');

        setTimeout(() => {
            if (judgeCardEl) judgeCardEl.classList.add('flipped');
        }, 500);

        setTimeout(() => {
            if (judgeResult) {
                const suitColor = (typeof card.suit === 'object' ? card.suit.color : null) === 'red' ? '#e74c3c' : '#2c3e50';
                const suitSymbol = typeof card.suit === 'object' ? card.suit.name : card.suit;
                const rank = card.rank || '';
                judgeResult.innerHTML = `<span class="judge-suit-color" style="color:${suitColor}">${suitSymbol}${rank}</span>`;
                judgeResult.className = 'judge-result judge-show-suit';
                judgeResult.style.display = 'block';
            }
        }, 1300);

        setTimeout(() => {
            container.classList.remove('show');
            if (judgeCardEl) judgeCardEl.classList.remove('flipped');
            if (judgeResult) judgeResult.style.display = 'none';
        }, 2500);
    }

    handleRemoteResponse(data) {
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
                this.animateResponseCard(responseCard, player);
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

    handleRemoteDiscard(data) {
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
                    this.animateCardsToDiscard(discardCards, playerEl);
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
            p.tianyiActive = false;
            p.tianyiWon = false;
            p.shaDisabled = false;
            p.shaCount = 0;
        }
        const currentPlayer = this.players[this.currentPlayerIndex];
        if (currentPlayer) {
            currentPlayer.resetTurnLimits();
        }
        
        if (this.isLocalPlayerTurn()) {
            this.waitingForRemote = false;
            if (currentPlayer) {
                this.startTurnTimer();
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
        
        // 只在非本地玩家回合结束时显示等待，避免本地玩家结束回合后短暂闪烁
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
        const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
        if (currentOrigin.startsWith('file://') || currentOrigin === 'null' || currentOrigin.includes('localhost') || currentOrigin.includes('127.0.0.1')) {
            return 'http://localhost:3000';
        }
        const hostname = window.location.hostname;
        return `${protocol}//${hostname}:3000`;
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
        document.getElementById('create-room-dialog').style.display = 'flex';
        this.validateHeroSelection();
    }

    closeCreateRoomDialog() {
        document.getElementById('create-room-dialog').style.display = 'none';
    }

    onCreateRoomModeChange() {
        const mode = document.getElementById('create-room-mode').value;
        const identitySubGroup = document.getElementById('create-room-identity-sub-group');
        const playerCountGroup = document.getElementById('create-room-player-count-group');
        const maxPlayersSelect = document.getElementById('create-room-max-players');

        if (mode === '2v2') {
            maxPlayersSelect.value = '4';
            playerCountGroup.style.display = 'none';
        } else {
            playerCountGroup.style.display = 'block';
        }

        if (mode === 'identity') {
            identitySubGroup.style.display = 'block';
        } else {
            identitySubGroup.style.display = 'none';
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
            const identitySubMode = document.getElementById('create-room-identity-sub').value;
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

            if (mode === 'identity') {
                options.identitySubMode = identitySubMode;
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
                <div style="margin-bottom: 8px; font-size: 14px; color: #ccc;">你的身份是</div>
                <div style="font-size: 32px; font-weight: bold; color: ${identityInfo.color}; text-shadow: 2px 2px 4px rgba(0,0,0,0.5);">${identityInfo.name}</div>
            `;
        } else if (this.gameMode === '2v2') {
            if (this.isDualHeroMode && this.dualHeroSubMode === 'an') {
                revealHTML = `
                    <div style="margin-bottom: 8px; font-size: 14px; color: #ccc;">暗双将模式</div>
                    <div style="font-size: 28px; font-weight: bold; color: #9b59b6; text-shadow: 2px 2px 4px rgba(0,0,0,0.5);">队伍待定</div>
                    <div style="margin-top: 8px; font-size: 12px; color: #888;">亮将后根据势力动态分队</div>
                `;
            } else if (this.playerTeam) {
                const teamColor = this.playerTeam === 'blue' ? '#3498db' : '#e74c3c';
                const teamName = this.playerTeam === 'blue' ? '蓝队' : '红队';
                const teammate = this.onlinePlayers?.find(p => p.team === this.playerTeam && p.id !== this.localPlayerId);
                revealHTML = `
                    <div style="margin-bottom: 8px; font-size: 14px; color: #ccc;">你的队伍</div>
                    <div style="font-size: 28px; font-weight: bold; color: ${teamColor}; text-shadow: 2px 2px 4px rgba(0,0,0,0.5);">${teamName}</div>
                    ${teammate ? `<div style="margin-top: 8px; font-size: 14px; color: #aaa;">队友: ${teammate.name}</div>` : ''}
                `;
            }
        } else {
            revealHTML = '<div style="color: #aaa;">混战模式</div>';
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
                    if (card && card.id && card.key) {
                        const cardSuit = card.suit ? { 
                            name: card.suit.name || card.suit, 
                            color: (card.suit === 'heart' || card.suit === 'diamond') ? 'red' : 'black' 
                        } : { name: '', color: '' };
                        const cardObj = {
                            id: card.id,
                            key: card.key,
                            name: card.name || '未知牌',
                            suit: cardSuit,
                            rank: card.rank || '',
                            type: card.type || 'basic',
                            data: CARD_DATABASE[card.key] || null,
                            color: card.color || '',
                            description: card.description || ''
                        };
                        // Add helper methods for card
                        cardObj.isRed = function() {
                            return this.suit?.color === 'red';
                        };
                        cardObj.isBlack = function() {
                            return this.suit?.color === 'black';
                        };
                        cardObj.getFullName = function() {
                            const suitName = this.suit?.name || '';
                            const rank = this.rank || '';
                            const name = this.name || '未知';
                            if (suitName && rank) {
                                return `（${suitName} ${rank}）【${name}】`;
                            }
                            return `【${name}】`;
                        };
                        return cardObj;
                    }
                    return card;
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
                    if (equipCard && equipCard.id && equipCard.key) {
                        const equipSuit = equipCard.suit ? {
                            name: equipCard.suit.name || equipCard.suit,
                            color: (equipCard.suit === 'heart' || equipCard.suit === 'diamond') ? 'red' : 'black'
                        } : { name: '', color: '' };
                        const cardObj = {
                            id: equipCard.id,
                            key: equipCard.key,
                            name: equipCard.name || '未知装备',
                            suit: equipSuit,
                            rank: equipCard.rank || '',
                            type: equipCard.type || 'equip',
                            data: CARD_DATABASE[equipCard.key] || null,
                            color: equipCard.color || '',
                            description: equipCard.description || ''
                        };
                        // Add helper methods for card
                        cardObj.isRed = function() {
                            return this.suit?.color === 'red';
                        };
                        cardObj.isBlack = function() {
                            return this.suit?.color === 'black';
                        };
                        cardObj.getFullName = function() {
                            const suitName = this.suit?.name || '';
                            const rank = this.rank || '';
                            const name = this.name || '未知';
                            if (suitName && rank) {
                                return `（${suitName} ${rank}）【${name}】`;
                            }
                            return `【${name}】`;
                        };
                        equips[slot] = cardObj;
                    } else {
                        equips[slot] = equipCard;
                    }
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
                }, 2000);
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
    
    renderPlayerCountSelect() {
        const container = document.getElementById('player-count-select');
        container.innerHTML = '';
        
        for (let i = 2; i <= 8; i++) {
            const btn = document.createElement('button');
            btn.className = 'player-count-btn';
            btn.innerHTML = `<span class="count-number">${i}</span>`;
            btn.onclick = (e) => this.selectPlayerCount(i, e);
            container.appendChild(btn);
        }
    }
    
    selectPlayerCount(count, event) {
        this.selectedPlayerCount = count;
        
        document.querySelectorAll('#player-count-select .player-count-btn').forEach(btn => {
            btn.classList.remove('selected');
        });
        
        if (event && event.target) {
            event.target.classList.add('selected');
        }
        
        this.updateIdentityConfigInfo(count);
        
        // 更新确认按钮状态
        this.updateModeToggleUI();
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
    
    showHeroInfo(playerId, slot) {
        console.log('[showHeroInfo] Called with playerId:', playerId, 'slot:', slot);
        const player = this.players.find(p => p.id === playerId);
        console.log('[showHeroInfo] Found player:', player);
        if (!player) return;
        
        const isSelf = this.humanPlayer && player.id === this.humanPlayer.id;
        let heroData = null;
        
        if (slot && player.isDualHeroMode) {
            const heroInfo = player.heroes.find(h => h.slot === slot);
            console.log('[showHeroInfo] Dual hero mode, found heroInfo:', heroInfo);
            if (heroInfo) {
                heroData = heroInfo.data;
            }
        } else if (player.hero) {
            heroData = player.hero;
        }
        
        console.log('[showHeroInfo] heroData:', heroData);
        
        if (!heroData) {
            this.showTip('武将信息未解锁');
            return;
        }
        
        const nameEl = document.getElementById('hero-info-name');
        const bodyEl = document.getElementById('hero-info-body');
        console.log('[showHeroInfo] nameEl:', nameEl, 'bodyEl:', bodyEl);
        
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
        console.log('[showHeroInfo] modal:', modal);
        modal.style.display = 'flex';
        console.log('[showHeroInfo] After set display to flex');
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
            <div style="margin-bottom: 10px;">你的身份是</div>
            <div style="font-size: 36px; font-weight: bold; color: ${identityInfo.color}; text-shadow: 2px 2px 4px rgba(0,0,0,0.5);">${identityInfo.name}</div>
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
                background: linear-gradient(145deg, rgba(44,24,16,0.9), rgba(26,15,8,0.9));
                border: 2px solid #8b4513;
                border-radius: 10px;
                padding: 12px;
                cursor: pointer;
                transition: all 0.3s;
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
            `;
            
            card.onclick = () => this.selectRandomHero(heroKey, card);
            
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
        
        // 移除其他卡片的选中状态
        document.querySelectorAll('.random-hero-card').forEach(card => {
            card.style.borderColor = '#8b4513';
            card.style.transform = 'scale(1)';
            card.style.boxShadow = 'none';
        });
        
        // 添加选中状态
        cardElement.style.borderColor = '#ffd700';
        cardElement.style.transform = 'scale(1.05)';
        cardElement.style.boxShadow = '0 0 20px rgba(255, 215, 0, 0.5)';
        
        this.selectedHero = heroKey;
        
        // 显示已选择信息
        const hero = HERO_DATABASE[heroKey];
        document.getElementById('random-selected-hero-name').textContent = hero.name;
        document.getElementById('random-selected-hero-info').style.display = 'block';
        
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
            cardElement.style.borderColor = '#8b4513';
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
            cardElement.style.borderColor = '#ffd700';
            cardElement.style.transform = 'scale(1.05)';
            cardElement.style.boxShadow = '0 0 20px rgba(255, 215, 0, 0.5)';
            
            const badge = document.createElement('div');
            badge.className = 'dual-hero-step-badge';
            badge.style.cssText = 'position: absolute; top: 5px; right: 5px; background: #ffd700; color: #000; width: 22px; height: 22px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: bold;';
            badge.textContent = selectedHeroes.length;
            cardElement.style.position = 'relative';
            cardElement.appendChild(badge);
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
            <div style="margin-bottom: 10px;">你的身份是</div>
            <div style="font-size: 36px; font-weight: bold; color: ${identityInfo.color}; text-shadow: 2px 2px 4px rgba(0,0,0,0.5);">${identityInfo.name}</div>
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
        
        const factionColors = {
            shu: '#c0392b',
            wei: '#2c3e50',
            wu: '#27ae60',
            qun: '#7f8c8d'
        };
        
        this.dualHeroOptions.forEach(heroKey => {
            const hero = HERO_DATABASE[heroKey];
            const isSelected = this.selectedHeroes.includes(heroKey);
            const isPrimary = this.primaryHeroKey === heroKey;
            const isSecondary = this.secondaryHeroKey === heroKey;
            
            const card = document.createElement('div');
            card.className = 'dual-hero-card';
            card.dataset.heroKey = heroKey;
            card.style.cssText = `
                background: linear-gradient(145deg, rgba(44,24,16,0.9), rgba(26,15,8,0.9));
                border: 2px solid ${isSelected ? '#ffd700' : '#8b4513'};
                border-radius: 10px;
                padding: 12px;
                cursor: pointer;
                transition: all 0.3s;
                ${isSelected ? 'box-shadow: 0 0 20px rgba(255, 215, 0, 0.5);' : ''}
            `;
            
            let selectionBadge = '';
            if (isPrimary) {
                selectionBadge = '<div style="position: absolute; top: 5px; right: 5px; background: #ff6b6b; color: white; padding: 2px 8px; border-radius: 10px; font-size: 10px;">主将</div>';
            } else if (isSecondary) {
                selectionBadge = '<div style="position: absolute; top: 5px; right: 5px; background: #3498db; color: white; padding: 2px 8px; border-radius: 10px; font-size: 10px;">副将</div>';
            }
            
            card.innerHTML = `
                <div style="position: relative;">
                    ${selectionBadge}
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
                </div>
            `;
            
            card.onclick = () => this.selectDualHero(heroKey, card);
            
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
            p.tianyiActive = false;
            p.tianyiWon = false;
            p.shaDisabled = false;
        }
        player.resetTurnLimits();
        this.log(`=== ${this._getPlayerLogName(player)} 的回合 ===`, 'system');

        this.startTurnTimer();
        
        if (player.isDualHeroMode && !player.isHeroRevealed(HERO_SLOT.SECONDARY)) {
            const shouldReveal = this.aiShouldRevealSecondaryHero(player);
            if (shouldReveal) {
                const secondaryHero = player.getSecondaryHero();
                player.revealHero(HERO_SLOT.SECONDARY);
                this.log(`${this._getPlayerLogName(player)} 的副将登场！`, 'skill');
                this.showSkillEffect(player, '登场', { heroKey: secondaryHero ? secondaryHero.key : null });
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
                player.aiThink();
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
        if (!player.isDualHeroMode) return false;
        if (player.isHeroRevealed(HERO_SLOT.SECONDARY)) return false;
        
        const secondaryHero = player.getSecondaryHero();
        if (!secondaryHero || !secondaryHero.data || !secondaryHero.data.skills) return false;
        
        const hasUsefulSkill = secondaryHero.data.skills.some(skill => {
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
        const guanxing = player.skills.find(s => s.name === '观星');
        if (guanxing && player.canUseSkill(guanxing)) {
            const aliveCount = this.players.filter(p => !p.isDead).length;
            const viewCount = Math.min(aliveCount, 5);

            let shouldUse = true;
            if (!player.isAI) {
                shouldUse = await this.askForYesNo('观星', `是否发动【观星】，观看牌堆顶的${viewCount}张牌？`);
            }

            if (shouldUse) {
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
            messageEl.textContent = '拖拽卡牌到不同区域或调换顺序，点击确认完成';
            
            const bottomPileCards = [];
            const allCards = [...cards];
            
            let draggedCard = null;
            let draggedFromLocation = null;
            
            const renderGuanxingUI = () => {
                cardsContainer.innerHTML = `
                    <div style="margin-bottom: 20px;">
                        <div style="font-size: 14px; color: #aaa; margin-bottom: 10px; text-align: center; border-bottom: 1px solid #666; padding-bottom: 5px;">牌堆顶部（左侧先摸，点击移到下方）</div>
                        <div id="guanxing-hand" style="min-height: 110px; display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; padding: 10px; background: rgba(0,0,0,0.2); border-radius: 10px; border: 2px dashed #666;"></div>
                    </div>
                    
                    <div style="margin-bottom: 20px;">
                        <div style="font-size: 14px; color: #aaa; margin-bottom: 10px; text-align: center; border-bottom: 1px solid #666; padding-bottom: 5px;">牌堆底部（后摸，点击移回上方）</div>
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
                        let targetLocation;
                        
                        if (currentLocation === 'bottom') {
                            targetLocation = 'hand';
                        } else {
                            targetLocation = 'bottom';
                        }
                        
                        moveCard(card, currentLocation, targetLocation);
                    };
                    
                    cardEl.addEventListener('dragstart', (e) => {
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
                
                for (let i = bottomPileCards.length - 1; i >= 0; i--) {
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

    handleRemoteGuanxingCards(data) {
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
        this.showSkillEffect(player, '观星');
        
        this._guanxingData = {
            playerId: player.id,
            cards: [...cards],
            viewCount: viewCount || cards.length,
            player
        };
        
        console.log('[Game] handleRemoteGuanxingCards: _guanxingData set, cards count:', cards.length);
    }

    showGuanxingArrangeDialog() {
        if (!this._guanxingData) {
            console.error('[Game] showGuanxingArrangeDialog: no guanxing data');
            return;
        }

        const { cards, player } = this._guanxingData;
        
        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('card-select-dialog');
        const titleEl = document.getElementById('card-select-title');
        const messageEl = document.getElementById('card-select-message');
        const cardsContainer = document.getElementById('card-select-cards');

        if (!dialog || !titleEl || !messageEl || !cardsContainer) {
            console.warn('[Game] card-select-dialog elements missing, recreating...');
            this._ensureCardSelectDialogExists();
            setTimeout(() => this.showGuanxingArrangeDialog(), 100);
            return;
        }

        titleEl.textContent = '【观星】';
        messageEl.textContent = '拖拽卡牌到不同区域或调换顺序，点击确认完成';
        
        const bottomPileCards = [];
        const allCards = [...cards];
        
        let draggedCard = null;
        let draggedFromLocation = null;
        
        const renderGuanxingUI = () => {
            cardsContainer.innerHTML = `
                <div style="margin-bottom: 20px;">
                    <div style="font-size: 14px; color: #aaa; margin-bottom: 10px; text-align: center; border-bottom: 1px solid #666; padding-bottom: 5px;">牌堆顶部（左侧先摸，点击移到下方）</div>
                    <div id="guanxing-hand" style="min-height: 110px; display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; padding: 10px; background: rgba(0,0,0,0.2); border-radius: 10px; border: 2px dashed #666;"></div>
                </div>
                
                <div style="margin-bottom: 20px;">
                    <div style="font-size: 14px; color: #aaa; margin-bottom: 10px; text-align: center; border-bottom: 1px solid #666; padding-bottom: 5px;">牌堆底部（后摸，点击移回上方）</div>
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
                    let targetLocation;
                    
                    if (currentLocation === 'bottom') {
                        targetLocation = 'hand';
                    } else {
                        targetLocation = 'bottom';
                    }
                    
                    moveCard(card, currentLocation, targetLocation);
                };
                
                cardEl.addEventListener('dragstart', (e) => {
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
            
            const bottomCardIds = bottomPileCards.map(c => c.id);
            const remainingHandCards = allCards.filter(c => !bottomPileCards.includes(c));
            const topCardIds = remainingHandCards.map(c => c.id);
            
            if (this.networkAdapter) {
                this.networkAdapter.sendResponse('confirm', null, { bottomCardIds, topCardIds, responseType: 'guanxing_arrange' });
            }
            
            this.log(`${player.name} 完成【观星】`, 'skill');
            this._guanxingData = null;
        };
        
        const cancelGuanxing = () => {
            document.getElementById('card-select-confirm').onclick = null;
            document.getElementById('card-select-cancel').onclick = null;
            
            overlay.classList.add('hidden');
            overlay.style.display = 'none';
            dialog.classList.add('hidden');
            dialog.style.display = 'none';
            
            if (this.networkAdapter) {
                this.networkAdapter.sendResponse('pass', null, { responseType: 'guanxing_arrange' });
            }
            
            this.log(`${player.name} 取消【观星】`, 'skill');
            this._guanxingData = null;
        };
        
        document.getElementById('card-select-confirm').onclick = confirmGuanxing;
        document.getElementById('card-select-cancel').onclick = cancelGuanxing;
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
                player.skipPlayPhase = false;
                this.proceedToSkipPlayPhase(player);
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
        
        const hasTuxi = player.skills.find(s => s.name === '突袭');
        const hasLuoyi = player.skills.find(s => s.name === '裸衣');
        const canUseTuxi = hasTuxi && player.canUseSkill(hasTuxi);
        const canUseLuoyi = hasLuoyi && player.canUseSkill(hasLuoyi);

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
            const yingzi = player.skills.find(s => s.name === '英姿');
            if (yingzi && player.canUseSkill(yingzi)) {
                let useYingzi = true;
                if (!player.isAI && !player.isRemote) {
                    useYingzi = await this.askForYesNo('英姿', '是否发动【英姿】多摸一张牌？');
                }
                if (useYingzi) {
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
        
        setTimeout(() => {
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
            document.getElementById('btn-confirm').style.display = 'none';
            document.getElementById('btn-cancel').style.display = 'none';
            document.getElementById('btn-recast').style.display = 'none';
            
            if (player.skipPlayPhase) {
                player.skipPlayPhase = false;
                this.proceedToSkipPlayPhase(player);
            } else {
                this.phase = 'play';
                player.currentPhase = 'play';
                player.jiuUsedInPhase = '';
                this.showPhase('play', player);
                this.showTip('请选择要使用的卡牌');
            }
            this.updateUI();
        }, 1500);
    }
    
    proceedToSkipPlayPhase(player) {
        this.log('跳过出牌阶段', 'system');
        this.showPhase('discard', player);
        
        setTimeout(() => {
            this.endTurn();
        }, 1000);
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
        
        const container = document.getElementById('judge-animation-container');
        const judgeCard = document.getElementById('judge-card');
        const judgeCardFront = document.getElementById('judge-card-front');
        const judgeResult = document.getElementById('judge-result');
        const judgeInfo = document.getElementById('judge-info');
        
        // 显示判定信息（玩家和效果名称）
        if (judgeEffectName) {
            judgeInfo.textContent = `${player.name} 正在进行【${judgeEffectName}】判定`;
            judgeInfo.style.display = 'block';
        } else {
            judgeInfo.style.display = 'none';
        }
        
        judgeCardFront.innerHTML = this.renderCardFront(card);
        
        judgeCard.classList.remove('flipped');
        judgeResult.style.display = 'none';
        
        container.classList.add('show');
        
        await Utils.delay(500);
        
        judgeCard.classList.add('flipped');
        
        await Utils.delay(2500);
        
        let finalResultMessage = resultMessage;
        if (!finalResultMessage) {
            const suitColor = (typeof card.suit === 'object' ? card.suit.color : null) === 'red' ? '#e74c3c' : '#2c3e50';
            const suitSymbol = typeof card.suit === 'object' ? card.suit.name : card.suit;
            finalResultMessage = `<span class="judge-suit-color" style="color:${suitColor}">${suitSymbol}${card.rank}</span>`;
        }
        
        judgeResult.innerHTML = finalResultMessage;
        judgeResult.className = 'judge-result judge-show-suit';
        judgeResult.style.display = 'block';
        
        await Utils.delay(500);
        
        judgeCard.classList.add('warning');
        await Utils.delay(500);
        judgeCard.classList.remove('warning');
        judgeResult.style.display = 'none';

        container.classList.remove('show');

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

            const guicaiSkill = this.skillManager.getPlayerSkill(p, 'guicai');
            if (guicaiSkill && p.hand.length > 0) {
                if (!p.isAI) {
                    const effectLabel = judgeEffectName ? `【${judgeEffectName}】` : '';
                    const result = await this.askForYesNo(
                        '鬼才',
                        `${effectLabel}判定原判定牌为【${card.getFullName()}】(${card.suit.name}${card.rank})，是否使用【鬼才】用一张手牌代替判定牌？`
                    );

                    if (result) {
                        const cardResult = await this.askForCardSelect(
                            '鬼才',
                            `${effectLabel}判定原判定牌：【${card.getFullName()}】(${card.suit.name}${card.rank})<br>请选择一张手牌作为新的判定牌`,
                            p.hand
                        );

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

            const guidaoSkill = this.skillManager.getPlayerSkill(p, 'guidao');
            const handBlackCards = p.hand.filter(c => c.isBlack());
            const equipBlackCards = Object.values(p.equips).filter(e => e && e.isBlack());
            const blackCards = [...handBlackCards, ...equipBlackCards];
            if (guidaoSkill && blackCards.length > 0 && !judgeModified) {
                if (!p.isAI) {
                    const effectLabel = judgeEffectName ? `【${judgeEffectName}】` : '';
                    const result = await this.askForYesNo(
                        '鬼道',
                        `${effectLabel}判定原判定牌为【${card.getFullName()}】(${card.suit.name}${card.rank})，是否使用【鬼道】用一张黑色牌替换判定牌？`
                    );

                    if (result) {
                        const cardResult = await this.askForCardSelect(
                            '鬼道',
                            `${effectLabel}判定原判定牌：【${card.getFullName()}】(${card.suit.name}${card.rank})<br>请选择一张黑色牌作为新的判定牌`,
                            blackCards
                        );
                        
                        if (cardResult.confirmed && cardResult.card) {
                            const oldCard = finalCard;
                            finalCard = cardResult.card;
                            const isEquipCard = Object.values(p.equips).includes(finalCard);
                            if (isEquipCard) {
                                const slot = Object.keys(p.equips).find(key => p.equips[key] === finalCard);
                                if (slot) await p.loseEquip(slot, this, 'skill');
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

        this.updateUI();
    }
    
    activateSkill(playerId, skillIndex) {
        if (typeof playerId === 'string' && !isNaN(Number(playerId))) {
            playerId = parseInt(playerId);
        }

        if (this.isOnlineMode && !this.canPerformAction('activateSkill')) {
            this.showTip('不是你的回合，无法发动技能！');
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
                });
                return;
            } else {
                this.showTip('该武将尚未登场，无法发动技能！');
                return;
            }
        }

        this.continueActivateSkill(player, skill, skillIndex);
    }
    
    continueActivateSkill(player, skill, skillIndex) {
        this.clearTargetSelection();
        this.selectedCard = null;
        document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));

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
    
    showSkillTargets(players, callback) {
        const targetIds = players.map(p => p.id);
        
        console.log(`[showSkillTargets] players: ${players.map(p => p.name).join(', ')}, callback: ${typeof callback}`);
        this.skillTargetIds = targetIds;
        this.skillTargetCallback = callback;
        console.log(`[showSkillTargets] skillTargetCallback set, skillTargetIds: ${targetIds.join(',')}`);
        
        this.players.forEach((player, index) => {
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
                    if (player && this.skillTargetIds && playerId !== null && this.skillTargetIds.includes(playerId)) {
                        this.skillTargetCallback(player);
                    }
                }
            };
            document.getElementById('main-area').addEventListener('click', this.skillTargetClickHandler);
        }
    }

    async askForTargetSelect(validTargets, tipMessage = '请选择目标') {
        return new Promise((resolve) => {
            this.showTip(tipMessage);
            this.showSkillTargets(validTargets, (target) => {
                this.clearTargetSelection();
                resolve(target);
            });
        });
    }
    
    clearSkillState() {
        this.activeSkill = null;
        this.skillTargets = [];
        this.skillStep = 0;
        this.clearTargetSelection();
    }

    async activateGuose(player, skill) {
        const handDiamondCards = player.hand.filter(c => c.suit === SUITS.DIAMOND);
        const equipDiamondCards = Object.values(player.equips).filter(e => e !== null && e.suit === SUITS.DIAMOND);
        const diamondCards = [...handDiamondCards, ...equipDiamondCards];
        if (diamondCards.length === 0) {
            this.showTip('你没有方块牌可以使用国色！');
            return;
        }

        this.activeSkill = { skill, player, type: 'guose' };
        this.skillStep = 1;

        const result = await this.askForCardSelect(
            '国色',
            '请选择一张方块牌当作【乐不思蜀】使用（包括手牌和装备牌）',
            diamondCards
        );

        if (!result.confirmed || !result.card) {
            this.clearSkillState();
            return;
        }

        this.activeSkill.selectedCard = result.card;
        this.skillStep = 2;

        this.showTip('请选择【乐不思蜀】的目标');
        const validTargets = this.players.filter(p => {
            if (p === player || p.isDead) return false;
            if (p.judging.some(j => j.key === 'lebusishu')) return false;
            const qianxun = p.skills.find(s => s.name === '谦逊');
            if (qianxun && p.canUseSkill(qianxun)) return false;
            return true;
        });

        if (validTargets.length === 0) {
            this.showTip('没有可选的目标！');
            this.clearSkillState();
            return;
        }

        this.showSkillTargets(validTargets, async (target) => {
            await this.executeGuose(player, skill, result.card, target);
        });
    }

    async executeGuose(player, skill, card, target) {
        this.log(`${player.name} 发动【国色】，将【${card.getFullName()}】当作【乐不思蜀】对 ${target.name} 使用`, 'skill');
        this.showSkillEffect(player, '国色', { targets: [target] });

        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [target.id],
                cardIds: [card.id],
                additionalData: {
                    cardId: card.id
                }
            });
            this.clearSkillState();
            skill.used = (skill.used || 0) + 1;
            this.updateUI();
            return;
        }

        const isEquipCard = Object.values(player.equips).includes(card);
        if (isEquipCard) {
            const slot = Object.keys(player.equips).find(key => player.equips[key] === card);
            if (slot) {
                await player.loseEquip(slot, this, 'guose');
            }
        } else {
            await player.useCardFromHand(card, this, { reason: 'use', toDiscardPile: false });
        }

        const originalCardInfo = { id: card.id, key: card.key, name: card.name, suit: card.suit, rank: card.rank };
        card.key = 'lebusishu';
        card.name = '乐不思蜀';
        card.data = { ...CARD_DATABASE['lebusishu'] };
        card.isConvertedCard = true;
        card.convertedBy = 'guose';
        card.convertedCards = [originalCardInfo];
        card.originalKey = originalCardInfo.key;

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
        
        this.showTip('请选择要交给手牌的目标角色');
        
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
        
        console.log(`[rendeSelectTarget] opening card select dialog, player.hand length: ${player.hand ? player.hand.length : 0}`);
        const result = await this.askForCardSelect(
            '仁德',
            `请选择要交给 ${target.name} 的牌`,
            player.hand,
            []
        );
        console.log(`[rendeSelectTarget] dialog result: confirmed=${result.confirmed}, card=${result.card ? result.card.name : 'null'}`);
        
        if (result.confirmed && result.card) {
            await this.executeRende(player, skill, target, result.card);
        } else {
            this.clearSkillState();
        }
    }
    
    async executeRende(player, skill, target, card) {
        if (typeof player.rendeCardsGiven === 'undefined') {
            player.rendeCardsGiven = 0;
        }
        const prevCount = player.rendeCardsGiven;

        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            const cardId = card.id;
            const targetId = target.id;
            
            this.log(`${player.name} 发动【仁德】，交给 ${target.name} 【${card.getFullName()}】`, 'skill');
            this.showSkillEffect(player, '仁德', { targets: [target] });
            
            this.broadcastAction({ 
                type: 'useSkill', 
                skillId: skillId, 
                skillName: skill.name, 
                targetIds: [targetId],
                cardIds: [cardId],
                additionalData: {}
            });
            
            this.clearSkillState();
            this.updateUI();
            return;
        }
        
        const playerHandBefore = player.hand.length;
        const targetHandBefore = target.hand.length;
        await player.giveCardFromHand(card, this, target, { reason: 'rende' });
        player.rendeCardsGiven++;
        
        this.log(`${player.name} 发动【仁德】，交给 ${target.name} 【${card.getFullName()}】${Utils.formatStateChange(player, { handBefore: playerHandBefore })}${Utils.formatStateChange(target, { handBefore: targetHandBefore })}`, 'skill');
        this.showSkillEffect(player, '仁德', { targets: [target] });
        
        if (prevCount < 2 && player.rendeCardsGiven >= 2 && player.hp < player.maxHp) {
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
            this.showSkillEffect(player, '激将', { targets: [target] });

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
                    
                    const shaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
                    const shaCard = helper.hand.find(c => shaKeys.includes(c.key));
                    const wushengSkill = this.skillManager.getPlayerSkill(helper, 'wusheng');
                    const longdanSkill = this.skillManager.getPlayerSkill(helper, 'longdan');

                    let foundCard = shaCard;

                    if (!foundCard && longdanSkill) {
                        foundCard = helper.findCard('shan');
                    }

                    if (!foundCard && wushengSkill) {
                        foundCard = helper.hand.find(c => c.isRed());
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
        
        const result = await this.askForCardSelect(
            '黄天',
            '请选择一张【闪】或【闪电】交给张角',
            shanOrShandian
        );
        
        if (result.confirmed && result.card) {
            const card = result.card;

            this.showSkillEffect(player, '黄天', { targets: [zhangjiaoPlayer] });

            if (this.isOnlineMode) {
                this.log(`${player.name} 发动【黄天】，将【${card.getFullName()}】交给 ${zhangjiaoPlayer.name}`, 'skill');
                const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
                this.broadcastAction({
                    type: 'useSkill',
                    skillId: skillId,
                    skillName: skill.name,
                    targetIds: [zhangjiaoPlayer.id],
                    cardIds: [card.id],
                    additionalData: {
                        cardId: card.id
                    }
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

        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            this.log(`${player.name} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】`, 'skill');
            this.showSkillEffect(player, '酒诗');
            skill.used = (skill.used || 0) + 1;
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
        
        this.showTip('请选择要制衡的牌（点击确定完成选择）');
        
        const allCards = [...handCards, ...equipCards];
        const result = await this.askForMultiCardSelect(
            '制衡',
            '请选择要制衡的牌',
            allCards,
            null
        );
        
        if (result.confirmed && result.cards.length > 0) {
            await this.executeZhiheng(player, skill, result.cards);
        } else {
            this.clearSkillState();
        }
    }
    
    async executeZhiheng(player, skill, cards) {
        const count = cards.length;
        
        const handCards = [];
        const equipCards = [];
        
        cards.forEach(card => {
            if (player.hand.includes(card)) {
                handCards.push(card);
            } else {
                equipCards.push(card);
            }
        });
        
        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            const cardIds = cards.map(c => c.id);
            
            this.log(`${player.name} 发动【制衡】，弃置 ${count} 张牌`, 'skill');
            this.showSkillEffect(player, '制衡');
            skill.used = (skill.used || 0) + 1;
            
            this.broadcastAction({ 
                type: 'useSkill', 
                skillId: skillId, 
                skillName: skill.name, 
                targetIds: [],
                cardIds: cardIds,
                additionalData: {}
            });
            
            this.clearSkillState();
            this.updateUI();
            return;
        }
        
        const handBefore = player.hand.length;
        for (const card of handCards) {
            await player.discardCard(card, this, { reason: 'zhiheng' });
        }
        
        for (const card of equipCards) {
            await player.discardCard(card, this, { reason: 'zhiheng' });
        }
        
        skill.used = (skill.used || 0) + 1;
        
        this.log(`${player.name} 发动【制衡】，弃置 ${count} 张牌${Utils.formatStateChange(player, { handBefore: handBefore })}`, 'skill');
        this.showSkillEffect(player, '制衡');
        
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

        this.activeSkill = { skill, player, type: 'fanjian', step: 'selectSuit', target };
        this.log(`${player.name} 发动【反间】`, 'skill');
        this.showSkillEffect(player, '反间', { targets: [target] });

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
                player.hand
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

        const chineseToSuitKey = {
            '红桃': 'heart',
            '方块': 'diamond',
            '黑桃': 'spade',
            '梅花': 'club'
        };

        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            this.log(`${player.name} 发动【反间】`, 'skill');
            this.showSkillEffect(player, '反间', { targets: [target] });

            const suitKeyToChinese = {
                'heart': '红桃', 'diamond': '方块', 'spade': '黑桃', 'club': '梅花'
            };
            const suitKeyToSymbol = {
                'heart': '♥', 'diamond': '♦', 'spade': '♠', 'club': '♣'
            };
            const suitKeyToColor = {
                'heart': '#e74c3c', 'diamond': '#e74c3c', 'spade': '#2c3e50', 'club': '#2c3e50'
            };
            const suitKey = chineseToSuitKey[guessedSuit] || guessedSuit;
            const suitLabel = suitKeyToChinese[suitKey] || guessedSuit;
            const suitSymbol = suitKeyToSymbol[suitKey] || '';
            const suitColor = suitKeyToColor[suitKey] || '#2c3e50';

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

            await new Promise(resolve => {
                setTimeout(() => {
                    suitBanner.classList.remove('visible');
                    setTimeout(() => {
                        if (suitBanner.parentNode) suitBanner.parentNode.removeChild(suitBanner);
                        resolve();
                    }, 500);
                }, 1500);
            });

            this.log(`${player.name} 展示了手牌：【${selectedCard.getFullName ? selectedCard.getFullName() : selectedCard.name}】`, 'system');

            await this.showRevealCardDialog({
                player,
                cards: [selectedCard],
                title: '反间 - 揭示手牌',
                context: 'fanjian',
                hint: `猜测花色：${suitLabel}`,
                autoCloseMs: 2000
            });

            const actualSuitKey = typeof selectedCard.suit === 'object' ? selectedCard.suit.name : selectedCard.suit;
            if (actualSuitKey !== suitKey) {
                this.log(`${target.name} 猜错花色，受到1点伤害`, 'system');
            } else {
                this.log(`${target.name} 猜对花色，免受伤害`, 'system');
            }

            skill.used = (skill.used || 0) + 1;
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [target.id],
                cardIds: [selectedCard.id],
                additionalData: {
                    suit: chineseToSuitKey[guessedSuit] || guessedSuit,
                    cardId: selectedCard.id
                }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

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
        
        const males = this.players.filter(p => p !== player && !p.isDead && 
            (p.heroData && p.heroData.gender === 'male'));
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
        
        const result = await this.askForCardSelect(
            '离间',
            '请选择要弃置的牌',
            player.hand,
            []
        );
        
        if (result.confirmed && result.card) {
            await this.executeLijian(player, skill, target1, target2, result.card);
        } else {
            this.clearSkillState();
        }
    }
    
    async executeLijian(player, skill, target1, target2, discardCard) {
        this.showSkillEffect(player, '离间', { targets: [target1, target2] });

        if (this.isOnlineMode) {
            this.log(`${player.name} 发动【离间】，弃置【${discardCard.getFullName()}】`, 'skill');
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [target1.id, target2.id],
                cardIds: [discardCard.id],
                additionalData: {
                    cardId: discardCard.id
                }
            });
            skill.used++;
            this.clearSkillState();
            this.updateUI();
            return;
        }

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

        const result = await this.askForMultiCardSelect(
            '乱击',
            '请选择两张相同花色的手牌',
            player.hand,
            2
        );

        if (result.confirmed && result.cards.length === 2) {
            if (result.cards[0].suit !== result.cards[1].suit) {
                this.showTip('必须选择两张相同花色的手牌！');
                this.clearSkillState();
                return;
            }
            await this.executeLuanji(player, skill, result.cards);
        } else {
            this.clearSkillState();
        }
    }

    async executeLuanji(player, skill, cards) {
        this.log(`${player.name} 发动【乱击】，将两张【${cards[0].getFullName()}】和【${cards[1].getFullName()}】当作【万箭齐发】使用`, 'skill');
        this.showSkillEffect(player, '乱击');

        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [],
                cardIds: cards.map(c => c.id),
                additionalData: {}
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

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

        const result = await this.askForCardSelect(
            '青囊',
            `请选择要弃置的手牌`,
            player.hand,
            []
        );

        if (result.confirmed && result.card) {
            await this.executeQingnang(player, skill, target, result.card);
        } else {
            this.clearSkillState();
        }
    }

    async executeQingnang(player, skill, target, discardCard) {
        this.showSkillEffect(player, '青囊', { targets: [target] });

        if (this.isOnlineMode) {
            this.log(`${player.name} 发动【青囊】，弃置【${discardCard.getFullName()}】`, 'skill');
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            skill.used = (skill.used || 0) + 1;
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [target.id],
                cardIds: [discardCard.id],
                additionalData: {
                    cardId: discardCard.id
                }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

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
        this.showSkillEffect(player, '苦肉');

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
        this.log(`${player.name} 对 ${target.name} 发动【天义】`, 'skill');
        this.showSkillEffect(player, '天义', { targets: [target] });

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
            player.tianyiActive = true;
            player.tianyiWon = true;
        } else {
            this.log(`${player.name} 拼点失败！本回合不能使用【杀】`, 'skill');
            player.shaDisabled = true;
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

        // 选择第一张手牌
        const result1 = await this.askForCardSelect(
            '结姻',
            `请选择第一张手牌弃置`,
            player.hand,
            []
        );

        if (!result1.confirmed || !result1.card) {
            this.clearSkillState();
            return;
        }

        const firstCard = result1.card;
        const remainingCards = player.hand.filter(c => c !== firstCard);

        // 选择第二张手牌
        const result2 = await this.askForCardSelect(
            '结姻',
            `请选择第二张手牌弃置`,
            remainingCards,
            []
        );

        if (!result2.confirmed || !result2.card) {
            this.clearSkillState();
            return;
        }

        const secondCard = result2.card;
        await this.executeJieyin(player, skill, target, [firstCard, secondCard]);
    }

    async executeJieyin(player, skill, target, discardCards) {
        this.log(`${player.name} 发动【结姻】`, 'skill');
        this.showSkillEffect(player, '结姻', { targets: [target] });

        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            skill.used = (skill.used || 0) + 1;
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [target.id],
                cardIds: discardCards.map(c => c.id),
                additionalData: {
                    cardIds: discardCards.map(c => c.id)
                }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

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
        
        const cardResult = await this.askForCardSelect(
            '定品',
            `请选择一张手牌弃置（需与本回合使用/弃置的牌类别不同）`,
            availableCards,
            []
        );
        
        if (!cardResult.confirmed || !cardResult.card) {
            this.clearSkillState();
            return;
        }
        
        await this.executeDingpin(player, skill, target, cardResult.card);
    }

    async executeDingpin(player, skill, target, card) {
        this.log(`${player.name} 发动【定品】`, 'skill');
        this.showSkillEffect(player, '定品', { targets: [target] });

        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [target.id],
                cardIds: [card.id],
                additionalData: {
                    cardId: card.id
                }
            });
            this.clearSkillState();
            this.updateUI();
            return;
        }

        skill.used++;
        
        const handBefore = player.hand.length;
        await player.discardCard(card, this, { reason: 'dingpin' });
        
        if (!player.discardedCardTypesThisTurn) player.discardedCardTypesThisTurn = [];
        if (!player.discardedCardTypesThisTurn.includes(card.type)) {
            player.discardedCardTypesThisTurn.push(card.type);
        }
        
        this.log(`${player.name} 弃置了【${card.getFullName()}】${Utils.formatStateChange(player, { handBefore })}`, 'card');
        
        const judgeCard = this.deck.draw(1)[0];
        
        const container = document.getElementById('judge-animation-container');
        const judgeCardEl = document.getElementById('judge-card');
        const judgeCardFront = document.getElementById('judge-card-front');
        const judgeResult = document.getElementById('judge-result');
        const judgeInfo = document.getElementById('judge-info');
        
        if (container && judgeCardEl && judgeCardFront) {
            // 设置判定信息
            if (judgeInfo) {
                judgeInfo.textContent = `${player.name} 正在进行【定品】判定`;
                judgeInfo.style.display = 'block';
            }
            
            judgeCardFront.innerHTML = this.renderCardFront(judgeCard);
            judgeCardEl.classList.remove('flipped');
            if (judgeResult) judgeResult.style.display = 'none';
            container.classList.add('show');
            
            await Utils.delay(500);
            judgeCardEl.classList.add('flipped');
            await Utils.delay(1500);
        }
        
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
        
        if (container) container.classList.remove('show');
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
        
        const confirm = await this.askForYesNo('乱武', `是否发动【乱武】？这将令除你外的所有角色依次对与其距离最近的角色使用一张【杀】，无法做到者失去1点体力。`);
        
        if (confirm) {
            this.log(`${player.name} 发动【乱武】`, 'skill');
            this.showSkillEffect(player, '乱武');

            if (this.isOnlineMode) {
                const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
                skill.used = (skill.used || 0) + 1;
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

            await this.skillManager.executeLuanwu(this, player);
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
        
        // 选择黑色锦囊牌
        const blackTrickCards = result.blackTrickCards;
        
        const cardResult = await this.askForCardSelect(
            '灭计',
            '请选择一张黑色锦囊牌置于牌堆顶',
            blackTrickCards,
            []
        );
        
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
        this.showSkillEffect(player, '灭计', { targets: [target] });

        if (this.isOnlineMode) {
            const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
            skill.used = (skill.used || 0) + 1;
            this.broadcastAction({
                type: 'useSkill',
                skillId: skillId,
                skillName: skill.name,
                targetIds: [target.id],
                cardIds: [cardResult.card.id],
                additionalData: {
                    cardId: cardResult.card.id
                }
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
        
        const confirm = await this.askForYesNo('焚城', `是否发动【焚城】？这将令所有其他角色依次选择弃置至少X张牌或受到2点火焰伤害（X为其上家弃置的牌数+1）。`);
        
        if (confirm) {
            this.log(`${player.name} 发动【焚城】`, 'skill');
            this.showSkillEffect(player, '焚城');

            if (this.isOnlineMode) {
                const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
                skill.used = (skill.used || 0) + 1;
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
            const longdanShaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
            const usedLongdan = hasLongdan && longdanShaKeys.includes(response.card.key);
            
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
            animationDelay = 2000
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
            const result = await this.askForCardSelect(
                skillName,
                prompt,
                player.hand,
                []
            );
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
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'pindian-overlay';
            document.body.appendChild(overlay);

            const container = document.createElement('div');
            container.className = 'pindian-container';

            const suitMap = {
                'spade': SUITS.SPADE,
                'heart': SUITS.HEART,
                'club': SUITS.CLUB,
                'diamond': SUITS.DIAMOND
            };

            const initiatorSuit = suitMap[initiatorCard.suit] || SUITS.SPADE;
            const targetSuit = suitMap[targetCard.suit] || SUITS.SPADE;

            const initiatorArea = document.createElement('div');
            initiatorArea.className = 'pindian-player';
            const initiatorTypeKey = (initiatorCard.type || 'basic').toUpperCase();
            const initiatorTypeIcon = GAME_CONSTANTS.CARD_TYPE_ICONS[initiatorTypeKey] || '';
            initiatorArea.innerHTML = `
                <div class="pindian-player-name">${initiator.name}</div>
                <div class="pindian-card left" id="pindian-card-initiator">
                    <div class="pindian-card-front">
                        <div class="pindian-card-suit ${initiatorSuit.color}">${initiatorSuit.name}</div>
                        <div class="pindian-card-rank">${initiatorCard.rank}</div>
                        <div class="pindian-card-name">${initiatorCard.name}</div>
                        <div class="pindian-card-type">${initiatorTypeIcon}</div>
                    </div>
                    <div class="pindian-card-back" style="background: url('images/cards/kapaibeimian.jpg') center/cover; border-radius: 10px;"></div>
                </div>
            `;

            const vsArea = document.createElement('div');
            vsArea.className = 'pindian-vs';
            vsArea.textContent = 'VS';

            const targetArea = document.createElement('div');
            targetArea.className = 'pindian-player';
            const targetTypeKey = (targetCard.type || 'basic').toUpperCase();
            const targetTypeIcon = GAME_CONSTANTS.CARD_TYPE_ICONS[targetTypeKey] || '';
            targetArea.innerHTML = `
                <div class="pindian-player-name">${target.name}</div>
                <div class="pindian-card right" id="pindian-card-target">
                    <div class="pindian-card-front">
                        <div class="pindian-card-suit ${targetSuit.color}">${targetSuit.name}</div>
                        <div class="pindian-card-rank">${targetCard.rank}</div>
                        <div class="pindian-card-name">${targetCard.name}</div>
                        <div class="pindian-card-type">${targetTypeIcon}</div>
                    </div>
                    <div class="pindian-card-back" style="background: url('images/cards/kapaibeimian.jpg') center/cover; border-radius: 10px;"></div>
                </div>
            `;

            container.appendChild(initiatorArea);
            container.appendChild(vsArea);
            container.appendChild(targetArea);
            document.body.appendChild(container);

            soundManager.playSkill();

            setTimeout(() => {
                const initiatorCardEl = document.getElementById('pindian-card-initiator');
                const targetCardEl = document.getElementById('pindian-card-target');
                if (initiatorCardEl) initiatorCardEl.classList.add('flipped');
                if (targetCardEl) targetCardEl.classList.add('flipped');

                soundManager.playConfirm();
            }, 800);

            setTimeout(() => {
                overlay.remove();
                container.remove();
                resolve(true);
            }, 2500);
        });
    }

    async showPindianResult(winner, isTie, initiator, target) {
        return new Promise((resolve) => {
            const resultEl = document.createElement('div');
            resultEl.className = 'pindian-result';

            if (isTie) {
                resultEl.classList.add('tie');
                resultEl.textContent = '平局！';
            } else if (winner && initiator && winner.name === initiator.name) {
                resultEl.classList.add('win');
                resultEl.textContent = `${initiator.name} 胜！`;
            } else {
                resultEl.classList.add('lose');
                resultEl.textContent = `${target.name} 胜！`;
            }

            document.body.appendChild(resultEl);

            if (isTie) {
                soundManager.playCancel();
            } else {
                soundManager.playVictory();
            }

            setTimeout(() => {
                resultEl.remove();
                resolve(true);
            }, 1500);
        });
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
                const cardResult = await this.askForCardSelect(
                    '悲歌',
                    '请选择要弃置的牌（手牌或装备）',
                    allCards,
                    []
                );
                if (cardResult.confirmed && cardResult.card) {
                    useBeige = true;
                    discardCard = cardResult.card;
                    isEquipCard = equipCards.includes(discardCard);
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
            await beigePlayer.discardCard(discardCard, this, { reason: 'beige' });

            this.log(`${beigePlayer.name} 发动【悲歌】，弃置【${discardCard.getFullName()}】${Utils.formatStateChange(beigePlayer, { handBefore: beigeHandBefore })}`, 'skill');
            this.showSkillEffect(beigePlayer, '悲歌');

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
                            for (let i = 0; i < maxDiscard; i++) {
                                const cards = getSourceCards();
                                if (cards.length === 0) break;
                                const cardResult = await this.askForCardSelect(
                                    '悲歌',
                                    `判定结果为梅花！请选择第${i + 1}张要弃置的牌（共需${maxDiscard}张，包括手牌和装备）`,
                                    cards,
                                    []
                                );
                                if (cardResult.confirmed && cardResult.card) {
                                    await source.discardCard(cardResult.card, this, { reason: 'beige' });
                                    discardedCount++;
                                } else {
                                    break;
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
        // 创建一个取消按钮
        const cancelBtn = document.createElement('button');
        cancelBtn.id = 'tuxi-cancel-btn';
        cancelBtn.textContent = '取消';
        cancelBtn.style.cssText = `
            position: fixed;
            bottom: 150px;
            left: 50%;
            transform: translateX(-50%);
            padding: 10px 30px;
            background: rgba(139, 69, 19, 0.9);
            border: 2px solid #ffd700;
            border-radius: 10px;
            color: white;
            font-size: 16px;
            cursor: pointer;
            z-index: 1000;
        `;
        cancelBtn.onclick = () => {
            cancelBtn.remove();
            onCancel();
        };
        document.body.appendChild(cancelBtn);
        
        // 保存引用以便清理
        this.tuxiCancelBtn = cancelBtn;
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
        if (document.getElementById('response-dialog')) return;

        const dialog = document.createElement('div');
        dialog.id = 'response-dialog';
        dialog.className = 'response-dialog hidden';

        dialog.innerHTML = `
            <div class="response-title">需要响应</div>
            <div class="response-message" id="response-message">请选择是否响应</div>
            <div class="response-cards" id="response-cards"></div>
            <div class="response-buttons">
                <button class="response-btn confirm" id="response-confirm" onclick="game.confirmResponse()">确定</button>
                <button class="response-btn cancel" id="response-cancel" onclick="game.cancelResponse()">取消</button>
            </div>
            <div class="response-timer" id="response-timer"></div>
        `;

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
    
    drawTargetLines(sourcePlayer, targetPlayers, currentCardX, currentCardY) {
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
                const sourceRect = sourceEl.getBoundingClientRect();
                const sourceX = sourceRect.left + sourceRect.width / 2;
                const sourceY = sourceRect.top + sourceRect.height / 2;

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

                const playerRect = playerEl.getBoundingClientRect();
                const targetX = playerRect.left + playerRect.width / 2;
                const targetY = playerRect.top + playerRect.height / 2;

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
        return new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer || !fromElement) {
                resolve();
                return;
            }
            
            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';
            
            flyingCard.innerHTML = this.renderCardFront(card);
            
            const fromRect = fromElement.getBoundingClientRect();
            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const centerX = window.innerWidth / 2 - 40;
            const centerY = window.innerHeight / 2 - 56;
            
            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;
            
            animationLayer.appendChild(flyingCard);
            
            let animationFrameId;
            const updateLines = () => {
                const rect = flyingCard.getBoundingClientRect();
                const currentX = rect.left + rect.width / 2;
                const currentY = rect.top + rect.height / 2;
                this.drawTargetLines(sourcePlayer, targetPlayers, currentX, currentY);
                animationFrameId = requestAnimationFrame(updateLines);
            };
            animationFrameId = requestAnimationFrame(updateLines);
            
            setTimeout(() => {
                flyingCard.style.left = `${centerX}px`;
                flyingCard.style.top = `${centerY}px`;
                flyingCard.classList.add('card-highlight');
                
                setTimeout(() => {
                    if (toElement) {
                        const toRect = toElement.getBoundingClientRect();
                        const endX = toRect.left + toRect.width / 2 - 40;
                        const endY = toRect.top + toRect.height / 2 - 56;
                        
                        flyingCard.style.left = `${endX}px`;
                        flyingCard.style.top = `${endY}px`;
                        flyingCard.style.transform = 'scale(0.5)';
                        flyingCard.style.opacity = '0';
                    }
                    
                    setTimeout(() => {
                        cancelAnimationFrame(animationFrameId);
                        flyingCard.remove();
                        this.clearTargetLines();
                        resolve();
                    }, 600);
                }, 300);
            }, 100);
        });
    }
    
    async animateCardFlyFromTo(card, fromElement, toElement, duration = 1000) {
        return new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer || !fromElement || !toElement) {
                resolve();
                return;
            }
            
            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';
            
            flyingCard.innerHTML = this.renderCardFront(card);
            
            const fromRect = fromElement.getBoundingClientRect();
            const toRect = toElement.getBoundingClientRect();
            
            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const endX = toRect.left + toRect.width / 2 - 40;
            const endY = toRect.top + toRect.height / 2 - 56;
            
            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;
            
            animationLayer.appendChild(flyingCard);
            
            setTimeout(() => {
                flyingCard.style.left = `${endX}px`;
                flyingCard.style.top = `${endY}px`;
                flyingCard.classList.add('card-highlight');
                
                setTimeout(() => {
                    flyingCard.style.transform = 'scale(0.5)';
                    flyingCard.style.opacity = '0';
                    
                    setTimeout(() => {
                        flyingCard.remove();
                        resolve();
                    }, 600);
                }, duration);
            }, 100);
        });
    }
    
    animateDiscardCard(card, playerOrElement, duration = 800) {
        if (!card) return;
        const animationLayer = document.getElementById('card-animation-layer');
        const discardArea = document.getElementById('discard-area');
        if (!animationLayer || !discardArea) return;

        let playerElement;
        if (playerOrElement instanceof HTMLElement) {
            playerElement = playerOrElement;
        } else if (playerOrElement && typeof playerOrElement === 'object') {
            playerElement = this.getPlayerElement(playerOrElement);
        }

        if (!playerElement) return;

        const flyingCard = document.createElement('div');
        flyingCard.className = 'flying-card';

        const cardData = card.suit
            ? { name: card.name || card.key || '?', suit: typeof card.suit === 'string' ? { name: card.suit, color: { spade: '#333', club: '#333', heart: '#c44', diamond: '#c44' }[card.suit] || '#888' } : (card.suit || { name: '?', color: '#888' }), rank: card.rank || '?' }
            : card;

        flyingCard.innerHTML = this.renderCardFront(cardData);

        const fromRect = playerElement.getBoundingClientRect();
        const discardRect = discardArea.getBoundingClientRect();

        const startX = fromRect.left + fromRect.width / 2 - 40;
        const startY = fromRect.top + fromRect.height / 2 - 56;
        const endX = discardRect.left + discardRect.width / 2 - 40;
        const endY = discardRect.top + discardRect.height / 2 - 56;

        flyingCard.style.left = `${startX}px`;
        flyingCard.style.top = `${startY}px`;

        animationLayer.appendChild(flyingCard);

        requestAnimationFrame(() => {
            flyingCard.style.transition = `all ${duration}ms ease-in`;
            flyingCard.style.left = `${endX}px`;
            flyingCard.style.top = `${endY}px`;
            flyingCard.style.opacity = '0.3';
            flyingCard.style.transform = 'scale(0.4)';

            setTimeout(() => {
                if (flyingCard.parentNode) flyingCard.remove();
            }, duration + 100);
        });
    }

    animateDiscardCardFaceDown(card, playerOrElement, duration = 800) {
        if (!playerOrElement) return;
        const animationLayer = document.getElementById('card-animation-layer');
        const discardArea = document.getElementById('discard-area');
        if (!animationLayer || !discardArea) return;

        let playerElement;
        if (playerOrElement instanceof HTMLElement) {
            playerElement = playerOrElement;
        } else if (playerOrElement && typeof playerOrElement === 'object') {
            playerElement = this.getPlayerElement(playerOrElement);
        }

        if (!playerElement) return;

        const flyingCard = document.createElement('div');
        flyingCard.className = 'flying-card';

        flyingCard.innerHTML = this.renderCardBack();

        const fromRect = playerElement.getBoundingClientRect();
        const discardRect = discardArea.getBoundingClientRect();

        const startX = fromRect.left + fromRect.width / 2 - 40;
        const startY = fromRect.top + fromRect.height / 2 - 56;
        const endX = discardRect.left + discardRect.width / 2 - 40;
        const endY = discardRect.top + discardRect.height / 2 - 56;

        flyingCard.style.left = `${startX}px`;
        flyingCard.style.top = `${startY}px`;

        animationLayer.appendChild(flyingCard);

        requestAnimationFrame(() => {
            flyingCard.style.transition = `all ${duration}ms ease-in`;
            flyingCard.style.left = `${endX}px`;
            flyingCard.style.top = `${endY}px`;
            flyingCard.style.opacity = '0.3';
            flyingCard.style.transform = 'scale(0.4)';

            setTimeout(() => {
                if (flyingCard.parentNode) flyingCard.remove();
            }, duration + 100);
        });
    }

    async animateCardTransfer(card, fromPlayer, toPlayer) {
        return new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer) {
                resolve();
                return;
            }
            
            const fromElement = this.getPlayerElement(fromPlayer);
            const toElement = this.getPlayerElement(toPlayer);
            
            if (!fromElement || !toElement) {
                resolve();
                return;
            }
            
            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';
            
            flyingCard.innerHTML = this.renderCardFront(card);
            
            const fromRect = fromElement.getBoundingClientRect();
            const toRect = toElement.getBoundingClientRect();
            
            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const endX = toRect.left + toRect.width / 2 - 40;
            const endY = toRect.top + toRect.height / 2 - 56;
            
            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;
            
            animationLayer.appendChild(flyingCard);
            
            setTimeout(() => {
                flyingCard.style.left = `${endX}px`;
                flyingCard.style.top = `${endY}px`;
                flyingCard.classList.add('card-highlight');
                
                setTimeout(() => {
                    flyingCard.style.transform = 'scale(0.5)';
                    flyingCard.style.opacity = '0';

                    setTimeout(() => {
                        flyingCard.remove();
                        resolve();
                    }, 500);
                }, 800);
            }, 100);
        });
    }

    async animateCardTransferFaceDown(card, fromPlayer, toPlayer) {
        return new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer) {
                resolve();
                return;
            }

            const fromElement = this.getPlayerElement(fromPlayer);
            const toElement = this.getPlayerElement(toPlayer);

            if (!fromElement || !toElement) {
                resolve();
                return;
            }

            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';

            flyingCard.innerHTML = this.renderCardBack();

            const fromRect = fromElement.getBoundingClientRect();
            const toRect = toElement.getBoundingClientRect();

            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const endX = toRect.left + toRect.width / 2 - 40;
            const endY = toRect.top + toRect.height / 2 - 56;

            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;

            animationLayer.appendChild(flyingCard);

            setTimeout(() => {
                flyingCard.style.left = `${endX}px`;
                flyingCard.style.top = `${endY}px`;
                flyingCard.classList.add('card-highlight');

                setTimeout(() => {
                    flyingCard.style.transform = 'scale(0.5)';
                    flyingCard.style.opacity = '0';

                    setTimeout(() => {
                        flyingCard.remove();
                        resolve();
                    }, 500);
                }, 800);
            }, 100);
        });
    }

    async showCardUseAnimation(card, playerElement) {
        return this.animateCardFly(card, playerElement, null, 1000);
    }
    
    async showCardToDiscardAnimation(card, fromElement) {
        const discardArea = document.getElementById('discard-area');
        return this.animateCardFly(card, fromElement, discardArea, 1000);
    }

    async discardJudgeCard(card, player, reason = 'judge') {
        await this.deck.discard(card, { type: 'player', player, from: 'judging' }, 'judge');
    }

    async animateCardsToDiscard(cards, fromElement) {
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
            flyingCard.style.transform = `rotate(${angle}deg)`;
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
            element.style.transform = `rotate(${angle * 0.5}deg) scale(0.6)`;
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
        const handCount = player.handCardCount !== undefined ? player.handCardCount : (player.hand ? player.hand.length : 0);

        if (handCount === 0) {
            return `
                <div class="opponent-hand"></div>
                <div class="opponent-card-count">手牌: 0</div>
            `;
        }

        if (this.testMode) {
            const displayCount = Math.min(player.hand ? player.hand.length : 0, 10);
            let cardsHtml = '';
            for (let i = 0; i < displayCount; i++) {
                const card = player.hand[i];
                const suitColor = card.suit.color;
                cardsHtml += `<div class="opponent-card-front" style="background: rgba(245,240,220,0.9); border: none; color: ${suitColor}; font-size: 10px; display: flex; flex-direction: column; justify-content: center; align-items: center; line-height: 1.2;">
                    <span style="font-size: 9px;">${card.suit.name}${card.rank}</span>
                    <span style="font-weight: bold;">${card.name}</span>
                </div>`;
            }
            if (handCount > 10) {
                cardsHtml += `<div class="opponent-card-front" style="background: rgba(245,240,220,0.9); border: none; color: #8b4513; font-size: 10px; display: flex; justify-content: center; align-items: center;">+${handCount - 10}</div>`;
            }
            return `
                <div class="opponent-hand test-mode">
                    ${cardsHtml}
                </div>
                <div class="opponent-card-count" style="color: #ffa500;">[测试] 手牌: ${handCount}</div>
            `;
        }

        const displayCount = Math.min(handCount, 10);
        let cardsHtml = '';
        for (let i = 0; i < displayCount; i++) {
            cardsHtml += '<div class="opponent-card-back"></div>';
        }

        return `
            <div class="opponent-hand">
                ${cardsHtml}
            </div>
            <div class="opponent-card-count">手牌: ${handCount}</div>
        `;
    }
    
    renderHandCards() {
        const handArea = document.getElementById('hand-area');
        handArea.innerHTML = '';
        
        if (!this.humanPlayer) return;
        
        let inner = handArea.querySelector('.hand-area-inner');
        if (!inner) {
            inner = document.createElement('div');
            inner.className = 'hand-area-inner';
            handArea.appendChild(inner);
        } else {
            inner.innerHTML = '';
        }
        
        this.humanPlayer.hand.forEach((card, index) => {
            if (!card) return;
            
            const cardEl = document.createElement('div');
            
            const isZhangbaSelected = this.activeSkill && this.activeSkill.type === 'zhangba' && 
                                      this.zhangbaSelectedCards && this.zhangbaSelectedCards.some(c => c.id === card.id);
            
            cardEl.className = `hand-card${isZhangbaSelected ? ' selected' : ''}`;
            cardEl.style.pointerEvents = 'auto';
            cardEl.style.cursor = 'pointer';
            
            let usageHint = '';
        const cardData = card.data || CARD_DATABASE[card.key];
        switch(cardData ? cardData.usageType : null) {
                case CARD_USAGE_TYPES.SELF:
                    usageHint = '自我使用';
                    break;
                case CARD_USAGE_TYPES.TARGET:
                    usageHint = '选择目标';
                    break;
                case CARD_USAGE_TYPES.AOE:
                    usageHint = '群体效果';
                    break;
                case CARD_USAGE_TYPES.RESPONSE:
                    usageHint = '响应使用';
                    break;
                case CARD_USAGE_TYPES.DELAY:
                    usageHint = '延时锦囊';
                    break;
            }
            
            const description = cardData ? cardData.description : '';
            cardEl.title = `${card.name} [${usageHint}]\n${description}`;
            
            const cardFrontHtml = this.renderCardFront(card);
            cardEl.innerHTML = cardFrontHtml;
            
            cardEl.onclick = () => this.selectCard(cardEl, card);
            inner.appendChild(cardEl);
        });
        
        if (this.activeSkill && this.activeSkill.type === 'zhangba') {
            const allHandCards = inner.querySelectorAll('.hand-card');
            allHandCards.forEach(el => {
                el.style.pointerEvents = 'auto';
                el.style.cursor = 'pointer';
                el.style.opacity = '1';
            });
        }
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
        const config = GAME_CONSTANTS.PLAYER_PANEL_STYLE;
        const defaultHero = config.defaultDarkHero || 'images/heroes/wujiangbeimian.jpg';

        if (!config.heroImageEnabled) {
            return '';
        }

        const factionClass = player.faction ? `faction-${player.faction}` : '';
        const opacity = config.heroImageOpacity || 0.5;

        if (player.isDualHeroMode) {
            const heroInfo = player.getHeroInfoForDisplay(isSelf);
            const primaryHero = heroInfo.primary;
            const secondaryHero = heroInfo.secondary;

            const primaryImg = this._normalizePath(
                (primaryHero.revealed || isSelf) && primaryHero.data && primaryHero.data.avatar
                    ? primaryHero.data.avatar
                    : defaultHero
            );
            const secondaryImg = this._normalizePath(
                (secondaryHero.revealed || isSelf) && secondaryHero.data && secondaryHero.data.avatar
                    ? secondaryHero.data.avatar
                    : defaultHero
            );



            const html = `<div class="hero-background-layer" style="position:absolute;top:0;left:0;right:0;bottom:0;display:flex;z-index:0;pointer-events:none;opacity:${opacity};"><div class="hero-bg-primary ${primaryHero.revealed || isSelf ? '' : 'hero-background-default'}" style="flex:1;background-image:url('${primaryImg}');background-size:cover;background-position:center;background-repeat:no-repeat;"></div><div class="hero-bg-secondary ${secondaryHero.revealed || isSelf ? '' : 'hero-background-default'}" style="flex:1;background-image:url('${secondaryImg}');background-size:cover;background-position:center;background-repeat:no-repeat;"></div></div><div class="faction-gradient-layer ${factionClass}" style="position:absolute;top:0;left:0;right:0;bottom:0;z-index:1;pointer-events:none;opacity:0.15;"></div><div class="hero-vignette-layer" style="position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(ellipse at center,transparent 40%,rgba(0,0,0,0.5) 100%);z-index:1;pointer-events:none;"></div>`;
            return html;
        } else {
            const heroAvatar = this._normalizePath(player.hero && player.hero.avatar ? player.hero.avatar : defaultHero);

            const html = `<div class="hero-background-layer" style="position:absolute;top:0;left:0;right:0;bottom:0;background-image:url('${heroAvatar}');background-size:cover;background-position:center;background-repeat:no-repeat;opacity:${opacity};z-index:0;pointer-events:none;"></div><div class="faction-gradient-layer ${factionClass}" style="position:absolute;top:0;left:0;right:0;bottom:0;z-index:1;pointer-events:none;opacity:0.15;"></div><div class="hero-vignette-layer" style="position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(ellipse at center,transparent 40%,rgba(0,0,0,0.5) 100%);z-index:1;pointer-events:none;"></div>`;
            return html;
        }
    }
    
    renderPlayerPanel(container, player, isActive) {
        const existingPanel = container.querySelector('.player-panel');
        const isSelf = this.humanPlayer && player.id === this.humanPlayer.id;
        
        if (existingPanel && container._lastRenderedPlayerId === player.id) {
            this._updatePlayerPanelInPlace(existingPanel, player, isActive, isSelf, container);
            return;
        }
        
        const reason = !existingPanel ? '首次渲染' : `玩家ID变更(${container._lastRenderedPlayerId}→${player.id})`;
        // 全量重建玩家面板
        this._buildPlayerPanelFull(container, player, isActive, isSelf);
        
        if (this.isOnlineMode && this.playerSlotMap && this.playerSlotMap[player.id] !== undefined) {
            const slotIndex = this.playerSlotMap[player.id];
            this._ensureSlotPositionClass(container, slotIndex, this.players.length);
        }
    }
    
    /**
     * 增量更新：只修改变化的子区域，不销毁重建DOM
     */
    _updatePlayerPanelInPlace(panel, player, isActive, isSelf, container) {
        
        panel.classList.toggle('active', isActive);
        panel.classList.toggle('dead', !!player.isDead);
        panel.classList.toggle('chained', !!(player.chained && !player.isDead));
        panel.classList.toggle('flipped', !!(player.flipped && !player.isDead));
        
        // 2v2模式：更新队伍边框
        if (this.gameMode === '2v2' && player.team) {
            panel.classList.toggle('team-blue', player.team === 'blue');
            panel.classList.toggle('team-red', player.team === 'red');
        } else {
            panel.classList.remove('team-blue', 'team-red');
        }
        
        // 更新双武将模式标记
        panel.classList.toggle('has-dual-hero', !!player.isDualHeroMode);
        
        // 确保面板有hero-image-mode类
        if (!panel.classList.contains('hero-image-mode')) {
            panel.classList.add('hero-image-mode');
        }

        // 确保内容层元素有内联z-index样式（CSS选择器可能不生效）
        const contentZIndex = 'position:relative;z-index:2;';
        const playerHeader = panel.querySelector('.player-header');
        if (playerHeader && (!playerHeader.style.zIndex || playerHeader.style.zIndex === '')) {
            playerHeader.style.cssText = contentZIndex;
        }
        const playerInfoEl = panel.querySelector('.player-info');
        if (playerInfoEl && (!playerInfoEl.style.zIndex || playerInfoEl.style.zIndex === '')) {
            playerInfoEl.style.cssText = contentZIndex;
        }
        const hpBarEl = panel.querySelector('.hp-bar');
        if (hpBarEl && (!hpBarEl.style.zIndex || hpBarEl.style.zIndex === '')) {
            hpBarEl.style.cssText = contentZIndex;
        }
        const equipAreaEl = panel.querySelector('.equip-area');
        if (equipAreaEl && (!equipAreaEl.style.zIndex || equipAreaEl.style.zIndex === '')) {
            equipAreaEl.style.cssText = contentZIndex;
        }
        const skillAreaEl = panel.querySelector('.skill-area');
        if (skillAreaEl && (!skillAreaEl.style.zIndex || skillAreaEl.style.zIndex === '')) {
            skillAreaEl.style.cssText = contentZIndex;
        }

        // 更新头像图片（而不是移除）
        const existingAvatar = panel.querySelector('.hero-avatar');
        const existingDualContainer = panel.querySelector('.dual-hero-avatar-container');
        
        if (player.isDualHeroMode) {
            // 双武将模式
            const heroInfo = player.getHeroInfoForDisplay(isSelf);
            const primaryHero = heroInfo.primary;
            const secondaryHero = heroInfo.secondary;
            
            const primaryImg = (primaryHero.revealed || isSelf) && primaryHero.data && primaryHero.data.avatar
                ? this._normalizePath(primaryHero.data.avatar)
                : this._normalizePath('images/heroes/wujiangbeimian.jpg');
            const secondaryImg = (secondaryHero.revealed || isSelf) && secondaryHero.data && secondaryHero.data.avatar
                ? this._normalizePath(secondaryHero.data.avatar)
                : this._normalizePath('images/heroes/wujiangbeimian.jpg');
            
            if (existingDualContainer) {
                const primaryEl = existingDualContainer.querySelector('.dual-hero-avatar.primary');
                const secondaryEl = existingDualContainer.querySelector('.dual-hero-avatar.secondary');
                if (primaryEl) primaryEl.style.backgroundImage = `url('${primaryImg}')`;
                if (secondaryEl) secondaryEl.style.backgroundImage = `url('${secondaryImg}')`;
            } else {
                // 单武将头像存在，需要替换为双武将头像
                if (existingAvatar) existingAvatar.remove();
                const headerEl = panel.querySelector('.player-header');
                if (headerEl) {
                    const primaryName = (primaryHero.revealed || isSelf) && primaryHero.data ? primaryHero.data.name : '?';
                    const secondaryName = (secondaryHero.revealed || isSelf) && secondaryHero.data ? secondaryHero.data.name : '?';
                    const dualHtml = `<div class="dual-hero-avatar-container"><div class="dual-hero-avatar primary" style="background-image:url('${primaryImg}');background-size:cover;background-position:center;cursor:pointer;" onclick="game.showHeroInfo('${player.id}', '${HERO_SLOT.PRIMARY}')"><span style="display:none;">${primaryName[0]}</span></div><div class="dual-hero-avatar secondary" style="background-image:url('${secondaryImg}');background-size:cover;background-position:center;cursor:pointer;" onclick="game.showHeroInfo('${player.id}', '${HERO_SLOT.SECONDARY}')"><span style="display:none;">${secondaryName[0]}</span></div></div>`;
                    headerEl.insertAdjacentHTML('afterbegin', dualHtml);
                }
            }
        } else {
            // 单武将模式
            const heroAvatar = this._normalizePath(player.hero && player.hero.avatar ? player.hero.avatar : 'images/heroes/wujiangbeimian.jpg');
            
            if (existingAvatar) {
                existingAvatar.style.backgroundImage = `url('${heroAvatar}')`;
            } else if (existingDualContainer) {
                existingDualContainer.remove();
                const headerEl = panel.querySelector('.player-header');
                if (headerEl) {
                    const heroName = player.hero && player.hero.name ? player.hero.name : (player.name || '?');
                    const avatarHtml = `<div class="hero-avatar" style="background-image:url('${heroAvatar}');background-size:cover;background-position:center;cursor:pointer;" onclick="game.showHeroInfo('${player.id}', null)"><span style="display:none;">${heroName[0]}</span></div>`;
                    headerEl.insertAdjacentHTML('afterbegin', avatarHtml);
                }
            }
        }
        
        // 清理残留的 selectable/selected-target 类（这些类不在增量更新中管理，
        // 如果在目标选择后被 updateUI 调用，需要确保清除）
        // 但如果当前正在选择卡牌目标或技能目标，则保留这些类
        const isCardTarget = this.cardTargetIds && this.cardTargetIds.includes(player.id);
        const isSkillTarget = this.skillTargetIds && this.skillTargetIds.includes(player.id);
        if (!isCardTarget && !isSkillTarget) {
            panel.classList.remove('selectable', 'selected-target');
            panel.removeAttribute('data-skill-target');
        }
        
        // 3. 更新横置指示器可见性
        const chainEl = panel.querySelector('.chain-indicator');
        if (chainEl) chainEl.style.display = (player.chained && !player.isDead) ? 'block' : 'none';
        
        // 3.5 更新翻面指示器可见性
        const flipEl = panel.querySelector('.flip-indicator');
        if (flipEl) flipEl.style.display = (player.flipped && !player.isDead) ? 'block' : 'none';
        
        // 3. 更新计时器可见性
        const timerEl = panel.querySelector('.turn-timer');
        if (timerEl) timerEl.style.display = isActive ? 'block' : 'none';
        
        // 4. 更新HP条
        const hpBar = panel.querySelector('.hp-bar');
        const isAnDualHero = (player.isDualHeroMode && player.dualHeroSubMode === 'an') || 
                             (this.isDualHeroMode && this.dualHeroSubMode === 'an');
        const effectiveMaxHp = player.maxHp > 0 ? player.maxHp : (isAnDualHero ? 3 : 4);
        const effectiveHp = (player.hp !== undefined && player.hp !== null) ? Math.max(0, player.hp) : effectiveMaxHp;
        if (hpBar && (container._lastRenderedHp !== effectiveHp || container._lastRenderedMaxHp !== effectiveMaxHp)) {

            let hpHtml = '';
            for (let i = 0; i < effectiveMaxHp; i++) {
                hpHtml += `<div class="hp-point ${i >= effectiveHp ? 'lost' : ''}"></div>`;
            }
            hpBar.innerHTML = hpHtml;
        }
        
        // 5. 更新装备区域
        const equipArea = panel.querySelector('.equip-area');
        if (equipArea) {
            const lastEquipsKey = container._lastRenderedEquipsKey || '';
            const currentEquipsKey = this._getEquipsKey(player);
            if (lastEquipsKey !== currentEquipsKey) {
                equipArea.innerHTML = this._buildEquipsHtml(player, isSelf);
            }
        }
        
        // 6. 更新对手手牌
        const handCount = player.handCardCount !== undefined ? player.handCardCount : (player.hand ? player.hand.length : 0);
        if (!player.isDead) {
            let handArea = panel.querySelector('.opponent-hand');
            let handCountEl = panel.querySelector('.opponent-card-count');
            
            // 如果手牌区域不存在（可能之前手牌为0或已死亡），需要创建
            if (!handArea) {
                const equipAreaEl = panel.querySelector('.equip-area');
                if (equipAreaEl) {
                    equipAreaEl.insertAdjacentHTML('afterend', this.renderOpponentHand(player));
                    handArea = panel.querySelector('.opponent-hand');
                    handCountEl = panel.querySelector('.opponent-card-count');
                }
            }
            
            if (handCountEl) {
                handCountEl.textContent = `手牌: ${handCount}`;
            }
            if (handArea && !this.testMode) {
                const displayCount = Math.min(handCount, 10);
                let cardsHtml = '';
                for (let i = 0; i < displayCount; i++) {
                    cardsHtml += '<div class="opponent-card-back"></div>';
                }
                handArea.innerHTML = cardsHtml;
            }
        } else {
            // 玩家已死亡，移除手牌显示
            const handArea = panel.querySelector('.opponent-hand');
            const handCountEl = panel.querySelector('.opponent-card-count');
            if (handArea) handArea.remove();
            if (handCountEl) handCountEl.remove();
        }
        
        // 7. 更新判定区域
        const lastJudgingKey = container._lastRenderedJudgingKey || '';
        const currentJudgingKey = this._getJudgingKey(player);
        if (lastJudgingKey !== currentJudgingKey) {
            // 移除旧的判定区域
            const oldJudging = panel.querySelector('.judging-area');
            if (oldJudging) oldJudging.remove();
            // 添加新的判定区域（如果有）
            const judgingHtml = this._buildJudgingHtml(player);
            if (judgingHtml) {
                // 插入到chain-indicator之后（如果存在），否则panel开头
                const chainIndicator = panel.querySelector('.chain-indicator');
                if (chainIndicator) {
                    chainIndicator.insertAdjacentHTML('afterend', judgingHtml);
                } else {
                    panel.insertAdjacentHTML('afterbegin', judgingHtml);
                }
            }
        }
        
        // 8. 更新技能区域
        const lastSkillsKey = container._lastRenderedSkillsKey || '';
        const currentSkillsKey = this._getSkillsKey(player);
        if (lastSkillsKey !== currentSkillsKey) {
            const oldSkillArea = panel.querySelector('.skill-area');
            if (oldSkillArea) oldSkillArea.remove();
            const skillsHtml = this._buildSkillsHtml(player, isSelf);
            if (skillsHtml) {
                panel.insertAdjacentHTML('beforeend', skillsHtml);
                const newSkillArea = panel.querySelector('.skill-area');
                if (newSkillArea) {
                    newSkillArea.style.cssText = 'position:relative;z-index:2;';
                }
            }
        }
        
        // 9. 更新玩家名称/阵营（名称变化很少，但保险起见检查）
        const heroNameEl = panel.querySelector('.hero-name');
        if (heroNameEl) {
            const displayName = this._getPlayerDisplayName(player, isSelf);
            if (heroNameEl.textContent !== displayName) {
                heroNameEl.textContent = displayName;
            }
        }
        
        // 10. 更新身份/阵营徽章（死亡揭示身份等场景）
        const lastRoleKey = container._lastRenderedRoleKey || '';
        const currentRoleKey = this._getRoleKey(player, isSelf);
        if (lastRoleKey !== currentRoleKey) {
            const heroNameRow = panel.querySelector('.hero-name-row');
            if (heroNameRow) {
                // 移除旧的徽章
                heroNameRow.querySelectorAll('.role-badge, .role-badge-team, .role-badge-unknown, .role-badge-mark').forEach(el => el.remove());
                // 添加新徽章
                const badgeHtml = this._buildRoleBadgeHtml(player, isSelf);
                if (badgeHtml) {
                    heroNameRow.insertAdjacentHTML('beforeend', badgeHtml);
                }
            }
        }
        
        // 11. 更新头像区域（heroKey变化时重建头像）
        const lastHeroKey = container._lastRenderedHeroKey || '';
        const currentHeroKey = player.heroKey || '';
        const lastDualHeroState = container._lastRenderedDualHeroState || '';
        const currentDualHeroState = player.isDualHeroMode
            ? (player.heroes || []).map(h => `${h.key}:${h.status}`).join(',')
            : '';
        if (lastHeroKey !== currentHeroKey || lastDualHeroState !== currentDualHeroState) {
            const headerEl = panel.querySelector('.player-header');
            if (headerEl) {
                const oldRevealBtns = headerEl.querySelectorAll('.reveal-hero-btn');
                oldRevealBtns.forEach(btn => btn.remove());

                if (player.isDualHeroMode && isSelf) {
                    let revealHtml = '';
                    if (player.dualHeroSubMode === 'an') {
                        const hiddenHeroes = player.heroes.filter(h => h.status === HERO_STATUS.HIDDEN);
                        for (const hh of hiddenHeroes) {
                            const slotLabel = hh.slot === HERO_SLOT.PRIMARY ? '主将' : '副将';
                            const heroName = hh.data ? hh.data.name : slotLabel;
                            revealHtml += `<button class="reveal-hero-btn" onclick="event.stopPropagation(); game.requestRevealHero('${player.id}', '${hh.slot}')">亮出${slotLabel}：${heroName}</button>`;
                        }
                    } else {
                        const heroInfo = player.getHeroInfoForDisplay(isSelf);
                        const secondaryHero = heroInfo.secondary;
                        if (!secondaryHero.revealed) {
                            revealHtml += `<button class="reveal-hero-btn" onclick="event.stopPropagation(); game.revealSecondaryHero('${player.id}')">登场副将</button>`;
                        }
                    }
                    if (revealHtml) {
                        headerEl.insertAdjacentHTML('afterbegin', revealHtml);
                    }
                }
            }
        }
        
        // 每次增量更新都刷新武将背景层 - 确保与当前player状态完全一致
        const oldBgLayers = panel.querySelectorAll('.hero-background-layer, .faction-gradient-layer, .hero-vignette-layer');
        oldBgLayers.forEach(el => el.remove());
        
        const heroBackgroundHtml = this._buildHeroBackgroundHtml(player, isSelf);
        if (heroBackgroundHtml) {
            panel.insertAdjacentHTML('afterbegin', heroBackgroundHtml);
        }
        
        // 更新阵营徽章
        const factionBadge = panel.querySelector('.faction-badge');
        if (factionBadge) {
            const newFactionClass = player.faction ? `faction-${player.faction}` : 'faction-unknown';
            const newFactionName = { wei: '魏', shu: '蜀', wu: '吴', qun: '群' }[player.faction] || '未选择';
            factionBadge.className = `faction-badge ${newFactionClass}`;
            factionBadge.textContent = newFactionName;
        }
        
        // 更新缓存
        container._lastRenderedHp = effectiveHp;
        container._lastRenderedMaxHp = effectiveMaxHp;
        container._lastRenderedActive = isActive;
        container._lastRenderedDead = player.isDead;
        container._lastRenderedChained = player.chained;
        container._lastRenderedHandCount = handCount;
        container._lastRenderedEquipsKey = this._getEquipsKey(player);
        container._lastRenderedJudgingKey = currentJudgingKey;
        container._lastRenderedSkillsKey = currentSkillsKey;
        container._lastRenderedRoleKey = currentRoleKey;
        container._lastRenderedHeroKey = currentHeroKey;
        container._lastRenderedDualHeroState = currentDualHeroState;
    }
    
    /**
     * 全量构建：首次渲染，创建完整面板HTML
     */
    _buildPlayerPanelFull(container, player, isActive, isSelf) {

        const savedPositionClasses = [];
        if (container.classList.contains('player-position')) {
            container.classList.forEach(cls => {
                if (cls !== 'player-position' && cls !== 'player-panel') {
                    savedPositionClasses.push(cls);
                }
            });
        }
        
        const hasAvatarShake = !player.isDead && player.shaking;
        
        const factionClass = player.faction ? `faction-${player.faction}` : 'faction-unknown';
        const factionName = { wei: '魏', shu: '蜀', wu: '吴', qun: '群' }[player.faction] || '未选择';
        
        let hpHtml = '';
        const isAnDualHero = (player.isDualHeroMode && player.dualHeroSubMode === 'an') || 
                             (this.isDualHeroMode && this.dualHeroSubMode === 'an');
        const effectiveMaxHp = player.maxHp > 0 ? player.maxHp : (isAnDualHero ? 3 : 4);
        const effectiveHp = (player.hp !== undefined && player.hp >= 0) ? player.hp : effectiveMaxHp;
        for (let i = 0; i < effectiveMaxHp; i++) {
            hpHtml += `<div class="hp-point ${i >= effectiveHp ? 'lost' : ''}"></div>`;
        }
        
        const equipsHtml = this._buildEquipsHtml(player, isSelf);
        const judgingHtml = this._buildJudgingHtml(player);
        const skillsHtml = this._buildSkillsHtml(player, isSelf);
        const roleTeamBadge = this._buildRoleBadgeHtml(player, isSelf);
        
        let extraClasses = '';
        if (player.flipped && !player.isDead) extraClasses += ' flipped';
        if (player.chained && !player.isDead) extraClasses += ' chained';
        
        // 2v2模式：添加队伍边框类
        if (this.gameMode === '2v2' && player.team) {
            extraClasses += player.team === 'blue' ? ' team-blue' : ' team-red';
        }
        
        let avatarHtml = '';
        const displayName = this._getPlayerDisplayName(player, isSelf);
        
        if (player.isDualHeroMode) {
            const heroInfo = player.getHeroInfoForDisplay(isSelf);
            const primaryHero = heroInfo.primary;
            const secondaryHero = heroInfo.secondary;
            
            // 双武将模式：显示两个头像
            const primaryImg = (primaryHero.revealed || isSelf) && primaryHero.data && primaryHero.data.avatar
                ? this._normalizePath(primaryHero.data.avatar)
                : this._normalizePath('images/heroes/wujiangbeimian.jpg');
            const secondaryImg = (secondaryHero.revealed || isSelf) && secondaryHero.data && secondaryHero.data.avatar
                ? this._normalizePath(secondaryHero.data.avatar)
                : this._normalizePath('images/heroes/wujiangbeimian.jpg');
            const primaryName = (primaryHero.revealed || isSelf) && primaryHero.data ? primaryHero.data.name : '?';
            const secondaryName = (secondaryHero.revealed || isSelf) && secondaryHero.data ? secondaryHero.data.name : '?';
            
            avatarHtml = `<div class="dual-hero-avatar-container"><div class="dual-hero-avatar primary" style="background-image:url('${primaryImg}');background-size:cover;background-position:center;cursor:pointer;" onclick="game.showHeroInfo('${player.id}', '${HERO_SLOT.PRIMARY}')"><span style="display:none;">${primaryName[0]}</span></div><div class="dual-hero-avatar secondary" style="background-image:url('${secondaryImg}');background-size:cover;background-position:center;cursor:pointer;" onclick="game.showHeroInfo('${player.id}', '${HERO_SLOT.SECONDARY}')"><span style="display:none;">${secondaryName[0]}</span></div></div>`;
            
            if (isSelf && player.dualHeroSubMode === 'an') {
                const hiddenHeroes = player.heroes.filter(h => h.status === HERO_STATUS.HIDDEN);
                if (hiddenHeroes.length > 0) {
                    if (hiddenHeroes.length === 2) {
                        // 两个武将都未亮将，显示一个按钮弹出选择
                        avatarHtml += `
                            <button class="reveal-hero-btn" onclick="event.stopPropagation(); game.showRevealHeroChoice('${player.id}')">
                                亮出武将
                            </button>
                        `;
                    } else {
                        // 只有一个武将未亮将，直接显示该按钮
                        for (const hh of hiddenHeroes) {
                            const slotLabel = hh.slot === HERO_SLOT.PRIMARY ? '主将' : '副将';
                            const heroName = hh.data ? hh.data.name : slotLabel;
                            avatarHtml += `
                                <button class="reveal-hero-btn" onclick="event.stopPropagation(); game.requestRevealHero('${player.id}', '${hh.slot}')">
                                    亮出${slotLabel}：${heroName}
                                </button>
                            `;
                        }
                    }
                }
            } else if (isSelf) {
                if (!secondaryHero.revealed) {
                    avatarHtml += `
                        <button class="reveal-hero-btn" onclick="event.stopPropagation(); game.revealSecondaryHero('${player.id}')">
                            登场副将
                        </button>
                    `;
                }
            }
        } else {
            // 单武将模式
            const heroAvatar = this._normalizePath(player.hero && player.hero.avatar ? player.hero.avatar : 'images/heroes/wujiangbeimian.jpg');
            const heroName = player.hero && player.hero.name ? player.hero.name : (player.name || '?');
            avatarHtml = `<div class="hero-avatar" style="background-image:url('${heroAvatar}');background-size:cover;background-position:center;cursor:pointer;" onclick="game.showHeroInfo('${player.id}', null)"><span style="display:none;">${heroName[0]}</span></div>`;
        }

        // 横置状态指示器 - 始终渲染但通过CSS控制可见性，避免高度跳动
        const chainIndicatorHtml = '<div class="chain-indicator" title="铁索连环" style="display:' + (player.chained && !player.isDead ? 'block' : 'none') + ';"></div>';
        
        // 翻面状态指示器 - 始终渲染但通过CSS控制可见性
        const flipIndicatorHtml = '<div class="flip-indicator" title="翻面" style="display:' + (player.flipped && !player.isDead ? 'block' : 'none') + ';"></div>';
        
        // 当前玩家回合计时器 - 始终渲染但通过CSS控制可见性
        const timerHtml = `<div class="turn-timer normal" id="turn-timer-${player.id}" style="display:${isActive ? 'block' : 'none'};">⏱</div>`;
        
        const heroBackgroundHtml = this._buildHeroBackgroundHtml(player, isSelf);


        container.innerHTML = `
            <div class="player-panel hero-image-mode ${isActive ? 'active' : ''} ${player.isDead ? 'dead' : ''}${extraClasses}${player.isDualHeroMode ? ' has-dual-hero' : ''}" data-player-id="${player.id}">
                ${heroBackgroundHtml}
                ${chainIndicatorHtml}
                ${judgingHtml}
                ${timerHtml}
                <div class="player-header" style="position:relative;z-index:2;">
                    ${avatarHtml}
                    ${flipIndicatorHtml}
                    <div class="player-info" data-player-name="${player.customName || player.name}" style="position:relative;z-index:2;">
                        <div class="hero-name-row">
                            <div class="hero-name">${displayName}</div>
                            <span class="faction-badge ${factionClass}">${factionName}</span>
                            ${roleTeamBadge}
                        </div>
                        <div class="hp-bar" style="position:relative;z-index:2;">${hpHtml}</div>
                    </div>
                </div>
                <div class="equip-area" style="position:relative;z-index:2;">${equipsHtml}</div>
                ${!player.isDead ? this.renderOpponentHand(player) : ''}
                ${skillsHtml}
            </div>
        `;
        
        // 防御性恢复：确保 innerHTML 替换后容器的位置类仍然存在
        // （正常情况下 innerHTML 不影响容器自身的类，但做防御性检查以防万一）
        if (savedPositionClasses.length > 0) {
            if (!container.classList.contains('player-position')) {
                container.classList.add('player-position');
            }
            for (const cls of savedPositionClasses) {
                if (!container.classList.contains(cls)) {
                    container.classList.add(cls);
                }
            }
        }
        
        // 缓存渲染状态用于增量更新
        container._lastRenderedPlayerId = player.id;
        container._lastRenderedHp = effectiveHp;
        container._lastRenderedMaxHp = effectiveMaxHp;
        container._lastRenderedActive = isActive;
        container._lastRenderedDead = player.isDead;
        container._lastRenderedChained = player.chained;
        container._lastRenderedHandCount = player.handCardCount !== undefined ? player.handCardCount : (player.hand ? player.hand.length : 0);
        container._lastRenderedEquipsKey = this._getEquipsKey(player);
        container._lastRenderedJudgingKey = this._getJudgingKey(player);
        container._lastRenderedSkillsKey = this._getSkillsKey(player);
        container._lastRenderedRoleKey = this._getRoleKey(player, isSelf);
        container._lastRenderedHeroKey = player.heroKey || '';
        container._lastRenderedDualHeroState = player.isDualHeroMode
            ? (player.heroes || []).map(h => `${h.key}:${h.status}`).join(',')
            : '';
        
        if (this.testMode && player.isAI && !player.isDead) {
            const panelEl = container.querySelector('.player-panel');
            if (panelEl) {
                panelEl.style.cursor = 'pointer';
                panelEl.addEventListener('click', (e) => {
                    if (e.target.closest('.skill-btn') || e.target.closest('.equip-slot') || e.target.closest('.role-badge') || e.target.closest('.reveal-hero-btn')) {
                        return;
                    }
                    this.outputAIStrategy(player);
                });
            }
        }
    }
    
    /**
     * 验证并修复面板容器的位置类完整性
     * 防止在濒死/恢复等状态切换过程中位置类被意外移除
     */
    _verifyPositionClasses(panel, playerIndex) {
        if (!this.positionMap || !this.playerLayouts) return;
        
        const count = this.players.length;
        const layout = this.gameMode === 'identity' ? this.playerLayouts[count] : 
                       (this.playerLayouts[count] || this.playerLayouts[Math.min(count, 8)]);
        if (!layout || playerIndex >= layout.length) return;
        
        const expectedPositionClass = layout[playerIndex];
        
        // 检查是否包含 player-position 基类
        if (!panel.classList.contains('player-position')) {
            panel.classList.add('player-position');
        }
        
        // 检查是否包含正确的位置类
        if (!panel.classList.contains(expectedPositionClass)) {
            // 移除所有可能的位置类
            const allPositionClasses = ['bottom', 'top', 'left', 'right', 'top-left', 'top-right', 
                'top-center-left', 'top-center-right', 'bottom-left', 'bottom-right', 
                'left-top', 'left-bottom', 'right-top', 'right-bottom'];
            allPositionClasses.forEach(cls => panel.classList.remove(cls));
            // 添加正确的位置类
            panel.classList.add(expectedPositionClass);
        }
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
        const simpleLayouts = {
            2: ['bottom', 'top'],
            3: ['bottom', 'right', 'top'],
            4: ['bottom', 'right', 'top', 'left']
        };
        const layout = simpleLayouts[playerCount] || this.playerLayouts[playerCount];
        if (!layout || slotIndex >= layout.length) return;
        
        const expectedClass = layout[slotIndex];
        
        if (!panel.classList.contains('player-position')) {
            panel.classList.add('player-position');
        }
        if (!panel.classList.contains(expectedClass)) {
            const allPositionClasses = ['bottom', 'top', 'left', 'right', 'top-left', 'top-right', 
                'top-center-left', 'top-center-right', 'bottom-left', 'bottom-right', 
                'left-top', 'left-bottom', 'right-top', 'right-bottom'];
            allPositionClasses.forEach(cls => panel.classList.remove(cls));
            panel.classList.add(expectedClass);
        }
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
        const slots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        return slots.map(s => {
            const e = player.equips[s];
            return e ? `${s}:${e.key}:${e.name}` : `${s}:empty`;
        }).join('|');
    }
    
    /**
     * 生成判定区的hash key用于变化检测
     */
    _getJudgingKey(player) {
        if (!player.judging || player.judging.length === 0) return 'none';
        return player.judging.map(c => c ? c.key : 'null').join('|');
    }
    
    /**
     * 生成技能区的hash key用于变化检测
     */
    _getSkillsKey(player) {
        const displaySkills = player.isDualHeroMode ? player.getRevealedSkills() : player.skills;
        if (displaySkills.length === 0) return 'none';
        return displaySkills.map(s => `${s.name}:${s.type}:${s.used || 0}:${s.hidden ? 'h' : 'v'}`).join('|');
    }
    
    /**
     * 获取玩家显示名称
     */
    _getPlayerDisplayName(player, isSelf) {
        if (player.isDualHeroMode) {
            const heroInfo = player.getHeroInfoForDisplay(isSelf);
            const primaryHero = heroInfo.primary;
            const secondaryHero = heroInfo.secondary;
            const isAnMode = player.dualHeroSubMode === 'an';

            let primaryName;
            if (isAnMode && !primaryHero.revealed && !isSelf) {
                primaryName = '???';
            } else {
                primaryName = primaryHero.data ? primaryHero.data.name : '?';
            }

            let secondaryName;
            if (secondaryHero.revealed || isSelf) {
                secondaryName = secondaryHero.data ? secondaryHero.data.name : '?';
            } else {
                secondaryName = '?';
            }

            return `${primaryName}/${secondaryName}`;
        }
        return player.name;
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
        let equipsHtml = '';
        ['weapon', 'armor', 'horseMinus', 'horsePlus'].forEach((slot) => {
            const equip = player.equips[slot];
            const slotName = { weapon: '武', armor: '防', horseMinus: '-1', horsePlus: '+1' }[slot];
            
            const isHumanPlayer = this.humanPlayer && player.id === this.humanPlayer.id;
            const canUseZhangba = equip && equip.key === 'zhangba' && isHumanPlayer &&
                                  this.phase === 'play' && player.hand.length >= 2 && player.canUseSha();
            
            if (equip) {
                let equipClasses = 'equip-slot filled';
                let onclick = '';
                let clickHandler = '';
                if (equip.key === 'zhangba' && isHumanPlayer && this.phase === 'play') {
                    if (canUseZhangba) {
                        equipClasses += ' zhangba-active';
                        onclick = ` onclick="game.useZhangba('${player.id}')"`;
                    } else {
                        equipClasses += ' zhangba-inactive';
                        clickHandler = ` onclick="game.showEquipDetail('${player.id}', '${slot}')"`;
                    }
                } else {
                    clickHandler = ` onclick="game.showEquipDetail('${player.id}', '${slot}')"`;
                }
                equipsHtml += `<div class="${equipClasses}" title="${equip.name || '未知'}"${onclick}${clickHandler}>${(equip.name || '?')[0]}</div>`;
            } else {
                equipsHtml += `<div class="equip-slot">${slotName}</div>`;
            }
        });
        return equipsHtml;
    }
    
    /**
     * 构建判定区HTML
     */
    _buildJudgingHtml(player) {
        if (!player.judging || player.judging.length === 0) return '';
        let judgingHtml = '<div class="judging-area">';
        player.judging.forEach(card => {
            if (!card) return;
            let cardClass = 'judging-card';
            let cardText = card.name ? card.name[0] : '?';
            const suitName = card.suit && typeof card.suit === 'object' ? card.suit.name : '';
            const rank = card.rank || '';
            const suitRankText = suitName && rank ? `${suitName}${rank}` : '';
            
            if (card.key === 'lebusishu') {
                cardClass += ' judging-lebusishu';
            } else if (card.key === 'bingliang') {
                cardClass += ' judging-bingliang';
            } else if (card.key === 'shandian') {
                cardClass += ' judging-shandian';
                cardText = '闪电';
            }
            
            const titleParts = [card.name || '未知'];
            if (suitRankText) titleParts.push(suitRankText);
            const titleText = titleParts.join(' ');
            judgingHtml += `<div class="${cardClass}" title="${titleText}">${suitRankText ? `<span class="judging-card-suitrank">${suitRankText}</span>` : ''}<span class="judging-card-name">${cardText}</span></div>`;
        });
        judgingHtml += '</div>';
        return judgingHtml;
    }
    
    /**
     * 构建技能区HTML
     */
    _buildSkillsHtml(player, isSelf) {
        const displaySkills = player.isDualHeroMode ? player.getRevealedSkills() : player.skills;
        if (displaySkills.length === 0) return '';
        
        let primarySkills = [];
        let secondarySkills = [];
        
        if (player.isDualHeroMode) {
            displaySkills.forEach((skill) => {
                const originalIndex = player.skills.indexOf(skill);
                if (skill.slot === HERO_SLOT.SECONDARY) {
                    secondarySkills.push({ skill, index: originalIndex });
                } else {
                    primarySkills.push({ skill, index: originalIndex });
                }
            });
        } else {
            player.skills.forEach((skill, index) => {
                primarySkills.push({ skill, index });
            });
        }
        
        const renderSkillItem = (skill, skillIndex) => {
            if (!skill) return '';
            const skillType = skill.type || 'passive';
            const skillTrigger = skill.trigger || '';
            
            const canActivate = skillTrigger === 'phaseUse' && !player.isAI;
            const isUsed = skill.used >= (skill.limit || Infinity);
            const isLimited = skillType === 'limited';
            
            let btnText = isLimited ? '限定' : '发动';
            let usedLabel = '';
            if (isUsed) {
                usedLabel = `<span class="used-label">已使用</span>`;
            }
            
            let skillHiddenClass = '';
            if (player.isDualHeroMode && skill.hidden) {
                skillHiddenClass = ' skill-hidden';
            }
            
            let skillUsedClass = isUsed ? ' skill-used' : '';
            let skillLimitedClass = isLimited ? ' skill-limited' : '';
            
            if (canActivate && !isUsed) {
                return `
                    <div class="skill-item ${skillType} skill-activatable${skillLimitedClass}${skillHiddenClass}" title="${skill.description}" onclick="event.stopPropagation(); game.activateSkill('${player.id}', ${skillIndex})">
                        <span class="skill-name">${skill.name}</span>
                        <span class="skill-action">${btnText}</span>
                    </div>
                `;
            } else {
                return `
                    <div class="skill-item ${skillType}${skillUsedClass}${skillLimitedClass}${skillHiddenClass}" title="${skill.description}">
                        <span class="skill-name">${skill.name}${usedLabel}</span>
                        ${canActivate ? `<span class="skill-action used">${isUsed ? (isLimited ? '已用' : '已用') : btnText}</span>` : ''}
                    </div>
                `;
            }
        };
        
        let skillsHtml = '';
        if (player.isDualHeroMode && (primarySkills.length > 0 || secondarySkills.length > 0)) {
            skillsHtml = `<div class="skill-area dual-hero-skills">`;
            skillsHtml += `<div class="skill-column primary-skills">`;
            primarySkills.forEach(({ skill, index }) => {
                skillsHtml += renderSkillItem(skill, index);
            });
            skillsHtml += `</div>`;
            if (secondarySkills.length > 0) {
                skillsHtml += `<div class="skill-column secondary-skills">`;
                secondarySkills.forEach(({ skill, index }) => {
                    skillsHtml += renderSkillItem(skill, index);
                });
                skillsHtml += `</div>`;
            }
            skillsHtml += `</div>`;
        } else {
            skillsHtml = `<div class="skill-area">`;
            primarySkills.forEach(({ skill, index }) => {
                skillsHtml += renderSkillItem(skill, index);
            });
            skillsHtml += `</div>`;
        }
        return skillsHtml;
    }
    
    /**
     * 生成身份/阵营徽章的hash key用于变化检测
     */
    _getRoleKey(player, isSelf) {
        if (this.gameMode === '2v2' && player.role && player.team) {
            return `2v2:${player.role}:${player.team}`;
        } else if (this.gameMode === 'identity' && player.role) {
            const showRole = player.role === 'lord' || player.isDead || this.gameState === 'ended' || this.testMode || isSelf;
            if (showRole) {
                return `id:${player.role}:shown`;
            } else if (player.roleMark) {
                return `id:${player.roleMark}:mark`;
            } else {
                return `id:unknown`;
            }
        }
        return 'none';
    }
    
    /**
     * 构建身份/阵营徽章HTML
     */
    _buildRoleBadgeHtml(player, isSelf) {
        if (this.gameMode === '2v2' && player.role && player.team) {
            const teamClass = player.team === 'blue' ? 'team-blue' : 'team-red';
            const teamName = player.team === 'blue' ? '蓝队' : '红队';
            return ` <span class="role-badge-team ${teamClass}">${teamName}</span>`;
        } else if (this.gameMode === 'identity' && player.role) {
            const roleNames = {
                lord: '主公',
                loyalist: '忠臣',
                rebel: '反贼',
                traitor: '内奸'
            };
            const roleClasses = {
                lord: 'role-lord',
                loyalist: 'role-loyalist',
                rebel: 'role-rebel',
                traitor: 'role-traitor'
            };
            const showRole = player.role === 'lord' || player.isDead || this.gameState === 'ended' || this.testMode || isSelf;
            if (showRole) {
                return ` <span class="role-badge ${roleClasses[player.role]}">${roleNames[player.role]}</span>`;
            } else if (player.roleMark) {
                return ` <span class="role-badge ${roleClasses[player.roleMark]} role-badge-mark" onclick="game.showRoleMarkSelector('${player.id}', event)" title="点击修改身份标记">${roleNames[player.roleMark]}</span>`;
            } else {
                return ` <span class="role-badge-unknown" onclick="game.showRoleMarkSelector('${player.id}', event)" title="点击标记身份">?</span>`;
            }
        }
        return '';
    }
    
    revealSecondaryHero(playerId, force = false) {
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
        
        const secondaryHero = player.getSecondaryHero();
        if (player.revealHero(HERO_SLOT.SECONDARY, this)) {
            this.log(`${player.name} 的副将登场！`, 'skill');
            this.showSkillEffect(player, '登场', { heroKey: secondaryHero ? secondaryHero.key : null });
            this.updateUI();
            return true;
        }
        return false;
    }
    
    requestRevealHero(playerId, slot) {
        const player = this.players.find(p => p.id === playerId);
        if (!player || !player.isDualHeroMode) return;
        
        if (this.isOnlineMode) {
            if (this.networkAdapter) {
                this.networkAdapter.sendRevealHero(slot);
            }
            return;
        }
        
        this.revealHeroBySlot(playerId, slot);
    }
    
    revealHeroBySlot(playerId, slot) {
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
            
            // 播放亮将动画
            const heroType = slot === HERO_SLOT.PRIMARY ? 'primary' : 'secondary';
            if (heroInfo.data) {
                this.playRevealHeroAnimation(player, heroInfo.data, heroType).catch(err => {
                    console.warn('[Game] 亮将动画播放失败:', err);
                });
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
            this.requestRevealHero(playerId, hiddenHeroes[0].slot);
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
            this.requestRevealHero(playerId, HERO_SLOT.PRIMARY);
        } else if (choice === 'secondary' && secondaryHero) {
            this.requestRevealHero(playerId, HERO_SLOT.SECONDARY);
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

    startTurnTimer() {
        // 重置时间
        this.turnTimeLeft = 60;
        
        // 更新显示
        this.updateTurnTimerDisplay();
        
        // 启动计时器
        this.turnTimer = setInterval(() => {
            this.turnTimeLeft--;
            this.updateTurnTimerDisplay();
            
            if (this.turnTimeLeft <= 0) {
                this.stopTurnTimer();
                // 时间到，自动结束回合
                if (this.isOnlineMode && this.isLocalPlayerTurn()) {
                    this.showTip('时间到！自动结束回合');
                    this.endTurn();
                }
            }
        }, 1000);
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
            modeEl.textContent = modeLabel + (modeNames[this.gameMode] || this.gameMode || '自由');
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
            const xingshang = p.skills.find(s => s.name === '行殇');
            if (xingshang && p.canUseSkill(xingshang)) {
                let useXingshang = false;
                if (!p.isAI) {
                    const result = await this.askForYesNo('行殇', `是否发动【行殇】，获得 ${deadPlayer.name} 的所有牌？`);
                    if (result) useXingshang = true;
                } else {
                    useXingshang = true;
                }
                
                if (useXingshang) {
                    const allCards = [];
                    allCards.push(...deadPlayer.hand);
                    Object.values(deadPlayer.equips).forEach(equip => {
                        if (equip) allCards.push(equip);
                    });
                    
                    const handBefore = p.hand.length;
                    deadPlayer.hand = [];
                    deadPlayer.handCardCount = 0;
                    deadPlayer.equips = { weapon: null, armor: null, horseMinus: null, horsePlus: null };
                    
                    p.gainCards(allCards);
                    this.log(`${p.name} 发动【行殇】，获得了 ${deadPlayer.name} 的 ${allCards.length} 张牌${Utils.formatStateChange(p, { handBefore })}`, 'skill');
                    this.showSkillEffect(p, '行殇');
                    this.updateUI();
                }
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
            this.log(`${deadPlayer.name} 发动【断肠】！`, 'skill');
            this.showSkillEffect(deadPlayer, '断肠');
            
            killer.skills.forEach(s => s.locked = true);
            this.log(`${killer.name} 失去所有武将技能！`, 'skill');
            
            this.updateUI();
        }
    }
    
    async nextTurn() {
        do {
            this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.players.length;
            if (this.currentPlayerIndex === this.roundStartIndex) {
                this.turnCount++;
            }
        } while (this.players[this.currentPlayerIndex].isDead && !this.checkGameEnd());
        
        if (!this.checkGameEnd()) {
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
            p.tianyiActive = false;
            p.tianyiWon = false;
            p.shaDisabled = false;
        }
        
        await this.triggerTiming('turnEndBefore', { player });
        await this.triggerTiming('turnEndOn', { player });
        await this.triggerTiming('turnEndAfter', { player });
        
        if (!this.isOnlineMode) {
            await this.nextTurn();
        }
    }
    
    checkGameEnd() {
        const alivePlayers = this.players.filter(p => !p.isDead);
        
        if (this.gameMode === 'identity') {
            const aliveLord = alivePlayers.find(p => p.role === 'lord');
            const aliveLoyalists = alivePlayers.filter(p => p.role === 'loyalist');
            const aliveRebels = alivePlayers.filter(p => p.role === 'rebel');
            const aliveTraitors = alivePlayers.filter(p => p.role === 'traitor');
            
            if (!aliveLord) {
                if (aliveTraitors.length === 1 && alivePlayers.length === 1) {
                    this.gameState = 'ended';
                    this.showGameOverIdentity('traitor', aliveTraitors[0]);
                    return true;
                } else {
                    this.gameState = 'ended';
                    this.showGameOverIdentity('rebel', null);
                    return true;
                }
            }
            
            if (aliveRebels.length === 0 && aliveTraitors.length === 0) {
                this.gameState = 'ended';
                this.showGameOverIdentity('lord', null);
                return true;
            }
            
            if (alivePlayers.length === 1 && alivePlayers[0].role === 'traitor') {
                this.gameState = 'ended';
                this.showGameOverIdentity('traitor', alivePlayers[0]);
                return true;
            }
            
            return false;
        } else if (this.gameMode === '2v2') {
            const aliveRoles = new Set(alivePlayers.map(p => p.role));
            
            if (aliveRoles.size === 1 && alivePlayers.length > 0) {
                const winningRole = aliveRoles.values().next().value;
                this.gameState = 'ended';
                this.showGameOver(alivePlayers, null, winningRole);
                return true;
            } else if (alivePlayers.length === 0) {
                this.gameState = 'ended';
                this.showGameOver(null);
                return true;
            }
            return false;
        } else {
            if (alivePlayers.length <= 1) {
                this.gameState = 'ended';
                this.showGameOver(alivePlayers[0] || null);
                return true;
            }
            
            const factions = new Set(alivePlayers.map(p => p.faction));
            if (factions.size === 1 && alivePlayers.length > 1) {
                this.gameState = 'ended';
                this.showGameOver(alivePlayers);
                return true;
            }
            
            return false;
        }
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
        if (isVictory) {
            soundManager.playVictory();
        } else if (this.humanPlayer && this.humanPlayer.isDead) {
            soundManager.playDefeat();
        }
        
        const mvp = this.calculateMVP();
        const hasMvp = mvp && mvp.player;
        
        // 辅助函数：获取玩家头像HTML（支持单双武将模式）
        const getAvatarHtml = (player, className) => {
            // 双武将模式
            if (player.isDualHeroMode && player.heroes && player.heroes.length >= 2) {
                const primaryHero = player.getPrimaryHero();
                const secondaryHero = player.getSecondaryHero();
                
                const primaryAvatar = primaryHero && primaryHero.data && primaryHero.data.avatar ? primaryHero.data.avatar : null;
                const secondaryAvatar = secondaryHero && secondaryHero.data && secondaryHero.data.avatar ? secondaryHero.data.avatar : null;
                
                const primaryName = primaryHero && primaryHero.data ? primaryHero.data.name : player.name[0];
                const secondaryName = secondaryHero && secondaryHero.data ? secondaryHero.data.name : '?';
                
                // 双武将头像容器
                return `
                    <div class="${className} dual-hero-avatar-gameover">
                        <div class="dual-hero-primary">
                            ${primaryAvatar ? 
                                `<img src="${primaryAvatar}" alt="${primaryName}" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"><div class="avatar-fallback" style="display:none;">${primaryName[0]}</div>` : 
                                `<div class="avatar-fallback">${primaryName[0]}</div>`
                            }
                        </div>
                        <div class="dual-hero-secondary">
                            ${secondaryAvatar ? 
                                `<img src="${secondaryAvatar}" alt="${secondaryName}" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"><div class="avatar-fallback" style="display:none;">${secondaryName[0]}</div>` : 
                                `<div class="avatar-fallback">${secondaryName[0]}</div>`
                            }
                        </div>
                    </div>
                `;
            }
            
            // 单武将模式
            const avatarUrl = player.hero && player.hero.avatar ? player.hero.avatar : null;
            if (avatarUrl) {
                return `<img src="${avatarUrl}" class="${className}" alt="${player.name}" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"><div class="${className} avatar-fallback" style="display:none; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); align-items:center; justify-content:center; color:white; font-weight:bold;">${player.name[0]}</div>`;
            }
            return `<div class="${className}" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); display:flex; align-items:center; justify-content:center; color:white; font-weight:bold;">${player.name[0]}</div>`;
        };
        
        // 生成获胜者展示区
        const winnersShowcaseHtml = (winners || []).filter(w => w).map(w => {
            const roleLabel = roleNames ? roleNames[w.role] : (w.role || this.getFactionName(w.faction));
            const avatarHtml = getAvatarHtml(w, 'winner-showcase-avatar');
            return `
                <div class="winner-showcase-item">
                    ${avatarHtml}
                    <div class="winner-showcase-name">${w.name}</div>
                    <div class="winner-showcase-role">${roleLabel}</div>
                </div>
            `;
        }).join('');
        
        // 生成玩家结果列表
        const resultsHtml = this.players.map(p => {
            const isWinner = winners.some(w => w === p);
            const winnerClass = isWinner ? 'winner' : '';
            const deadClass = p.isDead ? 'dead' : '';
            const roleLabel = roleNames ? roleNames[p.role] : (p.role || this.getFactionName(p.faction));
            const avatarHtml = getAvatarHtml(p, 'player-result-avatar');
            const stats = p.stats || { kills: 0, damageDealt: 0, cardsUsed: 0 };
            
            return `
                <div class="player-result-row ${winnerClass} ${deadClass}">
                    <div class="player-result-info">
                        ${avatarHtml}
                        <span class="player-result-name">${p.name}</span>
                        <span class="player-result-role">${roleLabel}</span>
                    </div>
                    <div class="player-result-stats">
                        ${stats.kills > 0 ? `<span>⚔️ ${stats.kills}</span>` : ''}
                        <span>💔 ${stats.damageDealt}</span>
                        <span>🎴 ${stats.cardsUsed}</span>
                    </div>
                </div>
            `;
        }).join('');
        
        // 生成MVP展示区
        const mvpRoleLabel = hasMvp ? (roleNames ? roleNames[mvp.player.role] : (mvp.player.role || this.getFactionName(mvp.player.faction))) : '';
        const mvpAvatarHtml = hasMvp ? getAvatarHtml(mvp.player, 'mvp-avatar') : '';
        
        // 计算游戏总结数据
        const totalRounds = this.turnCount;
        const totalKills = this.players.reduce((sum, p) => sum + ((p.stats && p.stats.kills) || 0), 0);
        const totalDamage = this.players.reduce((sum, p) => sum + ((p.stats && p.stats.damageDealt) || 0), 0);
        
        let screen = document.getElementById('game-over-screen');
        if (!screen) {
            screen = document.createElement('div');
            screen.id = 'game-over-screen';
            document.body.appendChild(screen);
        }
        
        const titleClass = isVictory ? 'victory' : (this.humanPlayer && this.humanPlayer.isDead ? 'defeat' : '');
        
        screen.innerHTML = `
            <div class="game-over-container">
                <div class="game-over-title ${titleClass}">${title}</div>
                <div class="winner-display">${message}</div>
                
                <div class="winners-showcase">
                    ${winnersShowcaseHtml}
                </div>
                
                <div class="mvp-section">
                    ${hasMvp ? `
                    <div class="mvp-title">🏆 本场 MVP</div>
                    <div class="mvp-content">
                        ${mvpAvatarHtml}
                        <div class="mvp-info">
                            <div class="mvp-name">${mvp.player.name}</div>
                            <div class="mvp-role">${mvpRoleLabel}</div>
                            <div class="mvp-score">${mvp.score} 分</div>
                            <div class="mvp-stats">
                                <span>⚔️ ${mvp.player.stats.kills}</span>
                                <span>💔 ${mvp.player.stats.damageDealt}</span>
                                <span>🎴 ${mvp.player.stats.cardsUsed}</span>
                            </div>
                        </div>
                    </div>
                </div>
                ` : ''}
                
                <div class="game-over-results">
                    ${resultsHtml}
                </div>
                
                <div class="game-over-summary">
                    <div class="summary-item">
                        <span class="label">轮</span>
                        <span class="value">${totalRounds}</span>
                    </div>
                    <div class="summary-item">
                        <span class="label">击杀</span>
                        <span class="value">${totalKills}</span>
                    </div>
                    <div class="summary-item">
                        <span class="label">伤害</span>
                        <span class="value">${totalDamage}</span>
                    </div>
                </div>
                
                <button class="restart-btn" onclick="location.reload()">重新开始</button>
            </div>
        `;
        
        screen.style.display = 'flex';
        this.updateUI();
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
    
    getGameModeName() {
        const modeNames = {
            'identity': '身份模式',
            '2v2': '2V2模式',
            'free': '混战模式'
        };
        return modeNames[this.gameMode] || this.gameMode;
    }
    
    getFactionName(faction) {
        const names = { wei: '魏', shu: '蜀', wu: '吴', qun: '群' };
        return names[faction] || faction;
    }
    
    selectCard(cardElement, card) {
        if (this._isProcessing) {
            return;
        }

        if (!this.skillManager) {
            return;
        }

        if (this.isOnlineMode && !this.canPerformAction('selectCard')) {
            this.showTip('不是你的回合，无法操作！');
            return;
        }

        soundManager.playSelect();
        
        if (this.phase !== 'play') return;
        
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
        
        if (this.activeSkill && this.activeSkill.type === 'zhangba') {
            this.handleZhangbaCardSelect(cardElement, card);
            return;
        }

        const wushengSkill = this.skillManager ? this.skillManager.getPlayerSkill(currentPlayer, 'wusheng') : null;
        const longdanSkill = this.skillManager ? this.skillManager.getPlayerSkill(currentPlayer, 'longdan') : null;
        const qixiSkill = this.skillManager ? this.skillManager.getPlayerSkill(currentPlayer, 'qixi') : null;
        const lianhuanSkill = this.skillManager ? this.skillManager.getPlayerSkill(currentPlayer, 'lianhuan') : null;
        const hasZhuque = currentPlayer.equips.weapon && currentPlayer.equips.weapon.key === 'zhuque';

        let canConvert = false;
        let convertOption = null;

        if (wushengSkill && card.isRed() && card.key !== 'sha') {
            canConvert = true;
            convertOption = 'wusheng';
        } else if (longdanSkill && card.key === 'shan') {
            canConvert = true;
            convertOption = 'longdan';
        } else if (qixiSkill && card.isBlack() && card.key !== 'guohe') {
            canConvert = true;
            convertOption = 'qixi';
        } else if (hasZhuque && card.key === 'sha') {
            canConvert = true;
            convertOption = 'zhuque';
        }

        // 连环技能：梅花牌可以主动触发连环技能
        if (lianhuanSkill && card.suit === SUITS.CLUB) {
            this.askForLianhuanConversion(card, cardElement);
            return;
        }
        
        if (canConvert) {
            this.askForConversion(card, cardElement, convertOption).catch(err => console.error('[Game] askForConversion error:', err));
            return;
        }
        
        this.processNormalCardSelect(card, cardElement);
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
            
            // 使用按钮点击事件
            confirmBtn.onclick = () => {
                recastBtn.remove();
                if (originalConfirmOnclick) confirmBtn.setAttribute('onclick', originalConfirmOnclick);
                if (originalCancelOnclick) cancelBtn.setAttribute('onclick', originalCancelOnclick);
                this.closeResponseDialog();
                resolve('use');
            };
            
            recastBtn.onclick = () => {
                recastBtn.remove();
                if (originalConfirmOnclick) confirmBtn.setAttribute('onclick', originalConfirmOnclick);
                if (originalCancelOnclick) cancelBtn.setAttribute('onclick', originalCancelOnclick);
                this.closeResponseDialog();
                resolve('recast');
            };
            
            cancelBtn.onclick = () => {
                recastBtn.remove();
                if (originalConfirmOnclick) confirmBtn.setAttribute('onclick', originalConfirmOnclick);
                if (originalCancelOnclick) cancelBtn.setAttribute('onclick', originalCancelOnclick);
                this.closeResponseDialog();
                resolve('cancel');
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
                        this.closeResponseDialog();
                        resolve(false);
                    }
                }, 1000);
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
        
        const isShaCard = ['sha', 'huosha', 'leisha', 'bing_sha'].includes(effectiveCard.key);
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
            return;
        }
        
        document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
        this.clearTargetSelection();
        
        this.selectedCard = card;
        this.selectedCardIsConverted = isConverted;
        this.selectedEffectiveCard = effectiveCard;
        cardElement.classList.add('selected');
        
        this.handleCardSelection(effectiveCard);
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
            document.getElementById('btn-confirm').style.display = 'inline-block';
        } else {
            this.showTip(`请选择两张手牌当作杀使用（已选择${this.zhangbaSelectedCards.length}/2）`);
            document.getElementById('btn-confirm').style.display = 'none';
        }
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
            document.getElementById('btn-confirm').style.display = 'inline-block';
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
            document.getElementById('btn-confirm').style.display = 'inline-block';
            return;
        }
        
        switch (usageType) {
            case CARD_USAGE_TYPES.SELF:
                this.selectedTarget = currentPlayer;
                this.showTip(`点击"确定"对自己使用【${card.name}】`);
                document.getElementById('btn-confirm').style.display = 'inline-block';
                break;
                
            case CARD_USAGE_TYPES.TARGET:
                this.showTip(`请选择【${card.name}】的目标`);
                this.showValidTargets(card);
                break;
                
            case CARD_USAGE_TYPES.AOE:
                this.showTip(`点击"确定"使用【${card.name}】（影响所有角色）`);
                document.getElementById('btn-confirm').style.display = 'inline-block';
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
                    const isTrickCard = card.type === CARD_TYPES.TRICK;
                    if (qicai && isTrickCard) {
                        isValid = player !== currentPlayer;
                    } else {
                        isValid = player !== currentPlayer && Utils.calculateDistance(game, currentPlayer, player) === 1;
                    }
                    break;

                case 'enemyInDistance1WithCards':
                    // 顺手牵羊目标：距离为1且有牌（手牌/装备/判定区）的敌人
                    const qicai2 = currentPlayer.skills.find(s => s.name === '奇才');
                    const isTrickCard2 = card.type === CARD_TYPES.TRICK;
                    let distanceValid2;
                    if (qicai2 && isTrickCard2) {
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
                    const isTrickCard3 = card.type === CARD_TYPES.TRICK;
                    
                    let hasDelayCheck = false;
                    if (card.key === 'bingliang') {
                        hasDelayCheck = player.judging.some(c => c.key === 'bingliang');
                    } else if (card.key === 'lebusishu') {
                        hasDelayCheck = player.judging.some(c => c.key === 'lebusishu');
                    } else if (card.key === 'shandian') {
                        hasDelayCheck = player.judging.some(c => c.key === 'shandian');
                    }
                    
                    if (qicai3 && isTrickCard3) {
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
                const isShaOrJuedou = ['sha', 'huosha', 'leisha', 'bing_sha', 'juedou'].includes(card.key);

                if (kongcheng && isShaOrJuedou && player.hand.length === 0 && player.canUseSkill(kongcheng)) {
                    isValid = false;
                }
            }

            if (isValid) {
                const qianxun = player.skills.find(s => s.name === '谦逊');
                const isLebusishuOrShunshou = ['lebusishu', 'shunshou'].includes(card.key);

                if (qianxun && isLebusishuOrShunshou && player.canUseSkill(qianxun)) {
                    isValid = false;
                }
            }

            // 帷幕：不能成为黑色锦囊的目标
            if (isValid) {
                const weimu = player.skills.find(s => s.name === '帷幕');
                const isTrickCard = card.type === CARD_TYPES.TRICK;
                const isBlackCard = card.suit === SUITS.SPADE || card.suit === SUITS.CLUB;

                if (weimu && isTrickCard && isBlackCard && player.canUseSkill(weimu)) {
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
        this.jiedaoStep = 0;
        this.jiedaoTargetA = null;
        this.jiedaoTargetB = null;
        document.getElementById('btn-confirm').style.display = 'none';
        const recastBtn2 = document.getElementById('btn-recast');
        if (recastBtn2) recastBtn2.style.display = 'none';
        
        // 清理突袭技能的取消按钮
        const cancelBtn = document.getElementById('tuxi-cancel-btn');
        if (cancelBtn) {
            cancelBtn.remove();
        }
    }
    
    getShaTargetModifiers(player, card) {
        if (!card || !player) return [];
        const isShaCard = ['sha', 'huosha', 'leisha', 'bing_sha'].includes(card.key);
        if (!isShaCard) return [];

        const modifiers = [];

        if (player.tianyiActive && player.tianyiWon) {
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

        if (this.isOnlineMode && !this.canPerformAction('confirmAction')) {
            this.showTip('不是你的回合，无法确认操作！');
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
                if (['sha', 'huosha', 'leisha', 'bing_sha'].includes(effectiveCard.key)) {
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
                
                if (playerEl && effectiveCard) {
                    this.animateCardFly(effectiveCard, playerEl, null, 800, targetPlayers, currentPlayer);
                }

                this.broadcastAction({ type: 'useCard', cardId, targetIds, additionalData });

                if (['sha', 'huosha', 'leisha', 'bing_sha'].includes(effectiveCard.key)) {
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
        return new Promise((resolve) => {
            const panel = this.getPlayerElement(player);
            if (!panel) {
                resolve();
                return;
            }

            const avatar = panel.querySelector('.player-header');
            if (!avatar) {
                resolve();
                return;
            }

            const chainOverlay = document.createElement('div');
            chainOverlay.className = 'chain-bind-overlay';
            chainOverlay.innerHTML = '⛓';
            chainOverlay.style.cssText = `
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%) scale(3);
                font-size: 60px;
                color: #ff5722;
                text-shadow: 0 0 20px rgba(255, 87, 34, 0.8);
                z-index: 100;
                pointer-events: none;
                opacity: 0;
                animation: chain-bind 0.8s ease-out forwards;
            `;

            avatar.style.position = 'relative';
            avatar.appendChild(chainOverlay);

            soundManager.playSkill();

            setTimeout(() => {
                if (chainOverlay.parentNode) {
                    chainOverlay.remove();
                }
                resolve();
            }, 800);
        });
    }

    async playChainUnbindAnimation(player) {
        return new Promise((resolve) => {
            const panel = this.getPlayerElement(player);
            if (!panel) {
                resolve();
                return;
            }

            const avatar = panel.querySelector('.player-header');
            if (!avatar) {
                resolve();
                return;
            }

            const unbindEffect = document.createElement('div');
            unbindEffect.className = 'chain-unbind-effect';
            unbindEffect.innerHTML = '⛓💥';
            unbindEffect.style.cssText = `
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%) scale(1);
                font-size: 40px;
                z-index: 100;
                pointer-events: none;
                opacity: 1;
                animation: chain-unbind 0.6s ease-in forwards;
            `;

            avatar.style.position = 'relative';
            avatar.appendChild(unbindEffect);

            for (let i = 0; i < 4; i++) {
                const fragment = document.createElement('div');
                fragment.innerHTML = '⛓';
                fragment.style.cssText = `
                    position: absolute;
                    top: 50%;
                    left: 50%;
                    font-size: 20px;
                    color: #ff5722;
                    z-index: 99;
                    pointer-events: none;
                    opacity: 1;
                    transform: translate(-50%, -50%);
                `;
                avatar.appendChild(fragment);

                const angle = (i * 90) * Math.PI / 180;
                const distance = 50 + Math.random() * 30;
                const tx = Math.cos(angle) * distance;
                const ty = Math.sin(angle) * distance;

                fragment.animate([
                    { transform: 'translate(-50%, -50%) scale(1) rotate(0deg)', opacity: 1 },
                    { transform: `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px)) scale(0.5) rotate(${Math.random() * 360}deg)`, opacity: 0 }
                ], {
                    duration: 800,
                    easing: 'ease-out',
                    fill: 'forwards'
                });
            }

            soundManager.playCancel();

            setTimeout(() => {
                if (unbindEffect.parentNode) {
                    unbindEffect.remove();
                }
                avatar.querySelectorAll('.chain-unbind-effect').forEach(el => el.remove());
                resolve();
            }, 800);
        });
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

        if (this.activeSkill && this.activeSkill.type === 'zhangba') {
            this.activeSkill = null;
            this.zhangbaSelectedCards = [];
            document.querySelectorAll('.hand-card').forEach(el => el.classList.remove('selected'));
            document.getElementById('btn-confirm').style.display = 'none';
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
    }

    updatePlayPhaseUI() {
        console.log('[Game] updatePlayPhaseUI: Enabling play phase for online mode');
        this.waitingForRemote = false;
        this._isProcessing = false;
        
        this.updateUI();
    }
    
    async endTurn() {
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
        
        this._isProcessing = true;
        
        try {
            if (this.isOnlineMode) {
                this.stopTurnTimer();
                this.broadcastAction({ type: 'endTurn' });
                player.shaCount = 0;
                player.jiuUsedInPhase = '';
                player.tianyiActive = false;
                player.tianyiWon = false;
                player.shaDisabled = false;
                this.log(`${this._getPlayerLogName(player)} 结束回合`, 'system');
                this._isProcessing = false;
                this.updateUI();
                return;
            }

            await eventManager.emit(EVENT_TYPES.PLAY_PHASE_END, { player, game: this });
            
            player.shaCount = 0;
            player.jiuUsedInPhase = '';
            player.tianyiActive = false;
            player.tianyiWon = false;
            player.shaDisabled = false;
            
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
                this.showTip(`需要弃置 ${needDiscard} 张牌`);
                
                await this.triggerTiming('discardOn', { player, needDiscard });
                
                if (!player.isAI) {
                    let result;
                    do {
                        result = await this.askForDiscard(player, needDiscard);
                        if (!result.confirmed) {
                            this.showTip('必须弃置手牌才能继续！');
                        }
                    } while (!result.confirmed || result.cards.length !== needDiscard);
                    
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
            
            this.proceedToEndPhase(player);
        } finally {
            this._isProcessing = false;
        }
    }
    
    async askForDiscard(player, count) {
        return new Promise((resolve) => {
            this.openMultiCardSelectDialog(
                '弃牌阶段',
                `请选择要弃置的卡牌（需要选择 ${count} 张）`,
                player.hand,
                count,
                (result) => resolve(result)
            );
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

        for (const p of this.players) {
            p.tianyiActive = false;
            p.tianyiWon = false;
            p.shaDisabled = false;
        }

        await this.triggerTiming('turnEndBefore', { player });

        if (typeof eventManager !== 'undefined' && typeof EVENT_TYPES !== 'undefined' && this.skillManager) {
            const context = { player, game: this };
            await this.skillManager.triggerHooksSync('game:turnEndBefore', context);
        } else {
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
        if (player.isDead) return;
        
        soundManager.playDamage();
        
        player.shaking = true;
        
        const panel = this.getPlayerElement(player);
        
        if (!panel) return;

        const typeColors = {
            'fire': '#ff6600',
            'thunder': '#9b59b6',
            'poison': '#27ae60'
        };
        const color = typeColors[damageType] || '#e74c3c';
        
        const anim = document.createElement('div');
        anim.className = 'damage-animation';
        anim.textContent = `-${amount}`;
        anim.style.left = '50%';
        anim.style.top = '50%';
        anim.style.color = color;
        panel.appendChild(anim);
        
        const avatar = panel.querySelector('.player-header');
        if (avatar) {
            avatar.classList.add('shake');
        }
        
        await new Promise(resolve => {
            setTimeout(() => {
                player.shaking = false;
                if (avatar) {
                    avatar.classList.remove('shake');
                }
                resolve();
            }, 500);
        });
        
        setTimeout(() => anim.remove(), 1000);
    }
    
    showHeal(player, amount) {
        soundManager.playHeal();
        
        const panel = this.getPlayerElement(player);
        
        if (!panel) return;
        
        const anim = document.createElement('div');
        anim.className = 'heal-animation';
        anim.textContent = `+${amount}`;
        anim.style.left = '50%';
        anim.style.top = '50%';
        panel.appendChild(anim);
        
        setTimeout(() => anim.remove(), 1000);
    }

    async showRevealCardDialog(options = {}) {
        const {
            player,
            cards = [],
            title: customTitle,
            subtitle,
            hint,
            context,
            showConfirmButton = true,
            autoCloseMs = 0,
            onConfirm
        } = options;

        if (!player || cards.length === 0) return;

        const contextLabelMap = {
            huogong: '火攻',
            fanjian: '反间',
            pindian: '拼点',
            guanxing: '观星',
            zhiheng: '制衡'
        };

        const suitDisplayMap = { heart: '♥', diamond: '♦', club: '♣', spade: '♠', '♥': '♥', '♦': '♦', '♣': '♣', '♠': '♠' };
        const suitChineseMap = { heart: '红桃', diamond: '方块', club: '梅花', spade: '♠', '♥': '红桃', '♦': '方块', '♣': '梅花', '♠': '黑桃' };

        const overlay = document.createElement('div');
        overlay.className = 'reveal-card-dialog-overlay';

        const dialog = document.createElement('div');
        dialog.className = 'reveal-card-dialog';

        if (context && contextLabelMap[context]) {
            const badge = document.createElement('div');
            badge.className = 'reveal-card-dialog-context-badge';
            badge.textContent = contextLabelMap[context];
            dialog.appendChild(badge);
        }

        const title = document.createElement('div');
        title.className = 'reveal-card-dialog-title';
        title.textContent = customTitle || `${player.name} 展示的牌`;
        dialog.appendChild(title);

        if (subtitle) {
            const subtitleEl = document.createElement('div');
            subtitleEl.className = 'reveal-card-dialog-subtitle';
            subtitleEl.textContent = subtitle;
            dialog.appendChild(subtitleEl);
        }

        const cardsContainer = document.createElement('div');
        cardsContainer.className = 'reveal-card-dialog-cards';

        cards.forEach(card => {
            const cardEl = document.createElement('div');
            cardEl.className = 'reveal-card-dialog-card';

            const nameEl = document.createElement('div');
            nameEl.className = 'reveal-card-dialog-card-name';
            nameEl.textContent = card.name;
            cardEl.appendChild(nameEl);

            const suitName = typeof card.suit === 'object' ? card.suit.name : card.suit;
            const suitColor = typeof card.suit === 'object' ? card.suit.color : (card.suit === 'heart' || card.suit === 'diamond' || card.color === 'red' ? 'red' : 'black');
            const suitDisplay = suitDisplayMap[suitName] || suitName;

            const suitEl = document.createElement('div');
            suitEl.className = `reveal-card-dialog-card-suit ${suitColor === 'red' ? 'red' : 'black'}`;
            suitEl.textContent = `${suitDisplay}${card.rank || ''}`;
            cardEl.appendChild(suitEl);

            cardsContainer.appendChild(cardEl);
        });
        dialog.appendChild(cardsContainer);

        if (hint) {
            const hintEl = document.createElement('div');
            hintEl.className = 'reveal-card-dialog-hint';
            hintEl.textContent = hint;
            dialog.appendChild(hintEl);
        }

        let autoCloseBarInner = null;

        if (autoCloseMs > 0) {
            const autoCloseBar = document.createElement('div');
            autoCloseBar.className = 'reveal-card-dialog-auto-close-bar';
            autoCloseBarInner = document.createElement('div');
            autoCloseBarInner.className = 'reveal-card-dialog-auto-close-bar-inner';
            autoCloseBarInner.style.width = '100%';
            autoCloseBar.appendChild(autoCloseBarInner);
            dialog.appendChild(autoCloseBar);
        }

        if (showConfirmButton) {
            const confirmBtn = document.createElement('button');
            confirmBtn.className = 'reveal-card-dialog-confirm-btn';
            confirmBtn.textContent = '确认';
            dialog.appendChild(confirmBtn);
        }

        overlay.appendChild(dialog);
        document.body.appendChild(overlay);

        requestAnimationFrame(() => {
            overlay.classList.add('visible');
        });

        return new Promise(resolve => {
            let resolved = false;

            const close = () => {
                if (resolved) return;
                resolved = true;
                overlay.classList.remove('visible');
                setTimeout(() => {
                    if (document.body.contains(overlay)) {
                        overlay.remove();
                    }
                    resolve();
                }, 400);
            };

            if (showConfirmButton) {
                const confirmBtn = dialog.querySelector('.reveal-card-dialog-confirm-btn');
                if (confirmBtn) {
                    confirmBtn.onclick = () => {
                        if (onConfirm) onConfirm();
                        close();
                    };
                }
            }

            if (autoCloseMs > 0) {
                if (autoCloseBarInner) {
                    autoCloseBarInner.style.transitionDuration = `${autoCloseMs}ms`;
                    requestAnimationFrame(() => {
                        autoCloseBarInner.style.width = '0%';
                    });
                }
                setTimeout(() => {
                    close();
                }, autoCloseMs);
            }
        });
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
            autoCloseMs: 2000
        });
    }

    animateDrawCard(player, count) {
        const deckArea = document.getElementById('deck-area');
        const playerElement = this.getPlayerElement(player);
        
        if (!deckArea || !playerElement) return;
        
        const deckRect = deckArea.getBoundingClientRect();
        const playerRect = playerElement.getBoundingClientRect();
        
        // 创建多张飞牌动画
        for (let i = 0; i < count; i++) {
            setTimeout(() => {
                const flyingCard = document.createElement('div');
                flyingCard.className = 'card-draw-flying';
                
                // 从牌堆中心开始
                const startX = deckRect.left + deckRect.width / 2 - 40;
                const startY = deckRect.top + deckRect.height / 2 - 56;
                
                // 到玩家中心结束
                const endX = playerRect.left + playerRect.width / 2 - 40;
                const endY = playerRect.top + playerRect.height / 2 - 56;
                
                flyingCard.style.cssText = `
                    position: fixed;
                    width: 80px;
                    height: 112px;
                    background: linear-gradient(145deg, #f5f5dc, #e8dcc0);
                    border: 2px solid #8b4513;
                    border-radius: 8px;
                    z-index: 1000;
                    pointer-events: none;
                    left: ${startX}px;
                    top: ${startY}px;
                    transition: all 0.6s ease-in-out;
                    box-shadow: 0 5px 20px rgba(0,0,0,0.4);
                `;
                
                // 使用统一的卡牌背面图片
                flyingCard.innerHTML = `
                    <div style="
                        width: 100%;
                        height: 100%;
                        background: url('images/cards/kapaibeimian.jpg') center/cover;
                        border-radius: 6px;
                    "></div>
                `;
                
                document.body.appendChild(flyingCard);
                
                // 触发动画
                requestAnimationFrame(() => {
                    flyingCard.style.left = `${endX}px`;
                    flyingCard.style.top = `${endY}px`;
                    flyingCard.style.transform = 'scale(0.8)';
                    flyingCard.style.opacity = '0';
                });
                
                // 清理
                setTimeout(() => {
                    flyingCard.remove();
                }, 600);
            }, i * 150); // 每张牌间隔150ms
        }
    }
    
    animateCardToDeck(card, playerIndex) {
        const playerPanel = document.getElementById(`player-${playerIndex}`);
        const deckArea = document.getElementById('center-area');
        
        if (!playerPanel || !deckArea) return;
        
        const playerRect = playerPanel.getBoundingClientRect();
        const deckRect = deckArea.getBoundingClientRect();
        
        const flyingCard = document.createElement('div');
        flyingCard.className = 'card-flying';
        
        const startX = playerRect.left + playerRect.width / 2 - 45;
        const startY = playerRect.top + playerRect.height / 2 - 63;
        
        flyingCard.style.left = `${startX}px`;
        flyingCard.style.top = `${startY}px`;
        
        const flyX = deckRect.left + deckRect.width / 2 - startX - 45;
        const flyY = deckRect.top + deckRect.height / 2 - startY - 63;
        
        flyingCard.style.setProperty('--fly-x', `${flyX}px`);
        flyingCard.style.setProperty('--fly-y', `${flyY}px`);
        
        const suitColor = card.suit.color === 'red' ? '#e74c3c' : '#2c3e50';
        flyingCard.innerHTML = `
            <div class="card-suit" style="color: ${suitColor}">${card.suit.name}</div>
            <div class="card-rank" style="color: ${suitColor}">${card.rank}</div>
            <div class="card-image-area">
                <img class="card-image" src="${CardRenderer._getCardImagePath(card.key || '')}" alt="${card.name || ''}" onerror="this.style.display='none'">
            </div>
        `;
        
        document.body.appendChild(flyingCard);
        
        setTimeout(() => {
            flyingCard.remove();
        }, 800);
    }
    
    animateCardToPlayer(card, fromPlayerIndex, toPlayerIndex) {
        const fromPanel = document.getElementById(`player-${fromPlayerIndex}`);
        const toPanel = document.getElementById(`player-${toPlayerIndex}`);
        
        if (!fromPanel || !toPanel) return;
        
        const fromRect = fromPanel.getBoundingClientRect();
        const toRect = toPanel.getBoundingClientRect();
        
        const flyingCard = document.createElement('div');
        flyingCard.className = 'card-flying';
        
        const startX = fromRect.left + fromRect.width / 2 - 45;
        const startY = fromRect.top + fromRect.height / 2 - 63;
        
        flyingCard.style.left = `${startX}px`;
        flyingCard.style.top = `${startY}px`;
        
        const flyX = toRect.left + toRect.width / 2 - startX - 45;
        const flyY = toRect.top + toRect.height / 2 - startY - 63;
        
        flyingCard.style.setProperty('--fly-x', `${flyX}px`);
        flyingCard.style.setProperty('--fly-y', `${flyY}px`);
        
        const suitColor = card.suit.color === 'red' ? '#e74c3c' : '#2c3e50';
        flyingCard.innerHTML = `
            <div class="card-suit" style="color: ${suitColor}">${card.suit.name}</div>
            <div class="card-rank" style="color: ${suitColor}">${card.rank}</div>
            <div class="card-image-area">
                <img class="card-image" src="${CardRenderer._getCardImagePath(card.key || '')}" alt="${card.name || ''}" onerror="this.style.display='none'">
            </div>
        `;
        
        document.body.appendChild(flyingCard);
        
        setTimeout(() => {
            flyingCard.remove();
        }, 800);
    }
    
    showSkillEffect(player, skillName, options = {}) {
        if (this.skillArrowManager && options.targets && options.targets.length > 0) {
            this.skillArrowManager.playSkillArrow(skillName, player, options.targets);
        }

        if (this.skillAnimationManager && options.useNewAnimation !== false) {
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

            this.skillAnimationManager.playSkillAnimationImmediate(animationData);
        } else {
            // 回退到旧的简单效果
            soundManager.playSkill();

            const panel = this.getPlayerElement(player);
            if (!panel) return;

            const effect = document.createElement('div');
            effect.className = 'skill-activated';
            effect.textContent = `【${skillName}】`;
            panel.appendChild(effect);

            setTimeout(() => effect.remove(), 2000);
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
        
        setTimeout(() => {
            tipElement.style.display = 'none';
            tipElement.style.opacity = '0';
        }, 3000);
    }

    showCardDisplay(options = {}) {
        const {
            cards = [],
            title = '卡牌展示',
            cardOwners = {},
            currentPlayerId = null,
            isMyTurn = false,
            onCardSelect = null,
            onConfirm = null,
            mode = 'select',
            autoAssignedPlayerId = null
        } = options;

        let displayArea = document.getElementById('card-display-area');

        if (!displayArea) {
            displayArea = document.createElement('div');
            displayArea.id = 'card-display-area';
            displayArea.className = 'card-display-area';
            document.body.appendChild(displayArea);
        }

        displayArea.innerHTML = '';
        displayArea._cards = cards;
        displayArea._selectedCard = null;
        displayArea._onConfirm = onConfirm;
        displayArea._onCardSelect = onCardSelect;

        const titleEl = document.createElement('div');
        titleEl.className = 'card-display-title';
        titleEl.textContent = title;
        displayArea.appendChild(titleEl);

        const statusEl = document.createElement('div');
        statusEl.className = 'card-display-status';
        if (isMyTurn) {
            statusEl.textContent = '请选择一张卡牌';
            statusEl.style.color = '#ffd700';
        } else if (currentPlayerId) {
            const player = this.players.find(p => p && p.id === currentPlayerId);
            statusEl.textContent = player ? `等待 ${player.name} 选择...` : '等待其他玩家选择...';
            statusEl.style.color = '#aaa';
        } else {
            statusEl.textContent = '等待中...';
            statusEl.style.color = '#aaa';
        }
        displayArea.appendChild(statusEl);

        const cardsContainer = document.createElement('div');
        cardsContainer.className = 'card-display-cards';
        displayArea.appendChild(cardsContainer);

        cards.forEach((card, index) => {
            const cardEl = document.createElement('div');
            const ownerId = cardOwners[card.id];
            const owner = ownerId ? this.players.find(p => p && (p.id === ownerId || p.id === ownerId.id)) : null;
            const isAutoAssigned = autoAssignedPlayerId && ownerId === autoAssignedPlayerId;
            const isSelected = !!ownerId;

            cardEl.className = `card-display-card ${card.suit?.class || ''} ${isSelected ? 'selected' : ''} ${isMyTurn && !isSelected ? 'selectable' : ''}`;
            cardEl.dataset.cardId = card.id;
            cardEl.style.animationDelay = `${index * 0.1}s`;

            let ownerLabel = '';
            if (owner) {
                ownerLabel = `<div class="card-display-card-owner ${isAutoAssigned ? 'auto-assigned' : ''}">${owner.name}${isAutoAssigned ? '(自动)' : ''}</div>`;
            }

            cardEl.innerHTML = this.renderCardFront(card) + ownerLabel;

            if (isMyTurn && !isSelected && onCardSelect) {
                cardEl.onclick = () => {
                    cardsContainer.querySelectorAll('.card-display-card').forEach(el => {
                        el.classList.remove('highlighted');
                    });
                    cardEl.classList.add('highlighted');
                    displayArea._selectedCard = card;
                    onCardSelect(card);
                    const confirmBtn = displayArea.querySelector('.card-display-confirm-btn');
                    if (confirmBtn) {
                        confirmBtn.disabled = false;
                        confirmBtn.classList.add('active');
                    }
                };
            }

            cardsContainer.appendChild(cardEl);
        });

        if (mode === 'select' && isMyTurn) {
            const confirmBtn = document.createElement('button');
            confirmBtn.className = 'card-display-confirm-btn';
            confirmBtn.textContent = '确认选择';
            confirmBtn.disabled = true;
            confirmBtn.onclick = () => {
                if (displayArea._selectedCard && displayArea._onConfirm) {
                    displayArea._onConfirm(displayArea._selectedCard);
                }
            };
            displayArea.appendChild(confirmBtn);
        }

        displayArea.style.display = 'flex';
        setTimeout(() => {
            displayArea.classList.add('show');
        }, 50);

        return displayArea;
    }

    updateCardDisplay(options = {}) {
        const {
            cardOwners = {},
            currentPlayerId = null,
            statusMessage = null,
            isMyTurn = false,
            onCardSelect = null,
            onConfirm = null,
            autoAssignedPlayerId = null
        } = options;

        const displayArea = document.getElementById('card-display-area');
        if (!displayArea) return;

        const cards = displayArea._cards || [];

        const statusEl = displayArea.querySelector('.card-display-status');
        if (statusEl) {
            if (statusMessage) {
                statusEl.textContent = statusMessage;
                statusEl.style.color = '#aaa';
            } else if (isMyTurn) {
                statusEl.textContent = '请选择一张卡牌';
                statusEl.style.color = '#ffd700';
            } else if (currentPlayerId) {
                const player = this.players.find(p => p && p.id === currentPlayerId);
                statusEl.textContent = player ? `等待 ${player.name} 选择...` : '等待其他玩家选择...';
                statusEl.style.color = '#aaa';
            }
        }

        const cardsContainer = displayArea.querySelector('.card-display-cards');
        if (cardsContainer) {
            cardsContainer.innerHTML = '';
            cards.forEach((card, index) => {
                const cardEl = document.createElement('div');
                const ownerId = cardOwners[card.id];
                const owner = ownerId ? this.players.find(p => p && (p.id === ownerId || p.id === ownerId.id)) : null;
                const isAutoAssigned = autoAssignedPlayerId && ownerId === autoAssignedPlayerId;
                const isSelected = !!ownerId;

                cardEl.className = `card-display-card ${card.suit?.class || ''} ${isSelected ? 'selected' : ''} ${isMyTurn && !isSelected ? 'selectable' : ''}`;
                cardEl.dataset.cardId = card.id;

                let ownerLabel = '';
                if (owner) {
                    ownerLabel = `<div class="card-display-card-owner ${isAutoAssigned ? 'auto-assigned' : ''}">${owner.name}${isAutoAssigned ? '(自动)' : ''}</div>`;
                }

                cardEl.innerHTML = this.renderCardFront(card) + ownerLabel;

                if (isMyTurn && !isSelected && onCardSelect) {
                    cardEl.onclick = () => {
                        cardsContainer.querySelectorAll('.card-display-card').forEach(el => {
                            el.classList.remove('highlighted');
                        });
                        cardEl.classList.add('highlighted');
                        displayArea._selectedCard = card;
                        onCardSelect(card);
                        const confirmBtn = displayArea.querySelector('.card-display-confirm-btn');
                        if (confirmBtn) {
                            confirmBtn.disabled = false;
                            confirmBtn.classList.add('active');
                        }
                    };
                }

                cardsContainer.appendChild(cardEl);
            });
        }

        let confirmBtn = displayArea.querySelector('.card-display-confirm-btn');
        if (isMyTurn && onConfirm) {
            displayArea._onConfirm = onConfirm;
            if (!confirmBtn) {
                confirmBtn = document.createElement('button');
                confirmBtn.className = 'card-display-confirm-btn';
                confirmBtn.textContent = '确认选择';
                confirmBtn.disabled = true;
                confirmBtn.onclick = () => {
                    if (displayArea._selectedCard && displayArea._onConfirm) {
                        displayArea._onConfirm(displayArea._selectedCard);
                    }
                };
                displayArea.appendChild(confirmBtn);
            } else {
                confirmBtn.style.display = '';
                confirmBtn.disabled = true;
                confirmBtn.classList.remove('active');
            }
        } else if (confirmBtn) {
            confirmBtn.style.display = 'none';
        }
    }

    closeCardDisplay() {
        const displayArea = document.getElementById('card-display-area');
        if (displayArea) {
            displayArea.classList.remove('show');
            setTimeout(() => {
                displayArea.style.display = 'none';
                displayArea.innerHTML = '';
                displayArea._cards = null;
                displayArea._selectedCard = null;
                displayArea._onConfirm = null;
                displayArea._onCardSelect = null;
            }, 300);
        }
    }

    enableCardDisplayConfirm() {
        const displayArea = document.getElementById('card-display-area');
        if (displayArea) {
            const confirmBtn = displayArea.querySelector('.card-display-confirm-btn');
            if (confirmBtn) {
                confirmBtn.disabled = false;
                confirmBtn.classList.add('active');
            }
        }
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
            const availableCards = player.hand;
            const result = await this.askForCardSelect(
                context || '亮牌',
                title || `请选择${cardCount > 1 ? cardCount + '张' : '一张'}手牌展示`,
                availableCards,
                []
            );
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
            autoCloseMs: 2500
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
        
        if (this.gameState === 'ended' || player.isDead || player.role === 'lord') {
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
    
    showEquipDetail(playerId, slot) {
        if (typeof playerId === 'string' && !isNaN(Number(playerId))) {
            playerId = parseInt(playerId);
        }
        const player = this.players.find(p => p.id === playerId);
        if (!player) return;
        
        const equip = player.equips[slot];
        if (!equip) return;
        
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0,0,0,0.7);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 2000;
        `;
        
        const dialog = document.createElement('div');
        dialog.style.cssText = `
            background: linear-gradient(145deg, #2c1810, #1a0f08);
            border: 3px solid #d4af37;
            border-radius: 15px;
            padding: 25px;
            min-width: 280px;
            max-width: 350px;
            text-align: center;
        `;
        
        const slotNames = {
            weapon: '武器',
            armor: '防具',
            horseMinus: '进攻马 (-1马)',
            horsePlus: '防御马 (+1马)'
        };
        
        const suitColors = {
            'spade': '#2c3e50',
            'heart': '#e74c3c',
            'club': '#2c3e50',
            'diamond': '#e74c3c'
        };
        
        const title = document.createElement('div');
        title.textContent = slotNames[slot] || '装备';
        title.style.cssText = `
            color: #ffd700;
            font-size: 16px;
            font-weight: bold;
            margin-bottom: 15px;
            padding-bottom: 10px;
            border-bottom: 1px solid #d4af37;
        `;
        dialog.appendChild(title);
        
        const cardDisplay = document.createElement('div');
        cardDisplay.style.cssText = `
            background: linear-gradient(145deg, #f5f5dc, #e8dcc0);
            border: 2px solid #8b4513;
            border-radius: 10px;
            padding: 20px;
            margin-bottom: 15px;
            text-align: left;
        `;
        
        const cardHeader = document.createElement('div');
        cardHeader.style.cssText = `
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 10px;
            padding-bottom: 10px;
            border-bottom: 1px solid #8b4513;
        `;
        
        const cardName = document.createElement('span');
        cardName.textContent = equip.name;
        cardName.style.cssText = `
            font-size: 22px;
            font-weight: bold;
            color: #2c1810;
        `;
        
        const cardSuitRank = document.createElement('span');
        cardSuitRank.textContent = `${equip.suit.name}${equip.rank}`;
        const equipSuitCssColor = equip.suit.color === 'red' ? '#e74c3c' : '#2c3e50';
        cardSuitRank.style.cssText = `
            font-size: 18px;
            color: ${equipSuitCssColor};
            font-weight: bold;
        `;
        
        cardHeader.appendChild(cardName);
        cardHeader.appendChild(cardSuitRank);
        cardDisplay.appendChild(cardHeader);
        
        const cardDesc = document.createElement('div');
        cardDesc.textContent = equip.data.description;
        cardDesc.style.cssText = `
            font-size: 14px;
            color: #5c4033;
            line-height: 1.6;
        `;
        cardDisplay.appendChild(cardDesc);
        
        if (slot === 'weapon' && equip.data.range) {
            const rangeInfo = document.createElement('div');
            rangeInfo.textContent = `攻击范围: ${equip.data.range}`;
            rangeInfo.style.cssText = `
                margin-top: 10px;
                padding-top: 10px;
                border-top: 1px dashed #8b4513;
                font-size: 14px;
                color: #8b4513;
                font-weight: bold;
            `;
            cardDisplay.appendChild(rangeInfo);
        }
        
        if (slot === 'horseMinus' || slot === 'horsePlus') {
            const distanceInfo = document.createElement('div');
            distanceInfo.textContent = slot === 'horseMinus' ? '与其他角色计算距离时-1' : '其他角色与你计算距离时+1';
            distanceInfo.style.cssText = `
                margin-top: 10px;
                padding-top: 10px;
                border-top: 1px dashed #8b4513;
                font-size: 14px;
                color: #8b4513;
                font-weight: bold;
            `;
            cardDisplay.appendChild(distanceInfo);
        }
        
        dialog.appendChild(cardDisplay);
        
        const closeBtn = document.createElement('button');
        closeBtn.textContent = '关闭';
        closeBtn.style.cssText = `
            padding: 10px 30px;
            border: 2px solid #d4af37;
            background: linear-gradient(145deg, #8b4513, #5c2e0c);
            color: #ffd700;
            border-radius: 8px;
            cursor: pointer;
            font-size: 14px;
            font-weight: bold;
            transition: all 0.2s;
        `;
        closeBtn.onmouseover = () => {
            closeBtn.style.background = 'linear-gradient(145deg, #a0522d, #8b4513)';
        };
        closeBtn.onmouseout = () => {
            closeBtn.style.background = 'linear-gradient(145deg, #8b4513, #5c2e0c)';
        };
        closeBtn.onclick = () => {
            overlay.remove();
        };
        dialog.appendChild(closeBtn);
        
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);
        
        overlay.onclick = (e) => {
            if (e.target === overlay) {
                overlay.remove();
            }
        };
    }
    
    clearTip() {
        const tip = document.getElementById('game-tip');
        if (tip) tip.style.display = 'none';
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
        if (!entry || !entry.message) return;

        const logContent = document.getElementById('log-content');
        const logModalContent = document.getElementById('log-modal-content');
        const logPreview = document.getElementById('log-preview');

        const time = new Date(entry.timestamp).toLocaleTimeString('zh-CN', { hour12: false });
        let icon = '';

        switch(entry.type) {
            case 'battle': icon = '⚔️'; break;
            case 'skill': icon = '✨'; break;
            case 'card': icon = '🃏'; break;
            case 'system': icon = 'ℹ️'; break;
            case 'damage': icon = '💔'; break;
            case 'heal': icon = '❤️'; break;
        }

        // Check if this entry already exists in UI
        if (logContent) {
            const existingEntries = Array.from(logContent.children);
            const alreadyExists = existingEntries.some(el =>
                el.textContent.includes(entry.message) &&
                el.querySelector('.log-time')?.textContent === `[${time}]`
            );
            if (alreadyExists) return;
        }

        const entryEl = document.createElement('div');
        entryEl.className = `log-entry log-${entry.type || 'system'}`;
        entryEl.innerHTML = `<span class="log-time">[${time}]</span> ${icon} ${entry.message}`;

        if (logContent) {
            if (logContent.firstChild) {
                logContent.insertBefore(entryEl.cloneNode(true), logContent.firstChild);
            } else {
                logContent.appendChild(entryEl.cloneNode(true));
            }
            while (logContent.children.length > 50) {
                logContent.removeChild(logContent.lastChild);
            }
        }

        if (logModalContent) {
            const modalEntry = document.createElement('div');
            modalEntry.className = `log-entry log-${entry.type || 'system'}`;
            modalEntry.innerHTML = `<span class="log-time">[${time}]</span> ${icon} ${entry.message}`;

            if (logModalContent.firstChild) {
                logModalContent.insertBefore(modalEntry, logModalContent.firstChild);
            } else {
                logModalContent.appendChild(modalEntry);
            }
            while (logModalContent.children.length > 200) {
                logModalContent.removeChild(logModalContent.lastChild);
            }
        }

        if (logPreview) {
            logPreview.textContent = entry.message;
        }
    }

    clearGameLog() {
        this.gameLog = [];
        const logContent = document.getElementById('log-content');
        const logModalContent = document.getElementById('log-modal-content');
        if (logContent) logContent.innerHTML = '';
        if (logModalContent) logModalContent.innerHTML = '';
    }
    
    showLogModal() {
        const logModal = document.getElementById('log-modal');
        if (logModal) {
            logModal.classList.remove('hidden');
        }
    }
    
    closeLogModal() {
        const logModal = document.getElementById('log-modal');
        if (logModal) {
            logModal.classList.add('hidden');
        }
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
            const isRedCardButNotTao = response.card.isRed() && response.card.key !== 'tao';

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
        try {
            if (!message) return message || '';
            if (typeof message !== 'string') {
                console.warn('[Game] _formatResponseMessage: non-string input:', typeof message, message);
                return String(message);
            }

            let result = message;
            const skillNames = SKILL_DATABASE ? Object.values(SKILL_DATABASE).map(s => s.name) : [];
            const cardNames = CARD_DATABASE ? Object.values(CARD_DATABASE).map(c => c.name) : [];

            result = result.replace(/【([^】]+)】/g, (match, content) => {
                if (skillNames && skillNames.includes(content)) {
                    return `<span class="msg-skill">【${content}】</span>`;
                } else if (cardNames && cardNames.includes(content)) {
                    return `<span class="msg-card">【${content}】</span>`;
                } else {
                    return `<span class="msg-card">【${content}】</span>`;
                }
            });

            const actionWords = ['使用', '打出', '抵消', '救助', '发动', '选择', '弃置', '获得', '摸', '回复', '造成', '受到', '失去', '翻面', '横置', '重置'];
            actionWords.forEach(word => {
                const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const regex = new RegExp(`(${escaped})`, 'g');
                result = result.replace(regex, '<span class="msg-action">$1</span>');
            });

            const statusWords = ['濒死', '正面', '背面', '连环状态', '横置', '重置', '翻面'];
            statusWords.forEach(word => {
                const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const regex = new RegExp(`(${escaped})`, 'g');
                result = result.replace(regex, '<span class="msg-status">$1</span>');
            });

            const targetMarkers = ['对 ', '向 ', '给 '];
            let tempResult = result;
            targetMarkers.forEach(marker => {
                const index = tempResult.indexOf(marker);
                if (index !== -1) {
                    let rest = tempResult.substring(index + marker.length);
                    const endIndex = rest.search(/[，。？！、\s<>]/);
                    const targetName = endIndex === -1 ? rest : rest.substring(0, endIndex);
                    if (targetName && targetName.length > 1 && !targetName.includes('<') && !targetName.includes('>')) {
                        result = result.replace(marker + targetName, `${marker}<span class="msg-target">${targetName}</span>`);
                    }
                }
            });

            const firstWordMatch = result.match(/^([^\s【】，。？！<]+)/);
            if (firstWordMatch && !result.startsWith('<span')) {
                const firstWord = firstWordMatch[1];
                if (firstWord.length > 1 && !actionWords.includes(firstWord) && !firstWord.includes('【')) {
                    result = result.replace(new RegExp(`^(${firstWord})([^<])`), '<span class="msg-user">$1</span>$2');
                }
            }

            return result;
        } catch (error) {
            console.error('[Game] _formatResponseMessage error:', error, 'input:', message);
            return message || '';
        }
    }
    
    showResponseDialog(title, message, cards, timeout = (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30), hasJiushi = false, hasNiepan = false) {
        if (this.responseTimer) {
            clearInterval(this.responseTimer);
            this.responseTimer = null;
        }
        this.closeResponseDialog();

        return new Promise((resolve) => {
            let overlay = document.getElementById('modal-overlay');
            let dialog = document.getElementById('response-dialog');
            let messageEl = document.getElementById('response-message');
            let cardsEl = document.getElementById('response-cards');
            let timerEl = document.getElementById('response-timer');

            if (!dialog) {
                console.warn('[Game] showResponseDialog: response-dialog element not found, recreating...');
                this._ensureResponseDialogExists();
                dialog = document.getElementById('response-dialog');
                overlay = document.getElementById('modal-overlay');
                messageEl = document.getElementById('response-message');
                cardsEl = document.getElementById('response-cards');
                timerEl = document.getElementById('response-timer');
            }

            if (!dialog) {
                console.error('[Game] showResponseDialog: failed to recreate response-dialog, auto-passing');
                resolve({ confirmed: false, card: null });
                return;
            }

            this.responseCallback = resolve;
            this.responseSelectedCard = null;
            this.isYesNoMode = false;

            const confirmBtn = document.getElementById('response-confirm');
            const cancelBtn = document.getElementById('response-cancel');
            if (confirmBtn) {
                confirmBtn.textContent = '确定';
                confirmBtn.onclick = () => this.confirmResponse();
            }
            if (cancelBtn) {
                cancelBtn.textContent = '取消';
                cancelBtn.onclick = () => this.cancelResponse();
            }

            const titleEl = dialog.querySelector('.response-title');
            if (titleEl) titleEl.textContent = title;
            if (messageEl) messageEl.innerHTML = this._formatResponseMessage(message);

            if (cardsEl) {
                cardsEl.innerHTML = '';
                cardsEl.style.display = '';
            }
            if (cards && cards.length > 0 && cardsEl) {
                cards.forEach((card, index) => {
                    const cardEl = document.createElement('div');

                    cardEl.className = 'response-card-option';
                    cardEl.dataset.index = index;
                    cardEl.dataset.key = card.key;

                    cardEl.innerHTML = this.renderCardFront(card);

                    cardEl.onclick = () => this.selectResponseCard(cardEl, card);
                    cardsEl.appendChild(cardEl);
                });
            }

            const existingJiushiBtn = document.getElementById('jiushi-btn');
            if (existingJiushiBtn) {
                existingJiushiBtn.remove();
            }

            if (hasJiushi && cardsEl) {
                const jiushiBtn = document.createElement('button');
                jiushiBtn.id = 'jiushi-btn';
                jiushiBtn.textContent = '发动【酒诗】';
                jiushiBtn.style.cssText = `
                    margin-top: 10px;
                    padding: 8px 20px;
                    background: linear-gradient(145deg, #27ae60, #229954);
                    color: white;
                    border: 2px solid #ffd700;
                    border-radius: 8px;
                    cursor: pointer;
                    font-size: 14px;
                    font-weight: bold;
                `;
                jiushiBtn.onclick = () => {
                    this.closeResponseDialog();
                    resolve({ confirmed: false, card: null, jiushi: true });
                };
                cardsEl.appendChild(jiushiBtn);
            }

            const existingNiepanBtn = document.getElementById('niepan-btn');
            if (existingNiepanBtn) {
                existingNiepanBtn.remove();
            }

            if (hasNiepan && cardsEl) {
                const niepanBtn = document.createElement('button');
                niepanBtn.id = 'niepan-btn';
                niepanBtn.textContent = '发动【涅槃】';
                niepanBtn.style.cssText = `
                    margin-top: 10px;
                    margin-left: 10px;
                    padding: 8px 20px;
                    background: linear-gradient(145deg, #e67e22, #d35400);
                    color: white;
                    border: 2px solid #ffd700;
                    border-radius: 8px;
                    cursor: pointer;
                    font-size: 14px;
                    font-weight: bold;
                `;
                niepanBtn.onclick = () => {
                    this.closeResponseDialog();
                    resolve({ confirmed: false, card: null, niepan: true });
                };
                cardsEl.appendChild(niepanBtn);
            }

            if (overlay) {
                overlay.classList.remove('hidden');
                overlay.style.display = '';
            }
            dialog.classList.remove('hidden');
            dialog.style.display = '';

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
                    this.closeResponseDialog();
                    resolve({ confirmed: false, card: null, timeout: true });
                }
            }, 1000);
        });
    }
    
    selectResponseCard(cardEl, card) {
        soundManager.playSelect();
        
        document.querySelectorAll('.response-card-option').forEach(el => {
            el.classList.remove('selected');
        });
        
        cardEl.classList.add('selected');
        this.responseSelectedCard = card;
    }
    
    confirmResponse() {
        soundManager.playConfirm();
        
        const callback = this.responseCallback;
        const selectedCard = this.responseSelectedCard;
        const isYesNoMode = this.isYesNoMode || false;
        
        if (!isYesNoMode && !selectedCard) {
            this.showTip('请先选择一张卡牌！');
            return;
        }
        
        this.closeResponseDialog();
        
        if (callback) {
            if (isYesNoMode) {
                callback(true);
            } else {
                callback({ 
                    confirmed: true, 
                    card: selectedCard,
                    timeout: false 
                });
            }
        }
    }
    
    cancelResponse() {
        soundManager.playCancel();
        
        const callback = this.responseCallback;
        const isYesNoMode = this.isYesNoMode || false;
        
        this.closeResponseDialog();
        
        if (callback) {
            if (isYesNoMode) {
                callback(false);
            } else {
                callback({ 
                    confirmed: false, 
                    card: null,
                    timeout: false 
                });
            }
        }
    }
    
    closeResponseDialog() {
        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('response-dialog');
        
        if (overlay) {
            overlay.classList.add('hidden');
            overlay.style.display = 'none';
        }
        if (dialog) {
            dialog.classList.add('hidden');
            dialog.style.display = 'none';
        }
        
        const confirmBtn = document.getElementById('response-confirm');
        const cancelBtn = document.getElementById('response-cancel');
        if (confirmBtn) confirmBtn.textContent = '确定';
        if (cancelBtn) cancelBtn.textContent = '取消';
        
        const timerEl = document.getElementById('response-timer');
        if (timerEl) timerEl.style.display = 'block';
        
        if (this.responseTimer) {
            clearInterval(this.responseTimer);
            this.responseTimer = null;
        }
        
        this.responseCallback = null;
        this.responseSelectedCard = null;
        this.isYesNoMode = false;
    }
    
    showOnlineResponseDialog(options) {
        this.closeResponseDialog();
        if (this.closeYesNoDialog) {
            this.closeYesNoDialog();
        }
        if (this.closeCardSelectDialog) {
            this.closeCardSelectDialog();
        }

        let { responseType, reason, sourcePlayerId, title, message, shownCard, timeout, yesText, noText } = options;
        
        // 兼容处理：如果 timeout > 60，视为毫秒值，转换为秒
        if (timeout && timeout > 60) {
            timeout = Math.ceil(timeout / 1000);
        }
        
        // 确保获取最新的 humanPlayer 引用 - 总是从 players 数组中重新获取
        if (this.localPlayerId) {
            const freshPlayer = this.players.find(p => p && p.id === this.localPlayerId);
            if (freshPlayer) {
                if (this.humanPlayer !== freshPlayer) {
                    console.log('[Game] showOnlineResponseDialog: refreshed humanPlayer reference');
                }
                this.humanPlayer = freshPlayer;
            }
        }
        
        const localPlayer = this.humanPlayer;
        if (!localPlayer) {
            console.error('[Game] showOnlineResponseDialog: humanPlayer is null, auto-passing. localPlayerId:', this.localPlayerId, 'players:', this.players.map(p => p?.id));
            if (this.networkAdapter) {
                this.networkAdapter.sendResponse('pass', null);
            }
            return;
        }
        
        if (!localPlayer.handCards || !Array.isArray(localPlayer.handCards)) {
            if (localPlayer.hand && Array.isArray(localPlayer.hand)) {
                localPlayer.handCards = localPlayer.hand;
            } else {
                console.error('[Game] showOnlineResponseDialog: handCards missing, auto-passing. handCards:', localPlayer.handCards);
                if (this.networkAdapter) {
                    this.networkAdapter.sendResponse('pass', null);
                }
                return;
            }
        }
        
        let cards = [];
        let convertSkills = [];
        let canUseJijiu = false;

        if (this.onlineProxy) {
            const proxy = this.onlineProxy;
            if (proxy.adapter && proxy.adapter.skillExecutor) {
                convertSkills = proxy.adapter.skillExecutor.getConvertSkills(localPlayer) || [];
            }
        }
        if (convertSkills.length === 0 && this.skillManager) {
            const longdanSkill = this.skillManager.getPlayerSkill(localPlayer, 'longdan');
            if (longdanSkill) {
                convertSkills.push({ skillId: 'longdan', convertTo: 'sha_or_shan', filter: 'all' });
            }
            const wushengSkill = this.skillManager.getPlayerSkill(localPlayer, 'wusheng');
            if (wushengSkill) {
                convertSkills.push({ skillId: 'wusheng', convertTo: 'sha', filter: 'red' });
            }
            const qixiSkill = this.skillManager.getPlayerSkill(localPlayer, 'qixi');
            if (qixiSkill) {
                convertSkills.push({ skillId: 'qixi', convertTo: 'guohe', filter: 'black' });
            }
            const lianhuanSkill = this.skillManager.getPlayerSkill(localPlayer, 'lianhuan');
            if (lianhuanSkill) {
                convertSkills.push({ skillId: 'lianhuan', convertTo: 'tiesuo', filter: 'club' });
            }
            const jijiuSkill = this.skillManager.getPlayerSkill(localPlayer, 'jijiu');
            if (jijiuSkill) {
                convertSkills.push({ skillId: 'jijiu', convertTo: 'tao', filter: 'red' });
            }
            const guoseSkill = this.skillManager.getPlayerSkill(localPlayer, 'guose');
            if (guoseSkill) {
                convertSkills.push({ skillId: 'guose', convertTo: 'lebusishu', filter: 'diamond' });
            }
        }

        console.log(`[Game] showOnlineResponseDialog: responseType=${responseType}, handCards count=${localPlayer.handCards?.length || 0}, handCards keys=${localPlayer.handCards?.map(c => c.key).join(',') || 'none'}`);

        switch (responseType) {
            case 'shan':
                cards = localPlayer.handCards.filter(c => c.key === 'shan');
                for (const cs of convertSkills) {
                    if (cs.skillId === 'longdan' && cs.convertTo === 'sha_or_shan') {
                        const longdanShaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
                        const shaAsShan = localPlayer.handCards.filter(c => longdanShaKeys.includes(c.key) && !cards.includes(c));
                        for (const c of shaAsShan) {
                            c._convertedBy = 'longdan';
                            c._convertTo = 'shan';
                            cards.push(c);
                        }
                    }
                }
                break;
            case 'sha':
                const shaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
                cards = localPlayer.handCards.filter(c => shaKeys.includes(c.key));
                for (const cs of convertSkills) {
                    if (cs.skillId === 'wusheng' && cs.filter === 'red') {
                        const redAsSha = localPlayer.handCards.filter(c => c.color === 'red' && !cards.includes(c));
                        for (const c of redAsSha) {
                            c._convertedBy = 'wusheng';
                            c._convertTo = 'sha';
                            cards.push(c);
                        }
                    }
                    if (cs.skillId === 'longdan' && cs.convertTo === 'sha_or_shan') {
                        const shanAsSha = localPlayer.handCards.filter(c => c.key === 'shan' && !cards.includes(c));
                        for (const c of shanAsSha) {
                            c._convertedBy = 'longdan';
                            c._convertTo = 'sha';
                            cards.push(c);
                        }
                    }
                }
                break;
            case 'tao':
                cards = localPlayer.handCards.filter(c => c.key === 'tao' || c.key === 'jiu');
                const jijiuSkill = localPlayer.skills?.find(s => {
                    const skillName = typeof s === 'string' ? s : (s.name || '');
                    return skillName === 'jijiu' || skillName === '急救';
                });
                const isNotMyTurn = this.players[this.currentPlayerIndex] !== localPlayer;
                canUseJijiu = options.hasJijiuOption || (jijiuSkill && isNotMyTurn);
                if (canUseJijiu) {
                    const redCards = localPlayer.handCards.filter(c => {
                        const isRed = c.color === 'red' || (c.suit && (typeof c.suit === 'object' ? c.suit.color === 'red' : (c.suit === 'heart' || c.suit === 'diamond')));
                        return isRed && !cards.includes(c);
                    });
                    for (const c of redCards) {
                        c._convertedBy = 'jijiu';
                        c._convertTo = 'tao';
                        cards.push(c);
                    }
                }
                break;
            case 'jiushi':
                cards = [];
                break;
            case 'guicai':
                cards = [...localPlayer.handCards];
                break;
            case 'guidao':
                cards = localPlayer.handCards.filter(c => {
                    if (c.suit && typeof c.suit === 'object') {
                        return c.suit.color === 'black';
                    }
                    return c.suit === 'spade' || c.suit === 'club' || c.color === 'black';
                });
                const equipBlackCards = Object.values(localPlayer.equips || {}).filter(e => e && (() => {
                    if (e.suit && typeof e.suit === 'object') return e.suit.color === 'black';
                    return e.suit === 'spade' || e.suit === 'club' || e.color === 'black';
                })());
                for (const ec of equipBlackCards) {
                    ec._fromEquip = true;
                    cards.push(ec);
                }
                break;
            case 'huogong_show':
                cards = localPlayer.handCards.slice();
                break;
            case 'huogong_match':
                if (shownCard && shownCard.suit) {
                    const targetSuit = typeof shownCard.suit === 'object' ? shownCard.suit.name : shownCard.suit;
                    cards = localPlayer.handCards.filter(c => {
                        const cardSuit = typeof c.suit === 'object' ? c.suit.name : c.suit;
                        return cardSuit === targetSuit;
                    });
                } else {
                    cards = localPlayer.handCards.slice();
                }
                break;
            case 'wuxie':
                cards = localPlayer.handCards.filter(c => c.key === 'wuxie');
                break;
            case 'ganglie':
            case 'fankui':
            case 'jianxiong':
            case 'yiji':
            case 'fangzhu_ask':
            case 'jizhi':
            case 'tiandu':
            case 'guanxing':
            case 'biyue':
            case 'lianying':
            case 'xiaoji':
            case 'jingce':
            case 'hangshang':
            case 'mengjin':
            case 'luoying':
            case 'faen':
            case 'songwei':
            case 'qianxi':
            case 'yingzi':
                cards = [];
                break;
            case 'beige':
                cards = [...localPlayer.handCards, ...Object.values(localPlayer.equips || {}).filter(e => e !== null)];
                break;
            case 'mengjin_select':
                cards = (options.availableCards || []).map(ac => ac.card || ac).filter(c => c);
                break;
            case 'fankui_select':
                cards = (options.availableCards || []).map(ac => ac.card || ac).filter(c => c);
                break;
            case 'qinglong_continue':
                const qinglongShaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
                cards = localPlayer.handCards.filter(c => qinglongShaKeys.includes(c.key));
                break;
            case 'discard':
                cards = localPlayer.handCards.slice();
                break;
            default:
                cards = localPlayer.handCards.slice();
                break;
        }
        
        const sourcePlayer = this.players.find(p => p && p.id === sourcePlayerId);
        const sourceName = sourcePlayer ? sourcePlayer.name : '对方';

        const isYesNoType = ['ganglie', 'ganglie_choice', 'cixiong', 'zhuque_convert', 'fankui', 'jianxiong', 'tieji', 'tuxi', 'luoyi', 'leiji', 'yiji', 'fangzhu_ask', 'jizhi', 'tiandu', 'guanxing', 'biyue', 'lianying', 'xiaoji', 'jingce', 'hangshang', 'mengjin', 'luoying', 'faen', 'songwei', 'qianxi', 'yingzi', 'jiushi', 'niepan', 'bagua'].includes(responseType);

        const jiushiSkillForAutoPass = responseType === 'tao' ? localPlayer.skills?.find(s => (s.id || s.name) === 'jiushi' || s.name === '酒诗') : null;
        const niepanSkillForAutoPass = responseType === 'tao' ? localPlayer.skills?.find(s => (s.id || s.name) === 'niepan' || s.name === '涅槃') : null;
        const dyingPlayerIdForAutoPass = options.dyingPlayerId;
        const isDyingSelfForAutoPass = dyingPlayerIdForAutoPass === localPlayer.id;
        const hasJiushiOption = (jiushiSkillForAutoPass && isDyingSelfForAutoPass && !localPlayer.flipped) || options.hasJiushiOption;
        const hasNiepanOption = (niepanSkillForAutoPass && isDyingSelfForAutoPass && (niepanSkillForAutoPass.used || 0) < (niepanSkillForAutoPass.limit || 1)) || options.hasNiepanOption;

        const hasJijiuOption = canUseJijiu || options.hasJijiuOption;

        const isCardSelectType = ['fankui_select', 'mengjin_select', 'pindian_select'].includes(responseType);

        if (cards.length === 0 && !isYesNoType && !hasJiushiOption && !hasNiepanOption && !hasJijiuOption && !isCardSelectType) {
            console.log(`[Game] showOnlineResponseDialog: no available cards for responseType=${responseType}, auto-passing`);
            this.log(`你没有可出的【${responseType === 'sha' ? '杀' : responseType === 'shan' ? '闪' : responseType === 'tao' ? '桃' : '牌'}】，自动跳过`, 'system');
            if (this.networkAdapter) {
                this.networkAdapter.sendResponse('pass', null);
            }
            return;
        }
        
        this.log(message || reason, 'system');
        
        const dialogTitle = title || '需要响应';
        const dialogMessage = message || reason || '请选择是否响应';

        if (this.onlineUI) {
            this.onlineUI.startResponseTimer(timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30));
        }

        if (isYesNoType) {
            let yesBtnText = '是';
            let noBtnText = '否';
            let yesResponse = 'use';
            let noResponse = 'pass';
            let yesLog = `你选择发动【${dialogTitle}】`;
            let noLog = '你选择不发动';

            if (responseType === 'cixiong') {
                yesBtnText = options.yesText || '弃置一张手牌';
                noBtnText = options.noText || '让对方摸一张牌';
                yesResponse = 'discard';
                noResponse = 'draw';
                yesLog = '你选择弃置一张手牌';
                noLog = '你选择让对方摸一张牌';
            } else if (responseType === 'ganglie_choice') {
                yesBtnText = options.yesText || '弃置两张手牌';
                noBtnText = options.noText || '受到1点伤害';
                yesResponse = 'discard';
                noResponse = 'damage';
                yesLog = '你选择弃置两张手牌';
                noLog = '你选择受到1点伤害';
            } else if (responseType === 'zhuque_convert') {
                yesBtnText = '当作火杀使用';
                noBtnText = '使用普通杀';
                yesResponse = 'convert';
                noResponse = 'pass';
                yesLog = '你选择将【杀】当作【火杀】使用';
                noLog = '你选择使用普通【杀】';
            }

            this.showYesNoDialog({
                responseType: responseType,
                title: dialogTitle,
                message: dialogMessage,
                timeout: timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30),
                yesText: yesBtnText,
                noText: noBtnText,
                onYes: () => {
                    if (this.onlineUI) {
                        this.onlineUI.stopResponseTimer();
                    }
                    this.log(yesLog, 'skill');
                    if (this.networkAdapter) {
                        this.networkAdapter.sendResponse(yesResponse, null);
                    }
                },
                onNo: () => {
                    if (this.onlineUI) {
                        this.onlineUI.stopResponseTimer();
                    }
                    this.log(noLog, 'system');
                    if (this.networkAdapter) {
                        this.networkAdapter.sendResponse(noResponse, null);
                    }
                }
            });
        } else if (responseType === 'fangzhu') {
            const availableTargets = options.availableTargets || [];
            const lostHp = options.lostHp || 1;

            if (availableTargets.length === 0) {
                this.log(`没有可选的目标`, 'system');
                if (this.networkAdapter) {
                    this.networkAdapter.sendResponse('pass', null);
                }
                return;
            }

            if (this.onlineUI) {
                this.onlineUI.startResponseTimer(timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30));
            }

            const validTargetPlayers = availableTargets.map(t => this.players.find(p => p && p.id === t.id)).filter(p => p);

            this.showTip(`【放逐】请选择一名角色翻面并摸${lostHp}张牌`);
            this.showSkillTargets(validTargetPlayers, (target) => {
                if (this.onlineUI) {
                    this.onlineUI.stopResponseTimer();
                }
                this.clearTargetSelection();
                this.clearTip();
                if (target) {
                    this.log(`你发动【放逐】，选择${target.name}翻面并摸${lostHp}张牌`, 'skill');
                    if (this.networkAdapter) {
                        this.networkAdapter.sendResponse('fangzhu', null, { targetId: target.id });
                    }
                } else {
                    this.log(`你选择不发动【放逐】`, 'system');
                    if (this.networkAdapter) {
                        this.networkAdapter.sendResponse('pass', null);
                    }
                }
            });

            this.skillCancelCallback = () => {
                if (this.onlineUI) {
                    this.onlineUI.stopResponseTimer();
                }
                this.clearTargetSelection();
                this.clearTip();
                this.log(`你选择不发动【放逐】`, 'system');
                if (this.networkAdapter) {
                    this.networkAdapter.sendResponse('pass', null);
                }
            };
        } else if (responseType === 'ganglie_discard') {
            const handCards = localPlayer.handCards || [];

            if (handCards.length < 2) {
                this.log(`你的手牌不足两张，无法弃置`, 'system');
                if (this.networkAdapter) {
                    this.networkAdapter.sendResponse('pass', null);
                }
                return;
            }

            if (this.onlineUI) {
                this.onlineUI.startResponseTimer(timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30));
            }

            this.openMultiCardSelectDialog(
                '刚烈',
                '请选择两张手牌弃置',
                handCards,
                2,
                (result) => {
                    if (this.onlineUI) {
                        this.onlineUI.stopResponseTimer();
                    }
                    if (result.confirmed && result.cards && result.cards.length === 2) {
                        const cardNames = result.cards.map(c => c.getFullName ? c.getFullName() : `【${c.name || c.key}】`).join('、');
                        this.log(`你选择弃置${cardNames}`, 'skill');
                        if (this.networkAdapter) {
                            this.networkAdapter.sendResponse('ganglie_discard', null, { cardIds: result.cards.map(c => c.id) });
                        }
                    } else {
                        this.log(`你未选择足够的牌`, 'system');
                        if (this.networkAdapter) {
                            this.networkAdapter.sendResponse('pass', null);
                        }
                    }
                }
            );
        } else if (responseType === 'beige') {
            const handCards = localPlayer.handCards || [];
            const equipCards = Object.values(localPlayer.equips || {}).filter(e => e !== null);
            const allCards = [...handCards, ...equipCards];

            if (allCards.length === 0) {
                this.log(`你没有可弃置的牌，无法发动【悲歌】`, 'system');
                if (this.networkAdapter) {
                    this.networkAdapter.sendResponse('pass', null);
                }
                return;
            }

            if (this.onlineUI) {
                this.onlineUI.startResponseTimer(timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30));
            }

            this.openCardSelectDialog(dialogTitle, dialogMessage + '（选择一张牌弃置，或取消不发动）', allCards, [], (result) => {
                if (this.onlineUI) {
                    this.onlineUI.stopResponseTimer();
                }
                if (result.confirmed && result.card) {
                    this.log(`你发动【悲歌】，弃置${result.card.getFullName ? result.card.getFullName() : `【${result.card.name || result.card.key}】`}`, 'skill');
                    if (this.networkAdapter) {
                        this.networkAdapter.sendResponse('beige', result.card.id);
                    }
                } else {
                    this.log(`你选择不发动【悲歌】`, 'system');
                    if (this.networkAdapter) {
                        this.networkAdapter.sendResponse('pass', null);
                    }
                }
            });
        } else if (responseType === 'mengjin_select') {
            const rawAvailable = options.availableCards || [];
            const faceUpCards = [];
            const faceDownCards = [];
            for (const ac of rawAvailable) {
                const card = ac.card || ac;
                const zone = ac._zone || ac.zone;
                if (ac._slot) card._slot = ac._slot;
                if (zone === 'hand') {
                    faceDownCards.push(card);
                } else {
                    faceUpCards.push(card);
                }
            }
            const allCards = [...faceUpCards, ...faceDownCards];

            if (allCards.length === 0) {
                this.log(`没有可弃置的牌`, 'system');
                if (this.networkAdapter) {
                    this.networkAdapter.sendResponse('pass', null);
                }
                return;
            }

            if (this.onlineUI) {
                this.onlineUI.startResponseTimer(timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30));
            }

            this.openCardSelectDialog(dialogTitle, dialogMessage, allCards, faceDownCards, (result) => {
                if (this.onlineUI) {
                    this.onlineUI.stopResponseTimer();
                }
                if (result.confirmed && result.card) {
                    this.log(`你选择弃置【${result.card.name || '暗牌'}】`, 'card');
                    if (this.networkAdapter) {
                        this.networkAdapter.sendResponse('mengjin_select', result.card.id);
                    }
                } else {
                    this.log(`你选择不发动【猛进】`, 'system');
                    if (this.networkAdapter) {
                        this.networkAdapter.sendResponse('pass', null);
                    }
                }
            });
        } else if (responseType === 'fankui_select') {
            const rawAvailable = options.availableCards || [];
            const faceDownCount = options.faceDownCount || 0;
            const faceUpCards = [];
            const faceDownCards = [];
            for (let i = 0; i < rawAvailable.length; i++) {
                const card = rawAvailable[i];
                if (i < faceDownCount) {
                    faceDownCards.push(card);
                } else {
                    faceUpCards.push(card);
                }
            }
            const allCards = [...faceUpCards, ...faceDownCards];

            if (allCards.length === 0) {
                this.log(`没有可获取的牌`, 'system');
                if (this.networkAdapter) {
                    this.networkAdapter.sendResponse('pass', null);
                }
                return;
            }

            if (this.onlineUI) {
                this.onlineUI.startResponseTimer(timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30));
            }

            this.openCardSelectDialog(dialogTitle, dialogMessage, allCards, faceDownCards, (result) => {
                if (this.onlineUI) {
                    this.onlineUI.stopResponseTimer();
                }
                if (result.confirmed && result.card) {
                    this.log(`你选择获得【${result.card.name || '暗牌'}】`, 'card');
                    if (this.networkAdapter) {
                        this.networkAdapter.sendResponse('fankui_select', result.card.id);
                    }
                } else {
                    const randomCard = allCards[Math.floor(Math.random() * allCards.length)];
                    this.log(`你选择获得【${randomCard.name || '暗牌'}】`, 'card');
                    if (this.networkAdapter) {
                        this.networkAdapter.sendResponse('fankui_select', randomCard.id);
                    }
                }
            });
        } else {
            const jiushiSkill = localPlayer.skills?.find(s => (s.id || s.name) === 'jiushi' || s.name === '酒诗');
            const niepanSkill = localPlayer.skills?.find(s => (s.id || s.name) === 'niepan' || s.name === '涅槃');
            const dyingPlayerId = options.dyingPlayerId;
            const isDyingSelf = dyingPlayerId === localPlayer.id;
            const hasJiushiForTao = responseType === 'tao' && ((isDyingSelf && jiushiSkill && !localPlayer.flipped) || options.hasJiushiOption);
            const hasNiepanForTao = responseType === 'tao' && ((isDyingSelf && niepanSkill && (niepanSkill.used || 0) < (niepanSkill.limit || 1)) || options.hasNiepanOption);

            this.showResponseDialog(dialogTitle, dialogMessage, cards, timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30), hasJiushiForTao, hasNiepanForTao).then(result => {
            if (this.onlineUI) {
                this.onlineUI.stopResponseTimer();
            }

            console.log(`[Game] showOnlineResponseDialog result:`, result);
            if (result.niepan) {
                this.log(`你发动【涅槃】，弃置所有牌，回复体力至3点，摸3张牌`, 'skill');
                if (this.networkAdapter) {
                    this.networkAdapter.sendResponse('niepan', null);
                }
            } else if (result.jiushi) {
                this.log(`你发动【酒诗】，将武将牌翻面，视为使用一张【酒】`, 'skill');
                if (this.networkAdapter) {
                    this.networkAdapter.sendResponse('jiushi', null);
                }
            } else if (result.confirmed && result.card) {
                const convertedBy = result.card._convertedBy;
                const convertTo = result.card._convertTo;
                console.log(`[Game] Sending response: responseType=${convertTo || responseType}, cardId=${result.card.id}, cardName=${result.card.name}`);
                if (responseType === 'mengjin_select') {
                    this.log(`你选择弃置【${result.card.name}】`, 'card');
                } else if (convertedBy) {
                    this.log(`你发动【${this._getSkillName(convertedBy)}】将【${result.card.name}】当【${this._getCardName(convertTo)}】使用`, 'skill');
                } else if (responseType === 'pindian_select') {
                    this.log(`你选择了拼点牌【${result.card.name}】`, 'card');
                } else {
                    this.log(`你打出了【${result.card.name}】`, 'card');
                }
                if (this.networkAdapter) {
                    const extraData = {};
                    if (convertedBy) {
                        extraData.convertedBy = convertedBy;
                        extraData.useAs = convertTo;
                    }
                    this.networkAdapter.sendResponse(convertTo || responseType, result.card.id, Object.keys(extraData).length > 0 ? extraData : null);
                }
                if (responseType !== 'pindian_select' && responseType !== 'mengjin_select') {
                    let animCard = result.card;
                    if (convertTo) {
                        animCard = { ...result.card, key: convertTo };
                    }
                    this.animateResponseCard(animCard, localPlayer);
                }
            } else {
                this.log(`你选择不响应`, 'system');
                if (this.networkAdapter) {
                    this.networkAdapter.sendResponse('pass', null);
                }
            }
        });
        }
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
    
    handleRemoteCardPlayed(data) {
        console.log('[Game] Remote card played:', data);
        const { playerId, card, targets, gameState, useAs, convertedBy, effectiveCardName, reason } = data;
        
        const player = this.players.find(p => p && p.id === playerId);
        if (!player) return;
        
        const effectiveKey = useAs || card?.key;
        const cardName = effectiveCardName || card?.name || '未知';
        const isEquip = card?.type === 'equip' && !useAs;
        const isTrick = !useAs && (card?.type === 'trick' || ['guohe', 'shunshou', 'juedou', 'wuzhong', 'huogong', 'jiedao', 'tiesuo', 'nanman', 'wanjian', 'taoyuan', 'wugu'].includes(effectiveKey)) && !isEquip;
        const targetIds = targets || [];
        const targetPlayers = isEquip ? [] : targetIds.map(tid => this.players.find(p => p && p.id === tid)).filter(p => p);
        
        const isResponsePlay = reason === 'play';
        
        if (playerId !== this.localPlayerId) {
            if (!isResponsePlay && card && typeof soundManager !== 'undefined') {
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
            
            if (!isResponsePlay) {
                const playerEl = this.getPlayerElement(player);
                if (playerEl && card) {
                    let animCard = card;
                    if (useAs) {
                        const convertedType = ['sha', 'shan', 'tao', 'jiu', 'huosha', 'leisha', 'bing_sha'].includes(effectiveKey) ? 'basic' : 'trick';
                        animCard = { ...card, key: effectiveKey, name: cardName, type: convertedType };
                    }
                    const enrichedCard = this._enrichCardForAnimation(animCard);
                    const duration = isTrick ? 1200 : 800;
                    this.animateCardFly(enrichedCard, playerEl, null, duration, targetPlayers, player);
                }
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
    
    handleRemoteEquipEffect(data) {
        console.log('[Game] Remote equip effect:', data);
        const { playerId, equip, message } = data;

        const player = this.players.find(p => p && p.id === playerId);
        if (player && equip) {
            this.showSkillEffect(player, equip, { equipKey: equip });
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

    handleRevealHeroPrompt(data) {
        console.log('[Game] Reveal hero prompt received:', data);
        const { playerId, hiddenHeroes, timing } = data;

        if (playerId !== this.localPlayerId) return;

        const existingOverlay = document.querySelector('.reveal-hero-overlay');
        if (existingOverlay) {
            document.body.removeChild(existingOverlay);
        }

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

        const revealTimeout = setTimeout(() => {
            if (document.body.contains(overlay)) {
                console.log('[Game] Reveal hero prompt timed out');
                if (this.networkAdapter) {
                    this.networkAdapter.sendResponse('timeout', null, { responseType: 'reveal_hero' });
                }
                document.body.removeChild(overlay);
            }
        }, (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.HERO_SELECT : 30000));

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
                document.body.removeChild(overlay);
            });
        });

        const skipBtn = dialog.querySelector('#reveal-hero-skip-btn');
        skipBtn.addEventListener('click', () => {
            console.log('[Game] Player chose to skip reveal hero');
            clearTimeout(revealTimeout);
            if (this.networkAdapter) {
                this.networkAdapter.sendResponse('pass', null, { responseType: 'reveal_hero' });
            }
            document.body.removeChild(overlay);
        });
    }

    handleHeroRevealed(data) {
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
                let heroInfo = player.heroes.find(h => h.slot === heroSlot);

                if (isFirstReveal && heroInfo && heroInfo.key !== heroKey) {
                    const otherHero = player.heroes.find(h => h.key === heroKey);
                    if (otherHero) {
                        otherHero.slot = heroSlot;
                        heroInfo.slot = heroSlot === HERO_SLOT.PRIMARY ? HERO_SLOT.SECONDARY : HERO_SLOT.PRIMARY;
                        player.heroKeys = [otherHero.key, heroInfo.key];
                        player.skills.forEach(s => {
                            if (s.heroKey === otherHero.key) s.slot = heroSlot;
                            if (s.heroKey === heroInfo.key) s.slot = heroSlot === HERO_SLOT.PRIMARY ? HERO_SLOT.SECONDARY : HERO_SLOT.PRIMARY;
                        });
                        heroInfo = otherHero;
                    }
                }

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
            } else if (player.isDualHeroMode) {
                const heroSlot = slot === 'primary' ? HERO_SLOT.PRIMARY : HERO_SLOT.SECONDARY;
                const heroInfo = player.heroes.find(h => h.slot === heroSlot);
                if (heroInfo && heroInfo.status === HERO_STATUS.HIDDEN) {
                    player.revealHero(heroSlot, this);
                }
                if (heroInfo && heroInfo.data) {
                    this.showSkillEffect(player, '登场', { heroKey: heroInfo.key });
                    this.playRevealHeroAnimation(player, heroInfo.data, slot === 'primary' ? 'primary' : 'secondary').catch(err => {
                        console.warn('[Game] 亮将动画播放失败:', err);
                    });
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
    }

    _forceRefreshAllPlayerPanels() {
        if (this.networkAdapter && this.networkAdapter._forceRefreshAllPlayerPanels) {
            this.networkAdapter._forceRefreshAllPlayerPanels();
        }
    }

    handleRemoteEquipChange(data) {
        console.log('[Game] Remote equip change:', data);
        const { playerId, slot, card } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player && card) {
            
            const playerEl = this.getPlayerElement(player);
            if (playerEl && card) {
                this.animateCardFlyFromTo(card, playerEl, playerEl, 900);
            }
        }
        this.updateUI();
    }

    handleRemoteCardStolen(data) {
        console.log('[Game] Remote card stolen:', data);
        const { sourceId, targetId, cardId, card, zone } = data;
        const sourcePlayer = this.players.find(p => p && p.id === sourceId);
        const targetPlayer = this.players.find(p => p && p.id === targetId);
        
        if (sourcePlayer && targetPlayer) {
            if (zone === 'hand') {
                this.log(`【${sourcePlayer.name}】从【${targetPlayer.name}】处获得了手牌${Utils.formatStateChange(sourcePlayer, { handBefore: sourcePlayer.hand.length })}${Utils.formatStateChange(targetPlayer, { handBefore: targetPlayer.hand.length })}`, 'card');
                this.animateCardTransferFaceDown(card, targetPlayer, sourcePlayer);
            } else if (card) {
                const zoneName = zone === 'equip' ? '装备' : '判定区的牌';
                this.log(`【${sourcePlayer.name}】从【${targetPlayer.name}】处获得了${zoneName}`, 'card');
                this.animateCardFlyFromTo(this._enrichCardForAnimation(card), this.getPlayerElement(targetPlayer), this.getPlayerElement(sourcePlayer), 800);
            }
        }
        this.updateUI();
    }

    handleRemoteCardRemoved(data) {
        console.log('[Game] Remote card removed:', data);
        const { targetId, cardId, card, zone } = data;
        const player = this.players.find(p => p && p.id === targetId);
        
        if (player) {
            const zoneName = zone === 'hand' ? '手牌' : (zone === 'equip' ? '装备' : '牌');
            this.log(`【${player.name}】失去了一张${zoneName}`, 'system');
            
            const playerEl = this.getPlayerElement(player);
            if (playerEl && card) {
                if (zone === 'hand') {
                    this.animateDiscardCardFaceDown(card, playerEl, 800);
                } else {
                    this.animateDiscardCard(this._enrichCardForAnimation(card), playerEl, 800);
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
                    this.animateResponseCard(enrichedCards[0], sourcePlayer);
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
                    autoCloseMs: 2500,
                    showConfirmButton: false
                });
            }
        }
        this.updateUI();
    }

    handleRemoteChainBind(data) {
        console.log('[Game] Remote chain bind:', data);
        const { playerId } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player) {
            player.isChained = true;
            this.showSkillEffect(player, '铁索', { skillName: '铁索连环' });
        }
        this.updateUI();
    }

    handleRemoteChainUnbind(data) {
        console.log('[Game] Remote chain unbind:', data);
        const { playerId } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player) {
            player.chained = false;
        }
        this.updateUI();
    }

    handleRemoteLoseHp(data) {
        console.log('[Game] Remote lose hp:', data);
        const { playerId, amount } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player && playerId !== this.localPlayerId) {
            this.showDamage(player, amount, 'magic');
            if (typeof soundManager !== 'undefined') {
                soundManager.playLoseHp();
            }
        }
        this.updateUI();
    }

    handleRemoteMaxHpChange(data) {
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
                this.showSkillEffect(player, '体力上限', { direction: 'down' });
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

    handleRemoteWuguSelected(data) {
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
                    this.animateCardFly(card, null, playerEl, 800);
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

    handleRemoteJudgeRetouch(data) {
        console.log('[Game] Remote judge retouch:', data);
        const { playerId, originalCard, newCard } = data;
        const player = this.players.find(p => p && p.id === playerId);
        
        if (player && newCard) {
            const enrichedNewCard = this._enrichCardForAnimation(newCard);
            const playerEl = this.getPlayerElement(player);
            if (playerEl) {
                this.animateResponseCard(enrichedNewCard, player);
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

    handleRemoteTianyiWin(data) {
        const { playerId, targetId } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (!player) return;
        const currentPlayer = this.players[this.currentPlayerIndex];
        if (player.id !== currentPlayer.id || this.phase !== 'play') {
            return;
        }
        player.tianyiActive = true;
        player.tianyiWon = true;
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
        player.shaDisabled = true;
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
        if (!this.skillManager) {
            return { confirmed: false, card: null, noCard: true };
        }

        const lordSkill = await this.checkLordSkill(player, responseType, reason, sourcePlayer);
        if (lordSkill && lordSkill.confirmed) {
            return lordSkill;
        }

        // 八卦阵判定：当需要打出闪时（万箭齐发或杀），询问是否发动八卦阵
        // skipBagua参数用于避免在handleShaResponse中重复触发八卦阵
        if (!skipBagua && responseType === 'shan' && player.equips.armor && player.equips.armor.key === 'bagua') {
            const isAOE = sourceCard && (sourceCard.key === 'wanjian');
            const isSha = sourceCard && ['sha', 'huosha', 'leisha', 'bing_sha'].includes(sourceCard.key);

            if (isAOE || isSha) {
                let useBagua = false;
                if (player.isAI) {
                    useBagua = true;
                } else {
                    useBagua = await this.askForYesNo('八卦阵', '是否发动【八卦阵】进行判定？若判定为红色则视为打出【闪】。');
                }

                if (useBagua) {
                    this.log('【八卦阵】效果触发，进行判定！', 'skill');
                    this.showSkillEffect(player, '八卦阵', { equipKey: '八卦阵' });

                    const judgeCard = await this.judge(player, null, null, '八卦阵');

                    const judgeResultEl = document.getElementById('judge-result');
                    const container = document.getElementById('judge-animation-container');

                    if (judgeCard.isRed()) {
                        const resultMsg = '红色！视为打出【闪】';
                        this.log('判定结果为红色，视为打出【闪】！', 'system');

                        if (judgeResultEl) {
                            const suitColor = (typeof judgeCard.suit === 'object' ? judgeCard.suit.color : null) === 'red' ? '#e74c3c' : '#2c3e50';
                            const suitSymbol = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
                            judgeResultEl.innerHTML = `【八卦阵】<span class="judge-suit-color" style="color:${suitColor}">${suitSymbol}${judgeCard.rank}</span> ${resultMsg}`;
                            judgeResultEl.className = 'judge-result judge-show-suit';
                        }
                        if (container) {
                            container.classList.add('show');
                        }
                        await Utils.delay(1500);
                        if (container) {
                            container.classList.remove('show');
                        }

                        await this.discardJudgeCard(judgeCard, player, 'judge');
                        await Utils.delay(200);
                        await this.triggerAfterUseShan(player, judgeCard);

                        this.log(`${player.name} 【八卦阵】判定成功，视为打出【闪】`, 'system');
                        return { confirmed: true, card: null, bagua: true };
                    } else {
                        const resultMsg = '黑色！需要打出【闪】';
                        this.log('判定结果为黑色，需要打出【闪】！', 'system');

                        if (judgeResultEl) {
                            const suitColor = (typeof judgeCard.suit === 'object' ? judgeCard.suit.color : null) === 'red' ? '#e74c3c' : '#2c3e50';
                            const suitSymbol = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
                            judgeResultEl.innerHTML = `【八卦阵】<span class="judge-suit-color" style="color:${suitColor}">${suitSymbol}${judgeCard.rank}</span> ${resultMsg}`;
                            judgeResultEl.className = 'judge-result judge-show-suit';
                        }
                        if (container) {
                            container.classList.add('show');
                        }
                        await Utils.delay(1500);
                        if (container) {
                            container.classList.remove('show');
                        }

                        await this.discardJudgeCard(judgeCard, player, 'judge');
                        await Utils.delay(200);
                    }
                }
            }
        }

        if (player.isAI) {
            return this.aiAutoResponse(player, responseType, reason, sourcePlayer, sourceCard, hasJiushi);
        }

        const longdanSkill = this.skillManager.getPlayerSkill(player, 'longdan');
        const wushengSkill = this.skillManager.getPlayerSkill(player, 'wusheng');
        const jijiuSkill = this.skillManager.getPlayerSkill(player, 'jijiu');
        const isNotPlayerTurn = this.players[this.currentPlayerIndex] !== player;

        let cards = [];
        let title = '';
        let message = '';

        switch (responseType) {
            case 'shan':
                const longdanShaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
                if (longdanSkill) {
                    cards = player.hand.filter(c => c.key === 'shan' || longdanShaKeys.includes(c.key));
                } else {
                    cards = player.hand.filter(c => c.key === 'shan');
                }
                title = '需要打出【闪】';
                if (longdanSkill) {
                    title += '（可使用【杀】）';
                }
                if (customMessage) {
                    message = customMessage;
                } else {
                    message = `${sourcePlayer ? sourcePlayer.name : '有人'} 对你使用【杀】，是否打出【闪】？`;
                }
                if (longdanSkill) {
                    message += '（你可以用【杀】当【闪】打出）';
                }
                break;

            case 'sha':
                const shaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
                if (longdanSkill) {
                    cards = player.hand.filter(c => shaKeys.includes(c.key) || c.key === 'shan');
                } else if (wushengSkill) {
                    cards = player.hand.filter(c => shaKeys.includes(c.key) || c.isRed());
                } else {
                    cards = player.hand.filter(c => shaKeys.includes(c.key));
                }
                title = '需要打出【杀】';
                if (longdanSkill) {
                    title += '（可使用【闪】）';
                } else if (wushengSkill) {
                    title += '（可使用红色牌）';
                }
                if (customMessage) {
                    message = customMessage;
                } else {
                    message = `【${reason}】效果，是否打出【杀】？`;
                }
                if (longdanSkill) {
                    message += '（你可以用【闪】当【杀】使用）';
                } else if (wushengSkill) {
                    message += '（你可以用红色牌当【杀】使用）';
                }
                break;
                
            case 'tao':
                const isSavingSelf = player.name === reason;

                if (jijiuSkill && isNotPlayerTurn) {
                    if (isSavingSelf) {
                        cards = player.hand.filter(c => c.key === 'tao' || c.key === 'jiu' || c.isRed());
                    } else {
                        cards = player.hand.filter(c => c.key === 'tao' || c.isRed());
                    }
                    title = isSavingSelf ? '是否使用【桃】或【酒】（可使用红色牌）' : '是否使用【桃】（可使用红色牌）';
                } else {
                    if (isSavingSelf) {
                        cards = player.hand.filter(c => c.key === 'tao' || c.key === 'jiu');
                        title = '是否使用【桃】或【酒】';
                    } else {
                        cards = player.hand.filter(c => c.key === 'tao');
                        title = '是否使用【桃】';
                    }
                }

                const peachInfo = neededPeaches > 0 ? `（还需要${neededPeaches}个【桃】才能救活）` : '';

                if (customMessage) {
                    message = customMessage + peachInfo;
                } else {
                    message = `${reason} 处于濒死状态${peachInfo}，是否使用${isSavingSelf ? '【桃】或【酒】' : '【桃】'}救助？`;
                }
                if (jijiuSkill && isNotPlayerTurn) {
                    message += '（你可以用红色牌当【桃】使用）';
                }
                break;
                
            case 'wuxie':
                cards = player.hand.filter(c => c.key === 'wuxie');
                title = '是否使用【无懈可击】';
                if (customMessage) {
                    message = customMessage;
                } else {
                    message = `${sourcePlayer ? sourcePlayer.name : '有人'} 使用【${reason}】，是否使用【无懈可击】抵消？`;
                }
                break;
                
            default:
                return { confirmed: false, card: null };
        }

        if (cards.length === 0 && !hasJiushi) {
            return { confirmed: false, card: null, noCard: true };
        }

        const result = await this.showResponseDialog(title, message, cards, (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30), hasJiushi);
        return result;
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

                            const shaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
                            const shaCard = helper.hand.find(c => shaKeys.includes(c.key));
                            const wushengSkill = this.skillManager.getPlayerSkill(helper, 'wusheng');
                            const longdanSkill = this.skillManager.getPlayerSkill(helper, 'longdan');

                            let foundCard = shaCard;

                            if (!foundCard && longdanSkill) {
                                foundCard = helper.findCard('shan');
                            }

                            if (!foundCard && wushengSkill) {
                                foundCard = helper.hand.find(c => c.isRed());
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
                    const longdanShaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
                    card = player.hand.find(c => longdanShaKeys.includes(c.key));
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
                const shaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
                card = player.hand.find(c => shaKeys.includes(c.key));
                if (!card && longdanSkill) {
                    card = player.findCard('shan');
                }
                if (!card && wushengSkill) {
                    card = player.hand.find(c => c.isRed());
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
                    card = player.hand.find(c => c.isRed());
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
    
    async askForWuxie(sourcePlayer, cardName, targetPlayer = null) {
        if (!this.skillManager) {
            return false;
        }

        console.log(`[无懈可击] 开始询问无懈可击: cardName=${cardName}, sourcePlayer=${sourcePlayer ? sourcePlayer.name : 'null'}, targetPlayer=${targetPlayer ? targetPlayer.name : 'null'}`);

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
            if (!sourcePlayer) {
                message = `正在对 ${targetPlayer ? targetPlayer.name : '某角色'} 的【${cardName}】进行判定，是否使用【无懈可击】抵消？`;
            } else if (targetPlayer && targetPlayer !== sourcePlayer) {
                message = `${sourcePlayer.name} 对 ${targetPlayer.name} 使用【${cardName}】，是否使用【无懈可击】抵消？`;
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
        } else if (this.animationManager) {
            await this.animationManager.playAnimation('revealHero', {
                player: player,
                hero: hero,
                heroType: heroType
            });
        }
    }

    /**
     * 播放分队动画
     * @param {Object} teams - 队伍数据 { blue: [playerIds], red: [playerIds] }
     */
    async playTeamFormationAnimation(teams) {
        console.log('[Game] playTeamFormationAnimation called:', teams);
        
        if (this.skillAnimationManager && typeof this.skillAnimationManager.playTeamFormationAnimation === 'function') {
            await this.skillAnimationManager.playTeamFormationAnimation(teams);
        } else if (this.animationManager) {
            await this.animationManager.playAnimation('teamFormation', {
                teams: teams
            });
        }
    }
}

// 导出
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Game };
}