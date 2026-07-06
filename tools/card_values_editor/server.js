/**
 * 卡牌价值编辑器 - 本地服务器
 *
 * 用法：node tools/card_values_editor/server.js
 * 然后浏览器打开 http://localhost:3210
 *
 * 功能：
 *   - 读取 shared/card_values.js，解析 CARD_TABLE 返回给前端
 *   - 接收前端提交的修改，用正则替换写回原文件（保留注释和格式）
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { exec } = require('child_process');

const PROJECT_ROOT = path.join(__dirname, '..', '..');
const DEFAULT_CARD_VALUES_PATH = path.join(PROJECT_ROOT, 'shared', 'card_values.js');
const HTML_PATH = path.join(__dirname, 'index.html');

/**
 * 解析请求中的文件路径参数。
 * - 优先使用客户端传入的 path
 * - 否则使用默认路径
 * - 做基本校验：必须是 .js 文件，且文件存在
 */
function resolveFilePath(customPath) {
    const filePath = (customPath && typeof customPath === 'string' && customPath.trim())
        ? path.resolve(customPath.trim())
        : DEFAULT_CARD_VALUES_PATH;
    if (!filePath.toLowerCase().endsWith('.js')) {
        throw new Error('仅支持打开 .js 文件');
    }
    if (!fs.existsSync(filePath)) {
        throw new Error('文件不存在：' + filePath);
    }
    return filePath;
}

/**
 * 用 vm 沙箱加载 card_values.js，拿到 CARD_TABLE
 */
function readCardTable(filePath) {
    const content = fs.readFileSync(filePath, 'utf8');
    const sandbox = {
        window: {},
        module: { exports: {} },
        exports: {},
        console: console,
    };
    sandbox.module.exports = sandbox.exports;
    vm.createContext(sandbox);
    vm.runInContext(content, sandbox);
    const table = (sandbox.module.exports && sandbox.module.exports.CARD_TABLE) || sandbox.window.CARD_TABLE;
    if (!table) {
        throw new Error('未能从该文件中解析出 CARD_TABLE（请确认文件格式与 card_values.js 一致）');
    }
    return { table, content };
}

/**
 * 把 CARD_TABLE 转成数组（跳过非卡片字段）
 */
function parseCards(table) {
    const cards = [];
    for (const [key, val] of Object.entries(table)) {
        if (typeof val !== 'object' || val === null) continue;
        if (val.effectValue === undefined || val.playFit === undefined || val.keepFit === undefined) continue;
        cards.push({
            key,
            effectValue: val.effectValue,
            playFit: val.playFit,
            keepFit: val.keepFit,
            keepDiminishing: Array.isArray(val.keepDiminishing) ? val.keepDiminishing.slice() : null,
        });
    }
    return cards;
}

/**
 * 用正则在原文件内容上做定点替换，只改 effectValue/playFit/keepFit 中"已提供"的字段，
 * 保留注释和其他字段不变。未提供的字段不会被重新格式化（避免 1.0 → 1）。
 *
 * 对每个卡片，先定位到 key 后的 { ... } 区间，再在卡片内逐字段替换。
 */
function applyUpdatesToContent(content, updates) {
    let result = content;
    for (const update of updates) {
        const { key } = update;
        // 定位卡片入口：key 后面跟冒号和 {
        const keyPattern = new RegExp(`(\\b${escapeRegex(key)}\\s*:\\s*\\{)`);
        const keyMatch = result.match(keyPattern);
        if (!keyMatch) {
            console.warn(`[card_values_editor] 未找到卡片 ${key}，跳过`);
            continue;
        }
        const startIdx = keyMatch.index + keyMatch[0].length;

        // 找到卡片结束 }（处理嵌套大括号，如 prePlayDependencies）
        let depth = 1;
        let endIdx = startIdx;
        while (endIdx < result.length && depth > 0) {
            if (result[endIdx] === '{') depth++;
            else if (result[endIdx] === '}') depth--;
            if (depth === 0) break;
            endIdx++;
        }

        let cardBody = result.slice(startIdx, endIdx);
        let changed = false;

        // 逐个字段替换：只处理 update 中明确提供的数值字段
        ['effectValue', 'playFit', 'keepFit'].forEach(field => {
            if (update[field] === undefined || update[field] === null) return;
            const fieldPattern = new RegExp(`(${field}:\\s*)([\\d.]+)`);
            const newBody = cardBody.replace(fieldPattern, `$1${formatNumber(update[field])}`);
            if (newBody !== cardBody) {
                cardBody = newBody;
                changed = true;
            }
        });

        if (changed) {
            result = result.slice(0, startIdx) + cardBody + result.slice(endIdx);
        }
    }
    return result;
}

function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 处理 keepDiminishing 字段的写回。
 * - 数组：替换已有数组 / 在 keepFit 行后插入新行
 * - null：删除已有 keepDiminishing 行
 *
 * 与 applyUpdatesToContent 分离，因为它处理的是数组而非连续数值片段。
 */
