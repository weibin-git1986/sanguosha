import { Player } from '../models/Player.js';
import { Card } from '../models/Deck.js';
import { ActionDecisionEngine } from './ActionDecisionEngine.js';
import IDENTITY_UTILS from '../../../shared/identity_utils.js';

export class AIBrain {
    constructor(gameEngine) {
        this.gameEngine = gameEngine;
        this.decisionTimeout = 5000;
        this.aggressionLevel = 0.5;
        this.riskTolerance = 0.3;
        // v4: 智能决策引擎（卡牌+技能统一权重）
        this.actionDecisionEngine = new ActionDecisionEngine(gameEngine);
        // 反向挂载：ActionWeightCalculator / ActionDecisionEngine 通过 engine.aiBrain
        // 访问 isEnemy/getAllies/getEnemies，必须确保 engine.aiBrain 可用
        // （AIGameRunner 内部用 aiBrains Map 按 playerId 索引多实例，但所有实例
        //   的阵营判定逻辑相同，都委托给 GameEngine.gameMode，挂任一实例均可）
        if (!gameEngine.aiBrain) {
            gameEngine.aiBrain = this;
        }
    }

    // ==================== AI 回合主循环决策 ====================
    // 注：原 makeDecision/decideUseCard/decideUseSkill/decideGenericSkill/decideRespond/
    //     decideSelectTarget/decideJudge/tryUsePureProfitCard/tryUseOtherCard 系列方法
    //     已于 2026-07-23 删除。
    //     原因：整条链路仅服务于 socket 'ai_decision_request' 外部查询接口，
    //     而该接口是死代码（客户端从未发送，handler 的 isAI 检查也永远跑不通）。
    //     AI 回合主循环走 runAITurnForPlayer → selectBestAction（统一卡牌+技能 EVU 池），
    //     所有响应场景走 ResponseSystem + getAIResponse，均不经过 makeDecision。
    //     遵循硬约束：死代码直接删不修。

    // ==================== 卡牌评估硬编码方法已删除（2026-07-23）====================
    // 已删除：findBestShunshouTarget/findBestGuoheTarget/findBestLebusishuTarget/
    //         findBestBingliangTarget/evaluateTargetValue/evaluateJuedou/evaluateHuogong/
    //         evaluateJiedao/evaluateAOE/evaluateWugu/evaluateTaoyuan/evaluateTiesuo
    // 原因：这些硬编码评估函数仅服务于已删除的 tryUsePureProfitCard/tryUseOtherCard 回退路径
    //       及原 executeAntiWasteStrategy 硬编码分支。
    //       现统一由 ActionDecisionEngine.selectBestCard/selectBestAction + 4 张规则表
    //       （card_values/target_rules/context_rules/card_synergy）数据驱动评估。
    //       硬约束：AI 决策禁止硬编码；死代码直接删不修。
    // 17 个 decide* 硬编码方法已迁移到对应技能类的 aiShouldActivate / aiSelectTarget / customEvaluate
    // 迁移清单：tuxi/luoyi/rende/zhiheng/fanjian/lijian/qingnang/guose/jieyin/jijiang/wusheng/longdan/qixi/lianhuan/leiji/guidao
    // 删除日期：2026-07-01

    isEnemy(player1, player2) {
        if (this.gameEngine.gameMode === '2v2') {
            if (!player1.team || !player2.team) return player1.id !== player2.id;
            return player1.team !== player2.team;
        }
        if (this.gameEngine.gameMode !== 'identity') {
            return player1.id !== player2.id;
        }
        const alive = this.gameEngine.players.filter(p => !p.isDead);
        const traitorAllyMode = IDENTITY_UTILS.getTraitorAllyMode(alive);
        return IDENTITY_UTILS.isIdentityEnemy(player1.role, player2.role, traitorAllyMode);
    }

    _getTraitorAllyMode() {
        const alive = this.gameEngine.players.filter(p => !p.isDead);
        return IDENTITY_UTILS.getTraitorAllyMode(alive);
    }

