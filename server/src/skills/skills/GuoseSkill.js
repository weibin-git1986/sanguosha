/**
 * GuoseSkill - 国色（大乔）
 *
 * 技能描述：出牌阶段，你可以将一张方块牌当【乐不思蜀】对一名角色使用。
 * 技能类型：主动技 + **卡牌转换技能**（isConvert=true，第 2 个 isConvert 技能）
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 * 转换协议：
 *   - canConvert: 方块牌（♦ diamond）
 *   - getConvertTo: 'lebusishu'（乐不思蜀）
 *   - 源牌范围：手牌 + 装备区
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.executeGuose 的完整流程
 * - 转换协议 3 个标准接口全部重写（isConvert=true, canConvert, getConvertibleCards, getConvertTo）
 * - 不限次（maxUses: null），不需要 getSkillLimit
 * - 复用 SkillExecutor.askSkillUse 通用网络通信
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 * - 复用 GameEngine.discardCard + discardEquip 通用弃牌/弃装备
 * - 源牌修改 key='lebusishu'、name='乐不思蜀'、isConvertedCard=true、convertedBy='guose'，放目标判定区
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动技能时，与苦肉/奇袭/青囊/仁德/制衡共用）
 *
 * AI 决策（aiShouldActivate 完美复刻 AIBrain.decideGuose）：
 *   - 没有方块牌（手牌+装备）→ 不发动
 *   - 选没有乐不思蜀的敌对角色中手牌最多的
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.guose 开关切换）：
 * - SkillExecutor.executeGuose (SkillExecutor.js:1332-1442)
 * - AIBrain.decideGuose (AIBrain.js:759-771)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='cardConvert'（保留给 UI 用）
 * - 服务端类化用 onActivateSkill
 * - 客户端需添加 isConvert/canConvert/getConvertibleCards/getConvertTo 对应实现
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

export class GuoseSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动技能时
        }, engine);

        // 卡牌转换协议：国色是卡牌转换技能
        this._isConvert = true;
    }

    // ============================================
    // 卡牌转换协议（2026-06-10 设计）
    // ============================================

    /** 标记此技能为卡牌转换技能 */
    get isConvert() {
        return this._isConvert;
    }

    /** 国色转换条件：方块牌（♦ diamond） */
    canConvert(card, player) {
        if (!card) return false;
        const suit = card.suit;
        // 兼容 suit 为字符串或对象两种情况
        const suitName = typeof suit === 'object' ? suit.name : suit;
        return suitName === 'diamond';
    }

    /**
     * 获取该玩家可被国色转换的牌（手牌 + 装备区 中的方块牌）
     */
    getConvertibleCards(player) {
        if (!player) return [];
        const handDiamond = (player.handCards || [])
            .filter(c => this.canConvert(c, player));
        const equipDiamond = Object.values(player.equipments || {})
            .filter(eq => eq !== null && this.canConvert(eq, player));
        return [...handDiamond, ...equipDiamond];
    }

    /** 转换目标：乐不思蜀 */
    getConvertTo() {
        return 'lebusishu';
    }

    /**
     * 玩家主动发动技能时点：国色发动逻辑
     * 完美复刻 SkillExecutor.executeGuose 的完整流程
     *
     * @param {object} ctx - 激活上下文 { player, skillId, targets, additionalData, sourceCard, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onActivateSkill(ctx, player) {
        // 仅处理国色
        if (ctx.skillId !== 'guose') return;

        const e = this.engine;

        // 1. 检查是否有方块牌
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) {
            e.log(`${e.getPlayerLogName(player)} 没有方块牌可发动【国色】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'no_diamond_cards';
            return;
        }

        // 2. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useGuose = true;
        if (!ctx.additionalData?.confirmed) {
            useGuose = await e.askSkillUse(player, {
                responseType: 'guose',
                skillName: '国色',
                reason: `是否发动【国色】？将一张方块牌当【乐不思蜀】对一名角色使用`
            });
        }
        if (!useGuose) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 3. 选目标（其他角色）
        let target = ctx.targets?.[0];
        if (!target) {
            const validTargets = e.players.filter(p => !p.isDead && p.id !== player.id);
            if (validTargets.length === 0) {
                e.log(`${e.getPlayerLogName(player)} 没有可使用【国色】的目标`, 'skill');
                ctx.cancelled = true;
                ctx.cancelReason = 'no_target';
                return;
            }
            // 过滤：没有乐不思蜀的目标优先
            const noDebuff = validTargets.filter(p =>
                !(p.judgeCards && p.judgeCards.some(j => j.key === 'lebusishu'))
            );
            const candidates = noDebuff.length > 0 ? noDebuff : validTargets;
            e.emit('response_required', {
                playerId: player.id,
                responseType: 'guose_selectTarget',
                reason: '请选择【国色】（乐不思蜀）的目标',
                availableTargets: candidates.map(p => ({ id: p.id, name: p.name })),
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const targetResp = await e.waitForResponse(player.id, 'guose_selectTarget', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            target = candidates.find(p => p.id === targetResp.targetId) || candidates[0];
        }
        if (!target) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_target_selected';
            return;
        }

        // 4. 选源牌（ctx.sourceCard / ctx.additionalData.cardId 已有 或 玩家再选）
        let selectedCard = ctx.sourceCard;
        if (!selectedCard) {
            const cardId = ctx.additionalData?.cardId || ctx.additionalData?.cardIds?.[0];
            if (cardId) {
                selectedCard = convertibleCards.find(c => c.id === cardId);
            }
        }
        if (!selectedCard || !this.canConvert(selectedCard, player)) {
            e.emit('response_required', {
                playerId: player.id,
                responseType: 'guose_selectCard',
                reason: '请选择一张方块牌（手牌或装备）',
                availableCards: convertibleCards.map(c => ({
                    id: c.id, suit: c.suit, rank: c.rank, name: c.name,
                    zone: (player.handCards || []).includes(c) ? 'hand' : 'equip'
                })),
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const cardResp = await e.waitForResponse(player.id, 'guose_selectCard', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            const cardId = cardResp.cardId || cardResp.cardIds?.[0];
            selectedCard = convertibleCards.find(c => c.id === cardId) || convertibleCards[0];
        }
        if (!selectedCard) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_card_selected';
            return;
        }

        // 5. 弃源牌前的准备工作：记录原始卡牌信息用于日志
        const originalCardInfo = {
            id: selectedCard.id,
            key: selectedCard.key,
            name: selectedCard.name,
            suit: selectedCard.suit,
            rank: selectedCard.rank
        };

        // 6. 技能声明日志（在弃牌之前输出）
        //    第 35 批修复（2026-07-10）：日志移到 discardEquip 之前，保证 afterCardDiscarded 时点触发的日志在弃牌日志之后
        e.log(`${e.getPlayerLogName(player)} 发动【国色】，将${Utils.formatCard(originalCardInfo)}当【乐不思蜀】对 ${e.getPlayerLogName(target)} 使用`, 'skill', {
            playerId: player.id,
            skill: 'guose',
            targetId: target.id,
            sourceCard: originalCardInfo
        });

        // 7. 弃源牌（手牌 → removeCard，装备 → discardEquip）
        // P47 修复：暗双将亮将已由 activateSkill 入口统一处理，此处不再调用 checkAndRevealForSkill
        const fromEquip = !(player.handCards || []).includes(selectedCard);
        if (fromEquip) {
            await e.discardEquip(player, selectedCard, 'guose');
        } else {
            const handBefore = player.handCards.length;
            player.removeCard(selectedCard.id);
            if (player.handCards.length === 0 && handBefore > 0) {
                await e.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: 1 });
            }
        }

        // 8. 转换卡牌（修改 key/name/标识）
        selectedCard.key = 'lebusishu';
        selectedCard.name = '乐不思蜀';
        selectedCard.isConvertedCard = true;
        selectedCard.convertedBy = 'guose';
        selectedCard.convertedCards = [originalCardInfo];
        selectedCard.originalKey = originalCardInfo.key;

        // 9. 放到目标判定区（去重：已有乐不思蜀不重复放）
        if (!e.judgeCards.has(target.id)) {
            e.judgeCards.set(target.id, []);
        }
        const judgeList = e.judgeCards.get(target.id);
        if (!judgeList.some(c => c.key === 'lebusishu')) {
            judgeList.push(selectedCard);
        }
        if (!(target.judgeCards || []).some(c => c.key === 'lebusishu')) {
            target.judgeCards = target.judgeCards || [];
            target.judgeCards.push(selectedCard);
        }

        e.log(`${e.getPlayerLogName(target)} 判定区被放置了【乐不思蜀】`, 'card');

        // 8. emit 事件
        ctx.result = {
            success: true,
            targetId: target.id,
            convertedCard: {
                id: selectedCard.id,
                key: selectedCard.key,
                name: selectedCard.name,
                originalCard: originalCardInfo
            }
        };

        e.emit('card_placed', {
            targetId: target.id,
            card: {
                id: selectedCard.id,
                key: selectedCard.key,
                name: selectedCard.name,
                suit: selectedCard.suit,
                rank: selectedCard.rank
            },
            area: 'judging',
            reason: 'guose'
        });
    }

    /**
     * AI 决策（完美复刻 AIBrain.decideGuose）
     * 没有方块牌 → 不发动
     * 选没有乐不思蜀的敌对角色中手牌最多的
     */
    aiShouldActivate(player, context, gameState) {
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) {
            return { activate: false, reason: 'no_diamond_card' };
        }
        const e = this.engine;
        // 修复 P0：原变量名 enemies 但未过滤敌我，可能把乐不思蜀放给友军
        const enemies = e.players.filter(p =>
            !p.isDead && p.id !== player.id &&
            this.isEnemy(player, p) &&
            !(p.judgeCards && p.judgeCards.some(j => j.key === 'lebusishu'))
        );
        if (enemies.length === 0) {
            return { activate: false, reason: 'no_valid_target' };
        }
        return { activate: true, reason: 'have_diamond_and_target' };
    }

    /**
     * AI 选择卡牌（选价值最低的方块牌）
     */
    aiSelectCard(player, candidates, context, gameState) {
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) return null;
        // 修复 P2：原取第一张，改为选价值最低的
        // 走 player 的技能修饰器（self_discard 场景：把方块牌当乐不思蜀使用，相当于消耗这张牌）
        const lowest = this.pickLowestValueCards(convertibleCards, player, 1, {
            evaluator: player,
            scenario: 'self_discard',
            gameState
        });
        return lowest[0] || convertibleCards[0];
    }

    /**
     * AI 选择目标（没有乐不思蜀的敌人中手牌最多的）
     */
    aiSelectTarget(player, candidates, context, gameState) {
        const e = this.engine;
        // 修复 P0：原未过滤敌我，可能选友军
        const enemies = (candidates?.length > 0 ? candidates : e.players).filter(p =>
            !p.isDead && p.id !== player.id &&
            this.isEnemy(player, p) &&
            !(p.judgeCards && p.judgeCards.some(j => j.key === 'lebusishu'))
        );
        if (enemies.length === 0) return null;
        const sorted = [...enemies].sort((a, b) => (b.handCards?.length || 0) - (a.handCards?.length || 0));
        return sorted[0];
    }
}

/**
 * 国色技能元数据
 * 与 shared/skills.js 中的 guose 元数据完全一致
 */
export const GUOSE_META = {
    id: 'guose',
    name: '国色',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'OTHER',
    triggers: ['onActivateSkill'],  // 玩家主动发动技能时
    revealBehavior: 'prompt',
    isConvert: true,  // 卡牌转换技能
    convertTo: 'lebusishu',  // 转换目标：乐不思蜀
    convertFilter: 'diamond',  // 转换过滤：方块牌
    description: '出牌阶段，你可以将一张方块牌当【乐不思蜀】对一名角色使用。'
};
