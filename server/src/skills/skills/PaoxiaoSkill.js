/**
 * PaoxiaoSkill - 咆哮（张飞）
 *
 * 技能描述：锁定技，出牌阶段，你可以使用任意张【杀】。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发方式：turnStartOn 时点（2026-06-11 修正：与完杀统一回合开始时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 12 批锁定技）：
 * - turnStartOn 标记 `player.markers.paoxiao.active = true`（本回合咆哮激活）
 * - turnEndAfter 清理 markers.paoxiao（避免跨回合状态泄露）
 * - getShaUsageLimit 读 markers.paoxiao.active + ctx.phase === 'play' 判断
 * - **官方规则完全对齐**："出牌阶段，你可以使用任意张【杀】" = 无次数限制
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.paoxiao 开关切换）：
 * - GameEngine.executePlayPhase 中咆哮处理
 * - SkillExecutor.executePaoxiao (SkillExecutor.js:586-588, 已死代码)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'（UI 分类字段），无 effectCategory
 * - 元数据已统一为 LOCKED 类型
 *
 * ⭐ 2026-06-11 修正：原 design 使用 ctx.phase === 'play' 判断（无需时点）
 *   - 错：咆哮是回合开始时激活的状态，不是每张杀都查 phase
 *   - 修正：turnStartOn + markers.paoxiao.active + getShaUsageLimit 内部查 phase 仅用于约束
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class PaoxiaoSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            // 修复（2026-07-14）：增加 turnEndAfter 时点用于清理 markers（原仅 turnStartOn）
            triggers: ['turnStartOn', 'turnEndAfter']
        }, engine);
    }

    /**
     * 回合开始时点：标记本回合咆哮激活
     * @param {object} ctx - turnStartOn 上下文
     * @param {Player} player - 当前回合玩家
     */
    onTurnStartOn(ctx, player) {
        if (!player || player.isDead) return;
        if (!player.markers.paoxiao) {
            player.markers.paoxiao = { active: true };
        } else {
            player.markers.paoxiao.active = true;
        }
    }

    /**
     * 回合结束后清理（避免跨回合状态泄露）
     * 修复（2026-07-14）：改为 clearMarkers，与裸衣/完杀等技能统一清理风格
     *   原 active=false 保留空对象 {active:false} 跨回合，clearMarkers 彻底清空命名空间
     *   下回合 onTurnStartOn 会重新初始化，无读取风险
     * @param {object} ctx - turnEndAfter 上下文
     * @param {Player} player - 当前回合玩家
     */
    onTurnEndAfter(ctx, player) {
        if (!player) return;
        this.clearMarkers(player);
    }

    /**
     * 杀的使用次数上限
     * 完美复刻 官方规则"出牌阶段，你可以使用任意张【杀】"
     *
     * @returns {number} Infinity（无限制）
     */
    getShaUsageLimit(player, ctx) {
        if (player.isDead) return 1;
        if (!player.markers?.paoxiao?.active) return 1;
        // 咆哮 = 出牌阶段无限杀
        // 注：咆哮仅在出牌阶段内生效（不是任意阶段）
        if (ctx && ctx.phase === 'play') {
            return Infinity;
        }
        return 1;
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
    triggers: ['turnStartOn', 'turnEndAfter'],  // 修复（2026-07-14）：增加 turnEndAfter 用于清理
    revealBehavior: 'auto',  // 锁定技在出牌阶段开始时自动亮将
    description: '锁定技，出牌阶段，你可以使用任意张【杀】。'
};
