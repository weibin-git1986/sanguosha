/**
 * AIDecisionIntegration.test.js
 *
 * AI 智能决策框架集成测试（S10）：
 * 验证 ActionDecisionEngine (L3) 与真实技能实例 (L2) 的端到端集成：
 * 1. 乱武 customEvaluate + 风险阈值过滤（riskLevel=4，阈值 5.0）
 * 2. 乱击 customEvaluate + 低风险无阈值（riskLevel=1）
 * 3. 连环 aiSelectTarget 阵营判定（竖置敌人优先）
 * 4. 流离 aiSelectTarget 阵营判定（非队友优先）
 * 5. 增益/减益技能阵营过滤（增益→己方，减益→敌方）
 *
 * 与 S9 单元测试的区别：
 *   S9 用 mock skillInstances 测试 ActionDecisionEngine 的调度逻辑
 *   S10 用真实 SkillRegistry + 真实技能类测试端到端行为
 *
 * 设计依据：.trae/documents/AI智能决策框架设计方案.md v4
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ActionDecisionEngine } from '../../../src/services/ActionDecisionEngine.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { LianhuanSkill, LIANHUAN_META } from '../../../src/skills/skills/LianhuanSkill.js';
import { LiuliSkill, LIULI_META } from '../../../src/skills/skills/LiuliSkill.js';
import { LuanwuSkill, LUANWU_META } from '../../../src/skills/skills/LuanwuSkill.js';
import { LuanjiSkill, LUANJI_META } from '../../../src/skills/skills/LuanjiSkill.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: true,
        isDead: opts.isDead || false,
        hp: opts.hp ?? 4,
        maxHp: opts.maxHp ?? opts.hp ?? 4,
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        faction: opts.faction || 'wei',
        role: opts.role || 'loyalist',
        team: opts.team || opts.faction || 'wei',
        chained: opts.chained ?? false,
        skills: opts.skills || [],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) {
            return this.skills?.includes(skillId) || this.skillInstances?.has(skillId);
        }
    };
}

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        toJSON: () => ({ key: opts.key || 'sha', name: opts.name || '杀', id: opts.id, suit: opts.suit, rank: opts.rank }),
        ...opts
    };
}

/**
 * 构造带真实 SkillRegistry 的 engine
 */
function makeEngineWithRegistry(players, skillClasses = []) {
    const e = {
        players,
        gameState: { phase: 'play' },
        hasUsedSkillThisTurn: () => false,
        shaCount: new Map(),
        getShaLimit: () => 1,
        checkSkillLimit: () => ({ allowed: true }),
        log: vi.fn(),
        emit: vi.fn(),
        getPlayerLogName: (p) => p.name || p.id,
        getCurrentPlayer: () => e.players[0],
        isAlly: (p1, p2) => p1.faction === p2.faction,
        isEnemy: (p1, p2) => p1.faction !== p2.faction,
    };
    // aiBrain（阵营判定）
    e.aiBrain = {
        isEnemy: (p1, p2) => p1.faction !== p2.faction,
        isAlly: (p1, p2) => p1.id === p2.id || p1.faction === p2.faction,
        isNeutral: () => false,
        getAllies: (p) => e.players.filter(x => !x.isDead && x.faction === p.faction),
        getEnemies: (p) => e.players.filter(x => !x.isDead && x.faction !== p.faction)
    };
    // 真实 SkillRegistry
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        for (const [meta, cls] of skillClasses) {
            registry.registerSkillClass(meta, cls);
        }
    });
    return e;
}

