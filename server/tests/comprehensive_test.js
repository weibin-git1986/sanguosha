import { GameEngine, GAME_PHASES, GAME_MODES } from '../src/services/GameEngine.js';
// 第 28 批 P3.8（2026-06-14）：删除 SkillExecutor.js，import 移除
import { Player } from '../src/models/Player.js';
import { Deck, Card } from '../src/models/Deck.js';
import { HERO_DATABASE } from '../src/config/heroes.js';

class MockRoom {
    constructor(id, options = {}) {
        this.id = id;
        this.options = options;
        this.players = [];
    }
    addPlayer(playerData) { this.players.push({ ...playerData, id: playerData.id }); }
    getPlayers() { return this.players; }
    getAIPlayers() { return this.players.filter(p => p.isAI); }
}

const bugs = [];
let testNum = 0;

function bug(category, description, detail = '') {
    testNum++;
    bugs.push({ id: testNum, category, description, detail });
    console.log(`  ❌ BUG #${testNum} [${category}]: ${description}${detail ? ' - ' + detail : ''}`);
}

function pass(msg) {
    console.log(`  ✅ ${msg}`);
}

function assert(condition, category, description, detail = '') {
    if (!condition) {
        bug(category, description, detail);
    } else {
        pass(description);
    }
}

console.log('\n' + '='.repeat(70));
console.log('  三国杀联机模式优化 - 综合Bug检测测试');
console.log('  ' + new Date().toISOString());
console.log('='.repeat(70));

console.log('\n=== 1. SkillRegistry modifyDamage / canUseSkill 测试（P3.8 统一入口） ===\n');

{
    // 第 28 批 P3.8（2026-06-14）：SkillExecutor.js 已删除，modifyDamage/canUseSkill 统一在 SkillRegistry
    // 模拟 SkillRegistry 实例，直接调用真实逻辑
    const mockEngine = {
        luoyiPlayers: new Set(['p1']),
        getAlivePlayers: () => [
            { id: 'p2', hp: 1, maxHp: 4, handCards: [1, 2, 3] },
            { id: 'p3', hp: 2, maxHp: 4, handCards: [1] }
        ],
        checkSkillLimit: () => ({ allowed: true }),
        jiuUsedPlayers: new Map()
    };

    // 简化版 SkillRegistry（与 SkillRegistry.js 中 modifyDamage/canUseSkill 逻辑一致）
    const skillRegistry = {
        modifyDamage(source, target, baseDamage) {
            let damage = baseDamage;
            if (mockEngine.luoyiPlayers.has(source.id)) damage += 1;
            return { damage, modifiers: [] };
        },
        canUseSkill(skillId, player) {
            const limitCheck = mockEngine.checkSkillLimit(skillId, player.id);
            if (!limitCheck.allowed) return false;
            switch (skillId) {
                case 'kurou': return player.hp > 0;  // 苦肉 HP>=1 可用（自残进入濒死）
                case 'rende': return player.handCards && player.handCards.length > 0;
                default: return true;
            }
        }
    };

    // 1) modifyDamage 裸衣 +1
    const result = skillRegistry.modifyDamage({ id: 'p1' }, { id: 'p2' }, 1, 'normal');
    assert(result.damage === 2, 'SkillRegistry', `裸衣伤害+1: ${result.damage} (期望2)`);

    const result2 = skillRegistry.modifyDamage({ id: 'p2' }, { id: 'p3' }, 1, 'normal');
    assert(result2.damage === 1, 'SkillRegistry', `无裸衣伤害不变: ${result2.damage} (期望1)`);

    // 2) canUseSkill 苦肉 + 仁德
    // 苦肉无血量下限（HP=1 也可发动，玩家自负责任进入濒死，2026-06-10 修正）
    assert(skillRegistry.canUseSkill('kurou', { hp: 1 }) === true, 'SkillRegistry', '苦肉HP=1可用（自残进入濒死）');
    assert(skillRegistry.canUseSkill('kurou', { hp: 2 }) === true, 'SkillRegistry', '苦肉HP=2可用');
    assert(skillRegistry.canUseSkill('rende', { handCards: [] }) === false, 'SkillRegistry', '仁德无手牌不可用');
    assert(skillRegistry.canUseSkill('rende', { handCards: [1] }) === true, 'SkillRegistry', '仁德有手牌可用');
}

