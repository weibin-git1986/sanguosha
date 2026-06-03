# 三国杀联机模式升级 Spec

## Why
当前三国杀项目仅支持单机模式，所有非玩家角色由本地AI控制。为了提升游戏体验，需要升级为支持联机对战，让真实玩家可以替代AI玩家参与游戏，实现多人在线对战功能。

## What Changes
- 新增房间系统：创建/加入房间、房间列表、玩家准备状态
- 新增网络通信层：WebSocket连接、消息协议、断线重连
- 新增玩家身份系统：区分本地玩家和远程玩家、玩家信息同步
- 改造游戏状态同步：游戏状态、卡牌操作、回合流转的实时同步
- 改造AI系统：AI玩家与真实玩家混合支持
- **BREAKING**: 游戏初始化流程需要支持网络模式

## Impact
- Affected specs: 游戏核心系统、玩家系统、AI系统
- Affected code: 
  - `js/core/Game.js` - 游戏主类
  - `js/core/Player.js` - 玩家类
  - `js/ai/AdvancedAI.js` - AI系统
  - `js/main.js` - 入口文件
  - `index.html` - 界面结构
  - 新增 `js/network/` 目录 - 网络通信模块
  - 新增 `server/` 目录 - 服务端代码

## ADDED Requirements

### Requirement: 房间系统
The system SHALL provide a room management system for multiplayer games:

1. **创建房间**
   - 玩家可以创建新房间，设置房间名称、游戏模式、人数限制
   - 创建者自动成为房主，拥有开始游戏权限

2. **加入房间**
   - 玩家可以通过房间列表或房间码加入房间
   - 显示房间内玩家列表、准备状态

3. **房间状态**
   - 显示房间内玩家位置、选择的武将、准备状态
   - 房主可以踢出玩家、调整AI玩家数量

4. **模式选择**
   - 自由模式、身份模式、2v2模式均支持联机
   - 未填满的位置由AI玩家填充

#### Scenario: 创建并加入房间
- **WHEN** 玩家创建房间并设置游戏参数
- **THEN** 房间创建成功，玩家成为房主，其他玩家可以加入

#### Scenario: 单机模式兼容
- **WHEN** 房间只有房主一人且没有其他玩家加入
- **THEN** 自动填充AI玩家，保持原有单机体验

### Requirement: 网络通信系统
The system SHALL provide real-time network communication:

1. **WebSocket连接**
   - 使用WebSocket进行实时双向通信
   - 支持心跳检测、断线重连

2. **消息协议**
   - 定义统一的消息格式：`{ type, data, timestamp, playerId }`
   - 消息类型：房间操作、游戏状态、玩家动作、系统通知

3. **状态同步**
   - 游戏状态变更实时广播给所有玩家
   - 关键操作确认机制，防止状态不一致

4. **断线处理**
   - 玩家断线时自动托管给AI
   - 重连后恢复游戏状态

#### Scenario: 网络连接建立
- **WHEN** 玩家进入联机模式
- **THEN** 建立WebSocket连接，获取玩家ID，可以创建或加入房间

#### Scenario: 断线重连
- **WHEN** 玩家网络中断后重新连接
- **THEN** 自动恢复到断线前的游戏状态，继续游戏

### Requirement: 玩家身份系统
The system SHALL distinguish between local and remote players:

1. **玩家类型**
   - `isAI`: AI玩家
   - `isLocal`: 本地真实玩家
   - `isRemote`: 远程真实玩家

2. **玩家信息**
   - 玩家ID、昵称、头像
   - 连接状态、准备状态

3. **权限控制**
   - 本地玩家只能操作自己的角色
   - 远程玩家操作通过网络同步

#### Scenario: 玩家身份识别
- **WHEN** 游戏开始时
- **THEN** 正确识别每个玩家的类型，本地玩家可操作，远程玩家等待网络指令

### Requirement: 游戏状态同步
The system SHALL synchronize game state across all players:

1. **同步内容**
   - 牌堆状态（数量，不暴露具体卡牌）
   - 玩家状态（体力、装备、判定区、手牌数量）
   - 回合状态（当前回合玩家、阶段）
   - 公开信息（弃牌堆、已使用的牌）

2. **操作同步**
   - 卡牌使用：使用什么牌、目标是谁
   - 技能发动：技能名称、目标、效果
   - 响应操作：杀/闪/桃/无懈可击等

3. **私有信息**
   - 本地玩家的手牌仅自己可见
   - 其他玩家手牌隐藏，仅显示数量

