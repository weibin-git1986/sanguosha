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
import { GameEventRouter } from './services/GameEventRouter.js';
// 第 28 批 P3.8（2026-06-14）：删除 SkillExecutor.js，SkillEffectHandler 已迁到 SkillRegistry
import { AIBrain, AIGameRunner } from './services/AIBrain.js';
import { RoomHandler } from './handlers/RoomHandler.js';
import { AuthHandler, RateLimiter } from './handlers/AuthHandler.js';
import { getLogger } from './utils/Logger.js';

const log = getLogger('app');

const TOTAL_HEROES = Object.keys(HERO_DATABASE).length;

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const CORS_ORIGIN = process.env.CORS_ORIGIN || (process.env.NODE_ENV === 'production' ? undefined : '*');
if (process.env.NODE_ENV === 'production' && !process.env.CORS_ORIGIN) {
  console.warn('[安全警告] 生产环境中未设置 CORS_ORIGIN，跨域请求将被拒绝。请设置 CORS_ORIGIN=http://your-domain.com');
}

const app = express();
app.use(cors({
  origin: CORS_ORIGIN,
  credentials: false
}));
// S-8 修复：限制 body 大小为 16kb（认证请求只有 username/password，16kb 远大于正常需求，
// 防止恶意大 body 撑爆内存）
app.use(express.json({ limit: '16kb' }));

// 基础安全头
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// 拒绝访问敏感文件
const SENSITIVE_FILE_PATTERNS = [
  /^\/package\.json$/i,
  /^\/package-lock\.json$/i,
  /^\/server\.log$/i,
  /^\/\.env/i,
  /^\/\.git/i,
  /^\/server\//i,
  /^\/\.trae\//i,
  /^\/docs\//i,
  /^\/\.vscode\//i,
  /^\/\.workbuddy\//i
];
app.use((req, res, next) => {
  for (const pattern of SENSITIVE_FILE_PATTERNS) {
    if (pattern.test(req.path)) {
      return res.status(404).end();
    }
  }
  next();
});

// 提供静态文件服务
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicPath = path.resolve(__dirname, '../../');
app.use(express.static(publicPath));

const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: CORS_ORIGIN,
    methods: ['GET', 'POST']
  },
  pingTimeout: 60000,
  pingInterval: 25000,
  // 断线恢复：短暂掉线（2 分钟内）重连时保留 socket.id、房间与 socket.data，
  // 使 carry-over 的对局能继续由原玩家操作（否则重连后是新 socket，服务端无法关联旧角色）
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000,
    skipMiddlewares: false
  }
});

const roomManager = new RoomManager();
const gameEngines = new Map();
// 第 28 批 P3.8（2026-06-14）：删除 skillExecutors Map（SkillExecutor.js 已删除）
const aiBrains = new Map();
const aiGameRunners = new Map();
const authHandler = new AuthHandler(io);
const rateLimiter = new RateLimiter({ maxRequests: 100, windowMs: 60000 });
// S-5 修复：认证端点单独限流（更严格：5 req / min per IP，防暴力破解 + bcrypt 放大 DoS）
const authRateLimiter = new RateLimiter({ maxRequests: 5, windowMs: 60000 });
authRateLimiter.startAutoCleanup(60000);
rateLimiter.startAutoCleanup();

const roomHandler = new RoomHandler(io, roomManager, null);

roomHandler.gameEngine = getOrCreateGameEngine.bind(this);

