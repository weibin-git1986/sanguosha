# 服务器端重构任务清单（2026-06-13 Review 产出）

> 用途：基于 2026-06-13 服务器端 Review 结果形成的可执行重构任务文档。
> 维护方式：每完成一个任务，在对应章节追加完成记录（含 commit hash + 关键指标）。
> 测试基线：**89 文件 / 1841 用例通过** | 1 跳过 | 0 失败。

---

## 任务总览（按优先级排序）

| 优先级 | 任务 | 涉及行数 | 风险 | 预计工时 |
|--------|------|---------|------|---------|
| 🔴 P0 | OnlineSkillHandler 死代码整文件删除 | -641 | 🟢 低 | ~30 分钟 |
| 🟢 P5 | 锁定技 inline `hasSkill` 替换为统一接口 | ~10 处 | 🟢 低 | ~1 小时 |
| 🔴 P1 | 装备技能类化（22 个 inline → EquipmentSkill） | ~300 | 🟡 中 | ~3-4 小时 |
| 🟡 P2 | 4 个装备技能 + `executeSkill` 入口清理 | ~150 | 🟡 中 | ~1 小时 |
| 🟡 P3 | SkillExecutor.js 拆分（595 → ~150 行） | -445 | 🟠 中高 | ~2 小时 |
| 🟡 P4 | GameEngine.js 进一步拆分（6498 行） | 待定 | 🟠 中高 | ~4+ 小时 |
| 🟢 P6 | GameEventRouter 合并路径审计 | 纯审计 | 🟢 低 | ~30 分钟 |

**预期总收益**：~1500+ 行代码减少 + 23 个死代码方法清理 + 22 个 inline 装备效果类化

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

## 🟡 P3：SkillExecutor.js 拆分（595 → ~150 行）

### 任务目标
将 [SkillExecutor.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js) 内的辅助方法拆分到合适归属。

### 拆分方向

| 当前方法 | 建议归属 | 行数 | 优先级 |
|---------|---------|------|-------|
| `TRIGGER_ALIASES` 静态 | SkillRegistry（项目级常量）| ~20 | 中 |
| `getActiveSkills` / `getConvertSkills` | 已是 SkillRegistry 代理，**删除** | ~30 | 中 |
| `findResponseCard` | 用统一 `isConvert + canConvert` 接口替代 | ~60 | 中 |
| `requestPlayerChoice` / `askSkillUse` / `askAndPick` | 独立 `PlayerQueryService` 或 GameEngine | ~150 | 低 |
| `requestCard` / `discardEquip` | GameEngine 自身 | ~30 | 低 |

### 拆分后 SkillExecutor 形态
```javascript
// 预计保留 ~150 行：
// - 4 个装备技能 executeXxx（P2 完成后会再删 → ~50 行）
// - executeSkill 入口（P2 完成后会删）
// - 兜底 throw stub（防误调用）
```

### 执行步骤

#### Step 3.1：迁移静态常量
- `TRIGGER_ALIASES` → SkillRegistry 顶层常量
- 验证 `getActiveSkills` / `getConvertSkills` 调用方（如已是代理，可直接删除）

#### Step 3.2：findResponseCard 替换
- 参照 [QixiSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/QixiSkill.js) 的 `isConvert + canConvert + getConvertibleCards` 协议
- 改造 wusheng/longdan/zhangba/jijiu 4 个卡牌转换技能类
- 替换 [findResponseCard](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js#L136-L194) 全部调用

#### Step 3.3：询问方法提取
- 评估是否需要独立 `PlayerQueryService.js`
- 或者保留在 SkillExecutor（视项目偏好决定）

#### Step 3.4：测试 + 提交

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

## 🟢 P6：GameEventRouter 合并路径审计

### 任务目标
审计 [GameEventRouter.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEventRouter.js)（20363 字节）是否充分利用，确认所有 `registerTimingHandler` 都经过此 router。

### 执行步骤
```bash
# 1. 列出所有 registerTimingHandler 调用
grep -rn "registerTimingHandler" server/src --include="*.js"

# 2. 确认 GameEngine 中是否仍有直接调用
grep -n "registerTimingHandler" server/src/services/GameEngine.js

# 3. 列出所有 handleTiming* 方法
grep -n "handleTiming[A-Z]" server/src/services/GameEngine.js | wc -l
```

### 完成标准
- 所有 `registerTimingHandler` 都集中在 GameEventRouter 或明确职责的 System
- GameEngine 中无散落的 `registerTimingHandler` 调用

### 完成记录
（待填写）

---

## 执行顺序建议

```
Day 1（约 2 小时）
  → P0 删除 OnlineSkillHandler（30 分钟）
  → P5 锁定技接口替换（1 小时）
  → P6 GameEventRouter 审计（30 分钟）

Day 2-3（约 4-5 小时）
  → P1 装备技能类化（3-4 小时，分 3 阶段）
  → P2 4 个装备技能 + executeSkill 清理（1 小时）

Day 4+（可选，约 6+ 小时）
  → P3 SkillExecutor 拆分（2 小时）
  → P4 GameEngine 进一步拆分（4+ 小时）
```

**前置条件**：每个任务完成后必须跑 `npx vitest run` 确认 89 文件 / 1841 用例通过，0 失败

---

## 版本基线

- **当前 commit**：待定（提交后填入）
- **测试基线**：89 文件 / 1841 用例通过 | 1 跳过 | 0 失败
- **下次基线检查点**：每个任务完成后立即验证

---

## 关联文档

- [MIGRATION_CLIENT_TODO.md](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/MIGRATION_CLIENT_TODO.md) — 客户端待修点
- [.trae/documents/三国杀完整规则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md) — 官方规则
- [.trae/documents/三国杀规则流程细则.md](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md) — 流程细则
- [BaseSkill.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/BaseSkill.js) — 技能基类
- [bootstrap.js](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/bootstrap.js) — 技能注册启动器
