/**
 * 服务端 network_protocol 适配器
 * =============================
 *
 * 职责
 *   1. 通过 fs.readFileSync 同步加载 shared/network_protocol.js
 *   2. 通过 vm.runInContext 沙箱执行（同 server/src/config/heroes.js 与 server/src/i18n.js 的白名单 + sandbox 模式）
 *   3. 把全局对象 `_sharedNetworkProtocol` 中的常量与函数以 ESM named export 暴露给业务模块
 *
 * 双端对照
 *   client 端：浏览器 <script> 加载 shared/network_protocol.js，IIFE 写到 window._sharedNetworkProtocol
 *
 * 使用
 *   import {
 *       RESPONSE_TYPES,
 *       VIRTUAL_CARDS,
 *       SKILL_CONVERT_MAP,
 *       DEFAULT_TIMEOUTS,
 *       REQUEST_RESPONSE_FIELDS,
 *       isValidResponseType,
 *       getAvailableConverts,
 *       createDefaultRequestResponse,
 *       PROTOCOL_VERSION
 *   } from '../config/network_protocol.js';
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import vm from 'vm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const SHARED_PROTOCOL_PATH = join(__dirname, '../../../shared/network_protocol.js').replace(/\\/g, '/');
const ALLOWED_PATH_PREFIXES = [
    join(__dirname, '../../../shared/').replace(/\\/g, '/')
];

/**
 * 通过 vm.runInContext 沙箱加载 shared JS 文件。
 * 沿用 server/src/config/heroes.js 中 loadSharedData 的安全模式（白名单 + 隔离上下文）。
 */
function loadSharedData(absolutePath, dataKey) {
    const normalizedPath = absolutePath.replace(/\\/g, '/');
    if (!ALLOWED_PATH_PREFIXES.some(prefix => normalizedPath.startsWith(prefix))) {
        throw new Error(`[安全] 不允许加载路径: ${absolutePath}`);
    }
    const content = readFileSync(absolutePath, 'utf-8');
    const sandbox = Object.create(null);
    const context = vm.createContext(sandbox);
    vm.runInContext(content, context, {
        filename: absolutePath,
        timeout: 1000,
        displayErrors: true
    });
    return sandbox[dataKey];
}

const protocol = loadSharedData(SHARED_PROTOCOL_PATH, '_sharedNetworkProtocol');
if (!protocol) {
    throw new Error('[network_protocol] shared/network_protocol.js 未正确暴露 _sharedNetworkProtocol');
}

// ESM named exports
export const PROTOCOL_VERSION = protocol.PROTOCOL_VERSION;
export const RESPONSE_TYPES = protocol.RESPONSE_TYPES;
export const VIRTUAL_CARDS = protocol.VIRTUAL_CARDS;
export const SKILL_CONVERT_MAP = protocol.SKILL_CONVERT_MAP;
export const DEFAULT_TIMEOUTS = protocol.DEFAULT_TIMEOUTS;
export const REQUEST_RESPONSE_FIELDS = protocol.REQUEST_RESPONSE_FIELDS;
export const isValidResponseType = protocol.isValidResponseType;
export const getAvailableConverts = protocol.getAvailableConverts;
export const createDefaultRequestResponse = protocol.createDefaultRequestResponse;

// 测试 / 调试用
export { protocol };
