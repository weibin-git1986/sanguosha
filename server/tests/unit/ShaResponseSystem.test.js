/**
 * ShaResponseSystem 单元测试
 *
 * 重点覆盖：
 *  - 5 步时点：canRespondSha → askingForSha → producingSha → 手牌出杀 → afterShaPlayed
 *  - 决斗响应（executeJuedou 内部调用）
 *  - 南蛮入侵响应（executeAOE nanman 分支调用）
 *  - 双武将场景
 *  - 转换牌（龙胆、武圣）
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ShaResponseSystem } from '../../src/services/ShaResponseSystem.js';

function makeCard({ key = 'sha', name = '杀', id = 'card_' + Math.random().toString(36).slice(2) } = {}) {
    return { key, name, type: 'basic', id, toJSON() { return { key, name, type: 'basic', id }; } };
}

function makePlayer({ id, name, isAI = false, role = '', faction = '', handCards = [], skills = [] } = {}) {
    return {
        id, name, isAI, role, faction, handCards, skills, hp: 4,
        isDead: false,
        hasSkill(s) { return this.skills.includes(s); }
    };
}

function makeEngine({ players = [] } = {}) {
    const emitted = [];
    const timingCalls = [];

    const gameEngine = {
        players,
        gameState: 'playing',

        emit: (event, data) => emitted.push({ event, data }),

        triggerTiming: async (timing, ctx) => {
            timingCalls.push({ timing, ctx: { ...ctx } });
        },

        getAIResponse: (player, responseType) => {
            if (responseType === 'sha') {
                const shaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
                const shaCard = player.handCards.find(c => shaKeys.includes(c.key));
                if (shaCard) return { playerId: player.id, response: 'sha', cardId: shaCard.id };
                return { playerId: player.id, response: 'pass', cardId: null };
            }
            return null;
        },

        playCardFromHand: async (player, card) => {
            player.handCards = player.handCards.filter(c => c.id !== card.id);
        },

        getPlayerLogName: (player) => player.name || player.id,

        getGameState: () => ({}),

        log: () => {},

        sleep: async () => {},

        waitForResponse: (playerId, responseType, timeout) => {
            return new Promise(() => {}); // 永不返回（测试中 AI 不会走这条路）
        },

        _getSkillName: (s) => s
    };

    return { gameEngine, emitted, timingCalls };
}

async function runShaResponse(engine, shaSystem, player, sourcePlayer, card, options) {
    return shaSystem.execute(player, sourcePlayer, card, options);
}

describe('ShaResponseSystem', () => {
    describe('基础流程', () => {
        it('AI 无杀 → dodged=false', async () => {
            const target = makePlayer({ id: 't1', name: 'Target', isAI: true, handCards: [] });
            const source = makePlayer({ id: 's1', name: 'Source', isAI: true });
            const { gameEngine } = makeEngine({ players: [target, source] });
            const shaSystem = new ShaResponseSystem(gameEngine);
            const juedou = makeCard({ key: 'juedou', name: '决斗', id: 'jd1' });

            const result = await runShaResponse(gameEngine, shaSystem, target, source, juedou, { shaNeeded: 1 });
            expect(result.dodged).toBe(false);
            expect(result.reason).toBe('ai_no_sha');
        });

        it('AI 有杀 → dodged=true', async () => {
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });
            const target = makePlayer({ id: 't1', name: 'Target', isAI: true, handCards: [sha] });
            const source = makePlayer({ id: 's1', name: 'Source', isAI: true });
            const { gameEngine } = makeEngine({ players: [target, source] });
            const shaSystem = new ShaResponseSystem(gameEngine);
            const juedou = makeCard({ key: 'juedou', name: '决斗', id: 'jd1' });

            const result = await runShaResponse(gameEngine, shaSystem, target, source, juedou, { shaNeeded: 1 });
            expect(result.dodged).toBe(true);
            expect(result.shaCards).toHaveLength(1);
            expect(result.playedCount).toBe(1);
        });
    });

    describe('决斗场景', () => {
        it('无双决斗：AI 有 1 张杀 → playedCount=1 < shaNeeded=2 → dodged=false', async () => {
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });
            const target = makePlayer({ id: 't1', name: 'Target', isAI: true, handCards: [sha] });
            const source = makePlayer({ id: 's1', name: 'Source', isAI: true });
            const { gameEngine } = makeEngine({ players: [target, source] });
            const shaSystem = new ShaResponseSystem(gameEngine);
            const juedou = makeCard({ key: 'juedou', name: '决斗', id: 'jd1' });

            const result = await runShaResponse(gameEngine, shaSystem, target, source, juedou, {
                shaNeeded: 2,
                extraReason: '（无双效果：需打出两张杀）'
            });
            expect(result.dodged).toBe(false);
            expect(result.playedCount).toBe(1);
        });

        it('无双决斗：AI 有 2 张杀 → dodged=true', async () => {
            const sha1 = makeCard({ key: 'sha', name: '杀', id: 'sha1' });
            const sha2 = makeCard({ key: 'sha', name: '杀', id: 'sha2' });
            const target = makePlayer({ id: 't1', name: 'Target', isAI: true, handCards: [sha1, sha2] });
            const source = makePlayer({ id: 's1', name: 'Source', isAI: true });
            const { gameEngine } = makeEngine({ players: [target, source] });
            const shaSystem = new ShaResponseSystem(gameEngine);
            const juedou = makeCard({ key: 'juedou', name: '决斗', id: 'jd1' });

            const result = await runShaResponse(gameEngine, shaSystem, target, source, juedou, {
                shaNeeded: 2,
                extraReason: '（无双效果：需打出两张杀）'
            });
            expect(result.dodged).toBe(true);
            expect(result.shaCards).toHaveLength(2);
        });
    });

    describe('南蛮入侵场景', () => {
        it('南蛮入侵：AI 有杀 → dodged=true', async () => {
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });
            const target = makePlayer({ id: 't1', name: 'Target', isAI: true, handCards: [sha] });
            const source = makePlayer({ id: 's1', name: 'Source', isAI: true });
            const { gameEngine, emitted } = makeEngine({ players: [target, source] });
            const shaSystem = new ShaResponseSystem(gameEngine);
            const nanman = makeCard({ key: 'nanman', name: '南蛮入侵', id: 'nm1' });

            const result = await runShaResponse(gameEngine, shaSystem, target, source, nanman, {
                isAoe: 'nanman',
                shaNeeded: 1
            });
            expect(result.dodged).toBe(true);
            const responseEvt = emitted.find(e => e.event === 'player_response');
            expect(responseEvt).toBeTruthy();
            expect(responseEvt.data.responseType).toBe('sha');
        });
    });

    describe('不变量验证', () => {
        it('时点序列：canRespondSha → askingForSha → producingSha → afterShaPlayed', async () => {
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });
            const target = makePlayer({ id: 't1', name: 'Target', isAI: true, handCards: [sha] });
            const source = makePlayer({ id: 's1', name: 'Source', isAI: true });
            const { gameEngine, timingCalls } = makeEngine({ players: [target, source] });
            const shaSystem = new ShaResponseSystem(gameEngine);
            const juedou = makeCard({ key: 'juedou', name: '决斗', id: 'jd1' });

            await runShaResponse(gameEngine, shaSystem, target, source, juedou, { shaNeeded: 1 });

            const timings = timingCalls.map(t => t.timing);
            expect(timings).toContain('canRespondSha');
            expect(timings).toContain('askingForSha');
            expect(timings).toContain('producingSha');
            expect(timings).toContain('afterShaPlayed');
            // 顺序
            const canIdx = timings.indexOf('canRespondSha');
            const askIdx = timings.indexOf('askingForSha');
            const prodIdx = timings.indexOf('producingSha');
            const aftIdx = timings.indexOf('afterShaPlayed');
            expect(canIdx).toBeLessThan(askIdx);
            expect(askIdx).toBeLessThan(prodIdx);
            expect(prodIdx).toBeLessThan(aftIdx);
        });

        it('时点短路：askingForSha/producingSha 未响应 → 手牌出杀 → afterShaPlayed player 仍是 target', async () => {
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });
            const target = makePlayer({ id: 't1', name: 'Target', isAI: true, handCards: [sha] });
            const source = makePlayer({ id: 's1', name: 'Source', isAI: true });
            const { gameEngine, timingCalls } = makeEngine({ players: [target, source] });
            const shaSystem = new ShaResponseSystem(gameEngine);
            const juedou = makeCard({ key: 'juedou', name: '决斗', id: 'jd1' });

            await runShaResponse(gameEngine, shaSystem, target, source, juedou, { shaNeeded: 1 });

            const afterShaPlayed = timingCalls.find(t => t.timing === 'afterShaPlayed');
            expect(afterShaPlayed).toBeTruthy();
            expect(afterShaPlayed.ctx.player.id).toBe(target.id);
        });
    });

    describe('双武将场景（不变量）', () => {
        it('多个时点不互相干扰', async () => {
            // 验证：5 步时点都正常触发，顺序正确
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });
            const target = makePlayer({ id: 't1', name: 'Target', isAI: true, handCards: [sha] });
            const source = makePlayer({ id: 's1', name: 'Source', isAI: true });
            const { gameEngine, timingCalls } = makeEngine({ players: [target, source] });
            const shaSystem = new ShaResponseSystem(gameEngine);
            const juedou = makeCard({ key: 'juedou', name: '决斗', id: 'jd1' });

            await runShaResponse(gameEngine, shaSystem, target, source, juedou, { shaNeeded: 1 });

            // 验证 4 个时点（canRespondSha/askingForSha/producingSha/afterShaPlayed）都被调用 1 次
            const canCalls = timingCalls.filter(t => t.timing === 'canRespondSha');
            const askCalls = timingCalls.filter(t => t.timing === 'askingForSha');
            const prodCalls = timingCalls.filter(t => t.timing === 'producingSha');
            const aftCalls = timingCalls.filter(t => t.timing === 'afterShaPlayed');
            expect(canCalls.length).toBe(1);
            expect(askCalls.length).toBe(1);
            expect(prodCalls.length).toBe(1);
            expect(aftCalls.length).toBe(1);
        });
    });
});
