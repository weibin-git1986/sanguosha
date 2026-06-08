import { Utils } from '../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { SKILL_DATABASE } from '../config/heroes.js';
import { t } from '../i18n.js';

export class SkillExecutor {
    constructor(gameEngine) {
        this.gameEngine = gameEngine;
        this.skillHandlers = new Map();
        this.registerDefaultHandlers();
    }

    registerDefaultHandlers() {
        this.registerHandler('rende', this.executeRende.bind(this));
        this.registerHandler('zhiheng', this.executeZhiheng.bind(this));
        this.registerHandler('wusheng', this.executeWusheng.bind(this));
        this.registerHandler('zhangba', this.executeZhangba.bind(this));
        this.registerHandler('qianxi', this.executeQianxi.bind(this));
        this.registerHandler('mashu', this.executeMashu.bind(this));
        this.registerHandler('wushuang', this.executeWushuang.bind(this));
        this.registerHandler('tuxi', this.executeTuxi.bind(this));
        this.registerHandler('luoyi', this.executeLuoyi.bind(this));
        this.registerHandler('yingzi', this.executeYingzi.bind(this));
        this.registerHandler('paoxiao', this.executePaoxiao.bind(this));
        this.registerHandler('guanxing', this.executeGuanxing.bind(this));
        this.registerHandler('kongcheng', this.executeKongcheng.bind(this));
        this.registerHandler('guicai', this.executeGuicai.bind(this));
        this.registerHandler('guidao', this.executeGuidao.bind(this));
        this.registerHandler('jiuchi', this.executeJiuchi.bind(this));
        this.registerHandler('jizhi', this.executeJizhi.bind(this));
        this.registerHandler('qingnang', this.executeQingnang.bind(this));
        this.registerHandler('kurou', this.executeKurou.bind(this));
        this.registerHandler('guose', this.executeGuose.bind(this));
        this.registerHandler('lianhuan', this.executeLianhuan.bind(this));
        this.registerHandler('longdan', this.executeLongdan.bind(this));
        this.registerHandler('qixi', this.executeQixi.bind(this));
        this.registerHandler('keji', this.executeKeji.bind(this));
        this.registerHandler('biyue', this.executeBiyue.bind(this));
        this.registerHandler('lianying', this.executeLianying.bind(this));
        this.registerHandler('juece', this.executeJuece.bind(this));
        this.registerHandler('weimu', this.executeWeimu.bind(this));
        this.registerHandler('tiandu', this.executeTiandu.bind(this));
        this.registerHandler('shuangxiong', this.executeShuangxiong.bind(this));
        this.registerHandler('luanji', this.executeLuanji.bind(this));
        this.registerHandler('fanjian', this.executeFanjian.bind(this));
        this.registerHandler('lijian', this.executeLijian.bind(this));
        this.registerHandler('huangtian', this.executeHuangtian.bind(this));
        this.registerHandler('jijiang', this.executeJijiang.bind(this));
        this.registerHandler('jiushi', this.executeJiushi.bind(this));
        this.registerHandler('beige', this.executeBeige.bind(this));
        this.registerHandler('duanchang', this.executeDuanchang.bind(this));
        this.registerHandler('hangshang', this.executeHangshang.bind(this));
        this.registerHandler('songwei', this.executeSongwei.bind(this));
        this.registerHandler('luoying', this.executeLuoying.bind(this));
        this.registerHandler('tianyi', this.executeTianyi.bind(this));
        this.registerHandler('xiaoji', this.executeXiaoji.bind(this));
        this.registerHandler('jieyin', this.executeJieyin.bind(this));
        this.registerHandler('jingce', this.executeJingce.bind(this));
        this.registerHandler('dingpin', this.executeDingpin.bind(this));
        this.registerHandler('faen', this.executeFaen.bind(this));
        this.registerHandler('niepan', this.executeNiepan.bind(this));
        this.registerHandler('wansha', this.executeWansha.bind(this));
        this.registerHandler('luanwu', this.executeLuanwu.bind(this));
        this.registerHandler('mengjin', this.executeMengjin.bind(this));
        this.registerHandler('mieji', this.executeMieji.bind(this));
        this.registerHandler('fencheng', this.executeFencheng.bind(this));
        this.registerHandler('qicai', this.executeQicai.bind(this));
        this.registerHandler('liuli', this.executeLiuli.bind(this));
        this.registerHandler('tieji', this.executeTieji.bind(this));
        this.registerHandler('jijiu', this.executeJijiu.bind(this));
        this.registerHandler('leiji', this.executeLeiji.bind(this));
    }

    registerHandler(skillId, handler) {
        this.skillHandlers.set(skillId, handler);
    }

    async executeSkill(skillId, player, targets = [], additionalData = {}) {
        const handler = this.skillHandlers.get(skillId);
        if (!handler) {
            console.warn(`[SkillExecutor] No handler for skill: ${skillId}`);
            return { success: false, error: t('skill.unknown', { skillId }) };
        }

        const limitCheck = this.gameEngine.checkSkillLimit(skillId, player.id);
        if (!limitCheck.allowed) {
            return { success: false, error: limitCheck.reason };
        }

        try {
            const result = await handler(player, targets, additionalData);
            if (result && result.success !== false) {
                const limitInfo = this.gameEngine.getSkillLimit(skillId);
                if (limitInfo) {
                    this.gameEngine.recordSkillUsed(player.id, skillId, limitInfo.scope);
                }
            }
            return result;
        } catch (error) {
            console.error(`[SkillExecutor] Error executing skill ${skillId}:`, error);
            return { success: false, error: error.message };
        }
    }

    hasHandler(skillId) {
        return this.skillHandlers.has(skillId);
    }

    async requestPlayerChoice(player, responseType, { aiChoice, emitData = {}, parseResponse, timeout, fallbackOnTimeout = true } = {}) {
        if (player.isAI) {
            return await (aiChoice ? aiChoice() : null);
        }

        this.gameEngine.emit('response_required', {
            playerId: player.id,
            responseType,
            timeout: timeout || TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
            gameState: this.gameEngine.getGameState(player.id),
            ...emitData
        });

        const resp = await this.gameEngine.waitForResponse(
            player.id,
            responseType,
            timeout || TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT
        );

        if (resp.response === 'disconnect') {
            return fallbackOnTimeout && aiChoice ? await aiChoice() : null;
        }

        const result = parseResponse ? parseResponse(resp) : resp;

        if ((!result || (result.fallback && fallbackOnTimeout)) && aiChoice) {
            return await aiChoice();
        }

        return result;
    }

    async requestCard(player, responseType, { aiPick, reason, extraEmitData = {} } = {}) {
        return this.requestPlayerChoice(player, responseType, {
            aiChoice: async () => ({ card: aiPick ? aiPick() : player.handCards[Math.floor(Math.random() * player.handCards.length)] }),
            emitData: {
                reason,
                handCardIds: player.handCards.map(c => c.id),
                ...extraEmitData
            },
            parseResponse: (resp) => {
                if (resp.cardId) {
                    const card = player.handCards.find(c => c.id === resp.cardId);
                    if (card) return { card };
                }
                return { fallback: true };
            }
        });
    }

    async discardEquip(player, card) {
        const slot = Object.keys(player.equipments).find(key => player.equipments[key] && player.equipments[key].id === card.id);
        if (!slot) return false;
        player.equipments[slot] = null;
        await this.gameEngine.discardCards([card], player, 'use');
        this.gameEngine.emit('equip_change', {
            playerId: player.id,
            slot,
            card: null,
            timestamp: Date.now()
        });
        await this.gameEngine.triggerTiming('afterEquipLost', { playerId: player.id, slot, lostCard: card });
        return true;
    }

    /**
     * P3 助手：在玩家手牌中查找可作为 responseType 使用的牌
     * 优先级：原牌 → 武圣/龙胆/丈八转化 → 急救转化 → 酒（仅自救）
     * @param {object} player 玩家
     * @param {string} responseType 响应类型（sha/shan/tao/jiu 等）
     * @param {object} options { allowConvert, allowCombine, isSelfRescue }
     * @returns {object|null} { card, convertedBy?, extraCards? } 或 null
     */
    findResponseCard(player, responseType, options = {}) {
        const { allowConvert = true, allowCombine = true, isSelfRescue = false } = options;
        if (!player || player.isDead) return null;

        // 酒只能自救
        if (responseType === 'jiu' && !isSelfRescue) return null;

        const handCards = player.handCards || [];
        if (handCards.length === 0) return null;

        // sha 变体集合
        const shaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
        const directMatchKeys = responseType === 'sha' ? shaKeys : [responseType];

        // 1. 原牌匹配
        const direct = handCards.find(c => directMatchKeys.includes(c.key));
        if (direct) {
            return { card: direct };
        }

        if (!allowConvert) return null;

        const has = (skillId) => player.hasSkill && player.hasSkill(skillId);
        const isRed = (c) => c.color === 'red' || c.suit === 'heart' || c.suit === 'diamond';

        // 2. 武圣: 红色非杀 → 杀
        if (responseType === 'sha' && has('wusheng')) {
            const red = handCards.find(c => isRed(c) && !shaKeys.includes(c.key));
            if (red) return { card: red, convertedBy: 'wusheng' };
        }

        // 3. 龙胆: 杀↔闪 双向转化
        if (has('longdan')) {
            if (responseType === 'sha') {
                const shan = handCards.find(c => c.key === 'shan');
                if (shan) return { card: shan, convertedBy: 'longdan' };
            } else if (responseType === 'shan') {
                const sha = handCards.find(c => shaKeys.includes(c.key));
                if (sha) return { card: sha, convertedBy: 'longdan' };
            }
        }

        // 4. 丈八: 两张手牌合一为杀
        if (allowCombine && responseType === 'sha' && has('zhangba') && handCards.length >= 2) {
            return {
                card: handCards[0],
                extraCards: [handCards[1]],
                convertedBy: 'zhangba'
            };
        }

        // 5. 急救: 红色非桃 → 桃（仅救援他人）
        if (responseType === 'tao' && !isSelfRescue && has('jijiu')) {
            const red = handCards.find(c => isRed(c) && c.key !== 'tao');
            if (red) return { card: red, convertedBy: 'jijiu' };
        }

        return null;
    }

    /**
     * P2 助手：询问玩家是否发动技能
     * AI 默认发动（返回 true）；人类玩家通过 emit + waitForResponse 走完流程
     * @param {object} player 玩家
     * @param {object} options { responseType, skillName, reason, sourcePlayerId, extraEmitData, timeout }
     * @returns {Promise<boolean>} 是否发动
     */
    async askSkillUse(player, { responseType, skillName, reason, sourcePlayerId, extraEmitData = {}, timeout = TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT } = {}) {
        if (!player) return false;
        if (player.isAI) {
            return true;
        }
        this.gameEngine.emit('response_required', {
            playerId: player.id,
            responseType,
            reason,
            sourcePlayerId,
            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
            ...extraEmitData
        });
        const resp = await this.gameEngine.waitForResponse(player.id, responseType, timeout);
        if (resp.response === 'use' || resp.response === responseType) {
            this.gameEngine.checkAndRevealForSkill(player, skillName);
            return true;
        }
        return false;
    }

    /**
     * 问玩家"是否发动技能 + 选 X"二合一模式。
     * 统一"是否发动+选目标/选牌"弹窗（单次），AI 行为可声明式配置。
     *
     * 设计目的：取代 `let useXxx=true; if (!player.isAI) { emit+waitForResponse+useXxx+cardId }` 模式
     *           中需要客户端单次弹窗（"是否发动+选X"）的场景。
     *           与 askSkillUse（仅问是否）和 requestResponse（仅选牌）形成清晰三层语义。
     *
     * @param {object} player 玩家
     * @param {object} options
     *   - responseType {string}          响应类型 key
     *   - skillName {string}             中文技能名（用于暗双将 reveal）
     *   - reason {string}                弹窗显示原因
     *   - sourcePlayerId {string|null}   技能来源玩家 ID
     *   - extraEmitData {object}         透传给 emit payload 的额外数据
     *                                     （如 availableTargets / availableCards / targetId）
     *   - timeout {number}               响应超时（ms）
     *   - countdownMs {number}           客户端倒计时显示（ms）
     *   - pickFrom {string}              'target' | 'targets' | 'card' | 'cards'
     *                                     target=单目标，targets=多目标，card=单卡，cards=多卡
     *   - aiPick {Function|null}         AI 智能选 X 策略（缺省时按 pickFrom 推断）
     *                                     返回 { used, targetId?, targetIds?, cardId?, cardIds? } 或 null
     * @returns {Promise<{used: boolean, targetId: string|null, targetIds: string[]|null, cardId: string|null, cardIds: string[]|null, raw: any}>}
     */
    async askAndPick(player, options = {}) {
        const {
            responseType,
            skillName,
            reason,
            sourcePlayerId = null,
            extraEmitData = {},
            timeout = TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT,
            countdownMs = TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
            pickFrom = 'card',
            aiPick = null
        } = options;

        const emptyResult = () => ({ used: false, targetId: null, targetIds: null, cardId: null, cardIds: null, raw: null });

        if (!player) return emptyResult();

        // AI 玩家
        if (player.isAI) {
            if (aiPick) {
                const decision = await aiPick();
                if (!decision) return emptyResult();
                return {
                    used: decision.used !== false,
                    targetId: decision.targetId || null,
                    targetIds: decision.targetIds || null,
                    cardId: decision.cardId || null,
                    cardIds: decision.cardIds || null,
                    raw: decision
                };
            }
            // 默认 AI 智能推断
            const result = { used: true, targetId: null, targetIds: null, cardId: null, cardIds: null, raw: null };
            const availTargets = extraEmitData.availableTargets || [];
            const availCards = extraEmitData.availableCards || [];
            if (pickFrom === 'target' && availTargets.length > 0) {
                result.targetId = availTargets[0].id || availTargets[0];
            } else if (pickFrom === 'targets' && availTargets.length > 0) {
                // 默认全选（最安全策略，未来可按技能语义调整）
                result.targetIds = availTargets.map(t => t.id || t);
            } else if (pickFrom === 'card' && availCards.length > 0) {
                const idx = Math.floor(Math.random() * availCards.length);
                const c = availCards[idx];
                result.cardId = c.cardId || c.id || c;
            } else if (pickFrom === 'cards' && availCards.length > 0) {
                // 默认随机取 1 张（保守策略，避免 AI 误选过多）
                const idx = Math.floor(Math.random() * availCards.length);
                const c = availCards[idx];
                result.cardIds = [c.cardId || c.id || c];
            }
            return result;
        }

        // 人类玩家
        const emitPayload = {
            playerId: player.id,
            responseType,
            reason,
            sourcePlayerId,
            timeout: countdownMs,
            ...extraEmitData
        };
        this.gameEngine.emit('response_required', emitPayload);
        const resp = await this.gameEngine.waitForResponse(player.id, responseType, timeout);

        if (!resp || resp.response === 'pass' || resp.response === 'disconnect' || resp.response === 'timeout') {
            return { ...emptyResult(), raw: resp };
        }

        const used = resp.response === 'use' || resp.response === responseType;
        if (!used) {
            return { ...emptyResult(), raw: resp };
        }

        // 暗双将技能 reveal
        this.gameEngine.checkAndRevealForSkill(player, skillName);

        // 提取选 X 字段
        const result = { used: true, targetId: null, targetIds: null, cardId: null, cardIds: null, raw: resp };
        if (pickFrom === 'target') {
            result.targetId = resp.targetId || null;
        } else if (pickFrom === 'targets') {
            result.targetIds = resp.targetIds || (resp.targetId ? [resp.targetId] : null);
        } else if (pickFrom === 'card') {
            result.cardId = resp.cardId || null;
        } else if (pickFrom === 'cards') {
            result.cardIds = resp.cardIds || (resp.cardId ? [resp.cardId] : null);
        }
        return result;
    }

