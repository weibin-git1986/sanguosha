/**
 * JieyinSkill - 结姻（孙尚香）
 *
 * 技能描述：出牌阶段限一次，你可以弃置两张手牌，令你和一名已受伤的男性角色各回复1点体力。
 *
 * 技能类型：ActiveSkill（"可以"语义主动发动）+ 出牌阶段限一次
 * 触发时点：onActivateSkill（主动技通用入口）
 *
 * 设计说明（方案 E：技能类化迁移，第 15 批 15.2）：
 * - 完美复刻 SkillExecutor.executeJieyin 旧实现 + OnlineSkillHandler.executeJieyin
 * - **官方规则完全对齐**（2026-06-12 用户硬约束审核）：
 *   - ✅ 弃 2 张手牌
 *   - ✅ 限一次（limit=1）
 *   - ✅ "已受伤" + "男性" 双重过滤（**修复 v2 报告 P0 BUG**：旧实现未检查 gender + hp<maxHp）
 *   - ✅ "可以"语义 → 询问玩家（人类玩家弹确认框）
 *   - ✅ revealBehavior = 'prompt'（与元数据一致）
 * - **P5 摸牌流程统一**（2026-06-11）：丢弃走 loseCardsFromHandAsync 统一入口
 *
 * 死代码清理（已完成，2026-06-12 第 15 批）：
 * - SkillExecutor.executeJieyin (SkillExecutor.js:1966-2045) 80 行内联代码完全删除
 * - SkillExecutor.registerHandler('jieyin') 旧绑定 → 改为 lambda 返回错误
 * - OnlineSkillHandler.executeJieyin (OnlineSkillHandler.js:414-450) 36 行完全删除
 * - GameEngine 中无 jieyin 内联代码（结姻走主动技通用路径）
 *
 * AI 决策（用户决定 2026-06-12：智能 AI）：
 * - 发动条件：手牌 >= 2 + (自己受伤) + (存在已受伤男性队友)
 * - 选目标：已受伤男性角色中 hp 最少者（最大化收益）
 * - 选弃牌：手牌中价值最低的 2 张（避免误弃关键牌）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md 第 15 批记录）：
 * - 客户端 trigger='phaseUse'（与服务端元数据一致）
 * - 客户端未检查已受伤男性（待修）
 * - 客户端 JieyinHandler 已注册到 SkillRegistry，与服务端新类并行
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

export class JieyinSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: 'active',
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']
        }, engine);
    }

    /**
     * 主动发动：弃 2 张手牌 + 双方各回复 1 点体力
     * @param {object} ctx - onActivateSkill 上下文
     * @param {Player} self - 结姻拥有者（孙尚香）
     */
    async onActivateSkill(ctx, self) {
        if (!self || self.isDead) return;
        if (!self.hasSkill('结姻')) return;

        const e = this.engine;

        // 1. 检查限制（出牌阶段限一次）
        const limit = e.skillLimit;
        if (limit && !limit.checkAndUse('jieyin', self.id)) {
            ctx.cancelled = true;
            ctx.cancelReason = 'already_used';
            return;
        }

        // 2. 守卫：手牌 >= 2
        if (self.handCards.length < 2) {
            ctx.cancelled = true;
            ctx.cancelReason = 'not_enough_hand';
            return;
        }

        // 3. 守卫：至少一名已受伤男性角色存在（官方规则要求目标必须是已受伤的男性角色）
        const selfWounded = self.hp < self.maxHp;
        // 人类玩家路径：保留全部受伤男性（玩家可自选）；AI 路径在 aiPick 中过滤
        const woundedMaleAllies = e.players.filter(p =>
            !p.isDead && p.id !== self.id && p.gender === 'male' && p.hp < p.maxHp
        );
        if (woundedMaleAllies.length === 0) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_target';
            return;
        }

        // 4. 询问（"可以"语义：玩家主动选择是否发动）
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useJieyin = true;
        if (!ctx.additionalData?.confirmed) {
            useJieyin = await e.askSkillUse(self, {
                responseType: 'jieyin',
                skillName: '结姻',
                reason: '是否发动【结姻】，弃置两张手牌回复体力？'
            });
        }
        if (!useJieyin) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 5. 选目标（"已受伤的男性角色"，含自己）
        // P47 修复：客户端已收集目标时，直接用 ctx.targets?.[0]
        // P50 修复：验证预选目标合法性（非男性/满血/敌人时重新选择，避免 cancel）
        let target = ctx.targets?.[0];
        if (target) {
            // 验证预选目标：必须是已受伤男性（或自己且已受伤）
            const isSelf = target.id === self.id;
            const validTarget = isSelf
                ? self.hp < self.maxHp
                : (target.gender === 'male' && target.hp < target.maxHp && !target.isDead);
            if (!validTarget) {
                target = null;  // 清空以走内部选择
            }
        }
        if (!target) {
            // P47 修复：联机模式下客户端已确认发动，若目标未传递则直接取消，不走询问流程
            // （客户端已 clearSkillState，不再等待询问，走 askAndPick 会超时导致技能取消）
            if (ctx.additionalData?.confirmed) {
                ctx.cancelled = true;
                ctx.cancelReason = 'no_target_from_client';
                return;
            }
            if (selfWounded && woundedMaleAllies.length > 0) {
                // 让玩家选择
                const targetResp = await e.askAndPick(self, {
                    responseType: 'jieyin_target',
                    skillName: '结姻',
                    reason: '请选择一名已受伤的男性角色',
                    extraEmitData: {
                        availableTargets: [
                            ...(selfWounded ? [{ id: self.id, name: self.name, isSelf: true }] : []),
                            ...woundedMaleAllies.map(p => ({ id: p.id, name: p.name, isSelf: false }))
                        ]
                    },
                    pickFrom: 'target',  // 修复（2026-06-29）：'player' 非有效值，应为 'target'
                    aiPick: () => {
                        // AI 选 hp 最少者（修复 P0：过滤敌我，仅治疗友军/自己）
                        const allCandidates = selfWounded
                            ? [self, ...woundedMaleAllies]
                            : woundedMaleAllies;
                        const candidates = allCandidates.filter(c => this.isAlly(self, c));
                        if (candidates.length === 0) return { used: false };
                        const minHp = Math.min(...candidates.map(c => c.hp));
                        const picked = candidates.find(c => c.hp === minHp);
                        return { used: true, targetId: picked.id };
                    }
                });
                if (!targetResp.used) {
                    ctx.cancelled = true;
                    ctx.cancelReason = 'no_target_selected';
                    return;
                }
                target = e.players.find(p => p.id === targetResp.targetId);
            } else if (selfWounded) {
                target = self;  // 只有自己受伤
            } else {
                target = woundedMaleAllies[0];  // AI 默认
            }
        }

        // 6. 守卫：目标合法
        if (!target || target.isDead) {
            ctx.cancelled = true;
            ctx.cancelReason = 'target_invalid';
            return;
        }
        const isTargetSelf = target.id === self.id;
        if (!isTargetSelf) {
            if (target.gender !== 'male') {
                ctx.cancelled = true;
                ctx.cancelReason = 'invalid_target_gender';
                return;
            }
            if (target.hp >= target.maxHp) {
                ctx.cancelled = true;
                ctx.cancelReason = 'target_hp_full';
                return;
            }
        } else {
            if (self.hp >= self.maxHp) {
                ctx.cancelled = true;
                ctx.cancelReason = 'self_hp_full';
                return;
            }
        }

        // 7. 选 2 张手牌弃置
        // P47 修复：客户端已收集卡牌时，直接用 ctx.additionalData.cardIds
        let cardIds = ctx.additionalData?.cardIds;
        if (!cardIds || cardIds.length < 2) {
            // P47 修复：联机模式下客户端已确认发动，若卡牌未传递则直接取消，不走询问流程
            if (ctx.additionalData?.confirmed) {
                ctx.cancelled = true;
                ctx.cancelReason = 'no_cards_from_client';
                return;
            }
            const cardChoiceResp = await e.requestPlayerChoice(self, 'jieyin_card', {
                emitData: {
                    reason: '发动【结姻】，请选择两张手牌弃置',
                    handCardIds: self.handCards.map(c => c.id),
                    selectCount: 2
                },
                aiChoice: () => {
                    // AI 选价值最低的 2 张（手牌中排序：basic < trick < equip）
                    const sorted = [...self.handCards].sort((a, b) => {
                        const typeOrder = { basic: 0, trick: 1, equip: 2 };
                        return (typeOrder[a.type] || 0) - (typeOrder[b.type] || 0);
                    });
                    return { cardIds: sorted.slice(0, 2).map(c => c.id) };
                }
            });
            cardIds = cardChoiceResp?.cardIds || cardChoiceResp;
        }
        if (!cardIds || cardIds.length < 2) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_cards_selected';
            return;
        }

        const discarded = cardIds.map(cid => self.handCards.find(c => c.id === cid)).filter(c => c);
        if (discarded.length < 2) {
            ctx.cancelled = true;
            ctx.cancelReason = 'not_enough_valid_cards';
            return;
        }

        // 8. 弃 2 张手牌（走 P5 统一入口 loseCardsFromHandAsync）
        // P47 修复：暗双将亮将已由 activateSkill 入口统一处理，此处不再调用 checkAndRevealForSkill
        // 第 27 批修复（2026-07-09）：
        //   reason='jieyin' 不在 ['discard','phase','phase_timeout'] 中，silentLog 默认 true（静默）
        //   原注释错误地认为"内部已输出弃牌日志"，实际被静默。
        //   修复：下方汇总日志含弃牌明细，此处传 silentLog: true 避免重复
        const handBefore = self.handCards.length;

        // 9. 技能声明日志（在效果之前输出）
        //    第 32 批修复（2026-07-10）：移除 skipLog: true，让 HealSystem 输出独立 [heal] 日志
        //    第 32 批补丁（2026-07-10）：声明日志移到 healAsync 之前，避免回复日志先于技能声明日志
        //    第 34 批修复（2026-07-10）：日志移到 loseCardsFromHandAsync 之前，保证落英等 afterCardDiscarded 时点触发的日志在弃牌日志之后
        e.log(`${e.getPlayerLogName(self)} 发动【结姻】，弃置${discarded.map(c => Utils.formatCard(c)).join('、')}`, 'skill', {
            playerId: self.id,
            skill: 'jieyin',
            targetId: target.id
        });
        await e.loseCardsFromHandAsync(self, discarded, { reason: 'jieyin', silentLog: true });

        // 10. 双方各回复 1 点体力（统一调 HealSystem.healAsync）
        //     第 31 批 P31b（2026-06-15）：不再硬编码 self.hp / target.hp = Math.min(...)
        let selfHealed = false;
        let targetHealed = false;
        if (self.hp < self.maxHp) {
            await e.healSystem.healAsync(self, self, 1, {
                reason: 'jieyin',
                skill: 'jieyin'
            });
            selfHealed = true;
        }
        if (target.id !== self.id && target.hp < target.maxHp) {
            await e.healSystem.healAsync(target, self, 1, {
                reason: 'jieyin',
                skill: 'jieyin'
            });
            targetHealed = true;
        }

        const healedCount = (selfHealed ? 1 : 0) + (targetHealed ? 1 : 0);
        ctx.result = {
            success: true,
            triggered: true,
            healedCount,
            discardedCards: discarded.map(c => c.toJSON ? c.toJSON() : c)
        };
    }

    /**
     * AI 决策：自己受伤 + 至少 1 名已受伤男性队友 → 发动
     * 选目标：hp 最少者（最大化收益）
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        if (player.handCards.length < 2) return { activate: false, reason: 'not_enough_hand' };
        // 直接从 engine 查询实时玩家状态（不依赖 gameState 序列化，serializeState 不含 gender 字段）
        const alivePlayers = this.engine?.players || gameState?.players || [];
        // AI 策略：只在有受伤男性队友时发动（onActivateSkill 的 aiPick 也仅治疗队友，避免治疗敌人）
        const woundedMaleAllies = alivePlayers.filter(p =>
            !p.isDead && p.id !== player.id && p.gender === 'male' && p.hp < p.maxHp &&
            this.isAlly(player, p)
        );
        if (woundedMaleAllies.length === 0) {
            return { activate: false, reason: 'no_wounded_male_ally' };
        }
        return { activate: true, reason: 'has_wounded_male_ally' };
    }

    /**
     * AI 选择目标：已受伤男性队友中 hp 最低者
     *
     * P50 修复：_buildSkillDecision 会调此方法预选目标。
     * 之前缺少 aiSelectTarget，_buildSkillDecision 用通用兜底选目标（可能选到非男性/满血/敌人），
     * 传给 onActivateSkill 后因 gender/hp 校验失败而 cancel，产生"取消发动【结姻】"日志。
     *
     * @returns {Player|null} 受伤男性队友，null = 无合法目标
     */
    aiSelectTarget(player, candidates, context, gameState) {
        const alivePlayers = this.engine?.players || gameState?.players || [];
        const woundedMaleAllies = alivePlayers.filter(p =>
            !p.isDead && p.id !== player.id && p.gender === 'male' && p.hp < p.maxHp &&
            this.isAlly(player, p)
        );
        if (woundedMaleAllies.length === 0) return null;
        // 选 hp 最低者（最大化回复收益）
        const minHp = Math.min(...woundedMaleAllies.map(p => p.hp));
        return woundedMaleAllies.find(p => p.hp === minHp) || woundedMaleAllies[0];
    }

}

export const JIEYIN_META = {
    id: 'jieyin',
    name: '结姻',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'ALLY',
    triggers: ['onActivateSkill'],
    revealBehavior: 'prompt',
    description: '出牌阶段限一次，你可以弃置两张手牌，令你和一名已受伤的男性角色各回复1点体力。',
    heroId: 'sunshangxiang',
    isLordSkill: false,
    maxUses: 1,
    limit: 1
};
