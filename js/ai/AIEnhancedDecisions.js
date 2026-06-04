// AI增强决策系统 - 无懈可击和团队协作策略
// 版本: 1.0

class AIWuxieDecisionMaker {
    constructor(player) {
        this.player = player;
        this.game = null;
        this.decisionLog = [];
    }

    setGame(game) {
        this.game = game;
    }

    log(level, message) {
        const timestamp = new Date().toISOString().substring(11, 19);
        const logMessage = `[${timestamp}] [AI:${this.player.name}] [${level}] ${message}`;
        this.decisionLog.push(logMessage);
        if (level === 'ERROR') {
            console.error(logMessage);
        } else {
            console.log(logMessage);
        }
    }

    clearLog() {
        this.decisionLog = [];
    }

    getLog() {
        return this.decisionLog.join('\n');
    }

    isAlly(player) {
        if (!this.game) return false;
        return this.game.isTeammate(this.player, player);
    }

    isEnemy(player) {
        return !this.isAlly(player);
    }

    evaluateWuxieUse(sourcePlayer, cardName, targetPlayer, card) {
        const context = {
            sourcePlayer,
            cardName,
            targetPlayer,
            card,
            isAllyTarget: this.isAlly(targetPlayer),
            isEnemySource: this.isEnemy(sourcePlayer),
            player: this.player,
            game: this.game
        };

        return this.evaluateWuxieContext(context);
    }

    evaluateWuxieContext(context) {
        const { cardName, targetPlayer, isAllyTarget, isEnemySource } = context;

        let priority = 0;
        let reason = '';
        let category = '';

        const cardType = this.getCardType(cardName);

        if (isAllyTarget) {
            if (cardType === 'aoe_damage') {
                priority = this.evaluateAllyAOEDamage(context);
                reason = `保护队友免受AOE伤害`;
                category = 'TEAM_PROTECT';
            } else if (cardType === 'single_damage') {
                priority = this.evaluateAllySingleDamage(context);
                reason = `保护队友免受单体伤害`;
                category = 'TEAM_PROTECT';
            } else if (cardType === 'delay_negative') {
                priority = this.evaluateAllyDelayTrick(context);
                reason = `保护队友判定区的延时锦囊`;
                category = 'TEAM_PROTECT';
            } else if (cardType === '增益') {
                priority = 20;
                reason = `阻止敌人获得增益`;
                category = 'ENEMY_INTERFERE';
            }
        } else {
            if (cardType === 'aoe_damage' || cardType === 'single_damage') {
                priority = 15;
                reason = `不保护非队友`;
                category = 'SKIP';
            } else if (cardType === '增益') {
                priority = this.evaluateEnemyGain(context);
                reason = `阻止敌人获得增益`;
                category = 'ENEMY_INTERFERE';
            } else if (cardType === 'high_value') {
                priority = this.evaluateEnemyHighValue(context);
                reason = `阻止敌人高价值卡牌`;
                category = 'ENEMY_INTERFERE';
            }
        }

        return {
            priority,
            reason,
            category,
            cardName,
            targetPlayer: targetPlayer ? targetPlayer.name : 'unknown',
            sourcePlayer: context.sourcePlayer ? context.sourcePlayer.name : 'unknown'
        };
    }

    getCardType(cardName) {
        const cardKey = this.getCardKey(cardName);

        const aoeDamageCards = ['wanjian', 'nanman', 'wuzhong', 'taoyuan'];
        if (aoeDamageCards.includes(cardKey)) {
            return 'aoe_damage';
        }

        const singleDamageCards = ['juedou', 'shunshou', 'guochai', 'wuzhong'];
        if (singleDamageCards.includes(cardKey)) {
            return 'single_damage';
        }

        const delayNegativeCards = ['lebusishu', 'bingliang', 'shandian'];
        if (delayNegativeCards.includes(cardKey)) {
            return 'delay_negative';
        }

        const gainCards = ['taoyuan', 'wugu', 'wuzhong', 'jiedao'];
        if (gainCards.includes(cardKey)) {
            return '增益';
        }

        const highValueCards = ['guochai', 'shunshou', 'wuzhong', 'wanjian', 'nanman'];
        if (highValueCards.includes(cardKey)) {
            return 'high_value';
        }

        return 'other';
    }

    getCardKey(cardName) {
        const cardMap = {
            '万箭齐发': 'wanjian',
            '南蛮入侵': 'nanman',
            '桃园结义': 'taoyuan',
            '五谷丰登': 'wugu',
            '无中生有': 'wuzhong',
            '决斗': 'juedou',
            '顺手牵羊': 'shunshou',
            '过河拆桥': 'guochai',
            '乐不思蜀': 'lebusishu',
            '兵粮寸断': 'bingliang',
            '闪电': 'shandian',
            '无懈可击': 'wuxie'
        };
        return cardMap[cardName] || cardName;
    }

