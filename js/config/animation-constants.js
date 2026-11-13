// 动画共享常量（2026-06-07 阶段 9 抽离）
// 单一真相源：避免 ANIMATION_CONFIG / SKILL_ID_TO_NAME 类硬编码散落多文件
// 命名规范：动作用途_细节_单位（ACTIVE_SKILL_DURATION / JUDGE_FLIP_DELAY 等）

const ANIMATION_CONFIG = {
    // ============ 技能动画 ============
    // 主动技能默认持续时间（与 .skill-active-animation 动画一致）
    ACTIVE_SKILL_DURATION: 2000,
    // 被动技能默认持续时间
    PASSIVE_SKILL_DURATION: 1500,
    // 锁定技能默认持续时间
    LOCKED_SKILL_DURATION: 1500,

    // ============ 判定动画 ============
    // 翻牌延迟（玩家看到判定牌背面 → 翻面）
    JUDGE_FLIP_DELAY: 500,
    // 显示判定结果延迟（翻牌 → 显示花色点数/结果）
    JUDGE_RESULT_DELAY: 1500,
    // 判定动画清理延迟（关闭容器）
    JUDGE_CLEANUP_DELAY: 2500,
    // 闪电判定专用：闪烁动画持续
    JUDGE_WARNING_DURATION: 500,

    // ============ 拼点动画 ============
    // 拼点双方卡牌翻面延迟
    PINDIAN_FLIP_DELAY: 800,
    // 拼点整体持续（容器淡出）
    PINDIAN_TOTAL_DURATION: 2500,
    // 拼点胜负结果展示
    PINDIAN_RESULT_DURATION: 1500,

    // ============ 卡牌飞行 / 淡出 ============
    // 卡牌飞行起 → 终的 setTimeout 延迟
    CARD_FLY_LAUNCH_DELAY: 100,
    // 飞牌淡出（transform + opacity transition）
    CARD_FADE_OUT_DURATION: 600,

    // ============ 亮将 / 分队 ============
    // 亮将面板展示时长
    REVEAL_HERO_DURATION: 2500,
    // 亮将各阶段内部延迟
    REVEAL_GLOW_DELAY: 300,
    REVEAL_FLASH_DELAY: 800,
    // 亮将淡出
    REVEAL_FADE_OUT: 600,

    // ============ AI 动作延时 ============
    // AI 每个动作之间的间隔延时（ms），让玩家看清每个动作
    // 约 21 处引用 game.animationManager.aiActionDelay，修改此处即全局生效
    AI_ACTION_DELAY: 1200,

    // ============ 通用 UI ============
    // 提示/阶段显示停留时长
    TIP_DURATION: 2000,
    // 提示淡出 transition 时长
    TIP_FADE_OUT: 500,
    // 游戏结束动画展示时长（文字缩放+副标题+停留），结束后显示结算页面
    GAME_END_ANIMATION_DURATION: 2500,
    // 游戏结束动画队列等待超时（ms）
    // 用途：Bug5 修复——game_end 事件到达时，客户端可能仍有未完成的动画队列（伤害/回血/卡牌飞行）。
    //       进入结算画面前等待动画清空，但设置超时兜底防止动画卡死导致永远进不去结算。
    //       8s 上限覆盖：最坏情况 = 多个连续动画（伤害1s + 回血1s + 卡牌飞行1.7s + 阶段切换1.2s + 缓冲）≈ 5s，留余量到 8s
    GAME_END_ANIMATION_WAIT_TIMEOUT: 8000,
    // 动画去重窗口（同一玩家同技能短时间内不重复）
    // 设为 1500ms 覆盖本地乐观触发→服务端回声的网络延迟 + queueAction 串行化处理时间
    // 同时不超过 aiActionDelay(1200ms)+动画时长，避免误过滤合法的连续技能触发
    DEDUP_WINDOW: 1500,
    // 摸牌后延迟（让玩家看清）
    DELAY_AFTER_DRAW: 1500,
    // 行动后延迟
    DELAY_AFTER_ACTION: 500,

    // ============ CSS 过渡字符串（与 css/cards.css 同步）============
    // .flying-card 默认 transition
    TRANSITION_FLY_CARD: 'all 0.8s cubic-bezier(0.4, 0, 0.2, 1)',
    // 亮将过渡（透明度 + 滤镜）
    TRANSITION_REVEAL: 'opacity 0.8s ease-out, filter 0.8s ease-out',
    // 淡出 transform + opacity
    TRANSITION_FADE: 'transform 0.6s ease, opacity 0.6s ease',

    // ============ 摸牌 / 回牌堆 / 弃牌（来自 GameUI.js，阶段 10 抽离）============
    // 摸牌飞行：每张牌 stagger 间隔
    DRAW_CARD_STAGGER: 150,
    // 摸牌单张飞行后淡出
    DRAW_CARD_FLY_DURATION: 700,
    // 摸牌飞行 transition
    DRAW_CARD_TRANSITION: 'all 0.6s ease-in-out',
    // 回牌堆飞行 transition
    CARD_TO_DECK_TRANSITION: 'all 0.5s ease-in-out',
    // 回牌堆淡出
    CARD_TO_DECK_FADE_OUT: 600,

    // ============ 弃牌动画（来自 GameUI.js animateDiscardCard）============
    DISCARD_TRANSITION_PREFIX: 'all',
    DISCARD_FADE_OUT_BUFFER: 100,

    // ============ 卡牌转移（来自 GameUI.js animateCardTransfer/TransferFaceDown）============
    TRANSFER_HIGHLIGHT_DELAY: 800,
    TRANSFER_FADE_OUT: 500,

    // ============ 伤害 / 治疗 浮动（来自 GameUI.js showDamage/showHeal）============
    DAMAGE_SHAKE_DURATION: 500,
    FLOAT_REMOVE_DELAY: 1000,

    // ============ 取消按钮 / 卡片展示 / 日志弹窗（来自 GameUI.js，阶段 11 抽离）============
    // 取消按钮距离视口底部距离
    CANCEL_BUTTON_BOTTOM: 150,
    // 卡片展示区关闭淡出延迟（与 CSS transition 同步）
    CARD_DISPLAY_CLOSE_DELAY: 300,

    // ============ 联机 UI 动画（来自 OnlineUIManager.js，阶段 12 抽离）============
    // 阶段切换弹窗：完整展示时长（scale 0.5→1→1.2 + opacity 0→1→0）
    PHASE_TRANSITION_DURATION: 1200,
    // 阶段切换淡出 300ms
    PHASE_TRANSITION_FADE_OUT: 300,
    // 伤害浮动弹窗完整时长（damageFloat 1.2s 动画 + 移除）
    DAMAGE_POPUP_DURATION: 1200,
    // 治疗浮动弹窗完整时长
    HEAL_POPUP_DURATION: 1200,
    // 拼点开场横幅展示时长
    PINDIAN_START_DURATION: 1500,
    // 拼点开场横幅动画时长
    PINDIAN_START_FLIP_DELAY: 800
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ANIMATION_CONFIG };
}
