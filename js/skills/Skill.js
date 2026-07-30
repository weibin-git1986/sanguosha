// 技能基类 - 网络同步友好设计

class Skill {
    constructor(skillMeta, player) {
        if (this.constructor === Skill) {
            throw new Error('Skill is an abstract class');
        }

        this.id = skillMeta.id;
        this.name = skillMeta.name;
        this.heroId = skillMeta.heroId;
        this.type = skillMeta.type;
        this.trigger = skillMeta.trigger;
        this.description = skillMeta.description || '';

        this.player = player;
        this.used = 0;
        this.maxUses = skillMeta.maxUses || null;
        this.limit = skillMeta.limit || null;
        this.isLordSkill = skillMeta.isLordSkill || false;

        this.state = {};
        this.enabled = true;
        this.hidden = false;

        this._hookId = null;
    }

    getId() {
        return this.id;
    }

    getName() {
        return this.name;
    }

    getTrigger() {
        return this.trigger;
    }

    getType() {
        return this.type;
    }

    canUse() {
        if (!this.enabled) return false;
        if (this.isLordSkill && !this.player.isLord) return false;
        if (this.limit !== null && this.used >= this.limit) return false;
        if (this.maxUses !== null && this.used >= this.maxUses) return false;
        return true;
    }

    use() {
        if (this.limit !== null) {
            this.used++;
        } else if (this.maxUses !== null) {
            this.used++;
        }
    }

    reset() {
        this.used = 0;
    }

    register(hookManager) {
        if (!hookManager || !this.trigger) return;

        const triggerType = TRIGGER_TO_HOOK_MAPPING[this.trigger] || this.trigger;

        this._hookId = hookManager.register(triggerType, this, this.getPriority());
    }

    unregister(hookManager) {
        if (this._hookId && hookManager) {
            hookManager.unregisterById(this._hookId);
            this._hookId = null;
        }
    }

    getPriority() {
        return HOOK_PRIORITIES.NORMAL;
    }

    async trigger(context) {
        throw new Error(`Skill.trigger() must be implemented for skill: ${this.name}`);
    }

    serialize() {
        return {
            id: this.id,
            name: this.name,
            heroId: this.heroId,
            type: this.type,
            trigger: this.trigger,
            used: this.used,
            maxUses: this.maxUses,
            limit: this.limit,
            isLordSkill: this.isLordSkill,
            state: this.state,
            enabled: this.enabled,
            hidden: this.hidden
        };
    }

    static deserialize(data, player) {
        throw new Error('Skill.deserialize() must be implemented by subclass');
    }
}

class ActiveSkill extends Skill {
    constructor(skillMeta, player) {
        super(skillMeta, player);
        this.targetType = skillMeta.targetType || null;
        this.needTarget = skillMeta.needTarget || false;
    }

    async trigger(context) {
        if (!this.canUse()) {
            return { triggered: false, reason: 'cannotUse' };
        }

        const canUse = await this.canUseSkill(context);
        if (!canUse) {
            return { triggered: false, reason: 'skillConditionNotMet' };
        }

        this.use();
        return await this.doExecute(context);
    }

    async canUseSkill(context) {
        return true;
    }

    async doExecute(context) {
        throw new Error(`ActiveSkill.doExecute() must be implemented for skill: ${this.name}`);
    }

    getPriority() {
        return HOOK_PRIORITIES.NORMAL + 10;
    }
}

class PassiveSkill extends Skill {
    constructor(skillMeta, player) {
        super(skillMeta, player);
    }

    async trigger(context) {
        if (!this.canUse()) {
            return { triggered: false, reason: 'cannotUse' };
        }

        const shouldTrigger = await this.shouldTrigger(context);
        if (!shouldTrigger) {
            return { triggered: false, reason: 'conditionNotMet' };
        }

        const result = await this.doExecute(context);
        if (result && result.triggered) {
            this.use();
        }
        return result;
    }

    async shouldTrigger(context) {
        return true;
    }

    async doExecute(context) {
        throw new Error(`PassiveSkill.doExecute() must be implemented for skill: ${this.name}`);
    }

    getPriority() {
        return HOOK_PRIORITIES.NORMAL;
    }
}

class LockedSkill extends Skill {
    constructor(skillMeta, player) {
        super(skillMeta, player);
    }

    async trigger(context) {
        if (!this.canUse()) {
            return { triggered: false, reason: 'cannotUse' };
        }

        const result = await this.doExecute(context);
        if (result && result.triggered) {
            this.use();
        }
        return result;
    }

    async doExecute(context) {
        throw new Error(`LockedSkill.doExecute() must be implemented for skill: ${this.name}`);
    }

    getPriority() {
        return HOOK_PRIORITIES.HIGH;
    }
}

class LimitedSkill extends Skill {
    constructor(skillMeta, player) {
        super(skillMeta, player);
        this.usedThisPhase = 0;
        this.phaseLimit = skillMeta.phaseLimit !== undefined ? skillMeta.phaseLimit : null;
    }

    canUse() {
        if (!this.enabled) return false;
        if (this.limit !== null && this.used >= this.limit) return false;
        if (this.maxUses !== null && this.used >= this.maxUses) return false;
        if (this.phaseLimit !== null && this.usedThisPhase >= this.phaseLimit) return false;
        return true;
    }

    use() {
        super.use();
        this.usedThisPhase++;
    }

    reset() {
        super.reset();
        this.usedThisPhase = 0;
    }

    async trigger(context) {
        if (!this.canUse()) {
            return { triggered: false, reason: 'cannotUse' };
        }

        const result = await this.doExecute(context);
        if (result && result.triggered) {
            this.use();
        }
        return result;
    }

    async doExecute(context) {
        throw new Error(`LimitedSkill.doExecute() must be implemented for skill: ${this.name}`);
    }
}

class LordSkill extends Skill {
    constructor(skillMeta, player) {
        super(skillMeta, player);
        this.isLordSkill = true;
    }

    canUse() {
        if (!this.enabled) return false;
        // 主公技挂载时已通过SkillRegistry过滤（身份场仅主公，2v2场所有人）
        // 此处不再重复检查身份
        return super.canUse();
    }

    getPriority() {
        return HOOK_PRIORITIES.HIGH + 10;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        Skill,
        ActiveSkill,
        PassiveSkill,
        LockedSkill,
        LimitedSkill,
        LordSkill
    };
}