#### Scenario: 卡牌使用同步
- **WHEN** 本地玩家使用一张杀
- **THEN** 广播给所有玩家，目标玩家收到需要响应的通知

#### Scenario: 技能发动同步
- **WHEN** 玩家发动技能
- **THEN** 同步技能效果给所有玩家，相关玩家收到交互请求

### Requirement: 回合流转同步
The system SHALL synchronize turn flow:

1. **回合开始**
   - 通知所有玩家当前回合玩家
   - 回合玩家执行摸牌、出牌等操作

2. **等待响应**
   - 需要响应的操作（杀/闪/桃/无懈可击）发送给目标玩家
   - 设置响应超时，超时自动处理

3. **回合结束**
   - 同步回合结束状态
   - 进入下一个玩家回合

#### Scenario: 回合流转
- **WHEN** 当前回合玩家结束回合
- **THEN** 所有客户端同步进入下一个玩家回合

### Requirement: 服务端架构
The system SHALL provide a backend server:

1. **技术栈**
   - Node.js + Express + Socket.io
   - 内存存储房间和游戏状态（可扩展为数据库）

2. **服务端职责**
   - 管理WebSocket连接
   - 房间管理（创建、加入、离开、销毁）
   - 游戏状态管理
   - 消息广播和路由
   - 玩家认证（简单版：昵称即可）

3. **服务端文件结构**
   ```
   server/
   ├── index.js           # 服务入口
   ├── socket.js          # WebSocket处理
   ├── roomManager.js     # 房间管理
   ├── gameSync.js        # 游戏状态同步
   └── config.js          # 服务端配置
   ```

#### Scenario: 服务端启动
- **WHEN** 启动服务端
- **THEN** 监听指定端口，等待客户端连接

### Requirement: 客户端网络模块
The system SHALL provide client-side network module:

1. **模块结构**
   ```
   js/network/
   ├── NetworkManager.js  # 网络管理器
   ├── RoomClient.js      # 房间客户端
   ├── GameSync.js        # 游戏同步客户端
   └── MessageTypes.js    # 消息类型定义
   ```

2. **NetworkManager职责**
   - 建立WebSocket连接
   - 消息发送和接收
   - 断线重连处理
   - 心跳检测

3. **RoomClient职责**
   - 创建/加入/离开房间
   - 房间列表获取
   - 准备状态管理

4. **GameSync职责**
   - 游戏状态同步
   - 操作广播
   - 响应处理

#### Scenario: 客户端连接
- **WHEN** 玩家选择联机模式
- **THEN** NetworkManager建立连接，RoomClient初始化

### Requirement: UI界面更新
The system SHALL update UI for multiplayer:

1. **开始屏幕**
   - 新增"联机模式"按钮
   - 新增房间列表界面
   - 新增创建房间界面

2. **房间界面**
   - 显示房间内玩家列表
   - 显示玩家准备状态
   - 武将选择（联机时同步）

3. **游戏界面**
   - 显示玩家连接状态
   - 断线提示
   - 等待其他玩家操作提示

#### Scenario: 联机模式入口
- **WHEN** 玩家点击"联机模式"
- **THEN** 显示房间列表，可以创建或加入房间

## MODIFIED Requirements

### Requirement: Player类扩展
The Player class SHALL be extended to support multiplayer:

```javascript
class Player {
    constructor(id, heroKey, isAI = true) {
        // 原有属性...
        
        // 新增属性
        this.isLocal = false;      // 是否为本地玩家
        this.isRemote = false;     // 是否为远程玩家
        this.playerId = null;      // 网络玩家ID
        this.nickname = null;      // 玩家昵称
        this.isReady = false;      // 准备状态
        this.isConnected = true;   // 连接状态
    }
}
```

### Requirement: Game类扩展
The Game class SHALL be extended to support multiplayer:

```javascript
class Game {
    constructor() {
        // 原有属性...
        
        // 新增属性
        this.isOnlineMode = false;     // 是否联机模式
        this.roomId = null;            // 房间ID
        this.localPlayerId = null;     // 本地玩家ID
        this.networkManager = null;    // 网络管理器
    }
    
    // 新增方法
    initOnlineMode(roomData) {}        // 初始化联机模式
    syncGameState() {}                 // 同步游戏状态
    broadcastAction(action) {}         // 广播操作
    handleRemoteAction(action) {}      // 处理远程操作
}
```

### Requirement: AI系统适配
The AI system SHALL work with multiplayer mode:

- AI玩家在联机模式下由服务端控制
- 断线玩家自动托管给AI
- AI决策结果需要广播给所有玩家

## REMOVED Requirements
无移除的需求，所有现有功能保持兼容。
