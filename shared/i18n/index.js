/**
 * 三国杀双端 i18n 核心运行时（Wave6 子波 C M-10）
 * ==========================================
 *
 * 目标
 *   提供一个可在 Node 与浏览器两端共用的 ICU MessageFormat 封装。
 *   server / client 共享同一份 .json 资源目录，业务方通过 `t('key', params)` 取消息。
 *
 * 双端加载
 *   - Server（Node ESM）: 通过 server/src/i18n.js 适配器，fs.readFileSync 读 JSON，
 *     vm.runInContext 加载本文件以获取 _sharedI18nRuntime 工厂。
 *   - Browser: 通过 <script src="shared/i18n/index.js"></script> 直接加载，
 *     内部把工厂写到 window._sharedI18nRuntime / globalThis._sharedI18nRuntime。
 *
 * API（createI18nRuntime 返回对象）
 *   t(key, params?)            取消息并 ICU 格式化；找不到时回退 default locale，再回退到 key 本身
 *   setLocale(locale)          切换当前 locale（未注册则 warn）
 *   getLocale()                取当前 locale
 *   getAvailableLocales()      列出已加载的 locale
 *   format(msg, locale, params)原始格式化（不查 catalog），便于在业务里复用同一 MessageFormat 实例
 *
 * 占位符（ICU MessageFormat 语法）
 *   简单插值:  "{name}"
 *   复数:      "{count, plural, one {# 个} other {# 个}}"
 *   select:    "{gender, select, male {他} female {她} other {它}}"
 *
 * 设计取舍
 *   1. 不在此文件中直接 import fs / path / @messageformat/core，由调用方（adapter）注入，
 *      以保持纯运行时、避免双端 require/import 差异。
 *   2. 编译结果按 `${locale}::${msg}` 缓存，避免对相同模板重复 compile。
 *   3. compile 失败时降级为简单 {name} 替换，保证游戏内任何状态下都有可读文本。
 *   4. 暴露 ESM-friendly 工厂 createI18nRuntime(opts)，opts = { MessageFormat, catalogs, defaultLocale }
 */

(function () {
    'use strict';

    /**
     * 在对象中按 "a.b.c" 路径取属性，找不到返回 undefined。
     */
    function getByPath(obj, path) {
        if (!obj || typeof path !== 'string') return undefined;
        const parts = path.split('.');
        let cur = obj;
        for (let i = 0; i < parts.length; i++) {
            if (cur == null) return undefined;
            cur = cur[parts[i]];
        }
        return cur;
    }

    /**
     * 简单 {name} 替换（compile 失败时的兜底）。
     */
    function simpleInterpolate(template, params) {
        if (!params || typeof template !== 'string') return template;
        return template.replace(/\{(\w+)\}/g, function (_match, key) {
            return params[key] != null ? String(params[key]) : '{' + key + '}';
        });
    }

    /**
     * 工厂：构造一个 i18n 运行时实例。
     *
     * @param {object}   opts
     * @param {Function} opts.MessageFormat  @messageformat/core 构造函数（必须）
     * @param {object}   opts.catalogs       locale -> catalog object
     * @param {string}   [opts.defaultLocale='zh-CN']
     */
    function createI18nRuntime(opts) {
        opts = opts || {};
        const MessageFormat = opts.MessageFormat;
        if (typeof MessageFormat !== 'function') {
            throw new Error('[SGSi18n] opts.MessageFormat 必须是 @messageformat/core 的构造函数');
        }
        const catalogs = opts.catalogs || {};
        const defaultLocale = opts.defaultLocale || (Object.keys(catalogs)[0] || 'zh-CN');

        if (!catalogs[defaultLocale]) {
            // 显式构造一个空 catalog，避免 getByPath 在 default locale 上抛错
            catalogs[defaultLocale] = {};
        }

        let currentLocale = defaultLocale;
        const compileCache = new Map();

        function compile(locale, msg) {
            const cacheKey = locale + '::' + msg;
            if (compileCache.has(cacheKey)) return compileCache.get(cacheKey);
            let fn;
            try {
                // @messageformat/core: new MessageFormat(locale, options).compile(message)
                fn = new MessageFormat(locale).compile(msg);
            } catch (err) {
                if (typeof console !== 'undefined' && console.warn) {
                    console.warn('[SGSi18n] compile error:', locale, msg, err && err.message);
                }
                fn = function (params) { return simpleInterpolate(msg, params); };
            }
            compileCache.set(cacheKey, fn);
            return fn;
        }

        function lookup(locale, key) {
            const cat = catalogs[locale];
            return getByPath(cat, key);
        }

        function formatInternal(locale, msg, params) {
            if (typeof msg !== 'string') return undefined;
            return compile(locale, msg)(params || {});
        }

        /**
         * 取消息。查找顺序：currentLocale -> defaultLocale -> 兜底 key 字符串。
         */
        function t(key, params) {
            if (typeof key !== 'string') return String(key);
            const paramsObj = (params && typeof params === 'object') ? params : {};

            // 1. 当前 locale
            let msg = lookup(currentLocale, key);
            if (typeof msg === 'string') {
                const out = formatInternal(currentLocale, msg, paramsObj);
                if (typeof out === 'string') return out;
            }

            // 2. default locale
            if (currentLocale !== defaultLocale) {
                msg = lookup(defaultLocale, key);
                if (typeof msg === 'string') {
                    const out = formatInternal(defaultLocale, msg, paramsObj);
                    if (typeof out === 'string') return out;
                }
            }

            // 3. 兜底返回 key（方便定位缺失翻译）
            return key;
        }

        /**
         * 构造一个固定 locale 的 t 函数。
         */
        function createT(locale) {
            if (!catalogs[locale]) {
                if (typeof console !== 'undefined' && console.warn) {
                    console.warn('[SGSi18n] createT: 未知 locale:', locale);
                }
            }
            return function fixedT(key, params) {
                const paramsObj = (params && typeof params === 'object') ? params : {};
                let msg = lookup(locale, key);
                if (typeof msg !== 'string') {
                    if (locale !== defaultLocale) {
                        msg = lookup(defaultLocale, key);
                        if (typeof msg === 'string') {
                            return formatInternal(defaultLocale, msg, paramsObj) || key;
                        }
                    }
                    return key;
                }
                return formatInternal(locale, msg, paramsObj) || key;
            };
        }

        function getT() { return t; }

        function setLocale(locale) {
            if (!catalogs[locale]) {
                if (typeof console !== 'undefined' && console.warn) {
                    console.warn('[SGSi18n] setLocale: 未注册的 locale:', locale);
                }
                return false;
            }
            currentLocale = locale;
            return true;
        }

        function getLocale() { return currentLocale; }

        function getDefaultLocale() { return defaultLocale; }

        function getAvailableLocales() { return Object.keys(catalogs); }

        /**
         * 直接对一个消息模板做 ICU 格式化（不查 catalog）。
         */
        function format(msg, locale, params) {
            const useLocale = locale || currentLocale;
            return formatInternal(useLocale, msg, params);
        }

        return {
            t,
            createT,
            getT,
            setLocale,
            getLocale,
            getDefaultLocale,
            getAvailableLocales,
            format
        };
    }

    // ============ 双端导出 ============
    const api = { createI18nRuntime };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    if (typeof globalThis !== 'undefined') {
        globalThis._sharedI18nRuntime = api;
    }
    if (typeof window !== 'undefined') {
        window._sharedI18nRuntime = api;
    }
})();
