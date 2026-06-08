#!/usr/bin/env node
// 阶段 6 第二轮：行号定位删除（解决多行 regex 跨空行不匹配问题）

const fs = require('fs');
const path = require('path');

const ROOT = 'e:/WB/CODE/kimi_sanguosha';

function readLF(p) {
    return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
}
function writeCRLF(p, lfContent) {
    const crlf = lfContent.replace(/\n/g, '\r\n');
    fs.writeFileSync(p, crlf, 'utf8');
    const lines = crlf.split('\r\n').length - 1;
    console.log(`[ok] ${path.relative(ROOT, p)}: ${lines} lines, ${crlf.length} bytes`);
}

function deleteLineRanges(lfContent, ranges, name) {
    let lines = lfContent.split('\n');
    // 标记要删除的行（0-based）
    const toDelete = new Set();
    for (const [start, end, label] of ranges) {
        for (let i = start - 1; i < end; i++) {
            toDelete.add(i);
        }
        console.log(`  [+] ${label}: 删除 L${start}-L${end}`);
    }
    const newLines = lines.filter((_, i) => !toDelete.has(i));
    return newLines.join('\n');
}

// =============================================================
// SkillAnimationManager.js — 行号删除
// =============================================================
function fixSkillAnimationManager() {
    const filePath = path.join(ROOT, 'js/managers/SkillAnimationManager.js');
    let content = readLF(filePath);
    let lines = content.split('\n');

    // 校验行号
    function check(lineNo, expectedPrefix) {
        const actual = lines[lineNo - 1];
        if (!actual || !actual.includes(expectedPrefix)) {
            console.error(`  [ERROR] L${lineNo} 不含 "${expectedPrefix}": ${actual}`);
            return false;
        }
        return true;
    }
    let ok = true;
    ok &= check(14, '// 动画配置');
    ok &= check(44, 'this.init()');
    ok &= check(114, '触发技能动画播放');
    ok &= check(118, 'async playSkillAnimation');
    ok &= check(154, '设置技能目标对象');
    ok &= check(170, 'onAnimationComplete');
    ok &= check(174, '动画队列处理');
    ok &= check(176, 'async processQueue');
    ok &= check(231, 'switch (animation.animationType)');
    ok &= check(437, '被动技能动画');
    ok &= check(457, 'async playLockedSkillAnimation');
    ok &= check(584, '状态控制方法');
    ok &= check(586, 'pause()');
    ok &= check(619, 'getConfig');
    if (!ok) {
        console.error('行号校验失败，中止');
        return;
    }

    // 删除范围（注意：要从大到小，避免行号偏移）
    const ranges = [
        // 状态控制方法 + 配置方法 (L584-621)
        [584, 621, 'pause/resume/stop + updateConfig/getConfig'],
        // 被动 + 锁定 (L437-482)
        [437, 482, 'playPassiveSkillAnimation + playLockedSkillAnimation'],
        // executeAnimation switch (L231-248) - 由后续 switch 替换逻辑处理
        // [231, 248, 'executeAnimation switch (passive/locked case + break)'],
        // processQueue 状态机 (L174-208)
        [174, 208, 'processQueue 状态机'],
        // setSkillTargets + onAnimationComplete (L153-172)
        [153, 172, 'setSkillTargets + onAnimationComplete'],
        // playSkillAnimation 队列版 (L113-132)
        [113, 132, 'playSkillAnimation 队列版'],
        // config / states / callbacks (L14-42)
        [14, 42, 'config + states + callbacks 字段'],
    ];

    content = deleteLineRanges(content, ranges, 'SkillAnimationManager');

    // 还要处理 executeAnimation 的 switch 简化 — 但因为上面跳过了 switch 的删除
    // 这里需要单独处理

    // 先检查现在的 switch 还在不在
    if (content.includes(`        switch (animation.animationType) {`)) {
        // 找到 switch 开始位置
        const startIdx = content.indexOf(`        switch (animation.animationType) {`);
        // 找到 switch 结束位置（第一个 `        }` 在 `await this.playActiveSkillAnimation` 之后）
        // 实际 switch 是 L231-L248，结构是 18 行
        // 简化替换为单行
        const switchRegex = /        switch \(animation\.animationType\) \{[\s\S]*?        \}\n/;
        const newCall = `        // 统一走主动技能动画（passive/locked 0 caller，已删除对应方法）\n        await this.playActiveSkillAnimation(animation);\n\n`;
        if (switchRegex.test(content)) {
            content = content.replace(switchRegex, newCall);
            console.log(`  [+] executeAnimation switch 简化：删 18 行，加 2 行`);
        } else {
            console.error(`  [ERROR] executeAnimation switch 简化失败`);
        }
    } else {
        console.log(`  [-] executeAnimation switch 已被处理，跳过`);
    }

    writeCRLF(filePath, content);
}

// =============================================================
// Game.js / Game_check.js — 删除 playRevealHeroAnimation 的 else if
// =============================================================
function fixGameFile(filePath) {
    let content = readLF(filePath);
    let lines = content.split('\n');

    // 校验：playRevealHeroAnimation 还在 13950 的 else if
    function check(lineNo, expectedSubstr) {
        const actual = lines[lineNo - 1];
        if (!actual || !actual.includes(expectedSubstr)) {
            console.error(`  [ERROR] ${path.relative(ROOT, filePath)} L${lineNo} 不含 "${expectedSubstr}": ${actual}`);
            return false;
        }
        return true;
    }
    let ok = true;
    ok &= check(13945, 'async playRevealHeroAnimation');
    ok &= check(13950, 'else if (this.animationManager)');
    ok &= check(13956, '}');
    if (!ok) {
        console.log(`  [SKIP] ${path.relative(ROOT, filePath)} 无需修改`);
        return;
    }

    // 删除 L13950-13956（else if 整块 + 闭合 }）
    const ranges = [
        [13950, 13956, 'playRevealHeroAnimation else if (this.animationManager) 分支'],
    ];
    content = deleteLineRanges(content, ranges, path.relative(ROOT, filePath));
    writeCRLF(filePath, content);
}

// =============================================================
// 主流程
// =============================================================
console.log('===== 阶段 6 第二轮：行号删除 =====\n');
console.log('--- 1) SkillAnimationManager.js ---');
fixSkillAnimationManager();

console.log('\n--- 2) Game.js ---');
fixGameFile(path.join(ROOT, 'js/core/Game.js'));

console.log('\n--- 3) Game_check.js ---');
fixGameFile(path.join(ROOT, 'js/core/Game_check.js'));

console.log('\n===== 完成 =====');
