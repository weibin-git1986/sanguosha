/**
 * 40 场 8 人身份局 8 回合通用审计测试
 *
 * 用途：跑 40 场 8 人身份局（每局限 8 回合），收集完整游戏日志到文件，
 *       用于人工细致分析和 bug 查找。
 *       不限定主公武将，让所有武将都有机会出场。
 *
 * 用法：npx vitest run tests/__smoke__/e2e_40game_audit.test.js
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
const MAX_ROUNDS = 8;
const TURNS_PER_ROUND = PLAYER_COUNT;
const MAX_TURNS = MAX_ROUNDS * TURNS_PER_ROUND;

function buildRoom(aiPlayerIds, mode = 'identity') {
    return {
        id: `test-room-40game`,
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
    for (const p of engine.players) {
        if (!p.isAI) continue;
        if (engine.heroSelectResults.has(p.id)) continue;
        engine.aiSelectHero(p.id);
    }
}

async function runOneGame(gameIndex, allLogs, allErrorsByGame) {
    const engine = new GameEngine();
    // testMode：自动启用 fastMode，并在日志中输出武将身份/目标距离/游戏模式等详细信息
    engine.testMode = true;
    const aiIds = Array.from({ length: PLAYER_COUNT }, (_, i) => `ai${i + 1}`);
    engine.initGame(buildRoom(aiIds, 'identity'));

    autoSelectHero(engine);
    await new Promise(r => setTimeout(r, 100));

    const aiRunner = new AIGameRunner(engine, new Map(), { fastMode: true });
    const errors = [];
    let turnCount = 0;

    // 收集完整日志
    const gameLogs = [];
    const onLog = (entry) => {
        gameLogs.push(`[${entry.type || 'system'}] T${turnCount} ${entry.message}`);
    };
    engine.on('game_log', onLog);

    // 收集技能触发
    const skillActivations = [];
    engine.on('skill_activated', (data) => {
        // 修复（2026-07-13）：原直接存储英文 skillId，违反"日志中禁止暴露英文 ID"规范
        //   优先使用 data.skillName（中文），兜底从 SKILL_DATABASE 查找，再兜底用 skillId
        let skillName = data?.skillName || '';
        if (!skillName && data?.skillId) {
            const skillMeta = engine.skillRegistry?.getSkillMeta?.(data.skillId);
            skillName = skillMeta?.name || data.skillId;
        }
        skillActivations.push({
            turn: turnCount,
            skillId: data?.skillId || data?.skill || '',
            skillName,
            playerId: data?.playerId || '',
            message: data?.message || '',
        });
    });

    // 收集卡牌使用
    const cardUses = [];
    engine.on('card_used_from_hand', (data) => {
        cardUses.push({
            turn: turnCount,
            playerId: data?.playerId || '',
            cardKey: data?.card?.key || '',
        });
    });

    // 收集伤害事件
    const damageEvents = [];
    engine.on('damage', (data) => {
        // 修复（2026-07-13）：原存储 ai1/ai2 等内部 ID，审计可读性差
        //   转换为中文武将名+身份（复用 engine.getPlayerLogName）
        const target = engine.getPlayer(data?.targetId);
        const source = data?.sourceId ? engine.getPlayer(data.sourceId) : null;
        damageEvents.push({
            turn: turnCount,
            targetId: data?.targetId || '',
            sourceId: data?.sourceId || '',
            targetName: target ? engine.getPlayerLogName(target) : (data?.targetId || '?'),
            sourceName: source ? engine.getPlayerLogName(source) : (data?.sourceId || '?'),
            amount: data?.amount || 0,
        });
    });

    // 收集死亡事件
    const deathEvents = [];
    engine.on('player_death', (data) => {
        // 修复（2026-07-13）：原存储英文 died/killer=，转换为中文
        const player = engine.getPlayer(data?.playerId);
        const killer = data?.killerId ? engine.getPlayer(data.killerId) : null;
        deathEvents.push({
            turn: turnCount,
            playerId: data?.playerId || '',
            killerId: data?.killerId || '',
            playerName: player ? engine.getPlayerLogName(player) : (data?.playerId || '?'),
            killerName: killer ? engine.getPlayerLogName(killer) : (data?.killerId || '无'),
        });
    });

    engine.on('turn_end', () => { turnCount++; });

    while (turnCount < MAX_TURNS && engine.gameState === 'playing') {
        if (engine.phase === 'hero_select') {
            errors.push({ turn: turnCount, phase: engine.phase, msg: '选将阶段未完成' });
            break;
        }
        const currentPlayer = engine.getCurrentPlayer();
        if (!currentPlayer || !currentPlayer.isAI) break;

        try {
            await aiRunner.runAITurnForPlayer(currentPlayer);
        } catch (e) {
            errors.push({ turn: turnCount, phase: engine.phase, msg: e.message, stack: e.stack?.slice(0, 300) });
            gameLogs.push(`[CRASH] turn=${turnCount} phase=${engine.phase} ${e.message}`);
            break;
        }
    }

    // 修复（2026-07-13）：达到 MAX_TURNS 强制截断时输出游戏结束日志
    //   原问题：达到回合上限时直接退出循环，无游戏结束日志，胜者=null
    //   修复：输出"达到最大回合数上限"日志，标记胜者为"平局"
    if (engine.gameState === 'playing' && turnCount >= MAX_TURNS) {
        gameLogs.push(`[system] T${turnCount} 游戏达到最大回合数上限（${MAX_TURNS}回合），强制结束，判定为平局`);
    }

    engine.off('game_log', onLog);

    // 汇总玩家信息
    // 修复（2026-07-13）：原存储 heroKey（英文 ID）和 role（英文），审计可读性差
    //   改为存储武将中文名和中文身份名，复用 engine.getPlayerLogName
    const roleNames = { lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' };
    const playerInfos = engine.players.map(p => ({
        name: p.name,
        heroKey: p.heroKey,
        role: p.role,
        roleName: roleNames[p.role] || p.role,
        faction: p.faction,
        isDead: p.isDead,
        isLord: p.role === 'lord',
        logName: engine.getPlayerLogName(p),
        // 修复（2026-07-24 BUG-011）：改读 heroes[].data.skills（不可变原始配置），
        //   而非 p.skills（可变运行时状态，会被断肠清空导致显示为空）
        skills: (p.heroes || []).flatMap(h =>
            (h.data?.skills || []).map(s => typeof s === 'string' ? s : (s.name || s.id || ''))
        ).filter(Boolean),
    }));

    // 胜者中文化：lord→主公方 / rebel→反贼方 / traitor→内奸 / null→平局
    const winnerCN = (() => {
        if (engine.gameWinner === 'lord') return '主公方';
        if (engine.gameWinner === 'rebel') return '反贼方';
        if (engine.gameWinner === 'traitor') return '内奸';
        if (engine.gameWinner) return engine.gameWinner;
        return '平局';
    })();

    const summary = {
        gameIndex,
        playerCount: PLAYER_COUNT,
        turnCount,
        rounds: Math.ceil(turnCount / PLAYER_COUNT),
        winner: engine.gameWinner,
        winnerCN,
        lordHero: playerInfos.find(p => p.isLord)?.heroKey || 'unknown',
        lordName: playerInfos.find(p => p.isLord)?.name || 'unknown',
        errors,
        skillActivationCount: skillActivations.length,
        cardUseCount: cardUses.length,
        damageCount: damageEvents.length,
        deathCount: deathEvents.length,
        alivePlayers: playerInfos.filter(p => !p.isDead),
        deadPlayers: playerInfos.filter(p => p.isDead),
    };

    // 输出汇总
    // 修复（2026-07-13）：汇总使用中文武将名+中文身份名+中文胜者
    const lines = [];
    lines.push(`${'='.repeat(70)}`);
    lines.push(`Game ${gameIndex + 1}/${GAME_COUNT}  主公=${summary.lordName}  轮次=${turnCount}/${MAX_TURNS}  胜者=${summary.winnerCN}  错误=${errors.length}`);
    lines.push(`技能触发:${skillActivations.length}  卡牌使用:${cardUses.length}  伤害:${damageEvents.length}  死亡:${deathEvents.length}`);
    lines.push(`存活(${summary.alivePlayers.length}): ${summary.alivePlayers.map(p => `${p.logName}`).join(', ')}`);
    if (summary.deadPlayers.length > 0) {
        lines.push(`死亡(${summary.deadPlayers.length}): ${summary.deadPlayers.map(p => `${p.logName}`).join(', ')}`);
    }

    // 详细日志按类型分组
    if (skillActivations.length > 0) {
        lines.push(`\n--- 技能触发 (${skillActivations.length}) ---`);
        for (const s of skillActivations) {
            lines.push(`  T${s.turn} [${s.skillName}] ${s.message}`);
        }
    }

    if (damageEvents.length > 0) {
        lines.push(`\n--- 伤害事件 (${damageEvents.length}) ---`);
        const last10 = damageEvents.slice(-20);
        for (const d of last10) {
            lines.push(`  T${d.turn} ${d.sourceName} -> ${d.targetName} x${d.amount}`);
        }
    }

    if (deathEvents.length > 0) {
        lines.push(`\n--- 死亡事件 (${deathEvents.length}) ---`);
        for (const d of deathEvents) {
            lines.push(`  T${d.turn} ${d.playerName} 死亡 (击杀者=${d.killerName})`);
        }
    }

    if (errors.length > 0) {
        lines.push(`\n--- 错误详情 (${errors.length}) ---`);
        for (const err of errors) {
            lines.push(`  T${err.turn} phase=${err.phase}: ${err.msg}`);
        }
    }

    // 完整原始日志
    lines.push(`\n--- 完整日志 (${gameLogs.length}条) ---`);
    lines.push(...gameLogs);
    lines.push('');

    allLogs.push(...lines);
    allErrorsByGame.push({ gameIndex, count: errors.length });

    return summary;
}

describe('E2E 40场8人身份局通用审计测试', () => {
    it('运行 40 场对局并输出完整日志', async () => {
        const allLogs = [];
        const allSummaries = [];
        const allErrorsByGame = [];

        for (let i = 0; i < GAME_COUNT; i++) {
            const summary = await runOneGame(i, allLogs, allErrorsByGame);
            allSummaries.push(summary);
            console.log(`\n===== Game ${i + 1}/${GAME_COUNT} 主公=${summary.lordHero} =====`);
            console.log(`Turns: ${summary.turnCount}, Winner: ${summary.winner}, Errors: ${summary.errors.length}, Skills: ${summary.skillActivationCount}, Damage: ${summary.damageCount}, Deaths: ${summary.deathCount}`);
        }

        // 汇总统计
        const totalErrors = allSummaries.reduce((s, g) => s + g.errors.length, 0);
        const errorGames = allSummaries.filter(g => g.errors.length > 0).length;
        const totalSkills = allSummaries.reduce((s, g) => s + g.skillActivationCount, 0);
        const totalDamage = allSummaries.reduce((s, g) => s + g.damageCount, 0);
        const totalDeaths = allSummaries.reduce((s, g) => s + g.deathCount, 0);
        const avgRounds = (allSummaries.reduce((s, g) => s + g.rounds, 0) / allSummaries.length).toFixed(1);

        const header = [
            `${'='.repeat(70)}`,
            `40场8人身份局8回合通用审计汇总`,
            `${'='.repeat(70)}`,
            ``,
            `总场次: ${allSummaries.length}`,
            `错误场次: ${errorGames}  总错误数: ${totalErrors}`,
            `技能触发总次数: ${totalSkills}`,
            `伤害事件总次数: ${totalDamage}`,
            `死亡事件总次数: ${totalDeaths}`,
            `平均回合数: ${avgRounds}`,
            ``,
            `各场次详情:`,
        ];

        for (const s of allSummaries) {
            header.push(`  Game ${s.gameIndex + 1}: 主公=${s.lordHero} 轮次=${s.turnCount} 胜者=${s.winner} 技能=${s.skillActivationCount} 伤害=${s.damageCount} 死亡=${s.deathCount} 错误=${s.errors.length} 存活=${s.alivePlayers.length}`);
        }

        const fullOutput = [...header, '', ...allLogs].join('\n');

        // 保存到文件
        const outputDir = join(__dirname, '..', 'test_output');
        try { mkdirSync(outputDir, { recursive: true }); } catch (e) { /* 已存在 */ }
        const outputFile = join(outputDir, `e2e_40game_audit_${Date.now()}.txt`);
        writeFileSync(outputFile, fullOutput, 'utf-8');

        console.log(`\n日志已保存: ${outputFile}`);
        console.log(header.join('\n'));

        expect(totalErrors).toBe(0);
    }, 1800000);
});
