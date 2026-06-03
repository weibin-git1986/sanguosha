// Trigger 统一配置 — 单一定义所有 trigger 类型语义
// 供客户端 AI、服务端技能系统、Hook 系统共同引用
(function() {

// ============================================================
// Trigger 类型 → 游戏阶段条件描述符
// 由 canTriggerSkill() 等函数使用，统一 trigger 语义
// ============================================================
const TRIGGER_PHASE_CONDITIONS = {
    // 阶段相关
    'phaseUse':     { type: 'phaseSubPhase', phase: 'turn', subPhase: 'play' },
    'drawPhase':    { type: 'phaseSubPhase', phase: 'turn', subPhase: 'draw' },
    'startPhase':   { type: 'phaseSubPhase', phase: 'turn', subPhase: 'start' },
    'endPhase':     { type: 'phaseSubPhase', phase: 'turn', subPhase: 'end' },

    // 事件触发类型相关
    'afterDamage':  { type: 'triggerType', triggerType: 'damage' },
    'beforeDamage': { type: 'triggerType', triggerType: 'damage' },
    'beforeJudge':  { type: 'triggerType', triggerType: 'judge' },
    'afterJudge':   { type: 'triggerType', triggerType: 'judge' },
    'cardTarget':   { type: 'triggerType', triggerType: 'target' },
    'cardEffect':   { type: 'triggerType', triggerType: 'effect' },
    'becomeTarget': { type: 'triggerType', triggerType: 'becomeTarget' },
    'needShan':     { type: 'triggerType', triggerType: 'needShan' },
    'useShan':      { type: 'triggerType', triggerType: 'useShan' },
    'useTrick':     { type: 'triggerType', triggerType: 'useTrick' },
    'loseLastHand': { type: 'triggerType', triggerType: 'loseLastHand' },
    'death':        { type: 'triggerType', triggerType: 'death' },
    'otherDeath':   { type: 'triggerType', triggerType: 'otherDeath' },
    'afterTarget':  { type: 'triggerType', triggerType: 'afterTarget' },
    'healBonus':    { type: 'triggerType', triggerType: 'heal' },
    'discardCard':  { type: 'triggerType', triggerType: 'discard' },
    'equipChange':  { type: 'triggerType', triggerType: 'equip' },
    'shaDodged':    { type: 'triggerType', triggerType: 'shaDodged' },
    'shaBeforeHit': { type: 'triggerType', triggerType: 'shaBeforeHit' },
    'shaTargeted':  { type: 'triggerType', triggerType: 'shaTargeted' },
    'flipOrChain':  { type: 'triggerType', triggerType: 'flipOrChain' },
    'onDemand':     { type: 'triggerType', triggerType: 'onDemand' },

    // 阶段全局
    'lord':         { type: 'phaseOnly', phase: 'turn' },
    'shaLimit':     { type: 'phaseOnly', phase: 'turn' },

    // 始终可用（被动技能/锁定技）
    'cardConvert':  { type: 'always' },
    'distanceBonus':{ type: 'always' },
    'distanceLimit':{ type: 'always' },
    'cardLost':     { type: 'always' },
    'needSha':      { type: 'always' },
    'needJiu':      { type: 'always' },
};

// ============================================================
// Trigger 别名映射 — 旧名 → 标准名
// 服务端 checkSkillTrigger 中的旧版命名
// ============================================================
const TRIGGER_ALIASES = {
    'phaseStart':         'startPhase',
    'turnEnd':            'endPhase',
    'damageBefore':       'beforeDamage',
    'judgeBefore':        'beforeJudge',
    'judgeAfter':         'afterJudge',
    'onUseTrick':         'useTrick',
    'targeted':           'becomeTarget',
    'cardUse':            null,      // 太模糊，需要上下文判断
    'responseRequired':   null,      // 非 trigger，是响应请求类型
    'discardPhase':       'endPhase', // 克己在弃牌阶段触发，使用 endPhase
    'discardAfter':       'discardCard',
    'distanceCalculation': 'distanceBonus',
    'shaTargeted':        'shaTargeted',
    'shaBeforeHit':       'shaBeforeHit',
};

// ============================================================
// 判断 trigger 是否匹配当前游戏阶段
// @param {string} trigger — trigger 类型名
// @param {object} phase  — { phase, subPhase, triggerType }
// @returns {boolean}
// ============================================================
function evaluateTriggerCondition(trigger, phase) {
    const condition = TRIGGER_PHASE_CONDITIONS[trigger];
    if (!condition) return false;

    switch (condition.type) {
        case 'always': return true;
        case 'phaseSubPhase':
            return phase.phase === condition.phase &&
                   phase.subPhase === condition.subPhase;
        case 'triggerType':
            return phase.triggerType === condition.triggerType;
        case 'phaseOnly':
            return phase.phase === condition.phase;
        default: return false;
    }
}

// ============================================================
// 标准化 trigger 名称（通过别名映射）
// @param {string} name
// @returns {string} 标准化后的名称，如果无映射则返回原名
// ============================================================
function normalizeTriggerName(name) {
    if (TRIGGER_ALIASES[name] !== undefined) {
        return TRIGGER_ALIASES[name] || name; // null 别名返回原名
    }
    // 如果已经是标准名，直接返回
    if (TRIGGER_PHASE_CONDITIONS[name]) return name;
    return name;
}

// ============================================================
// 判断给定名称是否为有效的 trigger 类型
// @param {string} name
// @returns {boolean}
// ============================================================
function isValidTrigger(name) {
    if (TRIGGER_PHASE_CONDITIONS[name]) return true;
    if (TRIGGER_ALIASES[name] && TRIGGER_PHASE_CONDITIONS[TRIGGER_ALIASES[name]]) return true;
    return false;
}

// 暴露到全局
window.TriggerConfig = {
    TRIGGER_PHASE_CONDITIONS,
    TRIGGER_ALIASES,
    evaluateTriggerCondition,
    normalizeTriggerName,
    isValidTrigger,
};

})();
