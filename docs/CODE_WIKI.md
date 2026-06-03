# 三国杀网页版 - Code Wiki

## 项目概述

这是一个基于Web技术栈开发的三国杀卡牌游戏，支持单机模式和联机对战模式。项目采用前端纯JavaScript实现游戏逻辑，配合Node.js后端提供联机功能。

## 项目架构

### 整体架构图

```
┌─────────────────────────────────────────────────────────────────┐
│                        前端模块 (Browser)                        │
├─────────────────────────────────────────────────────────────────┤
│  index.html                    │  UI层                        │
│  css/                          │  样式层                      │
│  images/                       │  资源文件                    │
│  assets/sounds/                │  音效资源                    │
├─────────────────────────────────────────────────────────────────┤
│  js/main.js                    │  应用入口                    │
│  js/core/                      │  核心游戏逻辑                │
│    ├── Game.js                 │    - 游戏主类                │
│    ├── Player.js               │    - 玩家类                  │
│    ├── Card.js                 │    - 卡牌类                  │
│    ├── Deck.js                 │    - 牌堆类                  │
│    └── entities/               │    - 实体定义                │
│  js/config/                    │  配置数据                    │
│    ├── cards.js                │    - 卡牌数据库              │
│    ├── skills.js               │    - 技能数据库              │
│    ├── heroes.js               │    - 武将数据库              │
│    └── constants.js            │    - 常量定义                │
│  js/managers/                  │  管理器模块                  │
│    ├── SkillManager.js         │    - 技能管理器              │
│    ├── AnimationManager.js     │    - 动画管理器              │
│    ├── EventManager.js         │    - 事件管理器              │
│    ├── CardEffectHandler.js    │    - 卡牌效果处理器          │
│    └── ...                     │    - 其他管理器              │
│  js/skills/                    │  技能处理                    │
│    ├── handlers/               │    - 技能处理器              │
│    ├── HandlerFactory.js       │    - 处理器工厂              │
│    ├── Skill.js                │    - 技能基类                │
│    └── SkillRegistry.js        │    - 技能注册器              │
│  js/ai/                        │  AI决策系统                  │
│    ├── AdvancedAI.js           │    - 高级AI决策              │
│    ├── AIDecisionEnhancer.js   │    - 决策增强器              │
│    ├── SkillDecisionTree.js    │    - 技能决策树              │
│    └── ...                     │    - 其他AI模块              │
│  js/network/                   │  网络通信                    │
│    ├── NetworkClient.js        │    - 网络客户端              │
│    ├── GameNetworkAdapter.js   │    - 游戏网络适配器          │
│    └── NetworkGameMixin.js     │    - 网络游戏混入            │
│  js/events/                    │  事件系统                    │
│    ├── HookManager.js          │    - Hook管理器              │
│    └── HookTypes.js            │    - Hook类型定义            │
│  js/ui/                        │  UI组件                      │
│    ├── CardRenderer.js         │    - 卡牌渲染器              │
│    ├── HeroSelectManager.js    │    - 武将选择管理器          │
│    └── TargetSelector.js       │    - 目标选择器              │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼ WebSocket/Socket.IO
┌─────────────────────────────────────────────────────────────────┐
│                        后端模块 (Node.js)                        │
├─────────────────────────────────────────────────────────────────┤
│  server/src/                   │  服务器源码                  │
│    ├── index.js                │    - 服务器入口              │
│    ├── services/               │    - 服务层                  │
│      ├── RoomManager.js        │      - 房间管理器            │
│      ├── GameEngine.js         │      - 游戏引擎              │
│      ├── SkillExecutor.js      │      - 技能执行器            │
│      └── AIBrain.js            │      - AI决策核心            │
│    ├── handlers/               │    - 请求处理器              │
│      ├── AuthHandler.js        │      - 认证处理器            │
│      ├── GameHandler.js        │      - 游戏处理器            │
│      └── RoomHandler.js        │      - 房间处理器            │
│    ├── models/                 │    - 数据模型                │
│      ├── Deck.js               │      - 牌堆模型              │
│      └── Player.js             │      - 玩家模型              │
│    └── config/                 │    - 配置文件                │
│      └── heroes.js             │      - 武将配置              │
└─────────────────────────────────────────────────────────────────┘
```

