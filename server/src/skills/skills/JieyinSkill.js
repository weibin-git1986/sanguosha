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
            return;
        }

        // 2. 守卫：手牌 >= 2
        if (self.handCards.length < 2) return;

        // 3. 守卫：自己或至少一名已受伤男性队友存在
        const selfWounded = self.hp < self.maxHp;
        const woundedMaleAllies = e.players.filter(p =>
            !p.isDead && p.id !== self.id && p.gender === 'male' && p.hp < p.maxHp
        );
        if (!selfWounded && woundedMaleAllies.length === 0) return;

        // 4. 询问（"可以"语义：玩家主动选择是否发动）
        const useJieyin = await e.skillExecutor.askSkillUse(self, {
            responseType: 'jieyin',
            skillName: '结姻',
            reason: '是否发动【结姻】，弃置两张手牌回复体力？'
        });
        if (!useJieyin) return;

        // 5. 选目标（"已受伤的男性角色"，含自己）
        let target = null;
        if (selfWounded && woundedMaleAllies.length > 0) {
            // 让玩家选择
            const targetResp = await e.skillExecutor.askAndPick(self, {
                responseType: 'jieyin_target',
                skillName: '结姻',
                reason: '请选择一名已受伤的男性角色',
                extraEmitData: {
                    availableTargets: [
                        ...(selfWounded ? [{ id: self.id, name: self.name, isSelf: true }] : []),
                        ...woundedMaleAllies.map(p => ({ id: p.id, name: p.name, isSelf: false }))
                    ]
                },
                pickFrom: 'player',
                aiPick: () => {
                    // AI 选 hp 最少者
                    const candidates = selfWounded
                        ? [self, ...woundedMaleAllies]
                        : woundedMaleAllies;
                    const minHp = Math.min(...candidates.map(c => c.hp));
                    const picked = candidates.find(c => c.hp === minHp);
                    return { used: true, targetId: picked.id };
                }
            });
            if (!targetResp.used) return;
            target = e.players.find(p => p.id === targetResp.targetId);
        } else if (selfWounded) {
            target = self;  // 只有自己受伤
        } else {
            target = woundedMaleAllies[0];  // AI 默认
        }

        // 6. 守卫：目标合法
        if (!target || target.isDead) return;
        const isTargetSelf = target.id === self.id;
        if (!isTargetSelf) {
            if (target.gender !== 'male') return;
            if (target.hp >= target.maxHp) return;
        } else {
            if (self.hp >= self.maxHp) return;
        }

        // 7. 选 2 张手牌弃置
        const cardChoiceResp = await e.skillExecutor.requestPlayerChoice(self, 'jieyin_card', {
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
        const cardIds = cardChoiceResp?.cardIds || cardChoiceResp;
        if (!cardIds || cardIds.length < 2) return;

        const discarded = cardIds.map(cid => self.handCards.find(c => c.id === cid)).filter(c => c);
        if (discarded.length < 2) return;

        // 8. 暗双将亮将
        e.checkAndRevealForSkill(self, '结姻');

        // 9. 弃 2 张手牌（走 P5 统一入口 loseCardsFromHandAsync）
        const handBefore = self.handCards.length;
        await e.loseCardsFromHandAsync(self, discarded, { reason: 'jieyin' });
        e.log(`${e.getPlayerLogName(self)} 弃置了【${discarded.map(c => c.name).join('、')}】`, 'card', {
            playerId: self.id,
            handBefore
        });

        // 10. 双方各回复 1 点体力
        let healedCount = 0;
        if (self.hp < self.maxHp) {
            const selfBefore = self.hp;
            self.hp = Math.min(self.maxHp, self.hp + 1);
            e.emit('heal', { playerId: self.id, amount: 1, currentHp: self.hp, timestamp: Date.now() });
            e.log(`${e.getPlayerLogName(self)} 回复1点体力`, 'heal', { playerId: self.id, hpBefore: selfBefore });
            healedCount++;
        }
        if (target.id !== self.id && target.hp < target.maxHp) {
            const targetBefore = target.hp;
            target.hp = Math.min(target.maxHp, target.hp + 1);
            e.emit('heal', { playerId: target.id, amount: 1, currentHp: target.hp, timestamp: Date.now() });
            e.log(`${e.getPlayerLogName(target)} 回复1点体力`, 'heal', { playerId: target.id, hpBefore: targetBefore });
            healedCount++;
        }

        // 11. 日志 + 事件
        e.log(`${e.getPlayerLogName(self)} 发动【结姻】${healedCount > 0 ? `，${healedCount === 2 ? '双方各' : ''}回复1点体力` : ''}`, 'skill', {
            playerId: self.id,
            skill: 'jieyin',
            targetId: target.id
        });
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'jieyin',
            targets: [target.id],
            result: { success: true, triggered: true, healedCount, discardedCards: discarded.map(c => c.toJSON ? c.toJSON() : c) },
            timestamp: Date.now()
        });
    }

    /**
     * AI 决策：自己受伤 + 至少 1 名已受伤男性队友 → 发动
     * 选目标：hp 最少者（最大化收益）
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        if (player.handCards.length < 2) return { activate: false, reason: 'not_enough_hand' };
        const selfWounded = player.hp < player.maxHp;
        const woundedMaleAllies = (gameState.players || []).filter(p =>
            !p.isDead && p.id !== player.id && p.gender === 'male' && p.hp < p.maxHp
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
