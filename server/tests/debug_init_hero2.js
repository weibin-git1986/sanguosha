import { GameEngine, GAME_MODES } from '../src/services/GameEngine.js';

class MockRoom {
    constructor(id, options = {}) {
        this.id = id;
        this.options = options;
        this.players = [];
    }
    addPlayer(playerData) {
        this.players.push({ ...playerData, id: playerData.id });
    }
    getPlayers() { return this.players; }
    getAIPlayers() { return this.players.filter(p => p.isAI); }
}

const room = new MockRoom('debug-3', {
    gameMode: GAME_MODES.IDENTITY,
    heroSelectCount: 6,
    isDualHeroMode: true,
    dualHeroSubMode: 'normal'
});

for (let i = 0; i < 4; i++) {
    room.addPlayer({ id: `p${i}`, nickname: `玩家${i}`, isAI: true, socketId: `p${i}` });
}

const engine = new GameEngine();

const origHandleDualHeroSelect = engine.handleDualHeroSelect.bind(engine);
engine.handleDualHeroSelect = function(playerId, heroKey, player, candidates) {
    const result = origHandleDualHeroSelect(playerId, heroKey, player, candidates);
    const currentStep = engine.heroSelectStep.get(playerId) || 0;
    console.log(`[DEBUG] After handleDualHeroSelect: playerId=${playerId}, currentStep=${currentStep}, heroesPerPlayer=${engine.heroesPerPlayer}, isDualHeroMode=${player.isDualHeroMode}, heroKeys=`, player.heroKeys);
    return result;
};

const origInitializePlayerHero = engine.initializePlayerHero.bind(engine);
engine.initializePlayerHero = function(player, playerData) {
    console.log(`[DEBUG] initializePlayerHero CALLED! player=${player.name}, heroKeys=`, playerData.heroKeys, `isDualHeroMode=${playerData.isDualHeroMode}`);
    return origInitializePlayerHero(player, playerData);
};

engine.initGame(room, 'random');

console.log('\n--- 手动选将 ---');
engine.handleHeroSelect('p0', 'liubei');
console.log(`After 1st: isDualHeroMode=${engine.players[0].isDualHeroMode}, heroKeys=`, engine.players[0].heroKeys);

engine.handleHeroSelect('p0', 'guanyu');
console.log(`After 2nd: isDualHeroMode=${engine.players[0].isDualHeroMode}, heroKeys=`, engine.players[0].heroKeys);
console.log(`After 2nd: hp=${engine.players[0].hp}, maxHp=${engine.players[0].maxHp}`);

process.exit(0);
