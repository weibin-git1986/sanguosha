# AI决策框架

<cite>
**本文引用的文件**   
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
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
10. [附录：自定义决策算法实现指南与最佳实践](#附录自定义决策算法实现指南与最佳实践)

## 简介
本文件面向“三国杀”项目的AI决策子系统，系统性梳理并文档化以下目标：
- AIDecisionBase基类的设计模式与核心功能（评估、权重计算、策略选择）
- AdvancedAI的增强能力与高级决策特性
- AIDecisionEnhancer对基础决策能力的扩展方式
- 决策流程的生命周期管理、状态评估方法与性能优化策略
- 自定义决策算法的实现指南与最佳实践

该文档兼顾技术深度与可读性，既适合二次开发者快速上手，也便于维护者理解系统边界与演进方向。

## 项目结构
AI决策相关代码主要分布在客户端与服务端两个层面：
- 客户端AI层：提供可插拔的决策基类、增强器、技能决策树、身份推断与使用校验等
- 服务端决策引擎：提供动作权重计算与决策引擎，用于统一评分与最终策略选择

```mermaid
graph TB
subgraph "客户端AI"
base["AIDecisionBase.js"]
enhancer["AIDecisionEnhancer.js"]
adv["AdvancedAI.js"]
skill_maker["AISkillDecisionMaker.js"]
tree["SkillDecisionTree.js"]
identity["IdentityInference.js"]
card_val["CardUsageValidator.js"]
skill_val["SkillUsageValidator.js"]
base_val["BaseValidator.js"]
end
subgraph "服务端决策"
weight_calc["ActionWeightCalculator.js"]
engine["ActionDecisionEngine.js"]
end
base --> enhancer
enhancer --> adv
adv --> skill_maker
skill_maker --> tree
skill_maker --> identity
skill_maker --> card_val
skill_maker --> skill_val
card_val --> base_val
skill_val --> base_val
adv -.-> weight_calc
adv -.-> engine
```

图表来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

章节来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

## 核心组件
本节聚焦三大核心：AIDecisionBase、AIDecisionEnhancer、AdvancedAI，以及与之协作的服务端权重与决策引擎。

- AIDecisionBase
  - 职责：定义AI决策的统一接口与生命周期钩子；提供通用的状态快照、候选动作收集、基础权重计算模板方法；封装错误处理与日志记录。
  - 关键抽象：
    - 状态评估：从当前游戏状态抽取特征向量或评分维度
    - 候选生成：枚举可用卡牌/技能/目标组合
    - 权重计算：基于规则与启发式给出初步分数
    - 策略选择：在候选中择优并返回执行计划
  - 设计模式：模板方法（定义骨架）、策略（可扩展权重函数）、观察者（事件钩子）

- AIDecisionEnhancer
  - 职责：以装饰器/插件形式增强基础决策能力，如记忆缓存、上下文感知、风险偏好调节、动态阈值等
  - 扩展点：
    - 预处理：在进入评估前注入上下文信息
    - 后处理：对评分进行平滑、去抖、保守/激进修正
    - 拦截：在策略选择前后插入审计、回放或调试逻辑

- AdvancedAI
  - 职责：在基础之上集成更复杂的推理模块（身份推断、技能决策树、多目标权衡），并提供高级控制参数（探索率、风险容忍度、长期收益折现等）
  - 典型能力：
    - 身份推断辅助：结合场上行为与位置信息推断角色
    - 技能决策树：将复杂技能释放条件结构化，提升可解释性与稳定性
    - 多阶段规划：短期战术与长期战略的加权融合

- 服务端协作
  - ActionWeightCalculator：集中化的权重计算服务，提供标准化评分接口
  - ActionDecisionEngine：聚合多个候选动作的最终决策，支持约束检查与冲突消解

章节来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

## 架构总览
下图展示客户端AI与服务端决策引擎之间的交互关系与数据流向。

```mermaid
sequenceDiagram
participant Game as "游戏主循环"
participant Base as "AIDecisionBase"
participant Enh as "AIDecisionEnhancer"
participant Adv as "AdvancedAI"
participant Maker as "AISkillDecisionMaker"
participant Tree as "SkillDecisionTree"
participant Id as "IdentityInference"
participant CVal as "CardUsageValidator"
participant SVal as "SkillUsageValidator"
participant WCalc as "ActionWeightCalculator"
participant Engine as "ActionDecisionEngine"
Game->>Base : "触发决策请求(回合/响应)"
Base->>Base : "状态快照与候选收集"
Base->>Enh : "预处理(上下文/缓存)"
Enh-->>Base : "增强后的上下文"
Base->>Adv : "调用高级决策(可选)"
Adv->>Maker : "技能决策编排"
Maker->>Tree : "解析技能决策树"
Maker->>Id : "身份推断辅助"
Maker->>CVal : "卡牌可用性校验"
Maker->>SVal : "技能可用性校验"
Adv->>WCalc : "计算动作权重"
WCalc-->>Adv : "权重结果"
Adv->>Engine : "提交候选与权重"
Engine-->>Adv : "最终策略"
Adv-->>Base : "返回执行计划"
Base-->>Game : "执行/上报"
```

图表来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

## 详细组件分析

### AIDecisionBase 基类
- 设计要点
  - 模板方法：定义 evaluate()、generateCandidates()、computeWeights()、selectStrategy() 等步骤
  - 生命周期钩子：onBeforeEvaluate、onAfterEvaluate、onError 等，便于增强器与日志接入
  - 错误隔离：捕获异常并降级为默认策略，保证游戏流畅性
- 核心数据结构
  - 状态快照：包含手牌、装备、血量、位置、回合阶段等
  - 候选动作：{action, targets, priority, risk}
  - 权重映射：动作到数值分数的映射
- 复杂度与性能
  - 候选生成通常为 O(N+M)，N为卡牌数，M为目标数
  - 权重计算可按需并行化（无共享可变状态时）
- 扩展点
  - 重写 computeWeights 以接入不同评分模型
  - 通过 onBeforeEvaluate/onAfterEvaluate 注入缓存或统计

```mermaid
classDiagram
class AIDecisionBase {
+evaluate(state) Decision
+generateCandidates(state) Candidate[]
+computeWeights(candidates, state) Map
+selectStrategy(weights) Strategy
+onBeforeEvaluate(state) void
+onAfterEvaluate(result) void
+onError(err) void
}
```

图表来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)

