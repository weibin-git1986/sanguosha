export const Utils = {
    // I-3 修复：删除 randomInt/shuffle/generateId（用 Math.random()，与 secureShuffle 冲突）。
    // 之前已通过 grep 确认 server/src 全项目 0 处调用。

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    },
    
    formatCard(card) {
        if (!card) return '【未知牌】';
        
        const suitMap = {
            'spade': '♠',
            'heart': '♥', 
            'club': '♣',
            'diamond': '♦'
        };
        
        const cardName = card.name || card.key || '未知';
        let suitSymbol = '';
        let rank = '';
        
        if (card.suit) {
            if (typeof card.suit === 'object') {
                suitSymbol = card.suit.name || '';
            } else if (typeof card.suit === 'string') {
                suitSymbol = suitMap[card.suit.toLowerCase()] || card.suit;
            }
        }
        
        if (card.rank) {
            rank = typeof card.rank === 'number' ? 
                (card.rank === 1 ? 'A' : card.rank === 11 ? 'J' : card.rank === 12 ? 'Q' : card.rank === 13 ? 'K' : card.rank.toString()) : 
                card.rank;
        }
        
        if (suitSymbol && rank) {
            return `（${suitSymbol} ${rank}）【${cardName}】`;
        }
        
        return `【${cardName}】`;
    },
    
    formatCardSimple(card) {
        if (!card) return '未知';
        return card.name || card.key || '未知';
    },

    formatStateChange(player, options = {}) {
        if (!player) return '';
        const parts = [];
        if (options.handBefore !== undefined) {
            const handAfter = player.handCards ? player.handCards.length : 0;
            if (options.handBefore !== handAfter) {
                parts.push(`手牌${options.handBefore}->${handAfter}`);
            }
        }
        if (options.hpBefore !== undefined) {
            if (options.hpBefore !== player.hp) {
                parts.push(`血量${options.hpBefore}->${player.hp}`);
            }
        }
        return parts.length > 0 ? `（${parts.join('/')}）` : '';
    },

    getPlayerState(player) {
        if (!player) return { handCount: 0, hp: 0 };
        return {
            handCount: player.handCards ? player.handCards.length : 0,
            hp: player.hp
        };
    }
};
