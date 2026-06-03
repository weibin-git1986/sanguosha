import { TIMEOUT_CONFIG } from '../config/timeout_config.js';

export class OnlineSkillHandler {
    constructor(gameEngine) {
        this.gameEngine = gameEngine;
        this.skillStates = new Map();
    }

    getOrCreateSkillState(playerId, skillId) {
        const key = `${playerId}_${skillId}`;
        if (!this.skillStates.has(key)) {
            this.skillStates.set(key, {
                used: false,
                usedThisTurn: false,
                triggered: false,
                data: {}
            });
        }
        return this.skillStates.get(key);
    }

    resetSkillStates() {
        this.skillStates.clear();
    }

    resetTurnSkillStates(playerId) {
        for (const [key, state] of this.skillStates.entries()) {
            if (key.startsWith(playerId)) {
                state.usedThisTurn = false;
            }
        }
    }

    emitSkillAnimation(playerId, skillId, targets = []) {
        this.gameEngine.emit('skill_activated', {
            playerId,
            skillId,
            targets: targets.map(t => t.id),
            timestamp: Date.now()
        });
    }

    emitJudgeResult(playerId, card, result) {
        this.gameEngine.emit('judge_result', {
            playerId,
            judgeCard: card,
            result: result,
            timestamp: Date.now()
        });
    }

    emitDamage(playerId, targetId, amount, type = 'normal') {
        this.gameEngine.emit('damage', {
            playerId: targetId,
            sourceId: playerId,
            amount,
            damageType: type,
            timestamp: Date.now()
        });
    }

    emitHeal(playerId, amount) {
        this.gameEngine.emit('heal', {
            playerId,
            amount,
            timestamp: Date.now()
        });
    }

    emitCardDraw(playerId, cards) {
        this.gameEngine.emit('card_draw', {
            playerId,
            cards: cards.map(c => this.serializeCard(c)),
            cardCount: cards.length,
            timestamp: Date.now()
        });
    }

    emitCardDiscard(playerId, cards) {
        this.gameEngine.emit('cards_discarded', {
            playerId,
            cards: cards.map(c => this.serializeCard(c)),
            timestamp: Date.now()
        });
    }

    emitPlayerFlip(playerId, flipped) {
        this.gameEngine.emit('player_flip', {
            playerId,
            flipped,
            timestamp: Date.now()
        });
    }

    emitChainBind(playerId, targetIds) {
        this.gameEngine.emit('chain_bind', {
            playerId,
            targetIds,
            timestamp: Date.now()
        });
    }

    emitCardTransfer(fromId, toId, cards) {
        this.gameEngine.emit('card_transfer', {
            fromId,
            toId,
            cards: cards.map(c => this.serializeCard(c)),
            timestamp: Date.now()
        });
    }

    serializeCard(card) {
        if (!card) return null;
        return {
            id: card.id || card._id,
            key: card.key,
            suit: typeof card.suit === 'object' ? card.suit.name : card.suit,
            rank: card.rank,
            name: card.name || card.key
        };
    }

    getPlayer(playerId) {
        return this.gameEngine.players.find(p => p.id === playerId);
    }

    getAlivePlayers() {
        return this.gameEngine.players.filter(p => !p.isDead);
    }

    getPlayerById(playerId) {
        const player = this.getPlayer(playerId);
        return player && !player.isDead ? player : null;
    }

    drawCards(player, count) {
        const cards = [];
        for (let i = 0; i < count; i++) {
            const card = this.gameEngine.deck.draw();
            if (card) {
                cards.push(card);
                player.handCards.push(card);
            }
        }
        return cards;
    }

    discardCard(card) {
        if (card) {
            this.gameEngine.deck.discard(card);
        }
    }

    calculateDistance(from, to) {
        return this.gameEngine.calculateDistance(from, to);
    }

