class AnimationManager {
    constructor(game) {
        this.game = game;
        this.animationQueue = [];
        this.isPlaying = false;
        this.isPaused = false;
        this.pauseCallbacks = [];
        this.defaultDelay = 300;
        this.aiActionDelay = 800;
        this.lastActionTime = 0;
    }

    setAIActionDelay(delay) {
        this.aiActionDelay = delay;
    }

    async playAnimation(type, data, options = {}) {
        return new Promise(resolve => {
            const priority = options.priority || 0;
            const delay = options.delay || this.defaultDelay;
            
            const animationItem = {
                type,
                data,
                resolve,
                priority,
                delay,
                timestamp: Date.now()
            };

            this.animationQueue.push(animationItem);
            this.animationQueue.sort((a, b) => b.priority - a.priority);

            if (!this.isPlaying && !this.isPaused) {
                this.processQueue();
            }
        });
    }

    pause() {
        this.isPaused = true;
    }

    resume() {
        this.isPaused = false;
        if (!this.isPlaying && this.animationQueue.length > 0) {
            this.processQueue();
        }
    }

    async waitForQueueEmpty() {
        if (this.animationQueue.length === 0 && !this.isPlaying) {
            return;
        }
        return new Promise(resolve => {
            this.pauseCallbacks.push(resolve);
        });
    }

    isQueueEmpty() {
        return this.animationQueue.length === 0 && !this.isPlaying;
    }

    async processQueue() {
        if (this.animationQueue.length === 0) {
            this.isPlaying = false;
            this._resolvePauseCallbacks();
            return;
        }

        this.isPlaying = true;

        while (this.animationQueue.length > 0 && !this.isPaused) {
            const { type, data, resolve, delay } = this.animationQueue.shift();

            await this._applyDelay(delay);

            try {
                switch (type) {
                    case 'cardFly':
                        await this.cardFly(data.card, data.from, data.to, data.duration);
                        break;
                    case 'damage':
                        await this.damageEffect(data.player, data.amount, data.type);
                        break;
                    case 'heal':
                        await this.healEffect(data.player, data.amount);
                        break;
                    case 'skill':
                        await this.skillEffect(data.player, data.skillName, data.options);
                        break;
                    case 'pindian':
                        await this.pindianAnimation(data.initiator, data.target, data.result);
                        break;
                    case 'chainBind':
                        await this.chainBindEffect(data.player);
                        break;
                    case 'chainUnbind':
                        await this.chainUnbindEffect(data.player);
                        break;
                    case 'revealHero':
                        await this.revealHeroAnimation(data.player, data.hero, data.heroType);
                        break;
                    case 'teamFormation':
                        await this.teamFormationAnimation(data.teams);
                        break;
                    case 'judge':
                        await this.judgeAnimation(data.player, data.card, data.resultCard, data.effectName);
                        break;
                    case 'discard':
                        await this.discardAnimation(data.cards, data.playerElement, data.duration);
                        break;
                    case 'transfer':
                        await this.transferAnimation(data.card, data.from, data.to, data.duration);
                        break;
                }
            } catch (error) {
                console.error('[AnimationManager] Error playing animation:', error);
            }

            resolve();
        }

        this.isPlaying = false;
        this._resolvePauseCallbacks();
    }

    async _applyDelay(delay) {
        if (delay <= 0) return;
        
        const now = Date.now();
        const timeSinceLastAction = now - this.lastActionTime;
        
        if (timeSinceLastAction < delay) {
            const waitTime = delay - timeSinceLastAction;
            await new Promise(r => setTimeout(r, waitTime));
        }
        
        this.lastActionTime = Date.now();
    }

    _resolvePauseCallbacks() {
        while (this.pauseCallbacks.length > 0) {
            const callback = this.pauseCallbacks.shift();
            callback();
        }
    }

    async cardFly(card, from, to, duration = 800) {
        if (typeof this.game.animateCardFly === 'function') {
            await this.game.animateCardFly(card, from, to, duration);
        }
    }

    async damageEffect(player, amount, type = 'normal') {
        if (typeof this.game.showDamage === 'function') {
            await this.game.showDamage(player, amount, type);
        }
    }

    async healEffect(player, amount) {
        if (typeof this.game.showHeal === 'function') {
            await this.game.showHeal(player, amount);
        }
    }

    async skillEffect(player, skillName, options = {}) {
        if (typeof this.game.showSkillEffect === 'function') {
            await this.game.showSkillEffect(player, skillName, options);
        }
    }

    async pindianAnimation(initiator, target, result) {
        if (typeof this.game.playPindianAnimation === 'function') {
            await this.game.playPindianAnimation(initiator, target, result);
        }
    }

    async chainBindEffect(player) {
        if (typeof this.game.playChainBindAnimation === 'function') {
            await this.game.playChainBindAnimation(player);
        }
    }

    async chainUnbindEffect(player) {
        if (typeof this.game.playChainUnbindAnimation === 'function') {
            await this.game.playChainUnbindAnimation(player);
        }
    }

    async revealHeroAnimation(player, hero, heroType) {
        if (typeof this.game.playRevealHeroAnimation === 'function') {
            await this.game.playRevealHeroAnimation(player, hero, heroType);
        }
    }

    async teamFormationAnimation(teams) {
        if (typeof this.game.playTeamFormationAnimation === 'function') {
            await this.game.playTeamFormationAnimation(teams);
        }
    }

    async judgeAnimation(player, card, resultCard, effectName) {
        if (typeof this.game.showJudgmentAnimation === 'function') {
            await this.game.showJudgmentAnimation(player, card, resultCard, effectName);
        }
    }

    async discardAnimation(cards, playerElement, duration = 800) {
        if (typeof this.game.animateDiscardCard === 'function') {
            for (const card of cards) {
                await this.game.animateDiscardCard(card, playerElement, duration);
            }
        }
    }

    async transferAnimation(card, from, to, duration = 500) {
        if (typeof this.game.animateCardFlyFromTo === 'function') {
            await this.game.animateCardFlyFromTo(card, from, to, duration);
        }
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AnimationManager };
}