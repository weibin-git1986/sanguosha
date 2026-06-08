// 阶段 11 烟测：GameUI.js 剩余 4 个动画方法迁到 SkillAnimationManager.js（2026-06-08）
//
// 覆盖：
// 1) SkillAnimationManager.js 新增 4 个方法
//    - playCancelButtonAnimation
//    - playCardFlyAnimation
//    - playCardDisplayCloseAnimation
//    - playLogModalAnimation
// 2) ANIMATION_CONFIG 新增 CANCEL_BUTTON_BOTTOM / CARD_DISPLAY_CLOSE_DELAY
// 3) GameUI.js 5 个方法（showCancelButton / animateCardFly / closeCardDisplay
//    / showLogModal / closeLogModal）改为 thin wrapper（<= 5 行 + 委托 skillAnimationManager）
// 4) 5 个 wrapper 不再含 createElement/appendChild（showCancelButton 也走 manager）

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

describe('阶段 11 GameUI 剩余 4 个动画统一入口', () => {
    // =====================================================================
    // 1) SkillAnimationManager 4 个新方法存在
    // =====================================================================
    const mgr = read('js/managers/SkillAnimationManager.js');

    const methods = [
        'playCancelButtonAnimation',
        'playCardFlyAnimation',
        'playCardDisplayCloseAnimation',
        'playLogModalAnimation'
    ];

    describe('SkillAnimationManager 新方法', () => {
        for (const m of methods) {
            it(`${m} 已定义`, () => {
                const re = new RegExp(`(async\\s+)?${m}\\s*\\(`);
                expect(mgr).toMatch(re);
            });
        }

        it('新方法位于 "剩余 UI 动画" 区块（阶段 11 注释）', () => {
            expect(mgr).toMatch(/\u5269\u4f59 UI \u52a8\u753b\uff08\u4ece GameUI\.js \u79fb\u5165\uff0c2026-06-07 \u9636\u6bb5 11\uff09/);
        });
    });

    // =====================================================================
    // 2) ANIMATION_CONFIG 新字段
    // =====================================================================
    describe('ANIMATION_CONFIG 新字段', () => {
        const cfg = read('js/config/animation-constants.js');

        const fields = [
            'CANCEL_BUTTON_BOTTOM',
            'CARD_DISPLAY_CLOSE_DELAY'
        ];

        for (const f of fields) {
            it(`${f} 存在`, () => {
                expect(cfg).toContain(`${f}:`);
            });
        }

        it('关键值正确', () => {
            expect(cfg).toMatch(/CANCEL_BUTTON_BOTTOM:\s*150/);
            expect(cfg).toMatch(/CARD_DISPLAY_CLOSE_DELAY:\s*300/);
        });
    });

    // =====================================================================
    // 3) GameUI.js 5 个方法都是 thin wrapper
    // =====================================================================
    describe('GameUI.js thin wrapper 验证', () => {
        const ui = read('js/core/GameUI.js');

        const wrappers = [
            'showCancelButton',
            'animateCardFly',
            'closeCardDisplay',
            'showLogModal',
            'closeLogModal'
        ];

        for (const m of wrappers) {
            it(`${m} 是 thin wrapper（<= 5 行 + 调用 skillAnimationManager）`, () => {
                const re = new RegExp(`(async\\s+)?${m}\\s*\\([^)]*\\)\\s*\\{[^}]*\\}`);
                const found = ui.match(re);
                expect(found).toBeTruthy();
                const body = found[0];
                // 必须是单行/几行 thin wrapper
                const lineCount = body.split('\n').length;
                expect(lineCount, `${m} 应 <= 5 行, got ${lineCount}`).toBeLessThanOrEqual(5);
                // 必须委托给 skillAnimationManager
                expect(body).toContain('skillAnimationManager');
            });
        }

        it('showLogModal 调用 playLogModalAnimation(true)', () => {
            const re = /showLogModal\s*\([^)]*\)\s*\{[^}]*\}/;
            const found = ui.match(re);
            expect(found).toBeTruthy();
            expect(found[0]).toContain('playLogModalAnimation(true)');
        });

        it('closeLogModal 调用 playLogModalAnimation(false)', () => {
            const re = /closeLogModal\s*\([^)]*\)\s*\{[^}]*\}/;
            const found = ui.match(re);
            expect(found).toBeTruthy();
            expect(found[0]).toContain('playLogModalAnimation(false)');
        });

        it('showCancelButton 委托给 playCancelButtonAnimation', () => {
            const re = /showCancelButton\s*\([^)]*\)\s*\{[^}]*\}/;
            const found = ui.match(re);
            expect(found).toBeTruthy();
            expect(found[0]).toContain('playCancelButtonAnimation');
        });

        it('animateCardFly 委托给 playCardFlyAnimation', () => {
            const re = /animateCardFly\s*\([^)]*\)\s*\{[^}]*\}/;
            const found = ui.match(re);
            expect(found).toBeTruthy();
            expect(found[0]).toContain('playCardFlyAnimation');
        });

        it('closeCardDisplay 委托给 playCardDisplayCloseAnimation', () => {
            const re = /closeCardDisplay\s*\(\s*\)\s*\{[^}]*\}/;
            const found = ui.match(re);
            expect(found).toBeTruthy();
            expect(found[0]).toContain('playCardDisplayCloseAnimation');
        });
    });

    // =====================================================================
    // 4) GameUI.js 5 个方法不含 createElement/appendChild
    // =====================================================================
    describe('GameUI.js 5 个方法去除直接 DOM 操纵', () => {
        const ui = read('js/core/GameUI.js');

        const wrappers = [
            'showCancelButton',
            'animateCardFly',
            'closeCardDisplay',
            'showLogModal',
            'closeLogModal'
        ];

        for (const m of wrappers) {
            it(`${m} 内不含 createElement / appendChild / getElementById`, () => {
                const re = new RegExp(`(async\\s+)?${m}\\s*\\([^)]*\\)\\s*\\{[^}]*\\}`);
                const found = ui.match(re);
                expect(found).toBeTruthy();
                expect(found[0]).not.toContain('createElement');
                expect(found[0]).not.toContain('appendChild');
                expect(found[0]).not.toContain('getElementById');
            });
        }
    });

    // =====================================================================
    // 5) SkillAnimationManager 文件长度
    // =====================================================================
    describe('文件大小', () => {
        it('SkillAnimationManager.js 行数 > 1500（4 新方法）', () => {
            const lines = mgr.split('\n').length;
            expect(lines).toBeGreaterThan(1500);
        });
    });

    // =====================================================================
    // 6) SkillAnimationManager 关键实现细节
    // =====================================================================
    describe('SkillAnimationManager 关键实现', () => {
        it('playCardFlyAnimation 调用 game.drawTargetLines + clearTargetLines', () => {
            // 提取 playCardFlyAnimation 方法体
            const m = mgr.match(/async playCardFlyAnimation[\s\S]+?\n    \}/);
            expect(m).toBeTruthy();
            expect(m[0]).toContain('drawTargetLines');
            expect(m[0]).toContain('clearTargetLines');
        });

        it('playCancelButtonAnimation 创建 #tuxi-cancel-btn', () => {
            const m = mgr.match(/playCancelButtonAnimation[\s\S]+?\n    \}/);
            expect(m).toBeTruthy();
            expect(m[0]).toContain("'tuxi-cancel-btn'");
            expect(m[0]).toContain('appendChild');
        });

        it('playCardDisplayCloseAnimation 处理 _closeTimeout 清理', () => {
            const m = mgr.match(/playCardDisplayCloseAnimation[\s\S]+?\n    \}/);
            expect(m).toBeTruthy();
            expect(m[0]).toContain('_closeTimeout');
            expect(m[0]).toContain('clearTimeout');
        });

        it('playLogModalAnimation 操作 #log-modal.hidden', () => {
            const m = mgr.match(/playLogModalAnimation[\s\S]+?\n    \}/);
            expect(m).toBeTruthy();
            expect(m[0]).toContain("'log-modal'");
            expect(m[0]).toContain("'hidden'");
        });
    });
});
