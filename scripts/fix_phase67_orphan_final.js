#!/usr/bin/env node
// 一次性删除 phase 6+7 残留的 4 行孤儿
// 1. L89-90 (1-based): `});` + `}` - playSkillAnimation 队列方法删除残留
// 2. 在 playSkillAnimationImmediate 内的 `this.callbacks.set(animationId, callback);` + `this.processQueue();` 引用未定义变量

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

// 1. 删除 L89-90: 紧跟在 `    }` (initSkillAnimation 结束) 后的 `        });` + `    }`
// 模式: lines[87] = "    }" (0-based 87 = 1-based 88), lines[88] = "        });", lines[89] = "    }"
let deleted1 = false;
for (let i = 0; i < lines.length - 2; i++) {
    if (lines[i].trim() === '}' && lines[i-1] && lines[i-1].trim().endsWith('};') &&
        lines[i+1].trim() === '});' && lines[i+2].trim() === '}') {
        console.log(`[-] 在 L${i+2}-L${i+3} (0-based ${i+1}-${i+2}) 删除孤儿 \`});\` + \`}\``);
        lines.splice(i + 1, 2);
        deleted1 = true;
        break;
    }
}
if (!deleted1) {
    console.error('[ERROR] 未找到 L89-90 孤儿');
    process.exit(1);
}

// 2. 删除 playSkillAnimationImmediate 内的 `this.callbacks.set(animationId, callback);` + `this.processQueue();`
// 模式: 紧跟在 `        });` (catch 结束) 后的两行
let deleted2 = false;
for (let i = 0; i < lines.length - 2; i++) {
    if (lines[i].trim() === '});' &&
        lines[i+1].trim() === 'this.callbacks.set(animationId, callback);' &&
        lines[i+2].trim() === 'this.processQueue();') {
        console.log(`[-] 在 L${i+2}-L${i+3} (0-based ${i+1}-${i+2}) 删除孤儿 \`this.callbacks.set\` + \`this.processQueue\``);
        lines.splice(i + 1, 2);
        deleted2 = true;
        break;
    }
}
if (!deleted2) {
    console.error('[ERROR] 未找到 playSkillAnimationImmediate 内孤儿');
    process.exit(1);
}

content = lines.join('\n');
console.log(`最终: ${content.split('\n').length} lines`);
writeCRLF(filePath, content);
console.log('===== 完成 =====');
