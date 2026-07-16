/**
 * WanshaSkill - 完杀（贾诩）
 *
 * 技能描述：锁定技，除你以外，只有处于濒死状态的角色才能使用【桃】。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发方式：onDying 时点（自己回合内有人濒死时亮将）
 *
 * 设计说明（方案 E：技能类化迁移，第 12 批锁定技）：
 * - **官方规则完全对齐**：
 *   - 完杀生效时：除自己以外的角色
 *   - 只能用桃的情况：濒死角色本人
 *   - 第三方（既不是自己，也不是濒死角色）不能用桃救人
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 *
 * 亮将时机（2026-07-16 双暗将模式）：
 * - 主动亮将：自己回合内有人濒死时通过 onDying 时点触发
 * - 非自己回合不亮将（完杀仅在自己回合生效）
 * - 暗将状态下 canRescueWithTao 返回 true（不阻止救援，由 SkillRegistry 聚合接口 isHidden 守卫统一处理）
 * - 亮将后 canRescueWithTao 返回 false（阻止第三方桃救援）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.wansha 开关切换）：
 * - GameEngine.rescueDyingAsync (GameEngine.js:2851-2863) wanshaActive 判断
 * - SkillExecutor.executeWansha (SkillExecutor.js:2412-2424, 已死代码)
 *
 * ⭐ 2026-07-16 修正：移除 turnStartOn + markers.wansha 机制
 *   - 原设计：turnStartOn 标记 markers.wansha.active，canRescueWithTao 扫描 markers
 *   - 问题：暗将状态下 onTurnStartOn 的 isHidden 守卫阻止 marker 设置，导致死锁
 *   - 修正：改为 onDying 时点亮将，canRescueWithTao 直接检查 isHidden + 回合判断
 *   - 优势：亮将时机与技能效果直接相关（濒死时），无需跨回合状态
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class WanshaSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['onDying']  // 自己回合内有人濒死时亮将
        }, engine);
    }

    /**
     * onDying 时点处理：自己回合内有人濒死时触发亮将
     *
     * 生效条件：
     *   - 当前回合是完杀拥有者的回合
     *   - 技能处于暗将状态
     *
     * 注意：onDying 时点的 player 是濒死角色，不一定是完杀拥有者
     * 完杀拥有者通过 this._owner 获取，回合判断通过 this.engine.currentPlayer
     *
     * 方法名约定：timing='onDying' 以 'on' 开头，_timingToMethodName 直接返回 'onDying'
     *
     * @param {object} ctx - { player, source }（player 是濒死角色）
     * @param {Player} player - 濒死角色（不使用，仅满足签名约定）
     */
    onDying(ctx, player) {
        if (!this.engine) return;
        // 仅在自己回合内有人濒死时亮将
        const currentPlayer = this.engine.getCurrentPlayer?.() || this.engine.players?.[this.engine.currentPlayerIndex];
        if (!currentPlayer || currentPlayer.id !== this._owner?.id) return;
        if (!this.isHidden()) return;
        // 触发亮将
        this._revealForDying();
    }

    /**
     * 濒死时的亮将逻辑
     * 复用 checkAndRevealForSkill 公共入口
     */
    _revealForDying() {
        if (!this.engine) return;
        this.engine.checkAndRevealForSkill(this._owner, 'wansha', '自己回合内有人濒死时亮将');
    }

    /**
     * 濒死状态时该玩家能否用【桃】救援濒死角色
     * 完美复刻 官方规则"除你以外，只有处于濒死状态的角色才能使用【桃】"
     *
     * 亮将后生效逻辑：
     *   - 完杀拥有者自己 → 允许
     *   - 濒死角色自己 → 允许
     *   - 第三方救人 → 阻止
     *
     * 暗将状态下返回 true（不阻止救援），亮将后返回 false（阻止第三方）
     * 暗将守卫已由 SkillRegistry.canRescueWithTao 统一处理（2026-07-16）
     *
     * @param {Player} player - 当前被询问使用桃的玩家
     * @param {Player} dyingPlayer - 濒死状态的角色
     * @param {object} ctx - { ... }
     * @returns {boolean} true = 可以使用桃
     */
    canRescueWithTao(player, dyingPlayer, ctx) {
        // 完杀拥有者自己 → 允许
        if (player.id === this._owner?.id) return true;
        // 濒死角色自己 → 允许
        if (player.id === dyingPlayer.id) return true;
        // 第三方救人 → 阻止
        return false;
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
    triggers: ['onDying'],  // 自己回合内有人濒死时亮将
    revealBehavior: 'prompt',  // 主动亮将：濒死时由 onDying 时点触发
    description: '锁定技，除你以外，只有处于濒死状态的角色才能使用【桃】。'
};
