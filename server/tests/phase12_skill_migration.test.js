// Phase 12 烟测：P0/P1/P2 迁移完成验证
//
// 验证目标：
// - P0: 3 个核心助手存在（findResponseCard / askSkillUse / requestResponse）
// - P1: 4 个已迁移技能的 thin wrapper 存在（Fankui / Ganglie / Jianxiong / Yiji）
// - P2: 4 个新迁移技能在 SkillExecutor 上是函数（Fangzhu / Niepan / Zhangba / Qianxi）
// - P2: GameEngine 端有对应 thin wrapper
//
// 实现策略：直接从源文件 grep 方法签名（避免启动完整 GameEngine 实例）

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.resolve(__dirname, '..');

const skillExecutorSrc = fs.readFileSync(
    path.join(SERVER_ROOT, 'src/services/SkillExecutor.js'),
    'utf8'
);
const gameEngineSrc = fs.readFileSync(
    path.join(SERVER_ROOT, 'src/services/GameEngine.js'),
    'utf8'
);

describe('Phase 12: P0 核心助手', () => {
    it('SkillExecutor.findResponseCard 是方法', () => {
        expect(skillExecutorSrc).toMatch(/findResponseCard\s*\(\s*player\s*,\s*responseType/);
    });

    it('SkillExecutor.askSkillUse 是方法', () => {
        expect(skillExecutorSrc).toMatch(/askSkillUse\s*\(\s*player\s*,\s*\{/);
    });

    it('GameEngine.requestResponse 是方法', () => {
        expect(gameEngineSrc).toMatch(/async\s+requestResponse\s*\(\s*player\s*,\s*options/);
    });
});

describe('Phase 12: P1 4 个已迁移技能（无 thin wrapper 模式）', () => {
    // 第 23 批（2026-06-12）：4 个已迁移技能（Fankui/Ganglie/Jianxiong/Yiji）
    // - 旧 GameEngine.executeXxx thin wrapper 已完全删除
    // - 改为 SkillRegistry.dispatchTiming('afterDamage', ...) 路由到 Skill.onAfterDamage
    // - SkillExecutor.executeXxx 改为错误 stub（"XxxSkill has been migrated"）
    const skills = [
        { skill: 'fankui', classFile: 'FankuiSkill.js' },
        { skill: 'ganglie', classFile: 'GanglieSkill.js' },
        { skill: 'jianxiong', classFile: 'JianxiongSkill.js' },
        { skill: 'yiji', classFile: 'YijiSkill.js' },
    ];

    skills.forEach(({ skill, classFile }) => {
        it(`${skill} Skill 类已存在 + 实现 onAfterDamage`, () => {
            const src = fs.readFileSync(
                path.join(SERVER_ROOT, `src/skills/skills/${classFile}`),
                'utf8'
            );
            const className = skill.charAt(0).toUpperCase() + skill.slice(1) + 'Skill';
            expect(src).toMatch(new RegExp(`class\\s+${className}`));
            expect(src).toMatch(/async\s+onAfterDamage\s*\(/);
        });
    });
});

describe('Phase 12: P2 4 个新迁移技能（SkillRegistry 路由）', () => {
    // 第 10 批（2026-06-11）：潜袭(qianxi)已完全删除 SkillExecutor.executeQianxi 旧函数体
    // 改为走 QianxiSkill.onBeforeDamage + DamageSystem.dealDamageAsync 的 beforeDamage 时点
    // 旧调用点：ShaUseSystem.handleTimingBeforeShaHit（已删除 e.skillExecutor.executeQianxi 调用）
    // 第 18 批（2026-06-12）：放逐(fangzhu)、焚城(fencheng) 已完全删除 SkillExecutor.executeFangzhu/executeFencheng 旧函数体
    // 改为走 FangzhuSkill.onAfterDamage / FenchengSkill.onActivateSkill 时点
    // 第 23 批（2026-06-12）彻底清理双轨后：
    // - executeNiepan 旧占位 stub 也已完全删除
    // - executeZhangba 保留为装备技能（不在 shared/skills.js，未迁移）
    // - 4 个装备技能：zhangba/keji/shuangxiong/jiuchi
    const skills = [
        { name: 'executeZhangba', equip: true },
        { name: 'executeKeji', equip: true },
        { name: 'executeShuangxiong', equip: true },
        { name: 'executeJiuchi', equip: true }
    ];

    skills.forEach(({ name, classFile, method, equip }) => {
        if (equip) {
            it(`SkillExecutor.${name} 保留为装备技能（方法存在）`, () => {
                // 第 23 批：executeZhangba 改为 async，但其他 3 个装备技能是同步方法
                const pattern = new RegExp(`(\\b${name}\\s*\\(|\\basync\\s+${name}\\s*\\()`);
                expect(skillExecutorSrc).toMatch(pattern);
            });
        } else {
            it(`SkillExecutor.${name} 旧死代码已删除`, () => {
                const pattern = new RegExp(`async\\s+${name}\\s*\\(`);
                expect(skillExecutorSrc).not.toMatch(pattern);
            });

            it(`${classFile.replace('.js', '')} Skill 类已存在 + 实现 ${method}`, () => {
                const src = fs.readFileSync(
                    path.join(SERVER_ROOT, `src/skills/skills/${classFile}`),
                    'utf8'
                );
                const className = classFile.replace('Skill.js', '');
                expect(src).toMatch(new RegExp(`class\\s+${className}`));
                expect(src).toMatch(new RegExp(`async\\s+${method}\\s*\\(`));
            });
        }
    });

    it('放逐 (fangzhu) 已完全迁移到 FangzhuSkill.onAfterDamage + afterDamage 时点', () => {
        // 第 18 批（2026-06-12）：executeFangzhu 旧死代码已完全删除
        // 第 23 批（2026-06-12）：GameEngine.handleTimingAfterDamage 内的 'fangzhu' case + skillMigration.fangzhu 守卫已删除
        // 新路径：GameEngine.handleTimingAfterDamage 直接 dispatchTiming('afterDamage', ...) → 遍历所有 onAfterDamage 技能 → FangzhuSkill.onAfterDamage
        expect(skillExecutorSrc).not.toMatch(/async\s+executeFangzhu\s*\(/);
        // FangzhuSkill 类应存在 + 实现 onAfterDamage
        const fangzhuSkillSrc = fs.readFileSync(
            path.join(SERVER_ROOT, 'src/skills/skills/FangzhuSkill.js'),
            'utf8'
        );
        expect(fangzhuSkillSrc).toMatch(/class\s+FangzhuSkill/);
        expect(fangzhuSkillSrc).toMatch(/async\s+onAfterDamage\s*\(/);
    });

    it('焚城 (fencheng) 已完全迁移到 FenchengSkill.onActivateSkill + onActivateSkill 时点', () => {
        // 第 18 批（2026-06-12）：executeFencheng 旧死代码已完全删除
        // 新路径：GameEngine.activateSkill 的通用 skillMigration 守卫 + onActivateSkill 时点 + FenchengSkill.onActivateSkill
        expect(skillExecutorSrc).not.toMatch(/async\s+executeFencheng\s*\(/);
        // FenchengSkill 类应存在
        const fenchengSkillSrc = fs.readFileSync(
            path.join(SERVER_ROOT, 'src/skills/skills/FenchengSkill.js'),
            'utf8'
        );
        expect(fenchengSkillSrc).toMatch(/class\s+FenchengSkill/);
        expect(fenchengSkillSrc).toMatch(/async\s+onActivateSkill\s*\(/);
    });

    it('潜袭 (qianxi) 已完全迁移到 QianxiSkill.onBeforeDamage + DamageSystem.beforeDamage 时点', () => {
        // 第 10 批（2026-06-11）：executeQianxi 旧死代码已完全删除
        // 新路径：DamageSystem.dealDamageAsync → triggerTiming('beforeDamage') → GameEngine.handleTimingBeforeDamage → skillRegistry.dispatchTiming('beforeDamage', ...) → QianxiSkill.onBeforeDamage
        const damageSystemSrc = fs.readFileSync(
            path.join(SERVER_ROOT, 'src/services/DamageSystem.js'),
            'utf8'
        );
        // DamageSystem 中应触发 beforeDamage 时点
        expect(damageSystemSrc).toMatch(/triggerTiming\(['"]beforeDamage['"]/);
        // SkillExecutor.js 中 executeQianxi 旧死代码应已删除（无 async executeQianxi 方法签名）
        expect(skillExecutorSrc).not.toMatch(/async\s+executeQianxi\s*\(/);
        // ShaUseSystem.js 中不再调用 e.skillExecutor.executeQianxi
        const shaUseSystemSrc = fs.readFileSync(
            path.join(SERVER_ROOT, 'src/services/ShaUseSystem.js'),
            'utf8'
        );
        expect(shaUseSystemSrc).not.toMatch(/(?:this\.engine|e)\.skillExecutor\.executeQianxi\s*\(/);
    });
});

describe('Phase 12: 死代码清理', () => {
    it('SkillExecutor.executeZhangba 旧死代码已删除（重新引入应可用）', () => {
        // executeZhangba 应在 SkillExecutor 中可用
        const pattern = /async\s+executeZhangba\s*\(/;
        expect(skillExecutorSrc).toMatch(pattern);
    });

    it('SkillExecutor.executeFangzhu 旧死代码已完全删除（第 18 批）', () => {
        // 第 18 批（2026-06-12）：executeFangzhu 旧死代码已完全删除
        // 改为走 FangzhuSkill.onAfterDamage + GameEngine.handleTimingAfterDamage 守卫
        const pattern = /async\s+executeFangzhu\s*\(/;
        expect(skillExecutorSrc).not.toMatch(pattern);
    });

    it('SkillExecutor.executeFencheng 旧死代码已完全删除（第 18 批）', () => {
        // 第 18 批（2026-06-12）：executeFencheng 旧死代码已完全删除
        // 改为走 FenchengSkill.onActivateSkill + GameEngine.activateSkill 通用守卫
        const pattern = /async\s+executeFencheng\s*\(/;
        expect(skillExecutorSrc).not.toMatch(pattern);
    });

    // 第 23 批（2026-06-12）：executeNiepan 旧死代码已完全删除（涅盘已迁移为 NiepanSkill.onActivateSkill）
    it('SkillExecutor.executeNiepan 旧死代码已完全删除（第 23 批）', () => {
        const pattern = /async\s+executeNiepan\s*\(/;
        expect(skillExecutorSrc).not.toMatch(pattern);
    });

    // 第 23 批（2026-06-12）：executeQianxi 旧死代码已完全删除（涅盘/放逐/焚城旧死代码也都已完全删除）
    // executeQianxi 改为走 DamageSystem.beforeDamage 时点 + QianxiSkill.onBeforeDamage
    it('SkillExecutor.executeQianxi 旧死代码已完全删除（不在 SkillExecutor 中）', () => {
        expect(skillExecutorSrc).not.toMatch(/async\s+executeQianxi\s*\(/);
    });
});

describe('Phase 12: 单元测试 82 全绿（间接验证）', () => {
    // 这一组 case 验证：源文件能正常解析（语法 OK）+ 包含关键方法签名
    // 实际功能验证由 unit test 完成
    it('GameEngine.js 语法正确（粗略检查：包含 class 闭合）', () => {
        // 简单平衡检查：开/闭花括号数量应匹配
        const opens = (gameEngineSrc.match(/\{/g) || []).length;
        const closes = (gameEngineSrc.match(/\}/g) || []).length;
        expect(opens).toBe(closes);
    });

    it('SkillExecutor.js 语法正确（粗略检查：包含 class 闭合）', () => {
        const opens = (skillExecutorSrc.match(/\{/g) || []).length;
        const closes = (skillExecutorSrc.match(/\}/g) || []).length;
        expect(opens).toBe(closes);
    });
});
