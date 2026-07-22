// 对比服务端 askSkillUse 列表 + SKILL_DATABASE 现有技能
const fs = require('fs');
const path = require('path');

const ROOT = 'E:\\WB\\CODE\\kimi_sanguosha';

function walk(dir) {
    const results = [];
    const names = fs.readdirSync(dir);
    for (const name of names) {
        const p = dir + '\\' + name;
        try {
            const st = fs.statSync(p);
            if (st.isDirectory()) results.push(...walk(p));
            else if (name.endsWith('.js')) results.push(p);
        } catch (err) { /* skip */ }
    }
    return results;
}

console.log('ROOT=', ROOT, '|exists=', fs.existsSync(ROOT));
const serverDir = ROOT + '\\server\\src';
console.log('serverDir=', serverDir, '|exists=', fs.existsSync(serverDir));
const serverFiles = walk(serverDir);
const askSkillUseTypes = new Set();
for (const f of serverFiles) {
    const content = fs.readFileSync(f, 'utf8');
    const re = /responseType:\s*['"]([\w_]+)['"]/g;
    let m;
    while ((m = re.exec(content)) !== null) {
        askSkillUseTypes.add(m[1]);
    }
}
console.log('=== 服务端 askSkillUse responseType 总数 ===', askSkillUseTypes.size);

const skillsContent = fs.readFileSync(path.join(ROOT, 'shared', 'skills.js'), 'utf8');
const dbKeys = new Set();
const keyRe = /^\s*['"]([\w_]+)['"]:\s*\{\s*$/gm;
let m2;
while ((m2 = keyRe.exec(skillsContent)) !== null) {
    const key = m2[1];
    if (['SKILL_TYPES','SKILL_TARGET_TYPES','SKILL_EFFECT_CATEGORIES','SKILL_REVEAL_BEHAVIOR'].includes(key)) continue;
    dbKeys.add(key);
}
console.log('=== SKILL_DATABASE 总 key 数 ===', dbKeys.size);

const missing = [];
for (const t of askSkillUseTypes) {
    if (!dbKeys.has(t)) missing.push(t);
}
console.log('=== askSkillUse 但 SKILL_DATABASE 没注册 (responseType 不是 skillId) ===', missing.length);
const collator = new Intl.Collator('zh');
missing.sort(collator.compare);
console.log(JSON.stringify(missing));

const inDbOnly = [];
for (const k of dbKeys) {
    if (!askSkillUseTypes.has(k)) inDbOnly.push(k);
}
inDbOnly.sort(collator.compare);
console.log('=== SKILL_DATABASE 有但服务端没 askSkillUse（可能废弃） ===', inDbOnly.length);
console.log(JSON.stringify(inDbOnly));
