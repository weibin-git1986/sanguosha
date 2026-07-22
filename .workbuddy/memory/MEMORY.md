# 项目长期记忆 - 三国杀网页版

## 技术栈
- 前端：原生JavaScript + 8个CSS文件（无框架）
- 后端：Node.js + Express + Socket.IO
- CSS架构：main.css → cards.css → players.css → dialogs.css → animations.css → skill-animations.css → responsive.css → game-ui-beautify.css → sanguosha-theme.css（按加载顺序）

## UI优化完成状态 (2026-05-12)
- 已创建sanguosha-theme.css作为三国杀OL视觉增强层
- 已清理main.css与game-ui-beautify.css的CSS优先级冲突
- 已将JS内联样式迁移到CSS类（CardRenderer, HeroSelectManager, Game.js部分）
- 响应式：移动端使用compact面板替代display:none

## CSS变量体系
- 基准变量在main.css :root中定义
- 响应式覆盖在responsive.css的@media块中
- 设计系统变量（--color-*, --font-*, --shadow-*, --border-*等）在main.css中

## 注意事项
- Game.js超过12000行，renderPlayerPanel方法在内联样式迁移时需要特别小心
- CSS文件加载顺序决定优先级：sanguosha-theme.css最后加载，优先级最高
- 卡牌花色颜色使用.red-suit/.black-suit类，不再用内联style
- **CSS url()路径解析规则**：CSS自定义属性中的url()在被var()消费时，路径相对于**消费该变量的CSS文件**解析，而非定义变量的inline style。因此heroes.js中的avatar路径必须用绝对路径（/images/heroes/xxx.jpg），否则从/css/sanguosha-theme.css消费时会解析为/css/images/heroes/xxx.jpg导致404
- **CSS动画命名**：main.css的`pulseScale`（缩放+透明度）与animations.css的`pulse`（box-shadow脉冲）是两个不同动画，不要混淆或合并
- **V4样式作用域**：V4身份设置页面的`.mode-name`/`.mode-desc`/`.role-badge`/`.role-dot`/`.victory-item`已限定作用域（`.mode-info .mode-name`, `.role-preview-panel .role-badge`等），避免覆盖旧版同名规则
- **硬编码颜色替换进度**：main.css和cards.css中的#ffd700/#d4af37/#8b4513已大部分替换为CSS变量，但渐变和rgba中的仍用硬编码（需逐个确认）

## 初始化防护机制 (2026-05-13)
- index.html有30+个inline onclick="game.xxx()"处理器，依赖window.game全局变量
- `<body>`开头有`<script>var game = null;</script>`安全防护，防止ReferenceError
- loading-overlay遮罩（id="loading-overlay"）阻止初始化完成前的用户操作
- main.js的initGame()完成后调用hideLoadingOverlay()淡出遮罩
- DOMContentLoaded回调包裹try-catch，确保initGame失败时也隐藏遮罩
- **联机模式事件架构**：OnlineGameProxy._setupCoreHandlers() 桥接 NetworkClient→proxy._eventHandlers（main.js UI指示器），GameNetworkAdapter.setupEventHandlers() 直接注册在 NetworkClient（数据同步+handleRemote+updateUI）。两者必须都注册，adapter负责核心同步，proxy负责UI层

## 联机模式死亡判定修复 (2026-05-14)
- **核心bug**：NetworkGameMixin.handleRemoteDamage() 在 currentHp<=0 时立即设置 isDead=true，但三国杀中 HP<=0 是濒死状态，需等求桃流程结束才能判定死亡
- **isDead设置规则**：客户端 isDead 只应由两个来源设置：(1) player_death 事件 (handleRemotePlayerDeath) (2) syncPlayersFromState 从服务端同步。handleRemoteDamage 不应设置 isDead
- **服务端防护**：useCard 和 activateSkill 已添加 player.isDead / currentPlayer.isDead 检查
- **客户端防护**：onPhaseChange 摸牌时检查 isDead，onResponseRequired play_phase 时检查 isDead 并自动 pass

## 联机模式认证机制 (2026-06-14)
- **认证流程**：auto-guest（自动注册guest_用户）→ JWT token 24h 过期 → localStorage 存储
- **UNAUTHENTICATED 恢复机制**：ClientEventRouter._onGameError 拦截 → _handleUnauthenticated 自动 reauth
- **reauth 事件**：服务端 index.js 新增 `reauth` socket 事件，允许在现有 socket 上刷新认证（不断开连接，避免 AI 接管）
- **操作重试**：NetworkClient._lastFailedAction 缓存最近一次需认证的操作，reauth 成功后自动重发
- **AUTH_REQUIRED_EVENTS**：use_card, use_skill, respond, discard, end_turn, select_option, select_target, reveal_hero + 6 个 debug_ 事件
- **防重入**：_reauthInProgress 标志防止并发 reauth

## Subagent 机制 (2026-06-17)
- 自定义 subagent 定义在 `.workbuddy/agents/<name>.md`，frontmatter 必含 name/description/model/tools/color
- `model: inherit` 继承父 agent 模型；改成具体模型 ID 即用该模型
- **注册时机**：新建/修改 agent 文件后，**当前会话无法直接通过 `Agent` 工具 `subagent_type` 调用**（报 `Task agent xxx is not available`），需新会话才会注册到 subagent_type 列表
- **变通验证**：把 agent 定义文件内容作为角色指令传给 `general-purpose` agent，可验证指令本身的可执行性
- 已创建 `code-reviewer` agent（只读工具 Read/Grep/Glob/Bash，专攻 AI 生成代码缺陷），验证通过

