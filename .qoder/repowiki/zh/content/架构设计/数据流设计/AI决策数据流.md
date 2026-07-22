# AI决策数据流

<cite>
**本文引用的文件**   
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/IdentityInference.js](file://js/ai/IdentityInference.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/core/GameState.js](file://js/core/GameState.js)
- [js/core/Player.js](file://js/core/Player.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [js/test/AIDecisionTester.js](file://js/test/AIDecisionTester.js)
- [js/test/DebugPanel.js](file://js/test/DebugPanel.js)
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
10. [附录](#附录)

## 简介
本文件聚焦于AI系统的决策数据流，完整描述从“感知游戏状态”到“分析局势、评估选项、执行决策”的全链路。文档覆盖权重计算算法、策略选择机制、技能使用判断逻辑，并说明AI学习机制、难度调节与决策透明度控制，最后提供行为分析与调试工具的使用指引。

## 项目结构
AI相关代码分布在服务端与客户端：
- 服务端：负责核心决策引擎、权重计算与统一调度（AIBrain、ActionDecisionEngine、ActionWeightCalculator）。
- 客户端：提供AI决策基类、增强器、技能决策器、适配器、判定树与合法性校验等能力，便于本地测试与可视化调试。

```mermaid
graph TB
subgraph "服务端"
AIB["AIBrain<br/>统一决策入口"]
Engine["ActionDecisionEngine<br/>决策编排"]
Weight["ActionWeightCalculator<br/>权重计算"]
end
subgraph "客户端"
Base["AIDecisionBase<br/>AI决策基类"]
Enhance["AIDecisionEnhancer<br/>决策增强"]
SkillMaker["AISkillDecisionMaker<br/>技能决策"]
Adapter["SkillAIAdapter<br/>技能适配"]
Tree["SkillDecisionTree<br/>决策树"]
CardVal["CardUsageValidator<br/>出牌合法性"]
SkillVal["SkillUsageValidator<br/>技能合法性"]
Identity["IdentityInference<br/>身份推断"]
end
Game["Game/GameState/Player<br/>游戏状态"]
SM["SkillManager<br/>技能管理"]
AIB --> Engine --> Weight
Base --> Enhance --> SkillMaker --> Adapter --> Tree
Base --> CardVal
Base --> SkillVal
Base --> Identity
Engine --> Game
SkillMaker --> SM
```

**图示来源**
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/IdentityInference.js](file://js/ai/IdentityInference.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/core/GameState.js](file://js/core/GameState.js)
- [js/core/Player.js](file://js/core/Player.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)

**章节来源**
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/IdentityInference.js](file://js/ai/IdentityInference.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/core/GameState.js](file://js/core/GameState.js)
- [js/core/Player.js](file://js/core/Player.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)

## 核心组件
- 统一决策入口（服务端）：负责在触发时机收集上下文、调用决策引擎、输出最终动作。
- 决策编排（服务端）：将候选动作集合化、并行或串行评估、合并结果、选择最优。
- 权重计算（服务端）：对每个候选动作进行多维度打分（收益、风险、时机、资源、目标价值等），支持可配置权重系数。
- AI决策基类（客户端）：封装通用流程（感知、候选生成、评分、选择、执行），提供扩展点。
- 决策增强器（客户端）：注入额外策略（如保守/激进模式、随机扰动、记忆回放）。
- 技能决策器（客户端）：针对技能释放的专门决策路径，结合技能元信息与当前局面。
- 技能适配器（客户端）：将通用决策结果映射为具体技能调用参数。
- 决策树（客户端）：以规则/条件组合表达复杂策略分支。
- 合法性校验（客户端）：出牌与技能使用的规则校验，确保候选集合法。
- 身份推断（客户端）：基于可见信息推断其他玩家身份，辅助策略选择。
- 游戏状态（客户端/服务端）：提供回合阶段、手牌、装备、血量、标记、事件等上下文。
- 技能管理（客户端）：注册与查询技能元数据、效果与响应链。

**章节来源**
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/IdentityInference.js](file://js/ai/IdentityInference.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/core/GameState.js](file://js/core/GameState.js)
- [js/core/Player.js](file://js/core/Player.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)

## 架构总览
下图展示一次典型AI决策的数据流：从事件触发到最终执行。

```mermaid
sequenceDiagram
participant G as "Game/GameState"
participant B as "AIBrain"
participant E as "ActionDecisionEngine"
participant W as "ActionWeightCalculator"
participant C as "客户端AI(可选)"
participant S as "SkillManager"
G->>B : "触发决策事件(回合/响应/技能)"
B->>E : "构建上下文+候选动作"
E->>W : "逐项计算权重"
W-->>E : "返回评分与解释"
E->>C : "若启用客户端增强, 传入候选"
C-->>E : "返回增强后的评分/偏好"
E->>S : "解析技能元数据/约束"
E-->>B : "选择最优动作"
B->>G : "执行动作(出牌/技能/目标)"
```

**图示来源**
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/core/GameState.js](file://js/core/GameState.js)

## 详细组件分析

### 服务端：统一决策入口（AIBrain）
- 职责：监听游戏事件，组装上下文，协调决策引擎，回写执行结果。
- 关键流程：
  - 事件接入：接收来自Game/GameState的事件信号。
  - 上下文构建：抽取当前玩家、阶段、手牌、目标、可用技能等信息。
  - 决策委派：调用ActionDecisionEngine生成并评估候选。
  - 结果执行：将最终动作下发至Game执行。
- 复杂度：O(N) 与候选动作数量线性相关；I/O集中在状态读取与执行。

**章节来源**
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/core/GameState.js](file://js/core/GameState.js)

### 服务端：决策编排（ActionDecisionEngine）
- 职责：候选动作生成、并行/串行评估、合并评分、冲突消解、选择最优。
- 关键流程：
  - 候选生成：根据阶段与事件类型枚举可能动作（出牌、弃牌、发动技能、无操作）。
  - 评估流水线：调用权重计算器，必要时引入客户端增强器。
  - 选择策略：按最高分优先，平局时按确定性/风险偏好打破。
  - 执行准备：将动作转换为可执行指令，交由上层执行。
- 复杂度：O(N·M)，N为候选数，M为评估维度。

**章节来源**
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

### 服务端：权重计算（ActionWeightCalculator）
- 职责：对每个候选动作进行多维打分，输出分数与解释。
- 主要维度（示例）：
  - 即时收益：伤害、过牌、护甲、回复等直接增益。
  - 风险暴露：被反击概率、反制牌存在性、自身脆弱度。
  - 时机价值：阶段内优先级（如先手压制、后手补牌）。
  - 资源效率：消耗牌的价值与剩余手牌质量。
  - 目标价值：目标身份/距离/防御/威胁等级。
  - 协同效应：与其他已生效技能/装备的联动。
- 输出：数值分数 + 可解释因子（用于调试与透明度）。
- 复杂度：O(D)，D为评估维度数量。

**章节来源**
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)

### 客户端：AI决策基类（AIDecisionBase）
- 职责：定义标准决策生命周期（感知→候选→评分→选择→执行），提供钩子与日志。
- 扩展点：
  - 自定义候选生成器
  - 自定义评分函数
  - 自定义选择策略
- 与状态交互：通过Game/GameState/Player获取上下文。

**章节来源**
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/core/GameState.js](file://js/core/GameState.js)
- [js/core/Player.js](file://js/core/Player.js)

### 客户端：决策增强器（AIDecisionEnhancer）
- 职责：在基础评分之上注入策略偏好（如稳健/激进）、随机扰动、历史经验回放。
- 适用场景：模拟不同难度、增加不可预测性、实现在线学习更新。

**章节来源**
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)

### 客户端：技能决策器（AISkillDecisionMaker）
- 职责：针对技能释放的专用决策路径，考虑技能冷却、前置条件、目标选择与连锁反应。
- 与管理器协作：通过SkillManager获取技能元数据与效果约束。

**章节来源**
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)

### 客户端：技能适配器（SkillAIAdapter）
- 职责：将通用决策结果映射为具体技能调用参数（目标、顺序、附加选项）。
- 作用：屏蔽技能差异，统一上层决策接口。

**章节来源**
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)

### 客户端：技能决策树（SkillDecisionTree）
- 职责：用条件节点组织复杂策略分支，便于可视化与调参。
- 优势：高可解释性，适合规则型策略与教学演示。

**章节来源**
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)

### 客户端：合法性校验（CardUsageValidator / SkillUsageValidator）
- 职责：确保候选动作符合规则（出牌限制、技能前置、目标有效性）。
- 位置：在候选生成后立即过滤，减少无效评估。

**章节来源**
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)

### 客户端：身份推断（IdentityInference）
- 职责：基于可见行为与牌面信息推断其他玩家身份，影响攻击/保护倾向。
- 输出：身份概率分布，供权重计算与策略选择参考。

**章节来源**
- [js/ai/IdentityInference.js](file://js/ai/IdentityInference.js)

### 客户端：调试与测试（AIDecisionTester / DebugPanel）
- 职责：提供单步运行、断点、指标采集、可视化面板，帮助定位问题与验证策略。
- 用法要点：
  - 启动测试用例，观察候选集与评分明细。
  - 切换难度/策略开关，对比行为差异。
  - 导出决策日志，用于离线分析。

**章节来源**
- [js/test/AIDecisionTester.js](file://js/test/AIDecisionTester.js)
- [js/test/DebugPanel.js](file://js/test/DebugPanel.js)

## 依赖关系分析
- 松耦合设计：
  - 决策引擎与权重计算分离，便于替换评分模型。
  - 客户端AI与服务器端AI可并行演进，通过统一上下文协议对接。
- 关键依赖：
  - 所有组件依赖Game/GameState/Player提供的状态快照。
  - 技能相关组件依赖SkillManager的元数据与约束。
- 潜在循环：
  - 避免在权重计算中反向调用决策引擎，防止递归。
  - 决策树仅做条件判断，不直接修改状态。

```mermaid
classDiagram
class AIBrain {
+onEvent(event)
+buildContext()
+execute(action)
}
class ActionDecisionEngine {
+generateCandidates()
+evaluateAll()
+selectBest()
}
class ActionWeightCalculator {
+score(candidate)
+explain()
}
class AIDecisionBase {
+sense()
+plan()
+decide()
+act()
}
class AIDecisionEnhancer {
+enhance(scoreMap)
}
class AISkillDecisionMaker {
+makeSkillDecision()
}
class SkillAIAdapter {
+adapt(decision)
}
class SkillDecisionTree {
+evaluate(node)
}
class CardUsageValidator {
+isValid(card, target)
}
class SkillUsageValidator {
+isValid(skill, target)
}
class IdentityInference {
+infer()
}
class SkillManager {
+getMeta(skillId)
+getConstraints(skillId)
}
class GameState
class Player
class Game
AIBrain --> ActionDecisionEngine : "委托"
ActionDecisionEngine --> ActionWeightCalculator : "评分"
AIDecisionBase --> AIDecisionEnhancer : "增强"
AIDecisionBase --> AISkillDecisionMaker : "技能决策"
AISkillDecisionMaker --> SkillAIAdapter : "适配"
AISkillDecisionMaker --> SkillDecisionTree : "规则"
AIDecisionBase --> CardUsageValidator : "校验"
AIDecisionBase --> SkillUsageValidator : "校验"
AIDecisionBase --> IdentityInference : "推断"
AIBrain --> GameState : "读取"
AIBrain --> Player : "读取"
AIBrain --> Game : "执行"
```

**图示来源**
- [server/src/services/AIBrain.js](file://server/src/services/AIBrain.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [js/ai/AIDecisionBase.js](file://js/ai/AIDecisionBase.js)
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/ai/CardUsageValidator.js](file://js/ai/CardUsageValidator.js)
- [js/ai/SkillUsageValidator.js](file://js/ai/SkillUsageValidator.js)
- [js/ai/IdentityInference.js](file://js/ai/IdentityInference.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)
- [js/core/Game.js](file://js/core/Game.js)
- [js/core/GameState.js](file://js/core/GameState.js)
- [js/core/Player.js](file://js/core/Player.js)

## 性能考量
- 候选裁剪：在生成阶段尽早剔除非法动作，降低后续评估成本。
- 并行评估：对独立候选进行并发评分，缩短决策延迟。
- 增量评分：复用上一轮的部分中间结果，避免重复计算。
- 缓存策略：对稳定局面特征（如对手手牌上限、装备）建立短期缓存。
- 复杂度控制：限制最大候选数与评估维度，保证实时性。

[本节为通用指导，无需源码引用]

## 故障排查指南
- 常见问题
  - 候选为空：检查合法性校验是否过于严格或状态不一致。
  - 评分异常：核对权重维度与系数，确认输入特征未越界。
  - 技能无法释放：查看技能前置条件与目标约束是否满足。
  - 决策不稳定：调整随机扰动强度或引入更多确定性因子。
- 调试步骤
  - 使用AIDecisionTester逐步运行，打印候选与评分明细。
  - 打开DebugPanel，观察关键指标（胜率估计、风险值、资源指数）。
  - 导出日志，离线分析决策路径与错误根因。
- 建议日志字段
  - 事件类型、阶段、候选列表、各维度得分、最终选择、执行结果。

**章节来源**
- [js/test/AIDecisionTester.js](file://js/test/AIDecisionTester.js)
- [js/test/DebugPanel.js](file://js/test/DebugPanel.js)

## 结论
本AI决策数据流采用“统一入口+编排引擎+可插拔评分”的分层架构，兼顾可扩展性与可解释性。服务端侧重高效与一致性，客户端侧重灵活与可视化。通过合法性校验、身份推断与决策树等模块，系统能在复杂局面下做出稳健且透明的决策。配合调试工具与日志体系，可有效支撑策略迭代与问题定位。

[本节为总结，无需源码引用]

## 附录

### 权重计算算法与策略选择机制
- 权重计算
  - 多因子加权求和，支持动态系数与归一化。
  - 输出包含分项贡献，便于解释与调优。
- 策略选择
  - 默认最高分优先；平局时使用风险/确定性偏好打破。
  - 可注入探索项（ε-greedy）以实现学习与试错。

**章节来源**
- [server/src/services/ActionWeightCalculator.js](file://server/src/services/ActionWeightCalculator.js)
- [server/src/services/ActionDecisionEngine.js](file://server/src/services/ActionDecisionEngine.js)

### 技能使用判断逻辑
- 前置条件：冷却、资源、阶段、目标有效性。
- 目标选择：按威胁/距离/身份权重排序。
- 连锁评估：预估后续触发与反制风险。

**章节来源**
- [js/ai/AISkillDecisionMaker.js](file://js/ai/AISkillDecisionMaker.js)
- [js/ai/SkillAIAdapter.js](file://js/ai/SkillAIAdapter.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/managers/SkillManager.js](file://js/managers/SkillManager.js)

### AI学习机制、难度调节与决策透明度
- 学习机制
  - 经验回放：记录关键局面与结果，用于离线训练或在线微调。
  - 在线更新：根据胜负反馈调整权重系数或策略偏好。
- 难度调节
  - 通过增强器注入随机扰动、限制候选规模、降低前瞻深度。
- 决策透明度
  - 输出评分解释与决策树路径，便于审计与教学。

**章节来源**
- [js/ai/AIDecisionEnhancer.js](file://js/ai/AIDecisionEnhancer.js)
- [js/ai/SkillDecisionTree.js](file://js/ai/SkillDecisionTree.js)
- [js/test/AIDecisionTester.js](file://js/test/AIDecisionTester.js)
- [js/test/DebugPanel.js](file://js/test/DebugPanel.js)

### 行为分析与调试工具使用方法
- 启动测试：运行AIDecisionTester，指定场景与参数。
- 观察面板：在DebugPanel中切换视图（候选、评分、树路径）。
- 导出报告：保存JSON/CSV日志，进行离线统计与可视化。
- 回归验证：固定种子与输入，对比不同版本的行为差异。

**章节来源**
- [js/test/AIDecisionTester.js](file://js/test/AIDecisionTester.js)
- [js/test/DebugPanel.js](file://js/test/DebugPanel.js)