// 卡牌可玩性判断器 — 统一卡牌是否可被选中的判断逻辑
// 复用：CARD_USAGE_TYPES、SHA_KEYS、player.canUseSha()、player.getCannotUseShaReason()
// 职责：仅判断"当前玩家在当前游戏状态下，能否主动点击使用该手牌"
// 不负责：目标合法性判断（由 CardUsageValidator 负责）、卡牌价值评估（由 SkillRegistry 负责）

const CardPlayabilityChecker = {
    /**
     * 判断手牌在当前局势下是否可被点击使用
     * @param {Object} card - 手牌对象
     * @param {Object} player - 当前回合玩家
     * @param {Object} game - 游戏实例
     * @returns {{ playable: boolean, reason: string|null }}
     */
    checkCard(card, player, game) {
        if (!card || !player || !game) {
            return { playable: false, reason: '参数无效' };
        }

        // 只在出牌阶段才允许主动出手牌
        // 濒死状态下由 Game.selectCard 单独处理（桃/酒救援），这里返回 false 让 selectCard 走 dying 分支
        if (game.phase !== 'play' || game.gameState !== 'playing') {
            return { playable: false, reason: '当前不是出牌阶段' };
        }

        const cardData = card.data || (typeof CARD_DATABASE !== 'undefined' ? CARD_DATABASE[card.key] : null);
        if (!cardData) {
            return { playable: false, reason: '未知卡牌' };
        }

        // 响应型牌不能主动使用
        if (cardData.usageType === CARD_USAGE_TYPES.RESPONSE) {
            return { playable: false, reason: `${card.name || cardData.name}只能在响应时使用` };
        }

        // 杀次数限制
        const isShaCard = typeof SHA_KEYS !== 'undefined' && SHA_KEYS.includes(card.key);
        if (isShaCard && !player.canUseSha()) {
            const reason = player.getCannotUseShaReason();
            return { playable: false, reason: reason || '本回合已经使用过【杀】了' };
        }

        // 桃满血限制
        if (card.key === 'tao' && player.hp >= player.maxHp) {
            return { playable: false, reason: '你已满血，不能使用【桃】' };
        }

        // 酒：每个阶段限一次。已用过时置灰，避免"可选中→确认→弃牌但无任何效果"
        if (card.key === 'jiu' && player.jiuUsedInPhase === player.currentPhase) {
            return { playable: false, reason: '本阶段已经使用过【酒】了' };
        }

        return { playable: true, reason: null };
    },

    /**
     * 批量判断手牌列表的可玩性，返回每张牌的状态
     * @param {Array} hand - 手牌数组
     * @param {Object} player - 当前回合玩家
     * @param {Object} game - 游戏实例
     * @returns {Map<string, {playable:boolean, reason:string|null}>} key 为 card.id
     */
    checkHand(hand, player, game) {
        const result = new Map();
        if (!hand || !player || !game) return result;
        for (const card of hand) {
            if (!card) continue;
            result.set(card.id, this.checkCard(card, player, game));
        }
        return result;
    },

    /**
     * 判断当前手牌区是否有任意可出牌
     * @param {Array} hand - 手牌数组
     * @param {Object} player - 当前回合玩家
     * @param {Object} game - 游戏实例
     * @returns {boolean}
     */
    hasAnyPlayableCard(hand, player, game) {
        if (!hand || !player || !game) return false;
        for (const card of hand) {
            if (!card) continue;
            if (this.checkCard(card, player, game).playable) return true;
        }
        return false;
    }
};

// 导出到全局（客户端通过 <script> 加载）
if (typeof window !== 'undefined') {
    window.CardPlayabilityChecker = CardPlayabilityChecker;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = CardPlayabilityChecker;
}
