/**
 * DeathSystem 单元测试
 *
 * 第 35 批 P34+P35 合并（2026-06-15）：濒死救援 + 死亡后处理
 *
 * 重点覆盖：
 *  - rescueDyingAsync 主入口（濒死救援循环）
 *  - processPlayerDeath 主入口（死亡清理）
 *  - 4 个时点分发：onDyingAskCard / onDyingAskSpecialty / onDeath
 *  - 与 HealSystem / SkillRegistry 集成
 *  - 跨系统触发：行殇/断肠
 *
 * 注意：本测试覆盖主要场景，完整死亡流程测试在 NiepanSkill / JiushiSkill /
 *       JijiuSkill / HangshangSkill / DuanchangSkill 测试中
 *
 * P35b 命名一致性（2026-06-15）：方法名全部更新为
 *   - rescueDyingAsync（之前 handleDyingAsync）
 *   - processPlayerDeath（之前 handlePlayerDeath）
 *   - dispatchOnDyingAskCard / dispatchOnDyingAskSpecialty / dispatchOnDeath
 *     （之前 handleOnXxx）
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DeathSystem } from '../../src/services/DeathSystem.js';

function makeCard({ key = 'tao', name = '桃', id = 'card_' + Math.random().toString(36).slice(2), color = 'red' } = {}) {
    return {
        key, name, color, type: 'basic', id,
        toJSON() { return { key, name, color, type: 'basic', id }; }
    };
}

function makePlayer({
    id, name = id, isAI = false, role = '', faction = '', team = '',
    handCards = [], equipments = { weapon: null, armor: null, horseMinus: null, horsePlus: null },
    skills = [], hp = 4, judgeCards = []
} = {}) {
    return {
        id, name, isAI, role, faction, team,
        handCards, equipments, skills, hp, judgeCards,
        isDead: false, chained: false, flipped: false,
        killCount: 0, damageDealt: 0,
        hasSkill(s) {
            if (typeof s === 'string') return this.skills.some(sk => sk === s || sk.id === s || sk.name === s);
            return this.skills.includes(s);
        }
    };
}

function makeEngine({
    players = [], responses = [], timingCalls = [],
    healLog = [], discardLog = [], drawLog = [],
    skillDispatchLog = []
} = {}) {
    const emitted = [];
    let responseIndex = 0;
    let pendingResolve = null;

    const healSystem = {
        healAsync: async (target, source, amount, options = {}) => {
            const before = target.hp;
            target.hp = Math.min(target.hp + amount, target._maxHp || 4);
            healLog.push({ target: target.id, source: source?.id, amount, before, after: target.hp, options });
            return { actualAmount: target.hp - before, target, source };
        }
    };

    const skillRegistry = {
        hasPlayerSkill: (player, skillId) => {
            if (!player || !player.skills) return false;
            return player.skills.some(s => s === skillId || s?.id === skillId || s?.name === skillId);
        },
        canRescueWithTao: () => true,
        dispatchTiming: async (timing, ctx, player) => {
            skillDispatchLog.push({ timing, playerId: player?.id, ctx: { ...ctx } });
            // 模拟 JijiuSkill 自动响应：返回 true 表示生效
            if (timing === 'onDyingAskCard' && player && skillRegistry.hasPlayerSkill(player, 'jijiu') && ctx.dyingTarget.hp < 0) {
                await healSystem.healAsync(ctx.dyingTarget, player, 1, { reason: 'jijiu_activated', skill: 'jijiu' });
                return true;
            }
            // 模拟 JiushiSkill 翻面+回血
            if (timing === 'onDyingAskCard' && player && skillRegistry.hasPlayerSkill(player, 'jiushi')) {
                if (player.flipped && player.id === ctx.dyingTarget.id) {
                    player.flipped = true;
                    await healSystem.healAsync(ctx.dyingTarget, player, 1, { reason: 'jiushi_activated', skill: 'jiushi' });
                    return true;
                }
            }
            // 模拟 NiepanSkill：弃所有牌+摸3+体力至3
            if (timing === 'onDyingAskSpecialty' && player && skillRegistry.hasPlayerSkill(player, 'niepan')) {
                const oldHp = player.hp;
                const niepanSkill = player.skills?.find(s => s === 'niepan' || s?.id === 'niepan');
                if (niepanSkill && (niepanSkill.used || 0) < (niepanSkill.limit || 1)) {
                    niepanSkill.used = (niepanSkill.used || 0) + 1;
                    const handCards = [...player.handCards];
                    player.handCards = [];
                    for (const c of handCards) discardLog.push({ card: c, player: player.id, reason: 'niepan_discard' });
                    // 摸 3 张（模拟）
                    for (let i = 0; i < 3; i++) drawLog.push({ player: player.id, count: 1, reason: 'niepan' });
                    player.handCards.push(makeCard({ key: 'sha', name: '杀' }));
                    player.handCards.push(makeCard({ key: 'shan', name: '闪' }));
                    player.handCards.push(makeCard({ key: 'tao', name: '桃' }));
                    // 体力至 3
                    player.hp = Math.max(oldHp, 3);
                    return true;
                }
            }
            return false;
        }
    };

    const gameEngine = {
        players,
        gameState: 'playing',
        gameMode: 'identity',
        turnCount: 1,
        _dyingPlayerId: null,
        jiuUsedPlayers: new Map(),
        judgeCards: new Map(),
        healSystem,
        skillRegistry,

        emit: (event, data) => emitted.push({ event, data }),

        triggerTiming: async (timing, ctx) => {
            timingCalls.push({ timing, ctx: { ...ctx } });
        },

        log: () => {},

        getPlayerLogName: (p) => p ? (p.name || p.id) : '',
        getGameState: () => ({}),
        getCurrentPlayer: () => players[0],

        checkAndPromptRevealHero: async () => {},
        revealHeroForPlayer: async () => {},
        checkAndRevealForSkill: () => {},
        checkGameEnd: () => null,
        getSkillLimit: (skillId) => ({ scope: 'game', max: 1 }),
        recordSkillUsed: () => {},
        _isJiushiVirtualResponse: (resp) => {
            return resp && (resp.virtual === true || resp.viaSkill === '酒诗' || resp.useAs === 'jiu');
        },

        askSkillUse: async (player, { responseType, reason }) => {
            // 模拟 AI 默认使用技能
            return player.isAI;
        },

        // 模拟 AI 自动选桃/酒救援
        getAIResponse: async (player, responseType) => {
            if (!player.isAI) return { response: 'pass', cardId: null, playerId: player.id };
            if (responseType === 'tao' || responseType === 'dying') {
                // 桃优先级最高
                const tao = player.handCards.find(c => c.key === 'tao');
                if (tao) return { response: 'tao', cardId: tao.id, playerId: player.id };
                // 酒（自救）
                const jiu = player.handCards.find(c => c.key === 'jiu');
                if (jiu && player.id === gameEngine._dyingPlayerId) {
                    return { response: 'tao', cardId: jiu.id, playerId: player.id };
                }
            }
            return { response: 'pass', cardId: null, playerId: player.id };
        },

        waitForResponse: async (playerId, responseType) => {
            // 模拟 GameEngine.waitForResponse 中的 AI 处理
            const player = players.find(p => p.id === playerId);
            if (player && player.isAI) {
                if (responseType === 'tao' || responseType === 'dying') {
                    const tao = player.handCards.find(c => c.key === 'tao');
                    if (tao) return { response: 'tao', cardId: tao.id, playerId: player.id };
                    const jiu = player.handCards.find(c => c.key === 'jiu');
                    if (jiu && gameEngine._dyingPlayerId === player.id) {
                        return { response: 'tao', cardId: jiu.id, playerId: player.id };
                    }
                }
                return { response: 'pass', cardId: null, playerId: player.id };
            }
            if (responseIndex < responses.length) {
                return responses[responseIndex++];
            }
            // 默认 pass
            return { response: 'pass', cardId: null, playerId };
        },

        useCardFromHand: async (player, card) => {
            player.handCards = player.handCards.filter(c => c.id !== card.id);
        },

        discardCard: async (player, card) => {
            const slot = Object.entries(player.equipments).find(([_, c]) => c?.id === card.id)?.[0];
            if (slot) player.equipments[slot] = null;
            discardLog.push({ card, player: player.id, from: 'equip' });
        },

        discardCards: async (cards, player) => {
            for (const c of cards) discardLog.push({ card: c, player: player.id, from: 'multiple' });
        },

        drawCardsAsync: async (player, count, options = {}) => {
            drawLog.push({ player: player.id, count, reason: options.reason });
            for (let i = 0; i < count; i++) {
                player.handCards.push(makeCard({ key: 'sha', name: '杀' }));
            }
        }
    };

    return { gameEngine, emitted, healLog, discardLog, drawLog, skillDispatchLog, timingCalls };
}

// ========== 公开 API 单元测试 ==========

describe('DeathSystem', () => {
    describe('rescueDyingAsync 主入口', () => {
        it('hp>0 → 立即返回，不进入濒死流程', async () => {
            const target = makePlayer({ id: 't1', handCards: [] });
            target.hp = 3;
            const { gameEngine, emitted } = makeEngine({ players: [target] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.rescueDyingAsync(target, null);

            const dyingEvents = emitted.filter(e => e.event === 'player_dying');
            expect(dyingEvents.length).toBe(0);
        });

        it('hp<=0 → 触发 player_dying 事件', async () => {
            const target = makePlayer({ id: 't1', handCards: [] });
            target.hp = 0;
            const { gameEngine, emitted } = makeEngine({ players: [target] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.rescueDyingAsync(target, null);

            const dyingEvents = emitted.filter(e => e.event === 'player_dying');
            expect(dyingEvents.length).toBe(1);
            expect(dyingEvents[0].data.playerId).toBe('t1');
        });

        it('gameState===ended → 立即返回（不触发濒死）', async () => {
            const target = makePlayer({ id: 't1', handCards: [] });
            target.hp = 0;
            const { gameEngine, emitted } = makeEngine({ players: [target] });
            gameEngine.gameState = 'ended';
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.rescueDyingAsync(target, null);

            const dyingEvents = emitted.filter(e => e.event === 'player_dying');
            expect(dyingEvents.length).toBe(0);
        });
    });

    describe('processPlayerDeath 主入口', () => {
        it('isDead=true + 触发 player_death 事件', async () => {
            const target = makePlayer({ id: 't1', handCards: [makeCard({ id: 'c1' })] });
            target.isDead = true;
            const { gameEngine, emitted, discardLog } = makeEngine({ players: [target] });
            const deathSystem = new DeathSystem(gameEngine);

            const result = await deathSystem.processPlayerDeath(target, null);

            expect(result).toBe(false); // 游戏继续
            const deathEvents = emitted.filter(e => e.event === 'player_death');
            expect(deathEvents.length).toBe(1);
            expect(deathEvents[0].data.playerId).toBe('t1');
        });

        it('killer 不为空 + 反贼身份 → 奖励 3 张牌', async () => {
            const target = makePlayer({ id: 't1', role: 'rebel', handCards: [] });
            const killer = makePlayer({ id: 'k1', role: 'lord', handCards: [] });
            target.isDead = true;
            const { gameEngine, drawLog } = makeEngine({ players: [target, killer] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.processPlayerDeath(target, killer);

            const rebelKilled = drawLog.find(d => d.reason === 'kill_rebel');
            expect(rebelKilled).toBeDefined();
            expect(rebelKilled.count).toBe(3);
            expect(rebelKilled.player).toBe('k1');
        });

        it('清理玩家横置状态（不触发法恩）', async () => {
            const target = makePlayer({ id: 't1', handCards: [] });
            target.chained = true;
            target.isDead = true;
            const { gameEngine } = makeEngine({ players: [target] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.processPlayerDeath(target, null);

            expect(target.chained).toBe(false);
        });

        it('弃置手牌 + 装备 + 判定', async () => {
            const tao = makeCard({ id: 'c1' });
            const sword = makeCard({ key: 'sword', name: '剑', id: 'eq1' });
            const judge = makeCard({ key: 'lebusishu', name: '乐不思蜀', id: 'j1' });
            const target = makePlayer({
                id: 't1', handCards: [tao],
                equipments: { weapon: sword, armor: null, horseMinus: null, horsePlus: null }
            });
            target.judgeCards = [judge];
            target.isDead = true;
            const { gameEngine, discardLog } = makeEngine({ players: [target] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.processPlayerDeath(target, null);

            expect(target.handCards.length).toBe(0);
            expect(target.equipments.weapon).toBeNull();
            expect(target.judgeCards.length).toBe(0);
            expect(discardLog.length).toBeGreaterThan(0);
        });

        it('killCount 自增', async () => {
            const target = makePlayer({ id: 't1', handCards: [] });
            const killer = makePlayer({ id: 'k1', role: 'lord', handCards: [] });
            target.isDead = true;
            const { gameEngine } = makeEngine({ players: [target, killer] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.processPlayerDeath(target, killer);

            expect(killer.killCount).toBe(1);
        });
    });

    describe('时点分发', () => {
        it('dispatchOnDyingAskCard → dispatchTiming 调用', async () => {
            const player = makePlayer({ id: 'p1' });
            const dyingTarget = makePlayer({ id: 't1' });
            const { gameEngine, skillDispatchLog } = makeEngine({ players: [player, dyingTarget] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.dispatchOnDyingAskCard({ player, dyingTarget });

            const calls = skillDispatchLog.filter(c => c.timing === 'onDyingAskCard');
            expect(calls.length).toBe(1);
            expect(calls[0].playerId).toBe('p1');
        });

        it('dispatchOnDyingAskSpecialty → dispatchTiming 调用', async () => {
            const player = makePlayer({ id: 'p1', skills: ['niepan'] });
            player.skills = [{ name: '涅槃', id: 'niepan', used: 0, limit: 1 }];
            const dyingTarget = player;
            const { gameEngine, skillDispatchLog } = makeEngine({ players: [player] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.dispatchOnDyingAskSpecialty({ player, dyingTarget });

            const calls = skillDispatchLog.filter(c => c.timing === 'onDyingAskSpecialty');
            expect(calls.length).toBe(1);
        });

        it('dispatchOnDeath → 广播行殇（所有存活有行殇的玩家）', async () => {
            const target = makePlayer({ id: 't1', isDead: true });
            const shangxiang = makePlayer({ id: 's1', name: '尚香', skills: ['行殇'] });
            const zhugeliang = makePlayer({ id: 'z1', name: '诸葛亮' });
            const { gameEngine, skillDispatchLog } = makeEngine({ players: [target, shangxiang, zhugeliang] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.dispatchOnDeath({ player: target, allCardsToDiscard: [] });

            const calls = skillDispatchLog.filter(c => c.timing === 'onDeath');
            // 行殇只有 shangxiang 触发
            expect(calls.length).toBe(1);
            expect(calls[0].playerId).toBe('s1');
        });

        it('dispatchOnDeath → 断肠（死亡者有断肠 + killer 存活）', async () => {
            const target = makePlayer({ id: 't1', isDead: true, skills: ['断肠'] });
            const killer = makePlayer({ id: 'k1' });
            const { gameEngine, skillDispatchLog } = makeEngine({ players: [target, killer] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.dispatchOnDeath({ player: target, killer, allCardsToDiscard: [] });

            const duanchangCalls = skillDispatchLog.filter(c => c.timing === 'onDeath' && c.playerId === 't1');
            expect(duanchangCalls.length).toBe(1);
        });

        it('dispatchOnDeath → 死亡者自己有行殇 不会触发', async () => {
            // 行殇条件：除了自己 + 其他人
            const target = makePlayer({ id: 't1', isDead: true, skills: ['行殇'] });
            const other = makePlayer({ id: 'o1', skills: ['行殇'] });
            const { gameEngine, skillDispatchLog } = makeEngine({ players: [target, other] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.dispatchOnDeath({ player: target, allCardsToDiscard: [] });

            const calls = skillDispatchLog.filter(c => c.timing === 'onDeath');
            // target 自己不会触发行殇（行殇是触发者看到他人死亡）
            // 但 other 有行殇会触发
            expect(calls.length).toBe(1);
            expect(calls[0].playerId).toBe('o1');
        });
    });

    describe('executeNiepanDying 辅助', () => {
        it('触发 onDeath 时点让 NiepanSkill 处理', async () => {
            const player = makePlayer({ id: 'p1', skills: ['niepan'] });
            const target = makePlayer({ id: 't1' });
            const { gameEngine, skillDispatchLog } = makeEngine({ players: [player, target] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.executeNiepanDying(player, target);

            const calls = skillDispatchLog.filter(c => c.timing === 'onDeath');
            expect(calls.length).toBe(1);
            expect(calls[0].ctx.reason).toBe('niepan_dying');
        });
    });

    describe('完整濒死救援流程（基础版）', () => {
        it('濒死 + AI 有桃 → 被桃救回（hp+1）', async () => {
            const target = makePlayer({ id: 't1', isAI: true, handCards: [makeCard({ id: 'c1' })] });
            target.hp = 0;
            const { gameEngine, healLog, emitted } = makeEngine({ players: [target] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.rescueDyingAsync(target, null);

            const peachHeals = healLog.filter(h => h.options?.reason === 'dying_tao');
            expect(peachHeals.length).toBeGreaterThan(0);
            const deathEvents = emitted.filter(e => e.event === 'player_death');
            expect(deathEvents.length).toBe(0); // 没死
        });

        it('濒死 + 救援失败 + 无涅槃 → 死亡', async () => {
            const target = makePlayer({ id: 't1', isAI: true, handCards: [] });
            target.hp = 0;
            const { gameEngine, emitted } = makeEngine({ players: [target] });
            const deathSystem = new DeathSystem(gameEngine);

            await deathSystem.rescueDyingAsync(target, null);

            const deathEvents = emitted.filter(e => e.event === 'player_death');
            expect(deathEvents.length).toBe(1);
            expect(target.isDead).toBe(true);
        });
    });
});
