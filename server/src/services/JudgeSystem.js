// 判定系统 — 从 GameEngine 拆分出的独立模块
// 处理所有判定相关逻辑：抽判定牌、改判时点调度、判定结果应用、闪电传递
// 对具体技能解耦：通过 judgeOn 时点交由 SkillRegistry 路由到技能类（如 GuicaiSkill/GuidaoSkill）

// 复用公共花色映射（Utils.SUIT_TO_SYMBOL / Utils.formatSuit），避免重复造轮子
// 第 24 批修复（2026-07-09）：统一服务端花色规范为"红桃/方块/黑桃/梅花"，原"草花"不符合规范

// 判定动画延迟（毫秒）— 与客户端 ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY (2500ms) 对齐
// 用途：服务端 emit judge_start 后等待此时长再触发 judgeOn 时点（鬼才/鬼道询问），
// 确保客户端判定动画完成后才收到 response_required，双端超时计时器同步启动。
const JUDGE_ANIMATION_DELAY = 2500;

import { Utils } from '../utils/Utils.js';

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
        // 第 25 批重构（2026-07-09）：接口化判定生效判定
        // 设计：
        //   1. 优先遍历所有玩家的技能实例，调用 checkJudgeEffectiveness 钩子
        //      判定型技能（铁骑/八卦阵/雷击）在自己类中实现判定生效逻辑
        //      任一技能返回 boolean 即采用，跳过内置规则
        //   2. 无技能认领时，走内置规则（仅判定型锦囊：乐不思蜀/兵粮寸断/闪电）
        //      这些锦囊没有独立技能类，规则保留在 JudgeSystem 中
        //   3. 默认 return true（未知判定牌视为生效）
        // 符合"不硬编码 + 责权明确 + 技能类自管理"原则

        // 优先：遍历技能实例调用钩子
        if (this.engine?.players) {
            for (const p of this.engine.players) {
                if (p.isDead || !p.skillInstances) continue;
                for (const [, skillInstance] of p.skillInstances) {
                    if (typeof skillInstance.checkJudgeEffectiveness === 'function') {
                        const hookResult = skillInstance.checkJudgeEffectiveness(judgeCard, result);
                        if (hookResult === true) return true;
                        if (hookResult === false) return false;
                        // null = 本技能不参与，继续遍历
                    }
                }
            }
        }

        // 内置规则：仅判定型锦囊（无技能类）
        switch (judgeCard.key) {
            case 'lebusishu':
                // 乐不思蜀：非红桃=判定生效（跳过出牌阶段）；红桃=判定失效（不跳过）
                return result.suit !== 'heart';
            case 'bingliang':
                // 兵粮寸断：非梅花=判定生效（跳过摸牌阶段）；梅花=判定失效（不跳过）
                // 官方规则：判定结果为梅花时不生效（正常摸牌），非梅花则生效（跳过摸牌阶段）
                return result.suit !== 'club';
            case 'shandian': {
                // 闪电：黑桃2-9 → 生效（受3点雷电伤害）
                const rankNum = this.getRankNumber(result.rank);
                return result.suit === 'spade' && rankNum >= 2 && rankNum <= 9;
            }
            default:
                // 修复（2026-07-09）：未知判定牌（如悲歌）无通过/未通过概念，返回 null
                //   原实现返回 true（默认生效），导致 performJudge 输出"判定结果：通过"
                //   对悲歌等"所有花色都有效果"的技能判定造成误导
                //   返回 null 后，performJudge 不输出"通过/未通过"，由技能类自行输出结果日志
                //   鬼才/鬼道 AI 收到 null 时 !null=true → 不改判（正确：无法确定改判方向）
                return null;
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
                // 第 26 批修复（2026-07-09）：修复闪电双推 bug
                // 根因：executeDelayTrick 设置 target.judgeCards = judgeList（Map 数组引用），
                //   导致 player.judgeCards 与 engine.judgeCards.get(id) 是同一引用。
                //   原代码对两者各 push 一次，闪电被添加两次 → 双重闪电判定。
                // 修复：只操作 engine.judgeCards（权威源），同步 player.judgeCards 引用。
                const playerJudgeList = (engine.judgeCards.get(player.id) || []).filter(c => c.key !== 'shandian');
                engine.judgeCards.set(player.id, playerJudgeList);
                player.judgeCards = playerJudgeList;

                if (!engine.judgeCards.has(nextPlayer.id)) {
                    engine.judgeCards.set(nextPlayer.id, []);
                }
                const nextJudgeList = engine.judgeCards.get(nextPlayer.id);
                nextJudgeList.push(shandian);
                nextPlayer.judgeCards = nextJudgeList;

                engine.log(`【闪电】移到 ${engine.getPlayerLogName(nextPlayer)} 的判定区`, 'system');
                return;
            }
            nextIndex = (nextIndex + 1) % engine.players.length;
            checkedCount++;
        }

        // 所有存活玩家都有闪电，直接弃置
        // 第 35 批修复（2026-07-10）：日志移到 discardCards 之前，保证 afterCardDiscarded 时点触发的日志在弃牌日志之后
        engine.log('所有存活玩家判定区都有闪电，【闪电】被弃置', 'system');
        await engine.discardCards([shandian], player);
        const remainList = (engine.judgeCards.get(player.id) || []).filter(c => c.key !== 'shandian');
        engine.judgeCards.set(player.id, remainList);
        player.judgeCards = remainList;
    }

    async applyJudgeResult(player, judgeCard, result) {
        const engine = this.engine;
        // 修复（2026-07-09）：移除与 performJudge 重复的判定结果日志
        // performJudge 已输出"【XX】判定结果：通过/未通过"，此处只输出效果描述
        // 修复（2026-07-09 Bug 8）：移除与 TurnManager/DrawPhaseSystem 重复的跳过阶段日志
        //   原实现 JudgeSystem 输出"【乐不思蜀】跳过出牌阶段"，
        //   后续 TurnManager.executePlayPhase 检测到 skipPlayPhasePlayers 标志后
        //   又输出"张辽 跳过出牌阶段" → 同一事件两条日志。
        //   performJudge 的判定结果日志（"【XX】判定结果：未通过"）已提供锦囊上下文，
        //   TurnManager/DrawPhaseSystem 的日志提供 playerId + skipped 字段（更完整），
        //   JudgeSystem 仅设置跳过标志即可，不重复记录日志。
        if (judgeCard.key === 'lebusishu') {
            if (result.suit !== 'heart') {
                engine.skipPlayPhasePlayers.add(player.id);
            }
            Utils.restoreCardAttributes(judgeCard);
            await engine.discardCards([judgeCard], player);
        } else if (judgeCard.key === 'bingliang') {
            // 兵粮寸断：非梅花=判定生效（跳过摸牌阶段）；梅花=判定失效（不跳过）
            // 官方规则：判定结果为梅花时不生效（正常摸牌），非梅花则生效（跳过摸牌阶段）
            if (result.suit !== 'club') {
                engine.skipDrawPhasePlayers.add(player.id);
            }
            Utils.restoreCardAttributes(judgeCard);
            await engine.discardCards([judgeCard], player);
        } else if (judgeCard.key === 'shandian') {
            const rankNum = this.getRankNumber(result.rank);
            const isLightning = result.suit === 'spade' && rankNum >= 2 && rankNum <= 9;
            if (isLightning) {
                // dealDamageAsync 内部已输出 [damage] 伤害日志，此处不再重复
                await engine.dealDamageAsync(player, null, 3, 'thunder', false, judgeCard);
                Utils.restoreCardAttributes(judgeCard);
                await engine.discardCards([judgeCard], player);
            } else {
                // 第 27 批修复（2026-07-09）：移除冗余日志
                // moveShandianToNext 内部已输出"【闪电】移到 X 的判定区"（信息更完整）
                await this.moveShandianToNext(player, judgeCard);
            }
        }
    }

    async performJudge(player, judgeCard) {
        const engine = this.engine;
        const resultCard = engine.deck.draw();
        if (!resultCard) return null;

        const judgeEffectName = judgeCard.name || judgeCard.key || '';
        let finalResultCard = resultCard;

        const suitIcon = Utils.SUIT_TO_SYMBOL[resultCard.suit] || resultCard.suit;
        const suitNameCN = Utils.formatSuit(resultCard.suit);
        engine.log(`${engine.getPlayerLogName(player)} 进行【${judgeEffectName}】判定，判定牌为${Utils.formatCard(resultCard)}`, 'system');

        engine.emit('judge_start', {
            playerId: player.id,
            judgeCard: this._toJSON(judgeCard),
            resultCard: this._toJSON(resultCard),
            judgeEffectName
        });

        // 等待客户端判定动画完成（与客户端 JUDGE_CLEANUP_DELAY 对齐）
        // 确保动画完成后才触发 judgeOn（鬼才/鬼道询问）→ response_required + 超时计时器，
        // 这样客户端弹窗出现时与服务端超时计时器同步启动，玩家拥有完整的超时时间操作。
        await engine.sleep(JUDGE_ANIMATION_DELAY);

        // 改判阶段（判定进行时 = judgeOn 时点）
        // 架构说明（2026-07-25）：judgeOn 是特殊的"询问型"时点，不走 triggerTiming 阶段2
        //   原因：judgeOn 需要"逐个玩家询问 + 有改判则 break"的语义，
        //         与 triggerTiming 阶段2 的"广播型"（遍历所有玩家不 break）语义不同
        //   设计：手动按座次逆时针遍历玩家，调 dispatchTiming 单独派发
        //         技能类返回 result.replaced 表示是否改判，有改判则 break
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

        // 官方规则对齐（2026-07-14 修复天妒/落英触发时序）：
        //   天妒"判定牌生效后"时点优先于判定牌进入弃牌堆（落英"置入弃牌堆时"）。
        //   正确时序：判定牌生效 → afterJudgeResolved（天妒询问）→ 若天妒获得则直接到手牌 →
        //   若天妒不获得才走 discardCards 进入弃牌堆触发落英（若为梅花）。
        //   原实现先 discardCards 后 afterJudgeResolved，导致落英先拿走梅花判定牌，
        //   天妒从弃牌堆找不到判定牌，违反天妒优先级。
        //   修复：先触发 afterJudgeResolved（天妒），再根据 takenByTiandu 决定是否 discardCards。
        const isEffective = this.checkJudgeEffectiveness(judgeCard, finalResultCard);
        const finalSuitIcon = Utils.SUIT_TO_SYMBOL[finalResultCard.suit] || finalResultCard.suit;
        const wasReplaced = finalResultCard.id !== resultCard.id;
        engine.emit('judge_result', {
            playerId: player.id,
            judgeCard: this._toJSON(judgeCard),
            resultCard: this._toJSON(finalResultCard),
            effective: isEffective === null ? true : isEffective,  // null → true（兼容客户端）
            judgeEffectName,
            judgeType: judgeEffectName
        });
        // 修复（2026-07-09）：避免判定日志重复输出判定牌
        if (isEffective !== null) {
            if (wasReplaced) {
                engine.log(`${engine.getPlayerLogName(player)} 【${judgeEffectName}】判定结果：${Utils.formatCard(finalResultCard)}，${isEffective ? '生效' : '失效'}`, 'system');
            } else {
                engine.log(`${engine.getPlayerLogName(player)} 【${judgeEffectName}】判定结果：${isEffective ? '生效' : '失效'}`, 'system');
            }
        } else if (wasReplaced) {
            engine.log(`${engine.getPlayerLogName(player)} 【${judgeEffectName}】判定结果：${Utils.formatCard(finalResultCard)}`, 'system');
        }

        // 等待客户端判定结果动画完成（与客户端 JUDGE_CLEANUP_DELAY 对齐）
        await engine.sleep(JUDGE_ANIMATION_DELAY);

        // 先触发 afterJudgeResolved（天妒"判定牌生效后"）
        // 天妒获得判定牌时 ctx.takenByTiandu=true，判定牌直接到手牌，不进入弃牌堆
        const judgeCtx = {
            judgeCard,
            resultCard: finalResultCard,
            player,
            takenByTiandu: false
        };
        // 架构统一（2026-07-25）：afterJudgeResolved 是组合时点（由 handleTimingAfterJudgeResolved
        //   内部拆分为 judgeAfter + afterJudge 两个子时点派发），本身不直接派发给玩家技能
        //   skipPlayerDispatch: true 跳过阶段2，避免重复遍历玩家
        await engine.triggerTiming('afterJudgeResolved', judgeCtx, { skipPlayerDispatch: true });

        // 若天妒未获得判定牌，才走 discardCards 进入弃牌堆，触发落英等"弃置梅花获得"类技能
        if (!judgeCtx.takenByTiandu) {
            await engine.discardCards([finalResultCard], player, 'judge');
        }

        return finalResultCard;
    }

    _toJSON(card) {
        return card && card.toJSON ? card.toJSON() : card;
    }
}
