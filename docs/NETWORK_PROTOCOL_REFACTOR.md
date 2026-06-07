# 网络通讯协议变更说明（2026-06 重构）

> 记录 **阶段 1+2+3+3.1** 服务器端重构对**双端通讯协议**带来的所有影响。
> 客户端需要按本说明对齐数据结构与解析逻辑。

---

## 1. 影响范围总览

| 重构阶段 | 涉及方法 | 协议影响点 | 客户端必须变更？ |
|---|---|---|---|
| 阶段 1 | 删除 7 个死代码 SkillExecutor handler | 无 | 否（无网络协议变化） |
| 阶段 2 | 新增 `SkillExecutor.askSkillUse` | `response_required` emit 包多 3 字段 | **是** |
| 阶段 3 | 新增 `GameEngine.requestResponse` | `response_required` emit 包多 4 字段；`respond` 包多 2 字段 | **是** |
| 阶段 3.1 | `requestResponse` 支持虚拟牌 | `response_required` emit 包多 `virtualOptions`；`respond` 包多 3 字段 | **是** |

---

## 2. `response_required` 事件（Server → Client）

### 2.1 基础字段（重构前已存在）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `playerId` | string | ✅ | 当前需要响应的玩家 ID |
| `responseType` | string | ✅ | 响应类型 key（用于回调路由 + 弹窗路由） |
| `reason` | string | ❌ | 给玩家看的提示文本（中文） |
| `gameState` | object | ❌ | 当前玩家视角的 `getGameState()` 快照（用于 UI 同步） |
| `handCardIds` | string[] | ❌ | 玩家手牌 id 列表（仅手牌选择类响应携带） |
| `timeout` | number | ❌ | 倒计时秒数（默认 `TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT`） |
| `...extraEmitData` | any | ❌ | 业务侧额外数据（如 `targetId`、`availableTargets` 等） |

### 2.2 阶段 2 新增字段（`askSkillUse` 引入）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `sourcePlayerId` | string \| null | ❌ | 伤害来源玩家 ID（仅在 afterDamage 类技能询问时携带） |
| `targetId` | string \| null | ❌ | 技能目标玩家 ID（仅当技能需要目标时携带） |
| `skillName` | string | ❌ | 技能中文名（如 "反馈"、"刚烈"），用于客户端显示技能图标 / 提示 |

> **注意**：`askSkillUse` 不向 `gameState` 注入（玩家只回答 use/pass，不需要手牌数据）。

### 2.3 阶段 3 新增字段（`requestResponse` 引入）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `sourcePlayerId` | string \| null | ❌ | 伤害来源 / 出牌方 |
| `targetPlayerId` | string \| null | ❌ | 技能作用目标 |
| `dyingPlayerId` | string \| null | ❌ | 濒死救援场景下的濒死方 |
| `timeoutMs` | number | ❌ | 服务端等待响应的毫秒值（默认 `TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT`） |
| `countdownMs` | number | ❌ | 客户端 UI 倒计时的毫秒值（默认 `TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT`） |

> **兼容性**：旧的 `timeout`（秒数）字段保留向下兼容。
> 客户端应**优先用 `countdownMs`（毫秒）**，无值时回退 `timeout * 1000`。

### 2.4 阶段 3.1 新增字段（虚拟牌支持）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `virtualOptions` | object \| null | ❌ | 见下方虚拟牌结构 |

`virtualOptions` 结构：

```js
{
    key: string,      // 虚拟牌的 key（如 "jiu" 对应酒）
    name: string,     // 中文显示名（如 "酒"）
    element?: string  // 可选：'fire' | 'thunder' | 'normal'
}
```

> 当 `virtualOptions` 存在时，客户端 UI 应在响应弹窗中**额外渲染一个 "使用虚拟牌" 按钮**，
> 玩家点击后客户端用 `response: virtualOptions.key` + `virtual: virtualOptions` + `viaSkill: <技能中文名>` 上报。

---

## 3. `respond` 消息（Client → Server）

客户端通过 `NetworkClient.sendResponse(response, cardId, extraData)` 发送，落到 `respond` 事件。

### 3.1 基础字段（重构前已存在）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `response` | string | ✅ | `'use' \| 'pass' \| responseType \| (虚拟牌 key 如 'jiu')` |
| `cardId` | string \| null | ❌ | 选中的手牌 ID（不出牌时为 null） |
| `responseType` | string | ✅ | 当前响应的类型（必须与 server 端注册回调的 key 一致） |

### 3.2 阶段 3 新增字段

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `cardIds` | string[] \| null | ❌ | 多张手牌 id（丈八两张合一场景） |
| `convertedBy` | string \| null | ❌ | 技能转化标记，可选值：`'wusheng'` / `'longdan'` / `'jijiu'` / `'zhangba'` / `null`（实牌） |

> **用途**：`convertedBy` 让 server 端 `findResponseCard` 不必再重算手牌转化链，
> 客户端已经识别出手上的红桃当【杀】用了，server 直接信任。

### 3.3 阶段 3.1 新增字段（虚拟牌）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `virtual` | object \| null | ❌ | `{ key, name, element? }`（与 `virtualOptions` 同结构） |
| `viaSkill` | string \| null | ❌ | 发动的技能中文名（如 "酒诗"） |
| `useAs` | string \| null | ❌ | 该牌被视为什么 key 使用（如 "jiu"），影响后续效果判定 |

