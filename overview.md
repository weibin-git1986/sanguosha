# Overview: 手牌选牌模式回调丢失 Bug 修复

## 完成内容

修复了袁绍"乱击"发动后选 2 张牌点确定无反应的 bug，根因是 `HandAreaModeManager.exitMode()` 清空 `_onComplete` 后 `triggerComplete()` 找不到回调，导致 `askForHandSelect` Promise 永远悬挂。

## 关键改动

### 1. 核心修复：`js/ui/HandAreaModeManager.js`
让 `triggerComplete()` 和 `triggerCancel()` 内部先保存回调引用，再 `exitMode()`，最后调用回调。让它们成为"退出模式 + 触发回调"的完整入口。

### 2. 调用方修复：`js/core/Game.js`
- `confirmAction`（10695-10708 行）：移除显式 `exitMode`，只调用 `triggerComplete()`
- `cancelAction`（11380-11386 行）：移除显式 `exitMode`，只调用 `triggerCancel()`

### 3. 新增测试：`server/tests/unit/ui/HandAreaModeManager.test.js`
14 个测试用例覆盖核心行为、回归验证、askForHandSelect 场景模拟，全部通过。

## 影响范围

修复同时解决了所有走 `askForHandSelect` 的技能的同类问题：
- 主动技：乱击、仁德、制衡、苦肉、青囊、反间、离间、国色、奇袭
- 装备技：丈八蛇矛
- 流程：弃牌阶段

## 设计原则落实

- ✅ 不硬编码：修复在公共组件，不针对特定技能
- ✅ 复用基础设施：复用 `triggerComplete`/`triggerCancel` 接口
- ✅ 责权清晰：`triggerComplete`/`triggerCancel` 负责完整流程
- ✅ 入口统一：调用方只调用一个方法
- ✅ 提取公共逻辑：`triggerComplete`/`triggerCancel` 即公共接口

## 不需要双端同步

此 bug 是客户端 UI 状态管理问题，服务器端 `LuanjiSkill.js` 等逻辑正确，不受影响。

## 详细报告

完整修复报告见 `BUGFIX_REPORT_HAND_AREA_MODE.md`。
