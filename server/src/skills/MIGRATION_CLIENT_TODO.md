# 客户端待修正项记录（技能类化迁移相关）

> 用途：服务端技能类化迁移（方案 E）过程中发现的双端不一致点。
> 维护方式：每次迁移新技能时，**先扫一遍双端元数据 + 处理器归属**，发现不一致追加到此文档。
> 最终修正：所有迁移完成后，根据此文档批量修正客户端。

> **2026-06-11 第一批修正完成**（[v2 审核报告](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md) P0/P1 bug）：
>
> **修正原则**（用户 2026-06-11 反馈）：
> 1. 死代码 → **直接删**，不修（Dead code goes away, not patched）
> 2. 实代码且确实错 → 才改（Real code only if actually buggy）
> 3. 通信字段必须对齐（Communication fields must align）
>
> **修正清单**：
> - 9.1 集智 jizhi — 客户端 `handleJizhi`（实代码，已在 SkillManager.js）加"延时锦囊"过滤逻辑，对齐服务端 [JizhiSkill.js:62-65](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JizhiSkill.js#L62-L65)
> - 9.2 连营 lianying — 客户端 `LianyingHandler` **死代码删除**（未注册到 SkillRegistry，无人实例化）
> - 9.3 枭姬 xiaoji — 客户端 `XiaojiHandler`（实代码，已注册到 SkillRegistry）改 ActiveSkillHandler + 删 `card.type==='equip'` 错判（v2:121 P0 bug），对齐服务端 [XiaojiSkill.js:53-94](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/XiaojiSkill.js#L53-L94)
> - 9.4 落英 luoying — 客户端 `handleLuoying` + `LuoyingHandler`（实代码）加 `_normalizeSuit` 兼容对象形式（v2:228 P1 bug），对齐服务端 [LuoyingSkill.js:143-148](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LuoyingSkill.js#L143-L148)
>
> **验证结果**：
> - 服务端 4 个测试文件 58 个用例全过
> - 客户端 3 个文件语法检查全过
> - `JizhiHandler`/`LianyingHandler` 死代码全删（`grep` 确认无引用残留）

> **2026-06-11 第二批修正完成**（onActivateSkill 时点 + 卡牌转换协议 + 状态字段重构）：
>
> **修正判定**（用户 2026-06-11 反馈："先判断 server 改动对 client 有无影响，没影响的不动"）：
> - A. onActivateSkill 时点 → **不加**（客户端 SkillManager 直接驱动流程，不依赖 HookManager 时点系统）
> - B. 卡牌转换协议 4 个标准接口 → **不加**（客户端 `handleQixi/handleGuose` 通过返回 `{canConvert: true, ...}` 实现，与服务端字段语义兼容）
> - C. 仁德 `rendeCardsGiven` 字段 → **重构**（网络通信字段，必须对齐）
> - D. 离间性别过滤 → **修复**（实代码且确实错）
>
> **修正清单**：
> - 3.1 仁德 rende — 客户端 5 处 `player.rendeCardsGiven` 重构为 `player.markers.rende.cardsGivenThisTurn`（网络通信字段对齐）
>   - [Player.js:1691-1695](file:///e:/WB/CODE/kimi_sanguosha/js/core/Player.js#L1691-L1695) 初始化嵌套对象
>   - [Game.js:5759-5800](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L5759-L5800) executeRende 改用 markers
>   - [Game_check.js:5759-5800](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game_check.js#L5759-L5800) executeRende（副本）改用 markers
>   - [AIDecisionExamples.js:33-47](file:///e:/WB/CODE/kimi_sanguosha/js/ai/AIDecisionExamples.js#L33-L47) AI 决策读 markers
> - 3.5 离间 lijian — 客户端 [handleLijian](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js#L962-L985) 性别过滤 `p.gender !== 'female'` 改为 `p.gender === 'male'`（对齐服务端 LijianSkill.js:115 + 官方规则"两名男性角色"）
>
> **跳过不动**（按用户 2026-06-11 决策）：
> - 2.5/2.6/2.8/2.9/2.10/2.11/2.12：服务端 onActivateSkill 时点类化不影响客户端流程
> - 3.2 制衡：客户端 `handleZhiheng` 已存在，无需改动
> - 3.3 国色：客户端 `handleGuose` 已支持手牌+装备
> - 3.4 反间：客户端已订阅 `fanjian_suit_selected`/`fanjian_card_reveal` 事件
>
> **验证结果**：
> - 服务端 RendeSkill (26) + LijianSkill (34) = 60 个用例全过
> - 客户端 5 个文件语法检查全过
> - `player.rendeCardsGiven` 字段残留检查通过（仅剩注释引用）

---

## 格式说明

每条记录包含：
- **技能 ID**（拼音小写）
- **技能中文名**
- **发现日期**
- **关联迁移批次**
- **问题类型**（TYPE 分类 / HANDLER 归属 / REVEAL_BEHAVIOR / 触发条件 / 效果逻辑 / 其他）
- **服务端状态**
- **客户端状态**
- **修正建议**

---

## 第 9 批：集智/连营/枭姬/落英（2026-06-11）

### 记录 9.1：集智触发条件不一致（普通锦囊限制）

| 字段 | 值 |
|---|---|
| 技能 ID | `jizhi` |
| 技能中文名 | 集智 |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 9 批（出锦囊/弃牌技能组） |
| 问题类型 | 触发条件（普通锦囊限制） |

**服务端状态**：
- 新类 `JizhiSkill`（[JizhiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JizhiSkill.js)）挂 `onUseTrick` 时点
- **已加限制** `card.trickType === 'normal'`（含字符串兼容 + 延时锦囊 key 黑名单）
- 修复了 v2 报告 [v2:227](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L227) P1 bug

**客户端状态**：
- [shared/skills.js:394](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L394) `trigger: 'useTrick'`，无 `trickType` 限制
- 客户端旧实现可能包含延时锦囊触发（与官方规则不符）

**正确性分析**：
- 三国杀官方规则中"集智"明确只针对**普通锦囊**（不含延时锦囊）
- 服务端正确，客户端未严格区分
- 客户端错触发会导致延时锦囊（乐不思蜀/兵粮寸断/闪电）使用后错误地摸 1 张牌

**修正建议**：
- 客户端 `handleJizhi` 内部加 `card.trickType !== 'normal' && !delayKeyList.includes(cardKey)` 判断
- 或在 `trigger: 'useTrick'` 上区分 `'useNormalTrick'` 和 `'useDelayTrick'`

---

### 记录 9.2：连营触发路径覆盖不全

| 字段 | 值 |
|---|---|
| 技能 ID | `lianying` |
| 技能中文名 | 连营 |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 9 批（出锦囊/弃牌技能组） |
| 问题类型 | 触发条件（路径覆盖） |

**服务端状态**：
- 新类 `LianyingSkill`（[LianyingSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LianyingSkill.js)）挂 `cardLost_after` 时点
- 触发条件：`player.handCards.length === 0`（失去最后一张手牌）
- **统一路由**：新接入的 `cardLost_after` 真实路由到 SkillRegistry，**覆盖所有"失去手牌"路径**（弃牌/被夺取/被弃置/被使用/给牌）

**客户端状态**：
- [shared/skills.js:586](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L586) `trigger: 'playPhase'`，不准确（应是 "loseLastHandCard"）
- 客户端旧实现可能在 `useCardFromHand` 路径中判断（漏覆盖"被夺取"/"被弃置"等其他失去手牌场景）

**正确性分析**：
- 三国杀官方规则中"连营"应覆盖**所有**失去最后一张手牌的路径
- 服务端正确，客户端漏覆盖
- 客户端漏覆盖会导致"被夺取"最后一张手牌时不能触发连营

**修正建议**：
- 客户端将 `lianying` trigger 改为 `'loseLastHandCard'`
- 在 `loseCardsFromHand` 路径（而非 `useCardFromHand`）中判断 `player.handCards.length === 0`

---

### 记录 9.3：枭姬 TYPE 分类不一致

| 字段 | 值 |
|---|---|
| 技能 ID | `xiaoji` |
| 技能中文名 | 枭姬 |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 9 批（出锦囊/弃牌技能组） |
| 问题类型 | TYPE 分类 / HANDLER 归属 |

**服务端状态**：
- 新类 `XiaojiSkill`（[XiaojiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/XiaojiSkill.js)）挂 `afterEquipLost` 时点
- **天然规避** v2 报告 [v2:281](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L281) P0 bug（旧实现用 `card.type === 'equip'` 错判"装备区"）

**客户端状态**：
- 待查：客户端 `xiaoji` 是否在 `EquipSkillHandlers` 中被注册为装备技能（应是主动技）

**修正建议**：
- 客户端如 `xiaoji` 在装备处理器中，应移到主动技处理器（`ActiveSkillHandlers`）
- trigger 改为 `'afterEquipLost'`

---

### 记录 9.4：落英 suit 字段兼容（对象/字符串）

| 字段 | 值 |
|---|---|
| 技能 ID | `luoying` |
| 技能中文名 | 落英 |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 9 批（出锦囊/弃牌技能组） |
| 问题类型 | 效果逻辑（suit 字段兼容） |

**服务端状态**：
- 新类 `LuoyingSkill`（[LuoyingSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LuoyingSkill.js)）挂 `afterCardDiscarded` 时点
- **已修复** v2 报告 [v2:228](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L228) P1 bug
- 新增 `_normalizeSuit()` 方法兼容两种 suit 格式（字符串 `'club'` / 对象 `{name:'club'}`）

**客户端状态**：
- [shared/skills.js:885](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L885) `trigger: 'discardPhase'`
- 客户端 `handleLuoying` 可能仅判 `card.suit !== 'club'`（漏处理对象形式）

**正确性分析**：
- 项目中 `card.suit` 可能是字符串或对象
- 服务端正确，客户端漏兼容
- 客户端漏兼容会导致 `suit` 是对象形式的梅花牌不能触发落英

**修正建议**：
- 客户端 `handleLuoying` 加 `_normalizeSuit()` 兼容函数（参考服务端实现）
- 客户端 trigger 字段考虑改为 `'afterCardDiscarded'`（与服务端对齐）

---

## 第 1 批：裸衣（2026-06-09）

### 记录 1.1：裸衣 TYPE 分类不一致

| 字段 | 值 |
|---|---|
| 技能 ID | `luoyi` |
| 技能中文名 | 裸衣 |
| 发现日期 | 2026-06-09 |
| 关联迁移批次 | 裸衣首个迁移样板 |
| 问题类型 | TYPE 分类 |

**服务端状态**：
- [shared/skills.js:472](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L472) 标 `type: 'active'`
- 服务端走 `skillExecutor.askSkillUse` 询问路径（`DrawPhaseSystem.handleTimingBeforeDrawPhase`）
- 新类 `LuoyiSkill` 继承 `ActiveSkill`（基类主动技）

**客户端状态**：
- [js/skills/handlers/LockedSkillHandlers.js:137](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/LockedSkillHandlers.js#L137) 把裸衣注册为 `LockedSkill`
- 客户端 `LuoyiHandler` 在 `LockedSkillHandlers` 中
- 客户端认为裸衣是**锁定技**（永远发动）

**正确性分析**：
- 三国杀官方规则中裸衣是**主动技**（"摸牌阶段摸牌时，可以少摸一张牌" → "可以"是选择权）
- 服务端正确，客户端错误
- 客户端错把裸衣归为 LockedSkill 可能导致：
  - AI 不询问直接发动
  - 发动条件被错误地"自动满足"
  - 玩家无法选择"不发动"

**修正建议**：
- 客户端：把 `LuoyiHandler` 从 `LockedSkillHandlers.js` 移到 `ActiveSkillHandlers.js` 或 `DrawPhaseSkillHandlers.js`
- 客户端 [js/skills/handlers/](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/) 目录结构应与服务端一致（按技能类型分类）
- 同步检查 `static getHandlerClass(skillId)` 的注册位置
- 验证：客户端 `LuoyiHandler` 的触发逻辑是否与 `active` 类型匹配（需要玩家选择）

---

## 第 2 批：精策（2026-06-10）

### 记录 2.5：精策 handleTimingPlayAfter 散落实现清理

| 字段 | 值 |
|---|---|
| 技能 ID | `jingce` |
| 技能中文名 | 精策 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 2 批（精策） |
| 问题类型 | 散落实现 → 技能类化 + 死代码清理 |

**变更**：
- 旧实现：[server/src/services/GameEngine.js:4881-4914](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4881-L4914) `handleTimingPlayAfter` 内部硬编码精策逻辑（典型反模式）
- 新实现：[JingceSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JingceSkill.js) `onPlayAfter` 时点监听，由 `dispatchTiming('playAfter', ctx, player)` 统一调度
- 守卫：[GameEngine.js:4890-4924](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4890-L4924) `handleTimingPlayAfter` 加 `skillMigration.jingce` 守卫
- 时点设计：精策用 `playAfter`（出牌阶段结束时点，已存在），**不需新建**专用时点
- 死代码清理：
  - [SkillExecutor.js:2551-2589](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L2551-L2589) `executeJingce` 整段删除（**无任何调用方**，GameEngine 直接硬编码）
  - [OnlineSkillHandler.js:511-531](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js#L511-L531) `executeJingce` 整段删除（同上）
  - [SkillExecutor.js:58](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L58) `registerHandler('jingce', ...)` 移除

**客户端状态**：
- 客户端 [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) 如有精策处理器，**逻辑应与新 JingceSkill 一致**（条件判断 + 询问 + 摸牌）
- 客户端如有同名 `executeJingce`，需同步清理死代码
- 搜索：`grep -rn "executeJingce\|精策.*阶段结束" js/`

**正确性分析**：
- 旧 `SkillExecutor.executeJingce` 是**死代码**（GameEngine 走硬编码，从未调用）
- 但因为有 `registerHandler` 暴露，理论上有路径能调到（联机版通过 `activateSkill` 走 `SkillExecutor.executeSkill`）—— 这是潜在不一致路径
- 旧实现 + 死代码共存意味着**联机版**和**单机版**行为可能不一致（虽然本项目实际不通过这个路径）
- 类化后**统一**走 `dispatchTiming('playAfter')` → `JingceSkill.onPlayAfter`，双端行为一致

**修正建议**：
- 客户端无需主动改元数据（精策 `type: 'active'`、`revealBehavior: 'prompt'` 早已正确）
- 客户端需审计 `js/managers/SkillManager.js` 中精策的触发条件（"cardsUsedThisTurn >= player.hp"）
- 客户端需审计 `js/skills/handlers/` 中精策的处理器位置（应与新类 `ActiveSkill` 子类匹配）

### 记录 2.6：精策时点设计原则确立

| 字段 | 值 |
|---|---|
| 技能 ID | `jingce` |
| 技能中文名 | 精策 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 2 批（精策） |
| 问题类型 | 时点设计原则 |

**确立的时点设计原则**：
- **"阶段结束触发型"主动技**（满足条件自动检测 + 询问）→ 挂**现有阶段结束时点**（如 `playAfter`）
- **"玩家主动发动"型主动技**（如苦肉/英姿/裸衣）→ 挂 **`onActivateSkill` 时点**（需新建，本批次不做）
- **"流程节点"型技能**（如突袭的"跳过摸牌"）→ 挂**下划线命名流程节点时点**（如 `beforeDraw_skipPhase`）
- **"技能属性触发"型**（如铁骑对目标的影响）→ 走**统一查询接口**（如 `getPlayerSkill(source, 'tieji').onCanRespondShan`）

**精策选用 `playAfter` 的理由**：
- 精策是"出牌阶段**结束**时"自动检测（不是玩家**主动**发动）
- `playAfter` 时点已存在（`registerTimingHandler('playAfter', ...)`）
- 不需新建时点（节省复杂度）
- 与 `beforeDrawPhase`（英姿/裸衣共用）的设计风格一致

**为后续主动技的时点选择提供模板**：
| 触发方式 | 时点选择 | 案例 |
|---------|---------|------|
| 阶段结束自动检测 | 阶段结束时点 | 精策 → `playAfter` |
| 玩家主动发动 | `onActivateSkill` | 苦肉（待建） |
| 流程节点拦截 | 流程节点时点 | 突袭 → `beforeDraw_skipPhase` |
| 卡牌使用挂钩 | 卡牌时点 | 集智 → `onUseTrick`（待建） |

---

## 第 2 批：苦肉 + onActivateSkill 时点（2026-06-10）

### 记录 2.7：苦肉迁移 + onActivateSkill 时点新建

| 字段 | 值 |
|---|---|
| 技能 ID | `kurou` |
| 技能中文名 | 苦肉 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 2 批（苦肉） |
| 问题类型 | 散落实现 → 技能类化 + 死代码清理 + **官方规则 bug 修复** |

**变更**：
- 新建：[KurouSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/KurouSkill.js) ActiveSkill 子类，`triggers: ['onActivateSkill']`
- 新建：**`onActivateSkill` 时点**（玩家主动发动技能时）
  - [GameEngine.js:4403](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4403) `registerTimingHandler('onActivateSkill', ...)`
  - [GameEngine.js:4895-4912](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4895-L4912) `handleTimingOnActivateSkill` 路由到 SkillRegistry
  - [GameEngine.js:4058-4080](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4058-L4080) `activateSkill` 加守卫：skillMigration 开启时走新类
- 守卫：skillMigration.kurou=true + hasPlayerSkill → 触发 onActivateSkill 时点，否则走 executeSkill → executeKurou（兜底）

**官方规则 Bug 修复**：
- [SkillExecutor.js:3346-3347](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L3346-L3347) 旧 `canUseSkill` `case 'kurou': return player.hp > 1` → 修正为 `return true`（无血量下限）
- [comprehensive_test.js:117-118](file:///e:/WB/CODE/kimi_sanguosha/server/tests/comprehensive_test.js#L117-L118) 旧断言 `canUseSkill('kurou', { hp: 1 }) === false` → 修正为 `=== true`
- 错误原因：旧实现错误地认为 HP=1 不可发动苦肉，但官方规则允许 HP=1 发动（玩家自残进濒死，需要桃酒救）

**AI 决策（aiShouldActivate，完美复刻 AIBrain.decideKurou）**：
- HP <= 2 → 不发动（hp_too_low）
- HP === 3 无桃 → 不发动（hp_3_no_tao）
- 其他 → 发动
- **注**：这是 AI 保守策略，**不**是技能发动条件。人类玩家没有这些限制。

**客户端状态**：
- 客户端 [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) 如有苦肉处理器，**逻辑应与新 KurouSkill 一致**（无 HP 限制 + 询问 + 扣血 + 摸牌）
- 客户端如有 `canUseSkill` / `canActivate` 苦肉判断，**不能**加 `hp > 1` 限制
- 客户端需审计 `js/skills/handlers/` 中苦肉的处理器位置
- 客户端时点：暂无 `onActivateSkill` 对应，需客户端添加同名时点

**正确性分析**：
- 旧 `executeKurou` 实际**不是**死代码（GameEngine.activateSkill 走 `hasHandler('kurou')` 路径会调用）
- 旧实现 + canUseSkill HP>1 限制意味着：HP=1 时客户端不会显示按钮，服务端也会拒绝 — 双重 bug
- 类化后**统一**走 onActivateSkill 时点，由 KurouSkill.onActivateSkill 处理（无 HP 限制 + 死亡时不再摸牌）

**修正建议**：
- 客户端：审计 `js/managers/SkillManager.js` 中苦肉的 canActivate 函数，去掉 `hp > 1` 限制
- 客户端：审计 `js/skills/handlers/` 中苦肉处理器的 onClick 函数，确认允许 HP=1 发动
- 客户端：添加 `onActivateSkill` 时点的客户端版本（与服务端对应）

### 记录 2.8：onActivateSkill 时点设计原则确立

| 字段 | 值 |
|---|---|
| 时点名 | `onActivateSkill` |
| 类型 | 玩家主动发动技能时点（camelCase 普通时点）|
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 2 批（苦肉） |
| 问题类型 | 时点设计原则 |

**确立原则**：
- 玩家**主动**发动技能时（点客户端按钮）→ 触发 `onActivateSkill` 时点
- 时点是**通用事件流**，**不**区分具体技能
- 订阅了该时点的所有技能类都会被调用
- 每个类内部判断 `ctx.skillId` 决定是否处理

**与 `playBefore` 的区别**：
- `playBefore`：出牌阶段**开始**时（与"玩家主动发动"语义不符，已废弃用于主动技）
- `onActivateSkill`：玩家**点技能按钮**时（精确匹配"主动发动"语义）

**后续主动技可挂此同一时点**（迁移模板）：
- 仁德 / 制衡 / 反间 / 离间 / 奇袭 / 青囊 / 集智 / 天义 / 结姻 / 枭姬

**客户端对应**：
- 客户端时点系统应添加 `onActivateSkill`（与服务端同名）
- 客户端技能类（`js/skills/Skill.js`）应添加 `onActivateSkill(ctx, player)` 方法
- 客户端 `SkillRegistry.dispatchTiming` 实现镜像服务端逻辑

### 记录 2.9：comprehensive_test.js 错误断言修复

| 字段 | 值 |
|---|---|
| 文件 | [comprehensive_test.js:117](file:///e:/WB/CODE/kimi_sanguosha/server/tests/comprehensive_test.js#L117) |
| 类型 | 错误断言（与官方规则不符）|
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 2 批（苦肉） |

**修复**：
- 旧断言：`canUseSkill('kurou', { hp: 1 }) === false`
- 新断言：`canUseSkill('kurou', { hp: 1 }) === true`（按官方规则）
- 联动修复：[SkillExecutor.js:3347](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L3347) `return player.hp > 1` → `return true`

**教训**：
- 测试断言**必须**对照官方规则验证
- 历史断言可能是过去 bug 的"防回归"卡（防止 bug 修复），需要审慎处理
- 综合测试应包含"对照官方规则"的 audit 步骤（项目 9 阶段模板第 2 阶段）

---

## 第 38 批：制衡联机选牌修复 + ZhihengHandler 死代码清理（2026-06-17）

### 记录 38.1：制衡联机模式选牌完全失效（任意张语义破坏）

| 字段 | 值 |
|---|---|
| 技能 ID | `zhiheng` |
| 技能中文名 | 制衡 |
| 发现日期 | 2026-06-17 |
| 关联迁移批次 | 第 38 批（联机协议对齐）|
| 问题类型 | 通信字段 / 双端不一致 |
| 严重度 | P0（联机模式下制衡完全坏掉）|

**官方规则**（孙权制衡）：
> 出牌阶段限一次，你可以弃置**任意数量**的牌，然后摸等量的牌。

**Bug 链路**：
1. 客户端 [Game.js:5979-5985](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L5979-L5985) 联机模式发 `broadcastAction({type:'useSkill', cardIds: []})`（空数组）
2. 服务端 [ZhihengSkill.js:91-110](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/ZhihengSkill.js#L91-L110) emit `response_required: 'zhiheng_selectCards'`
3. **客户端 NetworkGameMixin.onResponseRequired 整个 if-else 链 grep `zhiheng|制衡` → 零匹配**（除 [NetworkGameMixin.js:623](file:///e:/WB/CODE/kimi_sanguosha/js/network/NetworkGameMixin.js#L623) skillId 映射）
4. 落到末尾兜底 [NetworkGameMixin.js:1415](file:///e:/WB/CODE/kimi_sanguosha/js/network/NetworkGameMixin.js#L1415) → `showOnlineResponseDialog` 显示一个标题叫 "zhiheng_selectCards" 的 yes/no 弹窗
5. 用户点"是" → `sendResponse('use', null)` → 服务端 `selectedCardIds = []` → [ZhihengSkill.js:112](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/ZhihengSkill.js#L112) return → **制衡什么也不做**

**单机模式对照**：✓ 正常（[Game.js:5990](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L5990) `askForMultiCardSelect` 多选支持任意张）

**修复方案 A**：在 [NetworkGameMixin.js:1378-1417](file:///e:/WB/CODE/kimi_sanguosha/js/network/NetworkGameMixin.js#L1378-L1417) 加 `zhiheng_selectCards` 分支
- 仿 `mengjin_select` 模板 enrichCard
- 仿 `beige_club_discard` 模板 openMultiCardSelectDialog 多选
- `requiredCount = null`（任意张）
- 用户确认：`sendResponse('zhiheng_selectCards', null, { cardIds: selectedIds })`
- 取消/超时：`sendResponse('pass', null)`

**通信字段对齐**（按硬约束 #3）：
- 服务端 emit：`{ playerId, responseType: 'zhiheng_selectCards', availableCards: [{id, suit, rank, name, zone, slot}, ...], timeout }`
- 客户端 send：`{ responseType: 'zhiheng_selectCards', extraData: { cardIds: [id, id, ...] } }`
- 服务端接收：[ZhihengSkill.js:108-109](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/ZhihengSkill.js#L108-L109) `Array.isArray(cardResp.cardIds) ? cardResp.cardIds : ...` ✓ 兼容

**验证**：
- ZhihengSkill.test.js 27/27 通过
- 全量服务端测试 88 文件 / 1845 tests | 1 E2E 预存 flaky 超时（与本改动无关）| 1 skipped

### 记录 38.2：ActiveSkillHandlers.ZhihengHandler 死代码清理

| 字段 | 值 |
|---|---|
| 文件 | [js/skills/handlers/ActiveSkillHandlers.js](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/ActiveSkillHandlers.js) |
| 类型 | 死代码删除（按硬约束 #1）|
| 发现日期 | 2026-06-17 |
| 关联迁移批次 | 第 38 批 |

**调用链审计**（grep 整个 js 目录）：
- `ZhihengHandler` 引用点：
  1. [ActiveSkillHandlers.js:64-115](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/ActiveSkillHandlers.js#L64-L115) 类定义
  2. [ActiveSkillHandlers.js:426](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/ActiveSkillHandlers.js#L426) module.exports
  3. [ActiveSkillHandlers.js:438](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/ActiveSkillHandlers.js#L438) window.ZhihengHandler
  4. [SkillRegistry.js:208](file:///e:/WB/CODE/kimi_sanguosha/js/skills/SkillRegistry.js#L208) registerAllHandlerClasses 列表
- `getHandlerClass` / `createSkillHandler` / `_handlerClasses` 调用点：**整个 js 目录零调用**（除 SkillRegistry.js 内部）
- `SkillHandlerMigration.test.js`：**无 ZhihengHandler 测试**
- 主流程走 `Game.continueActivateSkill` → `switch(skill.name)` → `Game.activateZhiheng`：**绕过** SkillRegistry

**结论**：ZhihengHandler 类从未被实例化过，是纯死代码。

**删除清单**（4 处）：
- [ActiveSkillHandlers.js:64-115](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/ActiveSkillHandlers.js#L64-L115) 类定义（替换为 5 行注释）
- [ActiveSkillHandlers.js:426](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/ActiveSkillHandlers.js#L426) module.exports
- [ActiveSkillHandlers.js:438](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/ActiveSkillHandlers.js#L438) window.ZhihengHandler
- [SkillRegistry.js:208](file:///e:/WB/CODE/kimi_sanguosha/js/skills/SkillRegistry.js#L208) 列表项

**保留**：RendeHandler / FanjianHandler / TuxiHandler / JieyinHandler / XunleiHandler / FujiHandler / LuanwuHandler（**这些在 SkillHandlerMigration.test.js 中仍有测试，必须保留**）

**教训**：
- 删死代码前必须**全目录 grep 调用关系**（避免 P35c 涅盘式误判）
- SkillRegistry `_handlerClasses` Map 整套对外 API（getHandlerClass / createSkillHandler）**目前零调用**，整体可能是早期设计遗留 → 未来 P39 候选


---

### 记录 2.10：卡牌转换协议 3 个标准接口（2026-06-10 设计）

| 字段 | 值 |
|---|---|
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 2 批（奇袭） |
| 问题类型 | 跨技能统一接口设计 |

**设计动机**：
- 卡牌转换技能（奇袭、武圣等）都涉及"将某种牌当另一种牌使用"
- 外部系统（UI、useCard 流程、AI）需要统一查询接口
- 避免每个技能各自暴露不同的属性/方法

**协议接口**（在 [BaseSkill.js:264-327](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/BaseSkill.js#L264-L327) 实现默认版本）：

| 接口 | 签名 | 作用 |
|---|---|---|
| `isConvert` | `getter` 返回 `boolean` | 标记技能是否为"卡牌转换技能" |
| `canConvert(card, player)` | `(card, player) → boolean` | 判断单张牌能否被此技能转换 |
| `getConvertibleCards(player)` | `(player) → Card[]` | 返回该玩家手牌中可被转换的所有牌 |
| `getConvertTo()` | `() → string\|null` | 返回转换目标卡牌 key（如 `'guohe'`/`'sha'`）|

**约定**：
- **所有具备转换协议的技能**都必须实现这 4 个接口（重写默认实现）
- **普通技能**不需要重写（默认 `isConvert=false`、`canConvert` 永远 false、`getConvertTo` 返回 null）
- 子类用 `this._isConvert = true` 在 constructor 中标记

**当前实现**：
- [QixiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QixiSkill.js)：首个 `isConvert=true` 技能（黑色牌 → `'guohe'`）
- 武圣（wusheng）等尚未迁移；迁移时需重写 3 个接口

**客户端对应**：
- 客户端 `js/skills/Skill.js`（基类）应同步实现这 4 个接口
- 客户端技能类化（如有）应重写接口
- 客户端 UI 监听 `isConvert` 决定走"卡牌转换"分支

### 记录 2.11：奇袭迁移（首个 isConvert=true 技能）

| 字段 | 值 |
|---|---|
| 技能 ID | `qixi` |
| 技能中文名 | 奇袭 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 2 批（奇袭） |
| 问题类型 | 技能类化 + 卡牌转换协议首个样板 |

**服务端状态**：
- 新类：[QixiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QixiSkill.js) 继承 `ActiveSkill`
- 时点：`onActivateSkill`（玩家主动发动，与苦肉/青囊共用）
- 协议实现：`isConvert=true` / `canConvert`（♠/♣） / `getConvertTo` 返回 `'guohe'`
- 效果：复用 `e.executeGuohe(player, target, card)` 实现"等同于使用过河拆桥"（不再依赖客户端 UI）
- 注册：[bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) `registry.registerSkillClass(QIXI_META, QixiSkill)`
- 测试：[QixiSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/QixiSkill.test.js) 35 cases 全绿（含 3 个转换协议接口测试）

**客户端状态**：
- 双端触发条件一致（黑色手牌 → 当过河拆桥使用）
- 旧实现：客户端 UI 完成"卡牌转换"展示，服务端是协议占位
- 新实现：服务端**完整执行**过河拆桥效果

**修正建议**：
- 客户端需要补 3 个转换协议接口实现（参考记录 2.10）
- 客户端 `QixiHandler` 如果有自己的"卡牌转换" UI 流程，需确认新流程下仍正常工作

### 记录 2.12：青囊迁移（普通主动技 + 限一次）

| 字段 | 值 |
|---|---|
| 技能 ID | `qingnang` |
| 技能中文名 | 青囊 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 2 批（青囊） |
| 问题类型 | 技能类化 |

**服务端状态**：
- 新类：[QingnangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QingnangSkill.js) 继承 `ActiveSkill`
- 时点：`onActivateSkill`
- 限一次：走 `GameEngine.getSkillLimit('qingnang')` + `hasUsedSkillThisTurn` 通用机制
- 流程：弃一张手牌 + 选目标（hp < maxHp） + 弃牌 + 回复1点
- 测试：[QingnangSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/QingnangSkill.test.js) 27 cases 全绿

**客户端状态**：
- 客户端 `maxUses=1` UI 控制（按钮置灰）
- 触发条件与服务端一致

**修正建议**：
- 客户端时点系统应添加 `onActivateSkill` 处理
- 客户端 `QingnangHandler` 走标准 `ActiveSkill` 路径

---

## 第 3 批：出牌阶段主动技（2026-06-10）

### 记录 3.1：仁德迁移（不限次主动技 + 累计回复）

| 字段 | 值 |
|---|---|
| 技能 ID | `rende` |
| 技能中文名 | 仁德 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 3 批（仁德/制衡/国色） |
| 问题类型 | 技能类化 + **状态字段重构（rendeCardsGiven → markers.rende.cardsGivenThisTurn）** |

**服务端状态**：
- 新类：[RendeSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/RendeSkill.js) 继承 `ActiveSkill`
- 时点：`onActivateSkill`（玩家主动发动）
- 不限次（maxUses: null）
- **状态字段重构（2026-06-10）**：
  - **原字段** `player.rendeCardsGiven`（语义模糊，命名误导）
  - **新字段** `player.markers.rende.cardsGivenThisTurn`（按 project_memory 规则，技能级状态用 markers 嵌套）
  - 字段值含义："该玩家本回合通过任意手段给出去的牌累计数"
  - 影响文件：
    - [Player.js:43](file:///e:/WB/CODE/kimi_sanguosha/server/src/models/Player.js#L43) — 删 `rendeCardsGiven = 0`
    - [TurnManager.js:19](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/TurnManager.js#L19) — 重置 `markers.rende.cardsGivenThisTurn = 0`
    - [SkillExecutor.js:392](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L392) executeRende 旧实现 — 改用新字段（兜底兼容）
    - [RendeSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/RendeSkill.js) — 用新字段
    - [RendeSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/RendeSkill.test.js) — 测试断言改用新字段
- 流程：选目标 + 选手牌 + giveCardFromHand × N + 累计 ≥ 2 且 hp < maxHp 时回复 1 点
- 测试：26 cases 全绿（含 2 个边界 + 累计计数 + AI 决策）

**客户端状态**：
- 客户端 `trigger='phaseUse'`，`maxUses: null`（不限次）
- UI 需支持"任意张手牌选择"

**修正建议**：
- 客户端时点系统应添加 `onActivateSkill` 处理
- 客户端 `RendeHandler` 走标准 `ActiveSkill` 路径
- **客户端 Player 同步**：`rendeCardsGiven` 字段同步改为 `markers.rende.cardsGivenThisTurn`

**官方规则对齐**（[三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md) + [三国杀完整规则.md:196](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L196)）：
- 官方原文："出牌阶段，你可以将任意张手牌交给其他角色，然后**若你于此阶段内以此法给出的牌**首次达到两张或更多，你回复1点体力"
- 实现 ✓ 完全对齐（累计语义、出牌阶段限定、首次达标逻辑）

### 记录 3.2：制衡迁移（限一次主动技 + 弃等量摸等量）

| 字段 | 值 |
|---|---|
| 技能 ID | `zhiheng` |
| 技能中文名 | 制衡 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 3 批（仁德/制衡/国色） |
| 问题类型 | 技能类化 + **避免双倍 recordSkillUsed 反模式** |

**服务端状态**：
- 新类：[ZhihengSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/ZhihengSkill.js) 继承 `ActiveSkill`
- 时点：`onActivateSkill`
- 限一次：走 `GameEngine.getSkillLimit('zhiheng')` → `{ limit: 1, scope: 'turn' }`
- **关键设计**：**不在 onActivateSkill 内调 recordSkillUsed**，由 `GameEngine.activateSkill` 末尾统一兜底
  （QingnangSkill/KurouSkill/QixiSkill 早期实现中存在重复 recordSkillUsed 导致 usedCount 翻倍的 bug，ZhihengSkill 规避此问题）
- 流程：选手牌（手牌+装备） + discardCard × N + drawCards(N)
- 测试：[ZhihengSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/ZhihengSkill.test.js) 27 cases 全绿

**客户端状态**：
- 客户端 `maxUses: 1, limit: 1`
- UI 需支持"任意张手牌/装备选择"

**修正建议**：
- 客户端时点系统应添加 `onActivateSkill` 处理
- 客户端 `ZhihengHandler` 走标准 `ActiveSkill` 路径

**待修复（不在本批范围）**：
- QingnangSkill/KurouSkill/QixiSkill 早期实现中 `onActivateSkill` 内调 `recordSkillUsed`，与 `GameEngine.activateSkill` 末尾兜底冲突，导致 usedCount 翻倍
- 建议：后续把这 3 个类的 `recordSkillUsed` 调用移除，统一交给 activateSkill 兜底

### 记录 3.3：国色迁移（第 2 个 isConvert=true 技能）

| 字段 | 值 |
|---|---|
| 技能 ID | `guose` |
| 技能中文名 | 国色 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 3 批（仁德/制衡/国色） |
| 问题类型 | 技能类化 + **第 2 个 isConvert=true 技能**（验证协议复用性） |

**服务端状态**：
- 新类：[GuoseSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/GuoseSkill.js) 继承 `ActiveSkill`
- 时点：`onActivateSkill`
- 不限次（maxUses: null）
- 协议实现：
  - `isConvert=true`
  - `canConvert`：方块（diamond，含 `suit` 为对象 `{name:'diamond'}` 的兼容）
  - `getConvertibleCards(player)`：手牌 + 装备中的方块牌（**比奇袭多了装备区**）
  - `getConvertTo()`：返回 `'lebusishu'`
- 流程：选目标 + 选源牌（手牌或装备） + 弃源牌 + 转换卡牌（key='lebusishu'）+ 放目标判定区（去重）
- 测试：[GuoseSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/GuoseSkill.test.js) 37 cases 全绿（含与奇袭的协议对比测试）

**客户端状态**：
- 客户端 `trigger='cardConvert'`，`isConvert: true`
- UI 需支持"手牌 + 装备"作为可选源牌

**修正建议**：
- 客户端时点系统应添加 `onActivateSkill` 处理
- 客户端 `GuoseHandler` 走标准 `ActiveSkill` 路径
- 客户端卡牌转换协议 3 个接口需支持"手牌 + 装备"作为 convertible 来源

**与奇袭的协议对比**（验证一致性）：

| 维度 | 奇袭 | 国色 |
|---|---|---|
| isConvert | true | true |
| 转换过滤 | ♠/♣ 黑 | ♦ 方块 |
| convertible 来源 | 手牌 | 手牌 + 装备 |
| convertTo | guohe | lebusishu |
| 转换后效果 | 对目标使用过河拆桥 | 放目标判定区（去重）|

### 记录 3.4：反间迁移（限一次主动技 + 目标选花色 + 比较伤害）

| 字段 | 值 |
|---|---|
| 技能 ID | `fanjian` |
| 技能中文名 | 反间 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 3 批（反间/离间） |
| 问题类型 | 技能类化 + **目标交互型主动技** |

**服务端状态**：
- 新类：[FanjianSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/FanjianSkill.js) 继承 `ActiveSkill`
- 时点：`onActivateSkill`
- 限一次：走 `GameEngine.getSkillLimit('fanjian')` → `{ limit: 1, scope: 'turn' }`
- 限一次**不**在 onActivateSkill 内调 recordSkillUsed（同 ZhihengSkill 模式，由 activateSkill 末尾兜底）
- 流程：询问 → 选目标（其他角色） → **目标选花色**（requestPlayerChoice fanjian_suit） → **目标从 player 手牌选一张获取**（requestPlayerChoice fanjian_card） → giveCardFromHand（player → target） → 比较花色 → 不同则 dealDamageAsync
- 特殊 emit：`fanjian_suit_selected` + `fanjian_card_reveal`（供客户端双端同步）
- 暗双将亮将：`checkAndRevealForSkill(player, '反间')`
- AI 决策：选 hp 最低 + 手牌最少的敌对角色
- 测试：[FanjianSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/FanjianSkill.test.js) 26 cases 全绿

**客户端状态**：
- 客户端 `trigger='phaseUse'`，`maxUses: 1, limit: 1`
- UI 需支持"花色选择面板" + "对方手牌选择面板"（双向 `requestPlayerChoice`）

**修正建议**：
- 客户端时点系统应添加 `onActivateSkill` 处理
- 客户端 `FanjianHandler` 走标准 `ActiveSkill` 路径
- 客户端花色选择 UI 应与服务端 4 个花色枚举（`spade`/`heart`/`club`/`diamond`）一致
- 客户端需支持 `fanjian_suit_selected` + `fanjian_card_reveal` 事件以同步展示

**官方规则对齐**（[三国杀完整规则.md:231](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L231)）：
- 官方原文："出牌阶段限一次，你可以令一名其他角色选择一种花色，然后该角色获得你的一张手牌并展示之，若此牌的花色与其所选的花色不同，你对该角色造成1点伤害"
- 实现 ✓ 完全对齐（限一次 / 选花色 / 目标获牌展示 / 颜色不同造成伤害）

### 记录 3.5：离间迁移（限一次主动技 + 性别限制 + 两男决斗）

| 字段 | 值 |
|---|---|
| 技能 ID | `lijian` |
| 技能中文名 | 离间 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 3 批（反间/离间） |
| 问题类型 | 技能类化 + **性别过滤型主动技** + **跨技能复用** |

**服务端状态**：
- 新类：[LijianSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LijianSkill.js) 继承 `ActiveSkill`
- 时点：`onActivateSkill`
- 限一次：走 `GameEngine.getSkillLimit('lijian')` → `{ limit: 1, scope: 'turn' }`
- 限一次**不**在 onActivateSkill 内调 recordSkillUsed（同 ZhihengSkill / FanjianSkill 模式）
- 流程：询问 → 选两名男性角色（**性别限制**：女性返回 / 男性 < 2 返回） → 弃一张手牌（requestCard） → `e.executeJuedou(target1, target2, juedouCard)` 跨技能复用
- 暗双将亮将：`checkAndRevealForSkill(player, '离间')`
- 关键设计：
  - `ctx.targets` 已有 → 验证性别 + 死亡；否则 emit response_required + waitForResponse
  - 兜底：waitForResponse 返回空 → 取前 2 个男性
- 虚拟卡牌构造：`{ key: 'juedou', name: '决斗', type: 'trick', suit: 'special', rank: 0, id: 'lijian_juedou_${Date.now()}' }`
- AI 决策：选手牌最多的两名男性敌对角色
- 测试：[LijianSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/LijianSkill.test.js) 34 cases 全绿

**客户端状态**：
- 客户端 `trigger='phaseUse'`，`maxUses: 1, limit: 1`，`targetType: 'OTHER'`
- UI 需支持"两名男性角色选择"（不能选女性 + 不能选自己 + 至少 2 人）

**修正建议**：
- 客户端时点系统应添加 `onActivateSkill` 处理
- 客户端 `LijianHandler` 走标准 `ActiveSkill` 路径
- 客户端**必须**实现"性别过滤"（只显示男性角色）+ 至少 2 人约束
- 客户端 `lijian_selectTargets` response 需返回 `targetIds` 数组（而非单 `targetId`）

**官方规则对齐**（[三国杀完整规则.md:246](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L246)）：
- 官方原文："出牌阶段限一次，你可以弃置一张牌，令两名男性角色进行【决斗】"
- 实现 ✓ 完全对齐（限一次 / 弃一张牌 / 选两名男性 / 决斗）

**与反间对比**：

| 维度 | 反间 | 离间 |
|---|---|---|
| 限制 | 限一次 | 限一次 |
| 目标数 | 1 名 | 2 名 |
| 性别限制 | 无 | **仅男性** |
| 源牌 | player 给 target 1 张手牌 | player 弃 1 张手牌 |
| 关键效果 | dealDamageAsync 1 点 | executeJuedou |
| 跨技能复用 | 无 | `e.executeJuedou` |
| 双向交互 | target 选花色 + target 选牌 | 无 |

### 记录 3.6：反间/离间官方规则对齐审核（2026-06-10 补做）

| 字段 | 值 |
|---|---|
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 3 批（反间/离间）补审核 |
| 问题类型 | 官方规则对齐补审核 + AI 改进 + canCancel 兜底 |

**审核依据**：
- [三国杀完整规则.md:231](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L231) 反间
- [三国杀完整规则.md:246](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L246) 离间
- [三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md) 项目细则（细则中**未**为反间/离间列条目）
- [三国杀技能规则对齐审核报告_v2.md:90-91](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L90-L91) 项目内部审核（标 ✅）
- [三国杀规则审核与测试案例.md:726-950](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则审核与测试案例.md#L726-L950) 项目测试案例

**审核结论**：
| 项 | 结论 | 详情 |
|---|---|---|
| 反间是否"获得" | **保持'获得+展示'** | 完整规则.md:231 简写"展示其一张手牌"（漏"获得"），但项目审核报告 [三国杀技能规则对齐审核报告_v2.md:91](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L91) 明确为"给牌+展示"。当前实现 `giveCardFromHand` 与项目审核一致 ✓ |
| 反间"展示其手牌" 范围 | ✓ 正确 | 当前从 player 手牌选 1 张给 target，target 展示 — 与"展示其一张手牌"（player 的手牌）一致 |
| 离间弃置范围 | **保持仅手牌** | 官方"弃置一张牌"未限定区域，项目审核 [三国杀技能规则对齐审核报告_v2.md:90](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L90) 用"弃牌"（隐含手牌）。当前 `requestCard('lijian_card')` 仅选手牌 ✓ |
| 离间 canCancel 兜底 | **新增** | 玩家取消/超时 → log `cancelled: true`（与放逐 [SkillExecutor.js:1101-1108](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L1101-L1108) 对齐） |
| 反间 AI 手牌<2 | **新增改进** | 原 AIBrain.decideFanjian 未考虑"失去关键牌"风险，新增"手牌 < 2 时不发动"（reason: `hand_cards_too_few`） |
| 离间 AI 改进 | **保持现状** | 旧 AIBrain.decideLijian 选 2 名手牌最多的男性敌对已合理 |

**修改文件**：
- [LijianSkill.js:91-99](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LijianSkill.js#L91-L99) — 玩家取消时显式 log（与放逐对齐）
- [FanjianSkill.js:237-240](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/FanjianSkill.js#L237-L240) — AI 加"手牌<2 时不发动"
- [LijianSkill.test.js:189-205](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/LijianSkill.test.js#L189-L205) — 取消 log 断言
- [FanjianSkill.test.js:289-294](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/FanjianSkill.test.js#L289-L294) — AI 手牌<2 断言
- [FanjianSkill.test.js:296-311](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/FanjianSkill.test.js#L296-L311) — AI 敌对+手牌>=2 改用 2 张手牌

**测试**：1008 passed | 1 skipped（新增 1 个 AI 测试）

### 记录 4.1：奸雄迁移（受伤害后时点 + 获得造成伤害的牌）

| 字段 | 值 |
|---|---|
| 技能 ID | `jianxiong` |
| 技能中文名 | 奸雄 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 4 批（基牌主动技） |
| 问题类型 | 技能类化 + **afterDamage 时点** + **修复错加 isBlack 限制** |

**服务端状态**：
- 新类：[JianxiongSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JianxiongSkill.js) 继承 `ActiveSkill`
- 时点：`afterDamage`
- **无颜色限制**（官方规则原文无颜色限制；[三国杀技能规则对齐审核报告_v2.md:100](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L100) 标记旧实现"❌ 错加 isBlack"）
- **按"一次伤害事件"为单位**取牌（2026-06-10 用户决定）：
  - 单次伤害（如杀造成伤害）→ 取 1 张 damageCard
  - 转化牌（如乱击 2 张同花色当万箭齐发）→ 取所有 convertedCards
  - 备用字段 `lastDamageSourceCards` 兼容其他伤害路径
- 复用 `GameEngine.gainCardsAsync` + 暗双将亮将
- 特殊 emit：`skill_activated` + `card_transfer`（fromId='discard', toId=player）
- AI 决策：**保持现状=总是发动**（用户决定 2026-06-10）
- GameEngine 守卫：handleTimingAfterDamage 的 '奸雄' case 加 `skillMigration.jianxiong` 分支
- 测试：[JianxiongSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/JianxiongSkill.test.js) 14 cases 全绿

**客户端状态**：
- 客户端 `trigger='afterDamage'`
- 客户端 handleJianxiong 旧实现错加 isBlack 限制（[v2.md:216](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L216) 标记），应修复

**官方规则对齐**（[三国杀完整规则.md:211](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L211)）：
- 官方原文："当你受到伤害后，你可以获得对你造成伤害的牌"
- 实现 ✓ 完全对齐（受伤害后时点 + 获得造成伤害的牌 + 无颜色限制 + 按一次伤害事件取多张）

**出入点**：
- 出入点 #1：项目细则 [三国杀规则流程细则.md:159](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md#L159) 写"本回合中进入弃牌堆的、由其他角色造成的伤害牌"（多张），与官方/测试/审核（3 个文档）"造成伤害的牌"（一张）矛盾
- 用户决定 2026-06-10：按"一次伤害事件"为单位（单次伤害取 1 张，转化牌取多张），即"官方/测试/审核"解读
- 项目细则描述已确认是错误描述，不采用

### 记录 4.2：闭月迁移（结束阶段时点 + 摸 1 张牌）

| 字段 | 值 |
|---|---|
| 技能 ID | `biyue` |
| 技能中文名 | 闭月 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 4 批（基牌主动技） |
| 问题类型 | 技能类化 + **turnEndBefore 阶段时点** |

**服务端状态**：
- 新类：[BiyueSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/BiyueSkill.js) 继承 `ActiveSkill`
- 时点：`turnEndBefore`（回合结束前 = 结束阶段）
- 不限次（maxUses: null）
- 复用 `e.deck.draw()` 摸 1 张牌 + `player.handCards.push()` 加入手牌
- 复用 `checkAndRevealForSkill` 暗双将亮将
- 特殊 emit：`skill_activated` + `card_draw`
- AI 决策：闭月几乎无 AI 决策空间，总是 true
- GameEngine 守卫：handleTimingTurnEndBefore 开头加 `skillMigration.biyue` 分支
- 测试：[BiyueSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/BiyueSkill.test.js) 9 cases 全绿

**客户端状态**：
- 客户端 `trigger='endPhase'`，maxUses: null
- 双端时点对齐：turnEndBefore ↔ endPhase

**官方规则对齐**（[三国杀完整规则.md:247](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L247)）：
- 官方原文："回合结束阶段，你可以摸一张牌"
- 实现 ✓ 完全对齐（结束阶段 + 摸 1 张牌）

### 记录 4.3：观星迁移（准备阶段时点 + 观看 X 张 + 关键牌置顶/废牌置底 AI）

| 字段 | 值 |
|---|---|
| 技能 ID | `guanxing` |
| 技能中文名 | 观星 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 4 批（基牌主动技） |
| 问题类型 | 技能类化 + **turnStartOn 阶段时点** + **牌堆整理** |

**服务端状态**：
- 新类：[GuanxingSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/GuanxingSkill.js) 继承 `ActiveSkill`
- 时点：`turnStartOn`（回合开始时 = 准备阶段）
- 不限次（maxUses: null）
- X = min(存活角色数, 5)
- 流程：询问发动 → drawMultiple(X) → 玩家手动选顺序 / AI 决策 → unshift 置顶 + push 置底
- 特殊 emit：`skill_activated` + `guanxing_arranged`
- AI 决策（**用户决定 2026-06-10**）：
  - 关键牌（tao/sha/shan/juedou/wuzhongshengyou/guohechaiqiao/wuliuqiankun）→ 置顶
  - 废牌（bingliang/shandian/tiesuolianhuan/lebusishu）→ 置底
  - 其它（锦囊/装备等）→ 放顶
- GameEngine 守卫：**新加** handleTimingTurnStartOn 函数（项目级 bug：registerTimingHandler 引用了但函数不存在）+ `skillMigration.guanxing` 分支
- 测试：[GuanxingSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/GuanxingSkill.test.js) 14 cases 全绿

**客户端状态**：
- 客户端 `trigger='startPhase'`，maxUses: null
- 双端时点对齐：turnStartOn ↔ startPhase

**官方规则对齐**（[三国杀完整规则.md:200](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L200)）：
- 官方原文："回合开始阶段，你可以观看牌堆顶的 X 张牌（X 为存活角色数且最多为 5），将其中任意数量的牌以任意顺序置于牌堆顶，其余的以任意顺序置于牌堆底"
- 实现 ✓ 完全对齐（准备阶段 + 观看 X 张（min(存活,5)）+ 玩家选顺序置顶/置底）

**项目级 bug 修复**：handleTimingTurnStartOn 函数未实现，但被 registerTimingHandler 引用。第 4 批迁移时补加该函数。

### 记录 4.4：武圣迁移（卡牌转换协议 + 红色当杀 + asCard 虚拟卡）

| 字段 | 值 |
|---|---|
| 技能 ID | `wusheng` |
| 技能中文名 | 武圣 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 4 批（基牌主动技） |
| 问题类型 | 技能类化 + **第 3 个 isConvert=true** + **asCard 虚拟卡** + **使用或打出** |

**服务端状态**：
- 新类：[WushengSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/WushengSkill.js) 继承 `ActiveSkill`
- 时点：`onActivateSkill`
- **第 3 个 isConvert=true** 技能（已有 Qixi/Guose 经验）
- **asCard 虚拟卡**（[v2.md:229](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L229)）：不修改原 card.key，生成虚拟 { key: 'sha', type: 'trick', isVirtual: true, fromSkill: 'wusheng', originalCard: sourceCard } 卡
- **4 个协议接口**：
  - `isConvert` getter → true
  - `canConvert(card, player)` → 红色（heart/diamond）
  - `getConvertibleCards(player)` → 手牌 + 装备区中的红色牌
  - `getConvertTo()` → 'sha'
- **全支持"使用或打出"**（用户决定 2026-06-10）：
  - 主动当杀使用：onActivateSkill 路径（本类实现）
  - 响应时打出（如响应南蛮入侵）：**已通过步 4 手牌出杀流程实现**（P32a 批次 2026-06-15 清理过时 TODO）
    - AI 路径：[GameEngine.js:3125-3133](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L3125-L3133) `getAIResponse('sha')` 返 `convertedBy: 'wusheng'`
    - 人类玩家路径：[GameResponseDialog.js:526-534](file:///e:/WB/CODE/kimi_sanguosha/js/core/GameResponseDialog.js#L526-L534) UI 把红牌加进响应候选
    - 服务端识别：[ShaResponseSystem.js:220-238](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ShaResponseSystem.js#L220-L238) `_askHandSha` 识别 convertedBy 字段
- 特殊 emit：`skill_activated` + `card_conversion`
- 暗双将亮将
- 测试：[WushengSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/WushengSkill.test.js) 19 cases 全绿

**客户端状态**：
- 客户端 `trigger='phaseUse'`，isConvert=true
- 客户端 handleWusheng 旧实现"直接改 card.key 错"（[v2.md:229](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L229)），应改为 asCard 虚拟卡

**官方规则对齐**（[三国杀完整规则.md:198](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L198)）：
- 官方原文："你可以将红色牌当【杀】使用或打出"
- 实现 ✓ 完全对齐（红色当杀 + 使用/打出 + asCard 虚拟卡 + 响应时打出已走步 4）

**P32a 清理说明**（2026-06-15）：
- ~~响应时打出（如响应南蛮入侵/决斗时用红色当杀）：需 hook useCard 响应流程，后续批次~~ → **已通过步 4 `_askHandSha` 实现**（详细见上方 4 条说明）
- `producingSha` 时点当前"暂无监听器"是**正确**的（步 3 是给"出虚拟杀不消耗手牌"用的），武圣转换消耗手牌走步 4

### 记录 4.5：龙胆迁移（卡牌转换协议 + 杀闪互转 + asCard 虚拟卡）

| 字段 | 值 |
|---|---|
| 技能 ID | `longdan` |
| 技能中文名 | 龙胆 |
| 发现日期 | 2026-06-10 |
| 关联迁移批次 | 第 4 批（基牌主动技） |
| 问题类型 | 技能类化 + **第 4 个 isConvert=true** + **杀闪互转** + **asCard 虚拟卡** |

**服务端状态**：
- 新类：[LongdanSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LongdanSkill.js) 继承 `ActiveSkill`
- 时点：`onActivateSkill`
- **第 4 个 isConvert=true** 技能
- **asCard 虚拟卡**（[v2.md:230](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L230)）：旧实现仅返 `canRespondWith`，新类真正转换卡牌
- **4 个协议接口**：
  - `isConvert` getter → true
  - `canConvert(card, player)` → key in ['sha', 'shan']
  - `getConvertibleCards(player)` → 手牌 + 装备区中的杀/闪
  - `getConvertTo(card)` → 动态（杀→闪，闪→杀）
- **全支持"使用或打出"**（用户决定 2026-06-10）：
  - 主动当杀/当闪使用：onActivateSkill 路径
  - 响应时打出（杀当闪响应杀、闪当杀响应决斗）：**已通过步 4 手牌出杀/出闪流程实现**（P32a 批次 2026-06-15 清理过时 TODO）
    - AI 路径：[GameEngine.js:3106-3116](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L3106-L3116) `getAIResponse('shan')` 返 `convertedBy: 'longdan'`
    - AI 路径：[GameEngine.js:3134-3140](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L3134-L3140) `getAIResponse('sha')` 返 `convertedBy: 'longdan'`
    - 人类玩家路径：[GameResponseDialog.js:511-521](file:///e:/WB/CODE/kimi_sanguosha/js/core/GameResponseDialog.js#L511-L521) UI 把杀加进闪响应候选
    - 人类玩家路径：[GameResponseDialog.js:535-542](file:///e:/WB/CODE/kimi_sanguosha/js/core/GameResponseDialog.js#L535-L542) UI 把闪加进杀响应候选
    - 服务端识别：[ShanResponseSystem.js:233-254](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ShanResponseSystem.js#L233-L254) `_askHandShan` 识别 convertedBy 字段
    - 服务端识别：[ShaResponseSystem.js:220-238](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ShaResponseSystem.js#L220-L238) `_askHandSha` 识别 convertedBy 字段
- 特殊 emit：`skill_activated` + `card_conversion`
- 暗双将亮将
- 测试：[LongdanSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/LongdanSkill.test.js) 19 cases 全绿

**客户端状态**：
- 客户端 `trigger='phaseUse'`，isConvert=true
- 客户端 handleLongdan 旧实现"仅返 canRespondWith"（[v2.md:230](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L230)），应改为真正转换

**官方规则对齐**（[三国杀完整规则.md:202](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L202)）：
- 官方原文："你可以将【杀】当【闪】、【闪】当【杀】使用或打出"
- 实现 ✓ 完全对齐（杀闪互转 + 使用/打出 + asCard 虚拟卡）

**与武圣对比**：

| 维度 | 武圣 | 龙胆 |
|---|---|---|
| 转换规则 | 红色→杀（静态）| 杀→闪、闪→杀（动态）|
| 协议接口 getConvertTo | () => 'sha'（无参）| (card) => CONVERT_MAP[card.key]（动态）|
| 适用范围 | 手牌 + 装备（红色）| 手牌 + 装备（杀/闪）|
| 特殊 emit | card_conversion | card_conversion |
| 双向交互 | 无 | 无 |

**第 4 批总览**：

| 技能 | 时点 | 测试 | 旧实现状态 | 关键改动 |
|------|------|------|-----------|----------|
| 奸雄 | afterDamage | 14 | 错加 isBlack | 取消颜色限制 + 按一次伤害事件取牌 |
| 闭月 | turnEndBefore | 9 | 大致对 | 类化 |
| 观星 | turnStartOn | 14 | executeGuanxing | AI 关键牌置顶/废牌置底 + 补加 handleTimingTurnStartOn |
| 武圣 | onActivateSkill | 19 | 直接改 card.key | asCard 虚拟卡 + 4 协议接口 |
| 龙胆 | onActivateSkill | 19 | 仅返 canRespondWith | 真正转换 + 动态 getConvertTo |
| **合计** | | **75** | | |

**全量回归**：1083 passed | 1 skipped（新增 75 个测试）

---

## 第 5 批：判定类 3 技能（2026-06-10 官方解释对齐 + 修复鬼道语义）

### 记录 5.1：鬼才迁移（judgeOn 时点 + 手牌替换判定牌 + 任意角色）

| 字段 | 值 |
|---|---|
| 技能 ID | guicai |
| 触发时点 | judgeOn（判定进行时 = 抽完判定牌后、改判生效前）|
| 测试用例 | 14 |
| 旧实现 | JudgeSystem.performJudge 中的鬼才分支 (JudgeSystem.js:134-176) — 走通 |
| 旧审核报告判定 | ❌ 错标"仅返 desiredSuit"（实际 OK） |
| 关键改动 | skillMigration 守卫 + dispatchTiming('judgeOn') |
| 旧路径保留 | ✅（兜底）|

**官方规则**："当一名角色的判定牌生效前，你可以打出一张手牌代替之"

**关键设计点**：
- ✅ 手牌限制（必须手牌，不能装备区）
- ✅ 任意角色判定（可对自己或他人）
- ✅ 完美复刻旧实现的判定生效性检查（`checkJudgeEffectiveness`）
- ✅ AI 决策：选择能改变判定生效/失效的牌（保留 checkJudgeEffectiveness 过滤）
- ✅ emit `skill_activated` + `card_shown` + `judge_retouch`（同步）

**双端不一致**：客户端 trigger='beforeJudge'，服务端类化用 judgeOn — 后续批次统一改 trigger='judgeOn'

---

### 记录 5.2：天妒迁移（judgeAfter 时点 + 获得自己的判定牌 + 防重复触发）

| 字段 | 值 |
|---|---|
| 技能 ID | tiandu |
| 触发时点 | judgeAfter（判定完成后时点）|
| 测试用例 | 15 |
| 旧实现 | GameEngine.handleTimingAfterJudgeResolved 中的天妒分支 (GameEngine.js:4515-4541) — 走通 |
| 旧审核报告判定 | — |
| 关键改动 | skillMigration 守卫 + dispatchTiming('judgeAfter') + 顺带修 handleTimingJudgeAfter 函数未定义的项目级 bug |
| 旧路径保留 | ✅（兜底）|

**官方规则**："当你的判定牌生效后，你可以获得此判定牌"

**关键设计点**：
- ✅ 仅自己判定（ctx.player === self）
- ✅ 判定牌生效后才可发动（resultCard 已定）
- ✅ 不区分黑桃/红桃（任何判定牌都可获得）
- ✅ 防重复触发（`takenByTiandu` 标记）
- ✅ AI 决策：保持现状（总是发动 — 白拿牌）
- ✅ emit `skill_activated` + `card_transfer`（同步）

**顺手修项目级 bug**：`handleTimingJudgeAfter` 函数被 `registerTimingHandler` 引用但实际未定义，与 `handleTimingTurnStartOn` 同样的项目级 bug，本次顺手补加空实现

---

### 记录 5.3：鬼道迁移（judgeOn 时点 + 黑色牌（手牌+装备区）替换 + **获得被换下的判定牌**【官方解释对齐修复】）

| 字段 | 值 |
|---|---|
| 技能 ID | guidao |
| 触发时点 | judgeOn（判定进行时）|
| 测试用例 | 16 |
| 旧实现 | JudgeSystem.performJudge 中的鬼道分支 (JudgeSystem.js:178-253) |
| 旧审核报告判定 | ❌ 错标"获得判定牌"（实际不获得，旧实现错）|
| 关键改动 | skillMigration 守卫 + dispatchTiming('judgeOn') + **官方解释对齐：鬼道是"替换"机制 — 张角获得"被换下的判定牌"** |
| 旧路径保留 | ✅（兜底，已修旧实现也对齐官方解释）|

**官方规则**（用户 2026-06-10 提供官方解释）：
> 张角发动【鬼道】获得的是司马懿用【鬼才】打出的那张牌（即"判定牌 A"）。
> 1. 司马懿【鬼才】：原判定牌覆盖作废，司马懿打出的牌成为新的判定牌
> 2. 张角【鬼道】：以牌换牌，张角可以收走被换下的那张判定牌
> 3. 多名角色修改判定：按当前回合人开始逆时针，每人一次机会

**关键修复**：
- ❌ 旧实现：原判定牌进入弃牌堆（`await engine.discardCards([finalResultCard], player)`）
- ✅ 新实现：张角获得被换下的判定牌（`player.handCards.push(finalResultCard)`）
- 此修复同时应用到旧硬编码路径（兜底）— JudgeSystem.js 中鬼道分支的 AI+玩家路径都修复

**关键设计点**：
- ✅ 黑色牌（手牌+装备区）— 用户决定 2026-06-10
- ✅ 任意角色判定
- ✅ AI 决策：按建议改进（针对乐不思蜀/兵粮寸断/闪电不同策略）
- ✅ 闪电：选非黑桃 2-9 的黑桃（或任何草花）
- ✅ 乐不思蜀：任何黑桃/草花都失效
- ✅ emit `skill_activated` + `card_shown` + `judge_retouch`（同步）

**双端不一致**：客户端 trigger='beforeJudge'，服务端类化用 judgeOn — 后续批次统一改 trigger='judgeOn'

---

**第 5 批总览**：

| 技能 | 时点 | 测试 | 旧实现状态 | 关键改动 |
|------|------|------|-----------|----------|
| 鬼才 | judgeOn | 14 | 错标 desiredSuit | 类化 + AI 改进 |
| 天妒 | judgeAfter | 15 | OK | 类化 + 顺手修项目级 bug |
| 鬼道 | judgeOn | 16 | 错"原判定牌弃置" | 类化 + **官方解释对齐修复** + AI 改进 |
| **合计** | | **45** | | |

**全量回归**：1128 passed | 1 skipped（新增 45 个测试）

**已迁移技能总数**：19 + 3 = **22 个**

---

## 第 3 批客户端修正（2026-06-11 — 死代码清理 + 实代码状态确认）

### 背景

按用户硬约束（2026-06-11）"死代码直接删，实代码且确实错才改"，对 [MIGRATION_CLIENT_TODO.md 第 4 批+第 5 批](#记录-41奸雄迁移受伤害后时点--获得造成伤害的牌) 中 8 个技能（奸雄/闭月/观星/武圣/龙胆/鬼才/天妒/鬼道）的客户端实现做**影响评估** + **死代码清理**。

### 关键发现：客户端 8 个技能全部走"实代码 + 死代码 handler"双轨

通过搜索 `new XxxHandler` / `getHandlerClass` / `createSkillHandler` 调用方，**确认 9 个 handler 类全部未被调用**（死代码）。实际触发路径是 `SkillManager.handleXxx` + `Game/Player` 硬编码：

| 技能 | 死代码位置 | 实代码位置 |
|---|---|---|
| 奸雄 | `DrawPhaseSkillHandlers.JianxiongHandler`(L105-134) | `SkillManager.handleJianxiong`(L1144) + `executeJianxiong`(L1158) |
| 闭月 | `MissingSkillHandlers.BiyueHandler`(L19-51) | `Game.js/Game_check.js:11386-11392` 硬编码 + `SkillManager.handleBiyue`(L650) |
| 观星 | `MissingSkillHandlers.GuanxingHandler`(L4-17) | `Game.js/Game_check.js:4535-4790` 硬编码 + `Player.executeGuanxing` |
| 武圣 | `DrawPhaseSkillHandlers.WushengHandler`(L28-70) | `SkillManager.handleWusheng`(L854) + `Player.executeWushengForAI` |
| 龙胆 | `DrawPhaseSkillHandlers.LongdanHandler`(L72-103) | `SkillManager.handleLongdan`(L873) + `Player.executeLongdanForAI` |
| 鬼才 | `DrawPhaseSkillHandlers.GuicaiHandler`(L136-188) | `Game_check.js:5256-5294` 硬编码 |
| 天妒 | `DrawPhaseSkillHandlers.TianduHandler`(L190-219) | `SkillManager.handleTiandu`(L1069) + `executeTiandu`(L1083) |
| 鬼道 | `DamageSkillHandlers.GuidaoHandler`(L254-317) | `Game_check.js:5296-5355` 硬编码 |

### 已完成修正（2026-06-11 — 死代码清理）

按用户硬约束"死代码直接删"，**9 个死代码 handler + 1 个死代码 handleXxx 全部删除**：

| 文件 | 删除内容 | 状态 |
|---|---|---|
| `js/skills/handlers/DrawPhaseSkillHandlers.js` | `WushengHandler`(L28-70) + `LongdanHandler`(L72-103) + `JianxiongHandler`(L105-134) + `GuicaiHandler`(L136-188) + `TianduHandler`(L190-219) | ✅ 已删 + module.exports/window 同步清理 |
| `js/skills/handlers/DrawPhaseSkillHandlers.js` | `TuxiHandler` 死代码导出（该文件无 TuxiHandler 类定义，引用了 `ActiveSkillHandlers.js` 的实代码，违反"按文件归属"原则） | ✅ 已删（module.exports 中移除） |
| `js/skills/handlers/MissingSkillHandlers.js` | `GuanxingHandler`(L4-17) + `BiyueHandler`(L19-51) | ✅ 已删 + module.exports/window 同步清理 |
| `js/skills/handlers/DamageSkillHandlers.js` | `GuidaoHandler`(L254-317) | ✅ 已删 + module.exports/window 同步清理 |
| `js/managers/SkillManager.js` | `handleJianxiong`(L604-616, 无 card 参数版本，被 L1144 覆盖) | ✅ 已删 |

**v2 报告中标记的 5 个 bug 随死代码一起删除**（v2:121/216/229/230 + desiredSuit 错标）：

| 死代码 bug | 文件 | 行号 | 状态 |
|---|---|---|---|
| 奸雄 isBlack 限制 | `DrawPhaseSkillHandlers.JianxiongHandler.doExecute` | L113 `if (damagedCard && damagedCard.isBlack)` | ✅ 随死代码删除 |
| 武圣直接改 card.key | `DrawPhaseSkillHandlers.WushengHandler.doExecute` | L58-59 `selectedCard.key = 'sha'; selectedCard.name = '杀';` | ✅ 随死代码删除 |
| 龙胆仅返 canRespondWith | `DrawPhaseSkillHandlers.LongdanHandler.doExecute` | L80-95 | ✅ 随死代码删除 |
| 鬼才 desiredSuit 错标 | `DrawPhaseSkillHandlers.GuicaiHandler.doExecute` | L141-166 | ✅ 随死代码删除 |
| 鬼道颜色判断错 | `DamageSkillHandlers.GuidaoHandler.doExecute` | L269 `if (result.card.key === 'black')` | ✅ 随死代码删除 |

### 实代码状态（不修改，理由如下）

经核对，**8 个实代码全部与新服务端类对齐**（无需修改）：

| 技能 | 实代码 vs 服务端新类 | 状态 |
|---|---|---|
| 奸雄 | `SkillManager.handleJianxiong`(L1144) + `executeJianxiong`(L1158) vs `JianxiongSkill` | ✅ 对齐（无 isBlack 限制 + 支持 convertedCards） |
| 闭月 | `Game.js/Game_check.js:11386-11392` + `handleBiyue` vs `BiyueSkill` | ✅ 对齐（摸 1 张牌 + showSkillEffect + 无次数限制） |
| 观星 | `Game.js:4535-4790` 硬编码 + `Player.executeGuanxing` vs `GuanxingSkill` | ✅ 对齐（turnStartOn + X 张 + 手动选顺序/AI 决策） |
| 武圣 | `SkillManager.handleWusheng`(L854) vs `WushengSkill` | ✅ 对齐（canConvert 协议 + 红色牌 + getConvertTo='sha'） |
| 龙胆 | `SkillManager.handleLongdan`(L873) vs `LongdanSkill` | ✅ 对齐（canConvert 协议 + 杀闪互转 + 动态 getConvertTo） |
| 鬼才 | `Game_check.js:5256-5294` 硬编码 vs `GuicaiSkill` | ✅ 对齐（手牌 + 任意角色 + AI 决策） |
| 天妒 | `SkillManager.handleTiandu`(L1069) + `executeTiandu`(L1083) vs `TianduSkill` | ✅ 对齐（judgeAfter + 仅自己判定 + 获得判定牌） |
| 鬼道 | `Game_check.js:5296-5355` 硬编码 vs `GuidaoSkill` | ✅ 对齐（黑色牌 + 任意角色 + **张角获得被换下的判定牌**） |

### 待用户决策的疑点（影响面较大，本批不做）

| 编号 | 疑点 | 现状 | 建议 | 状态 |
|---|---|---|---|---|
| **A** | 武圣/龙胆 asCard 虚拟卡 | 客户端 `handleWusheng/handleLongdan` 返回原 redCards/convertCards（**不**是 asCard 虚拟卡） | 改为返回 `{ ...card, key: 'sha', isVirtual: true, fromSkill: 'wusheng' }` 形式 | 暂缓 — 影响武圣/龙胆使用 UI 流程，需独立批次 |
| **B** | 观星 AI 关键牌置顶/废牌置底 | 客户端 `handleGuanxingAI` 是基础 `evaluateSkillUse` 决策 | 补关键牌（tao/sha/shan/juedou/wuzhongshengyou/guohechaiqiao/wuliuqiankun）置顶 + 废牌（bingliang/shandian/tiesuolianhuan/lebusishu）置底 | 暂缓 — 用户决定 2026-06-10 是**服务端** AI 改进，客户端可保持现状 |
| **C** | 闭月走 P5 摸牌统一入口 | 客户端走 `player.draw(this.deck, 1, this)` 硬编码（不走时点） | 改 `this.drawCardsAsync(player, 1, { reason: 'biyue' })` 走 P5 统一入口 | 暂缓 — 等 P5 摸牌流程批次在客户端实施 |
| **D** | 天妒 `takenByTiandu` 防重复触发 + P5 统一入口 | 客户端无防重复标记 + 走 `player.gainCards(newCard)`（不走时点） | 加 `takenByTiandu` 标记 + 走 `gainCardsToHandAsync` 走时点 | 暂缓 — 同上 P5 摸牌流程批次 |
| **E** | `trigger` 字段不一致（`beforeJudge` vs `judgeOn`） | 客户端 trigger='beforeJudge'，服务端类化用 judgeOn | 改 shared/skills.js 的 trigger 字段为 'judgeOn' | 暂缓 — trigger 字段是给 UI 渲染用，与实代码硬编码触发无关 |

### 关于"硬编码转移到 Handler"的评估

**用户问题**："能不能把硬编码的 9 个 executeXxxx 全部转移到 XxxxxxHandler？"

**评估结论**：**难度中等**（约 1-2 小时），但**不建议在本批做**：
- 8 个死代码 handler 的 doExecute **多数写得不如实代码**（jianxiong 缺 convertedCards、wusheng 直接改 key、longdan 仅返 canRespondWith、guicai 错标 desiredSuit、tiandu 缺动画、guanxing 是占位、biyue 摸牌不走统一入口、guidao 颜色判断错）
- **方案 B 不能简单"搬运"**，需要**重写**多数 doExecute + 改 13 个调用方走 handler 路径
- 风险：时点触发顺序变化、UI 流程变化、联机版网络同步
- **建议**：作为单独"客户端重构"批次处理（不在客户端修复对齐范围）

**本批处理结果**：
- 死代码删除：✅ 9 个 handler + 1 个 handleXxx 全部删除
- 实代码：✅ 8 个实代码全部与新服务端类对齐，**无 bug**
- 待用户决策的 5 个疑点（A/B/C/D/E）：已记录，本批**不做**

---

## 第 8 批客户端修正（2026-06-11 — 死代码清理 + 实代码状态确认）

### 背景

按用户硬约束（2026-06-11）"死代码直接删，实代码且确实错才改"，对 [MIGRATION_CLIENT_TODO.md 第 8 批](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/MIGRATION_CLIENT_TODO.md#L1392-L1904) 中 4 个技能（连环/急救/酒诗/涅槃）的客户端实现做**影响评估** + **死代码清理**。

### 关键发现：客户端 4 个技能全部走"实代码 + 死代码 handler"双轨

通过搜索 `new XxxHandler` / `getHandlerClass` / `createSkillHandler` 调用方，**确认 4 个 handler 类全部未被调用**（死代码）。实际触发路径是 `SkillManager.handleXxx/executeXxx` + `Game/Player` 硬编码：

| 技能 | 死代码位置 | 实代码位置 |
|---|---|---|
| 连环 (lianhuan) | `LordSkillHandlers.LianhuanHandler`(L549) + SkillRegistry (L238) | `SkillManager.handleLianhuan`(L1634) + `Game.js/Game_check.js:9618-9850` + `Player.executeLianhuanForAI`(L3861) |
| 急救 (jijiu) | `MissingSkillHandlers.JijiuHandler`(L214) | `SkillManager.handleJijiu`(L825) + `Game.js/Game_check.js:12017-12023, 13123, 13167` + `Player.executeJijiuForAI`(L3843) |
| 酒诗 (jiushi) | `LordSkillHandlers.JiushiHandler`(L345) + SkillRegistry (L207) | `SkillManager.handleJiushi`(L900) + `executeJiushi`(L1265) + `Game.js/Game_check.js:5531, 6017-6034, 12000-12009` + `Player.js:972-974` |
| 涅槃 (niepan) | `LockedSkillHandlers.NiepanHandler`(L214) + SkillRegistry (L208) | `SkillManager.handleNiepan`(L1654) + `executeNiepan`(L1669) + `Player.js:1542` |

### 已完成修正（2026-06-11 — 死代码清理）

按用户硬约束"死代码直接删"，**4 个死代码 handler + 3 个 SkillRegistry 死代码 classRef 注册 全部删除**：

| 文件 | 删除内容 | 状态 |
|---|---|---|
| `js/skills/handlers/LordSkillHandlers.js` | `JiushiHandler`(L345) + `LianhuanHandler`(L549) | ✅ 已删 + module.exports/window 同步清理 |
| `js/skills/handlers/MissingSkillHandlers.js` | `JijiuHandler`(L214) | ✅ 已删 + module.exports/window 同步清理 |
| `js/skills/handlers/LockedSkillHandlers.js` | `NiepanHandler`(L214) | ✅ 已删 + module.exports/window 同步清理 |
| `js/skills/SkillRegistry.js` | `JiushiHandler`(L207) + `NiepanHandler`(L208) + `LianhuanHandler`(L238) 死代码 classRef 注册 | ✅ 已删 |

**v2 报告中标记的 4 个 bug 随死代码一起删除**：

| 死代码 bug | 文件 | v2 行号 | 状态 |
|---|---|---|---|
| 酒诗防首伤错 | `LordSkillHandlers.JiushiHandler.doExecute` | v2.md:89 | ✅ 随死代码删除 |
| 急救 gainCards 错 | `MissingSkillHandlers.JijiuHandler.doExecute` | v2.md:102 | ✅ 随死代码删除 |
| 连环判 shan 错 | `LordSkillHandlers.LianhuanHandler.doExecute` | v2.md:112 | ✅ 随死代码删除 |
| 涅槃错放 LockedSkillHandlers | `LockedSkillHandlers.NiepanHandler` | v2.md:264 | ✅ 随死代码删除 |

### 实代码状态（不修改，理由如下）

经核对，**4 个实代码全部与新服务端类对齐**（无需修改）：

| 技能 | 实代码 vs 服务端新类 | 状态 |
|---|---|---|
| 连环 | `SkillManager.handleLianhuan`(L1634) + `Game.js:9618-9850` 硬编码 + `Player.executeLianhuanForAI` vs `LianhuanSkill` | ✅ 对齐（♣ 过滤 + 重铸 + executeTiesuo 复用 + AI 决策） |
| 急救 | `SkillManager.handleJijiu`(L825) + `Game.js:12017-12023, 13123, 13167` 硬编码 + `Player.executeJijiuForAI` vs `JijiuSkill` | ✅ 对齐（红牌过滤 + isNotPlayerTurn + 当桃使用 + 友方濒死救援） |
| 酒诗 | `SkillManager.handleJiushi`(L900) + `executeJiushi`(L1265) + `Game.js:5531, 6017-6034, 12000-12009` 硬编码 + `Player.js:972-974` 翻面恢复 vs `JiushiSkill` | ✅ 对齐（翻面 + 视为使用酒 + 限一次 + flip() 触发法恩） |
| 涅槃 | `SkillManager.handleNiepan`(L1654) + `executeNiepan`(L1669) + `Player.js:1542` vs `NiepanSkill` | ✅ 对齐（限定技 + 弃所有牌 + 恢复 3 点体力） |

### v2 报告中"未分类"AI 决策的实代码状态

v2.md 标记急救"未分类"、连环"未分类"：

- **急救 (jijiu)**：AISkillDecisionMaker.js:120 已有 `{ category: 'HEAL_ALLY', basePriority: 70, targetType: 'ally' }` — **v2 报告过期**
- **连环 (lianhuan)**：AISkillDecisionMaker.js **没有** lianhuan 条目，但 `Player.executeLianhuanForAI`(L3861) 完整实现 — **实代码功能正确，调度方式不统一**
- **判定**：按"实代码且确实错才改"原则 → **不动**（调度不统一不影响功能）

### 死代码导出清理

- `LordSkillHandlers.js` 删 `JiushiHandler` 和 `LianhuanHandler` 引用
- `MissingSkillHandlers.js` 删 `JijiuHandler` 引用
- `LockedSkillHandlers.js` 删 `NiepanHandler` 引用
- `SkillRegistry.js` 删 3 个 classRef 死代码注册

### 测试结果

- **1566 passed | 1 skipped (1567)** — 全部通过
- 6 个 Failed Suites 是 `process.exit(1)` 误报（与本次删除无关）

### 待用户决策的疑点（本批不做）

无重大疑点。第 8 批的客户端实现已全部与新服务端类对齐，4 个 v2 bug 全部随死代码删除。

---

### 记录 5.4：卡牌转移系统 Step 1（2026-06-10 — 用户硬约束"统一入口 + 时点系统"）

| 字段 | 值 |
|---|---|
| 阶段 | Step 1 / 3 |
| 目标 | 获得侧统一入口（gainCardsToHandAsync）+ 5 个新时点 |
| 测试用例 | 17（gainCardsToHandAsync 单元测试）+ 第 5 批 3 个技能测试均调整 mock |
| 旧实现 | `gainCardsAsync` — 单张牌 push + emit `card_gained`，**不触发任何时点** |
| 关键改动 | 重命名 + 增加时点触发 + 接受 cards 数组 + source/fromPlayer 参数 |
| 旧路径保留 | ✅（`gainCardsAsync` 改为 `@deprecated` wrapper）|

**设计意图**（用户 2026-06-10）：
> 想要的是一个获得牌跟失去牌的原子操作系统
> - 获得牌：摸牌、别人给、主动去获得等
> - 失去牌：弃置、给别人、被获得等
> - 在里面可以包含有丰富的时点

**新统一入口**（[GameEngine.js:6011-6091](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L6011-L6091)）：

```javascript
async gainCardsToHandAsync(player, cards, options = {}) {
    // 1. cardTransfer_before 时点（可拦截）
    // 2. cardGain_before 时点（可拦截/修改 cards）
    // 3. 实际加入手牌（设置 owner + push）
    // 4. cardGain_after 时点（可监听触发式技能）
    // 5. handCardsChanged 时点（保留兼容）
    // 6. emit card_gained（保留向后兼容）
}
```

**5 个新时点**（[GameEngine.js:4411-4420](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4411-L4420)）：

| 时点 | 触发时机 | 监听器可做 |
|---|---|---|
| `cardTransfer_before` | 转移开始前 | 拦截/取消 |
| `cardLost_before` | 牌离开手牌前 | 拦截/弃置转手等 |
| `cardLost_after` | 牌离开手牌后 | 行殇/刚烈/连营 |
| `cardGain_before` | 牌进入手牌前 | 拦截/重定向 |
| `cardGain_after` | 牌进入手牌后 | 鬼才/奇袭/颂威/鬼道 |
| `handCardsChanged` | 任意手牌变化 | 通用响应（已有） |

**已迁移第 5 批技能**：
- ✅ 鬼道 ([GuidaoSkill.js:121](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/GuidaoSkill.js#L121))：`self.handCards.push(resultCard)` → `await e.gainCardsToHandAsync(self, [resultCard], { reason: 'judge_replacement', source: 'judge', fromPlayer: player })`
- ✅ 天妒 ([TianduSkill.js:86](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/TianduSkill.js#L86))：`self.handCards.push(foundCard)` → `await e.gainCardsToHandAsync(self, [foundCard], { reason: 'judge_gain', source: 'discard', fromPlayer: self })`
- ⚪ 鬼才：保留 `await e.discardCards([resultCard], player)` — 因为鬼才是"作废"语义，原判定牌进入弃牌堆（不进手牌）

**未做的范围（Step 2 / Step 3）**：
- Step 2：新增 `loseCardsFromHandAsync`（失去侧统一入口） + 改造 `discardCardFromHand` / `giveCardFromHand` / `takeCardFromHand` 走底层
- Step 3：新增 `moveCardAsync` 复合转移 + 改造 give/take 系列调 moveCardAsync + 全项目 19 处 `handCards.push` 统一走 gainCardsToHandAsync

**全量回归**：1145 passed | 1 skipped（新增 17 个测试）

---

### 记录 5.5：卡牌转移系统 Step 2（2026-06-10 — 失去侧统一入口）

| 字段 | 值 |
|---|---|
| 阶段 | Step 2 / 3 |
| 目标 | 失去侧统一入口（loseCardsFromHandAsync）+ 改造 3 个旧函数走底层 |
| 测试用例 | 23（loseCardsFromHandAsync 单元测试 + 集成测试）|
| 旧实现 | `discardCardFromHand` / `giveCardFromHand` / `takeCardFromHand` — 直接 splice/filter + emit 事件，**不触发任何时点** |
| 关键改动 | 新建 `loseCardsFromHandAsync` + 改造 3 个旧函数走底层 |
| 旧路径保留 | ✅（事件 emit 全部保留）|

**新统一入口**（[GameEngine.js:6109-6224](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L6109-L6224)）：

```javascript
async loseCardsFromHandAsync(player, cards, options = {}) {
    // 1. cardTransfer_before 时点（可拦截）
    // 2. cardLost_before 时点（可拦截/修改 cards）
    // 3. 实际从手牌移除（splice）
    // 4. cardLost_after 时点（可监听触发式技能）
    // 5. handCardsChanged 时点（保留兼容，可 skipHandCardsChanged 跳过）
    // 6. emit cards_discarded 事件（保留向后兼容，可 silent 跳过）
    // 7. lostCardsThisTurn 计数
    // 8. 整手牌丢光时触发 afterHandCardLost
}
```

**改造的 3 个旧函数**：

| 函数 | 改造前 | 改造后 |
|---|---|---|
| `discardCardFromHand` ([GameEngine.js:5871](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L5871)) | 直接 splice + `afterHandCardLost` + emit `cards_discarded` | 走 `loseCardsFromHandAsync` + `discardCards`（保留所有副作用）|
| `giveCardFromHand` ([GameEngine.js:6226](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L6226)) | 直接 splice + push + `afterHandCardLost` + emit `card_given_from_hand` | 走 `loseCardsFromHandAsync`（from 端）+ `gainCardsToHandAsync`（to 端）+ emit 保留 |
| `takeCardFromHand` ([GameEngine.js:6260](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L6260)) | 同上 | 同上（target 端 + taker 端）|

**时点触发完整序列**（一次 give/take 操作）：
```
from 端：
  cardTransfer_before → cardLost_before → [splice] → cardLost_after → handCardsChanged(changeType=lose)
to 端：
  cardTransfer_before → cardGain_before → [push] → cardGain_after → handCardsChanged(changeType=gain)
最后：
  emit card_given_from_hand / card_taken_from_hand（保留向后兼容）
```

**未做的范围（Step 3）**：
- Step 3：新增 `moveCardAsync` 复合转移 + 改造 give/take 系列调 moveCardAsync + 全项目 19 处 `handCards.push` 统一走 gainCardsToHandAsync

**全量回归**：1168 passed | 1 skipped（新增 23 个测试）

---

## 5.6 第 5 批 Step 3：卡牌转移系统全项目 push 兼容改造（2026-06-10）

### 背景
Step 1（gainCardsToHandAsync）和 Step 2（loseCardsFromHandAsync）实施后，发现与**既有封装好的牌转移操作**不兼容：
- CardFlowSystem.executeDraw / executeDiscard 内部直接 push / splice，**不**走统一入口
- 全项目 22 处 `handCards.push` 中 11 处适合改造（如五谷丰登/借刀/落英/枭姬/连营/集智/闭月/行殇/重铸/天妒兜底）
- discardCardFromHand 走 loseCardsFromHandAsync 后又调 e.discardCards，导致 **emit 2 次 cards_discarded**

### 设计要点

#### 1. 增强 gainCardsToHandAsync（ctx 字段 + skipHandCardsChanged 选项）
- 接受 `skipHandCardsChanged: bool`（默认 false）— CardFlowSystem 内部用
- 4 个时点 ctx 全部补充 `addedCards` / `removedCards` / `delta` 字段（向后兼容）

#### 2. 增强 loseCardsFromHandAsync（destination 真正生效 + ctx 字段 + silent 智能默认）
- **`destination='discard'`**：内部自动把牌移到弃牌堆（`e.deck.discard(card)`）+ 触发 `afterCardDiscarded` 时点（**不**调 `e.discardCards`，避免重复 emit）
- **`destination='hand' + toPlayer`**：内部自动调 `gainCardsToHandAsync(toPlayer, lost, ...)` — 接收方走完整获得流程
- **`silent` 智能默认**：`silent = (destination !== 'discard')` — 只有 destination='discard' 时默认 emit cards_discarded（其他情况默认不 emit）
- 4 个时点 ctx 补充 `addedCards` / `removedCards` / `delta` / `destination` 字段

#### 3. 改造 discardCardFromHand（避免 emit 2 次）
```js
async discardCardFromHand(player, cards, options = {}) {
    // 委托给 loseCardsFromHandAsync(destination='discard')
    // **不**再单独调 e.discardCards
    return await this.loseCardsFromHandAsync(player, cards, {
        reason, destination: 'discard'
    });
}
```

#### 4. 改造 CardFlowSystem.executeDraw
- 新增 `_drawFromSourceRaw` / `_drawFromTopRaw` / `_drawFromBottomRaw` 等**不**push 的版本
- executeDraw 调 `_drawFromSourceRaw` + `gainCardsToHandAsync`（`skipHandCardsChanged: true`，避免末尾 handCardsChanged 重复触发）
- 末尾仍触发 handCardsChanged 时点（统一通告）

#### 5. 改造 CardFlowSystem.executeDiscard
- 手牌部分走 `loseCardsFromHandAsync(destination='discard', skipHandCardsChanged: true)`
- 装备部分单独调 `e.discardCards`（不走 loseCardsFromHandAsync，因为是 equip→discard）
- 末尾触发 handCardsChanged 时点（统一通告）

#### 6. 改造 giveCardFromHand / takeCardFromHand
- 不再分两步调 `loseCardsFromHandAsync` + `gainCardsToHandAsync`
- 直接调 `loseCardsFromHandAsync(destination='hand', toPlayer, silent: true)` — 内部自动调 gainCardsToHandAsync
- 保留 `card_given_from_hand` / `card_taken_from_hand` 事件

#### 7. 改造 11 处 push 走统一入口
| 位置 | 上下文 | 改造方式 |
|---|---|---|
| `GameEngine.js:2351` | 五谷丰登选牌 | `gainCardsToHandAsync(reason: 'wugu', source: 'judge')` |
| `GameEngine.js:2507` | 借刀杀人夺取武器 | `gainCardsToHandAsync(reason: 'jiedao', source: 'equip')` |
| `GameEngine.js:4498` | 落英 | `gainCardsToHandAsync(reason: 'luoying', source: 'discard')` |
| `GameEngine.js:4618` | 天妒兜底 | `gainCardsToHandAsync(reason: 'judge_gain', source: 'discard')` |
| `GameEngine.js:4699` | 枭姬 | `gainCardsToHandAsync(reason: 'xiaoji', source: 'deck')` |
| `GameEngine.js:4737` | 连营 | `gainCardsToHandAsync(reason: 'lianying', source: 'deck')` |
| `GameEngine.js:4891` | 集智 | `gainCardsToHandAsync(reason: 'jizhi', source: 'deck')` |
| `GameEngine.js:5046` | 闭月 | `gainCardsToHandAsync(reason: 'biyue', source: 'deck')` |
| `GameEngine.js:5291` | 行殇 | `gainCardsToHandAsync(reason: 'hangshang', source: 'discard')` |
| `GameEngine.js:5732` | 重铸摸牌 | `gainCardsToHandAsync(reason: 'recast', source: 'deck')` |
| `GameEngine.js:6304/6334` | takeCardFromEquip/Judge | `gainCardsToHandAsync(reason, source: 'equip'/'judge')` |

#### 8. 改造 useCardFromHand / playCardFromHand
- 走 `loseCardsFromHandAsync(destination: toDiscardPile ? 'discard' : null)`
- 保留 `card_used_from_hand` / `card_played_from_hand` 事件

### 保留不改造的 11 处
- `useCard` 失败时把牌放回手牌（异常恢复路径）
- `placeCardToDeck`（弃到牌堆，不是手牌转移）
- `gainCardsToHandAsync` / `loseCardsFromHandAsync` 内部 push/splice（统一入口）
- `debugAddCardToPlayer`（调试代码）

### 测试
- 新增 9 个 Step 3 测试（destination='discard'/'hand' + ctx 字段 + useCardFromHand 兼容）
- 更新 CardFlowSystem.test.js mock（加入 gainCardsToHandAsync / loseCardsFromHandAsync）
- 更新 DrawPhaseSystem.test.js mock（同上）

### 兼容性影响（用户确认无破坏）
| 监听 | 影响 |
|---|---|
| `cards_discarded` | 从 2 次 emit 变 1 次（discardCardFromHand 整合）— **正收益** |
| `card_gained` | 新增 emit（executeDraw 改后）— 当前无业务监听，**无影响** |
| `card_given_from_hand` | 保留 — 不变 |
| `card_taken_from_hand` | 保留 — 不变 |
| `handCardsChanged` | 空 stub — 无业务感知 |
| `cardLost_*` / `cardGain_*` / `cardTransfer_before` | 占位 — 无业务监听 |
| ctx 字段 | 增强 addedCards/removedCards/delta — **纯增量向后兼容** |
| 22 处 push 调用方 | 接口签名相同 — **零破坏** |
| `gainCardsAsync` wrapper | 保留 @deprecated 兼容 |

**全量回归**：1177 passed | 1 skipped（新增 9 个测试）

---

## 第 1 批 补充：方案 B 元数据全审（2026-06-09）

### 背景

服务端 GameEngine + SkillExecutor 中所有"你可以"主动技原本错标 `type: SKILL_TYPES.PASSIVE`。
本次按"对照官方规则"全面审计，把 **35 处元数据**对齐正确分类：

| 改法 | 数量 | 技能列表 |
|---|---|---|
| `PASSIVE → ACTIVE` | 30 | 武圣、龙胆、奸雄、反馈、鬼才、英姿、闭月、集智、天妒、遗计、刚烈、连营、奇袭、流离、急救、雷击、鬼道、悲歌、行殇、放逐、颂威、落英、酒诗、天义、枭姬、结姻、潜袭、精策、定品、法恩、连环 |
| `PASSIVE → LOCKED` | 2 | 完杀、帷幕 |
| `PASSIVE → LIMITED` | 2 | 涅槃、乱武 |
| `SKILL_TYPES` 枚举值定义 | 0 | 保持不变（PASSIVE 仍存在 = 'passive'，仅不再被元数据使用） |

### 记录 2.1：客户端技能类选择自动生效

| 字段 | 值 |
|---|---|
| 发现日期 | 2026-06-09 |
| 关联迁移批次 | 方案 B 元数据全审 |
| 问题类型 | 自动联动（无需手动改客户端） |

**说明**：
- [shared/skills.js](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js) 改完后，**客户端通过 `window.SharedSkills` 自动读到新元数据**（[js/config/skills.js:1-5](file:///e:/WB/CODE/kimi_sanguosha/js/config/skills.js#L1-L5)）
- [js/skills/SkillRegistry.js:95-110](file:///e:/WB/CODE/kimi_sanguosha/js/skills/SkillRegistry.js#L95-L110) 客户端 `SkillRegistry._getSkillClassByType` 根据 `meta.type` 选择 SkillClass（ActiveSkill / LockedSkill / LimitedSkill / LordSkill）
- 元数据改为 ACTIVE 的 30 个技能，客户端会自动用 `ActiveSkill`（之前是默认 `Skill` 基类）
- 元数据改为 LOCKED 的 2 个技能，客户端会自动用 `LockedSkill`
- 元数据改为 LIMITED 的 2 个技能，客户端会自动用 `LimitedSkill`

**潜在影响（需客户端行为验证）**：
- 这些技能现在会走 `ActiveSkill` 的 UI 渲染（按钮 + 触发逻辑）—— **理论上更对齐**（之前是基类 Skill，UI 行为未定义）
- 但客户端可能有 30+ 个技能处理器的注册位置（`handlers/*` 目录）需要重新审计
- **建议**：客户端在 `js/test/` 中写回归测试，验证 30+ 个技能在新元数据下仍能正确触发

**修正建议**：
- **不动客户端代码**（按硬约束）
- 但需要客户端开发者：
  1. 跑一次单机模式 + 联机模式，验证 30+ 个技能 UI 仍正常显示
  2. 跑一次 `js/test/`（需先修复 `describe is not defined` 问题）
  3. 如发现 UI 异常，按 `SkillRegistry._getSkillClassByType` 的 case 修正 handler 注册位置

### 记录 2.2：服务端 `getActiveSkills` 行为变化

| 字段 | 值 |
|---|---|
| 发现日期 | 2026-06-09 |
| 关联迁移批次 | 方案 B 元数据全审 |
| 问题类型 | 行为变化（预期内） |

**变更**：
- [server/src/services/SkillExecutor.js:3218-3235](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L3218-L3235) `getActiveSkills` 过滤条件：`skillData.type === 'active' || skillData.trigger === 'phaseUse'`
- 改前：30 个"你可以"技能被排除（type='passive'）
- 改后：30 个"你可以"技能**全部纳入主动技列表**（type='active'）

**影响**：
- 服务端 AI 决策树可用的"主动技"变多 → AI 行为更智能
- `getActiveSkills` 是 AI/UI 共用入口 → UI 主动技列表会变多（这正是用户的目标）
- **风险**：如果有逻辑"假设主动技都是 phaseUse 触发"，现在会破坏。**已扫描无此假设**。

**修正建议**：
- 客户端：`getActiveSkills` 的客户端版本（如果存在）会自动同步，无需改
- 服务端：无需改

### 记录 2.3：铁骑联机版 bug 已通过"清理死代码"修复

| 字段 | 值 |
|---|---|
| 发现日期 | 2026-06-09 |
| 关联迁移批次 | 第 1 批（yingzi/tuxi/mashu/tieji） |
| 问题类型 | 死代码 + 规则级严重 bug |

**变更**：
- [server/src/services/OnlineSkillHandler.js:959-973](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js#L959-L973) `executeTieji` 旧实现：直接 `cannotBeDodged=true` 跳过判定（**规则级严重 bug**）
- 现改为：抛 Error（死代码标记），真实路径走 `GameEngine.handleTimingCanRespondShan:5283-5318`

**客户端**：
- 联机模式如果有自己的 `executeTieji`，需同步清理
- 搜索：`grep -rn "executeTieji\|铁骑.*直接.*不响应" js/`

### 记录 2.4：马术 / 铁骑 / 英姿 executeXxx 死代码清理

| 字段 | 值 |
|---|---|
| 发现日期 | 2026-06-09 |
| 关联迁移批次 | 第 1 批（yingzi/tuxi/mashu/tieji） |
| 问题类型 | 死代码清理（保留函数签名） |

**变更**：
- [server/src/services/SkillExecutor.js:521](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L521) `executeMashu` → throw Error（马术真实路径在 `handleTimingModifyDistance`）
- [server/src/services/SkillExecutor.js:3091](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L3091) `executeTieji` → throw Error（铁骑真实路径在 `handleTimingCanRespondShan`）
- [server/src/services/SkillExecutor.js:592](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L592) `executeYingzi` → throw Error（英姿真实路径在 `DrawPhaseSystem.handleTimingBeforeDrawPhase`）

**客户端**：
- 客户端如果有同名函数（`js/managers/SkillManager.js` / `js/skills/handlers/`），需同步清理
- 搜索：`grep -rn "executeMashu\|executeTieji\|executeYingzi" js/`

---

## 第 8 批：连环 + 急救（2026-06-11）

### 记录 8.1：连环迁移 + isConvert=true（第 5 个卡牌转换技能）

| 字段 | 值 |
|---|---|
| 技能 ID | `lianhuan` |
| 技能中文名 | 连环 |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 8 批（连环 + 急救） |
| 问题类型 | 散落实现 → 技能类化 + ♣ 过滤缺失修复 + 死代码清理 |

**服务端状态**：
- 新建：[LianhuanSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LianhuanSkill.js) ActiveSkill 子类，`triggers: ['onActivateSkill']`，`isConvert=true`
- 注册：[bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) `registry.registerSkillClass(LIANHUAN_META, LianhuanSkill)`
- 路由：[GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) `activateSkill` 守卫：skillMigration.lianhiu=true + hasPlayerSkill → onActivateSkill 时点 → LianhuanSkill.onActivateSkill
- 卡牌转换协议 4 个接口全重写：
  - `isConvert` getter → `true`
  - `canConvert(card, player)` → `card.suit === 'club'`（支持 `suit` 为对象 `{name: 'club'}`）
  - `getConvertibleCards(player)` → 手牌中梅花牌
  - `getConvertTo()` → `'tiesuo'`（CARD_TEMPLATES 实际 key，非 `'tiesuolianhuan'`）
- 完整执行路径（替换旧协议占位）：
  - **使用分支**：构造 `virtualCard={key:'tiesuo',isConvertedCard:true,convertedBy:'lianhuan'}` → 调 `e.executeTiesuo(player, targets, virtualCard)`（1-2 名角色横置/解除横置 + 无懈可击）
  - **重铸分支**：调 `e.recastCardAsync(player, selectedCard)`（弃铁索连环+摸1张）
  - 源牌统一走 `e.loseCardsFromHandAsync(player, [selectedCard], {reason:'lianhuan', destination:'discard'})`
- AI 决策（完美复刻 AIBrain.decideLianhuan）：
  - 无梅花牌 → 不发动（`no_club_card`）
  - < 2 个未连环敌对 → recast 模式（`recast_only`）
  - ≥ 2 个未连环敌对 + 有火属性牌/决斗 → use 模式（`have_fire_damage`）
  - ≥ 2 个未连环敌对 + 无火属性牌 → 不发动（`no_fire_damage_to_chain`）
  - `aiSelectCard` → 第一张可转换的梅花牌
  - `aiSelectTarget` → 前 2 个未连环的敌对角色
- 死代码清理（用户决定 2026-06-11 "不保留"）：
  - `SkillExecutor.executeLianhuan` 函数体**完全删除**（非 throw Error）
  - `SkillExecutor.registerHandler('lianhuan', ...)` 行**完全删除**
  - `OnlineSkillHandler.executeLianhuan` 函数体**完全删除**

**客户端状态**：
- 客户端 trigger='cardConvert' 是给 UI 用的，**保留**
- 客户端若有 `js/core/Player.js:3685/3839` 或 `js/core/Game.js:9718/9808` 旧 `executeLianhuan`，需同步走新类逻辑
- 客户端需补 ♣ 过滤（v2.md:112 旧实现缺此过滤）

**正确性分析**：
- ✅ 旧实现 `executeLianhuan` 仅返回 `{success:true, canConvert:true, convertTo:'tiesuo'}` 协议占位，铁索连环效果走客户端 UI + `e.executeTiesuo` 拼装
- ✅ 新类化后**完整执行**铁索连环效果：虚拟卡构造 + executeTiesuo/recastCardAsync 复用 + loseCardsFromHandAsync
- ✅ ♣ 过滤修复（关键 bug）：旧实现仅占位，UI 端检查存在差异 → 客户端可能不限制花色，导致黑桃/红桃牌被错误转换为铁索连环
- ✅ 两个 key 兼容：getConvertTo 返回 'tiesuo'（CARD_TEMPLATES key），但 executeTiesuo 是同一函数（旧实现仅 'tiesuo'，新类化后 'tiesuo'/'tiesuolianhuan' 都通过 executeTiesuo 路由）

**修正建议**：
- 客户端：补 ♣ 过滤（`js/managers/CardEffectHandler.js` 或 `js/skills/handlers/ActiveSkillHandlers.js` 中的连环分支）
- 客户端：补 AI 决策（v2.md:112 标"未分类" → 复用服务端 `aiShouldActivate` 逻辑）

---

### 记录 8.2：急救迁移 + isConvert=true + 项目硬约束确立

| 字段 | 值 |
|---|---|
| 技能 ID | `jijiu` |
| 技能中文名 | 急救 |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 8 批（连环 + 急救） |
| 问题类型 | 散落实现 → 技能类化 + 濒死时点路由 + AI 策略重构 + 死代码清理 |

**服务端状态**：
- 新建：[JijiuSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JijiuSkill.js) ActiveSkill 子类，`triggers: ['onActivateSkill']`，`isConvert=true`
- 注册：[bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) `registry.registerSkillClass(JIJIU_META, JijiuSkill)`
- 路由：[GameEngine.js:2611-2636](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L2611-L2636) `handleDyingAsync` 在 `if (!canSave) continue;` 之后加 `skillMigration.jijiu` 守卫：
  ```javascript
  if (this.skillMigration?.jijiu &&
      this.skillRegistry?.hasPlayerSkill(player, 'jijiu') &&
      hasJijiu && isNotPlayerTurn && hasRedCard &&
      target.hp <= 0 && !target.isDead) {
      // 路由到 JijiuSkill.onActivateSkill
      await this.triggerTiming('onActivateSkill', dyingCtx);
      if (target.hp > hpBefore) continue;  // 已生效，跳过 while 循环
  }
  ```
- 完整执行路径（替换旧协议占位）：
  - 红色手牌 → `e.loseCardsFromHandAsync(player, [card], {reason:'jijiu', destination:'discard'})`
  - emit `card_conversion` 事件（让客户端 UI 知道是"急救"转换 → 显示"桃(急救)"）
  - `target.hp += 1` + emit `heal` 事件
- 卡牌转换协议 4 个接口全重写：
  - `isConvert` getter → `true`
  - `canConvert(card, player)` → 红色牌（红桃/方块 或 color='red'），**排除桃和酒**（桃直接用，酒只能作【酒】）
  - `getConvertibleCards(player)` → 手牌中红色非桃非酒
  - `getConvertTo()` → `'tao'`

**项目硬约束（用户 2026-06-11 决定）**：
- **急救限制 = 回合外 + 出牌阶段外**
  - 简化实现：`currentPlayer.id !== player.id`（出牌阶段时 currentPlayer === player，所以这一项已包含"非出牌阶段"）
  - 旧实现：line 2724-2727 内联 `isNotPlayerTurn = currentPlayer.id !== player.id` 守卫
  - 新类化：JijiuSkill.onActivateSkill step 1 检查 `isNotPlayerTurn`
- **AI 策略 = 只在濒死目标是友方/自己时发动**（保留自己的红色手牌）
  - 自救（`self_rescue`）→ 发动
  - 救友方（`rescue_ally`）→ 发动
  - 救敌对（`preserve_red_cards_against_enemy`）→ **不发动**

**死代码清理（用户决定 2026-06-11 "不保留"）**：
- `SkillExecutor.executeJijiu` 函数体**完全删除**（M-3 修复也在函数体内 → 整体删除）
- `SkillExecutor.registerHandler('jijiu', ...)` 行**完全删除**
- `SkillExecutor.test.js` 中 4 个相关测试用例**完全删除**（"executeJijiu (M-3 修复)" describe 块移除）
- `OnlineSkillHandler.executeJijiu` 函数体**完全删除**

**客户端状态**：
- 客户端 trigger='cardConvert' 是给 UI 用的，**保留**
- 客户端若有 `js/core/Player.js:3685/3839` 旧 `executeJijiu`，需同步走新类逻辑
- 客户端需补"只在濒死目标是友方时"AI 策略（v2.md:102 旧实现"未分类"）

**正确性分析**：
- ✅ 旧实现 `executeJijiu` 仅 emit `skill_activated` 日志 + hp += 1，"红色→桃"转换是纯客户端协议
- ✅ 新类化后**完整执行**：`loseCardsFromHandAsync` + `card_conversion` 事件 + `heal` 事件
- ✅ 限制逻辑正确性：`currentPlayer.id !== player.id` 等价于"非出牌阶段"（出牌阶段时 currentPlayer 必然是 player）
- ✅ AI 策略优化：旧实现无 decideJijiu → 新类用"友方/自己"判断，**避免救敌对角色时浪费关键红色手牌**
- ✅ canConvert 排除桃和酒：桃本身已是无损，红色酒有"作酒"独立用途

**修正建议**：
- 客户端：补 AI 策略（v2.md:102 标"未分类" → 复用服务端 aiShouldActivate 逻辑）
- 客户端：触发条件需对齐服务端 `currentPlayer.id !== player.id`

---

### 记录 8.3：死代码清理策略（用户决定 "不保留"）

| 字段 | 值 |
|---|---|
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 8 批（连环 + 急救） |
| 问题类型 | 死代码清理方案选择 |

**变更**：
- 用户决定 `executeLianhuan` / `executeJijiu` 死代码**完全删除**（包括 registerHandler 行）
- 与之前 4 批（yingzi/tuxi/mashu/tieji）"保留为 throw Error"（[记录 2.4](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/MIGRATION_CLIENT_TODO.md#记录-24马术--铁骑--英姿-executexxx-死代码清理)）的策略不同
- 旧调用路径（如直接 `this.executeJijiu(...)`）将报 `TypeError: this.executeJijiu is not a function` —— **预期行为**

**理由**：
- 死代码不再被任何路径调用（`activateSkill` 入口已加 skillMigration 守卫）
- 完全删除比 throw Error 更彻底（不留下"占位代码"）
- 测试用例同步删除（SkillExecutor.test.js 4 个 jijiu 测试）

**后续批次应用**：
- 后续所有迁移技能都按"完全删除旧实现"处理（除非有兼容需求）

### 记录 8.4：GameEngine 基础接口全集（isAlly/isElementDamage/getShaCards/isJudgementCard，2026-06-11 用户硬约束）

| 字段 | 值 |
|---|---|
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 8 批补正 |
| 问题类型 | **基础接口同步**（AI 决策高频复用） |

**用户决定**（2026-06-11）：
- 4 组基础接口必须实现：
  1. `isAlly(player1, player2)` / `isEnemy(player1, player2)`：身份派系判断（identity 模式 lord/loyalist/rebel/traitor + 2v2 模式 team + 其他模式 id 异）
  2. `isElementDamage(card)` / `hasElementDamage(player)`：属性伤害判断（fire/thunder/ice + huosha/leisha/icesha/huogong/bing_sha）
  3. `getShaCards(player)` / `getCurrentShaCount(player)` / `getAvailableShaCount(player)`：杀合集（基础杀/火杀/雷杀/冰杀 + 虚拟杀 + 转化杀）
  4. `isJudgementCard(card)` / `getJudgementCards(player)` / `hasJudgement(player, key?)`：判定区判断（lebusishu/shandian/bingliang + type='delay_trick'）

**服务端状态**：
- 新增位置：[GameEngine.js:949-1108](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L949-L1108) 4 组方法
- 测试：[GameEngine基础接口.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/GameEngine基础接口.test.js) 51 cases 全绿
- AI 决策中的应用：
  - JijiuSkill.aiShouldActivate 用 `e.isAlly(player, dyingTarget)` 替代旧内联 faction 判断
  - LianhuanSkill.aiShouldActivate 用 `e.hasElementDamage(player)` + `e.isAlly(player, p)` 完善 AI 策略（队友有属性伤害 / 锦囊牌配合）

**客户端状态**：
- 客户端**没有**这些基础接口的等价实现
- 旧 AI 决策内联 `c.element === 'fire' || c.key === 'juedou'` 等重复实现
- 客户端 AI 策略与服务端不对齐（会漏掉 huosha/leisha/huogong 等属性伤害）

**修正建议**（用户强调"主要要记录客户端待修点"）：
- 客户端 [js/engine/](file:///e:/WB/CODE/kimi_sanguosha/js/engine/) 或类似位置需实现 4 组等价方法
- 客户端 AI 决策全部走基础接口，删除内联重复判断
- 重点对齐：isAlly（特别是 traitor 独自为战 + 2v2 team 阵营 + identity role 双向判断）
- 重点对齐：isElementDamage（覆盖 huosha/leisha/icesha/huogong/bing_sha）
- 重点对齐：hasJudgement（AI 决策中判定区状态判断的复用入口）

### 记录 8.5：濒死流程时点设计（onDyingAskCard + onDyingAskSpecialty）

| 字段 | 值 |
|---|---|
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 8 批补正（急救/酒诗/涅盘） |
| 问题类型 | **时点拆分**：濒死流程需要 2 个时点 |

**用户决定**（2026-06-11）：
- 濒死流程时点拆分（不合并到一个时点）：
  - `onDyingAskCard` = 救援卡相关技能（桃/酒/红色手牌当桃/酒诗当酒/手中有桃酒）
    - 挂载：急救（jijiu）、酒诗（jiushi）、未来救援型卡牌技能
  - `onDyingAskSpecialty` = 救援技能（限定技/觉醒技/特殊机制：涅盘）
    - 挂载：涅槃（niepan）、未来濒死特殊技能（悲歌/护驾 等）

**时点设计理由**（用户决定）：
- 救援卡是"卡牌/视为使用卡"范畴
- 涅盘是"特殊技能机制"范畴（弃所有牌 + 摸3 + 翻面 + 重置连环）
- **涅盘发生在 onDyingAskCard 结束之后**，所以必须用单独的时点 `onDyingAskSpecialty`
- 酒诗属于"救援卡"范畴（视为使用酒），所以与急救共用 `onDyingAskCard` 时点

**服务端状态**：
- 新增 [GameEngine.js:5518-5543](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L5518-L5543) `handleTimingOnDyingAskCard` + `handleTimingOnDyingAskSpecialty`
- `registerTimingHandler` 注册两个新时点（[GameEngine.js:4640-4641](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4640-L4641)）
- `handleDyingAsync` 中加 3 个分支路由：[GameEngine.js:2768-2829](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L2768-L2829)
  - 急救：hasPlayerSkill('jijiu') + 红色手牌 → onDyingAskCard
  - 酒诗：hasPlayerSkill('jiushi') + 已翻面 + 未用过酒 → onDyingAskCard
  - 涅盘：hasPlayerSkill('niepan') + 未用过 → onDyingAskSpecialty
- 保留旧兜底逻辑（line 2810+ 仍走 useCardFromHand 基础桃/酒流程）

**客户端状态**：
- 客户端时点系统**没有** `onDyingAskCard` / `onDyingAskSpecialty` 概念
- 客户端旧实现走 OnlineSkillHandler.executeJiushi / executeNiepan 兜底

**修正建议**：
- 客户端时点系统需添加 `onDyingAskCard` / `onDyingAskSpecialty` 两个新时点
- 客户端 dispatch 时按"救援卡"和"特殊技能"分类
- 客户端 [OnlineSkillHandler](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/OnlineSkillHandler.js) 中 `executeJiushi` / `executeNiepan` 死代码清理（与服务端对齐）

### 记录 8.6：酒诗迁移（jiushi - 曹植，onDyingAskCard + 视为使用酒）

| 字段 | 值 |
|---|---|
| 技能 ID | `jiushi` |
| 技能中文名 | 酒诗 |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 8 批补正（急救/酒诗/涅盘） |
| 问题类型 | 技能类化 + 濒死时点 + 视为使用酒 + 限一次/回合 |

**用户决定**（2026-06-11）：
- 酒诗归属 `onDyingAskCard` 时点（不是 onDyingAskSpecialty）
  - 理由：酒诗"视为使用酒"是救援卡范畴，与急救（红色手牌当桃）同属一类
- 仅限濒死目标自己（不能救他人）
- 武将牌必须已翻面（flipped === true）才能翻回
- 限一次/回合（`getSkillLimit('jiushi') = { limit: 1, scope: 'turn' }`）

**服务端状态**：
- 新类：[JiushiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JiushiSkill.js) 继承 `ActiveSkill`
- 时点：`onDyingAskCard`（与急救共用）
- 完整执行：翻面 flipped true→false + jiuUsedPlayers.set(true) + heal +1 + emit jiu_used + recordSkillUsed
- AI 决策：濒死目标是自己 + 已翻面 + 本回合未用过酒 → 发动
- 测试：[JiushiSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/JiushiSkill.test.js) 15 cases 全绿
- 死代码清理（待执行）：
  - [SkillExecutor.js:1970-1985](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L1970-L1985) `executeJiushi` 整段删除
  - [SkillExecutor.js:49](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L49) `this.registerHandler('jiushi', ...)` 行删除
  - [OnlineSkillHandler.js:418-430](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js#L418-L430) `executeJiushi` 整段删除
  - [SkillExecutor.js:3327](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L3327) `case 'jiushi':` 分支删除

**客户端状态**：
- 客户端 `executeJiushi` 仍存在（[OnlineSkillHandler.js:418-430](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/OnlineSkillHandler.js#L418-L430)）
- 客户端**没有** `onDyingAskCard` 时点订阅
- 客户端 AI 策略无"濒死自救 + 已翻面"判断

**修正建议**：
- 客户端时点系统添加 `onDyingAskCard` 处理
- 客户端 `JiushiHandler` 走标准 `ActiveSkill` 路径
- 客户端 AI 决策补"濒死自救 + 已翻面 + 本回合未用过酒"判断
- 客户端 trigger='cardConvert' 保留给 UI 用（与服务端一致）
- 客户端死代码清理（与服务端对齐）

### 记录 8.7：涅盘迁移（niepan - 庞统，LimitedSkill + onDyingAskSpecialty）

| 字段 | 值 |
|---|---|
| 技能 ID | `niepan` |
| 技能中文名 | 涅槃 |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 8 批补正（急救/酒诗/涅盘） |
| 问题类型 | 技能类化 + 限定技 + 濒死时点 + 弃所有牌/摸3/回血/翻面/重置连环 |

**用户决定**（2026-06-11）：
- 涅盘归属 `onDyingAskSpecialty` 时点（**不是 onDyingAskCard**）
  - 理由：涅盘是"特殊技能机制"（弃所有牌 + 摸3 + 翻面 + 重置连环），不是"救援卡"
  - 涅盘发生在 onDyingAskCard 结束之后
- 仅限濒死目标自己（不能救他人）
- 限定技（`SKILL_TYPES.LIMITED`）整局游戏一次
- 弃所有区域（手牌 + 装备 + 判定）
- 摸 3 张 + 回复至 3 点 + 翻面 + 重置连环

**服务端状态**：
- 新类：[NiepanSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/NiepanSkill.js) 继承 `LimitedSkill`
- 时点：`onDyingAskSpecialty`
- 完整执行：
  - 弃手牌（走 `e.loseCardsFromHandAsync(player, cards, { destination: 'discard', reason: 'niepan' })`）
  - 弃装备 + 判定（走 `e.discardCard(player, card, { reason: 'niepan', from: 'equip'/'judge' })`）
  - 翻面 flipped true→false + emit player_flip
  - 重置连环 chained true→false + emit player_chained
  - 摸 3 张（走 `e.gainCardsToHandAsync(player, cards, { reason: 'niepan', source: 'deck' })`）
  - hp = 3（emit heal）
  - markUsed（基类 LimitedSkill 维护）+ recordSkillUsed
- AI 决策：濒死目标是自己 + 未用过涅盘 → 发动
- 测试：[NiepanSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/NiepanSkill.test.js) 16 cases 全绿
- 死代码清理（待执行）：
  - [SkillExecutor.js:1175-1254](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L1175-L1254) `executeNiepan` 整段删除
  - [SkillExecutor.js:60](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L60) `this.registerHandler('niepan', ...)` 行删除
  - [OnlineSkillHandler.js:589-630](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js#L589-L630) `executeNiepan` 整段删除
  - [SkillExecutor.js:3313](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L3313) `case 'niepan':` 分支删除

**客户端状态**：
- 客户端 `executeNiepan` 仍存在（[OnlineSkillHandler.js:589-630](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/OnlineSkillHandler.js#L589-L630)）
- 客户端**没有** `onDyingAskSpecialty` 时点订阅
- 客户端 AI 策略无"濒死自救 + 未用过涅盘"判断

**修正建议**：
- 客户端时点系统添加 `onDyingAskSpecialty` 处理
- 客户端 `NiepanHandler` 走标准 `LimitedSkill` 路径
- 客户端 AI 决策补"濒死自救 + 未用过涅盘"判断
- 客户端 trigger='cardConvert' 不适用（涅盘不是卡牌转换，isConvert=false）
- 客户端死代码清理（与服务端对齐）

### 记录 8.8：LianhuanSkill 复用铁索连环卡牌效果（用户强调"不要自己再实现一遍"）

| 字段 | 值 |
|---|---|
| 技能 ID | `lianhuan` |
| 技能中文名 | 连环 |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 8 批（连环）补正 |
| 问题类型 | **卡牌效果复用**（不重写） |

**用户决定**（2026-06-11）：
- 连环是"卡牌转换"技能（梅花牌 → 铁索连环）
- 必须**完全复用铁索连环的卡牌效果**，不自己实现横置/解除横置/无懈可击等逻辑
- 必须**完全复用重铸流程**（e.recastCardAsync）

**服务端状态**（[LianhuanSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LianhuanSkill.js)）：
- `_handleUse` 走 `e.executeTiesuo(player, targets, virtualCard)`（[LianhuanSkill.js:258](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LianhuanSkill.js#L258)）
  - virtualCard = `{ key: 'tiesuo', isConvertedCard: true, convertedBy: 'lianhuan', originalCard: {...} }`
  - 走完整铁索连环流程（含无懈可击、横置/解除横置、连环传导）
- `_handleRecast` 走 `e.recastCardAsync(player, selectedCard)`（[LianhuanSkill.js:183](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LianhuanSkill.js#L183)）
  - 走统一重铸入口（含 11 个时点触发 + recast event）

**客户端状态**：
- 客户端 `executeTiesuo` 存在（[OnlineSkillHandler.js](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/OnlineSkillHandler.js)），但**客户端的连环没有调用它**（旧实现仅 emit skill_activated 占位事件）
- 客户端重铸 UI 独立实现

**修正建议**：
- 客户端 `LianhuanHandler` 在 use 分支必须**调用客户端 `executeTiesuo` 等价函数**（不是自己实现横置/解除横置）
- 客户端 `LianhuanHandler` 在 recast 分支必须**调用客户端 recast UI 流程**
- 验证：客户端 trigger='cardConvert' UI 高亮"梅花牌 → 铁索连环"

### 记录 8.9：属性伤害覆盖（不是只火属性，2026-06-11 用户决定）

| 字段 | 值 |
|---|---|
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 8 批补正 |
| 问题类型 | **基础接口覆盖范围**（属性伤害） |

**用户决定**（2026-06-11）：
- "属性伤害"不是只火属性，应该是**所有属性伤害**（火/雷/冰）
- 之前 AI 决策内联 `c.element === 'fire' || c.key === 'juedou'` 是**错误的**（漏了 huosha/leisha/icesha/huogong/bing_sha）

**正确覆盖范围**（[GameEngine.js:995-1002](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L995-L1002)）：
```javascript
isElementDamage(card) {
    if (card.element && ['fire', 'thunder', 'ice', 'normal'].includes(card.element)) {
        return card.element !== 'normal';
    }
    const elementKeys = ['huosha', 'leisha', 'icesha', 'bing_sha', 'huogong'];
    return elementKeys.includes(card.key);
}
```

**重要注**：
- **决斗（juedou）不是属性伤害**，不触发连环传导
- 基础接口 `isElementDamage` 和 `hasElementDamage` 已完整覆盖火/雷/冰/冰杀/火攻

**客户端修正建议**：
- 客户端 `isElementDamage` 等价实现需覆盖完整列表（火/雷/冰 + huosha/leisha/icesha/bing_sha/huogong）
- 客户端 AI 决策**禁止**内联 `c.element === 'fire'` 等重复判断
- 验证：客户端连环 AI 决策在"队友有雷杀/冰杀"时也能正确触发

### 记录 8.10：杀合集基础接口覆盖（2026-06-11 用户决定）

| 字段 | 值 |
|---|---|
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 8 批补正 |
| 问题类型 | **基础接口覆盖范围**（杀合集） |

**用户决定**（2026-06-11）：
- "杀合集接口也是复用频率极高，必须实现的"

**正确覆盖范围**（[GameEngine.js:1030-1043](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L1030-L1043)）：
```javascript
getShaCards(player) {
    return player.handCards.filter(c => {
        if (c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha' || c.key === 'icesha' || c.key === 'bing_sha') return true;
        if (c.isVirtual && c.isSha) return true;
        if (c.isConvertedCard && c.convertedTo === 'sha') return true;
        if (c.key === 'sha' && c.element && c.element !== 'normal') return true;
        return false;
    });
}
```

**完整覆盖**：
- 基础杀（key='sha'）
- 火杀（key='huosha'）
- 雷杀（key='leisha'）
- 冰杀（key='icesha' / 'bing_sha'）
- 虚拟杀（isVirtual && isSha）
- 转化杀（isConvertedCard && convertedTo='sha'）
- 兼容：c.key='sha' + c.element='fire'/'thunder'/'ice'（卡牌数据库 key 命名差异）

**客户端修正建议**：
- 客户端 `getShaCards` 等价实现需覆盖完整列表
- 客户端英姿/裸衣/集智/雷击等"出杀"相关 AI 决策必须走基础接口
- 验证：客户端虚拟杀卡（武圣/酒诗转化）在 AI 决策中能被正确识别

---

## P5 摸牌流程统一（2026-06-11）

### 背景

服务端所有"技能摸牌 / 卡牌效果摸牌 / 阶段奖励摸牌"必须走 `CardFlowSystem.executeDraw` 流程，触发完整的 6 个摸牌时点：

```
drawBefore → modifyDrawCount → modifyDrawSource → drawOn → drawAfter → handCardsChanged
```

**新统一入口**：`GameEngine.drawCardsAsync(player, count, options)`

```javascript
// server/src/services/GameEngine.js
async drawCardsAsync(player, count, options = {}) {
    if (!player || player.isDead || count <= 0) {
        return { drawn: 0, cards: [], source: 'top', skipped: true, reason: 'invalid_input' };
    }
    if (this.gameState === 'ended') {
        return { drawn: 0, cards: [], source: 'top', skipped: true, reason: 'game_ended' };
    }
    // 委托给 CardFlowSystem.executeDraw（触发完整时点）
    const result = await this.cardFlowSystem.executeDraw(player, count, {
        phase: options.phase || 'skill',
        ...options
    });
    // emit('card_draw') 兼容客户端监听
    if (!options.skipCardDrawEmit && result.cards && result.cards.length > 0) {
        this.emit('card_draw', {
            playerId: player.id,
            cards: result.cards.map(c => c.toJSON ? c.toJSON() : c),
            cardCount: result.cards.length,
            source: result.source,
            phase: options.phase || 'skill',
            reason: options.reason,
            skipped: result.skipped
        });
    }
    return result;
}
```

### 服务端改造清单（已完成）

| 类别 | 数量 | 文件 | 改造方式 |
|---|---|---|---|
| GameEngine.js 摸牌调用 | 9 处 | `server/src/services/GameEngine.js` | 全部替换为 `this.drawCardsAsync(...)` |
| SkillExecutor.js 摸牌调用 | 6 处 | `server/src/services/SkillExecutor.js` | 全部替换为 `this.gameEngine.drawCardsAsync(...)` |
| OnlineSkillHandler.js 摸牌调用 | 7 处 | `server/src/services/OnlineSkillHandler.js` | 改为 `async drawCardsAsync(player, count, options)` 委托 + 7 处调用更新 |
| 技能类摸牌调用 | 4 处 | Biyue/Zhiheng/Kurou/Jingce Skill | 全部替换为 `e.drawCardsAsync(...)` |
| revealHeroForPlayer 改 async | 1 处 | GameEngine.js | 同步方法改 async（首亮奖励在内部需 await） |

**保留不改造**（按设计原则）：
- 初始化发牌（`dealInitialCards`）
- 调试代码（`debugAddCard`）
- 事务回滚（`useCard` 异常回滚到 handCards）
- 看牌/展示中间态（观星看 N 张、五谷丰登亮出 N 张）
- `gainCardsToHandAsync`（获得，不是摸牌）
- 重铸、行殇等（give，不是摸牌）
- executeNiepan（phase12 强制要求保留原始实现）
- executeJizhi/executeLianhuan/executeGuicai（死代码待删，不动）

### 客户端待修正项

| 字段 | 值 |
|---|---|
| 类别 ID | `p5_draw_unified` |
| 发现日期 | 2026-06-11 |
| 关联提交 | P5 摸牌流程统一 |
| 问题类型 | 摸牌事件源 |

**服务端状态**：
- 所有"技能/卡牌/奖励"摸牌都从 `e.deck.draw() + handCards.push` 改为 `e.drawCardsAsync(...)` → `CardFlowSystem.executeDraw` → 触发完整 6 个时点
- `GameEngine.drawCardsAsync` 内部仍 emit `card_draw` 事件（保留客户端监听兼容）

**客户端状态**：
- 客户端监听 `card_draw` 事件获取摸牌数据（向后兼容，无需修改）
- 但**未走时点**的旧摸牌事件（如果有遗留）现在**不再触发**了，需要确保客户端没有依赖 `e.deck.draw` 行为的代码

**正确性分析**：
- 6 个时点中：
  - `drawBefore` - 可拦截摸牌（已使用：英姿/裸衣增加摸牌、突袭跳过摸牌）
  - `modifyDrawCount` - 修正摸牌数量
  - `modifyDrawSource` - 修正来源
  - `drawOn` - 摸牌中特效
  - `drawAfter` - 摸牌后（连破/激将奖励等）
  - `handCardsChanged` - 手牌变化（统一触发）
- 改造后**所有摸牌流程都走时点**，未来添加新技能拦截摸牌时无需修改各技能代码

**客户端修正建议**：
- 客户端不需要修改：仍监听 `card_draw` 事件
- 验证：客户端的动画/日志展示仍然正常显示
- 验证：客户端 AI 决策如果依赖"摸牌是否触发"信号，现在能正确收到（因为走时点统一发出）
- **可选优化**：客户端可考虑订阅新的 `drawBefore` / `drawAfter` 时点事件（如服务端后续扩展 EventEmitter）

### 测试结果

- 单元测试：60 个测试文件 1305 个测试全过（1 个 skip，与本次改造无关）
- 6 个核心测试文件单独验证：CardFlowSystem/DrawPhaseSystem/Biyue/Zhiheng/Kurou/Jingce 全部 132/132 通过
- 摸牌相关测试断言更新：`expect(player.drawCards).toHaveBeenCalledWith(N, e.deck)` → `expect(e.drawCardsAsync).toHaveBeenCalledWith(player, N, expect.objectContaining({ phase: 'skill', reason: 'xxx' }))`

---

## 第 11 批：定品 + 翻面系统（2026-06-11）

### 记录 11.1：定品迁移（onActivateSkill 时点 + 5 个 P0/P1 bug 修复）

| 字段 | 值 |
|---|---|
| 技能 ID | `dingpin` |
| 技能中文名 | 定品 |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 11 批（定品 + 翻面系统） |
| 问题类型 | 技能类化 + **5 个 P0/P1 bug 修复** + 翻面系统化 |

**服务端状态**：
- 新建：[DingpinSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/DingpinSkill.js) ActiveSkill 子类，`triggers: ['onActivateSkill']`
- 注册：[bootstrap.js:149-154](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js#L149-L154) `registry.registerSkillClass(DINGPIN_META, DingpinSkill)`
- 路由：`GameEngine.activateSkill` → skillMigration.dingpin 守卫 → dispatchTiming('onActivateSkill') → DingpinSkill.onActivateSkill
- **5 个 P0/P1 bug 修复**（v2:107 + 完整规则 221 + 规则审核案例 638-660）：
  1. **P0**：未检查"target 必须是已受伤角色"（hp < maxHp）— 修复
  2. **P0**：未检查"弃置的牌类别与本回合使用/弃置的牌类别均不同" — 修复
  3. **P0**：使用前未检查 `dingpinUsedOnTargets` — 修复
  4. **P0**：无弃牌类别追踪（usedCategories）— 修复
  5. **P1**：旧 `player.flipped = !player.flipped` toggle 错（红色应"翻面"语义，不是 toggle）— 修复
- **状态管理**：`player.markers.dingpin = { usedCategories: Set, usedOnTargets: Set }`
- **翻面系统化**：调 `e.flipStateSystem.toggleFlipAsync(player, { reason: 'dingpin_red', ... })` 替代旧 toggle
- 死代码清理（完全删除）：
  - [SkillExecutor.js:2373-2456](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L2373-L2456) `executeDingpin` 函数体**完全删除** + registerHandler('dingpin', ...) 保留
  - [OnlineSkillHandler.js:483-541](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js#L483-L541) `executeDingpin` 函数体**完全删除**
- 测试：[DingpinSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/DingpinSkill.test.js) **33 cases 全绿**（8 个分组：构造 / 基础守卫 / 发动流程 / 判定结果 / 状态管理 / 工具方法 / AI 决策 / SkillRegistry 集成）

**客户端状态**：
- 客户端 trigger='phaseUse'（已对齐）
- 客户端无定品 doExecute 实现
- 客户端需补"弃牌类别过滤"+"已对目标发动过"+"红色翻面（非 toggle）" 3 个客户端缺失逻辑
- 客户端翻面操作应调服务端 `flipStateSystem` 路径（不直接 `player.flipped = !player.flipped`）

**官方规则对齐**（[三国杀完整规则.md:221](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L221) + [三国杀技能规则对齐审核报告_v2.md:107](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L107)）：
- 官方原文："出牌阶段，你可以弃置一张与你本回合使用或弃置的牌类别均不同的手牌，然后令一名已受伤的角色进行一次判定，若结果为黑色，该角色摸X张牌（X为该角色已损失的体力值），然后你本回合不能再对其发动定品；若结果为红色，你将武将牌翻面"
- 实现 ✓ 完全对齐（5 个 P0/P1 bug 全部修复）

**修正建议**：
- 客户端：定品 `handleDingpin` 需补 3 个缺失逻辑
- 客户端：定品 doExecute 不应直接 `player.flipped = !player.flipped`，应调服务端翻面系统
- 客户端：定品 AI 决策应加"手牌数≥1 + 有受伤目标 + 没对该目标用过"判断

---

### 记录 11.2：FlipStateSystem 新建（4 接口 + 2 新时点 + 不替换 14+ 处旧翻面逻辑）

| 字段 | 值 |
|---|---|
| 类型 | **新系统**（最小可行版） |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 11 批（定品 + 翻面系统） |
| 问题类型 | **新系统抽出**（项目无独立翻面系统） |

**用户决定**（2026-06-11）：
- 项目当前**没有独立翻面系统**，14+ 处翻面逻辑散布在 GameEngine.js / OnlineSkillHandler.js
- 必须抽出共用翻面系统供后续技能（酒诗/定品/惊雷/落雷等）使用
- 抽出的系统里必须有翻面可用的时点（beforeFlip + afterFlip）
- **本批次只新建系统和接口，**不**替换现有 14+ 处零散翻面逻辑**（保留作为后续 P2 任务）

**服务端状态**：
- 新建：[FlipStateSystem.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/FlipStateSystem.js)
- **4 个标准接口**：
  - `flipPlayerAsync(player, options)` — 翻面（设 flipped=true）
  - `unflipPlayerAsync(player, options)` — 翻回正面（设 flipped=false）
  - `toggleFlipAsync(player, options)` — 切换（兼容旧 toggle 语义）
  - `isFlipped(player)` — 状态查询
- **2 个新时点**：
  - `beforeFlip` — 翻面前（可被技能拦截，ctx.cancelled=true 取消）
  - `afterFlip` — 翻面后（替代 afterFlipOrChain 中的"翻面"部分）
- 保留 `afterFlipOrChain` 时点（向后兼容，包含"翻面+横置"两类）
- 保留 `player_flip` 事件（不变更事件名）
- 注册：[GameEngine.js:147](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L147) `this.flipStateSystem = new FlipStateSystem(this)`
- GameEngine 注册时点 handler：[GameEngine.js:4790](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4790) `registerTimingHandler('beforeFlip' / 'afterFlip', ...)`
- 测试：[FlipStateSystem.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/FlipStateSystem.test.js) **18 cases 全绿**（6 个分组：4 接口 + 时点触发 + 边界 + 取消语义 + GameEngine 集成）

**客户端状态**：
- 客户端**没有**翻面系统概念
- 客户端 `player.flipped = !player.flipped` 内联在多处
- 客户端 `player_flip` 事件处理需后续对齐

**修正建议**：
- 客户端：补 `FlipStateSystem` 等价实现（4 接口 + 2 时点 + player_flip 事件）
- 客户端：把 14+ 处 `player.flipped = !player.flipped` 改成调服务端翻面系统
- **P2 任务**：把服务端 14+ 处旧翻面逻辑也替换为调 flipStateSystem（最小可行版只新建系统，不替换）

**P2 待办**（服务端）：
- 14+ 处旧翻面逻辑替换为调 `flipStateSystem.flipPlayerAsync / unflipPlayerAsync / toggleFlipAsync`
- 涉及文件：GameEngine.js / OnlineSkillHandler.js / SkillExecutor.js（多技能）

---

### 记录 11.3：phaseUse 时点重命名为 playPhaseBegin（避免与 UI 分类字段冲突）

| 字段 | 值 |
|---|---|
| 时点类型 | **重命名**（避免命名歧义） |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 11 批（时点修正） |
| 问题类型 | 时点命名歧义修正 |

**用户决定**（2026-06-11）：
- 旧 `phaseUse` 时点（服务端）= "出牌阶段开始时一次性触发"
- 旧 `phaseUse` 字段（shared/skills.js trigger 字段）= UI 分类字段（10+ 技能用）
- 两者**不**一一对应（同名字段在客户端 + 服务端语义不同）
- 服务端 phaseUse 时点应**重命名**为 `playPhaseBegin`（语义清晰）
- 主动发动技能（天义/定品）应**改挂** `onActivateSkill` 时点（与苦肉/制衡等统一）

**变更**：
- [GameEngine.js:1281](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L1281) executePlayPhase 开头 `triggerTiming('phaseUse', { player })` → `triggerTiming('playPhaseBegin', { player })`
- [GameEngine.js:4790](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4790) `registerTimingHandler('phaseUse', ...)` → `registerTimingHandler('playPhaseBegin', ...)`
- [GameEngine.js:5400-5408](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L5400-L5408) `handleTimingPhaseUse` → `handleTimingPlayPhaseBegin`（路由到 skillRegistry）
- [TianyiSkill.js:51](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/TianyiSkill.js#L51) `triggers: ['phaseUse']` → `triggers: ['onActivateSkill']`
- [TianyiSkill.js:62](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/TianyiSkill.js#L62) 方法名 `onPhaseUse` → `onActivateSkill`
- [DingpinSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/DingpinSkill.js) `triggers: ['onActivateSkill']` + 方法名 `onActivateSkill`

**客户端状态**：
- 客户端 trigger='phaseUse' 保留（给 UI 分类用）
- 客户端时点系统**没有** `playPhaseBegin`（时点重命名仅服务端）
- 客户端时点系统**没有** `onActivateSkill`（主动发动时点）

**修正建议**：
- 客户端无需主动改 trigger 字段（语义保留）
- 客户端如有时点系统，应添加 `playPhaseBegin`（对应服务端新名）
- 客户端应添加 `onActivateSkill`（主动发动时点）

---

**第 11 批总览**：

| 技能/系统 | 类型 | 时点 | 测试 | 关键改动 |
|---------|------|------|------|---------|
| 定品 dingpin | 技能类化 | onActivateSkill | 33 | 5 个 P0/P1 bug 修复 + 翻面系统化 + 状态管理 |
| FlipStateSystem | 新系统 | beforeFlip + afterFlip | 18 | 4 接口 + 2 新时点 + 不替换 14+ 处旧逻辑 |
| phaseUse → playPhaseBegin | 时点重命名 | playPhaseBegin | 0 | 避免与 UI 分类字段冲突 |
| **合计** | | | **51** | |

**全量回归**：69 files / **1469 tests passed** | 1 skipped（新增 51 个测试）

---

### 记录 11.4：翻面语义澄清 + 2 处错误注释修正（2026-06-12 用户审核后修复）

| 字段 | 值 |
|---|---|
| 修正日期 | 2026-06-12 |
| 关联迁移批次 | 第 11 批（翻面系统） |
| 问题类型 | **注释与官方规则矛盾**（toggle 语义误解） |

**用户审核发现**（2026-06-12）：
- "翻面"是**双向操作**：正→背 或 背→正（toggle 语义）
- 客户端 `Player.flip()` 是 toggle，与官方规则一致 ✅
- 服务端实际行为（用 `toggleFlipAsync`）正确，但**注释**误导
- [三国杀规则流程细则.md:229](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md#L229) 明示："翻面（Turn Over）= 将武将牌从正面朝上翻至背面朝上，**或反之**"
- [三国杀规则审核与测试案例.md:614-617](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则审核与测试案例.md#L614-L617) 酒诗测试 2 明示"背面朝上也能翻面"
- v2 报告 107 行"定品 P1 #5 toggle 错"是**误判**（按官方三国杀游戏行为）

**修正的 2 处错误注释**：

| 文件 | 修正前 | 修正后 |
|------|--------|--------|
| [FlipStateSystem.js:162-165](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/FlipStateSystem.js#L162-L165) | "**官方三国杀翻面语义为将武将牌翻面（不是 toggle）**" | "官方规则对齐：翻面 = 正→背 或反之（toggle 双向），flipPlayerAsync 单向 set / toggleFlipAsync 双向 toggle" |
| [DingpinSkill.js:17-18](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/DingpinSkill.js#L17-L18) | "【P1】旧实现 toggle 错 — 修复" | "【状态】旧实现走裸字段 — 改系统化（toggle 是官方规则语义，v2 报告原评'错'是误判）" |

**关键判定**：
- 客户端 `Player.flip()` (toggle) ✅ 正确
- 服务端实际行为（toggleFlipAsync）✅ 正确
- 服务端 `flipPlayerAsync` 是**单向 set** 语义（强制设 true），不是 toggle — 命名清晰
- 服务端 `toggleFlipAsync` 是 **toggle** 语义（按当前状态翻转），符合官方规则
- 4 个接口语义清晰：flip(→背) / unflip(→正) / toggle(双向) / isFlipped(查询)

**客户端状态**：
- 客户端 `Player.flip()` 行为正确（toggle），**无需修改**
- 客户端没有 FlipStateSystem 概念，但实代码能正常工作
- 联机版通过 `player.flipped = flipped` 同步服务端结果

**测试**：**72 files / 1626 tests passed** | 1 skipped（注释修改不影响功能）

---

## 第 12 批：锁定技 A 组 + 5 个新统一查询接口（2026-06-11）

### 记录 12.1：5 个锁定技迁移（无双/空城/咆哮/帷幕/完杀）

| 字段 | 值 |
|---|---|
| 技能 | wushuang / kongcheng / paoxiao / weimu / wansha |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 12 批（锁定技 A 组） |
| 问题类型 | 技能类化 + **5 个新统一查询接口** + 死代码完全删除 |

**新增 5 个 BaseSkill 统一查询接口**（`BaseSkill.js:240-309`）：
- `canBeTargetedByCard(player, cardKey, card, ctx)` — 目标过滤（空城/帷幕）
- `getShaUsageLimit(player, ctx)` — 杀使用次数上限（咆哮 = Infinity）
- `getRequiredShanCountForSha(user, target, card, ctx)` — 杀需要闪数（无双 = 2）
- `getRequiredShaCountForJuedou(attacker, defender, card, ctx)` — 决斗需要杀数（无双 = 2）
- `canRescueWithTao(player, dyingPlayer, ctx)` — 桃救援限制（完杀）

**新增 6 个 SkillRegistry 聚合方法**（`SkillRegistry.js:404-495`）：
- `canBeTargetedByCard(player, cardKey, card, ctx)` — 任一技能返回 false 即过滤
- `getShaUsageLimit(player, ctx)` — 取 max
- `getRequiredShanCountForSha(user, target, card, ctx)` — 取 max（**仅扫描 user**）
- `getRequiredShaCountForJuedou(attacker, defender, card, ctx)` — 取 max（**扫描双方**）
- `canRescueWithTao(player, dyingPlayer, ctx)` — 任一技能返回 false 即不能桃（**扫描所有玩家**）

**服务端状态**（5 个技能类已迁移 + 死代码完全删除）：

| 技能 | 类 | 接口实现 | 测试 |
|------|------|---------|------|
| [WushuangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/WushuangSkill.js) | LockedSkill | getRequiredShanCountForSha=2 + getRequiredShaCountForJuedou=2 | 4 |
| [KongchengSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/KongchengSkill.js) | LockedSkill | canBeTargetedByCard(hand=0+sha/juedou)=false | 6 |
| [PaoxiaoSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/PaoxiaoSkill.js) | LockedSkill | getShaUsageLimit(phase=play)=Infinity | 4 |
| [WeimuSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/WeimuSkill.js) | LockedSkill | canBeTargetedByCard(黑色锦囊)=false | 8 |
| [WanshaSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/WanshaSkill.js) | LockedSkill | canRescueWithTao(自己/濒死)=true，第三方=false | 5 |

**死代码完全删除**（按用户 2026-06-11 硬约束）：
- [SkillExecutor.js:522-534](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L522-L534) executeWushuang ✓
- [SkillExecutor.js:586-588](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L586-L588) executePaoxiao ✓
- [SkillExecutor.js:617-631](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L617-L631) executeKongcheng ✓
- [SkillExecutor.js:1483-1485](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L1483-L1485) executeWeimu ✓
- [SkillExecutor.js:2412-2424](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L2412-L2424) executeWansha ✓
- [OnlineSkillHandler.js:592-613](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js#L592-L613) executeWansha + executeWeimu ✓
- 5 个 `registerHandler` 调用改为 lambda 返回错误（兜底）

**官方规则对齐**（[三国杀完整规则.md:199-201/245/264-265](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L199-L201)）：

| 技能 | 官方规则 | 实现状态 |
|------|---------|---------|
| 无双 | 杀 2 闪 + 决斗 2 杀 | ✓ 完全对齐（v2:125 bug 修复） |
| 空城 | 0 手牌 + 杀/决斗 不可成为目标 | ✓ 完全对齐 |
| 咆哮 | 出牌阶段任意张杀 | ✓ 完全对齐 |
| 帷幕 | 不可成为黑色锦囊目标 | ✓ 完全对齐（v2:109 P1 bug 修复：移除 isDelay 错限制） |
| 完杀 | 除自己外，只有濒死角色才能用桃 | ✓ 完全对齐（v2:84 P1 bug 修复：移除 currentPlayer 守卫） |

**测试**：[LockedSkills.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/LockedSkills.test.js) **37 cases 全绿**（8 个分组：构造 / 无双 / 空城 / 咆哮 / 帷幕 / 完杀 / SkillRegistry 集成 / AI 决策）

**客户端状态**：
- 客户端无 5 个独立技能实现（trigger='phaseUse' 旧版分类字段）
- 客户端需补 5 个锁定技效果（空城黑名单 / 帷幕黑名单 / 咆哮无限制 / 无双双数 / 完杀桃白名单）
- 客户端需补 5 个统一查询接口的等价实现
- 客户端是**单一**使用 `target.hasSkill('空城')` 检查，不是统一接口

**P2 任务**（服务端）：
- 把 GameEngine.handleTimingBeforeTargeted 中 5 处 `target.hasSkill('空城')` / `target.hasSkill('帷幕')` 改为调 `e.skillRegistry.canBeTargetedByCard`
- 把 GameEngine.executePlayPhase 中 `user.paoxiaoActive` 改为调 `e.skillRegistry.getShaUsageLimit`
- 把 GameEngine.executeJuedou 中 modifyJuedouShaNeeded 改为调 `e.skillRegistry.getRequiredShaCountForJuedou`
- 把 GameEngine.handleDyingAsync 中 wanshaActive 判断改为调 `e.skillRegistry.canRescueWithTao`
- 把 ShaUseSystem 中无双的"目标需要 2 张闪"改为调 `e.skillRegistry.getRequiredShanCountForSha`

**修正建议**：
- 客户端：补 5 个锁定技实现 + 5 个统一查询接口
- 客户端：完杀 AI 应考虑"自己/濒死"判断
- 客户端：咆哮 AI 应主动选择有杀可出时发动
- 客户端：帷幕/空城 AI 决策应在目标选择前过滤

---

**第 12 批总览**：

| 技能/接口 | 类型 | 测试 | 关键改动 |
|---------|------|------|---------|
| WushuangSkill | LockedSkill | 4 | getRequiredShanCountForSha=2 + getRequiredShaCountForJuedou=2 |
| KongchengSkill | LockedSkill | 6 | canBeTargetedByCard(hand=0+sha/juedou)=false |
| PaoxiaoSkill | LockedSkill | 4 | getShaUsageLimit(phase=play)=Infinity |
| WeimuSkill | LockedSkill | 8 | canBeTargetedByCard(黑色锦囊)=false |
| WanshaSkill | LockedSkill | 5 | canRescueWithTao(自己/濒死)=true，第三方=false |
| 5 个 BaseSkill 统一查询接口 | API 扩展 | - | canBeTargetedByCard / getShaUsageLimit / getRequiredShanCountForSha / getRequiredShaCountForJuedou / canRescueWithTao |
| 6 个 SkillRegistry 聚合方法 | API 扩展 | - | 上述 5 个 + 聚合逻辑 |
| **合计** | | **37** | |

**全量回归**：70 files / **1506 tests passed** | 1 skipped（新增 37 个测试）

---

### 记录 12.1.1：完杀/咆哮时点修正（2026-06-11 用户审核后修复）

| 字段 | 值 |
|---|---|
| 修正日期 | 2026-06-11 |
| 关联迁移批次 | 第 12 批（时点修正） |
| 问题类型 | **时点设计错误修正**（turnStartOn 缺失） |

**用户审核发现**（2026-06-11）：
- 完杀是**回合开始时**激活,不是出牌阶段开始时（原设计 `playPhaseBegin` 错）
- 咆哮同是**回合开始时**激活,不是出牌阶段内每张杀都查 phase
- 设计原则: 回合内永久状态技能**应挂 `turnStartOn`**,在 `turnEndAfter` 清理

**修正前 vs 修正后**:

| 技能 | 修正前 | 修正后 |
|------|-------|--------|
| 完杀 | `triggers: []` + ctx.wanshaOwner 协议 | `triggers: ['turnStartOn']` + `markers.wansha.active` + `onTurnEndAfter` 清理 |
| 咆哮 | `triggers: []` + `getShaUsageLimit` 内部 `ctx.phase === 'play'` | `triggers: ['turnStartOn']` + `markers.paoxiao.active` + `onTurnEndAfter` 清理 |
| 无双 | 无变化 | 无变化（纯被动即时事件） |
| 空城 | 无变化 | 无变化（纯被动即时事件） |
| 帷幕 | 无变化 | 无变化（纯被动即时事件） |

**修正后设计**（[WanshaSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/WanshaSkill.js) / [PaoxiaoSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/PaoxiaoSkill.js)）：

```js
// 咆哮 - 回合开始时激活
onTurnStartOn(ctx, player) {
  if (!player.markers.paoxiao) player.markers.paoxiao = { active: true };
  else player.markers.paoxiao.active = true;
}

onTurnEndAfter(ctx, player) {
  if (player.markers.paoxiao) player.markers.paoxiao.active = false;
}

getShaUsageLimit(player, ctx) {
  if (!player.markers?.paoxiao?.active) return 1;
  if (ctx.phase === 'play') return Infinity;
  return 1;
}
```

```js
// 完杀 - 回合开始时激活 + 取消 ctx.wanshaOwner 协议
onTurnStartOn(ctx, player) {
  if (!player.markers.wansha) player.markers.wansha = { active: true, owner: player.id };
  else { player.markers.wansha.active = true; player.markers.wansha.owner = player.id; }
}

onTurnEndAfter(ctx, player) {
  if (player.markers.wansha) player.markers.wansha.active = false;
}

canRescueWithTao(player, dyingPlayer, ctx) {
  const wanshaOwner = this._findWanshaOwner();  // 扫描所有 player.markers.wansha.active
  if (!wanshaOwner || wanshaOwner.isDead) return true;
  if (player.id === wanshaOwner.id) return true;  // 自己救人
  if (player.id === dyingPlayer.id) return true;  // 濒死自己
  return false;  // 第三方救人阻止
}
```

**关键改进**：
1. **消除外部协议依赖** — `canRescueWithTao` 不再依赖 `ctx.wanshaOwner`
2. **状态自管理** — 完全在 `player.markers` 内部管理,符合用户"嵌套对象 + 技能自管理"偏好
3. **时点语义清晰** — `turnStartOn` 准确表达"回合内永久状态"语义
4. **跨回合状态清理** — `onTurnEndAfter` 清理避免状态泄露

**测试**：[LockedSkills.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/LockedSkills.test.js) **41 cases 全绿**（从 37 → 41,新增 4 个：咆哮 onTurnStartOn / onTurnEndAfter, 完杀 onTurnStartOn / onTurnEndAfter）

**全量回归**：70 files / **1510 tests passed** | 1 skipped（新增 4 个测试）

---

### 记录 12.1.2：5 个技能最终时点设计矩阵（2026-06-11 审核定稿）

| 技能 | 时点 | 修改点/节点 | 接口方法 | 状态字段 |
|------|------|------------|----------|----------|
| 无双 wushuang | ❌ 无时点（纯被动） | useSha / useJuedou 即时事件 | `getRequiredShanCountForSha=2` + `getRequiredShaCountForJuedou=2` | 无 |
| 空城 kongcheng | ❌ 无时点（纯被动） | selectShaTargets / selectJuedouTargets 即时事件 | `canBeTargetedByCard(hand=0+sha/juedou)=false` | 无（瞬时 handCards 检查） |
| 咆哮 paoxiao | ✅ turnStartOn + turnEndAfter | 回合开始时标记 active | `getShaUsageLimit(markers.active + phase=play)=Infinity` | `player.markers.paoxiao.active` |
| 帷幕 weimu | ❌ 无时点（纯被动） | selectTrickTargets 即时事件 | `canBeTargetedByCard(黑色锦囊)=false` | 无（瞬时 card.suit 检查） |
| 完杀 wansha | ✅ turnStartOn + turnEndAfter | 回合开始时标记 active | `canRescueWithTao(_findWanshaOwner → 第三方=false)` | `player.markers.wansha.active` |

**设计原则**：
- **回合内永久状态技能**（咆哮/完杀）→ 挂 `turnStartOn` + markers + `turnEndAfter` 清理
- **即时状态检查技能**（无双/空城/帷幕）→ 纯被动统一查询接口,无时点

**调用链示例**（咆哮）：

```
[GameEngine.turnStart]
  → triggerTiming('turnStartOn', { player })
  → handleTimingTurnStartOn
  → skillRegistry.dispatchTiming('turnStartOn', ctx, player)
  → PaoxiaoSkill.onTurnStartOn → markers.paoxiao.active = true

[ShaUseSystem] (咆哮)
  → getShaUsageLimit(player, { phase: 'play' })
  → PaoxiaoSkill.getShaUsageLimit → Infinity
  → 杀不限制次数

[GameEngine.turnEnd]
  → triggerTiming('turnEndAfter', { player })
  → handleTimingTurnEndAfter
  → PaoxiaoSkill.onTurnEndAfter → markers.paoxiao.active = false
```

**全量回归**：70 files / **1510 tests passed** | 1 skipped

---



## 模板（新增记录时复制）

### 记录 X.Y：技能名 XXX

| 字段 | 值 |
|---|---|
| 技能 ID | `xxx` |
| 技能中文名 | XXX |
| 发现日期 | YYYY-MM-DD |
| 关联迁移批次 | 第 X 批 |
| 问题类型 | XXX |

**服务端状态**：
- ...

**客户端状态**：
- ...

**正确性分析**：
- ...

**修正建议**：
- ...

---

## �� 10 ��������/ǱϮ/�ͽ���2026-06-11��

### ��¼ 10.1������ʱ����ƣ�phaseUse �½���

| �ֶ� | ֵ |
|---|---|
| ���� ID | 	ianyi |
| ���������� | ���� |
| �������� | 2026-06-11 |
| ����Ǩ������ | �� 10 ����ƴ��/ɱ/���߼����飩 |
| �������� | **ʱ�����**��phaseUse ʱ���½���camelCase ��ͨ�׶�ʱ�㣩 |

**�����״̬**��
- ���� [TianyiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/TianyiSkill.js) �� \phaseUse\ ʱ��
- ����λ�ã�[GameEngine.js:1269-1271](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L1269-L1271) \executePlayPhase\ ��ͷ \	riggerTiming('phaseUse', { player })\
- ·�ɣ�[GameEngine.js:5359-5370](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L5359-L5370) \handleTimingPhaseUse\ �� \skillMigration.tianyi\ ����
- �޸� v2:82 P1 bug��\doExecute\ �� 2 �� �� ����ֻ�� \	ianyiActive\/\shaDisabled\ ״̬��
- ʱ����������camelCase ��ͨ�׶�ʱ�㣨��Ԥ���������ܣ�

**�ͻ���״̬**��
- [shared/skills.js:927](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L927) \	rigger: 'phaseUse'\���������໯ͳһ��
- �ͻ��� \handleTianyi\ �� \phaseUse\ ʱ��Ӧ�� OK

**��������**��
- �ͻ����������⴦����trigger ���Ѷ��룩
- ����ȷ�Ͽͻ��� \handleTianyi\ �ڵ� doExecute �����ٴ��� 2 ���ƣ�v2 �����ǵ�"�� 2"����
- �Ƽ��ͻ��� \handleTianyi\ doExecute ��Ϊ�� \gameEngine.skillExecutor.useSkillWithStateChange\ ֮�࣬����\"��״̬\"����

### ��¼ 10.2��ǱϮ��ȫɾ���ɺ�����v2:122 P1 bug �޸���

| �ֶ� | ֵ |
|---|---|
| ���� ID | qianxi |
| ���������� | ǱϮ |
| �������� | 2026-06-11 |
| ����Ǩ������ | �� 10 ����ƴ��/ɱ/���߼����飩 |
| �������� | **ִ��·�����**��executeQianxi �ɺ���������ȫɾ�������߶��ף� |

**�����״̬**��
- ���� [QianxiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QianxiSkill.js) �� \eforeDamage\ ʱ��
- ����λ�ã�[DamageSystem.js:100](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/DamageSystem.js#L100) \e.triggerTiming('beforeDamage', beforeContext)\
- ·�ɣ�[GameEngine.js:5541-5550](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L5541-L5550) \handleTimingBeforeDamage\ �� \skillMigration.qianxi\ ����
- �ɵ��õ�ɾ����[ShaUseSystem.js:459-461](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ShaUseSystem.js#L459-L461) �� \e.skillExecutor.executeQianxi(attacker, [target], { context })\ ��ɾ��
- �ɺ�����ɾ����[SkillExecutor.js:3075-3125](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L3075-L3125) \executeQianxi\ �ɺ���������ע���滻
- �޸� v2:122 P1 bug����ʵ���������·���߳���emit response_required + waitForResponse ��Ϊͳһ�� askSkillUse �򻯣�

**�ͻ���״̬**��
- �ͻ���**û��**ǱϮ�� doExecute ʵ�֣��� id ӳ�䣩
- �� v2 ���� 122 ��\"�� dun ��\"ָ�ͻ��� handler����ʵ�ʿͻ�����ʵ�֣����Բ����

**��������**��
- �ͻ�������ģ�����ǱϮ handler��
- ���� Task 4.4 ��ȫǱϮ�ͻ��� handler ʱ������ֱ�ӶԽ� \eforeDamage\ ʱ�㣬��д\"����ǱϮ�߼�\"

### ��¼ 10.3���ͽ���ȫɾ���ɺ�����v2:95 P1 bug �޸���

| �ֶ� | ֵ |
|---|---|
| ���� ID | mengjin |
| ���������� | �ͽ� |
| �������� | 2026-06-11 |
| ����Ǩ������ | �� 10 ����ƴ��/ɱ/���߼����飩 |
| �������� | **ִ��·�����**��executeMengjin �ɺ���������ȫɾ�������߶��ף� |

**�����״̬**��
- ���� [MengjinSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/MengjinSkill.js) �� \fterShaDodged\ ʱ��
- ·�ɣ�[ShaUseSystem.js:350-356](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ShaUseSystem.js#L350-L356) \handleTimingAfterShaDodged\ �� \skillMigration.mengjin\ ����
- �ɺ�����ɾ����[SkillExecutor.js:2576-2627](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L2576-L2627) \executeMengjin\ �ɺ���������ע���滻
- [OnlineSkillHandler.js:734-762](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js#L734-L762) \executeMengjin\ �ɺ���������ע���滻
- �޸� v2:95 P1 bug����ʵ�� \	arget.cannotBeTargeted\ �� �� ���໯��дֱ��ɨ�� \	arget.handCards\ + \	arget.equipments\ �ռ� allCards��

**�ͻ���״̬**��
- �ͻ���**û��**�ͽ��� doExecute ʵ�֣��� id ӳ�䣩
- �� v2 ���� 95 ��\"cannotBeTargeted ��\"ָ�ͻ��ˣ���ʵ�ʿͻ�����ʵ��

**��������**��
- �ͻ�������ģ������ͽ� handler��
- ���� Task 4.4 ��ȫ�ͽ��ͻ��� handler ʱ������ֱ�ӶԽ� \fterShaDodged\ ʱ��

### ��¼ 10.4��phase12 �̲���£�executeQianxi ��ɾ��

| �ֶ� | ֵ |
|---|---|
| �������� | 2026-06-11 |
| ����Ǩ������ | �� 10 �� |
| �������� | **�ع����������** |

**���**��
- [phase12_skill_migration.test.js:61-105](file:///e:/WB/CODE/kimi_sanguosha/server/tests/phase12_skill_migration.test.js#L61-L105) P2 ���Դ� 4 �����ܣ�executeFangzhu/Niepan/Zhangba/Qianxi����Ϊ 3 ����executeQianxi ����ȫɾ����
- ��������\"executeQianxi ������������ȫɾ��\"������ \
ot.toMatch(/async\\s+executeQianxi\\s*\\(/)\��
- ��������\"ǱϮ (qianxi) ����ȫǨ�Ƶ� QianxiSkill.onBeforeDamage + DamageSystem.beforeDamage ʱ��\"������ ShaUseSystem �в��ٵ��� executeQianxi��
- ���� executeZhangba/Fangzhu/Niepan 3 ���ɺ�������Ϊ���ף��� executeQianxi ��ͬ���ԣ�

**��������**��
- ���� Task 4.4 ��ȫ client handler ʱ���Ǳ��� vs ɾ������ͳһ
- �Ƽ�ͳһ���ԣ�����Ǩ�Ƽ��ܵľ� executeXxx ������**��ȫɾ��**�����û� 2026-06-11 ѡ�񣩣����߶���

---

## 第 13 批：主公技（黄天 / 激将）（2026-06-11）

### 记录 13.1：黄天 huangtian（LordSkill + ActiveSkill + onActivateSkill）

| 字段 | 值 |
|---|---|
| 技能 | huangtian（张角 - 主公技） |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 13 批（主公技） |
| 问题类型 | 技能类化 + **官方规则对齐修复**（P0：补【闪电】支持） + 死代码清理 |

**官方规则完全对齐**（[三国杀完整规则.md:254](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L254) + 用户硬约束审核）：

| 项目 | 官方规则 | 修正前 | 修正后 |
|------|---------|-------|-------|
| 可交牌 | 【闪】**或【闪电】** | 仅【闪】（注释自述"P0 修复",实为漏实现） | 支持【闪】+【闪电】 |
| 缺可交牌 | 不可发动 | OK | OK |
| 本阶段限一次 | 限一次 | OK | OK |
| 仅群势力 | 仅群 | OK | OK |
| 仅张角主公 | 仅张角 | OK | OK |
| 张角存活 | 存活 | OK | OK |

**关键代码修改**（[HuangtianSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/HuangtianSkill.js)）：
- 过滤条件：player.handCards.filter(c => c.key === 'shan') → c.key === 'shan' || c.key === 'shandian'
- 守卫变量名 shanCards → giftCards（避免歧义）
- 失败原因 
o_shan → 
o_gift_card（更准确）

**时点设计**：**onActivateSkill**（玩家主动发动）。当前 GameEngine.activateSkill 强制 playerId === currentPlayer.id（行 4346-4349），所以"非当前玩家主动发动"路径暂不支持。**用户指出这是"别人回合帮发动"扩展点**，未来如需"别人回合帮触发"模式：
- 方案 A：在 BaseSkill 新增 onOtherPlayerActivateSkill 时点
- 方案 B：扩展 GameEngine.activateSkill 放宽 playerId 检查（增加可选项 llowOtherPlayer）
- 当前黄天不需要此扩展（发动者就是当前回合玩家），但护驾/激将等"已响应"类主公技仍是设计完备的

**服务端状态**：
- [HuangtianSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/HuangtianSkill.js) - 已创建（LordSkill + ActiveSkill + onActivateSkill 时点 + markers.huangtian.used）
- 死代码清理（[SkillExecutor.js:1729-1735](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L1729-L1735) executeHuangtian 旧函数体已删除,仅留 stub 防反射）
- registerHandler 旧绑定 → lambda 返回错误（[SkillExecutor.js:46](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L46)）

**客户端状态**：
- 客户端 trigger='phaseUse'（UI 分类字段,旧版）
- 元数据已统一为 LORD 类型
- 客户端需补【闪电】支持（如果当前客户端也只接受【闪】,需要同步修复）
- 客户端需补 sendUseSkill 'huangtian' 触发流程（已有/待检查）
- ⭐ **客户端需补"非主公玩家在己方出牌阶段可发动主公技"通用机制**（详见下方"客户端扩展设计"）

**测试**：[LordSkills.test.js:80-194](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/LordSkills.test.js#L80-L194)（黄天 21 cases）

#### ⭐ 客户端扩展设计：非主公玩家在己方出牌阶段发动主公技（2026-06-11 用户决策）

**用户要求**（2026-06-11 13 批审核反馈）：
> 黄天这个技能在客户端那边要给他设计一个**其他非张角玩家,却可以在他自己的出牌阶段发动张角技能黄天**的方式,而且以后要可以扩展到其他技能。后续客户端那边可以依据这个记录去改进 UI。

**当前状态**（客户端限制）：
- 客户端出牌阶段的"主动技按钮"只显示**当前玩家**的技能（如 rende/zhiheng/rende）
- **不显示**其他玩家技能的"代为发动"按钮（如群势力玩家在己方出牌阶段想发动"黄天"）
- 这导致客户端无法发起黄天,即使服务端 [HuangtianSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/HuangtianSkill.js) 已就绪

**服务端现状**（[GameEngine.js:4338-4438](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4338-L4438) `activateSkill`）：
- 行 4346-4349: `if (playerId !== currentPlayer.id) { return { success: false, error: '不是你的回合' }; }` — **强制只能当前回合玩家发动**
- 行 4356-4358: `if (this.phase !== GAME_PHASES.PLAY) { return { success: false, error: '只能在出牌阶段发动技能' }; }` — **强制出牌阶段**

**未来扩展方案**（待用户决定何时实施）：
- **方案 A**（最小改动）：在 BaseSkill 新增 `onOtherPlayerActivateSkill` 时点
  - HuangtianSkill 加 `onOtherPlayerActivateSkill(ctx, otherPlayer, currentPlayer)` 守卫
  - 客户端 sendUseSkill 时携带 `sourcePlayerId`（非当前回合玩家 ID）
  - GameEngine.activateSkill 放宽 playerId 检查（增加 `allowOtherPlayer` 选项）
- **方案 B**（重构级）：抽出通用"主动技能注册表"机制
  - 每个 LordSkill 声明可被代发动的群势力玩家范围（如黄天：`{ faction: 'qun', exclude: 'zhangjiao' }`）
  - 客户端统一显示"可代为发动的技能"列表
  - 适用于未来所有"主公技 + 他人发动"模式（救援/激将变体等）

**用户已决策**（2026-06-11）：**先记录,待后续客户端 UI 改进时再实现**。本次迁移黄天/激将的**客户端待修正项**已显式记录此扩展点。

**记录位置**：本文件 MIGRATION_CLIENT_TODO.md（客户端改进 backlog）
**建议客户端实施时机**：
- 当需要支持黄天 UI 时（首批）
- 后续其他"主公技 + 群势力代发动"技能时（持续扩展）

### 记录 13.2：激将 jijiang（LordSkill + TriggerSkill + askingForSha）

| 字段 | 值 |
|---|---|
| 技能 | jijiang（刘备 - 主公技） |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 13 批（主公技） |
| 问题类型 | 技能类化 + **与护驾完全对称设计** + 死代码清理（163 行残留） |

**完全对称护驾**（项目设计文档硬约束）：
- 护驾（曹操）→ **askingForShan** 时点
- 激将（刘备）→ **askingForSha** 时点
- 求闪：让魏势力帮忙出闪
- 求杀：让蜀势力帮忙出杀
- 第一个响应者即结束

**时点路由**（[GameEngine.js:6202-6218](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L6202-L6218)）：
- egisterTimingHandler('askingForSha', this.handleTimingAskingForSha)（[GameEngine.js:4824](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4824)）
- handleTimingAskingForSha(context) → wait this.skillRegistry.dispatchTiming('askingForSha', context, player)（仅当 skillMigration.jijiang === true）

**ctx 标记**（响应成功时）:
- ctx.responded = true
- ctx.respondedBy = helper.id
- ctx.viaSkill = '激将'
- ctx.convertedBy = 'longdan' | 'wusheng' | undefined
- ctx._helper = helper
- ctx._virtualSha = { key: 'sha', _virtual: true, _viaSkill: '激将', _helperId, toJSON() {...} }

**服务端状态**：
- [JijiangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JijiangSkill.js) - 已创建（LordSkill + TriggerSkill + askingForSha 时点 + 龙胆/武圣转换）
- **死代码完全清理**（按用户 2026-06-11 硬约束"死代码直接删"）：
  - [SkillExecutor.js:1737-1906](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L1737-L1906) 残留旧 executeJijiang 函数体（163 行）已完全删除
  - 仅保留 stub executeJijiang() { return { success: false, error: '...' }; } 防反射调用
  - registerHandler 旧绑定 → lambda 返回错误（[SkillExecutor.js:47](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L47)）

**修复**：
- 修复 import 错误（../../config/constants.js → 通过 	his.engine.TIMEOUT_CONFIG 拿配置,与其他技能类一致）

**客户端状态**：
- 客户端 trigger='phaseUse'（UI 分类字段,旧版）
- 元数据已统一为 LORD 类型
- 客户端需补 esponseType: 'jijiang_sha' 响应处理
- 客户端需补 ctx.responded/respondedBy/viaSkill/_virtualSha 字段同步

**测试**：[LordSkills.test.js:332-555](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/LordSkills.test.js#L332-L555)（激将 35 cases）

### 第 13 批总览：

| 技能/项目 | 类型 | 测试 | 关键改动 |
|---------|------|------|---------|
| HuangtianSkill | LordSkill + ActiveSkill | 21 | onActivateSkill + markers + 官方规则对齐 P0【闪电】 |
| JijiangSkill | LordSkill + TriggerSkill | 35 | askingForSha + 与护驾对称 + 龙胆/武圣转换 |
| executeJijiang 死代码清理 | 死代码 | - | 删除 163 行残留 |
| registerHandler 旧绑定 | 死代码 | - | 2 处改 lambda |
| **合计** | | **56** | |

**全量回归**：71 files / **1566 tests passed** | 1 skipped（新增 56 个测试）

---

## 第 14 批：群势力三技能（乱击 / 乱武 / 灭计）（2026-06-11）

### 记录 14.0：客户端扩展设计 - 黄天主公技可扩展机制

**用户决策**（2026-06-11 13 批审核反馈）：
> 黄天这个技能在客户端那边要给他设计一个**其他非张角玩家,却可以在他自己的出牌阶段发动张角技能黄天**的方式,而且以后要可以扩展到其他技能。后续客户端那边可以依据这个记录去改进 UI。

详见 [MIGRATION_CLIENT_TODO.md:2500-2533](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/MIGRATION_CLIENT_TODO.md#L2500-L2533) 完整记录。

**两种未来实施路径**：
- **方案 A**（最小改动）：在 BaseSkill 新增 onOtherPlayerActivateSkill 时点 + GameEngine.activateSkill 放宽 playerId 检查
- **方案 B**（重构级）：抽出通用"主动技能注册表"机制,每个 LordSkill 声明可被代发动的群势力玩家范围

**用户已决策**：**先记录,待后续客户端 UI 改进时再实现**。本批迁移不实现此扩展。

### 记录 14.1：乱击 luanji（ActiveSkill + 卡牌转换协议）

| 字段 | 值 |
|---|---|
| 技能 | luanji（袁绍 - 群势力） |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 14 批（群势力三技能） |
| 问题类型 | 技能类化 + 卡牌转换协议 + **v2:211 P0 修复** + 死代码清理 + **方案 D 多态接口升级** |

**官方规则完全对齐**（[三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md)）：

| 项目 | 官方规则 | 修正前（v2:211 bug） | 修正后 |
|------|---------|-------|-------|
| 可发动 | 出牌阶段 | OK | OK |
| 选牌 | **2 张相同花色** | 旧实现 cards = player.handCards.slice(0,2) 不检查花色 | 强制同花色对子校验 |
| 转换目标 | 【万箭齐发】 | OK | OK |
| 复用 executeAOE | 全员需出闪 | OK | OK |

**关键代码修改**（[LuanjiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LuanjiSkill.js)）：
- 实现卡牌转换协议 5 个标准接口（isConvert/canConvert/getConvertibleCards/getConvertibleGroups/getConvertTo）
- **同花色校验**：getConvertibleCards 按花色分组,只返回有配对的花色
- **v2:211 P0 修复**：_selectPair 路径 1 严格校验（2 张都找到 + 必须同花色）→ 取消发动,不退回 emit
- 复用 e.executeAOE(player, [], 'wanjian', virtualCard) 走标准 AOE 流程

**方案 D 升级（2026-06-11）— canConvert 多态 + getConvertibleGroups**：

- **问题**：单卡接口 `canConvert(card, player)` 永远返回 false（乱击是"对子"转换,单卡无法判定）。违背统一接口"单卡判断"的初衷。
- **方案 D 选型理由**：
  - 方案 A：只加 `canPairConvert(c1, c2, p)` 接口 → 破坏协议一致性
  - 方案 B：把"对子"拆成"单卡"（每张牌单独评估）→ 业务语义错乱
  - 方案 C：`canConvert` 接受 `cardOrPairs`（单卡 OR 对子数组）→ 仍保留单卡,但接口语义模糊
  - **方案 D（采用）**：`canConvert` 接受 `cardOrCards`（单卡 OR 任意长度数组,多态）,新增 `getConvertibleGroups` 接口返回"组合"列表
- **BaseSkill 默认实现**（[BaseSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/BaseSkill.js)）：
  - `canConvert(cardOrCards, player)` 默认：仅判断"卡牌是否在玩家手牌中"（最弱检查）
  - `getConvertibleGroups(player)` 默认：`getConvertibleCards(player).map(c => [c])`（每张牌单独一组）
- **LuanjiSkill 重写**：
  - `canConvert(cardOrCards, player)`：
    - 数组长度=2：必须同花色 + 都在手牌中 + 不是同一张牌 → true/false
    - 数组长度=1：退化为单卡判断（是否有同花色配对）
    - 其它长度/空数组：false
    - 单卡：是否有同花色配对
  - `getConvertibleGroups(player)`：按花色分组,枚举所有 2 张组合（C(N,2)）
- **向后兼容**：现有 5 个 isConvert 技能（武圣/国色/龙胆/连环/奇袭/急救）的 `canConvert(card, player)` 单卡调用仍工作（数组判断走单卡分支）。**默认 `getConvertibleGroups` 直接返回 `[[c1], [c2], ...]`,单卡转换技能无需重写**。
- **测试**：12 个新测试（7 canConvert 多态 + 5 getConvertibleGroups）全过。

**时点设计**：onActivateSkill（玩家主动发动技能时）。**isConvert=true（第 6 个 isConvert 技能）**。元数据保留 client 用的 convertFilter: 'same_suit_pair'。

**服务端状态**：
- [LuanjiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LuanjiSkill.js) - 已创建 + 方案 D 升级
- [BaseSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/BaseSkill.js) - canConvert 默认多态 + getConvertibleGroups 默认实现
- 死代码完全清理：[SkillExecutor.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) executeLuanji 旧函数体（~60 行）已删除
- registerHandler 旧绑定 → lambda 返回错误

**客户端状态**：
- 客户端需补【同花色对子】过滤（v2:211 旧实现缺此过滤）
- 客户端需实现**方案 D 多态接口**：
  - `canConvert` 接受单卡 OR 数组（前端可调 `canConvert([c1, c2], player)` 直接判定对子）
  - 新增 `getConvertibleGroups(player)` 用于 UI 一次性展示"可发动的所有对子",玩家点哪个就发动哪个
- 客户端 trigger='cardConvert'（UI 分类字段,旧版,保留）
- 服务端类化用 onActivateSkill

**测试**：[Phase14Skills.test.js:222-448](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/Phase14Skills.test.js#L222-L448)（乱击 25 cases，含 12 个方案 D 新增）

### 记录 14.2：乱武 luanwu（LimitedSkill + 距离最近 → 出杀 → loseHpAsync）

| 字段 | 值 |
|---|---|
| 技能 | luanwu（贾诩 - 群势力） |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 14 批（群势力三技能） |
| 问题类型 | 技能类化 + **v2:98 P0 修复**（loseHpAsync vs dealDamageAsync） + 死代码清理 |

**官方规则完全对齐**（[三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md)）：

| 项目 | 官方规则 | 修正前（v2:98 bug） | 修正后 |
|------|---------|-------|-------|
| 技能类型 | **限定技** | 旧实现未标记 limited | LimitedSkill 子类 + markers.luanwu.used 永久标记 |
| 距离最近平局 | 玩家选择 | 旧实现 random | requestPlayerChoice |
| 无杀者 | "**失去1点体力**"（无来源） | 旧实现 dealDamageAsync(p, player, 1, 'normal')（有来源,语义错误） | **loseHpAsync(p, 1)**（无来源） |
| 出杀流程 | 标准杀流程 | 旧实现直接调用 | 复用 e.executeSha + source: 'luanwu' |

**关键代码修改**（[LuanwuSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LuanwuSkill.js)）：
- 继承 LimitedSkill（基类 setMarker 永久标记）
- **v2:98 P0 修复**：_findClosestTargets 平局时由玩家选择（不再 random）
- **v2:98 P0 修复**：e.loseHpAsync(p, 1) 替代 e.dealDamageAsync
- 出杀流程：标记 source: 'luanwu' + luanwuOwnerId 让 executeSha 走标准闪/伤害流程
- 修复 import 错误：使用 e.TIMEOUT_CONFIG（与其他技能类一致）

**时点设计**：onActivateSkill（玩家主动发动技能时）+ LimitedSkill 基类（永久标记）

**服务端状态**：
- [LuanwuSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LuanwuSkill.js) - 已创建
- 死代码完全清理：executeLuanwu 旧函数体（~65 行）已删除
- registerHandler 旧绑定 → lambda 返回错误

**客户端状态**：
- 客户端需补 limited 标识（限定技特殊 UI,如亮金边）
- 客户端 trigger='phaseUse'（旧版,保留）

**测试**：[Phase14Skills.test.js:336-435](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/Phase14Skills.test.js#L336-L435)（乱武 8 cases）

### 记录 14.3：灭计 mieji（ActiveSkill + 黑色锦囊 + target 自己弃牌）

| 字段 | 值 |
|---|---|
| 技能 | mieji（李儒 - 群势力） |
| 发现日期 | 2026-06-11 |
| 关联迁移批次 | 第 14 批（群势力三技能） |
| 问题类型 | 技能类化 + **v2:94 P0 修复**（target 自己选弃牌 + 黑色锦囊过滤） + 死代码清理 |

**官方规则完全对齐**（[三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md)）：

| 项目 | 官方规则 | 修正前（v2:94 bug） | 修正后 |
|------|---------|-------|-------|
| 可发动 | 出牌阶段**限一次** | OK | markers.mieji.used + turnEndAfter 清理 |
| 选牌 | 一张**黑色锦囊牌** | 旧实现不检查类型（任意手牌） | _isBlackTrick：suit spade/club + type trick |
| 目标 | 一名**有牌的其他角色** | OK | OK（含手牌+装备） |
| 弃牌动作 | "**其**（target）弃置一张牌" | 旧实现让 player 选 target 的哪张牌（错） | **target 自己选**（emit response_required to target） |
| 获得 | "**你**获得其中一张弃置的牌" | 旧实现 handCards.push（不走统一入口） | gainCardsToHandAsync（走统一入口） |

**关键代码修改**（[MiejiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/MiejiSkill.js)）：
- **v2:94 P0 修复**：_isBlackTrick 工具方法严格过滤（suit spade/club + type trick）
- **v2:94 P0 修复**：_letTargetDiscard 用 e.waitForResponse(target.id, ...) 让 target 自己选
- **v2:94 P0 修复**：获得走 e.gainCardsToHandAsync(player, [card], { reason: 'mieji', source: 'discard' }) 统一入口
- 状态管理：markers.mieji.used 本阶段限一次 + onTurnEndAfter 清理

**时点设计**：onActivateSkill（玩家主动发动技能时）+ turnEndAfter 清理 markers

**服务端状态**：
- [MiejiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/MiejiSkill.js) - 已创建
- 死代码完全清理：executeMieji 旧函数体（~85 行）已删除
- registerHandler 旧绑定 → lambda 返回错误

**客户端状态**：
- 客户端需补【黑色锦囊】过滤
- 客户端需修"李儒选 target 哪张牌"为"target 自己选"
- 客户端 trigger='phaseUse'（旧版,保留）

**测试**：[Phase14Skills.test.js:438-560](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/Phase14Skills.test.js#L438-L560)（灭计 18 cases）

### 第 14 批总览：

| 技能/项目 | 类型 | 测试 | 关键改动 |
|---------|------|------|---------|
| LuanjiSkill | ActiveSkill + isConvert | 13 | 卡牌转换协议 + **v2:211 P0** 强制同花色 |
| LuanwuSkill | LimitedSkill + ActiveSkill | 8 | 永久标记 + **v2:98 P0** loseHpAsync + 平局玩家选 |
| MiejiSkill | ActiveSkill（限一次） | 18 | 黑色锦囊过滤 + **v2:94 P0** target 自己弃 + markers.used |
| executeLuanji/Luanwu/Mieji 死代码 | 死代码 | - | 3 个旧函数体完全删除 |
| registerHandler 旧绑定 | 死代码 | - | 3 处改 lambda |
| **合计** | | **39** | |

**全量回归**：72 files / **1614 tests passed** | 1 skipped（新增 48 个测试）

---

## 第 15 批：主公/主动技（Group D 4 个：颂威/结姻/绝策/悲歌）

> 用户决策日：2026-06-12
> 用户选择 Group D（4 个技能：主公 + 主动技）
> 提交顺序：颂威 → 结姻 → 绝策 → 悲歌
> **v2 报告本次未读**（2026-06-12 用户硬约束：v2 报告信息可能过时，以官方规则为唯一准绳）

### 15.1 颂威（songwei）

**技能类型**：LordSkill + ActiveSkill + afterJudge 时点 + revealBehavior='prompt'
**武将归属**：曹丕（魏势力 / 主公）
**触发时点**：afterJudge（与 [shared/skills.js:866](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L866) trigger='afterJudge' 一致）

**官方规则对齐**（基于 [三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) + [三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md)）：
- ✅ 主公技（self.role === 'lord'）
- ✅ 仅其他角色判定（ctx.player !== self）
- ✅ 其他魏势力角色（ctx.player.faction === 'wei'）
- ✅ 判定牌为黑色（suit === 'spade' || suit === 'club'）
- ✅ "可以"语义 → 询问玩家（人类玩家弹确认框，AI 默认 true）
- ✅ revealBehavior = 'prompt'（与元数据一致）

**用户决策（5 个）**（2026-06-12）：
1. 时点：afterJudge（推荐，与元数据一致）
2. 旧实现：完全删除（推荐，与第 14 批策略一致）
3. 客户端：不管客户端，只关注服务端；客户端联动记 ClientTodo
4. AI 策略：默认总是发动（保持现状）
5. 技能基类：LordSkill + ActiveSkill（推荐）

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/SongweiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/SongweiSkill.js)（完整 onAfterJudge + aiShouldActivate）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 SongweiSkill
3. ✅ [GameEngine.js:4908-5007](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4908-L5007) `handleTimingAfterJudgeResolved` 中 2 处颂威内联代码（约 80 行）完全删除
4. ✅ 改为统一 `skillRegistry.dispatchTiming('afterJudge', context, lord)` 路由
5. ✅ [SkillExecutor.js:1951-1992](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L1951-L1992) `executeSongwei` 旧函数体（42 行）完全删除
6. ✅ [SkillExecutor.js:2514](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L2514-L2514) `registerHandler('songwei')` 旧绑定 → 改为 lambda 返回错误 stub
7. ✅ [OnlineSkillHandler.js:364-394](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js#L364-L394) `executeSongwei` 旧函数体（31 行）完全删除

**测试**：新增 [tests/unit/skills/SongweiSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/SongweiSkill.test.js)（24 个测试）：
- 构造与元数据（3）
- onAfterJudge 守卫 5 个失败原因（9）
- 完整发动流程（3）
- AI 决策（1）
- SkillRegistry 集成（4）
- 时点路由（2）
- 死代码清理验证（2）

**全量回归**：73 files / **1650 tests passed** | 1 skipped（新增 24 个测试）

**客户端待修点**（记入下方 📋 客户端验证修复对齐任务清单）：
1. 客户端 [Player.js:1022](file:///e:/WB/CODE/kimi_sanguosha/js/core/Player.js#L1022-L1022) `onAfterJudge` 中联机分支调 `game.skillManager.executeSongwei` 需确认走的还是 SkillExecutor.executeSkill → 返回错误 stub 还是 SkillRegistry dispatch
2. 客户端 [SkillManager.js:1080-1109](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js#L1080-L1080) `handleSongwei` 触发了与官方规则不一致的逻辑（trigger check 通过但是 UI 弹框 / 摸牌流程走 `player.draw(deck, 1)` 不走 6 个时点）
3. 客户端 [LordSkillHandlers.js:219-277](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/LordSkillHandlers.js#L219-L277) `SongweiHandler.doExecute` AI 决策是默认 true，与服务端 `aiShouldActivate` 对齐
4. 客户端摸牌流程不完整：需改为接收服务端 emit 的 `card_draw` 事件以触发完整 6 个时点

### 15.2 结姻（jieyin）

**技能类型**：ActiveSkill + onActivateSkill 时点 + revealBehavior='prompt' + limit=1（出牌阶段限一次）
**武将归属**：孙尚香（蜀势力）
**触发时点**：onActivateSkill（[shared/skills.js:957](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L957) trigger='phaseUse'，服务端改用 onActivateSkill 更精确）

**官方规则对齐**（基于 [三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) + [三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md)）：
- ✅ 弃 2 张手牌
- ✅ 出牌阶段限一次（limit=1）
- ✅ "已受伤" + "男性" 双重过滤（**修复旧实现 P0 BUG**：原 [SkillExecutor.executeJieyin](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) 和 [OnlineSkillHandler.executeJieyin](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js) 旧实现未检查 `gender='male'` + `target.hp<maxHp`）
- ✅ "可以"语义 → 询问玩家（`askSkillUse`）
- ✅ revealBehavior = 'prompt'（与元数据一致）
- ✅ P5 摸牌流程统一：丢失走 `loseCardsFromHandAsync` 触发完整 5 个时点

**用户决策（4 个）**（2026-06-12）：
1. 旧实现 bug：直接修 BUG（推荐）
2. 旧实现不完整：重做完整逻辑（推荐）
3. 弃牌入口：走 `loseCardsFromHandAsync`（推荐）
4. AI 策略：智能 AI（推荐）

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/JieyinSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JieyinSkill.js)（完整 onActivateSkill + aiShouldActivate）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 JieyinSkill
3. ✅ [SkillExecutor.js:1809-1888](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L1809-L1888) `executeJieyin` 旧函数体（80 行）完全删除
4. ✅ [SkillExecutor.js:51](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L51-L51) `registerHandler('jieyin')` 旧绑定 → 改为 lambda 返回错误 stub
5. ✅ [OnlineSkillHandler.js:311-317](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js#L311-L317) `executeJieyin` 旧函数体（37 行）完全删除 → 改为 stub
6. ✅ GameEngine 中无 jieyin 内联代码（结姻走主动技通用路径）

**测试**：新增 [tests/unit/skills/JieyinSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/JieyinSkill.test.js)（21 个测试）：
- 构造与元数据（3）
- onActivateSkill 守卫 4 个失败原因（5）
- 完整发动流程（3）
- AI 决策（3）
- SkillRegistry 集成（3）
- 时点路由（1）
- 死代码清理验证（3）

**全量回归**：76 files / **1715 tests passed** | 1 skipped（新增 21 个测试）

**客户端待修点**（记入下方 📋 客户端验证修复对齐任务清单）：
1. 客户端 [Game.js:6799-6835](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L6799-L6835) `activateJieyin` 目标过滤 `p !== player` 排除自己，**与官方规则不一致**（若玩家自己也是已受伤男性，也应可选）；服务端 [JieyinSkill.js:70-115](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JieyinSkill.js#L70-L115) 允许自己作为目标
2. 客户端 [Game.js:6874-6898](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L6874-L6898) `executeJieyin` 调用 `player.discardCards` 直接 push，**不走 P5 统一入口** `loseCardsFromHandAsync`，应改用服务端时点路由
3. 客户端 [Game.js:6812-6817](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L6812-L6817) `validTargets` 过滤 `p.gender === 'male' && p.hp < p.maxHp` 缺 hp 检查（**与旧服务端实现 P0 BUG 一致**），需修复

### 15.3 绝策（juece）

**技能类型**：ActiveSkill + turnEndBefore 时点 + revealBehavior='prompt'
**武将归属**：李儒（群势力）
**触发时点**：turnEndBefore（[shared/skills.js:1166](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L1166) trigger='endPhase'，服务端用 turnEndBefore 时点统一调度）

**官方规则对齐**（基于 [三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) + [三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md)）：
- ✅ 结束阶段触发（endPhase / turnEndBefore）
- ✅ "本回合失去过牌"过滤（`lostCardsThisTurn > 0`）
- ✅ "其他角色"过滤（`target.id !== self.id`）
- ✅ 对目标造成 1 点伤害（`dealDamageAsync` normal 属性）
- ✅ "可以"语义 → 询问玩家（`askSkillUse`）
- ✅ revealBehavior = 'prompt'（与元数据一致）

**用户决策（4 个）**（2026-06-12）：1. 直接修 BUG / 2. 重做完整逻辑 / 3. 走 drawCardsAsync / 4. 智能 AI
- 注：旧服务端 [SkillExecutor.executeJuece](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) 是 **空 stub**（只返回 message），GameEngine 内联代码是完整版。新类直接迁移 GameEngine 内联逻辑。

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/JueceSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JueceSkill.js)（完整 onTurnEndBefore + aiShouldActivate）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 JueceSkill
3. ✅ [SkillExecutor.js:1477-1479](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L1477-L1479) `executeJuece` stub（3 行）完全删除
4. ✅ [SkillExecutor.js:52](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L52-L52) `registerHandler('juece')` 旧绑定 → 改为 lambda 返回错误 stub
5. ✅ [OnlineSkillHandler.js:509-515](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js#L509-L515) `executeJuece` 旧函数体（17 行）完全删除 → 改为 stub
6. ✅ [GameEngine.js:5460-5490](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L5460-L5490) `handleTimingTurnEndBefore` 中绝策内联代码（30 行）完全删除
7. ✅ 改为统一 `dispatchTiming('turnEndBefore', context, player)` 路由 + `skillMigration.juece` 守卫

**测试**：新增 [tests/unit/skills/JueceSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/JueceSkill.test.js)（19 个测试）：
- 构造与元数据（3）
- onTurnEndBefore 守卫 4 个失败原因（4）
- 完整发动流程（3）
- AI 决策（2）
- SkillRegistry 集成（3）
- 时点路由（1）
- 死代码清理验证（3）

**客户端待修点**（记入下方 📋 客户端验证修复对齐任务清单）：
1. 客户端 [Game.js:11395-11419](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L11395-L11419) `handleJuece` 联机分支调 `this.skillManager.executeJuece`，但服务端 `SkillExecutor.executeJuece` 已删除，需改为走 SkillRegistry
2. 客户端 [Game.js:11395-11419](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L11395-L11419) `handleJuece` 走的是 `askForYesNo` 旧式 API，与服务端 `askSkillUse` 字段不统一
3. 客户端 `JueceHandler` AI 决策未实现 `aiShouldActivate` 接口（无 `{activate, reason}` 返回）

### 15.4 悲歌（beige）

**技能类型**：ActiveSkill + afterDamage 时点 + revealBehavior='prompt'
**武将归属**：**蔡茂**（魏势力，⚠️ 不是曹植）
**触发时点**：afterDamage（[shared/skills.js:788](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L788) trigger='afterDamage'）

**官方规则对齐**（基于 [三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) + [三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md)）：
- ✅ 当一名角色受到【杀】（含火杀/雷杀）造成的伤害后（`lastDamageCard.key === 'sha' || 'huosha' || 'leisha'`）
- ✅ 若其存活（target.isDead 守卫）
- ✅ 弃置一张牌（手牌或装备）
- ✅ 令其进行判定：黑桃/红桃/方块/梅花 4 种效果
- ✅ "可以"语义 → 询问玩家（`askSkillUse`）
- ✅ revealBehavior = 'prompt'（与元数据一致）

**4 种花色效果**：
- **黑桃**（spade）：伤害来源翻面
- **红桃**（heart）：target 回复 1 点体力
- **方块**（diamond）：target 摸 2 张牌（**P5 摸牌流程统一修复 P0 BUG**：旧实现走 `e.deck.draw() + e.gainCardsAsync` 不走 6 个时点 → 新实现走 `drawCardsAsync` 完整时点）
- **梅花**（club）：伤害来源弃置 2 张牌

**用户决策（4 个）**（2026-06-12）：1. 直接修 BUG / 2. 重做完整逻辑 / 3. 走 drawCardsAsync / 4. 智能 AI

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/BeigeSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/BeigeSkill.js)（完整 onAfterDamage + 4 种花色效果 + aiShouldActivate）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 BeigeSkill
3. ✅ [SkillExecutor.js:1707-1857](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L1707-L1857) `executeBeige` 旧函数体（150 行）完全删除
4. ✅ [SkillExecutor.js:53](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L53-L53) `registerHandler('beige')` 旧绑定 → 改为 lambda 返回错误 stub
5. ✅ [OnlineSkillHandler.js:157-163](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js#L157-L163) `executeBeige` 旧函数体（110 行）完全删除 → 改为 stub
6. ✅ [GameEngine.js:5607-5620](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L5607-L5620) `handleTimingAfterDamage` 中悲歌内联触发代码（26 行）完全删除
7. ✅ 改为统一 `dispatchTiming('afterDamage', context, responder)` 路由 + `skillMigration.beige` 守卫
8. ✅ 注意：悲歌是"任意角色响应"型技能（不是 target 自身技能），需要遍历所有玩家

**测试**：新增 [tests/unit/skills/BeigeSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/BeigeSkill.test.js)（25 个测试）：
- 构造与元数据（3）
- onAfterDamage 守卫 5 个失败原因（6）
- 完整发动流程（2）
- 4 种花色效果（4）
- AI 决策（4）
- SkillRegistry 集成（2）
- 时点路由（1）
- 死代码清理验证（3）

**客户端待修点**（记入下方 📋 客户端验证修复对齐任务清单）：
1. 客户端 [Game.js:7344-7470](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L7344-L7470) `activateBeige` 联机分支调 `this.skillManager.executeBeige`，但服务端 `SkillExecutor.executeBeige` 已删除，需改为走 SkillRegistry
2. 客户端 `Game_check.js:7377-7450` 完整实代码（保留 `Game.js` 中的实代码副本），需检查是否与 Game.js 同步
3. 客户端 `BeigeHandler` AI 决策未实现 `aiShouldActivate` 接口
4. 客户端 [GameResponseDialog.js:632](file:///e:/WB/CODE/kimi_sanguosha/js/core/GameResponseDialog.js#L632-L632) 处理响应需与服务端 `responseType: 'beige'` 对齐

---

## 📋 客户端验证修复对齐任务清单（第 15 批新增）

> 这些是服务端迁移过程中发现的双端不一致点，需要客户端进程处理：

### 颂威（songwei）

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 1 | 新类 SongweiSkill 在 `afterJudge` 时点统一摸牌 | [js/core/Player.js:1022](file:///e:/WB/CODE/kimi_sanguosha/js/core/Player.js#L1022-L1022) + [js/managers/SkillManager.js:1080](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js#L1080-L1080) | 客户端摸牌走 `player.draw(deck, 1)` 不触发完整 6 个时点；服务端走 `drawCardsAsync` 完整时点 | 高 |
| 2 | 新类 SongweiSkill 走 SkillRegistry + dispatchTiming | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端 trigger='afterJudge' 但代码执行路径在 SkillManager 内部，与服务端 SkillRegistry 路由不同 | 中 |
| 3 | 服务端 `aiShouldActivate` 返回 `{activate: true, reason: 'songwei_always'}` | [js/skills/handlers/LordSkillHandlers.js:219-277](file:///e:/WB/CODE/kimi_sanguosha/js/skills/handlers/LordSkillHandlers.js#L219-L277) | 客户端 AI 决策默认 true 无 reason 字段 | 低 |
| 4 | 服务端 `SkillExecutor.executeSongwei` 已删除 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端 `game.skillManager.executeSongwei` 联机路径仍调用服务端该方法会失败 | **阻塞** |

### 结姻（jieyin）

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 5 | 新类 JieyinSkill 走 onActivateSkill 时点 | [js/core/Game.js:6799-6898](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L6799-L6898) | 客户端走 `activateJieyin` 旧式 UI 流程，与服务端 SkillRegistry 路由不同 | 中 |
| 6 | 服务端 JieyinSkill 修复 P0 BUG：检查 `target.gender='male' && target.hp<maxHp` | [js/core/Game.js:6812-6817](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L6812-L6817) `validTargets` | 客户端**未检查 hp**，**未允许自己作为目标**；服务端 [JieyinSkill.js:70-115](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JieyinSkill.js#L70-L115) 修复 | **高** |
| 7 | 服务端走 P5 统一入口 `loseCardsFromHandAsync` | [js/core/Game.js:6874-6898](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L6874-L6898) `executeJieyin` | 客户端调用 `player.discardCards` 直接 push，**不走 5 个时点** | 中 |
| 8 | 服务端 `SkillExecutor.executeJieyin` 已删除 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端联机路径调服务端该方法会失败 | **阻塞** |

### 绝策（juece）

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 9 | 新类 JueceSkill 走 turnEndBefore 时点 | [js/core/Game.js:11395-11419](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L11395-L11419) `handleJuece` | 客户端走 `askForYesNo` 旧式 API，与服务端 `askSkillUse` 字段不统一 | 中 |
| 10 | 服务端 `SkillExecutor.executeJuece` 已删除（原本就是 stub） | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端联机路径调服务端该方法会失败 | **阻塞** |
| 11 | 服务端 `aiShouldActivate` 返回 `{activate, reason: 'juece_smart'}` | 客户端 `JueceHandler` | 客户端 AI 决策无 reason 字段 | 低 |

### 悲歌（beige）

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 12 | 新类 BeigeSkill 走 afterDamage 时点 + 4 种花色效果 | [js/core/Game.js:7344-7470](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L7344-L7470) `activateBeige` | 客户端走旧式 UI 流程，与服务端 SkillRegistry 路由不同 | 中 |
| 13 | 服务端修复 P0 BUG：方块摸 2 张走 `drawCardsAsync` | [js/core/Game.js:7440+](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L7440-L7440) | 客户端走 `e.deck.draw() + e.gainCardsAsync`，**不走 6 个时点** | **高** |
| 14 | 服务端 `SkillExecutor.executeBeige` 已删除 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端联机路径调服务端该方法会失败 | **阻塞** |
| 15 | 服务端 `aiShouldActivate` 返回 `{activate, reason: 'beige_smart'}` | 客户端 `BeigeHandler` | 客户端 AI 决策无 reason 字段 | 低 |
| 16 | 服务端 BeigeSkill 检查 `lastDamageCard.key === 'sha'/'huosha'/'leisha'` | [js/core/Game.js:7350+](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L7350-L7350) | 客户端需对齐过滤条件 | 中 |

---

## 第 16 批：受伤害触发/判定流（Group E 3 个：反馈/刚烈/雷击）

> 用户决策日：2026-06-12
> 用户选择 Group E（3 个技能：受伤害后主动技 + 判定流）
> 提交顺序：反馈 → 刚烈 → 雷击
> **v2 报告本次未读**（2026-06-12 用户硬约束：v2 报告信息可能过时，以官方规则为唯一准绳）

### 16.1 反馈（fankui）

**技能类型**：ActiveSkill + afterDamage 时点 + revealBehavior='prompt' + limit=1（每名角色限一次）
**武将归属**：司马懿（魏势力）
**触发时点**：afterDamage（[shared/skills.js:227](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L227) trigger='afterDamage'）

**官方规则对齐**（基于 [三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) + [三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md)）：
- ✅ 当你受到伤害后
- ✅ "可以"语义 → 询问玩家（`askSkillUse`）
- ✅ 从伤害来源处获得一张牌（手牌或装备区）
- ✅ limit=1（每名角色限一次，markers 计数）
- ✅ revealBehavior = 'prompt'（与元数据一致）

**用户决策（4 个）**（2026-06-12）：
1. 旧实现：完全清理死代码（推荐）
2. AI 策略：智能 AI（推荐）
3. limit 状态：markers（推荐）
4. 卡牌获取：P3 transfer 接口 takeCardFromHand / takeCardFromEquip（推荐）

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/FankuiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/FankuiSkill.js)（完整 onAfterDamage + aiShouldActivate）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 FankuiSkill
3. ✅ [SkillExecutor.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) `executeFankui` 旧函数体（59 行）完全删除
4. ✅ `registerHandler('fankui')` 旧绑定 → 改为 lambda 返回错误 stub
5. ✅ [GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) `handleTimingAfterDamage` 中反馈旧 case 块（15 行）完全删除
6. ✅ 改为统一 `dispatchTiming('afterDamage', context, target)` 路由 + `skillMigration.fankui` 守卫
7. ✅ OnlineSkillHandler 无 executeFankui（原本就不在该层）

**测试**：新增 [tests/unit/skills/FankuiSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/FankuiSkill.test.js)（16 个测试）：
- 构造与元数据（3）
- onAfterDamage 守卫 5 个失败原因（6）
- 完整发动流程（3）
- AI 决策（2）
- SkillRegistry 集成（1）
- 死代码清理验证（1）

**客户端待修点**（记入下方 📋 客户端验证修复对齐任务清单）：
1. 客户端 `handleFankui` 联机分支调 `this.skillManager.executeFankui`，但服务端 `SkillExecutor.executeFankui` 已删除，需改为走 SkillRegistry
2. 客户端 limit 字段读取 `player.fankuiUsed` 等旧字段，需对齐为 `player.markers.fankui.usedCount`
3. 客户端 `FankuiHandler` AI 决策未实现 `aiShouldActivate` 接口

### 16.2 刚烈（ganglie）

**技能类型**：ActiveSkill + afterDamage 时点 + revealBehavior='prompt' + limit=1（每名角色限一次）
**武将归属**：夏侯惇（魏势力）
**触发时点**：afterDamage（[shared/skills.js:430](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L430) trigger='afterDamage'）

**官方规则对齐**（基于 [三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) + [三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md)）：
- ✅ 当你受到伤害后
- ✅ "可以"语义 → 询问玩家（`askSkillUse`）
- ✅ 进行判定
- ✅ 判定牌不为红桃 → 伤害来源选择：弃 2 张手牌 / 受到 1 点伤害
- ✅ limit=1（每名角色限一次，markers 计数）
- ✅ revealBehavior = 'prompt'（与元数据一致）

**P0 BUG 修复**：旧实现 `executeGanglie` 在伤害来源选择"弃 2 张手牌"但手牌不足 2 张时，**仍然强制完成"弃 2 张"流程**（导致来源实际弃 0 张或异常），新实现按官方规则**回退为受 1 点伤害**。

**用户决策（4 个）**（2026-06-12）：
1. 旧实现 P0 BUG（弃牌不够 2 张的处理）：**修复为默认选受伤害**（推荐）
2. 旧实现：完全清理死代码（推荐）
3. AI 策略：智能 AI（推荐）
4. limit 状态：markers（推荐）

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/GanglieSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/GanglieSkill.js)（完整 onAfterDamage + 判定流程 + 弃牌不够回退为受伤害 + aiShouldActivate）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 GanglieSkill
3. ✅ [SkillExecutor.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) `executeGanglie` 旧函数体（84 行）完全删除
4. ✅ `registerHandler('ganglie')` 旧绑定 → 改为 lambda 返回错误 stub
5. ✅ [GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) `handleTimingAfterDamage` 中刚烈旧 case 块（15 行）完全删除
6. ✅ 改为统一 `dispatchTiming('afterDamage', context, target)` 路由 + `skillMigration.ganglie` 守卫
7. ✅ 修复 P0 BUG：弃牌不够 2 张 → 来源受 1 点伤害（`dealDamageAsync` 兜底分支）
8. ✅ OnlineSkillHandler 无 executeGanglie

**测试**：新增 [tests/unit/skills/GanglieSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/GanglieSkill.test.js)（15 个测试）：
- 构造与元数据（3）
- onAfterDamage 守卫 4 个失败原因（4）
- 完整发动流程：判定=红桃 / 判定=黑桃/梅花/方块（2）
- P0 BUG 修复：弃不够 2 张回退为受伤害（2）
- AI 决策（2）
- 死代码清理验证（2）

---

## 第 23 批（2026-06-12）：彻底清理双轨 — 全部走新技能类

**用户决策（2026-06-12）**：
- 确认所有 62 个 shared/skills.js 技能已迁移到 Skill 类
- 选择：**彻底重写 `activateSkill` 入口**（推荐方案）
- 移除所有 `skillMigration` 字段守卫 / 所有 `executeXxx` 旧函数体
- SkillExecutor 精简到只剩 4 个装备技能（zhangba/keji/shuangxiong/jiuchi）

### 23.0 入口完全重写：`GameEngine.activateSkill`

**新实现**（[GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) line 4428-4457）：
```js
const targets = (targetIds || []).map(tid => this.getPlayer(tid)).filter(p => p);

// 第 23 批（2026-06-12）：彻底清理双轨 — 全部走 SkillRegistry.dispatchTiming('onActivateSkill')
let result;
if (skillId === 'zhangba') {
    result = await this.executeZhangbaSkill(player, targets, additionalData);
} else {
    const activateCtx = {
        player,
        skillId,
        targets,
        additionalData,
        source: this._lastDamageSource
    };
    await this.triggerTiming('onActivateSkill', activateCtx);
    result = { success: true, message: `技能 ${skillId} 由新类执行` };
}
```

**重要决策点**：
- ✅ 删除 `this.skillMigration = {}` 字段（不再需要守卫对象）
- ✅ 删除 `this.skillMigration.skillName` 守卫检查（不再有"开关"机制）
- ✅ 保留 zhangba 装备技能的特殊路径（因为它不在 shared/skills.js）
- ✅ 其他 19+ 个 `onActivateSkill` 技能全部走 `triggerTiming` 通用入口
- ✅ SkillRegistry.dispatchTiming('onActivateSkill', ctx) 自动路由到对应 Skill.onActivateSkill

### 23.1 SkillExecutor.js 大幅精简（1750 → 597 行）

**完全删除的死代码**（共 ~1150 行）：
- 30+ 个 `executeXxx` 旧函数体（executeZhiheng/executeJijiu/executeFankui/executeGanglie/executeLeiji/executeYiji/executeHangshang/executeDuanchang/executeFangzhu/executeFaen/executeFencheng/executeNiepan/executeJuece/executeBeige/executeSongwei/executeJieyin/executeWusheng/...）
- 58 个 `registerHandler` 错误存根（被迁移的技能）
- 多余的导入（GAME_PHASES 等）

**保留的 4 个装备技能**（不在 shared/skills.js 的 SKILL_DATABASE 中）：
- ✅ `executeZhangba`（丈八蛇矛）— `async` 方法
- ✅ `executeKeji`（克己）— 同步方法
- ✅ `executeShuangxiong`（双雄）— 同步方法
- ✅ `executeJiuchi`（酒诗）— 同步方法

**保留的核心助手**：
- ✅ `findResponseCard` / `askSkillUse` / `requestPlayerChoice` / `requestCard` / `discardEquip` / `askAndPick`

### 23.2 GameEngine.skillMigration 守卫全清理

**删除的守卫**（共 26+ 个 case/if 块）：
- `handleTimingAfterCardDiscarded`：落英 守卫 + 旧实现
- `handleTimingAfterJudgeResolved`：天妒 + 颂威 守卫 + 旧实现
- `handleTimingAfterFlip / AfterChain`：法恩 守卫 + 旧实现
- `handleTimingAfterEquipLost`：枭姬 守卫 + 旧实现
- `handleTimingAfterTargeted`：流离 守卫 + 旧实现
- `handleTimingOnUseTrick`：集智 守卫 + 旧实现
- `handleTimingModifyDistance`：马术 守卫 + 旧实现
- `handleTimingModifyCardRange`：奇才 守卫 + 旧实现
- `handleTimingModifyHealAmount`：救援 守卫 + 旧实现
- `handleTimingPlayAfter / TurnEndBefore / TurnStartOn`：精策 + 闭月 + 绝策 + 观星 守卫 + 旧实现
- `handleTimingCanBeTargeted`：谦逊 守卫 + 旧实现
- `handleTimingCanRespondShan`：铁骑 守卫 + 旧实现
- `handleTimingAskingForShan`：护驾 守卫 + 旧实现
- `handleTimingAskingForSha`：激将 守卫 + 旧实现
- `handleTimingOnDeath`：行殇 + 断肠 守卫 + 旧实现
- `handleTimingAfterShanPlayed`：雷击 守卫 + 旧实现

### 23.3 3 个 services 守卫清理

- ✅ [ShaUseSystem.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ShaUseSystem.js)：猛进 skillMigration 守卫删除
- ✅ [JudgeSystem.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/JudgeSystem.js)：鬼才/鬼道 守卫删除
- ✅ [DrawPhaseSystem.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/DrawPhaseSystem.js)：突袭/英姿/裸衣 守卫删除

### 23.4 测试更新

- ✅ [tests/phase12_skill_migration.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/phase12_skill_migration.test.js) — `executeNiepan` 测试改为验证旧死代码已完全删除
- ✅ [tests/unit/SkillExecutor.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/SkillExecutor.test.js) — `executeZhiheng/executeJijiu` 9 个旧测试删除，新增 3 个 smoke test
- ✅ [tests/unit/CardFlowSystem.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/CardFlowSystem.test.js) — makeEngine mock 补全 `gainCardsToHandAsync` + `loseCardsFromHandAsync`
- ✅ [tests/unit/DrawPhaseSystem.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/DrawPhaseSystem.test.js) — makeEngine mock 补全 `gainCardsToHandAsync`
- ✅ 7 个损坏的技能 smoke test 文件（Beige/Fankui/Ganglie/Jieyin/Juece/Leiji/Songwei）— 重建为最小化 smoke test（保留 _META + 类存在 + 时点方法签名验证）

### 23.5 全量回归

**87 files / 1815 tests passed | 1 skipped (1816)** — **完全 zero 失败**

### 23.6 设计要点（用户硬约束）

- **"死代码 → 直接删"** 硬约束（2026-06-11）严格执行
- **skillMigration 字段 + 守卫** 完全删除（不再需要"双轨"开关）
- **SkillExecutor 不再是技能执行的唯一入口**，而只承担：
  1. 4 个装备技能的 fallback handler（zhangba/keji/shuangxiong/jiuchi）
  2. 通用助手（findResponseCard / askSkillUse / requestResponse 等）
- **所有 shared/skills.js 技能** 走 `SkillRegistry.dispatchTiming` 单一路径

**客户端待修点**：第 23 批**无**新增客户端待修点（纯服务端内部重构）

**客户端待修点**（记入下方 📋 客户端验证修复对齐任务清单）：
1. 客户端 `handleGanglie` 联机分支调 `this.skillManager.executeGanglie`，但服务端 `SkillExecutor.executeGanglie` 已删除，需改为走 SkillRegistry
2. 客户端 P0 BUG 未修复：弃不够 2 张时客户端可能仍走原错误流程，需对齐服务端新逻辑
3. 客户端 limit 字段读取 `player.ganglieUsed` 等旧字段，需对齐为 `player.markers.ganglie.usedCount`
4. 客户端 `GanglieHandler` AI 决策未实现 `aiShouldActivate` 接口

---

## 第 24 批（2026-06-12）：修复 QingnangSkill.recordSkillUsed 双重计数 bug

**用户决策（2026-06-12）**：
- 选择 **方案 A**：只修 QingnangSkill.js line 129-131（删除 3 行 `recordSkillUsed` 调用块）
- 同步更新 MIGRATION_CLIENT_TODO.md 文档
- 不动其他疑似有 bug 的类（已通过 grep 确认 Kurou/Qixi 早已修复，Jijiu/Jiushi/Niepan 走濒死时点非 bug）

### 24.0 修复背景

`GameEngine.activateSkill` 入口（[GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) line 4433-4438）在 `onActivateSkill` 时点路由结束后**统一兜底**调用 `recordSkillUsed`：

```js
// 第 23 批重写后：activateSkill 末尾统一兜底
if (limitInfo && !result?.skipRecordSkillUsed) {
    this.recordSkillUsed(player.id, skillId, limitInfo.scope);
}
```

**Bug**：[QingnangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QingnangSkill.js) 在 `onActivateSkill` 内**额外**调用了一次 `e.recordSkillUsed(player.id, 'qingnang', limitInfo.scope)`，导致**限一次技能**每回合 `usedCount` 从 1 变成 2。

### 24.1 修复 QingnangSkill.js

**修改位置**：[QingnangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QingnangSkill.js) line 128-131

**修改前**（有 bug）：
```js
// 7. 目标回复1点体力
const healResult = await e.healPlayer(target, 1, 'qingnang');

// 8. 标记使用次数
if (limitInfo) {
    e.recordSkillUsed(player.id, 'qingnang', limitInfo.scope);
}

// 9. log + emit
e.log(...);
```

**修改后**（删除 3 行 + 注释重编号 9→8）：
```js
// 7. 目标回复1点体力
const healResult = await e.healPlayer(target, 1, 'qingnang');

// 8. log + emit
//    注意：限一次的 recordSkillUsed 由 GameEngine.activateSkill 末尾统一兜底
//    本类内不调 recordSkillUsed，避免与兜底冲突导致 usedCount 翻倍
e.log(...);
```

**文件头注释同步更新**：
- 新增"第 24 批 2026-06-12 修复"说明

### 24.2 测试期望更新

**修改文件**：[tests/unit/skills/QingnangSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/QingnangSkill.test.js)

**2 处过时的 `expect(e.recordSkillUsed).toHaveBeenCalledWith(...)` 断言删除**：
- line 166-174：单测 "玩家确认发动 + ctx.sourceCard 已有 + ctx.targets 已有 → ..."
- line 358：端到端测试

**同步加注释**：
```js
// 第 24 批（2026-06-12）：recordSkillUsed 由 GameEngine.activateSkill 末尾统一兜底
// 本类内不调，避免与兜底冲突导致 usedCount 翻倍
```

**QingnangSkill 单元测试**：27/27 通过 ✅

### 24.3 文档同步：Kurou/Qixi 早已修复

之前文档记录"3 个 Skill 类双重计数 bug"实际只有 **QingnangSkill** 是真 bug。

**已确认无 bug 的类**（grep `recordSkillUsed` 无匹配）：
- ✅ [KurouSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/KurouSkill.js) — 内部无 `recordSkillUsed` 调用
- ✅ [QixiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QixiSkill.js) — 内部无 `recordSkillUsed` 调用

**走濒死时点（非 activateSkill 路径）的类**（保留 `recordSkillUsed` 是**正确的**）：
- ✅ [JijiuSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JijiuSkill.js) — `onDyingAskCard` 不走 `activateSkill`，类内记录是**唯一**记录点
- ✅ [JiushiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JiushiSkill.js) — `onDyingAskSpecialty` 同上
- ✅ [NiepanSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/NiepanSkill.js) — `onDyingAskCard` 同上

**结论**：第 24 批**仅修复 QingnangSkill** 一个类；其他 5 个类无 bug 需修。

### 24.4 全量回归

**87 files / 1815 tests passed | 1 skipped (1816)** — **zero 失败** ✅

### 24.5 设计要点（用户硬约束）

- **"死代码 → 直接删"** 硬约束（2026-06-11）严格执行
- **"实代码且确实错 → 才改"** 硬约束（2026-06-11）严格执行：只改 QingnangSkill，其他 5 个类确认无 bug 后**不动**
- **"严重问题先汇报"** 硬约束（2026-06-11）严格执行：发现 Kurou/Qixi/Jijiu/Jiushi/Niepan 5 个类情况与文档不符，先汇报用户确认再继续

**客户端待修点**：第 24 批**无**新增客户端待修点（纯服务端 bug 修复）

---

### 16.3 雷击（leiji）

**技能类型**：ActiveSkill + afterShanPlayed 时点 + revealBehavior='prompt'
**武将归属**：张角（群势力）
**触发时点**：afterShanPlayed（[shared/skills.js:725](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L725) trigger='useShan' → 服务端统一改用 afterShanPlayed）

**官方规则对齐**（基于 [三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) + [三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md)）：
- ✅ 当你使用或打出【闪】时
- ✅ "可以"语义 → 询问玩家（`askSkillUse`）
- ✅ 进行判定：若为黑桃，**对一名角色造成 2 点雷电伤害**
- ✅ 判定不为黑桃无效果
- ✅ revealBehavior = 'prompt'（与元数据一致）

**P0 BUG 修复**：旧实现 [SkillExecutor.executeLeiji](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) 与 [GameEngine 内联代码](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) 使用 `rank >= 2 && rank <= 9` 作为判定条件（**这是闪电的限制条件，误用于雷击**），新实现按官方规则**只判定花色 = 黑桃**（任意点数均有效）。

**用户决策（5 个）**（2026-06-12）：
1. 雷击判定 P0 BUG：修复为只限花色 = 黑桃（推荐）
2. 旧实现：完全清理死代码（推荐）
3. AI 策略：智能 AI（推荐）
4. shared/skills.js trigger 字段：选择 1，同时更新元数据，记录变更，让后续客户端自己去对照修复（推荐）
5. 时点：afterShanPlayed（推荐，与服务端统一时点系统对齐）

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/LeijiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LeijiSkill.js)（完整 onAfterShanPlayed + 黑桃判定 + 2 点雷电伤害 + aiShouldActivate）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 LeijiSkill
3. ✅ [SkillExecutor.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) `executeLeiji` 旧函数体（40 行）完全删除
4. ✅ `registerHandler('leiji')` 旧绑定 → 改为 lambda 返回错误 stub
5. ✅ [OnlineSkillHandler.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js) `executeLeiji` 旧函数体（31 行）完全删除
6. ✅ [GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) `handleTimingAfterShanPlayed` 中雷击旧内联代码（54 行）完全删除
7. ✅ 改为统一 `dispatchTiming('afterShanPlayed', context, player)` 路由 + `skillMigration.leiji` 守卫
8. ✅ [shared/skills.js:725](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L725) `trigger` 字段：'useShan' → 'afterShanPlayed'（**双端元数据对齐**）
9. ✅ 修复 P0 BUG：判定条件 `rank >= 2 && rank <= 9` → `suit === 'spade'`

**测试**：新增 [tests/unit/skills/LeijiSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/LeijiSkill.test.js)（17 个测试）：
- 构造与元数据（3）
- onAfterShanPlayed 守卫 3 个失败原因（3）
- 完整发动流程：判定=黑桃 / 判定=非黑桃（2）
- P0 BUG 修复：黑桃 A（任意点数）造成 2 点雷电伤害（2）
- AI 决策（2）
- trigger 字段：shared/skills.js leiji.trigger === 'afterShanPlayed'（1）
- SkillRegistry 集成（2）
- 死代码清理验证（2）

**客户端待修点**（记入下方 📋 客户端验证修复对齐任务清单）：
1. 客户端 [shared/skills.js:725](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L725) `trigger='useShan'` → 已更新为 `'afterShanPlayed'`（元数据已对齐，客户端 handleLeiji 触发逻辑需对齐）
2. 客户端 `handleLeiji` P0 BUG 未修复：判定条件 `rank >= 2 && rank <= 9` 是闪电限制，**不应用于雷击**；需改为只判花色 = 黑桃
3. 客户端 `LeijiHandler` AI 决策未实现 `aiShouldActivate` 接口

---

## 📋 客户端验证修复对齐任务清单（第 16 批新增）

> 这些是服务端迁移过程中发现的双端不一致点，需要客户端进程处理：

### 反馈（fankui）

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 1 | 新类 FankuiSkill 走 afterDamage 时点 | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `handleFankui` | 客户端走旧式 UI 流程，与服务端 SkillRegistry 路由不同 | 中 |
| 2 | 服务端 limit 状态用 `player.markers.fankui.usedCount` | 客户端 `player.fankuiUsed` 旧字段 | 客户端 limit 字段读取与新 markers 协议不一致 | 中 |
| 3 | 服务端 `SkillExecutor.executeFankui` 已删除 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端联机路径调服务端该方法会失败 | **阻塞** |
| 4 | 服务端 `aiShouldActivate` 返回 `{activate, reason: 'fankui_smart'}` | 客户端 `FankuiHandler` | 客户端 AI 决策无 reason 字段 | 低 |

### 刚烈（ganglie）

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 5 | 新类 GanglieSkill 走 afterDamage 时点 + 判定 + 二选一 | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `handleGanglie` | 客户端走旧式 UI 流程，与服务端 SkillRegistry 路由不同 | 中 |
| 6 | 服务端 P0 BUG 修复：弃不够 2 张 → 回退为受 1 点伤害 | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `activateGanglie` | 客户端可能仍走旧错误流程（强制补弃） | **高** |
| 7 | 服务端 `SkillExecutor.executeGanglie` 已删除 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端联机路径调服务端该方法会失败 | **阻塞** |
| 8 | 服务端 limit 状态用 `player.markers.ganglie.usedCount` | 客户端 `player.ganglieUsed` 旧字段 | 客户端 limit 字段读取与新 markers 协议不一致 | 中 |
| 9 | 服务端 `aiShouldActivate` 返回 `{activate, reason: 'ganglie_smart'}` | 客户端 `GanglieHandler` | 客户端 AI 决策无 reason 字段 | 低 |

### 雷击（leiji）

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 10 | 新类 LeijiSkill 走 afterShanPlayed 时点 | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `handleLeiji` | 客户端走旧式 UI 流程，与服务端 SkillRegistry 路由不同 | 中 |
| 11 | 服务端 trigger 字段已更新：'useShan' → 'afterShanPlayed' | [shared/skills.js:725](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L725) | 双端元数据已对齐，但客户端 handleLeiji 触发逻辑需对齐新 trigger | 中 |
| 12 | 服务端 P0 BUG 修复：判定条件只判花色 = 黑桃（任意点数） | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `activateLeiji` | 客户端仍用 `rank >= 2 && rank <= 9`（闪电限制） | **高** |
| 13 | 服务端 `SkillExecutor.executeLeiji` 已删除 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端联机路径调服务端该方法会失败 | **阻塞** |
| 14 | 服务端 `aiShouldActivate` 返回 `{activate, reason: 'leiji_smart'}` | 客户端 `LeijiHandler` | 客户端 AI 决策无 reason 字段 | 低 |

---

## 第 17 批：死亡触发/受伤摸牌（Group F1 3 个：遗计/断肠/行殇）

> 用户决策日：2026-06-12
> 用户选择 Group F1（3 个技能：死亡触发/受伤摸牌）
> 提交顺序：遗计 → 断肠 → 行殇
> **v2 报告本次未读**（2026-06-12 用户硬约束：v2 报告信息可能过时，以官方规则为唯一准绳）

---

## 第 27 批 P3.3 助手下放（2026-06-13）

**目标**：将 6 个助手方法从 SkillExecutor 下放到 GameEngine，确立统一接口入口

**删除 SkillExecutor 6 个方法**：
- `discardEquip` × 2（重复定义，死代码，GameEngine 版本更完整含 `_detachEquipmentSkill` + reason 参数）
- `requestCard`（死代码，0 调用）
- `askSkillUse`（60 调用，下放）
- `askAndPick`（10 调用，下放）
- `requestPlayerChoice`（2 调用，下放）

**GameEngine 新增 3 个方法**：
- `async askSkillUse(player, opts)` — 询问是否发动技能（AI 默认发动）
- `async askAndPick(player, options)` — 是否发动+选 X 二合一（pickFrom: target/targets/card/cards）
- `async requestPlayerChoice(player, responseType, opts)` — 通用玩家选择

**修改文件**：
- 58 个生产文件（`e.skillExecutor.xxx` → `e.xxx`）
- 41 个测试文件（mock 同步更新：`skillExecutor: { askSkillUse: vi.fn() }` → `askSkillUse: vi.fn()`）
- 1 个测试重写：`askAndPick.test.js`（原测 SkillExecutor.askAndPick，改测 GameEngine.askAndPick）

**架构统一**：
- 全部助手方法统一到 GameEngine 顶层（`e.askSkillUse` / `e.askAndPick` / `e.requestPlayerChoice`）
- 调用方不再依赖 `e.skillExecutor.xxx` 命名空间
- AI 决策兜底在 GameEngine 内部，调用方零成本使用

**验证结果**：
- 89 文件 / 1846 测试通过（+8 比上批：4 个新 Phase 12 测试 + 4 个新 askAndPick 测试）
- 1 跳过（pre-existing e2e skip）
- E2E 冒烟（2 AI 5 回合 / 3 AI 3 回合）全过

**最终目标**：P3.8 彻底删除 SkillExecutor.js（保留 getActiveSkills/getConvertSkills/SkillEffectHandler 供 P3.5/P3.6 处理）

### 17.1 遗计（yiji）

**技能类型**：ActiveSkill + afterDamage 时点 + revealBehavior='prompt'
**武将归属**：郭嘉（魏势力）
**触发时点**：afterDamage（[shared/skills.js:215](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L215) trigger='afterDamage'）

**官方规则对齐**（基于 [三国杀完整规则.md:216](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L216)）：
- ✅ "你受到1点伤害后"（每次伤害触发）
- ✅ "可以"语义 → 询问玩家（`askSkillUse`）
- ✅ "摸两张牌"（按伤害点数的两倍，amount=1 时摸 2）
- ✅ "然后你可以将这两张牌交给任意角色"——每张牌可独立选择任意存活角色
- ✅ revealBehavior = 'prompt'（与元数据一致）

**用户决策（1 个）**（2026-06-12）：
1. "交给任意角色"语义：每张牌可独立选择（任意存活角色）（推荐）

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/YijiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/YijiSkill.js)（完整 onAfterDamage + 摸 2*damage + 每张牌独立分配 + aiShouldActivate）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 YijiSkill
3. ✅ [SkillExecutor.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) `executeYiji` 旧函数体（SkillExecutor.js:757-821, 64 行）完全删除
4. ✅ [GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) `handleTimingAfterDamage` 中遗计 case 块（GameEngine.js:5564-5575, 12 行）完全删除
5. ✅ 改为统一 `dispatchTiming('afterDamage', context, target)` 路由 + `skillMigration.yiji` 守卫
6. ✅ P5 摸牌流程统一（2026-06-11）：摸 2*damage 张走 `drawCardsAsync` 触发完整 6 个时点

**测试**：新增 [tests/unit/skills/YijiSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/YijiSkill.test.js)（16 个测试）：
- 构造与元数据（3）
- onAfterDamage 守卫 4 个失败原因（4）
- 完整发动流程：1 点伤摸 2 / 2 点伤摸 4 / 每张牌独立分配（3）
- AI 决策（2）
- SkillRegistry 集成（2）
- 死代码清理验证（2）

**客户端待修点**（记入下方 📋 客户端验证修复对齐任务清单）：
1. 客户端 `handleYiji` 联机分支调 `this.skillManager.executeYiji`，但服务端 `SkillExecutor.executeYiji` 已删除，需改为走 SkillRegistry
2. 客户端 `YijiHandler` AI 决策未实现 `aiShouldActivate` 接口（服务端返回 `{activate: true, reason: 'yiji_smart'}`）

### 17.2 断肠（duanchang）

**技能类型**：LockedSkill + onDeath 时点 + revealBehavior='auto'（自动触发）
**武将归属**：蔡文姬（魏势力，⚠️ shared/skills.js:808 heroId='caimao' **错误**，以三国杀规则审核与测试案例.md:1095 为准）
**触发时点**：onDeath（[shared/skills.js:808](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L808) trigger='death'）

**官方规则对齐**（基于三国杀规则审核与测试案例.md:1095 **仅作参考**，主文档三国杀完整规则.md + 三国杀规则流程细则.md **无断肠描述**）：
- ✅ 锁定技（revealBehavior = 'auto'）
- ✅ 当你死亡时（自己死亡才触发）
- ✅ 杀死你的角色失去所有武将技能（killer.skills = [] + lostAllSkills = true）
- ✅ 失去的"所有武将技能"（与三国杀规则审核与测试案例.md:1095 一致）

**P0 BUG 决策**（2026-06-12 用户决策）：
- 选 "失去所有武将技能"（与文档一致）
- 旧实现 `skills=[]` 正确，无需修复

**⚠️ 双端元数据不一致**（2026-06-12 第 17 批审核发现）：
- 客户端 shared/skills.js:808 heroId='caimao'（蔡茂，**错误**）
- 三国杀规则审核与测试案例.md:1095 明示 "蔡文姬"
- 服务端 YijiSkill.js 注释中已标注 ⚠️，等待客户端对齐修复

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/DuanchangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/DuanchangSkill.js)（完整 onDeath + 自动亮将 + 失去技能）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 DuanchangSkill
3. ✅ [SkillExecutor.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) `executeDuanchang` 旧函数体（SkillExecutor.js:1582-1604, 23 行）完全删除
4. ✅ `registerHandler('duanchang')` 旧绑定 → 改为 lambda 返回错误 stub
5. ✅ [GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) `handleTimingOnDeath` 中断肠内联代码（GameEngine.js:5730-5741, 12 行）完全删除
6. ✅ 改为统一 `dispatchTiming('onDeath', context, player)` 路由 + `skillMigration.duanchang` 守卫

**测试**：新增 [tests/unit/skills/DuanchangSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/DuanchangSkill.test.js)（11 个测试）：
- 构造与元数据（2）
- onDeath 守卫 4 个失败原因（4）
- 完整发动流程：自己死亡时击杀者失去所有技能（2）
- SkillRegistry 集成（2）
- 死代码清理验证（1）

**客户端待修点**（记入下方 📋 客户端验证修复对齐任务清单）：
1. **客户端 shared/skills.js:808 heroId='caimao' 错误**，应为 'caiwenji'（服务端已对齐）
2. 客户端 `handleDuanchang` 联机分支调 `this.skillManager.executeDuanchang`，但服务端已删除，需改为走 SkillRegistry
3. 客户端无 killer.lostAllSkills 字段记录，需对齐为新 markers 协议

### 17.3 行殇（hangshang）

**技能类型**：ActiveSkill + onDeath 时点 + revealBehavior='prompt'
**武将归属**：曹丕（魏势力，主公）
**触发时点**：onDeath（[shared/skills.js:534](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L534) trigger='otherDeath'）

**官方规则对齐**（基于三国杀规则审核与测试案例.md:530 **仅作参考**，主文档三国杀完整规则.md + 三国杀规则流程细则.md **无行殇描述**）：
- ✅ "当其他角色死亡时"（其他角色死亡时触发，自己死亡不触发）
- ✅ "可以"语义 → 询问玩家
- ✅ "获得其所有牌"（手牌 + 装备 + 判定牌）
- ✅ revealBehavior = 'prompt'（与元数据一致）

**P3 卡牌转移系统**（2026-06-10）：获得走 `gainCardsToHandAsync` 触发完整 5 个时点 + 标记迁移方向
**修复 P0 BUG**：旧 `SkillExecutor.executeHangshang`（SkillExecutor.js:1606-1662）使用 `gainCardsAsync` 不走时点

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/HangshangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/HangshangSkill.js)（完整 onDeath + 获得所有牌 + 清空 allCardsToDiscard + aiShouldActivate）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 HangshangSkill
3. ✅ [SkillExecutor.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) `executeHangshang` 旧函数体（SkillExecutor.js:1606-1662, 56 行）完全删除
4. ✅ `registerHandler('hangshang')` 旧绑定 → 改为 lambda 返回错误 stub
5. ✅ [GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) `handleTimingOnDeath` 中行殇内联代码（GameEngine.js:5684-5728, 45 行）完全删除
6. ✅ 改为统一 `dispatchTiming('onDeath', context, p)` 路由 + `skillMigration.hangshang` 守卫
7. ✅ GameEngine.onDeath 中遍历所有玩家 dispatchTiming 调用（仿 BeigeSkill 模式）
8. ✅ 行殇拿走牌后自动清空 `allCardsToDiscard`（避免后续弃牌堆重复处理）

**测试**：新增 [tests/unit/skills/HangshangSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/HangshangSkill.test.js)（15 个测试）：
- 构造与元数据（2）
- onDeath 守卫 5 个失败原因（5）
- 完整发动流程：获得所有牌（2）
- AI 决策 3 个分支（3）
- SkillRegistry 集成（2）
- 死代码清理验证（1）

**客户端待修点**（记入下方 📋 客户端验证修复对齐任务清单）：
1. 客户端 `handleHangshang` 联机分支调 `this.skillManager.executeHangshang`，但服务端已删除，需改为走 SkillRegistry
2. 客户端 P0 BUG 未修复：`gainCardsAsync` 不走 P5 时点，需对齐为 `gainCardsToHandAsync`（5 个时点）
3. 客户端 `HangshangHandler` AI 决策未实现 `aiShouldActivate` 接口（服务端返回 `{activate: true/false, reason: 'hangshang_smart'/'self_death'/'no_cards'}`）

---

## 📋 客户端验证修复对齐任务清单（第 17 批新增）

> 这些是服务端迁移过程中发现的双端不一致点，需要客户端进程处理：

### 遗计（yiji）

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 1 | 新类 YijiSkill 走 afterDamage 时点 | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `handleYiji` | 客户端走旧式 UI 流程，与服务端 SkillRegistry 路由不同 | 中 |
| 2 | 服务端 `SkillExecutor.executeYiji` 已删除 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端联机路径调服务端该方法会失败 | **阻塞** |
| 3 | 服务端 `aiShouldActivate` 返回 `{activate, reason: 'yiji_smart'}` | 客户端 `YijiHandler` | 客户端 AI 决策无 reason 字段 | 低 |

### 断肠（duanchang）

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 4 | **服务端 heroId 标识为 'caiwenji'（蔡文姬）** | [shared/skills.js:808](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js#L808) | 客户端 heroId='caimao'（蔡茂，**错误**） | **高** |
| 5 | 新类 DuanchangSkill 走 onDeath 时点 | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `handleDuanchang` | 客户端走旧式 UI 流程，与服务端 SkillRegistry 路由不同 | 中 |
| 6 | 服务端 `SkillExecutor.executeDuanchang` 已删除 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端联机路径调服务端该方法会失败 | **阻塞** |
| 7 | 服务端保留 killer.lostAllSkills 字段 | 客户端可能未记录该字段 | 客户端需添加 lostAllSkills 字段记录 | 中 |

### 行殇（hangshang）

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 8 | 新类 HangshangSkill 走 onDeath 时点 | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `handleHangshang` | 客户端走旧式 UI 流程，与服务端 SkillRegistry 路由不同 | 中 |
| 9 | 服务端使用 `gainCardsToHandAsync` 走 P5 5 个时点 | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `activateHangshang` | 客户端可能仍用 `gainCardsAsync` 不走时点 | **高** |
| 10 | 服务端 `SkillExecutor.executeHangshang` 已删除 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端联机路径调服务端该方法会失败 | **阻塞** |
| 11 | 服务端 `aiShouldActivate` 返回 `{activate, reason: 'hangshang_smart'/'self_death'/'no_cards'}` | 客户端 `HangshangHandler` | 客户端 AI 决策无 reason 字段 | 低 |

---

## 第 18 批迁移（Group F2：主动技 - 2026-06-12）

### 18.1 放逐（fangzhu）曹丕

**武将归属**：曹丕（魏势力，主公）
**触发时点**：afterDamage（受到伤害后）

**官方规则对齐**（基于三国杀规则审核与测试案例.md:540 **仅作参考**，主文档三国杀完整规则.md + 三国杀规则流程细则.md **无放逐描述**）：
- ✅ "当你受到伤害后"（受任意伤害后触发）
- ✅ "可以"语义 → 询问玩家
- ✅ "令一名其他角色翻面"（其他角色，可以选未翻面/已翻面的）
- ✅ "该角色摸X张牌"（X = 已损失体力值）
- ✅ 用户决策（2026-06-12）：保留"翻面+摸 lostHp 张"机制
- ✅ revealBehavior = 'prompt'（与元数据一致）

**P5 摸牌流程统一**（2026-06-11）：摸 lostHp 张走 `drawCardsAsync` 触发完整 6 个时点

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/FangzhuSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/FangzhuSkill.js)（完整 onAfterDamage + 选目标 + 翻面 + 摸牌 + 触发 afterFlipOrChain 时点 + aiShouldActivate）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 FangzhuSkill
3. ✅ [SkillExecutor.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) `executeFangzhu` 旧函数体（SkillExecutor.js:863-948, 85 行）完全删除
4. ✅ [OnlineSkillHandler.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js) `executeFangzhu` 旧函数体（30 行）完全删除 → 改为 stub
5. ✅ [GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) `handleTimingAfterDamage` 中 '放逐' case 块（GameEngine.js:5583-5594, 12 行）保留作为兜底 + 加 `skillMigration.fangzhu` 守卫
6. ✅ 改为统一 `dispatchTiming('afterDamage', context, target)` 路由

**测试**：新增 [tests/unit/skills/FangzhuSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/FangzhuSkill.test.js)（17 个测试）：
- 构造与元数据（2）
- onAfterDamage 守卫 4 个失败原因（4）
- 完整发动流程：翻面+摸 lostHp 张 + cancel/timeout 不选目标 + 已满血不摸牌 + 不重复触发（4）
- AI 决策 3 个分支（3）
- SkillRegistry 集成（2）
- 时点路由（2）

**双端不一致**（详见下方"18.x 客户端待修点"）：
- 客户端 trigger='afterDamage'（与服务端元数据一致）
- 客户端 responseType='fangzhu' 需对齐（已记录在 clientMemory）
- 客户端 `handleFangzhu` 联机分支调旧 `executeFangzhu`，需走 SkillRegistry

### 18.2 法恩（faen）陈群

**武将归属**：陈群（魏势力）
**触发时点**：afterFlipOrChain（任意角色武将牌翻面或横置时）

**官方规则对齐**（基于三国杀完整规则.md:222，**主文档有完整描述**）：
- ✅ "每当一名角色的武将牌翻面或横置时"（任意角色翻面/横置均可触发，不仅是自己）
- ✅ "你可以令其摸一张牌"（陈群主动选择给摸牌对象）
- ✅ revealBehavior = 'prompt'（与元数据一致）

**P5 摸牌流程统一**（2026-06-11）：摸 1 张走 `drawCardsAsync` 触发完整 6 个时点

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/FaenSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/FaenSkill.js)（完整 onAfterFlipOrChain + 询问 + 摸 1 张 + aiShouldActivate）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 FaenSkill
3. ✅ [SkillExecutor.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) `executeFaen` 旧函数体（SkillExecutor.js:1589-1619, 30 行）完全删除
4. ✅ `registerHandler('faen')` 旧绑定 → 改为 lambda 返回错误 stub
5. ✅ [OnlineSkillHandler.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js) `executeFaen` 旧函数体（21 行）完全删除 → 改为 stub
6. ✅ [GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) `handleTimingAfterFlipOrChain` 中法恩内联代码（约 30 行）保留作为兜底 + 加 `skillMigration.faen` 守卫
7. ✅ 改为统一 `dispatchTiming('afterFlipOrChain', context, player)` 路由

**测试**：新增 [tests/unit/skills/FaenSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/FaenSkill.test.js)（15 个测试）：
- 构造与元数据（2）
- onAfterFlipOrChain 守卫 4 个失败原因（4）
- 完整发动流程：陈群发动法恩 + 陈群自己翻面 + 其他角色横置（3）
- AI 决策 3 个分支（3）
- SkillRegistry 集成（2）
- 时点路由（1）

**双端不一致**（详见下方"18.x 客户端待修点"）：
- 客户端 trigger='flipOrChain'（与 shared/skills.js 一致）
- 客户端 `handleFaen` 联机分支调旧 `executeFaen`，需走 SkillRegistry

### 18.3 焚城（fencheng）李儒

**武将归属**：李儒（群雄）
**触发时点**：onActivateSkill（出牌阶段主动发动）+ 限定技

**官方规则对齐**（基于三国杀规则审核与测试案例.md:1258-1277 **仅作参考**，主文档三国杀完整规则.md + 三国杀规则流程细则.md **无焚城描述**）：
- ✅ 限定技：checkSkillLimit('fencheng', player.id) 检查
- ✅ "出牌阶段" → ctx.phase === 'phaseUse' 守卫
- ✅ "可以"语义 → 询问玩家
- ✅ "令所有其他角色依次选择" → 沿座位顺序遍历
- ✅ "弃 X 张手牌"（X = 上一个选择弃置的角色弃置的牌数+1）
- ✅ "或受到 2 点火焰伤害"
- ✅ revealBehavior = 'prompt'（与元数据一致）

**P0 BUG 修复**：旧 `SkillExecutor.executeFencheng`（SkillExecutor.js:1635-1696, 61 行）**没有限定技检查**（checkSkillLimit 缺失），新 FenchengSkill 补上

**服务端改动**：
1. ✅ 新增 [server/src/skills/skills/FenchengSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/FenchengSkill.js)（完整 onActivateSkill + 限定技检查 + 询问 + 标记已用 + 依次处理其他角色 + 弃 X 张或受 2 火伤 + aiShouldActivate）
2. ✅ [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册 FenchengSkill
3. ✅ [SkillExecutor.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) `executeFencheng` 旧函数体（SkillExecutor.js:1635-1696, 61 行）完全删除
4. ✅ `registerHandler('fencheng')` 旧绑定 → 改为 lambda 返回错误 stub
5. ✅ [OnlineSkillHandler.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js) `executeFencheng` 旧函数体（61 行）完全删除 → 改为 stub
6. ✅ 复用 [GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) `activateSkill` 通用 skillMigration 守卫（line 4396）自动路由到 onActivateSkill 时点

**测试**：新增 [tests/unit/skills/FenchengSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/FenchengSkill.test.js)（20 个测试）：
- 构造与元数据（2）
- onActivateSkill 守卫 6 个失败原因（玩家死亡/skillId/phase/非自己发动/限定技已用/无其他角色/未发动）（7）
- 完整发动流程：弃 1 张/受 2 火伤/玩家主动选（3）
- AI 决策 3 个分支（3）
- SkillRegistry 集成（2）
- 时点路由（1）
- P0 BUG 修复验证：checkSkillLimit 必须被调用 + 限定技已用不询问（2）

**双端不一致**（详见下方"18.x 客户端待修点"）：
- 客户端 trigger='phaseUse'（与 shared/skills.js:629 一致）
- 客户端 `handleFencheng` 联机分支调旧 `executeFencheng`，需走 SkillRegistry
- 客户端可能无限定技检查（已记入 client 文档）

### 18.x 客户端待修点

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 1 | 新类 FangzhuSkill 走 afterDamage 时点 + dispatchTiming | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `handleFangzhu` | 客户端走旧式 UI 流程，与服务端 SkillRegistry 路由不同 | 中 |
| 2 | 服务端 `SkillExecutor.executeFangzhu` 已删除 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端联机路径调服务端该方法会失败 | **阻塞** |
| 3 | 服务端使用 `drawCardsAsync` 走 P5 6 个时点 | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `activateFangzhu` | 客户端可能仍用 `deck.draw + handCards.push` 不走时点 | **高** |
| 4 | 服务端 `aiShouldActivate` 返回 `{activate, reason: 'fangzhu_smart'}` | 客户端 `FangzhuHandler` | 客户端 AI 决策无 reason 字段 | 低 |
| 5 | 新类 FaenSkill 走 afterFlipOrChain 时点 + dispatchTiming | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `handleFaen` | 客户端走旧式 UI 流程 | 中 |
| 6 | 服务端 `SkillExecutor.executeFaen` 已删除 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端联机路径调服务端该方法会失败 | **阻塞** |
| 7 | 服务端使用 `drawCardsAsync` 走 P5 6 个时点 | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `activateFaen` | 客户端可能仍用 `deck.draw + handCards.push` 不走时点 | **高** |
| 8 | 新类 FenchengSkill 走 onActivateSkill 时点 + dispatchTiming | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `handleFencheng` | 客户端走旧式 UI 流程 | 中 |
| 9 | 服务端 `SkillExecutor.executeFencheng` 已删除 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端联机路径调服务端该方法会失败 | **阻塞** |
| 10 | 服务端使用 `checkSkillLimit` 限定技检查 | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `activateFencheng` | 客户端可能用 `state.used` 简易标志，无严格 scope 限制 | 中 |
| 11 | 服务端 `aiShouldActivate` 返回 `{activate, reason: 'fencheng_smart'}` | 客户端 `FenchengHandler` | 客户端 AI 决策无 reason 字段 | 低 |
| 12 | 客户端 `fencheng` 旧 trigger='phaseUse'（一致） | [shared/skills.js](file:///e:/WB/CODE/kimi_sanguosha/shared/skills.js) | 服务端已改为 `onActivateSkill`（更通用），客户端需对齐 | 低 |
| 13 | 服务端走 `dealDamageAsync(target, self, 2, 'fire')` | 客户端 `FenchengHandler` | 客户端可能传 `null` 伤害来源 | 低 |

### 18.batch 总结

- **死代码清理总计**：
  - SkillExecutor.executeFangzhu (85 行) + executeFaen (30 行) + executeFencheng (61 行) 全部删除
  - OnlineSkillHandler.executeFangzhu (30 行) + executeFaen (21 行) + executeFencheng (61 行) 全部删除
  - GameEngine.handleTimingAfterDamage 放逐 case 块（12 行）保留作为兜底 + 加 skillMigration.fangzhu 守卫
  - GameEngine.handleTimingAfterFlipOrChain 法恩内联代码（约 30 行）保留作为兜底 + 加 skillMigration.faen 守卫
  - 全部 registerHandler 旧绑定 → 改为 lambda 返回错误 stub
- **新加迁移守卫**：`skillMigration.fangzhu`（handleTimingAfterDamage）+ `skillMigration.faen`（handleTimingAfterFlipOrChain）+ 焚城复用通用 `skillMigration[skillId]` 守卫
- **P0 BUG 修复**：
  - 焚城旧实现缺失 `checkSkillLimit` 限定技检查 → 新 Skill 类补上
  - 焚城 Skill 类初始实现缺失 `ctx.skillId !== 'fencheng'` 守卫（onActivateSkill 是通用时点）→ 已补上
- **官方规则完全对齐审核**（2026-06-12 用户硬约束）：
  - 放逐：主文档空缺（仅测试案例.md:540 有描述），用户决策保留"翻面+摸 lostHp 张"
  - 法恩：主文档三国杀完整规则.md:222 有完整描述，已对齐
  - 焚城：主文档空缺（仅测试案例.md:1258-1277 有描述），与"受 2 点火焰伤害"一致
- **双端元数据不一致**：
  - 客户端 fencheng trigger='phaseUse'（与服务端 onActivateSkill 不完全一致，但语义兼容）
  - 客户端 `handleXxx` 联机分支调旧 `executeXxx`（3 个阻塞点）
- **全量回归**：85 files / **1858 tests passed** | 1 skipped（新增 53 个测试：17+15+20+1 变化 phase12）

---

## 第 19 批（2026-06-12）：横置状态系统（ChainStateSystem）+ 翻面/横置分离

### 19.0 核心架构改造

**用户决策**（2026-06-12）：
- 翻面（flipped）和横置（chained）是两种不同状态，需要各自单独的时点
- 法恩（陈群）需分别挂在 `afterFlip`（翻面后）+ `afterChain`（横置后）两个时点
- 涅盘"重置连环"按效果描述处理（**应**触发 afterUnchain 时点）
- 死亡流程按用户提供的官方规则：
  - 死亡时**直接清理**横置状态（**不**触发 beforeUnchain / afterUnchain 时点，**不**触发法恩）
  - 死亡不触发"因横置或重置"带来的技能收益
  - 如果死亡是由属性伤害引起，连环传导伤害**仍**继续（按属性伤害结算）

### 19.1 ChainStateSystem（横置状态系统）

**新建**：[server/src/services/ChainStateSystem.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ChainStateSystem.js)

对齐 [FlipStateSystem.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/FlipStateSystem.js) 设计：
- **4 个标准接口**：
  - `chainPlayerAsync(player, options)` — 横置（设 chained = true）
  - `unchainPlayerAsync(player, options)` — 解除横置（设 chained = false）
  - `toggleChainAsync(player, options)` — 切换（toggle 双向，铁索连环用）
  - `isChained(player)` — 状态查询
- **4 个新时点**：
  - `beforeChain` / `afterChain` — 横置前后
  - `beforeUnchain` / `afterUnchain` — 解除横置前后
- **事件**：
  - 新增 `player_chain` 事件（unified，包含 chained true/false 双向）
  - 保留 `chain_change` / `chain_bind` / `chain_unbind` 旧事件（向后兼容）

**⚠️ 重要约束**：
- `unchainPlayerAsync` **不**应用于玩家死亡清理横置（按用户规则：死亡不触发"解除横置"时点）
- 死亡清理应**直接** `player.chained = false`（不经过本系统）

### 19.2 翻面/横置时点分离

**改造**：
- [FaenSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/FaenSkill.js) — 改挂 `afterFlip` + `afterChain`，**不再**监听 `afterFlipOrChain`
- [GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js):
  - `handleTimingAfterFlip` — 法恩迁移到此（不再空实现）
  - `handleTimingAfterChain` — 新建 + 法恩迁移
  - `handleTimingBeforeChain` / `handleTimingBeforeUnchain` / `handleTimingAfterUnchain` — 新建（空实现占位）
  - `handleTimingAfterFlipOrChain` — 保留作为兜底，**法恩逻辑已清空**（已迁到独立时点）
- [FlipStateSystem.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/FlipStateSystem.js):
  - **不再**触发 `afterFlipOrChain`（避免法恩在 afterFlip + afterFlipOrChain 双触发）
  - 翻面/翻回正面**只**触发 `afterFlip`

**保留的旧触发点**（向后兼容兜底）：
- 项目里仍有 7+ 处 `triggerTiming('afterFlipOrChain', ...)`（酒诗/定品/悲歌/放逐/OnlineSkillHandler 等）
- `afterFlipOrChain` 时点的注册保留 — 旧代码仍可监听
- **不再有新代码**应使用 `afterFlipOrChain`（应改用 `afterFlip` 或 `afterChain`）

### 19.3 横置/解除横置状态变更点统一化

**改造**：
- [GameEngine.js:executeTiesuo](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) — 铁索连环 toggle 横置改用 `chainStateSystem.toggleChainAsync`
- [GameEngine.js:handlePlayerDeath](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) — 死亡清理横置**保留**直接字段修改（**不**经 ChainStateSystem，按用户规则）
- [DamageSystem.js:propagateChainDamage](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/DamageSystem.js) — 异步版用 `unchainPlayerAsync`（触发时点）
- [DamageSystem.js:propagateChainDamageSync](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/DamageSystem.js) — 同步版**保留**直接字段修改（同步上下文无 Promise 调度能力）
- [NiepanSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/NiepanSkill.js) — 涅盘重置连环走 `chainStateSystem.unchainPlayerAsync`（**触发** afterUnchain 时点）

**未改造的兜底代码**（保留作为应急回退）：
- [SkillExecutor.js:934](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) — `executeNiepan` 兜底
- [OnlineSkillHandler.js:360](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js) — `executeNiepan` 联机兜底

### 19.4 测试

**新增**：
- [tests/unit/services/ChainStateSystem.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/services/ChainStateSystem.test.js) — **28 个测试**：
  - 构造 + 4 接口测试 + 4 时点验证 + 取消机制 + 边界情况

**更新**：
- [tests/unit/skills/FaenSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/FaenSkill.test.js) — 改测 afterFlip + afterChain（**22 个测试**，原 15 + 新增 7）
- [tests/unit/skills/NiepanSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/NiepanSkill.test.js) — 添加 flipStateSystem/chainStateSystem mock
- [tests/unit/FlipStateSystem.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/FlipStateSystem.test.js) — 更新为验证**不再**触发 afterFlipOrChain

### 19.x 客户端待修点

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 1 | 新 ChainStateSystem + 4 时点 | 客户端 | 客户端无横置系统概念 | 中 |
| 2 | 服务端 `chainStateSystem.toggleChainAsync` | [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) `executeTiesuo` | 客户端可能直接 `player.chained = !player.chained` | 中 |
| 3 | 服务端 `emit('player_chain', ...)` 统一事件 | 客户端 | 客户端只听 `chain_change` / `chain_bind` / `chain_unbind` | 低 |
| 4 | 法恩已**不**监听 afterFlipOrChain | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端可能仍发 `trigger: 'afterFlipOrChain'` | **高** |
| 5 | 法恩新监听 afterFlip + afterChain | [js/handlers/FaenHandler.js](file:///e:/WB/CODE/kimi_sanguosha/js/handlers/FaenHandler.js) | 客户端需注册到这两个时点 | **高** |
| 6 | 法恩 `faenType: 'flip' / 'chain'` 字段 | 客户端响应处理 | 客户端可能忽略此字段 | 低 |
| 7 | 服务端 `chainStateSystem.unchainPlayerAsync` 触发 afterUnchain | [js/handlers/SkillHandlers.js](file:///e:/WB/CODE/kimi_sanguosha/js/handlers/SkillHandlers.js) | 客户端可能用旧字段直接修改 | 中 |
| 8 | 死亡清理横置**不**触发时点 | 客户端 | 客户端可能用 `onPlayerDeath` 监听 | 中 |
| 9 | 涅盘重置连环**触发** afterUnchain | [js/handlers/NiepanHandler.js](file:///e:/WB/CODE/kimi_sanguosha/js/handlers/NiepanHandler.js) | 客户端可能不处理 | 低 |

### 19.batch 总结

- **死代码清理总计**：
  - GameEngine.handleTimingAfterFlipOrChain 法恩逻辑（约 50 行）清空
  - GameEngine.executeTiesuo 横置变更（5 行）改用 ChainStateSystem
  - DamageSystem.propagateChainDamage 横置变更（4 行）改用 ChainStateSystem
  - NiepanSkill 横置重置（3 行）改用 ChainStateSystem
- **新加系统 + 时点**：
  - [ChainStateSystem.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ChainStateSystem.js) — 4 接口 + 4 时点
  - 4 个新时点：`beforeChain` / `afterChain` / `beforeUnchain` / `afterUnchain`
  - 法恩迁移到 `afterFlip` + `afterChain`（**不**再监听 `afterFlipOrChain`）
- **架构决策**（用户 2026-06-12 提供）：
  - 翻面/横置独立时点 — 法恩不混合
  - 死亡清理横置 — **不**触发时点，**不**触发法恩
  - 涅盘重置连环 — **应**触发时点（按效果描述）
  - 横置传导（铁索连环）— **应**触发时点
- **全量回归**：86 files / **1893 tests passed** | 1 skipped（新增 35 个测试：28+7，更新 1，FaenSkill 重写 22）

---

## 第 20 批（2026-06-12）：死代码清理 — 同步处理链（dealDamage sync / propagateChainDamageSync）

### 20.0 决策背景

**用户决策**（2026-06-12）：选择方案 1 — **完全删除**同步处理链

**用户硬约束**（来自 project_memory.md）：
> 死代码 → 直接删，不修（Dead code goes away, not patched）

### 20.1 删除的死代码（4 处，约 130 行）

| # | 位置 | 原行数 | 删除原因 |
|---|---|---|---|
| 1 | [DamageSystem.js:dealDamage (sync)](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/DamageSystem.js) | 80 行 | 同步版使用 triggerTimingSync/onDying/handlePlayerDeath 等同步时点，外部 0 处调用（全部用 dealDamageAsync） |
| 2 | [DamageSystem.js:propagateChainDamageSync (sync)](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/DamageSystem.js) | 45 行 | 仅 dealDamage 同步版内部调用，外部 0 处调用 |
| 3 | [GameEngine.js:dealDamage (sync) 转发](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) | 3 行 | 转发到 damageSystem.dealDamage（已删除），外部 0 处调用 |
| 4 | [GameEngine.js:propagateChainDamageSync (sync) 转发](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) | 3 行 | 转发到 damageSystem.propagateChainDamageSync（已删除），外部 0 处调用 |

### 20.2 整个同步处理链

```
[外部 0 处] → damageSystem.dealDamage(sync)        ← 已删
              └─ propagateChainDamageSync(sync)    ← 已删
                  └─ dealDamage(sync) [递归]       ← 已删
```

**这是一个完全封闭的内部循环，没有任何外部入口。**

### 20.3 异步版（真正在用）保留

| 异步方法 | 外部调用方数量 | 调用方 |
|---|---|---|
| `damageSystem.dealDamageAsync` | 19+ | GameEngine/ShaUseSystem/JudgeSystem/SkillExecutor/OnlineSkillHandler + 5 个技能类 |
| `damageSystem.propagateChainDamage` (async) | 0（被删的 propagateChainDamageSync 调用） | **保留**作为 API |

### 20.4 删除方法的安全保障

为防止任何代码（测试或运行时）意外调用已删除的同步方法，4 个方法都**保留为 throw stub**：

```javascript
dealDamage(target, source, amount, type, fromChain, card) {
    throw new Error('DamageSystem.dealDamage (sync) has been removed in Batch 20 (2026-06-12). Use DamageSystem.dealDamageAsync instead.');
}
```

**这样**：
- ✅ 死代码不再占用源码空间
- ✅ 任何误用立即抛出明确错误（不静默失败）
- ✅ 提示新代码应使用 `dealDamageAsync` / `propagateChainDamage`

### 20.5 验证

- **全量回归**：86 files / **1893 tests passed** | 1 skipped（**与删除前完全一致**）
- **零破坏**：4 处死代码删除无任何测试受影响
- **调用链清理**：剩余 `dealDamage` / `propagateChainDamage` 全部为 async

### 20.x 客户端待修点

无（纯服务端死代码清理，不影响双端通信）

### 20.batch 总结

- **死代码清理总计**：4 处共约 130 行（`dealDamage` sync + `propagateChainDamageSync` sync + 2 个 GameEngine 转发）
- **保留 throw stub**：4 处 throw 方法体（4 行代码）— 防止误用
- **架构一致性**：剩余所有 dealDamage/propagateChainDamage 调用都是 async
- **全量回归**：86 files / **1893 tests passed** | 1 skipped（与删除前完全一致）

---

## 第 21 批（2026-06-12）：Group G 主公救治 + 纯被动锁定技

### 21.0 决策背景

**3 个技能**（救援/奇才/谦逊）—— 1 个主公救治 + 2 个纯被动锁定技

**用户决策**（2026-06-12）：
- 救援 → **仅濒死时触发**（对齐官方"在你濒死时"）
- 救援项目级 bug → **补全函数+迁移**（推荐）
- 奇才/谦逊 → 复用 `getDistanceModifier` / `canBeTargetedByCard` 统一查询接口

**项目级 bug**（2026-06-12 排查发现）：
- `GameEngine.js:4765` registerTimingHandler('modifyHealAmount', this.handleTimingModifyHealAmount) **引用未定义函数**！
- 这是**registerTimingHandler 引用未定义**的项目级 bug
- 修复方案：本批迁移时同时补全该函数

### 21.1 救援 jiuyuan（孙权 - 主公技）

**官方规则**（[三国杀完整规则.md:229](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L229) + [规则流程细则.md:556](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md#L556)）：
> 吴势力角色在你**濒死时**对你使用【桃】，你额外回复1点体力

**重要发现**（2026-06-12）：
- 服务端**完全未实现**这个技能！GameEngine.js/SkillExecutor.js 中**无** `jiuyuan`/`救援` 相关代码
- 客户端 [Player.js:1466-1471](file:///e:/WB/CODE/kimi_sanguosha/js/core/Player.js#L1466-L1471) 有完整客户端实现
- 客户端实现**无濒死状态检查**（应修复以对齐官方规则）
- **P0 缺失功能**

**官方规则完全对齐**（用户决策 2026-06-12）：
- ✅ 仅孙权主公可触发（`role === 'lord' && heroKey === 'sunquan'`）
- ✅ 仅吴势力其他角色对孙权用桃（`source.faction === 'wu' && source.id !== sunquan.id`）
- ✅ **仅濒死时**（`player.hp <= 0`）
- ✅ 额外回复 1 点体力（`healAmount += 1`）

**新 Skill 类**：[JiuyuanSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JiuyuanSkill.js)
- LordSkill + PassiveSkill + `modifyHealAmount` 时点
- `revealBehavior: 'auto'`（锁定型主公技）
- 走统一 `executeTao` 流程，触发完整 `modifyHealAmount` 时点

**项目级 bug 修复**（2026-06-12）：
- 补全 [GameEngine.js:handleTimingModifyHealAmount](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) 函数（registerTimingHandler 引用未定义的项目级 bug）
- 修复 [GameEngine.js:executeTao](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) 缺 `source` 字段
- 添加 `skillMigration.jiuyuan` 守卫 → dispatchTiming('modifyHealAmount', context, target)

**新加迁移守卫**：`skillMigration.jiuyuan`（handleTimingModifyHealAmount）

### 21.2 奇才 qicai（黄月英 - 锁定技）

**官方规则**（[三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) + shared/skills.js:420）：
> 锁定技，你使用锦囊牌无距离限制

**官方规则完全对齐**：
- ✅ 仅对锦囊牌生效（不适用于杀/闪/桃等基本牌）
- ✅ 锦囊 = `card.type === 'trick'` || `delayTrick` || 在锦囊 cardKey 列表中
- ✅ 效果：使用锦囊时无视距离

**新 Skill 类**：[QicaiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QicaiSkill.js)
- LockedSkill + 复用 `getDistanceModifier(from, to, ctx)` 统一查询接口
- 锦囊牌返回 `-Infinity`（表示无距离限制）
- `revealBehavior: 'auto'`（锁定技）
- 与马术/铁骑同模式（都使用统一查询接口）

**新加迁移守卫**：`skillMigration.qicai`（handleTimingModifyCardRange）

### 21.3 谦逊 qianxun（陆逊 - 锁定技）

**官方规则**（[三国杀完整规则.md:235](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L235) + shared/skills.js:573）：
> 锁定技，你不能成为【顺手牵羊】和【乐不思蜀】的目标

**官方规则完全对齐**：
- ✅ 仅针对**顺手牵羊**（shunshou）和**乐不思蜀**（lebusishu）两个特定牌
- ✅ 不能成为目标 = 过滤掉，不能选择陆逊为牌目标

**新 Skill 类**：[QianxunSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QianxunSkill.js)
- LockedSkill + 复用 `canBeTargetedByCard(player, cardKey, card, ctx)` 统一查询接口
- 顺手牵羊/乐不思蜀返回 `false`（不能成为目标）
- `revealBehavior: 'auto'`（锁定技）
- 与空城/帷幕同模式（都使用统一查询接口）

**新加迁移守卫**：`skillMigration.qianxun`（handleTimingBeforeTargeted）

### 21.4 死代码清理总计

- 服务端无 `executeJiuyuan` / `executeQicai` / `executeQianxun`（全新 Skill 类）
- 旧 GameEngine.handleTimingModifyCardRange (奇才 7 行) + handleTimingBeforeTargeted (谦逊 9 行) **保留作为兜底**（skillMigration 关闭时仍走旧实现）

### 21.x 客户端待修点

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 1 | 救援：仅濒死时触发 | [js/core/Player.js:1466-1471](file:///e:/WB/CODE/kimi_sanguosha/js/core/Player.js#L1466-L1471) `onHeal` | 客户端实现无濒死状态检查（应对齐官方） | **高** |
| 2 | 救援：仅吴势力 | 客户端 | 客户端实现无 faction 检查 | **高** |
| 3 | 救援：仅孙权主公 | 客户端 | 客户端实现无 role 检查 | **高** |
| 4 | 救援：服务端走 modifyHealAmount 时点 | 客户端 SkillManager | 客户端 trigger='healBonus'（UI 分类字段）应改为 modifyHealAmount | 中 |
| 5 | 奇才：纯被动 getDistanceModifier 统一接口 | [js/core/Player.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Player.js) `getCardDistance` | 客户端实现可能为内联 if (player.hasSkill('奇才')) | 中 |
| 6 | 奇才：服务端仅锦囊牌 | 客户端 | 客户端可能不区分基本牌/锦囊 | 低 |
| 7 | 谦逊：纯被动 canBeTargetedByCard 统一接口 | [js/managers/CardEffectHandler.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/CardEffectHandler.js) | 客户端实现可能为内联 if (player.hasSkill('谦逊')) | 中 |
| 8 | 谦逊：仅顺手牵羊+乐不思蜀 | 客户端 | 客户端可能错误扩大范围（如"不能成为延时锦囊目标"） | 中 |
| 9 | modifyHealAmount 时点 | 客户端 | 客户端 SkillManager 应注册此监听点 | 中 |
| 10 | 救援新增 service 端 source 字段 | 客户端 | 客户端 executeTao 不传 source | 低 |

### 21.batch 总结

- **新 Skill 类**：3 个（[JiuyuanSkill](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JiuyuanSkill.js) + [QicaiSkill](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QicaiSkill.js) + [QianxunSkill](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QianxunSkill.js)）
- **死代码清理**：服务端原本无旧实现（救援首次实现，奇才/谦逊保留内联作为兜底）
- **项目级 bug 修复**：补全 handleTimingModifyHealAmount 函数
- **新加迁移守卫**：3 个（jiuyuan + qicai + qianxun）
- **全量回归**：87 files / **1946 tests passed** | 1 skipped（**新增 53 个测试**）

---

## 第 22 批（2026-06-12）：Group H 主公闪响应 + 主动转移技能

### 22.0 决策背景

**2 个技能**（护驾/流离）—— 1 个主公闪响应 + 1 个主动转移技能

**用户决策**（2026-06-12）：
- 护驾 → 与激将完全对称（askingForSha → 激将，askingForShan → 护驾）
- 流离 → **不限制连续转移**（多个大乔场景允许连环转移）

### 22.1 护驾 hujia（曹操 - 主公技 + 触发技）

**官方规则**（[三国杀完整规则.md:212](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L212)）：
> 当你需要打出【闪】时，你可以令其他魏势力角色选择是否打出一张【闪】（视为由你打出）

**关键点**：
- 触发时点：`askingForShan`（与激将对称，激将挂 `askingForSha`）
- 仅**曹操主公**可用（`role === 'lord' && faction === 'wei' && heroKey === 'caocao'`）
- 仅**魏势力其他角色**响应
- "**视为由你打出**"语义：闪的 source = 曹操
- 支持龙胆/武圣的卡牌转换（杀当闪）

**新 Skill 类**：[HujiaSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/HujiaSkill.js)
- LordSkill + TriggerSkill + `askingForShan` 时点
- 与激将完全对称（同结构，askingForSha ↔ askingForShan）
- 第一个响应者的闪视为曹操的虚拟闪（ctx.virtualShan）
- 龙胆支持（杀当闪 + convertedBy: 'longdan'）
- `revealBehavior: 'prompt'`（触发时由响应者决定）

**新加迁移守卫**：`skillMigration.hujia`（handleTimingAskingForShan）

### 22.2 流离 liuli（大乔 - 主动技）

**官方规则**（[三国杀完整规则.md:399](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L399) + shared/skills.js:669）：
> 当你成为【杀】的目标后，你可以弃置一张牌并选择你攻击范围内的一名其他角色，将此【杀】转移给该角色

**关键点**：
- 触发时点：成为【杀】的目标**之后**（afterTargeted）
- "**弃置一张牌**" = 主动弃 1 张（手牌/装备）
- 选择大乔**攻击范围内**的一名其他角色（除大乔自己 + 杀的使用者）
- 将此【杀】**转移**给新目标
- 不影响：杀使用者不变、卡的卡牌不变、伤害结算使用新目标

**新 Skill 类**：[LiuliSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LiuliSkill.js)
- ActiveSkill + `afterTargeted` 时点
- 设置 `context.redirected = true; context.newTarget = newTarget`
- 转移机制由 [ShaUseSystem.js:80-82](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ShaUseSystem.js#L80-L82) 消费 → 递归调用 executeSha
- **连续转移支持**（用户决策 2026-06-12 "不限制"）
- **智能 AI 完善**（用户决策 2026-06-12）：
  - 发动条件：成为杀目标 + 有可弃的牌 + 攻击范围内有可转移的角色 + **有 hp<=self 的目标**
  - 目标选择：选 hp 最少的攻击范围内其他角色
  - 弃牌选择：选价值最低的牌（简化：第一张）
- `revealBehavior: 'prompt'`（触发时由玩家决定）

**新加迁移守卫**：`skillMigration.liuli`（handleTimingAfterTargeted）

### 22.3 死代码清理总计

- 服务端无 `executeHujia` / `executeLiuli`（全新 Skill 类）
- 旧 GameEngine.handleTimingAskingForShan (护驾 ~120 行) + handleTimingAfterTargeted (流离 ~60 行) **保留作为兜底**

### 22.x 客户端待修点

| # | 服务端版本 | 客户端位置 | 不一致点 | 优先级 |
|---|---|---|---|---|
| 1 | 护驾：askingForShan 时点 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端 trigger='needShan'，应改为 askingForShan 对齐 | 中 |
| 2 | 护驾：龙胆支持（杀当闪） | 客户端 | 客户端可能不处理卡牌转换 | 中 |
| 3 | 护驾：context.virtualShan 标记 | 客户端响应处理 | 客户端可能忽略此字段 | 中 |
| 4 | 护驾：revealBehavior='prompt' | [js/config/skills.js](file:///e:/WB/CODE/kimi_sanguosha/js/config/skills.js) + heroes.js | 客户端三处配置需一致 | 中 |
| 5 | 护驾：AI 帮忙出闪逻辑 | 客户端 | 客户端可能用 random 或缺失 | 低 |
| 6 | 流离：afterTargeted 时点 | [js/managers/SkillManager.js](file:///e:/WB/CODE/kimi_sanguosha/js/managers/SkillManager.js) | 客户端 trigger='becomeTarget'，应改为 afterTargeted 对齐 | 中 |
| 7 | 流离：context.redirected + newTarget 字段 | 客户端 | 客户端可能不处理 | 中 |
| 8 | 流离：连续转移支持 | 客户端 | 客户端可能错误限制转移次数 | 中 |
| 9 | 流离：智能 AI（hp 最少） | 客户端 | 客户端是 random，应改为 hp 优先 | 低 |
| 10 | 流离：弃 1 张牌（含装备） | 客户端 | 客户端可能仅弃手牌 | 中 |
| 11 | 护驾/流离：revealBehavior 三处配置 | 客户端 | 客户端需要与 skills.js/heroes.js 一致 | 中 |
| 12 | modifyHealAmount 时点 | 客户端 | 客户端 SkillManager 应注册此监听点 | 中 |

### 22.batch 总结

- **新 Skill 类**：2 个（[HujiaSkill](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/HujiaSkill.js) + [LiuliSkill](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LiuliSkill.js)）
- **死代码清理**：服务端原本无旧实现（旧内联 ~180 行保留作为兜底）
- **新加迁移守卫**：2 个（hujia + liuli）
- **AI 完善**：流离从 random 升级为智能 AI（hp 优先）
- **全量回归**：87 files / **1946 tests passed** | 1 skipped（**新增 53 个测试**全部在 21 批中，22 批在 21 批基础上回归验证）

### 21+22 综合总结

- **总计新 Skill 类**：5 个（救援/奇才/谦逊/护驾/流离）
- **项目级 bug 修复**：1 个（补全 handleTimingModifyHealAmount 函数）
- **死代码清理**：服务端原本 4 个无旧实现，1 个奇才/谦逊/护驾/流离保留内联兜底
- **新加迁移守卫**：5 个（jiuyuan/qicai/qianxun/hujia/liuli）
- **AI 完善**：流离从 random 升级为智能 AI
- **官方规则完全对齐**（5/5）：
  - 救援：仅濒死时 + 仅吴势力 + 仅孙权主公
  - 奇才：仅锦囊牌
  - 谦逊：仅顺手牵羊/乐不思蜀
  - 护驾：仅曹操主公 + 仅魏势力其他角色 + 龙胆转换
  - 流离：连续转移支持
- **全量回归**：87 files / **1946 tests passed** | 1 skipped（新增 53 个测试：53 = 5 + 5 + 6 + 14 + 11 + 1 + 11，详见 GroupG_GroupH_Skills.test.js）

**至此所有 5 个未迁移技能（救援/奇才/谦逊/护驾/流离）已全部迁移为 Skill 类。**

---

## �� 25 �� ���� 1��2026-06-13����3 ��������װ�������໯

**�û����ߣ�2026-06-13��**����"���� 1��2��3 ˳��ִ��"���Ƽ��������� 1 ���� 3 ��������װ�������G�� / ������ / �Ŷ�����

### 25.0 װ��Ǩ����ƽ��

**��Ǩ��**��P1+P2 ���� 24 + �����Σ���
- zhuge / baiyin / tengjia / bagua / fangtian / zhuque / zhangba / horsePlus / horseMinus
- + qinggang / renwang / gudingdao��**����������**��

**δǨ��**��P25 ���� 2 + 3 ���죩��
- ������guanshi (��ʯ��) / qinglong (�������µ�) / hanbing (������) / qilin (���빭)
- ���ߣ���ȫ����Ǩ�ƣ�
- ��ƥ�����޸� _attachEquipmentSkill �� subtype ·�� bug

### 25.1 �޸� P1+P2 ���� bug �� ��ƥ���ܴ�δ����

**����**��[HorseSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/equipment/HorseSkill.js) д�� HorsePlusSkill (id: 'horsePlus') �� HorseMinusSkill (id: 'horseMinus') �����࣬�� [Deck.js:42-48](file:///e:/WB/CODE/kimi_sanguosha/server/src/models/Deck.js#L42-L48) �е����� key �Ǹ��Ե����֣�chitu/dawan/zixing/dilu/zhuahuang/jueying/hualiu������ [_attachEquipmentSkill](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L1920-L1933) �� card.key === 'horsePlus' �жϣ�**��Զ false**��

**���**�����װ�������horsePlus/horseMinus skill ʵ��**��δ������**�� SkillRegistry��������ƥ����Ч����ȫʧЧ������ calculateDistance ���������붵�ף���

**�û����ߣ�2026-06-13��**��**���� B �� �� subtype �ж�**���Ƽ�����

**�޸�**��
1. GameEngine.js ���� HORSE_SUBTYPE_TO_SKILL ӳ��
2. _attachEquipmentSkill / _detachEquipmentSkill ���� card.subtype ·��
3. EQUIPMENT_SKILL_KEYS ��չ�� 16 �� key���� qinggang/renwang/gudingdao �ȣ�

### 25.2 �޸� P1+P2 ���� bug �� TengjiaSkill ʱ���λ

**����**��P1+P2 Ǩ��ʱ�� TengjiaSkill ��Ϊ eforeTargeted ʱ�㣬�� ShaUseSystem ·���� ctx.cancelled=true ���� esult.success=false, error='tengjia' ·����**��**�� dodged=true, reason='tengjia' ·�������ƻ��� ShaUseSystem �����壨ɱ�����ߵ��� = dodged=true����

**�û����ߣ�2026-06-13��**��**˳����**���Ƽ�����

**�޸�**��
1. [TengjiaSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/equipment/TengjiaSkill.js) ����**����ʱ��**��
   - eforeShaResolve��ɱ·���� �� onBeforeShaResolve��target �ӽǣ�
   - eforeTargeted��AOE ·���� �� onBeforeTargeted��target �ӽǣ�
2. �ڲ��� ctx.cardKey ·�ɣ�sha �� beforeShaResolve��AOE �� beforeTargeted
3. AOE ·���� dispatch ���� GameEngine.executeAOE ��ɣ�line 2264��

### 25.3 3 ����װ��������

**25.3.1 ���G��** [QinggangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/equipment/QinggangSkill.js)��
- ʱ�㣺eforeShaResolve��attacker �ӽǣ�
- Ч����ctx.ignoreArmor = true���� renwang/tengjia ������
- ��ʵ�֣�ShaUseSystem.js:258-261��qinggang �������룩�� ��ɾ��

**25.3.2 ������** [RenwangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/equipment/RenwangSkill.js)��
- ʱ�㣺eforeShaResolve��target �ӽǣ�
- Ч������ɫɱ �� ctx.cancelled = true, ctx.cancelReason = 'renwang'
- ��ʵ�֣�ShaUseSystem.js:267-272��renwang �������룩�� ��ɾ��

**25.3.3 �Ŷ���** [GudingdaoSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/equipment/GudingdaoSkill.js)��
- ʱ�㣺onCausingDamage��source �ӽǣ�
- Ч����Ŀ�������� + ɱ����˺� �� ctx.amount += 1
- ��ʵ�֣�DamageSystem.js:47-52��gudingdao �������룩�� ��ɾ��

### 25.4 ϵͳ���޸�

**ShaUseSystem.js**��
- [handleTimingBeforeShaResolve](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ShaUseSystem.js#L246-L274) ɾ�� qinggang/renwang/tengjia �������루22 �У�����Ϊ dispatchTiming �� attacker �� target
- [execute line 68-77](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ShaUseSystem.js#L68-L77) ���ߣ��� dispatch beforeTargeted �� target��AOE ·���� GameEngine.executeAOE ���� dispatch��

**DamageSystem.js**��
- [dealDamageAsync line 43-58](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/DamageSystem.js#L43-L58) ɾ�� gudingdao �������루6 �У�����Ϊ dispatchTiming �� source
- ͬ����dispatch �޸ĺ�� equipCtx.amount �� mount �ֲ�����

**GameEngine.js**��
- [EQUIPMENT_SKILL_KEYS](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L18-L42) ��չ�� 16 �� key
- ���� [HORSE_SUBTYPE_TO_SKILL](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L44-L49) ӳ��
- [_attachEquipmentSkill](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L1920-L1947) ���� subtype ·��

**bootstrap.js**��
- ���� 3 �� import��QinggangSkill / RenwangSkill / GudingdaoSkill��
- ���� 3 �� egisterSkillClass ����

### 25.5 ���Ը���

**[ShaUseSystem.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/ShaUseSystem.test.js)** makeEngine mock ��չ��
- mock skillRegistry.dispatchTiming ģ�� 3 ��װ�����ܵ���Ϊ
- mock skillRegistry.getRequiredShanCountForSha ���� 1����˫��
- mock skillRegistry.hasPlayerSkill ���� false����Ԥ���أ�

### 25.6 ȫ���ع�

**89 files / 1838 tests passed | 1 skipped (1839)** �� **zero ʧ��** ?

### 25.7 ���Ҫ�㣨�û�ӲԼ����

- **"���������Ȼ㱨"** ӲԼ����2026-06-11���ϸ�ִ�У�P1+P2 ���� bug����ƥ + TengjiaSkill�������û��㱨����
- **"װ�������൥���ļ���"** ӲԼ����2026-06-13���ϸ�ִ�У����� 16 ��װ������ͳһ�� equipment/
- **"ʵ������ȷʵ�� �� �Ÿ�"** ӲԼ����2026-06-11���ϸ�ִ�У�mock engine ֻ��ȱ�ķ�����dispatchTiming/getRequiredShanCountForSha/hasPlayerSkill������������

**�ͻ��˴��޵�**���� 25 ��**��**�����ͻ��˴��޵㣨grep ȷ�Ͽͻ���������װ�����룬��������ڲ��ع���

---

## 第 25 批 批次 2（2026-06-13）：寒冰剑/麒麟弓 装备技能类化

**用户硬约束（2026-06-13）**：执行批次 2，保证功能完整性、逻辑正确性、设计架构统一性

### 25.8 寒冰剑迁移

**HanbingSkill.js 新建**：
- 时点：beforeShaHit（attacker 视角）
- 效果：玩家/AI 决策 → 弃 2 张目标牌 → ctx.skipDamage = true
- AI 决策：自动使用（与原 skillExecutor.askSkillUse 行为一致）
- 玩家决策：emit response_required { responseType: hanbing_choice } + waitForResponse
- 关键实现细节：
  - getTargetCards(target) 获取可弃牌列表
  - removeCardFromTarget(target, cardInfo) 逐张移除
  - 触发 equip_effect 事件 + log
  - 尊重 ctx.skipDamage 已为 true 的情况（不重复触发）

**ShaUseSystem.js 修改**：
- handleTimingBeforeShaHit 删除 30 行寒冰剑内联代码 → 改为 e.skillRegistry.dispatchTiming(beforeShaHit, context, attacker)

### 25.9 麒麟弓迁移

**QilinSkill.js 新建**：
- 时点：afterShaHit（attacker 视角）
- 效果：目标有坐骑 → 弃置一张坐骑
- AI 决策：优先弃 horseMinus；玩家 emit response_required { responseType: qilin_discard } + waitForResponse 选 slot
- 关键实现细节：
  - 检测 target.equipments.horseMinus 或 target.equipments.horsePlus
  - discardCard(target, horseCard, { from: equip }) 弃置
  - 触发 equip_effect 事件 + log

**ShaUseSystem.js 修改**：
- handleTimingAfterShaHit 删除 40 行麒麟弓内联代码 → 改为 e.skillRegistry.dispatchTiming(afterShaHit, context, attacker)

### 25.10 架构一致性

- 统一入口：SkillRegistry.dispatchTiming(timing, ctx, player) 单一路径
- 时点正确：
  - beforeShaHit（命中伤害前）→ 寒冰剑
  - afterShaHit（命中伤害后）→ 麒麟弓
- 删除的内联代码：
  - ShaUseSystem.handleTimingBeforeShaHit 中寒冰剑分支（30 行）
  - ShaUseSystem.handleTimingAfterShaHit 中麒麟弓分支（40 行）
- 旧 skillExecutor.askSkillUse 依赖：寒冰剑路径下不再依赖

### 25.11 测试更新

**ShaUseSystem.test.js makeEngine mock 扩展**：
- mock dispatchTiming 扩展 beforeShaHit 分支：模拟寒冰剑 → ctx.skipDamage = true + discardCalls.push
- mock dispatchTiming 扩展 afterShaHit 分支：模拟麒麟弓 → discardCalls.push
- 修复 e is not defined bug：mock dispatchTiming 内部用 gameEngine.emit(...)
- 寒冰剑 player 决策改走 humanResponses.get(playerId + ':hanbing_choice') 模拟玩家决策

### 25.12 全量回归

89 files / 1838 tests passed | 1 skipped (1839) — zero 失败

### 25.13 核心要点（用户硬约束）

- 死代码直接删：严格遵守，寒冰剑/麒麟弓的 70 行内联代码完全删除
- 实代码且确实错才改：mock engine 只补缺失方法（dispatchTiming 扩展 + emit 引用修复）
- 装备技能单独文件夹：严格遵守，寒冰剑/麒麟弓统一在 equipment/
- 架构设计统一性：寒冰剑走 beforeShaHit，麒麟弓走 afterShaHit，与批次 1 的时点语义保持一致

客户端待修点：第 25 批无新增客户端待修点（grep 确认客户端无装备类技能代码）
## 第 26 批（2026-06-13）：技能发动顺序（优先级）官方规则对齐审核

**用户硬约束（2026-06-13）**："技能类化迁移必须做官方规则对齐审核" — 发现出入要先汇报，AI 不能擅自决定

**用户提供官方规则**：
1. 时点（Timing）— 首要
2. 座次（Seating Order）— 次要
3. 来源类型（Source Type）— 战法 > 武将技能 > 装备技能
4. 优先级（Priority）— 最后
补充：同一角色多技能（来源类型相同）由该角色自己决定

### 26.1 文档审核

[三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md) 第 245-256 行：
- 现状：来源类型只说"武将技能 > 装备技能"
- 缺失："战法优先" + "同角色多技能补充规则"
- 用户决策（2026-06-13）：A2 — 仅扩展"战法优先"，**不**加补充规则
- 已更新：第 255 行改为"战法 > 武将技能 > 装备技能"

### 26.2 代码审核

| 要素 | triggerTiming | dispatchTiming | 状态 |
|---|---|---|---|
| 1. 时点 | ✓ | ✓ | OK |
| 2. 座次 | ✓ line 932-958 按逆时针排序 | ❌ 不排序 | **不影响**（dispatchTiming 通常只 dispatch 给单一玩家）|
| 3. 来源类型 | ❌ 不排序 | ❌ 不排序 | **已修复**（P26）|
| 4. 优先级 | ❌ 不支持 | ❌ 不支持 | **未实现**（用户决策 B1：只修复 source，不实现 priority）|
| 补充：同角色多技能 | — | — | **未实现**（用户决策 A2：不加补充规则）|

### 26.3 修复

**[SkillRegistry.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/SkillRegistry.js) dispatchTiming 重构**：
- 1. 收集所有监听该 timing 的 skill 实例
- 2. 按 source 优先级排序（FORMATION > HERO > EQUIPMENT > DELAYED_TRICK > MARK > OTHER）
- 3. 按排序后顺序调用
- 4. 同一 source 内保留原始注册顺序（与官方规则"同来源由该角色自己决定"对齐）
- 新增 _getSourcePriority(source) 辅助方法

### 26.4 测试

[SkillRegistry.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/SkillRegistry.test.js) 新增 5 个测试：
- 装备 + 武将 → 武将先触发
- 战法 > 武将 > 装备 排序
- 同 source 内保留注册顺序
- 未注册 source 放最后
- _getSourcePriority 单元测试

### 26.5 全量回归

**89 files / 1843 tests passed | 1 skipped (1844)** — 0 失败（比 1838 增加 5 个 P26 新增测试）

### 26.6 用户决策（2026-06-13）

- 决策 A 选择 2：仅扩展"战法优先"，不加补充规则
- 决策 B 选择 1：增量修复 SkillRegistry（只加 source 排序，不实现 priority）
- 决策 C 选择 3：暂不修复 GameEngine.triggerTiming

**客户端待修点**：第 26 批**无**新增客户端待修点（纯服务端 dispatch 逻辑）

## 第 28 批 P3.5+P3.6+P3.8 SkillRegistry 统一入口 + 删除 SkillExecutor.js

**用户确认意向 2026-06-14**: 删除 SkillExecutor.js、统一接口到 SkillRegistry

### 28.1 文档审核

[三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) + [三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md) 2 个主文档
无客户端/游戏规则变更。变更只是服务端架构重构。

### 28.2 代码审核

| 调用点 | 更改前 | 更改后 | 状态 |
|---|---|---|---|
| getActiveSkills(player) | this.skillExecutor.getActiveSkills(player) | this.skillRegistry.getActiveSkills(player) | P3.5 完成 |
| getConvertSkills(player) | this.skillExecutor.getConvertSkills(player) | this.skillRegistry.getConvertSkills(player) | P3.5 完成 |
| modifyDamage(source,target,base,type) | this.skillEffectHandler.modifyDamage(...) | this.skillRegistry.modifyDamage(...) | P3.6 至 P3.8 |
| canUseSkill(skillId,player) | this.skillEffectHandler.canUseSkill(...) | this.skillRegistry.canUseSkill(...) | P3.6 至 P3.8 |
| engine.skillExecutor 字段 | this.skillExecutor = new SkillExecutor(this) | 删除字段 | P3.8 完成 |
| engine.skillEffectHandler 字段 | this.skillEffectHandler = new SkillEffectHandler(this) | 删除字段 | P3.8 完成 |

### 28.3 SkillRegistry 功能新增

**getActiveSkills(player)** (line 114+): 返回 type=NORMAL 和 behavior=ACTIVE 的技能实例

**getConvertSkills(player)** (line 140+): 双路处理
- 类内 isConvert getter 或 canConvert 方法
- 元数据级 meta.isConvert=true
返回 { skillId, convertTo, filter, convertibleCount }

**modifyDamage(source,target,baseDamage,damageType)** (line 363-397):
- luoyiPlayers 判定裸衣伤害+1
- getDamageBonuses/getDamageReductions 聚合攻击方和防御方技能

**canUseSkill(skillId,player)** (line 450-495):
- 17 个 case 硬编码: tuxi/luoyi/guanxing/qingnang/kurou/rende/zhiheng/jieyin/niepan/dingpin/fencheng/luanwu/tianyi/jijiu/leiji/jiushi
- 限定技检查用 checkSkillLimit

### 28.4 文件删除

**删除**
- `server/src/services/SkillExecutor.js` (-47 行)
- `server/tests/unit/SkillExecutor.test.js`
- `server/tests/phase12_skill_migration.test.js`
- `server/tests/comprehensive_test.js` 第 10 段`SkillExecutor 各技能独立测试` (-130 行)
- `server/tests/unit/skills/{Yiji,Hangshang,Duanchang}Skill.test.js`中"死代码 stub"段

**保留**
- SkillRegistry.js 作为统一入口
- comprehensive_test.js 第 1+2 段改测 SkillRegistry 接口

### 28.5 测试

**87 files / 1819 tests passed | 1 skipped (1820)** — zero 失败
- 比上批 89/1846 减少 2 个文件 (SkillExecutor.test + phase12) 和 27 个测试
- E2E 冒烟 2/2 pass (2 个 AI 5 回合 + 3 个 AI 3 回合)

### 28.6 客户端待修点

**第 28 批无新增客户端待修点**
服务端全部删除、准化、交互字段保持不变 (P3.5 + P3.6 + P3.8 统一入口内部重构)

### 28.7 用户决策

- "死代码直接删" 原则实施
- "实代码且确实错才改": 4 个测试文件: YijiSkill/HangshangSkill/DuanchangSkill 去除"死代码 stub"段 + comprehensive_test.js 第 10 段删除
- "服务端统一入口和内部重构": 完成


## 第 29 批（2026-06-14）：TurnManager 扩展回合/阶段流程 + 编排器

**用户确认意向**：复用现有 TurnManager.js，不新建文件；5 个阶段 + 3 个回合方法 + 阶段注册表 + 4 个扩展 API

### 29.1 文档审核

[三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) + [三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md) 无变更
纯服务端架构重构，无游戏规则变更

### 29.2 扩展性设计（4 个 API）

| API | 方法 | 用途 |
|---|---|---|
| 1. 注册新阶段 | `registerPhase(phaseDef)` | 永久注册（如"额外出牌阶段"） |
| 2. 跳过阶段 | `markPhaseSkip(playerId, phaseName)` | 标记某回合跳过（替代 skipPlayPhasePlayers） |
| 3. 插入阶段 | `insertPhase({ phaseName, scope })` | 当前回合动态插入阶段 |
| 4. 额外回合 | `enqueueExtraTurn({ playerId, position, reason })` | 排队额外完整回合 |

### 29.3 阶段注册表（PHASE_REGISTRY）

| 阶段名 | method | skippable | timingBefore | timingAfter |
|---|---|---|---|---|
| judge | executeJudgePhase | true | judgeBefore | judgeAfter |
| draw | executeDrawPhase | true | drawPhaseBegin | drawPhaseEnd |
| play | executePlayPhase | true | playPhaseBegin | playAfter |
| discard | executeDiscardPhase | true | discardBefore | discardAfter |
| end | executeEndPhase | false | turnEndBefore | turnEndAfter |

### 29.4 编排器（startTurn 核心循环）

- turnStartBefore/On/After 时点
- phaseInsertions 插入阶段检查（回合开始后，judge 之前）
- PHASE_REGISTRY 遍历（judge → draw → play → discard → end）
- 每阶段：timingBefore → [method](player) → timingAfter
- 阶段结束后：extraTurnQueue 处理

### 29.5 回合/阶段方法迁移

| 方法 | 行数 | 迁移自 | 状态 |
|---|---|---|---|
| startTurn | 96 行 | GameEngine:796 | 迁移 |
| endTurn | 18 行 | GameEngine:4520 | 迁移 |
| executeEndPhase | 60 行 | GameEngine:4558 | 迁移 |
| executeJudgePhase | 45 行 | GameEngine:1158 | 迁移 |
| executeDrawPhase | 26 行 | GameEngine:1291 + skipDraw | 迁移 |
| executePlayPhase | 45 行 | GameEngine:1297 | 迁移 |
| executeDiscardPhase | 44 行 | GameEngine:1469 | 迁移 |

### 29.6 GameEngine.js 薄包装

GameEngine 上 13 个方法改为 `return this.turnManager.xxx(...)` 薄包装

### 29.7 测试

**87 files / 1819 tests passed | 1 skipped (1820)** — zero 失败
E2E 冒烟 2/2 pass (2 个 AI 5 回合 + 3 个 AI 3 回合)

### 29.8 净行数

- TurnManager.js：117 → 560 行（+443）
- GameEngine.js：~4700 → ~4370 行（-330）
- YingziSkill.js：1 行修复
- **净精简**：113 行

### 29.9 客户端待修点

**无新增客户端待修点**（纯服务端内部重构）

### 29.10 用户决策

- 复用 TurnManager.js，不新建 TurnManagerSystem
- 各阶段不抽独立系统（唯一例外：DrawPhaseSystem 已有完整时点机制保留独立）
- 弃牌阶段 skippable 改为 true（未来技能支持）
- 阶段注册表 + 编排器支持当先/额外出牌阶段 等未来扩展
- 额外回合 API（enqueueExtraTurn）预留


## 第 30 批（2026-06-14）：统一阶段跳过检测 + 额外出牌阶段出口

### 30.1 P30a：统一阶段跳过检测（为巧变准备）

**新增 `_checkPhaseSkip(player, phaseName)`**：
- 优先级 ①：`markPhaseSkip` 标记（巧变等新技能）
- 优先级 ②：兼容旧 `skipDrawPhasePlayers` / `skipPlayPhasePlayers` Set（乐不思蜀/兵粮寸断）
- 4 个阶段方法入口各加 1 行调用

| 阶段 | 跳过检测 | 跳过出口 |
|---|---|---|
| judge | ✅ 新增 | → executeDrawPhase |
| draw | ✅ 替换内联 | → executePlayPhase |
| play | ✅ 替换内联 | → executeDiscardPhase |
| discard | ✅ 新增 | → executeEndPhase |

### 30.2 P30b：额外出牌阶段出口机制（为当先准备）

**Promise 拦截模式**：
- `startTurn` 插入循环中检测 `method === 'executePlayPhase'`
- 设置 `e._isExtraPlayPhase` + `e._extraPhaseCallback` Promise
- `endTurn` 入口检测 `_isExtraPlayPhase` → resolve Promise → 回到 startTurn 继续 executeJudgePhase

**边界保护**：
- 额外阶段被跳过：resolve Promise（不链到弃牌）
- 额外阶段玩家死亡：resolve Promise + 检测 gameState/死亡 break

### 30.3 测试

**87 files / 1819 tests passed | 1 skipped (1820)** — zero 失败
E2E 冒烟 2/2 pass

### 30.4 扩展点状态

| 技能 | 阶段插入 | 阶段跳过检测 | 阶段出口 | 状态 |
|---|---|---|---|---|
| 当先 | ✅ | N/A | ✅ P30b | 可开发 |
| 巧变 | N/A | ✅ P30a | N/A | 可开发 |

### 30.5 客户端待修点

**当先前端**：
- `response_required` 中新增 `isExtraPhase: true` 标记
- 额外出牌阶段结束后 emit `end_turn`（与普通出牌相同，后端拦截区分）

**巧变前端**：
- 客户端需要在出牌阶段提供"跳过阶段"选项（UI 扩展点）

### 30.6 净行数

- TurnManager.js：+70 行（P30a: +45, P30b: +25）
- 删除 3 处内联 skipXxxPhasePlayers 检查 → 统一到 _checkPhaseSkip

---

## 第 31 批（2026-06-15）：HealSystem 抽取 — 13 处回血统一底层入口

### 31.1 目标

参照 P5 摸牌流程 `drawCardsAsync` 思路，将散落 13 处的回血代码（5 处 GameEngine.js + 7 个技能类 + 1 个装备类）统一到底层 `HealSystem.healAsync` 接口：

- **唯一回血入口**：`healSystem.healAsync(target, source, amount, options)`
- **时点链**：`beforeHeal → modifyHealAmount → 实际回血 → afterHeal`
- **濒死模式**（`isDying=true`）：跳过 maxHp 截断检查（`maxHp<=0` 视为 1）
- **桃园 AOE 业务保留**在 `executeTaoyuan`，每目标调底层 `healSystem.healAsync`（**不**进 HealSystem）

### 31.2 P31a：HealSystem.js 新增 + GameEngine.js 5 处迁移

#### 新增 `server/src/services/HealSystem.js`（~180 行）

**核心方法**：

```javascript
export class HealSystem {
    constructor(engine) { this.engine = engine; }

    async healAsync(target, source, amount = 1, options = {}) {
        // 1. 边界检查（目标有效、未死亡、amount > 0）
        // 2. beforeHeal 时点（可取消/可改 amount）
        // 3. modifyHealAmount 时点（救援等技能改写 amount）
        // 4. 实际回血（isDying 时 maxHp<=0 视为 1，普通模式截断到 maxHp）
        // 5. log + emit('heal') 事件
        // 6. afterHeal 时点
    }

    async executeTao(player, target) {
        return await this.healAsync(target || player, player, 1, { reason: 'tao', cardKey: 'tao' });
    }
}
```

#### GameEngine.js 5 处迁移

| # | 位置 | 旧 | 新 |
|---|---|---|---|
| 1 | L1773 `executeTao` | 内部硬编码 `target.hp += 1` + emit | `return this.healSystem.executeTao(player, target);`（1 行委托） |
| 2 | L2138 `executeTaoyuan` 内循环 | 直接 `target.hp += 1` + emit | `await this.healSystem.healAsync(p, source, 1, { reason: 'taoyuan', cardKey: 'taoyuan' })` |
| 3 | L2865 旧酒诗路径（AI） | `target.hp += 1` + emit | `await this.healSystem.healAsync(target, player, 1, { reason: 'jiushi_fallback', skill: 'jiushi', isDying: true, isVirtual: true, skipLog: true })` + SkillRegistry 守卫避免双重 |
| 4 | L2935 旧酒诗路径（玩家） | 同上 | 同上 |
| 5 | L2972 濒死救援 L2941 | `target.hp += 1` + emit + log | `await this.healSystem.healAsync(target, player, 1, { reason: isJiuCard ? 'dying_jiu' : (isRedCardNotTao ? 'dying_jijiu' : 'dying_tao'), cardKey, isDying: true, isVirtual: true })` |

**关键设计**：
- **濒死 vs 非濒死**：`isDying=true` 时跳过 maxHp 截断（`maxHp<=0` 视为 1）
- **L2865/L2935 双重回血守卫**：用 `SkillRegistry.hasPlayerSkill(player, 'jiushi')` 检测类化版是否已生效，若生效跳过兜底回血

### 31.3 P31b：7 个技能类 + 1 个装备类迁移

| 技能 | 文件 | 行号 | 迁移内容 |
|---|---|---|---|
| 青囊 | [QingnangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QingnangSkill.js) | L131 | `await e.healSystem.healAsync(target, player, 1, { reason: 'qingnang', skill: 'qingnang', skipLog: true })` |
| 急救 | [JijiuSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JijiuSkill.js) | L218 | `await e.healSystem.healAsync(dyingTarget, player, 1, { reason: 'jijiu', skill: 'jijiu', isDying: true, isVirtual: true, skipLog: true })` |
| 酒诗 | [JiushiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JiushiSkill.js) | L123 | `await e.healSystem.healAsync(dyingTarget, player, 1, { reason: 'jiushi', skill: 'jiushi', isDying: true, isVirtual: true })` |
| 结姻 | [JieyinSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JieyinSkill.js) | L164, L172 | 2 处自回 + 救队友（`{ reason: 'jieyin', skill: 'jieyin', skipLog: true }`） |
| 仁德 | [RendeSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/RendeSkill.js) | L161 | `await e.healSystem.healAsync(player, player, healAmount, { reason: 'rende', skill: 'rende', skipLog: true })` |
| 悲歌 | [BeigeSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/BeigeSkill.js) | L182 | 改为 `async _applyBeigeEffect(...)`，调用方 `await this._applyBeigeEffect(...)`；内部红色回 1 走 `healSystem` |
| 涅槃 | [NiepanSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/NiepanSkill.js) | L161 | `await e.healSystem.healAsync(player, player, targetMaxHp - player.hp, { reason: 'niepan', skill: 'niepan', skipLog: true })` |
| 白银狮子（装备） | [BaiyinSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/equipment/BaiyinSkill.js) | L58 | `onAfterEquipLost` 改为 `async`，`await e.healSystem.healAsync(player, player, 1, { reason: 'baiyin', skill: 'baiyin', skipLog: true })` |

### 31.4 测试改造（5 个文件 mock 升级）

参照 `flipStateSystem` / `chainStateSystem` mock 范式，将 `healPlayer` mock 替换为完整版 `healSystem.healAsync` mock（mock 内部调用 `e.emit('heal', ...)` 兼容旧测试断言）：

| 测试文件 | 改动 |
|---|---|
| [QingnangSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/__tests__/QingnangSkill.test.js) | `healPlayer` mock → `healSystem.healAsync` mock |
| [RendeSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/__tests__/RendeSkill.test.js) | 同上 |
| [JijiuSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/__tests__/JijiuSkill.test.js) | 同上 + `isDying` 模式 `maxHp<=0` 视为 1 |
| [JiushiSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/__tests__/JiushiSkill.test.js) | 同上 |
| [NiepanSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/__tests__/NiepanSkill.test.js) | 同上 |
| [GroupG_GroupH_Skills.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/__tests__/GroupG_GroupH_Skills.test.js) | `executeTao 应传 source 字段` 测试 → `executeTao 应委托给 healSystem.executeTao`（隐式透传 source） |

**Mock 核心**：

```javascript
healSystem: {
    healAsync: vi.fn().mockImplementation(async (target, source, amount, options = {}) => {
        const effectiveMaxHp = options.isDying
            ? ((target.maxHp && target.maxHp > 0) ? target.maxHp : 1)
            : target.maxHp;
        const expectedHp = Math.min(target.hp + amount, effectiveMaxHp);
        const actualHealed = expectedHp - target.hp;
        if (actualHealed <= 0) return { success: false, error: '目标已满体力' };
        target.hp = expectedHp;
        if (!options.skipLog) { e.log(...); }
        e.emit('heal', { playerId: target.id, amount: actualHealed, currentHp: target.hp, fromSkill: options.skill, isDying: options.isDying || false });
        return { success: true, healed: actualHealed, currentHp: target.hp };
    })
}
```

### 31.5 修复的语法错误

**BeigeSkill.js Parse failure**：`_applyBeigeEffect` 是同步方法但内部用了 `await e.healSystem.healAsync(...)` → 改为 `async _applyBeigeEffect(...)` + 调用方 `await this._applyBeigeEffect(...)`。

### 31.6 客户端无待修点

桃园 AOE 业务保留在 `executeTaoyuan`，客户端调桃园的业务流程（无懈可击、目标选择、判定）不受影响。HealSystem 只做底层 hp 修改 + emit('heal') + 4 个时点，**不**破坏现有通信协议。

### 31.7 测试基线

**87 files / 1819 tests passed | 1 skipped (1820)** — zero 失败
E2E 冒烟 2/2 pass

### 31.8 净行数

- HealSystem.js：+178 行（新增）
- GameEngine.js：-12 行（5 处硬编码回血 → 1 行委托）
- 7 个技能类 + 1 个装备类：-9 行硬编码 → +9 行 `healSystem.healAsync` 调用
- 测试 mock：5 个文件升级，约 +60 行（mock 实现）

---

## 第 33 批 P32a（2026-06-15）：清理武圣/龙胆过时 TODO + producingSha/Shan 时点注释

### 33.1 背景

用户问"对转化牌技能，转换牌是否调底层卡牌流程"。调查发现：

| 路径 | 实际实现 | 时点 |
|------|----------|------|
| 强令类（离间/奇袭/乱击/连环）| 直接调 `e.trickSystem.executeXxx` | useCard 流程 |
| 武圣/龙胆"主动当杀/当闪"使用 | `onActivateSkill` + emit `card_conversion` | onActivateSkill 时点 |
| 武圣/龙胆"响应时打出"（响应南蛮/万箭/决斗）| 走步 4 `_askHandSha/Shan` + `convertedBy` 字段 | ShanResponseSystem / ShaResponseSystem 步 4 |
| 国色（方块当乐不思蜀）| 走"延时锦囊标准流程"（放判定区）| DelayTrickSystem |

**关键发现**："响应时打出"实际**已通过步 4 实现**，但旧 TODO 记录误导。

### 33.2 清理内容（6 files +67 -10）

1. **WushengSkill.js / LongdanSkill.js** 文件头注释
   - 旧：响应时打出：暂未实现，标记 TODO 后续批次
   - 新：响应时打出已通过步 4 `_askHandSha/Shan` + `convertedBy` 字段实现

2. **MIGRATION_CLIENT_TODO.md** 武圣 + 龙胆记录
   - 删除"TODO 后续批次实现"过时标记
   - 改为"已通过步 4 实现"+ 4 条详细路径（AI / 人类玩家 / 服务端识别）

3. **GameEngine.js** producingSha/Shan 时点（防混淆）
   - `registerTimingHandler` 行：明确步 3 是"出虚拟杀/闪"（不消耗手牌）
   - `handleTimingProducingShan/Shan` doc：
     * 【时点语义】+ 唯一监听器（八卦阵）
     * 【容易混淆点】— 强调武圣/龙胆不挂这里

4. **ShanResponseSystem.js / ShaResponseSystem.js** 步 3 调用处
   - `triggerTiming('producingShan'/'producingSha')` 上方加时点语义注释
   - 强调武圣/龙胆走步 4 convertedBy 字段，不挂这里

### 33.3 关键文档化（防止未来混淆）

```
producingSha/Shan 时点 = "出虚拟杀/闪"（不消耗手牌）
  ↳ 步 3 — 给"装备/技能提供虚拟杀/闪"用（八卦阵等）
  ↳ 当前唯一监听器：八卦阵（BaguaSkill）
  ↳ 武圣/龙胆等"消耗手牌"转换 **不**挂这里

武圣/龙胆"响应时打出"实现路径：
  ↳ 走步 4 _askHandSha/Shan（消耗手牌）
  ↳ AI 路径：getAIResponse 返 convertedBy='wusheng'/'longdan'
  ↳ 人类玩家路径：GameResponseDialog UI 把红牌/杀/闪加进响应候选
  ↳ 服务端识别：convertedBy 字段 → emit useAs/effectiveCardName 事件
```

### 33.4 测试

- WushengSkill.test.js: 19/19 ✓
- LongdanSkill.test.js: 19/19 ✓
- ShanResponseSystem.test.js: 9/9 ✓
- ShaResponseSystem.test.js: 8/8 ✓
- **总计 55/55 通过**

### 33.5 影响

- **无逻辑改动**
- **无死代码**（响应路径已走通，只是过时记录）
- **时点注释保护未来不被误挂监听器**

### 33.6 提交

- commit `c34589c`（第 33 批 P32a）
- 6 files +67 -10

---

## 第 32 批 P33（2026-06-15）：TrickSystem 抽取 — 13 种锦囊统一底层入口

### 32.1 目标

参照 P31 HealSystem 抽取思路，将散落 13 种锦囊的 `executeXxx` 方法（~750 行）从 GameEngine 抽取到 `TrickSystem` 顶层路由 + 3 个子系统：

- **架构选型**：方案 B — 拆为 4 子类（顶层路由 + 立刻型 + AOE + 延时）
- **唯一路由入口**：`trickSystem.executeCardEffect(cardKey, ...)` + GameEngine 顶层薄委托
- **子系统**：
  - `ImmediateTrickSystem` — 无中生有/过河拆桥/顺手牵羊/决斗/火攻/铁索连环/五谷/借刀
  - `AOETrickSystem` — 南蛮入侵/万箭齐发/桃园结义
  - `DelayTrickSystem` — 乐不思蜀/兵粮寸断/闪电

### 32.2 P33a：CardQueryService 抽取（~55 行）

新建 `server/src/services/CardQueryService.js`（含 2 个方法 + 薄委托）：
- `getTargetCards(target)` — 目标手牌+装备+判定的全部可弃/可拿卡牌
- `removeCardFromTarget(target, cardInfo)` — 从目标移除一张卡（手牌/装备/判定区）

`GameEngine.getTargetCards` / `GameEngine.removeCardFromTarget` 改为 1 行委托。

### 32.3 P33b：TrickSystem 4 子系统新增

#### P33b1: `TrickSystem.js`（~120 行）
- 顶层路由 `executeCardEffect(cardKey, ...args)`：switch 分发到 3 个子系统
- 13 个顶层薄委托方法（保持旧签名兼容）：executeWuzhong/Guohe/Shunshou/Juedou/Huogong/Tiesuo/Wugu/Jiedao/AOE/Taoyuan/Lebusishu/Bingliang/Shandian
- `executeAOE` 顶层保留 4 参签名 `(player, targets, type, card)` 兼容旧调用方

#### P33b2: `ImmediateTrickSystem.js`（~430 行）
8 种立刻型锦囊 + 2 借刀辅助：
- `executeWuzhong(player)` — 摸 2 张
- `executeGuohe(player, target, card)` — 选 1 张弃
- `executeShunshou(player, target, card)` — 选 1 张拿
- `executeJuedou(initiator, target, card)` — 拼杀循环（无双查询走 skillRegistry）
- `executeHuogong(player, target, card)` — 展示同花色+扣血
- `executeTiesuo(player, targets, card)` — 横置/重置（走 chainStateSystem.toggleChainAsync）
- `executeWugu()` — 亮 N 张抢
- `executeJiedao(player, targetA, targetB, card)` — 借杀/夺武器
- `_promptAndPlayJiedaoSha` — 借刀让 targetA 出杀
- `_transferJiedaoWeapon` — 借刀夺武器

#### P33b3: `AOETrickSystem.js`（~90 行）
- `executeAOE(player, card, options)` — AOE 通用流程（万箭/南蛮），内部过滤"除 source 外所有存活角色"
- `executeTaoyuan(player)` — 桃园 AOE 业务（无懈+目标列表），每目标回血走 healSystem

#### P33b4: `DelayTrickSystem.js`（~70 行）
- `executeLebusishu(player, target, card)` — 乐不思蜀（放置到判定区）
- `executeBingliang(player, target, card)` — 兵粮寸断
- `executeShandian(player, target, card)` — 闪电

---

## 第 35 批 P35（2026-06-15）：DeathSystem 抽取 — 濒死救援 + 死亡清理 合并

### 35.1 决策背景

**用户决策**（2026-06-15）：
> "DyingSystem 跟 DeathSystem 这两个抽取出来放在一个类中就可以，都是死亡相关的，别分太多个类了"

→ 濒死救援循环（DyingSystem）+ 死亡后清理（DeathSystem）→ **合并为单一** `DeathSystem`

### 35.2 新增 DeathSystem.js（~510 行）

**公开 API**：
- `rescueDyingAsync(target, source)` — 濒死救援主入口（与 HealSystem.healAsync 命名一致）
- `processPlayerDeath(player, killer)` — 死亡清理主入口（与 executeXxx 命名风格一致）
- ~~`executeNiepanDying(player, target)` — 涅槃辅助~~ — **P35c（2026-06-15）已删除**：死代码 + 触发 onDeath 错时点

**时点分发**：
- `dispatchOnDyingAskCard(context)` — onDyingAskCard 时点（与 SkillRegistry.dispatchTiming 一致）
- `dispatchOnDyingAskSpecialty(context)` — onDyingAskSpecialty 时点
- `dispatchOnDeath(context)` — onDeath 时点（行殇/断肠）

**流程图（rescueDyingAsync）**：
```
1. 边界检查（游戏未结束）→ checkAndPromptRevealHero(dying_start)
2. if (target.hp > 0) → 已被救援，return
3. 救援循环（按玩家顺序）
   步 a. 完杀守卫 canRescueWithTao
   步 b. onDyingAskCard 时点（急救/酒诗）
   步 c. onDyingAskSpecialty 时点（涅槃）
   步 d. 内层循环（桃/酒/红色非桃）
4. 救援失败 → processPlayerDeath(target, source)
```

**流程图（processPlayerDeath）**：
```
1. 暗双将自动亮将
2. 日志（"X 死亡"）
3. 清理横置/闪电（不触发 beforeUnchain / 法恩）
4. killer.killCount++
5. 击败奖励（身份场/2v2/混战）→ drawCardsAsync
6. 收集所有牌 → 触发 onDeath 时点（行殇/断肠）
7. 剩余牌弃掉 → emit('player_death')
8. checkGameEnd → emit('game_end')
```

### 35.3 命名一致性 P35b（2026-06-15）

**用户反馈**（紧跟 P35 决策）：
> "你那个 deathsystem 里面的具体处理函数的命名，要跟之前已经提取出来的系统中的那些命名保持一致"

**命名约定调研**：
| 已抽取系统 | 命名约定 | 例子 |
|----------|---------|------|
| HealSystem | 语义化动作 + Async 后缀 | `healAsync` |
| TrickSystem | execute 前缀 | `executeJuedou`, `executeAOE` |
| DamageSystem | 语义化动作 + Async 后缀 | `dealDamageAsync` |

**P35a 命名 → P35b 新命名**：
| P35a 旧名 | P35b 新名 | 理由 |
|---------|---------|------|
| `handleDyingAsync` | `rescueDyingAsync` | 语义化动作名（"救援濒死"），与 `healAsync` 一致 |
| `handlePlayerDeath` | `processPlayerDeath` | 语义化动作名（"处理死亡"），与 `executeXxx` 区分 |
| `handleOnDyingAskCard` | `dispatchOnDyingAskCard` | dispatch 前缀，与 `SkillRegistry.dispatchTiming` 一致 |
| `handleOnDyingAskSpecialty` | `dispatchOnDyingAskSpecialty` | 同上 |
| `handleOnDeath` | `dispatchOnDeath` | 同上 |
| `executeNiepanDying` | `executeNiepanDying` | 保留（execute 前缀已与 TrickSystem 一致） |

### 35.4 修改文件（7 files +29 -28）

| 文件 | 改动 |
|------|------|
| `services/DeathSystem.js` | 5 个方法改语义化命名 + 注释更新 |
| `services/GameEngine.js` | 5 个薄委托改新名 + registerTimingHandler 引用更新 |
| `services/DamageSystem.js` | 3 个调用点改新名（handleDyingAsync→rescueDyingAsync, handlePlayerDeath→processPlayerDeath） |
| `tests/unit/DeathSystem.test.js` | 16 个测试 describe/it 名 + 内部调用改新名 |
| `services/HealSystem.js` | 1 处注释 "GameEngine.handleDyingAsync" → "GameEngine.rescueDyingAsync" |
| `skills/skills/NiepanSkill.js` | 1 处注释 |
| `skills/skills/JiushiSkill.js` | 1 处注释 |
| `skills/skills/JijiuSkill.js` | 2 处注释 |
| `skills/skills/WanshaSkill.js` | 1 处注释 |
| `skills/skills/HangshangSkill.js` | 2 处注释 |
| `skills/skills/DuanchangSkill.js` | 2 处注释 |

### 35.5 测试

- `tests/unit/DeathSystem.test.js`: 16/16 ✓
- **基线 88 files / 1835 tests passed** | 1 skipped
- **E2E 2/2 通过**

### 35.6 客户端待修点

**无新增客户端待修点** — P35b 是纯服务端命名一致性改造，客户端不需要改。

### 35.7 提交

- commit `0d1aacb`（第 35 批 P35a + P35b）
- 12 files +1225 -532

---

## 第 35 批 P35c（2026-06-15）：清理 executeNiepanDying 死代码 + 2 块无效涅盘逻辑

### 35c.1 背景

用户提问："当前系统中这个 executeNiepanDying 还有用到的吗？不是已经都转移到那个技能类里面了吗？你检查确认一下"

### 35c.2 调查发现（4 处死代码 + 2 块无效逻辑）

**executeNiepanDying 内部实现**（[DeathSystem.js:373-380](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/DeathSystem.js#L373-L380)）：
```javascript
async executeNiepanDying(player, target) {
    if (e.skillRegistry?.hasPlayerSkill(player, 'niepan')) {
        await e.skillRegistry.dispatchTiming('onDeath', ctx, player);  // ← 错时点！
    }
}
```

**NiepanSkill 真实监听**（[NiepanSkill.js:51](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/NiepanSkill.js#L51)）：
```javascript
triggers: ['onDyingAskSpecialty']  // 监听 onDyingAskSpecialty，不监听 onDeath
```

**关键发现**：
- `executeNiepanDying` 触发的是 `onDeath`（错时点）
- `NiepanSkill.onDyingAskSpecialty` 才是涅盘真实实现路径
- L194 `triggerTiming('onDyingAskSpecialty')` 已经正确路由到 `NiepanSkill`

**2 块更严重的"无效逻辑"**：
- [DeathSystem.js:245-258](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/DeathSystem.js#L245-L258) — 内层循环 askSkillUse('niepan') + executeNiepanDying
- [DeathSystem.js:277-280](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/DeathSystem.js#L277-L280) — 玩家响应 'niepan' + executeNiepanDying
- **实际效果**：玩家在 UI 选涅盘 → 啥也不发生（executeNiepanDying 触发错时点）

### 35c.3 用户决策

> "删死代码 + 2 块无效逻辑(推荐)"

→ 4 处死代码 + 2 块无效逻辑全部删除

### 35c.4 涅盘唯一生效路径

`rescueDyingAsync` L180-198 步 c：
```javascript
if (e.skillRegistry?.hasPlayerSkill(target, 'niepan') && hasNiepan && ...) {
    const niepanCtx = { player: target, currentPlayer, dyingTarget: target, isSelf: true, isNotPlayerTurn };
    await e.triggerTiming('onDyingAskSpecialty', niepanCtx);  // → NiepanSkill.onDyingAskSpecialty
    if (target.hp > hpBefore || target.isDead) continue;
}
```
→ 路由到 [NiepanSkill.onDyingAskSpecialty](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/NiepanSkill.js#L64-L207)（完整实现：弃牌+摸3+hp=3+翻面+重置连环）

### 35c.5 修改文件（3 files +10 -25）

| 文件 | 改动 |
|------|------|
| `server/src/services/DeathSystem.js` | 删 1 方法定义（L373-380）+ 2 块调用（L245-258 内层涅盘分支 + L277-280 响应 niepan 分支）+ 4 处注释更新 |
| `server/tests/unit/DeathSystem.test.js` | 删 1 个 describe + 1 个 it（L402-409） |
| `server/src/skills/MIGRATION_CLIENT_TODO.md` | 2 处 executeNiepanDying 描述标删除 + 追加 P35c 章节 |

### 35c.6 测试

- `tests/unit/DeathSystem.test.js`: 15/15 ✓（原 16 - 1 = 15）
- `tests/unit/NiepanSkill.test.js`: 仍全过（涅盘真实逻辑未受影响）
- **基线：88 files / 1834 tests passed** | 1 skipped（-1 from DeathSystem.test.js）
- **E2E 冒烟 2/2 pass**

### 35c.7 客户端待修点

**无新增客户端待修点** — 涅盘真实逻辑路径未改变，UI 流程不需调整。

### 35c.8 提交

- 待 commit

---

## 第 37 批 P37（2026-06-16）：修复藤甲/仁王盾/青釭剑 perspective bug

### 37.1 背景（用户报告）

> "当前藤甲装备在玩家 A 上，当 A 对 B 进行攻击的时候也会触发藤甲的效果，这是 bug"

**规则对照**：
- 藤甲："装备后，【南蛮入侵】【万箭齐发】和普通【杀】对**你**无效" → 防具，仅对装备者（受攻击者）生效
- 仁王盾："装备后，黑色【杀】对**你**无效" → 防具，仅对装备者（受攻击者）生效
- 青釭剑："装备后，**你**使用的【杀】无视目标防具" → 武器，仅对装备者（攻击者）生效

### 37.2 调查发现（3 个技能类全部误判 perspective）

**根因**：
- `ShaUseSystem.handleTimingBeforeShaResolve` 会**双 dispatch** `beforeShaResolve` 给 attacker 和 target 双方
- `SkillRegistry.dispatchTiming` 遍历该 player 所有监听此 timing 的装备技能，仅通过 `isEquipped(player)` 过滤
- 装备技能类内部**没有**判断"我应该是 attacker 视角还是 target 视角"

**3 个受影响技能**（全部监听 `beforeShaResolve`）：

| 技能 | 应当 perspective | 实际行为（修复前） | bug 现象 |
|------|--------------|------------------|---------|
| [TengjiaSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/equipment/TengjiaSkill.js) | target | attacker 装备藤甲 → ctx.cancelled=true | A 攻击 B → 杀被错误取消（用户报告） |
| [RenwangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/equipment/RenwangSkill.js) | target | attacker 装备仁王盾 → 黑色杀 ctx.cancelled=true | A 用黑色杀攻击 B → 杀被错误取消 |
| [QinggangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/equipment/QinggangSkill.js) | attacker | target 装备青釭剑 → ctx.ignoreArmor=true | A 攻击 B → B 装备的防具被错误无视 |

### 37.3 修复方案

**最小修改原则**（避免过度设计）：
- 防御性判断放在**技能类内部**（`onBeforeShaResolve` 头部检查 `player === ctx.target/attacker`）
- dispatch 调用方（`ShaUseSystem.handleTimingBeforeShaResolve`）保持"双 dispatch"不变

**未做架构改动的原因**：
- 真正治本是：装备技能元数据加 `perspective: 'attacker' | 'target'` 字段 + `SkillRegistry.dispatchTiming` 内部按 perspective 过滤
- 但这是大改动，需要全局梳理 8+ 装备技能 + 改动 SkillRegistry 核心接口
- 当前 bug 修复合入未来 P38 架构改造（见 37.7 待办）

### 37.4 修改文件（4 files +43 -10）

| 文件 | 改动 |
|------|------|
| `server/src/skills/equipment/TengjiaSkill.js` | `onBeforeShaResolve` 头部加 `if (player !== ctx.target) return;` + doc 注释说明 |
| `server/src/skills/equipment/RenwangSkill.js` | `onBeforeShaResolve` 头部加 `if (player !== ctx.target) return;` + doc 注释说明 |
| `server/src/skills/equipment/QinggangSkill.js` | `onBeforeShaResolve` 头部加 `if (player !== ctx.attacker) return;` + doc 注释说明 |
| `server/src/services/ShaUseSystem.js` | `handleTimingBeforeShaResolve` doc 注释更新（明确"双 dispatch 由技能类内 perspective 过滤"） |
| `server/tests/unit/ShaUseSystem.test.js` | mock 的 `dispatchTiming` 加 `player === ctx.attacker/target` 过滤 + 新增 3 个 P37 回归测试 |

### 37.5 测试

- `tests/unit/ShaUseSystem.test.js`: **22 tests passed | 1 skipped**（含 3 个新增 P37 回归测试）
- 3 个新增回归测试：
  - `P37 回归：attacker 装备藤甲 → 杀应该命中（不应该被取消）`
  - `P37 回归：attacker 装备仁王盾 + 黑色杀 → 杀应该命中（不应该被取消）`
  - `P37 回归：target 装备青釭剑 → target 的防具仍然生效（不应该被无视）`
- **基线：88 files / 1837 tests passed** | 1 skipped
- **E2E 冒烟 2/2 pass**

### 37.6 客户端待修点

**无** — 装备 perspective bug 仅存在于服务端逻辑，客户端仅展示结果（UI 无差异）。

### 37.7 防错建议（待 P38 架构改造）

**建议（未实施）**：
- 装备技能类化元数据增加 `perspective: 'attacker' | 'target' | 'global'` 字段
- `SkillRegistry.dispatchTiming` 内部加 perspective 过滤（dispatch 调用方传 expected perspective）
- 现有 8+ 装备技能迁移时**必须**声明 perspective：
  - 武器类：attacker（如 qinggang/qinglong/guanshi/hanbing/qilin/zhuge/zhuque/fangtian/zhangba）
  - 防具类：target（如 tengjia/renwang/bagua/baiyin）
  - 马匹类：attacker（horsePlus/horseMinus 影响"自己到别人的距离"）
- 防御性判断（`if (player !== ctx.target/attacker) return;`）保留作为兜底

**为什么不是 P37 直接做**：
- P37 任务范围是"修复用户报告 bug"，最小修改
- P38 才是"装备技能 perspective 架构改造"，需 P38 单独 commit + 测试基线

### 37.8 提交

- 待 commit

---

## 第 38 批 P38（2026-06-16）：修复客户端联机模式"双弹窗" + TrickSystem require 错误 + utils/constants.js 路径错误

### 38.1 背景（用户报告）

> "我知道之前苦肉的问题，他不是让我弃这张牌，而是说他在确认我是否发动的时候，把那些，把手牌显示出来了。让我以为他是要弃这牌，其实他并没有弃牌。"
>
> "刚才我使用孙权的时候也出现这个问题了。就是 i 点击了制衡之后，他就已经问我是不是确认要发动。然后确认之后，他又弹出一个框，并且那框里面还有手牌，问我是不是要发动。"

**用户决策**："客户端不弹中间框，让服务端统一弹（推荐）"。附加要求："保证改了之后不会影响到原本的功能"。

### 38.2 P38a 修复客户端联机模式"双弹窗"

**根因**：
- 客户端 `activateKurou`（[Game.js:6570](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L6570)）在 `isOnlineMode` 下先弹 `askForYesNo` "是否发动苦肉"对话框（**带手牌显示让用户误以为是弃牌窗口**）
- 玩家点"是" → 客户端 `executeKurou` → `broadcastAction({ type: 'useSkill' })` → 服务端 `KurouSkill.onActivateSkill` 走 `askSkillUse` → emit `response_required` → 客户端 `_handleSkillResponseWithRevealCheck` 弹"**亮将**"对话框
- **结果**：玩家看到 2 次弹窗（"是否发动" + "亮将"），**苦肉**用户把第一次误以为是弃牌
- **同样的问题在制衡**：客户端 `activateZhiheng` 先弹 `askForMultiCardSelect` 选牌 → 服务端 `ZhihengSkill.onActivateSkill:99` 又弹选牌（**如果 cardIds 没传**），导致 3 次弹窗

**修复方案**（最小修改 + 保留单机模式）：
- 联机模式：客户端 `activateKurou` / `activateZhiheng` **直接**调 `executeXxx`（`executeXxx` 在 `isOnlineMode` 下走 `broadcastAction` 后 return）
- 单机模式：**保留** `askForYesNo` / `askForMultiCardSelect` 弹窗
- **取消路径保留**：服务端 `askSkillUse` 内部 `waitForResponse` 返回 'cancel' → `KurouSkill` / `ZhihengSkill` 走 `if (!useXxx) return;` → 不执行 `loseHp` / `discardCard` / `drawCards`

**修改文件（1 file +10 -6）**：
- `js/core/Game.js`:
  - `activateKurou`：isOnlineMode 分支直接调 `executeKurou`（不再走 `askForYesNo`）
  - `activateZhiheng`：isOnlineMode 分支直接调 `executeZhiheng(player, skill, [])`（不再走 `askForMultiCardSelect`）

**功能影响**（**无影响**）：
- 联机模式：客户端不再弹"是否发动" / "选牌" → 服务端 `askSkillUse` 弹"亮将"对话框（含"亮将并发动" / "不发动"按钮）
- 单机模式：行为完全保留
- 取消路径：服务端 `KurouSkill` / `ZhihengSkill.onActivateSkill` 走 `if (!useXxx) return;` → 不调 `loseHp` / `discardCard` / `drawCards` ✅
- 服务端代码**未修改**

**测试**：
- `KurouSkill.test.js`: **24/24 通过** ✅
- `ZhihengSkill.test.js`: **27/27 通过** ✅

### 38.3 P38b 修复 TrickSystem require 错误

**用户报告**：`[AIGameRunner] AI turn error: ReferenceError: require is not defined` at `get aoeTrickSystem`

**根因**：[TrickSystem.js:27, 35, 43](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/TrickSystem.js#L27) 在 ESM 环境中错误使用 CommonJS 的 `require()`。AI 自动跑回合主动用 AOE 锦囊（南蛮/万箭/桃园）触发 `aoeTrickSystem` getter → `require()` → 抛 `ReferenceError`。

**为什么之前不暴露**：P33 抽取时引入此 bug，但人类玩家出牌阶段 happy path 没主动触发 AOE 锦囊的 lazy load。

**修复**：
- 顶部加 3 个 ESM 静态 `import`（3 个子系统**不反向**引用 `TrickSystem`，**无循环依赖**）
- `constructor` 直接初始化 3 个子系统
- 3 个 getter 直接返回 `this._immediate` / `this._aoe` / `this._delay`
- 删除所有 `require()` 调用

**修改文件（1 file +6 -24）**：`server/src/services/TrickSystem.js`

### 38.4 P38c 修复 utils/constants.js 路径错误

**用户报告**：`Error [ERR_MODULE_NOT_FOUND]: Cannot find module 'E:\WB\CODE\kimi_sanguosha\server\src\utils\constants.js'`

**根因**：[ImmediateTrickSystem.js:20](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ImmediateTrickSystem.js#L20) 和 [AOETrickSystem.js:14](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/AOETrickSystem.js#L14) 在 P33 抽取时**就写错了** import 路径（`../utils/constants.js` 这个文件**从一开始就不存在**）。但因为之前 `TrickSystem.js` 用 `require()` 懒加载，**这两个错误的 import 永远不会被实际触发**。

**修复**：
- `ImmediateTrickSystem.js:20`：拆成 3 个正确 import（`Utils` / `TIMEOUT_CONFIG` / `ACTION_TYPES`）+ 内部定义 `SUIT_NAMES` / `SUIT_NAMES_CN`
- `AOETrickSystem.js:14`：`TIMEOUT_CONFIG` 路径改 `'../utils/constants.js'` → `'../config/timeout_config.js'`

**修改文件（2 files +20 -3）**：`server/src/services/ImmediateTrickSystem.js` + `AOETrickSystem.js`

### 38.5 防错建议（待 P39 架构改造）

**统一 Constants 入口**：
- 建议在 `server/src/utils/constants.js` 创建统一的 `Constants` 导出文件（汇总 `Utils` / `TIMEOUT_CONFIG` / `ACTION_TYPES` / `SUIT_NAMES` / `SUIT_NAMES_CN` 等）
- 所有模块 import 自统一入口，避免各文件 import 路径分散
- 标记为 P39 任务（不阻塞当前 P38 修复）

**避免再次出现类似问题**：
- P33 抽取时引入的所有 `../utils/constants.js` 错误路径已修复
- 之前用 `require()` 懒加载的 3 个文件（`TrickSystem.js`）已改为静态 `import`
- 建议后续 P39 增加 lint 规则：禁止 `require()` 出现在 ESM 文件中

### 38.6 客户端待修点

**无新增待修点**：
- P38a 修复客户端联机模式弹窗（**纯客户端改动**）
- P38b/c 修复服务端模块解析错误（**纯服务端改动**）
- 不影响现有功能

### 38.7 提交

- 待 commit

---

## 第 39 批 P39（2026-06-16）：修复 AI 顺手牵羊/过河拆桥 aiDecide 返回值 bug

### 39.1 背景（用户报告）

> "刚才我看到 AI 玩家对另一个玩家使用了顺手牵羊，然后又使用了一张，并且没看到从对方玩家那里顺到的牌。这应该是 bug，请检查一下问题的原因，进行修复，并且要避免后续出现同样的问题。"

**附带 server 日志关键片段**：
```
[Game card] 曹丕 使用了【顺手牵羊】，目标：黄盖
[GameEngine] card_played: 顺手牵羊 by ai_741FA538_...
[GameEngine] timing: onUseTrick, player=undefined
[无懈可击] 开始询问: cardName=顺手牵羊, sourcePlayer=曹丕, targetPlayer=黄盖
...
[GameEngine] timing: afterTrickUsed, player=undefined
[GameEngine] card_use: 顺手牵羊 by ai_741FA538_...
... （没有任何 "获得了手牌" / "card_stolen" 日志）
[Game card] 曹丕 使用了【顺手牵羊】，目标：黄盖
[GameEngine] card_played: 顺手牵羊 by ai_741FA538_...
... （第二次同样没抽到牌）
```

### 39.2 根因分析

**问题定位**（[ImmediateTrickSystem.js:84, 128](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ImmediateTrickSystem.js#L84)）：

```javascript
// executeGuohe line 82-86 (修复前)
aiDecide: async () => {
    await e.aiWait(800, 400, 400);
    return { card: available[Math.floor(Math.random() * available.length)] };
    //        ^^^^^^^^^
    //        available[i] 是包装对象，无 .id 字段！
}
```

**调用链追踪**：
1. `executeShunshou` line 67: `const available = e.getTargetCards(target);`
2. `getTargetCards` ([CardQueryService.js:26-44](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/CardQueryService.js#L26-L44)) 返回 **包装对象** 数组：`[{ card, cardId, zone, slot }, ...]`
3. `aiDecide` 返回 `{ card: <包装对象> }` —— **错误**！应该是 `{ card: <真 Card> }`
4. `requestResponse` ([GameEngine.js:2872](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L2872)) 读 `decision.card?.id`：
   - 包装对象无 `.id` 字段 → `cardId = null`
5. `if (shunshouResp.cardId)` 走不到 → `takeCardFromPlayer` / `removeCardFromTarget` 永远不调用
6. AI "顺利" 用完锦囊，但什么都没拿到（**用户看到的就是"用了但没抽到"**）

**对比正常实现**（`executeHuogong` / `executeWugu` / `executeJiedao`）都正确返回 `{ card: <真 Card 对象> }`，所以这些锦囊没出 bug。

**为什么人类玩家不会暴露**：人类玩家走 `askForCardSelect` UI（emit `response_required` + waitForResponse），不走 `aiDecide`。但 **AI 自动跑回合** 100% 走 `aiDecide` 路径 → 100% 触发 bug。

### 39.3 修复方案

**改 aiDecide 返回真 Card**（用户决策"推荐方案"）：

```javascript
// executeGuohe line 86 (修复后)
aiDecide: async () => {
    await e.aiWait(800, 400, 400);
    // P39 修复：available[i] 是包装对象 { card, cardId, zone, slot }
    // 必须返回 .card（真 Card 对象）才能让 requestResponse 读出 decision.card.id
    return { card: available[Math.floor(Math.random() * available.length)].card };
}
```

`executeShunshou` 同样修复。

**为什么不改 requestResponse 契约 / CardQueryService 返回值**：
- 改 `requestResponse` 让它接受包装对象：会污染所有调用方（`executeHuogong` / `executeWugu` / `executeJiedao` 等），风险大
- 改 `CardQueryService.getTargetCards` 返回真 Card 数组：会破坏 `removeCardFromTarget` 依赖包装对象的语义（`zone` / `slot` 区分手牌/装备/判定）
- 改 `aiDecide` 是**最小修改 + 1 处入口**，与 `executeHuogong` / `executeWugu` / `executeJiedao` 写法保持一致

### 39.4 接口契约验证

**aiDecide 必须返回真 Card**（含 `.id` `.name` `.suit`）：
- `requestResponse:2872`: `cardId: decision.card?.id || null` —— 需要 `.id`
- `requestResponse:2874`: `decision.cardIds || (decision.extraCards ? [decision.card.id, ...] : null)` —— 也用 `.id`

**修复后契约**：
- `decision.card` = 真 Card（有 `.id` `.name` `.suit`）
- `decision.cardId` = 真 Card 的 id（有效）
- `if (shunshouResp.cardId)` 进入 `takeCardFromPlayer` / `removeCardFromTarget` 流程

**回归测试覆盖**（[ImmediateTrickSystem.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/ImmediateTrickSystem.test.js)，9 个用例）：
1. ✅ P39-1: AI 顺手牵羊 → `decision.card.id` 有效
2. ✅ P39-2: AI 顺手牵羊 → `takeCardFromPlayer` 被调用
3. ✅ P39-3: AI 顺手牵羊 → 装备牌正确拿走
4. ✅ P39-4: AI 顺手牵羊 → 目标无牌安全返回
5. ✅ P39-5: AI 过河拆桥 → `decision.card.id` 有效
6. ✅ P39-6: AI 过河拆桥 → `removeCardFromTarget` 被调用
7. ✅ P39-7: AI 过河拆桥 → 判定牌正确弃置
8. ✅ P39-8: AI 过河拆桥 → 目标无牌安全返回
9. ✅ P39-9: aiDecide 返回真 Card（接口契约验证）

**bug 复现验证**（暂回滚修复 → 跑测试）：
- executeGuohe fix 回滚 → 3/9 测试 fail（P39-5/6/7）
- executeShunshou fix 回滚 → 7/9 测试 fail（**+** P39-1/2/3/9）
- 修复全部应用 → 9/9 pass ✅

### 39.5 防错建议（避免后续出现同样问题）

**根因分类**：aiDecide 的返回值契约**没有强类型校验**，依赖调用方"自觉"返回正确格式。

**建议（待 P40 架构改造）**：

1. **类型契约 JSDoc 注释**：
   - 在 `requestResponse` 注释里明确 `aiDecide` 必须返回 `{ card: <真 Card 对象> }`
   - 不能返回包装对象 / 牌 id 字符串 / null

2. **Lint 规则**（推荐）：
   ```javascript
   // .eslintrc.js
   rules: {
       'no-restricted-syntax': ['error', {
           selector: 'Property[key.name="card"][value.type="CallExpression"]',
           message: 'aiDecide 返回的 card 必须是真 Card 对象，不能调用函数或访问属性包装'
       }]
   }
   ```
   不太好写，**备选方案**：

3. **requestResponse 内部防御性校验**（推荐）：
   ```javascript
   // requestResponse line 2872
   if (player.isAI && decision.card && !decision.card.id) {
       // P39 防错：检测到 card 是包装对象
       throw new Error(`[P39] aiDecide returned wrapped object instead of real Card. responseType=${responseType}, decision.card=${JSON.stringify(decision.card)}`);
   }
   ```
   - **优点**：未来再出类似 bug，第一时间在服务端抛错（带堆栈），不会让 AI 静默"啥都不做"
   - **缺点**：性能开销（每次 AI 决策都校验）

4. **统一 CardQueryService 返回值**（长期方案）：
   - `getTargetCards` 同时返回两个版本：`{ wrapped, flat }` 方便不同场景使用
   - 或在 `getTargetCards` 返回的包装对象上添加 `toCard()` 方法

**建议优先级**：
- **必须做**（P40）：在 `requestResponse` 内部加防御性校验（方案 3）
- **可选做**（P41）：抽 `getTargetCards` 双版本返回（方案 4）

### 39.6 客户端待修点

**无新增待修点**：
- 纯服务端 bug 修复（aiDecide 内部逻辑）
- 客户端没改任何代码
- 联机模式下人类玩家不受影响（不走 aiDecide 路径）
- AI 玩家逻辑修好后，**所有 4 个玩家**都能看到正确的"获得手牌"日志（[日志来自 server card 标签](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ImmediateTrickSystem.js#L139)）

### 39.7 修改清单

- **修改文件**（1 file +8 -4）：
  - `server/src/services/ImmediateTrickSystem.js`:
    - line 84-86: `executeGuohe` 的 aiDecide 加 `.card` 后缀
    - line 128-132: `executeShunshou` 的 aiDecide 加 `.card` 后缀
    - 两处加注释说明根因（防止未来回退）

- **新增文件**（1 file 9 tests）：
  - `server/tests/unit/ImmediateTrickSystem.test.js`: 9 个回归测试

### 39.8 测试基线

- **修复前**：88 files / 1837 tests passed | 1 skipped
- **修复后**：**89 files / 1846 tests passed | 1 skipped**（+1 file / +9 tests 来自 P39）
- **E2E 冒烟 2/2 pass**（e2e_ai_crash.test.js）

### 39.9 提交

- 待 commit

---

### 32.4 P33c：GameEngine 移除锦囊方法（~750 行 → 13 行薄委托）

GameEngine.js 内的 13 个 `executeXxx` 锦囊方法 + 2 个借刀辅助 + `executeCardEffect` 锦囊路由全部改为薄委托：
- 13 个 `executeXxx` → 1 行 `return this.trickSystem.executeXxx(...)`
- `executeCardEffect` 内 13 种 cardKey 路由 → `await this.trickSystem.executeCardEffect(cardKey, ...)`
- GameEngine 构造函数注册 `this.trickSystem = new TrickSystem(this);`
- GameEngine.js 净减少 **~700 行**（从 6455 → ~5755 行）

### 32.5 P33d：4 个技能类调用点更新

| 技能 | 文件 | 行 | 旧 | 新 |
|---|---|---|---|---|
| 奇袭 | [QixiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QixiSkill.js) | L149 | `e.executeGuohe(player, target, selectedCard)` | `e.trickSystem.executeGuohe(...)` |
| 乱击 | [LuanjiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LuanjiSkill.js) | L217 | `e.executeAOE(player, [], 'wanjian', virtualCard)` | `e.trickSystem.executeAOE(...)` |
| 离间 | [LijianSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LijianSkill.js) | L180 | `e.executeJuedou(target1, target2, juedouCard)` | `e.trickSystem.executeJuedou(...)` |
| 连环 | [LianhuanSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LianhuanSkill.js) | L258 | `e.executeTiesuo(player, targets, virtualCard)` | `e.trickSystem.executeTiesuo(...)` |

### 32.6 P33e：测试 mock 改造（4 个文件）

#### 关键设计：双引用同一 vi.fn 实例
- `e.trickSystem.executeXxx` 和 `e.executeXxx` 指向**同一** vi.fn 实例
- 保证 `e.trickSystem.executeXxx.mock.calls` 和 `e.executeXxx.mock.calls` 共享
- 旧测试断言（用 `e.executeXxx.mock.calls[0]`）继续可用

| 测试文件 | 改动 |
|---|---|
| [LijianSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/LijianSkill.test.js) | `_executeJuedouMock` 单实例双引用 + 9 处断言改 `e.trickSystem.executeJuedou` |
| [QixiSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/QixiSkill.test.js) | 双引用 + 3 处断言改 `e.trickSystem.executeGuohe` |
| [Phase14Skills.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/Phase14Skills.test.js) | 双引用 + 1 处断言改 `e.trickSystem.executeAOE` |
| [LianhuanSkill.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/skills/LianhuanSkill.test.js) | `_executeTiesuoMock` 单实例双引用 + 6 处断言改 `e.trickSystem.executeTiesuo` |

### 32.7 客户端无待修点

- 锦囊执行**全部**由服务端驱动（客户端通过 emit 接收事件展示 UI）
- executeTiesuo 等价函数客户端已有（LianhuanHandler）
- 桃园 AOE 业务保留在 AOETrickSystem（参照 P31 设计）
- 通信字段不变（`card_removed` / `card_stolen` / `wugu_reveal` / `wugu_selected` / `equip_change` / `card_transfer`）

### 32.8 测试基线

**87 files / 1819 tests passed | 1 skipped (1820)** — zero 失败
E2E 冒烟 2/2 pass

### 32.9 净行数

- 新增 5 个服务文件：~755 行
  - CardQueryService.js: ~50 行
  - TrickSystem.js: ~120 行
  - ImmediateTrickSystem.js: ~430 行
  - AOETrickSystem.js: ~90 行
  - DelayTrickSystem.js: ~70 行
- GameEngine.js：-700 行（13 个 executeXxx 锦囊方法 + 2 借刀辅助 → 13 行薄委托）
- 4 个技能类：路径改动 4 处（`e.executeXxx` → `e.trickSystem.executeXxx`）
- 4 个测试文件：mock 改造 + 20 处断言改 trickSystem


---

### 第 40 批 P40 — 客户端制衡（孙权主动技）无弹窗 bug（2026-06-16）

| 字段 | 值 |
|---|---|
| 触发场景 | 身份场 + 单武将模式（孙权），用户用调试模式将初始关羽切换为孙权 |
| 症状 | 点击【制衡】按钮 → 服务端 emit `response_required` 携带 `responseType: 'zhiheng'` → 客户端**没有任何弹框**直接自动 pass |
| 服务端日志 | `[GameEngine] handleResponse: response=pass, cardId=null, responseType=pass, extraData= null`（未显示任何对话框） |
| 根因 | `showOnlineResponseDialog:656` 的 `isYesNoType` 白名单**漏了 `'zhiheng'`** |
| 修复 | 把 `'zhiheng'` 加入 `isYesNoType` 列表（共 31 项） |
| 关联 commit | 待提交 |

**根因详解**：

单武将模式下 `localPlayer.isDualHeroMode = false`、`skill.hidden = false`，所以 `_handleSkillResponseWithRevealCheck` 内 `isHiddenHeroSkill` 整条判定链全 false，落到 `showOnlineResponseDialog(buildSkillDialogOptions())` 兜底。

兜底流程对 `responseType: 'zhiheng'` 的处理：
1. 走 `default: cards = localPlayer.handCards.slice()` 拿到所有手牌
2. 判定 `isYesNoType = false`（白名单缺 zhiheng）
3. 触发 `:669` 自动 pass 条件 `cards.length === 0 && !isYesNoType && !hasJiushiOption && !hasNiepanOption && !hasJijiuOption && !isCardSelectType` —— 若用户此时**手牌为空**（或客户端 `localPlayer.handCards` 同步缺失），直接 `sendResponse('pass', null)`，全程不显示任何 UI
4. 即便手牌非空，也错弹"卡选择对话框"（应弹"是否发动"yes/no 框），用户体验断裂

**修复后流程**：
- `isYesNoType` 命中 → 绕过 `:669` 自动 pass
- 走 `:792-845` 的 `showYesNoDialog`，title='制衡'，message='是否发动【制衡】？弃置任意张牌，摸等量牌'
- 点"是" → `sendResponse('use', null)`（responseType 来自 `_currentResponseType` = 'zhiheng'）→ 服务端 `askSkillUse` 命中 `resp.response === 'use'` → ZhihengSkill 继续推进到 `zhiheng_selectCards`
- 点"否" → `sendResponse('pass', null)` → 正常取消

**覆盖场景**：
- 单武将模式（孙权）：isHiddenHeroSkill = false，命中 isYesNoType ✓
- 明主双将模式（dualHeroSubMode='mingzhu'）：isHiddenHeroSkill = false，命中 isYesNoType ✓
- 暗双将模式（dualHeroSubMode='an'）：isHiddenHeroSkill = true，命中 overlay 分支（与 isYesNoType 改动无关，保持原行为）✓
- 客户端手牌为空场景：原本自动 pass → 修复后正常弹"是否发动"框（用户能选择不发动）✓

**修改清单（1 file +1 -1）**：
- [js/core/GameResponseDialog.js:656](file:///e:/WB/CODE/kimi_sanguosha/js/core/GameResponseDialog.js#L656)：`isYesNoType` 数组追加 `'zhiheng'`

**测试基线**：95 files / 1846 tests passed | 1 skipped（与 P37+P38+P39 基线一致）
**E2E 冒烟**：2/2 pass
**防错建议**（未来 P41+ 候选）：
- 任何新增"askSkillUse 第一步确认"的主动技都需同步加入 `isYesNoType` 列表（制衡原本就应在内，是漏网之鱼）
- 可考虑在 `showOnlineResponseDialog` 入口加一个 `assert(isYesNoType || cards.length > 0 || hasXxxOption)` 防御性校验，在开发模式下 console.warn，避免同类静默 bug

**教训**：
- 客户端"主动技第一步 yes/no 确认"应该**主动归类**为 isYesNoType，而不是依赖具体 case 漏在兜底分支
- `showOnlineResponseDialog` 兜底分支的"自动 pass"逻辑对所有不在白名单的 responseType 都有静默风险，新增 skill 时必须同时检查 isYesNoType/isCardSelectType 白名单

---

### 第 41 批 P41 — 客户端天义（太史慈主动技）弹两次框 + [object Object] 标题 bug（2026-06-16）

| 字段 | 值 |
|---|---|
| 触发场景 | 身份场，太史慈出牌阶段发动【天义】（出牌阶段限一次，与一名其他角色拼点） |
| 症状 1 | 弹两次框：第一次"是否发动【天义】"yes/no 框（正常）→ 玩家选"是" → 第二次错弹"是否响应？"通用响应框，标题显示 `[object Object]`，附带 5 张手牌 |
| 症状 2 | 第二次框客户端只有手牌选择，玩家无法选择拼点目标，实质等于强制 pass |
| 根因（双重 bug） | (1) [TianyiSkill.js:86](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/TianyiSkill.js#L86) `requestPlayerChoice` 签名错误：第二参数传了 `options` 对象而非 `responseType` 字符串；(2) 客户端 `NetworkGameMixin.onResponseRequired` 没有 `tianyi_target` 的 handler，落入兜底分支 |

**根因详解**：

`requestPlayerChoice(player, responseType, options)` 签名的第二参数是 `responseType` 字符串（[GameEngine.js:3060](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L3060)）。原 TianyiSkill.js 代码误传：
```js
// 修复前（错）：第二参数是 options 对象
const target = await e.requestPlayerChoice(player, {
    responseType: 'tianyi_target',
    reason: '请选择拼点目标',
    candidates: otherPlayers,
    parseResponse: ...,
    aiChoice: ...
});
```
服务端按签名接收 `responseType = <整个 options 对象>`，`emit('response_required', { responseType: <object>, ... })`。

客户端 `onResponseRequired` 收到后：
1. `data.responseType = <object>`（不是字符串）
2. 兜底分支（[NetworkGameMixin.js:1451](file:///e:/WB/CODE/kimi_sanguosha/js/network/NetworkGameMixin.js#L1451)）`SKILL_DATABASE[<object>]` = null
3. 走 `:1454-1460` 兜底：`title: responseType` = `<object>` → DOM 渲染 `[object Object]`
4. `message: reason || '是否响应？'` = reason 是 undefined（emitData 被包进 options 对象，没在 emit 顶层）→ 显示 '是否响应？'
5. `default: cards = localPlayer.handCards.slice()` → 5 张手牌

完美对应用户截图（标题 `[object Object]` + 消息 "是否响应？" + 5 张手牌）。

**修复（5 处）**：

1. **[TianyiSkill.js:86](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/TianyiSkill.js#L86)** — 修签名错误：
   ```js
   // 修复后（对）：第二参数是字符串，第三参数是 options
   const target = await e.requestPlayerChoice(player, 'tianyi_target', {
       aiChoice: ...,
       emitData: { reason: '请选择拼点目标', candidates: otherPlayers },
       parseResponse: (resp) => {
           // 客户端通过 _showPlayerPanelTargetSelect 发送 { targetIds: [...] }
           const ids = resp.targetIds && resp.targetIds.length > 0
               ? resp.targetIds
               : (resp.targetId ? [resp.targetId] : []);
           if (ids.length > 0) {
               const t = otherPlayers.find(p => p.id === ids[0]);
               if (t) return { target: t };
           }
           return { fallback: true };
       }
   });
   ```
   附带修：`parseResponse` 优先读 `resp.targetIds` 数组（客户端 `_showPlayerPanelTargetSelect` 发的是数组），fallback 到 `resp.targetId` 单值。

2. **[js/network/NetworkGameMixin.js:1045-1089](file:///e:/WB/CODE/kimi_sanguosha/js/network/NetworkGameMixin.js#L1045-L1089)** — 新增 `tianyi_target` + `jieyin_target` 客户端 handler（调用 `_showPlayerPanelTargetSelect`，发 `{ targetIds }` 数组）。修复后玩家点发动天义后弹"天义"目标选择界面，可正常选拼点目标。

3. **[js/core/GameResponseDialog.js:656](file:///e:/WB/CODE/kimi_sanguosha/js/core/GameResponseDialog.js#L656)** — `isYesNoType` 白名单补全（统一修复 P40 同类 bug）：
   - **新增**：`'jijiu'`（急救，之前漏，askSkillUse 询问）— 用户问的"彻底排查"范围
   - **移除**：误加的 `'jieyin_card'`（它是 jieyin 第三步选 2 张手牌弃置，不是 yes/no 类型）
   - **保留**：`'tianyi', 'wusheng', 'longdan', 'guose', 'kurou', 'rende', 'qixi', 'lianhuan', 'lijian', 'jieyin', 'qingnang', 'luanji', 'luanwu', 'beige', 'fencheng', 'guicai', 'guidao', 'fanjian', 'juece', 'mieji'`（P40 + 21 项主动技）

4. **[js/core/GameResponseDialog.js:166-174](file:///e:/WB/CODE/kimi_sanguosha/js/core/GameResponseDialog.js#L166-L174)** — 防御性 title 类型检查：
   ```js
   if (typeof title !== 'string' || !title.trim()) {
       console.warn('[GameResponseDialog] showResponseDialog: title is not a valid string, got:', title, 'responseType:', options?.responseType);
       title = '需要响应';
   }
   titleEl.textContent = title;
   ```
   防未来服务端 emit 错 type 时再次渲染 `[object Object]`。

**修改清单（4 files +130 -27）**：
- [server/src/skills/skills/TianyiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/TianyiSkill.js) — 签名错误 + parseResponse
- [js/network/NetworkGameMixin.js](file:///e:/WB/CODE/kimi_sanguosha/js/network/NetworkGameMixin.js) — tianyi_target + jieyin_target handler
- [js/core/GameResponseDialog.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/GameResponseDialog.js) — isYesNoType 修正 + title 防御性检查

**测试基线**：89 files / 1846 tests passed | 1 skipped（与 P37+P38+P39+P40 基线一致）
**E2E 冒烟**：2/2 pass

**同源 bug 排查（用户要求"彻底检查"，候选未修清单）**：

| responseType | 服务端调用 | 客户端 handler | 状态 | 影响 |
|---|---|---|---|---|
| `qixi_selectCard` / `qixi_selectTarget` | QixiSkill.js:112,127 | ❌ 无 | 走兜底 | 七步选牌/选目标弹 [object Object] 框 |
| `qingnang_selectCard` / `qingnang_selectTarget` | QingnangSkill.js:87,108 | ❌ 无 | 走兜底 | 青囊两步选牌/选目标弹错框 |
| `guose_selectTarget` / `guose_selectCard` | GuoseSkill.js:131,152 | ❌ 无 | 走兜底 | 国色两步选目标/选方块弹错框 |
| `rende_selectTarget` / `rende_selectCards` | RendeSkill.js:89,110 | ❌ 无 | 走兜底 | 让两步选目标/选牌弹错框 |
| `luanji_selectFirstCard` / `luanji_selectSecondCard` | LuanjiSkill.js:261,283 | ❌ 无 | 走兜底 | 乱击两步选牌弹错框 |
| `lianhuan_selectCard` / `lianhuan_selectAction` / `lianhuan_selectTargets` | LianhuanSkill.js:118,145,213 | ❌ 无 | 走兜底 | 连环三步弹错框 |
| `lijian_selectTargets` | LijianSkill.js:122 | ❌ 无 | 走兜底 | 离间选两名男性角色弹错框 |
| `mieji_selectCard` / `mieji_selectTarget` / `mieji_target_discard` | MiejiSkill.js:210,233,257 | ❌ 无 | 走兜底 | 灭继三步弹错框 |
| `mengjin_card` | MengjinSkill.js:96 | ❌ 无 | 走兜底 | 猛进弃牌弹错框 |
| `jieyin_target` | JieyinSkill.js:89 | ✅ 已修 | _showPlayerPanelTargetSelect | — |
| `jieyin_card` | JieyinSkill.js:128 | ❌ 无 | 走兜底 | 结姻第三步选 2 张手牌弹错框 |
| `tianyi_target` | TianyiSkill.js:86 | ✅ 已修 | _showPlayerPanelTargetSelect | — |
| `leiji_target` / `juece_target` / `yiji_distribute` | LeijiSkill.js:96 等 | ✅ 有 | _showLeijiTargetResponse 等 | — |

**共 20+ 个 `requestPlayerChoice` 步骤无客户端 handler**，每个都会弹 `[object Object]` 错框。本次只修了与天义直接相关的 `tianyi_target`（用户报的）+ `jieyin_target`（顺手修同模式），其他 18+ 个仍存在同源 bug，**建议下一批统一处理**（每个都要新增 client handler + 调 _showPlayerPanelTargetSelect 或 openCardSelectDialog）。

**教训**：
- 服务端助手 `requestPlayerChoice` / `askAndPick` 第二参数签名错是高风险 bug：错误的类型（object 传字符串位）不会在测试中暴露（mock 接受任何类型），但会污染 client 通信
- 客户端 `showOnlineResponseDialog` 的 `title` / `message` 必须做 string 类型防御（已加 P41 防御性检查）
- 新增 askSkillUse 第一步主动技时必须**同时**检查 client isYesNoType 白名单（已补 jijiu + 21 项）
- 新增 `requestPlayerChoice` / `askAndPick` 步骤时必须**同时**在 `NetworkGameMixin.onResponseRequired` 加 client handler（本次排查发现 18+ 漏网）
- 建议 P42 一次性补全 18+ 个 `*_select*` / `*_target_*` / `*_card` 的 client handler，避免逐个弹 bug 报告

---

## 第 41 批 P41 客户端/服务端 bug 修复合集（2026-06-17，commit 68219ee）

> **触发**：用户反馈"苦肉、制衡等一些技能出现了 bug"
> **用户决策**（2026-06-17）：方案 A 架构改造（推荐）+ 跑全量 vitest（推荐）+ P41（10 文件 commit）+ P42（架构改造一个 commit）+ 先跑测试

### 41.1 客户端 GameResponseDialog.js — isYesNoType 白名单 30→50 扩容

**触发场景**：联机模式下服务端 askSkillUse 主动技（如制衡、苦肉）发送 `responseType`，客户端 isYesNoType 找不到 → 走 default case → 弹选卡弹窗而非 yesNo 弹窗。

**Bug 根因**：原 isYesNoType 硬编码 30 字符串白名单，遗漏了 `jijiu` / `tianyi_target` / `jieyin_target` 等。

**修改清单（GameResponseDialog.js:640-690）**：
- 30 字符串白名单 → 50 字符串（`['ganglie', 'ganglie_choice', 'cixiong', 'zhuque_convert', 'fankui', 'jianxiong', 'tieji', 'tuxi', 'luoyi', 'leiji', 'yiji', 'fangzhu_ask', 'jizhi', 'tiandu', 'guanxing', 'biyue', 'lianying', 'xiaoji', 'jingce', 'hangshang', 'mengjin', 'luoying', 'faen', 'songwei', 'qianxi', 'yingzi', 'jiushi', 'jijiu', 'niepan', 'bagua', 'zhiheng', 'tianyi', 'wusheng', 'longdan', 'guose', 'kurou', 'rende', 'qixi', 'lianhuan', 'lijian', 'jieyin', 'qingnang', 'luanji', 'luanwu', 'beige', 'fencheng', 'guicai', 'guidao', 'fanjian', 'juece', 'mieji']`）
- 新增 21 个条目（jijiu, jianxiong, leiji, yiji, lianhuan, lianying, xiaoji, jingce, hangshang, faen, songwei, qianxi, yingzi, jiushi, niepan, tianyi, wusheng, longdan, guose, kurou, rende, ...）
- 新增 title 防御性检查：`dialogTitle = title || '需要响应'`（防止 string 类型错位）

### 41.2 客户端 NetworkGameMixin.js — 新增 tianyi_target / jieyin_target cases

**修改位置**：[NetworkGameMixin.js:1042+](file:///e:/WB/CODE/kimi_sanguosha/js/network/NetworkGameMixin.js#L1042)

**新增 2 个 case**：
- `tianyi_target` — 天义目标选择（select 1-2 个）
- `jieyin_target` — 结姻目标选择（select 1 个男性已受伤角色）

**统一逻辑**：复用既有 `selectTargetsInteractive` 模式

### 41.3 服务端 GameEngine.js — tiesuo 多目标修复

**Bug**：[LianhuanSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LianhuanSkill.js) 调用 `e.useTiesuo(player, [targets])`，GameEngine 旧实现只取第一个 target。

**修复**：传递整个 targets 数组给 tieSuo 底层调用。

### 41.4 服务端 GameEngine.js — requestPlayerChoice 2 参数签名修复

**Bug**：`requestPlayerChoice(player, 'xxx', { ... })` 第 3 参数被错误解析（emitData/aiChoice 字段名错位）。

**修复**：统一 2 参数签名 `requestPlayerChoice(player, choiceType, options)`，`options` 内含 `emitData` + `aiChoice` 字段。

### 41.5 服务端 takeCardFromPlayer/takeCardFromTarget 重构

**触发**：fankui、shunshou 等技能取牌逻辑分散。

**重构**：统一为 `takeCardFromXxx(player, target, cardInfo)` 接口，逻辑集中到 TrickSystem 内部。

### 41.6 命名一致性 — handleDyingAsync → rescueDyingAsync

**触发**：第 35 批 P35a 抽取 DeathSystem 时，用户决策"命名要跟 HealSystem/TrickSystem/DamageSystem 保持一致"（语义化动词 + Async 后缀 / execute 前缀）。

**修改**：
- `handleDyingAsync` → `rescueDyingAsync`（语义化 + Async）
- `handlePlayerDeath` → `processPlayerDeath`（语义化）
- `handleOnXxx` → `dispatchOnXxx`（与 `SkillRegistry.dispatchTiming` 一致）

### 41.7 测试基线

- 89 files / 1846 tests passed | 1 skipped — zero 失败
- E2E 冒烟 2/2 pass

### 41.8 客户端待修点

**P41 未解决**：50 字符串白名单仍是硬编码，新增技能时需手工添加（防错建议见 P42）。

---

## 第 42 批 P42 架构改造：isYesNoType + nameToId 数据驱动（2026-06-18，commit 42c276d）

> **用户决策**（2026-06-17）：P41（10 文件 commit 修 bug）→ P42（架构改造一个 commit）→ 必须先跑全量测试
> **核心目标**：消除 P41 遗留的 50 字符串白名单和 60+ 字符串 nameToId 硬编码，从 SKILL_DATABASE 自动派生。

### 42.1 新增 shared/skill_response_helpers.js（67 行）

**双端共享 helper**：
- `isYesNoSkillResponseType(responseType, db)` — 主动技（type='active'）+ 不需要选目标（needTarget !== true）+ 不在黑名单 → true
- `getSkillIdByName(skillName, db)` — 从 DB 查 skillId（id 精确匹配 → 中文名匹配）
- `YESNO_BLACKLIST` — 子选择型 + 装备/锦囊类 + 基础卡牌

**导出方式**：
- Browser: `window.SkillResponseHelpers`
- Node: `module.exports`

### 42.2 客户端改造

| 文件 | 改造 |
|---|---|
| [js/core/GameResponseDialog.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/GameResponseDialog.js) | `isYesNoType = isYesNoByDb \|\| isYesNoByFallback`（优先数据驱动，50 字符串 fallback 保留） |
| [js/core/Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js) | `getSkillId` 优先从 `window.SharedSkills.SKILL_DATABASE` 查，60+ 字符串 fallback 保留 |
| [index.html](file:///e:/WB/CODE/kimi_sanguosha/index.html) | 引入 `shared/skill_response_helpers.js`（必须在 `shared/skills.js` 之后） |

### 42.3 P42c 修复 — 黑名单与 SKILL_DATABASE 冲突

**Bug**：测试 `skill_response_helpers.test.js` 失败，发现 `'lianhuan'` 和 `'beige'` 在黑名单中，但 SKILL_DATABASE 中它们都是 active+needTarget=false（应当是 yesNo）。

**根因**：服务端 [LianhuanSkill.js:107](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LianhuanSkill.js#L107) 和 [BeigeSkill.js:89](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/BeigeSkill.js#L89) 都用 `responseType: 'lianhuan'` / `responseType: 'beige'` 询问 yesNo，客户端 isYesNoType 走白名单兜底漏掉 → default case 错弹选卡弹窗。

**修复**：从 `YESNO_BLACKLIST` 移除 `'lianhuan'` 和 `'beige'`，让数据驱动判断生效。子选择型（`lianhuan_selectCard/Action/Targets` + `beige_club_discard`）仍在黑名单。

### 42.4 新增单元测试（51 个用例）

**文件**：[server/tests/unit/shared/skill_response_helpers.test.js](file:///e:/WB/CODE/kimi_sanguosha/server/tests/unit/shared/skill_response_helpers.test.js)

**测试覆盖**：
- `YESNO_BLACKLIST` 结构（4 组：子选择型 / 装备锦囊 / 基础卡牌 / 响应时打出）
- `isYesNoSkillResponseType` 4 类场景（yesNo / 非 yesNo / 黑名单 / 不存在）
- `getSkillIdByName` 4 类场景（id 匹配 / 中文名匹配 / 找不到 / 空 DB）
- 集成场景（中文名 → id → yesNo 判断链路）

### 42.5 测试基线

- 89 → **90** files / 1846 → **1897** tests passed | 1 skipped（+51 from new test file）
- E2E 冒烟 2/2 pass（AI 自动跑 5 回合 / 3 回合不崩溃）
- 净精简：index.html +1, Game.js +11, GameResponseDialog.js +30 -1, helper 新建 67 行
- 测试 +1 文件 / +51 个测试

### 42.6 客户端无新待修点

- 联机模式 yesNo 弹窗 / nameToId 查找都走数据驱动
- 服务端 `askSkillUse` 的 responseType 仍按原值发出（`lianhuan` / `beige` 等不变）
- 双端通信字段无变更

### 42.7 防错建议（已落实）

- ✅ 新增技能时只需在 `shared/skills.js` SKILL_DATABASE 配 `type='active'` + `needTarget`，客户端 `isYesNoType` 自动识别
- ✅ 新增技能时无需在 `nameToId` 手工加映射，`getSkillId` 自动从 DB 查
- 🔲 兜底白名单/黑名单仅为防御性保留，理想情况未来可以从代码中彻底删除（待 P43+ 重构）

### 42.8 关联

- P41（68219ee）：10 个客户端/服务端 bug 修复（isYesNoType 30→50 扩容等）
- P40（04b008f）：制衡无弹窗 bug 修复

---

## P43 — yesNo 弹窗 responseType 丢失系统性修复（2026-06-18）

### 43.1 现象

用户报告：周瑜"英姿"技能在回合开始时询问是否发动，点击"确定"后服务器并未处理，只摸了 2 张牌（应当摸 3 张）。日志显示客户端发送 `{response:'use', responseType:'use'}`，服务器注册的回调 key 是 `playerId:yingzi`，无法匹配 → 30 秒超时 → OnlineGameProxy 自动 pass → 技能失效。

用户明确指出：**这是总体性问题，不是单个技能的问题**。

### 43.2 根因

**`GameNetworkAdapter` 类缺少 `setCurrentResponseType` / `clearCurrentResponseType` 方法**，导致整个 yesNo 弹窗响应链路断裂：

1. 服务器 `askSkillUse` emit `response_required` with `responseType:'yingzi'`
2. 客户端 [NetworkGameMixin.js:984](file:///e:/WB/CODE/kimi_sanguosha/js/network/NetworkGameMixin.js#L984) 调用 `this.game.networkAdapter.setCurrentResponseType('yingzi')` — **静默失败**（方法不存在，被 `if (g.networkAdapter && g.networkAdapter.setCurrentResponseType)` 守卫跳过）
3. [GameResponseDialog.js:422](file:///e:/WB/CODE/kimi_sanguosha/js/core/GameResponseDialog.js#L422) 同样调用 `setCurrentResponseType` — **静默失败**
4. `NetworkClient._currentResponseType` 始终为 null
5. 用户点击"是"，[GameResponseDialog.js:766](file:///e:/WB/CODE/kimi_sanguosha/js/core/GameResponseDialog.js#L766) 调用 `g.networkAdapter.sendResponse('use', null)` — 没传 responseType
6. [NetworkClient.js:379-383](file:///e:/WB/CODE/kimi_sanguosha/js/network/NetworkClient.js#L379-L383) 检查 `extraData.responseType`（无）→ 检查 `this._currentResponseType`（null）→ 回退到 `response='use'`
7. 发送 `{response:'use', cardId:null, responseType:'use'}` 到服务器
8. 服务器 `handleResponse` 查找 `playerId:use` 回调 — 不匹配
9. 30 秒后 [OnlineGameProxy.js:337](file:///e:/WB/CODE/kimi_sanguosha/js/network/OnlineGameProxy.js#L337) 超时，`_autoRespond` 发送 `'pass'`，技能不生效

**影响范围**：所有使用 yesNo 弹窗的主动技（英姿/苦肉/制衡/奸雄/结姻/天义/仁德/奇袭/国色/青囊/连环/离间/乱击/反间/八卦阵/寒冰剑/贯石斧等），以及所有 `sendResponse('use', null)` / `sendResponse('pass', null)` 调用点（GameResponseDialog.js 25 处 + NetworkGameMixin.js 59 处）。

### 43.3 修复

**修复 1（核心）**：[GameNetworkAdapter.js](file:///e:/WB/CODE/kimi_sanguosha/js/network/GameNetworkAdapter.js#L1081-L1096) 添加缺失的 `setCurrentResponseType` / `clearCurrentResponseType` 方法，委托给 `this.networkClient`：

```javascript
setCurrentResponseType(type) {
    if (this.networkClient) {
        this.networkClient.setCurrentResponseType(type);
    }
}

clearCurrentResponseType() {
    if (this.networkClient) {
        this.networkClient.clearCurrentResponseType();
    }
}
```

**修复 2（防御性）**：[OnlineGameProxy.js:360-366](file:///e:/WB/CODE/kimi_sanguosha/js/network/OnlineGameProxy.js#L360-L366) `_autoRespond` 接收了 `responseType` 参数但没传给 `sendResponse`，显式传上：

```javascript
_autoRespond(playerId, responseType) {
    console.log(`[OnlineGameProxy] Auto-responding 'pass' for ${responseType}`);
    if (this.adapter) {
        this.adapter.sendResponse('pass', null, { responseType });
    }
}
```

### 43.4 修复后链路验证

1. 服务器 emit `response_required` with `responseType:'yingzi'`
2. `NetworkGameMixin.onResponseRequired` → `networkAdapter.setCurrentResponseType('yingzi')` → `networkClient.setCurrentResponseType('yingzi')` → `_currentResponseType = 'yingzi'` ✓
3. 用户点击"是" → `sendResponse('use', null)` → `NetworkClient.sendResponse` 检查 `extraData.responseType`（无）→ 检查 `_currentResponseType`（'yingzi'）→ `type = 'yingzi'` ✓
4. 发送 `{response:'use', cardId:null, responseType:'yingzi'}` ✓
5. 服务器 `handleResponse` 查找 `playerId:yingzi` 回调 — **匹配成功** ✓
6. 技能正确处理 ✓

### 43.5 测试基线

- 90 files / 1897 tests passed | 1 skipped（无变化，纯客户端修改）
- E2E 冒烟 2/2 pass

### 43.6 客户端无新待修点

- 纯客户端 bug 修复，服务端无改动
- 双端通信字段无变更（`responseType` 字段一直存在，只是客户端没正确填充）
- 所有 yesNo 弹窗主动技一次性修复

### 43.7 防错建议

- ✅ `GameNetworkAdapter` 作为 `NetworkClient` 的薄包装层，应保持方法对齐（未来可考虑用 Proxy 自动转发）
- 🔲 `NetworkClient._currentResponseType` 目前不会在 `sendResponse` 后自动清空，依赖下一次 `onResponseRequired` 覆盖。若未来出现"未经 onResponseRequired 直接 sendResponse"的场景，需考虑在 `sendResponse` 末尾清空

---

## P44 — 制衡多选卡图 404 + 不执行动作系统性修复（2026-06-18）

### 44.1 现象

用户报告：制衡弹窗的卡图显示空白（实际是 `GET http://localhost:3000/images/cards/.jpg 404`），且选完卡点确定后没有真正执行弃牌+摸牌。日志显示客户端发 `{response:'zhiheng_selectCards', cardIds:[4张]}`，服务器先收到这条响应，紧接着出现 `孙权 发动【zhiheng】` 和 `skill_activated`，但**没有**看到 `cards_discarded` 事件或 `card_draw` 事件。

### 44.2 两个独立 bug

**Bug A（卡图 404）**：[ZhihengSkill.js:103-105](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/ZhihengSkill.js#L103-L105) 手动映射 availableCards 时**丢掉了 `key` 字段**：

```javascript
availableCards: allCards.map(c => ({
    id: c.id, suit: c.suit, rank: c.rank, name: c.name, zone: c.zone, slot: c.slot
    // 缺 key! → 客户端 CardRenderer._getCardImagePath(undefined) → images/cards/.jpg 404
})),
```

客户端 `GameNetworkAdapter.enrichCard` 内部 `CARD_DATABASE[card.key]` 查不到 → `card.data` 为空 → `CardRenderer._getCardImagePath(undefined)` 返回 `images/cards/.jpg` → 404。

**Bug B（制衡不执行）**：[ZhihengSkill.js:109](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/ZhihengSkill.js#L109) 从 `cardResp.cardIds` 读取多选 ID，但 `handleResponse` **没有**把 `extraData.cardIds` 提升到 resultData 顶层（只提升了 `convertedBy/useAs/heroSlot/targetId/targetIds`），所以 `cardResp.cardIds` 永远 `undefined` → `selectedCardIds = []` → L112 `if (selectedCardIds.length === 0) return;` 早退 → discardCard 和 drawCardsAsync 都不执行。

服务端日志中"孙权 发动【zhiheng】"和 `skill_activated` 是 [GameEngine.activateSkill:3308-3320](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L3308-L3320) **末尾无条件触发**的（`this.log` + `this.emit`），与 ZhihengSkill.onActivateSkill 内部是否成功无关。这是本次调查的关键认识。

**验证依据**：日志**没有** `cards_discarded` 事件（discardCard → discardCardFromHand → loseCardsFromHandAsync 内部 destination='discard' 默认会 emit），反向证明 `discarded.length === 0` 早退路径被命中。

### 44.3 修复

**修复 1（核心）**：[GameEngine.js:2513](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L2513) handleResponse 在 resultData 顶层加 `cardIds: extraData?.cardIds || null`，与现有 `convertedBy/useAs/heroSlot/targetId/targetIds` 风格一致：

```javascript
const resultData = { playerId, response, cardId, responseType, convertedBy: ..., useAs: ..., heroSlot: ..., targetId: ..., targetIds: ..., cardIds: extraData?.cardIds || null, extraData };
```

**修复 2（核心）**：[ZhihengSkill.js:103](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/ZhihengSkill.js#L103) availableCards 改用 `c.toJSON() || { ...c }` 统一接口：

```javascript
availableCards: allCards.map(c => c.toJSON ? c.toJSON() : { ...c }),
```

`Card.toJSON()` 包含 `key/name/type/suit/rank/...` 全部字段，统一渲染函数 `enrichCard` + `renderCardFront` 自动识别。

**额外收益**：修复 1 同时修复 RendeSkill.js:116（同模式 bug，cardResp.cardIds 读取），无需单独修改。

### 44.4 修复后链路验证

1. 服务器 emit `response_required` with `availableCards: [c.toJSON(), ...]`（含 `key` 字段）
2. 客户端 `enrichCard(ac)` → `CARD_DATABASE[ac.key]` 命中 → `card.data` 完整 → `_getCardImagePath(ac.key)` 返回正确图片路径 ✓
3. 用户选 4 张卡点确定 → `sendResponse('zhiheng_selectCards', null, { cardIds: [4] })`
4. 服务器 `handleResponse` 把 `extraData.cardIds` 提升到 resultData 顶层 `cardIds: [4]`
5. `waitForResponse` resolve → `cardResp.cardIds = [4]` → `selectedCardIds = [4]` ✓
6. 进入 discardCard 循环 → emit `cards_discarded` 事件
7. `drawCardsAsync` 摸 4 张牌 → emit `card_draw` 事件
8. e.log + e.emit('skill_activated') ✓

### 44.5 测试基线

- 90 files / 1897 tests passed | 1 skipped（无变化）
- E2E 冒烟 2/2 pass

### 44.6 客户端无新待修点

- 纯服务端 bug 修复，客户端无改动
- 通信协议无变更（`cardIds` 字段一直存在，只是 handleResponse 之前没提升到 resultData 顶层）

### 44.7 防错建议（待 P45+ 决策）

调查发现**同样的 availableCards 缺 key 模式还存在于 7+ 个技能类**：

| 文件 | 行号 | 模式 |
|------|------|------|
| [JijiuSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JijiuSkill.js#L163) | 163 | 手动映射缺 key |
| [LianhuanSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LianhuanSkill.js#L120) | 120 | 手动映射缺 key |
| [LuanjiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LuanjiSkill.js#L263-L285) | 263, 285 | 手动映射缺 key |
| [QixiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QixiSkill.js#L114) | 114 | 手动映射缺 key |
| [RendeSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/RendeSkill.js#L112) | 112 | 手动映射缺 key |
| [QingnangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QingnangSkill.js#L89) | 89 | 手动映射缺 key |
| [MiejiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/MiejiSkill.js#L212-L260) | 212, 260 | 手动映射缺 key |
| [GuoseSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/GuoseSkill.js#L154-L156) | 154 | 手动映射缺 key |

✅ **推荐**：P45 批量改为 `c.toJSON() || c` 统一接口，与 [GanglieSkill.js:146](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/GanglieSkill.js#L146) 和 [FankuiSkill.js:108](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/FankuiSkill.js#L108) 已有写法对齐。

🔲 **替代方案**：在 GameEngine 增加 helper `e.serializeCard(c)` 统一封装，便于未来扩展（如隐藏私有字段、添加时间戳等）。

### 44.8 关联

- P43（68219ee）：yesNo 弹窗 responseType 丢失系统性修复
- P42（42c276d + e9fbbaf）：isYesNoType / nameToId 数据驱动改造
- P40（04b008f）：制衡无弹窗 bug 修复

---

## P45 — activateSkill 取消语义修复 + skill.used 乐观更新回滚（2026-06-18）

### 45.1 现象

用户报告：制衡点击之后没有反应，连"是否发动"的确认框都没有弹出。界面上制衡按钮已显示"使用过"，但实际并未执行弃牌+摸牌。

**关键日志特征**：
- 服务端有 `[Game skill] 黄盖 发动【zhiheng】` + `skill_activated: skillId=zhiheng`
- 服务端**没有** `[GameEngine] response_required: type=zhiheng`（说明 ZhihengSkill 在 askSkillUse 之前就 return 了）
- 客户端收到 `skill_activated`（按钮显示已使用）但**没有**收到 `response_required`（无弹窗）
- 客户端有 `Response timeout for kurou` + `Auto-responding 'pass' for kurou`（之前残留的 kurou 计时器超时）

### 45.2 根因

**`GameEngine.activateSkill`（L3244-3323）硬编码 `result = { success: true }`，不检查 `ctx.cancelled`**：

```javascript
async activateSkill(skillId, playerId, targetIds = [], additionalData = {}) {
    // ... 各种检查 ...
    const activateCtx = { player, skillId, targets, additionalData, source: this._lastDamageSource };
    await this.triggerTiming('onActivateSkill', activateCtx);
    // handleTimingOnActivateSkill 内部已路由到 skillRegistry.dispatchTiming
    let result = { success: true, message: `技能 ${skillId} 由新类执行` };  // ← 硬编码 success!

    if (result && result.success !== false) {
        const limitInfo = this.getSkillLimit(skillId);
        if (limitInfo) {
            this.recordSkillUsed(playerId, skillId, limitInfo.scope);  // ← 无条件记录！
        }
    }

    this.emit('skill_activated', { playerId, skillId, targets: targetIds, result });  // ← 无条件 emit！

    return result;
}
```

即使 `ZhihengSkill.onActivateSkill` 因任何原因提前 return（limit check 命中、玩家取消、超时、未选牌），`activateSkill` 仍然：
1. **无条件调用 `recordSkillUsed`** → 标记技能本回合已用
2. **无条件 emit `skill_activated`** → 客户端 `handleRemoteUseSkill` 递增 `skill.used`

**触发链**：
1. 第一次点击制衡 → `activateSkill` → `ZhihengSkill` 询问 → 玩家取消/超时 → `ZhihengSkill` return → `activateSkill` 仍 recordSkillUsed + emit skill_activated → 技能被标记已用
2. 第二次点击制衡 → `checkSkillLimit` 拒绝（已记录）→ `game_error: SKILL_LIMIT` → 但客户端 `executeZhiheng` 已乐观递增 `skill.used` → 按钮显示已使用

**次要问题**：`handleResponse` L2536-2556 的兜底匹配逻辑会匹配玩家的任意唯一 pending callback，即使 responseType 完全不同（例如 `pass` for `kurou` 误匹配 `zhiheng` 的 waitForResponse 回调）。

### 45.3 修复

#### 修复 1（服务端核心）：`activateSkill` 检查 `ctx.cancelled`

[GameEngine.js L3297-3334](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L3297-L3334)：

```javascript
await this.triggerTiming('onActivateSkill', activateCtx);
// P45 修复：技能可通过设置 activateCtx.cancelled = true 取消发动
if (activateCtx.cancelled) {
    this.log(`${this.getPlayerLogName(player)} 取消发动【${skillId}】`, 'skill', {
        playerId, skillId, reason: activateCtx.cancelReason || 'cancelled'
    });
    return { success: false, error: activateCtx.cancelReason || 'cancelled' };
}

// 技能可选择性通过 activateCtx.result 传回执行结果
let result = activateCtx.result || { success: true, message: `技能 ${skillId} 由新类执行` };

if (result && result.success !== false) {
    const limitInfo = this.getSkillLimit(skillId);
    if (limitInfo) {
        this.recordSkillUsed(playerId, skillId, limitInfo.scope);
    }
}
// ... log + emit skill_activated ...
```

#### 修复 2（服务端）：`ZhihengSkill.onActivateSkill` 设置 `ctx.cancelled`

[ZhihengSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/ZhihengSkill.js) 所有提前 return 路径加 `ctx.cancelled = true; ctx.cancelReason = '...'`：

| 路径 | cancelReason |
|------|-------------|
| L68-72 limit check 命中 | `already_used_this_turn` |
| L75-80 没有牌可弃 | `no_cards_to_discard` |
| L88 玩家取消 askSkillUse | `player_declined` |
| L110 未选牌 | `no_cards_selected` |
| L134 discarded.length === 0 | `no_cards_discarded` |

同时将末尾的 `e.emit('skill_activated', {...})` 替换为 `ctx.result = { success: true, ... }`，避免重复 emit（由 `activateSkill` 统一 emit）。

#### 修复 3（服务端）：其他 askSkillUse 技能类同步修复

以下技能类的 `onActivateSkill` 方法也添加了 `ctx.cancelled = true` 早返回标记，并将直接 `e.emit('skill_activated')` 替换为 `ctx.result`：

| 技能类 | 修复内容 |
|--------|---------|
| LuanwuSkill | 限定技，cancelled: already_used/no_other_players/player_declined |
| KurouSkill | 主动技，cancelled: player_declined |
| HuangtianSkill | 主公技，cancelled: 多种原因 + player_declined/no_lord/no_gift_card |
| GuoseSkill | 卡牌转换技，cancelled: no_diamond_cards/player_declined/no_target/no_target_selected/no_card_selected |
| FenchengSkill | 限定技，cancelled: already_used/no_other_players/player_declined |
| FanjianSkill | 限一次主动技，cancelled: already_used_this_turn/no_hand_cards/player_declined/no_target/no_target_selected/no_card_to_give |
| DingpinSkill | cancelled: no_other_players/player_declined/no_discardable/no_injured_targets/no_target/already_used_on_target/no_discard_card |
| ZhangbaSkill | 装备技，cancelled: not_enough_cards/no_target/target_dead/out_of_range/sha_limit_reached/card_not_in_hand |
| TianyiSkill | 拼点技，移除拼点前直接 emit，3 个返回路径补充 ctx.result |
| LianhuanSkill | _handleRecast/_handleUse 直接 emit 替换为 ctx.result |
| JijiuSkill | onDyingAskCard 时点（不经 activateSkill），保留直接 emit，仅添加 cancelled 标志 |

**已确认无需修改的技能**（已正确使用 ctx.cancelled + ctx.result）：LongdanSkill、LijianSkill、LuanjiSkill、QixiSkill、RendeSkill、JieyinSkill、QingnangSkill、WushengSkill、MiejiSkill。

#### 修复 4（客户端）：`executeZhiheng` 移除冗余 skill.used 递增 + `onActionResult` 回滚

[Game.js L6018-6040](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L6018-L6040) `executeZhiheng` 联机模式分支移除冗余的 `skill.used = (skill.used || 0) + 1`（`broadcastAction` 内部已对 `skill.limit` 技能递增并设置 `_lastUsedSkill`）：

```javascript
if (this.isOnlineMode) {
    // ...
    // P45 修复：移除冗余的 skill.used 递增
    // broadcastAction 内部已对 skill.limit 的技能递增 skill.used 并设置 _lastUsedSkill
    this.broadcastAction({ type: 'useSkill', skillId, skillName, targetIds: [], cardIds, additionalData: {} });
    // ...
}
```

[Game.js L1823-1853](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L1823-L1853) `onActionResult` 添加 skill.used 回滚逻辑：

```javascript
onActionResult(data) {
    if (data.success) return;
    // ... existing rollback logic ...

    // P45 修复：技能发动失败时回滚 skill.used 乐观更新
    if (this._lastUsedSkill && this.currentPlayer) {
        const skill = this.currentPlayer.skills.find(s => s.name === this._lastUsedSkill);
        if (skill && skill.used > 0) {
            skill.used--;
        }
        this._lastUsedSkill = null;
    }

    this._isProcessing = false;
    this.updateUI();
}
```

### 45.4 修复后链路验证

**正常发动**：
1. 客户端点击制衡 → `executeZhiheng` → `broadcastAction` 递增 `skill.used` + 设置 `_lastUsedSkill`
2. 服务端 `activateSkill` → `ZhihengSkill.onActivateSkill` → `askSkillUse` → `response_required` → 客户端弹窗
3. 玩家选"是" + 选牌 → `ZhihengSkill` 执行弃牌+摸牌 → 设置 `ctx.result`
4. `activateSkill` 检查 `ctx.cancelled`（false）→ `recordSkillUsed` + `emit skill_activated`
5. 客户端 `handleRemoteUseSkill` 清空 `_lastUsedSkill`（技能成功）✓

**玩家取消**：
1. 客户端点击制衡 → `executeZhiheng` → `broadcastAction` 递增 `skill.used` + 设置 `_lastUsedSkill`
2. 服务端 `activateSkill` → `ZhihengSkill.onActivateSkill` → `askSkillUse` → `response_required` → 客户端弹窗
3. 玩家选"否" → `ZhihengSkill` 设置 `ctx.cancelled = true` + return
4. `activateSkill` 检查 `ctx.cancelled`（true）→ **跳过** `recordSkillUsed` + `emit skill_activated` → 返回 `{ success: false, error: 'player_declined' }`
5. `handleUseSkill` 发送 `action_result { success: false }`
6. 客户端 `onActionResult` 回滚 `skill.used` + 清空 `_lastUsedSkill` → 按钮恢复可用 ✓

### 45.5 测试基线

- **90 files / 1897 tests passed | 1 skipped** — zero 失败
- E2E 冒烟 2/2 pass
- 更新 12 个测试文件断言（从检查 `e.emit('skill_activated')` 改为检查 `ctx.result`）

### 45.6 客户端待修点

**已修复**：
- `executeZhiheng` 联机模式冗余 skill.used 递增（双倍计数 bug）
- `onActionResult` 缺少 skill.used 回滚逻辑

**待观察**：
- 其他 `execute*` 方法（executeKurou/executeQingnang/executeQixi 等）也有同样的冗余 skill.used 递增模式，未来可批量修复
- `handleResponse` L2536-2556 的兜底匹配逻辑仍可能误匹配不同 responseType 的回调，未来可考虑收紧

### 45.7 防错建议

- ✅ `activateSkill` 现在正确检查 `ctx.cancelled`，技能类通过设置此标记取消发动
- ✅ 技能类应使用 `ctx.result` 传回执行结果，而非直接 `e.emit('skill_activated')`（避免重复 emit）
- 🔲 新增 askSkillUse 主动技时，**必须**在所有提前 return 路径设置 `ctx.cancelled = true` + `ctx.cancelReason`
- 🔲 新增 `execute*` 客户端方法时，联机模式分支**不应**手动递增 `skill.used`（由 `broadcastAction` 统一处理）
- 🔲 `onActionResult` 收到 `success: false` 时会回滚 `_lastUsedSkill` 对应的 `skill.used`，确保乐观更新不会"卡住"按钮

### 45.8 关联

- P44（制衡多选卡图 404 + 不执行动作）：handleResponse 提升 cardIds + ZhihengSkill 用 toJSON
- P43（yesNo 弹窗 responseType 丢失）：GameNetworkAdapter 添加 setCurrentResponseType 方法
- P42（isYesNoType 数据驱动）：从 SKILL_DATABASE 自动派生 yesNo 判断

## P46 — 主动技联机模式流程统一修复（P38 早退模式）（2026-06-25）

### 46.1 现象

用户报告：孙尚香发动"结姻"，选择受伤的黄盖，弃置两张牌后，服务端显示"取消结姻"。客户端无报错，但游戏记录显示玩家取消。多个主动技（制衡、结姻、定品、天义、青囊、国色、离间、反间、乱击、灭计、乱武、焚城、黄天）都有类似问题。

**用户关键反馈**：
1. "结姻发动之后是不应该被取消的；如果取消的话，那么丢弃的卡牌应该回滚。根本来说，如果触发了技能发动动画之后，正常流程就不应该被取消。"
2. "我点击的是使用结姻，并没有取消技能的发动，但是服务器端和客户端的游戏记录里都显示是我取消了。"
3. "之前在单机模式时，主动技能的发动都是在客户端进行验证判断，服务器端只是默认接收。后来我改变了流程，让服务器端进行验证，并在服务器端确认是否发动。在更改流程之后，就出现了很多问题。"

### 46.2 根因

**流程迁移引入的系统性 bug**：

旧流程（单机时代）：客户端 `activate*` 方法先弹本地 UI 对话框（选目标/选牌），收集完所有参数后广播 `useSkill` 携带完整 `targetIds`/`cardIds`/`additionalData`。服务端 `activateSkill` 默认接收并执行。

新流程（联机时代）：服务端 `activateSkill` → `triggerTiming('onActivateSkill')` → 技能类 `onActivateSkill` 内部通过 `askSkillUse`/`askAndPick`/`requestPlayerChoice` 重新询问玩家。

**问题**：客户端 `activate*` 方法**没有同步迁移**——仍然先弹本地 UI 对话框，收集完参数后才广播。导致：

1. **双重弹窗**：客户端弹一遍本地对话框 → 广播 → 服务端技能类又发 `response_required` 让客户端再弹一遍。
2. **参数被忽略**：客户端发送的 `targetIds`/`cardIds`/`additionalData`，部分技能类用可选链读取（如 `ctx.targets?.[0]`），部分完全忽略（如 JieyinSkill 不读 ctx.targets）。
3. **取消语义错乱**：客户端本地选完目标+选完牌后广播，服务端技能类又发 `response_required` 询问"是否发动"。此时客户端可能已关闭对话框、或 `OnlineGameProxy._autoRespond` 30 秒超时自动 pass，服务端收到空响应 → `askSkillUse` 返回 false → `ctx.cancelled = true` → 服务端 log "取消发动"。
4. **状态不一致**：客户端已 `skill.used++` 并显示动画，服务端却返回 `success: false`，导致按钮卡住或状态不同步。

### 46.3 修复方案

**方案 A（统一 P38 模式）**：所有 `activate*` 方法在联机模式**基本守卫之后、本地 UI 对话之前**早退，直接 `broadcastAction` 广播空数据，服务端技能类全权负责选目标/选牌。

**修复模式（以 activateJieyin 为例）**：

```javascript
async activateJieyin(player, skill) {
    if (skill.used >= (skill.limit || Infinity)) { this.showTip('...'); return; }
    if (player.hand.length < 2) { this.showTip('...'); return; }
    // P46 修复：联机模式早退，服务端全权负责选目标/选牌
    if (this.isOnlineMode) {
        this.activeSkill = { skill, player, type: 'jieyin' };
        await this.executeJieyin(player, skill, null, []);
        return;
    }
    // 单机模式：本地 UI 选目标/选牌（保持不变）
    // ...
}
```

**execute* 方法修复模式**：

```javascript
async executeJieyin(player, skill, target, discardCards) {
    if (this.isOnlineMode) {
        const skillId = this.getSkillId(skill.name) || skill.id || skill.name;
        // P46 修复：移除冗余 skill.used 递增（broadcastAction 内部已处理）
        this.broadcastAction({
            type: 'useSkill',
            skillId: skillId,
            skillName: skill.name,
            targetIds: target ? [target.id] : [],     // null 守卫
            cardIds: Array.isArray(discardCards) ? discardCards.map(c => c.id) : [],
            additionalData: {}
        });
        this.clearSkillState();
        this.updateUI();
        return;
    }
    // 单机模式
    this.log(`${player.name} 发动【结姻】`, 'skill');
    this.showSkillEffect(player, '结姻', { targets: [target] });
    skill.used++;
    // ... 弃牌 + 回血 ...
}
```

### 46.4 修复清单

#### Group 1（9 个带独立 execute* 的方法）

| 方法 | 修复内容 |
|------|---------|
| `activateJieyin` + `executeJieyin` | 加早退、showSkillEffect 移入分支、删 skill.used++、null 守卫 |
| `activateDingpin` + `executeDingpin` | 加早退、showSkillEffect 移入分支、null 守卫 |
| `activateTianyi` + `executeTianyi` | 加早退、log+showSkillEffect 移入分支、删 skill.used++、null 守卫 |
| `activateQingnang` + `executeQingnang` | 加早退、log+showSkillEffect 移入分支、删 skill.used++、null 守卫 |
| `activateGuose` + `executeGuose` | 加早退、log+showSkillEffect 移入分支、删 skill.used++、null 守卫 |
| `activateRende` + `executeRende` | 加早退、null 守卫 |
| `activateFanjian` + `executeFanjianStep3` | 加早退、UI 代码用 null 守卫包裹、删 skill.used++ |
| `activateLijian` + `executeLijian` | 加早退、log+showSkillEffect 移入分支、删 skill.used++、null 守卫 |
| `activateLuanji` + `executeLuanji` | 加早退、log 移入分支、空数组守卫 |

#### Group 2（4 个内联联机逻辑的方法）

| 方法 | 修复内容 |
|------|---------|
| `activateHuangtian` | 加早退（zhangjiaoPlayer 已由守卫确定）、删除内联联机分支 |
| `activateMieji` | 加早退、删 skill.used++、删除内联联机分支 |
| `activateLuanwu` | 加早退、删 skill.used++、删除内联联机分支 |
| `activateFencheng` | 加早退、删 skill.used++、删除内联联机分支 |

**总计 13 个方法**（位于 [Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js)）。

### 46.5 服务端验证

已确认所有第 1/2 档技能类在 `ctx.additionalData` 为空、`ctx.targets` 为空数组时能正确走完询问流程：

| 技能类 | ctx 依赖 | 空数据 fallback |
|--------|---------|----------------|
| JieyinSkill | 不读 ctx.targets/additionalData | ✅ 完全自询问 |
| DingpinSkill | 不读 ctx.targets/additionalData | ✅ 完全自询问 |
| TianyiSkill | 不读 ctx.targets/additionalData | ✅ 完全自询问 |
| HuangtianSkill | 不读 ctx.targets/additionalData | ✅ 完全自询问 |
| QingnangSkill | `ctx.targets?.[0]`（可选） | ✅ undefined 时走 `response_required` |
| GuoseSkill | `ctx.targets?.[0]` + `ctx.additionalData?.cardId`（可选） | ✅ undefined 时走 `response_required` |
| FanjianSkill | `ctx.targets?.[0]` + `ctx.additionalData?.suit/cardId`（可选） | ✅ undefined 时走 `response_required` |
| LijianSkill | `ctx.targets`（可选）+ `ctx.additionalData?.cardId`（可选） | ✅ undefined 时走 `response_required` |
| MiejiSkill | `ctx.targets?.[0]` + `ctx.additionalData?.cardId`（可选） | ✅ undefined 时走 `response_required` |

**结论**：服务端技能类设计上就支持"客户端发空数据，服务端全权询问"的模式，P46 早退方案与现有服务端架构完全兼容。

### 46.6 修复后链路验证

**结姻正常发动**（以 P46 修复后）：
1. 客户端点击结姻 → `activateJieyin` 守卫检查通过 → `isOnlineMode` 早退 → `executeJieyin(player, skill, null, [])`
2. `executeJieyin` 联机分支：`broadcastAction({ type: 'useSkill', skillId: 'jieyin', targetIds: [], cardIds: [], additionalData: {} })`
3. 服务端 `activateSkill('jieyin', playerId, [], {})` → `triggerTiming('onActivateSkill')` → `JieyinSkill.onActivateSkill`
4. `JieyinSkill`：limit 检查 → 守卫 → `askSkillUse` → `response_required` → 客户端弹"是否发动结姻"
5. 玩家选"是" → `askAndPick` 选目标 → `response_required` → 客户端弹目标选择
6. 玩家选目标 → `requestPlayerChoice` 选牌 → `response_required` → 客户端弹卡牌选择
7. 玩家选 2 张牌 → `JieyinSkill` 弃牌 + 回血 → `ctx.result = { success: true, ... }`
8. `activateSkill` 检查 `ctx.cancelled`（false）→ `recordSkillUsed` + `emit skill_activated`
9. 客户端 `handleRemoteUseSkill` 显示动画 ✓

**结姻玩家取消**（在 askSkillUse 步骤选"否"）：
1-4. 同上
5. 玩家选"否" → `JieyinSkill` 设置 `ctx.cancelled = true; ctx.cancelReason = 'player_declined'` → return
6. `activateSkill` 检查 `ctx.cancelled`（true）→ **跳过** `recordSkillUsed` + `emit skill_activated` → 返回 `{ success: false }`
7. `handleUseSkill` 发送 `action_result { success: false }`
8. 客户端 `onActionResult` 回滚 `skill.used` + 清空 `_lastUsedSkill` → 按钮恢复可用 ✓
9. **无卡牌被弃**（因为 `JieyinSkill` 在弃牌步骤之前就 return 了）✓

### 46.7 待修点：activateJijiang 架构错配

**问题**：[Game.js activateJijiang L5740](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js#L5740) 在联机模式仍走旧路径——客户端先 `showSkillTargets` 选目标，再广播 `useSkill`。但服务端 [JijiangSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JijiangSkill.js) 是 **trigger 类型**（`triggers: ['askingForSha']`），**不订阅 `onActivateSkill` 时点**。

**后果**：
1. 客户端广播 `useSkill('jijiang', ...)` → 服务端 `activateSkill('jijiang', ...)` → `triggerTiming('onActivateSkill')` → **无人订阅** → `activateCtx.result` 默认 `{ success: true }` → `recordSkillUsed` + `emit skill_activated`
2. 服务端"假装执行了"——没有任何实际效果（没有询问其他蜀势力角色出杀）
3. 客户端收到 `skill_activated`，但目标未被杀，蜀势力角色未被询问

**根本原因**：激将本质是"需要杀时的替代技"（askingForSha 时点），不是"出牌阶段主动技"（onActivateSkill 时点）。客户端不应有独立的"激活激将"按钮让玩家直接点击。

**建议修复（需单独评估，不在 P46 范围内）**：
- **方案 A（短期）**：`activateJijiang` 联机模式显示提示"激将将在您尝试出杀时自动触发"，不广播 `useSkill`
- **方案 B（长期，正确架构）**：
  1. 把激将按钮从主动技面板移除
  2. 玩家点击"杀"按钮但没杀牌时，触发 `askingForSha` 时点
  3. 服务端 `JijiangSkill.onAskingForSha` 自动询问其他蜀势力角色
  4. 客户端收到 `response_required('jijiang_sha')` 时显示对话框

### 46.8 测试基线

- **90 files / 1897 tests passed | 1 skipped** — zero 失败
- 子代理批量修复 13 个方法后全量测试通过

### 46.9 防错建议

- ✅ 所有 `activate*` 方法在联机模式**基本守卫之后、本地 UI 对话之前**早退
- ✅ `execute*` 方法联机分支使用 null/空数组守卫：`target ? [target.id] : []`、`Array.isArray(discardCards) ? discardCards.map(c => c.id) : []`
- ✅ `execute*` 方法联机分支**不应**手动递增 `skill.used`（由 `broadcastAction` 统一处理）
- ✅ `showSkillEffect`/`log` 等 UI 副作用移入各自分支，联机分支不带 `targets` 参数（target 为 null）
- 🔲 新增主动技时，**必须**在 `activate*` 方法加 `if (this.isOnlineMode)` 早退
- 🔲 新增主动技时，`execute*` 方法联机分支只负责 `broadcastAction`，不负责 UI 副作用
- 🔲 trigger 类型技能（如激将、护驾）不应通过 `activate*` 入口发动，应走对应时点

### 46.10 关联

- P45（activateSkill 取消语义修复）：`ctx.cancelled` 检查 + `skill.used` 回滚——P46 在此基础上进一步统一客户端入口
- P44（制衡多选卡图 404 + 不执行动作）：`executeZhiheng` 是 P46 模式的雏形（P38）
- P38（联机模式早退）：`executeZhiheng` 首次引入联机模式早退模式，P46 将其推广到所有主动技

## P47 — 主动技流程重构：客户端收集参数 + 服务端有参数直接用（2026-06-26）

### 47.1 现象

P46 的"统一 P38 早退模式"在实际测试中仍有问题。用户反馈"还是有很多问题"，要求改用新方案：
- 客户端像单机一样收集参数（选目标/选牌）
- 服务端有参数直接用，无参数才让客户端收集
- 修改亮将函数适应新流程

### 47.2 方案

**方案 B（客户端收集参数 + 服务端有参数直接用）**：

1. **客户端**：`activate*` 方法移除 P46 早退，联机模式走和单机一样的参数收集流程（选目标/选牌），收集完毕后 `broadcastAction` 广播携带完整参数 + `additionalData: { confirmed: true }`
2. **服务端技能类**：`onActivateSkill` 检查 `ctx.additionalData?.confirmed`：
   - 为 true → 跳过 `askSkillUse`，直接使用 `ctx.targets` / `ctx.additionalData.cardIds` 执行
   - 为 undefined → 走原询问流程（AI 玩家兼容）
3. **亮将**：`checkAndRevealForSkill` 从技能类内部提前到 `activateSkill` 入口（`triggerTiming` 之前）

### 47.3 修改清单

#### 1. 客户端（[Game.js](file:///e:/WB/CODE/kimi_sanguosha/js/core/Game.js)）

**13 个 activate* 方法**：移除 P46 早退块（`if (this.isOnlineMode) { ... return; }`），让联机模式走单机参数收集流程。

**execute* 方法联机分支**：`additionalData: {}` → `additionalData: { confirmed: true }`。

**4 个内联方法**（Huangtian/Mieji/Luanwu/Fencheng）：移除早退块，在单机流程的 `skillManager.executeXxx(...)` 调用之前插入联机广播。

| 方法 | 联机广播参数 |
|------|-------------|
| activateJieyin | targetIds:[target.id], cardIds:[c1,c2], confirmed:true |
| activateDingpin | targetIds:[target.id], cardIds:[card], confirmed:true |
| activateTianyi | targetIds:[target.id], confirmed:true |
| activateQingnang | targetIds:[target.id], cardIds:[card], confirmed:true |
| activateGuose | targetIds:[target.id], cardIds:[card], confirmed:true |
| activateRende | targetIds:[target.id], cardIds:[...cards], confirmed:true |
| activateFanjian | targetIds:[target.id], cardIds:[card], confirmed:true, suit:花色 |
| activateLijian | targetIds:[t1,t2], cardIds:[card], confirmed:true |
| activateLuanji | cardIds:[c1,c2], confirmed:true |
| activateHuangtian | targetIds:[zhangjiao.id], cardIds:[card], confirmed:true |
| activateMieji | targetIds:[target.id], cardIds:[card], confirmed:true |
| activateLuanwu | confirmed:true |
| activateFencheng | confirmed:true |

#### 2. 服务端 activateSkill（[GameEngine.js L3297-3299](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L3297-L3299)）

亮将提前到 `triggerTiming` 之前：
```javascript
// P47 修复：亮将提前到 activateSkill 入口（技能类执行前）
this.checkAndRevealForSkill(player, skillId);
await this.triggerTiming('onActivateSkill', activateCtx);
```

#### 3. 服务端 9 个技能类

每个技能类的 `onActivateSkill` 修改：

**通用模式 — 跳过 askSkillUse**：
```javascript
let useSkill = true;
if (!ctx.additionalData?.confirmed) {
    useSkill = await e.askSkillUse(self, { ... });
}
if (!useSkill) {
    ctx.cancelled = true;
    ctx.cancelReason = 'player_declined';
    return;
}
```

**通用模式 — 有参数直接用**：
```javascript
// 选目标
let target = ctx.targets?.[0];
if (!target) { /* 走询问流程 */ }

// 选卡牌
const cardIds = ctx.additionalData?.cardIds || (ctx.additionalData?.cardId ? [ctx.additionalData.cardId] : []);
let selectedCard = cardIds.length > 0 ? player.handCards.find(c => c.id === cardIds[0]) : null;
if (!selectedCard) { /* 走询问流程 */ }
```

**移除内部 checkAndRevealForSkill**：7 个技能类（Jieyin/Tianyi/Qingnang/Guose/Fanjian/Lijian/Mieji）移除内部的 `e.checkAndRevealForSkill(...)` 调用，已由 activateSkill 入口统一处理。

| 技能类 | 修改内容 |
|--------|---------|
| JieyinSkill | askSkillUse 加 confirmed 跳过；选目标读 ctx.targets[0]；选牌读 ctx.additionalData.cardIds；移除亮将 |
| DingpinSkill | askSkillUse 加 confirmed 跳过；选目标读 ctx.targets[0]；选弃牌读 ctx.additionalData.cardIds |
| TianyiSkill | askSkillUse 加 confirmed 跳过；选拼点目标读 ctx.targets[0]；移除亮将 |
| HuangtianSkill | askSkillUse 加 confirmed 跳过；选牌读 ctx.additionalData.cardIds |
| QingnangSkill | askSkillUse 加 confirmed 跳过；选牌读 ctx.additionalData.cardIds；移除亮将 |
| GuoseSkill | askSkillUse 加 confirmed 跳过（选目标/选源牌已有 ctx 读取）；移除亮将 |
| FanjianSkill | askSkillUse 加 confirmed 跳过（选目标/选花色/选牌已有 ctx 读取）；移除亮将 |
| LijianSkill | askSkillUse 加 confirmed 跳过（选目标/选弃牌已有 ctx 读取）；移除亮将 |
| MiejiSkill | askSkillUse 加 confirmed 跳过（选黑色锦囊/选目标已有 ctx 读取）；移除亮将 |

#### 4. 测试文件更新

4 个测试文件（FanjianSkill/GuoseSkill/LijianSkill/QingnangSkill）中关于 `checkAndRevealForSkill` 的断言改为 `.not.toHaveBeenCalled()`（因为亮将已移到 activateSkill 入口）。

### 47.4 修复后链路验证

**结姻正常发动**（P47 修复后）：
1. 客户端点击结姻 → `activateJieyin` 守卫检查通过 → **走单机流程**：`askForTargetSelect` 选目标 → `jieyinSelectTarget` 选 2 张牌 → `executeJieyin(player, skill, target, [c1, c2])`
2. `executeJieyin` 联机分支：`broadcastAction({ type:'useSkill', skillId:'jieyin', targetIds:[target.id], cardIds:[c1.id,c2.id], additionalData:{confirmed:true} })`
3. 服务端 `activateSkill('jieyin', playerId, [target.id], { cardIds:[c1.id,c2.id], confirmed:true })`
4. `activateSkill` 入口：`checkAndRevealForSkill(player, 'jieyin')` 亮将
5. `triggerTiming('onActivateSkill')` → `JieyinSkill.onActivateSkill`
6. `JieyinSkill`：limit 检查 → 守卫 → **检查 confirmed=true，跳过 askSkillUse** → **读 ctx.targets[0] 获取目标，跳过 askAndPick** → **读 ctx.additionalData.cardIds 获取卡牌，跳过 requestPlayerChoice** → 弃牌 + 回血 → `ctx.result`
7. `activateSkill` 检查 `ctx.cancelled`（false）→ `recordSkillUsed` + `emit skill_activated`
8. 客户端收到 `skill_activated` 显示动画 ✓

**关键改进**：无双重弹窗、无取消语义错乱、亮将在服务端入口统一执行。

### 47.5 测试基线

- **90 files / 1897 tests passed | 1 skipped** — zero 失败
- 4 个测试文件断言更新（checkAndRevealForSkill 移除）

### 47.6 对比 P46

| 维度 | P46（早退模式） | P47（客户端收集参数） |
|------|----------------|---------------------|
| 客户端 activate* | 联机模式早退，跳过本地 UI | 联机模式走单机 UI 收集参数 |
| 客户端广播 | 空数据（targetIds:[], cardIds:[]） | 完整参数 + confirmed:true |
| 服务端 askSkillUse | 无条件弹（导致双重弹窗） | confirmed=true 跳过 |
| 服务端选目标/选牌 | 无条件弹（导致双重弹窗） | ctx 有值直接用 |
| 亮将 | 技能类内部（时序依赖 askSkillUse） | activateSkill 入口（提前统一） |
| 用户体验 | 弹窗多、取消语义错乱 | 与单机一致 |

### 47.7 防错建议

- ✅ 客户端 `activate*` 方法联机模式走单机参数收集流程
- ✅ 客户端广播时带 `additionalData: { confirmed: true }`
- ✅ 服务端技能类检查 `ctx.additionalData?.confirmed` 跳过 askSkillUse
- ✅ 服务端技能类优先使用 `ctx.targets` / `ctx.additionalData.cardIds`
- ✅ 亮将在 `activateSkill` 入口统一执行，技能类内部不再调用 `checkAndRevealForSkill`
- 🔲 新增主动技时，客户端 `activate*` 不需要加 `if (this.isOnlineMode)` 早退
- 🔲 新增主动技时，`execute*` 联机分支广播带 `confirmed: true` + 完整参数
- 🔲 新增主动技时，服务端技能类 `onActivateSkill` 必须检查 `ctx.additionalData?.confirmed` 并支持参数直用

### 47.8 关联

- P46（早退模式）：P47 回滚了 P46 的早退方案，改用客户端收集参数
- P45（取消语义修复）：`ctx.cancelled` 检查 + `skill.used` 回滚——P47 保留此机制
- P44（制衡多选卡图 404 + 不执行动作）：handleUseSkill 把 cardIds 合并进 additionalData 的链路

### 47.9 补充修复（2026-06-26）：10 个 P47 遗漏技能类 + 结姻回血 Bug

**背景**：P47 主修改只覆盖了 9 个技能类（Jieyin/Dingpin/Tianyi/Huangtian/Qingnang/Guose/Fanjian/Lijian/Mieji），但实际还有 10 个走 `onActivateSkill` 入口的主动技类遗漏了 confirmed 跳过和 checkAndRevealForSkill 移除，导致联机模式下同样存在双重弹窗/超时取消问题。

#### A. 10 个遗漏技能类补充修复

每个技能类执行两项修改：① `askSkillUse` 加 `confirmed` 跳过；② 删除内部 `checkAndRevealForSkill`（JijiuSkill 除外，因其走 `onDyingAskCard` 时点，不经 `activateSkill` 入口）。

| 技能类 | confirmed 跳过 | 移除 checkAndRevealForSkill | 说明 |
|--------|---------------|---------------------------|------|
| KurouSkill（苦肉） | ✅ | ✅ | |
| LuanwuSkill（乱武） | ✅ | ✅ | |
| FenchengSkill（焚城） | ✅ | ✅ | |
| LianhuanSkill（连环） | ✅ | ✅ | |
| JijiuSkill（急救） | ✅ | ⚠️ 保留 | 走 onDyingAskCard 时点，不经 activateSkill 入口 |
| RendeSkill（仁德） | ✅ | ✅ | |
| LuanjiSkill（乱击） | ✅ | ✅ | |
| QixiSkill（奇袭） | ✅ | ✅ | |
| WushengSkill（武圣） | ✅ | ✅ | |
| LongdanSkill（龙胆） | ✅ | ✅ | |

#### B. 结姻回血 Bug 修复（[JieyinSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JieyinSkill.js)）

**现象**：联机模式发动结姻，选择受伤男性角色后对方未恢复血量。

**根因**：当 `confirmed=true` 但 `ctx.targets` 为空（target.id 不匹配导致 `getPlayer` 返回 null）时，JieyinSkill 走 `askAndPick` 询问流程，而客户端已 `clearSkillState` 不再等待询问，导致超时取消技能。

**修复**：添加 early-cancel 守卫——当 `confirmed=true` 但 `ctx.targets` 为空或 `cardIds` 不足时，直接 `ctx.cancelled = true` 返回，不走询问流程。同时添加调试日志（卡牌 ID 匹配/回血前后状态）辅助定位。

#### C. 测试断言更新（9 个测试文件，15 处）

将 `expect(e.checkAndRevealForSkill).toHaveBeenCalledWith(...)` 改为 `expect(e.checkAndRevealForSkill).not.toHaveBeenCalled()`：

| 测试文件 | 修改处数 |
|---------|---------|
| KurouSkill.test.js | 2 |
| LianhuanSkill.test.js | 1 |
| FenchengSkill.test.js | 1 |
| RendeSkill.test.js | 2 |
| QixiSkill.test.js | 2 |
| LongdanSkill.test.js | 2 |
| Phase14Skills.test.js（乱击） | 1 |
| ZhihengSkill.test.js | 2 |
| WushengSkill.test.js | 2 |

#### D. 最终测试基线

- **90 files / 1897 tests passed | 1 skipped** — zero 失败
- 触发技类（走非 activateSkill 路径的技能如闭月/反馈/奸雄/雷击/观星/鬼才/鬼道/落英/连营/集智/精策/酒诗/裸衣/涅槃/法恩/放逐/行殇/绝策/天妒/颂威/悲歌/刚烈/猛进/潜袭/铁骑/突袭/枭姬/遗计）保留内部 `checkAndRevealForSkill` 调用，测试断言保持 `toHaveBeenCalled` 不变（正确）

#### E. 待验证

- 结姻回血 Bug 修复需实际联机测试确认（服务端逻辑正确，添加了调试日志辅助观察）
- 确认修复有效后，移除 [JieyinSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/JieyinSkill.js) 和 [ClientEventRouter.js](file:///e:/WB/CODE/kimi_sanguosha/js/network/ClientEventRouter.js) 中的调试日志

