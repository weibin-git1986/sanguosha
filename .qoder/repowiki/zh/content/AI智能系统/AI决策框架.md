# AI决策框架

<cite>
**本文引用的文件**   
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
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
本文件面向“三国杀”项目的AI决策子系统，系统性梳理客户端与服务端协作的决策体系：以AIDecisionBase为基类统一生命周期与通用逻辑；通过AIDecisionEnhancer实现策略叠加与扩展；借助AIDecisionRegistry完成动态加载与版本管理；由BaseValidator提供规则校验能力。服务端侧结合ActionDecisionEngine、ActionWeightCalculator与AIBrain形成权重计算、策略评估与优先级排序的完整链路。文档同时给出自定义决策器的创建范式、配置调优建议与性能优化技巧。

## 项目结构
AI决策相关代码主要分布在客户端与服务端两个层面：
- 客户端（js/ai）：负责决策基类、增强器、注册表、验证器以及具体决策实现与示例。
- 服务端（server/src/services）：负责权重计算、决策引擎与AI大脑等核心服务。

```mermaid
graph TB
subgraph "客户端"
ADB["AIDecisionBase.js"]
ADE["AIDecisionEnhancer.js"]
ADR["AIDecisionRegistry.js"]
BV["BaseValidator.js"]
AED["AIEnhancedDecisions.js"]
ASM["AISkillDecisionMaker.js"]
ADV["AdvancedAI.js"]
CUV["CardUsageValidator.js"]
SUV["SkillUsageValidator.js"]
end
subgraph "服务端"
ADJ["ActionDecisionEngine.js"]
AWJ["ActionWeightCalculator.js"]
AB["AIBrain.js"]
end
ADB --> ADE
ADB --> ADR
ADB --> BV
AED --> ADE
ASM --> ADB
ADV --> ADB
CUV --> BV
SUV --> BV
ASM --> ADJ
ADJ --> AWJ
ADJ --> AB
```

**图示来源**
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)

**章节来源**
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)

## 核心组件
- AIDecisionBase：定义决策对象的生命周期钩子、上下文访问、通用评分与排序流程，作为所有具体决策的基类。
- AIDecisionEnhancer：提供策略叠加机制，允许在运行时组合多个增强策略，支持优先级与短路控制。
- AIDecisionRegistry：集中管理决策类的动态加载、版本兼容与实例化，支持按场景或标签检索。
- BaseValidator：抽象规则检查接口，封装可复用的合法性校验与约束判定。
- AISkillDecisionMaker / AdvancedAI / AIEnhancedDecisions：基于基类与增强器的具体决策实现，覆盖技能使用、卡牌使用与高级策略。
- 服务端ActionDecisionEngine / ActionWeightCalculator / AIBrain：将客户端策略与服务端评估结合，进行权重计算、策略评估与最终决策输出。

**章节来源**
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)

## 架构总览
下图展示从客户端决策到服务端评估的整体数据流与控制流：客户端构造决策上下文并执行增强链，服务端根据权重与策略模型进行综合评估，最终返回最优动作序列。

```mermaid
sequenceDiagram
participant Client as "客户端决策器<br/>AISkillDecisionMaker"
participant Enhancer as "增强器<br/>AIDecisionEnhancer"
participant Registry as "注册表<br/>AIDecisionRegistry"
participant Engine as "决策引擎<br/>ActionDecisionEngine"
participant Weight as "权重计算<br/>ActionWeightCalculator"
participant Brain as "AI大脑<br/>AIBrain"
Client->>Registry : "查询/加载决策实现"
Client->>Enhancer : "构建增强策略链"
Client->>Client : "执行生命周期钩子<br/>准备上下文"
Client-->>Engine : "提交候选动作与上下文"
Engine->>Weight : "计算各动作权重"
Weight-->>Engine : "返回权重结果"
Engine->>Brain : "策略评估与优先级排序"
Brain-->>Engine : "返回排序后的决策"
Engine-->>Client : "返回最终决策"
```

**图示来源**
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)

## 详细组件分析

### AIDecisionBase 基类设计原理与生命周期
- 设计目标：统一所有决策对象的入口与退出点，屏蔽差异化的细节，提供通用的上下文访问、评分聚合与排序模板方法。
- 生命周期阶段：初始化上下文、收集候选动作、应用增强策略、计算分数、排序与选择、执行后处理与清理。
- 通用逻辑：错误兜底、日志埋点、缓存命中判断、超时保护、可插拔的验证器集成。
- 扩展点：子类只需实现特定阶段的策略函数，即可复用基类的编排流程。

