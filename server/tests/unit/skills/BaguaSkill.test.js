/**
 * BaguaSkill.test.js
 *
 * 八卦阵技能集成测试：验证真实 SkillRegistry + BaguaSkill + producingShan 时点的完整路由链。
 *
 * 测试背景（2026-06-27）：
 *   用户报告联机模式下 AI 装备八卦阵后被杀时不触发。静态代码检查全部正确，
 *   本测试用真实 SkillRegistry + BaguaSkill 验证动态路由是否真的生效。
 *
 * 测试链路：
 *   skillRegistry.dispatchTiming('producingShan', ctx, player)
 *     → BaguaSkill.onProducingShan(ctx, player)
 *       → e.askSkillUse(player, {responseType:'bagua'})  (AI 直接 return true)
 *       → e.performJudge(player, baguaJudgeCard)
 *       → 红色 → ctx.responded=true, ctx.virtualShan=..., ctx.viaSkill='bagua'
 *       → 黑色 → 返回（ctx.responded 仍为 false）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BaguaSkill, BAGUA_META } from '../../../src/skills/equipment/BaguaSkill.js';
import { SkillRegistry } from '../../../src/skills/SkillRegistry.js';
import { SKILL_SOURCES, SKILL_TYPES } from '../../../src/skills/BaseSkill.js';

// ==================== 测试辅助 ====================
function makePlayer(id, opts = {}) {
    return {
        id,
        name: opts.name || `P${id}`,
        isAI: opts.isAI ?? false,
        isDead: opts.isDead || false,
        hp: opts.hp ?? 3,
        maxHp: opts.maxHp ?? 3,
        handCards: opts.handCards || [],
        equipments: opts.equipments || { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        skills: opts.skills || [],
        skillInstances: opts.skillInstances || new Map(),
        markers: opts.markers || {},
        hasSkill(name) { return this.skills?.includes(name); }
    };
}

function makeEngine(opts = {}) {
    const players = opts.players || [];
    const judgeResult = opts.judgeResult || { suit: 'heart', rank: 5, name: '桃', key: 'tao' };

    const e = {
        players,
        log: vi.fn(),
        emit: vi.fn(),
        sleep: vi.fn().mockResolvedValue(undefined),
        getPlayerLogName: vi.fn((p) => `[${p.name}]`),
        // askSkillUse: AI 直接返回 true（复刻 GameEngine.askSkillUse 的 isAI 分支）
        askSkillUse: vi.fn().mockImplementation(async (player) => {
            if (player?.isAI) return true;
            return false;
        }),
        // performJudge: 返回可控的判定牌
        performJudge: vi.fn().mockResolvedValue(judgeResult),
        checkAndRevealForSkill: vi.fn(),
        triggerTiming: vi.fn().mockResolvedValue(undefined),
    };

    e.skillRegistry = new SkillRegistry(e);
    e.skillRegistry.bootstrap((registry) => {
        registry.registerSkillClass(BAGUA_META, BaguaSkill);
    });

    return e;
}

// ==================== 1. 构造与元数据 ====================
describe('八卦阵 (bagua) - 构造与元数据', () => {
    it('BAGUA_META 元数据正确', () => {
        expect(BAGUA_META.id).toBe('bagua');
        expect(BAGUA_META.name).toBe('八卦阵');
        expect(BAGUA_META.source).toBe(SKILL_SOURCES.EQUIPMENT);
        expect(BAGUA_META.type).toBe(SKILL_TYPES.NORMAL);
        expect(BAGUA_META.triggers).toEqual(['producingShan']);
    });

    it('BaguaSkill 实例构造正常', () => {
        const e = makeEngine();
        const skill = new BaguaSkill(BAGUA_META, e);
        expect(skill.id).toBe('bagua');
        expect(skill.engine).toBe(e);
        expect(skill.triggers).toEqual(['producingShan']);
    });

    it('isEquipped 检查 armor.key === bagua', () => {
        const e = makeEngine();
        const skill = new BaguaSkill(BAGUA_META, e);
        const equipped = makePlayer('p1', { equipments: { armor: { key: 'bagua', name: '八卦阵' } } });
        const notEquipped = makePlayer('p2', { equipments: { armor: null } });
        const otherArmor = makePlayer('p3', { equipments: { armor: { key: 'tengjia', name: '藤甲' } } });
        expect(skill.isEquipped(equipped)).toBe(true);
        expect(skill.isEquipped(notEquipped)).toBe(false);
        expect(skill.isEquipped(otherArmor)).toBe(false);
    });
});

// ==================== 2. SkillRegistry 集成 ====================
describe('八卦阵 (bagua) - SkillRegistry 集成', () => {
    it('addSkillToPlayer + hasPlayerSkill', () => {
        const e = makeEngine();
        const player = makePlayer('p1');
        e.skillRegistry.addSkillToPlayer(player, 'bagua');
        expect(e.skillRegistry.hasPlayerSkill(player, 'bagua')).toBe(true);
    });

    it('dispatchTiming("producingShan") 路由到 BaguaSkill.onProducingShan', async () => {
        const e = makeEngine({ judgeResult: { suit: 'heart', rank: 5, name: '桃', key: 'tao' } });
        const aiPlayer = makePlayer('p1', {
            isAI: true,
            equipments: { armor: { key: 'bagua', name: '八卦阵' } }
        });
        e.skillRegistry.addSkillToPlayer(aiPlayer, 'bagua');

        const ctx = { player: aiPlayer, responded: false, virtualShan: null };
        await e.skillRegistry.dispatchTiming('producingShan', ctx, aiPlayer);

        // 验证 askSkillUse 被调用（AI 必然发动）
        expect(e.askSkillUse).toHaveBeenCalledWith(aiPlayer, expect.objectContaining({
            responseType: 'bagua',
            skillName: '八卦阵'
        }));
        // 验证 performJudge 被调用
        expect(e.performJudge).toHaveBeenCalledWith(aiPlayer, expect.objectContaining({ key: 'bagua' }));
        // 红色判定 → ctx.responded = true
        expect(ctx.responded).toBe(true);
        expect(ctx.virtualShan).toBeTruthy();
        expect(ctx.viaSkill).toBe('bagua');
    });

    it('未装备八卦阵时 dispatchTiming 不触发', async () => {
        const e = makeEngine();
        const aiPlayer = makePlayer('p1', {
            isAI: true,
            equipments: { armor: null }  // 未装备
        });
        e.skillRegistry.addSkillToPlayer(aiPlayer, 'bagua');

        const ctx = { player: aiPlayer, responded: false, virtualShan: null };
        await e.skillRegistry.dispatchTiming('producingShan', ctx, aiPlayer);

        // isEquipped 返回 false → dispatchTiming 跳过
        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(ctx.responded).toBe(false);
    });
});

// ==================== 3. 判定结果 ====================
describe('八卦阵 (bagua) - 判定结果', () => {
    it('红色判定（heart）→ 成功出闪', async () => {
        const e = makeEngine({ judgeResult: { suit: 'heart', rank: 5, name: '桃', key: 'tao' } });
        const aiPlayer = makePlayer('p1', {
            isAI: true,
            equipments: { armor: { key: 'bagua', name: '八卦阵' } }
        });
        e.skillRegistry.addSkillToPlayer(aiPlayer, 'bagua');

        const ctx = { player: aiPlayer, responded: false, virtualShan: null };
        await e.skillRegistry.dispatchTiming('producingShan', ctx, aiPlayer);

        expect(ctx.responded).toBe(true);
        expect(ctx.virtualShan).toMatchObject({ key: 'shan', name: '闪', _virtual: true, _viaSkill: '八卦阵' });
        expect(ctx.viaSkill).toBe('bagua');
    });

    it('红色判定（diamond）→ 成功出闪', async () => {
        const e = makeEngine({ judgeResult: { suit: 'diamond', rank: 5, name: '闪', key: 'shan' } });
        const aiPlayer = makePlayer('p1', {
            isAI: true,
            equipments: { armor: { key: 'bagua', name: '八卦阵' } }
        });
        e.skillRegistry.addSkillToPlayer(aiPlayer, 'bagua');

        const ctx = { player: aiPlayer, responded: false, virtualShan: null };
        await e.skillRegistry.dispatchTiming('producingShan', ctx, aiPlayer);

        expect(ctx.responded).toBe(true);
    });

    it('黑色判定（spade）→ 失败，不出闪', async () => {
        const e = makeEngine({ judgeResult: { suit: 'spade', rank: 7, name: '杀', key: 'sha' } });
        const aiPlayer = makePlayer('p1', {
            isAI: true,
            equipments: { armor: { key: 'bagua', name: '八卦阵' } }
        });
        e.skillRegistry.addSkillToPlayer(aiPlayer, 'bagua');

        const ctx = { player: aiPlayer, responded: false, virtualShan: null };
        await e.skillRegistry.dispatchTiming('producingShan', ctx, aiPlayer);

        // 黑色 → 不设置 responded
        expect(ctx.responded).toBe(false);
        expect(ctx.virtualShan).toBeNull();
    });

    it('黑色判定（club）→ 失败，不出闪', async () => {
        const e = makeEngine({ judgeResult: { suit: 'club', rank: 3, name: '杀', key: 'sha' } });
        const aiPlayer = makePlayer('p1', {
            isAI: true,
            equipments: { armor: { key: 'bagua', name: '八卦阵' } }
        });
        e.skillRegistry.addSkillToPlayer(aiPlayer, 'bagua');

        const ctx = { player: aiPlayer, responded: false, virtualShan: null };
        await e.skillRegistry.dispatchTiming('producingShan', ctx, aiPlayer);

        expect(ctx.responded).toBe(false);
    });
});

// ==================== 4. 守卫条件 ====================
describe('八卦阵 (bagua) - 守卫条件', () => {
    it('ctx.responded=true 时不触发（一次响应仅一次）', async () => {
        const e = makeEngine();
        const aiPlayer = makePlayer('p1', {
            isAI: true,
            equipments: { armor: { key: 'bagua', name: '八卦阵' } }
        });
        e.skillRegistry.addSkillToPlayer(aiPlayer, 'bagua');

        const ctx = { player: aiPlayer, responded: true, virtualShan: null };
        await e.skillRegistry.dispatchTiming('producingShan', ctx, aiPlayer);

        expect(e.askSkillUse).not.toHaveBeenCalled();
        expect(e.performJudge).not.toHaveBeenCalled();
    });

    it('玩家死亡时不触发', async () => {
        const e = makeEngine();
        const aiPlayer = makePlayer('p1', {
            isAI: true,
            isDead: true,
            equipments: { armor: { key: 'bagua', name: '八卦阵' } }
        });
        e.skillRegistry.addSkillToPlayer(aiPlayer, 'bagua');

        const ctx = { player: aiPlayer, responded: false, virtualShan: null };
        await e.skillRegistry.dispatchTiming('producingShan', ctx, aiPlayer);

        expect(e.askSkillUse).not.toHaveBeenCalled();
    });

    it('askSkillUse 返回 false 时不判定', async () => {
        const e = makeEngine();
        // 覆盖 askSkillUse 为返回 false（模拟玩家选择不发动）
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const aiPlayer = makePlayer('p1', {
            isAI: true,
            equipments: { armor: { key: 'bagua', name: '八卦阵' } }
        });
        e.skillRegistry.addSkillToPlayer(aiPlayer, 'bagua');

        const ctx = { player: aiPlayer, responded: false, virtualShan: null };
        await e.skillRegistry.dispatchTiming('producingShan', ctx, aiPlayer);

        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.performJudge).not.toHaveBeenCalled();
        expect(ctx.responded).toBe(false);
    });
});

// ==================== 5. AI vs 人类 ====================
describe('八卦阵 (bagua) - AI 决策', () => {
    it('AI 玩家被杀时 askSkillUse 返回 true（必然发动）', async () => {
        const e = makeEngine({ judgeResult: { suit: 'heart', rank: 5, name: '桃', key: 'tao' } });
        const aiPlayer = makePlayer('p1', {
            isAI: true,
            equipments: { armor: { key: 'bagua', name: '八卦阵' } }
        });
        e.skillRegistry.addSkillToPlayer(aiPlayer, 'bagua');

        const ctx = { player: aiPlayer, responded: false, virtualShan: null };
        await e.skillRegistry.dispatchTiming('producingShan', ctx, aiPlayer);

        // AI 必然发动
        expect(e.askSkillUse).toHaveBeenCalled();
        const askCall = e.askSkillUse.mock.calls[0];
        expect(askCall[0]).toBe(aiPlayer);
        expect(askCall[1].responseType).toBe('bagua');
        // 判定执行
        expect(e.performJudge).toHaveBeenCalled();
    });

    it('人类玩家 askSkillUse 返回 false（模拟未响应/超时）时不发动', async () => {
        const e = makeEngine();
        // 人类玩家：askSkillUse 默认返回 false（模拟未响应）
        e.askSkillUse = vi.fn().mockResolvedValue(false);
        const humanPlayer = makePlayer('p1', {
            isAI: false,
            equipments: { armor: { key: 'bagua', name: '八卦阵' } }
        });
        e.skillRegistry.addSkillToPlayer(humanPlayer, 'bagua');

        const ctx = { player: humanPlayer, responded: false, virtualShan: null };
        await e.skillRegistry.dispatchTiming('producingShan', ctx, humanPlayer);

        expect(e.askSkillUse).toHaveBeenCalled();
        expect(e.performJudge).not.toHaveBeenCalled();
        expect(ctx.responded).toBe(false);
    });
});
