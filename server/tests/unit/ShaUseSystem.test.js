/**
 * ShaUseSystem 单元测试
 *
 * 重点覆盖：
 *  - 基础流程：主动出杀（无闪 → 命中，有闪 → 闪避）
 *  - 借刀杀人：targetA 出的杀走 executeSha 流程（不是 executeShaResponse）
 *  - 乱舞：每个目标各走一次 executeSha
 *  - 装备效果：
 *    - 仁王盾 / 藤甲 → cancelled
 *    - 青钢剑 → ignoreArmor
 *    - 贯石斧 → forceHit
 *    - 青龙偃月刀 → continueSha
 *    - 寒冰剑 → skipDamage
 *    - 麒麟弓 → discard horse
 *    - 八卦阵 → producingShan 时点处理（不在 ShaUseSystem 中）
 *  - 距离/次数/天义 shaDisabled 校验
 *  - 时点：beforeTargeted / beforeShaResolve / [闪响应] / afterShaDodged / beforeShaHit / afterShaHit
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ShaUseSystem } from '../../src/services/ShaUseSystem.js';
import { SHA_KEYS } from '../../src/skills/BaseSkill.js';

function makeCard({ key = 'sha', name = '杀', id = 'card_' + Math.random().toString(36).slice(2), color = null } = {}) {
    return { key, name, type: 'basic', id, color, toJSON() { return { key, name, type: 'basic', id, color }; } };
}

function makePlayer({
    id, name, isAI = true, role = '', faction = '', hp = 4, maxHp = 4,
    handCards = [], equipments = {}, skills = [], markers = {}, isDead = false
} = {}) {
    return {
        id, name, isAI, role, faction, hp, maxHp, handCards, equipments, skills,
        markers, isDead,
        hasSkill(s) { return this.skills.includes(s); }
    };
}

function makeEngine({
    players = [], shanResponseResult = null, damageResult = null,
    useCardFromHandResult = { success: true },
    humanResponses = new Map(),
    autoJudge = null,
    isInAttackRangeResult = true,
    getShaLimitResult = 1,
    getTargetCardsResult = []
} = {}) {
    const emitted = [];
    const timingCalls = [];
    const damageCalls = [];
    const useCardCalls = [];
    const discardCalls = [];
    const executeShaCalls = [];
    const handlers = {};

    const gameEngine = {
        players,
        gameState: 'playing',
        currentPlayerIndex: 0,
        phase: 'play',
        shaCount: new Map(players.map(p => [p.id, 0])),
        jiuUsedPlayers: new Map(),
        // Bug 3 修复：jiuBuffPlayers 表示"酒 buff 待消耗"，与 jiuUsedPlayers 限次标记分离
        jiuBuffPlayers: new Map(),
        jiuBuffMap: new Map(),
        ignoreArmorInDamage: new Set(),
        emit: (event, data) => emitted.push({ event, data }),

        triggerTiming: async (timing, ctx, options = {}) => {
            timingCalls.push({ timing, ctx: { ...ctx } });
            // 阶段1：系统级 handler
            const list = handlers[timing] || [];
            for (const h of list) {
                await h(ctx);
                if (ctx && ctx.cancelled) return;
            }
            // 阶段2：按座次逆时针遍历玩家，调用 skillRegistry.dispatchTiming
            //   架构统一（2026-07-25）：与 GameEngine.triggerTiming 阶段2 行为对齐
            //   替换原 P25 批次 1 的"不自动 dispatch"设计——现在由 triggerTiming 阶段2 统一派发，
            //   不再依赖 handleTimingXxx 内部显式 dispatchTiming 调用
            if (options.skipPlayerDispatch) return;
            if (ctx && ctx.cancelled) return;
            if (!gameEngine.skillRegistry || typeof gameEngine.skillRegistry.dispatchTiming !== 'function') return;
            const startPlayer = (typeof gameEngine.getCurrentPlayer === 'function' && gameEngine.getCurrentPlayer()) || gameEngine.players[0];
            const startIndex = startPlayer ? gameEngine.players.indexOf(startPlayer) : 0;
            for (let i = 0; i < gameEngine.players.length; i++) {
                const idx = (startIndex + i) % gameEngine.players.length;
                const p = gameEngine.players[idx];
                if (p.isDead) continue;
                if (typeof options.skipPredicate === 'function' && options.skipPredicate(p)) continue;
                await gameEngine.skillRegistry.dispatchTiming(timing, ctx, p);
                if (ctx && ctx.cancelled) return;
            }
        },

        triggerTimingSync: (timing, ctx) => {
            timingCalls.push({ timing, ctx: { ...ctx } });
        },

        registerTimingHandler(timing, handler) {
            if (!handlers[timing]) handlers[timing] = [];
            handlers[timing].push(handler);
        },

        isInAttackRange: () => isInAttackRangeResult,
        getShaLimit: () => getShaLimitResult,
        getCurrentPlayer: () => players[0],
        getTargetCards: () => getTargetCardsResult,
        checkAndRevealForSkill: () => {},
        performJudge: async () => autoJudge,

        // 闪响应（返回 dodged）
        executeShanResponse: async (target, attacker, card, options) => {
            if (shanResponseResult) return shanResponseResult;
            return { dodged: false, reason: 'ai_no_shan' };
        },

        // 伤害（返回伤害结果）
        dealDamageAsync: async (target, attacker, damage, element, isChain, card) => {
            damageCalls.push({ targetId: target.id, attackerId: attacker.id, damage, element });
            return damageResult || { success: true, damage, dead: false };
        },

        // 借刀出杀 / 青龙偃月刀继续出杀
        useCardFromHand: async (player, card, opts) => {
            useCardCalls.push({ playerId: player.id, cardId: card.id, opts });
            player.handCards = player.handCards.filter(c => c.id !== card.id);
            return useCardFromHandResult;
        },

        // 青龙偃月刀续杀走完整杀结算流程（mock：避免递归调用 shaUseSystem.execute）
        executeSha: async (attacker, target, additionalData, card) => {
            executeShaCalls.push({ attackerId: attacker.id, targetId: target?.id, cardId: card?.id, additionalData });
            return { success: true, dodged: false, damage: 1 };
        },

        // 弃牌
        discardCard: async (player, card, opts) => {
            discardCalls.push({ playerId: player.id, cardId: card.id, opts });
            player.handCards = player.handCards.filter(c => c.id !== card.id);
            return { success: true };
        },

        // 寒冰剑：从目标移除一张牌（手牌或装备）
        removeCardFromTarget: async (target, cardInfo) => {
            if (cardInfo.zone === 'hand') {
                target.handCards = target.handCards.filter(c => c.id !== cardInfo.cardId);
            } else if (cardInfo.zone === 'equip' && cardInfo.slot) {
                if (target.equipments[cardInfo.slot] && target.equipments[cardInfo.slot].id === cardInfo.cardId) {
                    target.equipments[cardInfo.slot] = null;
                }
            }
            discardCalls.push({ playerId: target.id, cardId: cardInfo.cardId, from: cardInfo.zone });
        },

        // 时点监听器（借刀目标为"使用杀"，不挂任何 shaResponse）
        _setupShaResponseListeners() {
            this.registerTimingHandler('canRespondShan', async () => {});
            this.registerTimingHandler('askingForShan', async () => {});
            this.registerTimingHandler('producingShan', async () => {});
            this.registerTimingHandler('handShanPlayed', async () => {});
        },

        // 借刀/乱舞应该走 executeSha，不是 executeShaResponse
        executeShaResponse: async () => ({ responded: false, reason: 'NOT_CALLED' }),

        getPlayerLogName: (player) => player.name || player.id,
        getGameState: () => ({}),
        log: () => {},
        sleep: async () => {},

        // P25 批次 1+2（2026-06-13）：mock skillRegistry
        // 原内联装备代码（qinggang/renwang/tengjia/hanbing/qilin）已删除，新代码走 skillRegistry.dispatchTiming
        // 此处 mock 提供等价 dispatch 逻辑，让 ShaUseSystem 测试继续工作
        // 真实注册由 GameEngine + bootstrap.js 维护，本测试用 mock 替代
        skillRegistry: {
            dispatchTiming: async (timing, ctx, player) => {
                if (!player || !player.equipments) return;
                if (timing === 'beforeShaResolve') {
                    // P25 批次 1：模拟装备技能 dispatch
                    // P37 防错（2026-06-16）：mock 需与真实代码保持一致，加 perspective 过滤
                    //   - 武器类（青釭剑）→ 仅 attacker 视角
                    //   - 防具类（仁王盾/藤甲）→ 仅 target 视角
                    // 模拟 QinggangSkill：attacker 装备青釭剑 → ctx.ignoreArmor = true
                    if (player === ctx.attacker && player.equipments.weapon && player.equipments.weapon.key === 'qinggang') {
                        ctx.ignoreArmor = true;
                    }
                    // 模拟 RenwangSkill：target 装备仁王盾 + 黑色杀 → cancelled
                    if (player === ctx.target && player.equipments.armor && player.equipments.armor.key === 'renwang' && !ctx.ignoreArmor) {
                        if (ctx.cardColor === 'black') {
                            ctx.cancelled = true;
                            ctx.cancelReason = 'renwang';
                        }
                    }
                    // 模拟 TengjiaSkill：target 装备藤甲 + 普通杀 → cancelled
                    if (player === ctx.target && player.equipments.armor && player.equipments.armor.key === 'tengjia' && !ctx.ignoreArmor) {
                        // 仅防普通杀（火杀/雷杀穿透）
                        const isNormalSha = !ctx.card || ctx.card.key === 'sha';
                        if (isNormalSha && (ctx.damageElement === undefined || ctx.damageElement === 'normal')) {
                            ctx.cancelled = true;
                            ctx.cancelReason = 'tengjia';
                        }
                    }
                }
                if (timing === 'beforeTargeted') {
                    // 模拟 TengjiaSkill.onBeforeTargeted（AOE 路径）
                    if (player.equipments.armor && player.equipments.armor.key === 'tengjia') {
                        if (ctx.cardKey === 'nanman' || ctx.cardKey === 'wanjian') {
                            ctx.cancelled = true;
                            ctx.cancelReason = 'tengjia';
                        }
                    }
                }
                if (timing === 'beforeShaHit') {
                    // P25 批次 2 修复版：模拟 HanbingSkill.onBeforeShaHit（attacker 视角）
                    // 真实实现：走 e.askSkillUse 统一接口
                    if (player.equipments.weapon && player.equipments.weapon.key === 'hanbing') {
                        const useHanbing = await gameEngine.askSkillUse(player, {
                            responseType: 'hanbing_choice',
                            skillName: '寒冰剑',
                            reason: '是否使用【寒冰剑】效果，改为弃置目标2张牌而非造成伤害？'
                        });
                        if (useHanbing) {
                            // 模拟弃 2 张目标牌（使用 getTargetCardsResult 模拟）
                            const targetCards = (ctx.target ? getTargetCardsResult : []);
                            for (let i = 0; i < 2 && targetCards.length > 0; i++) {
                                const idx = 0; // 简单起见取第一个
                                const cardInfo = targetCards.splice(idx, 1)[0];
                                if (ctx.target && cardInfo.zone === 'hand') {
                                    ctx.target.handCards = ctx.target.handCards.filter(c => c.id !== cardInfo.cardId);
                                }
                                discardCalls.push({ playerId: ctx.target.id, cardId: cardInfo.cardId, from: cardInfo.zone });
                            }
                            // 模拟 emit equip_effect（真实 HanbingSkill 会 emit）
                            gameEngine.emit('equip_effect', { playerId: player.id, equip: '寒冰剑', message: '寒冰剑：弃置目标两张牌代替伤害', discarded: targetCards.length });
                            ctx.skipDamage = true;
                        }
                    }
                }
                if (timing === 'afterShaHit') {
                    // P25 批次 2 修复版：模拟 QilinSkill.onAfterShaHit（attacker 视角）
                    // 真实实现：走 e.askAndPick 统一接口
                    if (player.equipments.weapon && player.equipments.weapon.key === 'qilin' && ctx.target) {
                        const t = ctx.target;
                        if (t.equipments.horseMinus || t.equipments.horsePlus) {
                            // 收集可弃坐骑
                            const horses = [];
                            if (t.equipments.horseMinus) horses.push({ slot: 'horseMinus', card: t.equipments.horseMinus });
                            if (t.equipments.horsePlus) horses.push({ slot: 'horsePlus', card: t.equipments.horsePlus });

                            let discardHorse = null;
                            if (horses.length === 1) {
                                discardHorse = horses[0];
                            } else {
                                // 调用 mock engine 的 askAndPick（与真实代码路径一致）
                                const pickResp = await gameEngine.askAndPick(player, {
                                    responseType: 'qilin_choose',
                                    skillName: '麒麟弓',
                                    reason: '麒麟弓：选择要弃置的坐骑',
                                    pickFrom: 'card',
                                    extraEmitData: {
                                        availableCards: horses.map(h => ({ cardId: h.card.id, name: h.card.name, slot: h.slot }))
                                    }
                                });
                                if (pickResp.used && pickResp.cardId) {
                                    const chosen = horses.find(h => h.card.id === pickResp.cardId);
                                    if (chosen) {
                                        discardHorse = chosen;
                                    } else {
                                        // 异常：用户决策 = 首选 +1马
                                        discardHorse = horses.find(h => h.slot === 'horsePlus') || horses[0];
                                    }
                                } else {
                                    // 超时/取消：用户决策（2026-06-13）= 首选 +1马
                                    discardHorse = horses.find(h => h.slot === 'horsePlus') || horses[0];
                                }
                            }
                            if (discardHorse && discardHorse.card) {
                                t.equipments[discardHorse.slot] = null;
                                discardCalls.push({ playerId: t.id, cardId: discardHorse.card.id, from: 'equip' });
                                // 模拟 emit equip_effect
                                gameEngine.emit('equip_effect', { playerId: player.id, equip: '麒麟弓', message: '麒麟弓：弃置目标坐骑', discardedHorse: discardHorse.card });
                            }
                        }
                    }
                }
                if (timing === 'afterShaDodged') {
                    // P25 批次 3：模拟 GuanshiSkill.onAfterShaDodged（attacker 视角）
                    // 真实实现：走 e.askSkillUse 统一接口
                    if (player.equipments.weapon && player.equipments.weapon.key === 'guanshi' && player.handCards.length >= 2) {
                        const useGuanshi = await gameEngine.askSkillUse(player, {
                            responseType: 'guanshi_activate',
                            skillName: '贯石斧',
                            reason: '贯石斧：是否弃置两张牌强制造成伤害？'
                        });
                        if (useGuanshi) {
                            // 模拟弃 2 张手牌
                            const handCardsCopy = [...player.handCards];
                            for (let i = 0; i < 2 && handCardsCopy.length > 0; i++) {
                                const idx = 0;
                                const card = handCardsCopy.splice(idx, 1)[0];
                                player.handCards = player.handCards.filter(c => c.id !== card.id);
                                discardCalls.push({ playerId: player.id, cardId: card.id, from: 'hand' });
                            }
                            gameEngine.emit('equip_effect', { playerId: player.id, equip: '贯石斧', message: '贯石斧：弃置两张牌强制命中' });
                            ctx.forceHit = true;
                        }
                    }
                    // P25 批次 3：模拟 QinglongSkill.onAfterShaDodged（attacker 视角）
                    // 真实实现：走 e.askAndPick(pickFrom: 'card', aiPick) 统一接口
                    if (!ctx.forceHit && player.equipments.weapon && player.equipments.weapon.key === 'qinglong' && !ctx.continueSha) {
                        const shaCards = (player.handCards || []).filter(c => SHA_KEYS.includes(c.key));
                        if (shaCards.length > 0) {
                            const qinglongResp = await gameEngine.askAndPick(player, {
                                responseType: 'qinglong_continue',
                                skillName: '青龙偃月刀',
                                reason: '青龙偃月刀：是否继续出杀？',
                                pickFrom: 'card',
                                extraEmitData: {
                                    availableCards: shaCards.map(c => ({ cardId: c.id, name: c.name }))
                                }
                            });
                            if (qinglongResp.used && qinglongResp.cardId) {
                                ctx.continueSha = true;
                                ctx.continueShaCardId = qinglongResp.cardId;
                            }
                        }
                    }
                }
                if (timing === 'afterTargeted') {
                    // P25 批次 3：模拟 CixiongSkill.onAfterTargeted（attacker 视角）
                    // 真实实现：走 e.requestResponse 统一接口（与 LiuliSkill 选牌同模式）
                    if (player.equipments.weapon && player.equipments.weapon.key === 'cixiong' && ctx.target) {
                        if (player.gender !== undefined && ctx.target.gender !== undefined && player.gender !== ctx.target.gender) {
                            const t = ctx.target;
                            const targetHandCards = t.handCards || [];
                            // 模拟 e.requestResponse
                            const cixiongResp = await gameEngine.requestResponse(t, {
                                responseType: 'cixiong',
                                reason: '雌雄双股剑：请选择弃手牌或让对方摸牌',
                                aiDecide: async () => (targetHandCards.length > 0 ? { response: 'discard' } : { response: 'draw' })
                            });
                            if (cixiongResp.response === 'discard' && targetHandCards.length > 0) {
                                // 模拟选牌
                                const pickResp = await gameEngine.requestResponse(t, {
                                    responseType: 'cixiong_discard',
                                    reason: '雌雄双股剑效果：请选择一张手牌弃置',
                                    aiDecide: async () => ({ card: targetHandCards[0] })
                                });
                                let discardCard = pickResp.cardId ? targetHandCards.find(c => c.id === pickResp.cardId) : targetHandCards[0];
                                if (discardCard) {
                                    t.handCards = t.handCards.filter(c => c.id !== discardCard.id);
                                    discardCalls.push({ playerId: t.id, cardId: discardCard.id, from: 'hand' });
                                }
                            } else {
                                // 让 attacker 摸 1 张牌
                                gameEngine.emit('card_draw', { playerId: player.id, count: 1, reason: 'cixiong' });
                            }
                        }
                    }
                }
            },
            // 第 24 批（2026-06-12）无双改造：统一查询接口 mock
            // 真实逻辑：聚合所有技能的 getRequiredShanCountForSha，本测试无双 = 1
            getRequiredShanCountForSha: () => 1,
            // 第 23 批（2026-06-12）：SkillRegistry.hasPlayerSkill mock
            // 真实逻辑：检查玩家是否已挂载指定 skill 实例
            // P25 批次 3（2026-06-13）：根据装备自动判断（与真实 _attachEquipmentSkill 行为一致）
            hasPlayerSkill: (player, skillId) => {
                if (!player || !player.equipments) return false;
                // 武器类装备：key 匹配 skillId
                if (player.equipments.weapon && player.equipments.weapon.key === skillId) return true;
                // 防具类装备：key 匹配 skillId
                if (player.equipments.armor && player.equipments.armor.key === skillId) return true;
                // 马匹（+1/-1）→ horsePlus/horseMinus
                if (skillId === 'horsePlus' && player.equipments.horsePlus) return true;
                if (skillId === 'horseMinus' && player.equipments.horseMinus) return true;
                return false;
            },
            // 修复（2026-07-14）：天义 shaDisabled 迁移到 markers.tianyi，由 SkillRegistry.isShaDisabled 聚合查询
            //   真实逻辑：聚合所有技能实例的 isShaDisabled 钩子，任一返回 true 即禁出杀
            //   本测试 mock 直接读 player.markers.tianyi.shaDisabled
            isShaDisabled: (player) => Boolean(player?.markers?.tianyi?.shaDisabled)
        },

        waitForResponse: async (playerId, responseType) => {
            const resp = humanResponses.get(`${playerId}:${responseType}`);
            if (resp) return resp;
            return { response: 'pass', cardId: null };
        },

        requestResponse: async (player, opts) => {
            const resp = humanResponses.get(`${player.id}:${opts.responseType}`);
            if (resp) return resp;
            return { response: 'pass', cardId: null };
        },

        // 借刀改造后使用的 _promptAndPlayJiedaoSha（如果调用，应当走 executeSha 流程）
        _promptAndPlayJiedaoSha: async (attacker, targetA, targetB) => {
            // 借刀出杀：targetA 自己出杀（用 executeSha 流程）
            const shaCard = targetA.handCards.find(c => ['sha', 'huosha', 'leisha'].includes(c.key));
            if (shaCard) {
                return await gameEngine.__shaUseSystemRef.execute(targetA, targetB, { skipShaCount: true, viaJiedao: true }, shaCard);
            }
            return { success: false, reason: 'no_sha' };
        },

        // shaUseSystem 引用（外部绑定，供借刀等场景调用 executeSha）
        __shaUseSystemRef: { execute: async () => ({ success: false, error: 'not bound' }) },

        // askSkillUse（寒冰剑/贯石斧/青龙偃月刀/猛进；铁骑已在 GameEngine.handleTimingCanRespondShan）
        askSkillUse: async (player, opts) => {
            if (opts.responseType === 'tieji' || opts.responseType === 'guanshi_activate'
                || opts.responseType === 'hanbing_choice' || opts.responseType === 'mengjin_select'
                || opts.responseType === 'qinglong_continue') {
                // 默认人类决策：mock 决定是否使用
                const humanResp = humanResponses.get(`${player.id}:${opts.responseType}`);
                if (humanResp) return humanResp.response === 'use';
                return false;
            }
            return false;
        },
        askAndPick: async (player, opts) => {
            const humanResp = humanResponses.get(`${player.id}:${opts.responseType}`);
            if (humanResp) return humanResp;
            return { used: false };
        },
        executeQianxi: async () => {},

        GAME_PHASES: { PLAY: 'play' }
    };

    gameEngine._setupShaResponseListeners();

    return { gameEngine, emitted, timingCalls, damageCalls, useCardCalls, discardCalls, executeShaCalls, handlers };
}

describe('ShaUseSystem', () => {
    describe('基础流程', () => {
        it('无闪 → 命中伤害', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A' });
            const target = makePlayer({ id: 't1', name: 'T' });
            const { gameEngine, damageCalls, timingCalls } = makeEngine({ players: [attacker, target] });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.__shaUseSystemRef = shaUseSystem;
            // 注册 4 个杀使用时点
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            const sha = makeCard({ key: 'sha', id: 'sha1' });
            const result = await shaUseSystem.execute(attacker, target, {}, sha);

            expect(result.success).toBe(true);
            expect(result.dodged).toBe(false);
            expect(damageCalls).toHaveLength(1);
            expect(damageCalls[0].damage).toBe(1);
            // 时点：modifyShaNeeded / beforeShaResolve / [ShanResponse] / beforeShaHit / afterShaHit
            const beforeShaResolve = timingCalls.find(t => t.timing === 'beforeShaResolve');
            expect(beforeShaResolve).toBeTruthy();
            const afterShaHit = timingCalls.find(t => t.timing === 'afterShaHit');
            expect(afterShaHit).toBeTruthy();
        });

        it('有闪（AI 出闪） → dodged=true，伤害 = 0', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A' });
            const target = makePlayer({ id: 't1', name: 'T' });
            const { gameEngine, damageCalls } = makeEngine({
                players: [attacker, target],
                shanResponseResult: { dodged: true, shanCards: [makeCard({ key: 'shan' })], reason: 'ai_shan' }
            });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            const result = await shaUseSystem.execute(attacker, target, {}, makeCard({ key: 'sha' }));
            expect(result.success).toBe(true);
            expect(result.dodged).toBe(true);
            expect(damageCalls).toHaveLength(0);
        });
    });

    describe('边界检查', () => {
        it('目标为空 → 返回 error', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A' });
            const { gameEngine } = makeEngine({ players: [attacker] });
            const shaUseSystem = new ShaUseSystem(gameEngine);

            const result = await shaUseSystem.execute(attacker, null, {}, makeCard({ key: 'sha' }));
            expect(result.success).toBe(false);
            expect(result.error).toContain('目标');
        });

        it('目标已死 → 返回 error', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A' });
            const target = makePlayer({ id: 't1', name: 'T', isDead: true });
            const { gameEngine } = makeEngine({ players: [attacker, target] });
            const shaUseSystem = new ShaUseSystem(gameEngine);

            const result = await shaUseSystem.execute(attacker, target, {}, makeCard({ key: 'sha' }));
            expect(result.success).toBe(false);
            expect(result.error).toContain('死亡');
        });

        it('attacker.markers.tianyi.shaDisabled（天义拼点失败） → 返回 error', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A', markers: { tianyi: { shaDisabled: true } } });
            const target = makePlayer({ id: 't1', name: 'T' });
            const { gameEngine } = makeEngine({ players: [attacker, target] });
            const shaUseSystem = new ShaUseSystem(gameEngine);

            const result = await shaUseSystem.execute(attacker, target, {}, makeCard({ key: 'sha' }));
            expect(result.success).toBe(false);
            expect(result.error).toContain('天义');
        });

        it('距离过远（默认 isInAttackRange=true 可走通，false 拦截）', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A' });
            const target = makePlayer({ id: 't1', name: 'T' });
            const { gameEngine } = makeEngine({ players: [attacker, target], isInAttackRangeResult: false });
            const shaUseSystem = new ShaUseSystem(gameEngine);

            const result = await shaUseSystem.execute(attacker, target, {}, makeCard({ key: 'sha' }));
            expect(result.success).toBe(false);
            expect(result.error).toContain('距离');
        });

        it('流离重定向（liuliRedirected=true）→ 跳过距离判断', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A' });
            const target = makePlayer({ id: 't1', name: 'T' });
            const { gameEngine, damageCalls } = makeEngine({ players: [attacker, target], isInAttackRangeResult: false });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            const result = await shaUseSystem.execute(attacker, target, { liuliRedirected: true }, makeCard({ key: 'sha' }));
            // 跳过距离 → 应该正常进入杀流程
            expect(result.success).toBe(true);
            expect(damageCalls).toHaveLength(1);
        });

        it('杀次数用尽（自己出杀阶段已用完）→ 返回 error', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A' });
            const target = makePlayer({ id: 't1', name: 'T' });
            // 当前玩家是 attacker，shaCount=1，shaLimit=1
            const { gameEngine } = makeEngine({
                players: [attacker, target],
                getShaLimitResult: 1
            });
            gameEngine.shaCount.set(attacker.id, 1);
            const shaUseSystem = new ShaUseSystem(gameEngine);

            const result = await shaUseSystem.execute(attacker, target, {}, makeCard({ key: 'sha' }));
            expect(result.success).toBe(false);
            expect(result.error).toContain('次数');
        });
    });

    describe('装备效果（仁王/藤甲/青钢剑）', () => {
        it('仁王盾 + 黑色杀 → cancelled', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A' });
            const target = makePlayer({ id: 't1', name: 'T', equipments: { armor: { key: 'renwang', name: '仁王盾' } } });
            const { gameEngine, damageCalls, timingCalls } = makeEngine({ players: [attacker, target] });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            const result = await shaUseSystem.execute(attacker, target, { cardColor: 'black' }, makeCard({ key: 'sha' }));
            expect(result.success).toBe(true);
            expect(result.dodged).toBe(true);
            expect(result.reason).toBe('renwang');
            expect(damageCalls).toHaveLength(0);
        });

        it('藤甲 + 普通杀 → cancelled', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A' });
            const target = makePlayer({ id: 't1', name: 'T', equipments: { armor: { key: 'tengjia', name: '藤甲' } } });
            const { gameEngine, damageCalls } = makeEngine({ players: [attacker, target] });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            const result = await shaUseSystem.execute(attacker, target, { cardColor: 'red' }, makeCard({ key: 'sha' }));
            expect(result.dodged).toBe(true);
            expect(result.reason).toBe('tengjia');
            expect(damageCalls).toHaveLength(0);
        });

        it('青钢剑 → context.ignoreArmor=true（藤甲无效）', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A', equipments: { weapon: { key: 'qinggang', name: '青钢剑' } } });
            const target = makePlayer({ id: 't1', name: 'T', equipments: { armor: { key: 'tengjia', name: '藤甲' } } });
            const { gameEngine, damageCalls, timingCalls } = makeEngine({ players: [attacker, target] });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            const result = await shaUseSystem.execute(attacker, target, { cardColor: 'red' }, makeCard({ key: 'sha' }));
            // 青钢剑无视藤甲，命中伤害
            expect(damageCalls).toHaveLength(1);
        });

        it.skip('铁骑（已迁移到 ShanResponseSystem canRespondShan 时点 — 见 GameEngine.handleTimingCanRespondShan）', () => {});

        // ====== P37 回归测试（2026-06-16）：装备 perspective 过滤 ======
        // 修复前 bug：attacker 装备藤甲/仁王盾/青釭剑 会导致杀被错误取消/防具被错误无视
        // 修复：3 个技能类 onBeforeShaResolve 头部加防御性判断
        //   - 武器类（青釭剑）→ 仅 attacker 视角生效
        //   - 防具类（仁王盾/藤甲）→ 仅 target 视角生效

        it('P37 回归：attacker 装备藤甲 → 杀应该命中（不应该被取消）', async () => {
            const attacker = makePlayer({
                id: 'a1', name: 'A',
                equipments: { armor: { key: 'tengjia', name: '藤甲' } }  // attacker 装备藤甲
            });
            const target = makePlayer({ id: 't1', name: 'T' });  // target 不装备
            const { gameEngine, damageCalls } = makeEngine({ players: [attacker, target] });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            const result = await shaUseSystem.execute(attacker, target, { cardColor: 'red' }, makeCard({ key: 'sha' }));
            // P37 修复后：attacker 装备藤甲不应影响攻击效果
            expect(result.dodged).toBeFalsy();
            expect(result.dodged).not.toBe(true);
            expect(damageCalls).toHaveLength(1);  // 命中伤害
        });

        it('P37 回归：attacker 装备仁王盾 + 黑色杀 → 杀应该命中（不应该被取消）', async () => {
            const attacker = makePlayer({
                id: 'a1', name: 'A',
                equipments: { armor: { key: 'renwang', name: '仁王盾' } }  // attacker 装备仁王盾
            });
            const target = makePlayer({ id: 't1', name: 'T' });  // target 不装备
            const { gameEngine, damageCalls } = makeEngine({ players: [attacker, target] });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            const result = await shaUseSystem.execute(attacker, target, { cardColor: 'black' }, makeCard({ key: 'sha' }));
            // P37 修复后：attacker 装备仁王盾不应影响自己使用的黑色杀
            expect(result.dodged).toBeFalsy();
            expect(damageCalls).toHaveLength(1);  // 命中伤害
        });

        it('P37 回归：target 装备青釭剑 → target 的防具仍然生效（不应该被无视）', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A' });  // attacker 不装备青釭剑
            const target = makePlayer({
                id: 't1', name: 'T',
                equipments: {
                    weapon: { key: 'qinggang', name: '青釭剑' },  // target 装备青釭剑（错误场景）
                    armor: { key: 'tengjia', name: '藤甲' }      // target 同时装备藤甲
                }
            });
            const { gameEngine, damageCalls } = makeEngine({ players: [attacker, target] });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            const result = await shaUseSystem.execute(attacker, target, { cardColor: 'red' }, makeCard({ key: 'sha' }));
            // P37 修复后：target 装备的青釭剑不应影响 attacker 的杀
            // 藤甲应该正常生效（target 装备藤甲）
            expect(result.dodged).toBe(true);
            expect(result.reason).toBe('tengjia');
            expect(damageCalls).toHaveLength(0);  // 藤甲防住
        });
    });

    describe('闪避后时点（贯石斧/青龙偃月刀/猛进）', () => {
        it('贯石斧 + 手牌≥2 + 玩家使用 → forceHit=true', async () => {
            const attacker = makePlayer({
                id: 'a1', name: 'A', isAI: false,
                equipments: { weapon: { key: 'guanshi', name: '贯石斧' } },
                handCards: [makeCard({ key: 'sha' }), makeCard({ key: 'shan' }), makeCard({ key: 'jiu' })]
            });
            const target = makePlayer({ id: 't1', name: 'T' });
            const { gameEngine, damageCalls, discardCalls } = makeEngine({
                players: [attacker, target],
                shanResponseResult: { dodged: true, shanCards: [makeCard({ key: 'shan' })] }
            });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));
            // mock 贯石斧决策 = 使用
            gameEngine.askSkillUse = async (player, opts) => {
                if (opts.responseType === 'guanshi_activate') return true;
                return false;
            };

            const result = await shaUseSystem.execute(attacker, target, {}, makeCard({ key: 'sha' }));
            expect(result.success).toBe(true);
            expect(result.dodged).toBe(true);
            expect(result.forceHit).toBe(true);
            // 强制命中，伤害被施加
            expect(damageCalls.length).toBeGreaterThanOrEqual(1);
            // 贯石斧弃置两张牌
            expect(discardCalls.length).toBeGreaterThanOrEqual(2);
        });

        it('青龙偃月刀 + 手牌有杀 + 玩家使用 → continueSha=true', async () => {
            const extraSha = makeCard({ key: 'sha', id: 'sha2' });
            const attacker = makePlayer({
                id: 'a1', name: 'A', isAI: false,
                equipments: { weapon: { key: 'qinglong', name: '青龙偃月刀' } },
                handCards: [extraSha]
            });
            const target = makePlayer({ id: 't1', name: 'T' });
            const { gameEngine, useCardCalls, executeShaCalls } = makeEngine({
                players: [attacker, target],
                shanResponseResult: { dodged: true }
            });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));
            // mock 青龙偃月刀 = 继续出杀
            gameEngine.askAndPick = async (player, opts) => {
                if (opts.responseType === 'qinglong_continue') {
                    return { used: true, cardId: extraSha.id };
                }
                return { used: false };
            };

            const result = await shaUseSystem.execute(attacker, target, {}, makeCard({ key: 'sha' }));
            expect(result.dodged).toBe(true);
            // 继续出杀调用了 useCardFromHand（从手牌移除续杀牌）
            expect(useCardCalls.length).toBeGreaterThanOrEqual(1);
            expect(useCardCalls[0].cardId).toBe(extraSha.id);
            // 续杀走完整杀结算流程（executeSha）
            expect(executeShaCalls.length).toBeGreaterThanOrEqual(1);
            expect(executeShaCalls[0].cardId).toBe(extraSha.id);
            expect(executeShaCalls[0].targetId).toBe(target.id);
            expect(executeShaCalls[0].additionalData.skipShaCount).toBe(true);
        });
    });

    describe('命中伤害前时点（寒冰剑/潜袭）', () => {
        it('寒冰剑 + 玩家使用 → skipDamage=true', async () => {
            const attacker = makePlayer({
                id: 'a1', name: 'A', isAI: false,
                equipments: { weapon: { key: 'hanbing', name: '寒冰剑' } }
            });
            const target = makePlayer({ id: 't1', name: 'T', handCards: [makeCard({ key: 'sha' })] });
            const { gameEngine, damageCalls, emitted } = makeEngine({
                players: [attacker, target],
                getTargetCardsResult: [{ cardId: 'target_card_1', card: makeCard({ key: 'sha' }), zone: 'hand', slot: null }]
            });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));
            gameEngine.askSkillUse = async (player, opts) => {
                if (opts.responseType === 'hanbing_choice') return true;
                return false;
            };

            const result = await shaUseSystem.execute(attacker, target, {}, makeCard({ key: 'sha' }));
            expect(result.hanbingDiscard).toBe(true);
            // 没有伤害
            expect(damageCalls).toHaveLength(0);
            // 寒冰剑效果 emit 了
            expect(emitted.some(e => e.event === 'equip_effect' && e.data.equip === '寒冰剑')).toBe(true);
        });
    });

    describe('命中伤害后时点（麒麟弓）', () => {
        it('麒麟弓 + 目标有坐骑 → 弃置坐骑', async () => {
            const attacker = makePlayer({
                id: 'a1', name: 'A', isAI: true,  // AI 路径自动弃置坐骑
                equipments: { weapon: { key: 'qilin', name: '麒麟弓' } }
            });
            const horseCard = makeCard({ key: 'horse_plus', name: '+1马', id: 'horse1' });
            const target = makePlayer({
                id: 't1', name: 'T',
                equipments: { horsePlus: horseCard }
            });
            const { gameEngine, damageCalls, discardCalls } = makeEngine({ players: [attacker, target] });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            const result = await shaUseSystem.execute(attacker, target, {}, makeCard({ key: 'sha' }));
            // 麒麟弓弃置了 target 的 +1马
            expect(discardCalls.some(d => d.cardId === horseCard.id)).toBe(true);
        });
    });

    describe('场景：借刀杀人（targetA 出杀走 executeSha 流程）', () => {
        it('借刀：attacker 用杀 → targetA 借刀出杀 → targetB 走 executeSha 流程（不是 executeShaResponse）', async () => {
            // attacker 是杀的使用者，targetA 是被借刀者，targetB 是原 attacker
            const attacker = makePlayer({ id: 'atk', name: '借刀者' });
            const targetA = makePlayer({ id: 'tA', name: '被借刀者', handCards: [makeCard({ key: 'sha' })] });
            const targetB = makePlayer({ id: 'tB', name: '原攻击者' });
            const { gameEngine, damageCalls } = makeEngine({ players: [attacker, targetA, targetB] });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.__shaUseSystemRef = shaUseSystem;
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            // 调用借刀出杀流程（targetA 出杀）
            const result = await gameEngine._promptAndPlayJiedaoSha(attacker, targetA, targetB);
            expect(result.success).toBe(true);
            expect(result.dodged).toBe(false);
            // 目标 B 受到伤害（说明走了 executeSha 流程，而不是 executeShaResponse）
            expect(damageCalls).toHaveLength(1);
            expect(damageCalls[0].targetId).toBe(targetB.id);
        });
    });

    describe('场景：乱舞（每个目标各走一次 executeSha）', () => {
        it('乱舞：attacker 对多个目标出杀，每个目标独立走一次 executeSha', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A' });
            const t1 = makePlayer({ id: 't1', name: 'T1' });
            const t2 = makePlayer({ id: 't2', name: 'T2' });
            const { gameEngine, damageCalls } = makeEngine({ players: [attacker, t1, t2] });
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            // 乱舞：attacker 对每个目标出一次杀
            for (const target of [t1, t2]) {
                // 模拟乱舞：每次出杀走 executeSha，且每次跳过杀次数检查（不是自己出杀阶段）
                const result = await shaUseSystem.execute(attacker, target, { skipShaCount: true }, makeCard({ key: 'sha' }));
                expect(result.success).toBe(true);
            }
            // 两个目标各受一次伤害
            expect(damageCalls).toHaveLength(2);
            expect(damageCalls[0].targetId).toBe(t1.id);
            expect(damageCalls[1].targetId).toBe(t2.id);
        });
    });

    describe('酒 buff', () => {
        it('酒 buff + 杀 → damage=2', async () => {
            const attacker = makePlayer({ id: 'a1', name: 'A' });
            const target = makePlayer({ id: 't1', name: 'T' });
            const { gameEngine, damageCalls } = makeEngine({ players: [attacker, target] });
            // 设置酒 buff（Bug 3 修复：jiuBuffPlayers 表示"酒 buff 待消耗"，与 jiuUsedPlayers 限次标记分离）
            gameEngine.jiuBuffPlayers.set(attacker.id, true);
            const shaUseSystem = new ShaUseSystem(gameEngine);
            gameEngine.registerTimingHandler('beforeShaResolve', (ctx) => shaUseSystem.handleTimingBeforeShaResolve(ctx));
            gameEngine.registerTimingHandler('afterShaDodged', (ctx) => shaUseSystem.handleTimingAfterShaDodged(ctx));
            gameEngine.registerTimingHandler('beforeShaHit', (ctx) => shaUseSystem.handleTimingBeforeShaHit(ctx));
            gameEngine.registerTimingHandler('afterShaHit', (ctx) => shaUseSystem.handleTimingAfterShaHit(ctx));

            const result = await shaUseSystem.execute(attacker, target, {}, makeCard({ key: 'sha' }));
            expect(damageCalls[0].damage).toBe(2);
        });
    });
});
