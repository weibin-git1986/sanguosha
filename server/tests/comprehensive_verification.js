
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
    'skill_activated', 'damage',
    'player_dying', 'player_death', 'heal', 'lose_hp',
    'judge_start', 'judge_result', 'judge_retouch',
    'equip_change', 'equip_effect', 'chain_change',
    'chain_unbind', 'wugu_cards',
    'player_flip', 'timing', 'player_response',
    'response_required', 'sha_dodged', 'discard_required',
    'game_end', 'damage_before', 'damage_after'
];

const ALL_CARDS = ['sha', 'shan', 'tao', 'wuzhong', 'guohe', 'shunshou', 'wuxie',
                   'wanjian', 'nanman', 'wugu', 'taoyuan', 'tiesuo', 'juedou', 'guose',
                   'qixi', 'bianwei', 'zhuge', 'qinggang', 'guanshi', 'zhangba', 'zhangba',
                   'fangtian', 'zhuyun', 'qilin', 'biyu', 'baiyin', 'tengjia', 'bagua'];

class GameVerification {
    constructor() {
        this.gameLogs = [];
        this.bugReports = [];
    }

    log(category, message, detail = '') {
        const logEntry = {
            timestamp: Date.now(),
            category,
            message,
            detail
        };
        this.gameLogs.push(logEntry);
        console.log(`[${category}] ${message}${detail ? ' - ' + detail : ''}`);
    }

    reportBug(gameIndex, mode, category, description, detail = '', context = {}) {
        const bug = {
            id: this.bugReports.length + 1,
            gameIndex,
            mode,
            category,
            description,
            detail,
            context
        };
        this.bugReports.push(bug);
        console.log(`  ❌ BUG #${bug.id} [${mode}/${category}]: ${description}`);
    }

    verifyTimingEvents(timings, gameIndex, mode) {
        const criticalTimings = ['turn_start', 'turn_end', 'phase_change', 'judge_start'];
        criticalTimings.forEach(timing => {
            if (!timings.some(t => t.type === timing)) {
                this.reportBug(gameIndex, mode, '时点', `缺失关键时点事件: ${timing}`);
            }
        });
    }

    verifySkillTriggers(skillEvents, gameIndex, mode) {
        const commonSkills = ['rende', 'yingzi', 'zhiheng', 'fankui', 'jianxiong', 'ganyou'];
    }

    verifyCardEffects(cardEvents, gameIndex, mode) {
        const expectedCards = ALL_CARDS;
    }

    verifyClientNotifications(eventCounts, gameIndex, mode) {
        const requiredNotifications = ['turn_start', 'turn_end', 'phase_change', 'damage', 'heal'];
        requiredNotifications.forEach(notif => {
            if (!eventCounts[notif] || eventCounts[notif] === 0) {
                this.reportBug(gameIndex, mode, '通知', `客户端可能未收到关键通知: ${notif}`);
            }
        });
    }
}

const verification = new GameVerification();

