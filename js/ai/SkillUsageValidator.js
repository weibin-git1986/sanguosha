// 统一技能使用合法性判定模块
// 确保AI和人类玩家使用完全一致的技能使用限制机制

class SkillUsageValidator extends BaseValidator {
    constructor(game) {
        super(game);
    }

    canUseSkill(player, skill, target = null, context = {}) {
        const startTime = performance.now();
        this.clearLog();
        this.log(`开始判定技能使用合法性: 玩家=${player.name}, 技能=${skill.name}`);

        try {
            if (!player || !skill) {
                this.log('玩家或技能为空', 'error');
                return { valid: false, reason: '玩家或技能为空', duration: performance.now() - startTime };
            }

            if (player.isDead) {
                this.log('玩家已死亡', 'error');
                return { valid: false, reason: '玩家已死亡', duration: performance.now() - startTime };
            }

            const hasSkill = player.skills.some(s => s.name === skill.name);
            if (!hasSkill) {
                this.log('玩家没有该技能', 'error');
                return { valid: false, reason: '玩家没有该技能', duration: performance.now() - startTime };
            }

            if (player.isDualHeroMode && !player.canUseSkill(skill)) {
                const heroInfo = player.heroes.find(h => h.key === skill.heroKey);
                if (heroInfo && heroInfo.slot === HERO_SLOT.SECONDARY && heroInfo.status === HERO_STATUS.HIDDEN) {
                    if (this.game && player.isAI) {
                        const shouldReveal = this.game.aiShouldRevealSecondaryHero(player);
                        if (shouldReveal) {
                            // canUseSkill 为同步判定函数（84 处调用，不宜改 async）
                            // 此处紧急亮将走 fire-and-forget：状态变更（player.revealHero）在 revealSecondaryHero 内同步完成，
                            // 动画异步播放。AI 后续动作受 aiActionDelay 节流，动画大致能在下一动作前完成。
                            const revealPromise = this.game.revealSecondaryHero(player.id, true);
                            revealPromise.catch(err => console.warn('[SkillUsageValidator] 紧急亮将动画失败:', err));
                            // 同步检查亮将状态（revealSecondaryHero 内 player.revealHero 已同步执行）
                            const revealed = heroInfo.status === HERO_STATUS.REVEALED;
                            if (revealed && player.canUseSkill(skill)) {
                                this.log('副将登场并触发技能', 'success');
                            } else {
                                return { valid: false, reason: '武将登场失败，无法使用技能', duration: performance.now() - startTime };
                            }
                        } else {
                            return { valid: false, reason: 'AI选择不登场，无法使用技能', duration: performance.now() - startTime };
                        }
                    } else {
                        return { valid: false, reason: '副将未登场，需要询问是否登场', needReveal: true, heroInfo, duration: performance.now() - startTime };
                    }
                } else {
                    this.log('武将尚未登场，无法使用技能', 'error');
                    return { valid: false, reason: '武将尚未登场，无法使用技能', duration: performance.now() - startTime };
                }
            }

            const skillType = skill.type;
            const trigger = skill.trigger;
            const currentPhase = context.phase || this.game.phase;

            this.log(`技能属性: type=${skillType}, trigger=${trigger}, currentPhase=${currentPhase}`);

            if (skillType === SKILL_TYPES.LIMITED) {
                if (skill.used >= (skill.limit || 1)) {
                    this.log('限定技已使用过', 'error');
                    return { valid: false, reason: '限定技已使用过', duration: performance.now() - startTime };
                }
            }

            if (skillType === SKILL_TYPES.AWAKEN) {
                if (skill.awoken) {
                    this.log('觉醒技已觉醒', 'error');
                    return { valid: false, reason: '觉醒技已觉醒', duration: performance.now() - startTime };
                }
            }

            if (skill.isLordSkill && player.role !== 'lord') {
                this.log('不是主公，不能使用主公技', 'error');
                return { valid: false, reason: '不是主公，不能使用主公技', duration: performance.now() - startTime };
            }

            if (!this.validateTiming(trigger, currentPhase, context)) {
                this.log('技能时机不符合', 'error');
                return { valid: false, reason: '技能时机不符合', duration: performance.now() - startTime };
            }

            if (target !== null) {
                const targetValid = this.validateSkillTarget(player, skill, target);
                if (!targetValid.valid) {
                    return { ...targetValid, duration: performance.now() - startTime };
                }
            }

            if (!this.validateSkillConditions(player, skill, context)) {
                this.log('技能条件不满足', 'error');
                return { valid: false, reason: '技能条件不满足', duration: performance.now() - startTime };
            }

            this.log('技能使用合法性判定通过');
            return { valid: true, reason: '合法', duration: performance.now() - startTime };
        } catch (error) {
            this.log(`判定过程出错: ${error.message}`, 'error');
            return { valid: false, reason: `判定错误: ${error.message}`, duration: performance.now() - startTime };
        }
    }

