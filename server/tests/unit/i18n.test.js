/**
 * i18n 运行时单元测试
 *
 * 覆盖（M-10）：
 *  - factory: createI18nRuntime 必须存在；opts.MessageFormat 缺失时抛错
 *  - basic t(): 当前 locale 命中 + 简单 {name} 插值
 *  - plural: count = 1 / 3 在 zh-CN（仅 other）和 en（one/other）下分别走对应分支
 *  - fallback: 当前 locale 缺失 key 时回退到 default locale
 *  - fallback: 全部缺失时返回 key 字符串（兜底）
 *  - setLocale: 未注册 locale 时拒绝（warn + 返回 false），不影响当前 locale
 *  - setLocale: 合法 locale 切换后 t() 输出随之变化
 *  - createT(locale): 产生一个与全局 t() 行为一致但锁定到指定 locale 的函数
 *  - format(): 不查 catalog 的原始 ICU 格式化
 *  - 编译缓存: 同一 (locale, msg) 多次 compile 只触发一次 MessageFormat 构造
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import vm from 'vm';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import MessageFormatPkg from '@messageformat/core';

const MessageFormat = MessageFormatPkg.default || MessageFormatPkg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const SHARED_I18N_INDEX = join(__dirname, '../../../shared/i18n/index.js');

/**
 * 通过 vm.runInContext 沙箱加载 shared/i18n/index.js（同 server/src/i18n.js 的安全模式），
 * 并从 sandbox 取出 _sharedI18nRuntime 工厂。
 */
function loadSharedI18nCore() {
    const content = readFileSync(SHARED_I18N_INDEX, 'utf-8');
    const sandbox = Object.create(null);
    const ctx = vm.createContext(sandbox);
    vm.runInContext(content, ctx, { filename: SHARED_I18N_INDEX, timeout: 1000 });
    expect(sandbox._sharedI18nRuntime).toBeDefined();
    expect(typeof sandbox._sharedI18nRuntime.createI18nRuntime).toBe('function');
    return sandbox._sharedI18nRuntime;
}

const catalogs = {
    'zh-CN': {
        skill: {
            jijiu: { notYourTurn: '回合外才能发动急救', needRedCard: '红色牌才能当桃使用' },
            unknown: '未知技能：{skillId}'
        },
        auth: { rateLimited: '操作过于频繁' },
        log: { userLoaded: '[Auth] 已从 {file} 加载 {count, plural, other {# 个用户}}' }
    },
    en: {
        skill: {
            jijiu: { notYourTurn: 'Out of turn only', needRedCard: 'Need a red card' },
            unknown: 'Unknown skill: {skillId}'
        },
        auth: { rateLimited: 'Too many requests' },
        log: { userLoaded: '[Auth] Loaded {count, plural, one {# user} other {# users}} from {file}' }
    }
};

