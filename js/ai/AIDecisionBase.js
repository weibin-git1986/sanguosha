// AI决策基类 - 提供决策框架和可扩展接口

class AIDecisionBase {
    constructor(player, game) {
        this.player = player;
        this.game = game;
        this.registry = null;
        this.context = null;
    }

    setRegistry(registry) {
        this.registry = registry;
    }

    setContext(context) {
        this.context = context;
    }

    async makeDecision(decisionType, options = {}) {
        const context = this.buildContext(decisionType, options);

        const decision = await this.findBestDecision(decisionType, context);

        if (decision) {
            return await this.executeDecision(decision, context);
        }

        return { decided: false };
    }

    buildContext(decisionType, options = {}) {
        return {
            player: this.player,
            game: this.game,
            decisionType: decisionType,
            options: options,
            timestamp: Date.now()
        };
    }

    async findBestDecision(decisionType, context) {
        return null;
    }

    async executeDecision(decision, context) {
        return { executed: false, reason: 'notImplemented' };
    }

    evaluateValue(action, context) {
        return 0;
    }

    evaluateRisk(action, context) {
        return 0;
    }

    getPriorityScore(action, context) {
        const valueScore = this.evaluateValue(action, context);
        const riskScore = this.evaluateRisk(action, context);
        const baseScore = action.baseScore || 50;

        return baseScore + (valueScore * 0.4) - (riskScore * 0.3);
    }

    isActionValid(action, context) {
        if (!action) return false;
        if (action.requiresTarget && !action.target) return false;
        if (action.minHp && this.player.hp < action.minHp) return false;
        if (action.requiresCard && !this.hasCard(action.requiresCard)) return false;
        if (action.requiresSkill && !this.hasSkill(action.requiresSkill)) return false;
        return true;
    }

    hasCard(cardKeyOrType) {
        if (!this.player.hand) return false;
        return this.player.hand.some(card => {
            if (typeof cardKeyOrType === 'string') {
                return card.key === cardKeyOrType || card.type === cardKeyOrType;
            }
            return false;
        });
    }

    hasSkill(skillIdOrName) {
        if (!this.player.skills) return false;
        return this.player.skills.some(skill => {
            if (typeof skillIdOrName === 'string') {
                const name = skill.name || skill;
                const id = skill.id || skill;
                return name === skillIdOrName || id === skillIdOrName;
            }
            return false;
        });
    }

    getAlivePlayers() {
        return this.game.players.filter(p => !p.isDead);
    }

    getEnemyPlayers() {
        return this.getAlivePlayers().filter(p => {
            if (p === this.player) return false;
            return !this.isAlly(p);
        });
    }

    getAllyPlayers() {
        return this.getAlivePlayers().filter(p => {
            if (p === this.player) return false;
            return this.isAlly(p);
        });
    }

    isAlly(player) {
        return Utils.isIdentityAlly(this.player, player, this.game);
    }

    serialize() {
        return {
            playerId: this.player.id,
            gameState: this.game?.gameState || 'unknown'
        };
    }
}

class SkillDecisionBase extends AIDecisionBase {
    constructor(player, game) {
        super(player, game);
        this.skillId = null;
        this.skillMeta = null;
    }

    async findBestDecision(decisionType, context) {
        const skillDecision = this.registry?.getDecisionForSkill(this.skillId);

        if (skillDecision) {
            return skillDecision;
        }

        return this.getDefaultDecision(context);
    }

    getDefaultDecision(context) {
        return null;
    }

    async executeDecision(decision, context) {
        return { executed: false, reason: 'skillDecisionNotImplemented' };
    }

    canUseSkill() {
        if (!this.skillMeta) return false;
        if (this.skillMeta.type === 'lord' && !this.player.isLord) return false;
        if (this.skillMeta.limit && this.skillUsed >= this.skillMeta.limit) return false;
        return true;
    }

    evaluateSkillTargets(targets, context) {
        if (!targets || targets.length === 0) return null;

        let bestTarget = null;
        let bestScore = -Infinity;

        for (const target of targets) {
            const score = this.evaluateTarget(target, context);
            if (score > bestScore) {
                bestScore = score;
                bestTarget = target;
            }
        }

        return bestScore > 0 ? { target: bestTarget, score: bestScore } : null;
    }

    evaluateTarget(target, context) {
        return 0;
    }
}

class CardDecisionBase extends AIDecisionBase {
    constructor(player, game) {
        super(player, game);
        this.cardKey = null;
        this.cardMeta = null;
    }

    async findBestDecision(decisionType, context) {
        const cardDecision = this.registry?.getDecisionForCard(this.cardKey);

        if (cardDecision) {
            return cardDecision;
        }

        return this.getDefaultDecision(context);
    }

    getDefaultDecision(context) {
        return null;
    }

    async executeDecision(decision, context) {
        return { executed: false, reason: 'cardDecisionNotImplemented' };
    }

    canUseCard() {
        if (!this.cardKey) return false;
        return this.hasCard(this.cardKey);
    }

    evaluateCardTargets(targets, context) {
        if (!targets || targets.length === 0) return null;

        let bestTarget = null;
        let bestScore = -Infinity;

        for (const target of targets) {
            const score = this.evaluateTarget(target, context);
            if (score > bestScore) {
                bestScore = score;
                bestTarget = target;
            }
        }

        return bestScore > 0 ? { target: bestTarget, score: bestScore } : null;
    }

    evaluateTarget(target, context) {
        return 0;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        AIDecisionBase,
        SkillDecisionBase,
        CardDecisionBase
    };
}