    async executeBeige(player, target, damage, source) {
        if (target.isDead || target.hp <= 0) {
            return { success: false, error: '目标已死亡或无效' };
        }

        if (!player.handCards || player.handCards.length === 0) {
            return { success: false, error: '没有手牌可以弃置' };
        }

        const beigeJudgeCard = { name: '悲歌', key: 'beige', toJSON() { return { name: '悲歌', key: 'beige' }; } };
        const judgeCard = await this.gameEngine.performJudge(target, beigeJudgeCard);
        if (!judgeCard) {
            return { success: false, error: '牌堆为空' };
        }

        this.gameEngine.log(`${player.name} 发动【悲歌】`, 'skill');
        this.emitSkillAnimation(player.id, 'beige', [target]);

        const suitName = judgeCard.suit;
        let effect = null;

        if (suitName === 'spade') {
            if (source) {
                source.flipped = !source.flipped;
                this.emitPlayerFlip(source.id, source.flipped);
                this.gameEngine.log(`${source.name} 翻面`, 'system');
            }
            effect = 'flip';
        } else if (suitName === 'heart') {
            if (target.hp < target.maxHp) {
                target.hp = Math.min(target.maxHp, target.hp + 1);
                this.emitHeal(target.id, 1);
                this.gameEngine.log(`${target.name} 回复1点体力`, 'heal');
            }
            effect = 'heal';
        } else if (suitName === 'diamond') {
            const drawnCards = this.drawCards(target, 2);
            this.emitCardDraw(target.id, drawnCards);
            this.gameEngine.log(`${target.name} 摸了2张牌`, 'card');
            effect = 'draw';
        } else if (suitName === 'club') {
            if (source && !source.isDead) {
                const getSourceCards = () => {
                    const hand = source.handCards || [];
                    const equip = source.equipments ? Object.values(source.equipments).filter(e => e !== null) : [];
                    return [...hand, ...equip];
                };
                const allCards = getSourceCards();
                const maxDiscard = Math.min(2, allCards.length);
                if (maxDiscard > 0) {
                    if (source.isAI) {
                        for (let i = 0; i < maxDiscard; i++) {
                            const cards = getSourceCards();
                            if (cards.length === 0) break;
                            const c = cards[Math.floor(Math.random() * cards.length)];
                            await this.gameEngine.discardCard(source, c, { reason: 'beige' });
                        }
                        this.gameEngine.log(`${source.name} 弃置了${maxDiscard}张牌`, 'card');
                    } else {
                        this.gameEngine.emit('response_required', {
                            playerId: source.id,
                            responseType: 'beige_club_discard',
                            reason: `【悲歌】判定为梅花，请选择${maxDiscard}张牌弃置（手牌/装备）`,
                            availableCardIds: allCards.map(c => c.id),
                            maxDiscard: maxDiscard,
                            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
                            gameState: this.gameEngine.getGameState(source.id)
                        });
                        const resp = await this.gameEngine.waitForResponse(source.id, 'beige_club_discard', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
                        if (resp.extraData && resp.extraData.cardIds && resp.extraData.cardIds.length > 0) {
                            for (const cid of resp.extraData.cardIds.slice(0, maxDiscard)) {
                                let card = (source.handCards || []).find(c => c.id === cid);
                                if (!card && source.equipments) {
                                    for (const slot of ['weapon', 'armor', 'horseMinus', 'horsePlus']) {
                                        if (source.equipments[slot] && source.equipments[slot].id === cid) {
                                            card = source.equipments[slot];
                                            break;
                                        }
                                    }
                                }
                                if (card) {
                                    await this.gameEngine.discardCard(source, card, { reason: 'beige' });
                                }
                            }
                        } else {
                            for (let i = 0; i < maxDiscard; i++) {
                                const cards = getSourceCards();
                                if (cards.length === 0) break;
                                const c = cards[Math.floor(Math.random() * cards.length)];
                                await this.gameEngine.discardCard(source, c, { reason: 'beige' });
                            }
                        }
                        this.gameEngine.log(`${source.name} 弃置了牌`, 'card');
                    }
                }
            }
            effect = 'discard';
        }

        return {
            success: true,
            triggered: true,
            judgeCard: this.serializeCard(judgeCard),
            suit: suitName,
            effect
        };
    }

    async executeDuanchang(player, killer) {
        if (!killer || killer.isDead) {
            return { success: false, error: '没有击杀者' };
        }

        this.gameEngine.log(`${player.name} 发动【断肠】，${killer.name}失去所有武将技能`, 'skill');
        this.emitSkillAnimation(player.id, 'duanchang', [killer]);

        killer.skills = [];
        killer.lostAllSkills = true;

        return {
            success: true,
            triggered: true,
            killerId: killer.id
        };
    }

    async executeHangshang(player, deadPlayer, deadCards) {
        if (!deadPlayer || deadPlayer.isDead) {
            return { success: false, error: '无效的死亡角色' };
        }

        this.gameEngine.log(`${player.name} 发动【行殇】`, 'skill');
        this.emitSkillAnimation(player.id, 'hangshang', [deadPlayer]);

        const gainedCards = [];
        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        const equipCards = equipSlots.map(slot => deadPlayer.equipments?.[slot]).filter(c => c);
        const allCards = [
            ...(deadPlayer.handCards || []),
            ...equipCards,
            ...(deadPlayer.judgeCards || [])
        ];

        for (const card of allCards) {
            if (deadPlayer.handCards?.includes(card)) {
                deadPlayer.handCards.splice(deadPlayer.handCards.indexOf(card), 1);
            }
            const slot = equipSlots.find(s => deadPlayer.equipments?.[s] === card);
            if (slot) {
                deadPlayer.equipments[slot] = null;
            }
            if (deadPlayer.judgeCards?.includes(card)) {
                deadPlayer.judgeCards.splice(deadPlayer.judgeCards.indexOf(card), 1);
            }
            player.handCards.push(card);
            gainedCards.push(card);
        }

        if (gainedCards.length > 0) {
            this.emitCardTransfer(deadPlayer.id, player.id, gainedCards);
        }

        this.gameEngine.log(`${player.name} 获得了${gainedCards.length}张牌`, 'card');

        return {
            success: true,
            triggered: true,
            gainedCards: gainedCards.map(c => this.serializeCard(c)),
            count: gainedCards.length
        };
    }

    async executeFangzhu(player, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        const lostHp = player.maxHp - player.hp;
        if (lostHp <= 0) {
            return { success: false, error: '没有损失的体力' };
        }

        this.gameEngine.log(`${player.name} 发动【放逐】`, 'skill');
        this.emitSkillAnimation(player.id, 'fangzhu', [target]);

        target.flipped = !target.flipped;
        this.emitPlayerFlip(target.id, target.flipped);

        const drawnCards = this.drawCards(target, lostHp);
        this.emitCardDraw(target.id, drawnCards);
        this.gameEngine.log(`${target.name} 摸了${lostHp}张牌`, 'card');

        return {
            success: true,
            triggered: true,
            flipped: target.flipped,
            drawCount: lostHp,
            drawnCards: drawnCards.map(c => this.serializeCard(c))
        };
    }

    async executeSongwei(player, judgePlayer, judgeCard) {
        if (player.role !== 'lord') {
            return { success: false, error: '不是主公' };
        }

        if (!judgePlayer || judgePlayer.isDead || judgePlayer.faction !== 'wei') {
            return { success: false, error: '无效的魏势力角色' };
        }

        const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
        if (suitName !== 'spade' && suitName !== 'club') {
            return { success: false, error: '判定牌不是黑色' };
        }

        this.gameEngine.log(`${player.name} 的主公技【颂威】触发！`, 'skill');
        this.emitSkillAnimation(player.id, 'songwei', [judgePlayer]);

        const drawnCards = this.drawCards(player, 1);
        this.emitCardDraw(player.id, drawnCards);
        this.gameEngine.log(`${player.name} 摸了一张牌`, 'card');

        return {
            success: true,
            triggered: true,
            drawCount: 1,
            drawnCards: drawnCards.map(c => this.serializeCard(c))
        };
    }

    async executeLuoying(player, sourcePlayer, card) {
        if (!card) {
            return { success: false, error: '没有可获得的牌' };
        }

        if (card.suit.name !== 'club' && card.suit !== 'club') {
            return { success: false, error: '不是梅花牌' };
        }

        const delayCardKeys = ['lebusishu', 'bingliang', 'shandian'];
        if (delayCardKeys.includes(card.key)) {
            return { success: false, error: '延时锦囊不能触发落英' };
        }

        this.gameEngine.log(`${player.name} 发动【落英】`, 'skill');
        this.emitSkillAnimation(player.id, 'luoying', sourcePlayer ? [sourcePlayer] : []);

        player.handCards.push(card);
        this.emitCardTransfer(sourcePlayer?.id || 'deck', player.id, [card]);
        this.gameEngine.log(`${player.name} 获得了【${card.name}】`, 'card');

        return {
            success: true,
            triggered: true,
            card: this.serializeCard(card)
        };
    }

    async executeJiushi(player) {
        if (player.flipped) {
            return { success: false, error: '武将牌已翻面，无法发动酒诗' };
        }

        if (this.gameEngine.jiuUsedPlayers.get(player.id)) {
            return { success: false, error: '本回合已经使用过酒' };
        }

        player.flipped = true;
        this.gameEngine.jiuUsedPlayers.set(player.id, true);
        this.gameEngine.log(`${player.name} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】`, 'skill');
        this.emitSkillAnimation(player.id, 'jiushi', []);
        this.emitPlayerFlip(player.id, true);
        this.emitSkillAnimation(player.id, 'jiushi_jiu', []);
        await this.gameEngine.triggerTiming('afterFlipOrChain', { affectedPlayerId: player.id });
        return { success: true, usedAsJiu: true, flipped: true };
    }

    async executeTianyi(player, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【天义】`, 'skill');
        this.emitSkillAnimation(player.id, 'tianyi', [target]);

        const drawnCards = this.drawCards(player, 2);
        this.emitCardDraw(player.id, drawnCards);
        this.gameEngine.log(`${player.name} 摸了2张牌`, 'card');

        return {
            success: true,
            triggered: true,
            drawCount: 2,
            drawnCards: drawnCards.map(c => this.serializeCard(c))
        };
    }

    async executeXiaoji(player) {
        this.gameEngine.log(`${player.name} 发动【枭姬】`, 'skill');
        this.emitSkillAnimation(player.id, 'xiaoji', []);

        const drawnCards = this.drawCards(player, 2);
        this.emitCardDraw(player.id, drawnCards);
        this.gameEngine.log(`${player.name} 摸了2张牌`, 'card');

        return {
            success: true,
            triggered: true,
            drawCount: 2,
            drawnCards: drawnCards.map(c => this.serializeCard(c))
        };
    }

    async executeJieyin(player, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        if (player.handCards.length < 2) {
            return { success: false, error: '手牌不足' };
        }

        this.gameEngine.log(`${player.name} 发动【结姻】`, 'skill');
        this.emitSkillAnimation(player.id, 'jieyin', [target]);

        const discarded = player.handCards.slice(-2);
        for (const c of discarded) await this.gameEngine.discardCard(player, c, { reason: 'jieyin' });
        this.gameEngine.log(`${player.name} 弃置了2张手牌`, 'card');

        let healed = 0;
        if (player.hp < player.maxHp) {
            player.hp = Math.min(player.maxHp, player.hp + 1);
            this.emitHeal(player.id, 1);
            healed++;
        }
        if (target.hp < target.maxHp) {
            target.hp = Math.min(target.maxHp, target.hp + 1);
            this.emitHeal(target.id, 1);
            healed++;
        }

        if (healed > 0) {
            this.gameEngine.log(`${healed > 1 ? '双方' : '目标'}回复了${healed > 1 ? '各' : ''}1点体力`, 'heal');
        }

        return {
            success: true,
            triggered: true,
            discardedCards: discarded.map(c => this.serializeCard(c)),
            healed: healed
        };
    }

    async executeJingce(player) {
        const cardsUsed = player.cardsUsedThisTurn || 0;

        if (cardsUsed < player.hp) {
            return { success: false, error: '使用的牌数不足' };
        }

        this.gameEngine.log(`${player.name} 发动【精策】`, 'skill');
        this.emitSkillAnimation(player.id, 'jingce', []);

        const drawnCards = this.drawCards(player, 2);
        this.emitCardDraw(player.id, drawnCards);
        this.gameEngine.log(`${player.name} 摸了2张牌`, 'card');

        return {
            success: true,
            triggered: true,
            drawCount: 2,
            drawnCards: drawnCards.map(c => this.serializeCard(c))
        };
    }

    async executeDingpin(player, target, card) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        if (player.handCards.length < 1) {
            return { success: false, error: '没有手牌可弃置' };
        }

        this.gameEngine.log(`${player.name} 发动【定品】`, 'skill');
        this.emitSkillAnimation(player.id, 'dingpin', [target]);

        const cardIndex = player.handCards.indexOf(card);
        if (cardIndex > -1) {
            await this.gameEngine.discardCard(player, card, { reason: 'dingpin' });
        }
        this.gameEngine.log(`${player.name} 弃置了【${card?.name || '牌'}】`, 'card');

        const dingpinJudgeCard = { name: '定品', key: 'dingpin', toJSON() { return { name: '定品', key: 'dingpin' }; } };
        const judgeCard = await this.gameEngine.performJudge(target, dingpinJudgeCard);
        if (!judgeCard) {
            return { success: false, error: '牌堆为空' };
        }
        this.gameEngine.log(`${target.name} 的判定牌为【${judgeCard?.name || '?'}】`, 'card');

        const suitName = judgeCard?.suit?.name || judgeCard?.suit;
        const isBlack = suitName === 'spade' || suitName === 'club';

        let result = null;
        if (isBlack) {
            const lostHp = target.maxHp - target.hp;
            const drawnCards = this.drawCards(target, lostHp);
            this.emitCardDraw(target.id, drawnCards);
            this.gameEngine.log(`${target.name} 摸了${lostHp}张牌`, 'card');

            if (!player.dingpinUsedOnTargets) {
                player.dingpinUsedOnTargets = [];
            }
            player.dingpinUsedOnTargets.push(target.id);

            result = { type: 'black', drawCount: lostHp, drawnCards: drawnCards.map(c => this.serializeCard(c)) };
        } else {
            player.flipped = !player.flipped;
            this.emitPlayerFlip(player.id, player.flipped);
            this.gameEngine.log(`${player.name} 的武将牌翻面`, 'system');
            result = { type: 'red', flipped: player.flipped };
        }

        return {
            success: true,
            triggered: true,
            judgeCard: this.serializeCard(judgeCard),
            suit: suitName,
            ...result
        };
    }

    async executeFaen(player, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【法恩】`, 'skill');
        this.emitSkillAnimation(player.id, 'faen', [target]);

        const drawnCards = this.drawCards(target, 1);
        this.emitCardDraw(target.id, drawnCards);
        this.gameEngine.log(`${target.name} 摸了一张牌`, 'card');

        return {
            success: true,
            triggered: true,
            drawCount: 1,
            drawnCards: drawnCards.map(c => this.serializeCard(c))
        };
    }

