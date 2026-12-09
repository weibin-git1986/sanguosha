/**
 * I-1 修复：集中管理 engine.on 路由。
 * 之前 50 个事件全部手写在 server/src/index.js 第 117-491 行，难统一管理。
 * 本类把 50 个 handler 抽成方法，对外只暴露 registerAll(engine)。
 *
 * 设计模式：每种事件对应一个 handler 方法，handler 通过 ctx 访问 io/roomId/engine/roomManager 等依赖。
 */
export class GameEventRouter {
    constructor(ctx) {
        this.ctx = ctx;
        // ctx 字段：
        //   - io: Socket.IO server
        //   - roomId: 当前房间 id
        //   - engine: GameEngine 实例
        //   - roomManager: RoomManager 实例
        //   - aiTurnRunning: Set<roomId>（避免并发 AI）
        //   - gameEngines/aiGameRunners/aiBrains: Map
        //   - runAITurnsForRoom: (roomId) => Promise<void>
        //   - broadcastToRoom: (eventName, data, targetPlayerId?) => void
        // 第 28 批 P3.8（2026-06-14）：删除 skillExecutors Map 引用（SkillExecutor.js 已删除）
    }

    /**
     * 注册所有 engine.on 路由
     */
    registerAll(engine) {
        // SIMPLE_BROADCAST_EVENTS：纯转发（console.log 都不需要的高频事件）
        const SIMPLE_BROADCAST_EVENTS = [
            'card_discarded', 'damage_dealt', 'heal_applied', 'player_died',
            'player_revived', 'judgment_result', 'jink_used', 'dodge_result',
            'card_used', 'phase_event', 'hp_changed', 'range_changed',
            'log_message', 'equipment_changed', 'judge_added', 'judge_resolved'
        ];
        for (const eventName of SIMPLE_BROADCAST_EVENTS) {
            engine.on(eventName, (data) => this._simpleBroadcast(eventName, data));
        }

        // 复杂事件映射（事件名 → handler 方法名）
        const handlers = {
            'hero_select_start': this.onHeroSelectStart,
            'hero_selected': this.onHeroSelected,
            'hero_select_complete': this.onHeroSelectComplete,
            'reveal_hero_prompt': this.onRevealHeroPrompt,
            'hero_revealed': this.onHeroRevealed,
            'teams_assigned': this.onTeamsAssigned,
            'turn_start': this.onTurnStart,
            'phase_change': this.onPhaseChange,
            'turn_end': this.onTurnEnd,
            'card_played': this.onCardPlayed,
            'card_played_from_hand': this.onCardPlayedFromHand,
            'card_draw': this.onCardDraw,
            'card_use': this.onCardUse,
            'card_shown': this.onCardShown,
            'response_required': this.onResponseRequired,
            'player_response': this.onPlayerResponse,
            'sha_dodged': this.onShaDodged,
            'discard_required': this.onDiscardRequired,
            'skill_activated': this.onSkillActivated,
            'equip_effect': this.onEquipEffect,
            'cards_discarded': this.onCardsDiscarded,
            'card_stolen': this.onCardStolen,
            'card_removed': this.onCardRemoved,
            'damage': this.onDamage,
            'player_death': this.onPlayerDeath,
            'heal': this.onHeal,
            'game_log': this.onGameLog,
            'game_end': this.onGameEnd,
            'player_disconnected': this.onPlayerDisconnected,
            'player_saved': this.onPlayerSaved,
            'player_reconnected': this.onPlayerReconnected,
            'judge_start': this.onJudgeStart,
            'judge_result': this.onJudgeResult,
            'player_dying': this.onPlayerDying,
            'equip_change': this.onEquipChange,
            'chain_bind': this.onChainBind,
            'chain_unbind': this.onChainUnbind,
            'lose_hp': this.onLoseHp,
            'chain_change': this.onChainChange,
            'wugu_cards': this.onWuguCards,
            'wugu_reveal': this.onWuguReveal,
            'wugu_selecting': this.onWuguSelecting,
            'wugu_selected': this.onWuguSelected,
            'wugu_complete': this.onWuguComplete,
            'judge_retouch': this.onJudgeRetouch,
            'player_flip': this.onPlayerFlip,
            'timing': this.onTiming,
            'response_countdown': this.onResponseCountdown,
            'response_timeout': this.onResponseTimeout,
            'option_selected': this.onOptionSelected,
            'target_selected': this.onTargetSelected,
            'card_transfer': this.onCardTransfer,
            'card_given_from_hand': this.onCardGivenFromHand,
            'fanjian_suit_selected': this.onFanjianSuitSelected,
            'fanjian_card_reveal': this.onFanjianCardReveal,
            'guanxing_cards': this.onGuanxingCards,
            'tianyi_win': this.onTianyiWin,
            'tianyi_lose': this.onTianyiLose,
            'pindian_start': this.onPindianStart,
            'pindian_cards_selected': this.onPindianCardsSelected,
            'pindian_result': this.onPindianResult
        };
        for (const [eventName, handler] of Object.entries(handlers)) {
            engine.on(eventName, (data) => handler.call(this, data));
        }
    }

