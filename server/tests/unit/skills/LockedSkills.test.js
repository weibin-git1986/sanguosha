/**
 * LockedSkills.test.js
 *
 * 第 12 批迁移 5 个锁定技的综合测试（无双 / 空城 / 咆哮 / 帷幕 / 完杀）：
 * 1. 构造与元数据
 * 2. BaseSkill 统一查询接口实现
 * 3. SkillRegistry 聚合查询
 * 4. 边界与官方规则对齐
 * 5. 与 GameEngine / ShaUseSystem 集成（hasSkill 仍可用）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
    WushuangSkill, WUSHUANG_META
} from '../../../src/skills/skills/WushuangSkill.js';
import {
    KongchengSkill, KONGCHENG_META
} from '../../../src/skills/skills/KongchengSkill.js';
import {
    PaoxiaoSkill, PAOXIAO_META
} from '../../../src/skills/skills/PaoxiaoSkill.js';
import {
    WeimuSkill, WEIMU_META
} from '../../../src/skills/skills/WeimuSkill.js';
import {
    WanshaSkill, WANSHA_META
} from '../../../src/skills/skills/WanshaSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        type: opts.type || 'basic',
        suit: opts.suit || 'spade',
        rank: opts.rank || 1,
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
        hp: opts.hp ?? 3,
        maxHp: opts.maxHp ?? 4,
        handCards: opts.handCards || [makeCard()],
        skills: opts.skills || [],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillName) {
            return this.skills?.includes(skillName);
        }
    };
}

function makeEngine() {
    const e = {
        players: [],
        turnCount: 1,
        phase: 'play',
        skillMigration: { wushuang: true, kongcheng: true, paoxiao: true, weimu: true, wansha: true },
        skillRegistry: null,
        _timingHandlers: new Map(),
        registerTimingHandler(name, handler) { this._timingHandlers.set(name, handler); },
        triggerTiming: vi.fn().mockResolvedValue(undefined)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(WUSHUANG_META, WushuangSkill);
        registry.registerSkillClass(KONGCHENG_META, KongchengSkill);
        registry.registerSkillClass(PAOXIAO_META, PaoxiaoSkill);
        registry.registerSkillClass(WEIMU_META, WeimuSkill);
        registry.registerSkillClass(WANSHA_META, WanshaSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('锁定技 A 组 - 构造与元数据', () => {
    it('无双元数据正确', () => {
        expect(WUSHUANG_META.id).toBe('wushuang');
        expect(WUSHUANG_META.name).toBe('无双');
        expect(WUSHUANG_META.source).toBe(SKILL_SOURCES.HERO);
        expect(WUSHUANG_META.type).toBe('locked');
        expect(WUSHUANG_META.behavior).toBe(SKILL_BEHAVIORS.PASSIVE);
        expect(WUSHUANG_META.revealBehavior).toBe('auto');
        expect(WUSHUANG_META.triggers).toEqual([]);
    });

    it('空城元数据正确', () => {
        expect(KONGCHENG_META.id).toBe('kongcheng');
        expect(KONGCHENG_META.type).toBe('locked');
        expect(KONGCHENG_META.revealBehavior).toBe('auto');
    });

    it('咆哮元数据正确', () => {
        expect(PAOXIAO_META.id).toBe('paoxiao');
        expect(PAOXIAO_META.type).toBe('locked');
        expect(PAOXIAO_META.revealBehavior).toBe('auto');
    });

    it('帷幕元数据正确', () => {
        expect(WEIMU_META.id).toBe('weimu');
        expect(WEIMU_META.type).toBe('locked');
        expect(WEIMU_META.revealBehavior).toBe('auto');
    });

    it('完杀元数据正确', () => {
        expect(WANSHA_META.id).toBe('wansha');
        expect(WANSHA_META.type).toBe('locked');
        expect(WANSHA_META.revealBehavior).toBe('auto');
    });

    it('5 个技能全部继承 LockedSkill', () => {
        const e = makeEngine();
        expect(new WushuangSkill(WUSHUANG_META, e)).toBeDefined();
        expect(new KongchengSkill(KONGCHENG_META, e)).toBeDefined();
        expect(new PaoxiaoSkill(PAOXIAO_META, e)).toBeDefined();
        expect(new WeimuSkill(WEIMU_META, e)).toBeDefined();
        expect(new WanshaSkill(WANSHA_META, e)).toBeDefined();
    });
});

// ==================== 2. 无双 - getRequiredShanCountForSha / getRequiredShaCountForJuedou ====================
describe('无双 (wushuang) - 杀/决斗 数量', () => {
    let e, user, target;
    beforeEach(() => {
        e = makeEngine();
        user = makePlayer('p1', { skills: ['无双'] });
        target = makePlayer('p2', { skills: [] });
        e.skillRegistry.attachToPlayer(user, ['wushuang']);
    });

    it('使用【杀】 → 目标需要 2 张闪', () => {
        const count = e.skillRegistry.getRequiredShanCountForSha(user, target, makeCard({ key: 'sha' }));
        expect(count).toBe(2);
    });

    it('决斗 → 对方需要 2 张杀', () => {
        const count = e.skillRegistry.getRequiredShaCountForJuedou(target, user, makeCard({ key: 'juedou' }));
        expect(count).toBe(2);
    });

    it('无双不生效时（无该技能） → 1 张闪/1 张杀', () => {
        const plainUser = makePlayer('p3', { skills: [] });
        const plainTarget = makePlayer('p4', { skills: [] });
        e.skillRegistry.attachToPlayer(plainUser, []);
        expect(e.skillRegistry.getRequiredShanCountForSha(plainUser, plainTarget, makeCard())).toBe(1);
        expect(e.skillRegistry.getRequiredShaCountForJuedou(plainTarget, plainUser, makeCard())).toBe(1);
    });

    it('无双者已死亡 → 1 张（不生效）', () => {
        user.isDead = true;
        expect(e.skillRegistry.getRequiredShanCountForSha(user, target, makeCard())).toBe(1);
    });
});

// ==================== 3. 空城 - canBeTargetedByCard ====================
describe('空城 (kongcheng) - 目标过滤', () => {
    let e, player;
    beforeEach(() => {
        e = makeEngine();
        player = makePlayer('p1', { name: '诸葛亮', skills: ['空城'] });
        e.skillRegistry.attachToPlayer(player, ['kongcheng']);
    });

    it('无手牌 + 杀 → 过滤', () => {
        player.handCards = [];
        const result = e.skillRegistry.canBeTargetedByCard(player, 'sha', makeCard({ key: 'sha' }));
        expect(result).toBe(false);
    });

    it('无手牌 + 决斗 → 过滤', () => {
        player.handCards = [];
        const result = e.skillRegistry.canBeTargetedByCard(player, 'juedou', makeCard({ key: 'juedou' }));
        expect(result).toBe(false);
    });

    it('有手牌 + 杀 → 不过滤', () => {
        player.handCards = [makeCard()];
        const result = e.skillRegistry.canBeTargetedByCard(player, 'sha', makeCard({ key: 'sha' }));
        expect(result).toBe(true);
    });

    it('无手牌 + 过河拆桥 → 不过滤（空城只针对杀/决斗）', () => {
        player.handCards = [];
        const result = e.skillRegistry.canBeTargetedByCard(player, 'guohe', makeCard({ key: 'guohe' }));
        expect(result).toBe(true);
    });

    it('无手牌 + 无中生有 → 不过滤', () => {
        player.handCards = [];
        const result = e.skillRegistry.canBeTargetedByCard(player, 'wuzhong', makeCard({ key: 'wuzhong' }));
        expect(result).toBe(true);
    });

    it('空城者已死亡 → 不过滤（空城失效）', () => {
        player.isDead = true;
        player.handCards = [];
        const result = e.skillRegistry.canBeTargetedByCard(player, 'sha', makeCard({ key: 'sha' }));
        expect(result).toBe(true);
    });
});

// ==================== 4. 咆哮 - getShaUsageLimit ====================
describe('咆哮 (paoxiao) - 杀使用次数', () => {
    let e, player;
    beforeEach(() => {
        e = makeEngine();
        player = makePlayer('p1', { name: '张飞', skills: ['咆哮'] });
        e.skillRegistry.attachToPlayer(player, ['paoxiao']);
        // 2026-06-11 修正：咆哮是回合开始时激活的状态，需要先调 onTurnStartOn 标记
        new PaoxiaoSkill(PAOXIAO_META, e).onTurnStartOn({ player }, player);
    });

    it('出牌阶段 → Infinity', () => {
        const limit = e.skillRegistry.getShaUsageLimit(player, { phase: 'play' });
        expect(limit).toBe(Infinity);
    });

    it('非出牌阶段 → 1（标准）', () => {
        const limit = e.skillRegistry.getShaUsageLimit(player, { phase: 'draw' });
        expect(limit).toBe(1);
    });

    it('无咆哮时 → 1（标准）', () => {
        const plain = makePlayer('p2', { skills: [] });
        e.skillRegistry.attachToPlayer(plain, []);
        expect(e.skillRegistry.getShaUsageLimit(plain, { phase: 'play' })).toBe(1);
    });

    it('咆哮者已死亡 → 1（失效）', () => {
        player.isDead = true;
        expect(e.skillRegistry.getShaUsageLimit(player, { phase: 'play' })).toBe(1);
    });

    it('onTurnStartOn 标记 active', () => {
        expect(player.markers.paoxiao.active).toBe(true);
    });

    it('onTurnEndAfter 清理 active', () => {
        new PaoxiaoSkill(PAOXIAO_META, e).onTurnEndAfter({ player }, player);
        // 修复（2026-07-14）：clearMarkers 清空 markers.paoxiao 为空对象 {}
        //   与裸衣/完杀等技能统一清理风格，避免跨回合状态残留
        expect(player.markers.paoxiao).toEqual({});
    });
});

// ==================== 5. 帷幕 - canBeTargetedByCard ====================
describe('帷幕 (weimu) - 黑色锦囊过滤', () => {
    let e, player;
    beforeEach(() => {
        e = makeEngine();
        player = makePlayer('p1', { name: '贾诩', skills: ['帷幕'] });
        e.skillRegistry.attachToPlayer(player, ['weimu']);
    });

    it('黑色锦囊（黑桃）→ 过滤', () => {
        const guohe = makeCard({ key: 'guohe', type: 'trick', suit: 'spade' });
        expect(e.skillRegistry.canBeTargetedByCard(player, 'guohe', guohe)).toBe(false);
    });

    it('黑色锦囊（梅花）→ 过滤', () => {
        const guohe = makeCard({ key: 'guohe', type: 'trick', suit: 'club' });
        expect(e.skillRegistry.canBeTargetedByCard(player, 'guohe', guohe)).toBe(false);
    });

    it('红色锦囊（红桃）→ 不过滤', () => {
        const wuzhong = makeCard({ key: 'wuzhong', type: 'trick', suit: 'heart' });
        expect(e.skillRegistry.canBeTargetedByCard(player, 'wuzhong', wuzhong)).toBe(true);
    });

    it('红色锦囊（方块）→ 不过滤', () => {
        const taoyuan = makeCard({ key: 'taoyuan', type: 'trick', suit: 'diamond' });
        expect(e.skillRegistry.canBeTargetedByCard(player, 'taoyuan', taoyuan)).toBe(true);
    });

    it('杀（黑色 basic）→ 不过滤（帷幕只针对锦囊）', () => {
        const sha = makeCard({ key: 'sha', type: 'basic', suit: 'spade' });
        expect(e.skillRegistry.canBeTargetedByCard(player, 'sha', sha)).toBe(true);
    });

    it('延时锦囊（黑色）→ 过滤（v2:109 P1 bug 修复）', () => {
        const lebu = makeCard({ key: 'lebu', type: 'delayTrick', suit: 'club' });
        expect(e.skillRegistry.canBeTargetedByCard(player, 'lebu', lebu)).toBe(false);
    });

    it('延时锦囊（红色）→ 不过滤', () => {
        const shandian = makeCard({ key: 'shandian', type: 'delayTrick', suit: 'heart' });
        expect(e.skillRegistry.canBeTargetedByCard(player, 'shandian', shandian)).toBe(true);
    });

    it('帷幕者已死亡 → 不过滤（失效）', () => {
        player.isDead = true;
        const guohe = makeCard({ key: 'guohe', type: 'trick', suit: 'spade' });
        expect(e.skillRegistry.canBeTargetedByCard(player, 'guohe', guohe)).toBe(true);
    });
});

// ==================== 6. 完杀 - canRescueWithTao ====================
describe('完杀 (wansha) - 桃救援限制', () => {
    let e, wanshaOwner, other, dying;
    beforeEach(() => {
        e = makeEngine();
        wanshaOwner = makePlayer('p1', { name: '贾诩', skills: ['完杀'] });
        other = makePlayer('p2', { name: '第三方' });
        dying = makePlayer('p3', { name: '濒死角色', hp: 0 });
        e.skillRegistry.attachToPlayer(wanshaOwner, ['wansha']);
        e.players = [wanshaOwner, other, dying];
        // 2026-06-11 修正：完杀是回合开始时激活，需要先调 onTurnStartOn 标记
        new WanshaSkill(WANSHA_META, e).onTurnStartOn({ player: wanshaOwner }, wanshaOwner);
    });

    it('onTurnStartOn 标记 active', () => {
        expect(wanshaOwner.markers.wansha.active).toBe(true);
        expect(wanshaOwner.markers.wansha.owner).toBe(wanshaOwner.id);
    });

    it('onTurnEndAfter 清理 active', () => {
        new WanshaSkill(WANSHA_META, e).onTurnEndAfter({ player: wanshaOwner }, wanshaOwner);
        expect(wanshaOwner.markers.wansha.active).toBe(false);
    });

    it('完杀者自己救人 → 允许', () => {
        const result = e.skillRegistry.canRescueWithTao(wanshaOwner, dying, {});
        expect(result).toBe(true);
    });

    it('濒死角色自己救自己 → 允许', () => {
        const result = e.skillRegistry.canRescueWithTao(dying, dying, {});
        expect(result).toBe(true);
    });

    it('第三方救人 → 阻止（完杀生效）', () => {
        const result = e.skillRegistry.canRescueWithTao(other, dying, {});
        expect(result).toBe(false);
    });

    it('完杀者已死亡 → 第三方允许救人（完杀失效）', () => {
        wanshaOwner.isDead = true;
        const result = e.skillRegistry.canRescueWithTao(other, dying, {});
        expect(result).toBe(true);
    });

    it('无完杀者 → 允许（markers 未激活）', () => {
        // 清理完杀标记 → 模拟"完杀未激活"
        wanshaOwner.markers.wansha.active = false;
        const result = e.skillRegistry.canRescueWithTao(other, dying, {});
        expect(result).toBe(true);
    });
});

// ==================== 7. SkillRegistry 集成 ====================
describe('锁定技 A 组 - SkillRegistry 集成', () => {
    it('5 个技能全部注册到 SkillRegistry', () => {
        const e = makeEngine();
        expect(e.skillRegistry.has('wushuang')).toBe(true);
        expect(e.skillRegistry.has('kongcheng')).toBe(true);
        expect(e.skillRegistry.has('paoxiao')).toBe(true);
        expect(e.skillRegistry.has('weimu')).toBe(true);
        expect(e.skillRegistry.has('wansha')).toBe(true);
    });

    it('5 个技能的 META 可被 retrieve', () => {
        const e = makeEngine();
        expect(e.skillRegistry.get('wushuang').type).toBe('locked');
        expect(e.skillRegistry.get('kongcheng').type).toBe('locked');
        expect(e.skillRegistry.get('paoxiao').type).toBe('locked');
        expect(e.skillRegistry.get('weimu').type).toBe('locked');
        expect(e.skillRegistry.get('wansha').type).toBe('locked');
    });

    it('attachToPlayer 后 hasPlayerSkill 返回 true', () => {
        const e = makeEngine();
        const player = makePlayer('p1', { skills: ['无双', '空城', '咆哮'] });
        e.skillRegistry.attachToPlayer(player, ['wushuang', 'kongcheng', 'paoxiao']);
        expect(e.skillRegistry.hasPlayerSkill(player, 'wushuang')).toBe(true);
        expect(e.skillRegistry.hasPlayerSkill(player, 'kongcheng')).toBe(true);
        expect(e.skillRegistry.hasPlayerSkill(player, 'paoxiao')).toBe(true);
    });
});

// ==================== 8. AI 决策（锁定技默认 true） ====================
describe('锁定技 A 组 - AI 决策', () => {
    it('5 个技能 aiShouldActivate 全部返回 true（锁定技）', () => {
        const e = makeEngine();
        const w = new WushuangSkill(WUSHUANG_META, e);
        const k = new KongchengSkill(KONGCHENG_META, e);
        const p = new PaoxiaoSkill(PAOXIAO_META, e);
        const wm = new WeimuSkill(WEIMU_META, e);
        const wa = new WanshaSkill(WANSHA_META, e);
        expect(w.aiShouldActivate()).toEqual({ activate: true, reason: 'locked' });
        expect(k.aiShouldActivate()).toEqual({ activate: true, reason: 'locked' });
        expect(p.aiShouldActivate()).toEqual({ activate: true, reason: 'locked' });
        expect(wm.aiShouldActivate()).toEqual({ activate: true, reason: 'locked' });
        expect(wa.aiShouldActivate()).toEqual({ activate: true, reason: 'locked' });
    });
});
