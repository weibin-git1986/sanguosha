// 立刻型锦囊系统 — 处理所有"使用后立刻结算"的锦囊
// 第 32 批 P33b2（2026-06-15）：从 GameEngine 抽取
//
// 涵盖 8 种立刻型锦囊 + 借刀辅助：
//   - 无中生有 (wuzhong)         — 摸 2 张
//   - 过河拆桥 (guohe)           — 选 1 张弃
//   - 顺手牵羊 (shunshou)        — 选 1 张拿
//   - 决斗 (juedou)              — 拼杀
//   - 火攻 (huogong)             — 展示同花色+扣血
//   - 铁索连环 (tiesuo)          — 横置/重置
//   - 五谷丰登 (wugu)            — 亮 N 张抢
//   - 借刀杀人 (jiedao)          — 借杀/夺武器
//
// 抽取原则：
//   - 通过 this.engine 访问所有共享状态（players/deck/skillRegistry/systems）
//   - 调用方经 TrickSystem 顶层路由
//   - 保持方法签名（player, target?, card?）不变
//   - 跨系统调用走 GameEngine 顶层代理方法（executeSha/dealDamageAsync/discardCard/...）

import { Utils, CARD_FAILURE_TYPES, makeCardFailureResult } from '../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { ACTION_TYPES } from './GameEngine.js';
import { SHA_KEYS } from '../skills/BaseSkill.js';

// 火攻展示花色用（与 GameEngine.js 内部 SUIT_NAMES/SUIT_NAMES_CN 保持一致）
const SUIT_NAMES = {
    heart: '♥',
    spade: '♠',
    club: '♣',
    diamond: '♦'
};

const SUIT_NAMES_CN = {
    heart: '红桃',
    spade: '黑桃',
    club: '梅花',
    diamond: '方块'
};

export class ImmediateTrickSystem {
    constructor(engine) {
        this.engine = engine;
    }

    // ===== 无中生有 =====
    async executeWuzhong(player) {
        const e = this.engine;
        const result = await e.drawCardsAsync(player, 2, {
            phase: 'card',
            reason: 'wuzhong'
        });
        const cards = result.cards;
        // 摸牌日志由 drawCardsAsync 统一输出（含手牌变化），此处不再重复记录
        return { success: true, cards: cards.map(c => c.toJSON ? c.toJSON() : c) };
    }

