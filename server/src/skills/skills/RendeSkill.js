/**
 * RendeSkill - 仁德（刘备）
 *
 * 技能描述：出牌阶段，你可以将任意张手牌交给一名其他角色。若你给出的牌数累计达到两张或更多，
 *           你回复1点体力。
 * 技能类型：主动技（type: 'active'，出牌阶段任意次）
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 * 效果：
 *   1. 选一名其他角色
 *   2. 选任意张手牌交给目标
 *   3. 累计本回合给出的牌数：若首次达 2 张且 hp < maxHp，回复 1 点体力
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.executeRende 的完整流程
 * - 累计计数器沿用 player.rendeCardsGiven（Player.js:43 初始化，TurnManager.js:19 每回合重置）
 * - 不需要 canConvert 等卡牌转换协议（仁德不是转换技能）
 * - 不限次（maxUses: null），不需要 getSkillLimit 检查
 * - 复用 SkillExecutor.askSkillUse 通用网络通信
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 * - 复用 GameEngine.giveCardFromHand 通用给牌
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动技能时，与苦肉/奇袭/青囊/制衡/国色共用）
 * - 限次/不限次由 GameEngine.getSkillLimit 统一管理（仁德不注册到 SKILL_LIMITS）
 *
 * AI 决策（aiShouldActivate 完美复刻 AIBrain.decideRende）：
 *   - 没有手牌或手牌 < 2 → 不发动
 *   - 没有友军 → 不发动
 *   - 选手牌最少 + hp 缺口最大的友军
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.rende 开关切换）：
 * - SkillExecutor.executeRende (SkillExecutor.js:384-446)
 * - AIBrain.decideRende (AIBrain.js:699-712)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'（出牌阶段 UI 触发）
 * - 服务端类化用 onActivateSkill
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

export class RendeSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            // 修复（2026-07-14）：原用 turnEndAfter（回合结束）清理，但仁德效果描述是"出牌阶段"，
            //   标志生存期应与效果描述一致：出牌阶段开始时初始化 + 出牌阶段结束时重置
            //   改用 playPhaseBegin（出牌阶段开始）+ playAfter（出牌阶段结束）时点
            triggers: ['onActivateSkill', 'playPhaseBegin', 'playAfter']
        }, engine);
    }

    /**
     * 玩家主动发动技能时点：仁德发动逻辑
     * 完美复刻 SkillExecutor.executeRende 的完整流程
     *
     * @param {object} ctx - 激活上下文 { player, skillId, targets, additionalData, sourceCard, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onActivateSkill(ctx, player) {
        // 仅处理仁德
        if (ctx.skillId !== 'rende') return;

        const e = this.engine;

        // 1. 检查手牌
        if (player.handCards.length === 0) {
            e.log(`${e.getPlayerLogName(player)} 没有手牌可发动【仁德】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'no_hand_cards';
            return;
        }

        // 2. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useRende = true;
        if (!ctx.additionalData?.confirmed) {
            useRende = await e.askSkillUse(player, {
                responseType: 'rende',
                skillName: '仁德',
                reason: `是否发动【仁德】？将手牌交给其他角色，累计两张或更多时回复1点体力`
            });
        }
        if (!useRende) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 3. 选目标（其他角色）
        // 统一走 selectSkillTarget 入口（包装 requestPlayerChoice）：
        //   - AI 玩家：调用 aiSelectTarget（已过滤友军，按 hp 缺口+手牌数排序）
        //   - 人类玩家：emit + waitForResponse + parseResponse
        //   之前用 emit + waitForResponse 绕过统一入口，AI 不响应导致 fallback validTargets[0]
        //   可能选到敌方角色（仁德给敌人送牌）
        let target = ctx.targets?.[0];
        if (!target) {
            const validTargets = e.players.filter(p => !p.isDead && p.id !== player.id);
            if (validTargets.length === 0) {
                e.log(`${e.getPlayerLogName(player)} 没有可给牌的目标`, 'skill');
                ctx.cancelled = true;
                ctx.cancelReason = 'no_target';
                return;
            }
            target = await this.selectSkillTarget(player, ctx, 'rende_selectTarget', validTargets, {
                reason: '请选择要给牌的目标'
            });
        }
        if (!target) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_target_selected';
            return;
        }

        // 4. 选手牌（ctx.additionalData.cardIds 已有 或 玩家再选）
        let cardsToGive = [];
        const cardIds = ctx.additionalData?.cardIds || [];
        if (cardIds.length > 0) {
            cardsToGive = cardIds
                .map(id => player.handCards.find(c => c.id === id))
                .filter(c => c);
        }
        if (cardsToGive.length === 0) {
            e.emit('response_required', {
                playerId: player.id,
                responseType: 'rende_selectCards',
                reason: '请选择要给的手牌（任意张）',
                availableCards: player.handCards.map(c => ({ id: c.id, suit: c.suit, rank: c.rank, name: c.name })),
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const cardResp = await e.waitForResponse(player.id, 'rende_selectCards', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            const selectedIds = Array.isArray(cardResp.cardIds) ? cardResp.cardIds : (cardResp.cardId ? [cardResp.cardId] : []);
            cardsToGive = selectedIds
                .map(id => player.handCards.find(c => c.id === id))
                .filter(c => c);
            // 兜底：若客户端没回，给前 2 张
            if (cardsToGive.length === 0) {
                cardsToGive = player.handCards.slice(0, Math.min(2, player.handCards.length));
            }
        }

        if (cardsToGive.length === 0) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_cards_selected';
            return;
        }

        // 6. 记录累计（回合开始时 TurnManager.js 已重置为 0）
        // 状态按 project_memory 规则存 markers.rende.cardsGivenThisTurn（自管数据）
        if (!player.markers) player.markers = {};
        if (!player.markers.rende) player.markers.rende = {};
        if (typeof player.markers.rende.cardsGivenThisTurn === 'undefined') {
            player.markers.rende.cardsGivenThisTurn = 0;
        }
        const prevCount = player.markers.rende.cardsGivenThisTurn;

        // 7. 给牌
        const handBefore = player.handCards.length;
        for (const card of cardsToGive) {
            await e.giveCardFromHand(player, card, target, { reason: 'rende' });
            player.markers.rende.cardsGivenThisTurn++;
        }

        e.log(`${e.getPlayerLogName(player)} 发动【仁德】，交给 ${e.getPlayerLogName(target)} ${cardsToGive.length}张牌 (手牌: ${handBefore}→${player.handCards.length})`, 'skill', {
            playerId: player.id,
            skill: 'rende',
            targetId: target.id,
            givenCardCount: cardsToGive.length
        });

        // 8. 累计达标：首次 ≥ 2 且 hp < maxHp → 回复1点
        //    第 31 批 P31b（2026-06-15）：统一调 HealSystem.healAsync，不再硬编码
        let healed = false;
        if (prevCount < 2 && player.markers.rende.cardsGivenThisTurn >= 2 && player.hp < player.maxHp) {
            const healAmount = Math.min(1, player.maxHp - player.hp);
            if (healAmount > 0) {
                const hpBefore = player.hp;
                // 第 32 批修复（2026-07-10）：移除 skipLog: true，让 HealSystem 输出独立 [heal] 日志
                await e.healSystem.healAsync(player, player, healAmount, {
                    reason: 'rende',
                    skill: 'rende'
                });
                healed = true;
            }
        }

        // 9. emit skill_activated
        //    P45 修复：不再直接 emit skill_activated，改由 GameEngine.activateSkill 统一 emit
        ctx.result = {
            success: true,
            givenCards: cardsToGive.map(c => c.toJSON ? c.toJSON() : c),
            targetId: target.id,
            givenCount: cardsToGive.length,
            healed
        };
    }

    /**
     * AI 决策（完美复刻 AIBrain.decideRende）
     * 没有友军或手牌 < 2 → 不发动
     * 选 hp 缺口最大（maxHp - hp 降序）的友军
     */
    aiShouldActivate(player, context, gameState) {
        const e = this.engine;
        if (player.handCards.length < 2) {
            return { activate: false, reason: 'hand_cards_less_than_2' };
        }
        // 修复（2026-07-13）：原用硬编码 faction/team 检查，身份局中误判敌我
        //   改用 this.isAlly() 走 AIBrain 统一敌我判断（基于 role/identity）
        const allies = e.players.filter(p =>
            !p.isDead && p.id !== player.id &&
            this.isAlly(player, p)
        );
        if (allies.length === 0) {
            return { activate: false, reason: 'no_ally' };
        }
        return { activate: true, reason: 'have_ally_with_hand_cards' };
    }

    /**
     * AI 选择卡牌
     * 策略（2026-07-24 用户指示）：不要每次都把所有手牌都给光
     *   - 给 2 张触发回血效果（累计 ≥ 2 回 1 血）
     *   - 但保留至少 1 张手牌防御（手牌 2 张时只给 1 张）
     *   - 按卡牌类型排序，优先给价值低的牌（trick/equip > basic），保留杀/闪等防御牌
     */
    aiSelectCard(player, candidates, context, gameState) {
        const handCards = player.handCards || [];
        if (handCards.length === 0) return [];

        // 给牌数量：给 2 张触发回血，但保留至少 1 张手牌防御
        const giveCount = Math.min(2, Math.max(0, handCards.length - 1));
        if (giveCount === 0) return [];

        // 按卡牌类型排序，优先给价值低的牌（trick/equip 优先给，保留 basic 杀/闪）
        const typeOrder = { trick: 0, equip: 1, basic: 2 };
        const sorted = [...handCards].sort((a, b) => {
            const orderA = typeOrder[a.type] ?? 1;
            const orderB = typeOrder[b.type] ?? 1;
            return orderA - orderB;
        });
        return sorted.slice(0, giveCount);
    }

    /**
     * AI 选择目标（hp 缺口最大 + 手牌最少）
     * M9 修复（2026-07-27）：始终过滤盟友，不给敌人/非队友
     *   根因：candidates 有值时直接使用，未过滤盟友，
     *         导致内奸（无盟友）或其他身份可能把仁德给敌人。
     *   修复：无论 candidates 是否有值，都用 isAlly 过滤，确保只给队友。
     *         内奸无盟友 → allies 为空 → 返回 null → 不发动仁德。
     */
    aiSelectTarget(player, candidates, context, gameState) {
        const e = this.engine;
        // M9 修复：始终用 isAlly 过滤，确保只给队友
        const allCandidates = candidates?.length > 0 ? candidates : e.players.filter(p =>
            !p.isDead && p.id !== player.id
        );
        const allies = allCandidates.filter(p => this.isAlly(player, p));
        if (allies.length === 0) return null;
        const sorted = [...allies].sort((a, b) => {
            const hpDiffA = (a.maxHp || 4) - a.hp;
            const hpDiffB = (b.maxHp || 4) - b.hp;
            if (hpDiffA !== hpDiffB) return hpDiffB - hpDiffA;
            return (a.handCards?.length || 0) - (b.handCards?.length || 0);
        });
        return sorted[0];
    }

    /**
     * 出牌阶段开始时：主动初始化状态
     * 修复（2026-07-14）：按用户要求，标志生存期与效果描述一致
     *   原延迟初始化（onActivateSkill 内部递增时才初始化）改为出牌阶段开始时主动初始化
     * @param {object} ctx - playPhaseBegin 上下文
     * @param {Player} player - 当前回合玩家
     */
    onPlayPhaseBegin(ctx, player) {
        if (!player) return;
        // 架构修复（P2）：triggerTiming 阶段2 按座次遍历所有玩家
        // 仁德只对"当前回合玩家"生效，非回合玩家的仁德实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;
        if (!player.markers) player.markers = {};
        player.markers.rende = { cardsGivenThisTurn: 0 };
    }

    /**
     * 出牌阶段结束后清理（避免跨出牌阶段状态泄露）
     * 修复（2026-07-14）：原用 turnEndAfter（回合结束），但仁德效果描述是"出牌阶段"，
     *   改用 playAfter（出牌阶段结束）时点，标志生存期与效果描述一致
     *   clearMarkers 清空整个 rende 命名空间（含 cardsGivenThisTurn）
     *   下次出牌阶段开始时 onPlayPhaseBegin 会重新初始化为 0，无读取风险
     * @param {object} ctx - playAfter 上下文
     * @param {Player} player - 当前回合玩家
     */
    onPlayAfter(ctx, player) {
        if (!player) return;
        // 架构修复（P2）：triggerTiming 阶段2 按座次遍历所有玩家
        // 仁德只对"当前回合玩家"生效，非回合玩家的仁德实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;
        this.clearMarkers(player);
    }
}

/**
 * 仁德技能元数据
 * 与 shared/skills.js 中的 rende 元数据完全一致
 */
export const RENDE_META = {
    id: 'rende',
    name: '仁德',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'OTHER',
    // 修复（2026-07-14）：原用 turnEndAfter（回合结束）清理，但仁德效果描述是"出牌阶段"，
    //   标志生存期应与效果描述一致：出牌阶段开始时初始化 + 出牌阶段结束时重置
    //   改用 playPhaseBegin（出牌阶段开始）+ playAfter（出牌阶段结束）时点
    triggers: ['onActivateSkill', 'playPhaseBegin', 'playAfter'],  // 玩家主动发动技能时 + 出牌阶段开始初始化 + 出牌阶段结束清理
    revealBehavior: 'prompt',
    description: '出牌阶段，你可以将任意张手牌交给一名其他角色。若你给出的牌数累计达到两张或更多，你回复1点体力。'
};
