// 手牌框模式管理器 — 统一管理手牌框在不同操作模式下的视觉与交互
// 模式列表：
//   normal  : 常规出牌模式（卡牌按 playable/disabled 区分）
//   rende   : 仁德选牌模式（手牌框内选牌给目标）
//   zhiheng : 制衡选牌模式（手牌框内选牌弃置）
//   zhangba : 丈八蛇矛选牌模式（手牌框内选 2 张当杀）
//   custom  : 通用选牌模式（通过 params.selectableFilter/includeEquips 灵活配置）
//   discard : 弃牌阶段选牌模式（选 N 张手牌弃置）
// 职责：
//   1. 维护当前手牌框模式
//   2. 提供模式切换接口（进入/退出）
//   3. 提供"某张牌在当前模式下是否可选/已选"的判断
//   4. 支持装备区卡牌以"虚拟卡"形式进入手牌框参与选择
//   5. 不直接操作 DOM 渲染（由 GameUI.renderHandCards 调用本管理器的方法判断状态后渲染）
// 设计原则：
//   1. 不硬编码：模式配置集中声明在 HAND_AREA_MODES，filter 由 params 传入
//   2. 责权单一：只管模式状态与可选性判断，渲染归 GameUI
//   3. 复用：通用 CUSTOM 模式通过 params 配置替代为每个技能建独立模式

const HAND_AREA_MODES = {
    NORMAL: 'normal',
    RENDE: 'rende',
    ZHIHENG: 'zhiheng',
    ZHANGBA: 'zhangba',
    CUSTOM: 'custom',
    DISCARD: 'discard'
};

// 模式配置：每种模式的容器 class、默认卡牌状态判断逻辑参数
// custom/discard 模式的 selectableFilter 由 params 动态传入，此处为 null
const HAND_AREA_MODE_CONFIG = {
    normal: {
        containerClass: '',
        modeClass: '',
        selectableFilter: null,
        selectedFilter: null
    },
    rende: {
        containerClass: 'mode-active rende-mode',
        modeClass: 'rende-mode',
        selectableFilter: (card, player, game) => true
    },
    zhiheng: {
        containerClass: 'mode-active zhiheng-mode',
        modeClass: 'zhiheng-mode',
        selectableFilter: (card, player, game) => true
    },
    zhangba: {
        containerClass: 'mode-active zhangba-mode',
        modeClass: 'zhangba-mode',
        selectableFilter: (card, player, game) => true
    },
    custom: {
        containerClass: 'mode-active custom-mode',
        modeClass: 'custom-mode',
        selectableFilter: null  // 由 params.selectableFilter 动态传入
    },
    discard: {
        containerClass: 'mode-active discard-mode',
        modeClass: 'discard-mode',
        selectableFilter: (card, player, game) => true  // 弃牌阶段所有手牌可选
    }
};

/**
 * 生成装备卡的虚拟 key（用于 _selectedCardIds 存储，避免与手牌 id 冲突）
 * @param {string} slot - 装备槽位（weapon/armor/horseMinus/horsePlus）
 * @param {string|number} cardId - 装备卡 id
 * @returns {string} 复合 key
 */
function makeEquipKey(slot, cardId) {
    return `__equip__${slot}__${cardId}`;
}

/**
 * 判断 key 是否为装备卡虚拟 key
 */
function isEquipKey(key) {
    return typeof key === 'string' && key.startsWith('__equip__');
}

/**
 * 从装备卡虚拟 key 解析 slot 和 cardId
 */
function parseEquipKey(key) {
    const parts = key.split('__'); // ['', 'equip', slot, cardId]
    if (parts.length >= 4) {
        return { slot: parts[2], cardId: parts[3] };
    }
    return null;
}

class HandAreaModeManager {
    constructor(game) {
        this.game = game;
        this._mode = HAND_AREA_MODES.NORMAL;
        // 模式内已选牌的 key 集合
        // 手牌: 直接用 card.id
        // 装备: 用 makeEquipKey(slot, cardId) 生成的复合 key
        this._selectedCardIds = new Set();
        // 模式参数
        this._params = {};
        // 模式完成后的回调
        this._onComplete = null;
        this._onCancel = null;
    }

    /**
     * 获取当前模式
     */
    getMode() {
        return this._mode;
    }

    /**
     * 是否处于选牌模式（非 normal）
     */
    isSelectMode() {
        return this._mode !== HAND_AREA_MODES.NORMAL;
    }

    /**
     * 进入选牌模式
     * @param {string} mode - HAND_AREA_MODES 之一
     * @param {Object} params - 选牌参数
     * @param {number} params.minCount - 最少选牌数
     * @param {number} params.maxCount - 最多选牌数（0=不限）
     * @param {Function} params.onComplete - 完成回调，接收 items 数组 [{card, zone, slot?}]
     * @param {Function} params.onCancel - 取消回调
     * @param {Function} [params.selectableFilter] - 卡牌可选性判断 (card, player, game) => boolean（custom 模式必填）
     * @param {boolean} [params.includeEquips] - 是否包含装备区卡牌（默认 false）
     * @param {Function} [params.equipFilter] - 装备卡可选性判断 (equipCard, slot, player, game) => boolean
     */
    enterMode(mode, params = {}) {
        if (!HAND_AREA_MODE_CONFIG[mode]) {
            console.warn(`[HandAreaModeManager] 未知模式: ${mode}`);
            return;
        }
        this._mode = mode;
        this._selectedCardIds.clear();
        this._params = params;
        this._onComplete = params.onComplete || null;
        this._onCancel = params.onCancel || null;
        this._updateContainerClass();
    }

