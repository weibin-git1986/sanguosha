/**
 * GameEngine.askAndPick 单元测试（P3.3 助手下放）
 *
 * 原 SkillExecutor.askAndPick 已下放到 GameEngine.askAndPick（P3.3 2026-06-13）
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

    const gameEngine = {
        emit: (event, data) => emitted.push({ event, data }),
        checkAndRevealForSkill: (player, skillName) => reveals.push({ playerId: player.id, skillName }),
        waitForResponse: (playerId, responseType, timeout) => new Promise((resolve) => {
            pendingResolve = { resolve, playerId, responseType };
        }),
        TIMEOUT_CONFIG: {
            COUNTDOWN_TIMES: { DEFAULT: 15000 },
            RESPONSE_TIMEOUTS: { DEFAULT: 15000 }
        },
        // P3.3 askSkillUse 实现
        askSkillUse: async (player, opts = {}) => {
            if (!player) return false;
            if (player.isAI) return true;
            gameEngine.emit('response_required', { playerId: player.id, responseType: opts.responseType, timeout: 15000 });
            const resp = await gameEngine.waitForResponse(player.id, opts.responseType, opts.timeout);
            if (resp.response === 'use' || resp.response === opts.responseType) {
                gameEngine.checkAndRevealForSkill(player, opts.skillName);
                return true;
            }
            return false;
        },
        // 测试辅助
        __resolvePending: (resp) => { if (pendingResolve) { const r = pendingResolve; pendingResolve = null; r.resolve(resp); } },
    };

    // P3.3 askAndPick 实现（copy from GameEngine.P3.3）
    gameEngine.askAndPick = async (player, options = {}) => {
        const {
            responseType,
            skillName,
            reason,
            sourcePlayerId = null,
            extraEmitData = {},
            timeout = 15000,
            countdownMs = 15000,
            pickFrom = 'card',
            aiPick = null
        } = options;
        const emptyResult = () => ({ used: false, targetId: null, targetIds: null, cardId: null, cardIds: null, raw: null });
        if (!player) return emptyResult();
        if (player.isAI) {
            if (aiPick) {
                const decision = await aiPick();
                if (!decision) return emptyResult();
                return {
                    used: decision.used !== false,
                    targetId: decision.targetId || null,
                    targetIds: decision.targetIds || null,
                    cardId: decision.cardId || null,
                    cardIds: decision.cardIds || null,
                    raw: decision
                };
            }
            const result = { used: true, targetId: null, targetIds: null, cardId: null, cardIds: null, raw: null };
            const availTargets = extraEmitData.availableTargets || [];
            const availCards = extraEmitData.availableCards || [];
            if (pickFrom === 'target' && availTargets.length > 0) {
                result.targetId = availTargets[0].id || availTargets[0];
            } else if (pickFrom === 'targets' && availTargets.length > 0) {
                result.targetIds = availTargets.map(t => t.id || t);
            } else if (pickFrom === 'card' && availCards.length > 0) {
                const idx = Math.floor(Math.random() * availCards.length);
                const c = availCards[idx];
                result.cardId = c.cardId || c.id || c;
            } else if (pickFrom === 'cards' && availCards.length > 0) {
                const idx = Math.floor(Math.random() * availCards.length);
                const c = availCards[idx];
                result.cardIds = [c.cardId || c.id || c];
            }
            return result;
        }
        const emitPayload = {
            playerId: player.id,
            responseType,
            reason,
            sourcePlayerId,
            timeout: countdownMs,
            ...extraEmitData
        };
        gameEngine.emit('response_required', emitPayload);
        const resp = await gameEngine.waitForResponse(player.id, responseType, timeout);
        if (!resp || resp.response === 'pass' || resp.response === 'disconnect' || resp.response === 'timeout') {
            return { ...emptyResult(), raw: resp };
        }
        const used = resp.response === 'use' || resp.response === responseType;
        if (!used) {
            return { ...emptyResult(), raw: resp };
        }
        gameEngine.checkAndRevealForSkill(player, skillName);
        const result = { used: true, targetId: null, targetIds: null, cardId: null, cardIds: null, raw: resp };
        if (pickFrom === 'target') {
            result.targetId = resp.targetId || null;
        } else if (pickFrom === 'targets') {
            result.targetIds = resp.targetIds || (resp.targetId ? [resp.targetId] : null);
        } else if (pickFrom === 'card') {
            result.cardId = resp.cardId || null;
        } else if (pickFrom === 'cards') {
            result.cardIds = resp.cardIds || (resp.cardId ? [resp.cardId] : null);
        }
        return result;
    };

    gameEngine.requestPlayerChoice = async () => ({});

    return { gameEngine, emitted, reveals, resolvePending: gameEngine.__resolvePending };
}

describe('GameEngine.askAndPick（P3.3 从 SkillExecutor 下放）', () => {
    describe('null player', () => {
        it('player=null 时返回 used=false', async () => {
            const { gameEngine } = makeEngine();
            const resp = await gameEngine.askAndPick(null, { responseType: 't', skillName: 'X' });
            expect(resp.used).toBe(false);
            expect(resp.targetId).toBe(null);
            expect(resp.cardId).toBe(null);
        });
    });

    describe('AI 玩家（无 aiPick，默认智能推断）', () => {
        it('pickFrom=target 时取 availableTargets 第一个', async () => {
            const { gameEngine, emitted } = makeEngine();
            const player = makePlayer({ isAI: true });
            const resp = await gameEngine.askAndPick(player, {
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
            expect(emitted.find(e => e.event === 'response_required')).toBeUndefined();
        });

        it('pickFrom=targets 时全选所有 targets', async () => {
            const { gameEngine } = makeEngine();
            const player = makePlayer({ isAI: true });
            const resp = await gameEngine.askAndPick(player, {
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
            const player = makePlayer({ isAI: true });
            const resp = await gameEngine.askAndPick(player, {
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
            const player = makePlayer({ isAI: true });
            const resp = await gameEngine.askAndPick(player, {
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
            const player = makePlayer({ isAI: true });
            const resp = await gameEngine.askAndPick(player, {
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
            const player = makePlayer({ isAI: true });
            const resp = await gameEngine.askAndPick(player, {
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
            const player = makePlayer({ isAI: true });
            const resp = await gameEngine.askAndPick(player, {
                responseType: 'beige', skillName: '悲歌', reason: 'r',
                pickFrom: 'card',
                aiPick: () => null
            });
            expect(resp.used).toBe(false);
            expect(resp.cardId).toBe(null);
        });

        it('aiPick 返回 { used:false } 时不发动', async () => {
            const { gameEngine } = makeEngine();
            const player = makePlayer({ isAI: true });
            const resp = await gameEngine.askAndPick(player, {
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
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = gameEngine.askAndPick(player, {
                responseType: 'juece_target',
                skillName: '绝策',
                reason: '请选择目标',
                extraEmitData: { availableTargets: [{ id: 't1', name: 'A' }] },
                pickFrom: 'target'
            });
            const emit = emitted.find(e => e.event === 'response_required');
            expect(emit).toBeDefined();
            expect(emit.data.responseType).toBe('juece_target');
            expect(emit.data.availableTargets).toHaveLength(1);

            resolvePending({ response: 'juece_target', targetId: 't1' });
            const resp = await promise;

            expect(resp.used).toBe(true);
            expect(resp.targetId).toBe('t1');
            expect(reveals).toHaveLength(1);
            expect(reveals[0].skillName).toBe('绝策');
        });

        it('pickFrom=card 选牌后 used=true 且 cardId 正确', async () => {
            const { gameEngine, resolvePending } = makeEngine();
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = gameEngine.askAndPick(player, {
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
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = gameEngine.askAndPick(player, {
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
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = gameEngine.askAndPick(player, {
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
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = gameEngine.askAndPick(player, {
                responseType: 'beige', skillName: '悲歌', reason: 'r', pickFrom: 'card'
            });
            resolvePending({ response: 'pass' });
            const resp = await promise;
            expect(resp.used).toBe(false);
            expect(resp.cardId).toBe(null);
            expect(reveals).toHaveLength(0);
        });

        it('人类玩家 timeout 时 used=false', async () => {
            const { gameEngine, resolvePending } = makeEngine();
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = gameEngine.askAndPick(player, {
                responseType: 'beige', skillName: '悲歌', reason: 'r', pickFrom: 'card'
            });
            resolvePending({ response: 'timeout' });
            const resp = await promise;
            expect(resp.used).toBe(false);
        });

        it('resp.response 不等于 use/responseType 时 used=false', async () => {
            const { gameEngine, resolvePending } = makeEngine();
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = gameEngine.askAndPick(player, {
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
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = gameEngine.askAndPick(player, {
                responseType: 'juece_target', skillName: '绝策', reason: 'r', pickFrom: 'target'
            });
            resolvePending({ response: 'use', targetId: 't1' });
            await promise;
            expect(reveals).toEqual([{ playerId: 'p1', skillName: '绝策' }]);
        });

        it('AI 模式默认不 reveal', async () => {
            const { gameEngine, reveals } = makeEngine();
            const player = makePlayer({ isAI: true });
            await gameEngine.askAndPick(player, {
                responseType: 'juece_target', skillName: '绝策', reason: 'r',
                extraEmitData: { availableTargets: [{ id: 't1' }] },
                pickFrom: 'target'
            });
            expect(reveals).toHaveLength(0);
        });
    });

    describe('extraEmitData 透传', () => {
        it('人类玩家响应中 extraEmitData 字段都透传到 emit payload', async () => {
            const { gameEngine, emitted, resolvePending } = makeEngine();
            const player = makePlayer({ id: 'p1', isAI: false });
            const promise = gameEngine.askAndPick(player, {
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
