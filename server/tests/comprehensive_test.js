import { GameEngine, GAME_PHASES, GAME_MODES } from '../src/services/GameEngine.js';
import { SkillExecutor, SkillEffectHandler } from '../src/services/SkillExecutor.js';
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

console.log('\n=== 1. SkillExecutor 模块测试 ===\n');

{
    const mockEngine = {
        luoyiPlayers: new Set(),
        deck: { draw: () => new Card('sha', '杀', 'basic', 'spade', '7', 'sha'), drawMultiple: (n) => Array.from({length: n}, () => new Card('sha', '杀', 'basic', 'spade', '7', 'sha')), discard: () => {} },
        getAlivePlayers: () => [],
        getTargetCards: () => [],
        removeCardFromTarget: () => {},
        dealDamage: () => {},
        log: () => {},
        emit: () => {}
    };

    const executor = new SkillExecutor(mockEngine);

    assert(executor instanceof SkillExecutor, 'SkillExecutor', 'SkillExecutor实例化');
    assert(executor.skillHandlers.size >= 30, 'SkillExecutor', `注册了${executor.skillHandlers.size}个技能处理器`, `期望>=30`);

    const expectedSkills = ['rende', 'zhiheng', 'wusheng', 'mashu', 'tuxi', 'luoyi', 'yingzi', 'paoxiao',
        'guanxing', 'kongcheng', 'guicai', 'guidao', 'fankui', 'ganglie', 'jianxiong', 'yiji',
        'jiuchi', 'jizhi', 'qingnang', 'kurou', 'guose', 'lianhuan', 'longdan', 'qixi',
        'keji', 'biyue', 'lianying', 'juece', 'weimu', 'tiandu', 'shuangxiong', 'luanji',
        'fanjian', 'lijian', 'huangtian', 'jijiang', 'jiushi', 'zhangba'];

    for (const skillId of expectedSkills) {
        assert(executor.hasHandler(skillId), 'SkillExecutor', `技能 ${skillId} 已注册`);
    }

    assert(executor.hasHandler('nonexistent') === false, 'SkillExecutor', '不存在技能返回false');

    const mockPlayer = {
        id: 'p1', name: '测试玩家', handCards: [], hp: 3, maxHp: 4,
        isDead: false, flipped: false, skills: ['rende', 'wusheng', 'longdan'],
        removeCard: function(id) { this.handCards = this.handCards.filter(c => c.id !== id); },
        drawCards: function(n, deck) { const cards = deck.drawMultiple(n); this.handCards.push(...cards); return cards; }
    };

    const activeSkills = executor.getActiveSkills(mockPlayer);
    assert(activeSkills.length > 0, 'SkillExecutor', `getActiveSkills返回${activeSkills.length}个主动技能`);

    const convertSkills = executor.getConvertSkills(mockPlayer);
    assert(convertSkills.length > 0, 'SkillExecutor', `getConvertSkills返回${convertSkills.length}个转换技能`);
    assert(convertSkills.some(s => s.skillId === 'wusheng'), 'SkillExecutor', '武圣转换技能存在');
    assert(convertSkills.some(s => s.skillId === 'longdan'), 'SkillExecutor', '龙胆转换技能存在');

    const triggerTest = executor.checkSkillTrigger('fankui', 'afterDamage');
    assert(triggerTest === true, 'SkillExecutor', '反馈在受伤后触发');

    const triggerTest2 = executor.checkSkillTrigger('fankui', 'phaseStart');
    assert(triggerTest2 === false, 'SkillExecutor', '反馈不在阶段开始触发');

    const triggerTest3 = executor.checkSkillTrigger('nonexistent', 'any');
    assert(triggerTest3 === false, 'SkillExecutor', '不存在技能不触发');
}

console.log('\n=== 2. SkillEffectHandler 模块测试 ===\n');

