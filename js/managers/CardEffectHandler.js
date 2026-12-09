// 卡牌效果处理器模块
class CardEffectHandler {
    constructor(game) {
        this.game = game;
        this.handlers = new Map();
        this.initDefaultHandlers();
    }
    
    initDefaultHandlers() {
        this.handlers.set('sha', this.handleSha.bind(this));
        this.handlers.set('shan', this.handleShan.bind(this));
        this.handlers.set('tao', this.handleTao.bind(this));
        this.handlers.set('jiu', this.handleJiu.bind(this));
        this.handlers.set('huosha', this.handleHuosha.bind(this));
        this.handlers.set('leisha', this.handleLeisha.bind(this));
        this.handlers.set('bing_sha', this.handleBingSha.bind(this));
        this.handlers.set('wuzhong', this.handleWuzhong.bind(this));
        this.handlers.set('guohe', this.handleGuohe.bind(this));
        this.handlers.set('shunshou', this.handleShunshou.bind(this));
        this.handlers.set('juedou', this.handleJuedou.bind(this));
        this.handlers.set('nanman', this.handleNanman.bind(this));
        this.handlers.set('wanjian', this.handleWanjian.bind(this));
        this.handlers.set('taoyuan', this.handleTaoyuan.bind(this));
        this.handlers.set('wuxie', this.handleWuxie.bind(this));
        this.handlers.set('lebusishu', this.handleLebusishu.bind(this));
        this.handlers.set('bingliang', this.handleBingliang.bind(this));
        this.handlers.set('shandian', this.handleShandian.bind(this));
        this.handlers.set('huogong', this.handleHuogong.bind(this));
        this.handlers.set('tiesuo', this.handleTiesuo.bind(this));
        this.handlers.set('wugu', this.handleWugu.bind(this));
        this.handlers.set('jiedao', this.handleJiedao.bind(this));
    }
    
    registerHandler(cardKey, handler) {
        this.handlers.set(cardKey, handler);
    }
    
    getHandler(cardKey) {
        return this.handlers.get(cardKey);
    }
    
    async executeCard(card, player, target, secondaryTarget) {
        const handler = this.getHandler(card.key);

        await eventManager.emit(EVENT_TYPES.CARD_USE, { card, player, target });

        // 指向性卡牌统一显示指向箭头（单机模式入口）
        // 复用 showSkillEffect → SkillArrowManager 链路，避免重复实现
        this._showCardTargetArrows(card, player, target, secondaryTarget);

        let result;
        if (handler) {
            if (card.key === 'jiedao') {
                result = await handler(card, player, target, secondaryTarget);
            } else {
                result = await handler(card, player, target);
            }
        } else if (card.type === CARD_TYPES.EQUIP) {
            result = await this.handleEquip(card, player);
        } else {
            console.warn(`No handler for card: ${card.key}`);
            result = { success: false };
        }

        return result;
    }

    /**
     * 指向性卡牌箭头显示（单机模式统一入口）
     * 仅对 TARGETED_CARD_KEYS 中的卡牌生效，走卡牌动画入口（展示卡牌而非武将头像）
     */
    _showCardTargetArrows(card, player, target, secondaryTarget) {
        if (typeof TARGETED_CARD_KEYS === 'undefined' || !TARGETED_CARD_KEYS.includes(card.key)) {
            return;
        }
        const arrowTargets = this._resolveCardArrowTargets(card, player, target, secondaryTarget);
        if (arrowTargets.length === 0) return;

        this.game.showCardEffect(player, card, { targets: arrowTargets });
    }

    /**
     * 根据卡牌类型解析箭头目标
     * - 借刀杀人：展示 targetA → targetB 两人
     * - 铁索连环：target 可能是单个或数组
     * - AOE（南蛮/万箭）：所有其他存活玩家
     * - 桃园/五谷：所有存活玩家（含自身）
     * - 其他单目标卡牌：直接使用 target
     */
    _resolveCardArrowTargets(card, player, target, secondaryTarget) {
        const key = card.key;

        if (key === 'jiedao') {
            const targets = [];
            if (target) targets.push(target);
            if (secondaryTarget) targets.push(secondaryTarget);
            return targets;
        }

        if (key === 'tiesuo') {
            if (Array.isArray(target)) return target.filter(p => p && !p.isDead);
            return target ? [target] : [];
        }

        if (key === 'nanman' || key === 'wanjian') {
            return player.getCounterClockwiseTargets(player, false);
        }

        if (key === 'taoyuan' || key === 'wugu') {
            return player.getCounterClockwiseTargets(player, true);
        }

        if (Array.isArray(target)) {
            return target.filter(p => p && !p.isDead);
        }
        return target ? [target] : [];
    }
    
