# 技能逻辑解耦重构规格说明

## 1. 项目概述

### 1.1 目标

将代码库中 123 处技能硬编码迁移到统一的事件驱动架构，实现：
- 核心文件中不再有技能名称硬编码
- 所有技能逻辑统一在 SkillManager 中实现
- 技能状态统一管理
- 新增技能只需添加配置和处理器

### 1.2 当前问题

| 类型 | 数量 | 分布 |
|------|------|------|
| `skills.find(s => s.name ===` | 58处 | Player.js, Game.js, Deck.js, AdvancedAI.js |
| `skills.some(s => s.name ===` | 32处 | Player.js, Game.js, Utils.js, AdvancedAI.js |
| `.includes(s.name)` | 2处 | AdvancedAI.js |
| 技能状态变量 | 31处 | Player.js, Game.js, TargetSelector.js |

### 1.3 解决方案

采用**事件驱动 + 钩子系统**架构：
1. 扩展事件类型，与 SKILL_DATABASE 的 trigger 字段对齐
2. 创建技能钩子注册机制
3. 统一技能实现方式
4. 统一状态管理

## 2. 技术规格

### 2.1 新增事件类型（18个）

| 事件名 | 对应 trigger | 用途 |
|--------|--------------|------|
| `PHASE_USE` | phaseUse | 出牌阶段主动技能 |
| `CARD_CONVERT` | cardConvert | 卡牌转换 |
| `CARD_TARGET` | cardTarget | 卡牌目标选择 |
| `CARD_EFFECT` | cardEffect | 卡牌效果 |
| `CARD_DISCARD_BEFORE` | discardCard | 弃牌前 |
| `SHA_LIMIT` | shaLimit | 杀次数限制 |
| `SHA_USE_BEFORE` | afterTarget | 使用杀前 |
| `DISTANCE_BONUS` | distanceBonus | 距离加成 |
| `DISTANCE_LIMIT` | distanceLimit | 距离限制 |
| `NEED_SHAN` | needShan | 需要闪时 |
| `USE_SHAN` | useShan | 使用闪时 |
| `NEED_SHA` | lord | 需要杀时（主公技） |
| `BECOME_TARGET` | becomeTarget | 成为目标时 |
| `LOSE_LAST_HAND` | loseLastHand | 失去最后手牌 |
| `HEAL_BONUS` | healBonus | 回复加成 |
| `USE_TRICK` | useTrick | 使用锦囊 |
| `ON_DEMAND` | onDemand | 按需触发 |
| `LORD_SKILL` | lord | 主公技 |

### 2.2 SkillManager 扩展

```javascript
class SkillManager {
    constructor(game) {
        this.skillHooks = new Map();  // 新增
        this.autoRegisterHooks();      // 新增
    }
    
    registerSkillHook(eventType, skillId, config) { }
    autoRegisterHooks() { }
    triggerHooks(eventType, context) { }
    playerHasSkill(player, skillId) { }
}
```

### 2.3 SkillStateManager 规格

```javascript
class SkillStateManager {
    initPlayerState(playerId, skills) { }
    getState(playerId, skillId) { }
    setState(playerId, skillId, state) { }
    resetTurnStates(playerId) { }
    getDefaultState(skillId) { }
}
```

### 2.4 SkillAIAdapter 规格

```javascript
class SkillAIAdapter {
    canBeTarget(target, cardType) { }
    getDistanceTo(target) { }
    canUseSha() { }
}
```

## 3. 迁移规格

### 3.1 迁移模式

**旧模式：**
```javascript
const skill = player.skills.find(s => s.name === '技能名');
if (skill) { /* 技能逻辑 */ }
```

**新模式：**
```javascript
await eventManager.emit(EVENT_TYPES.XXX, { player, ...context });
```

### 3.2 状态迁移

**旧模式：**
```javascript
player.tianyiActive = true;
if (player.tianyiActive) { }
```

**新模式：**
```javascript
skillStateManager.setState(player.id, 'tianyi', { active: true });
if (skillStateManager.getState(player.id, 'tianyi').active) { }
```

## 4. 文件修改清单

### 4.1 修改的现有文件

| 文件 | 修改内容 |
|------|----------|
| EventManager.js | +18个新事件类型 |
| SkillManager.js | +钩子系统、+46个技能处理器实现 |
| Deck.js | -1处硬编码、+事件触发 |
| Utils.js | -2处硬编码、+事件触发 |
| Player.js | -70处硬编码、+事件触发、-状态变量 |
| Game.js | -35处硬编码、+事件触发、-activateXxx方法 |
| AdvancedAI.js | -10处硬编码、+SkillAIAdapter使用 |
| TargetSelector.js | -1处状态变量、+SkillStateManager使用 |

### 4.2 新建的文件

| 文件 | 用途 |
|------|------|
| js/managers/SkillStateManager.js | 技能状态管理 |
| js/ai/SkillAIAdapter.js | AI技能适配器 |

## 5. 开发经验更新

### 5.1 使用三国杀开发技能

在重构过程中，必须使用"三国杀开发"技能进行开发经验的更新：

1. **重构前**：读取 `.trae/documents/三国杀开发经验.md` 了解当前开发规范
2. **重构中**：遇到新的模式或规范时，更新开发经验文档
3. **重构后**：将事件驱动开发规范添加到开发经验文档

### 5.2 需要更新的内容

| 章节 | 更新内容 |
|------|----------|
| 触发时机 | 添加新的事件类型说明 |
| 代码规范 | 添加事件驱动开发规范 |
| 技能实现 | 添加技能处理器实现规范 |
| 检查清单 | 更新技能开发检查项 |

### 5.3 新增开发规范

重构完成后，需要在开发经验文档中新增：

```markdown
## 事件驱动开发规范

### 技能触发方式

所有技能检查和触发都通过事件系统：

// 核心代码触发事件
await eventManager.emit(EVENT_TYPES.XXX, context);

// SkillManager 监听事件并调用对应的技能处理器

### 新增技能流程

1. 在 SKILL_DATABASE 添加技能配置（包含 trigger 字段）
2. 在 SkillManager 添加技能处理器
3. 技能自动注册到对应事件
```

## 6. 验收标准

### 6.1 代码检查

以下命令应返回空结果：
```bash
grep -r "skills.find(s => s.name ===" js/
grep -r "skills.some(s => s.name ===" js/
grep -r ".includes(s.name)" js/
grep -r "tianyiActive\|luoyiActive\|jiuActive\|shaDisabled" js/
```

### 6.2 功能验证

- 所有现有技能正常工作
- AI 决策正确
- 状态管理正确
- 无性能退化

### 6.3 文档验证

- 开发经验文档已更新
- 新增事件驱动开发规范章节
