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

import { Utils } from '../utils/Utils.js';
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
        e.log(`${e.getPlayerLogName(player)} 使用【无中生有】，摸${cards.length}张牌`, 'card', { playerId: player.id, cardKey: 'wuzhong', drawCount: cards.length });
        return { success: true, cards: cards.map(c => c.toJSON ? c.toJSON() : c) };
    }

    // ===== 过河拆桥 =====
    async executeGuohe(player, target, card) {
        const e = this.engine;
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: player, target, cardKey: 'guohe', card, cancelled: false };
        await e.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        const available = e.getTargetCards(target);
        if (available.length === 0) return { success: true };

        const guoheResp = await e.requestResponse(player, {
            responseType: 'guohe_select',
            reason: `请选择要弃置 ${target.name} 的哪张牌`,
            extraEmitData: {
                targetId: target.id,
                availableCards: available.map(c => ({
                    cardId: c.cardId,
                    card: c.card.toJSON ? c.card.toJSON() : c.card,
                    zone: c.zone,
                    slot: c.slot
                }))
            },
            aiDecide: async () => {
                await e.aiWait(800, 400, 400);
                // 使用通用辅助函数：拆对方 1 张牌，选价值最高（dismantle 场景）
                const registry = e.skillRegistry;
                if (registry && typeof registry.pickBestCardsForAction === 'function') {
                    const best = registry.pickBestCardsForAction(available, {
                        target,
                        scenario: 'dismantle',
                        count: 1,
                        pick: 'high',
                        context: { evaluator: player, gameState: e.getGameState() }
                    });
                    return { card: best[0]?.card || available[0].card };
                }
                // 兜底：随机选
                return { card: available[Math.floor(Math.random() * available.length)].card };
            }
        });

        if (guoheResp.cardId) {
            const cardInfo = available.find(c => c.cardId === guoheResp.cardId);
            if (cardInfo) {
                await e.removeCardFromTarget(target, cardInfo);
                e.log(`${e.getPlayerLogName(player)} 对 ${e.getPlayerLogName(target)} 使用【过河拆桥】弃置了${cardInfo.zone === 'hand' ? '手牌' : cardInfo.zone === 'equip' ? '装备' : '判定牌'}${Utils.formatCard(cardInfo.card)}`, 'card');
                e.emit('card_removed', { targetId: target.id, cardId: cardInfo.cardId, card: cardInfo.card.toJSON ? cardInfo.card.toJSON() : cardInfo.card, zone: cardInfo.zone, gameState: e.getGameState() });
                return { success: true, discarded: cardInfo.card.toJSON ? cardInfo.card.toJSON() : cardInfo.card };
            }
        }
        return { success: true };
    }

    // ===== 顺手牵羊 =====
    async executeShunshou(player, target, card) {
        const e = this.engine;
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: player, target, cardKey: 'shunshou', card, cancelled: false };
        await e.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        const available = e.getTargetCards(target);
        if (available.length === 0) return { success: true };

        const shunshouResp = await e.requestResponse(player, {
            responseType: 'shunshou_select',
            reason: `请选择要获得 ${target.name} 的哪张牌`,
            extraEmitData: {
                targetId: target.id,
                availableCards: available.map(c => ({
                    cardId: c.cardId,
                    card: c.card.toJSON ? c.card.toJSON() : c.card,
                    zone: c.zone,
                    slot: c.slot
                }))
            },
            aiDecide: async () => {
                await e.aiWait(800, 400, 400);
                // 使用通用辅助函数：获取对方 1 张牌，选价值最高（take 场景）
                // 自动考虑持有者 + 获取者的技能修饰器
                const registry = e.skillRegistry;
                if (registry && typeof registry.pickBestCardsForAction === 'function') {
                    const best = registry.pickBestCardsForAction(available, {
                        target,
                        taker: player,
                        scenario: 'take',
                        count: 1,
                        pick: 'high',
                        context: { evaluator: player, gameState: e.getGameState() }
                    });
                    return { card: best[0]?.card || available[0].card };
                }
                // 兜底：随机选
                return { card: available[Math.floor(Math.random() * available.length)].card };
            }
        });

        if (shunshouResp.cardId) {
            const cardInfo = available.find(c => c.cardId === shunshouResp.cardId);
            if (cardInfo) {
                await e.takeCardFromPlayer(target, cardInfo.card, player, { reason: 'shunshou' });
                e.log(`${e.getPlayerLogName(player)} 对 ${e.getPlayerLogName(target)} 使用【顺手牵羊】获得了${cardInfo.zone === 'hand' ? '手牌' : cardInfo.zone === 'equip' ? '装备' : '判定牌'}${Utils.formatCard(cardInfo.card)}`, 'card');
                e.emit('card_stolen', { sourceId: player.id, targetId: target.id, cardId: cardInfo.cardId, zone: cardInfo.zone, gameState: e.getGameState() });
                return { success: true, gained: cardInfo.card.toJSON ? cardInfo.card.toJSON() : cardInfo.card };
            }
        }
        return { success: true };
    }

    // ===== 决斗 =====
    async executeJuedou(initiator, target, card) {
        const e = this.engine;
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: initiator, target, cardKey: 'juedou', card, cancelled: false };
        await e.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        e.log(`${e.getPlayerLogName(initiator)} 对 ${e.getPlayerLogName(target)} 使用【决斗】`, 'card', { playerId: initiator.id, targetId: target.id, cardKey: 'juedou' });

        let attacker = target;
        let defender = initiator;

        while (true) {
            if (e.gameState === 'ended') return { success: true, gameEnded: true };

            // 第 24 批（2026-06-12）：无双改造
            // 改调统一查询接口 e.skillRegistry.getRequiredShaCountForJuedou(attacker, defender, card)
            // 替代原来的 triggerTimingSync('modifyJuedouShaNeeded')（0 个技能监听，无双永远不触发）
            // 见 MIGRATION_CLIENT_TODO.md:2225 P2 任务
            const needShaCount = e.skillRegistry?.getRequiredShaCountForJuedou(attacker, defender, card) || 1;
            const wushuangActive = needShaCount > 1;
            const extraReason = wushuangActive ? '（无双效果：需打出两张杀）' : '';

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
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        e.log(`${e.getPlayerLogName(player)} 对 ${e.getPlayerLogName(target)} 使用【火攻】`, 'card', { playerId: player.id, targetId: target.id, cardKey: 'huogong' });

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
        const suitIcon = SUIT_NAMES[shownSuit] || shownSuit;
        const suitNameCN = SUIT_NAMES_CN[shownSuit] || shownSuit;
        const shownCardData = shownCard.toJSON ? shownCard.toJSON() : shownCard;

        let matchCard = null;

        const huogongResp = await e.requestResponse(player, {
            responseType: 'huogong_match',
            reason: `火攻：${target.name}展示了${suitIcon}花色，是否弃置一张${suitNameCN}花色手牌？`,
            extraEmitData: {
                sourcePlayerId: target.id,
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
            await e.discardCard(player, matchCard, { reason: 'huogong' });
            e.log(`${e.getPlayerLogName(player)} 弃置了${suitNameCN}花色手牌，火攻生效`, 'card');
            await e.dealDamageAsync(target, player, 1, 'fire', false, card);
            return { success: true, effective: true };
        } else {
            e.log(`${e.getPlayerLogName(player)} 未弃置${suitNameCN}花色手牌，火攻无效`, 'card');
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
        if (filteredTargets.length === 0) return { success: false, error: '目标不可被指定' };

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
                e.log(`【铁索连环】对 ${e.getPlayerLogName(target)} 的效果被无懈可击抵消`, 'system');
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

        e.log(`${e.getPlayerLogName(player)} 使用【铁索连环】，目标：${targetNames}`, 'card', { playerId: player.id, targetIds: validTargets.map(t => t.id), cardKey: 'tiesuo' });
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

        e.log(`使用【五谷丰登】，亮出 ${wuguCards.length} 张牌`, 'card', { cardKey: 'wugu', playerCount: count });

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
                e.log(`【五谷丰登】对 ${e.getPlayerLogName(player)} 的效果被无懈可击抵消`, 'system');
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
            await e.discardCards(revealedCards, null);
            e.log(`【五谷丰登】剩余 ${revealedCards.length} 张牌进入弃牌堆`, 'system');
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
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        if (!targetB) {
            const attackRange = e.getAttackRange(targetA);
            const validTargets = e.players.filter(p => !p.isDead && p.id !== targetA.id && e.isInAttackRange(targetA, p));
            if (validTargets.length === 0) {
                return { success: false, error: '目标攻击范围内没有其他角色' };
            }
            if (player.isAI) {
                const nonTeammates = validTargets.filter(p => !e.isTeammate(player, p));
                targetB = nonTeammates.length > 0
                    ? nonTeammates.reduce((a, b) => a.hp < b.hp ? a : b)
                    : validTargets[0];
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

        e.log(`${e.getPlayerLogName(player)} 对 ${e.getPlayerLogName(targetA)} 使用【借刀杀人】，指定 ${e.getPlayerLogName(targetB)} 为攻击目标`, 'card', { playerId: player.id, targetId: targetA.id, cardKey: 'jiedao' });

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
            const virtualSha = {
                key: 'sha',
                name: '杀',
                type: 'basic',
                suit: 'special',
                rank: 0,
                id: 'jiedao_combine_sha_' + Date.now(),
                isConvertedCard: true,
                convertedBy,
                convertedCards: combineCards.map(c => ({
                    id: c.id, key: c.key, name: c.name, suit: c.suit, rank: c.rank
                }))
            };

            // 从手牌移除 2 张源牌并弃置
            for (const card of combineCards) {
                targetA.handCards = targetA.handCards.filter(c => c.id !== card.id);
            }
            await e.discardCards(combineCards, targetA, 'use');

            const skillName = convertedBy ? (e.skillRegistry?.getPlayerSkill?.(targetA, convertedBy)?.name || convertedBy) : null;
            if (skillName) {
                e.log(`${e.getPlayerLogName(targetA)} 发动【${skillName}】，将${combineCards.map(c => c.name).join('+')}当【杀】使用（借刀杀人）`, 'skill', {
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
            e.log(`${e.getPlayerLogName(targetA)} 发动【${skillName}】，将【${shaCard.name}】当【杀】使用（借刀杀人）`, 'skill', {
                playerId: targetA.id, skillId: convertedBy, useAs: 'sha'
            });
        } else {
            e.log(`${e.getPlayerLogName(targetA)} 对 ${e.getPlayerLogName(targetB)} 使用【杀】（借刀杀人）`, 'card');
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
