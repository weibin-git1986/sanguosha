// 武将注册中心 - 支持运行时注册新武将

class HeroRegistry {
    constructor() {
        this.heroes = new Map();
        this.heroClasses = new Map();
    }

    registerHero(heroData, heroClass = null) {
        if (!heroData || !heroData.id) {
            throw new Error('Invalid hero data: missing id');
        }

        this.heroes.set(heroData.id, {
            ...heroData,
            heroClass: heroClass
        });

        if (heroClass) {
            this.heroClasses.set(heroData.id, heroClass);
        }

        return true;
    }

    registerHeroClass(heroId, heroClass) {
        const hero = this.heroes.get(heroId);
        if (hero) {
            hero.heroClass = heroClass;
            this.heroClasses.set(heroId, heroClass);
        }
    }

    getHeroData(heroId) {
        const hero = this.heroes.get(heroId);
        return hero ? { ...hero, heroClass: undefined } : null;
    }

    getHeroClass(heroId) {
        return this.heroClasses.get(heroId);
    }

    hasHero(heroId) {
        return this.heroes.has(heroId);
    }

    getAllHeroIds() {
        return Array.from(this.heroes.keys());
    }

    createHero(heroId, player) {
        const heroData = this.heroes.get(heroId);
        const HeroClass = this.heroClasses.get(heroId);

        if (!heroData) {
            console.warn(`Hero data not found: ${heroId}`);
            return null;
        }

        if (HeroClass) {
            return new HeroClass(heroData, player);
        }

        return new Hero(heroData, player);
    }

    registerAllFromDatabase() {
        if (typeof HERO_DATABASE === 'undefined') {
            console.warn('HERO_DATABASE not found');
            return;
        }

        for (const [heroId, heroData] of Object.entries(HERO_DATABASE)) {
            this.registerHero(heroData);
        }
    }

    unregisterHero(heroId) {
        this.heroes.delete(heroId);
        this.heroClasses.delete(heroId);
    }

    getHeroesByFaction(faction) {
        const result = [];

        for (const [heroId, hero] of this.heroes) {
            if (hero.faction === faction) {
                result.push({ ...hero, heroClass: undefined });
            }
        }

        return result;
    }

    getHeroesByGender(gender) {
        const result = [];

        for (const [heroId, hero] of this.heroes) {
            if (hero.gender === gender) {
                result.push({ ...hero, heroClass: undefined });
            }
        }
        return result;
    }

    serialize() {
        const data = {};

        for (const [heroId, hero] of this.heroes) {
            data[heroId] = { ...hero };
            if (data[heroId].heroClass) {
                data[heroId].heroClass = data[heroId].heroClass.name;
            }
        }

        return data;
    }
}

class Hero {
    constructor(heroData, player = null) {
        this.id = heroData.id;
        this.name = heroData.name;
        this.faction = heroData.faction;
        this.gender = heroData.gender;
        this.maxHp = heroData.hp;
        this.hp = heroData.hp;
        this.avatar = heroData.avatar;
        this.skills = heroData.skills || [];

        this.player = player;
        this.statusEffects = [];
    }

    getId() {
        return this.id;
    }

    getName() {
        return this.name;
    }

    getFaction() {
        return this.faction;
    }

    getGender() {
        return this.gender;
    }

    getHp() {
        return this.hp;
    }

    getMaxHp() {
        return this.maxHp;
    }

    getSkills() {
        return this.skills;
    }

    addStatusEffect(effect) {
        this.statusEffects.push(effect);
    }

    removeStatusEffect(effectId) {
        const index = this.statusEffects.findIndex(e => e.id === effectId);
        if (index > -1) {
            this.statusEffects.splice(index, 1);
            return true;
        }
        return false;
    }

    hasStatusEffect(effectId) {
        return this.statusEffects.some(e => e.id === effectId);
    }

    serialize() {
        return {
            id: this.id,
            name: this.name,
            faction: this.faction,
            gender: this.gender,
            hp: this.hp,
            maxHp: this.maxHp,
            avatar: this.avatar,
            skills: this.skills.map(s => typeof s === 'string' ? s : s.name),
            statusEffects: this.statusEffects.map(e =>
                typeof e.serialize === 'function' ? e.serialize() : e
            )
        };
    }

    static deserialize(data, player) {
        const heroData = heroRegistry.getHeroData(data.id);
        if (!heroData) {
            throw new Error(`Hero not found: ${data.id}`);
        }

        const hero = new Hero(heroData, player);
        hero.hp = data.hp;

        if (data.statusEffects) {
            hero.statusEffects = data.statusEffects.map(e => StatusEffect.deserialize(e));
        }

        return hero;
    }
}

const heroRegistry = new HeroRegistry();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { HeroRegistry, Hero, heroRegistry };
}