    isAlly(player1, player2) {
        if (player1.id === player2.id) return true;
        if (this.gameEngine.gameMode !== 'identity') {
            return !this.isEnemy(player1, player2);
        }
        const alive = this.gameEngine.players.filter(p => !p.isDead);
        const traitorAllyMode = IDENTITY_UTILS.getTraitorAllyMode(alive);
        return IDENTITY_UTILS.isIdentityAlly(player1.role, player2.role, traitorAllyMode);
    }

    isNeutral(player1, player2) {
        if (player1.id === player2.id) return false;
        return !this.isEnemy(player1, player2) && !this.isAlly(player1, player2);
    }

    isTeammate(player1, player2) {
        if (player1.id === player2.id) return true;
        return this.isAlly(player1, player2);
    }

    getAllies(player) {
        return this.gameEngine.players.filter(p =>
            !p.isDead && p.id !== player.id && this.isAlly(player, p)
        );
    }

    getEnemies(player) {
        return this.gameEngine.players.filter(p =>
            !p.isDead && p.id !== player.id && this.isEnemy(player, p)
        );
    }

    /**
     * 决斗出杀决策：AI 在决斗中是否出杀
     *
     * 架构修复（C3，2026-07-27）：
     *   原问题：决斗 AI 队友保护逻辑硬编码在 ImmediateTrickSystem.executeJuedou 内部，
     *         且位置在无双 needShaCount 查询之前，导致：
     *         1. 日志硬编码"需要1张"，无双时不显示实际需要张数
     *         2. 绕过了无双技能查询接口，技能激活/亮将路径不完整
     *   修复：把决策逻辑提取到 AIBrain，由 ImmediateTrickSystem 在无双查询后调用，
     *         保证 AI 不出杀时也经过完整的技能查询路径。
     *
     * 决策策略：当 attacker 与 defender 是队友时，按以下优先级决策：
     *   1. defender 是主公 → 不出杀（attacker 自己承受伤害，保护主公不被杀死）
     *   2. attacker 是主公 → 出杀（让队友承受伤害，保护主公）
     *   3. 都不是主公 → 血量高的一方承受伤害（attacker.hp > defender.hp 时不出杀）
     *
     * @param {Player} attacker - 当前需要出杀的一方
     * @param {Player} defender - 当前的防守方（被杀的一方）
     * @returns {boolean} true=出杀；false=不出杀（自己承受伤害）
     */
    shouldPlayShaInJuedou(attacker, defender) {
        if (!attacker || !defender) return true;
        if (attacker.id === defender.id) return true;
        if (!this.isAlly(attacker, defender)) return true;

        const attackerIsLord = attacker.role === 'lord';
        const defenderIsLord = defender.role === 'lord';

        if (defenderIsLord) {
            return false;
        }
        if (!attackerIsLord && attacker.hp > defender.hp) {
            return false;
        }
        return true;
    }

    /**
     * 无懈可击决策（统一入口）
     *
     * 决策流程：
     * 1. 评估"阻止收益"（带符号 → 取绝对值）
     *    - 普通阻止：target 视角评估当前锦囊的影响值
     *    - 反无懈：基于 originalContext 评估原锦囊的影响值（敌方无懈抵消我方锦囊，我方希望原锦囊生效）
     * 2. 阵营符号判断：友方受损（value<0）或 敌方受益（value>0）才阻止
     * 3. 阈值预留：阻止收益 >= threshold 才出无懈（末位淘汰法保留 TopN 机会的牌）
     *
     * 复用基础设施：
     * - SkillRegistry.evaluateCardImpactForTarget：target 视角影响评估
     * - 不另维护 wuxie 规则表，目标卡牌价值变更时自动生效
     *
     * @param {Player} player - 当前决策的 AI 玩家
     * @param {object} context - 决策上下文
     *   - source {Player}        卡牌使用者（反无懈场景=出无懈的玩家）
     *   - target {Player|null}   被影响目标
     *   - cardName {string}      被抵消的卡名（可能为中文，优先用 cardKey/card）
     *   - cardKey {string}       [推荐] 英文卡牌 key（如 'nanman'），评估时优先使用
     *   - card {Card}            [可选] 卡牌对象，含英文 key
     *   - futureTargets {Player[]} 多目标剩余目标列表（AOE/多目标杀统一化）
     *   - index {number}         当前目标在 futureTargets 中的索引
     *   - total {number}         总目标数
     *   - originalContext {object} 链式反无懈时的原始上下文（透传用）
     * @returns {boolean} true=出无懈；false=不出
     */
    shouldUseWuxie(player, context) {
        const ctx = context || {};
        const registry = this.gameEngine?.skillRegistry;

        // 评估基础设施不可用 → 回退原敌我判断
        if (!registry || typeof registry.evaluateCardImpactForTarget !== 'function') {
            return this._shouldUseWuxieFallback(player, ctx);
        }

        // 1. 评估"阻止收益"（绝对值）+ 是否应阻止（阵营符号判断）
        const block = this._evaluateWuxieBlockValue(player, ctx, registry);
        if (!block.shouldBlock) return false;

        // 2. 阈值预留判断（把当前收益纳入总池，避免"用掉当前后未来不够用"）
        const threshold = this.computeWuxieThreshold(player, ctx, block.value);

        // 3. 决策：阻止收益 >= threshold 才出无懈
        return block.value >= threshold;
    }

