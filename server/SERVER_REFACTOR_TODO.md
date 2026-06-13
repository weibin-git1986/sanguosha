# 服务器端重构任务清单（2026-06-13 Review 产出）

> 用途：基于 2026-06-13 服务器端 Review 结果形成的可执行重构任务文档。
> 维护方式：每完成一个任务，在对应章节追加完成记录（含 commit hash + 关键指标）。
> 测试基线：**89 文件 / 1841 用例通过** | 1 跳过 | 0 失败。

---

## 任务总览（按优先级 + 状态排序）

| 状态 | 优先级 | 任务 | 涉及行数 | 风险 | 预计工时 |
|------|--------|------|---------|------|---------|
| ✅ | 🔴 P0 | OnlineSkillHandler 死代码整文件删除 | -641 | 🟢 低 | ~30 分钟 |
| ✅ | 🟢 P5 | 锁定技 inline `hasSkill` 替换为统一接口 | ~10 处 | 🟢 低 | ~1 小时 |
| ✅ | 🟢 P6 | GameEventRouter + SkillExecutor 完整审计（产出 P3 重设计） | 纯审计 | 🟢 低 | ~30 分钟 |
| ✅ | P3.1 | **死代码清理**（findResponseCard/hasHandler/checkSkillTrigger/TRIGGER_ALIASES/registerModifier） | -100 | 🟢 低 | ~30 分钟 |
| ⏳ | 🔴 P1 | 装备技能类化（22 个 inline → EquipmentSkill） | ~300 | 🟡 中 | ~3-4 小时 |
| ⏳ | 🟡 P2 | 4 个装备技能 + `executeSkill` 入口清理 | ~150 | 🟡 中 | ~1 小时 |
| ⏳ | 🟡 P3.2-3.8 | SkillExecutor 完整迁移剩余阶段（装备类化/助手下放/executeSkill 整合/getActive 整合/SkillEffectHandler/测试改造/文件删除） | ~345 | 🟠 中高 | ~7-9 小时 |
| ⏳ | 🟡 P4 | GameEngine.js 进一步拆分（6498 行） | 待定 | 🟠 中高 | ~4+ 小时 |

**预期总收益**：~1500+ 行代码减少 + 23 个死代码方法清理 + 22 个 inline 装备效果类化

**P6 关键发现**（详见后文）：
- SkillExecutor.js 595 行可分为 4 类：实代码 4 助手 + 4 装备执行 + 死代码 6 方法 + 冗余代理 2 方法
- 完整迁移需 6 阶段 8-10 小时，最终彻底删除 SkillExecutor.js + SkillEffectHandler 类
- 阶段 3.1（死代码清理 30 分钟）可立即执行，零风险

---

## 🔴 P0：OnlineSkillHandler 死代码整文件删除

### 任务目标
彻底删除 [OnlineSkillHandler.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/OnlineSkillHandler.js)（641 行），清理 `GameEngine.js:142` 的实例化。

### 现状证据
- **0 处外部调用**：`grep -rn "onlineSkillHandler\." server/src` → 仅找到 `GameEngine.js:142` 的实例化
- 23 个 `executeXxx` 方法中：
  - **11 个 stub**（已迁移，仅返回错误）：executeBeige/Duanchang/Fangzhu/Jieyin/Dingpin/Faen/Juece/Wansha/Weimu/Fencheng/Leiji
  - **12 个仍含实代码（死代码）**：executeHangshang/Jiushi/Tianyi/Niepan/Luanwu/Mieji/Qicai/Liuli/Tianshu/Buqu/Guidao
