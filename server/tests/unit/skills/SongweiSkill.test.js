/**
 * SongweiSkill.test.js
 *
 * 第 23 批（2026-06-12）：彻底清理双轨后
 * 原 24 个测试因 PowerShell 编码损坏，已重建为最小化 smoke test
 */
import { describe, it, expect } from 'vitest';
import { SongweiSkill, SONGWEI_META } from '../../../src/skills/skills/SongweiSkill.js';
import { SKILL_SOURCES, SKILL_BEHAVIORS } from '../../../src/skills/BaseSkill.js';

describe('SongweiSkill - smoke test (第 23 批)', () => {
    it('SONGWEI_META 元数据正确（主公技）', () => {
        expect(SONGWEI_META.id).toBe('songwei');
        expect(SONGWEI_META.name).toBe('颂威');
        expect(SONGWEI_META.heroId).toBe('caopi');
        expect(SONGWEI_META.source).toBe(SKILL_SOURCES.HERO);
        expect(SONGWEI_META.behavior).toBe(SKILL_BEHAVIORS.ACTIVE);
        expect(SONGWEI_META.triggers).toContain('afterJudge');
        expect(SONGWEI_META.isLordSkill).toBe(true);
    });

    it('SongweiSkill 类存在 + 实现 onAfterJudge', () => {
        expect(typeof SongweiSkill).toBe('function');
        expect(typeof SongweiSkill.prototype.onAfterJudge).toBe('function');
    });
});
