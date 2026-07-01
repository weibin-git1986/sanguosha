/**
 * LongdanSkill - 龙胆（赵云）
 *
 * 技能描述：你可以将【杀】当【闪】、【闪】当【杀】使用或打出。
 * 技能类型：主动技（卡牌转换协议）
 * 触发时点：onActivateSkill（玩家主动发动）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 第 4 个 isConvert=true 技能（已有 Qixi/Guose/Wusheng 经验）
 * - **全支持"使用或打出"**（用户决定 2026-06-10）
 * - **asCard 虚拟卡**（用户决定 2026-06-10，[v2.md:230](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L230)）
 * - 4 个标准协议接口：isConvert / canConvert / getConvertibleCards / getConvertTo
 * - 主动当杀/当闪使用：onActivateSkill 时点（与 Qixi/Guose/Wusheng 一致）
 * - 响应时打出（杀当闪响应杀、闪当杀响应决斗）：由 ShanResponseSystem._askHandShan
 *   与 ShaResponseSystem._askHandSha 步 4 手牌出杀/出闪流程支持，AI 走 getAIResponse
 *   返 convertedBy='longdan'，人类玩家走 GameResponseDialog.js UI 把杀/闪加进响应候选。
 *   **不需要**在 producingSha/producingShan 时点挂监听器（步 3 是给"出虚拟杀/闪不消耗
 *   手牌"用的，龙胆是消耗手牌的转换，走步 4）
 *   详情见 P32a 批次（2026-06-15）— 旧 TODO 标记已清理
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动，已存在 skillMigration 守卫）
 * - GameEngine.handleTimingOnActivateSkill 已支持路由
 *
 * AI 决策（默认：可用杀/闪时优先转换）
 * 旧实现：GameEngine.js:3500-3540 协议占位（仅返 canRespondWith，不真正转换）
 * 新实现：完整协议 + 主动使用路径
 *
 * 旧实现位置（保留作为兜底）：
 * - GameEngine.getAIResponse (GameEngine.js:3500-3540) 协议占位
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'，isConvert=true
 * - 服务端类化用 onActivateSkill
 * - 客户端 handleLongdan 旧实现"仅返 canRespondWith"（项目审核 v2.md 标记），新类真正转换卡牌
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

// 杀闪互转映射
const CONVERT_MAP = { sha: 'shan', shan: 'sha' };

export class LongdanSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']
        }, engine);
    }

    /**
     * 卡牌转换协议：标记技能具备转换能力
     */
    get isConvert() { return true; }

    /**
     * 卡牌转换协议：单卡转换判断
     * 杀当闪、闪当杀
     */
    canConvert(card, player) {
        if (!card) return false;
        return card.key === 'sha' || card.key === 'shan';
    }

    /**
     * 卡牌转换协议：手牌集过滤
     * 手牌 + 装备区中的杀/闪
     */
    getConvertibleCards(player) {
        if (!player) return [];
        const result = [];
        for (const c of (player.handCards || [])) {
            if (this.canConvert(c, player)) result.push(c);
        }
        const equips = player.equipments || {};
        for (const slot of ['weapon', 'armor', 'horseMinus', 'horsePlus']) {
            const c = equips[slot];
            if (c && this.canConvert(c, player)) result.push(c);
        }
        return result;
    }

    /**
     * 卡牌转换协议：外部获取转换目标
     * 动态：杀→闪，闪→杀
     */
    getConvertTo(card) {
        if (!card) return null;
        return CONVERT_MAP[card.key] || null;
    }

    /**
     * 玩家主动发动龙胆（主动当杀/当闪使用）
     */
    async onActivateSkill(ctx, player) {
        if (ctx.skillId !== 'longdan') return;

        const e = this.engine;

        // 1. 检查源牌
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) {
            e.log(`${e.getPlayerLogName(player)} 没有可转换的【杀】或【闪】`, 'skill', {
                playerId: player.id,
                skill: 'longdan',
                cancelled: true
            });
            ctx.cancelled = true;
            ctx.cancelReason = 'no_convertible_cards';
            return;
        }

        // 2. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useLongdan = true;
        if (!ctx.additionalData?.confirmed) {
            useLongdan = await e.askSkillUse(player, {
                responseType: 'longdan',
                skillName: '龙胆',
                reason: '是否发动【龙胆】将【杀】当【闪】或【闪】当【杀】使用？',
                additionalData: { convertibleCount: convertibleCards.length }
            });
        }
        if (!useLongdan) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 4. 选牌（ctx.additionalData.cardId 已有 → 跳过；否则 requestCard）
        let sourceCard = null;
        if (ctx.additionalData && ctx.additionalData.cardId) {
            sourceCard = convertibleCards.find(c => c.id === ctx.additionalData.cardId);
        }
        if (!sourceCard) {
            const cardResult = await e.requestPlayerChoice(player, 'longdan_card', {
                aiChoice: () => ({ card: convertibleCards[0] }),
                emitData: {
                    reason: '发动【龙胆】，请选择一张【杀】或【闪】',
                    options: convertibleCards.map(c => ({ id: c.id, name: c.name, key: c.key })),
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

        // 5. 计算转换目标
        const targetKey = CONVERT_MAP[sourceCard.key];
        if (!targetKey) {
            ctx.cancelled = true;
            ctx.cancelReason = 'invalid_card';
            return;
        }

        // 6. **asCard 虚拟卡**：不修改原 card.key
        const asCard = {
            key: targetKey,
            name: targetKey === 'sha' ? '杀' : '闪',
            type: 'trick',
            suit: typeof sourceCard.suit === 'object' ? sourceCard.suit.name : sourceCard.suit,
            rank: sourceCard.rank,
            id: `longdan_${targetKey}_${sourceCard.id}_${Date.now()}`,
            isVirtual: true,
            fromSkill: 'longdan',
            originalCard: sourceCard,
            toJSON() {
                return {
                    key: this.key, name: this.name, type: this.type,
                    suit: this.suit, rank: this.rank, id: this.id,
                    isVirtual: true, fromSkill: 'longdan',
                    originalCardId: sourceCard.id
                };
            }
        };

        // 7. log + emit
        e.log(`${e.getPlayerLogName(player)} 发动【龙胆】，将【${sourceCard.name}】当【${asCard.name}】使用`, 'skill', {
            playerId: player.id,
            skill: 'longdan',
            sourceCardId: sourceCard.id,
            sourceKey: sourceCard.key,
            asCardId: asCard.id,
            targetKey,
            isVirtual: true
        });
        // P45 修复：不再直接 emit skill_activated，改由 GameEngine.activateSkill 统一 emit
        ctx.result = {
            success: true,
            triggered: true,
            sourceCardId: sourceCard.id,
            sourceKey: sourceCard.key,
            asCardId: asCard.id,
            targetKey,
            isVirtual: true
        };
        e.emit('card_conversion', {
            playerId: player.id,
            fromSkill: 'longdan',
            sourceCardId: sourceCard.id,
            sourceKey: sourceCard.key,
            asCard: asCard.toJSON()
        });
    }

    /**
     * AI 决策：是否有杀/闪 → 发动
     */
    aiShouldActivate(player, context, gameState) {
        const convertible = this.getConvertibleCards(player);
        if (convertible.length === 0) {
            return { activate: false, reason: 'no_sha_or_shan' };
        }
        // 迁移自 AIBrain.decideLongdan：杀使用前置条件（复用 BaseSkill._canUseShaNow）
        // 注：龙胆杀闪互转，"无杀时才用闪转杀"场景适用；"杀转闪"在响应时使用，不走 aiShouldActivate
        const shaCheck = this._canUseShaNow(player);
        if (!shaCheck.canUse) {
            return { activate: false, reason: shaCheck.reason };
        }
        return { activate: true, reason: 'have_sha_or_shan' };
    }

    /**
     * AI 选源牌
     */
    aiSelectCard(player, candidateCards, context, gameState) {
        const convertible = this.getConvertibleCards(player);
        return convertible[0] || null;
    }
}

/**
 * 龙胆技能元数据
 * 与 shared/skills.js 中的 longdan 元数据完全一致
 */
export const LONGDAN_META = {
    id: 'longdan',
    name: '龙胆',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['onActivateSkill'],
    revealBehavior: 'prompt',  // 与 shared/skills.js 对齐：玩家选择是否发动
    cardConvert: true,
    isConvert: true,
    description: '你可以将【杀】当【闪】、【闪】当【杀】使用或打出。'
};
