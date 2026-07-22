// 操作按钮统一管理器 — 按状态驱动 4 个操作按钮的显隐
// 按钮列表：确定(#btn-confirm) / 取消(#btn-cancel) / 重铸(#btn-recast) / 结束回合(#btn-end)
// 设计原则：
//   1. 状态驱动：update(game) 由 Game.updateUI() 统一调用，根据游戏状态计算每个按钮的可见性
//   2. 不硬编码：显示规则集中配置在 BUTTON_VISIBILITY_RULES，按动作类型声明
//   3. 责权单一：只负责按钮显隐，不参与业务逻辑（业务逻辑在 Game 的处理函数中）
//   4. 入口统一：业务代码通过 setFlag(name, value) 通知状态变化，不直接操作 style.display

class ActionButtonManager {
    constructor(game) {
        this.game = game;
        // 业务流程设置的状态标记
        // hasSelectedCard: 是否已选手牌
        // hasSelectedTarget: 是否已选目标（单/多目标）
        // selectedCardNoTargetNeeded: 选中的牌无需目标即可确定（AOE：南蛮/万箭/桃园/五谷）
        // hasZhangbaFull: 丈八蛇矛已选满 2 张
        // hasRecastableCard: 当前选中的牌可重铸
        // isConfirmingSkill: 技能选目标/选牌流程中（需要确定按钮）
        // isSelectingSkillTarget: 技能选目标流程中（用于显示确定按钮）
        // skillTargetCount: 已选技能目标数
        // skillTargetMax: 技能目标最大数
        // isInHandAreaMode: 手牌区选牌模式（DISCARD/RENDE/ZHIHENG/CUSTOM 等）
        // handAreaMeetsMin: 手牌区选牌已满足最小数量
        // handAreaHasSelection: 手牌区选牌已选至少 1 张
        this._flags = {
            hasSelectedCard: false,
            hasSelectedTarget: false,
            selectedCardNoTargetNeeded: false,
            hasZhangbaFull: false,
            hasRecastableCard: false,
            isConfirmingSkill: false,
            isSelectingSkillTarget: false,
            skillTargetCount: 0,
            skillTargetMax: 0,
            isInHandAreaMode: false,
            handAreaMeetsMin: false,
            handAreaHasSelection: false
        };
    }

    /**
     * 设置状态标记
     * @param {string} name - 标记名
     * @param {*} value - 标记值
     */
    setFlag(name, value) {
        if (this._flags[name] !== value) {
            this._flags[name] = value;
        }
    }

    /**
     * 批量设置标记
     * @param {Object} flags
     */
    setFlags(flags) {
        Object.assign(this._flags, flags);
    }

    /**
     * 重置所有标记（清理流程时调用）
     */
    resetFlags() {
        this._flags = {
            hasSelectedCard: false,
            hasSelectedTarget: false,
            selectedCardNoTargetNeeded: false,
            hasZhangbaFull: false,
            hasRecastableCard: false,
            isConfirmingSkill: false,
            isSelectingSkillTarget: false,
            skillTargetCount: 0,
            skillTargetMax: 0,
            isInHandAreaMode: false,
            handAreaMeetsMin: false,
            handAreaHasSelection: false
        };
    }

    /**
     * 根据游戏状态更新所有按钮的可见性
     * 由 Game.updateUI() 统一调用
     */
    update() {
        const g = this.game;
        if (!g) return;

        const state = this._computeVisibility(g);
        this._apply('btn-confirm', state.confirm);
        this._apply('btn-cancel', state.cancel);
        this._apply('btn-recast', state.recast);
        this._apply('btn-end', state.endTurn);
    }

