// 主公技和特殊技能处理器

class JijiangHandler extends LordSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.shuHeroUsed = false;
    }

    async canUseSkill(context = {}) {
        if (!this.player.isLord) return false;
        return !this.state.shuHeroUsed;
    }

    async doExecute(context = {}) {
        const { target } = context;

        if (!target || target.isDead) {
            return { triggered: false, reason: 'noTarget' };
        }

        const hasSha = (this.player.hand || []).some(c => c.key === 'sha');

        if (!hasSha) {
            return { triggered: false, reason: 'noSha' };
        }

        this.state.shuHeroUsed = true;

        if (this.game.ui) {
            this.game.ui.showSkillAnimation(this.player, 'jijiang');
        }

        return {
            triggered: true,
            target: target,
            usedSha: true
        };
    }

    reset() {
        this.state.shuHeroUsed = false;
    }

    static getHandlerClass(skillId) {
        if (skillId === 'jijiang') return JijiangHandler;
        return null;
    }
}

class HujiaHandler extends LordSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.weiHeroUsed = false;
    }

    async canUseSkill(context = {}) {
        if (!this.player.isLord) return false;
        return !this.state.weiHeroUsed;
    }

    async doExecute(context = {}) {
        const { target } = context;

        if (!target || target.isDead) {
            return { triggered: false, reason: 'noTarget' };
        }

        const hasShan = (this.player.hand || []).some(c => c.key === 'shan');

        if (!hasShan) {
            return { triggered: false, reason: 'noShan' };
        }

        this.state.weiHeroUsed = true;

        if (this.game.ui) {
            this.game.ui.showSkillAnimation(this.player, 'hujia');
        }

        return {
            triggered: true,
            target: target,
            usedShan: true
        };
    }

    reset() {
        this.state.weiHeroUsed = false;
    }

    static getHandlerClass(skillId) {
        if (skillId === 'hujia') return HujiaHandler;
        return null;
    }
}

class DuanchangHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { damage } = context;

        if (damage && damage > 0) {
            return {
                triggered: true,
                maxHpReduced: 1
            };
        }

        return { triggered: false, reason: 'noDamage' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'duanchang') return DuanchangHandler;
        return null;
    }
}

class FangzhuHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async canUseSkill(context = {}) {
        return (this.player.hand || []).length > 0;
    }

    async doExecute(context = {}) {
        const { target } = context;

        let fangzhuTarget = target;

        if (!fangzhuTarget && this.player.isAI && this.player.advancedAI) {
            const enemies = this.game.players.filter(p =>
                !p.isDead && p !== this.player && !this.player.advancedAI.isAlly(this.game, p)
            );
            if (enemies.length > 0) {
                enemies.sort((a, b) => a.hp - b.hp);
                fangzhuTarget = enemies[0];
            } else {
                const allies = this.game.players.filter(p =>
                    !p.isDead && p !== this.player && this.player.advancedAI.isAlly(this.game, p)
                );
                if (allies.length > 0) {
                    allies.sort((a, b) => b.hp - a.hp);
                    fangzhuTarget = allies[0];
                }
            }
        }

        if (!fangzhuTarget || fangzhuTarget.isDead) {
            return { triggered: false, reason: 'noTarget' };
        }

        const targetHand = fangzhuTarget.hand || [];
        const discardCount = Math.min(targetHand.length, 1);
        const discardedCards = [];

        for (let i = 0; i < discardCount; i++) {
            const card = targetHand.pop();
            if (card) {
                discardedCards.push(card);
                this.game.deck.discardPile.push(card);
            }
        }

        const drawCount = 1;
        const drawnCards = [];

        for (let i = 0; i < drawCount; i++) {
            const card = this.game.deck.pop();
            if (card) {
                drawnCards.push(card);
                this.player.gainCards(card);
            }
        }

        if (this.game.ui) {
            this.game.ui.showSkillAnimation(this.player, 'fangzhu');
        }

        return {
            triggered: true,
            discarded: discardedCards,
            drawn: drawnCards,
            target: fangzhuTarget
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'fangzhu') return FangzhuHandler;
        return null;
    }
}

class SongweiHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.used = false;
    }

    async canUseSkill(context = {}) {
        return !this.state.used;
    }

    async doExecute(context = {}) {
        this.state.used = true;

        const otherPlayers = this.game.players.filter(p =>
            !p.isDead && p !== this.player
        );

        for (const player of otherPlayers) {
            const card = (player.hand || []).pop();
            if (card) {
                this.game.deck.discardPile.push(card);
            }
        }

        if (this.game.ui) {
            this.game.ui.showSkillAnimation(this.player, 'songwei');
        }

        return {
            triggered: true,
            affectedPlayers: otherPlayers.length
        };
    }

    reset() {
        this.state.used = false;
    }

    static getHandlerClass(skillId) {
        if (skillId === 'songwei') return SongweiHandler;
        return null;
    }
}

class LuoyingHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { card, game, reason } = context;

        if (!card || card.suit !== SUITS.CLUB) {
            return { triggered: false, reason: 'notClubCard' };
        }

        if (reason === 'use' || reason === 'play') {
            return { triggered: false, reason: 'notDiscard' };
        }

        const sourcePlayer = context.source && context.source.player ? context.source.player : null;
        if (sourcePlayer && this.player === sourcePlayer) {
            return { triggered: false, reason: 'selfCard' };
        }

        const delayCardKeys = ['lebusishu', 'bingliang', 'shandian'];
        if (delayCardKeys.includes(card.key)) {
            return { triggered: false, reason: 'delayCard' };
        }

        if (game && game.ui) {
            game.ui.showSkillAnimation(this.player, 'luoying');
        }

        return {
            triggered: true,
            card: card,
            from: sourcePlayer
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'luoying') return LuoyingHandler;
        return null;
    }
}

class JiushiHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.isFirstDamage = true;
    }

    async doExecute(context = {}) {
        if (this.state.isFirstDamage) {
            this.state.isFirstDamage = false;
            return { triggered: true, prevented: true };
        }

        return { triggered: false, reason: 'notFirstDamage' };
    }

    reset() {
        this.state.isFirstDamage = true;
    }

    static getHandlerClass(skillId) {
        if (skillId === 'jiushi') return JiushiHandler;
        return null;
    }
}

class TianyiHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async canUseSkill(context = {}) {
        return (this.player.hand || []).length > 0;
    }

    async doExecute(context = {}) {
        const { target } = context;

        if (!target || target.isDead) {
            return { triggered: false, reason: 'noTarget' };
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

        if (this.game.ui) {
            this.game.ui.showSkillAnimation(this.player, 'tianyi');
        }

        return {
            triggered: true,
            cards: drawnCards,
            count: drawnCards.length,
            target: target
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'tianyi') return TianyiHandler;
        return null;
    }
}

class XiaojiHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.equipCount = 0;
    }

    async doExecute(context = {}) {
        const { card } = context;

        if (card && card.type === 'equip') {
            this.state.equipCount++;

            const drawCount = 2;
            const drawnCards = [];

            for (let i = 0; i < drawCount; i++) {
                const card = this.game.deck.pop();
                if (card) {
                    drawnCards.push(card);
                    this.player.gainCards(card);
                }
            }

            if (drawnCards.length > 0 && this.game.ui) {
                this.game.ui.showSkillAnimation(this.player, 'xiaoji');
            }

            return {
                triggered: true,
                cards: drawnCards,
                count: drawnCards.length
            };
        }

        return { triggered: false, reason: 'notEquipCard' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'xiaoji') return XiaojiHandler;
        return null;
    }
}

class JingceHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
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
        if (skillId === 'jingce') return JingceHandler;
        return null;
    }
}

class DingpinHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { card } = context;

        if (card && card.key === 'dun') {
            return {
                triggered: true,
                canRespond: true
            };
        }

        return { triggered: false, reason: 'notDunCard' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'dingpin') return DingpinHandler;
        return null;
    }
}

class FaenHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { damage, target } = context;

        if (damage && damage > 0 && target && target.faction === 'qun') {
            return {
                triggered: true,
                damageBonus: 1
            };
        }

        return { triggered: false, reason: 'conditionNotMet' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'faen') return FaenHandler;
        return null;
    }
}

class LianhuanHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { card } = context;

        if (card && card.key === 'shan') {
            return {
                triggered: true,
                extraShan: true
            };
        }

        return { triggered: false, reason: 'notShan' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'lianhuan') return LianhuanHandler;
        return null;
    }
}

