import { GameEngine, GAME_MODES } from '../src/services/GameEngine.js';
import { AIGameRunner } from '../src/services/AIGameRunner.js';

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

const results = {
    totalGames: 0,
    successfulGames: 0,
    failedGames: 0,
    gamesByMode: {},
    bugsFound: []
};

function log(message, detail = '') {
    const timestamp = new Date().toISOString();
    console.log(`[${timestamp}] ${message}${detail ? ' - ' + detail : ''}`);
}

function recordBug(gameIndex, mode, category, description, detail = '') {
    const bug = {
        id: results.bugsFound.length + 1,
        gameIndex,
        mode,
        category,
        description,
        detail,
        timestamp: new Date().toISOString()
    };
    results.bugsFound.push(bug);
    console.error(`  ❌ BUG #${bug.id}: ${description}`);
}

async function runOneGame(gameIndex, mode, isDualHero) {
    const modeLabel = `${mode === GAME_MODES.IDENTITY ? '身份场' : '2v2场'}${isDualHero ? '(双武将)' : ''}`;
    log(`=== 开始第 ${gameIndex} 局: ${modeLabel} ===`);

    const room = new MockRoom(`full_test_${gameIndex}`, {
        gameMode: mode,
        heroSelectCount: 6,
        isDualHeroMode: isDualHero,
        dualHeroSubMode: isDualHero ? 'mingzhu' : null
    });

    const playerCount = 4;
    const names = ['曹操', '刘备', '孙权', '司马懿'];
    for (let i = 0; i < playerCount; i++) {
        room.addPlayer({
            id: `p${i}`,
            nickname: names[i],
            isAI: true,
            socketId: `p${i}`
        });
    }

    const engine = new GameEngine();
    const aiRunner = new AIGameRunner(engine);

    const eventCounts = {};
    const importantEvents = ['turn_start', 'turn_end', 'phase_change', 'skill_activated',
                            'damage', 'heal', 'player_dying', 'player_death', 'judge_start', 'judge_result'];
    importantEvents.forEach(evt => { eventCounts[evt] = 0; });

    importantEvents.forEach(eventName => {
        engine.on(eventName, () => {
            eventCounts[eventName]++;
        });
    });

    let turnCount = 0;
    let deathCount = 0;
    engine.on('turn_end', () => { turnCount++; });
    engine.on('player_death', () => { deathCount++; });

    const MAX_GAME_TIME = 300000;
    let resolved = false;
    let timeoutId;

    const gamePromise = new Promise((resolve) => {
        engine.on('game_end', (result) => {
            if (resolved) return;
            resolved = true;
            clearTimeout(timeoutId);
            resolve({ success: true, result, eventCounts, turnCount, deathCount });
        });
    });

    const timeoutPromise = new Promise((resolve) => {
        timeoutId = setTimeout(() => {
            if (resolved) return;
            resolved = true;
            resolve({
                success: false,
                error: '游戏超时 (5分钟)',
                eventCounts,
                turnCount,
                deathCount
            });
        }, MAX_GAME_TIME);
    });

    try {
        engine.initGame(room, 'random');
        for (const player of engine.players) {
            engine.aiSelectHero(player.id);
        }

        let runnerStopped = false;
        const aiLoop = async () => {
            await new Promise(r => setTimeout(r, 100));
            try {
                while (engine.gameState === 'playing' && !runnerStopped && !resolved) {
                    const currentPlayer = engine.getCurrentPlayer();
                    if (!currentPlayer || !currentPlayer.isAI) break;
                    await aiRunner.runAITurnForPlayer(currentPlayer);
                }
            } catch (err) {
                runnerStopped = true;
                log('AI执行错误', err.message);
                recordBug(gameIndex, modeLabel, 'AI', 'AI执行异常', err.message);
            }
        };
        aiLoop();

        const finalResult = await Promise.race([gamePromise, timeoutPromise]);

        runnerStopped = true;
        clearTimeout(timeoutId);
        engine.removeAllListeners();

        if (isDualHero) {
            const dualHeroPlayers = engine.players.filter(p => p.isDualHeroMode && p.heroKeys && p.heroKeys.length === 2);
            if (dualHeroPlayers.length !== playerCount) {
                recordBug(gameIndex, modeLabel, '双武将',
                        `只有 ${dualHeroPlayers.length}/${playerCount} 个玩家正确处于双武将状态`);
            }
        }

        if (!eventCounts['turn_start'] || eventCounts['turn_start'] === 0) {
            recordBug(gameIndex, modeLabel, '通知', '没有触发turn_start事件');
        }
        if (!eventCounts['turn_end'] || eventCounts['turn_end'] === 0) {
            recordBug(gameIndex, modeLabel, '通知', '没有触发turn_end事件');
        }

        const gameModeKey = modeLabel;
        if (!results.gamesByMode[gameModeKey]) {
            results.gamesByMode[gameModeKey] = { total: 0, successful: 0, failed: 0 };
        }
        results.gamesByMode[gameModeKey].total++;

        if (finalResult.success) {
            results.successfulGames++;
            results.gamesByMode[gameModeKey].successful++;
            log(`✓ 第 ${gameIndex} 局 ${modeLabel} 成功`, `回合数: ${finalResult.turnCount}, 死亡: ${finalResult.deathCount}`);
        } else {
            results.failedGames++;
            results.gamesByMode[gameModeKey].failed++;
            recordBug(gameIndex, modeLabel, '完整游戏', finalResult.error);
        }

        return finalResult;
    } catch (err) {
        recordBug(gameIndex, modeLabel, '初始化', `游戏初始化异常: ${err.message}`);
        return { success: false, error: err.message };
    }
}

