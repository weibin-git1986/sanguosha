---
kind: dependency_management
name: Node.js 依赖管理（npm + lockfile）
category: dependency_management
scope:
    - '**'
source_files:
    - server/package.json
    - server/package-lock.json
---

## 1. 使用的系统与工具
- 包管理器：npm（通过 `server/package.json` 与 `server/package-lock.json` 确认使用 npm v3 lockfile）。
- 运行时：Node.js，服务端采用 ESM（`"type": "module"`），客户端为浏览器原生 `<script>` 加载，无前端构建/打包器。
- 测试框架：Vitest（`vitest`、`@vitest/coverage-v8`），ESLint + Prettier 作为开发期依赖。

## 2. 关键文件与位置
- `server/package.json`：唯一声明依赖的清单，包含运行期与开发期依赖、脚本命令。
- `server/package-lock.json`：锁定所有子依赖版本，lockfileVersion=3。
- `js/node_modules/`、`server/node_modules/`：本地安装的依赖目录（未提交到版本控制，见 `.gitignore` 行为）。
- 根目录存在 `node_modules/` 与 `package-lock.json`，但仓库中未发现根级 `package.json`，说明根目录可能仅用于浏览器静态资源分发，不直接参与 npm 安装流程。

## 3. 架构与约定
- **单工作区**：项目是单包结构，所有依赖集中在 `server/package.json`；不存在 `pnpm-workspace`、`yarn.lock`、`lerna.json` 等多包/多工作区配置。
- **依赖分类清晰**：生产依赖（express、socket.io、bcryptjs、cors、jsonwebtoken、uuid）与开发依赖（eslint、prettier、vitest、@messageformat/core）严格分离。
- **脚本驱动**：通过 `scripts.start` / `dev` / `test` / `lint` / `format` 等命令统一入口，遵循 npm scripts 约定。
- **无私有源/代理**：未发现 `.npmrc`、`verdaccio`、`pnpm-workspace`、`yarn.lock` 等文件，也未在代码或文档中看到对私有 npm registry 的配置。
- **客户端零依赖**：浏览器端通过 `<script>` 标签按顺序加载 `shared/`、`js/` 下的模块，不引入任何第三方库，因此无需前端 `package.json`。

## 4. 开发者应遵守的规则
- 新增依赖一律写入 `server/package.json`，并通过 `npm install` 生成/更新 `server/package-lock.json`，禁止手动编辑 lockfile。
- 区分 `dependencies` 与 `devDependencies`：仅运行时需要的包放入前者，构建/测试/格式化相关包放入后者。
- 不要将 `node_modules/` 提交到版本控制；部署时应在 CI/CD 中执行 `npm ci` 以复用 lockfile 保证可重现安装。
- 若需引入私有包，请在团队环境中配置全局 `.npmrc`（如设置 `registry=` 或 `//registry.npmjs.org/:_authToken=`），不要在仓库内硬编码凭据。
- 客户端侧保持“零依赖”现状，如需新库，优先评估是否可通过 CDN 直接引用或在服务端预编译后随静态资源下发。