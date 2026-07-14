/**
 * 40 场 8 人身份局 8 回合主公技验证测试
 *
 * 用途：每场主公都设置为具备主公技的武将（刘备/曹操/孙权/张角/曹丕 轮换），
 *       验证所有主公技（激将/护驾/救援/黄天/颂威）都能正确触发。
 *       收集所有 game_log 事件输出到文件，用于人工日志审核和 bug 查找。
 *
 * 用法：npx vitest run tests/__smoke__/e2e_lord_skills_audit.test.js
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

// 5 个具备主公技的武将，轮换作为主公
const LORD_HEROES = [
    { heroKey: 'liubei',     name: '刘备',   skillId: 'jijiang',  skillName: '激将' },
    { heroKey: 'caocao',     name: '曹操',   skillId: 'hujia',    skillName: '护驾' },
    { heroKey: 'sunquan',    name: '孙权',   skillId: 'jiuyuan',  skillName: '救援' },
    { heroKey: 'zhangjiao',  name: '张角',   skillId: 'huangtian',skillName: '黄天' },
    { heroKey: 'caopi',      name: '曹丕',   skillId: 'songwei',  skillName: '颂威' },
];

function buildRoom(aiPlayerIds, mode = 'identity') {
    return {
        id: 'test-room-lord-audit',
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

/**
 * 选将：指定主公玩家选指定武将，其他玩家用 aiSelectHero 自动选将
 * 参考 test_custom_heroes.js 的实现方式
 */
function autoSelectHeroWithLord(engine, lordHeroKey) {
    const lordPlayer = engine.players.find(p => p.role === 'lord');
    if (!lordPlayer) {
        console.log('[lord-audit] 未找到主公玩家，回退随机选将');
        for (const player of engine.players) {
            if (!player.isAI) continue;
            if (engine.heroSelectResults.has(player.id)) continue;
            engine.aiSelectHero(player.id);
        }
        return;
    }

    // 1. 主公玩家：直接指定目标武将（AI 玩家不检查候选列表）
    const lordResult = engine.handleHeroSelect(lordPlayer.id, lordHeroKey);
    if (!lordResult?.success) {
        console.log(`[lord-audit] 主公选将失败: ${lordResult?.error}，回退随机选将`);
        engine.aiSelectHero(lordPlayer.id);
    }

    // 2. 其他玩家：用 aiSelectHero 自动选将
    for (const player of engine.players) {
        if (player.id === lordPlayer.id) continue;
        if (!player.isAI) continue;
        if (engine.heroSelectResults.has(player.id)) continue;
        engine.aiSelectHero(player.id);
    }

    // 3. 确保所有玩家都选完武将
    if (engine.phase === 'hero_select') {
        for (const p of engine.players) {
            if (!engine.heroSelectResults?.has(p.id)) {
                engine.aiSelectHero(p.id);
            }
        }
    }
}

