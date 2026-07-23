# 三国杀网页版 - 前后端分离架构文档

## 1. 架构概述

### 1.1 设计目标
- 将游戏核心逻辑（规则执行、伤害计算、判定等）迁移到后端，确保数据一致性
- 前端仅负责UI渲染、用户交互和动画效果
- 通过WebSocket实现实时双向通信
- 保持所有现有游戏功能正常运行
- 实现玩家认证和AI对战功能

### 1.2 技术选型
- **后端**：Node.js + Express + Socket.IO
- **认证**：JWT + bcrypt
- **前端**：原生JavaScript（保留现有架构）+ Socket.IO Client
- **通信**：WebSocket (Socket.IO)

### 1.3 架构图
```
┌─────────────────────────────────────────────────────────────┐
│                        前端 (客户端)                          │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐       │
│  │  UI层   │  │交互层   │  │动画层   │  │音效层   │       │
│  └────┬────┘  └────┬────┘  └────┬────┘  └────┬────┘       │
│       └────────────┴────────────┴────────────┘              │
│                         │                                   │
│              ┌──────────┴──────────┐                       │
│              │  GameNetworkAdapter │                       │
│              └──────────┬──────────┘                       │
│                         │                                   │
│              ┌──────────┴──────────┐                       │
│              │   NetworkClient     │                       │
│              └──────────┬──────────┘                       │
└─────────────────────────┼───────────────────────────────────┘
                          │ WebSocket
┌─────────────────────────┼───────────────────────────────────┐
│                         │          后端 (服务器)             │
│              ┌──────────┴──────────┐                       │
│              │   Socket.IO Server  │                       │
│              └──────────┬──────────┘                       │
│       ┌────────────────┼────────────────┐                   │
│  ┌────┴────┐     ┌─────┴─────┐    ┌─────┴─────┐            │
│  │房间管理 │     │游戏引擎   │    │技能执行器 │            │
│  │RoomMgr │     │GameEngine │    │SkillExec  │            │
│  └─────────┘     └───────────┘    └───────────┘            │
│       │                 │                 │                  │
│  ┌────┴────┐     ┌─────┴─────┐    ┌─────┴─────┐            │
│  │认证处理 │     │AI决策    │    │数据模型   │            │
│  │Auth     │     │AIBrain   │    │Player/Deck│            │
│  └─────────┘     └───────────┘    └───────────┘            │
└─────────────────────────────────────────────────────────────┘
```

## 2. 前后端代码边界

### 2.1 后端职责（Server）
| 模块 | 职责 | 文件 |
|------|------|------|
| RoomManager | 房间创建、加入、离开、玩家管理 | `server/src/services/RoomManager.js` |
| GameEngine | 游戏状态维护、规则执行、伤害计算、回合流程 | `server/src/services/GameEngine.js` |
| SkillExecutor | 技能效果执行、技能触发判定 | `server/src/services/SkillExecutor.js` |
| AIBrain | AI决策逻辑、目标选择、卡牌价值评估 | `server/src/services/AIBrain.js` |
| AuthHandler | JWT认证、用户注册登录、令牌验证 | `server/src/handlers/AuthHandler.js` |
| RoomHandler | 房间相关Socket消息处理 | `server/src/handlers/RoomHandler.js` |
| GameHandler | 游戏相关Socket消息处理 | `server/src/handlers/GameHandler.js` |
| Player | 服务器端玩家数据模型 | `server/src/models/Player.js` |
| Deck | 服务器端牌堆管理 | `server/src/models/Deck.js` |

### 2.2 前端职责（Client）
| 模块 | 职责 | 文件 |
|------|------|------|
| UIRenderer | 界面渲染、手牌显示、玩家状态 | `js/ui/*.js` |
| InputCollector | 用户操作收集（出牌、响应、技能） | `js/ui/*.js` |
| AnimationController | 动画效果播放 | `js/managers/AnimationManager.js` |
| SoundManager | 音效播放 | `js/managers/SoundManager.js` |
| NetworkClient | WebSocket连接管理、断线重连、心跳 | `js/network/NetworkClient.js` |
| GameNetworkAdapter | 游戏与网络适配层 | `js/network/GameNetworkAdapter.js` |

## 3. 游戏流程（后端驱动）

### 3.1 回合流程
```
回合开始
    │
    ▼
┌─────────┐
│ 判定阶段 │ ──→ 延时锦囊判定（乐不思蜀、兵粮寸断、闪电）
└────┬────┘
     │
     ▼
┌─────────┐
│ 摸牌阶段 │ ──→ 英姿额外摸牌
└────┬────┘
     │
     ▼
┌─────────┐
│ 出牌阶段 │ ──→ 使用卡牌/发动技能
└────┬────┘
     │
     ▼
┌─────────┐
│ 弃牌阶段 │ ──→ 手牌超过体力值需弃牌
└────┬────┘
     │
     ▼
  回合结束
```

### 3.2 消息协议

#### 客户端 → 服务器
| 类型 | 说明 | payload |
|------|------|---------|
| `join_room` | 加入房间 | `{roomId, password?, playerInfo}` |
| `create_room` | 创建房间 | `{hostId, options}` |
| `leave_room` | 离开房间 | - |
| `player_ready` | 玩家准备 | `{ready}` |
| `start_game` | 开始游戏 | - |
| `use_card` | 使用卡牌 | `{cardId, targetIds, additionalData?}` |
| `use_skill` | 使用技能 | `{skillId, targetIds}` |
| `respond` | 响应请求 | `{response, cardId?}` |
| `discard` | 弃牌 | `{cardIds}` |
| `end_turn` | 结束回合 | - |
| `select_option` | 选择选项 | `{optionId}` |
| `select_target` | 选择目标 | `{targetIds}` |

