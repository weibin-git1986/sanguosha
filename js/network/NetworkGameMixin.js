// M-10 i18n: 客户端 t() 辅助。
// 依赖 window.SGSi18n（由 index.html 在 shared/i18n/index.js 之后引导出来）。
// 若 SGSi18n 不可用（例如在纯本地模式下被使用），降级为 key 字符串，避免崩溃。
function t(key, params) {
    if (typeof window !== 'undefined' && window.SGSi18n && typeof window.SGSi18n.t === 'function') {
        return window.SGSi18n.t(key, params);
    }
    return key;
}

class NetworkGameMixin {
    constructor(game) {
        this.game = game;
        this._targetSelectTimeout = null;
        this._targetSelectOverlay = null;
    }

    /**
     * 联机技能目标选择（复用底部统一确定按钮）
     * 改造说明：
     *   - 删除浮动按钮 #online-target-confirm-btn / #online-target-skip-btn / #online-target-cancel-btn
     *   - 复用底部 #btn-confirm（由 ActionButtonManager 状态驱动显隐）
     *   - 单选场景（maxTargets=1）：showSkillTargets 点击即提交
     *   - 多选场景（maxTargets>1）：showSkillTargets 点选切换 + confirmAction 触发提交
     *   - skip 语义简化：onSkip 与 onCancel 行为一致时统一走 onCancel
     */
    _showPlayerPanelTargetSelect(options) {
        const {
            availableTargets,
            maxTargets = 1,
            title = '选择目标',
            tipMessage = '请选择目标',
            showSkip = false,
            skipLabel = '跳过',
            timeout = (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30),
            onConfirm,
            onCancel,
            onSkip
        } = options;

        const game = this.game;
        const localPlayer = game.players.find(p => p && p.id === game.localPlayerId);
        if (!localPlayer) {
            if (onCancel) onCancel();
            return;
        }

        if (!availableTargets || availableTargets.length === 0) {
            if (onCancel) onCancel();
            return;
        }

        // 单目标单候选且无跳过：直接提交
        if (maxTargets === 1 && availableTargets.length === 1 && !showSkip) {
            if (onConfirm) onConfirm([availableTargets[0].id]);
            return;
        }

        // 构造提示信息（含跳过提示）
        const fullTip = showSkip
            ? `${tipMessage}（可点取消${skipLabel ? `：${skipLabel}` : ''}）`
            : tipMessage;
        game.showTip(fullTip);

        const targetPlayers = availableTargets.map(t => game.players.find(p => p && p.id === t.id)).filter(p => p);

        // 存储联机回调（供 confirmAction/cancelAction 在多选模式下触发）
        // onSkip 与 onCancel 行为一致时统一走 onCancel；若 onSkip 独立存在则优先触发
        game._skillTargetCallbacks = {
            onCancel: () => {
                if (showSkip && onSkip) {
                    onSkip();
                } else if (onCancel) {
                    onCancel();
                }
            }
        };

        // 使用 showSkillTargets 统一入口
        // 单选模式（maxTargets=1）：点击即提交，callback(player)
        // 多选模式（maxTargets>1）：点选切换 + 确定按钮提交，callback(selectedPlayers)
        game.showSkillTargets(targetPlayers, (result) => {
            // 单选：result 是单个 player；多选：result 是 selectedPlayers 数组
            if (maxTargets === 1) {
                const player = result;
                if (game._skillTargetCallbacks) {
                    game._skillTargetCallbacks = null;
                }
                if (onConfirm) onConfirm([player.id]);
            } else {
                const selectedPlayers = result;
                if (game._skillTargetCallbacks) {
                    game._skillTargetCallbacks = null;
                }
                if (onConfirm) {
                    const selectedIds = selectedPlayers.map(p => p.id);
                    onConfirm(selectedIds);
                }
            }
        }, {
            maxTargets,
            onSelectChange: (selectedIds) => {
                // 更新提示信息显示已选数量
                if (maxTargets > 1) {
                    game.showTip(`${title} - 已选择: ${selectedIds.length}/${maxTargets}（点确定提交）`);
                }
            }
        });

        // 新协议由服务端 countdown 统一计时，避免本地定时器提前提交。
        if (!game.networkAdapter?.getActiveInteractionId?.('response')) {
            this._targetSelectTimeout = setTimeout(() => {
                // 在清理前保存选中状态（clearTargetSelection 会清空 skillTargetSelectedIds）
                const selectedIdsSnapshot = (game.skillTargetSelectedIds || []).slice();
                this._cleanupPlayerPanelTargetSelect();
                if (selectedIdsSnapshot.length > 0 && onConfirm) {
                    // 超时且有选中：按提交处理
                    const selectedPlayers = selectedIdsSnapshot
                        .map(id => game.players.find(p => p && p.id === id))
                        .filter(p => p);
                    if (maxTargets === 1) {
                        onConfirm([selectedPlayers[0].id]);
                    } else {
                        onConfirm(selectedPlayers.map(p => p.id));
                    }
                } else if (onCancel) {
                    onCancel();
                }
            }, (timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30)) * 1000);
        }
    }

    _cleanupPlayerPanelTargetSelect() {
        if (this._targetSelectTimeout) {
            clearTimeout(this._targetSelectTimeout);
            this._targetSelectTimeout = null;
        }
        this.game.clearTargetSelection();
    }

    _getSuitSymbol(suit) {
        if (!suit) return '';
        if (typeof suit === 'object') return suit.name || suit.symbol || '';
        const map = { 'heart': '♥', 'diamond': '♦', 'spade': '♠', 'club': '♣' };
        return map[suit] || suit;
    }

    enrichCard(card) {
        return GameNetworkAdapter.enrichCard(card);
    }

    onServerConnected(data) {
        console.log('[Game] Connected to server:', data);
        this.game.log(t('network.connected', { url: data && data.serverUrl ? data.serverUrl : '' }), 'system');
    }

    onServerDisconnected(data) {
        console.log('[Game] Disconnected from server:', data);
        this.game.log(t('network.disconnected'), 'system');
        this.game.isOnlineMode = false;

        // 清理输入锁与挂起状态，避免断线后界面永久卡在“处理中”
        this._cleanupPlayerPanelTargetSelect?.();
        this.game._isProcessing = false;
        this.game.waitingForRemote = false;
        this.game._skillActivating = false;
        if (this.game._skillActivatingTimer) {
            clearTimeout(this.game._skillActivatingTimer);
            this.game._skillActivatingTimer = null;
        }
        // 释放所有等待远端操作的 Promise，防止回合流程永久挂起
        if (this.game.remoteActionResolvers) {
            this.game.remoteActionResolvers.forEach((resolve) => {
                try {
                    if (typeof resolve === 'function') resolve(null);
                } catch (err) {
                    console.error('[Game] resolve remote action error:', err);
                }
            });
            this.game.remoteActionResolvers.clear();
        }
        this.game.clearTargetSelection?.();

        this.game.updateUI();
    }

    onServerReconnecting(data) {
        console.log('[Game] Reconnecting to server:', data);
        this.game.log(t('network.reconnecting', { count: (data && data.attempt) || 1 }), 'system');
    }

    onRoomCreated(data) {
        console.log('[Game] Room created:', data);
        if (data.success) {
            this.game.log(t('room.created', { id: data.room.id }), 'system');
            this.game.showOnlineRoomPanel(data.room);
        } else {
            this.game.log(t('room.createFailed', { error: data.error || '' }), 'system');
        }
    }

    onRoomJoined(data) {
        console.log('[Game] Room joined:', data);
        if (data.success) {
            this.game.log(t('room.joined', { id: data.room.id }), 'system');
            this.game.showOnlineRoomPanel(data.room);
        } else {
            this.game.log(t('room.joinFailed', { error: data.error || '' }), 'system');
        }
    }

    onRoomLeft(data) {
        console.log('[Game] Room left:', data);
        this.game.log(t('room.left'), 'system');
    }

    onRoomUpdate(data) {
        console.log('[Game] Room update:', data);
        if (data.room) {
            this.game.roomInfo = data.room;
            this.game.updateOnlinePlayerList?.(data.room.players);
        }
    }

    onRoomError(data) {
        console.error('[Game] Room error:', data);
        this.game.log(t('room.error', { message: data.message || '' }), 'system');
    }

    onPlayerJoined(data) {
        console.log('[Game] Player joined:', data);
        this.game.log(`${data.player?.name || '未知玩家'} 加入了房间`, 'system');
        if (data.room) {
            this.game.updateOnlinePlayerList(data.room.players);
        }
    }

    onPlayerLeft(data) {
        console.log('[Game] Player left:', data);
        this.game.log(`${data.playerId} 离开了房间`, 'system');
        if (data.room) {
            this.game.updateOnlinePlayerList(data.room.players);
        }
    }

    onPlayerReady(data) {
        console.log('[Game] Player ready:', data);
        const player = this.game.players?.find(p => p && p.id === data.playerId);
        if (player) {
            player.isReady = data.ready;
            this.game.log(`${player.name} ${data.ready ? '准备' : '取消准备'}了`, 'system');
        }
        if (data.room) {
            this.game.updateOnlinePlayerList(data.room.players);
        }
    }

    onAllReady(data) {
        console.log('[Game] All players ready:', data);
        this.game.log('所有玩家已准备，游戏即将开始！', 'system');
    }

    onHostTransfer(data) {
        console.log('[Game] Host transferred:', data);
        this.game.log(`房主已转移给 ${data.newHostId}`, 'system');
        if (data.room) {
            this.game.roomInfo = data.room;
            this.game.updateOnlinePlayerList?.(data.room.players);
            this.game.updateOnlineRoomPanel?.(data.room);
        }
    }

    onPlayerDisconnected(data) {
        // 日志由 ClientEventRouter 统一输出（区分“房间断线”与“AI 接管”），此处只刷新房间状态
        if (data && data.room) {
            this.game.roomInfo = data.room;
            this.game.updateOnlinePlayerList?.(data.room.players);
        }
    }

    onAIPlayersAdded(data) {
        console.log('[Game] AI players added:', data);
        this.game.log(`房间已填充 ${data.aiCount} 个AI玩家`, 'system');
        if (data.room) {
            this.game.updateOnlinePlayerList(data.room.players);
        }
    }

    onGameError(data) {
        console.error('[Game] Game error:', data);
        this.game.log(t('network.gameError', { message: data.message || '' }), 'system');
    }

    updateRoomUI(room) {
        if (room) {
            this.game.roomInfo = room;
            this.game.updateUI();
        }
    }

    onOnlineGameStart(data) {
        console.log('[Game] onOnlineGameStart called with phase:', this.game.phase);

        if (!this.game.deck) {
            this.game.deck = new Deck(this.game);
        }

        if (this.game.phase !== 'hero_select') {
            this.game.setupPlayerPositions(this.game.players.length);

            const startScreen = document.getElementById('start-screen');
            const gameContainer = document.getElementById('game-container');

            if (startScreen) {
                startScreen.style.display = 'none';
            }
            if (gameContainer) {
                gameContainer.style.display = 'flex';
            }

            this.game.log('游戏开始！', 'system');
            this.game.updateUI();
        } else {
            this.game.log('游戏开始！请选择武将', 'system');
        }
    }

    onTurnStart(data) {
        console.log('[Game] Turn start:', data);
        if (!data) return;

        if (this.game._gameEndHandled) {
            console.log('[Game] Ignoring turn_start, game already ended');
            return;
        }

        // 2026-07-26 修复（Bug 2）：回合切换时兜底清理 _responseHandSelect
        //   根因：联机模式下服务端超时后推进游戏，客户端 _responseHandSelect 未清理，
        //         导致技能按钮在出牌阶段被禁用（isMyPlayPhase 判定失败）。
        //   修复：新回合开始时强制清理残留的响应上下文（复用 forceEndResponseHandSelect）
        //   设计原则：兜底清理，正常流程的 endResponseHandSelect 不受影响（_resolved 防重复）
        if (this.game.forceEndResponseHandSelect) {
            this.game.forceEndResponseHandSelect();
        }

        const { playerId, phase, turnCount } = data;

        this.game.currentPlayerIndex = this.game.players.findIndex(p => p && p.id === playerId);
        this.game.phase = phase;
        this.game.turnCount = turnCount;

        for (const p of this.game.players) {
            // 修复（2026-07-14）：天义状态迁移到 markers.tianyi，清理改为 delete 命名空间
            if (p.markers) delete p.markers.tianyi;
            p.shaCount = 0;
            if (p.skills) {
                for (const skill of p.skills) {
                    if (skill.type !== 'limited') {
                        skill.used = 0;
                    }
                }
            }
        }

        const currentPlayer = this.game.players[this.game.currentPlayerIndex];
        if (currentPlayer) {
            currentPlayer.resetTurnLimits();
        }

        if (data.gameState && this.game.syncGameState) {
            this.game.syncGameState(data.gameState);
        }

        const isLocalPlayerTurn = playerId === this.game.localPlayerId;
        if (isLocalPlayerTurn) {
            this.game.waitingForRemote = false;
        } else {
            this.game.waitingForRemote = true;
        }

        this.game.updateUI();
    }

    onTurnEnd(data) {
        console.log('[Game] Turn end:', data);
        if (!data) return;
        
        const { playerId } = data;
        const isLocalPlayerTurn = playerId === this.game.localPlayerId;
        if (!isLocalPlayerTurn) {
            this.game.waitingForRemote = true;
        }
        
        this.game.updateUI();
    }

    onPhaseChange(data) {
        console.log('[Game] Phase change:', data);
        if (!data) return;

        // If game has ended, ignore phase change events
        if (this.game._gameEndHandled) {
            console.log('[Game] Ignoring phase_change, game already ended');
            return;
        }

        const { playerId, phase, cards } = data;

        // 2026-07-26 修复（Bug 2）：进入自己出牌阶段时兜底清理 _responseHandSelect
        //   根因：联机模式下服务端超时后推进游戏，客户端 _responseHandSelect 未清理，
        //         导致技能按钮在出牌阶段被禁用（isMyPlayPhase 判定失败）。
        //   修复：进入自己出牌阶段时强制清理残留的响应上下文
        //   注意：仅在"自己出牌阶段"清理，避免影响回合外响应（如无懈可击）
        if (playerId === this.game.localPlayerId && phase === 'play') {
            if (this.game.forceEndResponseHandSelect) {
                this.game.forceEndResponseHandSelect();
            }
        }

        this.game.phase = phase;

        // 修复（2026-11-21）：同步"玩家当前阶段"到 Player.currentPhase。
        //   单机由 Game.proceedToXxx 维护，联机此前只更新 game.phase，player.currentPhase
        //   在回合开始 resetTurnLimits() 清空为空串后一直不再赋值。
        //   而"酒"的可使用判断是 `jiuUsedInPhase === currentPhase`，两边都是空串 → 恒等成立，
        //   表现为每个回合都提示"本阶段已经使用过【酒】"，手里的酒永远不可用。
        const phasePlayer = this.game.players.find(p => p && p.id === playerId);
        if (phasePlayer) {
            phasePlayer.currentPhase = phase;
        }

        if (cards && cards.length > 0) {
            const player = this.game.players.find(p => p && p.id === playerId);
            if (player && !player.isDead) {
                for (const card of cards) {
                    player.drawCard(card);
                }
            }
        }

        const isLocalPlayerTurn = playerId === this.game.localPlayerId;
        if (isLocalPlayerTurn && phase === 'play') {
            this.game.waitingForRemote = false;
        } else if (isLocalPlayerTurn && phase === 'discard') {
            this.game.waitingForRemote = false;
        }

        this.game.updateUI();
    }

    getPhaseName(phase) {
        const phaseNames = {
            'idle': '等待',
            'judge': '判定阶段',
            'draw': '摸牌阶段',
            'play': '出牌阶段',
            'discard': '弃牌阶段',
            'end': '回合结束'
        };
        return phaseNames[phase] || phase;
    }

    async handleRemoteUseCard(data) {
        console.log('[Game] Remote card use:', data);
        const { playerId, cardId, card, targetIds, result, useAs, convertedBy, effectiveCardName } = data;

        const effectiveKey = useAs || card?.key;

        const player = this.game.players.find(p => p && p.id === playerId);
        if (!player) {
            this.game.updateUI();
            return;
        }

        if (card && playerId !== this.game.localPlayerId && playerId !== this.game.humanPlayer?.id) {
            const targets = ((targetIds || data.targets) || []).map(tid => this.game.players.find(p => p && p.id === tid)).filter(p => p);
            const playerEl = this.game.getPlayerElement(player);

            if (effectiveKey === 'shunshou' && result && result.gained) {
                if (playerEl) {
                    await this.game.animateCardFly(result.gained, playerEl, null, 800, targets, player);
                }
            } else if (effectiveKey === 'lebusishu' || effectiveKey === 'bingliang' || effectiveKey === 'shandian') {
                if (effectiveKey === 'shandian') {
                    if (!player.judging) player.judging = [];
                    if (!player.judging.some(c => c.key === 'shandian')) {
                        player.judging.push({ key: 'shandian', name: '闪电', id: card.id || 'shandian_' + Date.now() });
                    }
                } else {
                    const target = targets[0];
                    if (target) {
                        if (!target.judging) target.judging = [];
                        if (!target.judging.some(c => c.key === effectiveKey)) {
                            target.judging.push({ key: effectiveKey, name: card.name, id: card.id || effectiveKey + '_' + Date.now() });
                        }
                    }
                }
            }
        }

        // 注意：寒冰剑等装备效果由服务端 equip_effect 事件统一播放动画，
        // 此处不再根据 result.hanbingDiscard 二次播放，避免同一次装备触发出现两遍动画。

        this.game.updateUI();
    }

    async handleRemoteDiscard(data) {
        console.log('[Game] Remote discard:', data);
        const { playerId, cards, cardIds, remainingCards } = data;
        const player = this.game.players.find(p => p && p.id === playerId);
        if (player) {
            if (playerId === this.game.localPlayerId || playerId === this.game.humanPlayer?.id) {
                this.game.discardCount = remainingCards || (cards ? cards.length : 1);
                this.game.updateUI();
                return;
            }
            // 使用/打出/响应中的牌由 card_played / player_response 负责动画；
            // 若仍收到对应的 cards_discarded，只同步计数，不再播放"弃置"动画。
            const reason = data.reason || '';
            if (reason === 'use' || reason === 'play' || reason === 'response') {
                if (remainingCards !== undefined) this.game.discardCount = remainingCards;
                else if (data.discardCount !== undefined) this.game.discardCount = data.discardCount;
                this.game.updateUI();
                return;
            }
            const discardCards = cards || [];
            if (discardCards.length > 0) {
                const playerEl = this.game.getPlayerElement(player);
                if (playerEl) {
                    await this.game.animateCardsToDiscard(discardCards, playerEl);
                }
            }
        }
        if (remainingCards !== undefined) {
            this.game.discardCount = remainingCards;
        } else if (data.discardCount !== undefined) {
            this.game.discardCount = data.discardCount;
        }
        this.game.updateUI();
    }

    async handleRemoteUseSkill(data) {
        console.log('[Game] Remote skill use:', data);
        const skillId = data.skillId || data.skill;
        const { playerId, targetIds, result } = data;

        const player = this.game.players.find(p => p && p.id === playerId);

        // 技能发动动画提前播报（服务端确认发动后立即下发）：只播放发动动画，
        // 不重复计数/同步状态；随后到达的正式 skill_activated 带 announced=true
        if (data.announce === true) {
            await this._playRemoteSkillAnimation(player, skillId, targetIds || data.targets);
            return;
        }

        if (player && playerId !== this.game.localPlayerId) {
            const skill = player.skills.find(s => {
                const id = s.id || s.name;
                return id === skillId || s.name === skillId;
            });
            if (skill && result && result.success !== false) {
                skill.used = (skill.used || 0) + 1;
            }
        }

        // 已提前播报过动画：正式事件只同步状态，避免同一技能动画重复播放
        if (data.announced !== true) {
            await this._playRemoteSkillAnimation(player, skillId, targetIds || data.targets);
        }

        this.game.updateUI();
    }

    /**
     * 播放远端技能发动动画
     * @param {Player} player - 技能发动者
     * @param {string} skillId - 技能ID（或装备key）
     * @param {Array} targetIds - 目标玩家ID列表
     */
    async _playRemoteSkillAnimation(player, skillId, targetIds) {
        if (!player || !this.game.showSkillEffect) return;

        if (typeof soundManager !== 'undefined') {
            soundManager.playSkill();
        }
        const targets = (targetIds || []).map(tid => this.game.players.find(p => p && p.id === tid)).filter(p => p);

        // 复用 SKILL_DATABASE / CARD_DATABASE 统一查询中文名，避免内联 nameMap 与其他副本不同步
        let skillName = skillId;
        let heroKey = null;
        let equipKey = null;

        // 检查是否是装备（通过 CARD_DATABASE 查询）
        if (typeof CARD_DATABASE !== 'undefined' && CARD_DATABASE[skillId]) {
            skillName = CARD_DATABASE[skillId].name || skillId;
            equipKey = skillName;
        } else if (typeof SKILL_DATABASE !== 'undefined') {
            const skillMeta = SKILL_DATABASE[skillId] || Object.values(SKILL_DATABASE).find(s => s.id === skillId);
            if (skillMeta) {
                if (skillMeta.name) skillName = skillMeta.name;
                heroKey = skillMeta.heroId || null;
            }
        }

        await this.game.showSkillEffect(player, skillName, { targets, heroKey, equipKey, animationType: 'active' });
    }

    async handleRemoteDamage(data) {
        console.log('[Game] Remote damage:', data);
        const { targetId, sourceId, amount, type, currentHp } = data;

        const target = this.game.players.find(p => p && p.id === targetId);
        if (target) {
            target.hp = currentHp;

            if (typeof soundManager !== 'undefined') {
                soundManager.playDamage();
            }
            if (this.game.showDamage) {
                await this.game.showDamage(target, amount || 1, type);
            }
        }

        this.game.updateUI();
    }

    async handleCardStolen(data) {
        console.log('[Game] Card stolen:', data);
        const { sourceId, targetId, cardId, zone, gained } = data;

        const source = this.game.players.find(p => p && p.id === sourceId);
        const target = this.game.players.find(p => p && p.id === targetId);

        if (source && target) {
            if (zone === 'hand' && target.hand) {
                target.hand = target.hand.filter(c => c.id !== cardId);
                if (target.handCards) {
                    target.handCards = target.handCards.filter(c => c.id !== cardId);
                }
                if (target.handCardCount !== undefined) {
                    target.handCardCount = target.hand.length;
                }
            } else if (zone === 'judge' && target.judging) {
                target.judging = target.judging.filter(c => (c.id || c.key) !== cardId);
            }

            if (gained) {
                const gainedCard = this.game.enrichCard ? this.game.enrichCard(gained) : gained;
                if (!gainedCard.getFullName) {
                    gainedCard.getFullName = function() {
                        const suitName = this.suit?.name || '';
                        const rank = this.rank || '';
                        const name = this.name || '未知';
                        if (suitName && rank) {
                            return `${suitName}${rank} ${name}`;
                        }
                        return name;
                    };
                }
                if (source.hand) {
                    source.hand.push(gainedCard);
                }
                if (source.handCards) {
                    source.handCards.push(gainedCard);
                }
                if (source.handCardCount !== undefined) {
                    source.handCardCount = source.hand.length;
                }

                if (zone === 'hand') {
                    await this.game.animateCardTransferFaceDown(gainedCard, target, source);
                } else {
                    await this.game.animateCardTransfer(gainedCard, target, source);
                }
            }
        }

        this.game.updateUI();
    }

    handleCardRemoved(data) {
        console.log('[Game] Card removed:', data);
        const { targetId, cardId, zone, discarded } = data;

        const target = this.game.players.find(p => p && p.id === targetId);

        if (target) {
            if (zone === 'hand' && target.hand) {
                target.hand = target.hand.filter(c => c.id !== cardId);
                if (target.handCards) {
                    target.handCards = target.handCards.filter(c => c.id !== cardId);
                }
                if (target.handCardCount !== undefined) {
                    target.handCardCount = target.hand.length;
                }
            } else if (zone === 'equip') {
                const slots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
                for (const slot of slots) {
                    if (target.equips[slot] && target.equips[slot].id === cardId) {
                        target.equips[slot] = null;
                        break;
                    }
                }
            } else if (zone === 'judge' && target.judging) {
                target.judging = target.judging.filter(c => (c.id || c.key) !== cardId);
            }
        }

        this.game.updateUI();
    }

    async handleEquipEffect(data) {
        console.log('[Game] Equip effect:', data);
        const { playerId, equip, message, discarded } = data;

        const player = this.game.players.find(p => p && p.id === playerId);
        if (player && equip) {
            if (this.game.showSkillEffect) {
                await this.game.showSkillEffect(player, equip, { equipKey: equip, animationType: 'active' });
            }
        }

        this.game.updateUI();
    }

    getDamageTypeName(type) {
        const typeNames = {
            'normal': '普通',
            'fire': '火焰',
            'thunder': '雷电',
            'poison': '毒'
        };
        return typeNames[type] || '普通';
    }

    async handleRemotePlayerDeath(data) {
        console.log('[Game] Remote player death:', data);
        const { playerId, killerId, role, discardedCards } = data;

        const player = this.game.players.find(p => p && p.id === playerId);
        if (player) {
            if (role) {
                player.role = role;
            }
            player.isDead = true;
        }

        if (playerId === this.game.localPlayerId) {
            this.game.waitingForRemote = true;
            this.game._isProcessing = false;
            this._cleanupPlayerPanelTargetSelect();
            if (this.game.onlineUI) {
                this.game.onlineUI.hideWaitingIndicator();
            }
            if (this.game.stopTurnTimer) {
                this.game.stopTurnTimer();
            }
            if (this.game.closeResponseDialog) {
                this.game.closeResponseDialog();
            }
        }

        if (typeof soundManager !== 'undefined') {
            soundManager.playDeath();
        }

        const playerElement = this.game.getPlayerElement(player);
        if (playerElement) {
            playerElement.style.transition = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.TRANSITION_REVEAL) || 'opacity 0.8s ease-out, filter 0.8s ease-out';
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
                const enriched = this.game._enrichCardForAnimation ? this.game._enrichCardForAnimation(card) : card;
                animations.push(this.game.animateDiscardCard(enriched, playerElement, 800));
            }
            for (const card of judgeCards) {
                const enriched = this.game._enrichCardForAnimation ? this.game._enrichCardForAnimation(card) : card;
                animations.push(this.game.animateDiscardCard(enriched, playerElement, 800));
            }
            if (handCount > 0) {
                for (let i = 0; i < Math.min(handCount, 5); i++) {
                    animations.push(this.game.animateDiscardCardFaceDown({}, playerElement, 800));
                }
            }
        }

        await Promise.all(animations);
        this.game.updateUI();
    }

    async handleRemoteJudge(data) {
        console.log('[Game] Remote judge:', data);
        const { playerId, judgeCard, resultCard, card, judgeType, judgeEffectName } = data;

        const player = this.game.players.find(p => p && p.id === playerId);
        const judgmentCard = judgeCard || card;
        const judgeResultCard = resultCard;

        if (player && judgmentCard) {
            // 必须等待判定动画完成，否则后续 response_required（鬼才/鬼道）弹窗
            // 会在动画期间弹出，且多个判定动画会叠加（用户看不到完整动画）
            await this.showJudgeAnimation(player, judgmentCard, judgeResultCard, judgeEffectName || judgmentCard.name);
        }

        this.game.updateUI();
    }

    showJudgeAnimation(player, judgeCard, resultCard, judgeEffectName = null) {
        const card = resultCard || judgeCard;
        if (!card) return;
        return this.game.skillAnimationManager.playJudgeAnimation(player, card, { judgeEffectName });
    }

    async handleRemoteJudgeResult(data) {
        console.log('[Game] Remote judge result:', data);
        const { playerId, judgeCard, resultCard, effective, result, judgeEffectName } = data;

        const card = resultCard || result || judgeCard;
        const player = this.game.players.find(p => p && p.id === playerId);

        if (card) {
            // 等待判定结果动画完成，确保用户能看到改判后的最终结果
            await this.showJudgeResultAnimation(player, card, effective, judgeEffectName || judgeCard?.name);
        }

        if (player && judgeCard) {
            if (player.judging) {
                const cardKey = judgeCard.key || (judgeCard.id ? 'unknown' : null);
                if (cardKey) {
                    player.judging = player.judging.filter(c => c.key !== cardKey);
                }
            }
        }

        this.game.updateUI();
    }

    showJudgeResultAnimation(player, card, effective, judgeEffectName = null) {
        return this.game.skillAnimationManager.playJudgeResultAnimation(player, card, effective, judgeEffectName);
    }

    handleRemoteResponse(data) {
        console.log('[Game] Remote response:', data);
        const { playerId, cardId, card, responseType, useAs, convertedBy, effectiveCardName } = data;

        const player = this.game.players.find(p => p && p.id === playerId);
        if (player && (responseType || card) && playerId !== this.game.localPlayerId) {
            let responseCard = card || (cardId ? player.handCards?.find(c => c.id === cardId) : null);
            const effectiveKey = useAs || responseCard?.key || responseType;

            if (useAs && responseCard) {
                const convertedType = ['sha', 'shan', 'tao', 'jiu', 'huosha', 'leisha', 'bing_sha'].includes(effectiveKey) ? 'basic' : 'trick';
                responseCard = { ...responseCard, key: effectiveKey, name: effectiveCardName || effectiveKey, type: convertedType };
            }
            
            if (typeof soundManager !== 'undefined') {
                const useCard = responseCard || (responseType ? { key: responseType } : null);
                if (useCard) {
                    if (effectiveKey === 'sha' || effectiveKey === 'huosha' || effectiveKey === 'leisha') {
                        soundManager.playSha();
                    } else if (effectiveKey === 'shan') {
                        soundManager.playShan();
                    } else if (effectiveKey === 'tao') {
                        soundManager.playTao();
                    } else if (effectiveKey === 'wuxie') {
                        soundManager.playTrick();
                    } else if (responseCard?.type === 'trick' && !useAs) {
                        soundManager.playTrick();
                    }
                    if (['sha', 'shan', 'tao', 'wuxie', 'huosha', 'leisha', 'bing_sha'].includes(effectiveKey)) {
                        soundManager.playCardVoice(effectiveKey);
                    }
                }
            }
            
            if (responseCard && this.game.animateResponseCard) {
                this.game.animateResponseCard(responseCard, player);
            }
        }
    }

    cancelOnlineInteraction(record) {
        // 先结束手牌区交互并 resolve 旧 Promise，再由适配器解封后续事件。
        this.game.forceEndResponseHandSelect?.();
        const handAreaModeManager = this.game.handAreaModeManager;
        if (handAreaModeManager?.isSelectMode()) {
            // 按交互归属清理：只有属于本次交互（或旧路径无归属）的选牌模式才取消，
            // 避免把正在进行的弃牌/响应选牌一起关掉（会导致点击手牌无反应、只能等超时）。
            const owner = typeof handAreaModeManager.getOwner === 'function'
                ? handAreaModeManager.getOwner()
                : null;
            const expectedOwner = record && record.kind === 'discard' ? 'discard' : 'response';
            if (!owner || owner === expectedOwner) {
                // triggerCancel 内部 exitMode 并触发 onCancel，解除上层悬挂的 Promise
                handAreaModeManager.triggerCancel();
            }
        }

        this._cleanupPlayerPanelTargetSelect();
        this.game._skillTargetCallbacks = null;
        this.game.closeResponseDialog?.();
        this.game.closeYesNoDialog?.();
        this.game.closeCardSelectDialog?.();
        this.game.closeCardDisplay?.();
        this.game._removeResponseExtraButtons?.();
        this.game.clearRevealHeroPrompt?.();

        if (typeof document !== 'undefined') {
            document.querySelectorAll('.skill-reveal-overlay').forEach(overlay => {
                if (overlay._revealTimeout) clearTimeout(overlay._revealTimeout);
                overlay.remove();
            });
        }
        this.game.clearOperationTip?.();
    }

    onResponseRequired(data) {
        try {
            console.log('[Game] Response required:', data);

            if (this.game._gameEndHandled) {
                console.log('[Game] Ignoring response_required, game already ended');
                return;
            }

            if (this.game.closeResponseDialog) {
                this.game.closeResponseDialog();
            }
            if (this.game.closeYesNoDialog) {
                this.game.closeYesNoDialog();
            }
            if (this.game.closeCardSelectDialog) {
                this.game.closeCardSelectDialog();
            }
            // 关闭五谷丰登牌展示区，避免z-index冲突遮挡响应弹窗
            if (this.game.closeCardDisplay) {
                this.game.closeCardDisplay();
            }
            this._cleanupPlayerPanelTargetSelect();

            const { playerId, requestType, responseType, reason, sourcePlayerId, cards, yourPlayerId, shownCard, judgeResult, judgeEffectName, timeout, gameState, targetPlayerId, dyingPlayerId, virtualOptions } = data;

            // 在分发响应弹窗前，把当前 responseType 同步到 networkAdapter，
            // 这样 sendResponse 就能把正确的 type 一并发送给服务器。
            if (this.game.networkAdapter && this.game.networkAdapter.setCurrentResponseType) {
                this.game.networkAdapter.setCurrentResponseType(responseType);
            }

            // 统一按字符串比较 playerId，避免数字/字符串类型不一致导致本地响应被忽略
            const normId = (v) => (v === undefined || v === null ? null : String(v));
            const localIds = [normId(this.game.localPlayerId), normId(this.game.humanPlayer?.id)];
            const matchLocalPlayer = [normId(playerId), normId(yourPlayerId)]
                .some(id => id !== null && localIds.includes(id));

            if (!matchLocalPlayer) {
                console.log('[Game] Response required for other player, ignoring. playerId:', playerId, 'yourPlayerId:', yourPlayerId, 'localPlayerId:', this.game.localPlayerId);
                return;
            }

            // 同步最新的游戏状态（包含手牌信息）
            if (gameState && this.game.syncGameState) {
                console.log('[Game] onResponseRequired: syncing gameState before showing dialog');
                this.game.syncGameState(gameState);
            }

            // 使用服务端传递的 timeout ，默认使用配置值
            // 兼容处理：如果 timeout > 60，视为毫秒值，转换为秒
            const defaultTimeout = window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30;
            let responseTimeout = timeout || defaultTimeout;
            if (responseTimeout > 60) {
                responseTimeout = Math.ceil(responseTimeout / 1000);
            }

            // 本地玩家需要响应，隐藏等待指示器
            this.game.waitingForRemote = false;
            if (this.game.onlineUI) {
                this.game.onlineUI.hideWaitingIndicator();
            }
            const remoteIndicator = document.getElementById('remote-waiting-indicator');
            if (remoteIndicator) remoteIndicator.style.display = 'none';

            // 协议层对话框选项构建器（2026-06 重构）：统一注入 RESPONSE_TYPES 标准化字段
            // 包含：virtualOptions（虚拟牌元数据，如酒诗→酒）、targetPlayerId（无懈可击等场景）、
            //      dyingPlayerId（濒死求救）、sourcePlayerId、timeout 等
            const buildDialogOptions = (extra = {}) => {
                const opts = {
                    responseType,
                    reason,
                    sourcePlayerId,
                    title: reason ? reason.split('，')[0] : '需要响应',
                    message: reason,
                    timeout: responseTimeout,
                    targetPlayerId: targetPlayerId || null,
                    dyingPlayerId: dyingPlayerId || null,
                    virtualOptions: virtualOptions || null,
                    ...extra
                };
                return opts;
            };

            if (responseType === 'tuxi_target') {
                const { availableTargets, maxTargets } = data;
                this._handleTuxiTargetResponse(reason, availableTargets, maxTargets, responseTimeout);
            } else if (responseType === 'tianyi_target') {
                // 天义：选 1 名拼点目标
                const { candidates, availableTargets, maxTargets = 1 } = data;
                const targetList = candidates || availableTargets || [];
                this._showPlayerPanelTargetSelect({
                    availableTargets: targetList,
                    maxTargets,
                    title: '天义',
                    tipMessage: reason || '请选择拼点目标',
                    confirmLabel: '确认',
                    cancelLabel: '取消',
                    timeout: responseTimeout,
                    onConfirm: (selectedTargetIds) => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('tianyi_target', null, { targetIds: selectedTargetIds });
                        }
                    },
                    onCancel: () => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'jieyin_target') {
                // 结姻：选 1 名已受伤男性角色（含自己）
                const { availableTargets, maxTargets = 1 } = data;
                this._showPlayerPanelTargetSelect({
                    availableTargets: availableTargets || [],
                    maxTargets,
                    title: '结姻',
                    tipMessage: reason || '请选择一名已受伤的男性角色',
                    confirmLabel: '确认',
                    cancelLabel: '取消',
                    timeout: responseTimeout,
                    onConfirm: (selectedTargetIds) => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('jieyin_target', null, { targetId: selectedTargetIds[0] });
                        }
                    },
                    onCancel: () => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'liuli') {
                // 流离第一步：是否发动（yes/no），由服务器驱动后续步骤
                const { availableTargets } = data;
                this._handleLiuliActivateResponse(reason, availableTargets, sourcePlayerId, responseTimeout);
            } else if (responseType === 'liuli_target') {
                // 流离第二步：选择转移目标
                const { availableTargets } = data;
                this._handleLiuliTargetResponse(reason, availableTargets, sourcePlayerId, responseTimeout);
            } else if (responseType === 'liuli_card') {
                // 流离第三步：选择弃置牌
                const { handCardIds, equipCardIds } = data;
                this._handleLiuliCardResponse(reason, handCardIds, equipCardIds, responseTimeout);
            } else if (responseType === 'fangzhu') {
                // 放逐：跳过 yes/no 弹窗，直接进入目标选择界面（与单机模式 showResponseDialog 一致）
                const { availableTargets, lostHp } = data;
                this._handleFangzhuResponse(reason, availableTargets, lostHp, responseTimeout);
            } else if (responseType === 'shan') {
                // 闪响应：统一走手牌区选牌模式（复用技能面板按钮 + HandAreaModeManager）
                this._handleResponseHandSelect('shan', responseTimeout, reason);
            } else if (responseType === 'sha') {
                // 杀响应：统一走手牌区选牌模式
                this._handleResponseHandSelect('sha', responseTimeout, reason);
            } else if (responseType === 'tao') {
                // 桃响应：手牌区选牌 + 酒诗/涅槃特殊按钮
                this._handleTaoResponseHandSelect(responseTimeout, reason, data, dyingPlayerId);
            } else if (responseType === 'jijiu') {
                // 急救：服务端 availableCards 含手牌与装备区红色牌，客户端必须同步允许选择装备区
                const enrichedCards = (data.availableCards || []).map(ac => GameNetworkAdapter.enrichCard(ac)).filter(c => c);
                const availableCardIds = enrichedCards.map(c => c.id);
                this.game.askForHandSelect({
                    title: '急救',
                    minCount: 1,
                    maxCount: 1,
                    includeEquips: true,
                    cardFilter: (c) => availableCardIds.includes(c.id),
                    equipFilter: (c) => availableCardIds.includes(c.id)
                }).then(result => {
                    if (result.confirmed && result.card) {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('jijiu', null, { cardId: result.card.id });
                        }
                    } else {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'jiushi') {
                // 修复（2026-11-21）：酒诗有两个触发场景——濒死自救 / 受伤后翻回正面。
                //   原实现无条件把标题写成"濒死自救"，受伤翻回正面时也显示"濒死自救"，
                //   玩家无法判断这是什么询问而直接忽略，等于不会翻回正面。
                //   现在按服务端上下文（是否有濒死目标）区分标题。
                const isDyingCtx = dyingPlayerId !== undefined && dyingPlayerId !== null;
                this.game.showOnlineResponseDialog(buildDialogOptions({
                    title: isDyingCtx ? '濒死自救' : '酒诗'
                }));
            } else if (responseType === 'niepan') {
                this.game.showOnlineResponseDialog(buildDialogOptions({
                    title: '涅槃'
                }));
            } else if (responseType === 'huogong_show') {
                this.game.showOnlineResponseDialog(buildDialogOptions({ title: '火攻' }));
            } else if (responseType === 'huogong_match') {
                this.game.showOnlineResponseDialog(buildDialogOptions({ title: '火攻', shownCard }));
            } else if (responseType === 'judge') {
                this.game.log(reason || '铁骑判定', 'system');
                if (!data.interactionId && this.game.networkAdapter) {
                    this.game.networkAdapter.unblockActionStream();
                }
            } else if (responseType === 'guohe_select') {
                const { availableCards, targetId } = data;
                this.showCardSelectDialog({
                    responseType: 'guohe_select',
                    title: '过河拆桥',
                    message: reason || `请选择要弃置的卡牌`,
                    availableCards: availableCards || [],
                    timeout: responseTimeout,
                    onSelect: (cardId) => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('guohe_select', cardId);
                        }
                    },
                    onCancel: () => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'shunshou_select') {
                const { availableCards, targetId } = data;
                this.showCardSelectDialog({
                    responseType: 'shunshou_select',
                    title: '顺手牵羊',
                    message: reason || `请选择要获得的卡牌`,
                    availableCards: availableCards || [],
                    timeout: responseTimeout,
                    onSelect: (cardId) => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('shunshou_select', cardId);
                        }
                    },
                    onCancel: () => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'hanbing_choice') {
                const { availableCards, targetId } = data;
                this.showYesNoDialog({
                    responseType: 'hanbing_choice',
                    title: '寒冰剑',
                    message: reason || '是否使用【寒冰剑】效果，改为弃置目标2张牌而非造成伤害？',
                    timeout: responseTimeout,
                    onYes: () => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('use', null);
                        }
                    },
                    onNo: () => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'mengjin_select') {
                const { availableCards, targetId } = data;
                const target = this.game.players.find(p => p && p.id === targetId);
                const targetName = target ? target.name : '目标';
                const enrichedCards = (availableCards || []).map(ac => {
                    const card = GameNetworkAdapter.enrichCard(ac.card || ac);
                    if (card && ac.zone) card._zone = ac.zone;
                    if (card && ac.slot) card._slot = ac.slot;
                    return card;
                }).filter(c => c);
                const mengjinMsg = reason || `发动【猛进】弃置${targetName}的一张牌`;
                this.game.showOnlineResponseDialog(buildDialogOptions({
                    title: '猛进',
                    reason: mengjinMsg,
                    message: mengjinMsg,
                    targetId,
                    availableCards: enrichedCards
                }));
            } else if (responseType === 'wuxie') {
                // 无懈可击：统一走手牌框选牌入口（与 sha/shan/tao 一致）
                // 将原弹窗中的 source/target/cardName 等上下文合并到 message，由 OperationContextBar 持久展示
                const wuxieTimeout = data.timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.WUXIE : 16);
                this._handleWuxieResponseHandSelect(wuxieTimeout, reason, data);
            } else if (responseType === 'guanshi_activate') {
                this.showYesNoDialog({
                    responseType: 'guanshi_activate',
                    title: '贯石斧',
                    message: reason || '贯石斧：是否弃置两张牌强制造成伤害？',
                    timeout: responseTimeout,
                    onYes: () => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('use', null);
                        }
                    },
                    onNo: () => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'qinglong_continue') {
                const { availableCards, maxPick } = data;
                const qlMsg = reason || '青龙偃月刀：是否继续出杀？';
                this.game.showOnlineResponseDialog(buildDialogOptions({
                    title: '青龙偃月刀',
                    reason: qlMsg,
                    message: qlMsg,
                    maxPick: maxPick || 1,
                    availableCards: availableCards || null
                }));
            } else if (responseType === 'qilin_discard') {
                const { availableHorses } = data;
                this.showYesNoDialog({
                    responseType: 'qilin_discard',
                    title: '麒麟弓',
                    message: reason || '麒麟弓：是否弃置目标一张坐骑？',
                    timeout: responseTimeout,
                    onYes: () => {
                        if (this.game.networkAdapter) {
                            const slot = availableHorses && availableHorses.length > 0 ? availableHorses[0].slot : null;
                            this.game.networkAdapter.sendResponse('qilin_discard', null, slot ? { slot } : null);
                        }
                    },
                    onNo: () => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'wugu_select') {
                const { revealedCards, cardOwners, selectedCards } = data;
                if (this._wuguSelectTimer) {
                    clearInterval(this._wuguSelectTimer);
                    this._wuguSelectTimer = null;
                }
                const displayArea = document.getElementById('card-display-area');
                if (displayArea && displayArea._cards) {
                    this.game.updateCardDisplay({
                        cardOwners: cardOwners || {},
                        currentPlayerId: this.game.localPlayerId,
                        isMyTurn: true,
                        onCardSelect: (card) => {},
                        onConfirm: (card) => {
                            if (this._wuguSelectTimer) {
                                clearInterval(this._wuguSelectTimer);
                                this._wuguSelectTimer = null;
                            }
                            if (this.game.networkAdapter) {
                                this.game.networkAdapter.sendResponse('wugu_select', card.id);
                            }
                        }
                    });
                } else {
                    this.game.showCardDisplay({
                        cards: revealedCards || [],
                        title: '五谷丰登',
                        cardOwners: cardOwners || {},
                        isMyTurn: true,
                        onCardSelect: (card) => {},
                        onConfirm: (card) => {
                            if (this._wuguSelectTimer) {
                                clearInterval(this._wuguSelectTimer);
                                this._wuguSelectTimer = null;
                            }
                            if (this.game.networkAdapter) {
                                this.game.networkAdapter.sendResponse('wugu_select', card.id);
                            }
                        },
                        mode: 'select'
                    });
                }
                if (responseTimeout && !data.interactionId) {
                    let timeLeft = responseTimeout;
                    this._wuguSelectTimer = setInterval(() => {
                        timeLeft--;
                        if (timeLeft <= 0) {
                            clearInterval(this._wuguSelectTimer);
                            this._wuguSelectTimer = null;
                            if (this.game.networkAdapter) {
                                this.game.networkAdapter.sendResponse('pass', null);
                            }
                        }
                    }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000);
                }
            } else if (responseType === 'fankui_select') {
                const { availableCards, faceDownCount, targetPlayerId } = data;
                const target = this.game.players.find(p => p && p.id === targetPlayerId);
                const targetName = target ? target.name : '对方';
                const enrichedCards = (availableCards || []).map(ac => GameNetworkAdapter.enrichCard(ac)).filter(c => c);
                const fankuiMsg = reason || `发动【反馈】，请选择获取${targetName}的哪张牌`;
                this.game.showOnlineResponseDialog(buildDialogOptions({
                    title: '反馈',
                    reason: fankuiMsg,
                    message: fankuiMsg,
                    targetPlayerId,
                    availableCards: enrichedCards,
                    faceDownCount: faceDownCount || 0
                }));
            } else if (responseType === 'pindian_select') {
                const pdMsg = reason || '请选择一张手牌进行拼点';
                this.game.showOnlineResponseDialog(buildDialogOptions({
                    title: '拼点',
                    reason: pdMsg,
                    message: pdMsg
                }));
            } else if (responseType === 'guicai') {
                // 鬼才：手牌框选牌（与单机模式统一），选任意一张手牌替换判定牌
                this.game.askForHandSelect({
                    title: '鬼才',
                    minCount: 1,
                    maxCount: 1,
                    cardFilter: (c) => true
                }).then(result => {
                    if (result.confirmed && result.card) {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('guicai', null, { cardId: result.card.id });
                        }
                    } else {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'guidao') {
                // 鬼道：手牌框选牌（含装备），按服务端 availableCards 过滤可选黑色牌
                const availableCards = (data.availableCards || []).map(ac => ac.card || ac);
                const availableCardIds = availableCards.map(c => c.id);
                const availableEquips = (data.availableCards || []).filter(ac => ac.zone === 'equip');
                this.game.askForHandSelect({
                    title: '鬼道',
                    minCount: 1,
                    maxCount: 1,
                    includeEquips: availableEquips.length > 0,
                    cardFilter: (c) => availableCardIds.includes(c.id),
                    equipFilter: (eq, slot) => availableEquips.some(ae => ae.id === eq.id && ae.slot === slot)
                }).then(result => {
                    if (result.confirmed && result.card) {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('guidao', null, { cardId: result.card.id, zone: result.item?.zone, slot: result.item?.slot });
                        }
                    } else {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'leiji_target') {
                const { availableTargets } = data;
                this._handleLeijiTargetResponse(reason, availableTargets, responseTimeout);
            } else if (responseType === 'juece_target') {
                const { availableTargets } = data;
                this._handleJueceTargetResponse(reason, availableTargets, responseTimeout);
            } else if (responseType === 'bagua') {
                this.showYesNoDialog({
                    responseType: 'bagua',
                    title: '八卦阵',
                    message: reason || '是否发动【八卦阵】进行判定？',
                    timeout: responseTimeout,
                    onYes: () => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('use', null);
                        }
                    },
                    onNo: () => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'yiji_distribute') {
                const { availableTargets, cardId, cardName } = data;
                this._handleYijiDistributeResponse(reason, availableTargets, cardId, cardName, responseTimeout);
            } else if (responseType === 'beige') {
                this.game.showOnlineResponseDialog(buildDialogOptions({
                    title: '悲歌',
                    message: reason || '是否发动【悲歌】弃置一张牌令受伤角色判定？'
                }));
            } else if (responseType === 'beige_club_discard') {
                const sourcePlayer = this.game.players.find(p => p && p.id === playerId);
                if (!sourcePlayer) {
                    console.warn('[NetworkGameMixin] beige_club_discard: source player not found');
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('pass', null);
                    }
                    return;
                }
                const isClub = (c) => c && (c.suit?.name === '♣' || c.suit === 'club');
                const handCards = sourcePlayer.handCards || sourcePlayer.hand || [];
                const equipCards = sourcePlayer.equips ? Object.values(sourcePlayer.equips).filter(e => e !== null) : [];
                const availableClubCount = handCards.filter(isClub).length + equipCards.filter(isClub).length;
                // 兼容服务端 discardCount / maxDiscard 两种字段名；按实际可弃梅花数封顶，避免 UI 卡死
                const desiredCount = data.discardCount || data.maxDiscard || 2;
                const effectiveCount = Math.min(desiredCount, availableClubCount);
                if (effectiveCount <= 0) {
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('pass', null);
                    }
                    return;
                }
                this.game.askForHandSelect({
                    title: '悲歌-弃牌',
                    minCount: effectiveCount,
                    maxCount: effectiveCount,
                    includeEquips: true,
                    cardFilter: isClub,
                    equipFilter: (eq) => isClub(eq)
                }).then(result => {
                    if (this.game.onlineUI) {
                        this.game.onlineUI.stopResponseTimer();
                    }
                    const cards = result.cards || (result.card ? [result.card] : []);
                    if (result.confirmed && cards.length > 0) {
                        const selectedIds = cards.map(c => c.id);
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('beige_club_discard', null, { cardIds: selectedIds });
                        }
                    } else {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'zhiheng_selectCards') {
                // 制衡：手牌框选任意张牌（手牌+装备），任意张（无 requiredCount）
                // 注意：askForHandSelect 以 maxCount>1 判定多选模式，这里用 99 表示"不限上限"
                this.game.askForHandSelect({
                    title: '制衡',
                    minCount: 1,
                    maxCount: 99,
                    includeEquips: true
                }).then(result => {
                    if (this.game.onlineUI) {
                        this.game.onlineUI.stopResponseTimer();
                    }
                    if (result.confirmed && result.cards && result.cards.length > 0) {
                        const selectedIds = result.cards.map(c => c.id);
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('zhiheng_selectCards', null, { cardIds: selectedIds });
                        }
                    } else {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'guanxing_arrange') {
                // 确保guanxingData已设置，如果没有则从当前数据中获取
                console.log('[NetworkGameMixin] onResponseRequired: guanxing_arrange, data:', data);
                if (!this.game._guanxingData && data.guanxingCards) {
                    console.log('[NetworkGameMixin] _guanxingData not set, recovering from guanxingCards...');
                    const cards = data.guanxingCards.map(c => GameNetworkAdapter.enrichCard(c)).filter(c => c);
                    const playerId = data.playerId || data.yourPlayerId || this.game.localPlayerId;
                    let player = this.game.players.find(p => p && (p.id === playerId || p.id === this.game.localPlayerId));
                    if (!player) {
                        player = this.game.players.find(p => p && p.id === this.game.localPlayerId);
                    }
                    if (player && cards && cards.length > 0) {
                        console.log('[NetworkGameMixin] Recovered _guanxingData successfully!');
                        this.game._guanxingData = {
                            playerId: playerId,
                            cards: [...cards],
                            viewCount: data.viewCount || cards.length,
                            player: player
                        };
                    }
                }
                this.game.showGuanxingArrangeDialog();
            } else if (responseType === 'fanjian_suit') {
                const { options: suitOptions, sourcePlayerId: fanjianPlayerId } = data;
                this._handleFanjianSuitResponse(reason, suitOptions, fanjianPlayerId, responseTimeout);
            } else if (responseType === 'fanjian_card') {
                const { sourcePlayerId: fanjianPlayerId, sourceHandCardCount } = data;
                this._handleFanjianCardResponse(reason, fanjianPlayerId, sourceHandCardCount, responseTimeout);
            } else if (responseType === 'luanwu_selectTarget') {
                // 乱武选目标：复用玩家面板目标选择（与雷击/绝策/天义等一致）
                const { availableTargets } = data;
                this._showPlayerPanelTargetSelect({
                    availableTargets: availableTargets || [],
                    maxTargets: 1,
                    title: '乱武',
                    tipMessage: reason || '请选择距离最近的目标',
                    confirmLabel: '确认',
                    cancelLabel: '取消',
                    timeout: responseTimeout,
                    onConfirm: (selectedTargetIds) => {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('luanwu_selectTarget', null, { targetId: selectedTargetIds[0] });
                        }
                    },
                    onCancel: () => {
                        // 不选择 → 服务端 fallback 选第一个最近目标
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType === 'luanwu_selectCard') {
                // 乱武选杀牌：复用手牌框选牌（与急救/悲歌弃牌等一致）
                const { availableCardIds, targetId } = data;
                const targetPlayer = this.game.players.find(p => p && p.id === targetId);
                const targetName = targetPlayer ? targetPlayer.name : '目标';
                const availableIds = Array.isArray(availableCardIds) ? availableCardIds : [];
                this.game.askForHandSelect({
                    title: `乱武-选杀（目标：${targetName}）`,
                    minCount: 1,
                    maxCount: 1,
                    cardFilter: (c) => availableIds.includes(c.id)
                }).then(result => {
                    if (this.game.onlineUI) {
                        this.game.onlineUI.stopResponseTimer();
                    }
                    if (result.confirmed && result.card) {
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('luanwu_selectCard', null, { cardId: result.card.id });
                        }
                    } else {
                        // 不选择 → 服务端 fallback 选第一张杀
                        if (this.game.networkAdapter) {
                            this.game.networkAdapter.sendResponse('pass', null);
                        }
                    }
                });
            } else if (responseType) {
                const skillResponseTypeMap = {
                    'fangzhu_ask': 'fangzhu'
                };
                const lookupKey = skillResponseTypeMap[responseType] || responseType;
                const skillMeta = typeof SKILL_DATABASE !== 'undefined' ? SKILL_DATABASE[lookupKey] : null;
                if (skillMeta) {
                    this._handleSkillResponseWithRevealCheck(responseType, skillMeta.name, reason, responseTimeout, sourcePlayerId, lookupKey);
                } else {
                    // 复用 _getSkillName 统一转换拼音技能名为中文，未命中时兜底为"需要响应"
                    const displayTitle = (this.game._getSkillName && this.game._getSkillName(responseType)) || '需要响应';
                    this.game.showOnlineResponseDialog(buildDialogOptions({
                        title: displayTitle,
                        message: reason || `是否响应？`,
                        yesText: data.yesText,
                        noText: data.noText
                    }));
                }
            } else if (requestType === 'play_phase') {
                const localPlayer = this.game.players.find(p => p && p.id === this.game.localPlayerId);
                if (localPlayer && localPlayer.isDead) {
                    this.game.log('你已阵亡，跳过出牌阶段', 'system');
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('pass', null);
                    }
                    return;
                }
                this.game.phase = 'play';
                this.game.waitingForRemote = false;
                this.game.updatePlayPhaseUI();
                if (!data.interactionId && this.game.networkAdapter) {
                    this.game.networkAdapter.unblockActionStream();
                }
            } else if (requestType === 'discard') {
                this.game.log('请选择要弃置的卡牌', 'system');
                if (!data.interactionId && this.game.networkAdapter) {
                    this.game.networkAdapter.unblockActionStream();
                }
            }

            // 弹窗兜底（2026-12-08 修复）：技能类询问（观星等，SKILL_DATABASE 命中）本应
            // 走通用 yes/no 弹窗。开局第一轮动画积压场景下曾出现处理链在 sync 状态后静默
            // 中断、弹窗未挂载，玩家完全看不到询问，30 秒后被自动 pass。这里在收尾前
            // 检查：交互仍处于激活状态但没有任何响应 UI 挂载时，重挂一次通用响应弹窗。
            if (responseType && data.interactionId &&
                typeof SKILL_DATABASE !== 'undefined' && SKILL_DATABASE[responseType] &&
                this.game.networkAdapter?.isInteractionActive?.(data.interactionId, 'response')) {
                const respDialogEl = document.getElementById('response-dialog');
                const respCardsEl = document.getElementById('response-cards');
                const anyResponseUiOpen =
                    (respDialogEl && !respDialogEl.classList.contains('hidden')) ||
                    (respCardsEl && !respCardsEl.classList.contains('hidden')) ||
                    !!(this.game.handAreaModeManager && this.game.handAreaModeManager.isSelectMode && this.game.handAreaModeManager.isSelectMode());
                if (!anyResponseUiOpen) {
                    console.warn(`[Game] onResponseRequired: 技能询问弹窗未挂载，兜底重挂 responseType=${responseType}`);
                    const skillMeta = SKILL_DATABASE[responseType];
                    this.game.showOnlineResponseDialog(buildDialogOptions({
                        title: (skillMeta && skillMeta.name) || responseType,
                        message: reason || `是否发动【${(skillMeta && skillMeta.name) || responseType}】？`
                    }));
                }
            }

            this.game.updateUI();
        } catch (error) {
            console.error('[Game] onResponseRequired error:', error);
            if (this.game.networkAdapter) {
                this.game.networkAdapter.sendResponse('pass', null, { responseType: data.responseType });
            }
        }
    }

    _handleLeijiTargetResponse(reason, availableTargets, timeout) {
        this._showPlayerPanelTargetSelect({
            availableTargets: availableTargets || [],
            maxTargets: 1,
            title: '雷击',
            tipMessage: reason || '请选择雷击目标',
            confirmLabel: '确认',
            cancelLabel: '取消',
            timeout: timeout,
            onConfirm: (selectedTargetIds) => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('leiji_target', null, { targetId: selectedTargetIds[0] });
                }
            },
            onCancel: () => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('pass', null);
                }
            }
        });
    }

    _handleJueceTargetResponse(reason, availableTargets, timeout) {
        this._showPlayerPanelTargetSelect({
            availableTargets: availableTargets || [],
            maxTargets: 1,
            title: '绝策',
            tipMessage: reason || '请选择绝策目标',
            confirmLabel: '确认',
            cancelLabel: '取消',
            timeout: timeout,
            onConfirm: (selectedTargetIds) => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('juece_target', null, { targetId: selectedTargetIds[0] });
                }
            },
            onCancel: () => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('pass', null);
                }
            }
        });
    }

    _handleYijiDistributeResponse(reason, availableTargets, cardId, cardName, timeout) {
        this._showPlayerPanelTargetSelect({
            availableTargets: availableTargets || [],
            maxTargets: 1,
            title: '遗计',
            tipMessage: reason || `请选择将【${cardName || '牌'}】交给哪位玩家`,
            confirmLabel: '确认分配',
            cancelLabel: '取消',
            showSkip: true,
            skipLabel: '跳过（自己保留）',
            timeout: timeout,
            onConfirm: (selectedTargetIds) => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('yiji_distribute', null, { targetId: selectedTargetIds[0] });
                }
            },
            onCancel: () => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('pass', null);
                }
            },
            onSkip: () => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('pass', null);
                }
            }
        });
    }

    _handleFanjianSuitResponse(reason, suitOptions, sourcePlayerId, timeout) {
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

        const sourcePlayer = this.game.players.find(p => p && p.id === sourcePlayerId);
        const sourceName = sourcePlayer ? sourcePlayer.name : '周瑜';

        this.closeCardSelectDialog();

        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('card-select-dialog');
        const titleEl = document.getElementById('card-select-title');
        const messageEl = document.getElementById('card-select-message');
        const cardsContainer = document.getElementById('card-select-cards');
        const confirmBtn = document.getElementById('card-select-confirm');
        const cancelBtn = document.getElementById('card-select-cancel');

        if (!dialog || !titleEl || !messageEl || !cardsContainer || !confirmBtn || !cancelBtn) {
            console.warn('[NetworkGameMixin] card-select-dialog elements missing for fanjian_suit, recreating...');
            this.game._ensureCardSelectDialogExists();
            return this._handleFanjianSuitResponse(reason, suitOptions, sourcePlayerId, timeout);
        }

        titleEl.textContent = '反间 - 选择花色';
        messageEl.textContent = reason || `请猜测${sourceName}手牌的花色`;

        cardsContainer.innerHTML = '';

        let selectedSuit = null;

        const suits = suitOptions || ['spade', 'heart', 'club', 'diamond'];
        suits.forEach(suitKey => {
            const suitEl = document.createElement('div');
            suitEl.className = 'response-card-option';
            suitEl.style.background = 'linear-gradient(145deg, #f5f5dc, #e8dcc0)';
            suitEl.style.cursor = 'pointer';
            suitEl.innerHTML = `
                <div style="font-size: 48px; color: ${suitColors[suitKey]};">${suitSymbols[suitKey]}</div>
                <div style="position: absolute; bottom: 10px; font-size: 14px; font-weight: bold; color: #2c1810;">${suitLabels[suitKey]}</div>
            `;
            suitEl.onclick = () => {
                cardsContainer.querySelectorAll('.response-card-option').forEach(el => el.classList.remove('selected'));
                suitEl.classList.add('selected');
                selectedSuit = suitKey;
            };
            cardsContainer.appendChild(suitEl);
        });

        confirmBtn.onclick = () => {
            if (!selectedSuit) {
                this.game.showTip('请先选择一种花色！');
                return;
            }
            this.closeCardSelectDialog();
            if (this.game.networkAdapter) {
                this.game.networkAdapter.sendResponse('fanjian_suit', null, { suit: selectedSuit });
            }
        };

        cancelBtn.style.display = 'none';

        // 正确显示弹窗：移除 hidden class + 重置 style.display
        // 与 showCardSelectDialog/showYesNoDialog 保持一致的显示方式
        if (overlay) {
            overlay.classList.remove('hidden');
            overlay.style.display = '';
        }
        if (dialog) {
            dialog.classList.remove('hidden');
            dialog.style.display = '';
        }

        if (timeout && !this.game.networkAdapter?.getActiveInteractionId?.('response')) {
            let timeLeft = timeout;
            let timerEl = document.getElementById('card-select-timer');
            if (!timerEl) {
                timerEl = document.createElement('div');
                timerEl.id = 'card-select-timer';
                timerEl.style.cssText = 'text-align:center;font-size:14px;color:#ffd700;margin-bottom:8px;';
                titleEl.parentNode.insertBefore(timerEl, titleEl.nextSibling);
            }
            timerEl.style.display = '';
            timerEl.textContent = `剩余时间: ${timeLeft}s`;
            this._cardSelectTimer = setInterval(() => {
                timeLeft--;
                if (timerEl) timerEl.textContent = `剩余时间: ${timeLeft}s`;
                if (timeLeft <= 0) {
                    clearInterval(this._cardSelectTimer);
                    this._cardSelectTimer = null;
                    this.closeCardSelectDialog();
                    const randomSuit = suits[Math.floor(Math.random() * suits.length)];
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('fanjian_suit', null, { suit: randomSuit });
                    }
                }
            }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000);
        } else {
            const timerEl = document.getElementById('card-select-timer');
            if (timerEl) timerEl.style.display = 'none';
        }
    }

    _handleFanjianCardResponse(reason, sourcePlayerId, sourceHandCardCount, timeout) {
        const sourcePlayer = this.game.players.find(p => p && p.id === sourcePlayerId);
        const sourceName = sourcePlayer ? sourcePlayer.name : '周瑜';
        const cardCount = sourceHandCardCount || (sourcePlayer ? sourcePlayer.handCards?.length : 0) || 1;

        // 统一使用 showCardSelectDialog 渲染卡牌展示框（与顺手牵羊/过河拆桥一致）
        // 联机模式只传了 sourceHandCardCount（数量），构造虚拟卡牌数组让 renderCardBack() 统一渲染牌背
        // 虚拟卡牌 id 设为索引值（0~cardCount-1），onSelect 回调收到的 cardId 即为 cardIndex
        const virtualCards = Array.from({ length: cardCount }, (_, i) => ({
            card: { id: i, name: '', suit: null, rank: '' },
            zone: 'hand'
        }));

        this.showCardSelectDialog({
            responseType: 'fanjian_card',
            title: '反间 - 选择手牌',
            message: reason || `请选择获取${sourceName}的哪张手牌`,
            availableCards: virtualCards,
            showCardsFaceUp: false,
            hideCancel: true,
            timeout: timeout,
            onSelect: (cardId) => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('fanjian_card', null, { cardIndex: cardId });
                }
            },
            onCancel: () => {
                // 超时自动随机选一张（反间不可取消，超时必须响应）
                const randomIndex = Math.floor(Math.random() * cardCount);
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('fanjian_card', null, { cardIndex: randomIndex });
                }
            }
        });
    }

    _handleTuxiTargetResponse(reason, availableTargets, maxTargets, timeout) {
        const max = maxTargets || 2;
        this._showPlayerPanelTargetSelect({
            availableTargets: availableTargets || [],
            maxTargets: max,
            title: '突袭',
            tipMessage: reason || `请选择至多${max}名突袭目标`,
            confirmLabel: '确认突袭',
            cancelLabel: '取消',
            timeout: timeout,
            onConfirm: (selectedTargetIds) => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('tuxi_target', null, { targetIds: selectedTargetIds });
                }
            },
            onCancel: () => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('pass', null);
                }
            }
        });
    }

    /**
     * 在线响应手牌区选牌统一处理器（sha/shan）
     * 复用 askForResponseHandSelect 统一入口，与单机模式一致
     * @param {string} responseType - 'sha'|'shan'
     * @param {number} timeout - 超时秒数
     * @param {string} reason - 响应原因描述
     */
    _handleResponseHandSelect(responseType, timeout, reason) {
        const g = this.game;
        // 修复（2026-11-22）：先按 localPlayerId 刷新 humanPlayer 引用，再收集可用响应牌。
        //   若沿用陈旧对象（其 hand/handCards 为空），可用牌收集结果为空 → 客户端静默 auto-pass
        //   → 服务端判为"未打出【杀】"直接结算伤害，表现为"决斗时根本不让我响应"。
        //   与 GameResponseDialog.showOnlineResponseDialog 的刷新逻辑保持一致。
        if (g.localPlayerId) {
            const freshPlayer = (g.players || []).find(p => p && p.id === g.localPlayerId);
            if (freshPlayer && g.humanPlayer !== freshPlayer) {
                console.log('[Game] _handleResponseHandSelect: refreshed humanPlayer reference');
                g.humanPlayer = freshPlayer;
            }
        }
        const localPlayer = g.humanPlayer;
        if (!localPlayer) {
            if (g.networkAdapter) g.networkAdapter.sendResponse('pass', null);
            return;
        }

        // 启动在线倒计时 UI（纯视觉，服务端另有超时逻辑）

        const title = responseType === 'shan' ? '需要打出【闪】' : '需要打出【杀】';
        const isNotMyTurn = g.players[g.currentPlayerIndex] !== localPlayer;

        g.askForResponseHandSelect({
            responseType,
            title,
            message: reason || title,
            timeout,
            player: localPlayer,
            context: { isNotMyTurn }
        }).then(result => {
            if (g.onlineUI) g.onlineUI.stopResponseTimer();

            if (result.confirmed && result.card) {
                const convertInfo = result.convertInfo;
                const extraData = {};
                if (convertInfo) {
                    extraData.convertedBy = convertInfo.convertedBy;
                    extraData.useAs = convertInfo.convertTo;
                }
                const sendType = convertInfo ? convertInfo.convertTo : responseType;
                if (convertInfo) {
                    g.log(`你发动【${g._getSkillName(convertInfo.convertedBy)}】将【${result.card.name}】当【${g._getCardName(convertInfo.convertTo)}】使用`, 'skill');
                } else {
                    g.log(`你打出了【${result.card.name}】`, 'card');
                }
                if (g.networkAdapter) {
                    g.networkAdapter.sendResponse(sendType, result.card.id, Object.keys(extraData).length > 0 ? extraData : null);
                }
                // 播放响应卡牌动画
                let animCard = result.card;
                if (convertInfo) animCard = { ...result.card, key: convertInfo.convertTo };
                g.animateResponseCard(animCard, localPlayer);
            } else {
                g.log('你选择不响应', 'system');
                if (g.networkAdapter) g.networkAdapter.sendResponse('pass', null);
            }
        });
    }

    /**
     * 在线桃响应手牌区选牌处理器（含酒诗/涅槃特殊按钮）
     * @param {number} timeout - 超时秒数
     * @param {string} reason - 响应原因描述
     * @param {Object} data - 服务端原始数据
     * @param {string} dyingPlayerId - 濒死玩家 ID
     */
    _handleTaoResponseHandSelect(timeout, reason, data, dyingPlayerId) {
        const g = this.game;
        const localPlayer = g.humanPlayer;
        if (!localPlayer) {
            if (g.networkAdapter) g.networkAdapter.sendResponse('pass', null);
            return;
        }


        const isDyingSelf = dyingPlayerId === localPlayer.id;
        const title = isDyingSelf ? '是否使用【桃】或【酒】' : '是否使用【桃】';

        // 收集可用牌：真桃（联机通用 tao 弹窗服务端只接受桃/酒）
        // 急救由服务端 onDyingAskCard 时点单独下发 responseType='jijiu'，不能混入通用 tao，
        // 否则玩家选中红色非桃会被服务端跳过，造成响应无效/超时
        const isNotMyTurn = g.players[g.currentPlayerIndex] !== localPlayer;
        const cards = g.responseDialog._collectResponseCardsWithConverts('tao', localPlayer, { isNotMyTurn: false });

        // 酒当桃自救（酒诗特殊虚拟牌逻辑，不走 SKILL_CONVERT_MAP）
        const extraCards = [];
        if (isDyingSelf) {
            const hand = localPlayer.handCards || localPlayer.hand || [];
            for (const c of hand) {
                if (c.key === 'jiu' && !cards.includes(c)) extraCards.push(c);
            }
        }

        // 特殊按钮：酒诗/涅槃
        const extraButtons = [];
        if (data.hasJiushiOption) {
            extraButtons.push({ id: 'jiushi', label: '发动【酒诗】', className: 'extra-btn-jiushi' });
        }
        if (data.hasNiepanOption) {
            extraButtons.push({ id: 'niepan', label: '发动【涅槃】', className: 'extra-btn-niepan' });
        }

        g.askForResponseHandSelect({
            responseType: 'tao',
            title,
            message: reason || title,
            timeout,
            player: localPlayer,
            context: { isNotMyTurn },
            preCollectedCards: cards,
            extraCards,
            extraButtons
        }).then(result => {
            if (g.onlineUI) g.onlineUI.stopResponseTimer();

            if (result.extraAction === 'niepan') {
                // 修复（2026-07-29）：删除假阳性日志"你发动【涅槃】..."，
                //   涅槃的实际发动由服务端 onDyingAskSpecialty 时点处理，
                //   客户端仅发送响应，等服务端确认后再显示技能发动日志。
                //   原日志在用户取消后点击按钮时也会输出，造成"取消仍发动"的误判。
                if (g.networkAdapter) g.networkAdapter.sendResponse('niepan', null);
            } else if (result.extraAction === 'jiushi') {
                g.log('你发动【酒诗】，将武将牌翻面，视为使用一张【酒】', 'skill');
                if (g.networkAdapter) {
                    const jiuVirtual = (window.VIRTUAL_CARDS && window.VIRTUAL_CARDS.jiu) || { key: 'jiu', name: '酒' };
                    g.networkAdapter.sendResponse(jiuVirtual.key, null, {
                        virtual: { key: jiuVirtual.key, name: jiuVirtual.name },
                        viaSkill: '酒诗',
                        useAs: jiuVirtual.key
                    });
                }
            } else if (result.confirmed && result.card) {
                const convertInfo = result.convertInfo;
                const extraData = {};
                if (convertInfo) {
                    extraData.convertedBy = convertInfo.convertedBy;
                    extraData.useAs = convertInfo.convertTo;
                }
                const sendType = convertInfo ? convertInfo.convertTo : 'tao';
                if (convertInfo) {
                    g.log(`你发动【${g._getSkillName(convertInfo.convertedBy)}】将【${result.card.name}】当【桃】使用`, 'skill');
                } else {
                    g.log(`你使用了【桃】`, 'card');
                }
                if (g.networkAdapter) {
                    g.networkAdapter.sendResponse(sendType, result.card.id, Object.keys(extraData).length > 0 ? extraData : null);
                }
                g.animateResponseCard(result.card, localPlayer);
            } else {
                g.log('你选择不响应', 'system');
                if (g.networkAdapter) g.networkAdapter.sendResponse('pass', null);
            }
        });
    }

    /**
     * 在线无懈可击响应手牌区选牌处理器
     * 与 _handleResponseHandSelect(sha/shan) / _handleTaoResponseHandSelect(tao) 一致，
     * 统一走 askForResponseHandSelect 入口（替代原 showOnlineResponseDialog 弹窗路径）
     *
     * 提示信息合并：将原弹窗中的 reason + sourcePlayerName + targetPlayerName + cardName + targetCardZone
     * 等上下文合并为完整 message，由 OperationContextBar 持久展示，避免丢失原有提示
     *
     * @param {number} timeout - 超时秒数
     * @param {string} reason - 服务端下发的响应原因描述
     * @param {Object} data - 服务端原始数据（含 sourcePlayerName/targetPlayerName/cardName/targetCardZone/targetCardName 等）
     */
    _handleWuxieResponseHandSelect(timeout, reason, data) {
        const g = this.game;
        const localPlayer = g.humanPlayer;
        if (!localPlayer) {
            if (g.networkAdapter) g.networkAdapter.sendResponse('pass', null);
            return;
        }


        const title = '是否使用【无懈可击】';

        // 合并上下文信息到 message（避免丢失原有提示）
        // 复用 _buildWuxieMessage 辅助函数，避免散落拼接逻辑
        const message = this._buildWuxieMessage(reason, data);

        // 收集可用无懈可击牌（仅手牌，无转化）
        const cards = (localPlayer.handCards || localPlayer.hand || []).filter(c => c.key === 'wuxie');

        g.askForResponseHandSelect({
            responseType: 'wuxie',
            title,
            message,
            timeout,
            player: localPlayer,
            preCollectedCards: cards
        }).then(result => {
            if (g.onlineUI) g.onlineUI.stopResponseTimer();

            if (result.confirmed && result.card) {
                g.log(`你打出了【无懈可击】`, 'card');
                if (g.networkAdapter) {
                    g.networkAdapter.sendResponse('wuxie', result.card.id);
                }
                g.animateResponseCard(result.card, localPlayer);
            } else if (result.timeout) {
                g.log('【无懈可击】响应超时，自动跳过', 'system');
                if (g.networkAdapter) g.networkAdapter.sendResponse('pass', null);
            } else {
                g.log('你选择不响应', 'system');
                if (g.networkAdapter) g.networkAdapter.sendResponse('pass', null);
            }
        });
    }

    /**
     * 构建无懈可击响应的完整提示文案
     * 将服务端下发的 reason + source/target/cardName/targetCardZone 等上下文合并为完整描述
     * 提取为公共辅助函数，避免 _handleWuxieResponseHandSelect 中散落拼接（符合"提取公共辅助函数"原则）
     *
     * @param {string} reason - 服务端下发的响应原因（可能为空）
     * @param {Object} data - 服务端原始数据
     * @returns {string} 合并后的完整提示文案
     */
    _buildWuxieMessage(reason, data) {
        // 优先使用服务端下发的 reason（通常已包含完整描述）
        const parts = [];
        if (reason) {
            parts.push(reason);
        } else {
            // 兜底：根据上下文拼接基础描述
            const sourceName = data?.sourcePlayerName || '有人';
            const cardName = data?.cardName;
            if (cardName) {
                parts.push(`${sourceName} 使用【${cardName}】，是否使用【无懈可击】抵消？`);
            } else {
                parts.push('是否使用【无懈可击】？');
            }
        }

        // 追加目标信息（如有）
        const targetName = data?.targetPlayerName;
        const targetCardZone = data?.targetCardZone;
        const targetCardName = data?.targetCardName;
        if (targetName && targetCardZone) {
            const zoneLabels = { hand: '手牌', equip: '装备区', judge: '判定区' };
            const zoneLabel = zoneLabels[targetCardZone] || targetCardZone;
            if (targetCardName && targetCardZone !== 'hand') {
                parts.push(`目标：${targetName} 的 ${zoneLabel}【${targetCardName}】`);
            } else {
                parts.push(`目标：${targetName} 的 ${zoneLabel}`);
            }
        }

        return parts.join('；');
    }

    _handleFangzhuResponse(reason, availableTargets, lostHp, timeout) {
        const localPlayer = this.game.players.find(p => p && p.id === this.game.localPlayerId);
        if (!localPlayer) {
            if (this.game.networkAdapter) {
                this.game.networkAdapter.sendResponse('pass', null);
            }
            return;
        }

        if (!availableTargets || availableTargets.length === 0) {
            this.game.log('【放逐】没有可选的目标，自动跳过', 'system');
            if (this.game.networkAdapter) {
                this.game.networkAdapter.sendResponse('pass', null);
            }
            return;
        }

        // 同步当前 responseType 到 networkAdapter，确保 sendResponse 发送正确的 type
        if (this.game.networkAdapter && this.game.networkAdapter.setCurrentResponseType) {
            this.game.networkAdapter.setCurrentResponseType('fangzhu');
        }

        const skill = localPlayer.skills && localPlayer.skills.find(s => s.name === '放逐' || s.id === 'fangzhu');
        const skillMeta = typeof SKILL_DATABASE !== 'undefined' ? SKILL_DATABASE['fangzhu'] : null;
        const isHiddenHeroSkill = skill && skill.hidden && localPlayer.isDualHeroMode && localPlayer.dualHeroSubMode === 'an'
            && (!skillMeta || skillMeta.revealBehavior === 'prompt');

        const showTargetDialog = () => {
            const validTargetPlayers = availableTargets
                .map(t => this.game.players.find(p => p && p.id === t.id))
                .filter(p => p);

            const tipMessage = reason || `【放逐】请选择一名其他角色翻面并摸${lostHp || 1}张牌`;
            this.game.showTip(tipMessage);
            this.game.showSkillTargets(validTargetPlayers, (target) => {
                if (this.game.onlineUI) {
                    this.game.onlineUI.stopResponseTimer();
                }
                this.game.clearTargetSelection();
                this.game.clearTip();
                if (target) {
                    this.game.log(`你发动【放逐】，选择${target.name}翻面并摸${lostHp || 1}张牌`, 'skill');
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('fangzhu', null, { targetId: target.id });
                    }
                } else {
                    this.game.log('你选择不发动【放逐】', 'system');
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('pass', null);
                    }
                }
            });
        };

        if (isHiddenHeroSkill) {
            const heroInfo = localPlayer.heroes && localPlayer.heroes.find(h => h.slot === skill.slot);
            const heroName = heroInfo && heroInfo.data ? heroInfo.data.name : (skill.slot === 'primary' ? '主将' : '副将');
            const slotLabel = skill.slot === 'primary' ? '主将' : '副将';

            const overlay = document.createElement('div');
            overlay.className = 'skill-reveal-overlay';
            overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);z-index:10000;display:flex;align-items:center;justify-content:center;';

            const dialog = document.createElement('div');
            dialog.style.cssText = 'background:#2a1a0a;border:2px solid #c8a84e;border-radius:12px;padding:24px;min-width:320px;max-width:480px;text-align:center;color:#e8d5a3;font-family:"Microsoft YaHei",sans-serif;';

            dialog.innerHTML = `
                <div style="font-size:18px;font-weight:bold;margin-bottom:16px;color:#ffd700;">技能触发 - 放逐</div>
                <div style="font-size:14px;margin-bottom:16px;color:#b8a070;">你的${slotLabel}【${heroName}】处于暗将状态，发动【放逐】将亮出该武将</div>
                <div style="font-size:13px;margin-bottom:16px;color:#999;">${reason || ''}</div>
                <button id="fangzhu-reveal-yes-btn" style="display:inline-block;padding:10px 24px;margin:8px;background:linear-gradient(135deg,#4a3520,#6b4c2a);border:1px solid #c8a84e;border-radius:8px;color:#e8d5a3;font-size:15px;cursor:pointer;">发动技能并亮将</button>
                <button id="fangzhu-reveal-no-btn" style="display:inline-block;padding:10px 24px;margin:8px;background:linear-gradient(135deg,#333,#555);border:1px solid #666;border-radius:8px;color:#999;font-size:15px;cursor:pointer;">不发动</button>
            `;

            overlay.appendChild(dialog);
            document.body.appendChild(overlay);

            const revealTimeout = this.game.networkAdapter?.getActiveInteractionId?.('response')
                ? null
                : setTimeout(() => {
                if (document.body.contains(overlay)) {
                    document.body.removeChild(overlay);
                    this.game.log('你选择不发动【放逐】', 'system');
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('pass', null);
                    }
                }
            }, (timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30)) * 1000);
            overlay._revealTimeout = revealTimeout;

            dialog.querySelector('#fangzhu-reveal-yes-btn').addEventListener('click', () => {
                clearTimeout(revealTimeout);
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendRevealHero(skill.slot);
                }
                document.body.removeChild(overlay);
                const interactionId = this.game.networkAdapter?.getActiveInteractionId('response');
                setTimeout(() => {
                    if (interactionId &&
                        !this.game.networkAdapter?.isInteractionActive(interactionId, 'response')) return;
                    showTargetDialog();
                }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000);
            });

            dialog.querySelector('#fangzhu-reveal-no-btn').addEventListener('click', () => {
                clearTimeout(revealTimeout);
                document.body.removeChild(overlay);
                this.game.log('你选择不发动【放逐】', 'system');
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('pass', null);
                }
            });
        } else {
            showTargetDialog();
        }
    }

    /**
     * 流离第一步：是否发动（yes/no），确认后由服务器驱动后续步骤
     */
    _handleLiuliActivateResponse(reason, availableTargets, sourcePlayerId, timeout) {
        const localPlayer = this.game.players.find(p => p && p.id === this.game.localPlayerId);
        if (!localPlayer) {
            if (this.game.networkAdapter) {
                this.game.networkAdapter.sendResponse('pass', null);
            }
            return;
        }

        const skill = localPlayer.skills && localPlayer.skills.find(s => s.name === 'liuli' || s.id === 'liuli');
        const skillMeta = typeof SKILL_DATABASE !== 'undefined' ? SKILL_DATABASE['liuli'] : null;
        const isHiddenHeroSkill = skill && skill.hidden && localPlayer.isDualHeroMode && localPlayer.dualHeroSubMode === 'an'
            && (!skillMeta || skillMeta.revealBehavior === 'prompt');

        if (isHiddenHeroSkill) {
            const heroInfo = localPlayer.heroes && localPlayer.heroes.find(h => h.slot === skill.slot);
            const heroName = heroInfo && heroInfo.data ? heroInfo.data.name : (skill.slot === 'primary' ? '主将' : '副将');
            const slotLabel = skill.slot === 'primary' ? '主将' : '副将';

            const overlay = document.createElement('div');
            overlay.className = 'skill-reveal-overlay';
            overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);z-index:10000;display:flex;align-items:center;justify-content:center;';

            const dialog = document.createElement('div');
            dialog.style.cssText = 'background:#2a1a0a;border:2px solid #c8a84e;border-radius:12px;padding:24px;min-width:320px;max-width:480px;text-align:center;color:#e8d5a3;font-family:"Microsoft YaHei",sans-serif;';

            dialog.innerHTML = `
                <div style="font-size:18px;font-weight:bold;margin-bottom:16px;color:#ffd700;">技能触发 - 流离</div>
                <div style="font-size:14px;margin-bottom:16px;color:#b8a070;">你的${slotLabel}【${heroName}】处于暗将状态，发动【流离】将亮出该武将</div>
                <div style="font-size:13px;margin-bottom:16px;color:#999;">${reason || ''}</div>
                <button id="liuli-reveal-yes-btn" style="display:inline-block;padding:10px 24px;margin:8px;background:linear-gradient(135deg,#4a3520,#6b4c2a);border:1px solid #c8a84e;border-radius:8px;color:#e8d5a3;font-size:15px;cursor:pointer;">发动技能并亮将</button>
                <button id="liuli-reveal-no-btn" style="display:inline-block;padding:10px 24px;margin:8px;background:linear-gradient(135deg,#333,#555);border:1px solid #666;border-radius:8px;color:#999;font-size:15px;cursor:pointer;">不发动</button>
            `;

            overlay.appendChild(dialog);
            document.body.appendChild(overlay);

            const revealTimeout = this.game.networkAdapter?.getActiveInteractionId?.('response')
                ? null
                : setTimeout(() => {
                if (document.body.contains(overlay)) {
                    document.body.removeChild(overlay);
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('pass', null);
                    }
                }
            }, (timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30)) * 1000);
            overlay._revealTimeout = revealTimeout;

            dialog.querySelector('#liuli-reveal-yes-btn').addEventListener('click', () => {
                clearTimeout(revealTimeout);
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendRevealHero(skill.slot);
                }
                // 确认发动，发送 'use'，服务器会自动驱动下一步
                const interactionId = this.game.networkAdapter?.getActiveInteractionId('response');
                setTimeout(() => {
                    if (interactionId &&
                        !this.game.networkAdapter?.isInteractionActive(interactionId, 'response')) return;
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('use', null);
                    }
                }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000);
                document.body.removeChild(overlay);
            });

            dialog.querySelector('#liuli-reveal-no-btn').addEventListener('click', () => {
                clearTimeout(revealTimeout);
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('pass', null);
                }
                document.body.removeChild(overlay);
            });
        } else {
            this.showYesNoDialog({
                responseType: 'liuli',
                title: '流离',
                message: reason || '是否发动【流离】将杀转移给其他角色？',
                timeout: timeout,
                onYes: () => {
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('use', null);
                    }
                },
                onNo: () => {
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('pass', null);
                    }
                }
            });
        }
    }

    /**
     * 流离第二步：选择转移目标
     */
    _handleLiuliTargetResponse(reason, availableTargets, sourcePlayerId, timeout) {
        if (!availableTargets || availableTargets.length === 0) {
            this.game.log('没有可选择的流离目标', 'system');
            if (this.game.networkAdapter) {
                this.game.networkAdapter.sendResponse('pass', null);
            }
            return;
        }

        this._showPlayerPanelTargetSelect({
            availableTargets: availableTargets,
            maxTargets: 1,
            title: '流离',
            tipMessage: reason || '请选择一名角色作为杀的新目标',
            confirmLabel: '确认',
            cancelLabel: '取消',
            timeout: timeout,
            onConfirm: (selectedTargetIds) => {
                const targetId = selectedTargetIds[0];
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('liuli_target', null, { targetId });
                }
            },
            onCancel: () => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('pass', null);
                }
            }
        });
    }

    /**
     * 流离第三步：选择弃置牌
     */
    _handleLiuliCardResponse(reason, handCardIds, equipCardIds, timeout) {
        const localPlayer = this.game.players.find(p => p && p.id === this.game.localPlayerId);
        if (!localPlayer) {
            if (this.game.networkAdapter) {
                this.game.networkAdapter.sendResponse('pass', null);
            }
            return;
        }

        const handCards = localPlayer.handCards || localPlayer.hand || [];
        const equipCards = Object.values(localPlayer.equips || {}).filter(e => e !== null);
        const allCards = [...handCards, ...equipCards];

        if (allCards.length === 0) {
            if (this.game.networkAdapter) {
                this.game.networkAdapter.sendResponse('pass', null);
            }
            return;
        }

        this.game.askForHandSelect({
            title: '流离',
            minCount: 1,
            maxCount: 1,
            includeEquips: true
        }).then(result => {
            if (result.confirmed && result.card) {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('liuli_card', null, { cardId: result.card.id, slot: result.item?.slot });
                }
            } else {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('pass', null);
                }
            }
        });
    }

    _handleLiuliResponse(reason, availableTargets, sourcePlayerId, timeout) {
        const localPlayer = this.game.players.find(p => p && p.id === this.game.localPlayerId);
        if (!localPlayer) {
            if (this.game.networkAdapter) {
                this.game.networkAdapter.sendResponse('pass', null);
            }
            return;
        }

        const skill = localPlayer.skills && localPlayer.skills.find(s => s.name === 'liuli' || s.id === 'liuli');
        const skillMeta = typeof SKILL_DATABASE !== 'undefined' ? SKILL_DATABASE['liuli'] : null;
        const isHiddenHeroSkill = skill && skill.hidden && localPlayer.isDualHeroMode && localPlayer.dualHeroSubMode === 'an'
            && (!skillMeta || skillMeta.revealBehavior === 'prompt');

        if (isHiddenHeroSkill) {
            const heroInfo = localPlayer.heroes && localPlayer.heroes.find(h => h.slot === skill.slot);
            const heroName = heroInfo && heroInfo.data ? heroInfo.data.name : (skill.slot === 'primary' ? '主将' : '副将');
            const slotLabel = skill.slot === 'primary' ? '主将' : '副将';

            const overlay = document.createElement('div');
            overlay.className = 'skill-reveal-overlay';
            overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);z-index:10000;display:flex;align-items:center;justify-content:center;';

            const dialog = document.createElement('div');
            dialog.style.cssText = 'background:#2a1a0a;border:2px solid #c8a84e;border-radius:12px;padding:24px;min-width:320px;max-width:480px;text-align:center;color:#e8d5a3;font-family:"Microsoft YaHei",sans-serif;';

            dialog.innerHTML = `
                <div style="font-size:18px;font-weight:bold;margin-bottom:16px;color:#ffd700;">技能触发 - 流离</div>
                <div style="font-size:14px;margin-bottom:16px;color:#b8a070;">你的${slotLabel}【${heroName}】处于暗将状态，发动【流离】将亮出该武将</div>
                <div style="font-size:13px;margin-bottom:16px;color:#999;">${reason || ''}</div>
                <button id="liuli-reveal-yes-btn" style="display:inline-block;padding:10px 24px;margin:8px;background:linear-gradient(135deg,#4a3520,#6b4c2a);border:1px solid #c8a84e;border-radius:8px;color:#e8d5a3;font-size:15px;cursor:pointer;">发动技能并亮将</button>
                <button id="liuli-reveal-no-btn" style="display:inline-block;padding:10px 24px;margin:8px;background:linear-gradient(135deg,#333,#555);border:1px solid #666;border-radius:8px;color:#999;font-size:15px;cursor:pointer;">不发动</button>
            `;

            overlay.appendChild(dialog);
            document.body.appendChild(overlay);

            const revealTimeout = this.game.networkAdapter?.getActiveInteractionId?.('response')
                ? null
                : setTimeout(() => {
                if (document.body.contains(overlay)) {
                    document.body.removeChild(overlay);
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('pass', null);
                    }
                }
            }, (timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30)) * 1000);
            overlay._revealTimeout = revealTimeout;

            dialog.querySelector('#liuli-reveal-yes-btn').addEventListener('click', () => {
                clearTimeout(revealTimeout);
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendRevealHero(skill.slot);
                }
                const interactionId = this.game.networkAdapter?.getActiveInteractionId('response');
                setTimeout(() => {
                    if (interactionId &&
                        !this.game.networkAdapter?.isInteractionActive(interactionId, 'response')) return;
                    this._showLiuliTargetSelect(availableTargets, timeout);
                }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000);
                document.body.removeChild(overlay);
            });

            dialog.querySelector('#liuli-reveal-no-btn').addEventListener('click', () => {
                clearTimeout(revealTimeout);
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('pass', null);
                }
                document.body.removeChild(overlay);
            });
        } else {
            this.showYesNoDialog({
                responseType: 'liuli',
                title: '流离',
                message: reason || '是否发动【流离】将杀转移给其他角色？',
                timeout: timeout,
                onYes: () => {
                    this._showLiuliTargetSelect(availableTargets, timeout);
                },
                onNo: () => {
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('pass', null);
                    }
                }
            });
        }
    }

    _showLiuliTargetSelect(availableTargets, timeout) {
        if (!availableTargets || availableTargets.length === 0) {
            this.game.log('没有可选择的流离目标', 'system');
            if (this.game.networkAdapter) {
                this.game.networkAdapter.sendResponse('pass', null);
            }
            return;
        }

        this._showPlayerPanelTargetSelect({
            availableTargets: availableTargets,
            maxTargets: 1,
            title: '流离',
            tipMessage: '请选择一名角色作为杀的新目标',
            confirmLabel: '确认',
            cancelLabel: '取消',
            timeout: timeout,
            onConfirm: (selectedTargetIds) => {
                const targetId = selectedTargetIds[0];
                this._showLiuliCardSelect(targetId, timeout);
            },
            onCancel: () => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('pass', null);
                }
            }
        });
    }

    _showLiuliCardSelect(targetId, timeout) {
        const localPlayer = this.game.players.find(p => p && p.id === this.game.localPlayerId);
        const handCards = localPlayer.handCards || localPlayer.hand || [];
        const equipCards = Object.values(localPlayer.equips || {}).filter(e => e !== null);
        const allCards = [...handCards, ...equipCards];
        if (!localPlayer || allCards.length === 0) {
            if (this.game.networkAdapter) {
                this.game.networkAdapter.sendResponse('liuli', null, { targetId });
            }
            return;
        }

        const availableCards = allCards.map(c => {
            const isEquip = equipCards.includes(c);
            return { card: c, zone: isEquip ? 'equip' : 'hand' };
        });

        this.showCardSelectDialog({
            responseType: 'liuli_card',
            title: '流离 - 选择弃置牌',
            message: '请选择一张牌弃置（包括手牌和装备牌）',
            availableCards: availableCards,
            timeout: timeout,
            showCardsFaceUp: true,
            onSelect: (cardId) => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('liuli', cardId, { targetId });
                }
            },
            onCancel: () => {
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('liuli', null, { targetId });
                }
            }
        });
    }

    _handleSkillResponseWithRevealCheck(skillType, skillName, reason, timeout, sourcePlayerId, lookupKey) {
        // 协议层对话框选项构建器（2026-06 重构）：与 onResponseRequired.buildDialogOptions 行为一致
        // 这里只透传与该技能相关的字段（targetPlayerId / virtualOptions），
        // 避免该独立方法中也堆积 6+ 个手写字段
        const buildSkillDialogOptions = (extra = {}) => ({
            responseType: skillType,
            reason,
            sourcePlayerId,
            title: skillName,
            message: reason || `是否发动【${skillName}】？`,
            timeout,
            targetPlayerId: extra.targetPlayerId || null,
            virtualOptions: extra.virtualOptions || null,
            ...extra
        });
        const localPlayer = this.game.players.find(p => p && p.id === this.game.localPlayerId);
        if (!localPlayer) {
            this.game.showOnlineResponseDialog(buildSkillDialogOptions());
            return;
        }

        const effectiveLookupKey = lookupKey || skillType;
        const skillMeta = typeof SKILL_DATABASE !== 'undefined' ? SKILL_DATABASE[effectiveLookupKey] : null;
        const skill = localPlayer.skills && localPlayer.skills.find(s => s.name === effectiveLookupKey || s.id === effectiveLookupKey || s.name === skillName);
        const isHiddenHeroSkill = skill && skill.hidden && localPlayer.isDualHeroMode && localPlayer.dualHeroSubMode === 'an'
            && (!skillMeta || skillMeta.revealBehavior === 'prompt');

        if (isHiddenHeroSkill) {
            const heroInfo = localPlayer.heroes && localPlayer.heroes.find(h => h.slot === skill.slot);
            const heroName = heroInfo && heroInfo.data ? heroInfo.data.name : (skill.slot === 'primary' ? '主将' : '副将');
            const slotLabel = skill.slot === 'primary' ? '主将' : '副将';

            const overlay = document.createElement('div');
            overlay.className = 'skill-reveal-overlay';
            overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);z-index:10000;display:flex;align-items:center;justify-content:center;';

            const dialog = document.createElement('div');
            dialog.style.cssText = 'background:#2a1a0a;border:2px solid #c8a84e;border-radius:12px;padding:24px;min-width:320px;max-width:480px;text-align:center;color:#e8d5a3;font-family:"Microsoft YaHei",sans-serif;';

            dialog.innerHTML = `
                <div style="font-size:18px;font-weight:bold;margin-bottom:16px;color:#ffd700;">技能触发 - ${skillName}</div>
                <div style="font-size:14px;margin-bottom:16px;color:#b8a070;">你的${slotLabel}【${heroName}】处于暗将状态，发动【${skillName}】将亮出该武将</div>
                <div style="font-size:13px;margin-bottom:16px;color:#999;">${reason || ''}</div>
                <button id="skill-reveal-yes-btn" style="display:inline-block;padding:10px 24px;margin:8px;background:linear-gradient(135deg,#4a3520,#6b4c2a);border:1px solid #c8a84e;border-radius:8px;color:#e8d5a3;font-size:15px;cursor:pointer;">发动技能并亮将</button>
                <button id="skill-reveal-no-btn" style="display:inline-block;padding:10px 24px;margin:8px;background:linear-gradient(135deg,#333,#555);border:1px solid #666;border-radius:8px;color:#999;font-size:15px;cursor:pointer;">不发动</button>
            `;

            overlay.appendChild(dialog);
            document.body.appendChild(overlay);

            const revealTimeout = this.game.networkAdapter?.getActiveInteractionId?.('response')
                ? null
                : setTimeout(() => {
                if (document.body.contains(overlay)) {
                    console.log('[Game] Skill reveal prompt timed out');
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse('pass', null);
                    }
                    document.body.removeChild(overlay);
                }
            }, (timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30)) * 1000);
            overlay._revealTimeout = revealTimeout;

            dialog.querySelector('#skill-reveal-yes-btn').addEventListener('click', () => {
                clearTimeout(revealTimeout);
                console.log(`[Game] Player chose to reveal hero and use skill: ${skillType}`);
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendRevealHero(skill.slot);
                }
                const interactionId = this.game.networkAdapter?.getActiveInteractionId('response');
                setTimeout(() => {
                    if (interactionId &&
                        !this.game.networkAdapter?.isInteractionActive(interactionId, 'response')) return;
                    if (this.game.networkAdapter) {
                        this.game.networkAdapter.sendResponse(skillType, null);
                    }
                }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000);
                document.body.removeChild(overlay);
            });

            dialog.querySelector('#skill-reveal-no-btn').addEventListener('click', () => {
                clearTimeout(revealTimeout);
                console.log(`[Game] Player chose not to use skill: ${skillType}`);
                if (this.game.networkAdapter) {
                    this.game.networkAdapter.sendResponse('pass', null);
                }
                document.body.removeChild(overlay);
            });
        } else {
            this.game.showOnlineResponseDialog(buildSkillDialogOptions());
        }
    }

    onDiscardRequired(data) {
        console.log('[Game] Discard required:', data);

        if (this.game._gameEndHandled) {
            console.log('[Game] Ignoring discard_required, game already ended');
            return;
        }

        this._cleanupPlayerPanelTargetSelect();

        const { playerId, handCardCount, handLimit, discardCount } = data;
        const interactionId = data.interactionId || null;
        const isActive = () => !interactionId ||
            !!this.game.networkAdapter?.isInteractionActive(interactionId, 'discard');

        if (playerId !== this.game.localPlayerId && playerId !== this.game.humanPlayer?.id) {
            return;
        }

        this.game.phase = 'discard';
        this.game.waitingForRemote = false;
        this.game._isProcessing = false;
        // 使 endTurn 的超时兜底失效（服务端已响应）
        this.game._onlineEndTurnToken = (this.game._onlineEndTurnToken || 0) + 1;
        this.game.log(`需要弃置 ${discardCount} 张牌（手牌${handCardCount}张，上限${handLimit}张）`, 'system');
        
        const localPlayer = this.game.humanPlayer;
        if (!localPlayer || !localPlayer.handCards || localPlayer.handCards.length === 0) {
            if (this.game.networkAdapter) {
                this.game.networkAdapter.discardCards([]);
            }
            return;
        }

        const promptDiscard = () => {
            if (!isActive()) return;
            // 已有进行中的弃牌选牌模式时直接复用，避免重复 enterMode 清空已选牌
            const modeManager = this.game.handAreaModeManager;
            if (modeManager && modeManager.isSelectMode() && modeManager.getOwner?.() === 'discard') {
                return;
            }
            this.game.askForDiscard(localPlayer, discardCount, { interactionId }).then(result => {
                if (!isActive()) return;
                // 取消不再静默弃掉最后 N 张：提示后重新进入选牌，服务端超时会兜底处理
                if (!result.confirmed || !result.cards || result.cards.length === 0) {
                    if (this.game._gameEndHandled) return;
                    this.game.showTip(`弃牌阶段需选择 ${discardCount} 张牌弃置`);
                    promptDiscard();
                    return;
                }

                const selectedCards = result.cards;
                const cardIds = selectedCards.map(c => c.id);

                const playerEl = this.game.getPlayerElement(localPlayer);
                if (playerEl && selectedCards.length > 1) {
                    this.game.animateCardsToDiscard(selectedCards, playerEl);
                } else if (selectedCards.length === 1) {
                    this.game.animateDiscardCard(selectedCards[0], localPlayer);
                }

                localPlayer.hand = localPlayer.hand.filter(c => !cardIds.includes(c.id));
                localPlayer.handCards = localPlayer.hand;
                if (localPlayer.handCardCount !== undefined) {
                    localPlayer.handCardCount = localPlayer.hand.length;
                }

                this.game.log(`弃置了 ${selectedCards.length} 张牌`, 'system');

                if (this.game.networkAdapter) {
                    this.game.networkAdapter.discardCards(cardIds);
                }

                this.game.updateUI();
            }).catch(err => {
                if (isActive()) console.error('[Game] askForDiscard error:', err);
            });
        };
        promptDiscard();
    }

    onActionResult(data) {
        console.log('[Game] Action result:', data);
        if (!data.success && data.error) {
            this.game.log(`操作失败: ${data.error}`, 'system');
            if (this.game.rollbackOptimisticUpdate) {
                this.game.rollbackOptimisticUpdate();
            }
        } else if (data.success) {
            if (this.game._pendingOptimisticUpdate && this.game.confirmOptimisticUpdate) {
                const pending = this.game._pendingOptimisticUpdate;
                this.game.confirmOptimisticUpdate(pending.playerId, pending.cardId);
            }
        }
        this.game._isProcessing = false;
        // 服务端已回包，使 endTurn 的超时兜底失效
        this.game._onlineEndTurnToken = (this.game._onlineEndTurnToken || 0) + 1;
    }

    async onOnlineGameEnd(data) {
        console.log('[Game] Online game end:', data);
        const { winner, reason, players: serverPlayers, gameMode, turnCount } = data;

        // 防止重复调用
        if (this.game._gameEndHandled) {
            console.log('[Game] Game end already handled, skipping duplicate');
            return;
        }
        this.game._gameEndHandled = true;
        // 提前标记 gameState='ended'，防止 checkGameEnd 重复触发暗将展示
        this.game.gameState = 'ended';
        // 游戏结束必须停止回合计时器，避免倒计时归零后误触发 endTurn
        if (typeof this.game.stopTurnTimer === 'function') {
            this.game.stopTurnTimer();
        }

        // 同步服务端玩家统计到本地
        if (serverPlayers && Array.isArray(serverPlayers)) {
            for (const sp of serverPlayers) {
                const localPlayer = this.game.players.find(p => p && p.id === sp.id);
                if (localPlayer) {
                    // 同步统计数据
                    if (sp.stats) {
                        localPlayer.stats = { ...localPlayer.stats, ...sp.stats };
                    }
                    // 同步角色信息
                    if (sp.role) localPlayer.role = sp.role;
                    if (sp.isDead !== undefined) localPlayer.isDead = sp.isDead;
                    // 同步武将信息（游戏结束时服务端暴露所有武将的真实 key/name/avatar/hp/faction/gender）
                    // 用于结算界面渲染未亮将的武将头像（用户硬约束：不播亮将动画，仅在结算界面展示头像）
                    if (sp.heroes && localPlayer.heroes) {
                        for (let i = 0; i < sp.heroes.length && i < localPlayer.heroes.length; i++) {
                            const serverHero = sp.heroes[i];
                            const localHero = localPlayer.heroes[i];
                            if (serverHero && localHero) {
                                // 若本地 heroInfo.data 缺失（联机隐藏），用服务端数据构造简化对象
                                // 服务端 getGameState 在 isGameOver 时已暴露 name/avatar/hp/faction/gender
                                if (!localHero.data && serverHero.name) {
                                    localHero.data = {
                                        key: serverHero.key,
                                        name: serverHero.name,
                                        avatar: serverHero.avatar,
                                        hp: serverHero.hp || 4,
                                        faction: serverHero.faction || 'qun',
                                        gender: serverHero.gender || 'male'
                                    };
                                }
                                // 同步 key（联机隐藏时本地 key 可能是 null）
                                if (serverHero.key && !localHero.key) {
                                    localHero.key = serverHero.key;
                                }
                                // 同步 status（服务端游戏结束时未亮将的 status 仍为 hidden，
                                //   但客户端 _revealAllHiddenHeroesBeforeGameOver 已将其设为 revealed）
                            }
                        }
                    }
                }
            }
        }

        // 更新 turnCount
        if (turnCount !== undefined) {
            this.game.turnCount = turnCount;
        }

        // 隐藏等待指示器
        this.game.waitingForRemote = false;
        if (this.game.onlineUI) {
            this.game.onlineUI.hideWaitingIndicator();
        }
        const remoteIndicator = document.getElementById('remote-waiting-indicator');
        if (remoteIndicator) remoteIndicator.style.display = 'none';

        // 先展示所有暗将（双将模式），让玩家看到对手身份，再弹出结束画面
        // 方法已改为同步（不播放动画），无需 await
        this.game._revealAllHiddenHeroesBeforeGameOver();

        // 确定游戏模式
        const effectiveGameMode = gameMode || this.game.gameMode;

        // 根据模式调用对应的结算逻辑
        if (effectiveGameMode === 'identity') {
            this._handleOnlineIdentityGameEnd(winner, reason);
        } else if (effectiveGameMode === '2v2') {
            this._handleOnline2v2GameEnd(winner, reason);
        } else {
            // free 模式
            this._handleOnlineFreeGameEnd(winner, reason);
        }

        this.game.log(`游戏结束！${reason || ''}`, 'system');
    }

    _handleOnlineIdentityGameEnd(winningSide, reason) {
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
            winners = this.game.players.filter(p => p.role === 'lord' || p.role === 'loyalist');
            isVictory = !this.game.humanPlayer.isDead && (this.game.humanPlayer.role === 'lord' || this.game.humanPlayer.role === 'loyalist');
        } else if (winningSide === 'rebel') {
            title = '游戏结束';
            message = '🔥 反贼获胜！';
            winners = this.game.players.filter(p => p.role === 'rebel');
            isVictory = !this.game.humanPlayer.isDead && this.game.humanPlayer.role === 'rebel';
        } else if (winningSide === 'traitor') {
            title = '游戏结束';
            const traitorWinner = this.game.players.find(p => p.role === 'traitor' && !p.isDead);
            message = `👑 ${traitorWinner ? traitorWinner.name : '内奸'}获胜！`;
            winners = traitorWinner ? [traitorWinner] : this.game.players.filter(p => p.role === 'traitor');
            isVictory = !this.game.humanPlayer.isDead && this.game.humanPlayer.role === 'traitor';
        } else {
            title = '游戏结束';
            message = reason || `${winningSide} 获胜`;
            isVictory = false;
        }

        this.game.renderGameOverScreen(title, message, isVictory, winners, roleNames);
    }

    _handleOnline2v2GameEnd(winner, reason) {
        let title, message, isVictory = false, winners = [];

        const bluePlayers = this.game.players.filter(p => p.team === 'blue');
        const redPlayers = this.game.players.filter(p => p.team === 'red');

        if (winner === 'blue') {
            title = '游戏结束';
            message = '🏆 蓝队获胜！';
            winners = bluePlayers;
            isVictory = !this.game.humanPlayer.isDead && this.game.humanPlayer.team === 'blue';
        } else if (winner === 'red') {
            title = '游戏结束';
            message = '🏆 红队获胜！';
            winners = redPlayers;
            isVictory = !this.game.humanPlayer.isDead && this.game.humanPlayer.team === 'red';
        } else {
            title = '游戏结束';
            message = reason || `${winner} 获胜`;
            winners = this.game.players.filter(p => !p.isDead);
            isVictory = !this.game.humanPlayer.isDead && winners.some(p => p === this.game.humanPlayer);
        }

        this.game.renderGameOverScreen(title, message, isVictory, winners);
    }

    _handleOnlineFreeGameEnd(winner, reason) {
        let title, message, isVictory = false, winners = [];

        if (winner === 'none' || !winner) {
            title = '平局';
            message = '🤝 所有玩家同归于尽！';
        } else {
            // winner 可能是玩家 id
            const winnerPlayer = this.game.players.find(p => p.id === winner);
            if (winnerPlayer) {
                title = '胜利！';
                message = `👑 ${winnerPlayer.name} 获得胜利！`;
                winners = [winnerPlayer];
                isVictory = winnerPlayer === this.game.humanPlayer;
            } else {
                title = '游戏结束';
                message = reason || '游戏结束';
                winners = this.game.players.filter(p => !p.isDead);
                isVictory = !this.game.humanPlayer.isDead;
            }
        }

        this.game.renderGameOverScreen(title, message, isVictory, winners);
    }

    getWinnerName(winner) {
        const winnerNames = {
            'lord': '主公',
            'loyalist': '忠臣',
            'rebel': '反贼',
            'traitor': '内奸'
        };
        return winnerNames[winner] || winner;
    }

    onGameLog(data) {
        console.log('[Game] Game log:', data);
        if (data.message) {
            if (this.game.syncGameLogFromServer) {
                this.game.syncGameLogFromServer([{
                    timestamp: data.timestamp || Date.now(),
                    message: data.message,
                    type: data.type || 'system',
                    data: data.data || null
                }]);
            } else if (this.game.log) {
                const existingLog = this.game.gameLog?.find(l => l.timestamp === data.timestamp && l.message === data.message);
                if (!existingLog) {
                    this.game.log(data.message, data.type || 'system', data.data || null);
                }
            }
        }
    }

    onLatencyUpdate(data) {
        console.log('[Game] Latency:', data.latency);
    }

    showCardSelectDialog(options) {
        const { responseType, title, message, availableCards, onSelect, onCancel, timeout, showCardsFaceUp, hideCancel } = options;

        this.closeCardSelectDialog();

        this._currentCardSelectDialog = {
            onSelect,
            onCancel,
            responseType
        };

        if (this.game.networkAdapter && this.game.networkAdapter.setCurrentResponseType) {
            this.game.networkAdapter.setCurrentResponseType(responseType);
        }

        this.game.showTip(message || `请选择一张卡牌`, 'info');

        const selectCard = (card, isFromTarget = false) => {
            if (this._cardSelectTimer) {
                clearInterval(this._cardSelectTimer);
                this._cardSelectTimer = null;
            }
            if (this._currentCardSelectDialog && this._currentCardSelectDialog.onSelect) {
                this._currentCardSelectDialog.onSelect(card.id || card.cardId);
                this._currentCardSelectDialog = null;
                this.closeCardSelectDialog();
            }
        };



        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('card-select-dialog');
        const titleEl = document.getElementById('card-select-title');
        const messageEl = document.getElementById('card-select-message');
        const cardsContainer = document.getElementById('card-select-cards');
        const confirmBtn = document.getElementById('card-select-confirm');
        const cancelBtn = document.getElementById('card-select-cancel');

        if (!dialog || !titleEl || !messageEl || !cardsContainer || !confirmBtn || !cancelBtn) {
            console.warn('[NetworkGameMixin] card-select-dialog elements missing, recreating...');
            this.game._ensureCardSelectDialogExists();
            return this.showCardSelectDialog(options);
        }

        titleEl.textContent = title || '选择卡牌';
        messageEl.textContent = message || '';

        cardsContainer.innerHTML = '';

        // 按钮显隐控制：showCardSelectDialog 为点击即确认模式（点卡牌直接选中并关闭）
        // confirm 按钮在所有场景下均不使用（无 onclick 绑定），统一隐藏避免误导
        // cancel 按钮仅在 hideCancel=true 时隐藏（如反间不可取消）
        confirmBtn.style.display = 'none';
        cancelBtn.style.display = hideCancel ? 'none' : '';

        if (this._cardSelectTimer) {
            clearInterval(this._cardSelectTimer);
            this._cardSelectTimer = null;
        }

        let timerEl = document.getElementById('card-select-timer');
        if (timeout && !this.game.networkAdapter?.getActiveInteractionId?.('response')) {
            if (!timerEl) {
                timerEl = document.createElement('div');
                timerEl.id = 'card-select-timer';
                timerEl.style.cssText = 'text-align:center;font-size:14px;color:#ffd700;margin-bottom:8px;';
                titleEl.parentNode.insertBefore(timerEl, titleEl.nextSibling);
            }
            timerEl.style.display = '';
            let timeLeft = timeout;
            timerEl.textContent = `剩余时间: ${timeLeft}秒`;
            timerEl.classList.remove('urgent');
            this._cardSelectTimer = setInterval(() => {
                timeLeft--;
                timerEl.textContent = `剩余时间: ${timeLeft}秒`;
                if (timeLeft <= 5) {
                    timerEl.classList.add('urgent');
                    timerEl.style.color = '#ff4444';
                }
                if (timeLeft <= 0) {
                    clearInterval(this._cardSelectTimer);
                    this._cardSelectTimer = null;
                    if (this._currentCardSelectDialog && this._currentCardSelectDialog.onCancel) {
                        this._currentCardSelectDialog.onCancel();
                    }
                    this._currentCardSelectDialog = null;
                    this.closeCardSelectDialog();
                }
            }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000);
        } else if (timerEl) {
            timerEl.style.display = 'none';
        }

        const zoneLabels = {
            'hand': '手牌',
            'equip': '装备',
            'judge': '判定'
        };

        availableCards.forEach(cardInfo => {
            const card = cardInfo.card || cardInfo;
            const cardEl = document.createElement('div');
            const isHandCard = cardInfo.zone === 'hand';

            let typeClass = '';
            cardEl.className = `response-card-option`;

            if (isHandCard && !showCardsFaceUp) {
                cardEl.innerHTML = this.game.renderCardBack ? this.game.renderCardBack() : '<div class="card-back-image"></div>';
                const zoneLabel = document.createElement('div');
                zoneLabel.style.cssText = 'position:absolute;bottom:2px;left:50%;transform:translateX(-50%);font-size:9px;color:#d4a843;background:rgba(0,0,0,0.6);padding:1px 4px;border-radius:2px;white-space:nowrap;';
                zoneLabel.textContent = '手牌';
                cardEl.style.position = 'relative';
                cardEl.appendChild(zoneLabel);
            } else if (this.game.renderCardFront) {
                cardEl.innerHTML = this.game.renderCardFront(card);
            } else {
                const suitColor = card.suit?.color === 'red' ? '#e74c3c' : '#2c3e50';
                cardEl.innerHTML = `<div style="font-size: 14px; color: ${suitColor};">${card.suit?.name || ''} ${card.rank || ''}</div><div style="font-size: 12px; color: #333;">${card.name || card.key || ''}</div><div style="font-size: 8px; color: #888; margin-top: 2px;">${zoneLabels[cardInfo.zone] || cardInfo.zone || ''}</div>`;
            }

            cardEl.onclick = () => {
                cardsContainer.querySelectorAll('.response-card-option').forEach(el => {
                    el.classList.remove('selected');
                });
                cardEl.classList.add('selected');
                selectCard(card, cardInfo.zone === 'hand');
            };

            cardsContainer.appendChild(cardEl);
        });

        cancelBtn.onclick = () => {
            if (this._cardSelectTimer) {
                clearInterval(this._cardSelectTimer);
                this._cardSelectTimer = null;
            }
            if (this._currentCardSelectDialog && this._currentCardSelectDialog.onCancel) {
                this._currentCardSelectDialog.onCancel();
            }
            this._currentCardSelectDialog = null;
            this.closeCardSelectDialog();
        };

        overlay.classList.remove('hidden');
        overlay.style.display = '';
        dialog.classList.remove('hidden');
        dialog.style.display = '';

        this._cardSelectDialog = dialog;
    }

    showYesNoDialog(options) {
        const { responseType, title, message, onYes, onNo, timeout, yesText, noText } = options;

        this.closeYesNoDialog();

        this._currentYesNoDialog = {
            onYes,
            onNo,
            responseType
        };

        if (this.game.networkAdapter && this.game.networkAdapter.setCurrentResponseType) {
            this.game.networkAdapter.setCurrentResponseType(responseType);
        }

        this.game.showTip(message || '', 'info');

        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('response-dialog');
        const titleEl = dialog?.querySelector('.response-title');
        const messageEl = document.getElementById('response-message');
        const cardsEl = document.getElementById('response-cards');
        const confirmBtn = document.getElementById('response-confirm');
        const cancelBtn = document.getElementById('response-cancel');
        const timerEl = document.getElementById('response-timer');

        if (!dialog || !messageEl || !confirmBtn || !cancelBtn) {
            console.warn('[NetworkGameMixin] response-dialog elements missing, recreating...');
            if (this.game._ensureResponseDialogExists) {
                this.game._ensureResponseDialogExists();
            }
            return this.showYesNoDialog(options);
        }

        if (titleEl) {
            titleEl.textContent = title || '确认';
        }
        messageEl.innerHTML = this.game._formatResponseMessage(message || '');
        cardsEl.innerHTML = '';
        cardsEl.style.display = 'none';

        confirmBtn.textContent = yesText || '是';
        cancelBtn.textContent = noText || '否';

        if (this._yesNoTimer) {
            clearInterval(this._yesNoTimer);
            this._yesNoTimer = null;
        }

        // 倒计时显示（2026-12-08 修复）：原条件在联机交互模式下恒为 false（getActiveInteractionId
        // 总是有值），导致响应弹窗从不显示剩余时间，玩家不知道操作有 30 秒时限（观星等询问
        // 超时后被静默自动 pass）。现在只要给了 timeout 就显示本地倒计时；到时触发 onNo
        // 与服务端超时代答行为一致（同为 pass），无竞态副作用。
        if (timerEl && timeout) {
            timerEl.style.display = '';
            let timeLeft = timeout;
            timerEl.textContent = `剩余时间: ${timeLeft}秒`;
            timerEl.classList.remove('urgent');
            this._yesNoTimer = setInterval(() => {
                timeLeft--;
                timerEl.textContent = `剩余时间: ${timeLeft}秒`;
                if (timeLeft <= 5) {
                    timerEl.classList.add('urgent');
                }
                if (timeLeft <= 0) {
                    clearInterval(this._yesNoTimer);
                    this._yesNoTimer = null;
                    if (this._currentYesNoDialog && this._currentYesNoDialog.onNo) {
                        this._currentYesNoDialog.onNo();
                    }
                    this._currentYesNoDialog = null;
                    this.closeYesNoDialog();
                }
            }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000);
        } else if (timerEl) {
            timerEl.style.display = 'none';
        }

        confirmBtn.onclick = () => {
            if (this._yesNoTimer) {
                clearInterval(this._yesNoTimer);
                this._yesNoTimer = null;
            }
            if (this._currentYesNoDialog && this._currentYesNoDialog.onYes) {
                this._currentYesNoDialog.onYes();
            }
            this._currentYesNoDialog = null;
            this.closeYesNoDialog();
        };

        cancelBtn.onclick = () => {
            if (this._yesNoTimer) {
                clearInterval(this._yesNoTimer);
                this._yesNoTimer = null;
            }
            if (this._currentYesNoDialog && this._currentYesNoDialog.onNo) {
                this._currentYesNoDialog.onNo();
            }
            this._currentYesNoDialog = null;
            this.closeYesNoDialog();
        };

        overlay.classList.remove('hidden');
        overlay.style.display = '';
        dialog.classList.remove('hidden');
        dialog.style.display = '';

        this._yesNoDialog = dialog;
    }

    closeCardSelectDialog() {
        if (this._cardSelectTimer) {
            clearInterval(this._cardSelectTimer);
            this._cardSelectTimer = null;
        }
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

        this._cardSelectDialog = null;
        // 同时清理 Game.js 的卡牌选择状态（因 mixin 覆盖了 Game.js 的同名方法）
        this.game.cardSelectCallback = null;
        this.game.cardSelectSelectedCard = null;
        this.game.multiCardSelectCallback = null;
        this.game.multiCardSelectSelectedCards = [];
        this.game.suitSelectCallback = null;
        this.game.selectedSuit = null;
    }

    closeYesNoDialog() {
        if (this._yesNoTimer) {
            clearInterval(this._yesNoTimer);
            this._yesNoTimer = null;
        }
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

        this._yesNoDialog = null;
        this._currentYesNoDialog = null;
        // 同时清理 Game.js 的响应弹窗状态（因 mixin 覆盖了 Game.js 的同名方法）
        // closeResponseDialog 会处理 responseTimer/responseCallback 等状态
        if (this.game.responseDialog) {
            this.game.responseDialog.closeResponseDialog();
        }
    }

    showWuguSelectDialog(options) {
        const { revealedCards, cardOwners, onSelect, onCancel } = options;
        if (this._wuguSelectTimer) {
            clearInterval(this._wuguSelectTimer);
            this._wuguSelectTimer = null;
        }
        this.game.showCardDisplay({
            cards: revealedCards || [],
            title: '五谷丰登',
            cardOwners: cardOwners || {},
            isMyTurn: true,
            onCardSelect: (card) => {},
            onConfirm: (card) => {
                if (this._wuguSelectTimer) {
                    clearInterval(this._wuguSelectTimer);
                    this._wuguSelectTimer = null;
                }
                if (onSelect) onSelect(card.id);
            },
            mode: 'select'
        });
    }

    closeWuguSelectDialog() {
        if (this._wuguSelectTimer) {
            clearInterval(this._wuguSelectTimer);
            this._wuguSelectTimer = null;
        }
        this.game.closeCardDisplay();
    }

    async handleRemoteWuguSelected(data) {
        console.log('[Game] Remote wugu selected:', data);
        const { playerId, cardId, card, remainingCards, cardOwners, autoAssigned } = data;

        const player = this.game.players.find(p => p && p.id === playerId);
        if (player && card) {
            if (autoAssigned) {
                this.game.log(`${player.name} 超时未选择，自动获得【${card.name}】`, 'system');
            } else {
                this.game.log(`${player.name} 选择了【${card.name}】`, 'system');
            }

            if (this.game.animateCardFly) {
                const playerEl = this.game.getPlayerElement(player);
                if (playerEl) {
                    await this.game.animateCardFly(card, null, playerEl, 800);
                }
            }
        }

        if (cardOwners) {
            this.game.updateCardDisplay({
                cardOwners,
                autoAssignedPlayerId: autoAssigned ? playerId : null,
                statusMessage: player && card ? `${player.name} ${autoAssigned ? '超时自动获得' : '选择了'} 【${card.name}】` : null
            });
        }

        this.game.updateUI();
    }

    handleRemoteWuguReveal(data) {
        console.log('[Game] Remote wugu reveal:', data);
        const { cards, selectingOrder } = data;
        if (cards && cards.length > 0) {
            this.game.log(`【五谷丰登】展示了 ${cards.length} 张牌`, 'card');
            this.game.showCardDisplay({
                cards,
                title: '五谷丰登',
                cardOwners: {},
                currentPlayerId: selectingOrder && selectingOrder.length > 0 ? selectingOrder[0] : null,
                isMyTurn: false,
                mode: 'select'
            });
        }
        this.game.updateUI();
    }

    handleRemoteWuguSelecting(data) {
        console.log('[Game] Remote wugu selecting:', data);
        const { playerId, cardOwners } = data;
        const player = this.game.players.find(p => p && p.id === playerId);
        this.game.updateCardDisplay({
            cardOwners: cardOwners || {},
            currentPlayerId: playerId,
            isMyTurn: false,
            statusMessage: player ? `等待 ${player.name} 选择...` : '等待其他玩家选择...'
        });
        this.game.updateUI();
    }

    handleRemoteWuguComplete(data) {
        console.log('[Game] Remote wugu complete:', data);
        if (this._wuguSelectTimer) {
            clearInterval(this._wuguSelectTimer);
            this._wuguSelectTimer = null;
        }
        this.game.closeCardDisplay();
        this.game.updateUI();
    }
}

window.NetworkGameMixin = NetworkGameMixin;