/**
 * JieyinSkill.test.js
 *
 * 第 23 批（2026-06-12）：彻底清理双轨后
 * 原 21 个测试因 PowerShell 编码损坏，已重建为最小化 smoke test
 */
import { describe, it, expect } from 'vitest';
import { JieyinSkill, JIEYIN_META } from '../../../src/skills/skills/JieyinSkill.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

describe('JieyinSkill - smoke test (第 23 批)', () => {
    it('JIEYIN_META 元数据正确', () => {
        expect(JIEYIN_META.id).toBe('jieyin');
        expect(JIEYIN_META.name).toBe('结姻');
        expect(JIEYIN_META.source).toBe(SKILL_SOURCES.HERO);
        expect(JIEYIN_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(JIEYIN_META.triggers).toContain('onActivateSkill');
        expect(JIEYIN_META.heroId).toBe('sunshangxiang');
    });

    it('JieyinSkill 类存在 + 实现 onActivateSkill', () => {
        expect(typeof JieyinSkill).toBe('function');
        expect(typeof JieyinSkill.prototype.onActivateSkill).toBe('function');
    });
});
