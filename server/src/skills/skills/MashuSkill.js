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
 * 亮将逻辑（2026-07-24 修复）：
 * - 取消 shouldRevealForCardUse（原逻辑对距离1的目标出杀也会询问亮将，不合理）
 * - 改为 canRevealManually 返回 true：玩家可在出牌阶段主动点击马术按钮亮将
 * - 亮将后距离修正自然生效（getDistanceModifier 的 isHidden 守卫放行）
 * - 官方规则对齐：马术是锁定技，亮将时机由玩家自主决定
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.mashu 开关切换）：
 * - GameEngine.handleTimingModifyDistance (GameEngine.js:4824-4832)
 * - SkillExecutor.executeMashu (SkillExecutor.js:521-530, 已死代码)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端无独立的 executeMashu，由 trigger 决定
 * - 元数据已统一为 LOCKED 类型
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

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
     * 修复（2026-07-26 Bug 3）：添加 isOwnedBy(from) 检查
     *   根因：SkillRegistry.getDistanceModifier 遍历所有玩家的技能实例聚合距离修正，
     *         原实现缺少 owner 检查，导致其他玩家也能获得马术的距离-1 修正
     *         （如 AI 玩家 A 有马术，玩家 B 没有马术，但 B 出杀时也会获得 -1 距离修正）
     *   修复：复用 BaseSkill.isOwnedBy 公共辅助函数，仅当 from 是技能拥有者时返回 -1
     *   设计原则：复用已有基础设施（isOwnedBy）、责权明确（owner 检查由技能类负责）
     *
     * @param {Player} from - 距离计算起点玩家
     * @param {Player} to - 距离计算终点玩家
     * @param {object} ctx - { phase, ... }
     * @returns {number} 距离修正值（-1 = 距离-1）
     */
    getDistanceModifier(from, to, ctx) {
        // 修复（2026-07-26 Bug 3）：仅技能拥有者享受距离修正
        if (!this.isOwnedBy(from)) return 0;
        if (from.isDead) return 0;
        if (from.id === to.id) return 0; // 不对自己生效
        return -1;
    }

    /**
     * 声明马术可由玩家在出牌阶段主动亮将
     *
     * 2026-07-24 修复：取消原 shouldRevealForCardUse 逻辑（用牌前自动询问），
     * 改为玩家主动点击马术按钮亮将。
     * 原因：原逻辑对距离1的目标出杀也会触发亮将询问，体验差且不符合官方规则。
     * 亮将后距离修正自然生效（getDistanceModifier 的 isHidden 守卫放行）。
     *
     * @returns {boolean} true 表示可主动亮将
     */
    canRevealManually() {
        return true;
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
    revealBehavior: 'prompt',
    manualReveal: true,  // 2026-07-24: 玩家可在出牌阶段主动亮将
    description: '锁定技，你计算与其他角色的距离-1。'
};