    evaluateAllyAOEDamage(context) {
        const { targetPlayer } = context;
        let basePriority = 80;

        if (targetPlayer.hp <= 1) {
            basePriority += 30;
        } else if (targetPlayer.hp <= 2) {
            basePriority += 20;
        } else if (targetPlayer.hp <= 3) {
            basePriority += 10;
        }

        if (targetPlayer.hand.length === 0) {
            basePriority += 15;
        }

        if (targetPlayer.hasSkill && targetPlayer.hasSkill('mashu')) {
            basePriority += 10;
        }

        if (this.hasBeneficialJudging(targetPlayer)) {
            basePriority += 20;
        }

        const wuxieCount = this.player.hand.filter(c => c.key === 'wuxie').length;
        if (wuxieCount > 1) {
            basePriority += 10;
        } else if (wuxieCount === 1) {
            basePriority -= 5;
        }

        this.log('DEBUG', `评估队友AOE保护: 基础=${basePriority}, 队友=${targetPlayer.name}, HP=${targetPlayer.hp}`);

        return basePriority;
    }

    evaluateAllySingleDamage(context) {
        const { targetPlayer, sourcePlayer } = context;
        let basePriority = 70;

        if (targetPlayer.hp <= 1) {
            basePriority += 35;
        } else if (targetPlayer.hp <= 2) {
            basePriority += 25;
        }

        if (sourcePlayer && sourcePlayer.hp >= targetPlayer.hp + 2) {
            basePriority += 15;
        }

        if (targetPlayer.hasSkill && targetPlayer.hasSkill('hongyan')) {
            basePriority += 20;
        }

        this.log('DEBUG', `评估队友单体伤害保护: 基础=${basePriority}, 目标=${targetPlayer.name}`);

        return basePriority;
    }

    evaluateAllyDelayTrick(context) {
        const { targetPlayer, cardName } = context;
        let basePriority = 60;

        if (cardName === '闪电') {
            basePriority += 30;
        } else if (cardName === '乐不思蜀' && targetPlayer.hp <= 2) {
            basePriority += 25;
        } else if (cardName === '兵粮寸断') {
            basePriority += 20;
        }

        const hasShandian = targetPlayer.judging.some(c => c.key === 'shandian');
        if (hasShandian && cardName !== '闪电') {
            basePriority += 15;
        }

        this.log('DEBUG', `评估队友延时锦囊保护: 基础=${basePriority}, 卡牌=${cardName}`);

        return basePriority;
    }

    evaluateEnemyGain(context) {
        const { cardName, targetPlayer } = context;
        let basePriority = 40;

        if (cardName === '桃园结义' || cardName === '五谷丰登') {
            basePriority += 30;
        }

        if (targetPlayer && !targetPlayer.isDead) {
            if (targetPlayer.hp < targetPlayer.maxHp) {
                basePriority += 15;
            }

            if (targetPlayer.hand.length < 2) {
                basePriority += 10;
            }
        }

        this.log('DEBUG', `评估敌人增益干扰: 基础=${basePriority}, 卡牌=${cardName}`);

        return basePriority;
    }

    evaluateEnemyHighValue(context) {
        const { cardName, targetPlayer } = context;
        let basePriority = 35;

        if (cardName === '过河拆桥' || cardName === '顺手牵羊') {
            basePriority += 25;
            if (targetPlayer && !targetPlayer.isDead && targetPlayer.equips && targetPlayer.equips.length > 0) {
                basePriority += 15;
            }
        }

        if (cardName === '无中生有') {
            basePriority += 20;
        }

        this.log('DEBUG', `评估敌人高价值卡牌: 基础=${basePriority}, 卡牌=${cardName}`);

        return basePriority;
    }

    hasBeneficialJudging(player) {
        return player.judging && player.judging.some(c => {
            return c.key === 'lebusishu' || c.key === 'bingliang';
        });
    }

    shouldUseWuxie(sourcePlayer, cardName, targetPlayer, wuxieContext = null) {
        const actualTarget = wuxieContext && wuxieContext.targetPlayer ? wuxieContext.targetPlayer : targetPlayer;

        const context = {
            sourcePlayer,
            cardName,
            targetPlayer: actualTarget,
            isAllyTarget: this.isAlly(actualTarget),
            isEnemySource: this.isEnemy(sourcePlayer),
            player: this.player,
            game: this.game,
            cardType: this.getCardType(cardName)
        };

        const evaluation = this.evaluateWuxieContext(context);

        this.log('INFO', `无懈可击评估: 卡牌=${cardName}, 目标=${actualTarget ? actualTarget.name : '无'}, 优先级=${evaluation.priority}, 原因=${evaluation.reason}`);

        const threshold = this.getWuxieThreshold(context);

        return evaluation.priority >= threshold;
    }

    getWuxieThreshold(context) {
        const wuxieCount = this.player.hand.filter(c => c.key === 'wuxie').length;
        let threshold = 50;

        if (wuxieCount >= 3) {
            threshold = 30;
        } else if (wuxieCount === 2) {
            threshold = 45;
        } else if (wuxieCount === 1) {
            threshold = 60;
        } else {
            threshold = 100;
        }

        if (context.isAllyTarget && context.cardType === 'aoe_damage') {
            threshold -= 20;
        }

        return threshold;
    }

