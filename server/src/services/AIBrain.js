import { Player } from '../models/Player.js';
import { Card } from '../models/Deck.js';

export class AIBrain {
    constructor(gameEngine) {
        this.gameEngine = gameEngine;
        this.decisionTimeout = 5000;
        this.aggressionLevel = 0.5;
        this.riskTolerance = 0.3;
    }

    async makeDecision(player, decisionType, context = {}) {
        const startTime = Date.now();

        switch (decisionType) {
            case 'useCard':
                return this.decideUseCard(player, context);
            case 'useSkill':
                return this.decideUseSkill(player, context);
            case 'respond':
                return this.decideRespond(player, context);
            case 'selectTarget':
                return this.decideSelectTarget(player, context);
            case 'discard':
                return this.decideDiscard(player, context);
            case 'judge':
                return this.decideJudge(player, context);
            default:
                return { action: 'pass' };
        }
    }

    decideUseCard(player, context) {
        const handCards = player.handCards;
        if (handCards.length === 0) {
            return { action: 'pass' };
        }

        const pureProfitDecision = this.tryUsePureProfitCard(player);
        if (pureProfitDecision) return pureProfitDecision;

        const otherCardDecision = this.tryUseOtherCard(player);
        if (otherCardDecision) return otherCardDecision;

        return { action: 'pass' };
    }

    decideUseSkill(player, context) {
        const skills = player.skills || [];
        const skillNames = skills.map(s => typeof s === 'string' ? s : s.name);

        if (skillNames.includes('tuxi')) {
            const decision = this.decideTuxi(player);
            if (decision) return decision;
        }

        if (skillNames.includes('luoyi')) {
            const decision = this.decideLuoyi(player);
            if (decision) return decision;
        }

        if (skillNames.includes('rende')) {
            const decision = this.decideRende(player);
            if (decision) return decision;
        }

        if (skillNames.includes('zhiheng')) {
            const decision = this.decideZhiheng(player);
            if (decision) return decision;
        }

        if (skillNames.includes('fanjian')) {
            const decision = this.decideFanjian(player);
            if (decision) return decision;
        }

        if (skillNames.includes('lijian')) {
            const decision = this.decideLijian(player);
            if (decision) return decision;
        }

        if (skillNames.includes('qingnang')) {
            const decision = this.decideQingnang(player);
            if (decision) return decision;
        }

        if (skillNames.includes('guose')) {
            const decision = this.decideGuose(player);
            if (decision) return decision;
        }

        if (skillNames.includes('kurou')) {
            const decision = this.decideKurou(player);
            if (decision) return decision;
        }

        if (skillNames.includes('jieyin')) {
            const decision = this.decideJieyin(player);
            if (decision) return decision;
        }

        if (skillNames.includes('jijiang')) {
            const decision = this.decideJijiang(player);
            if (decision) return decision;
        }

        if (skillNames.includes('wusheng')) {
            const decision = this.decideWusheng(player);
            if (decision) return decision;
        }

        if (skillNames.includes('longdan')) {
            const decision = this.decideLongdan(player);
            if (decision) return decision;
        }

        if (skillNames.includes('qixi')) {
            const decision = this.decideQixi(player);
            if (decision) return decision;
        }

        if (skillNames.includes('lianhuan')) {
            const decision = this.decideLianhuan(player);
            if (decision) return decision;
        }

        if (skillNames.includes('guancheng')) {
            const decision = this.decideGuancheng(player);
            if (decision) return decision;
        }

        if (skillNames.includes('wushuang')) {
            const decision = this.decideWushuang(player);
            if (decision) return decision;
        }

        if (skillNames.includes('leiji')) {
            const decision = this.decideLeiji(player);
            if (decision) return decision;
        }

        if (skillNames.includes('guidao')) {
            const decision = this.decideGuidao(player);
            if (decision) return decision;
        }

        if (skillNames.includes('fangtian')) {
            const decision = this.decideFangtian(player);
            if (decision) return decision;
        }

        if (skillNames.includes('qingguo')) {
            const decision = this.decideQingguo(player);
            if (decision) return decision;
        }

        if (skillNames.includes('wushuang')) {
            const decision = this.decideWushuang(player);
            if (decision) return decision;
        }

        if (skillNames.includes('pangu')) {
            const decision = this.decidePangu(player);
            if (decision) return decision;
        }

        if (skillNames.includes('pili')) {
            const decision = this.decidePili(player);
            if (decision) return decision;
        }

        if (skillNames.includes('kuishen')) {
            const decision = this.decideKuishen(player);
            if (decision) return decision;
        }

        if (skillNames.includes('beifa')) {
            const decision = this.decideBeifa(player);
            if (decision) return decision;
        }

        if (skillNames.includes('duanliang')) {
            const decision = this.decideDuanliang(player);
            if (decision) return decision;
        }

        if (skillNames.includes('juece')) {
            const decision = this.decideJuece(player);
            if (decision) return decision;
        }

        if (skillNames.includes('liuli')) {
            const decision = this.decideLiuli(player);
            if (decision) return decision;
        }

        if (skillNames.includes('mingshi')) {
            const decision = this.decideMingshi(player);
            if (decision) return decision;
        }

        if (skillNames.includes('yinzhi')) {
            const decision = this.decideYinzhi(player);
            if (decision) return decision;
        }

        if (skillNames.includes('tianji')) {
            const decision = this.decideTianji(player);
            if (decision) return decision;
        }

        return { action: 'pass' };
    }

