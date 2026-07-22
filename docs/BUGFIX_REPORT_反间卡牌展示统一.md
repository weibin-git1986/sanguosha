# 反间卡牌展示框统一渲染修复报告

> 日期：2026-07-17（第二次修复）
> 范围：反间技能卡牌展示框渲染统一
> 目标：反间展示周瑜手牌给对手选时，使用与顺手牵羊一致的统一卡牌渲染方式（`renderCardBack()` 牌背），不再用 "?" 占位符

---

## 一、问题背景

项目有统一的卡牌渲染器 `CardRenderer`，通过 `Game.renderCardFront(card)` / `Game.renderCardBack()` 调用。
联机模式的统一卡牌展示入口是 `showCardSelectDialog`，内部使用 `CardRenderer` 渲染。

但反间技能的卡牌展示**绕开了统一入口**，自己拼了一套弹窗 + 内联 HTML：

| 位置 | 原渲染方式 | 问题 |
|------|-----------|------|
| 联机反间 `_handleFanjianCardResponse` | 内联 "?" 占位符（棕色背景+金色?） | **完全绕开 `showCardSelectDialog`**，没用 `renderCardBack()` |
| 单机反间 `executeFanjianStep2` | `askForCardSelect` 不传 `hiddenCards` | 手牌全部**正面朝上**展示（应显示牌背） |

对比：顺手牵羊/过河拆桥选对方手牌时，通过 `showCardSelectDialog`（联机）/ `openCardSelectDialog`（单机）+ `hiddenCards` 参数，统一使用 `renderCardBack()` 渲染牌背。

---

## 二、修复内容

### 修复 1：联机反间 `_handleFanjianCardResponse` → 改用 `showCardSelectDialog`

**文件**：`js/network/NetworkGameMixin.js`

**变更**：从 ~100 行手动弹窗逻辑重写为 ~35 行 `showCardSelectDialog` 调用

```javascript
// 修复前：手动拼弹窗 + 内联 "?" HTML
for (let i = 0; i < cardCount; i++) {
    cardEl.style.background = 'linear-gradient(145deg, #8B4513, #A0522D)';
    cardEl.innerHTML = `<div style="font-size: 28px; color: #ffd700;">?</div>
                        <div style="...">第${i + 1}张</div>`;
}
// + 手动 DOM 管理、手动 timer、手动 show/hide ...

// 修复后：统一入口 + renderCardBack() 渲染牌背
const virtualCards = Array.from({ length: cardCount }, (_, i) => ({
    card: { id: i, name: '', suit: null, rank: '' },
    zone: 'hand'
}));
this.showCardSelectDialog({
    responseType: 'fanjian_card',
    title: '反间 - 选择手牌',
    message: reason || `请选择获取${sourceName}的哪张手牌`,
    availableCards: virtualCards,
    showCardsFaceUp: false,   // → renderCardBack() 统一渲染牌背
    hideCancel: true,         // 反间不可取消
    timeout: timeout,
    onSelect: (cardId) => {   // cardId = 虚拟卡牌 id = cardIndex
        this.game.networkAdapter.sendResponse('fanjian_card', null, { cardIndex: cardId });
    },
    onCancel: () => {         // 超时自动随机选
        const randomIndex = Math.floor(Math.random() * cardCount);
        this.game.networkAdapter.sendResponse('fanjian_card', null, { cardIndex: randomIndex });
    }
});
```

**关键设计**：
- 联机协议只传 `sourceHandCardCount`（数量），不传实际卡牌 → 构造虚拟卡牌数组
- 虚拟卡牌 `id` 设为索引值（0~cardCount-1），`onSelect` 收到的 `cardId` 即为 `cardIndex`
- `showCardsFaceUp: false` → `showCardSelectDialog` 内部用 `renderCardBack()` 渲染牌背（与顺手牵羊一致）
- `hideCancel: true` → 隐藏取消按钮（反间不可取消）

### 修复 2：`showCardSelectDialog` 新增 `hideCancel` 选项 + 按钮显隐控制

**文件**：`js/network/NetworkGameMixin.js`

```javascript
// 新增 hideCancel 选项
const { ..., hideCancel } = options;

// 按钮显隐控制
confirmBtn.style.display = 'none';                    // 点击即确认模式，confirm 无 onclick 绑定，统一隐藏
cancelBtn.style.display = hideCancel ? 'none' : '';   // 反间不可取消时隐藏
```

### 修复 3：单机反间 `executeFanjianStep2` → 传 `hiddenCards` 显示牌背

**文件**：`js/core/Game.js`