## 核心模块详解

### 1. 核心游戏逻辑 (`js/core/`)

#### 1.1 Game 类

**文件路径**: `js/core/Game.js`

**职责**: 游戏主控制器，管理游戏状态、玩家、回合流程、技能触发等核心逻辑。

**核心属性**:
| 属性名 | 类型 | 说明 |
|--------|------|------|
| `players` | Array | 玩家列表 |
| `deck` | Deck | 牌堆实例 |
| `currentPlayerIndex` | Number | 当前玩家索引 |
| `gameState` | String | 游戏状态 (waiting/playing/dying/gameOver) |
| `phase` | String | 当前阶段 (judge/draw/play/discard/end) |
| `isOnlineMode` | Boolean | 是否联机模式 |
| `skillManager` | SkillManager | 技能管理器 |
| `targetSelector` | TargetSelector | 目标选择器 |

**核心方法**:
| 方法名 | 参数 | 返回值 | 说明 |
|--------|------|--------|------|
| `initManagers()` | 无 | 无 | 初始化所有管理器 |
| `triggerTiming(timing, context)` | timing: String, context: Object | Object | 触发时机事件 |
| `startTurn()` | 无 | Promise | 开始回合 |
| `endTurn()` | 无 | Promise | 结束回合 |
| `useCard(card, targets)` | card: Card, targets: Array | Promise | 使用卡牌 |
| `useSkill(skill, targets)` | skill: Object, targets: Array | Promise | 使用技能 |
| `checkGameEnd()` | 无 | Boolean | 检查游戏是否结束 |
| `syncGameState(serverState)` | serverState: Object | 无 | 同步服务器状态 |
| `broadcastAction(action)` | action: Object | 无 | 广播动作到其他玩家 |

#### 1.2 Player 类

**文件路径**: `js/core/Player.js`

**职责**: 玩家实体类，管理玩家属性、手牌、装备、技能等。

**核心属性**:
| 属性名 | 类型 | 说明 |
|--------|------|------|
| `id` | String | 玩家唯一标识 |
| `name` | String | 玩家名称 |
| `hero` | Object | 武将数据 |
| `hp` | Number | 当前体力 |
| `maxHp` | Number | 最大体力 |
| `hand` | Array | 手牌列表 |
| `equips` | Object | 装备区 {weapon, armor, horseMinus, horsePlus} |
| `judging` | Array | 判定区 |
| `skills` | Array | 技能列表 |
| `isAI` | Boolean | 是否AI玩家 |
| `role` | String | 身份 (lord/loyalist/rebel/traitor) |
| `isDead` | Boolean | 是否死亡 |

**核心方法**:
| 方法名 | 参数 | 返回值 | 说明 |
|--------|------|--------|------|
| `draw(deck, count, game)` | deck: Deck, count: Number, game: Game | Array | 摸牌 |
| `loseHand(cards)` | cards: Array | Array | 失去手牌 |
| `equip(card, game)` | card: Card, game: Game | Promise | 装备卡牌 |
| `takeDamage(amount, source, card)` | amount: Number, source: Player, card: Card | Promise | 受到伤害 |
| `heal(amount, source)` | amount: Number, source: Player | Number | 回复体力 |
| `die(killer)` | killer: Player | Promise | 死亡处理 |
| `canUseSkill(skill)` | skill: Object | Boolean | 是否可以使用技能 |

#### 1.3 Card 类

**文件路径**: `js/core/Card.js`

**职责**: 卡牌实体类，封装卡牌属性和方法。

**核心属性**:
| 属性名 | 类型 | 说明 |
|--------|------|------|
| `id` | String | 卡牌唯一标识 |
| `key` | String | 卡牌类型标识 |
| `name` | String | 卡牌名称 |
| `type` | String | 卡牌类型 (basic/trick/equip) |
| `suit` | Object | 花色 {name, color} |
| `rank` | String | 点数 |
| `data` | Object | 卡牌元数据 |
| `owner` | Player | 卡牌所有者 |

