/**
 * QianxiSkill - 潜袭（马岱）
 *
 * 技能描述：当你使用【杀】对距离为 1 的目标角色造成伤害时，你可以进行判定，
 *   若判定结果不为红桃，你防止此伤害，改为令其减 1 点体力上限。
 *
 * 技能类型：主动技（造成距离 1 目标伤害时询问发动）
 * 触发时点：beforeDamage（造成伤害前）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.js:3150-3200 的 executeQianxi 实现
 * - **P1 bug 修复**：[v2:122](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L122) 旧实现"缺判定分支" —
 *   实际旧实现**有**判定分支，但人类玩家路径冗长（emit response_required + waitForResponse），
 *   新类统一用 askSkillUse 简化路径
 * - **触发条件**：attacker 有潜袭 + 目标 distance===1
 * - **判定逻辑**：判定牌不为红桃 → 减 1 体力上限（最低 1）+ 防止此伤害（context.skipDamage = true）
 * - **重要**：必须在 beforeDamage 时点同步设 context.skipDamage = true（不能异步）
 *   旧实现 line 3196 已正确处理
 * - **状态设计**：无 marker，每次造成距离 1 目标伤害都可发动（无限次）
 *
 * 时点设计：
 * - 用 beforeDamage（已存在，2026-06-10 项目补正）
 * - GameEngine.handleTimingBeforeDamage 加 skillMigration.qianxi 守卫 → dispatchTiming
 * - 当前 handleTimingBeforeDamage 是空 stub（[GameEngine.js:5518](file:///e:/WB/CODE/kimi_sanguosha/server/src/services/GameEngine.js#L5518)）— 需要填充
 *
 * AI 决策：
 * - 旧实现 AI 策略：target.maxHp > 2 时倾向发动；> 1 且 random > 0.3 时也发动
 * - 新类化保留同样策略
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.qianxi 开关切换）：
 * - SkillExecutor.executeQianxi (SkillExecutor.js:3150)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='beforeDamage'（与服务端一致）
 * - 客户端缺判定分支（[v2:122](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L122)）— 新类化已修复
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class QianxiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['beforeDamage']  // 造成伤害前
        }, engine);
    }

    /**
     * 造成伤害前时点：潜袭发动逻辑
     * 完美复刻 SkillExecutor.executeQianxi
     *
     * @param {object} ctx - beforeDamage 上下文 { target, source, amount, type, skipDamage }
     * @param {Player} source - 造成伤害的来源
     */
    async onBeforeDamage(ctx, source) {
        // 1. 必传字段检查
        if (!source || source.isDead) return;
        const { target } = ctx || {};
        if (!target || target.isDead) return;
        const e = this.engine;

        // 2. **触发条件**：attacker 有潜袭 + 目标 distance===1
        const distance = e.calculateDistance(source, target);
        if (distance !== 1) return;

        // 3. 询问发动
        const useQianxi = await e.askSkillUse(source, {
            responseType: 'qianxi',
            skillName: '潜袭',
            reason: `是否发动【潜袭】进行判定？若判定结果不为红桃，防止此伤害并令${target.name}减 1 点体力上限`
        });
        if (!useQianxi) return;

        // 4. 暗双将亮将
        e.checkAndRevealForSkill(source, '潜袭');

        // 5. log + emit
        e.log(`${e.getPlayerLogName(source)} 发动【潜袭】`, 'skill', { playerId: source.id, skill: 'qianxi' });
        e.emit('skill_activated', {
            playerId: source.id,
            skillId: 'qianxi',
            targets: [target.id],
            message: '潜袭：进行判定'
        });

        // 6. 判定（attacker 拥有判定权）
        const qianxiJudgeCard = {
            name: '潜袭', key: 'qianxi',
            toJSON() { return { name: this.name, key: this.key }; }
        };
        const judgeCard = await e.performJudge(source, qianxiJudgeCard);
        if (!judgeCard) return;

        // 7. suit 字段兼容（对象/字符串）
        const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit?.name : judgeCard.suit;
        const isHeart = suitName === 'heart';

        if (!isHeart) {
            // 8a. 不为红桃：减 1 体力上限 + 防伤
            target.maxHp = Math.max(1, target.maxHp - 1);
            if (target.hp > target.maxHp) {
                target.hp = target.maxHp;
            }
            e.log(`【潜袭】判定结果不为红桃，${e.getPlayerLogName(target)} 体力上限减 1，当前体力上限为 ${target.maxHp}`, 'skill', {
                playerId: source.id, skill: 'qianxi', result: 'reduceMaxHp',
                targetId: target.id, newMaxHp: target.maxHp
            });
            e.emit('max_hp_change', {
                playerId: target.id,
                maxHp: target.maxHp,
                hp: target.hp,
                reason: 'qianxi',
                sourceId: source.id
            });
            // **同步**设置 ctx.skipDamage（必须在 beforeDamage 时点同步改写）
            if (ctx) ctx.skipDamage = true;
        } else {
            // 8b. 红桃：效果未触发
            // 修复（2026-07-09）：避免与 JudgeSystem 判定结果日志重复
            // JudgeSystem 已输出"【潜袭】判定结果：未通过"，此处不再重复输出判定结果
        }
    }

    /**
     * AI 决策：target.maxHp > 2 时倾向发动（减 1 仍可存活）
     * - maxHp > 1 且 random > 0.3 时也发动（项目规则）
     * - maxHp <= 1 时不发动（已是最小）
     */
    aiShouldActivate(player, context, gameState) {
        const target = context?.target;
        if (!target) return { activate: false, reason: 'no_target' };
        if (target.maxHp <= 1) {
            return { activate: false, reason: 'target_already_min_hp' };
        }
        if (target.maxHp > 2) {
            return { activate: true, reason: 'high_max_hp_target' };
        }
        // maxHp === 2 时按概率决定
        return { activate: Math.random() > 0.3, reason: 'medium_max_hp_target' };
    }
}

/**
 * 潜袭技能元数据
 * 与 shared/skills.js 中的 qianxi 元数据完全一致
 */
export const QIANXI_META = {
    id: 'qianxi',
    name: '潜袭',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['beforeDamage'],
    revealBehavior: 'prompt',
    description: '当你使用【杀】对距离为 1 的目标角色造成伤害时，你可以进行判定，若判定结果不为红桃，你防止此伤害，改为令其减 1 点体力上限。'
};
