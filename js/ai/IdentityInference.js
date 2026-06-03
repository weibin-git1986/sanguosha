class IdentityInference {
    constructor() {
        this.probabilities = new Map();
    }
    
    initProbabilities(players, myRole, gameMode) {
        if (gameMode !== 'identity') return;
        
        const totalPlayers = players.length;
        const roleCount = {
            lord: 1,
            loyalist: totalPlayers <= 5 ? 1 : 2,
            rebel: Math.floor(totalPlayers / 2),
            traitor: totalPlayers - 1 - (totalPlayers <= 5 ? 1 : 2) - Math.floor(totalPlayers / 2)
        };
        
        players.forEach(p => {
            if (p.role === 'lord') {
                this.probabilities.set(p.id, { lord: 1.0, loyalist: 0, rebel: 0, traitor: 0 });
            } else {
                const loyalistProb = roleCount.loyalist / (totalPlayers - 1);
                const rebelProb = roleCount.rebel / (totalPlayers - 1);
                const traitorProb = roleCount.traitor / (totalPlayers - 1);
                
                this.probabilities.set(p.id, { 
                    lord: 0, 
                    loyalist: loyalistProb, 
                    rebel: rebelProb, 
                    traitor: traitorProb 
                });
            }
        });
    }
    
    updateProbability(player, action, target, game, myRole) {
        const probs = this.probabilities.get(player.id);
        if (!probs || player.role === 'lord') return;
        
        const rules = {
            attackLord: { rebel: +0.25, traitor: +0.1, loyalist: -0.15 },
            protectLord: { loyalist: +0.2, rebel: -0.15, traitor: -0.05 },
            attackRebel: { loyalist: +0.15, lord: +0.15, rebel: -0.2 },
            attackLoyalist: { rebel: +0.25, traitor: +0.15, loyalist: -0.2 },
            giveCardToLord: { loyalist: +0.15, rebel: -0.1 },
            saveLord: { loyalist: +0.25, rebel: -0.2 },
            healLord: { loyalist: +0.2, rebel: -0.15 },
            useWuXieOnLord: { loyalist: +0.15, rebel: -0.1 }
        };
        
        let ruleKey = null;
        
        if (target && target.role === 'lord') {
            if (action === 'attack' || action === 'damage') {
                ruleKey = 'attackLord';
            } else if (action === 'heal' || action === 'save') {
                ruleKey = 'saveLord';
            } else if (action === 'giveCard') {
                ruleKey = 'giveCardToLord';
            } else if (action === 'wuxie') {
                ruleKey = 'useWuXieOnLord';
            }
        } else if (target && target.role === 'rebel') {
            if (action === 'attack' || action === 'damage') {
                ruleKey = 'attackRebel';
            }
        } else if (target && target.role === 'loyalist') {
            if (action === 'attack' || action === 'damage') {
                ruleKey = 'attackLoyalist';
            }
        }
        
        if (ruleKey && rules[ruleKey]) {
            const rule = rules[ruleKey];
            for (const role of ['loyalist', 'rebel', 'traitor']) {
                if (rule[role] !== undefined) {
                    probs[role] = Math.max(0.05, Math.min(0.9, probs[role] + rule[role]));
                }
            }
            this.normalize(probs);
        }
    }
    
    normalize(probs) {
        const total = probs.loyalist + probs.rebel + probs.traitor;
        if (total > 0) {
            probs.loyalist /= total;
            probs.rebel /= total;
            probs.traitor /= total;
        }
    }
    
    getEnemyProbability(playerId, myRole, aliveCount = 8) {
        const probs = this.probabilities.get(playerId);
        if (!probs) return 0.5;

        if (myRole === 'lord' || myRole === 'loyalist') {
            return probs.rebel + probs.traitor * 0.8;
        } else if (myRole === 'rebel') {
            return probs.lord + probs.loyalist;
        } else if (myRole === 'traitor') {
            // 内奸需要消灭所有反贼和忠臣后再与主公单挑
            // 根据概率推断来动态评估威胁，而非固定0.5
            if (aliveCount <= 2) {
                // 进入单挑阶段，主公成为最终敌人
                return probs.lord;
            }
            // 游戏中前期：反贼和忠臣都是需要消灭的对象
            // 优先消灭反贼（直接威胁主公），再处理忠臣
            return probs.rebel * 0.9 + probs.loyalist * 0.7 + probs.traitor * 0.3;
        }
        return 0.5;
    }
    
    getAllyProbability(playerId, myRole) {
        return 1 - this.getEnemyProbability(playerId, myRole);
    }
    
    getMostLikelyRole(playerId) {
        const probs = this.probabilities.get(playerId);
        if (!probs) return 'unknown';
        
        let maxRole = 'loyalist';
        let maxProb = probs.loyalist;
        
        if (probs.rebel > maxProb) {
            maxProb = probs.rebel;
            maxRole = 'rebel';
        }
        if (probs.traitor > maxProb) {
            maxProb = probs.traitor;
            maxRole = 'traitor';
        }
        
        return { role: maxRole, probability: maxProb };
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { IdentityInference };
}
