/**
 * 卡牌关联度表（双端共享）
 *
 * 设计原则：
 * - 定义卡牌之间的组合关系，根据手牌中相关牌的存在情况调整价值
 * - 修饰器格式与技能钩子/局势规则一致：{ playBonus?, keepBonus?, clampMin?, clampMax?, reason }
 * - 表中尽量用 playBonus/keepBonus，少用 clamp
 *
 * 规则结构：
 *   {
 *     id: 规则 ID,
 *     cardKey: 被评估的卡牌 key（如 'jiu' 表示评估酒的价值时触发，'*' 表示通配）,
 *     synergyWith: 关联牌 key 数组（如 ['sha', 'huosha', 'leisha'] 表示手牌有杀时触发）,
 *     condition: (owner, context) => boolean  可选，额外条件（默认 true）,
 *     modifier: (owner, context) => 修饰器对象,
 *     priority: 优先级（数字越大越先匹配，默认 0）
 *   }
 *
 * 应用方式：
 * - 遍历所有规则，对每张卡牌检查其关联牌是否在 owner 手牌中
 * - 满足条件则收集修饰器，与技能/局势修饰器统一合并
 */
(function() {
    'use strict';

    const CLAMP_PRESETS = Object.freeze({
        MUST_PLAY: 3.0,
        STRONGLY_RECOMMEND: 2.5,
        ENSURE_MEDIUM: 1.5,
        AVOID: 0.3,
        BAN: 0.1
    });

    /**
     * 统计玩家手牌的花色数（排除指定卡牌，通常为正在评估的卡牌本身）
     * 公共辅助函数（2026-07-27 Bug2 提取）：火攻花色覆盖率评估的通用计算
     * 用于 card_synergy.js 火攻规则 + 未来可复用于 target_rules.js 火攻目标评估
     *
     * @param {Player} owner - 手牌持有者
     * @param {Card} excludeCard - 需排除的卡牌（如正在评估的火攻牌）
     * @returns {number} 手牌中不同花色的数量（0-4）
     */
    function _countHandSuitsExcludingCard(owner, excludeCard) {
        if (!owner?.handCards) return 0;
        const handSuits = new Set();
        for (const c of owner.handCards) {
            if (excludeCard?.id && c.id === excludeCard.id) continue;
            const suit = typeof c.suit === 'object' ? c.suit?.name : c.suit;
            if (suit) handSuits.add(suit);
        }
        return handSuits.size;
    }

    /**
     * 卡牌关联度表
     *
     * 说明：
     * - owner: 卡牌持有者
     * - context: 评估上下文（含 scenario/card 等）
     * - 判断"手牌是否有某类牌"通过 owner.handCards 检查
     */
    const CARD_SYNERGY_TABLE = [
        // ===== 酒与杀的组合 =====
        // 手牌有杀且能出杀时，酒的价值提升
        // "能出杀"= 当前回合玩家 + 未出过杀（或多杀能力可豁免）
        // 注意：杀是总称，包含普通杀/火杀/雷杀
        {
            id: 'jiu_synergy_sha',
            cardKey: 'jiu',
            synergyWith: ['sha', 'huosha', 'leisha'],
            priority: 8,
            condition: (owner, context) => {
                if (!owner?.handCards) return false;
                // 出牌场景才提权，弃牌场景不提权
                if (context?.scenario === 'self_discard' || context?.scenario === 'self_keep') return false;
                // 检查能否出杀：当前回合玩家 + 未出过杀（或多杀能力豁免）
                const gameState = context?.gameState;
                if (!gameState?.currentPlayer) return false;
                if (gameState.currentPlayer.id !== owner.id) return false;
                if (gameState.currentPlayer.shaUsed > 0) {
                    // 已出过杀，检查多杀能力（诸葛连弩/咆哮等）
                    const hasMultiSha = owner.hasEquipment?.('zhuge') ||
                        owner.equipments?.weapon?.key === 'zhuge';
                    if (!hasMultiSha) return false;
                }
                return true;
            },
            modifier: () => ({ playBonus: 1.0, reason: 'jiu_synergy_sha' })
        },

        // ===== 决斗与杀的组合 =====
        // 手牌有杀时，决斗价值提升（决斗中可打出杀响应）
        // 注意：杀是总称，包含普通杀/火杀/雷杀
        // 注意：决斗中"打出"杀不消耗酒效果、不占用回合杀次数
        {
            id: 'juedou_synergy_sha',
            cardKey: 'juedou',
            synergyWith: ['sha', 'huosha', 'leisha'],
            priority: 5,
            condition: (owner, context) => {
                if (!owner?.handCards) return false;
                return context?.scenario !== 'self_discard' && context?.scenario !== 'self_keep';
            },
            modifier: () => ({ playBonus: 0.3, reason: 'juedou_synergy_sha' })
        },

        // ===== 自己有无懈时，自己的 AOE 卡牌价值提升 =====
        // 自己有无懈可击时，自己的 AOE 不怕被敌方无懈，价值提升
        // 伤害性 AOE（南蛮/万箭）提升幅度最大，增益性 AOE（五谷/桃园）提升较小
        {
            id: 'aoe_synergy_wuxie',
            cardKey: '*',  // 通配，需在 condition 中精确判断卡牌
            synergyWith: ['wuxie'],
            priority: 5,
            condition: (owner, context) => {
                if (!owner?.handCards || !context?.card) return false;
                const cardKey = context.card.key;
                // AOE 卡牌：伤害性（nanman/wanjian）+ 增益性（wugu/taoyuan）
                if (!['nanman', 'wanjian', 'wugu', 'taoyuan'].includes(cardKey)) return false;
                // 出牌场景才提权
                if (context?.scenario === 'self_discard' || context?.scenario === 'self_keep') return false;
                // 自己手牌有无懈可击
                return owner.handCards.some(c => c.key === 'wuxie');
            },
            modifier: (owner, context) => {
                const cardKey = context?.card?.key;
                // 伤害性 AOE 提升幅度最大
                if (cardKey === 'nanman' || cardKey === 'wanjian') {
                    return { playBonus: 1.0, reason: 'aoe_synergy_wuxie_damage' };
                }
                // 增益性 AOE 提升较小
                return { playBonus: 0.5, reason: 'aoe_synergy_wuxie_buff' };
            }
        },

        // ===== 顺手牵羊 / 过河拆桥 控制组合 =====
        // 当手牌中 shunshou + guohe 合计数量 ≥2 时，对这两种卡牌相互提权 0.5
        // 体现"对某对敌人的连续控制效果大幅增强"
        // 评估某张 shunshou/guohe 时：手牌中两类牌总数 ≥2 即提权（手里只有一种时只对那一种提权，自然实现）
        {
            id: 'control_combo_shunshou_guohe',
            cardKey: '*',  // 通配，需在 condition 中精确判断卡牌
            synergyWith: ['shunshou', 'guohe'],
            priority: 5,
            condition: (owner, context) => {
                if (!owner?.handCards || !context?.card) return false;
                const cardKey = context.card.key;
                // 仅对顺手牵羊/过河拆桥生效
                if (cardKey !== 'shunshou' && cardKey !== 'guohe') return false;
                // 出牌场景才提权
                if (context?.scenario === 'self_discard' || context?.scenario === 'self_keep') return false;
                // 手牌中 shunshou + guohe 合计 ≥2
                const count = owner.handCards.filter(c => c.key === 'shunshou' || c.key === 'guohe').length;
                return count >= 2;
            },
            modifier: () => ({ playBonus: 0.5, reason: 'control_combo_shunshou_guohe' })
        },

        // ===== 火攻花色覆盖条件（分档降权，2026-07-27 Bug2 优化）=====
        // 火攻需要弃一张与目标展示花色相同的手牌，命中率取决于手牌花色覆盖率
        // 命中率估算（4 种花色均匀分布）：N 种花色 → 命中率 ≈ 1 - (3/4)^N
        //   N=1 → 25%（极低）, N=2 → 43.75%（低）, N=3 → 57.81%（中）, N=4 → 68.36%（达标）
        // 优化策略：分档降权，让 AI 倾向在花色覆盖≥3 时才使用火攻
        //   - 花色数 ≤1 → 大幅降权 -1.5（命中率<30%，几乎不出）
        //   - 花色数 =2 → 中度降权 -0.8（命中率约44%，仍偏低）
        //   - 花色数 ≥3 → 不降权（命中率≥58%，可接受）
        // 原实现：仅花色数<2 时降权 -0.5，降幅不足且覆盖场景窄，导致 40 场测试 25 次火攻无效
        // 注：出牌场景生效，弃牌/留存场景不调整
        // 注：花色数计算排除火攻牌本身（火攻牌展示后已不在手牌中）
        {
            id: 'huogong_suit_coverage_critical',
            cardKey: 'huogong',
            synergyWith: [],  // 无关联牌要求，纯条件驱动
            priority: 6,
            condition: (owner, context) => {
                if (!owner?.handCards || !context?.card) return false;
                if (context?.scenario === 'self_discard' || context?.scenario === 'self_keep') return false;
                const handSuits = _countHandSuitsExcludingCard(owner, context.card);
                return handSuits <= 1;
            },
            modifier: () => ({ playBonus: -1.5, reason: 'huogong_suit_coverage_critical' })
        },
        {
            id: 'huogong_suit_coverage_low',
            cardKey: 'huogong',
            synergyWith: [],  // 无关联牌要求，纯条件驱动
            priority: 5,
            condition: (owner, context) => {
                if (!owner?.handCards || !context?.card) return false;
                if (context?.scenario === 'self_discard' || context?.scenario === 'self_keep') return false;
                const handSuits = _countHandSuitsExcludingCard(owner, context.card);
                return handSuits === 2;
            },
            modifier: () => ({ playBonus: -0.8, reason: 'huogong_suit_coverage_low' })
        }
    ];

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { CARD_SYNERGY_TABLE, CLAMP_PRESETS };
    } else {
        window.CARD_SYNERGY_TABLE = CARD_SYNERGY_TABLE;
        window.CLAMP_PRESETS = CLAMP_PRESETS;
    }
})();
