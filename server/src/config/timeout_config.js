// 超时配置文件 - 统一管理所有玩家响应和游戏相关的超时时间
// 服务端版本

// 响应超时时间（毫秒）
export const RESPONSE_TIMEOUTS = {
    // 基础响应超时（大多数技能、卡牌选择等）
    DEFAULT: 30000,
    
    // 出牌阶段：真人思考出牌，给予更长时限（每次出牌/技能后会重置）
    PLAY_PHASE: 60000,
    
    // 无懈可击响应
    WUXIE: 16000,
    
    // 朱雀羽扇转换、雌雄双股剑、放逐、英姿、裸衣等中等复杂度
    MEDIUM: 20000,
    
    // 观星排列、弃牌阶段等需要较多思考
    LONG: 60000,
    
    // 武将选择超时
    HERO_SELECT: 30000,
    
    // 目标选择超时
    TARGET_SELECT: 30000,
    
    // 技能选择超时
    SKILL_SELECT: 30000
};

// UI倒计时显示（秒）
export const COUNTDOWN_TIMES = {
    DEFAULT: 30,
    // 出牌阶段倒计时（秒），与 RESPONSE_TIMEOUTS.PLAY_PHASE 保持一致
    PLAY_PHASE: 60,
    WUXIE: 16,
    MEDIUM: 20,
    LONG: 60,
    HERO_SELECT: 30,
    TARGET_SELECT: 30,
    SKILL_SELECT: 30
};

// 客户端完成前序动画并挂载交互 UI 的 Ready 看门狗（毫秒）
// 独立于正常操作倒计时，避免动画时间消耗玩家的响应时间。
// 手机端动画队列较慢：AOE 多目标结算时，响应询问前面还压着其他玩家的
// 响应/伤害动画，15s 内弹窗可能来不及挂载就被超时代答（表现为
// "没让我响应直接受伤"），放宽到 30s
export const INTERACTION_READY_TIMEOUT_MS = 30000;

// 出牌阶段开始后的客户端动画宽限（毫秒）
// 客户端收到 play_phase 后还要播放判定/摸牌收尾、阶段过渡等动画，
// 这段时间不应计入玩家出牌时间；宽限结束后服务端才开始计时并下发倒计时。
export const PLAY_PHASE_READY_GRACE_MS = 3000;

// 游戏流程相关超时
export const GAME_FLOW_TIMEOUTS = {
    // 弃牌阶段超时
    DISCARD: 60000
};

// 游戏流程展示延时（ms）
// 用于让客户端有足够时间展示动画，fastMode 下全部短路为 0
export const GAME_FLOW_DELAYS = {
    // AOE 技能/锦囊每个目标结算后的展示延时
    // 乱武/焚城/南蛮/万箭/桃园 等 AOE 场景，每个目标结算后停留
    AOE_TARGET: 1000
};

export const TIMEOUT_CONFIG = {
    RESPONSE_TIMEOUTS,
    COUNTDOWN_TIMES,
    GAME_FLOW_TIMEOUTS,
    GAME_FLOW_DELAYS,
    INTERACTION_READY_TIMEOUT_MS,
    PLAY_PHASE_READY_GRACE_MS,
    
    // 便捷获取方法
    getResponseTimeout(type = 'DEFAULT') {
        return RESPONSE_TIMEOUTS[type] || RESPONSE_TIMEOUTS.DEFAULT;
    },
    
    getCountdownTime(type = 'DEFAULT') {
        return COUNTDOWN_TIMES[type] || COUNTDOWN_TIMES.DEFAULT;
    }
};
