// 主动技能处理器 - 迁移自Player.js和Game.js

class RendeHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.cardsGiven = 0;
        this.state.targets = [];
    }

    async canUseSkill(context = {}) {
        return this.player.hand.length > 0;
    }

    async doExecute(context = {}) {
        const { target, cards } = context;

        if (!target || target.isDead) {
            return { triggered: false, reason: 'noTarget' };
        }

        const cardsToGive = cards || this.player.hand.slice();

        if (cardsToGive.length === 0) {
            return { triggered: false, reason: 'noCards' };
        }

        // 技能动画先行：确认发动后先播动画，再结算送牌/回复
        if (this.game.showSkillEffect) {
            await this.game.showSkillEffect(this.player, '仁德', { targets: [target] });
        }

        for (const card of cardsToGive) {
            await this.player.giveCardFromHand(card, this.game, target, { reason: 'rende' });
        }

        this.state.cardsGiven += cardsToGive.length;
        this.state.targets.push(target.id);

        if (this.state.cardsGiven >= 2 && this.player.hp < this.player.maxHp) {
            const healAmount = Math.min(1, this.player.maxHp - this.player.hp);
            if (healAmount > 0) {
                this.player.hp += healAmount;
            }
        }

        return {
            triggered: true,
            cards: cardsToGive,
            count: cardsToGive.length,
            target: target
        };
    }

    reset() {
        this.state.cardsGiven = 0;
        this.state.targets = [];
    }

    static getHandlerClass(skillId) {
        if (skillId === 'rende') return RendeHandler;
        return null;
    }
}

// DELETED: ZhihengHandler 死代码已删除（2026-06-17 P38）
//   - 主流程走 Game.activateZhiheng → Game.executeZhiheng（联机走服务端 ZhihengSkill.onActivateSkill）
//   - SkillRegistry.getHandlerClass / createSkillHandler 整个 js 目录零调用
//   - SkillHandlerMigration.test.js 无 ZhihengHandler 测试
//   - 联机模式 Bug 改在 NetworkGameMixin.onResponseRequired 加 zhiheng_selectCards 分支

class FanjianHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async canUseSkill(context = {}) {
        return this.player.hand.length > 0;
    }

    async doExecute(context = {}) {
        const { target } = context;

        if (!target || target.isDead) {
            return { triggered: false, reason: 'noTarget' };
        }

        const suit = await this.game.ui.requestPlayerChooseSuit(this.player);

        if (!suit) {
            return { triggered: false, reason: 'cancelled' };
        }

        const sameSuitCards = this.player.hand.filter(c => c.suit.name === suit);

        // 技能动画先行：确认发动后先播动画，再结算送牌
        if (this.game.showSkillEffect) {
            await this.game.showSkillEffect(this.player, '反间', { targets: [target] });
        }

        for (const card of sameSuitCards) {
            await this.player.giveCardFromHand(card, this.game, target, { reason: 'fanjian' });
        }

        return {
            triggered: true,
            cards: sameSuitCards,
            count: sameSuitCards.length,
            target: target,
            suit: suit
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'fanjian') return FanjianHandler;
        return null;
    }
}

class TuxiHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async canUseSkill(context = {}) {
        const enemyPlayers = this.game.players.filter(p =>
            !p.isDead && p !== this.player && !this.isAlly(p)
        );
        return enemyPlayers.length >= 2;
    }

    async doExecute(context = {}) {
        const { targets } = context;

        if (!targets || targets.length < 2) {
            const enemyPlayers = this.game.players.filter(p =>
                !p.isDead && p !== this.player && !this.isAlly(p)
            );

            if (enemyPlayers.length < 2) {
                return { triggered: false, reason: 'notEnoughTargets' };
            }

            targets = enemyPlayers.slice(0, 2);
        }

        const drawnCards = [];
        const drawCount = 2;

        // 技能动画先行：确认发动后先播动画，再结算取牌
        if (this.game.showSkillEffect) {
            await this.game.showSkillEffect(this.player, '突袭', { targets: targets });
        }

        for (const target of targets) {
            const targetHand = target.hand || [];
            if (targetHand.length > 0 && drawnCards.length < drawCount) {
                const randomIndex = Math.floor(Math.random() * targetHand.length);
                const takenCard = targetHand[randomIndex];
                await target.takeCardFromHand(takenCard, this.game, this.player, { reason: 'tuxi' });
                drawnCards.push(takenCard);
            }
        }

        return {
            triggered: true,
            cards: drawnCards,
            count: drawnCards.length,
            targets: targets
        };
    }

    isAlly(player) {
        if (this.game.gameMode === 'identity') {
            const myRole = this.player.role;
            const otherRole = player.role;
            if (myRole === 'lord' || myRole === 'loyalist') {
                return otherRole === 'lord' || otherRole === 'loyalist';
            }
            if (myRole === 'rebel') return otherRole === 'rebel';
        }
        return false;
    }

    static getHandlerClass(skillId) {
        if (skillId === 'tuxi') return TuxiHandler;
        return null;
    }
}

class JieyinHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async canUseSkill(context = {}) {
        return this.player.hand.length >= 2;
    }

    async doExecute(context = {}) {
        const { target } = context;

        if (!target || target.isDead) {
            return { triggered: false, reason: 'noTarget' };
        }

        const cardsToUse = this.player.hand.slice(0, 2);

        if (cardsToUse.length < 2) {
            return { triggered: false, reason: 'notEnoughCards' };
        }

        // 技能动画先行：确认发动后先播动画，再结算弃牌/回复
        if (this.game.showSkillEffect) {
            await this.game.showSkillEffect(this.player, '结姻', { targets: [target] });
        }

        for (const card of cardsToUse) {
            await this.player.discardCardFromHand(card, this.game, { reason: 'jieyin' });
        }

        const healAmount = Math.min(2, this.player.maxHp - this.player.hp, target.maxHp - target.hp);
        if (healAmount > 0) {
            this.player.hp += healAmount;
            target.hp += healAmount;
        }

        return {
            triggered: true,
            cards: cardsToUse,
            healed: healAmount,
            target: target
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'jieyin') return JieyinHandler;
        return null;
    }
}

class XunleiHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async canUseSkill(context = {}) {
        return this.player.hand.length > 0;
    }

    async doExecute(context = {}) {
        const { target } = context;

        if (!target || target.isDead) {
            return { triggered: false, reason: 'noTarget' };
        }

        const cardsToDiscard = this.player.hand.slice(0, 1);

        // 技能动画先行：确认发动后先播动画，再结算弃牌/摸牌
        if (this.game.showSkillEffect) {
            await this.game.showSkillEffect(this.player, '迅雷');
        }

        for (const card of cardsToDiscard) {
            await this.player.discardCardFromHand(card, this.game, { reason: 'xunlei' });
        }

        const drawCount = 2;
        const drawnCards = [];
        for (let i = 0; i < drawCount; i++) {
            const card = this.game.deck.pop();
            if (card) {
                drawnCards.push(card);
                this.player.gainCards(card);
            }
        }

        return {
            triggered: true,
            discarded: cardsToDiscard,
            drawn: drawnCards,
            target: target
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'xunlei') return XunleiHandler;
        return null;
    }
}

class FujiHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async canUseSkill(context = {}) {
        return true;
    }

    async doExecute(context = {}) {
        const drawCount = 2;
        const drawnCards = [];

        // 技能动画先行：确认发动后先播动画，再结算摸牌
        if (this.game.showSkillEffect) {
            await this.game.showSkillEffect(this.player, '父魂');
        }

        for (let i = 0; i < drawCount; i++) {
            const card = this.game.deck.pop();
            if (card) {
                drawnCards.push(card);
                this.player.gainCards(card);
            }
        }

        const target = this.game.getNextAlivePlayer(this.player);

        return {
            triggered: true,
            cards: drawnCards,
            count: drawnCards.length,
            target: target
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'fuji') return FujiHandler;
        return null;
    }
}

class LuanwuHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.usedThisPhase = false;
    }

    async canUseSkill(context = {}) {
        return !this.state.usedThisPhase;
    }

    async doExecute(context = {}) {
        this.state.usedThisPhase = true;

        const otherPlayers = this.game.players.filter(p =>
            !p.isDead && p !== this.player
        );

        // 技能动画先行：确认发动后先播动画，再逐个玩家结算弃牌/伤害
        if (this.game.showSkillEffect) {
            await this.game.showSkillEffect(this.player, '乱武');
        }

        for (const target of otherPlayers) {
            const targetHand = target.hand || [];
            if (targetHand.length > 0) {
                const randomIndex = Math.floor(Math.random() * targetHand.length);
                const discardedCard = targetHand.splice(randomIndex, 1)[0];
                this.game.discardPile.push(discardedCard);
            }

            this.game.dealDamage(target, 1, this.player, null);
        }

        return {
            triggered: true,
            affectedPlayers: otherPlayers.length
        };
    }

    reset() {
        this.state.usedThisPhase = false;
    }

    static getHandlerClass(skillId) {
        if (skillId === 'luanwu') return LuanwuHandler;
        return null;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        RendeHandler,
        FanjianHandler,
        TuxiHandler,
        JieyinHandler,
        XunleiHandler,
        FujiHandler,
        LuanwuHandler
    };
}

if (typeof window !== 'undefined') {
    window.RendeHandler = RendeHandler;
    window.FanjianHandler = FanjianHandler;
    window.TuxiHandler = TuxiHandler;
    window.JieyinHandler = JieyinHandler;
    window.XunleiHandler = XunleiHandler;
    window.FujiHandler = FujiHandler;
    window.LuanwuHandler = LuanwuHandler;
}