function getOrCreateGameEngine(roomId) {
  if (!gameEngines.has(roomId)) {
    const engine = new GameEngine();
    engine.aiThinkDelay = 1500;
    gameEngines.set(roomId, engine);

    // 第 28 批 P3.8（2026-06-14）：删除外层 SkillExecutor 实例化（SkillExecutor.js 已删除）
    // 所有技能逻辑已统一到 engine.skillRegistry

    const aiBrain = new AIBrain(engine);
    aiBrains.set(roomId, aiBrain);

    const aiRunner = new AIGameRunner(engine);
    aiGameRunners.set(roomId, aiRunner);

    // I-1 修复：所有 engine.on 路由抽到 GameEventRouter（见 server/src/services/GameEventRouter.js）
    // 原 425 行手写事件路由（line 118-543）现已集中到 GameEventRouter 类中
    // 这里只保留 broadcastToRoom 闭包（依赖 roomManager/roomId/engine 局部变量）
    function broadcastToRoom(eventName, data, targetPlayerId = null, excludePlayerId = null) {
      const room = roomManager.getRoom(roomId);
      if (!room) return;

      const players = room.getPlayers();
      for (const player of players) {
        const viewerState = engine.getGameState(player.id);

        viewerState.heroSelectCandidates = engine.heroSelectCandidates.get(player.id) || [];

        if (targetPlayerId && player.id !== targetPlayerId) continue;
        if (excludePlayerId && player.id === excludePlayerId) continue;

        io.to(player.id).emit(eventName, {
          ...data,
          gameState: viewerState,
          yourPlayerId: player.id
        });
      }
    }

    new GameEventRouter({
      io,
      roomId,
      engine,
      roomManager,
      aiTurnRunning,
      gameEngines,
      aiGameRunners,
      aiBrains,
      runAITurnsForRoom,
      broadcastToRoom
    }).registerAll(engine);
  }
  return gameEngines.get(roomId);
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
  // S-5 修复：认证端点单独严格限流（防注册滥用 + 防 bcrypt 放大 DoS）
  if (!authRateLimiter.isAllowed(req.ip)) {
    return res.status(429).json({ success: false, error: '注册请求过于频繁，请稍后重试' });
  }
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
  // S-5 修复：登录端点单独严格限流（防暴力破解 + 防 bcrypt 放大 DoS）
  if (!authRateLimiter.isAllowed(req.ip)) {
    return res.status(429).json({ success: false, error: '登录请求过于频繁，请稍后重试' });
  }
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

// 认证中间件：支持认证用户和游客两种模式
// - 有 token 且验证通过：socket.userId / socket.username / socket.authenticated = true
// - 有 token 但验证失败：socket.authenticated = false（仍允许连接，但写操作将被拒绝）
// - 无 token：socket.authenticated = false（游客模式，可创建/加入房间，但写操作受限）
io.use((socket, next) => {
  const token = socket.handshake.auth.token || socket.handshake.query.token;

  if (token) {
    const decoded = authHandler.verifyToken(token);
    if (decoded) {
      socket.userId = decoded.userId;
      socket.username = decoded.username;
      socket.authenticated = true;
    } else {
      socket.authenticated = false;
      console.warn(`[Auth] Invalid/expired token for socket ${socket.id} (username: ${decoded ? decoded.username : 'decode failed'})`);
    }
  } else {
    socket.authenticated = false;
    console.warn(`[Auth] No token provided for socket ${socket.id} — game write operations will be rejected`);
  }

  next();
});

io.on('connection', (socket) => {
  console.log(`[Server] Client connected: ${socket.id}${socket.username ? ` (${socket.username})` : socket.authenticated ? ' (authenticated)' : ' (guest)'}`);

  // 连接恢复：同一 socket.id 重连成功时，取消 AI 托管并同步一次全量状态
  if (socket.recovered) {
    const recoveredRoomId = roomManager.playerRooms.get(socket.id);
    const recoveredEngine = recoveredRoomId ? gameEngines.get(recoveredRoomId) : null;
    if (recoveredEngine && recoveredEngine.gameState === 'playing') {
      console.log(`[Server] Connection recovered for ${socket.id} in room ${recoveredRoomId}`);
      recoveredEngine.handlePlayerReconnect?.(socket.id);
    }
  }

  if (socket.userId) {
    authHandler.socketToUser.set(socket.id, socket.userId);
    authHandler.authenticatedSockets.add(socket.id);
  }

  // S-4 修复：统一鉴权门控。debug_* 与游戏写操作（use_card/use_skill/respond/discard/end_turn/select_target）必须登录。
  const requireAuth = (event = 'auth_error') => {
    if (socket.authenticated) return true;
    console.warn(`[Auth] Unauthenticated socket ${socket.id} attempted game operation — emitting ${event}`);
    socket.emit(event, { code: 'UNAUTHENTICATED', message: '此操作需要登录' });
    return false;
  };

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
  socket.on('use_card', (data) => { if (requireAuth('game_error')) handleUseCard(socket, data); });
  socket.on('use_skill', (data) => { if (requireAuth('game_error')) handleUseSkill(socket, data); });
  socket.on('respond', (data) => { if (requireAuth('game_error')) handleRespond(socket, data); });
  socket.on('interaction_ready', (data) => { if (requireAuth('game_error')) handleInteractionReady(socket, data); });
  socket.on('discard', (data) => { if (requireAuth('game_error')) handleDiscard(socket, data); });
  socket.on('end_turn', (data) => { if (requireAuth('game_error')) handleEndTurn(socket, data); });
  socket.on('select_option', (data) => { if (requireAuth('game_error')) handleSelectOption(socket, data); });
  socket.on('select_target', (data) => { if (requireAuth('game_error')) handleSelectTarget(socket, data); });
  socket.on('reveal_hero', (data) => { if (requireAuth('game_error')) handleRevealHero(socket, data); });

  // 运行时重新认证：客户端 token 过期后，获取新 token 并通过此事件刷新 socket 认证状态
  // 无需断开重连，避免游戏中触发 handlePlayerDisconnect → AI 接管
  socket.on('reauth', (data) => {
    const newToken = data && data.token;
    if (!newToken) {
      socket.emit('reauth_result', { success: false, error: 'No token provided' });
      return;
    }
    const decoded = authHandler.verifyToken(newToken);
    if (!decoded) {
      socket.emit('reauth_result', { success: false, error: 'Invalid or expired token' });
      return;
    }
    // 刷新 socket 认证状态
    socket.userId = decoded.userId;
    socket.username = decoded.username;
    socket.authenticated = true;
    // 更新 authHandler 的索引
    const oldUserId = authHandler.socketToUser.get(socket.id);
    if (oldUserId && oldUserId !== decoded.userId) {
      authHandler.userToSocket.delete(oldUserId);
    }
    authHandler.socketToUser.set(socket.id, decoded.userId);
    authHandler.userToSocket.set(decoded.userId, socket.id);
    authHandler.authenticatedSockets.add(socket.id);
    console.log(`[Auth] Socket ${socket.id} reauth success (${decoded.username})`);
    socket.emit('reauth_result', { success: true, username: decoded.username });
  });

  // S-4 修复：debug_* 强制要求登录（生产环境不能让游客调试）
  socket.on('debug_add_card', (data) => { if (requireAuth('game_error')) handleDebugAddCard(socket, data); });
  socket.on('debug_set_identity', (data) => { if (requireAuth('game_error')) handleDebugSetIdentity(socket, data); });
  socket.on('debug_set_hero', (data) => { if (requireAuth('game_error')) handleDebugSetHero(socket, data); });
  socket.on('debug_set_dual_hero', (data) => { if (requireAuth('game_error')) handleDebugSetDualHero(socket, data); });
  socket.on('debug_set_primary_hero', (data) => { if (requireAuth('game_error')) handleDebugSetPrimaryHero(socket, data); });
  socket.on('debug_set_secondary_hero', (data) => { if (requireAuth('game_error')) handleDebugSetSecondaryHero(socket, data); });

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

    // 立即释放该 socket 的限流条目，避免内存中堆积
    if (rateLimiter && typeof rateLimiter.release === 'function') {
      rateLimiter.release(socket.id);
    }

    authHandler.disconnectSocket(socket.id);
    roomHandler.handleDisconnect(socket);
  });
});

