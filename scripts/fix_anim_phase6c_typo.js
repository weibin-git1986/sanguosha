#!/usr/bin/env node
// 修复阶段 6 第三轮引入的语法错误
// 关键：先把 CRLF 归一化为 LF 再做正则匹配

const fs = require('fs');
const path = require('path');

const ROOT = 'e:/WB/CODE/kimi_sanguosha';
const filePath = path.join(ROOT, 'js/managers/SkillAnimationManager.js');

let content = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');

// 修复 duration 行
content = content.replace(
    /duration: 2000  \/\/ 主动技能动画持续时间（硬编码，原 this\.config\.activeSkillDuration）,\n/,
    'duration: 2000,\n                // 主动技能动画持续时间（硬编码，原 this.config.activeSkillDuration）\n'
);

// 修复 state 行
content = content.replace(
    /state: 'idle'  \/\/ 动画状态（硬编码，原 this\.states\.IDLE）,\n/,
    "state: 'idle',\n            // 动画状态（硬编码，原 this.states.IDLE）\n"
);

// 写回（保持 CRLF）
const crlf = content.replace(/\n/g, '\r\n');
fs.writeFileSync(filePath, crlf, 'utf8');
console.log(`[ok] fixed: ${crlf.split('\r\n').length - 1} lines, ${crlf.length} bytes`);
