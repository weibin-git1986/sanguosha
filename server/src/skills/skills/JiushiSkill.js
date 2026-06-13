/**
 * JiushiSkill - 酒诗（曹植）
 *
 * 技能描述：当你需要使用【酒】时，若你是背面朝上，你可以翻面视为使用一张【酒】。
 * 技能类型：主动技（濒死时点）+ 视为使用卡
 * 触发时点：onDyingAskCard（濒死救援卡时点）
 *
 * 官方规则对齐（[三国杀完整规则.md]）：
 * - "翻面"是状态变化，不是卡牌转换
 * - 翻面后武将牌"背面朝上"的状态被恢复
 * - 视为使用一张【酒】→ jiuUsedPlayers.add(player.id, true)
 * - 不需要手牌
 * - 限一次/回合（TurnManager.SKILL_LIMITS['jiushi'] = { limit: 1, scope: 'turn' }）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 旧实现 SkillExecutor.executeJiushi (line 1970-1985) + OnlineSkillHandler.executeJiushi
 * - 新类化后：完整执行翻面 + 视为使用酒 + 限次记录
 * - 触发时点：onDyingAskCard（与急救共用，用户决定 2026-06-11）
 *   - 急救/酒诗都属于"救援卡/视为使用救援卡"范畴
 *   - 涅盘属于"特殊技能"范畴，挂在 onDyingAskSpecialty
 *
 * 限制（项目硬约束）：
 * - 仅限濒死目标自己（非他人可发动）
 * - 武将牌必须已翻面（flipped === true）才能翻回
 * - 限一次/回合（checkSkillLimit / recordSkillUsed）
 *
 * AI 决策（用户决定 2026-06-11）：
 * - 濒死目标是自己 + 已翻面 + 本回合未用过酒 → 发动
 * - 不发动条件：没翻面 / 濒死目标不是自己 / 本回合已用过酒
 *
 * 旧实现位置（将被替换）：
 * - SkillExecutor.executeJiushi (SkillExecutor.js:1970-1985) → 死代码清理
 * - OnlineSkillHandler.executeJiushi (OnlineSkillHandler.js:418-430) → 死代码清理
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端需补 JiushiSkill 等价类 + onDyingAskCard 时点订阅
 * - 客户端 trigger='cardConvert' 保留给 UI 用
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class JiushiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onDyingAskCard']  // 与急救共用：濒死救援卡时点
        }, engine);
    }

    /**
     * 濒死救援卡时点：酒诗发动逻辑
     *
     * GameEngine.handleDyingAsync 在濒死时路由调用：
     *   await this.triggerTiming('onDyingAskCard', { player, currentPlayer, dyingTarget, isSelf, isNotPlayerTurn })
     *
     * @param {object} ctx - 激活上下文
     *   - player: 发动技能的玩家
     *   - currentPlayer: 当前回合玩家
     *   - dyingTarget: 濒死角色
     *   - isSelf: 发动者是否是濒死角色
     * @param {Player} player - 发动技能的玩家
     */
    async onDyingAskCard(ctx, player) {
        const e = this.engine;
        const currentPlayer = ctx.currentPlayer || e.getCurrentPlayer();
        const dyingTarget = ctx.dyingTarget || ctx.target;

        if (!dyingTarget || dyingTarget.isDead || dyingTarget.hp > 0) {
            return; // 濒死已解除
        }

        // 1. 限制：仅限濒死目标自己（酒诗只能自救）
        const isSelf = player.id === dyingTarget.id;
        if (!isSelf) return;

        // 2. 限制：武将牌必须已翻面（flipped === true）
        if (!player.flipped) return;

        // 3. 限次检查：本回合未用过酒
        if (e.jiuUsedPlayers?.get?.(player.id)) return;

        // 4. 暗双将亮将
        e.checkAndRevealForSkill(player, '酒诗');

        // 5. 询问发动
        const useJiushi = await e.skillExecutor.askSkillUse(player, {
            responseType: 'jiushi',
            skillName: '酒诗',
            reason: `你濒死且武将牌已翻面，是否发动【酒诗】翻回正面视为使用【酒】？`
        });
        if (!useJiushi) return;

        // 6. 翻面（flipped true → false）
        player.flipped = false;
        e.jiuUsedPlayers.set(player.id, true);

        // 7. log + emit
        e.log(`${e.getPlayerLogName(player)} 发动【酒诗】，翻面视为使用一张【酒】（自救）`, 'skill', {
            playerId: player.id,
            skill: 'jiushi',
            targetId: player.id,
            usedAsJiu: true
        });
        e.emit('player_flip', { playerId: player.id, flipped: false });
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jiushi',
            result: {
                success: true,
                triggered: true,
                isConvert: true,            // 视为使用酒
                targetId: player.id,        // 目标是自己
                convertedTo: 'jiu',
                usedAsJiu: true
            }
        });
        e.emit('jiu_used', { playerId: player.id, fromSkill: 'jiushi' });

        // 8. 回复濒死目标 1 点体力
        dyingTarget.hp += 1;
        e.log(`${e.getPlayerLogName(player)} 使用【酒(酒诗)】自救，回复1点体力`, 'heal', {
            playerId: player.id,
            targetId: player.id,
            amount: 1,
            currentHp: dyingTarget.hp,
            fromSkill: 'jiushi'
        });
        e.emit('heal', { playerId: dyingTarget.id, amount: 1, currentHp: dyingTarget.hp, fromSkill: 'jiushi' });

        // 9. 触发 afterFlipOrChain 时点（与旧实现一致）
        await e.triggerTiming('afterFlipOrChain', { affectedPlayerId: player.id });

        // 10. 记录技能使用（限一次/回合）
        const limit = e.getSkillLimit('jiushi');
        if (limit) {
            e.recordSkillUsed(player.id, 'jiushi', limit.scope);
        }
    }

    /**
     * AI 决策（用户决定 2026-06-11）：
     * - 濒死目标是自己 + 已翻面 + 本回合未用过酒 → 发动
     */
    aiShouldActivate(player, context, gameState) {
        const e = this.engine;
        const dyingTarget = context?.dyingTarget;

        // 1. 濒死目标检查
        if (!dyingTarget || dyingTarget.isDead || dyingTarget.hp > 0) {
            return { activate: false, reason: 'no_dying_target' };
        }

        // 2. 仅限自救
        if (dyingTarget.id !== player.id) {
            return { activate: false, reason: 'not_self_rescue' };
        }

        // 3. 武将牌必须已翻面
        if (!player.flipped) {
            return { activate: false, reason: 'not_flipped' };
        }

        // 4. 本回合未用过酒
        if (e.jiuUsedPlayers?.get?.(player.id)) {
            return { activate: false, reason: 'jiu_used_this_turn' };
        }

        return { activate: true, reason: 'self_rescue_via_jiushi' };
    }
}

/**
 * 酒诗技能元数据
 * 与 shared/skills.js 中的 jiushi 元数据完全一致
 */
export const JIUSHI_META = {
    id: 'jiushi',
    name: '酒诗',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'dying_self',
    triggers: ['onDyingAskCard'],  // 与急救共用：濒死救援卡时点
    revealBehavior: 'prompt',
    isConvert: true,            // 视为使用酒
    convertTo: 'jiu',           // 转换目标：酒
    convertFilter: 'flipped',   // 转换条件：武将牌翻面
    isLordSkill: false,
    description: '当你需要使用【酒】时，若你是背面朝上，你可以翻面视为使用一张【酒】。'
};
