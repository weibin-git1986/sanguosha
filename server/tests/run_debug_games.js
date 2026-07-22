/**
 * 运行 3 局完整 AI 对局，保存完整日志到文件用于人工分析
 *
 * 用法：node tests/run_debug_games.js
 * 输出：tests/output_debug_game_N.txt（N=1,2,3）
 */
import { GameEngine, GAME_PHASES } from '../src/services/GameEngine.js';
import { AIGameRunner } from '../src/services/AIBrain.js';
import { HERO_DATABASE } from '../src/config/heroes.js';
import { writeFileSync } from 'fs';

const MODES = [
    { label: 'ID_8P', mode: 'identity', playerCount: 8 },
    { label: 'ID_5P', mode: 'identity', playerCount: 5 },
    { label: 'FREE_3P', mode: 'free', playerCount: 3 }
];

async function runOneGame(plan, gameIndex) {
    // 捕获所有 console 输出
    const logs = [];
    const originalConsoleLog = console.log;
    const originalConsoleWarn = console.warn;
    const originalConsoleError = console.error;
    console.log = (...args) => {
        const line = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
        logs.push(line);
    };
    console.warn = (...args) => {
        const line = '[WARN] ' + args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
        logs.push(line);
    };
    console.error = (...args) => {
        const line = '[ERROR] ' + args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
        logs.push(line);
    };

    // 仿照 test_custom_heroes.js 的初始化方式
    const room = `debug_room_${gameIndex}`;
    const engine = new GameEngine();
    engine.fastMode = true;
    const aiRunner = new AIGameRunner(engine, new Map(), { fastMode: true });

    // 玩家加入
    for (let i = 0; i < plan.playerCount; i++) {
        engine.addPlayer({
            id: `ai_${room}_${i}`,
            nickname: `AI${i}`,
            isAI: true,
            socketId: `ai_${room}_${i}`
        });
    }

    const MAX_WAIT = 180000;
    let timeoutId;
    let resolved = false;
    let turnCount = 0;

    const gamePromise = new Promise((resolve) => {
        engine.on('game_end', (data) => {
            if (resolved) return;
            resolved = true;
            clearTimeout(timeoutId);
            resolve({ success: true, turnCount, winner: data.winner });
        });
    });

    const timeoutPromise = new Promise((resolve) => {
        timeoutId = setTimeout(() => {
            if (resolved) return;
            resolved = true;
            const alive = engine.players.filter(p => !p.isDead);
            resolve({ success: false, error: `Timeout, alive=${alive.length}, phase=${engine.phase}`, turnCount });
        }, MAX_WAIT);
    });

    engine.on('turn_end', () => { turnCount++; });

    let runnerStopped = false;
    const aiRunnerPromise = (async () => {
        await new Promise(r => setTimeout(r, 100));
        try {
            while (engine.gameState === 'playing' && !runnerStopped && !resolved) {
                const currentPlayer = engine.getCurrentPlayer();
                if (!currentPlayer || !currentPlayer.isAI) break;
                await aiRunner.runAITurnForPlayer(currentPlayer);
            }
        } catch (err) {
            runnerStopped = true;
            logs.push('[FATAL runner] ' + (err?.stack || err?.message || String(err)));
        }
    })();

    let gameResult = null;
    try {
        engine.initGame(room, 'random');

        // 让 AI 选将
        if (engine.phase === GAME_PHASES.HERO_SELECT) {
            for (const p of engine.players) {
                if (!engine.heroSelectResults?.has(p.id)) {
                    engine.aiSelectHero(p.id);
                }
            }
        }

        gameResult = await Promise.race([gamePromise, timeoutPromise]);
        runnerStopped = true;
        clearTimeout(timeoutId);
        try { await aiRunnerPromise; } catch (e) { /* ignore */ }
        engine.removeAllListeners();
    } catch (e) {
        logs.push('[FATAL] ' + (e?.stack || e?.message || String(e)));
    } finally {
        console.log = originalConsoleLog;
        console.warn = originalConsoleWarn;
        console.error = originalConsoleError;
    }

    const outputFile = `tests/output_debug_game_${gameIndex}.txt`;
    const header = `===== Game ${gameIndex} [${plan.label}] =====\n` +
                   `Result: ${JSON.stringify(gameResult?.success ? `winner=${gameResult.winner}` : gameResult?.error || 'no_winner')}\n` +
                   `Turns: ${gameResult?.turnCount || 0}\n` +
                   `${'='.repeat(70)}\n\n`;
    writeFileSync(outputFile, header + logs.join('\n') + '\n', 'utf-8');
    return { outputFile, turnCount: gameResult?.turnCount || 0, logs: logs.length, success: gameResult?.success };
}

async function main() {
    console.log('开始运行 3 局调试对局...');
    for (let i = 0; i < MODES.length; i++) {
        const plan = MODES[i];
        console.log(`Game ${i + 1}/3 [${plan.label}] 开始...`);
        const start = Date.now();
        const result = await runOneGame(plan, i + 1);
        const duration = ((Date.now() - start) / 1000).toFixed(1);
        console.log(`Game ${i + 1}/3 [${plan.label}] 完成 (${duration}s, ${result.turnCount}t, ${result.logs}行日志, success=${result.success}) → ${result.outputFile}`);
    }
    console.log('全部完成');
}

main().catch(e => {
    console.error('主流程异常:', e);
    process.exit(1);
});
