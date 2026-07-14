/**
 * LuoyingSkill.test.js
 *
 * 测试 LuoyingSkill（落英）的完整功能：
 * 1. 构造与元数据
 * 2. onAfterCardDiscarded 时点逻辑
 *    - **P1 bug 修复**：[v2:228](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L228) suit 对象/字符串兼容
 *    - suit='club'（字符串）→ 触发
 *    - suit={name:'club'}（对象）→ 触发
 *    - 排除延时锦囊（lebusishu/bingliang/shandian）
 *    - 非自己弃（p.id === player.id 跳过）
 *    - 询问 → 获得弃牌堆中所有 club 牌
 * 3. AI 决策
 * 4. 与 SkillRegistry 集成
 * 5. 端到端：通过 dispatchTiming('afterCardDiscarded') 触发
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LuoyingSkill, LUOYING_META } from '../../../src/skills/skills/LuoyingSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES } from '../../../src/skills/BaseSkill.js';

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha',
        name: opts.name || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        type: opts.type || 'trick',
        suit: opts.suit !== undefined ? opts.suit : 'spade',
        toJSON: opts.toJSON || function() { return { key: this.key, name: this.name, id: this.id, suit: this.suit }; },
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead ?? false,
        hp: opts.hp ?? 4,
        handCards: opts.handCards || [],
        skills: opts.skills || ['落英'],
        markers: opts.markers || {},
        skillInstances: opts.skillInstances || new Map(),
        hasSkill(skillId) {
            return this.skills?.includes(skillId);
        }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { luoying: false },
        deck: opts.deck || { draw: vi.fn(), discardPile: opts.discardPile || [] },
        gainCardsToHandAsync: opts.gainCardsToHandAsync || vi.fn().mockResolvedValue([]),
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        log: vi.fn(),
        emit: vi.fn(),
        checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(LUOYING_META, LuoyingSkill);
    });
    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('LuoyingSkill - 构造与元数据', () => {
    it('元数据应正确（afterCardDiscarded 时点）', () => {
        expect(LUOYING_META.id).toBe('luoying');
        expect(LUOYING_META.name).toBe('落英');
        expect(LUOYING_META.source).toBe(SKILL_SOURCES.HERO);
        expect(LUOYING_META.type).toBe('active');
        expect(LUOYING_META.triggers).toEqual(['afterCardDiscarded']);
        expect(LUOYING_META.revealBehavior).toBe('prompt');
    });

    it('应继承 ActiveSkill，triggers 包含 afterCardDiscarded', () => {
        const e = makeEngine();
        const skill = new LuoyingSkill(LUOYING_META, e);
        expect(skill.id).toBe('luoying');
        expect(skill.triggers).toEqual(['afterCardDiscarded']);
    });

    it('应注册到 afterCardDiscarded 时点', () => {
        const e = makeEngine();
        e.skillRegistry.attachToPlayer(makePlayer('p1'), ['luoying']);
        expect(e.skillRegistry.getSubscribedSkillIds('afterCardDiscarded')).toContain('luoying');
    });
});

// ==================== 2. suit 兼容（P1 bug 修复）====================
describe('LuoyingSkill - suit 兼容（P1 bug 修复）', () => {
    let e, luoyingPlayer, sourcePlayer;
    beforeEach(() => {
        luoyingPlayer = makePlayer('p1', { name: '曹植', skills: ['落英'] });
        sourcePlayer = makePlayer('p2', { name: 'P2' });
        e = makeEngine({ players: [luoyingPlayer, sourcePlayer] });
    });

    it('**P1 bug 修复**：suit=\'club\'（字符串）→ 触发', async () => {
        const clubCard = makeCard({ key: 'sha', suit: 'club', id: 'c1' });
        e.deck.discardPile = [clubCard];
        await new LuoyingSkill(LUOYING_META, e).onAfterCardDiscarded({
            player: sourcePlayer, cards: [clubCard], reason: 'phase'
        }, luoyingPlayer);
        expect(e.askSkillUse).toHaveBeenCalled();
    });

    it('**P1 bug 修复**：suit={name:\'club\'}（对象）→ 触发', async () => {
        const clubCard = makeCard({ key: 'sha', suit: { name: 'club' }, id: 'c1' });
        e.deck.discardPile = [clubCard];
        await new LuoyingSkill(LUOYING_META, e).onAfterCardDiscarded({
            player: sourcePlayer, cards: [clubCard], reason: 'phase'
        }, luoyingPlayer);
        expect(e.askSkillUse).toHaveBeenCalled();
    });

    it('suit=\'spade\' → 不触发', async () => {
        const spadeCard = makeCard({ key: 'sha', suit: 'spade', id: 'c1' });
        e.deck.discardPile = [spadeCard];
        await new LuoyingSkill(LUOYING_META, e).onAfterCardDiscarded({
            player: sourcePlayer, cards: [spadeCard], reason: 'phase'
        }, luoyingPlayer);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('suit={name:\'spade\'}（对象）→ 不触发', async () => {
        const spadeCard = makeCard({ key: 'sha', suit: { name: 'spade' }, id: 'c1' });
        e.deck.discardPile = [spadeCard];
        await new LuoyingSkill(LUOYING_META, e).onAfterCardDiscarded({
            player: sourcePlayer, cards: [spadeCard], reason: 'phase'
        }, luoyingPlayer);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 3. 排除延时锦囊 ====================
describe('LuoyingSkill - 延时锦囊排除与判定牌触发（官方规则对齐 2026-07-14）', () => {
    // 官方规则对齐（2026-07-14 用户纠正）：
    //   落英可获得"其他角色弃置的牌中的梅花牌"，包括判定动作产生的梅花判定牌。
    //   但延时锦囊本身（乐不思蜀/兵粮寸断/闪电）使用完毕进入弃牌堆，
    //   不属于"弃置的梅花"，落英不应获得。
    it('lebusishu 乐不思蜀（梅花）→ 不触发（延时锦囊本身）', async () => {
        const luoyingPlayer = makePlayer('p1', { skills: ['落英'] });
        const sourcePlayer = makePlayer('p2');
        const e = makeEngine({ players: [luoyingPlayer, sourcePlayer] });
        const card = makeCard({ key: 'lebusishu', suit: 'club', id: 'c1' });
        e.deck.discardPile = [card];
        await new LuoyingSkill(LUOYING_META, e).onAfterCardDiscarded({
            player: sourcePlayer, cards: [card], reason: 'discard'
        }, luoyingPlayer);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('bingliang 兵粮寸断（梅花）→ 不触发（延时锦囊本身）', async () => {
        const luoyingPlayer = makePlayer('p1', { skills: ['落英'] });
        const sourcePlayer = makePlayer('p2');
        const e = makeEngine({ players: [luoyingPlayer, sourcePlayer] });
        const card = makeCard({ key: 'bingliang', suit: 'club', id: 'c1' });
        e.deck.discardPile = [card];
        await new LuoyingSkill(LUOYING_META, e).onAfterCardDiscarded({
            player: sourcePlayer, cards: [card], reason: 'discard'
        }, luoyingPlayer);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('shandian 闪电（梅花）→ 不触发（延时锦囊本身）', async () => {
        const luoyingPlayer = makePlayer('p1', { skills: ['落英'] });
        const sourcePlayer = makePlayer('p2');
        const e = makeEngine({ players: [luoyingPlayer, sourcePlayer] });
        const card = makeCard({ key: 'shandian', suit: 'club', id: 'c1' });
        e.deck.discardPile = [card];
        await new LuoyingSkill(LUOYING_META, e).onAfterCardDiscarded({
            player: sourcePlayer, cards: [card], reason: 'discard'
        }, luoyingPlayer);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('判定动作产生的梅花判定牌（reason=judge）→ 触发落英', async () => {
        // 官方规则对齐（2026-07-14 用户纠正）：
        //   判定动作翻出的判定牌为梅花时，落英可以获得
        const luoyingPlayer = makePlayer('p1', { skills: ['落英'] });
        const sourcePlayer = makePlayer('p2');
        const e = makeEngine({ players: [luoyingPlayer, sourcePlayer] });
        // 判定牌是普通基本牌（如梅花杀），不是延时锦囊
        const card = makeCard({ key: 'sha', suit: 'club', id: 'c1' });
        e.deck.discardPile = [card];
        await new LuoyingSkill(LUOYING_META, e).onAfterCardDiscarded({
            player: sourcePlayer, cards: [card], reason: 'judge'
        }, luoyingPlayer);
        expect(e.askSkillUse).toHaveBeenCalled();
    });

    it('延时锦囊非梅花（如黑桃）→ 不触发', async () => {
        const luoyingPlayer = makePlayer('p1', { skills: ['落英'] });
        const sourcePlayer = makePlayer('p2');
        const e = makeEngine({ players: [luoyingPlayer, sourcePlayer] });
        // 闪电♠A（黑桃）不是梅花，不应触发
        const card = makeCard({ key: 'shandian', suit: 'spade', id: 'c1' });
        e.deck.discardPile = [card];
        await new LuoyingSkill(LUOYING_META, e).onAfterCardDiscarded({
            player: sourcePlayer, cards: [card], reason: 'phase'
        }, luoyingPlayer);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 4. 排除自己弃 ====================
describe('LuoyingSkill - 排除自己弃', () => {
    it('p.id === player.id → 不触发', async () => {
        const luoyingPlayer = makePlayer('p1', { skills: ['落英'] });
        const e = makeEngine({ players: [luoyingPlayer] });
        const card = makeCard({ key: 'sha', suit: 'club', id: 'c1' });
        e.deck.discardPile = [card];
        // 自己弃的牌不触发
        await new LuoyingSkill(LUOYING_META, e).onAfterCardDiscarded({
            player: luoyingPlayer, cards: [card], reason: 'phase'
        }, luoyingPlayer);
        expect(e.askSkillUse).not.toHaveBeenCalled();
    });
});

// ==================== 5. 玩家不发动 ====================
describe('LuoyingSkill - 玩家不发动', () => {
    it('玩家不发动 → 不获得卡牌', async () => {
        const luoyingPlayer = makePlayer('p1', { skills: ['落英'] });
        const sourcePlayer = makePlayer('p2');
        const e = makeEngine({ players: [luoyingPlayer, sourcePlayer] });
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const card = makeCard({ key: 'sha', suit: 'club', id: 'c1' });
        e.deck.discardPile = [card];
        await new LuoyingSkill(LUOYING_META, e).onAfterCardDiscarded({
            player: sourcePlayer, cards: [card], reason: 'phase'
        }, luoyingPlayer);
        expect(e.gainCardsToHandAsync).not.toHaveBeenCalled();
    });
});

// ==================== 6. 发动后流程 ====================
describe('LuoyingSkill - 发动后流程', () => {
    it('发动 → 亮将 + gainCardsToHandAsync + emit skill_activated + emit card_transfer', async () => {
        const luoyingPlayer = makePlayer('p1', { skills: ['落英'] });
        const sourcePlayer = makePlayer('p2');
        const e = makeEngine({ players: [luoyingPlayer, sourcePlayer] });
        const card = makeCard({ key: 'sha', suit: 'club', id: 'c1' });
        e.deck.discardPile = [card];
        await new LuoyingSkill(LUOYING_META, e).onAfterCardDiscarded({
            player: sourcePlayer, cards: [card], reason: 'phase'
        }, luoyingPlayer);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(luoyingPlayer, '落英');
        expect(e.gainCardsToHandAsync).toHaveBeenCalledWith(luoyingPlayer, [card], expect.objectContaining({
            reason: 'luoying',
            source: 'discard',
            fromPlayer: sourcePlayer
        }));
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: luoyingPlayer.id, skillId: 'luoying'
        }));
        expect(e.emit).toHaveBeenCalledWith('card_transfer', expect.objectContaining({
            fromId: sourcePlayer.id, toId: luoyingPlayer.id, reason: 'luoying'
        }));
    });
});

// ==================== 7. AI 决策 ====================
describe('LuoyingSkill - AI 决策', () => {
    it('AI: 弃牌堆有 club 牌 → 发动', () => {
        const e = makeEngine({ discardPile: [makeCard({ key: 'sha', suit: 'club', id: 'c1' })] });
        const skill = new LuoyingSkill(LUOYING_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), {}, {});
        expect(result.activate).toBe(true);
    });

    it('AI: 弃牌堆无 club 牌 → 不发动', () => {
        const e = makeEngine({ discardPile: [makeCard({ key: 'sha', suit: 'spade' })] });
        const skill = new LuoyingSkill(LUOYING_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), {}, {});
        expect(result.activate).toBe(false);
    });

    it('AI: 弃牌堆只有梅花延时锦囊 → 不发动（延时锦囊本身不触发）', () => {
        // 官方规则对齐（2026-07-14 用户纠正）：
        //   延时锦囊本身不属于"弃置的梅花"，不触发
        const e = makeEngine({ discardPile: [makeCard({ key: 'lebusishu', suit: 'club' })] });
        const skill = new LuoyingSkill(LUOYING_META, e);
        const result = skill.aiShouldActivate(makePlayer('p1'), {}, {});
        expect(result.activate).toBe(false);
    });
});

// ==================== 8. 端到端集成 ====================
describe('LuoyingSkill - 端到端（dispatchTiming 路由）', () => {
    it('skillMigration.luoying=true + hasPlayerSkill → 走新类', async () => {
        const luoyingPlayer = makePlayer('p1', { skills: ['落英'] });
        const sourcePlayer = makePlayer('p2');
        const e = makeEngine({
            players: [luoyingPlayer, sourcePlayer],
            skillMigration: { luoying: true }
        });
        e.askSkillUse = vi.fn().mockResolvedValue(true);
        e.skillRegistry.attachToPlayer(luoyingPlayer, ['luoying']);

        const card = makeCard({ key: 'sha', suit: 'club', id: 'c1' });
        e.deck.discardPile = [card];
        await e.skillRegistry.dispatchTiming('afterCardDiscarded', {
            player: sourcePlayer, cards: [card], reason: 'phase'
        }, luoyingPlayer);
        expect(e.gainCardsToHandAsync).toHaveBeenCalled();
    });
});
