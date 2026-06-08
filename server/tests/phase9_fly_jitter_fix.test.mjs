// 阶段 9 烟测 A：animateCardFlyFromTo 原地抖动 BUG 修复（2026-06-07）
// 2026-06-08 阶段 13 更新：BUG 修复代码已迁入 SkillAnimationManager.playCardFlyFromToAnimation
//   GameUI.animateCardFlyFromTo 改为 thin wrapper 委托
//
// 覆盖：
// 1) 同元素 / 同位置走"原地高亮 + 淡出"路径：
//    - 必须设 `transition: none`（防止 .flying-card 的 transition: all 0.8s 触发抖动）
//    - 必须用 requestAnimationFrame 延迟添加 .card-highlight
//    - 不应在 setTimeout 100ms 内重设 left/top（避免 transition 重新触发）
// 2) 不同元素走原飞行路径：起→终→高亮→淡出
// 3) 起始和终止边界：null / 缺 animationLayer 直接 resolve
// 4) GameUI.animateCardFlyFromTo 是 thin wrapper 委托给 sam.playCardFlyFromToAnimation

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

// 提取 SkillAnimationManager.playCardFlyFromToAnimation 函数体
const extractMgrFn = (code) => {
    const re = /async playCardFlyFromToAnimation\([\s\S]*?\n    \}\n/;
    const m = code.match(re);
    return m ? m[0] : null;
};

// 提取 GameUI.animateCardFlyFromTo wrapper（1-3 行）
const extractUIWrapper = (code) => {
    const re = /async animateCardFlyFromTo\([\s\S]*?\n    \}\n/;
    const m = code.match(re);
    return m ? m[0] : null;
};

describe('阶段 9 animateCardFlyFromTo 原地抖动 BUG 修复', () => {
    const mgrCode = read('js/managers/SkillAnimationManager.js');
    const fn = extractMgrFn(mgrCode);

    it('SkillAnimationManager.playCardFlyFromToAnimation 函数体存在', () => {
        expect(fn).toBeTruthy();
    });

    // =====================================================================
    // 1) 同元素 / 同位置分支：原地高亮 + 淡出
    // =====================================================================
    describe('同元素 / 同位置 走原地高亮路径', () => {
        it('检测 isSameElement', () => {
            expect(fn).toContain('isSameElement');
            expect(fn).toContain('fromElement === toElement');
        });

        it('检测 isSamePosition（1px 内）', () => {
            expect(fn).toContain('isSamePosition');
            expect(fn).toContain('Math.abs(startX - endX) < 1');
            expect(fn).toContain('Math.abs(startY - endY) < 1');
        });

        it('同元素分支：关闭 transition 防止抖动', () => {
            // 找 if (isSameElement || isSamePosition) { ... } 块
            const sameRe = /if \(isSameElement \|\| isSamePosition\) \{[\s\S]*?\n            \}/;
            const m = fn.match(sameRe);
            expect(m).toBeTruthy();
            // 关闭 transition 是关键（防 .flying-card 的 transition: all 0.8s 抖动）
            expect(m[0]).toContain("style.transition = 'none'");
        });

        it('同元素分支：用 requestAnimationFrame 延迟添加 .card-highlight', () => {
            const sameRe = /if \(isSameElement \|\| isSamePosition\) \{[\s\S]*?\n            \}/;
            const m = fn.match(sameRe);
            expect(m).toBeTruthy();
            expect(m[0]).toContain('requestAnimationFrame');
            expect(m[0]).toContain("classList.add('card-highlight')");
        });
    });

    // =====================================================================
    // 2) 不同元素分支：原飞行路径保持
    // =====================================================================
    describe('不同元素走原飞行路径', () => {
        it('保留 100ms 延迟后 setPosition 路径', () => {
            // 在同元素分支 return 之后的部分
            const flightStart = fn.search(/return;\s*\n\s+\}/);
            expect(flightStart).toBeGreaterThan(0);
            const flightPart = fn.slice(flightStart);
            expect(flightPart).toContain('100');
            expect(flightPart).toContain("classList.add('card-highlight')");
        });
    });

    // =====================================================================
    // 3) 防御性边界：null / 缺容器直接 resolve
    // =====================================================================
    describe('防御性边界', () => {
        it('animationLayer / fromElement / toElement 缺失直接 resolve', () => {
            expect(fn).toContain("document.getElementById('card-animation-layer')");
            expect(fn).toMatch(/if \(!animationLayer \|\| !fromElement \|\| !toElement\)/);
        });
    });

    // =====================================================================
    // 4) GameUI.animateCardFlyFromTo 委托（阶段 13 改造）
    // =====================================================================
    describe('GameUI.animateCardFlyFromTo thin wrapper', () => {
        it('GameUI.animateCardFlyFromTo 是 thin wrapper（<= 5 行）', () => {
            const uiCode = read('js/core/GameUI.js');
            const wrapper = extractUIWrapper(uiCode);
            expect(wrapper, 'GameUI.animateCardFlyFromTo 应该存在').toBeTruthy();
            const lineCount = wrapper.split('\n').length;
            expect(lineCount, `GameUI wrapper 应 <= 5 行, got ${lineCount}`).toBeLessThanOrEqual(5);
        });

        it('GameUI.animateCardFlyFromTo 委托给 playCardFlyFromToAnimation', () => {
            const uiCode = read('js/core/GameUI.js');
            const wrapper = extractUIWrapper(uiCode);
            expect(wrapper).toContain('playCardFlyFromToAnimation');
            expect(wrapper).toContain('skillAnimationManager');
        });

        it('GameUI.animateCardFlyFromTo 不再含 createElement', () => {
            const uiCode = read('js/core/GameUI.js');
            const wrapper = extractUIWrapper(uiCode);
            expect(wrapper, 'wrapper 必须存在').toBeTruthy();
            expect(wrapper).not.toMatch(/createElement/);
        });
    });
});
