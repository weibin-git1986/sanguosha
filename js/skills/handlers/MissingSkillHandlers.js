// 缺失技能处理器 - 填补没有Handler类的技能
// 这些Handler实现了实际的游戏逻辑

class GuanxingHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state = {};
    }

    async doExecute(context = {}) {
        return { triggered: false, reason: 'handledDirectly' };
    }

    shouldTrigger(context = {}) {
        return false;
    }
}

class BiyueHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        if (!this.player.isMyTurn()) {
            return { triggered: false, reason: 'notYourTurn' };
        }

        const drawnCards = [];
        for (let i = 0; i < 1; i++) {
            const card = this.game.deck.pop();
            if (card) {
                drawnCards.push(card);
                this.player.gainCards(card);
            }
        }

        this.game.showSkillEffect(this.player, '闭月');

        return {
            triggered: true,
            skillId: this.skillId,
            drawCount: drawnCards.length,
            cards: drawnCards
        };
    }

    shouldTrigger(context = {}) {
        return context.phase === 'end' && this.player.isMyTurn();
    }
}

class JizhiHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { card } = context;

        if (!card) {
            return { triggered: false, reason: 'noCard' };
        }

        const drawnCards = [];
        for (let i = 0; i < 1; i++) {
            const drawn = this.game.deck.pop();
            if (drawn) {
                drawnCards.push(drawn);
                this.player.gainCards(drawn);
            }
        }

        this.game.showSkillEffect(this.player, '集智');

        return {
            triggered: true,
            skillId: this.skillId,
            drawCount: drawnCards.length,
            cards: drawnCards
        };
    }

    shouldTrigger(context = {}) {
        return context.event === 'cardUsed' && context.card && context.card.type === 'trick';
    }
}

class QicaiHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        return {
            triggered: true,
            skillId: this.skillId,
            rangeBonus: 1
        };
    }
}

class QianxunHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        return {
            triggered: true,
            skillId: this.skillId,
            effect: 'ignoreTricks'
        };
    }
}

class LianyingHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.cardsLost = 0;
    }

    async doExecute(context = {}) {
        const { lostCount } = context;

        if (lostCount < 2) {
            return { triggered: false, reason: 'notEnoughCards' };
        }

        this.state.cardsLost += lostCount;
        const drawCount = Math.floor(this.state.cardsLost / 2);

        const drawnCards = [];
        for (let i = 0; i < drawCount; i++) {
            const card = this.game.deck.pop();
            if (card) {
                drawnCards.push(card);
                this.player.gainCards(card);
            }
        }

        this.game.showSkillEffect(this.player, '连营');

        return {
            triggered: true,
            skillId: this.skillId,
            drawCount: drawnCards.length,
            cards: drawnCards
        };
    }

    shouldTrigger(context = {}) {
        return context.event === 'cardLost' && context.lostCount >= 2 && this.player.hand.length === 0;
    }

    reset() {
        super.reset();
        this.state.cardsLost = 0;
    }
}

class QixiHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.maxUses = 1;
    }

    async doExecute(context = {}) {
        const { target } = context;

        if (!target) {
            return { triggered: false, reason: 'noTarget' };
        }

        const equips = target.getEquips ? target.getEquips() : [];
        if (equips.length === 0) {
            return { triggered: false, reason: 'noEquips' };
        }

        const randomIndex = Math.floor(Math.random() * equips.length);
        const discarded = equips[randomIndex];

        if (target.removeEquip) {
            target.removeEquip(randomIndex);
        }

        this.game.deck.discard.push(discarded);

        this.game.showSkillEffect(this.player, '奇袭');

        return {
            triggered: true,
            skillId: this.skillId,
            card: discarded,
            asCard: 'sha'
        };
    }

    async canUseSkill(context = {}) {
        const { target } = context;
        if (!target) return false;
        const equips = target.getEquips ? target.getEquips() : [];
        return equips.length > 0;
    }
}

class KurouHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.maxUses = 1;
    }

    async doExecute(context = {}) {
        const loseHp = Math.min(2, Math.max(0, this.player.hp - 1));

        if (loseHp <= 0) {
            return { triggered: false, reason: 'noHpToLose' };
        }

        this.player.hp = Math.max(1, this.player.hp - loseHp);

        const drawnCards = [];
        for (let i = 0; i < 2; i++) {
            const card = this.game.deck.pop();
            if (card) {
                drawnCards.push(card);
                this.player.gainCards(card);
            }
        }

        this.game.showSkillEffect(this.player, '苦肉');

        return {
            triggered: true,
            skillId: this.skillId,
            loseHp: loseHp,
            drawCount: drawnCards.length,
            cards: drawnCards
        };
    }

    async canUseSkill(context = {}) {
        return this.player.hp > 1;
    }
}

class GuoseHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.maxUses = 1;
    }

    async doExecute(context = {}) {
        const diamondCards = this.player.hand.filter(c => c.suit === 'diamond');

        if (diamondCards.length === 0) {
            return { triggered: false, reason: 'noDiamondCard' };
        }

        this.game.showSkillEffect(this.player, '国色');

        return {
            triggered: true,
            skillId: this.skillId,
            card: diamondCards[0],
            effect: 'delayTrick'
        };
    }

    async canUseSkill(context = {}) {
        return this.player.hand.some(c => c.suit === 'diamond');
    }
}

class LiuliHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { target, attackRange } = context;

        if (!target) {
            return { triggered: false, reason: 'noTarget' };
        }

        this.game.showSkillEffect(this.player, '流离');

        return {
            triggered: true,
            skillId: this.skillId,
            deflect: true,
            from: this.player,
            to: target,
            range: attackRange || 1
        };
    }

    async canUseSkill(context = {}) {
        return context.event === 'shaTarget' && context.target === this.player;
    }
}

class QingnangHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.maxUses = 1;
    }

    async doExecute(context = {}) {
        const { target } = context;

        if (!target || target.isDead) {
            return { triggered: false, reason: 'invalidTarget' };
        }

        if (target.hp >= target.maxHp) {
            return { triggered: false, reason: 'alreadyFullHp' };
        }

        target.hp = Math.min(target.maxHp, target.hp + 1);

        if (this.player.hand.length > 0) {
            const card = this.player.hand[this.player.hand.length - 1];
            await this.player.discardCardFromHand(card, this.game, { reason: 'qingnang' });
        }

        this.game.showSkillEffect(this.player, '青囊');

        return {
            triggered: true,
            skillId: this.skillId,
            heal: 1,
            target: target
        };
    }

    async canUseSkill(context = {}) {
        const { target } = context;
        return target && target.hp < target.maxHp;
    }
}

class JijiuHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { card, player } = context;

        if (!card) {
            return { triggered: false, reason: 'noCard' };
        }

        if (card.isRed && !this.player.isMyTurn()) {
            this.player.gainCards(card);

            this.game.showSkillEffect(this.player, '急救');

            return {
                triggered: true,
                skillId: this.skillId,
                card: card,
                usedAs: 'tao'
            };
        }

        return { triggered: false, reason: 'notRedOrNotYourTurn' };
    }

    shouldTrigger(context = {}) {
        return context.event === 'cardLost' &&
               context.card &&
               context.card.isRed &&
               !this.player.isMyTurn();
    }
}

class LuanjiHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.maxUses = 1;
    }

    async doExecute(context = {}) {
        const { card } = context;

        if (!card || this.player.hand.length < 2) {
            return { triggered: false, reason: 'notEnoughCards' };
        }

        const randomIndex = Math.floor(Math.random() * this.player.hand.length);
        const selectedCard = this.player.hand[randomIndex];
        await this.player.discardCardFromHand(selectedCard, this.game, { reason: 'luanji' });

        this.game.showSkillEffect(this.player, '乱击');

        return {
            triggered: true,
            skillId: this.skillId,
            card: selectedCard,
            asCard: 'wuxie'
        };
    }

    async canUseSkill(context = {}) {
        return this.player.hand.length >= 2;
    }
}

class BeigeHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.damageTaken = 0;
    }

    async doExecute(context = {}) {
        const { damage, victim, source } = context;

        if (!damage || damage <= 0) {
            return { triggered: false, reason: 'invalidDamage' };
        }

        if (!victim) {
            return { triggered: false, reason: 'noVictim' };
        }

        if (this.player.isAI && this.player.advancedAI) {
            const isVictimAlly = victim === this.player || this.player.advancedAI.isAlly(this.game, victim);
            if (!isVictimAlly) {
                return { triggered: false, reason: 'victimIsEnemy' };
            }
            if (this.player.hand.length === 0) {
                return { triggered: false, reason: 'noHandCards' };
            }
        } else {
            if (victim !== this.player) {
                return { triggered: false, reason: 'invalidDamage' };
            }
        }

        this.state.damageTaken += damage;

        const drawnCards = [];
        for (let i = 0; i < damage; i++) {
            const card = this.game.deck.pop();
            if (card) {
                drawnCards.push(card);
            }
        }

        if (drawnCards.length > 0) {
            this.player.gainCards(drawnCards);
        }

        this.game.showSkillEffect(this.player, '悲歌');

        return {
            triggered: true,
            skillId: this.skillId,
            damage: damage,
            drawCount: drawnCards.length,
            cards: drawnCards,
            victim: victim
        };
    }

    shouldTrigger(context = {}) {
        if (context.event !== 'damage') return false;
        if (this.player.isAI && this.player.advancedAI) {
            const victim = context.victim;
            return victim && (victim === this.player || this.player.advancedAI.isAlly(this.game, victim));
        }
        return context.victim === this.player;
    }

    reset() {
        super.reset();
        this.state.damageTaken = 0;
    }
}

class HangshangHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.killCount = 0;
    }

    async doExecute(context = {}) {
        const { killed, killer } = context;

        if (!killed || killer !== this.player) {
            return { triggered: false, reason: 'notAKill' };
        }

        this.state.killCount++;

        if (this.player.maxHp < 5) {
            this.player.maxHp++;
            this.player.hp++;
        }

        this.game.showSkillEffect(this.player, '行殇');

        return {
            triggered: true,
            skillId: this.skillId,
            kills: this.state.killCount,
            maxHpBonus: 1,
            hpBonus: 1
        };
    }

    shouldTrigger(context = {}) {
        return context.event === 'kill' && context.killer === this.player;
    }

    reset() {
        super.reset();
        this.state.killCount = 0;
    }
}

class QianxiHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { target, card, distance } = context;

        if (!target) {
            return { triggered: false, reason: 'noTarget' };
        }

        if (card && !['sha', 'huosha', 'leisha', 'bing_sha'].includes(card.key)) {
            return { triggered: false, reason: 'notSha' };
        }

        if (distance !== 1) {
            return { triggered: false, reason: 'notAdjacent' };
        }

        const judgeCard = this.game.deck.draw(1)[0];

        this.game.showSkillEffect(this.player, '潜袭');

        const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
        if (suitName !== 'heart') {
            return {
                triggered: true,
                skillId: this.skillId,
                cancelled: true,
                prevented: true,
                judgeResult: judgeCard,
                effect: 'reduceMaxHp',
                target: target
            };
        }

        return { triggered: false, reason: 'judgeResultHeart' };
    }

    shouldTrigger(context = {}) {
        return context.event === 'beforeDamage' && context.source === this.player;
    }
}

class JiuyuanHandler extends LordSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { source, healAmount } = context;

        if (!source || source === this.player) {
            return { triggered: false, reason: 'notFromLord' };
        }

        if (healAmount <= 0) {
            return { triggered: false, reason: 'noHeal' };
        }

        this.game.showSkillEffect(this.player, '救援');

        return {
            triggered: true,
            skillId: this.skillId,
            extraHeal: 1,
            source: source
        };
    }

    shouldTrigger(context = {}) {
        return context.event === 'heal' && context.source && context.source.isLord;
    }
}

class CardLostHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.lastLostCard = null;
    }

    async doExecute(context = {}) {
        const { card, reason } = context;

        if (!card) {
            return { triggered: false, reason: 'noCard' };
        }

        this.state.lastLostCard = card;

        return {
            triggered: true,
            skillId: this.skillId,
            card: card,
            reason: reason
        };
    }

    shouldTrigger(context = {}) {
        return context.event === 'cardLost';
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        GuanxingHandler,
        BiyueHandler,
        JizhiHandler,
        QicaiHandler,
        QianxunHandler,
        LianyingHandler,
        QixiHandler,
        KurouHandler,
        GuoseHandler,
        LiuliHandler,
        QingnangHandler,
        JijiuHandler,
        LuanjiHandler,
        BeigeHandler,
        HangshangHandler,
        QianxiHandler,
        JiuyuanHandler,
        CardLostHandler
    };
}

if (typeof window !== 'undefined') {
    window.GuanxingHandler = GuanxingHandler;
    window.BiyueHandler = BiyueHandler;
    window.JizhiHandler = JizhiHandler;
    window.QicaiHandler = QicaiHandler;
    window.QianxunHandler = QianxunHandler;
    window.LianyingHandler = LianyingHandler;
    window.QixiHandler = QixiHandler;
    window.KurouHandler = KurouHandler;
    window.GuoseHandler = GuoseHandler;
    window.LiuliHandler = LiuliHandler;
    window.QingnangHandler = QingnangHandler;
    window.JijiuHandler = JijiuHandler;
    window.LuanjiHandler = LuanjiHandler;
    window.BeigeHandler = BeigeHandler;
    window.HangshangHandler = HangshangHandler;
    window.QianxiHandler = QianxiHandler;
    window.JiuyuanHandler = JiuyuanHandler;
    window.CardLostHandler = CardLostHandler;
}
