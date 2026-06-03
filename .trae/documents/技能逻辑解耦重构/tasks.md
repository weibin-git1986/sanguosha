# 技能逻辑解耦重构任务列表

## 阶段1：基础设施

### 1.1 扩展 EventManager.js
- [ ] 在 EVENT_TYPES 中添加 18 个新事件类型
- [ ] 添加事件类型注释说明对应 trigger

### 1.2 扩展 SkillManager.js
- [ ] 添加 `skillHooks` Map 属性
- [ ] 实现 `registerSkillHook(eventType, skillId, config)` 方法
- [ ] 实现 `autoRegisterHooks()` 方法（根据 trigger 自动注册）
- [ ] 实现 `triggerHooks(eventType, context)` 方法
- [ ] 实现 `playerHasSkill(player, skillId)` 辅助方法
- [ ] 实现 `getPlayerSkill(player, skillId)` 辅助方法

### 1.3 创建 SkillStateManager.js
- [ ] 创建 `js/managers/SkillStateManager.js` 文件
- [ ] 实现 `initPlayerState(playerId, skills)` 方法
- [ ] 实现 `getState(playerId, skillId)` 方法
- [ ] 实现 `setState(playerId, skillId, state)` 方法
- [ ] 实现 `resetTurnStates(playerId)` 方法
- [ ] 实现 `getDefaultState(skillId)` 方法
- [ ] 定义技能默认状态配置

### 1.4 创建 SkillAIAdapter.js
- [ ] 创建 `js/ai/SkillAIAdapter.js` 文件
- [ ] 实现 `canBeTarget(target, cardType)` 方法
- [ ] 实现 `getDistanceTo(target)` 方法
- [ ] 实现 `canUseSha()` 方法

---

## 阶段2：迁移 Deck.js（1处）

### 2.1 迁移落英技能
- [ ] 移除 Deck.js:252 处的落英硬编码
- [ ] 在 discard 方法中添加 CARD_DISCARD_BEFORE 事件触发
- [ ] 在 SkillManager 中实现 `handleLuoying()` 处理器
- [ ] 测试落英技能正常工作

---

## 阶段3：迁移 Utils.js（2处）

### 3.1 迁移马术技能
- [ ] 移除 Utils.js:48 处的马术硬编码
- [ ] 移除 Utils.js:77 处的马术硬编码
- [ ] 在距离计算方法中添加 DISTANCE_BONUS 事件触发
- [ ] 在 SkillManager 中实现 `handleMashu()` 处理器
- [ ] 测试马术技能正常工作

---

## 阶段4：迁移 Player.js - 受伤触发技能（6个）

### 4.1 迁移反馈技能
- [ ] 移除 Player.js:477 处的反馈硬编码
- [ ] 在 SkillManager 中实现 `handleFankui()` 处理器
- [ ] 注册到 DAMAGE_AFTER 事件

### 4.2 迁移刚烈技能
- [ ] 移除 Player.js:409 处的刚烈硬编码
- [ ] 在 SkillManager 中实现 `handleGanglie()` 处理器
- [ ] 注册到 DAMAGE_AFTER 事件

### 4.3 迁移遗计技能
- [ ] 移除 Player.js:381 处的遗计硬编码
- [ ] 在 SkillManager 中实现 `handleYiji()` 处理器
- [ ] 注册到 DAMAGE_AFTER 事件

### 4.4 迁移奸雄技能
- [ ] 移除 Player.js:386 处的奸雄硬编码
- [ ] 在 SkillManager 中实现 `handleJianxiong()` 处理器
- [ ] 注册到 DAMAGE_AFTER 事件

### 4.5 迁移悲歌技能
- [ ] 移除 Player.js:543 处的悲歌硬编码
- [ ] 在 SkillManager 中实现 `handleBeige()` 处理器
- [ ] 注册到 DAMAGE_AFTER 事件

### 4.6 迁移放逐技能
- [ ] 移除 Player.js:550 处的放逐硬编码
- [ ] 在 SkillManager 中实现 `handleFangzhu()` 处理器
- [ ] 注册到 DAMAGE_AFTER 事件

---

## 阶段5：迁移 Player.js - 摸牌阶段技能（3个）

### 5.1 迁移英姿技能
- [ ] 移除 Player.js:855 处的英姿硬编码
- [ ] 在 SkillManager 中实现 `handleYingzi()` 处理器
- [ ] 注册到 game:drawOn 事件

### 5.2 迁移突袭技能
- [ ] 移除 Player.js:793 处的突袭硬编码
- [ ] 在 SkillManager 中实现 `handleTuxi()` 处理器
- [ ] 注册到 game:drawOn 事件

