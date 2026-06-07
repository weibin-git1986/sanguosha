// 原子迁移脚本：Fangzhu + NiepanDying
// 1. 用 GameEngine 的当前完整代码替换 SkillExecutor 中的错误实现
// 2. 把 GameEngine 的完整方法替换为 thin wrapper

import { readFileSync, writeFileSync } from 'fs';

const GE_PATH = 'e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js';
const SE_PATH = 'e:/WB/CODE/kimi_sanguosha/server/src/services/SkillExecutor.js';

let geContent = readFileSync(GE_PATH, 'utf-8');
let seContent = readFileSync(SE_PATH, 'utf-8');

// 1. 找到 GameEngine 的当前完整 executeFangzhu 方法
const fangzhuStart = geContent.indexOf('    async executeFangzhu(player, source) {');
const fangzhuEnd = geContent.indexOf('\n    }\n', fangzhuStart) + 7;
if (fangzhuStart === -1 || fangzhuEnd === -1) {
    console.error('[fangzhu] 找不到方法边界');
    process.exit(1);
}
const fangzhuOriginal = geContent.substring(fangzhuStart, fangzhuEnd);
console.log(`[fangzhu] 找到方法: 行 ${fangzhuStart} → ${fangzhuEnd}, 长度 ${fangzhuOriginal.length}`);

// 2. 替换 this→this.gameEngine 作为 SkillExecutor 版本
const fangzhuSkillExecutor = fangzhuOriginal
    .replace(/        this\./g, '        this.gameEngine.')
    .replace(/^    async executeFangzhu/m, '    async executeFangzhu(player, targets, additionalData = {})');

// 3. 替换 GameEngine 中的 fangzhu 为 thin wrapper
const fangzhuWrapper = `    async executeFangzhu(player, source) {
        return this.skillExecutor.executeFangzhu(player, [source], { source });
    }`;

geContent = geContent.replace(fangzhuOriginal, fangzhuWrapper);
console.log(`[fangzhu] GameEngine 已替换为 wrapper`);

// 4. 替换 SkillExecutor 中已存在的 (错误) fangzhu 实现
const seFangzhuStart = seContent.indexOf('    async executeFangzhu(player, targets, additionalData = {}) {');
const seFangzhuEnd = seContent.indexOf('\n\n    async executeYiji', seFangzhuStart);
if (seFangzhuStart === -1 || seFangzhuEnd === -1) {
    console.error('[se-fangzhu] 找不到 SkillExecutor 中的旧实现');
    process.exit(1);
}
seContent = seContent.substring(0, seFangzhuStart) + fangzhuSkillExecutor + seContent.substring(seFangzhuEnd);
console.log(`[se-fangzhu] SkillExecutor 已替换为正确实现`);

// 5. 同理处理 NiepanDying
const niepanStart = geContent.indexOf('    async executeNiepanDying(player, target) {');
// 注意：geContent 已被替换，需要重新找
const geContent2 = readFileSync(GE_PATH, 'utf-8');
const niepanStart2 = geContent2.indexOf('    async executeNiepanDying(player, target) {');
const niepanEnd2 = geContent2.indexOf('\n    }\n', niepanStart2) + 7;
if (niepanStart2 === -1 || niepanEnd2 === -1) {
    console.error('[niepan] 找不到方法边界');
    process.exit(1);
}
const niepanOriginal = geContent2.substring(niepanStart2, niepanEnd2);
console.log(`[niepan] 找到方法: 行 ${niepanStart2} → ${niepanEnd2}, 长度 ${niepanOriginal.length}`);

const niepanSkillExecutor = niepanOriginal
    .replace(/        this\./g, '        this.gameEngine.')
    .replace(/^    async executeNiepanDying/m, '    async executeNiepanDying(player, targets, additionalData = {})');

const niepanWrapper = `    async executeNiepanDying(player, target) {
        return this.skillExecutor.executeNiepanDying(player, [target], { target });
    }`;

const geContentFinal = geContent2.replace(niepanOriginal, niepanWrapper);

// 6. 写入 SkillExecutor（在 fangzhu 后面插入 niepan）
// 先写 SkillExecutor（已包含 fangzhu）
writeFileSync(SE_PATH, seContent, 'utf-8');
console.log(`[se] SkillExecutor.js 已写入`);

// 7. 再写 GameEngine（包含 fangzhu wrapper 和 niepan wrapper）
writeFileSync(GE_PATH, geContentFinal, 'utf-8');
console.log(`[ge] GameEngine.js 已写入`);

console.log('\n=== 迁移完成 ===');
console.log('请运行 npx vitest run 验证');