## 手牌选牌模式架构 (2026-07-16)
- **HandAreaModeManager** 是手牌区选牌模式的统一入口（NORMAL/RENDE/ZHIHENG/ZHANGBA/CUSTOM/DISCARD）
- `askForHandSelect()` 返回 Promise，内部调用 `enterMode` + `onComplete`/`onCancel` 回调
- 主动技选牌有两种调用方式：
  1. 通过 `askForHandSelect`（乱击、苦肉、青囊、反间、离间、国色、奇袭、弃牌阶段）- 返回 Promise，await 后执行技能逻辑
  2. 直接 `handAreaModeManager.enterMode` + `onComplete` 回调（仁德、制衡、丈八蛇矛）- 在回调内执行技能逻辑
- **关键接口约定**：`triggerComplete()`/`triggerCancel()` 内部会自动 `exitMode()` 并触发回调。调用方只需调用一个方法，**不要在 trigger 之前手动 exitMode**（否则 `_onComplete`/`_onCancel` 被清空，回调丢失，Promise 永远悬挂）
- **模式与回调参数约定**：CUSTOM 模式 + includeEquips 模式传 `items` 数组（`[{card, zone, slot?}]`），其他模式传 `cards` 数组（Card 对象直接）
- `clearSkillState()` 中调用 `exitMode()` 不触发回调（强制清理），如果此时 `askForHandSelect` 在等待，Promise 会悬挂（已知边缘问题，待处理）
- ActionButtonManager 通过 `setFlags` 同步 HandAreaModeManager 状态，避免直接耦合（`isInHandAreaMode`/`handAreaMeetsMin`/`handAreaHasSelection` 三个 flag）

## 转化牌技能主动发动架构 (2026-07-16)
- **转化牌技能**（武圣/龙胆/奇袭/连环）已改为"技能按钮主动发动"模式，不再是"点手牌被动触发"
- **元数据驱动**：`shared/skills.js` 中新增 `activatable`/`isConvert`/`convertTo`/`convertFilter`/`convertSourceLabel`/`convertRecastable` 字段
- **trigger 保持 'cardConvert' 不变**：保证被动响应路径（南蛮入侵时武圣红牌当杀）不受影响
- **公共辅助函数**：`js/utils/SkillConvertHelper.js` 提供 `getConvertibleCards`/`createEffectiveCard`/`getValidConvertTargets`/`getMaxTargetsFor`
- **转化过滤函数注册表**：`CONVERT_FILTER_FUNCTIONS` 集中管理（red/black/club/shan），新增转化牌技能只需添加过滤函数
- **统一入口**：`continueActivateSkill` 中 `if (skill.activatable && skill.isConvert) → activateConvertSkill`，避免 switch-case 硬编码
- **混合方案**：单机走 `processNormalCardSelect` 复用出牌流程；联机走 `broadcastAction({type:'useSkill'})` 服务端 `onActivateSkill` 执行
- **双端同步**：`js/config/heroes.js` 和 `server/src/config/heroes.js` 的技能对象构建都需要同步新字段
- **朱雀羽扇不改**：装备卡不是武将技能，保持"点杀时提示转火杀"的现有行为
- **连环重铸**：`convertRecastable: true` 标记，选牌后复用 `askForLianhuanChoice` 弹出使用/重铸选择

## 操作上下文持久提示条 (2026-07-17)
- **新增组件** `js/ui/OperationContextBar.js`：手牌框上方的持久提示条，替代原瞬时 showTip（2s 淡出）
- **统一入口** `Game.setOperationTip(text, {subtext,icon,tone})` / `updateOperationTip()` / `clearOperationTip()`
- **askForHandSelect 自动接管**：进入模式时自动显示提示，onComplete/onCancel 清理
- **副提示推导** `_buildHandSelectSubtext(min, max)` 统一生成"选 N 张牌"文案（避免各技能重复拼接）
- **联动** `body.has-operation-tip` class → CSS 选中后 `#action-buttons` 上移到提示条上方
- **CSS 优先级陷阱**：`mobile-beautify.css` 的 `@supports (env())` 内 `#action-buttons { !important }` 优先级极高，会覆盖后续 game-ui-beautify.css 的 `body.has-operation-tip` 规则；解决方案是在 mobile-beautify.css 的同一 `@supports` 块内**就近**补充 `body.has-operation-tip #action-buttons` 规则（specificity 111 > 100）
- **关键场景接入**：activateRende / activateZhiheng / activateConvertSkill / activateGuose / askForTargetSelect / endTurn 弃牌阶段 / askForDiscard
- **错误/拒绝提示保持 showTip（瞬时）**：避免与"流程进行中提示"语义混淆
- **tone**：`info`(金) / `warn`(红，弃牌阶段) / `skill`(翡翠绿，技能发动)
- **DOM 插入位置**：插入到 `document.body` 而非 `#game-container` 内（用 position:fixed 独立定位），避免被开始屏幕 display:none 影响测试
- **响应式断点**：4 个断点（1024/768/480/359/landscape-500/350）都补充 `#operation-context-bar` 与 `body.has-operation-tip #action-buttons` 规则

## 选牌方式统一规范 (2026-07-17)
- **统一入口**：选自己的手牌（+装备）一律走 `askForHandSelect`（手牌区选牌），不用 `askForCardSelect`（独立模态弹窗）
- **askForCardSelect 保留场景**：选别人的多区域牌（过河拆桥/顺手牵羊选 target 的手牌+装备+判定牌）、联机模式选别人的手牌牌背（反间 _handleFanjianCardResponse）
- **反间选牌规则**：选牌者是周瑜（player），不是 target。`player.isAI` 判断：AI 随机选，人类用 askForHandSelect
- **流离双路径**：`_handleLiuliCardResponse`（新版，liuli_card 响应）和 `_showLiuliCardSelect`（旧版，liuli 响应）都统一用 askForHandSelect
