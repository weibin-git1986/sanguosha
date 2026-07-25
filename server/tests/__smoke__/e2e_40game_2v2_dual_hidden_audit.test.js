/**
 * 40 场 4 人 2v2 模式双暗将审计测试
 *
 * 用途：跑 40 场 4 人 2v2 模式（每局限 8 回合，双暗将模式），收集完整游戏日志到文件，
 *       用于人工细致分析和 bug 查找。
 *       2v2 双暗将模式：4 人交叉分队（蓝/红），每人 2 名武将（主+副），初始全暗将，
 *       亮将后按武将势力动态分队，首亮奖励摸 3 张。
 *
 * 用法：npx vitest run tests/__smoke__/e2e_40game_2v2_dual_hidden_audit.test.js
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
const PLAYER_COUNT = 4;
const MAX_ROUNDS = 8;
const TURNS_PER_ROUND = PLAYER_COUNT;
const MAX_TURNS = MAX_ROUNDS * TURNS_PER_ROUND;

function buildRoom(aiPlayerIds) {
    return {
        id: `test-room-2v2-dual-hidden-40game`,
        options: {
            gameMode: '2v2',              // 2v2 模式
            heroSelectCount: 6,            // 双暗将模式下需要更多候选武将
            isDualHeroMode: true,          // 启用双武将模式
            dualHeroSubMode: 'an',         // 暗双将（主+副武将初始全暗）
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
                isDualHeroMode: true,
                dualHeroSubMode: 'an',
            }));
        },
    };
}

function autoSelectHero(engine) {
    for (const p of engine.players) {
        if (!p.isAI) continue;
        if (engine.heroSelectResults.has(p.id)) {
            const selected = engine.heroSelectResults.get(p.id);
            if (Array.isArray(selected) && selected.length >= engine.heroesPerPlayer) continue;
        }
        engine.aiSelectHero(p.id);
    }
}

async function runOneGame(gameIndex, allLogs, allErrorsByGame) {
    const engine = new GameEngine();
    engine.testMode = true;
    const aiIds = Array.from({ length: PLAYER_COUNT }, (_, i) => `ai${i + 1}`);
    engine.initGame(buildRoom(aiIds));

    // 双武将选将
    for (let attempt = 0; attempt < 20; attempt++) {
        autoSelectHero(engine);
        await new Promise(r => setTimeout(r, 200));
        const allDone = engine.players.every(p => {
            const sel = engine.heroSelectResults.get(p.id);
            return Array.isArray(sel) && sel.length >= engine.heroesPerPlayer;
        });
        if (allDone) break;
    }
    await new Promise(r => setTimeout(r, 500));

    const aiRunner = new AIGameRunner(engine, new Map(), { fastMode: true });
    const errors = [];
    let turnCount = 0;

    const gameLogs = [];
    const onLog = (entry) => {
        gameLogs.push(`[${entry.type || 'system'}] T${turnCount} ${entry.message}`);
    };
    engine.on('game_log', onLog);

    const skillActivations = [];
    engine.on('skill_activated', (data) => {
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

    const cardUses = [];
    engine.on('card_used_from_hand', (data) => {
        cardUses.push({
            turn: turnCount,
            playerId: data?.playerId || '',
            cardKey: data?.card?.key || '',
        });
    });

    const damageEvents = [];
    engine.on('damage', (data) => {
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

    const deathEvents = [];
    engine.on('player_death', (data) => {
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

    const revealEvents = [];
    engine.on('hero_revealed', (data) => {
        const player = engine.getPlayer(data?.playerId);
        revealEvents.push({
            turn: turnCount,
            playerId: data?.playerId || '',
            playerName: player ? engine.getPlayerLogName(player) : (data?.playerId || '?'),
            heroKey: data?.heroKey || '',
            slot: data?.slot || '',
            timing: data?.timing || '',
        });
    });

    // 收集队伍分配事件（2v2 + 暗双将特有）
    const teamAssignEvents = [];
    engine.on('teams_assigned', (data) => {
        teamAssignEvents.push({
            turn: turnCount,
            teams: data?.teams || null,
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

    if (engine.gameState === 'playing' && turnCount >= MAX_TURNS) {
        gameLogs.push(`[system] T${turnCount} 游戏达到最大回合数上限（${MAX_TURNS}回合），强制结束，判定为平局`);
    }

    engine.off('game_log', onLog);

    const playerInfos = engine.players.map(p => ({
        name: p.name,
        heroKey: p.heroKey,
        heroKeys: p.heroKeys || [],
        role: p.role,
        team: p.team,
        faction: p.faction,
        isDead: p.isDead,
        logName: engine.getPlayerLogName(p),
        // 修复（2026-07-24 BUG-011）：改读 heroes[].data.skills（不可变原始配置），
        //   而非 p.skills（可变运行时状态，会被断肠清空导致显示为空）
        skills: (p.heroes || []).flatMap(h =>
            (h.data?.skills || []).map(s => typeof s === 'string' ? s : (s.name || s.id || ''))
        ).filter(Boolean),
        heroes: (p.heroes || []).map(h => ({
            key: h.key,
            slot: h.slot,
            status: h.status,
            name: h.data?.name || h.key,
        })),
    }));

    const winnerCN = (() => {
        if (engine.gameWinner === 'blue') return '蓝队';
        if (engine.gameWinner === 'red') return '红队';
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
        errors,
        skillActivationCount: skillActivations.length,
        cardUseCount: cardUses.length,
        damageCount: damageEvents.length,
        deathCount: deathEvents.length,
        revealCount: revealEvents.length,
        teamAssignCount: teamAssignEvents.length,
        alivePlayers: playerInfos.filter(p => !p.isDead),
        deadPlayers: playerInfos.filter(p => p.isDead),
    };

    // 输出汇总
    const lines = [];
    lines.push(`${'='.repeat(70)}`);
    lines.push(`Game ${gameIndex + 1}/${GAME_COUNT} (2v2双暗将)  轮次=${turnCount}/${MAX_TURNS}  胜者=${summary.winnerCN}  错误=${errors.length}`);
    lines.push(`技能触发:${skillActivations.length}  卡牌使用:${cardUses.length}  伤害:${damageEvents.length}  死亡:${deathEvents.length}  亮将:${revealEvents.length}  分队:${teamAssignEvents.length}`);
    lines.push(`存活(${summary.alivePlayers.length}): ${summary.alivePlayers.map(p => `${p.logName}[${p.team || '无队'}]`).join(', ')}`);
    if (summary.deadPlayers.length > 0) {
        lines.push(`死亡(${summary.deadPlayers.length}): ${summary.deadPlayers.map(p => `${p.logName}[${p.team || '无队'}]`).join(', ')}`);
    }

    // 玩家武将配置
    lines.push(`\n--- 玩家武将配置 ---`);
    for (const p of playerInfos) {
        const heroStatus = p.heroes.map(h => `${h.name}(${h.slot}:${h.status === 'revealed' ? '明' : h.status === 'hidden' ? '暗' : h.status})`).join(' + ');
        lines.push(`  ${p.logName} [team=${p.team || '无'}]: ${heroStatus}  势力=${p.faction || '?'}  技能=[${p.skills.join(',')}]`);
    }

    // 队伍分配事件
    if (teamAssignEvents.length > 0) {
        lines.push(`\n--- 队伍分配事件 (${teamAssignEvents.length}) ---`);
        for (const t of teamAssignEvents) {
            lines.push(`  T${t.turn} 队伍分配: ${JSON.stringify(t.teams)}`);
        }
    }

    // 亮将事件
    if (revealEvents.length > 0) {
        lines.push(`\n--- 亮将事件 (${revealEvents.length}) ---`);
        for (const r of revealEvents) {
            lines.push(`  T${r.turn} ${r.playerName} 亮将 ${r.heroKey} (slot=${r.slot}, timing=${r.timing})`);
        }
    }

    if (skillActivations.length > 0) {
        lines.push(`\n--- 技能触发 (${skillActivations.length}) ---`);
        for (const s of skillActivations) {
            lines.push(`  T${s.turn} [${s.skillName}] ${s.message}`);
        }
    }

    if (damageEvents.length > 0) {
        lines.push(`\n--- 伤害事件 (${damageEvents.length}) ---`);
        for (const d of damageEvents) {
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

describe('E2E 40场4人2v2双暗将模式审计测试', () => {
    it('运行 40 场 2v2 双暗将对局并输出完整日志', async () => {
        const allLogs = [];
        const allSummaries = [];
        const allErrorsByGame = [];

        for (let i = 0; i < GAME_COUNT; i++) {
            const summary = await runOneGame(i, allLogs, allErrorsByGame);
            allSummaries.push(summary);
            console.log(`\n===== Game ${i + 1}/${GAME_COUNT} (2v2双暗将) =====`);
            console.log(`Turns: ${summary.turnCount}, Winner: ${summary.winner}, Errors: ${summary.errors.length}, Skills: ${summary.skillActivationCount}, Damage: ${summary.damageCount}, Deaths: ${summary.deathCount}, Reveals: ${summary.revealCount}, TeamAssigns: ${summary.teamAssignCount}`);
        }

        // 汇总统计
        const totalErrors = allSummaries.reduce((s, g) => s + g.errors.length, 0);
        const errorGames = allSummaries.filter(g => g.errors.length > 0).length;
        const totalSkills = allSummaries.reduce((s, g) => s + g.skillActivationCount, 0);
        const totalDamage = allSummaries.reduce((s, g) => s + g.damageCount, 0);
        const totalDeaths = allSummaries.reduce((s, g) => s + g.deathCount, 0);
        const totalReveals = allSummaries.reduce((s, g) => s + g.revealCount, 0);
        const totalTeamAssigns = allSummaries.reduce((s, g) => s + g.teamAssignCount, 0);
        const avgRounds = (allSummaries.reduce((s, g) => s + g.rounds, 0) / allSummaries.length).toFixed(1);
        const blueWins = allSummaries.filter(g => g.winner === 'blue').length;
        const redWins = allSummaries.filter(g => g.winner === 'red').length;
        const draws = allSummaries.filter(g => !g.winner).length;

        const header = [
            `${'='.repeat(70)}`,
            `40场4人2v2模式8回合双暗将审计汇总`,
            `${'='.repeat(70)}`,
            ``,
            `总场次: ${allSummaries.length}`,
            `错误场次: ${errorGames}  总错误数: ${totalErrors}`,
            `蓝队胜: ${blueWins}  红队胜: ${redWins}  平局: ${draws}`,
            `技能触发总次数: ${totalSkills}`,
            `伤害事件总次数: ${totalDamage}`,
            `死亡事件总次数: ${totalDeaths}`,
            `亮将事件总次数: ${totalReveals}`,
            `队伍分配事件总次数: ${totalTeamAssigns}`,
            `平均回合数: ${avgRounds}`,
            ``,
            `各场次详情:`,
        ];

        for (const s of allSummaries) {
            header.push(`  Game ${s.gameIndex + 1}: 轮次=${s.turnCount} 胜者=${s.winnerCN} 技能=${s.skillActivationCount} 伤害=${s.damageCount} 死亡=${s.deathCount} 亮将=${s.revealCount} 分队=${s.teamAssignCount} 错误=${s.errors.length} 存活=${s.alivePlayers.length}`);
        }

        const fullOutput = [...header, '', ...allLogs].join('\n');

        const outputDir = join(__dirname, '..', 'test_output');
        try { mkdirSync(outputDir, { recursive: true }); } catch (e) { /* 已存在 */ }
        const outputFile = join(outputDir, `e2e_40game_2v2_dual_hidden_audit_${Date.now()}.txt`);
        writeFileSync(outputFile, fullOutput, 'utf-8');

        console.log(`\n日志已保存: ${outputFile}`);
        console.log(header.join('\n'));

        expect(totalErrors).toBe(0);
    }, 3600000);  // 60 分钟超时
});
