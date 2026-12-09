/**
 * QixiSkill - 奇袭（甘宁）
 *
 * 技能描述：你可以将一张黑色牌当【过河拆桥】使用。
 * 技能类型：主动技 + **卡牌转换技能**（isConvert=true）
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 * 转换协议：
 *   - canConvert: 黑色牌（♠/♣ spade/club）
 *   - getConvertTo: 'guohe'（过河拆桥）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复用 e.executeGuohe 实现"等同于使用过河拆桥"的效果
 * - 旧实现是**协议占位**（executeQixi 返回 canConvert=true, convertTo='guohe'），
 *   实际过河拆桥效果在客户端 UI 完成
 * - 新类化后**完整执行**过河拆桥效果（不依赖客户端）
 * - 卡牌转换协议 3 个接口全部重写（isConvert=true, canConvert, getConvertibleCards, getConvertTo）
 * - AI 决策完美复刻 AIBrain.decideQixi
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动技能时，与苦肉/青囊共用）
 * - 客户端 trigger 字段是 'cardConvert'（保留给 UI 用）
 * - 服务端类化用 onActivateSkill（与"出牌阶段主动技"语义一致）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.qixi 开关切换）：
 * - SkillExecutor.executeQixi (SkillExecutor.js:1475-, 协议占位)
 * - SkillExecutor.SKILL_CONVERT_MAP (SkillExecutor.js:3205, 'qixi' → guohe)
 * - AIBrain.decideQixi (AIBrain.js:861-880)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='cardConvert' 是给 UI 用的，保留
 * - 服务端类化用 onActivateSkill
 * - 客户端需添加 isConvert/canConvert/getConvertibleCards/getConvertTo 对应实现
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

export class QixiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动技能时
        }, engine);

        // 卡牌转换协议：奇袭是卡牌转换技能
        this._isConvert = true;
    }

    // ============================================
    // 卡牌转换协议（2026-06-10 设计）
    // ============================================

    /** 标记此技能为卡牌转换技能 */
    get isConvert() {
        return this._isConvert;
    }

    /** 奇袭转换条件：黑色牌（♠/♣） */
    canConvert(card, player) {
        if (!card) return false;
        const suit = card.suit;
        return suit === 'spade' || suit === 'club';
    }

    /** 获取该玩家手牌中可被奇袭转换的牌（黑色牌） */
    getConvertibleCards(player) {
        if (!player || !player.handCards) return [];
        return player.handCards.filter(c => this.canConvert(c, player));
    }

    /** 转换目标：过河拆桥 */
    getConvertTo() {
        return 'guohe';
    }

    /**
     * 玩家主动发动技能时点：奇袭发动逻辑
     * 完美复用 e.executeGuohe 实现"等同于使用过河拆桥"的效果
     *
     * @param {object} ctx - 激活上下文 { player, skillId, targets, additionalData, sourceCard, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onActivateSkill(ctx, player) {
        // 仅处理奇袭
        if (ctx.skillId !== 'qixi') return;

        const e = this.engine;

        // 1. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useQixi = true;
        if (!ctx.additionalData?.confirmed) {
            useQixi = await e.askSkillUse(player, {
                responseType: 'qixi',
                skillName: '奇袭',
                reason: `是否发动【奇袭】？将一张黑色牌当【过河拆桥】使用`
            });
        }
        if (!useQixi) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 2. 获取可转换的牌（黑色牌）
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) {
            // 没有黑色牌可转换（理论上 askSkillUse 前已检查，这里是兜底）
            e.log(`${e.getPlayerLogName(player)} 没有黑色牌可发动【奇袭】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'no_black_cards';
            return;
        }

        // 3. 选一张黑色手牌（ctx.sourceCard 已选 或 客户端 additionalData 已选 或 玩家再选）
        // 客户端 activateConvertSkill 通过 useSkill.additionalData.cardId 上报已选源牌，
        // 若无 fallback 会重复弹 qixi_selectCard，且客户端此时已清空技能状态 → 超时
        const providedCardId = ctx.additionalData?.cardId
            || (Array.isArray(ctx.additionalData?.cardIds) ? ctx.additionalData.cardIds[0] : null);
        let selectedCard = ctx.sourceCard
            || (providedCardId ? convertibleCards.find(c => c.id === providedCardId) : null);
        if (!selectedCard || !this.canConvert(selectedCard, player)) {
            // 玩家选择黑色手牌
            e.emit('response_required', {
                playerId: player.id,
                responseType: 'qixi_selectCard',
                reason: '请选择一张黑色牌当【过河拆桥】使用',
                availableCards: convertibleCards.map(c => ({ id: c.id, suit: c.suit, rank: c.rank, name: c.name })),
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const cardResp = await e.waitForResponse(player.id, 'qixi_selectCard', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            selectedCard = convertibleCards.find(c => c.id === cardResp.cardId) || convertibleCards[0];
        }

        // 4. 选目标（ctx.targets[0] 已选 或 玩家再选）
        // 统一走 selectSkillTarget 入口（包装 requestPlayerChoice）：
        //   - AI 玩家：调用 aiSelectTarget（已含 isEnemy 过滤）
        //   - 人类玩家：emit + waitForResponse + parseResponse
        //   之前用 emit + waitForResponse 绕过统一入口，AI 不响应导致 fallback validTargets[0]
        //   可能选到盟友（如甘宁对盟友张角使用过河拆桥）
        let target = ctx.targets?.[0];
        if (!target) {
            // Bug2 修复（2026-07-27）：复用 getValidTrickTargets 公共方法
            //   根因：原仅用 `!p.isDead && p.id !== player.id` 过滤，绕过 canBeTargetedByCard
            //   导致对帷幕/谦逊等锁定技目标发动后被 useCard 兜底拒绝，产生回滚开销
            //   修复：复用 BaseSkill.getValidTrickTargets（内部走 GameEngine.getValidTargets
            //   统一入口，含距离+锁定技+延时同名过滤），与武圣/龙胆的 getValidShaTargets 对称
            const validTargets = this.getValidTrickTargets(player, 'guohe', selectedCard);
            if (validTargets.length === 0) {
                e.log(`${e.getPlayerLogName(player)} 没有可使用【过河拆桥】的目标`, 'skill', {
                    playerId: player.id, skill: 'qixi', cancelled: true
                });
                ctx.cancelled = true;
                ctx.cancelReason = 'no_valid_target';
                return;
            }
            target = await this.selectSkillTarget(player, ctx, 'qixi_selectTarget', validTargets, {
                reason: '请选择【过河拆桥】的目标'
            });
        }

        if (!target) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_target_selected';
            return;
        }

        // 5. 复用 useCard 统一入口完成完整流程（与武圣一致）
        //    useCard 内部完成：useAs 转换日志 → beforeUseCard 时点 → useCardFromHand 消耗源牌
        //    → executeCardEffect('guohe') → 触发 executeGuohe → card_played/card_use 事件 → afterUseCard 时点
        //    原实现绕过 useCard 直接调 useCardFromHand + executeGuohe，导致：
        //      (a) 缺失 beforeUseCard/afterUseCard 时点（影响部分技能联动）
        //      (b) 缺失 card_played/card_use 事件中 useAs/convertedBy/effectiveCardName 字段
        //      (c) 无懈可击询问被跳过（过河拆桥是 needWuxie 卡牌）
        const useResult = await e.useCard(player.id, selectedCard.id, [target.id], {
            useAs: 'guohe',
            convertedBy: 'qixi'
        });

        if (!useResult || useResult.success === false) {
            ctx.cancelled = true;
            ctx.cancelReason = useResult?.error || 'useCard_failed';
            return;
        }

        // 6. 设置结果（useCard 已处理日志/emit，此处仅传结果给 activateSkill）
        ctx.result = {
            success: true,
            convertTo: 'guohe',
            targetId: target.id,
            sourceCard: selectedCard.toJSON ? selectedCard.toJSON() : { id: selectedCard.id, name: selectedCard.name },
            guoheResult: useResult.result,
            useCardResult: useResult
        };
    }

    /**
     * AI 决策（完美复刻 AIBrain.decideQixi）
     * 选可转换的黑色牌（第一张）+ 选最优目标（按手牌/装备/判定牌数排序）
     */
    aiShouldActivate(player, context, gameState) {
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) {
            return { activate: false, reason: 'no_black_card' };
        }
        // 修复 P0：原有可拆目标检查未过滤敌我，可能拆友军牌
        const players = (gameState?.players) || (this.engine?.players) || [];
        const hasDismantleTarget = players.some(p =>
            !p.isDead && p.id !== player.id &&
            this.isEnemy(player, p) &&
            ((p.handCards && p.handCards.length > 0) ||
             (p.equipments && (p.equipments.weapon || p.equipments.armor ||
              p.equipments.horseMinus || p.equipments.horsePlus)) ||
             (p.judgeCards && p.judgeCards.length > 0))
        );
        if (!hasDismantleTarget) {
            return { activate: false, reason: 'no_dismantle_target' };
        }
        return { activate: true, reason: 'have_black_card' };
    }

    /**
     * AI 选择卡牌（选价值最低的黑色牌）
     */
    aiSelectCard(player, candidates, context, gameState) {
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) return null;
        // 修复 P2：原取第一张，改为选价值最低的
        // 走 player 的技能修饰器（self_discard 场景：把黑牌当过河拆桥使用，相当于消耗这张牌）
        const lowest = this.pickLowestValueCards(convertibleCards, player, 1, {
            evaluator: player,
            scenario: 'self_discard',
            gameState
        });
        return lowest[0] || convertibleCards[0];
    }

    /**
     * AI 选择目标（按手牌数降序选敌人）
     */
    aiSelectTarget(player, candidates, context, gameState) {
        if (!candidates || candidates.length === 0) return null;
        // 修复 P0：原未过滤敌我，可能选友军
        const enemies = candidates.filter(p => this.isEnemy(player, p));
        if (enemies.length === 0) return null;
        const sorted = [...enemies].sort((a, b) => (b.handCards?.length || 0) - (a.handCards?.length || 0));
        return sorted[0];
    }
}

/**
 * 奇袭技能元数据
 * 与 shared/skills.js 中的 qixi 元数据完全一致
 */
export const QIXI_META = {
    id: 'qixi',
    name: '奇袭',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'OTHER',
    triggers: ['onActivateSkill'],  // 玩家主动发动技能时
    revealBehavior: 'prompt',
    isConvert: true,  // 卡牌转换技能
    convertTo: 'guohe',  // 转换目标：过河拆桥
    convertFilter: 'black',  // 转换过滤：黑色牌
    description: '你可以将一张黑色牌当【过河拆桥】使用。'
};
