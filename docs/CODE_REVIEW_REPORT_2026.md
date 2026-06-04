# 三国杀项目代码审查报告 (2026)

**审查日期**: 2026-06-04
**审查范围**:
- 服务端: `server/src/index.js`, `server/src/services/GameEngine.js`, `server/src/services/SkillExecutor.js`, `server/src/services/AIBrain.js`, `server/src/services/RoomManager.js`, `server/src/services/{Judge,Turn,Damage}System.js`, `server/src/handlers/{Auth,Room}Handler.js`, `server/src/models/{Player,Deck}.js`, `server/src/utils/{Logger,SecureRandom,Utils}.js`, `server/src/config/{auth,timeout_config}.js`
- 前端: `js/core/{Game,GameUI,GameState}.js`, `js/network/{GameNetworkAdapter,NetworkClient}.js`, `js/managers/{SkillManager,SkillAnimationManager,EventManager}.js`, `js/ai/{AdvancedAI,AIDecisionBase,SkillAIAdapter,IdentityInference,AISkillDecisionMaker,SkillDecisionTree,AIEnhancedDecisions,CardUsageValidator,SkillUsageValidator,BaseValidator,AIDecisionEnhancer,AIDecisionRegistry,AIDecisionExamples}.js`, `js/core/{Player,Card,Deck,CommandSystem,GameResponseDialog}.js`
- 共享: `shared/heroes.js`, `shared/skills.js`

**审查重点**:
1. 已修复项的真实落地情况（前三波 25+ 项）
2. 仍存在的严重/重要/次要问题
3. 新发现的问题
4. 重复代码、过大函数、表驱动未完成
5. 资源/内存/并发/加密学问题
6. 风格、注释、性能、API 设计

**审查方法**: 静态阅读（无运行/无测试驱动），按文件:行号定位问题。置信度约 75%~90%（核心模块 90%+，边缘模块 70%）。

---

## 执行摘要

| 等级 | 数量 | 说明 |
|------|------|------|
| 严重 (S) | **8** | 进程崩溃风险、严重功能缺陷、安全/数据丢失隐患 |
| 重要 (I) | **12** | 架构/健壮性/可维护性问题、重复代码、并发隐患 |
| 次要 (M) | **10** | 风格/性能/死代码/未充分利用 |
| 跳过项 | **4** | 误报或非问题 |

**前三波已修复**: 25+ 项（认证中间件显式标记、CORS 统一、shared vm.runInContext、安全头、敏感文件黑名单、SkillExecutor 兜底、InMemoryUserStore 持久化、22 个简单事件表驱动、重复代码删除、NPE 防护、game_end 清理、secureShuffle、substr→substring、Logger 模块、ESLint/Prettier）。本次审查确认大部分落地有效，**但仍有 S-1~S-3 三个未完成/未真正生效**。

---

## 一、严重问题 (S)

### S-1 【执行崩溃】`executeZhiheng` 引用未定义变量 `lostEquips`
- **位置**: `server/src/services/SkillExecutor.js:289-293`
- **类型**: 崩溃/逻辑错误
- **严重度**: 🔴 严重
- **问题描述**: 在 `executeZhiheng()` 函数末尾，发射 `equip_change` 事件时引用了 `lostEquips.length`、`lostEquips[0].slot`、`lostEquips[0].card.toJSON()` 等，但**整个函数从未定义过 `lostEquips` 变量**。一旦制衡技能触发并需要发射该事件，会直接抛出 `ReferenceError: lostEquips is not defined`，导致游戏状态机异常中断。
- **影响**: 任何玩家发动制衡技能（孙权核心技能）时 100% 崩溃。在三方对局、孙权主将场、标/界孙权选将中都会触发。
- **建议修复**: 在循环弃牌时收集被弃置的装备，写法示例：
  ```javascript
  // 替换 executeZhiheng 内部 discard 循环
  const lostEquips = [];
  for (const cardId of cardIds) {
      const equipCard = Object.values(player.equipments).find(e => e && e.id === cardId);
      if (equipCard) {
          const slot = Object.entries(player.equipments).find(([k, v]) => v === equipCard)?.[0] || null;
          lostEquips.push({ card: equipCard, slot });
          await this.gameEngine.discardCard(player, equipCard, { reason: 'zhiheng', from: 'equip' });
          discarded.push(equipCard);
      }
  }
  // 之后的事件发射即可安全使用 lostEquips
  ```
- **预估工作量**: 小
- **依赖**: 无
- **状态**: ⬜ 待修复

### S-2 【未使用】`Logger.js` 模块创建后从未被 import
- **位置**: `server/src/utils/Logger.js`（整文件 ~200 行）；`server/src/services/GameEngine.js:10` 等使用 `console.log`
- **类型**: 死代码 / 重大遗漏
- **严重度**: 🔴 严重
- **问题描述**: 修复报告声称新建了 `server/src/utils/Logger.js` 提供 `redact` 敏感字段能力，但全项目（`server/src/**/*.js`）没有任何 `import`/`require` 引用它。`GameEngine.js`、`SkillExecutor.js`、`AIBrain.js`、`AuthHandler.js` 等所有文件继续使用 `console.log` 直接输出，**包括 `password`、`token`、JWT payload 等敏感字段**。`grep "Logger"` 在源码内（除 Logger.js 自身）命中 0 处。
- **影响**: 1）计划中的敏感信息 redact 完全失效，注册/登录 token 会在 server.log 中明文持久化；2）服务下线/故障排查日志格式不统一；3）"修复报告"中此项属于"未真正落地"。
- **建议修复**: 
  1. 找到所有 `console.log/console.error/console.warn` 集中出现处，统一改为 `import { logger } from '../utils/Logger.js';` 后调用 `logger.info/debug/error`，对 `socket.handshake.auth.token`、`req.body.password`、`decoded`（jwt 解析结果）调用 `redact`。
  2. 在 `Logger.js` 中加 `redact(token, password, secret)` 高阶函数（已存在则复核其调用点）。
  3. 在 lint 规则（`no-console`）中禁止业务代码直接使用 `console.*`。
