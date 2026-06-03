import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import path from 'path';
import { fileURLToPath } from 'url';
import { HERO_DATABASE } from './config/heroes.js';
import { RoomManager } from './services/RoomManager.js';
import { GameEngine } from './services/GameEngine.js';
import { SkillExecutor, SkillEffectHandler } from './services/SkillExecutor.js';
import { AIBrain, AIGameRunner } from './services/AIBrain.js';
import { RoomHandler } from './handlers/RoomHandler.js';
import { AuthHandler, RateLimiter } from './handlers/AuthHandler.js';

const TOTAL_HEROES = Object.keys(HERO_DATABASE).length;

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const app = express();
app.use(cors());
app.use(express.json());

// 提供静态文件服务
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicPath = path.resolve(__dirname, '../../');
app.use(express.static(publicPath));

// 处理根路径请求
app.get('/', (req, res) => {
  res.sendFile(path.resolve(publicPath, 'index.html'));
});

const httpServer = createServer(app);

const CORS_ORIGIN = process.env.CORS_ORIGIN || (process.env.NODE_ENV === 'production' ? undefined : '*');
if (process.env.NODE_ENV === 'production' && !process.env.CORS_ORIGIN) {
  console.warn('[安全警告] 生产环境中未设置 CORS_ORIGIN，跨域请求将被拒绝。请设置 CORS_ORIGIN=http://your-domain.com');
}

const io = new Server(httpServer, {
  cors: {
    origin: CORS_ORIGIN,
    methods: ['GET', 'POST']
  },
  pingTimeout: 60000,
  pingInterval: 25000
});

const roomManager = new RoomManager();
const gameEngines = new Map();
const skillExecutors = new Map();
const aiBrains = new Map();
const aiGameRunners = new Map();
const authHandler = new AuthHandler(io);
const rateLimiter = new RateLimiter({ maxRequests: 100, windowMs: 60000 });
rateLimiter.startAutoCleanup();

const roomHandler = new RoomHandler(io, roomManager, null);

roomHandler.gameEngine = getOrCreateGameEngine.bind(this);

