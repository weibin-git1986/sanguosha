import { GameEngine, GAME_MODES } from '../src/services/GameEngine.js';
import { HERO_DATABASE } from '../src/config/heroes.js';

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

console.log('=== 调试initializePlayerHero ===\n');
console.log('HERO_DATABASE keys:', Object.keys(HERO_DATABASE).slice(0, 10));
console.log('HERO_DATABASE.liubei:', HERO_DATABASE['liubei'] ? 'exists' : 'NOT FOUND');
console.log('HERO_DATABASE.huangyueying:', HERO_DATABASE['huangyueying'] ? 'exists' : 'NOT FOUND');

const room = new MockRoom('debug-2', {
    gameMode: GAME_MODES.IDENTITY,
    heroSelectCount: 6,
    isDualHeroMode: true,
    dualHeroSubMode: 'normal'
});

for (let i = 0; i < 4; i++) {
    room.addPlayer({ id: `p${i}`, nickname: `玩家${i}`, isAI: true, socketId: `p${i}` });
}

const engine = new GameEngine();
engine.initGame(room, 'random');

console.log('\n--- 手动选将测试 ---');
const heroKeys = ['liubei', 'guanyu'];
console.log(`Calling handleHeroSelect(p0, liubei)...`);
const result1 = engine.handleHeroSelect('p0', 'liubei');
console.log(`Result1:`, result1);
console.log(`After 1st: isDualHeroMode=${engine.players[0].isDualHeroMode}, heroKeys=`, engine.players[0].heroKeys);

console.log(`\nCalling handleHeroSelect(p0, guanyu)...`);
const result2 = engine.handleHeroSelect('p0', 'guanyu');
console.log(`Result2:`, result2);
console.log(`After 2nd: isDualHeroMode=${engine.players[0].isDualHeroMode}, heroKeys=`, engine.players[0].heroKeys);
console.log(`After 2nd: hp=${engine.players[0].hp}, maxHp=${engine.players[0].maxHp}`);
console.log(`After 2nd: heroes=`, engine.players[0].heroes ? engine.players[0].heroes.map(h => h.key) : 'none');
console.log(`After 2nd: skills=`, engine.players[0].skills ? engine.players[0].skills.map(s => s.name) : 'none');

process.exit(0);
