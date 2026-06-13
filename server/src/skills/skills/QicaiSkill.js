/**
 * QicaiSkill - 奇才（黄月英）
 *
 * 技能描述：锁定技，你使用锦囊牌无距离限制。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发方式：纯被动（统一查询接口，不监听时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 21 批）：
 * - 通过 getDistanceModifier 统一查询接口实现"锦囊无距离限制"
 * - **官方规则完全对齐**：
 *   - 仅锦囊牌生效（不适用于杀/闪/桃等基本牌）
 *   - 锦囊 = card.type === 'trick' || 'delayTrick' || 在锦囊 cardKey 列表中
 *   - 效果：使用锦囊时无视距离
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 * - 不需持久化状态
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.qicai 开关切换）：
 * - GameEngine.handleTimingModifyCardRange (GameEngine.js:5445-5467, 内联 7 行)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='distanceLimit'（UI 分类字段）
 * - 元数据已统一为 LOCKED 类型
 *
 * 时点设计（2026-06-12）：
 * - 奇才的功能是"过滤距离"，属于节点过滤
 * - 不挂时点，直接通过 getDistanceModifier 统一接口返回 -Infinity（= 无距离）
 * - GameEngine.handleTimingModifyCardRange 检测 noDistanceLimit=true 后跳过距离检查
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class QicaiSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: []  // 纯被动，用统一查询接口
        }, engine);
    }

    /**
     * 距离修正：from 是黄月英时，使用锦囊 → 距离 -Infinity
     * 完美复刻 官方规则"你使用锦囊牌无距离限制"
     *
     * @param {Player} from - 距离计算起点玩家
     * @param {Player} to - 距离计算终点玩家
     * @param {object} ctx - { card, cardKey, ... }
     * @returns {number} -Infinity 表示无距离限制
     */
    getDistanceModifier(from, to, ctx) {
        if (from.isDead) return 0;
        if (from.id === to.id) return 0; // 不对自己生效

        // 奇才只对锦囊生效
        const card = ctx?.card;
        const cardKey = ctx?.cardKey;
        if (!card && !cardKey) return 0;

        const isTrickCard = card?.type === 'trick' ||
                             card?.type === 'delayTrick' ||
                             ['guohe', 'shunshou', 'juedou', 'wuzhong', 'huogong',
                              'jiedao', 'nanman', 'wanjian', 'lebusishu', 'bingliang',
                              'shandian', 'tiesuo', 'taoyuan', 'wuxie'].includes(cardKey);
        if (!isTrickCard) return 0;

        // 锦囊牌 → 无距离限制
        return -Infinity;
    }
}

/**
 * 奇才技能元数据
 * 与 shared/skills.js 中的 qicai 元数据完全一致
 */
export const QICAI_META = {
    id: 'qicai',
    name: '奇才',
    source: SKILL_SOURCES.HERO,
    type: 'locked',
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: 'SELF',
    triggers: [],  // 不监听时点，用 getDistanceModifier 统一查询接口
    revealBehavior: 'auto',  // 锁定技在使用锦囊时自动亮将
    description: '锁定技，你使用锦囊牌无距离限制。',
    heroId: 'huangyueying'
};
