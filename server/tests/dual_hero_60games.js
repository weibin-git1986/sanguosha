import { GameEngine, GAME_PHASES, GAME_MODES } from '../src/services/GameEngine.js';
import { AIGameRunner } from '../src/services/AIBrain.js';
import fs from 'fs';
import path from 'path';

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
    'skill_activated', 'damage', 'damage_before', 'damage_after',
    'player_dying', 'player_death', 'heal', 'lose_hp',
    'judge_start', 'judge_result', 'judge_retouch',
    'equip_change', 'equip_effect', 'chain_change',
    'chain_unbind', 'wugu_cards',
    'player_flip', 'timing', 'player_response',
    'response_required', 'sha_dodged', 'discard_required',
    'game_end', 'card_transfer'
];

const bugs = [];
let bugId = 0;

function reportBug(gameIndex, mode, category, description, detail = '') {
    bugId++;
    bugs.push({ id: bugId, gameIndex, mode, category, description, detail });
    console.log(`  ❌ BUG #${bugId} [${mode}/${category}]: ${description}${detail ? ' - ' + detail : ''}`);
}

function verifyGameEvents(eventCounts, gameIndex, mode, turnCount, playerDeathCount) {
    if (turnCount === 0) {
        reportBug(gameIndex, mode, '流程', '游戏0回合结束，可能未正常执行');
    }

    if (!eventCounts['turn_start'] || eventCounts['turn_start'] === 0) {
        reportBug(gameIndex, mode, '通知', 'turn_start事件未触发');
    }
    if (!eventCounts['phase_change'] || eventCounts['phase_change'] === 0) {
        reportBug(gameIndex, mode, '通知', 'phase_change事件未触发');
    }
    if (!eventCounts['card_draw'] || eventCounts['card_draw'] === 0) {
        reportBug(gameIndex, mode, '通知', 'card_draw事件未触发，摸牌阶段可能未执行');
    }

    if (playerDeathCount > 0) {
        if (!eventCounts['player_dying'] || eventCounts['player_dying'] === 0) {
            reportBug(gameIndex, mode, '时点', '有角色死亡但player_dying事件未触发');
        }
    }

    if (eventCounts['damage'] > 0) {
        if (!eventCounts['damage_before'] || eventCounts['damage_before'] === 0) {
            reportBug(gameIndex, mode, '时点', '有伤害但damage_before事件未触发');
        }
        if (!eventCounts['damage_after'] || eventCounts['damage_after'] === 0) {
            reportBug(gameIndex, mode, '时点', '有伤害但damage_after事件未触发');
        }
    }

    if (eventCounts['skill_activated'] > 0 && (!eventCounts['timing'] || eventCounts['timing'] === 0)) {
        reportBug(gameIndex, mode, '时点', '有技能触发但timing事件未触发');
    }

    if (turnCount > 20) {
        reportBug(gameIndex, mode, '流程', `回合数过多(${turnCount})，游戏可能卡住`, '正常游戏应在5-15回合内结束');
    }
}

