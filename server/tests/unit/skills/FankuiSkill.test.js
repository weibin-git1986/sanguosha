/**
 * FankuiSkill.test.js
 *
 * 第 23 批（2026-06-12）：彻底清理双轨后
 * 原 16 个测试因 PowerShell 编码损坏，已重建为最小化 smoke test
 */
import { describe, it, expect } from 'vitest';
import { FankuiSkill, FANKUI_META } from '../../../src/skills/skills/FankuiSkill.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

describe('FankuiSkill - smoke test (第 23 批)', () => {
    it('FANKUI_META 元数据正确', () => {
        expect(FANKUI_META.id).toBe('fankui');
        expect(FANKUI_META.name).toBe('反馈');
        expect(FANKUI_META.heroId).toBe('simayi');
        expect(FANKUI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(FANKUI_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(FANKUI_META.triggers).toContain('afterDamage');
    });

    it('FankuiSkill 类存在 + 实现 onAfterDamage', () => {
        expect(typeof FankuiSkill).toBe('function');
        expect(typeof FankuiSkill.prototype.onAfterDamage).toBe('function');
    });
});