    /**
     * 评估无懈可击的阻止收益（带符号判断）
     *
     * 普通阻止场景：
     *   - 友方受损（target=友方 && value<0）→ 阻止，收益=|value|
     *   - 敌方受益（target=敌方 && value>0）→ 阻止，收益=|value|
     *
     * 反无懈场景（cardName='无懈可击'/'wuxie' && originalContext 存在）：
     *   - 敌方出无懈抵消原锦囊 → 我方希望原锦囊生效 → 阻止敌方无懈
     *   - 希望原锦囊生效的条件：
     *     - 原锦囊对敌方是 debuff（origTarget=敌方 && origValue<0）→ 希望生效
     *     - 原锦囊对友方是 buff（origTarget=友方 && origValue>0）→ 希望生效
     *
     * @private
     */
    _evaluateWuxieBlockValue(player, ctx, registry) {
        const { source, target, cardName, cardKey, card, originalContext } = ctx;
        const evalCardKey = cardKey || card?.key || cardName;

        // 反无懈场景：基于 originalContext 评估原锦囊
        const isCounterWuxie = (cardName === '无懈可击' || cardKey === 'wuxie') && originalContext;
        if (isCounterWuxie) {
            const origTarget = originalContext.target;
            const origCardKey = originalContext.cardKey || originalContext.card?.key || originalContext.cardName;
            const origSource = originalContext.source;
            if (!origTarget || !origCardKey) return { shouldBlock: false, value: 0 };

            const origValue = registry.evaluateCardImpactForTarget(origCardKey, origTarget, {
                source: origSource
            });
            // 我方希望原锦囊生效 → 阻止敌方无懈
            const origIsAlly = this.isAlly(player, origTarget);
            const wantOrigActive = (origIsAlly && origValue > 0) || (!origIsAlly && origValue < 0);
            if (!wantOrigActive) return { shouldBlock: false, value: 0 };
            return { shouldBlock: true, value: Math.abs(origValue) };
        }

        // 普通阻止：评估当前锦囊对 target 的影响
        if (!target || !evalCardKey) return { shouldBlock: false, value: 0 };

        const targetView = registry.evaluateCardImpactForTarget(evalCardKey, target, {
            source
        });

        const isTargetAlly = this.isAlly(player, target);
        const shouldBlock = (isTargetAlly && targetView < 0) || (!isTargetAlly && targetView > 0);
        if (!shouldBlock) return { shouldBlock: false, value: 0 };
        return { shouldBlock: true, value: Math.abs(targetView) };
    }

