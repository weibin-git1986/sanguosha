// 判定系统 — 从 GameEngine 拆分出的独立模块
// 处理所有判定相关逻辑：抽判定牌、鬼才/鬼道、判定结果应用、闪电传递

import { TIMEOUT_CONFIG } from '../config/timeout_config.js';

const SUIT_NAMES = {
    heart: '♥', spade: '♠', club: '♣', diamond: '♦'
};
const SUIT_NAMES_CN = {
    heart: '红桃', spade: '黑桃', club: '草花', diamond: '方块'
};

export class JudgeSystem {
    constructor(engine) {
        this.engine = engine;
    }

    getRankNumber(rank) {
        if (rank === 'A') return 1;
        if (rank === 'J') return 11;
        if (rank === 'Q') return 12;
        if (rank === 'K') return 13;
        const num = parseInt(rank);
        return isNaN(num) ? 0 : num;
    }

    checkJudgeEffectiveness(judgeCard, result) {
        switch (judgeCard.key) {
            case 'lebusishu':
                return result.suit === 'heart';
            case 'bingliang':
                return result.suit === 'club';
            case 'shandian':
            case 'leiji':
                const rankNum = this.getRankNumber(result.rank);
                return !(result.suit === 'spade' && rankNum >= 2 && rankNum <= 9);
            default:
                return true;
        }
    }

    hasShandian(player) {
        return player.judgeCards.some(c => c.key === 'shandian');
    }

    async moveShandianToNext(player, shandianCard = null) {
        const engine = this.engine;
        const shandian = shandianCard || player.judgeCards.find(c => c.key === 'shandian');
        if (!shandian) return;

        const currentIndex = engine.players.indexOf(player);
        let nextIndex = (currentIndex + 1) % engine.players.length;
        let checkedCount = 0;

        while (checkedCount < engine.players.length) {
            const nextPlayer = engine.players[nextIndex];
            if (!nextPlayer.isDead && !this.hasShandian(nextPlayer)) {
                player.judgeCards = player.judgeCards.filter(c => c.key !== 'shandian');
                nextPlayer.judgeCards.push(shandian);
                if (engine.judgeCards.has(player.id)) {
                    engine.judgeCards.set(player.id, engine.judgeCards.get(player.id).filter(c => c.key !== 'shandian'));
                }
                if (!engine.judgeCards.has(nextPlayer.id)) {
                    engine.judgeCards.set(nextPlayer.id, []);
                }
                engine.judgeCards.get(nextPlayer.id).push(shandian);
                engine.log(`【闪电】移到 ${engine.getPlayerLogName(nextPlayer)} 的判定区`, 'system');
                return;
            }
            nextIndex = (nextIndex + 1) % engine.players.length;
            checkedCount++;
        }

        // 所有存活玩家都有闪电，直接弃置
        await engine.discardCards([shandian], player);
        player.judgeCards = player.judgeCards.filter(c => c.key !== 'shandian');
        if (engine.judgeCards.has(player.id)) {
            engine.judgeCards.set(player.id, engine.judgeCards.get(player.id).filter(c => c.key !== 'shandian'));
        }
        engine.log('所有存活玩家判定区都有闪电，【闪电】被弃置', 'system');
    }

    async applyJudgeResult(player, judgeCard, result) {
        const engine = this.engine;
        if (judgeCard.key === 'lebusishu') {
            if (result.suit !== 'heart') {
                engine.skipPlayPhasePlayers.add(player.id);
                engine.log('【乐不思蜀】判定失败，跳过出牌阶段', 'system');
            } else {
                engine.log('【乐不思蜀】判定成功', 'system');
            }
            await engine.discardCards([judgeCard], player);
        } else if (judgeCard.key === 'bingliang') {
            if (result.suit !== 'club') {
                engine.skipDrawPhasePlayers.add(player.id);
                engine.log('【兵粮寸断】判定失败，跳过摸牌阶段', 'system');
            } else {
                engine.log('【兵粮寸断】判定成功', 'system');
            }
            await engine.discardCards([judgeCard], player);
        } else if (judgeCard.key === 'shandian') {
            const rankNum = this.getRankNumber(result.rank);
            const isLightning = result.suit === 'spade' && rankNum >= 2 && rankNum <= 9;
            if (isLightning) {
                await engine.dealDamageAsync(player, null, 3, 'thunder', false, judgeCard);
                engine.log('【闪电】判定成功！受到3点雷电伤害', 'system');
                await engine.discardCards([judgeCard], player);
            } else {
                engine.log('【闪电】判定失败，移到下家', 'system');
                this.moveShandianToNext(player, judgeCard);
            }
        }
    }