// 游戏事件处理函数已集中在 getOrCreateGameEngine 内部并通过表驱动注册。
// 后续若需要进一步拆分，可新建 server/src/handlers/GameHandler.js。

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
    const playerCount = (room.options && room.options.playerCount) || 5;
    console.log(`[GameHandler] Start game attempt: currentCount=${currentCount}, neededPlayers=${playerCount}`);

    // 合并：currentCount === 0 直接拒绝，>0 但 < needed 补 AI
    if (currentCount === 0) {
      socket.emit('game_error', { code: 'EMPTY_ROOM', message: '房间为空' });
      return;
    }

    if (currentCount < playerCount) {
      const aiCount = playerCount - currentCount;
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

    if (!room.canStartGame()) {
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
    // S-2 修复：改用 logger 自动 redact handCards/targetIds，避免敏感数据落盘
    log.debug(`[GameHandler] use_card: player=${socket.id}, cardId=${cardId}, targetIds=${targetIds}, additionalData=`, additionalData);

    // 验证玩家是否在游戏中
    const player = gameEngine.getPlayer(socket.id);
    if (!player) {
      socket.emit('game_error', { code: 'INVALID_PLAYER', message: '玩家不存在' });
      return;
    }

    // 验证所有目标是否在同房间游戏中
    if (targetIds && Array.isArray(targetIds)) {
      for (const tid of targetIds) {
        const targetPlayer = gameEngine.getPlayer(tid);
        if (!targetPlayer) {
          socket.emit('game_error', { code: 'INVALID_TARGET', message: '目标玩家不存在' });
          return;
        }
      }
    }

    if (player) {
      // S-2 修复：handCards 字段会被 logger 自动 redact
      log.debug(`[GameHandler] Player handCards IDs:`, { handCards: player.handCards.map(c => c.id) });
      log.debug(`[GameHandler] Looking for cardId: ${cardId}, found:`, { handCards: player.handCards.find(c => c.id === cardId) ? 'YES' : 'NO' });
    }
    
    const result = await gameEngine.useCard(socket.id, cardId, targetIds, additionalData);
    console.log(`[GameHandler] useCard result:`, result.success, result.error || '');

    if (result.success) {
      socket.emit('action_result', { success: true, action: 'useCard', cardId, targetIds });
      // 出牌后重置出牌阶段倒计时（相当于延长玩家出牌时间）
      gameEngine.refreshPlayPhaseTimeout();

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
    // 第 24 批 P1+P2 合并（2026-06-13）：zhangba 已迁移到 ZhangbaSkill 类
    // 统一走 GameEngine.activateSkill（新流程：onActivateSkill 时点 + dispatchTiming）
    // 不再调用 skillExecutor.executeSkill 旧路径（SkillExecutor 内部 zhangba + executeSkill 入口已删除）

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

    // 验证所有目标是否在同房间游戏中
    if (targetIds && Array.isArray(targetIds)) {
      for (const tid of targetIds) {
        const targetPlayer = gameEngine.getPlayer(tid);
        if (!targetPlayer) {
          socket.emit('game_error', { code: 'INVALID_TARGET', message: '目标玩家不存在' });
          return;
        }
      }
    }

    // 第 24 批：handleUseSkill 走 GameEngine.activateSkill → onActivateSkill → ZhangbaSkill.onActivateSkill
    const result = await gameEngine.activateSkill(skillId, player.id, targetIds || [], { cardIds, ...additionalData });

    if (!result || !result.success) {
      socket.emit('action_result', { success: false, error: (result && result.error) || '技能发动失败' });
      return;
    }

    // I-12 修复：删除 handleUseSkill 中的 io.to.emit('skill_activated', ...)。
    // GameEngine 内部已统一通过 emit('skill_activated', ...) → engine.on('skill_activated', ...) → broadcastToRoom 转发
    // （参见 line 325-331）。原来这里的直接 emit 会导致客户端收到两次 skill_activated，UI 闪烁。
    // fanjian 等"额外 result 字段"已包含在 GameEngine 内部 emit 的 data 中（如 targets, message, drawnCards 等）。

    // 出牌阶段发动技能后重置出牌倒计时（相当于延长玩家出牌时间）
    gameEngine.refreshPlayPhaseTimeout();
  } catch (error) {
    console.error('[GameHandler] Use skill error:', error);
    socket.emit('game_error', { code: 'USE_SKILL_ERROR', message: error.message });
  }
}

function handleInteractionReady(socket, data) {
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
    const { interactionId, interactionKind } = data || {};
    const result = gameEngine.handleInteractionReady(socket.id, interactionId, interactionKind);
    socket.emit('action_result', {
      ...result,
      action: 'interaction_ready',
      interactionId
    });
  } catch (error) {
    console.error('[GameHandler] Interaction ready error:', error);
    socket.emit('game_error', { code: 'INTERACTION_READY_ERROR', message: error.message });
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

    const { response, cardId, responseType, interactionId, ...extraData } = data;
    const hasExtra = Object.keys(extraData).length > 0;

    const accepted = gameEngine.handleResponse(
      socket.id,
      response,
      cardId,
      responseType,
      hasExtra ? extraData : null,
      { strict: true, interactionId }
    );
    if (!accepted) {
      socket.emit('action_result', { success: false, action: 'respond', interactionId, error: '响应已过期或与当前交互不匹配' });
    }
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

    const { cardIds, interactionId } = data;
    const result = await gameEngine.discardCardsByIds(socket.id, cardIds, { strict: true, interactionId });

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

    const { heroSlot, interactionId } = data;
    console.log(`[GameHandler] reveal_hero: player=${socket.id}, heroSlot=${heroSlot}, interactionId=${interactionId}`);

    const revealPrompt = gameEngine.getActiveInteraction(socket.id, 'reveal_hero');
    const skillResponse = gameEngine.getActiveInteraction(socket.id, 'response');

    if (interactionId) {
      if (!revealPrompt || revealPrompt.interactionId !== interactionId) {
        socket.emit('action_result', { success: false, action: 'reveal_hero', interactionId, error: '亮将提示已过期' });
        return;
      }
      const accepted = gameEngine.handleResponse(
        socket.id,
        'reveal_hero',
        null,
        'reveal_hero',
        { heroSlot },
        { strict: true, interactionId }
      );
      if (!accepted) {
        socket.emit('action_result', { success: false, action: 'reveal_hero', interactionId, error: '亮将响应与当前提示不匹配' });
      }
      return;
    }

    if (revealPrompt) {
      socket.emit('action_result', { success: false, action: 'reveal_hero', error: '亮将提示缺少交互标识' });
      return;
    }

    if (skillResponse || gameEngine.responseCallbacks.has(socket.id)) {
      console.log(`[GameHandler] reveal_hero during skill response, revealing first then continuing for player=${socket.id}`);
      const player = gameEngine.players.find(p => p.id === socket.id);
      if (player && player.isDualHeroMode) {
        const result = gameEngine.revealHeroForPlayer(player, heroSlot, 'skill_trigger');
        if (result === false || (result && result.success === false)) {
          socket.emit('game_error', { code: 'REVEAL_FAILED', message: result?.error || '亮将失败' });
        } else {
          socket.emit('action_result', { success: true, action: 'reveal_hero' });
        }
      }
      return;
    }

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
  } catch (error) {
    console.error('[GameHandler] Reveal hero error:', error);
    socket.emit('game_error', { code: 'REVEAL_HERO_ERROR', message: error.message });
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
  // I-8 修复：SIGTERM 时强制落盘 InMemoryUserStore（避免 5s autosave 间隔内的数据丢失）
  if (authHandler && authHandler.userStore && typeof authHandler.userStore._save === 'function') {
    try { authHandler.userStore._save(); } catch (e) { console.error('[Server] Flush user store failed:', e.message); }
  }
  httpServer.close(() => {
    console.log('[Server] HTTP server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  // I-8 修复：Ctrl+C 也触发 flush
  if (authHandler && authHandler.userStore && typeof authHandler.userStore._save === 'function') {
    try { authHandler.userStore._save(); } catch (e) { console.error('[Server] Flush user store failed:', e.message); }
  }
  process.exit(0);
});