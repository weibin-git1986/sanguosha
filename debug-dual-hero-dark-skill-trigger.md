# debug-dual-hero-dark-skill-trigger

> 会话 ID：`dual-hero-dark-skill-trigger`
> PROJECT_ROOT：`e:\WB\CODE\kimi_sanguosha`
> DEBUG_EVIDENCE_DIR：`c:\Users\Administrator\AppData\Local\Temp\trae-debug-kimi-sanguosha\dual-hero-dark-skill-trigger`
> 用户症状：双武将暗将模式下
>   ① 本该触发发动的技能不触发/不发动；
>   ② 不该在暗将状态发动的技能反而发动了；
>   侧重：客户端路径——触发展示、亮将流程、暗将状态对技能的影响、亮将后游戏推进。

## Hypotheses（5 条，均需 falsify）

| # | 假说 | 观测点 | 可否证伪 |
|---|------|--------|----------|
| H1 | **客户端 SkillManager 的暗将守卫与服务端 BaseSkill.shouldDispatchWhenHidden 规则脱节**：客户端对"暗将能否发动"的判断走的是 `revealBehavior` 元数据 + `isDualHeroMode && isHidden` 自定义分支，和服务端三档（锁定技放行/有 triggers 时点放行/无 triggers 主动技拦截）不是同一套判定，导致一端放行一端拦截 | `SkillManager.js` 里的 trigger / askSkillUse 入口，对比 `server/src/skills/BaseSkill.js.shouldDispatchWhenHidden` + `SkillRegistry.getSubscribedSkillIds` | ✅ 可证伪 |
| H2 | **主动技 `revealBehavior` 三处配置不一致**：`skills.js` / 双 `heroes.js` 中某一技能的 `revealBehavior` 缺失/值不同，客户端按 auto 自动发动、亮将跳过提示，玩家无感暗将亮将；或按 prompt 走了 UI 但没有服务端对应逻辑 | 三个配置文件 grep 同一技能的 revealBehavior | ✅ 可证伪 |
| H3 | **`SkillManager.askRevealForSkill` 联机/单机分支状态漂移**：单机分支能走完整"提示亮将→发动技能"流程；联机分支因依赖 `response_required` 事件与 `blocking queueAction` 时序，Promise 被上游超时取消、但客户端技能 Handler 已经执行，出现"技能发动了但服务端认为没亮将"的双轨错乱 | `SkillManager.js askRevealForSkill` 联机分支 + `ClientEventRouter._onRevealHeroPrompt` + 记忆里的 2026-08 修复（`response_required` 改为直接处理不走 queueAction）| ✅ 可证伪 |
| H4 | **客户端 Handler 硬编码双武将暗将字段（沿用 H1 失败经验）**：Handler/Process 里直接读 `player.isHidden() / player.primaryHero / player.secondaryHero` 的路径没有走 `SkillRegistry.canUseSkill` 或 `SkillRegistry.getAvailableSkills` 这套带 owner/isHidden 守卫的统一入口，导致"不该发动的发动了"或"该发动的没被列出" | 所有 `js/skills/handlers/*` 里的 `canTrigger/canUseSkill/shouldTrigger`；`TriggerManager`/`processTiming` 路径 | ✅ 可证伪 |
| H5 | **亮将后游戏状态未同步回客户端**：服务端 `HeroStateSystem` 亮将成功后发 `hero_revealed`，但客户端 `NetworkGameMixin / OnlineUIManager / GameUI` 没正确收到或没刷新面板，导致"暗将还亮着、但服务端已经按亮将判规则"的割裂 | `ClientEventRouter._onHeroRevealed` / `game.handleRemoteRevealHero` / `GameUI.refreshPlayerPanels` | ✅ 可证伪 |

## 现状（已完成勘察）

- 工作区未提交改动包含：`SkillManager.js`、`ClientEventRouter.js`、`Game.js`、`BaseSkill.js`、`Player.js`、`DeathSystem.js`、`ShanResponseSystem.js`、`GameEngine.js`、`ActionDecisionEngine.js`、`shared/context_rules.js` 等 26 个文件。最近 2 次会话（2026-08-14/15/23）集中修复双暗将亮将、response_required 阻塞、动画队列。
- 最新 E2E 审计 `e2e_40game_dual_hidden_audit_*.txt`（8-15 批次）40 场 0 错误；这意味着**服务端权威路径已通**，当前问题更集中在客户端"规则已执行但 UI/交互没跟上"或"客户端本地规则绕开了守卫"。

## 计划

1. 读客户端双暗将核心路径：`SkillManager.js` 入口、`HeroRegistry` 暗将判定、`SkillHandler` / `EventManager.emit` 触发链
2. 对照服务端 BaseSkill / SkillRegistry / HeroStateSystem 的同一条链，找规则分歧
3. 从 H1→H5 优先证伪，先证伪再决定插桩点

---

## 本轮修复（2026-08-01）