**核心方法**:
| 方法名 | 参数 | 返回值 | 说明 |
|--------|------|--------|------|
| `getFullName()` | 无 | String | 获取完整卡牌名称 |
| `isRed()` | 无 | Boolean | 是否红色牌 |
| `isBlack()` | 无 | Boolean | 是否黑色牌 |

#### 1.4 Deck 类

**文件路径**: `js/core/Deck.js`

**职责**: 牌堆管理类，负责卡牌初始化、洗牌、发牌、弃牌等操作。

**核心属性**:
| 属性名 | 类型 | 说明 |
|--------|------|------|
| `cards` | Array | 剩余卡牌 |
| `discardPile` | Array | 弃牌堆 |

**核心方法**:
| 方法名 | 参数 | 返回值 | 说明 |
|--------|------|--------|------|
| `init()` | 无 | 无 | 初始化牌堆（标准+军争卡牌） |
| `draw(count)` | count: Number | Array | 抽牌 |
| `discard(cards, source, reason)` | cards: Array, source: Object, reason: String | Promise | 弃牌 |
| `getCount()` | 无 | Number | 获取剩余牌数 |

---

### 2. 配置数据 (`js/config/`)

#### 2.1 卡牌数据库

**文件路径**: `js/config/cards.js`

**数据结构**:
```javascript
const CARD_DATABASE = {
    'sha': { 
        name: '杀', 
        type: CARD_TYPES.BASIC, 
        damage: 1,
        effectCategory: CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE,
        strengthScore: 50
    }
    // ... 其他卡牌
};
```

**卡牌类型分类**:
| 类型 | 说明 | 示例 |
|------|------|------|
| `BASIC` | 基本牌 | 杀、闪、桃、酒 |
| `TRICK` | 锦囊牌 | 南蛮入侵、万箭齐发、无中生有 |
| `DELAY` | 延时锦囊 | 乐不思蜀、兵粮寸断、闪电 |
| `EQUIP` | 装备牌 | 武器、防具、坐骑 |

#### 2.2 技能数据库

**文件路径**: `js/config/skills.js`

**技能类型**:
| 类型 | 说明 | 示例 |
|------|------|------|
| `ACTIVE` | 主动技能 | 仁德、制衡、离间 |
| `PASSIVE` | 被动技能 | 奸雄、反馈、天妒 |
| `LOCKED` | 锁定技 | 咆哮、无双、空城 |
| `LORD` | 主公技 | 激将、护驾、救援 |
| `LIMITED` | 限定技 | 涅槃、乱武、焚城 |

---

### 3. 技能管理系统 (`js/managers/`)

#### 3.1 SkillManager 类

**文件路径**: `js/managers/SkillManager.js`

**职责**: 技能管理器，负责技能注册、触发、执行。

**核心方法**:
| 方法名 | 参数 | 返回值 | 说明 |
|--------|------|--------|------|
| `registerHandler(skillId, handler)` | skillId: String, handler: Function | 无 | 注册技能处理器 |
| `triggerHooks(eventType, context)` | eventType: String, context: Object | Array | 触发技能钩子 |
| `getPlayerSkill(player, skillId)` | player: Player, skillId: String | Object | 获取玩家技能 |
| `filterTargets(card, source, targets)` | card: Card, source: Player, targets: Array | Array | 过滤目标 |
| `canTriggerSkill(player, skill, timing, context)` | player: Player, skill: Object, timing: String, context: Object | Boolean | 是否可以触发技能 |

**技能触发时机映射**:
| 触发时机 | 事件类型 | 说明 |
|----------|----------|------|
| `afterDamage` | DAMAGE_AFTER | 受到伤害后 |
| `beforeDamage` | DAMAGE_BEFORE | 受到伤害前 |
| `drawPhase` | game:drawOn | 摸牌阶段 |
| `afterJudge` | JUDGE_AFTER | 判定后 |
| `beforeJudge` | JUDGE_BEFORE | 判定前 |
| `useShan` | USE_SHAN | 使用闪时 |
| `cardConvert` | CARD_CONVERT | 卡牌转换 |

---

### 4. AI决策系统 (`js/ai/`)

#### 4.1 AdvancedAI 类

**文件路径**: `js/ai/AdvancedAI.js`

**职责**: 高级AI决策系统，实现身份推断、威胁评估、卡牌价值评估等核心AI功能。

