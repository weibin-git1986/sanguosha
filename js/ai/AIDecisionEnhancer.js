// AI决策增强模块
// 集成卡牌和技能使用合法性验证器

class AIDecisionEnhancer {
    constructor(player) {
        this.player = player;
        this.game = null;
        this.cardValidator = null;
        this.skillValidator = null;
        this.decisionLog = [];
    }

    setGame(game) {
        this.game = game;
        this.cardValidator = new CardUsageValidator(game);
        this.skillValidator = new SkillUsageValidator(game);
    }

    logDecision(message, type = 'info') {
        const timestamp = new Date().toISOString();
        const logEntry = { timestamp, message, type, player: this.player.name };
        this.decisionLog.push(logEntry);
        console.log(`[AI-Decision] [${this.player.name}] [${type.toUpperCase()}] ${message}`);
    }

    clearDecisionLog() {
        this.decisionLog = [];
    }

    getDecisionLog() {
        return [...this.decisionLog];
    }

    validateCardUse(card, target = null) {
        const startTime = performance.now();
        this.logDecision(`验证卡牌使用: ${card.name}${target ? ' -> ' + target.name : ''}`);

        const result = this.cardValidator.canUseCard(this.player, card, target);

        if (result.valid) {
            this.logDecision(`卡牌使用验证通过 (${result.duration.toFixed(2)}ms)`);
        } else {
            this.logDecision(`卡牌使用验证失败: ${result.reason} (${result.duration.toFixed(2)}ms)`, 'warn');
        }

        return result;
    }

    validateSkillUse(skill, target = null, context = {}) {
        const startTime = performance.now();
        this.logDecision(`验证技能使用: ${skill.name}${target ? ' -> ' + target.name : ''}`);

        const result = this.skillValidator.canUseSkill(this.player, skill, target, context);

        if (result.valid) {
            this.logDecision(`技能使用验证通过 (${result.duration.toFixed(2)}ms)`);
        } else {
            this.logDecision(`技能使用验证失败: ${result.reason} (${result.duration.toFixed(2)}ms)`, 'warn');
        }

        return result;
    }

    getValidCardTargets(card) {
        this.logDecision(`获取卡牌有效目标: ${card.name}`);
        const targets = this.cardValidator.getValidTargets(this.player, card);
        this.logDecision(`找到 ${targets.length} 个有效目标`);
        return targets;
    }

    getValidSkillTargets(skill) {
        this.logDecision(`获取技能有效目标: ${skill.name}`);
        const targets = this.skillValidator.getValidSkillTargets(this.player, skill);
        this.logDecision(`找到 ${targets.length} 个有效目标`);
        return targets;
    }

    checkTeamCooperationNeeds() {
        if (!this.game) return null;

        if (this.player.skillDecisionMaker) {
            this.player.skillDecisionMaker.setGame(this.game);
        }

        const teammates = this.game.players.filter(p =>
            !p.isDead &&
            p !== this.player &&
            this.isAlly(p)
        );

        for (const teammate of teammates) {
            if (teammate.judging && teammate.judging.length > 0) {
                const negativeTricks = teammate.judging.filter(c =>
                    c.key === 'lebusishu' ||
                    c.key === 'bingliang' ||
                    c.key === 'shandian'
                );

                if (negativeTricks.length > 0) {
                    const removeCards = this.player.hand.filter(c =>
                        c.key === 'shunshou' ||
                        c.key === 'guochai'
                    );

                    if (removeCards.length > 0) {
                        const card = removeCards[0];
                        this.logDecision(`发现队友${teammate.name}有负面延时锦囊，使用${card.name}移除`);

                        const validation = this.validateCardUse(card, teammate);
                        if (validation.valid) {
                            return { shouldUse: true, card, target: teammate, reason: 'removeNegativeTrick' };
                        }
                    }
                }
            }
        }

        const dyingTeammates = teammates.filter(p => p.hp <= 1 && p.hp < p.maxHp);
        if (dyingTeammates.length > 0) {
            const healCards = this.player.hand.filter(c => c.key === 'jiufa');

            if (healCards.length > 0) {
                const card = healCards[0];
                const target = dyingTeammates[0];

                const validation = this.validateCardUse(card, target);
                if (validation.valid) {
                    this.logDecision(`发现残血队友${target.name}，使用${card.name}治疗`);
                    return { shouldUse: true, card, target, reason: 'healTeammate' };
                }
            }
        }

        if (this.player.hp <= 1 && this.player.hp < this.player.maxHp) {
            const selfHealCards = this.player.hand.filter(c => c.key === 'tao');
            if (selfHealCards.length > 0) {
                const card = selfHealCards[0];
                const validation = this.validateCardUse(card, this.player);
                if (validation.valid) {
                    this.logDecision(`自己${this.player.name}血量危险，使用${card.name}自救`);
                    return { shouldUse: true, card, target: this.player, reason: 'selfHeal' };
                }
            }
        }

        return null;
    }

