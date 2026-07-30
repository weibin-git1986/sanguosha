/**
 * GroupG_GroupH_Skills.test.js
 *
 * 第 21-22 批迁移综合测试（5 个技能）：
 * Group G（21 批）：救援 / 奇才 / 谦逊
 * Group H（22 批）：护驾 / 流离
 *
 * 测试范围：
 * 1. 构造与元数据
 * 2. 各技能的官方规则对齐
 * 3. AI 决策逻辑
 * 4. 时点分发
 * 5. SkillRegistry 集成
 * 6. 死代码 stub
 * 7. 项目级 bug 修复（handleTimingModifyHealAmount）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { JiuyuanSkill, JIUYUAN_META } from '../../../src/skills/skills/JiuyuanSkill.js';
import { QicaiSkill, QICAI_META } from '../../../src/skills/skills/QicaiSkill.js';
import { QianxunSkill, QIANXUN_META } from '../../../src/skills/skills/QianxunSkill.js';
import { HujiaSkill, HUJIA_META } from '../../../src/skills/skills/HujiaSkill.js';
import { LiuliSkill, LIULI_META } from '../../../src/skills/skills/LiuliSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS, SKILL_TYPES } from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        type: opts.type || 'basic',
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        toJSON() {
            return { key: this.key, name: this.name, id: this.id, type: this.type, suit: this.suit, rank: this.rank };
        },
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead || false,
        hp: opts.hp ?? 4,
        maxHp: opts.maxHp ?? 4,
        role: opts.role || 'lord',
        faction: opts.faction || 'qun',
        heroKey: opts.heroKey || 'zhangjiao',
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        skills: opts.skills || [],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillName) {
            return this.skills?.includes(skillName);
        }
    };
}

function makeEngine(opts = {}) {
    const players = opts.players || [];
    const e = {
        players,
        turnCount: opts.turnCount || 1,
        phase: opts.phase || 'play',
        skillMigration: opts.skillMigration || { jiuyuan: true, qicai: true, qianxun: true, hujia: true, liuli: true },
        skillRegistry: null,
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        askAndPick: opts.askAndPick || opts.skillExecutor?.askAndPick || vi.fn().mockResolvedValue({ used: true, targetId: null, cardId: null }),
        requestPlayerChoice: opts.requestPlayerChoice || opts.skillExecutor?.requestPlayerChoice || vi.fn().mockResolvedValue({ card: null }),
        log: vi.fn(),
        emit: vi.fn(),
        giveCardFromHand: opts.giveCardFromHand || vi.fn().mockResolvedValue({ success: true }),
        checkAndRevealForSkill: vi.fn(),
        loseCardsFromHandAsync: vi.fn().mockResolvedValue({ success: true }),
        getAIResponse: vi.fn().mockReturnValue({ response: 'cancel' }),
        waitForResponse: vi.fn().mockResolvedValue({ response: 'cancel' }),
        getGameState: vi.fn().mockReturnValue({}),
        playCardFromHand: vi.fn().mockResolvedValue({ success: true }),
        discardCard: vi.fn().mockResolvedValue({ success: true }),
        isInAttackRange: opts.isInAttackRange || vi.fn().mockReturnValue(false),
        getPlayer: vi.fn((id) => players.find(p => p.id === id)),
        triggerTiming: vi.fn().mockResolvedValue(undefined),
        triggerTimingSync: vi.fn(),
        revealHiddenSkillIfNeeded: vi.fn(),
        _timingHandlers: new Map(),
        registerTimingHandler(name, handler) { this._timingHandlers.set(name, handler); },
        getPlayerLogName: vi.fn((p) => p.name),
        TIMEOUT_CONFIG: { COUNTDOWN_TIMES: { DEFAULT: 15 }, RESPONSE_TIMEOUTS: { DEFAULT: 15000 } }
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(JIUYUAN_META, JiuyuanSkill);
        registry.registerSkillClass(QICAI_META, QicaiSkill);
        registry.registerSkillClass(QIANXUN_META, QianxunSkill);
        registry.registerSkillClass(HUJIA_META, HujiaSkill);
        registry.registerSkillClass(LIULI_META, LiuliSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('Group G/H - 构造与元数据', () => {
    it('救援元数据：LordSkill + modifyHealAmount', () => {
        expect(JIUYUAN_META.id).toBe('jiuyuan');
        expect(JIUYUAN_META.name).toBe('救援');
        expect(JIUYUAN_META.source).toBe(SKILL_SOURCES.HERO);
        expect(JIUYUAN_META.type).toBe(SKILL_TYPES.LORD);
        expect(JIUYUAN_META.triggers).toContain('modifyHealAmount');
        expect(JIUYUAN_META.heroId).toBe('sunquan');
    });

    it('奇才元数据：LOCKED + getDistanceModifier 统一接口', () => {
        expect(QICAI_META.id).toBe('qicai');
        expect(QICAI_META.name).toBe('奇才');
        expect(QICAI_META.type).toBe('locked');
        // 2026-07-16 修正：奇才增加 onModifyCardRange 方法处理锦囊距离
        expect(QICAI_META.triggers).toEqual(['modifyCardRange']);
        expect(QICAI_META.heroId).toBe('huangyueying');
    });

    it('谦逊元数据：LOCKED + canBeTargetedByCard 统一接口', () => {
        expect(QIANXUN_META.id).toBe('qianxun');
        expect(QIANXUN_META.name).toBe('谦逊');
        expect(QIANXUN_META.type).toBe('locked');
        // #9 emit 下沉：谦逊现在挂 beforeTargeted 时点处理副作用（reveal/log/emit/cancelled）
        expect(QIANXUN_META.triggers).toEqual(['beforeTargeted']);
        expect(QIANXUN_META.heroId).toBe('luxun');
    });

    it('护驾元数据：LordSkill + TriggerSkill + askingForShan', () => {
        expect(HUJIA_META.id).toBe('hujia');
        expect(HUJIA_META.name).toBe('护驾');
        expect(HUJIA_META.source).toBe(SKILL_SOURCES.HERO);
        expect(HUJIA_META.type).toBe(SKILL_TYPES.LORD);
        expect(HUJIA_META.triggers).toContain('askingForShan');
        expect(HUJIA_META.heroId).toBe('caocao');
    });

    it('流离元数据：ActiveSkill + afterTargeted', () => {
        expect(LIULI_META.id).toBe('liuli');
        expect(LIULI_META.name).toBe('流离');
        expect(LIULI_META.type).toBe(SKILL_TYPES.ACTIVE);
        expect(LIULI_META.triggers).toContain('afterTargeted');
        expect(LIULI_META.heroId).toBe('daqiao');
    });
});

// ==================== 2. 救援：官方规则对齐 ====================
describe('救援 - 官方规则对齐（用户决策 2026-06-12）', () => {
    let sunquan, wuHelper, weiHelper, sunquanSkill, engine;

    beforeEach(() => {
        sunquan = makePlayer('lord1', { role: 'lord', faction: 'wu', heroKey: 'sunquan', hp: 1, skills: ['救援'] });
        wuHelper = makePlayer('wu1', { role: 'rebel', faction: 'wu', heroKey: 'sunshangxiang', handCards: [makeCard({ key: 'tao' })] });
        weiHelper = makePlayer('wei1', { role: 'rebel', faction: 'wei', heroKey: 'caopi' });
        engine = makeEngine({ players: [sunquan, wuHelper, weiHelper] });
        sunquanSkill = new JiuyuanSkill(JIUYUAN_META, engine);
        // 架构修复（2026-07-28）：_canTrigger 新增 isOwnedBy 检查，
        //   测试需调用 onAttach 设置 _owner，否则 owner 检查会拦截
        sunquanSkill.onAttach(sunquan);
        engine.skillRegistry.attachToPlayer(sunquan, ['jiuyuan']);
    });

    it('非濒死时不触发（仅 hp<=0 才 +1）', () => {
        sunquan.hp = 2;  // 未濒死
        const ctx = { player: wuHelper, target: sunquan, healAmount: 1, source: wuHelper };
        sunquanSkill.onModifyHealAmount(ctx, sunquan);
        expect(ctx.healAmount).toBe(1);
    });

    it('濒死时吴势力用桃 → 回复 +1', () => {
        sunquan.hp = 0;  // 濒死
        const ctx = { player: wuHelper, target: sunquan, healAmount: 1, source: wuHelper };
        sunquanSkill.onModifyHealAmount(ctx, sunquan);
        expect(ctx.healAmount).toBe(2);
    });

    it('非吴势力用桃 → 不触发', () => {
        sunquan.hp = 0;
        const ctx = { player: weiHelper, target: sunquan, healAmount: 1, source: weiHelper };
        sunquanSkill.onModifyHealAmount(ctx, sunquan);
        expect(ctx.healAmount).toBe(1);
    });

    it('孙权自己对自己用桃 → 不触发', () => {
        sunquan.hp = 0;
        const ctx = { player: sunquan, target: sunquan, healAmount: 1, source: sunquan };
        sunquanSkill.onModifyHealAmount(ctx, sunquan);
        expect(ctx.healAmount).toBe(1);
    });

    it('非孙权主公 → 不触发（即使 faction=wu）', () => {
        sunquan.role = 'rebel';
        sunquan.hp = 0;
        const ctx = { player: wuHelper, target: sunquan, healAmount: 1, source: wuHelper };
        sunquanSkill.onModifyHealAmount(ctx, sunquan);
        expect(ctx.healAmount).toBe(1);
    });
});

// ==================== 3. 奇才：onModifyCardRange 时点处理 ====================
describe('奇才 - onModifyCardRange 时点处理', () => {
    let player, engine, qicaiSkill;

    beforeEach(() => {
        player = makePlayer('p1', { heroKey: 'huangyueying', skills: ['奇才'] });
        engine = makeEngine({ players: [player] });
        qicaiSkill = new QicaiSkill(QICAI_META, engine);
        // 架构修复（H3，2026-07-27）：onModifyCardRange 新增 owner 检查（isOwnedBy），
        //   测试需调用 onAttach 设置 _owner，否则 owner 检查会拦截
        qicaiSkill.onAttach(player);
        engine.skillRegistry.attachToPlayer(player, ['qicai']);
    });

    it('锦囊牌 → 设置 noDistanceLimit=true（无距离限制）', () => {
        // 2026-07-16 修正：奇才从 getDistanceModifier 迁移到 onModifyCardRange 时点
        const ctx = { player, card: { type: 'trick', key: 'wuzhong' }, cardKey: 'wuzhong', noDistanceLimit: false };
        qicaiSkill.onModifyCardRange(ctx, player);
        expect(ctx.noDistanceLimit).toBe(true);
    });

    it('基本牌（杀）→ 不设置 noDistanceLimit', () => {
        const ctx = { player, card: { type: 'basic', key: 'sha' }, cardKey: 'sha', noDistanceLimit: false };
        qicaiSkill.onModifyCardRange(ctx, player);
        expect(ctx.noDistanceLimit).toBe(false);
    });

    it('基本牌（闪）→ 不设置 noDistanceLimit', () => {
        const ctx = { player, card: { type: 'basic', key: 'shan' }, cardKey: 'shan', noDistanceLimit: false };
        qicaiSkill.onModifyCardRange(ctx, player);
        expect(ctx.noDistanceLimit).toBe(false);
    });

    it('cardKey 字符串列表判断（无 card 对象）', () => {
        // 2026-07-16 修正：奇才从 getDistanceModifier 迁移到 onModifyCardRange 时点
        const ctx = { player, cardKey: 'wuzhong', noDistanceLimit: false };
        qicaiSkill.onModifyCardRange(ctx, player);
        expect(ctx.noDistanceLimit).toBe(true);
    });

    // 架构修复（H3，2026-07-27）回归测试：owner 检查防止跨玩家触发
    //   根因：triggerTiming 阶段2 遍历所有玩家技能实例，QicaiSkill 缺少 owner 检查，
    //         导致场上任何玩家亮将黄月英后，所有玩家使用锦囊牌都无视距离限制
    it('非技能拥有者使用锦囊牌 → 不设置 noDistanceLimit（owner 检查）', () => {
        const otherPlayer = makePlayer('p2', { heroKey: 'huatuo', skills: ['青囊'] });
        const ctx = { player: otherPlayer, card: { type: 'trick', key: 'wuzhong' }, cardKey: 'wuzhong', noDistanceLimit: false };
        qicaiSkill.onModifyCardRange(ctx, otherPlayer);
        expect(ctx.noDistanceLimit).toBe(false);
    });
});

// ==================== 4. 谦逊：canBeTargetedByCard 统一接口 ====================
describe('谦逊 - canBeTargetedByCard 统一接口', () => {
    let player, engine, qianxunSkill;

    beforeEach(() => {
        player = makePlayer('p1', { heroKey: 'luxun', skills: ['谦逊'] });
        engine = makeEngine({ players: [player] });
        qianxunSkill = new QianxunSkill(QIANXUN_META, engine);
        engine.skillRegistry.attachToPlayer(player, ['qianxun']);
    });

    it('顺手牵羊 → false（不能成为目标）', () => {
        const result = qianxunSkill.canBeTargetedByCard(player, 'shunshou', null, {});
        expect(result).toBe(false);
    });

    it('乐不思蜀 → false（不能成为目标）', () => {
        const result = qianxunSkill.canBeTargetedByCard(player, 'lebusishu', null, {});
        expect(result).toBe(false);
    });

    it('过河拆桥 → true（不受影响）', () => {
        const result = qianxunSkill.canBeTargetedByCard(player, 'guohe', null, {});
        expect(result).toBe(true);
    });

    it('杀 → true（不受影响）', () => {
        const result = qianxunSkill.canBeTargetedByCard(player, 'sha', null, {});
        expect(result).toBe(true);
    });

    it('死亡玩家 → true（无需过滤）', () => {
        player.isDead = true;
        const result = qianxunSkill.canBeTargetedByCard(player, 'shunshou', null, {});
        expect(result).toBe(true);
    });
});

// ==================== 5. 护驾：守卫 + 完整流程 ====================
describe('护驾 - LordSkill + askingForShan 时点', () => {
    let caocao, xuchu, dianwei, shuPlayer, engine, hujiaSkill;

    beforeEach(() => {
        caocao = makePlayer('lord1', { role: 'lord', faction: 'wei', heroKey: 'caocao', skills: ['护驾'] });
        xuchu = makePlayer('wei1', { role: 'rebel', faction: 'wei', heroKey: 'xuchu', isAI: true, handCards: [makeCard({ key: 'shan' })] });
        dianwei = makePlayer('wei2', { role: 'rebel', faction: 'wei', heroKey: 'dianwei', isAI: true });
        shuPlayer = makePlayer('shu1', { role: 'rebel', faction: 'shu', heroKey: 'liubei' });
        engine = makeEngine({ players: [caocao, xuchu, dianwei, shuPlayer] });
        hujiaSkill = new HujiaSkill(HUJIA_META, engine);
        // 架构修复（triggerTiming 阶段2 遍历所有玩家技能实例，需 owner 检查防止误触发）：
        //   测试需调用 onAttach 设置 _owner，否则 isOwnedBy(ctx.player) 恒为 false，
        //   onAskingForShan 主流程会被 owner 检查拦截
        hujiaSkill.onAttach(caocao);
        engine.skillRegistry.attachToPlayer(caocao, ['hujia']);
    });

    it('_isValidLord：曹操主公 + 魏势力', () => {
        expect(hujiaSkill._isValidLord(caocao)).toBe(true);
    });

    it('_isValidLord：非曹操主公 → false', () => {
        caocao.heroKey = 'simayi';
        expect(hujiaSkill._isValidLord(caocao)).toBe(false);
    });

    it('_isValidLord：魏势力但非主公 → false', () => {
        caocao.role = 'rebel';
        expect(hujiaSkill._isValidLord(caocao)).toBe(false);
    });

    it('_findWeiHelpers：找其他魏势力', () => {
        const helpers = hujiaSkill._findWeiHelpers(caocao);
        expect(helpers.length).toBe(2);
        expect(helpers.map(h => h.id).sort()).toEqual(['wei1', 'wei2']);
    });

    it('_canProvideShan：手牌有闪 → true', () => {
        expect(hujiaSkill._canProvideShan(xuchu)).toBe(true);
    });

    it('_canProvideShan：手牌无闪 + 无龙胆 → false', () => {
        xuchu.handCards = [];
        xuchu.skills = [];
        expect(hujiaSkill._canProvideShan(xuchu)).toBe(false);
    });

    it('_canProvideShan：手牌无闪 + 有龙胆 + 手牌有杀 → true', () => {
        xuchu.handCards = [makeCard({ key: 'sha' })];
        xuchu.skills = ['龙胆'];
        expect(hujiaSkill._canProvideShan(xuchu)).toBe(true);
    });

    it('onAskingForShan：AI 魏势力帮忙出闪 → context.responded=true', async () => {
        const ctx = { player: caocao, sourcePlayer: shuPlayer, card: makeCard({ key: 'sha' }), responded: false };
        await hujiaSkill.onAskingForShan(ctx, caocao);
        expect(ctx.responded).toBe(true);
        expect(ctx.viaSkill).toBe('护驾');
        expect(ctx.helper.id).toBe('wei1');
        expect(ctx.virtualShan).toBeDefined();
    });

    it('onAskingForShan：AI 手牌 > 1 或 hp > 1 → 帮忙出', async () => {
        const ctx = { player: caocao, sourcePlayer: shuPlayer, card: makeCard({ key: 'sha' }), responded: false };
        // xuchu 满血 + 1 张闪 + 1 hp（满足 handCards.length > 1）
        xuchu.hp = 1;
        xuchu.handCards = [makeCard({ key: 'shan' }), makeCard({ key: 'sha' })];  // 2 张手牌 → 满足 "手牌 > 1"
        await hujiaSkill.onAskingForShan(ctx, caocao);
        expect(ctx.responded).toBe(true);
    });

    it('onAskingForShan：已 responded → 不处理', async () => {
        const ctx = { player: caocao, sourcePlayer: shuPlayer, card: makeCard({ key: 'sha' }), responded: true };
        await hujiaSkill.onAskingForShan(ctx, caocao);
        expect(ctx.helper).toBeUndefined();
    });

    it('onAskingForShan：玩家已死亡 → 不处理', async () => {
        const ctx = { player: caocao, sourcePlayer: shuPlayer, card: makeCard({ key: 'sha' }), responded: false };
        caocao.isDead = true;
        await hujiaSkill.onAskingForShan(ctx, caocao);
        expect(ctx.responded).toBe(false);
    });

    it('AI _askHelperForShan：手牌 > 1 + 有闪 → 出', async () => {
        xuchu.handCards = [makeCard({ key: 'shan' }), makeCard({ key: 'sha' })];
        const result = await hujiaSkill._askHelperForShan(xuchu, caocao, {});
        expect(result.playShan).toBe(true);
    });

    it('AI _askHelperForShan：手牌 1 张 + hp 1 → 不出', async () => {
        xuchu.handCards = [makeCard({ key: 'shan' })];
        xuchu.hp = 1;
        const result = await hujiaSkill._askHelperForShan(xuchu, caocao, {});
        expect(result.playShan).toBe(false);
    });
});

// ==================== 6. 流离：active skill + afterTargeted 时点 ====================
describe('流离 - ActiveSkill + afterTargeted', () => {
    let daqiao, attacker, target1, target2, engine, liuliSkill;

    beforeEach(() => {
        daqiao = makePlayer('p1', { heroKey: 'daqiao', skills: ['流离'], handCards: [makeCard({ key: 'sha' })], isAI: true });
        attacker = makePlayer('p2', { heroKey: 'machao', faction: 'shu' });
        target1 = makePlayer('p3', { heroKey: 'zhangfei', faction: 'shu', hp: 3 });
        target2 = makePlayer('p4', { heroKey: 'guanyu', faction: 'shu', hp: 1 });
        engine = makeEngine({
            players: [daqiao, attacker, target1, target2],
            isInAttackRange: (from, to) => from.id === 'p1' && (to.id === 'p3' || to.id === 'p4')
        });
        engine.skillRegistry.attachToPlayer(daqiao, ['liuli']);
        // 修复（2026-07-25）：通过 getPlayerSkill 获取已 attach 的实例
        //   根因：原 `new LiuliSkill(LIULI_META, engine)` 直接 new 的实例未经过 onAttach，
        //         _owner 为 undefined，导致源码第 88 行 isOwnedBy(ctx.target) 检查恒为 false，
        //         所有期望 onAfterTargeted 主流程执行的用例都会失败
        //   修复：复用 attachToPlayer + getPlayerSkill 公共流程，确保 _owner = daqiao
        //   责权：BaseSkill.isOwnedBy 检查依赖 _owner，必须通过 attachToPlayer 才能正确赋值
        liuliSkill = engine.skillRegistry.getPlayerSkill(daqiao, 'liuli');
    });

    it('aiShouldActivate：有攻击范围内目标 + 有可弃牌 → 发动', () => {
        const result = liuliSkill.aiShouldActivate(daqiao, {}, { validTargets: [target1, target2] });
        expect(result.activate).toBe(true);
    });

    it('aiShouldActivate：无牌可弃 → 不发动', () => {
        daqiao.handCards = [];
        daqiao.equipments = { weapon: null, armor: null, horseMinus: null, horsePlus: null };
        const result = liuliSkill.aiShouldActivate(daqiao, {}, { validTargets: [target1, target2] });
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_cards_to_discard');
    });

    it('aiShouldActivate：无可转移目标 → 不发动', () => {
        const result = liuliSkill.aiShouldActivate(daqiao, {}, { validTargets: [] });
        expect(result.activate).toBe(false);
    });

    it('aiShouldActivate：无 hp<=self 的目标 → 不发动', () => {
        daqiao.hp = 1;
        // target1.hp=3, target2.hp=1 → 实际 target2.hp=1 == daqiao.hp=1，**满足** hp<=self
        // 因此改为 hp=0 来测试 "全 hp>self" 的情况
        const strongerTarget = makePlayer('p5', { heroKey: 'zhangfei2', faction: 'shu', hp: 4 });
        const result = liuliSkill.aiShouldActivate(daqiao, {}, { validTargets: [strongerTarget] });
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_weaker_targets');
    });

    it('aiSelectTarget：选 hp 最少的（target2.hp=1）', () => {
        const result = liuliSkill.aiSelectTarget(daqiao, [target1, target2], {}, {});
        expect(result.id).toBe('p4');
    });

    it('aiSelectCard：选第一张（简化）', () => {
        const result = liuliSkill.aiSelectCard(daqiao, daqiao.handCards, {}, {});
        expect(result).toBe(daqiao.handCards[0]);
    });

    it('onAfterTargeted：卡牌非 sha → 不处理', async () => {
        const ctx = { source: attacker, target: daqiao, cardKey: 'guohe', redirected: false };
        await liuliSkill.onAfterTargeted(ctx, daqiao);
        expect(ctx.redirected).toBe(false);
    });

    it('onAfterTargeted：AI 成功转移 → context.newTarget 设置', async () => {
        const ctx = { source: attacker, target: daqiao, cardKey: 'sha', redirected: false };
        await liuliSkill.onAfterTargeted(ctx, daqiao);
        expect(ctx.redirected).toBe(true);
        expect(ctx.newTarget).toBeDefined();
    });

    it('onAfterTargeted：已被流离转移过 → 不再处理（避免递归）', async () => {
        const ctx = { source: attacker, target: daqiao, cardKey: 'sha', redirected: true, newTarget: target1 };
        await liuliSkill.onAfterTargeted(ctx, daqiao);
        // 不应改变 newTarget
        expect(ctx.newTarget).toBe(target1);
    });

    it('onAfterTargeted：自己对自己 → 不处理', async () => {
        const ctx = { source: daqiao, target: daqiao, cardKey: 'sha', redirected: false };
        await liuliSkill.onAfterTargeted(ctx, daqiao);
        expect(ctx.redirected).toBe(false);
    });

    it('_isInAttackRange：复用 engine.isInAttackRange', () => {
        const result = liuliSkill._isInAttackRange(daqiao, target1);
        // engine.isInAttackRange(daqiao, target1) === from.id==='p1' && to.id==='p3' === true
        expect(result).toBe(true);
    });

    it('_isInAttackRange：to 不在范围内 → false', () => {
        const other = makePlayer('p10', { heroKey: 'other', faction: 'shu' });
        const result = liuliSkill._isInAttackRange(daqiao, other);
        // engine.isInAttackRange(daqiao, other) === from.id==='p1' && to.id==='p10' === false
        expect(result).toBe(false);
    });
});

// ==================== 7. 项目级 bug 修复：handleTimingModifyHealAmount ====================
describe('项目级 bug 修复 - handleTimingModifyHealAmount', () => {
    it('GameEngine 应定义 handleTimingModifyHealAmount 函数 + 路由到 SkillRegistry（无 skillMigration 守卫）', async () => {
        const fs = await import('fs');
        const path = await import('path');
        const gePath = path.resolve(__dirname, '../../../src/services/GameEngine.js');
        const src = fs.readFileSync(gePath, 'utf-8');
        // 验证函数已定义（作为阶段1 系统级 handler，空 stub）
        expect(src).toMatch(/handleTimingModifyHealAmount\s*\(\s*context\s*\)/);
        // 架构统一（2026-07-25）：原 handleTimingModifyHealAmount 内部的
        //   dispatchTiming('modifyHealAmount') 调用已移除
        //   现由 HealSystem.js 中 triggerTimingSync('modifyHealAmount', ...) 调用，
        //   阶段2 自动按座次遍历玩家调用 dispatchTimingSync
        const healPath = path.resolve(__dirname, '../../../src/services/HealSystem.js');
        const healSrc = fs.readFileSync(healPath, 'utf-8');
        expect(healSrc).toMatch(/triggerTimingSync\(['"]modifyHealAmount['"]/);
    });

    it('executeTao 应委托给 healSystem.executeTao（source 通过 healAsync 透传）', async () => {
        const fs = await import('fs');
        const path = await import('path');
        const gePath = path.resolve(__dirname, '../../../src/services/GameEngine.js');
        const src = fs.readFileSync(gePath, 'utf-8');
        // 第 31 批 P31a（2026-06-15）：executeTao 已统一委托给 HealSystem.executeTao
        // source 字段由 healSystem.executeTao → healAsync 内部透传到 modifyHealAmount context
        // B1 修复（2026-07-XX）：executeTao 签名扩展为 (player, target, options = {})，
        //   透传 isDying/skill 等选项到 healAsync（急救/酒诗等濒死场景需要）
        const executeTaoMatch = src.match(/executeTao\(player, target(?:,\s*options\s*=\s*\{\})?\)\s*\{[\s\S]{0,300}/);
        expect(executeTaoMatch).toBeTruthy();
        expect(executeTaoMatch[0]).toMatch(/healSystem\.executeTao/);
    });
});

// ==================== 8. 死代码 / 迁移守卫集成测试 ====================
describe('死代码 stub - 迁移守卫', () => {
    it('JiuyuanSkill 应在 SkillRegistry 中注册', () => {
        const e = makeEngine({});
        const p = makePlayer('p', { skills: ['救援'] });
        e.skillRegistry.attachToPlayer(p, ['jiuyuan']);
        expect(e.skillRegistry.hasPlayerSkill(p, 'jiuyuan')).toBe(true);
    });

    it('QicaiSkill 应在 SkillRegistry 中注册', () => {
        const e = makeEngine({});
        const p = makePlayer('p', { skills: ['奇才'] });
        e.skillRegistry.attachToPlayer(p, ['qicai']);
        expect(e.skillRegistry.hasPlayerSkill(p, 'qicai')).toBe(true);
    });

    it('QianxunSkill 应在 SkillRegistry 中注册', () => {
        const e = makeEngine({});
        const p = makePlayer('p', { skills: ['谦逊'] });
        e.skillRegistry.attachToPlayer(p, ['qianxun']);
        expect(e.skillRegistry.hasPlayerSkill(p, 'qianxun')).toBe(true);
    });

    it('HujiaSkill 应在 SkillRegistry 中注册', () => {
        const e = makeEngine({});
        const p = makePlayer('p', { skills: ['护驾'] });
        e.skillRegistry.attachToPlayer(p, ['hujia']);
        expect(e.skillRegistry.hasPlayerSkill(p, 'hujia')).toBe(true);
    });

    it('LiuliSkill 应在 SkillRegistry 中注册', () => {
        const e = makeEngine({});
        const p = makePlayer('p', { skills: ['流离'] });
        e.skillRegistry.attachToPlayer(p, ['liuli']);
        expect(e.skillRegistry.hasPlayerSkill(p, 'liuli')).toBe(true);
    });
});