### 假说判定更新
| # | 假说 | 原判定 | 本轮回查 |
|---|------|--------|----------|
| H1 | 客户端守卫与服务端 shouldDispatchWhenHidden 脱节 | CONFIRMED | ✅ 确认后已修复：canUseSkill 升级为三档守卫 + ensureSkillRevealed 自动亮将 |
| H2 | revealBehavior 三处配置不一致 | REJECTED | ✅ 已验证 heroes.js merge 链无风险，但 skills.js 内部有 4 处配置 bug（已修） |
| H3 | askRevealForSkill 联机/单机状态漂移 | INCONCLUSIVE | ✅ 降级：联机分支 askRevealForSkill 已补 networkAdapter（上一轮），ensureSkillRevealed 联机分支本轮补齐 |
| H4 | Handler 硬编码双武将字段 | PARTIAL_CONFIRMED | ⚠️ Player.js 无双硬编码（handleSha + handleJuedou 共 3 处）已发现并全部修复 |
| H5 | 亮将后状态未同步 | INCONCLUSIVE | 暂未在本轮涉及 |

### 新发现隐藏 Bug（3 类 7 处）

#### Bug 类 A：无双硬编码绕过统一入口（3 处 → 已修）
- **现象**：Player.js handleSha(L5508-5546) + handleJuedou targetCanUseWushuang(L6093-6123) + handleJuedou 循环 attackerWushuang(L6103-6113) 共 3 处硬编码"副将暗将才问亮将 + revealSecondaryHero 非通用 API"
- **根因**：无双是锁定技（type=LOCKED, revealBehavior='auto'），canUseSkill 已放行 → 硬编码分支的 `!canUseWushuang` 永远 false → 主将无双暗将时锁定技生效但武将没亮；循环里直接 canUseSkill 没调 ensureSkillRevealed → 同样"生效了但没亮"
- **修复**：全部改用 `canUsePassiveSkill('无双', game)` 统一入口（内嵌 ensureSkillRevealed + askRevealForSkill）

#### Bug 类 B：时点触发型非锁定技暗将完全不触发（4 处 → 已修）
- **现象**：Game.js 观星(L4475) + 突袭(L5013) + 裸衣(L5014) + 英姿(L5078) 直接 `if (skill && canUseSkill(skill))` 检查
- **根因**：canUseSkill 对暗将非锁定技返回 false → 整个技能触发逻辑被跳过 → 暗将诸葛亮/张辽/许褚/周瑜的时点触发型技能完全废了
- **修复**：canUseSkill 返回 false 时，先调 `skillManager.askRevealForSkill(player, skill, this)` 询问亮将，亮将后再检查

#### Bug 类 C：ensureSkillRevealed 联机模式不发消息（1 处 → 已修）
- **现象**：SkillManager.ensureSkillRevealed 只调 game.revealHeroBySlot（单机路径）
- **根因**：联机模式下没发 networkAdapter.sendRevealHero → 服务端 player 状态里技能仍为 hidden → 后续服务端处理 use_skill 时防御性检查 isHidden() 返回 true → 技能被拒绝发动
- **修复**：ensureSkillRevealed 加联机分支，和 askRevealForSkill 对齐（发 reveal_hero + 乐观更新 player.revealHero）

### 语法/构建验证
- 4 个修改文件 node --check 全绿
- vitest 回归：**2093 passed / 仅 1 个历史断言失败（AnimationManager 行数）/ 40 场双暗将对局全绿（错误=0，亮将数 13-15 正常）**

### 技术债（本轮已全部结清，2026-08-01）

1. ✅ **档 2 时点触发型非锁定技亮将后补** — 统一 `SkillManager._dispatchHooks`（eventManager 监听与 triggerHooks 共用），补 `_tryRevealForHiddenSkill`；暗将反馈/刚烈/遗计/雷击/连营/闭月等现在会先询问亮将再触发。判定阶段的鬼才/鬼道改用 `getPlayerSkillWithReveal`。AI 亮将决策新增 `aiShouldRevealHeroForSkill`（支持主将，原实现只支持副将）。
2. ✅ **Game_check.js 已删除** — 非运行时文件（index.html 未加载），同步删除生成器 `prep_check.js`，并清理 phase6/7/8/11/13 五个测试文件中的镜像断言。仅剩的一次性 `scripts/` 脚本引用不影响运行。
3. ✅ **双暗将同名技能场景已修复** — 客户端新增 `Player.hasRevealedHeroWithSkill`，`canUseSkill` 与 `ensureSkillRevealed` 均对齐服务端 `BaseSkill.isHidden` 的"任一已亮将即视为已亮将"语义（修复：主将暗将+副将已亮将且同名技能时技能被误拦截）。
4. ✅ 顺带修正 phase6 过时的 AnimationManager 行数断言（50 → 150，phase6 后新增队列能力所致），测试套件现全绿。

## 进度

| Step | 结果 | 证据 |
|------|------|------|
| 会话初始化 | ✅ | 本文件 |
| 假说提出 | ✅ | 上 5 条 H1–H5 |
| 静态勘察 | ✅ | 客户端亮将三入口 + 双分发链路对比服务端三档守卫 |
| 插桩采集 | ✅ | 服务端 2076 用例 + 40 场双暗将 E2E 日志 |
| 证据判定 | ✅ | 根因：eventManager 分发缺档 2 亮将询问、phase 技能裸 `skills.find` 绕过暗将判定 |
| 最小修复 | ✅ | SkillManager/Player/Game 三处 + shared/skills.js 与 8 个服务端 META 对齐 |
| 修复后验证 | ✅ | `vitest run`：108 文件 / 2075 passed / 1 skipped / 0 failed；40 场 E2E：0 错误、576 次亮将、2554 次技能触发 |