function getOrCreateGameEngine(roomId) {
  if (!gameEngines.has(roomId)) {
    const engine = new GameEngine();
    engine.aiThinkDelay = 1500;
    gameEngines.set(roomId, engine);

    const skillExecutor = new SkillExecutor(engine);
    skillExecutors.set(roomId, skillExecutor);

    const aiBrain = new AIBrain(engine);
    aiBrains.set(roomId, aiBrain);

    const aiRunner = new AIGameRunner(engine);
    aiGameRunners.set(roomId, aiRunner);

    engine.on('hero_select_start', (data) => {
      io.to(roomId).emit('hero_select_start', data);
      console.log(`[GameEngine] Hero select started in room ${roomId}`);
    });

    engine.on('hero_selected', (data) => {
      io.to(roomId).emit('hero_selected', data);
      console.log(`[GameEngine] Hero selected by ${data.playerId}: ${data.heroKey}`);
    });

    engine.on('hero_select_complete', (data) => {
      console.log(`[GameEngine] hero_select_complete event received, broadcasting to room ${roomId}`);
      const room = roomManager.getRoom(roomId);
      if (room && engine.isDualHeroMode && engine.dualHeroSubMode === 'an') {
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
          io.to(player.id).emit('hero_select_complete', {
            ...data,
            players: viewerPlayers,
            gameState: engine.getGameState(player.id)
          });
        }
      } else {
        io.to(roomId).emit('hero_select_complete', data);
      }
      console.log(`[GameEngine] Hero select completed in room ${roomId}`);
    });

    engine.on('reveal_hero_prompt', (data) => {
      const targetSocket = data.playerId;
      io.to(targetSocket).emit('reveal_hero_prompt', data);
      console.log(`[GameEngine] Reveal hero prompt sent to player ${data.playerId}`);
    });

    engine.on('hero_revealed', (data) => {
      const room = roomManager.getRoom(roomId);
      if (!room) {
        io.to(roomId).emit('hero_revealed', data);
        return;
      }
      const players = room.getPlayers();
      for (const player of players) {
        const viewerState = engine.getGameState(player.id);
        io.to(player.id).emit('hero_revealed', {
          ...data,
          gameState: viewerState
        });
      }
      console.log(`[GameEngine] Hero revealed: player=${data.playerId}, hero=${data.heroName}, slot=${data.slot}`);
    });

    engine.on('teams_assigned', (data) => {
      io.to(roomId).emit('teams_assigned', data);
      console.log(`[GameEngine] Teams assigned in room ${roomId}`);
    });

    // Helper function to broadcast game state to all players in room
    function broadcastToRoom(eventName, data, targetPlayerId = null) {
      const room = roomManager.getRoom(roomId);
      if (!room) return;
      
      const players = room.getPlayers();
      for (const player of players) {
        const viewerState = engine.getGameState(player.id);
        
        viewerState.heroSelectCandidates = engine.heroSelectCandidates.get(player.id) || [];
        
        if (targetPlayerId && player.id !== targetPlayerId) continue;
        
        io.to(player.id).emit(eventName, {
          ...data,
          gameState: viewerState,
          yourPlayerId: player.id
        });
      }
    }

    engine.on('turn_start', (data) => {
      console.log(`[GameEngine] turn_start event: player ${data.playerId}, phase: ${data.phase}`);
      broadcastToRoom('turn_start', {
        playerId: data.playerId,
        phase: data.phase,
        turnCount: data.turnCount
      });

      // Check if current player is AI and run AI turn
      setTimeout(() => {
        const currentPlayer = engine.getCurrentPlayer();
        if (currentPlayer && currentPlayer.isAI) {
          console.log(`[AIBrain] AI player ${currentPlayer.name} turn detected, running AI turn`);
          runAITurnsForRoom(roomId);
        }
      }, 1500);
    });

    engine.on('phase_change', (data) => {
      console.log(`[GameEngine] phase_change: ${data.phase}`);
      broadcastToRoom('phase_change', {
        playerId: data.playerId,
        phase: data.phase
      });
    });

    engine.on('turn_end', (data) => {
      console.log(`[GameEngine] turn_end event`);
      broadcastToRoom('turn_end', {
        playerId: data.playerId,
        turnCount: data.turnCount
      });
    });

    engine.on('card_played', (data) => {
      console.log(`[GameEngine] card_played: ${data.card?.name || data.card?.key} by ${data.playerId}`);
      broadcastToRoom('card_played', data);
    });

    engine.on('card_played_from_hand', (data) => {
      console.log(`[GameEngine] card_played_from_hand: ${data.card?.name || data.card?.key} by ${data.playerId}`);
      broadcastToRoom('card_played', data);
    });

    engine.on('card_draw', (data) => {
      console.log(`[GameEngine] card_draw: player=${data.playerId}, count=${data.cardCount}`);
      broadcastToRoom('card_draw', data);
    });

    engine.on('card_use', (data) => {
      console.log(`[GameEngine] card_use: ${data.card?.name || data.cardName} by ${data.playerId}`);
      broadcastToRoom('card_used', data);
    });

    engine.on('card_shown', (data) => {
      console.log(`[GameEngine] card_shown: player=${data.playerId}, target=${data.targetId}, suit=${data.suit}`);
      broadcastToRoom('card_shown', data);
    });

    engine.on('response_required', (data) => {
      console.log(`[GameEngine] response_required: type=${data.responseType || data.requestType}, player=${data.playerId}`);
      broadcastToRoom('response_required', data, data.playerId);
    });

    engine.on('player_response', (data) => {
      console.log(`[GameEngine] player_response: player=${data.playerId}, type=${data.responseType}`);
      broadcastToRoom('player_response', data);
    });

    engine.on('sha_dodged', (data) => {
      console.log(`[GameEngine] sha_dodged: attacker=${data.attackerId}, target=${data.targetId}`);
      broadcastToRoom('sha_dodged', data);
    });

    engine.on('discard_required', (data) => {
      console.log(`[GameEngine] discard_required: player=${data.playerId}`);
      broadcastToRoom('discard_required', data, data.playerId);
    });

    engine.on('skill_activated', (data) => {
      if (data.skill && !data.skillId) {
        data.skillId = data.skill;
      }
      console.log(`[GameEngine] skill_activated: player=${data.playerId}, skillId=${data.skillId}`);
      broadcastToRoom('skill_activated', data);
    });

    engine.on('equip_effect', (data) => {
      console.log(`[GameEngine] equip_effect: player=${data.playerId}, equip=${data.equip}`);
      broadcastToRoom('equip_effect', data);
    });

    engine.on('cards_discarded', (data) => {
      console.log(`[GameEngine] cards_discarded: player=${data.playerId}`);
      broadcastToRoom('cards_discarded', data);
    });

    engine.on('card_stolen', (data) => {
      console.log(`[GameEngine] card_stolen: source=${data.sourceId}, target=${data.targetId}, card=${data.cardId}`);
      broadcastToRoom('card_stolen', data);
    });

    engine.on('card_removed', (data) => {
      console.log(`[GameEngine] card_removed: target=${data.targetId}, card=${data.cardId}, zone=${data.zone}`);
      broadcastToRoom('card_removed', data);
    });

    engine.on('damage', (data) => {
      console.log(`[GameEngine] damage: player=${data.playerId || data.targetId}, amount=${data.damage || data.amount}`);
      broadcastToRoom('player_damaged', data);
    });

    engine.on('player_death', (data) => {
      console.log(`[GameEngine] player_death: ${data.playerId}`);
      broadcastToRoom('player_death', data);
    });

    engine.on('heal', (data) => {
      console.log(`[GameEngine] heal: player=${data.playerId || data.targetId}`);
      broadcastToRoom('heal', data);
    });

    engine.on('game_log', (data) => {
      io.to(roomId).emit('game_log', data);
    });

    engine.on('game_end', (data) => {
      console.log('[GameEngine] game_end:', data.reason || 'game over');
      broadcastToRoom('game_end', data);
      setTimeout(() => {
        gameEngines.delete(roomId);
        aiGameRunners.delete(roomId);
        aiTurnRunning.delete(roomId);
        skillExecutors.delete(roomId);
        aiBrains.delete(roomId);
        roomManager.removeRoom(roomId);
        console.log(`[Server] Cleaned up game engine and room for room ${roomId}`);
      }, 5000);
    });

    engine.on('player_disconnected', (data) => {
      console.log(`[GameEngine] player_disconnected: ${data.playerId}, aiTakeover: ${data.aiTakeover}`);
      broadcastToRoom('player_disconnected', data);
    });

    engine.on('judge_start', (data) => {
      const rc = data.resultCard;
      console.log(`[GameEngine] judge_start: player=${data.playerId}, effect=${data.judgeEffectName}, resultCard=${rc ? rc.suit + rc.rank + rc.name : 'null'}`);
      broadcastToRoom('judge_start', data);
    });

    engine.on('judge_result', (data) => {
      const rc = data.resultCard;
      console.log(`[GameEngine] judge_result: player=${data.playerId}, effect=${data.judgeEffectName}, resultCard=${rc ? rc.suit + rc.rank + rc.name : 'null'}, effective=${data.effective}`);
      broadcastToRoom('judge_result', data);
    });

    engine.on('player_dying', (data) => {
      console.log(`[GameEngine] player_dying: ${data.playerId}`);
      broadcastToRoom('player_dying', data);
    });

    engine.on('equip_change', (data) => {
      console.log(`[GameEngine] equip_change: player=${data.playerId}`);
      broadcastToRoom('equip_change', data);
    });

    engine.on('chain_bind', (data) => {
      console.log(`[GameEngine] chain_bind: player=${data.playerId}`);
      broadcastToRoom('chain_bind', data);
    });

    engine.on('chain_unbind', (data) => {
      console.log(`[GameEngine] chain_unbind: player=${data.playerId}`);
      broadcastToRoom('chain_unbind', data);
    });

    engine.on('lose_hp', (data) => {
      console.log(`[GameEngine] lose_hp: player=${data.playerId}, amount=${data.amount}`);
      broadcastToRoom('lose_hp', data);
    });

    engine.on('chain_change', (data) => {
      console.log(`[GameEngine] chain_change: player=${data.playerId}, chained=${data.chained}`);
      broadcastToRoom(data.chained ? 'chain_bind' : 'chain_unbind', { playerId: data.playerId });
    });

    engine.on('wugu_cards', (data) => {
      console.log(`[GameEngine] wugu_cards: count=${data.cards?.length}`);
      broadcastToRoom('wugu_cards', data);
    });

    engine.on('wugu_reveal', (data) => {
      console.log(`[GameEngine] wugu_reveal: count=${data.cards?.length}`);
      broadcastToRoom('wugu_reveal', data);
    });

    engine.on('wugu_selecting', (data) => {
      console.log(`[GameEngine] wugu_selecting: player=${data.playerId}`);
      broadcastToRoom('wugu_selecting', data);
    });

    engine.on('wugu_selected', (data) => {
      console.log(`[GameEngine] wugu_selected: player=${data.playerId}`);
      broadcastToRoom('wugu_selected', data);
    });

    engine.on('wugu_complete', (data) => {
      console.log(`[GameEngine] wugu_complete`);
      broadcastToRoom('wugu_complete', data);
    });

    engine.on('judge_retouch', (data) => {
      console.log(`[GameEngine] judge_retouch: player=${data.playerId}`);
      broadcastToRoom('judge_retouch', data);
    });

    engine.on('player_flip', (data) => {
      console.log(`[GameEngine] player_flip: player=${data.playerId}, flipped=${data.flipped}`);
      broadcastToRoom('player_flip', data);
    });

    engine.on('timing', (data) => {
      console.log(`[GameEngine] timing: ${data.timing}, player=${data.playerId}`);
      broadcastToRoom('timing', data);
    });

    engine.on('response_countdown', (data) => {
      broadcastToRoom('response_countdown', data);
    });

    engine.on('response_timeout', (data) => {
      console.log(`[GameEngine] response_timeout: player=${data.playerId}, type=${data.responseType}`);
      broadcastToRoom('response_timeout', data);
    });

    engine.on('option_selected', (data) => {
      broadcastToRoom('option_selected', data);
    });

    engine.on('target_selected', (data) => {
      broadcastToRoom('target_selected', data);
    });

    engine.on('card_transfer', (data) => {
      broadcastToRoom('card_transfer', data);
    });

    engine.on('card_given_from_hand', (data) => {
      console.log(`[GameEngine] card_given_from_hand: from=${data.fromId}, to=${data.toId}, reason=${data.reason}`);
      broadcastToRoom('card_transfer', {
        fromId: data.fromId,
        toId: data.toId,
        cards: [data.card],
        reason: data.reason,
        timestamp: data.timestamp
      });
    });

    engine.on('fanjian_suit_selected', (data) => {
      console.log(`[GameEngine] fanjian_suit_selected: player=${data.playerId}, target=${data.targetId}, suit=${data.suit}`);
      broadcastToRoom('fanjian_suit_selected', data);
    });

    engine.on('fanjian_card_reveal', (data) => {
      console.log(`[GameEngine] fanjian_card_reveal: player=${data.playerId}, target=${data.targetId}`);
      broadcastToRoom('fanjian_card_reveal', data);
    });

    engine.on('guanxing_cards', (data) => {
      console.log(`[GameEngine] guanxing_cards: player=${data.playerId}, count=${data.cards?.length}`);
      broadcastToRoom('guanxing_cards', data, data.playerId);
    });

    engine.on('tianyi_win', (data) => {
      broadcastToRoom('tianyi_win', data);
    });

    engine.on('tianyi_lose', (data) => {
      broadcastToRoom('tianyi_lose', data);
    });

    engine.on('pindian_start', (data) => {
      console.log(`[GameEngine] pindian_start: initiator=${data.initiatorId}, target=${data.targetId}`);
      broadcastToRoom('pindian_start', data);
    });

    engine.on('pindian_cards_selected', (data) => {
      console.log(`[GameEngine] pindian_cards_selected: initiator=${data.initiatorId}, target=${data.targetId}`);
      broadcastToRoom('pindian_cards_selected', data);
    });

    engine.on('pindian_result', (data) => {
      console.log(`[GameEngine] pindian_result: winner=${data.winnerId}, isTie=${data.isTie}`);
      broadcastToRoom('pindian_result', data);
    });
  }
  return gameEngines.get(roomId);
}

