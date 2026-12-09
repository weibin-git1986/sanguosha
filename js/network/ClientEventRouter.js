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
        // 统一按字符串比较：服务端 player.id 可能是数字，本地 localPlayerId 可能是字符串，
        // 严格相等会导致本地玩家的响应被误判为"他人的交互"而直接丢弃（表现为无法响应）。
        const norm = (v) => (v === undefined || v === null ? null : String(v));
        const playerId = norm(data.playerId);
        const yourPlayerId = norm(data.yourPlayerId);
        const localPlayerId = norm(this.game.localPlayerId);
        const humanPlayerId = norm(this.game.humanPlayer?.id);
        return (playerId !== null && (playerId === localPlayerId || playerId === humanPlayerId)) ||
               (yourPlayerId !== null && (yourPlayerId === localPlayerId || yourPlayerId === humanPlayerId));
    }

    registerAll(networkClient) {
        // 简单转发（只调 this.game.onXxx）
        const simpleEvents = {
            'connected': (data) => this.game.onServerConnected?.(data),
            'disconnected': (data) => {
                this.adapter.isOnlineMode = false;
                this.adapter.cancelAllInteractions('disconnected');
                this.adapter.unblockActionStream();
                this.game.onServerDisconnected?.(data);
            },
            // 超时是控制面事件：绕过动画队列，只取消相同 ID 的交互。
            'response_timeout': (data) => {
                if (data?.interactionId) {
                    this.adapter.cancelInteraction(data.interactionId, 'response_timeout');
                } else {
                    this.game.cancelOnlineInteraction?.(null);
                    // 修复（2026-11-22）：旧协议分支无 interactionId 时，unblockActionStream()
                    //   在 _blockingInteraction 仍存在的情况下会直接拒绝解封，队列永久卡死。
                    //   改走 releaseStaleBlock：交互仍有效则保留，已失效则强制解封。
                    this.adapter.releaseStaleBlock?.('response_timeout');
                }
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
            // 房间级断线（RoomHandler 发射；游戏中同时会有 player_disconnected → AI 接管）
            'player_disconnect': (data) => this._onRoomPlayerDisconnect(data),
            'player_saved': (data) => this._onPlayerSaved(data),
            'player_reconnected': (data) => this._onPlayerReconnected(data),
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
            'teams_assigned': this._onTeamsAssigned,
            // V10（2026-12-08）：服务端交互结算/取消广播 → 控制面立即清理客户端交互状态
            'interaction_cancelled': this._onInteractionCancelled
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

    /**
     * V11（2026-12-08）：视觉回放策略入口。
     * V10 在快进模式下直接 return 跳过回放——真实手机渲染慢、滞后长期超阈值，
     * 导致整局几乎看不到任何动画。现改为：照常执行回放，动画时长由
     * AnimationSpeed（ANIMATION_CONFIG Proxy）+ Utils.delay + aiActionDelay
     * 全局缩放实现"加速播放"，画面完整展示只是速度更快。
     */
    async _visual(fn) {
        await fn();
    }

    _onJudgeRetouch(data) {
        if (data.originalCard) data.originalCard = GameNetworkAdapter.enrichCard(data.originalCard);
        if (data.newCard) data.newCard = GameNetworkAdapter.enrichCard(data.newCard);
        this.queueAction('judge_retouch', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this._visual(() => this.game.handleRemoteJudgeRetouch?.(data));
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
            await this._visual(() => this.game.handleRemoteJiuUsed?.(data));
        });
    }

    _onPlayerDisconnected(data) {
        if (data.playerName) {
            this.game.log(`${data.playerName} 断开连接，由AI接管`, 'system');
        }
        this.game.onPlayerDisconnected?.(data);
    }

    /**
     * 房间级断线：刷新房间玩家列表；对局中由 player_disconnected 负责提示，避免重复日志
     */
    _onRoomPlayerDisconnect(data) {
        if (!data) return;
        if (data.room) {
            this.game.roomInfo = data.room;
            this.game.updateOnlinePlayerList?.(data.room.players);
            this.game.updateOnlineRoomPanel?.(data.room);
        }
        const inGame = Array.isArray(this.game.players) &&
            this.game.players.some(p => p && p.id === data.playerId);
        if (!inGame) {
            this.game.log(`${data.playerName || data.playerId} 断开连接`, 'system');
        }
    }

    _onPlayerSaved(data) {
        this.queueAction('player_saved', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.updateUI?.();
        });
    }

    _onPlayerReconnected(data) {
        this.queueAction('player_reconnected', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.log(`${data.playerName || data.playerId} 重新连接`, 'system');
            this.game.updateUI?.();
        });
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
            // V14（2026-12-08）：等待提示的清理纳入队列时序（原 main.js 直连监听已删除）。
            //   回合指示器本体由 updateUI → updateRemoteWaitingIndicator 链路在队列内更新，
            //   此处只负责隐藏"等待对方操作"类提示，保证新回合动画开始前旧提示已收起。
            this.game.onlineUI?.hideWaitingIndicator?.();
            const remoteIndicator = document.getElementById('remote-waiting-indicator');
            if (remoteIndicator) remoteIndicator.style.display = 'none';
        });
    }

    _onTurnEnd(data) {
        this.queueAction('turn_end', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.onTurnEnd?.(data);
            this.game.updateUI();
            // V14：纳入队列时序（原 main.js 直连监听已删除）
            this.game.onlineUI?.hideWaitingIndicator?.();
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
            // V14（2026-12-08）：阶段推进提示框纳入动作队列时序（原 main.js 直连监听已删除）。
            //   直连监听在 socket 事件到达时立即弹提示框，而队列中前序动作（出牌/技能/伤害
            //   动画）还在 await 播放，造成"AI 出牌动作没结束就看到阶段推进提示框"。
            //   移入队列项后：前一动作动画 await 完成后才触发提示框，视觉时序一致。
            //   showPhaseTransition 为 fire-and-forget（不 await 1.2s 全时长），不阻塞后续事件回放。
            if (this.game.isOnlineMode && data.phase) {
                const norm = (v) => (v === undefined || v === null ? null : String(v));
                const isLocal = (norm(data.playerId) !== null &&
                    (norm(data.playerId) === norm(this.game.localPlayerId) ||
                     norm(data.playerId) === norm(this.game.humanPlayer?.id)));
                if (isLocal) {
                    this.game.onlineUI?.hideWaitingIndicator?.();
                    const remoteIndicator = document.getElementById('remote-waiting-indicator');
                    if (remoteIndicator) remoteIndicator.style.display = 'none';
                } else {
                    const player = this.game.players?.find(p => p && p.id === data.playerId);
                    const playerName = player ? player.name : (data.playerName || '');
                    this.game.onlineUI?.showPhaseTransition?.(data.phase, playerName);
                }
            }
        });
    }

    _onCardPlayed(data) {
        if (data.card) data.card = GameNetworkAdapter.enrichCard(data.card);
        this.queueAction('card_played', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this._visual(() => this.game.handleRemoteCardPlayed?.(data));
        });
    }

    _onCardDraw(data) {
        this.queueAction('card_draw', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            const player = this.game.players.find(p => p && p.id === data.playerId);
            if (player && this.game.animateDrawCard) await this._visual(() => this.game.animateDrawCard(player, data.cardCount || 2));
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
            await this._visual(() => this.game.handleRemoteUseCard?.(data));
            this.game.handleRemoteCardUse?.(data);
        });
    }

    _onCardShown(data) {
        if (data.card) data.card = GameNetworkAdapter.enrichCard(data.card);
        this.queueAction('card_shown', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            if (this.game.handleRemoteCardShown) await this._visual(() => this.game.handleRemoteCardShown(data));
        });
    }

    _onCardsDiscarded(data) {
        if (data.cards) data.cards = data.cards.map(c => GameNetworkAdapter.enrichCard(c)).filter(c => c);
        this.queueAction('cards_discarded', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this._visual(() => this.game.handleRemoteDiscard?.(data));
        });
    }

    _onCardStolen(data) {
        this.queueAction('card_stolen', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            if (this.game.handleCardStolen) await this._visual(() => this.game.handleCardStolen(data));
            else await this._visual(() => this.game.handleRemoteCardStolen?.(data));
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
            await this._visual(() => this.game.handleRemoteCardStolen?.(stolenData));
        });
    }

    _onCardTransfer(data) {
        this.queueAction('card_transfer', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            // Bug 修复：await 转移动画完成后再处理下一个事件（与 _onCardUsed 模式一致）
            //   同时移除死调用 handleCardTransfer（全工程无任何定义）
            await this._visual(() => this.game.handleRemoteCardTransfer?.(data));
            this.game.updateUI();
        });
    }

    _onCardRemoved(data) {
        this.queueAction('card_removed', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this._visual(() => this.game.handleRemoteCardRemoved?.(data));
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
                await this.game.handleFanjianStart?.(data);
            } else if (data.skillId === 'fanjian' && data.phase === 'end') {
                await this.game.handleFanjianEnd?.(data);
            } else {
                await this._visual(() => this.game.handleRemoteUseSkill?.(data));
            }
        });
    }

    _onFanjianSuitSelected(data) {
        this.queueAction('fanjian_suit_selected', async () => {
            await this.game.handleFanjianSuitSelected?.(data);
        });
    }

    _onFanjianCardReveal(data) {
        this.queueAction('fanjian_card_reveal', async () => {
            if (this.game.handleFanjianCardReveal) await this._visual(() => this.game.handleFanjianCardReveal(data));
        });
    }

    _onDamage(data) {
        this.queueAction('damage', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            // Bug6 修复：await handleRemoteDamage 确保伤害动画完成后再处理下一个事件
            await this._visual(() => this.game.handleRemoteDamage?.(data));
        });
    }

    _onPlayerDamaged(data) {
        this.queueAction('player_damaged', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            // Bug6 修复：await handleRemoteDamage 确保伤害动画完成后再处理下一个事件
            await this._visual(() => this.game.handleRemoteDamage?.(data));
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
            await this._visual(() => this.game.handleRemotePlayerDeath?.(data));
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
            if (player && this.game.showHeal) await this._visual(() => this.game.showHeal(player, amount));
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
            await this._visual(() => this.game.handleRemoteJudge?.(data));
        });
    }

    _onJudgeResult(data) {
        if (data.judgeCard) data.judgeCard = GameNetworkAdapter.enrichCard(data.judgeCard);
        if (data.resultCard) data.resultCard = GameNetworkAdapter.enrichCard(data.resultCard);
        this.queueAction('judge_result', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this._visual(() => this.game.handleRemoteJudgeResult?.(data));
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
            await this._visual(() => this.game.handleRemoteEquipChange?.(data));
        });
    }

    _onChainBind(data) {
        this.queueAction('chain_bind', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this._visual(() => this.game.handleRemoteChainBind?.(data));
        });
    }

    _onChainUnbind(data) {
        this.queueAction('chain_unbind', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this._visual(() => this.game.handleRemoteChainUnbind?.(data));
        });
    }

    _onLoseHp(data) {
        this.queueAction('lose_hp', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this._visual(() => this.game.handleRemoteLoseHp?.(data));
        });
    }

    _onMaxHpChange(data) {
        this.queueAction('max_hp_change', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this._visual(() => this.game.handleRemoteMaxHpChange?.(data));
        });
    }

    _onResponseRequired(data) {
        if (data.shownCard) data.shownCard = GameNetworkAdapter.enrichCard(data.shownCard);
        if (!this._isLocalPlayerInteraction(data)) return;

        const mountInteraction = async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this.game.onResponseRequired?.(data);
        };
        // V10（2026-12-08）：出牌阶段升级为 interaction 协议（带 interactionId、无 responseType），
        // 走 queueInteraction 挂载（队列排到队首=回放已追平）→ UI 挂载 → 自动 Ready →
        // 服务端从 Ready 时刻开始 60s 出牌计时。交互只阻塞到挂载+Ready 为止（见 adapter）。
        if (data.interactionId && (data.responseType || data.interactionKind === 'play_phase' || data.requestType === 'play_phase')) {
            this.adapter.queueInteraction('response_required', data, mountInteraction, {
                kind: data.interactionKind || (data.requestType === 'play_phase' ? 'play_phase' : 'response'),
                onCancel: (record, reason) => this.game.cancelOnlineInteraction?.(record, reason)
            });
            return;
        }

        // 无 ID 的旧路径不发送 Ready，仍复用同一动作队列。
        this.queueAction('response_required', mountInteraction, {
            blocking: !!data.responseType && data.requestType !== 'play_phase'
        });
    }

    _onPlayerResponse(data) {
        if (data.card) data.card = GameNetworkAdapter.enrichCard(data.card);
        this.queueAction('player_response', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            this.game.onlineUI?.hideWaitingIndicator?.();
            // Bug7 修复：await handleRemoteResponse 确保响应卡牌飞牌动画完成后再处理下一个事件
            //   原实现不 await，与 _onCardUsed/​_onDamage/​_onHeal 模式不一致，
            //   导致 updateUI 在动画启动后立即调用，可能影响飞牌元素可见性
            await this._visual(() => this.game.handleRemoteResponse?.(data));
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
        if (!this._isLocalPlayerInteraction(data)) return;
        const mountInteraction = async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this.game.onDiscardRequired?.(data);
        };
        if (data.interactionId) {
            this.adapter.queueInteraction('discard_required', data, mountInteraction, {
                kind: 'discard',
                onCancel: (record, reason) => this.game.cancelOnlineInteraction?.(record, reason)
            });
            return;
        }
        this.queueAction('discard_required', mountInteraction, { blocking: true });
    }

    _onEquipEffect(data) {
        this.queueAction('equip_effect', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            // 统一单入口：handleEquipEffect（联机 mixin）与 handleRemoteEquipEffect（基础 Game）
            // 播放的是同一段装备动画，二者只能调用一个，否则每个装备效果都会播放两次。
            if (this.game.handleEquipEffect) {
                await this._visual(() => this.game.handleEquipEffect(data));
            } else {
                await this._visual(() => this.game.handleRemoteEquipEffect?.(data));
            }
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
        // 观星展示只顺序化；实际排牌由后续 guanxing_arrange 响应交互完成。
        this.queueAction('guanxing_cards', async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this._visual(() => this.game.handleRemoteGuanxingCards?.(data));
        });
    }

    _onTiming(data) {
        // V10（2026-12-08）：timing 是服务端内部时点广播，无 gameState/无动画语义，
        // 曾占事件流 ~90%（实测 1887/2075），逐条排队回放（每条 ≥50ms）是客户端
        // 积压失速的最大放大器。不再进入动作队列，仅保留诊断计数。
        if (this.adapter && typeof this.adapter.noteTimingEvent === 'function') {
            this.adapter.noteTimingEvent();
        }
    }

    _onInteractionCancelled(data) {
        // V10：控制面事件——不排队，立即清理对应交互（含 play_phase 出牌交互）
        if (data && data.interactionId && this.adapter && this.adapter.cancelInteraction) {
            this.adapter.cancelInteraction(data.interactionId, data.reason || 'cancelled');
        }
    }

    _onGameEnd(data) {
        // 先取消排队中和活动中的操作，再保留前序动画并排入结算。
        this.adapter.cancelAllInteractions('game_end');
        this.adapter.unblockActionStream();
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
            await this._visual(() => this.game.handleRemoteWuguSelected?.(data));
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
        if (!this._isLocalPlayerInteraction(data)) return;
        const mountInteraction = async () => {
            if (data.gameState) this.syncPlayersFromState(data.gameState.players, data.gameState);
            await this.game.handleRevealHeroPrompt?.(data);
        };
        if (data.interactionId) {
            this.adapter.queueInteraction('reveal_hero_prompt', data, mountInteraction, {
                kind: 'reveal_hero',
                onCancel: (record, reason) => this.game.cancelOnlineInteraction?.(record, reason)
            });
            return;
        }
        this.queueAction('reveal_hero_prompt', mountInteraction, { blocking: true });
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
