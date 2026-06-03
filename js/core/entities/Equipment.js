// 装备牌抽象基类 - 网络同步友好设计

const EQUIPMENT_TYPES = {
    WEAPON: 'weapon',
    ARMOR: 'armor',
    HORSE_MINUS: 'horse_minus',
    HORSE_PLUS: 'horse_plus'
};

class Equipment {
    constructor(card) {
        if (this.constructor === Equipment) {
            throw new Error('Equipment is an abstract class');
        }
        this.card = card;
        this.equipType = null;
        this.range = 0;
        this.bonuses = {};
    }

    getName() {
        return this.card ? this.card.name : this.constructor.name;
    }

    getEquipType() {
        return this.equipType;
    }

    onEquip(player, game) {
        return { success: true };
    }

    onUnequip(player, game) {
        return { success: true };
    }

    getRange() {
        return this.range;
    }

    getBonuses() {
        return { ...this.bonuses };
    }

    serialize() {
        return {
            type: this.constructor.name,
            equipType: this.equipType,
            range: this.range,
            bonuses: this.bonuses,
            card: this.card ? {
                key: this.card.key,
                suit: this.card.suit ? this.card.suit.name : null,
                rank: this.card.rank
            } : null
        };
    }
}

class Weapon extends Equipment {
    constructor(card) {
        super(card);
        this.equipType = EQUIPMENT_TYPES.WEAPON;
        this.range = this.getWeaponRange();
        this.attackBonus = 0;
        this.specialEffects = [];
    }

    getWeaponRange() {
        if (!this.card || !this.card.data) return 1;
        return this.card.data.range || 1;
    }

    onEquip(player, game) {
        player.stats.weaponsEquipped++;
        return { success: true };
    }
}

class Armor extends Equipment {
    constructor(card) {
        super(card);
        this.equipType = EQUIPMENT_TYPES.ARMOR;
        this.defenseBonus = 0;
        this.specialEffects = [];
    }

    onEquip(player, game) {
        player.stats.armorEquipped++;
        return { success: true };
    }
}

class MinusHorse extends Equipment {
    constructor(card) {
        super(card);
        this.equipType = EQUIPMENT_TYPES.HORSE_MINUS;
        this.distanceReduction = 1;
    }

    getDistanceReduction() {
        return this.distanceReduction;
    }
}

class PlusHorse extends Equipment {
    constructor(card) {
        super(card);
        this.equipType = EQUIPMENT_TYPES.HORSE_PLUS;
        this.distanceReduction = -1;
    }

    getDistanceReduction() {
        return this.distanceReduction;
    }
}

class EquipmentFactory {
    static create(card) {
        if (!card || !card.data) return null;

        const subtype = card.data.subtype;
        const horseType = card.data.horseType;

        if (subtype === 'weapon' || horseType === 'minus' || card.key === 'zhangbashemao') {
            return new Weapon(card);
        }
        if (subtype === 'armor') {
            return new Armor(card);
        }
        if (horseType === 'minus') {
            return new MinusHorse(card);
        }
        if (horseType === 'plus') {
            return new PlusHorse(card);
        }

        return null;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        EQUIPMENT_TYPES,
        Equipment,
        Weapon,
        Armor,
        MinusHorse,
        PlusHorse,
        EquipmentFactory
    };
}
