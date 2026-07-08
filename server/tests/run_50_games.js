import { GameEngine, GAME_PHASES, GAME_MODES } from '../src/services/GameEngine.js';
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

const TRACKED_EVENTS = [
    'hero_select_start', 'hero_selected', 'hero_select_complete',
    'turn_start', 'turn_end', 'phase_change',
    'card_played', 'card_draw', 'card_use', 'card_shown',
    'cards_discarded', 'card_stolen', 'card_removed',
    'skill_activated', 'damage',
    'player_dying', 'player_death', 'heal', 'lose_hp',
    'judge_start', 'judge_result', 'judge_retouch',
    'equip_change', 'equip_effect', 'chain_change',
    'chain_unbind', 'wugu_cards',
    'player_flip', 'timing', 'player_response',
    'response_required', 'sha_dodged', 'discard_required',
    'game_end', 'damage_before', 'damage_after'
];

async function runOneGame(gameIndex) {
    const useIdentity = gameIndex % 2 === 0;
    const playerCount = useIdentity ? 4 : 2;

    const room = new MockRoom(`room-${gameIndex}`, {
        gameMode: useIdentity ? GAME_MODES.IDENTITY : GAME_MODES.FREE,
        heroSelectCount: 6
    });
    for (let i = 0; i < playerCount; i++) {
        room.addPlayer({ id: `p${i}`, nickname: `${useIdentity ? ['曹操','刘备','孙权','张角'][i] : ['关羽','吕布'][i]}`, isAI: true, socketId: `p${i}` });
    }

    const engine = new GameEngine();
    // fastMode：禁用所有决策延时，用于批量模拟测试（延时仅供实时 UI 显示用）
    engine.fastMode = true;
    const aiRunner = new AIGameRunner(engine, new Map(), { fastMode: true });

    const eventCounts = {};
    TRACKED_EVENTS.forEach(e => { eventCounts[e] = 0; });
    const skillUseCount = {};   // skillId → 次数
    const cardUseCount = {};    // cardKey → 次数
    const errorLogs = [];       // 收集 console.error
    const originalConsoleError = console.error;
    const errorCapture = (...args) => {
        const msg = args.map(a => typeof a === 'string' ? a : (a?.message || JSON.stringify(a))).join(' ');
        if (msg.includes('[AIBrain]') || msg.includes('[ActionDecisionEngine]') || msg.includes('[SkillRegistry]') || msg.includes('[GameEngine]') || msg.includes('Error') || msg.includes('error')) {
            errorLogs.push(msg.slice(0, 300));
        }
    };
    console.error = errorCapture;

    TRACKED_EVENTS.forEach(eventName => {
        engine.on(eventName, () => { eventCounts[eventName]++; });
    });
    engine.on('skill_activated', (data) => {
        const sid = data?.skillId || data?.skill || 'unknown';
        skillUseCount[sid] = (skillUseCount[sid] || 0) + 1;
    });
    engine.on('card_use', (data) => {
        const card = data?.card;
        const key = card?.key || card?.name || 'unknown';
        cardUseCount[key] = (cardUseCount[key] || 0) + 1;
    });
    engine.on('card_played', (data) => {
        const card = data?.card;
        const key = card?.key || card?.name || 'unknown';
        cardUseCount[key] = (cardUseCount[key] || 0) + 1;
    });

    let turnCount = 0;
    let playerDeathCount = 0;
    engine.on('turn_end', () => { turnCount++; });
    engine.on('player_death', () => { playerDeathCount++; });

    const MAX_WAIT = 120000;
    let timeoutId;
    let resolved = false;

    const gamePromise = new Promise((resolve) => {
        engine.on('game_end', (data) => {
            if (resolved) return;
            resolved = true;
            clearTimeout(timeoutId);
            console.error = originalConsoleError;
            resolve({ success: true, eventCounts, turnCount, winner: data.winner, playerDeathCount, mode: useIdentity ? 'ID' : 'FREE', players: playerCount, skillUseCount, cardUseCount, errorLogs });
        });
    });

    const timeoutPromise = new Promise((resolve) => {
        timeoutId = setTimeout(() => {
            if (resolved) return;
            resolved = true;
            const alive = engine.players.filter(p => !p.isDead);
            console.error = originalConsoleError;
            resolve({ success: false, error: `Timeout (${MAX_WAIT / 1000}s), alive=${alive.length}, phase=${engine.phase}`, eventCounts, turnCount, playerDeathCount, mode: useIdentity ? 'ID' : 'FREE', players: playerCount, skillUseCount, cardUseCount, errorLogs });
        }, MAX_WAIT);
    });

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
        }
    })();

    try {
        engine.initGame(room, 'random');
        for (const player of engine.players) {
            engine.aiSelectHero(player.id);
        }

        const result = await Promise.race([gamePromise, timeoutPromise]);
        runnerStopped = true;
        clearTimeout(timeoutId);

        try { await aiRunnerPromise; } catch (e) { /* ignore */ }

        engine.removeAllListeners();
        return { gameIndex, ...result };
    } catch (err) {
        runnerStopped = true;
        clearTimeout(timeoutId);
        console.error = originalConsoleError;
        engine.removeAllListeners();
        return { gameIndex, success: false, error: err.message, eventCounts, turnCount: 0, playerDeathCount: 0, skillUseCount, cardUseCount, errorLogs };
    }
}

