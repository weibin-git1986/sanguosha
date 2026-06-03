// 摸牌阶段技能和卡牌转换技能处理器

class YingziHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.drawBonus = 2;
    }

    async doExecute(context = {}) {
        const { phase } = context;

        if (phase === 'draw') {
            return {
                triggered: true,
                drawBonus: 1
            };
        }

        return { triggered: false, reason: 'notDrawPhase' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'yingzi') return YingziHandler;
        return null;
    }
}

class WushengHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async canUseSkill(context = {}) {
        const redCards = this.player.hand.filter(c => c.isRed);
        return redCards.length > 0;
    }

    async doExecute(context = {}) {
        const { target, card } = context;

        const redCards = this.player.hand.filter(c => c.isRed && c.key !== 'shan');

        if (redCards.length === 0) {
            return { triggered: false, reason: 'noRedCards' };
        }

        let selectedCard = card;
        if (!selectedCard) {
            selectedCard = redCards[Math.floor(Math.random() * redCards.length)];
        }

        selectedCard.key = 'sha';
        selectedCard.name = '杀';

        if (this.game.ui) {
            this.game.ui.showSkillAnimation(this.player, 'wusheng');
        }

        return {
            triggered: true,
            card: selectedCard,
            asCard: 'sha'
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'wusheng') return WushengHandler;
        return null;
    }
}

class LongdanHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { card } = context;

        if (card && card.key === 'sha') {
            return {
                triggered: true,
                canRespondWith: ['shan'],
                rangeBonus: 1
            };
        }

        if (card && card.key === 'shan') {
            return {
                triggered: true,
                canRespondWith: ['sha'],
                rangeBonus: 0
            };
        }

        return { triggered: false, reason: 'notShaOrShan' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'longdan') return LongdanHandler;
        return null;
    }
}

class JianxiongHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { damagedCard } = context;

        if (damagedCard && damagedCard.isBlack) {
            this.player.gainCards(damagedCard);

            if (this.game.ui) {
                this.game.ui.showSkillAnimation(this.player, 'jianxiong');
            }

            return {
                triggered: true,
                card: damagedCard,
                obtained: true
            };
        }

        return { triggered: false, reason: 'noBlackCard' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'jianxiong') return JianxiongHandler;
        return null;
    }
}

class GuicaiHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { judgeCard, judgeTarget, judgeReason } = context;

        if (judgeCard) {
            let desiredSuit;

            if (this.player.isAI && this.player.advancedAI && judgeTarget) {
                const isAlly = this.player.advancedAI.isAlly(this.game, judgeTarget);
                desiredSuit = this.aiDetermineDesiredSuit(isAlly, judgeReason, judgeCard);
            } else {
                desiredSuit = ['spade', 'heart', 'club', 'diamond'][Math.floor(Math.random() * 4)];
            }

            if (this.game.ui) {
                this.game.ui.showSkillAnimation(this.player, 'guicai');
            }

            return {
                triggered: true,
                desiredSuit: desiredSuit,
                actualCard: judgeCard
            };
        }

        return { triggered: false, reason: 'noJudgeCard' };
    }

    aiDetermineDesiredSuit(isAlly, judgeReason, currentCard) {
        if (judgeReason === 'lebusishu') {
            return isAlly ? 'heart' : 'spade';
        }
        if (judgeReason === 'bingliang') {
            return isAlly ? 'club' : 'heart';
        }
        if (judgeReason === 'shandian') {
            return isAlly ? 'heart' : 'spade';
        }
        if (judgeReason === 'ganglie') {
            return isAlly ? 'heart' : 'spade';
        }
        return ['spade', 'heart', 'club', 'diamond'][Math.floor(Math.random() * 4)];
    }

    static getHandlerClass(skillId) {
        if (skillId === 'guicai') return GuicaiHandler;
        return null;
    }
}

class TianduHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { judgeCard } = context;

        if (judgeCard) {
            this.player.gainCards(judgeCard);

            if (this.game.ui) {
                this.game.ui.showSkillAnimation(this.player, 'tiandu');
            }

            return {
                triggered: true,
                card: judgeCard,
                obtained: true
            };
        }

        return { triggered: false, reason: 'noJudgeCard' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'tiandu') return TianduHandler;
        return null;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        YingziHandler,
        TuxiHandler,
        WushengHandler,
        LongdanHandler,
        JianxiongHandler,
        GuicaiHandler,
        TianduHandler
    };
}

if (typeof window !== 'undefined') {
    window.YingziHandler = YingziHandler;
    window.WushengHandler = WushengHandler;
    window.LongdanHandler = LongdanHandler;
    window.JianxiongHandler = JianxiongHandler;
    window.GuicaiHandler = GuicaiHandler;
    window.TianduHandler = TianduHandler;
}