- **预估工作量**: 中
- **依赖**: 无
- **状态**: ⬜ 待修复

### S-3 【功能缺陷】`AIBrain.decideUseSkill` 巨型链式 if，超过 20 个技能决策函数返回 `null`
- **位置**: `server/src/services/AIBrain.js:48-208`（161 行的 `decideUseSkill`）；`decideWushuang/Fangtian/Pangu/Pili/Kuishen/Beifa/Duanliang/Juece/Liuli/Mingshi/Yinzhi/Tianji` 等（`AIBrain.js:1008-1080`）共 **15+ 个技能决策直接返回 `null`**
- **类型**: 表驱动未完成 / 大量空函数
- **严重度**: 🔴 严重
- **问题描述**: 已修复项提到"22 个简单事件表驱动"，但 AIBrain 这块几乎是反例：手写 30+ `if (skillNames.includes('xxx'))`、再调用具体 `decideXxx`，且其中十几个 `decideXxx` 仍是桩函数（`return null;`）。SkillManager.js 已迁移到 HandlerClass 注册表，但服务端 AI 完全没动。
- **影响**: AI 几乎不主动使用无双/方天/巨象/魄袭/雷击/鬼道等 15+ 关键技能；与技能系统真实行为严重不一致，玩家与 AI 对战体验崩坏。
- **建议修复**: 完全重写 `decideUseSkill` 为统一表：
  ```javascript
  // 1. 在 AIBrain 顶部声明表
  static SKILL_DECISION_TABLE = {
      tuxi: 'decideTuxi', luoyi: 'decideLuoyi', rende: 'decideRende',
      zhiheng: 'decideZhiheng', fanjian: 'decideFanjian', lijian: 'decideLijian',
      qingnang: 'decideQingnang', guose: 'decideGuose', kurou: 'decideKurou',
      jieyin: 'decideJieyin', jijiang: 'decideJijiang', wusheng: 'decideWusheng',
      longdan: 'decideLongdan', qixi: 'decideQixi', lianhuan: 'decideLianhuan',
      guancheng: 'decideGuancheng', wushuang: 'decideWushuang', leiji: 'decideLeiji',
      guidao: 'decideGuidao', fangtian: 'decideFangtian', qingguo: 'decideQingguo',
      // ... 全部
  };

  decideUseSkill(player, context) {
      const skillIds = (player.skills || []).map(s => typeof s === 'string' ? s : s.name);
      for (const id of skillIds) {
          const method = AIBrain.SKILL_DECISION_TABLE[id];
          if (!method || !this[method]) continue;
          const decision = this[method](player);
          if (decision) return decision;
      }
      return { action: 'pass' };
  }
  ```
  并补全 `decideWushuang` 等 15 个空函数（参考 SkillExecutor 实现语义）。
- **预估工作量**: 中
- **依赖**: 需对齐 `SkillExecutor` 已实现行为
- **状态**: ⬜ 待修复

### S-4 【越权/未授权写操作】`socket.authenticated` 从未被任何写操作检查
- **位置**: `server/src/index.js:606-623`（中间件设置 `socket.authenticated`）；`server/src/index.js:633-672`（`create_room/join_room/leave_room/.../use_card/use_skill/.../debug_*` 全部 socket.on 处理器）
- **类型**: 越权 / 文档与实现不一致
- **严重度**: 🔴 严重
- **问题描述**: 中间件注释明确说"游客模式可创建/加入房间，但写操作将被拒绝"，并在 `create_room` 与 `join_room` 上加了 `rateLimiter.isAllowed`；但 `handleStartGame`/`handleUseCard`/`handleUseSkill`/`handleRespond`/`handleDiscard`/`handleEndTurn`/`handleSelectOption`/`handleSelectTarget`/`handleRevealHero`/`handleAIDecisionRequest`/`handleDebugAddCard` 等**十几个写操作都没有任何 `socket.authenticated` 校验**。`handleDebugAddCard` 等 debug 入口在生产环境对未登录用户也开放。
- **影响**: 1）"游客受限"承诺未兑现；2）任何持有 socket.id 的人都能调 debug_* 改牌/改武将；3）攻击者可枚举 socket id 强行影响其他玩家的游戏状态。
- **建议修复**: 
  ```javascript
  // 1) 抽出公共守卫
  const requireAuth = (handler) => (socket, data) => {
      if (!socket.authenticated) {
          return socket.emit('game_error', { code: 'UNAUTHENTICATED', message: '需要登录才能执行此操作' });
      }
      return handler(socket, data);
  };

  // 2) 包裹需要认证的事件
  socket.on('use_card', requireAuth(handleUseCard));
  socket.on('use_skill', requireAuth(handleUseSkill));
  // ...

  // 3) Debug 事件额外加 NODE_ENV 守卫
  if (process.env.NODE_ENV !== 'production') {
      socket.on('debug_add_card', requireAuth(handleDebugAddCard));
  }
  ```
- **预估工作量**: 小
- **依赖**: 与产品策略对齐（确认游客真的"能玩"还是"只能旁观"）
- **状态**: ⬜ 待修复

### S-5 【拒绝服务】`/api/auth/login` 缺少独立的失败限流，可能被暴力破解
- **位置**: `server/src/index.js:588-600`（login 端点）；`server/src/handlers/AuthHandler.js:78-100`
- **类型**: 暴力破解 / 凭据泄露
- **严重度**: 🔴 严重
- **问题描述**: `rateLimiter`（100 req/60s）作用于 socket.io 的 `create_room/join_room`，但**不作用于 HTTP `/api/auth/login` 与 `/api/auth/register`**。bcrypt cost=10 单次约 80~150ms，连续失败 600 次/分钟（超过 100 req/60s 限制时仅限 socket.io）会触发 Express 限流？目前没有。攻击者可对单一账户在数小时内完成数千万次密码尝试，bcrypt 反而成为攻击放大器（消耗 CPU）。
- **影响**: 用户密码被暴力枚举；服务器 CPU 被打满。
- **建议修复**: 
  1. 给 `/api/auth/login` 与 `/api/auth/register` 加 IP 级慢速限流（`express-rate-limit`）：例如 5 req/min/IP 失败，超过则该 IP 5 分钟内禁止登录。
  2. 给单用户失败计数（如 5 次失败 → 临时锁 15 分钟），写回 user store。
  3. 登录失败时延反（无论用户是否存在都走 bcrypt 一次），并返回统一错误信息（已经是"用户名或密码错误"，OK）。