章节来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)

### AIDecisionEnhancer 增强器
- 职责
  - 在基类生命周期前后插入增强逻辑，如上下文注入、评分平滑、风险偏好调整
- 常见增强策略
  - 记忆缓存：对相似状态复用历史评分
  - 保守/激进开关：根据局势动态调整阈值
  - 审计与回放：记录关键决策路径
- 与基类的耦合
  - 通过钩子方法接入，不侵入核心流程

```mermaid
flowchart TD
Start(["进入决策"]) --> Pre["预处理: 注入上下文/读取缓存"]
Pre --> Eval["执行基类评估"]
Eval --> Post["后处理: 评分平滑/风险修正"]
Post --> Select["策略选择"]
Select --> End(["返回结果"])
```

图表来源
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)

章节来源
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)

### AdvancedAI 高级决策
- 新增能力
  - 身份推断：结合位置、出牌风格、历史行为推断主公/忠臣/反贼/内奸
  - 技能决策树：将技能释放条件结构化，降低分支爆炸
  - 多目标权衡：同时考虑生存、输出、控场、资源管理等目标
- 与外部服务协作
  - 调用服务端权重计算器与决策引擎，确保评分一致性与公平性
- 配置项
  - 风险容忍度、探索率、折现因子、最大候选数等

```mermaid
classDiagram
class AdvancedAI {
+inferIdentity(context) Identity
+planMultiStage(state) Plan
+setRiskTolerance(level) void
+setExplorationRate(rate) void
}
AdvancedAI --> AISkillDecisionMaker : "编排技能决策"
AdvancedAI --> IdentityInference : "身份推断"
AdvancedAI --> ActionWeightCalculator : "权重计算"
AdvancedAI --> ActionDecisionEngine : "最终决策"
```

图表来源
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

章节来源
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

### 技能与卡牌使用校验器
- BaseValidator
  - 提供通用校验模板：范围检查、冷却时间、消耗检查等
- CardUsageValidator
  - 针对卡牌的可用性判定：目标合法性、时机合法性、连锁反应预判
- SkillUsageValidator
  - 针对技能的可用性判定：触发条件、前置条件、全局限制

```mermaid
classDiagram
class BaseValidator {
+validate(context) bool
+getErrors(context) Error[]
}
class CardUsageValidator {
+check(card, target, phase) bool
+estimateImpact(card, target) Score
}
class SkillUsageValidator {
+check(skill, context) bool
+preconditions(skill, context) bool
}
CardUsageValidator --|> BaseValidator
SkillUsageValidator --|> BaseValidator
```

图表来源
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

章节来源
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

### 技能决策树与身份推断
- SkillDecisionTree
  - 将复杂技能释放逻辑建模为树形结构，节点包括条件判断、动作分支、代价估计
- IdentityInference
  - 基于行为特征与位置信息的概率推断，输出角色分布与置信度

