// AI决策注册中心 - 支持动态注册武将/技能特有的决策逻辑

const DECISION_TYPES = {
    SKILL_USE: 'skillUse',
    SKILL_TARGET: 'skillTarget',
    CARD_USE: 'cardUse',
    CARD_TARGET: 'cardTarget',
    RESPONSE: 'response',
    JUDGE: 'judge',
    EQUIP: 'equip',
    DISCARD: 'discard'
};

const DECISION_PRIORITIES = {
    CRITICAL: 100,
    HIGH: 75,
    NORMAL: 50,
    LOW: 25
};

class AIDecisionRegistry {
    constructor() {
        this.skillDecisions = new Map();
        this.heroDecisions = new Map();
        this.cardDecisions = new Map();
        this.globalDecisions = new Map();
        this.decisionCache = new Map();
    }

    registerSkillDecision(skillId, decisionHandler, priority = DECISION_PRIORITIES.NORMAL) {
        if (!skillId || !decisionHandler) {
            throw new Error('Invalid skill decision registration: missing skillId or handler');
        }

        this.skillDecisions.set(skillId, {
            handler: decisionHandler,
            priority: priority,
            type: DECISION_TYPES.SKILL_USE
        });

        this.invalidateCache();
        return true;
    }

    registerHeroDecision(heroId, decisionHandler, priority = DECISION_PRIORITIES.NORMAL) {
        if (!heroId || !decisionHandler) {
            throw new Error('Invalid hero decision registration: missing heroId or handler');
        }

        this.heroDecisions.set(heroId, {
            handler: decisionHandler,
            priority: priority,
            type: 'heroSpecific'
        });

        this.invalidateCache();
        return true;
    }

    registerCardDecision(cardKey, decisionHandler, priority = DECISION_PRIORITIES.NORMAL) {
        if (!cardKey || !decisionHandler) {
            throw new Error('Invalid card decision registration: missing cardKey or handler');
        }

        this.cardDecisions.set(cardKey, {
            handler: decisionHandler,
            priority: priority,
            type: DECISION_TYPES.CARD_USE
        });

        this.invalidateCache();
        return true;
    }

    registerGlobalDecision(decisionType, decisionHandler, priority = DECISION_PRIORITIES.NORMAL) {
        if (!decisionType || !decisionHandler) {
            throw new Error('Invalid global decision registration: missing type or handler');
        }

        if (!this.globalDecisions.has(decisionType)) {
            this.globalDecisions.set(decisionType, []);
        }

        this.globalDecisions.get(decisionType).push({
            handler: decisionHandler,
            priority: priority
        });

        this.globalDecisions.get(decisionType).sort((a, b) => b.priority - a.priority);
        this.invalidateCache();
        return true;
    }

    getSkillDecision(skillId) {
        return this.skillDecisions.get(skillId) || null;
    }

    getHeroDecision(heroId) {
        return this.heroDecisions.get(heroId) || null;
    }

    getCardDecision(cardKey) {
        return this.cardDecisions.get(cardKey) || null;
    }

    getGlobalDecisions(decisionType) {
        return this.globalDecisions.get(decisionType) || [];
    }

    getDecisionForSkill(skillId) {
        const cacheKey = `skill:${skillId}`;

        if (this.decisionCache.has(cacheKey)) {
            return this.decisionCache.get(cacheKey);
        }

        let decision = this.skillDecisions.get(skillId);

        if (!decision) {
            decision = this.findGenericSkillDecision(skillId);
        }

        if (decision) {
            this.decisionCache.set(cacheKey, decision);
        }

        return decision;
    }

    getDecisionForHero(heroId) {
        const cacheKey = `hero:${heroId}`;

        if (this.decisionCache.has(cacheKey)) {
            return this.decisionCache.get(cacheKey);
        }

        const decision = this.heroDecisions.get(heroId) || null;

        if (decision) {
            this.decisionCache.set(cacheKey, decision);
        }

        return decision;
    }

    getDecisionForCard(cardKey) {
        const cacheKey = `card:${cardKey}`;

        if (this.decisionCache.has(cacheKey)) {
            return this.decisionCache.get(cacheKey);
        }

        let decision = this.cardDecisions.get(cardKey);

        if (!decision) {
            decision = this.findGenericCardDecision(cardKey);
        }

        if (decision) {
            this.decisionCache.set(cacheKey, decision);
        }

        return decision;
    }

    findGenericSkillDecision(skillId) {
        const skillMeta = typeof SKILL_DATABASE !== 'undefined' ? SKILL_DATABASE[skillId] : null;

        if (!skillMeta) return null;

        const heroDecision = this.heroDecisions.get(skillMeta.heroId);
        if (heroDecision) return heroDecision;

        return null;
    }

    findGenericCardDecision(cardKey) {
        const cardMeta = typeof CARD_DATABASE !== 'undefined' ? CARD_DATABASE[cardKey] : null;

        if (!cardMeta) return null;

        const effectCategory = cardMeta.effectCategory;

        const genericHandlers = this.globalDecisions.get(DECISION_TYPES.CARD_USE) || [];
        for (const entry of genericHandlers) {
            if (entry.handler.canHandle && entry.handler.canHandle(cardKey, cardMeta)) {
                return entry;
            }
        }

        return null;
    }

    getAllHeroDecisions() {
        return Array.from(this.heroDecisions.entries()).map(([heroId, decision]) => ({
            heroId,
            priority: decision.priority,
            type: decision.type
        }));
    }

    getAllSkillDecisions() {
        return Array.from(this.skillDecisions.entries()).map(([skillId, decision]) => ({
            skillId,
            priority: decision.priority,
            type: decision.type
        }));
    }

    getAllCardDecisions() {
        return Array.from(this.cardDecisions.entries()).map(([cardKey, decision]) => ({
            cardKey,
            priority: decision.priority,
            type: decision.type
        }));
    }

    unregisterSkillDecision(skillId) {
        const result = this.skillDecisions.delete(skillId);
        this.invalidateCache();
        return result;
    }

    unregisterHeroDecision(heroId) {
        const result = this.heroDecisions.delete(heroId);
        this.invalidateCache();
        return result;
    }

    unregisterCardDecision(cardKey) {
        const result = this.cardDecisions.delete(cardKey);
        this.invalidateCache();
        return result;
    }

    invalidateCache() {
        this.decisionCache.clear();
    }

    clear() {
        this.skillDecisions.clear();
        this.heroDecisions.clear();
        this.cardDecisions.clear();
        this.globalDecisions.clear();
        this.decisionCache.clear();
    }

    async executeDecision(decision, context) {
        if (!decision || !decision.handler) {
            return { executed: false, reason: 'noDecision' };
        }

        try {
            const result = await decision.handler.execute(context);
            return {
                executed: true,
                result: result
            };
        } catch (error) {
            console.error(`Decision execution error:`, error);
            return {
                executed: false,
                reason: 'executionError',
                error: error.message
            };
        }
    }

    serialize() {
        return {
            skillDecisions: Array.from(this.skillDecisions.keys()),
            heroDecisions: Array.from(this.heroDecisions.keys()),
            cardDecisions: Array.from(this.cardDecisions.keys()),
            globalDecisions: Array.from(this.globalDecisions.keys())
        };
    }
}

const aiDecisionRegistry = new AIDecisionRegistry();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        DECISION_TYPES,
        DECISION_PRIORITIES,
        AIDecisionRegistry,
        aiDecisionRegistry
    };
}