    async executeRende(player, targets, additionalData = {}) {
        if (targets.length !== 1) {
            return { success: false, error: '需要选择一个目标' };
        }

        const target = targets[0];
        const cardIds = additionalData.cardIds || [];

        if (typeof player.rendeCardsGiven === 'undefined') {
            player.rendeCardsGiven = 0;
        }
        const prevCount = player.rendeCardsGiven;
        
        let cardsToGive;
        const handBefore = player.handCards.length;
        if (cardIds.length > 0) {
            cardsToGive = cardIds.map(cardId => 
                player.handCards.find(c => c.id === cardId)
            ).filter(c => c);
        } else {
            cardsToGive = player.handCards.slice(0, Math.min(2, player.handCards.length));
        }

        if (cardsToGive.length === 0) {
            return { success: false, error: '没有可给的牌' };
        }

        for (const card of cardsToGive) {
            await this.gameEngine.giveCardFromHand(player, card, target, { reason: 'rende' });
            player.rendeCardsGiven++;
        }

        this.gameEngine.log(`${player.name} 发动【仁德】，交给${target.name} ${cardsToGive.length}张牌${Utils.formatStateChange(player, { handBefore })}`, 'skill');
        
        let healed = false;
        if (prevCount < 2 && player.rendeCardsGiven >= 2 && player.hp < player.maxHp) {
            const healAmount = Math.min(1, player.maxHp - player.hp);
            if (healAmount > 0) {
                player.hp += healAmount;
                healed = true;
                this.gameEngine.log(`${player.name} 【仁德】给出的牌首次达到两张，回复1点体力`, 'skill');
                this.gameEngine.emit('heal', {
                    playerId: player.id,
                    amount: healAmount,
                    currentHp: player.hp
                });
            }
        }

        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'rende',
            targets: [target.id],
            timestamp: Date.now()
        });

        return {
            success: true,
            givenCards: cardsToGive.map(c => c.toJSON ? c.toJSON() : c),
            targetId: target.id,
            healed: healed
        };
    }

    async executeZhiheng(player, targets, additionalData = {}) {
        const cardIds = additionalData.cardIds || [];
        const hasAnyCard = player.handCards.length > 0 || Object.values(player.equipments).some(e => e !== null);
        if (cardIds.length === 0 && !hasAnyCard) {
            return { success: false, error: t('skill.zhiheng.noCards') };
        }

        let discarded = [];
        const lostEquips = []; // S-1 修复：收集被弃置的装备供事件发射使用
        const handBefore = player.handCards.length;

        if (cardIds.length > 0) {
            for (const cardId of cardIds) {
                const handCard = player.handCards.find(c => c.id === cardId);
                if (handCard) {
                    await this.gameEngine.discardCard(player, handCard, { reason: 'zhiheng' });
                    discarded.push(handCard);
                    continue;
                }
                const equipCard = Object.values(player.equipments).find(e => e && e.id === cardId);
                if (equipCard) {
                    const slot = Object.entries(player.equipments).find(([k, v]) => v === equipCard)?.[0] || null;
                    lostEquips.push({ card: equipCard, slot });
                    await this.gameEngine.discardCard(player, equipCard, { reason: 'zhiheng', from: 'equip' });
                    discarded.push(equipCard);
                }
            }
        } else {
            const allHandCards = [...player.handCards];
            for (const card of allHandCards) {
                await this.gameEngine.discardCard(player, card, { reason: 'zhiheng' });
                discarded.push(card);
            }
            for (const [slot, equip] of Object.entries(player.equipments)) {
                if (equip) {
                    lostEquips.push({ card: equip, slot });
                    await this.gameEngine.discardCard(player, equip, { reason: 'zhiheng', from: 'equip' });
                    discarded.push(equip);
                }
            }
        }

        const drawn = player.drawCards(discarded.length, this.gameEngine.deck);
        this.gameEngine.log(`${player.name} 发动【制衡】弃置${discarded.length}张牌并摸${drawn.length}张牌${Utils.formatStateChange(player, { handBefore })}`, 'skill');

        this.gameEngine.emit('card_draw', {
            playerId: player.id,
            cards: drawn.map(c => c.toJSON ? c.toJSON() : c),
            cardCount: drawn.length
        });

        // S-1 修复：显式发 equip_change 事件携带被弃置的装备信息
        // （discardCard({from:'equip'}) 内部虽然会发 equip_change，
        //   但这里我们关心的是制衡意图下的"被弃置的装备"，与 discardEquip 的实现解耦更安全）
        this.gameEngine.emit('equip_change', {
            playerId: player.id,
            slot: lostEquips.length > 0 ? lostEquips[0].slot : null,
            card: null,
            oldEquip: lostEquips.length > 0 ? (lostEquips[0].card.toJSON ? lostEquips[0].card.toJSON() : lostEquips[0].card) : null
        });

        return {
            success: true,
            discarded: discarded.map(c => c.toJSON ? c.toJSON() : c),
            drawnCards: drawn.map(c => c.toJSON ? c.toJSON() : c)
        };
    }

    executeWusheng(player, targets) {
        return { success: true, message: '武圣：可将红色牌当杀使用', canConvert: true, convertTo: 'sha' };
    }

    executeMashu(player) {
        player.attackRangeBonus = 1;
        return { success: true, message: '马术生效，攻击范围+1' };
    }

    executeWushuang(player, targets, additionalData = {}) {
        const card = additionalData.card;
        const shaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
        if (card && (shaKeys.includes(card.key) || card.key === 'juedou')) {
            return {
                success: true,
                triggered: true,
                targetCount: 2,
                extraDodge: true
            };
        }
        return { success: true, triggered: false };
    }

    async executeTuxi(player, targets) {
        if (targets.length === 0) return { success: false, error: '需要选择目标' };
        if (targets.length > 2) return { success: false, error: '最多选择两个目标' };

        const stolenCards = [];
        const handBefore = player.handCards.length;
        for (const target of targets) {
            if (target.handCards.length === 0) continue;

            const result = await this.requestPlayerChoice(player, 'tuxi_card', {
                aiChoice: () => ({ card: target.handCards[Math.floor(Math.random() * target.handCards.length)] }),
                emitData: {
                    reason: `发动【突袭】，请选择获取${target.name}的哪张手牌`,
                    targetPlayerId: target.id,
                    targetHandCardCount: target.handCards.length
                },
                parseResponse: (resp) => {
                    if (resp.cardId) {
                        const card = target.handCards.find(c => c.id === resp.cardId);
                        if (card) return { card };
                    }
                    return { fallback: true };
                }
            });

            const card = result.card;
            const hb = player.handCards.length;
            await this.gameEngine.takeCardFromHand(target, card, player, { reason: 'tuxi' });
            stolenCards.push(card);
            this.gameEngine.log(`${player.name} 从${target.name}处获得一张牌${Utils.formatStateChange(player, { handBefore: hb })}`, 'skill');
        }

        this.gameEngine.log(`${player.name} 发动【突袭】，共获得${stolenCards.length}张牌${Utils.formatStateChange(player, { handBefore })}`, 'skill');

        return {
            success: true,
            stolenCards: stolenCards.map(c => c.toJSON ? c.toJSON() : c)
        };
    }

    executeLuoyi(player) {
        this.gameEngine.luoyiPlayers.add(player.id);
        this.gameEngine.log(`${player.name} 发动【裸衣】，本回合杀和决斗伤害+1`, 'skill');
        return { success: true };
    }

    executeYingzi(player) {
        return { success: true, passive: true, message: '英姿被动生效，摸牌阶段多摸一张' };
    }

    executePaoxiao(player) {
        return { success: true, passive: true, message: '咆哮被动生效，本回合杀的使用次数不限' };
    }

    executeGuanxing(player, targets, additionalData = {}) {
        const aliveCount = this.gameEngine.getAlivePlayers().length;
        const viewCount = Math.min(aliveCount, 5);
        const cards = this.gameEngine.deck.drawMultiple(viewCount);
        
        if (!cards || cards.length === 0) {
            return { success: false, error: '牌堆为空' };
        }

        this.gameEngine.log(`${player.name} 发动【观星】，查看牌堆顶${viewCount}张牌`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'guanxing',
            targets: [],
            timestamp: Date.now()
        });

        const serializedCards = cards.map(c => c.toJSON ? c.toJSON() : c);

        return {
            success: true,
            viewCards: serializedCards,
            canArrange: true,
            viewCount
        };
    }

    executeKongcheng(player, targets, additionalData = {}) {
        const card = additionalData.card;
        const target = additionalData.target || targets[0];
        
        if (card && (card.key === 'sha' || card.key === 'juedou') && target === player && player.handCards.length === 0) {
            return { 
                success: true, 
                isActive: true, 
                canBeTarget: false,
                reason: 'kongcheng',
                message: '空城生效，不能成为杀的目标' 
            };
        }
        return { success: true, isActive: false };
    }

    executeGuicai(player, targets, additionalData = {}) {
        return {
            success: true,
            canModify: true,
            message: '鬼才：可替换判定牌'
        };
    }

    executeGuidao(player, targets, additionalData = {}) {
        const handBlackCards = player.handCards.filter(c => c.color === 'black');
        const equipBlackCards = Object.values(player.equipments).filter(e => e && e.color === 'black');
        const blackCards = [...handBlackCards, ...equipBlackCards];
        return {
            success: true,
            canModify: true,
            blackCards: blackCards.map(c => {
                const cardData = c.toJSON ? c.toJSON() : c;
                const isEquip = Object.values(player.equipments).includes(c);
                if (isEquip) {
                    const slot = Object.keys(player.equipments).find(key => player.equipments[key] === c);
                    return { ...cardData, zone: 'equip', slot };
                }
                return cardData;
            })
        };
    }

    async executeFankui(player, targets, additionalData = {}) {
        const source = additionalData.source || targets[0];
        const sourceHandCards = source.handCards || [];
        const sourceEquipCards = Object.entries(source.equipments || {}).filter(([, equip]) => equip);
        const sourceHasCards = sourceHandCards.length > 0 || sourceEquipCards.length > 0;

        if (!source || source.isDead || !sourceHasCards) {
            return { success: true, triggered: false };
        }

        const pickRandomCard = () => {
            if (sourceEquipCards.length > 0) {
                const [slot, equip] = sourceEquipCards[0];
                return { card: equip, cardType: 'equip', equipSlot: slot };
            }
            return { card: sourceHandCards[Math.floor(Math.random() * sourceHandCards.length)], cardType: 'hand', equipSlot: null };
        };

        const result = await this.requestPlayerChoice(player, 'fankui_select', {
            aiChoice: pickRandomCard,
            emitData: {
                reason: `发动【反馈】，请选择获取${source.name}的哪张牌`,
                targetPlayerId: source.id,
                targetHandCardCount: sourceHandCards.length,
                availableCards: [...sourceHandCards, ...sourceEquipCards.map(([, e]) => e)].map(c => c.toJSON ? c.toJSON() : c),
                faceDownCount: sourceHandCards.length
            },
            parseResponse: (resp) => {
                if (!resp.cardId) return null;
                let card = sourceHandCards.find(c => c.id === resp.cardId);
                if (card) return { card, cardType: 'hand', equipSlot: null };
                for (const [slot, equip] of sourceEquipCards) {
                    if (equip && equip.id === resp.cardId) return { card: equip, cardType: 'equip', equipSlot: slot };
                }
                return null;
            }
        });

        const { card, cardType, equipSlot } = result;

        this.gameEngine.log(`${player.name} 发动【反馈】，获得${source.name}的${Utils.formatCard(card)}`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id, skillId: 'fankui', targets: [source.id],
            card: this.serializeCard(card), timestamp: Date.now()
        });

        if (cardType === 'equip' && equipSlot) {
            await this.gameEngine.takeCardFromEquip(source, equipSlot, player, { reason: 'fankui' });
        } else {
            await this.gameEngine.takeCardFromHand(source, card, player, { reason: 'fankui' });
        }

        this.gameEngine.emit('card_stolen', {
            sourceId: player.id, targetId: source.id,
            card: this.serializeCard(card), reason: 'fankui', timestamp: Date.now()
        });

        return { success: true, triggered: true, card: this.serializeCard(card), sourceId: source.id };
    }

    async executeGanglie(player, targets, additionalData = {}) {
        const source = additionalData.source || targets[0];
        if (!source) return { success: false, error: '需要指定伤害来源' };

        this.gameEngine.log(`${player.name} 发动【刚烈】`, 'skill');
        
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'ganglie',
            targets: source ? [source.id] : [],
            timestamp: Date.now()
        });

        const ganglieJudgeCard = { name: '刚烈', key: 'ganglie', toJSON() { return { name: '刚烈', key: 'ganglie' }; } };
        const judgeCard = await this.gameEngine.performJudge(player, ganglieJudgeCard);
        if (!judgeCard) return { success: false, error: '牌堆为空' };

        let result = { type: 'none' };
        const cardSuit = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
        
        if (cardSuit !== 'heart') {
            let choice = additionalData.choice;
            const canDiscard = source.handCards.length >= 2;

            if (!choice) {
                const choiceResult = await this.requestPlayerChoice(source, 'ganglie_choice', {
                    aiChoice: () => ({ choice: canDiscard ? 'discard' : 'damage' }),
                    emitData: {
                        reason: `【刚烈】判定生效！请选择一项：弃置两张手牌，或受到1点伤害`,
                        yesText: '弃置两张手牌',
                        noText: '受到1点伤害',
                        options: canDiscard ? ['弃置两张手牌', '受到1点伤害'] : ['受到1点伤害'],
                        canDiscard: canDiscard
                    },
                    parseResponse: (resp) => {
                        if (resp.response === 'discard') return { choice: 'discard' };
                        return { choice: 'damage' };
                    }
                });
                choice = choiceResult.choice;
            }

            if (choice === 'discard' && canDiscard) {
                const discPickResult = await this.requestPlayerChoice(source, 'ganglie_discard', {
                    aiChoice: () => ({ cards: source.handCards.slice(0, 2) }),
                    emitData: {
                        reason: `【刚烈】请选择两张手牌弃置`,
                        availableCards: source.handCards.map(c => c.toJSON ? c.toJSON() : c),
                        requiredCount: 2
                    },
                    parseResponse: (resp) => {
                        if (resp.extraData && resp.extraData.cardIds && resp.extraData.cardIds.length >= 2) {
                            const cards = resp.extraData.cardIds.slice(0, 2)
                                .map(cid => source.handCards.find(c => c.id === cid))
                                .filter(c => c);
                            if (cards.length >= 2) return { cards };
                        }
                        return { fallback: true };
                    }
                });
                let cardsToDiscard = discPickResult.cards;

                while (cardsToDiscard.length < 2 && source.handCards.length > 0) {
                    const card = source.handCards.find(c => !cardsToDiscard.find(d => d.id === c.id));
                    if (card) cardsToDiscard.push(card); else break;
                }

                const handBefore = source.handCards.length;
                for (const c of cardsToDiscard) await this.gameEngine.discardCard(source, c, { reason: 'ganglie' });

                this.gameEngine.log(`【刚烈】判定非红桃，${source.name}弃置了${cardsToDiscard.length}张牌${Utils.formatStateChange(source, { handBefore })}`, 'skill');
                result = { type: 'discard', cards: cardsToDiscard.map(c => this.serializeCard(c)) };
            } else {
                await this.gameEngine.dealDamageAsync(source, player, 1, 'normal');
                this.gameEngine.log(`【刚烈】判定非红桃，${source.name}受到1点伤害`, 'skill');
                result = { type: 'damage' };
            }
        } else {
            this.gameEngine.log(`【刚烈】判定红桃，无效`, 'skill');
            result = { type: 'none' };
        }
        
        return { success: true, judgeCard: judgeCard.toJSON ? judgeCard.toJSON() : judgeCard, result: result };
    }

    executeJianxiong(player, targets, additionalData = {}) {
        const damageCard = player.lastDamageCard;
        if (!damageCard) return { success: true, triggered: false };

        const convertedCards = damageCard.convertedCards || (player.lastDamageSourceCards && player.lastDamageSourceCards.length > 0 ? player.lastDamageSourceCards : null);

        if (convertedCards && convertedCards.length > 0) {
            const gainedCards = [];
            const handBefore = player.handCards.length;
            for (const srcCard of convertedCards) {
                const discardIndex = this.gameEngine.deck.discardPile.findIndex(c => c.id === srcCard.id);
                if (discardIndex !== -1) {
                    const foundCard = this.gameEngine.deck.discardPile[discardIndex];
                    this.gameEngine.deck.discardPile.splice(discardIndex, 1);
                    this.gameEngine.gainCardsAsync(player, foundCard);
                    gainedCards.push(foundCard);
                } else {
                    this.gameEngine.gainCardsAsync(player, srcCard);
                    gainedCards.push(srcCard);
                }
            }

            this.gameEngine.log(`${player.name} 发动【奸雄】，获得造成伤害的${gainedCards.length}张牌${Utils.formatStateChange(player, { handBefore })}`, 'skill');

            this.gameEngine.emit('skill_activated', {
                playerId: player.id,
                skillId: 'jianxiong',
                targets: [],
                timestamp: Date.now(),
                gameState: this.gameEngine.getGameState()
            });

            this.gameEngine.emit('card_transfer', {
                fromId: 'discard',
                toId: player.id,
                cards: gainedCards.map(c => this.serializeCard(c)),
                reason: 'jianxiong',
                gameState: this.gameEngine.getGameState(),
                timestamp: Date.now()
            });

            player.lastDamageSourceCards = null;

            return {
                success: true,
                triggered: true,
                cards: gainedCards.map(c => c.toJSON ? c.toJSON() : c)
            };
        }

        const discardIndex = this.gameEngine.deck.discardPile.findIndex(c => c.id === damageCard.id);
        if (discardIndex !== -1) {
            this.gameEngine.deck.discardPile.splice(discardIndex, 1);
        }

        const handBefore = player.handCards.length;
        this.gameEngine.gainCardsAsync(player, damageCard);

        this.gameEngine.log(`${player.name} 发动【奸雄】，获得造成伤害的牌${Utils.formatStateChange(player, { handBefore })}`, 'skill');
        
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jianxiong',
            targets: [],
            timestamp: Date.now(),
            gameState: this.gameEngine.getGameState()
        });

        this.gameEngine.emit('card_transfer', {
            fromId: 'discard',
            toId: player.id,
            cards: [this.serializeCard(damageCard)],
            reason: 'jianxiong',
            gameState: this.gameEngine.getGameState(),
            timestamp: Date.now()
        });

        return {
            success: true,
            triggered: true,
            card: damageCard.toJSON ? damageCard.toJSON() : damageCard
        };
    }

    async executeYiji(player, targets, additionalData = {}) {
        const amount = additionalData.damage || 1;
        const drawCount = amount * 2;
        const handBefore = player.handCards.length;
        const drawnCards = player.drawCards(drawCount, this.gameEngine.deck);

        this.gameEngine.log(`${player.name} 发动【遗计】，摸${drawCount}张牌${Utils.formatStateChange(player, { handBefore })}`, 'skill');
        this.gameEngine.emit('skill_activated', { playerId: player.id, skillId: 'yiji', targets: [], timestamp: Date.now() });
        this.gameEngine.emit('card_draw', {
            playerId: player.id,
            cards: drawnCards.map(c => c.toJSON ? c.toJSON() : c),
            cardCount: drawnCards.length
        });

        const validTargets = this.gameEngine.players.filter(p => !p.isDead);
        if (validTargets.length <= 1) {
            return { success: true, triggered: true, drawCount, drawnCards: drawnCards.map(c => c.toJSON ? c.toJSON() : c) };
        }

        const giveCard = (card, target) => {
            const hb = player.handCards.length;
            this.gameEngine.giveCardFromHand(player, card, target, { reason: 'yiji' });
            this.gameEngine.log(`${player.name} 将${Utils.formatCard(card)}交给了${target.name}${Utils.formatStateChange(player, { handBefore: hb })}`, 'skill');
            this.gameEngine.emit('card_transfer', {
                fromId: player.id, toId: target.id,
                cards: [card.toJSON ? card.toJSON() : card], reason: 'yiji',
                gameState: this.gameEngine.getGameState(), timestamp: Date.now()
            });
        };

        for (const card of drawnCards) {
            const result = await this.requestPlayerChoice(player, 'yiji_distribute', {
                aiChoice: () => {
                    const allies = validTargets.filter(p => p.id !== player.id && this.gameEngine.isTeammate(player.id, p.id));
                    if (allies.length === 0) return { targetId: null };
                    allies.sort((a, b) => (a.hp * 10 - a.handCards.length) - (b.hp * 10 - b.handCards.length));
                    return { targetId: allies[0].id };
                },
                emitData: {
                    reason: `【遗计】请选择将【${card.name}】交给哪位玩家，或跳过自己保留`,
                    cardId: card.id, cardName: card.name,
                    availableTargets: validTargets.map(p => ({ id: p.id, name: p.name }))
                },
                parseResponse: (resp) => {
                    if (resp.response === 'use' || resp.response === 'yiji_distribute') {
                        return { targetId: resp.targetId || null };
                    }
                    return { targetId: null };
                }
            });

            if (result && result.targetId && result.targetId !== player.id) {
                const target = this.gameEngine.getPlayer(result.targetId);
                if (target && !target.isDead) giveCard(card, target);
            }
        }

        return {
            success: true,
            triggered: true,
            drawCount,
            drawnCards: drawnCards.map(c => c.toJSON ? c.toJSON() : c)
        };
    }

    /**
     * 丈八蛇矛（P2 迁移）：2张手牌当 1 张【杀】使用
     * @param {object} player
     * @param {Array} targets
     * @param {object} additionalData { cardIds: [id1, id2] }
     */
    async executeZhangba(player, targets, additionalData = {}) {
        const cardIds = additionalData.cardIds || [];
        if (cardIds.length < 2) {
            return { success: false, error: '丈八蛇矛需要2张手牌' };
        }

        if (targets.length === 0) {
            return { success: false, error: '需要选择目标' };
        }

        const target = targets[0];
        if (!target || target.isDead) {
            return { success: false, error: '目标已死亡' };
        }
        if (!this.gameEngine.isInAttackRange(player, target)) {
            return { success: false, error: '距离过远' };
        }

        const shaLimit = this.gameEngine.getShaLimit(player);
        const currentShaCount = this.gameEngine.shaCount.get(player.id) || 0;
        const isOwnPlayPhase = (this.gameEngine.phase === GAME_PHASES.PLAY && this.gameEngine.getCurrentPlayer().id === player.id);
        if (isOwnPlayPhase && currentShaCount >= shaLimit) {
            return { success: false, error: '杀的使用次数已用尽' };
        }

        const cardsToRemove = [];
        for (const cid of cardIds) {
            const card = player.handCards.find(c => c.id === cid);
            if (card) {
                cardsToRemove.push(card);
            }
        }

        if (cardsToRemove.length < 2) {
            return { success: false, error: '手牌不存在' };
        }

        for (const card of cardsToRemove) {
            player.handCards = player.handCards.filter(c => c.id !== card.id);
        }
        await this.gameEngine.discardCards(cardsToRemove, player, 'use');

        this.gameEngine.log(`${this.gameEngine.getPlayerLogName(player)} 发动【丈八蛇矛】，将2张手牌当杀使用`, 'skill', {
            playerId: player.id,
            skillId: 'zhangba',
            targetIds: [target.id]
        });

        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'zhangba',
            targets: [target.id],
            result: { success: true, usedAsSha: true }
        });

        const zhangbaCard = {
            key: 'sha',
            name: '杀',
            type: 'basic',
            suit: 'special',
            rank: 0,
            id: 'zhangba_sha_' + Date.now(),
            isConvertedCard: true,
            convertedBy: 'zhangba',
            convertedCards: cardsToRemove.map(c => ({ id: c.id, key: c.key, name: c.name, suit: c.suit, rank: c.rank }))
        };

        this.gameEngine.emit('card_played', {
            playerId: player.id,
            cardId: null,
            card: zhangbaCard,
            targets: [target.id],
            gameState: this.gameEngine.getGameState()
        });

        const shaResult = await this.gameEngine.executeSha(player, target, { convertedBy: 'zhangba' }, zhangbaCard);

        this.gameEngine.emit('card_use', {
            playerId: player.id,
            cardId: null,
            card: zhangbaCard,
            targets: [target.id],
            result: shaResult,
            gameState: this.gameEngine.getGameState()
        });

        return shaResult;
    }

    /**
     * 放逐（P2 迁移）：选择一名其他角色翻面并摸 lostHp 张牌
     * AI 优先敌方；人类玩家通过 emit + waitForResponse 选择目标
     * @param {object} player
     * @param {Array} targets - 不使用（玩家自选）
     * @param {object} additionalData
     */
    async executeFangzhu(player, targets, additionalData = {}) {
        const lostHp = player.maxHp - player.hp;
        if (lostHp <= 0) return;

        const validTargets = this.gameEngine.players.filter(p => !p.isDead && p.id !== player.id);
        if (validTargets.length === 0) return;

        let target = null;
        if (!player.isAI) {
            this.gameEngine.emit('response_required', {
                playerId: player.id,
                responseType: 'fangzhu',
                reason: `【放逐】请选择一名其他角色翻面并摸${lostHp}张牌`,
                availableTargets: validTargets.map(p => ({ id: p.id, name: p.name })),
                lostHp,
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const resp = await this.gameEngine.waitForResponse(player.id, 'fangzhu', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.MEDIUM);
            if ((resp.response === 'fangzhu' || resp.response === 'use') && resp.targetId) {
                const selectedTarget = validTargets.find(p => p.id === resp.targetId);
                if (selectedTarget) {
                    target = selectedTarget;
                }
            }
            // 玩家取消/未选择目标：不执行放逐效果
            if (!target) {
                this.gameEngine.log(`${this.gameEngine.getPlayerLogName(player)} 取消了【放逐】`, 'skill', {
                    playerId: player.id,
                    skill: 'fangzhu',
                    cancelled: true
                });
                return;
            }
        } else {
            // AI：优先敌方（控制收益），没有敌方则选择已损失体力最多的友方（让其摸 lostHp 张牌）
            const enemies = validTargets.filter(p => this.gameEngine.isTeammate(player.id, p.id) === false);
            if (enemies.length > 0) {
                enemies.sort((a, b) => a.hp - b.hp);
                target = enemies[0];
            } else {
                const allies = validTargets.filter(p => this.gameEngine.isTeammate(player.id, p.id));
                const injuredAllies = allies.filter(p => (p.maxHp - p.hp) > 0);
                if (injuredAllies.length > 0) {
                    injuredAllies.sort((a, b) => (b.maxHp - b.hp) - (a.maxHp - a.hp));
                    target = injuredAllies[0];
                } else if (allies.length > 0) {
                    target = allies[0];
                } else {
                    target = validTargets[Math.floor(Math.random() * validTargets.length)];
                }
            }
        }

        target.flipped = !target.flipped;
        this.gameEngine.emit('player_flip', { playerId: target.id, flipped: target.flipped });
        await this.gameEngine.triggerTiming('afterFlipOrChain', { affectedPlayerId: target.id });

        const drawnCards = target.drawCards(lostHp, this.gameEngine.deck);
        this.gameEngine.emit('card_transfer', {
            fromId: null,
            toId: target.id,
            cards: drawnCards.map(c => c.toJSON ? c.toJSON() : c),
            reason: 'fangzhu',
            timestamp: Date.now()
        });

        this.gameEngine.log(`${this.gameEngine.getPlayerLogName(player)} 发动【放逐】，${this.gameEngine.getPlayerLogName(target)}翻面并摸${lostHp}张牌`, 'skill', {
            playerId: player.id,
            skill: 'fangzhu',
            targetId: target.id,
            lostHp,
            drawCount: drawnCards.length
        });

        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'fangzhu',
            targets: [target.id],
            result: { success: true, triggered: true, flipped: target.flipped, drawCount: lostHp, drawnCards: drawnCards.map(c => c.toJSON ? c.toJSON() : c) }
        });
    }

    executeJiuchi(player) {
        if (player.flipped) {
            player.flipped = false;
            this.gameEngine.log(`${player.name} 发动【酒诗】翻面当酒使用`, 'skill');
            this.gameEngine.emit('player_flip', { playerId: player.id, flipped: false });
            return { success: true, usedAsJiu: true };
        }
        return { success: false, error: '未翻面，无法发动酒诗' };
    }

    /**
     * 涅槃（P2 迁移）：濒死自救 - 弃所有牌，回血至3，摸3张
     * @param {object} player
     * @param {Array} targets - 实际不使用（涅槃无目标），保持签名一致
     * @param {object} additionalData
     */
    async executeNiepan(player, targets, additionalData = {}) {
        const limitCheck = this.gameEngine.checkSkillLimit('niepan', player.id);
        if (!limitCheck.allowed) {
            this.gameEngine.log(`${this.gameEngine.getPlayerLogName(player)} 尝试发动【涅槃】，但${limitCheck.reason}`, 'skill', { playerId: player.id, skillId: 'niepan' });
            return;
        }

        this.gameEngine.checkAndRevealForSkill(player, '涅槃');

        const niepanSkill = player.skills?.find(s => (s.name === '涅槃' || s.id === 'niepan'));
        if (niepanSkill) {
            niepanSkill.used = (niepanSkill.used || 0) + 1;
        }

        const limitInfo = this.gameEngine.getSkillLimit('niepan');
        if (limitInfo) {
            this.gameEngine.recordSkillUsed(player.id, 'niepan', limitInfo.scope);
        }

        this.gameEngine.log(`${this.gameEngine.getPlayerLogName(player)} 发动【涅槃】，弃置所有牌，回复体力至3点，摸3张牌`, 'skill', { playerId: player.id, skill: 'niepan' });
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'niepan',
            targets: [],
            message: '涅槃：濒死自救',
            gameState: this.gameEngine.getGameState(),
            timestamp: Date.now()
        });

        const discardedAll = [];

        if (player.handCards && player.handCards.length > 0) {
            for (const card of [...player.handCards]) {
                await this.gameEngine.discardCard(player, card, { reason: 'niepan' });
                discardedAll.push(card);
            }
        }

        for (const slot of ['weapon', 'armor', 'horsePlus', 'horseMinus']) {
            const card = player.equipments ? player.equipments[slot] : null;
            if (card) {
                await this.gameEngine.discardCard(player, card, { reason: 'niepan', from: 'equip' });
                discardedAll.push(card);
            }
        }

        if (player.judgeCards && player.judgeCards.length > 0) {
            for (const card of [...player.judgeCards]) {
                await this.gameEngine.discardCard(player, card, { reason: 'niepan', from: 'judge' });
                discardedAll.push(card);
            }
        }

        if (player.flipped) {
            player.flipped = false;
            this.gameEngine.emit('player_flip', { playerId: player.id, flipped: false });
        }

        player.chained = false;

        const drawnCards = [];
        for (let i = 0; i < 3; i++) {
            const card = this.gameEngine.deck.draw();
            if (card) {
                drawnCards.push(card);
                player.handCards.push(card);
            }
        }

        player.hp = 3;

        this.gameEngine.emit('card_draw', {
            playerId: player.id,
            cards: drawnCards.map(c => c.toJSON ? c.toJSON() : c),
            cardCount: drawnCards.length,
            gameState: this.gameEngine.getGameState(),
            timestamp: Date.now()
        });
        this.gameEngine.emit('heal', { playerId: player.id, amount: 3, currentHp: player.hp, gameState: this.gameEngine.getGameState() });
    }

    async executeJizhi(player) {
        const card = this.gameEngine.deck.draw();
        if (card) {
            const handBefore = player.handCards.length;
            this.gameEngine.gainCardsAsync(player, card);
            this.gameEngine.log(`${player.name} 发动【集智】摸一张牌${Utils.formatStateChange(player, { handBefore })}`, 'skill');
            this.gameEngine.emit('card_draw', {
                playerId: player.id,
                cards: [card.toJSON ? card.toJSON() : card],
                cardCount: 1
            });
            return { success: true, drawnCard: card.toJSON ? card.toJSON() : card };
        }
        return { success: false, error: '牌堆为空' };
    }

    async executeQingnang(player, targets, additionalData = {}) {
        if (targets.length !== 1) return { success: false, error: '需要选择一个目标' };
        const target = targets[0];
        if (target.hp >= target.maxHp) return { success: false, error: '目标已满血' };

        if (player.handCards.length === 0) return { success: false, error: '没有手牌可弃置' };

        let card = null;
        if (additionalData.cardId) {
            card = player.handCards.find(c => c.id === additionalData.cardId);
        } else if (additionalData.cardIds && additionalData.cardIds.length > 0) {
            card = player.handCards.find(c => c.id === additionalData.cardIds[0]);
        }
        if (!card) {
            const result = await this.requestCard(player, 'qingnang_card', {
                reason: '发动【青囊】，请选择一张手牌弃置'
            });
            card = result.card;
        }

        this.gameEngine.log(`${player.name} 发动【青囊】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'qingnang',
            targets: [target.id],
            timestamp: Date.now()
        });

        if (card) {
            await this.gameEngine.discardCard(player, card, { reason: 'qingnang' });
            this.gameEngine.log(`${player.name} 弃置了${Utils.formatCard(card)}`, 'card');
        }

        target.hp = Math.min(target.hp + 1, target.maxHp);
        this.gameEngine.log(`${target.name}回复1点体力`, 'heal');
        this.gameEngine.emit('heal', { playerId: target.id, amount: 1, currentHp: target.hp });

        return { success: true, healed: 1, targetId: target.id, discardedCard: this.serializeCard(card) };
    }

    async executeKurou(player) {
        this.gameEngine.log(`${player.name} 发动【苦肉】，失去1点体力`, 'skill');

        const loseResult = await this.gameEngine.loseHpAsync(player, 1);

        if (loseResult.gameEnded) {
            return { success: true, dying: true, gameEnded: true };
        }

        if (player.hp <= 0 || player.isDead) {
            return { success: true, dying: true };
        }

        const handBefore = player.handCards.length;
        const drawnCards = player.drawCards(2, this.gameEngine.deck);
        this.gameEngine.log(`${player.name} 因【苦肉】摸2张牌${Utils.formatStateChange(player, { handBefore })}`, 'skill');
        this.gameEngine.emit('card_draw', {
            playerId: player.id,
            cards: drawnCards.map(c => c.toJSON ? c.toJSON() : c),
            cardCount: drawnCards.length
        });
        return { success: true, drawnCards: drawnCards.map(c => c.toJSON ? c.toJSON() : c) };
    }

    async executeGuose(player, targets, additionalData = {}) {
        if (targets.length !== 1) return { success: false, error: '需要选择一个目标' };
        const target = targets[0];

        const handCards = player.handCards || [];
        const equipCards = Object.values(player.equipments || {}).filter(e => e !== null);
        const allCards = [...handCards, ...equipCards];
        if (allCards.length === 0) return { success: false, error: '没有牌可使用' };

        let card = null;
        let fromEquip = false;
        if (additionalData.cardId) {
            card = player.handCards.find(c => c.id === additionalData.cardId);
            if (!card) {
                for (const equip of equipCards) {
                    if (equip.id === additionalData.cardId) {
                        card = equip;
                        fromEquip = true;
                        break;
                    }
                }
            }
        } else if (additionalData.cardIds && additionalData.cardIds.length > 0) {
            card = player.handCards.find(c => c.id === additionalData.cardIds[0]);
            if (!card) {
                for (const equip of equipCards) {
                    if (equip.id === additionalData.cardIds[0]) {
                        card = equip;
                        fromEquip = true;
                        break;
                    }
                }
            }
        }
        if (!card) {
            const handDiamondCards = player.handCards.filter(c => {
                const cardSuit = typeof c.suit === 'object' ? c.suit.name : c.suit;
                return cardSuit === 'diamond';
            });
            const equipDiamondCards = equipCards.filter(c => {
                const cardSuit = typeof c.suit === 'object' ? c.suit.name : c.suit;
                return cardSuit === 'diamond';
            });
            const diamondCards = [...handDiamondCards, ...equipDiamondCards];
            if (diamondCards.length > 0) {
                card = diamondCards[0];
                fromEquip = equipCards.includes(card);
            } else {
                card = allCards[0];
                fromEquip = equipCards.includes(card);
            }
        } else {
            fromEquip = equipCards.includes(card);
        }

        if (fromEquip) {
            await this.gameEngine.discardEquip(player, card, 'guose');
        } else {
            const handBefore = player.handCards.length;
            player.removeCard(card.id);
            if (player.handCards.length === 0) {
                await this.gameEngine.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: 1 });
            }
        }

        const originalCardInfo = { id: card.id, key: card.key, name: card.name, suit: card.suit, rank: card.rank };
        card.key = 'lebusishu';
        card.name = '乐不思蜀';
        card.isConvertedCard = true;
        card.convertedBy = 'guose';
        card.convertedCards = [originalCardInfo];
        card.originalKey = originalCardInfo.key;

        this.gameEngine.log(`${player.name} 发动【国色】，将【${originalCardInfo.name}】当作【乐不思蜀】对${target.name}使用`, 'skill');

        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'guose',
            targets: [target.id],
            timestamp: Date.now()
        });

        this.gameEngine.emit('cards_discarded', {
            playerId: player.id,
            cards: [this.serializeCard(card)],
            reason: 'guose',
            timestamp: Date.now()
        });

        if (!this.gameEngine.judgeCards.has(target.id)) {
            this.gameEngine.judgeCards.set(target.id, []);
        }
        const judgeList = this.gameEngine.judgeCards.get(target.id);
        if (!judgeList.some(c => c.key === 'lebusishu')) {
            judgeList.push(card);
        }
        if (!target.judgeCards.some(c => c.key === 'lebusishu')) {
            target.judgeCards.push(card);
        }

        this.gameEngine.log(`${target.name} 判定区被放置了【乐不思蜀】`, 'card');
        this.gameEngine.emit('card_placed', {
            targetId: target.id,
            card: this.serializeCard(card),
            area: 'judging',
            reason: 'guose',
            timestamp: Date.now()
        });

        return { success: true, targetId: target.id, convertedCard: this.serializeCard(card) };
    }

    async executeLianhuan(player, targets, additionalData = {}) {
        if (additionalData.actionType === 'recast') {
            let discardCard = null;
            if (additionalData.cardId) {
                discardCard = player.handCards.find(c => c.id === additionalData.cardId);
            }
            if (!discardCard) {
                return { success: false, error: '没有找到要重铸的牌' };
            }

            this.gameEngine.log(`${player.name} 发动【连环】重铸`, 'skill');

            const result = await this.gameEngine.recastCardAsync(player, discardCard);

            this.gameEngine.emit('skill_activated', {
                playerId: player.id,
                skillId: 'lianhuan',
                actionType: 'recast',
                discardedCard: this.serializeCard(discardCard),
                timestamp: Date.now()
            });

            return { success: true, actionType: 'recast' };
        }
        return { success: true, message: '连环：可将梅花牌当铁索连环使用', canConvert: true, convertTo: 'tiesuo' };
    }

    executeLongdan(player, targets) {
        return { success: true, message: '龙胆：可将杀当闪打出、闪当杀使用', canConvert: true, convertTo: 'sha_or_shan' };
    }

    executeQixi(player, targets) {
        return { success: true, message: '奇袭：可将黑色牌当过河拆桥使用', canConvert: true, convertTo: 'guohe' };
    }

    executeKeji(player) {
        return { success: true, passive: true, message: '克己被动生效' };
    }

    executeBiyue(player) {
        const card = this.gameEngine.deck.draw();
        if (card) {
            const handBefore = player.handCards.length;
            this.gameEngine.gainCardsAsync(player, card);
            this.gameEngine.log(`${player.name} 发动【闭月】摸一张牌${Utils.formatStateChange(player, { handBefore })}`, 'skill');
            this.gameEngine.emit('card_draw', {
                playerId: player.id,
                cards: [card.toJSON ? card.toJSON() : card],
                cardCount: 1
            });
            return { success: true, drawnCard: card.toJSON ? card.toJSON() : card };
        }
        return { success: false, error: '牌堆为空' };
    }

    executeLianying(player, targets, additionalData = {}) {
        const lostCount = additionalData.lostCount || 0;
        
        if (lostCount < 1 || player.handCards.length > 0) {
            return { success: true, triggered: false };
        }
        
        const card = this.gameEngine.deck.draw();
        if (card) {
            const handBefore = player.handCards.length;
            this.gameEngine.gainCardsAsync(player, card);
            this.gameEngine.log(`${player.name} 发动【连营】摸一张牌${Utils.formatStateChange(player, { handBefore })}`, 'skill');
            this.gameEngine.emit('card_draw', {
                playerId: player.id,
                cards: [card ? (card.toJSON ? card.toJSON() : card) : null],
                cardCount: 1,
                timestamp: Date.now()
            });
            this.gameEngine.emit('skill_activated', {
                playerId: player.id,
                skillId: 'lianying',
                targets: [],
                timestamp: Date.now()
            });
            return { 
                success: true, 
                triggered: true, 
                drawnCard: card ? (card.toJSON ? card.toJSON() : card) : null 
            };
        }
        return { success: false, error: '牌堆为空' };
    }

    executeJuece(player, targets) {
        return { success: true, message: '绝策：可对失去过牌的角色造成1点伤害' };
    }

    executeWeimu(player) {
        return { success: true, passive: true, message: '帷幕：不可成为黑色锦囊牌的目标' };
    }

    executeTiandu(player) {
        return { success: true, passive: true, message: '天妒：可获得判定牌' };
    }

    executeShuangxiong(player) {
        return { success: true, message: '双雄：可进行判定获得不同颜色牌' };
    }

    async executeLuanji(player, targets, additionalData = {}) {
        const cardIds = additionalData.cardIds || [];

        if (player.handCards.length < 2) {
            return { success: false, error: '手牌不足' };
        }

        let cards = [];
        const handBefore = player.handCards.length;
        if (cardIds.length >= 2) {
            cards = cardIds.map(id => player.handCards.find(c => c.id === id)).filter(c => c);
        }
        if (cards.length < 2) {
            cards = player.handCards.slice(0, 2);
        }

        for (const card of cards) {
            player.removeCard(card.id);
        }
        await this.gameEngine.discardCards(cards, player, 'use');

        if (player.handCards.length === 0) {
            await this.gameEngine.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: cards.length });
        }

        this.gameEngine.log(`${player.name} 发动【乱击】，将两张牌当作【万箭齐发】使用${Utils.formatStateChange(player, { handBefore })}`, 'skill');

        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'luanji',
            targets: [],
            luanjiCards: cards.map(c => this.serializeCard(c)),
            timestamp: Date.now()
        });

        this.gameEngine.emit('cards_discarded', {
            playerId: player.id,
            cards: cards.map(c => this.serializeCard(c)),
            reason: 'luanji',
            timestamp: Date.now()
        });

        const aoeResult = await this.gameEngine.executeAOE(player, [], 'wanjian', {
            key: 'wanjian',
            name: '万箭齐发',
            type: 'trick',
            suit: 'special',
            rank: 0,
            id: 'luanji_wanjian_' + Date.now(),
            isConvertedCard: true,
            convertedBy: 'luanji',
            convertedCards: cards.map(c => ({ id: c.id, key: c.key, name: c.name, suit: c.suit, rank: c.rank }))
        });

        return {
            success: true,
            discardedCards: cards.map(c => this.serializeCard(c)),
            aoeResult
        };
    }

    async executeFanjian(player, targets, additionalData = {}) {
        if (targets.length !== 1) return { success: false, error: '需要选择一个目标' };
        const target = targets[0];
        
        if (player.handCards.length === 0) {
            return { success: false, error: '没有手牌可以用来反间' };
        }

        this.gameEngine.log(`${player.name} 对${target.name}发动【反间】`, 'skill');

        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'fanjian',
            targets: [target.id],
            phase: 'start',
            timestamp: Date.now()
        });

        let suit = additionalData.suit;
        if (!suit) {
            const suitResult = await this.requestPlayerChoice(target, 'fanjian_suit', {
                aiChoice: () => ({ suit: ['spade', 'heart', 'club', 'diamond'][Math.floor(Math.random() * 4)] }),
                emitData: {
                    reason: '你被【反间】，请选择一种花色',
                    options: ['spade', 'heart', 'club', 'diamond'],
                    sourcePlayerId: player.id
                },
                parseResponse: (resp) => {
                    const respSuit = resp.extraData?.suit || resp.suit;
                    if (respSuit && ['spade', 'heart', 'club', 'diamond'].includes(respSuit)) {
                        return { suit: respSuit };
                    }
                    return { fallback: true };
                }
            });
            suit = suitResult.suit;
        }

        this.gameEngine.log(`${target.name} 选择了花色${suit}`, 'skill');

        this.gameEngine.emit('fanjian_suit_selected', {
            playerId: player.id,
            targetId: target.id,
            suit: suit,
            timestamp: Date.now()
        });

        let cardToGive = null;
        if (additionalData.cardId) {
            cardToGive = player.handCards.find(c => c.id === additionalData.cardId);
        } else if (additionalData.cardIds && additionalData.cardIds.length > 0) {
            cardToGive = player.handCards.find(c => c.id === additionalData.cardIds[0]);
        }
        if (!cardToGive) {
            const cardResult = await this.requestPlayerChoice(target, 'fanjian_card', {
                aiChoice: () => ({ card: player.handCards[Math.floor(Math.random() * player.handCards.length)] }),
                emitData: {
                    reason: `你被【反间】，请选择获取${player.name}的哪张手牌`,
                    sourcePlayerId: player.id,
                    sourceHandCardCount: player.handCards.length
                },
                parseResponse: (resp) => {
                    const cardId = resp.extraData?.cardId || resp.cardId;
                    const cardIndex = resp.extraData?.cardIndex !== undefined ? resp.extraData.cardIndex : resp.cardIndex;
                    if (cardId) {
                        const c = player.handCards.find(cc => cc.id === cardId);
                        if (c) return { card: c };
                    } else if (cardIndex !== undefined && cardIndex >= 0 && cardIndex < player.handCards.length) {
                        return { card: player.handCards[cardIndex] };
                    }
                    return { fallback: true };
                }
            });
            cardToGive = cardResult.card;
        }

        this.gameEngine.emit('fanjian_card_reveal', {
            playerId: player.id,
            targetId: target.id,
            card: this.serializeCard(cardToGive),
            suit: suit,
            timestamp: Date.now()
        });
        
        const handBefore = target.handCards.length;
        await this.gameEngine.giveCardFromHand(player, cardToGive, target, { reason: 'fanjian' });

        this.gameEngine.log(`${target.name} 获得并展示了【${cardToGive.name}】${Utils.formatStateChange(target, { handBefore })}`, 'card');
        
        const cardSuit = typeof cardToGive.suit === 'object' ? cardToGive.suit.name : cardToGive.suit;
        let damaged = false;
        
        if (cardSuit !== suit) {
            await this.gameEngine.dealDamageAsync(target, player, 1, 'normal');
            this.gameEngine.log(`【${cardToGive.name}】的花色${cardSuit}与${suit}不同，${target.name}受到1点伤害`, 'damage');
            damaged = true;
        } else {
            this.gameEngine.log(`【${cardToGive.name}】的花色${cardSuit}与${suit}相同，无事发生`, 'system');
        }

        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'fanjian',
            targets: [target.id],
            phase: 'end',
            suit: suit,
            cardSuit: cardSuit,
            givenCard: this.serializeCard(cardToGive),
            damaged: damaged,
            timestamp: Date.now()
        });
        
        return {
            success: true,
            givenCard: this.serializeCard(cardToGive),
            targetId: target.id,
            suit: suit,
            cardSuit: cardSuit,
            damaged: damaged
        };
    }

    async executeLijian(player, targets, additionalData = {}) {
        if (targets.length < 2) return { success: false, error: '需要选择两名男性角色' };
        
        const [target1, target2] = targets;

        if (target1.gender === 'female' || target2.gender === 'female') {
            return { success: false, error: '离间只能选择男性角色' };
        }
        
        if (player.handCards.length === 0) {
            return { success: false, error: '没有手牌可以弃置' };
        }
        
        let discardCard = null;
        if (additionalData.cardId) {
            discardCard = player.handCards.find(c => c.id === additionalData.cardId);
        } else if (additionalData.cardIds && additionalData.cardIds.length > 0) {
            discardCard = player.handCards.find(c => c.id === additionalData.cardIds[0]);
        }
        if (!discardCard && additionalData.discardCard) {
            discardCard = additionalData.discardCard;
        }
        if (!discardCard) {
            const result = await this.requestCard(player, 'lijian_card', {
                reason: '发动【离间】，请选择一张手牌弃置'
            });
            discardCard = result.card;
        }

        const handBefore = player.handCards.length;
        
        this.gameEngine.log(`${player.name} 发动【离间】，弃置【${discardCard.name}】，让${target1.name}对${target2.name}发起决斗`, 'skill');
        
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'lijian',
            targets: [target1.id, target2.id],
            discardedCard: this.serializeCard(discardCard),
            timestamp: Date.now()
        });
        
        await this.gameEngine.discardCard(player, discardCard, { reason: 'lijian' });

        const juedouResult = this.gameEngine.executeJuedou(target1, target2, { key: 'juedou', name: '决斗', type: 'trick', suit: 'special', rank: 0, id: 'lijian_juedou' });
        
        return {
            success: true,
            targetIds: targets.map(t => t.id),
            discardedCard: this.serializeCard(discardCard),
            juedouResult
        };
    }

    async executeHuangtian(player, targets, additionalData = {}) {
        if (targets.length !== 1) return { success: false, error: '需要选择一个目标' };
        const zhangjiaoPlayer = targets[0];

        if (player.handCards.length === 0) return { success: false, error: '没有手牌可交出' };

        let card = null;
        if (additionalData.cardId) {
            card = player.handCards.find(c => c.id === additionalData.cardId);
        } else if (additionalData.cardIds && additionalData.cardIds.length > 0) {
            card = player.handCards.find(c => c.id === additionalData.cardIds[0]);
        }
        if (!card) {
            // 黄天（张角主公技）：其他群势力角色可交给主公一张【闪】或【闪电】
            const validCards = player.handCards.filter(c => {
                return c.key === 'shan' || c.key === 'shandian';
            });
            card = validCards.length > 0 ? validCards[0] : player.handCards[0];
        }

        const handBefore = player.handCards.length;
        await this.gameEngine.giveCardFromHand(player, card, zhangjiaoPlayer, { reason: 'huangtian' });

        this.gameEngine.log(`${player.name} 发动【黄天】，将${Utils.formatCard(card)}交给${zhangjiaoPlayer.name}${Utils.formatStateChange(player, { handBefore })}`, 'skill');

        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'huangtian',
            targets: [zhangjiaoPlayer.id],
            timestamp: Date.now()
        });

        return { success: true, transferredCard: this.serializeCard(card), targetId: zhangjiaoPlayer.id };
    }

    async executeJijiang(player, targets, additionalData = {}) {
        const shuPlayers = this.gameEngine.players.filter(p =>
            !p.isDead &&
            p.id !== player.id &&
            p.faction === 'shu'
        );

        if (shuPlayers.length === 0) {
            return { success: false, error: '没有蜀势力角色可以响应激将' };
        }

        if (!targets || targets.length === 0) {
            return { success: false, error: '激将需要指定目标' };
        }
        const target = targets[0];
        if (target.isDead) {
            return { success: false, error: '激将目标已死亡' };
        }

        this.gameEngine.log(`${player.name} 发动【激将】，请求蜀国角色出杀`, 'skill', { playerId: player.id, skill: 'jijiang' });
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jijiang',
            message: '激将：请求蜀国角色出杀',
            targets: [target.id],
            availableHelpers: shuPlayers.map(p => ({ id: p.id, name: p.name })),
            timestamp: Date.now()
        });

        // 依次询问蜀势力角色是否打出一张【杀】
        const shaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
        let jijiangSuccess = false;
        let responseCard = null;
        let responder = null;

        for (const helper of shuPlayers) {
            // 快速跳过：连一张【杀】或可转换的牌都没有
            const hasUsable = (helper.handCards || []).some(c => shaKeys.includes(c.key));
            const longdanSkill = (helper.hasSkill && helper.hasSkill('龙胆'));
            const wushengSkill = (helper.hasSkill && helper.hasSkill('武圣'));
            const hasShan = longdanSkill && (helper.handCards || []).some(c => c.key === 'shan');
            const hasRed = wushengSkill && (helper.handCards || []).some(c => c.color === 'red' || c.suit === 'heart' || c.suit === 'diamond');
            if (!hasUsable && !hasShan && !hasRed) {
                continue;
            }

            let playSha = false;
            let shaCardId = null;
            let convertedBy = null;

            if (helper.isAI) {
                const aiResp = this.gameEngine.getAIResponse(helper, 'sha');
                if (aiResp && aiResp.response === 'sha' && aiResp.cardId) {
                    playSha = true;
                    shaCardId = aiResp.cardId;
                    convertedBy = aiResp.convertedBy || null;
                }
            } else {
                this.gameEngine.emit('response_required', {
                    playerId: helper.id,
                    responseType: 'jijiang_sha',
                    reason: `${player.name} 发动主公技【激将】，是否帮忙打出【杀】？`,
                    lordId: player.id,
                    targetId: target.id,
                    timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
                    gameState: this.gameEngine.getGameState(helper.id)
                });

                const resp = await this.gameEngine.waitForResponse(helper.id, 'jijiang_sha', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
                if (resp.response === 'sha' || resp.response === 'use' || resp.response === 'jijiang_sha') {
                    // 优先 cardId，回退到任意 sha
                    let shaCard = resp.cardId ? helper.handCards.find(c => c.id === resp.cardId) : null;
                    if (!shaCard) shaCard = helper.handCards.find(c => shaKeys.includes(c.key));
                    // 龙胆：把闪当杀
                    if (!shaCard && longdanSkill) {
                        const shanCard = helper.handCards.find(c => c.key === 'shan');
                        if (shanCard) {
                            shaCard = shanCard;
                            convertedBy = 'longdan';
                        }
                    }
                    // 武圣：把红色牌当杀
                    if (!shaCard && wushengSkill) {
                        const redCard = helper.handCards.find(c => c.color === 'red' || c.suit === 'heart' || c.suit === 'diamond');
                        if (redCard) {
                            shaCard = redCard;
                            convertedBy = 'wusheng';
                        }
                    }
                    if (shaCard) {
                        playSha = true;
                        shaCardId = shaCard.id;
                    }
                }
            }

            if (playSha && shaCardId) {
                const shaCard = helper.handCards.find(c => c.id === shaCardId);
                if (!shaCard) continue;

                this.gameEngine.checkAndRevealForSkill(helper, '激将');
                // 从 helper 手牌中弃置此杀（视为打出）
                await this.gameEngine.playCardFromHand(helper, shaCard, { reason: 'play' });

                if (convertedBy === 'longdan') {
                    this.gameEngine.log(`${this.gameEngine.getPlayerLogName(helper)} 发动【龙胆】将【${shaCard.name}】当【杀】响应【激将】`, 'skill');
                } else if (convertedBy === 'wusheng') {
                    this.gameEngine.log(`${this.gameEngine.getPlayerLogName(helper)} 发动【武圣】将【${shaCard.name}】当【杀】响应【激将】`, 'skill');
                } else {
                    this.gameEngine.log(`${this.gameEngine.getPlayerLogName(helper)} 响应【激将】打出【杀】`, 'skill', { playerId: helper.id, skill: 'jijiang' });
                }

                responseCard = shaCard;
                responder = helper;
                jijiangSuccess = true;
                break;
            }
        }

        if (!jijiangSuccess) {
            this.gameEngine.log(`没有蜀势力角色响应【激将】`, 'skill', { playerId: player.id, skill: 'jijiang' });
            return {
                success: true,
                triggered: true,
                needSha: false,
                successFlag: false,
                availableHelpers: shuPlayers.map(p => ({ id: p.id, name: p.name })),
                message: '激将：没有蜀势力角色出杀'
            };
        }

        // 视为由刘备使用此杀对目标攻击
        this.gameEngine.log(`${this.gameEngine.getPlayerLogName(player)} 通过【激将】对 ${this.gameEngine.getPlayerLogName(target)} 使用【杀】`, 'battle');

        // 增加刘备的杀使用计数（视为由他使用）
        const currentShaCount = this.gameEngine.shaCount.get(player.id) || 0;
        this.gameEngine.shaCount.set(player.id, currentShaCount + 1);

        // 调用 executeSha 触发后续闪避/伤害流程
        try {
            const shaResult = await this.gameEngine.executeSha(player, target, {
                card: responseCard,
                skipShaCount: true,           // 已在上方手动增加，避免重复计数
                jijiangPlayed: true,          // 标记为激将触发的杀
                jijiangHelperId: responder.id // 标记响应者（用于日志/UI）
            }, responseCard);

            return {
                success: true,
                triggered: true,
                needSha: false,
                successFlag: true,
                helperId: responder.id,
                targetId: target.id,
                shaResult,
                message: `激将成功：${responder.name} 提供了杀`
            };
        } catch (err) {
            console.error('[SkillExecutor] executeJijiang executeSha error:', err);
            return {
                success: false,
                error: `激将执行杀失败：${err.message}`
            };
        }
    }

    async executeJiushi(player) {
        if (player.flipped) {
            return { success: false, error: '武将牌已翻面，无法发动酒诗' };
        }

        if (this.gameEngine.jiuUsedPlayers.get(player.id)) {
            return { success: false, error: '本回合已经使用过酒' };
        }

        player.flipped = true;
        this.gameEngine.jiuUsedPlayers.set(player.id, true);
        this.gameEngine.log(`${player.name} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】`, 'skill');
        this.gameEngine.emit('player_flip', { playerId: player.id, flipped: true });
        await this.gameEngine.triggerTiming('afterFlipOrChain', { affectedPlayerId: player.id });
        return { success: true, usedAsJiu: true };
    }

    serializeCard(card) {
        if (!card) return null;
        return {
            id: card.id || card._id,
            key: card.key,
            suit: typeof card.suit === 'object' ? card.suit.name : card.suit,
            rank: card.rank,
            name: card.name || card.key
        };
    }

    async executeBeige(player, targets, additionalData = {}) {
        const target = targets[0];
        const damage = additionalData.damage || 1;
        const source = additionalData.source;

        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        const handCards = player.handCards || [];
        const equipCards = player.equipments ? Object.values(player.equipments).filter(e => e !== null) : [];
        const allCards = [...handCards, ...equipCards];

        if (allCards.length === 0) {
            return { success: false, error: '没有牌可以弃置' };
        }

        let discardCard = null;
        let isEquipCard = false;
        if (additionalData.cardId) {
            discardCard = handCards.find(c => c.id === additionalData.cardId);
            if (!discardCard) {
                for (const slot of ['weapon', 'armor', 'horseMinus', 'horsePlus']) {
                    const equip = player.equipments[slot];
                    if (equip && equip.id === additionalData.cardId) {
                        discardCard = equip;
                        isEquipCard = true;
                        break;
                    }
                }
            }
        }
        if (!discardCard) {
            const pickResult = await this.requestPlayerChoice(player, 'beige_card', {
                aiChoice: () => {
                    if (handCards.length > 0) return { card: handCards[Math.floor(Math.random() * handCards.length)], isEquip: false };
                    const equip = equipCards[Math.floor(Math.random() * equipCards.length)];
                    return { card: equip, isEquip: true };
                },
                emitData: {
                    reason: '发动【悲歌】，请选择一张手牌或装备弃置',
                    availableCardIds: [...handCards.map(c => c.id), ...equipCards.map(c => c.id)]
                },
                parseResponse: (resp) => {
                    if (resp.cardId) {
                        let c = handCards.find(cc => cc.id === resp.cardId);
                        if (c) return { card: c, isEquip: false };
                        const equip = equipCards.find(e => e.id === resp.cardId);
                        if (equip) return { card: equip, isEquip: true };
                    }
                    return { fallback: true };
                }
            });
            discardCard = pickResult.card;
            isEquipCard = pickResult.isEquip;
        }

        this.gameEngine.log(`${player.name} 发动【悲歌】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'beige',
            targets: [target.id],
            timestamp: Date.now()
        });

        if (discardCard) {
            await this.gameEngine.discardCard(player, discardCard, { reason: 'beige', from: isEquipCard ? 'equip' : 'hand' });
            this.gameEngine.log(`${player.name} 弃置了【${discardCard.name}】`, 'card');
        }

        const beigeJudgeCard = { name: '悲歌', key: 'beige', toJSON() { return { name: '悲歌', key: 'beige' }; } };
        const judgeCard = await this.gameEngine.performJudge(target, beigeJudgeCard);
        if (!judgeCard) {
            return { success: false, error: '牌堆为空' };
        }

        const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
        let effect = null;

        if (suitName === 'spade') {
            if (source) {
                source.flipped = !source.flipped;
                this.gameEngine.emit('player_flip', { playerId: source.id, flipped: source.flipped });
                await this.gameEngine.triggerTiming('afterFlipOrChain', { affectedPlayerId: source.id });
                this.gameEngine.log(`${source.name} 翻面`, 'system');
            }
            effect = 'flip';
        } else if (suitName === 'heart') {
            if (target.hp < target.maxHp) {
                target.hp = Math.min(target.maxHp, target.hp + 1);
                this.gameEngine.emit('heal', { playerId: target.id, amount: 1, currentHp: target.hp, timestamp: Date.now() });
                this.gameEngine.log(`${target.name} 回复1点体力`, 'heal');
            }
            effect = 'heal';
        } else if (suitName === 'diamond') {
            const handBefore = target.handCards.length;
            const drawnCards = [];
            for (let i = 0; i < 2; i++) {
                const card = this.gameEngine.deck.draw();
                if (card) {
                    drawnCards.push(card);
                    this.gameEngine.gainCardsAsync(target, card);
                }
            }
            this.gameEngine.emit('card_draw', {
                playerId: target.id,
                cards: drawnCards.map(c => this.serializeCard(c)),
                cardCount: drawnCards.length,
                timestamp: Date.now()
            });
            this.gameEngine.log(`${target.name} 摸了2张牌${Utils.formatStateChange(target, { handBefore })}`, 'card');
            effect = 'draw';
        } else if (suitName === 'club') {
            if (source && !source.isDead) {
                const getSourceCards = () => {
                    const hand = source.handCards || [];
                    const equip = source.equipments ? Object.values(source.equipments).filter(e => e !== null) : [];
                    return [...hand, ...equip];
                };
                const allCards = getSourceCards();
                const maxDiscard = Math.min(2, allCards.length);
                if (maxDiscard > 0) {
                    const pickResult2 = await this.requestPlayerChoice(source, 'beige_club_discard', {
                        aiChoice: () => ({ cards: getSourceCards().slice(0, maxDiscard) }),
                        emitData: {
                            reason: `【悲歌】判定为梅花，请选择${maxDiscard}张牌弃置（手牌/装备）`,
                            availableCardIds: allCards.map(c => c.id),
                            maxDiscard: maxDiscard
                        },
                        parseResponse: (resp) => {
                            if (resp.extraData && resp.extraData.cardIds && resp.extraData.cardIds.length > 0) {
                                const cards = resp.extraData.cardIds.slice(0, maxDiscard).map(cid => {
                                    let c = (source.handCards || []).find(cc => cc.id === cid);
                                    if (!c && source.equipments) {
                                        const slot = ['weapon', 'armor', 'horseMinus', 'horsePlus'].find(s => source.equipments[s]?.id === cid);
                                        if (slot) return source.equipments[slot];
                                    }
                                    return c;
                                }).filter(c => c);
                                if (cards.length > 0) return { cards };
                            }
                            return { fallback: true };
                        }
                    });
                    for (const c of pickResult2.cards.slice(0, maxDiscard)) {
                        await this.gameEngine.discardCard(source, c, { reason: 'beige' });
                    }
                    this.gameEngine.log(`${source.name} 弃置了${Math.min(pickResult2.cards.length, maxDiscard)}张牌`, 'card');
                }
            }
            effect = 'discard';
        }

        return {
            success: true,
            triggered: true,
            judgeCard: this.serializeCard(judgeCard),
            suit: suitName,
            effect
        };
    }

    async executeDuanchang(player, targets, additionalData = {}) {
        const killer = additionalData.killer || targets[0];
        if (!killer || killer.isDead) {
            return { success: false, error: '没有击杀者' };
        }

        this.gameEngine.log(`${player.name} 发动【断肠】，${killer.name}失去所有武将技能`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'duanchang',
            targets: [killer.id],
            timestamp: Date.now()
        });

        killer.skills = [];
        killer.lostAllSkills = true;

        return {
            success: true,
            triggered: true,
            killerId: killer.id
        };
    }

    async executeHangshang(player, targets, additionalData = {}) {
        const deadPlayer = additionalData.deadPlayer;
        if (!deadPlayer) {
            return { success: false, error: '无效的死亡角色' };
        }

        this.gameEngine.log(`${player.name} 发动【行殇】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'hangshang',
            targets: [deadPlayer.id],
            timestamp: Date.now()
        });

        const gainedCards = [];
        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        const equipCards = equipSlots.map(slot => deadPlayer.equipments?.[slot]).filter(c => c);
        const allCards = [
            ...(deadPlayer.handCards || []),
            ...equipCards,
            ...(deadPlayer.judgeCards || [])
        ];

        const handBefore = player.handCards.length;
        for (const card of allCards) {
            if (deadPlayer.handCards?.includes(card)) {
                deadPlayer.handCards.splice(deadPlayer.handCards.indexOf(card), 1);
            }
            const slot = equipSlots.find(s => deadPlayer.equipments?.[s] === card);
            if (slot) {
                deadPlayer.equipments[slot] = null;
            }
            if (deadPlayer.judgeCards?.includes(card)) {
                deadPlayer.judgeCards.splice(deadPlayer.judgeCards.indexOf(card), 1);
            }
            this.gameEngine.gainCardsAsync(player, card);
            gainedCards.push(card);
        }

        if (gainedCards.length > 0) {
            this.gameEngine.emit('card_transfer', {
                fromId: deadPlayer.id,
                toId: player.id,
                cards: gainedCards.map(c => this.serializeCard(c)),
                timestamp: Date.now()
            });
        }

        this.gameEngine.log(`${player.name} 获得了${gainedCards.length}张牌${Utils.formatStateChange(player, { handBefore })}`, 'card');

        return {
            success: true,
            triggered: true,
            gainedCards: gainedCards.map(c => this.serializeCard(c)),
            count: gainedCards.length
        };
    }

    async executeSongwei(player, targets, additionalData = {}) {
        if (player.role !== 'lord') {
            return { success: false, error: '不是主公' };
        }

        const judgePlayer = additionalData.judgePlayer || targets[0];
        const judgeCard = additionalData.judgeCard;

        if (!judgePlayer || judgePlayer.isDead || judgePlayer.faction !== 'wei') {
            return { success: false, error: '无效的魏势力角色' };
        }

        const suitName = judgeCard?.suit?.name || judgeCard?.suit;
        if (suitName !== 'spade' && suitName !== 'club') {
            return { success: false, error: '判定牌不是黑色' };
        }

        this.gameEngine.log(`${player.name} 的主公技【颂威】触发！`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'songwei',
            targets: [judgePlayer.id],
            timestamp: Date.now()
        });

        const drawnCards = [];
        const handBefore = player.handCards.length;
        for (let i = 0; i < 1; i++) {
            const card = this.gameEngine.deck.draw();
            if (card) {
                drawnCards.push(card);
                player.handCards.push(card);
            }
        }
        this.gameEngine.emit('card_draw', {
            playerId: player.id,
            cards: drawnCards.map(c => this.serializeCard(c)),
            cardCount: drawnCards.length,
            timestamp: Date.now()
        });
        this.gameEngine.log(`${player.name} 摸了一张牌${Utils.formatStateChange(player, { handBefore })}`, 'card');

        return {
            success: true,
            triggered: true,
            drawCount: 1,
            drawnCards: drawnCards.map(c => this.serializeCard(c))
        };
    }

    async executeLuoying(player, targets, additionalData = {}) {
        const card = additionalData.card;
        const sourcePlayer = additionalData.sourcePlayer;

        if (!card) {
            return { success: false, error: '没有可获得的牌' };
        }

        const suitName = card.suit?.name || card.suit;
        if (suitName !== 'club') {
            return { success: false, error: '不是梅花牌' };
        }

        const delayCardKeys = ['lebusishu', 'bingliang', 'shandian'];
        if (delayCardKeys.includes(card.key)) {
            return { success: false, error: '延时锦囊不能触发落英' };
        }

        this.gameEngine.log(`${player.name} 发动【落英】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'luoying',
            targets: sourcePlayer ? [sourcePlayer.id] : [],
            timestamp: Date.now()
        });

        const handBefore = player.handCards.length;
        player.handCards.push(card);
        this.gameEngine.emit('card_transfer', {
            fromId: sourcePlayer?.id || 'deck',
            toId: player.id,
            cards: [this.serializeCard(card)],
            timestamp: Date.now()
        });
        this.gameEngine.log(`${player.name} 获得了${Utils.formatCard(card)}${Utils.formatStateChange(player, { handBefore })}`, 'card');

        return {
            success: true,
            triggered: true,
            card: this.serializeCard(card)
        };
    }

    async executeTianyi(player, targets, additionalData = {}) {
        const target = targets[0];
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        if (player.handCards.length === 0) {
            return { success: false, error: '没有手牌无法发动天义' };
        }

        if (target.handCards.length === 0) {
            return { success: false, error: '目标没有手牌无法拼点' };
        }

        const turnCountWhenUsed = this.gameEngine.turnCount;
        const playerIdWhenUsed = player.id;

        this.gameEngine.log(`${player.name} 发动【天义】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'tianyi',
            targets: [target.id],
            timestamp: Date.now()
        });

        const pindianResult = await this.gameEngine.executePindian(player, target, {
            skillName: '天义',
            initiatorPrompt: `【${target.name}】对你发起【天义】拼点，请选择一张手牌`,
            targetPrompt: `【${player.name}】对你发起【天义】拼点，请选择一张手牌`
        });

        if (!pindianResult.success) {
            return pindianResult;
        }

        const currentPlayer = this.gameEngine.getCurrentPlayer();
        if (currentPlayer.id !== playerIdWhenUsed || this.gameEngine.turnCount !== turnCountWhenUsed || this.gameEngine.phase !== 'play') {
            this.gameEngine.log(`${player.name} 天义拼点${pindianResult.winner === player ? '胜利' : '失败'}，但回合已变更，效果失效`, 'skill');
            return {
                success: true,
                triggered: true,
                expired: true,
                expiredReason: '回合已变更，天义效果失效'
            };
        }

        if (pindianResult.winner === player) {
            this.gameEngine.log(`${player.name} 天义拼点胜利！本回合使用【杀】可额外选择一个目标、无视距离、无视防具`, 'skill');
            player.tianyiActive = true;
            player.tianyiWon = true;
            this.gameEngine.emit('tianyi_win', {
                playerId: player.id,
                targetId: target.id,
                timestamp: Date.now()
            });
        } else {
            this.gameEngine.log(`${player.name} 天义拼点失败！本回合不能使用【杀】`, 'skill');
            player.shaDisabled = true;
            this.gameEngine.emit('tianyi_lose', {
                playerId: player.id,
                targetId: target.id,
                timestamp: Date.now()
            });
        }

        return {
            success: true,
            triggered: true,
            pindianResult: {
                winnerId: pindianResult.winner ? pindianResult.winner.id : null,
                initiatorRank: pindianResult.initiatorRank,
                targetRank: pindianResult.targetRank,
                isTie: pindianResult.isTie
            },
            tianyiWon: pindianResult.winner === player
        };
    }

    async executeXiaoji(player, targets, additionalData = {}) {
        this.gameEngine.log(`${player.name} 发动【枭姬】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'xiaoji',
            targets: [],
            timestamp: Date.now()
        });

        const drawnCards = [];
        const handBefore = player.handCards.length;
        for (let i = 0; i < 2; i++) {
            const card = this.gameEngine.deck.draw();
            if (card) {
                drawnCards.push(card);
                player.handCards.push(card);
            }
        }
        this.gameEngine.emit('card_draw', {
            playerId: player.id,
            cards: drawnCards.map(c => this.serializeCard(c)),
            cardCount: drawnCards.length,
            timestamp: Date.now()
        });
        this.gameEngine.log(`${player.name} 摸了2张牌${Utils.formatStateChange(player, { handBefore })}`, 'card');

        return {
            success: true,
            triggered: true,
            drawCount: 2,
            drawnCards: drawnCards.map(c => this.serializeCard(c))
        };
    }

    async executeJieyin(player, targets, additionalData = {}) {
        const target = targets[0];
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        if (player.handCards.length < 2) {
            return { success: false, error: '手牌不足' };
        }

        this.gameEngine.log(`${player.name} 发动【结姻】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jieyin',
            targets: [target.id],
            timestamp: Date.now()
        });

        const discarded = [];
        if (additionalData.cardIds && additionalData.cardIds.length >= 2) {
            for (const cardId of additionalData.cardIds.slice(0, 2)) {
                const card = player.handCards.find(c => c.id === cardId);
                if (card) discarded.push(card);
            }
        }
        if (discarded.length < 2 && !player.isAI) {
            const result = await this.requestPlayerChoice(player, 'jieyin_card', {
                aiChoice: null,
                emitData: {
                    reason: '发动【结姻】，请选择两张手牌弃置',
                    handCardIds: player.handCards.map(c => c.id),
                    selectCount: 2
                },
                parseResponse: (resp) => {
                    if (resp.cardIds && resp.cardIds.length >= 2) {
                        const cards = resp.cardIds.slice(0, 2)
                            .map(cid => player.handCards.find(c => c.id === cid))
                            .filter(c => c);
                        if (cards.length >= 2) return { cards };
                    }
                    return { fallback: true };
                }
            });
            if (result && result.cards) {
                discarded.length = 0;
                discarded.push(...result.cards);
            }
        }
        if (discarded.length < 2) {
            const randomPick = () => {
                const idx = Math.floor(Math.random() * player.handCards.length);
                return player.handCards[idx];
            };
            while (discarded.length < 2 && player.handCards.length > 0) {
                const card = randomPick();
                if (!discarded.find(c => c.id === card.id)) discarded.push(card);
            }
        }

        const handBefore = player.handCards.length;
        for (const c of discarded) {
            await this.gameEngine.discardCard(player, c, { reason: 'jieyin' });
        }
        this.gameEngine.log(`${player.name} 弃置了【${discarded.map(c => c.name).join('、')}】${Utils.formatStateChange(player, { handBefore })}`, 'card');

        let healed = 0;
        if (player.hp < player.maxHp) {
            player.hp = Math.min(player.maxHp, player.hp + 1);
            this.gameEngine.emit('heal', { playerId: player.id, amount: 1, timestamp: Date.now() });
            healed++;
        }
        if (target.hp < target.maxHp) {
            target.hp = Math.min(target.maxHp, target.hp + 1);
            this.gameEngine.emit('heal', { playerId: target.id, amount: 1, timestamp: Date.now() });
            healed++;
        }

        if (healed > 0) {
            this.gameEngine.log(`${healed > 1 ? '双方' : '目标'}回复了${healed > 1 ? '各' : ''}1点体力`, 'heal');
        }

        return {
            success: true,
            triggered: true,
            discardedCards: discarded.map(c => this.serializeCard(c)),
            healed: healed
        };
    }

    async executeJingce(player, targets, additionalData = {}) {
        const cardsUsed = player.cardsUsedThisTurn || 0;

        if (cardsUsed < player.hp) {
            return { success: false, error: '使用的牌数不足' };
        }

        this.gameEngine.log(`${player.name} 发动【精策】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jingce',
            targets: [],
            timestamp: Date.now()
        });

        const drawnCards = [];
        const handBefore = player.handCards.length;
        for (let i = 0; i < 2; i++) {
            const card = this.gameEngine.deck.draw();
            if (card) {
                drawnCards.push(card);
                player.handCards.push(card);
            }
        }
        this.gameEngine.emit('card_draw', {
            playerId: player.id,
            cards: drawnCards.map(c => this.serializeCard(c)),
            cardCount: drawnCards.length,
            timestamp: Date.now()
        });
        this.gameEngine.log(`${player.name} 摸了2张牌${Utils.formatStateChange(player, { handBefore })}`, 'card');

        return {
            success: true,
            triggered: true,
            drawCount: 2,
            drawnCards: drawnCards.map(c => this.serializeCard(c))
        };
    }

    async executeDingpin(player, targets, additionalData = {}) {
        const target = targets[0];

        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        if (player.handCards.length < 1) {
            return { success: false, error: '没有手牌可弃置' };
        }

        let card = null;
        if (additionalData.cardId) {
            card = player.handCards.find(c => c.id === additionalData.cardId);
        } else if (additionalData.cardIds && additionalData.cardIds.length > 0) {
            card = player.handCards.find(c => c.id === additionalData.cardIds[0]);
        }
        if (!card && additionalData.card) {
            const cardIndex = player.handCards.indexOf(additionalData.card);
            if (cardIndex > -1) card = additionalData.card;
        }
        if (!card) {
            card = player.handCards[0];
        }

        this.gameEngine.log(`${player.name} 发动【定品】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'dingpin',
            targets: [target.id],
            timestamp: Date.now()
        });

        const handBefore = player.handCards.length;
        const cardIndex = player.handCards.indexOf(card);
        if (cardIndex > -1) {
            await this.gameEngine.discardCard(player, card, { reason: 'dingpin' });
        }
        this.gameEngine.log(`${player.name} 弃置了【${card?.name || '牌'}】${Utils.formatStateChange(player, { handBefore })}`, 'card');

        const dingpinJudgeCard = { name: '定品', key: 'dingpin', toJSON() { return { name: '定品', key: 'dingpin' }; } };
        const judgeCard = await this.gameEngine.performJudge(target, dingpinJudgeCard);
        if (!judgeCard) {
            return { success: false, error: '牌堆为空' };
        }
        this.gameEngine.log(`${target.name} 的判定牌为【${judgeCard?.name || '?'}】`, 'card');

        const suitName = judgeCard?.suit?.name || judgeCard?.suit;
        const isBlack = suitName === 'spade' || suitName === 'club';

        let result = null;
        if (isBlack) {
            const lostHp = target.maxHp - target.hp;
            const drawnCards = [];
            const handBefore = target.handCards.length;
            for (let i = 0; i < lostHp; i++) {
                const c = this.gameEngine.deck.draw();
                if (c) {
                    drawnCards.push(c);
                    target.handCards.push(c);
                }
            }
            this.gameEngine.emit('card_draw', {
                playerId: target.id,
                cards: drawnCards.map(c => this.serializeCard(c)),
                cardCount: drawnCards.length,
                timestamp: Date.now()
            });
            this.gameEngine.log(`${target.name} 摸了${lostHp}张牌${Utils.formatStateChange(target, { handBefore })}`, 'card');

            if (!player.dingpinUsedOnTargets) {
                player.dingpinUsedOnTargets = [];
            }
            player.dingpinUsedOnTargets.push(target.id);

            result = { type: 'black', drawCount: lostHp, drawnCards: drawnCards.map(c => this.serializeCard(c)) };
        } else {
            player.flipped = !player.flipped;
            this.gameEngine.emit('player_flip', { playerId: player.id, flipped: player.flipped });
            await this.gameEngine.triggerTiming('afterFlipOrChain', { affectedPlayerId: player.id });
            this.gameEngine.log(`${player.name} 的武将牌翻面`, 'system');
            result = { type: 'red', flipped: player.flipped };
        }

        return {
            success: true,
            triggered: true,
            judgeCard: this.serializeCard(judgeCard),
            suit: suitName,
            ...result
        };
    }

    async executeFaen(player, targets, additionalData = {}) {
        const target = targets[0];
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【法恩】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'faen',
            targets: [target.id],
            timestamp: Date.now()
        });

        const drawnCards = [];
        const handBefore = target.handCards.length;
        const card = this.gameEngine.deck.draw();
        if (card) {
            drawnCards.push(card);
            target.handCards.push(card);
        }
        this.gameEngine.emit('card_draw', {
            playerId: target.id,
            cards: drawnCards.map(c => this.serializeCard(c)),
            cardCount: drawnCards.length,
            timestamp: Date.now()
        });
        this.gameEngine.log(`${target.name} 摸了一张牌${Utils.formatStateChange(target, { handBefore })}`, 'card');

        return {
            success: true,
            triggered: true,
            drawCount: 1,
            drawnCards: drawnCards.map(c => this.serializeCard(c))
        };
    }

    async executeWansha(player, targets, additionalData = {}) {
        const currentPlayer = this.gameEngine.players[this.gameEngine.currentPlayerIndex];
        if (currentPlayer !== player) {
            return { success: false, error: '不是当前回合角色' };
        }

        return {
            success: true,
            passive: true,
            wanshaActive: true,
            message: '完杀生效，除你外只有濒死角色才能使用桃'
        };
    }

    async executeLuanwu(player, targets, additionalData = {}) {
        this.gameEngine.log(`${player.name} 发动【乱武】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'luanwu',
            targets: [],
            timestamp: Date.now()
        });

        const otherPlayers = this.gameEngine.players.filter(p => !p.isDead && p.id !== player.id);
        const affectedPlayers = [];

        const calculateDistance = (from, to) => this.gameEngine.calculateDistance(from, to);

        for (const p of otherPlayers) {
            if (p.isDead) continue;

            let minDistance = Infinity;
            let closestTargets = [];

            for (const target of this.gameEngine.players) {
                if (target !== p && !target.isDead) {
                    const distance = calculateDistance(p, target);
                    if (distance < minDistance) {
                        minDistance = distance;
                        closestTargets = [target];
                    } else if (distance === minDistance) {
                        closestTargets.push(target);
                    }
                }
            }

            if (closestTargets.length === 0) {
                await this.gameEngine.dealDamageAsync(p, player, 1, 'normal');
                this.gameEngine.log(`${p.name} 没有目标，失去1点体力`, 'damage');
                affectedPlayers.push({ playerId: p.id, action: 'damage' });
                continue;
            }

            const target = closestTargets.length === 1 ? closestTargets[0] : closestTargets[Math.floor(Math.random() * closestTargets.length)];

            const luanwuShaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
            const hasSha = p.handCards?.some(c => luanwuShaKeys.includes(c.key));

            if (!hasSha) {
                await this.gameEngine.dealDamageAsync(p, player, 1, 'normal');
                this.gameEngine.log(`${p.name} 无法使用【杀】，失去1点体力`, 'damage');
                affectedPlayers.push({ playerId: p.id, action: 'damage' });
            } else {
                this.gameEngine.log(`${p.name} 对${target.name}使用了一张杀`, 'card');
                affectedPlayers.push({ playerId: p.id, action: 'sha', targetId: target.id });

                const shaCard = p.handCards.find(c => luanwuShaKeys.includes(c.key));
                if (shaCard) {
                    await this.gameEngine.useCardFromHand(p, shaCard, { reason: 'use' });
                    await this.gameEngine.executeSha(p, target, { card: shaCard });
                } else {
                    await this.gameEngine.dealDamageAsync(p, player, 1, 'normal');
                }
            }
        }

        return {
            success: true,
            triggered: true,
            affectedPlayers
        };
    }

    async executeMengjin(player, targets, additionalData = {}) {
        const target = targets[0];
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【猛进】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'mengjin',
            targets: [target.id],
            timestamp: Date.now()
        });

        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        const allCards = [
            ...(target.handCards || []),
            ...equipSlots.map(slot => target.equipments?.[slot]).filter(c => c)
        ];

        if (allCards.length === 0) {
            return { success: true, triggered: true, discarded: null };
        }

        const pickResult = await this.requestPlayerChoice(player, 'mengjin_card', {
            aiChoice: () => ({ card: allCards[Math.floor(Math.random() * allCards.length)] }),
            emitData: {
                reason: `发动【猛进】，请选择弃置${target.name}的哪张牌`,
                targetPlayerId: target.id,
                targetHandCardCount: target.handCards.length,
                targetEquipSlots: equipSlots.filter(s => target.equipments?.[s]).map(s => ({ slot: s, card: this.serializeCard(target.equipments[s]) }))
            },
            parseResponse: (resp) => {
                if (resp.cardId) {
                    const card = allCards.find(c => c.id === resp.cardId);
                    if (card) return { card };
                }
                return { fallback: true };
            }
        });
        const discardedCard = pickResult.card;

        const handBefore = target.handCards.length;
        await this.gameEngine.discardCard(target, discardedCard, { reason: 'mengjin' });
        this.gameEngine.log(`${target.name} 弃置了【${discardedCard?.name || '牌'}】${Utils.formatStateChange(target, { handBefore })}`, 'card');

        return {
            success: true,
            triggered: true,
            discardedCard: this.serializeCard(discardedCard)
        };
    }

    async executeMieji(player, targets, additionalData = {}) {
        const target = targets[0];

        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        let card = null;
        if (additionalData.cardId) {
            card = player.handCards.find(c => c.id === additionalData.cardId);
        } else if (additionalData.cardIds && additionalData.cardIds.length > 0) {
            card = player.handCards.find(c => c.id === additionalData.cardIds[0]);
        }
        if (!card && additionalData.card) {
            card = additionalData.card;
        }

        this.gameEngine.log(`${player.name} 发动【灭计】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'mieji',
            targets: [target.id],
            timestamp: Date.now()
        });

        if (card) {
            await this.gameEngine.placeCardToDeck(player, card, { position: 'top', reason: 'mieji' });
        }

        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        const allTargetCards = [
            ...(target.handCards || []),
            ...equipSlots.map(slot => target.equipments?.[slot]).filter(c => c)
        ];

        let discardedCard = null;
        if (allTargetCards.length > 0) {
            const pickResult = await this.requestPlayerChoice(player, 'mieji_target_card', {
                aiChoice: () => ({ card: allTargetCards[Math.floor(Math.random() * allTargetCards.length)] }),
                emitData: {
                    reason: `发动【灭计】，请选择弃置${target.name}的哪张牌`,
                    targetPlayerId: target.id,
                    targetHandCardCount: target.handCards.length,
                    targetEquipSlots: equipSlots.filter(s => target.equipments?.[s]).map(s => ({ slot: s, card: this.serializeCard(target.equipments[s]) }))
                },
                parseResponse: (resp) => {
                    if (resp.cardId) {
                        const card = allTargetCards.find(c => c.id === resp.cardId);
                        if (card) return { card };
                    }
                    return { fallback: true };
                }
            });
            discardedCard = pickResult.card;

            const handBefore = target.handCards.length;
            await this.gameEngine.discardCard(target, discardedCard, { reason: 'mieji' });
            this.gameEngine.log(`${target.name} 弃置了【${discardedCard?.name || '牌'}】${Utils.formatStateChange(target, { handBefore })}`, 'card');

            const discardIndex = this.gameEngine.deck.discardPile.findIndex(c => c.id === discardedCard.id);
            if (discardIndex !== -1) {
                this.gameEngine.deck.discardPile.splice(discardIndex, 1);
            }
            const handBefore2 = player.handCards.length;
            player.handCards.push(discardedCard);
            this.gameEngine.emit('card_transfer', {
                fromId: 'discard',
                toId: player.id,
                cards: [this.serializeCard(discardedCard)],
                reason: 'mieji',
                gameState: this.gameEngine.getGameState(),
                timestamp: Date.now()
            });
            this.gameEngine.log(`${player.name} 获得了【${discardedCard?.name || '牌'}】${Utils.formatStateChange(player, { handBefore: handBefore2 })}`, 'card');
        }

        return {
            success: true,
            triggered: true,
            topCard: this.serializeCard(card),
            gainedCard: this.serializeCard(discardedCard)
        };
    }

    async executeFencheng(player, targets, additionalData = {}) {
        this.gameEngine.log(`${player.name} 发动【焚城】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'fencheng',
            targets: [],
            timestamp: Date.now()
        });

        const currentIndex = this.gameEngine.players.findIndex(p => p.id === player.id);
        const otherPlayers = [];

        for (let i = 1; i < this.gameEngine.players.length; i++) {
            const idx = (currentIndex + i) % this.gameEngine.players.length;
            if (!this.gameEngine.players[idx].isDead) {
                otherPlayers.push(this.gameEngine.players[idx]);
            }
        }

        let lastDiscardCount = 0;
        const results = [];

        for (const target of otherPlayers) {
            if (target.isDead) continue;

            const minDiscard = lastDiscardCount + 1;
            const canDiscard = (target.handCards?.length || 0) >= minDiscard;

            let choice = canDiscard ? 'discard' : 'damage';
            let discardedCount = 0;

            if (choice === 'discard') {
                const handCount = target.handCards?.length || 0;
                discardedCount = Math.min(handCount, minDiscard);

                const discarded = target.handCards.slice(-discardedCount);
                if (discarded.length > 0) {
                    const handBefore = target.handCards.length;
                    for (const c of discarded) await this.gameEngine.discardCard(target, c, { reason: 'fencheng' });
                    this.gameEngine.log(`${target.name} 弃置了${discardedCount}张牌${Utils.formatStateChange(target, { handBefore })}`, 'card');
                }

                lastDiscardCount = discardedCount;
            } else {
                await this.gameEngine.dealDamageAsync(target, player, 2, 'fire');
                this.gameEngine.log(`${target.name} 受到2点火焰伤害`, 'damage');
                lastDiscardCount = 0;
            }

            results.push({
                playerId: target.id,
                choice,
                discardedCount
            });
        }

        return {
            success: true,
            triggered: true,
            results
        };
    }

    async executeQicai(player, targets, additionalData = {}) {
        return {
            success: true,
            passive: true,
            noDistanceLimit: true,
            message: '奇才生效，锦囊牌无距离限制'
        };
    }

    async executeLiuli(player, targets, additionalData = {}) {
        const source = additionalData.source;
        const target = targets[0];

        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        const handCards = player.handCards || [];
        const equipCards = Object.values(player.equipments || {}).filter(e => e !== null);
        const allCards = [...handCards, ...equipCards];
        if (allCards.length === 0) {
            return { success: false, error: '没有牌可弃置' };
        }

        this.gameEngine.log(`${player.name} 发动【流离】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'liuli',
            targets: source && target ? [source.id, target.id] : [],
            timestamp: Date.now()
        });

        let card = null;
        let fromEquip = false;
        if (additionalData.cardId) {
            card = player.handCards.find(c => c.id === additionalData.cardId);
            if (!card) {
                for (const equip of equipCards) {
                    if (equip.id === additionalData.cardId) {
                        card = equip;
                        fromEquip = true;
                        break;
                    }
                }
            }
        }
        if (!card) {
            const pickResult = await this.requestPlayerChoice(player, 'liuli_card', {
                aiChoice: () => {
                    const c = allCards[Math.floor(Math.random() * allCards.length)];
                    return { card: c, fromEquip: equipCards.includes(c) };
                },
                emitData: {
                    reason: '发动【流离】，请选择一张牌弃置（包括手牌和装备牌）',
                    handCardIds: player.handCards.map(c => c.id),
                    equipCardIds: equipCards.map(c => c.id)
                },
                parseResponse: (resp) => {
                    if (resp.cardId) {
                        let c = player.handCards.find(cc => cc.id === resp.cardId);
                        if (c) return { card: c, fromEquip: false };
                        for (const equip of equipCards) {
                            if (equip.id === resp.cardId) return { card: equip, fromEquip: true };
                        }
                    }
                    return { fallback: true };
                }
            });
            card = pickResult.card;
            fromEquip = pickResult.fromEquip;
        } else {
            fromEquip = equipCards.includes(card);
        }

        if (card) {
            await this.gameEngine.discardCard(player, card, { reason: 'liuli' });
            this.gameEngine.log(`${player.name} 弃置了${Utils.formatCard(card)}`, 'card');
            this.gameEngine.emit('card_shown', {
                playerId: player.id,
                card: this.serializeCard(card),
                reason: 'liuli',
                message: `${player.name} 弃置了${Utils.formatCard(card)}`
            });
        }

        return {
            success: true,
            triggered: true,
            deflectFrom: source?.id,
            deflectTo: target.id,
            discardedCard: this.serializeCard(card)
        };
    }

    async executeTieji(player, targets, additionalData = {}) {
        const target = targets[0];
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【铁骑】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'tieji',
            targets: [target.id],
            timestamp: Date.now()
        });

        const tiejiJudgeCard = { name: '铁骑', key: 'tieji', toJSON() { return { name: '铁骑', key: 'tieji' }; } };
        const judgeCard = await this.gameEngine.performJudge(player, tiejiJudgeCard);
        if (!judgeCard) {
            return { success: false, error: '牌堆为空' };
        }

        const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
        let cannotBeDodged = false;

        if (suitName === 'heart' || suitName === 'diamond') {
            cannotBeDodged = true;
            this.gameEngine.log(`${player.name} 铁骑判定为红色，${target.name} 不能闪避`, 'skill');
        }

        return {
            success: true,
            triggered: true,
            cannotBeDodged,
            targetId: target.id,
            judgeCard: this.serializeCard(judgeCard)
        };
    }

    async executeJijiu(player, targets, additionalData = {}) {
        const card = additionalData.card;
        // M-3 修复：Player 模型无 isMyTurn 方法，原代码短路为 undefined 永远不进入分支。
        // 改为通过 gameEngine.getCurrentPlayer() 判断当前回合。
        const currentPlayerId = this.gameEngine.getCurrentPlayer()?.id;
        if (currentPlayerId === player.id) {
            return { success: false, error: t('skill.jijiu.notYourTurn') };
        }

        const isRed = card?.isRed || (card?.suit?.color === 'red') || (card?.color === 'red');
        if (!isRed) {
            return { success: false, error: t('skill.jijiu.needRedCard') };
        }

        this.gameEngine.log(`${player.name} 发动【急救】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jijiu',
            targets: [],
            timestamp: Date.now()
        });

        if (player.hp < player.maxHp) {
            player.hp = Math.min(player.maxHp, player.hp + 1);
            this.gameEngine.emit('heal', { playerId: player.id, amount: 1, timestamp: Date.now() });
            this.gameEngine.log(`${player.name} 回复1点体力`, 'heal');
        }

        return {
            success: true,
            triggered: true,
            usedAs: 'tao',
            healed: 1
        };
    }

    async executeLeiji(player, targets, additionalData = {}) {
        const target = targets[0];
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【雷击】`, 'skill');
        this.gameEngine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'leiji',
            targets: [target.id],
            timestamp: Date.now()
        });

        const leijiJudgeCard = { name: '雷击', key: 'leiji', toJSON() { return { name: '雷击', key: 'leiji' }; } };
        const judgeCard = await this.gameEngine.performJudge(player, leijiJudgeCard);
        if (!judgeCard) {
            return { success: false, error: '牌堆为空' };
        }

        const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
        const rank = judgeCard.rank || 0;
        const isSpade2to9 = suitName === 'spade' && rank >= 2 && rank <= 9;
        let damaged = false;

        if (isSpade2to9) {
            await this.gameEngine.dealDamageAsync(target, player, 2, 'thunder');
            this.gameEngine.log(`${target.name} 受到2点雷电伤害`, 'damage');
            damaged = true;
        } else {
            this.gameEngine.log(`判定结果不为黑桃2~9，雷击失败`, 'system');
        }

        return {
            success: true,
            triggered: true,
            judgeCard: this.serializeCard(judgeCard),
            damaged
        };
    }

    // Trigger 别名映射 — 旧名 → 标准名（shared/skills.js 中的命名）
    static TRIGGER_ALIASES = {
        'phaseStart':         'startPhase',
        'damageBefore':       'beforeDamage',
        'cardUse':            'cardConvert',
        'responseRequired':   'cardConvert',
        'targeted':           'becomeTarget',
        'judgeBefore':        'beforeJudge',
        'judgeAfter':         'afterJudge',
        'discardPhase':       'endPhase',
        'turnEnd':            'endPhase',
        'discardAfter':       'discardCard',
        'distanceCalculation':'distanceBonus',
        'onUseTrick':         'useTrick',
        'needSha':            'phaseUse',
        'needJiu':            'phaseUse',
    };

    checkSkillTrigger(skillId, triggerType, context) {
        // 从共享技能数据库查找技能的 trigger 定义
        const skillData = SKILL_DATABASE[skillId];
        if (!skillData || !skillData.trigger) return false;

        // 标准化 trigger 名称（处理旧版命名）
        const normalizedTrigger = SkillExecutor.TRIGGER_ALIASES[triggerType] || triggerType;

        // 比较技能声明的 trigger 与请求的 trigger 类型
        return skillData.trigger === normalizedTrigger;
    }

    getActiveSkills(player) {
        const activeSkills = [];

        for (const skill of player.skills) {
            const skillId = typeof skill === 'string' ? skill : (skill.id || skill.name);

            // 从技能数据获取 trigger 和 type
            const skillData = SKILL_DATABASE[skillId];
            if (!skillData) continue;

            // phaseUse trigger 或 active 类型的技能即为主动技能
            if (skillData.trigger === 'phaseUse' || skillData.type === 'active') {
                activeSkills.push({
                    id: skillId,
                    name: skillData.name || skillId,
                    type: skillData.type || 'active'
                });
            }
        }

        return activeSkills;
    }

    getConvertSkills(player) {
        const converts = [];
        const convertMap = {
            'wusheng': { convertTo: 'sha', filter: 'red' },
            'longdan': { convertTo: 'sha_or_shan', filter: 'all' },
            'qixi': { convertTo: 'guohe', filter: 'black' },
            'guose': { convertTo: 'lebusishu', filter: 'diamond' },
            'lianhuan': { convertTo: 'tiesuo', filter: 'club' },
            'luanji': { convertTo: 'wanjian', filter: 'same_suit_pair' },
            'zhangba': { convertTo: 'sha', filter: 'any_two' },
            'tianyi': { convertTo: 'sha', filter: 'pin', extraTarget: true },
            'xiaoji': { convertTo: 'draw', filter: 'equip' },
            'jieyin': { convertTo: 'heal', filter: 'pair' },
            'dingpin': { convertTo: 'judge', filter: 'any' },
            'niepan': { convertTo: 'revive', filter: 'limited' },
            'luanwu': { convertTo: 'aoe', filter: 'limited' },
            'fencheng': { convertTo: 'aoe', filter: 'limited' },
            'jijiu': { convertTo: 'tao', filter: 'red' },
            'leiji': { convertTo: 'damage', filter: 'sha' },
            'qicai': { convertTo: 'nocardlimit', filter: 'trick' }
        };

        for (const skill of player.skills) {
            const skillId = typeof skill === 'string' ? skill : (skill.id || skill.name);
            if (convertMap[skillId]) {
                converts.push({ skillId, ...convertMap[skillId] });
            }
        }

        return converts;
    }
    /**
     * 潜袭（P2 迁移）：与距离1的角色使用杀时，可判定，若不为红桃则防止伤害并令目标-1体力上限
     * 必须在 handleTimingBeforeShaHit 中 context.skipDamage = true 时同步改写
     * @param {object} attacker
     * @param {Array} targets - [target]
     * @param {object} additionalData - { context }
     */
    async executeQianxi(attacker, targets, additionalData = {}) {
        const context = additionalData.context;
        const target = targets[0];
        const distance = this.gameEngine.calculateDistance(attacker, target);
        if (distance !== 1) return;

        let useQianxi = true;
        if (!attacker.isAI) {
            this.gameEngine.emit('response_required', {
                playerId: attacker.id,
                responseType: 'qianxi',
                reason: `是否发动【潜袭】进行判定？若判定结果不为红桃，防止此伤害并令${target.name}减1点体力上限`,
                targetId: target.id,
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const qianxiResp = await this.gameEngine.waitForResponse(attacker.id, 'qianxi', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            useQianxi = qianxiResp.response === 'use' || qianxiResp.response === 'qianxi';
        } else {
            useQianxi = target.maxHp > 2 || (target.maxHp > 1 && Math.random() > 0.3);
        }

        if (!useQianxi) return;

        this.gameEngine.log(`${this.gameEngine.getPlayerLogName(attacker)} 发动【潜袭】`, 'skill', { playerId: attacker.id, skill: 'qianxi' });
        this.gameEngine.emit('skill_activated', { playerId: attacker.id, skillId: 'qianxi', targets: [target.id], message: '潜袭：进行判定' });

        const qianxiJudgeCard = { name: '潜袭', key: 'qianxi', toJSON() { return { name: '潜袭', key: 'qianxi' }; } };
        const judgeCard = await this.gameEngine.performJudge(attacker, qianxiJudgeCard);
        if (!judgeCard) return;

        const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
        const isHeart = suitName === 'heart';

        if (!isHeart) {
            target.maxHp = Math.max(1, target.maxHp - 1);
            if (target.hp > target.maxHp) {
                target.hp = target.maxHp;
            }
            this.gameEngine.log(`【潜袭】判定结果不为红桃，${this.gameEngine.getPlayerLogName(target)} 体力上限减1，当前体力上限为${target.maxHp}`, 'skill', { playerId: attacker.id, skill: 'qianxi', result: 'reduceMaxHp', targetId: target.id, newMaxHp: target.maxHp });
            this.gameEngine.emit('max_hp_change', {
                playerId: target.id,
                maxHp: target.maxHp,
                hp: target.hp,
                reason: 'qianxi',
                sourceId: attacker.id
            });
            if (context) context.skipDamage = true;
        } else {
            this.gameEngine.log(`【潜袭】判定结果为红桃，效果未触发`, 'system');
        }
    }

}

export class SkillEffectHandler {
    constructor(gameEngine) {
        this.gameEngine = gameEngine;
        this.effectModifiers = new Map();
    }

    registerModifier(skillId, modifier) {
        this.effectModifiers.set(skillId, modifier);
    }

    modifyDamage(source, target, baseDamage, damageType) {
        let modifiedDamage = baseDamage;

        const luoyiActive = this.gameEngine.luoyiPlayers.has(source.id);
        if (luoyiActive) {
            modifiedDamage += 1;
        }

        const modifiers = [];
        for (const [skillId, modifier] of this.effectModifiers) {
            const result = modifier(source, target, modifiedDamage, damageType);
            if (result.modified) {
                modifiedDamage = result.damage;
                modifiers.push(skillId);
            }
        }

        return {
            damage: modifiedDamage,
            modifiers
        };
    }

    canUseSkill(skillId, player) {
        const limitCheck = this.gameEngine.checkSkillLimit(skillId, player.id);
        if (!limitCheck.allowed) return false;

        switch (skillId) {
            case 'tuxi':
                return this.gameEngine.getAlivePlayers().filter(p => p.id !== player.id && p.handCards.length > 0).length > 0;
            case 'luoyi':
                return player.handCards.length > 0;
            case 'guanxing':
                return this.gameEngine.getAlivePlayers().length >= 2;
            case 'qingnang':
                return this.gameEngine.getAlivePlayers().some(p => p.hp < p.maxHp);
            case 'kurou':
                return player.hp > 1;
            case 'rende':
                return player.handCards.length > 0;
            case 'zhiheng':
                return player.handCards.length > 0;
            case 'jieyin':
                return player.handCards.length >= 2 && this.gameEngine.getAlivePlayers().some(p => p.id !== player.id && p.hp < p.maxHp && p.gender === 'male');
            case 'niepan':
                return player.hp <= 0;
            case 'dingpin':
                return player.handCards.length > 0 && this.gameEngine.getAlivePlayers().some(p => p.hp < p.maxHp);
            case 'fencheng':
                return true;
            case 'luanwu':
                return true;
            case 'tianyi':
                return player.handCards.length > 0;
            case 'jijiu':
                return player.handCards.some(c => c.isRed || c.suit?.color === 'red' || c.color === 'red');
            case 'leiji':
                return player.handCards.some(c => c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha');
            case 'jiushi':
                return !player.flipped && !this.gameEngine.jiuUsedPlayers.get(player.id);
            default:
                return true;
        }
    }

}