    isAlly(player) {
        if (!this.game) return false;
        return this.game.isTeammate(this.player, player);
    }

    selectBestCardAction(evaluation) {
        if (!this.game || !this.cardValidator) {
            return { shouldUse: false };
        }

        const startTime = performance.now();
        this.logDecision('开始选择最佳卡牌行动');

        const teamCooperationAction = this.checkTeamCooperationNeeds();
        if (teamCooperationAction) {
            this.logDecision(`团队协作优先: ${teamCooperationAction.card.name} -> ${teamCooperationAction.target.name}`);
            return teamCooperationAction;
        }

        const valueThreshold = this.player.getCardValueThreshold();
        const actions = [];

        for (const card of this.player.hand) {
            const value = this.player.advancedAI.evaluateCardValue(card, this.game, evaluation);
            actions.push({ card, value });
        }

        actions.sort((a, b) => b.value - a.value);

        for (const action of actions) {
            if (action.value < valueThreshold) continue;

            const card = action.card;
            const cardData = card.data || CARD_DATABASE[card.key];
            
            // 跳过响应类卡牌（如无懈可击），它们不能在出牌阶段主动使用
            if (cardData?.usageType === CARD_USAGE_TYPES.RESPONSE) {
                this.logDecision(`跳过响应类卡牌: ${card.name}`);
                continue;
            }
            
            this.logDecision(`评估卡牌: ${card.name} (价值=${action.value})`);

            const isAOECard = cardData?.usageType === CARD_USAGE_TYPES.AOE || cardData?.aoe === true;
            const needsTarget = !isAOECard && (cardData?.needTarget || cardData?.targetType !== CARD_TARGET_TYPES.SELF);

            if (needsTarget && card.type !== CARD_TYPES.EQUIP) {
                const validTargets = this.getValidCardTargets(card);
                if (validTargets.length === 0) {
                    this.logDecision(`卡牌 ${card.name} 没有有效目标，跳过`, 'warn');
                    continue;
                }

                // 铁索连环特殊处理：需要选择两个目标
                if (card.key === 'tiesuo') {
                    const targets = this.selectBestTargetsForTiesuo(card, validTargets, evaluation);
                    if (targets && targets.length > 0) {
                        this.logDecision(`选择卡牌行动: ${card.name} -> ${targets.map(p => p.name).join(', ')} (${(performance.now() - startTime).toFixed(2)}ms)`);
                        return { shouldUse: true, card, target: targets };
                    }
                } else {
                    const target = this.selectBestTargetForCard(card, validTargets, evaluation);
                    if (target) {
                        const validation = this.validateCardUse(card, target);
                        if (validation.valid) {
                            this.logDecision(`选择卡牌行动: ${card.name} -> ${target.name} (${(performance.now() - startTime).toFixed(2)}ms)`);
                            return { shouldUse: true, card, target };
                        }
                    }
                }
            } else {
                const validation = this.validateCardUse(card, null);
                if (validation.valid) {
                    this.logDecision(`选择卡牌行动: ${card.name} (${(performance.now() - startTime).toFixed(2)}ms)`);
                    return { shouldUse: true, card, target: null };
                }
            }
        }

        this.logDecision('没有找到合适的卡牌行动', 'warn');
        return { shouldUse: false };
    }