function applyKeepDiminishingToContent(content, updates) {
    let result = content;
    for (const update of updates) {
        if (update.keepDiminishing === undefined) continue;
        const { key, keepDiminishing } = update;
        const hasValue = Array.isArray(keepDiminishing) && keepDiminishing.length > 0;

        // 定位卡片入口
        const keyPattern = new RegExp(`(\\b${escapeRegex(key)}\\s*:\\s*\\{)`);
        const keyMatch = result.match(keyPattern);
        if (!keyMatch) continue;
        const startIdx = keyMatch.index + keyMatch[0].length;

        // 找到卡片结束 }（处理嵌套大括号，如 prePlayDependencies）
        let depth = 1;
        let endIdx = startIdx;
        while (endIdx < result.length && depth > 0) {
            if (result[endIdx] === '{') depth++;
            else if (result[endIdx] === '}') depth--;
            if (depth === 0) break;
            endIdx++;
        }

        const cardBody = result.slice(startIdx, endIdx);
        // 匹配 keepDiminishing 整行（含前导换行+缩进，到行尾）
        const dimLinePattern = /\n\s*keepDiminishing:\s*\[[\d.,\s]*\][^\n]*/;
        const hasDim = dimLinePattern.test(cardBody);

        let newCardBody = cardBody;

        if (hasValue) {
            const newArrayStr = '[' + keepDiminishing.map(n => formatNumber(n)).join(', ') + ']';
            if (hasDim) {
                // 替换数组内容，保留行其余部分（注释、缩进）
                newCardBody = cardBody.replace(
                    /(keepDiminishing:\s*)\[[\d.,\s]*\]/,
                    `$1${newArrayStr}`
                );
            } else {
                // 插入新行：优先在 keepFit 行后的换行处插入；单行卡片则在 } 前追加
                const keepFitMatch = cardBody.match(/keepFit:\s*[\d.]+/);
                if (keepFitMatch) {
                    const afterKeepFit = keepFitMatch.index + keepFitMatch[0].length;
                    const newlineIdx = cardBody.indexOf('\n', afterKeepFit);
                    if (newlineIdx >= 0) {
                        // 多行卡片：在新行插入
                        const nextLineStart = newlineIdx + 1;
                        const indentMatch = cardBody.slice(nextLineStart).match(/^\s*/);
                        const indent = indentMatch ? indentMatch[0] : '            ';
                        const newLine = `${indent}keepDiminishing: ${newArrayStr},\n`;
                        newCardBody = cardBody.slice(0, nextLineStart) + newLine + cardBody.slice(nextLineStart);
                    } else {
                        // 单行卡片：在末尾追加
                        const trimmed = cardBody.replace(/\s+$/, '');
                        newCardBody = trimmed + ', keepDiminishing: ' + newArrayStr + ' ';
                    }
                }
            }
        } else {
            // 新值为空：删除 keepDiminishing 行
            if (hasDim) {
                newCardBody = cardBody.replace(dimLinePattern, '');
            }
        }

        if (newCardBody !== cardBody) {
            result = result.slice(0, startIdx) + newCardBody + result.slice(endIdx);
        }
    }
    return result;
}

/**
 * 把数字格式化为字符串，尽量保持简洁（1 而不是 1.0，1.5 而不是 1.50）
 */
function formatNumber(n) {
    if (typeof n !== 'number') n = parseFloat(n);
    if (isNaN(n)) n = 0;
    // 保留最多 4 位小数，去掉末尾多余的 0
    return String(Math.round(n * 10000) / 10000);
}

const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);

    // CORS / 防缓存
    // 允许 file:// 协议（直接打开 HTML 时）跨协议访问本服务器，Origin 可能是 "null"
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    // 处理预检请求
    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    if ((url.pathname === '/' || url.pathname === '/index.html') && req.method === 'GET') {
        try {
            const html = fs.readFileSync(HTML_PATH, 'utf8');
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(html);
        } catch (e) {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('无法读取 index.html：' + e.message);
        }
        return;
    }

    if (url.pathname === '/api/cards' && req.method === 'GET') {
        try {
            const filePath = resolveFilePath(url.searchParams.get('path'));
            const { table } = readCardTable(filePath);
            const cards = parseCards(table);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, cards, filePath }));
        } catch (e) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: e.message }));
        }
        return;
    }

    if (url.pathname === '/api/save' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
            try {
                const payload = JSON.parse(body);
                const updates = payload.updates || [];
                const filePath = resolveFilePath(payload.path);
                // 读取当前文件内容，在其基础上做替换（避免覆盖外部改动）
                const currentContent = fs.readFileSync(filePath, 'utf8');
                // 先替换 effectValue/playFit/keepFit，再处理 keepDiminishing（数组字段）
                const afterNum = applyUpdatesToContent(currentContent, updates);
                const newContent = applyKeepDiminishingToContent(afterNum, updates);
                // 先备份再写入
                const backupPath = filePath + '.bak';
                fs.writeFileSync(backupPath, currentContent, 'utf8');
                fs.writeFileSync(filePath, newContent, 'utf8');
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, filePath }));
            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: e.message }));
            }
        });
        return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
});

const PORT = 3210;
server.listen(PORT, () => {
    const url = `http://localhost:${PORT}/`;
    console.log(`卡牌价值编辑器已启动：${url}`);
    console.log(`默认目标文件：${DEFAULT_CARD_VALUES_PATH}`);
    console.log('按 Ctrl+C 退出');
    // 自动打开默认浏览器
    const cmd = process.platform === 'win32' ? `start "" "${url}"`
        : process.platform === 'darwin' ? `open "${url}"`
        : `xdg-open "${url}"`;
    exec(cmd, (err) => {
        if (err) console.warn('（无法自动打开浏览器，请手动访问 ' + url + '）');
    });
});
