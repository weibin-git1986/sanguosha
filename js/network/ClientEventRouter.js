/**
 * I-11 修复：集中管理 networkClient.on 路由。
 * 之前 60 个事件全部手写在 js/network/GameNetworkAdapter.js 第 217-985 行，难统一管理。
 * 本类把 60 个 handler 抽成方法，对外只暴露 registerAll(networkClient)。
 *
 * 设计模式：每种事件对应一个 handler 方法，handler 通过 ctx (adapter) 访问
 * this.game / this.queueAction / this.syncPlayersFromState / GameNetworkAdapter.enrichCard 等。
 */
class ClientEventRouter {
    constructor(adapter) {
        this.adapter = adapter;
        this.game = adapter.game;
        this.playerId = adapter.playerId;
        this.queueAction = adapter.queueAction.bind(adapter);
        this.syncPlayersFromState = adapter.syncPlayersFromState.bind(adapter);
        this.unblockActionStream = adapter.unblockActionStream.bind(adapter);
        this._reauthInProgress = false;
    }

    /**
     * Bug6 修复：判断交互事件是否针对本地玩家
     *   方案A 修复（response_required/discard_required/guanxing_cards/reveal_hero_prompt
     *   不走 queueAction）后，原实现对所有事件都 blockActionStream，但 onXxx 方法内部
     *   对非本地玩家直接 return（此时 unblockActionStream 无效，因为还没 block），
     *   导致 block 后永远不 unblock，后续事件（如 damage）永远阻塞在 _waitForUnblock。
     *   修复：只有本地玩家需要响应时才 block。
     *   判断逻辑与 NetworkGameMixin.onResponseRequired 内部一致（playerId/yourPlayerId
     *   匹配 localPlayerId 或 humanPlayer.id）。
     */
    _isLocalPlayerInteraction(data) {
        const playerId = data.playerId;
        const yourPlayerId = data.yourPlayerId;
        const localPlayerId = this.game.localPlayerId;
        const humanPlayerId = this.game.humanPlayer?.id;
        return playerId === localPlayerId ||
               playerId === humanPlayerId ||
               yourPlayerId === localPlayerId ||
               yourPlayerId === humanPlayerId;
    }

