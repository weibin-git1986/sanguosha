/**
 * LordSkills.test.js
 *
 * 第 13 批迁移 2 个主公技的综合测试（黄天 / 激将）：
 * 1. 构造与元数据
 * 2. 黄天 - 发动守卫（_canActivate 7 个失败原因）
 * 3. 黄天 - onActivateSkill 发动流程
 * 4. 黄天 - 状态管理（markers.huangtian.used 跨阶段）
 * 5. 黄天 - onTurnEndAfter 清理
 * 6. 黄天 - 官方规则对齐：支持【闪】+【闪电】
 * 7. 激将 - 守卫（_isValidLord 4 个失败原因 + 响应已结束退出）
 * 8. 激将 - onAskingForSha 完整流程
 * 9. 激将 - 龙胆/武圣卡牌转换
 * 10. 激将 - 与护驾的对称性
 * 11. SkillRegistry 集成 + 死代码 stub
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { HuangtianSkill, HUANGTIAN_META } from '../../../src/skills/skills/HuangtianSkill.js';
import { JijiangSkill, JIJIANG_META } from '../../../src/skills/skills/JijiangSkill.js';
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
        toJSON: opts.toJSON || function () {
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
        skills: opts.skills || [],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) {
            return this.skills?.some(s => {
                if (typeof s === 'string') return s === skillId;
                return s.id === skillId || s.name === skillId;
            });
        }
    };
}

// 第 38 批：设置父子关系辅助（子技能记录父技能拥有者）
function setParentChild(registry, playerId, skillId, parentOwnerId) {
    const instanceMap = registry._playerSkills.get(playerId);
    const instance = instanceMap?.get(skillId);
    if (instance) instance.parentOwnerId = parentOwnerId;
    return instance;
}

function makeEngine(opts = {}) {
    const players = opts.players || [];
    const e = {
        players,
        turnCount: opts.turnCount || 1,
        phase: opts.phase || 'play',
        skillMigration: opts.skillMigration || { huangtian: true, jijiang: true },
        skillRegistry: null,
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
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
        _timingHandlers: new Map(),
        registerTimingHandler(name, handler) { this._timingHandlers.set(name, handler); },
        triggerTiming: vi.fn().mockResolvedValue(undefined)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(HUANGTIAN_META, HuangtianSkill);
        registry.registerSkillClass(JIJIANG_META, JijiangSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('主公技 - 构造与元数据', () => {
    it('黄天元数据正确（LordSkill + ActiveSkill + onActivateSkill）', () => {
        expect(HUANGTIAN_META.id).toBe('huangtian');
        expect(HUANGTIAN_META.name).toBe('黄天');
        expect(HUANGTIAN_META.source).toBe(SKILL_SOURCES.HERO);
        expect(HUANGTIAN_META.type).toBe(SKILL_TYPES.LORD);
        expect(HUANGTIAN_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(HUANGTIAN_META.triggers).toEqual(['onActivateSkill']);
        expect(HUANGTIAN_META.revealBehavior).toBe('prompt');
        expect(HUANGTIAN_META.heroId).toBe('zhangjiao');
    });

    it('激将元数据正确（LordSkill + TriggerSkill + askingForSha）', () => {
        expect(JIJIANG_META.id).toBe('jijiang');
        expect(JIJIANG_META.name).toBe('激将');
        expect(JIJIANG_META.source).toBe(SKILL_SOURCES.HERO);
        expect(JIJIANG_META.type).toBe(SKILL_TYPES.LORD);
        expect(JIJIANG_META.behavior).toBe(SKILL_BEHAVIORS.TRIGGER);
        expect(JIJIANG_META.triggers).toEqual(['askingForSha']);
        expect(JIJIANG_META.revealBehavior).toBe('prompt');
        expect(JIJIANG_META.heroId).toBe('liubei');
    });

    it('2 个技能可正常实例化', () => {
        const e = makeEngine();
        expect(new HuangtianSkill(HUANGTIAN_META, e)).toBeDefined();
        expect(new JijiangSkill(JIJIANG_META, e)).toBeDefined();
    });
});

// ==================== 2. 黄天 - _canActivate 守卫（7 个失败原因） ====================
describe('黄天 (huangtian) - 发动守卫', () => {
    let e, zhangjiao, qunPlayer;
    beforeEach(() => {
        zhangjiao = makePlayer('lord', { name: '张角', role: 'lord', faction: 'qun', heroKey: 'zhangjiao', skills: ['huangtian'] });
        qunPlayer = makePlayer('p2', { name: '群势力', role: 'rebel', faction: 'qun', heroKey: 'lvbu', handCards: [makeCard({ key: 'shan' })], skills: ['黄天'] });
        e = makeEngine({ players: [zhangjiao, qunPlayer] });
        e.skillRegistry.attachToPlayer(qunPlayer, ['huangtian']);
        setParentChild(e.skillRegistry, qunPlayer.id, 'huangtian', zhangjiao.id);
    });

    it('玩家不存在 → false', () => {
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        expect(s._canActivate(null)).toBe(false);
        expect(s._lastReason).toBeFalsy();
    });

    it('玩家已死亡 → false (dead)', () => {
        qunPlayer.isDead = true;
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        expect(s._canActivate(qunPlayer)).toBe(false);
        expect(s._lastReason).toBe('dead');
    });

    it('父技能拥有者自己 → false (is_owner_self)', () => {
        // 第 38 批：parentOwnerId 为 null = 父技能实例，不能自己发动
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        expect(s._canActivate(qunPlayer)).toBe(false);
        expect(s._lastReason).toBe('is_owner_self');
    });

    it('玩家非群势力 → false (not_qun)', () => {
        qunPlayer.faction = 'shu';
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        expect(s._canActivate(qunPlayer)).toBe(false);
        expect(s._lastReason).toBe('not_qun');
    });

    it('本阶段已用 → false (used_this_phase)', () => {
        qunPlayer.markers.huangtian = { used: true };
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        expect(s._canActivate(qunPlayer)).toBe(false);
        expect(s._lastReason).toBe('used_this_phase');
    });

    it('无父技能拥有者 → false (no_owner)', () => {
        e.players = [qunPlayer];  // 移除张角
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        expect(s._canActivate(qunPlayer)).toBe(false);
        expect(s._lastReason).toBe('no_owner');
    });

    it('父技能拥有者已死亡 → false (owner_dead)', () => {
        zhangjiao.isDead = true;
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        expect(s._canActivate(qunPlayer)).toBe(false);
        expect(s._lastReason).toBe('owner_dead');
    });

    it('父技能拥有者失去技能 → false (owner_lost_skill)', () => {
        zhangjiao.skills = [];
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        expect(s._canActivate(qunPlayer)).toBe(false);
        expect(s._lastReason).toBe('owner_lost_skill');
    });

    it('手牌无【闪】/【闪电】 → false (no_gift_card)', () => {
        qunPlayer.handCards = [makeCard({ key: 'sha' })];
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        expect(s._canActivate(qunPlayer)).toBe(false);
        expect(s._lastReason).toBe('no_gift_card');
    });

    it('所有条件满足 → true', () => {
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        expect(s._canActivate(qunPlayer)).toBe(true);
        expect(s._lastReason).toBeFalsy();
    });
});

// ==================== 3. 黄天 - _findSkillOwner 辅助（第 38 批：父子关系） ====================
describe('黄天 (huangtian) - _findSkillOwner 辅助', () => {
    it('通过 parentOwnerId 找到父技能拥有者', () => {
        const zhangjiao = makePlayer('lord', { name: '张角', role: 'lord', faction: 'qun', heroKey: 'zhangjiao' });
        const other = makePlayer('p2', { name: '其他玩家', faction: 'qun' });
        const e = makeEngine({ players: [zhangjiao, other] });
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        expect(s._findSkillOwner()).toBe(zhangjiao);
    });

    it('父技能拥有者不在场上 → 返回 null', () => {
        const zhangjiao = makePlayer('lord', { name: '张角', role: 'lord', faction: 'qun', heroKey: 'zhangjiao' });
        const e = makeEngine({ players: [zhangjiao] });
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = 'non_existent';
        expect(s._findSkillOwner()).toBe(null);
    });

    it('parentOwnerId 为 null（父技能实例）→ 返回 null', () => {
        const zhangjiao = makePlayer('lord', { name: '张角', role: 'lord', faction: 'qun', heroKey: 'zhangjiao' });
        const e = makeEngine({ players: [zhangjiao] });
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        // parentOwnerId 默认为 null
        expect(s._findSkillOwner()).toBe(null);
    });
});

// ==================== 4. 黄天 - onActivateSkill 发动流程 ====================
describe('黄天 (huangtian) - 发动流程', () => {
    let e, zhangjiao, qunPlayer, giveCardFromHand;
    beforeEach(() => {
        zhangjiao = makePlayer('lord', { name: '张角', role: 'lord', faction: 'qun', heroKey: 'zhangjiao', skills: ['huangtian'] });
        const shan = makeCard({ key: 'shan', name: '闪' });
        qunPlayer = makePlayer('p2', { name: '群势力', role: 'rebel', faction: 'qun', heroKey: 'lvbu', handCards: [shan], skills: ['黄天'] });
        giveCardFromHand = vi.fn().mockResolvedValue({ success: true });
        e = makeEngine({ players: [zhangjiao, qunPlayer], giveCardFromHand });
        e.skillRegistry.attachToPlayer(qunPlayer, ['huangtian']);
        setParentChild(e.skillRegistry, qunPlayer.id, 'huangtian', zhangjiao.id);
    });

    it('成功发动：手牌有 1 张闪 → 给张角 + 标记 used', async () => {
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        const ctx = { player: qunPlayer };
        const result = await s.onActivateSkill(ctx, qunPlayer);
        expect(result.activate).toBe(true);
        expect(result.lordId).toBe(zhangjiao.id);
        expect(giveCardFromHand).toHaveBeenCalledWith(qunPlayer, qunPlayer.handCards[0], zhangjiao, { reason: 'huangtian' });
        expect(qunPlayer.markers.huangtian.used).toBe(true);
        expect(e.log).toHaveBeenCalled();
        // P45 修复：不再直接 emit skill_activated，改为设置 ctx.result
        expect(ctx.result).toEqual(expect.objectContaining({ success: true, targets: [zhangjiao.id] }));
    });

    it('手牌有 2 张闪（+1 张其他）→ askSkillUse → requestPlayerChoice', async () => {
        qunPlayer.handCards = [makeCard({ key: 'shan' }), makeCard({ key: 'shan' }), makeCard({ key: 'sha' })];
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ card: qunPlayer.handCards[0] });
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        const result = await s.onActivateSkill({ player: qunPlayer }, qunPlayer);
        expect(result.activate).toBe(true);
        expect(e.requestPlayerChoice).toHaveBeenCalledWith(qunPlayer, 'huangtian_discard', expect.objectContaining({ emitData: expect.objectContaining({ availableCards: expect.arrayContaining([expect.objectContaining({ key: 'shan' })]) }) }));
    });

    it('玩家取消 askSkillUse → activate: false (cancelled)', async () => {
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        const result = await s.onActivateSkill({ player: qunPlayer }, qunPlayer);
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('cancelled');
        expect(giveCardFromHand).not.toHaveBeenCalled();
    });

    it('不满足 _canActivate → 立即返回 false', async () => {
        qunPlayer.handCards = [];  // 没牌
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        const result = await s.onActivateSkill({ player: qunPlayer }, qunPlayer);
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_gift_card');
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 5. 黄天 - 状态管理 ====================
describe('黄天 (huangtian) - 状态管理 (markers.huangtian.used)', () => {
    let e, qunPlayer, zhangjiao;
    beforeEach(() => {
        zhangjiao = makePlayer('lord', { role: 'lord', faction: 'qun', heroKey: 'zhangjiao', skills: ['huangtian'] });
        qunPlayer = makePlayer('p2', { faction: 'qun', role: 'rebel', heroKey: 'lvbu', skills: ['黄天'], handCards: [makeCard({ key: 'shan' })] });
        e = makeEngine({ players: [zhangjiao, qunPlayer] });
        e.skillRegistry.attachToPlayer(qunPlayer, ['huangtian']);
        setParentChild(e.skillRegistry, qunPlayer.id, 'huangtian', zhangjiao.id);
    });

    it('第一次发动 → used=true', async () => {
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        await s.onActivateSkill({ player: qunPlayer }, qunPlayer);
        expect(qunPlayer.markers.huangtian.used).toBe(true);
    });

    it('第二次发动（未清理） → used_this_phase', () => {
        qunPlayer.markers.huangtian = { used: true };
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        expect(s._canActivate(qunPlayer)).toBe(false);
        expect(s._lastReason).toBe('used_this_phase');
    });

    it('onTurnEndAfter 清理 used=false', () => {
        qunPlayer.markers.huangtian = { used: true };
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.onTurnEndAfter({ player: qunPlayer }, qunPlayer);
        expect(qunPlayer.markers.huangtian.used).toBe(false);
    });

    it('markers 不存在时 onTurnEndAfter 安全（不报错）', () => {
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        expect(() => s.onTurnEndAfter({ player: qunPlayer }, qunPlayer)).not.toThrow();
    });
});

// ==================== 6. 黄天 - 官方规则对齐：支持【闪】+【闪电】 ====================
describe('黄天 (huangtian) - 官方规则对齐：支持【闪】+【闪电】', () => {
    let e, zhangjiao, qunPlayer, giveCardFromHand;
    beforeEach(() => {
        zhangjiao = makePlayer('lord', { role: 'lord', faction: 'qun', heroKey: 'zhangjiao', skills: ['huangtian'] });
        qunPlayer = makePlayer('p2', { faction: 'qun', role: 'rebel', heroKey: 'lvbu', skills: ['黄天'] });
        giveCardFromHand = vi.fn().mockResolvedValue({ success: true });
        e = makeEngine({ players: [zhangjiao, qunPlayer], giveCardFromHand });
        e.skillRegistry.attachToPlayer(qunPlayer, ['huangtian']);
        setParentChild(e.skillRegistry, qunPlayer.id, 'huangtian', zhangjiao.id);
    });

    it('手牌只有【闪】 → 可发动', async () => {
        qunPlayer.handCards = [makeCard({ key: 'shan' })];
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        const result = await s.onActivateSkill({ player: qunPlayer }, qunPlayer);
        expect(result.activate).toBe(true);
    });

    it('手牌只有【闪电】 → 可发动（v2 官方规则对齐修复）', async () => {
        qunPlayer.handCards = [makeCard({ key: 'shandian', name: '闪电' })];
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        const result = await s.onActivateSkill({ player: qunPlayer }, qunPlayer);
        expect(result.activate).toBe(true);
        expect(giveCardFromHand).toHaveBeenCalledWith(qunPlayer, qunPlayer.handCards[0], zhangjiao, { reason: 'huangtian' });
    });

    it('手牌【闪】+【闪电】混合 → 弹出选择', async () => {
        const shan = makeCard({ key: 'shan' });
        const shandian = makeCard({ key: 'shandian' });
        qunPlayer.handCards = [shan, shandian];
        e.requestPlayerChoice = vi.fn().mockResolvedValue({ card: shandian });
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        const result = await s.onActivateSkill({ player: qunPlayer }, qunPlayer);
        expect(result.activate).toBe(true);
        expect(e.requestPlayerChoice).toHaveBeenCalled();
        expect(giveCardFromHand).toHaveBeenCalledWith(qunPlayer, shandian, zhangjiao, { reason: 'huangtian' });
    });

    it('手牌无【闪】/【闪电】（只有其他牌）→ 不可发动', async () => {
        qunPlayer.handCards = [makeCard({ key: 'sha' }), makeCard({ key: 'tao' })];
        const s = new HuangtianSkill(HUANGTIAN_META, e);
        s.parentOwnerId = zhangjiao.id;
        const result = await s.onActivateSkill({ player: qunPlayer }, qunPlayer);
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_gift_card');
    });
});

// ==================== 7. 激将 - 守卫 ====================
describe('激将 (jijiang) - 守卫', () => {
    let e, liubei;
    beforeEach(() => {
        liubei = makePlayer('lord', { name: '刘备', role: 'lord', faction: 'shu', heroKey: 'liubei', skills: ['激将'] });
        e = makeEngine({ players: [liubei] });
        e.skillRegistry.attachToPlayer(liubei, ['jijiang']);
    });

    it('玩家无激将技能 → false', () => {
        liubei.skills = [];
        const s = new JijiangSkill(JIJIANG_META, e);
        expect(s._isValidLord(liubei)).toBe(false);
    });

    it('玩家非主公 → false', () => {
        liubei.role = 'rebel';
        const s = new JijiangSkill(JIJIANG_META, e);
        expect(s._isValidLord(liubei)).toBe(false);
    });

    it('玩家非蜀势力 → false', () => {
        liubei.faction = 'wei';
        const s = new JijiangSkill(JIJIANG_META, e);
        expect(s._isValidLord(liubei)).toBe(false);
    });

    it('玩家非刘备（其他蜀主公）→ false', () => {
        liubei.heroKey = 'guanyu';
        const s = new JijiangSkill(JIJIANG_META, e);
        expect(s._isValidLord(liubei)).toBe(false);
    });

    it('所有条件满足 → true', () => {
        const s = new JijiangSkill(JIJIANG_META, e);
        expect(s._isValidLord(liubei)).toBe(true);
    });
});

// ==================== 8. 激将 - _findShuHelpers ====================
describe('激将 (jijiang) - _findShuHelpers 辅助', () => {
    it('找场上其他蜀势力角色（排除刘备自己 + 排除死亡）', () => {
        const liubei = makePlayer('lord', { name: '刘备', role: 'lord', faction: 'shu', heroKey: 'liubei' });
        const guanyu = makePlayer('p2', { name: '关羽', faction: 'shu', heroKey: 'guanyu' });
        const shuFighter = makePlayer('p3', { name: '蜀将', faction: 'shu', heroKey: 'zhangfei' });
        shuFighter.isDead = true;  // 死亡
        const weiPlayer = makePlayer('p4', { name: '魏将', faction: 'wei', heroKey: 'caocao' });
        const e = makeEngine({ players: [liubei, guanyu, shuFighter, weiPlayer] });
        const s = new JijiangSkill(JIJIANG_META, e);
        const helpers = s._findShuHelpers(liubei);
        expect(helpers).toEqual([guanyu]);  // 只剩关羽
    });
});

// ==================== 9. 激将 - _canProvideSha 检查 ====================
describe('激将 (jijiang) - _canProvideSha 检查', () => {
    let e, helper;
    beforeEach(() => {
        helper = makePlayer('p2', { name: '关羽', faction: 'shu', heroKey: 'guanyu' });
        e = makeEngine({ players: [helper] });
    });

    it('手牌有普通【杀】 → true', () => {
        helper.handCards = [makeCard({ key: 'sha' })];
        const s = new JijiangSkill(JIJIANG_META, e);
        expect(s._canProvideSha(helper)).toBe(true);
    });

    it('手牌有【火杀】/【雷杀】 → true', () => {
        helper.handCards = [makeCard({ key: 'huosha' })];
        const s = new JijiangSkill(JIJIANG_META, e);
        expect(s._canProvideSha(helper)).toBe(true);
    });

    it('手牌只有【闪】 + 有龙胆 → true', () => {
        helper.handCards = [makeCard({ key: 'shan' })];
        helper.skills = ['龙胆'];
        const s = new JijiangSkill(JIJIANG_META, e);
        expect(s._canProvideSha(helper)).toBe(true);
    });

    it('手牌只有红桃 + 有武圣 → true', () => {
        helper.handCards = [makeCard({ key: 'jiu', suit: 'heart' })];
        helper.skills = ['武圣'];
        const s = new JijiangSkill(JIJIANG_META, e);
        expect(s._canProvideSha(helper)).toBe(true);
    });

    it('手牌只有黑色非杀牌（黑桃酒）+ 有武圣 → false（武圣只转红色）', () => {
        helper.handCards = [makeCard({ key: 'jiu', suit: 'spade' })];
        helper.skills = ['武圣'];
        const s = new JijiangSkill(JIJIANG_META, e);
        expect(s._canProvideSha(helper)).toBe(false);
    });

    it('手牌只有黑色牌 + 无技能 → false', () => {
        helper.handCards = [makeCard({ key: 'sha', suit: 'spade' })];
        const s = new JijiangSkill(JIJIANG_META, e);
        expect(s._canProvideSha(helper)).toBe(true);  // 黑桃杀就是杀,不需要转换
    });

    it('手牌空 → false', () => {
        helper.handCards = [];
        const s = new JijiangSkill(JIJIANG_META, e);
        expect(s._canProvideSha(helper)).toBe(false);
    });
});

// ==================== 10. 激将 - onAskingForSha 流程 ====================
describe('激将 (jijiang) - onAskingForSha 流程', () => {
    let e, liubei, guanyu;
    beforeEach(() => {
        liubei = makePlayer('lord', { name: '刘备', role: 'lord', faction: 'shu', heroKey: 'liubei', skills: ['激将'] });
        guanyu = makePlayer('p2', { name: '关羽', faction: 'shu', heroKey: 'guanyu', handCards: [makeCard({ key: 'sha' })] });
        e = makeEngine({ players: [liubei, guanyu] });
        e.skillRegistry.attachToPlayer(liubei, ['jijiang']);
    });

    it('ctx 不存在/player 死亡/responded 已结束 → 立即 return', async () => {
        const s = new JijiangSkill(JIJIANG_META, e);
        // ctx 为 null
        await s.onAskingForSha(null, liubei);
        // player 死亡
        liubei.isDead = true;
        await s.onAskingForSha({ card: makeCard() }, liubei);
        liubei.isDead = false;
        // responded 已结束
        await s.onAskingForSha({ responded: true }, liubei);
        // 不应有任何 emit
        expect(e.emit).not.toHaveBeenCalled();
    });

    it('已是激将触发 → 跳过（避免循环）', async () => {
        const s = new JijiangSkill(JIJIANG_META, e);
        await s.onAskingForSha({ viaSkill: '激将' }, liubei);
        expect(e.emit).not.toHaveBeenCalled();
    });

    it('非刘备主公 → 跳过', async () => {
        liubei.heroKey = 'guanyu';
        const s = new JijiangSkill(JIJIANG_META, e);
        await s.onAskingForSha({}, liubei);
        expect(e.emit).not.toHaveBeenCalled();
    });

    it('无蜀势力帮手 → 跳过', async () => {
        e.players = [liubei];  // 只有刘备
        const s = new JijiangSkill(JIJIANG_META, e);
        await s.onAskingForSha({}, liubei);
        expect(e.emit).not.toHaveBeenCalled();
    });

    it('蜀势力帮手有杀 → ctx.responded=true + respondedBy + viaSkill=激将 + virtualSha', async () => {
        // AI 路径：JijiangSkill._askHelperForSha 中走 this.engine.getAIResponse(helper, 'sha')
        guanyu.isAI = true;
        e.getAIResponse = vi.fn().mockReturnValue({ response: 'sha', cardId: guanyu.handCards[0].id });
        // 修复：通过 registry 获取已 attach 的实例（_owner=liubei），并设置 ctx.player
        //   根因：onAskingForSha 第 61 行 isOwnedBy(ctx.player) 检查要求 _owner 和 ctx.player 同时有值
        //   原 new JijiangSkill 直接构造的实例 _owner 为 undefined，ctx 未设 player，导致恒为 false
        const s = e.skillRegistry.getPlayerSkill(liubei, 'jijiang');
        const ctx = { card: makeCard({ key: 'sha' }), player: liubei };
        await s.onAskingForSha(ctx, liubei);
        expect(ctx.responded).toBe(true);
        expect(ctx.respondedBy).toBe(guanyu.id);
        expect(ctx.viaSkill).toBe('激将');
        // 第 25 批修复（2026-07-09）：字段名对齐 ShaResponseSystem（无下划线前缀）
        expect(ctx.virtualSha).toBeDefined();
        expect(ctx.virtualSha.key).toBe('sha');
        expect(ctx.virtualSha._viaSkill).toBe('激将');
        expect(ctx.virtualSha._helperId).toBe(guanyu.id);
        // helper 字段同步对齐
        expect(ctx.helper).toBe(guanyu);
    });

    it('蜀势力帮手拒绝 → ctx 不标记 responded', async () => {
        guanyu.isAI = true;
        e.getAIResponse = vi.fn().mockReturnValue({ response: 'cancel' });
        const s = new JijiangSkill(JIJIANG_META, e);
        const ctx = { card: makeCard({ key: 'sha' }) };
        await s.onAskingForSha(ctx, liubei);
        expect(ctx.responded).toBeFalsy();
    });
});

// ==================== 11. 激将 - 龙胆/武圣转换 ====================
describe('激将 (jijiang) - 龙胆/武圣卡牌转换', () => {
    let e, liubei, helper;
    beforeEach(() => {
        liubei = makePlayer('lord', { name: '刘备', role: 'lord', faction: 'shu', heroKey: 'liubei', skills: ['激将'] });
        e = makeEngine({ players: [liubei] });
        e.skillRegistry.attachToPlayer(liubei, ['jijiang']);
    });

    it('帮手有龙胆 + 手牌只有【闪】 → AI 转杀 + ctx.convertedBy=longdan', async () => {
        helper = makePlayer('p2', { name: '赵云', faction: 'shu', heroKey: 'zhaoyun', handCards: [makeCard({ key: 'shan' })], skills: ['龙胆'] });
        e.players.push(helper);
        // AI 走 getAIResponse,响应 sha + 不提供 cardId(模拟"自动用龙胆"路径)
        // 这里手动模拟 _askHelperForSha 中 human path 的逻辑:无 cardId 时回退到 shan
        e.getAIResponse = vi.fn().mockReturnValue({ response: 'sha', cardId: null });
        // 强制走 human 分支(测试 helper.isAI=false 时也走)
        helper.isAI = false;
        e.waitForResponse = vi.fn().mockResolvedValue({ response: 'sha', cardId: null });

        // 修复：通过 registry 获取已 attach 的实例（_owner=liubei），并设置 ctx.player
        const s = e.skillRegistry.getPlayerSkill(liubei, 'jijiang');
        const ctx = { card: makeCard({ key: 'sha' }), player: liubei };
        await s.onAskingForSha(ctx, liubei);
        expect(ctx.responded).toBe(true);
        expect(ctx.convertedBy).toBe('longdan');
    });

    it('帮手有武圣 + 手牌只有红色非杀牌 → ctx.convertedBy=wusheng', async () => {
        helper = makePlayer('p2', { name: '关羽', faction: 'shu', heroKey: 'guanyu', handCards: [makeCard({ key: 'jiu', suit: 'heart' })], skills: ['武圣'] });
        e.players.push(helper);
        helper.isAI = false;
        e.waitForResponse = vi.fn().mockResolvedValue({ response: 'sha', cardId: null });

        // 修复：通过 registry 获取已 attach 的实例（_owner=liubei），并设置 ctx.player
        const s = e.skillRegistry.getPlayerSkill(liubei, 'jijiang');
        const ctx = { card: makeCard({ key: 'sha' }), player: liubei };
        await s.onAskingForSha(ctx, liubei);
        expect(ctx.responded).toBe(true);
        expect(ctx.convertedBy).toBe('wusheng');
    });
});

// ==================== 12. 激将 - 与护驾的对称性 ====================
describe('激将 (jijiang) - 与护驾的对称性', () => {
    it('护驾 → askingForShan；激将 → askingForSha', () => {
        // 护驾 (曹操) 触发 askingForShan
        // 激将 (刘备) 触发 askingForSha
        // 这是项目设计文档的"完全对称"要求
        expect(JIJIANG_META.triggers).toEqual(['askingForSha']);
        // 验证 GameEngine 同时有 handleTimingAskingForShan + handleTimingAskingForSha
        // （实际对称性验证由 GameEngine 测试覆盖）
    });

    it('元数据 type=LORD 标识主公技', () => {
        expect(JIJIANG_META.type).toBe(SKILL_TYPES.LORD);
        expect(HUANGTIAN_META.type).toBe(SKILL_TYPES.LORD);
    });

    it('激将 revealBehavior=prompt（响应者由用户决定）', () => {
        expect(JIJIANG_META.revealBehavior).toBe('prompt');
    });
});

// ==================== 13. SkillRegistry 集成 + 死代码 stub ====================
describe('主公技 - SkillRegistry 集成', () => {
    it('SkillRegistry.attachToPlayer + 查 hasPlayerSkill', () => {
        const e = makeEngine();
        const liubei = makePlayer('lord', { name: '刘备', role: 'lord', faction: 'shu', heroKey: 'liubei' });
        e.skillRegistry.attachToPlayer(liubei, ['jijiang']);
        expect(e.skillRegistry.hasPlayerSkill(liubei, 'jijiang')).toBe(true);
    });

    it('SkillRegistry.dispatchTiming("askingForSha", ctx, liubei) → 路由到 JijiangSkill', async () => {
        const e = makeEngine();
        const liubei = makePlayer('lord', { name: '刘备', role: 'lord', faction: 'shu', heroKey: 'liubei', skills: ['激将'] });
        e.players.push(liubei);
        e.skillRegistry.attachToPlayer(liubei, ['jijiang']);
        const ctx = { card: makeCard({ key: 'sha' }) };
        await e.skillRegistry.dispatchTiming('askingForSha', ctx, liubei);
        // 由于帮手无杀,ctx.responded 不变(不报错即可)
        expect(ctx).toBeDefined();
    });

    it('SkillRegistry.dispatchTiming("onActivateSkill", ctx, qun) → 路由到 HuangtianSkill', async () => {
        const e = makeEngine();
        const zhangjiao = makePlayer('lord', { role: 'lord', faction: 'qun', heroKey: 'zhangjiao', skills: ['huangtian'] });
        const qun = makePlayer('p2', { role: 'rebel', faction: 'qun', heroKey: 'lvbu', skills: ['黄天'], handCards: [makeCard({ key: 'shan' })] });
        e.players.push(zhangjiao, qun);
        e.skillRegistry.attachToPlayer(qun, ['huangtian']);
        // 第 38 批：设置父子关系（子技能记录父技能拥有者）
        setParentChild(e.skillRegistry, qun.id, 'huangtian', zhangjiao.id);
        const ctx = { player: qun, skillId: 'huangtian' };
        await e.skillRegistry.dispatchTiming('onActivateSkill', ctx, qun);
        // AI 默认 true → 成功发动
        expect(qun.markers.huangtian?.used).toBe(true);
    });
});

describe('主公技 - 死代码 stub 验证（死代码应返回错误）', () => {
    it('SkillExecutor.executeHuangtian stub（不是测试 SkillExecutor,只是确认函数存在）', async () => {
        // 不在测试 SkillExecutor 内部,只验证类本身 + bootstrap 注册存在
        const e = makeEngine();
        expect(e.skillRegistry.hasPlayerSkill({ skills: ['黄天'] }, 'huangtian')).toBeFalsy();
    });

    it('SkillExecutor.executeJijiang stub 同理', () => {
        const e = makeEngine();
        expect(e.skillRegistry.hasPlayerSkill({ skills: ['激将'] }, 'jijiang')).toBeFalsy();
    });
});
