# 转化牌技能改为按钮主动发动 — 实施报告

## 概述

将转化牌技能（武圣/龙胆/奇袭/连环）从"卡牌驱动"改为"技能驱动"架构。用户现在可以通过点击技能按钮主动发动转化，无需先点一张手牌触发转化提示。

## 改动架构

### 改动前（卡牌驱动）
```
用户点手牌 → selectCard 检测可转换 → askForConversion 弹框 → 用户确认 → processNormalCardSelect
```
问题：用户无法主动"我要发动武圣"，必须先点一张红牌才能触发转化选项。

### 改动后（技能驱动）
```
用户点技能按钮 → activateConvertSkill → askForHandSelect 过滤可转化牌 → 选源牌 → [连环: 使用/重铸选择] → 构造 effectiveCard → 单机 processNormalCardSelect / 联机 broadcastAction(useSkill)
```

## 设计原则落实

| 原则 | 落实方式 |
|------|---------|
| 不硬编码 | 转化条件由元数据 `convertFilter` 字段驱动，新增转化牌技能只需添加元数据 + 过滤函数 |
| 复用基础设施 | 复用 askForHandSelect、processNormalCardSelect、showSkillTargets、broadcastAction、askForLianhuanChoice、executeLianhuanRecast |
| 责权区分明确 | SkillConvertHelper 只管转化协议纯函数；activateConvertSkill 只管流程编排；GameUI 只管按钮显示 |
| 入口统一 | continueActivateSkill 中 `if (skill.activatable && skill.isConvert)` 统一路由，避免 switch-case |
| 提取公共函数 | getConvertibleCards / createEffectiveCard / getValidConvertTargets / getMaxTargetsFor |

## Bug 影响分析

### a. bug 是否由架构造成？
**是。** 原架构是"卡牌驱动"（点手牌→检测→弹框），转化条件硬编码在 selectCard 中。新架构改为"技能驱动"（元数据声明→按钮显示→统一处理器），新增转化牌技能只需在 SKILL_DATABASE 添加元数据。

### b. 是否由辅助函数造成？
**是。** selectCard 中的转化检测逻辑和 askForConversion 中的 effectiveCard 构造逻辑都是重复硬编码。提取为 SkillConvertHelper.js 公共函数，由元数据驱动。

### c. bug 的影响
- **直接影响**：4 个转化牌技能现在可以主动发动
- **保留**：被动响应路径（南蛮入侵时武圣红牌当杀）、朱雀羽扇转化提示
- **服务端无需改动**：onActivateSkill 已完整实现

## 修改文件清单

| 文件 | 改动 |
|------|------|
| `shared/skills.js` | 4 技能新增 activatable/isConvert/convertTo/convertFilter/convertSourceLabel/convertRecastable |
| `js/config/heroes.js` | 技能对象构建补充新字段（关键：否则 player.skills 读不到） |
| `server/src/config/heroes.js` | 服务端技能对象构建同步（双端一致） |
| `js/utils/SkillConvertHelper.js` | **新建**：CONVERT_FILTER_FUNCTIONS + 4 个辅助函数 |
| `index.html` | 引入 SkillConvertHelper.js |
| `js/core/GameUI.js` (L313) | 按钮显示条件加 `skill.activatable` |
| `js/core/Game.js` (L5437) | switch 前插入 isConvert 统一分支 |
| `js/core/Game.js` (新增方法) | activateConvertSkill + _findCardEl |
| `js/core/Game.js` (selectCard) | 清理 wusheng/longdan/qixi/lianhuan 转化逻辑，仅保留 hasZhuque |
| `server/tests/unit/utils/SkillConvertHelper.test.js` | **新建**：22 个测试用例 |

## 测试结果

```
✓ tests/unit/utils/SkillConvertHelper.test.js (22 tests) 29ms
✓ tests/unit/ui/HandAreaModeManager.test.js (14 tests) 42ms
✓ tests/unit/skills/LongdanSkill.test.js (21 tests) 57ms
✓ tests/unit/skills/WushengSkill.test.js (21 tests) 61ms
✓ tests/unit/skills/LianhuanSkill.test.js (27 tests) 76ms
✓ tests/unit/skills/QixiSkill.test.js (35 tests) 90ms

Test Files  6 passed (6)
Tests  140 passed (140)
```

## 4 个技能的转化配置

| 技能 | convertTo | convertFilter | convertSourceLabel | convertRecastable |
|------|-----------|---------------|--------------------|--------------------|
| 武圣 | sha（杀） | red（红色牌） | 红色牌 | — |
| 龙胆 | sha（杀） | shan（闪） | 闪 | — |
| 奇袭 | guohe（过河拆桥） | black（黑色牌） | 黑色牌 | — |
| 连环 | tiesuo（铁索连环） | club（梅花牌） | 梅花牌 | true（支持重铸） |

## 扩展指南

未来新增转化牌技能只需 3 步：
1. 在 `shared/skills.js` 中添加技能元数据（activatable/isConvert/convertTo/convertFilter 等）
2. 在 `js/utils/SkillConvertHelper.js` 的 `CONVERT_FILTER_FUNCTIONS` 中添加过滤函数（如果用新的 filter key）
3. 服务端实现对应的 Skill 类（onActivateSkill + 卡牌转换协议）

无需修改 GameUI、Game.selectCard、continueActivateSkill 等业务代码。
