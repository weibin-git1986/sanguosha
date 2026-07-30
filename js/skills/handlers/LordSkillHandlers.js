// 主公技和特殊技能处理器

class JijiangHandler extends LordSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.shuHeroUsed = false;
    }

    async canUseSkill(context = {}) {
        // 身份场仅主公可用，2v2场所有人可用
        if (this.game?.gameMode === 'identity' && this.player.role !== 'lord') return false;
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
            this.game.showSkillEffect(this.player, '激将');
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
        // 身份场仅主公可用，2v2场所有人可用
        if (this.game?.gameMode === 'identity' && this.player.role !== 'lord') return false;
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
            this.game.showSkillEffect(this.player, '护驾');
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

    // 放逐触发条件：你已损失体力值（>0），不需要手牌
    async canUseSkill(context = {}) {
        return (this.player.maxHp - this.player.hp) > 0;
    }

    async doExecute(context = {}) {
        const { target } = context;

        // 计算已损失体力值
        const lostHp = this.player.maxHp - this.player.hp;
        if (lostHp <= 0) {
            return { triggered: false, reason: 'noLostHp' };
        }

        // 获取所有合法目标（所有其他未死亡角色）
        const validTargets = (this.game.players || []).filter(p =>
            p !== this.player && !p.isDead
        );

        if (validTargets.length === 0) {
            return { triggered: false, reason: 'noTarget' };
        }

        let fangzhuTarget = target;

        // AI 自动选择目标：优先敌方，没有敌方则选已损体力最多的友方
        if (!fangzhuTarget && this.player.isAI && this.player.advancedAI) {
            const enemies = validTargets.filter(p =>
                !this.player.advancedAI.isAlly(this.game, p)
            );
            if (enemies.length > 0) {
                enemies.sort((a, b) => a.hp - b.hp);
                fangzhuTarget = enemies[0];
            } else {
                const allies = validTargets.filter(p =>
                    this.player.advancedAI.isAlly(this.game, p)
                );
                if (allies.length > 0) {
                    // 优先选择已损失体力最多的友方
                    const injuredAllies = allies.filter(p => (p.maxHp - p.hp) > 0);
                    if (injuredAllies.length > 0) {
                        injuredAllies.sort((a, b) => (b.maxHp - b.hp) - (a.maxHp - a.hp));
                        fangzhuTarget = injuredAllies[0];
                    } else {
                        fangzhuTarget = allies[0];
                    }
                }
            }
        }

        // 简单 AI 兜底：随机选择
        if (!fangzhuTarget && this.player.isAI) {
            fangzhuTarget = validTargets[Math.floor(Math.random() * validTargets.length)];
        }

        if (!fangzhuTarget || fangzhuTarget.isDead) {
            return { triggered: false, reason: 'noTarget' };
        }

        // 执行：目标翻面（await 触发的法恩等技能），目标摸lostHp张牌
        await fangzhuTarget.flip();

        const drawnCards = [];
        if (typeof this.game.deck !== 'undefined' && typeof this.game.deck.draw === 'function') {
            const cards = this.game.deck.draw(lostHp) || [];
            cards.forEach(c => {
                if (c) drawnCards.push(c);
            });
            // 使用 player.gainCards 维护手牌与动画
            if (drawnCards.length > 0 && typeof fangzhuTarget.gainCards === 'function') {
                fangzhuTarget.gainCards(...drawnCards);
            }
        }

        if (this.game.ui) {
            this.game.showSkillEffect(this.player, '放逐');
        }

        return {
            triggered: true,
            target: fangzhuTarget,
            lostHp,
            flipped: fangzhuTarget.flipped,
            drawn: drawnCards
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'fangzhu') return FangzhuHandler;
        return null;
    }
}

class SongweiHandler extends LordSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    // 颂威触发条件：
    // 1. 当前玩家是主公（LordSkillHandler.canUse 已校验）
    // 2. 判定角色不是自己
    // 3. 判定角色是魏势力
    // 4. 判定牌为黑色（♠或♣）
    async canUseSkill(context = {}) {
        const judgeCard = context && context.judgeCard;
        const judgePlayer = context && context.judgePlayer;

        if (!judgeCard || !judgePlayer) return false;
        if (judgePlayer === this.player) return false;
        if (judgePlayer.faction !== 'wei') return false;
        if (judgeCard.suit !== SUITS.SPADE && judgeCard.suit !== SUITS.CLUB) return false;
        return true;
    }

    async doExecute(context = {}) {
        const judgePlayer = context && context.judgePlayer;
        const judgeCard = context && context.judgeCard;

        // AI 默认发动；人类玩家弹确认框（"可以"语义）
        let useSongwei = true;
        if (!this.player.isAI) {
            const targetName = judgePlayer ? judgePlayer.name : '其他魏势力角色';
            useSongwei = await this.game.askForYesNo(
                '颂威',
                `${targetName}的判定牌为黑色，是否发动主公技【颂威】摸一张牌？`
            );
        }

        if (!useSongwei) {
            return { triggered: false, reason: 'cancelled' };
        }

        if (this.game.ui) {
            this.game.showSkillEffect(this.player, '颂威');
        }

        const oldHandCount = (this.player.hand || []).length;
        this.player.draw(this.game.deck, 1, this.game);
        this.game.log(
            `${this.player.name} 发动主公技【颂威】，摸一张牌${Utils.formatStateChange(this.player, { handBefore: oldHandCount })}`,
            'skill'
        );
        this.game.updateUI();

        return {
            triggered: true,
            judgePlayer,
            judgeCard,
            drawn: 1
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'songwei') return SongweiHandler;
        return null;
    }
}

class LuoyingHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { card, game, reason } = context;

        // **P1 bug 修复**：[v2:228](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L228)
        //   旧实现 `card.suit !== SUITS.CLUB` 不处理 `suit` 是对象 `{name:'club'}` 情况
        //   修复：suit 兼容字符串 'club' 和对象 {name:'club'} 两种格式
        //   与服务端 LuoyingSkill._normalizeSuit 对齐
        if (!card || this._normalizeSuit(card.suit) !== 'club') {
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
            game.showSkillEffect(this.player, '落英');
        }

        return {
            triggered: true,
            card: card,
            from: sourcePlayer
        };
    }

    /**
     * suit 字段兼容：可能是字符串 'club' 也可能是对象 {name:'club'}
     * 修复 v2 报告 P1 bug（[v2:228](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L228)）
     * 与服务端 LuoyingSkill._normalizeSuit 对齐
     */
    _normalizeSuit(suit) {
        if (!suit) return null;
        if (typeof suit === 'string') return suit;
        if (typeof suit === 'object' && suit.name) return suit.name;
        // SUITS.CLUB 形式（{name:'♣', color:'black', class:'club'}）的 class 字段
        if (typeof suit === 'object' && suit.class) return suit.class;
        return null;
    }

    static getHandlerClass(skillId) {
        if (skillId === 'luoying') return LuoyingHandler;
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
            this.game.showSkillEffect(this.player, '天义');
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

class XiaojiHandler extends ActiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        // 官方规则：当你失去装备区里的一张牌后，你可以摸两张牌
        // 与服务端 XiaojiSkill.onAfterEquipLost 对齐（[XiaojiSkill.js:53-94](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/XiaojiSkill.js#L53-L94)）
        // **v2:281 P0 bug 修复**：
        //   旧实现用 `card.type === 'equip'` 错判"装备区"（应判"装备区失去牌"，时点语义已隐含）
        //   新实现：装备区失去牌时直接触发（不再二次判断 card.type，时点语义已保证）
        // 注：本类被注册到 SkillRegistry（[SkillRegistry.js:242](file:///e:/WB/CODE/kimi_sanguosha/js/skills/SkillRegistry.js#L242)）
        //     但在 afterEquipLost 时点路径下，context 中可能没有 card 字段，仅有时点本身已能保证
        //     此处保留兼容性：context.lostCard 或 context.card 任一存在即可
        const lostCard = context.lostCard || context.card;
        if (!lostCard) {
            return { triggered: false, reason: 'noLostCard' };
        }

        if (this.player.isDead) {
            return { triggered: false, reason: 'playerDead' };
        }

        // 询问发动
        let useXiaoji = false;
        if (!this.player.isAI) {
            useXiaoji = await this.game.askForYesNo('枭姬', '你失去了装备区里的一张牌，是否摸两张牌？');
        } else {
            // AI: 失去装备 → 摸 2 张牌是白拿，无脑发动
            useXiaoji = true;
        }

        if (useXiaoji) {
            const drawnCards = [];
            for (let i = 0; i < 2; i++) {
                const card = this.game.deck.pop();
                if (card) {
                    drawnCards.push(card);
                    this.player.gainCards(card);
                }
            }

            if (drawnCards.length > 0 && this.game.ui) {
                this.game.showSkillEffect(this.player, '枭姬');
            }

            return {
                triggered: true,
                cards: drawnCards,
                count: drawnCards.length
            };
        }

        return { triggered: false, reason: 'cancelled' };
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
            this.game.showSkillEffect(this.player, '绝策');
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
            this.game.showSkillEffect(this.player, '灭计');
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
            this.game.showSkillEffect(this.player, '焚城');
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
        TianyiHandler,
        XiaojiHandler,
        JingceHandler,
        DingpinHandler,
        FaenHandler,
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
    window.TianyiHandler = TianyiHandler;
    window.XiaojiHandler = XiaojiHandler;
    window.JingceHandler = JingceHandler;
    window.DingpinHandler = DingpinHandler;
    window.FaenHandler = FaenHandler;
    window.MengjinHandler = MengjinHandler;
    window.JueceHandler = JueceHandler;
    window.MiejiHandler = MiejiHandler;
    window.FenchengHandler = FenchengHandler;
}
