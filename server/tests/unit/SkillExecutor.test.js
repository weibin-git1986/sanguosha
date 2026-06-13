/**
 * SkillExecutor 单元测试
 *
 * 第 24 批 P1+P2 合并（2026-06-13）— zhangba 完全迁出后：
 * - SkillExecutor 不再持有任何 active 技能实现
 *   - zhangba → ZhangbaSkill.js（onActivateSkill 时点 + dispatchTiming）
 *   - jiuchi/shuangxiong/keji → 已删除
 * - 通用辅助方法保留：requestPlayerChoice / requestCard / discardEquip / askSkillUse / askAndPick
 *   （P3 阶段 3.3 将下放到 GameEngine）
 * - 查询方法保留：getActiveSkills / getConvertSkills
 *   （P3 阶段 3.5 将整合到 SkillRegistry）
 * - SkillEffectHandler 仍为独立类（P3 阶段 3.6 处理）
 *
 * 旧 API 已删除（硬约束"死代码直接删"）：
 *   executeSkill / skillHandlers / registerHandler / registerDefaultHandlers / executeZhangba
 *
 * 旧测试 1-3 已删除（测试目标已不存在）
 */
import { describe, it, expect } from 'vitest';
import { SkillExecutor, SkillEffectHandler } from '../../src/services/SkillExecutor.js';

describe('SkillExecutor - 第 24 批 P1+P2 合并（2026-06-13）', () => {
    it('SkillExecutor 正常实例化（无 active 技能）', () => {
        const gameEngine = {
            log: () => {},
            emit: () => {},
            getCurrentPlayer: () => null,
        };
        const executor = new SkillExecutor(gameEngine);
        expect(executor).toBeInstanceOf(SkillExecutor);
        // 死代码已删：executeSkill / executeZhangba / skillHandlers 都不应存在
        expect(executor.executeSkill).toBeUndefined();
        expect(executor.executeZhangba).toBeUndefined();
        expect(executor.skillHandlers).toBeUndefined();
    });

    it('SkillEffectHandler 仍可导出（P3 阶段 3.6 单独处理）', () => {
        expect(SkillEffectHandler).toBeDefined();
        expect(typeof SkillEffectHandler).toBe('function');
    });
});