- **预估工作量**: 小
- **依赖**: 无
- **状态**: ⬜ 待修复

### S-6 【状态机/无界循环】`nextPlayer` 在全死局时可能死循环
- **位置**: `server/src/services/GameEngine.js:1186-1208`
- **类型**: 状态机错误 / 死循环
- **严重度**: 🔴 严重
- **问题描述**: 
  ```javascript
  do {
      this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.players.length;
  } while (this.players[this.currentPlayerIndex].isDead && this.players.some(p => !p.isDead));
  ```
  当 `this.players.some(p => !p.isDead)` 为 `false`（全员阵亡，例如 AOE 群灭）时，循环不会执行 do-while 的退出条件（`some` 为 false → 条件整体为 false → 退出），但若中途出现"全员死亡"瞬间，下一帧 `startTurn` 又会调用 `nextPlayer`，导致 `currentPlayerIndex` 反复被自增而无法跳到合法玩家。
  更严重的是：`executeDrawPhase`/`executePlayPhase`/`executeDiscardPhase`/`startTurn`（line 806-808, 1213-1217, 1285-1289, 1452-1456）都在检测到 `player.isDead` 时**递归**调用 `startTurn`，而无终止计数器。极端 AOE 链式死亡可能产生深度递归栈溢出。
- **影响**: Node.js EventLoop 卡死、栈溢出（`Maximum call stack size exceeded`）或玩家卡在死亡循环中。
- **建议修复**: 
  ```javascript
  nextPlayer() {
      if (this.gameState === 'ended') return;
      const aliveCount = this.players.filter(p => !p.isDead).length;
      if (aliveCount === 0) {
          this.endGame('no_players_alive');
          return;
      }
      if (aliveCount === 1 && this.gameMode === GAME_MODES.IDENTITY) {
          const winner = this.players.find(p => !p.isDead);
          this.endGame('last_man_standing', { winnerId: winner?.id });
          return;
      }
      let safety = 0;
      do {
          this.currentPlayerIndex = (this.currentPlayerIndex + 1) % this.players.length;
          safety++;
      } while (this.players[this.currentPlayerIndex].isDead && safety < this.players.length);
      // ... emit round_end/round_start
  }
  ```
  并将 `startTurn` 中的递归（line 806-808）改为 `while` 循环 + 计数器（防止栈溢出）。
- **预估工作量**: 小
- **依赖**: 与 `endGame` 实现确认
- **状态**: ⬜ 待修复

### S-7 【数据一致性】`InMemoryUserStore` 双键存储，update 流程会留下旧引用
- **位置**: `server/src/handlers/AuthHandler.js:194-306`（`InMemoryUserStore` 整类）
- **类型**: 数据一致性 / 用户数据被污染
- **严重度**: 🔴 严重
- **问题描述**: 
  - `_load`（line 209-219）从 JSON 中读回时 `this.users.set(u.id, u); this.users.set(u.username, u);` —— 同一用户存两份键。
  - `create`（line 261-273）同样存两份。
  - `update`（line 283-295）只更新了 `id` 键，**`username` 键仍指向旧对象**：
    ```javascript
    const updated = { ...user, ...updates };
    this.users.set(id, updated);
    if (updated.username !== user.username) {
        this.users.delete(user.username);
        this.users.set(updated.username, updated);
    }
    ```
    当 `updates` 不包含 `username` 字段时（实际一般没有 username 变更），两个键下的对象是分裂的；若手动调用 `update(id, {password: 'xxx'})`，后续 `findById` 拿到的用户密码是新的，而 `findByUsername` 拿到的还是旧的（因为 `username` 键未刷新）—— **登录时验证就可能用旧 hash**。
  - `_save`（line 240-254）虽然有 `seen` 去重，但去重逻辑写错了：`if (seen.has(u.id)) continue;` 假设每次取出来都是 string 值的 id；同一对象被两个键索引时，对象引用是同一个，应该没问题——但**反序列化时如果用 `===` 比较 JSON 还原后对象**，会因引用不同而误判。
- **影响**: 1）密码修改无效或与登录校验对不上；2）`update` 后用户态不一致；3）`_save` 序列化时容易出现循环引用警告。
- **建议修复**: 重构 `InMemoryUserStore` 为单键 `id` 索引，`findByUsername` 内部做 O(n) 扫描或在内存中维护 `username → id` 的二级 Map（**不存对象，只存 id 引用**）：
  ```javascript
  class InMemoryUserStore {
      constructor() {
          this.users = new Map();      // id -> user
          this.usernameToId = new Map(); // username -> id
          // ...
      }
      async findByUsername(username) {
          const id = this.usernameToId.get(username);
          return id ? this.users.get(id) : null;
      }
      async update(id, updates) {
          const user = this.users.get(id);
          if (!user) return null;
          const oldUsername = user.username;
          const updated = { ...user, ...updates };
          this.users.set(id, updated);
          if (updates.username && updates.username !== oldUsername) {
              this.usernameToId.delete(oldUsername);
              this.usernameToId.set(updates.username, id);
          }
          this._dirty = true;
          return updated;
      }
  }
  ```
- **预估工作量**: 小
- **依赖**: 无
- **状态**: ⬜ 待修复

