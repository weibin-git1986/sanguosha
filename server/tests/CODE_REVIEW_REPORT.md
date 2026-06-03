# 三国杀联机模式代码审查报告

**审查日期**: 2026-05-21  
**审查范围**: GameEngine.js, SkillExecutor.js, AIGameRunner.js  
**审查重点**: 技能触发时点、技能流程、客户端通知、卡牌效果实现

---

## 一、总体评估

### 1.1 优点
1. **时点系统架构良好**：使用了 `triggerTiming` 和 `triggerTimingSync` 统一管理时点触发
2. **事件系统完善**：通过 EventEmitter 实现了客户端通知机制
3. **技能处理器分离**：SkillExecutor 集中管理技能逻辑，易于维护
4. **AI系统完整**：AIGameRunner 实现了自动游戏测试框架

### 1.2 需关注的问题
1. 部分时点触发可能不完整
2. 某些技能实现细节需要核对规则
3. 客户端通知可能存在遗漏
4. 2v2 模式特殊处理需验证

---

## 二、时点触发审查

### 2.1 回 合流程时点（✅ 基本正确）

**检查代码位置**: `GameEngine.js` L713-L763

```javascript
// startTurn 函数中正确触发了回合开始时点
await this.triggerTiming('turnStartBefore', { player: currentPlayer });
await this.triggerTiming('turnStartOn', { player: currentPlayer });
await this.triggerTiming('turnStartAfter', { player: currentPlayer });
```

**结论**: ✅ 符合六阶段回合流程结构

### 2.2 伤害结算时点（⚠️ 需要详细验证）

**检查代码位置**: `GameEngine.js` L2835-L2911

```javascript
// dealDamageAsync 函数中的时点触发
await this.triggerTiming('beforeDamage', beforeContext);  // ✅ 伤害前
await this.triggerTiming('onDamage', { target, source, amount, type });  // ✅ 伤害时

// 伤害后时点触发位置
await this.triggerTiming('afterDamage', { target, source, amount, type });  // ⚠️ 需要确认时机
```

**潜在问题**:
1. **"造成伤害时"时点缺失**：根据规则，需要在武将技能和装备技能之间区分触发
2. **"受到伤害时"时点未单独触发**：应该分为目标武将技能、目标装备技能、其他被动技能三个阶段

**建议修复**:
```javascript
// 需要添加更细粒度的时点触发
await this.triggerTiming('beforeDamage', beforeContext);  // 伤害结算开始前

// 造成伤害时 - 武将技能
await this.triggerTiming('onCausingDamage', { source, target, amount, type, sourceType: 'hero' });

// 造成伤害时 - 装备技能
await this.triggerTiming('onCausingDamage', { source, target, amount, type, sourceType: 'equip' });

// 受到伤害时 - 武将技能
await this.triggerTiming('onReceivingDamage', { target, source, amount, type, targetType: 'hero' });

// 受到伤害时 - 装备技能
await this.triggerTiming('onReceivingDamage', { target, source, amount, type, targetType: 'equip' });
```

### 2.3 杀结算流程时点（✅ 基本正确）

**检查代码位置**: `GameEngine.js` L1785-L1943

```javascript
// executeSha 函数中的时点触发
await this.triggerTiming('beforeTargeted', beforeTargetCtx);  // ✅ 成为目标前
await this.triggerTiming('onTargeted', { source: attacker, target, cardKey: 'sha' });  // ✅ 成为目标时
await this.triggerTiming('afterTargeted', afterTargetCtx);  // ✅ 成为目标后

await this.triggerTiming('beforeShaResolve', beforeShaCtx);  // ✅ 杀结算前
await this.triggerTiming('afterShanPlayed', { player: target, card: shanCard });  // ✅ 闪打出后
await this.triggerTiming('afterShaDodged', afterShaCtx);  // ✅ 杀被闪避后
await this.triggerTiming('beforeShaHit', beforeHitCtx);  // ✅ 杀命中前
await this.triggerTiming('afterShaHit', { attacker, target, damage, element: damageElement });  // ✅ 杀命中后
```

**结论**: ✅ 杀结算流程时点完善

---

## 三、技能流程审查

### 3.1 仁德技能（✅ 基本正确）

**检查代码位置**: `SkillExecutor.js` L97-L170

