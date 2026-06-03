# 可复用性与可扩展性开发规范

> **版本**: 1.0
> **更新日期**: 2026-05-30
> **核心原则**: 优先复用、统一配置、模块化、可扩展

---

## 一、可复用性与可扩展性的核心原则

### 1.1 复用优先原则

任何开发工作必须严格遵循以下优先级：

1. **优先复用**：检查是否已有功能模块可以直接使用
2. **完善复用**：如果已有功能不够完善，优先改进完善后再复用
3. **扩展复用**：如果已有功能需要适配新需求，采用扩展而非重写
4. **重新开发**：只有在以上都不满足时，才考虑开发新功能

### 1.2 配置统一原则

任何数值、字符串、行为规则必须从配置文件读取，禁止硬编码：

- ❌ 禁止在代码中写死 `15000` 等魔法数字
- ❌ 禁止在代码中写死提示文本、错误消息
- ❌ 禁止在代码中写死牌数、目标数等游戏参数
- ✅ 必须使用统一的配置系统读取参数

### 1.3 模块化原则

- 每个功能模块职责单一，提供清晰的接口
- 模块之间通过标准接口通信，不依赖内部实现
- 支持在不修改核心代码的情况下扩展新功能

---

## 二、配置系统使用规范

### 2.1 已有配置文件说明

| 配置文件 | 位置 | 用途 |
|---------|------|------|
| `timeout_config.js` | 客户端/服务器端 | 统一超时时间配置 |
| `cards.js` | 客户端/服务器端 | 卡牌配置 |
| `heroes.js` | 客户端/服务器端 | 武将配置 |
| `skills.js` | 客户端/服务器端 | 技能配置 |
| `deck_config.js` | 客户端/服务器端 | 牌堆配置 |
| `equip.js` | 客户端 | 装备配置 |
| `constants.js` | 客户端 | 常量定义 |
| `UIStyleConfig.js` | 客户端 | UI样式配置 |
| `action_concepts.js` | 客户端/服务器端 | 操作概念定义 |

### 2.2 超时配置使用示例

#### ✅ 正确使用方式

```javascript
// SkillExecutor.js
import { TIMEOUT_CONFIG } from '../config/timeout_config.js';

// 等待玩家响应
const resp = await this.gameEngine.waitForResponse(
    player.id,
    'response_type',
    TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT  // ✅ 从配置读取
);

// UI倒计时
this.gameEngine.emit('response_required', {
    timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,  // ✅ 从配置读取
    ...
});
```

#### ❌ 错误使用方式

```javascript
// ❌ 硬编码
const resp = await this.gameEngine.waitForResponse(player.id, 'response_type', 15000);

// ❌ 硬编码UI倒计时
this.gameEngine.emit('response_required', {
    timeout: 15,
    ...
});
```

### 2.3 新增配置项规范

当需要新增配置时，按以下步骤：

1. **判断配置类型**：确定是通用配置还是特定功能配置
2. **选择配置文件**：
   - 通用超时：`timeout_config.js`
   - 卡牌相关：`cards.js`
   - 武将/技能相关：`heroes.js`/`skills.js`
   - 游戏常量：`constants.js`
3. **在配置文件中新增**：遵循已有命名规范
4. **在代码中引用**：使用配置对象读取，不要硬编码

#### 新增配置示例

```javascript
// timeout_config.js
const RESPONSE_TIMEOUTS = {
    DEFAULT: 30000,
    ...,
    // 新增配置
    MY_NEW_SKILL: 25000  // 命名清晰，说明用途
};

const COUNTDOWN_TIMES = {
    DEFAULT: 30,
    ...,
    MY_NEW_SKILL: 25
};
```

---

## 三、功能模块复用规范

### 3.1 已有的可复用操作流程

#### 卡牌操作流程

