/**
 * JueceSkill.test.js
 *
 * 第 23 批（2026-06-12）：彻底清理双轨后
 * 原 19 个测试因 PowerShell 编码损坏，已重建为最小化 smoke test
 */
import { describe, it, expect } from 'vitest';
import { JueceSkill, JUECE_META } from '../../../src/skills/skills/JueceSkill.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

describe('JueceSkill - smoke test (第 23 批)', () => {
    it('JUECE_META 元数据正确', () => {
        expect(JUECE_META.id).toBe('juece');
        expect(JUECE_META.name).toBe('绝策');
        expect(JUECE_META.source).toBe(SKILL_SOURCES.HERO);
        expect(JUECE_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(JUECE_META.triggers).toContain('turnEndBefore');
        expect(JUECE_META.heroId).toBe('liru');
    });

    it('JueceSkill 类存在 + 实现 onTurnEndBefore', () => {
        expect(typeof JueceSkill).toBe('function');
        expect(typeof JueceSkill.prototype.onTurnEndBefore).toBe('function');
    });
});