    async performJudge(player, judgeCard) {
        const engine = this.engine;
        const resultCard = engine.deck.draw();
        if (!resultCard) return null;

        const judgeEffectName = judgeCard.name || judgeCard.key || '';
        let finalResultCard = resultCard;

        const suitIcon = SUIT_NAMES[resultCard.suit] || resultCard.suit;
        const suitNameCN = SUIT_NAMES_CN[resultCard.suit] || resultCard.suit;
        engine.log(`${engine.getPlayerLogName(player)} 进行【${judgeEffectName}】判定，判定牌为${suitIcon}${resultCard.rank}【${resultCard.name}】`, 'system');

        engine.emit('judge_start', {
            playerId: player.id,
            judgeCard: this._toJSON(judgeCard),
            resultCard: this._toJSON(resultCard),
            judgeEffectName
        });

        // 鬼才 / 鬼道 改判阶段（判定进行时 = judgeOn）
        // 第 23 批（2026-06-12）：移除 skillMigration 守卫
        // 走新类：按逆时针顺序遍历所有玩家，每人一次机会
        if (engine.skillRegistry?.hasPlayerSkill(player, 'guicai') ||
            engine.skillRegistry?.hasPlayerSkill(player, 'guidao')) {
            const startIndex = engine.players.findIndex(p => p.id === player.id);
            for (let i = 0; i < engine.players.length; i++) {
                const idx = (startIndex + i) % engine.players.length;
                const p = engine.players[idx];
                if (p.isDead) continue;
                // 跳过没有迁移技能订阅的玩家（dispatchTiming 会自动跳过）
                const results = await engine.skillRegistry.dispatchTiming('judgeOn', {
                    player, judgeCard, resultCard: finalResultCard
                }, p);
                // 检查是否有改判
                for (const { result } of results) {
                    if (result && result.replaced && result.card) {
                        finalResultCard = result.card;
                        // 注意：result.replacedCard 已被技能类内部处理（鬼才：弃置；鬼道：张角获得）
                        break; // 每次判定只有一次改判机会（按官方规则）
                    }
                }
            }
        } else {
            // 旧实现：硬编码鬼才（保留作为兜底）
            // 鬼才（司马懿）
            for (const p of engine.players) {
                if (p.isDead) continue;
                if (p.hasSkill('鬼才')) {
                    if (p.isAI) {
                        const guicaiCards = p.handCards;
                        if (guicaiCards.length > 0 && !this.checkJudgeEffectiveness(judgeCard, finalResultCard)) {
                            engine.checkAndRevealForSkill(p, '鬼才');
                            const replaceCard = guicaiCards[0];
                            p.handCards = p.handCards.filter(c => c.id !== replaceCard.id);
                            engine.emit('skill_activated', { playerId: p.id, skillId: 'guicai', targets: [player.id], message: '鬼才：替换判定牌' });
                            engine.emit('card_shown', { playerId: p.id, card: this._toJSON(replaceCard), reason: 'guicai', message: `${p.name} 打出替换牌` });
                            engine.emit('judge_retouch', { playerId: p.id, originalCard: this._toJSON(finalResultCard), newCard: this._toJSON(replaceCard) });
                            await engine.discardCards([finalResultCard], player);
                            finalResultCard = replaceCard;
                        }
                    } else {
                        engine.emit('response_required', {
                            playerId: p.id,
                            responseType: 'guicai',
                            reason: `【${judgeEffectName}】判定结果为【${finalResultCard.name}】，是否使用【鬼才】替换？`,
                            judgeCard: this._toJSON(judgeCard),
                            judgeResult: this._toJSON(finalResultCard),
                            judgeEffectName,
                            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
                            gameState: engine.getGameState(p.id)
                        });
                        const resp = await engine.waitForResponse(p.id, 'guicai', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
                        if ((resp.response === 'guicai' || resp.response === 'use' || resp.response === 'play') && resp.cardId) {
                            const replaceCard = p.handCards.find(c => c.id === resp.cardId);
                            if (replaceCard) {
                                engine.checkAndRevealForSkill(p, '鬼才');
                                p.handCards = p.handCards.filter(c => c.id !== replaceCard.id);
                                engine.emit('skill_activated', { playerId: p.id, skillId: 'guicai', targets: [player.id], message: '鬼才：替换判定牌' });
                                engine.emit('card_shown', { playerId: p.id, card: this._toJSON(replaceCard), reason: 'guicai', message: `${p.name} 打出替换牌` });
                                engine.emit('judge_retouch', { playerId: p.id, originalCard: this._toJSON(finalResultCard), newCard: this._toJSON(replaceCard) });
                                await engine.discardCards([finalResultCard], player);
                                finalResultCard = replaceCard;
                            }
                        }
                    }
                }
            }

            // 鬼道（张角）
            for (const p of engine.players) {
                if (p.isDead) continue;
                if (p.hasSkill('鬼道')) {
                    const handBlackCards = p.handCards.filter(c => c.suit === 'spade' || c.suit === 'club');
                    const equipBlackCards = Object.values(p.equipments).filter(e => e && (e.suit === 'spade' || e.suit === 'club'));
                    const blackCards = [...handBlackCards, ...equipBlackCards];
                    if (blackCards.length === 0) continue;

                    if (p.isAI) {
                        if (!this.checkJudgeEffectiveness(judgeCard, finalResultCard)) {
                            const replaceCard = blackCards[0];
                            engine.checkAndRevealForSkill(p, '鬼道');
                            const isEquipCard = Object.values(p.equipments).includes(replaceCard);
                            if (isEquipCard) {
                                await engine.discardCard(p, replaceCard, { from: 'equip' });
                            } else {
                                p.handCards = p.handCards.filter(c => c.id !== replaceCard.id);
                            }
                            engine.log(`${engine.getPlayerLogName(p)} 发动【鬼道】，替换判定牌`, 'skill', { playerId: p.id, skill: 'guidao' });
                            engine.emit('skill_activated', { playerId: p.id, skillId: 'guidao', targets: [player.id], message: '鬼道：替换判定牌' });
                            engine.emit('card_shown', { playerId: p.id, card: this._toJSON(replaceCard), reason: 'guidao', message: `${p.name} 打出替换牌` });
                            engine.emit('judge_retouch', { playerId: p.id, originalCard: this._toJSON(finalResultCard), newCard: this._toJSON(replaceCard) });
                            // 第 5 批（2026-06-10）官方解释对齐：鬼道是"替换"，张角获得"被换下的判定牌"
                            p.handCards.push(finalResultCard);
                            engine.log(`${engine.getPlayerLogName(p)} 发动【鬼道】，获得被换下的判定牌【${finalResultCard.name}】`, 'skill', { playerId: p.id, skill: 'guidao' });
                            finalResultCard = replaceCard;
                        }
                    } else {
                        engine.emit('response_required', {
                            playerId: p.id,
                            responseType: 'guidao',
                            reason: `【${judgeEffectName}】判定结果为【${finalResultCard.name}】，是否使用【鬼道】用黑色牌替换？`,
                            judgeCard: this._toJSON(judgeCard),
                            judgeResult: this._toJSON(finalResultCard),
                            judgeEffectName,
                            availableCards: blackCards.map(c => {
                                const cardData = this._toJSON(c);
                                const isEquip = Object.values(p.equipments).includes(c);
                                if (isEquip) {
                                    const slot = Object.keys(p.equipments).find(key => p.equipments[key] === c);
                                    return { ...cardData, zone: 'equip', slot };
                                }
                                return cardData;
                            }),
                            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
                        });
                        const resp = await engine.waitForResponse(p.id, 'guidao', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
                        if ((resp.response === 'guidao' || resp.response === 'use' || resp.response === 'play') && resp.cardId) {
                            let replaceCard = p.handCards.find(c => c.id === resp.cardId);
                            let fromEquip = false;
                            if (!replaceCard) {
                                for (const [slot, equip] of Object.entries(p.equipments)) {
                                    if (equip && equip.id === resp.cardId) {
                                        replaceCard = equip;
                                        fromEquip = true;
                                        break;
                                    }
                                }
                            }
                            if (replaceCard && (replaceCard.suit === 'spade' || replaceCard.suit === 'club')) {
                                engine.checkAndRevealForSkill(p, '鬼道');
                                if (fromEquip) {
                                    await engine.discardCard(p, replaceCard, { from: 'equip' });
                                } else {
                                    p.handCards = p.handCards.filter(c => c.id !== replaceCard.id);
                                }
                                engine.log(`${engine.getPlayerLogName(p)} 发动【鬼道】，替换判定牌`, 'skill', { playerId: p.id, skill: 'guidao' });
                                engine.emit('skill_activated', { playerId: p.id, skillId: 'guidao', targets: [player.id], message: '鬼道：替换判定牌' });
                                engine.emit('card_shown', { playerId: p.id, card: this._toJSON(replaceCard), reason: 'guidao', message: `${p.name} 打出替换牌` });
                                engine.emit('judge_retouch', { playerId: p.id, originalCard: this._toJSON(finalResultCard), newCard: this._toJSON(replaceCard) });
                                // 第 5 批（2026-06-10）官方解释对齐：鬼道是"替换"，张角获得"被换下的判定牌"
                                p.handCards.push(finalResultCard);
                                engine.log(`${engine.getPlayerLogName(p)} 发动【鬼道】，获得被换下的判定牌【${finalResultCard.name}】`, 'skill', { playerId: p.id, skill: 'guidao' });
                                finalResultCard = replaceCard;
                            }
                        }
                    }
                }
            }
        }

        engine.deck.discard(finalResultCard);

        const isEffective = this.checkJudgeEffectiveness(judgeCard, finalResultCard);
        const finalSuitIcon = SUIT_NAMES[finalResultCard.suit] || finalResultCard.suit;
        engine.emit('judge_result', {
            playerId: player.id,
            judgeCard: this._toJSON(judgeCard),
            resultCard: this._toJSON(finalResultCard),
            effective: isEffective,
            judgeEffectName,
            judgeType: judgeEffectName
        });
        engine.log(`${engine.getPlayerLogName(player)} 【${judgeEffectName}】判定结果：${finalSuitIcon}${finalResultCard.rank}【${finalResultCard.name}】，${isEffective ? '生效' : '失效'}`, 'system');

        await engine.triggerTiming('afterJudgeResolved', {
            judgeCard,
            resultCard: finalResultCard,
            player,
            takenByTiandu: false
        });

        return finalResultCard;
    }

    _toJSON(card) {
        return card && card.toJSON ? card.toJSON() : card;
    }
}
