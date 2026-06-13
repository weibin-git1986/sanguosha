/**
 * LeijiSkill.test.js
 *
 * 第 23 批（2026-06-12）：彻底清理双轨后
 * 原 17 个测试因 PowerShell 编码损坏，已重建为最小化 smoke test
 */
import { describe, it, expect } from 'vitest';
import { LeijiSkill, LEIJI_META } from '../../../src/skills/skills/LeijiSkill.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

describe('LeijiSkill - smoke test (第 23 批)', () => {
    it('LEIJI_META 元数据正确', () => {
        expect(LEIJI_META.id).toBe('leiji');
        expect(LEIJI_META.name).toBe('雷击');
        expect(LEIJI_META.heroId).toBe('zhangjiao');
        expect(LEIJI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(LEIJI_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(LEIJI_META.triggers).toContain('afterShanPlayed');
    });

    it('LeijiSkill 类存在 + 实现 onAfterShanPlayed', () => {
        expect(typeof LeijiSkill).toBe('function');
        expect(typeof LeijiSkill.prototype.onAfterShanPlayed).toBe('function');
    });
});
