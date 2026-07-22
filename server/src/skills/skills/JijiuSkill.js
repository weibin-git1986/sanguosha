/**
 * JijiuSkill - 急救（华佗）
 *
 * 技能描述：你的回合外，你可以将一张红色牌当【桃】使用。
 * 技能类型：主动技 + **卡牌转换技能**（isConvert=true）
 * 触发时点：onDyingAskCard（濒死救援卡时点，与酒诗共用）
 *
 * 统一设计方案 B（2026-06-28 用户指示：采用统一技能类化路径）：
 * - 急救与酒诗走同一条 onDyingAskCard 时点路径
 * - 急救逻辑完全由 JijiuSkill 自包含处理（亮将+询问+选牌+视为桃+回血）
 * - DeathSystem 协议 C 通用 tao 弹窗不再内联急救逻辑
 * - 符合"技能自包含原则"——触发逻辑、效果逻辑均在技能类内
 *
 * 转换协议：
 *   - canConvert: 红色牌（红桃/方块）
 *   - getConvertTo: 'tao'（桃）
 *   - getConvertibleCards: 手牌 + 装备牌中红色非桃
 *
 * 限制（项目硬约束 2026-06-11 用户决定）：
 * - 回合外：currentPlayer.id !== player.id
 * - 红色牌（红桃/方块，非桃），含手牌 + 装备牌
 *
 * AI 策略（用户决定 2026-06-11）：
 * - **只在濒死目标是友方时发动**（保留自己的红色手牌）
 * - 濒死目标为自己时也发动（自救）
 * - 不救敌对濒死角色
 * - 友方判断用 `GameEngine.isAlly(player, dyingTarget)`（**身份派系**）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS, isRedCard } from '../BaseSkill.js';

// 红色花色（急救可转换）— 复用 shared 层 isRedCard 公共辅助函数（修复 Bug 11 时迁移）
// 旧实现：本地维护 RED_SUITS = new Set(['heart', 'diamond'])，与 DeathSystem 重复
// 新实现：直接调用 isRedCard，消除重复

export class JijiuSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.TRIGGER,  // 触发技：濒死时点触发，非出牌阶段主动发动
            triggers: ['onDyingAskCard']  // 统一设计方案 B：与酒诗共用濒死救援卡时点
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
        // 修复（2026-07-21 Bug 11）：复用 shared 层 isRedCard 公共辅助函数
        //   消除与 DeathSystem 的红色花色判断重复
        return isRedCard(card);
    }

    /** 获取该玩家手牌 + 装备牌中可被急救转换的牌（红色非桃） */
    getConvertibleCards(player) {
        if (!player) return [];
        const handCards = player.handCards || [];
        const equipCards = player.equipments ? Object.values(player.equipments).filter(e => e) : [];
        return [...handCards, ...equipCards].filter(c => this.canConvert(c, player));
    }

    /** 转换目标：桃（CARD_TEMPLATES key = 'tao'） */
    getConvertTo() {
        return 'tao';
    }

    // ============================================
    // 时点处理（统一设计方案 B）
    // ============================================

    /**
     * 濒死救援卡时点：急救发动逻辑
     *
     * DeathSystem.rescueDyingAsync 在濒死时通过 triggerTiming('onDyingAskCard') 路由调用：
     *   await e.triggerTiming('onDyingAskCard', { player, currentPlayer, dyingTarget, isSelf, isNotPlayerTurn })
     *
     * 流程（参考 GuicaiSkill.onJudgeOn 的 askAndPick 选牌模式）：
     *   1. 守卫检查（回合外 + 红色手牌 + 濒死目标）
     *   2. 暗双将亮将
     *   3. AI：askSkillUse 询问 + aiSelectCard 选牌
     *      人类：askAndPick 二合一选牌（选红色牌 = 决定发动 + 选哪张牌）
     *   4. 弃牌（loseCardsFromHandAsync）
     *   5. 视为桃 + emit card_conversion + emit skill_activated
     *   6. 回复濒死目标 1 点体力（HealSystem.healAsync）
     *
     * @param {object} ctx - 激活上下文
     *   - player: 发动技能的玩家
     *   - currentPlayer: 当前回合玩家
     *   - dyingTarget: 濒死角色
     *   - isSelf: 发动者是否是濒死角色
     *   - isNotPlayerTurn: 是否不是当前回合玩家的回合
     * @param {Player} player - 发动技能的玩家
     */
    async onDyingAskCard(ctx, player) {
        const e = this.engine;
        const currentPlayer = ctx.currentPlayer || e.getCurrentPlayer();
        const dyingTarget = ctx.dyingTarget || ctx.target;

        // 1. 濒死目标检查
        if (!dyingTarget || dyingTarget.isDead || dyingTarget.hp > 0) {
            return; // 濒死已解除
        }

        // 2. 限制：回合外（currentPlayer !== player）
        if (currentPlayer && currentPlayer.id === player.id) {
            return;
        }

        // 3. 限制：必须有红色手牌（非桃）
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) {
            return;
        }

        // 4. 暗双将亮将
        e.checkAndRevealForSkill(player, '急救');

        // 5. 询问发动 + 选牌
        let selectedCard;
        if (player.isAI) {
            // AI：先询问是否发动（AI 内部走 aiShouldActivate 决策），再用智能选牌
            const useJijiu = await e.askSkillUse(player, {
                responseType: 'jijiu',
                skillName: '急救',
                reason: `${e.getPlayerLogName(dyingTarget)}濒死，是否发动【急救】将红色牌当【桃】使用？`,
                sourcePlayerId: dyingTarget.id,
                extraEmitData: { dyingPlayerId: dyingTarget.id }
            });
            if (!useJijiu) return;
            selectedCard = this.aiSelectCard(player, convertibleCards);
        } else {
            // 人类玩家：askAndPick 二合一选牌（选红色牌 = 决定发动 + 选哪张牌）
            const pickResult = await e.askAndPick(player, {
                responseType: 'jijiu',
                skillName: '急救',
                reason: `${e.getPlayerLogName(dyingTarget)}濒死，请选择一张红色牌当作【桃】使用（或取消）`,
                sourcePlayerId: dyingTarget.id,
                pickFrom: 'card',
                extraEmitData: {
                    dyingPlayerId: dyingTarget.id,
                    availableCards: convertibleCards.map(c => c.toJSON ? c.toJSON() : c)
                }
            });
            if (!pickResult.used || !pickResult.cardId) return;
            // 从手牌 + 装备牌中查找选中牌（参考国色技能 GuoseSkill 的模式）
            const handCard = (player.handCards || []).find(c => c.id === pickResult.cardId);
            const equipCard = !handCard && player.equipments
                ? Object.values(player.equipments).find(c => c && c.id === pickResult.cardId)
                : null;
            selectedCard = handCard || equipCard;
            // 二次校验：选的牌必须是可转换的红色牌
            if (!selectedCard || !this.canConvert(selectedCard, player)) return;
        }

        if (!selectedCard) return;

        // 6. 走 useCard 统一入口（2026-07-21 修复 B1，对齐转化技统一模式）
        // 原实现：手动 loseCardsFromHandAsync/discardEquip + emit card_conversion/skill_activated + healAsync
        //   缺失 beforeUseCard/afterUseCard 时点、card_played/card_use 事件、useAs 转换日志
        // 修复：调用 useCard 走完整转化流程，与武圣/龙胆/国色手牌分支一致
        //   - useCard 转化分支输出"发动【急救】，将XX当【桃】使用"日志 + emit skill_activated
        //   - useCard 消耗源牌（手牌走 useCardFromHand，装备走 discardEquip，由 fromEquip 决定）
        //   - useCard 触发 beforeUseCard/afterUseCard 时点 + card_played/card_use 事件
        //   - useCard → executeCardEffect('tao') → executeTao → healAsync（透传 isDying）
        //   - isDying: true 让 healAsync 按"应急救濒死"模式回血（不按 maxHp 截断到 0）
        //   - skill: 'jijiu' 让 healAsync 日志/事件正确标注来源技能
        // 修复（2026-07-21 Bug 1）：增加 skipPhaseCheck: true
        //   根因：急救是回合外触发技，但 useCard 调用 canUseCard 时未透传 skipPhaseCheck，
        //         canUseCard 默认执行回合检查（player.id !== currentPlayer.id 时拒绝），
        //         导致急救在非自己回合调用 useCard 时被拦截，返回"不是你的回合"。
        //   修复：透传 skipPhaseCheck: true 跳过回合检查（与闪响应杀/酒诗自救同模式）。
        const fromEquip = !(player.handCards || []).includes(selectedCard);
        const useResult = await e.useCard(player.id, selectedCard.id, [dyingTarget.id], {
            useAs: 'tao',
            convertedBy: 'jijiu',
            isDying: true,
            skill: 'jijiu',
            fromEquip,
            skipPhaseCheck: true
        });

        // useCard 失败处理（如 beforeUseCard 被取消）：仅记录日志，不抛错
        if (!useResult || useResult.success === false) {
            e.log(`${e.getPlayerLogName(player)} 发动【急救】失败：${useResult?.error || '使用流程被取消'}`, 'skill', {
                playerId: player.id,
                skill: 'jijiu',
                error: useResult?.error
            });
        }
    }

    // ============================================
    // AI 决策
    // ============================================

    /**
     * AI 决策（用户决定 2026-06-11）：
     * - **只在濒死目标是友方时发动**（保留自己的红色手牌）
     * - 濒死目标为自己时也发动（自救）
     * - 不救敌对濒死角色
     * - 友方判断用 `GameEngine.isAlly(player, dyingTarget)`（**身份派系**）
     */
    aiShouldActivate(player, context, gameState) {
        const e = this.engine;
        const currentPlayer = e.getCurrentPlayer();
        // 修复（2026-07-21 Bug 11 P2）：直接读 context.dyingTarget（askSkillUse 已统一注入）
        //   原实现：`context?.dyingTarget || context?.source` 兼容读取（hack）
        //     原因是 askSkillUse 构建 context 时未设置 dyingTarget 字段
        //   修复：askSkillUse 现在自动从 extraEmitData.dyingPlayerId 解析 dyingTarget，
        //     技能类只读不补，符合"责权明确"原则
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
    behavior: SKILL_BEHAVIORS.TRIGGER,  // 触发技：濒死时点触发，非出牌阶段主动发动
    targetType: 'dying_player',
    triggers: ['onDyingAskCard'],  // 统一设计方案 B：与酒诗共用濒死救援卡时点
    revealBehavior: 'prompt',
    isConvert: true,  // 卡牌转换技能
    convertTo: 'tao',  // 转换目标：桃
    convertFilter: 'red',  // 转换过滤：红色牌
    isLordSkill: false,
    description: '你的回合外，你可以将一张红色牌当【桃】使用。'
};