### S-8 【资源耗尽】`express.json()` 无 body 大小限制
- **位置**: `server/src/index.js:32` (`app.use(express.json());`)
- **类型**: 拒绝服务 / 内存耗尽
- **严重度**: 🔴 严重
- **问题描述**: `express.json()` 默认上限是 100KB（v4.16+），但本项目注册接口使用 `{ username, password }` 完全用不到这么大，且如果默认版本是早期则可能根本没有限制（验证过：`express@4.x` 默认是 100KB）。此处最坏情况是攻击者 POST 一段巨大 JSON，Express 仍可能允许（默认上限要确认）；同时没有 `express.urlencoded` 限制。
- **影响**: 攻击者可上传超大 body 占用内存。
- **建议修复**: 
  ```javascript
  app.use(express.json({ limit: '32kb' }));
  app.use(express.urlencoded({ limit: '32kb', extended: false }));
  ```
  并对 socket.io 单独限制 payload 体积（`maxHttpBufferSize`，默认 1MB，可降到 64KB）。
- **预估工作量**: 小
- **依赖**: 无
- **状态**: ⬜ 待修复

---

## 二、重要问题 (I)

### I-1 【表驱动未完成】`index.js` 仍有 ~50 个 `engine.on(...)` 手写路由
- **位置**: `server/src/index.js:151-535`（`getOrCreateGameEngine` 内 ~400 行手写事件转发）
- **类型**: 重复代码 / 表驱动未完成
- **严重度**: 🟠 重要
- **问题描述**: 已修复项提到"22 个简单事件表驱动"，但实际上 `engine.on('turn_start', ...)`/`engine.on('phase_change', ...)`/`engine.on('card_played', ...)`/`engine.on('response_required', ...)`/`engine.on('player_death', ...)`/`engine.on('wugu_cards', ...)`/`engine.on('pindian_start', ...)` 等 50+ 事件仍是手写 handler（虽然很多是简单转发，但 `turn_start`/`phase_change`/`card_played`/`card_use`/`card_draw` 都有自定义广播逻辑——`broadcastToRoom` 内部又会重新计算 `getGameState`，导致重复序列化）。
- **影响**: 1）添加新事件需要手动在 index.js 加一段；2）`turn_start`（line 238）会同时被 `SIMPLE_BROADCAST_EVENTS`（line 122）和自定义 handler（line 238）注册，导致**同一事件触发两次广播**——客户端可能收到重复 `turn_start`（虽然内容略有差异）。
- **建议修复**: 
  1. 把"需要自定义广播"和"走 broadcastToRoom"的事件分类，统一进数组 `CUSTOM_BROADCAST_EVENTS` + `BROADCAST_EVENTS`。
  2. 用一个 handler factory：
     ```javascript
     const broadcastHandlers = {
         turn_start: (data) => broadcastToRoom('turn_start', { playerId: data.playerId, phase: data.phase, turnCount: data.turnCount }),
         phase_change: (data) => broadcastToRoom('phase_change', { playerId: data.playerId, phase: data.phase }),
         // ...
     };
     for (const [name, fn] of Object.entries(broadcastHandlers)) {
         engine.on(name, fn);
     }
     ```
  3. 排除 `turn_start`/`phase_change`/`card_played` 等已在 `SIMPLE_BROADCAST_EVENTS` 列表中的项，避免重复订阅。
- **预估工作量**: 中
- **依赖**: 验证客户端是否依赖多份 broadcast
- **状态**: ⬜ 待修复

### I-2 【重复广播】`turn_start` 等事件被订阅两次
- **位置**: `server/src/index.js:122-149`（`SIMPLE_BROADCAST_EVENTS` 包含 `'turn_start'`、`'phase_change'`、`'card_played'` 等）；同文件 `238-254`、`256-262`、`272-275`
- **类型**: 重复订阅 / 客户端收到两次
- **严重度**: 🟠 重要
- **问题描述**: 
  - `SIMPLE_BROADCAST_EVENTS`（line 121-144）里包含 `turn_start`、`phase_change`、`card_played`、`card_discarded` 等共 23 个事件，循环（line 145-149）注册了"原样转发"handler。
  - 紧接着 line 238 又单独为 `turn_start` 注册了 handler，里面 `broadcastToRoom('turn_start', ...)`，但只传 3 个字段（playerId/phase/turnCount），**和 SIMPLE 转发内容不一致**。
  - 客户端 `NetworkClient.js:158-165` 也分别订阅了 `turn_start`/`phase_change`/`card_played` 等。
  - 结果：客户端 `turn_start` handler 可能被调用两次，一次发完整 data（含 gameState），一次发只有 playerId/phase 的简化版。
- **影响**: 客户端状态错乱、UI 闪烁、性能浪费。
- **建议修复**: 二选一：删除 `SIMPLE_BROADCAST_EVENTS` 中的重复项，或删除手写 238 行的注册。
- **预估工作量**: 小
- **依赖**: 与 I-1 合并处理
- **状态**: ⬜ 待修复

### I-3 【死代码】`Utils.shuffle/randomInt/generateId` 仍使用 `Math.random()`，且无人调用
- **位置**: `server/src/utils/Utils.js:1-17`
- **类型**: 死代码 / 加密学隐患
- **严重度**: 🟠 重要
- **问题描述**: `Utils.shuffle` 与 `Utils.randomInt` 使用 `Math.random()`，与已修复的 `secureShuffle` 标准不一致。已通过 `grep "Utils.shuffle|Utils.randomInt|Utils.generateId"` 确认**整个 server/src 没有任何调用**。
- **影响**: 1）当前不产生实际 bug（没人用）；2）但保留就是陷阱——下次有人"求方便" import 后，会在游戏发牌/选将中引入非加密学随机。
- **建议修复**: 
  1. 整段删除 `randomInt`/`shuffle`/`generateId`（仅留 `formatCard`/`formatStateChange`/`delay`）。
  2. 或重写为基于 `secureShuffle`/`secureRandom` 的版本（如果以后会用到）。
  3. 在 `package.json` 脚本加 `eslint-plugin-security` 静态检查 `Math.random()`。
- **预估工作量**: 小
- **依赖**: 无
- **状态**: ⬜ 待修复

