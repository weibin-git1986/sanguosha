// 验证器基类
// 提取 CardUsageValidator 和 SkillUsageValidator 的公共逻辑

class BaseValidator {
    constructor(game) {
        this.game = game;
        this.validationLog = [];
    }

    log(message, type = 'info') {
        const timestamp = new Date().toISOString();
        this.validationLog.push({ timestamp, message, type });
        console.log(`[${this.constructor.name}] [${type.toUpperCase()}] ${message}`);
    }

    clearLog() {
        this.validationLog = [];
    }

    getLog() {
        return [...this.validationLog];
    }

    isAlly(player1, player2) {
        if (this.game.gameMode === 'identity') {
            return this.isIdentityAlly(player1, player2);
        } else if (this.game.gameMode === '2v2') {
            return player1.team === player2.team;
        }
        return false;
    }

    isIdentityAlly(player1, player2) {
        const role1 = player1.role;
        const role2 = player2.role;

        if (role1 === 'lord' || role1 === 'loyalist') {
            return role2 === 'lord' || role2 === 'loyalist';
        } else if (role1 === 'rebel') {
            return role2 === 'rebel';
        } else if (role1 === 'traitor') {
            return false;
        }
        return false;
    }

    checkDelayCard(target, cardKey) {
        const delayCardMap = {
            'lebusishu': '目标已有乐不思蜀',
            'bingliang': '目标已有兵粮寸断',
            'shandian': '目标已有闪电'
        };

        if (delayCardMap[cardKey]) {
            if (target.judging.some(c => c.key === cardKey)) {
                return { valid: false, reason: delayCardMap[cardKey] };
            }
        }
        return { valid: true };
    }

    checkTargetHasCards(target) {
        return {
            hand: target.hand.length > 0,
            equip: Object.values(target.equips).some(e => e),
            judge: target.judging && target.judging.length > 0,
            any: target.hand.length > 0 ||
                 Object.values(target.equips).some(e => e) ||
                 (target.judging && target.judging.length > 0)
        };
    }

    checkDistanceWithQicai(player, card, target) {
        const qicai = this.game.skillManager?.getPlayerSkill(player, 'qicai');
        const isTrickCard = card.type === CARD_TYPES.TRICK;
        if (qicai && isTrickCard) {
            return true;
        }
        return Utils.calculateDistance(this.game, player, target) === 1;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { BaseValidator };
}