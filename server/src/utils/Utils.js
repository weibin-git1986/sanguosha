export const Utils = {
    randomInt(min, max) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    },
    
    shuffle(array) {
        const newArray = [...array];
        for (let i = newArray.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
        }
        return newArray;
    },
    
    generateId() {
        return Date.now().toString(36) + Math.random().toString(36).substr(2);
    },
    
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
