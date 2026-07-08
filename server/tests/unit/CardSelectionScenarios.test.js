/**
 * 卡牌选牌决策场景测试
 *
 * 验证 10 个经典选牌案例，覆盖：
 *   - 转换技主动出杀（武圣/龙胆）
 *   - 转换技响应（武圣响应南蛮、龙胆响应杀/南蛮）
 *   - 普通角色响应（真杀选最低）
 *   - 濒死救援（急救红色牌当桃）
 *   - 递减机制（3张闪/3张杀选最后一张）
 *
 * 测试入口：SkillRegistry.pickBestCardsForAction(scenario='self_play')
 *   - self_play 场景默认 pick='low'（选价值最低打出，保留高价值手牌）
 *   - value = effectValue × (keepFit × 递减系数 + playFit + Σbonus)
 *
 * 设计原则：
 *   - 严格对齐官方规则（酒不能救濒死队友，仅自救；急救可红色牌当桃救人）
 *   - 直接测试 pickBestCardsForAction 选牌入口
 *   - 使用真实 SkillRegistry + 真实转换技实例（WushengSkill/LongdanSkill/JijiuSkill）
 */
import { describe, it, expect, vi } from 'vitest';
import { SkillRegistry } from '../../src/skills/SkillRegistry.js';
import { WushengSkill, WUSHENG_META } from '../../src/skills/skills/WushengSkill.js';
import { LongdanSkill, LONGDAN_META } from '../../src/skills/skills/LongdanSkill.js';
import { JijiuSkill, JIJIU_META } from '../../src/skills/skills/JijiuSkill.js';

// ===== mock 工厂 =====

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        type: opts.type || 'basic',
        toJSON() { return { key: this.key, name: this.name, id: this.id, suit: this.suit, rank: this.rank }; }
    };
}

function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead ?? false,
        hp: opts.hp ?? 4,
        maxHp: opts.maxHp ?? opts.hp ?? 4,
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        faction: opts.faction || 'shu',
        team: opts.team || opts.faction || 'shu',
        skills: opts.skills || [],
        skillInstances: new Map(),
        hasSkill(skillId) { return this.skills?.includes(skillId); },
        markers: {}
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        gameMode: opts.gameMode || 'identity',
        askSkillUse: vi.fn().mockResolvedValue(true),
        requestPlayerChoice: vi.fn().mockResolvedValue({}),
        useCard: vi.fn().mockResolvedValue({ success: true }),
        isInAttackRange: vi.fn().mockReturnValue(true),
        log: vi.fn(), emit: vi.fn(), checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        getGameState: vi.fn(() => ({}))
    };
    e.skillRegistry = new SkillRegistry(e);
    e.aiBrain = { isEnemy: vi.fn((a, b) => a.team !== b.team) };
    // 注册转换技
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(WUSHENG_META, WushengSkill);
        registry.registerSkillClass(LONGDAN_META, LongdanSkill);
        registry.registerSkillClass(JIJIU_META, JijiuSkill);
    });
    return e;
}

/**
 * 给玩家挂载技能实例（用于转换技识别）
 */
function attachSkills(engine, player, skillIds) {
    player.skills = skillIds;
    engine.skillRegistry.attachToPlayer(player, skillIds);
}

/**
 * 调用 pickBestCardsForAction 并返回选中的卡牌 id
 * scenario='self_play' 默认 pick='low'（选价值最低打出）
 */
function pickLowCard(engine, player, candidates) {
    const registry = engine.skillRegistry;
    const cards = candidates.map(c => c.card || c);
    const picked = registry.pickBestCardsForAction(candidates, {
        scenario: 'self_play',
        target: player,
        count: 1,
        context: { evaluator: player, gameState: engine.getGameState() }
    });
    if (!picked || picked.length === 0) return null;
    const pickedCard = picked[0].card || picked[0];
    return pickedCard.id;
}

// ===== 测试案例 =====