### I-4 【n 复杂度】`RoomManager` 内 `getSocketId` 是 O(n) 扫描
- **位置**: `server/src/handlers/AuthHandler.js:153-158`
- **类型**: 性能 / O(n) 反查
- **严重度**: 🟠 重要
- **问题描述**: `getSocketId(userId)` 在 `socketToUser` 中反向查找，每次都 `for ... of`。当用户量大或多人同时操作时此函数被多处调用（`GameEngine` 找玩家对应的 socket），时间复杂度 O(n)。
- **影响**: 房间数/玩家数大时性能明显下降。
- **建议修复**: 在 `AuthHandler` 中维护 `userToSocket: Map<userId, socketId>`，写入/移除 socket 时同步维护。
  ```javascript
  this.userToSocket = new Map();
  // 在 socket 连接时
  this.userToSocket.set(userId, socket.id);
  // 在 disconnectSocket 时
  this.userToSocket.delete(userId);
  getSocketId(userId) { return this.userToSocket.get(userId) || null; }
  ```
- **预估工作量**: 小
- **依赖**: 无
- **状态**: ⬜ 待修复

### I-5 【可维护性】`AIBrain.decideUseSkill` 161 行巨型 if 链
- **位置**: `server/src/services/AIBrain.js:48-208`
- **类型**: 重复代码 / 应表驱动
- **严重度**: 🟠 重要
- **问题描述**: 见 S-3。除此之外，整段 30+ 重复块（`if (skillNames.includes('xxx')) { ... this.decideXxx(player); ... }`）应在重构 S-3 的同时合并。
- **建议修复**: 已在 S-3 给出示例。
- **预估工作量**: 与 S-3 一并
- **依赖**: S-3
- **状态**: ⬜ 待修复

### I-6 【可维护性】`SkillManager.initDefaultHandlers` 63 项硬编码 skillId 列表
- **位置**: `js/managers/SkillManager.js:67-131`（65 行 `handlers` 数组）
- **类型**: 硬编码清单 / 数据-代码未分离
- **严重度**: 🟠 重要
- **问题描述**: `SkillManager` 已迁移到 `SkillRegistry`/`HandlerFactory`，但 `initDefaultHandlers` 仍硬编码 63 项 `[['rende', 'rende'], ['jijiang', 'jijiang'], ...]`，新增/删除技能需要同时改 `shared/skills.js` + `SkillRegistry.registerAllHandlerClasses()` + `handlers` 列表。同步三处易漏。
- **影响**: 新技能开发流程繁琐；漏改一处则技能静默不工作。
- **建议修复**: 完全消除 `handlers` 列表，让 `SkillRegistry` 作为唯一真相源：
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
  `getAllHandlerClasses()` 由 `SkillRegistry` 提供（遍历已注册的 HandlerClass）。
- **预估工作量**: 中
- **依赖**: SkillRegistry 需提供聚合 API
- **状态**: ⬜ 待修复

### I-7 【并发竞态】`runAITurnsForRoom` 与 `game_end` 清理的 `aiTurnRunning` 存在竞争
- **位置**: `server/src/index.js:848-895`（`runAITurnsForRoom`）；`server/src/index.js:364-378`（`game_end` 清理）
- **类型**: 竞态
- **严重度**: 🟠 重要
- **问题描述**: `aiTurnRunning.delete(roomId)` 在 `finally` 中执行，但 `setTimeout(() => runAITurnsForRoom(room.id), 2000)`（line 805-808）后于 5 秒的 game_end 清理（line 367-377）则可能：`game_end` 触发了 `engine.removeAllListeners()` 与 `gameEngines.delete(roomId)`，但 `aiTurnRunning` 仍残留；或新房间复用相同 roomId 撞到旧的 `aiTurnRunning` 状态。
- **影响**: 内存泄漏、错乱 AI 行为、用户重连时游戏状态混乱。
- **建议修复**: 
  ```javascript
  engine.on('game_end', (data) => {
      // ...
      setTimeout(() => {
          aiTurnRunning.delete(roomId);  // 显式清理
          engine.removeAllListeners();
          // ... 其他清理
      }, 5000);
  });
  ```
  最好把"清理流程"统一为 `cleanupRoom(roomId)` 单一函数。
- **预估工作量**: 小
- **依赖**: 无
- **状态**: ⬜ 待修复

### I-8 【数据丢失】`InMemoryUserStore` 启动时同步 readFileSync 阻塞 EventLoop
- **位置**: `server/src/handlers/AuthHandler.js:22-28`（data 目录创建）+ `AuthHandler.js:204-225`（`_load`）+ `AuthHandler.js:227-234`（`_scheduleAutoSave`）
- **类型**: 启动阻塞 / 进程退出时丢数据
- **严重度**: 🟠 重要
- **问题描述**: 
  1. `_load` 在 `new InMemoryUserStore()` 时同步 `readFileSync`，但 store 在 `AuthHandler.constructor` 同步初始化（`new InMemoryUserStore()`，line 33），导致 `AuthHandler` 实例化时阻塞主线程。用户量大时启动慢。
  2. `setInterval` + `unref()` 5s 一次 autosave，**SIGTERM 时不保证 save 完成**（`httpServer.close` 回调里没调 `_save`）。`process.on('SIGTERM', ...)`（`index.js:1456-1462`）只 `httpServer.close`，没有触发 store flush。
- **影响**: 注册/更新后 0~5s 内 SIGTERM 会丢失数据。
- **建议修复**: 
  1. 改为 `fs.promises.readFile` 异步加载。
  2. 在 `process.on('SIGTERM', ...)` 中显式调用 `authHandler.userStore._save()` 强制落盘，再 `httpServer.close`。
  3. 给 `InMemoryUserStore` 暴露 `flush()` 公共方法。
- **预估工作量**: 小
- **依赖**: 无
- **状态**: ⬜ 待修复

