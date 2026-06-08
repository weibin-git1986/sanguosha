/**
 * SkillExecutor.askAndPick 单元测试
 *
 * 重点覆盖：
 *  - 人类玩家单次弹窗（"是否发动+选X"）各种 pickFrom 模式
 *  - 人类玩家取消（pass/timeout）行为
 *  - AI 玩家默认智能推断（target=第一个, card=随机, targets=全选, cards=随机 1 张）
 *  - AI 玩家自定义 aiPick 策略
 *  - reveal 暗双将技能时机
 *  - 客户端响应字段提取（targetId/targetIds/cardId/cardIds）
 */
import { describe, it, expect, vi } from 'vitest';
import { SkillExecutor } from '../../src/services/SkillExecutor.js';

function makePlayer({ id = 'p1', name = 'P1', isAI = false, handCards = [], equipments = {} } = {}) {
    return {
        id,
        name,
        isAI,
        isDead: false,
        flipped: false,
        handCards,
        equipments,
        skills: [],
        hasSkill(s) { return this.skills.includes(s); }
    };
}

function makeEngine() {
    const emitted = [];
    const reveals = [];
    let pendingResolve = null;
    let pendingReject = null;

    const gameEngine = {
        emit: (event, data) => emitted.push({ event, data }),
        checkAndRevealForSkill: (player, skillName) => reveals.push({ playerId: player.id, skillName }),
        waitForResponse: (playerId, responseType, timeout) => new Promise((resolve, reject) => {
            pendingResolve = { resolve, playerId, responseType };
            pendingReject = reject;
        }),
        // 测试辅助
        __resolvePending: (resp) => { if (pendingResolve) { const r = pendingResolve; pendingResolve = null; r.resolve(resp); } },
        __getPending: () => pendingResolve,
    };
    return { gameEngine, emitted, reveals, resolvePending: gameEngine.__resolvePending };
}