async function main() {
    log('=== 三国杀联机模式全面系统测试 ===\n');

    const testPlan = [
        { mode: GAME_MODES.IDENTITY, dualHero: false, count: 10, name: '身份场单武将' },
        { mode: GAME_MODES.IDENTITY, dualHero: true, count: 10, name: '身份场双武将' },
        { mode: GAME_MODES.MODE_2V2, dualHero: false, count: 10, name: '2v2场单武将' },
        { mode: GAME_MODES.MODE_2V2, dualHero: true, count: 10, name: '2v2场双武将' }
    ];

    const startTime = Date.now();
    let gameIndex = 1;

    for (const test of testPlan) {
        log(`\n=== 开始测试组: ${test.name} (${test.count}局) ===`);

        for (let i = 0; i < test.count; i++) {
            await runOneGame(gameIndex++, test.mode, test.dualHero);
            await new Promise(r => setTimeout(r, 200));
        }
    }

    results.totalGames = gameIndex - 1;

    const totalTime = Math.round((Date.now() - startTime) / 1000);
    const minutes = Math.floor(totalTime / 60);
    const seconds = totalTime % 60;

    log('\n' + '='.repeat(70));
    log('测试总结');
    log('='.repeat(70));
    log(`总游戏数: ${results.totalGames}`);
    log(`成功: ${results.successfulGames} (${(results.successfulGames/results.totalGames*100).toFixed(1)}%)`);
    log(`失败: ${results.failedGames}`);
    log(`总耗时: ${minutes}分${seconds}秒`);

    if (Object.keys(results.gamesByMode).length > 0) {
        log('\n按模式统计:');
        for (const [mode, stats] of Object.entries(results.gamesByMode)) {
            log(`  ${mode}: ${stats.successful}/${stats.total} 成功`);
        }
    }

    if (results.bugsFound.length > 0) {
        log('\n发现的 Bug:');
        for (const bug of results.bugsFound) {
            log(`  #${bug.id} [${bug.category}] (Game${bug.gameIndex}/${bug.mode}): ${bug.description}`);
        }
    }

    log('\n测试完成!');

    process.exit(results.bugsFound.length > 0 ? 1 : 0);
}

main().catch(err => {
    console.error('测试程序异常:', err);
    process.exit(1);
});
