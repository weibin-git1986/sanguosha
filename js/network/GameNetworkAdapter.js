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
        this._animationDelay = 600;
        this._sequenceId = 0;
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
            seqId,
            timestamp: Date.now()
        };
        this._actionQueue.push(actionItem);
        console.log(`[ActionStream] Enqueued #${seqId} ${eventName} (blocking=${actionItem.blocking}, queueLen=${this._actionQueue.length})`);
        if (!this._isProcessingAction) {
            this._processActionQueue();
        }
    }

    blockActionStream() {
        if (this._isBlocked) return;
        this._isBlocked = true;
        console.log(`[ActionStream] Blocked (queueLen=${this._actionQueue.length})`);
    }

    unblockActionStream() {
        if (!this._isBlocked) return;
        this._isBlocked = false;
        console.log(`[ActionStream] Unblocked (queueLen=${this._actionQueue.length})`);
        if (this._blockResolver) {
            this._blockResolver();
            this._blockResolver = null;
        }
        if (!this._isProcessingAction && this._actionQueue.length > 0) {
            this._processActionQueue();
        }
    }

    async _waitForUnblock() {
        if (!this._isBlocked) return;
        return new Promise(resolve => {
            this._blockResolver = resolve;
        });
    }

    async _processActionQueue() {
        if (this._isProcessingAction) return;
        this._isProcessingAction = true;

        while (this._actionQueue.length > 0) {
            await this._waitForUnblock();

            if (this._actionQueue.length === 0) break;

            const { eventName, handler, blocking, seqId } = this._actionQueue.shift();
            console.log(`[ActionStream] Processing #${seqId} ${eventName} (blocking=${blocking}, remaining=${this._actionQueue.length})`);

            if (blocking) {
                this.blockActionStream();
            }

            try {
                await handler();
            } catch (error) {
                console.error(`[ActionStream] Error processing #${seqId} ${eventName}:`, error);
            }

            if (this.game && this.game.animationManager && !this.game.animationManager.isQueueEmpty()) {
                await this.game.animationManager.waitForQueueEmpty();
            }

            if (!blocking) {
                await new Promise(resolve => setTimeout(resolve, 50));
            }
        }

        this._isProcessingAction = false;
        console.log(`[ActionStream] Queue empty, processing complete`);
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

    connect(serverUrl) {
        return new Promise((resolve, reject) => {
            if (this.networkClient && this.networkClient.isConnected()) {
                resolve();
                return;
            }

            this.networkClient = new NetworkClient(serverUrl);
            this.setupEventHandlers();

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
        this.networkClient.on('connected', (data) => {
            if (this.game.onServerConnected) {
                this.game.onServerConnected(data);
            }
        });

        this.networkClient.on('disconnected', (data) => {
            this.isOnlineMode = false;
            if (this.game.onServerDisconnected) {
                this.game.onServerDisconnected(data);
            }
        });

        this.networkClient.on('reconnecting', (data) => {
            if (this.game.onServerReconnecting) {
                this.game.onServerReconnecting(data);
            }
        });

        this.networkClient.on('room_created', (data) => {
            if (data.success) {
                this.roomId = data.room.id;
                this.playerId = data.playerId;
                this.isHost = true;
            }
            if (this.game.onRoomCreated) {
                this.game.onRoomCreated(data);
            }
        });

        this.networkClient.on('room_joined', (data) => {
            if (data.success) {
                this.roomId = data.room.id;
                this.playerId = data.playerId;
                this.isHost = data.room.hostId === this.playerId;
            }
            if (this.game.onRoomJoined) {
                this.game.onRoomJoined(data);
            }
        });

        this.networkClient.on('room_left', (data) => {
            this.roomId = null;
            if (this.game.onRoomLeft) {
                this.game.onRoomLeft(data);
            }
        });

        this.networkClient.on('player_joined', (data) => {
            if (this.game.onPlayerJoined) {
                this.game.onPlayerJoined(data);
            }
        });

        this.networkClient.on('player_left', (data) => {
            if (this.game.onPlayerLeft) {
                this.game.onPlayerLeft(data);
            }
        });

        this.networkClient.on('player_ready', (data) => {
            if (this.game.onPlayerReady) {
                this.game.onPlayerReady(data);
            }
        });

        this.networkClient.on('game_start', (data) => {
            this.handleGameStart(data);
        });

        this.networkClient.on('hero_select_start', (data) => {
            if (!this.game.localPlayerId && this.playerId) {
                this.game.localPlayerId = this.playerId;
            }
            if (data.gameMode) {
                this.game.gameMode = data.gameMode;
            }
            if (data.heroSelectCount) {
                this.game.heroSelectCount = data.heroSelectCount;
            }
            if (data.isDualHeroMode !== undefined) {
                this.game.isDualHeroMode = data.isDualHeroMode;
            }
            if (data.dualHeroSubMode) {
                this.game.dualHeroSubMode = data.dualHeroSubMode;
            }
            if (data.heroesPerPlayer) {
                this.game.heroesPerPlayer = data.heroesPerPlayer;
            }
            if (this.game.handleOnlineHeroSelectStart) {
                this._heroSelectScreenShown = true;
                this.game.handleOnlineHeroSelectStart(data);
            }
        });

        this.networkClient.on('hero_selected', (data) => {
            if (this.game.handleOnlineHeroSelected) {
                this.game.handleOnlineHeroSelected(data);
            }
        });

        this.networkClient.on('hero_select_complete', (data) => {
            if (this.game.handleOnlineHeroSelectComplete) {
                this.game.handleOnlineHeroSelectComplete(data);
            }
        });

        this.networkClient.on('room_update', (data) => {
            if (this.game.onRoomUpdate) {
                this.game.onRoomUpdate(data);
            }
        });

        this.networkClient.on('host_transfer', (data) => {
            if (data.newHostId === this.playerId) {
                this.isHost = true;
            }
            if (this.game.onHostTransfer) {
                this.game.onHostTransfer(data);
            }
        });

        this.networkClient.on('ai_players_added', (data) => {
            if (this.game.onAIPlayersAdded) {
                this.game.onAIPlayersAdded(data);
            }
        });

        this.networkClient.on('all_ready', (data) => {
            if (this.game.onAllReady) {
                this.game.onAllReady(data);
            }
        });

        this.networkClient.on('turn_start', (data) => {
            if (!data) return;
            this.queueAction('turn_start', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                    this.game.currentPlayerIndex = this.game.players.findIndex(p => p && p.id === data.playerId);
                }
                if (this.game.onTurnStart) {
                    this.game.onTurnStart(data);
                }
                this.game.updateUI();
            });
        });

        this.networkClient.on('turn_end', (data) => {
            this.queueAction('turn_end', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.onTurnEnd) {
                    this.game.onTurnEnd(data);
                }
                this.game.updateUI();
            });
        });

        this.networkClient.on('phase_change', (data) => {
            if (!data) return;
            this.queueAction('phase_change', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                    this.game.currentPlayerIndex = this.game.players.findIndex(p => p && p.id === data.playerId);
                }
                if (this.game.onPhaseChange) {
                    this.game.onPhaseChange(data);
                }
                this.game.updateUI();
            });
        });

        this.networkClient.on('card_played', (data) => {
            if (data.card) {
                data.card = GameNetworkAdapter.enrichCard(data.card);
            }
            this.queueAction('card_played', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteCardPlayed) {
                    this.game.handleRemoteCardPlayed(data);
                }
            });
        });

        this.networkClient.on('card_draw', (data) => {
            this.queueAction('card_draw', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                const player = this.game.players.find(p => p && p.id === data.playerId);
                if (player && this.game.animateDrawCard) {
                    this.game.animateDrawCard(player, data.cardCount || 2);
                }
                this.game.updateUI();
            });
        });

        this.networkClient.on('card_used', (data) => {
            if (data.card) {
                data.card = GameNetworkAdapter.enrichCard(data.card);
            }
            this.queueAction('card_used', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (data.gameState && data.gameState.gameLog && this.game.syncGameLogFromServer) {
                    this.game.syncNewLogEntriesOnly(data.gameState.gameLog);
                }
                
                const playerId = data.playerId;
                const cardId = data.cardId;
                const card = data.card;
                
                if (playerId && cardId) {
                    const player = this.game.players.find(p => p && p.id === playerId);
                    if (player) {
                        const hasError = data.result && data.result.error;
                        if (!hasError) {
                            if (player.handCards) {
                                const cardIndex = player.handCards.findIndex(c => c && c.id === cardId);
                                if (cardIndex !== -1) {
                                    player.handCards.splice(cardIndex, 1);
                                }
                            }
                            if (player.hand) {
                                const cardIndex = player.hand.findIndex(c => c && c.id === cardId);
                                if (cardIndex !== -1) {
                                    player.hand.splice(cardIndex, 1);
                                }
                            }
                            if (card && ['sha', 'huosha', 'leisha', 'bing_sha'].includes(data.useAs || card.key)) {
                                player.shaCount = (player.shaCount || 0) + 1;
                            }
                        }
                        if (player.handCards) {
                            player.handCardCount = player.handCards.length;
                        } else if (player.hand) {
                            player.handCardCount = player.hand.length;
                        }
                    }
                    
                    if (playerId === this.playerId && this.game._pendingOptimisticUpdate) {
                        if (this.game.confirmOptimisticUpdate) {
                            this.game.confirmOptimisticUpdate(playerId, cardId);
                        }
                    }
                }
                
                if (this.game.handleRemoteUseCard) {
                    this.game.handleRemoteUseCard(data);
                }
                if (this.game.handleRemoteCardUse) {
                    this.game.handleRemoteCardUse(data);
                }
            });
        });

        this.networkClient.on('card_shown', (data) => {
            if (data.card) {
                data.card = GameNetworkAdapter.enrichCard(data.card);
            }
            this.queueAction('card_shown', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteCardShown) {
                    await this.game.handleRemoteCardShown(data);
                }
            });
        });

        this.networkClient.on('cards_discarded', (data) => {
            if (data.cards) {
                data.cards = data.cards.map(c => GameNetworkAdapter.enrichCard(c)).filter(c => c);
            }
            this.queueAction('cards_discarded', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteDiscard) {
                    this.game.handleRemoteDiscard(data);
                }
            });
        });

        this.networkClient.on('card_stolen', (data) => {
            this.queueAction('card_stolen', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleCardStolen) {
                    this.game.handleCardStolen(data);
                } else if (this.game.handleRemoteCardStolen) {
                    this.game.handleRemoteCardStolen(data);
                }
            });
        });

        this.networkClient.on('card_taken_from_hand', (data) => {
            if (data.card) {
                data.card = GameNetworkAdapter.enrichCard(data.card);
            }
            this.queueAction('card_taken_from_hand', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                const stolenData = {
                    sourceId: data.toId,
                    targetId: data.fromId,
                    card: data.card,
                    reason: data.reason,
                    zone: 'hand'
                };
                if (this.game.handleRemoteCardStolen) {
                    this.game.handleRemoteCardStolen(stolenData);
                }
            });
        });

        this.networkClient.on('card_transfer', (data) => {
            this.queueAction('card_transfer', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteCardTransfer) {
                    this.game.handleRemoteCardTransfer(data);
                }
                if (this.game.handleCardTransfer) {
                    this.game.handleCardTransfer(data);
                }
                this.game.updateUI();
            });
        });

        this.networkClient.on('card_removed', (data) => {
            this.queueAction('card_removed', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteCardRemoved) {
                    this.game.handleRemoteCardRemoved(data);
                }
                if (this.game.handleCardRemoved) {
                    this.game.handleCardRemoved(data);
                }
            });
        });

        this.networkClient.on('skill_activated', (data) => {
            if (data.result && data.result.usedAsSha && data.playerId) {
                const player = this.game.players.find(p => p && p.id === data.playerId);
                if (player) {
                    player.shaCount = (player.shaCount || 0) + 1;
                }
            }
            this.queueAction('skill_activated', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (data.skillId === 'fanjian' && data.phase === 'start') {
                    if (this.game.handleFanjianStart) {
                        this.game.handleFanjianStart(data);
                    }
                } else if (data.skillId === 'fanjian' && data.phase === 'end') {
                    if (this.game.handleFanjianEnd) {
                        this.game.handleFanjianEnd(data);
                    }
                } else if (this.game.handleRemoteUseSkill) {
                    this.game.handleRemoteUseSkill(data);
                }
            });
        });

        this.networkClient.on('fanjian_suit_selected', (data) => {
            this.queueAction('fanjian_suit_selected', async () => {
                if (this.game.handleFanjianSuitSelected) {
                    this.game.handleFanjianSuitSelected(data);
                }
            });
        });

        this.networkClient.on('fanjian_card_reveal', (data) => {
            this.queueAction('fanjian_card_reveal', async () => {
                if (this.game.handleFanjianCardReveal) {
                    await this.game.handleFanjianCardReveal(data);
                }
            });
        });

        this.networkClient.on('damage', (data) => {
            this.queueAction('damage', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteDamage) {
                    this.game.handleRemoteDamage(data);
                }
            });
        });

        this.networkClient.on('player_damaged', (data) => {
            this.queueAction('player_damaged', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteDamage) {
                    this.game.handleRemoteDamage(data);
                }
            });
        });

        this.networkClient.on('player_death', (data) => {
            if (data.discardedCards) {
                data.discardedCards = data.discardedCards.map(c => {
                    const enriched = GameNetworkAdapter.enrichCard(c);
                    if (enriched && enriched !== c) {
                        return { ...enriched, zone: c.zone, slot: c.slot };
                    }
                    return c;
                });
            }
            this.queueAction('player_death', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.onlineUI) {
                    this.game.onlineUI.hideWaitingIndicator();
                }
                if (this.game.handleRemotePlayerDeath) {
                    this.game.handleRemotePlayerDeath(data);
                }
            });
        });

        this.networkClient.on('heal', (data) => {
            const targetId = data.targetId || data.playerId;
            this.queueAction('heal', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                const amount = data.amount || 1;
                const player = this.game.players.find(p => p && p.id === targetId);
                if (player && this.game.showHeal) {
                    this.game.showHeal(player, amount);
                }
                if (this.game.onlineUI && data.source === 'tao' && targetId !== this.game.localPlayerId) {
                    this.game.onlineUI.hideWaitingIndicator();
                }
                this.game.updateUI();
            });
        });

        this.networkClient.on('judge_start', (data) => {
            if (data.judgeCard) {
                data.judgeCard = GameNetworkAdapter.enrichCard(data.judgeCard);
            }
            if (data.resultCard) {
                data.resultCard = GameNetworkAdapter.enrichCard(data.resultCard);
            }
            this.queueAction('judge_start', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteJudge) {
                    this.game.handleRemoteJudge(data);
                }
            });
        });

        this.networkClient.on('judge_result', (data) => {
            if (data.judgeCard) {
                data.judgeCard = GameNetworkAdapter.enrichCard(data.judgeCard);
            }
            if (data.resultCard) {
                data.resultCard = GameNetworkAdapter.enrichCard(data.resultCard);
            }
            this.queueAction('judge_result', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteJudgeResult) {
                    this.game.handleRemoteJudgeResult(data);
                }
            });
        });

        this.networkClient.on('player_dying', (data) => {
            this.queueAction('player_dying', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemotePlayerDying) {
                    this.game.handleRemotePlayerDying(data);
                }
                if (this.game.onlineUI && data.playerId !== this.game.localPlayerId) {
                    const dyingPlayer = this.game.players.find(p => p && p.id === data.playerId);
                    const playerName = dyingPlayer ? dyingPlayer.name : '对方';
                    this.game.onlineUI.showWaitingIndicator(playerName, 'dying');
                }
            });
        });

        this.networkClient.on('equip_change', (data) => {
            this.queueAction('equip_change', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteEquipChange) {
                    this.game.handleRemoteEquipChange(data);
                }
            });
        });

        this.networkClient.on('chain_bind', (data) => {
            this.queueAction('chain_bind', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteChainBind) {
                    this.game.handleRemoteChainBind(data);
                }
            });
        });

        this.networkClient.on('max_hp_change', (data) => {
            this.queueAction('max_hp_change', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteMaxHpChange) {
                    this.game.handleRemoteMaxHpChange(data);
                }
            });
        });

        this.networkClient.on('chain_unbind', (data) => {
            this.queueAction('chain_unbind', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteChainUnbind) {
                    this.game.handleRemoteChainUnbind(data);
                }
            });
        });

        this.networkClient.on('lose_hp', (data) => {
            this.queueAction('lose_hp', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteLoseHp) {
                    this.game.handleRemoteLoseHp(data);
                }
            });
        });

        this.networkClient.on('response_required', (data) => {
            try {
                this.pendingResponse = data;
                if (data.shownCard) {
                    data.shownCard = GameNetworkAdapter.enrichCard(data.shownCard);
                }
                this.queueAction('response_required', async () => {
                    if (data.gameState) {
                        this.syncPlayersFromState(data.gameState.players, data.gameState);
                    }
                    if (this.game.onResponseRequired) {
                        this.game.onResponseRequired(data);
                    }
                }, { blocking: true });
            } catch (error) {
                console.error('[GameNetworkAdapter] response_required handler error:', error);
                this.networkClient.sendResponse('pass', null);
                this.unblockActionStream();
            }
        });

        this.networkClient.on('player_response', (data) => {
            if (data.card) {
                data.card = GameNetworkAdapter.enrichCard(data.card);
            }
            this.queueAction('player_response', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.onlineUI) {
                    this.game.onlineUI.hideWaitingIndicator();
                }
                if (this.game.handleRemoteResponse) {
                    this.game.handleRemoteResponse(data);
                }
            });
        });

        this.networkClient.on('sha_dodged', (data) => {
            if (data.card) {
                data.card = GameNetworkAdapter.enrichCard(data.card);
            }
            this.queueAction('sha_dodged', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.onlineUI) {
                    this.game.onlineUI.hideWaitingIndicator();
                }
                if (this.game.handleRemoteShaDodged) {
                    this.game.handleRemoteShaDodged(data);
                }
            });
        });

        this.networkClient.on('chain_change', (data) => {
            this.queueAction('chain_change', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (data.playerId !== undefined && data.chained !== undefined) {
                    const player = this.game.players.find(p => p && p.id === data.playerId);
                    if (player) {
                        player.chained = data.chained;
                    }
                }
                this.game.updateUI();
            });
        });

        this.networkClient.on('discard_required', (data) => {
            this.queueAction('discard_required', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.onDiscardRequired) {
                    this.game.onDiscardRequired(data);
                }
            }, { blocking: true });
        });

        this.networkClient.on('equip_effect', (data) => {
            this.queueAction('equip_effect', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteEquipEffect) {
                    this.game.handleRemoteEquipEffect(data);
                }
                if (this.game.handleEquipEffect) {
                    this.game.handleEquipEffect(data);
                }
            });
        });

        this.networkClient.on('wugu_cards', (data) => {
            this.queueAction('wugu_cards', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteWuguReveal) {
                    this.game.handleRemoteWuguReveal(data);
                }
            });
        });

        this.networkClient.on('guanxing_cards', (data) => {
            if (data.cards) {
                data.cards = data.cards.map(c => GameNetworkAdapter.enrichCard(c)).filter(c => c);
            }
            this.queueAction('guanxing_cards', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteGuanxingCards) {
                    this.game.handleRemoteGuanxingCards(data);
                }
            }, { blocking: true });
        });

        this.networkClient.on('wugu_reveal', (data) => {
            if (data.cards) {
                data.cards = data.cards.map(c => GameNetworkAdapter.enrichCard(c)).filter(c => c);
            }
            this.queueAction('wugu_reveal', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteWuguReveal) {
                    this.game.handleRemoteWuguReveal(data);
                }
            });
        });

        this.networkClient.on('wugu_selecting', (data) => {
            this.queueAction('wugu_selecting', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteWuguSelecting) {
                    this.game.handleRemoteWuguSelecting(data);
                }
            });
        });

        this.networkClient.on('judge_retouch', (data) => {
            if (data.originalCard) {
                data.originalCard = GameNetworkAdapter.enrichCard(data.originalCard);
            }
            if (data.newCard) {
                data.newCard = GameNetworkAdapter.enrichCard(data.newCard);
            }
            this.queueAction('judge_retouch', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteJudgeRetouch) {
                    this.game.handleRemoteJudgeRetouch(data);
                }
            });
        });

        this.networkClient.on('player_flip', (data) => {
            this.queueAction('player_flip', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemotePlayerFlip) {
                    this.game.handleRemotePlayerFlip(data);
                }
            });
        });

        this.networkClient.on('timing', (data) => {
            this.queueAction('timing', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
            });
        });

        this.networkClient.on('game_end', (data) => {
            this._actionQueue = [];
            this._isBlocked = false;
            if (this._blockResolver) {
                this._blockResolver();
                this._blockResolver = null;
            }
            if (this.game.onOnlineGameEnd) {
                this.game.onOnlineGameEnd(data);
            }
        });

        this.networkClient.on('player_disconnected', (data) => {
            if (data.playerName) {
                this.game.log(`${data.playerName} 断开连接，由AI接管`, 'system');
            }
            if (this.game.onPlayerDisconnected) {
                this.game.onPlayerDisconnected(data);
            }
        });

        this.networkClient.on('game_log', (data) => {
            if (data.message) {
                if (this.game.syncGameLogFromServer) {
                    this.game.syncGameLogFromServer([{
                        timestamp: data.timestamp || Date.now(),
                        message: data.message,
                        type: data.type || 'system',
                        data: data.data || null
                    }]);
                } else if (this.game.log) {
                    const existingLog = this.game.gameLog?.find(l => l.message === data.message && Math.abs(l.timestamp - (data.timestamp || 0)) < 1000);
                    if (!existingLog) {
                        this.game.log(data.message, data.type || 'system', data.data || null);
                    }
                }
            }
        });

        this.networkClient.on('game_error', (data) => {
            console.error('[GameNetworkAdapter] Game error:', data);
            if (this.game.onGameError) {
                this.game.onGameError(data);
            }
        });

        this.networkClient.on('action_result', (data) => {
            if (this.game.onActionResult) {
                this.game.onActionResult(data);
            }
        });

        this.networkClient.on('room_error', (data) => {
            console.error('[GameNetworkAdapter] Room error:', data);
            if (this.game.onRoomError) {
                this.game.onRoomError(data);
            }
        });

        this.networkClient.on('latency_update', (data) => {
            if (this.game.onLatencyUpdate) {
                this.game.onLatencyUpdate(data);
            }
        });

        this.networkClient.on('wugu_selected', (data) => {
            if (data.card) {
                data.card = GameNetworkAdapter.enrichCard(data.card);
            }
            if (data.remainingCards) {
                data.remainingCards = data.remainingCards.map(c => GameNetworkAdapter.enrichCard(c)).filter(c => c);
            }
            this.queueAction('wugu_selected', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteWuguSelected) {
                    this.game.handleRemoteWuguSelected(data);
                }
            });
        });

        this.networkClient.on('wugu_complete', (data) => {
            this.queueAction('wugu_complete', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRemoteWuguComplete) {
                    this.game.handleRemoteWuguComplete(data);
                }
            });
        });

        this.networkClient.on('pindian_start', (data) => {
            this.queueAction('pindian_start', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.onlineUI) {
                    this.game.onlineUI.showPindianStart(data);
                }
            });
        });

        this.networkClient.on('pindian_cards_selected', (data) => {
            this.queueAction('pindian_cards_selected', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.onlineUI) {
                    this.game.onlineUI.showPindianAnimation(data);
                }
            });
        });

        this.networkClient.on('pindian_result', (data) => {
            this.queueAction('pindian_result', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.onlineUI) {
                    await new Promise(resolve => setTimeout(resolve, 1800));
                    this.game.onlineUI.showPindianResult(data);
                }
                this.game.updateUI();
            });
        });

        this.networkClient.on('debug_card_added', (data) => {
            if (data.gameState) {
                this.syncPlayersFromState(data.gameState.players, data.gameState);
            }
            if (data.playerId === this.game.localPlayerId && data.card) {
                this.game.log(`[调试] 获得卡牌: ${data.card.name || data.cardKey}`, 'system');
            }
            this._forceRefreshAllPlayerPanels();
            this.game.updateUI();
        });

        this.networkClient.on('debug_identity_set', (data) => {
            if (data.gameState) {
                this.syncPlayersFromState(data.gameState.players, data.gameState);
            }
            const identityNames = { lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' };
            const player = this.game.players && this.game.players.find(p => p.id === data.playerId);
            if (player) {
                this.game.log(`[调试] ${player.name} 身份变更为 ${identityNames[data.identity] || data.identity}`, 'system');
            }
            this._forceRefreshAllPlayerPanels();
            this.game.updateUI();
        });

        this.networkClient.on('debug_hero_set', (data) => {
            if (data.gameState) {
                this.syncPlayersFromState(data.gameState.players, data.gameState);
            }
            const player = this.game.players && this.game.players.find(p => p.id === data.playerId);
            if (player) {
                const heroData = HERO_DATABASE[data.heroKey];
                if (heroData) {
                    this.game.log(`[调试] ${player.name} 武将变更为 ${heroData.name}`, 'system');
                }
            }
            this._forceRefreshAllPlayerPanels();
            this.game.updateUI();
        });

        this.networkClient.on('debug_dual_hero_set', (data) => {
            if (data.gameState) {
                this.syncPlayersFromState(data.gameState.players, data.gameState);
            }
            const player = this.game.players && this.game.players.find(p => p.id === data.playerId);
            if (player) {
                const primaryName = HERO_DATABASE[data.primaryHeroKey]?.name || data.primaryHeroKey;
                const secondaryName = HERO_DATABASE[data.secondaryHeroKey]?.name || data.secondaryHeroKey;
                const subModeLabel = data.dualHeroSubMode === 'an' ? '暗双将' : '明双将';
                this.game.log(`[调试] ${player.name} 武将变更为 ${primaryName}/${secondaryName}（${subModeLabel}）`, 'system');
            }
            this._forceRefreshAllPlayerPanels();
            this.game.updateUI();
        });

        this.networkClient.on('debug_primary_hero_set', (data) => {
            if (data.gameState) {
                this.syncPlayersFromState(data.gameState.players, data.gameState);
            }
            const player = this.game.players && this.game.players.find(p => p.id === data.playerId);
            if (player) {
                const heroData = HERO_DATABASE[data.heroKey];
                if (heroData) {
                    this.game.log(`[调试] ${player.name} 主将变更为 ${heroData.name}`, 'system');
                }
            }
            this._forceRefreshAllPlayerPanels();
            this.game.updateUI();
        });

        this.networkClient.on('debug_secondary_hero_set', (data) => {
            if (data.gameState) {
                this.syncPlayersFromState(data.gameState.players, data.gameState);
            }
            const player = this.game.players && this.game.players.find(p => p.id === data.playerId);
            if (player) {
                const heroData = HERO_DATABASE[data.heroKey];
                if (heroData) {
                    this.game.log(`[调试] ${player.name} 副将变更为 ${heroData.name}`, 'system');
                }
            }
            this._forceRefreshAllPlayerPanels();
            this.game.updateUI();
        });

        this.networkClient.on('tianyi_win', (data) => {
            this.queueAction('tianyi_win', async () => {
                if (this.game.handleRemoteTianyiWin) {
                    this.game.handleRemoteTianyiWin(data);
                }
                this.game.updateUI();
            });
        });

        this.networkClient.on('tianyi_lose', (data) => {
            this.queueAction('tianyi_lose', async () => {
                if (this.game.handleRemoteTianyiLose) {
                    this.game.handleRemoteTianyiLose(data);
                }
                this.game.updateUI();
            });
        });

        this.networkClient.on('reveal_hero_prompt', (data) => {
            this.queueAction('reveal_hero_prompt', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleRevealHeroPrompt) {
                    this.game.handleRevealHeroPrompt(data);
                }
            }, { blocking: true });
        });

        this.networkClient.on('hero_revealed', (data) => {
            this.queueAction('hero_revealed', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleHeroRevealed) {
                    this.game.handleHeroRevealed(data);
                }
                this._forceRefreshAllPlayerPanels();
                this.game.updateUI();
            });
        });

        this.networkClient.on('teams_assigned', (data) => {
            this.queueAction('teams_assigned', async () => {
                if (data.gameState) {
                    this.syncPlayersFromState(data.gameState.players, data.gameState);
                }
                if (this.game.handleTeamsAssigned) {
                    this.game.handleTeamsAssigned(data);
                }
                this._forceRefreshAllPlayerPanels();
                this.game.updateUI();
            });
        });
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
                }, 100);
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
                        for (let i = 0; i < playerState.heroes.length && i < existingPlayer.heroes.length; i++) {
                            existingPlayer.heroes[i].status = playerState.heroes[i].status;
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
                            id: Math.random().toString(36).substr(2, 9),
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
                            id: Math.random().toString(36).substr(2, 9),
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
        if (!this.networkClient) {
            return;
        }
        const result = this.networkClient.sendResponse(response, cardId, extraData);
        this.unblockActionStream();
        return result;
    }

    discardCards(cardIds) {
        if (!this.networkClient) {
            return;
        }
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
        if (!this.networkClient) {
            return;
        }
        const result = this.networkClient.send('reveal_hero', { heroSlot });
        this.unblockActionStream();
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