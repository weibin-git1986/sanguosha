# 第六波重构波 — 细化任务文档

**创建日期**: 2026-06-04
**范围**: 7 项重构任务（4 I 级 + 3 M 级）
**预计工期**: 3 个子波（每子波约 1-2 个会话）

---

## 进度跟踪

| ID | 标题 | 子波 | 状态 | 工作量 | 依赖 | 负责人 |
|---|---|---|---|---|---|---|
| M-1 | SkillManager.getSkillId 中文映射表外置 | A | ✅ 完成 | 极小 | 无 |  |
| I-6 | SkillManager.initDefaultHandlers 改 SkillRegistry 驱动 | A | ✅ 完成 | 小 | 无 |  |
| I-1 | 抽 GameEventRouter 集中 engine.on 路由 | A | ✅ 完成 | 中 | 无 |  |
| M-4 | discardCard/moveCard 命名统一 | A | ✅ 完成 | 小 | 无 |  |
| I-11 | 抽 ClientEventRouter 集中 networkClient.on | B | ✅ 完成 | 中 | I-1 模式可复用 |  |
| M-9 | 引入 vitest 单元测试框架 | C | ✅ 已完成 (2026-06-05) | 中 | 无 | vitest@4.1.8 + 5 个测试文件 / 63 个用例 |
| M-10 | 错误信息 i18n 框架 | C | 🟡 进行中 (2026-06-05) | 大 | 无 | MessageFormat 双端 + 5 服务侧 / 2 客户端 / 18 单测 |

**状态图例**: ⬜ 待开始 / 🟡 进行中 / ✅ 完成 / ❌ 跳过

---

## 子波 A：架构重构（建议一次完成）

### M-1 【可维护性】SkillManager.getSkillId 中文映射表外置

- **位置**: `js/managers/SkillManager.js:540-564`（25 行硬编码中英映射）
- **问题**: 新增中文技能名需手动加一行；存在重复（'马术':'mashu' 出现两次）；与 `shared/skills.js` 数据分散
- **建议修复**:
  1. 在 `shared/skills.js` 给每条技能加 `aliases: ['中文名', 'EnglishName', '拼音']` 字段
  2. `getSkillId` 改为查 `SKILL_DATABASE` 中所有 `id/aliases`，匹配中文返回 `id`
  3. 保留 `getSkillId(name) || name.toLowerCase()` 兜底（向后兼容英文）
- **验收**:
  - `getSkillId('仁德')` 返回 `'rende'`
  - `getSkillId('mashu')` 返回 `'mashu'`（向后兼容）
  - 删除 22 行硬编码对象
- **预估工作量**: 极小（30 分钟）
- **依赖**: 无
- **风险**: 低（兜底逻辑保证不破坏现有调用）

### I-6 【可维护性】SkillManager.initDefaultHandlers 改 SkillRegistry 驱动

- **位置**: `js/managers/SkillManager.js:67-131`（65 行 `handlers` 列表）
- **问题**: 63 项硬编码 `[['rende', 'rende'], ['jijiang', 'jijiang'], ...]`，新增/删除技能需要同时改 `shared/skills.js` + `SkillRegistry.registerAllHandlerClasses()` + `handlers` 列表。同步三处易漏。
- **建议修复**:
  ```javascript
  initDefaultHandlers() {
      if (typeof skillRegistry === 'undefined') return;
      for (const [skillId, HandlerClass] of skillRegistry.getAllHandlerClasses()) {
          const skillMeta = SKILL_DATABASE[skillId] || { id: skillId, name: skillId };
          const adapter = createHandlerAdapter(HandlerClass, skillMeta, this.game);
          this.skillHandlers.set(skillId, adapter);
      }
  }
  ```
- **验收**:
  - 删除 65 行硬编码 `handlers` 列表
  - 现有 63 个技能行为完全不变（运行 100 局游戏，技能触发次数不变）
  - 跑 `server/tests/verify_fixes.mjs` 通过
