// 锁定技处理器 - 迁移自Player.js和Game.js

class PaoxiaoHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        return {
            triggered: true,
            unlimitedSha: true
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'paoxiao') return PaoxiaoHandler;
        return null;
    }
}

class KongchengHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { card, target } = context;

        if (card && (card.key === 'sha' || card.key === 'juedou') && target === this.player) {
            return {
                triggered: true,
                canBeTarget: false,
                reason: 'kongcheng'
            };
        }

        return { triggered: false, reason: 'conditionNotMet' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'kongcheng') return KongchengHandler;
        return null;
    }
}

class WushuangHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { card } = context;

        if (card && (card.key === 'sha' || card.key === 'juedou')) {
            return {
                triggered: true,
                targetCount: 2,
                extraDodge: true
            };
        }

        return { triggered: false, reason: 'notShaOrJuedou' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'wushuang') return WushuangHandler;
        return null;
    }
}

class MashuHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        return {
            triggered: true,
            bonus: -1
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'mashu') return MashuHandler;
        return null;
    }
}

class TiejiHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        return {
            triggered: true,
            cannotBeDodged: true
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'tieji') return TiejiHandler;
        return null;
    }
}

class LuoyiHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.hasTriggeredThisTurn = false;
    }

    async doExecute(context = {}) {
        if (this.state.hasTriggeredThisTurn) {
            return { triggered: false, reason: 'alreadyTriggered' };
        }

        const { damage, card } = context;

        if (damage && damage > 0) {
            this.state.hasTriggeredThisTurn = true;

            return {
                triggered: true,
                damageBonus: 1
            };
        }

        return { triggered: false, reason: 'noDamage' };
    }

    reset() {
        this.state.hasTriggeredThisTurn = false;
    }

    static getHandlerClass(skillId) {
        if (skillId === 'luoyi') return LuoyiHandler;
        return null;
    }
}

class TianshuHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.judgeCount = 0;
    }

    async doExecute(context = {}) {
        const { card } = context;

        if (card && card.key === 'tianshu') {
            return {
                triggered: true,
                judgeAgain: true,
                judgeCount: this.state.judgeCount + 1
            };
        }

        return { triggered: false, reason: 'notTianshu' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'tianshu') return TianshuHandler;
        return null;
    }
}

class BuquHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.removedCards = [];
    }

    async doExecute(context = {}) {
        const { damage, card } = context;

        if (damage && damage > 0) {
            const sameRankCards = [];

            if (card) {
                for (const c of this.player.hand) {
                    if (c.rank === card.rank) {
                        sameRankCards.push(c);
                    }
                }
            }

            if (sameRankCards.length > 0) {
                for (const c of sameRankCards) {
                    await this.player.loseHand([c], this.game);
                    this.state.removedCards.push(c);
                }

                this.player.maxHp += 1;
                this.player.hp += 1;

                return {
                    triggered: true,
                    removed: sameRankCards,
                    hpBonus: 1
                };
            }
        }

        return { triggered: false, reason: 'conditionNotMet' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'buqu') return BuquHandler;
        return null;
    }
}

class NiepanHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.used = false;
    }

    async doExecute(context = {}) {
        if (this.player.hp <= 0 && !this.state.used) {
            this.state.used = true;

            const recoverAmount = Math.min(3 - this.player.hp, 3);
            this.player.hp = Math.min(this.player.hp + recoverAmount, 3);

            if (this.player.maxHp < 3) {
                this.player.maxHp = 3;
            }

            const discardCount = Math.max(0, this.player.hand.length - 2);
            for (let i = 0; i < discardCount; i++) {
                const card = this.player.hand.shift();
                if (card) {
                    this.game.discardPile.push(card);
                }
            }

            return {
                triggered: true,
                recovered: recoverAmount,
                discarded: discardCount
            };
        }

        return { triggered: false, reason: 'conditionNotMet' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'niepan') return NiepanHandler;
        return null;
    }
}

class WeimuHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { card, target } = context;

        if (card && card.type === 'trick' && card.isDelay === false) {
            if (target === this.player) {
                return {
                    triggered: true,
                    negated: true,
                    damagePrevented: true
                };
            }
        }

        return { triggered: false, reason: 'conditionNotMet' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'weimu') return WeimuHandler;
        return null;
    }
}

class WanshaHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { dyingPlayer } = context;

        if (dyingPlayer === this.player) {
            return {
                triggered: true,
                cannotDie: true,
                reason: 'wansha'
            };
        }

        return { triggered: false, reason: 'notDyingPlayer' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'wansha') return WanshaHandler;
        return null;
    }
}

class LijianHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { card } = context;

        if (card && card.key === 'juedou') {
            return {
                triggered: true,
                cannotBeResponded: true
            };
        }

        return { triggered: false, reason: 'notJuedou' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'lijian') return LijianHandler;
        return null;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        PaoxiaoHandler,
        KongchengHandler,
        WushuangHandler,
        MashuHandler,
        TiejiHandler,
        LuoyiHandler,
        TianshuHandler,
        BuquHandler,
        NiepanHandler,
        WeimuHandler,
        WanshaHandler,
        LijianHandler
    };
}

if (typeof window !== 'undefined') {
    window.PaoxiaoHandler = PaoxiaoHandler;
    window.KongchengHandler = KongchengHandler;
    window.WushuangHandler = WushuangHandler;
    window.MashuHandler = MashuHandler;
    window.TiejiHandler = TiejiHandler;
    window.LuoyiHandler = LuoyiHandler;
    window.TianshuHandler = TianshuHandler;
    window.BuquHandler = BuquHandler;
    window.NiepanHandler = NiepanHandler;
    window.WeimuHandler = WeimuHandler;
    window.WanshaHandler = WanshaHandler;
    window.LijianHandler = LijianHandler;
}