    validateTiming(trigger, currentPhase, context) {
        this.log(`验证技能时机: trigger=${trigger}, currentPhase=${currentPhase}`);

        switch (trigger) {
            case 'phaseUse':
                return currentPhase === 'play';

            case 'drawPhase':
                return currentPhase === 'draw';

            case 'discardPhase':
                return currentPhase === 'discard';

            case 'afterDamage':
                return context.triggerType === 'afterDamage';

            case 'beforeJudge':
                return context.triggerType === 'beforeJudge';

            case 'afterJudge':
                return context.triggerType === 'afterJudge';

            case 'cardConvert':
                return context.triggerType === 'cardConvert';

            case 'cardTarget':
                return context.triggerType === 'cardTarget';

            case 'startPhase':
                return currentPhase === 'start';

            case 'endPhase':
                return currentPhase === 'end';

            case 'needShan':
                return context.triggerType === 'needShan';

            case 'shaLimit':
                return context.triggerType === 'shaLimit';

            case 'useTrick':
                return context.triggerType === 'useTrick';

            case 'distanceBonus':
                return context.triggerType === 'distanceBonus';

            case 'distanceLimit':
                return context.triggerType === 'distanceLimit';

            case 'healBonus':
                return context.triggerType === 'healBonus';

            default:
                this.log(`未知的触发时机: ${trigger}`, 'warn');
                return true;
        }
    }

    validateSkillTarget(player, skill, target) {
        this.log(`验证技能目标: 技能=${skill.name}, 目标=${target?.name}`);

        if (!target) {
            return { valid: false, reason: '目标不存在' };
        }

        if (target.isDead) {
            this.log('目标已死亡', 'error');
            return { valid: false, reason: '目标已死亡' };
        }

        const skillMeta = SKILL_DATABASE[skill.name] || {};
        const targetType = skillMeta.targetType;

        this.log(`技能目标类型: ${targetType}`);

        switch (targetType) {
            case SKILL_TARGET_TYPES.SELF:
                if (target !== player) {
                    return { valid: false, reason: '只能选择自己' };
                }
                break;

            case SKILL_TARGET_TYPES.ALLY:
                if (target === player) {
                    return { valid: false, reason: '不能选择自己' };
                }
                if (!this.isAlly(player, target)) {
                    return { valid: false, reason: '目标不是盟友' };
                }
                break;

            case SKILL_TARGET_TYPES.ENEMY:
                if (target === player) {
                    return { valid: false, reason: '不能选择自己' };
                }
                if (this.isAlly(player, target)) {
                    return { valid: false, reason: '目标不是敌人' };
                }
                break;

            case SKILL_TARGET_TYPES.ALL:
                if (target.isDead) {
                    return { valid: false, reason: '目标已死亡' };
                }
                break;

            case SKILL_TARGET_TYPES.ANY:
                if (target.isDead) {
                    return { valid: false, reason: '目标已死亡' };
                }
                break;

            case SKILL_TARGET_TYPES.CONDITIONAL:
                const conditionalValidation = this.validateConditionalTarget(player, skill, target);
                if (!conditionalValidation.valid) {
                    return conditionalValidation;
                }
                break;
        }

        return { valid: true, reason: '目标合法' };
    }

    validateConditionalTarget(player, skill, target) {
        this.log(`验证条件性目标: 技能=${skill.name}`);

        switch (skill.name) {
            case '离间':
                if (target.gender !== 'male') {
                    return { valid: false, reason: '离间只能选择男性目标' };
                }
                break;

            case '结姻':
                if (target.gender !== 'male' || target.hp >= target.maxHp) {
                    return { valid: false, reason: '结姻只能选择受伤男性目标' };
                }
                break;

            case '激将':
                if (target.faction !== 'shu') {
                    return { valid: false, reason: '激将只能选择蜀势力目标' };
                }
                break;
        }

        return { valid: true, reason: '条件性目标合法' };
    }

    validateSkillConditions(player, skill, context) {
        this.log(`验证技能条件: 技能=${skill.name}`);

        switch (skill.name) {
            case '裸衣':
                const hasSha = player.hand.some(c => isShaCard(c));
                const hasJuedou = player.hand.some(c => c.key === 'juedou');
                if (!hasSha && !hasJuedou) {
                    this.log('裸衣需要有杀或决斗', 'error');
                    return false;
                }
                break;

            case '突袭':
                const hasEnemiesWithCards = this.game.players.some(p =>
                    p !== player && !p.isDead && p.hand.length > 0 && !this.isAlly(player, p)
                );
                if (!hasEnemiesWithCards) {
                    this.log('突袭需要有手牌的敌人', 'error');
                    return false;
                }
                break;

            case '空城':
                if (player.hand.length > 0) {
                    this.log('空城需要无手牌', 'error');
                    return false;
                }
                break;
        }

        return true;
    }

    getValidSkillTargets(player, skill) {
        this.log(`获取有效技能目标列表: 玩家=${player.name}, 技能=${skill.name}`);
        const validTargets = [];

        const skillMeta = SKILL_DATABASE[skill.name] || {};
        const targetType = skillMeta.targetType;

        if (targetType === SKILL_TARGET_TYPES.SELF) {
            validTargets.push(player);
        } else {
            for (const target of this.game.players) {
                if (target.isDead) continue;

                const validation = this.validateSkillTarget(player, skill, target);
                if (validation.valid) {
                    validTargets.push(target);
                }
            }
        }

        this.log(`找到 ${validTargets.length} 个有效目标`);
        return validTargets;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SkillUsageValidator };
}