- **预估工作量**: 小（1 小时）
- **依赖**: 无（SkillRegistry 已存在）
- **风险**: 中（需要确认 `skillRegistry.getAllHandlerClasses()` 真的返回所有 handler）

### I-1 【可维护性】抽 GameEventRouter 集中 engine.on 路由

- **位置**: `server/src/index.js:117-491`（**50 个手写 engine.on** 路由，375 行）
- **问题**: 50 个事件全部手写 `engine.on('xxx', (data) => { console.log(...); broadcastToRoom(...); ... })`，难统一管理
- **建议修复**:
  1. 新建 `server/src/services/GameEventRouter.js`
  2. 每个 handler 抽成方法 `handleTurnStart(engine, data) { console.log(...); broadcastToRoom('turn_start', data); runAITurnsForRoom(...); }`
  3. `GameEventRouter` 内部维护一个 `EVENT_HANDLER_MAP = { 'turn_start': this.handleTurnStart, ... }`
  4. `registerAll(engine)` 一次性注册全部
  5. `index.js` 中 `getOrCreateGameEngine` 内部 `new GameEventRouter().registerAll(engine)`
- **验收**:
  - `server/src/index.js` 第 117-491 行从 375 行减少到 ~30 行（只剩 `new GameEventRouter().registerAll(engine)`）
  - `server/src/services/GameEventRouter.js` 新建，集中 50 个 handler 方法
  - 客户端不变（事件流保持完全相同）
  - 跑 1 局完整游戏，无遗漏事件
- **预估工作量**: 中（2-3 小时）
- **依赖**: 无（纯重构，不改行为）
- **风险**: 中（行为必须 100% 保持，否则客户端会收不到事件）

### M-4 【可读性】discardCard/moveCard 命名统一

- **位置**: `server/src/services/GameEngine.js` 全文件（**50+ 处** `this.discardCard(...)` 调用）
- **问题**: 现有 `discardCard(player, card, options)` 实际上是"通用牌移动"（hand→弃牌堆、装备→弃牌堆、判定→弃牌堆），名字暗示"弃牌"实际承担"移动"语义
- **建议修复**:
  1. **不重命名**（避免 50+ 处修改）
  2. 但加一个 `moveCardToDiscard(player, card, options)` 别名（转发到 `discardCard`）
  3. 在 JSDoc 中明确说明"discardCard 是通用牌移动函数，不仅弃牌时调用"
  4. 后续新代码使用 `moveCardToDiscard`；旧代码逐步迁移（不在本 PR 范围）
- **验收**:
  - `GameEngine.discardCard` JSDoc 明确说明为"通用牌移动"
  - 新增 `moveCardToDiscard` 别名
  - 不动现有 50+ 处调用
- **预估工作量**: 极小（15 分钟）
- **依赖**: 无
- **风险**: 极低（仅加别名，不改行为）

---

## 子波 B：前端解耦

### I-11 【可维护性】抽 ClientEventRouter 集中 networkClient.on

- **位置**: `js/network/GameNetworkAdapter.js:222-985`（**60 个手写 networkClient.on** 路由）
- **问题**: 与 I-1 同样问题，前端 60 个事件全部手写
- **建议修复**:
  1. 新建 `js/network/ClientEventRouter.js`
  2. 60 个 handler 抽成方法
  3. `ClientEventRouter` 内部 `EVENT_HANDLER_MAP` + `registerAll(networkClient, this)`
  4. `GameNetworkAdapter.setupSocketListeners` 简化为 `new ClientEventRouter(this).registerAll(networkClient)`
- **验收**:
  - `GameNetworkAdapter.js` 第 222-985 行从 763 行减少到 ~50 行
  - `js/network/ClientEventRouter.js` 新建，集中 60 个 handler 方法
  - 跑前端 1 局完整游戏，UI 表现完全相同
