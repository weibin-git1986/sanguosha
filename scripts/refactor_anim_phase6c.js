#!/usr/bin/env node
// 阶段 6 第三轮：用原始文件（857 行）的准确行号做删除
// 关键：删除范围必须包含每个块的闭合 }/}); ，否则会留下孤儿

const fs = require('fs');
const path = require('path');

const ROOT = 'e:/WB/CODE/kimi_sanguosha';

function readLF(p) { return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); }
function writeCRLF(p, lfContent) {
    const crlf = lfContent.replace(/\n/g, '\r\n');
    fs.writeFileSync(p, crlf, 'utf8');
    const lines = crlf.split('\r\n').length - 1;
    console.log(`[ok] ${path.relative(ROOT, p)}: ${lines} lines, ${crlf.length} bytes`);
}

function deleteLineRanges(lfContent, ranges, name) {
    let lines = lfContent.split('\n');
    const toDelete = new Set();
    for (const [start, end, label] of ranges) {
        // 校验开始和结束
        if (lines[start - 1] === undefined) {
            console.error(`  [ERROR] L${start} 不存在`);
            return lfContent;
        }
        if (lines[end - 1] === undefined) {
            console.error(`  [ERROR] L${end} 不存在`);
            return lfContent;
        }
        for (let i = start - 1; i < end; i++) {
            toDelete.add(i);
        }
        console.log(`  [+] ${label}: 删除 L${start}-L${end} (${lines[start-1].trim().slice(0,30)} → ${lines[end-1].trim().slice(0,30)})`);
    }
    const newLines = lines.filter((_, i) => !toDelete.has(i));
    return newLines.join('\n');
}

// =============================================================
// SkillAnimationManager.js — 使用原始文件准确行号
// =============================================================
function fixSkillAnimationManager() {
    const filePath = path.join(ROOT, 'js/managers/SkillAnimationManager.js');
    let content = readLF(filePath);
    let lines = content.split('\n');
    console.log(`  当前总行数: ${lines.length}`);

    // 行号校验（必须使用原始文件 857 行的行号）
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
    ok &= check(40, 'this.recentAnimations = new Map()');  // 这行要保留
    ok &= check(113, '触发技能动画播放');
    ok &= check(132, '}');  // 闭合
    ok &= check(152, '/**');
    ok &= check(157, 'setSkillTargets(animationData');
    ok &= check(171, '}');  // 闭合
    ok &= check(173, '动画队列处理');
    ok &= check(207, '}');  // 闭合
    ok &= check(230, 'switch (animation.animationType)');
    ok &= check(247, '}');  // switch 闭合（default case 没有 break）
    ok &= check(250, '}');  // executeAnimation 闭合
    ok &= check(436, '被动技能动画');
    ok &= check(480, '}');  // 闭合
    ok &= check(583, '状态控制方法');
    ok &= check(620, '}');  // 闭合

    if (!ok) {
        console.error('行号校验失败，中止');
        return;
    }

    // 先做字符串替换（在删除前，避免行号偏移影响匹配）
    // 替换 this.config.activeSkillDuration → 2000（魔法值）
    const configMatch = (content.match(/duration: this\.config\.activeSkillDuration/g) || []).length;
    content = content.replace(/duration: this\.config\.activeSkillDuration/g, 'duration: 2000  // 主动技能动画持续时间（硬编码，原 this.config.activeSkillDuration）');
    console.log(`  [+] this.config.activeSkillDuration → 2000: ${configMatch} 处替换`);

    // 替换 this.states.IDLE → 'idle'
    const statesMatch = (content.match(/state: this\.states\.IDLE/g) || []).length;
    content = content.replace(/state: this\.states\.IDLE/g, "state: 'idle'  // 动画状态（硬编码，原 this.states.IDLE）");
    console.log(`  [+] this.states.IDLE → 'idle': ${statesMatch} 处替换`);

    // 删除范围（要从大到小，避免行号偏移）
    const ranges = [
        // 状态控制 + 配置 (L583-620)
        [583, 620, '状态控制方法 + 配置方法 (pause/resume/stop + updateConfig/getConfig)'],
        // 被动 + 锁定 (L436-480)
        [436, 480, 'playPassiveSkillAnimation + playLockedSkillAnimation'],
        // executeAnimation switch (L230-247) - 用正则替换为单行
        // [230, 247, 'executeAnimation switch'],  // 单独处理
        // processQueue (L173-207)
        [173, 207, 'processQueue 状态机'],
        // setSkillTargets + onAnimationComplete (L152-171)
        [152, 171, 'setSkillTargets + onAnimationComplete'],
        // playSkillAnimation 队列 (L113-132)
        [113, 132, 'playSkillAnimation 队列版'],
        // config + states + callbacks (L13-37)
        [13, 37, 'config + states + callbacks 字段'],
    ];

    content = deleteLineRanges(content, ranges, 'SkillAnimationManager');

    // 处理 executeAnimation switch：删除 switch 块，替换为单行调用
    // 因为开关块在原始文件 L230-247，需要在删除范围应用后再处理
    const switchRegex = /        switch \(animation\.animationType\) \{[\s\S]*?        \}\n/;
    const newCall = `        // 统一走主动技能动画（passive/locked 0 caller，已删除对应方法）\n        await this.playActiveSkillAnimation(animation);\n\n`;

    if (switchRegex.test(content)) {
        const before = content;
        content = content.replace(switchRegex, newCall);
        const removed = (before.match(switchRegex) || [''])[0].split('\n').length;
        console.log(`  [+] executeAnimation switch: 删 ${removed} 行，加 2 行`);
    } else {
        console.error(`  [ERROR] executeAnimation switch 简化失败：未找到`);
    }

    // 顶部注释改写
    const oldHeader = /\/\/ 技能动画管理器模块\n\/\/ 负责管理所有技能动画的播放、状态控制和生命周期\n/;
    if (oldHeader.test(content)) {
        content = content.replace(oldHeader,
            `// 技能动画管理器\n// 负责：主动技的视觉播放 + 亮将/分队动画\n// 唯一入口：playSkillAnimationImmediate（无队列）\n`);
        console.log(`  [+] 顶部注释改写`);
    } else {
        console.log(`  [-] 顶部注释已被改写或不存在`);
    }

    writeCRLF(filePath, content);
}

console.log('===== 阶段 6 第三轮：精确删除 =====\n');
console.log('--- 1) SkillAnimationManager.js ---');
fixSkillAnimationManager();
console.log('\n===== 完成 =====');
