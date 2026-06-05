/**
 * 服务端 i18n 适配器（Wave6 子波 C M-10）
 * =====================================
 *
 * 职责
 *   1. 通过 fs.readFileSync 同步加载 shared/i18n/catalog/*.json
 *   2. 通过 vm.runInContext 加载 shared/i18n/index.js（同 heroes.js 加载 shared/skills.js 的白名单 + sandbox 模式）
 *   3. 引入 @messageformat/core，构造 MessageFormat 构造函数
 *   4. 把 catalog + MessageFormat 注入 createI18nRuntime 工厂，得到 runtime
 *   5. 把 runtime 的方法（t/setLocale/getLocale/...）以 ESM named export 暴露给业务模块
 *
 * 双端对照
 *   client 端：浏览器 <script> 加载 shared/i18n/index.js，并把 catalog 通过
 *              window.__SGS_CATALOGS__ 注入（见 index.html bootstrap 块）。
 *
 * 使用
 *   import { t, setLocale, getLocale, getAvailableLocales } from './i18n.js';
 *   console.log(t('auth.rateLimited'));
 *   console.log(t('skill.unknown', { skillId: 'xxx' }));
 */

import { readFileSync, existsSync, readdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import vm from 'vm';
import MessageFormatPkg from '@messageformat/core';

// @messageformat/core 是 CJS 包，default 导出是构造函数
const MessageFormat = MessageFormatPkg.default || MessageFormatPkg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const SHARED_I18N_DIR = join(__dirname, '../../shared/i18n').replace(/\\/g, '/');
const CATALOG_DIR = join(SHARED_I18N_DIR, 'catalog');
const SHARED_I18N_INDEX = join(SHARED_I18N_DIR, 'index.js');

// 白名单：仅允许加载 shared/i18n/ 下的文件，防止越权读取
const ALLOWED_PATH_PREFIXES = [SHARED_I18N_DIR];

/**
 * 通过 vm.runInContext 沙箱加载 shared JS 文件。
 * 沿用 server/src/config/heroes.js 中 loadSharedData 的安全模式（白名单 + 隔离上下文）。
 */
function loadSharedData(relativePath, dataKey) {
    const filePath = join(__dirname, relativePath);
    const normalizedPath = filePath.replace(/\\/g, '/');
    if (!ALLOWED_PATH_PREFIXES.some(prefix => normalizedPath.startsWith(prefix))) {
        throw new Error(`[安全] 不允许加载路径: ${relativePath}`);
    }
    const content = readFileSync(filePath, 'utf-8');
    const sandbox = Object.create(null);
    const context = vm.createContext(sandbox);
    vm.runInContext(content, context, {
        filename: filePath,
        timeout: 1000,
        displayErrors: true
    });
    return sandbox[dataKey] || sandbox;
}

/**
 * 加载 shared/i18n/catalog 下的所有 .json 文件。
 * 文件名（去后缀）即为 locale key，例如 "zh-CN.json" -> "zh-CN"。
 */
function loadAllCatalogs() {
    const catalogs = {};
    if (!existsSync(CATALOG_DIR)) {
        console.warn(`[i18n] 目录不存在: ${CATALOG_DIR}，将使用空 catalog`);
        return catalogs;
    }
    for (const name of readdirSync(CATALOG_DIR)) {
        if (!name.endsWith('.json')) continue;
        const locale = name.slice(0, -5); // strip ".json"
        const filePath = join(CATALOG_DIR, name);
        try {
            const raw = readFileSync(filePath, 'utf-8');
            const parsed = JSON.parse(raw);
            catalogs[locale] = parsed;
        } catch (err) {
            console.error(`[i18n] 加载 catalog 失败 ${filePath}:`, err.message);
        }
    }
    return catalogs;
}

const i18nCore = loadSharedData('../../shared/i18n/index.js', '_sharedI18nRuntime');
if (typeof i18nCore.createI18nRuntime !== 'function') {
    throw new Error('[i18n] shared/i18n/index.js 未正确暴露 createI18nRuntime 工厂');
}

const catalogs = loadAllCatalogs();
const defaultLocale = catalogs['zh-CN'] ? 'zh-CN' : (Object.keys(catalogs)[0] || 'zh-CN');

const runtime = i18nCore.createI18nRuntime({
    MessageFormat,
    catalogs,
    defaultLocale
});

// 以 ESM named export 暴露给业务方
export const t = runtime.t;
export const createT = runtime.createT;
export const getT = runtime.getT;
export const setLocale = runtime.setLocale;
export const getLocale = runtime.getLocale;
export const getDefaultLocale = runtime.getDefaultLocale;
export const getAvailableLocales = runtime.getAvailableLocales;
export const format = runtime.format;

// 测试 / 调试用：导出 runtime 实例本身
export { runtime };
