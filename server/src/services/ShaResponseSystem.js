// 杀响应系统 — 从 GameEngine 拆分出的独立模块（参考 ShanResponseSystem）
// 处理杀响应流程：可响应性检查、求杀、出杀、手牌出杀、出杀后时点
// 任何需要"目标对某张牌响应杀"的场景（南蛮入侵、决斗等）都通过本系统统一处理
//
// 时点列表（5 步时点，按顺序触发）：
//   1. canRespondSha     是否可响应
//   2. askingForSha      求杀（让别人帮忙出杀，如激将）
//   3. producingSha      出杀（技能自动出杀，目前暂无监听器）
//   4. handShaPlayed     手牌出杀
//   5. afterShaPlayed    出杀后（虚拟闪/实牌闪都触发）
//
// 设计不变量：
//   - 步骤 2、3 产出的"虚拟杀"必须以 player（被响应者）作为出杀者
//   - 步骤 4 出的是实牌（手牌），可以带转换（龙胆、武圣、丈八蛇矛）

import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { ACTION_TYPES } from './GameEngine.js';
import { SHA_KEYS } from '../skills/BaseSkill.js';
import { Utils } from '../utils/Utils.js';

export class ShaResponseSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 杀响应统一入口
     * @param {Object} player         被响应者（出杀者）
     * @param {Object} sourcePlayer   决斗/南蛮入侵的使用者
     * @param {Object} card           决斗/南蛮入侵牌
     * @param {Object} options        扩展选项
     *   - isAoe:         'nanman' | null（南蛮入侵时填 card.key，其余为 null）
     *   - shaNeeded:     需要的杀数量（默认 1，无双决斗时可 > 1）
     *   - extraReason:   额外说明（无双决斗："（无双效果：需打出两张杀）"）
     * @returns {Object} { dodged: boolean, reason?: string, shaCards?: Card[], helper?: Player, virtualSha?: Object }
     */
    async execute(player, sourcePlayer, card, options = {}) {
        const e = this.engine;
        const {
            isAoe = null,
            shaNeeded = 1,
            extraReason = ''
        } = options;

        if (e.gameState === 'ended') {
            return { dodged: false, reason: 'game_ended' };
        }

        const context = {
            player,
            sourcePlayer,
            card,
            isAoe,
            shaNeeded,
            extraReason
        };

        // ===== 步骤 1：是否可响应 =====
        const canCtx = { ...context, responded: true, reason: '' };
        await e.triggerTiming('canRespondSha', canCtx);
        if (!canCtx.responded) {
            e.log(`${e.getPlayerLogName(player)} 不可响应【${card?.name || '此牌'}】（${canCtx.reason || '条件不满足'}）`, 'system', { playerId: player.id });
            return { dodged: false, reason: canCtx.reason || 'cannot_respond' };
        }

        const shaCards = [];
        let playedCount = 0;

        // 多张杀需求（如无双）循环
        for (let i = 0; i < shaNeeded; i++) {
            if (e.gameState === 'ended') {
                return { dodged: false, reason: 'game_ended' };
            }

            // ===== 步骤 2：求杀（让别人帮忙）=====
            const askCtx = {
                ...context,
                responded: false,
                helper: null,
                virtualSha: null,
                index: i
            };
            await e.triggerTiming('askingForSha', askCtx);
            if (askCtx.responded) {
                e.log(`${e.getPlayerLogName(askCtx.helper)} 帮忙出【杀】，${e.getPlayerLogName(player)} 响应成功`, 'card', { helperId: askCtx.helper?.id, targetId: player.id });
                shaCards.push(askCtx.virtualSha);
                e.emit('player_response', {
                    playerId: player.id,
                    responseType: 'sha',
                    card: askCtx.virtualSha,
                    useAs: 'sha',
                    viaSkill: askCtx.viaSkill,
                    helperId: askCtx.helper?.id,
                    effectiveCardName: '杀',
                    actionType: ACTION_TYPES.PLAY,
                    gameState: e.getGameState()
                });
                await e.triggerTiming('afterShaPlayed', {
                    player,
                    card: askCtx.virtualSha,
                    sourcePlayer,
                    card,
                    helper: askCtx.helper,
                    virtual: true,
                    viaSkill: askCtx.viaSkill,
                    index: i
                });
                playedCount++;
                continue;
            }

            // ===== 步骤 3：出杀（技能判定）=====
            // ⭐ producingSha 时点（P32a 批次 2026-06-15 加强注释）：
            //   - 时点语义：检查"出虚拟杀"（不消耗手牌），给装备/技能提供杀用
            //   - 当前**无监听器**是**正确**的（暂无"出虚拟杀不消耗手牌"的技能/装备）
            //   - 容易混淆点：武圣"红牌当杀"/龙胆"闪当杀"是**消耗手牌**的转换
            //     → 它们走步 4 _askHandSha + convertedBy='wusheng'/'longdan' 字段
            //     → **不要**误挂这里（误挂会导致手牌不消耗）
            const produceCtx = {
                ...context,
                responded: false,
                virtualSha: null,
                index: i
            };
            await e.triggerTiming('producingSha', produceCtx);
            if (produceCtx.responded) {
                e.log(`${e.getPlayerLogName(player)} 通过【${produceCtx.viaSkill || '技能'}】出杀成功`, 'skill', { playerId: player.id, skill: produceCtx.viaSkill });
                shaCards.push(produceCtx.virtualSha);
                e.emit('player_response', {
                    playerId: player.id,
                    responseType: 'sha',
                    card: produceCtx.virtualSha,
                    useAs: 'sha',
                    viaSkill: produceCtx.viaSkill,
                    effectiveCardName: '杀',
                    actionType: ACTION_TYPES.PLAY,
                    gameState: e.getGameState()
                });
                await e.triggerTiming('afterShaPlayed', {
                    player,
                    card: produceCtx.virtualSha,
                    sourcePlayer,
                    card,
                    virtual: true,
                    viaSkill: produceCtx.viaSkill,
                    index: i
                });
                playedCount++;
                continue;
            }

            // ===== 步骤 4：手牌出杀 =====
            const handSha = await this._askHandSha(player, sourcePlayer, card, i, isAoe, extraReason);
            if (!handSha.success) {
                return { dodged: false, playedCount, reason: handSha.reason || 'no_sha' };
            }
            shaCards.push(handSha.card);
            await e.triggerTiming('afterShaPlayed', {
                player,
                card: handSha.card,
                sourcePlayer,
                card,
                realSha: handSha.card,
                convertedBy: handSha.convertedBy,
                index: i
            });
            playedCount++;
        }

        return { dodged: true, shaCards, playedCount };
    }

    // ===== 私有方法 =====

    /**
     * 询问手牌出杀（支持龙胆、武圣等单卡转换 + 丈八蛇矛合牌转换）
     *
     * 修复（2026-07-13）：新增丈八蛇矛合牌分支
     *   原问题：只处理 response.cardId（单卡），不处理 response.cardIds（合牌），
     *   导致受决斗/南蛮时丈八蛇矛合牌当杀打出后手牌未弃置、伤害仍受到。
     *   参考实现：ImmediateTrickSystem._promptAndPlayJiedaoSha 第 584-647 行合牌分支。
     *
     * @returns {Object} { success, card?, convertedBy?, reason? }
     */
    async _askHandSha(player, sourcePlayer, card, index, isAoe, extraReason) {
        const e = this.engine;
        const shaKeys = SHA_KEYS;
        const respondTo = isAoe === 'nanman' ? '南蛮入侵' : (card?.name || '决斗');

        if (player.isAI) {
            // AI 模式：复用 ShanResponseSystem 类似的查找逻辑
            const aiResp = e.getAIResponse(player, 'sha');
            // 单卡模式（真杀 / 武圣龙胆单卡转换）
            if (aiResp && aiResp.cardId && aiResp.response !== 'pass') {
                const responseCard = player.handCards.find(c => c.id === aiResp.cardId);
                if (responseCard) {
                    const isConverted = aiResp.convertedBy && !shaKeys.includes(responseCard.key);
                    if (isConverted) {
                        const skillName = e._getSkillName(aiResp.convertedBy);
                        e.log(`${e.getPlayerLogName(player)} 发动【${skillName}】，将${Utils.formatCard(responseCard)}当【杀】打出，响应【${respondTo}】`, 'skill');
                    } else {
                        e.log(`${e.getPlayerLogName(player)} 打出${Utils.formatCard(responseCard)}响应【${isAoe === 'nanman' ? '南蛮入侵' : (card?.effectiveName || card?.name || '决斗')}】${index > 0 ? `（${index + 1}）` : ''}`, 'card', { playerId: player.id, cardKey: 'sha', responseTo: isAoe || 'juedou' });
                    }
                    await e.playCardFromHand(player, responseCard, { reason: 'play' });
                    e.emit('player_response', {
                        playerId: player.id,
                        responseType: 'sha',
                        card: responseCard.toJSON ? responseCard.toJSON() : responseCard,
                        useAs: isConverted ? 'sha' : undefined,
                        convertedBy: isConverted ? aiResp.convertedBy : undefined,
                        effectiveCardName: isConverted ? '杀' : undefined,
                        actionType: ACTION_TYPES.PLAY,
                        gameState: e.getGameState()
                    });
                    return { success: true, card: responseCard, convertedBy: aiResp.convertedBy };
                }
            }
            // 合牌模式（丈八蛇矛：两张手牌当杀打出）
            if (aiResp && aiResp.cardIds && aiResp.cardIds.length >= 2 && aiResp.response !== 'pass') {
                const combineCards = aiResp.cardIds
                    .map(id => player.handCards.find(c => c.id === id))
                    .filter(Boolean);
                if (combineCards.length >= 2) {
                    return await this._playCombineSha(player, combineCards, aiResp.convertedBy, respondTo, isAoe, index);
                }
            }
            return { success: false, reason: 'ai_no_sha' };
        }

        // 人类玩家：emit + waitForResponse
        // 防御（与 GameEngine.askSkillUse 同款）：清理同玩家同类型的残留 pendingResponses，
        // 防止上一轮超时/取消后的陈旧 auto-pass 导致本轮 waitForResponse 立即返回。
        const staleShaCount = e.pendingResponses.length;
        e.pendingResponses = e.pendingResponses.filter(
            r => !(r.playerId === player.id && r.responseType === 'sha')
        );
        if (e.pendingResponses.length < staleShaCount) {
            console.warn(`[ShaResponseSystem] 清理 ${staleShaCount - e.pendingResponses.length} 条残留 pendingResponse (playerId=${player.id}, responseType=sha)`);
        }
        e.emit('response_required', {
            playerId: player.id,
            responseType: 'sha',
            reason: this._buildReason(player, sourcePlayer, card, index, isAoe, extraReason),
            sourcePlayerId: sourcePlayer?.id,
            shaNeeded: 1,
            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
            gameState: e.getGameState(player.id)
        });

        const response = await e.waitForResponse(player.id, 'sha', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
        // 单卡模式
        if ((response.response === 'play' || response.response === 'sha') && response.cardId) {
            const shaCard = player.handCards.find(c => c.id === response.cardId);
            if (shaCard) {
                const isConverted = response.convertedBy && !shaKeys.includes(shaCard.key);
                if (isConverted) {
                    const skillName = e._getSkillName(response.convertedBy);
                    e.log(`${e.getPlayerLogName(player)} 发动【${skillName}】，将${Utils.formatCard(shaCard)}当【杀】打出，响应【${respondTo}】`, 'skill');
                } else {
                    e.log(`${e.getPlayerLogName(player)} 打出${Utils.formatCard(shaCard)}响应【${isAoe === 'nanman' ? '南蛮入侵' : (card?.effectiveName || card?.name || '决斗')}】${index > 0 ? `（${index + 1}）` : ''}`, 'card', { playerId: player.id, cardKey: 'sha', responseTo: isAoe || 'juedou' });
                }
                await e.playCardFromHand(player, shaCard, { reason: 'play' });
                e.emit('player_response', {
                    playerId: player.id,
                    responseType: 'sha',
                    card: shaCard.toJSON ? shaCard.toJSON() : shaCard,
                    useAs: isConverted ? 'sha' : undefined,
                    convertedBy: isConverted ? response.convertedBy : undefined,
                    effectiveCardName: isConverted ? '杀' : undefined,
                    actionType: ACTION_TYPES.PLAY,
                    gameState: e.getGameState()
                });
                return { success: true, card: shaCard, convertedBy: response.convertedBy };
            }
            // 诊断：id 回查失败时输出服务端手牌快照，便于定位客户端/服务端卡牌 id 不一致
            console.warn(`[ShaResponse] cardId 未命中: playerId=${player.id}, cardId=${response.cardId}, response=${response.response}, handIds=${player.handCards.map(c => `${c.key}#${c.id}`).join(',')}`);
        }
        // 合牌模式（丈八蛇矛：两张手牌当杀打出）
        if ((response.response === 'play' || response.response === 'sha') && response.cardIds && response.cardIds.length >= 2) {
            const combineCards = response.cardIds
                .map(id => player.handCards.find(c => c.id === id))
                .filter(Boolean);
            if (combineCards.length >= 2) {
                return await this._playCombineSha(player, combineCards, response.convertedBy, respondTo, isAoe, index);
            }
        }
        return { success: false, reason: 'pass' };
    }

    /**
     * 合牌出杀公共逻辑（丈八蛇矛：两张手牌当杀打出）
     *
     * 提取为公共辅助函数（硬性规则第 5 条：重复 2 次以上的代码块必须提取）
     * AI 路径和人类路径共用此逻辑，避免重复实现。
     *
     * 参考实现：ImmediateTrickSystem._promptAndPlayJiedaoSha 第 594-646 行
     *
     * @param {Player} player - 出杀玩家
     * @param {Card[]} combineCards - 两张源手牌
     * @param {string} convertedBy - 转换技能 key（如 'zhangba'）
     * @param {string} respondTo - 响应目标名称（如 '决斗'/'南蛮入侵'）
     * @param {string} isAoe - AOE 标识
     * @param {number} index - 第几张杀
     * @returns {Object} { success: true, card: virtualSha, convertedBy }
     */
    async _playCombineSha(player, combineCards, convertedBy, respondTo, isAoe, index) {
        const e = this.engine;

        // 构造虚拟杀
        // 修复（2026-07-28）：花色点数继承对齐官方规则，复用 Utils.deriveVirtualCardAttributes
        // 原实现：suit='special', rank=0（全部丢失）— 违反官方规则
        // 修正：2 张源牌 → 按规则推导（同花色→继承，同点数→继承，同颜色→继承，不同→null）
        const combineAttrs = Utils.deriveVirtualCardAttributes(combineCards);
        const virtualSha = {
            key: 'sha',
            name: '杀',
            type: 'basic',
            suit: combineAttrs.suit,     // 按规则推导
            rank: combineAttrs.rank,     // 按规则推导
            color: combineAttrs.color,   // 按规则推导
            id: 'zhangba_combine_sha_' + Date.now(),
            isConvertedCard: true,
            convertedBy,
            convertedCards: combineCards.map(c => ({
                id: c.id, key: c.key, name: c.name, suit: c.suit, rank: c.rank
            })),
            toJSON() {
                return {
                    key: 'sha', name: '杀', type: 'basic',
                    id: this.id, suit: this.suit, rank: this.rank, color: this.color,
                    isConvertedCard: true, convertedBy: this.convertedBy,
                    convertedCards: this.convertedCards
                };
            }
        };

        // 从手牌移除 2 张源牌并进弃牌堆（走统一入口 loseCardsFromHandAsync）
        await e.loseCardsFromHandAsync(player, combineCards, {
            reason: 'use',
            destination: 'discard',
            silent: true
        });

        // 日志
        const skillName = convertedBy ? (e.skillRegistry?.getPlayerSkill?.(player, convertedBy)?.name || convertedBy) : null;
        if (skillName) {
            e.log(`${e.getPlayerLogName(player)} 发动【${skillName}】，将${combineCards.map(c => Utils.formatCard(c)).join('+')}当【杀】打出，响应【${respondTo}】${index > 0 ? `（${index + 1}）` : ''}`, 'skill', {
                playerId: player.id, skillId: convertedBy, useAs: 'sha'
            });
        }

        e.emit('player_response', {
            playerId: player.id,
            responseType: 'sha',
            card: virtualSha.toJSON(),
            useAs: 'sha',
            convertedBy: convertedBy || undefined,
            effectiveCardName: '杀',
            actionType: ACTION_TYPES.PLAY,
            gameState: e.getGameState()
        });

        return { success: true, card: virtualSha, convertedBy };
    }

    _buildReason(player, sourcePlayer, card, index, isAoe, extraReason) {
        const suffix = index > 0 ? `（第${index + 1}张）` : '';
        if (isAoe === 'nanman') {
            return `【${sourcePlayer?.name || ''}】使用了【南蛮入侵】，请出【杀】${suffix}`;
        }
        return `【${sourcePlayer?.name || ''}】对你使用了【决斗】${extraReason || ''}，请出【杀】${suffix}`;
    }

    _makeVirtualSha(player, viaSkill) {
        return {
            key: 'sha',
            name: '杀',
            type: 'basic',
            _virtual: true,
            _viaSkill: viaSkill,
            toJSON() {
                return { key: 'sha', name: '杀', type: 'basic', _virtual: true, _viaSkill: viaSkill };
            }
        };
    }
}