{
    const mockEngine2 = {
        luoyiPlayers: new Set(['p1']),
        getAlivePlayers: () => [{ id: 'p2', hp: 1, maxHp: 4, handCards: [1,2,3] }, { id: 'p3', hp: 2, maxHp: 4, handCards: [1] }],
        checkSkillLimit: () => ({ allowed: true })
    };

    const handler = new SkillEffectHandler(mockEngine2);

    const result = handler.modifyDamage({ id: 'p1' }, { id: 'p2' }, 1, 'normal');
    assert(result.damage === 2, 'SkillEffectHandler', `裸衣伤害+1: ${result.damage} (期望2)`);

    const result2 = handler.modifyDamage({ id: 'p2' }, { id: 'p3' }, 1, 'normal');
    assert(result2.damage === 1, 'SkillEffectHandler', `无裸衣伤害不变: ${result2.damage} (期望1)`);

    // 苦肉无血量下限（HP=1 也可发动，玩家自负责任进入濒死，2026-06-10 修正）
    assert(handler.canUseSkill('kurou', { hp: 1 }) === true, 'SkillEffectHandler', '苦肉HP=1可用（自残进入濒死）');
    assert(handler.canUseSkill('kurou', { hp: 2 }) === true, 'SkillEffectHandler', '苦肉HP=2可用');
    assert(handler.canUseSkill('rende', { handCards: [] }) === false, 'SkillEffectHandler', '仁德无手牌不可用');
    assert(handler.canUseSkill('rende', { handCards: [1] }) === true, 'SkillEffectHandler', '仁德有手牌可用');
}

console.log('\n=== 3. GameEngine 初始化与 SkillExecutor 集成测试 ===\n');