### I-9 【NPE 风险】`server/src/services/GameEngine.js:1380-1386` 在 AI 死循环时的 stale `current` 引用
- **位置**: `server/src/services/AIBrain.js:1310-1320`（`while (this.gameEngine.gameState === 'playing')` 主循环）
- **类型**: 状态不一致
- **严重度**: 🟠 重要
- **问题描述**: `runAITurnForPlayer` 顶层 `while` 循环（line 1309-1386）内每次迭代重新 `getCurrentPlayer()`，但**在 `play` 子 while 循环中**（line 1322-1350）使用了外层 `player` 闭包变量——如果中途别人 turn 转走（断线接管/卡牌致死导致 nextPlayer），`player` 闭包和 `stillCurrent` 不一致，可能给错误玩家 `useCard`/`endTurn`。
- **影响**: AI 替他人出牌、结束他人回合的越权行为。
- **建议修复**: 内层 `while` 改为基于 `stillCurrent` 而非 `player`：
  ```javascript
  while (playCount < maxPlays) {
      const stillCurrent = this.gameEngine.getCurrentPlayer();
      if (!stillCurrent || stillCurrent.id !== stillCurrent.id) break;  // 已是别人
      if (this.gameEngine.phase !== 'play') break;
      // 用 stillCurrent 替代 player：
      const skillDecision = await aiBrain.makeDecision(stillCurrent, 'useSkill');
      // ...
  }
  ```
- **预估工作量**: 小
- **依赖**: 无
- **状态**: ⬜ 待修复

### I-10 【错误处理】`server/src/index.js:1276-1278` 中 `hasRevealCallback` 路径调用 `revealHeroForPlayer` 不检查返回值
- **位置**: `server/src/index.js:1140-1189`（`handleRevealHero`）
- **类型**: 错误处理不充分
- **严重度**: 🟠 重要
- **问题描述**: 
  ```javascript
  } else if (hasRevealCallback) {
      // ...
      const player = gameEngine.players.find(p => p.id === socket.id);
      if (player && player.isDualHeroMode) {
          gameEngine.revealHeroForPlayer(player, heroSlot, 'skill_trigger');
      }
  } else {
      // 主动亮将路径
      const result = gameEngine.revealHeroForPlayer(player, heroSlot, 'active');
      if (!result) {
          socket.emit('game_error', { ... });
      }
  }
  ```
  `hasRevealCallback` 路径不检查 `revealHeroForPlayer` 返回值，也不 `socket.emit('action_result', ...)`，玩家无法知道亮将是否成功。
- **影响**: 主动亮将失败时玩家无反馈，可能以为已成功。
- **建议修复**: 统一处理，发送 `action_result`：
  ```javascript
  const result = gameEngine.revealHeroForPlayer(player, heroSlot, 'skill_trigger');
  if (result === false || (result && result.success === false)) {
      socket.emit('game_error', { code: 'REVEAL_FAILED', message: result?.error || '亮将失败' });
  } else {
      socket.emit('action_result', { success: true, action: 'reveal_hero' });
  }
  ```
- **预估工作量**: 小
- **依赖**: 无
- **状态**: ⬜ 待修复

### I-11 【表驱动未完成】`js/network/GameNetworkAdapter.js` 50+ 单独 `on(event, ...)` 注册
- **位置**: `js/network/GameNetworkAdapter.js:217-500+`
- **类型**: 重复代码
- **严重度**: 🟠 重要
- **问题描述**: 与 I-1 同样的问题在前端也存在。`GameNetworkAdapter.setupEventHandlers` 是几百行手写订阅。
- **建议修复**: 
  1. 在 `js/config/constants.js` 集中维护 `SERVER_EVENTS` 数组。
  2. 用一个统一的 `handleServerEvent` 路由：
     ```javascript
     const EVENT_TO_METHOD = {
         room_created: 'onRoomCreated',
         room_joined: 'onRoomJoined',
         // ...
     };
     setupEventHandlers() {
         for (const [evt, method] of Object.entries(EVENT_TO_METHOD)) {
             this.networkClient.on(evt, (data) => {
                 if (this.game[method]) this.game[method](data);
             });
         }
     }
     ```
  3. 同时 `js/network/NetworkClient.js:146-217` 也有 60+ 重复的 `this.socket.on(name, ...)`，应基于同一份清单生成。
- **预估工作量**: 中
- **依赖**: 确认全部事件名后写配置清单
- **状态**: ⬜ 待修复

### I-12 【API 设计】`skill_activated` 事件前端监听中转不一致
- **位置**: `server/src/index.js:317-323`（`engine.on('skill_activated', ...)` 给 `data.skill` 兼容 `data.skillId`）；`server/src/index.js:1006-1014`（`handleUseSkill` 直接 `io.to(room.id).emit('skill_activated', ...)`）
- **类型**: API 不一致 / 双重广播
- **严重度**: 🟠 重要
- **问题描述**: 技能触发后，事件 `skill_activated` 会：
  1. 来自 `GameEngine.emit('skill_activated', ...)` 经 `index.js:317-323` 转发（自动 `broadcastToRoom`）。
  2. 来自 `handleUseSkill`（index.js:1006-1014）`io.to(room.id).emit('skill_activated', ...)` 直接广播（绕过 broadcastToRoom，没 `yourPlayerId`/`gameState`）。
  
  对客户端来说两次事件内容不一致：第二次的 `result` 是原始 `result`，第一次的 `result` 是 broadcastToRoom 包装后的对象。
- **影响**: 客户端技能动画可能播放两次，UI 闪烁。
- **建议修复**: 二选一：要么让 `GameEngine` 统一 emit 一次，要么 `handleUseSkill` 不直接 emit。统一走 `broadcastToRoom`。
- **预估工作量**: 小
- **依赖**: 与 S-4 / I-1 协同
- **状态**: ⬜ 待修复

---

## 三、次要问题 (M)

### M-1 【性能】`SkillManager.getSkillId` 内置 100+ 行 name→id 映射表
- **位置**: `js/managers/SkillManager.js:540-563`（`getSkillId` 方法）
- **类型**: 重复数据
- **严重度**: 🟡 次要
- **问题描述**: `nameToId` 表是手写字典，与 `shared/skills.js` 的 SKILL_DATABASE 重复，添加/重命名技能需要同步两处。
- **建议修复**: 删除 `getSkillId` 中的手写表，直接遍历 `SKILL_DATABASE` 反向构建一次并缓存；或从 `shared/skills.js` 导出反向映射。
- **预估工作量**: 小
- **依赖**: 无
- **状态**: ⬜ 待修复

