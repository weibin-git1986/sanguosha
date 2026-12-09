// 闪响应系统 — 从 GameEngine 拆分出的独立模块
// 处理闪响应流程：可响应性检查、求闪、出闪、手牌出闪、出闪后时点
// 任何需要"目标对某张牌响应闪"的场景（杀、万箭齐发等）都通过本系统统一处理
//
// 时点列表（5 步时点，按顺序触发）：
//   1. canRespondShan     是否可响应
//   2. askingForShan      求闪（让别人帮忙出闪，如护驾）
//   3. producingShan      出闪（技能判定出闪，如八卦阵）
//   4. handShanPlayed     手牌出闪（pre-hook，在 playCardFromHand 之前；步 4a 实际出牌）
//   5. afterShanPlayed    出闪后（虚拟闪/实牌闪都触发）
//
// 设计不变量：
//   - 步骤 2、3 产出的"虚拟闪"必须以 player（被响应者）作为出闪者，不是出牌者/判定牌
//     例：护驾成功 → 视为 player 出的闪；双武将 player=曹操+张角时，可触发张角雷击
//   - 步骤 4 出的是实牌（手牌），可以带龙胆转换（useAs='shan', convertedBy='longdan'）
//   - 步骤 2/3/4 任一 responded=true 即视为出闪成功；都不响应则 dodged=false

import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { ACTION_TYPES } from './GameEngine.js';
import { SHA_KEYS } from '../skills/BaseSkill.js';
import { Utils } from '../utils/Utils.js';