| 操作 | 方法 | 说明 |
|-----|------|------|
| 使用卡牌 | `useCardFromHand()` | 从手牌使用卡牌，触发完整流程 |
| 打出卡牌 | `playCardFromHand()` | 从手牌打出卡牌（响应） |
| 送出卡牌 | `giveCardFromHand()` | 从手牌送出给目标 |
| 被拿走卡牌（手牌） | `takeCardFromHand()` | 从手牌被拿走 |
| 被拿走卡牌（装备） | `takeCardFromEquip()` | 从装备区被拿走 |
| 被拿走卡牌（复合） | `takeCardFromPlayer()` | 自动检测区域 |
| 弃置手牌 | `discardCardFromHand()` | 弃置手牌到弃牌堆 |
| 放置到牌堆 | `placeCardToDeck()` | 放置到牌堆顶/底 |
| 拼点 | `executePindian()` | 复合拼点操作 |

#### 正确复用示例

```javascript
// ✅ 复用已有流程
async executeMySkill(player, targets) {
    // 弃置牌时，复用 discardCardFromHand
    await this.gameEngine.discardCardFromHand(player, card, {
        reason: 'my_skill'
    });
    
    // 拿牌时，复用 takeCardFromPlayer（自动检测区域）
    await this.gameEngine.takeCardFromPlayer(target, card, player, {
        reason: 'my_skill'
    });
}

// ❌ 不要重写同样的逻辑
async executeMySkill(player, targets) {
    // 错误：不要自己写一遍弃牌逻辑！
    player.handCards.splice(index, 1);
    game.deck.discard(card);
    ...
}
```

### 3.2 时点系统复用规范

#### 已有的时点体系

时点系统是游戏的核心复用机制，**禁止在游戏流程中硬编码技能检查**：

| 时点类型 | 用途 | 示例 |
|---------|------|------|
| 同步修正时点 | 数值修改 | `modifyDistance`, `modifyDamageAmount` |
| 异步流程时点 | 流程控制 | `beforeDamage`, `afterUseCard` |

#### ✅ 正确使用时点系统

```javascript
// 在 GameEngine.js 中注册
registerTimingHandlers() {
    this.registerTimingHandler('afterDamage', this.handleTimingAfterDamage);
}

async handleTimingAfterDamage(context) {
    const { target, source, amount, type } = context;
    
    // 检查技能
    if (target.hasSkill('刚烈')) {
        await this.executeGanglie(target, source, amount);
    }
}

// ❌ 错误：不要在游戏流程中硬编码
async dealDamage(...) {
    // ❌ 不要在这里直接检查技能！
    if (target.hasSkill('刚烈')) {
        ...
    }
}
```

### 3.3 目标数量统一处理机制

#### 统一的目标修正体系

**客户端** (`js/core/Game.js`) 和 **服务器端** (`server/src/services/GameEngine.js`) 都使用相同的统一机制：

1. **目标修正器** (`getShaTargetModifiers`)：收集所有影响目标数量的效果
2. **目标配置** (`getMultiTargetConfig`)：叠加计算最终目标配置
3. **复用配置**：所有相关功能都使用这个统一配置

#### ✅ 正确复用示例

```javascript
// 新增新的多目标技能时
getShaTargetModifiers(player, card) {
    const modifiers = [];
    
    // 新增技能，只需在这里添加修正器
    if (player.hasSkill('我的新技能') && condition) {
        modifiers.push({
            id: 'my_new_skill',
            effectName: '我的新技能',
            extraTargets: 2,  // 增加2个额外目标
            ignoreDistance: true,
            ignoreArmor: false
        });
    }
    
    // 其他已有技能（天义、方天画戟）保持不变
    ...
    
    return modifiers;
}

// 所有使用目标配置的地方自动获得新效果！
// 无需修改选择目标、验证目标、执行效果的代码
```

#### ❌ 错误做法

```javascript
// ❌ 不要为每个技能单独写一套目标处理逻辑
if (hasTianyi) {
    ...  // 天义特有的处理
} else if (hasFangtian) {
    ...  // 方天画戟特有的处理
} else if (hasMyNewSkill) {
    ...  // 又重写一遍！
}
```

---

## 四、开发检查清单

### 4.1 复用性检查（必须完成）