**核心组件**:
| 组件 | 说明 |
|------|------|
| `threatMatrix` | 威胁矩阵，记录各玩家威胁值 |
| `identityMemory` | 身份记忆，存储身份推断结果 |
| `skillDecisionTree` | 技能决策树 |
| `identityInference` | 身份推断器 |

**核心方法**:
| 方法名 | 参数 | 返回值 | 说明 |
|--------|------|--------|------|
| `initIdentityProbabilities(game)` | game: Game | 无 | 初始化身份概率 |
| `updateIdentityProbability(player, action, target, game)` | player: Player, action: String, target: Player, game: Game | 无 | 更新身份概率 |
| `calculateThreat(game, player, lord)` | game: Game, player: Player, lord: Player | Number | 计算威胁值 |
| `evaluateCardValue(card, game, evaluation)` | card: Card, game: Game, evaluation: Object | Number | 评估卡牌价值 |
| `selectBestAction(game, evaluation)` | game: Game, evaluation: Object | Object | 选择最优行动 |
| `selectBestTarget(game, card, evaluation)` | game: Game, card: Card, evaluation: Object | Player | 选择最优目标 |

**身份策略**:
| 身份 | 策略 |
|------|------|
| `lord` | 保护自己，优先攻击反贼和内奸 |
| `loyalist` | 保护主公，优先攻击反贼 |
| `rebel` | 优先攻击主公，其次忠臣 |
| `traitor` | 前期低调，后期渔利 |

---

### 5. 网络通信 (`js/network/`)

#### 5.1 NetworkClient 类

**文件路径**: `js/network/NetworkClient.js`

**职责**: 网络客户端，处理WebSocket连接和消息通信。

**核心属性**:
| 属性名 | 类型 | 说明 |
|--------|------|------|
| `serverUrl` | String | 服务器地址 |
| `socket` | Object | WebSocket/Socket.IO实例 |
| `connected` | Boolean | 是否已连接 |
| `latency` | Number | 延迟(ms) |
| `eventHandlers` | Map | 事件处理器映射 |

**核心方法**:
| 方法名 | 参数 | 返回值 | 说明 |
|--------|------|--------|------|
| `connect()` | 无 | Promise | 连接服务器 |
| `send(type, data)` | type: String, data: Object | Boolean | 发送消息 |
| `on(event, handler)` | event: String, handler: Function | Function | 注册事件监听 |
| `createRoom(options)` | options: Object | Promise | 创建房间 |
| `joinRoom(roomId, password)` | roomId: String, password: String | Promise | 加入房间 |
| `useCard(cardId, targetIds)` | cardId: String, targetIds: Array | 无 | 使用卡牌 |
| `useSkill(skillId, targetIds)` | skillId: String, targetIds: Array | 无 | 使用技能 |
| `endTurn()` | 无 | 无 | 结束回合 |

**事件协议**:
| 事件名 | 方向 | 说明 |
|--------|------|------|
| `connected` | Server → Client | 连接成功 |
| `disconnected` | Server → Client | 断开连接 |
| `room_created` | Server → Client | 房间创建成功 |
| `room_joined` | Server → Client | 加入房间成功 |
| `game_start` | Server → Client | 游戏开始 |
| `turn_start` | Server → Client | 回合开始 |
| `turn_end` | Server → Client | 回合结束 |
| `card_used` | Server → Client | 卡牌使用 |
| `skill_activated` | Server → Client | 技能激活 |
| `damage` | Server → Client | 伤害事件 |
| `player_death` | Server → Client | 玩家死亡 |
| `game_end` | Server → Client | 游戏结束 |

---

### 6. 事件系统 (`js/events/`)

#### 6.1 HookManager 类

**文件路径**: `js/events/HookManager.js`

**职责**: Hook管理器，统一管理技能触发点。

**核心方法**:
| 方法名 | 参数 | 返回值 | 说明 |
|--------|------|--------|------|
| `register(triggerType, skillHandler, priority)` | triggerType: String, skillHandler: Object, priority: Number | String | 注册钩子 |
| `trigger(triggerType, context)` | triggerType: String, context: Object | Array | 触发钩子 |
| `unregister(triggerType, skillId)` | triggerType: String, skillId: String | Boolean | 注销钩子 |
| `enable(hookId)` | hookId: String | Boolean | 启用钩子 |
| `disable(hookId)` | hookId: String | Boolean | 禁用钩子 |

