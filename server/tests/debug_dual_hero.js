import { GameEngine, GAME_MODES } from '../src/services/GameEngine.js';
import { AIGameRunner } from '../src/services/AIBrain.js';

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

async function runTest() {
    console.log('=== 双武将模式选将调试测试 ===\n');

    const room = new MockRoom('debug-1', {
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

    console.log('\n--- 开始选将 ---');
    for (const player of engine.players) {
        console.log(`  Before: player=${player.name}, isDualHeroMode=${player.isDualHeroMode}, heroKey=${player.heroKey}, heroKeys=`, player.heroKeys, `hp=${player.hp}, maxHp=${player.maxHp}`);
    }

    for (const player of engine.players) {
        engine.aiSelectHero(player.id);
    }

    console.log('\n--- 第1轮选将后 ---');
    for (const player of engine.players) {
        console.log(`  After1: player=${player.name}, isDualHeroMode=${player.isDualHeroMode}, heroKey=${player.heroKey}, heroKeys=`, player.heroKeys, `hp=${player.hp}, maxHp=${player.maxHp}`);
    }

    for (const player of engine.players) {
        engine.aiSelectHero(player.id);
    }

    console.log('\n--- 第2轮选将后 ---');
    for (const player of engine.players) {
        console.log(`  After2: player=${player.name}, isDualHeroMode=${player.isDualHeroMode}, heroKey=${player.heroKey}, heroKeys=`, player.heroKeys, `hp=${player.hp}, maxHp=${player.maxHp}`);
        if (player.heroes) {
            console.log(`    heroes:`, player.heroes.map(h => ({ key: h.key, status: h.status, slot: h.slot })));
        }
        if (player.skills) {
            console.log(`    skills:`, player.skills.map(s => s.name));
        }
    }

    console.log('\n--- 测试完成 ---');
    process.exit(0);
}

runTest().catch(err => {
    console.error('Fatal:', err);
    process.exit(1);
});