    /**
     * 退出选牌模式，回到 normal
     */
    exitMode() {
        const previousMode = this._mode;
        this._mode = HAND_AREA_MODES.NORMAL;
        this._selectedCardIds.clear();
        this._params = {};
        this._onComplete = null;
        this._onCancel = null;
        this._updateContainerClass();
        return previousMode;
    }

    /**
     * 更新手牌区容器的 class
     */
    _updateContainerClass() {
        const handArea = document.getElementById('hand-area');
        if (!handArea) return;
        handArea.classList.remove('mode-active', 'rende-mode', 'zhiheng-mode', 'zhangba-mode', 'custom-mode', 'discard-mode');
        const config = HAND_AREA_MODE_CONFIG[this._mode];
        if (config && config.containerClass) {
            const classes = config.containerClass.split(' ').filter(c => c);
            classes.forEach(c => handArea.classList.add(c));
        }
    }

    /**
     * 当前模式是否包含装备区卡牌
     */
    shouldIncludeEquips() {
        return !!(this._params && this._params.includeEquips);
    }

    /**
     * 获取当前模式下可选的装备卡列表
     * @returns {Array<{card, slot}>} 装备卡列表
     */
    getSelectableEquips() {
        if (!this.shouldIncludeEquips()) return [];
        const player = this.game.humanPlayer;
        if (!player || !player.equips) return [];
        const equipFilter = this._params.equipFilter || (() => true);
        const equips = [];
        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        for (const slot of equipSlots) {
            const eq = player.equips[slot];
            if (eq && equipFilter(eq, slot, player, this.game)) {
                equips.push({ card: eq, slot });
            }
        }
        return equips;
    }

    /**
     * 判断某张手牌在当前模式下是否可选
     * @param {Object} card
     * @param {Object} player
     */
    isCardSelectable(card, player) {
        if (this._mode === HAND_AREA_MODES.NORMAL) {
            return null; // normal 模式由 CardPlayabilityChecker 处理
        }
        // custom 模式优先使用 params.selectableFilter
        if (this._mode === HAND_AREA_MODES.CUSTOM && this._params.selectableFilter) {
            return this._params.selectableFilter(card, player, this.game);
        }
        const config = HAND_AREA_MODE_CONFIG[this._mode];
        if (!config || !config.selectableFilter) return true;
        return config.selectableFilter(card, player, this.game);
    }

    /**
     * 判断某张装备卡在当前模式下是否可选
     * @param {Object} equipCard - 装备卡对象
     * @param {string} slot - 装备槽位
     */
    isEquipSelectable(equipCard, slot) {
        if (!this.shouldIncludeEquips()) return false;
        const player = this.game.humanPlayer;
        const equipFilter = this._params.equipFilter || (() => true);
        return equipFilter(equipCard, slot, player, this.game);
    }

    /**
     * 判断某张手牌在当前模式下是否已选
     * @param {Object} card
     */
    isCardSelected(card) {
        return this._selectedCardIds.has(card.id);
    }

    /**
     * 判断某张装备卡在当前模式下是否已选
     * @param {Object} equipCard
     * @param {string} slot
     */
    isEquipSelected(equipCard, slot) {
        const key = makeEquipKey(slot, equipCard.id);
        return this._selectedCardIds.has(key);
    }

    /**
     * 切换某张手牌的选中状态
     * @param {Object} card
     * @returns {boolean} true=选中，false=取消选中，null=未操作（达到上限或不可选）
     */
    toggleCard(card) {
        if (this._mode === HAND_AREA_MODES.NORMAL) return null;
        // 修复（2026-07-25）：选牌模式下检查卡牌是否可选
        //   根因：原 toggleCard 不检查 isCardSelectable，导致 selectableFilter 判定为 false 的卡牌
        //   仍可被点击切换选中状态，与渲染时的 disabled 视觉状态不一致
        //   场景：响应杀时，非杀非闪的锦囊牌 selectableFilter 返回 false，但点击仍可被选中并打出
        //   修复：在切换前检查 isCardSelectable，不可选直接 return null
        //   责权：HandAreaModeManager 自身保证状态一致性，所有调用方受益
        const player = this.game.humanPlayer;
        if (player && this.isCardSelectable(card, player) === false) {
            return null;
        }
        return this._toggleKey(card.id);
    }

