/**
 * HangshangSkill - 行殇（曹丕）
 *
 * 技能描述：当其他角色死亡时，你可以获得其所有牌。
 *
 * 技能类型：ActiveSkill（"可以"语义主动发动）+ 触发型
 * 触发时点：onDeath（角色死亡时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 17 批 17.3）：
 * - 完美复刻 GameEngine.dispatchOnDeath 中行殇内联代码（GameEngine.js:5684-5728, 45 行）
 * - **官方规则完全对齐**（2026-06-12 用户硬约束审核）：
 *   - ✅ "当其他角色死亡时"（其他角色死亡时触发，自己死亡不触发）
 *   - ✅ "可以"语义 → 询问玩家
 *   - ✅ "获得其所有牌"（手牌 + 装备 + 判定牌）
 *   - ✅ "优先触发"（三国杀规则审核与测试案例.md:530）—— 死亡阶段最优先
 *   - ✅ revealBehavior = 'prompt'（与元数据一致）
 * - **P3 摸牌流程统一**（2026-06-10）：获得走 gainCardsToHandAsync 触发完整 5 个时点
 *   **修复 SkillExecutor 旧实现 P0 BUG**：旧实现 gainCardsAsync 不走时点
 *
 * 死代码清理（已完成，2026-06-12 第 17 批）：
 * - SkillExecutor.executeHangshang (SkillExecutor.js:1606-1662) 56 行旧函数体完全删除
 * - SkillExecutor.registerHandler('hangshang') 旧绑定 → 改为 lambda 返回错误 stub
 * - GameEngine.handleTimingOnDeath 中行殇内联代码（GameEngine.js:5684-5728, 45 行）完全删除
 * - 改为统一 dispatchTiming('onDeath', context, p) 路由 + skillMigration.hangshang 守卫
 *
 * AI 决策（用户决定 2026-06-12：智能 AI）：
 * - 发动条件：死亡角色有牌可拿
 * - 收益预估：手牌+装备+判定牌总和 >= 2 张时发动
 * - 注意：自己死亡时不触发（id === ctx.player.id 守卫）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md 第 17 批记录）：
 * - 客户端 trigger='otherDeath'（与服务端元数据一致）
 * - 客户端 gainCardsAsync 不走 P5 时点，需对齐为 gainCardsToHandAsync
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class HangshangSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: 'active',
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onDeath']
        }, engine);
    }

    /**
     * 死亡时点：行殇发动（仅其他角色死亡时）
     * @param {object} ctx - onDeath 上下文
     *   - player: 死亡角色
     *   - killer: 杀死 player 的角色
     *   - allCardsToDiscard: 死亡角色所有待弃的牌（手牌+装备+判定牌）
     * @param {Player} self - 行殇拥有者（曹丕）
     */
    async onDeath(ctx, self) {
        if (!self || self.isDead) return;
        if (!self.hasSkill('行殇')) return;
        if (ctx.player?.id === self.id) return;  // 仅其他角色死亡时触发

        const e = this.engine;
        const deadPlayer = ctx.player;
        if (!deadPlayer || !deadPlayer.isDead) return;

        // 1. 询问（"可以"语义）
        // 修复（2026-07-16 Bug #2）：通过 extraEmitData 传递 allCardsToDiscard，
        //   让 aiShouldActivate 能正确判断死亡角色是否有牌可拿
        //   根因：onDeath 时点触发时，DeathSystem 步骤5 已清空 deadPlayer.handCards/equipments/judgeCards，
        //         所有牌已收集到 ctx.allCardsToDiscard。aiShouldActivate 若检查 deadPlayer 牌区会始终得到 0。
        const useHangshang = await e.askSkillUse(self, {
            responseType: 'hangshang',
            skillName: '行殇',
            reason: `${deadPlayer.name} 已死亡，是否发动【行殇】获得其所有牌？`,
            sourcePlayerId: deadPlayer.id,
            extraEmitData: { allCardsToDiscard: ctx.allCardsToDiscard || [] }
        });
        if (!useHangshang) return;

        // 2. 暗双将亮将
        e.checkAndRevealForSkill(self, '行殇');

        // 3. 获得死亡角色所有牌（手牌 + 装备 + 判定牌）
        const allCardsToDiscard = ctx.allCardsToDiscard || [];
        const gainedCards = allCardsToDiscard.map(item => item.card).filter(c => c);

        // 技能动画先行：确认发动后立即 emit，再执行获得牌结算
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'hangshang',
            targets: [deadPlayer.id],
            result: { success: true, triggered: true, gainedCount: gainedCards.length },
            timestamp: Date.now()
        });

        // 第 5 批 Step 3（2026-06-10）卡牌转移系统：走 gainCardsToHandAsync 统一入口
        if (gainedCards.length > 0) {
            await e.gainCardsToHandAsync(self, gainedCards, {
                reason: 'hangshang',
                source: 'discard',
                fromPlayer: deadPlayer
            });
        }

        e.log(`${e.getPlayerLogName(self)} 发动【行殇】，获得 ${e.getPlayerLogName(deadPlayer)} 的所有牌`, 'skill', {
            playerId: self.id,
            skill: 'hangshang',
            targetId: deadPlayer.id,
            cardCount: gainedCards.length
        });

        e.emit('card_transfer', {
            fromId: deadPlayer.id,
            toId: self.id,
            cards: gainedCards.map(c => c.toJSON ? c.toJSON() : c),
            reason: 'hangshang',
            timestamp: Date.now()
        });

        // 4. 清空 allCardsToDiscard（行殇已拿走，不应进入弃牌堆）
        if (Array.isArray(ctx.allCardsToDiscard)) {
            ctx.allCardsToDiscard.length = 0;
        }
    }

    /**
     * AI 决策：死亡角色有牌可拿时发动
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        if (player.isDead) return { activate: false, reason: 'dead' };
        // 修复（2026-07-09）：askSkillUse 构建 context 时用 source 字段（= sourcePlayerId 对应的 Player），
        //   未设置 player 字段。行殇场景中 source 就是死亡角色，这里兼容读取。
        const deadPlayer = context?.player || context?.source;
        if (!deadPlayer || deadPlayer.id === player.id) return { activate: false, reason: 'self_death' };
        // 修复（2026-07-16 Bug #2）：检查 ctx.allCardsToDiscard 而非 deadPlayer 牌区
        //   根因：onDeath 时点触发时，DeathSystem 步骤5 已清空 deadPlayer.handCards/equipments/judgeCards，
        //         所有牌已收集到 ctx.allCardsToDiscard。检查 deadPlayer 牌区会始终得到 0，导致行殇永不触发。
        //   修复：优先检查 context.allCardsToDiscard（权威数据源），回退到 deadPlayer 牌区（兼容人类玩家路径）
        const allCardsToDiscard = context?.allCardsToDiscard;
        let cardsCount;
        if (Array.isArray(allCardsToDiscard) && allCardsToDiscard.length > 0) {
            cardsCount = allCardsToDiscard.length;
        } else {
            // 回退：人类玩家路径或未传递 allCardsToDiscard 时，检查 deadPlayer 牌区
            cardsCount = (deadPlayer.handCards?.length || 0)
                + (deadPlayer.equipments ? Object.values(deadPlayer.equipments).filter(e => e !== null).length : 0)
                + (deadPlayer.judgeCards?.length || 0);
        }
        if (cardsCount < 2) return { activate: false, reason: 'no_cards' };
        return { activate: true, reason: 'hangshang_smart' };
    }
}

export const HANGSHANG_META = {
    id: 'hangshang',
    name: '行殇',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'SELF',
    triggers: ['onDeath'],
    revealBehavior: 'prompt',
    description: '当其他角色死亡时，你可以获得其所有牌。',
    heroId: 'caopi',
    isLordSkill: false
};
