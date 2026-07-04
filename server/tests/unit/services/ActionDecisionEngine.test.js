/**
 * ActionDecisionEngine.test.js
 *
 * 验证 AI 智能决策框架 Layer 3 - 决策引擎的核心逻辑：
 * 1. selectBestCard - 卡牌候选收集 + 权重排序
 * 2. selectBestSkill - 技能候选收集 + customEvaluate 优先 + 风险阈值过滤
 * 3. selectBestAction - 统一卡牌+技能选最优
 * 4. 风险阈值过滤（按 riskLevel 分层）
 * 5. 目标选择（aiSelectTarget 优先 / 默认兜底 / 增益减益筛选）
 *
 * 设计依据：.trae/documents/AI智能决策框架设计方案.md v4
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ActionDecisionEngine } from '../../../src/services/ActionDecisionEngine.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isDead: opts.isDead || false,
        hp: opts.hp ?? 4,
        maxHp: opts.maxHp ?? opts.hp ?? 4,
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        faction: opts.faction || 'wei',
        role: opts.role || 'loyalist',
        chained: opts.chained ?? false,
        ...opts
    };
}

function makeCard(opts = {}) {
    // 卡牌目标元数据查找表（测试 fixture，镜像 CARD_TEMPLATES 的 needTarget 字段）
    const CARD_NEED_TARGET = {
        sha: true, huosha: true, leisha: true, bing_sha: true,
        tao: false, jiu: false, wuzhong: false,
        taoyuan: false, wugu: false, nanman: false, wanjian: false,
        shandian: false, shan: false, wuxie: false,
        guohe: true, shunshou: true, juedou: true,
        tiesuo: true, jiedao: true, huogong: true,
        lebusishu: true, bingliang: true,
    };
    const key = opts.key || 'sha';
    return {
        key,
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        type: opts.type || 'basic',
        usageType: opts.usageType || 'target',
        needTarget: opts.needTarget ?? CARD_NEED_TARGET[key] ?? true,
        ...opts
    };
}

/**
 * 构造带 mock skillRegistry 的 engine
 * opts:
 *   - players: Player[]
 *   - activeSkills: [{ id, ... }]
 *   - skillInstances: { skillId: { customEvaluate, getEffects, aiSelectTarget } }
 *   - aiShouldActivate: (skillId) => { activate, context? }
 *   - canUseSkill: boolean
 */
function makeEngine(opts = {}) {
    const players = opts.players || [];
    const e = {
        players,
        gameState: opts.gameState || {},
        aiBrain: {
            isEnemy: (p1, p2) => p1.faction !== p2.faction,
            getAllies: (p) => e.players.filter(x => !x.isDead && x.faction === p.faction),
            getEnemies: (p) => e.players.filter(x => !x.isDead && x.faction !== p.faction)
        },
        hasUsedSkillThisTurn: () => false,
        shaCount: new Map(),
        getShaLimit: () => 1,
        // 合法性验证基础设施：mock 版本（不模拟距离/技能过滤，返回所有非死亡非自己玩家）
        getValidTargets: (playerId, cardKey, card) => {
            return e.players
                .filter(p => !p.isDead && p.id !== playerId)
                .map(p => ({ id: p.id, name: p.name, distance: 1 }));
        },
        skillRegistry: {
            _metaCache: new Map(),
            getActiveSkills: () => opts.activeSkills || [],
            aiShouldActivate: async (player, skillId) => {
                if (opts.aiShouldActivate) return opts.aiShouldActivate(skillId);
                return { activate: true };
            },
            getPlayerSkill: (player, skillId) => opts.skillInstances?.[skillId] || null,
            canUseSkill: () => opts.canUseSkill !== false,
            // 合法性验证基础设施：mock 版本（不模拟技能过滤，全部放行）
            canBeTargetedByCard: () => true
        }
    };
    // 注册 meta
    if (opts.metas) {
        for (const m of opts.metas) e.skillRegistry._metaCache.set(m.id, m);
    }
    return e;
}

