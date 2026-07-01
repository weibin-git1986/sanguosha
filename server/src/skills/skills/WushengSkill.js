/**
 * WushengSkill - 武圣（关羽）
 *
 * 技能描述：你可以将红色牌当【杀】使用或打出。
 * 技能类型：主动技（卡牌转换协议）
 * 触发时点：onActivateSkill（玩家主动发动）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 第 3 个 isConvert=true 技能（已有 Qixi/Guose 经验）
 * - **全支持"使用或打出"**（用户决定 2026-06-10）
 * - **asCard 虚拟卡**（用户决定 2026-06-10，[v2.md:229](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L229)）
 * - 4 个标准协议接口：isConvert / canConvert / getConvertibleCards / getConvertTo
 * - 主动当杀使用：onActivateSkill 时点（与 Qixi/Guose 一致）
 * - 响应时打出（如响应南蛮入侵用红牌当杀）：由 ShanResponseSystem._askHandSha 步 4 手牌出杀
 *   流程支持，AI 走 getAIResponse 返 convertedBy='wusheng'，人类玩家走
 *   GameResponseDialog.js UI 把红牌加进响应候选。**不需要**在 producingSha 时点挂监听器
 *   （步 3 是给"出虚拟杀不消耗手牌"用的，武圣是消耗手牌的转换，走步 4）
 *   详情见 P32a 批次（2026-06-15）— 旧 TODO 标记已清理
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动，已存在 skillMigration 守卫）
 * - GameEngine.handleTimingOnActivateSkill 已支持路由
 *
 * AI 决策（默认：可用红色当杀时优先用红色当杀）
 * 旧实现：GameEngine.js:3500-3540 协议占位（仅返 canRespondWith，不真正转换）
 * 新实现：完整协议 + 主动使用路径
 *
 * 旧实现位置（保留作为兜底）：
 * - GameEngine.getAIResponse (GameEngine.js:3500-3540) 协议占位
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'，isConvert=true
 * - 服务端类化用 onActivateSkill
 * - 客户端 handleWusheng 旧实现"直接改 card.key 错"（项目审核 v2.md 标记），新类用 asCard 修复
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

// 红色花色（武圣可转换）
const RED_SUITS = new Set(['heart', 'diamond']);

export class WushengSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动
        }, engine);
    }

    /**
     * 卡牌转换协议：标记技能具备转换能力
     */
    get isConvert() { return true; }

    /**
     * 卡牌转换协议：单卡转换判断
     * 红色（红桃/方块）可当杀
     */
    canConvert(card, player) {
        if (!card) return false;
        const suit = typeof card.suit === 'object' ? card.suit.name : card.suit;
        return RED_SUITS.has(suit);
    }

    /**
     * 卡牌转换协议：手牌集过滤
     * 手牌 + 装备区中的红色牌均可作为源
     */
    getConvertibleCards(player) {
        if (!player) return [];
        const result = [];
        // 手牌中的红色牌
        for (const c of (player.handCards || [])) {
            if (this.canConvert(c, player)) result.push(c);
        }
        // 装备区中的红色牌
        const equips = player.equipments || {};
        for (const slot of ['weapon', 'armor', 'horseMinus', 'horsePlus']) {
            const c = equips[slot];
            if (c && this.canConvert(c, player)) result.push(c);
        }
        return result;
    }

    /**
     * 卡牌转换协议：外部获取转换目标
     * 武圣固定转杀
     */
    getConvertTo() {
        return 'sha';
    }

    /**
     * 玩家主动发动武圣（主动当杀使用）
     * 完美复刻 QixiSkill.onActivateSkill 模式
     */
    async onActivateSkill(ctx, player) {
        if (ctx.skillId !== 'wusheng') return;

        const e = this.engine;

        // 1. 限次检查（武圣无限制）
        // 不限次，跳过

        // 2. 检查源牌（红色手牌 + 装备）
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) {
            e.log(`${e.getPlayerLogName(player)} 没有可作为【杀】的红色牌`, 'skill', {
                playerId: player.id,
                skill: 'wusheng',
                cancelled: true
            });
            ctx.cancelled = true;
            ctx.cancelReason = 'no_red_cards';
            return;
        }

        // 3. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useWusheng = true;
        if (!ctx.additionalData?.confirmed) {
            useWusheng = await e.askSkillUse(player, {
                responseType: 'wusheng',
                skillName: '武圣',
                reason: '是否发动【武圣】将红色牌当【杀】使用？',
                additionalData: { convertibleCount: convertibleCards.length }
            });
        }
        if (!useWusheng) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 5. 选牌（ctx.additionalData.cardId 已有 → 跳过；否则 requestCard）
        let sourceCard = null;
        if (ctx.additionalData && ctx.additionalData.cardId) {
            sourceCard = convertibleCards.find(c => c.id === ctx.additionalData.cardId);
        }
        if (!sourceCard) {
            const cardResult = await e.requestPlayerChoice(player, 'wusheng_card', {
                aiChoice: () => ({ card: convertibleCards[0] }),
                emitData: {
                    reason: '发动【武圣】，请选择一张红色牌作为【杀】使用',
                    options: convertibleCards.map(c => c.id),
                    sourcePlayerId: player.id
                },
                parseResponse: (resp) => {
                    const cardId = resp.extraData?.cardId || resp.cardId;
                    if (cardId) {
                        const card = convertibleCards.find(c => c.id === cardId);
                        if (card) return { card };
                    }
                    return { card: convertibleCards[0] };
                }
            });
            sourceCard = cardResult.card;
        }
        if (!sourceCard) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_card_selected';
            return;
        }

        // 6. **asCard 虚拟卡**：不修改原 card.key
        //    原 card 保留原 key/name/suit/rank
        //    生成虚拟的 "asSha" 卡，type='trick'，key='sha'，suit/rank 沿用原 card
        const asCard = {
            key: 'sha',
            name: '杀',
            type: 'trick',
            suit: typeof sourceCard.suit === 'object' ? sourceCard.suit.name : sourceCard.suit,
            rank: sourceCard.rank,
            id: `wusheng_sha_${sourceCard.id}_${Date.now()}`,
            isVirtual: true,
            fromSkill: 'wusheng',
            originalCard: sourceCard,
            toJSON() {
                return {
                    key: this.key, name: this.name, type: this.type,
                    suit: this.suit, rank: this.rank, id: this.id,
                    isVirtual: true, fromSkill: 'wusheng',
                    originalCardId: sourceCard.id
                };
            }
        };

        // 7. log + emit
        e.log(`${e.getPlayerLogName(player)} 发动【武圣】，将${this._suitName(asCard.suit)}${asCard.rank}当【杀】使用`, 'skill', {
            playerId: player.id,
            skill: 'wusheng',
            sourceCardId: sourceCard.id,
            asCardId: asCard.id,
            isVirtual: true
        });
        // P45 修复：不再直接 emit skill_activated，改由 GameEngine.activateSkill 统一 emit
        ctx.result = {
            success: true,
            triggered: true,
            sourceCardId: sourceCard.id,
            asCardId: asCard.id,
            isVirtual: true
        };
        e.emit('card_conversion', {
            playerId: player.id,
            fromSkill: 'wusheng',
            sourceCardId: sourceCard.id,
            asCard: asCard.toJSON()
        });
    }

    _suitName(suit) {
        return { heart: '♥', diamond: '♦', spade: '♠', club: '♣' }[suit] || suit;
    }

    /**
     * AI 决策：是否有红色手牌/装备 → 发动
     */
    aiShouldActivate(player, context, gameState) {
        const convertible = this.getConvertibleCards(player);
        if (convertible.length === 0) {
            return { activate: false, reason: 'no_red_cards' };
        }
        // 迁移自 AIBrain.decideWusheng：杀使用前置条件（复用 BaseSkill._canUseShaNow）
        const shaCheck = this._canUseShaNow(player);
        if (!shaCheck.canUse) {
            return { activate: false, reason: shaCheck.reason };
        }
        return { activate: true, reason: 'have_red_cards' };
    }

    /**
     * AI 选源牌：返回第一张红色牌
     */
    aiSelectCard(player, candidateCards, context, gameState) {
        const convertible = this.getConvertibleCards(player);
        return convertible[0] || null;
    }
}

/**
 * 武圣技能元数据
 * 与 shared/skills.js 中的 wusheng 元数据完全一致
 */
export const WUSHENG_META = {
    id: 'wusheng',
    name: '武圣',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['onActivateSkill'],
    revealBehavior: 'prompt',  // 与 shared/skills.js 对齐：玩家选择是否发动
    cardConvert: true,  // 标记为卡牌转换技能
    isConvert: true,
    description: '你可以将红色牌当【杀】使用或打出。'
};
