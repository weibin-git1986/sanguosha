# 技能逻辑解耦重构检查清单

## 阶段1：基础设施

### EventManager.js
- [ ] 已添加 PHASE_USE 事件
- [ ] 已添加 CARD_CONVERT 事件
- [ ] 已添加 CARD_TARGET 事件
- [ ] 已添加 CARD_EFFECT 事件
- [ ] 已添加 CARD_DISCARD_BEFORE 事件
- [ ] 已添加 SHA_LIMIT 事件
- [ ] 已添加 SHA_USE_BEFORE 事件
- [ ] 已添加 DISTANCE_BONUS 事件
- [ ] 已添加 DISTANCE_LIMIT 事件
- [ ] 已添加 NEED_SHAN 事件
- [ ] 已添加 USE_SHAN 事件
- [ ] 已添加 NEED_SHA 事件
- [ ] 已添加 BECOME_TARGET 事件
- [ ] 已添加 LOSE_LAST_HAND 事件
- [ ] 已添加 HEAL_BONUS 事件
- [ ] 已添加 USE_TRICK 事件
- [ ] 已添加 ON_DEMAND 事件
- [ ] 已添加 LORD_SKILL 事件

### SkillManager.js
- [ ] 已添加 skillHooks Map 属性
- [ ] 已实现 registerSkillHook 方法
- [ ] 已实现 autoRegisterHooks 方法
- [ ] 已实现 triggerHooks 方法
- [ ] 已实现 playerHasSkill 方法
- [ ] 已实现 getPlayerSkill 方法

### SkillStateManager.js
- [ ] 已创建文件
- [ ] 已实现 initPlayerState 方法
- [ ] 已实现 getState 方法
- [ ] 已实现 setState 方法
- [ ] 已实现 resetTurnStates 方法
- [ ] 已实现 getDefaultState 方法

### SkillAIAdapter.js
- [ ] 已创建文件
- [ ] 已实现 canBeTarget 方法
- [ ] 已实现 getDistanceTo 方法
- [ ] 已实现 canUseSha 方法

---

## 阶段2-3：Deck.js 和 Utils.js

### Deck.js
- [ ] 已移除落英硬编码
- [ ] 已添加 CARD_DISCARD_BEFORE 事件触发
- [ ] 落英技能测试通过

### Utils.js
- [ ] 已移除马术硬编码（行48）
- [ ] 已移除马术硬编码（行77）
- [ ] 已添加 DISTANCE_BONUS 事件触发
- [ ] 马术技能测试通过

---

## 阶段4-9：Player.js 技能迁移

### 受伤触发技能
- [ ] 反馈 - 已迁移
- [ ] 刚烈 - 已迁移
- [ ] 遗计 - 已迁移
- [ ] 奸雄 - 已迁移
- [ ] 悲歌 - 已迁移
- [ ] 放逐 - 已迁移

### 摸牌阶段技能
- [ ] 英姿 - 已迁移
- [ ] 突袭 - 已迁移
- [ ] 裸衣 - 已迁移

### 目标选择技能
- [ ] 空城 - 已迁移
- [ ] 谦逊 - 已迁移

### 卡牌转换技能
- [ ] 武圣 - 已迁移
- [ ] 龙胆 - 已迁移
- [ ] 奇袭 - 已迁移
- [ ] 急救 - 已迁移

### 主动技能
- [ ] 仁德 - 已迁移
- [ ] 制衡 - 已迁移
- [ ] 反间 - 已迁移
- [ ] 离间 - 已迁移
- [ ] 苦肉 - 已迁移
- [ ] 天义 - 已迁移
- [ ] 国色 - 已迁移
- [ ] 乱击 - 已迁移

### 其他技能
- [ ] 连营 - 已迁移
- [ ] 天妒 - 已迁移
- [ ] 颂威 - 已迁移
- [ ] 雷击 - 已迁移
- [ ] 闭月 - 已迁移
- [ ] 酒诗 - 已迁移
- [ ] 流离 - 已迁移
- [ ] 铁骑 - 已迁移
- [ ] 无双 - 已迁移
- [ ] 集智 - 已迁移
- [ ] 奇才 - 已迁移
- [ ] 咆哮 - 已迁移

### 状态变量
- [ ] luoyiActive - 已迁移到 SkillStateManager
- [ ] jiuActive - 已迁移到 SkillStateManager
- [ ] tianyiActive - 已迁移到 SkillStateManager
- [ ] tianyiWon - 已迁移到 SkillStateManager
- [ ] shaDisabled - 已迁移到 SkillStateManager

---

## 阶段11：Game.js 迁移

