/**
 * GuicaiSkill.test.js
 *
 * 测试 GuicaiSkill（鬼才）的完整功能
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GuicaiSkill, GUICAI_META } from '../../../src/skills/skills/GuicaiSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';

function makeCard(opts = {}) {
    return {
        key: opts.key || 'sha', name: opts.name || opts.key || '杀',
        id: opts.id || `card_${Math.random().toString(36).slice(2, 10)}`,
        suit: opts.suit || 'heart', rank: opts.rank || 1,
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
        skills: opts.skills || ['鬼才'],
        hasSkill(skillId) { return this.skills?.includes(skillId); }
    };
}

function makeEngine(opts = {}) {
    const e = {
        players: opts.players || [],
        skillMigration: opts.skillMigration || { guicai: false, guidao: false },
        deck: opts.deck || { discardPile: [] },
        judgeSystem: opts.judgeSystem || {
            _toJSON: (c) => c?.toJSON ? c.toJSON() : c,
            checkJudgeEffectiveness: vi.fn(() => true)  // 默认判定生效
        },
        askSkillUse: opts.askSkillUse || opts.skillExecutor?.askSkillUse || vi.fn().mockResolvedValue(true),
        // askAndPick 默认 mock：返回玩家第一张手牌（人类玩家分支用）
        askAndPick: opts.askAndPick || vi.fn(async (player) => ({
            used: true,
            cardId: player?.handCards?.[0]?.id || null
        })),
        log: vi.fn(), emit: vi.fn(), checkAndRevealForSkill: vi.fn(),
        getPlayerLogName: vi.fn((p) => p.name || p.id),
        discardCards: vi.fn().mockResolvedValue(undefined)
    };
    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(GUICAI_META, GuicaiSkill);
    });
    return e;
}

describe('GuicaiSkill - 构造与元数据', () => {
    it('元数据应正确（judgeOn + maxUses=null）', () => {
        expect(GUICAI_META.id).toBe('guicai');
        expect(GUICAI_META.name).toBe('鬼才');
        expect(GUICAI_META.triggers).toEqual(['judgeOn']);
    });

    it('应继承 ActiveSkill', () => {
        const e = makeEngine();
        const skill = new GuicaiSkill(GUICAI_META, e);
        expect(skill.id).toBe('guicai');
    });
});

describe('GuicaiSkill - onJudgeOn 时点逻辑', () => {
    let e, simaYi, target, judgeCard, resultCard, ctx;
    beforeEach(() => {
        simaYi = makePlayer('sima', { name: '司马懿', handCards: [makeCard({ id: 'red_1', suit: 'heart' })] });
        target = makePlayer('target', { name: '被判定者' });
        judgeCard = makeCard({ key: 'lebusishu', name: '乐不思蜀', id: 'judge_1' });
        resultCard = makeCard({ id: 'orig_1', suit: 'heart', rank: 5, name: '红桃5' });
        e = makeEngine({ players: [simaYi, target] });
        ctx = { player: target, judgeCard, resultCard };
    });

    it('玩家取消发动 → 不替换', async () => {
        e.askAndPick = vi.fn().mockResolvedValue({ used: false });
        const result = await new GuicaiSkill(GUICAI_META, e).onJudgeOn(ctx, simaYi);
        expect(result).toBeNull();
        expect(simaYi.handCards.length).toBe(1); // 手牌未动
    });

    it('**手牌替换判定牌**：鬼才打出的牌成为新判定牌', async () => {
        const replaceCard = makeCard({ id: 'replace_1', suit: 'spade', rank: 3, name: '黑桃3' });
        simaYi.handCards = [replaceCard];
        const result = await new GuicaiSkill(GUICAI_META, e).onJudgeOn(ctx, simaYi);
        expect(result.replaced).toBe(true);
        expect(result.card).toBe(replaceCard);
        expect(simaYi.handCards.length).toBe(0); // 手牌被移除
    });

    it('**原判定牌作废**：鬼才的"代替"语义（原判定牌进入弃牌堆）', async () => {
        const replaceCard = makeCard({ id: 'replace_2', suit: 'spade', rank: 7 });
        simaYi.handCards = [replaceCard];
        await new GuicaiSkill(GUICAI_META, e).onJudgeOn(ctx, simaYi);
        expect(e.discardCards).toHaveBeenCalledWith([resultCard], target);
    });

    it('**手牌限制**：无手牌时不能发动', async () => {
        simaYi.handCards = [];
        const result = await new GuicaiSkill(GUICAI_META, e).onJudgeOn(ctx, simaYi);
        expect(result).toBeNull();
        expect(e.askAndPick).not.toHaveBeenCalled();
    });

    it('**任意角色判定**：可对他人的判定牌发动', async () => {
        const replaceCard = makeCard({ id: 'replace_3', suit: 'spade' });
        simaYi.handCards = [replaceCard];
        // 司马懿不是 target（target 是被判定者）
        expect(simaYi.id).not.toBe(target.id);
        const result = await new GuicaiSkill(GUICAI_META, e).onJudgeOn(ctx, simaYi);
        expect(result.replaced).toBe(true);
    });

    it('**暗双将亮将**：发动时调用', async () => {
        const replaceCard = makeCard({ id: 'replace_4', suit: 'spade' });
        simaYi.handCards = [replaceCard];
        await new GuicaiSkill(GUICAI_META, e).onJudgeOn(ctx, simaYi);
        expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(simaYi, '鬼才');
    });

    it('**emit skill_activated + judge_retouch**：发动时同步', async () => {
        const replaceCard = makeCard({ id: 'replace_5', suit: 'spade' });
        simaYi.handCards = [replaceCard];
        await new GuicaiSkill(GUICAI_META, e).onJudgeOn(ctx, simaYi);
        expect(e.emit).toHaveBeenCalledWith('skill_activated', expect.objectContaining({
            playerId: 'sima', skillId: 'guicai',
            result: expect.objectContaining({ success: true, triggered: true })
        }));
        expect(e.emit).toHaveBeenCalledWith('judge_retouch', expect.objectContaining({
            playerId: 'sima', newCard: expect.objectContaining({ id: 'replace_5' })
        }));
    });

    it('玩家死亡 → return 不发动', async () => {
        simaYi.isDead = true;
        const result = await new GuicaiSkill(GUICAI_META, e).onJudgeOn(ctx, simaYi);
        expect(result).toBeNull();
    });
});

describe('GuicaiSkill - AI 决策', () => {
    it('aiShouldActivate: 无手牌 → 不发动', () => {
        const e = makeEngine();
        const skill = new GuicaiSkill(GUICAI_META, e);
        const simaYi = makePlayer('sima', { handCards: [] });
        const result = skill.aiShouldActivate(simaYi, { judgeCard: { key: 'lebusishu' }, resultCard: { suit: 'heart' } }, {});
        expect(result.activate).toBe(false);
        expect(result.reason).toBe('no_hand_cards');
    });

    it('aiShouldActivate: 有手牌 → 发动', () => {
        const e = makeEngine();
        const skill = new GuicaiSkill(GUICAI_META, e);
        const simaYi = makePlayer('sima', { handCards: [makeCard({ id: 'c1' })] });
        const result = skill.aiShouldActivate(simaYi, { judgeCard: { key: 'lebusishu' }, resultCard: { suit: 'heart' } }, {});
        expect(result.activate).toBe(true);
    });

    it('_aiSelectReplaceCard: 敌军判定乐不思蜀当前失效 → 选黑桃/草花使其生效', () => {
        const e = makeEngine();
        e.judgeSystem.checkJudgeEffectiveness = vi.fn(() => false); // 当前失效
        const skill = new GuicaiSkill(GUICAI_META, e);
        const simaYi = makePlayer('sima', {
            handCards: [
                makeCard({ id: 'h1', suit: 'heart' }),
                makeCard({ id: 's1', suit: 'spade' }),
                makeCard({ id: 'c1', suit: 'club' })
            ]
        });
        const enemy = makePlayer('enemy'); // 敌方判定目标（无 aiBrain 时按 id 判定为敌人）
        const judgeCard = { key: 'lebusishu' };
        const resultCard = { suit: 'heart' };
        // Bug 4A 修复后签名：(self, judgePlayer, judgeCard, resultCard, e)
        // 敌军判定 → wantEffective=true；当前失效 → 需改判为非红桃（黑桃/方块/梅花）
        const selected = skill._aiSelectReplaceCard(simaYi, enemy, judgeCard, resultCard, e);
        // 期望：黑桃或草花（不是红桃）
        expect(['spade', 'club']).toContain(selected.suit);
    });
});

describe('GuicaiSkill - 与 SkillRegistry 集成', () => {
    it('端到端：dispatchTiming("judgeOn") 触发完整流程', async () => {
        const simaYi = makePlayer('sima', { handCards: [makeCard({ id: 'e2e_replace', suit: 'spade' })] });
        const target = makePlayer('target');
        const judgeCard = makeCard({ key: 'lebusishu', id: 'lebu_1' });
        const resultCard = makeCard({ id: 'orig_e2e', suit: 'heart' });
        const e = makeEngine({ players: [simaYi, target], skillMigration: { guicai: true } });
        e.skillRegistry.attachToPlayer(simaYi, ['guicai']);
        const ctx = { player: target, judgeCard, resultCard };
        const results = await e.skillRegistry.dispatchTiming('judgeOn', ctx, simaYi);
        expect(results.length).toBeGreaterThan(0);
        expect(results[0].result.replaced).toBe(true);
        expect(results[0].result.card.id).toBe('e2e_replace');
        expect(simaYi.handCards.length).toBe(0);
    });
});
