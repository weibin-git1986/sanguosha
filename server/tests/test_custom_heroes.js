/**
 * 自定义武将测试脚本
 *
 * 用途：验证本次修复的 7 个武将（8 个技能）在实战中正常触发
 *   - simayi       (fankui 反馈 + guicai 鬼才)
 *   - sunquan      (zhiheng 制衡)
 *   - xiahoudun    (ganglie 刚烈)
 *   - machao       (tieji 铁骑)
 *   - zhangjiao   (guidao 鬼道)
 *   - sunshangxiang (jieyin 结姻)
 *   - chenqun      (faen 法恩)
 *
 * 用法：
 *   node tests/test_custom_heroes.js                              # 默认 50 局，覆盖多模式
 *   node tests/test_custom_heroes.js 100                          # 跑 100 局
 *   node tests/test_custom_heroes.js 10 identity 8                # 单模式：10 局身份场 8 人
 *   node tests/test_custom_heroes.js 10 identity 8 "lord:sunquan,rebel:simayi"  # 指定身份+武将
 *
 * 命令行参数：
 *   argv[2] = 总局数（默认 50）
 *   argv[3] = 游戏模式（identity/free/2v2，默认 mix 轮询）
 *   argv[4] = 玩家人数（默认按模式自动选）
 *   argv[5] = 身份+武将映射（格式："lord:sunquan,rebel:simayi,..."，可选）
 */

import { GameEngine, GAME_PHASES, GAME_MODES } from '../src/services/GameEngine.js';
import { AIGameRunner } from '../src/services/AIBrain.js';
import { HERO_DATABASE } from '../src/config/heroes.js';

// ==================== 本次修复的武将清单 ====================
// 这些武将的技能在 1000 局测试中曾 0 次触发，现已修复
const TARGET_HEROES = [
    'simayi',         // fankui 反馈 + guicai 鬼才
    'sunquan',        // zhiheng 制衡
    'xiahoudun',      // ganglie 刚烈
    'machao',         // tieji 铁骑
    'zhangjiao',      // guidao 鬼道
    'sunshangxiang',  // jieyin 结姻
    'chenqun'         // faen 法恩
];

// 技能 → 武将 映射（用于验证报告）
const SKILL_HERO_MAP = {
    fankui: 'simayi',
    guicai: 'simayi',
    zhiheng: 'sunquan',
    ganglie: 'xiahoudun',
    tieji: 'machao',
    guidao: 'zhangjiao',
    jieyin: 'sunshangxiang',
    faen: 'chenqun'
};

// ==================== MockRoom ====================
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

// ==================== 默认模式轮询配置 ====================
// 覆盖联机模式中的各种模式 + 人数设置
const DEFAULT_MODE_PLAN = [
    { mode: GAME_MODES.IDENTITY, playerCount: 8, count: 15, label: 'ID_8P' },  // 8 人身份场，7 武将 + 1 随机
    { mode: GAME_MODES.IDENTITY, playerCount: 5, count: 15, label: 'ID_5P' },  // 5 人身份场，5 武将
    { mode: GAME_MODES.MODE_2V2, playerCount: 4, count: 10, label: '2V2_4P' },  // 2V2 模式，4 武将
    { mode: GAME_MODES.FREE,     playerCount: 3, count: 10, label: 'FREE_3P' } // 自由场 3 人，3 武将
];

// ==================== 工具函数 ====================

/**
 * 解析命令行参数
 */
function parseArgs() {
    const total = parseInt(process.argv[2] || '50', 10);
    const modeArg = process.argv[3] || 'mix';          // identity/free/2v2/mix
    const playerCountArg = parseInt(process.argv[4] || '0', 10);  // 0 = 按模式自动
    const heroMappingArg = process.argv[5] || '';      // "lord:sunquan,rebel:simayi"

    return { total, modeArg, playerCountArg, heroMappingArg };
}

/**
 * 根据模式参数生成模式计划
 */
