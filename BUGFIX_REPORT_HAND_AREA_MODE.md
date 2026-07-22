# Bug 修复报告：手牌选牌模式回调丢失

## 概述

修复了袁绍"乱击"发动后选 2 张牌点确定无反应的 bug。根因是 `HandAreaModeManager` 的 `exitMode` 与 `triggerComplete`/`triggerCancel` 调用顺序问题，导致 `onComplete`/`onCancel` 回调永远不触发，`askForHandSelect` Promise 永远悬挂。

## Bug 根因

### 调用顺序问题

**修复前的 `confirmAction`（Game.js:10703-10706）：**
```js
const modeManager = this.handAreaModeManager;
const cards = modeManager.getSelectedCards();
modeManager.exitMode();         // ← 把 _onComplete 清空了！
modeManager.triggerComplete();  // ← _onComplete 已是 null，回调不触发
```

**`exitMode` 实现：**
```js
exitMode() {
    this._mode = HAND_AREA_MODES.NORMAL;
    this._selectedCardIds.clear();
    this._params = {};
    this._onComplete = null;  // ← 致命！清空了回调引用
    this._onCancel = null;
    ...
}
```

### 影响链路

1. 用户点击"确定" → `confirmAction` 调用 `exitMode` + `triggerComplete`
2. `exitMode` 清空 `_onComplete`
3. `triggerComplete` 中 `if (this._onComplete)` 为 false，回调不触发
4. `askForHandSelect` 的 Promise 永远悬挂
5. `activateLuanji` 中 `await this.askForHandSelect(...)` 永远卡住
6. `executeLuanji` 不执行 → `broadcastAction` 不发送 useSkill → 服务器收不到消息
7. DOM 上 `.hand-card.selected` class 未清除（因为 `onComplete` 内部的 `updateUI` 没被执行）

## 影响范围

所有走 `askForHandSelect` 或直接 `handAreaModeManager.enterMode` + `onComplete` 的技能/流程：

| 类型 | 技能/流程 |
|------|----------|
| 主动技 | 乱击、仁德、制衡、苦肉、青囊、反间、离间、国色、奇袭 |
| 装备技 | 丈八蛇矛 |
| 流程 | 弃牌阶段 |

## 修复方案

### 核心修复：HandAreaModeManager.triggerComplete/triggerCancel

让 `triggerComplete`/`triggerCancel` 内部先保存回调引用和必要参数，再 `exitMode`，最后调用回调。这样无论调用方以什么顺序调用，回调都能被正确触发。

```js
triggerComplete() {
    const callback = this._onComplete;
    if (!callback) {
        this.exitMode();  // 无回调时也退出模式，避免卡死
        return;
    }
    // 在 exitMode 清空状态之前，先保存回调所需的参数
    const items = this.getSelectedItems();
    const wasCustomMode = this._mode === HAND_AREA_MODES.CUSTOM;
    const includeEquips = this.shouldIncludeEquips();
    this.exitMode();
    // 调用回调（根据进入模式时的约定，决定传 items 还是 cards）
    if (wasCustomMode || includeEquips) {
        callback(items);
    } else {
        callback(items.map(item => item.card));
    }
}
```

### 辅助修复：confirmAction/cancelAction 入口统一

让 `triggerComplete`/`triggerCancel` 成为唯一的"完成/取消"入口，调用方不需要手动 `exitMode`。

**修复后的 `confirmAction`：**
```js
if (this.handAreaModeManager && this.handAreaModeManager.isSelectMode()) {
    if (!this.handAreaModeManager.meetsMinCount()) {
        const params = this.handAreaModeManager.getParams();
        this.showTip(`请至少选择 ${params.minCount} 张牌`);
        return;
    }
    // triggerComplete 内部会：1) 获取已选 cards/items  2) exitMode 清空状态  3) 触发 onComplete 回调
    this.handAreaModeManager.triggerComplete();
    return;
}
```

## 设计原则落实

| 原则 | 落实方式 |
|------|---------|
| 不硬编码 | 修复在 `HandAreaModeManager`，不针对任何特定技能 |
| 复用基础设施 | 复用 `triggerComplete`/`triggerCancel` 接口 |
| 责权区分明确 | `triggerComplete`/`triggerCancel` 负责"退出模式 + 触发回调"完整流程 |
| 入口统一 | 调用方只调用 `triggerComplete`/`triggerCancel`，不手动 `exitMode` |
| 提取公共辅助函数 | `triggerComplete`/`triggerCancel` 本身就是公共接口 |

## Bug 影响分析

### a. bug 是否由架构造成？
**部分是。** `HandAreaModeManager` 的 `exitMode` 设计为"清空所有状态包括回调"是合理的（强制清理语义），但 `triggerComplete`/`triggerCancel` 没有在内部管理 `exitMode`，导致调用方需要正确处理调用顺序——这是架构上的脆弱点。修复后，`triggerComplete`/`triggerCancel` 成为完整流程的入口，消除了调用顺序依赖。

### b. 是否由辅助函数造成？
**是。** `HandAreaModeManager.triggerComplete`/`triggerCancel` 是辅助函数，但没有在内部保存回调引用，导致 `exitMode` 清空后回调丢失。修复让辅助函数自身变得健壮。

### c. bug 的影响
- **直接影响**：所有走手牌区选牌模式的技能无法正常发动（确定按钮无反应）
- **间接影响**：玩家可能误以为是技能本身有问题，转而使用其他牌，但乱击所选牌的视觉状态未清除，造成 UI 混乱
- **修复影响**：修复后所有受影响技能恢复正常，且 `triggerComplete`/`triggerCancel` 接口更健壮，避免同类问题再次发生

## 修改文件清单

| 文件 | 修改内容 |
|------|---------|
| `js/ui/HandAreaModeManager.js` | 修复 `triggerComplete`（345-373 行）和 `triggerCancel`（375-387 行） |
| `js/core/Game.js` | 修复 `confirmAction`（10695-10708 行）和 `cancelAction`（11380-11386 行） |
| `server/tests/unit/ui/HandAreaModeManager.test.js` | 新增 14 个测试用例验证修复 |

## 测试结果

```
✓ tests/unit/ui/HandAreaModeManager.test.js (14 tests) 27ms
Test Files  1 passed (1)
Tests  14 passed (14)
```

测试覆盖：
- triggerComplete 核心行为（7 个测试）
- triggerCancel 核心行为（3 个测试）
- 回归验证（2 个测试）
- askForHandSelect 场景模拟（2 个测试，包括乱击选牌确认和取消）

## 不需要双端同步

此 bug 是客户端 UI 状态管理问题，服务器端 `LuanjiSkill.js` 等 SkillExecutor 逻辑正确，不受影响。

## 潜在边缘问题（未修复，记录备查）

`Game.clearSkillState()` 中调用 `handAreaModeManager.exitMode()` 但不调用 `triggerCancel`，如果 `askForHandSelect` 正在等待 Promise resolve，Promise 会悬挂。当前不在用户报告范围内，未修复，已在记忆中记录供未来参考。
