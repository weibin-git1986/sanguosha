/**
 * QianxunSkill - 谦逊（陆逊）
 *
 * 技能描述：锁定技，你不能成为【顺手牵羊】和【乐不思蜀】的目标。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发时点：beforeTargeted（成为目标前时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 21 批 + #9 emit 下沉）：
 * - 完美复刻 GameEngine.handleTimingBeforeTargeted 的谦逊处理（已下沉到本类）
 * - 通过 canBeTargetedByCard 统一查询接口判断 + onBeforeTargeted 时点处理副作用
 * - **官方规则完全对齐**：
 *   - 仅过滤【顺手牵羊】(shunshou) + 【乐不思蜀】(lebusishu)
 *   - 不能成为目标 = 过滤掉，不能选择陆逊为牌目标
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 * - 不需持久化状态
 *
 * emit 下沉（2026-06-27）：
 * - 副作用（reveal/log/emit skill_activated/cancelled）从 GameEngine 下沉到本类 onBeforeTargeted
 * - GameEngine.handleTimingBeforeTargeted 改为无条件 dispatchTiming('beforeTargeted', ctx, target)
 *
 * 旧实现位置（已下沉到本类，GameEngine 内联代码已删除）：
 * - GameEngine.handleTimingBeforeTargeted (GameEngine.js, 谦逊分支)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='cardTarget'（UI 分类字段）
 * - 元数据已统一为 LOCKED 类型
 *
 * 迁移模式：与空城/帷幕同模式（都使用 canBeTargetedByCard + onBeforeTargeted）
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class QianxunSkill extends LockedSkill {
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
     * 完美复刻 官方规则"你不能成为【顺手牵羊】和【乐不思蜀】的目标"
     *
     * @param {Player} player - 待作为目标的玩家（即"自己"）
     * @param {string} cardKey - 使用的卡牌 key
     * @returns {boolean} false = 过滤掉（谦逊生效）
     */
    canBeTargetedByCard(player, cardKey, card, ctx) {
        if (player.isDead) return true;
        // 仅过滤顺手牵羊 + 乐不思蜀
        return !(cardKey === 'shunshou' || cardKey === 'lebusishu');
    }

    /**
     * beforeTargeted 时点处理：副作用（reveal/log/emit + cancelled）
     * 下沉自 GameEngine.handleTimingBeforeTargeted 的谦逊分支
     *
     * @param {object} context - { source, target, cardKey, card, cancelled, cancelReason }
     * @param {Player} player - 被选为目标的玩家（即"自己"）
     */
    async onBeforeTargeted(context, player) {
        if (!context || !player || player.isDead) return;
        if (context.cancelled) return;  // 已被其他技能取消

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 谦逊只对"被指定的目标"生效，非目标玩家的谦逊实例直接跳过
        if (!this.isOwnedBy(context.target)) return;

        const { cardKey, card } = context;
        if (this.canBeTargetedByCard(player, cardKey, card, context)) return;  // 可以成为目标 → 不处理

        const e = this.engine;
        const cardName = cardKey === 'shunshou' ? '顺手牵羊' : '乐不思蜀';
        await e.revealHiddenSkillIfNeeded(player, '谦逊');
        // Bug 17 修复（2026-07-21）：锁定技使用"生效"而非"发动"
        // 复用 LockedSkill.logLockedSkillActivation 公共方法（避免重复字符串拼接）
        this.logLockedSkillActivation(player, `不能成为${cardName}的目标`);
        e.emit('skill_activated', { playerId: player.id, skillId: 'qianxun', message: `谦逊：不能成为${cardName}的目标` });
        context.cancelled = true;
        context.cancelReason = `目标有谦逊，不能成为${cardName}的目标`;
    }
}

/**
 * 谦逊技能元数据
 * 与 shared/skills.js 中的 qianxun 元数据完全一致
 */
export const QIANXUN_META = {
    id: 'qianxun',
    name: '谦逊',
    source: SKILL_SOURCES.HERO,
    type: 'locked',
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: 'SELF',
    triggers: ['beforeTargeted'],
    revealBehavior: 'auto',  // 锁定技在被选为顺手牵羊/乐不思蜀目标时自动亮将
    description: '锁定技，你不能成为【顺手牵羊】和【乐不思蜀】的目标。',
    heroId: 'luxun'
};
