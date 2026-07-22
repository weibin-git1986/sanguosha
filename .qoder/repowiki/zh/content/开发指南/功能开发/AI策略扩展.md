# AI策略扩展

<cite>
**本文引用的文件**   
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [js/ai/AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)
- [js/ai/AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [js/ai/AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [js/ai/BaseValidator.js](file://js/ai/BaseValidator.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/IdentityInference.js](file://js/ai/IdentityInference.js)
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [shared/card_values.js](file://shared/card_values.js)
- [shared/skills.js](file://shared/skills.js)
- [js/config/skills.js](file://js/config/skills.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/core/Player.js](file://js/core/Player.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [server/src/services/GameEngine.js](file://server/src/services/GameEngine.js)
- [server/src/services/TurnManager.js](file://server/src/services/TurnManager.js)
- [server/src/services/DamageSystem.js](file://server/src/services/DamageSystem.js)
- [server/src/services/JudgeSystem.js](file://server/src/services/JudgeSystem.js)
- [server/src/services/TrickSystem.js](file://server/src/services/TrickSystem.js)
- [server/src/services/ImmediateTrickSystem.js](file://server/src/services/ImmediateTrickSystem.js)
- [server/src/services/DelayTrickSystem.js](file://server/src/services/DelayTrickSystem.js)
- [server/src/services/WuxieSystem.js](file://server/src/services/WuxieSystem.js)
- [server/src/services/ShanResponseSystem.js](file://server/src/services/ShanResponseSystem.js)
- [server/src/services/ShaResponseSystem.js](file://server/src/services/ShaResponseSystem.js)
- [server/src/services/CardFlowSystem.js](file://server/src/services/CardFlowSystem.js)
- [server/src/utils/Logger.js](file://server/src/utils/Logger.js)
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
本文件面向希望扩展现有AI决策系统的开发者，提供从“自定义决策算法”到“权重计算系统扩展”、“策略评估器定制”、“难度调节”、“行为树构建与调试”以及“性能优化与内存管理”的完整实践指南。文档基于客户端与服务端两套AI实现进行说明：客户端侧以可插拔的决策基类、增强器、注册表与技能适配器为主；服务端侧以AIBrain、ActionDecisionEngine与ActionWeightCalculator为核心，配合各系统（伤害、判定、锦囊等）完成局面评估与行动选择。

## 项目结构
AI相关代码分布在客户端与服务端两个维度：
- 客户端AI模块：提供可扩展的决策基类、验证器、技能决策树、身份推断与示例决策，便于快速集成与本地调试。
- 服务端AI引擎：负责在服务器端执行决策流程，结合全局状态与各子系统（伤害、判定、锦囊、响应系统等）进行综合评分与选择。

```mermaid
graph TB
subgraph "客户端AI"
ADB["AIDecisionBase.js"]
ADE["AIDecisionEnhancer.js"]
ADX["AIDecisionExamples.js"]
ADR["AIDecisionRegistry.js"]
AED["AIEnhancedDecisions.js"]
ASM["AISkillDecisionMaker.js"]
ADV["AdvancedAI.js"]
BVAL["BaseValidator.js"]
CUV["CardUsageValidator.js"]
IDINF["IdentityInference.js"]
SKAD["SkillAIAdapter.js"]
SDT["SkillDecisionTree.js"]
SUV["SkillUsageValidator.js"]
end
subgraph "服务端AI"
AB["AIBrain.js"]
ADEng["ActionDecisionEngine.js"]
AWCalc["ActionWeightCalculator.js"]
GE["GameEngine.js"]
TM["TurnManager.js"]
DS["DamageSystem.js"]
JSys["JudgeSystem.js"]
TS["TrickSystem.js"]
ITS["ImmediateTrickSystem.js"]
DTS["DelayTrickSystem.js"]
WU["WuxieSystem.js"]
SR["ShanResponseSystem.js"]
SA["ShaResponseSystem.js"]
CF["CardFlowSystem.js"]
LOG["Logger.js"]
end
ADB --> ADE
ADE --> ADR
ADR --> ASM
ASM --> SDT
ASM --> SKAD
ASM --> BVAL
ASM --> CUV
ASM --> SUV
ASM --> IDINF
ASM --> ADV
ASM --> AED
ASM --> ADX
AB --> ADEng
ADEng --> AWCalc
ADEng --> GE
ADEng --> TM
ADEng --> DS
ADEng --> JSys
ADEng --> TS
ADEng --> ITS
ADEng --> DTS
ADEng --> WU
ADEng --> SR
ADEng --> SA
ADEng --> CF
ADEng --> LOG
```

图表来源
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [js/ai/AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/BaseValidator.js](file://js/ai/BaseValidator.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/IdentityInference.js](file://js/ai/IdentityInference.js)
- [js/ai/AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [js/ai/AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [js/ai/AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [server/src/services/GameEngine.js](file://server/src/services/GameEngine.js)
- [server/src/services/TurnManager.js](file://server/src/services/TurnManager.js)
- [server/src/services/DamageSystem.js](file://server/src/services/DamageSystem.js)
- [server/src/services/JudgeSystem.js](file://server/src/services/JudgeSystem.js)
- [server/src/services/TrickSystem.js](file://server/src/services/TrickSystem.js)
- [server/src/services/ImmediateTrickSystem.js](file://server/src/services/ImmediateTrickSystem.js)
- [server/src/services/DelayTrickSystem.js](file://server/src/services/DelayTrickSystem.js)
- [server/src/services/WuxieSystem.js](file://server/src/services/WuxieSystem.js)
- [server/src/services/ShanResponseSystem.js](file://server/src/services/ShanResponseSystem.js)
- [server/src/services/ShaResponseSystem.js](file://server/src/services/ShaResponseSystem.js)
- [server/src/services/CardFlowSystem.js](file://server/src/services/CardFlowSystem.js)
- [server/src/utils/Logger.js](file://server/src/utils/Logger.js)

章节来源
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [js/ai/AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 核心组件
本节聚焦于可扩展的AI决策体系的关键构件，包括客户端的可插拔决策基类与注册表、服务端的决策引擎与权重计算器，以及共享的卡牌价值与技能定义。

- 客户端决策基类与增强器
  - 决策基类提供统一的决策接口与上下文封装，便于派生具体策略。
  - 增强器用于注入额外评估因子（如身份推断、手牌协同、风险偏好）。
  - 注册表集中管理所有已注册的决策项，支持动态加载与覆盖。
  - 技能决策器将技能使用逻辑抽象为可组合的节点，驱动决策树运行。
  - 验证器族（基础、出牌、技能）确保候选动作合法且符合规则约束。
  - 身份推断辅助AI根据场上行为推测角色定位，影响策略倾向。
  - 高级AI聚合多源信息，输出最终建议或排序后的候选集。

- 服务端决策引擎与权重计算
  - AIBrain作为AI大脑，协调回合阶段、事件触发与决策调用。
  - ActionDecisionEngine组织候选动作生成、评估与选择流程。
  - ActionWeightCalculator汇总各维度的权重（收益、风险、时机、资源），形成最终得分。
  - 共享数据card_values与skills提供卡牌价值与技能元数据，供权重计算参考。

章节来源
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [js/ai/AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/BaseValidator.js](file://js/ai/BaseValidator.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/IdentityInference.js](file://js/ai/IdentityInference.js)
- [js/ai/AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [shared/card_values.js](file://shared/card_values.js)
- [shared/skills.js](file://shared/skills.js)

## 架构总览
下图展示AI决策在服务端的核心调用链：从AIBrain发起，经ActionDecisionEngine调度，由ActionWeightCalculator对候选动作打分，并联动各子系统获取局面信息。

```mermaid
sequenceDiagram
participant Brain as "AIBrain"
participant Engine as "ActionDecisionEngine"
participant Calc as "ActionWeightCalculator"
participant Game as "GameEngine"
participant Turn as "TurnManager"
participant Damage as "DamageSystem"
participant Judge as "JudgeSystem"
participant Trick as "TrickSystem"
participant ITrick as "ImmediateTrickSystem"
participant DTrick as "DelayTrickSystem"
participant Wuxie as "WuxieSystem"
participant Shan as "ShanResponseSystem"
participant Sha as "ShaResponseSystem"
participant CardFlow as "CardFlowSystem"
Brain->>Engine : "请求决策(阶段/事件)"
Engine->>Game : "读取全局状态"
Engine->>Turn : "查询当前回合信息"
Engine->>Damage : "评估伤害/防御态势"
Engine->>Judge : "评估判定/延迟效果"
Engine->>Trick : "评估锦囊可用性与收益"
Engine->>ITrick : "即时锦囊路径"
Engine->>DTrick : "延时锦囊路径"
Engine->>Wuxie : "反制可能性"
Engine->>Shan : "闪避概率"
Engine->>Sha : "杀命中概率"
Engine->>CardFlow : "抽弃/流转趋势"
Engine->>Calc : "计算各候选动作权重"
Calc-->>Engine : "加权结果"
Engine-->>Brain : "返回最佳动作"
```

图表来源
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [server/src/services/GameEngine.js](file://server/src/services/GameEngine.js)
- [server/src/services/TurnManager.js](file://server/src/services/TurnManager.js)
- [server/src/services/DamageSystem.js](file://server/src/services/DamageSystem.js)
- [server/src/services/JudgeSystem.js](file://server/src/services/JudgeSystem.js)
- [server/src/services/TrickSystem.js](file://server/src/services/TrickSystem.js)
- [server/src/services/ImmediateTrickSystem.js](file://server/src/services/ImmediateTrickSystem.js)
- [server/src/services/DelayTrickSystem.js](file://server/src/services/DelayTrickSystem.js)
- [server/src/services/WuxieSystem.js](file://server/src/services/WuxieSystem.js)
- [server/src/services/ShanResponseSystem.js](file://server/src/services/ShanResponseSystem.js)
- [server/src/services/ShaResponseSystem.js](file://server/src/services/ShaResponseSystem.js)
- [server/src/services/CardFlowSystem.js](file://server/src/services/CardFlowSystem.js)

## 详细组件分析

### 自定义决策算法的实现方法
- 设计要点
  - 继承决策基类，实现统一接口，接收标准化上下文（手牌、装备、目标、阶段等）。
  - 通过增强器注入额外评估因子（例如身份推断、历史行为统计、风险偏好）。
  - 使用注册表登记新决策项，支持运行时覆盖与优先级控制。
  - 在技能决策器中，将技能使用逻辑建模为节点，组合成决策树，便于可视化与调试。
  - 借助验证器族确保候选动作满足规则约束，减少无效分支。

- 推荐步骤
  - 定义新的决策项并实现评估函数。
  - 在增强器中增加评估维度（如收益/风险比、时机系数）。
  - 在注册表中声明该决策项及其优先级。
  - 在技能决策树中添加对应节点，配置条件与权重。
  - 编写单元测试，覆盖典型场景与边界情况。

章节来源
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [js/ai/AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/BaseValidator.js](file://js/ai/BaseValidator.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

### 权重计算系统的扩展机制
- 扩展点
  - 在权重计算器中新增评估维度（如手牌质量、距离优势、防御缺口、团队增益）。
  - 引入共享卡牌价值与技能元数据，使权重计算具备数据驱动能力。
  - 为不同阶段（出牌、响应、反击）设置不同的权重模板与阈值。
  - 支持按玩家水平调整权重系数，实现难度分级。

- 为新卡牌和技能添加评估权重
  - 在共享卡牌价值文件中补充卡牌的基础价值与情境修正。
  - 在共享技能定义中完善技能的触发条件、效果描述与副作用。
  - 在权重计算器中映射卡牌/技能到评估维度，并设定初始权重。
  - 通过测试用例验证权重对决策的影响，逐步调优。

章节来源
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [shared/card_values.js](file://shared/card_values.js)
- [shared/skills.js](file://shared/skills.js)
- [js/config/skills.js](file://js/config/skills.js)

### 策略评估器的定制指南
- 局面分析
  - 整合全局状态（血量、距离、装备、判定区、延时锦囊）、手牌结构与牌堆趋势。
  - 利用伤害系统与判定系统评估当前威胁与机会窗口。
  - 结合锦囊系统与反制系统评估连锁反应与反制空间。

- 风险评估
  - 量化命中率、闪避率、反制成功率与连锁伤害期望。
  - 考虑对手可能的最优应对，采用最坏/平均/最好情景加权。

- 收益计算
  - 直接收益（伤害、过牌、护甲、控场）与间接收益（位置优势、节奏控制）。
  - 团队收益（主公/忠臣/内奸视角差异）与长期收益（残局潜力）。

```mermaid
flowchart TD
Start(["开始评估"]) --> Gather["收集局面信息<br/>手牌/装备/距离/判定/延时"]
Gather --> Threat["威胁评估<br/>伤害/判定/锦囊/反制"]
Gather --> Opportunity["机会评估<br/>命中/闪避/收益/连锁"]
Threat --> Risk["风险量化<br/>概率与期望值"]
Opportunity --> Benefit["收益量化<br/>直接与间接收益"]
Risk --> Combine["合并风险与收益"]
Benefit --> Combine
Combine --> Score["生成综合得分"]
Score --> End(["结束评估"])
```

章节来源
- [server/src/services/DamageSystem.js](file://server/src/services/DamageSystem.js)
- [server/src/services/JudgeSystem.js](file://server/src/services/JudgeSystem.js)
- [server/src/services/TrickSystem.js](file://server/src/services/TrickSystem.js)
- [server/src/services/ImmediateTrickSystem.js](file://server/src/services/ImmediateTrickSystem.js)
- [server/src/services/DelayTrickSystem.js](file://server/src/services/DelayTrickSystem.js)
- [server/src/services/WuxieSystem.js](file://server/src/services/WuxieSystem.js)
- [server/src/services/ShanResponseSystem.js](file://server/src/services/ShanResponseSystem.js)
- [server/src/services/ShaResponseSystem.js](file://server/src/services/ShaResponseSystem.js)
- [server/src/services/CardFlowSystem.js](file://server/src/services/CardFlowSystem.js)

### AI难度调节系统的扩展方法
- 难度维度
  - 认知深度：是否考虑对手最优应对、连锁反应与反制。
  - 风险偏好：保守/均衡/激进策略的权重分配。
  - 信息利用：是否使用身份推断、历史行为统计与牌堆趋势。
  - 决策速度：搜索深度与剪枝强度。

- 实现方式
  - 在权重计算器中暴露难度系数，影响各维度权重与阈值。
  - 在决策引擎中根据难度调整候选动作数量与评估精度。
  - 在技能决策树中为不同难度启用/禁用特定节点或路径。
  - 提供配置入口，允许运行时切换难度等级。

章节来源
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)

### AI行为树的构建和调试工具使用方法
- 构建
  - 将技能使用逻辑拆分为原子节点（条件判断、动作执行、子树组合）。
  - 使用决策树管理器编排节点顺序与短路逻辑。
  - 为每个节点标注权重与失败回退策略。

- 调试
  - 在关键节点输出中间结果（命中概率、收益估计、风险值）。
  - 记录决策路径与权重变化，便于回放与分析。
  - 提供可视化视图（可选）展示树结构与分支选择。

章节来源
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [server/src/utils/Logger.js](file://server/src/utils/Logger.js)

### 面向对象组件关系图（客户端AI）
```mermaid
classDiagram
class AIDecisionBase {
+evaluate(context) number
+getPriority() number
+validate(context) boolean
}
class AIDecisionEnhancer {
+injectFactors(context, factors) void
+apply(context) void
}
class AIDecisionRegistry {
+register(decision) void
+resolve(context) Decision[]
+override(key, decision) void
}
class AISkillDecisionMaker {
+buildTree(skillId) Node
+execute(node, context) Result
}
class SkillDecisionTree {
+addNode(condition, action) void
+run(context) Result
}
class BaseValidator {
+check(context) boolean
}
class CardUsageValidator {
+validate(card, target, context) boolean
}
class SkillUsageValidator {
+validate(skill, target, context) boolean
}
class IdentityInference {
+infer(identity, history) string
}
class AdvancedAI {
+aggregate(context) Decision
}
class AIEnhancedDecisions {
+enhance(baseDecisions, context) Decision[]
}
class AIDecisionExamples {
+provideTemplates() Decision[]
}
AIDecisionBase <|-- AISkillDecisionMaker : "被使用"
AIDecisionEnhancer --> AIDecisionBase : "增强"
AIDecisionRegistry --> AIDecisionBase : "管理"
AISkillDecisionMaker --> SkillDecisionTree : "构建"
AISkillDecisionMaker --> BaseValidator : "校验"
AISkillDecisionMaker --> CardUsageValidator : "校验"
AISkillDecisionMaker --> SkillUsageValidator : "校验"
AISkillDecisionMaker --> IdentityInference : "推断"
AISkillDecisionMaker --> AdvancedAI : "聚合"
AISkillDecisionMaker --> AIEnhancedDecisions : "增强"
AISkillDecisionMaker --> AIDecisionExamples : "模板"
```

图表来源
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [js/ai/AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/BaseValidator.js](file://js/ai/BaseValidator.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/IdentityInference.js](file://js/ai/IdentityInference.js)
- [js/ai/AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [js/ai/AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [js/ai/AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)

## 依赖关系分析
- 耦合与内聚
  - 客户端AI模块内部高内聚：决策基类、增强器、注册表与技能决策器职责清晰，验证器族独立且可复用。
  - 服务端AI引擎与游戏子系统存在一定耦合：决策引擎需要访问伤害、判定、锦囊、响应等系统以获取局面信息。

- 外部依赖与集成点
  - 共享数据（卡牌价值、技能定义）作为权重计算的输入，需保持版本一致。
  - 日志系统贯穿服务端AI，便于追踪决策路径与性能瓶颈。

```mermaid
graph LR
SharedCV["shared/card_values.js"] --> AWCalc["ActionWeightCalculator.js"]
SharedSkills["shared/skills.js"] --> AWCalc
ClientAI["客户端AI模块"] --> ServerAI["服务端AI引擎"]
ServerAI --> Systems["游戏子系统集合"]
Systems --> Logger["Logger.js"]
```

图表来源
- [shared/card_values.js](file://shared/card_values.js)
- [shared/skills.js](file://shared/skills.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [server/src/utils/Logger.js](file://server/src/utils/Logger.js)

章节来源
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [shared/card_values.js](file://shared/card_values.js)
- [shared/skills.js](file://shared/skills.js)
- [server/src/utils/Logger.js](file://server/src/utils/Logger.js)

## 性能考虑
- 计算复杂度控制
  - 限制候选动作数量，优先评估高价值分支。
  - 使用缓存避免重复计算（如相同局面下的权重结果）。
  - 在高风险场景中采用近似评估与剪枝策略。

- 内存管理最佳实践
  - 避免在高频路径中创建大对象，尽量复用上下文与临时结构。
  - 及时释放不再使用的引用，防止内存泄漏。
  - 对日志输出进行节流与采样，降低IO开销。

- 监控与调优
  - 在关键路径埋点，记录耗时与内存占用。
  - 针对热点路径进行专项优化（如批量计算、向量化评估）。
  - 定期回归测试，确保优化不引入行为偏差。

[本节为通用指导，无需列出具体文件来源]

## 故障排查指南
- 常见问题
  - 决策超时：检查候选动作数量与评估复杂度，必要时降低搜索深度。
  - 权重异常：核对共享数据（卡牌价值、技能定义）是否与权重计算逻辑一致。
  - 行为不稳定：确认难度系数与随机性参数是否合理，避免过度抖动。
  - 日志过多：调整日志级别与采样频率，避免阻塞主循环。

- 定位方法
  - 在决策引擎与权重计算器中增加结构化日志，记录输入上下文与中间结果。
  - 使用最小复现用例隔离问题，逐步缩小范围。
  - 对比不同难度下的决策差异，定位参数敏感点。

章节来源
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [server/src/utils/Logger.js](file://server/src/utils/Logger.js)

## 结论
通过客户端可插拔的决策基类、增强器与注册表，以及服务端以AIBrain为核心的决策引擎与权重计算系统，本项目提供了完善的AI策略扩展框架。开发者可在不侵入核心逻辑的前提下，灵活添加自定义决策算法、扩展权重维度、定制策略评估器，并通过难度调节与行为树工具提升AI的可玩性与可维护性。配合性能优化与内存管理最佳实践，可实现稳定高效的AI体验。

[本节为总结性内容，无需列出具体文件来源]

## 附录
- 术语表
  - 决策基类：提供统一接口的AI决策抽象。
  - 增强器：注入额外评估因子的组件。
  - 注册表：集中管理决策项的容器。
  - 权重计算器：汇总多维度权重并生成最终得分的组件。
  - 行为树：将技能使用逻辑建模为节点的树形结构。

- 参考路径
  - 客户端AI：js/ai/*
  - 服务端AI：server/src/services/*
  - 共享数据：shared/*
  - 配置与常量：js/config/*

[本节为补充信息，无需列出具体文件来源]