    /**
     * 无懈可击阈值计算（末位淘汰法）
     *
     * 原则：N = 手牌中 wuxie 数量。把"当前机会 + 未来机会"纳入同一个总池，
     *       按价值降序取 TopN，threshold = 第 N 名的价值。
     *       当前阻止收益 >= threshold 才出无懈（即当前机会在 TopN 内才用）。
     *
     * 总池扫描范围：
     *   0. 当前机会（currentValue，由 shouldUseWuxie 传入）
     *   1. 友方判定区延时锦囊（即将在判定阶段触发，需阻止）
     *   2. AOE/多目标剩余目标（futureTargets[index+1..]，统一化不局限于 AOE）
     *
     * 边界：
     *   - wuxie 数量 ≤ 0：返回 Infinity（不可能出）
     *   - 总机会数 ≤ wuxie 数量：返回 0（所有机会都能覆盖，当前可用）
     *
     * 修复说明（2026-07-06）：原实现只扫描"未来机会"，未把当前收益纳入总池，
     *   导致"未来机会 ≤ N 时 threshold=0，当前一定用"——但用掉当前后未来就不够覆盖。
     *   修正：把 currentValue 加入总池，末位淘汰在"当前+未来"整体中选 TopN。
     *
     * @param {Player} player - 当前 AI 玩家
     * @param {object} context - 决策上下文（含 futureTargets/index/source/cardKey/cardName）
     * @param {number} [currentValue=0] - 当前阻止收益（绝对值，由 shouldUseWuxie 传入）
     * @returns {number} 阈值（阻止收益 >= 阈值才出无懈）
     */
    computeWuxieThreshold(player, context, currentValue = 0) {
        const e = this.gameEngine;
        if (!e || !e.skillRegistry) return 0;
        const registry = e.skillRegistry;

        // 1. N = 手牌中 wuxie 数量
        const wuxieCount = player.handCards.filter(c => c.key === 'wuxie').length;
        if (wuxieCount <= 0) return Infinity;

        const ctx = context || {};
        const { futureTargets = [], index = 0, source, cardKey, card, cardName } = ctx;
        const evalCardKey = cardKey || card?.key || cardName;

        // 2. 收集所有"阻止机会"的收益值（当前 + 未来）
        const blockOpportunities = [];

        // 2.0 当前机会（纳入总池，避免"用掉当前后未来不够用"的问题）
        if (currentValue > 0) {
            blockOpportunities.push(currentValue);
        }

        // 2.1 友方判定区延时锦囊（即将在判定阶段触发）
        //     延时锦囊激活时 source=null（系统触发），target=判定区持有者
        const allies = [player, ...this.getAllies(player)];
        for (const ally of allies) {
            const judgeCards = ally.judgeCards || [];
            for (const judgeCard of judgeCards) {
                if (!judgeCard) continue;
                const value = registry.evaluateCardImpactForTarget(judgeCard, ally, {
                    source: null
                });
                // 友方判定区延时锦囊：debuff → value<0 → 阻止收益=|value|
                if (value < 0) {
                    blockOpportunities.push(Math.abs(value));
                }
            }
        }

        // 2.2 AOE/多目标剩余目标（index 之后的目标，统一化不局限于 AOE）
        if (Array.isArray(futureTargets) && futureTargets.length > 0 && evalCardKey) {
            for (let i = index + 1; i < futureTargets.length; i++) {
                const futureTarget = futureTargets[i];
                if (!futureTarget || futureTarget.isDead) continue;
                const value = registry.evaluateCardImpactForTarget(evalCardKey, futureTarget, {
                    source
                });
                // 阻止条件：友方受损（value<0）或 敌方受益（value>0）
                const isTargetAlly = this.isAlly(player, futureTarget);
                const shouldBlock = (isTargetAlly && value < 0) || (!isTargetAlly && value > 0);
                if (shouldBlock) {
                    blockOpportunities.push(Math.abs(value));
                }
            }
        }

        // 3. 末位淘汰：总机会池（当前+未来）按价值降序取 TopN
        //    threshold = 第 N 名的价值；当前收益 >= threshold → 当前在 TopN 内 → 用
        if (blockOpportunities.length <= wuxieCount) {
            // 总机会不超过手牌数，所有都能覆盖，threshold = 0
            return 0;
        }
        // 按价值降序排序，取第 N 名作为 threshold
        blockOpportunities.sort((a, b) => b - a);
        return blockOpportunities[wuxieCount - 1] || 0;
    }