function getSkillExecutor(roomId) {
  return skillExecutors.get(roomId);
}

function getAIBrain(roomId) {
  return aiBrains.get(roomId);
}

function getAIGameRunner(roomId) {
  return aiGameRunners.get(roomId);
}

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    rooms: roomManager.getRoomCount(),
    games: gameEngines.size,
    uptime: process.uptime()
  });
});

app.get('/api/rooms', (req, res) => {
  const rooms = roomManager.getPublicRooms();
  res.json({ rooms });
});

app.get('/api/room/:roomId', (req, res) => {
  const room = roomManager.getRoom(req.params.roomId);
  if (!room) {
    return res.status(404).json({ error: '房间不存在' });
  }
  res.json({ room: room.toJSON() });
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    const result = await authHandler.register(username, password);
    if (!result.success) {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (error) {
    console.error('[Auth] Register error:', error);
    res.status(500).json({ success: false, error: '注册失败' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const result = await authHandler.login(username, password);
    if (!result.success) {
      return res.status(401).json(result);
    }
    res.json(result);
  } catch (error) {
    console.error('[Auth] Login error:', error);
    res.status(500).json({ success: false, error: '登录失败' });
  }
});

io.use((socket, next) => {
  const token = socket.handshake.auth.token || socket.handshake.query.token;

  if (token) {
    const decoded = authHandler.verifyToken(token);
    if (decoded) {
      socket.userId = decoded.userId;
      socket.username = decoded.username;
    }
  }

  next();
});

io.on('connection', (socket) => {
  console.log(`[Server] Client connected: ${socket.id}${socket.username ? ` (${socket.username})` : ''}`);

  if (socket.userId) {
    authHandler.socketToUser.set(socket.id, socket.userId);
    authHandler.authenticatedSockets.add(socket.id);
  }

  socket.on('create_room', (data) => {
    if (!rateLimiter.isAllowed(socket.id)) {
      socket.emit('room_error', { code: 'RATE_LIMIT', message: '请求过于频繁' });
      return;
    }
    roomHandler.handleCreateRoom(socket, data);
  });

  socket.on('join_room', (data) => {
    if (!rateLimiter.isAllowed(socket.id)) {
      socket.emit('room_error', { code: 'RATE_LIMIT', message: '请求过于频繁' });
      return;
    }
    roomHandler.handleJoinRoom(socket, data);
  });

  socket.on('leave_room', (data) => roomHandler.handleLeaveRoom(socket, data));
  socket.on('player_ready', (data) => roomHandler.handlePlayerReady(socket, data));
  socket.on('kick_player', (data) => roomHandler.handleKickPlayer(socket, data));
  socket.on('add_ai', (data) => roomHandler.handleAddAI(socket, data));
  socket.on('set_room_options', (data) => roomHandler.handleSetRoomOptions(socket, data));

  socket.on('start_game', (data) => handleStartGame(socket, data));
  socket.on('hero_select', (data) => handleHeroSelect(socket, data));
  socket.on('use_card', (data) => handleUseCard(socket, data));
  socket.on('use_skill', (data) => handleUseSkill(socket, data));
  socket.on('respond', (data) => handleRespond(socket, data));
  socket.on('discard', (data) => handleDiscard(socket, data));
  socket.on('end_turn', (data) => handleEndTurn(socket, data));
  socket.on('select_option', (data) => handleSelectOption(socket, data));
  socket.on('select_target', (data) => handleSelectTarget(socket, data));
  socket.on('reveal_hero', (data) => handleRevealHero(socket, data));

  socket.on('ai_decision_request', (data) => handleAIDecisionRequest(socket, data));

  socket.on('debug_add_card', (data) => handleDebugAddCard(socket, data));
  socket.on('debug_set_identity', (data) => handleDebugSetIdentity(socket, data));
  socket.on('debug_set_hero', (data) => handleDebugSetHero(socket, data));
  socket.on('debug_set_dual_hero', (data) => handleDebugSetDualHero(socket, data));
  socket.on('debug_set_primary_hero', (data) => handleDebugSetPrimaryHero(socket, data));
  socket.on('debug_set_secondary_hero', (data) => handleDebugSetSecondaryHero(socket, data));

  socket.on('disconnect', () => {
    console.log(`[Server] Client disconnected: ${socket.id}`);

    const roomId = roomManager.playerRooms.get(socket.id);
    if (roomId) {
      const gameEngine = gameEngines.get(roomId);
      if (gameEngine && gameEngine.gameState === 'playing') {
        console.log(`[Server] Player ${socket.id} disconnected during active game in room ${roomId}`);
        gameEngine.handlePlayerDisconnect(socket.id);
      }
    }

    authHandler.disconnectSocket(socket.id);
    roomHandler.handleDisconnect(socket);
  });
});

// TODO: 将以下内联的游戏事件处理函数提取到 GameHandler 类中
// 当前因快速迭代而内联，后续重构时统一迁移

function broadcastGameState(roomId, gameEngine, eventName, additionalData = {}) {
    const room = roomManager.getRoom(roomId);
    if (!room) return;

    console.log(`[broadcastGameState] Room: ${roomId}, Phase: ${gameEngine.phase}, Event: ${eventName}`);
    if (gameEngine.heroSelectCandidates) {
        console.log(`[broadcastGameState] heroSelectCandidates Map size: ${gameEngine.heroSelectCandidates.size}`);
    }

    const players = room.getPlayers();
    for (const player of players) {
        const viewerState = gameEngine.getGameState(player.id);
        
        console.log(`[broadcastGameState] Player ${player.id}, gameState.phase: ${viewerState.phase}`);
        
        const hasCandidates = gameEngine.heroSelectCandidates && gameEngine.heroSelectCandidates.size > 0;
        console.log(`[broadcastGameState] hasCandidates: ${hasCandidates}, phase: ${gameEngine.phase}`);
        
        if (hasCandidates && (!viewerState.heroSelectCandidates || viewerState.heroSelectCandidates.length === 0)) {
            const candidates = gameEngine.heroSelectCandidates.get(player.id);
            console.log(`[broadcastGameState] Player ${player.id} candidates (Map):`, candidates);
            viewerState.heroSelectCandidates = Array.from(candidates || []);
            console.log(`[broadcastGameState] Player ${player.id} heroSelectCandidates (Array):`, viewerState.heroSelectCandidates);
        }
        
        const payload = {
            gameState: viewerState,
            yourPlayerId: player.id,
            ...additionalData
        };
        
        console.log(`[broadcastGameState] Sending to player ${player.id}, heroSelectCandidates:`, payload.gameState.heroSelectCandidates);
        io.to(player.id).emit(eventName, payload);
    }
}

async function handleStartGame(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    if (room.hostId !== socket.id) {
      socket.emit('game_error', { code: 'NOT_HOST', message: '只有房主可以开始游戏' });
      return;
    }

    const currentCount = room.getPlayerCount();
    const neededPlayers = room.options.playerCount || 5;
    console.log(`[GameHandler] Start game attempt: currentCount=${currentCount}, neededPlayers=${neededPlayers}`);

    if (currentCount < 1) {
      socket.emit('game_error', { code: 'NOT_ENOUGH_PLAYERS', message: '玩家数量不足' });
      return;
    }

    if (currentCount < neededPlayers) {
      const aiCount = neededPlayers - currentCount;
      const filledCount = room.fillWithAI(aiCount);
      console.log(`[GameHandler] Filled room ${room.id} with ${filledCount} AI players, total now: ${room.getPlayerCount()}`);

      io.to(room.id).emit('ai_players_added', {
        aiCount: filledCount,
        room: room.toJSON()
      });
    }

    const hostPlayer = room.getPlayer(socket.id);
    if (hostPlayer && !hostPlayer.isReady) {
      hostPlayer.isReady = true;
      console.log(`[GameHandler] Auto-ready host: ${socket.id}`);
      io.to(room.id).emit('player_ready', {
        playerId: socket.id,
        ready: true,
        room: room.toJSON()
      });
    }

    const canStart = room.canStartGame();
    console.log(`[GameHandler] canStartGame check: ${canStart}, totalPlayers: ${room.getPlayerCount()}`);

    if (!canStart) {
      socket.emit('game_error', { code: 'NOT_ALL_READY', message: '有玩家未准备' });
      return;
    }

    const heroSelectMode = data.heroSelectMode || 'random';
    room.state = 'playing';

    const gameEngine = getOrCreateGameEngine(room.id);
    gameEngine.initGame(room, heroSelectMode);

    broadcastGameState(room.id, gameEngine, 'game_start', {
        players: room.getPlayers(),
        heroSelectMode,
        heroSelectCandidates: gameEngine.heroSelectCandidates,
        gameMode: room.options.gameMode || 'free',
        heroSelectCount: room.options.heroSelectCount || 6,
        isDualHeroMode: room.options.isDualHeroMode || false,
        dualHeroSubMode: room.options.dualHeroSubMode || null,
        heroesPerPlayer: room.options.isDualHeroMode ? 2 : 1
    });

    const aiPlayers = room.getAIPlayers();
    if (aiPlayers.length > 0) {
      setTimeout(() => {
        runAITurnsForRoom(room.id);
      }, 2000);
    }
  } catch (error) {
    console.error('[GameHandler] Start game error:', error);
    socket.emit('game_error', { code: 'START_GAME_ERROR', message: error.message });
  }
}

async function handleHeroSelect(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'GAME_NOT_STARTED', message: '游戏未开始' });
      return;
    }

    const { heroKey } = data;
    console.log(`[handleHeroSelect] Player ${socket.id} selecting hero: ${heroKey}`);
    console.log(`[handleHeroSelect] Total players in engine: ${gameEngine.players.length}`);
    console.log(`[handleHeroSelect] heroSelectResults size: ${gameEngine.heroSelectResults.size}`);
    
    const result = gameEngine.handleHeroSelect(socket.id, heroKey);
    
    console.log(`[handleHeroSelect] Result:`, result);
    console.log(`[handleHeroSelect] heroSelectResults size after: ${gameEngine.heroSelectResults.size}`);

    if (!result.success) {
      socket.emit('game_error', { code: 'HERO_SELECT_ERROR', message: result.error });
    }
  } catch (error) {
    console.error('[GameHandler] Hero select error:', error);
    socket.emit('game_error', { code: 'HERO_SELECT_ERROR', message: error.message });
  }
}