// ==================== 1. selectBestCard ====================
describe('ActionDecisionEngine - selectBestCard', () => {
    it('手牌有 sha + 敌人 → 选 sha 攻击敌人', async () => {
        const player = makePlayer('p1', { faction: 'wei', handCards: [makeCard({ key: 'sha', id: 'c1' })] });
        const enemy = makePlayer('p2', { faction: 'shu', hp: 4 });
        const engine = makeEngine({ players: [player, enemy] });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestCard(player, {});
        expect(result).not.toBeNull();
        expect(result.action).toBe('useCard');
        expect(result.cardId).toBe('c1');
        expect(result.targetIds).toContain('p2');
    });

    it('sha 给低血敌人权重更高', async () => {
        const player = makePlayer('p1', { faction: 'wei', handCards: [makeCard({ key: 'sha', id: 'c1' })] });
        const lowHpEnemy = makePlayer('p2', { faction: 'shu', hp: 2 });
        const fullHpEnemy = makePlayer('p3', { faction: 'shu', hp: 4 });
        const engine = makeEngine({ players: [player, lowHpEnemy, fullHpEnemy] });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestCard(player, {});
        expect(result.targetIds).toContain('p2');  // 选低血敌人
    });

    it('无手牌 → 返回 null', async () => {
        const player = makePlayer('p1', { handCards: [] });
        const engine = makeEngine({ players: [player] });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestCard(player, {});
        expect(result).toBeNull();
    });

    it('tao 无目标（自己满血）→ 仍可选（self 类不筛选）', async () => {
        const player = makePlayer('p1', { hp: 4, maxHp: 4, handCards: [makeCard({ key: 'tao', id: 'c1' })] });
        const engine = makeEngine({ players: [player] });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestCard(player, {});
        expect(result).not.toBeNull();
        expect(result.cardId).toBe('c1');
    });

    it('杀次数已达上限 → 跳过 sha', async () => {
        const player = makePlayer('p1', { faction: 'wei', handCards: [makeCard({ key: 'sha', id: 'c1' })] });
        const enemy = makePlayer('p2', { faction: 'shu' });
        const engine = makeEngine({ players: [player, enemy] });
        engine.shaCount.set('p1', 1);  // 已用1次
        engine.getShaLimit = () => 1;
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestCard(player, {});
        expect(result).toBeNull();
    });
});

// ==================== 2. selectBestSkill ====================
describe('ActionDecisionEngine - selectBestSkill', () => {
    it('customEvaluate 返回高权重 → 直接用作权重', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy = makePlayer('p2', { faction: 'shu' });
        const engine = makeEngine({
            players: [player, enemy],
            activeSkills: [{ id: 'luanwu' }],
            skillInstances: {
                luanwu: {
                    customEvaluate: () => 8.5  // 高权重
                }
            },
            metas: [{ id: 'luanwu', name: '乱武', riskLevel: 4, priority: 3 }]
        });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestSkill(player, {});
        expect(result).not.toBeNull();
        expect(result.action).toBe('useSkill');
        expect(result.skillId).toBe('luanwu');
        expect(result.weight).toBe(8.5);
    });

    it('customEvaluate 返回 null → 用 getEffects + calculator 计算', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy = makePlayer('p2', { faction: 'shu' });
        const engine = makeEngine({
            players: [player, enemy],
            activeSkills: [{ id: 'rende' }],
            skillInstances: {
                rende: {
                    customEvaluate: () => null,
                    getEffects: () => [{ type: 'draw', amount: 2, target: player }]
                }
            },
            metas: [{ id: 'rende', name: '仁德', effectCategory: 'buff_card', riskLevel: 1, priority: 3 }]
        });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestSkill(player, {});
        expect(result).not.toBeNull();
        expect(result.skillId).toBe('rende');
        // baseValue(2.0) + effects(2*1.0*1.0=2.0) = 4.0
        expect(result.weight).toBe(4.0);
    });

    it('riskLevel=4 + 权重 3.0 > 阈值 1.5 → 入选（新阈值设计：只要有正收益就触发）', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy = makePlayer('p2', { faction: 'shu' });
        const engine = makeEngine({
            players: [player, enemy],
            activeSkills: [{ id: 'risky_skill' }],
            skillInstances: {
                risky_skill: {
                    customEvaluate: () => 3.0  // 3.0 > 1.5 阈值，入选
                }
            },
            metas: [{ id: 'risky_skill', name: '高风险', riskLevel: 4, priority: 3 }]
        });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestSkill(player, {});
        expect(result).not.toBeNull();
        expect(result.weight).toBe(3.0);
    });

    it('riskLevel=1 无阈值 → 低权重也可用', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy = makePlayer('p2', { faction: 'shu' });
        const engine = makeEngine({
            players: [player, enemy],
            activeSkills: [{ id: 'safe_skill' }],
            skillInstances: {
                safe_skill: {
                    customEvaluate: () => 0.5  // 很低但无阈值
                }
            },
            metas: [{ id: 'safe_skill', name: '低风险', riskLevel: 1, priority: 3 }]
        });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestSkill(player, {});
        expect(result).not.toBeNull();
        expect(result.weight).toBe(0.5);
    });

    it('aiShouldActivate 返回 false → 不加入候选', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const engine = makeEngine({
            players: [player],
            activeSkills: [{ id: 'rende' }],
            aiShouldActivate: () => ({ activate: false, reason: 'no_cards' }),
            skillInstances: { rende: { customEvaluate: () => 5.0 } },
            metas: [{ id: 'rende', riskLevel: 1 }]
        });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestSkill(player, {});
        expect(result).toBeNull();
    });

    it('无可发动技能 → 返回 null', async () => {
        const player = makePlayer('p1');
        const engine = makeEngine({ players: [player], activeSkills: [] });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestSkill(player, {});
        expect(result).toBeNull();
    });

    it('多技能按权重降序选 top-1', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy = makePlayer('p2', { faction: 'shu' });
        const engine = makeEngine({
            players: [player, enemy],
            activeSkills: [{ id: 'skill_a' }, { id: 'skill_b' }],
            skillInstances: {
                skill_a: { customEvaluate: () => 3.0 },
                skill_b: { customEvaluate: () => 7.0 }
            },
            metas: [
                { id: 'skill_a', riskLevel: 1 },
                { id: 'skill_b', riskLevel: 1 }
            ]
        });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestSkill(player, {});
        expect(result.skillId).toBe('skill_b');  // 权重更高
    });
});