async function runOneGame(gameIndex, lordHero, allLogs) {
    const engine = new GameEngine();
    engine.fastMode = true;
    const aiIds = Array.from({ length: PLAYER_COUNT }, (_, i) => `ai${i + 1}`);
    engine.initGame(buildRoom(aiIds, 'identity'));

    // 强制主公武将
    autoSelectHeroWithLord(engine, lordHero.heroKey);
    await new Promise(r => setTimeout(r, 100));

    // 确认主公武将
    const lordPlayer = engine.players.find(p => p.role === 'lord');
    const actualLordHero = lordPlayer?.heroKey;
    const lordHeroMatch = actualLordHero === lordHero.heroKey;

    const aiRunner = new AIGameRunner(engine, new Map(), { fastMode: true });
    const errors = [];
    let turnCount = 0;

    // 监听 game_log 事件，收集完整日志
    const gameLogs = [];
    const onLog = (entry) => {
        gameLogs.push(`[${entry.type}] ${entry.message}`);
    };
    engine.on('game_log', onLog);

    // 监听主公技触发事件
    const lordSkillTriggers = [];
    engine.on('skill_activated', (data) => {
        const sid = data?.skillId || data?.skill || '';
        if (sid === lordHero.skillId || data?.skillName === lordHero.skillName) {
            lordSkillTriggers.push({
                turn: turnCount,
                skillId: sid,
                data: JSON.stringify(data).slice(0, 200),
            });
        }
    });

    engine.on('turn_end', () => { turnCount++; });

    while (turnCount < MAX_TURNS && engine.gameState === 'playing') {
        // 如果还在 hero_select 阶段，说明选将失败
        if (engine.phase === 'hero_select') {
            errors.push({ turn: turnCount, phase: engine.phase, msg: '选将阶段未完成', stack: '' });
            break;
        }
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
        lordHero: lordHero.heroKey,
        lordSkillId: lordHero.skillId,
        lordHeroMatch,
        playerCount: PLAYER_COUNT,
        mode: 'identity',
        turnCount,
        rounds: Math.ceil(turnCount / PLAYER_COUNT),
        winner: engine.gameWinner,
        errors,
        lordSkillTriggerCount: lordSkillTriggers.length,
        alivePlayers: engine.players.filter(p => !p.isDead).map(p => `${p.name}(${p.heroKey})`),
    };

    // 输出到汇总日志
    allLogs.push(`\n${'='.repeat(60)}`);
    allLogs.push(`Game ${gameIndex + 1}/${GAME_COUNT} [ID_8P] 主公=${lordHero.name}(${lordHero.heroKey}) 主公技=${lordHero.skillName}(${lordHero.skillId})`);
    allLogs.push(`回合数:${summary.rounds} 轮次:${turnCount} 胜者:${summary.winner} 错误:${errors.length} 主公技触发:${lordSkillTriggers.length}次`);
    allLogs.push(`存活: ${summary.alivePlayers.join(', ')}`);
    if (!lordHeroMatch) {
        allLogs.push(`⚠️ 主公武将不匹配: 期望=${lordHero.heroKey} 实际=${actualLordHero}`);
    }
    if (lordSkillTriggers.length > 0) {
        allLogs.push(`主公技触发详情:`);
        for (const t of lordSkillTriggers) {
            allLogs.push(`  - turn=${t.turn} skillId=${t.skillId} ${t.data}`);
        }
    }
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

describe('E2E 40 场主公技验证（每场主公都是具备主公技的武将）', () => {
    it('运行 40 场对局并输出完整日志', async () => {
        const allLogs = [];
        const allSummaries = [];

        for (let i = 0; i < GAME_COUNT; i++) {
            // 5 个武将轮换：每个武将 8 场
            const lordHero = LORD_HEROES[i % LORD_HEROES.length];
            const summary = await runOneGame(i, lordHero, allLogs);
            allSummaries.push(summary);
            console.log(`\n===== Game ${i + 1}/${GAME_COUNT} 主公=${lordHero.name}(${lordHero.heroKey}) 技能=${lordHero.skillName} =====`);
            console.log(`Turns: ${summary.turnCount}, Rounds: ${summary.rounds}, Winner: ${summary.winner}, Errors: ${summary.errors.length}, 主公技触发: ${summary.lordSkillTriggerCount}次`);
        }

        // 汇总统计
        const header = [
            `\n${'='.repeat(60)}`,
            `40 场 8 人身份局 8 回合主公技验证汇总`,
            `${'='.repeat(60)}`,
        ];

        // 按武将分组统计
        const byHero = {};
        for (const lord of LORD_HEROES) {
            byHero[lord.heroKey] = {
                name: lord.name,
                skillId: lord.skillId,
                skillName: lord.skillName,
                total: 0,
                triggers: 0,
                errors: 0,
                heroMatch: 0,
                rounds: 0,
            };
        }
        for (const s of allSummaries) {
            const h = byHero[s.lordHero];
            if (!h) continue;
            h.total++;
            h.triggers += s.lordSkillTriggerCount;
            h.errors += s.errors.length;
            if (s.lordHeroMatch) h.heroMatch++;
            h.rounds += s.rounds;
        }

        const stats = [
            `\n总场次: ${allSummaries.length}`,
            `错误场次: ${allSummaries.filter(s => s.errors.length > 0).length}`,
            `总错误数: ${allSummaries.reduce((sum, s) => sum + s.errors.length, 0)}`,
            `主公武将匹配场次: ${allSummaries.filter(s => s.lordHeroMatch).length}/${allSummaries.length}`,
            `主公技触发总次数: ${allSummaries.reduce((sum, s) => sum + s.lordSkillTriggerCount, 0)}`,
            `主公技触发场次: ${allSummaries.filter(s => s.lordSkillTriggerCount > 0).length}/${allSummaries.length}`,
            `平均回合数: ${(allSummaries.reduce((sum, s) => sum + s.rounds, 0) / allSummaries.length).toFixed(1)}`,
            `\n按武将分组:`,
        ];
        for (const lord of LORD_HEROES) {
            const h = byHero[lord.heroKey];
            stats.push(`  ${h.name}(${lord.heroKey}) ${h.skillName}(${h.skillId}): 场次=${h.total} 触发次数=${h.triggers} 触发场次=${allSummaries.filter(s => s.lordHero === lord.heroKey && s.lordSkillTriggerCount > 0).length} 错误=${h.errors} 武将匹配=${h.heroMatch}/${h.total} 平均回合=${(h.rounds / h.total).toFixed(1)}`);
        }

        stats.push(`\n各场次详情:`);
        for (const s of allSummaries) {
            const lord = LORD_HEROES.find(l => l.heroKey === s.lordHero);
            stats.push(`  Game ${s.gameIndex + 1}: 主公=${lord.name}(${s.lordHero}) 技能触发=${s.lordSkillTriggerCount} 回合=${s.rounds} 轮次=${s.turnCount} 胜者=${s.winner} 错误=${s.errors.length} 存活=${s.alivePlayers.length}`);
        }

        const fullOutput = [...header, ...stats, '', ...allLogs].join('\n');

        // 保存到文件
        const outputDir = join(__dirname, '..', 'test_output');
        try { mkdirSync(outputDir, { recursive: true }); } catch (e) { /* 已存在 */ }
        const outputFile = join(outputDir, `e2e_lord_skills_audit_${Date.now()}.txt`);
        writeFileSync(outputFile, fullOutput, 'utf-8');

        console.log(`\n日志已保存: ${outputFile}`);
        console.log(stats.join('\n'));

        // 断言：不应有错误
        const totalErrors = allSummaries.reduce((sum, s) => sum + s.errors.length, 0);
        expect(totalErrors).toBe(0);
    }, 1800000); // 30 分钟超时（40 场）
});