    decideRespond(player, context) {
        const { cardType, source } = context;

        if (cardType === 'sha') {
            const hasShan = player.handCards.some(c => c.key === 'shan');
            if (hasShan && this.shouldRespondToSha(player, source)) {
                return {
                    action: 'respond',
                    cardId: player.handCards.find(c => c.key === 'shan').id,
                    respond: true
                };
            }
        }

        if (cardType === 'juedou') {
            const hasSha = player.handCards.some(c => c.key === 'sha');
            if (hasSha && this.shouldRespondToJuedou(player, source)) {
                return {
                    action: 'respond',
                    cardId: player.handCards.find(c => c.key === 'sha').id,
                    respond: true
                };
            }
        }

        if (cardType === 'trick') {
            const hasWuxie = player.handCards.some(c => c.key === 'wuxie');
            if (hasWuxie && this.shouldUseWuxie(player, context)) {
                return {
                    action: 'respond',
                    cardId: player.handCards.find(c => c.key === 'wuxie').id,
                    respond: true
                };
            }
        }

        return { action: 'respond', respond: false };
    }

    decideSelectTarget(player, context) {
        const { skillId, availableTargets } = context;

        if (!availableTargets || availableTargets.length === 0) {
            return { targetIds: [] };
        }

        switch (skillId) {
            case 'tuxi':
                return this.selectTuxiTargets(availableTargets);
            case 'shunshou':
                return this.selectShunshouTarget(player, availableTargets);
            case 'guohe':
                return this.selectGuoheTarget(player, availableTargets);
            default:
                return { targetIds: [availableTargets[0].id] };
        }
    }

    decideDiscard(player, context) {
        const { maxDiscard } = context;
        if (maxDiscard <= 0) {
            return { cardIds: [] };
        }

        const handCards = [...player.handCards];
        const toDiscard = [];

        const sortedCards = handCards.sort((a, b) => {
            const valueA = this.getCardValue(a, player);
            const valueB = this.getCardValue(b, player);
            return valueA - valueB;
        });

        for (let i = 0; i < maxDiscard && i < sortedCards.length; i++) {
            toDiscard.push(sortedCards[i].id);
        }

        return { cardIds: toDiscard };
    }

    decideJudge(player, context) {
        return { action: 'pass' };
    }

    tryUsePureProfitCard(player) {
        const handCards = player.handCards;

        const wuzhongCards = handCards.filter(c => c.key === 'wuzhong');
        if (wuzhongCards.length > 0) {
            return { action: 'useCard', cardId: wuzhongCards[0].id, targetIds: [] };
        }

        const shunshouCards = handCards.filter(c => c.key === 'shunshou');
        if (shunshouCards.length > 0) {
            const target = this.findBestShunshouTarget(player);
            if (target) {
                return { action: 'useCard', cardId: shunshouCards[0].id, targetIds: [target.id] };
            }
        }

        const lebusishuCards = handCards.filter(c => c.key === 'lebusishu');
        if (lebusishuCards.length > 0) {
            const target = this.findBestLebusishuTarget(player);
            if (target) {
                return { action: 'useCard', cardId: lebusishuCards[0].id, targetIds: [target.id] };
            }
        }

        const taoCards = handCards.filter(c => c.key === 'tao');
        if (taoCards.length > 0 && player.hp < player.maxHp) {
            return { action: 'useCard', cardId: taoCards[0].id, targetIds: [player.id] };
        }

        return null;
    }

    tryUseOtherCard(player) {
        const handCards = player.handCards;

        const shaCards = handCards.filter(c => c.key === 'sha');
        const validTargets = this.getValidShaTargets(player);
        const shaCount = this.gameEngine.shaCount.get(player.id) || 0;
        const shaLimit = this.gameEngine.getShaLimit ? this.gameEngine.getShaLimit(player) : 1;
        const canUseSha = shaCount < shaLimit;

        if (shaCards.length > 0 && validTargets.length > 0 && canUseSha) {
            const target = this.selectBestAttackTarget(player, validTargets);
            if (target) {
                return { action: 'useCard', cardId: shaCards[0].id, targetIds: [target.id] };
            }
        }

        const juedouCards = handCards.filter(c => c.key === 'juedou');
        if (juedouCards.length > 0) {
            const juedouDecision = this.evaluateJuedou(player);
            if (juedouDecision) {
                return { action: 'useCard', cardId: juedouCards[0].id, targetIds: [juedouDecision.targetId] };
            }
        }

        const huogongCards = handCards.filter(c => c.key === 'huogong');
        if (huogongCards.length > 0) {
            const huogongDecision = this.evaluateHuogong(player);
            if (huogongDecision) {
                return { action: 'useCard', cardId: huogongCards[0].id, targetIds: [huogongDecision.targetId] };
            }
        }

        const nanmanCards = handCards.filter(c => c.key === 'nanman');
        if (nanmanCards.length > 0) {
            const nanmanMultiplier = this.evaluateAOE(player, 'nanman');
            if (nanmanMultiplier >= 0.8) {
                return { action: 'useCard', cardId: nanmanCards[0].id, targetIds: [] };
            }
        }

        const wanjianCards = handCards.filter(c => c.key === 'wanjian');
        if (wanjianCards.length > 0) {
            const wanjianMultiplier = this.evaluateAOE(player, 'wanjian');
            if (wanjianMultiplier >= 0.8) {
                return { action: 'useCard', cardId: wanjianCards[0].id, targetIds: [] };
            }
        }

        const guoheCards = handCards.filter(c => c.key === 'guohe');
        if (guoheCards.length > 0) {
            const target = this.findBestGuoheTarget(player);
            if (target) {
                return { action: 'useCard', cardId: guoheCards[0].id, targetIds: [target.id] };
            }
        }

        const bingliangCards = handCards.filter(c => c.key === 'bingliang');
        if (bingliangCards.length > 0) {
            const target = this.findBestBingliangTarget(player);
            if (target) {
                return { action: 'useCard', cardId: bingliangCards[0].id, targetIds: [target.id] };
            }
        }

        const tiesuoCards = handCards.filter(c => c.key === 'tiesuo');
        if (tiesuoCards.length > 0) {
            const tiesuoDecision = this.evaluateTiesuo(player);
            if (tiesuoDecision) {
                return { action: 'useCard', cardId: tiesuoCards[0].id, targetIds: tiesuoDecision.targetIds };
            }
        }

        const jiedaoCards = handCards.filter(c => c.key === 'jiedao');
        if (jiedaoCards.length > 0) {
            const jiedaoDecision = this.evaluateJiedao(player);
            if (jiedaoDecision) {
                return { action: 'useCard', cardId: jiedaoCards[0].id, targetIds: [jiedaoDecision.weaponHolderId, jiedaoDecision.targetId] };
            }
        }

        const wuguCards = handCards.filter(c => c.key === 'wugu');
        if (wuguCards.length > 0) {
            const wuguMultiplier = this.evaluateWugu(player);
            if (wuguMultiplier >= 0.7) {
                return { action: 'useCard', cardId: wuguCards[0].id, targetIds: [] };
            }
        }

        const taoyuanCards = handCards.filter(c => c.key === 'taoyuan');
        if (taoyuanCards.length > 0) {
            const taoyuanMultiplier = this.evaluateTaoyuan(player);
            if (taoyuanMultiplier >= 1.0) {
                return { action: 'useCard', cardId: taoyuanCards[0].id, targetIds: [] };
            }
        }

        const jiuCards = handCards.filter(c => c.key === 'jiu');
        if (jiuCards.length > 0 && shaCards.length > 0 && validTargets.length > 0) {
            return { action: 'useCard', cardId: jiuCards[0].id, targetIds: [player.id] };
        }

        const equipCards = handCards.filter(c => c.type === 'equip');
        if (equipCards.length > 0) {
            return { action: 'useCard', cardId: equipCards[0].id, targetIds: [player.id] };
        }

        return null;
    }

