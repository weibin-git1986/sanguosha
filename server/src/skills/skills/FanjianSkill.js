/**
 * FanjianSkill - 反间（周瑜）
 *
 * 技能描述：出牌阶段限一次，你可以令一名其他角色选择一种花色，然后该角色获得你的一张手牌并展示之，
 *           若此牌的花色与其所选的花色不同，你对该角色造成1点伤害。
 * 技能类型：主动技（type: 'active'，出牌阶段限一次）
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 * 效果：
 *   1. 询问发动
 *   2. 选一名其他角色
 *   3. **该角色** 选择一种花色
 *   4. **该角色** 获得你（player）的一张手牌并展示
 *   5. 比较花色：不同则 player 对该角色造成 1 点伤害
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.executeFanjian 的完整流程
 * - 限一次：走 GameEngine.getSkillLimit('fanjian') → { limit: 1, scope: 'turn' }
 *   **不在 onActivateSkill 内调 recordSkillUsed**，由 GameEngine.activateSkill 末尾统一兜底
 *   （同 ZhihengSkill 模式，规避 QingnangSkill/KurouSkill/QixiSkill 早期实现的"双倍记录"反模式）
 * - 不需要 canConvert 等卡牌转换协议（反间不是转换技能）
 * - 复用 SkillExecutor.askSkillUse / requestPlayerChoice / requestCard 通用网络通信
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 * - 复用 GameEngine.giveCardFromHand 通用给牌
 * - 复用 GameEngine.dealDamageAsync 通用伤害
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动技能时，与苦肉/奇袭/青囊/仁德/制衡/国色/离间共用）
 * - 限一次由 GameEngine.getSkillLimit + recordSkillUsed 统一管理
 *
 * AI 决策（aiShouldActivate 完美复刻 AIBrain.decideFanjian）：
 *   - 没有手牌或没敌对角色 → 不发动
 *   - 选 hp 最低的敌对角色（手牌最少优先）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.fanjian 开关切换）：
 * - SkillExecutor.executeFanjian (SkillExecutor.js:1613-1733)
 * - AIBrain.decideFanjian (AIBrain.js:726-736)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse' + maxUses=1 + limit=1
 * - 服务端类化用 onActivateSkill + GameEngine.getSkillLimit
 *
 * 官方规则对齐：
 * - 完整规则: [三国杀完整规则.md:231](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L231)
 * - "出牌阶段限一次，你可以令一名其他角色选择一种花色，然后该角色获得你的一张手牌并展示之，
 *    若此牌的花色与其所选的花色不同，你对该角色造成1点伤害"
 * - 实现 ✓ 完全对齐（限一次 / 选花色 / 目标获牌展示 / 颜色不同造成伤害）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

export class FanjianSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动技能时
        }, engine);
    }

    /**
     * 玩家主动发动技能时点：反间发动逻辑
     * 完美复刻 SkillExecutor.executeFanjian 的完整流程
     *
     * @param {object} ctx - 激活上下文 { player, skillId, targets, additionalData, sourceCard, ... }
     * @param {Player} player - 当前回合玩家（周瑜）
     */
    async onActivateSkill(ctx, player) {
        // 仅处理反间
        if (ctx.skillId !== 'fanjian') return;

        const e = this.engine;

        // 1. 限一次检查（已用 → return）—— GameEngine.activateSkill 已做 checkSkillLimit，
        //    这里再兜底一次（防止外部直接 dispatchTiming 触发 onActivateSkill）
        const limitInfo = e.getSkillLimit('fanjian');
        if (limitInfo && e.hasUsedSkillThisTurn(player.id, 'fanjian', limitInfo.scope)) {
            e.log(`${e.getPlayerLogName(player)} 本回合已发动过【反间】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'already_used_this_turn';
            return;
        }

        // 2. 检查手牌
        if (player.handCards.length === 0) {
            e.log(`${e.getPlayerLogName(player)} 没有手牌可发动【反间】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'no_hand_cards';
            return;
        }

        // 3. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useFanjian = true;
        if (!ctx.additionalData?.confirmed) {
            useFanjian = await e.askSkillUse(player, {
                responseType: 'fanjian',
                skillName: '反间',
                reason: `是否发动【反间】？令一名其他角色选择花色，展示你的一张手牌，花色不同则造成1点伤害`
            });
        }
        if (!useFanjian) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 4. 选目标（其他角色）
        // 统一走 selectSkillTarget 入口（包装 requestPlayerChoice）：
        //   - AI 玩家：调用 aiSelectTarget（已过滤敌对角色，按 hp 升序+手牌升序）
        //   - 人类玩家：emit + waitForResponse + parseResponse
        //   之前用 emit + waitForResponse 绕过统一入口，AI 不响应导致 fallback validTargets[0]
        //   可能选到盟友（周瑜反间盟友）
        let target = ctx.targets?.[0];
        if (!target) {
            const validTargets = e.players.filter(p => !p.isDead && p.id !== player.id);
            if (validTargets.length === 0) {
                e.log(`${e.getPlayerLogName(player)} 没有可反间的目标`, 'skill');
                ctx.cancelled = true;
                ctx.cancelReason = 'no_target';
                return;
            }
            target = await this.selectSkillTarget(player, ctx, 'fanjian_selectTarget', validTargets, {
                reason: '请选择【反间】的目标',
                extraFields: (p) => ({ hp: p.hp })
            });
        }
        if (!target) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_target_selected';
            return;
        }

        // 5. log
        // P47 修复：暗双将亮将已由 activateSkill 入口统一处理，此处不再调用 checkAndRevealForSkill
        e.log(`${e.getPlayerLogName(player)} 对 ${e.getPlayerLogName(target)} 发动【反间】`, 'skill');

        // 6. 目标选花色（ctx.additionalData.suit 已有 → 跳过）
        let suit = ctx.additionalData?.suit;
        if (!suit) {
            const suitResult = await e.requestPlayerChoice(target, 'fanjian_suit', {
                aiChoice: () => ({ suit: ['spade', 'heart', 'club', 'diamond'][Math.floor(Math.random() * 4)] }),
                emitData: {
                    reason: '你被【反间】，请选择一种花色',
                    options: ['spade', 'heart', 'club', 'diamond'],
                    sourcePlayerId: player.id
                },
                parseResponse: (resp) => {
                    const respSuit = resp.extraData?.suit || resp.suit;
                    if (respSuit && ['spade', 'heart', 'club', 'diamond'].includes(respSuit)) {
                        return { suit: respSuit };
                    }
                    return { fallback: true };
                }
            });
            suit = suitResult.suit;
        }
        e.log(`${e.getPlayerLogName(target)} 选择了花色${Utils.formatSuit(suit)}`, 'skill');
        e.emit('fanjian_suit_selected', {
            playerId: player.id,
            targetId: target.id,
            suit: suit,
            timestamp: Date.now()
        });

        // 7. 目标从 player 手牌获取一张牌（ctx.additionalData.cardId 已有 → 跳过）
        let cardToGive = null;
        if (ctx.additionalData?.cardId) {
            cardToGive = player.handCards.find(c => c.id === ctx.additionalData.cardId);
        } else if (ctx.additionalData?.cardIds && ctx.additionalData.cardIds.length > 0) {
            cardToGive = player.handCards.find(c => c.id === ctx.additionalData.cardIds[0]);
        }
        if (!cardToGive) {
            const cardResult = await e.requestPlayerChoice(target, 'fanjian_card', {
                aiChoice: () => ({ card: player.handCards[Math.floor(Math.random() * player.handCards.length)] }),
                emitData: {
                    reason: `你被【反间】，请选择获取${e.getPlayerLogName(player)}的哪张手牌`,
                    sourcePlayerId: player.id,
                    sourceHandCardCount: player.handCards.length
                },
                parseResponse: (resp) => {
                    const cardId = resp.extraData?.cardId || resp.cardId;
                    const cardIndex = resp.extraData?.cardIndex !== undefined ? resp.extraData.cardIndex : resp.cardIndex;
                    if (cardId) {
                        const c = player.handCards.find(cc => cc.id === cardId);
                        if (c) return { card: c };
                    } else if (cardIndex !== undefined && cardIndex >= 0 && cardIndex < player.handCards.length) {
                        return { card: player.handCards[cardIndex] };
                    }
                    return { fallback: true };
                }
            });
            cardToGive = cardResult.card;
        }
        if (!cardToGive) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_card_to_give';
            return;
        }

        e.emit('fanjian_card_reveal', {
            playerId: player.id,
            targetId: target.id,
            card: cardToGive.toJSON ? cardToGive.toJSON() : cardToGive,
            suit: suit,
            timestamp: Date.now()
        });

        // 8. 给牌（player → target）
        const handBefore = target.handCards.length;
        await e.giveCardFromHand(player, cardToGive, target, { reason: 'fanjian' });
        e.log(`${e.getPlayerLogName(target)} 获得并展示了${Utils.formatCard(cardToGive)}（手牌: ${handBefore}→${target.handCards.length}）`, 'card');

        // 9. 比较花色（统一用英文键比较，日志用中文名）
        const cardSuit = typeof cardToGive.suit === 'object' ? cardToGive.suit.name : cardToGive.suit;
        let damaged = false;
        if (cardSuit !== suit) {
            // 第 24 批修复（2026-07-09）：dealDamageAsync 内部已输出完整伤害日志
            // （含来源、剩余体力/死亡），此处只输出花色比较原因，避免重复和顺序混乱
            e.log(`${Utils.formatCard(cardToGive)}的花色${Utils.formatSuit(cardSuit)}与所选${Utils.formatSuit(suit)}不同`, 'skill');
            await e.dealDamageAsync(target, player, 1, 'normal');
            damaged = true;
        } else {
            e.log(`${Utils.formatCard(cardToGive)}的花色${Utils.formatSuit(cardSuit)}与所选${Utils.formatSuit(suit)}相同，无事发生`, 'skill');
        }

        // 10. ctx.result（限一次的 recordSkillUsed 由 GameEngine.activateSkill 末尾统一兜底）
        ctx.result = {
            success: true,
            targetId: target.id,
            suit: suit,
            cardSuit: cardSuit,
            givenCard: cardToGive.toJSON ? cardToGive.toJSON() : cardToGive,
            damaged
        };
    }

    /**
     * AI 决策（完美复刻 AIBrain.decideFanjian）
     * 没有手牌或没有敌对角色 → 不发动
     * 手牌 < 2 → 不发动（避免失去关键牌，2026-06-10 AI 改进）
     * 选 hp 最低 + 手牌最少的敌对角色
     */
    aiShouldActivate(player, context, gameState) {
        const e = this.engine;
        // 限一次检查
        const limitInfo = e.getSkillLimit('fanjian');
        if (limitInfo && e.hasUsedSkillThisTurn(player.id, 'fanjian', limitInfo.scope)) {
            return { activate: false, reason: 'already_used_this_turn' };
        }
        if (player.handCards.length === 0) {
            return { activate: false, reason: 'no_hand_cards' };
        }
        // 2026-06-10 AI 改进：手牌 < 2 时不发动（避免失去关键牌）
        if (player.handCards.length < 2) {
            return { activate: false, reason: 'hand_cards_too_few' };
        }
        // 修复（2026-07-13）：原用硬编码 faction/team 检查，身份局中误判敌我
        //   改用 this.isEnemy() 走 AIBrain 统一敌我判断（基于 role/identity）
        const enemies = (e.players || []).filter(p =>
            !p.isDead && p.id !== player.id &&
            this.isEnemy(player, p)
        );
        if (enemies.length === 0) {
            return { activate: false, reason: 'no_enemy' };
        }
        return { activate: true, reason: 'have_enemy_and_hand_cards' };
    }

    /**
     * AI 选择卡牌（反间无源牌选择，target 选；返回 null）
     */
    aiSelectCard(player, candidates, context, gameState) {
        return null;
    }

    /**
     * AI 选择目标（hp 最低 + 手牌最少的敌对角色）
     */
    aiSelectTarget(player, candidates, context, gameState) {
        const e = this.engine;
        // 修复（2026-07-13）：原用硬编码 faction/team 检查，身份局中误判敌我
        //   改用 this.isEnemy() 走 AIBrain 统一敌我判断（基于 role/identity）
        const enemies = (candidates?.length > 0 ? candidates : e.players).filter(p =>
            !p.isDead && p.id !== player.id &&
            this.isEnemy(player, p)
        );
        if (enemies.length === 0) return null;
        const sorted = [...enemies].sort((a, b) => {
            if (a.hp !== b.hp) return a.hp - b.hp;
            return a.handCards.length - b.handCards.length;
        });
        return sorted[0];
    }
}

/**
 * 反间技能元数据
 * 与 shared/skills.js 中的 fanjian 元数据完全一致
 */
export const FANJIAN_META = {
    id: 'fanjian',
    name: '反间',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'OTHER',
    triggers: ['onActivateSkill'],  // 玩家主动发动技能时
    revealBehavior: 'prompt',
    maxUses: 1,  // 出牌阶段限一次
    description: '出牌阶段限一次，你可以令一名其他角色选择一种花色，然后该角色获得你的一张手牌并展示之，若此牌的花色与其所选的花色不同，你对该角色造成1点伤害。'
};
