# 三国杀网页版项目重构 Spec

## Why
原始 `sanguosha.html` 是一个约18000行的单文件应用，包含了HTML结构、CSS样式和JavaScript逻辑，代码耦合度高，难以维护和扩展。需要将其重构为模块化的项目结构，同时保证完全复现原有的所有功能、界面和交互。

## What Changes
- 将单HTML文件拆分为模块化的项目结构
- 分离HTML、CSS、JavaScript代码
- 按功能模块组织JavaScript代码
- 保持所有游戏功能、UI界面、动画效果完全一致
- **BREAKING**: 项目结构从单文件变为多文件模块化结构

## Impact
- Affected specs: 整个游戏系统
- Affected code: `sanguosha.html` (约18000行)

## ADDED Requirements

### Requirement: 项目结构设计
The system SHALL provide a modular project structure with the following organization:

```
sanguosha_重构/
├── index.html              # 主入口HTML文件
├── css/
│   ├── main.css            # 全局样式和布局
│   ├── cards.css           # 卡牌相关样式
│   ├── players.css         # 玩家面板样式
│   ├── dialogs.css         # 对话框样式
│   ├── animations.css      # 动画效果样式
│   └── responsive.css      # 响应式设计样式
├── js/
│   ├── main.js             # 应用入口和初始化
│   ├── config/
│   │   ├── constants.js    # 游戏常量(CONFIG, SUITS, RANKS等)
│   │   ├── cards.js        # 卡牌数据库(CARD_DATABASE)
│   │   ├── heroes.js       # 武将数据库(HERO_DATABASE)
│   │   └── skills.js       # 技能数据库(SKILL_DATABASE)
│   ├── core/
│   │   ├── Card.js         # 卡牌类
│   │   ├── Deck.js         # 牌堆类
│   │   ├── Player.js       # 玩家类
│   │   └── Game.js         # 游戏主类
│   ├── managers/
│   │   ├── SoundManager.js # 音效管理器
│   │   ├── AnimationManager.js # 动画管理器
│   │   ├── SkillManager.js # 技能管理器
│   │   ├── EventManager.js # 事件管理器
│   │   └── CardEffectHandler.js # 卡牌效果处理器
│   ├── ai/
│   │   ├── IdentityInference.js # 身份推断系统
│   │   ├── AdvancedAI.js   # 高级AI策略
│   │   └── SkillDecisionTree.js # 技能决策树
│   ├── ui/
│   │   ├── CardRenderer.js # 卡牌渲染器
│   │   ├── TargetSelector.js # 目标选择器
│   │   └── HeroSelectManager.js # 武将选择管理器
│   ├── utils/
│   │   └── Utils.js        # 工具函数
│   └── test/
│       └── TestMode.js     # 测试模式系统
└── assets/
    └── sounds/             # 音效文件目录
```

#### Scenario: 项目结构创建成功
- **WHEN** 执行项目重构
- **THEN** 所有目录和文件按照上述结构创建完成

### Requirement: HTML结构迁移
The system SHALL preserve all HTML elements from the original file:

1. **开始屏幕** (start-screen)
   - 游戏标题和Logo
   - 模式选择按钮（自由模式、身份模式、2v2模式）
   - 身份模式人数选择界面
   - 武将选择界面

2. **游戏主界面** (game-container)
   - 玩家位置区域 (player-0 到 player-9)
   - 中央区域 (center-area)
   - 手牌区域 (hand-area)
   - 游戏日志 (game-log)
   - 操作按钮区域
   - 游戏信息面板

3. **对话框系统**
   - 响应对话框 (response-dialog)
   - 卡牌选择对话框 (card-select-dialog)
   - 判定动画容器
   - 阶段指示器

4. **动画层**
   - 卡牌动画层 (card-animation-layer)
   - 目标连接线层 (target-lines-layer)

#### Scenario: HTML结构完整迁移
- **WHEN** 重构HTML文件
- **THEN** 所有HTML元素保持原有ID、类名和结构

### Requirement: CSS样式迁移
The system SHALL preserve all CSS styles from the original file:

1. **全局样式**: 字体、颜色变量、背景
2. **开始屏幕样式**: 标题动画、按钮样式
3. **游戏容器布局**: Flexbox布局、玩家位置
4. **玩家面板样式**: 头像、血条、装备区、技能区
5. **卡牌样式**: 手牌、装备牌、卡牌类型区分
6. **对话框样式**: 模态框、按钮、输入框
7. **动画效果**: 伤害动画、治疗动画、技能特效、卡牌飞行
8. **响应式设计**: 不同屏幕尺寸适配

#### Scenario: CSS样式完整迁移
- **WHEN** 重构CSS文件
- **THEN** 所有样式效果与原文件完全一致

### Requirement: JavaScript模块化
The system SHALL organize JavaScript code into logical modules:

1. **配置模块** (config/)
   - `constants.js`: CONFIG, SUITS, RANKS, CARD_TYPES, CARD_USAGE_TYPES, GAME_CONSTANTS
   - `cards.js`: CARD_DATABASE (约50种卡牌)
   - `heroes.js`: HERO_DATABASE (约30个武将)
   - `skills.js`: SKILL_DATABASE, SKILL_TYPES, SKILL_TARGET_TYPES, SKILL_EFFECT_CATEGORIES

2. **核心模块** (core/)
   - `Card.js`: 卡牌类，包含花色、点数、类型、效果
   - `Deck.js`: 牌堆类，包含洗牌、发牌、弃牌
   - `Player.js`: 玩家类，包含手牌管理、技能发动、伤害处理
   - `Game.js`: 游戏主类，包含回合管理、卡牌使用、UI更新

