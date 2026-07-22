# UI组件系统

<cite>
**本文引用的文件**   
- [js/ui/ActionButtonManager.js](file://js/ui/ActionButtonManager.js)
- [js/ui/CardRenderer.js](file://js/ui/CardRenderer.js)
- [js/ui/TargetSelector.js](file://js/ui/TargetSelector.js)
- [js/ui/HeroSelectManager.js](file://js/ui/HeroSelectManager.js)
- [js/ui/OperationContextBar.js](file://js/ui/OperationContextBar.js)
- [js/ui/HandAreaModeManager.js](file://js/ui/HandAreaModeManager.js)
- [js/core/GameUI.js](file://js/core/GameUI.js)
- [css/main.css](file://css/main.css)
- [css/cards.css](file://css/cards.css)
- [css/dialogs.css](file://css/dialogs.css)
- [css/skill-animations.css](file://css/skill-animations.css)
- [js/config/UIStyleConfig.js](file://js/config/UIStyleConfig.js)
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
本文件面向UI组件系统的开发者与集成者，系统化梳理按钮管理器、卡牌渲染器、目标选择器、武将选择管理器与操作上下文栏等核心UI组件的视觉外观、行为与交互模式。文档覆盖每个组件的属性、事件、方法与自定义选项，阐述生命周期管理、状态处理与事件传播机制，并提供使用模式与最佳实践示例路径。同时记录组件间通信与数据绑定方式，给出常见集成问题与性能优化策略。

## 项目结构
UI相关代码主要位于客户端js/ui目录，样式集中在css目录，配置集中于js/config。GameUI作为全局UI入口协调各子组件。

```mermaid
graph TB
GameUI["GameUI<br/>全局UI入口"] --> BtnMgr["按钮管理器<br/>ActionButtonManager"]
GameUI --> CardRend["卡牌渲染器<br/>CardRenderer"]
GameUI --> TargetSel["目标选择器<br/>TargetSelector"]
GameUI --> HeroSel["武将选择管理器<br/>HeroSelectManager"]
GameUI --> OpCtx["操作上下文栏<br/>OperationContextBar"]
GameUI --> HandMode["手牌区域模式管理器<br/>HandAreaModeManager"]
BtnMgr --- CSSMain["主样式<br/>main.css"]
CardRend --- CSSCards["卡牌样式<br/>cards.css"]
TargetSel --- CSSDialogs["对话框样式<br/>dialogs.css"]
HeroSel --- CSSSkillAnim["技能动画样式<br/>skill-animations.css"]
OpCtx --- CSSMain
HandMode --- CSSMain
```

图表来源
- [js/core/GameUI.js](file://js/core/GameUI.js)
- [js/ui/ActionButtonManager.js](file://js/ui/ActionButtonManager.js)
- [js/ui/CardRenderer.js](file://js/ui/CardRenderer.js)
- [js/ui/TargetSelector.js](file://js/ui/TargetSelector.js)
- [js/ui/HeroSelectManager.js](file://js/ui/HeroSelectManager.js)
- [js/ui/OperationContextBar.js](file://js/ui/OperationContextBar.js)
- [js/ui/HandAreaModeManager.js](file://js/ui/HandAreaModeManager.js)
- [css/main.css](file://css/main.css)
- [css/cards.css](file://css/cards.css)
- [css/dialogs.css](file://css/dialogs.css)
- [css/skill-animations.css](file://css/skill-animations.css)

章节来源
- [js/core/GameUI.js](file://js/core/GameUI.js)
- [css/main.css](file://css/main.css)
- [css/cards.css](file://css/cards.css)
- [css/dialogs.css](file://css/dialogs.css)
- [css/skill-animations.css](file://css/skill-animations.css)

## 核心组件
本节概述五大核心UI组件的职责边界与协作关系：
- 按钮管理器：集中管理可点击的操作按钮（如出牌、确认、取消），负责按钮状态、禁用/启用、提示与回调派发。
- 卡牌渲染器：将抽象卡牌数据转换为DOM节点，支持选中、悬停、拖拽、翻转、高亮等视觉反馈。
- 目标选择器：在需要指定目标的阶段提供可视化目标列表与选择交互，支持多选/单选、过滤与校验。
- 武将选择管理器：在选将阶段展示可用武将并处理选择结果，联动全局状态与后续流程。
- 操作上下文栏：根据当前游戏阶段动态显示当前可用的操作项与提示信息，驱动用户下一步动作。

章节来源
- [js/ui/ActionButtonManager.js](file://js/ui/ActionButtonManager.js)
- [js/ui/CardRenderer.js](file://js/ui/CardRenderer.js)
- [js/ui/TargetSelector.js](file://js/ui/TargetSelector.js)
- [js/ui/HeroSelectManager.js](file://js/ui/HeroSelectManager.js)
- [js/ui/OperationContextBar.js](file://js/ui/OperationContextBar.js)

## 架构总览
UI层以事件为中心进行解耦：GameUI作为编排者，订阅业务事件并调度相应UI组件；各组件通过事件总线或回调接口向上汇报用户意图。

```mermaid
sequenceDiagram
participant Player as "玩家"
participant GameUI as "GameUI"
participant BtnMgr as "按钮管理器"
participant CardRend as "卡牌渲染器"
participant TargetSel as "目标选择器"
participant OpCtx as "操作上下文栏"
Player->>BtnMgr : 点击“出牌”
BtnMgr-->>GameUI : 触发“请求出牌”事件
GameUI->>CardRend : 渲染手牌并允许选择
CardRend-->>GameUI : 返回已选卡牌集合
GameUI->>TargetSel : 打开目标选择面板
TargetSel-->>GameUI : 返回目标列表
GameUI->>OpCtx : 更新为“确认使用”状态
Player->>OpCtx : 点击“确认”
OpCtx-->>GameUI : 提交最终操作
```

图表来源
- [js/core/GameUI.js](file://js/core/GameUI.js)
- [js/ui/ActionButtonManager.js](file://js/ui/ActionButtonManager.js)
- [js/ui/CardRenderer.js](file://js/ui/CardRenderer.js)
- [js/ui/TargetSelector.js](file://js/ui/TargetSelector.js)
- [js/ui/OperationContextBar.js](file://js/ui/OperationContextBar.js)

## 详细组件分析

### 按钮管理器（ActionButtonManager）
职责
- 维护一组操作按钮的生命周期（创建、更新、销毁）。
- 统一处理按钮的启用/禁用、可见性、文本与图标更新。
- 将用户点击映射到具体业务回调，避免硬编码分支。

关键属性
- 按钮定义表：包含按钮标识、显示文案、是否可用、点击回调等元信息。
- 容器引用：指向承载按钮的DOM容器。
- 主题与样式开关：控制按钮尺寸、颜色、动效等。

常用方法
- 初始化：注册按钮定义并生成DOM。
- 更新状态：按当前游戏状态批量刷新按钮可用性。
- 绑定回调：将事件与业务逻辑解耦绑定。
- 销毁：移除事件监听与DOM节点。

事件
- 按钮点击：携带按钮标识与附加参数。
- 状态变更：当按钮可用性变化时广播，供其他组件同步。

交互模式
- 鼠标悬停显示提示；长按或双击可按需扩展。
- 键盘可达性：Tab聚焦、Enter/Space激活。

视觉外观
- 基于主样式与主题配置，支持不同阶段的高亮与禁用态。

生命周期
- 随阶段进入创建，阶段切换时增量更新，阶段结束或页面卸载时销毁。

最佳实践
- 将按钮定义与业务逻辑分离，便于测试与替换。
- 使用批量更新减少重排重绘。

章节来源
- [js/ui/ActionButtonManager.js](file://js/ui/ActionButtonManager.js)
- [css/main.css](file://css/main.css)
- [js/config/UIStyleConfig.js](file://js/config/UIStyleConfig.js)

### 卡牌渲染器（CardRenderer）
职责
- 将卡牌数据模型渲染为可视卡片，支持手牌区、弃牌堆、装备区等多场景。
- 管理卡片的选中、悬停、拖拽、翻转、高亮等交互状态。
- 与目标选择器联动，限制可选范围与数量。

关键属性
- 渲染容器：挂载点元素。
- 布局参数：间距、缩放、重叠规则。
- 交互开关：是否允许拖拽、多选、预览详情。

常用方法
- 渲染批次：传入卡牌数组一次性渲染。
- 更新单卡：局部刷新某张卡牌的状态。
- 获取选中：返回当前被选中的卡牌集合。
- 清空与销毁：释放资源与事件。

事件
- 选中变更：新增/取消选中时触发。
- 拖拽开始/结束：用于跨区域移动或组合出牌。
- 点击确认：在特定模式下直接提交选择。

交互模式
- 单击选中/取消；Shift多选；拖拽至目标区域自动校验合法性。
- 右键或长按弹出快捷菜单（如查看描述、排序）。

视觉外观
- 正面/背面贴图、花色边框、稀有度标记、选中描边与阴影。

生命周期
- 随手牌区出现而渲染，随回合结束或视图切换清理。

最佳实践
- 使用虚拟滚动或分片渲染应对大量手牌。
- 将图片加载与懒加载结合，避免首屏阻塞。

章节来源
- [js/ui/CardRenderer.js](file://js/ui/CardRenderer.js)
- [css/cards.css](file://css/cards.css)

### 目标选择器（TargetSelector）
职责
- 在需要指定目标的阶段提供可视化目标列表与选择交互。
- 支持单选/多选、条件过滤、数量上限与合法性校验。
- 与卡牌渲染器、操作上下文栏协同完成完整操作流程。

关键属性
- 目标源：从场上实体中筛选候选目标。
- 选择模式：单选/多选、最小/最大数量。
- 过滤规则：身份、距离、状态等约束。

常用方法
- 打开：传入目标源与选择模式并渲染面板。
- 关闭：隐藏面板并清理临时状态。
- 提交：返回最终选择结果。
- 重置：清空选择并恢复默认。

事件
- 选择变更：实时反馈当前选择集。
- 校验失败：当选择不满足规则时提示原因。
- 确认提交：用户确认后回传结果。

交互模式
- 点击目标高亮；再次点击取消；支持全选/反选快捷键。
- 悬浮显示目标简要信息与不可选原因。

视觉外观
- 半透明遮罩、卡片式目标格、选中态强调色、错误态抖动提示。

生命周期
- 按需弹窗显示，完成后立即销毁或复用。

最佳实践
- 对大规模目标列表采用分页或搜索过滤。
- 将校验逻辑前置，减少无效提交。

章节来源
- [js/ui/TargetSelector.js](file://js/ui/TargetSelector.js)
- [css/dialogs.css](file://css/dialogs.css)

### 武将选择管理器（HeroSelectManager）
职责
- 在选将阶段展示可用武将，处理选择与确认流程。
- 与全局状态同步，确保选择的唯一性与合法性。
- 向GameUI上报最终选择，驱动后续匹配与开局准备。

关键属性
- 武将池：来自配置的可用武将清单。
- 选择策略：随机、自由、队伍分配等。
- 界面容器：渲染武将头像与信息的区域。

常用方法
- 初始化：加载武将数据与界面模板。
- 渲染列表：分批渲染武将卡片。
- 选择与确认：处理用户选择并提交结果。
- 销毁：清理事件与缓存。

事件
- 选择变更：当前选中武将更新。
- 确认提交：最终选择结果上报。
- 错误提示：如重复选择或不符合规则时的反馈。

交互模式
- 点击选中、再次点击取消；支持搜索与排序。
- 移动端适配触摸手势与滑动浏览。

视觉外观
- 头像网格、选中框、阵营标签、冷却/锁定状态。

生命周期
- 仅在选将阶段存在，结束后彻底销毁以避免内存泄漏。

最佳实践
- 预加载武将资源，避免选择时卡顿。
- 将选择结果序列化以便网络同步。

章节来源
- [js/ui/HeroSelectManager.js](file://js/ui/HeroSelectManager.js)

### 操作上下文栏（OperationContextBar）
职责
- 根据当前阶段动态显示可用操作项与提示语。
- 聚合多个操作的入口，简化用户决策路径。
- 与按钮管理器、目标选择器、卡牌渲染器联动，形成闭环。

关键属性
- 上下文模板：不同阶段的按钮组与说明文案。
- 状态映射：将内部状态映射为界面可见项。
- 自动超时：长时间无操作时的降级策略。

常用方法
- 设置上下文：传入阶段与操作定义。
- 刷新：根据状态增量更新按钮与提示。
- 销毁：移除监听与定时器。

事件
- 操作触发：用户点击后上报操作类型与参数。
- 状态变更：上下文切换时通知其他组件。

交互模式
- 主操作突出显示，次要操作弱化；支持键盘快速选择。
- 倒计时进度条与暂停/继续。

视觉外观
- 顶部或底部固定栏，背景半透明，重要操作高亮。

生命周期
- 随阶段进入创建，阶段切换时重建或复用。

最佳实践
- 将文案与逻辑分离，便于本地化与A/B测试。
- 对耗时操作提供明确反馈与取消入口。

章节来源
- [js/ui/OperationContextBar.js](file://js/ui/OperationContextBar.js)
- [css/main.css](file://css/main.css)

### 手牌区域模式管理器（HandAreaModeManager）
职责
- 管理手牌区的多种模式（如普通、出牌、弃牌、排序、预览）。
- 在不同模式下调整卡牌渲染器的行为与交互。
- 与按钮管理器联动，动态切换可用操作。

关键属性
- 当前模式：枚举值表示当前手牌区模式。
- 模式定义：每种模式的交互规则与UI表现。
- 历史栈：支持撤销/恢复最近一次模式切换。

常用方法
- 切换到指定模式：校验合法性并应用。
- 获取当前模式：供其他组件查询。
- 重置：回到默认模式。

事件
- 模式切换：通知渲染器与按钮管理器更新。
- 非法切换：阻止并提示原因。

交互模式
- 通过按钮或快捷键切换模式；支持手势（双指缩放、长按）。

视觉外观
- 模式切换过渡动画、模式标签与提示。

生命周期
- 随手牌区生命周期存在，页面卸载时销毁。

最佳实践
- 模式切换尽量幂等，避免重复渲染。
- 对复杂模式提供引导与帮助。

章节来源
- [js/ui/HandAreaModeManager.js](file://js/ui/HandAreaModeManager.js)
- [css/skill-animations.css](file://css/skill-animations.css)

## 依赖分析
UI组件之间的耦合通过事件与回调降低，整体呈现松耦合、高内聚的特征。

```mermaid
classDiagram
class GameUI {
+初始化()
+分发事件()
+协调组件()
}
class ActionButtonManager {
+注册按钮()
+更新状态()
+绑定回调()
}
class CardRenderer {
+渲染批次()
+更新单卡()
+获取选中()
}
class TargetSelector {
+打开()
+关闭()
+提交()
}
class HeroSelectManager {
+初始化()
+渲染列表()
+选择与确认()
}
class OperationContextBar {
+设置上下文()
+刷新()
+销毁()
}
class HandAreaModeManager {
+切换到模式()
+获取当前模式()
+重置()
}
GameUI --> ActionButtonManager : "管理"
GameUI --> CardRenderer : "管理"
GameUI --> TargetSelector : "管理"
GameUI --> HeroSelectManager : "管理"
GameUI --> OperationContextBar : "管理"
GameUI --> HandAreaModeManager : "管理"
CardRenderer --> TargetSelector : "联动选择"
OperationContextBar --> ActionButtonManager : "聚合入口"
HandAreaModeManager --> CardRenderer : "影响渲染行为"
```

图表来源
- [js/core/GameUI.js](file://js/core/GameUI.js)
- [js/ui/ActionButtonManager.js](file://js/ui/ActionButtonManager.js)
- [js/ui/CardRenderer.js](file://js/ui/CardRenderer.js)
- [js/ui/TargetSelector.js](file://js/ui/TargetSelector.js)
- [js/ui/HeroSelectManager.js](file://js/ui/HeroSelectManager.js)
- [js/ui/OperationContextBar.js](file://js/ui/OperationContextBar.js)
- [js/ui/HandAreaModeManager.js](file://js/ui/HandAreaModeManager.js)

章节来源
- [js/core/GameUI.js](file://js/core/GameUI.js)

## 性能考虑
- 渲染批量化：合并多次DOM更新，减少重排重绘。
- 资源懒加载：图片与音效按需加载，首屏优先。
- 事件节流：高频交互（如拖拽、滚动）使用节流/防抖。
- 虚拟列表：对手牌或目标列表采用虚拟滚动。
- 样式隔离：使用CSS变量与主题配置，避免频繁计算样式。
- 组件复用：弹窗与面板尽量复用实例，避免频繁创建销毁。
- 动画优化：使用transform与opacity提升合成层性能。

[本节为通用指导，不直接分析具体文件]

## 故障排查指南
常见问题与定位建议
- 按钮无响应：检查按钮定义是否正确注册、状态是否被禁用、事件绑定是否生效。
- 卡牌未选中：确认渲染器是否处于允许选中的模式，事件冒泡是否被拦截。
- 目标不可选：核对过滤规则与数量限制，查看校验失败事件的原因。
- 选将冲突：检查选择策略与唯一性约束，确认是否有重复选择。
- 上下文栏不更新：验证状态映射是否正确，是否存在异步更新未触发刷新。

定位步骤
- 在对应组件的事件回调处添加日志，观察事件流。
- 使用浏览器开发者工具检查DOM结构与样式类名。
- 复现最小用例，逐步缩小范围。

章节来源
- [js/ui/ActionButtonManager.js](file://js/ui/ActionButtonManager.js)
- [js/ui/CardRenderer.js](file://js/ui/CardRenderer.js)
- [js/ui/TargetSelector.js](file://js/ui/TargetSelector.js)
- [js/ui/HeroSelectManager.js](file://js/ui/HeroSelectManager.js)
- [js/ui/OperationContextBar.js](file://js/ui/OperationContextBar.js)

## 结论
本UI组件系统以事件驱动为核心，通过清晰的职责划分与松耦合设计，实现了良好的可扩展性与可维护性。按钮管理器、卡牌渲染器、目标选择器、武将选择管理器与操作上下文栏各司其职，配合手牌区域模式管理器共同构建完整的交互闭环。遵循本文档的最佳实践与性能建议，可有效提升用户体验与系统稳定性。

[本节为总结，不直接分析具体文件]

## 附录
- 使用模式示例路径（参考实现位置）
  - 按钮管理器初始化与绑定回调：[js/ui/ActionButtonManager.js](file://js/ui/ActionButtonManager.js)
  - 卡牌渲染器渲染批次与获取选中：[js/ui/CardRenderer.js](file://js/ui/CardRenderer.js)
  - 目标选择器打开与提交：[js/ui/TargetSelector.js](file://js/ui/TargetSelector.js)
  - 武将选择管理器初始化与确认：[js/ui/HeroSelectManager.js](file://js/ui/HeroSelectManager.js)
  - 操作上下文栏设置上下文与刷新：[js/ui/OperationContextBar.js](file://js/ui/OperationContextBar.js)
  - 手牌区域模式切换与联动：[js/ui/HandAreaModeManager.js](file://js/ui/HandAreaModeManager.js)
  - 全局UI协调与事件分发：[js/core/GameUI.js](file://js/core/GameUI.js)
- 样式与主题
  - 主样式与布局：[css/main.css](file://css/main.css)
  - 卡牌样式与特效：[css/cards.css](file://css/cards.css)
  - 对话框与遮罩：[css/dialogs.css](file://css/dialogs.css)
  - 技能动画与过渡：[css/skill-animations.css](file://css/skill-animations.css)
  - UI风格配置：[js/config/UIStyleConfig.js](file://js/config/UIStyleConfig.js)