### 5.3 迁移裸衣技能
- [ ] 移除 Player.js:794 处的裸衣硬编码
- [ ] 在 SkillManager 中实现 `handleLuoyi()` 处理器
- [ ] 注册到 game:drawOn 事件
- [ ] 迁移 luoyiActive 状态到 SkillStateManager

---

## 阶段6：迁移 Player.js - 目标选择技能（2个）

### 6.1 迁移空城技能
- [ ] 移除 Player.js:1018,1024,1153,1158 处的空城硬编码
- [ ] 在 SkillManager 中实现 `handleKongcheng()` 处理器
- [ ] 注册到 CARD_TARGET 事件

### 6.2 迁移谦逊技能
- [ ] 移除 Player.js:1398 处的谦逊硬编码
- [ ] 在 SkillManager 中实现 `handleQianxun()` 处理器
- [ ] 注册到 CARD_TARGET 事件

---

## 阶段7：迁移 Player.js - 卡牌转换技能（4个）

### 7.1 迁移武圣技能
- [ ] 移除 Player.js:2541,2878 处的武圣硬编码
- [ ] 在 SkillManager 中实现 `handleWusheng()` 处理器
- [ ] 注册到 CARD_CONVERT 事件

### 7.2 迁移龙胆技能
- [ ] 移除 Player.js:2109,2398,2542,2877 处的龙胆硬编码
- [ ] 在 SkillManager 中实现 `handleLongdan()` 处理器
- [ ] 注册到 CARD_CONVERT 事件

### 7.3 迁移奇袭技能
- [ ] 在 SkillManager 中实现 `handleQixi()` 处理器
- [ ] 注册到 CARD_CONVERT 事件

### 7.4 迁移急救技能
- [ ] 移除 Player.js:662 处的急救硬编码
- [ ] 在 SkillManager 中实现 `handleJijiu()` 处理器
- [ ] 注册到 CARD_CONVERT 事件

---

## 阶段8：迁移 Player.js - 主动技能（8个）

### 8.1 迁移仁德技能
- [ ] 移除 Player.js:1275 处的仁德硬编码
- [ ] 在 SkillManager 中实现 `handleRende()` 处理器
- [ ] 注册到 PHASE_USE 事件

### 8.2 迁移制衡技能
- [ ] 移除 Player.js:1236 处的制衡硬编码
- [ ] 在 SkillManager 中实现 `handleZhiheng()` 处理器
- [ ] 注册到 PHASE_USE 事件

### 8.3 迁移反间技能
- [ ] 移除 Player.js:1312 处的反间硬编码
- [ ] 在 SkillManager 中实现 `handleFanjian()` 处理器
- [ ] 注册到 PHASE_USE 事件

### 8.4 迁移离间技能
- [ ] 移除 Player.js:1291 处的离间硬编码
- [ ] 在 SkillManager 中实现 `handleLijian()` 处理器
- [ ] 注册到 PHASE_USE 事件

### 8.5 迁移苦肉技能
- [ ] 移除 Player.js:1375 处的苦肉硬编码
- [ ] 在 SkillManager 中实现 `handleKurou()` 处理器
- [ ] 注册到 PHASE_USE 事件

### 8.6 迁移天义技能
- [ ] 移除 Player.js:1336 处的天义硬编码
- [ ] 在 SkillManager 中实现 `handleTianyi()` 处理器
- [ ] 注册到 PHASE_USE 事件
- [ ] 迁移 tianyiActive, tianyiWon, shaDisabled 状态到 SkillStateManager

### 8.7 迁移国色技能
- [ ] 移除 Player.js:1391 处的国色硬编码
- [ ] 在 SkillManager 中实现 `handleGuose()` 处理器
- [ ] 注册到 ON_DEMAND 事件

### 8.8 迁移乱击技能
- [ ] 在 SkillManager 中实现 `handleLuanji()` 处理器
- [ ] 注册到 PHASE_USE 事件

---

## 阶段9：迁移 Player.js - 其他技能（12个）

### 9.1 迁移连营技能
- [ ] 移除 Player.js:69 处的连营硬编码
- [ ] 在 SkillManager 中实现 `handleLianying()` 处理器
- [ ] 注册到 LOSE_LAST_HAND 事件

### 9.2 迁移天妒技能
- [ ] 移除 Player.js:274 处的天妒硬编码
- [ ] 在 SkillManager 中实现 `handleTiandu()` 处理器
- [ ] 注册到 JUDGE_AFTER 事件

