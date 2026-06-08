#!/usr/bin/env node
// 删除 L89-90 孤儿: `        });` 和 `    }`
// 这些是 playSkillAnimation 队列方法被删除后的残留（方法体结束）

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

// 在 lines 中查找模式: `    }` (initSkillAnimation 结束) 后跟 `        });` + `    }`
// 0-based 索引: lines[87] = "    }", lines[88] = "        });", lines[89] = "    }"
// 注意: 模式可能有空白差异
let targetIdx = -1;
for (let i = 1; i < lines.length - 2; i++) {
    if (lines[i].trim() === '}' &&
        lines[i+1] && lines[i+1].trim() === '});' &&
        lines[i+2] && lines[i+2].trim() === '}') {
        targetIdx = i + 1;  // 0-based index of `});`
        break;
    }
}
if (targetIdx < 0) {
    console.error('[ERROR] 未找到孤儿模式 `});` + `}`');
    process.exit(1);
}

console.log(`[-] 在 0-based ${targetIdx}-${targetIdx+1} (1-based ${targetIdx+1}-${targetIdx+2}) 删除孤儿`);
console.log(`  L${targetIdx}: ${lines[targetIdx]}`);
console.log(`  L${targetIdx+1}: ${lines[targetIdx+1]}`);
lines.splice(targetIdx, 2);

content = lines.join('\n');
console.log(`最终: ${content.split('\n').length} lines`);
writeCRLF(filePath, content);
console.log('===== 完成 =====');