    selectBestTargetForCard(card, validTargets, evaluation) {
        const cardData = card.data || CARD_DATABASE[card.key];
        const effectCategory = cardData?.effectCategory;

        // 过滤掉盟友（治疗类卡牌除外）
        let sortedTargets = [...validTargets];
        const isHarmfulCard = effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
                              effectCategory === CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE ||
                              effectCategory === CARD_EFFECT_CATEGORIES.CONTROL ||
                              effectCategory === CARD_EFFECT_CATEGORIES.DELAY_TRICK;
        
        // 身份模式和2V2模式都需要过滤盟友
        if (isHarmfulCard && (this.game.gameMode === 'identity' || this.game.gameMode === '2v2')) {
            sortedTargets = sortedTargets.filter(p => !this.player.advancedAI.isAlly(this.game, p));
            if (sortedTargets.length === 0) {
                this.logDecision(`卡牌 ${card.name} 过滤盟友后没有有效目标`, 'warn');
                return null;
            }
        }

        if (effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
            effectCategory === CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE ||
            effectCategory === CARD_EFFECT_CATEGORIES.CONTROL ||
            effectCategory === CARD_EFFECT_CATEGORIES.DELAY_TRICK) {
            sortedTargets.sort((a, b) => {
                const threatA = this.player.advancedAI.calculateThreat(this.game, a);
                const threatB = this.player.advancedAI.calculateThreat(this.game, b);
                return threatB - threatA;
            });
        } else if (effectCategory === CARD_EFFECT_CATEGORIES.HEAL) {
            // 治疗类卡牌优先选择盟友或自己
            sortedTargets.sort((a, b) => {
                const aIsAlly = a === this.player || this.player.advancedAI.isAlly(this.game, a);
                const bIsAlly = b === this.player || this.player.advancedAI.isAlly(this.game, b);
                if (aIsAlly && !bIsAlly) return -1;
                if (bIsAlly && !aIsAlly) return 1;
                return (a.maxHp - a.hp) - (b.maxHp - b.hp);
            });
        }

        return sortedTargets[0];
    }

    // 铁索连环特殊目标选择：优先选择两个目标
    // 策略：敌人未连环→横置敌人；盟友已连环→重置盟友；单目标→重铸
    selectBestTargetsForTiesuo(card, validTargets, evaluation) {
        this.logDecision('铁索连环特殊处理：选择最佳目标组合');
        
        // 分离敌人和盟友
        const enemies = validTargets.filter(p => !this.player.advancedAI.isAlly(this.game, p));
        const allies = validTargets.filter(p => this.player.advancedAI.isAlly(this.game, p));
        
        // 策略1：优先横置未连环的敌人（需要属性伤害配合）
        const unchainedEnemies = enemies.filter(p => !p.chained);
        this.logDecision(`铁索连环策略1-未连环敌人: ${unchainedEnemies.map(p => p.name).join(', ')}`);
        
        if (unchainedEnemies.length >= 2) {
            // 按体力排序，优先选择体力较低的敌人（更容易击杀）
            unchainedEnemies.sort((a, b) => a.hp - b.hp);
            const target1 = unchainedEnemies[0];
            const target2 = unchainedEnemies[1];
            this.logDecision(`铁索连环策略1-横置双目标: ${target1.name}, ${target2.name}`);
            return [target1, target2];
        }
        
        // 策略2：重置已连环的盟友（保护队友）
        const chainedAllies = allies.filter(p => p.chained);
        this.logDecision(`铁索连环策略2-已连环盟友: ${chainedAllies.map(p => p.name).join(', ')}`);
        
        if (chainedAllies.length >= 2) {
            // 优先保护体力低的队友
            chainedAllies.sort((a, b) => a.hp - b.hp);
            const target1 = chainedAllies[0];
            const target2 = chainedAllies[1];
            this.logDecision(`铁索连环策略2-重置双目标: ${target1.name}, ${target2.name}`);
            return [target1, target2];
        }
        
        // 策略3：混合策略（1个敌人+1个盟友）
        if (unchainedEnemies.length === 1 && chainedAllies.length === 1) {
            const target1 = unchainedEnemies[0];
            const target2 = chainedAllies[0];
            this.logDecision(`铁索连环策略3-混合双目标: ${target1.name}(横置), ${target2.name}(重置)`);
            return [target1, target2];
        }
        
        // 单目标或没有目标，建议重铸
        const totalAvailable = unchainedEnemies.length + chainedAllies.length;
        this.logDecision(`铁索连环可用目标不足2个(共${totalAvailable}个)，建议重铸`, 'warn');
        return null;
    }

