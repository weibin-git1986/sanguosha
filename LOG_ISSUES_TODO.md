# 日志问题待观察清单

> 记录在之前日志审核中发现但未在后续测试中重现的问题。
> 需在后续完整对局测试中持续观察，确认是否为偶发性问题或已自然修复。

## 已修复问题（2026-07-09 批次）

### 高严重度（已修复）
1. **朱雀羽扇转化火杀后伤害类型错误** — GameEngine.js:1774 行 `||` 短路导致 `additionalData.element='fire'` 被 `card.element='normal'` 覆盖。修复：调整优先级为 `additionalData.element || card?.element || 'normal'`。
2. **黄盖游戏结束后无限触发苦肉** — AI 出牌循环未检查 `gameState !== 'playing'`，游戏结束后 AI 继续激活技能。修复：AIBrain.js 内层循环加 gameState 检查 + loseHpAsync 返回 gameEnded:true。
3. **乱武技能重复扣血日志** — loseHpAsync 系统日志 + LuanwuSkill 上下文日志重复。修复：给 loseHpAsync 增加 silentLog 选项，LuanwuSkill 传 silentLog:true，并修复 GameEngine 委托层不传 options 的 bug。

### 确认非 bug（经核查官方规则/用户决策）
1. **法恩在横置时触发** — 官方规则明确"翻面或横置"均触发，非 bug。
2. **青龙偃月刀同一张闪被使用两次** — 牌库有 3 张 (♦ 6) 闪，马超可能手中有 2 张同花色同点数的闪，非 bug。
3. **鬼道使用装备区卡牌** — 用户 2026-06-10 已确认支持手牌+装备区黑色牌，非 bug。

### 中严重度（已修复）
1. **英文花色名暴露** — 反间/悲歌/乱击等技能中花色使用 spade/diamond/heart/club。修复：新增 Utils.formatSuit 公共函数，修复 FanjianSkill/BeigeSkill/LuanjiSkill/GuidaoSkill/JudgeSystem。
2. **英文技能 ID 暴露** — 八卦阵日志显示"通过【bagua】"。修复：ShanResponseSystem 使用 _getSkillName 转中文名。
3. **悲歌效果名英文暴露** — flip/draw/heal/discard。修复：BeigeSkill 增加效果名中文映射。
4. **"草花"不符合规范** — GuidaoSkill/JudgeSystem 用"草花"而非"梅花"。修复：统一复用 Utils.formatSuit。

## 未重现问题列表

### 1. 天义重复触发（疑似）
- **发现场景**：8 人身份局完整对局日志审核
- **现象描述**：太史慈【天义】技能在单次出牌阶段内疑似重复触发（拼点成功后再次发起拼点）
- **预期行为**：天义每回合仅可发动一次拼点
- **状态**：未重现，需在 20 场 8 人对局中重点观察太史慈相关日志
- **关联文件**：TianyiSkill.js

### 2. 悲歌时序（疑似）
- **发现场景**：8 人身份局完整对局日志审核
- **现象描述**：蔡琰【悲歌】技能触发时序疑似异常（受伤后悲歌询问与后续时点顺序混乱）
- **预期行为**：角色受到杀伤害后 → 悲歌询问 → 后续伤害后时点
- **状态**：未重现，需观察蔡琰受杀伤害时的日志时序
- **关联文件**：BeigeSkill.js
- **注意**：BeigeSkill 中方块摸牌和梅花弃牌效果用了 IIFE `(async () => { ... })()` 不 await，可能产生时序倒置，需后续观察

### 3. 无双效果日志（疑似）
- **发现场景**：8 人身份局完整对局日志审核
- **现象描述**：吕布【无双】技能效果触发时，日志中无双效果描述不完整或缺失
- **预期行为**：无双触发时应有明确日志记录"目标需打出两张闪"或"对方需打出两张杀"
- **状态**：未重现，WushuangSkill.js 已有 _emitSkillActivated 日志输出，需观察实战是否触发
- **关联文件**：WushuangSkill.js

## 观察方法

在 20 场 8 人 8 回合对局中：
1. 重点搜索上述技能名称关键字
2. 检查时序逻辑是否符合官方规则
3. 检查日志是否完整记录关键效果
4. 如重现，记录对局编号、回合数、具体日志片段，并按严重度分类修复
