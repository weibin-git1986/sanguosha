#!/usr/bin/env node
// 修复 playSkillAnimationImmediate 内的孤儿行
// 原 L108-109 (1-based): this.callbacks.set(animationId, callback) + this.processQueue()
// 在第一次删除后，这两个孤儿行现在位于 lines[105] 和 lines[106] (0-based) = 1-based 106-107
// 用内容匹配更安全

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

// 查找并删除：紧跟在 `        });` (catch 结束) 后的 `this.callbacks.set(animationId, callback);` 和 `this.processQueue();`
let deleted = false;
for (let i = 0; i < lines.length - 2; i++) {
    if (lines[i].trim() === '});' &&
        lines[i+1].trim() === 'this.callbacks.set(animationId, callback);' &&
        lines[i+2].trim() === 'this.processQueue();') {
        lines.splice(i + 1, 2);
        console.log(`[-] 删除 L${i+2}-L${i+3} 孤儿 (content match)`);
        deleted = true;
        break;
    }
}
if (!deleted) {
    console.error('[ERROR] 未找到孤儿行');
    process.exit(1);
}

content = lines.join('\n');
writeCRLF(filePath, content);
console.log('===== 完成 =====');
