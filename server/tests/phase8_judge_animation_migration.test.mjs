// 阶段 8 烟测：判定动画统一到 SkillAnimationManager（2026-06-07）
// 覆盖：
// 1) playJudgeAnimation / playJudgeResultAnimation 已在 SkillAnimationManager.js 中实现
// 2) 6 个原方法均改为 thin wrapper 或调用统一入口:
//    - Game.js / Game_check.js: showJudgmentAnimation
//    - NetworkGameMixin.js: showJudgeAnimation / showJudgeResultAnimation
//    - Player.js: executeDingpin 内部不再直接 DOM
//    - SkillManager.js: executeQianxi / executeDingpin 内部不再直接 DOM
// 3) 6 个原方法中应找不到 `judge-animation-container` / `judge-card` 等 DOM 字符串
// 4) 2 个新方法在 class 内（紧邻 class 闭合前）

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

const DOM_MARKERS = [
    "document.getElementById('judge-animation-container')",
    "document.getElementById('judge-card')",
    "document.getElementById('judge-card-front')",
    "document.getElementById('judge-info')",
    "document.getElementById('judge-result')"
];

const hasAnyDom = (code) => DOM_MARKERS.some(m => code.includes(m));

describe('阶段 8 判定动画统一到 SkillAnimationManager', () => {
    // =====================================================================
    // 1) SkillAnimationManager 实现了 2 个判定动画方法
    // =====================================================================
    describe('SkillAnimationManager.js 2 方法实现', () => {
        it('playJudgeAnimation 方法存在且非空', () => {
            const code = read('js/managers/SkillAnimationManager.js');
            const re = /async playJudgeAnimation\([\s\S]*?\n    \}\n/;
            const m = code.match(re);
            expect(m).toBeTruthy();
            // 应有 setTimeout / judge-animation-container / renderCardFront
            expect(m[0]).toContain('setTimeout');
            expect(m[0]).toContain('judge-animation-container');
            expect(m[0]).toContain('renderCardFront');
            // 应有 options 解构
            expect(m[0]).toContain('judgeEffectName');
            expect(m[0]).toContain('showResult');
        });

        it('playJudgeResultAnimation 方法存在且非空', () => {
            const code = read('js/managers/SkillAnimationManager.js');
            const re = /async playJudgeResultAnimation\([\s\S]*?\n    \}\n/;
            const m = code.match(re);
            expect(m).toBeTruthy();
            expect(m[0]).toContain('setTimeout');
            expect(m[0]).toContain('judge-animation-container');
            expect(m[0]).toContain('effective');
        });

        it('2 方法都在 class 闭合的 } 之前', () => {
            const code = read('js/managers/SkillAnimationManager.js');
            const classCloseMatch = code.match(/^}\s*\n\s*if \(typeof module/m);
            expect(classCloseMatch).toBeTruthy();
            const classCloseIdx = classCloseMatch.index;

            for (const method of ['playJudgeAnimation', 'playJudgeResultAnimation']) {
                const re = new RegExp(`async ${method}\\(`, 'm');
                const m = code.match(re);
                expect(m).toBeTruthy();
                expect(m.index).toBeLessThan(classCloseIdx);
            }
        });
    });

    // =====================================================================
    // 2) Game.js / Game_check.js showJudgmentAnimation 是 thin wrapper
    // =====================================================================
    describe('showJudgmentAnimation 改为 thin wrapper', () => {
        for (const file of ['js/core/Game.js', 'js/core/Game_check.js']) {
            it(`${file} showJudgmentAnimation 委托到 playJudgeAnimation`, () => {
                const code = read(file);
                const re = /showJudgmentAnimation\(player, judgeCard, resultCard\) \{[\s\S]*?\n    \}/;
                const m = code.match(re);
                expect(m).toBeTruthy();
                // 必须调用 this.skillAnimationManager.playJudgeAnimation
                expect(m[0]).toContain('this.skillAnimationManager.playJudgeAnimation');
                // 不能有原实现痕迹
                expect(hasAnyDom(m[0])).toBe(false);
                expect(m[0]).not.toContain('setTimeout');
            });
        }
    });

    // =====================================================================
    // 3) NetworkGameMixin.js showJudgeAnimation / showJudgeResultAnimation 改为 thin wrapper
    // =====================================================================
    describe('NetworkGameMixin.js 2 方法改为 thin wrapper', () => {
        it('showJudgeAnimation 委托到 playJudgeAnimation', () => {
            const code = read('js/network/NetworkGameMixin.js');
            const re = /showJudgeAnimation\(player, judgeCard, resultCard, judgeEffectName = null\) \{[\s\S]*?\n    \}/;
            const m = code.match(re);
            expect(m).toBeTruthy();
            expect(m[0]).toContain('this.game.skillAnimationManager.playJudgeAnimation');
            expect(hasAnyDom(m[0])).toBe(false);
            expect(m[0]).not.toContain('setTimeout');
        });

        it('showJudgeResultAnimation 委托到 playJudgeResultAnimation', () => {
            const code = read('js/network/NetworkGameMixin.js');
            const re = /showJudgeResultAnimation\(player, card, effective, judgeEffectName = null\) \{[\s\S]*?\n    \}/;
            const m = code.match(re);
            expect(m).toBeTruthy();
            expect(m[0]).toContain('this.game.skillAnimationManager.playJudgeResultAnimation');
            expect(hasAnyDom(m[0])).toBe(false);
            expect(m[0]).not.toContain('setTimeout');
        });
    });

    // =====================================================================
    // 4) Player.js / SkillManager.js executeDingpin / executeQianxi 中直接 DOM 已删除
    // =====================================================================
    describe('直接 DOM 调用清理', () => {
        it('Player.js executeDingpin 中无直接 DOM', () => {
            const code = read('js/core/Player.js');
            // 找 executeDingpin 方法
            const m = code.match(/async executeDingpin\(skill\) \{[\s\S]*?\n    \}\n/);
            expect(m).toBeTruthy();
            // 不应直接查找 judge-* DOM
            expect(m[0]).not.toContain("getElementById('judge-");
            // 必须调用统一入口
            expect(m[0]).toContain('game.skillAnimationManager.playJudgeAnimation');
        });

        it('SkillManager.js executeQianxi 中无直接 DOM', () => {
            const code = read('js/managers/SkillManager.js');
            const m = code.match(/async executeQianxi\(game, source, target\) \{[\s\S]*?\n    \}\n/);
            expect(m).toBeTruthy();
            expect(m[0]).not.toContain("getElementById('judge-");
            expect(m[0]).toContain('this.game.skillAnimationManager.playJudgeAnimation');
        });

        it('SkillManager.js executeDingpin 中无直接 DOM', () => {
            const code = read('js/managers/SkillManager.js');
            const m = code.match(/async executeDingpin\(game, player, target, card\) \{[\s\S]*?\n    \}\n/);
            expect(m).toBeTruthy();
            expect(m[0]).not.toContain("getElementById('judge-");
            expect(m[0]).toContain('this.game.skillAnimationManager.playJudgeAnimation');
        });

        it('Game.js executeDingpin 中无直接 DOM', () => {
            const code = read('js/core/Game.js');
            const m = code.match(/async executeDingpin\(player, skill, target, card\) \{[\s\S]*?\n    \}\n/);
            expect(m).toBeTruthy();
            expect(m[0]).not.toContain("getElementById('judge-");
            expect(m[0]).toContain('this.skillAnimationManager.playJudgeAnimation');
        });

        it('Game.js judge() 中判定动画部分已统一入口', () => {
            const code = read('js/core/Game.js');
            const m = code.match(/async judge\(player, delayCard[\s\S]*?判定结果：[\s\S]*?this\.log\(`判定结果[\s\S]*?`/, );
            // 找到 judge 方法中 "判定结果：" 之前的判定动画部分
            const judgeMatch = code.match(/async judge\(player[\s\S]*?(?=\n    async |\n    [a-zA-Z_]+\(|\nclass )/);
            expect(judgeMatch).toBeTruthy();
            // 不应直接查找 judge-* DOM（在 judge 方法里）
            expect(judgeMatch[0]).not.toContain("getElementById('judge-");
            // 必须调用统一入口
            expect(judgeMatch[0]).toContain('this.skillAnimationManager.playJudgeAnimation');
        });
    });

    // =====================================================================
    // 5) Game_check.js 与 Game.js 同步
    // =====================================================================
    describe('Game_check.js 同步', () => {
        it('Game_check.js showJudgmentAnimation 与 Game.js 相同', () => {
            const game = read('js/core/Game.js');
            const check = read('js/core/Game_check.js');
            const re = /showJudgmentAnimation\(player, judgeCard, resultCard\) \{[\s\S]*?\n    \}/;
            const gm = game.match(re);
            const cm = check.match(re);
            expect(gm).toBeTruthy();
            expect(cm).toBeTruthy();
            expect(gm[0]).toBe(cm[0]);
        });
    });
});
