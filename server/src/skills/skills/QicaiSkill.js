/**
 * QicaiSkill - 奇才（黄月英）
 *
 * 技能描述：锁定技，你使用锦囊牌无距离限制。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发方式：监听 modifyCardRange 时点（设置 noDistanceLimit flag）
 *
 * 设计说明（方案 E：技能类化迁移，第 21 批）：
 * - **官方规则完全对齐**：
 *   - 仅锦囊牌生效（不适用于杀/闪/桃等基本牌）
 *   - 锦囊 = card.type === 'trick' || 'delayTrick' || 在锦囊 cardKey 列表中
 *   - 效果：使用锦囊时无视距离
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 * - 不需持久化状态
 *
 * 亮将时机（2026-07-16 双暗将模式）：
 * - 主动亮将：使用锦囊牌时由 askRevealHiddenSkillsForCardUse 询问
 * - 暗将状态下 onModifyCardRange 不生效（由 isHidden() 守卫）
 * - 亮将后通过 onModifyCardRange 设置 noDistanceLimit=true 生效
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.qicai 开关切换）：
 * - GameEngine.handleTimingModifyCardRange (GameEngine.js:4460-4471, 已迁移到 dispatchTiming)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='distanceLimit'（UI 分类字段）
 * - 元数据已统一为 LOCKED 类型
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS, isTrickCard } from '../BaseSkill.js';

export class QicaiSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['modifyCardRange']  // 监听 modifyCardRange 时点设置 noDistanceLimit
        }, engine);
    }

    /**
     * modifyCardRange 时点处理：奇才对锦囊牌设置 noDistanceLimit
     *
     * 生效条件：
     *   - 非暗将状态（isHidden()=false，由 askRevealHiddenSkillsForCardUse 在用牌前询问亮将）
     *   - 当前卡牌为锦囊牌（含延时锦囊）
     *
     * 效果：设置 ctx.noDistanceLimit = true，让 getValidTargets 跳过 shunshou/bingliang 的距离检查
     *
     * @param {object} ctx - { player, cardKey, card, noDistanceLimit, distanceModifier }
     * @param {Player} player - 当前玩家
     */
    onModifyCardRange(ctx, player) {
        if (!player || player.isDead) return;
        // 暗将守卫：未亮将时奇才不生效（符合"时点由技能类自行决定"设计原则）
        if (this.isHidden()) return;
        // 架构修复（H3，2026-07-27）：添加 owner 检查
        //   根因：triggerTiming 阶段2 按座次遍历所有玩家的技能实例，QicaiSkill 缺少 owner 检查，
        //         导致场上任何玩家亮将黄月英后，所有玩家使用锦囊牌都无视距离限制
        //         （日志证据：AI1 在 AI2 亮将黄月英后，对距离5的 AI5 使用兵粮寸断成功）
        //   修复：奇才只对技能拥有者本人的用牌生效，与 HorseSkill.onModifyDistance 的 owner 检查同构
        if (!this.isOwnedBy(ctx.player)) return;
        // 修复（2026-07-21 Bug 2）：复用 shared 层 isTrickCard 公共辅助函数
        //   原实现：本类自有 _isTrickCard 方法，与 WeimuSkill 重复，违反硬性规则 5/6
        //   修复：删除 _isTrickCard，直接用 isTrickCard，与 WeimuSkill 同源
        if (!isTrickCard(ctx?.card, ctx?.cardKey)) return;
        ctx.noDistanceLimit = true;
    }

    /**
     * 声明奇才在使用锦囊牌时需要询问亮将
     * 奇才对锦囊牌生效（无距离限制），非锦囊牌不需要亮将
     *
     * @param {Object} card - 卡牌对象
     * @param {string} cardKey - 卡牌 key（可能是 useAs 转化后的）
     * @returns {boolean}
     */
    shouldRevealForCardUse(card, cardKey) {
        return isTrickCard(card, cardKey);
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
    triggers: ['modifyCardRange'],  // 监听 modifyCardRange 时点
    revealBehavior: 'prompt',  // 主动亮将：使用锦囊牌时由 askRevealHiddenSkillsForCardUse 询问（与 shared/skills.js 对齐）
    description: '锁定技，你使用锦囊牌无距离限制。',
    heroId: 'huangyueying'
};
