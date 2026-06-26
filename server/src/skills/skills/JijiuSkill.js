/**
 * JijiuSkill - 急救（华佗）
 *
 * 技能描述：你的回合外，你可以将一张红色牌当【桃】使用。
 * 技能类型：主动技 + **卡牌转换技能**（isConvert=true）
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 * 转换协议：
 *   - canConvert: 红色牌（红桃/方块）
 *   - getConvertTo: 'tao'（桃）
 *   - getConvertibleCards: 手牌中红色牌
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 旧实现 executeJijiu 是**协议占位**（仅 emit skill_activated 日志）
 * - 实际"红色→桃"是**纯客户端协议**（UI 看到红色手牌被 use 出去 + 显示"桃(急救)"）
 * - 新类化后**完整执行**：红色手牌 → useCardFromHand + hp += 1 + emit
 * - **不创建 virtualCard**（useCardFromHand 内部不关心 key 转换，直接 loseCardsFromHandAsync）
 * - **暗双将亮将**（revealBehavior='prompt'）
 *
 * 时点设计：
 * - 用 onActivateSkill（与 wusheng/qixi/guose/longdan 一致）
 * - GameEngine.rescueDyingAsync 在濒死时检查 `skillMigration.jijiu` + `hasPlayerSkill('jijiu')` 后
 *   路由到 SkillRegistry.dispatchTiming('onActivateSkill', ctx, player)
 * - ctx.skillId='jijiu' → JijiuSkill.onActivateSkill 执行
 *
 * 限制（项目硬约束 2026-06-11 用户决定）：
 * - 回合外：ctx.currentPlayerId !== player.id
 * - 出牌阶段外：ctx.phase !== 'phaseUse'（出牌阶段内时 currentPlayer === player）
 *   - 由于"回合外"已包含"出牌阶段外"（出牌阶段时 currentPlayer 就是 player），
 *     实际只需检查 currentPlayerId !== player.id
 *
 * AI 策略（用户决定 2026-06-11）：
 * - **只在濒死目标是友方时发动**（保留自己的红色手牌）
 * - 濒死目标为自己时也发动（自救）
 * - 不救敌对濒死角色
 *
 * 旧实现位置（已删，本类替换）：
 * - SkillExecutor.executeJijiu (SkillExecutor.js:1475-1494, 协议占位 → 删)
 * - GameEngine.rescueDyingAsync (line 2724-2727) 内联急救守卫 → **保留**（项目硬约束：需要保留 GameEngine 内的兼容代码）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='cardConvert' 是给 UI 用的，保留
 * - 服务端类化用 onActivateSkill
 * - 客户端需补"只在濒死目标是友方时"AI 策略（v2.md:102 旧实现"未分类"）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

// 红色花色（急救可转换）
const RED_SUITS = new Set(['heart', 'diamond']);

export class JijiuSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onDyingAskCard']  // 2026-06-11 第 8 批补正：濒死救援卡时点（非 onActivateSkill）
        }, engine);

        // 卡牌转换协议：急救是卡牌转换技能
        this._isConvert = true;
    }

    // ============================================
    // 卡牌转换协议（2026-06-10 设计）
    // ============================================

    /** 标记此技能为卡牌转换技能 */
    get isConvert() {
        return this._isConvert;
    }

    /** 急救转换条件：红色牌（红桃/方块） */
    canConvert(card, player) {
        if (!card) return false;
        // 桃本身优先于急救（已经有桃时直接用桃）
        if (card.key === 'tao') return false;
        // 酒不能当桃使用（酒只能自救，且只能作为【酒】使用）
        if (card.key === 'jiu') return false;
        const suit = card.suit;
        const color = card.color;
        // 兼容 suit/color 为字符串或对象两种情况
        const suitName = typeof suit === 'object' ? suit.name : suit;
        return RED_SUITS.has(suitName) || color === 'red';
    }

    /** 获取该玩家手牌中可被急救转换的牌（红色非桃） */
    getConvertibleCards(player) {
        if (!player || !player.handCards) return [];
        return player.handCards.filter(c => this.canConvert(c, player));
    }

    /** 转换目标：桃（CARD_TEMPLATES key = 'tao'） */
    getConvertTo() {
        return 'tao';
    }

    /**
     * 濒死救援卡时点：急救发动逻辑
     *
     * 在濒死流程中由 GameEngine 路由调用：
     *   await e.triggerTiming('onDyingAskCard', {
     *       player: player,
     *       currentPlayer: currentPlayer,
     *       dyingTarget: target,
     *       isSelf: player.id === target.id,
     *       isNotPlayerTurn: currentPlayer.id !== player.id
     *   });
     *
     * @param {object} ctx - 激活上下文
     *   - player: 发动技能的玩家
     *   - currentPlayer: 当前回合玩家
     *   - dyingTarget: 濒死角色
     *   - isSelf: 发动者是否是濒死角色
     *   - isNotPlayerTurn: 发动者是否在回合外
     * @param {Player} player - 发动技能的玩家
     */
    async onDyingAskCard(ctx, player) {
        const e = this.engine;
        const currentPlayer = ctx.currentPlayer || e.getCurrentPlayer();
        const dyingTarget = ctx.dyingTarget || ctx.target;

        if (!dyingTarget || dyingTarget.isDead || dyingTarget.hp > 0) {
            return; // 濒死已解除
        }

        // 1. 限制：回合外 + 出牌阶段外（项目硬约束 2026-06-11）
        //    出牌阶段时 currentPlayer === player，所以 "currentPlayer.id !== player.id" 已经包含 "非出牌阶段"
        const isNotPlayerTurn = currentPlayer && currentPlayer.id !== player.id;
        if (!isNotPlayerTurn) {
            // 在自己回合内（包含出牌阶段）不能发动急救
            return;
        }

        // 2. 检查红色手牌（在亮将之前，避免无意义亮将）
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_red_cards';
            return;
        }

        // 3. 暗双将亮将
        e.checkAndRevealForSkill(player, '急救');

        // 4. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useJijiu = true;
        if (!ctx.additionalData?.confirmed) {
            useJijiu = await e.askSkillUse(player, {
                responseType: 'jijiu',
                skillName: '急救',
                reason: `${dyingTarget.id === player.id ? '你濒死' : `${dyingTarget.name || dyingTarget.id}濒死`}，是否发动【急救】将一张红色牌当【桃】使用？`,
                extraEmitData: { dyingPlayerId: dyingTarget.id }
            });
        }
        if (!useJijiu) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 5. 选一张红色手牌
        let selectedCard = null;
        if (ctx.additionalData?.cardId) {
            selectedCard = convertibleCards.find(c => c.id === ctx.additionalData.cardId);
        }
        if (!selectedCard) {
            e.emit('response_required', {
                playerId: player.id,
                responseType: 'jijiu_selectCard',
                reason: '【急救】：请选择一张红色手牌当【桃】使用',
                availableCards: convertibleCards.map(c => ({ id: c.id, suit: c.suit, rank: c.rank, name: c.name })),
                timeout: e.TIMEOUT_CONFIG?.COUNTDOWN_TIMES?.DEFAULT
            });
            const cardResp = await e.waitForResponse(player.id, 'jijiu_selectCard', e.TIMEOUT_CONFIG?.RESPONSE_TIMEOUTS?.DEFAULT);
            selectedCard = convertibleCards.find(c => c.id === cardResp.cardId) || convertibleCards[0];
        }
        if (!selectedCard) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_card_selected';
            return;
        }

        // 6. log + emit（标记急救技能激活）
        e.log(`${e.getPlayerLogName(player)} 发动【急救】，将【${selectedCard.name}】当作【桃】使用`, 'skill', {
            playerId: player.id,
            skill: 'jijiu',
            targetId: dyingTarget.id,
            sourceCard: { id: selectedCard.id, name: selectedCard.name, suit: selectedCard.suit, rank: selectedCard.rank }
        });
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jijiu',
            result: {
                success: true,
                triggered: true,
                isConvert: true,
                targetId: dyingTarget.id,
                sourceCardId: selectedCard.id,
                convertedTo: 'tao',
                isSelf: ctx.isSelf
            }
        });

        // 7. 卡牌转换：红色手牌 → 桃（不走 useCardFromHand，因为 useCardFromHand 只是 loseCardsFromHandAsync）
        //    直接走 loseCardsFromHandAsync + 触发 card_conversion 事件
        await e.loseCardsFromHandAsync(player, [selectedCard], {
            reason: 'jijiu',
            destination: 'discard'
        });

        // 8. emit card_conversion 事件（让客户端 UI 知道是"急救"转换）
        e.emit('card_conversion', {
            playerId: player.id,
            fromSkill: 'jijiu',
            sourceCardId: selectedCard.id,
            asCard: {
                key: 'tao',
                name: '桃',
                type: 'basic',
                suit: typeof selectedCard.suit === 'object' ? selectedCard.suit.name : selectedCard.suit,
                rank: selectedCard.rank,
                isVirtual: true,
                fromSkill: 'jijiu',
                originalCardId: selectedCard.id
            }
        });

        // 9. 回复濒死目标 1 点体力（统一调 HealSystem.healAsync）
        //    第 31 批 P31b（2026-06-15）：不再硬编码 dyingTarget.hp += 1 + emit('heal') + log
        await e.healSystem.healAsync(dyingTarget, player, 1, {
            reason: 'jijiu',
            skill: 'jijiu',
            isDying: true,
            isVirtual: true,
            skipLog: true
        });

        // 10. 记录技能使用
        const jijiuLimit = e.getSkillLimit('jijiu');
        if (jijiuLimit) {
            e.recordSkillUsed(player.id, 'jijiu', jijiuLimit.scope);
        }
    }

    /**
     * AI 决策（用户决定 2026-06-11）：
     * - **只在濒死目标是友方时发动**（保留自己的红色手牌）
     * - 濒死目标为自己时也发动（自救）
     * - 不救敌对濒死角色
     * - 友方判断用 `GameEngine.isAlly(player, dyingTarget)`（**身份派系**，2026-06-11 新增基础接口）
     *   - 不再用 optional chaining 兜底（之前是 bug：e.isAlly 不存在时 AI 完全失效）
     */
    aiShouldActivate(player, context, gameState) {
        const e = this.engine;
        const currentPlayer = e.getCurrentPlayer();
        const dyingTarget = context?.dyingTarget;

        // 1. 红色手牌检查
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) {
            return { activate: false, reason: 'no_red_card' };
        }

        // 2. 限制：回合外
        if (currentPlayer && currentPlayer.id === player.id) {
            return { activate: false, reason: 'in_own_turn' };
        }

        // 3. 濒死目标检查
        if (!dyingTarget || dyingTarget.isDead || dyingTarget.hp > 0) {
            return { activate: false, reason: 'no_dying_target' };
        }

        // 4. 友方判断：濒死目标是自己 → 救（优先级最高）；濒死目标是友方 → 救；濒死目标是敌对 → 不救
        //   注意：isSelf 判断必须在 isAlly 之前，因为 isAlly 可能因为同 faction 误判
        //   2026-06-11 第 8 批补正：用 GameEngine.isAlly（基础接口，**已新增**）
        const isSelf = dyingTarget.id === player.id;
        if (isSelf) {
            return { activate: true, reason: 'self_rescue' };
        }
        if (e.isAlly(player, dyingTarget)) {
            return { activate: true, reason: 'rescue_ally' };
        }

        // 5. 敌对濒死 → 不发动（保留红色手牌）
        return { activate: false, reason: 'preserve_red_cards_against_enemy' };
    }

    /**
     * AI 选择卡牌（默认第一张可转换的红色牌）
     */
    aiSelectCard(player, candidates, context, gameState) {
        const convertibleCards = this.getConvertibleCards(player);
        return convertibleCards[0] || null;
    }
}

/**
 * 急救技能元数据
 * 与 shared/skills.js 中的 jijiu 元数据完全一致
 */
export const JIJIU_META = {
    id: 'jijiu',
    name: '急救',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'dying_player',
    triggers: ['onDyingAskCard'],  // 2026-06-11 第 8 批补正：濒死救援卡时点
    revealBehavior: 'prompt',
    isConvert: true,  // 卡牌转换技能
    convertTo: 'tao',  // 转换目标：桃
    convertFilter: 'red',  // 转换过滤：红色牌
    isLordSkill: false,
    description: '你的回合外，你可以将一张红色牌当【桃】使用。'
};
