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
        const limit = e.skillMigration?.jieyin !== false ? e.skillLimit : null;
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

        // 3. 守卫：自己或至少一名已受伤男性队友存在
        const selfWounded = self.hp < self.maxHp;
        // 修复 P0：原 woundedMaleAllies 未过滤敌我，AI 路径可能治疗敌方男性
        // 人类玩家路径：保留全部受伤男性（玩家可自选）；AI 路径在 aiPick 中过滤
        const woundedMaleAllies = e.players.filter(p =>
            !p.isDead && p.id !== self.id && p.gender === 'male' && p.hp < p.maxHp
        );
        if (!selfWounded && woundedMaleAllies.length === 0) {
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
        let target = ctx.targets?.[0];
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
        const handBefore = self.handCards.length;
        await e.loseCardsFromHandAsync(self, discarded, { reason: 'jieyin' });
        e.log(`${e.getPlayerLogName(self)} 弃置了【${discarded.map(c => c.name).join('、')}】`, 'card', {
            playerId: self.id,
            handBefore
        });

        // 9. 双方各回复 1 点体力（统一调 HealSystem.healAsync）
        //    第 31 批 P31b（2026-06-15）：不再硬编码 self.hp / target.hp = Math.min(...)
        let healedCount = 0;
        if (self.hp < self.maxHp) {
            await e.healSystem.healAsync(self, self, 1, {
                reason: 'jieyin',
                skill: 'jieyin',
                skipLog: true
            });
            healedCount++;
        }
        if (target.id !== self.id && target.hp < target.maxHp) {
            await e.healSystem.healAsync(target, self, 1, {
                reason: 'jieyin',
                skill: 'jieyin',
                skipLog: true
            });
            healedCount++;
        }

        // 10. 日志 + 事件
        //     P45 修复：不再直接 emit skill_activated，改由 GameEngine.activateSkill 统一 emit
        e.log(`${e.getPlayerLogName(self)} 发动【结姻】${healedCount > 0 ? `，${healedCount === 2 ? '双方各' : ''}回复1点体力` : ''}`, 'skill', {
            playerId: self.id,
            skill: 'jieyin',
            targetId: target.id
        });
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
        // 迁移自 AIBrain.decideJieyin：自己 HP≥2 才发动（避免自损进濒死）
        if (player.hp < 2) return { activate: false, reason: 'hp_too_low' };
        const selfWounded = player.hp < player.maxHp;
        // 修复 P0：原 woundedMaleAllies 未过滤敌我，可能治疗敌方男性
        const woundedMaleAllies = (gameState.players || []).filter(p =>
            !p.isDead && p.id !== player.id && p.gender === 'male' && p.hp < p.maxHp &&
            this.isAlly(player, p)
        );
        if (!selfWounded && woundedMaleAllies.length === 0) {
            return { activate: false, reason: 'no_target' };
        }
        return { activate: true, reason: 'jieyin_smart' };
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