    // ============================================================
    // 简单广播（无 console.log 的纯转发）
    // ============================================================
    _simpleBroadcast(eventName, data) {
        this.ctx.io.to(this.ctx.roomId).emit(eventName, data);
    }

    // ============================================================
    // 复杂 handler（保留原 server/src/index.js 的所有逻辑）
    // ============================================================
    onHeroSelectStart(data) {
        this.ctx.io.to(this.ctx.roomId).emit('hero_select_start', data);
        console.log(`[GameEngine] Hero select started in room ${this.ctx.roomId}`);
    }

    onHeroSelected(data) {
        this.ctx.io.to(this.ctx.roomId).emit('hero_selected', data);
        console.log(`[GameEngine] Hero selected by ${data.playerId}: ${data.heroKey}`);
    }

    onHeroSelectComplete(data) {
        console.log(`[GameEngine] hero_select_complete event received, broadcasting to room ${this.ctx.roomId}`);
        const room = this.ctx.roomManager.getRoom(this.ctx.roomId);
        if (room && this.ctx.engine.isDualHeroMode && this.ctx.engine.dualHeroSubMode === 'an') {
            const players = room.getPlayers();
            for (const player of players) {
                const viewerPlayers = data.players.map(p => {
                    const pCopy = { ...p };
                    if (p.id !== player.id) {
                        if (pCopy.heroKey) pCopy.heroKey = null;
                        if (pCopy.heroKeys) pCopy.heroKeys = [];
                        if (pCopy.heroes) {
                            pCopy.heroes = pCopy.heroes.map(h => ({
                                ...h,
                                key: h.status === 'revealed' ? h.key : null
                            }));
                        }
                        if (pCopy.heroStatuses) {
                            pCopy.heroStatuses = pCopy.heroStatuses.map(s => ({
                                ...s,
                                key: s.status === 'revealed' ? s.key : null
                            }));
                        }
                    }
                    return pCopy;
                });
                this.ctx.io.to(player.id).emit('hero_select_complete', {
                    ...data,
                    players: viewerPlayers,
                    gameState: this.ctx.engine.getGameState(player.id)
                });
            }
        } else {
            // 多玩家信息隐藏：逐玩家下发各自的 gameState（手牌只给自己看）
            // broadcastToRoom 会用 getGameState(player.id) 覆盖 data.gameState
            this.ctx.broadcastToRoom('hero_select_complete', data);
        }
        console.log(`[GameEngine] Hero select completed in room ${this.ctx.roomId}`);
    }

    onRevealHeroPrompt(data) {
        const targetSocket = data.playerId;
        const interaction = this.ctx.engine.registerInteraction?.({
            playerId: data.playerId,
            kind: 'reveal_hero',
            responseType: 'reveal_hero'
        });
        const payload = interaction ? { ...data, ...interaction, responseType: 'reveal_hero' } : data;
        this.ctx.io.to(targetSocket).emit('reveal_hero_prompt', payload);
        console.log(`[GameEngine] Reveal hero prompt sent to player ${data.playerId}`);
    }