    async executeNiepan(player) {
        const state = this.getOrCreateSkillState(player.id, 'niepan');
        if (state.used) {
            return { success: false, error: '涅槃已使用' };
        }

        if (player.hp > 0) {
            return { success: false, error: '未处于濒死状态' };
        }

        this.gameEngine.log(`${player.name} 发动【涅槃】`, 'skill');
        this.emitSkillAnimation(player.id, 'niepan', []);

        const discardedAll = [];
        const lostEquips = [];

        if (player.handCards && player.handCards.length > 0) {
            const handCardsToDiscard = [...player.handCards];
            discardedAll.push(...handCardsToDiscard);
            for (const c of handCardsToDiscard) await this.gameEngine.discardCard(player, c, { reason: 'niepan' });
        }

        for (const slot of ['weapon', 'armor', 'horsePlus', 'horseMinus']) {
            const card = player.equipments ? player.equipments[slot] : null;
            if (card) {
                await this.gameEngine.discardCard(player, card, { reason: 'niepan', from: 'equip' });
                discardedAll.push(card);
            }
        }

        if (player.judgeCards && player.judgeCards.length > 0) {
            for (const card of [...player.judgeCards]) {
                const idx = player.judgeCards.indexOf(card);
                if (idx > -1) {
                    player.judgeCards.splice(idx, 1);
                    discardedAll.push(card);
                    this.discardCard(card);
                }
            }
        }

        if (discardedAll.length > 0) {
            this.emitCardDiscard(player.id, discardedAll);
        }

        for (const { slot, card } of lostEquips) {
            await this.gameEngine.triggerTiming('afterEquipLost', { playerId: player.id, slot, lostCard: card });
        }

        if (player.flipped) {
            player.flipped = false;
            this.emitPlayerFlip(player.id, false);
        }

        player.chained = false;

        const drawnCards = this.drawCards(player, 3);
        this.emitCardDraw(player.id, drawnCards);
        this.gameEngine.log(`${player.name} 摸了3张牌`, 'card');

        player.hp = 3;
        this.emitHeal(player.id, player.hp);
        this.gameEngine.log(`${player.name} 回复体力至3点`, 'heal');

        state.used = true;

        return {
            success: true,
            triggered: true,
            discardedCards: discardedAll.map(c => this.serializeCard(c)),
            drawnCards: drawnCards.map(c => this.serializeCard(c)),
            hp: player.hp,
            maxHp: player.maxHp
        };
    }

