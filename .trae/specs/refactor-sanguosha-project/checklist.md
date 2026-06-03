# 三国杀网页版项目重构 Checklist

## 项目结构验证
- [x] 项目目录结构完整创建
- [x] 所有CSS文件存在且非空
- [x] 所有JS文件存在且非空
- [x] assets/sounds目录存在

## CSS样式验证
- [x] css/main.css 包含所有全局样式和CSS变量
- [x] css/cards.css 包含所有卡牌相关样式
- [x] css/players.css 包含所有玩家面板样式
- [x] css/dialogs.css 包含所有对话框样式
- [x] css/animations.css 包含所有动画效果样式
- [x] css/responsive.css 包含所有响应式样式

## JavaScript配置模块验证
- [x] js/config/constants.js 导出CONFIG、SUITS、RANKS、CARD_TYPES、CARD_USAGE_TYPES、GAME_CONSTANTS
- [x] js/config/cards.js 导出完整的CARD_DATABASE（约50种卡牌）
- [x] js/config/heroes.js 导出完整的HERO_DATABASE（约30个武将）
- [x] js/config/skills.js 导出SKILL_DATABASE及相关类型定义

## JavaScript核心模块验证
- [x] js/utils/Utils.js 导出Utils对象，包含所有工具方法
- [x] js/core/Card.js 导出Card类，包含所有卡牌方法
- [x] js/core/Deck.js 导出Deck类，包含所有牌堆方法
- [x] js/core/Player.js 导出Player类，包含所有玩家方法
- [x] js/core/Game.js 导出Game类，包含所有游戏主逻辑方法

## JavaScript管理器模块验证
- [x] js/managers/SoundManager.js 导出SoundManager类
- [x] js/managers/AnimationManager.js 导出AnimationManager类
- [x] js/managers/SkillManager.js 导出SkillManager类
- [x] js/managers/EventManager.js 导出EventManager类
- [x] js/managers/CardEffectHandler.js 导出CardEffectHandler类

## JavaScript AI模块验证
- [x] js/ai/IdentityInference.js 导出IdentityInference类
- [x] js/ai/AdvancedAI.js 导出AdvancedAI类
- [x] js/ai/SkillDecisionTree.js 导出SkillDecisionTree类

## JavaScript UI模块验证
- [x] js/ui/CardRenderer.js 导出CardRenderer类
- [x] js/ui/TargetSelector.js 导出TargetSelector类
- [x] js/ui/HeroSelectManager.js 导出HeroSelectManager类

## JavaScript测试模块验证
- [x] js/test/TestMode.js 导出测试模式功能

## HTML入口验证
- [x] index.html 包含所有原有HTML元素
- [x] index.html 正确引入所有CSS文件
- [x] index.html 按正确顺序引入所有JS文件
- [x] js/main.js 正确初始化游戏实例

## 功能完整性验证
- [x] 开始屏幕正确显示（标题、模式选择按钮）
- [ ] 自由模式可以正常启动
- [ ] 身份模式可以正常启动（2-8人）
- [ ] 2v2模式可以正常启动
- [ ] 武将选择界面正确显示和选择

## 游戏流程验证
- [ ] 回合流程正确（开始→判定→摸牌→出牌→弃牌→结束）
- [ ] 玩家可以正确摸牌
- [ ] 玩家可以正确使用卡牌
- [ ] 玩家可以正确发动技能
- [ ] 玩家可以正确弃牌

## 卡牌系统验证
- [ ] 基本牌（杀、闪、桃、酒）效果正确
- [ ] 属性杀（火杀、雷杀、冰杀）效果正确
- [ ] 锦囊牌效果正确
- [ ] 装备牌效果正确
- [ ] 延时锦囊判定正确

## 武将技能验证
- [ ] 魏国武将技能正确（曹操、司马懿、夏侯惇、张辽、郭嘉等）
- [ ] 蜀国武将技能正确（刘备、关羽、张飞、赵云、诸葛亮、马超等）
- [ ] 吴国武将技能正确（孙权、周瑜、黄月英、黄盖、大乔、陆逊等）
- [ ] 群雄武将技能正确（吕布、貂蝉、张角、袁绍、蔡文姬、华佗等）

## UI交互验证
- [ ] 卡牌点击选择正常
- [ ] 目标选择高亮显示正常
- [ ] 连接线绘制正常
- [ ] 对话框显示和交互正常
- [ ] 卡牌悬停效果正常

## 动画效果验证
- [ ] 卡牌飞行动画正常
- [ ] 伤害数字动画正常
- [ ] 治疗数字动画正常
- [ ] 技能特效动画正常
- [ ] 判定翻牌动画正常
- [ ] 拼点动画正常
- [ ] 铁索连环动画正常

## AI系统验证
- [ ] AI可以正确出牌
- [ ] AI可以正确使用技能
- [ ] AI可以正确响应（杀、闪、桃、无懈可击）
- [ ] AI身份推断系统正常工作
- [ ] AI目标选择策略合理

## 测试模式验证
- [ ] Ctrl+Shift+D 可以激活测试模式
- [ ] T键可以打开卡牌发放界面
- [ ] 卡牌发放功能正常
- [ ] 测试模式下可以看到所有玩家手牌

## 最终验证
- [ ] 重构后项目与原sanguosha.html功能完全一致
- [ ] 所有界面显示正确
- [ ] 所有交互正常
- [ ] 无JavaScript错误