const aiTurnRunning = new Set();

async function runAITurnsForRoom(roomId) {
  const gameEngine = gameEngines.get(roomId);
  const aiRunner = getAIGameRunner(roomId);

  if (!gameEngine || !aiRunner) return;
  if (aiTurnRunning.has(roomId)) {
    console.log(`[AIBrain] AI turn already running for room ${roomId}, skipping`);
    return;
  }

  aiTurnRunning.add(roomId);

  try {
    while (gameEngine.gameState === 'playing') {
      const currentPlayer = gameEngine.getCurrentPlayer();
      if (!currentPlayer || !currentPlayer.isAI) break;

      console.log(`[AIBrain] Running AI turn for ${currentPlayer.name}`);

      try {
        await aiRunner.runAITurnForPlayer(currentPlayer);
      } catch (error) {
        console.error(`[AIBrain] AI turn error:`, error);
        try {
          const stuckPlayer = gameEngine.getCurrentPlayer();
          if (stuckPlayer && stuckPlayer.id === currentPlayer.id && gameEngine.phase === 'play') {
            console.log(`[AIBrain] Attempting emergency endTurn for stuck AI ${stuckPlayer.name}`);
            await gameEngine.endTurn(currentPlayer.id);
          }
        } catch (e) {
          console.error(`[AIBrain] Emergency endTurn failed:`, e);
        }
      }

      await new Promise(resolve => setTimeout(resolve, 1000));

      if (gameEngine.gameState !== 'playing') break;
      const nextPlayer = gameEngine.getCurrentPlayer();
      if (!nextPlayer || !nextPlayer.isAI || nextPlayer.id === currentPlayer.id) break;

      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  } finally {
    aiTurnRunning.delete(roomId);
  }
}

async function handleUseCard(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'NO_GAME', message: '游戏未开始' });
      return;
    }

    const { cardId, targetIds, additionalData } = data;
    console.log(`[GameHandler] use_card: player=${socket.id}, cardId=${cardId}, targetIds=${targetIds}, additionalData=`, additionalData);
    
    const player = gameEngine.getPlayer(socket.id);
    if (player) {
      console.log(`[GameHandler] Player handCards IDs:`, player.handCards.map(c => c.id));
      console.log(`[GameHandler] Looking for cardId: ${cardId}, found:`, player.handCards.find(c => c.id === cardId) ? 'YES' : 'NO');
    }
    
    const result = await gameEngine.useCard(socket.id, cardId, targetIds, additionalData);
    console.log(`[GameHandler] useCard result:`, result.success, result.error || '');

    if (result.success) {
      socket.emit('action_result', { success: true, action: 'useCard', cardId, targetIds });

      const currentPlayer = gameEngine.getCurrentPlayer();
      if (currentPlayer && currentPlayer.id === socket.id && currentPlayer.isDead && gameEngine.gameState !== 'ended') {
        console.log(`[GameHandler] Current player died during card resolution, advancing turn`);
        await gameEngine.executeDiscardPhase(currentPlayer);
      }
    } else {
      socket.emit('action_result', { success: false, error: result.error });
    }
  } catch (error) {
    console.error('[GameHandler] Use card error:', error);
    socket.emit('game_error', { code: 'USE_CARD_ERROR', message: error.message });
  }
}

