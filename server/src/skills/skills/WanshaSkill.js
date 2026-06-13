/**
 * WanshaSkill - 完杀（贾诩）
 *
 * 技能描述：锁定技，除你以外，只有处于濒死状态的角色才能使用【桃】。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发方式：turnStartOn 时点（2026-06-11 修正：原 playPhaseBegin 错，应为回合开始时）
 *
 * 设计说明（方案 E：技能类化迁移，第 12 批锁定技）：
 * - turnStartOn 标记 `player.markers.wansha.active = true`（本回合完杀激活）
 * - turnEndAfter 清理 markers.wansha（避免跨回合状态泄露）
 * - canRescueWithTao 查**所有玩家**的 markers.wansha.active（不依赖 ctx.wanshaOwner）
 * - **官方规则完全对齐**：
 *   - 完杀生效时：除自己以外的角色
 *   - 只能用桃的情况：濒死角色本人
 *   - 第三方（既不是自己，也不是濒死角色）不能用桃救人
 * - **修复 v2:84 P1 bug**：旧实现"currentPlayer===player"守卫多余（完杀是技能不是回合内行动）
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.wansha 开关切换）：
 * - GameEngine.handleDyingAsync (GameEngine.js:2851-2863) wanshaActive 判断
 * - SkillExecutor.executeWansha (SkillExecutor.js:2412-2424, 已死代码)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'（UI 分类字段），无 effectCategory
 * - 元数据已统一为 LOCKED 类型
 *
 * ⭐ 2026-06-11 修正：原 design 使用 ctx.wanshaOwner 协议 + 无时点
 *   - 错 1：完杀是回合开始时激活，不是出牌阶段开始时
 *   - 错 2：ctx.wanshaOwner 是外部依赖，调用方忘传就失效
 *   - 修正：turnStartOn + markers.wansha.active + SkillRegistry 扫描所有 markers
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class WanshaSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['turnStartOn']  // 2026-06-11 修正：回合开始时激活
        }, engine);
    }

    /**
     * 回合开始时点：标记本回合完杀激活
     * @param {object} ctx - turnStartOn 上下文
     * @param {Player} player - 当前回合玩家
     */
    onTurnStartOn(ctx, player) {
        if (!player || player.isDead) return;
        if (!player.markers.wansha) {
            player.markers.wansha = { active: true, owner: player.id };
        } else {
            player.markers.wansha.active = true;
            player.markers.wansha.owner = player.id;
        }
    }

    /**
     * 回合结束后清理（避免跨回合状态泄露）
     * @param {object} ctx - turnEndAfter 上下文
     * @param {Player} player - 当前回合玩家
     */
    onTurnEndAfter(ctx, player) {
        if (!player || !player.markers.wansha) return;
        player.markers.wansha.active = false;
    }

    /**
     * 濒死状态时该玩家能否用【桃】救援濒死角色
     * 完美复刻 官方规则"除你以外，只有处于濒死状态的角色才能使用【桃】"
     *
     * @param {Player} player - 当前被询问使用桃的玩家
     * @param {Player} dyingPlayer - 濒死状态的角色
     * @param {object} ctx - { ... }
     * @returns {boolean} true = 可以使用桃
     */
    canRescueWithTao(player, dyingPlayer, ctx) {
        // 默认允许救援
        // 完杀的限制仅当"场上有人完杀激活 + 不是完杀者本人 + 不是濒死角色"时生效
        const wanshaOwner = this._findWanshaOwner();
        if (!wanshaOwner) return true;
        if (wanshaOwner.isDead) return true;  // 完杀者已死 → 无效
        if (player.id === wanshaOwner.id) return true;  // 完杀者自己 → 允许
        if (player.id === dyingPlayer.id) return true;  // 濒死者自己 → 允许
        // 第三方救人 → 阻止
        return false;
    }

    /**
     * 查找当前场上激活完杀的玩家
     * 扫描所有 player.markers.wansha.active = true 的玩家
     */
    _findWanshaOwner() {
        const players = this.engine?.players || [];
        for (const p of players) {
            if (p.markers?.wansha?.active) {
                return p;
            }
        }
        return null;
    }
}

/**
 * 完杀技能元数据
 * 与 shared/skills.js 中的 wansha 元数据完全一致
 */
export const WANSHA_META = {
    id: 'wansha',
    name: '完杀',
    source: SKILL_SOURCES.HERO,
    type: 'locked',
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: 'SELF',
    triggers: ['turnStartOn'],  // 2026-06-11 修正：回合开始时激活
    revealBehavior: 'auto',  // 锁定技在濒死时自动亮将
    description: '锁定技，除你以外，只有处于濒死状态的角色才能使用【桃】。'
};