    selectBestSkillAction(evaluation, context = {}) {
        if (!this.game || !this.skillValidator) {
            return { shouldUse: false };
        }

        const startTime = performance.now();
        this.logDecision('开始选择最佳技能行动');

        const skillsToTry = this.player.getAvailableSkillsForAI();

        for (const skillInfo of skillsToTry) {
            const { skill, skillMeta } = skillInfo;

            if (skill.used >= (skill.limit || Infinity)) continue;

            this.logDecision(`评估技能: ${skill.name}`);

            const shouldUse = this.player.evaluateSkillUsage(skill, skillMeta, evaluation);
            if (!shouldUse) {
                this.logDecision(`技能 ${skill.name} 价值不足，跳过`, 'warn');
                continue;
            }

            const skillTargetType = skillMeta?.targetType;
            let target = null;

            if (skillTargetType !== SKILL_TARGET_TYPES.SELF) {
                const validTargets = this.getValidSkillTargets(skill);
                if (validTargets.length === 0) {
                    this.logDecision(`技能 ${skill.name} 没有有效目标，跳过`, 'warn');
                    continue;
                }
                target = this.selectBestTargetForSkill(skill, skillMeta, validTargets, evaluation);
            }

            const validation = this.validateSkillUse(skill, target, context);
            if (validation.valid) {
                this.logDecision(`选择技能行动: ${skill.name}${target ? ' -> ' + target.name : ''} (${(performance.now() - startTime).toFixed(2)}ms)`);
                return { shouldUse: true, skill, skillMeta, target };
            }
        }

        this.logDecision('没有找到合适的技能行动', 'warn');
        return { shouldUse: false };
    }

    selectBestTargetForSkill(skill, skillMeta, validTargets, evaluation) {
        const effectCategory = skillMeta?.effectCategory;

        // 过滤掉盟友（增益类技能除外）
        let sortedTargets = [...validTargets];
        const isHarmfulSkill = effectCategory === SKILL_EFFECT_CATEGORIES.DAMAGE_DIRECT ||
                               effectCategory === SKILL_EFFECT_CATEGORIES.DAMAGE_ELEMENTAL ||
                               effectCategory === SKILL_EFFECT_CATEGORIES.DEBUFF_CARD ||
                               effectCategory === SKILL_EFFECT_CATEGORIES.DEBUFF_CONTROL;
        
        // 身份模式和2V2模式都需要过滤盟友
        if (isHarmfulSkill && (this.game.gameMode === 'identity' || this.game.gameMode === '2v2')) {
            sortedTargets = sortedTargets.filter(p => !this.player.advancedAI.isAlly(this.game, p));
            if (sortedTargets.length === 0) {
                this.logDecision(`技能 ${skill.name} 过滤盟友后没有有效目标`, 'warn');
                return null;
            }
        }

        if (effectCategory === SKILL_EFFECT_CATEGORIES.DAMAGE_DIRECT ||
            effectCategory === SKILL_EFFECT_CATEGORIES.DAMAGE_ELEMENTAL ||
            effectCategory === SKILL_EFFECT_CATEGORIES.DEBUFF_CARD ||
            effectCategory === SKILL_EFFECT_CATEGORIES.DEBUFF_CONTROL) {
            sortedTargets.sort((a, b) => {
                const threatA = this.player.advancedAI.calculateThreat(this.game, a);
                const threatB = this.player.advancedAI.calculateThreat(this.game, b);
                return threatB - threatA;
            });
        } else if (effectCategory === SKILL_EFFECT_CATEGORIES.BUFF_HP ||
                   effectCategory === SKILL_EFFECT_CATEGORIES.BUFF_CARD) {
            // 增益类技能优先选择盟友或自己
            sortedTargets.sort((a, b) => {
                const aIsAlly = a === this.player || this.player.advancedAI.isAlly(this.game, a);
                const bIsAlly = b === this.player || this.player.advancedAI.isAlly(this.game, b);
                if (aIsAlly && !bIsAlly) return -1;
                if (bIsAlly && !aIsAlly) return 1;
                return (a.maxHp - a.hp) - (b.maxHp - b.hp);
            });
        }

        return sortedTargets[0];
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AIDecisionEnhancer };
}