- 末尾 `export const onlineSkillHandler = null;` 明确标注已废弃
- [index.js:635](file:///e:/WB/CODE/kimi_sanguosha/server/src/index.js#L635) 走的是 `skillExecutor.executeSkill`，不依赖 OnlineSkillHandler

### 执行步骤

#### Step 1：审计外部依赖
```bash
# 确认 0 处调用
grep -rn "OnlineSkillHandler\|onlineSkillHandler" server/src --include="*.js" | grep -v "OnlineSkillHandler.js"
```
**预期结果**：仅 1 行（`GameEngine.js:142` 实例化）

#### Step 2：删除文件
```bash
git rm server/src/services/OnlineSkillHandler.js
```

#### Step 3：清理 GameEngine 实例化
- 删除 [GameEngine.js:6](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L6) `import { OnlineSkillHandler } from './OnlineSkillHandler.js';`
- 删除 [GameEngine.js:142](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L142) `this.onlineSkillHandler = new OnlineSkillHandler(this);`

#### Step 4：回归测试
```bash
cd server && npx vitest run
```
**通过标准**：89 文件 / 1841 用例通过，0 失败

#### Step 5：提交
```bash
git add -A
git commit -m "refactor(server): 删除 OnlineSkillHandler 死代码（641 行，23 个废弃方法）"
```

### 完成记录
- **2026-06-13 ✅ 完成**
  - 删除文件 `server/src/services/OnlineSkillHandler.js`（641 行）
  - 清理 `GameEngine.js:6` 的 import
  - 清理 `GameEngine.js:142` 的实例化
  - 测试结果：89 文件 / 1841 用例通过 | 1 跳过 | 0 失败（与基线完全一致）
  - 影响：MIGRATION_CLIENT_TODO.md 与 11 个 Skill 类的历史注释保留作为迁移记录（提及"已死代码清理"事实）

---

## 🟢 P5：锁定技 inline `hasSkill` 替换为统一接口

### 任务目标
将项目内仍存在的 inline `hasSkill` 判断替换为 SkillRegistry 统一接口调用（来源：[bootstrap.js:196](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js#L196) 注释的 P2 任务）

### 5 个锁定技映射表

| 技能 | 统一接口 | 替代位置 | 现状 |
|------|---------|---------|------|
| 空城 | `canBeTargetedByCard` | 选目标时的锦囊过滤 | 待查 |
| 帷幕 | `canBeTargetedByCard` | 选目标时的锦囊过滤 | 待查 |
| 咆哮 | `getShaUsageLimit` | `ShaUseSystem` 内 `hasSkill('咆哮')` | ✅ 已迁移（[GameEngine.js:5041](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L5041)）|
| 无双·杀 | `getRequiredShanCountForSha` | `ShaUseSystem.handleTimingBeforeShaResolve` 上方 | ✅ 已迁移（[ShaUseSystem.js:141](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ShaUseSystem.js#L141)）|
| 无双·决斗 | `getRequiredShaCountForJuedou` | 决斗流程内 | 待查 |
| 完杀 | `canRescueWithTao` | 濒死救援流程 | 待查 |

### 执行步骤

#### Step 1：审计所有 inline `hasSkill` 调用点
```bash
grep -n "hasSkill('空城')\|hasSkill('帷幕')\|hasSkill('咆哮')\|hasSkill('无双')\|hasSkill('完杀')" server/src/services/*.js
```

#### Step 2：逐个替换为统一接口
参考 [GameEngine.js:5041-5047](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L5041-L5047) 已有迁移模式：
```javascript
// 旧：if (player.hasSkill('咆哮')) { ... }
// 新：context.shaLimit = this.skillRegistry?.getShaUsageLimit(player) || 1;
```

#### Step 3：回归测试 + 提交

### 完成记录
- **2026-06-13 ✅ 完成**
  - **咆哮**：GameEngine.js:5039 `handleTimingModifyShaLimit` 内联 `hasSkill` → `skillRegistry.getShaUsageLimit()`；TurnManager.getShaLimit 整方法删除（**死代码**，0 调用）
  - **空城**：GameEngine.js:4915 → `canBeTargetedByCard()` 统一接口
  - **帷幕**：GameEngine.js:4935 → `canBeTargetedByCard()` 统一接口
  - **完杀**：GameEngine.js:2868 (`handleDyingAsync`) + :5291 (`handleTimingBeforeUseCard`) → `canRescueWithTao()` 统一接口
  - **附带 bug 修复**：删除 `wanshaActive` 标志同时误删了 `currentPlayer` 局部变量，导致 急救 技能判断失效。已在 Step 4 复测时发现并修复（重新声明 `currentPlayer` 用于 急救助人判断）
  - 测试结果：89 文件 / 1841 用例通过 | 1 跳过 | 0 失败（与基线完全一致）

### 附带发现（已记录在 P3 待处理）
- **GameEngine.js:4928-4936 `hasSkill('谦逊')` 兜底块已变为死代码**（谦逊在第 12 批已通过 `canBeTargetedByCard` 统一接口处理，line 4900-4912 已 `return;` 早退，line 4928-4936 不可达）。建议 P3 拆分时清理。

---

## 🔴 P1：装备技能类化（22 个 inline → EquipmentSkill）

### 任务目标
将 3 个文件中的 22 处 inline 装备效果全部迁移为 `EquipmentSkill` 子类，统一通过 SkillRegistry 调度。

### 基础设施（已就绪）
- [BaseSkill.js:605-621](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/BaseSkill.js#L605-L621) `EquipmentSkill` 基类
- [BaseSkill.js:27-34](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/BaseSkill.js#L27-L34) `SKILL_SOURCES.EQUIPMENT` 枚举
- [Deck.js:607-771](file:///e:/WB/CODE/kimi_sanguosha/server/src/models/Deck.js#L607-L771) `CARD_TEMPLATES` 装备元数据

### 22 处 inline 装备效果全表

#### A. [GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js)（6 处）

| 行号 | 装备 | 触发时点 | 类名 | 优先级 |
|------|------|---------|------|-------|
| 743-744 | -1 马 | `modifyDistance` | `HorseMinusSkill` | 1 |
| 744 | +1 马 | `modifyDistance` | `HorsePlusSkill` | 1 |
| 1339 | 方天画戟 | `modifyShaTarget` | `FangtianSkill` | 2 |
| 1523 | 朱雀羽扇 | `beforeShaUse` | `ZhuqueSkill` | 2 |
| 2179 | 藤甲 | `beforeAoe` | `TengjiaSkill` | 2 |
| 4845 | 白银狮子 | `afterEquipLost` | `BaiyinSkill` | 3 |
| 5045 | 诸葛连弩 | `modifyShaLimit` | `ZhugeSkill` | 2 |
| 5387 | 八卦阵 | `producingShan` | `BaguaSkill`（已部分迁移）| 1 |

#### B. [ShaUseSystem.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ShaUseSystem.js)（11 处）

| 行号 | 装备 | 触发时点 | 类名 | 优先级 |
|------|------|---------|------|-------|
| 87 | 雌雄双股剑 | `afterShaTargeted` | `CixiongSkill` | 3 |
| 258 | 青钢剑 | `beforeShaResolve` | `QinggangSkill` | 2 |
| 267-270 | 仁王盾 | `beforeShaResolve` | `RenwangSkill` | 2 |
| 273-278 | 藤甲（杀）| `beforeShaResolve` | `TengjiaShaSkill`（与 AOE 合并为 `TengjiaSkill`）| 2 |
| 303 | 贯石斧 | `afterShaDodged` | `GuanshiSkill` | 3 |
| 329 | 青龙偃月刀 | `afterShaDodged` | `QinglongSkill` | 3 |
| 360-411 | 猛进（兜底）| `afterShaDodged` | `MengjinSkill`（已迁移，需删除兜底）| 3 |
| 429 | 寒冰剑 | `beforeShaHit` | `HanbingSkill` | 3 |
| 475 | 麒麟弓 | `afterShaHit` | `QilinSkill` | 3 |

#### C. [DamageSystem.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/DamageSystem.js)（1 处）

| 行号 | 装备 | 触发时点 | 类名 | 优先级 |
|------|------|---------|------|-------|
| 47 | 古锭刀 | `onCausingDamage` | `GudingSkill` | 2 |

### 时点设计原则（参考 project_memory）
- 与"杀是否有效"相关 → `beforeShaResolve`
- 与"目标能否闪"相关 → `canRespondShan`
- 与"出闪方式"相关 → `producingShan`（八卦阵）
- 与"帮忙出闪"相关 → `askingForShan`
- 跨距离修改 → `modifyDistance` / `modifyAttackRange`
- 跨伤害增量 → `onCausingDamage`（古锭刀）
- 装备丢失触发 → `afterEquipLost`（白银狮子）
- 杀前转换 → `beforeShaUse`（朱雀羽扇）

### 装备映射官方规则（必须审核）
**重要**：每迁移一个装备，**必须**对照 [三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) + [三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md)（用户硬约束 2026-06-10）

**审核完成清单**：
- [ ] 诸葛连弩
- [ ] 雌雄双股剑
- [ ] 青钢剑
- [ ] 寒冰剑
- [ ] 古锭刀
- [ ] 仁王盾
- [ ] 藤甲
- [ ] 八卦阵
- [ ] 方天画戟
- [ ] 麒麟弓
- [ ] 贯石斧
- [ ] 青龙偃月刀
- [ ] 朱雀羽扇
- [ ] 白银狮子
- [ ] -1 马 / +1 马

### 重构模板（参照 [QianxiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QianxiSkill.js) 模式）

```javascript
// server/src/skills/skills/ZhugeSkill.js
import { EquipmentSkill } from '../BaseSkill.js';

export const ZHUGE_META = {
    id: 'zhuge',
    name: '诸葛连弩',
    source: 'equipment',
    type: 'locked',
    behavior: 'passive',
    revealBehavior: 'auto'
};

export class ZhugeSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super(meta, engine);
        this.triggers = ['modifyShaLimit'];
    }
    onModifyShaLimit(ctx, player) {
        if (this._isEquippedBy(player, 'zhuge')) {
            ctx.shaLimit = 999;
        }
    }
    _isEquippedBy(player, key) {
        return player.equipments?.weapon?.key === key;
    }
}
```

### 执行步骤（按 3 阶段）

#### 阶段 1.1：基础装备（5 个，~1 小时）
1. ZhugeSkill（诸葛连弩）— modifyShaLimit
2. BaiyinSkill（白银狮子）— afterEquipLost
3. QinggangSkill（青钢剑）— beforeShaResolve
4. RenwangSkill（仁王盾）— beforeShaResolve
5. TengjiaSkill（藤甲）— beforeShaResolve + beforeAoe（合并）

#### 阶段 1.2：交互装备（8 个，~2 小时）
6. CixiongSkill（雌雄双股剑）— afterShaTargeted
7. HanbingSkill（寒冰剑）— beforeShaHit
8. GudingSkill（古锭刀）— onCausingDamage
9. BaguaSkill（八卦阵）— 确认 producingShan 时点（已基本迁移）
10. FangtianSkill（方天画戟）— modifyShaTarget
11. QilinSkill（麒麟弓）— afterShaHit
12. ZhuqueSkill（朱雀羽扇）— beforeShaUse
13. HorseMinusSkill + HorsePlusSkill（坐骑）— modifyDistance

#### 阶段 1.3：追击装备（3 个，~1 小时）
14. GuanshiSkill（贯石斧）— afterShaDodged
15. QinglongSkill（青龙偃月刀）— afterShaDodged
16. 清理 MengjinSkill 兜底（[ShaUseSystem.js:360-411](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/ShaUseSystem.js#L360-L411)）

#### 阶段 1.4：bootstrap.js 注册 + 测试
- 所有 14 个新 Skill 类在 [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) 注册
- 每个 Skill 类配套测试文件
- 回归测试 + 提交

### 完成记录
（待填写）

---

## 🟡 P2：4 个装备技能 + `executeSkill` 入口清理

### 任务目标
将 [SkillExecutor.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) 保留的 4 个装备技能（zhangba/keji/shuangxiong/jiuchi）迁移为 EquipmentSkill 子类，删除 `executeSkill` 入口特判。

### 现状
- [SkillExecutor.js:24-30](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L24-L30) `registerDefaultHandlers` 仅注册 4 个装备
- [SkillExecutor.js:317-431](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L317-L431) 4 个 executeXxx 实现
- [GameEngine.js:4418-4420](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4418-L4420) `activateSkill` 内特判 zhangba 走 `executeZhangbaSkill`
- [GameEngine.js:714-717](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L714-L717) `executeZhangbaSkill` 旧入口
- [index.js:635](file:///e:/WB/CODE/kimi_sanguosha/server/src/index.js#L635) 唯一 `executeSkill` 调用方

### 4 个装备技能

| 装备 | 技能 | 触发时点 | 现有实现 |
|------|------|---------|---------|
| 丈八蛇矛 | 2 张手牌当杀 | `onActivateSkill` | executeZhangba（317-404）|
| 酒 | 翻面当酒（装备效果）| `onActivateSkill` | executeJiuchi（409-417）|
| 克己 | 锁定 | （无）| executeKeji（422-424）|
| 双雄 | 判定不同色 | `onActivateSkill` | executeShuangxiong（429-431）|

### 执行步骤

#### Step 1：写 4 个 EquipmentSkill 子类
- `ZhangbaSkill.js` — `onActivateSkill`（2 张手牌 → 杀）
- `JiuchiSkill.js` — `onActivateSkill`（翻面 → 视为酒）
- `KejiSkill.js` — 锁定技（无时点，纯被动查询接口）
- `ShuangxiongSkill.js` — `onActivateSkill`（判定不同色）

#### Step 2：删除 SkillExecutor 中的 4 个旧实现
- 删除 `registerHandler` 4 行
- 删除 `executeZhangba/Jiuchi/Keji/Shuangxiong` 4 个方法

#### Step 3：删除 GameEngine 中 zhangba 特判
- 删除 [GameEngine.js:4418-4420](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L4418-L4420) `if (skillId === 'zhangba')` 分支
- 删除 [GameEngine.js:714-717](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L714-L717) `executeZhangbaSkill` 整个方法

#### Step 4：index.js 改走统一入口
- [index.js:635](file:///e:/WB/CODE/kimi_sanguosha/server/src/index.js#L635) `skillExecutor.executeSkill` → 改为 `gameEngine.activateSkill`（已统一）

#### Step 5：bootstrap.js 注册 + 测试 + 提交

### 完成记录
（待填写）

---

## 🟡 P4：GameEngine.js 进一步拆分（6498 行）

### 任务目标
将 [GameEngine.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js) 巨型文件按职责进一步拆分。

### 已拆分的子系统（参考）
- CardFlowSystem（17924 字节）✅
- DamageSystem（10994 字节）✅
- DrawPhaseSystem（18203 字节）✅
- ShaUseSystem（26969 字节）✅
- ShanResponseSystem（13221 字节）✅
- WuxieSystem（8881 字节）✅
- JudgeSystem（17861 字节）✅
- ChainStateSystem（10000 字节）✅
- FlipStateSystem（8618 字节）✅
- ShaResponseSystem（11864 字节）✅

### 待拆分候选

| 职责 | 行数 | 建议归属 |
|------|------|---------|
| `startTurn / nextPlayer / endPhase` 回合管理 | ~500 | TurnManager（已存在但仅 4844 字节，存在感弱）|
| `calculateDistance / getAdjacentPlayers` 距离查询 | ~50 | PlayerQueryService（新建）|
| ~30 个 `handleTiming*` 路由 | ~1000 | GameEventRouter（已存在 20363 字节）|
| 各种 inline 装备效果 | ~300 | 各 EquipmentSkill（详见 P1）|

### 建议执行顺序
1. **先完成 P1**（会自然减少 ~300 行）
2. **再完成 P0**（会减少 1 行实例化）
3. **然后评估是否拆分 handleTiming 路由**（核心架构调整，需谨慎）

### 完成记录
（待填写）

---

## 🟢 P6：GameEventRouter + SkillExecutor 完整审计

> **用户目标（2026-06-13）**：把 SkillExecutor 完全迁移出去，它的职能已经都被技能类代替了。
> 因此 P6 任务从"GameEventRouter 审计"升级为"SkillExecutor 完整审计 + 拆解方案"。

### 1️⃣ GameEventRouter 审计结论

**GameEventRouter 与 SkillExecutor 职责完全独立，无整合必要**：

| 类 | 职责 | 与 SkillExecutor 关系 |
|----|------|---------------------|
| **GameEventRouter** | Socket.IO 50+ 事件路由（card_discarded / damage_dealt 等纯转发）| 无重叠 |
| **SkillExecutor** | 技能激活逻辑 + 通用助手方法 | 待拆分 |

`registerTimingHandler` 是 SkillRegistry 时点系统（独立于 engine.on()），由 GameEngine 内部 30+ `handleTiming*` 方法承接，**不归 GameEventRouter 管**。

### 2️⃣ SkillExecutor.js 当前状态（595 行）

#### 实际有调用（REAL CODE）

| 方法 | 行号 | 调用方数 | 备注 |
|------|------|---------|------|
| `askSkillUse(player, opts)` | 196-219 | 21+ Skill 类 + 3 系统 | 必需 |
| `askAndPick(player, opts)` | 221-310 | 6+ Skill 类 | 必需 |
| `requestPlayerChoice(player, opts)` | 67-97 | 12+ Skill 类 | 必需 |
| `requestCard(player, opts)` | 99-115 | 4 处 | 必需 |
| `executeSkill(skillId, ...)` | 36-61 | 1 (index.js:635) | P2 整合 |
| `executeZhangba(player, ...)` | 317-404 | 1 (GameEngine.js:714) | P2 装备类化 |
| `getActiveSkills(player)` | 465-486 | 1 (GameEngine.js:1307) | SkillRegistry 已有 |
| `getConvertSkills(player)` | 488-518 | 2 (GameEngine.js:3864, 3882) | SkillRegistry 已有 |
| `executeJiuchi/Keji/Shuangxiong` | 409-431 | 0（仅 registerDefaultHandlers 调用）| P2 装备类化 |

#### 死代码（DEAD CODE - 0 调用）

| 方法 | 行号 | 备注 |
|------|------|------|
| `findResponseCard` | 132-194 | P3 doc 提及但实际无人调 |
| `discardEquip` | 117-130 | 0 调用 |
| `hasHandler` | 63-65 | 0 调用 |
| `TRIGGER_ALIASES` (static) | 436-451 | 0 调用 |
| `checkSkillTrigger` | 453-463 | 0 调用 |
| `registerHandler` (map wrapper) | 32-34 | 0 外部调用 |

#### SkillEffectHandler 类（519-594 行，独立类）

| 方法 | 行号 | 调用方 | 备注 |
|------|------|--------|------|
| `modifyDamage(source, target, base, type)` | 531-552 | ⚠️ 待确认 | 已被 `triggerTiming('modifyDamageAmount')` 替代 |
| `canUseSkill(skillId, player)` | 554-594 | GameEngine.js:1307 | 走 SkillRegistry 统一接口 |
| `registerModifier(key, fn)` | 527-529 | 0 调用 | 死代码 |

#### 实例化点（2 个）
- `GameEngine.js:140` `this.skillExecutor = new SkillExecutor(this);`
- `GameEngine.js:140` `this.skillEffectHandler = new SkillEffectHandler(this);`

### 3️⃣ SkillExecutor 完整迁移路径（用户目标导向）

> 目标：**最终彻底删除 SkillExecutor.js 和 SkillEffectHandler 类**。

---

## 🔴 P3（重设计）：SkillExecutor 完整迁移

> **原 P3 计划 2 小时已不够**，完整迁移需 8-10 小时，分 6 个阶段。

### 阶段 3.1：死代码清理（~30 分钟）
- 删除 `findResponseCard / discardEquip / hasHandler / TRIGGER_ALIASES / checkSkillTrigger / registerHandler`（共 ~120 行）
- 删除 `SkillEffectHandler.registerModifier`（3 行）
- 测试影响：🟢 0（无外部调用）
- 测试基线：89 文件 / 1841 通过

### 阶段 3.2：装备技能类化（~2 小时，需先做 P2）
- 4 个装备技能迁为 `EquipmentSkill` 子类：
  - **ZhangbaSkill**（丈八蛇矛，~88 行实代码）
  - **JiuchiSkill**（酒诗，~9 行）
  - **KejiSkill**（克己，~3 行）
  - **ShuangxiongSkill**（双雄，~3 行）
- 删除 `registerDefaultHandlers` + 4 个 `executeXxx` + `skillHandlers` Map
- 涉及 `bootstrap.js` 注册 + 4 个新 Skill 类 + 4 个测试文件
- 与 P2 装备技能类化合并实施

### 阶段 3.3：通用助手下放（~2 小时）
4 个必需助手方法下放到 GameEngine 自身：
- `askSkillUse` / `askAndPick` / `requestPlayerChoice` / `requestCard`
- 调用方全部从 `this.engine.skillExecutor.x` 改为 `this.engine.x`（机械替换 ~60 处）
- 测试 mock 同步改造
- 这是 21+ Skill 类的硬性依赖，必须保留

### 阶段 3.4：executeSkill 入口整合（~30 分钟）
- 删除 `SkillExecutor.executeSkill`（P2 完成后仅剩 zhangba 等 4 个 handler）
- `index.js:635` `skillExecutor.executeSkill` → `gameEngine.activateSkill`（已统一入口）

### 阶段 3.5：getActiveSkills / getConvertSkills 整合（~30 分钟）
- 这两个方法在内部已经代理到 SkillRegistry，是冗余层
- `GameEngine.js:1307` `skillExecutor.getActiveSkills` → `this.skillRegistry.getActiveSkills('play')`
- `GameEngine.js:3864, 3882` `skillExecutor.getConvertSkills` → `this.skillRegistry.getConvertSkills(player, 'play')`
- 删除 `getActiveSkills` / `getConvertSkills` 方法

### 阶段 3.6：SkillEffectHandler 处理（~1 小时）
- `canUseSkill` → SkillRegistry 统一接口 `canActivateSkill`
- `modifyDamage` → 已被 `triggerTiming('modifyDamageAmount')` 替代，删除方法
- 若有 fallback 需求，保留 throw stub

### 阶段 3.7：测试改造（~1 小时）
- `server/tests/unit/SkillExecutor.test.js` → 改为测试 GameEngine 新助手
- `server/tests/comprehensive_test.js` 第 1/3/10 章节改造
- `server/tests/phase12_skill_migration.test.js` 部分断言更新
- mock 改造：`e.skillExecutor.askSkillUse` → `e.askSkillUse`

### 阶段 3.8：删除 SkillExecutor.js + SkillEffectHandler 类
- 最终删除两个文件
- 清理 `GameEngine.js:140` 两个实例化
- `server/src/index.js` 中的 import

### 总时间预算

| 阶段 | 工时 | 风险 | 依赖 |
|------|------|------|------|
| 3.1 死代码清理 | 30 分钟 | 🟢 低 | - |
| 3.2 装备技能类化 | 2 小时 | 🟡 中 | P2 框架 |
| 3.3 助手下放 | 2 小时 | 🟡 中 | 21+ Skill 类 |
| 3.4 executeSkill 整合 | 30 分钟 | 🟢 低 | 3.2 |
| 3.5 getActiveSkills 整合 | 30 分钟 | 🟢 低 | - |
| 3.6 SkillEffectHandler | 1 小时 | 🟡 中 | - |
| 3.7 测试改造 | 1 小时 | 🟡 中 | 3.3 |
| 3.8 文件删除 | 15 分钟 | 🟢 低 | 全部 |
| **合计** | **8-10 小时** | - | - |

### 完成记录
（待填写）

---

## P6 完成记录

**2026-06-13 ✅ 完成**
- 审计产出：GameEventRouter 与 SkillExecutor 职责完全独立（无整合必要）
- SkillExecutor.js (595 行) 完整分类清单：
  - 4 个必需助手方法：`askSkillUse` / `askAndPick` / `requestPlayerChoice` / `requestCard`
  - 4 个装备执行方法：`executeZhangba` / `executeJiuchi` / `executeKeji` / `executeShuangxiong`（P2 装备类化目标）
  - 6 个死代码方法：`findResponseCard` / `discardEquip` / `hasHandler` / `TRIGGER_ALIASES` / `checkSkillTrigger` / `registerHandler`
  - 2 个冗余代理方法：`getActiveSkills` / `getConvertSkills`（已代理到 SkillRegistry）
  - 1 个独立类 `SkillEffectHandler`：`canUseSkill` / `modifyDamage` / `registerModifier`
- **形成 P3 重设计 6 阶段方案**（见上方"🔴 P3（重设计）"），目标彻底删除 SkillExecutor.js + SkillEffectHandler 类
- 阶段 3.1 死代码清理可立即执行，🟢 零风险，30 分钟

---

## P3 阶段 3.1 完成记录

**2026-06-13 ✅ 完成 — commit `4046521`**
- **删除 5 个死代码方法**（共 -100 行）：
  - `findResponseCard` (132-194)：0 调用
  - `hasHandler` (63-65)：0 生产调用（仅旧 comprehensive_test.js 引用）
  - `checkSkillTrigger` (453-463)：0 生产调用（仅旧 comprehensive_test.js 引用）
  - `TRIGGER_ALIASES` (静态)：仅被 checkSkillTrigger 内部使用
  - `registerModifier` (527-529)：0 调用
  - `Utils` import：从未被引用
- **P6 审计修正**：
  - `discardEquip` 原计划删除，但实际有 2 个真实调用（GameEngine.js:5626 + GuoseSkill.js:172），需 P3.3 迁移
  - `registerHandler` 仍被 4 个 registerDefaultHandlers 内部调用，将在 P3.2 后成为死代码
- **测试改造**：
  - `phase12_skill_migration.test.js`：删除 findResponseCard 断言
  - `comprehensive_test.js`：清理 5 处死代码引用（hasHandler × 2、checkSkillTrigger × 3）
- **测试基线**：89 文件 / 1840 用例通过 | 1 跳过 | 0 失败
  （移除了 1 个 findResponseCard 死代码断言）
- **文件变更**：
  - `src/services/SkillExecutor.js` -104 行（136 → ~440 行）
  - `tests/phase12_skill_migration.test.js` 注释更新 + 1 断言删除
  - `tests/comprehensive_test.js` -14 行
- **SkillExecutor.js 剩余内容**（~440 行）：
  - 4 个助手方法：requestPlayerChoice / requestCard / discardEquip / askSkillUse / askAndPick
  - 4 个装备执行方法：executeZhangba / executeJiuchi / executeKeji / executeShuangxiong
  - 2 个冗余代理方法：getActiveSkills / getConvertSkills
  - SkillEffectHandler 类（canUseSkill / modifyDamage）
  - 内部机制：registerHandler / registerDefaultHandlers / skillHandlers / executeSkill

---

## 执行顺序建议

```
Day 1（约 2 小时）✅ 已完成
  ✅ P0 删除 OnlineSkillHandler（30 分钟）
  ✅ P5 锁定技接口替换（1 小时）
  ✅ P6 GameEventRouter + SkillExecutor 审计（30 分钟）

Day 2-3（约 4-5 小时）⏳ 待执行
  → P1 装备技能类化（3-4 小时，分 3 阶段）
  → P2 4 个装备技能 + executeSkill 清理（1 小时）

Day 4+（约 13+ 小时）⏳ 待执行
  → P3 SkillExecutor 完整迁移（8-10 小时，6 阶段）— 用户终极目标
  → P4 GameEngine 进一步拆分（4+ 小时）
```

**建议执行顺序**（按依赖关系）：
1. ✅ **P3 阶段 3.1** 死代码清理（30 分钟）— commit `4046521`
2. **P1 → P2**（4-5 小时，为 P3 阶段 3.2-3.4 做准备）
3. **P3 阶段 3.2** 装备技能类化（依赖 P2）
4. **P3 阶段 3.3** 助手下放 GameEngine（4 个方法 ~60 处调用改造）
5. **P3 阶段 3.4** executeSkill 入口整合（依赖 3.2）
6. **P3 阶段 3.5** getActiveSkills/getConvertSkills 整合（需新建 SkillRegistry 接口）
7. **P3 阶段 3.6** SkillEffectHandler 处理
8. **P3 阶段 3.7** 测试改造
9. **P3 阶段 3.8** 删除 SkillExecutor.js + SkillEffectHandler 类（依赖 3.3+3.6+3.7）
10. **P4** GameEngine 拆分（4+ 小时）

**前置条件**：每个任务完成后必须跑 `npx vitest run` 确认 89 文件 / 1840+ 用例通过，0 失败

---

## 版本基线

- **P3.1 commit**：`4046521` (refactor(server): P3 阶段 3.1 死代码清理（-100 行）)
- **测试基线**：89 文件 / 1840 用例通过 | 1 跳过 | 0 失败
- **下次基线检查点**：每个任务完成后立即验证
- **历史 commits**：
  - `f64501e` docs(server): 记录 P6 commit hash 到版本基线
  - `ec73883` docs(server): P6 审计 + P3 重设计 6 阶段方案
  - `8071297` refactor(server): P5 锁定技 inline hasSkill 替换为 SkillRegistry 统一接口
  - `5cfdd05` refactor(server): 删除 OnlineSkillHandler 死代码（641 行）
  - `e2e1dca` chore(server): 提交第 24 批 + 形成服务器端重构任务清单

---

## 关联文档

- [MIGRATION_CLIENT_TODO.md](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/MIGRATION_CLIENT_TODO.md) — 客户端待修点
- [.trae/documents/三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) — 官方规则
- [.trae/documents/三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md) — 流程细则
- [BaseSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/BaseSkill.js) — 技能基类
- [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) — 技能注册启动器
