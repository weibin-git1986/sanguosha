# 选牌方式统一修复报告

> 日期：2026-07-17
> 范围：反间技能选牌 + 流离技能选牌（旧版路径）
> 目标：消除"搞特殊"的选手牌方式，统一使用 `askForHandSelect` 手牌区选牌入口

---

## 一、问题背景

项目已有统一的手牌区选牌基础设施 `HandAreaModeManager` + `Game.askForHandSelect()`，
设计目的就是替代各技能中零散的 `askForCardSelect()` / `showCardSelectDialog()` 弹窗选牌。

但在实际代码中，仍有部分技能未完成迁移，导致同类操作出现两种不同的交互体验：

| 技能 | 路径 | 原选牌方式 | 问题 |
|------|------|-----------|------|
| 反间 | `Game.executeFanjianStep2` | `askForCardSelect`（模态弹窗） | 与统一入口不一致 |
| 流离（旧版响应） | `NetworkGameMixin._showLiuliCardSelect` | `showCardSelectDialog`（模态弹窗） | 与同技能新版路径 `_handleLiuliCardResponse`（已用 askForHandSelect）不一致 |

---

## 二、修复内容

### 修复 1：反间技能选牌（Game.js）

**文件**：`js/core/Game.js` → `executeFanjianStep2` 方法

**变更**：
1. **选牌者判断修正**：`target.isAI` → `player.isAI`
   - 原代码错误地让 target 判断是否 AI，导致人类周瑜发动反间时走弹窗路径
   - 修正后：周瑜（player）是选牌者，AI 随机选，人类走统一手牌区选牌
2. **选牌方式统一**：`askForCardSelect` → `askForHandSelect`
   - 从模态弹窗改为手牌区高亮选牌，与仁德/制衡/苦肉等技能体验一致

```javascript
// 修复前
if (target.isAI) { ... }  // 选牌者判断错误
else { this.askForCardSelect({ ... }); }  // 弹窗选牌

// 修复后
if (player.isAI) { ... }  // 选牌者是周瑜
else {
    this.askForHandSelect({
        title: '反间',
        minCount: 1, maxCount: 1,
        tipSubtext: '选 1 张手牌展示',
        tipTone: 'skill'
    });
}
```

### 修复 2：流离技能旧版选牌（NetworkGameMixin.js）

**文件**：`js/network/NetworkGameMixin.js` → `_showLiuliCardSelect` 方法

**变更**：
1. **选牌方式统一**：`showCardSelectDialog` → `askForHandSelect`
   - 与同技能新版路径 `_handleLiuliCardResponse` 保持一致
2. **附带修复 null 检查顺序 bug**：
   - 原代码先访问 `localPlayer.handCards` 再检查 `!localPlayer`，顺序错误
   - 修正后：先检查 null 再访问属性

```javascript
// 修复前
const handCards = localPlayer.handCards || localPlayer.hand || [];  // 可能 NPE
if (!localPlayer) { ... }  // 检查在后面，已晚

// 修复后
if (!localPlayer) { ... return; }  // 先检查
const handCards = localPlayer.handCards || localPlayer.hand || [];  // 安全访问
```

---

## 三、排查范围与分类

通过两个并行 Agent 全面扫描代码库，共定位 **6 个选牌调用点**，分类处理如下：

### 需修改（2 处）— 已完成
| 调用点 | 文件 | 原方式 | 修改后 |
|--------|------|--------|--------|
| 反间选牌 | Game.js | askForCardSelect | askForHandSelect |
| 流离旧版选牌 | NetworkGameMixin.js | showCardSelectDialog | askForHandSelect |

### 保持弹窗（3 处）— 合理，无需修改
| 调用点 | 文件 | 保持原因 |
|--------|------|---------|
| 反间联机 target 选牌背 | NetworkGameMixin.js `_handleFanjianCardResponse` | 联机场景 target 在远端，本地只能展示牌背弹窗 |
| 过河拆桥/顺手牵羊选别人牌 | Game.js `_resolveTargetCardForGuoheShunshou` | 选的是别人的多区域牌（手牌/装备/判定），手牌区无法展示别人的手牌 |
| 反间联机 target 选花色 | NetworkGameMixin.js `_handleFanjianSuitResponse` | 选花色不是选牌，用花色选择弹窗合理 |

### 已统一（1 处）— 无需修改
| 调用点 | 文件 | 状态 |
|--------|------|------|
| 流离新版选牌 | NetworkGameMixin.js `_handleLiuliCardResponse` | 已使用 askForHandSelect，作为参考样板 |

---

## 四、Bug 影响分析

### Bug 是否由架构造成？
**部分是。** `askForCardSelect` / `showCardSelectDialog` 是早期遗留的弹窗选牌方式，
`askForHandSelect` 是后来设计的统一替代入口。迁移未完全覆盖所有技能调用点，
属于架构演进的"长尾"问题。本次修复补齐了最后两处遗漏。

### Bug 是否由辅助函数造成？
**否。** `askForHandSelect` 和 `HandAreaModeManager` 本身设计良好，提供完整的
Promise 回调、模式管理、操作提示条联动。问题在于调用方未使用统一入口，
而非辅助函数本身有缺陷。

### Bug 的影响范围
- **反间选牌者错误**：影响所有单机模式下周瑜（人类）发动反间的场景，选牌者被误判为 target
- **交互不一致**：反间和流离使用弹窗，其他技能用手牌区高亮，用户体验割裂
- **流离 null 检查**：极端情况下可能触发 TypeError（localPlayer 为 null 时）

---

## 五、验证结果

### 单元测试
| 测试套件 | 结果 |
|---------|------|
| FanjianSkill | 27 passed |
| LijianSkill | 34 passed |
| HandAreaModeManager | 14 passed |
| SkillConvertHelper | 22 passed |

### 完整测试套件
```
Test Files:  107 passed (107)
Tests:       2093 passed | 1 skipped (2094)
Duration:    59.35s
```
**零回归。**

### 语法检查
- `js/core/Game.js` — `node -c` 通过
- `js/network/NetworkGameMixin.js` — `node -c` 通过

---

## 六、架构规范确认

本次修复遵循以下硬性规则：

1. **不硬编码** — 选牌参数（title/minCount/maxCount/tipSubtext/tipTone）均为显式配置，无魔法值
2. **不重复造轮子** — 完全复用 `askForHandSelect` 已有基础设施，未新增任何组件
3. **责权区分明确** — `askForHandSelect` 管选牌 UI，调用方管技能逻辑，职责清晰
4. **入口统一** — 反间和流离现在都走 `askForHandSelect`，与其他技能一致
5. **公共辅助函数** — `askForHandSelect` 本身就是提取出来的公共入口，无需再提取
6. **影响最小化** — 仅修改 2 个方法共约 30 行代码，未触碰服务端逻辑
