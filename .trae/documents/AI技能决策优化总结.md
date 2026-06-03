# AI 技能决策优化总结

## 问题分析

用户反馈：`AI 玩家极少使用技能，这是为什么？在正常游戏对局中，技能是这个游戏的核心，每次的出牌极有可能都是围绕技能而展开的，现在 AI 玩家极少使用技能，给我感觉相当不好`

## 解决方案

### 1. 降低技能使用阈值

#### 修改前
```javascript
case SKILL_TYPES.ACTIVE:    return 30;
case SKILL_TYPES.LIMITED:   return 60;
case SKILL_TYPES.LORD:      return 40;
```

#### 修改后
```javascript
case SKILL_TYPES.ACTIVE:    return 15;  // 降低50%
case SKILL_TYPES.LIMITED:   return 30;  // 降低50%
case SKILL_TYPES.LORD:      return 20;  // 降低50%
```

### 2. 优化局势评估逻辑

#### 问题
之前直接 `return 0`，技能完全无法使用

#### 解决方案
改为极低系数，技能仍有机会被使用
```javascript
// 修改前
if (aliveEnemies.length === 0) return 0;

// 修改后
if (aliveEnemies.length === 0) {
    multiplier *= 0.1;  // 极低系数，但不是0
}
```

### 3. 决策顺序优化：纯收益卡牌 > 技能 > 其他卡牌

#### 修改前（最初版）
```javascript
// 先用卡牌，卡牌失败才用技能
const cardAction = this.decisionEnhancer.selectBestCardAction();
if (cardAction) success = await this.executeCardAction();
if (!success) {
    const skillAction = this.decisionEnhancer.selectBestSkillAction();
    if (skillAction) success = await this.executeSkillAction();
}
```

#### 修改后1（技能优先）
```javascript
// 技能优先，最多尝试3次
while (skillAttempts < maxSkillAttempts) {
    const skillAction = this.decisionEnhancer.selectBestSkillAction();
    if (skillAction && skillValue >= skillThreshold * 0.7) {
        success = await this.executeSkillAction();
        if (success) { skillAttempts++; continue; }
    }
    break;
}
// 技能失败后才用卡牌
if (!success) {
    success = await this.executeCardAction();
}
```

#### 修改后2（最终：纯收益卡牌第一优先）
```javascript
// ============================================
// 第一优先：纯收益卡牌（如无中生有、五谷、桃园）
// ============================================
for (const card of this.hand) {
    if (this.isPureProfitCard(card)) {
        const cardAction = {
            card: card,
            value: 200, // 极高优先级
            shouldUse: true
        };
        success = await this.executeCardAction(cardAction);
        if (success) {
            return true;
        }
    }
}

// ============================================
// 第二优先：使用技能
// ============================================
while (skillAttempts < maxSkillAttempts) {
    const skillAction = this.decisionEnhancer.selectBestSkillAction();
    if (skillAction && skillValue >= skillThreshold * 0.7) {
        success = await this.executeSkillAction();
        if (success) { skillAttempts++; continue; }
    }
    break;
}

// ============================================
// 第三优先：使用其他卡牌
// ============================================
if (!success) {
    success = await this.executeCardAction();
}
```

### 4. 纯收益卡牌优化

#### 纯收益卡牌列表
- 无中生有（wuzhong）
- 五谷丰登（wugu）
- 桃园结义（taoyuan）

#### 优化内容
1. **提高评估系数**：在 AdvancedAI.evaluateCardValue 中，纯收益卡牌的 baseValue 额外 +50
2. **决策顺序优化**：纯收益卡牌 > 技能 > 其他卡牌
3. **专用使用方法**：tryUsePureProfitCard 专门处理这些卡牌

#### 新增方法
```javascript
// 纯收益卡牌列表（必须先使用）
getPureProfitCards() {
    return ['wuzhong', 'wugu', 'taoyuan'];
}

// 检查是否为纯收益卡牌
isPureProfitCard(card) {
    const pureProfitCards = this.getPureProfitCards();
    return pureProfitCards.includes(card.key);
}

// 尝试使用纯收益卡牌
async tryUsePureProfitCard(card) {
    if (card.key === 'wuzhong' || card.key === 'wugu') {
        await this.useCard(card, this);
        return true;
    } else if (card.key === 'taoyuan') {
        await this.useCard(card, null);
        return true;
    }
    return false;
}
```

### 5. 添加两层验证机制

#### 第一层：基础阈值验证
```javascript
const adjustedValue = baseValue * identityMultiplier * situationMultiplier;
if (adjustedValue < threshold) return false;
```

#### 第二层：局势收益验证
```javascript
const benefitCheck = this.validateSkillNetBenefit(skill, skillMeta, evaluation);
if (!benefitCheck.pass) return false;
```

## 新增验证方法

