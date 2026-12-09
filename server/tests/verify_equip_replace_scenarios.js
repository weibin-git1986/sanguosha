/**
 * 装备替换场景验证脚本（2026-07-29 用户方案）
 *
 * 验证目标：
 * 1. 老装备完整走规则算价值作为替换成本
 * 2. 同 key 装备自然不替换（新老完整价值相同，净收益为 0 或负）
 * 3. 不同装备在特定场景下通过规则差异自然区分优劣
 * 4. 枭姬钩子场景感知：替换场景加成更高（鼓励替换触发摸牌）
 *
 * 运行：node --experimental-vm-modules tests/verify_equip_replace_scenarios.js
 */

import { SkillRegistry } from '../src/skills/SkillRegistry.js';
import { XiaojiSkill, XIAOJI_META } from '../src/skills/skills/XiaojiSkill.js';

// ============== 工具函数 ==============

function makeCard(opts = {}) {
    return {
        key: opts.key || 'renwang',
        name: opts.name || '仁王盾',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        type: opts.type || 'equip',
        subtype: opts.subtype || 'armor',
        range: opts.range,
        toJSON: function() { return { key: this.key, name: this.name, id: this.id }; },
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? true,
        isDead: opts.isDead ?? false,
        hp: opts.hp ?? 4,
        maxHp: opts.maxHp ?? 4,
        handCards: opts.handCards || [],
        skills: opts.skills || [],
        markers: opts.markers || {},
        equipments: opts.equipments || {},
        hasSkill(skillId) { return this.skills?.includes(skillId); }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || {},
        deck: { draw: () => makeCard({ key: 'sha' }) },
        drawCardsAsync: async () => ({ drawn: 2, cards: [], source: 'top', skipped: false }),
        askSkillUse: async () => true,
        log: () => {},
        emit: () => {},
        checkAndRevealForSkill: () => {},
        getPlayerLogName: (p) => p.name || p.id,
        calculateDistance: (a, b) => 1  // 简化距离
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(XIAOJI_META, XiaojiSkill);
    });
    return e;
}

// ============== 场景定义 ==============

const SCENARIOS = [
    {
        name: '场景1: 仁王盾 → 白银狮子，hp=4 满血，无枭姬',
        oldEquip: { key: 'renwang', name: '仁王盾', subtype: 'armor' },
        newCard: { key: 'baiyin', name: '白银狮子', subtype: 'armor' },
        playerHp: 4, playerMaxHp: 4,
        hasXiaoji: false,
        expectReplace: false,
        expectReason: '仁王盾完整价值高于白银狮子，不应替换'
    },
    {
        name: '场景2: 仁王盾 → 白银狮子，hp=2 低血，无枭姬',
        oldEquip: { key: 'renwang', name: '仁王盾', subtype: 'armor' },
        newCard: { key: 'baiyin', name: '白银狮子', subtype: 'armor' },
        playerHp: 2, playerMaxHp: 4,
        hasXiaoji: false,
        expectReplace: false,
        expectReason: 'L1 场景：仁王盾完整价值（含低血加成）仍高于白银狮子，不应替换'
    },
    {
        name: '场景3: 仁王盾 → 白银狮子，hp=2 低血，有枭姬',
        oldEquip: { key: 'renwang', name: '仁王盾', subtype: 'armor' },
        newCard: { key: 'baiyin', name: '白银狮子', subtype: 'armor' },
        playerHp: 2, playerMaxHp: 4,
        hasXiaoji: true,
        expectReplace: true,
        expectReason: '枭姬替换场景加成 +2.0，触发摸牌收益使替换值得'
    },
    {
        name: '场景4: 藤甲 → 藤甲（同 key），hp=2 低血，无枭姬',
        oldEquip: { key: 'tengjia', name: '藤甲', subtype: 'armor' },
        newCard: { key: 'tengjia', name: '藤甲', subtype: 'armor' },
        playerHp: 2, playerMaxHp: 4,
        hasXiaoji: false,
        expectReplace: false,
        expectReason: 'M1 场景：同 key 新老装备完整价值相同，净收益为 0，不应替换'
    },
    {
        name: '场景5: 藤甲 → 藤甲（同 key），hp=2 低血，有枭姬',
        oldEquip: { key: 'tengjia', name: '藤甲', subtype: 'armor' },
        newCard: { key: 'tengjia', name: '藤甲', subtype: 'armor' },
        playerHp: 2, playerMaxHp: 4,
        hasXiaoji: true,
        expectReplace: true,
        expectReason: '枭姬玩家同 key 替换触发摸牌，加成 +2.0 应替换'
    },
    {
        name: '场景6: 无防具 → 仁王盾（初次装备），hp=4 满血，无枭姬',
        oldEquip: null,
        newCard: { key: 'renwang', name: '仁王盾', subtype: 'armor' },
        playerHp: 4, playerMaxHp: 4,
        hasXiaoji: false,
        expectReplace: true,
        expectReason: '初次装备无替换成本，应装备'
    },
    {
        name: '场景7: 无防具 → 仁王盾（初次装备），hp=4 满血，有枭姬',
        oldEquip: null,
        newCard: { key: 'renwang', name: '仁王盾', subtype: 'armor' },
        playerHp: 4, playerMaxHp: 4,
        hasXiaoji: true,
        expectReplace: true,
        expectReason: '枭姬初次装备加成 +0.5，应装备'
    },
    {
        name: '场景8: 八卦阵 → 仁王盾，hp=4 满血，无枭姬',
        oldEquip: { key: 'bagua', name: '八卦阵', subtype: 'armor' },
        newCard: { key: 'renwang', name: '仁王盾', subtype: 'armor' },
        playerHp: 4, playerMaxHp: 4,
        hasXiaoji: false,
        expectReplace: true,
        expectReason: '仁王盾(2.0) > 八卦阵(1.75)，完整价值差使替换值得'
    },
    {
        name: '场景9: 仁王盾 → 八卦阵，hp=4 满血，无枭姬',
        oldEquip: { key: 'renwang', name: '仁王盾', subtype: 'armor' },
        newCard: { key: 'bagua', name: '八卦阵', subtype: 'armor' },
        playerHp: 4, playerMaxHp: 4,
        hasXiaoji: false,
        expectReplace: false,
        expectReason: '仁王盾(2.0) > 八卦阵(1.75)，不应降级替换'
    },
    {
        name: '场景10: 八卦阵 → 藤甲（M2 横跳验证），hp=2，无枭姬',
        oldEquip: { key: 'bagua', name: '八卦阵', subtype: 'armor' },
        newCard: { key: 'tengjia', name: '藤甲', subtype: 'armor' },
        playerHp: 2, playerMaxHp: 4,
        hasXiaoji: false,
        expectReplace: false,
        expectReason: '八卦阵(1.75) ≈ 藤甲(1.75)，老装备含低血加成，不应替换'
    }
];

