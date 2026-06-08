// 阶段 10 烟测：GameUI.js 9 个动画迁到 SkillAnimationManager.js 统一入口（2026-06-07）
// 覆盖：
// 1) SkillAnimationManager.js 新增 9 个方法
// 2) ANIMATION_CONFIG 新增对应时长字段
// 3) GameUI.js 9 个方法改为 thin wrapper（< 5 行）
// 4) 9 个方法不再含直接 DOM 操纵（createElement/appendChild/getElementById 仅允许的 4 个：
//    card-animation-layer / deck-area / discard-area / game-tip / phase-indicator）

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

describe('阶段 10 GameUI 动画统一入口', () => {
    // =====================================================================
    // 1) SkillAnimationManager 9 个方法存在
    // =====================================================================
    const mgr = read('js/managers/SkillAnimationManager.js');

    const methods = [
        'playDrawCardAnimation',
        'playCardToDeckAnimation',
        'playTipAnimation',
        'playPhaseIndicator',
        'playDiscardAnimation',
        'playCardTransferAnimation',
        'playCardTransferFaceDownAnimation',
        'playDamageAnimation',
        'playHealAnimation'
    ];

    describe('SkillAnimationManager 新方法', () => {
        for (const m of methods) {
            it(`${m} 已定义`, () => {
                const re = new RegExp(`(async\\s+)?${m}\\s*\\(`);
                expect(mgr).toMatch(re);
            });
        }

        it('_anim 辅助函数存在（统一 ANIMATION_CONFIG 读取）', () => {
            expect(mgr).toMatch(/_anim\s*\(\s*name\s*,\s*fallback\s*\)/);
        });
    });

    // =====================================================================
    // 2) ANIMATION_CONFIG 新字段
    // =====================================================================
    describe('ANIMATION_CONFIG 新字段', () => {
        const cfg = read('js/config/animation-constants.js');

        const fields = [
            'DRAW_CARD_STAGGER',
            'DRAW_CARD_FLY_DURATION',
            'DRAW_CARD_TRANSITION',
            'CARD_TO_DECK_TRANSITION',
            'CARD_TO_DECK_FADE_OUT',
            'DISCARD_TRANSITION_PREFIX',
            'DISCARD_FADE_OUT_BUFFER',
            'TRANSFER_HIGHLIGHT_DELAY',
            'TRANSFER_FADE_OUT',
            'DAMAGE_SHAKE_DURATION',
            'FLOAT_REMOVE_DELAY'
        ];

        for (const f of fields) {
            it(`${f} 存在`, () => {
                expect(cfg).toContain(`${f}:`);
            });
        }

        it('关键值正确', () => {
            expect(cfg).toMatch(/DRAW_CARD_STAGGER:\s*150/);
            expect(cfg).toMatch(/DAMAGE_SHAKE_DURATION:\s*500/);
            expect(cfg).toMatch(/FLOAT_REMOVE_DELAY:\s*1000/);
            expect(cfg).toMatch(/TRANSFER_HIGHLIGHT_DELAY:\s*800/);
        });
    });

    // =====================================================================
    // 3) GameUI.js 9 个方法都是 thin wrapper
    // =====================================================================
    describe('GameUI.js thin wrapper 验证', () => {
        const ui = read('js/core/GameUI.js');

        const wrappers = [
            'animateDrawCard',
            'animateCardToDeck',
            'showTip',
            'showPhase',
            'animateDiscardCard',
            'animateCardTransfer',
            'animateCardTransferFaceDown',
            'showDamage',
            'showHeal'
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
    });

    // =====================================================================
    // 4) 9 个方法不再含直接 DOM 操纵
    // =====================================================================
    describe('GameUI.js 9 个方法去除直接 DOM', () => {
        const ui = read('js/core/GameUI.js');

        const wrappers = [
            'animateDrawCard',
            'animateCardToDeck',
            'showTip',
            'showPhase',
            'animateDiscardCard',
            'animateCardTransfer',
            'animateCardTransferFaceDown',
            'showHeal'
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

        it('showDamage 不含 createElement / appendChild（保留 soundManager）', () => {
            const re = /(async\s+)?showDamage\s*\([^)]*\)\s*\{[^}]*\}/;
            const found = ui.match(re);
            expect(found).toBeTruthy();
            expect(found[0]).not.toContain('createElement');
            expect(found[0]).not.toContain('appendChild');
            expect(found[0]).toContain('soundManager.playDamage');
        });
    });

    // =====================================================================
    // 5) SkillAnimationManager 文件总长度
    // =====================================================================
    describe('文件大小', () => {
        it('SkillAnimationManager.js 行数 > 1000（9 新方法）', () => {
            const lines = mgr.split('\n').length;
            expect(lines).toBeGreaterThan(1000);
        });
    });
});