describe('i18n 运行时 (Wave6 子波 C M-10)', () => {
    let core;

    beforeEach(() => {
        core = loadSharedI18nCore();
    });

    describe('factory 与初始化', () => {
        it('createI18nRuntime 必须存在', () => {
            expect(typeof core.createI18nRuntime).toBe('function');
        });

        it('缺 MessageFormat 构造函数时抛错', () => {
            expect(() => core.createI18nRuntime({ catalogs })).toThrow(/MessageFormat/);
        });

        it('缺 defaultLocale 时取 catalogs 第一个键', () => {
            const rt = core.createI18nRuntime({ MessageFormat, catalogs });
            expect(rt.getDefaultLocale()).toBeTruthy();
            expect(rt.getAvailableLocales()).toEqual(expect.arrayContaining(['zh-CN', 'en']));
        });

        it('无 catalogs 时仍可构造（空 catalog）', () => {
            const rt = core.createI18nRuntime({ MessageFormat });
            expect(rt.getDefaultLocale()).toBeTruthy();
        });
    });

    describe('t() 基础取消息 + 插值', () => {
        let rt;
        beforeEach(() => {
            rt = core.createI18nRuntime({ MessageFormat, catalogs, defaultLocale: 'zh-CN' });
        });

        it('当前 locale 命中嵌套 key', () => {
            expect(rt.t('skill.jijiu.notYourTurn')).toBe('回合外才能发动急救');
        });

        it('{name} 简单插值', () => {
            expect(rt.t('skill.unknown', { skillId: 'wuxiang' })).toBe('未知技能：wuxiang');
        });

        it('缺 key → 兜底返回 key 字符串', () => {
            expect(rt.t('does.not.exist')).toBe('does.not.exist');
        });

        it('非字符串 key 安全处理（不抛错）', () => {
            expect(rt.t(undefined)).toBe('undefined');
            expect(rt.t(null)).toBe('null');
            expect(rt.t(42)).toBe('42');
        });
    });

    describe('t() plural / 复数分支', () => {
        it('zh-CN 仅支持 other，count=1/3 走同一 other 分支', () => {
            const rt = core.createI18nRuntime({ MessageFormat, catalogs, defaultLocale: 'zh-CN' });
            expect(rt.t('log.userLoaded', { count: 1, file: 'f.json' })).toBe('[Auth] 已从 f.json 加载 1 个用户');
            expect(rt.t('log.userLoaded', { count: 5, file: 'f.json' })).toBe('[Auth] 已从 f.json 加载 5 个用户');
        });

        it('en 区分 one / other', () => {
            const rt = core.createI18nRuntime({ MessageFormat, catalogs, defaultLocale: 'en' });
            expect(rt.t('log.userLoaded', { count: 1, file: 'f.json' })).toBe('[Auth] Loaded 1 user from f.json');
            expect(rt.t('log.userLoaded', { count: 5, file: 'f.json' })).toBe('[Auth] Loaded 5 users from f.json');
        });
    });

    describe('fallback 行为', () => {
        it('当前 locale 缺 key → 回退到 default locale', () => {
            // en 缺 skill.jijiu.notYourTurn，但 zh-CN 有
            const partial = {
                en: { auth: { rateLimited: 'Too many' } },
                'zh-CN': { skill: { jijiu: { notYourTurn: '回合外才能发动急救' } } }
            };
            const rt = core.createI18nRuntime({ MessageFormat, catalogs: partial, defaultLocale: 'zh-CN' });
            rt.setLocale('en');
            expect(rt.t('skill.jijiu.notYourTurn')).toBe('回合外才能发动急救');
        });

        it('全部 locale 都缺 → 兜底 key', () => {
            const empty = { 'zh-CN': {}, en: {} };
            const rt = core.createI18nRuntime({ MessageFormat, catalogs: empty, defaultLocale: 'zh-CN' });
            expect(rt.t('any.missing.key')).toBe('any.missing.key');
        });
    });

    describe('setLocale / getLocale', () => {
        it('未注册 locale 拒绝（返回 false），不影响当前 locale', () => {
            const rt = core.createI18nRuntime({ MessageFormat, catalogs, defaultLocale: 'zh-CN' });
            const before = rt.getLocale();
            const ok = rt.setLocale('xx-YY');
            expect(ok).toBe(false);
            expect(rt.getLocale()).toBe(before);
        });

        it('切换 locale 后 t() 输出随之变化', () => {
            const rt = core.createI18nRuntime({ MessageFormat, catalogs, defaultLocale: 'zh-CN' });
            expect(rt.t('auth.rateLimited')).toBe('操作过于频繁');
            expect(rt.setLocale('en')).toBe(true);
            expect(rt.getLocale()).toBe('en');
            expect(rt.t('auth.rateLimited')).toBe('Too many requests');
            rt.setLocale('zh-CN');
            expect(rt.t('auth.rateLimited')).toBe('操作过于频繁');
        });
    });

    describe('createT(locale)', () => {
        it('返回与全局 t() 行为一致但锁定 locale 的函数', () => {
            const rt = core.createI18nRuntime({ MessageFormat, catalogs, defaultLocale: 'zh-CN' });
            const enT = rt.createT('en');
            expect(enT('auth.rateLimited')).toBe('Too many requests');
            // 全局切到 zh-CN 不影响 enT
            rt.setLocale('zh-CN');
            expect(enT('auth.rateLimited')).toBe('Too many requests');
            // 全局 t() 切到 zh-CN
            expect(rt.t('auth.rateLimited')).toBe('操作过于频繁');
        });
    });

    describe('format(msg, locale, params)', () => {
        it('直接对模板做 ICU 格式化，不查 catalog', () => {
            const rt = core.createI18nRuntime({ MessageFormat, catalogs, defaultLocale: 'zh-CN' });
            expect(rt.format('Hello {name}', 'en', { name: 'world' })).toBe('Hello world');
            expect(rt.format('{n, plural, other {# times}}', 'zh-CN', { n: 7 })).toBe('7 times');
        });
    });

    describe('compile cache', () => {
        it('同一 (locale, msg) 多次 t() 不重复构造 MessageFormat', () => {
            const ctorSpy = vi.fn(function (locale) {
                return { compile: (m) => () => m };
            });
            const rt = core.createI18nRuntime({ MessageFormat: ctorSpy, catalogs, defaultLocale: 'zh-CN' });
            ctorSpy.mockClear();
            for (let i = 0; i < 5; i++) rt.t('auth.rateLimited');
            expect(ctorSpy).toHaveBeenCalledTimes(1);
        });
    });

    describe('compile 错误兜底', () => {
        it('MessageFormat 抛错时降级为简单 {name} 替换', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const brokenMF = function () { throw new Error('boom'); };
            const rt = core.createI18nRuntime({ MessageFormat: brokenMF, catalogs, defaultLocale: 'zh-CN' });
            // compile 失败 → simpleInterpolate 兜底
            expect(rt.t('skill.unknown', { skillId: 'foo' })).toBe('未知技能：foo');
            warn.mockRestore();
        });
    });
});
