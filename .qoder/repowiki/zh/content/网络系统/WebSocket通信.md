# WebSocket通信

<cite>
**本文引用的文件**   
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [NetworkClient.js](file://js/network/NetworkClient.js)
- [OnlineGameProxy.js](file://js/network/OnlineGameProxy.js)
- [OnlineUIManager.js](file://js/network/OnlineUIManager.js)
- [network_protocol.js（客户端）](file://js/config/network_protocol.js)
- [index.js（服务端入口）](file://server/src/index.js)
- [RoomHandler.js（服务端房间处理）](file://server/src/handlers/RoomHandler.js)
- [AuthHandler.js（服务端认证处理）](file://server/src/handlers/AuthHandler.js)
- [network_protocol.js（服务端协议）](file://server/src/config/network_protocol.js)
- [timeout_config.js（客户端超时配置）](file://js/config/timeout_config.js)
- [timeout_config.js（服务端超时配置）](file://server/src/config/timeout_config.js)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖关系分析](#依赖关系分析)
7. [性能考虑](#性能考虑)
8. [故障排查指南](#故障排查指南)
9. [结论](#结论)
10. [附录](#附录)

## 简介
本文件为WebSocket通信系统的权威文档，覆盖连接建立、维护与断开的完整生命周期管理；定义消息格式规范、事件类型与实时交互模式；详细说明客户端网络适配器 GameNetworkAdapter 的实现要点（消息路由、错误处理、重连机制）；说明服务端WebSocket服务器的配置与连接池管理；包含连接状态监控、心跳检测与网络异常处理策略；并提供具体代码示例路径以展示如何建立连接、发送消息和处理事件。最后给出性能优化技巧与调试方法。

## 项目结构
本项目采用前后端分离的模块化组织方式：
- 客户端网络层位于 js/network 与 js/config 下，负责WebSocket连接、消息编解码、事件分发与业务适配。
- 服务端网络层位于 server/src 下，提供WebSocket服务、认证、房间管理与游戏逻辑集成。
- 共享协议定义在 shared/network_protocol.js 以及各自侧的 network_protocol.js 中，确保两端消息格式一致。

```mermaid
graph TB
subgraph "客户端"
GNA["GameNetworkAdapter<br/>网络适配器"]
CER["ClientEventRouter<br/>事件路由器"]
NC["NetworkClient<br/>底层连接封装"]
OGP["OnlineGameProxy<br/>在线游戏代理"]
OUM["OnlineUIManager<br/>在线UI管理器"]
NPROTO_C["network_protocol.js<br/>客户端协议常量"]
TIMEOUT_C["timeout_config.js<br/>客户端超时配置"]
end
subgraph "服务端"
S_INDEX["index.js<br/>服务入口"]
AUTH["AuthHandler.js<br/>认证处理器"]
ROOM["RoomHandler.js<br/>房间处理器"]
NPROTO_S["network_protocol.js<br/>服务端协议常量"]
TIMEOUT_S["timeout_config.js<br/>服务端超时配置"]
end
GNA --> CER
GNA --> NC
GNA --> NPROTO_C
GNA --> TIMEOUT_C
OGP --> GNA
OUM --> GNA
NC < --> S_INDEX
S_INDEX --> AUTH
S_INDEX --> ROOM
AUTH --> NPROTO_S
ROOM --> NPROTO_S
ROOM --> TIMEOUT_S
```

图表来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [NetworkClient.js](file://js/network/NetworkClient.js)
- [OnlineGameProxy.js](file://js/network/OnlineGameProxy.js)
- [OnlineUIManager.js](file://js/network/OnlineUIManager.js)
- [network_protocol.js（客户端）](file://js/config/network_protocol.js)
- [timeout_config.js（客户端超时配置）](file://js/config/timeout_config.js)
- [index.js（服务端入口）](file://server/src/index.js)
- [AuthHandler.js（服务端认证处理）](file://server/src/handlers/AuthHandler.js)
- [RoomHandler.js（服务端房间处理）](file://server/src/handlers/RoomHandler.js)
- [network_protocol.js（服务端协议）](file://server/src/config/network_protocol.js)
- [timeout_config.js（服务端超时配置）](file://server/src/config/timeout_config.js)

章节来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [NetworkClient.js](file://js/network/NetworkClient.js)
- [OnlineGameProxy.js](file://js/network/OnlineGameProxy.js)
- [OnlineUIManager.js](file://js/network/OnlineUIManager.js)
- [network_protocol.js（客户端）](file://js/config/network_protocol.js)
- [timeout_config.js（客户端超时配置）](file://js/config/timeout_config.js)
- [index.js（服务端入口）](file://server/src/index.js)
- [AuthHandler.js（服务端认证处理）](file://server/src/handlers/AuthHandler.js)
- [RoomHandler.js（服务端房间处理）](file://server/src/handlers/RoomHandler.js)
- [network_protocol.js（服务端协议）](file://server/src/config/network_protocol.js)
- [timeout_config.js（服务端超时配置）](file://server/src/config/timeout_config.js)

## 核心组件
- GameNetworkAdapter：面向业务的网络适配器，统一封装连接、发送、接收、事件路由、重连与心跳等能力，向上暴露稳定的API给游戏逻辑与UI。
- ClientEventRouter：基于事件总线的事件分发器，将服务端推送的消息按类型路由到对应处理器。
- NetworkClient：对WebSocket连接的底层封装，负责连接生命周期、消息收发、错误与关闭事件转发。
- OnlineGameProxy：在线游戏会话代理，协调网络层与游戏引擎之间的数据同步与指令下发。
- OnlineUIManager：在线UI状态与提示管理，根据网络事件更新界面状态。
- 协议与超时配置：客户端与服务端分别维护协议常量与超时参数，保证消息结构与超时行为一致。

章节来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [NetworkClient.js](file://js/network/NetworkClient.js)
- [OnlineGameProxy.js](file://js/network/OnlineGameProxy.js)
- [OnlineUIManager.js](file://js/network/OnlineUIManager.js)
- [network_protocol.js（客户端）](file://js/config/network_protocol.js)
- [timeout_config.js（客户端超时配置）](file://js/config/timeout_config.js)

## 架构总览
下图展示了从客户端发起连接到服务端处理的关键流程，包括认证、加入房间、消息路由与事件分发。

```mermaid
sequenceDiagram
participant UI as "在线UI管理器"
participant Proxy as "在线游戏代理"
participant Adapter as "GameNetworkAdapter"
participant Router as "ClientEventRouter"
participant Net as "NetworkClient"
participant Server as "服务端(index.js)"
participant Auth as "认证处理器(AuthHandler)"
participant Room as "房间处理器(RoomHandler)"
UI->>Proxy : "初始化并请求进入在线模式"
Proxy->>Adapter : "创建/获取适配器实例"
Adapter->>Net : "建立WebSocket连接"
Net-->>Server : "握手与鉴权(携带token/用户信息)"
Server->>Auth : "验证凭据"
Auth-->>Server : "认证结果"
Server-->>Net : "认证成功/失败"
Net-->>Adapter : "连接成功回调"
Adapter->>Router : "注册全局事件监听"
Adapter->>Room : "请求加入房间/创建房间"
Room-->>Adapter : "房间状态/玩家列表/回合事件"
Adapter->>Router : "按事件类型分发消息"
Router-->>Proxy : "触发游戏相关事件"
Router-->>UI : "触发UI刷新事件"
```

图表来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [NetworkClient.js](file://js/network/NetworkClient.js)
- [OnlineGameProxy.js](file://js/network/OnlineGameProxy.js)
- [OnlineUIManager.js](file://js/network/OnlineUIManager.js)
- [index.js（服务端入口）](file://server/src/index.js)
- [AuthHandler.js（服务端认证处理）](file://server/src/handlers/AuthHandler.js)
- [RoomHandler.js（服务端房间处理）](file://server/src/handlers/RoomHandler.js)

## 详细组件分析

### 客户端网络适配器 GameNetworkAdapter
职责与特性
- 连接生命周期管理：建立、重连、断开、状态上报。
- 消息路由：依据协议中的事件类型将消息分发至事件路由器。
- 错误处理：网络异常、协议解析异常、业务校验失败的统一处理与上报。
- 心跳检测：定时发送心跳，检测空闲连接，避免被中间设备或服务器回收。
- 重连机制：指数退避、最大重试次数、抖动随机化，防止雪崩。
- 与上层协作：向在线游戏代理和UI管理器提供稳定接口。

关键实现要点
- 使用事件路由器集中处理服务端推送的各类事件，降低耦合。
- 通过配置化的超时与心跳间隔，平衡实时性与资源消耗。
- 对发送队列进行限流与去重，避免重复操作导致的状态不一致。
- 对关键事件进行日志记录，便于问题定位。

```mermaid
classDiagram
class GameNetworkAdapter {
+connect()
+disconnect()
+send(type, payload)
+on(event, handler)
-setupHeartbeat()
-handleReconnect()
-routeMessage(msg)
-reportStatus(state)
}
class ClientEventRouter {
+register(type, handler)
+emit(type, data)
+off(type, handler)
}
class NetworkClient {
+open(url, options)
+close(code, reason)
+send(data)
+onopen(cb)
+onmessage(cb)
+onerror(cb)
+onclose(cb)
}
class OnlineGameProxy {
+joinRoom(roomId)
+leaveRoom()
+syncGameState(state)
}
class OnlineUIManager {
+showConnecting()
+showError(message)
+hideOverlay()
}
GameNetworkAdapter --> ClientEventRouter : "事件分发"
GameNetworkAdapter --> NetworkClient : "底层连接"
GameNetworkAdapter --> OnlineGameProxy : "业务调用"
GameNetworkAdapter --> OnlineUIManager : "UI反馈"
```

图表来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [NetworkClient.js](file://js/network/NetworkClient.js)
- [OnlineGameProxy.js](file://js/network/OnlineGameProxy.js)
- [OnlineUIManager.js](file://js/network/OnlineUIManager.js)

章节来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [NetworkClient.js](file://js/network/NetworkClient.js)
- [OnlineGameProxy.js](file://js/network/OnlineGameProxy.js)
- [OnlineUIManager.js](file://js/network/OnlineUIManager.js)

#### 连接建立与认证流程
```mermaid
sequenceDiagram
participant Adapter as "GameNetworkAdapter"
participant Net as "NetworkClient"
participant Server as "服务端(index.js)"
participant Auth as "认证处理器(AuthHandler)"
Adapter->>Net : "open(url, options)"
Net-->>Server : "HTTP升级WebSocket"
Server->>Auth : "校验token/用户信息"
Auth-->>Server : "返回认证结果"
Server-->>Net : "连接就绪"
Net-->>Adapter : "onopen回调"
Adapter->>Adapter : "启动心跳/注册事件"
```

图表来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [NetworkClient.js](file://js/network/NetworkClient.js)
- [index.js（服务端入口）](file://server/src/index.js)
- [AuthHandler.js（服务端认证处理）](file://server/src/handlers/AuthHandler.js)

#### 消息路由与事件分发
```mermaid
flowchart TD
Start(["收到服务端消息"]) --> Parse["解析消息体<br/>提取type与payload"]
Parse --> Valid{"type是否有效?"}
Valid --> |否| LogErr["记录错误并忽略"]
Valid --> |是| Route["查找事件处理器"]
Route --> Found{"找到处理器?"}
Found --> |否| Warn["记录警告并忽略"]
Found --> |是| Dispatch["调用处理器"]
Dispatch --> End(["完成"])
LogErr --> End
Warn --> End
```

图表来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)

#### 心跳检测与重连机制
```mermaid
flowchart TD
Init(["初始化"]) --> Heartbeat["启动心跳定时器"]
Heartbeat --> SendPing["发送心跳包"]
SendPing --> WaitPong["等待心跳响应"]
WaitPong --> PongOK{"收到心跳响应?"}
PongOK --> |是| ResetTimer["重置心跳计时器"]
PongOK --> |否| CountMiss["累计未响应次数"]
CountMiss --> OverLimit{"超过阈值?"}
OverLimit --> |否| Heartbeat
OverLimit --> |是| Reconnect["触发重连流程"]
Reconnect --> Backoff["指数退避+抖动"]
Backoff --> TryAgain["尝试重新连接"]
TryAgain --> ConnectOK{"连接成功?"}
ConnectOK --> |是| Resume["恢复业务状态"]
ConnectOK --> |否| RetryOrFail["继续重试或上报失败"]
Resume --> Heartbeat
RetryOrFail --> Heartbeat
```

图表来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [timeout_config.js（客户端超时配置）](file://js/config/timeout_config.js)

章节来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [timeout_config.js（客户端超时配置）](file://js/config/timeout_config.js)

### 服务端WebSocket服务器与连接池管理
- 服务入口 index.js 负责启动HTTP/HTTPS服务并挂载WebSocket监听器。
- 认证处理器 AuthHandler 负责校验客户端身份，决定是否允许建立连接。
- 房间处理器 RoomHandler 负责房间生命周期、玩家入离房、广播与状态同步。
- 连接池管理：服务端通常维护一个连接映射表，以用户ID或会话ID为键，关联WebSocket实例，支持按房间维度进行消息广播。
- 超时与心跳：服务端根据 timeout_config.js 配置的心跳与空闲超时，主动清理僵尸连接，释放资源。

```mermaid
graph TB
S_INDEX["index.js"] --> WS["WebSocket监听器"]
WS --> AUTH["AuthHandler"]
WS --> ROOM["RoomHandler"]
ROOM --> POOL["连接池/会话映射"]
POOL --> BCAST["房间广播"]
AUTH --> VERIFY["凭据校验"]
```

图表来源
- [index.js（服务端入口）](file://server/src/index.js)
- [AuthHandler.js（服务端认证处理）](file://server/src/handlers/AuthHandler.js)
- [RoomHandler.js（服务端房间处理）](file://server/src/handlers/RoomHandler.js)
- [timeout_config.js（服务端超时配置）](file://server/src/config/timeout_config.js)

章节来源
- [index.js（服务端入口）](file://server/src/index.js)
- [AuthHandler.js（服务端认证处理）](file://server/src/handlers/AuthHandler.js)
- [RoomHandler.js（服务端房间处理）](file://server/src/handlers/RoomHandler.js)
- [timeout_config.js（服务端超时配置）](file://server/src/config/timeout_config.js)

### 消息格式规范与事件类型
- 消息结构：所有消息均包含统一的头部字段，如 type（事件类型）、payload（业务载荷），必要时包含 id（请求标识）用于请求-响应匹配。
- 事件类型：由 protocol 定义，涵盖认证、房间、回合、出牌、结算、系统通知等。
- 编码与压缩：文本消息采用JSON序列化；大对象可考虑分片或压缩，但需兼顾CPU与带宽权衡。
- 一致性：客户端与服务端各自维护 network_protocol.js，确保枚举值与字段语义一致。

章节来源
- [network_protocol.js（客户端）](file://js/config/network_protocol.js)
- [network_protocol.js（服务端协议）](file://server/src/config/network_protocol.js)

### 实时交互模式
- 请求-响应：客户端发送带id的请求，服务端在响应中回传相同id，客户端据此完成匹配与超时处理。
- 事件推送：服务端主动推送事件（如回合开始、其他玩家动作），客户端通过事件路由器分发到相应模块。
- 批量同步：在状态变更频繁时，服务端可采用合并后的快照或增量补丁，减少网络开销。

章节来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [OnlineGameProxy.js](file://js/network/OnlineGameProxy.js)

## 依赖关系分析
- 低耦合设计：GameNetworkAdapter仅依赖事件路由器与底层连接，不直接感知业务细节。
- 明确边界：协议常量集中在protocol文件中，避免魔法字符串散落各处。
- 外部依赖：浏览器WebSocket API或服务端ws库，通过NetworkClient抽象屏蔽差异。

```mermaid
graph LR
GNA["GameNetworkAdapter"] --> CER["ClientEventRouter"]
GNA --> NC["NetworkClient"]
GNA --> PROTO["network_protocol.js(客户端)"]
GNA --> TIMEOUT["timeout_config.js(客户端)"]
NC --> WS["WebSocket API/ws库"]
SERVER["服务端(index.js)"] --> AUTH["AuthHandler"]
SERVER --> ROOM["RoomHandler"]
ROOM --> PROTO_S["network_protocol.js(服务端)"]
```

图表来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [NetworkClient.js](file://js/network/NetworkClient.js)
- [network_protocol.js（客户端）](file://js/config/network_protocol.js)
- [timeout_config.js（客户端超时配置）](file://js/config/timeout_config.js)
- [index.js（服务端入口）](file://server/src/index.js)
- [AuthHandler.js（服务端认证处理）](file://server/src/handlers/AuthHandler.js)
- [RoomHandler.js（服务端房间处理）](file://server/src/handlers/RoomHandler.js)
- [network_protocol.js（服务端协议）](file://server/src/config/network_protocol.js)

章节来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [NetworkClient.js](file://js/network/NetworkClient.js)
- [network_protocol.js（客户端）](file://js/config/network_protocol.js)
- [timeout_config.js（客户端超时配置）](file://js/config/timeout_config.js)
- [index.js（服务端入口）](file://server/src/index.js)
- [AuthHandler.js（服务端认证处理）](file://server/src/handlers/AuthHandler.js)
- [RoomHandler.js（服务端房间处理）](file://server/src/handlers/RoomHandler.js)
- [network_protocol.js（服务端协议）](file://server/src/config/network_protocol.js)

## 性能考虑
- 心跳与空闲超时：合理设置心跳间隔与空闲超时，避免频繁心跳占用带宽，同时及时回收无效连接。
- 消息批处理：将高频小消息合并为批次，减少序列化与网络往返。
- 去重与节流：对重复操作（如快速点击导致的重复出牌）进行防抖与幂等校验。
- 连接复用：长连接复用，避免频繁握手带来的延迟。
- 前端渲染优化：在网络事件到达后，尽量批量更新UI，减少重排重绘。
- 后端广播优化：按房间粒度广播，避免全服广播造成拥塞。

[本节为通用指导，无需特定文件引用]

## 故障排查指南
- 连接失败：检查认证凭据、URL与跨域配置；查看服务端认证处理器日志。
- 消息丢失：确认事件类型是否在路由器中注册；核对协议版本一致性。
- 心跳超时：调整心跳间隔与最大未响应次数；检查网络质量与中间设备策略。
- 重连风暴：启用指数退避与抖动；限制最大重试次数；观察服务端连接池容量。
- 内存泄漏：确保事件监听器在断开时正确移除；避免闭包持有大量引用。

章节来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [AuthHandler.js（服务端认证处理）](file://server/src/handlers/AuthHandler.js)
- [timeout_config.js（客户端超时配置）](file://js/config/timeout_config.js)
- [timeout_config.js（服务端超时配置）](file://server/src/config/timeout_config.js)

## 结论
本WebSocket通信体系通过清晰的层次划分与协议约定，实现了高内聚、低耦合的实时交互能力。GameNetworkAdapter作为统一入口，提供了健壮的连接管理、可靠的消息路由与完善的错误恢复机制；服务端通过认证与房间处理器保障安全与会话隔离。配合合理的性能优化与调试手段，可在复杂网络环境下保持稳定的游戏体验。

[本节为总结性内容，无需特定文件引用]

## 附录

### 示例：建立连接、发送消息与处理事件
- 建立连接
  - 参考路径：[GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- 发送消息
  - 参考路径：[GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- 处理事件
  - 参考路径：[ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- 在线游戏代理集成
  - 参考路径：[OnlineGameProxy.js](file://js/network/OnlineGameProxy.js)
- 在线UI状态更新
  - 参考路径：[OnlineUIManager.js](file://js/network/OnlineUIManager.js)
- 服务端认证与房间流程
  - 参考路径：[index.js（服务端入口）](file://server/src/index.js)、[AuthHandler.js（服务端认证处理）](file://server/src/handlers/AuthHandler.js)、[RoomHandler.js（服务端房间处理）](file://server/src/handlers/RoomHandler.js)

章节来源
- [GameNetworkAdapter.js](file://js/network/GameNetworkAdapter.js)
- [ClientEventRouter.js](file://js/network/ClientEventRouter.js)
- [OnlineGameProxy.js](file://js/network/OnlineGameProxy.js)
- [OnlineUIManager.js](file://js/network/OnlineUIManager.js)
- [index.js（服务端入口）](file://server/src/index.js)
- [AuthHandler.js（服务端认证处理）](file://server/src/handlers/AuthHandler.js)
- [RoomHandler.js（服务端房间处理）](file://server/src/handlers/RoomHandler.js)