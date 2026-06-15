// 卡牌类模块

class Card {
    constructor(key, suit, rank) {
        const template = CARD_DATABASE[key];
        this.id = Utils.generateId();
        this.key = key;
        this.name = template.name;
        this.type = template.type;
        this.subtype = template.subtype || null;
        this.horseType = template.horseType || null;
        this.suit = suit;
        this.rank = rank;
        this.data = { ...template };
        this.owner = null;
    }
    
    getFullName() {
        return `${this.suit.name}${this.rank} ${this.name}`;
    }
    
    isRed() {
        return this.suit.color === 'red';
    }
    
    isBlack() {
        return this.suit.color === 'black';
    }

    /**
     * 确保卡牌对象拥有核心方法（网络反序列化后的 plain object 补丁）
     * 用于修复从服务端 JSON 还原的卡牌对象缺少 isBlack/isRed/getFullName 的问题
     * @param {Object} cardObj - 卡牌对象（可能是 Card 实例或 plain object）
     * @returns {Object} 补丁后的卡牌对象
     */
    static ensureMethods(cardObj) {
        if (!cardObj) return cardObj;
        // 如果已经是 Card 实例，无需补丁
        if (cardObj instanceof Card) return cardObj;

        // 确保 suit 是对象格式 { name, color }
        if (cardObj.suit && typeof cardObj.suit === 'string') {
            const suitLower = cardObj.suit.toLowerCase();
            const suitMap = {
                spade:   { name: '♠', color: 'black' },
                heart:   { name: '♥', color: 'red' },
                club:    { name: '♣', color: 'black' },
                diamond: { name: '♦', color: 'red' }
            };
            cardObj.suit = suitMap[suitLower] || {
                name: cardObj.suit,
                color: (suitLower === 'heart' || suitLower === 'diamond') ? 'red' : 'black'
            };
        }

        if (typeof cardObj.isBlack !== 'function') {
            cardObj.isBlack = function() { return this.suit?.color === 'black'; };
        }
        if (typeof cardObj.isRed !== 'function') {
            cardObj.isRed = function() { return this.suit?.color === 'red'; };
        }
        if (typeof cardObj.getFullName !== 'function') {
            cardObj.getFullName = function() {
                const suitName = this.suit?.name || '';
                const rank = this.rank || '';
                const name = this.name || '未知';
                if (suitName && rank) return `${suitName}${rank} ${name}`;
                return `【${name}】`;
            };
        }
        // 确保 data 存在
        if (!cardObj.data && typeof CARD_DATABASE !== 'undefined') {
            cardObj.data = CARD_DATABASE[cardObj.key] || null;
        }

        return cardObj;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Card };
}
