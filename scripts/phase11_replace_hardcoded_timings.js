#!/usr/bin/env node
// 阶段 11：把 8 个文件中的硬编码动画时长替换为 ANIMATION_CONFIG 共享常量（2026-06-08）
// 策略：按行处理，注释行（以 // 开头）跳过，避免误伤文档数字

const fs = require('fs');
const path = require('path');

const ROOT = 'e:/WB/CODE/kimi_sanguosha';

// 把 setTimeout/Promise 内的硬编码 ms 替换为 ANIMATION_CONFIG 常量
// 模式：}, 2000); → }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.XXX) || 2000);
const SETTIMEOUT_REPLACEMENTS = [
    { from: /}, 2000\);/g, to: "}, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000);", name: '}, 2000);' },
    { from: /}, 1500\);/g, to: "}, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500);", name: '}, 1500);' },
    { from: /}, 2500\);/g, to: "}, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PINDIAN_TOTAL_DURATION) || 2500);", name: '}, 2500);' },
    { from: /}, 1000\);/g, to: "}, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000);", name: '}, 1000);' },
    { from: /}, 800\);/g, to: "}, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PINDIAN_FLIP_DELAY) || 800);", name: '}, 800);' },
    { from: /}, 500\);/g, to: "}, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500);", name: '}, 500);' },
    { from: /}, 300\);/g, to: "}, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.REVEAL_GLOW_DELAY) || 300);", name: '}, 300);' },
    { from: /}, 100\);/g, to: "}, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.CARD_FLY_LAUNCH_DELAY) || 100);", name: '}, 100);' },
    { from: /}, 50\);/g, to: "}, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.CARD_FLY_LAUNCH_DELAY / 2) || 50);", name: '}, 50);' },
    { from: /}, 900\);/g, to: "}, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.TRANSFER_HIGHLIGHT_DELAY) + 100 || 900);", name: '}, 900);' },
    { from: /}, 1200\);/g, to: "}, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PINDIAN_TOTAL_DURATION / 2) || 1200);", name: '}, 1200);' }
];

// 对象字段替换（cleanupDelay / flipDelay / resultDelay / autoCloseMs）
// 注意：保留字段后的逗号或换行
const FIELD_REPLACEMENTS = [
    // cleanupDelay
    { from: /cleanupDelay:\s*2000\b/g, to: "cleanupDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000", name: 'cleanupDelay: 2000' },
    { from: /cleanupDelay:\s*1500\b/g, to: "cleanupDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500", name: 'cleanupDelay: 1500' },
    { from: /cleanupDelay:\s*2500\b/g, to: "cleanupDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY) || 2500", name: 'cleanupDelay: 2500' },
    // flipDelay
    { from: /flipDelay:\s*500\b/g, to: "flipDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_FLIP_DELAY) || 500", name: 'flipDelay: 500' },
    { from: /flipDelay:\s*800\b/g, to: "flipDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PINDIAN_FLIP_DELAY) || 800", name: 'flipDelay: 800' },
    // resultDelay
    { from: /resultDelay:\s*1500\b/g, to: "resultDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_RESULT_DELAY) || 1500", name: 'resultDelay: 1500' },
    { from: /resultDelay:\s*2500\b/g, to: "resultDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY) || 2500", name: 'resultDelay: 2500' },
    // autoCloseMs
    { from: /autoCloseMs:\s*2000\b/g, to: "autoCloseMs: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000", name: 'autoCloseMs: 2000' },
    { from: /autoCloseMs:\s*2500\b/g, to: "autoCloseMs: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY) || 2500", name: 'autoCloseMs: 2500' },
    // animationDelay 字段
    { from: /animationDelay:\s*2000\b/g, to: "animationDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000", name: 'animationDelay: 2000' },
    { from: /animationDelay:\s*1500\b/g, to: "animationDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500", name: 'animationDelay: 1500' },
    // animationDelay 默认值（destructured parameter）
    { from: /animationDelay\s*=\s*2000\b/g, to: "animationDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000", name: 'animationDelay = 2000' },
    { from: /animationDelay\s*=\s*1500\b/g, to: "animationDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500", name: 'animationDelay = 1500' }
];

// Utils.delay(ms) 替换
const UTILS_DELAY_REPLACEMENTS = [
    { from: /Utils\.delay\(1500\)/g, to: "Utils.delay((typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500)", name: 'Utils.delay(1500)' },
    { from: /Utils\.delay\(500\)/g, to: "Utils.delay((typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500)", name: 'Utils.delay(500)' },
    { from: /Utils\.delay\(300\)/g, to: "Utils.delay((typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.REVEAL_GLOW_DELAY) || 300)", name: 'Utils.delay(300)' }
];

