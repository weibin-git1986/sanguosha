---
kind: external_dependency
name: Socket.IO 实时通信框架
slug: socket-io
category: external_dependency
category_hints:
    - vendor_identity
scope:
    - '**'
---

### Socket.IO 实时通信框架
- **角色**: 客户端与服务端之间的实时双向通信，用于游戏房间管理、卡牌操作同步、技能发动等实时交互
- **集成点**: 
- **使用模式**: 支持 Socket.IO 和原生 WebSocket 双模式，自动降级；事件驱动的消息传递机制，包含心跳检测、重连机制、认证中间件
- **关键特性**: 传输层自动选择（websocket/polling）、跨域配置、消息队列、延迟测量、自动重连