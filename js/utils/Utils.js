// 工具函数模块
const Utils = {
    randomInt(min, max) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    },
    
    shuffle(array) {
        const newArray = [...array];
        for (let i = newArray.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
        }
        return newArray;
    },
    
    generateId() {
        return Date.now().toString(36) + Math.random().toString(36).substring(2);
    },
    
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    },
    
    calculateDistance(game, from, to) {
        if (from === to) return 0;
        
        const fromIdx = game.players.indexOf(from);
        const toIdx = game.players.indexOf(to);
        
        if (fromIdx === -1 || toIdx === -1) {
            console.error('玩家不在game.players数组中!', {from, to, fromIdx, toIdx});
            return 1;
        }
        
        const alivePlayers = game.players.filter(p => !p.isDead);
        const aliveFromIdx = alivePlayers.indexOf(from);
        const aliveToIdx = alivePlayers.indexOf(to);
        
        if (aliveFromIdx !== -1 && aliveToIdx !== -1) {
            const count = alivePlayers.length;
            const clockwiseDist = (aliveToIdx - aliveFromIdx + count) % count;
            const counterDist = (aliveFromIdx - aliveToIdx + count) % count;
            let distance = Math.min(clockwiseDist, counterDist);
            
            if (from.equips.horseMinus) distance -= 1;
            if (to.equips.horsePlus) distance += 1;
            
            if (typeof eventManager !== 'undefined' && typeof EVENT_TYPES !== 'undefined' && game.skillManager) {
                const context = { from, to, game, distance };
                const results = game.skillManager.triggerHooksSync(EVENT_TYPES.DISTANCE_BONUS, context);
                for (const result of results) {
                    if (result && typeof result.bonus === 'number') {
                        distance += result.bonus;
                    } else if (result && typeof result.modifier === 'function') {
                        distance = result.modifier(distance, context);
                    }
                }
            }
            
            return Math.max(1, distance);
        }
        
        let clockwiseDistance = 0;
        let currentIdx = fromIdx;
        while (currentIdx !== toIdx) {
            currentIdx = (currentIdx + 1) % game.players.length;
            if (!game.players[currentIdx].isDead) {
                clockwiseDistance++;
            }
        }
        
        let counterClockwiseDistance = 0;
        currentIdx = fromIdx;
        while (currentIdx !== toIdx) {
            currentIdx = (currentIdx - 1 + game.players.length) % game.players.length;
            if (!game.players[currentIdx].isDead) {
                counterClockwiseDistance++;
            }
        }
        
        let distance = Math.min(clockwiseDistance, counterClockwiseDistance);
        
        if (from.equips.horseMinus) distance -= 1;
        if (to.equips.horsePlus) distance += 1;
        
        if (typeof eventManager !== 'undefined' && typeof EVENT_TYPES !== 'undefined' && game.skillManager) {
            const context = { from, to, game, distance };
            const results = game.skillManager.triggerHooksSync(EVENT_TYPES.DISTANCE_BONUS, context);
            for (const result of results) {
                if (result && typeof result.bonus === 'number') {
                    distance += result.bonus;
                } else if (result && typeof result.modifier === 'function') {
                    distance = result.modifier(distance, context);
                }
            }
        }
        
        return Math.max(1, distance);
    },
    
    isInAttackRange(game, from, to) {
        const weaponRange = from.equips.weapon ? from.equips.weapon.data.range : 1;
        return Utils.calculateDistance(game, from, to) <= weaponRange;
    },
    
    formatCard(card) {
        if (!card) return '【未知牌】';
        
        const suitMap = {
            'spade': '♠',
            'heart': '♥', 
            'club': '♣',
            'diamond': '♦'
        };
        
        const cardName = card.name || card.key || '未知';
        let suitSymbol = '';
        let rank = '';
        
        if (card.suit) {
            if (typeof card.suit === 'object') {
                suitSymbol = card.suit.name || '';
            } else if (typeof card.suit === 'string') {
                suitSymbol = suitMap[card.suit.toLowerCase()] || card.suit;
            }
        }
        
        if (card.rank) {
            rank = typeof card.rank === 'number' ? 
                (card.rank === 1 ? 'A' : card.rank === 11 ? 'J' : card.rank === 12 ? 'Q' : card.rank === 13 ? 'K' : card.rank.toString()) : 
                card.rank;
        }
        
        if (suitSymbol && rank) {
            return `（${suitSymbol} ${rank}）【${cardName}】`;
        }
        
        return `【${cardName}】`;
    },
    
    formatCardSimple(card) {
        if (!card) return '未知';
        return card.name || card.key || '未知';
    },

    formatStateChange(player, options = {}) {
        if (!player) return '';
        const parts = [];
        if (options.handBefore !== undefined) {
            const handAfter = player.hand ? player.hand.length : (player.handCards ? player.handCards.length : 0);
            if (options.handBefore !== handAfter) {
                parts.push(`手牌${options.handBefore}->${handAfter}`);
            }
        }
        if (options.hpBefore !== undefined) {
            if (options.hpBefore !== player.hp) {
                parts.push(`血量${options.hpBefore}->${player.hp}`);
            }
        }
        return parts.length > 0 ? `（${parts.join('/')}）` : '';
    },

    getPlayerState(player) {
        if (!player) return { handCount: 0, hp: 0 };
        return {
            handCount: player.hand ? player.hand.length : (player.handCards ? player.handCards.length : 0),
            hp: player.hp
        };
    },

    isIdentityAlly(player, otherPlayer, game) {
        const myRole = player.role;
        const otherRole = otherPlayer.role;

        if (game.gameMode === 'identity') {
            if (myRole === 'lord' || myRole === 'loyalist') {
                return otherRole === 'lord' || otherRole === 'loyalist';
            }
            if (myRole === 'rebel') {
                return otherRole === 'rebel';
            }
            if (myRole === 'traitor') {
                const aliveCount = game.players.filter(p => !p.isDead).length;
                return aliveCount > 2 && otherRole === 'lord';
            }
            return false;
        }

        if (game.gameMode === '2v2') {
            return player.team === otherPlayer.team;
        }

        return false;
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Utils };
}