```javascript
// 修复前：不传 hiddenCards，手牌全部正面朝上
const result = await this.askForCardSelect('反间', '请选择周瑜的一张手牌', player.hand);

// 修复后：传 hiddenCards = player.hand，所有手牌显示为牌背
const result = await this.askForCardSelect('反间', '请选择周瑜的一张手牌', player.hand, player.hand);
```

---

## 三、排查范围（9 个卡牌展示位置）

| # | 位置 | 渲染方式 | 状态 |
|---|------|---------|------|
| 1 | `openCardSelectDialog` (Game.js) | `renderCardFront`/`renderCardBack` | ✅ 已统一 |
| 2 | `openWuguCardSelectDialog` (Game.js) | `renderCardFront` | ✅ 已统一 |
| 3 | `openMultiCardSelectDialog` (Game.js) | `renderCardFront` | ✅ 已统一 |
| 4 | `GameResponseDialog` (GameResponseDialog.js) | `renderCardFront` | ✅ 已统一 |
| 5 | `showCardSelectDialog` (NetworkGameMixin.js) | `renderCardBack`/`renderCardFront` | ✅ 已统一 |
| 6 | `GameUI.showCardDisplay` (GameUI.js) | `renderCardFront` | ✅ 已统一 |
| 7 | `SkillAnimationManager` | `renderCardFront`/`renderCardBack` | ✅ 已统一 |
| 8 | **联机反间 `_handleFanjianCardResponse`** | ~~内联 "?" HTML~~ → `renderCardBack` | ✅ **已修复** |
| 9 | **单机反间 `executeFanjianStep2`** | ~~正面朝上~~ → `renderCardBack`（via hiddenCards） | ✅ **已修复** |

**不在范围内**：`_handleFanjianSuitResponse`（花色选择，显示 ♠♥♣♦ 符号，不是卡牌渲染）

---

## 四、Bug 影响分析

### a. Bug 是否由架构造成？
**是。** `showCardSelectDialog` 是联机模式统一的卡牌展示入口，内部使用 `CardRenderer` 渲染。
但 `_handleFanjianCardResponse` 绕开了这个入口，自己重复实现了一套弹窗逻辑（DOM 管理、timer、show/hide），
属于"入口不统一"和"重复造轮子"的架构问题。

### b. Bug 是否由辅助函数造成？
**否。** `showCardSelectDialog` 和 `CardRenderer` 本身设计良好，提供完整的卡牌渲染和弹窗管理。
问题在于调用方（反间）没有使用统一入口，而是自行拼接了不一致的 HTML。

### c. Bug 的影响
- **联机反间**：卡牌展示为 "?" 占位符（棕色背景+金色?），与顺手牵羊的 `renderCardBack()` 牌背完全不一致
- **单机反间**：周瑜手牌正面朝上展示（违反暗牌规则），与顺手牵羊选对方手牌时显示牌背不一致
- **代码重复**：`_handleFanjianCardResponse` 重复了 `showCardSelectDialog` 的 DOM 管理、timer、show/hide 逻辑（~100 行重复代码）

---

## 五、验证结果

### 语法检查
- `js/core/Game.js` — `node -c` 通过
- `js/network/NetworkGameMixin.js` — `node -c` 通过

### 单元测试
| 测试套件 | 结果 |
|---------|------|
| FanjianSkill | 27 passed |
| LijianSkill | 34 passed |

### 完整测试套件
```
Test Files:  107 passed (107)
Tests:       2093 passed | 1 skipped (2094)
Duration:    55.16s
```
**零回归。**

---

## 六、架构规范确认

| 规则 | 落实情况 |
|------|---------|
| 1. 不硬编码 | ✅ 无硬编码颜色/样式，卡牌渲染全部由 `CardRenderer` 统一处理 |
| 2. 不重复造轮子 | ✅ 复用 `showCardSelectDialog` 已有基础设施，消除 ~65 行重复代码 |
| 3. 责权区分明确 | ✅ `showCardSelectDialog` 管弹窗+渲染，调用方管技能逻辑，`CardRenderer` 管卡牌 HTML |
| 4. 入口统一 | ✅ 联机反间现在走 `showCardSelectDialog`，与顺手牵羊/过河拆桥/流离一致 |
| 5. 公共辅助函数 | ✅ `showCardSelectDialog` 本身就是公共入口，`hideCancel` 是通用选项 |
| 6. 影响最小化 | ✅ 仅修改 3 处（1 个重写 + 1 个新增选项 + 1 行参数补充），未触碰服务端 |
