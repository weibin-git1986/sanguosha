# 高级AI算法

<cite>
**本文引用的文件**   
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [GameEngine.js](file://server/src/services/GameEngine.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)
- [DebugPanel.js](file://js/test/DebugPanel.js)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖关系分析](#依赖关系分析)
7. [性能与调优](#性能与调优)
8. [故障排查指南](#故障排查指南)
9. [结论](#结论)
10. [附录](#附录)

## 简介
本文件面向高级AI算法，聚焦以下目标：
- 深入解析 AdvancedAI 主控制器的算法实现、多策略融合机制与动态难度调节。
- 文档化 AIEnhancedDecisions 增强决策的复杂判断逻辑与场景适配。
- 说明 CardUsageValidator 卡牌使用验证器与 SkillUsageValidator 技能使用验证器的规则引擎。
- 提供具体代码示例路径，展示高级决策算法的实现方式。
- 解释蒙特卡洛树搜索（MCTS）、贝叶斯推断与强化学习在游戏中的应用思路与落地位置。
- 给出算法参数调优、性能监控与调试工具使用方法。

## 项目结构
本项目采用分层与模块化组织：
- js/ai：客户端侧AI决策与验证器集合，包含主控制器、增强决策、策略注册、技能适配等。
- server/src/services：服务端游戏引擎与AI大脑、动作决策引擎、权重计算器等。
- js/test：测试与调试面板，便于观察AI行为与性能指标。

```mermaid
graph TB
subgraph "客户端AI"
A["AdvancedAI.js"]
B["AIEnhancedDecisions.js"]
C["CardUsageValidator.js"]
D["SkillUsageValidator.js"]
E["AIDecisionBase.js"]
F["AIDecisionEnhancer.js"]
G["AIDecisionExamples.js"]
H["AIDecisionRegistry.js"]
I["AISkillDecisionMaker.js"]
J["IdentityInference.js"]
K["SkillAIAdapter.js"]
L["SkillDecisionTree.js"]
end
subgraph "服务端AI与服务"
S1["AIBrain.js"]
S2["ActionDecisionEngine.js"]
S3["ActionWeightCalculator.js"]
S4["GameEngine.js"]
end
A --> B
A --> C
A --> D
A --> H
A --> I
A --> J
A --> K
A --> L
A --> E
A --> F
A --> G
S1 --> S2
S2 --> S3
S4 --> S1
```

图表来源
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [GameEngine.js](file://server/src/services/GameEngine.js)

章节来源
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [GameEngine.js](file://server/src/services/GameEngine.js)

## 核心组件
- AdvancedAI：AI主控制器，负责策略选择、多策略融合、动态难度调节、与决策注册表/增强器/技能适配器协作。
- AIEnhancedDecisions：增强决策模块，封装复杂判断逻辑与场景适配，输出候选动作及置信度。
- CardUsageValidator：卡牌使用验证器，基于规则引擎校验出牌合法性、目标有效性、时机约束等。
- SkillUsageValidator：技能使用验证器，校验技能触发条件、资源消耗、冷却与连锁限制。
- AIDecisionBase/AIDecisionEnhancer/AIDecisionExamples/AIDecisionRegistry：决策基类、增强器、示例策略与注册中心，支撑可插拔策略体系。
- AISkillDecisionMaker/IdentityInference/SkillAIAdapter/SkillDecisionTree：技能决策生成、身份推断、技能适配与决策树。
- 服务端AIBrain/ActionDecisionEngine/ActionWeightCalculator：服务端AI大脑、动作决策引擎与权重计算器，用于在线对局或离线仿真。

章节来源
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 架构总览
下图展示了客户端AI主控制器与相关子系统的交互关系，以及与服务端AI服务的对接点。

```mermaid
sequenceDiagram
participant Game as "游戏状态(GameState)"
participant AdvAI as "AdvancedAI(主控制器)"
participant Enh as "AIEnhancedDecisions(增强决策)"
participant Reg as "AIDecisionRegistry(策略注册表)"
participant Base as "AIDecisionBase(决策基类)"
participant CVal as "CardUsageValidator(卡牌验证器)"
participant SVal as "SkillUsageValidator(技能验证器)"
participant SK as "AISkillDecisionMaker(技能决策)"
participant IdInf as "IdentityInference(身份推断)"
participant Eng as "ActionDecisionEngine(服务端决策引擎)"
participant Wt as "ActionWeightCalculator(权重计算)"
Game->>AdvAI : "请求决策(回合/事件)"
AdvAI->>Reg : "加载可用策略集"
AdvAI->>Enh : "生成候选动作与评分"
Enh-->>AdvAI : "候选列表(含置信度)"
AdvAI->>CVal : "校验卡牌使用合法性"
AdvAI->>SVal : "校验技能使用合法性"
AdvAI->>SK : "生成技能决策(若需要)"
AdvAI->>IdInf : "更新对手身份概率"
AdvAI->>Eng : "可选：调用服务端决策引擎进行深度评估"
Eng->>Wt : "计算动作权重"
Wt-->>Eng : "权重结果"
Eng-->>AdvAI : "最终建议动作"
AdvAI-->>Game : "执行动作/等待响应"
```

图表来源
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 详细组件分析

### AdvancedAI 主控制器
职责与要点：
- 策略编排：从注册表加载策略，按阶段/事件分发到不同策略分支。
- 多策略融合：将多个策略的输出进行加权融合，考虑当前局势、历史表现与难度系数。
- 动态难度调节：根据胜率、失误率、对手强度与时间预算调整探索/利用比例、搜索深度与启发式强度。
- 与验证器协作：在候选动作生成后，交由卡牌/技能验证器过滤非法动作。
- 与增强决策协作：通过增强决策模块进行复杂场景判断，提升决策鲁棒性。
- 可选接入服务端：在算力允许时，调用服务端决策引擎进行更深入的评估。

```mermaid
classDiagram
class AdvancedAI {
+selectStrategy(context) Strategy
+fuseCandidates(candidates, weights) Action
+adjustDifficulty(metrics) void
+validateActions(actions) Action[]
+invokeEnhancedDecisions(context) Candidate[]
+callServiceEngine(context) Action
}
class AIDecisionRegistry {
+register(strategy) void
+getAvailable(context) Strategy[]
}
class AIEnhancedDecisions {
+evaluate(context) Candidate[]
+adaptScenario(context) Candidate[]
}
class CardUsageValidator {
+validate(card, target, phase) bool
}
class SkillUsageValidator {
+validate(skill, source, targets) bool
}
AdvancedAI --> AIDecisionRegistry : "读取策略"
AdvancedAI --> AIEnhancedDecisions : "增强决策"
AdvancedAI --> CardUsageValidator : "校验卡牌"
AdvancedAI --> SkillUsageValidator : "校验技能"
```

图表来源
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

章节来源
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

### AIEnhancedDecisions 增强决策
功能概述：
- 复杂判断逻辑：综合手牌质量、距离/范围、防御/进攻态势、关键牌稀缺性与剩余牌堆分布估计。
- 场景适配：针对开局、中期、残局、逆风/顺风等不同阶段调整策略权重。
- 置信度输出：为每个候选动作附带置信度，供主控制器进行融合排序。
- 与身份推断联动：结合对手身份概率分布，优化攻击/保护优先级。

```mermaid
flowchart TD
Start(["进入增强决策"]) --> Gather["收集上下文信息<br/>手牌/装备/距离/状态"]
Gather --> Score["计算各候选动作基础分"]
Score --> Adapt{"场景适配?"}
Adapt --> |是| Adjust["按阶段/态势调整权重"]
Adapt --> |否| Keep["保持基础分"]
Adjust --> CalConf["计算置信度"]
Keep --> CalConf
CalConf --> Output["输出候选列表(含置信度)"]
```

图表来源
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)

章节来源
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)

### CardUsageValidator 卡牌使用验证器
规则引擎要点：
- 时机校验：仅在允许的时机（如出牌阶段、响应窗口）允许出牌。
- 目标有效性：检查目标存在、合法类型、距离/范围限制、不可被选中等。
- 资源与状态：检查手牌是否持有、装备槽位占用、技能/状态对出牌的加成或限制。
- 连锁与互斥：处理锦囊链式结算冲突、重复目标限制、唯一性等。
- 返回结构化结果：包含是否合法、失败原因、修正建议（如更换目标）。

```mermaid
flowchart TD
Entry(["收到出牌请求"]) --> PhaseCheck["检查时机是否允许"]
PhaseCheck --> |不允许| RejectPhase["拒绝并返回原因"]
PhaseCheck --> |允许| TargetCheck["校验目标有效性"]
TargetCheck --> |无效| RejectTarget["拒绝并返回原因"]
TargetCheck --> ResourceCheck["检查资源与状态"]
ResourceCheck --> |不足/受限| RejectResource["拒绝并返回原因"]
ResourceCheck --> ChainCheck["检查连锁与互斥"]
ChainCheck --> |冲突| RejectChain["拒绝并返回原因"]
ChainCheck --> Accept["接受并返回成功"]
```

图表来源
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)

章节来源
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)

### SkillUsageValidator 技能使用验证器
规则引擎要点：
- 触发条件：被动/主动/锁定技的触发时机与前置条件。
- 资源消耗：体力、手牌、装备、标记、冷却等资源的可用性。
- 目标与范围：技能作用对象、范围、数量上限与互斥规则。
- 连锁与顺序：与其他技能的结算顺序、优先级与冲突处理。
- 反馈与回滚：失败时的状态回滚与错误定位。

```mermaid
flowchart TD
SEntry(["收到技能使用请求"]) --> Trigger["判定触发条件"]
Trigger --> |不满足| SRejectTrigger["拒绝并返回原因"]
Trigger --> |满足| Cost["检查资源消耗"]
Cost --> |不足| SRejectCost["拒绝并返回原因"]
Cost --> Scope["校验目标与范围"]
Scope --> |无效| SRejectScope["拒绝并返回原因"]
Scope --> Order["确定结算顺序与连锁"]
Order --> |冲突| SRejectOrder["拒绝并返回原因"]
Order --> SAccept["接受并返回成功"]
```

图表来源
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

章节来源
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

### 策略注册与示例（AIDecisionRegistry / AIDecisionBase / AIDecisionExamples）
- AIDecisionBase：定义策略接口与通用能力（评分、剪枝、缓存）。
- AIDecisionRegistry：集中管理策略生命周期，支持按阶段/事件动态启用。
- AIDecisionExamples：提供若干参考策略实现，便于扩展与对比。

```mermaid
classDiagram
class AIDecisionBase {
+score(context) number
+prune(context) boolean
+cacheKey(context) string
}
class AIDecisionRegistry {
+register(strategy) void
+getByPhase(phase) Strategy[]
+getByEvent(event) Strategy[]
}
class AIDecisionExamples {
+aggressive() Strategy
+defensive() Strategy
+balanced() Strategy
}
AIDecisionRegistry --> AIDecisionBase : "管理实例"
AIDecisionExamples --> AIDecisionBase : "提供实现"
```

图表来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)

章节来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)

### 技能决策与适配（AISkillDecisionMaker / SkillAIAdapter / SkillDecisionTree）
- AISkillDecisionMaker：根据当前状态生成技能候选，包括目标选择与效果预估。
- SkillAIAdapter：将技能语义映射到统一决策接口，屏蔽差异。
- SkillDecisionTree：以决策树形式表达复杂技能组合与分支逻辑。

```mermaid
classDiagram
class AISkillDecisionMaker {
+generateSkills(state) SkillCandidate[]
+estimateEffect(candidate) number
}
class SkillAIAdapter {
+toUnifiedAction(skillCandidate) Action
+fromUnifiedAction(action) SkillCandidate
}
class SkillDecisionTree {
+evaluate(node, state) Decision
+buildTree(rules) Node
}
AISkillDecisionMaker --> SkillAIAdapter : "适配输出"
AISkillDecisionMaker --> SkillDecisionTree : "分支决策"
```

图表来源
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)

章节来源
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)

