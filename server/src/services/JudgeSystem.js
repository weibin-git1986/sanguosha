// 判定系统 — 从 GameEngine 拆分出的独立模块
// 处理所有判定相关逻辑：抽判定牌、改判时点调度、判定结果应用、闪电传递
// 对具体技能解耦：通过 judgeOn 时点交由 SkillRegistry 路由到技能类（如 GuicaiSkill/GuidaoSkill）

const SUIT_NAMES = {
    heart: '♥', spade: '♠', club: '♣', diamond: '♦'
};
const SUIT_NAMES_CN = {
    heart: '红桃', spade: '黑桃', club: '草花', diamond: '方块'
};

// 判定动画延迟（毫秒）— 与客户端 ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY (2500ms) 对齐
// 用途：服务端 emit judge_start 后等待此时长再触发 judgeOn 时点（鬼才/鬼道询问），
// 确保客户端判定动画完成后才收到 response_required，双端超时计时器同步启动。
const JUDGE_ANIMATION_DELAY = 2500;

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

        // 等待客户端判定动画完成（与客户端 JUDGE_CLEANUP_DELAY 对齐）
        // 确保动画完成后才触发 judgeOn（鬼才/鬼道询问）→ response_required + 超时计时器，
        // 这样客户端弹窗出现时与服务端超时计时器同步启动，玩家拥有完整的超时时间操作。
        await new Promise(resolve => setTimeout(resolve, JUDGE_ANIMATION_DELAY));

        // 改判阶段（判定进行时 = judgeOn 时点）
        // 统一架构：无条件 dispatchTiming('judgeOn')，由 SkillRegistry 路由到订阅该时点的技能类
        // （如 GuicaiSkill/GuidaoSkill），JudgeSystem 对具体技能名解耦
        // 官方规则：按逆时针顺序从判定者开始遍历所有玩家，每人一次改判机会，有改判则 break
        if (engine.skillRegistry) {
            const startIndex = engine.players.findIndex(p => p.id === player.id);
            for (let i = 0; i < engine.players.length; i++) {
                const idx = (startIndex + i) % engine.players.length;
                const p = engine.players[idx];
                if (p.isDead) continue;
                // dispatchTiming 内部会自动跳过没有订阅 judgeOn 时点的玩家
                const results = await engine.skillRegistry.dispatchTiming('judgeOn', {
                    player, judgeCard, resultCard: finalResultCard
                }, p);
                // 检查是否有改判
                for (const { result } of results) {
                    if (result && result.replaced && result.card) {
                        finalResultCard = result.card;
                        // 注意：原判定牌的处理（鬼才弃置 / 鬼道张角获得）已由技能类内部完成
                        break; // 每次判定只有一次改判机会（按官方规则）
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

        // 等待客户端判定结果动画完成（与客户端 JUDGE_CLEANUP_DELAY 对齐）
        // 确保动画完成后才触发 afterJudgeResolved（天妒/颂威询问）→ response_required + 超时计时器，
        // 这样客户端弹窗出现时与服务端超时计时器同步启动，玩家拥有完整的超时时间操作。
        await new Promise(resolve => setTimeout(resolve, JUDGE_ANIMATION_DELAY));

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