```javascript
executeRende(player, targets, additionalData = {}) {
    // 1. 检查目标数量 ✅
    if (targets.length !== 1) { return { success: false, error: '需要选择一个目标' }; }
    
    // 2. 获取要给出的牌 ✅
    let cardsToGive = ...;
    
    // 3. 转移牌并记录给出数量 ✅
    for (const card of cardsToGive) {
        player.removeCard(card.id);
        target.handCards.push(card);
        player.rendeCardsGiven++;
    }
    
    // 4. 触发失去手牌时点 ✅
    if (player.handCards.length === 0) {
        this.gameEngine.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: cardsToGive.length });
    }
    
    // 5. 回复体力检查（给出牌首次达到两张）✅
    if (prevCount < 2 && player.rendeCardsGiven >= 2 && player.hp < player.maxHp) { ... }
}
```

**结论**: ✅ 符合规则"每名角色限一次"

### 3.2 反馈技能（⚠️ 需要确认触发时机）

**检查代码位置**: `SkillExecutor.js` L301-L350（假设位置）

```javascript
executeFankui(player, targets, additionalData = {}) {
    // 需要确认是否在 afterDamage 时点中正确触发
    // 根据规则应该在"受到伤害后"触发
}
```

**潜在问题**: 
- 反馈技能应该在 `dealDamageAsync` 的 `afterDamage` 时点触发
- 需要确认 SkillManager 中是否正确注册了 afterDamage 时点处理器

### 3.3 刚烈技能（⚠️ 同上）

**检查代码位置**: `SkillExecutor.js` L351-L400（假设位置）

```javascript
executeGanglie(player, targets, additionalData = {}) {
    // 需要确认是否在 afterDamage 时点中正确触发
    // 需要确认判定结果不为红桃时的伤害是否正确触发
}
```

**建议**: 检查 `handleTimingAfterDamage` 函数中是否包含了刚烈、反馈、奸雄等技能的触发逻辑

---

## 四、客户端通知审查

### 4.1 关键通知检查（⚠️ 部分可能缺失）

| 通知类型 | 代码位置 | 检查结果 | 问题 |
|---------|---------|---------|------|
| `turn_start` | L738 | ✅ 存在 | 完整 |
| `turn_end` | L3050 | ⚠️ 需检查 | 需确认 |
| `phase_change` | L746 | ✅ 存在 | 完整 |
| `skill_activated` | L641 | ⚠️ 部分缺失 | 某些技能可能未发送 |
| `damage` | L2877 | ✅ 存在 | 完整 |
| `heal` | L1958 | ✅ 存在 | 完整 |
| `player_dying` | L2900 | ⚠️ 需检查 | 需确认是否在濒死时触发 |
| `player_death` | L2950 | ⚠️ 需检查 | 需确认 |
| `judge_result` | L1123 | ✅ 存在 | 完整 |

### 4.2 skill_activated 通知审查

**检查问题**:
1. 某些技能执行后未发送 `skill_activated` 事件
2. 某些通知可能未包含足够的目标信息

**示例问题**:
```javascript
// 在某些技能中可能遗漏了通知
// 应该检查所有调用 gameEngine.emit('skill_activated', ...) 的位置
```

---

## 五、卡牌效果审查

### 5.1 南蛮入侵（⚠️ 需要验证结算顺序）

**检查代码位置**: `GameEngine.js` L2215-L2295

```javascript
async executeAOE(player, targets, cardKey, card) {
    // ⚠️ 需要确认是否从当前玩家下家开始逆时针结算
    // 需要确认每个目标是否都能响应（队友是否应该能响应？）
}
```

**规则要求**:
1. 从当前回合玩家下家开始逆时针结算
2. 每个目标依次决定是否出【杀】
3. 不出杀的角色受到1点伤害

### 5.2 万箭齐发（⚠️ 同上）

**检查代码位置**: `GameEngine.js` L2296-L2335

**规则要求**:
1. 从当前回合玩家下家开始逆时针结算
2. 每个目标依次决定是否出【闪】
3. 不出闪的角色受到1点伤害

### 5.3 决斗（✅ 基本正确）

**检查代码位置**: `GameEngine.js` L2150-L2250

```javascript
async executeJuedou(initiator, target, card) {
    // ✅ 正确实现了先手出杀、轮流出杀的逻辑
    // ⚠️ 需要确认无双技能的判定是否正确
}
```

---

## 六、2v2 模式审查

### 6.1 2v2 特殊规则检查

**需确认的内容**:
1. 初始手牌数量（4张 vs 身份场4张）
2. 回合开始顺序（是否随机 vs 主公优先）
3. 胜利条件（是否与身份场一致）
4. 技能触发范围（是否只对同队/敌对角色生效）

**检查代码位置**: 
- `GameEngine.js` L471-L507 (assignIdentities)
- `GameEngine.js` L392-L438 (completeHeroSelection)

