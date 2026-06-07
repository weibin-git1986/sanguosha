/**
 * 把 GameEngine.js 中 2 个方法 (NiepanDying/Fangzhu) 替换为 thin wrapper
 * 委托到 this.skillExecutor.executeXxx(...)
 *
 * 边界（1-indexed 闭区间，含尾随空行）：
 *   - executeNiepanDying:  3523-3602 (80 行)
 *   - executeFangzhu:      5077-5157 (81 行)
 */
const fs = require('fs');
const path = 'e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js';

let content = fs.readFileSync(path, 'utf-8');
const lines = content.split(/\r?\n/);

const replacements = [
    {
        name: 'executeNiepanDying',
        start: 3523,
        end: 3603,
        newCode: [
            '    async executeNiepanDying(player, target) {',
            '        return await this.skillExecutor.executeNiepan(player, [target], { target });',
            '    }',
            ''
        ].join('\r\n')
    },
    {
        name: 'executeFangzhu',
        start: 5077,
        end: 5158,
        newCode: [
            '    async executeFangzhu(player, source) {',
            '        return await this.skillExecutor.executeFangzhu(player, [source], { source });',
            '    }',
            ''
        ].join('\r\n')
    }
];

// 验证边界
for (const r of replacements) {
    const s0 = r.start - 1;
    const e0 = r.end - 1;
    const startLine = lines[s0];
    const endLine = lines[e0];
    if (!new RegExp(`^\\s+(async\\s+)?${r.name}\\s*\\(`).test(startLine)) {
        throw new Error(`${r.name}: expected start (line ${r.start}) to be method declaration, got: ${startLine}`);
    }
    if (endLine.trim() !== '') {
        throw new Error(`${r.name}: expected end (line ${r.end}) to be blank, got: ${endLine}`);
    }
    console.log(`  Verify ${r.name}: [${r.start}..${r.end}], ${e0 - s0 + 1} lines, new=${r.newCode.split('\r\n').length} lines`);
}

// 从后向前 splice
replacements.sort((a, b) => b.start - a.start);
for (const r of replacements) {
    const s0 = r.start - 1;
    const count = r.end - r.start + 1;
    const newLines = r.newCode.split('\r\n');
    lines.splice(s0, count, ...newLines);
    console.log(`  Replaced ${r.name}: ${count} lines → ${newLines.length} lines`);
}

const newContent = lines.join('\r\n');
fs.writeFileSync(path, newContent, 'utf-8');
console.log(`\nOriginal: ${content.length} bytes, New: ${newContent.length} bytes, Delta: ${newContent.length - content.length} bytes`);