async function handleUseSkill(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'NO_GAME', message: '游戏未开始' });
      return;
    }

    const { skillId, targetIds, cardIds, additionalData } = data;
    const skillExecutor = getSkillExecutor(room.id);

    if (skillExecutor) {
      const player = gameEngine.getPlayer(socket.id);
      if (!player) {
        socket.emit('game_error', { code: 'INVALID_PLAYER', message: '玩家不存在' });
        return;
      }

      const limitCheck = gameEngine.checkSkillLimit(skillId, player.id);
      if (!limitCheck.allowed) {
        socket.emit('game_error', { code: 'SKILL_LIMIT', message: limitCheck.reason });
        return;
      }

      const targets = (targetIds || []).map(tid => gameEngine.getPlayer(tid)).filter(p => p);
      const result = await skillExecutor.executeSkill(skillId, player, targets, { cardIds, ...additionalData });

      const selfEmitSkills = ['fanjian'];
      if (!selfEmitSkills.includes(skillId)) {
        io.to(room.id).emit('skill_activated', {
          playerId: socket.id,
          skillId,
          targetIds,
          result
        });
      }
    }
  } catch (error) {
    console.error('[GameHandler] Use skill error:', error);
    socket.emit('game_error', { code: 'USE_SKILL_ERROR', message: error.message });
  }
}