    onHeroRevealed(data) {
        const room = this.ctx.roomManager.getRoom(this.ctx.roomId);
        if (!room) {
            this.ctx.io.to(this.ctx.roomId).emit('hero_revealed', data);
            return;
        }
        const players = room.getPlayers();
        for (const player of players) {
            const viewerState = this.ctx.engine.getGameState(player.id);
            this.ctx.io.to(player.id).emit('hero_revealed', {
                ...data,
                gameState: viewerState
            });
        }
        console.log(`[GameEngine] Hero revealed: player=${data.playerId}, hero=${data.heroName}, slot=${data.slot}`);
    }

    onTeamsAssigned(data) {
        this.ctx.io.to(this.ctx.roomId).emit('teams_assigned', data);
        console.log(`[GameEngine] Teams assigned in room ${this.ctx.roomId}`);
    }

    onTurnStart(data) {
        console.log(`[GameEngine] turn_start event: player ${data.playerId}, phase: ${data.phase}`);
        this.ctx.broadcastToRoom('turn_start', {
            playerId: data.playerId,
            phase: data.phase,
            turnCount: data.turnCount
        });
        // Check if current player is AI and run AI turn
        setTimeout(() => {
            const currentPlayer = this.ctx.engine.getCurrentPlayer();
            if (currentPlayer && currentPlayer.isAI) {
                console.log(`[AIBrain] AI player ${currentPlayer.name} turn detected, running AI turn`);
                this.ctx.runAITurnsForRoom(this.ctx.roomId);
            }
        }, this.ctx.engine.fastMode ? 0 : 1500);
    }

    onPhaseChange(data) {
        console.log(`[GameEngine] phase_change: ${data.phase}`);
        this.ctx.broadcastToRoom('phase_change', {
            playerId: data.playerId,
            phase: data.phase
        });
    }

    onTurnEnd(data) {
        console.log(`[GameEngine] turn_end event`);
        this.ctx.broadcastToRoom('turn_end', {
            playerId: data.playerId,
            turnCount: data.turnCount
        });
    }

    onCardPlayed(data) {
        console.log(`[GameEngine] card_played: ${data.card?.name || data.card?.key} by ${data.playerId}`);
        this.ctx.broadcastToRoom('card_played', data);
    }

    onCardPlayedFromHand(data) {
        console.log(`[GameEngine] card_played_from_hand: ${data.card?.name || data.card?.key} by ${data.playerId}`);
        this.ctx.broadcastToRoom('card_played', data);
    }

    onCardDraw(data) {
        console.log(`[GameEngine] card_draw: player=${data.playerId}, count=${data.cardCount}`);
        // 多玩家信息隐藏：摸到的具体牌只发给摸牌者本人，其他玩家仅收到数量
        if (!data || !data.playerId || !Array.isArray(data.cards) || data.cards.length === 0) {
            this.ctx.broadcastToRoom('card_draw', data);
            return;
        }
        const { cards, ...publicData } = data;
        this.ctx.broadcastToRoom('card_draw', publicData, null, data.playerId);
        this.ctx.broadcastToRoom('card_draw', data, data.playerId);
    }

    onCardUse(data) {
        console.log(`[GameEngine] card_use: ${data.card?.name || data.cardName} by ${data.playerId}`);
        this.ctx.broadcastToRoom('card_used', data);
    }

    onCardShown(data) {
        console.log(`[GameEngine] card_shown: player=${data.playerId}, target=${data.targetId}, suit=${data.suit}`);
        this.ctx.broadcastToRoom('card_shown', data);
    }

