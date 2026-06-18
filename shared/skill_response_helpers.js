// P42 架构改造：isYesNoSkillResponseType 数据驱动判断
// 客户端 GameResponseDialog + 服务端测试 都用这个 helper
// 规则：主动技（type='active'）+ 不需要选目标（needTarget !== true）+ 不在黑名单中 = yesNo 弹窗

const YESNO_BLACKLIST = new Set([
    // 装备/锦囊类
    'bagua', 'cixiong', 'zhuque_convert',
    // 子选择型（带 _select/_target/_choice 后缀）— 这些是发动后子流程，不是主动技 yesNo
    'ganglie_choice', 'fangzhu_ask',
    'lianhuan_selectCard', 'lianhuan_selectAction', 'lianhuan_selectTargets',
    'tianyi_target', 'jieyin_target', 'juece_target', 'leiji_target', 'lijian_selectTargets',
    'tuxi_target', 'rende_selectTarget', 'rende_selectCards', 'zhiheng_selectCards',
    'fanjian_selectTarget', 'qingnang_selectTarget', 'qingnang_selectCard',
    'guose_selectCard', 'guose_selectTarget',
    'qixi_selectCard', 'qixi_selectTarget',
    'luanji_selectFirstCard', 'luanji_selectSecondCard',
    'mieji_selectCard', 'mieji_selectTarget', 'mieji_target_discard',
    'hujia_shan', 'jijiang_sha', 'jiedao_target_b',
    'pindian_select', 'qilin_choose', 'qinglong_continue', 'guanshi_activate',
    'mengjin_card', 'mengjin_select',
    'hanbing_choice', 'huogong_show', 'huogong_match', 'wugu_select',
    'guohe_select', 'shunshou_select', 'jijiu_selectCard',
    'beige_club_discard', 'fankui_select',
    // 基础卡牌
    'sha', 'shan', 'tao', 'wuxie'
]);
// 注：'lianhuan' 和 'beige' 已在 2026-06-18 P42c 修复中从黑名单移除
// 原因：lianhuan / beige 都是主动技（type='active' && !needTarget），
//       服务端 askSkillUse 都用 responseType: 'lianhuan' / 'beige' 询问 yesNo，
//       DB 元数据已表明应弹 yesNo 弹窗，不应被黑名单错杀

/**
 * 判断一个 responseType 是否应该弹 yesNo 对话框
 * @param {string} responseType - 服务端 askSkillUse 传入的 responseType
 * @param {Object} skillDatabase - SKILL_DATABASE 对象（默认从 window.SharedSkills.SKILL_DATABASE 拿）
 * @returns {boolean}
 */
function isYesNoSkillResponseType(responseType, skillDatabase) {
    if (!responseType || typeof responseType !== 'string') return false;
    if (YESNO_BLACKLIST.has(responseType)) return false;

    // 解析 data source
    const db = skillDatabase || (typeof window !== 'undefined' && window.SharedSkills && window.SharedSkills.SKILL_DATABASE) || {};
    const meta = db[responseType];
    if (!meta) return false;

    return meta.type === 'active' && !meta.needTarget;
}

/**
 * 从技能中文名获取 skillId（替代 Game.getSkillId 中的硬编码 nameToId）
 * @param {string} skillName - 中文技能名
 * @param {Object} skillDatabase - SKILL_DATABASE 对象
 * @returns {string|null} skillId，找不到返回 null
 */
function getSkillIdByName(skillName, skillDatabase) {
    if (!skillName || typeof skillName !== 'string') return null;
    const db = skillDatabase || (typeof window !== 'undefined' && window.SharedSkills && window.SharedSkills.SKILL_DATABASE) || {};
    // 1) 精确匹配 id（小写拼音）
    if (db[skillName]) return skillName;
    // 2) 匹配中文名
    const found = Object.values(db).find(s => s.name === skillName);
    return found ? found.id : null;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { YESNO_BLACKLIST, isYesNoSkillResponseType, getSkillIdByName };
}
if (typeof window !== 'undefined') {
    window.SkillResponseHelpers = { YESNO_BLACKLIST, isYesNoSkillResponseType, getSkillIdByName };
}
