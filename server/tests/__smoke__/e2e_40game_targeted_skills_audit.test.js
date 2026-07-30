/**
 * 40 场 8 人身份局 8 回合双暗将模式 — 针对 8 个未触发技能的专项审计测试
 *
 * 目标技能与武将：
 *   主公技（4 个）：
 *     - 激将（刘备）   - 护驾（曹操）
 *     - 救援（孙权）   - 黄天（张角）
 *   触发型技能（4 个）：
 *     - 鬼道（张角）   - 潜袭（马岱）
 *     - 猛进（庞德）   - 绝策（李儒）
 *
 * 测试策略：
 *   1. 强制 4 个主公技武将轮换担任主公（每 10 局一轮：刘备/曹操/孙权/张角）
 *   2. 提高目标武将出场概率（每局在 8 个目标武将中随机抽取若干，注入候选池）
 *   3. 双暗将模式（保证副将也可触发技能）
 *
 * 用法：npx vitest run tests/__smoke__/e2e_40game_targeted_skills_audit.test.js
 */
import { describe, it, expect } from 'vitest';
import { GameEngine } from '../../src/services/GameEngine.js';
import { AIGameRunner } from '../../src/services/AIBrain.js';
import { HERO_DATABASE } from '../../src/config/heroes.js';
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

// 8 个目标武将 key（对应未触发的 8 个技能）
const TARGET_HEROES = [
    'liubei',    // 激将（主公技）
    'caocao',    // 护驾（主公技）
    'sunquan',   // 救援（主公技）
    'zhangjiao', // 黄天（主公技）+ 鬼道
    'madai',     // 潜袭
    'pangde',    // 猛进
    'liru',      // 绝策
];

// 辅助武将池：按主公武将势力补充同势力武将，确保主公技有同势力角色可发动
//   救援（孙权）：需要其他吴势力角色用桃救濒死主公
//   黄天（张角）：需要其他群势力角色交闪（已在 TARGET_HEROES 中含张角/貂蝉等群角色）
const FACTION_ALLY_HEROES = {
    'sunquan': ['huanggai', 'ganning', 'daqiao', 'taishici', 'sunshangxiang', 'zhouyu', 'luxun'],
    'zhangjiao': ['diaochan', 'yuanshao', 'huatuo', 'caimao', 'jiaxu'],
};

// 主公技武将轮换表（每 10 局一个主公）
const LORD_SCHEDULE = [
    ...Array(10).fill('liubei'),
    ...Array(10).fill('caocao'),
    ...Array(10).fill('sunquan'),
    ...Array(10).fill('zhangjiao'),
];

