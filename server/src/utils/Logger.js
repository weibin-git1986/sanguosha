/**
 * 轻量级日志模块。
 *
 * 行为：
 *  - 默认：所有级别输出到 stdout
 *  - 环境变量 LOG_LEVEL 控制：
 *      - debug (默认)
 *      - info
 *      - warn
 *      - error
 *  - 生产环境 (NODE_ENV=production) 时强制 LOG_LEVEL=info
 *  - DEBUG=0 时强制 LOG_LEVEL=warn
 *  - 敏感信息（handCards/targetIds/playerId/cardId）可被 redactFields() 屏蔽
 */

const LEVEL_RANK = { debug: 10, info: 20, warn: 30, error: 40 };

const NODE_ENV = process.env.NODE_ENV || 'development';
const DEBUG = process.env.DEBUG !== '0';

function resolveLevel() {
    if (!DEBUG) return 'warn';
    if (NODE_ENV === 'production') return process.env.LOG_LEVEL || 'info';
    return process.env.LOG_LEVEL || 'debug';
}

let currentLevel = resolveLevel();
const REDACTED = '[REDACTED]';
const defaultRedact = new Set(['handCards', 'targetIds', 'passwordHash', 'password']);

/** @type {Set<string>} */
const redactFields = new Set(defaultRedact);

function redact(obj, depth = 0) {
    if (depth > 3) return obj;
    if (obj == null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(v => redact(v, depth + 1));
    const out = {};
    for (const k of Object.keys(obj)) {
        if (redactFields.has(k)) {
            out[k] = Array.isArray(obj[k]) ? `[Array(${obj[k].length})]` : REDACTED;
        } else {
            out[k] = redact(obj[k], depth + 1);
        }
    }
    return out;
}

function shouldLog(level) {
    return LEVEL_RANK[level] >= LEVEL_RANK[currentLevel];
}

function fmt(level, scope, args) {
    const ts = new Date().toISOString();
    const tag = scope ? `[${scope}]` : '';
    const parts = args.map(a => {
        if (a && typeof a === 'object') {
            try { return JSON.stringify(redact(a)); } catch (_) { return String(a); }
        }
        return String(a);
    });
    return `${ts} ${level.toUpperCase()} ${tag} ${parts.join(' ')}`;
}

function makeLogger(scope) {
    return {
        debug: (...args) => { if (shouldLog('debug')) console.log(fmt('debug', scope, args)); },
        info:  (...args) => { if (shouldLog('info'))  console.log(fmt('info',  scope, args)); },
        warn:  (...args) => { if (shouldLog('warn'))  console.warn(fmt('warn', scope, args)); },
        error: (...args) => { if (shouldLog('error')) console.error(fmt('error', scope, args)); }
    };
}

export const logger = makeLogger('app');

export function getLogger(scope) { return makeLogger(scope); }

export function setRedactFields(fields) {
    redactFields.clear();
    for (const f of fields) redactFields.add(f);
}

export function addRedactField(field) { redactFields.add(field); }

export function setLogLevel(level) {
    if (LEVEL_RANK[level] == null) throw new Error(`Unknown log level: ${level}`);
    currentLevel = level;
}
