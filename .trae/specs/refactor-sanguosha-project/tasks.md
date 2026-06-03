# Tasks

## Phase 1: 项目结构搭建
- [x] Task 1.1: 创建项目目录结构
  - [x] 创建 css/ 目录及子文件结构
  - [x] 创建 js/ 目录及子目录结构 (config/, core/, managers/, ai/, ui/, utils/, test/)
  - [x] 创建 assets/sounds/ 目录

## Phase 2: CSS样式拆分
- [x] Task 2.1: 提取全局样式到 css/main.css
  - [x] 提取CSS变量（颜色、字体）
  - [x] 提取body和全局样式
  - [x] 提取开始屏幕样式
- [x] Task 2.2: 提取卡牌样式到 css/cards.css
  - [x] 提取手牌样式
  - [x] 提取卡牌类型样式（基本牌、锦囊牌、装备牌）
  - [x] 提取卡牌悬停和选中效果
- [x] Task 2.3: 提取玩家面板样式到 css/players.css
  - [x] 提取玩家容器样式
  - [x] 提取头像和血条样式
  - [x] 提取装备区和技能区样式
  - [x] 提取身份标记样式
- [x] Task 2.4: 提取对话框样式到 css/dialogs.css
  - [x] 提取模态框样式
  - [x] 提取响应对话框样式
  - [x] 提取卡牌选择对话框样式
  - [x] 提取武将选择界面样式
- [x] Task 2.5: 提取动画样式到 css/animations.css
  - [x] 提取卡牌飞行动画
  - [x] 提取伤害/治疗动画
  - [x] 提取技能特效动画
  - [x] 提取判定翻牌动画
  - [x] 提取拼点动画
- [x] Task 2.6: 提取响应式样式到 css/responsive.css
  - [x] 提取媒体查询
  - [x] 提取不同屏幕尺寸适配样式

## Phase 3: 配置模块提取
- [x] Task 3.1: 提取常量到 js/config/constants.js
  - [x] 提取CONFIG对象
  - [x] 提取SUITS（花色）定义
  - [x] 提取RANKS（点数）定义
  - [x] 提取CARD_TYPES定义
  - [x] 提取CARD_USAGE_TYPES定义
  - [x] 提取GAME_CONSTANTS定义
- [x] Task 3.2: 提取卡牌数据库到 js/config/cards.js
  - [x] 提取CARD_DATABASE对象（约50种卡牌）
  - [x] 确保所有卡牌属性完整（名称、类型、花色、点数、效果描述）
- [x] Task 3.3: 提取武将数据库到 js/config/heroes.js
  - [x] 提取HERO_DATABASE对象（约30个武将）
  - [x] 确保所有武将属性完整（名称、势力、体力、技能、性别）
- [x] Task 3.4: 提取技能数据库到 js/config/skills.js
  - [x] 提取SKILL_DATABASE对象
  - [x] 提取SKILL_TYPES定义
  - [x] 提取SKILL_TARGET_TYPES定义
  - [x] 提取SKILL_EFFECT_CATEGORIES定义

## Phase 4: 工具模块提取
- [x] Task 4.1: 提取工具函数到 js/utils/Utils.js
  - [x] 提取Utils对象的所有静态方法
  - [x] 包括：randomInt, shuffle, calculateDistance, getRankNumber等

## Phase 5: 核心模块提取
- [x] Task 5.1: 提取Card类到 js/core/Card.js
  - [x] 提取Card类构造函数
  - [x] 提取Card类原型方法（getFullName, isRed, isBlack等）
  - [x] 确保正确导出Card类
- [x] Task 5.2: 提取Deck类到 js/core/Deck.js
  - [x] 提取Deck类构造函数
  - [x] 提取Deck类原型方法（init, shuffle, draw, discard等）
  - [x] 提取判定相关方法（judge等）
  - [x] 确保正确导出Deck类
- [x] Task 5.3: 提取Player类到 js/core/Player.js
  - [x] 提取Player类构造函数
  - [x] 提取手牌管理方法（gainCards, loseHand等）
  - [x] 提取装备管理方法（equip, unequip等）
  - [x] 提取伤害处理方法（takeDamage, heal, loseHp等）
  - [x] 提取技能相关方法（canUseSha, getAttackRange等）
  - [x] 提取卡牌使用响应方法（handleShaResponse, handleJuedou等）
  - [x] 确保正确导出Player类
- [x] Task 5.4: 提取Game类到 js/core/Game.js
  - [x] 提取Game类构造函数
  - [x] 提取游戏初始化方法（init, initManagers等）
  - [x] 提取游戏模式选择方法（startFreeMode, startIdentityMode, start2v2Mode等）
  - [x] 提取回合管理方法（startTurn, endTurn, nextTurn等）
  - [x] 提取卡牌使用方法（useCard, selectCard等）
  - [x] 提取UI更新方法（updateUI, renderHandCards等）
  - [x] 提取日志方法（log, showTip等）
  - [x] 提取游戏结束判断方法（checkGameEnd等）
  - [x] 确保正确导出Game类

## Phase 6: 管理器模块提取
- [x] Task 6.1: 提取SoundManager到 js/managers/SoundManager.js
  - [x] 提取SoundManager类
  - [x] 提取所有音效播放方法
  - [x] 确保正确导出SoundManager类
