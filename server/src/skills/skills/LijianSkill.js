/**
 * LijianSkill - 离间（貂蝉）
 *
 * 技能描述：出牌阶段限一次，你可以弃置一张牌，令两名男性角色进行【决斗】。
 * 技能类型：主动技（type: 'active'，出牌阶段限一次）
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 * 效果：
 *   1. 询问发动
 *   2. 选两名男性角色
 *   3. 弃置一张手牌
 *   4. target1 对 target2 发起决斗（target1 先出杀，target2 后出杀，循环直到一方不出杀掉血）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.executeLijian 的完整流程
 * - 限一次：走 GameEngine.getSkillLimit('lijian') → { limit: 1, scope: 'turn' }
 *   **不在 onActivateSkill 内调 recordSkillUsed**，由 GameEngine.activateSkill 末尾统一兜底
 *   （同 ZhihengSkill / FanjianSkill 模式，规避"双倍记录"反模式）
 * - 不需要 canConvert 等卡牌转换协议（离间不是转换技能）
 * - 复用 SkillExecutor.askSkillUse / requestCard 通用网络通信
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 * - 复用 GameEngine.discardCard 通用弃牌
 * - 复用 GameEngine.executeJuedou 通用决斗
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动技能时，与苦肉/奇袭/青囊/仁德/制衡/国色/反间共用）
 * - 限一次由 GameEngine.getSkillLimit + recordSkillUsed 统一管理
 *
 * AI 决策（aiShouldActivate 完美复刻 AIBrain.decideLijian）：
 *   - 没有手牌或男性敌对角色 < 2 → 不发动
 *   - 选手牌最多的两名男性敌对角色
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.lijian 开关切换）：
 * - SkillExecutor.executeLijian (SkillExecutor.js:1735-1786)
 * - AIBrain.decideLijian (AIBrain.js:738-747)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse' + maxUses=1 + limit=1
 * - 服务端类化用 onActivateSkill + GameEngine.getSkillLimit
 *
 * 官方规则对齐：
 * - 完整规则: [三国杀完整规则.md:246](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L246)
 * - "出牌阶段限一次，你可以弃置一张牌，令两名男性角色进行【决斗】"
 * - 实现 ✓ 完全对齐（限一次 / 弃一张牌 / 选两名男性 / 决斗）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

export class LijianSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动技能时
        }, engine);
    }

    /**
     * 玩家主动发动技能时点：离间发动逻辑
     * 完美复刻 SkillExecutor.executeLijian 的完整流程
     *
     * @param {object} ctx - 激活上下文 { player, skillId, targets, additionalData, sourceCard, ... }
     * @param {Player} player - 当前回合玩家（貂蝉）
     */
    async onActivateSkill(ctx, player) {
        // 仅处理离间
        if (ctx.skillId !== 'lijian') return;

        const e = this.engine;

        // 1. 限一次检查（已用 → return）—— GameEngine.activateSkill 已做 checkSkillLimit，
        //    这里再兜底一次（防止外部直接 dispatchTiming 触发 onActivateSkill）
        const limitInfo = e.getSkillLimit('lijian');
        if (limitInfo && e.hasUsedSkillThisTurn(player.id, 'lijian', limitInfo.scope)) {
            e.log(`${e.getPlayerLogName(player)} 本回合已发动过【离间】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'already_used_this_turn';
            return;
        }

        // 2. 检查手牌
        if (player.handCards.length === 0) {
            e.log(`${e.getPlayerLogName(player)} 没有手牌可弃置发动【离间】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'no_hand_cards';
            return;
        }

        // 3. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useLijian = true;
        if (!ctx.additionalData?.confirmed) {
            useLijian = await e.askSkillUse(player, {
                responseType: 'lijian',
                skillName: '离间',
                reason: `是否发动【离间】？弃置一张牌，令两名男性角色进行【决斗】`
            });
        }
        if (!useLijian) {
            // 玩家取消/超时兜底（与放逐对齐）：不算限一次已用，但显式 log 让玩家知晓
            e.log(`${e.getPlayerLogName(player)} 取消了【离间】`, 'skill', {
                playerId: player.id,
                skill: 'lijian',
                cancelled: true
            });
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 4. 选两名男性角色（ctx.targets 已有 → 验证 + 跳过）
        // 统一走 requestPlayerChoice 入口（AI 走 aiChoice 回调，人类走 waitForResponse）：
        //   之前用 emit + waitForResponse 绕过统一入口，AI 不响应导致 fallback maleTargets.slice(0, 2)
        //   可能选到盟友（如貂蝉让两名盟友男性决斗）
        let target1, target2;
        const ctxTargets = ctx.targets?.length >= 2 ? ctx.targets : null;
        if (ctxTargets) {
            [target1, target2] = ctxTargets;
            if (target1.gender === 'female' || target2.gender === 'female') {
                e.log(`${e.getPlayerLogName(player)} 选的离间目标有女性，不合法`, 'skill');
                ctx.cancelled = true;
                ctx.cancelReason = 'invalid_target_gender';
                return;
            }
            if (target1.isDead || target2.isDead) {
                e.log(`${e.getPlayerLogName(player)} 选的离间目标已死亡，不合法`, 'skill');
                ctx.cancelled = true;
                ctx.cancelReason = 'target_dead';
                return;
            }
        } else {
            // 修复（2026-07-28）：候选列表增加 canBeTargetedByCard 预过滤，与 AI 路径（aiSelectTarget）对齐
            //   根因：原仅按性别+存活过滤，人类玩家可选空城/帷幕等锁定技保护的目标，
            //   导致决斗发动后被 executeJuedou 兜底拒绝，浪费弃牌
            //   修复：人类路径也调用 canBeTargetedByCard 预过滤，与 AI 路径行为一致
            const registry = e.skillRegistry;
            const canBeJuedouTarget = (p) => {
                if (typeof registry?.canBeTargetedByCard !== 'function') return true;
                return registry.canBeTargetedByCard(p, 'juedou', null, { source: player, useCardType: 'trick' });
            };
            const maleTargets = e.players.filter(p =>
                !p.isDead && p.gender === 'male' && p.id !== player.id && canBeJuedouTarget(p)
            );
            if (maleTargets.length < 2) {
                e.log(`${e.getPlayerLogName(player)} 男性角色不足 2 人，无法发动【离间】`, 'skill');
                ctx.cancelled = true;
                ctx.cancelReason = 'not_enough_males';
                return;
            }
            // P50 修复（2026-07-13）：改用 requestPlayerChoice 统一入口
            //   - AI 玩家：aiChoice 回调调 aiSelectTarget（返回 [敌人1, 敌人2]）
            //   - 人类玩家：emit + waitForResponse + parseResponse
            //   之前直接 emit + waitForResponse 绕过统一入口，AI 不响应导致 fallback maleTargets.slice(0, 2)
            //   可能选到盟友
            const targetResp = await e.requestPlayerChoice(player, 'lijian_selectTargets', {
                emitData: {
                    reason: '请选择两名男性角色进行【离间】',
                    availableTargets: maleTargets.map(p => ({ id: p.id, name: p.name, gender: p.gender })),
                    min: 2,
                    max: 2
                },
                aiChoice: () => {
                    // AI 策略：调用 aiSelectTarget（返回 [敌人1, 敌人2] 数组）
                    // aiSelectTarget 已过滤敌对男性角色，按手牌数降序选前 2
                    const targets = this.aiSelectTarget(
                        player, maleTargets, ctx,
                        e.getGameState?.(player.id) || {}
                    );
                    if (!targets || (Array.isArray(targets) ? targets.length < 2 : !targets)) {
                        return { targetIds: [] };
                    }
                    const arr = Array.isArray(targets) ? targets : [targets];
                    return { targetIds: arr.map(t => t.id) };
                },
                parseResponse: (resp) => {
                    const selectedIds = Array.isArray(resp.targetIds) ? resp.targetIds :
                        (resp.targetId ? [resp.targetId] : []);
                    if (selectedIds.length < 2) return { fallback: true };
                    return { targetIds: selectedIds };
                }
            });
            const selectedIds = targetResp?.targetIds || [];
            const selected = selectedIds
                .map(id => maleTargets.find(p => p.id === id))
                .filter(p => p);
            if (selected.length < 2) {
                // AI 无有效敌对男性目标 → 取消发动（避免选到盟友）
                ctx.cancelled = true;
                ctx.cancelReason = 'no_valid_enemy_target';
                return;
            }
            [target1, target2] = [selected[0], selected[1]];
        }
        if (!target1 || !target2) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_target_selected';
            return;
        }

        // 5. 选手牌（ctx.additionalData.cardId 已有 → 跳过）
        // P47 修复：暗双将亮将已由 activateSkill 入口统一处理，此处不再调用 checkAndRevealForSkill
        let discardCard = null;
        if (ctx.additionalData?.cardId) {
            discardCard = player.handCards.find(c => c.id === ctx.additionalData.cardId);
        } else if (ctx.additionalData?.cardIds && ctx.additionalData.cardIds.length > 0) {
            discardCard = player.handCards.find(c => c.id === ctx.additionalData.cardIds[0]);
        }
        if (!discardCard) {
            // 走 askAndPick 统一入口（修复 P0 bug：原 requestPlayerChoice AI 路径返回 null，
            // 取 result.card 抛 "Cannot read properties of null (reading 'card')"）
            const pickResult = await e.askAndPick(player, {
                responseType: 'lijian_card',
                skillName: '离间',
                reason: '发动【离间】，请选择一张手牌弃置',
                pickFrom: 'cards',
                maxPick: 1,
                extraEmitData: {
                    handCardIds: player.handCards.map(c => c.id)
                },
                aiPick: () => {
                    // AI 选弃牌：复用 aiSelectCard（弃第一张手牌）
                    const picked = this.aiSelectCard(player, player.handCards, {}, {});
                    if (picked) {
                        return { used: true, cardIds: [picked.id] };
                    }
                    return { used: false };
                }
            });
            if (pickResult.used && pickResult.cardIds?.length > 0) {
                discardCard = player.handCards.find(c => c.id === pickResult.cardIds[0]);
            }
        }
        if (!discardCard) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_card_selected';
            return;
        }

        const handBefore = player.handCards.length;

        e.log(`${e.getPlayerLogName(player)} 发动【离间】，弃置${Utils.formatCard(discardCard)}，让 ${e.getPlayerLogName(target1)} 对 ${e.getPlayerLogName(target2)} 发起决斗`, 'skill', {
            playerId: player.id,
            skill: 'lijian',
            targetIds: [target1.id, target2.id],
            discardedCard: discardCard.toJSON ? discardCard.toJSON() : discardCard
        });

        // 6. 弃牌
        await e.discardCard(player, discardCard, { reason: 'lijian', silentLog: true });

        // 7. 发起决斗（target1 对 target2）
        //    修复（2026-07-28）：添加 isVirtual 标志，标记为"无关联牌的虚拟卡牌"
        //    官方规则：离间弃置的牌是 cost（发动代价），不是转化牌的源牌，
        //    因此虚拟决斗不设置 convertedCards（无关联牌），花色点数为 null
        //    影响下游技能：
        //    - 奸雄：检查 isVirtual && !convertedCards → 不获得（无实际造成伤害的牌）
        //    - 仁王盾/藤甲等：按 null 花色点数处理（无色无点数）
        const juedouCard = {
            key: 'juedou',
            name: '决斗',
            type: 'trick',
            suit: null,         // 无关联牌 → 花色为 null（原 'special' 改为 null，语义更清晰）
            rank: null,         // 无关联牌 → 点数为 null
            id: `lijian_juedou_${Date.now()}`,
            isVirtual: true,    // 标记为虚拟卡牌（无源牌消耗）
            fromSkill: 'lijian' // 来源技能（与酒诗虚拟酒模式一致）
        };
        const juedouResult = await e.trickSystem.executeJuedou(target1, target2, juedouCard);

        // 8. emit skill_activated
        //    注意：限一次的 recordSkillUsed 由 GameEngine.activateSkill 末尾统一兜底
        //    P45 修复：不再直接 emit skill_activated，改由 GameEngine.activateSkill 统一 emit
        ctx.result = {
            success: true,
            targetIds: [target1.id, target2.id],
            discardedCard: discardCard.toJSON ? discardCard.toJSON() : discardCard,
            juedouResult
        };
    }

    /**
     * AI 决策（完美复刻 AIBrain.decideLijian）
     * 没有手牌或男性敌对角色 < 2 → 不发动
     * 选手牌最多的两名男性敌对角色
     */
    aiShouldActivate(player, context, gameState) {
        const e = this.engine;
        // 限一次检查
        const limitInfo = e.getSkillLimit('lijian');
        if (limitInfo && e.hasUsedSkillThisTurn(player.id, 'lijian', limitInfo.scope)) {
            return { activate: false, reason: 'already_used_this_turn' };
        }
        if (player.handCards.length === 0) {
            return { activate: false, reason: 'no_hand_cards' };
        }
        // 修复（2026-07-13）：原用硬编码 faction/team 检查，身份局中反贼对反贼误判为敌人
        //   改用 this.isEnemy() 走 AIBrain 统一敌我判断（基于 role/identity）
        const maleEnemies = (e.players || []).filter(p =>
            !p.isDead && p.gender === 'male' && p.id !== player.id &&
            this.isEnemy(player, p)
        );
        if (maleEnemies.length < 2) {
            return { activate: false, reason: 'not_enough_male_enemies' };
        }
        return { activate: true, reason: 'have_2_male_enemies_and_hand_cards' };
    }

    /**
     * AI 选择卡牌（弃第一张手牌）
     */
    aiSelectCard(player, candidates, context, gameState) {
        return player.handCards[0] || null;
    }

    /**
     * AI 选择目标（选手牌最多的两名男性敌对角色）
     *
     * 修复（2026-07-13）：被决斗方（target2）必须能成为决斗目标，
     *   否则空城诸葛亮等锁定技会取消决斗，浪费弃牌。
     *   过滤候选：除"男性 + 敌对"外，还需通过 canBeTargetedByCard(juedou) 检查。
     *   注：target1（发起者）不需要成为决斗目标，但为了简化逻辑且空城手牌=0
     *   本就不会被选为"手牌最多者"，统一过滤不影响选择质量。
     */
    aiSelectTarget(player, candidates, context, gameState) {
        const e = this.engine;
        // 修复（2026-07-13）：原用硬编码 faction/team 检查，身份局中反贼对反贼误判为敌人
        //   改用 this.isEnemy() 走 AIBrain 统一敌我判断（基于 role/identity）
        const maleEnemies = (candidates?.length > 0 ? candidates : e.players).filter(p =>
            !p.isDead && p.gender === 'male' && p.id !== player.id &&
            this.isEnemy(player, p)
        );
        if (maleEnemies.length < 2) return null;
        // 过滤能成为决斗目标的候选（排除空城等锁定技）
        const registry = e.skillRegistry;
        const juedouValid = (typeof registry?.canBeTargetedByCard === 'function')
            ? maleEnemies.filter(p => registry.canBeTargetedByCard(p, 'juedou', null, { source: player, useCardType: 'trick' }))
            : maleEnemies;
        if (juedouValid.length < 2) return null;
        const sorted = [...juedouValid].sort((a, b) => b.handCards.length - a.handCards.length);
        return [sorted[0], sorted[1]];
    }
}

/**
 * 离间技能元数据
 * 与 shared/skills.js 中的 lijian 元数据完全一致
 */
export const LIJIAN_META = {
    id: 'lijian',
    name: '离间',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'OTHER',  // 两名男性角色
    triggers: ['onActivateSkill'],  // 玩家主动发动技能时
    revealBehavior: 'prompt',
    maxUses: 1,  // 出牌阶段限一次
    description: '出牌阶段限一次，你可以弃置一张牌，令两名男性角色进行【决斗】。'
};
