/**
 * QianxunSkill - 谦逊（陆逊）
 *
 * 技能描述：锁定技，你不能成为【顺手牵羊】和【乐不思蜀】的目标。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发方式：纯被动（统一查询接口，不监听时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 21 批）：
 * - 完美复刻 GameEngine.handleTimingBeforeTargeted (GameEngine.js:5277-5285) 的谦逊处理
 * - 通过统一查询接口 canBeTargetedByCard 实现
 * - **官方规则完全对齐**：
 *   - 仅过滤【顺手牵羊】(shunshou) + 【乐不思蜀】(lebusishu)
 *   - 不能成为目标 = 过滤掉，不能选择陆逊为牌目标
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 * - 不需持久化状态
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.qianxun 开关切换）：
 * - GameEngine.handleTimingBeforeTargeted (GameEngine.js:5277-5285, 内联 9 行)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='cardTarget'（UI 分类字段）
 * - 元数据已统一为 LOCKED 类型
 *
 * 迁移模式：与空城/帷幕同模式（都使用 canBeTargetedByCard 统一接口）
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class QianxunSkill extends LockedSkill {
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
    triggers: [],
    revealBehavior: 'auto',  // 锁定技在被选为顺手牵羊/乐不思蜀目标时自动亮将
    description: '锁定技，你不能成为【顺手牵羊】和【乐不思蜀】的目标。',
    heroId: 'luxun'
};