    /**
     * 无懈可击决策回退（评估基础设施不可用时使用）
     * P0-4 修复（2026-07-22）：修正阵营判断逻辑
     *   原第二个条件 !isTargetAlly && !isSourceEnemy（敌方被友方/自己针对）返回 true，
     *   导致主公对指向反贼的锦囊出无懈保护敌方。
     *   修复：回退路径仅保护友方（友方被敌方针对时阻止），不保护敌方。
     *   原因：回退路径无法判断 buff/debuff，保守策略是仅保护友方，避免错误保护敌方。
     * @private
     */
    _shouldUseWuxieFallback(player, context) {
        const { source, target } = context || {};
        if (!target) return false;
        const isTargetAlly = this.isAlly(player, target);
        const isSourceEnemy = this.isEnemy(player, source);
        // 仅友方被敌方针对时阻止（保护友方）
        if (isTargetAlly && isSourceEnemy) return true;
        return false;
    }
}

export class AIGameRunner {
    /**
     * @param {object} gameEngine - GameEngine 引用
     * @param {Map} aiBrains - playerId → AIBrain 映射（可选）
     * @param {object} options - 配置项
     *   - fastMode {boolean} - 快速模式：禁用所有决策延时（用于测试/批量模拟）
     *   - turnDelay/cardDelay/phaseDelay {number} - 自定义延时（ms），默认 1000/1500/800
     */
    constructor(gameEngine, aiBrains = new Map(), options = {}) {
        this.gameEngine = gameEngine;
        this.aiBrains = aiBrains;
        this.isRunning = false;
        // fastMode：测试/批量模拟时禁用所有延时，由 delay() 统一短路
        this.fastMode = !!options.fastMode;
        this.turnDelay = options.turnDelay ?? 1000;
        this.cardDelay = options.cardDelay ?? 1500;
        this.phaseDelay = options.phaseDelay ?? 800;
    }