    async handleSha(card, player, target) {
        if (!player.canUseSha()) {
            const reason = player.getCannotUseShaReason();
            this.game.log(`${player.name} ${reason || '本回合已经使用过【杀】了'}`, 'system');
            return { success: false };
        }
        
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        player.shaCount++;
        this.game.log(`${player.name} 对 ${target.name} 使用【杀】`, 'battle');
        await player.handleShaResponse(target, card);
        return { success: true };
    }
    
    async handleHuosha(card, player, target) {
        if (!player.canUseSha()) {
            const reason = player.getCannotUseShaReason();
            this.game.log(`${player.name} ${reason || '本回合已经使用过【杀】了'}`, 'system');
            return { success: false };
        }
        
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        player.shaCount++;
        this.game.log(`${player.name} 对 ${target.name} 使用【火杀】`, 'battle');
        await player.handleShaResponse(target, card);
        return { success: true };
    }
    
    async handleLeisha(card, player, target) {
        if (!player.canUseSha()) {
            const reason = player.getCannotUseShaReason();
            this.game.log(`${player.name} ${reason || '本回合已经使用过【杀】了'}`, 'system');
            return { success: false };
        }
        
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        player.shaCount++;
        this.game.log(`${player.name} 对 ${target.name} 使用【雷杀】`, 'battle');
        await player.handleShaResponse(target, card);
        return { success: true };
    }
    
    async handleBingSha(card, player, target) {
        if (!player.canUseSha()) {
            const reason = player.getCannotUseShaReason();
            this.game.log(`${player.name} ${reason || '本回合已经使用过【杀】了'}`, 'system');
            return { success: false };
        }
        
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        player.shaCount++;
        this.game.log(`${player.name} 对 ${target.name} 使用【冰杀】`, 'battle');
        await player.handleShaResponse(target, card);
        return { success: true };
    }
    
    async handleShan(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        this.game.log(`${player.name} 使用【闪】`, 'system');
        await this.game.triggerAfterUseShan(player, card);
        return { success: true };
    }
    
    async handleTao(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        const healed = await player.heal(1, player);
        this.game.showHeal(player, healed);
        this.game.log(`${player.name} 使用【桃】，回复1点体力`, 'system');
        return { success: true };
    }
    
    async handleJiu(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        const healed = await player.heal(1, player);
        this.game.showHeal(player, healed);
        this.game.log(`${player.name} 使用【酒】，回复1点体力`, 'system');
        player.drankThisTurn = true;
        return { success: true };
    }
    
    async handleWuzhong(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        this.game.log(`${player.name} 对 ${target.name} 使用【无中生有】`, 'system');
        await player.drawCards(2);
        return { success: true };
    }
    
    async handleGuohe(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        this.game.log(`${player.name} 使用【过河拆桥】`, 'system');
        
        let toDiscard = null;
        const allCards = [...target.hand, ...target.judging];
        Object.values(target.equips).forEach(eq => eq && allCards.push(eq));
        
        if (allCards.length === 0) {
            this.game.log(`${target.name} 没有可以被弃置的牌`, 'system');
            return { success: true };
        }
        
        if (!player.isAI) {
            const result = await this.game.askForCardSelect(
                '过河拆桥',
                `选择 ${target.name} 的一张牌弃置`,
                allCards
            );
            if (result.confirmed && result.card) {
                toDiscard = result.card;
            }
        } else {
            toDiscard = allCards[Utils.randomInt(0, allCards.length - 1)];
        }
        
        if (toDiscard) {
            await target.discardCard(toDiscard, this.game, { reason: 'guohe' });
            this.game.log(`${target.name} 的【${toDiscard.getFullName()}】被弃置`, 'system');
        }
        return { success: true };
    }
    
