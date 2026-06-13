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
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 GameEngine.handleTimingCanRespondShan 中铁骑的处理逻辑
 * - 通过统一时点 canRespondShan 注册（不是 onShaUse 之后）
 * - 状态：每次使用杀时询问，不需持久化状态
 * - 复用 SkillExecutor.askSkillUse 通用网络通信
 * - 复用 GameEngine.performJudge 通用判定
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 *
 * 时点路由说明（重要）：
 * - 铁骑的真实时点应该是"使用杀后 + 目标响应闪前"——即 canRespondShan 时点
 * - 触发者（sourcePlayer）的铁骑，影响目标（target）的响应能力
 * - dispatchTiming 接收的 player 参数代表"被检查的玩家"，所以需要特殊处理：
 *   本类内部判断 sourcePlayer.id === 自己的 owner.id（player.id）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.tieji 开关切换）：
 * - GameEngine.handleTimingCanRespondShan (GameEngine.js:5283-5318)
 * - SkillExecutor.executeTieji (SkillExecutor.js:3085-3120, 已死代码)
 * - OnlineSkillHandler.executeTieji (OnlineSkillHandler.js:959-973, 已死代码+bug)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 联机版 executeTieji 旧实现直接 cannotBeDodged=true（漏判定）已清理
 * - 元数据已统一为 ACTIVE 类型（之前错标 PASSIVE）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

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
     * canRespondShan 时点：铁骑发动逻辑
     * 完美复刻 GameEngine.handleTimingCanRespondShan 中铁骑的处理
     *
     * 注意：player 参数在这里是"被检查的目标"，而 sourcePlayer 是出杀者。
     * 铁骑的拥有者是 sourcePlayer，所以本方法要检查 sourcePlayer 是否有铁骑。
     *
     * @param {object} context - { player(目标), sourcePlayer(出杀者), card, responded, reason, ... }
     * @param {Player} _target - 被检查能否响应的目标（本技能不关心，但接口要求）
     */
    async onCanRespondShan(context, _target) {
        const e = this.engine;
        const { player: target, sourcePlayer, card } = context;

        if (!sourcePlayer || sourcePlayer.isDead) return;
        if (context.responded === false) return; // 已被前面的监听器拒绝

        // 铁骑的拥有者是 sourcePlayer
        if (!this._isOwnedBy(sourcePlayer)) return;

        // 询问 sourcePlayer 是否发动铁骑
        const useTieji = await e.skillExecutor.askSkillUse(sourcePlayer, {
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
            context.reason = 'tieqi';
            e.log(
                `【铁骑】判定结果为红色，${e.getPlayerLogName(target)} 不能使用【闪】！`,
                'skill',
                { playerId: sourcePlayer.id, skill: 'tieqi' }
            );
        } else {
            e.log(`【铁骑】判定结果为黑色，效果未触发`, 'system');
        }
    }

    /**
     * 检查本技能是否归属于 sourcePlayer
     * 铁骑的触发者是出杀者（sourcePlayer），不是被检查能否响应的目标（player）
     */
    _isOwnedBy(sourcePlayer) {
        return sourcePlayer.skillInstances?.has(this.id) ||
               (sourcePlayer.skills || []).some(s => {
                   const sid = typeof s === 'string' ? s : (s?.id || s?.name);
                   return sid === this.id;
               });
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
    revealBehavior: 'auto',  // 暗双将模式自动亮将（checkAndRevealForSkill）
    description: '当你使用【杀】指定目标后，你可以进行判定，若结果为红色，该角色不能使用【闪】响应此【杀】。'
};
