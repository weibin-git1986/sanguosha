import { Utils } from '../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { SKILL_DATABASE } from '../config/heroes.js';
import { t } from '../i18n.js';

/**
 * 第 23 批（2026-06-12）彻底清理双轨后：
 * - 58 个 shared 技能已全部迁移到 SkillRegistry（新类）
 * - registerDefaultHandlers 不再注册 58 个 shared 技能 handler
 * - 4 个装备技能（zhangba/keji/shuangxiong/jiuchi）保留旧实现（不在 shared/skills.js，未迁移）
 * - 主入口 GameEngine.activateSkill 直接走 triggerTiming('onActivateSkill') → handleTimingOnActivateSkill → skillRegistry.dispatchTiming
 * - SkillExecutor.executeSkill 主要供 OnlineSkillHandler 等外部调用 4 个装备技能
 * - 保留通用辅助方法：requestPlayerChoice/requestCard/discardEquip/findResponseCard/askSkillUse/askAndPick
 * - 保留静态方法：TRIGGER_ALIASES/checkSkillTrigger/getActiveSkills/getConvertSkills
 * - 保留 SkillEffectHandler 类
 */
export class SkillExecutor {
    constructor(gameEngine) {
        this.gameEngine = gameEngine;
        this.skillHandlers = new Map();
        this.registerDefaultHandlers();
    }

    registerDefaultHandlers() {
        // 仅注册 4 个装备技能（不在 shared/skills.js，未迁移到新类）
        this.registerHandler('zhangba', this.executeZhangba.bind(this));
        this.registerHandler('keji', this.executeKeji.bind(this));
        this.registerHandler('shuangxiong', this.executeShuangxiong.bind(this));
        this.registerHandler('jiuchi', this.executeJiuchi.bind(this));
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
     * 优先级：原牌 > 武圣/龙胆/丈八转化 > 急救转化 > 酒（仅自救）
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

        // 2. 武圣: 红色非杀 -> 杀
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

        // 5. 急救: 红色非桃 -> 桃（仅救援他人）
        if (responseType === 'tao' && !isSelfRescue && has('jijiu')) {
            const red = handCards.find(c => isRed(c) && c.key !== 'tao');
            if (red) return { card: red, convertedBy: 'jijiu' };
        }

        return null;
    }

    /**
     * P2 助手：询问玩家是否发动技能
     * AI 默认发动；人类玩家通过 emit + waitForResponse 走完流程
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
     * 问玩家是否发动技能 + 选 X 二合一模式
     * 统一"是否发动+选目标/选牌"弹窗（单次）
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
                result.targetIds = availTargets.map(t => t.id || t);
            } else if (pickFrom === 'card' && availCards.length > 0) {
                const idx = Math.floor(Math.random() * availCards.length);
                const c = availCards[idx];
                result.cardId = c.cardId || c.id || c;
            } else if (pickFrom === 'cards' && availCards.length > 0) {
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

        this.gameEngine.checkAndRevealForSkill(player, skillName);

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

    // ==================== 4 个装备技能（保留旧实现，不在 shared/skills.js） ====================

    /**
     * 丈八蛇矛（武器技能）：两张手牌当杀使用
     */
    async executeZhangba(player, targets, additionalData = {}) {
        const cardIds = additionalData.cardIds || [];
        if (cardIds.length < 2) {
            return { success: false, error: '丈八蛇矛需要 2 张手牌' };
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
        const isOwnPlayPhase = (this.gameEngine.phase === 'play' && this.gameEngine.getCurrentPlayer().id === player.id);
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

        this.gameEngine.log(`${this.gameEngine.getPlayerLogName(player)} 发动【丈八蛇矛】，2 张手牌当杀使用`, 'skill', {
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
     * 酒诗（装备技能）：翻面当酒使用
     */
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
     * 克己（装备技能）：被动生效
     */
    executeKeji(player) {
        return { success: true, passive: true, message: '克己被动生效' };
    }

    /**
     * 双雄（装备技能）：可进行判定获得不同颜色牌
     */
    executeShuangxiong(player) {
        return { success: true, message: '双雄：可进行判定获得不同颜色牌' };
    }

    // ==================== 静态方法与查询 ====================

    // Trigger 别名映射：旧名 -> 标准名（shared/skills.js 中的命名）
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

            // 从技能数据获取 trigger 与 type
            const skillData = SKILL_DATABASE[skillId];
            if (!skillData) continue;

            // phaseUse trigger 或 active 类型的技能即为主动技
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