    async handleShunshou(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        this.game.log(`${player.name} 对 ${target.name} 使用【顺手牵羊】`, 'system');
        
        let toSteal = null;
        const allCards = [...target.hand, ...target.judging];
        Object.values(target.equips).forEach(eq => eq && allCards.push(eq));
        
        if (allCards.length === 0) {
            this.game.log(`${target.name} 没有可以被牵走的牌`, 'system');
            return { success: true };
        }
        
        if (!player.isAI) {
            const result = await this.game.askForCardSelect(
                '顺手牵羊',
                `选择 ${target.name} 的一张牌`,
                allCards
            );
            if (result.confirmed && result.card) {
                toSteal = result.card;
            }
        } else {
            toSteal = allCards[Utils.randomInt(0, allCards.length - 1)];
        }
        
        if (toSteal) {
            await target.takeCardFromPlayer(toSteal, this.game, player, { reason: 'shunshou' });
            this.game.log(`获得 ${target.name} 的【${toSteal.getFullName()}】`, 'system');
        }
        return { success: true };
    }
    
    async handleJuedou(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        this.game.log(`${player.name} 对 ${target.name} 发起【决斗】`, 'battle');
        await player.handleJuedou(target, card);
        return { success: true };
    }
    
    async handleNanman(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        this.game.log(`${player.name} 使用【南蛮入侵】`, 'battle');
        await player.handleAOEResponse(card, 'sha', '杀');
        return { success: true };
    }
    
    async handleWanjian(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        this.game.log(`${player.name} 使用【万箭齐发】`, 'battle');
        await player.handleAOEResponse(card, 'shan', '闪');
        return { success: true };
    }
    
    async handleTaoyuan(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        this.game.log(`${player.name} 使用【桃园结义】`, 'system');
        
        let taoyuanTargets = player.getCounterClockwiseTargets(player, true);
        if (this.game.skillManager) {
            taoyuanTargets = this.game.skillManager.filterTargets(card, player, taoyuanTargets);
        }
        taoyuanTargets = taoyuanTargets.filter(p => p.hp < p.maxHp);
        
        for (const targetPlayer of taoyuanTargets) {
            if (targetPlayer.isDead) {
                continue;
            }
            const isCancelled = await this.game.askForWuxieForTarget(player, card.name, targetPlayer);
            if (!isCancelled) {
                const healed = await targetPlayer.heal(1, player);
                this.game.showHeal(targetPlayer, healed);
                await Utils.delay(this.game.animationManager ? this.game.animationManager.aiActionDelay : 500);
            }
        }
        return { success: true };
    }
    
    async handleWuxie(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        this.game.log(`${player.name} 使用【无懈可击】`, 'system');
        return { success: true };
    }
    
    async handleLebusishu(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use', toDiscardPile: false });
        this.game.log(`${player.name} 对 ${target.name} 使用【乐不思蜀】`, 'system');
        
        if (this.game.skillManager) {
            const isValid = this.game.skillManager.validateTarget(card, player, target);
            if (!isValid) {
                this.game.log(`${target.name} 不受【乐不思蜀】影响`, 'system');
                return { success: true };
            }
        }
        
        target.judging.push(card);
        card.judgingOwner = target.id;
        // 延时锦囊放置属于卡牌效果，使用卡牌动画（不展示武将技能横幅）
        this.game.showCardEffect(player, card, { targets: [target] });
        this.game.log(`【乐不思蜀】被放置在 ${target.name} 的判定区`, 'system');
        return { success: true };
    }
    
    async handleBingliang(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use', toDiscardPile: false });
        this.game.log(`${player.name} 对 ${target.name} 使用【兵粮寸断】`, 'system');
        
        if (this.game.skillManager) {
            const isValid = this.game.skillManager.validateTarget(card, player, target);
            if (!isValid) {
                this.game.log(`${target.name} 不受【兵粮寸断】影响`, 'system');
                return { success: true };
            }
        }
        
        target.judging.push(card);
        card.judgingOwner = target.id;
        // 延时锦囊放置属于卡牌效果，使用卡牌动画（不展示武将技能横幅）
        this.game.showCardEffect(player, card, { targets: [target] });
        this.game.log(`【兵粮寸断】被放置在 ${target.name} 的判定区`, 'system');
        return { success: true };
    }
    