#### 服务器 → 客户端
| 类型 | 说明 | payload |
|------|------|---------|
| `room_created` | 房间创建成功 | `{success, room, playerId}` |
| `room_joined` | 加入房间成功 | `{success, room, playerId}` |
| `room_update` | 房间更新 | `{room}` |
| `player_joined` | 玩家加入 | `{player, room}` |
| `player_left` | 玩家离开 | `{playerId, room}` |
| `player_ready` | 玩家准备 | `{playerId, ready, room}` |
| `all_ready` | 所有玩家准备 | `{room}` |
| `host_transfer` | 房主转移 | `{newHostId, room}` |
| `game_start` | 游戏开始 | `{gameState, players}` |
| `turn_start` | 回合开始 | `{playerId, phase, turnCount}` |
| `turn_end` | 回合结束 | `{playerId, newState}` |
| `phase_change` | 阶段切换 | `{playerId, phase, cards?}` |
| `card_use` | 卡牌使用请求 | `{playerId, cardId, targets}` |
| `card_used` | 卡牌使用广播 | `{playerId, cardId, targetIds, result}` |
| `cards_discarded` | 弃牌广播 | `{playerId, cardIds, remainingCards}` |
| `skill_activated` | 技能发动 | `{playerId, skillId, targetIds, result}` |
| `damage` | 伤害事件 | `{targetId, sourceId, amount, type, currentHp}` |
| `player_death` | 玩家死亡 | `{playerId, killerId, role}` |
| `judge_start` | 判定开始 | `{playerId, judgeCard, resultCard}` |
| `judge_result` | 判定结果 | `{playerId, effective}` |
| `response_required` | 需要响应 | `{requestType, cards?}` |
| `player_response` | 玩家响应 | `{playerId, response, cardId}` |
| `game_end` | 游戏结束 | `{winner, reason}` |
| `game_error` | 游戏错误 | `{code, message}` |
| `card_draw` | 摸牌事件 | `{playerId, cards, cardCount}` |

## 4. 认证系统

### 4.1 API端点
| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/api/auth/register` | 用户注册 |
| POST | `/api/auth/login` | 用户登录 |

### 4.2 认证流程
1. 用户通过 `/api/auth/register` 或 `/api/auth/login` 获取JWT令牌
2. 连接WebSocket时通过 `socket.handshake.auth.token` 传递令牌
3. 服务器验证令牌并关联用户ID

### 4.3 速率限制
- 默认限制：100请求/分钟/IP
- 超出限制返回 `RATE_LIMIT` 错误

## 5. AI系统

### 5.1 AIBrain模块
负责AI玩家的决策逻辑（统一走 ActionDecisionEngine 卡牌权重决策系统）：
- `runAITurnForPlayer` - AI 回合主循环（selectBestAction 统一卡牌+技能 EVU 池）
- `executeAntiWasteStrategy` - 弃牌前防浪费策略（selectBestCard + scenario='self_anti_waste'）
- `isEnemy`/`isAlly`/`getAllies`/`getEnemies` - 阵营判定

### 5.2 决策因素
- 身份模式下的敌我判断
- 卡牌价值评估
- 攻击力/防御力评估
- 风险容忍度

## 6. 目录结构

```
kimi_sanguosha/
├── client/                     # 前端项目（客户端）
│   ├── index.html              # 入口HTML
│   ├── css/                    # 样式文件
│   ├── js/                     # 前端脚本
│   │   ├── config/             # 配置（同现有）
│   │   ├── core/               # 核心（精简版）
│   │   ├── ui/                 # UI渲染
│   │   ├── managers/           # 管理器
│   │   ├── ai/                 # AI模块
│   │   ├── network/            # 网络通信客户端
│   │   │   ├── NetworkClient.js        # WebSocket客户端
│   │   │   └── GameNetworkAdapter.js   # 游戏网络适配器
│   │   └── main.js             # 入口
│   └── assets/                 # 静态资源
│
├── server/                     # 后端项目（服务器）
│   ├── src/
│   │   ├── index.js           # 服务器入口
│   │   ├── handlers/          # 消息处理器
│   │   │   ├── RoomHandler.js # 房间消息处理
│   │   │   ├── GameHandler.js # 游戏消息处理
│   │   │   └── AuthHandler.js # 认证处理
│   │   ├── models/           # 数据模型
│   │   │   ├── Player.js     # 玩家模型
│   │   │   └── Deck.js      # 牌堆模型
│   │   └── services/         # 业务服务
│   │       ├── RoomManager.js    # 房间管理
│   │       ├── GameEngine.js     # 游戏引擎
│   │       ├── SkillExecutor.js  # 技能执行
│   │       └── AIBrain.js        # AI决策
│   ├── package.json
│   └── node_modules/
│
├── docs/                       # 文档
│   └── DEPLOY.md              # 部署指南
└── SPEC.md                     # 本文档
```

## 7. 部署指南

详见 `docs/DEPLOY.md`

## 8. 版本历史

| 版本 | 日期 | 说明 |
|------|------|------|
| 1.0 | 2026-03-28 | 初始版本，前后端分离架构设计 |
| 1.1 | 2026-03-30 | 第一阶段实施：<br>- 实现后端核心模块（GameEngine, Handlers, Models）<br>- 实现前端网络模块（NetworkClient, GameNetworkAdapter）<br>- 完成WebSocket通信机制搭建 |
| 1.2 | 2026-03-30 | 第二阶段实施：<br>- 迁移完整游戏逻辑到后端GameEngine<br>- 实现SkillExecutor技能执行器<br>- 实现AIBrain AI决策模块<br>- 添加AuthHandler认证系统（含JWT）<br>- 添加速率限制器RateLimiter<br>- 更新服务器入口集成所有模块 |
