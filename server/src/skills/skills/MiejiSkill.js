/**
 * MiejiSkill - 灭计（李儒）
 *
 * 技能描述：出牌阶段限一次，你可以将一张黑色锦囊牌置于牌堆顶，然后选择一名有牌的其他角色。其弃置一张牌，然后你获得其中一张弃置的牌。
 * 技能类型：主动技（本阶段限一次，markers.mieji.used + turnEndAfter 清理）
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 *
 * 设计说明（方案 E：技能类化迁移，第 14 批）：
 * - **v2:94 "全员弃错" 修复**：
 *   - 旧实现：让 player 自己选 target 的哪张牌弃（错误）
 *   - 官方规则："其**自己**弃置一张牌" → target **自己** 选哪张弃
 *   - 旧实现：无黑色锦囊过滤（让 player 选任意手牌）
 *   - **修复**：强制黑色锦囊过滤（suit spade/club + type trick）
 *   - 旧实现：hand+equip 混合让 player 选（错） → target 自己选（含手牌+装备）
 * - 状态管理：markers.mieji.used 本阶段限一次 + turnEndAfter 清理
 * - 完美复刻 SkillExecutor.executeMieji 的核心流程
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动技能时，与制衡/奇袭/反间/离间/乱击/乱武共用）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.mieji 开关切换）：
 * - SkillExecutor.executeMieji (SkillExecutor.js:2299-2381, v2:94 bug)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'（旧版）
 * - 服务端类化用 onActivateSkill
 * - 客户端需补【黑色锦囊】过滤（v2:94 旧实现缺此过滤）
 * - 客户端需修"李儒选 target 哪张牌"为"target 自己选"
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

export class MiejiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动技能时
        }, engine);
    }

    /**
     * 玩家主动发动技能时点：灭计发动逻辑
     * - 检查本阶段限一次
     * - 选 1 张黑色锦囊手牌
     * - 选 1 名"有牌的其他角色"
     * - 黑色锦囊放牌堆顶
     * - **target 自己**弃 1 张牌
     * - 玩家获得该弃置的牌
     */
    async onActivateSkill(ctx, player) {
        if (ctx.skillId !== 'mieji') return;

        const e = this.engine;

        // 1. 本阶段限一次守卫
        if (player.markers.mieji?.used) {
            e.log(`${e.getPlayerLogName(player)} 【灭计】本阶段已使用过`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'already_used_this_phase';
            return;
        }

        // 2. 选 1 张黑色锦囊手牌
        const blackTrickCards = (player.handCards || []).filter(c => this._isBlackTrick(c));
        if (blackTrickCards.length === 0) {
            e.log(`${e.getPlayerLogName(player)} 没有黑色锦囊可发动【灭计】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'no_black_trick';
            return;
        }

        // 3. 选 1 名"有牌的其他角色"
        const otherPlayersWithCards = e.players.filter(p =>
            !p.isDead && p.id !== player.id && this._playerHasAnyCard(p)
        );
        if (otherPlayersWithCards.length === 0) {
            e.log(`${e.getPlayerLogName(player)} 【灭计】没有"有牌的其他角色"可作用`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'no_target';
            return;
        }

        // 4. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useMieji = true;
        if (!ctx.additionalData?.confirmed) {
            useMieji = await e.askSkillUse(player, {
                responseType: 'mieji',
                skillName: '灭计',
                reason: `是否发动【灭计】？将一张黑色锦囊置于牌堆顶，并选择一名有牌的其他角色。其弃置一张牌，你获得其中一张`
            });
        }
        if (!useMieji) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 5. 选黑色锦囊
        const trickCard = await this._selectBlackTrick(player, ctx, blackTrickCards);
        if (!trickCard) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_card_selected';
            return;
        }

        // 6. 选"有牌的其他角色"
        const target = await this._selectTarget(player, ctx, otherPlayersWithCards);
        if (!target) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_target_selected';
            return;
        }

        // 7. 标记本阶段已用
        // P47 修复：暗双将亮将已由 activateSkill 入口统一处理，此处不再调用 checkAndRevealForSkill
        player.markers.mieji = { used: true, usedAt: Date.now() };

        // 8. 黑色锦囊置牌堆顶
        await e.loseCardsFromHandAsync(player, [trickCard], {
            reason: 'mieji',
            destination: 'deck_top'  // 走牌堆顶（需要 verify CardFlowSystem 是否支持 'deck_top'，见 MIGRATION 批 14 备注）
        });

        e.log(`${e.getPlayerLogName(player)} 发动【灭计】，将${Utils.formatCard(trickCard)}置于牌堆顶，并对 ${e.getPlayerLogName(target)} 使用`, 'skill', {
            playerId: player.id,
            skill: 'mieji',
            targetId: target.id,
            topCard: { id: trickCard.id, name: trickCard.name, suit: trickCard.suit }
        });

        // 9. **target 自己**弃 1 张牌（修复 v2:94 bug）
        const targetCards = this._getPlayerAllCards(target);
        if (targetCards.length === 0) {
            // 目标在选完后瞬间没牌了（极端情况）→ 玩家不获得任何牌
            e.log(`${e.getPlayerLogName(target)} 已没有牌可弃`, 'card');
            // P45 修复：不再直接 emit skill_activated，改由 GameEngine.activateSkill 统一 emit
            ctx.result = {
                success: true,
                topCard: { id: trickCard.id, name: trickCard.name },
                gainedCard: null
            };
            return;
        }

        const discardedCard = await this._letTargetSelectCard(target, targetCards);
        if (!discardedCard) {
            e.log(`${e.getPlayerLogName(target)} 弃牌失败或选择不弃`, 'card');
            ctx.result = {
                success: true,
                topCard: { id: trickCard.id, name: trickCard.name },
                gainedCard: null
            };
            return;
        }

        // 先输出日志，再实际弃置 — 保证 afterCardDiscarded 时点触发的日志在弃牌日志之后
        // 第 35 批修复（2026-07-10）：将 _letTargetDiscard 拆为 _letTargetSelectCard（仅选择）+ 此处弃置
        e.log(`${e.getPlayerLogName(target)} 弃置了${Utils.formatCard(discardedCard)}，${e.getPlayerLogName(player)} 获得了该牌`, 'card');
        await e.discardCard(target, discardedCard, { reason: 'mieji', silentLog: true });

        // 10. 玩家获得该弃置的牌
        // 走统一入口 gainCardsToHandAsync（接收方走完整获得流程）
        await e.gainCardsToHandAsync(player, [discardedCard], {
            reason: 'mieji',
            source: 'discard'  // 从弃牌堆获得
        });

        // 11. emit
        //     P45 修复：不再直接 emit skill_activated，改由 GameEngine.activateSkill 统一 emit
        ctx.result = {
            success: true,
            topCard: { id: trickCard.id, name: trickCard.name, suit: trickCard.suit },
            targetDiscarded: { id: discardedCard.id, name: discardedCard.name },
            gainedCard: { id: discardedCard.id, name: discardedCard.name }
        };

        return { success: true, triggered: true, topCard: trickCard, gainedCard: discardedCard };
    }

    /**
     * 工具：判断是否为黑色锦囊
     * - type='trick' AND suit='spade'/'club' AND rank 不为空
     */
    _isBlackTrick(card) {
        if (!card) return false;
        if (card.type !== 'trick') return false;
        const suit = typeof card.suit === 'object' ? card.suit.name : card.suit;
        return suit === 'spade' || suit === 'club';
    }

    /**
     * 工具：判断玩家是否有任何牌（手牌+装备）
     */
    _playerHasAnyCard(player) {
        if (!player) return false;
        if (player.handCards && player.handCards.length > 0) return true;
        const equip = player.equipments || {};
        return Object.values(equip).some(c => c);
    }

    /**
     * 工具：获取玩家所有牌（手牌+装备）
     */
    _getPlayerAllCards(player) {
        if (!player) return [];
        const hand = player.handCards || [];
        const equip = Object.values(player.equipments || {}).filter(c => c);
        return [...hand, ...equip];
    }

    /**
     * 选 1 张黑色锦囊
     * P47 修复：客户端收集参数后广播 useSkill 携带 cardIds（数组）
     * 服务端 activateSkill 把 additionalData 透传为 ctx.additionalData
     * 因此读取 ctx.additionalData.cardIds[0]（与客户端 broadcastAction 的 cardIds 字段对齐）
     */
    async _selectBlackTrick(player, ctx, blackTrickCards) {
        const e = this.engine;
        // 路径 1：ctx 已有 cardIds（P47 客户端收集参数模式）
        const cardIds = ctx.additionalData?.cardIds;
        if (Array.isArray(cardIds) && cardIds.length > 0) {
            const card = blackTrickCards.find(c => c.id === cardIds[0]);
            if (card) return card;
        }
        // 兼容旧字段 cardId（单数）
        if (ctx.additionalData?.cardId) {
            const card = blackTrickCards.find(c => c.id === ctx.additionalData.cardId);
            if (card) return card;
        }
        // 路径 2：emit 选（非 P47 模式，如 AI 或旧客户端）
        if (blackTrickCards.length === 1) return blackTrickCards[0];
        e.emit('response_required', {
            playerId: player.id,
            responseType: 'mieji_selectCard',
            reason: '【灭计】请选择一张黑色锦囊牌置于牌堆顶',
            availableCards: blackTrickCards.map(c => ({ id: c.id, name: c.name, suit: c.suit, rank: c.rank })),
            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
        });
        const resp = await e.waitForResponse(player.id, 'mieji_selectCard', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
        return blackTrickCards.find(c => c.id === resp.cardId) || blackTrickCards[0];
    }

    /**
     * 选 1 名"有牌的其他角色"
     * 统一走 selectSkillTarget 入口（包装 requestPlayerChoice）：
     *   - AI 玩家：调用 aiSelectTarget（已含 isEnemy 过滤 + 按手牌数降序）
     *   - 人类玩家：emit + waitForResponse + parseResponse
     *   之前用 emit + waitForResponse 绕过统一入口，AI 不响应导致 fallback candidates[0]
     *   可能选到盟友（如李儒让盟友弃牌）
     */
    async _selectTarget(player, ctx, candidates) {
        return await this.selectSkillTarget(player, ctx, 'mieji_selectTarget', candidates, {
            reason: '【灭计】请选择一名"有牌的其他角色"'
        });
    }

    /**
     * **target 自己**选 1 张牌弃置（修复 v2:94 bug）
     * - 让 target 选哪张弃,而不是 player 选
     * - 第 35 批修复（2026-07-10）：拆分为仅选择（不弃置），弃置由调用方负责，以便在弃置前输出日志
     */
    async _letTargetSelectCard(target, targetCards) {
        const e = this.engine;
        if (targetCards.length === 0) return null;
        if (targetCards.length === 1) {
            return targetCards[0];
        }
        // 多个 → emit 让 target 选
        e.emit('response_required', {
            playerId: target.id,
            responseType: 'mieji_target_discard',
            reason: `你被【灭计】指定，需弃置一张牌`,
            targetPlayerId: target.id,
            availableCards: targetCards.map(c => ({ id: c.id, name: c.name, suit: c.suit, rank: c.rank })),
            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
        });
        const resp = await e.waitForResponse(target.id, 'mieji_target_discard', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
        const chosen = targetCards.find(c => c.id === resp.cardId) || targetCards[0];
        return chosen;
    }

    /**
     * turnEndAfter 清理本阶段限一次标记
     */
    onTurnEndAfter(ctx, player) {
        if (player.markers.mieji) {
            player.markers.mieji.used = false;
        }
    }

    /**
     * AI 决策
     * - 本阶段已用 → 不发动
     * - 没有黑色锦囊 → 不发动
     * - 没有"有牌的其他角色" → 不发动
     * - 否则 → 发动
     */
    aiShouldActivate(player, context, gameState) {
        if (player.markers.mieji?.used) {
            return { activate: false, reason: 'used_this_phase' };
        }
        const blackTricks = (player.handCards || []).filter(c => this._isBlackTrick(c));
        if (blackTricks.length === 0) {
            return { activate: false, reason: 'no_black_trick' };
        }
        const e = this.engine;
        // 修复 P0：原未过滤敌我，可能让友军弃牌
        const targets = e.players.filter(p =>
            !p.isDead && p.id !== player.id && this.isEnemy(player, p) && this._playerHasAnyCard(p)
        );
        if (targets.length === 0) {
            return { activate: false, reason: 'no_target' };
        }
        return { activate: true, reason: 'have_black_trick_and_target' };
    }

    /**
     * AI 选择目标（手牌+装备最多的敌对角色，最大化获取牌的期望）
     * 2026-07-13 新增：与 aiShouldActivate 保持敌我过滤一致，
     *   支持统一入口 selectSkillTarget 调用
     */
    aiSelectTarget(player, candidates, context, gameState) {
        if (!candidates || candidates.length === 0) return null;
        const enemies = candidates.filter(p => this.isEnemy(player, p));
        if (enemies.length === 0) return null;
        // 按手牌+装备总数降序（最大化获取牌的期望）
        const sorted = [...enemies].sort((a, b) => {
            const countA = (a.handCards?.length || 0) +
                Object.values(a.equipments || {}).filter(c => c).length;
            const countB = (b.handCards?.length || 0) +
                Object.values(b.equipments || {}).filter(c => c).length;
            return countB - countA;
        });
        return sorted[0];
    }
}

/**
 * 灭计技能元数据
 */
export const MIEJI_META = {
    id: 'mieji',
    name: '灭计',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'OTHER',
    triggers: ['onActivateSkill'],
    revealBehavior: 'prompt',
    description: '出牌阶段限一次，你可以将一张黑色锦囊牌置于牌堆顶，然后选择一名有牌的其他角色。其弃置一张牌，然后你获得其中一张弃置的牌。'
};
