// JudgeSystem 模块独立测试
// 测试判定流程的基本功能

import { JudgeSystem } from '../src/services/JudgeSystem.js';

let passed = 0;
let failed = 0;

function assert(condition, testName) {
    if (condition) {
        passed++;
    } else {
        failed++;
        console.log(`  ❌ FAIL: ${testName}`);
    }
}

function test(name, fn) {
    try {
        fn();
        if (failed === 0) console.log(`  ✅ ${name}`);
    } catch (e) {
        failed++;
        console.log(`  ❌ ${name}: ${e.message}`);
    }
}

console.log('\n=== JudgeSystem 模块测试 ===\n');

// Mock engine
const mockEngine = {
    players: [],
    deck: { draw() { return null; }, discard() {} },
    judgeCards: new Map(),
    skipPlayPhasePlayers: new Set(),
    skipDrawPhasePlayers: new Set(),
    log() {},
    emit() {},
    getPlayerLogName(p) { return p?.name || '?'; },
    getGameState() { return {}; },
    discardCards() {},
    dealDamageAsync() {},
    discardCard() {},
    waitForResponse() { return { response: 'pass' }; },
    triggerTiming() {},
    checkAndRevealForSkill() {},
};

const judgeSystem = new JudgeSystem(mockEngine);

// 1. getRankNumber
test('getRankNumber 基本转换', () => {
    assert(judgeSystem.getRankNumber('A') === 1, 'A→1');
    assert(judgeSystem.getRankNumber('2') === 2, '2→2');
    assert(judgeSystem.getRankNumber('10') === 10, '10→10');
    assert(judgeSystem.getRankNumber('J') === 11, 'J→11');
    assert(judgeSystem.getRankNumber('Q') === 12, 'Q→12');
    assert(judgeSystem.getRankNumber('K') === 13, 'K→13');
    assert(judgeSystem.getRankNumber('X') === 0, '无效→0');
});

// 2. checkJudgeEffectiveness
test('checkJudgeEffectiveness 乐不思蜀', () => {
    const lebuCard = { key: 'lebusishu' };
    assert(judgeSystem.checkJudgeEffectiveness(lebuCard, { suit: 'heart' }) === true, '红桃→生效');
    assert(judgeSystem.checkJudgeEffectiveness(lebuCard, { suit: 'spade' }) === false, '黑桃→不生效');
});

test('checkJudgeEffectiveness 兵粮寸断', () => {
    const bingCard = { key: 'bingliang' };
    assert(judgeSystem.checkJudgeEffectiveness(bingCard, { suit: 'club' }) === true, '草花→生效');
    assert(judgeSystem.checkJudgeEffectiveness(bingCard, { suit: 'heart' }) === false, '红桃→不生效');
});

test('checkJudgeEffectiveness 闪电', () => {
    const sdCard = { key: 'shandian' };
    assert(judgeSystem.checkJudgeEffectiveness(sdCard, { suit: 'spade', rank: '2' }) === false, '黑桃2→生效(闪电劈中)');
    assert(judgeSystem.checkJudgeEffectiveness(sdCard, { suit: 'spade', rank: '9' }) === false, '黑桃9→生效');
    assert(judgeSystem.checkJudgeEffectiveness(sdCard, { suit: 'spade', rank: '10' }) === true, '黑桃10→不生效');
    assert(judgeSystem.checkJudgeEffectiveness(sdCard, { suit: 'heart', rank: '5' }) === true, '红桃5→不生效');
});

// 3. hasShandian
test('hasShandian 检测', () => {
    const player = { judgeCards: [] };
    assert(judgeSystem.hasShandian(player) === false, '无闪电');
    player.judgeCards.push({ key: 'lebusishu' });
    assert(judgeSystem.hasShandian(player) === false, '只有乐');
    player.judgeCards.push({ key: 'shandian' });
    assert(judgeSystem.hasShandian(player) === true, '有闪电');
});

// 4. checkJudgeEffectiveness 默认
test('checkJudgeEffectiveness 默认返回true', () => {
    assert(judgeSystem.checkJudgeEffectiveness({ key: 'unknown' }, { suit: 'spade', rank: '1' }) === true, '未知类型→true');
});

console.log(`\n=== 结果: ${passed} 通过, ${failed} 失败 ===\n`);
process.exit(failed > 0 ? 1 : 0);