```mermaid
classDiagram
class AIDecisionBase {
+initializeContext()
+collectCandidates()
+applyEnhancers()
+computeScores()
+rankAndSelect()
+executePostProcess()
+cleanup()
}
class AISkillDecisionMaker
class AdvancedAI
class AIEnhancedDecisions
AISkillDecisionMaker --|> AIDecisionBase : "继承"
AdvancedAI --|> AIDecisionBase : "继承"
AIEnhancedDecisions --|> AIDecisionBase : "继承"
```

**图示来源**
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)

**章节来源**
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)

### AIDecisionEnhancer 增强器与策略叠加系统
- 扩展机制：增强器以链式方式挂载，每个节点可读取上下文、修改候选集、调整权重或短路返回。
- 策略叠加：支持多策略并行与串行组合，具备优先级字段与冲突消解规则。
- 短路控制：当某增强器判定不可行时，可直接终止后续增强器执行，提升效率。
- 可观测性：记录每个增强器的输入输出快照，便于调试与回溯。

```mermaid
flowchart TD
Start(["开始"]) --> BuildChain["构建增强器链"]
BuildChain --> ApplyLoop{"遍历增强器"}
ApplyLoop --> |存在| CheckPriority["检查优先级与条件"]
CheckPriority --> RunEnhancer["执行增强器逻辑"]
RunEnhancer --> ShortCircuit{"是否短路?"}
ShortCircuit --> |是| ReturnEarly["提前返回结果"]
ShortCircuit --> |否| NextEnhancer["下一个增强器"]
NextEnhancer --> ApplyLoop
ApplyLoop --> |结束| MergeResults["合并结果并排序"]
MergeResults --> End(["结束"])
```

**图示来源**
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)

**章节来源**
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)

### AIDecisionRegistry 注册表的动态加载与版本管理
- 动态加载：根据场景标签或名称按需加载决策实现，避免全量初始化带来的开销。
- 版本管理：支持同一接口的多版本并存，通过版本号与兼容性矩阵选择合适实现。
- 实例化策略：单例或池化模式，减少重复创建成本。
- 热更新：支持运行时替换实现，用于A/B测试与灰度发布。

```mermaid
classDiagram
class AIDecisionRegistry {
+register(name, version, impl)
+load(name, version)
+resolve(name, context)
+getVersions(name)
+invalidate(name)
}
```

**图示来源**
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)

**章节来源**
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)

### BaseValidator 验证器的规则检查机制
- 规则抽象：将合法性检查封装为可组合的验证器，支持AND/OR组合与短路求值。
- 上下文感知：验证器可读取当前玩家状态、牌堆信息、技能状态等上下文。
- 可扩展性：新增规则仅需实现验证接口并注册到验证管线。
- 性能优化：对高频规则进行缓存与预编译，降低重复计算。

```mermaid
classDiagram
class BaseValidator {
+validate(context) bool
+compose(rules) Validator
+cache(key, result)
}
class CardUsageValidator
class SkillUsageValidator
CardUsageValidator --|> BaseValidator : "继承"
SkillUsageValidator --|> BaseValidator : "继承"
```

**图示来源**
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

**章节来源**
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

### 权重计算算法、策略评估模型与决策优先级排序
- 权重计算：ActionWeightCalculator依据动作类型、目标价值、风险系数、时机因子等维度计算基础权重，并进行归一化。
- 策略评估：AIBrain结合历史胜率、对手画像、局势特征进行策略打分，修正基础权重。
- 优先级排序：ActionDecisionEngine汇总权重与评估分，按总分降序排列，并结合约束条件过滤非法动作。

```mermaid
flowchart TD
WStart(["进入权重计算"]) --> GatherFeatures["采集特征<br/>牌面/手牌/技能/局势"]
GatherFeatures --> ComputeBase["计算基础权重"]
ComputeBase --> Normalize["归一化处理"]
Normalize --> StrategyEval["策略评估修正"]
StrategyEval --> Rank["排序与筛选"]
Rank --> WEnd(["输出决策列表"])
```

**图示来源**
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

**章节来源**
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

### 自定义决策器创建范式
- 步骤概览：
  - 继承AIDecisionBase，实现特定阶段的策略函数。
  - 在initializeContext中准备上下文数据。
  - 在collectCandidates中生成候选动作集合。
  - 在computeScores中调用验证器与权重计算模块。
  - 在rankAndSelect中执行排序与选择。
  - 在executePostProcess中进行执行后处理与资源释放。
