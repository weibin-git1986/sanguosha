// 阶段 6 烟测：动画系统重构（2026-06-07）
// 覆盖：
// 1) showSkillEffect 读 skipAnimation 字段（BUG 修复）
// 2) handleRemoteChainBind 写 chained 字段（BUG 修复）
// 3) AnimationManager 瘦身：只保留骨架（waitForQueueEmpty / aiActionDelay / queue）
// 4) SkillAnimationManager 瘦身：删除队列/状态机/未调用方法
// 5) Game.js / Game_check.js 删 else if (this.animationManager) fallback

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

describe('阶段 6 动画系统重构', () => {
    // =====================================================================
    // 1) showSkillEffect 读 skipAnimation 字段（BUG 修复：翻面/天义）
    // =====================================================================
    describe('showSkillEffect 修 BUG', () => {
        it('Game.js showSkillEffect 开头有 skipAnimation 早退', () => {
            const code = read('js/core/Game.js');
            // 在 showSkillEffect 函数开头附近查找
            const fnMatch = code.match(/showSkillEffect\(player, skillName, options = \{\}\) \{[\s\S]{0,200}/);
            expect(fnMatch).toBeTruthy();
            expect(fnMatch[0]).toContain('if (options.skipAnimation) return');
        });

        it('Game.js showSkillEffect 简化了 useNewAnimation 判断', () => {
            const code = read('js/core/Game.js');
            // 不应再读 useNewAnimation
            expect(code.includes('options.useNewAnimation')).toBe(false);
        });

        it('Game_check.js 同步修复', () => {
            const code = read('js/core/Game_check.js');
            const fnMatch = code.match(/showSkillEffect\(player, skillName, options = \{\}\) \{[\s\S]{0,200}/);
            expect(fnMatch).toBeTruthy();
            expect(fnMatch[0]).toContain('if (options.skipAnimation) return');
        });
    });

    // =====================================================================
    // 2) handleRemoteChainBind 写 chained 字段（BUG 修复）
    // =====================================================================
    describe('handleRemoteChainBind 修 BUG', () => {
        it('Game.js handleRemoteChainBind 写 chained 而非 isChained', () => {
            const code = read('js/core/Game.js');
            const fnMatch = code.match(/handleRemoteChainBind\(data\) \{[\s\S]{0,500}/);
            expect(fnMatch).toBeTruthy();
            expect(fnMatch[0]).toContain('player.chained = true');
            expect(fnMatch[0]).not.toContain('player.isChained');
        });

        it('Game.js handleRemoteChainUnbind 仍写 chained', () => {
            const code = read('js/core/Game.js');
            const fnMatch = code.match(/handleRemoteChainUnbind\(data\) \{[\s\S]{0,300}/);
            expect(fnMatch).toBeTruthy();
            expect(fnMatch[0]).toContain('player.chained = false');
        });

        it('Game_check.js 同步修复', () => {
            const code = read('js/core/Game_check.js');
            const fnMatch = code.match(/handleRemoteChainBind\(data\) \{[\s\S]{0,500}/);
            expect(fnMatch).toBeTruthy();
            expect(fnMatch[0]).toContain('player.chained = true');
            expect(fnMatch[0]).not.toContain('player.isChained');
        });

        it('全代码库 0 处 isChained = 写入', () => {
            const code = read('js/core/Game.js') + read('js/core/Game_check.js');
            const matches = code.match(/\.isChained\s*=\s*(true|false)/g) || [];
            expect(matches).toHaveLength(0);
        });
    });

    // =====================================================================
    // 3) AnimationManager 瘦身
    // =====================================================================
    describe('AnimationManager 瘦身', () => {
        const code = read('js/managers/AnimationManager.js');

        it('保留 waitForQueueEmpty 方法（7 处真实 caller）', () => {
            expect(code).toMatch(/async waitForQueueEmpty\(/);
        });

        it('保留 aiActionDelay 字段（从 ANIMATION_CONFIG 读取，避免硬编码）', () => {
            // 支持两种形式：直接数字字面量（旧）或从 ANIMATION_CONFIG 读取（新，单一真相源）
            expect(code).toMatch(/this\.aiActionDelay\s*=\s*(\d+|\(typeof\s+ANIMATION_CONFIG)/);
        });

        it('保留 animationQueue / isPlaying / pauseCallbacks 骨架', () => {
            expect(code).toMatch(/this\.animationQueue\s*=\s*\[\]/);
            expect(code).toMatch(/this\.isPlaying\s*=\s*false/);
            expect(code).toMatch(/this\.pauseCallbacks\s*=\s*\[\]/);
        });

        it('删除 playAnimation dispatch 方法（已废弃）', () => {
            expect(code).not.toMatch(/playAnimation\s*\(\s*type/);
            expect(code).not.toMatch(/case 'cardFly'/);
            expect(code).not.toMatch(/case 'pindian'/);
            expect(code).not.toMatch(/case 'revealHero'/);
        });

        it('删除 pause / resume / setAIActionDelay / clearQueue', () => {
            expect(code).not.toMatch(/^\s*pause\s*\(\s*\)/m);
            expect(code).not.toMatch(/^\s*resume\s*\(\s*\)/m);
            expect(code).not.toMatch(/setAIActionDelay/);
            expect(code).not.toMatch(/clearQueue/);
        });
    });

    // =====================================================================
    // 4) SkillAnimationManager 瘦身
    // =====================================================================
    describe('SkillAnimationManager 瘦身', () => {
        const code = read('js/managers/SkillAnimationManager.js');

        it('删除 config 字段引用（已硬编码为 2000）', () => {
            expect(code).not.toMatch(/this\.config\.activeSkillDuration/);
        });

        it('删除 states 字段引用（已硬编码为 idle）', () => {
            expect(code).not.toMatch(/this\.states\.IDLE/);
        });

        it('删除 config + states 字段定义', () => {
            // 应该保留 recentAnimations
            expect(code).toMatch(/this\.recentAnimations\s*=\s*new Map\(\)/);
            // 不应该有 config 字段
            expect(code).not.toMatch(/this\.config\s*=\s*\{/);
            // 不应该有 states 字段
            expect(code).not.toMatch(/this\.states\s*=\s*\{/);
        });

        it('删除 playSkillAnimation 队列版', () => {
            // 队列版的特征：返回 new Promise + 推入 animationQueue
            expect(code).not.toMatch(/this\.animationQueue\.push/);
            expect(code).not.toMatch(/this\.processQueue\(\)/);
        });

        it('删除 processQueue 状态机', () => {
            expect(code).not.toMatch(/async processQueue\(/);
        });

        it('删除 setSkillTargets / onAnimationComplete', () => {
            expect(code).not.toMatch(/setSkillTargets\(/);
            expect(code).not.toMatch(/onAnimationComplete\(/);
        });

        it('删除 callbacks Map 字段', () => {
            expect(code).not.toMatch(/this\.callbacks\s*=\s*new Map\(\)/);
        });

        it('删除 playPassiveSkillAnimation / playLockedSkillAnimation', () => {
            expect(code).not.toMatch(/async playPassiveSkillAnimation\(/);
            expect(code).not.toMatch(/async playLockedSkillAnimation\(/);
        });

        it('删除 pause / resume / stop / updateConfig / getConfig', () => {
            expect(code).not.toMatch(/^\s*pause\s*\(\s*\)/m);
            expect(code).not.toMatch(/^\s*resume\s*\(\s*\)/m);
            expect(code).not.toMatch(/^\s*stop\s*\(\s*\)/m);
            expect(code).not.toMatch(/updateConfig\(/);
            expect(code).not.toMatch(/getConfig\s*\(\s*\)/);
        });

        it('保留 playSkillAnimationImmediate（唯一入口）', () => {
            expect(code).toMatch(/playSkillAnimationImmediate\(/);
        });

        it('保留 playActiveSkillAnimation（唯一被 executeAnimation 调用）', () => {
            expect(code).toMatch(/async playActiveSkillAnimation\(/);
        });

        it('保留 playRevealHeroAnimation / playTeamFormationAnimation', () => {
            expect(code).toMatch(/playRevealHeroAnimation\(/);
            expect(code).toMatch(/playTeamFormationAnimation\(/);
        });

        it('executeAnimation 不再 switch（统一走 active）', () => {
            // 不应该有 switch case
            expect(code).not.toMatch(/switch\s*\(\s*animation\.animationType/);
            // 应该直接调 playActiveSkillAnimation
            expect(code).toMatch(/await this\.playActiveSkillAnimation\(animation\)/);
        });
    });

    // =====================================================================
    // 5) Game.js / Game_check.js 删 else if (this.animationManager) fallback
    // =====================================================================
    describe('Game.js / Game_check.js 删 fallback', () => {
        it('Game.js 删除了 playRevealHeroAnimation 的 else if', () => {
            const code = read('js/core/Game.js');
            // 在 playRevealHeroAnimation 函数内不应该再有 else if (this.animationManager)
            const fnMatch = code.match(/async playRevealHeroAnimation\(player, hero, heroType\) \{[\s\S]*?await this\.skillAnimationManager\.playRevealHeroAnimation[\s\S]*?\}\n    \}/);
            expect(fnMatch).toBeTruthy();
            expect(fnMatch[0]).not.toContain('else if (this.animationManager)');
        });

        it('Game.js playTeamFormationAnimation 已无 else if', () => {
            const code = read('js/core/Game.js');
            const fnMatch = code.match(/async playTeamFormationAnimation\(teams\) \{[\s\S]*?await this\.skillAnimationManager\.playTeamFormationAnimation[\s\S]*?\}\n    \}/);
            expect(fnMatch).toBeTruthy();
            expect(fnMatch[0]).not.toContain('else if (this.animationManager)');
        });

        it('Game_check.js 同步删除', () => {
            const code = read('js/core/Game_check.js');
            const fnMatch = code.match(/async playRevealHeroAnimation\(player, hero, heroType\) \{[\s\S]*?await this\.skillAnimationManager\.playRevealHeroAnimation[\s\S]*?\}\n    \}/);
            expect(fnMatch).toBeTruthy();
            expect(fnMatch[0]).not.toContain('else if (this.animationManager)');
        });
    });

    // =====================================================================
    // 6) 行数变化（防止新增代码偷偷加回来）
    // =====================================================================
    describe('行数变化', () => {
        it('AnimationManager.js 缩减到 50 行内（222 → 45）', () => {
            const lines = read('js/managers/AnimationManager.js').split(/\r?\n/).length - 1;
            expect(lines).toBeLessThan(50);
        });

        it('SkillAnimationManager.js 行数控制（~1034 phase6-8 + ~424 phase10 + ~155 phase11 + ~117 phase12 + ~117 phase13 = ~1847）', () => {
            const lines = read('js/managers/SkillAnimationManager.js').split(/\r?\n/).length - 1;
            expect(lines).toBeLessThan(1900);
        });
    });
});
