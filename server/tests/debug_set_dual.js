import { GameEngine, GAME_MODES } from '../src/services/GameEngine.js';
import { Player } from '../src/models/Player.js';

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

const room = new MockRoom('debug-4', {
    gameMode: GAME_MODES.IDENTITY,
    heroSelectCount: 6,
    isDualHeroMode: true,
    dualHeroSubMode: 'normal'
});

for (let i = 0; i < 4; i++) {
    room.addPlayer({ id: `p${i}`, nickname: `玩家${i}`, isAI: true, socketId: `p${i}` });
}

const engine = new GameEngine();

const player = engine.players[0];
const origSetDualHeroes = player.setDualHeroes.bind(player);
player.setDualHeroes = function(primary, secondary, subMode) {
    console.log(`[DEBUG] setDualHeroes CALLED! primary=${primary.id}, secondary=${secondary.id}, subMode=${subMode}`);
    const result = origSetDualHeroes(primary, secondary, subMode);
    console.log(`[DEBUG] setDualHeroes DONE! isDualHeroMode=${player.isDualHeroMode}, heroKeys=`, player.heroKeys, `hp=${player.hp}, maxHp=${player.maxHp}`);
    return result;
};

engine.initGame(room, 'random');

console.log('\n--- 手动选将 ---');
engine.handleHeroSelect('p0', 'liubei');
engine.handleHeroSelect('p0', 'guanyu');
console.log(`Final: isDualHeroMode=${player.isDualHeroMode}, heroKeys=`, player.heroKeys, `hp=${player.hp}, maxHp=${player.maxHp}`);
console.log(`Final: heroes=`, player.heroes ? player.heroes.map(h => h.key) : 'none');
console.log(`Final: skills=`, player.skills ? player.skills.map(s => s.name) : 'none');

process.exit(0);