describe('SkillExecutor.askAndPick', () => {
    describe('null player', () => {
        it('player=null 时返回 used=false', async () => {
            const { gameEngine } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const resp = await executor.askAndPick(null, { responseType: 't', skillName: 'X' });
            expect(resp.used).toBe(false);
            expect(resp.targetId).toBe(null);
            expect(resp.cardId).toBe(null);
        });
    });

    describe('AI 玩家（无 aiPick，默认智能推断）', () => {
        it('pickFrom=target 时取 availableTargets 第一个', async () => {
            const { gameEngine, emitted } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ isAI: true });
            const resp = await executor.askAndPick(player, {
                responseType: 'juece_target',
                skillName: '绝策',
                reason: 'r',
                extraEmitData: { availableTargets: [{ id: 't1', name: 'A' }, { id: 't2', name: 'B' }] },
                pickFrom: 'target'
            });
            expect(resp.used).toBe(true);
            expect(resp.targetId).toBe('t1');
            expect(resp.targetIds).toBe(null);
            expect(resp.cardId).toBe(null);
            // AI 模式不应 emit 'response_required'
            expect(emitted.find(e => e.event === 'response_required')).toBeUndefined();
        });

        it('pickFrom=targets 时全选所有 targets', async () => {
            const { gameEngine } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ isAI: true });
            const resp = await executor.askAndPick(player, {
                responseType: 'multi_target',
                skillName: 'X',
                reason: 'r',
                extraEmitData: { availableTargets: [{ id: 't1' }, { id: 't2' }, { id: 't3' }] },
                pickFrom: 'targets'
            });
            expect(resp.used).toBe(true);
            expect(resp.targetIds).toEqual(['t1', 't2', 't3']);
        });

        it('pickFrom=card 时从 availableCards 随机取 1 张', async () => {
            const { gameEngine } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ isAI: true });
            const resp = await executor.askAndPick(player, {
                responseType: 'beige',
                skillName: '悲歌',
                reason: 'r',
                extraEmitData: { availableCards: [{ cardId: 'c1' }, { cardId: 'c2' }, { cardId: 'c3' }] },
                pickFrom: 'card'
            });
            expect(resp.used).toBe(true);
            expect(['c1', 'c2', 'c3']).toContain(resp.cardId);
            expect(resp.cardIds).toBe(null);
        });

        it('pickFrom=cards 时从 availableCards 随机取 1 张（保守策略）', async () => {
            const { gameEngine } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ isAI: true });
            const resp = await executor.askAndPick(player, {
                responseType: 'multi_card',
                skillName: 'X',
                reason: 'r',
                extraEmitData: { availableCards: [{ cardId: 'c1' }, { cardId: 'c2' }, { cardId: 'c3' }] },
                pickFrom: 'cards'
            });
            expect(resp.used).toBe(true);
            expect(resp.cardIds).toHaveLength(1);
            expect(['c1', 'c2', 'c3']).toContain(resp.cardIds[0]);
        });

        it('空 availableTargets 时 AI 不选 target', async () => {
            const { gameEngine } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ isAI: true });
            const resp = await executor.askAndPick(player, {
                responseType: 't', skillName: 'X', reason: 'r',
                extraEmitData: { availableTargets: [] },
                pickFrom: 'target'
            });
            expect(resp.used).toBe(true);
            expect(resp.targetId).toBe(null);
        });
    });

    describe('AI 玩家（自定义 aiPick）', () => {
        it('aiPick 返回 { used:true, cardId:X } 时 used=true', async () => {
            const { gameEngine } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ isAI: true });
            const resp = await executor.askAndPick(player, {
                responseType: 'beige', skillName: '悲歌', reason: 'r',
                extraEmitData: { availableCards: [{ cardId: 'c1' }, { cardId: 'c2' }] },
                pickFrom: 'card',
                aiPick: () => ({ used: true, cardId: 'c2' })
            });
            expect(resp.used).toBe(true);
            expect(resp.cardId).toBe('c2');
        });

        it('aiPick 返回 null 时 used=false（不发动）', async () => {
            const { gameEngine } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ isAI: true });
            const resp = await executor.askAndPick(player, {
                responseType: 'beige', skillName: '悲歌', reason: 'r',
                pickFrom: 'card',
                aiPick: () => null
            });
            expect(resp.used).toBe(false);
            expect(resp.cardId).toBe(null);
        });

        it('aiPick 返回 { used:false } 时不发动', async () => {
            const { gameEngine } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ isAI: true });
            const resp = await executor.askAndPick(player, {
                responseType: 'beige', skillName: '悲歌', reason: 'r',
                pickFrom: 'card',
                aiPick: () => ({ used: false, cardId: 'c1' })
            });
            expect(resp.used).toBe(false);
        });
    });

    describe('人类玩家', () => {
        it('pickFrom=target 选目标后 used=true 且 targetId 正确', async () => {
            const { gameEngine, emitted, reveals, resolvePending } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = executor.askAndPick(player, {
                responseType: 'juece_target',
                skillName: '绝策',
                reason: '请选择目标',
                extraEmitData: { availableTargets: [{ id: 't1', name: 'A' }] },
                pickFrom: 'target'
            });
            // 验证 emit payload
            const emit = emitted.find(e => e.event === 'response_required');
            expect(emit).toBeDefined();
            expect(emit.data.responseType).toBe('juece_target');
            expect(emit.data.availableTargets).toHaveLength(1);

            // 模拟客户端响应：选 t1
            resolvePending({ response: 'juece_target', targetId: 't1' });
            const resp = await promise;

            expect(resp.used).toBe(true);
            expect(resp.targetId).toBe('t1');
            // reveal 时机
            expect(reveals).toHaveLength(1);
            expect(reveals[0].skillName).toBe('绝策');
        });

        it('pickFrom=card 选牌后 used=true 且 cardId 正确', async () => {
            const { gameEngine, resolvePending } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = executor.askAndPick(player, {
                responseType: 'beige', skillName: '悲歌', reason: 'r',
                pickFrom: 'card'
            });
            resolvePending({ response: 'use', cardId: 'c2' });
            const resp = await promise;
            expect(resp.used).toBe(true);
            expect(resp.cardId).toBe('c2');
        });

        it('pickFrom=cards 选多张牌后 used=true 且 cardIds 正确', async () => {
            const { gameEngine, resolvePending } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = executor.askAndPick(player, {
                responseType: 'multi_card', skillName: 'X', reason: 'r',
                pickFrom: 'cards'
            });
            resolvePending({ response: 'multi_card', cardIds: ['c1', 'c2'] });
            const resp = await promise;
            expect(resp.used).toBe(true);
            expect(resp.cardIds).toEqual(['c1', 'c2']);
        });

        it('pickFrom=targets 选多目标后 used=true 且 targetIds 正确', async () => {
            const { gameEngine, resolvePending } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = executor.askAndPick(player, {
                responseType: 'multi_target', skillName: 'X', reason: 'r',
                pickFrom: 'targets'
            });
            resolvePending({ response: 'multi_target', targetIds: ['t1', 't2'] });
            const resp = await promise;
            expect(resp.used).toBe(true);
            expect(resp.targetIds).toEqual(['t1', 't2']);
        });

        it('人类玩家 pass 时 used=false', async () => {
            const { gameEngine, reveals, resolvePending } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = executor.askAndPick(player, {
                responseType: 'beige', skillName: '悲歌', reason: 'r', pickFrom: 'card'
            });
            resolvePending({ response: 'pass' });
            const resp = await promise;
            expect(resp.used).toBe(false);
            expect(resp.cardId).toBe(null);
            // 取消不应 reveal
            expect(reveals).toHaveLength(0);
        });

        it('人类玩家 timeout 时 used=false', async () => {
            const { gameEngine, resolvePending } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = executor.askAndPick(player, {
                responseType: 'beige', skillName: '悲歌', reason: 'r', pickFrom: 'card'
            });
            resolvePending({ response: 'timeout' });
            const resp = await promise;
            expect(resp.used).toBe(false);
        });

        it('resp.response 不等于 use/responseType 时 used=false', async () => {
            const { gameEngine, resolvePending } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = executor.askAndPick(player, {
                responseType: 'beige', skillName: '悲歌', reason: 'r', pickFrom: 'card'
            });
            resolvePending({ response: 'disconnect' });
            const resp = await promise;
            expect(resp.used).toBe(false);
        });
    });

    describe('reveal 暗双将技能', () => {
        it('人类发动时调用 checkAndRevealForSkill', async () => {
            const { gameEngine, reveals, resolvePending } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = executor.askAndPick(player, {
                responseType: 'juece_target', skillName: '绝策', reason: 'r', pickFrom: 'target'
            });
            resolvePending({ response: 'use', targetId: 't1' });
            await promise;
            expect(reveals).toEqual([{ playerId: 'p1', skillName: '绝策' }]);
        });

        it('AI 模式默认不 reveal（askSkillUse 风格一致，AI 不需要 reveal）', async () => {
            const { gameEngine, reveals } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ isAI: true });
            await executor.askAndPick(player, {
                responseType: 'juece_target', skillName: '绝策', reason: 'r',
                extraEmitData: { availableTargets: [{ id: 't1' }] },
                pickFrom: 'target'
            });
            // AI 不走 emit 路径，reveals 数组不变（保持 0）
            expect(reveals).toHaveLength(0);
        });
    });

    describe('extraEmitData 透传', () => {
        it('人类玩家响应中 extraEmitData 字段都透传到 emit payload', async () => {
            const { gameEngine, emitted, resolvePending } = makeEngine();
            const executor = new SkillExecutor(gameEngine);
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = executor.askAndPick(player, {
                responseType: 'beige', skillName: '悲歌', reason: 'r',
                extraEmitData: {
                    targetId: 't1',
                    availableCards: [{ cardId: 'c1' }],
                    customField: 'custom_value'
                },
                pickFrom: 'card'
            });
            const emit = emitted.find(e => e.event === 'response_required');
            expect(emit.data.targetId).toBe('t1');
            expect(emit.data.availableCards).toEqual([{ cardId: 'c1' }]);
            expect(emit.data.customField).toBe('custom_value');

            resolvePending({ response: 'use', cardId: 'c1' });
            await promise;
        });
    });
});