3. **管理器模块** (managers/)
   - `SoundManager.js`: 音效播放管理
   - `AnimationManager.js`: 动画效果管理
   - `SkillManager.js`: 技能系统管理
   - `EventManager.js`: 事件系统管理
   - `CardEffectHandler.js`: 卡牌效果处理

4. **AI模块** (ai/)
   - `IdentityInference.js`: 身份概率推断
   - `AdvancedAI.js`: AI决策策略
   - `SkillDecisionTree.js`: 技能决策树

5. **UI模块** (ui/)
   - `CardRenderer.js`: 卡牌渲染
   - `TargetSelector.js`: 目标选择
   - `HeroSelectManager.js`: 武将选择

6. **工具模块** (utils/)
   - `Utils.js`: 通用工具函数

#### Scenario: JavaScript模块正确加载
- **WHEN** 页面加载完成
- **THEN** 所有模块按正确顺序加载，无依赖错误

### Requirement: 游戏功能完整性
The system SHALL preserve all game features:

1. **游戏模式**
   - 自由模式：混战到最后存活
   - 身份模式：主公、忠臣、反贼、内奸（2-8人）
   - 2v2模式：红蓝两队对战

2. **卡牌系统**
   - 基本牌：杀(火杀/雷杀/冰杀)、闪、桃、酒
   - 锦囊牌：无中生有、过河拆桥、顺手牵羊、决斗、南蛮入侵、万箭齐发、桃园结义、无懈可击、乐不思蜀、兵粮寸断、闪电、火攻、铁索连环
   - 装备牌：武器(诸葛连弩、青釭剑、青龙偃月刀、丈八蛇矛、贯石斧、麒麟弓、寒冰剑、方天画戟)、防具(八卦阵、仁王盾、藤甲、白银狮子)、马匹(赤兔、大宛、紫骍、的卢、爪黄飞电、绝影)

3. **武将技能**
   - 魏国：奸雄(曹操)、护驾(曹操)、反馈(司马懿)、鬼才(司马懿)、刚烈(夏侯惇)、突袭(张辽)、遗计(郭嘉)、天妒(郭嘉)
   - 蜀国：仁德(刘备)、激将(刘备)、武圣(关羽)、咆哮(张飞)、龙胆(赵云)、观星(诸葛亮)、空城(诸葛亮)、马术(马超)、铁骑(马超)
   - 吴国：制衡(孙权)、救援(孙权)、英姿(周瑜)、反间(周瑜)、奇才(黄月英)、集智(黄月英)、苦肉(黄盖)、国色(大乔)、流离(大乔)、谦逊(陆逊)、连营(陆逊)
   - 群雄：无双(吕布)、离间(貂蝉)、闭月(貂蝉)、雷击(张角)、鬼道(张角)、黄天(张角)、乱击(袁绍)、悲歌(蔡文姬)、断肠(蔡文姬)、青囊(华佗)、急救(华佗)

4. **游戏流程**
   - 开始阶段：观星等技能
   - 判定阶段：延时锦囊判定
   - 摸牌阶段：英姿、突袭、裸衣等技能
   - 出牌阶段：使用卡牌、发动技能
   - 弃牌阶段：弃置多余手牌
   - 结束阶段：闭月等技能

5. **特殊机制**
   - 距离计算：进攻马、防御马
   - 攻击范围：武器范围
   - 连环状态：铁索连环传导伤害
   - 翻面状态：跳过回合
   - 濒死求桃：酒诗技能

#### Scenario: 游戏功能完全复现
- **WHEN** 重构后的项目运行
- **THEN** 所有游戏功能与原文件完全一致

### Requirement: UI交互一致性
The system SHALL preserve all UI interactions:

1. **卡牌操作**
   - 点击选择卡牌
   - 点击目标使用卡牌
   - 技能转换卡牌（武圣、龙胆、奇袭）
   - 丈八蛇矛双牌当杀

2. **目标选择**
   - 单目标选择
   - 多目标选择（方天画戟、天义、铁索连环）
   - 目标高亮显示
   - 连接线动画

3. **对话框交互**
   - 响应对话框（杀/闪/桃/无懈可击）
   - 卡牌选择对话框
   - Yes/No确认对话框
   - 花色选择对话框
   - 拼点动画

4. **动画效果**
   - 卡牌飞行动画
   - 伤害/治疗数字动画
   - 技能发动特效
   - 判定翻牌动画
   - 铁索连环绑定/解开动画

#### Scenario: UI交互完全一致
- **WHEN** 用户进行任何操作
- **THEN** 交互效果与原文件完全一致

### Requirement: AI系统完整性
The system SHALL preserve AI decision-making logic:

1. **身份推断系统**
   - 根据行为推断身份概率
   - 动态更新概率矩阵
   - 敌友判断

2. **卡牌价值评估**
   - 基础价值计算
   - 身份系数调整
   - 局势系数调整

3. **目标选择策略**
   - 忠臣：优先攻击反贼和内奸
   - 反贼：优先攻击主公
   - 内奸：根据游戏阶段调整策略
   - 主公：平衡攻防

4. **技能使用决策**
   - 技能价值评估
   - 风险收益计算
   - 时机判断

#### Scenario: AI决策逻辑完整
- **WHEN** AI玩家需要做出决策
- **THEN** 决策逻辑与原文件完全一致

## MODIFIED Requirements
无修改的需求，所有功能均为新增。

## REMOVED Requirements
无移除的需求。
