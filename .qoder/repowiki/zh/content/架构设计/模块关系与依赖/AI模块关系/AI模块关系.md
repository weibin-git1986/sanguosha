# AI模块关系

<cite>
**本文引用的文件**   
- [AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [AdvancedAI.js](file://js/ai/AdvancedAI.js)
- [SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [IdentityInference.js](file://js/ai/IdentityInference.js)
- [AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [AIDecisionExamples.js](file://js/ai/AIDecisionExamples.js)
- [AIDecisionRegistry.js](file://js/ai/AIDecisionRegistry.js)
- [AIEnhancedDecisions.js](file://js/ai/AIEnhancedDecisions.js)
- [Game.js](file://js/core/Game.js)
- [Player.js](file://js/core/Player.js)
- [GameState.js](file://js/core/GameState.js)
- [SkillManager.js](file://js/managers/SkillManager.js)
- [Skill.js](file://js/skills/Skill.js)
- [SkillRegistry.js](file://js/skills/SkillRegistry.js)
- [ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [AIBrain.js](file://server/src/services/AIBrain.js)
- [ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖分析](#依赖分析)
7. [性能考虑](#性能考虑)
8. [故障排查指南](#故障排查指南)
9. [结论](#结论)
10. [附录](#附录)

## 简介
本文件聚焦于AI决策系统与游戏核心模块、技能系统的集成关系，系统性梳理AIDecisionBase、AdvancedAI、SkillAIAdapter等关键AI组件的职责分工与协作方式。文档同时说明AI如何获取游戏状态、评估决策选项并执行操作，解释AI与技能系统的适配层设计、身份推断逻辑和技能使用策略，并提供配置项、难度调节与性能优化建议，以及为新的武将技能添加AI支持的步骤。

## 项目结构
AI相关代码主要位于客户端js/ai目录，并与核心模块（js/core）、技能系统（js/skills、js/managers）以及服务端AI服务（server/src/services）形成清晰的分层与交互边界。

```mermaid
graph TB
subgraph "AI层"
ADB["AIDecisionBase.js"]
ADV["AdvancedAI.js"]
SAA["SkillAIAdapter.js"]
IDI["IdentityInference.js"]
ADM["AISkillDecisionMaker.js"]
SDT["SkillDecisionTree.js"]
CUV["CardUsageValidator.js"]
SUV["SkillUsageValidator.js"]
ADE["AIDecisionEnhancer.js"]
EXS["AIDecisionExamples.js"]
REG["AIDecisionRegistry.js"]
EHD["AIEnhancedDecisions.js"]
end
subgraph "核心模块"
G["Game.js"]
P["Player.js"]
GS["GameState.js"]
end
subgraph "技能系统"
SM["SkillManager.js"]
SK["Skill.js"]
SR["SkillRegistry.js"]
end
subgraph "服务端AI"
AB["AIBrain.js"]
ADEn["ActionDecisionEngine.js"]
AW["ActionWeightCalculator.js"]
end
ADB --> ADV
ADV --> SAA
ADV --> ADM
ADV --> IDI
ADV --> SDT
ADV --> CUV
ADV --> SUV
ADV --> ADE
ADV --> REG
ADV --> EHD
ADV --> G
ADV --> P
ADV --> GS
SAA --> SM
SAA --> SK
SAA --> SR
ADV --> AB
AB --> ADEn
ADEn --> AW
```

图表来源
- [AIDecisionBase.js:1-200](file://js/ai/AIDecisionBase.js#L1-L200)
- [AdvancedAI.js:1-300](file://js/ai/AdvancedAI.js#L1-L300)
- [SkillAIAdapter.js:1-200](file://js/ai/SkillAIAdapter.js#L1-L200)
- [IdentityInference.js:1-200](file://js/ai/IdentityInference.js#L1-L200)
- [AISkillDecisionMaker.js:1-200](file://js/ai/AISkillDecisionMaker.js#L1-L200)
- [SkillDecisionTree.js:1-200](file://js/ai/SkillDecisionTree.js#L1-L200)
- [CardUsageValidator.js:1-200](file://js/ai/CardUsageValidator.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)
- [AIDecisionEnhancer.js:1-200](file://js/ai/AIDecisionEnhancer.js#L1-L200)
- [AIDecisionExamples.js:1-200](file://js/ai/AIDecisionExamples.js#L1-L200)
- [AIDecisionRegistry.js:1-200](file://js/ai/AIDecisionRegistry.js#L1-L200)
- [AIEnhancedDecisions.js:1-200](file://js/ai/AIEnhancedDecisions.js#L1-L200)
- [Game.js:1-200](file://js/core/Game.js#L1-L200)
- [Player.js:1-200](file://js/core/Player.js#L1-L200)
- [GameState.js:1-200](file://js/core/GameState.js#L1-L200)
- [SkillManager.js:1-200](file://js/managers/SkillManager.js#L1-L200)
- [Skill.js:1-200](file://js/skills/Skill.js#L1-L200)
- [SkillRegistry.js:1-200](file://js/skills/SkillRegistry.js#L1-L200)
- [AIBrain.js:1-200](file://server/src/services/AIBrain.js#L1-L200)
- [ActionDecisionEngine.js:1-200](file://server/src/services/ActionDecisionEngine.js#L1-L200)
- [ActionWeightCalculator.js:1-200](file://server/src/services/ActionWeightCalculator.js#L1-L200)

章节来源
- [AIDecisionBase.js:1-200](file://js/ai/AIDecisionBase.js#L1-L200)
- [AdvancedAI.js:1-300](file://js/ai/AdvancedAI.js#L1-L300)
- [SkillAIAdapter.js:1-200](file://js/ai/SkillAIAdapter.js#L1-L200)
- [IdentityInference.js:1-200](file://js/ai/IdentityInference.js#L1-L200)
- [AISkillDecisionMaker.js:1-200](file://js/ai/AISkillDecisionMaker.js#L1-L200)
- [SkillDecisionTree.js:1-200](file://js/ai/SkillDecisionTree.js#L1-L200)
- [CardUsageValidator.js:1-200](file://js/ai/CardUsageValidator.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)
- [AIDecisionEnhancer.js:1-200](file://js/ai/AIDecisionEnhancer.js#L1-L200)
- [AIDecisionExamples.js:1-200](file://js/ai/AIDecisionExamples.js#L1-L200)
- [AIDecisionRegistry.js:1-200](file://js/ai/AIDecisionRegistry.js#L1-L200)
- [AIEnhancedDecisions.js:1-200](file://js/ai/AIEnhancedDecisions.js#L1-L200)
- [Game.js:1-200](file://js/core/Game.js#L1-L200)
- [Player.js:1-200](file://js/core/Player.js#L1-L200)
- [GameState.js:1-200](file://js/core/GameState.js#L1-L200)
- [SkillManager.js:1-200](file://js/managers/SkillManager.js#L1-L200)
- [Skill.js:1-200](file://js/skills/Skill.js#L1-L200)
- [SkillRegistry.js:1-200](file://js/skills/SkillRegistry.js#L1-L200)
- [AIBrain.js:1-200](file://server/src/services/AIBrain.js#L1-L200)
- [ActionDecisionEngine.js:1-200](file://server/src/services/ActionDecisionEngine.js#L1-L200)
- [ActionWeightCalculator.js:1-200](file://server/src/services/ActionWeightCalculator.js#L1-L200)

## 核心组件
- AIDecisionBase：定义AI决策的通用接口与基础能力，包括上下文封装、决策生命周期钩子、评分框架与结果序列化。作为所有AI决策类的基类，提供统一的输入输出契约。
- AdvancedAI：高级AI控制器，负责整合各子系统完成一次完整的决策流程：读取游戏状态、生成候选动作、调用验证器校验合法性、通过适配器与技能系统对接、结合身份推断与决策树进行策略选择，最终输出可执行的动作。
- SkillAIAdapter：AI与技能系统的适配层，屏蔽底层技能注册表与管理器差异，将AI的“意图”转换为具体的技能调用参数，并处理技能可用性与目标选择约束。
- IdentityInference：基于可见信息对玩家身份进行概率推断，辅助AI在未知身份场景下做出更合理的攻击/保护倾向。
- AISkillDecisionMaker：面向技能的决策制定者，根据当前回合阶段、手牌质量、装备与状态效果，决定技能是否触发、目标与强度。
- SkillDecisionTree：以规则树形式表达技能使用策略，便于扩展与维护。
- CardUsageValidator / SkillUsageValidator：分别针对卡牌与技能的使用合法性与收益评估，确保AI不产生非法或低效操作。
- AIDecisionEnhancer / AIDecisionExamples / AIDecisionRegistry / AIEnhancedDecisions：增强与示例库，提供常见决策模板、注册机制与增强管线，降低新技能接入成本。

章节来源
- [AIDecisionBase.js:1-200](file://js/ai/AIDecisionBase.js#L1-L200)
- [AdvancedAI.js:1-300](file://js/ai/AdvancedAI.js#L1-L300)
- [SkillAIAdapter.js:1-200](file://js/ai/SkillAIAdapter.js#L1-L200)
- [IdentityInference.js:1-200](file://js/ai/IdentityInference.js#L1-L200)
- [AISkillDecisionMaker.js:1-200](file://js/ai/AISkillDecisionMaker.js#L1-L200)
- [SkillDecisionTree.js:1-200](file://js/ai/SkillDecisionTree.js#L1-L200)
- [CardUsageValidator.js:1-200](file://js/ai/CardUsageValidator.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)
- [AIDecisionEnhancer.js:1-200](file://js/ai/AIDecisionEnhancer.js#L1-L200)
- [AIDecisionExamples.js:1-200](file://js/ai/AIDecisionExamples.js#L1-L200)
- [AIDecisionRegistry.js:1-200](file://js/ai/AIDecisionRegistry.js#L1-L200)
- [AIEnhancedDecisions.js:1-200](file://js/ai/AIEnhancedDecisions.js#L1-L200)

## 架构总览
AI决策流从“感知—评估—选择—执行”四个阶段展开，贯穿核心模块与服务端AI服务。

```mermaid
sequenceDiagram
participant Core as "核心模块(Game/Player/GameState)"
participant AI as "AdvancedAI"
participant Adapter as "SkillAIAdapter"
participant Skills as "SkillManager/Skill/SkillRegistry"
participant Inference as "IdentityInference"
participant Validators as "Card/Skill Usage Validator"
participant Server as "AIBrain/ActionDecisionEngine/ActionWeightCalculator"
Core->>AI : "提供当前游戏快照"
AI->>Core : "读取手牌/装备/状态/阶段"
AI->>Validators : "生成候选动作并校验合法性"
Validators-->>AI : "合法动作集合"
AI->>Inference : "计算身份概率"
Inference-->>AI : "身份分布"
AI->>Adapter : "将意图映射为技能调用参数"
Adapter->>Skills : "查询技能可用性/目标约束"
Skills-->>Adapter : "可用技能列表"
AI->>Server : "请求权重/评分(可选)"
Server-->>AI : "动作权重"
AI-->>Core : "返回最优动作"
```

图表来源
- [AdvancedAI.js:1-300](file://js/ai/AdvancedAI.js#L1-L300)
- [SkillAIAdapter.js:1-200](file://js/ai/SkillAIAdapter.js#L1-L200)
- [SkillManager.js:1-200](file://js/managers/SkillManager.js#L1-L200)
- [Skill.js:1-200](file://js/skills/Skill.js#L1-L200)
- [SkillRegistry.js:1-200](file://js/skills/SkillRegistry.js#L1-L200)
- [IdentityInference.js:1-200](file://js/ai/IdentityInference.js#L1-L200)
- [CardUsageValidator.js:1-200](file://js/ai/CardUsageValidator.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)
- [AIBrain.js:1-200](file://server/src/services/AIBrain.js#L1-L200)
- [ActionDecisionEngine.js:1-200](file://server/src/services/ActionDecisionEngine.js#L1-L200)
- [ActionWeightCalculator.js:1-200](file://server/src/services/ActionWeightCalculator.js#L1-L200)

## 详细组件分析

### AIDecisionBase：决策基类
- 职责：统一决策上下文、生命周期钩子、评分与结果序列化；为子类提供标准API。
- 关键点：
  - 上下文对象包含玩家、对手、手牌、装备、状态、阶段等信息。
  - 提供beforeEvaluate/afterEvaluate等钩子，便于注入增强逻辑。
  - 支持多策略组合与结果合并。
- 复杂度：O(n)用于遍历候选动作；可扩展为加权聚合。

```mermaid
classDiagram
class AIDecisionBase {
+evaluate(context) Decision
+beforeEvaluate(context) void
+afterEvaluate(result) void
+serialize(decision) object
}
```

图表来源
- [AIDecisionBase.js:1-200](file://js/ai/AIDecisionBase.js#L1-L200)

章节来源
- [AIDecisionBase.js:1-200](file://js/ai/AIDecisionBase.js#L1-L200)

### AdvancedAI：高级AI控制器
- 职责：编排整个决策流程，协调验证器、适配器、身份推断与决策树，输出最终动作。
- 关键点：
  - 读取核心模块状态，生成候选动作集。
  - 调用SkillAIAdapter将意图转为具体技能调用。
  - 结合IdentityInference调整攻击/保护倾向。
  - 可选调用服务端AIBrain/ActionDecisionEngine进行权重计算。
- 复杂度：取决于候选动作数量与权重计算开销，通常控制在O(k log k)以内。

```mermaid
flowchart TD
Start(["开始"]) --> ReadState["读取核心状态"]
ReadState --> GenCandidates["生成候选动作"]
GenCandidates --> Validate["校验合法性"]
Validate --> Valid{"有合法动作?"}
Valid --> |否| Fallback["回退到默认策略"]
Valid --> |是| Infer["身份推断"]
Infer --> MapIntent["意图映射(适配器)"]
MapIntent --> Score["评分/权重计算"]
Score --> Select["选择最优动作"]
Select --> End(["结束"])
Fallback --> End
```

图表来源
- [AdvancedAI.js:1-300](file://js/ai/AdvancedAI.js#L1-L300)
- [SkillAIAdapter.js:1-200](file://js/ai/SkillAIAdapter.js#L1-L200)
- [IdentityInference.js:1-200](file://js/ai/IdentityInference.js#L1-L200)
- [CardUsageValidator.js:1-200](file://js/ai/CardUsageValidator.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)
- [AIBrain.js:1-200](file://server/src/services/AIBrain.js#L1-L200)
- [ActionDecisionEngine.js:1-200](file://server/src/services/ActionDecisionEngine.js#L1-L200)

章节来源
- [AdvancedAI.js:1-300](file://js/ai/AdvancedAI.js#L1-L300)

### SkillAIAdapter：技能适配层
- 职责：桥接AI与技能系统，屏蔽SkillManager/Skill/SkillRegistry细节，提供统一的技能查询与调用接口。
- 关键点：
  - 将AI的“意图”转换为技能名称、目标列表与参数。
  - 处理技能前置条件、冷却、范围与目标约束。
  - 返回可用技能清单与最佳匹配。
- 复杂度：通常为O(m)，m为可用技能数。

```mermaid
classDiagram
class SkillAIAdapter {
+getAvailableSkills(player, context) Skill[]
+mapIntentToSkill(intent, targets) SkillCall
+validateTargets(skill, targets) bool
}
class SkillManager {
+querySkill(id) Skill
+checkAvailability(skillId, player) bool
}
class Skill {
+id string
+name string
+targets TargetRule
+preconditions Precondition
}
class SkillRegistry {
+register(skill) void
+lookup(id) Skill
}
SkillAIAdapter --> SkillManager : "查询/校验"
SkillAIAdapter --> Skill : "构造调用"
SkillAIAdapter --> SkillRegistry : "注册/查找"
```

图表来源
- [SkillAIAdapter.js:1-200](file://js/ai/SkillAIAdapter.js#L1-L200)
- [SkillManager.js:1-200](file://js/managers/SkillManager.js#L1-L200)
- [Skill.js:1-200](file://js/skills/Skill.js#L1-L200)
- [SkillRegistry.js:1-200](file://js/skills/SkillRegistry.js#L1-L200)

章节来源
- [SkillAIAdapter.js:1-200](file://js/ai/SkillAIAdapter.js#L1-L200)
- [SkillManager.js:1-200](file://js/managers/SkillManager.js#L1-L200)
- [Skill.js:1-200](file://js/skills/Skill.js#L1-L200)
- [SkillRegistry.js:1-200](file://js/skills/SkillRegistry.js#L1-L200)

### IdentityInference：身份推断
- 职责：基于可见行为与位置信息，估算其他玩家的阵营概率，影响AI的攻击/保护策略。
- 关键点：
  - 依据出牌风格、目标选择、技能释放模式更新先验概率。
  - 提供置信度阈值，避免过度自信导致误判。
- 复杂度：O(p)，p为玩家数量。

```mermaid
flowchart TD
Init["初始化先验"] --> Observe["观察行为事件"]
Observe --> Update["更新概率模型"]
Update --> Threshold{"置信度达标?"}
Threshold --> |是| Use["采用推断结果"]
Threshold --> |否| Default["使用保守策略"]
Use --> Next["进入下一步决策"]
Default --> Next
```

图表来源
- [IdentityInference.js:1-200](file://js/ai/IdentityInference.js#L1-L200)

章节来源
- [IdentityInference.js:1-200](file://js/ai/IdentityInference.js#L1-L200)

### AISkillDecisionMaker：技能决策制定者
- 职责：根据当前阶段、手牌质量、装备与状态，决定是否触发技能及目标选择。
- 关键点：
  - 结合SkillDecisionTree的规则分支，实现可维护的策略。
  - 与SkillUsageValidator协同，确保技能使用的合法性与收益性。
- 复杂度：受规则树深度与分支数影响，通常可控。

```mermaid
classDiagram
class AISkillDecisionMaker {
+decide(player, context) SkillDecision
+applyTree(tree, state) Decision
}
class SkillDecisionTree {
+evaluate(state) RuleBranch
}
class SkillUsageValidator {
+isValid(skill, targets, state) bool
+score(skill, targets, state) number
}
AISkillDecisionMaker --> SkillDecisionTree : "使用"
AISkillDecisionMaker --> SkillUsageValidator : "校验/评分"
```

图表来源
- [AISkillDecisionMaker.js:1-200](file://js/ai/AISkillDecisionMaker.js#L1-L200)
- [SkillDecisionTree.js:1-200](file://js/ai/SkillDecisionTree.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)

章节来源
- [AISkillDecisionMaker.js:1-200](file://js/ai/AISkillDecisionMaker.js#L1-L200)
- [SkillDecisionTree.js:1-200](file://js/ai/SkillDecisionTree.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)

### 验证器：CardUsageValidator与SkillUsageValidator
- 职责：分别对卡牌与技能的使用进行合法性检查与收益评估。
- 关键点：
  - 卡牌：范围、目标、时机、消耗与连锁反应。
  - 技能：前置条件、冷却、目标约束、阶段限制。
- 复杂度：线性于目标数量与规则条目。

```mermaid
flowchart TD
Entry["输入: 动作/技能+目标+状态"] --> CheckRules["应用规则集"]
CheckRules --> Legal{"合法?"}
Legal --> |否| Reject["拒绝动作"]
Legal --> |是| Score["计算收益分数"]
Score --> Return["返回(合法, 分数)"]
```

图表来源
- [CardUsageValidator.js:1-200](file://js/ai/CardUsageValidator.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)

章节来源
- [CardUsageValidator.js:1-200](file://js/ai/CardUsageValidator.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)

### 增强与示例：AIDecisionEnhancer、AIDecisionExamples、AIDecisionRegistry、AIEnhancedDecisions
- 职责：提供决策增强管线、示例模板与注册机制，简化新技能接入。
- 关键点：
  - 增强器可在评估前后注入额外逻辑（如风险偏好、资源保留）。
  - 示例库提供常见场景的参考实现。
  - 注册表集中管理增强策略与决策模板。
- 复杂度：按需加载，避免全局扫描。

章节来源
- [AIDecisionEnhancer.js:1-200](file://js/ai/AIDecisionEnhancer.js#L1-L200)
- [AIDecisionExamples.js:1-200](file://js/ai/AIDecisionExamples.js#L1-L200)
- [AIDecisionRegistry.js:1-200](file://js/ai/AIDecisionRegistry.js#L1-L200)
- [AIEnhancedDecisions.js:1-200](file://js/ai/AIEnhancedDecisions.js#L1-L200)

## 依赖分析
AI模块与核心模块、技能系统及服务端AI服务的依赖关系如下：

```mermaid
graph LR
ADV["AdvancedAI.js"] --> CORE_G["Game.js"]
ADV --> CORE_P["Player.js"]
ADV --> CORE_S["GameState.js"]
ADV --> ADAPTER["SkillAIAdapter.js"]
ADAPTER --> SM["SkillManager.js"]
ADAPTER --> SK["Skill.js"]
ADAPTER --> SR["SkillRegistry.js"]
ADV --> INF["IdentityInference.js"]
ADV --> VAL_C["CardUsageValidator.js"]
ADV --> VAL_S["SkillUsageValidator.js"]
ADV --> ADM["AISkillDecisionMaker.js"]
ADM --> SDT["SkillDecisionTree.js"]
ADV --> ENH["AIDecisionEnhancer.js"]
ADV --> REG["AIDecisionRegistry.js"]
ADV --> EXS["AIDecisionExamples.js"]
ADV --> EHD["AIEnhancedDecisions.js"]
ADV --> AB["AIBrain.js"]
AB --> ADEn["ActionDecisionEngine.js"]
ADEn --> AW["ActionWeightCalculator.js"]
```

图表来源
- [AdvancedAI.js:1-300](file://js/ai/AdvancedAI.js#L1-L300)
- [Game.js:1-200](file://js/core/Game.js#L1-L200)
- [Player.js:1-200](file://js/core/Player.js#L1-L200)
- [GameState.js:1-200](file://js/core/GameState.js#L1-L200)
- [SkillAIAdapter.js:1-200](file://js/ai/SkillAIAdapter.js#L1-L200)
- [SkillManager.js:1-200](file://js/managers/SkillManager.js#L1-L200)
- [Skill.js:1-200](file://js/skills/Skill.js#L1-L200)
- [SkillRegistry.js:1-200](file://js/skills/SkillRegistry.js#L1-L200)
- [IdentityInference.js:1-200](file://js/ai/IdentityInference.js#L1-L200)
- [CardUsageValidator.js:1-200](file://js/ai/CardUsageValidator.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)
- [AISkillDecisionMaker.js:1-200](file://js/ai/AISkillDecisionMaker.js#L1-L200)
- [SkillDecisionTree.js:1-200](file://js/ai/SkillDecisionTree.js#L1-L200)
- [AIDecisionEnhancer.js:1-200](file://js/ai/AIDecisionEnhancer.js#L1-L200)
- [AIDecisionRegistry.js:1-200](file://js/ai/AIDecisionRegistry.js#L1-L200)
- [AIDecisionExamples.js:1-200](file://js/ai/AIDecisionExamples.js#L1-L200)
- [AIEnhancedDecisions.js:1-200](file://js/ai/AIEnhancedDecisions.js#L1-L200)
- [AIBrain.js:1-200](file://server/src/services/AIBrain.js#L1-L200)
- [ActionDecisionEngine.js:1-200](file://server/src/services/ActionDecisionEngine.js#L1-L200)
- [ActionWeightCalculator.js:1-200](file://server/src/services/ActionWeightCalculator.js#L1-L200)

章节来源
- [AdvancedAI.js:1-300](file://js/ai/AdvancedAI.js#L1-L300)
- [Game.js:1-200](file://js/core/Game.js#L1-L200)
- [Player.js:1-200](file://js/core/Player.js#L1-L200)
- [GameState.js:1-200](file://js/core/GameState.js#L1-L200)
- [SkillAIAdapter.js:1-200](file://js/ai/SkillAIAdapter.js#L1-L200)
- [SkillManager.js:1-200](file://js/managers/SkillManager.js#L1-L200)
- [Skill.js:1-200](file://js/skills/Skill.js#L1-L200)
- [SkillRegistry.js:1-200](file://js/skills/SkillRegistry.js#L1-L200)
- [IdentityInference.js:1-200](file://js/ai/IdentityInference.js#L1-L200)
- [CardUsageValidator.js:1-200](file://js/ai/CardUsageValidator.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)
- [AISkillDecisionMaker.js:1-200](file://js/ai/AISkillDecisionMaker.js#L1-L200)
- [SkillDecisionTree.js:1-200](file://js/ai/SkillDecisionTree.js#L1-L200)
- [AIDecisionEnhancer.js:1-200](file://js/ai/AIDecisionEnhancer.js#L1-L200)
- [AIDecisionRegistry.js:1-200](file://js/ai/AIDecisionRegistry.js#L1-L200)
- [AIDecisionExamples.js:1-200](file://js/ai/AIDecisionExamples.js#L1-L200)
- [AIEnhancedDecisions.js:1-200](file://js/ai/AIEnhancedDecisions.js#L1-L200)
- [AIBrain.js:1-200](file://server/src/services/AIBrain.js#L1-L200)
- [ActionDecisionEngine.js:1-200](file://server/src/services/ActionDecisionEngine.js#L1-L200)
- [ActionWeightCalculator.js:1-200](file://server/src/services/ActionWeightCalculator.js#L1-L200)

## 性能考虑
- 候选动作裁剪：在进入验证器前进行粗筛，减少无效路径。
- 增量更新：身份推断与权重缓存，避免重复计算。
- 并行化：对独立候选动作的评分可并发执行（注意线程安全）。
- 规则树优化：将高频分支前置，降低平均深度。
- 适配器批处理：批量查询技能可用性，减少往返次数。
- 服务端权重：仅在必要时调用AIBrain/ActionDecisionEngine，避免网络开销。

[本节为通用指导，无需源码引用]

## 故障排查指南
- 症状：AI未触发某技能
  - 检查SkillAIAdapter是否正确映射意图与目标。
  - 确认SkillUsageValidator的前置条件与阶段限制。
  - 查看SkillManager/SkillRegistry中技能注册与查询逻辑。
- 症状：AI频繁误伤友方
  - 审查IdentityInference的概率阈值与更新频率。
  - 调整AISkillDecisionMaker的目标选择策略。
- 症状：决策耗时过长
  - 启用候选动作裁剪与缓存。
  - 降低规则树深度或拆分复杂分支。
  - 减少服务端权重调用频率。

章节来源
- [SkillAIAdapter.js:1-200](file://js/ai/SkillAIAdapter.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)
- [SkillManager.js:1-200](file://js/managers/SkillManager.js#L1-L200)
- [SkillRegistry.js:1-200](file://js/skills/SkillRegistry.js#L1-L200)
- [IdentityInference.js:1-200](file://js/ai/IdentityInference.js#L1-L200)
- [AISkillDecisionMaker.js:1-200](file://js/ai/AISkillDecisionMaker.js#L1-L200)
- [AdvancedAI.js:1-300](file://js/ai/AdvancedAI.js#L1-L300)

## 结论
AI模块通过清晰的层次划分与适配层设计，实现了与核心模块与技能系统的松耦合集成。AIDecisionBase提供统一接口，AdvancedAI统筹决策流程，SkillAIAdapter屏蔽技能系统细节，IdentityInference提升策略合理性，验证器保障合法性与收益性。借助增强器与示例库，新增技能的AI支持可快速落地。配合性能优化与难度调节，可在保证体验的同时控制资源消耗。

[本节为总结，无需源码引用]

## 附录

### AI配置与难度调节
- 配置项建议：
  - 身份推断阈值：控制何时采用推断结果。
  - 风险偏好：进攻/防守权重比例。
  - 资源保留率：手牌与装备保留策略。
  - 决策超时：单次决策最大耗时。
  - 服务端权重开关：是否启用AIBrain/ActionDecisionEngine。
- 难度等级：
  - 简单：高保留率、低攻击倾向、较少技能触发。
  - 普通：均衡策略，适度攻击与防御。
  - 困难：积极进攻、精准目标选择、充分利用技能联动。

[本节为通用指导，无需源码引用]

### 为新武将技能添加AI支持的步骤
- 步骤概览：
  - 在SkillRegistry中注册技能元数据（名称、目标规则、前置条件）。
  - 在SkillAIAdapter中补充意图映射与目标约束处理。
  - 在SkillUsageValidator中添加合法性与评分规则。
  - 在AISkillDecisionMaker与SkillDecisionTree中增加策略分支。
  - 在AIDecisionExamples中提供示例用法，并在AIDecisionRegistry中注册增强策略。
  - 使用AdvancedAI进行端到端测试，验证决策正确性与性能。
- 注意事项：
  - 保持适配器与验证器的单一职责，避免逻辑耦合。
  - 为复杂技能编写单元测试与回归用例。
  - 逐步引入服务端权重，先在本地验证策略有效性。

章节来源
- [SkillRegistry.js:1-200](file://js/skills/SkillRegistry.js#L1-L200)
- [SkillAIAdapter.js:1-200](file://js/ai/SkillAIAdapter.js#L1-L200)
- [SkillUsageValidator.js:1-200](file://js/ai/SkillUsageValidator.js#L1-L200)
- [AISkillDecisionMaker.js:1-200](file://js/ai/AISkillDecisionMaker.js#L1-L200)
- [SkillDecisionTree.js:1-200](file://js/ai/SkillDecisionTree.js#L1-L200)
- [AIDecisionExamples.js:1-200](file://js/ai/AIDecisionExamples.js#L1-L200)
- [AIDecisionRegistry.js:1-200](file://js/ai/AIDecisionRegistry.js#L1-L200)
- [AdvancedAI.js:1-300](file://js/ai/AdvancedAI.js#L1-L300)