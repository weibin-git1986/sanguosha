#!/usr/bin/env node
// 修复 phase6_7_combined 脚本运行后残留的孤儿行
// 1. L89-90: 孤儿 `});` 和 `}` (playSkillAnimation 队列方法删除后残留)
// 2. L108-109: 孤儿 `this.callbacks.set(...)` 和 `this.processQueue()` (原本就在 playSkillAnimationImmediate 里，引用未定义变量)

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

// 1. 删除 L89-90 (基于 0-based 索引的 88-89)
// L88: `    }` (initSkillAnimation 结束)
// L89: `        });` <- 孤儿
// L90: `    }` <- 孤儿
// L91: `` (空行)
if (lines[88] && lines[88].trim() === '});' && lines[89] && lines[89].trim() === '}') {
    lines.splice(88, 2);
    console.log('[-] 删除 L89-90 孤儿 `});` + `}`');
} else {
    console.error('[ERROR] L89-90 不是预期的孤儿内容');
    console.error('L88:', JSON.stringify(lines[87]));
    console.error('L89:', JSON.stringify(lines[88]));
    console.error('L90:', JSON.stringify(lines[89]));
    process.exit(1);
}

// 2. 删除 L108-109 (playSkillAnimationImmediate 内的孤儿 - 引用未定义的 animationId)
// 现在的 L107 (0-based 106) 应该是 `});` 关闭 catch
// L108: `        this.callbacks.set(animationId, callback);` <- 孤儿
// L109: `        this.processQueue();` <- 孤儿
// L110: `    }` <- 真正的 close
if (lines[107] && lines[107].includes('this.callbacks.set(animationId') && lines[108] && lines[108].includes('this.processQueue()')) {
    lines.splice(107, 2);
    console.log('[-] 删除 L108-109 孤儿 `this.callbacks.set(animationId, callback);` + `this.processQueue();`');
} else {
    console.error('[ERROR] L108-109 不是预期的孤儿内容');
    console.error('L107:', JSON.stringify(lines[106]));
    console.error('L108:', JSON.stringify(lines[107]));
    console.error('L109:', JSON.stringify(lines[108]));
    console.error('L110:', JSON.stringify(lines[109]));
    process.exit(1);
}

content = lines.join('\n');
writeCRLF(filePath, content);
console.log('===== 完成 =====');