    shouldHelpTeammateRemoveDelayTrick() {
        if (!this.game) return false;

        const teammates = this.game.players.filter(p =>
            !p.isDead &&
            p !== this.player &&
            this.isAlly(p) &&
            p.judging &&
            p.judging.length > 0
        );

        for (const teammate of teammates) {
            const hasNegativeTrick = teammate.judging.some(c =>
                c.key === 'lebusishu' ||
                c.key === 'bingliang' ||
                c.key === 'shandian'
            );

            if (hasNegativeTrick) {
                const hasRemoveCard = this.player.hand.some(c =>
                    c.key === 'shunshou' ||
                    c.key === 'guochai' ||
                    c.key === 'bingliang'
                );

                if (hasRemoveCard) {
                    this.log('INFO', `发现队友${teammate.name}有负面延时锦囊，考虑使用拆顺移除`);
                    return true;
                }
            }
        }

        return false;
    }

    getBestTeammateToProtect() {
        if (!this.game) return null;

        let bestTeammate = null;
        let bestScore = -1;

        const teammates = this.game.players.filter(p =>
            !p.isDead &&
            p !== this.player &&
            this.isAlly(p)
        );

        for (const teammate of teammates) {
            let score = 0;

            score += (teammate.maxHp - teammate.hp) * 15;

            if (teammate.judging && teammate.judging.length > 0) {
                score += teammate.judging.length * 20;
            }

            if (teammate.hand.length === 0) {
                score += 10;
            }

            if (score > bestScore) {
                bestScore = score;
                bestTeammate = teammate;
            }
        }

        if (bestTeammate) {
            this.log('INFO', `最佳保护目标: ${bestTeammate.name}, 评分=${bestScore}`);
        }

        return bestTeammate;
    }

    shouldProtectLowHpTeammate() {
        if (!this.game) return false;

        const lowHpTeammates = this.game.players.filter(p =>
            !p.isDead &&
            p !== this.player &&
            this.isAlly(p) &&
            p.hp <= 2
        );

        return lowHpTeammates.length > 0;
    }
}

class AITeamCooperationManager {
    constructor(player) {
        this.player = player;
        this.game = null;
    }

    setGame(game) {
        this.game = game;
    }

    isAlly(player) {
        if (!this.game) return false;
        return this.game.isTeammate(this.player, player);
    }

    findTeammateWithNegativeTrick() {
        if (!this.game) return null;

        const teammates = this.game.players.filter(p =>
            !p.isDead &&
            p !== this.player &&
            this.isAlly(p) &&
            p.judging &&
            p.judging.length > 0
        );

        for (const teammate of teammates) {
            const negativeTricks = teammate.judging.filter(c =>
                c.key === 'lebusishu' ||
                c.key === 'bingliang'
            );

            if (negativeTricks.length > 0) {
                return {
                    player: teammate,
                    tricks: negativeTricks
                };
            }
        }

        return null;
    }

    canRemoveTrickFromTeammate() {
        if (!this.game) return false;

        return this.player.hand.some(c =>
            c.key === 'shunshou' ||
            c.key === 'guochai'
        );
    }

    getBestCardToRemoveTrick() {
        const removeCards = this.player.hand.filter(c =>
            c.key === 'shunshou' ||
            c.key === 'guochai'
        );

        if (removeCards.length === 0) return null;

        removeCards.sort((a, b) => {
            if (a.key === 'shunshou' && b.key !== 'shunshou') return -1;
            if (b.key === 'shunshou' && a.key !== 'shunshou') return 1;
            return 0;
        });

        return removeCards[0];
    }

    evaluateDiscardValue(card) {
        let value = 50;

        if (card.type === 'equip') {
            value += 30;
        }

        if (card.isBlack) {
            value += 10;
        }

        if (card.isRed) {
            value += 5;
        }

        if (card.key === 'sha') {
            value -= 20;
        }

        if (card.key === 'shan') {
            value -= 10;
        }

        if (card.key === 'wuxie') {
            value += 25;
        }

        return value;
    }

    shouldUseCardToSaveTeammate(card) {
        if (!this.game) return false;

        const lowHpTeammates = this.game.players.filter(p =>
            !p.isDead &&
            p !== this.player &&
            this.isAlly(p) &&
            p.hp <= 1
        );

        if (lowHpTeammates.length === 0) return false;

        if (card.key === 'tao') {
            return true;
        }

        if (card.key === 'wuxie') {
            const teammateWithTrick = this.findTeammateWithNegativeTrick();
            if (teammateWithTrick) {
                return true;
            }
        }

        return false;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        AIWuxieDecisionMaker,
        AITeamCooperationManager
    };
}

if (typeof window !== 'undefined') {
    window.AIWuxieDecisionMaker = AIWuxieDecisionMaker;
    window.AITeamCooperationManager = AITeamCooperationManager;
}