    findBestShunshouTarget(player) {
        const enemies = this.getEnemies(player);
        const validTargets = enemies.filter(p => {
            if (this.gameEngine.calculateDistance(player, p) > 1) return false;
            return p.handCards.length > 0 || p.equipments?.weapon || p.equipments?.armor || 
                p.equipments?.horseMinus || p.equipments?.horsePlus ||
                (p.judgeCards && p.judgeCards.length > 0);
        });
        if (validTargets.length === 0) return null;

        validTargets.sort((a, b) => {
            const valueA = this.evaluateTargetValue(a);
            const valueB = this.evaluateTargetValue(b);
            return valueB - valueA;
        });
        return validTargets[0];
    }

    findBestGuoheTarget(player) {
        const enemies = this.getEnemies(player);
        const validTargets = enemies.filter(p =>
            p.handCards.length > 0 || p.equipments?.weapon || p.equipments?.armor || 
            p.equipments?.horseMinus || p.equipments?.horsePlus ||
            (p.judgeCards && p.judgeCards.length > 0)
        );
        if (validTargets.length === 0) return null;

        validTargets.sort((a, b) => {
            const valueA = this.evaluateTargetValue(a);
            const valueB = this.evaluateTargetValue(b);
            return valueB - valueA;
        });
        return validTargets[0];
    }

    findBestLebusishuTarget(player) {
        const enemies = this.getEnemies(player);
        const validTargets = enemies.filter(p =>
            !(p.judgeCards && p.judgeCards.some(j => j.key === 'lebusishu'))
        );
        if (validTargets.length === 0) return null;

        validTargets.sort((a, b) => {
            let scoreA = 0;
            let scoreB = 0;
            if (a.handCards.length >= 3) scoreA += 30;
            if (b.handCards.length >= 3) scoreB += 30;
            if (a.equipments?.weapon || a.equipments?.armor) scoreA += 25;
            if (b.equipments?.weapon || b.equipments?.armor) scoreB += 25;
            if (a.hp >= 3) scoreA += 15;
            if (b.hp >= 3) scoreB += 15;
            return scoreB - scoreA;
        });
        return validTargets[0];
    }

    findBestBingliangTarget(player) {
        const enemies = this.getEnemies(player);
        const validTargets = enemies.filter(p => {
            if (this.gameEngine.calculateDistance(player, p) > 1) return false;
            return !(p.judgeCards && p.judgeCards.some(j => j.key === 'bingliang'));
        });
        if (validTargets.length === 0) return null;

        validTargets.sort((a, b) => {
            let scoreA = 0;
            let scoreB = 0;
            if (a.handCards.length <= 1) scoreA += 40;
            if (b.handCards.length <= 1) scoreB += 40;
            if (a.handCards.length <= 3) scoreA += 20;
            if (b.handCards.length <= 3) scoreB += 20;
            if (a.equipments?.weapon || a.equipments?.armor) scoreA += 25;
            if (b.equipments?.weapon || b.equipments?.armor) scoreB += 25;
            return scoreB - scoreA;
        });
        return validTargets[0];
    }

    evaluateTargetValue(target) {
        let value = 0;
        value += target.handCards.length * 5;
        if (target.equipments?.weapon) value += 15;
        if (target.equipments?.armor) value += 15;
        if (target.equipments?.horseMinus) value += 10;
        if (target.equipments?.horsePlus) value += 10;
        value += (target.maxHp - target.hp) * 3;
        if (target.judgeCards && target.judgeCards.length > 0) value += 8;
        return value;
    }

    evaluateJuedou(player) {
        const enemies = this.getEnemies(player);
        if (enemies.length === 0) return null;

        let multiplier = 1.0;
        const hasSha = player.handCards.some(c => c.key === 'sha');
        const hasJiu = player.handCards.some(c => c.key === 'jiu');
        if (hasSha || hasJiu) {
            multiplier *= 1.5;
        }

        const handDiff = player.handCards.length - enemies[0].handCards.length;
        if (handDiff > 2) {
            multiplier *= 1.2;
        }

        enemies.sort((a, b) => a.hp - b.hp);
        if (enemies[0].hp <= 2) {
            multiplier *= 1.4;
        }

        if (multiplier >= 1.0) {
            return { targetId: enemies[0].id };
        }
        return null;
    }

