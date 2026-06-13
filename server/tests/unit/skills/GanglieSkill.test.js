/**
 * GanglieSkill.test.js
 *
 * 第 23 批（2026-06-12）：彻底清理双轨后
 * 原 15 个测试因 PowerShell 编码损坏，已重建为最小化 smoke test
 */
import { describe, it, expect } from 'vitest';
import { GanglieSkill, GANGLIE_META } from '../../../src/skills/skills/GanglieSkill.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

describe('GanglieSkill - smoke test (第 23 批)', () => {
    it('GANGLIE_META 元数据正确', () => {
        expect(GANGLIE_META.id).toBe('ganglie');
        expect(GANGLIE_META.name).toBe('刚烈');
        expect(GANGLIE_META.heroId).toBe('xiahouyuan');
        expect(GANGLIE_META.source).toBe(SKILL_SOURCES.HERO);
        expect(GANGLIE_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(GANGLIE_META.triggers).toContain('afterDamage');
    });

    it('GanglieSkill 类存在 + 实现 onAfterDamage', () => {
        expect(typeof GanglieSkill).toBe('function');
        expect(typeof GanglieSkill.prototype.onAfterDamage).toBe('function');
    });
});