### 9.3 迁移颂威技能
- [ ] 移除 Player.js:286 处的颂威硬编码
- [ ] 在 SkillManager 中实现 `handleSongwei()` 处理器
- [ ] 注册到 JUDGE_AFTER 事件

### 9.4 迁移雷击技能
- [ ] 移除 Player.js:298 处的雷击硬编码
- [ ] 在 SkillManager 中实现 `handleLeiji()` 处理器
- [ ] 注册到 USE_SHAN 事件

### 9.5 迁移闭月技能
- [ ] 移除 Player.js:879 处的闭月硬编码
- [ ] 在 SkillManager 中实现 `handleBiyue()` 处理器
- [ ] 注册到 game:turnEndBefore 事件

### 9.6 迁移酒诗技能
- [ ] 移除 Player.js:228,666,678,1426 处的酒诗硬编码
- [ ] 在 SkillManager 中实现 `handleJiushi()` 处理器
- [ ] 注册到 ON_DEMAND 事件

### 9.7 迁移流离技能
- [ ] 移除 Player.js:1881 处的流离硬编码
- [ ] 在 SkillManager 中实现 `handleLiuli()` 处理器
- [ ] 注册到 BECOME_TARGET 事件

### 9.8 迁移铁骑技能
- [ ] 移除 Player.js:1977 处的铁骑硬编码
- [ ] 在 SkillManager 中实现 `handleTieji()` 处理器
- [ ] 注册到 SHA_USE_BEFORE 事件

### 9.9 迁移无双技能
- [ ] 移除 Player.js:2008,2515,2516,2528 处的无双硬编码
- [ ] 在 SkillManager 中实现 `handleWushuang()` 处理器
- [ ] 注册到 CARD_EFFECT 事件

### 9.10 迁移集智技能
- [ ] 移除 Player.js:1495 处的集智硬编码
- [ ] 在 SkillManager 中实现 `handleJizhi()` 处理器
- [ ] 注册到 USE_TRICK 事件

### 9.11 迁移奇才技能
- [ ] 移除 Player.js:1658 处的奇才硬编码
- [ ] 在 SkillManager 中实现 `handleQicai()` 处理器
- [ ] 注册到 DISTANCE_LIMIT 事件

### 9.12 迁移咆哮技能
- [ ] 移除 Player.js:757 处的咆哮硬编码
- [ ] 在 SkillManager 中实现 `handlePaoxiao()` 处理器
- [ ] 注册到 SHA_LIMIT 事件

---

## 阶段10：迁移 Player.js - 状态变量

### 10.1 迁移状态变量定义
- [ ] 移除 Player.js:31 处的 luoyiActive 定义
- [ ] 移除 Player.js:34 处的 jiuActive 定义
- [ ] 移除 Player.js:745-747 处的 tianyiActive, tianyiWon, shaDisabled 定义

### 10.2 迁移状态变量使用
- [ ] 迁移所有 luoyiActive 使用到 SkillStateManager
- [ ] 迁移所有 jiuActive 使用到 SkillStateManager
- [ ] 迁移所有 tianyiActive, tianyiWon, shaDisabled 使用到 SkillStateManager

### 10.3 更新状态重置逻辑
- [ ] 修改 Player.js:741-747 的 resetTurnLimits 方法
- [ ] 调用 SkillStateManager.resetTurnStates()

---

## 阶段11：迁移 Game.js（35处）

### 11.1 迁移观星技能
- [ ] 移除 Game.js:472 处的观星硬编码
- [ ] 注册到 game:turnStartBefore 事件

### 11.2 迁移摸牌阶段技能
- [ ] 移除 Game.js:864,865,936 处的突袭/裸衣/英姿硬编码
- [ ] 使用事件触发替代

### 11.3 迁移判定技能
- [ ] 移除 Game.js:1040,1079 处的鬼才/鬼道硬编码
- [ ] 注册到 JUDGE_BEFORE 事件

### 11.4 迁移目标选择技能
- [ ] 移除 Game.js:1367,4457,4466 处的谦逊/空城硬编码
- [ ] 使用 CARD_TARGET 事件

### 11.5 迁移卡牌转换技能
- [ ] 移除 Game.js:1516,1517,4116,4117,4118,4768,4769 处的武圣/龙胆/奇袭硬编码
- [ ] 使用 CARD_CONVERT 事件

### 11.6 迁移死亡技能
- [ ] 移除 Game.js:3784,3842 处的行殇/断肠硬编码
- [ ] 注册到 PLAYER_DIE 事件