    async executeWansha(player) {
        const currentPlayer = this.gameEngine.players[this.gameEngine.currentPlayerIndex];
        if (currentPlayer !== player) {
            return { success: false, error: '不是当前回合角色' };
        }

        return {
            success: true,
            passive: true,
            wanshaActive: true,
            message: '完杀生效，除贾诩外只有濒死角色才能使用桃'
        };
    }

    async executeWeimu(player) {
        return {
            success: true,
            passive: true,
            weimuActive: true,
            message: '帷幕生效，不能成为黑色锦囊的目标'
        };
    }

    async executeLuanwu(player) {
        const state = this.getOrCreateSkillState(player.id, 'luanwu');
        if (state.used) {
            return { success: false, error: '乱武已使用' };
        }

        this.gameEngine.log(`${player.name} 发动【乱武】`, 'skill');
        this.emitSkillAnimation(player.id, 'luanwu', []);

        const otherPlayers = this.gameEngine.players.filter(p => !p.isDead && p.id !== player.id);
        const affectedPlayers = [];

        for (const p of otherPlayers) {
            let minDistance = Infinity;
            let closestTargets = [];

            for (const target of this.gameEngine.players) {
                if (target !== p && !target.isDead) {
                    const distance = this.calculateDistance(p, target);
                    if (distance < minDistance) {
                        minDistance = distance;
                        closestTargets = [target];
                    } else if (distance === minDistance) {
                        closestTargets.push(target);
                    }
                }
            }

            const target = closestTargets.length > 0 ? closestTargets[0] : null;

            if (!target) {
                await this.gameEngine.dealDamageAsync(p, player, 1, 'normal');
                this.gameEngine.log(`${p.name} 没有目标，失去1点体力`, 'damage');
                affectedPlayers.push({ playerId: p.id, action: 'damage' });
                continue;
            }

            const hasSha = p.handCards?.some(c => c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha');

            if (!hasSha) {
                await this.gameEngine.dealDamageAsync(p, player, 1, 'normal');
                this.gameEngine.log(`${p.name} 没有杀，失去1点体力`, 'damage');
                affectedPlayers.push({ playerId: p.id, action: 'damage' });
            } else {
                this.gameEngine.log(`${p.name} 对${target.name}使用了一张杀`, 'card');
                affectedPlayers.push({ playerId: p.id, action: 'sha', targetId: target.id });

                const shaCard = p.handCards.find(c => c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha');
                if (shaCard) {
                    await this.gameEngine.useCardFromHand(p, shaCard, { reason: 'use' });
                    await this.gameEngine.executeSha(p, target, { card: shaCard });
                } else {
                    await this.gameEngine.dealDamageAsync(p, player, 1, 'normal');
                }
            }
        }

        state.used = true;

        return {
            success: true,
            triggered: true,
            affectedPlayers
        };
    }

    async executeMengjin(player, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【猛进】`, 'skill');
        this.emitSkillAnimation(player.id, 'mengjin', [target]);

        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        const allCards = [
            ...(target.handCards || []),
            ...equipSlots.map(slot => target.equipments?.[slot]).filter(c => c)
        ];

        if (allCards.length === 0) {
            return { success: true, triggered: true, discarded: null };
        }

        const discardedCard = allCards[Math.floor(Math.random() * allCards.length)];

        await this.gameEngine.discardCard(target, discardedCard, { reason: 'mengjin' });
        this.gameEngine.log(`${target.name} 弃置了【${discardedCard?.name || '牌'}】`, 'card');

        return {
            success: true,
            triggered: true,
            discardedCard: this.serializeCard(discardedCard)
        };
    }

    async executeJuece(player, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【绝策】`, 'skill');
        this.emitSkillAnimation(player.id, 'juece', [target]);

        await this.gameEngine.dealDamageAsync(target, player, 1, 'normal');
        this.gameEngine.log(`${target.name} 受到1点伤害`, 'damage');

        return {
            success: true,
            triggered: true,
            damage: 1
        };
    }

    async executeMieji(player, target, card) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【灭计】`, 'skill');
        this.emitSkillAnimation(player.id, 'mieji', [target]);

        if (card) {
            await this.gameEngine.placeCardToDeck(player, card, { position: 'top', reason: 'mieji' });
        }

        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        const allTargetCards = [
            ...(target.handCards || []),
            ...equipSlots.map(slot => target.equipments?.[slot]).filter(c => c)
        ];

        let discardedCard = null;
        if (allTargetCards.length > 0) {
            discardedCard = allTargetCards[Math.floor(Math.random() * allTargetCards.length)];

            await this.gameEngine.discardCard(target, discardedCard, { reason: 'mieji' });

            this.emitCardDiscard(target.id, [discardedCard]);
            this.gameEngine.log(`${target.name} 弃置了【${discardedCard?.name || '牌'}】`, 'card');

            player.handCards.push(discardedCard);
            this.emitCardTransfer(target.id, player.id, [discardedCard]);
            this.gameEngine.log(`${player.name} 获得了【${discardedCard?.name || '牌'}】`, 'card');
        }

        return {
            success: true,
            triggered: true,
            topCard: this.serializeCard(card),
            gainedCard: this.serializeCard(discardedCard)
        };
    }

    async executeFencheng(player) {
        const state = this.getOrCreateSkillState(player.id, 'fencheng');
        if (state.used) {
            return { success: false, error: '焚城已使用' };
        }

        this.gameEngine.log(`${player.name} 发动【焚城】`, 'skill');
        this.emitSkillAnimation(player.id, 'fencheng', []);

        const currentIndex = this.gameEngine.players.findIndex(p => p.id === player.id);
        const otherPlayers = [];

        for (let i = 1; i < this.gameEngine.players.length; i++) {
            const idx = (currentIndex + i) % this.gameEngine.players.length;
            if (!this.gameEngine.players[idx].isDead) {
                otherPlayers.push(this.gameEngine.players[idx]);
            }
        }

        let lastDiscardCount = 0;
        const results = [];

        for (const target of otherPlayers) {
            const minDiscard = lastDiscardCount + 1;
            const canDiscard = (target.handCards?.length || 0) >= minDiscard;

            let choice = canDiscard ? 'discard' : 'damage';
            let discardedCount = 0;

            if (choice === 'discard') {
                const handCount = target.handCards?.length || 0;
                discardedCount = Math.min(handCount, minDiscard);

                const discarded = target.handCards.slice(-discardedCount);
                for (const c of discarded) await this.gameEngine.discardCard(target, c, { reason: 'fencheng' });

                if (discarded.length > 0) {
                    this.gameEngine.log(`${target.name} 弃置了${discardedCount}张牌`, 'card');
                }

                lastDiscardCount = discardedCount;
            } else {
                await this.gameEngine.dealDamageAsync(target, player, 2, 'fire');
                this.gameEngine.log(`${target.name} 受到2点火焰伤害`, 'damage');
                lastDiscardCount = 0;
            }

            results.push({
                playerId: target.id,
                choice,
                discardedCount
            });
        }

        state.used = true;

        return {
            success: true,
            triggered: true,
            results
        };
    }

    async executeQicai(player) {
        return {
            success: true,
            passive: true,
            noDistanceLimit: true,
            message: '奇才生效，锦囊牌无距离限制'
        };
    }

    async executeLiuli(player, source, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【流离】`, 'skill');
        this.emitSkillAnimation(player.id, 'liuli', [source, target]);