async function handleRespond(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'NO_GAME', message: '游戏未开始' });
      return;
    }

    const { response, cardId, responseType, ...extraData } = data;
    const hasExtra = Object.keys(extraData).length > 0;

    gameEngine.handleResponse(socket.id, response, cardId, responseType, hasExtra ? extraData : null);
  } catch (error) {
    console.error('[GameHandler] Respond error:', error);
    socket.emit('game_error', { code: 'RESPOND_ERROR', message: error.message });
  }
}

async function handleDiscard(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'NO_GAME', message: '游戏未开始' });
      return;
    }

    const { cardIds } = data;
    const result = await gameEngine.discardCardsByIds(socket.id, cardIds);

    if (result.success) {
      const remainingCardsCount = result.removedCount || 0;
      const cardsData = result.removed || [];
      broadcastGameState(room.id, gameEngine, 'cards_discarded', {
        playerId: socket.id,
        cardIds,
        cards: cardsData,
        remainingCards: remainingCardsCount
      });
    } else {
      socket.emit('action_result', { success: false, error: result.error });
    }
  } catch (error) {
    console.error('[GameHandler] Discard error:', error);
    socket.emit('game_error', { code: 'DISCARD_ERROR', message: error.message });
  }
}

async function handleEndTurn(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'NO_GAME', message: '游戏未开始' });
      return;
    }

    const result = await gameEngine.endTurn(socket.id);

    if (result.success) {
      socket.emit('action_result', { success: true, action: 'endTurn', pendingDiscard: result.pendingDiscard });
    } else {
      socket.emit('action_result', { success: false, error: result.error });
    }
  } catch (error) {
    console.error('[GameHandler] End turn error:', error);
    socket.emit('game_error', { code: 'END_TURN_ERROR', message: error.message });
  }
}

