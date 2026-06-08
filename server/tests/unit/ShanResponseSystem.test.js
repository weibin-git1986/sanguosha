/**
 * ShanResponseSystem 单元测试
 *
 * 重点覆盖：
 *  - 5 步时点流程：canRespondShan → askingForShan（护驾）→ producingShan（八卦阵）→ 手牌出闪 → afterShanPlayed
 *  - 护驾在杀/AOE 流程中触发
 *  - 八卦阵在杀流程中触发（杀对有八卦阵的角色）
 *  - 双武将场景：护驾成功 → 视为 target 出虚拟闪 → 触发张角雷击
 *  - 护驾成功时，afterShanPlayed 中 player 仍是 target（不是 helper）
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ShanResponseSystem } from '../../src/services/ShanResponseSystem.js';

function makeCard({ key = 'shan', name = '闪', id = 'card_' + Math.random().toString(36).slice(2) } = {}) {
    return { key, name, type: 'basic', id, toJSON() { return { key, name, type: 'basic', id }; } };
}

function makePlayer({ id, name, isAI = false, role = '', faction = '', handCards = [], equipments = {}, skills = [] } = {}) {
    return {
        id, name, isAI, role, faction, handCards, equipments,
        isDead: false, skills,
        hasSkill(s) { return this.skills.includes(s); }
    };
}

function makeEngine({ players = [], response = null, judgeCard = null } = {}) {
    const emitted = [];
    const timingCalls = [];
    let pendingResolve = null;

    const gameEngine = {
        players,
        gameState: 'playing',
        currentPlayerIndex: 0,

        emit: (event, data) => emitted.push({ event, data }),

        triggerTiming: async (timing, ctx) => {
            timingCalls.push({ timing, ctx: { ...ctx } });
            if (timing === 'producingShan' && judgeCard) {
                // 模拟八卦阵判定（由 producingShan 监听器自己 performJudge，engine 只跟踪时点）
            }
        },

        performJudge: async (player, card) => judgeCard,

        // 时点监听器（模拟 GameEngine 中的实现）
        _setupListeners() {
            this.registerTimingHandler = (timing, handler) => {
                this._handlers = this._handlers || {};
                this._handlers[timing] = this._handlers[timing] || [];
                this._handlers[timing].push(handler);
            };
            this._handlers = {};

            // 护驾监听器
            this.registerTimingHandler('askingForShan', async (ctx) => {
                const { player } = ctx;
                if (ctx.responded || !player || player.isDead) return;
                if (!player.hasSkill('护驾') || player.role !== 'lord' || player.faction !== 'wei') return;
                const helpers = this.players.filter(p => p.id !== player.id && !p.isDead && p.faction === 'wei');
                for (const helper of helpers) {
                    const shanCard = helper.handCards.find(c => c.key === 'shan');
                    if (!shanCard) continue;
                    if (helper.isAI) {
                        const willHelp = helper.handCards.length > 1 || helper.hp > 1;
                        if (!willHelp) continue;
                        // 模拟真实实现：出牌从手牌移除
                        await this.playCardFromHand(helper, shanCard, { reason: 'play' });
                        ctx.helper = helper;
                        ctx.virtualShan = { key: 'shan', name: '闪', _virtual: true, _viaSkill: '护驾', _helper: helper };
                        ctx.responded = true;
                        ctx.viaSkill = '护驾';
                        return;
                    }
                }
            });

            // 八卦阵监听器
            this.registerTimingHandler('producingShan', async (ctx) => {
                const { player } = ctx;
                if (ctx.responded || !player || player.isDead) return;
                if (!player.equipments?.armor || player.equipments.armor.key !== 'bagua') return;
                // 模拟判定：传入 judgeCard 时为红色
                if (judgeCard && (judgeCard.suit === 'heart' || judgeCard.suit === 'diamond')) {
                    ctx.virtualShan = { key: 'shan', name: '闪', _virtual: true, _viaSkill: '八卦阵' };
                    ctx.responded = true;
                    ctx.viaSkill = '八卦阵';
                }
            });
        },

        getAIResponse: (player, responseType) => {
            if (responseType === 'shan') {
                const shanCard = player.handCards.find(c => c.key === 'shan');
                if (shanCard) return { playerId: player.id, response: 'shan', cardId: shanCard.id };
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
            if (response) return Promise.resolve(response);
            return new Promise((resolve) => { pendingResolve = { resolve, playerId, responseType }; });
        },

        _getSkillName: (s) => s
    };

    gameEngine._setupListeners();

    return { gameEngine, emitted, timingCalls };
}

async function runWithListeners(engine, shanSystem, player, sourcePlayer, card, options) {
    // 包装 triggerTiming 让它执行监听器
    const originalTrigger = engine.triggerTiming;
    engine.triggerTiming = async (timing, ctx) => {
        await originalTrigger(timing, ctx);
        const handlers = engine._handlers?.[timing] || [];
        for (const h of handlers) {
            await h(ctx);
        }
    };
    return shanSystem.execute(player, sourcePlayer, card, options);
}

describe('ShanResponseSystem', () => {
    describe('基础流程', () => {
        it('无任何时点命中、AI 无闪 → dodged=false', async () => {
            const target = makePlayer({ id: 't1', name: 'Target', isAI: true, handCards: [] });
            const attacker = makePlayer({ id: 'a1', name: 'Attacker', isAI: true });
            const { gameEngine } = makeEngine({ players: [target, attacker] });
            const shanSystem = new ShanResponseSystem(gameEngine);
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });

            const result = await runWithListeners(gameEngine, shanSystem, target, attacker, sha, { shanNeeded: 1 });
            expect(result.dodged).toBe(false);
            expect(result.reason).toBe('ai_no_shan');
        });

        it('AI 有闪 → dodged=true', async () => {
            const shan = makeCard({ key: 'shan', name: '闪', id: 'shan1' });
            const target = makePlayer({ id: 't1', name: 'Target', isAI: true, handCards: [shan] });
            const attacker = makePlayer({ id: 'a1', name: 'Attacker', isAI: true });
            const { gameEngine } = makeEngine({ players: [target, attacker] });
            const shanSystem = new ShanResponseSystem(gameEngine);
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });

            const result = await runWithListeners(gameEngine, shanSystem, target, attacker, sha, { shanNeeded: 1 });
            expect(result.dodged).toBe(true);
            expect(result.shanCards).toHaveLength(1);
            expect(result.shanCards[0].key).toBe('shan');
        });
    });

    describe('护驾（askingForShan 时点）', () => {
        it('杀对曹操：魏势力帮主公出闪 → dodged=true，视为 target 出闪', async () => {
            const shan = makeCard({ key: 'shan', name: '闪', id: 'shan1' });
            const caocao = makePlayer({ id: 'c1', name: '曹操', role: 'lord', faction: 'wei', skills: ['护驾'] });
            const xiahoudun = makePlayer({ id: 'x1', name: '夏侯惇', faction: 'wei', isAI: true, hp: 4, handCards: [shan, makeCard({ key: 'sha', name: '杀' })] });
            const attacker = makePlayer({ id: 'a1', name: 'Attacker', isAI: true });
            const { gameEngine, emitted } = makeEngine({ players: [caocao, xiahoudun, attacker] });
            const shanSystem = new ShanResponseSystem(gameEngine);
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });

            const result = await runWithListeners(gameEngine, shanSystem, caocao, attacker, sha, { shanNeeded: 1 });

            // 验证：护驾成功
            expect(result.dodged).toBe(true);
            // 验证：emit 了 player_response 事件，且 playerId 是曹操（不是夏侯惇）
            const responseEvt = emitted.find(e => e.event === 'player_response');
            expect(responseEvt).toBeTruthy();
            expect(responseEvt.data.playerId).toBe(caocao.id);
            expect(responseEvt.data.viaSkill).toBe('护驾');
            expect(responseEvt.data.helperId).toBe(xiahoudun.id);
            // 验证：夏侯惇的手牌被消耗
            expect(xiahoudun.handCards).toHaveLength(1);  // 剩 1 张（杀）
        });

        it('AOE（万箭齐发）对曹操：护驾也能触发', async () => {
            const shan = makeCard({ key: 'shan', name: '闪', id: 'shan1' });
            const caocao = makePlayer({ id: 'c1', name: '曹操', role: 'lord', faction: 'wei', skills: ['护驾'] });
            const xiahoudun = makePlayer({ id: 'x1', name: '夏侯惇', faction: 'wei', isAI: true, hp: 4, handCards: [shan, makeCard({ key: 'sha', name: '杀' })] });
            const source = makePlayer({ id: 's1', name: 'Source', isAI: true });
            const { gameEngine, emitted } = makeEngine({ players: [caocao, xiahoudun, source] });
            const shanSystem = new ShanResponseSystem(gameEngine);
            const wanjian = makeCard({ key: 'wanjian', name: '万箭齐发', id: 'wj1' });

            const result = await runWithListeners(gameEngine, shanSystem, caocao, source, wanjian, {
                isAoe: 'wanjian',
                shanNeeded: 1
            });

            // 验证：万箭齐发场景下护驾也能触发
            expect(result.dodged).toBe(true);
            const responseEvt = emitted.find(e => e.event === 'player_response');
            expect(responseEvt.data.viaSkill).toBe('护驾');
        });

        it('不变量：护驾成功后 afterShanPlayed 时点中 player 是 target（曹操），不是 helper（夏侯惇）', async () => {
            const shan = makeCard({ key: 'shan', name: '闪', id: 'shan1' });
            const caocao = makePlayer({ id: 'c1', name: '曹操', role: 'lord', faction: 'wei', skills: ['护驾'] });
            const xiahoudun = makePlayer({ id: 'x1', name: '夏侯惇', faction: 'wei', isAI: true, hp: 4, handCards: [shan, makeCard({ key: 'sha', name: '杀' })] });
            const attacker = makePlayer({ id: 'a1', name: 'Attacker', isAI: true });

            const { gameEngine, timingCalls } = makeEngine({ players: [caocao, xiahoudun, attacker] });
            const shanSystem = new ShanResponseSystem(gameEngine);
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });

            await runWithListeners(gameEngine, shanSystem, caocao, attacker, sha, { shanNeeded: 1 });

            // 找到 afterShanPlayed 时点调用
            const afterShanPlayed = timingCalls.find(t => t.timing === 'afterShanPlayed');
            expect(afterShanPlayed).toBeTruthy();
            // 不变量：player 必须是 target（曹操）
            expect(afterShanPlayed.ctx.player.id).toBe(caocao.id);
            // 标记为虚拟闪
            expect(afterShanPlayed.ctx.virtual).toBe(true);
        });
    });

    describe('八卦阵（producingShan 时点）', () => {
        it('杀对有八卦阵的角色：八卦阵判定成功 → dodged=true，虚拟闪归属 target', async () => {
            const target = makePlayer({
                id: 't1', name: 'Target', isAI: true, handCards: [],
                equipments: { armor: { key: 'bagua', name: '八卦阵' } }
            });
            const attacker = makePlayer({ id: 'a1', name: 'Attacker', isAI: true });
            const redJudge = { suit: 'heart', rank: 5 };
            const { gameEngine, emitted, timingCalls } = makeEngine({ players: [target, attacker], judgeCard: redJudge });
            const shanSystem = new ShanResponseSystem(gameEngine);
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });

            const result = await runWithListeners(gameEngine, shanSystem, target, attacker, sha, { shanNeeded: 1 });

            expect(result.dodged).toBe(true);
            const responseEvt = emitted.find(e => e.event === 'player_response');
            expect(responseEvt.data.viaSkill).toBe('八卦阵');
            expect(responseEvt.data.playerId).toBe(target.id);
            // afterShanPlayed 中 player 仍是 target
            const afterShanPlayed = timingCalls.find(t => t.timing === 'afterShanPlayed');
            expect(afterShanPlayed.ctx.player.id).toBe(target.id);
            expect(afterShanPlayed.ctx.virtual).toBe(true);
        });

        it('八卦阵判定为黑色 → 不出闪，需要手牌', async () => {
            const target = makePlayer({
                id: 't1', name: 'Target', isAI: true, handCards: [],
                equipments: { armor: { key: 'bagua', name: '八卦阵' } }
            });
            const attacker = makePlayer({ id: 'a1', name: 'Attacker', isAI: true });
            const blackJudge = { suit: 'spade', rank: 5 };
            const { gameEngine } = makeEngine({ players: [target, attacker], judgeCard: blackJudge });
            const shanSystem = new ShanResponseSystem(gameEngine);
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });

            const result = await runWithListeners(gameEngine, shanSystem, target, attacker, sha, { shanNeeded: 1 });
            // 判定失败 + 无手牌 → dodged=false
            expect(result.dodged).toBe(false);
        });
    });

    describe('时点短路', () => {
        it('护驾先成功 → producingShan 不会被触发', async () => {
            const shan = makeCard({ key: 'shan', name: '闪', id: 'shan1' });
            const caocao = makePlayer({ id: 'c1', name: '曹操', role: 'lord', faction: 'wei', skills: ['护驾'] });
            const xiahoudun = makePlayer({ id: 'x1', name: '夏侯惇', faction: 'wei', isAI: true, hp: 4, handCards: [shan, makeCard({ key: 'sha', name: '杀' })] });
            // 曹操同时有八卦阵
            caocao.equipments = { armor: { key: 'bagua', name: '八卦阵' } };
            const attacker = makePlayer({ id: 'a1', name: 'Attacker', isAI: true });

            const { gameEngine, timingCalls } = makeEngine({ players: [caocao, xiahoudun, attacker], judgeCard: { suit: 'heart', rank: 5 } });
            const shanSystem = new ShanResponseSystem(gameEngine);
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });

            await runWithListeners(gameEngine, shanSystem, caocao, attacker, sha, { shanNeeded: 1 });

            // 验证：askingForShan 触发了；producingShan 没触发
            const askCalls = timingCalls.filter(t => t.timing === 'askingForShan');
            const prodCalls = timingCalls.filter(t => t.timing === 'producingShan');
            expect(askCalls).toHaveLength(1);
            expect(prodCalls).toHaveLength(0);
        });
    });

    describe('不变量验证', () => {
        it('虚拟闪归属被响应者（player=target），双武将可触发张角雷击', async () => {
            // 场景：曹操（双武将曹操+张角）有雷击，魏势力夏侯惇帮忙出闪
            const shan = makeCard({ key: 'shan', name: '闪', id: 'shan1' });
            const caocao = makePlayer({
                id: 'c1', name: '曹操', role: 'lord', faction: 'wei',
                skills: ['护驾', '雷击']  // 双武将曹操+张角
            });
            const xiahoudun = makePlayer({ id: 'x1', name: '夏侯惇', faction: 'wei', isAI: true, hp: 4, handCards: [shan, makeCard({ key: 'sha', name: '杀' })] });
            const attacker = makePlayer({ id: 'a1', name: 'Attacker', isAI: true });

            const { gameEngine, timingCalls } = makeEngine({ players: [caocao, xiahoudun, attacker] });
            const shanSystem = new ShanResponseSystem(gameEngine);
            const sha = makeCard({ key: 'sha', name: '杀', id: 'sha1' });

            await runWithListeners(gameEngine, shanSystem, caocao, attacker, sha, { shanNeeded: 1 });

            // 关键不变量：afterShanPlayed 时点中 player 是曹操（target），不是夏侯惇（helper）
            const afterShanPlayed = timingCalls.find(t => t.timing === 'afterShanPlayed');
            expect(afterShanPlayed.ctx.player.id).toBe(caocao.id);
            expect(afterShanPlayed.ctx.player).toBe(caocao);  // 同一个对象引用
            // 这样张角雷击挂在 afterShanPlayed 上时，player 是曹操 → 触发张角位的雷击
        });
    });
});