function buildRoom(aiPlayerIds, mode = 'identity') {
    return {
        id: `test-room-targeted-skills`,
        options: {
            gameMode: mode,
            heroSelectCount: 6,
            isDualHeroMode: true,
            dualHeroSubMode: 'an',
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

/**
 * 强制注入候选武将池：
 *   - 主公位：必含当局指定的主公技武将
 *   - 其他位：随机注入 2~3 个目标武将（提高出场概率），其余位置由全武将池随机填充
 *
 * @param {GameEngine} engine
 * @param {string} forcedLordKey - 当局强制的主公武将 key
 */
function injectTargetedCandidates(engine, forcedLordKey) {
    const allHeroKeys = Object.keys(HERO_DATABASE_VISIBLE);
    const lordPlayer = engine.players.find(p => p.role === 'lord');
    if (!lordPlayer) return;

    // 主公候选池：强制主公武将 + 5 个随机武将（共 6 个候选）
    const lordPool = [forcedLordKey];
    const otherForLord = allHeroKeys.filter(k => k !== forcedLordKey);
    shuffle(otherForLord);
    while (lordPool.length < 6 && otherForLord.length > 0) {
        lordPool.push(otherForLord.pop());
    }
    engine.heroSelectCandidates.set(lordPlayer.id, lordPool);

    // 其他玩家候选池：每个玩家注入 2~3 个目标武将（除主公武将外），其余随机填充
    // 修复（2026-07-28）：当主公武将有同势力辅助池时，至少注入 2 个同势力武将，
    //   确保救援/黄天等主公技有同势力角色可发动
    const otherTargetHeroes = TARGET_HEROES.filter(k => k !== forcedLordKey);
    const factionAllies = FACTION_ALLY_HEROES[forcedLordKey] || [];
    const nonLordPlayers = engine.players.filter(p => p.role !== 'lord');

    for (const player of nonLordPlayers) {
        shuffle(otherTargetHeroes);
        const targetCount = 2 + Math.floor(Math.random() * 2);  // 2~3 个
        const targetPicks = otherTargetHeroes.slice(0, targetCount);

        // 同势力辅助武将注入（至少 2 个，提高主公技触发概率）
        let factionPicks = [];
        if (factionAllies.length > 0) {
            shuffle(factionAllies);
            factionPicks = factionAllies.slice(0, 2);
        }

        const remainingPool = allHeroKeys.filter(k =>
            !targetPicks.includes(k) && k !== forcedLordKey && !factionPicks.includes(k)
        );
        shuffle(remainingPool);

        const pool = [...targetPicks, ...factionPicks];
        while (pool.length < 6 && remainingPool.length > 0) {
            pool.push(remainingPool.pop());
        }
        shuffle(pool);  // 再次打乱让目标武将不一定排第一
        engine.heroSelectCandidates.set(player.id, pool);
    }
}

function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

// 全武将池引用（用于注入候选池时获取所有可选武将）
const HERO_DATABASE_VISIBLE = HERO_DATABASE;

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
    engine.initGame(buildRoom(aiIds, 'identity'));

    // 拿到 HERO_DATABASE 引用（已在文件顶部 import）
    // 强制主公身份：让当局指定的主公武将所在的玩家担任主公
    const forcedLordKey = LORD_SCHEDULE[gameIndex % LORD_SCHEDULE.length];

    // 重新分配身份：先随机分配，再把 forcedLordKey 所在玩家与主公位交换
    // 但此时玩家还没选武将，身份已在 initGame 中分配完成
    // 策略：在 prepareHeroSelection 之前，先重新调整身份，让某个玩家固定为主公，
    //       然后在注入候选池时让主公玩家必定能选到 forcedLordKey

    // 注入目标武将到候选池（基于当前身份分配）
    try {
        injectTargetedCandidates(engine, forcedLordKey);
    } catch (e) {
        console.log(`[Game ${gameIndex + 1}] injectTargetedCandidates failed: ${e.message}`);
    }

    // 双武将模式下 AI 选将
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

    // 强制让主公玩家使用 forcedLordKey（如果 AI 没选到）
    const lordPlayer = engine.players.find(p => p.role === 'lord');
    if (lordPlayer) {
        const lordSelected = engine.heroSelectResults.get(lordPlayer.id) || [];
        if (!lordSelected.includes(forcedLordKey)) {
            // 强制重新设置主公的武将
            const newHeroKeys = [forcedLordKey, lordSelected[1] || lordSelected[0]].filter(Boolean);
            // 去重
            const unique = [...new Set(newHeroKeys)];
            if (unique.length < 2) {
                // 找一个不同的武将作为副将
                const fallback = Object.keys(HERO_DATABASE_VISIBLE).find(k => k !== forcedLordKey);
                if (fallback) unique.push(fallback);
            }
            engine.heroSelectResults.set(lordPlayer.id, unique);
            engine.heroSelectStep.set(lordPlayer.id, engine.heroesPerPlayer);
            // 重新初始化主公武将
            engine.initializePlayerHero(lordPlayer, {
                heroKeys: unique,
                isDualHeroMode: true,
                dualHeroSubMode: 'an',
            });
            // 修复（2026-07-28）：强制换将后重新调用 shareSkillsToPlayers
            //   根因：completeHeroSelection 在 AI 自动选将完成时已调用 shareSkillsToPlayers，
            //         但此时主公可能还不是 forcedLordKey（如张角），黄天等共享主公技未共享给其他群势力角色。
            //         强制换将后需重新共享，否则黄天永远不会触发。
            if (engine.skillRegistry && typeof engine.skillRegistry.shareSkillsToPlayers === 'function') {
                engine.skillRegistry.shareSkillsToPlayers();
            }
        }
    }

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
        cardUses.push({ turn: turnCount, playerId: data?.playerId || '', cardKey: data?.card?.key || '' });
    });

    const damageEvents = [];
    engine.on('damage', (data) => {
        const target = engine.getPlayer(data?.targetId);
        const source = data?.sourceId ? engine.getPlayer(data.sourceId) : null;
        damageEvents.push({
            turn: turnCount,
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
            playerName: player ? engine.getPlayerLogName(player) : (data?.playerId || '?'),
            killerName: killer ? engine.getPlayerLogName(killer) : (data?.killerId || '无'),
        });
    });

    const revealEvents = [];
    engine.on('hero_revealed', (data) => {
        const player = engine.getPlayer(data?.playerId);
        revealEvents.push({
            turn: turnCount,
            playerName: player ? engine.getPlayerLogName(player) : (data?.playerId || '?'),
            heroKey: data?.heroKey || '',
            slot: data?.slot || '',
            timing: data?.timing || '',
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

    const roleNames = { lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' };
    const playerInfos = engine.players.map(p => ({
        name: p.name,
        heroKey: p.heroKey,
        heroKeys: p.heroKeys || [],
        role: p.role,
        roleName: roleNames[p.role] || p.role,
        faction: p.faction,
        isDead: p.isDead,
        isLord: p.role === 'lord',
        logName: engine.getPlayerLogName(p),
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
        if (engine.gameWinner === 'lord') return '主公方';
        if (engine.gameWinner === 'rebel') return '反贼方';
        if (engine.gameWinner === 'traitor') return '内奸';
        if (engine.gameWinner) return engine.gameWinner;
        return '平局';
    })();

    const summary = {
        gameIndex,
        forcedLordKey,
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
        revealCount: revealEvents.length,
        alivePlayers: playerInfos.filter(p => !p.isDead),
        deadPlayers: playerInfos.filter(p => p.isDead),
        playerInfos,
    };

    const lines = [];
    lines.push(`${'='.repeat(70)}`);
    lines.push(`Game ${gameIndex + 1}/${GAME_COUNT} (双暗将-目标武将)  强制主公=${forcedLordKey}  实际主公=${summary.lordHero}  轮次=${turnCount}/${MAX_TURNS}  胜者=${summary.winnerCN}  错误=${errors.length}`);
    lines.push(`技能触发:${skillActivations.length}  卡牌使用:${cardUses.length}  伤害:${damageEvents.length}  死亡:${deathEvents.length}  亮将:${revealEvents.length}`);
    lines.push(`存活(${summary.alivePlayers.length}): ${summary.alivePlayers.map(p => `${p.logName}`).join(', ')}`);
    if (summary.deadPlayers.length > 0) {
        lines.push(`死亡(${summary.deadPlayers.length}): ${summary.deadPlayers.map(p => `${p.logName}`).join(', ')}`);
    }

    lines.push(`\n--- 玩家武将配置 ---`);
    for (const p of playerInfos) {
        const heroStatus = p.heroes.map(h => `${h.name}(${h.slot}:${h.status === 'revealed' ? '明' : h.status === 'hidden' ? '暗' : h.status})`).join(' + ');
        lines.push(`  ${p.logName} [${p.roleName}]: ${heroStatus}  技能=[${p.skills.join(',')}]`);
    }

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

    lines.push(`\n--- 完整日志 (${gameLogs.length}条) ---`);
    lines.push(...gameLogs);
    lines.push('');

    allLogs.push(...lines);
    allErrorsByGame.push({ gameIndex, count: errors.length });

    return summary;
}

describe('E2E 40场目标武将技能审计测试', () => {
    it('运行 40 场双暗将对局（强制主公+目标武将注入）并输出完整日志', async () => {
        const allLogs = [];
        const allSummaries = [];
        const allErrorsByGame = [];

        for (let i = 0; i < GAME_COUNT; i++) {
            const summary = await runOneGame(i, allLogs, allErrorsByGame);
            allSummaries.push(summary);
            console.log(`\n===== Game ${i + 1}/${GAME_COUNT} 强制主公=${summary.forcedLordKey} 实际主公=${summary.lordHero} =====`);
            console.log(`Turns: ${summary.turnCount}, Winner: ${summary.winner}, Errors: ${summary.errors.length}, Skills: ${summary.skillActivationCount}, Damage: ${summary.damageCount}, Deaths: ${summary.deathCount}, Reveals: ${summary.revealCount}`);
        }

        const totalErrors = allSummaries.reduce((s, g) => s + g.errors.length, 0);
        const errorGames = allSummaries.filter(g => g.errors.length > 0).length;
        const totalSkills = allSummaries.reduce((s, g) => s + g.skillActivationCount, 0);
        const totalDamage = allSummaries.reduce((s, g) => s + g.damageCount, 0);
        const totalDeaths = allSummaries.reduce((s, g) => s + g.deathCount, 0);
        const totalReveals = allSummaries.reduce((s, g) => s + g.revealCount, 0);
        const avgRounds = (allSummaries.reduce((s, g) => s + g.rounds, 0) / allSummaries.length).toFixed(1);

        const header = [
            `${'='.repeat(70)}`,
            `40场目标武将技能审计汇总（双暗将模式）`,
            `${'='.repeat(70)}`,
            ``,
            `总场次: ${allSummaries.length}`,
            `错误场次: ${errorGames}  总错误数: ${totalErrors}`,
            `技能触发总次数: ${totalSkills}`,
            `伤害事件总次数: ${totalDamage}`,
            `死亡事件总次数: ${totalDeaths}`,
            `亮将事件总次数: ${totalReveals}`,
            `平均回合数: ${avgRounds}`,
            ``,
            `各场次详情:`,
        ];

        for (const s of allSummaries) {
            header.push(`  Game ${s.gameIndex + 1}: 强制主公=${s.forcedLordKey} 实际=${s.lordHero} 轮次=${s.turnCount} 胜者=${s.winner} 技能=${s.skillActivationCount} 伤害=${s.damageCount} 死亡=${s.deathCount} 亮将=${s.revealCount} 错误=${s.errors.length}`);
        }

        const fullOutput = [...header, '', ...allLogs].join('\n');

        const outputDir = join(__dirname, '..', 'test_output');
        try { mkdirSync(outputDir, { recursive: true }); } catch (e) { /* 已存在 */ }
        const outputFile = join(outputDir, `e2e_40game_targeted_skills_audit_${Date.now()}.txt`);
        writeFileSync(outputFile, fullOutput, 'utf-8');

        console.log(`\n日志已保存: ${outputFile}`);
        console.log(header.join('\n'));

        expect(totalErrors).toBe(0);
    }, 3600000);
});
