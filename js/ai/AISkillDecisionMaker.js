// AI技能决策系统 - 敌友区分技能使用策略
// 版本: 1.0

class AISkillDecisionMaker {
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
        const logMessage = `[${timestamp}] [AI:${this.player.name}] [SKILL:${level}] ${message}`;
        this.decisionLog.push(logMessage);
        console.log(logMessage);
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

    evaluateSkillUse(skill, context = {}) {
        const skillId = skill.id || skill;
        const skillInfo = this.getSkillInfo(skillId);

        if (!skillInfo) {
            return { shouldUse: false, priority: 0, reason: 'unknownSkill' };
        }

        let priority = 50;
        let reason = '';

        switch (skillInfo.category) {
            case 'DAMAGE_TO_ENEMY':
                priority = this.evaluateDamageToEnemySkill(skill, context);
                reason = '对敌伤害技能';
                break;
            case 'HEAL_ALLY':
                priority = this.evaluateHealAllySkill(skill, context);
                reason = '治疗队友技能';
                break;
            case 'UTILITY':
                priority = this.evaluateUtilitySkill(skill, context);
                reason = '功能技能';
                break;
            case 'COUNTER':
                priority = this.evaluateCounterSkill(skill, context);
                reason = '反制技能';
                break;
            case 'DRAW':
                priority = this.evaluateDrawSkill(skill, context);
                reason = '摸牌技能';
                break;
            default:
                priority = 50;
                reason = '通用技能';
        }

        this.log('DEBUG', `技能评估: ${skillId}, 优先级=${priority}, 原因=${reason}`);

        return {
            shouldUse: priority >= this.getSkillThreshold(skillId),
            priority,
            reason,
            skillId
        };
    }

    getSkillInfo(skillId) {
        const skillMap = {
            rende: { category: 'HEAL_ALLY', basePriority: 70, targetType: 'ally' },
            jijiang: { category: 'DAMAGE_TO_ENEMY', basePriority: 85, targetType: 'enemy' },
            wusheng: { category: 'DAMAGE_TO_ENEMY', basePriority: 60, targetType: 'enemy' },
            paoxiao: { category: 'DAMAGE_TO_ENEMY', basePriority: 75, targetType: 'enemy' },
            longdan: { category: 'DAMAGE_TO_ENEMY', basePriority: 70, targetType: 'enemy' },
            jianxiong: { category: 'DRAW', basePriority: 65, targetType: 'self' },
            hujia: { category: 'COUNTER', basePriority: 80, targetType: 'ally' },
            tuxi: { category: 'DRAW', basePriority: 75, targetType: 'enemy' },
            yingzi: { category: 'DRAW', basePriority: 70, targetType: 'self' },
            zhiheng: { category: 'DRAW', basePriority: 80, targetType: 'self' },
            fanjian: { category: 'DAMAGE_TO_ENEMY', basePriority: 75, targetType: 'enemy' },
            guicai: { category: 'COUNTER', basePriority: 60, targetType: 'self' },
            tiandu: { category: 'DRAW', basePriority: 55, targetType: 'self' },
           guanxing: { category: 'UTILITY', basePriority: 75, targetType: 'self' },
            biyue: { category: 'DRAW', basePriority: 60, targetType: 'self' },
            fankui: { category: 'DAMAGE_TO_ENEMY', basePriority: 65, targetType: 'enemy' },
            ganglie: { category: 'DAMAGE_TO_ENEMY', basePriority: 70, targetType: 'enemy' },
            yiji: { category: 'HEAL_ALLY', basePriority: 70, targetType: 'ally' },
            leiji: { category: 'DAMAGE_TO_ENEMY', basePriority: 75, targetType: 'enemy' },
            guidao: { category: 'COUNTER', basePriority: 70, targetType: 'self' },
            huangtian: { category: 'DAMAGE_TO_ENEMY', basePriority: 80, targetType: 'enemy' },
            kongcheng: { category: 'UTILITY', basePriority: 50, targetType: 'self' },
            wushuang: { category: 'DAMAGE_TO_ENEMY', basePriority: 85, targetType: 'enemy' },
            mashu: { category: 'UTILITY', basePriority: 55, targetType: 'self' },
            tieji: { category: 'DAMAGE_TO_ENEMY', basePriority: 70, targetType: 'enemy' },
            luoyi: { category: 'DAMAGE_TO_ENEMY', basePriority: 75, targetType: 'enemy' },
            qianxun: { category: 'COUNTER', basePriority: 60, targetType: 'self' },
            lianying: { category: 'DRAW', basePriority: 65, targetType: 'self' },
            kurou: { category: 'DRAW', basePriority: 55, targetType: 'self' },
            guose: { category: 'UTILITY', basePriority: 60, targetType: 'self' },
            liuli: { category: 'COUNTER', basePriority: 65, targetType: 'ally' },
            qingnang: { category: 'HEAL_ALLY', basePriority: 75, targetType: 'ally' },
            jijiu: { category: 'HEAL_ALLY', basePriority: 70, targetType: 'ally' },
            niepan: { category: 'HEAL_ALLY', basePriority: 90, targetType: 'self' },
            duanchang: { category: 'DAMAGE_TO_ENEMY', basePriority: 70, targetType: 'enemy' },
           fangzhu: { category: 'DAMAGE_TO_ENEMY', basePriority: 65, targetType: 'enemy' },
            jiushi: { category: 'DAMAGE_TO_ENEMY', basePriority: 80, targetType: 'enemy' },
            tianyi: { category: 'DRAW', basePriority: 70, targetType: 'self' },
            xiaoji: { category: 'DRAW', basePriority: 65, targetType: 'self' },
            jingce: { category: 'DAMAGE_TO_ENEMY', basePriority: 75, targetType: 'enemy' },
            qianxi: { category: 'DAMAGE_TO_ENEMY', basePriority: 70, targetType: 'enemy' },
            jiuyuan: { category: 'HEAL_ALLY', basePriority: 75, targetType: 'ally' },
            mengjin: { category: 'DAMAGE_TO_ENEMY', basePriority: 70, targetType: 'enemy' },
            juece: { category: 'DAMAGE_TO_ENEMY', basePriority: 80, targetType: 'enemy' },
            mieji: { category: 'DAMAGE_TO_ENEMY', basePriority: 85, targetType: 'enemy' },
            luanwu: { category: 'DAMAGE_TO_ENEMY', basePriority: 75, targetType: 'enemy' },
            simayi: { category: 'COUNTER', basePriority: 70, targetType: 'self' },
            xunlei: { category: 'DAMAGE_TO_ENEMY', basePriority: 75, targetType: 'enemy' },
            fuji: { category: 'DAMAGE_TO_ENEMY', basePriority: 70, targetType: 'enemy' }
        };

        return skillMap[skillId] || null;
    }

