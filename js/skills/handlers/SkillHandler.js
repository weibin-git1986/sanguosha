// 技能处理器基类 - 为迁移硬编码技能提供统一接口

class SkillHandler {
    constructor(skillMeta, player, game) {
        this.skillMeta = skillMeta;
        this.skillId = skillMeta.id;
        this.skillName = skillMeta.name;
        this.player = player;
        this.game = game;
        this.state = {};
        this.enabled = true;
    }

    getSkillId() {
        return this.skillId;
    }

    getSkillName() {
        return this.skillName;
    }

    canUse() {
        return this.enabled;
    }

    enable() {
        this.enabled = true;
    }

    disable() {
        this.enabled = false;
    }

    async trigger(context = {}) {
        throw new Error(`${this.skillId} must implement trigger()`);
    }

    async invoke(context = {}) {
        if (!this.canUse()) {
            return null;
        }
        return await this.trigger(context);
    }

    getState(key) {
        return this.state[key];
    }

    setState(key, value) {
        this.state[key] = value;
    }

    clearState() {
        this.state = {};
    }

    reset() {
        this.state = {};
    }

    serialize() {
        return {
            skillId: this.skillId,
            state: this.state,
            enabled: this.enabled
        };
    }

    static create(skillMeta, player, game) {
        const HandlerClass = this.getHandlerClass(skillMeta.id);
        return HandlerClass ? new HandlerClass(skillMeta, player, game) : null;
    }

    static getHandlerClass(skillId) {
        return null;
    }
}

class PassiveSkillHandler extends SkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.type = 'passive';
    }

    async trigger(context = {}) {
        if (!this.canUse()) {
            return { triggered: false, reason: 'disabled' };
        }

        return await this.doExecute(context);
    }

    async doExecute(context = {}) {
        throw new Error(`${this.skillId} must implement doExecute()`);
    }

    shouldTrigger(context = {}) {
        return true;
    }
}

class ActiveSkillHandler extends SkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.type = 'active';
        this.usedCount = 0;
        this.maxUses = skillMeta.maxUses || null;
    }

    async trigger(context = {}) {
        if (!this.canUse()) {
            return { triggered: false, reason: 'disabled' };
        }

        if (this.maxUses !== null && this.usedCount >= this.maxUses) {
            return { triggered: false, reason: 'maxUsesReached' };
        }

        const canUse = await this.canUseSkill(context);
        if (!canUse) {
            return { triggered: false, reason: 'conditionNotMet' };
        }

        this.use();
        return await this.doExecute(context);
    }

    async canUseSkill(context = {}) {
        return true;
    }

    async doExecute(context = {}) {
        throw new Error(`${this.skillId} must implement doExecute()`);
    }

    use() {
        this.usedCount++;
    }

    reset() {
        this.usedCount = 0;
    }

    serialize() {
        return {
            ...super.serialize(),
            usedCount: this.usedCount,
            maxUses: this.maxUses
        };
    }
}

class LockedSkillHandler extends SkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.type = 'locked';
    }

    async trigger(context = {}) {
        if (!this.canUse()) {
            return { triggered: false, reason: 'disabled' };
        }

        return await this.doExecute(context);
    }

    async doExecute(context = {}) {
        throw new Error(`${this.skillId} must implement doExecute()`);
    }
}

class LordSkillHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.type = 'lord';
    }

    canUse() {
        if (!super.canUse()) return false;
        // 身份场仅主公可用，2v2场所有人可用
        if (this.game?.gameMode === 'identity' && this.player.role !== 'lord') return false;
        return true;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        SkillHandler,
        PassiveSkillHandler,
        ActiveSkillHandler,
        LockedSkillHandler,
        LordSkillHandler
    };
}
