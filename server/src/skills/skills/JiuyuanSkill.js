/**
 * JiuyuanSkill - 救援（孙权 - 主公技）
 *
 * 技能描述：主公技，吴势力角色在你濒死时对你使用【桃】，你额外回复1点体力。
 *
 * 技能类型：LordSkill（主公技） + LockedSkill（锁定技）
 * 触发方式：modifyHealAmount 时点
 *
 * 设计说明（方案 E：技能类化迁移，第 21 批）：
 * - 挂 modifyHealAmount 时点（已存在的统一时点，语义对得上"修改回复量"）
 * - **官方规则完全对齐**（2026-06-12 用户硬约束审核）：
 *   - ✅ 仅孙权主公可触发
 *   - ✅ 仅吴势力其他角色对孙权使用桃
 *   - ✅ 仅**濒死状态时**（用户决策 2026-06-12："仅濒死时触发（推荐，对齐官方）"）
 *   - ✅ 额外回复1点体力（healAmount += 1）
 * - **项目级 bug 修复**（2026-06-12）：
 *   - GameEngine.js:4765 registerTimingHandler('modifyHealAmount', this.handleTimingModifyHealAmount)
 *   - **handleTimingModifyHealAmount 函数从未定义**！这是 registerTimingHandler 引用未定义的项目级 bug
 *   - 修复方案：本类迁移的同时，在 GameEngine 中补全该函数实现 skillMigration.jiuyuan 守卫
 *
 * 旧实现状态（2026-06-12 排查）：
 * - SkillExecutor.executeJiuyuan 不存在
 * - GameEngine 中无任何 'jiuyuan'/'救援' 相关代码
 * - **服务端完全未实现**！客户端 [Player.js:1466-1471](file:///e:/WB/CODE/kimi_sanguosha/js/core/Player.js#L1466-L1471) 有实现但服务端无对应
 * - 这是**P0 缺失功能**
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='healBonus'（UI 分类字段），无 effectCategory
 * - 客户端无濒死状态检查（应修复以对齐官方规则）
 * - 元数据已统一为 LORD 类型
 */

import { BaseSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class JiuyuanSkill extends BaseSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: SKILL_TYPES.LORD,
            behavior: SKILL_BEHAVIORS.PASSIVE,  // 锁定型主公技
            triggers: ['modifyHealAmount']
        }, engine);
    }

    /**
     * 修改回复量时点
     * 完美复刻 官方规则"吴势力角色在你濒死时对你使用【桃】，你额外回复1点体力"
     *
     * @param {object} ctx - modifyHealAmount context
     *   { player, target, healAmount, source } - 注：source 不一定存在
     * @param {Player} player - 当前玩家（target 角色，即孙权）
     */
    onModifyHealAmount(ctx, player) {
        if (!this._canTrigger(ctx, player)) return;

        // 满足所有条件 → 回复量 +1
        ctx.healAmount += 1;
        this.engine.revealHiddenSkillIfNeeded?.(player, '救援');

        this.engine.log(`${this.engine.getPlayerLogName(player)} 发动【救援】，额外回复1点体力`, 'skill', { playerId: player.id, skill: 'jiuyuan' });
        this.engine.emit?.('skill_activated', {
            playerId: player.id,
            skillId: 'jiuyuan',
            message: '救援：吴势力角色用桃，回复+1',
            timestamp: Date.now()
        });
    }

    /**
     * 检查救援是否可以触发
     * @returns {boolean}
     *
     * 架构修复（2026-07-28 用户硬约束）：
     *   - 不硬编码武将名（如 'sunquan'），改用身份检查
     *   - 主公技实例在 attachToPlayer 时已通过 _canPlayerOwnLordSkill 过滤，
     *     只有主公才能拥有主公技；且救援实例只挂在选了孙权的玩家身上
     *     （由武将技能配置决定，非硬编码）
     *   - 因此 player.role === 'lord' + isOwnedBy(player) 已足够确保
     *     "拥有救援技能的主公"这一条件，无需检查具体武将名
     */
    _canTrigger(ctx, player) {
        if (!ctx || !player || player.isDead) return false;
        // 主公技身份检查：只有主公才能触发（主公技实例只挂在主公身上）
        if (player.role !== 'lord') return false;
        // 拥有者检查：确保当前遍历的玩家是救援技能的拥有者
        if (!this.isOwnedBy(player)) return false;
        // 必须有 source（谁对主公用了桃）
        const source = ctx.source || ctx.player;
        if (!source) return false;
        if (source.id === player.id) return false;  // 自己对自己用桃不触发
        // 仅吴势力其他角色（孙权是吴势力主公，救援要求吴势力角色用桃）
        if (source.faction !== 'wu') return false;
        // 仅濒死状态时（2026-06-12 用户决策："仅濒死时触发"对齐官方）
        if (player.hp > 0) return false;
        return true;
    }

    /**
     * 锁定技特性：永远发动
     */
    aiShouldActivate(player, context, gameState) {
        return { activate: true, reason: 'lord_locked' };
    }
}

/**
 * 救援技能元数据
 * 与 shared/skills.js 中的 jiuyuan 元数据完全一致
 */
export const JIUYUAN_META = {
    id: 'jiuyuan',
    name: '救援',
    source: SKILL_SOURCES.HERO,
    type: SKILL_TYPES.LORD,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: 'SELF',
    triggers: ['modifyHealAmount'],
    revealBehavior: 'auto',  // 锁定技在濒死用桃时自动亮将
    description: '主公技，吴势力角色在你濒死时对你使用【桃】，你额外回复1点体力。',
    heroId: 'sunquan'
};
