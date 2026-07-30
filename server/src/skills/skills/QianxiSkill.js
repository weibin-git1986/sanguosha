/**
 * QianxiSkill - 潜袭（马岱）
 *
 * 技能描述：当你使用【杀】对距离为 1 的目标角色造成伤害时，你可以进行判定，
 *   若判定结果不为红桃，你防止此伤害，改为令其减 1 点体力上限。
 *
 * 技能类型：主动技（杀命中前询问发动）
 * 触发时点：beforeShaHit（杀命中伤害前时点）
 *
 * 设计说明（方案 E：技能类化迁移 + 2026-07-20 Bug 修复）：
 * - **P1 bug 修复**：[v2:122](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L122) 旧实现"缺判定分支" —
 *   实际旧实现**有**判定分支，但人类玩家路径冗长（emit response_required + waitForResponse），
 *   新类统一用 askSkillUse 简化路径
 * - **2026-07-20 Bug 修复**：
 *   - Bug 1（触发条件错误）：原实现监听 `beforeDamage` 时点（所有伤害共用），
 *     未检查伤害是否来自【杀】，导致【万箭齐发】等非杀伤害也触发。
 *     修复：迁移到 `beforeShaHit` 时点（杀专属，与寒冰剑对齐），自动保证只在杀流程中触发。
 *   - Bug 2（重复触发）：原实现设置 `ctx.skipDamage = true`，
 *     但 `DamageSystem.dealDamageAsync` 在 beforeDamage 时点后只检查 `cancelled`，不识别 `skipDamage`，
 *     导致伤害继续结算（既减体力上限又造成伤害）。
 *     修复：迁移到 `beforeShaHit` 时点后，`ShaUseSystem` 在该时点后正确检查 `skipDamage`（与寒冰剑一致）。
 *
 * - **触发条件**：attacker 有潜袭 + 目标 distance===1（beforeShaHit 时点自动保证只在杀流程触发）
 * - **判定逻辑**：判定牌不为红桃 → 减 1 体力上限（最低 1）+ 防止此伤害（ctx.skipDamage = true）
 * - **重要**：必须在 beforeShaHit 时点同步设 ctx.skipDamage = true（不能异步）
 *   ShaUseSystem.handleTimingBeforeShaHit 调用后立即检查 ctx.skipDamage 跳过 dealDamageAsync
 * - **状态设计**：无 marker，每次造成距离 1 目标伤害都可发动（无限次）
 *
 * 时点设计（2026-07-20 修正）：
 * - 用 beforeShaHit（杀命中前时点，与寒冰剑对齐）
 * - ShaUseSystem.handleTimingBeforeShaHit 中通过 SkillRegistry.dispatchTiming('beforeShaHit', context, attacker) 触发
 * - ctx = { attacker, target, damage, damageElement, skipDamage }
 * - 不再监听 beforeDamage 时点，避免被万箭齐发/南蛮入侵/火攻/决斗等非杀伤害误触发
 *
 * AI 决策：
 * - 旧实现 AI 策略：target.maxHp > 2 时倾向发动；> 1 且 random > 0.3 时也发动
 * - 新类化保留同样策略
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class QianxiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['beforeShaHit']  // 杀命中伤害前（与寒冰剑对齐，确保只在杀流程触发）
        }, engine);
    }

    /**
     * 暗将状态下允许时点触发（2026-07-25 架构修复）
     * 潜袭亮将时机=出杀时询问发动（玩家选择发动时由 checkAndRevealForSkill 亮将）
     * 重写返回 true，让 _collectTimingCandidates 的 isHidden 守卫放行
     * isOwnedBy 检查确保只有出杀者（潜袭拥有者）才执行逻辑
     */
    shouldDispatchWhenHidden() {
        return true;
    }

    /**
     * 杀命中伤害前时点：潜袭发动逻辑
     * 完美复刻 SkillExecutor.executeQianxi，并对齐寒冰剑的时点设计
     *
     * 拥有者检查（2026-07-25 架构修复）：
     * - triggerTiming 阶段2 按座次遍历所有玩家，每个玩家的潜袭实例都会被调用
     * - 必须检查 this.isOwnedBy(player)，确保只有潜袭拥有者（出杀者）才执行逻辑
     * - player 参数 = 被遍历的玩家（dispatchTiming 第三参数）
     *
     * @param {object} ctx - beforeShaHit 上下文 { attacker, target, damage, damageElement, skipDamage }
     * @param {Player} player - 被遍历的玩家（应等于 ctx.attacker 才执行）
     */
    async onBeforeShaHit(ctx, player) {
        // 1. 必传字段检查
        const attacker = ctx?.attacker || player;
        if (!attacker || attacker.isDead) return;
        const { target } = ctx || {};
        if (!target || target.isDead) return;
        const e = this.engine;

        // 1.1 拥有者检查（2026-07-25 架构修复）：
        //     triggerTiming 阶段2 遍历所有玩家，每个玩家的潜袭实例都会被调用
        //     必须检查 this.isOwnedBy(attacker)，确保只有出杀者（潜袭拥有者）才执行
        //     注意：不能检查 this.isOwnedBy(player)，因为 player 参数 = 被遍历的玩家 = this._owner，
        //           该检查恒为 true，无法过滤非拥有者触发的场景
        //     复用 BaseSkill.isOwnedBy 公共辅助函数
        if (!this.isOwnedBy(attacker)) return;

        // 2. **触发条件**：attacker 有潜袭 + 目标 distance===1
        //    （beforeShaHit 时点已自动保证只在杀流程触发，无需再检查 isShaCard）
        const distance = e.calculateDistance(attacker, target);
        if (distance !== 1) return;

        // 3. 询问发动
        // 修复（2026-07-28）：补传 extraEmitData.targetId，让 askSkillUse 能为 AI 构建
        //   完整的 context（含 target），否则 aiShouldActivate 因 context.target 为 null
        //   直接返回 { activate: false }，AI 永远不发动潜袭
        //   与铁骑（TiejiSkill.js:102）、法恩（FaenSkill.js:64）保持一致
        const useQianxi = await e.askSkillUse(attacker, {
            responseType: 'qianxi',
            skillName: '潜袭',
            reason: `是否发动【潜袭】进行判定？若判定结果不为红桃，防止此伤害并令${target.name}减 1 点体力上限`,
            extraEmitData: { targetId: target.id }
        });
        if (!useQianxi) return;

        // 4. 暗双将亮将
        e.checkAndRevealForSkill(attacker, '潜袭');

        // 5. log + emit
        e.log(`${e.getPlayerLogName(attacker)} 发动【潜袭】`, 'skill', { playerId: attacker.id, skill: 'qianxi' });
        e.emit('skill_activated', {
            playerId: attacker.id,
            skillId: 'qianxi',
            targets: [target.id],
            message: '潜袭：进行判定'
        });

        // 6. 判定（attacker 拥有判定权）
        const qianxiJudgeCard = {
            name: '潜袭', key: 'qianxi',
            toJSON() { return { name: this.name, key: this.key }; }
        };
        const judgeCard = await e.performJudge(attacker, qianxiJudgeCard);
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
                playerId: attacker.id, skill: 'qianxi', result: 'reduceMaxHp',
                targetId: target.id, newMaxHp: target.maxHp
            });
            e.emit('max_hp_change', {
                playerId: target.id,
                maxHp: target.maxHp,
                hp: target.hp,
                reason: 'qianxi',
                sourceId: attacker.id
            });
            // **同步**设置 ctx.skipDamage（必须在 beforeShaHit 时点同步改写）
            // ShaUseSystem 在 dispatchTiming 返回后检查 ctx.skipDamage，跳过 dealDamageAsync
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
    triggers: ['beforeShaHit'],
    revealBehavior: 'prompt',
    description: '当你使用【杀】对距离为 1 的目标角色造成伤害时，你可以进行判定，若判定结果不为红桃，你防止此伤害，改为令其减 1 点体力上限。'
};
