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

import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { ACTION_TYPES } from './GameEngine.js';

export class WuxieSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 无懈可击判定统一入口
     * @param {Object} sourcePlayer   卡牌使用者（可为 null，如判定牌无来源）
     * @param {string} cardName       被抵消的卡名（如 '南蛮入侵'、'过河拆桥'、'决斗'）
     * @param {Object|null} targetPlayer  目标玩家（可为 null，表示全局无懈可击）
     * @returns {boolean} true=无懈可击生效（卡牌被抵消）；false=无懈可击未生效（卡牌继续生效）
     */
    async execute(sourcePlayer, cardName, targetPlayer = null) {
        const e = this.engine;
        console.log(`[无懈可击] 开始询问: cardName=${cardName}, sourcePlayer=${sourcePlayer ? sourcePlayer.name : 'null'}, targetPlayer=${targetPlayer ? targetPlayer.name : 'null'}`);

        // ===== 步骤 1：判定前时点（可短路）=====
        const beforeCtx = { sourcePlayer, cardName, targetPlayer, blocked: false };
        await e.triggerTiming('beforeWuxie', beforeCtx);
        if (beforeCtx.blocked) {
            console.log(`[无懈可击] beforeWuxie 短路，不进行无懈可击判定`);
            return false;
        }

        const startIdx = sourcePlayer ? (e.players.indexOf(sourcePlayer) + 1) % e.players.length : 0;
        const playerCount = e.players.length;

        for (let i = 0; i < playerCount; i++) {
            const idx = (startIdx + i) % playerCount;
            const player = e.players[idx];

            if (player.isDead) continue;

            const wuxieCards = player.handCards.filter(c => c.key === 'wuxie');
            console.log(`[无懈可击] 检查 ${player.name}: 有 ${wuxieCards.length} 张无懈可击, isAI=${player.isAI}`);
            if (wuxieCards.length === 0) continue;

            // ===== 步骤 2：询问无懈可击 =====
            const message = this._buildMessage(sourcePlayer, cardName, targetPlayer);

            const askCtx = {
                player,
                sourcePlayer,
                cardName,
                targetPlayer,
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
                response = await this._askAIForWuxie(player, sourcePlayer, cardName, targetPlayer);
            } else {
                response = await this._askHumanForWuxie(player, sourcePlayer, cardName, targetPlayer, message);
            }

            if ((response.response === 'use' || response.response === 'wuxie') && response.cardId) {
                const wuxieCard = player.handCards.find(c => c.id === response.cardId);
                if (wuxieCard) {
                    await e.useCardFromHand(player, wuxieCard, { reason: 'use' });
                    player.cardsUsedThisTurn = (player.cardsUsedThisTurn || 0) + 1;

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

                    // 链式反询问
                    if (afterUsedCtx.continueChain) {
                        const counterWuxie = await this.execute(player, '无懈可击', null);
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

    _buildMessage(sourcePlayer, cardName, targetPlayer) {
        if (!sourcePlayer) {
            return `正在对 ${targetPlayer ? targetPlayer.name : '某角色'} 的【${cardName}】进行判定，是否使用【无懈可击】抵消？`;
        }
        if (targetPlayer && targetPlayer !== sourcePlayer) {
            if (cardName === '无懈可击') {
                // 链式反询问：sourcePlayer 出了无懈可击
                return `${sourcePlayer.name} 使用了【无懈可击】，是否使用【无懈可击】抵消？`;
            }
            return `${sourcePlayer.name} 对 ${targetPlayer.name} 使用【${cardName}】，是否使用【无懈可击】抵消？`;
        }
        return `${sourcePlayer.name} 使用【${cardName}】，是否使用【无懈可击】抵消？`;
    }

    async _askHumanForWuxie(player, sourcePlayer, cardName, targetPlayer, message) {
        const e = this.engine;
        e.emit('response_required', {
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
        });
        return await e.waitForResponse(player.id, 'wuxie', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.WUXIE);
    }

    async _askAIForWuxie(player, sourcePlayer, cardName, targetPlayer) {
        // 优先委托给 engine.getAIResponse（沿用原 GameEngine 的 AI 决策，包括 wuxie 的 50% 概率出牌）
        if (typeof this.engine.getAIResponse === 'function') {
            const aiResp = this.engine.getAIResponse(player, 'wuxie');
            if (aiResp) return aiResp;
        }
        return { response: 'pass', cardId: null };
    }
}