    async handleShandian(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use', toDiscardPile: false });
        this.game.log(`${player.name} 对 ${target.name} 使用【闪电】`, 'system');
        
        if (this.game.skillManager) {
            const isValid = this.game.skillManager.validateTarget(card, player, target);
            if (!isValid) {
                this.game.log(`${target.name} 不受【闪电】影响`, 'system');
                return { success: true };
            }
        }
        
        target.judging.push(card);
        card.judgingOwner = target.id;
        return { success: true };
    }
    
    async handleHuogong(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        this.game.log(`${player.name} 对 ${target.name} 使用【火攻】`, 'system');
        
        if (target.hand.length === 0) {
            this.game.log(`${target.name} 没有手牌，【火攻】无效`, 'system');
            return { success: true };
        }

        const revealResult = await this.game.revealCardsAsync({
            player: target,
            source: player,
            context: 'huogong',
            title: '你是火攻的目标，请选择一张手牌展示',
            hint: '展示的手牌花色将决定火攻是否生效'
        });

        if (!revealResult.success || revealResult.cards.length === 0) {
            this.game.log(`${target.name} 没有展示手牌，【火攻】无效`, 'system');
            return { success: true };
        }

        const shownCard = revealResult.cards[0];
        const shownSuitName = typeof shownCard.suit === 'object' ? shownCard.suit.name : shownCard.suit;
        const suitNameCN = this.game._getSuitChinese(shownCard);

        const sameSuitCards = player.hand.filter(c => {
            const cSuit = typeof c.suit === 'object' ? c.suit.name : c.suit;
            return cSuit === shownSuitName;
        });

        if (sameSuitCards.length === 0) {
            this.game.log(`${player.name} 没有${suitNameCN}花色的手牌，无法造成伤害`, 'system');
            return { success: true };
        }

        let selectedCard = null;

        if (!player.isAI) {
            const useHuogong = await this.game.askForYesNo(
                '火攻',
                `${target.name} 展示了 ${shownCard.suit.name}${shownCard.rank} ${shownCard.name}，是否弃置一张${suitNameCN}花色的手牌造成1点火焰伤害？`
            );

            if (useHuogong) {
                const result = await this.game.askForHandSelect({
                    title: '火攻',
                    minCount: 1,
                    maxCount: 1,
                    cardFilter: (c) => sameSuitCards.includes(c)
                });

                if (result.confirmed && result.card) {
                    selectedCard = result.card;
                }
            }
        } else {
            const evaluation = player.advancedAI ? player.advancedAI.evaluateSituation(this.game) : null;
            const isEnemy = !this.game.isTeammate || !this.game.isTeammate(player, target);

            if (isEnemy && sameSuitCards.length > 0) {
                selectedCard = sameSuitCards[0];
            }
        }

        if (selectedCard) {
            await player.discardCard(selectedCard, this.game, { reason: 'huogong' });
            this.game.log(`${player.name} 弃置【${selectedCard.name}】，对 ${target.name} 造成1点火焰伤害`, 'battle');

            await target.takeDamage(1, player, card, 'fire');
            this.game.updateUI();
        } else {
            this.game.log(`${player.name} 选择不弃牌，【火攻】结束`, 'system');
        }
        
        return { success: true };
    }
    
