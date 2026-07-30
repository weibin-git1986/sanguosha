/**
 * KongchengSkill - 空城（诸葛亮）
 *
 * 技能描述：锁定技，当你没有手牌时，你不能成为【杀】或【决斗】的目标。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发时点：beforeTargeted（成为目标前时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 12 批锁定技 + #9 emit 下沉）：
 * - 完美复刻 GameEngine.handleTimingBeforeTargeted 的空城处理（已下沉到本类）
 * - 通过 canBeTargetedByCard 统一查询接口判断 + onBeforeTargeted 时点处理副作用
 * - **官方规则完全对齐**：
 *   - 条件：自己没有手牌
 *   - 效果：不能成为【杀】或【决斗】的目标
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 * - 不需持久化状态（手牌 = 0 是瞬时状态）
 *
 * emit 下沉（2026-06-27）：
 * - 副作用（reveal/log/emit skill_activated/cancelled）从 GameEngine 下沉到本类 onBeforeTargeted
 * - GameEngine.handleTimingBeforeTargeted 改为无条件 dispatchTiming('beforeTargeted', ctx, target)
 *
 * 旧实现位置（已下沉到本类，GameEngine 内联代码已删除）：
 * - GameEngine.handleTimingBeforeTargeted (GameEngine.js, 空城分支)
 * - GameEngine.executeKongcheng (GameEngine.js, 已死代码)
 * - SkillExecutor.executeKongcheng (SkillExecutor.js, 已死代码)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端无独立的 executeKongcheng，由 trigger='phaseUse' 决定（但实际是被动过滤）
 * - 元数据已统一为 LOCKED 类型
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS, SHA_KEYS } from '../BaseSkill.js';

export class KongchengSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['beforeTargeted']  // 注册 beforeTargeted 时点
        }, engine);
    }

    /**
     * 是否可以被某张卡牌选为目标（查询接口，AI 选目标用）
     * 完美复刻 官方规则"当你没有手牌时，你不能成为【杀】或【决斗】的目标"
     *
     * @param {Player} player - 待作为目标的玩家（即"自己"）
     * @param {string} cardKey - 使用的卡牌 key
     * @returns {boolean} false = 过滤掉（空城生效）
     */
    canBeTargetedByCard(player, cardKey, card, ctx) {
        if (player.isDead) return true;
        if (player.handCards.length > 0) return true;
        // 手牌为空 + 杀（含雷杀/火杀/冰杀）/决斗 → 过滤
        // 复用 BaseSkill 导出的 SHA_KEYS，避免硬编码杀变体清单
        return !(SHA_KEYS.includes(cardKey) || cardKey === 'juedou');
    }

    /**
     * beforeTargeted 时点处理：副作用（reveal/log/emit + cancelled）
     * 下沉自 GameEngine.handleTimingBeforeTargeted 的空城分支
     *
     * @param {object} context - { source, target, cardKey, card, cancelled, cancelReason }
     * @param {Player} player - 被选为目标的玩家（即"自己"）
     */
    async onBeforeTargeted(context, player) {
        if (!context || !player || player.isDead) return;
        if (context.cancelled) return;  // 已被其他技能取消

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 空城只对"被指定的目标"生效，非目标玩家的空城实例直接跳过
        if (!this.isOwnedBy(context.target)) return;

        const { cardKey, card } = context;
        if (this.canBeTargetedByCard(player, cardKey, card, context)) return;  // 可以成为目标 → 不处理

        const e = this.engine;
        const cardName = SHA_KEYS.includes(cardKey) ? '杀' : '决斗';
        await e.revealHiddenSkillIfNeeded(player, '空城');
        // Bug 17 修复（2026-07-21）：锁定技使用"生效"而非"发动"
        // 复用 LockedSkill.logLockedSkillActivation 公共方法（避免重复字符串拼接）
        this.logLockedSkillActivation(player, `手牌为空时不可成为【${cardName}】的目标`);
        e.emit('skill_activated', { playerId: player.id, skillId: 'kongcheng', message: `空城：不可被${cardName}` });
        context.cancelled = true;
        context.cancelReason = `目标空城，不可被${cardName}`;
    }
}

/**
 * 空城技能元数据
 * 与 shared/skills.js 中的 kongcheng 元数据完全一致
 */
export const KONGCHENG_META = {
    id: 'kongcheng',
    name: '空城',
    source: SKILL_SOURCES.HERO,
    type: 'locked',
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: 'SELF',
    triggers: ['beforeTargeted'],
    revealBehavior: 'auto',  // 锁定技在杀/决斗时自动亮将
    description: '锁定技，当你没有手牌时，你不能成为【杀】或【决斗】的目标。'
};