async function runOneGame(gameIndex, mode, isDualHeroMode) {
    const modeLabel = mode === GAME_MODES.IDENTITY ? '身份场' : '2v2场';
    const dualLabel = isDualHeroMode ? '双武将' : '单武将';
    console.log(`\n--- Game ${gameIndex}: ${modeLabel}/${dualLabel} ---`);

    const room = new MockRoom(`dual-test-${gameIndex}`, {
        gameMode: mode,
        heroSelectCount: 6,
        isDualHeroMode: isDualHeroMode,
        dualHeroSubMode: isDualHeroMode ? 'normal' : null
    });

    const playerCount = 4;
    const names = ['曹操', '刘备', '孙权', '张角'];
    for (let i = 0; i < playerCount; i++) {
        room.addPlayer({ id: `p${i}`, nickname: names[i], isAI: true, socketId: `p${i}` });
    }

    const engine = new GameEngine();
    const aiRunner = new AIGameRunner(engine);

    const eventCounts = {};
    TRACKED_EVENTS.forEach(e => { eventCounts[e] = 0; });

    const skillEvents = [];
    const timingEvents = [];
    const damageEvents = [];

    TRACKED_EVENTS.forEach(eventName => {
        engine.on(eventName, (data) => {
            eventCounts[eventName]++;
            if (eventName === 'skill_activated') {
                skillEvents.push(data);
            }
            if (eventName === 'timing') {
                timingEvents.push(data);
            }
            if (eventName === 'damage') {
                damageEvents.push(data);
            }
        });
    });

    let turnCount = 0;
    let playerDeathCount = 0;
    engine.on('turn_end', () => { turnCount++; });
    engine.on('player_death', () => { playerDeathCount++; });

    const MAX_WAIT = 180000;
    let timeoutId;
    let resolved = false;

    const gamePromise = new Promise((resolve) => {
        engine.on('game_end', (data) => {
            if (resolved) return;
            resolved = true;
            clearTimeout(timeoutId);
            resolve({ success: true, eventCounts, turnCount, playerDeathCount, winner: data.winner, mode: modeLabel });
        });
    });

    const timeoutPromise = new Promise((resolve) => {
        timeoutId = setTimeout(() => {
            if (resolved) return;
            resolved = true;
            const alive = engine.players.filter(p => !p.isDead);
            reportBug(gameIndex, modeLabel, '流程', '游戏超时', `alive=${alive.length}, phase=${engine.phase}, turns=${turnCount}`);
            resolve({ success: false, error: 'Timeout', eventCounts, turnCount, playerDeathCount, mode: modeLabel });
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
            reportBug(gameIndex, modeLabel, 'AI', 'AI执行异常', err.message);
        }
    })();

    try {
        engine.initGame(room, 'random');
        for (const player of engine.players) {
            engine.aiSelectHero(player.id);
        }

        if (isDualHeroMode) {
            await new Promise(r => setTimeout(r, 5000));
        }

        const result = await Promise.race([gamePromise, timeoutPromise]);
        runnerStopped = true;
        clearTimeout(timeoutId);

        try { await aiRunnerPromise; } catch (e) { /* ignore */ }

        verifyGameEvents(eventCounts, gameIndex, modeLabel, turnCount, playerDeathCount);

        engine.removeAllListeners();
        return { gameIndex, ...result, skillEvents, timingEvents, damageEvents };
    } catch (err) {
        runnerStopped = true;
        clearTimeout(timeoutId);
        engine.removeAllListeners();
        reportBug(gameIndex, modeLabel, '初始化', '游戏初始化异常', err.message);
        return { gameIndex, success: false, error: err.message, eventCounts, turnCount: 0, playerDeathCount: 0 };
    }
}

async function main() {
    const GAMES_PER_MODE = 30;
    const results = [];
    const startTime = Date.now();

    console.log(`\n${'='.repeat(70)}`);
    console.log(`  三国杀联机模式 - 双武将模式全面验证`);
    console.log(`  身份场: ${GAMES_PER_MODE}局 (双武将)`);
    console.log(`  2v2场: ${GAMES_PER_MODE}局 (双武将)`);
    console.log(`  开始: ${new Date().toISOString()}`);
    console.log(`${'='.repeat(70)}`);

    // 身份场双武将
    console.log(`\n${'='.repeat(70)}`);
    console.log(`  第一阶段: 身份场双武将模式 (${GAMES_PER_MODE}局)`);
    console.log(`${'='.repeat(70)}`);

    let passedIdentity = 0, failedIdentity = 0;
    for (let i = 0; i < GAMES_PER_MODE; i++) {
        const gameStart = Date.now();
        const result = await runOneGame(i + 1, GAME_MODES.IDENTITY, true);
        results.push(result);
        const duration = ((Date.now() - gameStart) / 1000).toFixed(1);
        if (result.success) {
            passedIdentity++;
            console.log(`  ✅ Game ${i + 1} PASS (${result.turnCount}t, ${result.playerDeathCount}死, ${duration}s, skills=${result.skillEvents?.length || 0})`);
        } else {
            failedIdentity++;
            console.error(`  ❌ Game ${i + 1} FAIL (${duration}s): ${result.error}`);
        }
    }

    // 2v2场双武将
    console.log(`\n${'='.repeat(70)}`);
    console.log(`  第二阶段: 2v2场双武将模式 (${GAMES_PER_MODE}局)`);
    console.log(`${'='.repeat(70)}`);

    let passed2v2 = 0, failed2v2 = 0;
    for (let i = 0; i < GAMES_PER_MODE; i++) {
        const gameIndex = GAMES_PER_MODE + i + 1;
        const gameStart = Date.now();
        const result = await runOneGame(gameIndex, GAME_MODES.MODE_2V2, true);
        results.push(result);
        const duration = ((Date.now() - gameStart) / 1000).toFixed(1);
        if (result.success) {
            passed2v2++;
            console.log(`  ✅ Game ${gameIndex} PASS (${result.turnCount}t, ${result.playerDeathCount}死, ${duration}s, skills=${result.skillEvents?.length || 0})`);
        } else {
            failed2v2++;
            console.error(`  ❌ Game ${gameIndex} FAIL (${duration}s): ${result.error}`);
        }
    }

    const totalTime = ((Date.now() - startTime) / 60000).toFixed(1);
    const totalPassed = passedIdentity + passed2v2;
    const totalFailed = failedIdentity + failed2v2;
    const totalGames = GAMES_PER_MODE * 2;

    console.log(`\n${'='.repeat(70)}`);
    console.log(`  验证结果汇总`);
    console.log(`${'='.repeat(70)}`);
    console.log(`  身份场双武将: ${passedIdentity}/${GAMES_PER_MODE} 通过`);
    console.log(`  2v2场双武将: ${passed2v2}/${GAMES_PER_MODE} 通过`);
    console.log(`  总计: ${totalPassed}/${totalGames} 通过 (${(totalPassed / totalGames * 100).toFixed(1)}%)`);
    console.log(`  发现Bug: ${bugs.length} 个`);
    console.log(`  总耗时: ${totalTime}分钟`);

    const totals = {};
    TRACKED_EVENTS.forEach(e => { totals[e] = 0; });
    results.forEach(r => {
        if (r.eventCounts) TRACKED_EVENTS.forEach(e => { totals[e] += (r.eventCounts[e] || 0); });
    });

    console.log(`\n事件触发统计 (总计):`);
    TRACKED_EVENTS.forEach(e => {
        if (totals[e] > 0) console.log(`  ${e}: ${totals[e]}`);
    });

    const missing = TRACKED_EVENTS.filter(e => totals[e] === 0);
    if (missing.length > 0) {
        console.log(`\n⚠ 未触发事件 (${missing.length}/${TRACKED_EVENTS.length}):`);
        missing.forEach(e => console.log(`  - ${e}`));
    }

    if (bugs.length > 0) {
        console.log(`\n${'='.repeat(70)}`);
        console.log(`  Bug详细列表`);
        console.log(`${'='.repeat(70)}`);

        const bugsByCategory = {};
        bugs.forEach(bug => {
            if (!bugsByCategory[bug.category]) bugsByCategory[bug.category] = [];
            bugsByCategory[bug.category].push(bug);
        });

        for (const [category, categoryBugs] of Object.entries(bugsByCategory)) {
            console.log(`\n  [${category}] (${categoryBugs.length}个):`);
            categoryBugs.forEach(bug => {
                console.log(`    #${bug.id} [Game${bug.gameIndex}/${bug.mode}]: ${bug.description}${bug.detail ? ' - ' + bug.detail : ''}`);
            });
        }

        const outputPath = path.join(process.cwd(), 'server', 'tests', 'dual_hero_bug_report.json');
        fs.writeFileSync(outputPath, JSON.stringify({
            summary: { totalGames, passedIdentity, failedIdentity, passed2v2, failed2v2, totalBugs: bugs.length },
            bugs,
            eventTotals: totals
        }, null, 2));
        console.log(`\nBug报告已保存到: ${outputPath}`);
    }

    console.log(`\n验证完成 - ${new Date().toISOString()}`);
    process.exit(bugs.length > 0 ? 1 : 0);
}

main().catch(err => {
    console.error('Fatal:', err);
    process.exit(1);
});
