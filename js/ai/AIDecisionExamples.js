// 技能决策示例 - 展示如何注册武将/技能特有的AI决策逻辑

class RendeDecisionHandler {
    constructor() {
        this.skillId = 'rende';
        this.skillName = '仁德';
    }

    async execute(context) {
        const { player, game, cardsToGive } = context;

        if (!cardsToGive || cardsToGive.length === 0) {
            return { shouldUse: false, reason: 'noCards' };
        }

        const potentialTargets = game.players.filter(p =>
            !p.isDead &&
            p !== player &&
            this.isAlly(player, p, game)
        );

        if (potentialTargets.length === 0) {
            return { shouldUse: false, reason: 'noAllyTargets' };
        }

        const ally = this.selectBestAlly(potentialTargets, player, game);

        if (!ally) {
            return { shouldUse: false, reason: 'noGoodTarget' };
        }

        const hpMissing = player.maxHp - player.hp;
        // **C 修正**（2026-06-11，详见 MIGRATION_CLIENT_TODO.md 记录 3.1）：
        //   仁德累计给出牌数：从 `player.rendeCardsGiven`（顶层）→ `player.markers.rende.cardsGivenThisTurn`（嵌套）
        const rendeCardsGiven = (player.markers && player.markers.rende && player.markers.rende.cardsGivenThisTurn) || 0;
        const willHeal = hpMissing > 0 && rendeCardsGiven < 2 && (rendeCardsGiven + cardsToGive.length) >= 2;
        if (willHeal) {
            return {
                shouldUse: true,
                target: ally,
                cards: cardsToGive,
                healSelf: true,
                value: this.calculateValue(cardsToGive, ally, player, game) + 30
            };
        }

        if (hpMissing > 0 && rendeCardsGiven < 2 && cardsToGive.length >= 2) {
            return {
                shouldUse: true,
                target: ally,
                cards: cardsToGive,
                healSelf: true,
                value: this.calculateValue(cardsToGive, ally, player, game)
            };
        }

        if (ally.hp < ally.maxHp) {
            return {
                shouldUse: true,
                target: ally,
                cards: cardsToGive,
                healAlly: true,
                value: this.calculateValue(cardsToGive, ally, player, game)
            };
        }

        const cardCount = cardsToGive.length;
        if (cardCount >= 2) {
            return {
                shouldUse: true,
                target: ally,
                cards: cardsToGive,
                value: this.calculateValue(cardsToGive, ally, player, game)
            };
        }

        return { shouldUse: false, reason: 'lowValue' };
    }

    selectBestAlly(potentialAllies, player, game) {
        let bestAlly = null;
        let bestScore = -Infinity;

        for (const ally of potentialAllies) {
            let score = 0;

            const hpMissing = ally.maxHp - ally.hp;
            score += hpMissing * 20;

            const handCount = ally.hand.length;
            score += handCount * 2;

            const distance = Utils.calculateDistance(game, player, ally);
            score -= distance * 5;

            if (ally.role === 'lord') score += 30;
            if (ally.role === 'loyalist') score += 15;

            if (score > bestScore) {
                bestScore = score;
                bestAlly = ally;
            }
        }

        return bestAlly;
    }

    calculateValue(cards, target, player, game) {
        let value = cards.length * 10;

        const hpMissing = target.maxHp - target.hp;
        if (hpMissing > 0) {
            value += hpMissing * 25;
        }

        const myRole = player.role;
        if (target.role === 'lord' && (myRole === 'loyalist' || myRole === 'lord')) {
            value *= 1.5;
        }

        return value;
    }

    isAlly(player1, player2, game) {
        if (game.gameMode === 'free') return false;

        const role1 = player1.role;
        const role2 = player2.role;

        if (role1 === 'lord' || role1 === 'loyalist') {
            return role2 === 'lord' || role2 === 'loyalist';
        }
        if (role1 === 'rebel') {
            return role2 === 'rebel';
        }
        if (role1 === 'traitor') {
            const aliveCount = game.players.filter(p => !p.isDead).length;
            if (aliveCount > 2) {
                return role2 === 'lord';
            }
        }
        return false;
    }
}

class KongchengDecisionHandler {
    constructor() {
        this.skillId = 'kongcheng';
        this.skillName = '空城';
    }

    canHandle(context) {
        const { player, cardKey, cardType, target } = context;

        if (cardKey === 'sha' || cardKey === 'juedou') {
            return player.hand.length === 0;
        }

        return false;
    }

    async execute(context) {
        return {
            canBeTarget: false,
            reason: 'kongchengActivated',
            skill: this.skillName
        };
    }
}

class WushengDecisionHandler {
    constructor() {
        this.skillId = 'wusheng';
        this.skillName = '武圣';
    }

    canHandle(context) {
        const { player, requiredCard, alternativeCard } = context;

        if (alternativeCard && alternativeCard.isRed && !player.hasCard(requiredCard)) {
            return true;
        }

        return false;
    }

    async execute(context) {
        const { player, target, game } = context;

        const redCards = player.hand.filter(c => c.isRed && c.key !== 'shan');

        if (redCards.length === 0) {
            return { shouldConvert: false, reason: 'noRedCards' };
        }

        let bestCard = null;
        let bestScore = -Infinity;

        for (const card of redCards) {
            let score = 50;

            if (card.key === 'sha' || card.key === 'huosha' || card.key === 'leisha') {
                score += 30;
            }

            const enemyCount = game.players.filter(p =>
                !p.isDead && p !== player && !this.isAlly(player, p, game)
            ).length;
            score += enemyCount * 5;

            if (score > bestScore) {
                bestScore = score;
                bestCard = card;
            }
        }

        return {
            shouldConvert: true,
            card: bestCard,
            asCard: 'sha',
            value: bestScore
        };
    }

    isAlly(player1, player2, game) {
        const role1 = player1.role;
        const role2 = player2.role;

        if (game.gameMode === 'identity') {
            if (role1 === 'lord' || role1 === 'loyalist') {
                return role2 === 'lord' || role2 === 'loyalist';
            }
            if (role1 === 'rebel') return role2 === 'rebel';
            if (role1 === 'traitor') {
                return game.players.filter(p => !p.isDead).length > 2 && role2 === 'lord';
            }
        }
        return false;
    }
}

aiDecisionRegistry.registerSkillDecision('rende', new RendeDecisionHandler(), DECISION_PRIORITIES.HIGH);
aiDecisionRegistry.registerSkillDecision('kongcheng', new KongchengDecisionHandler(), DECISION_PRIORITIES.CRITICAL);
aiDecisionRegistry.registerSkillDecision('wusheng', new WushengDecisionHandler(), DECISION_PRIORITIES.HIGH);

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        RendeDecisionHandler,
        KongchengDecisionHandler,
        WushengDecisionHandler
    };
}
