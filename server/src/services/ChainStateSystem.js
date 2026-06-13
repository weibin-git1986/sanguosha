/**
 * ChainStateSystem — 横置状态系统（2026-06-12 新建）
 *
 * 职责：
 * 1. 统一管理玩家横置（chained）状态的变更（替代散布在 6+ 处的 chained = xxx）
 * 2. 提供 4 个标准接口：chainPlayerAsync / unchainPlayerAsync / toggleChainAsync / isChained
 * 3. 触发 4 个独立时点：beforeChain / afterChain / beforeUnchain / afterUnchain
 *    （替代旧 afterFlipOrChain 中"横置"部分，**不再混合**翻面/横置）
 * 4. 发出统一的 player_chain 事件（**新增**，旧 chain_change / chain_bind / chain_unbind 保留兼容）
 *
 * 设计背景：
 * - 第 11 批（2026-06-11）已建立 FlipStateSystem，翻面/横置分离第 1 步完成
 * - 第 19 批（2026-06-12）由用户决策"翻面/横置是两种不同状态，需各自单独时点"
 * - 旧 afterFlipOrChain 时点保留（向后兼容），但**法恩已迁移**到 afterFlip + afterChain
 *
 * 触发源（必须经此系统变更）：
 * - executeTiesuo（铁索连环卡牌效果）— 必触发
 * - NiepanSkill 重置连环 — 必触发
 * - DamageSystem 铁索连环传导伤害 — 必触发
 * - 玩家死亡清理横置 — **不**经此系统（按用户规则：死亡不触发"解除横置"时点）
 *
 * 与 FlipStateSystem 的差异：
 * - 翻面（flipped）有明确的方向性（朝上/朝下），官方规则用 toggle 语义
 * - 横置（chained）有明确的方向性（连环/解除连环），官方规则用单向语义
 *   - "横置" = 解除非横置（false → true）
 *   - "解除横置" = 横置 → 非横置（true → false）
 *   - 不存在 toggle 横置的官方描述（铁索连环按目标当前状态 toggle 是历史实现，保留兼容）
 *
 * 时点列表（4 个）：
 *   1. beforeChain    横置前（可被技能拦截）
 *   2. afterChain     横置后
 *   3. beforeUnchain  解除横置前（可被技能拦截）
 *   4. afterUnchain   解除横置后
 *
 * 兼容性：
 *   - 保留 afterFlipOrChain 时点（既有代码仍可监听）— **仅** FlipStateSystem 触发
 *   - 保留 chain_change / chain_bind / chain_unbind 事件（不变更事件名）
 *   - 保留 player.chained 字段（不变更数据模型）
 *   - 新增 player_chain 事件（unified，**包含** chained true/false 双向）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 *   - 客户端无横置系统概念
 *   - 客户端 player_chain 事件需后续对齐
 *   - 客户端横置 UI 走 chain_bind / chain_unbind，**不变更**
 */

