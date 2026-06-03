// 状态效果基类 - 网络同步友好设计

class StatusEffect {
    constructor(config) {
        this.id = config.id || Utils.generateId();
        this.name = config.name;
        this.description = config.description || '';
        this.duration = config.duration || null;
        this.sourceId = config.sourceId || null;
        this.targetId = config.targetId || null;
        this.icon = config.icon || null;
        this.stackable = config.stackable || false;
        this.maxStack = config.maxStack || 1;
        this.count = 1;
        this.properties = config.properties || {};
    }

    onApply(target, game) {
        return { success: true };
    }

    onRemove(target, game) {
        return { success: true };
    }

    onTurnStart(target, game) {
        if (this.duration !== null && this.duration > 0) {
            this.duration--;
            if (this.duration === 0) {
                target.removeStatus(this.id);
            }
        }
    }

    serialize() {
        return {
            id: this.id,
            name: this.name,
            description: this.description,
            duration: this.duration,
            sourceId: this.sourceId,
            targetId: this.targetId,
            icon: this.icon,
            stackable: this.stackable,
            maxStack: this.maxStack,
            count: this.count,
            properties: this.properties
        };
    }

    static deserialize(data) {
        const EffectClass = StatusEffectRegistry.get(data.name);
        if (EffectClass) {
            return new EffectClass(data);
        }
        return new StatusEffect(data);
    }
}

class DamageEffect extends StatusEffect {
    constructor(config) {
        super(config);
        this.damageType = config.damageType || 'normal';
        this.element = config.element || null;
    }
}

class BuffEffect extends StatusEffect {
    constructor(config) {
        super(config);
        this.buffType = config.buffType;
        this.value = config.value || 0;
        this.stat = config.stat || null;
    }
}

class ControlEffect extends StatusEffect {
    constructor(config) {
        super(config);
        this.controlType = config.controlType;
        this.disabledActions = config.disabledActions || [];
    }
}

class StatusEffectRegistry {
    static effects = new Map();

    static register(effectClass) {
        this.effects.set(effectClass.name, effectClass);
    }

    static get(name) {
        return this.effects.get(name);
    }

    static create(name, config) {
        const EffectClass = this.effects.get(name);
        return EffectClass ? new EffectClass(config) : null;
    }
}

StatusEffectRegistry.register('DamageEffect', DamageEffect);
StatusEffectRegistry.register('BuffEffect', BuffEffect);
StatusEffectRegistry.register('ControlEffect', ControlEffect);

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        StatusEffect,
        DamageEffect,
        BuffEffect,
        ControlEffect,
        StatusEffectRegistry
    };
}