- [ ] 检查是否已有类似功能模块
- [ ] 检查是否可以复用配置文件
- [ ] 检查是否可以复用操作流程（`useCardFromHand`、`discardCardFromHand` 等）
- [ ] 检查是否可以复用时点系统
- [ ] 检查是否可以复用目标修正系统

### 4.2 可扩展性检查（必须完成）

- [ ] 是否使用了配置系统而非硬编码
- [ ] 新功能是否通过扩展而非修改实现
- [ ] 代码是否对扩展开放，对修改关闭（OCP原则）
- [ ] 新增功能是否不会破坏已有功能

### 4.3 配置检查（必须完成）

- [ ] 所有魔法数字是否都从配置读取
- [ ] 所有提示文本是否都从配置读取（未来）
- [ ] 新配置项是否有清晰的命名和注释
- [ ] 配置是否在客户端和服务器端同步（如需要）

### 4.4 模块化检查（必须完成）

- [ ] 代码是否按功能模块组织
- [ ] 模块之间的接口是否清晰
- [ ] 是否避免了模块内部实现的依赖

---

## 五、常见复用场景与解决方案

### 5.1 场景1：新增多目标技能

**问题**：想新增一个技能，可以额外选择N个目标

**解决方案**：
1. 复用 `getShaTargetModifiers` 函数，添加新的修正器
2. 无需修改其他任何代码

### 5.2 场景2：新增超时需求

**问题**：新技能需要特定的超时时间

**解决方案**：
1. 在 `timeout_config.js` 中新增配置项
2. 在代码中引用配置项，不硬编码

### 5.3 场景3：需要卡牌操作

**问题**：技能需要弃牌、拿牌、送牌等操作

**解决方案**：
1. 复用对应的流程方法（`discardCardFromHand`、`takeCardFromPlayer` 等）
2. **不要自己重写**同样的卡牌操作逻辑

### 5.4 场景4：需要响应玩家选择

**问题**：需要玩家选择卡牌、选择目标等

**解决方案**：
1. 复用现有的 `waitForResponse` 机制
2. 复用配置中的超时时间
3. 如果是AI玩家，复用AI决策系统

---

## 六、重构与优化原则

### 6.1 发现硬编码时

发现硬编码时，按以下步骤重构：

1. **分析**：确定该数值/字符串的用途
2. **迁移**：将硬编码值迁移到对应的配置文件
3. **替换**：将代码中的硬编码替换为配置引用
4. **验证**：确保功能正常工作

### 6.2 发现重复功能时

发现重复功能时，按以下步骤重构：

1. **识别**：找到重复的代码逻辑
2. **抽象**：将重复逻辑抽象为可复用函数/模块
3. **替换**：将所有重复调用替换为新的复用模块
4. **验证**：确保功能正常工作

### 6.3 发现可扩展机会时

发现可扩展机会时，按以下步骤优化：

1. **设计**：设计扩展性好的接口
2. **重构**：将现有代码重构为可扩展形式
3. **测试**：确保现有功能不受影响
4. **文档**：更新开发文档

---

## 七、代码评审要点

每次提交代码前，必须进行以下评审：

### 7.1 复用性评审

- [ ] 是否有可以复用的已有模块
- [ ] 是否有重复代码可以提取
- [ ] 是否遵循了复用优先原则

### 7.2 配置评审

- [ ] 是否有硬编码的魔法数字/字符串
- [ ] 新配置项是否有清晰的说明
- [ ] 配置是否在正确的配置文件中

### 7.3 可扩展性评审

- [ ] 代码是否易于扩展新功能
- [ ] 是否通过时点系统等机制解耦
- [ ] 是否符合开闭原则

---

## 八、总结

可复用性与可扩展性是本项目的核心开发原则：

1. **复用优先**：总是先找有没有现成的轮子
2. **配置统一**：绝不硬编码，一切从配置读取
3. **模块化**：每个功能单一职责，接口清晰
4. **扩展开放**：支持在不修改核心代码的情况下扩展

遵循这些原则，代码库将更易于维护、更易于扩展，开发效率也会更高！