async function handleSelectOption(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) return;

    const { optionId } = data;

    io.to(room.id).emit('option_selected', {
      playerId: socket.id,
      optionId
    });
  } catch (error) {
    console.error('[GameHandler] Select option error:', error);
  }
}

async function handleSelectTarget(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) return;

    const { targetIds } = data;

    io.to(room.id).emit('target_selected', {
      playerId: socket.id,
      targetIds
    });
  } catch (error) {
    console.error('[GameHandler] Select target error:', error);
  }
}

async function handleRevealHero(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'NO_GAME', message: '游戏未开始' });
      return;
    }

    const { heroSlot } = data;
    console.log(`[GameHandler] reveal_hero: player=${socket.id}, heroSlot=${heroSlot}`);

    const hasPendingRevealPrompt = gameEngine.pendingResponses.some(r => r.playerId === socket.id && r.responseType === 'reveal_hero');
    const hasRevealCallback = gameEngine.responseCallbacks.has(socket.id);

    if (hasPendingRevealPrompt) {
      console.log(`[GameHandler] reveal_hero as response to pending reveal_hero prompt for player=${socket.id}`);
      gameEngine.handleResponse(socket.id, 'reveal_hero', null, 'reveal_hero', { heroSlot });
    } else if (hasRevealCallback) {
      console.log(`[GameHandler] reveal_hero during skill response, revealing first then continuing for player=${socket.id}`);
      const player = gameEngine.players.find(p => p.id === socket.id);
      if (player && player.isDualHeroMode) {
        gameEngine.revealHeroForPlayer(player, heroSlot, 'skill_trigger');
      }
    } else {
      console.log(`[GameHandler] reveal_hero as active reveal for player=${socket.id}, heroSlot=${heroSlot}`);
      const player = gameEngine.players.find(p => p.id === socket.id);
      if (!player) {
        socket.emit('game_error', { code: 'PLAYER_NOT_FOUND', message: '玩家不存在' });
        return;
      }
      if (!player.isDualHeroMode) {
        socket.emit('game_error', { code: 'NOT_DUAL_HERO', message: '当前模式不允许亮将' });
        return;
      }
      const result = gameEngine.revealHeroForPlayer(player, heroSlot, 'active');
      if (!result) {
        socket.emit('game_error', { code: 'REVEAL_FAILED', message: '亮将失败' });
      }
    }
  } catch (error) {
    console.error('[GameHandler] Reveal hero error:', error);
    socket.emit('game_error', { code: 'REVEAL_HERO_ERROR', message: error.message });
  }
}

async function handleAIDecisionRequest(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) return;

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) return;

    const aiBrain = getAIBrain(room.id);
    if (!aiBrain) return;

    const player = gameEngine.getPlayer(socket.id);
    if (!player || !player.isAI) return;

    const { decisionType, context } = data;
    const decision = await aiBrain.makeDecision(player, decisionType, context);

    socket.emit('ai_decision', decision);
  } catch (error) {
    console.error('[AIBrain] Decision request error:', error);
  }
}

function handleDebugAddCard(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'NO_GAME', message: '游戏未开始' });
      return;
    }

    const { cardKey, playerId } = data;
    const targetPlayerId = playerId || socket.id;

    const result = gameEngine.debugAddCardToPlayer(targetPlayerId, cardKey);

    if (result.success) {
      console.log(`[Debug] Card ${cardKey} added to player ${targetPlayerId}`);
      broadcastGameState(room.id, gameEngine, 'debug_card_added', {
        playerId: targetPlayerId,
        card: result.card,
        cardKey
      });
      socket.emit('action_result', { success: true, action: 'debugAddCard', card: result.card });
    } else {
      socket.emit('action_result', { success: false, error: result.error });
    }
  } catch (error) {
    console.error('[Debug] Add card error:', error);
    socket.emit('game_error', { code: 'DEBUG_ERROR', message: error.message });
  }
}

function handleDebugSetIdentity(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'NO_GAME', message: '游戏未开始' });
      return;
    }

    const { playerId, identity } = data;
    if (!playerId || !identity) {
      socket.emit('action_result', { success: false, error: '缺少参数' });
      return;
    }

    const validIdentities = ['lord', 'loyalist', 'rebel', 'traitor'];
    if (!validIdentities.includes(identity)) {
      socket.emit('action_result', { success: false, error: '无效身份' });
      return;
    }

    const result = gameEngine.debugSetPlayerIdentity(playerId, identity);

    if (result.success) {
      console.log(`[Debug] Player ${playerId} identity set to ${identity}`);
      broadcastGameState(room.id, gameEngine, 'debug_identity_set', {
        playerId,
        identity
      });
      socket.emit('action_result', { success: true, action: 'debugSetIdentity' });
    } else {
      socket.emit('action_result', { success: false, error: result.error });
    }
  } catch (error) {
    console.error('[Debug] Set identity error:', error);
    socket.emit('game_error', { code: 'DEBUG_ERROR', message: error.message });
  }
}

