/**
 * BeigeSkill.test.js
 *
 * 第 23 批（2026-06-12）：彻底清理双轨后
 * 原 25 个测试因 PowerShell 编码损坏，已重建为最小化 smoke test
 * 详细测试可参照 YijiSkill.test.js / TiejiSkill.test.js 模式重新补充
 */
import { describe, it, expect } from 'vitest';
import { BeigeSkill, BEIGE_META } from '../../../src/skills/skills/BeigeSkill.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

describe('BeigeSkill - smoke test (第 23 批)', () => {
    it('BEIGE_META 元数据正确', () => {
        expect(BEIGE_META.id).toBe('beige');
        expect(BEIGE_META.name).toBe('悲歌');
        expect(BEIGE_META.source).toBe(SKILL_SOURCES.HERO);
        expect(BEIGE_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(BEIGE_META.triggers).toContain('afterDamage');
        expect(BEIGE_META.heroId).toBe('caimao');
    });

    it('BeigeSkill 类存在 + 实现 onAfterDamage', () => {
        expect(typeof BeigeSkill).toBe('function');
        expect(typeof BeigeSkill.prototype.onAfterDamage).toBe('function');
    });
});
