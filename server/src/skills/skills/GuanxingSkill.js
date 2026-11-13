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
        // 架构修复（P2）：triggerTiming 阶段2 按座次遍历所有玩家
        // 观星只对"当前回合玩家"生效，非回合玩家的观星实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;
        const e = this.engine;

        // 1. 计算 X = min(存活角色数, 5)
        const aliveCount = (e.getAlivePlayers ? e.getAlivePlayers() : e.players.filter(p => !p.isDead)).length;
        const viewCount = Math.min(aliveCount, 5);
        if (viewCount <= 0) return;

        // 2. 询问发动
        const useGuanxing = await e.askSkillUse(player, {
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
        let topOrder, bottomOrder;
        if (player.isAI) {
            // AI 决策：关键牌置顶 + 废牌置底
            const aiResult = this.aiArrangeCards(player, viewCards);
            topOrder = aiResult.topOrder;
            bottomOrder = aiResult.bottomOrder;
        } else {
            // 人类玩家：发送 guanxing_arrange 请求，等待客户端弹窗操作
            const guanxingCards = viewCards.map(c => c.toJSON ? c.toJSON() : c);
            const arrangeResp = await e.requestPlayerChoice(player, 'guanxing_arrange', {
                emitData: {
                    guanxingCards,
                    viewCount,
                    reason: `请将牌堆顶${viewCount}张牌分配到顶部或底部`
                },
                parseResponse: (resp) => {
                    // 客户端观星弹窗确认时发 response='confirm'，带 topCardIds/bottomCardIds
                    // 注意：handleResponse 未将 topCardIds/bottomCardIds 提取到 resultData 顶层，
                    // 需从 resp.extraData 中读取（参考 handleResponse L2538 的字段提取逻辑）
                    if (resp.response === 'confirm' || resp.response === 'use' || resp.response === 'guanxing_arrange') {
                        const extra = resp.extraData || {};
                        return {
                            confirmed: true,
                            topCardIds: resp.topCardIds || extra.topCardIds || [],
                            bottomCardIds: resp.bottomCardIds || extra.bottomCardIds || []
                        };
                    }
                    return { confirmed: false };
                }
            });
            if (arrangeResp && arrangeResp.confirmed) {
                topOrder = arrangeResp.topCardIds.map(id => viewCards.find(c => c.id === id)).filter(Boolean);
                bottomOrder = arrangeResp.bottomCardIds.map(id => viewCards.find(c => c.id === id)).filter(Boolean);
                // 补漏：未被选中的牌默认放顶
                const arrangedIds = new Set([...arrangeResp.topCardIds, ...arrangeResp.bottomCardIds]);
                const unarranged = viewCards.filter(c => !arrangedIds.has(c.id));
                if (unarranged.length > 0) {
                    topOrder.push(...unarranged);
                }
            } else {
                // 玩家取消或超时：全部放回顶
                topOrder = [...viewCards];
                bottomOrder = [];
            }
        }

        // 6. 应用到牌堆（顶/底）
        //    Deck.draw() 用 cards.pop() → 数组末尾 = 牌堆顶，数组开头 = 牌堆底
        //    - topOrder（牌堆顶，topOrder[0] 最先摸）→ push 到数组末尾，反向 push 使 [0] 在最末
        //    - bottomOrder（牌堆底，bottomOrder[0] 最先摸底部牌）→ 正向 unshift 使 [0] 最靠近末尾
        //      （与 UI 提示"左侧先摸"一致：bottomOrder[0] 在 UI 最左 = 最先摸底部牌）
        for (let i = topOrder.length - 1; i >= 0; i--) {
            e.deck.cards.push(topOrder[i]);
        }
        for (let i = 0; i < bottomOrder.length; i++) {
            e.deck.cards.unshift(bottomOrder[i]);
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
    revealBehavior: 'auto',  // 与 shared/skills.js 对齐：handler 先询问"是否发动"，确认后再亮将
    description: '准备阶段，你可以观看牌堆顶的 X 张牌（X 为存活角色数且最多为 5），将其中任意数量的牌以任意顺序置于牌堆顶，其余的以任意顺序置于牌堆底。'
};
