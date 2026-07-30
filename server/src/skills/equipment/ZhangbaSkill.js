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
import { Utils } from '../../utils/Utils.js';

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

        // 0. 基础守卫：手牌 >= 2
        if (!player.handCards || player.handCards.length < 2) {
            ctx.cancelled = true;
            ctx.cancelReason = 'not_enough_cards';
            return { success: false, error: '丈八蛇矛需要 2 张手牌' };
        }

        // 1. 检查杀使用前置条件（复用统一接口：杀次数 + 攻击范围内有目标）
        // 注：丈八蛇矛是装备转换技，不用 _canUseShaNow（其"手牌中无杀"检查对丈八蛇矛不适用）
        const isOwnPlayPhase = (e.phase === 'play' && e.getCurrentPlayer().id === player.id);
        if (isOwnPlayPhase) {
            const shaCheck = this._checkShaPrerequisites(player);
            if (!shaCheck.canUse) {
                ctx.cancelled = true;
                ctx.cancelReason = shaCheck.reason;
                return { success: false, error: `杀使用前置条件不满足: ${shaCheck.reason}` };
            }
        }

        // 2. 选 2 张手牌（ctx.additionalData.cardIds 已有 → 直接用；否则 AI 走 aiSelectCard / 人类走询问）
        let cardsToRemove = [];
        if (cardIds.length >= 2) {
            for (const cid of cardIds) {
                const card = player.handCards.find(c => c.id === cid);
                if (card) cardsToRemove.push(card);
            }
        }
        if (cardsToRemove.length < 2) {
            // P50 修复：AI 路径内部选牌（与 WushengSkill 模式一致）
            // 之前直接 cancel 'not_enough_cards'，导致 AI 激活后必取消
            if (player.isAI) {
                const picked = this.aiSelectCard(player, player.handCards, {}, e.getGameState?.(player.id) || {});
                if (picked && picked.length >= 2) {
                    cardsToRemove = picked;
                }
            }
            // 人类玩家路径：可在此处补充 requestPlayerChoice 选牌（当前测试仅 AI，暂略）
        }
        if (cardsToRemove.length < 2) {
            ctx.cancelled = true;
            ctx.cancelReason = 'card_not_in_hand';
            return { success: false, error: '手牌不存在' };
        }

        // 3. 选目标（ctx.targets 已有 → 直接用；否则内部选攻击范围内存活目标）
        let target = targets[0];
        if (!target) {
            // P50 修复：AI / 无预选目标时内部选目标（与 WushengSkill 模式一致）
            // 之前直接 cancel 'no_target'，导致 AI 激活后必取消
            // 修复（2026-07-13）：复用 getValidShaTargets 公共辅助方法
            //   （含 canBeTargetedByCard 过滤，避免对空城诸葛亮发动后浪费手牌）
            const validTargets = this.getValidShaTargets(player);
            if (validTargets.length === 0) {
                ctx.cancelled = true;
                ctx.cancelReason = 'no_valid_target';
                return { success: false, error: '攻击范围内没有可用目标' };
            }
            // AI：选 hp 最低者（最大化击杀概率）；人类：暂取第一个（后续可扩展询问）
            if (player.isAI) {
                target = validTargets.sort((a, b) => a.hp - b.hp)[0];
            } else {
                target = validTargets[0];
            }
        }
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

        // 4. 日志 + 技能激活事件（在弃牌之前输出）
        //    第 35 批修复（2026-07-10）：日志移到 loseCardsFromHandAsync 之前，保证 afterCardDiscarded 时点触发的日志在弃牌日志之后
        const cardsDisplay = cardsToRemove.map(c => Utils.formatCard(c)).join('+');
        e.log(`${e.getPlayerLogName(player)} 发动【丈八蛇矛】，将${cardsDisplay}当【杀】使用`, 'skill', {
            playerId: player.id,
            skillId: 'zhangba',
            targetIds: [target.id]
        });

        // 5. 移除手牌 + 进弃牌堆（走统一入口 loseCardsFromHandAsync）
        //    必须在 useCard 之前执行，因为 useCard 虚拟牌分支不会消耗手牌
        await e.loseCardsFromHandAsync(player, cardsToRemove, {
            reason: 'use',
            destination: 'discard',
            silent: true
        });
        ctx.result = { success: true, usedAsSha: true };

        // 6. 构造虚拟杀（保留 2 张原卡信息 + 转化标识）
        //    修复（2026-07-28）：花色点数继承对齐官方规则，复用 Utils.deriveVirtualCardAttributes
        //    原实现：suit='special', rank=0, color='colorless'（全部丢失）— 违反官方规则
        //    修正：2 张任意手牌 → 按规则推导（同花色→继承，同点数→继承，同颜色→继承，不同→null）
        //    2 张原牌信息保存在 convertedCards 中（供日志/事件溯源）
        const convertedAttrs = Utils.deriveVirtualCardAttributes(cardsToRemove);
        const zhangbaCard = {
            key: 'sha',
            name: '杀',
            type: 'basic',
            suit: convertedAttrs.suit,     // 按规则推导（同花色→继承，不同→null）
            rank: convertedAttrs.rank,     // 按规则推导（同点数→继承，不同→null）
            id: 'zhangba_sha_' + Date.now(),
            isConvertedCard: true,
            convertedBy: 'zhangba',
            convertedCards: cardsToRemove.map(c => ({
                id: c.id, key: c.key, name: c.name, suit: c.suit, rank: c.rank
            })),
            color: convertedAttrs.color,   // 按规则推导（同颜色→继承，不同→null）
            toJSON() {
                return {
                    id: this.id, key: this.key, name: this.name, type: this.type,
                    suit: this.suit, rank: this.rank, color: this.color,
                    isConvertedCard: true, convertedBy: this.convertedBy,
                    convertedCards: this.convertedCards
                };
            }
        };

        // 7. 复用 useCard 统一入口完成完整流程（与酒诗虚拟牌模式一致）
        //    useCard 虚拟牌分支内部完成：
        //      - 跳过 useCardFromHand（虚拟牌不消耗手牌，源牌已在步骤 5 消耗）
        //      - beforeUseCard 时点 → executeCardEffect('sha') → executeSha
        //      - card_played/card_use 事件（统一事件格式，含 useAs/convertedBy 字段）
        //      - afterUseCard 时点
        //    原实现绕过 useCard 直接 emit card_played + executeSha + card_use，导致：
        //      (a) 缺失 beforeUseCard/afterUseCard 时点（影响部分技能联动）
        //      (b) card_played/card_use 事件缺失 useAs/convertedBy/effectiveCardName 字段
        //      (c) 无懈可击/卡牌效果失败回滚等流程缺失
        const useResult = await e.useCard(player.id, zhangbaCard.id, [target.id], {
            virtualCard: zhangbaCard,
            convertedBy: 'zhangba',
            actionType: 'use'
        });

        if (!useResult || useResult.success === false) {
            // useCard 失败时，2 张源牌已消耗无法回滚（与原实现一致：失败也消耗源牌）
            ctx.cancelled = true;
            ctx.cancelReason = useResult?.error || 'useCard_failed';
            return { success: false, error: useResult?.error || '丈八蛇矛使用失败' };
        }

        return useResult.result;
    }

    /**
     * AI 决策：手牌 >= 2 + 出牌阶段 + 杀次数未用尽 + 攻击范围内有存活目标 → 发动
     *
     * 复用 BaseSkill._checkShaPrerequisites（杀次数 + 目标检查统一接口），
     * 不用 _canUseShaNow 因为丈八蛇矛是"合牌出杀"装备技，玩家可能即便有真杀
     * 也想合牌出杀（保留真杀做防御）。
     *
     * 调用方（getAIResponse 'sha' 分支 / P1.3 后走 SkillRegistry.getAvailableShaCards）
     * 已先检查"是否有真杀"，进入 aiSelectCard 时玩家无真杀。
     *
     * P50 修复：原实现仅检查 handCards>=2 + hp>0，未检查杀次数/目标/阶段，
     * 导致 AI 在杀次数用尽或无可用目标时仍激活，onActivateSkill 取消，
     * 产生大量"取消发动【丈八蛇矛】"日志并提前结束出牌阶段。
     */
    aiShouldActivate(player, context, gameState) {
        // 基础守卫：手牌 >= 2 + 未濒死
        if (!player.handCards || player.handCards.length < 2 || player.hp <= 0) {
            return { activate: false, reason: 'preserve_hand' };
        }
        const e = this.engine;
        if (!e) return { activate: false, reason: 'no_engine' };

        // 必须是自己的出牌阶段
        const isOwnPlayPhase = (e.phase === 'play' && e.getCurrentPlayer()?.id === player.id);
        if (!isOwnPlayPhase) {
            return { activate: false, reason: 'not_play_phase' };
        }

        // 复用统一接口：杀次数 + 攻击范围内有目标
        // 注：不用 _canUseShaNow（它有"手牌中无真杀"检查，对丈八蛇矛不适用）
        const shaCheck = this._checkShaPrerequisites(player);
        if (!shaCheck.canUse) {
            return { activate: false, reason: shaCheck.reason };
        }

        return { activate: true, reason: 'zhangba_attack' };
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

        // 使用统一卡牌价值评估系统：选价值最低的 2 张手牌当杀
        // 走 pickLowestValueCards（self_discard 场景），技能修饰器可生效
        // （如苦肉+连弩联动时连弩价值提升，不会被选中消耗）
        return this.pickLowestValueCards(player.handCards, player, 2, {
            evaluator: player,
            scenario: 'self_discard',
            gameState
        });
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