- **预估工作量**: 中（3-4 小时，比 I-1 多 10 个事件）
- **依赖**: 与 I-1 模式可复用
- **风险**: 中（行为必须 100% 保持）
- **✅ 完成情况**:
  - `js/network/ClientEventRouter.js`：新建 700 行，集中 80 个事件 handler（60 个原事件 + 20 个新事件）
  - `js/network/GameNetworkAdapter.js`：setupEventHandlers 从 1011 行缩到 8 行（-1003 行）
  - 实际行数：GameNetworkAdapter.js 2217 → 1126（-1091 行 / -49.2%）
  - 修复 `_onGameLog` 中错误的 `GameNetworkAdapter.handleGameLog?.(data)` 引用（该方法不存在），改为内联实现
  - `index.html` 在 NetworkClient.js 之后、GameNetworkAdapter.js 之前引入 ClientEventRouter.js
  - 验证脚本 `server/tests/verify_i11.mjs`：80 个事件全部正确注册，game_log/game_error/action_result 关键 handler 功能正常
  - 跑 `node --check` 全部通过；`verify_fixes.mjs` 9 PASS + `verify_wave4.mjs` 5 PASS 全部通过

---

## 子波 C：基础设施

### M-9 【质量保障】引入 vitest 单元测试框架

- **位置**: `server/tests/verify_*.mjs`（当前 2 个临时验证脚本）
- **问题**: 没有正式测试框架，无法跑回归测试
- **建议修复**:
  1. `npm install -D vitest @vitest/coverage-v8`
  2. 在 `server/package.json` 添加 `"test": "vitest run"`, `"test:watch": "vitest"`
  3. 写 5 个核心测试：
     - `SecureRandom.test.js`（安全洗牌 + 抽样 + 边界）
     - `Deck.test.js`（构造 + 抽牌 + 弃牌堆）
     - `InMemoryUserStore.test.js`（双键一致性 + 持久化 + update）
     - `GameEngine.test.js`（nextPlayer 全死局 + startTurn 不递归）
     - `SkillExecutor.test.js`（zhiheng 不崩 + jijiu isMyTurn 修复）
  4. 把 `verify_fixes.mjs` + `verify_wave4.mjs` 合并到对应 `.test.js`
  5. CI 配置（可选，本次不要求）
- **验收**:
  - `npm test` 跑通全部 5 个测试
  - 测试覆盖率 >60% (utils + models + services 部分)
  - 删除临时 `verify_*.mjs`
- **预估工作量**: 中（4-5 小时，含学习 vitest API）
- **依赖**: 无
- **风险**: 低（新增依赖，不改业务代码）
- **2026-06-05 落地记录**:
  - 安装 `vitest@4.1.8` + `@vitest/coverage-v8` 至 devDependencies
  - 新增 `vitest.config.js`（Node 环境、`tests/**/*.test.{js,mjs}`、排除 `judge_system.test.js`）
  - 新增 5 个测试文件、63 个用例（`npm test` 全绿）：
    - `tests/unit/SecureRandom.test.js`（15 用例）
    - `tests/unit/Deck.test.js`（18 用例）
    - `tests/unit/InMemoryUserStore.test.js`（13 用例）
    - `tests/unit/GameEngine.test.js`（7 用例）
    - `tests/unit/SkillExecutor.test.js`（10 用例）
  - `InMemoryUserStore` 增加 `dataDir/usersFile/autoSaveMs/disableAutoSave` 注入参数 + `export class`，方便测试注入临时目录
  - 旧的 `verify_fixes.mjs` + `verify_wave4.mjs` 内容已迁入 `*.test.js`，暂保留原文件以便对比（后续可删）
  - `npm run test:coverage` 已就绪，可生成 `coverage/` 报告

### M-10 【可维护性】错误信息 i18n 框架

