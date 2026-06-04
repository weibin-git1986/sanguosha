import { v4 as uuidv4 } from 'uuid';
import { HERO_DATABASE } from '../config/heroes.js';
import { secureShuffledCopy } from '../utils/SecureRandom.js';

// 选将：使用加密学安全的 Fisher-Yates，避免熟悉 PRNG 的玩家预测
function getRandomHeroKeys(count) {
    const allHeroKeys = Object.keys(HERO_DATABASE);
    return secureShuffledCopy(allHeroKeys).slice(0, count);
}

export class Room {
  constructor(id, hostId, options = {}) {
    this.id = id;
    this.hostId = hostId;
    this.players = new Map();
    this.state = 'waiting';
    this.options = {
      gameMode: options.gameMode || 'free',
      maxPlayers: options.maxPlayers || 8,
      playerCount: options.playerCount || 5,
      identitySubMode: options.identitySubMode || 'random',
      isDualHeroMode: options.isDualHeroMode || false,
      dualHeroSubMode: options.dualHeroSubMode || null, // 'mingzhu' | 'an' | null
      heroSelectCount: Math.min(8, Math.max(4, options.heroSelectCount || 6)),
      ...options
    };
    this.createdAt = Date.now();
  }

  addPlayer(socketId, playerInfo) {
    const maxPlayers = (this.options && this.options.maxPlayers) || 8;
    if (this.players.size >= maxPlayers) {
      return { success: false, error: '房间已满' };
    }

    const player = {
      id: socketId,
      socketId: socketId,
      heroKey: playerInfo.heroKey || null,
      heroKeys: playerInfo.heroKeys || [],
      isReady: false,
      isAI: playerInfo.isAI || false,
      name: playerInfo.name || `玩家${this.players.size + 1}`,
      team: playerInfo.team || null,
      role: null,
      isConnected: true
    };

    this.players.set(socketId, player);
    return { success: true, player };
  }

  removePlayer(socketId) {
    return this.players.delete(socketId);
  }

  getPlayer(socketId) {
    return this.players.get(socketId);
  }

  getPlayers() {
    return Array.from(this.players.values());
  }

  getPlayerCount() {
    return this.players.size;
  }

  setPlayerReady(socketId, ready) {
    const player = this.players.get(socketId);
    if (player) {
      player.isReady = ready;
      return true;
    }
    return false;
  }

  setPlayerHero(socketId, heroKey) {
    const player = this.players.get(socketId);
    if (player) {
      player.heroKey = heroKey;
      return true;
    }
    return false;
  }

  setPlayerHeroes(socketId, heroKeys) {
    const player = this.players.get(socketId);
    if (player) {
      player.heroKeys = heroKeys;
      player.heroKey = heroKeys[0];
      return true;
    }
    return false;
  }

  areAllPlayersReady() {
    const players = Array.from(this.players.values());
    if (players.length < 2) return false;
    return players.every(p => p.isReady || p.isAI);
  }

  allHumansReady() {
    return this.getHumanPlayers().every(p => p.isReady);
  }

  /**
   * 是否可以开始游戏（统一入口）。
   * 规则：
   *  - 至少 1 名玩家
   *  - 至少 1 名人类玩家
   *  - 所有人类玩家已就绪
   */
  canStartGame() {
    const humans = this.getHumanPlayers();
    if (humans.length < 1) return false;
    return humans.every(p => p.isReady);
  }

