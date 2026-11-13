/**
 * LuoyiSkill - 裸衣（马超）
 *
 * 技能描述：摸牌阶段摸牌时，可以少摸一张牌，然后本回合你造成的伤害+1。
 * 技能类型：主动技（type: 'active'）
 * 触发时点：摸牌阶段的 beforeDrawPhase（阶段绑定技能监听点）
 * 效果：
 *   1. 摸牌数 -1（最少 1 张）
 *   2. 本回合【杀】和【决斗】造成的伤害 +1
 *
 * 设计说明（方案 E：技能类化迁移样板）：
 * - 完美复刻现有 DrawPhaseSystem.handleTimingBeforeDrawPhase 中裸衣的处理逻辑
 * - 完美复刻现有 AIBrain.decideLuoyi 的 AI 决策逻辑
 * - 完美复刻现有 SkillExecutor.modifyDamage 中 luoyiPlayers 的伤害加成逻辑
 * - 状态从 engine.luoyiPlayers（全局 Set）迁移到 player.markers.luoyi.active（per-player）
 * - 复用 SkillExecutor.askSkillUse 通用网络通信基础设施
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将基础设施
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.luoyi 开关切换）：
 * - DrawPhaseSystem.handleTimingBeforeDrawPhase (DrawPhaseSystem.js:154-173)
 * - GameEngine.executeLuoyi (GameEngine.js:4119-4123)
 * - AIBrain.decideLuoyi (AIBrain.js:688-697)
 * - SkillExecutor.executeLuoyi (SkillExecutor.js:580-584, 与 GameEngine 重复)
 * - SkillExecutor.modifyDamage 裸衣 +1 (SkillExecutor.js:3357-3360)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端把裸衣注册为 LockedSkill，服务端元数据是 active
 * - 客户端本次不动，文档记录后续批量修正
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS, SHA_KEYS_SET } from '../BaseSkill.js';

/**
 * 强攻牌 key 集合（用于手牌条件检查）
 * 与 AIBrain.decideLuoyi 的判断完全一致：sha / juedou / nanman
 */
const STRONG_ATTACK_KEYS = new Set(['sha', 'juedou', 'nanman']);

