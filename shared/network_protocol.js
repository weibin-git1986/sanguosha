/**
 * 三国杀双端网络协议共享配置（2026-06 重构）
 * ==========================================
 *
 * 目的
 *   服务器与客户端共用同一份"网络协议元数据"，避免双端为响应类型 / 虚拟牌
 *   / 技能转化 / 默认超时 / 标准化字段等定义出现漂移。
 *
 * 设计原则
 *   1. 单一事实源：所有网络协议相关的常量只在这里定义
 *   2. UMD 风格：可被 Node ESM (import) 与浏览器 <script> 加载
 *   3. 描述性元数据：每条常量尽量带中文显示名 + 描述，方便 UI 直接渲染
 *   4. 向前兼容：新增条目时不会破坏老客户端（缺失字段走 default）
 *
 * 双端加载
 *   - Server (Node ESM): `import { ... } from '../config/network_protocol.js'`
 *     该 adapter 通过 vm.runInContext 沙箱加载本文件（白名单 + 隔离 context）
 *   - Client (Browser): `<script src="shared/network_protocol.js"></script>`
 *     内部 IIFE 写到 `globalThis._sharedNetworkProtocol` 与 `window.NetworkProtocol`
 *
 * 维护建议
 *   阶段 1+2+3+3.1 重构涉及的 5 类常量在此集中维护：
 *     1. RESPONSE_TYPES        - 合法 responseType 字符串
 *     2. VIRTUAL_CARDS         - 虚拟牌元数据（key → 显示名 + 触发技能）
 *     3. SKILL_CONVERT_MAP     - 技能响应牌转化规则（响应类型 → 转化规则列表）
 *     4. DEFAULT_TIMEOUTS      - 默认超时（毫秒 + 倒计时秒）
 *     5. REQUEST_RESPONSE_FIELDS - requestResponse 标准化返回字段
 *
 * 关联文档
 *   docs/NETWORK_PROTOCOL_REFACTOR.md
 */