function handleDebugSetHero(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'NO_GAME', message: '游戏未开始' });
      return;
    }

    const { playerId, heroKey } = data;
    if (!playerId || !heroKey) {
      socket.emit('action_result', { success: false, error: '缺少参数' });
      return;
    }

    const result = gameEngine.debugSetPlayerHero(playerId, heroKey);

    if (result.success) {
      console.log(`[Debug] Player ${playerId} hero set to ${heroKey}`);
      broadcastGameState(room.id, gameEngine, 'debug_hero_set', {
        playerId,
        heroKey
      });
      socket.emit('action_result', { success: true, action: 'debugSetHero' });
    } else {
      socket.emit('action_result', { success: false, error: result.error });
    }
  } catch (error) {
    console.error('[Debug] Set hero error:', error);
    socket.emit('game_error', { code: 'DEBUG_ERROR', message: error.message });
  }
}

function handleDebugSetDualHero(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'NO_GAME', message: '游戏未开始' });
      return;
    }

    const { playerId, primaryHeroKey, secondaryHeroKey, dualHeroSubMode } = data;
    if (!playerId || !primaryHeroKey || !secondaryHeroKey) {
      socket.emit('action_result', { success: false, error: '缺少参数' });
      return;
    }

    const result = gameEngine.debugSetDualHero(playerId, primaryHeroKey, secondaryHeroKey, dualHeroSubMode || 'mingzhu');

    if (result.success) {
      console.log(`[Debug] Player ${playerId} dual hero set to ${primaryHeroKey}/${secondaryHeroKey}`);
      broadcastGameState(room.id, gameEngine, 'debug_dual_hero_set', {
        playerId,
        primaryHeroKey,
        secondaryHeroKey,
        dualHeroSubMode: dualHeroSubMode || 'mingzhu'
      });
      socket.emit('action_result', { success: true, action: 'debugSetDualHero' });
    } else {
      socket.emit('action_result', { success: false, error: result.error });
    }
  } catch (error) {
    console.error('[Debug] Set dual hero error:', error);
    socket.emit('game_error', { code: 'DEBUG_ERROR', message: error.message });
  }
}

function handleDebugSetPrimaryHero(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'NO_GAME', message: '游戏未开始' });
      return;
    }

    const { playerId, heroKey } = data;
    if (!playerId || !heroKey) {
      socket.emit('action_result', { success: false, error: '缺少参数' });
      return;
    }

    const result = gameEngine.debugSetPrimaryHero(playerId, heroKey);

    if (result.success) {
      console.log(`[Debug] Player ${playerId} primary hero set to ${heroKey}`);
      broadcastGameState(room.id, gameEngine, 'debug_primary_hero_set', {
        playerId,
        heroKey
      });
      socket.emit('action_result', { success: true, action: 'debugSetPrimaryHero' });
    } else {
      socket.emit('action_result', { success: false, error: result.error });
    }
  } catch (error) {
    console.error('[Debug] Set primary hero error:', error);
    socket.emit('game_error', { code: 'DEBUG_ERROR', message: error.message });
  }
}

function handleDebugSetSecondaryHero(socket, data) {
  try {
    const room = roomManager.findRoomByPlayer(socket.id);
    if (!room) {
      socket.emit('game_error', { code: 'NOT_IN_ROOM', message: '不在房间内' });
      return;
    }

    const gameEngine = gameEngines.get(room.id);
    if (!gameEngine) {
      socket.emit('game_error', { code: 'NO_GAME', message: '游戏未开始' });
      return;
    }

    const { playerId, heroKey } = data;
    if (!playerId || !heroKey) {
      socket.emit('action_result', { success: false, error: '缺少参数' });
      return;
    }

    const result = gameEngine.debugSetSecondaryHero(playerId, heroKey);

    if (result.success) {
      console.log(`[Debug] Player ${playerId} secondary hero set to ${heroKey}`);
      broadcastGameState(room.id, gameEngine, 'debug_secondary_hero_set', {
        playerId,
        heroKey
      });
      socket.emit('action_result', { success: true, action: 'debugSetSecondaryHero' });
    } else {
      socket.emit('action_result', { success: false, error: result.error });
    }
  } catch (error) {
    console.error('[Debug] Set secondary hero error:', error);
    socket.emit('game_error', { code: 'DEBUG_ERROR', message: error.message });
  }
}

httpServer.listen(PORT, HOST, () => {
  console.log(`[Server] 三国杀服务器运行在 http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`[Server] WebSocket服务器已启动`);
  console.log(`[Server] 认证系统已启用`);
  console.log(`[Server] AI模块已加载`);
  console.log(`[Server] 局域网访问: http://<本机IP>:${PORT}`);
});

process.on('SIGTERM', () => {
  console.log('[Server] SIGTERM received, shutting down gracefully...');
  httpServer.close(() => {
    console.log('[Server] HTTP server closed');
    process.exit(0);
  });
});