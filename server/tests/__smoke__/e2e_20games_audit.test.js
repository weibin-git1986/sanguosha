/**
 * 20 场 8 人身份局 8 回合对局测试（日志审核专用）
 *
 * 用途：运行 20 场完整 8 人身份局，每局限制 8 回合（64 轮次），
 *       收集所有 game_log 事件输出到文件，用于人工日志审核。
 *
 * 用法：npx vitest run tests/__smoke__/e2e_20games_audit.test.js
 */
import { describe, it, expect } from 'vitest';
import { GameEngine } from '../../src/services/GameEngine.js';
import { AIGameRunner } from '../../src/services/AIBrain.js';
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const GAME_COUNT = 40;
const PLAYER_COUNT = 8;
const MAX_ROUNDS = 8; // 每局限 8 回合
const TURNS_PER_ROUND = PLAYER_COUNT;
const MAX_TURNS = MAX_ROUNDS * TURNS_PER_ROUND; // 64

function buildRoom(aiPlayerIds, mode = 'identity') {
    return {
        id: 'test-room-audit',
        options: {
            gameMode: mode,
            heroSelectCount: 3,
            isDualHeroMode: false,
            dualHeroSubMode: null,
        },
        getPlayers() {
            return aiPlayerIds.map((id, i) => ({
                id,
                name: `AI${i + 1}`,
                isAI: true,
                heroKey: null,
                heroKeys: null,
                heroes: [],
                heroStatuses: [],
                isDualHeroMode: false,
                dualHeroSubMode: null,
            }));
        },
    };
}

function autoSelectHero(engine) {
    for (const player of engine.players) {
        if (!player.isAI) continue;
        const candidates = engine.heroSelectCandidates.get(player.id) || [];
        if (candidates.length > 0) {
            try {
                engine.handleHeroSelect(player.id, candidates[0]);
            } catch (e) {
                console.log(`[smoke] handleHeroSelect for ${player.id} error:`, e.message);
            }
        }
    }
}

async function runOneGame(gameIndex, allLogs) {
    const engine = new GameEngine();
    engine.fastMode = true;
    const aiIds = Array.from({ length: PLAYER_COUNT }, (_, i) => `ai${i + 1}`);
    engine.initGame(buildRoom(aiIds, 'identity'));
    autoSelectHero(engine);
    await new Promise(r => setTimeout(r, 100));

    const aiRunner = new AIGameRunner(engine, new Map(), { fastMode: true });
    const errors = [];
    let turnCount = 0;

    // 监听 game_log 事件，收集完整日志
    const gameLogs = [];
    const onLog = (entry) => {
        gameLogs.push(`[${entry.type}] ${entry.message}`);
    };
    engine.on('game_log', onLog);

    engine.on('turn_end', () => { turnCount++; });

    // 修复（2026-07-09）：循环上限改为 turnCount，而非迭代次数 i
    // 原因：跳过出牌阶段的回合（如乐不思蜀判定失败）在 TurnManager 链式调用中自动完成
    //   （executePlayPhase 跳过 → executeDiscardPhase → executeEndPhase → turn_end → nextPlayer → startTurn）
    //   一次 runAITurnForPlayer 可能触发多次 turn_end，导致 turnCount > MAX_TURNS
    //   原实现以 i < MAX_TURNS 为限，无法限制 turnCount，出现轮次=9（超过 8 轮限制）
    while (turnCount < MAX_TURNS && engine.gameState === 'playing') {
        const currentPlayer = engine.getCurrentPlayer();
        if (!currentPlayer || !currentPlayer.isAI) break;

        try {
            await aiRunner.runAITurnForPlayer(currentPlayer);
        } catch (e) {
            errors.push({ turn: turnCount, phase: engine.phase, msg: e.message, stack: e.stack });
            gameLogs.push(`[CRASH] turn=${turnCount} phase=${engine.phase} ${e.message}`);
            break;
        }
    }

    engine.off('game_log', onLog);

    const summary = {
        gameIndex,
        playerCount: PLAYER_COUNT,
        mode: 'identity',
        turnCount,
        rounds: Math.ceil(turnCount / PLAYER_COUNT),
        winner: engine.gameWinner,
        errors,
        alivePlayers: engine.players.filter(p => !p.isDead).map(p => `${p.name}(${p.heroKey})`),
    };

    // 输出到汇总日志
    allLogs.push(`\n${'='.repeat(60)}`);
    allLogs.push(`Game ${gameIndex + 1}/${GAME_COUNT} [ID_8P] 回合数:${summary.rounds} 轮次:${turnCount} 胜者:${summary.winner} 错误:${errors.length}`);
    allLogs.push(`存活: ${summary.alivePlayers.join(', ')}`);
    if (errors.length > 0) {
        allLogs.push(`错误详情:`);
        for (const err of errors) {
            allLogs.push(`  - turn=${err.turn} phase=${err.phase}: ${err.msg}`);
        }
    }
    allLogs.push(`${'='.repeat(60)}`);
    allLogs.push(...gameLogs);

    return summary;
}

describe('E2E 40 场 8 人 8 回合日志审核', () => {
    it('运行 40 场对局并输出完整日志', async () => {
        const allLogs = [];
        const allSummaries = [];

        for (let i = 0; i < GAME_COUNT; i++) {
            const summary = await runOneGame(i, allLogs);
            allSummaries.push(summary);
            console.log(`\n===== Game ${i + 1}/${GAME_COUNT} 完成 =====`);
            console.log(`Turns: ${summary.turnCount}, Rounds: ${summary.rounds}, Winner: ${summary.winner}, Errors: ${summary.errors.length}`);
        }

        // 汇总统计
        const header = [
            `\n${'='.repeat(60)}`,
            `40 场 8 人身份局 8 回合对局汇总`,
            `${'='.repeat(60)}`,
        ];
        const stats = [
            `\n总场次: ${allSummaries.length}`,
            `错误场次: ${allSummaries.filter(s => s.errors.length > 0).length}`,
            `总错误数: ${allSummaries.reduce((sum, s) => sum + s.errors.length, 0)}`,
            `平均回合数: ${(allSummaries.reduce((sum, s) => sum + s.rounds, 0) / allSummaries.length).toFixed(1)}`,
            `已完成场次(到达8回合或游戏结束): ${allSummaries.length}`,
            `提前结束场次: ${allSummaries.filter(s => s.rounds < MAX_ROUNDS).length}`,
            `\n各场次详情:`,
        ];
        for (const s of allSummaries) {
            stats.push(`  Game ${s.gameIndex + 1}: 回合=${s.rounds} 轮次=${s.turnCount} 胜者=${s.winner} 错误=${s.errors.length} 存活=${s.alivePlayers.length}`);
        }

        const fullOutput = [...header, ...stats, '', ...allLogs].join('\n');

        // 保存到文件
        const outputDir = join(__dirname, '..', 'test_output');
        try { mkdirSync(outputDir, { recursive: true }); } catch (e) { /* 已存在 */ }
        const outputFile = join(outputDir, `e2e_20games_audit_${Date.now()}.txt`);
        writeFileSync(outputFile, fullOutput, 'utf-8');

        console.log(`\n日志已保存: ${outputFile}`);
        console.log(stats.join('\n'));

        // 断言：不应有错误
        const totalErrors = allSummaries.reduce((sum, s) => sum + s.errors.length, 0);
        expect(totalErrors).toBe(0);
    }, 1200000); // 20 分钟超时（40 场）
});