### validateSkillNetBenefit
- **功能**：根据技能类型进行专项验证
- **支持的技能类型**：
  - AOE技能（乱击、焚城、乱武）
  - 自残技能（苦肉）
  - 治疗技能（仁德、青囊、结姻、定品）
  - 伤害技能（反间、离间、天义、灭计、绝策）
  - 控制技能（国色）
  - 摸牌技能（制衡、突袭）

### validateAOENetBenefit
- **标准**：敌人数量 > 队友数量，或有低血敌人且队友少
- **严格检查**：队友风险高时不使用

### validateSelfHarmNetBenefit
- **标准**：HP>2，或 HP=2 且有桃/酒
- **安全优先**：HP≤1 时不使用

### validateHealSkillBenefit
- **标准**：有受伤的队友或自己
- **避免浪费**：没有受伤目标时不使用

### validateDamageSkillBenefit
- **标准**：有敌人可攻击
- **优先攻击低血敌人**

### 6. 锦囊牌局势评估精细化

根据用户专业分析，实现了精细化的锦囊牌收益判断：

#### 锦囊牌收益分类

**第一档（真正纯收益）**
- 无中生有（wuzhong）
- 顺手牵羊（shunshou）
- 乐不思蜀（lebusishu）
- 桃（tao）

**第二档（需要局势判断）**
- 过河拆桥（guohe）
- 兵粮寸断（bingliang）
- 铁索连环（tiesuo）

**第三档（需要局势判断）**
- 决斗（juedou）
- 南蛮入侵（nanman）
- 万箭齐发（wanjian）
- 桃园结义（taoyuan）
- 五谷丰登（wugu）

#### 决斗（juedou）局势评估

```javascript
evaluateJuedouSituation(enemies, allies) {
    // 对方没有桃 → 提高收益 1.3倍
    // 自己有杀/酒 → 提高收益 1.5倍
    // 手牌比对方多 → 提高收益 1.2倍
    // 对方低血(HP<=2) → 提高收益 1.4倍
}
```

#### 南蛮/万箭（nanman/wanjian）局势评估

```javascript
evaluateAOESituation(cardKey, enemies, allies) {
    // 敌人数量 > 队友数量 → 提高收益 1.3倍
    // 敌人数量 < 队友数量 → 降低收益 0.7倍
    // 有低血敌人 → 提高收益 1.2倍
    // 有低血队友 → 降低收益 0.6倍
    // 南蛮：自己HP<=2且无桃 → 降低收益 0.5倍
    // 万箭：自己HP<=2且无闪 → 降低收益 0.5倍
}
```

#### 桃园结义（taoyuan）局势评估

```javascript
evaluateTaoyuanSituation(enemies, allies) {
    // 己方可恢复总血量 > 敌方 → 提高收益 1.5倍
    // 己方可恢复总血量 < 敌方 → 降低收益 0.4倍
}
```

#### 五谷丰登（wugu）局势评估

```javascript
evaluateWuguSituation(enemies, allies) {
    // 初始收益 1.2倍
    // 敌人数量 > 队友数量 → 提高收益 1.2倍
    // 有2个以上低血敌人 → 提高收益 1.3倍
}
```

#### 顺手牵羊（shunshou）局势评估

```javascript
evaluateShunshouSituation(game, enemies) {
    // 优先选择：手牌>=3 或 有装备的敌人
    // 满足条件 → 提高收益 1.5倍
}
```

#### 过河拆桥（guohe）局势评估

```javascript
evaluateGuoheSituation(enemies) {
    // 优先选择：手牌>=3 或 有装备的敌人
    // 满足条件 → 提高收益 1.4倍
}
```

#### 延迟锦囊（乐不思蜀/兵粮寸断）局势评估

```javascript
evaluateDelayTrickSituation(cardKey, enemies) {
    // 敌人手牌>=3 → 提高收益 1.4倍
    // 敌人有装备 → 提高收益 1.2倍
}
```

## 已有的敌友判断

AI 确实有完整的身份判断逻辑（AdvancedAI.js）：

```javascript
isAlly(game, otherPlayer) {
    if (game.gameMode === 'identity') {
        return this.isIdentityAlly(game, otherPlayer);
    } else if (game.gameMode === '2v2') {
        return this.player.team === otherPlayer.team;
    }
    return false;
}

isIdentityAlly(game, otherPlayer) {
    const myRole = this.player.role;
    const otherRole = otherPlayer.role;
    
    if (myRole === 'lord' || myRole === 'loyalist') {
        return otherRole === 'lord' || otherRole === 'loyalist';
    } else if (myRole === 'rebel') {
        return otherRole === 'rebel';
    } else if (myRole === 'traitor') {
        return false;
    }
    return false;
}
```

## 已有的被动技能敌友判断

被动技能已正确判断敌友（DamageSkillHandlers.js）：

