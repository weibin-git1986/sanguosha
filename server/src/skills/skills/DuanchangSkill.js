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

        // Bug 17 修复（2026-07-21）：锁定技使用"生效"而非"发动"
        // 复用 LockedSkill.logLockedSkillActivation 公共方法（避免重复字符串拼接）
        this.logLockedSkillActivation(self, `${e.getPlayerLogName(killer)}失去所有武将技能`, { targetId: killer.id });
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'duanchang',
            targets: [killer.id],
            message: '断肠：击杀者失去所有武将技能',
            timestamp: Date.now()
        });

        // 失去所有武将技能
        // 修复（2026-07-15，Bug #5）：官方规则"失去所有武将技能"不含装备技能。
        //   原实现调用 removeAllSkillsFromPlayer 会移除所有技能（含装备技能）。
        //   改用 removeHeroSkillsFromPlayer，仅移除 source === HERO 的技能，保留装备技能。
        //   复用 SkillRegistry 公共方法，遵循责权区分原则（技能移除归 SkillRegistry）。
        killer.skills = [];
        killer.lostAllSkills = true;
        if (e.skillRegistry) {
            e.skillRegistry.removeHeroSkillsFromPlayer(killer);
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
