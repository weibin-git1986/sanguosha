/**
 * KurouSkill - 苦肉（周泰/黄盖）
 *
 * 技能描述：出牌阶段，你可以失去1点体力，然后摸两张牌。
 * 技能类型：主动技（type: 'active'，元数据字段 type 为 active + selfHarm=true）
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 * 效果：
 *   1. 失去1点体力（loseHpAsync 内部处理濒死）
 *   2. 若未死亡：摸两张牌
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.executeKurou 的完整逻辑
 * - **没有 HP>1 限制**（按官方规则修正旧 bug）：
 *   - 旧 SkillExecutor.canUseSkill 'kurou': return player.hp > 1 是错误断言
 *   - 官方规则：HP=1 时可发动苦肉（玩家自负责任，进入濒死）
 *   - 旧 comprehensive_test.js 也有对应错误断言，已同步修正
 * - 状态：每出牌阶段主动询问，不需持久化状态
 * - 复用 SkillExecutor.askSkillUse 通用网络通信
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将基础设施
 * - 复用 player.drawCards 摸牌通用操作
 *
 * 时点设计（2026-06-10 新建）：
 * - 苦肉是"玩家**主动**发动"型主动技
 * - 新建 `onActivateSkill` 时点（玩家主动发动技能时）
 * - 由 GameEngine.activateSkill 在调用 executeSkill 之前触发
 * - KurouSkill 监听该时点，由 SkillRegistry.dispatchTiming 统一调度
 * - 后续其他出牌阶段主动技（仁德/制衡/反间/离间/奇袭/青囊/集智/天义/结姻/枭姬）可挂此同一时点
 *
 * AI 决策（aiShouldActivate，完美复刻 AIBrain.decideKurou）：
 *   - HP <= 2 → 不发动（避免进入 1 血危险区）
 *   - HP === 3 且无桃 → 不发动（避免进入 2 血危险区）
 *   - 其他 → 发动
 * 注意：这是 AI 保守策略，**不**是技能发动条件。人类玩家可自由决策。
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.kurou 开关切换）：
 * - SkillExecutor.executeKurou (SkillExecutor.js:1308-1330)
 * - OnlineSkillHandler.executeKurou (OnlineSkillHandler.js)
 * - SkillExecutor.canUseSkill 'kurou' (SkillExecutor.js:3346-3347, 旧 bug 修复)
 * - AIBrain.decideKurou (AIBrain.js:773-780, 已完整迁移到 aiShouldActivate)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 UI 显隐由 trigger 决定（trigger=phaseUse），本技能 trigger='phaseUse'，
 *   客户端会在出牌阶段显示"发动"按钮——不影响服务端类化逻辑。
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class KurouSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动技能时
        }, engine);
    }

    /**
     * 玩家主动发动技能时点：苦肉发动逻辑
     * 完美复刻 SkillExecutor.executeKurou 的完整流程
     *
     * @param {object} ctx - 激活上下文 { player, skillId, targets, additionalData, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onActivateSkill(ctx, player) {
        // 仅处理苦肉（onActivateSkill 是通用时点，多个技能类都会订阅）
        if (ctx.skillId !== 'kurou') return;

        const e = this.engine;

        // 1. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useKurou = true;
        if (!ctx.additionalData?.confirmed) {
            useKurou = await e.askSkillUse(player, {
                responseType: 'kurou',
                skillName: '苦肉',
                reason: `是否发动【苦肉】失去1点体力并摸两张牌？`
            });
        }
        if (!useKurou) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 3. 失去1点体力（loseHpAsync 内部处理濒死 + 死亡）
        e.log(`${e.getPlayerLogName(player)} 发动【苦肉】，失去1点体力`, 'skill');
        const loseResult = await e.loseHpAsync(player, 1);

        // 4. 若游戏结束或死亡，则不再摸牌
        if (loseResult?.gameEnded) return;
        if (player.hp <= 0 || player.isDead) return;

        // 5. 摸2张牌（P5 摸牌流程统一，2026-06-11：走 executeDraw 触发完整时点）
        const drawResult = await e.drawCardsAsync(player, 2, {
            phase: 'skill',
            reason: 'kurou'
        });
        const drawnCards = drawResult.cards || [];
        e.log(`${e.getPlayerLogName(player)} 因【苦肉】摸${drawnCards.length}张牌`, 'skill');
        // drawCardsAsync 内部已 emit('card_draw')
        ctx.result = {
            success: true,
            drawnCards: drawnCards.map(c => c.toJSON ? c.toJSON() : c)
        };
    }

    /**
     * AI 决策（完美复刻 AIBrain.decideKurou）
     * 注意：这是 AI 保守策略，**不**是技能发动条件。
     * 人类玩家没有这些限制（HP=1 也能发动苦肉自负责任）。
     */
    aiShouldActivate(player, context, gameState) {
        // HP <= 2 → 不发动（进入 1 血危险区）
        if (player.hp <= 2) {
            return { activate: false, reason: 'hp_too_low' };
        }
        // HP === 3 且无桃 → 不发动（避免进入 2 血危险区）
        if (player.hp === 3) {
            const hasTao = (player.handCards || []).some(c => c.key === 'tao');
            if (!hasTao) {
                return { activate: false, reason: 'hp_3_no_tao' };
            }
        }
        // 其他 → 发动
        return { activate: true, reason: 'lose_hp_for_cards' };
    }

    /**
     * 苦肉无目标（对自身发动）
     */
    aiSelectTarget(player, candidates, context, gameState) {
        return null;
    }

    /**
     * 自定义评估函数（v4：评估苦肉的净收益 + 战略价值）
     *
     * 基础净收益：
     * - 摸2张牌 = +2.0 EVU（2 × CARD_VALUE_UNIT）
     * - 失去1点体力 = -2.0 EVU（1 × HP_TO_CARD_RATE）
     * - 基础净收益 = 0
     *
     * 战略价值加成（手牌资源转化的灵活性）：
     * - 手牌少时（< 2 张）：+1.0（急需补牌，摸牌价值提升）
     * - 血量健康时（hp >= 4）：+0.5（失血代价相对较低）
     * - 有桃保险时：+0.5（可回血，降低失血风险）
     *
     * 返回 0.5~2.0 的正收益，配合风险阈值（riskLevel=4，阈值 1.5），
     * 使苦肉在手牌紧张或血量健康时能正常触发。
     *
     * 注意：aiShouldActivate 已拦截 hp ≤ 2 及 hp=3 无桃的情况，
     * 此函数仅在 hp ≥ 3（或有桃）时被调用。
     *
     * @param {Player} player - 发动者
     * @param {object} context - 决策上下文
     * @param {object} calculator - ActionWeightCalculator 实例
     * @returns {number} 净收益权重（EVU），>0 表示建议发动
     */
    customEvaluate(player, context, calculator) {
        const HP_VALUE = 2.0;       // 1 HP = 2.0 EVU
        const CARD_VALUE = 1.0;     // 1 Card = 1.0 EVU

        // 基础净收益：摸2牌 - 失1血 = 0
        const baseNetValue = 2 * CARD_VALUE - 1 * HP_VALUE;

        // 战略价值加成
        let strategicBonus = 0;
        const handCount = player.handCards?.length || 0;
        if (handCount < 2) strategicBonus += 1.0;       // 手牌紧张，急需补牌
        if (player.hp >= 4) strategicBonus += 0.5;       // 血量健康，失血代价低
        const hasTao = (player.handCards || []).some(c => c.key === 'tao');
        if (hasTao) strategicBonus += 0.5;               // 有桃保险

        const totalValue = baseNetValue + strategicBonus;
        return totalValue > 0 ? totalValue : 0;
    }
}

/**
 * 苦肉技能元数据
 * 与 shared/skills.js 中的 kurou 元数据完全一致
 */
export const KUROU_META = {
    id: 'kurou',
    name: '苦肉',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'SELF',
    triggers: ['onActivateSkill'],  // 玩家主动发动技能时
    revealBehavior: 'prompt',
    selfHarm: true,  // 自伤型主动技
    description: '出牌阶段，你可以失去1点体力，然后摸两张牌。'
};
