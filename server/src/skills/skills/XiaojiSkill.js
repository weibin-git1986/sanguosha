/**
 * XiaojiSkill - 枭姬（孙尚香）
 *
 * 技能描述：当你失去装备区里的一张牌后，你可以摸两张牌。
 * 技能类型：主动技（失去装备后询问发动）
 * 触发时点：afterEquipLost（装备被丢失后时点）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 GameEngine.handleTimingAfterEquipLost 中的枭姬分支 (GameEngine.js:5028-5060)
 * - **天然规避 v2 报告 P0 bug**：[v2:281](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L281)
 *   旧实现可能用 `card.type === 'equip'` 错判（应判"装备区"）。
 *   新类用 afterEquipLost 时点，时点已隐含"装备区失去牌"语义，不再需要 card.type 二次判断。
 * - 摸 2 张牌（走 GameEngine.drawCardsAsync + 内部走 gainCardsToHandAsync）
 * - 复用 GameEngine.checkAndRevealForSkill 暗双将亮将
 *
 * 时点设计：
 * - 用 afterEquipLost（装备被丢失后时点，已存在）
 * - GameEngine.handleTimingAfterEquipLost 加 skillMigration.xiaoji 守卫 → dispatchTiming
 * - 触发上下文：{ playerId, slot, lostCard } — lostCard 是单张卡
 * - 注意：白银狮子（baiyin）也在同一时点处理，新类化时需保留白银狮子逻辑不破坏
 *
 * AI 决策（默认：失去装备 → 摸 2 张牌是白拿，收益高）
 * 旧实现没有 AI 决策，枭姬总是询问人类玩家；新类 aiShouldActivate 保持"几乎总是 true"
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.xiaoji 开关切换）：
 * - GameEngine.handleTimingAfterEquipLost 中的 '枭姬' case (GameEngine.js:5028-5060)
 * - SkillExecutor.executeXiaoji (SkillExecutor.js:2407)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端实现 xiaoji 在 useCard/装备路径中
 * - 服务端类化用 afterEquipLost 统一时点，覆盖所有装备失去路径
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class XiaojiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['afterEquipLost']  // 装备被丢失后
        }, engine);
    }

    /**
     * 装备失去时点：枭姬发动逻辑
     * 完美复刻 GameEngine.handleTimingAfterEquipLost 中的枭姬分支
     *
     * @param {object} ctx - afterEquipLost 上下文 { playerId, slot, lostCard }
     * @param {Player} player - 失去装备的玩家
     */
    async onAfterEquipLost(ctx, player) {
        // 1. 必传字段检查
        if (!player || player.isDead) return;
        const { lostCard } = ctx || {};
        if (!lostCard) return;

        // 架构修复（P1）：triggerTiming 阶段2 按座次遍历所有玩家
        // 枭姬只对"失去装备的玩家"生效，非失去装备玩家的枭姬实例直接跳过
        // 注：afterEquipLost 时点 ctx 仅含 playerId（无 player 对象），用 id 比较
        if (ctx.playerId && player.id !== ctx.playerId) return;

        // 2. **天然修复 v2:281 P0 bug**：
        //    - 旧实现可能用 card.type === 'equip' 判断（错 — 应判"装备区"）
        //    - 新类用 afterEquipLost 时点，时点已隐含"装备区失去牌"语义
        //    - 此处不再需要 card.type 二次判断（即使 lostCard.type 错也不影响）

        const e = this.engine;

        // 3. 询问发动
        const useXiaoji = await e.askSkillUse(player, {
            responseType: 'xiaoji',
            skillName: '枭姬',
            reason: '是否发动【枭姬】摸两张牌？'
        });
        if (!useXiaoji) return;

        // 4. 暗双将亮将
        e.checkAndRevealForSkill(player, '枭姬');

        // 第 31 批修复（2026-07-10）：技能声明日志在效果之前输出（与 JizhiSkill 第 27 批修复一致）
        // 摸牌细节由 drawCardsAsync 内部统一输出
        // 原问题：声明日志在 drawCardsAsync 之后且包在 if(cards.length>0) 内，导致时序颠倒+摸0张时声明日志缺失
        e.log(`${e.getPlayerLogName(player)} 发动【枭姬】`, 'skill', {
            playerId: player.id,
            skill: 'xiaoji'
        });
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'xiaoji',
            result: { success: true, triggered: true }
        });

        // 5. 摸两张牌（P5 摸牌流程统一，2026-06-11：走 executeDraw 触发完整时点）
        const drawResult = await e.drawCardsAsync(player, 2, {
            phase: 'skill',
            reason: 'xiaoji'
        });
    }

    /**
     * AI 决策：失去装备 → 摸 2 张牌是白拿，收益高，无脑发动
     * - 仅当牌堆可能为空时不发动
     */
    aiShouldActivate(player, context, gameState) {
        const deckSize = (this.engine && this.engine.deck && this.engine.deck.cards)
            ? this.engine.deck.cards.length
            : (context && context.deckSize) || 999;
        if (deckSize < 1) {
            return { activate: false, reason: 'deck_empty' };
        }
        return { activate: true, reason: 'free_cards_gain' };
    }

    /**
     * 卡牌价值修饰器：枭姬联动提高装备牌的适用度和留存度（场景感知）
     *
     * 用户方案（2026-07-29）：
     * - isEquipped=true（替换场景）：已有装备占用槽位，新装备替换会触发枭姬摸2张牌
     *   大幅提高新装备适用度，促使替换触发摸牌效果（净收益对应"摸2张牌"约 2.0 EVU）
     * - isEquipped=false（初次装备）：平时也稍微提高装备适用度和留存度，让枭姬玩家更重视装备
     *
     * context.isEquipped 由 SkillRegistry._evaluateCardInternal 注入
     * 评估老装备时强制 isEquipped=false（算固有价值，非替换场景）
     *
     * 复用 SkillRegistry.collectCardValueModifiers 统一收集机制，
     * 由 BaseSkill.evaluateCardValueWithModifiers 合并到最终卡牌价值中
     */
    getCardValueModifiers(card, owner, context) {
        if (!card || card.type !== 'equip') return [];

        const isEquipped = context?.isEquipped === true;
        if (isEquipped) {
            // 替换场景：老装备被替换会触发枭姬摸2张牌（即时收益约 2.0 EVU）
            // 提高新装备适用度，促使替换触发摸牌效果
            return [{
                playBonus: 2.0,    // 较高加成（反映摸2张牌即时收益，鼓励替换）
                keepBonus: 0.5,    // 替换场景下留存价值适度提高
                reason: 'xiaoji_equip_replace_boost'
            }];
        }
        // 初次装备场景：稍微提高装备适用度和留存度（重视装备）
        // 未来失去装备时可触发枭姬，所以有额外价值
        return [{
            playBonus: 0.5,    // 稍微提高（未来失去可触发枭姬）
            keepBonus: 0.8,    // 稍微提高（更倾向保留装备牌）
            reason: 'xiaoji_equip_normal_boost'
        }];
    }
}

/**
 * 枭姬技能元数据
 * 与 shared/skills.js 中的 xiaoji 元数据完全一致
 */
export const XIAOJI_META = {
    id: 'xiaoji',
    name: '枭姬',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['afterEquipLost'],
    revealBehavior: 'prompt',
    description: '当你失去装备区里的一张牌后，你可以摸两张牌。'
};
