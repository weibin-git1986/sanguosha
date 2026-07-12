/**
 * 身份场阵营判断（双端共享）
 *
 * 统一对外接口，消除各文件中重复的敌友判断逻辑。
 *
 * 三种关系类型：
 *   - 友（ally）：同阵营，应协助/保护
 *   - 敌（enemy）：敌对阵营，应攻击/削弱
 *   - 非敌非友（neutral）：中立关系，不应主动攻击也不应主动协助
 *
 * 导出：
 *   TRAITOR_ALLY_MODE — 枚举：'none' | 'lord' | 'rebel' | 'rebel_protect_lord'
 *   getTraitorAllyMode(alivePlayers) — 返回内奸当前结盟状态（四模式）
 *   isIdentityEnemy(role1, role2, traitorAllyMode) — role1 视 role2 是否为敌
 *   isIdentityAlly(role1, role2, traitorAllyMode) — role1 视 role2 是否为友
 *   isIdentityNeutral(role1, role2, traitorAllyMode) — role1 视 role2 是否非敌非友
 *
 * 动态同盟规则（优先级从高到低，仅影响内奸自身，不影响他人对内奸的判定）：
 *   0. 主公hp≤1且反贼存活≥1 → 进入生存保护模式
 *      - 若当前为 rebel（反贼弱势）→ rebel_protect_lord（帮反贼打忠臣，同时保护主公）
 *      - 否则 → lord（与主公结盟）
 *   1. 主忠数 ≤ 反贼数 - 2 → lord（内奸与主公结盟）
 *   2. 反贼存活且反贼数 < 忠臣数 → rebel（内奸与反贼结盟）
 *   3. 否则 → none（内奸独立）
 *
 * 阵营关系——全矩阵（3 种关系：敌=敌, 友=友, —=非敌非友）：
 * ┌─────────────────────────┬───────────────────────────────────────────────────────┐
 * │  view角色1 → role2      │                  traitorAllyMode                      │
 * │  role1   no_mode(列)   │  'none'   'lord'   'rebel'   'rebel_protect_lord'     │
 * ├─────────────────────────┼───────────────────────────────────────────────────────┤
 * │  lord     lord          │  —         友        —              —                │
 * │  lord     loyalist      │  友        友        友             友               │
 * │  lord     rebel         │  敌        敌        敌             敌               │
 * │  lord     traitor       │  敌        —(中)     敌             敌               │
 * ├─────────────────────────┼───────────────────────────────────────────────────────┤
 * │  loyalist lord          │  友        友        友             友               │
 * │  loyalist loyalist      │  —         —         —              —                │
 * │  loyalist rebel         │  敌        敌        敌             敌               │
 * │  loyalist traitor       │  敌        —(中)     敌             敌               │
 * ├─────────────────────────┼───────────────────────────────────────────────────────┤
 * │  rebel    lord          │  敌        敌        敌             敌               │
 * │  rebel    loyalist      │  敌        敌        敌             敌               │
 * │  rebel    rebel         │  —         —         —              —                │
 * │  rebel    traitor       │  敌        敌        —(中)         —(中)          │
 * ├─────────────────────────┼───────────────────────────────────────────────────────┤
 * │  traitor  lord          │  —(中)     友        —(中)         友               │
 * │  traitor  loyalist      │  敌        —(中)     敌             敌               │
 * │  traitor  rebel         │  敌        敌        友             友               │
 * │  traitor  traitor       │  —         —         —              —                │
 * └─────────────────────────┴───────────────────────────────────────────────────────┘
 *
 * rebel_protect_lord 模式：rebel 的升级版，在反贼弱势同盟基础上增加主公安保条约。
 *   战略上仍帮反贼（忠臣=敌，反贼=友），但主公也视为友（可桃救/无懈保护）。
 */