export class LuoyiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['beforeDrawPhase', 'turnEndBefore']
        }, engine);
    }

    /**
     * 摸牌阶段时点：裸衣发动逻辑
     * 完美复刻 DrawPhaseSystem.handleTimingBeforeDrawPhase 中裸衣的 4 步处理
     *
     * @param {object} phaseCtx - 摸牌阶段上下文 { player, skip, drawCount, source, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onBeforeDrawPhase(phaseCtx, player) {
        const e = this.engine;

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 裸衣只对"当前回合玩家"生效，非回合玩家的裸衣实例直接跳过
        if (!this.isOwnedBy(phaseCtx.player)) return;

        // 1. 手牌条件检查（与旧逻辑完全一致）
        //    - 手牌有【杀】（任意变体）或【决斗】→ 可以询问
        //    - 或玩家是 AI → 跳过手牌检查（AI 自动获得机会）
        const hasSha = player.handCards.some(c => SHA_KEYS_SET.has(c.key));
        const hasJuedou = player.handCards.some(c => c.key === 'juedou');
        if (!hasSha && !hasJuedou && !player.isAI) {
            return; // 不满足条件，不询问
        }

        // 2. 询问发动（复用 SkillExecutor 通用网络基础设施）
        //    内部会自动调 AIBrain.decideLuoyi（AI 决策）或等待人类玩家响应
        const useLuoyi = await e.askSkillUse(player, {
            responseType: 'luoyi',
            skillName: '裸衣',
            reason: '【裸衣】是否少摸一张牌，使本回合【杀】或【决斗】伤害+1？'
        });

        if (!useLuoyi) return;

        // 3. 发动效果（4 步，与旧逻辑完全一致）
        //    3.1 暗双将模式自动亮将检查
        e.checkAndRevealForSkill(player, '裸衣');

        //    3.2 摸牌数 -1（最少 1 张）
        phaseCtx.drawCount = Math.max(1, phaseCtx.drawCount - 1);

        //    3.3 标记本回合伤害+1（替代 engine.luoyiPlayers.add）
        this.setMarker(player, 'active', true);

        //    3.4 log + emit
        e.log(`${e.getPlayerLogName(player)} 发动【裸衣】，少摸一张牌，本回合杀/决斗伤害+1`, 'skill', {
            playerId: player.id,
            skill: 'luoyi'
        });
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'luoyi',
            message: '裸衣：少摸一张牌，本回合杀/决斗伤害+1'
        });
    }

    /**
     * 伤害加成
     * 官方规则（三国杀完整规则.md:219）：
     *   "摸牌阶段，你可以少摸一张牌，若如此做，本回合你使用【杀】或【决斗】造成的伤害+1"
     *
     * 限制条件（"仅作用于杀和决斗"）由本方法根据 ctx.card.key 自行判断
     * 杀变体：sha / huosha / leisha / bing_sha（与 SHA_KEYS_SET 一致）
     * 决斗：juedou
     *
     * @param {Player} player - 伤害来源
     * @param {Player} target - 伤害目标
     * @param {object} ctx - { damageType, card, ... }
     * @returns {number} 伤害加成（裸衣发动且为杀/决斗 → +1，否则 0）
     */
    getDamageBonus(player, target, ctx) {
        if (!this.getMarker(player, 'active')) return 0;
        const cardKey = ctx?.card?.key;
        if (!cardKey) return 0;
        // 仅对【杀】（含变体）或【决斗】造成的伤害 +1
        if (SHA_KEYS_SET.has(cardKey) || cardKey === 'juedou') return 1;
        return 0;
    }

    /**
     * 回合结束前清除裸衣状态（避免跨回合状态泄露）
     * 官方规则：裸衣效果仅持续当前回合，回合结束后应失效
     * 修复（2026-07-14）：原实现缺失 onTurnEnd 钩子，导致裸衣状态跨回合持续
     *
     * @param {object} ctx - 回合结束上下文
     * @param {Player} player - 当前回合玩家
     */
    onTurnEndBefore(ctx, player) {
        if (!player) return;
        // 架构修复（P2）：triggerTiming 阶段2 按座次遍历所有玩家
        // 裸衣只对"当前回合玩家"生效，非回合玩家的裸衣实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;
        this.clearMarkers(player);
    }

    /**
     * AI 决策
     * 完美复刻 AIBrain.decideLuoyi 的所有判断逻辑：
     *   - 条件：手牌数 >= 2 且有【杀】/【决斗】/【南蛮入侵】
     *   - 满足：返回 { activate: true, reason: 'has_strong_attack' }
     *   - 不满足：返回 { activate: false, reason: 'hand_too_small' | 'no_strong_attack' }
     *
     * 注意：当前 askSkillUse 仍走 AIBrain.decideLuoyi 路径，
     * 本方法作为"未来完全迁移 AI 决策到技能类"的备选实现保留。
     * 测试时单独验证逻辑一致性。
     */
    aiShouldActivate(player, context, gameState) {
        if (player.handCards.length < 2) {
            return { activate: false, reason: 'hand_too_small' };
        }
        const hasStrongAttack = player.handCards.some(c => STRONG_ATTACK_KEYS.has(c.key));
        if (hasStrongAttack) {
            return { activate: true, reason: 'has_strong_attack' };
        }
        return { activate: false, reason: 'no_strong_attack' };
    }

    /**
     * 裸衣无目标（对自身发动）
     */
    aiSelectTarget(player, candidates, context, gameState) {
        return null;
    }

    /**
     * 序列化
     */
    toJSON() {
        return {
            ...super.toJSON(),
            active: false  // 注意：此字段运行时变化，序列化时仅表示"无激活态"
        };
    }
}

/**
 * 裸衣技能元数据
 * 与 shared/skills.js 中的 luoyi 元数据完全一致
 */
export const LUOYI_META = {
    id: 'luoyi',
    name: '裸衣',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'SELF',
    triggers: ['beforeDrawPhase', 'turnEndBefore'],
    revealBehavior: 'auto',  // 与 shared/skills.js 对齐：handler 先询问"是否发动"，确认后再亮将
    description: '摸牌阶段摸牌时，可以少摸一张牌，然后本回合你造成的伤害+1。'
};