    /**
     * 切换某张装备卡的选中状态
     * @param {Object} equipCard
     * @param {string} slot
     * @returns {boolean} true=选中，false=取消选中，null=未操作（达到上限或不可选）
     */
    toggleEquip(equipCard, slot) {
        if (this._mode === HAND_AREA_MODES.NORMAL) return null;
        // 修复（2026-07-25）：与 toggleCard 一致，切换前检查装备卡是否可选
        if (!this.isEquipSelectable(equipCard, slot)) {
            return null;
        }
        const key = makeEquipKey(slot, equipCard.id);
        return this._toggleKey(key);
    }

    /**
     * 切换某个 key 的选中状态（内部方法）
     */
    _toggleKey(key) {
        const maxCount = this._params.maxCount || 0;
        if (this._selectedCardIds.has(key)) {
            this._selectedCardIds.delete(key);
            return false;
        } else {
            if (maxCount > 0 && this._selectedCardIds.size >= maxCount) {
                return null; // 达到上限
            }
            this._selectedCardIds.add(key);
            return true;
        }
    }

    /**
     * 获取已选牌列表（纯 Card 对象数组，兼容旧接口）
     * @returns {Array<Card>}
     */
    getSelectedCards() {
        const items = this.getSelectedItems();
        return items.map(item => item.card);
    }

    /**
     * 获取已选牌列表（带 zone 信息的复合对象数组）
     * @returns {Array<{card, zone: 'hand'|'equip', slot?: string}>}
     */
    getSelectedItems() {
        const player = this.game.humanPlayer;
        if (!player) return [];
        const items = [];
        for (const key of this._selectedCardIds) {
            if (isEquipKey(key)) {
                const parsed = parseEquipKey(key);
                if (parsed && player.equips && player.equips[parsed.slot]) {
                    items.push({ card: player.equips[parsed.slot], zone: 'equip', slot: parsed.slot });
                }
            } else {
                const card = (player.hand || []).find(c => c && c.id === key);
                if (card) {
                    items.push({ card, zone: 'hand' });
                }
            }
        }
        return items;
    }

    /**
     * 获取已选牌数量
     */
    getSelectedCount() {
        return this._selectedCardIds.size;
    }

    /**
     * 是否满足最小数量要求
     */
    meetsMinCount() {
        const minCount = this._params.minCount || 0;
        return this._selectedCardIds.size >= minCount;
    }

    /**
     * 是否达到最大数量
     */
    reachedMaxCount() {
        const maxCount = this._params.maxCount || 0;
        return maxCount > 0 && this._selectedCardIds.size >= maxCount;
    }

    /**
     * 触发完成回调
     * 内部会自动调用 exitMode 退出模式，确保回调不会因状态清空而丢失。
     * 调用方只需调用本方法，无需手动 exitMode（入口统一 + 责权清晰）。
     */
    triggerComplete() {
        // 在 exitMode 清空状态之前，先保存回调引用和回调所需的参数
        // 否则 exitMode 会把 _onComplete 置为 null，导致回调永远不触发
        const callback = this._onComplete;
        if (!callback) {
            // 无回调时也应当退出模式，避免模式卡死
            this.exitMode();
            return;
        }

        const items = this.getSelectedItems();
        const wasCustomMode = this._mode === HAND_AREA_MODES.CUSTOM;
        const includeEquips = this.shouldIncludeEquips();

        // 退出模式，清空所有内部状态（包括 _onComplete）
        this.exitMode();

        // 调用回调（根据进入模式时的约定，决定传 items 还是 cards）
        if (wasCustomMode || includeEquips) {
            callback(items);
        } else {
            callback(items.map(item => item.card));
        }
    }

    /**
     * 触发取消回调
     * 内部会自动调用 exitMode 退出模式，确保回调不会因状态清空而丢失。
     * 调用方只需调用本方法，无需手动 exitMode（入口统一 + 责权清晰）。
     */
    triggerCancel() {
        // 保存回调引用，避免被 exitMode 清空
        const callback = this._onCancel;
        this.exitMode();
        if (callback) {
            callback();
        }
    }

    /**
     * 动态更新 CUSTOM 模式的 selectableFilter（不清空已选牌）
     * 用于响应模式下技能按钮切换可选牌池
     * @param {Function} newFilter - 新的 (card, player, game) => boolean
     */
    updateSelectableFilter(newFilter) {
        if (this._mode !== HAND_AREA_MODES.CUSTOM) {
            console.warn('[HandAreaModeManager] updateSelectableFilter 仅支持 CUSTOM 模式');
            return;
        }
        this._params.selectableFilter = newFilter;
    }

    /**
     * 清空当前已选牌（切换 filter 时调用，避免选中不可选的牌）
     */
    clearSelection() {
        this._selectedCardIds.clear();
    }

    /**
     * 获取模式参数
     */
    getParams() {
        return this._params;
    }
}

// 导出到全局
if (typeof window !== 'undefined') {
    window.HandAreaModeManager = HandAreaModeManager;
    window.HAND_AREA_MODES = HAND_AREA_MODES;
    window.HAND_AREA_MODE_CONFIG = HAND_AREA_MODE_CONFIG;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { HandAreaModeManager, HAND_AREA_MODES, HAND_AREA_MODE_CONFIG };
}