// ==================== 3. selectBestAction（统一）====================
describe('ActionDecisionEngine - selectBestAction', () => {
    it('技能权重 > 卡牌权重 → 选技能', async () => {
        const player = makePlayer('p1', { faction: 'wei', handCards: [makeCard({ key: 'sha', id: 'c1' })] });
        const enemy = makePlayer('p2', { faction: 'shu', hp: 4 });
        const engine = makeEngine({
            players: [player, enemy],
            activeSkills: [{ id: 'strong_skill' }],
            skillInstances: {
                strong_skill: { customEvaluate: () => 100.0 }  // 远高于卡牌
            },
            metas: [{ id: 'strong_skill', riskLevel: 1 }]
        });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestAction(player, {});
        expect(result.action).toBe('useSkill');
        expect(result.skillId).toBe('strong_skill');
    });

    it('卡牌权重 > 技能权重 → 选卡牌', async () => {
        const player = makePlayer('p1', { faction: 'wei', handCards: [makeCard({ key: 'sha', id: 'c1' })] });
        const lowHpEnemy = makePlayer('p2', { faction: 'shu', hp: 1 });
        const engine = makeEngine({
            players: [player, lowHpEnemy],
            activeSkills: [{ id: 'weak_skill' }],
            skillInstances: {
                weak_skill: { customEvaluate: () => 0.1 }  // 很低
            },
            metas: [{ id: 'weak_skill', riskLevel: 1 }]
        });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestAction(player, {});
        // sha 给 hp=1 敌人 = 2.4 + 4.0(1*2.0*1.2*1.5) + 3.0(补刀 hp<=1 +2, hp<=2 +1) = 9.4
        expect(result.action).toBe('useCard');
        expect(result.cardId).toBe('c1');
    });

    it('无候选 → 返回 null', async () => {
        const player = makePlayer('p1', { handCards: [] });
        const engine = makeEngine({ players: [player], activeSkills: [] });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestAction(player, {});
        expect(result).toBeNull();
    });
});