- [x] Task 6.2: 提取动画相关方法到 js/managers/AnimationManager.js
  - [x] 提取卡牌飞行动画方法（animateCardFly等）
  - [x] 提取伤害/治疗动画方法（showDamage, showHeal等）
  - [x] 提取技能特效方法（showSkillEffect等）
  - [x] 提取判定动画方法（showJudgeAnimation等）
  - [x] 提取拼点动画方法（playPindianAnimation等）
  - [x] 确保正确导出AnimationManager类
- [x] Task 6.3: 提取技能处理方法到 js/managers/SkillManager.js
  - [x] 提取技能激活方法（activateSkill等）
  - [x] 提取各武将技能实现方法（activateRende, activateZhiheng等）
  - [x] 提取技能目标选择方法（showSkillTargets等）
  - [x] 确保正确导出SkillManager类
- [x] Task 6.4: 提取事件管理到 js/managers/EventManager.js
  - [x] 提取事件监听器管理
  - [x] 提取事件触发机制
  - [x] 确保正确导出EventManager类
- [x] Task 6.5: 提取卡牌效果处理到 js/managers/CardEffectHandler.js
  - [x] 提取基本牌效果处理（杀、闪、桃、酒）
  - [x] 提取锦囊牌效果处理（无中生有、过河拆桥等）
  - [x] 提取装备牌效果处理
  - [x] 确保正确导出CardEffectHandler类

## Phase 7: AI模块提取
- [x] Task 7.1: 提取身份推断系统到 js/ai/IdentityInference.js
  - [x] 提取IdentityInference类
  - [x] 提取身份概率计算方法
  - [x] 提取行为分析方法
  - [x] 确保正确导出IdentityInference类
- [x] Task 7.2: 提取AI策略到 js/ai/AdvancedAI.js
  - [x] 提取AdvancedAI类
  - [x] 提取卡牌选择策略
  - [x] 提取目标选择策略
  - [x] 提取技能使用策略
  - [x] 确保正确导出AdvancedAI类
- [x] Task 7.3: 提取技能决策树到 js/ai/SkillDecisionTree.js
  - [x] 提取SkillDecisionTree类
  - [x] 提取技能决策节点
  - [x] 确保正确导出SkillDecisionTree类

## Phase 8: UI模块提取
- [x] Task 8.1: 提取卡牌渲染器到 js/ui/CardRenderer.js
  - [x] 提取renderCardFront方法
  - [x] 提取renderCardBack方法
  - [x] 提取renderOpponentHand方法
  - [x] 确保正确导出CardRenderer类
- [x] Task 8.2: 提取目标选择器到 js/ui/TargetSelector.js
  - [x] 提取目标选择逻辑
  - [x] 提取目标高亮显示
  - [x] 提取连接线绘制
  - [x] 确保正确导出TargetSelector类
- [x] Task 8.3: 提取武将选择管理器到 js/ui/HeroSelectManager.js
  - [x] 提取武将选择界面渲染
  - [x] 提取武将选择逻辑
  - [x] 确保正确导出HeroSelectManager类

## Phase 9: 测试模块提取
- [x] Task 9.1: 提取测试模式系统到 js/test/TestMode.js
  - [x] 提取测试模式指示器
  - [x] 提取卡牌发放功能
  - [x] 提取键盘快捷键处理
  - [x] 确保正确导出TestMode模块

## Phase 10: 入口文件和HTML重构
- [x] Task 10.1: 创建 js/main.js 入口文件
  - [x] 导入所有必要模块
  - [x] 初始化游戏实例
  - [x] 设置全局变量引用
- [x] Task 10.2: 重构 index.html
  - [x] 创建HTML骨架
  - [x] 引入所有CSS文件
  - [x] 按正确顺序引入所有JS文件
  - [x] 保留所有原有HTML元素和ID

## Phase 11: 集成测试和验证
- [x] Task 11.1: 验证游戏启动
  - [x] 验证开始屏幕正确显示
  - [ ] 验证模式选择功能
  - [ ] 验证武将选择功能
- [ ] Task 11.2: 验证游戏流程
  - [ ] 验证回合流程正确
  - [ ] 验证卡牌使用正确
  - [ ] 验证技能发动正确
- [ ] Task 11.3: 验证UI交互
  - [ ] 验证卡牌选择交互
  - [ ] 验证目标选择交互
  - [ ] 验证对话框交互
- [ ] Task 11.4: 验证AI行为
  - [ ] 验证AI出牌决策
  - [ ] 验证AI技能使用
  - [ ] 验证AI身份推断
- [ ] Task 11.5: 验证动画效果
  - [ ] 验证卡牌飞行动画
  - [ ] 验证伤害/治疗动画
  - [ ] 验证技能特效动画

# Task Dependencies
- [Task 2.x] depends on [Task 1.1]
- [Task 3.x] depends on [Task 1.1]
- [Task 4.1] depends on [Task 1.1]
- [Task 5.x] depends on [Task 3.x, Task 4.1]
- [Task 6.x] depends on [Task 5.x]
- [Task 7.x] depends on [Task 5.x]
- [Task 8.x] depends on [Task 5.x]
- [Task 9.1] depends on [Task 5.x]
- [Task 10.x] depends on [Task 2.x, Task 3.x, Task 4.x, Task 5.x, Task 6.x, Task 7.x, Task 8.x, Task 9.x]
- [Task 11.x] depends on [Task 10.x]
