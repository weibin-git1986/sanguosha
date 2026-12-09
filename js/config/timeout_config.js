// 超时配置文件 - 统一管理所有玩家响应和游戏相关的超时时间

// 响应超时时间（毫秒）
const RESPONSE_TIMEOUTS = {
    // 基础响应超时（大多数技能、卡牌选择等）
    DEFAULT: 30000,
    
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
    SKILL_SELECT: 30000,
    
    // 出牌阶段（服务端下发倒计时值优先，此处仅作兜底默认值）
    PLAY_PHASE: 60000
};

// UI倒计时显示（秒）
const COUNTDOWN_TIMES = {
    DEFAULT: 30,
    WUXIE: 16,
    MEDIUM: 20,
    LONG: 60,
    HERO_SELECT: 30,
    TARGET_SELECT: 30,
    SKILL_SELECT: 30,
    PLAY_PHASE: 60
};

// 游戏流程相关超时
const GAME_FLOW_TIMEOUTS = {
    // 网络适配器超时
    NETWORK_ADAPTER: 30000
};

const TIMEOUT_CONFIG = {
    RESPONSE_TIMEOUTS,
    COUNTDOWN_TIMES,
    GAME_FLOW_TIMEOUTS,
    
    // 便捷获取方法
    getResponseTimeout(type = 'DEFAULT') {
        return RESPONSE_TIMEOUTS[type] || RESPONSE_TIMEOUTS.DEFAULT;
    },
    
    getCountdownTime(type = 'DEFAULT') {
        return COUNTDOWN_TIMES[type] || COUNTDOWN_TIMES.DEFAULT;
    }
};

// 浏览器环境暴露到全局
if (typeof window !== 'undefined') {
    window.TIMEOUT_CONFIG = TIMEOUT_CONFIG;
}

// Node.js/CommonJS 环境
if (typeof module !== 'undefined' && module.exports) {
    module.exports = TIMEOUT_CONFIG;
}