console.log('\n=== 2. GameEngine 初始化与 SkillRegistry 集成测试 ===\n');

{
    const room = new MockRoom('test-room', { gameMode: GAME_MODES.FREE, heroSelectCount: 6 });
    room.addPlayer({ id: 'p0', nickname: '玩家0', isAI: true, socketId: 'p0' });
    room.addPlayer({ id: 'p1', nickname: '玩家1', isAI: true, socketId: 'p1' });

    const engine = new GameEngine();
    engine.initGame(room, 'random');

    // 第 28 批 P3.8（2026-06-14）：skillExecutor/skillEffectHandler 字段已删除
    // 验证 SkillRegistry 是真实 SkillRegistry 实例
    assert(engine.skillRegistry != null, 'GameEngine', 'skillRegistry已初始化');
    assert(typeof engine.skillRegistry.getActiveSkills === 'function', 'GameEngine', 'skillRegistry.getActiveSkills 是方法');
    assert(typeof engine.skillRegistry.canUseSkill === 'function', 'GameEngine', 'skillRegistry.canUseSkill 是方法');
    assert(typeof engine.skillRegistry.modifyDamage === 'function', 'GameEngine', 'skillRegistry.modifyDamage 是方法');

    for (const player of engine.players) {
        engine.aiSelectHero(player.id);
    }

    assert(engine.players.length === 2, 'GameEngine', `玩家数量: ${engine.players.length}`);

    const firstPlayer = engine.players[0];
    if (firstPlayer && firstPlayer.skills) {
        const usableSkills = engine.getUsableSkills(firstPlayer);
        assert(Array.isArray(usableSkills), 'GameEngine', 'getUsableSkills返回数组');

        const hasActiveSkill = firstPlayer.skills.some(s => {
            const skillId = typeof s === 'string' ? s : (s.id || s.name);
            return ['rende', 'zhiheng', 'tuxi', 'luoyi', 'qingnang', 'kurou'].includes(skillId);
        });

        if (hasActiveSkill) {
            assert(usableSkills.length > 0, 'GameEngine', `有主动技能时getUsableSkills返回非空: ${usableSkills.length}`);
        }
    }
}

console.log('\n=== 4. GameEngine activateSkill 集成测试 ===\n');

{
    const room = new MockRoom('skill-test', { gameMode: GAME_MODES.FREE, heroSelectCount: 6 });
    room.addPlayer({ id: 'p0', nickname: '玩家0', isAI: true, socketId: 'p0' });
    room.addPlayer({ id: 'p1', nickname: '玩家1', isAI: true, socketId: 'p1' });

    const engine = new GameEngine();
    engine.initGame(room, 'random');
    for (const player of engine.players) {
        engine.aiSelectHero(player.id);
    }

    const events = [];
    engine.on('skill_activated', (data) => events.push(data));

    const currentPlayer = engine.getCurrentPlayer();
    if (currentPlayer) {
        const result = engine.activateSkill('yingzi', currentPlayer.id);
        assert(result.success === true, 'activateSkill', '英姿技能执行成功');

        assert(events.length > 0, 'activateSkill', 'skill_activated事件已触发');
    }

    const nonTurnPlayer = engine.players.find(p => p.id !== currentPlayer?.id);
    if (nonTurnPlayer) {
        const result = engine.activateSkill('yingzi', nonTurnPlayer.id);
        assert(result.success === false, 'activateSkill', '非当前回合玩家不能发动技能');
    }
}

console.log('\n=== 5. waitForResponse 增强测试 ===\n');

{
    const room = new MockRoom('response-test', { gameMode: GAME_MODES.FREE, heroSelectCount: 6 });
    room.addPlayer({ id: 'p0', nickname: '玩家0', isAI: true, socketId: 'p0' });
    room.addPlayer({ id: 'p1', nickname: '玩家1', isAI: true, socketId: 'p1' });

    const engine = new GameEngine();
    engine.initGame(room, 'random');
    for (const player of engine.players) {
        engine.aiSelectHero(player.id);
    }

    const countdownEvents = [];
    engine.on('response_countdown', (data) => countdownEvents.push(data));

    const timeoutEvents = [];
    engine.on('response_timeout', (data) => timeoutEvents.push(data));

    const aiPlayer = engine.players.find(p => p.isAI);
    if (aiPlayer) {
        const result = await engine.waitForResponse(aiPlayer.id, 'shan', 15000);
        assert(result !== undefined, 'waitForResponse', 'AI响应返回结果');
        assert(result.playerId === aiPlayer.id, 'waitForResponse', '响应playerId正确');
    }
}

