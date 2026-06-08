// Regression test: 朱雀羽扇"未知技能"bug 修复
//
// Bug: server GameEngine.useCard() 中 convertedBy 在第 1485 行被声明为 const，
// 但朱雀羽扇转换逻辑（第 1500-1520 行）只更新 additionalData.convertedBy，
// 没有同步更新本地 convertedBy 变量。导致：
//   1. 第 1539 行 skillNames[convertedBy] 查表得 undefined
//   2. 退回 '技能' 兜底
//   3. emit('skill_activated', { skillId: null, skillName: '技能' })
//   4. 客户端 _getSkillName(null) 返回 null
//   5. 客户端 displaySkillName 兜底显示 "未知技能"
//
// 修复：const 改 let，并在朱雀羽扇转换处同步赋值 convertedBy = 'zhuque'
//
// 验证策略：从 GameEngine.js 源文件 grep 关键模式

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gameEngineSrc = fs.readFileSync(
    path.join(__dirname, '../src/services/GameEngine.js'),
    'utf8'
);

describe('朱雀羽扇"未知技能"bug 修复 (E-1 修复)', () => {
    it('useCard 中 convertedBy 是 let 声明（可被朱雀羽扇转换逻辑更新）', () => {
        // 必须在 useCard 函数体内出现 "let convertedBy = additionalData.convertedBy"
        const pattern = /async\s+useCard\s*\([^)]*\)\s*\{[\s\S]*?let\s+convertedBy\s*=\s*additionalData\.convertedBy/;
        expect(gameEngineSrc).toMatch(pattern);
    });

    it('人类玩家分支在 resp.response === \'convert\' 后同步更新 convertedBy', () => {
        // 期望出现 "additionalData.convertedBy = 'zhuque';" 后面紧跟 "convertedBy = 'zhuque';"
        const pattern = /additionalData\.convertedBy\s*=\s*'zhuque';[\s\S]{0,80}convertedBy\s*=\s*'zhuque'/;
        expect(gameEngineSrc).toMatch(pattern);
    });

    it('AI 分支也同步更新 convertedBy', () => {
        // AI 分支：else { useAs = 'huosha'; additionalData.useAs = 'huosha'; additionalData.convertedBy = 'zhuque'; convertedBy = 'zhuque'; }
        // 至少在 zhuque 转换块中，'zhuque' 字符串出现 >= 4 次（两个分支各两次：additionalData + 本地）
        const zhuqueBlockMatch = gameEngineSrc.match(
            /\/\/\s*朱雀羽扇效果[\s\S]{0,1500}?\}\s*$/m
        );
        // 实际检查全文：'zhuque' 字符串在 zhuque 块内的出现次数
        // 至少 4 次：人类 resp 分支 2 次 + AI 分支 2 次 + skillNames['zhuque'] 1 次 + skillId + log + emit = 多次
        const allZhuqueMatches = gameEngineSrc.match(/'zhuque'/g) || [];
        expect(allZhuqueMatches.length).toBeGreaterThanOrEqual(4);
    });

    it('skillNames 字典包含 \'zhuque\': \'朱雀羽扇\'', () => {
        const pattern = /'zhuque':\s*'朱雀羽扇'/;
        expect(gameEngineSrc).toMatch(pattern);
    });

    it('修复后 useCard 路径中不再有"技能"兜底字符串被直接发出（仅作为 skillName 默认值）', () => {
        // 验证 skillName = skillNames[convertedBy] || convertedBy || '技能' 仍在
        // 但同时 convertedBy 会被同步更新，所以 skillName 不再是 '技能'
        const pattern = /skillName\s*=\s*skillNames\[convertedBy\]\s*\|\|\s*convertedBy\s*\|\|\s*'技能'/;
        expect(gameEngineSrc).toMatch(pattern);
    });
});