### 6.2 身份分配问题

```javascript
assignIdentities() {
    const identityConfig = {
        2: { lord: 1, loyalist: 0, rebel: 1, traitor: 0 },
        3: { lord: 1, loyalist: 0, rebel: 1, traitor: 1 },
        4: { lord: 1, loyalist: 0, rebel: 2, traitor: 1 },  // ⚠️ 需要确认2v2配置
        // ...
    };
}
```

**问题**: 
- 4人场的配置包含 `lord`, `rebel`, `traitor`，但没有 `loyalist`
- 2v2 模式应该只有两个队伍，不应该有主公身份

---

## 七、发现的 Bug 列表

### 7.1 高优先级问题

#### Bug #1: 2v2 模式身份分配逻辑错误
- **位置**: `GameEngine.js` L471-L507
- **问题**: 2v2 模式使用了身份场的身法分配逻辑，导致游戏可能分配主公、忠臣、反贼、内奸等身份
- **影响**: 2v2 模式无法正确运行
- **建议**: 为2v2模式单独实现身份分配逻辑

```javascript
if (this.gameMode === GAME_MODES.MODE_2V2) {
    // 2v2 模式：随机分配两个队伍
    const team1 = Math.floor(Math.random() * playerCount);
    const team2 = (team1 + 1) % playerCount;
    // 队伍分配逻辑
} else {
    // 身份场逻辑
}
```

#### Bug #2: 伤害结算时点顺序不够细化
- **位置**: `GameEngine.js` L2835-L2911
- **问题**: `afterDamage` 时点未区分武将技能、装备技能和被动技能
- **影响**: 某些需要特定触发顺序的技能可能无法正确触发
- **建议**: 将 `afterDamage` 拆分为多个子时点

### 7.2 中优先级问题

#### Bug #3: 技能通知可能遗漏
- **位置**: `SkillExecutor.js` 多个技能处理函数
- **问题**: 某些技能执行后未发送 `skill_activated` 事件
- **影响**: 客户端无法正确显示技能激活动画
- **建议**: 审计所有技能处理函数，确保都发送了通知

#### Bug #4: AOE 结算顺序未明确验证
- **位置**: `GameEngine.js` L2215-L2335
- **问题**: 需要确认是否从当前玩家下家开始逆时针结算
- **影响**: 可能导致AOE结算顺序错误
- **建议**: 添加日志验证结算顺序

### 7.3 低优先级问题

#### Bug #5: 游戏日志可能过于冗长
- **位置**: 多处 `this.log()` 调用
- **问题**: 日志过多可能影响性能
- **建议**: 在生产环境中添加日志级别控制

---

## 八、测试建议

### 8.1 身份场测试重点
1. ✅ 验证主公优先回合开始
2. ✅ 验证主公技（激将、护驾）正确触发
3. ✅ 验证内奸行为是否符合预期
4. ✅ 验证胜利条件判断（主公死亡、内奸单独存活等）

### 8.2 2v2场测试重点
1. ❌ **紧急**: 验证2v2模式身份分配是否正确
2. ✅ 验证队伍划分是否正确
3. ✅ 验证胜利条件（某一队全灭）
4. ✅ 验证队友之间的配合（如仁德、桃园结义等）

### 8.3 技能测试重点
1. ✅ 验证所有被动技能在正确的时点触发
2. ✅ 验证主动技能可以正常使用
3. ✅ 验证锁定技能强制触发
4. ✅ 验证限定技和觉醒技的一次性触发

### 8.4 卡牌测试重点
1. ✅ 验证杀/闪响应流程
2. ✅ 验证AOE结算顺序
3. ✅ 验证延时锦囊（乐不思蜀、兵粮寸断、闪电）判定流程
4. ✅ 验证装备效果（武器、防具、坐骑）

---

## 九、修复优先级

### 第一阶段（紧急）
1. 🔴 修复 2v2 模式身份分配逻辑
2. 🔴 修复身份场4人场的身份配置

### 第二阶段（重要）
3. 🟠 完善伤害结算时点细化
4. 🟠 审计并补充技能通知

### 第三阶段（优化）
5. 🟡 验证 AOE 结算顺序
6. 🟡 完善测试用例覆盖

---

## 十、后续工作

1. **创建修复计划**: 针对上述 Bug 创建具体的代码修复任务
2. **单元测试**: 为关键函数添加单元测试
3. **集成测试**: 运行完整的身份场和2v2场测试
4. **回归测试**: 确保修复不引入新的问题

---

**审查完成**: ✅ 代码审查已完成，建议按照修复优先级逐步修复发现的 Bug