    /**
     * 计算每个按钮的可见性
     * 规则集中声明，避免散落的 style.display 操作
     */
    _computeVisibility(g) {
        const flags = this._flags;
        const isMyTurn = g.isOnlineMode ? g.isLocalPlayerTurn() : true;
        const currentPlayer = g.players && g.players[g.currentPlayerIndex];
        const isHumanTurn = isMyTurn && currentPlayer && g.humanPlayer && currentPlayer.id === g.humanPlayer.id && !currentPlayer.isDead;
        const phase = g.phase;
        const gameState = g.gameState;

        // 联机模式下本地玩家是否需要响应（如回合外技能选目标）
        const needsResponse = !!(g.isOnlineMode && (g._skillTargetCallbacks || (g.skillTargetIds && g.skillTargetCallback && g.skillTargetMax > 1)));

        // === 结束回合 ===
        // 仅本地玩家自己的出牌阶段/弃牌阶段，且不在处理中、不在响应流程中
        // 手牌区选牌模式期间隐藏结束回合按钮，避免误触 EndTurn 触发服务端防重入拦截
        let endTurnVisible = false;
        if (isHumanTurn && !g._isProcessing && !needsResponse && !flags.isInHandAreaMode) {
            if (gameState === 'playing' && (phase === 'play' || phase === 'discard')) {
                endTurnVisible = true;
            }
        }

        // === 确定 ===
        // 以下场景需要确定按钮：
        //   1. 手牌区选牌模式（DISCARD/RENDE/ZHIHENG/CUSTOM）满足最小数量
        //   2. 已选牌且已选目标（常规出牌）
        //   3. 丈八蛇矛已选满 2 张
        //   4. 技能选目标流程中已选满/至少 1 个（含联机回合外响应）
        //   5. 自身使用（桃/装备）已选牌
        let confirmVisible = false;
        if (!g._isProcessing) {
            if (flags.isInHandAreaMode) {
                // 手牌区选牌模式：满足最小数量即可确认（支持回合外响应，如联机鬼道/国色）
                if (flags.handAreaMeetsMin) {
                    confirmVisible = true;
                }
            } else if (flags.isSelectingSkillTarget && flags.skillTargetMax > 1) {
                // 技能选目标（多选模式）：至少选 1 个即可提交（不受 gameState/isHumanTurn 限制，支持回合外响应）
                if (flags.skillTargetCount >= 1) {
                    confirmVisible = true;
                }
            } else if (isHumanTurn && gameState === 'playing') {
                if (flags.hasZhangbaFull) {
                    confirmVisible = true;
                } else if (flags.hasSelectedCard && (flags.hasSelectedTarget || flags.selectedCardNoTargetNeeded)) {
                    confirmVisible = true;
                }
            }
        }

        // === 重铸 ===
        // 当前选中的牌具备 canRecast 属性时
        let recastVisible = false;
        if (isHumanTurn && !g._isProcessing && gameState === 'playing' && flags.hasRecastableCard) {
            recastVisible = true;
        }

        // === 取消 ===
        // 有任何进行中的选牌/选目标/技能流程时显示
        let cancelVisible = false;
        if (!g._isProcessing) {
            if (flags.isInHandAreaMode) {
                // 手牌区选牌模式：进入即显示取消（支持回合外响应，如联机鬼道/国色）
                cancelVisible = true;
            } else if (flags.isSelectingSkillTarget && flags.skillTargetMax > 1) {
                // 技能选目标（多选模式）：支持回合外响应
                cancelVisible = true;
            } else if (isHumanTurn) {
                if (flags.hasSelectedCard || flags.hasSelectedTarget || flags.hasZhangbaFull ||
                    flags.isConfirmingSkill || flags.hasRecastableCard) {
                    cancelVisible = true;
                }
                // 丈八蛇矛激活但未选满也算进行中
                if (g.activeSkill && (g.activeSkill.type === 'zhangba' || g.activeSkill.type === 'zhangba_target')) {
                    cancelVisible = true;
                }
            }
        }

        return { confirm: confirmVisible, cancel: cancelVisible, recast: recastVisible, endTurn: endTurnVisible };
    }

    /**
     * 应用可见性到 DOM
     * 注：不使用缓存，每次都强制刷新，避免与散落的 style.display 操作冲突
     * @param {string} btnId
     * @param {boolean} visible
     */
    _apply(btnId, visible) {
        const btn = document.getElementById(btnId);
        if (btn) {
            btn.style.display = visible ? 'inline-block' : 'none';
        }
    }

    /**
     * 强制隐藏所有按钮（流程结束时调用）
     */
    hideAll() {
        this._apply('btn-confirm', false);
        this._apply('btn-cancel', false);
        this._apply('btn-recast', false);
        // 结束回合不强制隐藏，由状态驱动
        this.resetFlags();
    }
}

// 导出到全局
if (typeof window !== 'undefined') {
    window.ActionButtonManager = ActionButtonManager;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = ActionButtonManager;
}
