/**
 * 完整 AI 对局测试：跑到游戏结束，保存完整日志到文件用于人工分析
 * 用法：npx vitest run tests/__smoke__/e2e_full_game.test.js
 */
import { describe, it, expect } from 'vitest';
import { GameEngine, GAME_PHASES } from '../../src/services/GameEngine.js';
import { AIGameRunner } from '../../src/services/AIBrain.js';
import { writeFileSync } from 'fs';

function buildRoom(aiPlayerIds, mode = 'identity') {
    return {
        id: 'test-room-full',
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

async function runFullGame(playerCount, mode, gameIndex) {
    const engine = new GameEngine();
    engine.fastMode = true;
    const aiIds = Array.from({ length: playerCount }, (_, i) => `ai${i + 1}`);
    engine.initGame(buildRoom(aiIds, mode));
    autoSelectHero(engine);
    await new Promise(r => setTimeout(r, 100));

    const aiRunner = new AIGameRunner(engine, new Map(), { fastMode: true });
    const errors = [];
    const crashLogs = [];
    let turnCount = 0;
    const maxTurns = 500; // 安全阀

    engine.on('turn_end', () => { turnCount++; });

    for (let i = 0; i < maxTurns; i++) {
        if (engine.gameState !== 'playing') break;
        const currentPlayer = engine.getCurrentPlayer();
        if (!currentPlayer || !currentPlayer.isAI) break;

        try {
            await aiRunner.runAITurnForPlayer(currentPlayer);
        } catch (e) {
            errors.push({ turn: i, phase: engine.phase, msg: e.message, stack: e.stack });
            crashLogs.push(`[CRASH turn=${i} phase=${engine.phase}] ${e.message}\n${e.stack}`);
            break;
        }
    }

    return {
        gameIndex,
        playerCount,
        mode,
        turnCount,
        winner: engine.gameWinner,
        errors,
        crashLogs,
        engine,
    };
}

describe('E2E 完整对局日志分析', () => {
    it('8 人身份局完整对局', async () => {
        const result = await runFullGame(8, 'identity', 1);
        console.log(`\n===== Game 1 [ID_8P] 完成 =====`);
        console.log(`Turns: ${result.turnCount}, Winner: ${result.winner}, Errors: ${result.errors.length}`);
        expect(result.errors.length).toBe(0);
    }, 300000);

    it('5 人身份局完整对局', async () => {
        const result = await runFullGame(5, 'identity', 2);
        console.log(`\n===== Game 2 [ID_5P] 完成 =====`);
        console.log(`Turns: ${result.turnCount}, Winner: ${result.winner}, Errors: ${result.errors.length}`);
        expect(result.errors.length).toBe(0);
    }, 300000);

    it('3 人自由局完整对局', async () => {
        const result = await runFullGame(3, 'free', 3);
        console.log(`\n===== Game 3 [FREE_3P] 完成 =====`);
        console.log(`Turns: ${result.turnCount}, Winner: ${result.winner}, Errors: ${result.errors.length}`);
        expect(result.errors.length).toBe(0);
    }, 300000);
});