    onResponseRequired(data) {
        console.log(`[GameEngine] response_required: type=${data.responseType || data.requestType}, player=${data.playerId}`);
        // 先清理同玩家同类型滞留的 'emitted' 僵尸交互（见 GameEngine.purgeStaleEmittedInteractions），
        // 否则 waitForResponse 会认领最旧僵尸并等它 Ready 超时，新询问反被滞留，级联代答
        if (data.responseType && data.playerId !== undefined && this.ctx.engine.purgeStaleEmittedInteractions) {
            this.ctx.engine.purgeStaleEmittedInteractions(data.playerId, 'response', data.responseType);
        }
        // play_phase 等持续阶段通知没有对应的 waitForResponse，不能注册一次性交互。
        const interaction = data.responseType && this.ctx.engine.registerInteraction?.({
            playerId: data.playerId,
            kind: 'response',
            responseType: data.responseType
        });
        const payload = interaction ? { ...data, ...interaction } : data;
        this.ctx.broadcastToRoom('response_required', payload, data.playerId);
    }

    onPlayerResponse(data) {
        console.log(`[GameEngine] player_response: player=${data.playerId}, type=${data.responseType}`);
        this.ctx.broadcastToRoom('player_response', data);
    }

    onShaDodged(data) {
        console.log(`[GameEngine] sha_dodged: attacker=${data.attackerId}, target=${data.targetId}`);
        this.ctx.broadcastToRoom('sha_dodged', data);
    }

    onDiscardRequired(data) {
        console.log(`[GameEngine] discard_required: player=${data.playerId}`);
        const interaction = this.ctx.engine.registerInteraction?.({
            playerId: data.playerId,
            kind: 'discard',
            responseType: 'discard'
        });
        const payload = interaction ? { ...data, ...interaction, responseType: 'discard' } : data;
        this.ctx.broadcastToRoom('discard_required', payload, data.playerId);
    }

    onSkillActivated(data) {
        if (data.skill && !data.skillId) {
            data.skillId = data.skill;
        }
        console.log(`[GameEngine] skill_activated: player=${data.playerId}, skillId=${data.skillId}`);
        this.ctx.broadcastToRoom('skill_activated', data);
    }

    onEquipEffect(data) {
        console.log(`[GameEngine] equip_effect: player=${data.playerId}, equip=${data.equip}`);
        this.ctx.broadcastToRoom('equip_effect', data);
    }

    onCardsDiscarded(data) {
        console.log(`[GameEngine] cards_discarded: player=${data.playerId}`);
        this.ctx.broadcastToRoom('cards_discarded', data);
    }

    onCardStolen(data) {
        console.log(`[GameEngine] card_stolen: source=${data.sourceId}, target=${data.targetId}, card=${data.cardId}`);
        this.ctx.broadcastToRoom('card_stolen', data);
    }

    onCardRemoved(data) {
        console.log(`[GameEngine] card_removed: target=${data.targetId}, card=${data.cardId}, zone=${data.zone}`);
        this.ctx.broadcastToRoom('card_removed', data);
    }

    onDamage(data) {
        console.log(`[GameEngine] damage: player=${data.playerId || data.targetId}, amount=${data.damage || data.amount}`);
        this.ctx.broadcastToRoom('player_damaged', data);
    }

    onPlayerDeath(data) {
        console.log(`[GameEngine] player_death: ${data.playerId}`);
        this.ctx.broadcastToRoom('player_death', data);
    }

    onHeal(data) {
        console.log(`[GameEngine] heal: player=${data.playerId || data.targetId}`);
        this.ctx.broadcastToRoom('heal', data);
    }

    onGameLog(data) {
        this.ctx.io.to(this.ctx.roomId).emit('game_log', data);
    }

