// Regression test: 朱雀羽扇"未知技能"bug 修复 + P1 完成版迁移验证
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
// 修复（E-1 修复）：const 改 let，并在朱雀羽扇转换处同步赋值 convertedBy = 'zhuque'
//
// 第 25 批 P1 完成版（2026-06-13）— 朱雀羽扇完全类化：
//   - useCard 改为 dispatchTiming('useShaConvert', ctx, player)
//   - ZhuqueSkill.onUseShaConvert 处理实际转化逻辑
//   - useCard 仅负责同步 zhuqueCtx → useAs/additionalData/convertedBy
//
// 验证策略：从 GameEngine.js + ZhuqueSkill.js 源文件 grep 关键模式

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gameEngineSrc = fs.readFileSync(
    path.join(__dirname, '../src/services/GameEngine.js'),
    'utf8'
);
const zhuqueSkillSrc = fs.readFileSync(
    path.join(__dirname, '../src/skills/equipment/ZhuqueSkill.js'),
    'utf8'
);

describe('朱雀羽扇"未知技能"bug 修复 (E-1 修复) + P1 完成版迁移（2026-06-13）', () => {
    it('useCard 中 convertedBy 是 let 声明（可被朱雀羽扇转换逻辑更新）', () => {
        // 必须在 useCard 函数体内出现 "let convertedBy = additionalData.convertedBy"
        const pattern = /async\s+useCard\s*\([^)]*\)\s*\{[\s\S]*?let\s+convertedBy\s*=\s*additionalData\.convertedBy/;
        expect(gameEngineSrc).toMatch(pattern);
    });

    it('P1 完成版：useCard 改为 dispatchTiming("useShaConvert") 调用 ZhuqueSkill', () => {
        // useCard 中必须出现 dispatchTiming('useShaConvert', ...) 调用
        // 修复（2026-07-21）：useCard 函数体随 Bug 1 修复新增注释后超过 5000 字符，放宽到 10000
        const pattern = /useCard\s*\([^)]*\)\s*\{[\s\S]{0,10000}dispatchTiming\(\s*['"]useShaConvert['"]/;
        expect(gameEngineSrc).toMatch(pattern);
    });

    it('P1 完成版：convertedBy 通过 zhuqueCtx.convertedBy 同步到局部变量', () => {
        // 期望出现 "additionalData.convertedBy = zhuqueCtx.convertedBy;" 后面紧跟 "convertedBy = zhuqueCtx.convertedBy;"
        const pattern = /additionalData\.convertedBy\s*=\s*zhuqueCtx\.convertedBy;[\s\S]{0,80}convertedBy\s*=\s*zhuqueCtx\.convertedBy/;
        expect(gameEngineSrc).toMatch(pattern);
    });

    it('P1 完成版：ZhuqueSkill.onUseShaConvert 实现转化逻辑', () => {
        // ZhuqueSkill.js 必须有 onUseShaConvert 方法
        expect(zhuqueSkillSrc).toMatch(/async\s+onUseShaConvert\s*\(/);
        // AI 分支：直接设置 ctx.zhuqueConverted = true
        expect(zhuqueSkillSrc).toMatch(/ctx\.zhuqueConverted\s*=\s*true/);
        // useAs 设置为 'huosha'
        expect(zhuqueSkillSrc).toMatch(/ctx\.useAs\s*=\s*'huosha'/);
    });

    it('_getSkillName 动态从 skillRegistry 解析技能名（取代硬编码 skillNames 字典，符合"不硬编码"原则）', () => {
        // 重构（2026-07-XX）：原硬编码 skillNames = { 'zhuque': '朱雀羽扇' } 字典已移除，
        //   改为 _getSkillName(skillId) 通过 skillRegistry.get(skillId)?.name 动态解析。
        //   行为等价：当 convertedBy='zhuque' 时，_getSkillName 从 registry 取 '朱雀羽扇'。
        // 验证 _getSkillName 方法已定义且走 skillRegistry 动态查询
        expect(gameEngineSrc).toMatch(/_getSkillName\s*\(\s*skillId\s*\)\s*\{/);
        expect(gameEngineSrc).toMatch(/skillRegistry\?\.get\?\.\(\s*skillId\s*\)/);
        // 确保硬编码 skillNames 字典已彻底移除（不再回归）
        expect(gameEngineSrc).not.toMatch(/const\s+skillNames\s*=\s*\{[^}]*'zhuque'/);
    });

    it('修复后 useCard 路径中不再有"技能"兜底字符串被直接发出（仅作为 skillName 默认值）', () => {
        // 重构后：skillName = this._getSkillName(convertedBy) || convertedBy || '技能'
        // _getSkillName 通过 skillRegistry 动态解析 convertedBy → 技能名（如 'zhuque' → '朱雀羽扇'）
        // convertedBy 会被朱雀羽扇转换逻辑同步更新，所以 skillName 不再是 '技能'
        const pattern = /skillName\s*=\s*this\._getSkillName\(convertedBy\)\s*\|\|\s*convertedBy\s*\|\|\s*'技能'/;
        expect(gameEngineSrc).toMatch(pattern);
    });
});