    evaluateHuogong(player) {
        const enemies = this.getEnemies(player);
        if (enemies.length === 0) return null;

        let multiplier = 1.0;
        const handCount = player.handCards.length;
        if (handCount >= 6) multiplier *= 1.6;
        else if (handCount >= 4) multiplier *= 1.3;
        else if (handCount >= 3) multiplier *= 1.1;

        const validTargets = enemies.filter(e =>
            e.handCards.length > 0
        );
        if (validTargets.length === 0) return null;

        validTargets.sort((a, b) => a.hp - b.hp);
        if (validTargets[0].hp <= 1) multiplier *= 1.8;
        else if (validTargets[0].hp <= 2) multiplier *= 1.4;
        else if (validTargets[0].hp <= 3) multiplier *= 1.1;

        if (multiplier >= 1.0) {
            return { targetId: validTargets[0].id };
        }
        return null;
    }

    evaluateAOE(player, cardKey) {
        let multiplier = 1.0;
        const enemies = this.getEnemies(player);
        const allies = this.getAllies(player);

        if (enemies.length > allies.length) {
            multiplier *= 1.3;
        } else if (enemies.length < allies.length) {
            multiplier *= 0.7;
        }

        const lowHpEnemies = enemies.filter(e => e.hp <= 2);
        if (lowHpEnemies.length >= 1) {
            multiplier *= 1.2;
        }

        const lowHpAllies = allies.filter(e => e.hp <= 2);
        if (lowHpAllies.length >= 1) {
            multiplier *= 0.6;
        }

        if (cardKey === 'nanman' && player.hp <= 2) {
            const hasTao = player.handCards.some(c => c.key === 'tao');
            if (!hasTao) multiplier *= 0.5;
        }

        if (cardKey === 'wanjian' && player.hp <= 2) {
            const hasShan = player.handCards.some(c => c.key === 'shan');
            if (!hasShan) multiplier *= 0.5;
        }

        return multiplier;
    }

    evaluateTaoyuan(player) {
        let multiplier = 1.0;
        const allies = this.getAllies(player).concat([player]);
        const enemies = this.getEnemies(player);

        const allyHeal = allies.reduce((sum, p) => sum + Math.min(1, p.maxHp - p.hp), 0);
        const enemyHeal = enemies.reduce((sum, p) => sum + Math.min(1, p.maxHp - p.hp), 0);

        if (allyHeal > enemyHeal) {
            multiplier *= 1.5;
        } else if (allyHeal < enemyHeal) {
            multiplier *= 0.4;
        }

        return multiplier;
    }

    evaluateWugu(player) {
        let multiplier = 1.2;
        const enemies = this.getEnemies(player);
        const allies = this.getAllies(player);

        if (enemies.length > allies.length) {
            multiplier *= 1.2;
        }

        const lowHpEnemies = enemies.filter(e => e.hp <= 2);
        if (lowHpEnemies.length >= 2) {
            multiplier *= 1.3;
        }

        return multiplier;
    }

    evaluateTiesuo(player) {
        const enemies = this.getEnemies(player);
        const unchainedEnemies = enemies.filter(p => !p.chained);
        const chainedAllies = this.getAllies(player).filter(p => p.chained);

        let multiplier = 1.0;

        const hasElementalDamage = player.handCards.some(c => 
            ['huosha', 'leisha', 'bing_sha'].includes(c.key) || c.key === 'huogong'
        );
        if (hasElementalDamage && unchainedEnemies.length > 0) {
            multiplier *= 1.8;
        } else if (hasElementalDamage && unchainedEnemies.length === 0) {
            multiplier *= 0.6;
        } else if (chainedAllies.length > 0) {
            multiplier *= 1.3;
        } else {
            multiplier *= 0.5;
        }

        if (unchainedEnemies.length >= 2 && multiplier >= 0.8) {
            const targets = unchainedEnemies.slice(0, 2);
            return { targetIds: targets.map(t => t.id) };
        } else if (unchainedEnemies.length >= 1 && chainedAllies.length >= 1 && multiplier >= 0.8) {
            return { targetIds: [unchainedEnemies[0].id, chainedAllies[0].id] };
        } else if (chainedAllies.length >= 1 && multiplier >= 0.8) {
            return { targetIds: [chainedAllies[0].id] };
        }
        return null;
    }

