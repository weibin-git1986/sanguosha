---
kind: build_system
name: 构建与发布体系 — 无打包器的直出型 Node.js + 浏览器脚本工程
category: build_system
scope:
    - '**'
source_files:
    - index.html
    - server/package.json
    - server/vitest.config.js
    - server/src/index.js
    - start-server.bat
    - start-server.ps1
---

## 1. 整体方法：零打包、直接部署源码

- 客户端为纯静态 HTML/CSS/JS，通过 `index.html` 中 `<script>` 标签按顺序加载共享模块与业务模块，**不使用任何前端打包器**（无 webpack/vite/rollup/gulp）。
- 服务端基于 Express + Socket.IO，以 ESM 模块组织，入口 `server/src/index.js`，由 `node src/index.js` 直接运行。
- 整个仓库没有 Makefile、Dockerfile、CI 流水线或容器化配置，属于“本地开发 + 手动部署”的轻量构建方式。

## 2. 关键文件与包

- **根级入口**
  - `index.html`：客户端唯一入口，集中声明 CSS 与 JS 加载顺序；内联注入 i18n catalog，引导 `window.SGSi18n`。
  - `start-server.bat` / `start-server.ps1`：Windows 一键启动脚本，自动释放 3000 端口并执行 `node server/src/index.js`。
- **服务端包管理**
  - `server/package.json`：定义 `start`、`dev`（`--watch`）、`lint`、`format`、`test`、`test:coverage` 等 npm scripts；依赖 Express、Socket.IO、JWT、bcryptjs 等。
  - `server/vitest.config.js`：Vitest 测试配置，Node 环境、`tests/**/*.test.{js,mjs}` 收集规则、v8 覆盖率、排除旧式手工脚本。
- **共享领域模型**
  - `shared/` 目录下的 `card_keys.js`、`skills.js`、`heroes.js`、`network_protocol.js`、`deck_config.js`、`action_concepts.js`、`identity_utils.js` 等被客户端与服务端共同引用，是双端“共享构建产物”。
- **一次性重构脚本**
  - `scripts/` 下大量 `fix_*.js`、`refactor_anim_phase*.js` 用于批量替换动画相关代码片段，属于“源码级补丁”而非正式构建步骤。

## 3. 架构与约定

| 维度 | 约定 |
|------|------|
| **客户端加载顺序** | `index.html` 中 `<script>` 顺序即依赖图：先 `shared/*`（card_keys → skills → heroes → network_protocol），再 `js/config/*`，最后业务模块；顺序错误会导致运行时全局变量未就绪。 |
| **i18n 注入** | 通过 CDN 引入 `@messageformat/core`，再由内联 `window.__SGS_CATALOGS__` 注入 zh-CN/en 两套 catalog，最后调用 `shared/i18n/index.js` 暴露 `window.SGSi18n`。 |
| **服务端运行模式** | `npm start` 生产模式；`npm run dev` 使用 `node --watch` 实现热重载；环境变量 `PORT`、`HOST`、`CORS_ORIGIN`、`NODE_ENV` 控制行为。 |
| **测试策略** | 仅服务端有自动化测试：`vitest run` 跑 `server/tests/**`，覆盖 unit + e2e；客户端无测试框架，依赖浏览器调试与日志。 |
| **代码质量工具** | ESLint + Prettier 作为开发期规范检查，集成在 npm scripts 中，非 CI 强制。 |
| **部署形态** | 将整个仓库（含 `index.html`、`css/`、`images/`、`assets/`、`shared/`、`js/`）作为静态资源 + 一个 Node 进程对外提供 HTTP + WebSocket。 |

## 4. 开发者应遵循的规则

1. **新增客户端脚本必须同步更新 `index.html` 中的 `<script src=...>` 顺序**，确保 shared 常量先于消费者加载。
2. **新增服务端功能优先放入 `server/src/services/` 或 `server/src/handlers/`**，并在 `server/src/index.js` 中注册路由/事件处理，保持单入口装配。
3. **双端共享数据一律放在 `shared/`**，避免在 client/server 各自维护副本；修改后需同时验证两端加载结果。
4. **运行与测试命令统一走 npm scripts**：`npm start` / `npm run dev` / `npm test` / `npm run lint` / `npm run format`，不要手写 node 命令绕过。
5. **不引入新的打包器或构建管线**——若需要模块化能力，优先采用 ESM import/export（服务端已启用 `"type":"module"`），客户端继续用全局脚本模式。
6. **发布前手动校验**：打开 `http://localhost:3000` 确认页面能正常加载所有资源，并通过 `npm test` 保证服务端用例全绿。
