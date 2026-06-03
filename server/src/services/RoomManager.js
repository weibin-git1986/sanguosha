import { v4 as uuidv4 } from 'uuid';
import { HERO_DATABASE } from '../config/heroes.js';

// Helper function to get random hero keys
function getRandomHeroKeys(count) {
  const allHeroKeys = Object.keys(HERO_DATABASE);
  const shuffled = [...allHeroKeys].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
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
    if (this.players.size >= this.options.maxPlayers) {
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
    if (this.players.size < 2) return false;
    return Array.from(this.players.values()).every(p => p.isReady || p.isAI);
  }

  allHumansReady() {
    const humans = Array.from(this.players.values()).filter(p => !p.isAI);
    return humans.every(p => p.isReady);
  }

  canStartGame() {
    const humanPlayers = Array.from(this.players.values()).filter(p => !p.isAI);
    const aiPlayers = Array.from(this.players.values()).filter(p => p.isAI);
    const totalPlayers = this.players.size;

    if (totalPlayers < 1) return false;
    if (humanPlayers.length < 1) return false;

    return humanPlayers.every(p => p.isReady);
  }

  fillWithAI(aiCount, aiNames = []) {
    const currentCount = this.players.size;
    const needed = Math.min(aiCount, this.options.maxPlayers - currentCount);

    const defaultAiNames = [
      '水镜先生', '常胜将军', '白马将军', '银甲武士', '铁面先锋', '玉面侠客', '神算子', '虎痴公子'
    ];
    // const heroKeys = ['zhangfei', 'guanyu', 'zhaoyun', 'machao', 'huangzhong', 'weKEY', 'sunquan', 'ganning'];
    //   '水镜先生', '常胜将军', '白马将军', '银甲武士', '铁面先锋', '玉面侠客', '神算子', '虎痴公子'
    ;


    // Get random hero keys for all AI players
    const randomHeroKeys = getRandomHeroKeys(needed);

    for (let i = 0; i < needed; i++) {
      const aiId = `ai_${this.id}_${Date.now()}_${i}`;
      const aiName = aiNames[i] || defaultAiNames[i % defaultAiNames.length];
      const heroKey = randomHeroKeys[i];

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
