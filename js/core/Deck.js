// 牌堆类模块

class Deck {
    constructor(game = null) {
        this.cards = [];
        this.discardPile = [];
        this.game = game;
        this.init();
    }
    
    init() {
        // 从配置文件 DECK_CONFIG 读取卡组数据并生成牌堆
        if (typeof DECK_CONFIG === 'undefined' || !Array.isArray(DECK_CONFIG)) {
            console.error('DECK_CONFIG 未定义，无法初始化牌堆');
            return;
        }

        for (const config of DECK_CONFIG) {
            const suit = SUITS[config.suit];
            if (!suit) {
                console.warn(`未知花色: ${config.suit}`);
                continue;
            }
            this.cards.push(new Card(config.cardKey, suit, config.rank));
        }

        this.cards = Utils.shuffle(this.cards);
    }
    
    draw(count = 1) {
        const drawn = [];
        for (let i = 0; i < count; i++) {
            if (this.cards.length === 0) {
                if (this.discardPile.length === 0) break;
                this.cards = Utils.shuffle(this.discardPile);
                this.discardPile = [];
            }
            if (this.cards.length > 0) {
                drawn.push(this.cards.pop());
            }
        }
        return drawn;
    }
    
    async discard(cards, source = null, reason = 'discard') {
        if (!Array.isArray(cards)) cards = [cards];
        
        const game = this.game || (typeof window !== 'undefined' ? window.game : (typeof game !== 'undefined' ? game : null));
        
        const cardsToActuallyDiscard = [];
        
        for (const card of cards) {
            let taken = false;

            if (card.suit === SUITS.CLUB && reason !== 'use' && reason !== 'play' && game && game.skillManager) {
                const context = {
                    card,
                    source,
                    reason,
                    game,
                    taken: false
                };

                const hookResults = await game.skillManager.triggerHooks(EVENT_TYPES.CARD_DISCARD_BEFORE, context);

                for (const result of hookResults) {
                    if (result) {
                        if (result.canTake && result.luoyingPlayers && result.luoyingPlayers.length > 0) {
                            for (const p of result.luoyingPlayers) {
                                if (taken) break;
                                taken = await game.skillManager.executeLuoying(game, p, card);
                            }
                        } else if (result.triggered) {
                            const luoyingPlayers = game.players.filter(p => {
                                if (p.isDead) return false;
                                if (!game.skillManager.getPlayerSkill(p, 'luoying')) return false;
                                if (source && source.player && p === source.player) return false;
                                return true;
                            });
                            for (const p of luoyingPlayers) {
                                if (taken) break;
                                taken = await game.skillManager.executeLuoying(game, p, card);
                            }
                        }
                    }
                }
            }

            if (!taken) {
                cardsToActuallyDiscard.push(card);
            }
        }
        
        // 触发CARD_LOST事件，用于追踪失去牌的角色（如李儒的绝策）
        if (source && source.type === 'player' && source.player && game && game.skillManager) {
            const context = {
                player: source.player,
                cards: cardsToActuallyDiscard,
                reason,
                game
            };
            await game.skillManager.triggerHooks(EVENT_TYPES.CARD_LOST, context);
        }
        
        let fromElement = null;
        if (source && source.type === 'player' && source.player) {
            fromElement = game.getPlayerElement(source.player);
        }
        
        if (!fromElement) {
            fromElement = document.getElementById('center-area');
        }
        
        if (fromElement && typeof game.animateCardFly === 'function' && cardsToActuallyDiscard.length > 0) {
            await game.animateCardsToDiscard(cardsToActuallyDiscard, fromElement);
        }
        
        for (const card of cardsToActuallyDiscard) {
            card.owner = null;
            card.discardSource = source || { type: 'unknown' };
            this.discardPile.push(card);
        }
        
        if (typeof game !== 'undefined' && game.updateDiscardDisplay) {
            game.updateDiscardDisplay(true);
        }
    }
    
    getCount() {
        return this.cards.length;
    }
    
    getDiscardCount() {
        return this.discardPile.length;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Deck };
}
