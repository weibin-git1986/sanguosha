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
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Card };
}