    registerAI(playerId, aiBrain) {
        this.aiBrains.set(playerId, aiBrain);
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
                            // 游戏结束时立即退出出牌循环（如击杀主公导致游戏结束）
                            // 否则 AI 会继续激活技能（如苦肉），产生无限循环
                            if (this.gameEngine.gameState !== 'playing') break;

                            // v5: 统一决策入口（卡牌+技能在同一个 EVU 池中竞争，消除"先技能后卡牌"硬顺序）
                            const bestAction = await aiBrain.actionDecisionEngine.selectBestAction(player, {});
                            if (!bestAction) break;

                            if (bestAction.action === 'useSkill') {
                                const result = await this.gameEngine.activateSkill(bestAction.skillId, player.id, bestAction.targetIds);
                                if (result?.success) {
                                    playCount++;
                                    await this.delay(this.cardDelay);
                                    continue;
                                }
                                break;  // 技能执行失败，结束出牌阶段
                            }

                            if (bestAction.action === 'useCard') {
                                // 前置组合查找：选出最优牌后、执行前，检查是否有前置牌需先出
                                // 例如：选中杀 → 查找手牌中是否有酒 → 有酒先出酒 → 再出杀
                                const selectedCard = player.handCards.find(c => c.id === bestAction.cardId);
                                const registry = this.gameEngine.skillRegistry;
                                if (selectedCard && registry && typeof registry.findPrePlayCards === 'function') {
                                    const prePlayCards = registry.findPrePlayCards(player, selectedCard, {
                                        enemies: aiBrain.getEnemies(player),
                                        allies: aiBrain.getAllies(player),
                                        gameState: this.gameEngine.getGameState()
                                    });
                                    if (prePlayCards.length > 0) {
                                        // 先出第一张前置牌（如酒），不递归查找（避免无限循环）
                                        // 前置牌出完后，下一轮循环会重新决策，原选中的牌（杀）仍会被选中
                                        const preCard = prePlayCards[0].card;
                                        const preResult = await this.gameEngine.useCard(player.id, preCard.id, []);
                                        if (preResult?.success) {
                                            playCount++;
                                            await this.delay(this.cardDelay);
                                            continue;
                                        }
                                    }
                                }
                                const result = await this.gameEngine.useCard(player.id, bestAction.cardId, bestAction.targetIds, bestAction.additionalData);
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

                        // I-9 修复：endTurn 之前再次确认仍是当前玩家，避免越权结束他人回合
                        const stillMine = this.gameEngine.getCurrentPlayer();
                        if (stillMine && stillMine.id === player.id && this.gameEngine.phase === 'play') {
                            await this.gameEngine.endTurn(player.id);
                        }
                        return;
                    } else if (phase === 'discard' || phase === 'end') {
                        // 异常恢复：TurnManager.endTurn 链式调用中断后（如 executeDiscardPhase 内部异常），
                        // phase 可能停留在 discard/end。此时直接调 endTurn 续接链：
                        // endTurn → executeDiscardPhase（excess=0 跳过）→ executeEndPhase → nextPlayer → startTurn
                        // 避免 AIGameRunner 卡在 discard/end 阶段无限循环
                        try {
                            await this.gameEngine.endTurn(player.id);
                        } catch (e) {
                            console.error(`[AIGameRunner] Failed to resume endTurn at phase=${phase}:`, e);
                        }
                        return;
                    } else if (phase === 'idle' || phase === 'hero_select') {
                        break;
                    }
                } catch (error) {
                    console.error(`[AIGameRunner] AI turn error:`, error);
                    try {
                        const current = this.gameEngine.getCurrentPlayer();
                        if (current && current.id === player.id) {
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
        // 改造（2026-07-23）：弃牌防浪费统一走 selectBestCard 卡牌权重决策系统
        //   原实现：遍历 trick 牌 → 硬编码 if/else 分支调用 evaluateJiedao/evaluateJuedou/
        //           evaluateHuogong/findBestGuoheTarget/findBestShunshouTarget/findBestLebusishuTarget/
        //           findBestBingliangTarget，存在 bug（阈值恒真 `0.8 >= 0.7`）且违反硬约束
        //           （AI 决策禁止硬编码）。
        //   新实现：通过 scenario='self_anti_waste' 让 context_rules.js 软提升 playBonus，
        //           复用统一入口 selectBestCard → _collectCardCandidates → _evaluateCardNetValue
        //           → evaluateCardValueForTarget → collectContextRuleModifiers 全链。
        //   责权划分：context_rules.js 负责防浪费阈值与排除规则；AIBrain 只负责循环驱动。
        //   入口统一：所有卡牌出牌评估走 selectBestCard，不再分支硬编码。
        const handLimit = this.gameEngine?.getHandLimit?.(player) ?? player.hp;
        const decisionEngine = aiBrain?.actionDecisionEngine;
        if (!decisionEngine || typeof decisionEngine.selectBestCard !== 'function') return;

        // 安全阀：最多循环"当前手牌数 + 2"次，防止异常无限循环
        const maxIterations = player.handCards.length + 2;
        for (let i = 0; i < maxIterations; i++) {
            if (player.handCards.length <= handLimit) return;

            let bestAction = null;
            try {
                bestAction = await decisionEngine.selectBestCard(player, { scenario: 'self_anti_waste' });
            } catch (err) {
                console.warn('[AIGameRunner] anti-waste selectBestCard 失败:', err?.message || err);
                return;
            }

            // 无正收益可打牌或决策引擎返回 pass/null → 停止防浪费，交给后续弃牌阶段
            if (!bestAction || bestAction.action !== 'useCard') return;

            try {
                const result = await this.gameEngine.useCard(player.id, bestAction.cardId, bestAction.targetIds || [], bestAction.additionalData);
                if (!result?.success) return;  // 出牌失败则停止，避免卡牌被消耗后无限重试
                await this.delay(this.cardDelay);
            } catch (error) {
                console.error('[AIGameRunner] Anti-waste use card failed:', error);
                return;
            }
        }
    }

    delay(ms) {
        // fastMode 统一短路：所有 turnDelay/cardDelay/phaseDelay 都走这里，无需逐处修改
        if (this.fastMode) return Promise.resolve();
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}