export class ChainStateSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 横置（设 chained = true）
     * - 若已横置（chained === true）则跳过，不重复触发
     * - 触发 beforeChain 时点（可被拦截）
     * - 设 player.chained = true + emit('player_chain' + 'chain_bind' 向后兼容)
     * - 触发 afterChain 时点
     *
     * @param {Player} player - 要横置的玩家
     * @param {Object} options - { reason, source, skill }
     * @returns {Promise<{success: boolean, chained: boolean, reason?: string}>}
     */
    async chainPlayerAsync(player, options = {}) {
        if (!player) {
            return { success: false, chained: false, reason: 'invalid_player' };
        }
        if (player.isDead) {
            return { success: false, chained: false, reason: 'player_dead' };
        }
        if (player.chained === true) {
            // 已经横置，不重复触发
            return { success: true, chained: true, reason: 'already_chained' };
        }

        const e = this.engine;
        const reason = options.reason || 'card';

        // 1. beforeChain 时点（可被技能拦截）
        const beforeCtx = {
            player,
            fromChained: false,
            toChained: true,
            reason,
            source: options.source,
            skill: options.skill
        };
        if (typeof e.triggerTiming === 'function') {
            await e.triggerTiming('beforeChain', beforeCtx);
            if (beforeCtx.cancelled) {
                return { success: false, chained: false, reason: 'cancelled_by_skill' };
            }
        }

        // 2. 设状态 + emit
        player.chained = true;
        if (typeof e.log === 'function') {
            const playerName = e.getPlayerLogName ? e.getPlayerLogName(player) : player.name;
            e.log(`${playerName} 被横置`, 'system', { playerId: player.id, reason });
        }
        if (typeof e.emit === 'function') {
            // 统一事件
            e.emit('player_chain', {
                playerId: player.id,
                chained: true,
                reason,
                sourceId: options.source?.id,
                skillId: options.skill
            });
            // 向后兼容：旧事件名（不变更）
            e.emit('chain_change', {
                playerId: player.id,
                chained: true,
                gameState: e.getGameState ? e.getGameState() : undefined
            });
            e.emit('chain_bind', {
                playerId: player.id,
                gameState: e.getGameState ? e.getGameState() : undefined
            });
        }

        // 3. afterChain 时点
        if (typeof e.triggerTiming === 'function') {
            await e.triggerTiming('afterChain', {
                player,
                chained: true,
                reason,
                source: options.source,
                skill: options.skill
            });
        }

        return { success: true, chained: true };
    }

    /**
     * 解除横置（设 chained = false）
     * - 若已非横置（chained === false）则跳过
     * - 触发 beforeUnchain 时点
     * - 设 player.chained = false + emit
     * - 触发 afterUnchain 时点
     *
     * ⚠️ **重要**：此接口**不**应用于玩家死亡清理横置（按用户规则：死亡不触发"解除横置"时点）
     *   - 死亡清理应直接 `player.chained = false`（不经过本系统）
     *   - 此接口应用于：铁索连环 toggle、涅盘重置连环、传导伤害重置
     *
     * @param {Player} player
     * @param {Object} options - { reason, source, skill }
     * @returns {Promise<{success: boolean, chained: boolean, reason?: string}>}
     */
    async unchainPlayerAsync(player, options = {}) {
        if (!player) {
            return { success: false, chained: true, reason: 'invalid_player' };
        }
        if (player.isDead) {
            return { success: false, chained: true, reason: 'player_dead' };
        }
        if (player.chained === false) {
            return { success: true, chained: false, reason: 'already_unchained' };
        }

        const e = this.engine;
        const reason = options.reason || 'card';

        // 1. beforeUnchain 时点（可被技能拦截）
        const beforeCtx = {
            player,
            fromChained: true,
            toChained: false,
            reason,
            source: options.source,
            skill: options.skill
        };
        if (typeof e.triggerTiming === 'function') {
            await e.triggerTiming('beforeUnchain', beforeCtx);
            if (beforeCtx.cancelled) {
                return { success: false, chained: true, reason: 'cancelled_by_skill' };
            }
        }

        // 2. 设状态 + emit
        player.chained = false;
        if (typeof e.log === 'function') {
            const playerName = e.getPlayerLogName ? e.getPlayerLogName(player) : player.name;
            e.log(`${playerName} 解除横置`, 'system', { playerId: player.id, reason });
        }
        if (typeof e.emit === 'function') {
            // 统一事件
            e.emit('player_chain', {
                playerId: player.id,
                chained: false,
                reason,
                sourceId: options.source?.id,
                skillId: options.skill
            });
            // 向后兼容：旧事件名
            e.emit('chain_change', {
                playerId: player.id,
                chained: false,
                gameState: e.getGameState ? e.getGameState() : undefined
            });
            e.emit('chain_unbind', {
                playerId: player.id,
                gameState: e.getGameState ? e.getGameState() : undefined
            });
        }

        // 3. afterUnchain 时点
        if (typeof e.triggerTiming === 'function') {
            await e.triggerTiming('afterUnchain', {
                player,
                chained: false,
                reason,
                source: options.source,
                skill: options.skill
            });
        }

        return { success: true, chained: false };
    }

    /**
     * 切换横置状态（兼容旧 toggle 语义 — 仅铁索连环卡牌使用）
     * - 旧实现：`player.chained = !player.chained`
     * - 新实现：调 chainPlayerAsync / unchainPlayerAsync
     *
     * **官方规则对齐**：
     * - 铁索连环"横置或解除横置"（三国杀完整规则.md）= toggle 双向
     * - 涅盘"重置连环状态"（三国杀规则流程细则.md）= 单向 set false
     * - 死亡清理 = 直接字段修改（**不**经本系统）
     *
     * 保留此接口以兼容项目里 executeTiesuo 的 toggle 用法
     *
     * @param {Player} player
     * @param {Object} options - { reason, source, skill }
     */
    async toggleChainAsync(player, options = {}) {
        if (!player || player.isDead) {
            return { success: false, reason: 'invalid_or_dead' };
        }
        if (player.chained === true) {
            return await this.unchainPlayerAsync(player, options);
        } else {
            return await this.chainPlayerAsync(player, options);
        }
    }

    /**
     * 状态查询
     * @param {Player} player
     * @returns {boolean} - true 表示已横置
     */
    isChained(player) {
        return player?.chained === true;
    }
}
