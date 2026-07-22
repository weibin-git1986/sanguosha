// 扫描 server/src/ 找所有 askSkillUse 调用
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

const files = walk('server/src');
const pattern = /askSkillUse\s*\(\s*[^,]+,\s*\{[^}]*?responseType\s*:\s*['"]([^'"]+)['"]/g;
const pattern2 = /responseType\s*:\s*['"]([a-z_]+)['"]/g;

const usages = new Map();
for (const f of files) {
    const content = fs.readFileSync(f, 'utf8');
    for (const m of content.matchAll(pattern)) {
        if (!usages.has(m[1])) usages.set(m[1], []);
        usages.get(m[1]).push(f.replace(/\\/g, '/'));
    }
}
console.log('=== askSkillUse responseType ===');
console.log(JSON.stringify([...usages.entries()].sort(), null, 2));