function buildModePlan(total, modeArg, playerCountArg) {
    if (modeArg === 'mix') {
        // 默认轮询：按 DEFAULT_MODE_PLAN 比例分配
        const plan = [];
        const ratio = total / 50;
        for (const p of DEFAULT_MODE_PLAN) {
            const c = Math.max(1, Math.round(p.count * ratio));
            plan.push({ ...p, count: c });
        }
        // 修正总数
        const sum = plan.reduce((s, p) => s + p.count, 0);
        if (sum !== total) plan[0].count += (total - sum);
        return plan;
    }

    // 单模式
    const modeMap = { identity: GAME_MODES.IDENTITY, free: GAME_MODES.FREE, '2v2': GAME_MODES.MODE_2V2 };
    const mode = modeMap[modeArg] || GAME_MODES.IDENTITY;
    const pc = playerCountArg || (mode === GAME_MODES.IDENTITY ? 8 : mode === GAME_MODES.MODE_2V2 ? 4 : 3);
    return [{ mode, playerCount: pc, count: total, label: `${modeArg.toUpperCase()}_${pc}P` }];
}

/**
 * 解析身份+武将映射字符串
 * 格式："lord:sunquan,rebel:simayi"
 * 返回：{ lord: 'sunquan', rebel: 'simayi', ... }
 */
function parseHeroMapping(mappingStr) {
    if (!mappingStr) return {};
    const result = {};
    for (const pair of mappingStr.split(',')) {
        const [role, hero] = pair.split(':').map(s => s.trim());
        if (role && hero) result[role] = hero;
    }
    return result;
}

/**
 * 为玩家分配武将
 * 策略：
 *   1. 如果指定了身份→武将映射，优先匹配
 *   2. 否则将 TARGET_HEROES 依次分配到玩家位置
 *   3. 剩余位置随机分配
 *
 * @param {Array} players - 玩家列表
 * @param {Object} heroMapping - { lord: 'sunquan', ... }
 * @param {Array} usedHeroes - 已使用的武将（避免重复）
 * @returns {Object} playerId → heroKey 映射
 */
function assignHeroes(players, heroMapping, usedHeroes = []) {
    const assignment = {};
    const remaining = [...TARGET_HEROES];
    const allHeroKeys = Object.keys(HERO_DATABASE);
    const localUsed = [...usedHeroes];

    for (const player of players) {
        let heroKey = null;

        // 1. 优先匹配身份映射（身份场）
        if (player.role && heroMapping[player.role]) {
            const mapped = heroMapping[player.role];
            if (!localUsed.includes(mapped) && HERO_DATABASE[mapped]) {
                heroKey = mapped;
            }
        }

        // 2. 否则从 TARGET_HEROES 中取下一个未使用的
        if (!heroKey) {
            const idx = remaining.findIndex(h => !localUsed.includes(h));
            if (idx >= 0) {
                heroKey = remaining[idx];
                remaining.splice(idx, 1);
            }
        }

        // 3. 剩余位置随机分配
        if (!heroKey) {
            const available = allHeroKeys.filter(h => !localUsed.includes(h));
            if (available.length > 0) {
                heroKey = available[Math.floor(Math.random() * available.length)];
            }
        }

        if (heroKey) {
            assignment[player.id] = heroKey;
            localUsed.push(heroKey);
        }
    }

    return assignment;
}

// ==================== 单局执行 ====================

const TRACKED_SKILLS = Object.keys(SKILL_HERO_MAP);