export class ShanResponseSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 闪响应统一入口
     * @param {Object} player         被响应者（出闪者）
     * @param {Object} sourcePlayer   杀/万箭齐发的使用者
     * @param {Object} card           杀/万箭齐发牌
     * @param {Object} options        扩展选项
     *   - isAoe:         'wanjian' | null（万箭齐发时填 card.key，其余为 null）
     *   - shanNeeded:    需要的闪数量（默认 1，豪勇之类可改写）
     *   - autoDodged:    boolean 是否自动闪避（步 1 短路）
     *   - cardColor:     杀的花色（用于八卦阵判定一致性）
     * @returns {Object} { dodged: boolean, reason?: string, shanCards?: Card[], helper?: Player, virtualShan?: Object }
     */
    async execute(player, sourcePlayer, card, options = {}) {
        const e = this.engine;
        const {
            isAoe = null,
            shanNeeded = 1,
            autoDodged = false,
            cardColor = null,
            ignoreArmor = false
        } = options;

        if (e.gameState === 'ended') {
            return { dodged: false, reason: 'game_ended' };
        }

        const context = {
            player,
            sourcePlayer,
            card,
            isAoe,
            shanNeeded,
            cardColor,
            ignoreArmor
        };

        // ===== 步骤 1：是否可响应 =====
        const canCtx = { ...context, responded: true, reason: '' };
        await e.triggerTiming('canRespondShan', canCtx);
        if (!canCtx.responded) {
            e.log(`${e.getPlayerLogName(player)} 不可响应【${card?.name || '此牌'}】（${canCtx.reason || '条件不满足'}）`, 'system', { playerId: player.id });
            return { dodged: false, reason: canCtx.reason || 'cannot_respond' };
        }

        const shanCards = [];

        // 多张闪需求（如豪勇）循环
        for (let i = 0; i < shanNeeded; i++) {
            if (e.gameState === 'ended') {
                return { dodged: false, reason: 'game_ended' };
            }

            if (autoDodged && i === 0) {
                const virtualShan = this._makeVirtualShan(player, 'autoDodge');
                shanCards.push(virtualShan);
                await e.triggerTiming('afterShanPlayed', { player, card: virtualShan, sourcePlayer, card, virtual: true, index: i });
                continue;
            }

            // ===== 步骤 2：求闪（让别人帮忙）=====
            const askCtx = {
                ...context,
                responded: false,
                helper: null,
                virtualShan: null,
                index: i
            };
            await e.triggerTiming('askingForShan', askCtx);
            if (askCtx.responded) {
                e.log(`${e.getPlayerLogName(askCtx.helper)} 帮忙出【闪】，${e.getPlayerLogName(player)} 闪避成功`, 'card', { helperId: askCtx.helper?.id, targetId: player.id });
                shanCards.push(askCtx.virtualShan);
                e.emit('player_response', {
                    playerId: player.id,
                    responseType: 'shan',
                    card: askCtx.virtualShan,
                    useAs: 'shan',
                    viaSkill: askCtx.viaSkill,
                    helperId: askCtx.helper?.id,
                    effectiveCardName: '闪',
                    actionType: ACTION_TYPES.PLAY,
                    gameState: e.getGameState()
                });
                await e.triggerTiming('afterShanPlayed', {
                    player,
                    card: askCtx.virtualShan,
                    sourcePlayer,
                    card,
                    helper: askCtx.helper,
                    virtual: true,
                    viaSkill: askCtx.viaSkill,
                    index: i
                });
                continue;
            }

            // ===== 步骤 3：出闪（技能判定）=====
            // ⭐ producingShan 时点（P32a 批次 2026-06-15 加强注释）：
            //   - 时点语义：检查"出虚拟闪"（不消耗手牌），给装备/技能提供闪用
            //   - 唯一监听器：八卦阵（BaguaSkill）— 装备者判定后放虚拟闪
            //   - 容易混淆点：龙胆"杀当闪"是**消耗手牌**的转换，**不**走这里
            //     → 龙胆走步 4 _askHandShan + convertedBy='longdan' 字段
            const produceCtx = {
                ...context,
                responded: false,
                virtualShan: null,
                index: i
            };
            await e.triggerTiming('producingShan', produceCtx);
            if (produceCtx.responded) {
                // 修复（2026-07-09）：viaSkill 是英文 ID（如 'bagua'），需通过 _getSkillName 转中文名
                const skillDisplayName = e._getSkillName?.(produceCtx.viaSkill) || produceCtx.viaSkill || '技能';
                e.log(`${e.getPlayerLogName(player)} 通过【${skillDisplayName}】出闪成功`, 'skill', { playerId: player.id, skill: produceCtx.viaSkill });
                shanCards.push(produceCtx.virtualShan);
                e.emit('player_response', {
                    playerId: player.id,
                    responseType: 'shan',
                    card: produceCtx.virtualShan,
                    useAs: 'shan',
                    viaSkill: produceCtx.viaSkill,
                    effectiveCardName: '闪',
                    actionType: ACTION_TYPES.PLAY,
                    gameState: e.getGameState()
                });
                await e.triggerTiming('afterShanPlayed', {
                    player,
                    card: produceCtx.virtualShan,
                    sourcePlayer,
                    card,
                    virtual: true,
                    viaSkill: produceCtx.viaSkill,
                    index: i
                });
                continue;
            }

            // ===== 步骤 4：手牌出闪 =====
            const handShan = await this._askHandShan(player, sourcePlayer, card, i, isAoe, cardColor);
            if (!handShan.success) {
                return { dodged: false, reason: handShan.reason || 'no_shan' };
            }
            shanCards.push(handShan.card);
            await e.triggerTiming('afterShanPlayed', {
                player,
                card: handShan.card,
                sourcePlayer,
                card,
                realShan: handShan.card,
                convertedBy: handShan.convertedBy,
                index: i
            });
        }

        return { dodged: true, shanCards };
    }

    // ===== 私有方法 =====

    /**
     * 询问手牌出闪
     * @returns {Object} { success, card?, convertedBy?, reason? }
     */
    async _askHandShan(player, sourcePlayer, card, index, isAoe, cardColor) {
        const e = this.engine;

        if (player.isAI) {
            // AI 模式：委托 gameEngine.getAIResponse（沿用原协议）
            const aiResp = e.getAIResponse(player, 'shan');
            if (aiResp && aiResp.response === 'shan' && aiResp.cardId) {
                const shanCard = player.handCards.find(c => c.id === aiResp.cardId);
                if (shanCard) {
                    const { isConverted, effectiveName } = this._detectShanConversion(shanCard, aiResp.convertedBy);
                    this._logShanPlay(player, shanCard, aiResp.convertedBy, isConverted, card, isAoe);
                    await e.playCardFromHand(player, shanCard, { reason: 'play' });
                    e.emit('player_response', {
                        playerId: player.id,
                        responseType: 'shan',
                        card: shanCard.toJSON ? shanCard.toJSON() : shanCard,
                        useAs: isConverted ? 'shan' : undefined,
                        convertedBy: isConverted ? aiResp.convertedBy : undefined,
                        effectiveCardName: isConverted ? effectiveName : undefined,
                        actionType: ACTION_TYPES.PLAY,
                        gameState: e.getGameState()
                    });
                    return { success: true, card: shanCard, convertedBy: isConverted ? aiResp.convertedBy : undefined };
                }
            }
            return { success: false, reason: 'ai_no_shan' };
        }

        // 人类玩家：emit + waitForResponse
        // 防御（与 GameEngine.askSkillUse 同款）：清理同玩家同类型的残留 pendingResponses。
        // 上一轮询问超时/被取消后，客户端兜底清理发出的 auto-pass 会在服务端无活跃回调时
        // 入队 pendingResponses；不清理的话本轮 waitForResponse 会立即用陈旧 'pass' 结算，
        // 表现为"不弹响应询问直接受伤"。
        const staleShanCount = e.pendingResponses.length;
        e.pendingResponses = e.pendingResponses.filter(
            r => !(r.playerId === player.id && r.responseType === 'shan')
        );
        if (e.pendingResponses.length < staleShanCount) {
            console.warn(`[ShanResponseSystem] 清理 ${staleShanCount - e.pendingResponses.length} 条残留 pendingResponse (playerId=${player.id}, responseType=shan)`);
        }
        e.emit('response_required', {
            playerId: player.id,
            responseType: 'shan',
            reason: this._buildReason(player, sourcePlayer, card, index, isAoe),
            sourcePlayerId: sourcePlayer?.id,
            shanNeeded: 1, // 单张问询；多次需求由外层 for 循环控制
            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
            gameState: e.getGameState(player.id)
        });

        const resp = await e.waitForResponse(player.id, 'shan', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
        if (resp.response === 'shan' || resp.response === 'use' || resp.response === 'play') {
            let shanCard = resp.cardId ? player.handCards.find(c => c.id === resp.cardId) : null;
            if (!shanCard) {
                shanCard = player.handCards.find(c => c.key === 'shan');
            }
            if (shanCard) {
                const { isConverted, effectiveName } = this._detectShanConversion(shanCard, resp.convertedBy);
                this._logShanPlay(player, shanCard, resp.convertedBy, isConverted, card, isAoe);
                await e.playCardFromHand(player, shanCard, { reason: 'play' });
                e.emit('player_response', {
                    playerId: player.id,
                    responseType: 'shan',
                    card: shanCard.toJSON ? shanCard.toJSON() : shanCard,
                    useAs: isConverted ? 'shan' : undefined,
                    convertedBy: isConverted ? resp.convertedBy : undefined,
                    effectiveCardName: isConverted ? effectiveName : undefined,
                    actionType: ACTION_TYPES.PLAY,
                    gameState: e.getGameState()
                });
                return { success: true, card: shanCard, convertedBy: isConverted ? resp.convertedBy : undefined };
            }
        }
        return { success: false, reason: 'pass' };
    }

    /**
     * 检测杀→闪转化状态（公共辅助函数）
     *
     * Bug 6 修复（2026-07-30）：原 AI 路径使用 isActuallyConverted 反向逻辑，
     * 导致龙胆杀→闪转化时不输出转化日志。提取为公共函数统一 AI/人类路径，
     * 避免逻辑分歧（硬性规则第 5 条：重复代码必须提取）。
     *
     * @param {Object} shanCard - 打出的卡牌
     * @param {string} convertedBy - 转化技能 ID（如 'longdan'）
     * @returns {{ isConverted: boolean, effectiveName: string }}
     */
    _detectShanConversion(shanCard, convertedBy) {
        const isConverted = convertedBy && shanCard.key !== 'shan';
        const isLongdanSha = convertedBy === 'longdan' && SHA_KEYS.includes(shanCard.key);
        const converted = isConverted || isLongdanSha;
        return {
            isConverted: converted,
            effectiveName: converted ? '闪' : shanCard.name
        };
    }

    /**
     * 出闪日志输出（公共辅助函数）
     *
     * 统一 AI/人类玩家的出闪转化日志，避免逻辑分歧。
     *
     * @param {Object} player - 出闪玩家
     * @param {Object} shanCard - 打出的卡牌
     * @param {string} convertedBy - 转化技能 ID
     * @param {boolean} isConverted - 是否为转化出闪
     * @param {Object} sourceCard - 被响应的牌（杀/万箭齐发）
     * @param {string} isAoe - AOE 标识
     */
    _logShanPlay(player, shanCard, convertedBy, isConverted, sourceCard, isAoe) {
        const e = this.engine;
        if (isConverted) {
            const skillName = e._getSkillName(convertedBy);
            e.log(`${e.getPlayerLogName(player)} 发动【${skillName}】将【${shanCard.name}】当【闪】打出`, 'skill');
        } else {
            e.log(`${e.getPlayerLogName(player)} 打出${Utils.formatCard(shanCard)}响应【${sourceCard?.effectiveName || sourceCard?.name || '此牌'}】`, 'card', { playerId: player.id, cardKey: 'shan', responseTo: isAoe || 'sha' });
        }
    }

    _buildReason(player, sourcePlayer, card, index, isAoe) {
        if (isAoe === 'wanjian') {
            return `【${sourcePlayer?.name || ''}】使用了【万箭齐发】，请出【闪】`;
        }
        return `【${sourcePlayer?.name || ''}】对你使用了【杀】，请出【闪】${index > 0 ? `（还需${index + 1}张）` : ''}`;
    }

    _makeVirtualShan(player, viaSkill) {
        return {
            key: 'shan',
            name: '闪',
            type: 'basic',
            _virtual: true,
            _viaSkill: viaSkill,
            toJSON() {
                return { key: 'shan', name: '闪', type: 'basic', _virtual: true, _viaSkill: viaSkill };
            }
        };
    }
}
