/**
 * 1000 局批量测试 - 多模式多人数覆盖 + 全面统计收集
 *
 * 模式覆盖：
 *   - FREE 2人 × 300局
 *   - FREE 3人 × 200局
 *   - IDENTITY 5人 × 300局
 *   - IDENTITY 8人 × 100局
 *   - 2V2 4人 × 100局
 *
 * 统计内容：
 *   1. 卡牌使用统计（cardKey → 次数）
 *   2. 技能使用统计（skillId → 次数）
 *   3. 玩家每回合造成/受到伤害
 *   4. 击杀时场上局势（玩家身份+血量+手牌+装备+存活情况）
 *   5. 身份场胜利者身份
 *   6. 玩家信息统一带身份（role 字段）
 *   7. AOE 技能使用记录（使用者身份+目标身份分布）
 *
 * 输出：server/tests/output/YYYYMMDD_batch_N/
 *   - summary.txt       汇总报告
 *   - detail_log.txt    详细对局日志
 *   - stats.json        结构化统计数据（供后续分析）
 */

import { GameEngine, GAME_PHASES, GAME_MODES } from '../src/services/GameEngine.js';
import { AIGameRunner } from '../src/services/AIBrain.js';
import { existsSync, mkdirSync, writeFileSync, appendFileSync } from 'fs';
import { join } from 'path';

// ===== 模式配置 =====
const MODE_PLAN = [
    { mode: 'FREE',     playerCount: 2, count: 300, label: 'FREE_2P' },
    { mode: 'FREE',     playerCount: 3, count: 200, label: 'FREE_3P' },
    { mode: 'IDENTITY', playerCount: 5, count: 300, label: 'ID_5P' },
    { mode: 'IDENTITY', playerCount: 8, count: 100, label: 'ID_8P' },
    { mode: 'MODE_2V2', playerCount: 4, count: 100, label: '2V2_4P' }
];
const TOTAL_GAMES = MODE_PLAN.reduce((s, m) => s + m.count, 0);

// ===== 玩家昵称池 =====
const NICKNAMES = [
    '曹操', '刘备', '孙权', '张角', '董卓', '袁绍', '司马懿', '诸葛亮',
    '关羽', '张飞', '赵云', '马超', '黄忠', '魏延', '吕布', '貂蝉',
    '周瑜', '陆逊', '甘宁', '太史慈', '孙尚香', '大乔', '小乔', '华佗'
];

// ===== 跟踪事件 =====
const TRACKED_EVENTS = [
    'hero_selected', 'turn_start', 'turn_end', 'phase_change',
    'card_played', 'card_draw', 'card_use', 'card_shown',
    'cards_discarded', 'card_stolen', 'card_removed',
    'skill_activated', 'damage', 'player_dying', 'player_death',
    'heal', 'lose_hp', 'judge_start', 'judge_result',
    'equip_change', 'chain_change', 'wugu_cards',
    'sha_dodged', 'game_end'
];

// AOE 卡牌 key 集合
const AOE_CARD_KEYS = new Set(['nanman', 'wanjian', 'taoyuan', 'wugu', 'fancheng'/* 如有 */]);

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

/**
 * 单局运行
 */