// ==================== 1. 乱武 customEvaluate 集成 ====================
describe('AI 决策集成 - 乱武 customEvaluate + 风险阈值', () => {
    it('3 敌人(1人1牌/2人空手) → 净收益 5.78 > 0 → 入选', async () => {
        const player = makePlayer('p1', { faction: 'wei', skills: ['乱武'] });
        // 3 敌人：1 人有 1 张手牌（可能是杀），2 人空手
        // 遵循"AI 手牌不可见"原则：AI 只知道手牌数量，不知道具体是什么牌
        const enemy1 = makePlayer('e1', { faction: 'shu', hp: 4, handCards: [makeCard({ key: 'sha' })] });
        const enemy2 = makePlayer('e2', { faction: 'shu', hp: 4, handCards: [] });
        const enemy3 = makePlayer('e3', { faction: 'shu', hp: 4, handCards: [] });
        const engine = makeEngineWithRegistry([player, enemy1, enemy2, enemy3], [
            [LUANWU_META, LuanwuSkill]
        ]);
        engine.skillRegistry.attachToPlayer(player, ['luanwu']);

        const decider = new ActionDecisionEngine(engine);
        const result = await decider.selectBestSkill(player, {});

        expect(result).not.toBeNull();
        expect(result.action).toBe('useSkill');
        expect(result.skillId).toBe('luanwu');
        // 概率估算：enemy1(1牌) P=0.22 → loss=0.22*1.0+0.78*2.0=1.78
        //          enemy2(0牌) P=0    → loss=2.0
        //          enemy3(0牌) P=0    → loss=2.0
        // 净收益 = 1.78 + 2.0 + 2.0 = 5.78
        expect(result.weight).toBeCloseTo(5.78, 5);
    });

    it('3 友军(1人1牌/2人空手) → 净收益为负 → 被过滤', async () => {
        const player = makePlayer('p1', { faction: 'wei', skills: ['乱武'] });
        // 3 友军（同阵营）：1 人 1 牌，2 人空手
        const ally1 = makePlayer('a1', { faction: 'wei', hp: 4, handCards: [makeCard({ key: 'sha' })] });
        const ally2 = makePlayer('a2', { faction: 'wei', hp: 4, handCards: [] });
        const ally3 = makePlayer('a3', { faction: 'wei', hp: 4, handCards: [] });
        const engine = makeEngineWithRegistry([player, ally1, ally2, ally3], [
            [LUANWU_META, LuanwuSkill]
        ]);
        engine.skillRegistry.attachToPlayer(player, ['luanwu']);

        const decider = new ActionDecisionEngine(engine);
        const result = await decider.selectBestSkill(player, {});

        // 净收益：友军损失为负 → customEvaluate 返回 0（≤0）→ 不入选
        expect(result).toBeNull();
    });

    it('2 敌人空手 + 1 友军1牌 → 净收益 2.22 > 0 → 入选', async () => {
        const player = makePlayer('p1', { faction: 'wei', skills: ['乱武'] });
        const enemy1 = makePlayer('e1', { faction: 'shu', hp: 4, handCards: [] });
        const enemy2 = makePlayer('e2', { faction: 'shu', hp: 4, handCards: [] });
        const ally1 = makePlayer('a1', { faction: 'wei', hp: 4, handCards: [makeCard({ key: 'sha' })] });
        const engine = makeEngineWithRegistry([player, enemy1, enemy2, ally1], [
            [LUANWU_META, LuanwuSkill]
        ]);
        engine.skillRegistry.attachToPlayer(player, ['luanwu']);

        const decider = new ActionDecisionEngine(engine);
        const result = await decider.selectBestSkill(player, {});

        // 概率估算：enemy1(0牌) loss=2.0, enemy2(0牌) loss=2.0, ally1(1牌) loss=1.78
        // 净收益 = 2.0 + 2.0 - 1.78 = 2.22
        expect(result).not.toBeNull();
        expect(result.skillId).toBe('luanwu');
        expect(result.weight).toBeCloseTo(2.22, 5);
    });
});