### 服务端AI集成（AIBrain / ActionDecisionEngine / ActionWeightCalculator）
- AIBrain：对外暴露AI能力，协调决策引擎与权重计算。
- ActionDecisionEngine：接收上下文，调用权重计算器生成动作建议。
- ActionWeightCalculator：依据局面特征、历史数据与策略偏好计算权重。

```mermaid
sequenceDiagram
participant Client as "客户端AdvancedAI"
participant Brain as "AIBrain"
participant Engine as "ActionDecisionEngine"
participant Weight as "ActionWeightCalculator"
Client->>Brain : "请求深度评估"
Brain->>Engine : "提交上下文"
Engine->>Weight : "计算权重"
Weight-->>Engine : "权重结果"
Engine-->>Brain : "建议动作"
Brain-->>Client : "返回建议"
```

图表来源
- [AIBrain.js](file://server/src/services/AIBrain.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

章节来源
- [AIBrain.js](file://server/src/services/AIBrain.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 依赖关系分析
- 耦合与内聚：AdvancedAI作为中枢，聚合策略、验证器与增强决策，内聚度高；验证器相对独立，利于复用与替换。
- 直接依赖：AdvancedAI依赖注册表、增强决策、验证器、技能决策模块；服务端AI服务通过AIBrain间接参与。
- 潜在循环：应避免AdvancedAI与AIEnhancedDecisions之间相互调用形成环，可通过事件总线或回调解耦。
- 外部依赖：与GameEngine、GameState等系统交互，需保证接口稳定与版本兼容。

```mermaid
graph LR
Adv["AdvancedAI"] --> Reg["AIDecisionRegistry"]
Adv --> Enh["AIEnhancedDecisions"]
Adv --> CVal["CardUsageValidator"]
Adv --> SVal["SkillUsageValidator"]
Adv --> SK["AISkillDecisionMaker"]
Adv --> Id["IdentityInference"]
Adv --> Eng["ActionDecisionEngine"]
Eng --> Wt["ActionWeightCalculator"]
```

图表来源
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

章节来源
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 性能与调优
- 参数调优建议：
  - 探索/利用平衡：根据动态难度调节因子调整随机性与确定性策略的权重。
  - 搜索深度与分支剪枝：在算力受限时优先剪枝低价值分支，保留高置信度路径。
  - 启发式强度：随阶段变化调整启发式函数权重，避免过度乐观/悲观估计。
- 性能监控：
  - 记录决策耗时、候选数量、验证失败次数、权重方差等指标。
  - 使用调试面板观察AI行为轨迹与关键决策点。
- 调试工具：
  - DebugPanel：可视化展示AI候选动作、置信度、验证结果与失败原因。
  - 单元测试与回归用例：覆盖常见场景与边界条件，确保改动不影响稳定性。

章节来源
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [DebugPanel.js](file://js/test/DebugPanel.js)

## 故障排查指南
- 常见问题定位：
  - 出牌被拒：查看CardUsageValidator返回的原因码，确认时机、目标、资源与连锁问题。
  - 技能无法触发：检查SkillUsageValidator的触发条件与资源消耗，关注冷却与互斥。
  - 决策不稳定：观察AIEnhancedDecisions的置信度波动，必要时调整场景适配权重。
- 日志与断点：
  - 在AdvancedAI的关键分支处添加日志，记录输入上下文与输出动作。
  - 使用调试面板逐步回放，定位异常决策路径。

章节来源
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [DebugPanel.js](file://js/test/DebugPanel.js)

## 结论
AdvancedAI主控制器通过策略注册、增强决策与双重验证器构建了稳健的决策闭环；动态难度调节使其在不同对局强度下保持良好表现。结合服务端AI服务可进行更深度的评估。未来可在MCTS、贝叶斯推断与强化学习上进一步扩展，以提升长期收益与适应性。

## 附录

### 高级决策算法示例（代码片段路径）
- 主控制器策略融合与难度调节：[AdvancedAI.js](file://js/ai/AdvancedAI.js)
- 增强决策的场景适配与置信度计算：[AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- 卡牌使用验证规则与失败原因：[CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- 技能使用验证与连锁顺序：[SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- 策略基类与注册表用法：[AIDecisionBase.js](file://js/ai/AIDecisionBase.js)、[AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- 技能决策生成与适配：[AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)、[SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- 服务端AI集成入口：[AIBrain.js](file://server/src/services/AIBrain.js)、[ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)、[ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

### 算法应用说明（概念性内容）
- 蒙特卡洛树搜索（MCTS）：
  - 适用场景：在候选动作较多且不确定性高的阶段，通过模拟 rollout 评估期望收益。
  - 落地位置：可在AdvancedAI中按需启用，结合权重计算器与剪枝策略控制开销。
- 贝叶斯推断：
  - 适用场景：对手身份不确定时，基于行为证据更新先验分布，指导攻击/保护优先级。
  - 落地位置：IdentityInference模块可维护后验概率，并与AIEnhancedDecisions联动。
- 强化学习：
  - 适用场景：长期收益优化，通过奖励信号（胜负、差值、关键牌使用效率）训练策略。
  - 落地位置：可作为离线训练模块，产出策略权重或启发式参数，注入AIDecisionExamples与ActionWeightCalculator。

[本节为概念性说明，不直接分析具体文件]