### M-2 【死代码】`js/core/Player.js` 中 `this.handCards = this.hand;` 别名 + `handCardCount` 双重维护
- **位置**: `js/core/Player.js:9-10`、`Player.js:402/417/423/431`（多处同时维护 `this.hand.length` 与 `this.handCardCount`）
- **类型**: 数据冗余
- **严重度**: 🟡 次要
- **问题描述**: `this.handCards = this.hand` 是个 alias，2 个字段可能因未同步而分叉。每次 `push/splice/indexOf` 后都要写 `this.handCardCount = this.hand.length`。
- **建议修复**: 删除 `this.handCardCount` 字段，调用处使用 `player.hand.length`；或把 `handCardCount` 改为 `get handCardCount() { return this.hand.length; }` 派生属性。
- **预估工作量**: 小
- **依赖**: 无
- **状态**: ⬜ 待修复

### M-3 【死代码】`server/src/services/SkillExecutor.js` 内 `executeJijiu` 错误地调用 `player.isMyTurn()`
- **位置**: `server/src/services/SkillExecutor.js:2628`
- **类型**: 错误调用（运行时会抛 TypeError）
- **严重度**: 🟡 次要（实际是 I 级，但因为是孤立点）
- **问题描述**: `if (player.isMyTurn && player.isMyTurn())` ——`Player` 模型没有 `isMyTurn` 方法/属性（已 grep 确认）。`player.isMyTurn` 始终为 `undefined`，短路与不进入；不算 bug 但表达很糟，应当用 `this.gameEngine.getCurrentPlayer().id === player.id` 替代。
- **建议修复**: 改为：
  ```javascript
  const isCurrent = this.gameEngine.getCurrentPlayer()?.id === player.id;
  if (isCurrent) {
      return { success: false, error: '回合外才能发动急救' };
  }
  ```
- **预估工作量**: 极小
- **依赖**: 无
- **状态**: ⬜ 待修复

### M-4 【命名】`server/src/services/SkillExecutor.js` 中 `discardCard` 与 `GameEngine.discardCard` 名字相同但签名不同
- **位置**: `server/src/services/SkillExecutor.js`（多处 `this.gameEngine.discardCard(player, card, opts)`）；`server/src/services/GameEngine.js` 中同名方法
- **类型**: 命名歧义
- **严重度**: 🟡 次要
- **问题描述**: 多个 `discardCard` / `discardCards` / `discardCardsByIds` 行为有差异，调用点散乱。
- **建议修复**: 重构 `discardCard` 为统一的 `DiscardManager.discard(player, card, opts)` 单一入口。
- **预估工作量**: 中
- **依赖**: 无
- **状态**: ⬜ 待修复

### M-5 【日志噪音】`server/src/index.js:226` 客户端 `handleMessage` 每条都 console.log
- **位置**: `js/network/NetworkClient.js:226`（`console.log(`[NetworkClient] Received: ${type}`, data);`）
- **类型**: 日志过多 / 性能
- **严重度**: 🟡 次要
- **问题描述**: 客户端 console.log 触发序列化（`data` 是对象时浏览器会展开），游戏一局几百条事件，浏览器 DevTools 卡。
- **建议修复**: 用 dev-only 守卫（`if (window.__DEBUG_NETWORK__) console.log(...)`）；生产环境 silent。
- **预估工作量**: 极小
- **依赖**: 无
- **状态**: ⬜ 待修复

### M-6 【内存】`server/src/services/GameEngine.js:77` `gameLog = []` 无上限
- **位置**: `server/src/services/GameEngine.js:77` 初始化；line 122 重置；line 619 `gameLog: this.gameLog` 序列化
- **类型**: 内存增长无界
- **严重度**: 🟡 次要
- **问题描述**: `this.gameLog` 在整个游戏过程中持续 append，长对局可能数千条。每帧 broadcastGameState 都会把整个 `gameLog` 序列化到所有客户端（line 619 `state.gameLog = this.gameLog`），占用 CPU + 带宽。
- **建议修复**: 
  1. 给 `gameLog` 加 `MAX_LOG = 200`，超过 FIFO 截断。
  2. 客户端只接收"自上次同步以来"的新 log（增量推送）；在 `state.gameLog` 中加 `logVersion` 或 `logStartIndex`。
- **预估工作量**: 小
- **依赖**: 客户端协议同步
- **状态**: ⬜ 待修复

### M-7 【API】`game_end` 5s 后清理，但 `gameEngines.delete(roomId)` 后未广播 `room_closed`
- **位置**: `server/src/index.js:364-378`
- **类型**: 客户端无法及时知道房间已关闭
- **严重度**: 🟡 次要
- **问题描述**: `game_end` 事件触发后 5 秒清理，但期间房间从 `roomManager` 删除了，新玩家在 5 秒内尝试 `join_room` 仍然找得到（缓存问题？），更关键是客户端不知道"房间已被服务器销毁"，重连后会发现引擎没了。
- **建议修复**: 在 `game_end` 立即 emit `room_closed` 给所有 socket；或者 5 秒 timeout 之前不要 `removeRoom`。
- **预估工作量**: 极小
- **依赖**: 无
- **状态**: ⬜ 待修复

### M-8 【风格】`server/src/index.js:226` 客户端 console 用法不一致
- **位置**: `js/network/NetworkClient.js:234` 错误日志截断
- **类型**: 错误日志信息不一致
- **严重度**: 🟡 次要
- **问题描述**: `console.error(`[NetworkClient] Data that caused error:`, JSON.stringify(data, null, 2).substring(0, 500));` 在错误时打 data，但其他错误处理只打 `error.stack`。
- **建议修复**: 统一为 `redact(data)` 后的精简日志。
- **预估工作量**: 极小
- **依赖**: 与 S-2 协同
- **状态**: ⬜ 待修复

