// 读取 shared/skills.js，提取所有 skill id
const fs = require('fs');
const content = fs.readFileSync('shared/skills.js', 'utf8');
const matches = content.matchAll(/^\s+'([a-z]+)':\s*\{/gm);
const ids = new Set();
for (const m of matches) {
    ids.add(m[1]);
}
console.log(JSON.stringify([...ids].sort()));
