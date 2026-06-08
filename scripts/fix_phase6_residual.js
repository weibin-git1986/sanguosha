#!/usr/bin/env node
// 综合修复:
// 1. L164: `this.config.activeSkillDuration` → 2000
// 2. L318: 删除孤立 `        }` (createActiveSkillElement 末尾的孤儿)
// 3. L420: 删除 `return { ...this.config };` (getConfig 方法残留, 引用已删除字段)

const fs = require('fs');
const path = require('path');

const ROOT = 'e:/WB/CODE/kimi_sanguosha';
const filePath = path.join(ROOT, 'js/managers/SkillAnimationManager.js');

function readLF(p) { return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); }
function writeCRLF(p, lfContent) {
    const crlf = lfContent.replace(/\n/g, '\r\n');
    fs.writeFileSync(p, crlf, 'utf8');
    const lines = crlf.split('\r\n').length - 1;
    console.log(`[ok] ${path.relative(ROOT, p)}: ${lines} lines, ${crlf.length} bytes`);
}

let content = readLF(filePath);
let lines = content.split('\n');
console.log(`初始: ${lines.length} lines`);

// 1. 替换 L164 的 this.config.activeSkillDuration → 2000
let r1Count = 0;
for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('this.config.activeSkillDuration')) {
        const newLine = lines[i].replace('this.config.activeSkillDuration', '2000');
        console.log(`[+] L${i+1}: 替换 this.config.activeSkillDuration → 2000`);
        console.log(`    旧: ${lines[i]}`);
        console.log(`    新: ${newLine}`);
        lines[i] = newLine;
        r1Count++;
    }
}
console.log(`  共 ${r1Count} 处替换`);

// 2. 删除 L318 孤立 `        }` (在 `return wrapper;` 后紧跟的 8 空格 + })
let deleted2 = false;
for (let i = 0; i < lines.length - 2; i++) {
    if (lines[i].trim() === 'return wrapper;' &&
        lines[i+1] && lines[i+1] === '        }' &&
        lines[i+2] && lines[i+2] === '    }') {
        console.log(`[-] L${i+2} 删除孤立 \`        }\` (8 空格 + }, 紧跟 return wrapper; 后)`);
        lines.splice(i + 1, 1);
        deleted2 = true;
        break;
    }
}
if (!deleted2) console.error('[WARN] 未找到 L318 孤立 `        }`');

// 3. 删除 L420 残留 `        return { ...this.config };` (getConfig 方法)
let deleted3 = false;
for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === 'return { ...this.config };') {
        console.log(`[-] L${i+1} 删除 \`        return { ...this.config };\` (getConfig 残留)`);
        lines.splice(i, 1);
        deleted3 = true;
        break;
    }
}
if (!deleted3) console.error('[WARN] 未找到 `return { ...this.config };`');

content = lines.join('\n');
console.log(`最终: ${content.split('\n').length} lines`);
writeCRLF(filePath, content);
console.log('===== 完成 =====');
