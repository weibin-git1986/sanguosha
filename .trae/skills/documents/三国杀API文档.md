# 三国杀网页版 - API文档

## 目录

1. [常量配置模块](#常量配置模块)
2. [UI渲染工具模块](#ui渲染工具模块)
3. [卡牌UI渲染器](#卡牌ui渲染器)
4. [工具函数模块](#工具函数模块)
5. [声效系统](#声效系统)
6. [事件管理器](#事件管理器) *(v5.0新增)*
7. [目标选择器](#目标选择器) *(v5.0新增)*
8. [动画管理器](#动画管理器) *(v5.0新增)*
9. [技能管理器](#技能管理器) *(v5.0新增)*
10. [卡牌效果处理器](#卡牌效果处理器) *(v5.0新增)*
11. [卡牌类](#卡牌类)
12. [牌堆类](#牌堆类)
13. [玩家类](#玩家类)
14. [选将管理器类](#选将管理器类)
15. [增强AI系统](#增强ai系统)
16. [技能决策树系统](#技能决策树系统)
17. [技能效果分类常量](#技能效果分类常量)
18. [技能数据库](#技能数据库)
19. [游戏主类](#游戏主类)
20. [数据库常量](#数据库常量)

---

## 常量配置模块

### GAME_CONSTANTS

全局游戏常量配置对象，集中管理所有可配置的参数。

```javascript
const GAME_CONSTANTS = {
    UI: { ... },
    RULES: { ... },
    COLORS: { ... },
    PHASES: { ... },
    CARD_TYPE_ICONS: { ... },
    CARD_TYPE_LABELS: { ... },
    ELEMENT_NAMES: { ... },
    FACTION_NAMES: { ... }
};
```

### UI配置 (GAME_CONSTANTS.UI)

| 常量名 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| PHASE_DISPLAY_DURATION | Number | 3000 | 阶段指示器显示时长（毫秒） |
| CARD_ANIMATION_DURATION | Number | 800 | 卡牌动画时长（毫秒） |
| DELAY_AFTER_DRAW | Number | 1500 | 摸牌后延时（毫秒） |
| DELAY_AFTER_ACTION | Number | 500 | 行动后延时（毫秒） |
| AI_THINK_DELAY | Number | 1500 | AI思考延时（毫秒） |
| AI_ACTION_DELAY | Number | 1200 | AI行动延时（毫秒） |
| JUDGE_DELAY | Number | 500 | 判定开始延时（毫秒） |
| JUDGE_FLIP_DELAY | Number | 1000 | 判定翻牌延时（毫秒） |
| JUDGE_RESULT_DELAY | Number | 1500 | 判定结果显示延时（毫秒） |

### 卡牌尺寸配置 (GAME_CONSTANTS.CARD_SIZES)

| 常量名 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| HAND_CARD | Object | {width: 65, height: 91} | 手牌尺寸 |
| DISCARD_CARD | Object | {width: 60, height: 84} | 弃牌尺寸 |
| OPPONENT_CARD_BACK | Object | {width: 20, height: 28} | 对手牌背尺寸 |
| JUDGE_CARD | Object | {width: 30, height: 40} | 判定牌尺寸 |
| YIJI_CARD | Object | {width: 70, height: 98} | 遗计牌尺寸 |
| RESPONSE_CARD | Object | {width: 90, height: 126} | 响应牌尺寸 |
| AVATAR | Object | {width: 90, height: 90} | 头像尺寸 |

### 游戏规则配置 (GAME_CONSTANTS.RULES)

| 常量名 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| DEFAULT_PLAYER_COUNT | Number | 4 | 默认玩家数量 |
| DEFAULT_INITIAL_HP | Number | 4 | 默认初始血量 |
| DEFAULT_INITIAL_CARDS | Number | 4 | 默认初始手牌数 |
| DEFAULT_MAX_HAND_CARDS | Number | 20 | 最大手牌数限制 |
| LORD_HP_BONUS | Number | 1 | 主公血量加成 |
| MIN_PLAYERS | Number | 2 | 最小玩家数 |
| MAX_PLAYERS | Number | 8 | 最大玩家数 |
| GUANXING_MAX_CARDS | Number | 5 | 观星最大牌数 |

### 颜色配置 (GAME_CONSTANTS.COLORS)

| 常量名 | 类型 | 值 | 说明 |
|--------|------|-----|------|
| RED_SUIT | String | '#e74c3c' | 红色花色颜色 |
| BLACK_SUIT | String | '#2c3e50' | 黑色花色颜色 |
| GOLD | String | '#ffd700' | 金色 |
| BROWN | String | '#8b4513' | 棕色 |
| DARK_BROWN | String | '#2c1810' | 深棕色 |

### 阶段配置 (GAME_CONSTANTS.PHASES)

```javascript
{
    START: { icon: '🌅', text: '回合开始' },
    JUDGE: { icon: '⚖️', text: '判定阶段' },
    DRAW: { icon: '🎴', text: '摸牌阶段' },
    PLAY: { icon: '⚔️', text: '出牌阶段' },
    DISCARD: { icon: '🗑️', text: '弃牌阶段' },
    END: { icon: '🌙', text: '回合结束' }
}
```

### 卡牌类型图标 (GAME_CONSTANTS.CARD_TYPE_ICONS)

| 类型 | 图标 |
|------|------|
| BASIC | '⚔️' |
| TRICK | '✨' |
| EQUIP | '🛡️' |

### 卡牌类型标签 (GAME_CONSTANTS.CARD_TYPE_LABELS)

| 类型 | 标签 |
|------|------|
| BASIC | '基' |
| TRICK | '锦' |
| EQUIP | '装' |

### 元素名称 (GAME_CONSTANTS.ELEMENT_NAMES)

| 元素 | 名称 |
|------|------|
| fire | '火焰' |
| thunder | '雷电' |
| ice | '冰霜' |

### 势力名称 (GAME_CONSTANTS.FACTION_NAMES)

| 势力 | 名称 |
|------|------|
| shu | '蜀' |
| wei | '魏' |
| wu | '吴' |
| qun | '群' |

---

## UI渲染工具模块

### UI

通用DOM操作工具类。

#### UI.createElement(tag, className, innerHTML)

创建DOM元素。

**参数:**
- `tag` (String): HTML标签名
- `className` (String, 可选): CSS类名
- `innerHTML` (String, 可选): 元素内部HTML

**返回值:**
- `HTMLElement`: 创建的DOM元素

**示例:**
```javascript
const div = UI.createElement('div', 'card', '<p>内容</p>');
```

#### UI.setStyles(element, styles)

设置元素样式。

**参数:**
- `element` (HTMLElement): 目标DOM元素
- `styles` (Object): 样式对象，键为CSS属性名

**示例:**
```javascript
UI.setStyles(div, { color: 'red', fontSize: '16px' });
```

#### UI.addEventListeners(element, events)

批量添加事件监听器。

**参数:**
- `element` (HTMLElement): 目标DOM元素
- `events` (Object): 事件对象，键为事件名，值为处理函数

**示例:**
```javascript
UI.addEventListeners(button, {
    click: () => console.log('点击'),
    mouseover: () => console.log('悬停')
});
```

#### UI.clearElement(element)

清空元素内容。

**参数:**
- `element` (HTMLElement): 目标DOM元素

#### UI.toggleVisibility(element, isVisible)

显示或隐藏元素。

**参数:**
- `element` (HTMLElement): 目标DOM元素
- `isVisible` (Boolean): 是否显示

#### UI.toggleClass(element, className, condition)

根据条件切换类名。

**参数:**
- `element` (HTMLElement): 目标DOM元素
- `className` (String): CSS类名
- `condition` (Boolean): 条件判断

---

## 卡牌UI渲染器

### CardRenderer

专门用于卡牌渲染的工具类。

#### CardRenderer.renderFront(card)

渲染卡牌正面HTML。

**参数:**
- `card` (Card): 卡牌对象

**返回值:**
- `String`: HTML字符串

**示例:**
```javascript
const html = CardRenderer.renderFront(card);
cardElement.innerHTML = html;
```

#### CardRenderer.renderBack()

渲染卡牌背面HTML。

**返回值:**
- `String`: HTML字符串

#### CardRenderer.renderHandCardElement(card, isSelected)

渲染手牌DOM元素。

**参数:**
- `card` (Card): 卡牌对象
- `isSelected` (Boolean, 可选, 默认: false): 是否选中状态

**返回值:**
- `HTMLElement`: 卡牌DOM元素

**示例:**
```javascript
const cardEl = CardRenderer.renderHandCardElement(card, true);
handArea.appendChild(cardEl);
```

---

## 工具函数模块

### Utils

通用工具函数集合。

#### Utils.randomInt(min, max)

生成指定范围内的随机整数。

**参数:**
- `min` (Number): 最小值（包含）
- `max` (Number): 最大值（包含）

**返回值:**
- `Number`: 随机整数

**示例:**
```javascript
const num = Utils.randomInt(1, 10); // 返回1-10之间的随机数
```

#### Utils.shuffle(array)

打乱数组顺序（Fisher-Yates洗牌算法）。

**参数:**
- `array` (Array): 要打乱的数组

**返回值:**
- `Array`: 打乱后的新数组

**示例:**
```javascript
const shuffled = Utils.shuffle([1, 2, 3, 4, 5]);
```

#### Utils.generateId()

生成唯一ID。

**返回值:**
- `String`: 唯一ID字符串

**示例:**
```javascript
const id = Utils.generateId();
```

#### Utils.delay(ms)

延迟指定毫秒数（Promise形式）。

**参数:**
- `ms` (Number): 延迟毫秒数

**返回值:**
- `Promise`: Promise对象

**示例:**
```javascript
await Utils.delay(1000); // 等待1秒
```

#### Utils.calculateDistance(game, from, to)

计算两个玩家之间的距离。

**参数:**
- `game` (Game): 游戏实例
- `from` (Player): 起始玩家
- `to` (Player): 目标玩家

**返回值:**
- `Number`: 距离值

**示例:**
```javascript
const distance = Utils.calculateDistance(game, player1, player2);
```

#### Utils.isInAttackRange(game, from, to)

检查目标是否在攻击范围内。

**参数:**
- `game` (Game): 游戏实例
- `from` (Player): 攻击者
- `to` (Player): 目标玩家

**返回值:**
- `Boolean`: 是否在攻击范围内

**示例:**
```javascript
if (Utils.isInAttackRange(game, player, target)) {
    // 可以攻击
}
```

---

## 声效系统

### SoundManager

音效管理类，负责播放各种游戏音效。

#### 构造函数

```javascript
const soundManager = new SoundManager();
```

#### soundManager.init()

初始化音效系统。

**示例:**
```javascript
soundManager.init();
```

#### soundManager.resume()

恢复AudioContext（解决浏览器自动播放限制）。

#### soundManager.playTone(frequency, duration, type, volume)

播放单音音效。

**参数:**
- `frequency` (Number): 频率（Hz）
- `duration` (Number): 持续时间（秒）
- `type` (String, 可选, 默认: 'sine'): 波形类型（'sine', 'square', 'sawtooth', 'triangle'）
- `volume` (Number, 可选, 默认: 0.3): 音量（0-1）

#### soundManager.playChord(frequencies, duration, type, volume)

播放和弦音效。

**参数:**
- `frequencies` (Array): 频率数组
- `duration` (Number): 持续时间
- `type` (String, 可选): 波形类型
- `volume` (Number, 可选): 音量

#### 音效方法

| 方法 | 说明 |
|------|------|
| `playCardUse()` | 卡牌使用音效 |
| `playSha()` | 【杀】音效 |
| `playShan()` | 【闪】音效 |
| `playTao()` | 【桃】音效 |
| `playTrick()` | 锦囊牌音效 |
| `playEquip()` | 装备牌音效 |
| `playDamage()` | 伤害音效 |
| `playLoseHp()` | 体力流失音效 |
| `playHeal()` | 回血音效 |
| `playDeath()` | 死亡音效 |
| `playSkill()` | 技能发动音效 |
| `playVictory()` | 胜利音效 |
| `playDefeat()` | 失败音效 |
| `playSelect()` | 选择音效 |
| `playConfirm()` | 确认音效 |
| `playCancel()` | 取消音效 |

---

## 事件管理器

### EventManager

统一的事件管理类，负责游戏内所有事件的触发和监听。**(v5.0新增)**

#### 构造函数

```javascript
const eventManager = new EventManager();
```

#### 实例属性

| 属性 | 类型 | 说明 |
|------|------|------|
| `listeners` | Map | 事件监听器映射表 |
| `onceListeners` | Map | 单次监听器映射表 |

#### eventManager.on(event, callback, priority)

注册事件监听器。

**参数:**
- `event` (String): 事件名称
- `callback` (Function): 回调函数
- `priority` (Number, 可选, 默认: 0): 优先级（数值越大优先级越高）

**返回值:**
- `Function`: 取消监听的函数

**示例:**
```javascript
const unsubscribe = eventManager.on('damage:before', (data) => {
    console.log(`${data.target.name} 即将受到 ${data.amount} 点伤害`);
});

// 取消监听
unsubscribe();
```

#### eventManager.off(event, callback)

移除事件监听器。

**参数:**
- `event` (String): 事件名称
- `callback` (Function): 要移除的回调函数

#### eventManager.emit(event, data)

触发事件。

**参数:**
- `event` (String): 事件名称
- `data` (Object, 可选): 事件数据

**返回值:**
- `Promise<Array>`: 所有监听器返回值的数组

**示例:**
```javascript
const results = await eventManager.emit('damage:on', {
    target: player,
    source: attacker,
    amount: 1
});
```

#### eventManager.once(event, callback)

注册单次事件监听器（触发后自动移除）。

**参数:**
- `event` (String): 事件名称
- `callback` (Function): 回调函数

#### eventManager.clear(event)

清除事件监听器。

**参数:**
- `event` (String, 可选): 事件名称（不传则清除所有）

---

### EVENT_TYPES

事件类型常量枚举。

```javascript
const EVENT_TYPES = {
    DAMAGE_BEFORE: 'damage:before',     // 伤害前
    DAMAGE_ON: 'damage:on',             // 伤害时
    DAMAGE_AFTER: 'damage:after',       // 伤害后
    HEAL_BEFORE: 'heal:before',         // 治疗前
    HEAL_ON: 'heal:on',                 // 治疗时
    HEAL_AFTER: 'heal:after',           // 治疗后
    CARD_USE: 'card:use',               // 卡牌使用
    CARD_DISCARD: 'card:discard',       // 卡牌弃置
    CARD_DRAW: 'card:draw',             // 卡牌摸取
    SKILL_TRIGGER: 'skill:trigger',     // 技能触发
    SKILL_COMPLETE: 'skill:complete',   // 技能完成
    TURN_START: 'turn:start',           // 回合开始
    TURN_END: 'turn:end',               // 回合结束
    PHASE_CHANGE: 'phase:change',       // 阶段变化
    PLAYER_DIE: 'player:die',           // 玩家死亡
    PLAYER_DYING: 'player:dying',       // 玩家濒死
    JUDGE_BEFORE: 'judge:before',       // 判定前
    JUDGE_AFTER: 'judge:after',         // 判定后
    EQUIP_CHANGE: 'equip:change',       // 装备变化
    HAND_CHANGE: 'hand:change'          // 手牌变化
};
```

---

## 目标选择器

### TargetSelector

统一的目标选择逻辑管理类。**(v5.0新增)**

#### 构造函数

```javascript
const targetSelector = new TargetSelector(game);
```

**参数:**
- `game` (Game): 游戏实例

#### targetSelector.getValidTargets(player, card)

获取卡牌的有效目标列表。

**参数:**
- `player` (Player): 使用卡牌的玩家
- `card` (Card): 卡牌对象

**返回值:**
- `Array<Player>`: 有效目标玩家数组

**示例:**
```javascript
const targets = targetSelector.getValidTargets(player, shaCard);
```

#### targetSelector.filterEnemies(players, player)

筛选敌人列表。

**参数:**
- `players` (Array): 玩家列表
- `player` (Player): 当前玩家

**返回值:**
- `Array<Player>`: 敌人玩家数组

#### targetSelector.filterAllies(players, player)

筛选友方列表。

**参数:**
- `players` (Array): 玩家列表
- `player` (Player): 当前玩家

**返回值:**
- `Array<Player>`: 友方玩家数组

#### targetSelector.filterEnemiesInRange(players, player)

筛选攻击范围内的敌人。

**参数:**
- `players` (Array): 玩家列表
- `player` (Player): 当前玩家

**返回值:**
- `Array<Player>`: 范围内的敌人玩家数组

#### targetSelector.filterByDistance(targets, player, range)

按距离筛选目标。

**参数:**
- `targets` (Array): 目标列表
- `player` (Player): 当前玩家
- `range` (Number): 距离限制

**返回值:**
- `Array<Player>`: 符合距离条件的目标数组

#### targetSelector.filterByCondition(targets, condition)

按条件筛选目标。

**参数:**
- `targets` (Array): 目标列表
- `condition` (Function): 筛选条件函数

**返回值:**
- `Array<Player>`: 符合条件的目标数组

#### targetSelector.selectTarget(player, validTargets, options)

选择目标（支持AI和人类玩家）。

**参数:**
- `player` (Player): 当前玩家
- `validTargets` (Array): 有效目标列表
- `options` (Object, 可选): 选项
  - `autoSelect` (Boolean): 是否自动选择单一目标
  - `preferLowHp` (Boolean): 是否优先低血量
  - `preferHighThreat` (Boolean): 是否优先高威胁
  - `tipMessage` (String): 提示消息

**返回值:**
- `Promise<Player|null>`: 选中的目标

---

## 动画管理器

### AnimationManager

统一的动画效果管理类。**(v5.0新增)**

#### 构造函数

```javascript
const animationManager = new AnimationManager(game);
```

**参数:**
- `game` (Game): 游戏实例

#### 实例属性

| 属性 | 类型 | 说明 |
|------|------|------|
| `animationQueue` | Array | 动画队列 |
| `isPlaying` | Boolean | 是否正在播放动画 |

#### animationManager.playAnimation(type, data)

播放动画（队列方式）。

**参数:**
- `type` (String): 动画类型
- `data` (Object): 动画数据

**返回值:**
- `Promise`: 动画完成Promise

**支持的动画类型:**
- `cardFly` - 卡牌飞行
- `damage` - 伤害效果
- `heal` - 治疗效果
- `skill` - 技能效果
- `pindian` - 拼点动画
- `chainBind` - 连环绑定
- `chainUnbind` - 连环解除

#### animationManager.cardFly(card, from, to, duration)

播放卡牌飞行动画。

**参数:**
- `card` (Card): 卡牌对象
- `from` (HTMLElement): 起始元素
- `to` (HTMLElement): 目标元素
- `duration` (Number, 可选, 默认: 800): 动画时长（毫秒）

**返回值:**
- `Promise`

#### animationManager.damageEffect(player, amount)

播放伤害动画。

**参数:**
- `player` (Player): 受伤玩家
- `amount` (Number): 伤害值

**返回值:**
- `Promise`

#### animationManager.healEffect(player, amount)

播放治疗动画。

**参数:**
- `player` (Player): 治疗玩家
- `amount` (Number): 治疗值

**返回值:**
- `Promise`

#### animationManager.skillEffect(player, skillName)

播放技能发动特效。

**参数:**
- `player` (Player): 发动技能的玩家
- `skillName` (String): 技能名称

**返回值:**
- `Promise`

#### animationManager.pindianAnimation(initiator, target, result)

播放拼点动画。

**参数:**
- `initiator` (Player): 发起者
- `target` (Player): 目标
- `result` (Object): 拼点结果

**返回值:**
- `Promise`

---

## 技能管理器

### SkillManager

统一的技能管理类，负责技能注册和触发。**(v5.0新增)**

#### 构造函数

```javascript
const skillManager = new SkillManager(game);
```

**参数:**
- `game` (Game): 游戏实例

#### 实例属性

| 属性 | 类型 | 说明 |
|------|------|------|
| `game` | Game | 游戏实例引用 |
| `skillHandlers` | Map | 技能处理器映射表 |

#### skillManager.registerHandler(skillId, handler)

注册技能处理器。

**参数:**
- `skillId` (String): 技能ID
- `handler` (Function): 处理函数

**示例:**
```javascript
skillManager.registerHandler('rende', async (player, skill, context) => {
    // 仁德技能处理逻辑
    return { success: true };
});
```

#### skillManager.getHandler(skillId)

获取技能处理器。

**参数:**
- `skillId` (String): 技能ID

**返回值:**
- `Function|undefined`: 处理函数

#### skillManager.canTriggerSkill(player, skill, timing, context)

检查技能是否可以触发。

**参数:**
- `player` (Player): 玩家对象
- `skill` (Object): 技能对象
- `timing` (String): 触发时机
- `context` (Object, 可选): 上下文

**返回值:**
- `Boolean`: 是否可以触发

#### skillManager.triggerSkill(player, skill, context)

触发技能。

**参数:**
- `player` (Player): 玩家对象
- `skill` (Object): 技能对象
- `context` (Object, 可选): 上下文

**返回值:**
- `Promise<Object|null>`: 技能执行结果

#### skillManager.getSkillTargets(player, skill, context)

获取技能的有效目标。

**参数:**
- `player` (Player): 玩家对象
- `skill` (Object): 技能对象
- `context` (Object, 可选): 上下文

**返回值:**
- `Array<Player>`: 有效目标列表

#### skillManager.getSkillId(skillName)

将技能名称转换为技能ID。

**参数:**
- `skillName` (String): 技能名称（如'仁德'）

**返回值:**
- `String`: 技能ID（如'rende'）

#### skillManager.isAlly(player, other)

判断是否为友方。

**参数:**
- `player` (Player): 当前玩家
- `other` (Player): 其他玩家

**返回值:**
- `Boolean`

#### skillManager.isEnemy(player, other)

判断是否为敌方。

**参数:**
- `player` (Player): 当前玩家
- `other` (Player): 其他玩家

**返回值:**
- `Boolean`

---

## 卡牌效果处理器

### CardEffectHandler

统一的卡牌效果处理类。**(v5.0新增)**

#### 构造函数

```javascript
const cardEffectHandler = new CardEffectHandler(game);
```

**参数:**
- `game` (Game): 游戏实例

#### 实例属性

| 属性 | 类型 | 说明 |
|------|------|------|
| `game` | Game | 游戏实例引用 |
| `handlers` | Map | 卡牌处理器映射表 |

#### cardEffectHandler.registerHandler(cardKey, handler)

注册卡牌处理器。

**参数:**
- `cardKey` (String): 卡牌键名
- `handler` (Function): 处理函数

**示例:**
```javascript
cardEffectHandler.registerHandler('sha', async (card, player, target) => {
    // 杀的处理逻辑
    return { success: true };
});
```

#### cardEffectHandler.getHandler(cardKey)

获取卡牌处理器。

**参数:**
- `cardKey` (String): 卡牌键名

**返回值:**
- `Function|undefined`: 处理函数

#### cardEffectHandler.executeCard(card, player, target)

执行卡牌效果。

**参数:**
- `card` (Card): 卡牌对象
- `player` (Player): 使用者
- `target` (Player, 可选): 目标

**返回值:**
- `Promise<Object>`: 执行结果

**说明:**
此方法会自动触发 `card:use` 事件。

#### cardEffectHandler.handleBasicCard(card, player, target)

处理基本牌。

**参数:**
- `card` (Card): 卡牌对象
- `player` (Player): 使用者
- `target` (Player, 可选): 目标

**返回值:**
- `Promise<Object>`: 执行结果

#### cardEffectHandler.handleTrickCard(card, player, target)

处理锦囊牌。

**参数:**
- `card` (Card): 卡牌对象
- `player` (Player): 使用者
- `target` (Player, 可选): 目标

**返回值:**
- `Promise<Object>`: 执行结果

#### cardEffectHandler.handleEquip(card, player)

处理装备牌。

**参数:**
- `card` (Card): 卡牌对象
- `player` (Player): 使用者

**返回值:**
- `Promise<Object>`: 执行结果

---

### 内置卡牌处理器

CardEffectHandler 内置以下卡牌处理器：

| 卡牌键名 | 说明 |
|----------|------|
| `sha` | 杀 |
| `shan` | 闪 |
| `tao` | 桃 |
| `jiu` | 酒 |
| `huosha` | 火杀 |
| `leisha` | 雷杀 |
| `wuzhong` | 无中生有 |
| `guohe` | 过河拆桥 |
| `shunshou` | 顺手牵羊 |
| `juedou` | 决斗 |
| `nanman` | 南蛮入侵 |
| `wanjian` | 万箭齐发 |
| `taoyuan` | 桃园结义 |
| `wuxie` | 无懈可击 |
| `lebusishu` | 乐不思蜀 |
| `bingliang` | 兵粮寸断 |
| `shandian` | 闪电 |
| `huogong` | 火攻 |
| `tiesuo` | 铁索连环 |

---

## 卡牌类

### Card

卡牌对象类。

#### 构造函数

```javascript
const card = new Card(key, suit, rank);
```

**参数:**
- `key` (String): 卡牌键名（如'sha', 'tao'）
- `suit` (Object): 花色对象（来自SUITS）
- `rank` (String): 点数（'A', '2'-'10', 'J', 'Q', 'K'）

#### 实例属性

| 属性 | 类型 | 说明 |
|------|------|------|
| `id` | String | 唯一ID |
| `key` | String | 卡牌键名 |
| `name` | String | 卡牌名称 |
| `type` | String | 卡牌类型（'basic', 'equip', 'trick'） |
| `subtype` | String | 装备子类型（'weapon', 'armor', 'horse'） |
| `horseType` | String | 马匹类型（'minus', 'plus'） |
| `suit` | Object | 花色对象 |
| `rank` | String | 点数 |
| `data` | Object | 卡牌完整数据（来自CARD_DATABASE） |
| `owner` | Player | 卡牌拥有者 |

#### card.getFullName()

获取卡牌完整名称（含花色和点数）。

**返回值:**
- `String`: 完整名称

**示例:**
```javascript
console.log(card.getFullName()); // "♠A 杀"
```

#### card.isRed()

检查卡牌是否为红色花色。

**返回值:**
- `Boolean`

#### card.isBlack()

检查卡牌是否为黑色花色。

**返回值:**
- `Boolean`

---

## 牌堆类

### Deck

牌堆管理类。

#### 构造函数

```javascript
const deck = new Deck();
```

#### 实例属性

| 属性 | 类型 | 说明 |
|------|------|------|
| `cards` | Array | 牌堆卡牌数组 |
| `discardPile` | Array | 弃牌堆数组 |

#### deck.init()

初始化牌堆，创建所有卡牌并洗牌。

#### deck.draw(count)

从牌堆抽牌。

**参数:**
- `count` (Number, 可选, 默认: 1): 抽牌数量

**返回值:**
- `Array`: 抽到的卡牌数组

**示例:**
```javascript
const cards = deck.draw(2); // 抽2张牌
```

#### deck.discard(cards, source, reason)

弃牌到弃牌堆。

**参数:**
- `cards` (Card|Array): 要弃置的卡牌或卡牌数组
- `source` (Object, 可选): 弃牌来源信息
- `reason` (String, 可选, 默认: 'discard'): 弃牌原因（'discard', 'use', 'judge'）

**返回值:**
- `Promise`

**示例:**
```javascript
await deck.discard(card, { type: 'player', player: player }, 'discard');
```

#### deck.getCount()

获取牌堆剩余卡牌数。

**返回值:**
- `Number`

#### deck.getDiscardCount()

获取弃牌堆卡牌数。

**返回值:**
- `Number`

---

## 玩家类

### Player

玩家对象类。

#### 构造函数

```javascript
const player = new Player(id, heroKey, isAI);
```

**参数:**
- `id` (Number): 玩家ID
- `heroKey` (String): 武将键名
- `isAI` (Boolean, 可选, 默认: true): 是否为AI玩家

#### 实例属性

| 属性 | 类型 | 说明 |
|------|------|------|
| `id` | Number | 玩家ID |
| `hero` | Object | 武将数据 |
| `name` | String | 武将名称 |
| `faction` | String | 势力（'shu', 'wei', 'wu', 'qun'） |
| `maxHp` | Number | 最大血量 |
| `hp` | Number | 当前血量 |
| `hand` | Array | 手牌数组 |
| `equips` | Object | 装备对象（weapon, armor, horseMinus, horsePlus） |
| `judging` | Array | 判定区卡牌 |
| `skills` | Array | 技能数组 |
| `isAI` | Boolean | 是否为AI |
| `isDead` | Boolean | 是否死亡 |
| `shaCount` | Number | 本回合使用【杀】次数 |
| `role` | String | 身份（'lord', 'loyalist', 'rebel', 'traitor'） |
| `team` | String | 队伍（'blue', 'red'） |
| `flipped` | Boolean | 是否翻面 |
| `jiuActive` | Boolean | 酒是否激活 |
| `luoyiActive` | Boolean | 许褚裸衣状态 |

#### player.draw(deck, count)

从牌堆抽牌。

**参数:**
- `deck` (Deck): 牌堆对象
- `count` (Number): 抽牌数量

**返回值:**
- `Array`: 抽到的卡牌

#### player.loseHand(cards)

失去手牌。

**参数:**
- `cards` (Card|Array): 要失去的卡牌

**返回值:**
- `Array`: 失去的卡牌

#### player.loseHandAndTrigger(cards, game)

失去手牌并触发相关技能（如连营）。

**参数:**
- `cards` (Card|Array): 要失去的卡牌
- `game` (Game): 游戏实例

**返回值:**
- `Promise<Array>`: 失去的卡牌

**说明:**
此方法在失去手牌后会检查是否触发连营技能。如果玩家有连营技能且失去最后一张手牌，会询问是否摸一张牌。

**示例:**
```javascript
await player.loseHandAndTrigger(card, game);
```

#### player.checkAndTriggerLianying(game)

检查并触发连营技能。

**参数:**
- `game` (Game): 游戏实例

**返回值:**
- `Promise<void>`

#### player.gainCards(cards)

获得卡牌。

**参数:**
- `cards` (Card|Array): 要获得的卡牌

#### player.equip(card)

装备卡牌。

**参数:**
- `card` (Card): 装备卡牌

#### player.flip()

翻面/翻回武将牌。

#### player.takeDamage(amount, source, card, element)

受到伤害。伤害结算分为三个阶段：受伤前、受伤时、受伤后。

**参数:**
- `amount` (Number): 伤害值
- `source` (Player, 可选): 伤害来源
- `card` (Card, 可选): 造成伤害的卡牌
- `element` (String, 可选): 伤害属性

**返回值:**
- `Promise<Number>`: 实际受到的伤害

**伤害结算流程:**
1. **受伤前阶段**：调用 `onBeforeDamage`，可转移或取消伤害
2. **受伤时阶段**：扣除体力值，若体力≤0进入濒死结算
3. **受伤后阶段**：调用 `onAfterDamage`，触发受伤后技能

**重要规则:**
- 体力值可以为负数
- 体力值≤0时进入濒死状态
- 濒死状态下只有回复至体力值>0才能脱离

**示例:**
```javascript
const damage = await player.takeDamage(1, attacker, shaCard);
```

#### player.loseHp(amount)

失去体力（体力流失）。与伤害不同，不触发伤害相关技能。

**参数:**
- `amount` (Number): 失去体力值

**返回值:**
- `Promise<Number>`: 实际失去的体力

**说明:**
- 失去体力不会触发"受到伤害后"的技能（如反馈、奸雄、遗计等）
- 失去体力仍然会触发濒死结算
- 失去体力没有伤害来源

#### player.onBeforeDamage(amount, source, card, damageType)

受伤前阶段处理。可被子类或技能重写以实现伤害转移。

**参数:**
- `amount` (Number): 伤害值
- `source` (Player): 伤害来源
- `card` (Card): 造成伤害的卡牌
- `damageType` (String): 伤害类型

**返回值:**
- `Promise<Object>`: 返回对象包含 `cancelled`（是否取消）和 `transferredTo`（转移目标）

**说明:**
- 返回 `{ cancelled: true }` 可取消伤害
- 返回 `{ transferredTo: targetPlayer }` 可将伤害转移给其他角色

#### player.onAfterDamage(amount, source, card, damageType)

受伤后阶段处理。触发受伤后技能（反馈、刚烈、遗计、奸雄等）。

**参数:**
- `amount` (Number): 实际伤害值
- `source` (Player): 伤害来源
- `card` (Card): 造成伤害的卡牌
- `damageType` (String): 伤害类型

**返回值:**
- `Promise<void>`

**说明:**
此方法在伤害结算完成后调用，此时角色已确定存活。

#### player.onAfterJudge(judgeCard, judgePlayer)

判定后处理。触发天妒、颂威等技能。

**参数:**
- `judgeCard` (Card): 判定牌
- `judgePlayer` (Player): 进行判定的玩家

**返回值:**
- `Promise<void>`

#### player.onAfterUseShan(shanPlayer, shanCard)

使用闪后处理。触发雷击技能。

**参数:**
- `shanPlayer` (Player): 使用闪的玩家
- `shanCard` (Card): 闪卡牌

**返回值:**
- `Promise<void>`

#### player.handleYiji(damageAmount)

处理遗计技能。

**参数:**
- `damageAmount` (Number): 伤害值

**返回值:**
- `Promise<void>`

#### player.heal(amount, sourcePlayer)

回复血量。回复流程分为三个时点。

**参数:**
- `amount` (Number): 回复值
- `sourcePlayer` (Player, 可选): 来源玩家

**返回值:**
- `Promise<Number>`: 实际回复值

**回复流程:**
1. **beforeHeal时点**：可修改回复量
2. **onHeal时点**：实际回复生效
3. **afterHeal时点**：触发回复后技能

**说明:**
- 回复后体力值不能超过体力上限
- 在濒死状态下，只有体力值>0才能脱离濒死

#### player.dying(killer)

进入濒死状态。

**参数:**
- `killer` (Player, 可选): 击杀者

**返回值:**
- `Promise`

**濒死规则:**
- 体力值可以为负数
- 只有体力值>0才能脱离濒死状态
- 按顺序询问每个玩家是否使用桃/酒

#### player.die(killer)

死亡。

**参数:**
- `killer` (Player, 可选): 击杀者

#### player.findCard(name)

查找手牌中的指定卡牌。

**参数:**
- `name` (String): 卡牌键名

**返回值:**
- `Card|undefined`: 找到的卡牌

#### player.findCards(filter)

查找手牌中符合条件的卡牌。

**参数:**
- `filter` (Function): 过滤函数

**返回值:**
- `Array`: 符合条件的卡牌数组

#### player.resetTurnLimits()

重置回合限制。

#### player.getAttackRange()

获取攻击范围。

**返回值:**
- `Number`: 攻击范围

#### player.canUseSha()

检查是否可以使用【杀】。

**返回值:**
- `Boolean`

#### player.aiThink()

AI思考并行动。

**返回值:**
- `Promise`

#### player.useCard(card, target)

使用卡牌。

**参数:**
- `card` (Card): 要使用的卡牌
- `target` (Player, 可选): 目标玩家

**返回值:**
- `Promise`

#### player.initAdvancedAI()

初始化增强AI系统。

---

## 选将管理器类

### HeroSelectManager

武将选择管理器类。

#### 构造函数

```javascript
const heroSelectManager = new HeroSelectManager();
```

#### 实例属性

| 属性 | 类型 | 说明 |
|------|------|------|
| `currentFilter` | String | 当前筛选的势力 |
| `selectedHeroKey` | String | 选中的武将键名 |
| `heroDatabase` | Object | 武将数据库 |

#### heroSelectManager.init()

初始化选将界面。

#### heroSelectManager.filterByFaction(faction)

按势力筛选武将。

**参数:**
- `faction` (String): 势力（'all', 'shu', 'wei', 'wu', 'qun'）

#### heroSelectManager.selectHero(heroKey, cardElement)

选择武将。

**参数:**
- `heroKey` (String): 武将键名
- `cardElement` (HTMLElement, 可选): 武将卡片元素

#### heroSelectManager.randomHero()

随机选择武将。

#### heroSelectManager.reset()

重置选将状态。

#### heroSelectManager.getFilteredHeroes()

获取筛选后的武将列表。

**返回值:**
- `Array`: 武将数组，格式为[key, hero]

#### heroSelectManager.renderHeroGrid()

渲染武将网格。

#### heroSelectManager.createHeroCard(heroKey, hero)

创建武将卡片元素。

**参数:**
- `heroKey` (String): 武将键名
- `hero` (Object): 武将数据

**返回值:**
- `HTMLElement`: 武将卡片元素

#### heroSelectManager.updateSelectedPreview()

更新已选择预览。

#### heroSelectManager.updateStartButton()

更新开始按钮状态。

#### heroSelectManager.updateHeroCount()

更新武将数量显示。

#### heroSelectManager.updateFilterButtons()

更新筛选按钮状态。

---

## 增强AI系统

### AdvancedAI

身份模式专用的增强AI策略类，实现了完整的身份识别与决策系统。

#### 构造函数

```javascript
const advancedAI = new AdvancedAI(player);
```

**参数:**
- `player` (Player): 关联的玩家对象

#### 实例属性

| 属性 | 类型 | 说明 |
|------|------|------|
| `player` | Player | 关联的玩家对象 |
| `threatMatrix` | Map | 威胁矩阵，键为玩家ID，值为威胁分数 |
| `identityMemory` | Map | 身份记忆，记录其他玩家的行为 |

---

### 身份关系判断方法

#### advancedAI.isLord(game, otherPlayer)
判断其他玩家是否为主公。

**参数:**
- `game` (Game): 游戏实例
- `otherPlayer` (Player): 目标玩家

**返回值:**
- `Boolean`

#### advancedAI.isLoyalist(game, otherPlayer)
判断其他玩家是否为忠臣。

#### advancedAI.isRebel(game, otherPlayer)
判断其他玩家是否为反贼。

#### advancedAI.isTraitor(game, otherPlayer)
判断其他玩家是否为内奸。

#### advancedAI.getLord(game)
获取主公玩家。

**返回值:**
- `Player|undefined`

---

### 局势评估方法

#### advancedAI.evaluateSituation(game)
评估当前游戏局势，返回完整的局势分析结果。

**参数:**
- `game` (Game): 游戏实例

**返回值:**
- `Object`: 局势评估对象
  - `biggestThreat` (Player): 最大威胁目标
  - `weakestTarget` (Player): 最脆弱目标
  - `lord` (Player): 主公
  - `alivePlayers` (Array): 存活玩家列表
  - `gamePhase` (String): 游戏阶段 ('early'|'mid'|'late')
  - `shouldBeAggressive` (Boolean): 是否应该激进
  - `shouldBeDefensive` (Boolean): 是否应该保守

#### advancedAI.getGamePhase(aliveCount)
根据存活玩家数量判断游戏阶段。

**参数:**
- `aliveCount` (Number): 存活玩家数

**返回值:**
- `String`: 'early'|'mid'|'late'

#### advancedAI.calculateThreat(game, otherPlayer)
计算某个玩家的威胁分数。

**参数:**
- `game` (Game): 游戏实例
- `otherPlayer` (Player): 目标玩家

**返回值:**
- `Number`: 威胁分数

---

### 目标选择方法

#### advancedAI.getBiggestThreat(players, forShaOrJuedou)
获取最大威胁目标。

**参数:**
- `players` (Array): 玩家列表
- `forShaOrJuedou` (Boolean, 可选): 是否用于杀或决斗（检查空城）

**返回值:**
- `Player|null`

#### advancedAI.getWeakestTarget(players, forShaOrJuedou)
获取最脆弱目标（血量最低）。

**参数:**
- `players` (Array): 玩家列表
- `forShaOrJuedou` (Boolean, 可选): 是否用于杀或决斗

**返回值:**
- `Player|null`

#### advancedAI.selectBestTarget(game, card, evaluation)
根据身份选择最佳目标（身份感知）。

**参数:**
- `game` (Game): 游戏实例
- `card` (Card): 要使用的卡牌
- `evaluation` (Object): 局势评估结果

**返回值:**
- `Player|null`

#### advancedAI.selectLoyalistTarget(game, card, effectCategory, alivePlayers, evaluation)
忠臣目标选择策略。

#### advancedAI.selectRebelTarget(game, card, effectCategory, alivePlayers, evaluation)
反贼目标选择策略。

#### advancedAI.selectTraitorTarget(game, card, effectCategory, alivePlayers, evaluation)
内奸目标选择策略（分阶段）。

#### advancedAI.selectLordTarget(game, card, effectCategory, alivePlayers, evaluation)
主公目标选择策略。

#### advancedAI.select2v2Target(game, card, effectCategory, evaluation)
2v2模式目标选择策略。

**参数:**
- `game` (Game): 游戏实例
- `card` (Card): 要使用的卡牌
- `effectCategory` (String): 卡牌效果分类
- `evaluation` (Object): 局势评估结果

**返回值:**
- `Player|null`

**策略说明:**
- 攻击牌（伤害/控制/延时锦囊）：优先攻击血量最低的敌方
- 治疗牌：优先治疗血量≤2的队友，其次治疗自己
- 其他情况：选择血量最低的敌方

---

### AOE风险评估方法

#### advancedAI.evaluateAOERiskReward(game, card)
评估AOE类卡牌的风险收益比。

**参数:**
- `game` (Game): 游戏实例
- `card` (Card): AOE卡牌

**返回值:**
- `Object`: 评估结果
  - `reward` (Number): 预期收益
  - `risk` (Number): 预期风险
  - `netValue` (Number): 净价值
  - `shouldUse` (Boolean): 是否应该使用

---

### 卡牌价值评估方法

#### advancedAI.evaluateCardValue(card, game, evaluation)
评估卡牌价值（含身份逻辑）。

**公式:**
```
卡牌价值 = 基础价值 × 局势系数 × 身份系数 × 技能系数
```

**参数:**
- `card` (Card): 要评估的卡牌
- `game` (Game): 游戏实例
- `evaluation` (Object): 局势评估结果

**返回值:**
- `Number`: 卡牌价值分数

#### advancedAI.evaluateLoyalistCardMultiplier(card, game, evaluation)
忠臣身份卡牌系数评估。

**优化策略（v3.5）：**
- 主公危险时：治疗牌×2.5，防御牌×2.0，攻击牌×2.0
- 已识别敌人时：攻击牌×1.8，控制牌×1.7
- 未识别敌人时：攻击牌×1.5，控制牌×1.4
- AOE牌：根据风险收益评估，最高×1.6，净收益≥-10时×1.0
- 武器牌×1.6，减一马×1.5，摸牌×1.3
- 默认系数×1.1

#### advancedAI.calculateThreatToLord(player, lord, game)
计算玩家对主公的威胁分数。

**参数:**
- `player` (Player): 目标玩家
- `lord` (Player): 主公玩家
- `game` (Game): 游戏实例

**返回值:**
- `Number`: 威胁分数

**评估因素：**
- 距离在攻击范围内：+20
- 装备武器：+15
- 手牌数量：每张+3
- 攻击型技能：+10
- 受伤程度：每点+2

#### advancedAI.evaluateRebelCardMultiplier(card, game, evaluation)
反贼身份卡牌系数评估。

#### advancedAI.evaluateTraitorCardMultiplier(card, game, evaluation)
内奸身份卡牌系数评估（分阶段策略）。

#### advancedAI.selectEquipTarget(target, cardKey)
选择装备目标（按优先级）。

**参数:**
- `target` (Player): 目标玩家
- `cardKey` (String): 卡牌键名

**返回值:**
- `Object|null`: 目标信息 `{ type, slot, card, priority }`

**装备优先级：**
| 优先级 | 装备类型 | 分数 |
|--------|---------|------|
| 1 | 武器 | 100 |
| 2 | 防具 | 90 |
| 3 | +1马 | 70 |
| 4 | -1马 | 60 |
| 5 | 手牌 | 50 |

#### advancedAI.selectTargetForGuoheShunshou(game, card, evaluation)
顺手牵羊/过河拆桥专用目标选择。

**参数:**
- `game` (Game): 游戏实例
- `card` (Card): 卡牌对象
- `evaluation` (Object): 局势评估

**返回值:**
- `Player|null`: 最佳目标

**选择策略：**
1. 优先选择有装备的敌人
2. 按装备优先级（武器>防具>马）排序
3. 对不明身份玩家使用身份概率加权

---

## 身份概率推断系统

### IdentityInference

身份概率推断类，用于AI推断其他玩家的身份概率。

#### 构造函数

```javascript
const identityInference = new IdentityInference();
```

#### 实例方法

##### identityInference.initProbabilities(players, myRole, gameMode)

初始化所有玩家的身份概率。

**参数:**
- `players` (Array): 玩家列表
- `myRole` (String): AI自身身份
- `gameMode` (String): 游戏模式

**初始概率分配：**
- 主公：lord=1.0, 其他=0
- 其他玩家：根据身份配置比例分配

##### identityInference.updateProbability(player, action, target, game, myRole)

根据行为更新身份概率。

**参数:**
- `player` (Player): 行为玩家
- `action` (String): 行为类型（attack/heal/save等）
- `target` (Player): 目标玩家
- `game` (Game): 游戏实例
- `myRole` (String): AI自身身份

**行为规则：**
| 行为 | 忠臣概率变化 | 反贼概率变化 |
|------|-------------|-------------|
| 攻击主公 | -0.15 | +0.25 |
| 救主公 | +0.25 | -0.20 |
| 攻击反贼 | +0.15 | -0.20 |
| 攻击忠臣 | -0.20 | +0.25 |
| 给主公牌 | +0.15 | -0.10 |

##### identityInference.getEnemyProbability(playerId, myRole)

获取玩家是敌人的概率。

**返回值:**
- `Number`: 敌人概率 (0-1)

##### identityInference.getAllyProbability(playerId, myRole)

获取玩家是友方的概率。

**返回值:**
- `Number`: 友方概率 (0-1)

##### identityInference.getMostLikelyRole(playerId)

获取最可能的身份。

**返回值:**
- `Object`: `{ role, probability }`

---

#### advancedAI.evaluateLordCardMultiplier(card, game, evaluation)
主公身份卡牌系数评估。

#### advancedAI.evaluateSituationMultiplier(card, game, evaluation)
局势系数评估。

---

### 行动选择方法

#### advancedAI.selectBestAction(game, evaluation)
选择最佳行动。

**参数:**
- `game` (Game): 游戏实例
- `evaluation` (Object): 局势评估结果

**返回值:**
- `Object`: 最佳行动 `{ card, value }`

---

### 动态卡牌价值阈值

#### player.getCardValueThreshold()

根据身份动态获取卡牌使用价值阈值。

**返回值:**
- `Number`: 卡牌价值阈值

**身份策略（v3.5优化后）:**
| 身份 | 基础阈值 | 特殊条件 | 调整后阈值 |
|------|---------|---------|-----------|
| 忠臣 | **5** | 主公危险 | **3** |
| 忠臣 | **5** | 已识别敌人 | **3** |
| 反贼 | **5** | 可攻击主公 | **3** |
| 主公 | **8** | 自身危险 | **10** |
| 内奸 | **15** | 后期(≤3人) | **5** |

**说明：**
- 阈值越低，AI越容易使用卡牌
- 忠臣和反贼阈值较低（5/3），鼓励主动进攻
- 内奸前期阈值高（15），保持低调
- 主公危险时阈值提高，优先保留防御牌

---

### 身份判断方法

#### advancedAI.isAlly(game, otherPlayer)
判断是否为盟友。

**参数:**
- `game` (Game): 游戏实例
- `otherPlayer` (Player): 其他玩家

**返回值:**
- `Boolean`

#### advancedAI.isIdentityAlly(game, otherPlayer)
身份模式盟友判断。

**参数:**
- `game` (Game): 游戏实例
- `otherPlayer` (Player): 其他玩家

**返回值:**
- `Boolean`

---

### 身份决策策略

| 身份 | 核心优先级 | 关键策略 |
|------|-----------|---------|
| **忠臣** | 保护主公 > 消灭反贼 > 消灭内奸 | 主公危险时优先保护，主公安全时主动攻击 |
| **反贼** | 攻击主公 > 消灭忠臣 > 平衡内奸 | 锁定主公，优先使用高伤害牌 |
| **内奸** | 初期低调 → 中期平衡 → 后期收割 | 初期保持低调，中期平衡势力，后期收割 |
| **主公** | 生存优先 > 识别忠臣 > 消灭反贼 | 合理使用防御，优先攻击明确反贼 |

---

## 技能决策树系统

### SkillDecisionTree

技能决策树类，实现五级决策树结构，用于AI技能使用决策。

#### 构造函数

```javascript
const skillDecisionTree = new SkillDecisionTree(player);
```

**参数:**
- `player` (Player): 关联的玩家对象

#### 实例属性

| 属性 | 类型 | 说明 |
|------|------|------|
| `player` | Player | 关联的玩家对象 |

---

### 决策方法

#### skillDecisionTree.makeDecision(context)

执行完整的技能决策流程。

**参数:**
- `context` (Object): 决策上下文对象

**返回值:**
- `Object|null`: 决策结果
  - `skill` (Object): 选中的技能
  - `target` (Player): 目标玩家
  - `evaluation` (Object): 评估结果

#### skillDecisionTree.determineGamePhase(context)

一级节点：判断当前游戏阶段。

**返回值:**
- `Object`: 阶段信息
  - `phase` (String): 'turn' 或 'outOfTurn'
  - `subPhase` (String): 子阶段
  - `availableActions` (Array): 可用行动

#### skillDecisionTree.determineSkillType(skill)

二级节点：判断技能类型。

**返回值:**
- `Object`: 技能类型配置
  - `needsDecision` (Boolean): 是否需要决策
  - `autoExecute` (Boolean): 是否自动执行
  - `priority` (Number): 优先级

#### skillDecisionTree.classifySkillEffect(skill)

三级节点：分类技能效果。

**返回值:**
- `String`: 效果分类常量

#### skillDecisionTree.selectTargets(skillData, effectCategory, context)

四级节点：选择技能目标。

**返回值:**
- `Array<Player>`: 目标玩家列表

#### skillDecisionTree.evaluateSkillValue(skill, target, context)

五级节点：评估技能价值。

**返回值:**
- `Object`: 评估结果
  - `baseValue` (Number): 基础价值
  - `identityMultiplier` (Number): 身份系数
  - `situationMultiplier` (Number): 局势系数
  - `riskValue` (Number): 风险值
  - `netValue` (Number): 净价值
  - `shouldUse` (Boolean): 是否应该使用

---

### 收益评估方法

#### skillDecisionTree.predictChainReactions(skill, target, context)

预判技能连锁反应。

**返回值:**
- `Array`: 连锁反应列表

#### skillDecisionTree.evaluateResourceBalance(skill, context)

评估资源平衡。

**返回值:**
- `Object`: 资源平衡评估
  - `cost` (Number): 消耗
  - `benefit` (Number): 收益
  - `opportunityCost` (Number): 机会成本
  - `netBenefit` (Number): 净收益
  - `shouldProceed` (Boolean): 是否执行

#### skillDecisionTree.calculateNeedScore(player, skillMeta)

计算目标需求分数。

**返回值:**
- `Number`: 需求分数

#### skillDecisionTree.calculateVulnerability(player)

计算目标脆弱度。

**返回值:**
- `Number`: 脆弱度分数

---

### AdvancedAI 扩展方法

#### advancedAI.buildDecisionContext(game)

构建决策上下文对象。

**参数:**
- `game` (Game): 游戏实例

**返回值:**
- `Object`: 决策上下文

#### advancedAI.decideSkillUse(game, triggerType)

决定是否使用技能。

**参数:**
- `game` (Game): 游戏实例
- `triggerType` (String, 可选): 触发类型

**返回值:**
- `Object`: 决策结果
  - `shouldUse` (Boolean): 是否使用
  - `skill` (Object): 技能对象
  - `target` (Player): 目标
  - `netValue` (Number): 净价值

#### advancedAI.evaluateSkillForCardUse(card, game)

评估卡牌使用的技能价值。

**参数:**
- `card` (Card): 卡牌对象
- `game` (Game): 游戏实例

**返回值:**
- `Number`: 卡牌价值分数

#### advancedAI.getCardIdentityMultiplier(cardMeta, game)

获取卡牌身份系数。

**返回值:**
- `Number`: 身份系数

#### advancedAI.getCardSituationMultiplier(cardMeta, game)

获取卡牌局势系数。

**返回值:**
- `Number`: 局势系数

---

## 技能效果分类常量

### SKILL_EFFECT_CATEGORIES

技能效果分类枚举常量。

```javascript
const SKILL_EFFECT_CATEGORIES = {
    BUFF_HP: 'buff_hp',           // 体力增益
    BUFF_CARD: 'buff_card',       // 手牌增益
    BUFF_ATTACK: 'buff_attack',   // 攻击增益
    BUFF_DEFENSE: 'buff_defense', // 防御增益
    BUFF_RANGE: 'buff_range',     // 范围增益
    BUFF_SPECIAL: 'buff_special', // 特殊增益
    DEBUFF_HP: 'debuff_hp',       // 体力削弱
    DEBUFF_CARD: 'debuff_card',   // 手牌削弱
    DEBUFF_ACTION: 'debuff_action', // 行动削弱
    DEBUFF_CONTROL: 'debuff_control', // 控制削弱
    DAMAGE_DIRECT: 'damage_direct',   // 直接伤害
    DAMAGE_ELEMENTAL: 'damage_elemental', // 属性伤害
    DAMAGE_AOE: 'damage_aoe',     // 群体伤害
    CONTROL_TARGET: 'control_target', // 目标控制
    NEUTRAL_UTILITY: 'neutral_utility' // 中性功能
};
```

### SKILL_TARGET_TYPES

技能目标类型枚举常量。

```javascript
const SKILL_TARGET_TYPES = {
    SELF: 'self',       // 自身
    ALLY: 'ally',       // 友方
    ENEMY: 'enemy',     // 敌方
    ALL: 'all',         // 全体
    ANY: 'any',         // 任意
    CONDITIONAL: 'conditional' // 条件性
};
```

### SKILL_TYPES

技能类型枚举常量。

```javascript
const SKILL_TYPES = {
    ACTIVE: 'active',   // 主动技能
    PASSIVE: 'passive', // 被动技能
    LOCKED: 'locked',   // 锁定技
    LIMITED: 'limited', // 限定技
    AWAKEN: 'awaken',   // 觉醒技
    LORD: 'lord'        // 主公技
};
```

---

## 技能数据库

### SKILL_DATABASE

武将技能AI决策元数据库，为每个技能提供AI决策所需的参数。

#### 数据结构

```javascript
const SKILL_DATABASE = {
    'skillId': {
        id: String,              // 技能唯一标识
        name: String,            // 技能名称
        heroId: String,          // 所属武将ID
        type: String,            // 技能类型
        effectCategory: String,  // 效果分类
        targetType: String,      // 目标类型
        trigger: String,         // 触发时机
        baseValue: Number,       // 基础价值
        riskLevel: Number,       // 风险等级 (1-5)
        priority: Number,        // 优先级
        identityMultipliers: {   // 身份系数
            lord: Number,
            loyalist: Number,
            rebel: Number,
            traitor: Number
        },
        selfHarm: Boolean        // 是否自损
    }
};
```

#### 示例

```javascript
SKILL_DATABASE['rende'] = {
    id: 'rende',
    name: '仁德',
    heroId: 'liubei',
    type: SKILL_TYPES.ACTIVE,
    effectCategory: SKILL_EFFECT_CATEGORIES.BUFF_CARD,
    targetType: SKILL_TARGET_TYPES.ALLY,
    trigger: 'phaseUse',
    baseValue: 45,
    riskLevel: 1,
    priority: 3,
    identityMultipliers: { lord: 1.2, loyalist: 1.0, rebel: 0.6, traitor: 0.8 }
};
```

#### 已收录技能列表

| 技能ID | 技能名 | 武将 | 效果分类 | 基础价值 |
|--------|--------|------|----------|----------|
| rende | 仁德 | 刘备 | BUFF_CARD | 45 |
| jijiang | 激将 | 刘备 | DAMAGE_DIRECT | 50 |
| wusheng | 武圣 | 关羽 | BUFF_ATTACK | 55 |
| paoxiao | 咆哮 | 张飞 | BUFF_ATTACK | 75 |
| longdan | 龙胆 | 赵云 | BUFF_DEFENSE | 50 |
| jianxiong | 奸雄 | 曹操 | BUFF_CARD | 60 |
| hujia | 护驾 | 曹操 | BUFF_DEFENSE | 55 |
| fankui | 反馈 | 司马懿 | DEBUFF_CARD | 50 |
| guicai | 鬼才 | 司马懿 | CONTROL_TARGET | 65 |
| zhiheng | 制衡 | 孙权 | NEUTRAL_UTILITY | 50 |
| yingzi | 英姿 | 周瑜 | BUFF_CARD | 65 |
| fanjian | 反间 | 周瑜 | DAMAGE_DIRECT | 55 |
| wushuang | 无双 | 吕布 | BUFF_ATTACK | 80 |
| lijian | 离间 | 貂蝉 | CONTROL_TARGET | 70 |
| biyue | 闭月 | 貂蝉 | BUFF_CARD | 45 |
| guanxing | 观星 | 诸葛亮 | BUFF_SPECIAL | 55 |
| kongcheng | 空城 | 诸葛亮 | BUFF_DEFENSE | 85 |
| jizhi | 集智 | 黄月英 | BUFF_CARD | 70 |
| qicai | 奇才 | 黄月英 | BUFF_RANGE | 40 |
| mashu | 马术 | 马超 | BUFF_RANGE | 35 |
| tieji | 铁骑 | 马超 | BUFF_ATTACK | 65 |
| luoyi | 裸衣 | 许褚 | BUFF_ATTACK | 70 |
| tiandu | 天妒 | 郭嘉 | BUFF_CARD | 45 |
| yiji | 遗计 | 郭嘉 | BUFF_CARD | 60 |
| ganglie | 刚烈 | 夏侯惇 | DAMAGE_DIRECT | 55 |
| tuxi | 突袭 | 张辽 | DEBUFF_CARD | 65 |
| qianxun | 谦逊 | 陆逊 | BUFF_DEFENSE | 55 |
| lianying | 连营 | 陆逊 | BUFF_CARD | 60 |
| qixi | 奇袭 | 甘宁 | DEBUFF_CARD | 55 |
| kurou | 苦肉 | 黄盖 | BUFF_CARD | 50 |
| guose | 国色 | 大乔 | DEBUFF_ACTION | 60 |
| liuli | 流离 | 大乔 | BUFF_DEFENSE | 75 |
| qingnang | 青囊 | 华佗 | BUFF_HP | 60 |
| jijiu | 急救 | 华佗 | BUFF_HP | 70 |
| leiji | 雷击 | 张角 | DAMAGE_ELEMENTAL | 75 |
| guidao | 鬼道 | 张角 | CONTROL_TARGET | 60 |
| huangtian | 黄天 | 张角 | BUFF_CARD | 45 |
| luanji | 乱击 | 袁绍 | DAMAGE_AOE | 65 |
| beige | 悲歌 | 蔡文姬 | NEUTRAL_UTILITY | 55 |
| duanchang | 断肠 | 蔡文姬 | DEBUFF_CARD | 80 |
| hangshang | 行殇 | 曹丕 | BUFF_CARD | 50 |
| fangzhu | 放逐 | 曹丕 | DEBUFF_CONTROL | 60 |
| songwei | 颂威 | 曹丕 | BUFF_CARD | 40 |
| luoying | 落英 | 曹植 | BUFF_CARD | 45 |
| jiushi | 酒诗 | 曹植 | BUFF_SPECIAL | 55 |
| tianyi | 天义 | 太史慈 | BUFF_ATTACK | 70 |

---

### 测试模式方法

#### game.outputAIStrategy(player)

测试模式下输出AI玩家的完整策略分析。

**参数:**
- `player` (Player): AI玩家对象

**触发方式:**
在测试模式下，点击AI玩家面板自动触发。

**输出内容:**
1. **基本信息**：身份、体力、手牌数、装备、技能
2. **决策参数**：卡牌价值阈值
3. **局势评估**：游戏阶段、最大威胁、最脆弱目标、主公状态
4. **手牌价值评估**：每张牌的基础价值、身份系数、最终价值、是否使用
5. **目标选择策略**：攻击目标、控制目标、治疗目标
6. **技能使用策略**：技能基础价值、身份系数、触发时机

**示例输出:**
```
============================================================
【AI策略分析】玩家2 (关羽)
============================================================

【基本信息】
身份: 忠臣
体力: 3/4
手牌数: 4
装备: 青龙偃月刀
技能: 武圣

【决策参数】
卡牌价值阈值: 5

【局势评估】
游戏阶段: early
最大威胁: 玩家3
最脆弱目标: 玩家3
主公状态: 玩家1 (HP: 3/4)

【手牌价值评估】
1. 杀 [basic] - 基础:50 × 身份系数:1.80 = 90 ✓ 会使用
2. 过河拆桥 [trick] - 基础:60 × 身份系数:1.70 = 102 ✓ 会使用
3. 闪 [basic] - 基础:40 × 身份系数:1.10 = 44 ✓ 会使用

【目标选择策略】
攻击牌目标: 玩家3
控制牌目标: 玩家3
治疗牌目标: 玩家1

【技能使用策略】
- 武圣: 基础价值=55, 身份系数=1, 触发时机=cardConvert

============================================================
```

---

## 游戏主类

### Game

游戏主控制器类。

#### 构造函数

```javascript
const game = new Game();
```

#### 实例属性

| 属性 | 类型 | 说明 |
|------|------|------|
| `players` | Array | 玩家数组 |
| `deck` | Deck | 牌堆对象 |
| `currentPlayerIndex` | Number | 当前玩家索引 |
| `turnCount` | Number | 回合数 |
| `gameState` | String | 游戏状态 |
| `selectedCard` | Card | 选中的卡牌 |
| `selectedTarget` | Player | 选中的目标 |
| `phase` | String | 当前阶段 |
| `humanPlayer` | Player | 人类玩家 |
| `gameMode` | String | 游戏模式（'free', '2v2', 'identity'） |
| `selectedHero` | String | 选中的武将 |
| `identityPlayerCount` | Number | 身份模式玩家数 |
| `identityConfig` | Object | 身份配置 |
| `playerLayouts` | Object | 玩家位置布局 |
| `targetSelector` | TargetSelector | 目标选择器实例 *(v5.0新增)* |
| `animationManager` | AnimationManager | 动画管理器实例 *(v5.0新增)* |
| `skillManager` | SkillManager | 技能管理器实例 *(v5.0新增)* |
| `cardEffectHandler` | CardEffectHandler | 卡牌效果处理器实例 *(v5.0新增)* |

---

### 管理器初始化方法

#### game.initManagers()

初始化所有管理器实例。**(v5.0新增)**

此方法在Game实例创建后自动调用，初始化以下管理器：
- `targetSelector` - 目标选择器
- `animationManager` - 动画管理器
- `skillManager` - 技能管理器
- `cardEffectHandler` - 卡牌效果处理器

**示例:**
```javascript
const game = new Game();
game.initManagers(); // 自动调用
```

---

### 游戏流程控制方法

#### game.selectMode(mode)
选择游戏模式。

**参数:**
- `mode` (String): 游戏模式

#### game.showIdentityModeSelect()
显示身份模式人数选择界面。

#### game.hideIdentityModeSelect()
隐藏身份模式人数选择界面。

#### game.renderPlayerCountSelect()
渲染人数选择按钮。

#### game.selectPlayerCount(count)
选择游戏人数。

**参数:**
- `count` (Number): 玩家数量

#### game.updateIdentityConfigInfo(count)
更新身份配置信息。

**参数:**
- `count` (Number): 玩家数量

#### game.confirmIdentityMode()
确认身份模式选择。

#### game.backToModeSelect()
返回模式选择界面。

#### game.startGame()
开始游戏。

**返回值:**
- `Promise`

#### game.initGame()
初始化游戏。

#### game.generateRoles(count)
生成身份列表。

**参数:**
- `count` (Number): 玩家数量

**返回值:**
- `Array`: 身份数组

#### game.setupPlayerPositions(count)
设置玩家位置。

**参数:**
- `count` (Number): 玩家数量

#### game.startTurn()
开始回合。

**返回值:**
- `Promise`

#### game.endTurn()
结束回合。

**返回值:**
- `Promise`

#### game.nextTurn()
进入下一回合。

---

### 判定相关方法

#### game.judge(player, delayCard, resultMessage)
进行判定。

**参数:**
- `player` (Player): 判定玩家
- `delayCard` (Card, 可选): 延时锦囊卡牌
- `resultMessage` (String, 可选): 结果消息

**返回值:**
- `Promise<Card>`: 判定牌

#### game.getRankNumber(rank)
将点数字符串转换为数字。

**参数:**
- `rank` (String): 点数字符串

**返回值:**
- `Number`

---

### 时点触发系统

#### game.triggerTiming(timing, context)
触发指定时点的技能检查。

**参数:**
- `timing` (String): 时点名称，格式为 `{阶段}{时机}`，如 `turnStartBefore`
- `context` (Object): 上下文对象，包含当前玩家等信息

**返回值:**
- `Promise<Object>`: 返回结果对象，包含 `cancelled`、`skipped`、`modified`、`data` 等字段

**时点命名规范:**
- `{阶段}Before` - 阶段开始前
- `{阶段}On` - 阶段进行时
- `{阶段}After` - 阶段结束后

**支持的时点列表:**

| 时点 | 触发时机 | 用途 |
|------|----------|------|
| `turnStartBefore` | 回合开始前 | 准备类技能 |
| `turnStartOn` | 回合开始时 | 观星等技能 |
| `turnStartAfter` | 回合开始后 | - |
| `drawBefore` | 摸牌前 | 可跳过摸牌 |
| `drawOn` | 摸牌时 | 修改摸牌数量 |
| `drawAfter` | 摸牌后 | - |
| `playBefore` | 出牌前 | - |
| `playOn` | 出牌时 | - |
| `playAfter` | 出牌后 | - |
| `discardBefore` | 弃牌前 | 可跳过弃牌（克己） |
| `discardOn` | 弃牌时 | - |
| `discardAfter` | 弃牌后 | - |
| `turnEndBefore` | 回合结束前 | - |
| `turnEndOn` | 回合结束时 | 闭月等技能 |
| `turnEndAfter` | 回合结束后 | - |
| `beforeDamage` | 受伤前 | 可转移伤害（流离、天香） |
| `onDamage` | 受伤时 | 濒死结算 |
| `afterDamage` | 受伤后 | 反馈、刚烈、遗计等 |
| `beforeHeal` | 回复前 | 可修改回复量（救援） |
| `onHeal` | 回复时 | 回复生效 |
| `afterHeal` | 回复后 | 回复后技能 |

**示例:**
```javascript
const result = await game.triggerTiming('drawBefore', { player });
if (result.skipped) {
    // 跳过摸牌阶段
    return;
}
```

#### game.executeSkillAtTiming(player, skill, timing, context)
在指定时点执行技能。

**参数:**
- `player` (Player): 发动技能的玩家
- `skill` (Object): 技能对象
- `timing` (String): 时点名称
- `context` (Object): 上下文对象

**返回值:**
- `Promise<Object|null>`: 技能执行结果

---

### UI渲染方法

#### game.renderCardFront(card)
渲染卡牌正面HTML。

**参数:**
- `card` (Card): 卡牌对象

**返回值:**
- `String`: HTML字符串

#### game.renderCardBack()
渲染卡牌背面HTML。

**返回值:**
- `String`: HTML字符串

#### game.showPhase(phase, player)
显示阶段指示器。

**参数:**
- `phase` (String): 阶段名
- `player` (Player): 当前玩家

#### game.updateUI()
更新用户界面。

#### game.updateDiscardDisplay(animate)
更新弃牌堆显示。

**参数:**
- `animate` (Boolean): 是否播放动画

#### game.getPlayerElement(player)
获取玩家对应的DOM元素。

**参数:**
- `player` (Player): 玩家对象

**返回值:**
- `HTMLElement|null`: 玩家元素

---

### 动画效果方法

#### game.animateCardFly(card, fromElement, toElement, duration, targetPlayers, sourcePlayer)
播放卡牌飞行动画。

**参数:**
- `card` (Card): 卡牌对象
- `fromElement` (HTMLElement): 起始元素
- `toElement` (HTMLElement, 可选): 目标元素
- `duration` (Number, 可选): 动画时长
- `targetPlayers` (Array, 可选): 目标玩家数组
- `sourcePlayer` (Player, 可选): 来源玩家

**返回值:**
- `Promise`

#### game.showDamage(player, amount)
显示伤害动画。

**参数:**
- `player` (Player): 受伤玩家
- `amount` (Number): 伤害值

#### game.showHeal(player, amount)
显示治疗动画。

**参数:**
- `player` (Player): 治疗玩家
- `amount` (Number): 治疗值

#### game.showSkillEffect(player, skillName)
显示技能发动特效。

**参数:**
- `player` (Player): 发动技能的玩家
- `skillName` (String): 技能名称

#### game.playChainBindAnimation(player)
播放锁链绑住动画（横置）。当玩家被铁索连环横置时调用，显示锁链从外向内收缩并环绕的动画效果。

**参数:**
- `player` (Player): 目标玩家

**动画效果:**
1. 大号锁链图标从 3 倍大小收缩到正常大小
2. 同时旋转 360 度
3. 伴随技能音效
4. 持续时间 0.8 秒

**示例:**
```javascript
// 横置玩家
target.chained = true;
await this.playChainBindAnimation(target);
```

#### game.playChainUnbindAnimation(player)
播放锁链解开动画（重置）。当玩家从连环状态重置时调用，显示锁链断裂并飞散的动画效果。

**参数:**
- `player` (Player): 目标玩家

**动画效果:**
1. 锁链图标显示断裂特效（⛓💥）
2. 4 个锁链碎片向四周飞散
3. 伴随取消音效
4. 持续时间 0.8 秒

**示例:**
```javascript
// 重置玩家
await this.playChainUnbindAnimation(target);
target.chained = false;
```

#### game.animateCardsToDiscard(cards, fromElement)
批量弃牌动画 - 多张卡牌同时飞入弃牌堆。

**参数:**
- `cards` (Array<Card>): 卡牌数组
- `fromElement` (HTMLElement): 起始元素（玩家元素或中央区域）

**动画效果:**
1. 所有卡牌以扇形排列从来源位置同时飞出
2. 卡牌在飞行过程中保持扇形展开效果
3. 到达弃牌堆后略微分散并缩小
4. 伴随卡牌使用音效
5. 持续时间约 950 毫秒

**使用场景:**
- 弃牌阶段弃置多张手牌
- 技能效果同时弃置多张牌
- 拼点后同时弃置双方拼点牌

**示例:**
```javascript
// 弃牌阶段弃置多张牌
const cardsToDiscard = [card1, card2, card3];
await game.animateCardsToDiscard(cardsToDiscard, game.getPlayerElement(player));
```

---

### 日志与提示方法

#### game.log(message, type)
添加游戏日志。

**参数:**
- `message` (String): 日志消息
- `type` (String, 可选): 日志类型（'system', 'battle', 'skill', 'card'）

#### game.showTip(message)
显示提示信息。

**参数:**
- `message` (String): 提示消息

---

### 玩家交互方法

#### game.confirmAction()
确认行动。

#### game.cancelAction()
取消行动。

#### game.askForYesNo(title, message)
询问玩家是否确认。

**参数:**
- `title` (String): 标题
- `message` (String): 消息内容

**返回值:**
- `Promise<Boolean>`: 玩家选择结果

#### game.askForTargetSelect(validTargets, tipMessage)

询问玩家选择目标（Promise 包装版本）。此方法将 `showSkillTargets` 的回调式API包装为Promise形式，便于在异步技能处理中使用。

**参数:**
- `validTargets` (Array<Player>): 可选目标玩家数组
- `tipMessage` (String, 可选, 默认: '请选择目标'): 提示消息

**返回值:**
- `Promise<Player|null>`: 选中的目标玩家，如果取消则返回 null

**实现说明:**
此方法内部调用 `showSkillTargets()` 并显示提示信息，当玩家选择目标后自动清除目标选择状态并返回选中的玩家对象。

**示例:**
```javascript
const validTargets = this.players.filter(p => 
    p !== player && !p.isDead && p.hand.length > 0
);

const target = await this.askForTargetSelect(
    validTargets,
    '请选择一名角色进行拼点'
);

if (target) {
    await this.executeTianyi(player, target, skill);
}
```

#### game.executePindian(initiator, target, options)

执行拼点（带动画效果）。这是统一的拼点接口，支持完整的拼点动画和音效，可被任意需要拼点的技能复用。

**参数:**
- `initiator` (Player): 拼点发起者
- `target` (Player): 拼点目标
- `options` (Object, 可选): 配置选项
  - `skillName` (String, 默认: '拼点'): 技能名称（显示用）
  - `initiatorPrompt` (String, 默认: '请选择一张手牌进行拼点'): 发起者提示文字
  - `targetPrompt` (String, 默认: '请选择一张手牌进行拼点'): 目标提示文字
  - `showAnimation` (Boolean, 默认: true): 是否显示动画
  - `animationDelay` (Number, 默认: 2000): 动画延迟时间（毫秒）

**返回值:**
- `Promise<Object>`: 拼点结果
  - `winner` (Player|null): 胜利者，平局时为 null
  - `initiatorCard` (Card): 发起者出的牌
  - `targetCard` (Card): 目标出的牌
  - `isTie` (Boolean): 是否平局
  - `initiatorRank` (Number): 发起者牌的点数
  - `targetRank` (Number): 目标牌的点数
  - `isCancelled` (Boolean): 是否取消

**动画效果:**
1. 显示遮罩层和拼点界面
2. 双方卡牌从两侧飞入（带动画）
3. 显示 VS 标志（脉冲动画）
4. 延迟后卡牌翻转显示正面
5. 显示结果（胜利/失败/平局）
6. 播放相应音效

**AI策略:**
AI会选择手牌中点数最大的牌进行拼点。

**示例:**
```javascript
// 天义技能使用拼点
const result = await this.executePindian(player, target, {
    skillName: '天义',
    initiatorPrompt: '请选择一张手牌进行拼点',
    targetPrompt: '请选择一张手牌进行拼点',
    showAnimation: true
});

if (result.isCancelled) {
    // 玩家取消了拼点
    return;
}

if (result.winner === player) {
    // 拼点胜利处理
    player.tianyiActive = true;
} else {
    // 拼点失败处理
    player.shaDisabled = true;
}
```

**注意事项:**
- 拼点结束后，双方出的牌会自动弃置到弃牌堆
- 如果发起者取消拼点，返回 `isCancelled: true`
- 如果目标取消拼点，系统会随机为其选择一张牌
- 点数比较：A=1, 2-10=对应数字, J=11, Q=12, K=13

#### game.askForMultiCardSelect(title, message, cards, count)
询问玩家选择多张卡牌。

**参数:**
- `title` (String): 标题
- `message` (String): 消息内容
- `cards` (Array): 可选卡牌数组
- `count` (Number): 需要选择的数量

**返回值:**
- `Promise<Object>`: 选择结果 `{ confirmed, cards }`

#### game.askForCardSelect(title, message, cards)
询问玩家选择一张卡牌。

**参数:**
- `title` (String): 标题
- `message` (String): 消息内容
- `cards` (Array): 可选卡牌数组

**返回值:**
- `Promise<Card|null>`: 选中的卡牌

---

### 特殊技能处理方法

#### game.handleYijiHuman(player, cards)
处理人类玩家的遗计技能。

**参数:**
- `player` (Player): 玩家对象
- `cards` (Array): 遗计卡牌

**返回值:**
- `Promise<void>`

#### game.handleYijiAI(player, cards)
处理AI玩家的遗计技能。

**参数:**
- `player` (Player): 玩家对象
- `cards` (Array): 遗计卡牌

**返回值:**
- `Promise<void>`

#### game.handleGuanxing(player)
处理观星技能。

**参数:**
- `player` (Player): 玩家对象

**返回值:**
- `Promise<void>`

---

### 游戏结束检查

#### game.checkGameEnd()
检查游戏是否结束。

**返回值:**
- `Boolean`: 游戏是否结束

---

## 数据库常量

### SUITS

花色定义。

```javascript
const SUITS = {
    SPADE: { name: '♠', color: 'black', class: 'spade' },
    HEART: { name: '♥', color: 'red', class: 'heart' },
    CLUB: { name: '♣', color: 'black', class: 'club' },
    DIAMOND: { name: '♦', color: 'red', class: 'diamond' }
};
```

### RANKS

点数定义数组。

```javascript
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
```

### CARD_TYPES

卡牌类型常量。

```javascript
const CARD_TYPES = {
    BASIC: 'basic',
    EQUIP: 'equip',
    TRICK: 'trick'
};
```

### CARD_USAGE_TYPES

卡牌使用类型常量。

```javascript
const CARD_USAGE_TYPES = {
    SELF: 'self',           // 自我使用型
    TARGET: 'target',       // 目标选择型
    RESPONSE: 'response',   // 响应触发型
    AOE: 'aoe',             // 群体影响型
    DELAY: 'delay'          // 延时锦囊型
};
```

### CARD_EFFECT_CATEGORIES

卡牌效果分类常量（AI系统专用）。

```javascript
const CARD_EFFECT_CATEGORIES = {
    DIRECT_DAMAGE: 'direct_damage',       // 直接伤害
    ELEMENTAL_DAMAGE: 'elemental_damage', // 属性伤害
    DEFENSE: 'defense',                   // 防御
    HEAL: 'heal',                         // 治疗
    CONTROL: 'control',                   // 控制
    DRAW_CARDS: 'draw_cards',             // 摸牌
    AOE_DAMAGE: 'aoe_damage',             // 群体伤害
    AOE_HEAL: 'aoe_heal',                 // 群体治疗
    RESPONSE: 'response',                 // 响应
    DELAY_TRICK: 'delay_trick',           // 延时锦囊
    WEAPON: 'weapon',                     // 武器
    ARMOR: 'armor',                       // 防具
    HORSE_MINUS: 'horse_minus',           // 减一马
    HORSE_PLUS: 'horse_plus'              // 加一马
};
```

### CARD_TARGET_TYPES

卡牌目标类型常量（AI系统专用）。

```javascript
const CARD_TARGET_TYPES = {
    ENEMY: 'enemy',               // 敌方
    ALLY: 'ally',                 // 友方
    SELF: 'self',                 // 自身
    ALL: 'all',                   // 全体
    ALL_EXCEPT_SELF: 'all_except_self', // 全体除己
    ANY: 'any'                    // 任意
};
```

### CARD_DATABASE

卡牌数据库对象，包含所有卡牌的完整定义。详见代码中的 `CARD_DATABASE` 常量。

#### 卡牌数据增强属性（AI系统）

每张卡牌除原有属性外，新增以下AI分类属性：

| 属性 | 类型 | 说明 |
|------|------|------|
| `effectCategory` | String | 效果分类（来自 `CARD_EFFECT_CATEGORIES`） |
| `targetType` | String | 目标类型（来自 `CARD_TARGET_TYPES`） |
| `strengthScore` | Number | 强度评分（0-100） |
| `specialTags` | Array | 特殊标识数组 |

### HERO_DATABASE

武将数据库对象，包含所有武将的完整定义。详见代码中的 `HERO_DATABASE` 常量。

#### 技能对象结构

```javascript
{
    name: '技能名称',
    description: '技能描述',
    trigger: '触发时机',
    type: '技能类型', // 'active', 'passive', 'locked', 'lord'
    isLordSkill: Boolean, // 是否为主公技
    limit: Number // 使用次数限制（可选）
}
```

---

## 全局实例

### eventManager

全局事件管理器实例。**(v5.0新增)**

```javascript
const eventManager = new EventManager();
```

### soundManager

全局音效管理器实例。

```javascript
const soundManager = new SoundManager();
```

### heroSelectManager

全局选将管理器实例。

```javascript
let heroSelectManager;
```

### game

全局游戏实例。

```javascript
const game = new Game();
game.initManagers(); // 自动调用
```

---

## 使用示例

### 基础使用流程

```javascript
// 1. 初始化声效
soundManager.init();
soundManager.resume();

// 2. 选择模式
game.selectMode('free');

// 3. 选择武将后开始游戏
heroSelectManager.selectHero('liubei');
game.selectedHero = 'liubei';
game.startGame();

// 4. 游戏过程中使用卡牌
const card = game.humanPlayer.hand[0];
game.selectedCard = card;
await game.confirmAction();
```

### 创建和使用卡牌

```javascript
// 创建卡牌
const card = new Card('sha', SUITS.SPADE, 'A');

// 渲染卡牌
const html = CardRenderer.renderFront(card);

// 检查属性
console.log(card.isRed());     // false
console.log(card.isBlack());   // true
console.log(card.getFullName()); // "♠A 杀"
```

### 使用工具函数

```javascript
// 随机数
const num = Utils.randomInt(1, 100);

// 洗牌
const arr = [1, 2, 3, 4, 5];
const shuffled = Utils.shuffle(arr);

// 延迟
await Utils.delay(1000);

// 计算距离
const distance = Utils.calculateDistance(game, player1, player2);
```

### 玩家操作

```javascript
// 抽牌
const cards = player.draw(deck, 2);

// 使用杀
if (player.canUseSha()) {
    await player.useCard(shaCard, target);
}

// 受到伤害
await player.takeDamage(1, attacker);

// 回复
await player.heal(1);

// 失去体力（不触发伤害技能）
await player.loseHp(1);
```

---

## 注意事项

1. **异步操作**: 大部分游戏操作都是异步的，记得使用 `await` 或 `.then()`
2. **全局实例**: 使用预定义的全局实例（`game`, `soundManager`）而不是创建新实例
3. **状态管理**: 游戏状态由 `Game` 类统一管理，不要直接修改内部状态
4. **UI更新**: 修改游戏数据后记得调用 `game.updateUI()` 更新界面
5. **性能考虑**: 大量DOM操作时考虑使用批量更新
6. **事件处理**: 使用 `UI.addEventListeners` 批量添加事件监听器
7. **体力流失**: 使用 `loseHp()` 方法进行体力流失，不会触发伤害相关技能

---

## 版本历史

| 版本 | 日期 | 说明 |
|------|------|------|
| 5.0 | 2026-02-27 | **架构重构**：新增事件管理器 `EventManager` 统一管理游戏事件；新增目标选择器 `TargetSelector` 统一目标选择逻辑；新增动画管理器 `AnimationManager` 统一动画效果；新增技能管理器 `SkillManager` 统一技能处理；新增卡牌效果处理器 `CardEffectHandler` 统一卡牌使用逻辑；新增 `EVENT_TYPES` 事件类型常量；更新 `Player.takeDamage()` 和 `Player.heal()` 使用新事件系统；更新 `Game.triggerTiming()` 集成EventManager；更新 `AdvancedAI` 和 `SkillDecisionTree` 支持新管理器 |
| 4.4 | 2026-02-27 | 统一弃牌动画优化：修改 `Deck.discard()` 方法，当同时弃置多张卡牌时，所有卡牌会一起飞入弃牌堆而不是一张一张进入；新增 `animateCardsToDiscard()` 批量弃牌动画方法，卡牌以扇形排列同时飞入弃牌堆，动画更加流畅自然 |
| 4.3 | 2026-02-26 | 新增铁索连环横置/重置动画：新增 `playChainBindAnimation()` 锁链绑住动画、 `playChainUnbindAnimation()` 锁链解开动画；新增 `handleTiesuoWithAnimation()` 方法替代原 `handleTiesuo()`；添加锁链环绕、抖动、发光、断裂等CSS动画效果；修复拼点动画翻转方向（从背面翻向正面）；修复铁索连环传导伤害循环Bug：添加 `isPropagatingChain` 标记防止二次传导，在造成伤害前解除目标连环状态；拼点动画卡牌背面使用统一资源 `images/cards/kapaibeimian.jpg` |
| 4.2 | 2026-02-26 | 新增统一拼点接口：新增 `executePindian()` 方法，提供完整的拼点动画效果（卡牌飞入、翻转、VS标志、结果展示）；新增 `selectPindianCard()`、`playPindianAnimation()`、`showPindianResult()` 辅助方法；更新【天义】技能使用新接口；添加拼点动画相关CSS样式 |
| 4.1 | 2026-02-26 | 修复伤害结算Bug：修复 `Player.takeDamage()` 中错误使用 `this.players` 导致的 `TypeError: Cannot read properties of undefined (reading 'forEach')`，改为正确的 `game.players` |
| 4.0 | 2026-02-26 | 修复【天义】技能Bug：新增 `askForTargetSelect()` 方法，修复太史慈发动【天义】时出现的 `TypeError: this.askForTargetSelect is not a function` 错误 |
| 3.9 | 2026-02-26 | 修复陆逊技能问题：(1)修复AI使用【乐不思蜀】和【顺手牵羊】时未检查【谦逊】技能的问题，在 `selectBestTarget()` 和 `selectTargetForGuoheShunshou()` 中添加谦逊检查；(2)修复装备牌时不触发【连营】的问题，新增 `equipFromHand()` 方法统一处理从手牌装备的逻辑 |
| 3.8 | 2026-02-26 | AI系统重大升级：(1)新增 `IdentityInference` 身份概率推断类；(2)新增 `selectEquipTarget()` 装备目标优先级选择方法（武器>防具>+1马>-1马>手牌）；(3)新增 `selectTargetForGuoheShunshou()` 顺手牵羊/过河拆桥专用目标选择；(4)优化 `aiPlayPhaseAdvanced()` 每次循环重新评估局势和手牌价值；(5)在伤害和治疗事件中自动更新身份概率 |
| 3.7 | 2026-02-26 | 新增太史慈武将：实现【天义】技能（拼点机制、额外杀目标、无视距离、无视防具）；新增 `performPindian()` 拼点方法；新增 `activateTianyi()` 和 `executeTianyi()` 技能处理方法；扩展杀的目标选择逻辑支持天义多目标 |
| 3.6 | 2026-02-26 | 测试模式增强：新增 `outputAIStrategy()` 方法，点击AI玩家面板可在控制台输出该AI的卡牌价值评估、目标选择策略、技能使用策略等详细信息 |
| 3.5 | 2026-02-26 | 忠臣AI主动性深度优化：(1)降低卡牌价值阈值（忠臣10→5，反贼10→5）；(2)提高AOE牌系数（0.3→0.5/1.0/1.6）；(3)放宽锦囊牌使用条件（过河拆桥无条件使用，顺手牵羊可偷装备，AOE净收益≥-15时使用）；(4)提高攻击牌系数（1.6→1.8，1.3→1.5）；(5)添加无目标时随机攻击逻辑 |
| 3.4 | 2026-02-25 | 座位顺序修正：将座位布局从逆时针改为顺时针，符合三国杀官方规则 |
| 3.3 | 2026-02-25 | 音效优化：重新设计 `playHeal()` 回血音效，使用温暖柔和的上升音阶（G4→B4→D5→G5），添加低频泛音增加温暖感，与使用桃的音效有明显区别 |
| 3.2 | 2026-02-25 | 修复2v2模式队友攻击问题：新增 `select2v2Target()` 方法实现2v2模式目标选择逻辑；修复 `selectBestTarget()` 方法对非身份模式的处理 |
| 3.1 | 2026-02-25 | 忠臣AI主动性优化：新增 `getCardValueThreshold()` 动态阈值方法；优化 `evaluateLoyalistCardMultiplier()` 提升攻击牌系数；新增 `calculateThreatToLord()` 主公威胁计算；优化 `selectLoyalistTarget()` 目标选择逻辑 |
| 3.0 | 2026-02-24 | 技能决策树系统：新增 `SKILL_EFFECT_CATEGORIES`、`SKILL_TARGET_TYPES`、`SKILL_TYPES` 常量；新增 `SKILL_DATABASE` 技能元数据库（收录44个武将技能）；新增 `SkillDecisionTree` 类实现五级决策树；扩展 `AdvancedAI` 类整合技能决策系统 |
| 2.1 | 2026-02-24 | API文档全面更新：补充Player类新方法（loseHp, onAfterJudge, onAfterUseShan, handleYiji, flip等）；补充AdvancedAI类完整方法文档；补充Game类交互方法（askForYesNo, askForTargetSelect, askForMultiCardSelect, askForCardSelect）；补充特殊技能处理方法（handleYijiHuman, handleYijiAI, handleGuanxing）；更新时点触发系统文档 |
| 2.0 | 2026-02-24 | AI系统大升级：实现完整身份决策系统，新增 `CARD_EFFECT_CATEGORIES`、`CARD_TARGET_TYPES` 常量；完全重写 `AdvancedAI` 类，实现忠臣、反贼、内奸、主公四种身份的智能决策 |
| 1.4 | 2026-02-23 | 重构回复血量流程，实现三时点触发（beforeHeal、onHeal、afterHeal）；修复濒死逻辑，允许血量为负数 |
| 1.3 | 2026-02-23 | 新增时点触发系统（`triggerTiming`），实现回合各阶段的前中后三时点触发机制 |
| 1.2 | 2026-02-23 | 重构伤害结算流程，实现三阶段触发机制（受伤前、受伤时、受伤后）；新增 `onBeforeDamage` 方法 |
| 1.1 | 2026-02-23 | 新增陆逊【谦逊】【连营】技能、甘宁【奇袭】技能实现；新增 `loseHandAndTrigger` 方法 |
| 1.0 | 2026-02-23 | 初始版本 |

---

## 技能触发时机参考

### 主动技能触发时机

| 技能 | 触发时机 | 说明 |
|------|----------|------|
| 仁德 | phaseUse | 出牌阶段主动使用 |
| 激将 | phaseUse/needSha | 出牌阶段或需要闪时 |
| 制衡 | phaseUse | 出牌阶段限一次 |
| 反间 | phaseUse | 出牌阶段限一次 |
| 离间 | phaseUse | 出牌阶段限一次 |
| 苦肉 | phaseUse | 出牌阶段主动使用 |
| 青囊 | phaseUse | 出牌阶段限一次 |
| 裸衣 | drawPhase | 摸牌阶段 |
| 突袭 | drawPhase | 摸牌阶段 |

### 被动技能触发时机

| 技能 | 触发时机 | 说明 |
|------|----------|------|
| 武圣 | cardConvert | 卡牌转换 |
| 龙胆 | cardConvert | 卡牌转换 |
| 奇袭 | cardConvert | 卡牌转换 |
| 急救 | cardConvert | 卡牌转换 |
| 国色 | cardConvert | 卡牌转换 |
| 咆哮 | shaLimit | 杀次数限制 |
| 英姿 | drawPhase | 摸牌阶段 |
| 闭月 | endPhase | 结束阶段 |
| 观星 | startPhase | 开始阶段 |
| 连营 | loseLastHand | 失去最后手牌 |

### 伤害相关技能触发时机

| 技能 | 触发时机 | 说明 |
|------|----------|------|
| 反馈 | afterDamage | 受伤后 |
| 刚烈 | afterDamage | 受伤后 |
| 遗计 | afterDamage | 受伤后 |
| 奸雄 | afterDamage | 受伤后 |
| 悲歌 | afterDamage | 受伤后 |
| 放逐 | afterDamage | 受伤后 |
| 天妒 | afterJudge | 判定后 |
| 颂威 | afterJudge | 判定后（主公技） |
| 雷击 | useShan | 使用闪后 |
| 鬼才 | beforeJudge | 判定前 |
| 鬼道 | beforeJudge | 判定前 |
| 流离 | becomeTarget | 成为目标后 |

### 锁定技

| 技能 | 触发时机 | 说明 |
|------|----------|------|
| 无双 | cardEffect | 卡牌效果 |
| 空城 | cardTarget | 卡牌目标 |
| 谦逊 | cardTarget | 卡牌目标 |
| 马术 | distanceBonus | 距离计算 |
| 奇才 | distanceLimit | 距离限制 |

---

## 扩展开发指南

**重要**：新增武将和新增卡牌的开发工作，必须严格遵循标准化开发流程文档：

📄 **标准化开发流程文档**：`.trae\documents\三国杀新增武将与卡牌标准化开发流程.md`

该文档包含完整的开发流程、数据结构参考、开发检查清单和常见问题解决方案。

---

### 添加新武将（快速参考）

**完整流程请查阅标准化开发流程文档**

1. 在 `HERO_DATABASE` 中添加武将数据
2. 在 `SKILL_DATABASE` 中添加技能元数据
3. 在 `SkillManager` 中注册技能处理器
4. 实现技能逻辑
5. 更新文档并测试

**示例：使用SkillManager注册技能处理器**
```javascript
game.skillManager.registerHandler('mySkill', async (player, skill, context) => {
    // 自定义技能逻辑
    const targets = game.skillManager.getSkillTargets(player, skill, context);
    if (targets.length > 0) {
        // 执行技能效果
        return { success: true };
    }
    return { success: false };
});
```

---

### 添加新卡牌（快速参考）

**完整流程请查阅标准化开发流程文档**

1. 在 `CARD_DATABASE` 中添加卡牌数据
2. 在 `Deck.init()` 中添加卡牌生成逻辑
3. 在 `CardEffectHandler` 中注册卡牌处理器
4. 实现卡牌效果逻辑
5. 更新文档并测试

**示例：使用CardEffectHandler注册卡牌处理器**
```javascript
game.cardEffectHandler.registerHandler('myCard', async (card, player, target) => {
    // 自定义卡牌效果
    await game.animationManager.playAnimation('skill', { player, skillName: '自定义效果' });
    return { success: true };
});
```

---

### 添加新技能（快速参考）

**完整流程请查阅标准化开发流程文档**

1. 在武将数据中定义技能
2. 在 `SKILL_DATABASE` 中添加技能元数据
3. 选择合适的触发时机
4. 在 `SkillManager` 中实现技能处理方法
5. 使用事件系统监听特定事件

**示例：使用EventManager监听事件**
```javascript
// 监听伤害前事件
eventManager.on(EVENT_TYPES.DAMAGE_BEFORE, async (data) => {
    // data.target - 受伤目标
    // data.source - 伤害来源
    // data.amount - 伤害值
    // data.card - 造成伤害的卡牌
    
    // 可以返回 { cancelled: true } 取消伤害
    // 可以返回 { transferredTo: otherPlayer } 转移伤害
});
```

---

### 使用目标选择器

```javascript
// 获取有效目标
const targets = game.targetSelector.getValidTargets(player, card);

// 筛选敌人
const enemies = game.targetSelector.filterEnemies(game.players, player);

// 选择目标（支持AI和人类玩家）
const target = await game.targetSelector.selectTarget(player, targets, {
    preferLowHp: true,
    tipMessage: '请选择目标'
});
```

---

### 使用动画管理器

```javascript
// 播放卡牌飞行动画
await game.animationManager.cardFly(card, fromElement, toElement);

// 播放伤害动画
await game.animationManager.damageEffect(player, amount);

// 播放技能效果
await game.animationManager.skillEffect(player, '技能名称');
```

