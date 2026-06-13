/**
 * SkillExecutor 单元测试
 *
 * 第 23 批（2026-06-12）：彻底清理双轨后
 * - executeZhiheng（制衡）/executeJijiu（急救）等所有迁移完成的技能
 *   旧死代码已完全删除（SkillExecutor.executeSkill 默认返回"未知技能"）
 * - 4 个装备技能（zhangba/keji/shuangxiong/jiuchi）保留在 SkillExecutor 中
 *   （因为它们不在 shared/skills.js 的 SKILL_DATABASE 中）
 * - 原有 S-1/M-3/M-2 修复测试已删除（测试目标已不存在）
 */
import { describe, it, expect } from 'vitest';
import { SkillExecutor } from '../../src/services/SkillExecutor.js';

describe('SkillExecutor - 第 23 批：迁移后状态', () => {
    it('4 个装备技能（zhangba/keji/shuangxiong/jiuchi）作为 fallback handler 保留', () => {
        const gameEngine = {
            log: () => {},
            emit: () => {},
            getCurrentPlayer: () => null,
        };
        const executor = new SkillExecutor(gameEngine);
        // 4 个装备技能方法应存在
        expect(typeof executor.executeZhangba).toBe('function');
        expect(typeof executor.executeKeji).toBe('function');
        expect(typeof executor.executeShuangxiong).toBe('function');
        expect(typeof executor.executeJiuchi).toBe('function');
    });

    it('未注册的技能（迁移完成的技能）返回 success:false（"未知技能"）', async () => {
        const gameEngine = {
            log: () => {},
            emit: () => {},
            getCurrentPlayer: () => null,
        };
        const executor = new SkillExecutor(gameEngine);
        // 制衡/急救/反馈/刚烈/雷击/遗计/行殇/断肠/放逐/法恩/焚城/涅盘/潜袭 — 都已迁移
        const migratedSkills = [
            'zhiheng', 'jijiu', 'fankui', 'ganglie', 'leiji', 'yiji',
            'hangshang', 'duanchang', 'fangzhu', 'faen', 'fencheng',
            'niepan', 'qianxi', 'jianxiong', 'wusheng', 'longdan',
            'lianying', 'tuxi', 'yingzi', 'luoyi', 'guicai', 'guidao',
            'jizhi', 'biyue', 'guanxing', 'juece', 'jieyin', 'beige',
            'songwei', 'luoying', 'liuli', 'jiuyuan', 'mashu', 'qicai'
        ];
        for (const skill of migratedSkills) {
            const result = await executor.executeSkill(skill, { id: 'p1', handCards: [] }, [], {});
            expect(result.success).toBe(false);
            expect(result.error).toContain('未知技能');
        }
    });

    it('M-2 修复：调用未注册技能时 error 给出技能名', async () => {
        const gameEngine = {
            log: () => {},
            emit: () => {},
            getCurrentPlayer: () => null,
        };
        const executor = new SkillExecutor(gameEngine);
        const result = await executor.executeSkill('nonexistent_skill', { id: 'p1', handCards: [] }, [], {});
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/未知技能.*nonexistent_skill/);
    });
});