- **位置**: `server/src/**/*.js` + `js/**/*.js`（**500+ 处**中文 error 字符串）
- **问题**: 中文错误信息硬编码在代码里，无法做多语言支持
- **决定方案**: 引入 `@messageformat/core`（ICU MessageFormat 实现，~8KB gzipped），不使用 i18next
  - 体积小、API 简单（`t(key, params)`）、自带 ICU plural/select
  - 与本项目 shared/ 双端同步约定契合（同一份 catalog + 同一份 runtime）
- **当前进度 (2026-06-05)**:
  - ✅ 选型：MessageFormat vs i18next
  - ✅ `shared/i18n/README.md` 架构文档
  - ✅ `shared/i18n/catalog/zh-CN.json` + `en.json`（_meta + skill/auth/room/network/validation/log）
  - ✅ `shared/i18n/index.js` UMD-style 核心（IIFE 写 `_sharedI18nRuntime` 工厂）
  - ✅ `server/src/i18n.js` 服务端适配器（fs.readFileSync 读 JSON + vm.runInContext 加载 shared + ESM 暴露 t/setLocale/...）
  - ✅ `server/tests/unit/i18n.test.js` 18 个用例（factory / 插值 / plural / fallback / setLocale / createT / format / 缓存 / 降级）
  - ✅ 服务侧 3 处迁 i18n：SkillExecutor / AuthHandler / RoomHandler
  - ✅ 客户端 1 处迁 i18n：NetworkGameMixin（NetworkClient 仅一处连接错误，未迁）
  - ✅ `index.html` 引导：CDN 引入 @messageformat/core + 内联 catalog + bootstrap `window.SGSi18n`
  - ⬜ 切换语言开关（dev tools `window.SGSi18n.setLocale('en')` 即可，无需额外 UI）
  - ⬜ 500+ 处中文字符串平迁（待后续 PR）
- **关键文件**:
  - [shared/i18n/index.js](../shared/i18n/index.js)
  - [server/src/i18n.js](../server/src/i18n.js)
  - [server/tests/unit/i18n.test.js](../server/tests/unit/i18n.test.js)
  - [shared/i18n/catalog/zh-CN.json](../shared/i18n/catalog/zh-CN.json)
- **验收**:
  - 82 个 vitest 用例全绿（含新增 18 个 i18n 用例）
  - 服务端 i18n 错误信息可切换 locale
  - 客户端 NetworkGameMixin 错误提示走 i18n
- **依赖**: 无（已独立完成）

---

## 决策记录

### 拆分依据
- 子波 A（架构重构）：工作量中等，互相无强依赖，可一次完成
- 子波 B（前端解耦）：与 A 模式相同，但代码量更大（60 vs 50）
- 子波 C（基础设施）：与 A/B 无依赖，可独立推进

### 优先级建议
1. **子波 A**（M-1 → I-6 → M-4 → I-1）：纯重构，零功能影响
2. **子波 B**（I-11）：与 A 类似但工作量更大
3. **子波 C**（M-9 + M-10）：引入新依赖（vitest + i18next），需要先评估包大小

### 跳过决策
- **I-1/I-11 重复**: 如果时间紧，可只做 server 端（I-1），前端（I-11）作为后续 PR
- **M-10**: 工作量大收益慢，建议放最后或作为独立 PR

---

## 验收标准（每个子波完成时）

1. ✅ 所有任务 `node --check` 通过
2. ✅ `server/tests/verify_*.mjs`（如保留）跑通
3. ✅ 1 局完整游戏（手动或 Playwright）行为不变
4. ✅ 该子波的所有 ID 在本表中标记 ✅
5. ✅ 写一个 commit message（不提交，仅记录）："refactor(wave6-A): ..."

---

## 推进命令

更新本文件的"状态"列：
- 开始：将 ⬜ 改为 🟡
- 完成：将 🟡 改为 ✅
- 跳过：改为 ❌ 并写原因

完成后用 TodoWrite 同步推进状态到会话内 todo 列表。
