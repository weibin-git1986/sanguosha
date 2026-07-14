/**
 * QingnangSkill - 青囊（华佗）
 *
 * 技能描述：出牌阶段限一次，你可以弃置一张手牌，令一名角色回复1点体力。
 * 技能类型：主动技（type: 'active'，限一次主动技）
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 * 效果：
 *   1. 弃置一张手牌（任意手牌）
 *   2. 选一名角色（其回复1点体力）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.executeQingnang 的完整逻辑
 * - 限一次检查走 GameEngine.getSkillLimit/recordSkillUsed 通用机制
 * - 不需要 canConvert 等卡牌转换协议（青囊不是转换技能）
 * - 状态：每出牌阶段限一次，不需持久化状态
 * - 复用 SkillExecutor.askSkillUse 通用网络通信
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 * - 复用 player.discardCards 弃牌通用操作
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动技能时，与苦肉/奇袭共用）
 * - 限一次由 GameEngine.getSkillLimit + recordSkillUsed 统一管理
 *   **本类内不调 recordSkillUsed**（同 ZhihengSkill/LijianSkill/FanjianSkill 模式）
 *   由 GameEngine.activateSkill 末尾统一兜底，避免 usedCount 翻倍
 *   （第 24 批 2026-06-12 修复：原早期实现 onActivateSkill 内调 recordSkillUsed
 *   与 activateSkill 末尾兜底冲突）
 *
 * AI 决策（aiShouldActivate 完美复刻 AIBrain.decideQingnang）：
 *   - 队伍内有人掉血 → 发动
 *   - 没人掉血 → 不发动
 *   - 选目标：选队伍内 hp 最低的角色
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.qingnang 开关切换）：
 * - SkillExecutor.executeQingnang (SkillExecutor.js:1268-1306)
 * - AIBrain.decideQingnang (AIBrain.js:749-757)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse' + maxUses=1
 * - 服务端类化用 onActivateSkill + GameEngine.getSkillLimit
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

export class QingnangSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动技能时
        }, engine);
    }

    /**
     * 玩家主动发动技能时点：青囊发动逻辑
     * 完美复刻 SkillExecutor.executeQingnang 的完整流程
     *
     * @param {object} ctx - 激活上下文 { player, skillId, targets, additionalData, sourceCard, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onActivateSkill(ctx, player) {
        // 仅处理青囊
        if (ctx.skillId !== 'qingnang') return;

        const e = this.engine;

        // 1. 限一次检查（已用 → return）
        const limitInfo = e.getSkillLimit('qingnang');
        if (limitInfo && e.hasUsedSkillThisTurn(player.id, 'qingnang', limitInfo.scope)) {
            e.log(`${e.getPlayerLogName(player)} 本回合已发动过【青囊】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'already_used_this_turn';
            return;
        }

        // 2. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useQingnang = true;
        if (!ctx.additionalData?.confirmed) {
            useQingnang = await e.askSkillUse(player, {
                responseType: 'qingnang',
                skillName: '青囊',
                reason: `是否发动【青囊】？弃置一张手牌，令一名角色回复1点体力`
            });
        }
        if (!useQingnang) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 3. 选一张手牌
        // P47 修复：客户端已收集卡牌时，直接用 ctx.additionalData.cardIds
        let selectedCard = ctx.sourceCard;
        if (!selectedCard || !player.handCards.includes(selectedCard)) {
            const ctxCardIds = ctx.additionalData?.cardIds || (ctx.additionalData?.cardId ? [ctx.additionalData.cardId] : []);
            if (ctxCardIds.length > 0) {
                selectedCard = player.handCards.find(c => c.id === ctxCardIds[0]);
            }
        }
        if (!selectedCard || !player.handCards.includes(selectedCard)) {
            e.emit('response_required', {
                playerId: player.id,
                responseType: 'qingnang_selectCard',
                reason: '请选择要弃置的手牌',
                availableCards: player.handCards.map(c => ({ id: c.id, suit: c.suit, rank: c.rank, name: c.name })),
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const cardResp = await e.waitForResponse(player.id, 'qingnang_selectCard', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            selectedCard = player.handCards.find(c => c.id === cardResp.cardId) || player.handCards[0];
        }

        if (!selectedCard) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_card_selected';
            return;
        }

        // 4. 选目标
        // 统一走 selectSkillTarget 入口（包装 requestPlayerChoice）：
        //   - AI 玩家：调用 aiSelectTarget（已过滤受伤队友含自己，按 hp 升序）
        //   - 人类玩家：emit + waitForResponse + parseResponse
        //   之前用 emit + waitForResponse 绕过统一入口，AI 不响应导致 fallback validTargets[0]
        //   可能选到敌方受伤角色（青囊治疗敌人）
        let target = ctx.targets?.[0];
        if (!target) {
            const validTargets = e.players.filter(p => !p.isDead && p.hp < (p.maxHp || p.hp));
            if (validTargets.length === 0) {
                e.log(`${e.getPlayerLogName(player)} 没有可回复体力的目标`, 'skill');
                ctx.cancelled = true;
                ctx.cancelReason = 'no_target';
                return;
            }
            target = await this.selectSkillTarget(player, ctx, 'qingnang_selectTarget', validTargets, {
                reason: '请选择回复体力的目标',
                extraFields: (p) => ({ hp: p.hp, maxHp: p.maxHp })
            });
        }

        if (!target) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_target_selected';
            return;
        }
        if (target.hp >= (target.maxHp || target.hp)) {
            e.log(`目标 ${e.getPlayerLogName(target)} 体力已满，青囊无效`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'target_hp_full';
            return;
        }

        // 5. 技能声明日志（在弃置之前输出）
        //    第 32 批修复（2026-07-10）：移除 skipLog: true，让 HealSystem 输出独立 [heal] 日志
        //    第 35 批修复（2026-07-10）：日志移到 loseCardsFromHandAsync 之前，保证 afterCardDiscarded 时点触发的日志在弃牌日志之后
        e.log(`${e.getPlayerLogName(player)} 发动【青囊】，弃置${Utils.formatCard(selectedCard)}`, 'skill', {
            playerId: player.id,
            skill: 'qingnang',
            targetId: target.id,
            discardedCard: selectedCard.toJSON ? selectedCard.toJSON() : { id: selectedCard.id, name: selectedCard.name }
        });

        // 6. 弃牌（统一走 loseCardsFromHandAsync 入口，确保从手牌移除 + 触发完整时点）
        await e.loseCardsFromHandAsync(player, [selectedCard], {
            reason: 'qingnang',
            destination: 'discard',
            silentLog: true
        });

        // 7. 目标回复1点体力（统一调 HealSystem.healAsync，输出 [heal] 日志）
        //    第 31 批 P31b（2026-06-15）：不再硬编码 target.hp = Math.min(...)
        await e.healSystem.healAsync(target, player, 1, {
            reason: 'qingnang',
            skill: 'qingnang'
        });
        ctx.result = {
            success: true,
            targetId: target.id,
            healAmount: 1
        };
    }

    /**
     * AI 决策（完美复刻 AIBrain.decideQingnang）
     * 队伍内有人掉血 → 发动
     */
    aiShouldActivate(player, context, gameState) {
        const e = this.engine;
        // 限一次检查
        const limitInfo = e.getSkillLimit('qingnang');
        if (limitInfo && e.hasUsedSkillThisTurn(player.id, 'qingnang', limitInfo.scope)) {
            return { activate: false, reason: 'already_used_this_turn' };
        }
        // 队伍内有人掉血且手牌有牌
        if (player.handCards.length === 0) {
            return { activate: false, reason: 'no_hand_card' };
        }
        // 修复（2026-07-13）：原用硬编码 faction/team 检查，身份局中误判敌我
        //   改用 this.isAlly() 走 AIBrain 统一敌我判断（基于 role/identity）
        const teammates = e.players.filter(p =>
            !p.isDead &&
            p.hp < (p.maxHp || p.hp) &&
            (this.isAlly(player, p) || p.id === player.id)
        );
        if (teammates.length === 0) {
            return { activate: false, reason: 'no_injured_teammate' };
        }
        return { activate: true, reason: 'can_heal_teammate' };
    }

    /**
     * AI 选择卡牌（弃第一张手牌）
     */
    aiSelectCard(player, candidates, context, gameState) {
        return player.handCards[0] || null;
    }

    /**
     * AI 选择目标（队伍内 hp 最低的角色）
     */
    aiSelectTarget(player, candidates, context, gameState) {
        const e = this.engine;
        // 修复（2026-07-13）：原用硬编码 faction/team 检查，身份局中误判敌我
        //   改用 this.isAlly() 走 AIBrain 统一敌我判断（基于 role/identity）
        const teammates = e.players.filter(p =>
            !p.isDead &&
            p.hp < (p.maxHp || p.hp) &&
            (this.isAlly(player, p) || p.id === player.id)
        );
        if (teammates.length === 0) return null;
        // 选 hp 最低的
        const sorted = [...teammates].sort((a, b) => a.hp - b.hp);
        return sorted[0];
    }
}

/**
 * 青囊技能元数据
 * 与 shared/skills.js 中的 qingnang 元数据完全一致
 */
export const QINGNANG_META = {
    id: 'qingnang',
    name: '青囊',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'OTHER',
    triggers: ['onActivateSkill'],  // 玩家主动发动技能时
    revealBehavior: 'prompt',
    maxUses: 1,  // 出牌阶段限一次
    description: '出牌阶段限一次，你可以弃置一张手牌，令一名角色回复1点体力。'
};