    evaluateJiedao(player) {
        const potentialHolders = this.gameEngine.players.filter(p =>
            !p.isDead && p.id !== player.id && p.equipments?.weapon
        );

        if (potentialHolders.length === 0) return null;

        const enemies = this.getEnemies(player);
        const allies = this.getAllies(player);

        const validOptions = [];

        for (const holder of potentialHolders) {
            const isHolderEnemy = enemies.some(e => e.id === holder.id);
            const isHolderAlly = allies.some(a => a.id === holder.id);

            const attackTargets = [];

            if (isHolderEnemy) {
                for (const enemy of enemies) {
                    if (enemy.id === holder.id) continue;
                    if (this.gameEngine.isInAttackRange(holder, enemy)) {
                        attackTargets.push({ target: enemy, isEnemy: true });
                    }
                }
                for (const ally of allies) {
                    if (this.gameEngine.isInAttackRange(holder, ally)) {
                        attackTargets.push({ target: ally, isEnemy: false });
                    }
                }
            } else if (isHolderAlly) {
                for (const enemy of enemies) {
                    if (this.gameEngine.isInAttackRange(holder, enemy)) {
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

        if (validOptions.length === 0) return null;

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
            if (bestOption.holder.handCards.length > 0) {
                // ally with hand cards - good
            } else {
                return null;
            }
        }

        const bestTarget = bestOption.attackTargets.find(t => t.isEnemy) || bestOption.attackTargets[0];

        if (!bestTarget.isEnemy) {
            bestOption.attackTargets.sort((a, b) => {
                let scoreA = b.target.hp + b.target.handCards.length * 2;
                let scoreB = a.target.hp + a.target.handCards.length * 2;
                return scoreB - scoreA;
            });
            const safeTarget = bestOption.attackTargets[0];
            return {
                weaponHolderId: bestOption.holder.id,
                targetId: safeTarget.target.id
            };
        }

        return {
            weaponHolderId: bestOption.holder.id,
            targetId: bestTarget.target.id
        };
    }

    decideTuxi(player) {
        const validTargets = this.getTuxiTargets(player);
        if (validTargets.length === 0) return null;

        let use = true;
        const enemyHandCount = validTargets.reduce((sum, t) => sum + t.handCards.length, 0);
        if (enemyHandCount < 3 && validTargets.length < 2) {
            use = false;
        }

        if (use) {
            const targets = validTargets.slice(0, Math.min(2, validTargets.length));
            return { action: 'useSkill', skillId: 'tuxi', targetIds: targets.map(t => t.id) };
        }
        return null;
    }

    decideLuoyi(player) {
        if (player.handCards.length < 2) return null;
        const hasStrongAttack = player.handCards.some(c =>
            c.key === 'sha' || c.key === 'juedou' || c.key === 'nanman'
        );
        if (hasStrongAttack) {
            return { action: 'useSkill', skillId: 'luoyi', targetIds: [] };
        }
        return null;
    }

    decideRende(player) {
        const allies = this.getAllies(player);
        if (allies.length === 0) return null;
        if (player.handCards.length < 2) return null;

        allies.sort((a, b) => {
            const hpDiffA = a.maxHp - a.hp;
            const hpDiffB = b.maxHp - b.hp;
            if (hpDiffA !== hpDiffB) return hpDiffB - hpDiffA;
            return a.handCards.length - b.handCards.length;
        });

        return { action: 'useSkill', skillId: 'rende', targetIds: [allies[0].id] };
    }

    decideZhiheng(player) {
        if (player.handCards.length < 2) return null;

        let multiplier = 1.0;
        if (player.handCards.length >= 4) multiplier *= 1.5;

        if (multiplier >= 1.0) {
            return { action: 'useSkill', skillId: 'zhiheng', targetIds: [] };
        }
        return null;
    }

    decideFanjian(player) {
        const enemies = this.getEnemies(player);
        if (enemies.length === 0 || player.handCards.length === 0) return null;

        enemies.sort((a, b) => {
            if (a.hp !== b.hp) return a.hp - b.hp;
            return a.handCards.length - b.handCards.length;
        });

        return { action: 'useSkill', skillId: 'fanjian', targetIds: [enemies[0].id] };
    }

    decideLijian(player) {
        const maleEnemies = this.getEnemies(player).filter(p => p.gender === 'male');
        if (maleEnemies.length < 2 || player.handCards.length === 0) return null;

        maleEnemies.sort((a, b) => b.handCards.length - a.handCards.length);
        const target1 = maleEnemies[0];
        const target2 = maleEnemies[1];

        return { action: 'useSkill', skillId: 'lijian', targetIds: [target1.id, target2.id] };
    }

    decideQingnang(player) {
        if (player.handCards.length === 0) return null;

        const injuredAllies = this.getAllies(player).filter(p => p.hp < p.maxHp).concat([player]).filter(p => p.hp < p.maxHp);
        if (injuredAllies.length === 0) return null;

        injuredAllies.sort((a, b) => a.hp - b.hp);
        return { action: 'useSkill', skillId: 'qingnang', targetIds: [injuredAllies[0].id] };
    }

    decideGuose(player) {
        const hasHandDiamond = player.handCards.some(c => c.suit === 'diamond');
        const hasEquipDiamond = Object.values(player.equipments || {}).some(e => e !== null && e.suit === 'diamond');
        if (!hasHandDiamond && !hasEquipDiamond) return null;

        const enemies = this.getEnemies(player).filter(p =>
            !(p.judgeCards && p.judgeCards.some(j => j.key === 'lebusishu'))
        );
        if (enemies.length === 0) return null;

        enemies.sort((a, b) => b.handCards.length - a.handCards.length);
        return { action: 'useSkill', skillId: 'guose', targetIds: [enemies[0].id] };
    }

    decideKurou(player) {
        if (player.hp <= 2) return null;
        if (player.hp === 3) {
            const hasTao = player.handCards.some(c => c.key === 'tao');
            if (!hasTao) return null;
        }
        return { action: 'useSkill', skillId: 'kurou', targetIds: [] };
    }

    decideJieyin(player) {
        if (player.handCards.length < 2 || player.hp < 2) return null;

        const injuredMaleAllies = this.getAllies(player).filter(p =>
            p.gender === 'male' && p.hp < p.maxHp
        );
        if (injuredMaleAllies.length === 0) return null;

        injuredMaleAllies.sort((a, b) => a.hp - b.hp);
        return { action: 'useSkill', skillId: 'jieyin', targetIds: [injuredMaleAllies[0].id] };
    }

    decideJijiang(player) {
        const validTargets = this.getValidShaTargets(player);
        if (validTargets.length === 0) return null;

        const shaCount = this.gameEngine.shaCount.get(player.id) || 0;
        const shaLimit = this.gameEngine.getShaLimit ? this.gameEngine.getShaLimit(player) : 1;
        if (shaCount >= shaLimit) return null;

        const hasSha = player.handCards.some(c => c.key === 'sha');
        if (hasSha) return null;

        const shuAllies = this.getAllies(player).filter(p =>
            (p.faction === 'shu' || (p.hero?.faction === 'shu'))
        );
        if (shuAllies.length === 0) return null;

        const target = this.selectBestAttackTarget(player, validTargets);
        if (target) {
            return { action: 'useSkill', skillId: 'jijiang', targetIds: [target.id] };
        }
        return null;
    }

    decideWusheng(player) {
        const validTargets = this.getValidShaTargets(player);
        if (validTargets.length === 0) return null;

        const shaCount = this.gameEngine.shaCount.get(player.id) || 0;
        const shaLimit = this.gameEngine.getShaLimit ? this.gameEngine.getShaLimit(player) : 1;
        if (shaCount >= shaLimit) return null;

        const hasSha = player.handCards.some(c => c.key === 'sha');
        if (hasSha) return null;

        const redCards = player.handCards.filter(c =>
            c.suit === 'heart' || c.suit === 'diamond'
        );
        if (redCards.length === 0) return null;

        const target = this.selectBestAttackTarget(player, validTargets);
        if (target) {
            return { action: 'useSkill', skillId: 'wusheng', targetIds: [target.id] };
        }
        return null;
    }

    decideLongdan(player) {
        const validTargets = this.getValidShaTargets(player);
        if (validTargets.length === 0) return null;

        const shaCount = this.gameEngine.shaCount.get(player.id) || 0;
        const shaLimit = this.gameEngine.getShaLimit ? this.gameEngine.getShaLimit(player) : 1;
        if (shaCount >= shaLimit) return null;

        const hasSha = player.handCards.some(c => c.key === 'sha');
        if (hasSha) return null;

        const shanCards = player.handCards.filter(c => c.key === 'shan');
        if (shanCards.length === 0) return null;

        const target = this.selectBestAttackTarget(player, validTargets);
        if (target) {
            return { action: 'useSkill', skillId: 'longdan', targetIds: [target.id] };
        }
        return null;
    }

    decideQixi(player) {
        const enemies = this.getEnemies(player);
        const validTargets = enemies.filter(p =>
            p.handCards.length > 0 || p.equipments?.weapon || p.equipments?.armor || 
            p.equipments?.horseMinus || p.equipments?.horsePlus ||
            (p.judgeCards && p.judgeCards.length > 0)
        );
        if (validTargets.length === 0) return null;

        const hasBlackCards = player.handCards.some(c =>
            c.suit === 'spade' || c.suit === 'club'
        );
        if (!hasBlackCards) return null;

        const target = this.findBestGuoheTarget(player);
        if (target) {
            return { action: 'useSkill', skillId: 'qixi', targetIds: [target.id] };
        }
        return null;
    }

    decideLianhuan(player) {
        const enemies = this.getEnemies(player);
        const unchainedEnemies = enemies.filter(p => !p.chained);
        if (unchainedEnemies.length < 2) return null;

        const hasFireDamage = player.handCards.some(c => 
            c.element === 'fire' || c.key === 'juedou'
        );
        let multiplier = hasFireDamage ? 1.8 : 0.5;

        if (multiplier >= 0.8) {
            const targets = unchainedEnemies.slice(0, 2);
            return { action: 'useSkill', skillId: 'lianhuan', targetIds: targets.map(t => t.id) };
        }
        return null;
    }

    decideGuancheng(player) {
        return { action: 'useSkill', skillId: 'guancheng', targetIds: [] };
    }

    decideWushuang(player) {
        return null;
    }

    decideLeiji(player) {
        const enemies = this.getEnemies(player);
        if (enemies.length === 0) return null;

        enemies.sort((a, b) => a.hp - b.hp);
        return { action: 'useSkill', skillId: 'leiji', targetIds: [enemies[0].id] };
    }

    decideGuidao(player) {
        return { action: 'useSkill', skillId: 'guidao', targetIds: [] };
    }

    decideFangtian(player) {
        return null;
    }

    decideQingguo(player) {
        const enemies = this.getEnemies(player);
        if (enemies.length === 0) return null;

        const hasClubs = player.handCards.some(c => c.suit === 'club');
        if (!hasClubs) return null;

        const target = this.selectBestAttackTarget(player, enemies);
        if (target) {
            return { action: 'useSkill', skillId: 'qingguo', targetIds: [target.id] };
        }
        return null;
    }

    decidePangu(player) {
        return null;
    }

    decidePili(player) {
        return null;
    }

    decideKuishen(player) {
        return null;
    }

    decideBeifa(player) {
        return null;
    }

    decideDuanliang(player) {
        return null;
    }

    decideJuece(player) {
        return null;
    }

    decideLiuli(player) {
        return null;
    }

    decideMingshi(player) {
        return null;
    }

    decideYinzhi(player) {
        return null;
    }

    decideTianji(player) {
        return null;
    }

    getValidShaTargets(player) {
        const targets = [];
        for (const other of this.gameEngine.players) {
            if (other.id === player.id || other.isDead) continue;
            if (this.gameEngine.isInAttackRange(player, other)) {
                targets.push(other);
            }
        }
        return targets;
    }

    getTuxiTargets(player) {
        const targets = [];
        for (const other of this.gameEngine.players) {
            if (other.id === player.id || other.isDead) continue;
            if (other.handCards.length > 0) {
                targets.push(other);
            }
        }
        return targets.sort((a, b) => {
            const isEnemyA = this.isEnemy(player, a);
            const isEnemyB = this.isEnemy(player, b);
            if (isEnemyA && !isEnemyB) return -1;
            if (!isEnemyA && isEnemyB) return 1;
            return b.handCards.length - a.handCards.length;
        });
    }

    selectBestAttackTarget(player, validTargets) {
        const sortedTargets = validTargets.sort((a, b) => {
            const isEnemyA = this.isEnemy(player, a);
            const isEnemyB = this.isEnemy(player, b);
            if (isEnemyA && !isEnemyB) return -1;
            if (!isEnemyA && isEnemyB) return 1;
            if (a.hp <= 1 && b.hp > 1) return -1;
            if (b.hp <= 1 && a.hp > 1) return 1;
            return a.hp - b.hp;
        });
        return sortedTargets[0];
    }

    selectTuxiTargets(availableTargets) {
        const targets = availableTargets.slice(0, Math.min(2, availableTargets.length));
        return { targetIds: targets.map(t => t.id) };
    }

    selectShunshouTarget(player, availableTargets) {
        const sortedTargets = availableTargets.sort((a, b) => {
            const isEnemyA = this.isEnemy(player, a);
            const isEnemyB = this.isEnemy(player, b);
            if (isEnemyA && !isEnemyB) return -1;
            if (!isEnemyA && isEnemyB) return 1;
            return b.handCards.length - a.handCards.length;
        });
        return { targetIds: [sortedTargets[0].id] };
    }

    selectGuoheTarget(player, availableTargets) {
        const sortedTargets = availableTargets.sort((a, b) => {
            const isEnemyA = this.isEnemy(player, a);
            const isEnemyB = this.isEnemy(player, b);
            if (isEnemyA && !isEnemyB) return -1;
            if (!isEnemyA && isEnemyB) return 1;
            return b.handCards.length - a.handCards.length;
        });
        return { targetIds: [sortedTargets[0].id] };
    }

    shouldRespondToSha(player, source) {
        if (!source) return Math.random() < this.riskTolerance;
        const isEnemy = this.isEnemy(player, source);
        if (!isEnemy) return false;
        return Math.random() < (1 - this.riskTolerance);
    }

    shouldRespondToJuedou(player, source) {
        const hasSha = player.handCards.some(c => c.key === 'sha');
        if (!hasSha) return false;
        const isEnemy = this.isEnemy(player, source);
        if (!isEnemy) return false;
        return Math.random() < this.aggressionLevel;
    }

    isEnemy(player1, player2) {
        if (this.gameEngine.gameMode === '2v2') {
            if (!player1.team || !player2.team) return player1.id !== player2.id;
            return player1.team !== player2.team;
        }
        if (this.gameEngine.gameMode !== 'identity') {
            return player1.id !== player2.id;
        }
        const role1 = player1.role;
        const role2 = player2.role;
        if (role1 === 'lord') {
            return role2 === 'rebel' || role2 === 'traitor';
        }
        if (role1 === 'loyalist') {
            return role2 === 'rebel' || role2 === 'traitor';
        }
        if (role1 === 'rebel') {
            return role2 === 'lord' || role2 === 'loyalist';
        }
        if (role1 === 'traitor') {
            return true;
        }
        return player1.id !== player2.id;
    }

    isTeammate(player1, player2) {
        return !this.isEnemy(player1, player2);
    }

    getCardValue(card, player) {
        let value = 0;
        switch (card.key) {
            case 'sha':
                value = 80;
                break;
            case 'shan':
                value = 75;
                break;
            case 'tao':
                value = player.hp < player.maxHp ? 90 : 30;
                break;
            case 'jiu':
                value = player.hp <= 2 ? 85 : 20;
                break;
            case 'wuzhong':
                value = 95;
                break;
            case 'nanman':
            case 'wanjian':
                value = 85;
                break;
            case 'juedou':
                value = 70;
                break;
            case 'guohe':
            case 'shunshou':
                value = 60;
                break;
            default:
                value = 40;
        }
        if (card.type === 'equip') {
            value += 50;
        }
        return value;
    }

    getAllies(player) {
        return this.gameEngine.players.filter(p =>
            !p.isDead && p.id !== player.id && !this.isEnemy(player, p)
        );
    }

    getEnemies(player) {
        return this.gameEngine.players.filter(p =>
            !p.isDead && p.id !== player.id && this.isEnemy(player, p)
        );
    }

    shouldUseWuxie(player, context) {
        const { source, target } = context;
        if (!target) return false;
        const isTargetAlly = !this.isEnemy(player, target);
        const isSourceEnemy = this.isEnemy(player, source);
        if (isTargetAlly && isSourceEnemy) return true;
        if (!isTargetAlly && !isSourceEnemy) return true;
        return false;
    }
}

export class AIGameRunner {
    constructor(gameEngine, aiBrains = new Map()) {
        this.gameEngine = gameEngine;
        this.aiBrains = aiBrains;
        this.isRunning = false;
        this.turnDelay = 1000;
        this.cardDelay = 1500;
        this.phaseDelay = 800;
    }

    registerAI(playerId, aiBrain) {
        this.aiBrains.set(playerId, aiBrain);
    }

    async runAITurn(player) {
        if (!player.isAI) return;
        const aiBrain = this.aiBrains.get(player.id) || new AIBrain(this.gameEngine);
        this.aiBrains.set(player.id, aiBrain);
        await this.delay(this.turnDelay);
        const phase = this.gameEngine.phase;
        let decision;
        switch (phase) {
            case 'judge':
                decision = await aiBrain.makeDecision(player, 'judge');
                break;
            case 'draw':
                decision = await aiBrain.makeDecision(player, 'useSkill');
                break;
            case 'play':
                decision = await aiBrain.makeDecision(player, 'useCard');
                break;
            case 'discard':
                const maxDiscard = player.handCards.length - player.maxHp;
                if (maxDiscard > 0) {
                    decision = await aiBrain.makeDecision(player, 'discard', { maxDiscard });
                }
                break;
        }
        return decision;
    }

    async runAITurnForPlayer(player) {
        if (!player || !player.isAI) return;
        if (this.isRunning) {
            console.log(`[AIGameRunner] AI turn already running for ${player.name}, skipping`);
            return;
        }
        this.isRunning = true;
        const aiBrain = this.aiBrains.get(player.id) || new AIBrain(this.gameEngine);
        this.aiBrains.set(player.id, aiBrain);

        try {
            await this.delay(this.turnDelay);

            while (this.gameEngine.gameState === 'playing') {
                const current = this.gameEngine.getCurrentPlayer();
                if (!current || current.id !== player.id) break;

                const phase = this.gameEngine.phase;
                console.log(`[AIGameRunner] AI ${player.name} in phase ${phase}`);

                try {
                    if (phase === 'judge') {
                        await this.delay(this.phaseDelay);
                    } else if (phase === 'draw') {
                        await this.delay(this.phaseDelay);
                    } else if (phase === 'play') {
                        let playCount = 0;
                        const maxPlays = 20;
                        while (playCount < maxPlays) {
                            const stillCurrent = this.gameEngine.getCurrentPlayer();
                            if (!stillCurrent || stillCurrent.id !== player.id) break;
                            if (this.gameEngine.phase !== 'play') break;

                            const skillDecision = await aiBrain.makeDecision(player, 'useSkill');
                            if (skillDecision?.action === 'useSkill') {
                                const result = await this.gameEngine.useSkill(player.id, skillDecision.skillId, skillDecision.targetIds);
                                if (result?.success) {
                                    playCount++;
                                    await this.delay(this.cardDelay);
                                    continue;
                                }
                            }

                            const cardDecision = await aiBrain.makeDecision(player, 'useCard');
                            if (cardDecision?.action === 'useCard') {
                                const result = await this.gameEngine.useCard(player.id, cardDecision.cardId, cardDecision.targetIds);
                                if (result?.success) {
                                    playCount++;
                                    await this.delay(this.cardDelay);
                                    continue;
                                }
                            }

                            break;
                        }

                        if (player.handCards.length > player.hp) {
                            await this.executeAntiWasteStrategy(player, aiBrain);
                        }

                        await this.gameEngine.endTurn(player.id);
                        return;
                    } else if (phase === 'discard') {
                        const handLimit = this.gameEngine.getHandLimit(player);
                        const excess = player.handCards.length - handLimit;
                        if (excess > 0) {
                            const decision = await aiBrain.makeDecision(player, 'discard', { maxDiscard: excess });
                            if (decision?.cardIds?.length > 0) {
                                await this.gameEngine.discardCardsByIds(player.id, decision.cardIds);
                            }
                        }
                        await this.delay(this.phaseDelay);
                    } else if (phase === 'end') {
                        await this.delay(this.phaseDelay);
                    } else if (phase === 'idle' || phase === 'hero_select') {
                        break;
                    }
                } catch (error) {
                    console.error(`[AIGameRunner] AI turn error:`, error);
                    try {
                        const current = this.gameEngine.getCurrentPlayer();
                        if (current && current.id === player.id && this.gameEngine.phase === 'play') {
                            await this.gameEngine.endTurn(player.id);
                        }
                    } catch (endTurnError) {
                        console.error(`[AIGameRunner] Failed to end AI turn after error:`, endTurnError);
                    }
                    break;
                }
                await this.delay(this.phaseDelay);
            }
        } finally {
            this.isRunning = false;
        }
    }

    async executeAntiWasteStrategy(player, aiBrain) {
        const handCards = player.handCards;
        const excess = handCards.length - player.hp;
        if (excess <= 0) return;

        const trickCards = handCards.filter(c => c.type === 'trick');
        for (const card of trickCards) {
            if (player.handCards.length <= player.hp) break;

            const baseValue = {
                'nanman': 85, 'wanjian': 85, 'juedou': 70, 'guohe': 60, 'shunshou': 60,
                'lebusishu': 60, 'bingliang': 60, 'tiesuo': 50, 'taoyuan': 50, 'wugu': 50, 'huogong': 60,
                'jiedao': 45
            };

            let cardValue = baseValue[card.key] || 40;
            let multiplier = 0.8;

            if (card.key === 'nanman' || card.key === 'wanjian') {
                multiplier = aiBrain.evaluateAOE(player, card.key);
            } else if (card.key === 'taoyuan') {
                multiplier = aiBrain.evaluateTaoyuan(player);
            } else if (card.key === 'wugu') {
                multiplier = aiBrain.evaluateWugu(player);
            } else if (card.key === 'tiesuo') {
                const tiesuoDecision = aiBrain.evaluateTiesuo(player);
                if (tiesuoDecision) {
                    const result = await this.gameEngine.useCard(player.id, card.id, tiesuoDecision.targetIds);
                    if (result?.success) {
                        await this.delay(this.cardDelay);
                    }
                }
                continue;
            } else if (card.key === 'jiedao') {
                const jiedaoDecision = aiBrain.evaluateJiedao(player);
                if (jiedaoDecision) {
                    const result = await this.gameEngine.useCard(player.id, card.id, [jiedaoDecision.weaponHolderId, jiedaoDecision.targetId]);
                    if (result?.success) {
                        await this.delay(this.cardDelay);
                    }
                }
                continue;
            } else if (card.key === 'juedou') {
                const juedouDecision = aiBrain.evaluateJuedou(player);
                if (juedouDecision) {
                    const result = await this.gameEngine.useCard(player.id, card.id, [juedouDecision.targetId]);
                    if (result?.success) {
                        await this.delay(this.cardDelay);
                    }
                }
                continue;
            } else if (card.key === 'huogong') {
                const huogongDecision = aiBrain.evaluateHuogong(player);
                if (huogongDecision) {
                    const result = await this.gameEngine.useCard(player.id, card.id, [huogongDecision.targetId]);
                    if (result?.success) {
                        await this.delay(this.cardDelay);
                    }
                }
                continue;
            }

            const finalValue = cardValue * multiplier;
            if (finalValue >= cardValue * 0.7) {
                try {
                    let targetIds = [];
                    if (card.key === 'guohe' || card.key === 'shunshou') {
                        const target = card.key === 'guohe' ? aiBrain.findBestGuoheTarget(player) : aiBrain.findBestShunshouTarget(player);
                        if (target) targetIds = [target.id];
                    } else if (card.key === 'lebusishu') {
                        const target = aiBrain.findBestLebusishuTarget(player);
                        if (target) targetIds = [target.id];
                    } else if (card.key === 'bingliang') {
                        const target = aiBrain.findBestBingliangTarget(player);
                        if (target) targetIds = [target.id];
                    }

                    const result = await this.gameEngine.useCard(player.id, card.id, targetIds);
                    if (result?.success) {
                        await this.delay(this.cardDelay);
                    }
                } catch (error) {
                    console.error(`[AIGameRunner] Anti-waste use card failed:`, error);
                }
            }
        }
    }

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}
