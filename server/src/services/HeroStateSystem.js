/**
 * HeroStateSystem — 武将状态系统（2026-07-25 新建，Bug 12）
 *
 * 职责：
 * 1. 提供"武将重置"（复原武将牌）公共接口 — 官方规则级操作
 * 2. 复合 FlipStateSystem（翻面）+ ChainStateSystem（横置）的状态重置
 * 3. 为未来"完整时点"扩展预留接口（当前不添加新时点）
 *
 * 设计背景（Bug 12 用户硬约束）：
 * - 用户决策：武将重置是规则上的操作，需抽象到合适的系统中
 * - 当前调用方：NiepanSkill（涅槃）步骤 b "复原武将牌"
 * - 未来扩展：可能用于其他觉醒技/限定技的武将牌复原场景
 *
 * 官方规则对齐（[三国杀完整规则.md] + [三国杀规则流程细则.md]）：
 * "复原武将牌" = 将武将牌重置为正面朝上状态 + 解除横置状态
 *   - 翻面 → 正面朝上（flipped = false）
 *   - 横置 → 解除横置（chained = false）
 *   - **不**清除标记（如梦魇标记）或持续性状态效果（如大雾/狂风）
 *   - **不**重新选择武将
 *
 * 复用原则（硬性规则 2/3/4）：
 * - 复用 FlipStateSystem.unflipPlayerAsync（不重复实现翻面逻辑）
 * - 复用 ChainStateSystem.unchainPlayerAsync（不重复实现横置逻辑）
 * - 责权区分：本系统只负责"复合编排"，底层状态变更委托给专用系统
 * - 统一入口：外部调用方通过 engine.heroStateSystem.resetHeroCardAsync 进入
 *
 * 时点设计（未来扩展，当前不实现）：
 *   1. beforeResetHeroCard  复原武将牌前（可被技能拦截）
 *   2. afterResetHeroCard   复原武将牌后
 * 用户硬约束："以后包括完整时点，但当前你先不用添加新增的时点"
 * 当前实现：仅委托 FlipStateSystem/ChainStateSystem 的现有时点（beforeFlip/afterFlip/beforeUnchain/afterUnchain）
 *
 * 双端同步：客户端需后续对齐（详见 MIGRATION_CLIENT_TODO.md）
 */

export class HeroStateSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 复原武将牌（武将重置公共接口）
     *
     * 官方规则操作：
     *   1. 将武将牌重置为正面朝上状态（flipped = false）
     *   2. 解除横置状态（chained = false）
     *
     * 不包含的操作（官方规则明确排除）：
     *   - 不清除标记（如梦魇标记）
     *   - 不清除持续性状态效果（如大雾/狂风）
     *   - 不重新选择武将
     *
     * 复用底层系统（责权区分）：
     *   - 翻面：FlipStateSystem.unflipPlayerAsync（触发 beforeFlip/afterFlip）
     *   - 横置：ChainStateSystem.unchainPlayerAsync（触发 beforeUnchain/afterUnchain）
     *   - 若已正面/已非横置，底层系统自动跳过（不重复触发时点）
     *
     * @param {Player} player - 要复原武将牌的玩家
     * @param {Object} options - { reason, source, skill }
     *   - reason: 触发原因（如 'niepan'）
     *   - source: 触发源玩家（用于时点上下文）
     *   - skill: 触发技能 ID（用于时点上下文）
     * @returns {Promise<{success: boolean, flipped: boolean, chained: boolean, reason?: string}>}
     *   - success: 是否成功执行（玩家死亡或无效时返回 false）
     *   - flipped: 复原后的翻面状态（始终为 false，若成功）
     *   - chained: 复原后的横置状态（始终为 false，若成功）
     */
    async resetHeroCardAsync(player, options = {}) {
        if (!player) {
            return { success: false, flipped: true, chained: true, reason: 'invalid_player' };
        }
        if (player.isDead) {
            return { success: false, flipped: true, chained: true, reason: 'player_dead' };
        }

        const e = this.engine;
        const reason = options.reason || 'reset';
        const resetOptions = {
            reason,
            source: options.source,
            skill: options.skill
        };

        // 未来扩展预留（当前不添加新时点）：
        // if (typeof e.triggerTiming === 'function') {
        //     await e.triggerTiming('beforeResetHeroCard', { player, ...resetOptions });
        //     if (beforeCtx.cancelled) return { success: false, ... };
        // }

        // 1. 翻回正面（flipped → false）
        //    复用 FlipStateSystem（已处理"已正面"跳过、beforeFlip/afterFlip 时点触发）
        let flipResult = { success: true, flipped: false };
        if (player.flipped) {
            if (e.flipStateSystem) {
                flipResult = await e.flipStateSystem.unflipPlayerAsync(player, resetOptions);
            } else {
                // 兜底：直接修改字段（理论上不会走到，FlipStateSystem 是必备系统）
                player.flipped = false;
            }
        }

        // 2. 解除横置（chained → false）
        //    复用 ChainStateSystem（已处理"已非横置"跳过、beforeUnchain/afterUnchain 时点触发）
        let chainResult = { success: true, chained: false };
        if (player.chained) {
            if (e.chainStateSystem) {
                chainResult = await e.chainStateSystem.unchainPlayerAsync(player, resetOptions);
            } else {
                // 兜底：直接修改字段
                player.chained = false;
            }
        }

        // 未来扩展预留（当前不添加新时点）：
        // if (typeof e.triggerTiming === 'function') {
        //     await e.triggerTiming('afterResetHeroCard', { player, ...resetOptions });
        // }

        // 统一日志（仅在确实发生重置时输出，避免冗余）
        if (player.flipped === false && player.chained === false &&
            (flipResult.success || chainResult.success)) {
            if (typeof e.log === 'function') {
                const playerName = e.getPlayerLogName ? e.getPlayerLogName(player) : player.name;
                e.log(`${playerName} 武将牌复原（正面朝上+解除横置）`, 'system', {
                    playerId: player.id,
                    reason,
                    skill: options.skill
                });
            }
        }

        return {
            success: true,
            flipped: player.flipped,
            chained: player.chained
        };
    }
}
