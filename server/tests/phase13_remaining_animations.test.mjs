// 阶段 13 烟测：剩余 4 个动画方法迁入 SkillAnimationManager（2026-06-08）
//
// 覆盖：
// A1) GameUI.animateCardFlyFromTo 委托给 sam.playCardFlyFromToAnimation
// A2) Game.js + Game_check.js.animateDiscardCard 改 thin wrapper 委托 ui.animateDiscardCard
// A3) Game.js + Game_check.js.animateCardToDeck 改 thin wrapper 委托 ui.animateCardToDeck
// A5) GameUI.animateCardToPlayer + Game.js + Game_check.js.animateCardToPlayer 委托
// A4) Player.js L5219 流离取消按钮委托 playCancelButtonAnimation（带 options 扩展）
// 新增：playCardFlyFromToAnimation 方法存在 + playCancelButtonAnimation 支持 options

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

describe('阶段 13 剩余 4 动画方法迁移', () => {
    // =====================================================================
    // A1) GameUI.animateCardFlyFromTo 委托
    // =====================================================================
    describe('A1: GameUI.animateCardFlyFromTo 委托', () => {
        const ui = read('js/core/GameUI.js');
        const mgr = read('js/managers/SkillAnimationManager.js');

        const extract = (code, name) => {
            const re = new RegExp(`async ${name}\\([\\s\\S]*?\\n    \\}\\n`);
            const m = code.match(re);
            return m ? m[0] : null;
        };

        it('GameUI.animateCardFlyFromTo 是 thin wrapper（<= 5 行）', () => {
            const wrapper = extract(ui, 'animateCardFlyFromTo');
            expect(wrapper).toBeTruthy();
            const lineCount = wrapper.split('\n').length;
            expect(lineCount, `应 <= 5 行, got ${lineCount}`).toBeLessThanOrEqual(5);
        });

        it('GameUI.animateCardFlyFromTo 委托 playCardFlyFromToAnimation', () => {
            const wrapper = extract(ui, 'animateCardFlyFromTo');
            expect(wrapper).toContain('playCardFlyFromToAnimation');
            expect(wrapper).toContain('skillAnimationManager');
        });

        it('SkillAnimationManager.playCardFlyFromToAnimation 函数体存在', () => {
            const fn = extract(mgr, 'playCardFlyFromToAnimation');
            expect(fn).toBeTruthy();
        });
    });

    // =====================================================================
    // A2) Game.js + Game_check.js.animateDiscardCard 委托
    // =====================================================================
    describe('A2: Game.animateDiscardCard 委托', () => {
        const extract = (code) => {
            // 用 lookahead 排除 animateDiscardCardFaceDown 等前缀方法
            const re = /(?<![A-Za-z])animateDiscardCard\(card, playerOrElement, duration = 800\) \{[\s\S]*?\n    \}/;
            const m = code.match(re);
            return m ? m[0] : null;
        };

        it('Game.js.animateDiscardCard 是 thin wrapper（<= 5 行）', () => {
            const code = read('js/core/Game.js');
            const wrapper = extract(code);
            expect(wrapper).toBeTruthy();
            const lineCount = wrapper.split('\n').length;
            expect(lineCount, `应 <= 5 行, got ${lineCount}`).toBeLessThanOrEqual(5);
            expect(wrapper).toContain('ui.animateDiscardCard');
        });

        it('Game_check.js.animateDiscardCard 是 thin wrapper（<= 5 行）', () => {
            const code = read('js/core/Game_check.js');
            const wrapper = extract(code);
            expect(wrapper).toBeTruthy();
            const lineCount = wrapper.split('\n').length;
            expect(lineCount, `应 <= 5 行, got ${lineCount}`).toBeLessThanOrEqual(5);
            expect(wrapper).toContain('ui.animateDiscardCard');
        });
    });

    // =====================================================================
    // A3) Game.js + Game_check.js.animateCardToDeck 委托
    // =====================================================================
    describe('A3: Game.animateCardToDeck 委托', () => {
        const extract = (code) => {
            const re = /animateCardToDeck\([\s\S]*?\n    \}/;
            const m = code.match(re);
            return m ? m[0] : null;
        };

        it('Game.js.animateCardToDeck 是 thin wrapper（<= 5 行）', () => {
            const code = read('js/core/Game.js');
            const wrapper = extract(code);
            expect(wrapper).toBeTruthy();
            const lineCount = wrapper.split('\n').length;
            expect(lineCount, `应 <= 5 行, got ${lineCount}`).toBeLessThanOrEqual(5);
            expect(wrapper).toContain('ui.animateCardToDeck');
        });

        it('Game_check.js.animateCardToDeck 是 thin wrapper', () => {
            const code = read('js/core/Game_check.js');
            const wrapper = extract(code);
            expect(wrapper).toBeTruthy();
            const lineCount = wrapper.split('\n').length;
            expect(lineCount, `应 <= 5 行, got ${lineCount}`).toBeLessThanOrEqual(5);
            expect(wrapper).toContain('ui.animateCardToDeck');
        });
    });

    // =====================================================================
    // A5) animateCardToPlayer 委托
    // =====================================================================
    describe('A5: animateCardToPlayer 委托链', () => {
        const extract = (code, name) => {
            const re = new RegExp(`${name}\\([\\s\\S]*?\\n    \\}\\n`);
            const m = code.match(re);
            return m ? m[0] : null;
        };

        it('GameUI.animateCardToPlayer 是 thin wrapper（<= 10 行）', () => {
            const ui = read('js/core/GameUI.js');
            const wrapper = extract(ui, 'animateCardToPlayer');
            expect(wrapper).toBeTruthy();
            const lineCount = wrapper.split('\n').length;
            expect(lineCount, `应 <= 10 行, got ${lineCount}`).toBeLessThanOrEqual(10);
            expect(wrapper).toContain('playCardTransferAnimation');
        });

        it('Game.js.animateCardToPlayer 委托给 ui（<= 5 行）', () => {
            const code = read('js/core/Game.js');
            const wrapper = extract(code, 'animateCardToPlayer');
            expect(wrapper).toBeTruthy();
            const lineCount = wrapper.split('\n').length;
            expect(lineCount, `应 <= 5 行, got ${lineCount}`).toBeLessThanOrEqual(5);
            expect(wrapper).toContain('ui.animateCardToPlayer');
        });

        it('Game_check.js.animateCardToPlayer 委托给 ui', () => {
            const code = read('js/core/Game_check.js');
            const wrapper = extract(code, 'animateCardToPlayer');
            expect(wrapper).toBeTruthy();
            const lineCount = wrapper.split('\n').length;
            expect(lineCount, `应 <= 5 行, got ${lineCount}`).toBeLessThanOrEqual(5);
            expect(wrapper).toContain('ui.animateCardToPlayer');
        });
    });

    // =====================================================================
    // A4) Player.js 流离取消按钮委托
    // =====================================================================
    describe('A4: Player.js 流离取消按钮委托', () => {
        const player = read('js/core/Player.js');
        const mgr = read('js/managers/SkillAnimationManager.js');

        it('Player.js 委托 playCancelButtonAnimation（不再直接 createElement）', () => {
            // 提取 liuli 块（5210-5250 附近）
            const liuliRe = /if \(useLiuli && discardCard\) \{[\s\S]*?game\.liuliCancelBtn = null;\s*\}/;
            const m = player.match(liuliRe);
            expect(m, '找不到 liuli 块').toBeTruthy();
            expect(m[0]).toContain('skillAnimationManager');
            expect(m[0]).toContain('playCancelButtonAnimation');
            expect(m[0]).not.toMatch(/document\.createElement\(['"]button['"]\)/);
        });

        it('Player.js 流离按钮 id 是 liuli-cancel-btn', () => {
            const liuliRe = /if \(useLiuli && discardCard\) \{[\s\S]*?game\.liuliCancelBtn = null;\s*\}/;
            const m = player.match(liuliRe);
            expect(m).toBeTruthy();
            expect(m[0]).toContain("buttonId: 'liuli-cancel-btn'");
        });

        it('Player.js 流离按钮 center=true + gradient=true + zIndex=2000', () => {
            const liuliRe = /if \(useLiuli && discardCard\) \{[\s\S]*?game\.liuliCancelBtn = null;\s*\}/;
            const m = player.match(liuliRe);
            expect(m).toBeTruthy();
            expect(m[0]).toContain('center: true');
            expect(m[0]).toContain('gradient: true');
            expect(m[0]).toContain('zIndex: 2000');
        });

        it('Player.js 流离按钮点击后调用 clearTargetSelection', () => {
            const liuliRe = /if \(useLiuli && discardCard\) \{[\s\S]*?game\.liuliCancelBtn = null;\s*\}/;
            const m = player.match(liuliRe);
            expect(m).toBeTruthy();
            expect(m[0]).toContain('clearTargetSelection');
        });

        it('playCancelButtonAnimation 扩展接受 options 参数', () => {
            const re = /playCancelButtonAnimation\(onCancel, options = \{\}\) \{/;
            expect(mgr).toMatch(re);
        });

        it('playCancelButtonAnimation options 包含 buttonId/center/gradient/zIndex', () => {
            // 宽松正则：分别检查 4 个配置字段
            const re = /playCancelButtonAnimation\([\s\S]{0,200}Object\.assign\(\{[\s\S]{0,200}buttonId: 'tuxi-cancel-btn'[\s\S]{0,200}\}/;
            expect(mgr, 'Object.assign block').toMatch(re);
            // 单独验证每个字段
            const blockRe = /Object\.assign\(\{[\s\S]*?\}\s*,\s*options\)/;
            const m = mgr.match(blockRe);
            expect(m, '找不到 Object.assign block').toBeTruthy();
            expect(m[0]).toContain('buttonId:');
            expect(m[0]).toContain('center: false');
            expect(m[0]).toContain('gradient: false');
            expect(m[0]).toContain('zIndex: 1000');
        });
    });
});