**钩子优先级**:
| 优先级 | 值 | 说明 |
|--------|------|------|
| `HIGH` | 3 | 高优先级 |
| `NORMAL` | 2 | 普通优先级 |
| `LOW` | 1 | 低优先级 |

---

## 后端架构

### 服务器入口

**文件路径**: `server/src/index.js`

**职责**: Node.js服务器主入口，处理HTTP请求和WebSocket连接。

**核心组件**:
| 组件 | 说明 |
|------|------|
| `RoomManager` | 房间管理 |
| `GameEngine` | 游戏引擎 |
| `SkillExecutor` | 技能执行器 |
| `AIBrain` | AI决策核心 |
| `AuthHandler` | 认证处理 |

**API端点**:
| 端点 | 方法 | 说明 |
|------|------|------|
| `/api/health` | GET | 健康检查 |
| `/api/rooms` | GET | 获取房间列表 |
| `/api/room/:roomId` | GET | 获取房间详情 |
| `/api/auth/register` | POST | 用户注册 |
| `/api/auth/login` | POST | 用户登录 |

**WebSocket事件**:
| 事件名 | 说明 |
|--------|------|
| `create_room` | 创建房间 |
| `join_room` | 加入房间 |
| `leave_room` | 离开房间 |
| `player_ready` | 玩家准备 |
| `start_game` | 开始游戏 |
| `hero_select` | 选择武将 |
| `use_card` | 使用卡牌 |
| `use_skill` | 使用技能 |
| `respond` | 响应请求 |
| `discard` | 弃牌 |
| `end_turn` | 结束回合 |

---

## 游戏流程

### 单机模式流程

```
1. 选择游戏模式
   └─ 自由模式 / 身份模式 / 2V2模式

2. 身份模式选择
   └─ 选择玩家数量 (2-8人)
   └─ 选择模式 (随机/自定义)

3. 选择武将
   └─ 随机模式：系统分配武将
   └─ 自定义模式：手动选择武将

4. 游戏开始
   └─ 主公先手（身份模式）
   └─ 随机先手（自由模式）

5. 回合流程
   ┌─ 判定阶段：处理延时锦囊
   ├─ 摸牌阶段：摸两张牌
   ├─ 出牌阶段：使用卡牌和技能
   └─ 弃牌阶段：弃掉多余手牌

6. 游戏结束
   └─ 身份模式：主公/反贼胜利
   └─ 自由模式：最后存活者胜利
```

### 联机模式流程

```
1. 连接服务器
   └─ 连接成功 → 进入房间列表

2. 创建/加入房间
   ├─ 创建房间：设置模式、人数、密码
   └─ 加入房间：输入房间号和密码

3. 等待玩家
   └─ 玩家加入 → 准备状态 → 房主开始游戏

4. 武将选择
   └─ 系统随机分配候选武将
   └─ 玩家依次选择

5. 游戏进行
   └─ 同步服务器状态
   └─ 处理网络事件

6. 游戏结束
   └─ 服务器判定胜负
   └─ 广播结果
```

---

## 依赖关系

### 前端依赖

| 依赖 | 版本 | 用途 |
|------|------|------|
| Socket.IO | ^4.x | WebSocket通信 |
| 本地存储 | - | 游戏状态持久化 |

### 后端依赖

| 依赖 | 版本 | 用途 |
|------|------|------|
| express | ^4.x | Web服务器 |
| socket.io | ^4.x | WebSocket服务 |
| cors | ^2.x | 跨域支持 |
| jsonwebtoken | ^9.x | JWT认证 |
| bcryptjs | ^2.x | 密码加密 |

---

## 运行方式

### 开发环境

```bash
# 进入项目目录
cd kimi_sanguosha

# 安装后端依赖
cd server
npm install

# 启动服务器
npm start
# 或使用启动脚本
./start-server.bat  # Windows
./start-server.ps1  # PowerShell

# 服务器运行在 http://localhost:3000
```

