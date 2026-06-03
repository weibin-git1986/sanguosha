// 伤害相关技能处理器 - 迁移自Player.js和Game.js

class FankuiHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { damage, source, card } = context;

        if (!source || source.isDead) {
            return { triggered: false, reason: 'noSource' };
        }

        if (damage && damage > 0) {
            if (this.player.isAI && this.player.advancedAI) {
                const isAlly = this.player.advancedAI.isAlly(this.game, source);
                if (isAlly) {
                    return { triggered: false, reason: 'sourceIsAlly' };
                }
            }

            const allCards = [];
            const handCards = [...source.hand];
            handCards.forEach(c => allCards.push({ card: c, type: 'hand' }));
            Object.entries(source.equips || {}).forEach(([slot, equip]) => {
                if (equip) allCards.push({ card: equip, type: 'equip', slot });
            });

            if (allCards.length === 0) {
                return { triggered: false, reason: 'noCardTaken' };
            }

            let selectedEntry;
            if (this.player.isAI) {
                const equipEntries = allCards.filter(e => e.type === 'equip');
                selectedEntry = equipEntries.length > 0 ? equipEntries[0] : allCards[0];
            } else {
                const cardList = allCards.map(e => e.card);
                const handCardList = handCards;
                const result = await this.game.askForCardSelect(
                    '反馈',
                    `请选择要获得 ${source.name} 的哪张牌`,
                    cardList,
                    handCardList
                );
                if (result.confirmed && result.card) {
                    const idx = cardList.indexOf(result.card);
                    selectedEntry = idx >= 0 ? allCards[idx] : allCards[0];
                } else {
                    selectedEntry = allCards[Math.floor(Math.random() * allCards.length)];
                }
            }

            const takenCard = selectedEntry.card;
            if (selectedEntry.type === 'hand') {
                await source.takeCardFromHand(takenCard, this.game, this.player, { reason: 'fankui' });
            } else if (selectedEntry.type === 'equip' && source.equips) {
                await source.takeCardFromEquip(selectedEntry.slot, this.game, this.player, { reason: 'fankui' });
            }

            if (this.game.ui) {
                this.game.ui.showSkillAnimation(this.player, 'fankui');
            }

            return {
                triggered: true,
                card: takenCard,
                from: source,
                cardType: selectedEntry.type
            };
        }

        return { triggered: false, reason: 'noCardTaken' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'fankui') return FankuiHandler;
        return null;
    }
}

class GanglieHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.lastDamageSource = null;
    }

    async doExecute(context = {}) {
        const { damage, source } = context;

        if (!source || source.isDead) {
            return { triggered: false, reason: 'noSource' };
        }

        if (damage && damage > 0) {
            if (this.player.isAI && this.player.advancedAI) {
                const isAlly = this.player.advancedAI.isAlly(this.game, source);
                if (isAlly) {
                    return { triggered: false, reason: 'sourceIsAlly' };
                }
            }

            this.state.lastDamageSource = source;

            this.game.judgeQueue.push({
                player: source,
                reason: 'ganglie',
                callback: (result) => {
                    if (result.card && (result.card.key === 'spade' || result.card.suit === 'spade')) {
                        if (result.card.rank >= 2 && result.card.rank <= 9) {
                            this.game.dealDamage(source, 1, this.player, null);

                            return { triggered: true, damaged: true };
                        }
                    }
                    return { triggered: true, damaged: false };
                }
            });

            return { triggered: true, queued: true };
        }

        return { triggered: false, reason: 'noDamage' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'ganglie') return GanglieHandler;
        return null;
    }
}

class YijiHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.maxCards = 2;
    }

    async doExecute(context = {}) {
        const { amount, source } = context;

        if (amount && amount > 0) {
            const drawCount = Math.min(this.maxCards, this.game.deck.length);
            if (drawCount <= 0) {
                return { triggered: false, reason: 'noCards' };
            }

            const drawnCards = [];
            for (let i = 0; i < drawCount; i++) {
                const card = this.game.deck.pop();
                if (card) {
                    drawnCards.push(card);
                    this.player.gainCards(card);
                }
            }

            if (drawnCards.length > 0 && this.game.ui) {
                this.game.ui.showSkillAnimation(this.player, 'yiji');
            }

            let distributionTargets = [];
            if (this.player.isAI && this.player.advancedAI) {
                const allies = this.game.players.filter(p =>
                    !p.isDead && p !== this.player && this.player.advancedAI.isAlly(this.game, p)
                );
                allies.sort((a, b) => {
                    const aScore = a.hp * 10 - a.hand.length;
                    const bScore = b.hp * 10 - b.hand.length;
                    return aScore - bScore;
                });
                for (let i = 0; i < drawnCards.length; i++) {
                    const target = allies.length > 0 ? allies[i % allies.length] : this.player;
                    distributionTargets.push(target);
                }
            }

            return {
                triggered: true,
                canDistribute: true,
                cards: drawnCards,
                count: drawnCards.length,
                distributionTargets: distributionTargets
            };
        }

        return { triggered: false, reason: 'noDamage' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'yiji') return YijiHandler;
        return null;
    }
}

class LeijiHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { target, card } = context;

        let leijiTarget = target;

        if (!leijiTarget && this.player.isAI && this.player.advancedAI) {
            const enemies = this.game.players.filter(p =>
                !p.isDead && p !== this.player && !this.player.advancedAI.isAlly(this.game, p)
            );
            if (enemies.length > 0) {
                enemies.sort((a, b) => a.hp - b.hp);
                leijiTarget = enemies[0];
            }
        }

        if (!leijiTarget || leijiTarget.isDead) {
            return { triggered: false, reason: 'noTarget' };
        }

        const judgeResult = await this.game.judgeCard(leijiTarget, 'leiji');

        if (judgeResult.card && judgeResult.card.key === 'spade' &&
            judgeResult.card.rank >= 2 && judgeResult.card.rank <= 9) {

            this.game.dealDamage(leijiTarget, 2, this.player, card);

            if (this.game.ui) {
                this.game.ui.showSkillAnimation(this.player, 'leiji');
            }

            return {
                triggered: true,
                judged: true,
                damaged: true,
                judgeCard: judgeResult.card,
                target: leijiTarget
            };
        }

        return {
            triggered: true,
            judged: true,
            damaged: false,
            judgeCard: judgeResult.card,
            target: leijiTarget
        };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'leiji') return LeijiHandler;
        return null;
    }
}

class GuidaoHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
    }

    async doExecute(context = {}) {
        const { target, judgeCard, judgeReason } = context;

        if (!target || target.isDead) {
            return { triggered: false, reason: 'noTarget' };
        }

        const result = await this.game.judgeCard(target, 'guidao');

        if (result.card) {
            if (result.card.key === 'black') {
                if (this.player.isAI && this.player.advancedAI && judgeReason) {
                    const isAlly = this.player.advancedAI.isAlly(this.game, target);
                    const shouldModify = this.aiShouldModifyJudgeForGuidao(isAlly, judgeReason, result.card);
                    if (!shouldModify) {
                        return { triggered: true, obtained: false, skipped: true };
                    }
                }

                await target.takeCardFromJudge(result.card, this.game, this.player, { reason: 'guidao' });

                if (this.game.ui) {
                    this.game.ui.showSkillAnimation(this.player, 'guidao');
                }

                return {
                    triggered: true,
                    obtained: true,
                    card: result.card
                };
            }
        }

        return { triggered: true, obtained: false };
    }

    aiShouldModifyJudgeForGuidao(isAlly, judgeReason, currentCard) {
        if (judgeReason === 'lebusishu') {
            if (isAlly) return currentCard.suit !== 'heart';
            return currentCard.suit === 'heart';
        }
        if (judgeReason === 'bingliang') {
            if (isAlly) return currentCard.suit === 'club';
            return currentCard.suit !== 'club';
        }
        if (judgeReason === 'shandian') {
            const isLightningHit = currentCard.suit === 'spade' &&
                currentCard.rank >= 2 && currentCard.rank <= 9;
            if (isAlly) return !isLightningHit;
            return isLightningHit;
        }
        return true;
    }

    static getHandlerClass(skillId) {
        if (skillId === 'guidao') return GuidaoHandler;
        return null;
    }
}

class HuangtianHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.hasTriggeredThisTurn = false;
    }

    async doExecute(context = {}) {
        const { target } = context;

        const shuPlayers = this.game.players.filter(p =>
            !p.isDead && p.faction === 'shu' && p !== this.player
        );

        if (shuPlayers.length === 0) {
            return { triggered: false, reason: 'noShuAlly' };
        }

        if (!this.hasTriggeredThisTurn) {
            this.hasTriggeredThisTurn = true;

            const drawnCards = [];
            const drawCount = 2;
            for (let i = 0; i < drawCount; i++) {
                const card = this.game.deck.pop();
                if (card) {
                    drawnCards.push(card);
                    this.player.gainCards(card);
                }
            }

            if (drawnCards.length > 0 && this.game.ui) {
                this.game.ui.showSkillAnimation(this.player, 'huangtian');
            }

            return {
                triggered: true,
                cards: drawnCards,
                count: drawnCards.length
            };
        }

        return { triggered: false, reason: 'alreadyTriggered' };
    }

    reset() {
        this.hasTriggeredThisTurn = false;
    }

    static getHandlerClass(skillId) {
        if (skillId === 'huangtian') return HuangtianHandler;
        return null;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        FankuiHandler,
        GanglieHandler,
        YijiHandler,
        LeijiHandler,
        GuidaoHandler,
        HuangtianHandler
        // JiushiHandler 和 NiepanHandler 定义在其他文件中，不在此导出
    };
}

if (typeof window !== 'undefined') {
    window.FankuiHandler = FankuiHandler;
    window.GanglieHandler = GanglieHandler;
    window.YijiHandler = YijiHandler;
    window.LeijiHandler = LeijiHandler;
    window.GuidaoHandler = GuidaoHandler;
    window.HuangtianHandler = HuangtianHandler;
}
