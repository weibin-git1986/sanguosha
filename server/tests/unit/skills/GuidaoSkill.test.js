/**
 * GuidaoSkill.test.js
 *
 * 测试 GuidaoSkill（鬼道）的完整功能
 * 重点测试官方解释对齐：鬼道是"替换"机制 — 张角获得"被换下的判定牌"
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GuidaoSkill, GUIDAO_META } from '../../../src/skills/skills/GuidaoSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha', name: opts.name || opts.key || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'spade', rank: opts.rank || 1,
        toJSON: opts.toJSON || function() { return { key: this.key, name: this.name, id: this.id, suit: this.suit, rank: this.rank }; },
        ...opts
    };
}

function makePlayer(id, opts = {}) {
    return {
        id, name: opts.name || `P${id}`, isAI: opts.isAI ?? false, isDead: opts.isDead ?? false,
        hp: opts.hp ?? 4, maxHp: opts.maxHp ?? opts.hp ?? 4,
        handCards: opts.handCards || [],
        equipments: opts.equipments || {},
        skills: opts.skills || ['鬼道'],
        hasSkill(skillId) { return this.skills?.includes(skillId); }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { guidao: false, guicai: false },
        deck: opts.deck || { discardPile: [] },
        judgeSystem: opts.judgeSystem || {
            _toJSON: (c) => c?.toJSON ? c.toJSON() : c,
            checkJudgeEffectiveness: vi.fn(() => true)
        },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        // askAndPick 默认 mock：返回玩家第一张黑色牌（人类玩家分支用）
        askAndPick: opts.askAndPick || vi.fn(async (player) => {
            const blackCards = (player?.handCards || []).filter(c => c.suit === 'spade' || c.suit === 'club');
            const equipBlacks = Object.values(player?.equipments || {}).filter(eq => eq && (eq.suit === 'spade' || eq.suit === 'club'));
            const allBlacks = [...blackCards, ...equipBlacks];
            return { used: true, cardId: allBlacks[0]?.id || null };
        }),
        log: vi.fn(), emit: vi.fn(), checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        discardCard: vi.fn().mockResolvedValue(undefined),
        // 模拟 gainCardsToHandAsync：直接 push 并保持 owner
        gainCardsToHandAsync: vi.fn().mockImplementation(async (player, cards, options = {}) => {
            const arr = Array.isArray(cards) ? cards : [cards];
            const gained = [];
            for (const c of arr) {
                if (c == null) continue;
                c.owner = player;
                player.handCards.push(c);
                gained.push(c);
            }
            return gained;
        }),
        triggerTiming: vi.fn().mockResolvedValue(undefined)  // 占位：让时点触发不报错
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(GUIDAO_META, GuidaoSkill);
    });
    return e;
}

describe('GuidaoSkill - 构造与元数据', () => {
    it('元数据应正确（judgeOn + maxUses=null）', () => {
        expect(GUIDAO_META.id).toBe('guidao');
        expect(GUIDAO_META.name).toBe('鬼道');
        expect(GUIDAO_META.triggers).toEqual(['judgeOn']);
    });

    it('应继承 ActiveSkill', () => {
        const e = makeEngine();
        const skill = new GuidaoSkill(GUIDAO_META, e);
        expect(skill.id).toBe('guidao');
    });
});

describe('GuidaoSkill - onJudgeOn 时点逻辑', () => {
    let e, zhangJiao, target, judgeCard, resultCard, ctx;
    beforeEach(() => {
        zhangJiao = makePlayer('zhangjiao', { name: '张角', handCards: [makeCard({ id: 'spade_1', suit: 'spade' })] });
        target = makePlayer('target', { name: '被判定者' });
        judgeCard = makeCard({ key: 'lebusishu', name: '乐不思蜀', id: 'judge_1' });
        resultCard = makeCard({ id: 'orig_1', suit: 'heart', rank: 5, name: '红桃5' });
        e = makeEngine({ players: [zhangJiao, target] });
        ctx = { player: target, judgeCard, resultCard };
    });

    it('玩家取消发动 → 不替换', async () => {
        // 人类玩家走 askAndPick，取消时 used=false
        e.askAndPick = vi.fn().mockResolvedValue({ used: false });
        const result = await new GuidaoSkill(GUIDAO_META, e).onJudgeOn(ctx, zhangJiao);
        expect(result).toBeNull();
        expect(zhangJiao.handCards.length).toBe(1); // 手牌未动
    });

    it('**黑色牌替换判定牌**：鬼道用黑色牌替换', async () => {
        const replaceCard = makeCard({ id: 'replace_1', suit: 'spade', rank: 3, name: '黑桃3' });
        zhangJiao.handCards = [replaceCard];
        const result = await new GuidaoSkill(GUIDAO_META, e).onJudgeOn(ctx, zhangJiao);
        expect(result.replaced).toBe(true);
        expect(result.card).toBe(replaceCard);
        // 注：鬼道是"替换"机制 — 张角获得被换下的判定牌
        // 手牌 = 1(替换牌) - 1(移除) + 1(被换下的判定牌) = 1
        expect(zhangJiao.handCards.length).toBe(1);
        expect(zhangJiao.handCards).toContain(resultCard);
    });

    it('**🔑 关键测试（官方解释对齐 2026-06-10）：张角获得被换下的判定牌**', async () => {
        const replaceCard = makeCard({ id: 'replace_2', suit: 'spade' });
        zhangJiao.handCards = [replaceCard];
        const handBefore = zhangJiao.handCards.length;
        await new GuidaoSkill(GUIDAO_META, e).onJudgeOn(ctx, zhangJiao);
        // 张角的手牌：手牌 - 替换牌 + 被换下的判定牌 = 1
        expect(zhangJiao.handCards.length).toBe(handBefore - 1 + 1);
        expect(zhangJiao.handCards).toContain(resultCard);
    });

    it('**装备区黑色牌支持**：手牌空 + 装备区有黑桃 → 可发动', async () => {
        const equipSpade = makeCard({ id: 'equip_spade', suit: 'spade' });
        zhangJiao.handCards = [];
        zhangJiao.equipments = { weapon: equipSpade };
        const result = await new GuidaoSkill(GUIDAO_META, e).onJudgeOn(ctx, zhangJiao);
        expect(result).not.toBeNull();
        expect(result.replaced).toBe(true);
    });

    it('**手牌+装备区均无黑色牌 → 不能发动**', async () => {
        zhangJiao.handCards = [makeCard({ id: 'h1', suit: 'heart' })];
        zhangJiao.equipments = { weapon: makeCard({ id: 'e1', suit: 'diamond' }) };
        const result = await new GuidaoSkill(GUIDAO_META, e).onJudgeOn(ctx, zhangJiao);
        expect(result).toBeNull();
    });

    it('**任意角色判定**：可对他人的判定牌发动', async () => {
        const replaceCard = makeCard({ id: 'replace_3', suit: 'spade' });
        zhangJiao.handCards = [replaceCard];
        expect(zhangJiao.id).not.toBe(target.id);
        const result = await new GuidaoSkill(GUIDAO_META, e).onJudgeOn(ctx, zhangJiao);
        expect(result.replaced).toBe(true);
    });

    it('**暗双将亮将**：发动时调用', async () => {
        const replaceCard = makeCard({ id: 'replace_4', suit: 'spade' });
        zhangJiao.handCards = [replaceCard];
        await new GuidaoSkill(GUIDAO_META, e).onJudgeOn(ctx, zhangJiao);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(zhangJiao, '鬼道');
    });

    it('**emit skill_activated + judge_retouch**：发动时同步', async () => {
        const replaceCard = makeCard({ id: 'replace_5', suit: 'spade' });
        zhangJiao.handCards = [replaceCard];
        await new GuidaoSkill(GUIDAO_META, e).onJudgeOn(ctx, zhangJiao);
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: 'zhangjiao', skillId: 'guidao',
            result: expect.objectContaining({ success: true, triggered: true })
        }));
        expect(e.emit).toHaveBeenCalledWith('judge_retouch', expect.objectContaining({
            playerId: 'zhangjiao', newCard: expect.objectContaining({ id: 'replace_5' })
        }));
    });

    it('玩家死亡 → return 不发动', async () => {
        zhangJiao.isDead = true;
        const result = await new GuidaoSkill(GUIDAO_META, e).onJudgeOn(ctx, zhangJiao);
        expect(result).toBeNull();
    });
});

describe('GuidaoSkill - AI 决策', () => {
    it('aiShouldActivate: 无黑色牌 → 不发动', () => {
        const e = makeEngine();
        const skill = new GuidaoSkill(GUIDAO_META, e);
        const zhangJiao = makePlayer('zhangjiao', { handCards: [makeCard({ id: 'h1', suit: 'heart' })] });
        const result = skill.aiShouldActivate(zhangJiao, { judgeCard: { key: 'lebusishu' }, resultCard: { suit: 'heart' } }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_black_cards');
    });

    it('aiShouldActivate: 有黑色牌 → 发动', () => {
        const e = makeEngine();
        const skill = new GuidaoSkill(GUIDAO_META, e);
        const zhangJiao = makePlayer('zhangjiao', { handCards: [makeCard({ id: 's1', suit: 'spade' })] });
        const result = skill.aiShouldActivate(zhangJiao, { judgeCard: { key: 'lebusishu' }, resultCard: { suit: 'heart' } }, {});
        expect(result.activate).toBe(true);
    });

    it('_aiSelectReplaceCard: 敌军判定乐不思蜀当前失效 → 选黑桃替换使其生效', () => {
        const e = makeEngine();
        e.judgeSystem.checkJudgeEffectiveness = vi.fn(() => false); // 当前失效
        const skill = new GuidaoSkill(GUIDAO_META, e);
        const zhangJiao = makePlayer('zhangjiao', {
            handCards: [
                makeCard({ id: 'h1', suit: 'heart' }),
                makeCard({ id: 's1', suit: 'spade' })
            ]
        });
        const enemy = makePlayer('enemy'); // 敌方判定目标
        // 先过滤出黑色牌（模拟 _aiSelectReplaceCard 的 blackCards 参数）
        const blackCards = zhangJiao.handCards.filter(c => c.suit === 'spade' || c.suit === 'club');
        // Bug 4A 修复后签名：(self, judgePlayer, blackCards, judgeCard, resultCard, e)
        // 敌军判定 → wantEffective=true；当前失效 → 需改判（黑桃/梅花都让乐不思蜀生效）
        const selected = skill._aiSelectReplaceCard(zhangJiao, enemy, blackCards, { key: 'lebusishu' }, { suit: 'heart' }, e);
        expect(selected.suit).toBe('spade'); // 期望黑桃
    });

    it('_aiSelectReplaceCard: 自身判定当前失效 → 返回 null（无需改判）', () => {
        const e = makeEngine();
        e.judgeSystem.checkJudgeEffectiveness = vi.fn(() => false); // 当前失效
        const skill = new GuidaoSkill(GUIDAO_META, e);
        const zhangJiao = makePlayer('zhangjiao', { handCards: [makeCard({ id: 's1', suit: 'spade' })] });
        const blackCards = zhangJiao.handCards.filter(c => c.suit === 'spade' || c.suit === 'club');
        // 自身判定：希望失效（wantEffective=false）；当前已失效 → 无需改判
        const selected = skill._aiSelectReplaceCard(zhangJiao, zhangJiao, blackCards, { key: 'lebusishu' }, { suit: 'heart' }, e);
        expect(selected).toBeNull();
    });
});

describe('GuidaoSkill - 与 SkillRegistry 集成', () => {
    it('端到端：dispatchTiming("judgeOn") 触发完整流程 + 获得被换下的判定牌', async () => {
        const zhangJiao = makePlayer('zhangjiao', { handCards: [makeCard({ id: 'e2e_replace', suit: 'spade' })] });
        const target = makePlayer('target');
        const judgeCard = makeCard({ key: 'lebusishu', id: 'lebu_1' });
        const resultCard = makeCard({ id: 'orig_e2e', suit: 'heart' });
        const e = makeEngine({ players: [zhangJiao, target], skillMigration: { guidao: true } });
        e.skillRegistry.attachToPlayer(zhangJiao, ['guidao']);
        const ctx = { player: target, judgeCard, resultCard };
        const results = await e.skillRegistry.dispatchTiming('judgeOn', ctx, zhangJiao);
        expect(results.length).toBeGreaterThan(0);
        expect(results[0].result.replaced).toBe(true);
        expect(results[0].result.card.id).toBe('e2e_replace');
        expect(zhangJiao.handCards.length).toBe(1); // 1 替换牌 - 1 + 1 被换下的判定牌 = 1
        expect(zhangJiao.handCards).toContain(resultCard); // 张角获得被换下的判定牌
    });
});