{
    const room = new MockRoom('test-room', { gameMode: GAME_MODES.FREE, heroSelectCount: 6 });
    room.addPlayer({ id: 'p0', nickname: '玩家0', isAI: true, socketId: 'p0' });
    room.addPlayer({ id: 'p1', nickname: '玩家1', isAI: true, socketId: 'p1' });

    const engine = new GameEngine();
    engine.initGame(room, 'random');

    assert(engine.skillExecutor instanceof SkillExecutor, 'GameEngine', 'skillExecutor已初始化');
    assert(engine.skillEffectHandler instanceof SkillEffectHandler, 'GameEngine', 'skillEffectHandler已初始化');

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

console.log('\n=== 10. SkillExecutor 各技能独立测试 ===\n');

{
    const mockEngine3 = {
        luoyiPlayers: new Set(),
        deck: {
            draw: () => new Card('sha', '杀', 'basic', 'spade', '7', 'sha'),
            drawMultiple: (n) => Array.from({length: n}, (_, i) => new Card('sha', `杀${i}`, 'basic', 'spade', '7', 'sha')),
            discard: () => {}
        },
        getAlivePlayers: () => [
            { id: 'p1', name: '玩家1', hp: 3, maxHp: 4, isDead: false, handCards: [1,2,3] },
            { id: 'p2', name: '玩家2', hp: 2, maxHp: 4, isDead: false, handCards: [4,5] }
        ],
        getTargetCards: () => [{ card: { id: 'c1', name: '测试牌' } }],
        removeCardFromTarget: () => {},
        dealDamage: () => {},
        log: () => {},
        emit: () => {}
    };

    const executor = new SkillExecutor(mockEngine3);

    const mockPlayer1 = {
        id: 'p1', name: '玩家1', hp: 3, maxHp: 4, isDead: false, flipped: false,
        handCards: [
            new Card('sha', '杀', 'basic', 'spade', '7', 'sha'),
            new Card('shan', '闪', 'basic', 'heart', '8', 'shan'),
            new Card('tao', '桃', 'basic', 'heart', '3', 'tao')
        ],
        skills: ['wusheng', 'longdan'],
        removeCard: function(id) { this.handCards = this.handCards.filter(c => c.id !== id); },
        drawCards: function(n, deck) { const cards = deck.drawMultiple(n); this.handCards.push(...cards); return cards; }
    };

    const mockPlayer2 = {
        id: 'p2', name: '玩家2', hp: 2, maxHp: 4, isDead: false, flipped: false,
        handCards: [new Card('sha', '杀', 'basic', 'club', '5', 'sha')],
        skills: [],
        removeCard: function(id) { this.handCards = this.handCards.filter(c => c.id !== id); },
        drawCards: function(n, deck) { const cards = deck.drawMultiple(n); this.handCards.push(...cards); return cards; }
    };

    const rendeResult = executor.executeSkill('rende', mockPlayer1, [mockPlayer2]);
    assert(rendeResult.success === true, '技能测试', '仁德执行成功');

    const wushengResult = executor.executeSkill('wusheng', mockPlayer1);
    assert(wushengResult.canConvert === true, '技能测试', '武圣返回canConvert=true');

    const longdanResult = executor.executeSkill('longdan', mockPlayer1);
    assert(longdanResult.canConvert === true, '技能测试', '龙胆返回canConvert=true');

    const qixiResult = executor.executeSkill('qixi', mockPlayer1);
    assert(qixiResult.canConvert === true, '技能测试', '奇袭返回canConvert=true');

    const guoseResult = executor.executeSkill('guose', mockPlayer1);
    assert(guoseResult.canConvert === true, '技能测试', '国色返回canConvert=true');

    const paoxiaoResult = executor.executeSkill('paoxiao', mockPlayer1);
    assert(paoxiaoResult.passive === true, '技能测试', '咆哮返回passive=true');

    const yingziResult = executor.executeSkill('yingzi', mockPlayer1);
    assert(yingziResult.passive === true, '技能测试', '英姿返回passive=true');

    const kejiResult = executor.executeSkill('keji', mockPlayer1);
    assert(kejiResult.passive === true, '技能测试', '克己返回passive=true');

    const weimuResult = executor.executeSkill('weimu', mockPlayer1);
    assert(weimuResult.passive === true, '技能测试', '帷幕返回passive=true');

    const tianduResult = executor.executeSkill('tiandu', mockPlayer1);
    assert(tianduResult.passive === true, '技能测试', '天妒返回passive=true');

    const zhangbaResult = executor.executeSkill('zhangba', mockPlayer1);
    assert(zhangbaResult.canConvert === true, '技能测试', '丈八蛇矛返回canConvert=true');

    const jijiangResult = executor.executeSkill('jijiang', mockPlayer1);
    assert(jijiangResult.success === true, '技能测试', '激将执行成功');

    const huangtianResult = executor.executeSkill('huangtian', mockPlayer1);
    assert(huangtianResult.success === true, '技能测试', '黄天执行成功');

    const mockPlayerFlipped = {
        id: 'p3', name: '翻面玩家', hp: 3, maxHp: 4, isDead: false, flipped: true,
        handCards: [], skills: ['jiushi'],
        removeCard: function(id) { this.handCards = this.handCards.filter(c => c.id !== id); },
        drawCards: function(n, deck) { const cards = deck.drawMultiple(n); this.handCards.push(...cards); return cards; }
    };

    const jiushiResult = executor.executeSkill('jiushi', mockPlayerFlipped);
    assert(jiushiResult.success === true, '技能测试', '酒诗（翻面状态）执行成功');
    assert(jiushiResult.usedAsJiu === true, '技能测试', '酒诗返回usedAsJiu=true');

    const mockPlayerNotFlipped = {
        id: 'p4', name: '未翻面玩家', hp: 3, maxHp: 4, isDead: false, flipped: false,
        handCards: [], skills: ['jiushi'],
        removeCard: function(id) { this.handCards = this.handCards.filter(c => c.id !== id); },
        drawCards: function(n, deck) { const cards = deck.drawMultiple(n); this.handCards.push(...cards); return cards; }
    };

    const jiushiFailResult = executor.executeSkill('jiushi', mockPlayerNotFlipped);
    assert(jiushiFailResult.success === false, '技能测试', '酒诗（未翻面）返回失败');

    const mockPlayerLowHp = {
        id: 'p5', name: '低血玩家', hp: 2, maxHp: 4, isDead: false, flipped: false,
        handCards: [new Card('tao', '桃', 'basic', 'heart', '3', 'tao')],
        skills: ['qingnang'],
        removeCard: function(id) { this.handCards = this.handCards.filter(c => c.id !== id); },
        drawCards: function(n, deck) { const cards = deck.drawMultiple(n); this.handCards.push(...cards); return cards; }
    };

    const mockTargetFullHp = {
        id: 'p6', name: '满血目标', hp: 4, maxHp: 4, isDead: false, flipped: false,
        handCards: [], skills: [],
        removeCard: function(id) { this.handCards = this.handCards.filter(c => c.id !== id); },
        drawCards: function(n, deck) { const cards = deck.drawMultiple(n); this.handCards.push(...cards); return cards; }
    };

    const qingnangFailResult = executor.executeSkill('qingnang', mockPlayerLowHp, [mockTargetFullHp]);
    assert(qingnangFailResult.success === false, '技能测试', '青囊对满血目标返回失败');

    const mockTargetLowHp = {
        id: 'p7', name: '低血目标', hp: 2, maxHp: 4, isDead: false, flipped: false,
        handCards: [], skills: [],
        removeCard: function(id) { this.handCards = this.handCards.filter(c => c.id !== id); },
        drawCards: function(n, deck) { const cards = deck.drawMultiple(n); this.handCards.push(...cards); return cards; }
    };

    const qingnangResult = executor.executeSkill('qingnang', mockPlayerLowHp, [mockTargetLowHp]);
    assert(qingnangResult.success === true, '技能测试', '青囊对低血目标执行成功');
    assert(qingnangResult.healed === 1, '技能测试', '青囊回复1点体力');
}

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
