/**
 * MashuSkill - 马术（马超）
 *
 * 技能描述：锁定技，你计算与其他角色的距离-1。
 * 技能类型：锁定技（type: 'locked'）
 * 触发时点：距离计算时点 modifyDistance
 * 效果：from 到 其他角色 的距离 -1
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 GameEngine.handleTimingModifyDistance 中马术的处理逻辑
 * - 通过统一查询接口 getDistanceModifier 实现距离修正
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 * - 不需持久化状态
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.mashu 开关切换）：
 * - GameEngine.handleTimingModifyDistance (GameEngine.js:4824-4832)
 * - SkillExecutor.executeMashu (SkillExecutor.js:521-530, 已死代码)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端无独立的 executeMashu，由 trigger 决定
 * - 元数据已统一为 LOCKED 类型
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS, DISTANCE_LIMITED_CARDS } from '../BaseSkill.js';

export class MashuSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,  // 锁定技是特殊被动技
            triggers: []  // 马术用 getDistanceModifier 统一查询接口，不监听时点
        }, engine);
    }

    /**
     * 距离修正：from 装备马术时，from→to 距离 -1
     * 完美复刻 GameEngine.handleTimingModifyDistance 中马术的处理
     *
     * @param {Player} from - 距离计算起点玩家
     * @param {Player} to - 距离计算终点玩家
     * @param {object} ctx - { phase, ... }
     * @returns {number} 距离修正值（-1 = 距离-1）
     */
    getDistanceModifier(from, to, ctx) {
        if (from.isDead) return 0;
        if (from.id === to.id) return 0; // 不对自己生效
        return -1;
    }

    /**
     * 声明马术在使用有距离限制的卡牌时需要询问亮将
     * 有距离限制的卡牌：杀（含属性杀）/顺手牵羊/兵粮寸断
     * 过河拆桥无距离限制，不需要亮将马术
     *
     * @param {Object} card - 卡牌对象
     * @param {string} cardKey - 卡牌 key（可能是 useAs 转化后的）
     * @returns {boolean}
     */
    shouldRevealForCardUse(card, cardKey) {
        return DISTANCE_LIMITED_CARDS.includes(cardKey);
    }
}

/**
 * 马术技能元数据
 * 与 shared/skills.js 中的 mashu 元数据完全一致
 */
export const MASHU_META = {
    id: 'mashu',
    name: '马术',
    source: SKILL_SOURCES.HERO,
    type: 'locked',
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: 'SELF',
    triggers: [],  // 不监听时点，用 getDistanceModifier 统一查询接口
    revealBehavior: 'prompt',  // 主动亮将：使用有距离限制的卡牌时由 askRevealHiddenSkillsForCardUse 询问
    description: '锁定技，你计算与其他角色的距离-1。'
};
