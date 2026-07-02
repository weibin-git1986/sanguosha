/**
 * ZhihengSkill - 制衡（孙权）
 *
 * 技能描述：出牌阶段限一次，你可以弃置任意张牌，然后摸等量的牌。
 * 技能类型：主动技（type: 'active'，出牌阶段限一次）
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 * 效果：
 *   1. 选任意张手牌和/或装备
 *   2. 弃置这些牌
 *   3. 摸等量的牌
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.executeZhiheng 的完整流程
 * - 限一次：走 GameEngine.getSkillLimit('zhiheng') → { limit: 1, scope: 'turn' }
 *   **不在 onActivateSkill 内调 recordSkillUsed**，由 GameEngine.activateSkill 末尾统一兜底
 *   （QingnangSkill/KurouSkill/QixiSkill 早期实现中存在重复 recordSkillUsed 现象，本类规避此问题）
 * - 不需要 canConvert 等卡牌转换协议（制衡不是转换技能）
 * - 复用 SkillExecutor.askSkillUse 通用网络通信
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 * - 复用 GameEngine.discardCard 通用弃牌
 * - 复用 player.drawCards 通用摸牌
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动技能时，与苦肉/奇袭/青囊/仁德/国色共用）
 * - 限一次由 GameEngine.getSkillLimit + recordSkillUsed 统一管理
 *
 * AI 决策（aiShouldActivate 完美复刻 AIBrain.decideZhiheng）：
 *   - 手牌 < 2 → 不发动
 *   - 手牌 >= 4 → multiplier 1.5 发动
 *   - 其他 → 发动（multiplier 1.0）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.zhiheng 开关切换）：
 * - SkillExecutor.executeZhiheng (SkillExecutor.js:448-514)
 * - AIBrain.decideZhiheng (AIBrain.js:714-724)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse' + maxUses=1
 * - 服务端类化用 onActivateSkill + GameEngine.getSkillLimit
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

export class ZhihengSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动技能时
        }, engine);
    }

    /**
     * 玩家主动发动技能时点：制衡发动逻辑
     * 完美复刻 SkillExecutor.executeZhiheng 的完整流程
     *
     * @param {object} ctx - 激活上下文 { player, skillId, targets, additionalData, sourceCard, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onActivateSkill(ctx, player) {
        // 仅处理制衡
        if (ctx.skillId !== 'zhiheng') return;

        const e = this.engine;

        // 1. 限一次检查（已用 → return）—— GameEngine.activateSkill 已做 checkSkillLimit，
        //    这里再兜底一次（防止外部直接 dispatchTiming 触发 onActivateSkill）
        const limitInfo = e.getSkillLimit('zhiheng');
        if (limitInfo && e.hasUsedSkillThisTurn(player.id, 'zhiheng', limitInfo.scope)) {
            e.log(`${e.getPlayerLogName(player)} 本回合已发动过【制衡】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'already_used_this_turn';
            return;
        }

        // 2. 检查是否有牌可弃（手牌 + 装备）
        const hasAnyCard = player.handCards.length > 0
            || Object.values(player.equipments || {}).some(eq => eq !== null);
        if (!hasAnyCard) {
            e.log(`${e.getPlayerLogName(player)} 没有牌可弃置发动【制衡】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'no_cards_to_discard';
            return;
        }

        // 3. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useZhiheng = true;
        if (!ctx.additionalData?.confirmed) {
            useZhiheng = await e.askSkillUse(player, {
                responseType: 'zhiheng',
                skillName: '制衡',
                reason: `是否发动【制衡】？弃置任意张牌，摸等量牌`
            });
        }
        if (!useZhiheng) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 4. 选任意张要弃的牌（手牌 + 装备）
        // P47 修复：客户端已收集卡牌时，直接用 ctx.additionalData.cardIds
        let selectedCardIds = ctx.additionalData?.cardIds || [];
        if (selectedCardIds.length === 0) {
            const allCards = [
                ...player.handCards.map(c => ({ ...c, zone: 'hand' })),
                ...Object.entries(player.equipments || {})
                    .filter(([_, eq]) => eq !== null)
                    .map(([slot, eq]) => ({ ...eq, zone: 'equip', slot }))
            ];
            e.emit('response_required', {
                playerId: player.id,
                responseType: 'zhiheng_selectCards',
                reason: '请选择要弃置的任意张牌（手牌/装备）',
                availableCards: allCards.map(c => c.toJSON ? c.toJSON() : { ...c }),
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const cardResp = await e.waitForResponse(player.id, 'zhiheng_selectCards', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            selectedCardIds = Array.isArray(cardResp.cardIds) ? cardResp.cardIds : (cardResp.cardId ? [cardResp.cardId] : []);
        }

        if (selectedCardIds.length === 0) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_cards_selected';
            return;
        }

        // P47 修复：暗双将亮将已由 activateSkill 入口统一处理，此处不再调用 checkAndRevealForSkill

        // 5. 弃置每张牌（手牌 → discardCard，装备 → discardCard({from:'equip'})）
        const discarded = [];
        const lostEquips = [];
        for (const cardId of selectedCardIds) {
            const handCard = player.handCards.find(c => c.id === cardId);
            if (handCard) {
                await e.discardCard(player, handCard, { reason: 'zhiheng' });
                discarded.push(handCard);
                continue;
            }
            const equipEntry = Object.entries(player.equipments || {}).find(([_, eq]) => eq && eq.id === cardId);
            if (equipEntry) {
                const [slot, equipCard] = equipEntry;
                lostEquips.push({ card: equipCard, slot });
                await e.discardCard(player, equipCard, { reason: 'zhiheng', from: 'equip' });
                discarded.push(equipCard);
            }
        }

        if (discarded.length === 0) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_cards_discarded';
            return;
        }

        // 7. 摸等量牌（P5 摸牌流程统一，2026-06-11：走 executeDraw 触发完整时点）
        const drawResult = await e.drawCardsAsync(player, discarded.length, {
            phase: 'skill',
            reason: 'zhiheng'
        });
        const drawn = drawResult.cards || [];

        e.log(`${e.getPlayerLogName(player)} 发动【制衡】，弃置 ${discarded.length}张牌并摸 ${drawn.length}张牌`, 'skill', {
            playerId: player.id,
            skill: 'zhiheng',
            discardedCount: discarded.length,
            drawnCount: drawn.length
        });

        // drawCardsAsync 内部已 emit('card_draw')

        // 8. emit equip_change（如果弃了装备）
        if (lostEquips.length > 0) {
            e.emit('equip_change', {
                playerId: player.id,
                slot: lostEquips[0].slot,
                card: null,
                oldEquip: lostEquips[0].card.toJSON ? lostEquips[0].card.toJSON() : lostEquips[0].card
            });
        }

        // 9. 设置 ctx.result，由 GameEngine.activateSkill 统一 emit skill_activated
        //    注意：限一次的 recordSkillUsed 由 GameEngine.activateSkill 末尾统一兜底
        //    P45 修复：不再在此处直接 emit skill_activated，避免重复 emit
        ctx.result = {
            success: true,
            discarded: discarded.map(c => c.toJSON ? c.toJSON() : c),
            drawnCards: drawn.map(c => c.toJSON ? c.toJSON() : c)
        };
    }

    /**
     * AI 决策（完美复刻 AIBrain.decideZhiheng）
     * 手牌 < 2 → 不发动
     * 手牌 >= 4 → 发动（multiplier 1.5）
     * 其他 → 发动（multiplier 1.0）
     */
    aiShouldActivate(player, context, gameState) {
        const e = this.engine;
        // 限一次检查
        const limitInfo = e.getSkillLimit('zhiheng');
        if (limitInfo && e.hasUsedSkillThisTurn(player.id, 'zhiheng', limitInfo.scope)) {
            return { activate: false, reason: 'already_used_this_turn' };
        }
        if (player.handCards.length < 2) {
            return { activate: false, reason: 'hand_cards_less_than_2' };
        }
        // 默认发动（multiplier >= 1.0）
        const reason = player.handCards.length >= 4 ? 'hand_cards_4_plus' : 'normal';
        return { activate: true, reason };
    }

    /**
     * AI 选择卡牌（修复 P0：原弃所有手牌，改为保留高价值牌，弃价值最低的牌）
     *
     * 策略：保留桃/无懈/闪等关键防御牌，弃置价值较低的牌
     * 数量：弃置手牌数的一半（向下取整，至少1张），保留一半
     * 特殊：手牌≤2时不弃（制衡至少需要弃1张才有意义，但手牌少时保留更安全）
     */
    aiSelectCard(player, candidates, context, gameState) {
        const handCards = player.handCards || [];
        if (handCards.length === 0) return [];

        // 弃置数量：手牌数的一半（向下取整，至少1张，最多手牌数-1）
        // 手牌≤2时不弃（保留），手牌3-4弃1张，手牌5-6弃2张，以此类推
        if (handCards.length <= 2) {
            // 手牌少时只弃最低价值的1张（制衡需弃至少1张才能摸）
            return this.pickLowestValueCards(handCards, player, 1, {
                evaluator: player,
                scenario: 'self_discard',
                phase: 'play',
                gameState
            });
        }
        const discardCount = Math.max(1, Math.floor(handCards.length / 2));
        // 使用统一卡牌价值评估系统：选价值最低的 discardCount 张
        // 走 pickLowestValueCards（self_discard 场景），技能修饰器可生效
        // （如苦肉+连弩联动时连弩价值提升，不会被制衡消耗）
        return this.pickLowestValueCards(handCards, player, discardCount, {
            evaluator: player,
            scenario: 'self_discard',
            phase: 'play',
            gameState
        });
    }

    /**
     * AI 选择目标（制衡无目标，返回 null）
     */
    aiSelectTarget(player, candidates, context, gameState) {
        return null;
    }
}

/**
 * 制衡技能元数据
 * 与 shared/skills.js 中的 zhiheng 元数据完全一致
 */
export const ZHIHENG_META = {
    id: 'zhiheng',
    name: '制衡',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'SELF',
    triggers: ['onActivateSkill'],  // 玩家主动发动技能时
    revealBehavior: 'prompt',
    maxUses: 1,  // 出牌阶段限一次
    description: '出牌阶段限一次，你可以弃置任意张牌，然后摸等量的牌。'
};