    getSkillThreshold(skillId) {
        const thresholds = {
            jijiang: 50,
            wusheng: 40,
            paoxiao: 45,
            longdan: 45,
            tuxi: 50,
            zhiheng: 45,
            fanjian: 45,
            niepan: 30,
            juece: 35,
            mieji: 30,
            luanwu: 50
        };
        return thresholds[skillId] || 50;
    }

    evaluateDamageToEnemySkill(skill, context) {
        let priority = 70;
        const skillId = skill.id || skill;

        const enemies = this.game ? this.game.players.filter(p =>
            !p.isDead && p !== this.player && this.isEnemy(p)
        ) : [];

        if (enemies.length === 0) {
            return 10;
        }

        if (skillId === 'paoxiao' || skillId === 'wushuang') {
            if (this.player.hand.some(c => c.key === 'sha')) {
                priority += 20;
            } else {
                priority -= 30;
            }
        }

        if (skillId === 'jijiang' || skillId === 'huangtian') {
            const hasSha = this.player.hand.some(c => c.key === 'sha');
            priority = hasSha ? 85 : 20;
        }

        if (skillId === 'fankui' || skillId === 'ganglie') {
            const enemiesWithCards = enemies.filter(p => p.hand.length > 0);
            if (enemiesWithCards.length > 0) {
                priority += 15;
            }
        }

        if (skillId === 'leiji') {
            const hasJiu = this.player.hand.some(c => c.key === 'jiu');
            const hasSha = this.player.hand.some(c => c.key === 'sha');
            if (hasJiu || hasSha) {
                priority += 20;
            } else {
                priority -= 20;
            }
        }

        if (context.damage) {
            priority += context.damage * 10;
        }

        return Math.min(priority, 95);
    }

    evaluateHealAllySkill(skill, context) {
        let priority = 70;
        const skillId = skill.id || skill;

        const allies = this.game ? this.game.players.filter(p =>
            !p.isDead && p !== this.player && this.isAlly(p)
        ) : [];

        const lowHpAllies = allies.filter(p => p.hp <= 2);

        if (lowHpAllies.length > 0) {
            priority += 25;
        }

        if (skillId === 'yiji') {
            if (this.player.hp <= 2) {
                priority -= 20;
            } else {
                priority += 15;
            }
        }

        if (skillId === 'qingnang') {
            const dyingAllies = allies.filter(p => p.hp === 1);
            if (dyingAllies.length > 0) {
                priority += 30;
            }
        }

        if (skillId === 'rende') {
            const cardCount = this.player.hand.length;
            if (cardCount <= 2) {
                priority -= 30;
            } else if (cardCount >= 5) {
                priority += 20;
            }
        }

        if (context.target && context.target.hp <= 1) {
            priority += 25;
        }

        return Math.min(priority, 95);
    }

