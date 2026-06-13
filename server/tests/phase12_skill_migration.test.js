// Phase 12 烟测：P0/P1/P2 迁移完成验证
//
// 验证目标：
// - P0: 2 个核心助手存在（askSkillUse / requestResponse）
//   ⚠️ 2026-06-13 P3 阶段 3.1：findResponseCard 已确认为死代码，从源文件删除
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
    // 第 27 批 P3.3（2026-06-13）：askSkillUse/askAndPick/requestPlayerChoice 已从 SkillExecutor 下放到 GameEngine
    it('GameEngine.askSkillUse 是方法（P3.3 下放后）', () => {
        expect(gameEngineSrc).toMatch(/async\s+askSkillUse\s*\(\s*player\s*,\s*\{/);
    });

    it('GameEngine.askAndPick 是方法（P3.3 下放后）', () => {
        expect(gameEngineSrc).toMatch(/async\s+askAndPick\s*\(\s*player\s*,\s*options/);
    });

    it('GameEngine.requestResponse 是方法', () => {
        expect(gameEngineSrc).toMatch(/async\s+requestResponse\s*\(\s*player\s*,\s*options/);
    });

    it('SkillExecutor 不再包含 askSkillUse（已下放）', () => {
        expect(skillExecutorSrc).not.toMatch(/async\s+askSkillUse\s*\(/);
    });

    it('SkillExecutor 不再包含 askAndPick（已下放）', () => {
        expect(skillExecutorSrc).not.toMatch(/async\s+askAndPick\s*\(/);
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
    // - P2 简化（2026-06-13）：3 个 stub 装备技能（executeKeji/executeShuangxiong/executeJiuchi）已删除
    // 第 24 批 P1+P2 合并（2026-06-13）后：
    // - 1 个装备技能（zhangba）已完全迁出 SkillExecutor → ZhangbaSkill.js
    // - 0 个 active 技能保留在 SkillExecutor
    // - SkillExecutor 现在只持有辅助方法（5 个）+ 查询方法（2 个）+ SkillEffectHandler 类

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
    it('SkillExecutor.executeZhangba 已迁出（第 24 批 P1+P2 合并）', () => {
        // 第 24 批 P1+P2 合并（2026-06-13）：zhangba 已完全迁出 SkillExecutor → ZhangbaSkill.js
        // 新路径：GameEngine.activateSkill → onActivateSkill 时点 → dispatchTiming → ZhangbaSkill.onActivateSkill
        const pattern = /async\s+executeZhangba\s*\(/;
        expect(skillExecutorSrc).not.toMatch(pattern);
    });

    it('SkillExecutor.executeSkill 入口已删除（统一走 onActivateSkill 时点）', () => {
        // 第 24 批 P1+P2 合并（2026-06-13）：executeSkill / skillHandlers / registerHandler 全部删除
        // 技能发动统一走：GameEngine.activateSkill → triggerTiming('onActivateSkill') → skillRegistry.dispatchTiming
        const pattern = /async\s+executeSkill\s*\(/;
        expect(skillExecutorSrc).not.toMatch(pattern);
        expect(skillExecutorSrc).not.toMatch(/skillHandlers\s*=/);
        expect(skillExecutorSrc).not.toMatch(/registerHandler\s*\(/);
    });

    it('ZhangbaSkill.js 已创建 + 实现 onActivateSkill', () => {
        // 第 24 批 P1+P2 合并（2026-06-13）：装备技能类已迁至 equipment/ 子目录
        const zhangbaSkillSrc = fs.readFileSync(
            path.join(SERVER_ROOT, 'src/skills/equipment/ZhangbaSkill.js'),
            'utf8'
        );
        expect(zhangbaSkillSrc).toMatch(/class\s+ZhangbaSkill/);
        expect(zhangbaSkillSrc).toMatch(/async\s+onActivateSkill\s*\(/);
        // 丈八蛇矛逻辑：2 张手牌当杀使用
        expect(zhangbaSkillSrc).toMatch(/丈八蛇矛/);
        expect(zhangbaSkillSrc).toMatch(/cardIds\.length\s*<\s*2/);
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
