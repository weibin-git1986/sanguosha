# AI技能适配

<cite>
**本文引用的文件**   
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/BaseValidator.js](file://js/ai/BaseValidator.js)
- [js/ai/AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)
- [js/ai/AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [js/ai/AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [js/ai/AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/core/Player.js](file://js/core/Player.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [js/skills/Skill.js](file://js/skills/Skill.js)
- [js/skills/SkillRegistry.js](file://js/skills/SkillRegistry.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [shared/card_values.js](file://shared/card_values.js)
- [shared/skill_response_helpers.js](file://shared/skill_response_helpers.js)
- [test/AIDecisionTester.js](file://test/AIDecisionTester.js)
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
本文件围绕“AI技能适配系统”展开，聚焦适配器模式在技能决策中的应用，系统化阐述技能决策树的构建算法、权重计算机制与目标选择策略。文档同时说明AI如何分析技能触发时机、评估使用效果并做出最优决策，提供接口与调试工具的使用说明，以及与AI决策框架的集成方式和性能优化建议。

## 项目结构
本项目采用分层与模块化组织：客户端AI子系统位于 js/ai，核心游戏逻辑位于 js/core，技能系统与注册表位于 js/skills，服务端AI与决策引擎位于 server/src/services，共享配置与辅助函数位于 shared。测试用例位于 test。

```mermaid
graph TB
subgraph "客户端"
A["SkillAIAdapter<br/>适配器"] --> B["AISkillDecisionMaker<br/>决策器"]
B --> C["SkillDecisionTree<br/>决策树"]
B --> D["CardUsageValidator<br/>牌使用校验"]
B --> E["SkillUsageValidator<br/>技能使用校验"]
F["AIDecisionBase<br/>基础能力"] --> B
G["AdvancedAI<br/>高级AI"] --> B
H["Game / Player<br/>游戏状态"] --> B
I["SkillManager / SkillRegistry<br/>技能管理"] --> B
end
subgraph "服务端"
J["AIBrain<br/>AI大脑"] --> K["ActionDecisionEngine<br/>行动决策引擎"]
K --> L["ActionWeightCalculator<br/>权重计算器"]
end
subgraph "共享"
M["card_values<br/>卡牌价值"]
N["skill_response_helpers<br/>响应辅助"]
end
B -.-> J
C -.-> M
D -.-> M
E -.-> N
```

图表来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/core/Player.js](file://js/core/Player.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [js/skills/Skill.js](file://js/skills/Skill.js)
- [js/skills/SkillRegistry.js](file://js/skills/SkillRegistry.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [shared/card_values.js](file://shared/card_values.js)
- [shared/skill_response_helpers.js](file://shared/skill_response_helpers.js)

章节来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/core/Player.js](file://js/core/Player.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [js/skills/Skill.js](file://js/skills/Skill.js)
- [js/skills/SkillRegistry.js](file://js/skills/SkillRegistry.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [shared/card_values.js](file://shared/card_values.js)
- [shared/skill_response_helpers.js](file://shared/skill_response_helpers.js)

## 核心组件
- 适配器 SkillAIAdapter：将外部AI决策框架（如服务端AIBrain）与客户端技能系统解耦，统一输入输出契约，屏蔽差异。
- 决策器 AISkillDecisionMaker：聚合决策树、校验器与上下文，负责生成候选动作、评分与最终选择。
- 决策树 SkillDecisionTree：以节点形式表达“条件-动作-子节点”的分支结构，支持动态构建与剪枝。
- 校验器 CardUsageValidator / SkillUsageValidator：基于规则与状态判定动作是否可执行，返回可行性与副作用预估。
- 基础能力 AIDecisionBase：提供通用方法（如状态快照、日志、缓存）。
- 高级AI AdvancedAI：封装更复杂的搜索或启发式策略，作为可选增强层。
- 服务端集成 AIBrain + ActionDecisionEngine + ActionWeightCalculator：在服务端进行全局视角的决策与权重计算。

章节来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 架构总览
下图展示从事件触发到AI决策落地的端到端流程，包括适配器桥接、决策树遍历、权重计算与结果回写。

```mermaid
sequenceDiagram
participant Game as "Game/Player"
participant Adapter as "SkillAIAdapter"
participant Maker as "AISkillDecisionMaker"
participant Tree as "SkillDecisionTree"
participant Val as "CardUsageValidator/SkillUsageValidator"
participant Brain as "AIBrain(服务端)"
participant Engine as "ActionDecisionEngine"
participant Weight as "ActionWeightCalculator"
Game->>Adapter : "触发事件(回合/伤害/出牌等)"
Adapter->>Maker : "构造上下文+候选集"
Maker->>Tree : "构建/查询决策树"
Tree->>Val : "逐项校验可行性"
Val-->>Tree : "可行/不可行+副作用"
Tree-->>Maker : "候选动作列表"
Maker->>Brain : "请求全局评估(可选)"
Brain->>Engine : "调用决策引擎"
Engine->>Weight : "计算各动作权重"
Weight-->>Engine : "权重分布"
Engine-->>Brain : "推荐动作/排序"
Brain-->>Maker : "评分结果"
Maker-->>Adapter : "最终决策(动作+目标)"
Adapter-->>Game : "执行/上报"
```

图表来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 详细组件分析

### 适配器 SkillAIAdapter
职责与要点
- 定义统一的适配接口，屏蔽不同AI实现（本地/远程）的差异。
- 标准化输入：事件类型、当前玩家、可用资源、对手信息、历史片段。
- 标准化输出：动作描述、目标集合、优先级、置信度、解释字段。
- 错误处理：对非法输入、超时、网络异常进行降级与重试。
- 扩展点：允许注入自定义评估器或策略插件。

典型用法路径
- 初始化与注册：[js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- 调用入口：[js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)

章节来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)

### 决策器 AISkillDecisionMaker
职责与要点
- 组合决策树、校验器与评分器，形成“候选-评估-选择”流水线。
- 维护决策上下文：手牌、装备、身份、距离、阶段、剩余牌堆等。
- 支持多策略融合：规则优先、权重打分、经验库、在线学习（可选）。
- 提供调试钩子：记录中间结果、可视化决策路径。

关键流程
- 收集候选：通过SkillManager/SkillRegistry与SkillDecisionTree生成。
- 可行性过滤：CardUsageValidator/SkillUsageValidator快速剔除无效项。
- 评分排序：结合共享价值与权重计算模块。
- 目标选择：按收益/风险/可控性综合排序。

章节来源
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [js/skills/SkillRegistry.js](file://js/skills/SkillRegistry.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

### 决策树 SkillDecisionTree
职责与要点
- 节点模型：条件表达式、动作模板、子节点、权重、剪枝阈值。
- 构建算法：自顶向下分解场景（生存/进攻/控制/过牌），递归生成子树。
- 动态更新：根据对局阶段与历史反馈调整权重与分支顺序。
- 剪枝策略：基于最小期望收益与时间预算裁剪低价值分支。

构建流程图
```mermaid
flowchart TD
Start(["开始"]) --> Gather["收集当前上下文"]
Gather --> BuildRoot["构建根节点(场景分类)"]
BuildRoot --> Branch{"是否存在子场景?"}
Branch --> |是| AddNode["添加子节点(条件/动作)"]
AddNode --> Recurse["递归构建子树"]
Branch --> |否| Score["计算叶子节点权重"]
Recurse --> Prune{"是否满足剪枝条件?"}
Prune --> |是| Cut["剪枝丢弃"]
Prune --> |否| Next["继续构建"]
Score --> Sort["按权重排序"]
Sort --> End(["完成"])
Cut --> End
Next --> Branch
```

图表来源
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)

章节来源
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)

### 校验器 CardUsageValidator / SkillUsageValidator
职责与要点
- 规则校验：范围、距离、目标合法性、阶段限制、消耗检查。
- 副作用预估：对己方/敌方/全场的影响量化，用于后续评分。
- 失败快速返回：不进入昂贵评分阶段，提升整体性能。

章节来源
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/BaseValidator.js](file://js/ai/BaseValidator.js)

### 基础能力 AIDecisionBase
职责与要点
- 提供状态快照、日志记录、缓存键生成、计时器等通用能力。
- 为上层决策器与校验器提供一致的观测与度量接口。

章节来源
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)

### 高级AI AdvancedAI
职责与要点
- 可选增强层：蒙特卡洛模拟、博弈树搜索、强化学习策略（按需启用）。
- 与主决策器松耦合，通过适配器接入，避免侵入核心流程。

章节来源
- [js/ai/AdvancedAI.js](file://js/ai/AdvancedAI.js)

### 服务端集成 AIBrain / ActionDecisionEngine / ActionWeightCalculator
职责与要点
- AIBrain：对外暴露AI决策API，协调本地与服务端能力。
- ActionDecisionEngine：整合多源信号，产出候选动作序列。
- ActionWeightCalculator：依据共享价值与实时状态计算权重，支持可插拔评分函数。

章节来源
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [shared/card_values.js](file://shared/card_values.js)
- [shared/skill_response_helpers.js](file://shared/skill_response_helpers.js)

## 依赖关系分析
```mermaid
classDiagram
class SkillAIAdapter {
+adapt(event, ctx) Decision
+registerStrategy(name, impl) void
}
class AISkillDecisionMaker {
+makeDecision(ctx) Decision
+addEvaluator(evaluator) void
}
class SkillDecisionTree {
+build(ctx) Node
+evaluate(node) number
+prune(node, threshold) void
}
class CardUsageValidator {
+validate(card, ctx) Result
}
class SkillUsageValidator {
+validate(skill, ctx) Result
}
class AIDecisionBase {
+snapshot() State
+log(msg) void
}
class AdvancedAI {
+search(ctx) Decision
}
class AIBrain {
+decide(context) Decision
}
class ActionDecisionEngine {
+generateCandidates(state) Actions
}
class ActionWeightCalculator {
+score(action, state) number
}
SkillAIAdapter --> AISkillDecisionMaker : "委托"
AISkillDecisionMaker --> SkillDecisionTree : "使用"
AISkillDecisionMaker --> CardUsageValidator : "校验"
AISkillDecisionMaker --> SkillUsageValidator : "校验"
AISkillDecisionMaker --> AIDecisionBase : "继承/组合"
AISkillDecisionMaker --> AdvancedAI : "可选增强"
AISkillDecisionMaker --> AIBrain : "远程评估(可选)"
AIBrain --> ActionDecisionEngine : "调用"
ActionDecisionEngine --> ActionWeightCalculator : "评分"
```

图表来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

章节来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 性能考虑
- 快速失败：先经CardUsageValidator/SkillUsageValidator过滤，再进入权重计算。
- 决策树剪枝：设置阈值与深度上限，避免指数级分支爆炸。
- 缓存复用：对常见状态快照生成稳定缓存键，减少重复计算。
- 异步与批处理：对远程AIBrain调用采用批量合并与超时熔断。
- 增量更新：仅重算受影响的子树分支，而非整树重建。
- 指标监控：记录决策耗时、命中率、分支访问次数，定位热点。

## 故障排查指南
- 常见问题
  - 决策超时：检查AIBrain网络延迟与ActionDecisionEngine复杂度，必要时降低搜索深度。
  - 非法目标：确认SkillUsageValidator的距离与范围规则是否与Skill定义一致。
  - 权重异常：核对shared/card_values与ActionWeightCalculator的归一化与边界处理。
- 调试工具
  - 示例与回放：参考[AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)、[AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)。
  - 注册与发现：查看[AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)的注册与查找流程。
  - 单元测试：运行[test/AIDecisionTester.js](file://test/AIDecisionTester.js)覆盖关键路径。
- 日志与断点
  - 在AIDecisionBase中开启详细日志，定位决策路径与中间值。
  - 在SkillDecisionTree.evaluate处打点，观察权重分布与剪枝效果。

章节来源
- [js/ai/AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)
- [js/ai/AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [js/ai/AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [test/AIDecisionTester.js](file://test/AIDecisionTester.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)

## 结论
本方案通过适配器模式将AI决策与技能系统解耦，借助决策树与校验器实现高效、可扩展的技能选择流程。权重计算与目标选择策略兼顾规则与数据驱动，配合服务端AIBrain与权重计算器，可在保证性能的同时提升决策质量。建议持续完善评估函数与案例库，并通过监控与回归测试保障稳定性。

## 附录

### AI决策接口与使用方法
- 适配器接口
  - 输入：事件类型、玩家状态、对手信息、可用资源、历史片段。
  - 输出：动作、目标、优先级、置信度、解释。
  - 参考路径：[js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- 决策器接口
  - 方法：makeDecision(ctx)，addEvaluator(evaluator)。
  - 参考路径：[js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- 决策树接口
  - 方法：build(ctx), evaluate(node), prune(node, threshold)。
  - 参考路径：[js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- 校验器接口
  - 方法：validate(card/skill, ctx) -> {valid, sideEffects}。
  - 参考路径：[js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js), [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- 服务端集成
  - 调用AIBrain.decide(context)获取全局评分与推荐。
  - 参考路径：[server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)

### 权重计算与目标选择
- 权重计算
  - 输入：动作、当前状态、共享价值。
  - 过程：规则分 + 价值分 + 风险惩罚 + 不确定性修正。
  - 参考路径：[server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js), [shared/card_values.js](file://shared/card_values.js)
- 目标选择
  - 策略：按收益/风险/可控性排序，结合距离与范围约束。
  - 参考路径：[js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js), [shared/skill_response_helpers.js](file://shared/skill_response_helpers.js)

### 代码示例路径（不含具体代码内容）
- 适配器桥接与调用入口：[js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- 决策器主流程与评估管线：[js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- 决策树构建与剪枝：[js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- 牌/技能使用校验：[js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js), [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- 基础能力与日志：[js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- 高级AI增强：[js/ai/AdvancedAI.js](file://js/ai/AdvancedAI.js)
- 服务端AI与权重：[server/src/services/AIBrain.js](file://server/src/services/AIBrain.js), [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js), [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- 共享价值与响应辅助：[shared/card_values.js](file://shared/card_values.js), [shared/skill_response_helpers.js](file://shared/skill_response_helpers.js)
- 测试与调试：[test/AIDecisionTester.js](file://test/AIDecisionTester.js)