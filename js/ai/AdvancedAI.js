class AdvancedAI {
    constructor(player) {
        this.player = player;
        this.threatMatrix = new Map();
        this.identityMemory = new Map();
        this.skillDecisionTree = new SkillDecisionTree(player);
        this.identityInference = new IdentityInference();
        this.targetSelector = null;
        this.skillAdapter = null;
        if (typeof SkillAIAdapter !== 'undefined') {
            this.skillAdapter = new SkillAIAdapter(player, null);
        }
    }
    
    setGame(game) {
        if (this.skillAdapter) {
            this.skillAdapter.game = game;
        }
    }
    
    setTargetSelector(selector) {
        this.targetSelector = selector;
    }
    
    initIdentityProbabilities(game) {
        this.identityInference.initProbabilities(game.players, this.player.role, game.gameMode);
    }
    
    updateIdentityProbability(player, action, target, game) {
        this.identityInference.updateProbability(player, action, target, game, this.player.role);
    }
    
    getEnemyProbability(playerId) {
        return this.identityInference.getEnemyProbability(playerId, this.player.role);
    }
    
    getAllyProbability(playerId) {
        return this.identityInference.getAllyProbability(playerId, this.player.role);
    }

    buildDecisionContext(game) {
        const alivePlayers = game.players.filter(p => !p.isDead && p !== this.player);
        
        return {
            game: {
                turn: game.turn,
                phase: game.phase,
                currentPlayer: game.currentPlayer,
                gameMode: game.mode
            },
            self: {
                player: this.player,
                role: this.player.role,
                hp: this.player.hp,
                maxHp: this.player.maxHp,
                hand: this.player.hand,
                skills: this.player.skills
            },
            others: alivePlayers.map(p => ({
                player: p,
                hp: p.hp,
                handCount: p.hand?.length || 0,
                distance: Utils.calculateDistance(game, this.player, p),
                threatScore: this.threatMatrix.get(p.id) || 0,
                identityGuess: this.identityMemory.get(p.id) || { role: 'unknown', confidence: 0 }
            })),
            situation: this.evaluateSituation(game),
            trigger: null
        };
    }

    async decideSkillUse(game, triggerType = null) {
        const context = this.buildDecisionContext(game);
        context.trigger = { type: triggerType };
        
        const decision = this.skillDecisionTree.makeDecision(context);
        
        if (decision && decision.evaluation.shouldUse) {
            return {
                shouldUse: true,
                skill: decision.skill,
                target: decision.target,
                netValue: decision.evaluation.netValue
            };
        }
        
        return { shouldUse: false };
    }

    evaluateSkillForCardUse(card, game) {
        const context = this.buildDecisionContext(game);
        const cardMeta = CARD_DATABASE[card.key];
        
        if (!cardMeta) return 0;
        
        const baseValue = cardMeta.strengthScore || 50;
        const identityMultiplier = this.getCardIdentityMultiplier(cardMeta, game);
        const situationMultiplier = this.getCardSituationMultiplier(cardMeta, game);
        const value = baseValue * identityMultiplier * situationMultiplier;
        const minThreshold = baseValue * 0.9;
        
        if (value < minThreshold) {
            return 0;
        }
        
        return value;
    }

    getCardIdentityMultiplier(cardMeta, game) {
        const role = this.player.role;
        const effectCategory = cardMeta.effectCategory;
        
        const multipliers = {
            lord: {
                [CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE]: 1.0,
                [CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE]: 1.0,
                [CARD_EFFECT_CATEGORIES.HEAL]: 1.8,
                [CARD_EFFECT_CATEGORIES.DRAW]: 1.1,
                [CARD_EFFECT_CATEGORIES.AOE_DAMAGE]: 0.6,
                [CARD_EFFECT_CATEGORIES.CONTROL]: 1.2
            },
            loyalist: {
                [CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE]: 1.3,
                [CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE]: 1.3,
                [CARD_EFFECT_CATEGORIES.HEAL]: 1.4,
                [CARD_EFFECT_CATEGORIES.DRAW]: 1.0,
                [CARD_EFFECT_CATEGORIES.AOE_DAMAGE]: 0.8,
                [CARD_EFFECT_CATEGORIES.CONTROL]: 1.4
            },
            rebel: {
                [CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE]: 1.6,
                [CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE]: 1.6,
                [CARD_EFFECT_CATEGORIES.HEAL]: 0.9,
                [CARD_EFFECT_CATEGORIES.DRAW]: 1.1,
                [CARD_EFFECT_CATEGORIES.AOE_DAMAGE]: 1.4,
                [CARD_EFFECT_CATEGORIES.CONTROL]: 1.3
            },
            traitor: {
                [CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE]: 0.5,
                [CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE]: 0.5,
                [CARD_EFFECT_CATEGORIES.HEAL]: 1.5,
                [CARD_EFFECT_CATEGORIES.DRAW]: 1.3,
                [CARD_EFFECT_CATEGORIES.AOE_DAMAGE]: 0.4,
                [CARD_EFFECT_CATEGORIES.CONTROL]: 0.8
            }
        };
        
        return multipliers[role]?.[effectCategory] || 1.0;
    }

    getCardSituationMultiplier(cardMeta, game) {
        let multiplier = 1.0;
        const cardKey = cardMeta.key || cardMeta.id;
        
        if (this.player.hp <= 1) {
            if (cardMeta.effectCategory === CARD_EFFECT_CATEGORIES.HEAL) {
                multiplier *= 2.5;
            } else if (cardMeta.effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE) {
                multiplier *= 0.5;
            }
        } else if (this.player.hp <= 2) {
            if (cardMeta.effectCategory === CARD_EFFECT_CATEGORIES.HEAL) {
                multiplier *= 1.5;
            }
        }
        
        if (this.player.hand.length < 2) {
            if (cardMeta.effectCategory === CARD_EFFECT_CATEGORIES.DRAW) {
                multiplier *= 1.5;
            }
        }
        
        multiplier = this.evaluateTrickCardSituation(cardKey, game, multiplier);
        
        return multiplier;
    }
    
    evaluateTrickCardSituation(cardKey, game, baseMultiplier) {
        const alivePlayers = game.players.filter(p => !p.isDead);
        const enemies = alivePlayers.filter(p => p !== this.player && !this.isAlly(game, p));
        const allies = alivePlayers.filter(p => p !== this.player && this.isAlly(game, p));
        
        let multiplier = baseMultiplier;
        
        if (cardKey === 'juedou') {
            multiplier = this.evaluateJuedouSituation(game, enemies, allies);
        } else if (cardKey === 'nanman' || cardKey === 'wanjian') {
            multiplier = this.evaluateAOESituation(cardKey, enemies, allies);
        } else if (cardKey === 'taoyuan') {
            multiplier = this.evaluateTaoyuanSituation(enemies, allies);
        } else if (cardKey === 'wugu') {
            multiplier = this.evaluateWuguSituation(enemies, allies);
        } else if (cardKey === 'tiesuo') {
            multiplier = this.evaluateTiesuoSituation(game, enemies, allies);
        } else if (cardKey === 'shunshou') {
            multiplier = this.evaluateShunshouSituation(game, enemies);
        } else if (cardKey === 'guohe') {
            multiplier = this.evaluateGuoheSituation(enemies);
        } else if (cardKey === 'lebusishu') {
            multiplier = this.evaluateLebusishuSituation(enemies);
        } else if (cardKey === 'bingliang') {
            multiplier = this.evaluateBingliangSituation(enemies);
        } else if (cardKey === 'huogong') {
            multiplier = this.evaluateHuogongSituation(game, enemies);
        } else if (cardKey === 'jiedao') {
            multiplier = this.evaluateJiedaoSituation(game, enemies, allies);
        }
        
        return multiplier;
    }
    
    evaluateJuedouSituation(game, enemies, allies) {
        let multiplier = 1.0;
        
        if (enemies.length === 0) return 0.1;
        
        const bestTarget = this.selectBestJuedouTarget(enemies);
        if (!bestTarget) return 0.1;
        
        const hasSha = this.player.hand.some(c => isShaCard(c));
        const hasJiu = this.player.hand.some(c => c.key === 'jiu');
        
        if (hasSha || hasJiu) {
            multiplier *= 1.5;
        }
        
        if (this.player.hand.length > bestTarget.hand.length) {
            multiplier *= 1.2;
        }
        
        if (bestTarget.hp <= 2) {
            multiplier *= 1.4;
        }
        
        return multiplier;
    }
    
    selectBestJuedouTarget(enemies) {
        if (enemies.length === 0) return null;
        
        const validTargets = enemies.filter(e => {
            const dist = Utils.calculateDistance(game, this.player, e);
            return dist <= this.player.getAttackRange();
        });
        
        if (validTargets.length === 0) return null;
        
        validTargets.sort((a, b) => {
            let scoreA = 0;
            let scoreB = 0;
            
            if (a.hp <= 2) scoreA += 25;
            if (b.hp <= 2) scoreB += 25;
            
            if (a.hand.length < this.player.hand.length) scoreA += 20;
            if (b.hand.length < this.player.hand.length) scoreB += 20;
            
            return scoreB - scoreA;
        });
        
        return validTargets[0];
    }
    
    evaluateAOESituation(cardKey, enemies, allies) {
        let multiplier = 1.0;
        
        if (enemies.length === 0) return 0.1;
        
        if (enemies.length > allies.length) {
            multiplier *= 1.3;
        } else if (enemies.length < allies.length) {
            multiplier *= 0.7;
        }
        
        const lowHpEnemies = enemies.filter(e => e.hp <= 2);
        if (lowHpEnemies.length > 0) {
            multiplier *= 1.2;
        }
        
        const lowHpAllies = allies.filter(a => a.hp <= 2);
        if (lowHpAllies.length > 0) {
            multiplier *= 0.6;
        }
        
        if (cardKey === 'nanman') {
            const hasTao = this.player.hand.some(c => c.key === 'tao');
            if (!hasTao && this.player.hp <= 2) {
                multiplier *= 0.5;
            }
        } else if (cardKey === 'wanjian') {
            const hasShan = this.player.hand.some(c => c.key === 'shan');
            if (!hasShan && this.player.hp <= 2) {
                multiplier *= 0.5;
            }
        }
        
        return multiplier;
    }
    
    evaluateTaoyuanSituation(enemies, allies) {
        let multiplier = 1.0;
        
        let allyHealable = 0;
        allies.forEach(a => {
            if (a.hp < a.maxHp) allyHealable += (a.maxHp - a.hp);
        });
        if (this.player.hp < this.player.maxHp) allyHealable += 1;
        
        let enemyHealable = 0;
        enemies.forEach(e => {
            if (e.hp < e.maxHp) enemyHealable += (e.maxHp - e.hp);
        });
        
        if (allyHealable > enemyHealable) {
            multiplier *= 1.5;
        } else if (allyHealable < enemyHealable) {
            multiplier *= 0.4;
        }
        
        return multiplier;
    }
    
    evaluateWuguSituation(enemies, allies) {
        // 修复（2026-07-15，Bug #6）：原逻辑反转——敌多我少时反而提高权重，
        //   导致反贼在 5 人局（1 反 vs 3 敌）误用五谷丰登（历史记录 233 次）。
        //   正确逻辑：五谷丰登对所有角色生效，敌人多则给敌人更多牌 = 负收益 → 降权。
        //   对齐服务端：服务端已删除 evaluateWugu 硬编码，改由 ActionDecisionEngine
        //   通过 4 张表规则（context_rules.js 的 aoe_enemy_low_hp 等）统一评估。
        //   客户端仍用旧体系，此处仅修正逻辑反转，保持最小影响。
        let multiplier = 1.2;

        // 敌人多于友军时降权（给敌人发牌更多 = 负收益）
        if (enemies.length > allies.length) {
            multiplier *= 0.8;  // 降权而非提权
        } else if (allies.length > enemies.length) {
            multiplier *= 1.2;  // 友军多时提权
        }

        // 敌方低血角色多时降权（五谷给低血敌人摸牌可能让其翻盘）
        const lowHpEnemies = enemies.filter(e => e.hp <= 2);
        if (lowHpEnemies.length >= 2) {
            multiplier *= 0.7;  // 降权而非提权
        }

        return multiplier;
    }
    
    evaluateTiesuoSituation(game, enemies, allies) {
        let multiplier = 1.0;
        
        const hasElementalDamage = this.player.hand.some(c => 
            ['huosha', 'leisha', 'bing_sha'].includes(c.key) || c.key === 'huogong'
        );
        
        const unchainedEnemies = enemies.filter(e => !e.chained);
        
        if (hasElementalDamage && unchainedEnemies.length > 0) {
            multiplier *= 1.8;
        } else if (!hasElementalDamage) {
            multiplier *= 0.5;
        }
        
        const chainedAllies = allies.filter(a => a.chained);
        if (chainedAllies.length > 0) {
            multiplier *= 1.3;
        }
        
        return multiplier;
    }
    
    evaluateShunshouSituation(game, enemies) {
        let multiplier = 1.0;
        
        const validTargets = enemies.filter(e => {
            const dist = Utils.calculateDistance(game, this.player, e);
            return dist <= 1;
        });
        
        if (validTargets.length === 0) return 0.1;
        
        validTargets.sort((a, b) => {
            let scoreA = 0;
            let scoreB = 0;
            
            const equipA = (a.equips.weapon ? 1 : 0) + (a.equips.armor ? 1 : 0);
            const equipB = (b.equips.weapon ? 1 : 0) + (b.equips.armor ? 1 : 0);
            scoreA += equipA * 30;
            scoreB += equipB * 30;
            
            scoreA += a.hand.length * 20;
            scoreB += b.hand.length * 20;
            
            return scoreB - scoreA;
        });
        
        if (validTargets[0].hand.length > 2 || (validTargets[0].equips.weapon || validTargets[0].equips.armor)) {
            multiplier *= 1.5;
        }
        
        return multiplier;
    }
    
    evaluateGuoheSituation(enemies) {
        let multiplier = 1.0;
        
        if (enemies.length === 0) return 0.1;
        
        const bestTarget = this.selectBestGuoheTarget(enemies);
        if (!bestTarget) return 0.1;
        
        if (bestTarget.hand.length > 2 || (bestTarget.equips.weapon || bestTarget.equips.armor)) {
            multiplier *= 1.4;
        }
        
        return multiplier;
    }
    
    selectBestGuoheTarget(enemies) {
        if (enemies.length === 0) return null;
        
        enemies.sort((a, b) => {
            let scoreA = 0;
            let scoreB = 0;
            
            const equipA = (a.equips.weapon ? 1 : 0) + (a.equips.armor ? 1 : 0);
            const equipB = (b.equips.weapon ? 1 : 0) + (b.equips.armor ? 1 : 0);
            scoreA += equipA * 30;
            scoreB += equipB * 30;
            
            scoreA += a.hand.length * 20;
            scoreB += b.hand.length * 20;
            
            if (a.hp <= 2) scoreA += 15;
            if (b.hp <= 2) scoreB += 15;
            
            return scoreB - scoreA;
        });
        
        return enemies[0];
    }
    
    evaluateLebusishuSituation(enemies) {
        let multiplier = 1.0;
        
        if (enemies.length === 0) return 0.1;
        
        const validTargets = enemies.filter(e => 
            !e.judging?.some(j => j.key === 'lebusishu')
        );
        
        if (validTargets.length === 0) return 0.1;
        
        validTargets.sort((a, b) => {
            let scoreA = 0;
            let scoreB = 0;
            
            if (a.hand.length >= 3) scoreA += 30;
            if (b.hand.length >= 3) scoreB += 30;
            
            if (a.equips.weapon || a.equips.armor) scoreA += 25;
            if (b.equips.weapon || b.equips.armor) scoreB += 25;
            
            if (a.hp >= 3) scoreA += 15;
            if (b.hp >= 3) scoreB += 15;
            
            return scoreB - scoreA;
        });
        
        if (validTargets[0].hand.length >= 3) {
            multiplier *= 1.4;
        }
        
        if (validTargets[0].equips.weapon || validTargets[0].equips.armor) {
            multiplier *= 1.2;
        }
        
        return multiplier;
    }
    
    evaluateBingliangSituation(enemies) {
        let multiplier = 1.0;
        
        if (enemies.length === 0) return 0.1;
        
        const validTargets = enemies.filter(e => 
            !e.judging?.some(j => j.key === 'bingliang')
        );
        
        if (validTargets.length === 0) return 0.1;
        
        validTargets.sort((a, b) => {
            let scoreA = 0;
            let scoreB = 0;
            
            if (a.hand.length <= 1) scoreA += 40;
            if (b.hand.length <= 1) scoreB += 40;
            
            if (a.hand.length <= 3) scoreA += 20;
            if (b.hand.length <= 3) scoreB += 20;
            
            if (a.equips.weapon || a.equips.armor) scoreA += 25;
            if (b.equips.weapon || b.equips.armor) scoreB += 25;
            
            return scoreB - scoreA;
        });
        
        const bestTarget = validTargets[0];
        
        if (bestTarget.hand.length <= 1) {
            multiplier *= 1.6;
        } else if (bestTarget.hand.length <= 2) {
            multiplier *= 1.3;
        } else if (bestTarget.hand.length <= 3) {
            multiplier *= 1.1;
        }
        
        if (bestTarget.equips.weapon || bestTarget.equips.armor) {
            multiplier *= 1.2;
        }
        
        return multiplier;
    }
    
    evaluateHuogongSituation(game, enemies) {
        let multiplier = 1.0;
        
        if (enemies.length === 0) return 0.1;
        
        const handCount = this.player.hand.length;
        
        if (handCount >= 6) {
            multiplier *= 1.6;
        } else if (handCount >= 4) {
            multiplier *= 1.3;
        } else if (handCount >= 3) {
            multiplier *= 1.1;
        }
        
        const validTargets = enemies.filter(e => e.hand.length > 0);
        
        if (validTargets.length === 0) return 0.1;
        
        validTargets.sort((a, b) => a.hp - b.hp);
        
        const bestTarget = validTargets[0];
        
        if (bestTarget.hp <= 1) {
            multiplier *= 1.8;
        } else if (bestTarget.hp <= 2) {
            multiplier *= 1.4;
        } else if (bestTarget.hp <= 3) {
            multiplier *= 1.1;
        }
        
        return multiplier;
    }

    evaluateJiedaoSituation(game, enemies, allies) {
        let multiplier = 1.0;
        
        const alivePlayers = game.players.filter(p => !p.isDead && p !== this.player);
        
        const playersWithWeapon = alivePlayers.filter(p => p.equips?.weapon);
        
        if (playersWithWeapon.length === 0) {
            return 0.1;
        }
        
        const validOptions = [];
        
        for (const holder of playersWithWeapon) {
            const isHolderEnemy = enemies.some(e => e.id === holder.id);
            const isHolderAlly = allies.some(a => a.id === holder.id);
            
            const attackTargets = [];
            
            if (isHolderEnemy) {
                for (const enemy of enemies) {
                    if (enemy.id === holder.id) continue;
                    const canAttack = Utils.isInAttackRange(game, holder, enemy);
                    if (canAttack) {
                        attackTargets.push({ target: enemy, isEnemy: true });
                    }
                }
                
                for (const ally of allies) {
                    const canAttack = Utils.isInAttackRange(game, holder, ally);
                    if (canAttack) {
                        attackTargets.push({ target: ally, isEnemy: false });
                    }
                }
            } else if (isHolderAlly) {
                for (const enemy of enemies) {
                    const canAttack = Utils.isInAttackRange(game, holder, enemy);
                    if (canAttack) {
                        attackTargets.push({ target: enemy, isEnemy: true });
                    }
                }
            }
            
            if (attackTargets.length > 0) {
                validOptions.push({
                    holder: holder,
                    isHolderEnemy: isHolderEnemy,
                    isHolderAlly: isHolderAlly,
                    attackTargets: attackTargets
                });
            }
        }
        
        if (validOptions.length === 0) {
            return 0.1;
        }
        
        validOptions.sort((a, b) => {
            let scoreA = 0;
            let scoreB = 0;
            
            if (a.isHolderEnemy) scoreA += 100;
            if (b.isHolderEnemy) scoreB += 100;
            
            if (a.isHolderAlly) scoreA += 50;
            if (b.isHolderAlly) scoreB += 50;
            
            const aHasEnemyTarget = a.attackTargets.some(t => t.isEnemy);
            const bHasEnemyTarget = b.attackTargets.some(t => t.isEnemy);
            if (aHasEnemyTarget) scoreA += 80;
            if (bHasEnemyTarget) scoreB += 80;
            
            return scoreB - scoreA;
        });
        
        const bestOption = validOptions[0];
        
        if (bestOption.isHolderAlly) {
            if (!bestOption.holder.equips?.weapon) {
                multiplier *= 0.3;
            } else if (bestOption.holder.hand?.length > 0) {
                multiplier *= 1.5;
            } else {
                multiplier *= 0.5;
            }
        } else if (bestOption.isHolderEnemy) {
            const hasEnemyTargets = bestOption.attackTargets.some(t => t.isEnemy);
            
            if (hasEnemyTargets) {
                multiplier *= 2.0;
            } else {
                multiplier *= 1.5;
                
                bestOption.attackTargets.sort((a, b) => {
                    let scoreA = b.target.hp - b.target.hand.length * 2;
                    let scoreB = a.target.hp - a.target.hand.length * 2;
                    return scoreB - scoreA;
                });
            }
        }
        
        const bestTarget = bestOption.attackTargets.find(t => t.isEnemy) || bestOption.attackTargets[0];
        
        if (bestTarget.isEnemy && bestTarget.target.hp <= 2) {
            multiplier *= 1.4;
        } else if (!bestTarget.isEnemy && bestTarget.target.hp >= 3) {
            multiplier *= 1.2;
        }
        
        const weaponKey = bestOption.holder.equips.weapon?.key;
        if (weaponKey === 'zhangba') {
            multiplier *= 1.5;
        } else if (weaponKey === 'guanshi') {
            multiplier *= 1.4;
        } else if (weaponKey === 'qilingong') {
            multiplier *= 1.3;
        } else if (weaponKey === 'hanbing') {
            multiplier *= 1.2;
        }
        
        return multiplier;
    }

    isLord(game, otherPlayer) {
        return otherPlayer.role === 'lord';
    }

    isLoyalist(game, otherPlayer) {
        return otherPlayer.role === 'loyalist';
    }

    isRebel(game, otherPlayer) {
        return otherPlayer.role === 'rebel';
    }

    isTraitor(game, otherPlayer) {
        return otherPlayer.role === 'traitor';
    }

    getLord(game) {
        return game.players.find(p => p.role === 'lord');
    }

    evaluateSituation(game) {
        const alivePlayers = game.players.filter(p => !p.isDead);
        const lord = this.getLord(game);
        
        alivePlayers.forEach(p => {
            if (p !== this.player) {
                let threat = this.calculateThreat(game, p, lord);
                this.threatMatrix.set(p.id, threat);
            }
        });

        const gamePhase = this.getGamePhase(alivePlayers.length);
        
        return {
            biggestThreat: this.getBiggestThreat(alivePlayers, false, game),
            weakestTarget: this.getWeakestTarget(alivePlayers, false, game),
            lord: lord,
            alivePlayers: alivePlayers,
            gamePhase: gamePhase,
            shouldBeAggressive: this.player.hp > 2 && this.player.hand.length > 3,
            shouldBeDefensive: this.player.hp <= 2 || this.player.hand.length < 2
        };
    }

    calculateThreat(game, otherPlayer, lord = null) {
        const myRole = this.player.role;
        const otherRole = otherPlayer.role;
        
        if (this.isAlly(game, otherPlayer)) {
            return -100;
        }
        
        let threat = 0;
        
        threat += otherPlayer.hand.length * 3;
        if (otherPlayer.equips.weapon) threat += 5;
        if (otherPlayer.equips.armor) threat += 3;
        threat += (otherPlayer.maxHp - otherPlayer.hp) * 2;
        
        const dist = Utils.calculateDistance(game, this.player, otherPlayer);
        if (dist <= this.player.getAttackRange()) {
            threat += 10;
        }
        
        if (otherPlayer.skills.some(s => ['无双', '咆哮', '武圣'].includes(s.name))) {
            threat += 8;
        }
        
        if (myRole === 'lord' || myRole === 'loyalist') {
            if (lord && otherRole !== 'lord' && otherRole !== 'loyalist') {
                const threatToLord = this.calculateThreatToLord(otherPlayer, lord, game);
                threat += threatToLord * 0.5;
            }
        }
        
        if (myRole === 'rebel' && otherRole === 'loyalist') {
            threat += 10;
        }
        
        if (myRole === 'traitor') {
            if (otherRole === 'rebel') {
                threat += 5;
            } else if (otherRole === 'loyalist') {
                threat += 8;
            }
        }
        
        return threat;
    }

    getGamePhase(aliveCount) {
        if (aliveCount >= 6) return 'early';
        if (aliveCount >= 4) return 'mid';
        return 'late';
    }

    getBiggestThreat(players, forShaOrJuedou = false, game = null) {
        let maxThreat = -Infinity;
        let threatPlayer = null;
        
        players.forEach(p => {
            if (p !== this.player && !p.isDead) {
                if (game && this.isAlly(game, p)) {
                    return;
                }
                
                if (forShaOrJuedou) {
                    if (this.skillAdapter) {
                        if (!this.skillAdapter.canBeShaTarget(p)) {
                            return;
                        }
                    } else {
                        const kongcheng = p.skills.find(s => s.name === '空城');
                        if (kongcheng && p.hand.length === 0) {
                            return;
                        }
                    }
                }
                
                const threat = this.threatMatrix.get(p.id) || -1;
                if (threat > maxThreat) {
                    maxThreat = threat;
                    threatPlayer = p;
                }
            }
        });
        
        return threatPlayer;
    }

    getWeakestTarget(players, forShaOrJuedou = false, game = null) {
        const candidates = players.filter(p => {
            if (p === this.player || p.isDead) return false;
            if (game && this.isAlly(game, p)) return false;
            if (forShaOrJuedou) {
                if (this.skillAdapter) {
                    return this.skillAdapter.canBeShaTarget(p);
                } else {
                    const kongcheng = p.skills.find(s => s.name === '空城');
                    if (kongcheng && p.hand.length === 0) {
                        return false;
                    }
                }
            }
            return true;
        });
        
        if (candidates.length === 0) return null;
        
        candidates.sort((a, b) => {
            if (a.hp !== b.hp) return a.hp - b.hp;
            return (this.threatMatrix.get(a.id) || 0) - (this.threatMatrix.get(b.id) || 0);
        });
        
        return candidates[0];
    }

    evaluateAOERiskReward(game, card) {
        const alivePlayers = game.players.filter(p => !p.isDead);
        let enemyCount = 0;
        let allyCount = 0;
        
        alivePlayers.forEach(p => {
            if (p === this.player) return;
            
            const isAlly = this.isAlly(game, p);
            if (isAlly) {
                allyCount++;
            } else {
                enemyCount++;
            }
        });
        
        const reward = enemyCount * 20;
        const risk = allyCount * 25;
        
        return {
            reward: reward,
            risk: risk,
            netValue: reward - risk,
            shouldUse: reward > risk
        };
    }

    isAlly(game, otherPlayer) {
        return Utils.isIdentityAlly(this.player, otherPlayer, game);
    }

    isIdentityAlly(game, otherPlayer) {
        return Utils.isIdentityAlly(this.player, otherPlayer, game);
    }

    evaluateCardValue(card, game, evaluation) {
        let baseValue = CARD_DATABASE[card.key]?.strengthScore || 40;
        let situationMultiplier = 1.0;
        let identityMultiplier = 1.0;
        const aliveEnemies = game.players.filter(p => !p.isDead && p !== this.player && !this.isAlly(game, p));
        const aliveAllies = game.players.filter(p => !p.isDead && p !== this.player && this.isAlly(game, p));
        
        const pureProfitCards = ['wuzhong', 'shunshou', 'lebusishu', 'tao'];
        if (pureProfitCards.includes(card.key)) {
            baseValue += 50;
        }
        
        if (game.gameMode === 'identity') {
            switch(this.player.role) {
                case 'loyalist':
                    identityMultiplier = this.evaluateLoyalistCardMultiplier(card, game, evaluation);
                    break;
                case 'rebel':
                    identityMultiplier = this.evaluateRebelCardMultiplier(card, game, evaluation);
                    break;
                case 'traitor':
                    identityMultiplier = this.evaluateTraitorCardMultiplier(card, game, evaluation);
                    break;
                case 'lord':
                    identityMultiplier = this.evaluateLordCardMultiplier(card, game, evaluation);
                    break;
            }
        }
        
        situationMultiplier = this.evaluateSituationMultiplier(card, game, evaluation);
        
        // 诸葛连弩特殊处理：有诸葛连弩时，杀的价值大幅提升
        const hasZhuge = this.player.equips.weapon && this.player.equips.weapon.key === 'zhuge';
        if (hasZhuge && isShaCard(card)) {
            // 有诸葛连弩时，杀的价值大幅提升（可以无限出杀）
            situationMultiplier *= 2.5;
        }
        
        // 铁索连环特殊处理：有属性伤害时价值更高
        if (card.key === 'tiesuo') {
            const hasElementalDamage = this.player.hand.some(c => 
                ['huosha', 'leisha', 'bing_sha'].includes(c.key) || c.key === 'huogong'
            );
            
            // 分析场上连环状态
            const alivePlayers = game.players.filter(p => !p.isDead && p !== this.player);
            const enemies = alivePlayers.filter(p => !this.isAlly(game, p));
            const allies = alivePlayers.filter(p => this.isAlly(game, p));
            
            const unchainedEnemies = enemies.filter(p => !p.chained);
            const chainedAllies = allies.filter(p => p.chained);
            
            // 有属性伤害且有未连环的敌人时，价值大幅提升
            if (hasElementalDamage && unchainedEnemies.length > 0) {
                situationMultiplier *= 2.0;
                // 敌人越多，价值越高
                situationMultiplier *= (1 + unchainedEnemies.length * 0.2);
            }
            
            // 有队友被连环但没有属性伤害时，重置队友也有价值
            if (chainedAllies.length > 0 && !hasElementalDamage) {
                situationMultiplier *= 1.3;
            }
            
            // 如果所有敌人都已连环，且没有队友需要重置，价值降低
            if (unchainedEnemies.length === 0 && chainedAllies.length === 0) {
                situationMultiplier *= 0.3;
            }
        }
        
        if (this.player.skills) {
            const hasWusheng = this.player.skills.some(s => s.name === '武圣');
            const hasLongdan = this.player.skills.some(s => s.name === '龙胆');
            const hasQixi = this.player.skills.some(s => s.name === '奇袭');
            const hasLianhuan = this.player.skills.some(s => s.name === '连环');
            
            if (hasWusheng && card.isRed() && card.key !== 'sha' && card.key !== 'huosha' && card.key !== 'leisha' && card.key !== 'bing_sha') {
                const hasSha = this.player.hand.some(c => isShaCard(c));
                if (!hasSha) {
                    const enemiesInRange = aliveEnemies.filter(p => {
                        const dist = Utils.calculateDistance(game, this.player, p);
                        return dist <= this.player.getAttackRange();
                    });
                    if (enemiesInRange.length > 0) {
                        baseValue = Math.max(baseValue, 70);
                    }
                }
            }
            
            if (hasLongdan && card.key === 'shan') {
                const hasSha = this.player.hand.some(c => isShaCard(c));
                const shaCount = this.player.shaCount || 0;
                if (!hasSha || shaCount < 1) {
                    const enemiesInRange = aliveEnemies.filter(p => {
                        const dist = Utils.calculateDistance(game, this.player, p);
                        return dist <= this.player.getAttackRange();
                    });
                    if (enemiesInRange.length > 0) {
                        baseValue = Math.max(baseValue, 65);
                    }
                }
            }
            
            if (hasQixi && card.isBlack() && card.type !== CARD_TYPES.TRICK) {
                const enemiesWithCards = aliveEnemies.filter(p => 
                    p.hand.length > 0 || this.hasEquip(p)
                );
                if (enemiesWithCards.length > 0) {
                    baseValue = Math.max(baseValue, 60);
                }
            }
            
            if (hasLianhuan && card.suit === SUITS.CLUB && card.type !== CARD_TYPES.TRICK) {
                const unchainedEnemies = aliveEnemies.filter(p => !p.chained);
                const chainedAllies = aliveAllies.filter(p => p.chained);
                if (unchainedEnemies.length >= 2 || chainedAllies.length >= 2) {
                    baseValue = Math.max(baseValue, 65);
                }
            }
        }
        
        return Math.floor(baseValue * situationMultiplier * identityMultiplier);
    }

    evaluateLoyalistCardMultiplier(card, game, evaluation) {
        const lord = evaluation.lord;
        const cardData = CARD_DATABASE[card.key];
        
        if (!lord) return 1.2;
        
        const lordInDanger = lord.hp <= 2;
        const effectCategory = cardData?.effectCategory;
        const rebels = evaluation.alivePlayers?.filter(p => p.role === 'rebel' && !p.isDead) || [];
        const hasIdentifiedEnemy = rebels.length > 0;
        
        if (lordInDanger) {
            if (effectCategory === CARD_EFFECT_CATEGORIES.HEAL || 
                effectCategory === CARD_EFFECT_CATEGORIES.AOE_HEAL) {
                return 2.5;
            }
            if (effectCategory === CARD_EFFECT_CATEGORIES.DEFENSE) {
                return 2.0;
            }
            if (effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
                effectCategory === CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE ||
                effectCategory === CARD_EFFECT_CATEGORIES.CONTROL) {
                return 2.0;
            }
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
            effectCategory === CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE) {
            if (hasIdentifiedEnemy) {
                return 1.8;
            }
            return 1.5;
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.CONTROL ||
            effectCategory === CARD_EFFECT_CATEGORIES.DELAY_TRICK) {
            if (hasIdentifiedEnemy) {
                return 1.7;
            }
            return 1.4;
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.AOE_DAMAGE) {
            const aoeEval = this.evaluateAOERiskReward(game, card);
            if (aoeEval.shouldUse && aoeEval.netValue > 0) {
                return 1.6;
            }
            if (aoeEval.netValue >= -10) {
                return 1.0;
            }
            return 0.5;
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.WEAPON) {
            return 1.6;
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.ARMOR) {
            return 1.4;
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.HORSE_MINUS) {
            return 1.5;
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.DRAW) {
            return 1.3;
        }
        
        return 1.1;
    }

    evaluateRebelCardMultiplier(card, game, evaluation) {
        const lord = evaluation.lord;
        const cardData = CARD_DATABASE[card.key];
        
        if (!lord) return 1.0;
        
        const effectCategory = cardData?.effectCategory;
        const canAttackLord = lord && Utils.isInAttackRange(game, this.player, lord);
        
        if (canAttackLord && (effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
            effectCategory === CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE)) {
            return 1.8;
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.AOE_DAMAGE) {
            return 1.6;
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.WEAPON ||
            effectCategory === CARD_EFFECT_CATEGORIES.HORSE_MINUS) {
            return 1.4;
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.DEFENSE) {
            return 0.7;
        }
        
        return 1.0;
    }

    evaluateTraitorCardMultiplier(card, game, evaluation) {
        const cardData = CARD_DATABASE[card.key];
        const effectCategory = cardData?.effectCategory;
        const gamePhase = evaluation.gamePhase;
        
        if (gamePhase === 'early') {
            if (effectCategory === CARD_EFFECT_CATEGORIES.DEFENSE ||
                effectCategory === CARD_EFFECT_CATEGORIES.ARMOR ||
                effectCategory === CARD_EFFECT_CATEGORIES.HORSE_PLUS) {
                return 1.8;
            }
            if (effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
                effectCategory === CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE) {
                return 0.4;
            }
        }
        
        if (gamePhase === 'mid') {
            if (effectCategory === CARD_EFFECT_CATEGORIES.CONTROL) {
                return 1.5;
            }
        }
        
        if (gamePhase === 'late') {
            if (effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
                effectCategory === CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE ||
                effectCategory === CARD_EFFECT_CATEGORIES.AOE_DAMAGE) {
                return 1.7;
            }
        }
        
        return 1.0;
    }

    evaluateLordCardMultiplier(card, game, evaluation) {
        const cardData = CARD_DATABASE[card.key];
        const effectCategory = cardData?.effectCategory;
        
        if (this.player.hp <= 2) {
            if (effectCategory === CARD_EFFECT_CATEGORIES.HEAL ||
                effectCategory === CARD_EFFECT_CATEGORIES.DEFENSE ||
                effectCategory === CARD_EFFECT_CATEGORIES.ARMOR) {
                return 2.0;
            }
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.AOE_DAMAGE) {
            const aoeEval = this.evaluateAOERiskReward(game, card);
            if (!aoeEval.shouldUse) {
                return 0.3;
            }
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.WEAPON ||
            effectCategory === CARD_EFFECT_CATEGORIES.ARMOR) {
            return 1.4;
        }
        
        return 1.0;
    }

    evaluateSituationMultiplier(card, game, evaluation) {
        const cardData = CARD_DATABASE[card.key];
        const effectCategory = cardData?.effectCategory;
        
        if (evaluation.shouldBeDefensive) {
            if (effectCategory === CARD_EFFECT_CATEGORIES.DEFENSE ||
                effectCategory === CARD_EFFECT_CATEGORIES.HEAL) {
                return 1.5;
            }
            if (effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
                effectCategory === CARD_EFFECT_CATEGORIES.AOE_DAMAGE) {
                return 0.8;
            }
        }
        
        if (evaluation.shouldBeAggressive) {
            if (effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
                effectCategory === CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE ||
                effectCategory === CARD_EFFECT_CATEGORIES.CONTROL) {
                return 1.3;
            }
        }
        
        return 1.0;
    }

    selectBestAction(game, evaluation) {
        const actions = [];
        
        this.player.hand.forEach(card => {
            const baseValue = CARD_DATABASE[card.key]?.strengthScore || 40;
            const value = this.evaluateCardValue(card, game, evaluation);
            const minThreshold = baseValue * 0.9;
            
            if (value >= minThreshold) {
                actions.push({ card, value, baseValue, minThreshold });
            }
        });
        
        if (actions.length === 0) {
            return null;
        }
        
        actions.sort((a, b) => b.value - a.value);
        return actions[0];
    }

    selectBestTarget(game, card, evaluation) {
        const cardData = CARD_DATABASE[card.key];
        const effectCategory = cardData?.effectCategory;
        
        let target = null;
        
        if (game.gameMode === 'identity') {
            const myRole = this.player.role;
            const alivePlayers = evaluation.alivePlayers;
            
            switch(myRole) {
                case 'loyalist':
                    target = this.selectLoyalistTarget(game, card, effectCategory, alivePlayers, evaluation);
                    break;
                case 'rebel':
                    target = this.selectRebelTarget(game, card, effectCategory, alivePlayers, evaluation);
                    break;
                case 'traitor':
                    target = this.selectTraitorTarget(game, card, effectCategory, alivePlayers, evaluation);
                    break;
                case 'lord':
                    target = this.selectLordTarget(game, card, effectCategory, alivePlayers, evaluation);
                    break;
                default:
                    target = evaluation.biggestThreat;
            }
        } else if (game.gameMode === '2v2') {
            target = this.select2v2Target(game, card, effectCategory, evaluation);
        } else {
            target = evaluation.biggestThreat;
        }
        
        // 安全检查：确保不会攻击盟友（身份模式和2V2模式）
        if (target && (game.gameMode === 'identity' || game.gameMode === '2v2') && this.isAlly(game, target)) {
            const targetInfo = game.gameMode === 'identity' ? `(${target.role})` : `[${target.team}]`;
            console.warn(`[AI] ${this.player.name} 尝试攻击盟友 ${target.name}${targetInfo}，已阻止`);
            target = null;
        }
        
        // 如果目标为null，尝试从非盟友中选择一个备用目标
        if (!target && (game.gameMode === 'identity' || game.gameMode === '2v2')) {
            const nonAllies = evaluation.alivePlayers.filter(p => {
                if (p === this.player || p.isDead) return false;
                return !this.isAlly(game, p);
            });
            if (nonAllies.length > 0) {
                nonAllies.sort((a, b) => a.hp - b.hp);
                target = nonAllies[0];
                const targetInfo = game.gameMode === 'identity' ? `(${target.role})` : `[${target.team}]`;
                console.log(`[AI] ${this.player.name} 选择备用目标: ${target.name}${targetInfo}`);
            }
        }
        
        // 兵粮寸断需要距离为1
        if (target && card.key === 'bingliang') {
            const distance = Utils.calculateDistance(game, this.player, target);
            if (distance > 1) {
                // 距离不够，重新选择距离为1的目标
                const alivePlayers = evaluation.alivePlayers;
                const validTargets = alivePlayers.filter(p => {
                    if (p === this.player || p.isDead) return false;
                    if (this.isAlly(game, p)) return false;
                    const dist = Utils.calculateDistance(game, this.player, p);
                    if (dist > 1) return false;
                    if (p.judging.some(j => j.key === 'bingliang')) return false;
                    return true;
                });
                if (validTargets.length > 0) {
                    validTargets.sort((a, b) => a.hp - b.hp);
                    target = validTargets[0];
                } else {
                    target = null;
                }
            }
        }
        
        if (target && (card.key === 'lebusishu' || card.key === 'shunshou')) {
            if (this.skillAdapter) {
                if (!this.skillAdapter.canBeTrickTarget(target, card.key)) {
                    const alivePlayers = evaluation.alivePlayers;
                    const validTargets = alivePlayers.filter(p => {
                        if (p === this.player || p.isDead) return false;
                        if (!this.skillAdapter.canBeTrickTarget(p, card.key)) return false;
                        if (card.key === 'lebusishu' && p.judging.some(j => j.key === 'lebusishu')) return false;
                        return true;
                    });
                    if (validTargets.length > 0) {
                        validTargets.sort((a, b) => a.hp - b.hp);
                        target = validTargets[0];
                    } else {
                        target = null;
                    }
                }
            } else {
                const qianxun = target.skills.find(s => s.name === '谦逊');
                if (qianxun) {
                    const alivePlayers = evaluation.alivePlayers;
                    const validTargets = alivePlayers.filter(p => {
                        if (p === this.player || p.isDead) return false;
                        const qx = p.skills.find(s => s.name === '谦逊');
                        if (qx) return false;
                        if (card.key === 'lebusishu' && p.judging.some(j => j.key === 'lebusishu')) return false;
                        return true;
                    });
                    if (validTargets.length > 0) {
                        validTargets.sort((a, b) => a.hp - b.hp);
                        target = validTargets[0];
                    } else {
                        target = null;
                    }
                }
            }
        }

        // 统一距离验证（杀/顺手牵羊），复用公共辅助函数 _ensureTargetInRange
        // 修复（2026-07-24）：原 selectBestTarget 中杀和顺手牵羊选目标后无距离检查
        //   导致 AI 装备诸葛连弩后出杀目标超出 range=1，或顺手牵羊目标距离 > 1
        //   兵粮寸断已有独立的距离检查（上方 line 1261-1281），此处不重复处理
        if (target) {
            const shaKeys = ['sha', 'huosha', 'leisha'];
            if (shaKeys.includes(card.key) || card.key === 'shunshou') {
                target = this._ensureTargetInRange(game, card, target, evaluation.alivePlayers);
            }
        }

        return target;
    }

    /**
     * 过滤出距离合法的目标列表（公共辅助函数）
     * 复用 Utils.calculateDistance 和 Utils.isInAttackRange 基础设施
     * @param {Game} game - 游戏实例
     * @param {Object} card - 卡牌对象
     * @param {Array} candidates - 候选目标列表
     * @returns {Array} 距离合法的目标列表
     */
    _filterTargetsByDistance(game, card, candidates) {
        if (!candidates || candidates.length === 0) return [];

        const cardKey = card.key;
        const qicai = this.player.skills.find(s => s.name === '奇才');

        // 杀类卡牌：检查攻击范围（武器 range + 距离）
        const shaKeys = ['sha', 'huosha', 'leisha'];
        if (shaKeys.includes(cardKey)) {
            return candidates.filter(p => Utils.isInAttackRange(game, this.player, p));
        }

        // 顺手牵羊：检查距离 ≤ 1（奇才无视距离）
        if (cardKey === 'shunshou') {
            if (qicai) return candidates;
            return candidates.filter(p => Utils.calculateDistance(game, this.player, p) <= 1);
        }

        // 其他卡牌：无距离限制
        return candidates;
    }

    /**
     * 确保目标在合法距离内，否则尝试找备用目标（公共辅助函数）
     * @param {Game} game - 游戏实例
     * @param {Object} card - 卡牌对象
     * @param {Object|null} target - 当前目标
     * @param {Array} alivePlayers - 存活玩家列表
     * @returns {Object|null} 距离合法的目标或 null
     */
    _ensureTargetInRange(game, card, target, alivePlayers) {
        if (!target) return null;

        // 当前目标已在合法范围内，直接返回
        const validList = this._filterTargetsByDistance(game, card, [target]);
        if (validList.length > 0) return target;

        // 当前目标不在范围内，在合法范围内找备用目标
        const candidates = alivePlayers.filter(p => {
            if (p === this.player || p.isDead) return false;
            if (game.gameMode === 'identity' || game.gameMode === '2v2') {
                if (this.isAlly(game, p)) return false;
            }
            return true;
        });
        const validTargets = this._filterTargetsByDistance(game, card, candidates);
        if (validTargets.length > 0) {
            validTargets.sort((a, b) => a.hp - b.hp);
            return validTargets[0];
        }

        return null;
    }

    select2v2Target(game, card, effectCategory, evaluation) {
        const alivePlayers = evaluation.alivePlayers;
        const myTeam = this.player.team;
        
        const enemies = alivePlayers.filter(p => p.team !== myTeam && !p.isDead);
        const allies = alivePlayers.filter(p => p.team === myTeam && !p.isDead && p !== this.player);
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
            effectCategory === CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE ||
            effectCategory === CARD_EFFECT_CATEGORIES.CONTROL ||
            effectCategory === CARD_EFFECT_CATEGORIES.DELAY_TRICK) {
            
            if (enemies.length > 0) {
                enemies.sort((a, b) => a.hp - b.hp);
                return enemies[0];
            }
            return null;
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.HEAL ||
            effectCategory === CARD_EFFECT_CATEGORIES.AOE_HEAL) {
            const lowHpAlly = allies.find(p => p.hp <= 2 && p.hp < p.maxHp);
            if (lowHpAlly) {
                return lowHpAlly;
            }
            if (this.player.hp <= 2 && this.player.hp < this.player.maxHp) {
                return this.player;
            }
        }
        
        if (enemies.length > 0) {
            enemies.sort((a, b) => a.hp - b.hp);
            return enemies[0];
        }
        
        return null;
    }

    selectEquipTarget(target, cardKey) {
        const equipPriority = [
            { slot: 'weapon', priority: 100, name: '武器' },
            { slot: 'armor', priority: 90, name: '防具' },
            { slot: 'horsePlus', priority: 70, name: '+1马' },
            { slot: 'horseMinus', priority: 60, name: '-1马' }
        ];
        
        for (const equip of equipPriority) {
            if (target.equips[equip.slot]) {
                return {
                    type: 'equip',
                    slot: equip.slot,
                    card: target.equips[equip.slot],
                    priority: equip.priority
                };
            }
        }
        
        if (target.hand.length > 0) {
            return {
                type: 'hand',
                card: null,
                priority: 50
            };
        }
        
        // 判定区有牌也可以成为顺手牵羊的目标
        if (cardKey === 'shunshou' && target.judging && target.judging.length > 0) {
            return {
                type: 'judge',
                card: null,
                priority: 40
            };
        }
        
        return null;
    }

    selectTargetForGuoheShunshou(game, card, evaluation) {
        const cardKey = card.key;
        const myRole = this.player.role;
        const alivePlayers = evaluation.alivePlayers;
        
        let enemies = [];
        let unknownPlayers = [];
        
        if (game.gameMode === 'identity') {
            if (myRole === 'lord' || myRole === 'loyalist') {
                enemies = alivePlayers.filter(p => p.role === 'rebel' || p.role === 'traitor');
                unknownPlayers = alivePlayers.filter(p => p.role !== 'lord' && p.role !== 'loyalist' && p.role !== 'rebel' && p.role !== 'traitor');
            } else if (myRole === 'rebel') {
                enemies = alivePlayers.filter(p => p.role === 'lord' || p.role === 'loyalist');
                unknownPlayers = alivePlayers.filter(p => p.role !== 'rebel' && !enemies.includes(p));
            } else {
                enemies = alivePlayers;
            }
        } else if (game.gameMode === '2v2') {
            enemies = alivePlayers.filter(p => p.team !== this.player.team);
        } else {
            enemies = alivePlayers;
        }
        
        const qicai = this.player.skills.find(s => s.name === '奇才');
        
        const candidates = [];
        
        for (const enemy of enemies) {
            if (cardKey === 'shunshou' || cardKey === 'lebusishu') {
                const qianxun = enemy.skills.find(s => s.name === '谦逊');
                if (qianxun) continue;
            }
            
            if (cardKey === 'shunshou') {
                const distance = Utils.calculateDistance(game, this.player, enemy);
                if (!qicai && distance > 1) continue;
            }
            
            const equipTarget = this.selectEquipTarget(enemy, cardKey);
            if (equipTarget) {
                candidates.push({
                    player: enemy,
                    targetInfo: equipTarget,
                    score: equipTarget.priority + (enemy.hp <= 1 ? 50 : 0)
                });
            }
        }
        
        for (const unknown of unknownPlayers) {
            if (cardKey === 'shunshou' || cardKey === 'lebusishu') {
                const qianxun = unknown.skills.find(s => s.name === '谦逊');
                if (qianxun) continue;
            }
            
            if (cardKey === 'shunshou') {
                const distance = Utils.calculateDistance(game, this.player, unknown);
                if (!qicai && distance > 1) continue;
            }
            
            const equipTarget = this.selectEquipTarget(unknown, cardKey);
            if (equipTarget) {
                const enemyProb = this.identityInference?.getEnemyProbability(unknown.id, myRole) || 0.5;
                candidates.push({
                    player: unknown,
                    targetInfo: equipTarget,
                    score: equipTarget.priority * enemyProb
                });
            }
        }
        
        if (candidates.length > 0) {
            candidates.sort((a, b) => b.score - a.score);
            return candidates[0].player;
        }
        
        return null;
    }

    selectLoyalistTarget(game, card, effectCategory, alivePlayers, evaluation) {
        const lord = evaluation.lord;
        const rebels = alivePlayers.filter(p => p.role === 'rebel' && !p.isDead);
        const traitors = alivePlayers.filter(p => p.role === 'traitor' && !p.isDead);
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
            effectCategory === CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE ||
            effectCategory === CARD_EFFECT_CATEGORIES.CONTROL ||
            effectCategory === CARD_EFFECT_CATEGORIES.DELAY_TRICK) {
            
            if (rebels.length > 0) {
                rebels.sort((a, b) => {
                    const aThreat = this.calculateThreatToLord(a, lord, game);
                    const bThreat = this.calculateThreatToLord(b, lord, game);
                    return bThreat - aThreat;
                });
                return rebels[0];
            }
            
            if (traitors.length > 0) {
                traitors.sort((a, b) => {
                    const aThreat = this.calculateThreatToLord(a, lord, game);
                    const bThreat = this.calculateThreatToLord(b, lord, game);
                    return bThreat - aThreat;
                });
                return traitors[0];
            }
            
            const unknownEnemies = alivePlayers.filter(p => 
                p !== this.player && 
                p !== lord && 
                !rebels.includes(p) && 
                !traitors.includes(p)
            );
            if (unknownEnemies.length > 0) {
                unknownEnemies.sort((a, b) => a.hp - b.hp);
                return unknownEnemies[0];
            }
            
            return null;
        }
        
        if (effectCategory === CARD_EFFECT_CATEGORIES.HEAL ||
            effectCategory === CARD_EFFECT_CATEGORIES.AOE_HEAL) {
            if (lord && lord.hp <= 2) {
                return lord;
            }
            if (this.player.hp <= 2) {
                return this.player;
            }
        }
        
        if (evaluation.biggestThreat && !this.isAlly(game, evaluation.biggestThreat)) {
            return evaluation.biggestThreat;
        }
        
        return null;
    }

    calculateThreatToLord(player, lord, game) {
        if (!lord) return this.threatMatrix.get(player.id) || 0;
        
        let threat = 0;
        
        const distance = Utils.calculateDistance(game, player, lord);
        const attackRange = player.getAttackRange();
        if (distance <= attackRange) {
            threat += 20;
        }
        
        if (player.equips.weapon) {
            threat += 15;
        }
        
        threat += player.hand.length * 3;
        
        if (player.skills.some(s => ['无双', '咆哮', '武圣', '铁骑'].includes(s.name))) {
            threat += 10;
        }
        
        threat += (player.maxHp - player.hp) * 2;
        
        return threat;
    }

    selectRebelTarget(game, card, effectCategory, alivePlayers, evaluation) {
        const lord = evaluation.lord;
        
        // 反贼的首要目标是主公
        if (lord && !lord.isDead && (
            effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
            effectCategory === CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE ||
            effectCategory === CARD_EFFECT_CATEGORIES.CONTROL ||
            effectCategory === CARD_EFFECT_CATEGORIES.DELAY_TRICK)) {
            // 优先攻击主公，不管距离（让外层逻辑判断距离）
            return lord;
        }
        
        // 其次攻击忠臣
        const loyalists = alivePlayers.filter(p => p.role === 'loyalist' && !p.isDead);
        if (loyalists.length > 0) {
            return loyalists.sort((a, b) => a.hp - b.hp)[0];
        }
        
        // 然后攻击内奸（内奸不是盟友）
        const traitors = alivePlayers.filter(p => p.role === 'traitor' && !p.isDead);
        if (traitors.length > 0) {
            return traitors.sort((a, b) => a.hp - b.hp)[0];
        }
        
        // 最后，如果场上只剩下身份不明的玩家，选择威胁最高的非盟友
        const nonAllies = alivePlayers.filter(p => {
            if (p === this.player || p.isDead) return false;
            return !this.isAlly(game, p);
        });
        
        if (nonAllies.length > 0) {
            nonAllies.sort((a, b) => {
                const threatA = this.threatMatrix.get(a.id) || 0;
                const threatB = this.threatMatrix.get(b.id) || 0;
                return threatB - threatA;
            });
            return nonAllies[0];
        }
        
        return null;
    }

    selectTraitorTarget(game, card, effectCategory, alivePlayers, evaluation) {
        const gamePhase = evaluation.gamePhase;
        const lord = evaluation.lord;
        const loyalists = alivePlayers.filter(p => p.role === 'loyalist' && !p.isDead);
        const rebels = alivePlayers.filter(p => p.role === 'rebel' && !p.isDead);
        
        if (gamePhase === 'early') {
            if (evaluation.weakestTarget) {
                return evaluation.weakestTarget;
            }
            const nonLordPlayers = alivePlayers.filter(p => p !== this.player && p !== lord && !p.isDead);
            if (nonLordPlayers.length > 0) {
                return nonLordPlayers.sort((a, b) => a.hp - b.hp)[0];
            }
            return null;
        }
        
        if (gamePhase === 'mid') {
            if (loyalists.length > rebels.length && loyalists.length > 0) {
                return loyalists.sort((a, b) => a.hp - b.hp)[0];
            }
            if (rebels.length > loyalists.length && rebels.length > 0) {
                return rebels.sort((a, b) => a.hp - b.hp)[0];
            }
            if (loyalists.length > 0) {
                return loyalists[0];
            }
            if (rebels.length > 0) {
                return rebels[0];
            }
            // 如果没有忠臣和反贼（只剩下主公），攻击主公
            if (lord && !lord.isDead) {
                return lord;
            }
        }
        
        if (gamePhase === 'late') {
            if (alivePlayers.length === 3) {
                if (loyalists.length > 0) {
                    return loyalists[0];
                }
                if (rebels.length > 0) {
                    return rebels[0];
                }
                // 如果没有忠臣和反贼，攻击主公
                if (lord && !lord.isDead) {
                    return lord;
                }
            }
            if (alivePlayers.length === 2 && lord) {
                return lord;
            }
        }
        
        if (evaluation.weakestTarget) {
            return evaluation.weakestTarget;
        }
        
        const anyTarget = alivePlayers.find(p => p !== this.player && !p.isDead);
        return anyTarget || null;
    }

    selectLordTarget(game, card, effectCategory, alivePlayers, evaluation) {
        if (effectCategory === CARD_EFFECT_CATEGORIES.DIRECT_DAMAGE ||
            effectCategory === CARD_EFFECT_CATEGORIES.ELEMENTAL_DAMAGE ||
            effectCategory === CARD_EFFECT_CATEGORIES.CONTROL ||
            effectCategory === CARD_EFFECT_CATEGORIES.DELAY_TRICK) {
            const rebels = alivePlayers.filter(p => p.role === 'rebel' && !p.isDead);
            if (rebels.length > 0) {
                return rebels.sort((a, b) => a.hp - b.hp)[0];
            }
            const traitors = alivePlayers.filter(p => p.role === 'traitor' && !p.isDead);
            if (traitors.length > 0) {
                return traitors[0];
            }
            return null;
        }
        if (evaluation.biggestThreat && !this.isAlly(game, evaluation.biggestThreat)) {
            return evaluation.biggestThreat;
        }
        return null;
    }

    // ==================== 可复用AI决策框架 ====================

    /**
     * 获取盟友列表（可复用）
     * @param {Game} game - 游戏实例
     * @param {Object} options - 筛选选项
     * @returns {Array<Player>} 盟友列表
     */
    getAllies(game, options = {}) {
        const { excludeSelf = true, requireInjured = false, requireMale = false, requireFaction = null, minHp = null } = options;
        
        return game.players.filter(p => {
            if (p.isDead) return false;
            if (excludeSelf && p === this.player) return false;
            if (!this.isAlly(game, p)) return false;
            if (requireInjured && p.hp >= p.maxHp) return false;
            if (requireMale && p.gender !== 'male') return false;
            if (requireFaction && p.faction !== requireFaction) return false;
            if (minHp !== null && p.hp < minHp) return false;
            return true;
        });
    }

    /**
     * 获取敌人列表（可复用）
     * @param {Game} game - 游戏实例
     * @param {Object} options - 筛选选项
     * @returns {Array<Player>} 敌人列表
     */
    getEnemies(game, options = {}) {
        const { requireHand = false, requireEquip = false, requireMale = false, inAttackRange = false, minHp = null } = options;
        
        return game.players.filter(p => {
            if (p.isDead) return false;
            if (p === this.player) return false;
            if (this.isAlly(game, p)) return false;
            if (requireHand && p.hand.length === 0) return false;
            if (requireEquip && !this.hasEquip(p)) return false;
            if (requireMale && p.gender !== 'male') return false;
            if (inAttackRange && !Utils.isInAttackRange(game, this.player, p)) return false;
            if (minHp !== null && p.hp < minHp) return false;
            return true;
        });
    }

    /**
     * 检查玩家是否有装备
     * @param {Player} player - 玩家
     * @returns {boolean} 是否有装备
     */
    hasEquip(player) {
        return player.equips && (player.equips.weapon || player.equips.armor || 
               player.equips.horsePlus || player.equips.horseMinus);
    }

    /**
     * 根据技能目标类型获取有效目标列表
     * @param {Object} skillMeta - 技能元数据
     * @param {Game} game - 游戏实例
     * @param {Object} options - 额外选项
     * @returns {Array<Player>} 有效目标列表
     */
    getValidSkillTargets(skillMeta, game, options = {}) {
        const targetType = skillMeta.targetType;
        const alivePlayers = game.players.filter(p => !p.isDead && p !== this.player);
        
        switch (targetType) {
            case SKILL_TARGET_TYPES.SELF:
                return [this.player];
                
            case SKILL_TARGET_TYPES.ALLY:
                return this.getAllies(game, options);
                
            case SKILL_TARGET_TYPES.ENEMY:
                return this.getEnemies(game, options);
                
            case SKILL_TARGET_TYPES.ALL:
                return game.players.filter(p => !p.isDead);
                
            case SKILL_TARGET_TYPES.ANY:
                return alivePlayers;
                
            case SKILL_TARGET_TYPES.CONDITIONAL:
                return this.getConditionalTargets(skillMeta, game, options);
                
            default:
                return alivePlayers;
        }
    }

    /**
     * 获取条件目标（特殊技能使用）
     * @param {Object} skillMeta - 技能元数据
     * @param {Game} game - 游戏实例
     * @param {Object} options - 额外选项
     * @returns {Array<Player>} 条件目标列表
     */
    getConditionalTargets(skillMeta, game, options = {}) {
        const skillId = skillMeta.id;
        
        switch (skillId) {
            case 'lijian':
                return this.getEnemies(game, { requireMale: true });
            case 'jieyin':
                return this.getAllies(game, { requireMale: true, requireInjured: true });
            case 'jijiang':
                return this.getAllies(game, { requireFaction: 'shu' });
            default:
                return game.players.filter(p => !p.isDead && p !== this.player);
        }
    }

    /**
     * 根据技能效果类型对目标进行优先级排序（可复用）
     * @param {Array<Player>} targets - 目标列表
     * @param {Object} skillMeta - 技能元数据
     * @param {Game} game - 游戏实例
     * @returns {Array<Player>} 排序后的目标列表
     */
    sortTargetsByPriority(targets, skillMeta, game) {
        const effectCategory = skillMeta.effectCategory;
        
        const sortedTargets = [...targets];
        
        switch (effectCategory) {
            case SKILL_EFFECT_CATEGORIES.BUFF_HP:
                sortedTargets.sort((a, b) => {
                    const aNeed = a.maxHp - a.hp;
                    const bNeed = b.maxHp - b.hp;
                    return bNeed - aNeed;
                });
                break;
                
            case SKILL_EFFECT_CATEGORIES.DEBUFF_CARD:
                sortedTargets.sort((a, b) => b.hand.length - a.hand.length);
                break;
                
            case SKILL_EFFECT_CATEGORIES.DAMAGE_DIRECT:
            case SKILL_EFFECT_CATEGORIES.DAMAGE_ELEMENTAL:
                sortedTargets.sort((a, b) => a.hp - b.hp);
                break;
                
            case SKILL_EFFECT_CATEGORIES.DEBUFF_CONTROL:
                sortedTargets.sort((a, b) => {
                    const aThreat = this.calculateThreat(game, a);
                    const bThreat = this.calculateThreat(game, b);
                    return bThreat - aThreat;
                });
                break;
                
            case SKILL_EFFECT_CATEGORIES.BUFF_CARD:
                sortedTargets.sort((a, b) => {
                    const aNeed = a.maxHp - a.hp;
                    const bNeed = b.maxHp - b.hp;
                    if (aNeed > 0 && bNeed <= 0) return -1;
                    if (bNeed > 0 && aNeed <= 0) return 1;
                    return a.hp - b.hp;
                });
                break;
                
            default:
                sortedTargets.sort((a, b) => a.hp - b.hp);
        }
        
        return sortedTargets;
    }

    /**
     * AOE技能风险评估（可复用）
     * @param {Object} skillMeta - 技能元数据
     * @param {Game} game - 游戏实例
     * @returns {Object} 评估结果 { shouldUse, netValue, risk, reward }
     */
    evaluateAOESkill(skillMeta, game) {
        const alivePlayers = game.players.filter(p => !p.isDead);
        const allies = alivePlayers.filter(p => p !== this.player && this.isAlly(game, p));
        const enemies = alivePlayers.filter(p => !this.isAlly(game, p) && p !== this.player);
        
        const alliesAtRisk = allies.filter(p => p.hp <= 2);
        const risk = alliesAtRisk.length * 30 + allies.length * 10;
        
        const enemiesAtRisk = enemies.filter(p => p.hp <= 2);
        const reward = enemiesAtRisk.length * 40 + enemies.length * 15;
        
        const netValue = reward - risk;
        
        const shouldUse = netValue > 0;
        
        return { shouldUse, netValue, risk, reward, alliesAtRisk, enemiesAtRisk };
    }

    /**
     * 自残类技能安全检查（可复用）
     * @param {Object} skillMeta - 技能元数据
     * @param {Game} game - 游戏实例
     * @returns {Object} 检查结果 { safe, reason }
     */
    checkSelfHarmSafety(skillMeta, game) {
        const hp = this.player.hp;
        const hand = this.player.hand;
        const skillId = skillMeta.id;
        
        if (hp <= 1) {
            return { safe: false, reason: 'HP过低' };
        }
        
        const hasTao = hand.some(c => c.key === 'tao');
        const hasJijiu = this.player.skills.some(s => s.name === '急救') && 
                         hand.some(c => c.suit === SUITS.HEART || c.suit === SUITS.DIAMOND);
        const canSaveSelf = hasTao || hasJijiu;
        
        if (skillId === 'kurou') {
            if (hp <= 2) {
                return { safe: false, reason: 'HP<=2，苦肉风险过高' };
            }
            if (hp === 3 && !canSaveSelf) {
                return { safe: false, reason: 'HP=3且无自救手段' };
            }
        }
        
        return { safe: true, reason: null };
    }

    /**
     * 获取身份倍率
     * @param {Object} skillMeta - 技能元数据
     * @returns {number} 身份倍率
     */
    getIdentityMultiplier(skillMeta) {
        const role = this.player.role;
        const multipliers = skillMeta.identityMultipliers || {};
        return multipliers[role] || 1.0;
    }

    /**
     * 获取局势倍率
     * @param {Object} skillMeta - 技能元数据
     * @param {Object} evaluation - 局势评估
     * @returns {number} 局势倍率
     */
    getSituationMultiplier(skillMeta, evaluation) {
        let multiplier = 1.0;
        
        if (evaluation.shouldBeDefensive) {
            if (skillMeta.effectCategory === SKILL_EFFECT_CATEGORIES.BUFF_HP ||
                skillMeta.effectCategory === SKILL_EFFECT_CATEGORIES.BUFF_DEFENSE) {
                multiplier *= 1.5;
            }
        }
        
        if (evaluation.shouldBeAggressive) {
            if (skillMeta.effectCategory === SKILL_EFFECT_CATEGORIES.DAMAGE_DIRECT ||
                skillMeta.effectCategory === SKILL_EFFECT_CATEGORIES.DAMAGE_ELEMENTAL ||
                skillMeta.effectCategory === SKILL_EFFECT_CATEGORIES.DEBUFF_CARD) {
                multiplier *= 1.3;
            }
        }
        
        return multiplier;
    }

    /**
     * 统一的技能使用决策（可复用）
     * @param {Object} skillMeta - 技能元数据
     * @param {Game} game - 游戏实例
     * @param {Object} evaluation - 局势评估
     * @param {Object} options - 目标筛选选项
     * @returns {Object} 决策结果 { shouldUse, targets, value, reason }
     */
    decideSkillUsage(skillMeta, game, evaluation, options = {}) {
        const skillId = skillMeta.id;
        
        if (skillMeta.effectCategory === SKILL_EFFECT_CATEGORIES.DAMAGE_AOE) {
            const aoeEval = this.evaluateAOESkill(skillMeta, game);
            if (!aoeEval.shouldUse) {
                return { shouldUse: false, reason: 'AOE风险过高', targets: [], value: aoeEval.netValue };
            }
            return { shouldUse: true, targets: [], value: aoeEval.netValue };
        }
        
        if (skillMeta.selfHarm || skillId === 'kurou') {
            const safetyCheck = this.checkSelfHarmSafety(skillMeta, game);
            if (!safetyCheck.safe) {
                return { shouldUse: false, reason: safetyCheck.reason, targets: [], value: 0 };
            }
        }
        
        const validTargets = this.getValidSkillTargets(skillMeta, game, options);
        
        if (skillMeta.targetType !== SKILL_TARGET_TYPES.SELF && validTargets.length === 0) {
            return { shouldUse: false, reason: '无有效目标', targets: [], value: 0 };
        }
        
        const sortedTargets = this.sortTargetsByPriority(validTargets, skillMeta, game);
        
        const baseValue = skillMeta.baseValue || 50;
        const identityMultiplier = this.getIdentityMultiplier(skillMeta);
        const situationMultiplier = this.getSituationMultiplier(skillMeta, evaluation);
        const value = baseValue * identityMultiplier * situationMultiplier;
        
        return { shouldUse: true, targets: sortedTargets, value };
    }

    /**
     * 裸衣技能决策
     * @param {Game} game - 游戏实例
     * @returns {Object} 决策结果
     */
    decideLuoyi(game) {
        const hand = this.player.hand;
        const hasSha = hand.some(c => c.key === 'sha');
        const hasJuedou = hand.some(c => c.key === 'juedou');
        
        if (!hasSha && !hasJuedou) {
            return { shouldUse: false, reason: '无杀或决斗' };
        }
        
        const enemies = this.getEnemies(game, { inAttackRange: true });
        if (enemies.length === 0) {
            return { shouldUse: false, reason: '无攻击范围内敌人' };
        }
        
        return { shouldUse: true };
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AdvancedAI };
}