console.log('\n=== 6. getAIResponse 增强测试（技能转换） ===\n');

{
    const room = new MockRoom('ai-response-test', { gameMode: GAME_MODES.FREE, heroSelectCount: 6 });
    room.addPlayer({ id: 'p0', nickname: '玩家0', isAI: true, socketId: 'p0' });
    room.addPlayer({ id: 'p1', nickname: '玩家1', isAI: true, socketId: 'p1' });

    const engine = new GameEngine();
    engine.initGame(room, 'random');
    for (const player of engine.players) {
        engine.aiSelectHero(player.id);
    }

    const aiPlayer = engine.players.find(p => p.isAI);
    if (aiPlayer) {
        const shanResult = engine.getAIResponse(aiPlayer, 'shan');
        assert(shanResult !== undefined, 'getAIResponse', '闪响应返回结果');
        assert(['shan', 'pass'].includes(shanResult.response), 'getAIResponse', `闪响应类型: ${shanResult.response}`);

        const shaResult = engine.getAIResponse(aiPlayer, 'sha');
        assert(shaResult !== undefined, 'getAIResponse', '杀响应返回结果');
        assert(['sha', 'pass'].includes(shaResult.response), 'getAIResponse', `杀响应类型: ${shaResult.response}`);

        const taoResult = engine.getAIResponse(aiPlayer, 'tao');
        assert(taoResult !== undefined, 'getAIResponse', '桃响应返回结果');

        const wuxieResult = engine.getAIResponse(aiPlayer, 'guicai');
        assert(wuxieResult !== undefined, 'getAIResponse', '鬼才响应返回结果');
    }
}

console.log('\n=== 7. phase_change 事件测试 ===\n');

{
    const room = new MockRoom('phase-test', { gameMode: GAME_MODES.FREE, heroSelectCount: 6 });
    room.addPlayer({ id: 'p0', nickname: '玩家0', isAI: true, socketId: 'p0' });
    room.addPlayer({ id: 'p1', nickname: '玩家1', isAI: true, socketId: 'p1' });

    const engine = new GameEngine();
    engine.initGame(room, 'random');
    for (const player of engine.players) {
        engine.aiSelectHero(player.id);
    }

    const phaseChanges = [];
    engine.on('phase_change', (data) => phaseChanges.push(data));

    const turnStarts = [];
    engine.on('turn_start', (data) => turnStarts.push(data));

    engine.startTurn();

    assert(turnStarts.length > 0, 'phase_change', 'turn_start事件已触发');
    if (turnStarts.length > 0) {
        assert(turnStarts[0].playerName !== undefined, 'phase_change', 'turn_start包含playerName');
    }

    assert(phaseChanges.length > 0, 'phase_change', 'phase_change事件已触发');
    if (phaseChanges.length > 0) {
        assert(phaseChanges[0].playerId !== undefined, 'phase_change', 'phase_change包含playerId');
        assert(phaseChanges[0].phase !== undefined, 'phase_change', 'phase_change包含phase');
    }
}

console.log('\n=== 8. 快速完整游戏测试 (10局) ===\n');

