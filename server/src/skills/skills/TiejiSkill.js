/**
 * TiejiSkill - 铁骑（马超）
 *
 * 技能描述：当你使用【杀】指定目标后，你可以进行判定，若结果为红色，该角色不能使用【闪】响应此【杀】。
 * 技能类型：主动技（type: 'active'）
 * 触发时点：canRespondShan（询问目标能否响应闪时）
 * 效果：
 *   1. sourcePlayer（出杀者）选择是否发动
 *   2. 若发动：进行判定
 *   3. 若判定为红色：context.responded = false（目标不能闪）
 *   4. 若判定为黑色：效果不触发
 *
 * 设计说明（方案 E：技能类化迁移 + #10 铁骑统一 dispatchTiming）：
 * - 完美复刻 GameEngine.handleTimingCanRespondShan 中铁骑的处理逻辑
 * - 通过统一时点 canRespondShan 注册（不是 onShaUse 之后）
 * - 状态：每次使用杀时询问，不需持久化状态
 * - 复用 SkillExecutor.askSkillUse 通用网络通信
 * - 复用 GameEngine.performJudge 通用判定
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 *
 * 时点路由说明（#10 统一 dispatchTiming 签名，2026-06-27）：
 * - 铁骑的真实时点应该是"使用杀后 + 目标响应闪前"——即 canRespondShan 时点
 * - 触发者（sourcePlayer）的铁骑，影响目标（target）的响应能力
 *
 * 拥有者检查（2026-07-25 架构修复）：
 * - triggerTiming 阶段2 按座次逆时针遍历所有玩家，对每个玩家调用 dispatchTiming
 * - 必须在 onCanRespondShan 开头检查 this.isOwnedBy(_owner)，确保只有铁骑拥有者
 *   （即出杀者）才执行逻辑，避免场上其他玩家的铁骑实例被错误触发
 * - 复用 BaseSkill.isOwnedBy 公共辅助函数
 *
 * 旧实现位置（已下沉到本类，GameEngine 内联代码已删除）：
 * - GameEngine.handleTimingCanRespondShan (GameEngine.js, 铁骑分支)
 * - SkillExecutor.executeTieji (SkillExecutor.js, 已死代码)
 * - OnlineSkillHandler.executeTieji (OnlineSkillHandler.js, 已死代码+bug)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 联机版 executeTieji 旧实现直接 cannotBeDodged=true（漏判定）已清理
 * - 元数据已统一为 ACTIVE 类型（之前错标 PASSIVE）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS, isShaCard } from '../BaseSkill.js';

export class TiejiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['canRespondShan']
        }, engine);
    }

    /**
     * 暗将状态下允许时点触发（2026-07-25 架构修复）
     * 铁骑亮将时机=出杀时询问发动（玩家选择发动时由 checkAndRevealForSkill 亮将）
     * 重写返回 true，让 _collectTimingCandidates 的 isHidden 守卫放行
     * isOwnedBy 检查确保只有出杀者（铁骑拥有者）才执行逻辑
     */
    shouldDispatchWhenHidden() {
        return true;
    }

    /**
     * canRespondShan 时点：铁骑发动逻辑
     * 完美复刻 GameEngine.handleTimingCanRespondShan 中铁骑的处理
     *
     * 拥有者检查（2026-07-25 架构修复）：
     * - triggerTiming 阶段2 按座次遍历所有玩家，每个玩家的铁骑实例都会被调用
     * - 必须检查 this.isOwnedBy(_owner)，确保只有出杀者（铁骑拥有者）才执行逻辑
     * - _owner 参数 = 被遍历的玩家（dispatchTiming 第三参数）
     *
     * @param {object} context - { player(目标), sourcePlayer(出杀者), card, responded, reason, ... }
     * @param {Player} _owner - 被遍历的玩家（应等于 sourcePlayer 才执行）
     */
    async onCanRespondShan(context, _owner) {
        const e = this.engine;
        const { player: target, sourcePlayer, card } = context;

        if (!sourcePlayer || sourcePlayer.isDead) return;
        if (!target) return;
        if (context.responded === false) return; // 已被前面的监听器拒绝

        // 修复（2026-07-13）：原未校验 card 是否为杀，导致 AOE（万箭齐发/南蛮入侵）走
        //   canRespondShan 时点时铁骑也被错误触发。
        //   官方规则：铁骑仅在"使用【杀】指定目标后"触发；AOE 锦囊不是杀。
        //   复用 isShaCard 公共辅助函数（shared 层统一杀判定）
        if (!card || !isShaCard(card)) return;

        // 拥有者检查（2026-07-25 架构修复）：
        // triggerTiming 阶段2 遍历所有玩家，每个玩家的铁骑实例都会被调用
        // 必须检查 this.isOwnedBy(sourcePlayer)，确保只有出杀者（铁骑拥有者）才执行
        // 注意：不能检查 this.isOwnedBy(_owner)，因为 _owner 参数 = 被遍历的玩家 = this._owner，
        //       该检查恒为 true，无法过滤非拥有者触发的场景
        // 复用 BaseSkill.isOwnedBy 公共辅助函数
        if (!this.isOwnedBy(sourcePlayer)) return;

        // 询问 sourcePlayer 是否发动铁骑
        const useTieji = await e.askSkillUse(sourcePlayer, {
            responseType: 'tieji',
            skillName: '铁骑',
            reason: `是否发动【铁骑】进行判定？若判定为红色，${target.name} 不能使用【闪】响应此${card?.name || '牌'}`,
            extraEmitData: { targetId: target.id }
        });

        if (!useTieji) return;

        e.checkAndRevealForSkill(sourcePlayer, '铁骑');
        e.log(
            `${e.getPlayerLogName(sourcePlayer)} 发动【铁骑】`,
            'skill',
            { playerId: sourcePlayer.id, skill: 'tieji' }
        );
        e.emit('skill_activated', {
            playerId: sourcePlayer.id,
            skillId: 'tieji',
            targets: [target.id],
            message: '铁骑：进行判定'
        });

        // 判定
        const tiejiJudgeCard = {
            name: '铁骑',
            key: 'tieji',
            toJSON() { return { name: '铁骑', key: 'tieji' }; }
        };
        const judgeCard = await e.performJudge(sourcePlayer, tiejiJudgeCard);
        if (!judgeCard) return;

        const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
        const isRed = suitName === 'heart' || suitName === 'diamond';

        if (isRed) {
            context.responded = false;
            // 第 24 批修复（2026-07-09）：reason 用中文名，避免日志暴露英文 ID 'tieqi'
            context.reason = '铁骑';
            // 第 27 批修复（2026-07-09）：移除"不能使用闪"日志，避免与 ShanResponseSystem 的
            // "不可响应【杀】（铁骑）"日志重复。ShanResponseSystem 统一输出不可响应日志。
            // 此处只设置 responded=false + reason，ShanResponseSystem 会输出完整日志。
        } else {
            // 修复（2026-07-09）：避免与 JudgeSystem 判定结果日志重复
            // JudgeSystem 已输出"【铁骑】判定结果：未通过"，此处不再重复输出判定结果
            // 红色时保留效果日志（明确告知"不能使用闪"），黑色时无需额外说明
        }
    }

    /**
     * AI 决策
     * 铁骑对 sourcePlayer 总是有利的（除非目标无闪或目标有锁定闪技能）
     * 简化决策：默认发动
     */
    aiShouldActivate(player, context, gameState) {
        // sourcePlayer 就是铁骑的拥有者
        if (!context?.target) return { activate: false, reason: 'no_target' };
        // 目标已经标记 responded=false（其他技能已生效）就跳过
        if (context.responded === false) {
            return { activate: false, reason: 'already_blocked' };
        }
        return { activate: true, reason: 'red_judge_chance' };
    }

    /**
     * 铁骑无目标选择（自动判定目标 = 杀的目标）
     */
    aiSelectTarget(player, candidates, context, gameState) {
        return null;
    }

    /**
     * 判定生效判定钩子（第 25 批 2026-07-09）
     *
     * 铁骑规则：判定结果为红色（红桃/方块）→ 生效（令目标不可出闪）
     *
     * @param {object} judgeCard - 判定牌对象（含 key/name）
     * @param {object} resultCard - 判定结果牌
     * @returns {boolean|null} true=红色生效 / false=黑色未生效 / null=非铁骑判定
     */
    checkJudgeEffectiveness(judgeCard, resultCard) {
        if (judgeCard?.key !== 'tieji') return null;
        return resultCard?.suit === 'heart' || resultCard?.suit === 'diamond';
    }
}

/**
 * 铁骑技能元数据
 * 与 shared/skills.js 中的 tieji 元数据完全一致
 */
export const TIEJI_META = {
    id: 'tieji',
    name: '铁骑',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'ENEMY',
    triggers: ['canRespondShan'],
    revealBehavior: 'prompt',  // 与 shared/skills.js 对齐：玩家选择是否发动（checkAndRevealForSkill）
    description: '当你使用【杀】指定目标后，你可以进行判定，若结果为红色，该角色不能使用【闪】响应此【杀】。'
};