async function runOneGame(gameIndex, mode, playerCount) {
    console.log(`\n=== Game ${gameIndex}: ${mode} (${playerCount}人) ===`);

    const room = new MockRoom(`verify-${gameIndex}`, {
        gameMode: mode,
        heroSelectCount: 6
    });

    const nicknames = {
        [GAME_MODES.IDENTITY]: ['曹操', '刘备', '孙权', '张角'],
        [GAME_MODES.MODE_2V2]: ['关羽', '张飞', '赵云', '马超']
    };

    for (let i = 0; i < playerCount; i++) {
        room.addPlayer({ 
            id: `p${i}`, 
            nickname: nicknames[mode] ? nicknames[mode][i] : `玩家${i}`, 
            isAI: true, 
            socketId: `p${i}` 
        });
    }

    const engine = new GameEngine();
    const aiRunner = new AIGameRunner(engine);

    const eventCounts = {};
    const eventDetails = [];
    const timingEvents = [];
    const skillEvents = [];
    const cardEvents = [];

    TRACKED_EVENTS.forEach(e => { eventCounts[e] = 0; });
    TRACKED_EVENTS.forEach(eventName => {
        engine.on(eventName, (data) => {
            eventCounts[eventName]++;
            eventDetails.push({ event: eventName, data: JSON.stringify(data).substring(0, 200) });
            if (eventName === 'skill_activated') {
                skillEvents.push(data);
            }
            if (['card_use', 'card_played'].includes(eventName)) {
                cardEvents.push(data);
            }
            if (eventName === 'timing') {
                timingEvents.push(data);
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
            resolve({ 
                success: true, 
                eventCounts, 
                eventDetails,
                timingEvents,
                skillEvents,
                cardEvents,
                turnCount, 
                winner: data.winner, 
                playerDeathCount, 
                mode, 
                players: playerCount,
                gameLog: engine.gameLog || []
            });
        });
    });

    const timeoutPromise = new Promise((resolve) => {
        timeoutId = setTimeout(() => {
            if (resolved) return;
            resolved = true;
            const alive = engine.players.filter(p => !p.isDead);
            verification.reportBug(gameIndex, mode, '完整游戏', '游戏超时或卡住', 
                `alive=${alive.length}, phase=${engine.phase}`);
            resolve({ 
                success: false, 
                error: `Timeout (${MAX_WAIT / 1000}s)`,
                eventCounts, 
                eventDetails,
                timingEvents,
                skillEvents,
                cardEvents,
                turnCount, 
                playerDeathCount, 
                mode, 
                players: playerCount 
            });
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
            verification.reportBug(gameIndex, mode, 'AI', 'AI执行异常', err.message);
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

        verification.verifyTimingEvents(timingEvents, gameIndex, mode);
        verification.verifyClientNotifications(eventCounts, gameIndex, mode);

        return { gameIndex, ...result };
    } catch (err) {
        runnerStopped = true;
        clearTimeout(timeoutId);
        engine.removeAllListeners();
        verification.reportBug(gameIndex, mode, '初始化', '游戏初始化异常', err.message);
        return { gameIndex, success: false, error: err.message, eventCounts, turnCount: 0, playerDeathCount: 0 };
    }
}

async function main() {
    const IDENTITY_GAMES = 20;
    const MODE2V2_GAMES = 20;
    const results = [];
    const startTime = Date.now();

    console.log(`\n${'='.repeat(70)}`);
    console.log(`  三国杀联机模式全面验证`);
    console.log(`  - 身份场: ${IDENTITY_GAMES}局 (4人)`);
    console.log(`  - 2v2场: ${MODE2V2_GAMES}局 (4人)`);
    console.log(`  开始时间: ${new Date().toISOString()}`);
    console.log(`${'='.repeat(70)}`);

    // 身份场测试
    console.log(`\n${'='.repeat(70)}`);
    console.log(`  第一阶段: 身份场测试 (${IDENTITY_GAMES}局)`);
    console.log(`${'='.repeat(70)}`);

    let passedIdentity = 0, failedIdentity = 0;
    for (let i = 0; i < IDENTITY_GAMES; i++) {
        const gameStart = Date.now();
        const result = await runOneGame(i + 1, GAME_MODES.IDENTITY, 4);
        results.push(result);

        const duration = ((Date.now() - gameStart) / 1000).toFixed(1);
        if (result.success) {
            passedIdentity++;
            console.log(`  ✅ Game ${i + 1} PASS (${result.turnCount}t, ${result.playerDeathCount}死, ${duration}s)`);
        } else {
            failedIdentity++;
            console.error(`  ❌ Game ${i + 1} FAIL (${duration}s): ${result.error}`);
        }
    }

    // 2v2场测试
    console.log(`\n${'='.repeat(70)}`);
    console.log(`  第二阶段: 2v2场测试 (${MODE2V2_GAMES}局)`);
    console.log(`${'='.repeat(70)}`);

    let passed2v2 = 0, failed2v2 = 0;
    for (let i = 0; i < MODE2V2_GAMES; i++) {
        const gameIndex = IDENTITY_GAMES + i + 1;
        const gameStart = Date.now();
        const result = await runOneGame(gameIndex, GAME_MODES.MODE_2V2, 4);
        results.push(result);

        const duration = ((Date.now() - gameStart) / 1000).toFixed(1);
        if (result.success) {
            passed2v2++;
            console.log(`  ✅ Game ${gameIndex} PASS (${result.turnCount}t, ${result.playerDeathCount}死, ${duration}s)`);
        } else {
            failed2v2++;
            console.error(`  ❌ Game ${gameIndex} FAIL (${duration}s): ${result.error}`);
        }
    }

    const totalTime = ((Date.now() - startTime) / 60000).toFixed(1);
    const totalPassed = passedIdentity + passed2v2;
    const totalFailed = failedIdentity + failed2v2;
    const totalGames = IDENTITY_GAMES + MODE2V2_GAMES;

    console.log(`\n${'='.repeat(70)}`);
    console.log(`  验证结果汇总`);
    console.log(`${'='.repeat(70)}`);
    console.log(`  身份场: ${passedIdentity}/${IDENTITY_GAMES} 通过`);
    console.log(`  2v2场: ${passed2v2}/${MODE2V2_GAMES} 通过`);
    console.log(`  总计: ${totalPassed}/${totalGames} 通过 (${(totalPassed / totalGames * 100).toFixed(1)}%)`);
    console.log(`  发现Bug: ${verification.bugReports.length} 个`);
    console.log(`  总耗时: ${totalTime}分钟`);

    if (verification.bugReports.length > 0) {
        console.log(`\n${'='.repeat(70)}`);
        console.log(`  Bug详细列表`);
        console.log(`${'='.repeat(70)}`);
        
        const bugsByCategory = {};
        verification.bugReports.forEach(bug => {
            if (!bugsByCategory[bug.category]) bugsByCategory[bug.category] = [];
            bugsByCategory[bug.category].push(bug);
        });

        for (const [category, bugs] of Object.entries(bugsByCategory)) {
            console.log(`\n  [${category}] (${bugs.length}个):`);
            bugs.forEach(bug => {
                console.log(`    #${bug.id} [Game${bug.gameIndex}/${bug.mode}]: ${bug.description}${bug.detail ? ' - ' + bug.detail : ''}`);
            });
        }

        const outputPath = path.join(process.cwd(), 'server', 'tests', 'bug_report.json');
        fs.writeFileSync(outputPath, JSON.stringify({
            summary: {
                totalGames,
                passedIdentity,
                failedIdentity,
                passed2v2,
                failed2v2,
                totalBugs: verification.bugReports.length
            },
            bugs: verification.bugReports,
            logs: verification.gameLogs
        }, null, 2));
        console.log(`\nBug报告已保存到: ${outputPath}`);
    }

    console.log(`\n${'='.repeat(70)}`);
    console.log(`验证完成 - 结束时间: ${new Date().toISOString()}`);
    console.log(`${'='.repeat(70)}\n`);

    process.exit(verification.bugReports.length > 0 ? 1 : 0);
}

main().catch(err => {
    console.error('Fatal:', err);
    process.exit(1);
});
