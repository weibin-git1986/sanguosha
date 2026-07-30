/**
 * JueceSkill - 绝策（李儒）
 *
 * 技能描述：结束阶段，你可以对一名本回合失去过牌的其他角色造成1点伤害。
 *
 * 技能类型：ActiveSkill（"可以"语义主动发动）+ 结束阶段触发
 * 触发时点：turnEndBefore（结束阶段前时点，与 shared/skills.js trigger='endPhase' 一致）
 *
 * 设计说明（方案 E：技能类化迁移，第 15 批 15.3）：
 * - 完美复刻 GameEngine.handleTimingTurnEndBefore 中绝策内联代码（line 5460-5490）
 * - **官方规则完全对齐**（2026-06-12 用户硬约束审核）：
 *   - ✅ 结束阶段触发（endPhase / turnEndBefore）
 *   - ✅ "本回合失去过牌"过滤（lostCardsThisTurn > 0）
 *   - ✅ "其他角色"过滤（target.id !== self.id）
 *   - ✅ 对目标造成 1 点伤害（dealDamageAsync）
 *   - ✅ "可以"语义 → 询问玩家
 *   - ✅ revealBehavior = 'prompt'（与元数据一致）
 * - **修复旧实现 stub 问题**（2026-06-12 用户决策重做完整逻辑）：
 *   - SkillExecutor.executeJuece 旧实现是 stub：只返回 message，无实际逻辑
 *   - GameEngine 内联代码是完整版，新类直接迁移即可
 *
 * 死代码清理（已完成，2026-06-12 第 15 批）：
 * - GameEngine.handleTimingTurnEndBefore 中绝策内联代码（line 5460-5490，30 行）完全删除
 * - 改为统一 dispatchTiming('turnEndBefore', context, player) 路由
 * - SkillExecutor.executeJuece (SkillExecutor.js:1477-1479) stub 完全删除
 * - SkillExecutor.registerHandler('juece') 旧绑定 → 改为 lambda 返回错误
 * - OnlineSkillHandler.executeJuece (OnlineSkillHandler.js:644-...) 完全删除
 *
 * AI 决策（用户决定 2026-06-12：智能 AI）：
 * - 发动条件：存在本回合失去过牌的其他角色
 * - 选目标：本回合失去过牌者中 hp 最少者
 * - 优化：若目标 hp == 1，1 伤害可击杀，收益最高
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md 第 15 批记录）：
 * - 客户端 trigger='endPhase'（与服务端元数据一致）
 * - 客户端 JueceHandler 已注册到 SkillRegistry
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class JueceSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: 'active',
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['turnEndBefore']  // 结束阶段前时点
        }, engine);
    }

    /**
     * 结束阶段前时点：绝策发动
     * @param {object} ctx - turnEndBefore 上下文
     * @param {Player} self - 绝策拥有者（李儒）
     */
    async onTurnEndBefore(ctx, self) {
        if (!self || self.isDead) return;
        if (!self.hasSkill('绝策')) return;

        // 架构修复（P2）：triggerTiming 阶段2 按座次遍历所有玩家
        // 绝策只对"当前回合玩家"生效，非回合玩家的绝策实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;

        const e = this.engine;

        // 1. 守卫：存在本回合失去过牌的其他角色
        const lostCardTargets = e.players.filter(p =>
            !p.isDead && p.id !== self.id && (p.lostCardsThisTurn || 0) > 0
        );
        if (lostCardTargets.length === 0) return;

        // 2. 询问（"可以"语义：玩家主动选择是否发动）
        const useJuece = await e.askSkillUse(self, {
            responseType: 'juece',
            skillName: '绝策',
            reason: '是否发动【绝策】，对一名本回合失去过牌的其他角色造成1点伤害？'
        });
        if (!useJuece) return;

        // 3. 选目标
        // askAndPick 的 pickFrom 支持 'target'/'targets'/'card'/'cards'（不支持 'player'）
        // 修复（2026-06-29）：原 pickFrom: 'player' 导致 targetId 不被读取，技能永远不执行
        const targetResp = await e.askAndPick(self, {
            responseType: 'juece_target',
            skillName: '绝策',
            reason: '请选择一名本回合失去过牌的角色，发动【绝策】对其造成1点伤害',
            extraEmitData: { availableTargets: lostCardTargets.map(p => ({ id: p.id, name: p.name })) },
            pickFrom: 'target',
            aiPick: () => {
                // AI 选 hp 最少者（修复 P0：仅对敌人发动，避免误伤队友）
                const enemies = lostCardTargets.filter(p => this.isEnemy(self, p));
                if (enemies.length === 0) return { used: false };
                const minHp = Math.min(...enemies.map(p => p.hp));
                const picked = enemies.find(p => p.hp === minHp);
                return { used: true, targetId: picked.id };
            }
        });
        if (!targetResp.used) return;

        const target = e.players.find(p => p.id === targetResp.targetId);
        if (!target || target.isDead) return;

        // 4. 暗双将亮将
        e.checkAndRevealForSkill(self, '绝策');

        // 5. 造成 1 点伤害（normal 属性）
        e.log(`${e.getPlayerLogName(self)} 发动【绝策】，对${e.getPlayerLogName(target)}造成1点伤害`, 'skill', {
            playerId: self.id,
            skill: 'juece',
            targetId: target.id
        });
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'juece',
            targets: [target.id],
            message: '绝策：造成1点伤害',
            timestamp: Date.now()
        });
        await e.dealDamageAsync(target, self, 1, 'normal');
    }

    /**
     * AI 决策：存在本回合失去过牌的其他角色 → 发动
     * 选目标：hp 最少者
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        // 修复（2026-07-28）：使用 this.engine.players 而非 gameState.players
        //   原问题：getGameState() 返回的 serialized players 不含 lostCardsThisTurn 字段，
        //   导致 (p.lostCardsThisTurn || 0) 恒为 0，AI 永远判定无目标 → 绝策永不触发
        const players = this.engine?.players || gameState?.players || [];
        // 修复 P0：原未过滤敌我，可能对失去过牌的队友造成伤害
        const lostCardTargets = players.filter(p =>
            !p.isDead && p.id !== player.id && (p.lostCardsThisTurn || 0) > 0 &&
            this.isEnemy(player, p)
        );
        if (lostCardTargets.length === 0) {
            return { activate: false, reason: 'no_target' };
        }
        return { activate: true, reason: 'juece_smart' };
    }
}

export const JUECE_META = {
    id: 'juece',
    name: '绝策',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'ENEMY',
    triggers: ['turnEndBefore'],  // 结束阶段前时点（与 shared/skills.js trigger='endPhase' 一致）
    revealBehavior: 'prompt',
    description: '结束阶段，你可以对一名本回合失去过牌的其他角色造成1点伤害。',
    heroId: 'liru',
    isLordSkill: false
};
