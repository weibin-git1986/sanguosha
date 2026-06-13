/**
 * 客户端 network_protocol 桥接
 * ============================
 *
 * 浏览器已通过 <script src="shared/network_protocol.js"> 加载，
 * 并在 globalThis / window 上暴露 _sharedNetworkProtocol 与 NetworkProtocol。
 *
 * 本文件从 window.NetworkProtocol 读取常量，定义为全局 const，
 * 业务代码直接访问 RESPONSE_TYPES / VIRTUAL_CARDS 等即可（与 timeout_config.js 风格一致）。
 *
 * 如果 window.NetworkProtocol 尚未加载（如单元测试环境），抛出明确错误。
 */

(function () {
    'use strict';

    if (typeof window === 'undefined' || !window.NetworkProtocol) {
        throw new Error('[network_protocol] window.NetworkProtocol 未定义，请确认 index.html 已加载 shared/network_protocol.js');
    }

    const protocol = window.NetworkProtocol;

    // 暴露为全局 const（与 timeout_config.js / cards.js 一致）
    const PROTOCOL_VERSION = protocol.PROTOCOL_VERSION;
    const RESPONSE_TYPES = protocol.RESPONSE_TYPES;
    const VIRTUAL_CARDS = protocol.VIRTUAL_CARDS;
    const SKILL_CONVERT_MAP = protocol.SKILL_CONVERT_MAP;
    const DEFAULT_TIMEOUTS = protocol.DEFAULT_TIMEOUTS;
    const REQUEST_RESPONSE_FIELDS = protocol.REQUEST_RESPONSE_FIELDS;
    const isValidResponseType = protocol.isValidResponseType;
    const getAvailableConverts = protocol.getAvailableConverts;
    const createDefaultRequestResponse = protocol.createDefaultRequestResponse;

    // 同步暴露到 window（方便 devtools 调试 + 业务侧非 ESM 模块直接调用）
    if (typeof window !== 'undefined') {
        window.RESPONSE_TYPES = RESPONSE_TYPES;
        window.VIRTUAL_CARDS = VIRTUAL_CARDS;
        window.SKILL_CONVERT_MAP = SKILL_CONVERT_MAP;
        window.DEFAULT_TIMEOUTS = DEFAULT_TIMEOUTS;
        window.REQUEST_RESPONSE_FIELDS = REQUEST_RESPONSE_FIELDS;
        window.PROTOCOL_VERSION = PROTOCOL_VERSION;
        // 工具函数（2026-06 重构）：同步暴露到 window，便于 GameResponseDialog 等
        // 非 ESM 模块直接调用，避免每个 caller 都走 window.NetworkProtocol.xxx
        window.isValidResponseType = isValidResponseType;
        window.getAvailableConverts = getAvailableConverts;
        window.createDefaultRequestResponse = createDefaultRequestResponse;
    }
})();