    registerAll(networkClient) {
        // 简单转发（只调 this.game.onXxx）
        const simpleEvents = {
            'connected': (data) => this.game.onServerConnected?.(data),
            'disconnected': (data) => {
                this.adapter.isOnlineMode = false;
                this.game.onServerDisconnected?.(data);
            },
            'reconnecting': (data) => this.game.onServerReconnecting?.(data),
            'room_created': (data) => {
                if (data.success) {
                    this.adapter.roomId = data.room.id;
                    this.adapter.playerId = data.playerId;
                    this.adapter.isHost = true;
                }
                this.game.onRoomCreated?.(data);
            },
            'room_joined': (data) => {
                if (data.success) {
                    this.adapter.roomId = data.room.id;
                    this.adapter.playerId = data.playerId;
                    this.adapter.isHost = data.room.hostId === this.adapter.playerId;
                }
                this.game.onRoomJoined?.(data);
            },
            'room_left': (data) => {
                this.adapter.roomId = null;
                this.game.onRoomLeft?.(data);
            },
            'player_joined': (data) => this.game.onPlayerJoined?.(data),
            'player_left': (data) => this.game.onPlayerLeft?.(data),
            'player_ready': (data) => this.game.onPlayerReady?.(data),
            'hero_selected': (data) => this.game.handleOnlineHeroSelected?.(data),
            'hero_select_complete': (data) => this.game.handleOnlineHeroSelectComplete?.(data),
            'room_update': (data) => this.game.onRoomUpdate?.(data),
            'host_transfer': (data) => {
                if (data.newHostId === this.adapter.playerId) {
                    this.adapter.isHost = true;
                }
                this.game.onHostTransfer?.(data);
            },
            'ai_players_added': (data) => this.game.onAIPlayersAdded?.(data),
            'all_ready': (data) => this.game.onAllReady?.(data),
            'judge_retouch': (data) => this._onJudgeRetouch(data),
            'player_flip': (data) => this._onPlayerFlip(data),
            'jiu_used': (data) => this._onJiuUsed(data),
            'player_disconnected': (data) => this._onPlayerDisconnected(data)
        };
        for (const [eventName, handler] of Object.entries(simpleEvents)) {
            networkClient.on(eventName, handler);
        }

        // game_start 走 handleGameStart
        networkClient.on('game_start', (data) => this.adapter.handleGameStart(data));

        // hero_select_start
        networkClient.on('hero_select_start', (data) => this._onHeroSelectStart(data));

        // 复杂 handler（用 queueAction + enrichCard + gameState 同步）
        const complexEvents = {
            'turn_start': this._onTurnStart,
            'turn_end': this._onTurnEnd,
            'phase_change': this._onPhaseChange,
            'card_played': this._onCardPlayed,
            'card_draw': this._onCardDraw,
            'card_used': this._onCardUsed,
            'card_shown': this._onCardShown,
            'cards_discarded': this._onCardsDiscarded,
            'card_stolen': this._onCardStolen,
            'card_taken_from_hand': this._onCardTakenFromHand,
            'card_transfer': this._onCardTransfer,
            'card_removed': this._onCardRemoved,
            'skill_activated': this._onSkillActivated,
            'fanjian_suit_selected': this._onFanjianSuitSelected,
            'fanjian_card_reveal': this._onFanjianCardReveal,
            'damage': this._onDamage,
            'player_damaged': this._onPlayerDamaged,
            'player_death': this._onPlayerDeath,
            'heal': this._onHeal,
            'judge_start': this._onJudgeStart,
            'judge_result': this._onJudgeResult,
            'player_dying': this._onPlayerDying,
            'equip_change': this._onEquipChange,
            'chain_bind': this._onChainBind,
            'chain_unbind': this._onChainUnbind,
            'lose_hp': this._onLoseHp,
            'max_hp_change': this._onMaxHpChange,
            'response_required': this._onResponseRequired,
            'player_response': this._onPlayerResponse,
            'sha_dodged': this._onShaDodged,
            'chain_change': this._onChainChange,
            'discard_required': this._onDiscardRequired,
            'equip_effect': this._onEquipEffect,
            'wugu_cards': this._onWuguCards,
            'wugu_reveal': this._onWuguReveal,
            'wugu_selecting': this._onWuguSelecting,
            'guanxing_cards': this._onGuanxingCards,
            'timing': this._onTiming,
            'game_end': this._onGameEnd,
            'game_log': this._onGameLog,
            'game_error': this._onGameError,
            'action_result': this._onActionResult,
            'room_error': this._onRoomError,
            'latency_update': this._onLatencyUpdate,
            'wugu_selected': this._onWuguSelected,
            'wugu_complete': this._onWuguComplete,
            'pindian_start': this._onPindianStart,
            'pindian_cards_selected': this._onPindianCardsSelected,
            'pindian_result': this._onPindianResult,
            'debug_card_added': this._onDebugCardAdded,
            'debug_identity_set': this._onDebugIdentitySet,
            'debug_hero_set': this._onDebugHeroSet,
            'debug_dual_hero_set': this._onDebugDualHeroSet,
            'debug_primary_hero_set': this._onDebugPrimaryHeroSet,
            'debug_secondary_hero_set': this._onDebugSecondaryHeroSet,
            'tianyi_win': this._onTianyiWin,
            'tianyi_lose': this._onTianyiLose,
            'reveal_hero_prompt': this._onRevealHeroPrompt,
            'hero_revealed': this._onHeroRevealed,
            'teams_assigned': this._onTeamsAssigned
        };
        for (const [eventName, handler] of Object.entries(complexEvents)) {
            networkClient.on(eventName, (data) => handler.call(this, data));
        }
    }

    // ============================================================
    // 简单/转发 handler
    // ============================================================
    _onHeroSelectStart(data) {
        if (!this.game.localPlayerId && this.adapter.playerId) {
            this.game.localPlayerId = this.adapter.playerId;
        }
        if (data.gameMode) this.game.gameMode = data.gameMode;
        if (data.heroSelectCount) this.game.heroSelectCount = data.heroSelectCount;
        if (data.isDualHeroMode !== undefined) this.game.isDualHeroMode = data.isDualHeroMode;
        if (data.dualHeroSubMode) this.game.dualHeroSubMode = data.dualHeroSubMode;
        if (data.heroesPerPlayer) this.game.heroesPerPlayer = data.heroesPerPlayer;
        if (this.game.handleOnlineHeroSelectStart) {
            this.adapter._heroSelectScreenShown = true;
            this.game.handleOnlineHeroSelectStart(data);
        }
    }