        const handCards = player.handCards || [];
        const equipCards = Object.values(player.equipments || {}).filter(e => e !== null);
        const allCards = [...handCards, ...equipCards];
        if (allCards.length > 0) {
            const card = allCards[allCards.length - 1];
            await this.gameEngine.discardCard(player, card, { reason: 'liuli' });
        }

        return {
            success: true,
            triggered: true,
            deflectFrom: source.id,
            deflectTo: target.id
        };
    }

    async executeTieji(player, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【铁骑】`, 'skill');
        this.emitSkillAnimation(player.id, 'tieji', [target]);

        return {
            success: true,
            triggered: true,
            cannotBeDodged: true,
            targetId: target.id
        };
    }

    async executeJijiu(player, card) {
        if (player.isMyTurn && player.isMyTurn()) {
            return { success: false, error: '回合外才能发动急救' };
        }

        if (!card || (!card.isRed && card.suit?.color !== 'red')) {
            return { success: false, error: '红色牌才能当桃使用' };
        }

        this.gameEngine.log(`${player.name} 发动【急救】`, 'skill');
        this.emitSkillAnimation(player.id, 'jijiu', []);

        if (player.hp < player.maxHp) {
            player.hp = Math.min(player.maxHp, player.hp + 1);
            this.emitHeal(player.id, 1);
            this.gameEngine.log(`${player.name} 回复1点体力`, 'heal');
        }

        return {
            success: true,
            triggered: true,
            usedAs: 'tao',
            healed: 1
        };
    }

    async executeLeiji(player, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【雷击】`, 'skill');
        this.emitSkillAnimation(player.id, 'leiji', [target]);

        const leijiJudgeCard = { name: '雷击', key: 'leiji', toJSON() { return { name: '雷击', key: 'leiji' }; } };
        const judgeCard = await this.gameEngine.performJudge(player, leijiJudgeCard);
        if (!judgeCard) {
            return { success: false, error: '牌堆为空' };
        }
        this.gameEngine.log(`${target.name} 的判定牌为【${judgeCard?.name || '?'}】`, 'card');

        const suitName = judgeCard?.suit?.name || judgeCard?.suit;
        let damaged = false;

        if (suitName === 'spade' && judgeCard?.rank >= 2 && judgeCard?.rank <= 9) {
            await this.gameEngine.dealDamageAsync(target, player, 2, 'thunder');
            this.gameEngine.log(`${target.name} 受到2点雷电伤害`, 'damage');
            damaged = true;
        }

        return {
            success: true,
            triggered: true,
            judgeCard: this.serializeCard(judgeCard),
            damaged
        };
    }

    async executeGuidao(player, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【鬼道】`, 'skill');
        this.emitSkillAnimation(player.id, 'guidao', [target]);

        return {
            success: true,
            triggered: true,
            canModify: true,
            message: '可以选择一张黑色牌替换判定牌'
        };
    }

    async executeLianhuan(player) {
        return {
            success: true,
            passive: true,
            canConvert: true,
            convertTo: 'tiesuo',
            message: '连环：可将梅花牌当铁索连环使用'
        };
    }

    async executeBuqu(player, damageCard) {
        this.gameEngine.log(`${player.name} 发动【不屈】`, 'skill');
        this.emitSkillAnimation(player.id, 'buqu', []);

        const sameRankCards = player.handCards?.filter(c => c.rank === damageCard?.rank) || [];

        if (sameRankCards.length > 0) {
            for (const c of sameRankCards) await this.gameEngine.discardCard(player, c, { reason: 'buqu' });

            player.maxHp = Math.min(5, player.maxHp + 1);
            player.hp = Math.min(player.maxHp, player.hp + 1);
            this.emitHeal(player.id, 1);
            this.gameEngine.log(`${player.name} 体力上限+1，当前体力${player.hp}/${player.maxHp}`, 'system');

            return {
                success: true,
                triggered: true,
                removedCards: sameRankCards.map(c => this.serializeCard(c)),
                hpBonus: 1
            };
        }

        return {
            success: true,
            triggered: false
        };
    }

    async executeTianshu(player) {
        this.gameEngine.log(`${player.name} 发动【天书】`, 'skill');
        this.emitSkillAnimation(player.id, 'tianshu', []);

        return {
            success: true,
            triggered: true,
            judgeAgain: true,
            message: '进行额外判定'
        };
    }
}

export const onlineSkillHandler = null;
