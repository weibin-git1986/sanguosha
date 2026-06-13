/**
 * GuanxingSkill - 观星（诸葛亮）
 *
 * 技能描述：回合开始阶段（准备阶段），你可以观看牌堆顶的 X 张牌（X 为存活角色数且最多为 5），
 *           将其中任意数量的牌以任意顺序置于牌堆顶，其余的以任意顺序置于牌堆底。
 * 技能类型：主动技（开始阶段询问发动）
 * 触发时点：turnStartOn（回合开始时 = 准备阶段）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.executeGuanxing (SkillExecutor.js:611-636)
 * - 不限次（maxUses: null）
 * - AI 决策（用户决定 2026-06-10）：关键牌置顶 + 废牌置底
 * - 牌堆调整直接操作 deck.cards（unshift=顶, push=底，沿用项目 placeCardToDeck 约定）
 *
 * 时点设计：
 * - 用 turnStartOn（回合开始时 = 准备阶段，已存在但未实现 handleTimingTurnStartOn）
 * - GameEngine 新加 handleTimingTurnStartOn 函数 + skillMigration.guanxing 守卫
 *
 * AI 决策（用户决定 2026-06-10）：
 * - 关键牌（tao/shan/wuzhongshengyou/juedou）置顶
 * - 废牌（bingliang/shandian/tiesuo）置底
 * - 玩家手动选择优先（如有 waitForResponse）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.guanxing 开关切换）：
 * - SkillExecutor.executeGuanxing (SkillExecutor.js:611-636)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='startPhase'
 * - 服务端类化用 turnStartOn
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

// 关键牌集合（AI 决策置顶）
const KEY_CARDS = new Set(['tao', 'sha', 'shan', 'juedou', 'wuzhongshengyou', 'guohechaiqiao', 'wuliuqiankun']);
// 废牌集合（AI 决策置底）
const WASTE_CARDS = new Set(['bingliang', 'shandian', 'tiesuolianhuan', 'lebusishu']);

export class GuanxingSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['turnStartOn']  // 回合开始时 = 准备阶段
        }, engine);
    }

    /**
     * 回合开始时点：观星发动逻辑
     * 完美复刻 SkillExecutor.executeGuanxing 流程
     *
     * @param {object} ctx - turnStartOn 上下文 { player, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onTurnStartOn(ctx, player) {
        if (!player || player.isDead) return;
        const e = this.engine;

        // 1. 计算 X = min(存活角色数, 5)
        const aliveCount = (e.getAlivePlayers ? e.getAlivePlayers() : e.players.filter(p => !p.isDead)).length;
        const viewCount = Math.min(aliveCount, 5);
        if (viewCount <= 0) return;

        // 2. 询问发动
        const useGuanxing = await e.skillExecutor.askSkillUse(player, {
            responseType: 'guanxing',
            skillName: '观星',
            reason: '是否发动【观星】，观看牌堆顶的牌？'
        });
        if (!useGuanxing) return;

        // 3. 暗双将亮将
        e.checkAndRevealForSkill(player, '观星');

        // 4. 抽 X 张（观看牌堆顶）
        if (!e.deck || typeof e.deck.drawMultiple !== 'function') return;
        const viewCards = e.deck.drawMultiple(viewCount);
        if (!viewCards || viewCards.length === 0) return;

        e.log(`${e.getPlayerLogName(player)} 发动【观星】，查看牌堆顶${viewCount}张牌`, 'skill', {
            playerId: player.id,
            skill: 'guanxing',
            viewCount
        });

        // 5. 玩家选择留顶/放底顺序
        //    - ctx.additionalData.topOrderCardIds: 玩家手动选择的留顶顺序（[c1, c2, ...]，c1 在最顶）
        //    - 否则 AI 决策（关键牌置顶 + 废牌置底）
        let topOrder, bottomOrder;
        const ctxData = ctx.additionalData || {};
        if (ctxData.topOrderCardIds) {
            // 玩家已选：按 cardId 找出卡
            topOrder = ctxData.topOrderCardIds.map(id => viewCards.find(c => c.id === id)).filter(Boolean);
            const topIds = new Set(ctxData.topOrderCardIds);
            bottomOrder = viewCards.filter(c => !topIds.has(c.id));
        } else {
            // AI 决策
            const aiResult = this.aiArrangeCards(player, viewCards);
            topOrder = aiResult.topOrder;
            bottomOrder = aiResult.bottomOrder;
        }

        // 6. 应用到牌堆（顶/底）
        //    - 顶：unshift（按反向：先 unshift 最底，再 unshift 最顶）→ unshift(c3)→[c3]→unshift(c2)→[c2,c1]...
        //    - 底：push（顺序：[c4, c5, ...]）
        //    注意：项目 placeCardToDeck 用 unshift=顶, push=底（与 Deck.draw pop 顶=数组末有反向，但这是项目现状）
        for (let i = topOrder.length - 1; i >= 0; i--) {
            e.deck.cards.unshift(topOrder[i]);
        }
        for (const c of bottomOrder) {
            e.deck.cards.push(c);
        }

        // 7. emit 同步
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'guanxing',
            result: {
                success: true,
                triggered: true,
                viewCount,
                topOrder: topOrder.map(c => c.toJSON ? c.toJSON() : c),
                bottomOrder: bottomOrder.map(c => c.toJSON ? c.toJSON() : c)
            }
        });
        e.emit('guanxing_arranged', {
            playerId: player.id,
            viewCount,
            topCount: topOrder.length,
            bottomCount: bottomOrder.length
        });
    }

    /**
     * AI 决策：关键牌置顶 + 废牌置底
     * 2026-06-10 用户决定
     */
    aiArrangeCards(player, viewCards) {
        const topOrder = [];
        const bottomOrder = [];
        const middleOrder = [];

        for (const c of viewCards) {
            if (KEY_CARDS.has(c.key)) {
                topOrder.push(c);
            } else if (WASTE_CARDS.has(c.key)) {
                bottomOrder.push(c);
            } else {
                middleOrder.push(c);
            }
        }
        // 顶：先 KEY_CARDS，再 middle
        // 底：middle 剩余 + WASTE_CARDS
        const topResult = [...topOrder, ...middleOrder];
        const bottomResult = [...bottomOrder];

        return { topOrder: topResult, bottomOrder: bottomResult };
    }

    /**
     * AI 决策（总是可以发动）
     */
    aiShouldActivate(player, context, gameState) {
        return { activate: true, reason: 'free_skill' };
    }
}

/**
 * 观星技能元数据
 * 与 shared/skills.js 中的 guanxing 元数据完全一致
 */
export const GUANXING_META = {
    id: 'guanxing',
    name: '观星',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['turnStartOn'],  // 回合开始时 = 准备阶段
    revealBehavior: 'auto',
    description: '准备阶段，你可以观看牌堆顶的 X 张牌（X 为存活角色数且最多为 5），将其中任意数量的牌以任意顺序置于牌堆顶，其余的以任意顺序置于牌堆底。'
};