    _onJudgeRetouch(data) {
        if (data.originalCard) data.originalCard = GameNetworkAdapter.enrichCard(data.originalCard);
        if (data.newCard) data.newCard = GameNetworkAdapter.enrichCard(data.newCard);
        this.queueAction('judge_retouch', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteJudgeRetouch?.(data);
        });
    }

    _onPlayerFlip(data) {
        this.queueAction('player_flip', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemotePlayerFlip?.(data);
        });
    }

    _onJiuUsed(data) {
        this.queueAction('jiu_used', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteJiuUsed?.(data);
        });
    }

    _onPlayerDisconnected(data) {
        if (data.playerName) {
            this.game.log(`${data.playerName} 断开连接，由AI接管`, 'system');
        }
        this.game.onPlayerDisconnected?.(data);
    }

    // ============================================================
    // 复杂 handler（保留原 GameNetworkAdapter 全部逻辑）
    // ============================================================
    _onTurnStart(data) {
        if (!data) return;
        this.queueAction('turn_start', async () => {
            if (data.gameState) {
                this.syncPlayersFromState(data.gameState.players, data.gameState);
                this.game.currentPlayerIndex = this.game.players.findIndex(p => p && p.id === data.playerId);
            }
            this.game.onTurnStart?.(data);
            this.game.updateUI();
        });
    }

    _onTurnEnd(data) {
        this.queueAction('turn_end', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.onTurnEnd?.(data);
            this.game.updateUI();
        });
    }

    _onPhaseChange(data) {
        if (!data) return;
        this.queueAction('phase_change', async () => {
            if (data.gameState) {
                this.syncPlayersFromState(data.gameState.players, data.gameState);
                this.game.currentPlayerIndex = this.game.players.findIndex(p => p && p.id === data.playerId);
            }
            this.game.onPhaseChange?.(data);
            this.game.updateUI();
        });
    }

    _onCardPlayed(data) {
        if (data.card) data.card = GameNetworkAdapter.enrichCard(data.card);
        this.queueAction('card_played', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteCardPlayed?.(data);
        });
    }

    _onCardDraw(data) {
        this.queueAction('card_draw', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            const player = this.game.players.find(p => p && p.id === data.playerId);
            if (player && this.game.animateDrawCard) this.game.animateDrawCard(player, data.cardCount || 2);
            this.game.updateUI();
        });
    }

    _onCardUsed(data) {
        if (data.card) data.card = GameNetworkAdapter.enrichCard(data.card);
        this.queueAction('card_used', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            if (data.gameState?.gameLog && this.game.syncGameLogFromServer) {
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
                            const idx = player.handCards.findIndex(c => c && c.id === cardId);
                            if (idx !== -1) player.handCards.splice(idx, 1);
                        }
                        if (player.hand) {
                            const idx = player.hand.findIndex(c => c && c.id === cardId);
                            if (idx !== -1) player.hand.splice(idx, 1);
                        }
                        if (card && SHA_KEYS.includes(data.useAs || card.key)) {
                            player.shaCount = (player.shaCount || 0) + 1;
                        }
                    }
                    if (player.handCards) player.handCardCount = player.handCards.length;
                    else if (player.hand) player.handCardCount = player.hand.length;
                }
                if (playerId === this.adapter.playerId && this.game._pendingOptimisticUpdate) {
                    this.game.confirmOptimisticUpdate?.(playerId, cardId);
                }
            }
            // Bug6 修复：await handleRemoteUseCard 确保卡牌飞行动画完成后再处理下一个事件
            //   原实现不 await，导致卡牌使用动画与后续伤害/回血动画顺序错乱
            await this.game.handleRemoteUseCard?.(data);
            this.game.handleRemoteCardUse?.(data);
        });
    }

    _onCardShown(data) {
        if (data.card) data.card = GameNetworkAdapter.enrichCard(data.card);
        this.queueAction('card_shown', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            if (this.game.handleRemoteCardShown) await this.game.handleRemoteCardShown(data);
        });
    }

    _onCardsDiscarded(data) {
        if (data.cards) data.cards = data.cards.map(c => GameNetworkAdapter.enrichCard(c)).filter(c => c);
        this.queueAction('cards_discarded', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteDiscard?.(data);
        });
    }

    _onCardStolen(data) {
        this.queueAction('card_stolen', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            if (this.game.handleCardStolen) this.game.handleCardStolen(data);
            else this.game.handleRemoteCardStolen?.(data);
        });
    }

    _onCardTakenFromHand(data) {
        if (data.card) data.card = GameNetworkAdapter.enrichCard(data.card);
        this.queueAction('card_taken_from_hand', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            const stolenData = {
                sourceId: data.toId, targetId: data.fromId,
                card: data.card, reason: data.reason, zone: 'hand'
            };
            this.game.handleRemoteCardStolen?.(stolenData);
        });
    }

    _onCardTransfer(data) {
        this.queueAction('card_transfer', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            // Bug 修复：await 转移动画完成后再处理下一个事件（与 _onCardUsed 模式一致）
            //   同时移除死调用 handleCardTransfer（全工程无任何定义）
            await this.game.handleRemoteCardTransfer?.(data);
            this.game.updateUI();
        });
    }

    _onCardRemoved(data) {
        this.queueAction('card_removed', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteCardRemoved?.(data);
            this.game.handleCardRemoved?.(data);
        });
    }

    _onSkillActivated(data) {
        if (data.result && data.result.usedAsSha && data.playerId) {
            const player = this.game.players.find(p => p && p.id === data.playerId);
            if (player) player.shaCount = (player.shaCount || 0) + 1;
        }
        this.queueAction('skill_activated', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            if (data.skillId === 'fanjian' && data.phase === 'start') {
                this.game.handleFanjianStart?.(data);
            } else if (data.skillId === 'fanjian' && data.phase === 'end') {
                this.game.handleFanjianEnd?.(data);
            } else {
                this.game.handleRemoteUseSkill?.(data);
            }
        });
    }

    _onFanjianSuitSelected(data) {
        this.queueAction('fanjian_suit_selected', async () => {
            this.game.handleFanjianSuitSelected?.(data);
        });
    }

    _onFanjianCardReveal(data) {
        this.queueAction('fanjian_card_reveal', async () => {
            if (this.game.handleFanjianCardReveal) await this.game.handleFanjianCardReveal(data);
        });
    }

    _onDamage(data) {
        this.queueAction('damage', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            // Bug6 修复：await handleRemoteDamage 确保伤害动画完成后再处理下一个事件
            await this.game.handleRemoteDamage?.(data);
        });
    }

    _onPlayerDamaged(data) {
        this.queueAction('player_damaged', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            // Bug6 修复：await handleRemoteDamage 确保伤害动画完成后再处理下一个事件
            await this.game.handleRemoteDamage?.(data);
        });
    }

    _onPlayerDeath(data) {
        if (data.discardedCards) {
            data.discardedCards = data.discardedCards.map(c => {
                const enriched = GameNetworkAdapter.enrichCard(c);
                if (enriched && enriched !== c) return { ...enriched, zone: c.zone, slot: c.slot };
                return c;
            });
        }
        this.queueAction('player_death', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.onlineUI?.hideWaitingIndicator?.();
            this.game.handleRemotePlayerDeath?.(data);
        });
    }

    _onHeal(data) {
        const targetId = data.targetId || data.playerId;
        this.queueAction('heal', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            const amount = data.amount || 1;
            const player = this.game.players.find(p => p && p.id === targetId);
            // Bug6 修复：await showHeal 确保回血动画完成后再处理下一个事件
            //   原实现不 await，导致回血动画与后续卡牌动画顺序错乱（如桃动画后才显示回血）
            if (player && this.game.showHeal) await this.game.showHeal(player, amount);
            if (this.game.onlineUI && data.source === 'tao' && targetId !== this.game.localPlayerId) {
                this.game.onlineUI.hideWaitingIndicator();
            }
            this.game.updateUI();
        });
    }

    _onJudgeStart(data) {
        if (data.judgeCard) data.judgeCard = GameNetworkAdapter.enrichCard(data.judgeCard);
        if (data.resultCard) data.resultCard = GameNetworkAdapter.enrichCard(data.resultCard);
        this.queueAction('judge_start', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            // 必须 await 判定动画，否则 queueAction 仅用 50ms 间隔就处理下一个事件
            // （如 response_required 鬼才/鬼道弹窗），导致动画与弹窗重叠
            await this.game.handleRemoteJudge?.(data);
        });
    }

    _onJudgeResult(data) {
        if (data.judgeCard) data.judgeCard = GameNetworkAdapter.enrichCard(data.judgeCard);
        if (data.resultCard) data.resultCard = GameNetworkAdapter.enrichCard(data.resultCard);
        this.queueAction('judge_result', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this.game.handleRemoteJudgeResult?.(data);
        });
    }

    _onPlayerDying(data) {
        this.queueAction('player_dying', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemotePlayerDying?.(data);
            if (this.game.onlineUI && data.playerId !== this.game.localPlayerId) {
                const dyingPlayer = this.game.players.find(p => p && p.id === data.playerId);
                const playerName = dyingPlayer ? dyingPlayer.name : '对方';
                this.game.onlineUI.showWaitingIndicator(playerName, 'dying');
            }
        });
    }

    _onEquipChange(data) {
        this.queueAction('equip_change', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteEquipChange?.(data);
        });
    }

    _onChainBind(data) {
        this.queueAction('chain_bind', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteChainBind?.(data);
        });
    }

    _onChainUnbind(data) {
        this.queueAction('chain_unbind', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteChainUnbind?.(data);
        });
    }

    _onLoseHp(data) {
        this.queueAction('lose_hp', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteLoseHp?.(data);
        });
    }

    _onMaxHpChange(data) {
        this.queueAction('max_hp_change', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteMaxHpChange?.(data);
        });
    }

    _onResponseRequired(data) {
        try {
            this.adapter.pendingResponse = data;
            if (data.shownCard) data.shownCard = GameNetworkAdapter.enrichCard(data.shownCard);
            // Bug4/Bug5 修复（方案A）：response_required 是需要玩家立即响应的交互事件，
            // 不应被动画队列阻塞。之前走 queueAction 会被排在前面的 damage 动画（~1s）阻塞，
            // 导致客户端倒计时（从弹窗显示开始）与服务端超时（从 emit 开始）存在 ~1s 不可见偏差，
            // 玩家以为还剩 1s 时服务端已超时，遗计/濒死选酒被判无效。
            // 修复：直接同步处理，不走 queueAction。gameState 同步和 onResponseRequired 立即执行，
            // 动画在后台继续播放，不影响玩家响应交互。
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.onResponseRequired?.(data);
            // Bug6 修复：只有本地玩家需要响应时才阻塞动作流。
            //   原实现：无论是否本地玩家都 blockActionStream，但 onResponseRequired 对非本地玩家
            //   直接 return（其内部 unblockActionStream 此时无效，因为还没 block），
            //   导致其他玩家的 response_required（如南蛮入侵时其他玩家需出杀）block 后永远不 unblock，
            //   后续 damage 事件永远阻塞在 _waitForUnblock，表现为"对方受伤完全没有动画"。
            //   修复：只有本地玩家需要响应时才 block，玩家响应后 sendResponse → unblock。
            if (this._isLocalPlayerInteraction(data)) {
                this.adapter.blockActionStream();
            }
        } catch (error) {
            console.error('[GameNetworkAdapter] response_required handler error:', error);
            this.adapter.networkClient.sendResponse('pass', null);
            this.unblockActionStream();
        }
    }

    _onPlayerResponse(data) {
        if (data.card) data.card = GameNetworkAdapter.enrichCard(data.card);
        this.queueAction('player_response', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.onlineUI?.hideWaitingIndicator?.();
            // Bug7 修复：await handleRemoteResponse 确保响应卡牌飞牌动画完成后再处理下一个事件
            //   原实现不 await，与 _onCardUsed/​_onDamage/​_onHeal 模式不一致，
            //   导致 updateUI 在动画启动后立即调用，可能影响飞牌元素可见性
            await this.game.handleRemoteResponse?.(data);
        });
    }

    _onShaDodged(data) {
        if (data.card) data.card = GameNetworkAdapter.enrichCard(data.card);
        this.queueAction('sha_dodged', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.onlineUI?.hideWaitingIndicator?.();
            this.game.handleRemoteShaDodged?.(data);
        });
    }

    _onChainChange(data) {
        this.queueAction('chain_change', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            if (data.playerId !== undefined && data.chained !== undefined) {
                const player = this.game.players.find(p => p && p.id === data.playerId);
                if (player) player.chained = data.chained;
            }
            this.game.updateUI();
        });
    }

    _onDiscardRequired(data) {
        // Bug4/Bug5 修复（方案A）：discard_required 是需要玩家立即响应的交互事件，不应被动画队列阻塞
        if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
        this.game.onDiscardRequired?.(data);
        // Bug6 修复：只有本地玩家需要弃牌时才阻塞动作流（同 _onResponseRequired）
        if (this._isLocalPlayerInteraction(data)) {
            this.adapter.blockActionStream();
        }
    }

    _onEquipEffect(data) {
        this.queueAction('equip_effect', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteEquipEffect?.(data);
            this.game.handleEquipEffect?.(data);
        });
    }

    _onWuguCards(data) {
        this.queueAction('wugu_cards', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteWuguReveal?.(data);
        });
    }

    _onWuguReveal(data) {
        if (data.cards) data.cards = data.cards.map(c => GameNetworkAdapter.enrichCard(c)).filter(c => c);
        this.queueAction('wugu_reveal', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteWuguReveal?.(data);
        });
    }

    _onWuguSelecting(data) {
        this.queueAction('wugu_selecting', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteWuguSelecting?.(data);
        });
    }

    _onGuanxingCards(data) {
        if (data.cards) data.cards = data.cards.map(c => GameNetworkAdapter.enrichCard(c)).filter(c => c);
        // Bug4/Bug5 修复（方案A）：guanxing_cards 是需要玩家立即响应的交互事件，不应被动画队列阻塞
        if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
        this.game.handleRemoteGuanxingCards?.(data);
        // Bug6 修复：只有本地玩家观星时才阻塞动作流（同 _onResponseRequired）
        if (this._isLocalPlayerInteraction(data)) {
            this.adapter.blockActionStream();
        }
    }

    _onTiming(data) {
        this.queueAction('timing', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
        });
    }

    _onGameEnd(data) {
        // Bug5 修复：game_end 事件到达时，客户端动作队列可能仍有未处理完的事件（伤害/回血/卡牌飞行），
        //   原实现直接清空 _actionQueue 导致动画中断，用户看到的结算画面莫名其妙。
        //   修复策略（最小影响 + 入口统一）：
        //     1. 先 unblock（防止 blocking 事件如 response_required 卡住队列，导致 game_end 永远不被处理）
        //     2. 不清空动作队列，让 game_end 处理入队作为最后一个动作，_processActionQueue 会自然处理完前置事件
        //     3. handler 内部先 await animationManager.waitForQueueEmpty()（带超时兜底）确保所有动画完成
        //     4. 超时兜底防止动画卡死导致永远进不去结算画面
        // 注意：unblock 不会中断正在执行的 blocking handler（如 onResponseRequired 弹窗），
        //   handler 会继续执行直到完成（玩家响应或超时），之后 _processActionQueue 继续处理 game_end
        this.adapter._isBlocked = false;
        if (this.adapter._blockResolver) {
            this.adapter._blockResolver();
            this.adapter._blockResolver = null;
        }
        this.queueAction('game_end', async () => {
            const am = this.game && this.game.animationManager;
            if (am && !am.isQueueEmpty()) {
                const timeout = (typeof ANIMATION_CONFIG !== 'undefined' &&
                    ANIMATION_CONFIG.GAME_END_ANIMATION_WAIT_TIMEOUT) || 8000;
                await Promise.race([
                    am.waitForQueueEmpty(),
                    new Promise(resolve => setTimeout(resolve, timeout))
                ]);
            }
            await this.game.onOnlineGameEnd?.(data);
        });
    }

    _onGameLog(data) {
        if (!data?.message) return;
        if (this.game.syncGameLogFromServer) {
            this.game.syncGameLogFromServer([{
                timestamp: data.timestamp || Date.now(),
                message: data.message,
                type: data.type || 'system',
                data: data.data || null
            }]);
        } else if (this.game.log) {
            const existingLog = this.game.gameLog?.find(l =>
                l.message === data.message &&
                Math.abs(l.timestamp - (data.timestamp || 0)) < 1000);
            if (!existingLog) {
                this.game.log(data.message, data.type || 'system', data.data || null);
            }
        }
    }

    _onGameError(data) {
        // UNAUTHENTICATED：token 过期，走自动重新认证流程
        if (data && data.code === 'UNAUTHENTICATED') {
            if (this._reauthInProgress) {
                // reauth 正在进行中，静默忽略后续的 UNAUTHENTICATED
                console.log('[GameNetworkAdapter] UNAUTHENTICATED ignored — reauth already in progress');
            } else {
                console.warn('[GameNetworkAdapter] UNAUTHENTICATED — starting automatic reauth');
                this._handleUnauthenticated();
            }
            return; // 不再向下传递，避免干扰用户
        }

        // 其他游戏错误正常处理
        console.error('[GameNetworkAdapter] Game error:', data);
        this.game.onGameError?.(data);
    }

    /**
     * 处理 UNAUTHENTICATED：在现有 socket 上刷新认证（不断开连接）
     * 流程：clearAuth → reauth (register/login) → 通过 reauth 事件刷新 socket 认证状态 →
     *       重试因认证失败而被拒绝的操作
     */
    async _handleUnauthenticated() {
        // 防止并发重入
        if (this._reauthInProgress) {
            console.log('[GameNetworkAdapter] Reauth already in progress, skipping');
            return;
        }
        this._reauthInProgress = true;

        try {
            const nc = this.adapter.networkClient;
            const serverUrl = nc && nc.serverUrl;

            if (!serverUrl) {
                console.error('[GameNetworkAdapter] Cannot reauth: no serverUrl available');
                this.game.log('认证已过期，请刷新页面重新进入', 'system');
                return;
            }

            this.game.log('认证已过期，正在自动重新认证...', 'system');

            // 1. 清除旧 token 并重新注册一个 guest 用户
            const newAuth = await NetworkClient.reauth(serverUrl);

            // 2. 更新 NetworkClient 的 token
            if (nc) {
                nc.token = newAuth.token;
                nc.user = newAuth.user || null;
            }

            // 3. 通过 reauth 事件在现有 socket 上刷新认证（不断开连接，避免触发 AI 接管）
            const reauthResult = await new Promise((resolve, reject) => {
                const timeout = setTimeout(() => {
                    nc.off('reauth_result', onResult);
                    reject(new Error('reauth event timeout'));
                }, 10000);

                const onResult = (data) => {
                    clearTimeout(timeout);
                    resolve(data);
                };

                nc.once('reauth_result', onResult);
                nc.send('reauth', { token: newAuth.token });
            });

            if (reauthResult && reauthResult.success) {
                console.log('[GameNetworkAdapter] Reauth successful on existing socket');
                this.game.log('重新认证成功，请重试操作', 'system');

                // 4. 重试因 UNAUTHENTICATED 而被拒绝的最近一条操作
                if (nc._lastFailedAction) {
                    const action = nc._lastFailedAction;
                    nc._lastFailedAction = null;
                    console.log(`[GameNetworkAdapter] Retrying failed action: ${action.type}`);
                    nc.send(action.type, action.data);
                }
            } else {
                console.error('[GameNetworkAdapter] Reauth rejected by server:', reauthResult);
                this.game.log('重新认证被服务器拒绝，请刷新页面', 'system');
            }
        } catch (err) {
            console.error('[GameNetworkAdapter] Reauth failed:', err);
            this.game.log('自动重新认证失败，请刷新页面', 'system');
        } finally {
            this._reauthInProgress = false;
        }
    }

    _onActionResult(data) {
        this.game.onActionResult?.(data);
    }

    _onRoomError(data) {
        console.error('[GameNetworkAdapter] Room error:', data);
        this.game.onRoomError?.(data);
    }

    _onLatencyUpdate(data) {
        this.game.onLatencyUpdate?.(data);
    }

    _onWuguSelected(data) {
        if (data.card) data.card = GameNetworkAdapter.enrichCard(data.card);
        if (data.remainingCards) {
            data.remainingCards = data.remainingCards.map(c => GameNetworkAdapter.enrichCard(c)).filter(c => c);
        }
        this.queueAction('wugu_selected', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteWuguSelected?.(data);
        });
    }

    _onWuguComplete(data) {
        this.queueAction('wugu_complete', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleRemoteWuguComplete?.(data);
        });
    }

    _onPindianStart(data) {
        this.queueAction('pindian_start', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            // await 开场横幅动画，确保动画完成后才处理后续 response_required（选牌弹窗）
            // 否则选牌弹窗会在横幅动画期间弹出，且服务端超时计时器已开始计时，玩家损失操作时间
            await this.game.onlineUI?.showPindianStart?.(data);
        });
    }

    _onPindianCardsSelected(data) {
        this.queueAction('pindian_cards_selected', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            // await 翻牌动画，确保动画完成后才处理 pindian_result，避免视觉重叠
            await this.game.onlineUI?.showPindianAnimation?.(data);
        });
    }

    _onPindianResult(data) {
        this.queueAction('pindian_result', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            if (this.game.onlineUI) {
                // 使用 ANIMATION_CONFIG.PINDIAN_RESULT_DURATION 常量（1500ms），替代硬编码 1800ms
                const resultDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PINDIAN_RESULT_DURATION) || 1500;
                await new Promise(resolve => setTimeout(resolve, resultDelay));
                this.game.onlineUI.showPindianResult?.(data);
            }
            this.game.updateUI();
        });
    }

    _onDebugCardAdded(data) {
        if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
        if (data.playerId === this.game.localPlayerId && data.card) {
            this.game.log(`[调试] 获得卡牌: ${data.card.name || data.cardKey}`, 'system');
        }
        this.adapter._forceRefreshAllPlayerPanels?.();
        this.game.updateUI();
    }

    _onDebugIdentitySet(data) {
        if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
        const identityNames = { lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' };
        const player = this.game.players && this.game.players.find(p => p.id === data.playerId);
        if (player) {
            this.game.log(`[调试] ${player.name} 身份变更为 ${identityNames[data.identity] || data.identity}`, 'system');
        }
        this.adapter._forceRefreshAllPlayerPanels?.();
        this.game.updateUI();
    }

    _onDebugHeroSet(data) {
        if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
        const player = this.game.players && this.game.players.find(p => p.id === data.playerId);
        if (player) {
            const heroData = HERO_DATABASE[data.heroKey];
            if (heroData) {
                this.game.log(`[调试] ${player.name} 武将变更为 ${heroData.name}`, 'system');
            }
        }
        this.adapter._forceRefreshAllPlayerPanels?.();
        this.game.updateUI();
    }

    _onDebugDualHeroSet(data) {
        if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
        const player = this.game.players && this.game.players.find(p => p.id === data.playerId);
        if (player) {
            const primaryName = HERO_DATABASE[data.primaryHeroKey]?.name || data.primaryHeroKey;
            const secondaryName = HERO_DATABASE[data.secondaryHeroKey]?.name || data.secondaryHeroKey;
            const subModeLabel = data.dualHeroSubMode === 'an' ? '暗双将' : '明双将';
            this.game.log(`[调试] ${player.name} 武将变更为 ${primaryName}/${secondaryName}（${subModeLabel}）`, 'system');
        }
        this.adapter._forceRefreshAllPlayerPanels?.();
        this.game.updateUI();
    }

    _onDebugPrimaryHeroSet(data) {
        if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
        const player = this.game.players && this.game.players.find(p => p.id === data.playerId);
        if (player) {
            const heroData = HERO_DATABASE[data.heroKey];
            if (heroData) {
                this.game.log(`[调试] ${player.name} 主将变更为 ${heroData.name}`, 'system');
            }
        }
        this.adapter._forceRefreshAllPlayerPanels?.();
        this.game.updateUI();
    }

    _onDebugSecondaryHeroSet(data) {
        if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
        const player = this.game.players && this.game.players.find(p => p.id === data.playerId);
        if (player) {
            const heroData = HERO_DATABASE[data.heroKey];
            if (heroData) {
                this.game.log(`[调试] ${player.name} 副将变更为 ${heroData.name}`, 'system');
            }
        }
        this.adapter._forceRefreshAllPlayerPanels?.();
        this.game.updateUI();
    }

    _onTianyiWin(data) {
        this.queueAction('tianyi_win', async () => {
            this.game.handleRemoteTianyiWin?.(data);
            this.game.updateUI();
        });
    }

    _onTianyiLose(data) {
        this.queueAction('tianyi_lose', async () => {
            this.game.handleRemoteTianyiLose?.(data);
            this.game.updateUI();
        });
    }

    _onRevealHeroPrompt(data) {
        // Bug4/Bug5 修复（方案A）：reveal_hero_prompt 是需要玩家立即响应的交互事件，
        // 与 response_required 同理，不应被动画队列阻塞。
        if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
        this.game.handleRevealHeroPrompt?.(data);
        // Bug6 修复：只有本地玩家需要亮将时才阻塞动作流（同 _onResponseRequired）
        if (this._isLocalPlayerInteraction(data)) {
            this.adapter.blockActionStream();
        }
    }

    _onHeroRevealed(data) {
        this.queueAction('hero_revealed', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            // await 亮将动画完成，确保动画期间不处理队列中下一个事件
            await this.game.handleHeroRevealed?.(data);
            this.adapter._forceRefreshAllPlayerPanels?.();
            this.game.updateUI();
        });
    }

    _onTeamsAssigned(data) {
        this.queueAction('teams_assigned', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.handleTeamsAssigned?.(data);
            this.adapter._forceRefreshAllPlayerPanels?.();
            this.game.updateUI();
        });
    }
}

// 导出到全局（前端无构建工具，使用 globalThis 模式）
if (typeof globalThis !== 'undefined') {
    globalThis.ClientEventRouter = ClientEventRouter;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ClientEventRouter };
}
