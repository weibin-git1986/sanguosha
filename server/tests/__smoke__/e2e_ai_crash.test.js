/**
 * 临时 E2E 冒烟测试：跑完整 AI 对局触发潜在崩溃
 * 第 24 批（2026-06-12）：批量排查服务端崩溃点
 * 用法：npx vitest run tests/__smoke__/e2e_ai_crash.test.js
 */
import { describe, it, expect } from 'vitest';
import { GameEngine, GAME_PHASES } from '../../src/services/GameEngine.js';
import { SKILL_REGISTRY_BOOTSTRAP } from '../../src/skills/bootstrap.js';
import { AIGameRunner } from '../../src/services/AIBrain.js';

function buildRoom(aiPlayerIds) {
    return {
        id: 'test-room',
        options: {
            gameMode: 'identity',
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
    // 直接给所有 AI 玩家选第一个候选英雄
    for (const player of engine.players) {
        if (!player.isAI) continue;
        const candidates = engine.heroSelectCandidates.get(player.id) || [];
        if (candidates.length > 0) {
            try {
                engine.handleHeroSelect(player.id, candidates[0]);
            } catch (e) {
                // 选将过程中可能也有崩溃，记录但继续
                console.log(`[smoke] handleHeroSelect for ${player.id} error:`, e.message);
            }
        }
    }
}

describe('E2E AI 完整对局冒烟', () => {
    it('2 个 AI 玩家跑 5 个回合不应崩溃', async () => {
        const engine = new GameEngine();
        engine.initGame(buildRoom(['ai1', 'ai2']));

        // 完成选将（AI 自动选第一个）
        autoSelectHero(engine);

        // 等待 startTurn 异步完成
        await new Promise(r => setTimeout(r, 100));

        const aiRunner = new AIGameRunner(engine, new Map(), { fastMode: true });
        const errors = [];
        const maxTurns = 5;

        for (let i = 0; i < maxTurns; i++) {
            if (engine.gameState !== 'playing') break;
            const currentPlayer = engine.getCurrentPlayer();
            if (!currentPlayer || !currentPlayer.isAI) break;

            try {
                await aiRunner.runAITurnForPlayer(currentPlayer);
            } catch (e) {
                errors.push({ turn: i, phase: engine.phase, msg: e.message, stack: e.stack });
                console.error(`[smoke] turn ${i} phase ${engine.phase} crash:`, e.message);
                console.error(e.stack);
                break; // 出错就停
            }
        }

        if (errors.length > 0) {
            console.error('[smoke] 捕获到崩溃：', JSON.stringify(errors, null, 2));
        }
        expect(errors.length).toBe(0);
    }, 30000);

    it('3 个 AI 玩家跑 3 个回合不应崩溃', async () => {
        const engine = new GameEngine();
        engine.initGame(buildRoom(['ai1', 'ai2', 'ai3']));
        autoSelectHero(engine);
        await new Promise(r => setTimeout(r, 100));

        const aiRunner = new AIGameRunner(engine, new Map(), { fastMode: true });
        const errors = [];
        const maxTurns = 9; // 3 玩家 × 3 回合

        for (let i = 0; i < maxTurns; i++) {
            if (engine.gameState !== 'playing') break;
            const currentPlayer = engine.getCurrentPlayer();
            if (!currentPlayer || !currentPlayer.isAI) break;

            try {
                await aiRunner.runAITurnForPlayer(currentPlayer);
            } catch (e) {
                errors.push({ turn: i, phase: engine.phase, msg: e.message, stack: e.stack });
                console.error(`[smoke] turn ${i} phase ${engine.phase} crash:`, e.message);
                console.error(e.stack);
                break;
            }
        }

        if (errors.length > 0) {
            console.error('[smoke] 捕获到崩溃：', JSON.stringify(errors, null, 2));
        }
        expect(errors.length).toBe(0);
    }, 60000);
});