// ==================== 2. 乱击 customEvaluate 集成 ====================
describe('AI 决策集成 - 乱击 customEvaluate（低风险无阈值）', () => {
    it('3 敌人(1人1牌/2人空手) + 2同花色杀牌 → 净收益 4.45 > 0 → 入选', async () => {
        const player = makePlayer('p1', {
            faction: 'wei',
            skills: ['乱击'],
            handCards: [
                makeCard({ key: 'sha', suit: 'heart', id: 'c1' }),
                makeCard({ key: 'sha', suit: 'heart', id: 'c2' })
            ]
        });
        // 3 敌人：1 人有 1 张手牌（可能是闪），2 人空手
        // 遵循"AI 手牌不可见"原则：AI 只知道手牌数量，不知道具体是什么牌
        const enemy1 = makePlayer('e1', { faction: 'shu', hp: 4, handCards: [makeCard({ key: 'shan' })] });
        const enemy2 = makePlayer('e2', { faction: 'shu', hp: 4, handCards: [] });
        const enemy3 = makePlayer('e3', { faction: 'shu', hp: 4, handCards: [] });
        const engine = makeEngineWithRegistry([player, enemy1, enemy2, enemy3], [
            [LUANJI_META, LuanjiSkill]
        ]);
        engine.skillRegistry.attachToPlayer(player, ['luanji']);

        const decider = new ActionDecisionEngine(engine);
        const result = await decider.selectBestSkill(player, {});

        expect(result).not.toBeNull();
        expect(result.skillId).toBe('luanji');
        // P1-6 修复（2026-07-22）：消耗成本改为实际 keepFit（杀 keepFit=0.7×2=1.4），非固定 2.0
        // 概率估算：enemy1(1牌) P=0.15 → loss=0.15*1.0+0.85*2.0=1.85
        //          enemy2(0牌) P=0    → loss=2.0
        //          enemy3(0牌) P=0    → loss=2.0
        // 净收益 = -1.4(自身消耗2张杀 keepFit=0.7+0.7) + 1.85 + 2.0 + 2.0 = 4.45
        expect(result.weight).toBeCloseTo(4.45, 5);
    });

    it('2 敌人1牌 + 1 友军空手 + 2张低价值杀牌 → 净收益 0.3 > 0 → 入选', async () => {
        const player = makePlayer('p1', {
            faction: 'wei',
            skills: ['乱击'],
            handCards: [
                makeCard({ key: 'sha', suit: 'heart', id: 'c1' }),
                makeCard({ key: 'sha', suit: 'heart', id: 'c2' })
            ]
        });
        const enemy1 = makePlayer('e1', { faction: 'shu', hp: 4, handCards: [makeCard({ key: 'shan' })] });
        const enemy2 = makePlayer('e2', { faction: 'shu', hp: 4, handCards: [makeCard({ key: 'shan' })] });
        const ally1 = makePlayer('a1', { faction: 'wei', hp: 4, handCards: [] });
        const engine = makeEngineWithRegistry([player, enemy1, enemy2, ally1], [
            [LUANJI_META, LuanjiSkill]
        ]);
        engine.skillRegistry.attachToPlayer(player, ['luanji']);

        const decider = new ActionDecisionEngine(engine);
        const result = await decider.selectBestSkill(player, {});

        // P1-6 修复（2026-07-22）：消耗2张杀（keepFit=0.7+0.7=1.4）比旧固定2.0便宜
        // 概率估算：-1.4(自身消耗) + 2*1.85(敌人1牌估算) - 2.0(友军空手失血) = 0.3 → 正收益 → 入选
        // 旧固定成本2.0时净收益=-0.3会被过滤，改为实际keepFit后低价值杀牌消耗成本更低
        expect(result).not.toBeNull();
        expect(result.skillId).toBe('luanji');
        expect(result.weight).toBeCloseTo(0.3, 5);
    });
});

// ==================== 3. 连环 aiSelectTarget 集成 ====================
describe('AI 决策集成 - 连环 aiSelectTarget 阵营判定', () => {
    it('优先竖置敌人（chained=false）', () => {
        const player = makePlayer('p1', { faction: 'wei', skills: ['连环'] });
        const verticalEnemy = makePlayer('e1', { faction: 'shu', chained: false, hp: 4 });
        const chainedAlly = makePlayer('a1', { faction: 'wei', chained: true, hp: 4 });
        const engine = makeEngineWithRegistry([player, verticalEnemy, chainedAlly], [
            [LIANHUAN_META, LianhuanSkill]
        ]);
        engine.skillRegistry.attachToPlayer(player, ['lianhuan']);
        const skill = engine.skillRegistry.getPlayerSkill(player, 'lianhuan');

        const candidates = engine.players.filter(p => !p.isDead);
        const target = skill.aiSelectTarget(player, candidates, {}, engine.gameState);

        expect(target).not.toBeNull();
        expect(target.id).toBe('e1');  // 竖置敌人
    });

    it('无竖置敌人 + 自己横置 → 解除自己横置', () => {
        const player = makePlayer('p1', { faction: 'wei', chained: true, skills: ['连环'] });
        const chainedAlly = makePlayer('a1', { faction: 'wei', chained: true, hp: 4 });
        const engine = makeEngineWithRegistry([player, chainedAlly], [
            [LIANHUAN_META, LianhuanSkill]
        ]);
        engine.skillRegistry.attachToPlayer(player, ['lianhuan']);
        const skill = engine.skillRegistry.getPlayerSkill(player, 'lianhuan');

        const candidates = engine.players.filter(p => !p.isDead);
        const target = skill.aiSelectTarget(player, candidates, {}, engine.gameState);

        expect(target).not.toBeNull();
        expect(target.id).toBe('p1');  // 自己（解除横置）
    });

    it('无竖置敌人 + 无横置队友 → 返回 null', () => {
        const player = makePlayer('p1', { faction: 'wei', chained: false, skills: ['连环'] });
        const chainedAlly = makePlayer('a1', { faction: 'wei', chained: false, hp: 4 });
        const engine = makeEngineWithRegistry([player, chainedAlly], [
            [LIANHUAN_META, LianhuanSkill]
        ]);
        engine.skillRegistry.attachToPlayer(player, ['lianhuan']);
        const skill = engine.skillRegistry.getPlayerSkill(player, 'lianhuan');

        const candidates = engine.players.filter(p => !p.isDead);
        const target = skill.aiSelectTarget(player, candidates, {}, engine.gameState);

        expect(target).toBeNull();
    });
});

