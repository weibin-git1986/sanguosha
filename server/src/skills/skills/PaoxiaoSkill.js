/**
 * PaoxiaoSkill - 咆哮（张飞）
 *
 * 技能描述：锁定技，出牌阶段，你可以使用任意张【杀】。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发方式：无时点触发（查询式接口，由 SkillRegistry.getShaUsageLimit 聚合调用）
 *
 * 设计说明（方案 E：技能类化迁移，第 12 批锁定技）：
 * - **官方规则完全对齐**："出牌阶段，你可以使用任意张【杀】" = 无次数限制
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 * - 亮将走 shouldRevealForCardUse 钩子（使用杀时由 askRevealHiddenSkillsForCardUse 询问）
 *
 * ⭐ 2026-07-17 修正：移除 turnStartOn + markers.paoxiao.active 机制
 *   - 原设计：turnStartOn 标记 markers.paoxiao.active，getShaUsageLimit 读 markers 判断
 *   - 问题：暗将状态下 onTurnStartOn 无条件设置 markers.paoxiao.active=true，
 *     Utils.getPlayerStateSummary 通过 markers.X.active=true 检测会显示"状态: 咆哮"，
 *     即使张飞是暗将仍泄露状态（违反暗将规则，45+ 处日志泄露）
 *   - 修正：参照 WanshaSkill 2026-07-16 先例，移除 turnStartOn + markers 机制，
 *     getShaUsageLimit 直接检查 ctx.phase === 'play' 返回 Infinity，
 *     暗将守卫由 SkillRegistry.getShaUsageLimit 统一处理（isHidden 跳过）
 *   - 优势：无跨回合状态，无 marker 泄露风险
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.paoxiao 开关切换）：
 * - GameEngine.executePlayPhase 中咆哮处理
 * - SkillExecutor.executePaoxiao (SkillExecutor.js:586-588, 已死代码)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'（UI 分类字段），无 effectCategory
 * - 元数据已统一为 LOCKED 类型
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS, SHA_KEYS } from '../BaseSkill.js';

export class PaoxiaoSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            // 2026-07-17 修正：移除 turnStartOn/turnEndAfter，无时点触发
            // 咆哮是查询式锁定技，由 SkillRegistry.getShaUsageLimit 聚合调用
            triggers: []
        }, engine);
    }

    /**
     * 杀的使用次数上限
     * 完美复刻 官方规则"出牌阶段，你可以使用任意张【杀】"
     *
     * 暗将守卫已由 SkillRegistry.getShaUsageLimit 统一处理（2026-07-16）：
     *   - 暗将状态下 isHidden()=true，SkillRegistry 跳过此技能不调用 getShaUsageLimit
     *   - 亮将后 isHidden()=false，正常调用返回 Infinity
     *
     * @param {Player} player - 当前回合玩家
     * @param {object} ctx - 上下文，含 phase 字段
     * @returns {number} 出牌阶段返回 Infinity（无限制），其他阶段返回 1（标准）
     */
    getShaUsageLimit(player, ctx) {
        if (player.isDead) return 1;
        // 咆哮 = 出牌阶段无限杀
        // 注：咆哮仅在出牌阶段内生效（不是任意阶段）
        // 暗将守卫已由 SkillRegistry.getShaUsageLimit 统一处理
        if (ctx && ctx.phase === 'play') {
            return Infinity;
        }
        return 1;
    }

    /**
     * 声明咆哮在使用杀时需要询问亮将
     * 咆哮对杀（含属性杀）生效，非杀卡牌不需要亮将
     *
     * @param {Object} card - 卡牌对象
     * @param {string} cardKey - 卡牌 key（可能是 useAs 转化后的）
     * @returns {boolean}
     */
    shouldRevealForCardUse(card, cardKey) {
        return SHA_KEYS.includes(cardKey);
    }
}

/**
 * 咆哮技能元数据
 * 与 shared/skills.js 中的 paoxiao 元数据完全一致
 */
export const PAOXIAO_META = {
    id: 'paoxiao',
    name: '咆哮',
    source: SKILL_SOURCES.HERO,
    type: 'locked',
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: 'SELF',
    triggers: [],  // 2026-07-17 修正：查询式锁定技，无时点触发
    revealBehavior: 'prompt',  // 主动亮将：使用杀时由 askRevealHiddenSkillsForCardUse 询问（与 shared/skills.js 对齐）
    description: '锁定技，出牌阶段，你可以使用任意张【杀】。'
};