(function () {
    'use strict';

    // ============================================================
    // 1. RESPONSE_TYPES：所有合法的 responseType 字符串
    // ============================================================
    //
    // 用于：
    //   - server 端 `waitForResponse(playerId, responseType, ...)` 的回调 key
    //   - client 端 `sendResponse(response, cardId, extraData)` 的 `responseType` 字段
    //   - client 端弹窗路由（GameResponseDialog.showXxxDialog(responseType)）
    //
    // 分类：
    //   - BASIC：基本牌响应（出杀出闪出桃等）
    //   - SKILL_CONFIRM：技能发动确认（askSkillUse）
    //   - SKILL_CHOICE：技能子选择（弃 X 牌 / 选目标等）
    //   - META：元响应（无懈可击链 / 拼点 / 翻面等）

    const RESPONSE_TYPES = Object.freeze({
        // ---- 基本牌响应（requestResponse 主流程） ----
        SHA: 'sha',
        SHAN: 'shan',
        TAO: 'tao',
        JIU: 'jiu',
        WUXIE: 'wuxie',
        WUZHONG: 'wuzhong',
        GUOHE: 'guohe',
        SHUNSHOU: 'shunshou',
        NANMAN: 'nanman',
        WANJIAN: 'wanjian',
        TAOYUAN: 'taoyuan',
        WUGU: 'wugu',
        JUEDOU: 'juedou',
        HUOGONG: 'huogong',
        TIESUO: 'tiesuo',
        BINGLIANG: 'bingliang',
        JIEDAO: 'jiedao',
        SHANDIAN: 'shandian',

        // ---- 技能发动确认（askSkillUse 主流程） ----
        // 反馈/刚烈/奸雄/遗计/放逐/黄巾/天香/旋风等
        FANKUI: 'fankui',
        GANGLIE: 'ganglie',
        JIANXIONG: 'jianxiong',
        YIJI: 'yiji',
        FANGZHU: 'fangzhu',
        HUANGJIN: 'huangjin',
        GANGLIE_DISCARD: 'ganglie_discard',
        JIANXIONG_DISCARD: 'jianxiong_discard',
        JIUCHI: 'jiuchi',
        JIUSHI: 'jiushi',
        LIEGONG: 'liegong',
        FANKUI_VIEW: 'fankui_view',

        // ---- 技能子选择（requestResponse 子流程） ----
        FANJIAN_SUIT: 'fanjian_suit',
        GUANXING: 'guanxing',
        PINDIAN: 'pindian',
        SELECT_TARGET: 'select_target',
        SELECT_OPTION: 'select_option',
        SELECT_CARDS: 'select_cards',

        // ---- 元响应 ----
        HERO_SELECT: 'hero_select',
        DISCARD: 'discard',
        USE_CARD: 'use_card',
        USE_SKILL: 'use_skill',
        END_TURN: 'end_turn',
        RESPONSE_TIMEOUT: 'response_timeout',
        DISCONNECT: 'disconnect'
    });

    // 提供 O(1) 校验函数
    function isValidResponseType(type) {
        return Object.values(RESPONSE_TYPES).includes(type);
    }

    // ============================================================
    // 2. VIRTUAL_CARDS：虚拟牌元数据
    // ============================================================
    //
    // 用于：
    //   - server 端 `requestResponse({ virtualOptions: ... })` 传递给客户端
    //   - client 端响应弹窗渲染"使用虚拟牌"按钮
    //
    // 字段约定：
    //   key     - 虚拟牌 key（与 requestResponse.useAs 一致）
    //   name    - 中文显示名
    //   viaSkills - 触发该虚拟牌的技能 ID 列表（用于日志/UI）
    //   element  - 可选元素属性（fire/thunder/normal）

    const VIRTUAL_CARDS = Object.freeze({
        jiu: Object.freeze({
            key: 'jiu',
            name: '酒',
            viaSkills: ['jiushi'],  // 酒诗：翻面视为使用【酒】
            element: 'normal',
            description: '视同使用【酒】'
        })
        // 未来可扩展：sha / shan / tao / wuxie 等其他"视为 X"技能
        //   sha:   { key: 'sha',   name: '杀', viaSkills: ['liegong'],  element: 'normal' },
        //   shan:  { key: 'shan',  name: '闪', viaSkills: ['hujia'],    element: 'normal' },
    });

    // ============================================================
    // 3. SKILL_CONVERT_MAP：技能响应牌转化规则
    // ============================================================
    //
    // 用于：
    //   - server 端 `SkillExecutor.findResponseCard` 的优先级链判定
    //   - client 端响应弹窗（提示玩家"你可用 X 技能把 Y 当 Z"）
    //
    // 结构：
    //   { <responseType>: [ { skillId, name, from, combine?, restrict? } ] }
    //
    //   from 取值：
    //     'red_non_<type>'  - 红色非该类型牌（如 'red_non_sha' = 红桃/方块非杀）
    //     '<key>'           - 指定 key 的牌（如 'shan', 'tao'）
    //     'any_two'         - 任意两张手牌（combine 必须为 true）
    //   combine：是否为"合牌"（如 丈八），需要 cardIds 字段
    //   restrict：额外限制，如 'isRescueOthers'（急救仅救援他人时）

    const SKILL_CONVERT_MAP = Object.freeze({
        sha: Object.freeze([
            { skillId: 'wusheng', name: '武圣', from: 'red_non_sha' },
            { skillId: 'longdan', name: '龙胆', from: 'shan' },
            { skillId: 'zhangba', name: '丈八蛇矛', from: 'any_two', combine: true }
        ]),
        shan: Object.freeze([
            { skillId: 'longdan', name: '龙胆', from: 'sha' }
        ]),
        tao: Object.freeze([
            // 急救：回合外（isNotMyTurn）可救任何人，包括自己
            // 红色牌（含手牌 + 装备牌），非桃
            { skillId: 'jijiu', name: '急救', from: 'red_non_tao', restrict: 'isNotMyTurn', includeEquips: true }
        ])
    });

    // 工具函数：根据 (player, responseType) 找出可用的转化技能列表
    function getAvailableConverts(responseType, player) {
        const rules = SKILL_CONVERT_MAP[responseType] || [];
        return rules.filter(rule => {
            // 玩家必须拥有该技能
            return player && typeof player.hasSkill === 'function' && player.hasSkill(rule.skillId);
        });
    }

    // ============================================================
    // 4. DEFAULT_TIMEOUTS：默认超时（双端共享）
    // ============================================================
    //
    // 字段说明：
    //   RESPONSE_MS  - server 端 `waitForResponse` 的最大等待毫秒
    //   COUNTDOWN_SEC - client 端 UI 倒计时秒数
    //
    // 现有 timeout_config.js（server/src/config/timeout_config.js + js/config/timeout_config.js）
    // 是双端各自维护，本配置作为协议层的"官方推荐值"，业务侧可选择复用或继续用本地的 timeout_config。

    const DEFAULT_TIMEOUTS = Object.freeze({
        DEFAULT_MS: 30000,
        DEFAULT_SEC: 30,
        WUXIE_MS: 16000,
        WUXIE_SEC: 16,
        MEDIUM_MS: 20000,
        MEDIUM_SEC: 20,
        LONG_MS: 60000,
        LONG_SEC: 60
    });

    // ============================================================
    // 5. REQUEST_RESPONSE_FIELDS：requestResponse 标准化返回字段
    // ============================================================
    //
    // 用于：
    //   - client 端解析 server 返回时的字段校验
    //   - 单元测试断言
    //   - 自动生成 TypeScript 类型（未来）
    //
    // 字段语义详见 docs/NETWORK_PROTOCOL_REFACTOR.md 第 4 节

    const REQUEST_RESPONSE_FIELDS = Object.freeze([
        'response',         // 原始 response（'use'/'pass'/responseType/虚拟牌 key）
        'cardId',           // 主牌 id | null
        'cardIds',          // 附加牌 id 数组（丈八） | null
        'virtual',          // 虚拟牌对象 { key, name, element? } | null
        'viaSkill',         // 虚拟牌触发的技能中文名 | null
        'useAs',            // 该牌被视为什么 key 使用（决定后续效果）
        'convertedBy',      // 转化技能（实牌场景） | null
        'raw'               // 客户端原始响应（debug 用）
    ]);

    // 提供 default value 工厂
    function createDefaultRequestResponse(responseType) {
        return {
            response: 'pass',
            cardId: null,
            cardIds: null,
            virtual: null,
            viaSkill: null,
            useAs: responseType,
            convertedBy: null,
            raw: null
        };
    }

    // ============================================================
    // 双端导出
    // ============================================================
    const api = {
        // 版本号
        PROTOCOL_VERSION: '1.0.0',

        // 5 类核心常量
        RESPONSE_TYPES,
        VIRTUAL_CARDS,
        SKILL_CONVERT_MAP,
        DEFAULT_TIMEOUTS,
        REQUEST_RESPONSE_FIELDS,

        // 工具函数
        isValidResponseType,
        getAvailableConverts,
        createDefaultRequestResponse
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    if (typeof globalThis !== 'undefined') {
        globalThis._sharedNetworkProtocol = api;
    }
    if (typeof window !== 'undefined') {
        window._sharedNetworkProtocol = api;
        window.NetworkProtocol = api;
    }
})();
