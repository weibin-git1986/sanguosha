---
kind: error_handling
name: 错误处理体系：服务端 try/catch + 客户端 throw Error 的混合模式
category: error_handling
scope:
    - '**'
source_files:
    - server/src/utils/Logger.js
    - server/src/index.js
    - server/src/handlers/AuthHandler.js
    - server/src/handlers/RoomHandler.js
    - js/ai/AIDecisionRegistry.js
    - js/config/network_protocol.js
    - js/core/Game.js
---

本仓库在错误处理上采用服务端与客户端两套不同策略，未建立统一的错误类型体系或全局中间件。

## 服务端（server/src）
- 统一日志层：server/src/utils/Logger.js 提供带级别、作用域、敏感字段 redact 的 logger，所有业务模块通过 getLogger(scope) 获取实例，避免直接 console.log。
- HTTP 路由层：server/src/index.js 中每个 Express 路由使用 try/catch 包裹异步逻辑，catch 块统一 console.error 并返回 { success: false, error } JSON；认证端点额外受 RateLimiter 限流保护。
- Socket.IO 事件层：每个 socket handler 同样用 try/catch 包裹，失败时通过 socket.emit('game_error' | 'room_error' | 'auth_error', { code, message }) 向客户端推送结构化错误码。
- 认证中间件：AuthHandler.middleware() 通过 next(new Error(...)) 中断 Socket.IO 连接握手；生产环境缺失 JWT_SECRET 时直接 throw new Error('FATAL: ...') 终止进程。
- 无自定义 Error 子类：服务端未定义任何 class XxxError extends Error，全部使用原生 Error。

## 客户端（js/）
- 注册表校验：js/ai/AIDecisionRegistry.js 等注册类在参数非法时 throw new Error('...')，由调用方捕获。
- 网络协议依赖检查：js/config/network_protocol.js 在运行时检测 window.NetworkProtocol 是否存在，不存在则抛错提示加载顺序问题。
- Game 核心：js/core/Game.js 大量使用 try/catch 包裹阶段推进、技能发动、动画回调等关键路径，catch 中记录错误但不中断游戏主循环。
- AI 决策器：CardUsageValidator / SkillUsageValidator 内部 try/catch 捕获异常后降级为不可用，保证 AI 不会因单个判定崩溃。
- 无全局 unhandledrejection/onerror：未发现全局 Promise rejection 或 window.onerror 处理器。

## 架构约定
1. 服务端：所有入口（Express 路由、Socket.IO 事件）必须 try/catch，错误以 { code, message } 结构体返回，禁止向上抛出未捕获异常。
2. 客户端：注册/配置阶段可抛错快速失败；运行期（Game 主循环、AI 决策）必须 try/catch 兜底，防止单点故障导致整个对局崩溃。
3. 日志：服务端统一走 logger.debug/info/warn/error，禁止裸 console；敏感字段（handCards、targetIds、passwordHash）自动被 redact。
4. 无统一错误码枚举：错误码以字符串字面量散布在各处（如 NOT_IN_ROOM、USE_CARD_ERROR），尚未集中到共享常量。

## 开发者应遵循的规则
- 新增服务端接口时，复制现有路由的 try/catch + console.error + socket.emit('game_error', {code,message}) 模板。
- 新增客户端注册类时，在参数校验处 throw new Error('明确原因')，让上层注册流程捕获。
- 修改 Game 主循环相关代码时，务必用 try/catch 包裹，确保异常不中断游戏状态机。
- 使用 getLogger('scope') 替代 console.log，避免泄露手牌、目标 ID 等敏感信息。