### 3.4 完整示例

**示例 1：闪避【杀】（实牌，无转化）**

```json
{
  "response": "shan",
  "cardId": "card_123",
  "responseType": "shan"
}
```

**示例 2：武圣转化（红桃当【杀】）**

```json
{
  "response": "sha",
  "cardId": "card_456",
  "responseType": "sha",
  "convertedBy": "wusheng"
}
```

**示例 3：丈八两张合一**

```json
{
  "response": "sha",
  "cardId": "card_789",
  "cardIds": ["card_789", "card_790"],
  "responseType": "sha",
  "convertedBy": "zhangba"
}
```

**示例 4：酒诗视为【酒】（虚拟牌）**

```json
{
  "response": "jiu",
  "cardId": null,
  "responseType": "jiu",
  "virtual": { "key": "jiu", "name": "酒" },
  "viaSkill": "酒诗",
  "useAs": "jiu"
}
```

---

## 4. `requestResponse` 标准化返回（Server 内部）

服务器在 `GameEngine.requestResponse(...)` 内部将客户端响应标准化为：

```js
{
    response: string,                  // 原始 response（'use'/'pass'/responseType/虚拟牌 key）
    cardId: string | null,             // 主牌 id
    cardIds: string[] | null,          // 附加牌 id（丈八）
    virtual: { key, name, element? } | null,  // 虚拟牌对象
    viaSkill: string | null,           // 虚拟牌触发的技能
    useAs: string,                     // 该牌被视为什么 key 使用（决定后续效果）
    convertedBy: string | null,        // 转化技能（实牌场景）
    raw: <originalRespObject>          // 客户端原始响应（debug 用）
}
```

> **关键不变量**：
> - 若响应是虚拟牌：`cardId === null` 且 `virtual !== null`
> - 若响应是实牌：`cardId !== null` 且 `virtual === null`
> - `useAs` 在虚拟牌时 = `virtual.key`；在实牌时 = `responseType`（除非有 `convertedBy`）
> - `useAs` 用于后续效果判定（如 `dealDamageAsync` 检查 `useAs === 'jiu'` 触发酒加成）

### 4.1 `isVirtualUse` 智能检测逻辑

```js
// server 端自动推断（无需客户端显式带 virtual 字段）
const isVirtualUse = !!(resp.virtual || 
    (resp.response && 
     resp.response !== responseType && 
     resp.response !== 'use' && 
     resp.response !== 'pass'));
```

> 这意味着**客户端可以用简化的形式**上报虚拟牌：
> 只把 `response` 设为虚拟牌 key（如 `'jiu'`），server 端会自动识别。

---

## 5. 客户端对齐清单

### 5.1 `ClientEventRouter._onResponseRequired` 需要增加解析

```js
_onResponseRequired(data) {
    // 已有的字段解析
    this.game.handleRemoteResponseRequired?.(data);

    // 【阶段 2】透传新字段到 UI
    if (data.skillName) {
        this.game.pendingSkillName = data.skillName;
    }

    // 【阶段 3】新增 sourcePlayerId/targetPlayerId/dyingPlayerId 透传
    if (data.sourcePlayerId) this.game.lastResponseSource = data.sourcePlayerId;
    if (data.targetPlayerId) this.game.lastResponseTarget = data.targetPlayerId;
    if (data.dyingPlayerId) this.game.lastResponseDying = data.dyingPlayerId;

    // 【阶段 3】优先用 countdownMs（毫秒），回退 timeout（秒）
    const countdownMs = data.countdownMs || (data.timeout ? data.timeout * 1000 : null);
    if (countdownMs) this.game.onlineUI.startResponseTimer(countdownMs / 1000);

    // 【阶段 3.1】虚拟牌 UI
    if (data.virtualOptions) {
        this.game.pendingVirtualOptions = data.virtualOptions;
    }
}
```

### 5.2 `GameResponseDialog` 响应选项需要扩展

```js
// 阶段 2：useSkillUse 场景只需要 'use' / 'pass'
if (data.skillName) {
    options.push({ text: `发动【${data.skillName}】`, value: 'use' });
    options.push({ text: '不发动', value: 'pass' });
}

// 阶段 3.1：虚拟牌场景需要 'useAsVirtual' 按钮
if (data.virtualOptions) {
    options.push({
        text: `使用虚拟【${data.virtualOptions.name}】`,
        value: data.virtualOptions.key,
        virtual: data.virtualOptions,
        viaSkill: data.skillName  // 记录触发的技能
    });
}
```

### 5.3 `NetworkClient.sendResponse` 需要支持新字段

```js
// 现状：sendResponse(response, cardId, extraData)
// 阶段 3/3.1：扩展 extraData 形参支持 cardIds/convertedBy/virtual/viaSkill/useAs

sendResponse(response, cardId = null, extraData = null) {
    // ...已有逻辑...
    const data = { response, cardId, responseType: type };
    if (extraData) Object.assign(data, extraData);
    return this.send('respond', data);
}
```

> 客户端代码可能调用点：`g.networkAdapter.sendResponse('shan', cardId, { /* 透传虚拟牌字段 */ })`

---

## 6. 协议版本号

建议在 `response_required` 中增加 `protocolVersion` 字段（待实施），用于客户端版本兼容判定。

---

## 7. 后续共享方案（见附录）

详见文档末尾 "共享配置方案" 章节，由用户拍板。
