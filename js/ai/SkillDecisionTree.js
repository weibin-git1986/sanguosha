class SkillDecisionTree {
    constructor(player) {
        this.player = player;
        this.skillManager = null;
    }
    
    setSkillManager(manager) {
        this.skillManager = manager;
    }

    makeDecision(context) {
        const phase = this.determineGamePhase(context);
        const availableSkills = this.getAvailableSkills(context, phase);
        
        if (availableSkills.length === 0) {
            return null;
        }

        const evaluations = [];
        for (const skillData of availableSkills) {
            const skillType = this.determineSkillType(skillData.skill);
            
            if (skillType.needsDecision === false && skillType.autoExecute) {
                evaluations.push({
                    skill: skillData.skill,
                    target: null,
                    evaluation: { netValue: Infinity, autoExecute: true }
                });
                continue;
            }

            const effectCategory = this.classifySkillEffect(skillData.skill);
            const targets = this.selectTargets(skillData, effectCategory, context);
            
            for (const target of targets) {
                const evaluation = this.evaluateSkillValue(skillData.skill, target, context);
                evaluations.push({
                    skill: skillData.skill,
                    target: target,
                    evaluation: evaluation
                });
            }
        }

        evaluations.sort((a, b) => b.evaluation.netValue - a.evaluation.netValue);
        return evaluations[0] || null;
    }

    determineGamePhase(context) {
        if (context.game.currentPlayer === this.player) {
            return {
                phase: 'turn',
                subPhase: context.game.phase,
                availableActions: this.getAvailableActions(context)
            };
        } else {
            return {
                phase: 'outOfTurn',
                triggerType: context.trigger?.type || 'none',
                availableResponses: this.getAvailableResponses(context)
            };
        }
    }

    getAvailableSkills(context, phase) {
        const skills = [];
        const playerSkills = this.player.skills || [];
        
        for (const skill of playerSkills) {
            const skillMeta = this.getSkillMetadata(skill);
            if (skillMeta && this.canTriggerSkill(skillMeta, phase, context)) {
                skills.push({ skill, skillMeta });
            }
        }
        
        return skills;
    }

    getSkillMetadata(skill) {
        if (this.skillManager) {
            const skillId = this.skillManager.getSkillId(skill.name);
            return SKILL_DATABASE[skillId] || null;
        }
        const skillId = this.getSkillId(skill.name);
        return SKILL_DATABASE[skillId] || null;
    }

    getSkillId(skillName) {
        if (this.skillManager) {
            return this.skillManager.getSkillId(skillName);
        }
        const nameToId = {
            '仁德': 'rende', '激将': 'jijiang', '武圣': 'wusheng', '咆哮': 'paoxiao',
            '龙胆': 'longdan', '奸雄': 'jianxiong', '护驾': 'hujia', '反馈': 'fankui',
            '鬼才': 'guicai', '制衡': 'zhiheng', '救援': 'jiuyuan', '英姿': 'yingzi',
            '反间': 'fanjian', '无双': 'wushuang', '离间': 'lijian', '闭月': 'biyue',
            '观星': 'guanxing', '空城': 'kongcheng', '集智': 'jizhi', '奇才': 'qicai',
            '马术': 'mashu', '铁骑': 'tieji', '裸衣': 'luoyi', '天妒': 'tiandu',
            '遗计': 'yiji', '刚烈': 'ganglie', '突袭': 'tuxi', '谦逊': 'qianxun',
            '连营': 'lianying', '奇袭': 'qixi', '苦肉': 'kurou', '国色': 'guose',
            '流离': 'liuli', '青囊': 'qingnang', '急救': 'jijiu', '雷击': 'leiji',
            '鬼道': 'guidao', '黄天': 'huangtian', '乱击': 'luanji', '悲歌': 'beige',
            '断肠': 'duanchang', '行殇': 'hangshang', '放逐': 'fangzhu', '颂威': 'songwei',
            '落英': 'luoying', '酒诗': 'jiushi', '天义': 'tianyi'
        };
        return nameToId[skillName] || skillName.toLowerCase();
    }

    canTriggerSkill(skillMeta, phase, context) {
        // 使用共享的 TriggerConfig 进行 trigger 条件评估
        if (window.TriggerConfig && window.TriggerConfig.evaluateTriggerCondition) {
            return window.TriggerConfig.evaluateTriggerCondition(skillMeta.trigger, phase);
        }
        // 降级：如果 TriggerConfig 未加载，使用内联后备逻辑
        const fallbackMap = {
            'phaseUse': phase.phase === 'turn' && phase.subPhase === 'play',
            'drawPhase': phase.phase === 'turn' && phase.subPhase === 'draw',
            'startPhase': phase.phase === 'turn' && phase.subPhase === 'start',
            'endPhase': phase.phase === 'turn' && phase.subPhase === 'end',
            'afterDamage': phase.triggerType === 'damage',
            'beforeJudge': phase.triggerType === 'judge',
            'afterJudge': phase.triggerType === 'judge',
            'cardConvert': true,
            'cardTarget': phase.triggerType === 'target',
            'cardEffect': phase.triggerType === 'effect',
            'becomeTarget': phase.triggerType === 'becomeTarget',
            'needShan': phase.triggerType === 'needShan',
            'needJiu': phase.triggerType === 'needJiu',
            'useShan': phase.triggerType === 'useShan',
            'useTrick': phase.triggerType === 'useTrick',
            'loseLastHand': phase.triggerType === 'loseLastHand',
            'death': phase.triggerType === 'death',
            'otherDeath': phase.triggerType === 'otherDeath',
            'lord': phase.phase === 'turn',
            'distanceBonus': true,
            'distanceLimit': true,
            'shaLimit': phase.phase === 'turn',
            'afterTarget': phase.triggerType === 'afterTarget',
            'healBonus': phase.triggerType === 'heal',
            'discardCard': phase.triggerType === 'discard'
        };
        return fallbackMap[skillMeta.trigger] || false;
    }

    determineSkillType(skill) {
        const typeConfig = {
            active: { needsDecision: true, decisionFactors: ['cost', 'benefit', 'timing'], priority: 2 },
            passive: { needsDecision: true, decisionFactors: ['trigger', 'benefit', 'risk'], priority: 3 },
            locked: { needsDecision: false, autoExecute: true, priority: 1 },
            limited: { needsDecision: true, oneTimeOnly: true, decisionFactors: ['timing', 'gamePhase', 'value'], priority: 4 },
            awaken: { needsDecision: false, autoExecute: true, transforms: true, priority: 1 },
            lord: { needsDecision: true, requiresLord: true, dependsOnOthers: true, priority: 3 }
        };
        const skillMeta = this.getSkillMetadata(skill);
        const skillType = skillMeta?.type || skill.type || 'passive';
        return typeConfig[skillType] || typeConfig.passive;
    }

    classifySkillEffect(skill) {
        const skillMeta = this.getSkillMetadata(skill);
        return skillMeta?.effectCategory || SKILL_EFFECT_CATEGORIES.NEUTRAL_UTILITY;
    }

    selectTargets(skillData, effectCategory, context) {
        const skillMeta = skillData.skillMeta;
        const targetType = skillMeta?.targetType || SKILL_TARGET_TYPES.SELF;
        const candidates = context.others?.filter(p => !p.player.isDead) || [];
        
        if (targetType === SKILL_TARGET_TYPES.SELF) {
            return [this.player];
        }
        
        if (targetType === SKILL_TARGET_TYPES.ALLY) {
            const allies = candidates.filter(p => this.isAlly(p.player, context));
            return allies.length > 0 ? allies.map(p => p.player) : [this.player];
        }
        
        if (targetType === SKILL_TARGET_TYPES.ENEMY) {
            const enemies = candidates.filter(p => this.isEnemy(p.player, context));
            return enemies.length > 0 ? enemies.map(p => p.player) : [];
        }
        
        if (targetType === SKILL_TARGET_TYPES.ALL) {
            return candidates.map(p => p.player);
        }
        
        if (targetType === SKILL_TARGET_TYPES.ANY) {
            return candidates.map(p => p.player);
        }
        
        return [this.player];
    }

    isAlly(otherPlayer, context) {
        return Utils.isIdentityAlly(this.player, otherPlayer, this.game);
    }

    isEnemy(otherPlayer, context) {
        const myRole = this.player.role;
        const otherRole = otherPlayer.role;
        
        if (myRole === 'lord' || myRole === 'loyalist') {
            return otherRole === 'rebel' || otherRole === 'traitor';
        } else if (myRole === 'rebel') {
            return otherRole === 'lord' || otherRole === 'loyalist';
        } else if (myRole === 'traitor') {
            // 内奸需要先消灭反贼和忠臣，再与主公单挑
            const aliveCount = this.game.players.filter(p => !p.isDead).length;
            if (aliveCount <= 2) {
                // 进入单挑阶段，主公是敌人
                return otherRole === 'lord';
            }
            // 游戏前期：除主公外皆为敌人
            return otherRole !== 'lord';
        }
        return false;
    }

    evaluateSkillValue(skill, target, context) {
        const skillMeta = this.getSkillMetadata(skill);
        if (!skillMeta) {
            return { netValue: 0, shouldUse: false };
        }

        const baseValue = skillMeta.baseValue || 50;
        const identityMultiplier = this.getIdentityMultiplier(skillMeta);
        const situationMultiplier = this.getSituationMultiplier(context);
        const riskValue = this.evaluateRisk(skill, target, context, skillMeta);
        
        const netValue = (baseValue * identityMultiplier * situationMultiplier) - riskValue;
        
        return {
            baseValue,
            identityMultiplier,
            situationMultiplier,
            riskValue,
            netValue,
            shouldUse: netValue > 0
        };
    }

    getIdentityMultiplier(skillMeta) {
        const role = this.player.role;
        const multipliers = skillMeta.identityMultipliers || {
            lord: 1.0, loyalist: 1.0, rebel: 1.0, traitor: 1.0
        };
        return multipliers[role] || 1.0;
    }

    getSituationMultiplier(context) {
        const hp = this.player.hp;
        const maxHp = this.player.maxHp;
        const handCount = this.player.hand?.length || 0;
        
        let multiplier = 1.0;
        
        if (hp <= 1) {
            multiplier *= 1.5;
        } else if (hp <= 2) {
            multiplier *= 1.2;
        }
        
        if (handCount < 2) {
            multiplier *= 1.3;
        }
        
        return multiplier;
    }

    evaluateRisk(skill, target, context, skillMeta) {
        let risk = 0;
        
        if (skillMeta.selfHarm) {
            risk += 30;
        }
        
        if (skillMeta.riskLevel) {
            risk += skillMeta.riskLevel * 10;
        }
        
        if (target && this.isAlly(target, context)) {
            const effectCategory = skillMeta.effectCategory;
            if (effectCategory?.startsWith('DAMAGE') || effectCategory?.startsWith('DEBUFF')) {
                risk += 50;
            }
        }
        
        return risk;
    }

    getAvailableActions(context) {
        return ['useCard', 'useSkill', 'equip', 'endPhase'];
    }

    getAvailableResponses(context) {
        return ['respondCard', 'useSkill'];
    }

    predictChainReactions(skill, target, context) {
        const chains = [];
        const skillMeta = this.getSkillMetadata(skill);
        
        if (skillMeta?.effectCategory?.includes('DAMAGE') && target) {
            if (target.skills?.some(s => s.name === '刚烈')) {
                chains.push({
                    type: 'SKILL_TRIGGER',
                    skill: '刚烈',
                    probability: 0.75,
                    potentialDamage: 1,
                    potentialCost: 2
                });
            }
            
            if (target.skills?.some(s => s.name === '反馈')) {
                chains.push({
                    type: 'SKILL_TRIGGER',
                    skill: '反馈',
                    probability: 1.0,
                    potentialLoss: 'random_card'
                });
            }
            
            if (target.skills?.some(s => s.name === '遗计')) {
                chains.push({
                    type: 'SKILL_TRIGGER',
                    skill: '遗计',
                    probability: 1.0,
                    benefit: 'target_draws_2'
                });
            }
            
            if (target.skills?.some(s => s.name === '奸雄')) {
                chains.push({
                    type: 'SKILL_TRIGGER',
                    skill: '奸雄',
                    probability: 1.0,
                    benefit: 'target_gets_card'
                });
            }
        }
        
        return chains;
    }

    evaluateResourceBalance(skill, context) {
        const skillMeta = this.getSkillMetadata(skill);
        if (!skillMeta) return { netBenefit: 0, shouldProceed: false };
        
        const cost = this.calculateSkillCost(skillMeta, context);
        const benefit = skillMeta.baseValue || 50;
        const opportunityCost = this.calculateOpportunityCost(skillMeta, context);
        
        const netBenefit = benefit - cost - opportunityCost;
        const resourceAdequacy = this.checkResourceAdequacy(skillMeta, context);
        
        return {
            cost,
            benefit,
            opportunityCost,
            netBenefit,
            resourceAdequacy,
            shouldProceed: netBenefit > 0 && resourceAdequacy
        };
    }

    calculateSkillCost(skillMeta, context) {
        let cost = 0;
        
        if (skillMeta.selfHarm) {
            cost += 40;
        }
        
        if (skillMeta.riskLevel) {
            cost += skillMeta.riskLevel * 8;
        }
        
        if (skillMeta.type === SKILL_TYPES.LIMITED) {
            cost += 30;
        }
        
        return cost;
    }

    calculateOpportunityCost(skillMeta, context) {
        let cost = 0;
        
        const handCount = this.player.hand?.length || 0;
        if (handCount <= 2) {
            cost += 15;
        }
        
        const hp = this.player.hp;
        if (hp <= 2) {
            cost += 20;
        }
        
        return cost;
    }

    checkResourceAdequacy(skillMeta, context) {
        if (skillMeta.selfHarm && this.player.hp <= 1) {
            return false;
        }
        
        return true;
    }

    calculateNeedScore(player, skillMeta) {
        let score = 0;
        
        if (skillMeta?.effectCategory === SKILL_EFFECT_CATEGORIES.BUFF_HP) {
            score += (player.maxHp - player.hp) * 20;
        }
        
        if (skillMeta?.effectCategory === SKILL_EFFECT_CATEGORIES.BUFF_CARD) {
            score += Math.max(0, 3 - (player.hand?.length || 0)) * 15;
        }
        
        if (skillMeta?.effectCategory === SKILL_EFFECT_CATEGORIES.BUFF_DEFENSE) {
            score += player.hp <= 2 ? 30 : 10;
        }
        
        return score;
    }

    calculateVulnerability(player) {
        let vulnerability = 0;
        
        vulnerability += (player.maxHp - player.hp) * 15;
        vulnerability -= (player.hand?.length || 0) * 5;
        if (player.equips?.armor) vulnerability -= 10;
        
        return Math.max(0, vulnerability);
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SkillDecisionTree };
}
