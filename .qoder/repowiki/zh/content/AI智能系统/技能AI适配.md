# 技能AI适配

<cite>
**本文引用的文件**   
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [shared/skills.js](file://shared/skills.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [server/tests/unit/services/ActionDecisionEngine.test.js](file://server/tests/unit/services/ActionDecisionEngine.test.js)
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
本文件面向“技能AI适配系统”，系统性阐述以下主题：
- SkillAIAdapter适配器的工作原理、技能识别机制与效果预测算法
- SkillDecisionTree决策树的构建过程、节点评估与路径选择策略
- AISkillDecisionMaker的时机把握与目标选择逻辑
- 新技能的AI适配开发流程（含示例步骤）
- 技能组合分析、连锁反应预测与风险评估机制
- AI测试方法、性能优化技巧与常见问题解决方案

## 项目结构
围绕技能AI适配的核心代码主要分布在客户端与服务端：
- 客户端AI层：SkillAIAdapter、SkillDecisionTree、AISkillDecisionMaker，以及通用决策基类与校验器
- 服务端AI引擎：AIBrain、ActionDecisionEngine、ActionWeightCalculator
- 共享配置：skills.js定义技能元数据与规则
- 游戏运行时：Game、SkillManager提供状态与事件总线

```mermaid
graph TB
subgraph "客户端AI"
A["SkillAIAdapter<br/>适配器"]
B["SkillDecisionTree<br/>决策树"]
C["AISkillDecisionMaker<br/>决策制定器"]
D["AIDecisionBase<br/>决策基类"]
E["CardUsageValidator<br/>出牌校验"]
F["SkillUsageValidator<br/>技能使用校验"]
end
subgraph "服务端AI"
G["AIBrain<br/>AI大脑"]
H["ActionDecisionEngine<br/>行动决策引擎"]
I["ActionWeightCalculator<br/>权重计算器"]
end
subgraph "共享与运行时"
J["skills.js<br/>技能元数据"]
K["Game.js<br/>游戏状态"]
L["SkillManager.js<br/>技能管理器"]
end
A --> B
A --> C
A --> D
A --> E
A --> F
C --> H
H --> I
G --> H
A --> J
C --> J
H --> J
A --> K
C --> K
H --> K
A --> L
C --> L
H --> L
```

图表来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [shared/skills.js](file://shared/skills.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)

章节来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [shared/skills.js](file://shared/skills.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)

## 核心组件
本节聚焦三大核心组件的职责与交互：
- SkillAIAdapter：将底层技能/卡牌能力抽象为统一的AI可理解接口，负责技能识别、可用性与效果预估。
- SkillDecisionTree：以决策树形式组织多阶段判断（时机、条件、目标、代价），支持动态扩展与回溯。
- AISkillDecisionMaker：在合适时机触发决策，结合全局态势进行目标选择与动作排序。

章节来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)

## 架构总览
从请求到落地的端到端流程如下：

```mermaid
sequenceDiagram
participant Game as "Game.js"
participant SM as "SkillManager.js"
participant Adapter as "SkillAIAdapter"
participant Tree as "SkillDecisionTree"
participant Maker as "AISkillDecisionMaker"
participant Engine as "ActionDecisionEngine"
participant Weight as "ActionWeightCalculator"
participant Skills as "skills.js"
Game->>SM : "触发技能/出牌事件"
SM-->>Adapter : "上报可用候选集"
Adapter->>Skills : "读取技能元数据"
Adapter->>Adapter : "识别技能/卡牌可用性"
Adapter->>Adapter : "效果预测(期望收益/风险)"
Adapter->>Tree : "构建/更新决策树"
Tree-->>Maker : "返回候选路径"
Maker->>Engine : "提交候选动作序列"
Engine->>Weight : "计算各动作权重"
Weight-->>Engine : "权重结果"
Engine-->>Maker : "排序后的最佳动作"
Maker-->>Game : "执行最终决策"
```

图表来源
- [js/core/Game.js](file://js/core/Game.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [shared/skills.js](file://shared/skills.js)

## 详细组件分析

### SkillAIAdapter 适配器
职责与要点：
- 技能识别：基于共享技能元数据与当前游戏状态，筛选可触发的技能与卡牌。
- 可用性校验：调用CardUsageValidator与SkillUsageValidator进行合法性检查。
- 效果预测：对候选动作进行短期模拟，估算收益、风险与连锁影响。
- 输出标准化：统一为决策树可用的节点描述（时机、前置条件、目标集合、预期效果）。

关键实现模式：
- 分层过滤：先按阶段/事件过滤，再按资源/距离/目标规则过滤，最后按价值排序。
- 副作用建模：将伤害、回复、摸牌、弃牌等效果归一化为数值化指标。
- 缓存与增量更新：对稳定状态的子图进行缓存，减少重复计算。

```mermaid
classDiagram
class SkillAIAdapter {
+识别技能(事件, 状态)
+校验可用性(候选)
+预测效果(候选)
+输出决策节点()
}
class CardUsageValidator {
+校验出牌(手牌, 目标)
}
class SkillUsageValidator {
+校验技能(技能, 目标)
}
class SkillsMeta {
<<external>>
}
SkillAIAdapter --> CardUsageValidator : "使用"
SkillAIAdapter --> SkillUsageValidator : "使用"
SkillAIAdapter --> SkillsMeta : "读取"
```

图表来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [shared/skills.js](file://shared/skills.js)

章节来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [shared/skills.js](file://shared/skills.js)

### SkillDecisionTree 决策树
构建与运行流程：
- 根节点：当前事件/阶段上下文（如回合开始、受到伤害、出牌阶段）。
- 分支生成：根据可用技能/卡牌生成候选分支，每个分支包含条件、目标、代价与预期收益。
- 节点评估：对每个分支进行评分（收益-风险-机会成本），并标记不可行路径。
- 路径选择：采用贪心+回溯策略，优先高收益且低风险路径；必要时回退探索次优解。
- 剪枝与缓存：对等价状态或低价值分支进行剪枝；对常见局面缓存最优路径。

```mermaid
flowchart TD
Start(["进入决策树"]) --> BuildRoot["构建根节点<br/>事件/阶段上下文"]
BuildRoot --> GenBranches["生成候选分支<br/>技能/卡牌/目标"]
GenBranches --> Validate["条件与可用性校验"]
Validate --> Score["节点评分<br/>收益-风险-机会成本"]
Score --> Prune{"是否剪枝?"}
Prune --> |是| Skip["跳过该分支"]
Prune --> |否| Select["选择最优路径"]
Skip --> Next["继续评估其他分支"]
Next --> Select
Select --> Backtrack{"需要回溯吗?"}
Backtrack --> |是| ExploreAlt["探索替代路径"]
Backtrack --> |否| Output["输出决策路径"]
ExploreAlt --> Output
Output --> End(["结束"])
```

图表来源
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)

章节来源
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)

### AISkillDecisionMaker 决策制定器
时机把握与目标选择：
- 时机把握：监听Game与SkillManager的事件流，仅在有效窗口内触发决策，避免误判与重复决策。
- 目标选择：结合身份推断、威胁度、距离、护甲/抗性等因素，对目标进行排序。
- 动作编排：将多个技能/卡牌组合成连贯动作序列，最大化协同效应。
- 风险控制：对高风险动作设置阈值与回退策略，确保稳健性。

```mermaid
sequenceDiagram
participant Game as "Game.js"
participant SM as "SkillManager.js"
participant Maker as "AISkillDecisionMaker"
participant Tree as "SkillDecisionTree"
participant Engine as "ActionDecisionEngine"
Game->>SM : "事件广播"
SM-->>Maker : "通知决策点"
Maker->>Tree : "查询最优路径"
Tree-->>Maker : "返回候选动作序列"
Maker->>Engine : "提交动作序列进行打分"
Engine-->>Maker : "返回排序结果"
Maker-->>Game : "执行最终动作"
```

图表来源
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

章节来源
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

### 服务端AI引擎集成
- AIBrain：作为服务端AI入口，协调决策引擎与权重计算。
- ActionDecisionEngine：接收候选动作，调用权重计算器进行综合评估。
- ActionWeightCalculator：依据技能元数据、当前局势与历史统计计算权重。

```mermaid
classDiagram
class AIBrain {
+处理事件(事件, 状态)
+生成候选动作()
+执行决策(动作)
}
class ActionDecisionEngine {
+评估候选(候选集)
+排序输出()
}
class ActionWeightCalculator {
+计算权重(动作, 状态)
}
AIBrain --> ActionDecisionEngine : "委托评估"
ActionDecisionEngine --> ActionWeightCalculator : "调用权重计算"
```

图表来源
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

章节来源
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 依赖关系分析
- 松耦合设计：适配器通过校验器与元数据进行识别与评估，不直接依赖具体技能实现。
- 分层职责：客户端负责快速响应与本地决策，服务端负责权威评估与一致性。
- 外部依赖：skills.js提供技能元数据；Game与SkillManager提供运行时上下文。

```mermaid
graph LR
Adapter["SkillAIAdapter"] --> Validators["CardUsageValidator / SkillUsageValidator"]
Adapter --> Meta["skills.js"]
Adapter --> State["Game.js / SkillManager.js"]
Maker["AISkillDecisionMaker"] --> Engine["ActionDecisionEngine"]
Engine --> Weight["ActionWeightCalculator"]
```

图表来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [shared/skills.js](file://shared/skills.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

章节来源
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [shared/skills.js](file://shared/skills.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

## 性能考虑
- 决策树剪枝：对低价值分支提前剪枝，限制搜索深度，降低时间复杂度。
- 状态缓存：对常见局面的最优路径进行缓存，命中时直接返回。
- 增量评估：仅对受影响的状态子图重新计算，避免全量重算。
- 并行评估：对独立候选动作并行打分，缩短决策延迟。
- 权重计算优化：复用中间结果，减少重复函数调用。

[本节为通用指导，无需特定文件引用]

## 故障排查指南
- 症状：决策超时或卡顿
  - 排查：检查决策树深度与分支数量，确认是否存在未剪枝的长链。
  - 参考：[js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- 症状：错误地使用了不可用技能
  - 排查：核对SkillUsageValidator与CardUsageValidator的规则覆盖是否完整。
  - 参考：[js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js), [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- 症状：目标选择不合理
  - 排查：检查目标排序逻辑与权重因子（威胁度、距离、护甲等）。
  - 参考：[js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js), [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- 症状：服务端与客户端决策不一致
  - 排查：对比AIBrain与客户端决策路径，确认权重计算与元数据一致。
  - 参考：[server/src/services/AIBrain.js](file://server/src/services/AIBrain.js), [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

章节来源
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

## 结论
本系统通过适配器、决策树与决策制定器的协作，实现了可扩展、可评估、可回放的技能AI适配框架。借助服务端权重引擎与共享元数据，保证了决策的一致性与可维护性。建议持续完善剪枝策略、状态缓存与权重模型，以提升整体性能与稳定性。

[本节为总结性内容，无需特定文件引用]

## 附录

### 新技能AI适配开发流程（示例步骤）
- 步骤1：在共享元数据中登记技能信息（名称、类型、触发时机、目标规则、基础效果）。
  - 参考：[shared/skills.js](file://shared/skills.js)
- 步骤2：在适配器中注册该技能的识别与可用性校验逻辑。
  - 参考：[js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js), [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- 步骤3：为该技能编写效果预测规则（收益、风险、连锁影响）。
  - 参考：[js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- 步骤4：在决策树中增加对应分支与评分项，确保路径选择正确。
  - 参考：[js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- 步骤5：在服务端权重计算器中补充该技能的权重因子。
  - 参考：[server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- 步骤6：编写单元测试验证行为与边界情况。
  - 参考：[server/tests/unit/services/ActionDecisionEngine.test.js](file://server/tests/unit/services/ActionDecisionEngine.test.js)

章节来源
- [shared/skills.js](file://shared/skills.js)
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [server/tests/unit/services/ActionDecisionEngine.test.js](file://server/tests/unit/services/ActionDecisionEngine.test.js)

### 技能组合分析与连锁反应预测
- 组合分析：识别相邻动作间的协同增益（如先控后伤、先补后打），在权重中给予加成。
- 连锁预测：对可能触发的后续事件进行模拟，累计长期收益与风险。
- 风险评估：对负面连锁（误伤友方、暴露位置）进行惩罚，避免短视决策。

[本节为概念性说明，无需特定文件引用]

### 技能AI测试方法与基准
- 单测：针对决策引擎与权重计算进行用例覆盖，确保回归稳定。
  - 参考：[server/tests/unit/services/ActionDecisionEngine.test.js](file://server/tests/unit/services/ActionDecisionEngine.test.js)
- 场景回放：记录关键局面的输入与输出，便于复现与对比。
- 压力测试：在高并发下评估决策延迟与内存占用。

章节来源
- [server/tests/unit/services/ActionDecisionEngine.test.js](file://server/tests/unit/services/ActionDecisionEngine.test.js)