(function() {
    'use strict';

    const TRAITOR_ALLY_MODE = Object.freeze({
        NONE: 'none',
        LORD: 'lord',
        REBEL: 'rebel',
        REBEL_PROTECT_LORD: 'rebel_protect_lord'
    });

    function getTraitorAllyMode(alivePlayers) {
        if (!alivePlayers || !Array.isArray(alivePlayers)) return TRAITOR_ALLY_MODE.NONE;

        const lordLoyalistCnt = alivePlayers.filter(p => p.role === 'lord' || p.role === 'loyalist').length;
        const loyalistCnt = alivePlayers.filter(p => p.role === 'loyalist').length;
        const rebelCnt = alivePlayers.filter(p => p.role === 'rebel').length;
        const lord = alivePlayers.find(p => p.role === 'lord');

        // 0. 生存保护（最高优先级）：主公濒危+反贼存活 → 必须保住主公
        //    主公死亡=反贼胜利=内奸失败，生存需求覆盖一切战略倾向
        const lordDying = lord && lord.hp <= 1 && rebelCnt >= 1;
        if (lordDying) {
            // 若当前战略倾向是帮反贼 → 升级为 rebel_protect_lord
            if (rebelCnt > 0 && rebelCnt < loyalistCnt) {
                return TRAITOR_ALLY_MODE.REBEL_PROTECT_LORD;
            }
            // 否则直接进入 lord 模式保主公
            return TRAITOR_ALLY_MODE.LORD;
        }

        // 1. 主忠数远少于反贼数 → 与主公结盟
        if (lordLoyalistCnt <= rebelCnt - 2) return TRAITOR_ALLY_MODE.LORD;

        // 2. 反贼存活且少于忠臣数 → 与反贼结盟
        if (rebelCnt > 0 && rebelCnt < loyalistCnt) return TRAITOR_ALLY_MODE.REBEL;

        // 3. 默认独立
        return TRAITOR_ALLY_MODE.NONE;
    }

    function isIdentityEnemy(role1, role2, traitorAllyMode) {
        if (role1 === 'lord') {
            return role2 === 'rebel' || (role2 === 'traitor' && traitorAllyMode !== TRAITOR_ALLY_MODE.LORD);
        }
        if (role1 === 'loyalist') {
            return role2 === 'rebel' || (role2 === 'traitor' && traitorAllyMode !== TRAITOR_ALLY_MODE.LORD);
        }
        if (role1 === 'rebel') {
            return role2 === 'lord' || role2 === 'loyalist' || (role2 === 'traitor' && traitorAllyMode !== TRAITOR_ALLY_MODE.REBEL && traitorAllyMode !== TRAITOR_ALLY_MODE.REBEL_PROTECT_LORD);
        }
        if (role1 === 'traitor') {
            if (traitorAllyMode === TRAITOR_ALLY_MODE.LORD) {
                return role2 === 'rebel';
            }
            if (traitorAllyMode === TRAITOR_ALLY_MODE.REBEL || traitorAllyMode === TRAITOR_ALLY_MODE.REBEL_PROTECT_LORD) {
                return role2 === 'loyalist';
            }
            return role2 === 'loyalist' || role2 === 'rebel';
        }
        return false;
    }

    function isIdentityAlly(role1, role2, traitorAllyMode) {
        if (role1 === 'lord') {
            return role2 === 'lord' || role2 === 'loyalist';
        }
        if (role1 === 'loyalist') {
            return role2 === 'lord' || role2 === 'loyalist';
        }
        if (role1 === 'rebel') {
            return role2 === 'rebel';
        }
        if (role1 === 'traitor') {
            if (traitorAllyMode === TRAITOR_ALLY_MODE.LORD) return role2 === 'lord';
            if (traitorAllyMode === TRAITOR_ALLY_MODE.REBEL) return role2 === 'rebel';
            if (traitorAllyMode === TRAITOR_ALLY_MODE.REBEL_PROTECT_LORD) return role2 === 'lord' || role2 === 'rebel';
            return false;
        }
        return false;
    }

    function isIdentityNeutral(role1, role2, traitorAllyMode) {
        return !isIdentityEnemy(role1, role2, traitorAllyMode) &&
               !isIdentityAlly(role1, role2, traitorAllyMode);
    }

    function shouldTraitorAlly(alivePlayers) {
        return getTraitorAllyMode(alivePlayers) !== TRAITOR_ALLY_MODE.NONE;
    }

    const IDENTITY_UTILS = {
        TRAITOR_ALLY_MODE,
        getTraitorAllyMode,
        shouldTraitorAlly,
        isIdentityEnemy,
        isIdentityAlly,
        isIdentityNeutral
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = IDENTITY_UTILS;
    } else {
        window.IDENTITY_UTILS = IDENTITY_UTILS;
    }
})();