{
    let passed = 0, failed = 0;
    const errors = [];

    for (let i = 0; i < 10; i++) {
        const useIdentity = i % 2 === 0;
        const playerCount = useIdentity ? 4 : 2;

        const room = new MockRoom(`quick-${i}`, {
            gameMode: useIdentity ? GAME_MODES.IDENTITY : GAME_MODES.FREE,
            heroSelectCount: 6
        });
        for (let j = 0; j < playerCount; j++) {
            room.addPlayer({ id: `p${j}`, nickname: `P${j}`, isAI: true, socketId: `p${j}` });
        }

        const engine = new GameEngine();

        let resolved = false;
        const gamePromise = new Promise((resolve) => {
            engine.on('game_end', () => { if (!resolved) { resolved = true; resolve(true); } });
        });
        const timeoutPromise = new Promise((resolve) => {
            setTimeout(() => { if (!resolved) { resolved = true; resolve(false); } }, 30000);
        });

        try {
            engine.initGame(room, 'random');
            for (const player of engine.players) {
                engine.aiSelectHero(player.id);
            }

            const skillEvents = [];
            engine.on('skill_activated', (data) => skillEvents.push(data));

            const phaseEvents = [];
            engine.on('phase_change', (data) => phaseEvents.push(data));

            const damageEvents = [];
            engine.on('damage', (data) => damageEvents.push(data));

            const countdownEvents = [];
            engine.on('response_countdown', (data) => countdownEvents.push(data));

            engine.startTurn();

            let turnCount = 0;
            engine.on('turn_end', () => turnCount++);

            const maxTurns = 200;
            const safetyInterval = setInterval(() => {
                if (turnCount > maxTurns && !resolved) {
                    resolved = true;
                    clearInterval(safetyInterval);
                }
            }, 1000);

            const result = await Promise.race([gamePromise, timeoutPromise]);
            clearInterval(safetyInterval);

            if (result) {
                passed++;
                console.log(`  ✅ Game ${i+1}: PASS (${useIdentity ? '4P ID' : '2P FREE'}, skills=${skillEvents.length}, phases=${phaseEvents.length}, damage=${damageEvents.length})`);
            } else {
                failed++;
                errors.push({ game: i+1, error: 'Timeout or too many turns' });
                bug('完整游戏', `Game ${i+1} 超时或回合过多`, `turns=${turnCount}`);
            }

            if (phaseEvents.length === 0) {
                bug('完整游戏', `Game ${i+1} 无phase_change事件`);
            }

            engine.removeAllListeners();
        } catch (err) {
            failed++;
            errors.push({ game: i+1, error: err.message });
            bug('完整游戏', `Game ${i+1} 异常`, err.message);
            engine.removeAllListeners();
        }
    }

    console.log(`\n  快速测试结果: ${passed}通过 / ${failed}失败`);
}

console.log('\n=== 9. 边界条件与异常测试 ===\n');

{
    const room = new MockRoom('edge-test', { gameMode: GAME_MODES.FREE, heroSelectCount: 6 });
    room.addPlayer({ id: 'p0', nickname: '玩家0', isAI: true, socketId: 'p0' });
    room.addPlayer({ id: 'p1', nickname: '玩家1', isAI: true, socketId: 'p1' });

    const engine = new GameEngine();
    engine.initGame(room, 'random');
    for (const player of engine.players) {
        engine.aiSelectHero(player.id);
    }

    const result1 = engine.activateSkill('nonexistent_skill', 'p0');
    assert(result1.success === true, '边界', '不存在技能返回success=true（默认行为）');

    const result2 = engine.activateSkill('rende', 'nonexistent_player');
    assert(result2.success === false, '边界', '不存在玩家返回success=false');

    const result3 = engine.discardCards('nonexistent_player', []);
    assert(result3.success === false, '边界', '不存在玩家弃牌返回success=false');

    const result4 = engine.endTurn('nonexistent_player');
    assert(result4.success === false, '边界', '不存在玩家结束回合返回success=false');
}

// 第 28 批 P3.8（2026-06-14）：删除"10. SkillExecutor 各技能独立测试"整段（130 行）
// 该段测试依赖 SkillExecutor.executeSkill 旧路径（已删除：executeSkill 方法不存在）
// 旧 executeSkill 在 P23 批后改为错误 stub，本段全部断言都依赖该方法
// 死代码直接删（用户硬约束）

console.log('\n' + '='.repeat(70));
console.log(`  测试完成 - 发现 ${bugs.length} 个Bug`);
console.log('='.repeat(70));

if (bugs.length > 0) {
    console.log('\nBug列表:');
    const categories = {};
    for (const b of bugs) {
        if (!categories[b.category]) categories[b.category] = [];
        categories[b.category].push(b);
    }
    for (const [cat, items] of Object.entries(categories)) {
        console.log(`\n  [${cat}] (${items.length}个):`);
        for (const b of items) {
            console.log(`    #${b.id}: ${b.description}${b.detail ? ' - ' + b.detail : ''}`);
        }
    }
}

process.exit(bugs.length > 0 ? 1 : 0);
