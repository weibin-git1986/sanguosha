// 扫描所有 showOnlineResponseDialog 调用，提取 title/message 字段
const fs = require('fs');
const path = require('path');

function walk(dir) {
    const results = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) results.push(...walk(p));
        else if (e.name.endsWith('.js')) results.push(p);
    }
    return results;
}

const files = [...walk('js'), ...walk('server/src')];
const pattern = /showOnlineResponseDialog\s*\(\s*([^)]+)\)/g;
for (const f of files) {
    const content = fs.readFileSync(f, 'utf8');
    let m;
    let i = 0;
    while ((m = pattern.exec(content)) !== null) {
        // find line number
        const lineNum = content.substring(0, m.index).split('\n').length;
        const callArgs = m[1].trim();
        // Skip simple ones we already know
        if (callArgs.length < 200) {
            console.log(`${f}:${lineNum}  ${callArgs.substring(0, 150)}${callArgs.length > 150 ? '...' : ''}`);
        }
        i++;
    }
}
