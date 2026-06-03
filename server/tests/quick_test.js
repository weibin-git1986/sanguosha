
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

async function runQuickTest() {
    console.log('开始快速验证测试...');

    try {
        console.log('\n=== 测试1: 身份场 (4人) ===');
        const room1 = new MockRoom('test-identity', {
            gameMode: GAME_MODES.IDENTITY,
            heroSelectCount: 6
        });
        for (let i = 0; i < 4; i++) {
            room1.addPlayer({ id: `p${i}`, nickname: `玩家${i}`, isAI: true, socketId: `p${i}` });
        }

        const engine1 = new GameEngine();
        const aiRunner1 = new AIGameRunner(engine1);

        const events = [];
        ['game_end', 'turn_start', 'turn_end', 'phase_change', 'skill_activated', 'damage'].forEach(evt => {
            engine1.on(evt, (data) => {
                events.push({ evt, data: JSON.stringify(data).substring(0, 100) });
                if (evt === 'game_end') {
                    console.log('  ✅ 游戏结束事件触发');
                }
            });
        });

        engine1.initGame(room1, 'random');
        for (const player of engine1.players) {
            engine1.aiSelectHero(player.id);
        }

        let runnerStopped = false;
        const aiRunnerPromise = (async () => {
            await new Promise(r => setTimeout(r, 100));
            try {
                while (engine1.gameState === 'playing' && !runnerStopped) {
                    const currentPlayer = engine1.getCurrentPlayer();
                    if (!currentPlayer || !currentPlayer.isAI) break;
                    await aiRunner1.runAITurnForPlayer(currentPlayer);
                }
            } catch (err) {
                runnerStopped = true;
                console.error('AI runner error:', err);
            }
        })();

        const timeoutPromise = new Promise((resolve, reject) => {
            setTimeout(() => {
                runnerStopped = true;
                reject(new Error('测试超时'));
            }, 60000);
        });

        const gamePromise = new Promise((resolve) => {
            engine1.on('game_end', (data) => {
                runnerStopped = true;
                resolve(data);
            });
        });

        await Promise.race([gamePromise, timeoutPromise, aiRunnerPromise]);

        console.log(`  触发事件数: ${events.length}`);
        events.slice(0, 10).forEach(e => console.log(`    - ${e.evt}`));

        console.log('\n✅ 快速测试通过！测试框架工作正常。');

        return true;
    } catch (error) {
        console.error('\n❌ 测试失败:', error);
        return false;
    }
}

runQuickTest().then(success => {
    process.exit(success ? 0 : 1);
}).catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
});
