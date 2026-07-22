---
kind: logging_system
name: 服务端轻量 Logger 与客户端 console.log 混用模式
category: logging_system
scope:
    - '**'
source_files:
    - server/src/utils/Logger.js
    - server/src/index.js
---

## 系统概览
本项目采用“服务端统一 Logger + 客户端裸 console”的混合日志方案：后端通过自研 `server/src/utils/Logger.js` 提供结构化、可脱敏、按级别过滤的日志；前端（`client/js/**`）未引入统一 logger，直接散落使用 `console.log/warn/error`。

## 核心实现（服务端）
- **模块位置**：`server/src/utils/Logger.js`
- **导出 API**：`logger`（默认 scope=`app`）、`getLogger(scope)`、`setLogLevel(level)`、`addRedactField(field)`、`setRedactFields(fields)`
- **日志级别**：`debug(10) < info(20) < warn(30) < error(40)`，仅输出 ≥ 当前级别的条目
- **级别解析优先级**：
  - `DEBUG=0` → 强制 `warn`
  - `NODE_ENV=production` → 默认 `info`（可被 `LOG_LEVEL` 覆盖）
  - 开发环境 → 默认 `debug`（可被 `LOG_LEVEL` 覆盖）
- **格式化**：`ISO时间戳 LEVEL [scope] ...args`，对象参数自动 JSON.stringify 并递归脱敏
- **敏感字段脱敏**：内置 `handCards / targetIds / passwordHash / password`，可通过 `addRedactField` 动态追加
- **生产安全**：`redact()` 限制最大深度为 3，避免大对象序列化开销

## 使用现状
- **服务端入口** `server/src/index.js` 已导入并使用 `getLogger('app')`，但大量业务文件仍直接使用 `console.error('[Auth] Register error:', error)` 等裸调用，尚未全面迁移到 `logger`。
- **客户端** 未发现任何对 `Logger` 的引用或 `console` 封装，调试信息以 `console.log` 形式直接输出到浏览器控制台。

## 架构约定与建议
1. **新代码一律通过 `getLogger(scope)` 获取 logger 实例**，scope 建议精确到模块名（如 `'GameEngine'`、`'RoomHandler'`），便于按范围筛选。
2. **禁止在业务路径中直接使用 `console.*`**，如需临时排查可在本地分支保留，提交前清理。
3. **结构化记录**：将对象作为独立参数传入 logger，让 `redact()` 自动处理，不要手动拼接字符串。
4. **敏感字段**：新增含用户凭证、手牌、目标 ID 的对象时，先调用 `addRedactField` 注册待脱敏字段。
5. **级别选择**：诊断性细节用 `debug`，关键流程节点用 `info`，异常与不可恢复错误用 `error`，`warn` 仅用于降级/非致命告警。
6. **运行时调整**：部署时通过环境变量 `LOG_LEVEL=info|warn|error` 控制输出量，无需改码。