    onGameEnd(data) {
        console.log('[GameEngine] game_end:', data.reason || 'game over');
        this.ctx.broadcastToRoom('game_end', data);
        // I-7 修复：立即清理 aiTurnRunning，避免新 game 撞上旧 roomId 的 AI 状态
        this.ctx.aiTurnRunning.delete(this.ctx.roomId);
        setTimeout(() => {
            // 关键：清理 EventEmitter 上的所有监听器，避免内存泄漏
            this.ctx.engine.removeAllListeners();
            this.ctx.gameEngines.delete(this.ctx.roomId);
            this.ctx.aiGameRunners.delete(this.ctx.roomId);
            // 第 28 批 P3.8（2026-06-14）：删除 skillExecutors.delete 调用（SkillExecutor.js 已删除）
            this.ctx.aiBrains.delete(this.ctx.roomId);
            // M-7 修复：roomManager.removeRoom 之前广播 room_closed
            this.ctx.io.to(this.ctx.roomId).emit('room_closed', { roomId: this.ctx.roomId, reason: 'game_ended_cleanup' });
            this.ctx.roomManager.removeRoom(this.ctx.roomId);
            console.log(`[Server] Cleaned up game engine and room for room ${this.ctx.roomId}`);
        }, this.ctx.engine.fastMode ? 0 : 5000);
    }

    onPlayerDisconnected(data) {
        console.log(`[GameEngine] player_disconnected: ${data.playerId}, aiTakeover: ${data.aiTakeover}`);
        this.ctx.broadcastToRoom('player_disconnected', data);
    }

    onPlayerSaved(data) {
        console.log(`[GameEngine] player_saved: ${data.playerId}`);
        this.ctx.broadcastToRoom('player_saved', data);
    }

    onPlayerReconnected(data) {
        console.log(`[GameEngine] player_reconnected: ${data.playerId}`);
        this.ctx.broadcastToRoom('player_reconnected', data);
    }

    onJudgeStart(data) {
        const rc = data.resultCard;
        console.log(`[GameEngine] judge_start: player=${data.playerId}, effect=${data.judgeEffectName}, resultCard=${rc ? rc.suit + rc.rank + rc.name : 'null'}`);
        this.ctx.broadcastToRoom('judge_start', data);
    }

    onJudgeResult(data) {
        const rc = data.resultCard;
        console.log(`[GameEngine] judge_result: player=${data.playerId}, effect=${data.judgeEffectName}, resultCard=${rc ? rc.suit + rc.rank + rc.name : 'null'}, effective=${data.effective}`);
        this.ctx.broadcastToRoom('judge_result', data);
    }

    onPlayerDying(data) {
        console.log(`[GameEngine] player_dying: ${data.playerId}`);
        this.ctx.broadcastToRoom('player_dying', data);
    }

    onEquipChange(data) {
        console.log(`[GameEngine] equip_change: player=${data.playerId}`);
        this.ctx.broadcastToRoom('equip_change', data);
    }

    onChainBind(data) {
        console.log(`[GameEngine] chain_bind: player=${data.playerId}`);
        this.ctx.broadcastToRoom('chain_bind', data);
    }

    onChainUnbind(data) {
        console.log(`[GameEngine] chain_unbind: player=${data.playerId}`);
        this.ctx.broadcastToRoom('chain_unbind', data);
    }

    onLoseHp(data) {
        console.log(`[GameEngine] lose_hp: player=${data.playerId}, amount=${data.amount}`);
        this.ctx.broadcastToRoom('lose_hp', data);
    }

    onChainChange(data) {
        console.log(`[GameEngine] chain_change: player=${data.playerId}, chained=${data.chained}`);
        // 修复（2026-11-21）：原实现把 chain_change 重新合成为 chain_bind/chain_unbind 广播，
        //   而 ChainStateSystem 已经单独 emit 过 chain_bind/chain_unbind，导致同一名玩家横置时
        //   客户端连续收到两条 chain_bind，横置动画（⛓）重复播放两次。
        //   修复：仅广播 chain_change 本身（旧事件名保留兼容），横置/重置动画统一由
        //   chain_bind/chain_unbind 事件驱动（入口唯一）。
        this.ctx.broadcastToRoom('chain_change', {
            playerId: data.playerId,
            chained: data.chained
        });
    }

    onWuguCards(data) {
        console.log(`[GameEngine] wugu_cards: count=${data.cards?.length}`);
        this.ctx.broadcastToRoom('wugu_cards', data);
    }