describe('卡牌选牌决策场景（self_play + 递减机制）', () => {

    // ============================================================
    // 案例 1：武圣关羽主动出杀（红色牌+真杀选最低）
    // ============================================================
    describe('案例 1：武圣关羽主动出杀', () => {
        it('应选真杀（2.10）打出，保留红色牌', () => {
            const cards = [
                makeCard({ key: 'sha', name: '杀', id: 'c1', suit: 'spade', rank: 7 }),
                makeCard({ key: 'shan', name: '闪', id: 'c2', suit: 'heart', rank: 2 }),
                makeCard({ key: 'tao', name: '桃', id: 'c3', suit: 'heart', rank: 3 }),
                makeCard({ key: 'wuzhong', name: '无中生有', id: 'c4', suit: 'heart', rank: 4 }),
                makeCard({ key: 'guohe', name: '过河拆桥', id: 'c5', suit: 'heart', rank: 5 })
            ];
            const player = makePlayer('p1', { handCards: cards });
            const engine = makeEngine({ players: [player] });
            attachSkills(engine, player, ['wusheng']);

            // 候选 = 真杀 + 4张红色牌（武圣转换）
            const candidates = engine.skillRegistry.getAvailableShaCards(player);
            const pickedId = pickLowCard(engine, player, candidates);

            expect(pickedId).toBe('c1');  // 真杀价值最低（2.10）
        });
    });

    // ============================================================
    // 案例 2：武圣关羽响应南蛮（含红色装备）
    // ============================================================
    describe('案例 2：武圣关羽响应南蛮（含红色装备）', () => {
        it('应选真杀（2.10）打出，保留闪/桃/锦囊/装备', () => {
            const cards = [
                makeCard({ key: 'sha', name: '杀', id: 'c1', suit: 'spade', rank: 7 }),
                makeCard({ key: 'shan', name: '闪', id: 'c2', suit: 'heart', rank: 2 }),
                makeCard({ key: 'tao', name: '桃', id: 'c3', suit: 'heart', rank: 3 }),
                makeCard({ key: 'guohe', name: '过河拆桥', id: 'c4', suit: 'heart', rank: 5 }),
                makeCard({ key: 'zhuge', name: '诸葛连弩', id: 'c5', suit: 'diamond', rank: 1, type: 'equip' })
            ];
            const player = makePlayer('p1', { handCards: cards });
            const engine = makeEngine({ players: [player] });
            attachSkills(engine, player, ['wusheng']);

            const candidates = engine.skillRegistry.getAvailableShaCards(player);
            const pickedId = pickLowCard(engine, player, candidates);

            expect(pickedId).toBe('c1');  // 真杀价值最低（2.10）
        });
    });

    // ============================================================
    // 案例 3：龙胆赵云响应杀（杀当闪选最低）
    // ============================================================
    describe('案例 3：龙胆赵云响应杀（杀当闪）', () => {
        it('应选杀（2.10）当闪打出，保留雷杀（2.21）', () => {
            const cards = [
                makeCard({ key: 'sha', name: '杀', id: 'c1', suit: 'spade', rank: 7 }),
                makeCard({ key: 'leisha', name: '雷杀', id: 'c2', suit: 'spade', rank: 8 }),
                makeCard({ key: 'tao', name: '桃', id: 'c3', suit: 'heart', rank: 3 }),
                makeCard({ key: 'wuxie', name: '无懈可击', id: 'c4', suit: 'spade', rank: 11 })
            ];
            const player = makePlayer('p1', { handCards: cards });
            const engine = makeEngine({ players: [player] });
            attachSkills(engine, player, ['longdan']);

            // 龙胆响应杀：杀可当闪
            const candidates = engine.skillRegistry.getAvailableShanCards(player);
            const pickedId = pickLowCard(engine, player, candidates);

            expect(pickedId).toBe('c1');  // 杀价值最低（2.10 < 雷杀 2.21）
        });
    });

    // ============================================================
    // 案例 4：龙胆赵云响应南蛮（闪当杀，递减生效）
    // ============================================================
    describe('案例 4：龙胆赵云响应南蛮（闪当杀，递减）', () => {
        it('应选第2张闪（递减后 2.20 < 第1张 2.53）', () => {
            const cards = [
                makeCard({ key: 'shan', name: '闪', id: 'c1', suit: 'heart', rank: 2 }),
                makeCard({ key: 'shan', name: '闪', id: 'c2', suit: 'diamond', rank: 5 }),
                makeCard({ key: 'tao', name: '桃', id: 'c3', suit: 'heart', rank: 3 }),
                makeCard({ key: 'wuzhong', name: '无中生有', id: 'c4', suit: 'heart', rank: 4 })
            ];
            const player = makePlayer('p1', { handCards: cards });
            const engine = makeEngine({ players: [player] });
            attachSkills(engine, player, ['longdan']);

            // 龙胆响应南蛮：闪可当杀
            const candidates = engine.skillRegistry.getAvailableShaCards(player);
            const pickedId = pickLowCard(engine, player, candidates);

            expect(pickedId).toBe('c2');  // 第2张闪递减后价值更低（2.20）
        });
    });

    // ============================================================
    // 案例 5：普通角色响应南蛮（真杀选最低）
    // ============================================================
    describe('案例 5：普通角色响应南蛮（真杀选最低）', () => {
        it('应选杀（2.10）打出，保留属性杀', () => {
            const cards = [
                makeCard({ key: 'sha', name: '杀', id: 'c1', suit: 'spade', rank: 7 }),
                makeCard({ key: 'leisha', name: '雷杀', id: 'c2', suit: 'spade', rank: 8 }),
                makeCard({ key: 'huosha', name: '火杀', id: 'c3', suit: 'heart', rank: 1 }),
                makeCard({ key: 'tao', name: '桃', id: 'c4', suit: 'heart', rank: 3 }),
                makeCard({ key: 'shan', name: '闪', id: 'c5', suit: 'diamond', rank: 5 })
            ];
            const player = makePlayer('p1', { handCards: cards });
            const engine = makeEngine({ players: [player] });
            // 无转换技

            const candidates = engine.skillRegistry.getAvailableShaCards(player);
            const pickedId = pickLowCard(engine, player, candidates);

            expect(pickedId).toBe('c1');  // 杀价值最低（2.10 < 火杀/雷杀 2.21）
        });
    });

    // ============================================================
    // 案例 6：急救华佗濒死救援（红色牌当桃选最低）
    // ============================================================
    // 官方规则：酒"当桃"仅限自救（自己濒死），不能救队友
    //           急救（华佗）：回合外可将红色牌当桃使用，可救队友
    // ============================================================
    describe('案例 6：急救华佗濒死救援', () => {
        it('应选闪电（0.50）当桃打出，保留真桃和高价值牌', () => {
            const cards = [
                makeCard({ key: 'tao', name: '桃', id: 'c1', suit: 'heart', rank: 3 }),
                makeCard({ key: 'sha', name: '杀', id: 'c2', suit: 'heart', rank: 7 }),
                makeCard({ key: 'shan', name: '闪', id: 'c3', suit: 'heart', rank: 2 }),
                makeCard({ key: 'guohe', name: '过河拆桥', id: 'c4', suit: 'heart', rank: 5 }),
                makeCard({ key: 'wuzhong', name: '无中生有', id: 'c5', suit: 'heart', rank: 4 }),
                makeCard({ key: 'shandian', name: '闪电', id: 'c6', suit: 'heart', rank: 2 }),
                makeCard({ key: 'juedou', name: '决斗', id: 'c7', suit: 'heart', rank: 1 })
            ];
            const player = makePlayer('p1', { handCards: cards });
            const engine = makeEngine({ players: [player] });
            attachSkills(engine, player, ['jijiu']);

            // 急救：红色牌当桃
            const candidates = engine.skillRegistry.getAvailableTaoCards(player);
            const pickedId = pickLowCard(engine, player, candidates);

            expect(pickedId).toBe('c6');  // 闪电价值最低（0.50）
        });
    });

    // ============================================================
    // 案例 7：武圣关羽含闪电（负价值牌优先）
    // ============================================================
    describe('案例 7：武圣关羽含闪电', () => {
        it('应选闪电（0.50）当杀打出', () => {
            const cards = [
                makeCard({ key: 'sha', name: '杀', id: 'c1', suit: 'spade', rank: 7 }),
                makeCard({ key: 'shandian', name: '闪电', id: 'c2', suit: 'heart', rank: 2 }),
                makeCard({ key: 'tiesuo', name: '铁索连环', id: 'c3', suit: 'heart', rank: 3 }),
                makeCard({ key: 'guohe', name: '过河拆桥', id: 'c4', suit: 'heart', rank: 5 }),
                makeCard({ key: 'tao', name: '桃', id: 'c5', suit: 'heart', rank: 4 })
            ];
            const player = makePlayer('p1', { handCards: cards });
            const engine = makeEngine({ players: [player] });
            attachSkills(engine, player, ['wusheng']);

            const candidates = engine.skillRegistry.getAvailableShaCards(player);
            const pickedId = pickLowCard(engine, player, candidates);

            expect(pickedId).toBe('c2');  // 闪电价值最低（0.50）
        });
    });

    // ============================================================
    // 案例 8：龙胆赵云含多种杀（选最低当闪）
    // ============================================================
    describe('案例 8：龙胆赵云含多种杀', () => {
        it('应选杀（2.10）当闪打出，保留属性杀', () => {
            const cards = [
                makeCard({ key: 'sha', name: '杀', id: 'c1', suit: 'spade', rank: 7 }),
                makeCard({ key: 'huosha', name: '火杀', id: 'c2', suit: 'heart', rank: 1 }),
                makeCard({ key: 'leisha', name: '雷杀', id: 'c3', suit: 'spade', rank: 8 }),
                makeCard({ key: 'tao', name: '桃', id: 'c4', suit: 'heart', rank: 3 })
            ];
            const player = makePlayer('p1', { handCards: cards });
            const engine = makeEngine({ players: [player] });
            attachSkills(engine, player, ['longdan']);

            const candidates = engine.skillRegistry.getAvailableShanCards(player);
            const pickedId = pickLowCard(engine, player, candidates);

            expect(pickedId).toBe('c1');  // 杀价值最低（2.10 < 火杀/雷杀 2.21）
        });
    });

    // ============================================================
    // 案例 9：递减机制验证（3 张闪选最后一张当杀）
    // ============================================================
    describe('案例 9：递减机制（3张闪，武圣选最后一张当杀）', () => {
        it('应选第3张闪（递减后 1.02 < 真杀 2.10）', () => {
            const cards = [
                makeCard({ key: 'sha', name: '杀', id: 'c1', suit: 'spade', rank: 7 }),
                makeCard({ key: 'shan', name: '闪', id: 'c2', suit: 'heart', rank: 2 }),
                makeCard({ key: 'shan', name: '闪', id: 'c3', suit: 'diamond', rank: 5 }),
                makeCard({ key: 'shan', name: '闪', id: 'c4', suit: 'heart', rank: 13 }),
                makeCard({ key: 'tao', name: '桃', id: 'c5', suit: 'heart', rank: 3 })
            ];
            const player = makePlayer('p1', { handCards: cards });
            const engine = makeEngine({ players: [player] });
            attachSkills(engine, player, ['wusheng']);

            const candidates = engine.skillRegistry.getAvailableShaCards(player);
            const pickedId = pickLowCard(engine, player, candidates);

            expect(pickedId).toBe('c4');  // 第3张闪递减后价值最低（1.02）
        });
    });

    // ============================================================
    // 案例 10：递减机制验证（3 张杀选最后一张当闪）
    // ============================================================
    describe('案例 10：递减机制（3张杀，龙胆选最后一张当闪）', () => {
        it('应选第3张杀（递减后 0.84 < 第1张 2.10）', () => {
            const cards = [
                makeCard({ key: 'sha', name: '杀', id: 'c1', suit: 'spade', rank: 7 }),
                makeCard({ key: 'sha', name: '杀', id: 'c2', suit: 'spade', rank: 8 }),
                makeCard({ key: 'sha', name: '杀', id: 'c3', suit: 'spade', rank: 9 }),
                makeCard({ key: 'tao', name: '桃', id: 'c4', suit: 'heart', rank: 3 })
            ];
            const player = makePlayer('p1', { handCards: cards });
            const engine = makeEngine({ players: [player] });
            attachSkills(engine, player, ['longdan']);

            const candidates = engine.skillRegistry.getAvailableShanCards(player);
            const pickedId = pickLowCard(engine, player, candidates);

            expect(pickedId).toBe('c3');  // 第3张杀递减后价值最低（0.84）
        });
    });
});