    evaluateUtilitySkill(skill, context) {
        let priority = 50;
        const skillId = skill.id || skill;

        if (skillId === 'guanxing') {
            if (this.player.isMyTurn()) {
                priority = 75;
            } else {
                priority = 20;
            }
        }

        if (skillId === 'kongcheng') {
            if (this.player.hand.length === 0) {
                priority = 80;
            } else {
                priority = 30;
            }
        }

        if (skillId === 'biyue') {
            if (this.player.isMyTurn()) {
                priority = 60;
            } else {
                priority = 15;
            }
        }

        return Math.min(priority, 85);
    }

    evaluateCounterSkill(skill, context) {
        let priority = 55;
        const skillId = skill.id || skill;

        if (skillId === 'qianxun') {
            const hasNegativeTricks = this.game ? this.game.players.some(p =>
                !p.isDead && p !== this.player &&
                p.judging && p.judging.some(c =>
                    c.key === 'lebusishu' || c.key === 'bingliang'
                )
            ) : false;
            priority = hasNegativeTricks ? 75 : 30;
        }

        if (skillId === 'guidao') {
            if (context.judgeCard && context.judgeCard.isBlack) {
                priority += 30;
            }
        }

        if (skillId === 'hujia') {
            const needsShan = this.game ? this.game.players.some(p =>
                !p.isDead && p !== this.player &&
                this.isAlly(p) &&
                p.hand && p.hand.some(c => c.key === 'shan')
            ) : false;
            priority = needsShan ? 80 : 25;
        }

        return Math.min(priority, 90);
    }

    evaluateDrawSkill(skill, context) {
        let priority = 55;
        const skillId = skill.id || skill;

        if (skillId === 'tuxi') {
            const enemies = this.game ? this.game.players.filter(p =>
                !p.isDead && p !== this.player && this.isEnemy(p) &&
                p.hand && p.hand.length > 0
            ) : [];
            priority = Math.min(enemies.length * 15 + 50, 85);
        }

        if (skillId === 'zhiheng') {
            const cardCount = this.player.hand.length;
            priority = Math.min(cardCount * 8 + 40, 85);
        }

        if (skillId === 'yingzi') {
            priority = 70;
        }

        if (skillId === 'jianxiong') {
            if (context.damagedCard) {
                priority = 80;
            } else {
                priority = 40;
            }
        }

        if (skillId === 'tiandu') {
            if (context.judgeCard) {
                priority = 75;
            } else {
                priority = 35;
            }
        }

        return Math.min(priority, 90);
    }

    shouldUseSkillNow(skill) {
        const skillId = skill.id || skill;
        const context = {};

        if (skillId === 'guanxing') {
            context.phase = 'judge';
        } else if (skillId === 'biyue') {
            context.phase = 'end';
        } else if (skillId === 'yingzi') {
            context.phase = 'draw';
        }

        return this.evaluateSkillUse(skill, context);
    }

    getBestSkillTarget(skill) {
        if (!this.game) return null;
        const skillId = skill.id || skill;
        const skillInfo = this.getSkillInfo(skillId);

        if (!skillInfo) return null;

        if (skillInfo.targetType === 'ally') {
            const allies = this.game.players.filter(p =>
                !p.isDead && p !== this.player && this.isAlly(p)
            );
            allies.sort((a, b) => a.hp - b.hp);
            return allies[0] || null;
        } else if (skillInfo.targetType === 'enemy') {
            const enemies = this.game.players.filter(p =>
                !p.isDead && p !== this.player && this.isEnemy(p)
            );
            enemies.sort((a, b) => a.hp - b.hp);
            return enemies[0] || null;
        }

        return null;
    }

    selectBestSkillToUse(availableSkills) {
        if (!availableSkills || availableSkills.length === 0) {
            return null;
        }

        let bestSkill = null;
        let bestPriority = 0;

        for (const skill of availableSkills) {
            const evaluation = this.evaluateSkillUse(skill);
            if (evaluation.shouldUse && evaluation.priority > bestPriority) {
                bestPriority = evaluation.priority;
                bestSkill = skill;
            }
        }

        if (bestSkill) {
            this.log('INFO', `选择最佳技能: ${bestSkill.id || bestSkill}, 优先级=${bestPriority}`);
        }

        return bestSkill;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AISkillDecisionMaker };
}

if (typeof window !== 'undefined') {
    window.AISkillDecisionMaker = AISkillDecisionMaker;
}