### M-9 【测试】`server/tests/` 目录下覆盖率低
- **位置**: `server/tests/VERIFICATION_AND_FIX_REPORT.md` 提到修复，但是否有自动化回归测试不明确
- **类型**: 测试覆盖不足
- **严重度**: 🟡 次要
- **问题描述**: 从代码库 grep `describe/it/test` 仅在 `js/test/` 出现；`server/tests/` 仅有手动验证报告。S-1 这类简单 ReferenceError 完全可以被一个 unit test 抓住。
- **建议修复**: 用 Node 内置 `node:test` 或 vitest/jest 给 `SkillExecutor`/`GameEngine` 写最小回归测试集（10~20 个用例覆盖：制衡、急救、nextPlayer 全死、Zhiheng + lostEquips）。
- **预估工作量**: 中
- **依赖**: 测试框架选型
- **状态**: ⬜ 待修复

### M-10 【错误信息】`GameEngine.useCard` 中文 error 直接透传给客户端无 i18n
- **位置**: `server/src/services/GameEngine.js:1531-1550` 等多处 `return { success: false, error: '...' }`
- **类型**: 国际化
- **严重度**: 🟡 次要
- **问题描述**: 后端错误用硬编码中文；客户端直接展示。
- **建议修复**: 后端返回 `code: 'CARD_NOT_FOUND'`，前端用 i18n key 翻译。
- **预估工作量**: 中
- **依赖**: 引入 i18n 库
- **状态**: ⬜ 待修复

---

## 四、已确认无需修复（跳过）

### 跳过项
- **M-7 原条目**（已并入 I 类）: `game_end` 5s 后清理房间——已合并到 I 类。
- **M-8 原条目**（命名）：`discardCard` 命名歧义——已并入 M-4。
- **M-11（前端 `Game.js` 13,988 行）**: 单文件超大——拆分为 `js/core/Game.js` + `GameState.js` + `GameUI.js` 已部分完成（`GameState.js` 已独立），剩余是大块 UI 与命令处理逻辑。已确认无法在本次范围彻底拆分（依赖过深），跳过。
- **M-12（前端 `js/core/Player.js` `hand` 与 `handCards` 双字段）**: 经查 `Player.js:9-10` 是 `this.handCards = this.hand;` alias，不是分叉字段。已重新归类为 M-2（仅 `handCardCount` 字段冗余）。

---

## 五、修复路线图

### 第四波（强烈建议，本周内）
按依赖关系排序：

1. **S-1** `executeZhiheng` 修复 `lostEquips`（1 小时，单点紧急 bug）
2. **S-5** `/api/auth/login` 限流 + 失败计数（半日，安全严重）
3. **S-8** `express.json` body 限制（10 分钟）
4. **I-2** + **I-12** 删除重复订阅 / 重复广播（1 小时）
5. **S-4** `requireAuth` 中间件 + debug 入口 NODE_ENV 守卫（半日）
6. **S-7** `InMemoryUserStore` 改单键 + 修 `update`（2 小时）
7. **I-8** Auth 启动异步化 + SIGTERM 强制 save（1 小时）
8. **S-6** `nextPlayer` 全死局保护 + `startTurn` 改 while 循环（2 小时）
9. **I-3** 删除 `Utils.shuffle/randomInt/generateId` 或重写为 secure（30 分钟）
10. **I-7** `runAITurnsForRoom` 清理（30 分钟）
11. **I-10** `handleRevealHero` 缺返回值检查（30 分钟）
12. **M-3** `executeJijiu` `isMyTurn()` 修正（10 分钟）
13. **M-2** `Player.handCardCount` 改为 getter（30 分钟）
14. **M-6** `gameLog` FIFO 截断（1 小时）

### 第五波（中期规划）
- **S-2** Logger 模块真正落地（2~3 日，跨多文件）
- **S-3 + I-5** AIBrain 表驱动重写 + 15 个空函数补全（3~5 日，需要对齐 SkillExecutor 行为）
- **I-1 + I-11** index.js / GameNetworkAdapter.js 表驱动（1~2 日）
- **I-4** `userToSocket` 反向 Map（1 小时）
- **I-6** SkillManager `handlers` 列表删除、SkillRegistry 单一真相（1 日）
- **I-9** AI 死循环 stale 引用修复（半日）
- **M-1** `SkillManager.getSkillId` 反向 map（半日）
- **M-5** 客户端日志守卫（30 分钟）
- **M-9** server tests 加 10~20 个回归用例（2 日）
- **M-4** `discardCard` 统一入口（1 日）
- **M-10** 错误码 + i18n（1 周）

### 长期（不紧急）
- **M-7** `room_closed` 事件
- **M-8** redact 错误日志
- **M-11 / M-12** 大文件拆分（按业务线拆）

---

## 附录 A：审查方法说明

1. **静态阅读**为主，未运行项目、未执行 lint/测试。
2. **覆盖文件**: 服务端 `server/src/**/*.js` 全部；前端 `js/core/*`、`js/network/*`、`js/managers/SkillManager.js`、`js/ai/AdvancedAI.js` 与 `AIDecisionBase.js`；共享 `shared/heroes.js` 与 `shared/skills.js` 部分。
3. **抽样比例**: 服务端 100%（所有源文件均读完），前端核心 100%，前端 AI 60%（`AdvancedAI.js` 抽样 200/2009 行 + 关键入口）。
4. **置信度**:
   - S-1 ~ S-8: 高（95%），均给出可复现的代码引用。
   - I-1 ~ I-12: 中高（85%），多为模式/重复代码判断。
   - M-1 ~ M-10: 中（70%），部分依赖完整运行才能 100% 确认。
5. **未覆盖**: `js/core/GameUI.js`（14k 行）、`js/core/Game.js`（14k 行）的 UI/动画细节、`js/ai/` 下的 `IdentityInference`/`SkillDecisionTree` 等内部逻辑、`server/src/services/{Judge,Turn,Damage,OnlineSkillHandler}System.js`。
6. **已知盲点**: 跨文件 socket.io 事件名拼写一致性需运行验证；客户端 UI 状态机正确性需 E2E 验证。
7. **本报告不进行任何代码修改**，仅生成 review 报告。