    onWuguReveal(data) {
        console.log(`[GameEngine] wugu_reveal: count=${data.cards?.length}`);
        this.ctx.broadcastToRoom('wugu_reveal', data);
    }

    onWuguSelecting(data) {
        console.log(`[GameEngine] wugu_selecting: player=${data.playerId}`);
        this.ctx.broadcastToRoom('wugu_selecting', data);
    }

    onWuguSelected(data) {
        console.log(`[GameEngine] wugu_selected: player=${data.playerId}`);
        this.ctx.broadcastToRoom('wugu_selected', data);
    }

    onWuguComplete(data) {
        console.log(`[GameEngine] wugu_complete`);
        this.ctx.broadcastToRoom('wugu_complete', data);
    }

    onJudgeRetouch(data) {
        console.log(`[GameEngine] judge_retouch: player=${data.playerId}`);
        this.ctx.broadcastToRoom('judge_retouch', data);
    }

    onPlayerFlip(data) {
        console.log(`[GameEngine] player_flip: player=${data.playerId}, flipped=${data.flipped}`);
        this.ctx.broadcastToRoom('player_flip', data);
    }

    onTiming(data) {
        console.log(`[GameEngine] timing: ${data.timing}, player=${data.playerId}`);
        this.ctx.broadcastToRoom('timing', data);
    }

    onResponseCountdown(data) {
        this.ctx.broadcastToRoom('response_countdown', data);
    }

    onResponseTimeout(data) {
        console.log(`[GameEngine] response_timeout: player=${data.playerId}, type=${data.responseType}`);
        this.ctx.broadcastToRoom('response_timeout', data);
    }

    onOptionSelected(data) {
        this.ctx.broadcastToRoom('option_selected', data);
    }

    onTargetSelected(data) {
        this.ctx.broadcastToRoom('target_selected', data);
    }

    onCardTransfer(data) {
        this.ctx.broadcastToRoom('card_transfer', data);
    }

    onCardGivenFromHand(data) {
        console.log(`[GameEngine] card_given_from_hand: from=${data.fromId}, to=${data.toId}, reason=${data.reason}`);
        this.ctx.broadcastToRoom('card_transfer', {
            fromId: data.fromId,
            toId: data.toId,
            cards: [data.card],
            reason: data.reason,
            timestamp: data.timestamp
        });
    }

    onFanjianSuitSelected(data) {
        console.log(`[GameEngine] fanjian_suit_selected: player=${data.playerId}, target=${data.targetId}, suit=${data.suit}`);
        this.ctx.broadcastToRoom('fanjian_suit_selected', data);
    }

    onFanjianCardReveal(data) {
        console.log(`[GameEngine] fanjian_card_reveal: player=${data.playerId}, target=${data.targetId}`);
        this.ctx.broadcastToRoom('fanjian_card_reveal', data);
    }

    onGuanxingCards(data) {
        console.log(`[GameEngine] guanxing_cards: player=${data.playerId}, count=${data.cards?.length}`);
        this.ctx.broadcastToRoom('guanxing_cards', data, data.playerId);
    }

    onTianyiWin(data) {
        this.ctx.broadcastToRoom('tianyi_win', data);
    }

    onTianyiLose(data) {
        this.ctx.broadcastToRoom('tianyi_lose', data);
    }

    onPindianStart(data) {
        console.log(`[GameEngine] pindian_start: initiator=${data.initiatorId}, target=${data.targetId}`);
        this.ctx.broadcastToRoom('pindian_start', data);
    }

    onPindianCardsSelected(data) {
        console.log(`[GameEngine] pindian_cards_selected: initiator=${data.initiatorId}, target=${data.targetId}`);
        this.ctx.broadcastToRoom('pindian_cards_selected', data);
    }

    onPindianResult(data) {
        console.log(`[GameEngine] pindian_result: winner=${data.winnerId}, isTie=${data.isTie}`);
        this.ctx.broadcastToRoom('pindian_result', data);
    }
}
