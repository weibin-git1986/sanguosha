// 实体接口定义 - 网络同步友好设计

const INTERFACE_TYPES = {
    ENTITY: 'entity',
    SKILL: 'skill',
    CARD: 'card',
    TARGET_FILTER: 'targetFilter',
    DAMAGE_SOURCE: 'damageSource'
};

class IEntity {
    constructor() {
        if (this.constructor === IEntity) {
            throw new Error('IEntity is an interface and cannot be instantiated directly');
        }
    }

    getId() {
        throw new Error('Method getId() must be implemented');
    }

    getName() {
        throw new Error('Method getName() must be implemented');
    }

    isDead() {
        throw new Error('Method isDead() must be implemented');
    }

    serialize() {
        throw new Error('Method serialize() must be implemented');
    }

    static deserialize(data) {
        throw new Error('Static method deserialize() must be implemented');
    }
}

class ISkill {
    constructor() {
        if (this.constructor === ISkill) {
            throw new Error('ISkill is an interface and cannot be instantiated directly');
        }
    }

    getId() {
        throw new Error('Method getId() must be implemented');
    }

    getName() {
        throw new Error('Method getName() must be implemented');
    }

    getTrigger() {
        throw new Error('Method getTrigger() must be implemented');
    }

    register(hookManager) {
        throw new Error('Method register() must be implemented');
    }

    unregister(hookManager) {
        throw new Error('Method unregister() must be implemented');
    }

    async trigger(context) {
        throw new Error('Method trigger() must be implemented');
    }

    canUse(context) {
        return true;
    }

    serialize() {
        throw new Error('Method serialize() must be implemented');
    }
}

class ICard {
    constructor() {
        if (this.constructor === ICard) {
            throw new Error('ICard is an interface and cannot be instantiated directly');
        }
    }

    getKey() {
        throw new Error('Method getKey() must be implemented');
    }

    getType() {
        throw new Error('Method getType() must be implemented');
    }

    getOwner() {
        throw new Error('Method getOwner() must be implemented');
    }

    setOwner(owner) {
        throw new Error('Method setOwner() must be implemented');
    }

    serialize() {
        throw new Error('Method serialize() must be implemented');
    }
}

class ITargetFilter {
    constructor() {
        if (this.constructor === ITargetFilter) {
            throw new Error('ITargetFilter is an interface and cannot be instantiated directly');
        }
    }

    canTarget(target, context) {
        throw new Error('Method canTarget() must be implemented');
    }

    filterTargets(targets, context) {
        throw new Error('Method filterTargets() must be implemented');
    }
}

class IDamageSource {
    constructor() {
        if (this.constructor === IDamageSource) {
            throw new Error('IDamageSource is an interface and cannot be instantiated directly');
        }
    }

    getDamage() {
        throw new Error('Method getDamage() must be implemented');
    }

    getElement() {
        return null;
    }

    getSourceType() {
        throw new Error('Method getSourceType() must be implemented');
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        INTERFACE_TYPES,
        IEntity,
        ISkill,
        ICard,
        ITargetFilter,
        IDamageSource
    };
}