// ==================== 4. 目标选择 ====================
describe('ActionDecisionEngine - 目标选择', () => {
    it('技能有 aiSelectTarget → 用技能类的', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const ally1 = makePlayer('a1', { faction: 'wei', hp: 3 });
        const ally2 = makePlayer('a2', { faction: 'wei', hp: 1 });
        const engine = makeEngine({
            players: [player, ally1, ally2],
            activeSkills: [{ id: 'qingnang' }],
            skillInstances: {
                qingnang: {
                    customEvaluate: () => 5.0,
                    aiSelectTarget: (p, candidates) => {
                        // 选 hp 最低的队友
                        return [...candidates].sort((a, b) => a.hp - b.hp)[0];
                    }
                }
            },
            metas: [{ id: 'qingnang', name: '青囊', effectCategory: 'buff_hp', riskLevel: 1, targetType: 'other' }]
        });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestSkill(player, {});
        expect(result.targetIds).toContain('a2');  // hp=1 的队友
    });

    it('增益技能（buff_hp）目标筛选 → 只选己方', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const ally = makePlayer('a1', { faction: 'wei', hp: 2 });
        const enemy = makePlayer('e1', { faction: 'shu', hp: 2 });
        let capturedCandidates;
        const engine = makeEngine({
            players: [player, ally, enemy],
            activeSkills: [{ id: 'qingnang' }],
            skillInstances: {
                qingnang: {
                    customEvaluate: () => 5.0,
                    aiSelectTarget: (p, candidates) => {
                        capturedCandidates = candidates;
                        return candidates[0];
                    }
                }
            },
            metas: [{ id: 'qingnang', name: '青囊', effectCategory: 'buff_hp', riskLevel: 1, targetType: 'other' }]
        });
        const decider = new ActionDecisionEngine(engine);

        await decider.selectBestSkill(player, {});
        // 候选目标应只含己方（player + ally），不含 enemy
        expect(capturedCandidates).toContain(ally);
        expect(capturedCandidates).not.toContain(enemy);
    });

    it('减益技能（debuff_hp）目标筛选 → 只选敌人', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const ally = makePlayer('a1', { faction: 'wei' });
        const enemy = makePlayer('e1', { faction: 'shu' });
        let capturedCandidates;
        const engine = makeEngine({
            players: [player, ally, enemy],
            activeSkills: [{ id: 'fanjian' }],
            skillInstances: {
                fanjian: {
                    customEvaluate: () => 5.0,
                    aiSelectTarget: (p, candidates) => {
                        capturedCandidates = candidates;
                        return candidates[0];
                    }
                }
            },
            metas: [{ id: 'fanjian', name: '反间', effectCategory: 'debuff_hp', riskLevel: 1, targetType: 'other' }]
        });
        const decider = new ActionDecisionEngine(engine);

        await decider.selectBestSkill(player, {});
        expect(capturedCandidates).toContain(enemy);
        expect(capturedCandidates).not.toContain(player);
        expect(capturedCandidates).not.toContain(ally);
    });

    it('无 aiSelectTarget → 默认兜底选低血敌人（伤害类）', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy1 = makePlayer('e1', { faction: 'shu', hp: 4 });
        const enemy2 = makePlayer('e2', { faction: 'shu', hp: 1 });
        const engine = makeEngine({
            players: [player, enemy1, enemy2],
            activeSkills: [{ id: 'damage_skill' }],
            skillInstances: {
                damage_skill: {
                    customEvaluate: () => 5.0
                    // 无 aiSelectTarget
                }
            },
            metas: [{ id: 'damage_skill', name: '伤害技', effectCategory: 'debuff_hp', riskLevel: 1, targetType: 'other' }]
        });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestSkill(player, {});
        expect(result.targetIds).toContain('e2');  // hp=1 敌人
    });
});

// ==================== 5. customEvaluate 调用约定 ====================
describe('ActionDecisionEngine - customEvaluate 调用约定', () => {
    it('customEvaluate 返回 0 → 视为净收益非正，跳过（用户硬约束：AOE 净收益 > 0 才可用）', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const engine = makeEngine({
            players: [player],
            activeSkills: [{ id: 'zero_skill' }],
            skillInstances: {
                zero_skill: { customEvaluate: () => 0 }
            },
            metas: [{ id: 'zero_skill', riskLevel: 1 }]
        });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestSkill(player, {});
        // customEvaluate 返回 0 表示净收益 ≤ 0，不建议发动，应跳过返回 null
        expect(result).toBeNull();
    });

    it('customEvaluate 返回 undefined → 走 getEffects 分支', async () => {
        const player = makePlayer('p1', { faction: 'wei' });
        const enemy = makePlayer('p2', { faction: 'shu' });
        const engine = makeEngine({
            players: [player, enemy],
            activeSkills: [{ id: 'test_skill' }],
            skillInstances: {
                test_skill: {
                    customEvaluate: () => undefined,  // undefined → 走 getEffects
                    getEffects: () => [{ type: 'damage', amount: 1, target: enemy }]
                }
            },
            metas: [{ id: 'test_skill', effectCategory: 'damage_direct', riskLevel: 1, priority: 3 }]
        });
        const decider = new ActionDecisionEngine(engine);

        const result = await decider.selectBestSkill(player, {});
        expect(result).not.toBeNull();
        // effects value = 1 * 2.0 * 1.2 = 2.4; baseValue=0
        expect(result.weight).toBeCloseTo(2.4, 5);
    });
});
