// 阶段 9 烟测 B：ANIMATION_CONFIG + SKILL_ID_TO_NAME 共享常量抽离（2026-06-07）
// 覆盖：
// 1) js/config/animation-constants.js 存在，导出 ANIMATION_CONFIG，字段完整
// 2) js/config/skill-id-map.js 存在，导出 SKILL_ID_TO_NAME + resolveSkillName
// 3) index.html 引入两个新文件
// 4) SkillAnimationManager.js 关键方法（playActiveSkillAnimation / playJudgeAnimation /
//    playPindian / showPindianResult / playRevealHero）不再硬编码 2000/1500/2500/500/800，
//    改用 ANIMATION_CONFIG
// 5) GameUI.js animateCardFlyFromTo 飞牌淡出用 ANIMATION_CONFIG
// 6) SkillAIAdapter.js hasSkill 不再含内联 skillNameMap，改用 SKILL_ID_TO_NAME

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

describe('阶段 9 共享常量抽离', () => {
    // =====================================================================
    // 1) animation-constants.js 文件
    // =====================================================================
    describe('js/config/animation-constants.js', () => {
        const code = read('js/config/animation-constants.js');

        it('文件存在且含 ANIMATION_CONFIG', () => {
            expect(code).toContain('const ANIMATION_CONFIG');
        });

        it('ANIMATION_CONFIG 是单一对象', () => {
            // 关键字段
            const fields = [
                'ACTIVE_SKILL_DURATION',
                'PASSIVE_SKILL_DURATION',
                'LOCKED_SKILL_DURATION',
                'JUDGE_FLIP_DELAY',
                'JUDGE_RESULT_DELAY',
                'JUDGE_CLEANUP_DELAY',
                'JUDGE_WARNING_DURATION',
                'PINDIAN_FLIP_DELAY',
                'PINDIAN_TOTAL_DURATION',
                'PINDIAN_RESULT_DURATION',
                'CARD_FLY_LAUNCH_DELAY',
                'CARD_FADE_OUT_DURATION',
                'REVEAL_HERO_DURATION',
                'REVEAL_GLOW_DELAY',
                'REVEAL_FLASH_DELAY',
                'REVEAL_FADE_OUT',
                'TIP_DURATION',
                'TIP_FADE_OUT',
                'DEDUP_WINDOW',
                'DELAY_AFTER_DRAW',
                'DELAY_AFTER_ACTION',
                'TRANSITION_FLY_CARD',
                'TRANSITION_REVEAL',
                'TRANSITION_FADE'
            ];
            for (const f of fields) {
                expect(code, `应含字段 ${f}`).toContain(`${f}:`);
            }
        });

        it('关键字段值正确（与原硬编码一致）', () => {
            expect(code).toMatch(/ACTIVE_SKILL_DURATION:\s*2000/);
            expect(code).toMatch(/JUDGE_RESULT_DELAY:\s*1500/);
            expect(code).toMatch(/JUDGE_CLEANUP_DELAY:\s*2500/);
            expect(code).toMatch(/JUDGE_FLIP_DELAY:\s*500/);
            expect(code).toMatch(/DEDUP_WINDOW:\s*1500/);
            expect(code).toMatch(/PINDIAN_TOTAL_DURATION:\s*2500/);
            expect(code).toMatch(/CARD_FADE_OUT_DURATION:\s*600/);
        });

        it('导出 module.exports 兼容 Node 测试', () => {
            expect(code).toContain('module.exports');
            expect(code).toContain('ANIMATION_CONFIG');
        });
    });

    // =====================================================================
    // 2) skill-id-map.js 文件
    // =====================================================================
    describe('js/config/skill-id-map.js', () => {
        const code = read('js/config/skill-id-map.js');

        it('文件存在且含 SKILL_ID_TO_NAME + resolveSkillName', () => {
            expect(code).toContain('const SKILL_ID_TO_NAME');
            expect(code).toContain('function resolveSkillName');
        });

        it('SKILL_ID_TO_NAME 9 个核心 id 都在', () => {
            const expected = [
                ['kongcheng', '空城'],
                ['qianxun', '谦逊'],
                ['wusheng', '武圣'],
                ['longdan', '龙胆'],
                ['paoxiao', '咆哮'],
                ['tieji', '铁骑'],
                ['wushuang', '无双'],
                ['qicai', '奇才'],
                ['mashu', '马术']
            ];
            for (const [id, name] of expected) {
                expect(code, `应含 ${id}: '${name}'`).toContain(`'${id}': '${name}'`);
            }
        });

        it('resolveSkillName 优先 SKILL_DATABASE，降级到 SKILL_ID_TO_NAME', () => {
            expect(code).toContain('typeof SKILL_DATABASE');
            expect(code).toContain('SKILL_ID_TO_NAME[skillId]');
        });

        it('导出 module.exports 兼容 Node 测试', () => {
            expect(code).toContain('module.exports');
            expect(code).toContain('SKILL_ID_TO_NAME');
            expect(code).toContain('resolveSkillName');
        });
    });

    // =====================================================================
    // 3) index.html 引入
    // =====================================================================
    describe('index.html 引入新配置', () => {
        const code = read('index.html');

        it('引入 animation-constants.js', () => {
            expect(code).toContain('js/config/animation-constants.js');
        });

        it('引入 skill-id-map.js', () => {
            expect(code).toContain('js/config/skill-id-map.js');
        });

        it('引入位置在 UIStyleConfig.js 之后（其他 config 之前）', () => {
            const idxA = code.indexOf('animation-constants.js');
            const idxB = code.indexOf('UIStyleConfig.js');
            const idxC = code.indexOf('skill-id-map.js');
            const idxD = code.indexOf('cards.js');
            expect(idxA).toBeGreaterThan(idxB);
            expect(idxC).toBeGreaterThan(idxB);
            expect(idxA).toBeLessThan(idxD);
            expect(idxC).toBeLessThan(idxD);
        });
    });

    // =====================================================================
    // 4) SkillAnimationManager.js 用 ANIMATION_CONFIG 替换硬编码
    // =====================================================================
    describe('SkillAnimationManager.js 替换验证', () => {
        const code = read('js/managers/SkillAnimationManager.js');

        it('dedupWindow 用 ANIMATION_CONFIG.DEDUP_WINDOW', () => {
            const m = code.match(/this\.dedupWindow\s*=[\s\S]{0,200};/);
            expect(m).toBeTruthy();
            expect(m[0]).toContain('ANIMATION_CONFIG.DEDUP_WINDOW');
        });

        it('ACTIVE_SKILL_DURATION 在 initSkillAnimation 默认值用 ANIMATION_CONFIG', () => {
            // 找 initSkillAnimation 内的 duration 赋值
            const m = code.match(/duration:\s*\(?typeof ANIMATION_CONFIG/);
            expect(m).toBeTruthy();
        });

        it('playActiveSkillAnimation 中 waitForAnimation 用 ANIMATION_CONFIG', () => {
            // 找 _activeDuration 局部变量
            expect(code).toContain('_activeDuration');
            expect(code).toMatch(/_activeDuration\s*=[\s\S]{0,100}ANIMATION_CONFIG\.ACTIVE_SKILL_DURATION/);
        });

        it('playPindian 翻牌延迟用 ANIMATION_CONFIG.PINDIAN_FLIP_DELAY', () => {
            expect(code).toContain('ANIMATION_CONFIG.PINDIAN_FLIP_DELAY');
        });

        it('playPindian 总时长用 ANIMATION_CONFIG.PINDIAN_TOTAL_DURATION', () => {
            expect(code).toContain('ANIMATION_CONFIG.PINDIAN_TOTAL_DURATION');
        });

        it('showPindianResult 结果展示用 ANIMATION_CONFIG.PINDIAN_RESULT_DURATION', () => {
            expect(code).toContain('ANIMATION_CONFIG.PINDIAN_RESULT_DURATION');
        });

        it('playJudgeAnimation defaults 用 ANIMATION_CONFIG', () => {
            expect(code).toContain('ANIMATION_CONFIG.JUDGE_FLIP_DELAY');
            expect(code).toContain('ANIMATION_CONFIG.JUDGE_RESULT_DELAY');
            expect(code).toContain('ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY');
            expect(code).toContain('ANIMATION_CONFIG.JUDGE_WARNING_DURATION');
        });

        it('亮将阶段用 ANIMATION_CONFIG.REVEAL_*', () => {
            expect(code).toContain('ANIMATION_CONFIG.REVEAL_GLOW_DELAY');
            expect(code).toContain('ANIMATION_CONFIG.REVEAL_FLASH_DELAY');
            expect(code).toContain('ANIMATION_CONFIG.REVEAL_FADE_OUT');
            expect(code).toContain('ANIMATION_CONFIG.REVEAL_HERO_DURATION');
        });

        it('playJudgeResultAnimation cleanup 用 ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY', () => {
            // 至少出现 2 次（JUDGE_CLEANUP_DELAY 用在 defaults + 末尾 cleanup）
            const matches = code.match(/ANIMATION_CONFIG\.JUDGE_CLEANUP_DELAY/g);
            expect(matches).toBeTruthy();
            expect(matches.length).toBeGreaterThanOrEqual(2);
        });
    });

    // =====================================================================
    // 5) SkillAnimationManager.js 飞牌用 ANIMATION_CONFIG
    //    2026-06-08 阶段 13 更新：飞牌 BUG 修复代码已迁入 SkillAnimationManager.playCardFlyFromToAnimation
    //    GameUI.animateCardFlyFromTo 改为 thin wrapper 委托
    // =====================================================================
    describe('SkillAnimationManager.playCardFlyFromToAnimation 替换验证', () => {
        const code = read('js/managers/SkillAnimationManager.js');
        const fn = code.match(/async playCardFlyFromToAnimation\([\s\S]*?\n    \}\n/);
        expect(fn).toBeTruthy();

        it('fadeOut 局部变量来自 ANIMATION_CONFIG.CARD_FADE_OUT_DURATION（降级到 600）', () => {
            expect(fn[0]).toMatch(/const\s+fadeOut\s*=\s*this\._anim\([\s\S]{0,100}CARD_FADE_OUT_DURATION[\s\S]{0,50}600/);
        });

        it('launchDelay 局部变量来自 ANIMATION_CONFIG.CARD_FLY_LAUNCH_DELAY（降级到 100）', () => {
            expect(fn[0]).toMatch(/const\s+launchDelay\s*=\s*this\._anim\([\s\S]{0,100}CARD_FLY_LAUNCH_DELAY[\s\S]{0,50}100/);
        });
    });

    // =====================================================================
    // 6) SkillAIAdapter.js hasSkill 用 SKILL_ID_TO_NAME
    // =====================================================================
    describe('SkillAIAdapter.js hasSkill 替换验证', () => {
        const code = read('js/ai/SkillAIAdapter.js');
        const fn = code.match(/hasSkill\(skillId\) \{[\s\S]*?\n    \}/);
        expect(fn).toBeTruthy();

        it('hasSkill 中无内联 skillNameMap 对象', () => {
            expect(fn[0]).not.toContain("'kongcheng': '空城'");
            expect(fn[0]).not.toContain("'wusheng': '武圣'");
        });

        it('hasSkill 中用 SKILL_ID_TO_NAME / resolveSkillName', () => {
            expect(fn[0]).toContain('SKILL_ID_TO_NAME');
            expect(fn[0]).toContain('resolveSkillName');
        });
    });
});
