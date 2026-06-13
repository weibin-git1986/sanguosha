/**
 * KongchengSkill - 空城（诸葛亮）
 *
 * 技能描述：锁定技，当你没有手牌时，你不能成为【杀】或【决斗】的目标。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发方式：纯被动（统一查询接口，不监听时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 12 批锁定技）：
 * - 完美复刻 GameEngine.handleTimingBeforeTargeted (GameEngine.js:5187-5193) 的空城处理
 * - 通过统一查询接口 canBeTargetedByCard 实现
 * - **官方规则完全对齐**：
 *   - 条件：自己没有手牌
 *   - 效果：不能成为【杀】或【决斗】的目标
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 * - 不需持久化状态（手牌 = 0 是瞬时状态）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.kongcheng 开关切换）：
 * - GameEngine.handleTimingBeforeTargeted (GameEngine.js:5187-5193)
 * - GameEngine.executeKongcheng (GameEngine.js:4544-4548)
 * - SkillExecutor.executeKongcheng (SkillExecutor.js:617-627, 已死代码)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端无独立的 executeKongcheng，由 trigger='phaseUse' 决定（但实际是被动过滤）
 * - 元数据已统一为 LOCKED 类型
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class KongchengSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: []  // 纯被动，用统一查询接口
        }, engine);
    }

    /**
     * 是否可以被某张卡牌选为目标
     * 完美复刻 官方规则"当你没有手牌时，你不能成为【杀】或【决斗】的目标"
     *
     * @param {Player} player - 待作为目标的玩家（即"自己"）
     * @param {string} cardKey - 使用的卡牌 key
     * @returns {boolean} false = 过滤掉（空城生效）
     */
    canBeTargetedByCard(player, cardKey, card, ctx) {
        if (player.isDead) return true;
        if (player.handCards.length > 0) return true;
        // 手牌为空 + 杀/决斗 → 过滤
        return !(cardKey === 'sha' || cardKey === 'juedou');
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
    triggers: [],
    revealBehavior: 'auto',  // 锁定技在杀/决斗时自动亮将
    description: '锁定技，当你没有手牌时，你不能成为【杀】或【决斗】的目标。'
};