### 客户端访问

打开浏览器访问 `http://localhost:3000` 即可开始游戏。

### 测试模式

项目包含测试模块，可通过以下方式运行测试：

```bash
# 打开测试页面
http://localhost:3000/test_runner.html

# 测试文件位于
js/test/
  ├── SkillSystem.test.js      # 技能系统测试
  ├── CommandSystem.test.js    # 命令系统测试
  ├── HookSystem.test.js       # Hook系统测试
  └── AIDecisionSystem.test.js # AI决策测试
```

---

## 关键设计模式

### 1. 观察者模式 (Observer)

**应用场景**: 事件系统、网络通信

```javascript
// 事件订阅
eventManager.on('damage', (data) => {
    // 处理伤害事件
});

// 事件发布
eventManager.emit('damage', { target, amount });
```

### 2. 策略模式 (Strategy)

**应用场景**: AI决策系统

```javascript
// 不同身份采用不同策略
const strategies = {
    lord: new LordStrategy(),
    loyalist: new LoyalistStrategy(),
    rebel: new RebelStrategy(),
    traitor: new TraitorStrategy()
};

// 根据身份选择策略
const strategy = strategies[player.role];
strategy.execute(game, player);
```

### 3. 工厂模式 (Factory)

**应用场景**: 技能处理器创建

```javascript
// HandlerFactory 根据技能ID创建对应处理器
const handler = handlerFactory.create(skillId);
```

### 4. 状态模式 (State)

**应用场景**: 游戏阶段管理

```javascript
// 不同阶段有不同行为
const phases = {
    judge: new JudgePhase(),
    draw: new DrawPhase(),
    play: new PlayPhase(),
    discard: new DiscardPhase()
};

// 根据当前阶段执行对应逻辑
phases[game.phase].execute(game);
```

---

## 扩展开发指南

### 添加新武将

1. 在 `js/config/heroes.js` 中添加武将配置
2. 在 `js/config/skills.js` 中添加技能定义（如需要）
3. 在 `js/managers/SkillManager.js` 中注册技能处理器
4. 添加武将图片到 `images/heroes/`

### 添加新卡牌

1. 在 `js/config/cards.js` 中添加卡牌定义
2. 在 `js/core/Deck.js` 中添加卡牌生成逻辑
3. 在 `js/managers/CardEffectHandler.js` 中添加卡牌效果处理

### 添加新技能

1. 在 `js/config/skills.js` 中定义技能元数据
2. 创建技能处理器类（继承 SkillHandler）
3. 在 `js/managers/SkillManager.js` 中注册处理器
4. 配置技能触发时机

---

## 项目维护

### 代码规范

- 使用 ES6+ 语法
- 使用 JSDoc 注释
- 采用模块化设计
- 保持代码简洁

### 调试工具

- 浏览器开发者工具
- `console.log` 调试
- 测试页面 (`test_runner.html`)
- 服务器日志 (`server.log`)

### 性能优化

- 使用 requestAnimationFrame 优化动画
- 事件委托减少事件监听器
- 虚拟滚动优化长列表
- Web Worker 处理复杂计算

---

## 版本历史

| 版本 | 日期 | 更新内容 |
|------|------|----------|
| v1.0 | 2024-Q1 | 基础游戏功能 |
| v1.1 | 2024-Q2 | 添加身份模式 |
| v1.2 | 2024-Q3 | 添加联机模式 |
| v1.3 | 2024-Q4 | AI决策系统升级 |
| v2.0 | 2025-Q1 | 双武将模式 |
| v2.1 | 2025-Q2 | 技能重构、性能优化 |

---

## 总结

本项目是一个功能完整的三国杀网页游戏，包含：

- **核心游戏逻辑**: 完整的卡牌系统、技能系统、回合流程
- **AI系统**: 智能决策、身份推断、威胁评估
- **联机功能**: 支持多人在线对战
- **可扩展性**: 模块化设计，易于添加新武将和卡牌
- **测试支持**: 完善的测试框架和调试工具

项目采用前后端分离架构，前端负责游戏渲染和用户交互，后端负责游戏状态管理和网络同步。代码结构清晰，遵循设计模式，便于维护和扩展。