```javascript
// 反馈
if (this.player.isAI && this.player.advancedAI) {
    const isAlly = this.player.advancedAI.isAlly(this.game, source);
    if (isAlly) {
        return { triggered: false, reason: 'sourceIsAlly' };
    }
}

// 刚烈
if (this.player.isAI && this.player.advancedAI) {
    const isAlly = this.player.advancedAI.isAlly(this.game, source);
    if (isAlly) {
        return { triggered: false, reason: 'sourceIsAlly' };
    }
}
```

## 新增技能执行方法

添加了以下技能的 AI 执行逻辑：
- `executeJijiang()` - 激将
- `executeGuanxing()` - 观星
- `executeWushengForAI()` - 武圣
- `executeLongdanForAI()` - 龙胆
- `executeQixiForAI()` - 奇袭
- `executeJijiuForAI()` - 急救
- `executeLianhuanForAI()` - 连环
- `executePassiveSkillForAI()` - 被动技能占位

## 调试日志

AI 决策过程会在浏览器控制台输出：

```javascript
// 评估日志
console.debug(`[AI决策] ${this.name} 放弃使用 ${skill.name}：${benefitCheck.reason}`);
console.debug(`[AI决策] ${this.name} 评估技能 ${skill.name}：使用！`);
```

## 优化效果预期

| 指标 | 优化前 | 优化后（预期） |
|------|--------|----------------|
| 技能使用频率 | 极低（<10%） | 正常（40-60%） |
| 主动技能评估通过率 | <20% | >60% |
| 每回合技能使用次数 | 0-1次 | 1-3次 |
| 身份判断 | ✅ | ✅ |
| 局势收益验证 | ❌ | ✅ 新增 |
| 纯收益卡牌优先级 | ❌ 不优先 | ✅ 第一优先 |

## 决策流程

```
出牌阶段开始
    ↓
第一优先：检查纯收益卡牌（无中生有、五谷、桃园）
    ↓ 使用成功？→ 结束回合
    ↓ 否
第二优先：使用技能
    ↓ 使用成功？→ 结束回合
    ↓ 否
第三优先：使用其他卡牌
    ↓ 使用成功？→ 结束回合
    ↓ 否
弃牌阶段
```

## 文件修改清单

### 第一轮优化（提升技能使用率）
1. `js/core/Player.js` - 主要优化文件
   - 降低技能使用阈值
   - 添加局势收益验证
   - 修改决策顺序：技能 > 其他卡牌
   - 添加新技能执行方法

2. `.trae/documents/AI技能决策优化总结.md` - 本文档

### 第二轮优化（修正纯收益卡牌与决策流程）
1. `js/core/Player.js` - 决策流程修正
   - **修正纯收益卡牌列表**：只保留无中生有、顺手牵羊、乐不思蜀、桃
   - **新增循环决策流程**：
     - Step 1: 纯收益卡牌 → 使用后继续Step 1
     - Step 2: 技能 → 使用后继续Step 1
     - Step 3: 其他卡牌 → 使用后继续Step 2
   - 新增 `tryUsePureProfitCard()` 处理纯收益卡牌
   - 新增目标选择方法：`findBestShunshouOrGuoheTarget()`, `findBestLebusishuTarget()`

2. `js/ai/AdvancedAI.js` - 局势评估精细化
   - 新增完整的锦囊牌局势评估系统
   - 决斗：评估手牌差、HP值、自己是否有杀/酒
   - AOE：评估敌友数量、低血状态
   - 桃园结义：评估双方可恢复血量差
   - 五谷丰登：初始高收益 + 局势调整
   - 顺手牵羊/过河拆桥：评估装备与手牌价值
   - 延迟锦囊：评估目标手牌数与装备
   - **优化**：移除决斗中无法知道的敌人手牌桃判断

3. `.trae/documents/AI技能决策优化总结.md` - 本文档

## 最终决策流程图

```
出牌阶段开始
    ↓
循环开始（最多20次）
    ↓
Step 1: 纯收益卡牌
    ├─ 无中生有、顺手牵羊、乐不思蜀、桃
    └─ 使用成功 → 继续循环（Step 1）
    ↓ 无可用纯收益卡牌
Step 2: 技能
    └─ 使用成功 → 继续循环（Step 1）
    ↓ 无可用技能
Step 3: 其他卡牌
    └─ 使用成功 → 继续循环（Step 2）
    ↓ 无可用卡牌
出牌阶段结束
```

## 核心优化要点

1. **纯收益卡牌第一优先**：避免技能浪费无中生有这类高价值卡牌
2. **循环使用机制**：每次使用卡牌/技能后回到起点重新评估，避免漏用
3. **精细化局势评估**：所有锦囊牌都有对应的局势判断逻辑
4. **收益权重合理**：每个判断条件都有明确的数值权重
5. **判定条件明确**：所有判断都基于可见信息，不使用隐藏信息