// ==================== 4. 流离 aiSelectTarget 集成 ====================
describe('AI 决策集成 - 流离 aiSelectTarget 阵营判定', () => {
    it('优先非队友（敌人）中 hp 最低的', () => {
        const player = makePlayer('p1', { faction: 'wei', skills: ['流离'] });
        const enemy1 = makePlayer('e1', { faction: 'shu', hp: 4 });
        const enemy2 = makePlayer('e2', { faction: 'shu', hp: 2 });
        const ally = makePlayer('a1', { faction: 'wei', hp: 1 });
        const engine = makeEngineWithRegistry([player, enemy1, enemy2, ally], [
            [LIULI_META, LiuliSkill]
        ]);
        engine.skillRegistry.attachToPlayer(player, ['liuli']);
        const skill = engine.skillRegistry.getPlayerSkill(player, 'liuli');

        const candidates = [enemy1, enemy2, ally];
        const target = skill.aiSelectTarget(player, candidates, {}, {});

        expect(target).not.toBeNull();
        expect(target.id).toBe('e2');  // 敌人中 hp 最低
    });

    it('无敌人 → 次选队友中 hp 最高的', () => {
        const player = makePlayer('p1', { faction: 'wei', skills: ['流离'] });
        const ally1 = makePlayer('a1', { faction: 'wei', hp: 2 });
        const ally2 = makePlayer('a2', { faction: 'wei', hp: 4 });
        const engine = makeEngineWithRegistry([player, ally1, ally2], [
            [LIULI_META, LiuliSkill]
        ]);
        engine.skillRegistry.attachToPlayer(player, ['liuli']);
        const skill = engine.skillRegistry.getPlayerSkill(player, 'liuli');

        const candidates = [ally1, ally2];
        const target = skill.aiSelectTarget(player, candidates, {}, {});

        expect(target).not.toBeNull();
        expect(target.id).toBe('a2');  // 队友中 hp 最高
    });
});

// ==================== 5. 阵营过滤集成（ActionDecisionEngine 端到端）====================
describe('AI 决策集成 - 增益/减益阵营过滤（端到端）', () => {
    it('增益技能（buff_hp）目标筛选 → 只选己方', async () => {
        // 用 customEvaluate 返回固定权重，验证目标筛选只选己方
        const player = makePlayer('p1', { faction: 'wei' });
        const ally = makePlayer('a1', { faction: 'wei', hp: 2 });
        const enemy = makePlayer('e1', { faction: 'shu', hp: 2 });
        const engine = makeEngineWithRegistry([player, ally, enemy], []);
        // 手动注册一个 mock 增益技能
        engine.skillRegistry.registerSkillClass({
            id: 'test_heal', name: '测试治疗', effectCategory: 'buff_hp',
            riskLevel: 1, priority: 3, targetType: 'other', triggers: ['onActivateSkill']
        });
        engine.skillRegistry.attachToPlayer(player, ['test_heal']);
        // 覆盖 aiShouldActivate + customEvaluate
        const skillInstance = engine.skillRegistry.getPlayerSkill(player, 'test_heal');
        skillInstance.aiShouldActivate = () => ({ activate: true });
        skillInstance.customEvaluate = () => 5.0;
        let capturedCandidates;
        skillInstance.aiSelectTarget = (p, candidates) => {
            capturedCandidates = candidates;
            return candidates[0];
        };

        const decider = new ActionDecisionEngine(engine);
        await decider.selectBestSkill(player, {});

        expect(capturedCandidates).toContain(ally);
        expect(capturedCandidates).not.toContain(enemy);
    });

    it('减益技能（debuff_hp）目标筛选 → 只选敌人', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const ally = makePlayer('a1', { faction: 'wei' });
        const enemy = makePlayer('e1', { faction: 'shu' });
        const engine = makeEngineWithRegistry([player, ally, enemy], []);
        engine.skillRegistry.registerSkillClass({
            id: 'test_damage', name: '测试伤害', effectCategory: 'debuff_hp',
            riskLevel: 1, priority: 3, targetType: 'other', triggers: ['onActivateSkill']
        });
        engine.skillRegistry.attachToPlayer(player, ['test_damage']);
        const skillInstance = engine.skillRegistry.getPlayerSkill(player, 'test_damage');
        skillInstance.aiShouldActivate = () => ({ activate: true });
        skillInstance.customEvaluate = () => 5.0;
        let capturedCandidates;
        skillInstance.aiSelectTarget = (p, candidates) => {
            capturedCandidates = candidates;
            return candidates[0];
        };

        const decider = new ActionDecisionEngine(engine);
        await decider.selectBestSkill(player, {});

        expect(capturedCandidates).toContain(enemy);
        expect(capturedCandidates).not.toContain(player);
        expect(capturedCandidates).not.toContain(ally);
    });
});

