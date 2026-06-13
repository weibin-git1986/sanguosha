/**
 * FlipStateSystem — 翻面状态系统（最小可行版）
 *
 * 职责：
 * 1. 统一管理玩家翻面（flipped）状态的变更
 * 2. 提供 4 个标准接口：flipPlayerAsync / unflipPlayerAsync / toggleFlipAsync / isFlipped
 * 3. 触发统一的 afterFlip 时点（替代散布的 afterFlipOrChain 中的"翻面"部分）
 * 4. 发出统一的 player_flip 事件
 *
 * 设计目标：
 * - 解决 v2 报告 56 行 P2 任务"翻面/横置/连环状态事件 — 状态联动缺失"
 * - 为定品（陈群）等使用"翻面"效果的技能提供共用入口
 * - **最小可行版**：当前只新建系统+接口，**不**替换项目里 14+ 处零散翻面逻辑
 *   （保留作为后续 P2 任务 — 见 MIGRATION_CLIENT_TODO.md 记录 11.x）
 *
 * 时点列表：
 *   1. beforeFlip    翻面前（可被技能拦截）
 *   2. afterFlip     翻面后（替代 afterFlipOrChain 中的"翻面"部分）
 *
 * 兼容性：
 *   - 保留 afterFlipOrChain 时点（既有代码仍可监听，包含"翻面+横置"两类）
 *   - 保留 player_flip 事件（不变更事件名，向后兼容）
 *   - 保留 player.flipped 字段（不变更数据模型）
 *
 * 与横置（chained）的关系：
 *   - 横置（chained/chaining）和翻面（flipped）是两个独立的状态
 *   - 法恩（faen）等技能监听横置，翻面系统不参与
 *   - afterFlipOrChain 时点保留，**同时**触发 afterFlip（仅翻面）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 *   - 客户端无翻面系统概念
 *   - 客户端 player_flip 事件处理逻辑需后续对齐
 */

