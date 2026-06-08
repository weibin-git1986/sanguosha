// 阶段 7 烟测：拼点/横置/重置动画统一到 SkillAnimationManager（2026-06-07）
// 覆盖：
// 1) 4 个动画方法（playPindianAnimation / showPindianResult / playChainBindAnimation / playChainUnbindAnimation）
//    已在 SkillAnimationManager.js 中实现
// 2) Game.js / Game_check.js 中 4 个方法均为 thin wrapper，调用 this.skillAnimationManager.xxx
// 3) Game.js / Game_check.js 中 4 个方法已无原始实现（return new Promise + setTimeout + DOM 操作）
// 4) 4 个方法在文件中的位置在 class 内（紧邻 class 闭合前）

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

const METHODS = [
    'playPindianAnimation',
    'showPindianResult',
    'playChainBindAnimation',
    'playChainUnbindAnimation'
];

describe('阶段 7 拼点/横置/重置动画统一到 SkillAnimationManager', () => {
    // =====================================================================
    // 1) SkillAnimationManager 实现了 4 个动画方法
    // =====================================================================
    describe('SkillAnimationManager.js 4 方法实现', () => {
        it('playPindianAnimation 方法存在且非空', () => {
            const code = read('js/managers/SkillAnimationManager.js');
            const re = /async playPindianAnimation\([\s\S]*?\n    \}/;
            const m = code.match(re);
            expect(m).toBeTruthy();
            // 应有 setTimeout / appendChild / overlay / container
            expect(m[0]).toContain('setTimeout');
            expect(m[0]).toContain('appendChild');
        });

        it('showPindianResult 方法存在且非空', () => {
            const code = read('js/managers/SkillAnimationManager.js');
            const re = /async showPindianResult\([\s\S]*?\n    \}/;
            const m = code.match(re);
            expect(m).toBeTruthy();
            expect(m[0]).toContain('pindian-result');
            expect(m[0]).toContain('setTimeout');
        });

        it('playChainBindAnimation 方法存在且非空', () => {
            const code = read('js/managers/SkillAnimationManager.js');
            const re = /async playChainBindAnimation\([\s\S]*?\n    \}/;
            const m = code.match(re);
            expect(m).toBeTruthy();
            expect(m[0]).toContain('chain-bind-overlay');
            expect(m[0]).toContain('this.game.getPlayerElement');
        });

        it('playChainUnbindAnimation 方法存在且非空', () => {
            const code = read('js/managers/SkillAnimationManager.js');
            const re = /async playChainUnbindAnimation\([\s\S]*?\n    \}/;
            const m = code.match(re);
            expect(m).toBeTruthy();
            expect(m[0]).toContain('chain-unbind-effect');
            expect(m[0]).toContain('this.game.getPlayerElement');
        });
    });

    // =====================================================================
    // 2) Game.js 4 方法均为 thin wrapper
    // =====================================================================
    describe('Game.js thin wrapper', () => {
        for (const method of METHODS) {
            it(`Game.js ${method} 是 thin wrapper`, () => {
                const code = read('js/core/Game.js');
                const re = new RegExp(`async ${method}\\([\\s\\S]*?\\n    \\}`);
                const m = code.match(re);
                expect(m).toBeTruthy();
                // 必须调用 this.skillAnimationManager.xxx
                expect(m[0]).toContain('this.skillAnimationManager.' + method);
                // 不能有原实现痕迹
                expect(m[0]).not.toContain('return new Promise');
                expect(m[0]).not.toContain('createElement');
                expect(m[0]).not.toContain('appendChild');
            });
        }
    });

    // =====================================================================
    // 3) Game_check.js 4 方法均为 thin wrapper（同步镜像）
    // =====================================================================
    describe('Game_check.js thin wrapper', () => {
        for (const method of METHODS) {
            it(`Game_check.js ${method} 是 thin wrapper`, () => {
                const code = read('js/core/Game_check.js');
                const re = new RegExp(`async ${method}\\([\\s\\S]*?\\n    \\}`);
                const m = code.match(re);
                expect(m).toBeTruthy();
                expect(m[0]).toContain('this.skillAnimationManager.' + method);
                expect(m[0]).not.toContain('return new Promise');
                expect(m[0]).not.toContain('createElement');
                expect(m[0]).not.toContain('appendChild');
            });
        }
    });

    // =====================================================================
    // 4) 4 方法在 class 内（紧邻 class 闭合前）
    // =====================================================================
    describe('4 方法位置', () => {
        it('4 方法都在 class 闭合的 } 之前', () => {
            const code = read('js/managers/SkillAnimationManager.js');
            // class 闭合的 }
            const classCloseMatch = code.match(/^}\s*\n\s*if \(typeof module/m);
            expect(classCloseMatch).toBeTruthy();
            const classCloseIdx = classCloseMatch.index;

            for (const method of METHODS) {
                const re = new RegExp(`async ${method}\\(`, 'm');
                const m = code.match(re);
                expect(m).toBeTruthy();
                expect(m.index).toBeLessThan(classCloseIdx);
            }
        });
    });
});
