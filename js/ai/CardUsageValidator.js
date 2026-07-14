// 统一卡牌使用合法性判定模块
// 确保AI和人类玩家使用完全一致的卡牌使用限制机制

class CardUsageValidator extends BaseValidator {
    constructor(game) {
        super(game);
    }

    canUseCard(player, card, target = null) {
        const startTime = performance.now();
        this.clearLog();
        this.log(`开始判定卡牌使用合法性: 玩家=${player.name}, 卡牌=${card.name}`);

        try {
            if (!player || !card) {
                this.log('玩家或卡牌为空', 'error');
                return { valid: false, reason: '玩家或卡牌为空', duration: performance.now() - startTime };
            }

            if (player.isDead) {
                this.log('玩家已死亡', 'error');
                return { valid: false, reason: '玩家已死亡', duration: performance.now() - startTime };
            }

            if (!player.hand.includes(card)) {
                this.log('卡牌不在玩家手牌中', 'error');
                return { valid: false, reason: '卡牌不在玩家手牌中', duration: performance.now() - startTime };
            }

            const cardData = card.data || CARD_DATABASE[card.key];
            if (!cardData) {
                this.log('卡牌数据不存在', 'error');
                return { valid: false, reason: '卡牌数据不存在', duration: performance.now() - startTime };
            }

            if (target !== null) {
                const targetValid = this.validateTarget(player, card, target);
                if (!targetValid.valid) {
                    return { ...targetValid, duration: performance.now() - startTime };
                }
            }

            const usageType = cardData.usageType || cardData.type;

            if (usageType === CARD_USAGE_TYPES.RESPONSE) {
                this.log(`卡牌 ${card.name} 是响应类卡牌，不能在出牌阶段主动使用`, 'error');
                return { valid: false, reason: '响应类卡牌只能在响应时使用', duration: performance.now() - startTime };
            }

            if (usageType === CARD_USAGE_TYPES.TARGET || cardData.needTarget) {
                if (target === null) {
                    this.log('需要目标但未提供', 'error');
                    return { valid: false, reason: '需要目标但未提供', duration: performance.now() - startTime };
                }
            }

            if (isShaCard(card)) {
                if (!player.canUseSha()) {
                    this.log('本回合已使用过杀，且不满足多次使用条件', 'error');
                    return { valid: false, reason: player.getCannotUseShaReason() || '无法使用杀', duration: performance.now() - startTime };
                }
            }

            if (card.key === 'tao') {
                const currentPlayer = this.game.players[this.game.currentPlayerIndex];
                if (player !== currentPlayer || this.game.phase !== 'play') {
                    this.log('桃只能在出牌阶段对自己使用', 'error');
                    return { valid: false, reason: '桃只能在出牌阶段对自己使用', duration: performance.now() - startTime };
                }
                // 官方规则：出牌阶段桃仅在 HP < maxHp 时可使用（满体力时无效果）
                // 对齐服务端 GameEngine.canUseCard 的 requiresHpLtMax 检查
                if (player.hp >= player.maxHp) {
                    this.log('体力已满，无法使用桃', 'error');
                    return { valid: false, reason: '体力已满，无法使用桃', duration: performance.now() - startTime };
                }
            }

            this.log('卡牌使用合法性判定通过');
            return { valid: true, reason: '合法', duration: performance.now() - startTime };
        } catch (error) {
            this.log(`判定过程出错: ${error.message}`, 'error');
            return { valid: false, reason: `判定错误: ${error.message}`, duration: performance.now() - startTime };
        }
    }

    validateTarget(player, card, target) {
        this.log(`验证目标: 目标=${target?.name}, 卡牌=${card.name}`);

        if (!target) {
            return { valid: false, reason: '目标不存在' };
        }

        if (target.isDead) {
            this.log('目标已死亡', 'error');
            return { valid: false, reason: '目标已死亡' };
        }

        const cardData = card.data || CARD_DATABASE[card.key];
        const targetFilter = cardData?.targetFilter;

        const basicValidation = this.validateTargetByFilter(player, card, target, targetFilter);
        if (!basicValidation.valid) {
            return basicValidation;
        }

        const skillValidation = this.validateTargetBySkills(player, card, target);
        if (!skillValidation.valid) {
            return skillValidation;
        }

        if (this.game.skillManager) {
            const filteredTargets = this.game.skillManager.filterTargets(card, player, [target]);
            if (!filteredTargets.includes(target)) {
                this.log('目标被技能管理器过滤', 'error');
                return { valid: false, reason: '目标被技能过滤' };
            }
        }

        return { valid: true, reason: '目标合法' };
    }