- 注册与加载：
  - 通过AIDecisionRegistry.register注册新决策器。
  - 在需要时通过load或resolve获取实例。
- 增强器接入：
  - 将自定义增强器加入AIDecisionEnhancer链，设置优先级与短路条件。

```mermaid
sequenceDiagram
participant Dev as "开发者"
participant Base as "AIDecisionBase"
participant Reg as "AIDecisionRegistry"
participant Enh as "AIDecisionEnhancer"
participant Val as "BaseValidator"
participant Eng as "ActionDecisionEngine"
Dev->>Base : "继承并实现生命周期方法"
Dev->>Reg : "注册自定义决策器"
Dev->>Enh : "添加增强器策略"
Dev->>Val : "编写规则验证器"
Base->>Eng : "提交候选动作与上下文"
Eng-->>Base : "返回最终决策"
```

**图示来源**
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

**章节来源**
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

## 依赖关系分析
- 组件耦合：
  - AIDecisionBase与AIDecisionEnhancer强耦合，前者编排后者执行。
  - AIDecisionRegistry被所有决策器消费，提供统一的加载入口。
  - BaseValidator被各类验证器继承，形成规则库。
- 外部依赖：
  - 服务端ActionDecisionEngine依赖ActionWeightCalculator与AIBrain，形成评估闭环。
- 潜在循环：
  - 确保注册表不反向依赖具体决策实现，避免循环引用。
- 接口契约：
  - 决策器需遵循统一的生命周期签名，增强器需遵循输入输出规范。

```mermaid
graph TB
ADB["AIDecisionBase.js"] --> ADE["AIDecisionEnhancer.js"]
ADB --> ADR["AIDecisionRegistry.js"]
ADB --> BV["BaseValidator.js"]
ASM["AISkillDecisionMaker.js"] --> ADB
ADV["AdvancedAI.js"] --> ADB
AED["AIEnhancedDecisions.js"] --> ADB
CUV["CardUsageValidator.js"] --> BV
SUV["SkillUsageValidator.js"] --> BV
ASM --> ADJ["ActionDecisionEngine.js"]
ADJ --> AWJ["ActionWeightCalculator.js"]
ADJ --> AB["AIBrain.js"]
```

**图示来源**
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)

**章节来源**
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)

## 性能考虑
- 缓存策略：对高频验证结果与权重计算结果进行缓存，键包含关键上下文摘要。
- 懒加载：仅在需要时加载决策实现与增强器，减少启动时间。
- 短路优化：在增强器链中尽早失败，避免无谓计算。
- 批处理：批量处理候选动作，减少与服务端的往返次数。
- 内存管理：及时释放临时对象与上下文引用，防止内存泄漏。

[本节为通用指导，无需列出具体文件来源]

## 故障排查指南
- 常见问题定位：
  - 决策未生效：检查注册表是否正确注册与加载，确认版本号兼容。
  - 增强器无效：查看增强器优先级与短路条件，确认输入上下文是否符合预期。
  - 验证失败：核对验证器规则与上下文字段，启用日志观察中间结果。
  - 权重异常：检查权重计算特征采集与归一化逻辑，对比基准场景。
- 调试手段：
  - 开启增强器链日志，记录每步输入输出。
  - 使用注册表的版本查询接口，确认实际加载的实现。
  - 在服务端打印权重与评估分，辅助定位排序问题。

**章节来源**
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

## 结论
本AI决策框架通过基类统一生命周期、增强器实现策略叠加、注册表完成动态加载与版本管理、验证器提供规则检查，并与服务端权重计算与策略评估紧密协作，形成高内聚、低耦合、可扩展的决策体系。按照本文提供的范式与优化建议，可快速构建高质量自定义决策器，并在复杂对战场景中保持稳定的表现与良好的性能。

[本节为总结性内容，无需列出具体文件来源]

## 附录
- 配置选项与参数调优：
  - 增强器优先级：合理设置优先级，确保关键策略优先执行。
  - 权重归一化阈值：调整阈值以平衡探索与利用。
  - 验证器缓存大小：根据场景规模设定合适的缓存上限。
- 最佳实践：
  - 将通用逻辑下沉至基类与验证器，减少重复代码。
  - 使用注册表进行灰度发布与A/B测试。
  - 持续监控权重分布与决策成功率，迭代优化策略。

[本节为补充说明，无需列出具体文件来源]