export class FlipStateSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 翻面（设 flipped = true）
     * - 若已翻面（flipped === true）则跳过，不重复触发
     * - 触发 beforeFlip 时点（可被拦截）
     * - 设 player.flipped = true + emit('player_flip')
     * - 触发 afterFlip 时点
     *
     * @param {Player} player - 要翻面的玩家
     * @param {Object} options - { reason, source, skill }
     * @returns {Promise<{success: boolean, flipped: boolean, reason?: string}>}
     */
    async flipPlayerAsync(player, options = {}) {
        if (!player) {
            return { success: false, flipped: false, reason: 'invalid_player' };
        }
        if (player.isDead) {
            return { success: false, flipped: false, reason: 'player_dead' };
        }
        if (player.flipped === true) {
            // 已经翻面，不重复触发
            return { success: true, flipped: true, reason: 'already_flipped' };
        }

        const e = this.engine;
        const reason = options.reason || 'skill';

        // 1. beforeFlip 时点（可被技能拦截）
        const beforeCtx = { player, fromFlipped: false, toFlipped: true, reason, source: options.source, skill: options.skill };
        if (typeof e.triggerTiming === 'function') {
            await e.triggerTiming('beforeFlip', beforeCtx);
            if (beforeCtx.cancelled) {
                return { success: false, flipped: false, reason: 'cancelled_by_skill' };
            }
        }

        // 2. 设状态 + emit
        player.flipped = true;
        if (typeof e.log === 'function') {
            const playerName = e.getPlayerLogName ? e.getPlayerLogName(player) : player.name;
            e.log(`${playerName} 武将牌翻面`, 'system', { playerId: player.id, reason });
        }
        if (typeof e.emit === 'function') {
            e.emit('player_flip', {
                playerId: player.id,
                flipped: true,
                reason,
                sourceId: options.source?.id,
                skillId: options.skill
            });
        }

        // 3. afterFlip 时点（替代 afterFlipOrChain 中的"翻面"部分）
        if (typeof e.triggerTiming === 'function') {
            await e.triggerTiming('afterFlip', { player, flipped: true, reason, source: options.source, skill: options.skill });
            // 第 19 批（2026-06-12）：翻面/横置分离 — FlipStateSystem 停止触发 afterFlipOrChain
            // 旧逻辑：翻面时同时触发 afterFlipOrChain（混合翻面+横置）
            // 新逻辑：法恩已迁到 afterFlip / afterChain 两个独立时点
            // 保留 afterFlipOrChain 触发会让法恩在 afterFlip + afterFlipOrChain 双触发
            // 因此**移除** afterFlipOrChain 触发
            // 注：项目里仍有 7+ 处直接 triggerTiming('afterFlipOrChain') 的旧代码（兜底保留）
        }

        return { success: true, flipped: true };
    }

    /**
     * 翻回正面（设 flipped = false）
     * - 若已正面（flipped === false）则跳过
     * - 触发 beforeFlip 时点
     * - 设 player.flipped = false + emit('player_flip')
     * - 触发 afterFlip 时点
     *
     * @param {Player} player
     * @param {Object} options - { reason, source, skill }
     * @returns {Promise<{success: boolean, flipped: boolean, reason?: string}>}
     */
    async unflipPlayerAsync(player, options = {}) {
        if (!player) {
            return { success: false, flipped: true, reason: 'invalid_player' };
        }
        if (player.isDead) {
            return { success: false, flipped: true, reason: 'player_dead' };
        }
        if (player.flipped === false) {
            return { success: true, flipped: false, reason: 'already_unflipped' };
        }

        const e = this.engine;
        const reason = options.reason || 'skill';

        const beforeCtx = { player, fromFlipped: true, toFlipped: false, reason, source: options.source, skill: options.skill };
        if (typeof e.triggerTiming === 'function') {
            await e.triggerTiming('beforeFlip', beforeCtx);
            if (beforeCtx.cancelled) {
                return { success: false, flipped: true, reason: 'cancelled_by_skill' };
            }
        }

        player.flipped = false;
        if (typeof e.log === 'function') {
            const playerName = e.getPlayerLogName ? e.getPlayerLogName(player) : player.name;
            e.log(`${playerName} 武将牌翻回正面`, 'system', { playerId: player.id, reason });
        }
        if (typeof e.emit === 'function') {
            e.emit('player_flip', {
                playerId: player.id,
                flipped: false,
                reason,
                sourceId: options.source?.id,
                skillId: options.skill
            });
        }

        if (typeof e.triggerTiming === 'function') {
            await e.triggerTiming('afterFlip', { player, flipped: false, reason, source: options.source, skill: options.skill });
            // 第 19 批（2026-06-12）：翻面/横置分离 — FlipStateSystem 停止触发 afterFlipOrChain
            // 同上，unflip 也只触发 afterFlip
        }

        return { success: true, flipped: false };
    }

    /**
     * 切换翻面状态（兼容旧 toggle 语义）
     * - 旧实现：`player.flipped = !player.flipped`（已翻面则翻回，未翻面则翻面）
     * - 新实现：调 flipPlayerAsync / unflipPlayerAsync
     *
     * **官方规则对齐**（[三国杀规则流程细则.md:229](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md)）：
     *   翻面（Turn Over）= 将武将牌从正面朝上翻至背面朝上，**或反之**（即 toggle 双向）
     * - 酒诗"将武将牌翻面"测试案例 2 明示：背面朝上也能翻面（背→正）— 双向语义
     * - 放逐"令一名其他角色翻面"、定品"你将武将牌翻面"都未指定方向，按 toggle 理解
     *
     * 保留此接口以兼容项目里 6+ 处 toggle 用法（详见 v2 报告 56 行）
     * - flipPlayerAsync / unflipPlayerAsync 是单向 set 语义（强制设 true/false）
     * - toggleFlipAsync 是 toggle 语义（按当前状态翻转），符合官方规则
     *
     * @param {Player} player
     * @param {Object} options - { reason, source, skill }
     */
    async toggleFlipAsync(player, options = {}) {
        if (!player || player.isDead) {
            return { success: false, reason: 'invalid_or_dead' };
        }
        if (player.flipped === true) {
            return await this.unflipPlayerAsync(player, options);
        } else {
            return await this.flipPlayerAsync(player, options);
        }
    }

    /**
     * 状态查询
     * @param {Player} player
     * @returns {boolean} - true 表示已翻面
     */
    isFlipped(player) {
        return player?.flipped === true;
    }
}