    validateTargetByFilter(player, card, target, targetFilter) {
        const cardData = card.data || CARD_DATABASE[card.key];
        const isAOECard = cardData?.usageType === CARD_USAGE_TYPES.AOE || cardData?.aoe === true;

        this.log(`使用过滤器验证目标: filter=${targetFilter}`);

        if (isAOECard) {
            if (target === player) {
                this.log('AOE卡牌不能以自己为目标', 'error');
                return { valid: false, reason: 'AOE卡牌不能以自己为目标' };
            }
            return { valid: true, reason: 'AOE卡牌跳过过滤器验证' };
        }

        switch (targetFilter) {
            case 'enemyInRange':
                return this.validateEnemyInRange(player, target);

            case 'injured':
                if (target !== player || target.hp >= target.maxHp) {
                    return { valid: false, reason: '目标未受伤' };
                }
                break;

            case 'enemy':
                if (target === player) {
                    return { valid: false, reason: '不能选择自己' };
                }
                break;

            case 'anyPlayer':
                if (target.isDead) {
                    return { valid: false, reason: '目标已死亡' };
                }
                break;

            case 'enemyWithCards':
                return this.validateEnemyWithCards(player, target);

            case 'enemyWithHandCards':
                if (target === player || target.hand.length === 0) {
                    return { valid: false, reason: '目标没有手牌' };
                }
                break;

            case 'anyWithHandCards':
                if (target.hand.length === 0) {
                    return { valid: false, reason: '目标没有手牌' };
                }
                break;

            case 'enemyInDistance1':
                return this.validateEnemyInDistance1(player, card, target);

            case 'enemyInDistance1WithCards':
                return this.validateEnemyInDistance1WithCards(player, card, target);

            case 'enemyWithoutDelay':
                return this.validateEnemyWithoutDelay(player, card, target);

            case 'enemyInDistance1WithoutDelay':
                return this.validateEnemyInDistance1WithoutDelay(player, card, target);

            default:
                if (cardData?.needTarget && target === player) {
                    return { valid: false, reason: '不能选择自己' };
                }
        }

        return { valid: true, reason: '过滤器验证通过' };
    }

    validateEnemyInRange(player, target) {
        let inRange = Utils.isInAttackRange(this.game, player, target);
        // 修复（2026-07-14）：天义状态读取改为通过 player.isTianyiActive/isTianyiWon 方法
        //   原 player.tianyiActive && player.tianyiWon 裸字段已迁移到 markers.tianyi.won
        if (typeof player.isTianyiActive === 'function' && player.isTianyiActive() && player.isTianyiWon()) {
            inRange = true;
        }
        if (target === player || !inRange) {
            return { valid: false, reason: '目标不在攻击范围内' };
        }
        return { valid: true };
    }

    validateEnemyWithCards(player, target) {
        const hasCards = this.checkTargetHasCards(target);
        if (target === player || (!hasCards.hand && !hasCards.equip && !hasCards.judge)) {
            return { valid: false, reason: '目标没有牌' };
        }
        return { valid: true };
    }

    validateEnemyInDistance1(player, card, target) {
        const distanceValid = this.checkDistanceWithQicai(player, card, target);
        if (target === player || !distanceValid) {
            return { valid: false, reason: '目标距离不为1' };
        }
        return { valid: true };
    }

    validateEnemyInDistance1WithCards(player, card, target) {
        const distanceValid = this.checkDistanceWithQicai(player, card, target);
        const hasCards = this.checkTargetHasCards(target);
        if (target === player || !distanceValid || (!hasCards.hand && !hasCards.equip && !hasCards.judge)) {
            return { valid: false, reason: '目标不符合条件' };
        }
        return { valid: true };
    }

    validateEnemyWithoutDelay(player, card, target) {
        if (card.key === 'lebusishu' || card.key === 'bingliang' || card.key === 'shandian') {
            const delayCheck = this.checkDelayCard(target, card.key);
            if (!delayCheck.valid) {
                return delayCheck;
            }
        }
        if (target === player) {
            return { valid: false, reason: '不能选择自己' };
        }
        return { valid: true };
    }

    validateEnemyInDistance1WithoutDelay(player, card, target) {
        const delayCheck = this.checkDelayCard(target, card.key);
        if (!delayCheck.valid) {
            return delayCheck;
        }
        const distanceValid = this.checkDistanceWithQicai(player, card, target);
        if (target === player || !distanceValid) {
            return { valid: false, reason: '目标不符合条件' };
        }
        return { valid: true };
    }

    validateTargetBySkills(player, card, target) {
        this.log('使用技能验证目标');

        const kongcheng = this.game.skillManager?.getPlayerSkill(target, 'kongcheng');
        const isShaOrJuedou = isShaCard(card) || card.key === 'juedou';
        if (kongcheng && isShaOrJuedou && target.hand.length === 0) {
            this.log('目标有空城且无手牌，不能成为杀/决斗目标', 'error');
            return { valid: false, reason: '目标有空城' };
        }

        const qianxun = this.game.skillManager?.getPlayerSkill(target, 'qianxun');
        const isLebusishuOrShunshou = ['lebusishu', 'shunshou'].includes(card.key);
        if (qianxun && isLebusishuOrShunshou) {
            this.log('目标有谦逊，不能成为乐不思蜀/顺手牵羊目标', 'error');
            return { valid: false, reason: '目标有谦逊' };
        }

        const weimu = this.game.skillManager?.getPlayerSkill(target, 'weimu');
        const isTrickCard = card.type === CARD_TYPES.TRICK || (card.data && card.data.type === CARD_TYPES.TRICK);
        const isBlackCard = card.suit === SUITS.SPADE || card.suit === SUITS.CLUB;
        if (weimu && isTrickCard && isBlackCard) {
            this.log('目标有帷幕，不能成为黑色锦囊目标', 'error');
            return { valid: false, reason: '目标有帷幕' };
        }

        return { valid: true, reason: '技能验证通过' };
    }

    getValidTargets(player, card) {
        this.log(`获取有效目标列表: 玩家=${player.name}, 卡牌=${card.name}`);
        const validTargets = [];

        for (const target of this.game.players) {
            if (target.isDead) continue;

            const validation = this.validateTarget(player, card, target);
            if (validation.valid) {
                validTargets.push(target);
            }
        }

        this.log(`找到 ${validTargets.length} 个有效目标`);
        return validTargets;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CardUsageValidator };
}