async function runOneGame(gameIndex, modeConfig) {
    const { mode, playerCount, label } = modeConfig;
    const useIdentity = mode === 'IDENTITY';
    const use2V2 = mode === 'MODE_2V2';

    const room = new MockRoom(`room-${gameIndex}`, {
        gameMode: GAME_MODES[mode],
        heroSelectCount: 6
    });
    for (let i = 0; i < playerCount; i++) {
        room.addPlayer({
            id: `p${i}`,
            nickname: NICKNAMES[i] || `P${i}`,
            isAI: true,
            socketId: `p${i}`
        });
    }

    const engine = new GameEngine();
    engine.fastMode = true;  // 禁用所有决策延时（仅供批量模拟）
    const aiRunner = new AIGameRunner(engine, new Map(), { fastMode: true });

    // ===== 统计容器 =====
    const eventCounts = {};
    TRACKED_EVENTS.forEach(e => { eventCounts[e] = 0; });

    const skillUseCount = {};       // skillId → 次数
    const cardUseCount = {};        // cardKey → 次数
    const errorLogs = [];

    // 每回合伤害统计：[{playerId, turn, damageDealt, damageTaken}]
    const turnDamageRecords = [];
    // 击杀记录：[{killerId, victimId, killerRole, victimRole, boardState: {...}}]
    const killRecords = [];
    // AOE 使用记录：[{cardKey, sourceId, sourceRole, targetIds, targetRoles, turn}]
    const aoeUseRecords = [];

    // 当前回合数（每 turn_start +1）
    let currentTurn = 0;
    // 当前回合的伤害累计
    let currentTurnDamage = {};

    // 错误捕获
    const originalConsoleError = console.error;
    const errorCapture = (...args) => {
        const msg = args.map(a => typeof a === 'string' ? a : (a?.message || JSON.stringify(a))).join(' ');
        if (msg.includes('[AIBrain]') || msg.includes('[ActionDecisionEngine]') ||
            msg.includes('[SkillRegistry]') || msg.includes('[GameEngine]') ||
            msg.includes('Error') || msg.includes('error')) {
            errorLogs.push(msg.slice(0, 300));
        }
    };
    console.error = errorCapture;

    // 事件订阅
    TRACKED_EVENTS.forEach(eventName => {
        engine.on(eventName, () => { eventCounts[eventName]++; });
    });

    // 技能使用
    engine.on('skill_activated', (data) => {
        const sid = data?.skillId || data?.skill || 'unknown';
        skillUseCount[sid] = (skillUseCount[sid] || 0) + 1;
    });

    // 卡牌使用（统一 card_use 和 card_played）
    const recordCard = (data) => {
        const card = data?.card;
        const key = card?.key || card?.name || 'unknown';
        cardUseCount[key] = (cardUseCount[key] || 0) + 1;
    };
    engine.on('card_use', recordCard);
    engine.on('card_played', recordCard);

    // 回合开始：初始化当前回合伤害累计
    engine.on('turn_start', () => {
        currentTurn++;
        currentTurnDamage = {};
        for (const p of engine.players) {
            currentTurnDamage[p.id] = { damageDealt: 0, damageTaken: 0 };
        }
    });

    // 回合结束：保存当前回合伤害
    engine.on('turn_end', () => {
        for (const p of engine.players) {
            const dmg = currentTurnDamage[p.id] || { damageDealt: 0, damageTaken: 0 };
            if (dmg.damageDealt > 0 || dmg.damageTaken > 0) {
                turnDamageRecords.push({
                    playerId: p.id,
                    playerName: p.name,
                    playerRole: p.role || null,
                    turn: currentTurn,
                    damageDealt: dmg.damageDealt,
                    damageTaken: dmg.damageTaken
                });
            }
        }
    });

    // 伤害事件：累计到当前回合
    engine.on('damage', (data) => {
        const { sourceId, targetId, amount } = data;
        if (!sourceId || !targetId || !amount) return;
        if (currentTurnDamage[sourceId]) {
            currentTurnDamage[sourceId].damageDealt += amount;
        }
        if (currentTurnDamage[targetId]) {
            currentTurnDamage[targetId].damageTaken += amount;
        }
    });

    // 玩家死亡：记录击杀时场上局势
    engine.on('player_death', (data) => {
        const { playerId, killerId } = data;
        const victim = engine.players.find(p => p.id === playerId);
        const killer = killerId ? engine.players.find(p => p.id === killerId) : null;
        const boardState = engine.players.map(p => ({
            id: p.id,
            name: p.name,
            role: p.role || null,
            isDead: p.isDead,
            hp: p.hp,
            maxHp: p.maxHp,
            handCount: p.handCards?.length || 0,
            equipCount: Object.values(p.equipments || {}).filter(c => c).length,
            hero: p.hero ? { key: p.hero.key, name: p.hero.name } : null
        }));
        killRecords.push({
            killerId,
            killerName: killer?.name || null,
            killerRole: killer?.role || null,
            victimId: playerId,
            victimName: victim?.name || null,
            victimRole: victim?.role || null,
            turn: currentTurn,
            boardState
        });
    });

    // AOE 卡牌使用记录（在 card_use 时检查）
    engine.on('card_use', (data) => {
        const card = data?.card;
        const key = card?.key;
        if (!key || !AOE_CARD_KEYS.has(key)) return;
        const sourceId = data?.playerId;
        const source = engine.players.find(p => p.id === sourceId);
        const targetIds = data?.targets || [];
        const targets = targetIds.map(tid => engine.players.find(p => p.id === tid)).filter(p => p);
        aoeUseRecords.push({
            cardKey: key,
            cardName: card?.name || key,
            sourceId,
            sourceName: source?.name || null,
            sourceRole: source?.role || null,
            targetIds,
            targetRoles: targets.map(t => t.role || null),
            turn: currentTurn
        });
    });

    let turnCount = 0;
    let playerDeathCount = 0;
    engine.on('turn_end', () => { turnCount++; });
    engine.on('player_death', () => { playerDeathCount++; });

    const MAX_WAIT = 180000;  // 3 分钟超时（8人身份场可能较慢）
    let timeoutId;
    let resolved = false;

    const gamePromise = new Promise((resolve) => {
        engine.on('game_end', (data) => {
            if (resolved) return;
            resolved = true;
            clearTimeout(timeoutId);
            console.error = originalConsoleError;
            resolve({
                success: true,
                eventCounts,
                turnCount,
                winner: data?.winner || null,
                winnerReason: data?.reason || null,
                playerDeathCount,
                mode: label,
                players: playerCount,
                skillUseCount,
                cardUseCount,
                turnDamageRecords,
                killRecords,
                aoeUseRecords,
                errorLogs,
                // 最终玩家身份信息
                finalPlayers: engine.players.map(p => ({
                    id: p.id,
                    name: p.name,
                    role: p.role || null,
                    isDead: p.isDead,
                    hp: p.hp,
                    heroKey: p.heroKey || null,
                    // 双将模式的副将
                    heroKeys: p.heroKeys || null
                }))
            });
        });
    });

    const timeoutPromise = new Promise((resolve) => {
        timeoutId = setTimeout(() => {
            if (resolved) return;
            resolved = true;
            const alive = engine.players.filter(p => !p.isDead);
            console.error = originalConsoleError;
            resolve({
                success: false,
                error: `Timeout (${MAX_WAIT / 1000}s), alive=${alive.length}, phase=${engine.phase}`,
                eventCounts,
                turnCount,
                playerDeathCount,
                mode: label,
                players: playerCount,
                skillUseCount,
                cardUseCount,
                turnDamageRecords,
                killRecords,
                aoeUseRecords,
                errorLogs,
                finalPlayers: engine.players.map(p => ({
                    id: p.id, name: p.name, role: p.role || null, isDead: p.isDead, hp: p.hp,
                    heroKey: p.heroKey || null
                }))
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
        return {
            gameIndex,
            success: false,
            error: err.message,
            eventCounts, turnCount: 0, playerDeathCount: 0,
            mode: label, players: playerCount,
            skillUseCount, cardUseCount,
            turnDamageRecords, killRecords, aoeUseRecords, errorLogs,
            finalPlayers: []
        };
    }
}

/**
 * 主函数：运行所有对局，输出汇总报告 + 详细日志 + stats.json
 */
async function main() {
    const startTime = Date.now();
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');

    // 找一个不冲突的批次号
    let batchNum = 1;
    let outputDir;
    while (true) {
        outputDir = join(process.cwd(), 'tests', 'output', `${dateStr}_batch_${batchNum}`);
        if (!existsSync(outputDir)) break;
        batchNum++;
    }
    mkdirSync(outputDir, { recursive: true });

    const summaryPath = join(outputDir, 'summary.txt');
    const detailLogPath = join(outputDir, 'detail_log.txt');
    const statsPath = join(outputDir, 'stats.json');

    console.log(`\n${'='.repeat(70)}`);
    console.log(`  三国杀 1000 局批量测试`);
    console.log(`  输出目录: ${outputDir}`);
    console.log(`  模式: ${MODE_PLAN.map(m => `${m.label}×${m.count}`).join(' / ')}`);
    console.log(`  开始: ${new Date().toISOString()}`);
    console.log(`${'='.repeat(70)}\n`);

    writeFileSync(summaryPath, `三国杀 1000 局批量测试\n开始: ${new Date().toISOString()}\n输出目录: ${outputDir}\n${'='.repeat(70)}\n\n`);
    writeFileSync(detailLogPath, `详细对局日志\n开始: ${new Date().toISOString()}\n${'='.repeat(70)}\n\n`);

    // ===== 运行所有对局 =====
    const allResults = [];
    let passed = 0, failed = 0;
    let gameCounter = 0;

    for (const modeConfig of MODE_PLAN) {
        console.log(`\n--- 模式: ${modeConfig.label} (${modeConfig.count}局) ---`);
        for (let i = 0; i < modeConfig.count; i++) {
            gameCounter++;
            const gameStart = Date.now();
            const result = await runOneGame(gameCounter, modeConfig);
            allResults.push(result);

            const duration = ((Date.now() - gameStart) / 1000).toFixed(1);
            if (result.success) {
                passed++;
                const winnerStr = result.winner ? `胜者=${result.winner}` : '无胜者';
                console.log(`  [${gameCounter}/${TOTAL_GAMES}] ${modeConfig.label} PASS (${result.turnCount}t, ${result.playerDeathCount}死, ${duration}s, ${winnerStr})`);

                // 写详细日志
                appendFileSync(detailLogPath, `Game ${gameCounter} [${modeConfig.label}] PASS turns=${result.turnCount} deaths=${result.playerDeathCount} winner=${result.winner || 'none'} reason=${result.winnerReason || '-'}\n`);
                appendFileSync(detailLogPath, `  最终玩家:\n`);
                for (const p of result.finalPlayers || []) {
                    appendFileSync(detailLogPath, `    - ${p.name} [${p.role || '-'}] hp=${p.hp} dead=${p.isDead} hero=${p.heroKey || '-'}\n`);
                }
                if (result.killRecords && result.killRecords.length > 0) {
                    appendFileSync(detailLogPath, `  击杀记录:\n`);
                    for (const k of result.killRecords) {
                        appendFileSync(detailLogPath, `    - T${k.turn} ${k.killerName}[${k.killerRole || '-'}] 击杀 ${k.victimName}[${k.victimRole || '-'}]\n`);
                    }
                }
                if (result.aoeUseRecords && result.aoeUseRecords.length > 0) {
                    appendFileSync(detailLogPath, `  AOE 使用:\n`);
                    for (const a of result.aoeUseRecords) {
                        appendFileSync(detailLogPath, `    - T${a.turn} ${a.sourceName}[${a.sourceRole || '-'}] 使用 ${a.cardName} 目标身份=[${a.targetRoles.join(',')}] \n`);
                    }
                }
                appendFileSync(detailLogPath, `\n`);
            } else {
                failed++;
                console.error(`  [${gameCounter}/${TOTAL_GAMES}] ${modeConfig.label} FAIL (${result.turnCount}t, ${duration}s): ${result.error}`);
                appendFileSync(detailLogPath, `Game ${gameCounter} [${modeConfig.label}] FAIL turns=${result.turnCount} error=${result.error}\n\n`);
            }

            if (gameCounter % 50 === 0) {
                const elapsed = ((Date.now() - startTime) / 60000).toFixed(1);
                const eta = ((Date.now() - startTime) / gameCounter * (TOTAL_GAMES - gameCounter) / 60000).toFixed(1);
                console.log(`  [进度: ${gameCounter}/${TOTAL_GAMES} | 已用: ${elapsed}min | 预计剩余: ${eta}min]`);
            }
        }
    }

    // ===== 汇总统计 =====
    const totalTime = ((Date.now() - startTime) / 60000).toFixed(1);

    // 按模式分组
    const byMode = {};
    for (const r of allResults) {
        if (!byMode[r.mode]) byMode[r.mode] = { passed: 0, failed: 0, results: [] };
        if (r.success) byMode[r.mode].passed++;
        else byMode[r.mode].failed++;
        byMode[r.mode].results.push(r);
    }

    // 汇总卡牌/技能使用
    const totalSkillUse = {};
    const totalCardUse = {};
    const allKillRecords = [];
    const allAoeUseRecords = [];
    const allTurnDamageRecords = [];
    const winnerCount = {};         // 胜利者身份统计（身份场）
    const killerRoleCount = {};     // 击杀者身份分布
    const victimRoleCount = {};     // 被击杀者身份分布

    for (const r of allResults) {
        if (r.skillUseCount) {
            for (const [sid, cnt] of Object.entries(r.skillUseCount)) {
                totalSkillUse[sid] = (totalSkillUse[sid] || 0) + cnt;
            }
        }
        if (r.cardUseCount) {
            for (const [key, cnt] of Object.entries(r.cardUseCount)) {
                totalCardUse[key] = (totalCardUse[key] || 0) + cnt;
            }
        }
        if (r.killRecords) allKillRecords.push(...r.killRecords);
        if (r.aoeUseRecords) allAoeUseRecords.push(...r.aoeUseRecords);
        if (r.turnDamageRecords) allTurnDamageRecords.push(...r.turnDamageRecords);

        if (r.success && r.mode && r.mode.startsWith('ID_') && r.winner) {
            winnerCount[r.winner] = (winnerCount[r.winner] || 0) + 1;
        }

        if (r.killRecords) {
            for (const k of r.killRecords) {
                if (k.killerRole) killerRoleCount[k.killerRole] = (killerRoleCount[k.killerRole] || 0) + 1;
                if (k.victimRole) victimRoleCount[k.victimRole] = (victimRoleCount[k.victimRole] || 0) + 1;
            }
        }
    }

    // 错误日志去重
    const allErrorLogs = [];
    for (const r of allResults) {
        if (r.errorLogs && r.errorLogs.length > 0) {
            r.errorLogs.forEach(msg => allErrorLogs.push({ game: r.gameIndex, mode: r.mode, msg }));
        }
    }
    const errorMsgCount = {};
    for (const e of allErrorLogs) {
        const key = e.msg.slice(0, 150);
        errorMsgCount[key] = (errorMsgCount[key] || 0) + 1;
    }

    // ===== 生成汇总报告 =====
    const lines = [];
    lines.push(`\n${'='.repeat(70)}`);
    lines.push(`  1000 局批量测试结果汇总`);
    lines.push(`  总耗时: ${totalTime} 分钟`);
    lines.push(`  结束: ${new Date().toISOString()}`);
    lines.push(`${'='.repeat(70)}\n`);

    lines.push(`总计: ${TOTAL_GAMES}局 | 通过: ${passed} | 失败: ${failed} (${(passed / TOTAL_GAMES * 100).toFixed(1)}%)\n`);

    lines.push(`按模式统计:`);
    for (const m of MODE_PLAN) {
        const stats = byMode[m.label];
        if (stats) {
            const total = stats.passed + stats.failed;
            lines.push(`  ${m.label.padEnd(10)} ${stats.passed}/${total} 通过 (平均${(stats.results.reduce((s, r) => s + r.turnCount, 0) / Math.max(stats.passed, 1)).toFixed(1)}回合/局)`);
        }
    }

    lines.push(`\n${'='.repeat(70)}`);
    lines.push(`身份场胜利者统计:`);
    Object.entries(winnerCount).sort((a, b) => b[1] - a[1]).forEach(([w, c]) => {
        lines.push(`  ${w.padEnd(10)} ${c} 局`);
    });

    lines.push(`\n${'='.repeat(70)}`);
    lines.push(`击杀者身份分布:`);
    Object.entries(killerRoleCount).sort((a, b) => b[1] - a[1]).forEach(([role, c]) => {
        lines.push(`  ${role.padEnd(10)} ${c} 次`);
    });

    lines.push(`\n被击杀者身份分布:`);
    Object.entries(victimRoleCount).sort((a, b) => b[1] - a[1]).forEach(([role, c]) => {
        lines.push(`  ${role.padEnd(10)} ${c} 次`);
    });

    lines.push(`\n${'='.repeat(70)}`);
    lines.push(`卡牌使用统计 (共 ${Object.keys(totalCardUse).length} 种):`);
    Object.entries(totalCardUse).sort((a, b) => b[1] - a[1]).forEach(([key, cnt]) => {
        const mark = AOE_CARD_KEYS.has(key) ? ' [AOE]' : '';
        lines.push(`  ${key.padEnd(15)} ${cnt}${mark}`);
    });

    lines.push(`\n${'='.repeat(70)}`);
    lines.push(`技能使用统计 (共 ${Object.keys(totalSkillUse).length} 种):`);
    Object.entries(totalSkillUse).sort((a, b) => b[1] - a[1]).forEach(([sid, cnt]) => {
        lines.push(`  ${sid.padEnd(20)} ${cnt}`);
    });

    lines.push(`\n${'='.repeat(70)}`);
    lines.push(`AOE 卡牌使用记录分析 (共 ${allAoeUseRecords.length} 次):`);
    // 按 AOE 卡牌分组
    const aoeByCard = {};
    for (const a of allAoeUseRecords) {
        if (!aoeByCard[a.cardKey]) aoeByCard[a.cardKey] = [];
        aoeByCard[a.cardKey].push(a);
    }
    for (const [cardKey, records] of Object.entries(aoeByCard)) {
        lines.push(`\n  【${records[0].cardName}】共 ${records.length} 次:`);
        // 按使用者身份分组
        const bySourceRole = {};
        for (const r of records) {
            const role = r.sourceRole || 'unknown';
            if (!bySourceRole[role]) bySourceRole[role] = { count: 0, targetRolesList: [] };
            bySourceRole[role].count++;
            bySourceRole[role].targetRolesList.push(r.targetRoles);
        }
        Object.entries(bySourceRole).forEach(([role, info]) => {
            lines.push(`    使用者身份=${role} 共 ${info.count} 次`);
            // 统计目标身份组合
            const targetComboCount = {};
            for (const tr of info.targetRolesList) {
                const key = tr.sort().join(',') || '(无目标)';
                targetComboCount[key] = (targetComboCount[key] || 0) + 1;
            }
            Object.entries(targetComboCount).sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([combo, c]) => {
                lines.push(`      目标身份组合 [${combo}]: ${c}次`);
            });
        });
    }

    lines.push(`\n${'='.repeat(70)}`);
    lines.push(`每回合伤害统计 (共 ${allTurnDamageRecords.length} 条伤害记录):`);
    // 按 role 分组统计平均伤害
    const roleDamageStats = {};
    for (const d of allTurnDamageRecords) {
        const role = d.playerRole || 'unknown';
        if (!roleDamageStats[role]) roleDamageStats[role] = { dealtSum: 0, takenSum: 0, count: 0 };
        roleDamageStats[role].dealtSum += d.damageDealt;
        roleDamageStats[role].takenSum += d.damageTaken;
        roleDamageStats[role].count++;
    }
    lines.push(`  按身份平均每回合伤害:`);
    Object.entries(roleDamageStats).sort((a, b) => b[1].dealtSum - a[1].dealtSum).forEach(([role, s]) => {
        lines.push(`    ${role.padEnd(10)} 造成平均 ${(s.dealtSum / s.count).toFixed(2)} 受到平均 ${(s.takenSum / s.count).toFixed(2)} (共 ${s.count} 回合)`);
    });

    lines.push(`\n${'='.repeat(70)}`);
    if (allErrorLogs.length > 0) {
        lines.push(`捕获错误日志 (${allErrorLogs.length} 条，去重后 ${Object.keys(errorMsgCount).length} 种):`);
        Object.entries(errorMsgCount).sort((a, b) => b[1] - a[1]).slice(0, 30).forEach(([msg, cnt]) => {
            lines.push(`  [${cnt}次] ${msg}`);
        });
        if (Object.keys(errorMsgCount).length > 30) {
            lines.push(`  ... 还有 ${Object.keys(errorMsgCount).length - 30} 种错误未显示`);
        }
    } else {
        lines.push(`无错误日志`);
    }

    lines.push(`\n${'='.repeat(70)}`);
    lines.push(`输出文件:`);
    lines.push(`  - summary.txt       (本文件)`);
    lines.push(`  - detail_log.txt    (${allResults.length} 局详细日志)`);
    lines.push(`  - stats.json        (结构化数据，供后续分析)`);
    lines.push(`${'='.repeat(70)}\n`);

    const summaryContent = lines.join('\n');
    appendFileSync(summaryPath, summaryContent);
    console.log(`\n${summaryContent}`);

    // 保存 stats.json
    const statsData = {
        meta: {
            total: TOTAL_GAMES,
            passed,
            failed,
            duration_min: parseFloat(totalTime),
            date: dateStr,
            batch: batchNum,
            modes: MODE_PLAN
        },
        byMode,
        totalSkillUse,
        totalCardUse,
        winnerCount,
        killerRoleCount,
        victimRoleCount,
        allKillRecords,
        allAoeUseRecords,
        roleDamageStats,
        errorLogs: allErrorLogs.slice(0, 200)  // 限制大小
    };
    writeFileSync(statsPath, JSON.stringify(statsData, null, 2));
    console.log(`stats.json 已保存到: ${statsPath}`);

    process.exit(failed > 0 ? 1 : 0);
}

main().catch(err => {
    console.error('Fatal:', err);
    process.exit(1);
});
