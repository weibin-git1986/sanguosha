#!/usr/bin/env node
// 合并 phase 6 + phase 7 改动到 SkillAnimationManager.js
// Phase 6 改动: 删 config/states/callbacks 字段 + playSkillAnimation 队列版 + processQueue
//               + setSkillTargets/onAnimationComplete + playPassive/playLockedSkillAnimation
//               + pause/resume/stop + updateConfig/getConfig
//               + executeAnimation switch 简化
// Phase 7 改动: 在 class 闭合前插入 playPindianAnimation / showPindianResult
//               / playChainBindAnimation / playChainUnbindAnimation
// 最终: 661 + 234 = ~895 行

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
console.log(`原始总行数: ${lines.length}`);

// =============================================================
// Phase 6 改动 - 用行号定位删除（用原始文件 857 行的行号）
// =============================================================

function deleteLineRanges(lfContent, ranges) {
    let lines = lfContent.split('\n');
    const toDelete = new Set();
    for (const [start, end, label] of ranges) {
        for (let i = start - 1; i < end; i++) {
            toDelete.add(i);
        }
        console.log(`  [-] ${label}: 删除 L${start}-L${end}`);
    }
    return lines.filter((_, i) => !toDelete.has(i)).join('\n');
}

// 校验
function check(lineNo, expectedSubstr) {
    const actual = lines[lineNo - 1];
    if (!actual || !actual.includes(expectedSubstr)) {
        console.error(`  [ERROR] L${lineNo} 不含 "${expectedSubstr}": ${actual}`);
        return false;
    }
    return true;
}

let ok = true;
ok &= check(13, '// 动画配置');
ok &= check(37, 'this.callbacks = new Map()');
ok &= check(40, 'this.recentAnimations = new Map()');
ok &= check(113, '触发技能动画播放');
ok &= check(132, '}');  // close of playSkillAnimation method
ok &= check(152, '/**');
ok &= check(157, 'setSkillTargets(animationData');
ok &= check(171, '}');  // close of onAnimationComplete
ok &= check(173, '动画队列处理');
ok &= check(207, '}');  // close of processQueue
ok &= check(230, 'switch (animation.animationType)');
ok &= check(247, '}');  // close of switch
ok &= check(250, '}');  // close of executeAnimation
ok &= check(436, '被动技能动画');
ok &= check(480, '}');  // close of playLockedSkillAnimation
ok &= check(583, '状态控制方法');
ok &= check(620, '}');  // close of getConfig

if (!ok) {
    console.error('行号校验失败，中止');
    process.exit(1);
}

// 字符串替换：this.config.activeSkillDuration → 2000
const configMatchCount = (content.match(/duration: this\.config\.activeSkillDuration/g) || []).length;
content = content.replace(/duration: this\.config\.activeSkillDuration/g, 'duration: 2000,\n                // 主动技能默认 2000ms（已删除 this.config 字段）');
console.log(`  [+] duration: this.config.activeSkillDuration → 2000: ${configMatchCount} 处`);

// 字符串替换：state: this.states.IDLE → 'idle'
const statesMatchCount = (content.match(/state: this\.states\.IDLE/g) || []).length;
content = content.replace(/state: this\.states\.IDLE/g, "state: 'idle',\n            // 硬编码为 'idle'（已删除 this.states 字段）");
console.log(`  [+] state: this.states.IDLE → 'idle': ${statesMatchCount} 处`);

// 行号删除（从大到小）
const ranges = [
    [583, 620, 'pause/resume/stop + updateConfig/getConfig'],
    [436, 480, 'playPassiveSkillAnimation + playLockedSkillAnimation'],
    [173, 207, 'processQueue 状态机'],
    [152, 171, 'setSkillTargets + onAnimationComplete'],
    [113, 132, 'playSkillAnimation 队列版'],
    [13, 37, 'config + states + callbacks 字段'],
];
content = deleteLineRanges(content, ranges);

// 简化 executeAnimation switch
const switchRegex = /        switch \(animation\.animationType\) \{[\s\S]*?        \}\n/;
const newCall = `        // 统一走主动技能动画（passive/locked 0 caller，已删除对应方法）\n        await this.playActiveSkillAnimation(animation);\n\n`;
if (switchRegex.test(content)) {
    const before = content;
    content = content.replace(switchRegex, newCall);
    const removed = (before.match(switchRegex) || [''])[0].split('\n').length;
    console.log(`  [+] executeAnimation switch: 删 ${removed} 行，加 2 行`);
} else {
    console.error('  [ERROR] executeAnimation switch 简化失败');
}

// 顶部注释改写
const oldHeader = /\/\/ 技能动画管理器模块\n\/\/ 负责管理所有技能动画的播放、状态控制和生命周期\n/;
if (oldHeader.test(content)) {
    content = content.replace(oldHeader, `// 技能动画管理器\n// 负责：主动技的视觉播放 + 亮将/分队 + 拼点 + 横置/重置\n// 唯一入口：playSkillAnimationImmediate（无队列）\n`);
    console.log(`  [+] 顶部注释改写`);
}

// =============================================================
// Phase 7 改动 - 4 个新方法已经在文件里（之前已迁移），跳过插入
// =============================================================
console.log(`跳过 4 方法插入：playPindianAnimation / showPindianResult / playChainBindAnimation / playChainUnbindAnimation 已在 L851-1085`);

writeCRLF(filePath, content);
console.log('===== 完成 =====');