// ============== 执行验证 ==============

const MIN_CARD_PLAY_FIT = 1.0;  // 与 ActionDecisionEngine.MIN_CARD_PLAY_FIT 一致
const results = [];

for (const sc of SCENARIOS) {
    const player = makePlayer('p1', {
        name: '测试玩家',
        hp: sc.playerHp,
        maxHp: sc.playerMaxHp,
        skills: sc.hasXiaoji ? ['枭姬'] : [],
        equipments: sc.oldEquip ? { armor: makeCard(sc.oldEquip) } : {}
    });

    const e = makeEngine({ players: [player] });
    if (sc.hasXiaoji) {
        e.skillRegistry.attachToPlayer(player, ['xiaoji']);
    }

    const newCard = makeCard(sc.newCard);
    const evalCtx = { scenario: 'self_use', gameState: e.players };

    const value = e.skillRegistry.evaluateCardWithModifiers(newCard, player, evalCtx);
    const finalFit = e.skillRegistry.evaluateCardFit(newCard, player, evalCtx);

    const willPlay = finalFit >= MIN_CARD_PLAY_FIT;
    const pass = willPlay === sc.expectReplace;

    results.push({
        name: sc.name,
        value: value.toFixed(3),
        finalFit: finalFit.toFixed(3),
        willPlay,
        expectReplace: sc.expectReplace,
        pass,
        reason: sc.expectReason
    });
}

// ============== 输出报告 ==============

console.log('\n========================================');
console.log('  装备替换场景验证报告');
console.log('========================================\n');

console.log('场景'.padEnd(50) + ' | 价值EVU | 适用度 | 决策  | 期望  | 结果');
console.log('-'.repeat(110));

for (const r of results) {
    const status = r.pass ? '✓ PASS' : '✗ FAIL';
    console.log(
        r.name.padEnd(50) + ' | ' +
        r.value.padStart(7) + ' | ' +
        r.finalFit.padStart(6) + ' | ' +
        (r.willPlay ? '替换' : '保留').padStart(4) + ' | ' +
        (r.expectReplace ? '替换' : '保留').padStart(4) + ' | ' +
        status
    );
}

console.log('\n详细分析：');
for (const r of results) {
    console.log(`\n[${r.pass ? 'PASS' : 'FAIL'}] ${r.name}`);
    console.log(`  价值: ${r.value} EVU, 适用度: ${r.finalFit}, 决策: ${r.willPlay ? '替换' : '保留'}`);
    console.log(`  期望: ${r.expectReplace ? '替换' : '保留'}, 原因: ${r.reason}`);
}

const passCount = results.filter(r => r.pass).length;
console.log(`\n========================================`);
console.log(`  总计：${passCount}/${results.length} 场景通过`);
console.log(`========================================\n`);

if (passCount < results.length) {
    process.exit(1);
}
