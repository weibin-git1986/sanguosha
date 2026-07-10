// 无懈可击系统 — 从 GameEngine 拆分出的独立模块（参考 ShanResponseSystem / ShaResponseSystem）
// 处理无懈可击判定流程：链式询问所有玩家、链式反询问、抵消效果结算
// 任何需要"是否可以使用无懈可击抵消"的场景（杀响应后、南蛮入侵、万箭齐发等）都通过本系统统一处理
//
// 时点列表（链式时点，按顺序触发）：
//   1. beforeWuxie          无懈可击判定前（可短路：例如不能被无懈可击的卡）
//   2. askingForWuxie       询问无懈可击（按座位顺序）
//   3. onUseWuxie           无懈可击使用后（默认触发 onUseTrick）
//   4. afterWuxieUsed       无懈可击使用后（链式反询问前）
//   5. afterWuxie           无懈可击流程结束
//
// 设计不变量：
//   - 链式反询问：任何玩家出无懈可击后，从该玩家之后再次开始询问（"反无懈可击"）
//   - 全局模式（targetPlayer=null）：询问所有玩家；目标模式（targetPlayer!=null）：仍是所有玩家
//     （标准规则是即使有目标，无懈可击仍可被任何玩家使用）
//
// 上下文透传（2026-07-06）：
//   - execute 的 options 携带评估上下文（cardKey/card/futureTargets/index/total）
//   - 链式反无懈时，currentContext 作为 originalContext 透传给递归调用（闭包变量）
//   - _askAIForWuxie 把 context 透传给 engine.getAIResponse，最终委托 AIBrain.shouldUseWuxie

import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { ACTION_TYPES } from './GameEngine.js';
import { Utils } from '../utils/Utils.js';