    // ===== 过河拆桥 =====
    // 2026-07-07 流程对齐：目标卡牌选择提前到无懈可击之前
    //   - additionalData.targetCardId 由 GameEngine._resolveTargetCardForGuoheShunshou 在无懈前预选
    //   - 若 additionalData.targetCardId 存在则直接使用
    //   - 兜底：预选失效时用 selectTargetCardForTrick（AI 决策，不再弹窗，避免与无懈前弹窗重复）
    async executeGuohe(player, target, card, additionalData = {}) {
        const e = this.engine;
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: player, target, cardKey: 'guohe', card, cancelled: false };
        await e.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return makeCardFailureResult(CARD_FAILURE_TYPES.TARGET_CANCELLED, beforeTargetCtx.cancelReason || '目标不可被指定');
        }

        // 官方规则对齐（2026-07-14 用户纠正）：过河拆桥可弃置手牌/装备/判定区牌
        // （含判定区，如乐不思蜀/闪电/兵粮寸断）。顺手牵羊同理也可作用于判定区。
        const available = e.getTargetCards(target);
        if (available.length === 0) return { success: true };

        // 使用预选的目标卡牌（流程对齐：无懈前已选定）
        let cardInfo = null;
        if (additionalData.targetCardId) {
            cardInfo = available.find(c => c.cardId === additionalData.targetCardId);
        }

        // 兜底：预选失效（极端情况）→ AI 决策取首张，避免流程卡住；不再弹窗
        if (!cardInfo) {
            cardInfo = this.selectTargetCardForTrick(player, target, 'guohe', available);
        }

        if (cardInfo) {
            // 第 30 批修复（2026-07-10）：日志在移除卡牌之前输出
            // 原问题：removeCardFromTarget 移除装备时触发白银狮子等效果（heal 日志先出），
            //   导致过河拆桥的 [card] 日志在 heal 日志之后，时序颠倒
            e.log(`${e.getPlayerLogName(player)} 对 ${e.getPlayerLogName(target)} 使用【过河拆桥】弃置了${cardInfo.zone === 'hand' ? '手牌' : cardInfo.zone === 'equip' ? '装备' : '判定牌'}${Utils.formatCard(cardInfo.card)}`, 'card');
            await e.removeCardFromTarget(target, cardInfo);
            e.emit('card_removed', { targetId: target.id, cardId: cardInfo.cardId, card: cardInfo.card.toJSON ? cardInfo.card.toJSON() : cardInfo.card, zone: cardInfo.zone, gameState: e.getGameState() });
            return { success: true, discarded: cardInfo.card.toJSON ? cardInfo.card.toJSON() : cardInfo.card };
        }
        return { success: true };
    }

    // ===== 顺手牵羊 =====
    // 2026-07-07 流程对齐：目标卡牌选择提前到无懈可击之前（同 executeGuohe）
    async executeShunshou(player, target, card, additionalData = {}) {
        const e = this.engine;
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: player, target, cardKey: 'shunshou', card, cancelled: false };
        await e.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return makeCardFailureResult(CARD_FAILURE_TYPES.TARGET_CANCELLED, beforeTargetCtx.cancelReason || '目标不可被指定');
        }

        // 官方规则对齐（2026-07-14 用户纠正）：顺手牵羊可获得手牌/装备/判定区牌，
        // 与过河拆桥一致，均可作用于判定区（如乐不思蜀/闪电/兵粮寸断）。
        const available = e.getTargetCards(target);
        if (available.length === 0) return { success: true };

        // 使用预选的目标卡牌（流程对齐：无懈前已选定）
        let cardInfo = null;
        if (additionalData.targetCardId) {
            cardInfo = available.find(c => c.cardId === additionalData.targetCardId);
        }

        // 兜底：预选失效（极端情况）→ AI 决策取首张，避免流程卡住；不再弹窗
        if (!cardInfo) {
            cardInfo = this.selectTargetCardForTrick(player, target, 'shunshou', available);
        }

        if (cardInfo) {
            // 第 30 批修复（2026-07-10）：日志在移除卡牌之前输出（同过河拆桥修复）
            e.log(`${e.getPlayerLogName(player)} 对 ${e.getPlayerLogName(target)} 使用【顺手牵羊】获得了${cardInfo.zone === 'hand' ? '手牌' : cardInfo.zone === 'equip' ? '装备' : '判定牌'}${Utils.formatCard(cardInfo.card)}`, 'card');
            await e.takeCardFromPlayer(target, cardInfo.card, player, { reason: 'shunshou' });
            e.emit('card_stolen', { sourceId: player.id, targetId: target.id, cardId: cardInfo.cardId, zone: cardInfo.zone, gameState: e.getGameState() });
            return { success: true, gained: cardInfo.card.toJSON ? cardInfo.card.toJSON() : cardInfo.card };
        }
        return { success: true };
    }

    /**
     * AI 决策：为过河拆桥/顺手牵羊选择目标卡牌
     * 公共方法，供 GameEngine.useCard 在无懈可击询问前调用，确保 AI 也走"先选目标卡牌再问无懈"的统一流程
     * @param {Object} player   使用方
     * @param {Object} target   目标
     * @param {string} cardKey  'guohe' 或 'shunshou'
     * @param {Array}  available 可选卡牌列表（getTargetCards 返回值）；若不传则内部调用 getTargetCards
     * @returns {Object|null} cardInfo { card, cardId, zone, slot? }
     */
    selectTargetCardForTrick(player, target, cardKey, available = null) {
        const e = this.engine;
        if (!target) return null;
        const list = available || e.getTargetCards(target);
        if (list.length === 0) return null;

        const registry = e.skillRegistry;
        if (registry && typeof registry.pickBestCardsForAction === 'function') {
            const scenario = cardKey === 'guohe' ? 'dismantle' : 'take';
            const opts = { target, scenario, count: 1, pick: 'high', context: { evaluator: player, gameState: e.getGameState() } };
            if (cardKey === 'shunshou') opts.taker = player;
            const best = registry.pickBestCardsForAction(list, opts);
            return best[0] || list[0];
        }
        // 兜底：随机选
        return list[Math.floor(Math.random() * list.length)];
    }

    // ===== 决斗 =====
    async executeJuedou(initiator, target, card) {
        const e = this.engine;
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: initiator, target, cardKey: 'juedou', card, cancelled: false };
        await e.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return makeCardFailureResult(CARD_FAILURE_TYPES.TARGET_CANCELLED, beforeTargetCtx.cancelReason || '目标不可被指定');
        }

        // 移除重复 log（useCard 入口已输出"使用了（花色 点数）【决斗】，目标：Y"）
        let attacker = target;
        let defender = initiator;

        let _duelExchangeCount = 0;
        const _MAX_DUEL_EXCHANGES = 50;  // 安全阀：防止异常情况下无限循环（正常游戏不超过 10 次）

        while (true) {
            if (e.gameState === 'ended') return { success: true, gameEnded: true };
            if (++_duelExchangeCount > _MAX_DUEL_EXCHANGES) {
                e.log(`【决斗】交换次数超过安全上限（${_MAX_DUEL_EXCHANGES}），强制终止`, 'system');
                await e.dealDamageAsync(attacker, defender, 1, 'normal', false, card);
                return { success: true, loser: attacker.id, reason: 'max_exchanges_reached' };
            }

            // 第 24 批（2026-06-12）：无双改造
            // 改调统一查询接口 e.skillRegistry.getRequiredShaCountForJuedou(attacker, defender, card)
            // 替代原来的 triggerTimingSync('modifyJuedouShaNeeded')（0 个技能监听，无双永远不触发）
            // 见 MIGRATION_CLIENT_TODO.md:2225 P2 任务
            const needShaCount = e.skillRegistry?.getRequiredShaCountForJuedou(attacker, defender, card) || 1;
            const wushuangActive = needShaCount > 1;
            const extraReason = wushuangActive ? '（无双效果：需打出两张杀）' : '';

            // 架构修复（C3，2026-07-27）：AI 决斗出杀决策移到无双查询之后
            //   原问题：AI 队友保护逻辑在无双查询之前硬编码"需要1张"，
            //         导致无双需要 2 张时日志仍显示 1 张，且绕过无双技能查询路径。
            //   修复：先查询无双 needShaCount，再用 AIBrain.shouldPlayShaInJuedou 决策，
            //         保证 AI 不出杀时也经过完整的技能查询路径，日志显示正确的需要张数。
            //   决策逻辑由 AIBrain.shouldPlayShaInJuedou 统一管理（责权分离）。
            if (attacker.isAI && defender) {
                const aiBrain = e.aiBrain;
                if (aiBrain && typeof aiBrain.shouldPlayShaInJuedou === 'function') {
                    const shouldPlay = aiBrain.shouldPlayShaInJuedou(attacker, defender);
                    if (!shouldPlay) {
                        const protectReason = defender.role === 'lord' ? 'ai_protect_lord' : 'ai_protect_ally';
                        const targetDesc = defender.role === 'lord'
                            ? `保护主公 ${e.getPlayerLogName(defender)}`
                            : `保护血量更低的队友 ${e.getPlayerLogName(defender)}`;
                        e.log(`${e.getPlayerLogName(attacker)} 选择不出杀（${targetDesc}）`, 'skill', { playerId: attacker.id });
                        e.log(`${e.getPlayerLogName(attacker)} 未打出足够的【杀】（需要${needShaCount}张，打出0张），决斗失败`, 'damage', { playerId: attacker.id, responseTo: 'juedou', failed: true });
                        await e.dealDamageAsync(attacker, defender, 1, 'normal', false, card);
                        return { success: true, loser: attacker.id, reason: protectReason };
                    }
                }
            }

            // 统一杀响应流程：canRespondSha → askingForSha（激将）→ producingSha → 手牌出杀 → afterShaPlayed
            const shaResult = await e.executeShaResponse(attacker, defender, card, {
                shaNeeded: needShaCount,
                extraReason
            });

            if (!shaResult.dodged) {
                e.log(`${e.getPlayerLogName(attacker)} 未打出足够的【杀】（需要${needShaCount}张，打出${shaResult.playedCount || 0}张），决斗失败`, 'damage', { playerId: attacker.id, responseTo: 'juedou', failed: true });
                await e.dealDamageAsync(attacker, defender, 1, 'normal', false, card);
                return { success: true, loser: attacker.id };
            }

            [attacker, defender] = [defender, attacker];
        }
    }

    // ===== 火攻 =====
    async executeHuogong(player, target, card) {
        const e = this.engine;
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: player, target, cardKey: 'huogong', card, cancelled: false };
        await e.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return makeCardFailureResult(CARD_FAILURE_TYPES.TARGET_CANCELLED, beforeTargetCtx.cancelReason || '目标不可被指定');
        }

        // 移除重复 log（useCard 入口已输出"使用了（花色 点数）【火攻】，目标：Y"）
        if (target.handCards.length === 0) {
            e.log(`${e.getPlayerLogName(target)} 没有手牌，火攻无效`, 'system');
            return { success: true, effective: false };
        }

        const revealResult = await e.revealCardsAsync({
            player: target,
            source: player,
            context: 'huogong',
            responseType: 'huogong_show',
            reason: '火攻：请展示一张手牌'
        });

        if (!revealResult.success || revealResult.cards.length === 0) {
            e.log(`${e.getPlayerLogName(target)} 没有手牌展示，火攻无效`, 'system');
            return { success: true, effective: false };
        }

        const shownCard = revealResult.cards[0];
        const shownSuit = typeof shownCard.suit === 'object' ? shownCard.suit.name : shownCard.suit;
        const suitIcon = SUIT_NAMES[shownSuit] || '?';
        const suitNameCN = SUIT_NAMES_CN[shownSuit] || '未知';
        const shownCardData = shownCard.toJSON ? shownCard.toJSON() : shownCard;

        let matchCard = null;

        const huogongResp = await e.requestResponse(player, {
            responseType: 'huogong_match',
            reason: `火攻：${target.name}展示了${suitIcon}花色，是否弃置一张${suitNameCN}花色手牌？`,
            extraEmitData: {
                // 第 27 批修复（2026-07-09）：sourcePlayerId 应为使用方（player），不是展示方（target）
                // 原实现设为 target.id 导致客户端误判动作来源
                sourcePlayerId: player.id,
                shownCard: shownCardData
            },
            aiDecide: async () => {
                await e.aiWait(1000, 500, 500);
                const found = player.handCards.find(c => {
                    const cardSuit = typeof c.suit === 'object' ? c.suit.name : c.suit;
                    return cardSuit === shownSuit;
                });
                return found ? { card: found } : null;
            }
        });

        if (huogongResp.cardId) {
            const selectedCard = player.handCards.find(c => c.id === huogongResp.cardId);
            if (selectedCard) {
                const selectedSuit = typeof selectedCard.suit === 'object' ? selectedCard.suit.name : selectedCard.suit;
                if (selectedSuit === shownSuit) {
                    matchCard = selectedCard;
                }
            }
        }

        if (matchCard) {
            // 先输出日志，再实际弃置 — 保证落英等 afterCardDiscarded 时点触发的日志在弃牌日志之后
            // 第 27 批修复（2026-07-09）：日志补充 target 信息，明确火攻对象
            // 第 35 批修复（2026-07-10）：日志移到 discardCard 之前，保证 afterCardDiscarded 时点触发的日志在弃牌日志之后
            e.log(`${e.getPlayerLogName(player)} 弃置${Utils.formatCard(matchCard)}，对 ${e.getPlayerLogName(target)} 火攻生效`, 'card', { playerId: player.id, targetId: target.id, cardKey: 'huogong' });
            await e.discardCard(player, matchCard, { reason: 'huogong', silentLog: true });
            await e.dealDamageAsync(target, player, 1, 'fire', false, card);
            return { success: true, effective: true };
        } else {
            e.log(`${e.getPlayerLogName(player)} 未弃置${suitNameCN}花色手牌，对 ${e.getPlayerLogName(target)} 火攻无效`, 'card', { playerId: player.id, targetId: target.id, cardKey: 'huogong' });
            return { success: true, effective: false };
        }
    }

    // ===== 铁索连环 =====
    async executeTiesuo(player, targets, card) {
        const e = this.engine;
        const validTargets = (targets || []).filter(t => !t.isDead);
        if (validTargets.length === 0) return { success: false, error: '需要目标' };

        const filteredTargets = [];
        for (const t of validTargets) {
            const beforeTargetCtx = { source: player, target: t, cardKey: 'tiesuo', card, cancelled: false };
            await e.triggerTiming('beforeTargeted', beforeTargetCtx);
            if (!beforeTargetCtx.cancelled) {
                filteredTargets.push(t);
            }
        }
        // 符合规则的失败（Type 2）：所有目标都被帷幕/空城/谦逊等技能过滤
        // 卡牌已使用，不回退手牌，直接进弃牌堆
        if (filteredTargets.length === 0) return makeCardFailureResult(CARD_FAILURE_TYPES.TARGET_CANCELLED, '目标不可被指定');

        const targetNames = filteredTargets.map(t => t.name).join('、');
        const totalTiesuoTargets = filteredTargets.length;
        for (let tIdx = 0; tIdx < totalTiesuoTargets; tIdx++) {
            const target = filteredTargets[tIdx];
            const isWuxieCancelled = await e.askForWuxieForTarget(player, '铁索连环', target, {
                cardKey: 'tiesuo',
                card,
                futureTargets: filteredTargets,
                index: tIdx,
                total: totalTiesuoTargets
            });
            if (isWuxieCancelled) {
                // 第 31 批修复（2026-07-10）：移除冗余日志（WuxieSystem 已输出含使用者的抵消日志）
                await e.sleep(800);
                continue;
            }
            // 第 19 批（2026-06-12）：铁索连环 toggle 横置改用 ChainStateSystem
            // 旧实现：直接 `target.chained = !target.chained` + emit('chain_change')
            //   + 仅 chained=true 时触发 afterFlipOrChain（与官方规则不符）
            // 新实现：toggleChainAsync — 自动触发 beforeChain / afterChain / beforeUnchain / afterUnchain 时点
            //   + emit('player_chain' + 旧事件向后兼容) + log 统一
            await e.chainStateSystem.toggleChainAsync(target, {
                reason: 'tiesuo',
                source: player,
                skill: 'tiesuo'
            });
        }

        // 移除重复 log（useCard 入口已输出"使用了【铁索连环】，目标：..."）
        return { success: true };
    }

    // ===== 五谷丰登 =====
    async executeWugu() {
        const e = this.engine;
        const alivePlayers = e.players.filter(p => !p.isDead);
        const count = alivePlayers.length;
        const wuguCards = [];

        for (let i = 0; i < count; i++) {
            const card = e.deck.draw();
            if (card) wuguCards.push(card);
        }

        // 仅输出效果（使用 log 已由 useCard 统一入口输出）
        e.log(`亮出 ${wuguCards.length} 张牌（五谷丰登）`, 'card', { cardKey: 'wugu', playerCount: count });

        const revealedCards = [...wuguCards];
        const selectedCards = [];
        const cardOwners = {};

        const currentPlayer = e.getCurrentPlayer();
        const selectingOrder = [currentPlayer, ...e.getCounterClockwiseTargets(currentPlayer, false)];

        e.emit('wugu_reveal', { cards: wuguCards.map(c => c.toJSON ? c.toJSON() : c), selectingOrder: selectingOrder.map(p => p.id), gameState: e.getGameState() });

        const totalWuguTargets = selectingOrder.length;
        for (let wIdx = 0; wIdx < totalWuguTargets; wIdx++) {
            const player = selectingOrder[wIdx];
            if (player.isDead || revealedCards.length === 0) continue;

            e.emit('wugu_selecting', { playerId: player.id, cardOwners: Object.fromEntries(Object.entries(cardOwners)), gameState: e.getGameState() });

            const isWuxieCancelled = await e.askForWuxieForTarget(currentPlayer, '五谷丰登', player, {
                cardKey: 'wugu',
                futureTargets: selectingOrder,
                index: wIdx,
                total: totalWuguTargets
            });
            if (isWuxieCancelled) {
                // 第 31 批修复（2026-07-10）：移除冗余日志（同铁索连环）
                await e.sleep(800);
                continue;
            }

            let selectedCard = null;

            // 使用统一卡牌价值评估系统：五谷丰登选牌走 pickBestCardsForAction
            // 走玩家自己的技能修饰器（self_use 场景），如关羽选红牌有武圣加成
            const pickBestCard = () => {
                const registry = e.skillRegistry;
                if (registry && typeof registry.pickBestCardsForAction === 'function' && revealedCards.length > 0) {
                    const best = registry.pickBestCardsForAction(revealedCards, {
                        target: player,
                        scenario: 'self_use',
                        count: 1,
                        pick: 'high',
                        context: { evaluator: player, gameState: e.getGameState() }
                    });
                    return best[0] || revealedCards[0];
                }
                // 兜底：取第一张
                return revealedCards[0];
            };

            const wuguResp = await e.requestResponse(player, {
                responseType: 'wugu_select',
                reason: '五谷丰登：请选择一张牌',
                extraEmitData: {
                    revealedCards: revealedCards.map(c => c.toJSON ? c.toJSON() : c),
                    cardOwners: cardOwners,
                    selectedCards: selectedCards.map(c => c.id)
                },
                aiDecide: async () => {
                    await e.aiWait(1500, 800, 800);
                    return { card: pickBestCard() };
                }
            });

            let autoAssigned = false;
            if (wuguResp.cardId) {
                selectedCard = revealedCards.find(c => c.id === wuguResp.cardId);
            }
            if (!selectedCard) {
                selectedCard = revealedCards[0];
                autoAssigned = true;
            }

            if (selectedCard) {
                const cardIndex = revealedCards.indexOf(selectedCard);
                if (cardIndex !== -1) {
                    revealedCards.splice(cardIndex, 1);
                }

                selectedCards.push(selectedCard);
                cardOwners[selectedCard.id] = player.id;

                // 第 5 批 Step 3（2026-06-10）卡牌转移系统：走 gainCardsToHandAsync 统一入口
                await e.gainCardsToHandAsync(player, [selectedCard], {
                    reason: autoAssigned ? 'wugu_auto' : 'wugu',
                    source: 'judge'
                });
                e.log(`${e.getPlayerLogName(player)} ${autoAssigned ? '超时未选择，自动获得' : '从五谷丰登中选择了'}【${selectedCard.name}】`, 'card', { playerId: player.id, cardKey: selectedCard.key, cardName: selectedCard.name, source: autoAssigned ? 'wugu_auto' : 'wugu' });
                e.emit('wugu_selected', {
                    playerId: player.id,
                    cardId: selectedCard.id,
                    card: selectedCard.toJSON ? selectedCard.toJSON() : selectedCard,
                    remainingCards: revealedCards.map(c => c.toJSON ? c.toJSON() : c),
                    cardOwners,
                    autoAssigned,
                    gameState: e.getGameState()
                });
                e.emit('card_transfer', {
                    fromId: null,
                    toId: player.id,
                    cards: [selectedCard.toJSON ? selectedCard.toJSON() : selectedCard],
                    reason: autoAssigned ? 'wugu_auto' : 'wugu',
                    timestamp: Date.now()
                });
            }
        }

        if (revealedCards.length > 0) {
            // 修复（2026-07-14，Bug 11）：日志移到 discardCards 之前，遵循"先日志再弃置"惯例
            // 原实现：先 await discardCards（内部触发 afterCardDiscarded 时点 → 落英等技能可能获得牌）
            //         后输出日志，导致日志顺序看起来颠倒（落英获得牌的日志出现在"剩余牌进入弃牌堆"之前）
            // 修复后：先输出日志标记剩余牌进入弃牌堆的动作，再走 discardCards 触发落英
            e.log(`【五谷丰登】剩余 ${revealedCards.length} 张牌进入弃牌堆`, 'system');
            // 修复（2026-07-25 Bug 4）：落英违规触发于五谷丰登剩余牌
            //   原问题：discardCards 未传 reason，默认 'discard'，isDiscardReason('discard')=true → 落英误触发
            //   官方规则：五谷丰登剩余牌是"游戏机制清理"（无人选的牌进弃牌堆），不属于任何玩家"弃置"
            //   落英规则："其他角色**弃置**的牌中的梅花牌"——不含游戏机制清理的牌
            //   根因分析：
            //     (a) 非架构造成——discardCards 统一入口设计正确（reason 参数支持区分语义）
            //     (b) 非辅助函数造成——isDiscardReason 默认无 reason 视为弃置是兼容旧调用的合理设计
            //     (c) 影响范围：仅五谷丰登剩余牌场景的落英触发
            //   修复：传 'wugu_remaining' reason（不在 DISCARD_REASONS 中），isDiscardReason 返回 false
            await e.discardCards(revealedCards, null, 'wugu_remaining');
        }

        e.emit('wugu_complete', { cardOwners, discardedCount: revealedCards.length, gameState: e.getGameState() });

        return { success: true, cards: wuguCards.map(c => c.toJSON ? c.toJSON() : c), cardOwners };
    }

    // ===== 借刀杀人 =====
    async executeJiedao(player, targetA, targetB, card) {
        const e = this.engine;
        if (!targetA) return { success: false, error: '需要目标' };
        if (!targetA.equipments.weapon) return { success: false, error: '目标没有武器' };

        const beforeTargetCtx = { source: player, target: targetA, cardKey: 'jiedao', card, cancelled: false };
        await e.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return makeCardFailureResult(CARD_FAILURE_TYPES.TARGET_CANCELLED, beforeTargetCtx.cancelReason || '目标不可被指定');
        }

        if (!targetB) {
            const validTargets = e.players.filter(p => !p.isDead && p.id !== targetA.id && e.isInAttackRange(targetA, p));
            if (validTargets.length === 0) {
                return { success: false, error: '目标攻击范围内没有其他角色' };
            }
            if (player.isAI) {
                // isTeammate 接收 ID（GameEngine.isTeammate(player1Id, player2Id)）
                // 无非队友 targetB 时返回失败，不强制选队友（避免误伤）
                // 修复（2026-07-22 B05）：增加 p.id !== player.id 排除自己
                //   根因：isTeammate(traitorId, traitorId) 对内奸返回 false，导致内奸自己通过过滤被选为 targetB
                const nonTeammates = validTargets.filter(p => p.id !== player.id && !e.isTeammate(player.id, p.id));
                if (nonTeammates.length === 0) {
                    return { success: false, error: '无可选的非队友攻击目标' };
                }
                targetB = nonTeammates.reduce((a, b) => a.hp < b.hp ? a : b);
            } else {
                e.emit('response_required', {
                    playerId: player.id,
                    responseType: 'jiedao_target_b',
                    reason: `请选择 ${targetA.name} 攻击范围内的目标`,
                    targetAId: targetA.id,
                    validTargetIds: validTargets.map(p => p.id),
                    timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
                });
                const resp = await e.waitForResponse(player.id, 'jiedao_target_b', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
                if (resp.targetId) {
                    targetB = e.players.find(p => p.id === resp.targetId);
                }
                if (!targetB) {
                    return { success: false, error: '未选择攻击目标' };
                }
            }
        }

        // 第 27 批修复（2026-07-09）：简化日志，避免与 useCard 入口日志重复 targetA
        // useCard 入口已输出"使用了（花色 点数）【借刀杀人】，目标：targetA"
        // 此处只需补充 targetB 信息
        e.log(`${e.getPlayerLogName(player)} 指定 ${e.getPlayerLogName(targetB)} 为攻击目标`, 'card', { playerId: player.id, targetId: targetB.id, cardKey: 'jiedao' });

        // 统一路径：让 targetA 出杀（AI 自动选/人类弹窗）
        // targetA 出的杀是"使用杀流程"（executeSha），不是"响应杀流程"（executeShaResponse）
        // 之后 targetB 需走完整的 executeShanResponse 闪响应流程
        const jiedaoResult = await this._promptAndPlayJiedaoSha(targetA, player, targetB);
        if (jiedaoResult.used) {
            return { success: true, usedWeapon: true, usedSha: jiedaoResult.card };
        }

        // targetA 未出杀 → 武器归 player
        return this._transferJiedaoWeapon(targetA, player);
    }

    /**
     * 借刀：让 targetA 对 targetB 使用【杀】
     *
     * 2026-07-01 P3C 升级：支持转换技（武圣红牌→杀、龙胆闪→杀、丈八蛇矛合牌→杀等）
     * - AI：复用 getAIResponse('sha')（已支持转换技和合牌）
     * - 人类：解析 response 中的 convertedBy 和 cardIds 字段
     * - 合牌：处理 2 张源牌的情况
     *
     * @returns {Object} { used: boolean, card?, convertedBy? }
     */
    async _promptAndPlayJiedaoSha(targetA, player, targetB) {
        const e = this.engine;
        const shaKeys = SHA_KEYS;

        let shaCard = null;           // 单卡模式下的杀牌（真杀或单卡转换）
        let convertedBy = null;       // 转换技能 ID
        let combineCards = null;      // 合牌模式下的 2 张源牌（丈八蛇矛）

        if (targetA.isAI) {
            // 修复（2026-07-13）：借刀杀人 AI 决策修复
            //   原问题：AI 在 targetB 是盟友时仍执行出杀，导致忠臣杀主公、反贼杀反贼
            //   官方规则：被借刀方可选择不出杀（武器归借刀方）
            //   修复策略：targetB 是盟友时直接放弃出杀（牺牲武器，避免误伤盟友）
            //   复用 AIBrain.isAlly 统一敌我判断（基于 role/identity）
            const aiBrain = e.aiBrain;
            const isTargetBAlly = aiBrain ? aiBrain.isAlly(targetA, targetB) : (targetA.id === targetB.id);
            if (isTargetBAlly) {
                // 放弃出杀（武器归借刀方）
                return { used: false, card: null };
            }
            // AI：复用 getAIResponse('sha')（P1.3 重构后支持转换技和合牌）
            const aiResp = e.getAIResponse(targetA, 'sha');
            if (aiResp && aiResp.response === 'sha' && !aiResp.pass) {
                if (aiResp.cardIds && aiResp.cardIds.length >= 2) {
                    // 合牌模式（丈八蛇矛）
                    combineCards = aiResp.cardIds
                        .map(id => targetA.handCards.find(c => c.id === id))
                        .filter(Boolean);
                    if (combineCards.length < 2) combineCards = null;
                    convertedBy = aiResp.convertedBy || null;
                } else if (aiResp.cardId) {
                    // 单卡模式（真杀或单卡转换）
                    shaCard = targetA.handCards.find(c => c.id === aiResp.cardId);
                    convertedBy = aiResp.convertedBy || null;
                }
            }
        } else {
            // 人类：弹窗让 targetA 选牌或放弃
            e.emit('response_required', {
                playerId: targetA.id,
                responseType: 'sha',
                reason: `【${player.name}】借刀杀人，请对 ${targetB.name} 使用【杀】或放弃（武器归对方）`,
                sourcePlayerId: player.id,
                targetPlayerId: targetB.id,
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const response = await e.waitForResponse(targetA.id, 'sha', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            if ((response.response === 'play' || response.response === 'sha') && response.cardId) {
                // 单卡模式
                shaCard = targetA.handCards.find(c => c.id === response.cardId);
                convertedBy = response.convertedBy || null;
            } else if ((response.response === 'play' || response.response === 'sha') && response.cardIds && response.cardIds.length >= 2) {
                // 合牌模式（丈八蛇矛）
                combineCards = response.cardIds
                    .map(id => targetA.handCards.find(c => c.id === id))
                    .filter(Boolean);
                if (combineCards.length < 2) combineCards = null;
                convertedBy = response.convertedBy || null;
            }
        }

        // 合牌模式：构造虚拟杀
        if (combineCards && combineCards.length >= 2) {
            // 修复（2026-07-28）：花色点数继承对齐官方规则，复用 Utils.deriveVirtualCardAttributes
            // 原实现：suit='special', rank=0（全部丢失）— 违反官方规则
            // 修正：2 张源牌 → 按规则推导（同花色→继承，同点数→继承，同颜色→继承，不同→null）
            const jiedaoAttrs = Utils.deriveVirtualCardAttributes(combineCards);
            const virtualSha = {
                key: 'sha',
                name: '杀',
                type: 'basic',
                suit: jiedaoAttrs.suit,     // 按规则推导
                rank: jiedaoAttrs.rank,     // 按规则推导
                color: jiedaoAttrs.color,   // 按规则推导
                id: 'jiedao_combine_sha_' + Date.now(),
                isConvertedCard: true,
                convertedBy,
                convertedCards: combineCards.map(c => ({
                    id: c.id, key: c.key, name: c.name, suit: c.suit, rank: c.rank
                }))
            };

            // 从手牌移除 2 张源牌并进弃牌堆（走统一入口 loseCardsFromHandAsync）
            // 第 29 批重构（2026-07-09）：改用统一入口，触发完整时点（连营可正确触发）
            //   - silent:true 避免 emit cards_discarded（"使用"场景，非真正"弃牌"）
            //   - silentLog 默认 true（reason='use'），与上层技能日志不重复
            await e.loseCardsFromHandAsync(targetA, combineCards, {
                reason: 'use',
                destination: 'discard',
                silent: true
            });

            const skillName = convertedBy ? (e.skillRegistry?.getPlayerSkill?.(targetA, convertedBy)?.name || convertedBy) : null;
            if (skillName) {
                e.log(`${e.getPlayerLogName(targetA)} 发动【${skillName}】，将${combineCards.map(c => Utils.formatCard(c)).join('+')}当【杀】使用（借刀杀人）`, 'skill', {
                    playerId: targetA.id, skillId: convertedBy, useAs: 'sha'
                });
            }
            e.emit('card_played', {
                playerId: targetA.id,
                cardId: null,
                card: virtualSha,
                targets: [targetB.id],
                useAs: 'sha',
                convertedBy: convertedBy || undefined,
                effectiveCardName: '杀',
                actionType: ACTION_TYPES.USE,
                gameState: e.getGameState()
            });
            e.log(`${e.getPlayerLogName(targetA)} 对 ${e.getPlayerLogName(targetB)} 使用【杀】（借刀杀人）`, 'card');

            await e.executeSha(targetA, targetB, {
                skipShaCount: true,
                skipJiuConsume: true,
                card: virtualSha,
                viaJiedao: true
            }, virtualSha);

            return { used: true, card: virtualSha, convertedBy };
        }

        // 单卡模式
        if (!shaCard) {
            return { used: false };
        }

        // 消耗 shaCard（从手牌移除 + 进弃牌堆）
        await e.useCardFromHand(targetA, shaCard, { reason: 'use' });
        e.emit('card_played', {
            playerId: targetA.id,
            cardId: shaCard.id,
            card: shaCard.toJSON ? shaCard.toJSON() : shaCard,
            targets: [targetB.id],
            useAs: convertedBy ? 'sha' : undefined,
            convertedBy: convertedBy || undefined,
            effectiveCardName: convertedBy ? '杀' : undefined,
            actionType: ACTION_TYPES.USE,
            gameState: e.getGameState()
        });
        if (convertedBy) {
            const skillName = e.skillRegistry?.getPlayerSkill?.(targetA, convertedBy)?.name || convertedBy;
            e.log(`${e.getPlayerLogName(targetA)} 发动【${skillName}】，将${Utils.formatCard(shaCard)}当【杀】使用（借刀杀人）`, 'skill', {
                playerId: targetA.id, skillId: convertedBy, useAs: 'sha'
            });
            // 第 28 批修复（2026-07-09）：补充目标使用日志，与合牌模式（line 616）对齐
            e.log(`${e.getPlayerLogName(targetA)} 对 ${e.getPlayerLogName(targetB)} 使用【杀】（借刀杀人）`, 'card');
            // 第 30 批修复（2026-07-10）：设置 effectiveName 供下游 ShanResponseSystem 使用
            // 原问题：借刀杀人转化路径不走 executeUseCard，shaCard.effectiveName 未设置，
            //   导致 ShanResponseSystem 响应日志显示原始牌名（如"闪"）而非"杀"
            shaCard.effectiveName = '杀';
        } else {
            // 第 30 批修复（2026-07-10）：使用实际牌名（雷杀/火杀/杀），与 ShanResponseSystem 响应日志一致
            e.log(`${e.getPlayerLogName(targetA)} 对 ${e.getPlayerLogName(targetB)} 使用【${shaCard.name}】（借刀杀人）`, 'card');
        }

        // 调用 executeSha 走完整的"使用杀流程"：杀使用时点 + 闪响应（targetB 走 executeShanResponse）+ 杀抵消后时点 + 伤害
        // skipShaCount=true 避免受 attacker.shaCount 限制（借刀是强制的）
        // skipJiuConsume=true 避免消耗 attacker 酒buff（酒buff是 attacker 自己的，借刀不消耗）
        await e.executeSha(targetA, targetB, {
            skipShaCount: true,
            skipJiuConsume: true,
            card: shaCard,
            viaJiedao: true
        }, shaCard);

        return { used: true, card: shaCard, convertedBy };
    }

    /**
     * 借刀：targetA 未出杀 → 武器归 player
     * @returns {Object} { success: true, usedWeapon: false, gainedWeapon }
     */
    async _transferJiedaoWeapon(targetA, player) {
        const e = this.engine;
        const weapon = targetA.equipments.weapon;
        if (!weapon) {
            return { success: true, usedWeapon: false };
        }
        targetA.equipments.weapon = null;
        // 第 5 批 Step 3（2026-06-10）卡牌转移系统：走 gainCardsToHandAsync 统一入口
        await e.gainCardsToHandAsync(player, [weapon], {
            reason: 'jiedao',
            source: 'equip',
            fromPlayer: targetA
        });
        await e.triggerTiming('afterEquipLost', { playerId: targetA.id, slot: 'weapon', lostCard: weapon });
        e.log(`${e.getPlayerLogName(targetA)} 未出杀，武器归 ${e.getPlayerLogName(player)}`, 'card');
        e.emit('equip_change', { playerId: targetA.id, slot: 'weapon', card: null, oldEquip: weapon.toJSON ? weapon.toJSON() : weapon });
        e.emit('card_transfer', {
            fromId: targetA.id,
            toId: player.id,
            cards: [weapon.toJSON ? weapon.toJSON() : weapon],
            reason: 'jiedao',
            timestamp: Date.now()
        });
        return { success: true, usedWeapon: false, gainedWeapon: weapon.toJSON ? weapon.toJSON() : weapon };
    }
}
