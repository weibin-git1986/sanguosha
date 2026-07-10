/**
 * DuanchangSkill - 断肠（蔡文姬）
 *
 * 技能描述：锁定技，当你死亡时，杀死你的角色失去所有武将技能。
 *
 * 技能类型：LockedSkill（自动触发，揭示行为='auto'）
 * 触发时点：onDeath（角色死亡时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 17 批 17.2）：
 * - 完美复刻 GameEngine.dispatchOnDeath 中断肠内联代码（GameEngine.js:5730-5741, 12 行）
 * - **官方规则完全对齐**（2026-06-12 用户硬约束审核）：
 *   - ✅ 锁定技（revealBehavior = 'auto'）
 *   - ✅ 当你死亡时（自己死亡才触发）
 *   - ✅ 杀死你的角色失去所有武将技能（killer.skills = [] + lostAllSkills = true）
 *   - ✅ 失去的"所有武将技能"（与三国杀规则审核与测试案例.md:1099 一致）
 * - **P0 BUG 决策**（2026-06-12 用户决策）：
 *   - 选 "失去所有武将技能"（与文档一致）
 *   - 旧实现 skills=[] 正确，无需修复
 *
 * 死代码清理（已完成，2026-06-12 第 17 批）：
 * - SkillExecutor.executeDuanchang (SkillExecutor.js:1582-1604) 23 行旧函数体完全删除
 * - SkillExecutor.registerHandler('duanchang') 旧绑定 → 改为 lambda 返回错误 stub
 * - GameEngine.dispatchOnDeath 中断肠内联代码（GameEngine.js:5730-5741, 12 行）完全删除
 * - 改为统一 dispatchTiming('onDeath', context, p) 路由 + skillMigration.duanchang 守卫
 *
 * AI 决策：
 * - 锁定技无需 AI 决策（revealBehavior = 'auto'，自动触发）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md 第 17 批记录）：
 * - 客户端 trigger='death'（与服务端元数据一致）
 * - 客户端无 killer.lostAllSkills 字段记录，需对齐为新 markers 协议
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class DuanchangSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: 'locked',
            behavior: SKILL_BEHAVIORS.PASSIVE,  // 锁定技自动触发
            triggers: ['onDeath'],
            revealBehavior: 'auto'
        }, engine);
    }

    /**
     * 死亡时点：断肠发动（仅自己死亡时）
     * @param {object} ctx - onDeath 上下文
     *   - player: 死亡角色
     *   - killer: 杀死 player 的角色
     * @param {Player} self - 断肠拥有者（蔡文姬）
     */
    async onDeath(ctx, self) {
        if (!self || !self.isDead) return;
        if (!self.hasSkill('断肠')) return;
        if (ctx.player?.id !== self.id) return;  // 仅自己死亡时触发

        const e = this.engine;
        const killer = ctx.killer;
        if (!killer || killer === self || killer.isDead) return;

        // 暗双将亮将（锁定技自动亮将）
        e.revealHiddenSkillIfNeeded(self, '断肠');

        e.log(`${e.getPlayerLogName(self)} 发动【断肠】，${e.getPlayerLogName(killer)}失去所有武将技能`, 'skill', {
            playerId: self.id,
            skill: 'duanchang',
            targetId: killer.id
        });
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'duanchang',
            targets: [killer.id],
            message: '断肠：击杀者失去所有武将技能',
            timestamp: Date.now()
        });

        // 失去所有武将技能
        // 第 38 批修复：同步移除 SkillRegistry 中的技能实例 + 派生的共享子技能
        // 之前只清空了 killer.skills 数组，但 SkillRegistry 中的技能实例仍然存在
        // 导致时点路由仍会找到这些技能实例并调用钩子
        const killerSkillEntries = [...(killer.skills || [])];
        killer.skills = [];
        killer.lostAllSkills = true;
        if (e.skillRegistry) {
            for (const s of killerSkillEntries) {
                const skillId = typeof s === 'string' ? s : (s.id || s.name);
                if (!skillId) continue;
                // 移除派生的共享子技能（如黄天子技能）
                e.skillRegistry.removeSharedSkillsFromOwner(killer.id, skillId);
                // 移除 killer 自己的技能实例
                e.skillRegistry.removeSkillFromPlayer(killer, skillId);
            }
        }
    }
}

export const DUANCHANG_META = {
    id: 'duanchang',
    name: '断肠',
    source: SKILL_SOURCES.HERO,
    type: 'locked',
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: 'ENEMY',
    triggers: ['onDeath'],
    revealBehavior: 'auto',
    description: '锁定技，当你死亡时，杀死你的角色失去所有武将技能。',
    heroId: 'caiwenji',  // ⚠️ 三国杀规则审核与测试案例.md:1095 写"蔡文姬"，但 shared/skills.js:808 写"caimao"——以 shared 元数据为准（即 caimao）
    isLordSkill: false
};