    async handleTiesuo(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        
        if (Array.isArray(target)) {
            this.game.log(`${player.name} 使用【铁索连环】将 ${target.map(p => p.name).join(' 和 ')} 连环在一起`, 'system');
            for (const t of target) {
                const wasChained = t.chained;
                t.chained = !t.chained;
                
                const targetElement = this.game.getPlayerElement(t);
                if (targetElement) {
                    const chainIndicator = targetElement.querySelector('.chain-indicator');
                    if (chainIndicator) {
                        chainIndicator.style.display = t.chained ? 'block' : 'none';
                    }
                }
                
                if (wasChained) {
                    await this.game.playChainUnbindAnimation(t);
                } else {
                    await this.game.playChainBindAnimation(t);
                    
                    if (this.game.skillManager) {
                        for (const p of this.game.players) {
                            if (!p.isDead && this.game.skillManager.getPlayerSkill(p, 'faen')) {
                                await this.game.skillManager.executeFaen(this.game, p, t);
                            }
                        }
                    }
                }
            }
        } else {
            const wasChained = target.chained;
            target.chained = !target.chained;
            
            if (target.chained) {
                this.game.log(`${player.name} 使用【铁索连环】横置了 ${target.name} 的武将牌`, 'system');
            } else {
                this.game.log(`${player.name} 使用【铁索连环】重置了 ${target.name} 的武将牌`, 'system');
            }
            
            const targetElement = this.game.getPlayerElement(target);
            if (targetElement) {
                const chainIndicator = targetElement.querySelector('.chain-indicator');
                if (chainIndicator) {
                    chainIndicator.style.display = target.chained ? 'block' : 'none';
                }
            }
            
            if (wasChained) {
                await this.game.playChainUnbindAnimation(target);
            } else {
                await this.game.playChainBindAnimation(target);
                
                if (this.game.skillManager) {
                    for (const p of this.game.players) {
                        if (!p.isDead && this.game.skillManager.getPlayerSkill(p, 'faen')) {
                            await this.game.skillManager.executeFaen(this.game, p, target);
                        }
                    }
                }
            }
        }
        return { success: true };
    }
    
    async handleWugu(card, player, target) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        this.game.log(`${player.name} 使用【五谷丰登】`, 'system');
        await player.handleWugu(card);
        return { success: true };
    }
    
    async handleJiedao(card, player, targetA, targetB) {
        await player.useCardFromHand(card, this.game, { reason: 'use' });
        this.game.log(`${player.name} 对 ${targetA.name} 使用【借刀杀人】，指定 ${targetB.name} 为攻击目标`, 'system');
        
        if (!targetA || targetA.isDead || !targetA.equips.weapon) {
            this.game.log(`${targetA ? targetA.name : '目标'} 没有装备武器，无法使用【借刀杀人】`, 'system');
            return { success: false };
        }
        
        const hasSha = targetA.hand.some(c => isShaCard(c));
        
        let useSha = false;
        let shaCard = null;
        
        if (!targetA.isAI) {
            this.game.showTip(`${player.name} 借刀让你攻击 ${targetB.name}！`);
            if (hasSha) {
                const result = await this.game.askForYesNo('借刀杀人', `是否对 ${targetB.name} 使用一张【杀】？\n（选择"否"则武器归 ${player.name}）`);
                if (result) {
                    const availableSha = targetA.hand.filter(c => isShaCard(c));
                    const shaResult = await this.game.askForCardSelect('借刀杀人', '请选择使用的【杀】', availableSha);
                    if (shaResult.confirmed && shaResult.card) {
                        shaCard = shaResult.card;
                        useSha = true;
                    }
                }
            }
        } else {
            useSha = hasSha;
            if (useSha) {
                shaCard = targetA.hand.find(c => isShaCard(c));
            }
        }
        
        if (useSha && shaCard) {
            this.game.log(`${targetA.name} 对 ${targetB.name} 使用【杀】（借刀杀人）`, 'battle');
            await targetA.useCard(shaCard, targetB);
        } else {
            this.game.log(`${targetA.name} 未使用【杀】，${player.name} 获得其武器`, 'system');
            const weapon = targetA.equips.weapon;
            await targetA.loseEquip('weapon', this.game, 'steal');
            player.gainCards(weapon);
            this.game.log(`${player.name} 获得了 ${targetA.name} 的【${weapon.getFullName()}】`, 'system');
        }
        
        return { success: true };
    }
    
    async handleEquip(card, player) {
        await player.useCardFromHand(card, this.game, { reason: 'use', toDiscardPile: false });
        await player.equip(card, this.game);
        soundManager.playEquip();
        this.game.log(`${player.name} 装备了【${card.getFullName()}】`, 'system');
        return { success: true };
    }
    
    async handleBasicCard(card, player, target) {
        return await this.executeCard(card, player, target);
    }
    
    async handleTrickCard(card, player, target) {
        return await this.executeCard(card, player, target);
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CardEffectHandler };
}