```mermaid
flowchart TD
NodeStart["根节点: 技能可用?"] --> Cond1{"满足前置条件?"}
Cond1 --> |否| Skip["跳过该技能"]
Cond1 --> |是| BranchA["分支A: 进攻型"]
Cond1 --> |是| BranchB["分支B: 防御型"]
BranchA --> CostA["估算代价与收益"]
BranchB --> CostB["估算代价与收益"]
CostA --> ScoreA["得分A"]
CostB --> ScoreB["得分B"]
ScoreA --> Choose{"比较得分"}
ScoreB --> Choose
Choose --> |A>B| ExecA["执行分支A"]
Choose --> |B>=A| ExecB["执行分支B"]
```

图表来源
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)

章节来源
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)

## 依赖关系分析
- 组件内聚与耦合
  - AIDecisionBase 作为稳定内核，对外暴露最小接口
  - AIDecisionEnhancer 与 AdvancedAI 通过钩子与组合扩展，避免强耦合
  - 校验器与决策树作为独立模块，便于替换与测试
- 直接/间接依赖
  - AdvancedAI 依赖服务端权重与决策引擎，形成跨进程协作
  - AISkillDecisionMaker 聚合校验器与决策树，承担编排职责
- 潜在循环依赖
  - 通过明确分层与接口隔离，避免循环引用

```mermaid
graph LR
Base["AIDecisionBase"] --> Enh["AIDecisionEnhancer"]
Enh --> Adv["AdvancedAI"]
Adv --> Maker["AISkillDecisionMaker"]
Maker --> Tree["SkillDecisionTree"]
Maker --> Id["IdentityInference"]
Maker --> CVal["CardUsageValidator"]
Maker --> SVal["SkillUsageValidator"]
CVal --> BVal["BaseValidator"]
SVal --> BVal
Adv --> WCalc["ActionWeightCalculator"]
Adv --> Engine["ActionDecisionEngine"]
```

图表来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

章节来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

## 性能考虑
- 候选裁剪
  - 在 generateCandidates 阶段尽早过滤不可用动作，减少后续计算量
- 权重计算并行化
  - 当各候选相互独立且无共享可变状态时，可并发计算权重
- 缓存与记忆
  - 使用状态指纹（如排序后的手牌哈希、关键状态摘要）做缓存键，命中则直接返回
- 决策超时保护
  - 设置单次决策最大耗时，超时回退到默认策略，保障游戏节奏
- 内存与对象复用
  - 重用候选与权重对象，避免频繁分配导致GC抖动

[本节为通用指导，无需特定文件来源]

## 故障排查指南
- 常见问题定位
  - 决策卡顿：检查候选数量是否过大、是否存在阻塞I/O或递归过深
  - 评分异常：核对权重计算输入特征是否正确，确认服务端权重接口返回值格式
  - 非法动作：审查校验器前置条件与目标合法性检查
- 诊断手段
  - 启用增强器的审计钩子，记录关键决策路径
  - 打印状态快照与候选列表，对比预期
  - 在服务端开启权重计算日志，定位偏差来源
- 恢复策略
  - 遇到异常立即降级到默认策略，保证游戏继续
  - 对不稳定模块增加重试与熔断机制

章节来源
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

## 结论
本AI决策框架以AIDecisionBase为核心，通过AIDecisionEnhancer与AdvancedAI逐步增强，配合服务端权重与决策引擎，形成高内聚、低耦合、可扩展的决策体系。借助校验器与决策树，系统在复杂技能与多目标场景下仍保持清晰与稳定。建议在实际使用中遵循本文的性能与排障建议，并结合业务需求定制权重与策略。

[本节为总结性内容，无需特定文件来源]

## 附录：自定义决策算法实现指南与最佳实践
- 实现步骤
  - 继承AIDecisionBase并重写 computeWeights 或 selectStrategy，注入自定义评分模型
  - 若需要上下文增强，实现AIDecisionEnhancer并在钩子中注册
  - 对于复杂技能逻辑，优先使用SkillDecisionTree进行结构化建模
  - 使用CardUsageValidator与SkillUsageValidator确保动作合法性
- 权重设计建议
  - 采用多维度评分（生存、输出、控场、资源、胜率预估），并进行归一化
  - 引入风险惩罚与不确定性折扣，避免极端冒险策略
  - 定期校准权重参数，结合对局回放数据进行回归优化
- 性能与稳定性
  - 控制候选规模，必要时引入启发式剪枝
  - 使用状态指纹缓存，避免重复计算
  - 设置超时与降级策略，防止单点阻塞影响整体体验
- 测试与验证
  - 编写单元测试覆盖关键分支与边界条件
  - 使用服务端ActionDecisionEngine进行端到端一致性验证
  - 建立基准数据集，持续监控决策质量指标

章节来源
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)