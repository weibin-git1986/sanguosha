/**
 * DingpinSkill.test.js
 *
 * 测试 DingpinSkill（陈群【定品】）的完整功能：
 * 1. 构造与元数据
 * 2. onActivateSkill 时点逻辑
 *    - 玩家死亡 → 跳过
 *    - 无其他玩家 → 跳过
 *    - 玩家取消发动 → 跳过
 *    - 无受伤目标 → 跳过
 *    - 无可弃置手牌（与本回合已用类别都不同）→ 跳过
 *    - 已对目标发动过 → 跳过
 *    - 选目标 + 选手牌 + 弃牌 + 判定
 *    - 判定为黑色 → 摸 X 张牌 + 记录已对 target 发动
 *    - 判定为红色 → 翻面（调 FlipStateSystem）
 * 3. 状态管理
 *    - 类别追踪（recordCategoryUsed）
 *    - 目标追踪（usedOnTargets）
 *    - 重置回合状态
 * 4. 工具方法
 *    - _getCardCategory
 *    - _getDiscardableCards
 * 5. AI 决策
 * 6. SkillRegistry 集成
 * 7. 端到端
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DingpinSkill, DINGPIN_META } from '../../../src/skills/skills/DingpinSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';
import { FlipStateSystem } from '../../../src/services/FlipStateSystem.js';

// ==================== 测试辅助 ====================
function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        type: opts.type || 'basic',
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
        equipSlot: opts.equipSlot || null,
        toJSON: opts.toJSON || function() { return { key: this.key, name: this.name, id: this.id }; },
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead || false,
        hp: opts.hp ?? 2,         // 默认受伤(2 < 4)
        maxHp: opts.maxHp ?? 4,
        handCards: opts.handCards || [makeCard()],
        skills: opts.skills || ['定品'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        flipped: opts.flipped || false,
        hasSkill(skillId) {
            return this.skills?.includes(skillId);
        }
    };
}

function makeEngine(opts = {}) {
    const players = opts.players || [];
    const e = {
        players,
        turnCount: opts.turnCount || 1,
        phase: opts.phase || 'play',
        skillMigration: opts.skillMigration || { dingpin: true },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        requestPlayerChoice: opts.requestPlayerChoice || opts.skillExecutor?.requestPlayerChoice || vi.fn().mockImplementation((player, responseType, opts2) => {
// 新 API：第三参数为 { aiChoice, emitData, parseResponse }
// emitData.availableCards / emitData.availableTargets 是候选数据（简化格式）
// 但 DingpinSkill 后续需要完整 Player 对象（hp/maxHp 等），
// 所以 mock 应从 e.players 中查找完整对象，模拟 parseResponse 的行为
if (responseType === 'dingpin_discard') {
const cards = opts2?.emitData?.availableCards || [];
if (cards.length > 0) {
const cardId = cards[0]?.id;
const fullCard = player.handCards?.find(c => c.id === cardId) || cards[0];
return Promise.resolve({ card: fullCard });
}
}
const targets = opts2?.emitData?.availableTargets || [];
if (targets.length > 0) {
const targetId = targets[0]?.id;
const fullTarget = players.find(pl => pl.id === targetId) || targets[0];
return Promise.resolve({ target: fullTarget });
}
return Promise.resolve({});
}),
        performJudge: opts.performJudge || vi.fn().mockResolvedValue({ name: '判定牌', suit: { name: 'spade' } }),
        discardCard: opts.discardCard || vi.fn().mockResolvedValue({ success: true }),
        drawCardsAsync: opts.drawCardsAsync || vi.fn().mockResolvedValue({ drawn: [{ id: 'd1' }] }),
        log: vi.fn(),
        emit: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        triggerTiming: vi.fn().mockResolvedValue(undefined),
        _timingHandlers: new Map(),
        registerTimingHandler(name, handler) { this._timingHandlers.set(name, handler); }
    };
    e.flipStateSystem = new FlipStateSystem(e);
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(DINGPIN_META, DingpinSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('DingpinSkill - 构造与元数据', () => {
    it('元数据应正确（onActivateSkill + playPhaseBegin + playAfter 时点）', () => {
        expect(DINGPIN_META.id).toBe('dingpin');
        expect(DINGPIN_META.name).toBe('定品');
        expect(DINGPIN_META.source).toBe(SKILL_SOURCES.HERO);
        expect(DINGPIN_META.type).toBe('active');
        expect(DINGPIN_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(DINGPIN_META.triggers).toEqual(['onActivateSkill', 'playPhaseBegin', 'playAfter']);
        expect(DINGPIN_META.revealBehavior).toBe('prompt');
        expect(DINGPIN_META.needTarget).toBe(true);
        expect(DINGPIN_META.heroId).toBe('chenqun');
    });

    it('应继承 ActiveSkill，triggers 包含 onActivateSkill + playPhaseBegin + playAfter', () => {
        const e = makeEngine();
        const skill = new DingpinSkill(DINGPIN_META, e);
        expect(skill.id).toBe('dingpin');
        expect(skill.name).toBe('定品');
        expect(skill.triggers).toEqual(['onActivateSkill', 'playPhaseBegin', 'playAfter']);
    });

    it('应注册到 onActivateSkill 时点', () => {
        const player = makePlayer('p1', { skills: ['定品'] });
        const e = makeEngine({ players: [player] });
        e.skillRegistry.attachToPlayer(player, ['dingpin']);
        expect(e.skillRegistry.getSubscribedSkillIds('onActivateSkill')).toContain('dingpin');
    });
});

// ==================== 2. onActivateSkill 基础守卫 ====================
describe('DingpinSkill - onActivateSkill 基础守卫', () => {
    let e, player;
    beforeEach(() => {
        player = makePlayer('p1', { name: '陈群' });
        e = makeEngine({ players: [player] });
    });

    it('玩家已死亡 → 跳过', async () => {
        player.isDead = true;
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('无其他玩家 → 跳过', async () => {
        // 玩家独自一人
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('玩家取消发动 → 跳过', async () => {
        const target = makePlayer('p2', { name: 'A', hp: 2, maxHp: 4 });
        e.players.push(target);
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(e.performJudge).not.toHaveBeenCalled();
    });

    it('场上无受伤目标 → 跳过', async () => {
        const target = makePlayer('p2', { name: 'A', hp: 4, maxHp: 4 });  // 满血
        e.players.push(target);
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(e.performJudge).not.toHaveBeenCalled();
    });
});

// ==================== 3. onActivateSkill 发动流程 ====================
describe('DingpinSkill - onActivateSkill 发动流程', () => {
    let e, player, target;
    beforeEach(() => {
        player = makePlayer('p1', { name: '陈群' });
        target = makePlayer('p2', { name: 'A', hp: 2, maxHp: 4 });
        e = makeEngine({ players: [player, target] });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.requestPlayerChoice = vi.fn().mockImplementation((p, responseType, opts) => {
            // 新 API：第三参数为 { aiChoice, emitData, parseResponse }
            // emitData.availableCards / emitData.availableTargets 是候选数据（简化格式）
            // 但 DingpinSkill 后续需要完整 Player 对象（hp/maxHp 等），
            // 所以 mock 应从 e.players 中查找完整对象，模拟 parseResponse 的行为
            if (responseType === 'dingpin_discard') {
                const cards = opts.emitData?.availableCards || [];
                // 从 player.handCards 中查找完整 card 对象
                const cardId = cards[0]?.id;
                const fullCard = p.handCards?.find(c => c.id === cardId) || cards[0];
                return Promise.resolve({ card: fullCard });
            }
            const targets = opts?.emitData?.availableTargets || [];
            // 从 e.players 中查找完整 Player 对象
            const targetId = targets[0]?.id;
            const fullTarget = e.players.find(pl => pl.id === targetId) || targets[0];
            return Promise.resolve({ target: fullTarget });
        });
    });

    it('正常发动 → 弃牌 + 判定', async () => {
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(e.discardCard).toHaveBeenCalled();
        expect(e.performJudge).toHaveBeenCalled();
    });

    it('发动后设置 ctx.result', async () => {
        const ctx = { player };
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill(ctx, player);
        // P45 修复：不再直接 emit skill_activated，改为设置 ctx.result
        expect(ctx.result).toEqual(expect.objectContaining({
            success: true,
            targetId: expect.any(String)
        }));
    });

    it('弃牌后记录类别到 usedCategories', async () => {
        const sha = makeCard({ key: 'sha', name: '杀', type: 'basic' });
        player.handCards = [sha];
        e.requestPlayerChoice = vi.fn().mockImplementation((p, responseType, opts) => {
            if (responseType === 'dingpin_discard') {
                return Promise.resolve({ card: sha });
            }
            const targets = opts?.emitData?.availableTargets || [];
            return Promise.resolve({ target: targets[0] });
        });
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(player.markers.dingpin.usedCategories.has('basic')).toBe(true);
    });

    it('已对目标发动过 → 跳过', async () => {
        player.markers.dingpin = { usedCategories: new Set(), usedOnTargets: new Set([target.id]) };
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(e.performJudge).not.toHaveBeenCalled();
    });
});

// ==================== 4. 判定结果处理 ====================
describe('DingpinSkill - 判定结果处理', () => {
    let e, player, target;
    beforeEach(() => {
        player = makePlayer('p1', { name: '陈群' });
        target = makePlayer('p2', { name: 'A', hp: 1, maxHp: 4 });  // 失 3 血
        e = makeEngine({ players: [player, target] });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.requestPlayerChoice = vi.fn().mockImplementation((p, responseType, opts) => {
            // 新 API：第三参数为 { aiChoice, emitData, parseResponse }
            // emitData.availableCards / emitData.availableTargets 是候选数据（简化格式）
            // 但 DingpinSkill 后续需要完整 Player 对象（hp/maxHp 等），
            // 所以 mock 应从 e.players 中查找完整对象，模拟 parseResponse 的行为
            if (responseType === 'dingpin_discard') {
                const cards = opts.emitData?.availableCards || [];
                // 从 player.handCards 中查找完整 card 对象
                const cardId = cards[0]?.id;
                const fullCard = p.handCards?.find(c => c.id === cardId) || cards[0];
                return Promise.resolve({ card: fullCard });
            }
            const targets = opts?.emitData?.availableTargets || [];
            // 从 e.players 中查找完整 Player 对象
            const targetId = targets[0]?.id;
            const fullTarget = e.players.find(pl => pl.id === targetId) || targets[0];
            return Promise.resolve({ target: fullTarget });
        });
    });

    it('判定为黑色（黑桃）→ 摸 X = 已损失体力值', async () => {
        e.performJudge = vi.fn().mockResolvedValue({ name: '黑桃A', suit: { name: 'spade' } });
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(e.drawCardsAsync).toHaveBeenCalledWith(target, 3, expect.objectContaining({ reason: 'dingpin' }));
    });

    it('判定为黑色（梅花）→ 摸 X 张', async () => {
        e.performJudge = vi.fn().mockResolvedValue({ name: '梅花A', suit: { name: 'club' } });
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(e.drawCardsAsync).toHaveBeenCalled();
    });

    it('判定为红色（红桃）→ 翻面（调 FlipStateSystem）', async () => {
        e.performJudge = vi.fn().mockResolvedValue({ name: '红桃A', suit: { name: 'heart' } });
        const before = player.flipped;
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        // toggleFlip: 之前未翻面 → 现在翻面
        expect(player.flipped).toBe(!before);
    });

    it('判定为红色（方块）→ 翻面', async () => {
        e.performJudge = vi.fn().mockResolvedValue({ name: '方块A', suit: { name: 'diamond' } });
        const before = player.flipped;
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(player.flipped).toBe(!before);
    });

    it('判定黑色 → 记录 usedOnTargets', async () => {
        e.performJudge = vi.fn().mockResolvedValue({ name: '黑桃A', suit: { name: 'spade' } });
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(player.markers.dingpin.usedOnTargets.has(target.id)).toBe(true);
    });

    it('判定黑色 → emit dingpin_judged (black)', async () => {
        e.performJudge = vi.fn().mockResolvedValue({ name: '黑桃A', suit: { name: 'spade' } });
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(e.emit).toHaveBeenCalledWith('dingpin_judged', expect.objectContaining({
            result: 'black',
            targetId: target.id
        }));
    });

    it('判定红色 → emit dingpin_judged (red)', async () => {
        e.performJudge = vi.fn().mockResolvedValue({ name: '红桃A', suit: { name: 'heart' } });
        await new DingpinSkill(DINGPIN_META, e).onActivateSkill({ player }, player);
        expect(e.emit).toHaveBeenCalledWith('dingpin_judged', expect.objectContaining({
            result: 'red'
        }));
    });
});

// ==================== 5. 状态管理 ====================
describe('DingpinSkill - 状态管理', () => {
    let e, player;
    beforeEach(() => {
        player = makePlayer('p1', { name: '陈群' });
        e = makeEngine({ players: [player] });
    });

    it('recordCategoryUsed 记录类别', () => {
        const skill = new DingpinSkill(DINGPIN_META, e);
        skill.recordCategoryUsed(player, 'basic');
        expect(player.markers.dingpin.usedCategories.has('basic')).toBe(true);
    });

    it('recordCategoryUsed 自动初始化状态', () => {
        const skill = new DingpinSkill(DINGPIN_META, e);
        expect(player.markers.dingpin).toBeUndefined();
        skill.recordCategoryUsed(player, 'equip');
        expect(player.markers.dingpin.usedCategories.has('equip')).toBe(true);
        expect(player.markers.dingpin.usedOnTargets).toBeInstanceOf(Set);
    });

    it('resetTurnState 重置本回合状态', () => {
        const skill = new DingpinSkill(DINGPIN_META, e);
        skill.recordCategoryUsed(player, 'basic');
        skill.recordCategoryUsed(player, 'equip');
        player.markers.dingpin.usedOnTargets.add('p2');
        skill.resetTurnState(player);
        expect(player.markers.dingpin.usedCategories.size).toBe(0);
        expect(player.markers.dingpin.usedOnTargets.size).toBe(0);
    });
});

// ==================== 6. 工具方法 ====================
describe('DingpinSkill - 工具方法', () => {
    let e, player;
    beforeEach(() => {
        player = makePlayer('p1', { name: '陈群' });
        e = makeEngine({ players: [player] });
    });

    it('_getCardCategory - basic 牌', () => {
        const skill = new DingpinSkill(DINGPIN_META, e);
        expect(skill._getCardCategory(makeCard({ key: 'sha', type: 'basic' }))).toBe('basic');
        expect(skill._getCardCategory(makeCard({ key: 'shan', type: 'basic' }))).toBe('basic');
        expect(skill._getCardCategory(makeCard({ key: 'tao', type: 'basic' }))).toBe('basic');
    });

    it('_getCardCategory - equip 牌', () => {
        const skill = new DingpinSkill(DINGPIN_META, e);
        expect(skill._getCardCategory(makeCard({ key: 'zhuge', type: 'equip', equipSlot: 'weapon' }))).toBe('equip');
        expect(skill._getCardCategory(makeCard({ key: 'bagua', type: 'equip', equipSlot: 'armor' }))).toBe('equip');
    });

    it('_getCardCategory - trick 牌', () => {
        const skill = new DingpinSkill(DINGPIN_META, e);
        expect(skill._getCardCategory(makeCard({ key: 'wuzhong', type: 'trick' }))).toBe('trick');
    });

    it('_getCardCategory - delayTrick 牌', () => {
        const skill = new DingpinSkill(DINGPIN_META, e);
        expect(skill._getCardCategory(makeCard({ key: 'lebu', type: 'trick' }))).toBe('delayTrick');
        expect(skill._getCardCategory(makeCard({ key: 'shandian', type: 'trick' }))).toBe('delayTrick');
    });

    it('_getDiscardableCards - 过滤已用类别', () => {
        const skill = new DingpinSkill(DINGPIN_META, e);
        const sha = makeCard({ key: 'sha', type: 'basic', id: 'c1' });
        const shan = makeCard({ key: 'shan', type: 'basic', id: 'c2' });
        const sword = makeCard({ key: 'zhuge', type: 'equip', equipSlot: 'weapon', id: 'c3' });
        player.handCards = [sha, shan, sword];
        skill.recordCategoryUsed(player, 'basic');
        const discardable = skill._getDiscardableCards(player);
        expect(discardable).toHaveLength(1);
        expect(discardable[0].id).toBe('c3');
    });

    it('_getDiscardableCards - 无已用类别时返回全部', () => {
        const skill = new DingpinSkill(DINGPIN_META, e);
        const c1 = makeCard({ id: 'c1' });
        const c2 = makeCard({ id: 'c2' });
        player.handCards = [c1, c2];
        const discardable = skill._getDiscardableCards(player);
        expect(discardable).toHaveLength(2);
    });
});

// ==================== 7. AI 决策 ====================
describe('DingpinSkill - AI 决策', () => {
    let e, player, target;
    beforeEach(() => {
        player = makePlayer('p1', { name: '陈群', handCards: [makeCard()] });
        target = makePlayer('p2', { name: 'A', hp: 2, maxHp: 4 });
        e = makeEngine({ players: [player, target] });
    });

    it('玩家已死亡 → 不发动', () => {
        player.isDead = true;
        const skill = new DingpinSkill(DINGPIN_META, e);
        const result = skill.aiShouldActivate(player);
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('dead_player');
    });

    it('无受伤目标 → 不发动', () => {
        const fullHp = makePlayer('p3', { name: 'B', hp: 4, maxHp: 4 });
        e.players = [player, fullHp];
        const skill = new DingpinSkill(DINGPIN_META, e);
        const result = skill.aiShouldActivate(player);
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_injured_target');
    });

    it('无可弃置牌 → 不发动', () => {
        // 让所有手牌类别都被使用
        player.markers.dingpin = { usedCategories: new Set(['basic', 'equip', 'trick', 'delayTrick']), usedOnTargets: new Set() };
        const skill = new DingpinSkill(DINGPIN_META, e);
        const result = skill.aiShouldActivate(player);
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_discardable_card');
    });

    it('所有目标已发动过 → 不发动', () => {
        player.markers.dingpin = { usedCategories: new Set(), usedOnTargets: new Set([target.id]) };
        const skill = new DingpinSkill(DINGPIN_META, e);
        const result = skill.aiShouldActivate(player);
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('all_targets_used');
    });

    it('有可用条件 → 倾向发动', () => {
        const skill = new DingpinSkill(DINGPIN_META, e);
        const result = skill.aiShouldActivate(player);
        expect(result.activate).toBe(true);
        expect(result.targetId).toBe(target.id);
    });
});

// ==================== 8. SkillRegistry 集成 ====================
describe('DingpinSkill - SkillRegistry 集成', () => {
    it('通过 dispatchTiming("onActivateSkill") 触发', async () => {
        const player = makePlayer('p1', { name: '陈群' });
        const target = makePlayer('p2', { name: 'A', hp: 2, maxHp: 4 });
        const e = makeEngine({ players: [player, target] });
        e.skillMigration.dingpin = true;
        e.skillRegistry.attachToPlayer(player, ['dingpin']);
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        await e.skillRegistry.dispatchTiming('onActivateSkill', { player }, player);
        expect(e.askSkillUse).toHaveBeenCalled();
    });
});