// ==================== 6. customEvaluate 返回值与风险阈值协调 ====================
describe('AI 决策集成 - customEvaluate 与风险阈值协调', () => {
    it('乱武 customEvaluate：2 敌人空手 + 1 敌人1牌 → 净收益 5.78 → 入选', async () => {
        const player = makePlayer('p1', { faction: 'wei', skills: ['乱武'] });
        // 概率估算：2 敌人空手(loss=2.0 each) + 1 敌人 1 牌(P=0.22, loss=1.78)
        // 净收益 = 2.0 + 2.0 + 1.78 = 5.78
        const enemy1 = makePlayer('e1', { faction: 'shu', hp: 4, handCards: [] });
        const enemy2 = makePlayer('e2', { faction: 'shu', hp: 4, handCards: [] });
        const enemy3 = makePlayer('e3', { faction: 'shu', hp: 4, handCards: [makeCard({ key: 'sha' })] });
        const engine = makeEngineWithRegistry([player, enemy1, enemy2, enemy3], [
            [LUANWU_META, LuanwuSkill]
        ]);
        engine.skillRegistry.attachToPlayer(player, ['luanwu']);

        const decider = new ActionDecisionEngine(engine);
        const result = await decider.selectBestSkill(player, {});

        // customEvaluate 返回 >0 即入选（风险阈值对 customEvaluate 不生效）
        expect(result).not.toBeNull();
        expect(result.weight).toBeCloseTo(5.78, 5);
    });

    it('乱武 customEvaluate：2 敌人空手 → 净收益 4.0 → 入选', async () => {
        const player = makePlayer('p1', { faction: 'wei', skills: ['乱武'] });
        // 2 敌人空手：loss 各 2.0，净收益 = 4.0
        const enemy1 = makePlayer('e1', { faction: 'shu', hp: 4, handCards: [] });
        const enemy2 = makePlayer('e2', { faction: 'shu', hp: 4, handCards: [] });
        const engine = makeEngineWithRegistry([player, enemy1, enemy2], [
            [LUANWU_META, LuanwuSkill]
        ]);
        engine.skillRegistry.attachToPlayer(player, ['luanwu']);

        const decider = new ActionDecisionEngine(engine);
        const result = await decider.selectBestSkill(player, {});

        // customEvaluate 返回 4.0 > 0 → 入选
        expect(result).not.toBeNull();
        expect(result.weight).toBe(4.0);
    });
});

