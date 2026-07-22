// 扫描所有 skill 文件的 askSkillUse 调用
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

const files = walk('server/src/skills');
const skills = new Set();
for (const f of files) {
    const content = fs.readFileSync(f, 'utf8');
    for (const line of content.split('\n')) {
        const m = line.match(/responseType:\s*['"]([a-z_]+)['"]/);
        if (m) skills.add(m[1]);
    }
}

const allSkills = [...skills].sort();
console.log('All skill responseTypes:');
console.log(allSkills);

console.log('\nLikely first-step (yes/no) — 没有 _xxx 后缀:');
const yesNo = allSkills.filter(s => !s.match(/_(card|target|suit|discard|arrange|match|show|distribute|recipient|continue|choice|club_discard|ask|action|response|reveal|decide)$/));
console.log(yesNo);

console.log('\nLikely second-step — 带 _xxx 后缀:');
const second = allSkills.filter(s => s.match(/_(card|target|suit|discard|arrange|match|show|distribute|recipient|continue|choice|club_discard|ask|action|response|reveal|decide)$/));
console.log(second);
