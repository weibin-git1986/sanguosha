import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { SKILL_DATABASE } from '../config/heroes.js';
import { t } from '../i18n.js';

/**
 * 第 24 批 P1+P2 合并（2026-06-13）— zhangba 完全迁出：
 * - 8 个装备技能全部迁移到 SkillRegistry（新类）
 *   - 1 个主动装备技能（zhangba）— ZhangbaSkill.onActivateSkill
 *   - 7 个被动装备技能（zhuge/baiyin/horse/tengjia/bagua/fangtian/zhuque）— 暂保留内联代码
 * - registerDefaultHandlers / registerHandler / executeSkill / skillHandlers 全部删除
 *   （已无任何 active handler，下一阶段将逐步删除 SkillExecutor.js 整体）
 * - 保留通用辅助方法：requestPlayerChoice / requestCard / discardEquip / askSkillUse / askAndPick
 *   （P3 阶段 3.3 将下放到 GameEngine）
 * - 保留 getActiveSkills / getConvertSkills（P3 阶段 3.5 整合到 SkillRegistry）
 * - 保留 SkillEffectHandler 类（P3 阶段 3.6 处理）
 * - 已删除死代码（P3 阶段 3.1）：
 *   findResponseCard / hasHandler / checkSkillTrigger / TRIGGER_ALIASES / registerModifier
 * - 已删除 stub 装备技能（P2 简化）：
 *   executeJiuchi / executeKeji / executeShuangxiong（无实现且无实际使用）
 * - 已删除 executeZhangba 真实装备技能（P1+P2 合并）：
 *   迁移到 ZhangbaSkill.js 走 onActivateSkill 时点 + dispatchTiming
 */
export class SkillExecutor {
    constructor(gameEngine) {
        this.gameEngine = gameEngine;
    }

    // ==================== 静态方法与查询 ====================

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
     * P1 助手：通用玩家选择接口（统一弹窗 + AI 兜底）
     */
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

    // ==================== 装备技能实现已全部迁出 ====================
    // 第 24 批 P1+P2 合并（2026-06-13）：
    // - zhangba（丈八蛇矛）→ ZhangbaSkill.js（onActivateSkill 时点）
    // - zhuge/baiyin/horse/tengjia/bagua/fangtian/zhuque 7 个 → 对应 EquipmentSkill.js（暂保留内联代码）
    // - jiuchi/shuangxiong/keji 3 个 stub → 已删除（无具体实现）
    // SkillExecutor 当前不再包含任何 active 技能实现。
    // 下一阶段（P3 3.3）下放辅助方法到 GameEngine，P3 3.5 整合查询接口。

    // ==================== 静态方法与查询 ====================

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