### 技能迁移
- [ ] 观星 - 已迁移
- [ ] 突袭/裸衣/英姿 - 已迁移
- [ ] 鬼才/鬼道 - 已迁移
- [ ] 谦逊/空城 - 已迁移
- [ ] 武圣/龙胆/奇袭 - 已迁移
- [ ] 行殇/断肠 - 已迁移
- [ ] 奇才 - 已迁移
- [ ] 闭月 - 已迁移
- [ ] 酒诗/急救 - 已迁移
- [ ] 龙胆/武圣/急救（响应） - 已迁移
- [ ] 激将 - 已迁移
- [ ] 护驾 - 已迁移

### 方法移除
- [ ] activateRende - 已移除
- [ ] activateZhiheng - 已移除
- [ ] activateFanjian - 已移除
- [ ] activateLijian - 已移除
- [ ] activateLuanji - 已移除
- [ ] activateQingnang - 已移除
- [ ] activateKurou - 已移除
- [ ] activateJijiang - 已移除
- [ ] activateHuangtian - 已移除
- [ ] activateJiushi - 已移除
- [ ] activateGuose - 已移除
- [ ] activateTianyi - 已移除
- [ ] activateSkill - 已改用事件触发

---

## 阶段12：AdvancedAI.js 迁移

- [ ] 空城检查 - 已迁移到 SkillAIAdapter
- [ ] 谦逊检查 - 已迁移到 SkillAIAdapter
- [ ] 奇才检查 - 已迁移到 SkillAIAdapter
- [ ] 威胁评估技能列表 - 已迁移

---

## 阶段13：TargetSelector.js 迁移

- [ ] 天义状态检查 - 已迁移到 SkillStateManager

---

## 阶段14：代码检查

### 硬编码检查
- [ ] `grep -r "skills.find(s => s.name ===" js/` 返回空
- [ ] `grep -r "skills.some(s => s.name ===" js/` 返回空
- [ ] `grep -r ".includes(s.name)" js/` 返回空
- [ ] `grep -r "tianyiActive" js/` 返回空
- [ ] `grep -r "luoyiActive" js/` 返回空
- [ ] `grep -r "jiuActive" js/` 返回空
- [ ] `grep -r "shaDisabled" js/` 返回空

---

## 阶段14：功能测试

### 主动技能测试
- [ ] 仁德 - 正常工作
- [ ] 制衡 - 正常工作
- [ ] 反间 - 正常工作
- [ ] 离间 - 正常工作
- [ ] 苦肉 - 正常工作
- [ ] 天义 - 正常工作
- [ ] 国色 - 正常工作
- [ ] 乱击 - 正常工作
- [ ] 青囊 - 正常工作
- [ ] 黄天 - 正常工作

### 被动技能测试
- [ ] 武圣 - 正常工作
- [ ] 龙胆 - 正常工作
- [ ] 奇袭 - 正常工作
- [ ] 急救 - 正常工作
- [ ] 天妒 - 正常工作
- [ ] 颂威 - 正常工作
- [ ] 雷击 - 正常工作
- [ ] 集智 - 正常工作
- [ ] 连营 - 正常工作
- [ ] 闭月 - 正常工作
- [ ] 落英 - 正常工作
- [ ] 酒诗 - 正常工作
- [ ] 行殇 - 正常工作

### 锁定技测试
- [ ] 咆哮 - 正常工作
- [ ] 空城 - 正常工作
- [ ] 谦逊 - 正常工作
- [ ] 无双 - 正常工作
- [ ] 马术 - 正常工作
- [ ] 奇才 - 正常工作
- [ ] 流离 - 正常工作
- [ ] 铁骑 - 正常工作
- [ ] 断肠 - 正常工作

### 受伤触发技能测试
- [ ] 反馈 - 正常工作
- [ ] 刚烈 - 正常工作
- [ ] 遗计 - 正常工作
- [ ] 奸雄 - 正常工作
- [ ] 悲歌 - 正常工作
- [ ] 放逐 - 正常工作

### 摸牌阶段技能测试
- [ ] 英姿 - 正常工作
- [ ] 突袭 - 正常工作
- [ ] 裸衣 - 正常工作

### 主公技测试
- [ ] 激将 - 正常工作
- [ ] 护驾 - 正常工作

### AI 测试
- [ ] AI 目标选择正确
- [ ] AI 距离计算正确
- [ ] AI 杀次数限制正确
- [ ] AI 技能使用决策正确

### 状态管理测试
- [ ] 天义状态正确重置
- [ ] 裸衣状态正确重置
- [ ] 酒状态正确重置

---

## 阶段15：开发经验更新

### 使用三国杀开发技能
- [ ] 已读取开发经验文档
- [ ] 已记录新的模式和规范

### 更新开发经验文档
- [ ] 触发时机章节已添加新事件类型
- [ ] 代码规范章节已添加事件驱动开发规范
- [ ] 技能实现章节已添加处理器规范
- [ ] 检查清单已更新

### 新增事件驱动开发规范章节
- [ ] 已添加技能触发方式说明
- [ ] 已添加新增技能流程说明
- [ ] 已添加事件类型与 trigger 对应表

---

## 阶段16：文档确认

- [ ] 规则文档已确认无需更新
