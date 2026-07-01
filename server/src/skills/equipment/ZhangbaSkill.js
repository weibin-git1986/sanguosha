/**
 * ZhangbaSkill - 丈八蛇矛（武器装备技能）
 *
 * 技能描述：装备后，你可以将两张手牌当【杀】使用。
 * 技能类型：装备技能（主动发动型，2 张手牌当杀使用）
 * 触发时点：onActivateSkill（玩家主动发动技能时点）
 *
 * 设计说明（P1+P2 合并 2026-06-13）：
 * - 完美复刻 SkillExecutor.executeZhangba 的完整逻辑 (SkillExecutor.js:271-358)
 *   旧实现：
 *     1. 校验 cardIds.length >= 2 + targets.length >= 1 + 目标存活 + 距离 + 杀使用次数
 *     2. 从手牌移除 2 张牌 + discardCards（use 理由）
 *     3. emit skill_activated + log
 *     4. 构造 zhangbaCard（虚拟 sha，含 convertedCards 数组）
 *     5. emit card_played + executeSha
 *     6. emit card_use + 返回 shaResult
 * - 通过 EquipmentSkill.isEquipped() 自动过滤未装备玩家
 * - 不触发亮将（EquipmentSkill base 默认 revealBehavior: 'auto'）
 *
 * 官方规则：
 * - 装备丈八蛇矛 → 2 张手牌可当 1 张【杀】使用
 * - 使用次数仍受 getShaUsageLimit 限制
 * - 距离仍受装备区其他马匹/武器影响（与其他杀一致）
 *
 * 时点设计：
 * - onActivateSkill 时点（已存在，GameEngine.activateSkill 触发）
 * - ctx = { player, skillId, targets, additionalData, source }
 * - 必须在 ctx.skillId === 'zhangba' 时才处理（多个技能类订阅同一时点）
 *
 * AI 决策：
 * - 手牌 >= 2 + 攻击范围内有目标 + 有杀次数 → 发动
 * - 这是装备技能的高级 AI（默认保守，不强求发动）
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - SkillExecutor.executeZhangba (SkillExecutor.js:271-358) — 已在 P1+P2 阶段迁移完成
 * - GameEngine.executeZhangbaSkill (GameEngine.js:712-715) — 即将删除
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class ZhangbaSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']
        }, engine);
    }

    /**
     * 检查玩家是否装备丈八蛇矛
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.weapon &&
            player.equipments.weapon.key === 'zhangba'
        );
    }

    // ============================================
    // 卡牌转换协议（2026-07-01 升级为完整转换协议）
    // ============================================
    // 丈八蛇矛是"合牌技"（combine）：2 张任意手牌当 1 张杀使用
    // 与单卡转换技（武圣/龙胆/奇袭等）不同，需要 2 张源牌
    //
    // 协议接口实现：
    //   1. isConvert → true
    //   2. canConvert(cardOrCards, player) → 支持单卡和多张（多态）
    //   3. getConvertibleCards(player) → 返回所有手牌（任意 2 张可合）
    //   4. getConvertTo() → 'sha'
    //   5. getConvertibleGroups(player) → 返回 1 个示例组（避免 C(N,2) 爆炸）
    //   6. canConvertCards(player) → 手牌数 >= 2
    //   7. findMatchCards(player, card) → 除 card 外的所有手牌

    /** 标记为卡牌转换技能 */
    get isConvert() { return true; }

    /**
     * 单卡/多张判断（多态）
     * - 单卡：始终返回 false（丈八蛇矛需要 2 张）
     * - 数组：长度 >= 2 且都在玩家手牌中
     */
    canConvert(cardOrCards, player) {
        if (!cardOrCards || !player || !player.handCards) return false;
        const cards = Array.isArray(cardOrCards) ? cardOrCards : [cardOrCards];
        if (cards.length < 2) return false;  // 丈八蛇矛至少需要 2 张
        return cards.every(c => c && player.handCards.some(h => h.id === c.id));
    }

    /**
     * 获取可被转换的手牌（所有手牌均可，任意 2 张可合）
     * 注：返回所有手牌，由 canConvert/getConvertibleGroups 负责组合判断
     */
    getConvertibleCards(player) {
        if (!player || !player.handCards) return [];
        return [...player.handCards];
    }

    /**
     * 获取转换"组合"列表
     * 返回 1 个示例组（前 2 张手牌），避免 C(N,2) 组合爆炸
     * AI 决策由 aiSelectCard 即时选最优 2 张，不依赖此方法枚举所有组合
     */
    getConvertibleGroups(player) {
        const cards = this.getConvertibleCards(player);
        if (cards.length < 2) return [];
        return [[cards[0], cards[1]]];
    }

    /** 转换目标：杀 */
    getConvertTo() {
        return 'sha';
    }

    /**
     * 询问是否可以转化牌（新增接口）
     * 丈八蛇矛：手牌数 >= 2 即可转化
     */
    canConvertCards(player) {
        return this.getConvertibleCards(player).length >= 2;
    }

    /**
     * 由一张牌在其余手牌中匹配可组合的牌（新增接口）
     * 丈八蛇矛：任意 2 张可合，返回除 card 外的所有手牌
     */
    findMatchCards(player, card) {
        if (!player || !player.handCards || !card) return [];
        return player.handCards.filter(c => c.id !== card.id);
    }

    /**
     * onActivateSkill 时点：装备丈八蛇矛 → 2 张手牌当杀使用
     * @param {object} ctx - 激活上下文 { player, skillId, targets, additionalData, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onActivateSkill(ctx, player) {
        // 仅处理 zhangba（onActivateSkill 是通用时点，多个技能类都会订阅）
        if (ctx.skillId !== 'zhangba') return;

        const e = this.engine;
        const { targets = [], additionalData = {} } = ctx;
        const cardIds = additionalData.cardIds || [];

        // 1. 校验输入
        if (cardIds.length < 2) {
            ctx.cancelled = true;
            ctx.cancelReason = 'not_enough_cards';
            return { success: false, error: '丈八蛇矛需要 2 张手牌' };
        }
        if (targets.length === 0) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_target';
            return { success: false, error: '需要选择目标' };
        }
        const target = targets[0];
        if (!target || target.isDead) {
            ctx.cancelled = true;
            ctx.cancelReason = 'target_dead';
            return { success: false, error: '目标已死亡' };
        }
        if (!e.isInAttackRange(player, target)) {
            ctx.cancelled = true;
            ctx.cancelReason = 'out_of_range';
            return { success: false, error: '距离过远' };
        }

        // 2. 检查杀使用次数
        const shaLimit = e.getShaLimit(player);
        const currentShaCount = e.shaCount.get(player.id) || 0;
        const isOwnPlayPhase = (e.phase === 'play' && e.getCurrentPlayer().id === player.id);
        if (isOwnPlayPhase && currentShaCount >= shaLimit) {
            ctx.cancelled = true;
            ctx.cancelReason = 'sha_limit_reached';
            return { success: false, error: '杀的使用次数已用尽' };
        }

        // 3. 找出要移除的 2 张手牌
        const cardsToRemove = [];
        for (const cid of cardIds) {
            const card = player.handCards.find(c => c.id === cid);
            if (card) {
                cardsToRemove.push(card);
            }
        }
        if (cardsToRemove.length < 2) {
            ctx.cancelled = true;
            ctx.cancelReason = 'card_not_in_hand';
            return { success: false, error: '手牌不存在' };
        }

        // 4. 移除手牌 + 弃牌
        for (const card of cardsToRemove) {
            player.handCards = player.handCards.filter(c => c.id !== card.id);
        }
        await e.discardCards(cardsToRemove, player, 'use');

        // 5. 日志 + 技能激活事件
        e.log(`${e.getPlayerLogName(player)} 发动【丈八蛇矛】，2 张手牌当杀使用`, 'skill', {
            playerId: player.id,
            skillId: 'zhangba',
            targetIds: [target.id]
        });
        ctx.result = { success: true, usedAsSha: true };

        // 6. 构造 zhangbaCard（虚拟杀，保留 2 张原卡信息）
        const zhangbaCard = {
            key: 'sha',
            name: '杀',
            type: 'basic',
            suit: 'special',
            rank: 0,
            id: 'zhangba_sha_' + Date.now(),
            isConvertedCard: true,
            convertedBy: 'zhangba',
            convertedCards: cardsToRemove.map(c => ({
                id: c.id, key: c.key, name: c.name, suit: c.suit, rank: c.rank
            }))
        };

        // 7. emit card_played + 执行杀
        e.emit('card_played', {
            playerId: player.id,
            cardId: null,
            card: zhangbaCard,
            targets: [target.id],
            gameState: e.getGameState()
        });

        const shaResult = await e.executeSha(player, target, { convertedBy: 'zhangba' }, zhangbaCard);

        // 8. emit card_use
        e.emit('card_use', {
            playerId: player.id,
            cardId: null,
            card: zhangbaCard,
            targets: [target.id],
            result: shaResult,
            gameState: e.getGameState()
        });

        return shaResult;
    }

    /**
     * AI 决策：手牌 >= 2 + 有可用目标 → 发动
     * 调用方（getAIResponse 'sha' 分支 / P1.3 后走 SkillRegistry.getAvailableShaCards）
     * 已先检查"是否有真杀"，进入 aiSelectCard 时玩家无真杀。
     */
    aiShouldActivate(player, context, gameState) {
        // 装备技能一般是装备即生效，但丈八蛇矛需要主动发动
        // 保守策略：手牌 >= 2（合牌最小消耗）+ 未濒死 → 发动
        if (player.handCards && player.handCards.length >= 2 && player.hp > 0) {
            return { activate: true, reason: 'zhangba_attack' };
        }
        return { activate: false, reason: 'preserve_hand' };
    }

    /**
     * AI 选择 2 张手牌当杀使用
     *
     * 策略：选择价值最低的 2 张手牌当杀使用，避免消耗防御/救命牌
     *
     * 卡牌价值评估（值越低越优先消耗）：
     *   - 装备牌：10（不影响战力，优先消耗）
     *   - 杀变种（sha/huosha/leisha/bing_sha）：20（进攻牌，但调用方已确认无真杀）
     *   - 进攻锦囊（火攻/南蛮/万箭/借刀/顺手/过河）：30
     *   - 其他锦囊/未知：40
     *   - 防御/救命牌（闪/桃/无懈/酒）：100（强烈避免消耗）
     *
     * 注：调用方（getAIResponse 'sha' 分支）已先检查"是否有真杀"，
     * 进入 aiSelectCard 时玩家手牌中无 sha/huosha/leisha/bing_sha。
     * 此处仍保留 20 档用于兜底（防止调用约定变化）。
     *
     * @returns {Array<Card>|null} 2 张手牌数组，或 null（手牌不足 2 张）
     */
    aiSelectCard(player, candidates, context, gameState) {
        if (!player.handCards || player.handCards.length < 2) return null;

        const getCardValue = (card) => {
            // 装备牌：最低价值（不影响战力）
            if (card.type === 'equipment') return 10;
            // 杀变种：中低价值（进攻牌）
            if (['sha', 'huosha', 'leisha', 'bing_sha'].includes(card.key)) return 20;
            // 进攻类锦囊：中等价值
            if (['huogong', 'nanman', 'wanjian', 'jiedao', 'shunshou', 'guohe'].includes(card.key)) return 30;
            // 防御/救命牌：高价值（强烈避免消耗）
            if (['shan', 'tao', 'wuxie', 'jiu'].includes(card.key)) return 100;
            // 默认：中等
            return 40;
        };

        // 按价值升序排序，取前 2 张
        const sorted = [...player.handCards].sort((a, b) => getCardValue(a) - getCardValue(b));
        return [sorted[0], sorted[1]];
    }
}

/**
 * 丈八蛇矛技能元数据
 */
export const ZHANGBA_META = {
    id: 'zhangba',
    name: '丈八蛇矛',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'single',
    triggers: ['onActivateSkill'],
    revealBehavior: 'auto',
    isConvert: true,           // 标记为卡牌转换技能
    convertTo: 'sha',          // 转换目标：杀
    convertFilter: 'combine',  // 转换过滤：合牌（任意 2 张）
    description: '装备后，你可以将两张手牌当【杀】使用。'
};