  fillWithAI(aiCount, aiNames = []) {
    const currentCount = this.players.size;
    const maxPlayers = (this.options && this.options.maxPlayers) || 8;
    const needed = Math.min(Math.max(0, aiCount), maxPlayers - currentCount);

    const defaultAiNames = [
      '水镜先生', '常胜将军', '白马将军', '银甲武士', '铁面先锋', '玉面侠客', '神算子', '虎痴公子'
    ];

    if (needed <= 0) return 0;

    // 武将数量不足时复用：循环使用全部武将池
    const allHeroKeys = Object.keys(HERO_DATABASE);
    if (allHeroKeys.length === 0) {
      console.warn('[Room.fillWithAI] HERO_DATABASE 为空，无法为 AI 分配武将');
      return 0;
    }

    const randomHeroKeys = getRandomHeroKeys(needed);

    for (let i = 0; i < needed; i++) {
      const aiId = `ai_${this.id}_${Date.now()}_${i}`;
      const aiName = aiNames[i] || defaultAiNames[i % defaultAiNames.length];
      // 当 getRandomHeroKeys 返回数量不足时，复用全部武将池
      const heroKey = randomHeroKeys[i] ?? allHeroKeys[i % allHeroKeys.length];

      const result = this.addPlayer(aiId, {
        isAI: true,
        name: aiName,
        heroKey: heroKey
      });

      if (result.success && result.player) {
        result.player.isReady = true;
      }
    }

    return needed;
  }

  getHumanPlayers() {
    return Array.from(this.players.values()).filter(p => !p.isAI);
  }

  getAIPlayers() {
    return Array.from(this.players.values()).filter(p => p.isAI);
  }

  toJSON() {
    return {
      id: this.id,
      hostId: this.hostId,
      state: this.state,
      playerCount: this.getPlayerCount(),
      targetPlayerCount: this.options.playerCount || this.options.maxPlayers || 8,
      maxPlayers: this.options.maxPlayers,
      gameMode: this.options.gameMode,
      heroSelectCount: this.options.heroSelectCount,
      identitySubMode: this.options.identitySubMode,
      isDualHeroMode: this.options.isDualHeroMode,
      options: this.options,
      players: this.getPlayers().map(p => ({
        id: p.id,
        name: p.name,
        isReady: p.isReady,
        isAI: p.isAI,
        heroKey: p.heroKey,
        team: p.team,
        role: p.role
      })),
      createdAt: this.createdAt
    };
  }
}

export class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.playerRooms = new Map();
  }

  createRoom(hostId, options = {}) {
    const roomId = this.generateRoomId();
    const room = new Room(roomId, hostId, options);
    this.rooms.set(roomId, room);
    this.playerRooms.set(hostId, roomId);
    return room;
  }

  getRoom(roomId) {
    return this.rooms.get(roomId);
  }

  removeRoom(roomId) {
    const room = this.rooms.get(roomId);
    if (room) {
      for (const [socketId, rid] of this.playerRooms) {
        if (rid === roomId) {
          this.playerRooms.delete(socketId);
        }
      }
    }
    return this.rooms.delete(roomId);
  }

  findRoomByPlayer(socketId) {
    const roomId = this.playerRooms.get(socketId);
    return roomId ? this.rooms.get(roomId) : null;
  }

  addPlayerToRoom(roomId, socketId, playerInfo) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { success: false, error: '房间不存在' };
    }

    const result = room.addPlayer(socketId, playerInfo);
    if (result.success) {
      this.playerRooms.set(socketId, roomId);
    }
    return result;
  }

  removePlayerFromRoom(socketId) {
    const roomId = this.playerRooms.get(socketId);
    if (!roomId) return null;

    const room = this.rooms.get(roomId);
    if (room) {
      room.removePlayer(socketId);
      if (room.getPlayerCount() === 0) {
        this.removeRoom(roomId);
        return null;
      }
      if (room.hostId === socketId) {
        const nextPlayer = room.getPlayers()[0];
        if (nextPlayer) {
          room.hostId = nextPlayer.id;
        }
      }
    }

    this.playerRooms.delete(socketId);
    return roomId;
  }

  getPublicRooms() {
    return Array.from(this.rooms.values())
      .filter(r => r.state === 'waiting')
      .map(r => r.toJSON());
  }

  getRoomCount() {
    return this.rooms.size;
  }

  generateRoomId() {
    return uuidv4().substring(0, 8).toUpperCase();
  }
}
