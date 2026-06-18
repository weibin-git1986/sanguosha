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