async function main() {
    const TOTAL = parseInt(process.argv[2] || '50', 10);
    let passed = 0, failed = 0;
    const results = [];
    const startTime = Date.now();

    console.log(`\n${'='.repeat(60)}`);
    console.log(`  三国杀联机模式 ${TOTAL}次完整流程验证`);
    console.log(`  模式: 单数=FREE(2人) / 双数=IDENTITY(4人)`);
    console.log(`  开始: ${new Date().toISOString()}`);
    console.log(`${'='.repeat(60)}\n`);

    for (let i = 0; i < TOTAL; i++) {
        const gameStart = Date.now();
        console.log(`--- Game ${i + 1}/${TOTAL} (${i % 2 === 0 ? '2P FREE' : '4P ID'}) ---`);
        const result = await runOneGame(i + 1);
        results.push(result);

        const duration = ((Date.now() - gameStart) / 1000).toFixed(1);
        if (result.success) {
            passed++;
            console.log(`  PASS (${result.turnCount}t, ${result.playerDeathCount}死, ${duration}s)`);
        } else {
            failed++;
            console.error(`  FAIL (${result.turnCount}t, ${result.playerDeathCount}死, ${duration}s): ${result.error}`);
        }

        const elapsed = ((Date.now() - startTime) / 60000).toFixed(1);
        const eta = passed + failed > 0 ? ((Date.now() - startTime) / (passed + failed) * (TOTAL - passed - failed) / 60000).toFixed(1) : '?';
        console.log(`  [进度: ${passed + failed}/${TOTAL} | 已用: ${elapsed}min | 预计剩余: ${eta}min]`);
    }

    const totalTime = ((Date.now() - startTime) / 60000).toFixed(1);
    console.log(`\n${'='.repeat(60)}`);
    console.log(`  结果汇总`);
    console.log(`  通过: ${passed}/${TOTAL} (${(passed / TOTAL * 100).toFixed(1)}%)`);
    console.log(`  失败: ${failed}/${TOTAL} (${(failed / TOTAL * 100).toFixed(1)}%)`);
    console.log(`  总耗时: ${totalTime}分钟`);
    console.log(`${'='.repeat(60)}`);

    if (failed > 0) {
        const idFails = results.filter(r => !r.success && r.mode === 'ID');
        const freeFails = results.filter(r => !r.success && r.mode === 'FREE');
        console.log(`\n失败详情:`);
        if (freeFails.length > 0) {
            console.log(`  FREE模式失败 (${freeFails.length}局):`);
            freeFails.forEach(r => console.error(`    Game ${r.gameIndex}: ${r.error} (${r.turnCount}t, ${r.players}p)`));
        }
        if (idFails.length > 0) {
            console.log(`  IDENTITY模式失败 (${idFails.length}局):`);
            idFails.forEach(r => console.error(`    Game ${r.gameIndex}: ${r.error} (${r.turnCount}t, ${r.players}p)`));
        }
    }

    if (passed > 0) {
        const all = results.filter(r => r.success);
        const avg = all.reduce((s, r) => s + r.turnCount, 0) / passed;
        const min = Math.min(...all.map(r => r.turnCount));
        const max = Math.max(...all.map(r => r.turnCount));
        console.log(`\n通过局统计:`);
        console.log(`  平均回合: ${avg.toFixed(1)} | 最少: ${min} | 最多: ${max}`);

        const freePassed = all.filter(r => r.mode === 'FREE');
        const idPassed = all.filter(r => r.mode === 'ID');
        if (freePassed.length > 0) {
            const favg = freePassed.reduce((s, r) => s + r.turnCount, 0) / freePassed.length;
            console.log(`  FREE(2人) 平均: ${favg.toFixed(1)}回合`);
        }
        if (idPassed.length > 0) {
            const iavg = idPassed.reduce((s, r) => s + r.turnCount, 0) / idPassed.length;
            console.log(`  IDENTITY(4人) 平均: ${iavg.toFixed(1)}回合`);
        }
    }

    const totals = {};
    TRACKED_EVENTS.forEach(e => { totals[e] = 0; });
    results.forEach(r => {
        if (r.eventCounts) TRACKED_EVENTS.forEach(e => { totals[e] += (r.eventCounts[e] || 0); });
    });

    let triggered = 0;
    console.log(`\n事件触发统计 (总计):`);
    TRACKED_EVENTS.forEach(e => {
        if (totals[e] > 0) {
            console.log(`  ${e}: ${totals[e]}`);
            triggered++;
        }
    });

    const missing = TRACKED_EVENTS.filter(e => totals[e] === 0);
    if (missing.length > 0) {
        console.log(`\n⚠ 未触发事件 (${missing.length}/${TRACKED_EVENTS.length}):`);
        missing.forEach(e => console.log(`  - ${e}`));
    }

    console.log(`\n事件覆盖率: ${triggered}/${TRACKED_EVENTS.length} (${(triggered / TRACKED_EVENTS.length * 100).toFixed(1)}%)`);

    // ===== 技能使用统计 =====
    const totalSkillUse = {};
    results.forEach(r => {
        if (r.skillUseCount) {
            for (const [sid, cnt] of Object.entries(r.skillUseCount)) {
                totalSkillUse[sid] = (totalSkillUse[sid] || 0) + cnt;
            }
        }
    });
    console.log(`\n技能使用统计 (总计 ${Object.keys(totalSkillUse).length} 种技能):`);
    Object.entries(totalSkillUse).sort((a, b) => b[1] - a[1]).forEach(([sid, cnt]) => {
        console.log(`  ${sid.padEnd(20)} ${cnt}`);
    });

    // ===== 卡牌使用统计 =====
    const totalCardUse = {};
    results.forEach(r => {
        if (r.cardUseCount) {
            for (const [key, cnt] of Object.entries(r.cardUseCount)) {
                totalCardUse[key] = (totalCardUse[key] || 0) + cnt;
            }
        }
    });
    console.log(`\n卡牌使用统计 (总计 ${Object.keys(totalCardUse).length} 种卡牌):`);
    Object.entries(totalCardUse).sort((a, b) => b[1] - a[1]).forEach(([key, cnt]) => {
        console.log(`  ${key.padEnd(15)} ${cnt}`);
    });

    // ===== 收集的错误日志 =====
    const allErrorLogs = [];
    results.forEach(r => {
        if (r.errorLogs && r.errorLogs.length > 0) {
            r.errorLogs.forEach(msg => allErrorLogs.push({ game: r.gameIndex, msg }));
        }
    });
    if (allErrorLogs.length > 0) {
        console.log(`\n⚠ 捕获错误日志 (${allErrorLogs.length} 条):`);
        // 去重统计
        const msgCount = {};
        allErrorLogs.forEach(e => {
            const key = e.msg.slice(0, 150);
            msgCount[key] = (msgCount[key] || 0) + 1;
        });
        Object.entries(msgCount).sort((a, b) => b[1] - a[1]).slice(0, 30).forEach(([msg, cnt]) => {
            console.log(`  [${cnt}次] ${msg}`);
        });
        if (Object.keys(msgCount).length > 30) {
            console.log(`  ... 还有 ${Object.keys(msgCount).length - 30} 种错误未显示`);
        }
    } else {
        console.log(`\n✓ 无错误日志`);
    }

    console.log(`\n结束: ${new Date().toISOString()}`);
    console.log(`${'='.repeat(60)}\n`);

    process.exit(failed > 0 ? 1 : 0);
}

main().catch(err => {
    console.error('Fatal:', err);
    process.exit(1);
});