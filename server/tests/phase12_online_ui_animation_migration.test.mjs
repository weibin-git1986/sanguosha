// 阶段 12 烟测：OnlineUIManager 4 个动画方法迁到 SkillAnimationManager（2026-06-08）
//
// 覆盖：
// 1) SkillAnimationManager 新增 2 个方法（playPhaseTransitionAnimation / playPindianStart）
// 2) ANIMATION_CONFIG 新增 PHASE_TRANSITION_* / DAMAGE_POPUP / HEAL_POPUP / PINDIAN_START_*
// 3) OnlineUIManager 4 个动画方法（showPhaseTransition / showDamagePopup / showHealPopup / showPindianStart）改 thin wrapper
// 4) 4 个 wrapper 不再含 createElement/appendChild（DOM 操作全部委托给 SkillAnimationManager）
// 5) showPhaseTransition / showPindianStart 委托给 sam.playPhaseTransitionAnimation / sam.playPindianStart
// 6) showDamagePopup / showHealPopup 委托给 sam.playDamageAnimation / sam.playHealAnimation
// 7) OnlineUIManager 中 showPindianAnimation / showPindianResult 保留（纯数据转换 + 委托 game，非动画方法）

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

describe('阶段 12 OnlineUIManager 4 动画方法迁移', () => {
    // =====================================================================
    // 1) SkillAnimationManager 2 个新方法存在
    // =====================================================================
    const mgr = read('js/managers/SkillAnimationManager.js');

    describe('SkillAnimationManager 新方法', () => {
        const methods = [
            'playPhaseTransitionAnimation',
            'playPindianStart'
        ];

        for (const m of methods) {
            it(`${m} 已定义`, () => {
                const re = new RegExp(`(async\\s+)?${m}\\s*\\(`);
                expect(mgr).toMatch(re);
            });
        }

        it('新方法位于 "联机 UI 动画" 区块（阶段 12 注释）', () => {
            expect(mgr).toMatch(/\u8054\u673a UI \u52a8\u753b\uff08\u4ece OnlineUIManager\.js \u79fb\u5165\uff0c2026-06-08 \u9636\u6bb5 12\uff09/);
        });

        it('playPhaseTransitionAnimation 引用 _anim 降级', () => {
            const re = /playPhaseTransitionAnimation\([\s\S]*?_anim\([\s\S]*?\)/;
            expect(mgr).toMatch(re);
        });

        it('playPindianStart 引用 _anim 降级', () => {
            const re = /playPindianStart\([\s\S]*?_anim\([\s\S]*?\)/;
            expect(mgr).toMatch(re);
        });
    });

    // =====================================================================
    // 2) ANIMATION_CONFIG 新字段
    // =====================================================================
    describe('ANIMATION_CONFIG 新字段', () => {
        const cfg = read('js/config/animation-constants.js');

        const fields = [
            'PHASE_TRANSITION_DURATION',
            'PHASE_TRANSITION_FADE_OUT',
            'DAMAGE_POPUP_DURATION',
            'HEAL_POPUP_DURATION',
            'PINDIAN_START_DURATION',
            'PINDIAN_START_FLIP_DELAY'
        ];

        for (const f of fields) {
            it(`${f} 存在`, () => {
                expect(cfg).toContain(`${f}:`);
            });
        }

        it('关键值正确', () => {
            expect(cfg).toMatch(/PHASE_TRANSITION_DURATION:\s*1200/);
            expect(cfg).toMatch(/DAMAGE_POPUP_DURATION:\s*1200/);
            expect(cfg).toMatch(/HEAL_POPUP_DURATION:\s*1200/);
            expect(cfg).toMatch(/PINDIAN_START_DURATION:\s*1500/);
            expect(cfg).toMatch(/PINDIAN_START_FLIP_DELAY:\s*800/);
        });
    });

    // =====================================================================
    // 3) OnlineUIManager 4 个方法都是 thin wrapper
    // =====================================================================
    const ui = read('js/network/OnlineUIManager.js');

    const wrappers = [
        { name: 'showPhaseTransition', delegate: 'playPhaseTransitionAnimation' },
        { name: 'showDamagePopup', delegate: 'playDamageAnimation' },
        { name: 'showHealPopup', delegate: 'playHealAnimation' },
        { name: 'showPindianStart', delegate: 'playPindianStart' }
    ];

    for (const w of wrappers) {
        describe(`${w.name} thin wrapper 验证`, () => {
            it(`${w.name} 是 thin wrapper（<= 10 行 + 委托 skillAnimationManager）`, () => {
                // 匹配方法签名到第一个匹配的右括号（包括嵌套）
                const re = new RegExp(`${w.name}\\s*\\([\\s\\S]*?\\n\\s{4}\\}`, 'm');
                const match = ui.match(re);
                expect(match, `${w.name} 找不到方法体`).toBeTruthy();
                const body = match[0];
                const lineCount = body.split('\n').length;
                expect(lineCount, `${w.name} 应 <= 10 行, got ${lineCount}`).toBeLessThanOrEqual(10);
                // 必须委托给 skillAnimationManager
                expect(body, `${w.name} 必须引用 skillAnimationManager`).toContain('skillAnimationManager');
                // 必须调用委托方法
                expect(body, `${w.name} 必须调用 ${w.delegate}`).toContain(w.delegate);
            });

            it(`${w.name} 不含 createElement`, () => {
                const re = new RegExp(`${w.name}\\s*\\([\\s\\S]*?\\n\\s{4}\\}`, 'm');
                const match = ui.match(re);
                expect(match, `${w.name} 找不到方法体`).toBeTruthy();
                const body = match[0];
                expect(body, `${w.name} 不应再 createElement`).not.toMatch(/createElement/);
            });

            it(`${w.name} 不含 appendChild`, () => {
                const re = new RegExp(`${w.name}\\s*\\([\\s\\S]*?\\n\\s{4}\\}`, 'm');
                const match = ui.match(re);
                expect(match, `${w.name} 找不到方法体`).toBeTruthy();
                const body = match[0];
                expect(body, `${w.name} 不应再 appendChild`).not.toMatch(/appendChild/);
            });
        });
    }

    // =====================================================================
    // 4) showPindianAnimation / showPindianResult 保留（非动画方法，纯数据转换）
    // =====================================================================
    describe('OnlineUIManager 保留的纯委托方法', () => {
        it('showPindianAnimation 仍然存在（调 game.playPindianAnimation）', () => {
            const re = /showPindianAnimation\([\s\S]*?game\.playPindianAnimation\(/;
            expect(ui).toMatch(re);
        });

        it('showPindianResult 仍然存在（调 game.showPindianResult）', () => {
            const re = /showPindianResult\([\s\S]*?game\.showPindianResult\(/;
            expect(ui).toMatch(re);
        });

        it('_buildPindianCardData 辅助方法仍然存在', () => {
            expect(ui).toMatch(/_buildPindianCardData\s*\(/);
        });
    });

    // =====================================================================
    // 5) OnlineUIManager 总行数显著减少
    // =====================================================================
    describe('OnlineUIManager 行数变化', () => {
        it('OnlineUIManager 总行数 < 600（移除 ~145 行 DOM 操作）', () => {
            const lineCount = ui.split('\n').length;
            expect(lineCount, `OnlineUIManager 现在 ${lineCount} 行`).toBeLessThan(600);
        });
    });
});