async function runOneGame(gameIndex, modePlan, heroMapping) {
    const { mode, playerCount, label } = modePlan;
    const room = new MockRoom(`room-${gameIndex}`, {
        gameMode: mode,
        heroSelectCount: 6
    });

    // 创建玩家
    for (let i = 0; i < playerCount; i++) {
        room.addPlayer({
            id: `p${i}`,
            nickname: `玩家${i}`,
            isAI: true,
            socketId: `p${i}`
        });
    }

    const engine = new GameEngine();
    engine.fastMode = true;  // 禁用延时
    const aiRunner = new AIGameRunner(engine, new Map(), { fastMode: true });

    // 统计容器
    const skillUseCount = {};
    const cardUseCount = {};
    const errorLogs = [];
    const targetSkillTriggered = {};  // 仅追踪目标技能
    const cancelSkillLogs = [];       // 捕获"取消发动"日志
    const catchErrorLogs = [];        // 捕获 catch 异常日志（含堆栈）

    const originalConsoleError = console.error;
    const errorCapture = (...args) => {
        const msg = args.map(a => typeof a === 'string' ? a : (a?.message || JSON.stringify(a))).join(' ');
        // 捕获所有 console.error 输出
        // 1) 显式 Error/error/FAIL 关键字（原有逻辑）
        // 2) [AIBrain]/[GameEngine]/[SkillRegistry]/[ChainStateSystem] 等系统前缀警告
        // 3) 堆栈特征（at xxx）— catch 抛出的异常
        if (msg.includes('Error') || msg.includes('error') || msg.includes('FAIL') ||
            msg.includes('[AIBrain]') || msg.includes('[GameEngine]') ||
            msg.includes('[SkillRegistry]') || msg.includes('[ChainStateSystem]') ||
            msg.includes('at ') || msg.includes('stack') || msg.includes('throw')) {
            errorLogs.push(msg.slice(0, 500));
            // 单独存 catch 异常（含堆栈或 throw 字样）
            if (msg.includes('at ') || msg.includes('throw') || msg.includes('stack')) {
                catchErrorLogs.push(msg.slice(0, 500));
            }
        }
    };
    console.error = errorCapture;

    // 捕获"取消发动"日志（来自 engine.log → console.log）
    const originalConsoleLog = console.log;
    const logCapture = (...args) => {
        const msg = args.map(a => typeof a === 'string' ? a : '').join(' ');
        if (msg.includes('取消发动')) {
            cancelSkillLogs.push(msg.slice(0, 200));
        }
        originalConsoleLog.apply(console, args);
    };
    console.log = logCapture;

    // 订阅事件
    engine.on('skill_activated', (data) => {
        const sid = data?.skillId || data?.skill || 'unknown';
        skillUseCount[sid] = (skillUseCount[sid] || 0) + 1;
        if (TRACKED_SKILLS.includes(sid)) {
            targetSkillTriggered[sid] = (targetSkillTriggered[sid] || 0) + 1;
        }
    });
    engine.on('card_use', (data) => {
        const card = data?.card;
        const key = card?.key || card?.name || 'unknown';
        cardUseCount[key] = (cardUseCount[key] || 0) + 1;
    });

    let turnCount = 0;
    let playerDeathCount = 0;
    engine.on('turn_end', () => { turnCount++; });
    engine.on('player_death', () => { playerDeathCount++; });

    const MAX_WAIT = 120000;
    let timeoutId;
    let resolved = false;

    const gamePromise = new Promise((resolve) => {
        engine.on('game_end', (data) => {
            if (resolved) return;
            resolved = true;
            clearTimeout(timeoutId);
            console.error = originalConsoleError;
            console.log = originalConsoleLog;
            resolve({
                success: true,
                turnCount,
                winner: data.winner,
                playerDeathCount,
                skillUseCount,
                cardUseCount,
                targetSkillTriggered,
                errorLogs,
                cancelSkillLogs,
                catchErrorLogs
            });
        });
    });

    const timeoutPromise = new Promise((resolve) => {
        timeoutId = setTimeout(() => {
            if (resolved) return;
            resolved = true;
            const alive = engine.players.filter(p => !p.isDead);
            console.error = originalConsoleError;
            console.log = originalConsoleLog;
            resolve({
                success: false,
                error: `Timeout (${MAX_WAIT / 1000}s), alive=${alive.length}, phase=${engine.phase}`,
                turnCount,
                playerDeathCount,
                skillUseCount,
                cardUseCount,
                targetSkillTriggered,
                errorLogs,
                cancelSkillLogs,
                catchErrorLogs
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

        // 强制分配目标武将（覆盖 AI 随机选将）
        const heroAssignment = assignHeroes(engine.players, heroMapping, []);
        for (const [playerId, heroKey] of Object.entries(heroAssignment)) {
            // 直接调用 handleHeroSelect 指定武将（AI 玩家不检查 candidates）
            const result = engine.handleHeroSelect(playerId, heroKey);
            if (!result?.success && result?.error && !result.error.includes('已经选择过')) {
                // 如果指定武将失败（如已被选），回退到 AI 随机选将
                engine.aiSelectHero(playerId);
            }
        }
        // 确保所有玩家都选完武将
        if (engine.phase === GAME_PHASES.HERO_SELECT) {
            for (const p of engine.players) {
                if (!engine.heroSelectResults?.has(p.id)) {
                    engine.aiSelectHero(p.id);
                }
            }
        }

        const result = await Promise.race([gamePromise, timeoutPromise]);
        runnerStopped = true;
        clearTimeout(timeoutId);

        try { await aiRunnerPromise; } catch (e) { /* ignore */ }

        engine.removeAllListeners();

        // 收集武将分配信息
        const heroInfo = engine.players.map(p => ({
            id: p.id,
            role: p.role || null,
            heroKey: p.heroKey,
            heroName: HERO_DATABASE[p.heroKey]?.name || p.heroKey,
            isDead: p.isDead
        }));

        return {
            gameIndex,
            mode: label,
            playerCount,
            heroAssignment: heroInfo,
            ...result
        };
    } catch (err) {
        runnerStopped = true;
        clearTimeout(timeoutId);
        console.error = originalConsoleError;
        console.log = originalConsoleLog;
        engine.removeAllListeners();
        return {
            gameIndex,
            success: false,
            error: err.message,
            turnCount: 0,
            playerDeathCount: 0,
            skillUseCount,
            cardUseCount,
            targetSkillTriggered,
            errorLogs,
            cancelSkillLogs,
            catchErrorLogs
        };
    }
}

// ==================== 主流程 ====================

async function main() {
    const { total, modeArg, playerCountArg, heroMappingStr } = parseArgs();
    const heroMapping = parseHeroMapping(heroMappingStr);
    const modePlan = buildModePlan(total, modeArg, playerCountArg);

    console.log(`\n${'='.repeat(70)}`);
    console.log(`  自定义武将测试 - 验证本次修复技能触发`);
    console.log(`  目标武将：${TARGET_HEROES.length} 个（${TARGET_HEROES.map(h => HERO_DATABASE[h]?.name || h).join('、')}）`);
    console.log(`  目标技能：${TRACKED_SKILLS.length} 个（${TRACKED_SKILLS.join(', ')}）`);
    console.log(`  总局数：${total}`);
    console.log(`  模式计划：${modePlan.map(p => `${p.label}×${p.count}`).join(' + ')}`);
    if (Object.keys(heroMapping).length > 0) {
        console.log(`  身份映射：${Object.entries(heroMapping).map(([r, h]) => `${r}=${HERO_DATABASE[h]?.name || h}`).join(', ')}`);
    }
    console.log(`  开始：${new Date().toISOString()}`);
    console.log(`${'='.repeat(70)}\n`);

    // 展开为逐局任务
    const tasks = [];
    for (const plan of modePlan) {
        for (let i = 0; i < plan.count; i++) {
            tasks.push(plan);
        }
    }

    const results = [];
    let passed = 0, failed = 0;
    const startTime = Date.now();

    for (let i = 0; i < tasks.length; i++) {
        const plan = tasks[i];
        const gameStart = Date.now();
        const result = await runOneGame(i + 1, plan, heroMapping);
        results.push(result);

        const duration = ((Date.now() - gameStart) / 1000).toFixed(1);
        if (result.success) {
            passed++;
            const triggeredCount = Object.keys(result.targetSkillTriggered || {}).length;
            console.log(`Game ${i + 1}/${tasks.length} [${plan.label}] PASS (${result.turnCount}t, ${result.playerDeathCount}死, ${duration}s, 目标技能触发${triggeredCount}/${TRACKED_SKILLS.length})`);
        } else {
            failed++;
            console.error(`Game ${i + 1}/${tasks.length} [${plan.label}] FAIL (${result.turnCount}t, ${duration}s): ${result.error}`);
        }
    }

    const totalTime = ((Date.now() - startTime) / 60000).toFixed(1);

    // ==================== 汇总报告 ====================
    console.log(`\n${'='.repeat(70)}`);
    console.log(`  测试结果汇总`);
    console.log(`${'='.repeat(70)}`);
    console.log(`  通过：${passed}/${total} (${(passed / total * 100).toFixed(1)}%)`);
    console.log(`  失败：${failed}/${total}`);
    console.log(`  总耗时：${totalTime} 分钟`);

    // ===== 1. 错误日志汇总 =====
    const allErrorLogs = [];
    results.forEach(r => {
        if (r.errorLogs) {
            r.errorLogs.forEach(msg => allErrorLogs.push({ game: r.gameIndex, mode: r.mode, msg }));
        }
    });
    if (allErrorLogs.length > 0) {
        console.log(`\n--- 错误日志（${allErrorLogs.length} 条）---`);
        const msgCount = {};
        allErrorLogs.forEach(e => {
            const key = e.msg.slice(0, 150);
            msgCount[key] = (msgCount[key] || 0) + 1;
        });
        Object.entries(msgCount).sort((a, b) => b[1] - a[1]).slice(0, 20).forEach(([msg, cnt]) => {
            console.log(`  [${cnt}次] ${msg}`);
        });
    } else {
        console.log(`\n--- 错误日志：无 ---`);
    }

    // ===== 1b. catch 异常汇总（含堆栈/throw）=====
    const allCatchErrors = [];
    results.forEach(r => {
        if (r.catchErrorLogs) {
            r.catchErrorLogs.forEach(msg => allCatchErrors.push({ game: r.gameIndex, mode: r.mode, msg }));
        }
    });
    if (allCatchErrors.length > 0) {
        console.log(`\n--- catch 异常汇总（${allCatchErrors.length} 条，含堆栈）---`);
        const catchCount = {};
        allCatchErrors.forEach(e => {
            // 按错误信息前缀聚合（截掉 "at xxx" 堆栈行）
            const keyMsg = e.msg.split('\n')[0].slice(0, 200);
            catchCount[keyMsg] = (catchCount[keyMsg] || 0) + 1;
        });
        Object.entries(catchCount).sort((a, b) => b[1] - a[1]).slice(0, 10).forEach(([msg, cnt]) => {
            console.log(`  [${cnt}次] ${msg}`);
        });
        // 输出第一条完整堆栈供调试
        console.log(`\n  首条完整堆栈（供调试）：`);
        console.log(`  ${allCatchErrors[0].msg}`);
    } else {
        console.log(`\n--- catch 异常：无 ---`);
    }

    // ===== 1c. "取消发动"日志汇总（按技能聚合）=====
    const allCancelLogs = [];
    results.forEach(r => {
        if (r.cancelSkillLogs) {
            r.cancelSkillLogs.forEach(msg => allCancelLogs.push({ game: r.gameIndex, mode: r.mode, msg }));
        }
    });
    if (allCancelLogs.length > 0) {
        console.log(`\n--- "取消发动"日志汇总（${allCancelLogs.length} 条）---`);
        const cancelCount = {};
        // 提取技能名（"取消发动【X】"中的 X）
        const skillNameRe = /取消发动【([^】]+)】/;
        allCancelLogs.forEach(e => {
            const m = e.msg.match(skillNameRe);
            const skill = m ? m[1] : 'unknown';
            if (!cancelCount[skill]) cancelCount[skill] = { count: 0, samples: [] };
            cancelCount[skill].count++;
            if (cancelCount[skill].samples.length < 2) {
                cancelCount[skill].samples.push(e.msg);
            }
        });
        console.log(`  ${'技能名'.padEnd(12)} ${'次数'.padEnd(6)} 示例日志`);
        console.log(`  ${'-'.repeat(70)}`);
        Object.entries(cancelCount).sort((a, b) => b[1].count - a[1].count).forEach(([skill, info]) => {
            console.log(`  ${skill.padEnd(12)} ${String(info.count).padEnd(6)} ${info.samples[0]}`);
        });
    } else {
        console.log(`\n--- "取消发动"日志：无 ---`);
    }

    // ===== 2. 目标技能触发统计 =====
    console.log(`\n--- 目标技能触发统计（本次修复的 8 个技能）---`);
    const totalSkillTrigger = {};
    results.forEach(r => {
        if (r.targetSkillTriggered) {
            for (const [sid, cnt] of Object.entries(r.targetSkillTriggered)) {
                totalSkillTrigger[sid] = (totalSkillTrigger[sid] || 0) + cnt;
            }
        }
    });
    console.log(`  ${'技能ID'.padEnd(12)} ${'武将'.padEnd(10)} ${'触发次数'.padEnd(8)} ${'状态'}`);
    console.log(`  ${'-'.repeat(50)}`);
    for (const skillId of TRACKED_SKILLS) {
        const heroKey = SKILL_HERO_MAP[skillId];
        const heroName = HERO_DATABASE[heroKey]?.name || heroKey;
        const cnt = totalSkillTrigger[skillId] || 0;
        const status = cnt > 0 ? '✓ 已触发' : '✗ 未触发';
        console.log(`  ${skillId.padEnd(12)} ${heroName.padEnd(10)} ${String(cnt).padEnd(8)} ${status}`);
    }
    const triggeredSkills = TRACKED_SKILLS.filter(s => (totalSkillTrigger[s] || 0) > 0).length;
    console.log(`\n  触发率：${triggeredSkills}/${TRACKED_SKILLS.length} (${(triggeredSkills / TRACKED_SKILLS.length * 100).toFixed(1)}%)`);

    // ===== 3. 所有技能使用统计 =====
    const totalSkillUse = {};
    results.forEach(r => {
        if (r.skillUseCount) {
            for (const [sid, cnt] of Object.entries(r.skillUseCount)) {
                totalSkillUse[sid] = (totalSkillUse[sid] || 0) + cnt;
            }
        }
    });
    console.log(`\n--- 所有技能使用统计（共 ${Object.keys(totalSkillUse).length} 种）---`);
    Object.entries(totalSkillUse).sort((a, b) => b[1] - a[1]).forEach(([sid, cnt]) => {
        const mark = TRACKED_SKILLS.includes(sid) ? ' ★' : '';
        console.log(`  ${sid.padEnd(16)} ${cnt}${mark}`);
    });

    // ===== 4. 卡牌使用统计 =====
    const totalCardUse = {};
    results.forEach(r => {
        if (r.cardUseCount) {
            for (const [key, cnt] of Object.entries(r.cardUseCount)) {
                totalCardUse[key] = (totalCardUse[key] || 0) + cnt;
            }
        }
    });
    console.log(`\n--- 卡牌使用统计（共 ${Object.keys(totalCardUse).length} 种）---`);
    Object.entries(totalCardUse).sort((a, b) => b[1] - a[1]).forEach(([key, cnt]) => {
        console.log(`  ${key.padEnd(14)} ${cnt}`);
    });

    // ===== 5. 按模式分组统计 =====
    console.log(`\n--- 按模式分组统计 ---`);
    const modeGroups = {};
    results.forEach(r => {
        if (!modeGroups[r.mode]) modeGroups[r.mode] = { count: 0, passed: 0, skillTrigger: {} };
        modeGroups[r.mode].count++;
        if (r.success) modeGroups[r.mode].passed++;
        if (r.targetSkillTriggered) {
            for (const [sid, cnt] of Object.entries(r.targetSkillTriggered)) {
                modeGroups[r.mode].skillTrigger[sid] = (modeGroups[r.mode].skillTrigger[sid] || 0) + cnt;
            }
        }
    });
    for (const [mode, g] of Object.entries(modeGroups)) {
        console.log(`  ${mode}: ${g.passed}/${g.count} 通过`);
        const triggered = Object.keys(g.skillTrigger).length;
        console.log(`    目标技能触发：${triggered}/${TRACKED_SKILLS.length}`);
        for (const sid of TRACKED_SKILLS) {
            const cnt = g.skillTrigger[sid] || 0;
            if (cnt > 0) console.log(`      ${sid}: ${cnt}次`);
        }
    }

    // ===== 6. 验证结论 =====
    console.log(`\n${'='.repeat(70)}`);
    console.log(`  验证结论`);
    console.log(`${'='.repeat(70)}`);
    const allTriggered = triggeredSkills === TRACKED_SKILLS.length;
    const noErrors = allErrorLogs.length === 0;
    const allPassed = passed === total;

    console.log(`  ${allPassed ? '✓' : '✗'} 对局通过率：${passed}/${total}`);
    console.log(`  ${noErrors ? '✓' : '✗'} 错误日志：${allErrorLogs.length} 条`);
    console.log(`  ${allTriggered ? '✓' : '✗'} 目标技能触发率：${triggeredSkills}/${TRACKED_SKILLS.length}`);

    if (allPassed && noErrors && allTriggered) {
        console.log(`\n  ✓ 全部验证通过：本次修复的 8 个技能在 ${total} 局对局中全部正常触发，无错误日志`);
    } else {
        console.log(`\n  ✗ 存在问题，请检查上述详细统计`);
        const untriggered = TRACKED_SKILLS.filter(s => (totalSkillTrigger[s] || 0) === 0);
        if (untriggered.length > 0) {
            console.log(`    未触发技能：${untriggered.join(', ')}`);
        }
    }

    console.log(`\n  结束：${new Date().toISOString()}`);
    console.log(`${'='.repeat(70)}\n`);

    process.exit(failed > 0 ? 1 : 0);
}

main().catch(err => {
    console.error('Fatal:', err);
    process.exit(1);
});
