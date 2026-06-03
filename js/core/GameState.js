// 游戏状态管理 — 从 Game.js 拆分出的状态层
// 集中管理所有游戏状态，提供查询和序列化接口

class GameState {
    constructor() {
        // 核心游戏状态
        this.players = [];
        this.deck = null;
        this.currentPlayerIndex = 0;
        this.turnCount = 1;
        this.roundStartIndex = 0;
        this.gameStatus = 'waiting';  // 'waiting' | 'playing' | 'ended'
        this.phase = '';
        this.turnTimer = null;
        this.turnTimeLeft = 60;

        // 卡牌/选择状态
        this.selectedCard = null;
        this.selectedTarget = null;
        this.skillTargets = [];
        this.skillStep = 0;
        this.activeSkill = null;

        // 游戏模式配置
        this.gameMode = 'free';
        this.identityPlayerCount = 4;
        this.identityConfig = {
            2: { lord: 1, loyalist: 0, rebel: 1, traitor: 0 },
            3: { lord: 1, loyalist: 0, rebel: 1, traitor: 1 },
            4: { lord: 1, loyalist: 0, rebel: 2, traitor: 1 },
            5: { lord: 1, loyalist: 1, rebel: 2, traitor: 1 },
            6: { lord: 1, loyalist: 1, rebel: 3, traitor: 1 },
            7: { lord: 1, loyalist: 2, rebel: 3, traitor: 1 },
            8: { lord: 1, loyalist: 2, rebel: 4, traitor: 1 }
        };
        this.identitySubMode = null;
        this.playerIdentity = null;
        this.teamsAssigned = false;

        // 双武将模式
        this.isDualHeroMode = false;
        this.heroesPerPlayer = 1;
        this.dualHeroSubMode = null;

        // 联机模式
        this.isOnlineMode = false;
        this.roomId = null;
        this.localPlayerId = null;
        this.playerSlotMap = {};
        this.playerPositionMap = {};
    }

    // ========== 玩家查询 ==========

    getPlayer(playerId) {
        return this.players.find(p => p.id === playerId) || null;
    }

    getCurrentPlayer() {
        return this.players[this.currentPlayerIndex] || null;
    }

    getAlivePlayers() {
        return this.players.filter(p => !p.isDead);
    }

    getAliveCount() {
        return this.players.filter(p => !p.isDead).length;
    }

    getPlayerIndex(playerId) {
        return this.players.findIndex(p => p.id === playerId);
    }

    // ========== 阶段管理 ==========

    setPhase(phase) {
        this.phase = phase;
    }

    getPhase() {
        return this.phase;
    }

    isPhase(phase) {
        return this.phase === phase;
    }

    // ========== 游戏状态 ==========

    isPlaying() {
        return this.gameStatus === 'playing';
    }

    isEnded() {
        return this.gameStatus === 'ended';
    }

    isWaiting() {
        return this.gameStatus === 'waiting';
    }

    setGameStatus(status) {
        this.gameStatus = status;
    }

    // ========== 回合管理 ==========

    getTurnCount() {
        return this.turnCount;
    }

    incrementTurn() {
        this.turnCount++;
    }

    resetTurns() {
        this.turnCount = 1;
        this.currentPlayerIndex = 0;
        this.roundStartIndex = 0;
    }

    // ========== 模式配置 ==========

    setGameMode(mode) {
        this.gameMode = mode;
    }

    getIdentityCount(roleKey) {
        const config = this.identityConfig[this.identityPlayerCount];
        return config ? (config[roleKey] || 0) : 0;
    }

    // ========== 联机状态 ==========

    setOnlineMode(roomId, localPlayerId) {
        this.isOnlineMode = true;
        this.roomId = roomId;
        this.localPlayerId = localPlayerId;
    }

    clearOnlineMode() {
        this.isOnlineMode = false;
        this.roomId = null;
        this.localPlayerId = null;
    }

    isLocalPlayer(playerId) {
        return this.isOnlineMode && playerId === this.localPlayerId;
    }

    // ========== 重置 ==========

    reset() {
        this.players = [];
        this.deck = null;
        this.currentPlayerIndex = 0;
        this.turnCount = 1;
        this.roundStartIndex = 0;
        this.gameStatus = 'waiting';
        this.phase = '';
        this.selectedCard = null;
        this.selectedTarget = null;
        this.skillTargets = [];
        this.skillStep = 0;
        this.activeSkill = null;
        this.turnTimer = null;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GameState };
}