export class WuxieSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 无懈可击判定统一入口
     * @param {Object} sourcePlayer   卡牌使用者（可为 null，如判定牌无来源）
     * @param {string} cardName       被抵消的卡名（如 '南蛮入侵'、'过河拆桥'、'决斗'）
     * @param {Object|null} targetPlayer  目标玩家（可为 null，表示全局无懈可击）
     * @param {Object} [options]      评估上下文（用于 AI 决策）
     *   - cardKey {string}       英文卡牌 key（如 'nanman'），AI 评估时优先使用
     *   - card {Card}            卡牌对象（含英文 key，cardKey 的替代）
     *   - futureTargets {Player[]} 多目标全部目标列表（AOE/多目标杀统一化）
     *   - index {number}         当前目标在 futureTargets 中的索引
     *   - total {number}         总目标数
     *   - targetCard {Object}    2026-07-07 流程对齐：过河拆桥/顺手牵羊预选的目标卡牌
     *                              { card, cardId, zone, slot? }，携带到 emit 让无懈者看到
     *   - originalContext {Object} 链式反无懈时的原始上下文（内部透传，外部一般不传）
     * @returns {boolean} true=无懈可击生效（卡牌被抵消）；false=无懈可击未生效（卡牌继续生效）
     */
    async execute(sourcePlayer, cardName, targetPlayer = null, options = {}) {
        const e = this.engine;
        const opts = options || {};
        const {
            cardKey = null,
            card = null,
            futureTargets = null,
            index = 0,
            total = 0,
            targetCard = null,
            originalContext = null
        } = opts;

        // 当前调用的上下文（链式反无懈时作为 originalContext 透传给递归调用）
        const currentContext = {
            source: sourcePlayer,
            target: targetPlayer,
            cardName,
            cardKey,
            card,
            futureTargets,
            index,
            total,
            targetCard
        };

        // ===== 步骤 1：判定前时点（可短路）=====
        const beforeCtx = { sourcePlayer, cardName, cardKey, card, targetPlayer, targetCard, blocked: false };
        await e.triggerTiming('beforeWuxie', beforeCtx);
        if (beforeCtx.blocked) {
            return false;
        }

        const startIdx = sourcePlayer ? (e.players.indexOf(sourcePlayer) + 1) % e.players.length : 0;
        const playerCount = e.players.length;

        for (let i = 0; i < playerCount; i++) {
            const idx = (startIdx + i) % playerCount;
            const player = e.players[idx];

            if (player.isDead) continue;

            const wuxieCards = player.handCards.filter(c => c.key === 'wuxie');
            if (wuxieCards.length === 0) continue;  // 无无懈可击直接跳过，不打印日志

            // ===== 步骤 2：询问无懈可击 =====
            const message = this._buildMessage(sourcePlayer, cardName, targetPlayer, targetCard);

            // AI 决策上下文（透传给 AIBrain.shouldUseWuxie）
            const aiContext = {
                ...currentContext,
                originalContext
            };

            const askCtx = {
                player,
                sourcePlayer,
                cardName,
                cardKey,
                card,
                targetPlayer,
                futureTargets,
                index,
                total,
                targetCard,
                originalContext,
                responded: false,
                cardId: null,
                index: i
            };
            await e.triggerTiming('askingForWuxie', askCtx);

            // 真正询问玩家
            let response;
            if (askCtx.responded) {
                // 时点已决定（如 AI 自动决策）
                response = { response: 'use', cardId: askCtx.cardId };
            } else if (player.isAI) {
                response = await this._askAIForWuxie(player, aiContext);
            } else {
                response = await this._askHumanForWuxie(player, sourcePlayer, cardName, targetPlayer, message, targetCard);
            }

            if ((response.response === 'use' || response.response === 'wuxie') && response.cardId) {
                const wuxieCard = player.handCards.find(c => c.id === response.cardId);
                if (wuxieCard) {
                    await e.useCardFromHand(player, wuxieCard, { reason: 'use' });
                    player.cardsUsedThisTurn = (player.cardsUsedThisTurn || 0) + 1;

                    // 第 31 批修复（2026-07-10）：补充 [card] 使用日志
                    // 原问题：useCardFromHand 不输出使用日志（reason='use' 时 silentLog=true），
                    //   导致集智等 onUseTrick 时点触发的技能日志出现在"使用了无懈可击"日志之前，时序颠倒
                    e.log(`${e.getPlayerLogName(player)} 使用了${Utils.formatCard(wuxieCard)}`, 'card', {
                        playerId: player.id,
                        cardKey: 'wuxie',
                        cardName: wuxieCard.name,
                        cardId: wuxieCard.id
                    });

                    // ===== 步骤 3：onUseWuxie 时点 =====
                    await e.triggerTiming('onUseWuxie', { player, card: wuxieCard, cardKey: 'wuxie', sourcePlayer, targetPlayer, cardName });
                    await e.triggerTiming('onUseTrick', { player, card: wuxieCard, cardKey: 'wuxie' });

                    const logTarget = targetPlayer ? `对 ${e.getPlayerLogName(targetPlayer)} 的效果` : '';
                    e.log(`${e.getPlayerLogName(player)} 使用【无懈可击】抵消了【${cardName}】${logTarget}`, 'skill');

                    e.emit('card_played', {
                        playerId: player.id,
                        cardId: wuxieCard.id,
                        card: wuxieCard.toJSON ? wuxieCard.toJSON() : wuxieCard,
                        targets: [],
                        actionType: ACTION_TYPES.USE,
                        gameState: e.getGameState()
                    });

                    // ===== 步骤 4：afterWuxieUsed 时点（链式反询问前）=====
                    const afterUsedCtx = { player, card: wuxieCard, sourcePlayer, targetPlayer, cardName, continueChain: true };
                    await e.triggerTiming('afterWuxieUsed', afterUsedCtx);

                    // 链式反询问：透传 currentContext 作为 originalContext（闭包变量）
                    // 反无懈的 cardName='无懈可击'，cardKey='wuxie'，target=null（全局）
                    if (afterUsedCtx.continueChain) {
                        const counterWuxie = await this.execute(player, '无懈可击', null, {
                            cardKey: 'wuxie',
                            originalContext: currentContext
                        });
                        if (counterWuxie) {
                            const logMsg = targetPlayer
                                ? `【无懈可击】被抵消，【${cardName}】对 ${e.getPlayerLogName(targetPlayer)} 的效果继续`
                                : '【无懈可击】被抵消，锦囊牌继续生效';
                            e.log(logMsg, 'system');
                            return false;
                        }
                    }

                    // ===== 步骤 5：afterWuxie 时点 =====
                    await e.triggerTiming('afterWuxie', { player, card: wuxieCard, sourcePlayer, targetPlayer, cardName, success: true });
                    return true;
                }
            }
        }

        // 没有任何人出无懈可击
        await e.triggerTiming('afterWuxie', { player: null, card: null, sourcePlayer, targetPlayer, cardName, success: false });
        return false;
    }

    // ===== 私有方法 =====

    _buildMessage(sourcePlayer, cardName, targetPlayer, targetCard = null) {
        // 2026-07-07 流程对齐：过河拆桥/顺手牵羊在无懈询问时展示具体被针对的卡牌
        // 手牌不暴露内容（只说"一张手牌"），装备/判定区公开卡名
        const targetCardDesc = targetCard ? this._formatTargetCardDesc(targetCard) : '';
        if (!sourcePlayer) {
            return `正在对 ${targetPlayer ? targetPlayer.name : '某角色'} 的【${cardName}】进行判定，是否使用【无懈可击】抵消？`;
        }
        if (targetPlayer && targetPlayer !== sourcePlayer) {
            if (cardName === '无懈可击') {
                // 链式反询问：sourcePlayer 出了无懈可击
                return `${sourcePlayer.name} 使用了【无懈可击】，是否使用【无懈可击】抵消？`;
            }
            if (targetCardDesc) {
                return `${sourcePlayer.name} 对 ${targetPlayer.name} 使用【${cardName}】（指定${targetCardDesc}），是否使用【无懈可击】抵消？`;
            }
            return `${sourcePlayer.name} 对 ${targetPlayer.name} 使用【${cardName}】，是否使用【无懈可击】抵消？`;
        }
        return `${sourcePlayer.name} 使用【${cardName}】，是否使用【无懈可击】抵消？`;
    }

    /**
     * 2026-07-07 流程对齐：格式化目标卡牌描述
     * 手牌隐藏内容（只说"一张手牌"），装备/判定区公开卡名
     */
    _formatTargetCardDesc(targetCard) {
        if (!targetCard) return '';
        if (targetCard.zone === 'hand') {
            return '一张手牌';
        }
        if (targetCard.zone === 'equip') {
            const name = targetCard.card?.name || '装备';
            return `装备区【${name}】`;
        }
        if (targetCard.zone === 'judge') {
            const name = targetCard.card?.name || '判定牌';
            return `判定区【${name}】`;
        }
        return '';
    }

    async _askHumanForWuxie(player, sourcePlayer, cardName, targetPlayer, message, targetCard = null) {
        const e = this.engine;
        const emitPayload = {
            playerId: player.id,
            responseType: 'wuxie',
            reason: message,
            cardName,
            sourcePlayerId: sourcePlayer ? sourcePlayer.id : null,
            sourcePlayerName: sourcePlayer ? sourcePlayer.name : null,
            targetPlayerId: targetPlayer ? targetPlayer.id : null,
            targetPlayerName: targetPlayer ? targetPlayer.name : null,
            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.WUXIE,
            gameState: e.getGameState(player.id)
        };
        // 2026-07-07 流程对齐：携带目标卡牌信息，客户端展示给无懈者
        if (targetCard) {
            emitPayload.targetCardId = targetCard.cardId || null;
            emitPayload.targetCardZone = targetCard.zone || null;
            emitPayload.targetCardName = targetCard.card?.name || null;
            emitPayload.targetCardSlot = targetCard.slot || null;
            // 装备/判定区的卡牌内容公开，手牌只公开 zone
            if (targetCard.zone !== 'hand' && targetCard.card) {
                emitPayload.targetCard = targetCard.card.toJSON ? targetCard.card.toJSON() : targetCard.card;
            }
        }
        e.emit('response_required', emitPayload);
        return await e.waitForResponse(player.id, 'wuxie', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.WUXIE);
    }

    /**
     * 询问 AI 是否使用无懈可击
     * 透传完整 context 给 engine.getAIResponse，最终委托 AIBrain.shouldUseWuxie
     * @param {Object} player    AI 玩家
     * @param {Object} aiContext AI 决策上下文（含 source/target/cardName/cardKey/futureTargets/index/originalContext）
     * @returns {Object} { response: 'use'|'pass', cardId: string|null }
     */
    async _askAIForWuxie(player, aiContext) {
        if (typeof this.engine.getAIResponse === 'function') {
            const aiResp = this.engine.getAIResponse(player, 'wuxie', aiContext);
            if (aiResp) return aiResp;
        }
        return { response: 'pass', cardId: null };
    }
}
