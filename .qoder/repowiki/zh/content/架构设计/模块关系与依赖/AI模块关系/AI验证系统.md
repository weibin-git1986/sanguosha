# AI验证系统

<cite>
**本文引用的文件**   
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [Game.js](file://js/core/Game.js)
- [Player.js](file://js/core/Player.js)
- [Card.js](file://js/core/Card.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖关系分析](#依赖关系分析)
7. [性能考虑](#性能考虑)
8. [故障排查指南](#故障排查指南)
9. [结论](#结论)
10. [附录](#附录)

## 简介
本文件面向AI验证子系统，聚焦于卡牌使用合法性与技能触发条件的统一校验能力。文档围绕以下目标展开：
- 说明BaseValidator基类与各具体验证器的设计模式与职责边界
- 记录CardUsageValidator的卡牌使用合法性检查流程
- 记录SkillUsageValidator的技能触发条件验证流程
- 解释规则引擎、错误处理与性能优化策略
- 提供自定义验证器开发指南与测试方法
- 描述验证系统在AI决策流程中的集成方式与调用时机

## 项目结构
AI验证相关代码位于客户端AI目录中，并与核心实体（玩家、牌、游戏状态）以及服务端AI决策引擎协作。关键路径如下：
- js/ai: 包含BaseValidator、CardUsageValidator、SkillUsageValidator等验证器
- js/core: 包含Game、Player、Card等核心实体
- server/src/services: 包含服务端AI决策引擎与大脑模块

```mermaid
graph TB
subgraph "AI验证层"
BV["BaseValidator<br/>基类"]
CV["CardUsageValidator<br/>卡牌使用验证器"]
SV["SkillUsageValidator<br/>技能使用验证器"]
end
subgraph "AI决策层"
ADB["AIDecisionBase<br/>AI决策基类"]
ASM["AISkillDecisionMaker<br/>技能决策器"]
end
subgraph "核心实体"
G["Game<br/>游戏状态"]
P["Player<br/>玩家"]
C["Card<br/>卡牌"]
end
subgraph "服务端AI"
ADE["ActionDecisionEngine<br/>行动决策引擎"]
AB["AIBrain<br/>AI大脑"]
end
BV --> CV
BV --> SV
ADB --> BV
ASM --> SV
CV --> G
CV --> P
CV --> C
SV --> G
SV --> P
ADE --> BV
ADE --> SV
AB --> ADE
```

图表来源
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [Game.js](file://js/core/Game.js)
- [Player.js](file://js/core/Player.js)
- [Card.js](file://js/core/Card.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)

章节来源
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [Game.js](file://js/core/Game.js)
- [Player.js](file://js/core/Player.js)
- [Card.js](file://js/core/Card.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)

## 核心组件
- BaseValidator：定义统一的验证接口、上下文封装、错误收集与结果聚合策略，为具体验证器提供可复用的基础能力。
- CardUsageValidator：负责在给定游戏状态下对“出牌”动作进行合法性校验，包括手牌可用性、目标选择、阶段限制、装备区约束、次数限制等。
- SkillUsageValidator：负责在事件或阶段上下文中对“技能”触发条件进行校验，包括锁技判定、冷却/次数、目标有效性、响应窗口、前置条件等。

这些组件通过一致的返回结构与错误语义，向上游AI决策与服务端引擎提供稳定契约。

章节来源
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

## 架构总览
验证系统采用“基类+策略”的组合模式：
- 基类提供通用能力（上下文、错误收集、结果合并、日志与调试钩子）
- 具体验证器实现各自领域规则（卡牌/技能）
- AI决策层在服务端与客户端分别调用验证器，确保行为一致

```mermaid
classDiagram
class BaseValidator {
+validate(context) ValidationResult
+collectErrors(errors) void
+mergeResults(results) ValidationResult
+getContext() Context
+setContext(ctx) void
}
class CardUsageValidator {
+validate(context) ValidationResult
-checkHandCards(player, cards) bool
-checkTargets(game, player, targets) bool
-checkPhaseAndLimits(game, player) bool
}
class SkillUsageValidator {
+validate(context) ValidationResult
-checkLockedSkills(player) bool
-checkCooldownsAndCounts(skill, player) bool
-checkEventWindow(event, game) bool
-checkTargetsForSkill(skill, player, targets) bool
}
BaseValidator <|-- CardUsageValidator
BaseValidator <|-- SkillUsageValidator
```

图表来源
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

## 详细组件分析

### BaseValidator基类
- 设计要点
  - 统一验证入口：所有验证器暴露相同的validate(context)接口，便于组合与替换
  - 上下文对象：封装当前玩家、游戏状态、候选目标、事件信息等，避免直接耦合底层API
  - 错误收集：将多个规则的失败原因汇总，便于上层展示与调试
  - 结果聚合：支持多步验证结果的合并，短路或继续执行可由策略控制
- 扩展点
  - 子类仅需实现validate(context)，并在内部复用基类的上下文与错误收集能力
  - 可通过覆盖结果合并策略实现不同的短路/全量评估模式

章节来源
- [BaseValidator.js](file://js/ai/BaseValidator.js)

### CardUsageValidator卡牌使用验证器
- 职责范围
  - 手牌可用性：确认所选卡牌是否属于当前玩家的手牌且未被锁定或移除
  - 目标有效性：根据卡牌类型与当前阶段，校验目标集合是否符合规则
  - 阶段与次数限制：依据回合阶段、每回合次数上限、装备区状态等进行判断
  - 交互前置条件：如需要弃牌、支付代价、选择顺序等前置步骤是否满足
- 典型流程
  - 输入：玩家、待出牌集合、目标列表、当前阶段信息
  - 输出：验证结果（通过/失败）、错误列表、建议修正（可选）
- 性能考量
  - 优先快速失败：先做低成本检查（手牌存在性、阶段限制），再做高成本检查（全局状态扫描）
  - 缓存常用查询：如目标可达性、阶段开关等，减少重复计算

```mermaid
flowchart TD
Start(["开始"]) --> CheckHand["检查手牌可用性"]
CheckHand --> HandOK{"手牌有效?"}
HandOK --> |否| ErrHand["记录错误：手牌无效"]
HandOK --> |是| CheckTargets["检查目标有效性"]
CheckTargets --> TargetsOK{"目标有效?"}
TargetsOK --> |否| ErrTargets["记录错误：目标无效"]
TargetsOK --> |是| CheckPhase["检查阶段与次数限制"]
CheckPhase --> PhaseOK{"阶段允许且未超限?"}
PhaseOK --> |否| ErrPhase["记录错误：阶段/次数不合法"]
PhaseOK --> |是| PreCost["检查前置代价/交互"]
PreCost --> CostOK{"代价已满足?"}
CostOK --> |否| ErrCost["记录错误：代价未满足"]
CostOK --> |是| Pass["验证通过"]
ErrHand --> End(["结束"])
ErrTargets --> End
ErrPhase --> End
ErrCost --> End
Pass --> End
```

图表来源
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [Game.js](file://js/core/Game.js)
- [Player.js](file://js/core/Player.js)
- [Card.js](file://js/core/Card.js)

章节来源
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [Game.js](file://js/core/Game.js)
- [Player.js](file://js/core/Player.js)
- [Card.js](file://js/core/Card.js)

### SkillUsageValidator技能使用验证器
- 职责范围
  - 锁技判定：识别并校验锁技的触发窗口与优先级
  - 冷却与次数：校验技能冷却时间、每回合/全场次数限制
  - 事件窗口：确认当前事件是否在技能的响应范围内
  - 目标选择：根据技能描述与当前状态筛选合法目标
- 典型流程
  - 输入：技能标识、触发事件、玩家、候选目标、全局状态
  - 输出：验证结果（通过/失败）、错误列表、建议修正（可选）
- 性能考量
  - 事件过滤：在进入复杂逻辑前，基于事件类型与标签快速排除无关技能
  - 增量更新：对频繁变化的状态（如冷却计数）采用增量维护，避免全量重算

```mermaid
sequenceDiagram
participant Caller as "调用方(AI/引擎)"
participant Validator as "SkillUsageValidator"
participant Game as "Game"
participant Player as "Player"
Caller->>Validator : validate({skillId, event, player, targets})
Validator->>Validator : checkEventWindow(event, Game)
Validator->>Validator : checkLockedSkills(Player)
Validator->>Validator : checkCooldownsAndCounts(skillId, Player)
Validator->>Validator : checkTargetsForSkill(skillId, Player, targets)
Validator-->>Caller : ValidationResult(通过/失败, errors)
```

图表来源
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [Game.js](file://js/core/Game.js)
- [Player.js](file://js/core/Player.js)

章节来源
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [Game.js](file://js/core/Game.js)
- [Player.js](file://js/core/Player.js)

### 与AI决策层的集成
- 客户端侧
  - AIDecisionBase作为AI决策基类，可在其决策流程中调用验证器，保证出牌与技能选择的合法性
  - AISkillDecisionMaker专注于技能决策，内部依赖SkillUsageValidator进行触发条件校验
- 服务端侧
  - ActionDecisionEngine在服务端统一编排行动决策，调用验证器以确保权威性与一致性
  - AIBrain作为高层AI大脑，协调各子系统，必要时注入验证结果以影响策略权重

```mermaid
sequenceDiagram
participant Client as "客户端AI"
participant Decision as "AIDecisionBase/AISkillDecisionMaker"
participant Validator as "CardUsageValidator/SkillUsageValidator"
participant Engine as "服务端ActionDecisionEngine"
participant Brain as "AIBrain"
Client->>Decision : 生成候选动作
Decision->>Validator : 校验动作合法性
Validator-->>Decision : 返回验证结果
Decision->>Engine : 提交最终决策
Engine->>Validator : 二次校验(服务端权威)
Engine-->>Brain : 上报决策与验证摘要
```

图表来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)

章节来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)

## 依赖关系分析
- 低耦合高内聚
  - 验证器仅依赖核心实体（Game、Player、Card）提供的只读或最小变更接口
  - 通过上下文对象屏蔽差异，降低与具体业务模块的耦合度
- 外部依赖
  - 服务端AI决策引擎与大脑模块作为上游消费者，依赖验证器输出的标准化结果
- 潜在循环依赖
  - 验证器不应反向依赖AI决策层，以避免循环引用；如需反馈，应通过回调或事件机制解耦

```mermaid
graph LR
BV["BaseValidator"] --> CV["CardUsageValidator"]
BV --> SV["SkillUsageValidator"]
CV --> G["Game"]
CV --> P["Player"]
CV --> C["Card"]
SV --> G
SV --> P
ADB["AIDecisionBase"] --> BV
ASM["AISkillDecisionMaker"] --> SV
ADE["ActionDecisionEngine"] --> BV
ADE --> SV
AB["AIBrain"] --> ADE
```

图表来源
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [Game.js](file://js/core/Game.js)
- [Player.js](file://js/core/Player.js)
- [Card.js](file://js/core/Card.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)

章节来源
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [Game.js](file://js/core/Game.js)
- [Player.js](file://js/core/Player.js)
- [Card.js](file://js/core/Card.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)

## 性能考虑
- 快速失败与短路策略
  - 优先执行低成本检查（手牌存在性、阶段开关、锁技标记），尽早返回错误，减少后续昂贵计算
- 结果缓存与增量更新
  - 对频繁查询的状态（如目标可达性、冷却计数）进行缓存，并在状态变化时增量更新
- 批量验证与并行化
  - 当需要同时评估多个候选动作时，可将独立验证任务拆分，利用并发提升吞吐
- 日志与度量
  - 在关键分支添加轻量级日志与耗时统计，便于定位热点与瓶颈

[本节为通用指导，无需源码引用]

## 故障排查指南
- 常见错误分类
  - 手牌/目标无效：检查候选集合是否为空、是否属于当前玩家、是否被锁定或移除
  - 阶段/次数不合法：核对当前阶段是否允许该动作、是否超过每回合/全场次数限制
  - 事件窗口不符：确认技能是否在正确的事件阶段响应
  - 代价未满足：检查是否需要弃牌、支付资源或完成前置交互
- 定位方法
  - 查看验证结果中的错误列表，按错误码/消息定位具体规则
  - 开启调试日志，观察上下文快照与中间检查结果
  - 使用最小复现用例，逐步缩小问题范围
- 修复建议
  - 修正候选集生成逻辑，确保输入数据符合预期
  - 调整规则顺序，使快速失败规则优先执行
  - 增加边界条件与异常保护，防止空指针或未初始化状态

章节来源
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)

## 结论
AI验证系统通过统一的基类与清晰的职责划分，实现了卡牌使用与技能触发的规范化校验。结合快速失败、缓存与批处理等优化策略，在保证正确性的同时提升了性能。与AI决策层和服务端引擎的良好集成，确保了端到端的一致性与可观测性。

[本节为总结性内容，无需源码引用]

## 附录

### 自定义验证器开发指南
- 步骤
  - 继承BaseValidator，实现validate(context)方法
  - 在内部复用基类的上下文与错误收集能力，避免重复造轮子
  - 遵循快速失败原则，将低成本检查置于前面
  - 返回标准化的验证结果，包含通过标志与错误列表
- 最佳实践
  - 保持无副作用：验证器只做检查，不改变游戏状态
  - 明确输入契约：在context中约定必要字段，缺失则快速报错
  - 可插拔策略：通过配置控制短路或全量评估模式
- 示例参考路径
  - 基类接口与上下文封装：[BaseValidator.js](file://js/ai/BaseValidator.js)
  - 卡牌验证器实现范式：[CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
  - 技能验证器实现范式：[SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

章节来源
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

### 测试方法与用例设计
- 单元测试
  - 针对每个验证器编写用例，覆盖正常路径与边界条件
  - 构造最小上下文，断言验证结果与错误列表
- 集成测试
  - 在AI决策流程中插入验证器，验证端到端行为
  - 模拟服务端与客户端双端调用，确保一致性
- 回归与冒烟
  - 建立关键场景套件，定期运行以捕获回归问题
- 参考路径
  - 客户端AI决策基类与技能决策器：[AIDecisionBase.js](file://js/ai/AIDecisionBase.js)、[AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
  - 服务端决策引擎与大脑：[ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)、[AIBrain.js](file://server/src/services/AIBrain.js)

章节来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)