### 11.7 迁移距离技能
- [ ] 移除 Game.js:4409,4431 处的奇才硬编码
- [ ] 使用 DISTANCE_LIMIT 事件

### 11.8 迁移闭月技能
- [ ] 移除 Game.js:5135 处的闭月硬编码
- [ ] 注册到 game:turnEndBefore 事件

### 11.9 迁移濒死技能
- [ ] 移除 Game.js:5752,5767 处的酒诗/急救硬编码
- [ ] 使用事件触发

### 11.10 迁移响应技能
- [ ] 移除 Game.js:6112-6114,6264,6265,6351,6402-6404 处的龙胆/武圣/急救硬编码
- [ ] 使用 CARD_CONVERT 事件

### 11.11 迁移主公技
- [ ] 移除 Game.js:6229 处的激将硬编码
- [ ] 移除 Game.js:6317 处的护驾硬编码
- [ ] 注册到 LORD_SKILL 和 NEED_SHAN 事件

### 11.12 迁移状态变量
- [ ] 移除 Game.js:928,1637,2050-2054 处的状态变量设置
- [ ] 使用 SkillStateManager

### 11.13 移除 activateXxx 方法
- [ ] 移除 activateRende 方法
- [ ] 移除 activateZhiheng 方法
- [ ] 移除 activateFanjian 方法
- [ ] 移除 activateLijian 方法
- [ ] 移除 activateLuanji 方法
- [ ] 移除 activateQingnang 方法
- [ ] 移除 activateKurou 方法
- [ ] 移除 activateJijiang 方法
- [ ] 移除 activateHuangtian 方法
- [ ] 移除 activateJiushi 方法
- [ ] 移除 activateGuose 方法
- [ ] 移除 activateTianyi 方法
- [ ] 修改 activateSkill 方法使用事件触发

---

## 阶段12：迁移 AdvancedAI.js（10处）

### 12.1 创建 AI 适配器实例
- [ ] 在 AdvancedAI 中初始化 SkillAIAdapter

### 12.2 迁移目标选择检查
- [ ] 移除 AdvancedAI.js:240,262 处的空城硬编码
- [ ] 使用 SkillAIAdapter.canBeTarget()
- [ ] 移除 AdvancedAI.js:583,588,703,724 处的谦逊硬编码
- [ ] 使用 SkillAIAdapter.canBeTarget()

### 12.3 迁移距离检查
- [ ] 移除 AdvancedAI.js:697 处的奇才硬编码
- [ ] 使用 SkillAIAdapter.getDistanceTo()

### 12.4 迁移威胁评估
- [ ] 移除 AdvancedAI.js:216,822 处的技能列表硬编码
- [ ] 使用 SkillAIAdapter 方法

---

## 阶段13：迁移 TargetSelector.js（1处）

### 13.1 迁移天义状态检查
- [ ] 移除 TargetSelector.js:83 处的 tianyiActive/tianyiWon 硬编码
- [ ] 使用 SkillStateManager.getState()

---

## 阶段14：集成测试

### 14.1 代码检查
- [ ] 运行 `grep -r "skills.find(s => s.name ===" js/` 应返回空
- [ ] 运行 `grep -r "skills.some(s => s.name ===" js/` 应返回空
- [ ] 运行 `grep -r ".includes(s.name)" js/` 应返回空
- [ ] 运行 `grep -r "tianyiActive\|luoyiActive\|jiuActive\|shaDisabled" js/` 应返回空

### 14.2 功能测试
- [ ] 测试所有主动技能正常工作
- [ ] 测试所有被动技能正常工作
- [ ] 测试所有锁定技正常工作
- [ ] 测试所有主公技正常工作
- [ ] 测试 AI 决策正确
- [ ] 测试状态管理正确
- [ ] 测试性能无明显退化

---

## 阶段15：开发经验更新

### 15.1 使用三国杀开发技能
- [ ] 读取 `.trae/documents/三国杀开发经验.md` 了解当前开发规范
- [ ] 在重构过程中记录新的模式和规范

### 15.2 更新开发经验文档
- [ ] 在"触发时机"章节添加新的事件类型说明
- [ ] 在"代码规范"章节添加事件驱动开发规范
- [ ] 在"技能实现"章节添加技能处理器实现规范
- [ ] 更新技能开发检查清单

### 15.3 新增事件驱动开发规范章节
- [ ] 添加"技能触发方式"说明
- [ ] 添加"新增技能流程"说明
- [ ] 添加事件类型与 trigger 对应表

---

## 阶段16：文档确认

### 16.1 规则文档
- [ ] 确认规则文档无需更新（功能不变）
