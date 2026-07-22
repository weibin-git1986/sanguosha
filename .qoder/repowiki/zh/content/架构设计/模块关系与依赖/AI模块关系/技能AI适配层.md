# 技能AI适配层

<cite>
**本文引用的文件**   
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [skills.js](file://js/config/skills.js)
- [skill-id-map.js](file://js/config/skill-id-map.js)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖关系分析](#依赖关系分析)
7. [性能考量](#性能考量)
8. [故障排查指南](#故障排查指南)
9. [结论](#结论)
10. [附录：为新武将技能添加AI支持的流程与配置](#附录为新武将技能添加ai支持的流程与配置)

## 简介
本文件聚焦于“技能AI适配层”，系统性说明 SkillAIAdapter 如何将游戏技能与 AI 决策系统对接，并详解 SkillDecisionTree 的技能使用决策树设计与触发条件判断逻辑。文档还覆盖以下关键主题：
- AI 如何识别可使用的技能、评估使用时机与选择最优目标
- 技能优先级排序、效果预测与风险评估机制
- 为新武将技能添加 AI 支持的完整流程与配置方法

## 项目结构
围绕技能AI适配层的核心代码主要分布在客户端与服务端两个层面：
- 客户端AI层：负责将技能定义与AI决策框架对接，提供决策树、校验器与权重计算等能力
- 服务端决策引擎：提供动作决策与权重计算服务，供AI在服务器侧进行策略评估

```mermaid
graph TB
subgraph "客户端AI层"
A["SkillAIAdapter.js"]
B["SkillDecisionTree.js"]
C["AISkillDecisionMaker.js"]
D["AIDecisionBase.js"]
E["AIDecisionEnhancer.js"]
F["CardUsageValidator.js"]
G["SkillUsageValidator.js"]
H["BaseValidator.js"]
end
subgraph "服务端决策引擎"
I["ActionDecisionEngine.js"]
J["ActionWeightCalculator.js"]
end
subgraph "配置与注册"
K["skills.js"]
L["skill-id-map.js"]
end
A --> B
A --> C
C --> D
C --> E
C --> F
C --> G
G --> H
A --> I
I --> J
A --> K
A --> L
```

图表来源
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [skills.js](file://js/config/skills.js)
- [skill-id-map.js](file://js/config/skill-id-map.js)

章节来源
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [skills.js](file://js/config/skills.js)
- [skill-id-map.js](file://js/config/skill-id-map.js)

## 核心组件
- SkillAIAdapter：技能与AI的适配桥接层，负责将技能元数据与AI决策上下文对齐，协调决策树、校验器与权重计算，输出最终技能使用建议
- SkillDecisionTree：基于规则与条件的决策树，用于判定技能是否可用、何时使用以及如何选择目标
- AISkillDecisionMaker：AI技能决策执行者，整合基础决策、增强策略与校验结果，完成一次完整的技能决策
- 校验器族（BaseValidator、CardUsageValidator、SkillUsageValidator）：提供通用校验接口与具体实现，确保技能使用满足规则与约束
- 服务端决策引擎（ActionDecisionEngine、ActionWeightCalculator）：提供全局动作决策与权重计算，支持多候选动作的对比与择优

章节来源
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 架构总览
下图展示了从“技能发现”到“决策输出”的整体流程，包括客户端AI与服务端决策引擎的协作关系。

```mermaid
sequenceDiagram
participant Game as "游戏状态"
participant Adapter as "SkillAIAdapter"
participant Tree as "SkillDecisionTree"
participant Validator as "SkillUsageValidator"
participant Maker as "AISkillDecisionMaker"
participant Engine as "ActionDecisionEngine"
participant Weight as "ActionWeightCalculator"
Game->>Adapter : "请求技能使用建议"
Adapter->>Tree : "构建当前回合上下文"
Tree-->>Adapter : "候选技能列表"
Adapter->>Validator : "逐项校验可用性"
Validator-->>Adapter : "通过/拒绝及原因"
Adapter->>Maker : "聚合候选与校验结果"
Maker->>Engine : "提交候选动作集"
Engine->>Weight : "计算各动作权重"
Weight-->>Engine : "权重评分"
Engine-->>Maker : "推荐动作与目标"
Maker-->>Adapter : "最终决策"
Adapter-->>Game : "返回技能使用建议"
```

图表来源
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 详细组件分析

### SkillAIAdapter：技能与AI的适配桥接
- 职责
  - 统一接入技能元数据与AI上下文，屏蔽底层差异
  - 协调决策树生成候选、校验器过滤、决策者择优
  - 将服务端权重计算结果映射为客户端可用的技能使用建议
- 关键流程
  - 收集当前回合信息（手牌、装备、身份、阶段等）
  - 调用决策树生成候选技能集合
  - 调用校验器对每个候选进行可行性验证
  - 将候选提交至服务端决策引擎进行权重评估
  - 汇总并输出最终建议（含目标选择）
- 设计要点
  - 解耦：将“技能定义”和“AI决策”分离，便于扩展新技能
  - 可扩展：通过校验器与决策树节点插件化新增规则
  - 可观测：记录决策路径与拒绝原因，便于调试

章节来源
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)

### SkillDecisionTree：技能使用决策树与触发条件
- 职责
  - 根据当前状态与规则，生成“可能使用的技能”及其前置条件
  - 维护条件分支与优先级，避免冲突与重复
- 决策树结构（概念性）
  - 根节点：回合阶段与身份目标
  - 一级分支：主动技能 / 被动触发 / 锁定技
  - 二级分支：资源充足性（手牌、体力、装备）、时机窗口（出牌阶段、响应时机）
  - 叶子节点：候选技能 + 目标选择策略 + 风险标记
- 触发条件判断逻辑
  - 资源检查：是否有足够的手牌/装备/状态
  - 时机检查：是否在允许的阶段或事件回调中
  - 目标检查：是否存在合法目标且符合目标规则
  - 收益检查：预期收益是否超过阈值（由权重计算辅助）
- 优化点
  - 短路评估：不满足前置条件时快速跳过后续分支
  - 缓存命中：相同上下文的决策结果可复用
  - 优先级排序：高价值技能优先评估，减少无效计算

章节来源
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)

### AISkillDecisionMaker：AI技能决策执行者
- 职责
  - 整合基础决策（AIDecisionBase）与增强策略（AIDecisionEnhancer）
  - 结合校验器结果，形成最终的动作建议
- 工作流程
  - 输入：候选技能集合、校验结果、上下文
  - 处理：应用增强策略（如连携、连锁、反制预判），合并权重
  - 输出：单一最佳动作（含目标）或空（不行动）
- 与校验器的协作
  - 先验校验：在决策前快速排除不可行项
  - 后验校验：在决策后再次确认，防止边界情况

章节来源
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)

### 校验器族：BaseValidator、CardUsageValidator、SkillUsageValidator
- BaseValidator
  - 定义通用校验接口与错误码约定
  - 提供基础断言与日志记录
- CardUsageValidator
  - 针对卡牌使用的合法性校验（类型、数量、目标范围）
- SkillUsageValidator
  - 针对技能使用的合法性校验（阶段、冷却、资源、目标规则）
  - 与SkillDecisionTree联动，确保“能用的才进入决策”

```mermaid
classDiagram
class BaseValidator {
+validate(context) Result
+addError(code, message) void
+isSuccess() bool
}
class CardUsageValidator {
+validate(card, targets, context) Result
}
class SkillUsageValidator {
+validate(skill, targets, context) Result
}
BaseValidator <|-- CardUsageValidator
BaseValidator <|-- SkillUsageValidator
```

图表来源
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

章节来源
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

### 服务端决策引擎：ActionDecisionEngine 与 ActionWeightCalculator
- ActionDecisionEngine
  - 接收候选动作集合，组织评估流程
  - 协调权重计算与最终择优
- ActionWeightCalculator
  - 依据当前局势、历史行为、对手特征等维度计算权重
  - 支持多维度加权（收益、风险、连携、反制概率等）

```mermaid
flowchart TD
Start(["开始"]) --> Collect["收集候选动作"]
Collect --> Validate["校验与过滤"]
Validate --> Score["权重计算"]
Score --> Compare{"存在更高权重?"}
Compare --> |是| UpdateBest["更新最佳动作"]
Compare --> |否| KeepBest["保持当前最佳"]
UpdateBest --> Next["继续评估下一个"]
KeepBest --> Next
Next --> Done{"全部评估完毕?"}
Done --> |否| Score
Done --> |是| Return["返回最佳动作"]
```

图表来源
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

章节来源
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 依赖关系分析
- 内部依赖
  - SkillAIAdapter 依赖 SkillDecisionTree、SkillUsageValidator、AISkillDecisionMaker
  - AISkillDecisionMaker 依赖 AIDecisionBase、AIDecisionEnhancer、校验器族
  - SkillUsageValidator 继承 BaseValidator，组合 CardUsageValidator 的能力
- 外部依赖
  - 服务端决策引擎（ActionDecisionEngine、ActionWeightCalculator）
  - 配置与注册（skills.js、skill-id-map.js）

```mermaid
graph LR
Adapter["SkillAIAdapter"] --> Tree["SkillDecisionTree"]
Adapter --> Validator["SkillUsageValidator"]
Adapter --> Maker["AISkillDecisionMaker"]
Maker --> BaseDec["AIDecisionBase"]
Maker --> Enhance["AIDecisionEnhancer"]
Validator --> BaseVal["BaseValidator"]
Validator --> CardVal["CardUsageValidator"]
Adapter --> Engine["ActionDecisionEngine"]
Engine --> Weight["ActionWeightCalculator"]
Adapter --> SkillsCfg["skills.js"]
Adapter --> SkillIdMap["skill-id-map.js"]
```

图表来源
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [skills.js](file://js/config/skills.js)
- [skill-id-map.js](file://js/config/skill-id-map.js)

章节来源
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [BaseValidator.js](file://js/ai/BaseValidator.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [skills.js](file://js/config/skills.js)
- [skill-id-map.js](file://js/config/skill-id-map.js)

## 性能考量
- 决策树短路评估：尽早剔除不满足前置条件的分支，降低无效计算
- 校验器批处理：批量校验候选技能，减少多次上下文切换
- 权重计算缓存：对相似局面的权重结果进行缓存，提升重复场景下的响应速度
- 异步与并行：在服务端对多个候选动作的权重计算采用并行策略（若实现支持）
- 内存占用控制：限制候选集合规模，避免过大决策空间导致延迟

[本节为通用指导，不涉及具体文件分析]

## 故障排查指南
- 常见问题定位
  - 技能未出现在候选列表：检查 SkillDecisionTree 的条件分支与前置规则
  - 候选被校验器拒绝：查看 SkillUsageValidator 的错误码与日志
  - 权重异常导致误判：核对 ActionWeightCalculator 的维度权重与阈值
  - 目标选择不合理：检查目标规则与目标选择策略
- 调试建议
  - 启用详细日志，记录决策路径与拒绝原因
  - 使用单元测试覆盖典型场景，确保回归稳定
  - 逐步缩小候选集合，定位问题分支

章节来源
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 结论
技能AI适配层通过 SkillAIAdapter 将技能定义与AI决策系统有效对接，借助 SkillDecisionTree 的结构化条件判断与校验器族的严格约束，实现了“可识别、可评估、可择优”的技能使用决策流程。配合服务端决策引擎的权重计算，系统在复杂局面下仍能给出稳健的策略建议。

[本节为总结性内容，不涉及具体文件分析]

## 附录：为新武将技能添加AI支持的流程与配置
- 步骤概览
  - 在技能配置中注册新技能（skills.js、skill-id-map.js）
  - 在 SkillDecisionTree 中添加该技能的决策节点与触发条件
  - 在 SkillUsageValidator 中补充该技能的合法性校验规则
  - 在 AISkillDecisionMaker 中调整增强策略（如需）
  - 在服务端权重计算中为该技能的行为维度增加权重参数（如需）
  - 编写测试用例，覆盖正常与边界场景
- 配置要点
  - 技能标识与名称映射：确保 skill-id-map.js 正确映射
  - 技能元数据：在 skills.js 中完善技能描述、阶段、目标范围等
  - 决策树节点：明确前置条件、时机窗口、目标选择策略
  - 校验规则：覆盖资源、阶段、目标合法性
  - 权重维度：收益、风险、连携、反制概率等
- 验收标准
  - 候选生成：新技能在合适时机出现于候选列表
  - 校验通过：满足条件时不被错误拒绝
  - 决策择优：在对比场景中优先选择更优动作
  - 稳定性：无崩溃、无死循环、性能达标

章节来源
- [skills.js](file://js/config/skills.js)
- [skill-id-map.js](file://js/config/skill-id-map.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)