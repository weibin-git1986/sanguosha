# 三国杀游戏开发流程规范

> **版本**: 2.0
> **更新日期**: 2026-05-30
> **核心原则**: 可复用性、可扩展性、配置统一

## 一、概述

为确保三国杀游戏的单机模式和联机模式功能一致，所有卡牌、武将技能的开发必须在**客户端和服务器端同时进行**。本规范旨在建立一套统一的开发流程，确保代码质量和功能一致性。

### 1.1 关键更新

v2.0版本新增以下核心原则：
- **可复用性优先**：优先复用已有功能模块
- **配置统一**：禁止硬编码，所有数值从配置读取
- **可扩展性**：采用时点系统等解耦机制

## 二、开发流程规则

### 2.0 开发前置检查（必须）

在开始任何开发工作前，必须先完成以下检查：

1. **复用性检查**：
   - [ ] 检查是否已有类似功能模块
   - [ ] 检查是否可以复用操作流程（`useCardFromHand`、`discardCardFromHand` 等）
   - [ ] 检查是否可以复用时点系统
   - [ ] 检查是否可以复用目标修正系统

2. **配置检查**：
   - [ ] 确定是否需要新增配置项
   - [ ] 确定应该使用哪个配置文件
   - [ ] 确保不会硬编码魔法数字/字符串

3. **可扩展性检查**：
   - [ ] 新功能是否可以通过扩展而非修改实现
   - [ ] 是否符合开闭原则（OCP）

详细规范请参考：[可复用性与可扩展性开发规范](./docs/REUSABILITY_EXTENSIBILITY_GUIDELINES.md)

### 2.1 需求分析阶段

1. **明确功能范围**：确定新卡牌/技能的具体效果和规则
2. **确认影响范围**：分析功能涉及的模块（牌堆、玩家、游戏流程等）
3. **复用性评估**：评估是否可以复用现有功能模块
4. **制定同步计划**：规划客户端和服务器端的开发任务

### 2.2 开发阶段

#### 2.2.1 卡牌定义同步

**客户端位置**：`js/config/cards.js`
**服务器端位置**：`server/src/models/Deck.js`

**要求**：
- 卡牌的基本属性（key、name、type、subtype等）必须完全一致
- 卡牌的效果描述和规则说明必须同步

#### 2.2.2 卡组配置同步

**客户端位置**：`js/config/deck_config.js`
**服务器端位置**：`server/src/config/deck_config.js`

**要求**：
- 两组配置文件的卡牌数量和种类必须完全一致
- 卡牌的花色、点数配置必须同步

#### 2.2.3 技能/效果实现同步

| 功能类型 | 客户端实现位置 | 服务器端实现位置 |
|---------|-------------|-----------------|
| 武器效果 | `js/core/Player.js` | `server/src/services/GameEngine.js` |
| 防具效果 | `js/core/Player.js` | `server/src/services/GameEngine.js` |
| 锦囊效果 | `js/managers/CardEffectHandler.js` | `server/src/services/GameEngine.js` |
| 武将技能 | `js/core/Player.js` / `js/managers/SkillManager.js` | `server/src/services/SkillExecutor.js` / `server/src/services/GameEngine.js` |

**通用要求**：
- 伤害计算逻辑必须完全一致
- 目标选择规则必须一致
- AI行为逻辑必须同步

#### 2.2.4 配置使用规范（新增）

**禁止**：
- ❌ 硬编码魔法数字（如 `15000`、`15` 等）
- ❌ 重复实现已有功能
- ❌ 在游戏流程中硬编码技能检查

**必须**：
- ✅ 使用 `TIMEOUT_CONFIG` 等统一配置
- ✅ 复用操作流程（`useCardFromHand`、`discardCardFromHand` 等）
- ✅ 复用时点系统
- ✅ 复用目标修正系统

详细配置使用示例请参考：[可复用性与可扩展性开发规范](./docs/REUSABILITY_EXTENSIBILITY_GUIDELINES.md)

### 2.3 测试阶段

1. **单机模式测试**：在客户端验证功能正确性
2. **联机模式测试**：启动服务器和多个客户端进行测试
3. **一致性验证**：确保两种模式下的行为完全相同
4. **复用性验证**：确保没有不必要的重复代码
5. **配置验证**：确保没有硬编码

### 2.4 文档更新

1. 更新本规范文档（如需要）
2. 添加功能说明文档
3. 如新增配置项，更新配置文档

## 三、新增卡牌开发示例

### 3.1 武器卡牌

**古锭刀 - 示例**：

**客户端** (`js/core/Player.js`)：
```javascript
// 在伤害计算逻辑中添加
if (this.equips.weapon && this.equips.weapon.key === 'gudingdao' && target.hand.length === 0) {
    damageAmount += 1;
}
```

**服务器端** (`server/src/services/GameEngine.js`)：
```javascript
// 在dealDamageAsync中添加
if (source.equipments.weapon && source.equipments.weapon.key === 'gudingdao') {
    if (target && target.handCards && target.handCards.length === 0) {
        amount += 1;
    }
}
```

### 3.2 锦囊卡牌

**借刀杀人 - 示例**：

**客户端** (`js/managers/CardEffectHandler.js`)：
```javascript
async handleJiedao(card, player, target) {
    // 实现借刀杀人逻辑
}
```

**服务器端** (`server/src/services/GameEngine.js`)：
```javascript
async executeJiedao(player, target, card) {
    // 实现借刀杀人逻辑（与客户端一致）
}
```

## 四、检查清单

在提交代码前，请确保完成以下检查：

### 4.1 代码同步检查

- [ ] 卡牌定义已在两端同步
- [ ] 卡组配置已同步
- [ ] 技能/效果逻辑已同步
- [ ] AI行为已同步

### 4.2 功能测试检查

- [ ] 单机模式测试通过
- [ ] 联机模式测试通过
- [ ] 边界条件测试通过
- [ ] 错误处理测试通过

### 4.3 文档检查

- [ ] 代码注释完整
- [ ] 如有需要，更新了本规范文档

## 五、责任与执行

本规范自发布之日起生效，所有开发人员必须严格遵守。每次开发新功能时，必须：

1. 指定负责人同时负责客户端和服务器端开发
2. 在开发过程中保持两端代码同步
3. 完成后进行完整的测试验证

## 六、版本历史

| 版本 | 日期 | 更新内容 |
|-----|------|---------|
| 1.0 | 2026-05-23 | 初始版本，包含基本开发流程规范 |
| 2.0 | 2026-05-30 | 新增可复用性、可扩展性、配置统一核心原则，新增开发前置检查 |

---

**重要提示**：本规范为强制性文档，所有开发人员必须遵守。任何违反本规范的行为将导致代码审核不通过。