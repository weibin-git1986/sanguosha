// 技能 ID → 显示名 共享映射（2026-06-07 阶段 9 抽离）
// 单一真相源优先 SKILL_DATABASE（来自 js/config/skills.js），本文件仅作离线降级
// 用途：AI 决策、玩家技能查询、动画显示等需要"id → 中文名"映射的场景

// 离线降级映射（SKILL_DATABASE 不可用时回退到此表）
// 与 SKILL_DATABASE（js/config/skills.js）保持一致，新增技能时同步更新
const SKILL_ID_TO_NAME = {
    'kongcheng': '空城',
    'qianxun': '谦逊',
    'wusheng': '武圣',
    'longdan': '龙胆',
    'paoxiao': '咆哮',
    'tieji': '铁骑',
    'wushuang': '无双',
    'qicai': '奇才',
    'mashu': '马术'
};

/**
 * 通过技能 ID 查中文名（优先 SKILL_DATABASE，缺失时回退到 SKILL_ID_TO_NAME）
 * @param {string} skillId
 * @returns {string} 技能中文名；查不到返回 skillId
 */
function resolveSkillName(skillId) {
    if (typeof SKILL_DATABASE !== 'undefined' && SKILL_DATABASE[skillId] && SKILL_DATABASE[skillId].name) {
        return SKILL_DATABASE[skillId].name;
    }
    return SKILL_ID_TO_NAME[skillId] || skillId;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SKILL_ID_TO_NAME, resolveSkillName };
}