// ==================== 7. 帷幕过滤：AI 选目标时排除被锁定技保护的目标 ====================
describe('AI 决策集成 - 帷幕过滤（canBeTargetedByCard 基础设施）', () => {
    /**
     * 验证场景：AI 玩家持有黑色锦囊（如黑色顺手牵羊），目标池中有贾诩（帷幕）
     * 期望：AI 不会选贾诩作为目标，避免被服务端 beforeTargeted 时点拒绝
     *
     * 测试两条路径：
     *   a. ActionDecisionEngine._selectBestCardTarget（智能决策路径，已有过滤）
     *   b. AIBrain._canBeTargetedByCard + findBest*Target（硬编码回退路径，本次修复新增）
     */
    it('黑色顺手牵羊 → 帷幕贾诩被过滤（AIBrain 硬编码回退路径）', async () => {
        const { AIBrain } = await import('../../../src/services/AIBrain.js');
        const { WeimuSkill, WEIMU_META } = await import('../../../src/skills/skills/WeimuSkill.js');

        // AI 玩家（魏）持有黑色顺手牵羊（type: trick 是锦囊，suit: spade 是黑色）
        const player = makePlayer('p1', {
            faction: 'wei',
            handCards: [makeCard({ key: 'shunshou', name: '顺手牵羊', type: 'trick', suit: 'spade', id: 'ss1' })]
        });
        // 敌人贾诩（群）有帷幕 + 有手牌（满足顺手牵羊目标条件）
        const jiaxu = makePlayer('jiaxu', {
            name: '贾诩',
            faction: 'shu',
            skills: ['帷幕'],
            handCards: [makeCard({ key: 'sha' })],
            equipments: { weapon: null, armor: null, horseMinus: null, horsePlus: null }
        });
        // 另一敌人无帷幕 + 有手牌
        const enemy2 = makePlayer('e2', {
            faction: 'shu',
            handCards: [makeCard({ key: 'sha' })]
        });

        const engine = makeEngineWithRegistry([player, jiaxu, enemy2], [
            [WEIMU_META, WeimuSkill]
        ]);
        engine.skillRegistry.attachToPlayer(jiaxu, ['weimu']);
        engine.calculateDistance = () => 1;  // 都在距离内
        engine.shaCount = new Map();

        const aiBrain = new AIBrain(engine);

        // 黑色顺手牵羊 → findBestShunshouTarget 应跳过帷幕贾诩
        const blackCard = player.handCards[0];
        const target = aiBrain.findBestShunshouTarget(player, blackCard);

        expect(target).not.toBeNull();
        expect(target.id).not.toBe('jiaxu');  // 关键：不选贾诩
        expect(target.id).toBe('e2');        // 选另一个敌人
    });

    it('红色顺手牵羊 → 帷幕不生效，贾诩可选（验证过滤条件正确）', async () => {
        const { AIBrain } = await import('../../../src/services/AIBrain.js');
        const { WeimuSkill, WEIMU_META } = await import('../../../src/skills/skills/WeimuSkill.js');

        const player = makePlayer('p1', {
            faction: 'wei',
            handCards: [makeCard({ key: 'shunshou', name: '顺手牵羊', type: 'trick', suit: 'heart', id: 'ss2' })]
        });
        const jiaxu = makePlayer('jiaxu', {
            name: '贾诩',
            faction: 'shu',
            skills: ['帷幕'],
            handCards: [makeCard({ key: 'sha' })]
        });
        const enemy2 = makePlayer('e2', {
            faction: 'shu',
            handCards: [makeCard({ key: 'sha' })]
        });

        const engine = makeEngineWithRegistry([player, jiaxu, enemy2], [
            [WEIMU_META, WeimuSkill]
        ]);
        engine.skillRegistry.attachToPlayer(jiaxu, ['weimu']);
        engine.calculateDistance = () => 1;

        const aiBrain = new AIBrain(engine);
        const redCard = player.handCards[0];
        const target = aiBrain.findBestShunshouTarget(player, redCard);

        // 红色锦囊：帷幕不生效，贾诩可选（按价值排序后可能选贾诩或 enemy2）
        expect(target).not.toBeNull();
        // 贾诩未被过滤掉（关键：红色不被帷幕拦截）
        expect(aiBrain._canBeTargetedByCard(player, jiaxu, redCard)).toBe(true);
    });

    it('_canBeTargetedByCard 无 card 参数时不拦截（兼容旧调用）', async () => {
        const { AIBrain } = await import('../../../src/services/AIBrain.js');
        const { WeimuSkill, WEIMU_META } = await import('../../../src/skills/skills/WeimuSkill.js');

        const player = makePlayer('p1', { faction: 'wei' });
        const jiaxu = makePlayer('jiaxu', { faction: 'shu', skills: ['帷幕'] });

        const engine = makeEngineWithRegistry([player, jiaxu], [
            [WEIMU_META, WeimuSkill]
        ]);
        engine.skillRegistry.attachToPlayer(jiaxu, ['weimu']);

        const aiBrain = new AIBrain(engine);
        // 无 card 参数 → 保守返回 true（不拦截）
        expect(aiBrain._canBeTargetedByCard(player, jiaxu, null)).toBe(true);
    });
});