class MengjinHandler extends LockedSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        return {
            triggered: true,
            cannotBeTargeted: true
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'mengjin') return MengjinHandler;
        return null;
    }
}

class JueceHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.used = false;
    }

    async canUseSkill(context = {}) {
        if (this.state.used) return false;
        const validTargets = this._getValidTargets();
        return validTargets.length > 0;
    }

    async doExecute(context = {}) {
        this.state.used = true;

        const validTargets = this._getValidTargets();

        if (validTargets.length === 0) {
            return { triggered: false, reason: 'noValidTargets' };
        }

        let target = validTargets[0];
        if (validTargets.length > 1 && this.game.askForTargetSelect) {
            const selected = await this.game.askForTargetSelect(validTargets, '请选择一名本回合失去过牌的角色造成1点伤害');
            if (selected) target = selected;
        }

        this.game.log(`${this.player.name} 发动【绝策】，对${target.name}造成1点伤害`, 'skill');
        if (this.game.ui) {
            this.game.ui.showSkillAnimation(this.player, 'juece');
        }

        await target.takeDamage(1, this.player, null, 'normal');
        this.game.updateUI();

        return {
            triggered: true,
            affectedPlayers: [target]
        };
    }

    _getValidTargets() {
        const liruTargets = this.player.liruTargetsThisTurn || [];
        return this.game.players.filter(p =>
            !p.isDead && p !== this.player && liruTargets.includes(p.id)
        );
    }

    static getHandlerClass(skillId) {
        if (skillId === 'juece') return JueceHandler;
        return null;
    }
}

class MiejiHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.used = false;
    }

    async canUseSkill(context = {}) {
        return !this.state.used;
    }

    async doExecute(context = {}) {
        this.state.used = true;

        const otherPlayers = this.game.players.filter(p =>
            !p.isDead && p !== this.player
        );

        for (const target of otherPlayers) {
            const targetHand = target.hand || [];
            if (targetHand.length > 0) {
                const card = targetHand.pop();
                if (card) {
                    this.game.deck.discardPile.push(card);
                }
            }
        }

        if (this.game.ui) {
            this.game.ui.showSkillAnimation(this.player, 'mieji');
        }

        return {
            triggered: true,
            affectedPlayers: otherPlayers.length
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'mieji') return MiejiHandler;
        return null;
    }
}

class FenchengHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.used = false;
    }

    async canUseSkill(context = {}) {
        return !this.state.used;
    }

    async doExecute(context = {}) {
        this.state.used = true;

        const otherPlayers = this.game.players.filter(p =>
            !p.isDead && p !== this.player
        );

        for (const target of otherPlayers) {
            this.game.dealDamage(target, 1, this.player, null);
        }

        this.player.hp = 1;

        if (this.game.ui) {
            this.game.ui.showSkillAnimation(this.player, 'fencheng');
        }

        return {
            triggered: true,
            affectedPlayers: otherPlayers.length,
            selfDamage: true
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'fencheng') return FenchengHandler;
        return null;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        JijiangHandler,
        HujiaHandler,
        DuanchangHandler,
        FangzhuHandler,
        SongweiHandler,
        LuoyingHandler,
        JiushiHandler,
        TianyiHandler,
        XiaojiHandler,
        JingceHandler,
        DingpinHandler,
        FaenHandler,
        LianhuanHandler,
        MengjinHandler,
        JueceHandler,
        MiejiHandler,
        FenchengHandler
    };
}

if (typeof window !== 'undefined') {
    window.JijiangHandler = JijiangHandler;
    window.HujiaHandler = HujiaHandler;
    window.DuanchangHandler = DuanchangHandler;
    window.FangzhuHandler = FangzhuHandler;
    window.SongweiHandler = SongweiHandler;
    window.LuoyingHandler = LuoyingHandler;
    window.JiushiHandler = JiushiHandler;
    window.TianyiHandler = TianyiHandler;
    window.XiaojiHandler = XiaojiHandler;
    window.JingceHandler = JingceHandler;
    window.DingpinHandler = DingpinHandler;
    window.FaenHandler = FaenHandler;
    window.LianhuanHandler = LianhuanHandler;
    window.MengjinHandler = MengjinHandler;
    window.JueceHandler = JueceHandler;
    window.MiejiHandler = MiejiHandler;
    window.FenchengHandler = FenchengHandler;
}