// setTimeout(r, X) 形式（用于 await new Promise(r => setTimeout(r, X))）
const SETTIMEOUT_R_FORM = [
    { from: /setTimeout\(r,\s*1500\)/g, to: "setTimeout(r, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500)", name: 'setTimeout(r, 1500)' },
    { from: /setTimeout\(r,\s*500\)/g, to: "setTimeout(r, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500)", name: 'setTimeout(r, 500)' },
    { from: /setTimeout\(r,\s*800\)/g, to: "setTimeout(r, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PINDIAN_FLIP_DELAY) || 800)", name: 'setTimeout(r, 800)' },
    { from: /setTimeout\(r,\s*1000\)/g, to: "setTimeout(r, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000)", name: 'setTimeout(r, 1000)' }
];

// CSS 字符串替换
const CSS_REPLACEMENTS = [
    {
        from: /style\.transition\s*=\s*'opacity 0\.8s ease-out, filter 0\.8s ease-out'/g,
        to: "style.transition = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.TRANSITION_REVEAL) || 'opacity 0.8s ease-out, filter 0.8s ease-out'",
        name: "transition: 'opacity 0.8s ease-out, filter 0.8s ease-out'"
    },
    {
        from: /animation:\s*pindianStartPulse 0\.8s ease-in-out/g,
        to: "animation: `pindianStartPulse ${(typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PINDIAN_FLIP_DELAY) || 800}ms ease-in-out`",
        name: "animation: pindianStartPulse 0.8s ease-in-out"
    }
];

// 类字段替换
const CLASS_FIELD_REPLACEMENTS = [
    {
        from: /this\._animationDelay\s*=\s*600\s*;/g,
        to: "this._animationDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.CARD_FADE_OUT_DURATION) || 600;",
        name: "this._animationDelay = 600"
    }
];

function isCommentLine(line) {
    const trimmed = line.trim();
    return trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*');
}

function processFile(filePath, replacements) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const lfContent = raw.replace(/\r\n/g, '\n');
    const lines = lfContent.split('\n');

    let totalChanges = 0;
    const newLines = lines.map(line => {
        if (isCommentLine(line)) return line;
        let newLine = line;
        for (const { from, to, name } of replacements) {
            const before = newLine;
            newLine = newLine.replace(from, to);
            if (newLine !== before) {
                const count = (before.match(from) || []).length;
                totalChanges += count;
            }
        }
        return newLine;
    });

    const newContent = newLines.join('\n');
    const crlfContent = newContent.replace(/\r?\n/g, '\r\n');
    fs.writeFileSync(filePath, crlfContent, 'utf8');
    return totalChanges;
}

const FILES = [
    { path: 'js/core/Game.js', replacements: [...SETTIMEOUT_REPLACEMENTS, ...FIELD_REPLACEMENTS] },
    { path: 'js/core/Game_check.js', replacements: [...SETTIMEOUT_REPLACEMENTS, ...FIELD_REPLACEMENTS] },
    { path: 'js/core/Player.js', replacements: [...SETTIMEOUT_REPLACEMENTS, ...FIELD_REPLACEMENTS, ...UTILS_DELAY_REPLACEMENTS, ...SETTIMEOUT_R_FORM] },
    { path: 'js/managers/SkillManager.js', replacements: [...FIELD_REPLACEMENTS, ...UTILS_DELAY_REPLACEMENTS] },
    { path: 'js/network/NetworkGameMixin.js', replacements: [...SETTIMEOUT_REPLACEMENTS, ...CSS_REPLACEMENTS] },
    { path: 'js/core/GameResponseDialog.js', replacements: [...UTILS_DELAY_REPLACEMENTS] },
    { path: 'js/network/OnlineUIManager.js', replacements: [...SETTIMEOUT_REPLACEMENTS, ...CSS_REPLACEMENTS] },
    { path: 'js/network/GameNetworkAdapter.js', replacements: [...SETTIMEOUT_REPLACEMENTS, ...CLASS_FIELD_REPLACEMENTS] }
];

console.log('=== 阶段 11：硬编码动画时长替换为 ANIMATION_CONFIG ===\n');

const results = [];
for (const { path: relPath, replacements } of FILES) {
    const fullPath = path.join(ROOT, relPath);
    console.log(`[${relPath}]`);
    const total = processFile(fullPath, replacements);
    console.log(`  共 ${total} 处替换\n`);
    results.push({ file: relPath, count: total });
}

console.log('=== 汇总 ===');
let grandTotal = 0;
for (const { file, count } of results) {
    console.log(`  ${file}: ${count} 处`);
    grandTotal += count;
}
console.log(`\n总计: ${grandTotal} 处替换`);
