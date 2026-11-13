/**
 * ActionDecisionEngine - 智能决策引擎（Layer 3）
 *
 * 设计依据：.trae/documents/AI智能决策框架设计方案.md v4
 *
 * 职责：
 * 1. selectBestAction(player, context)  - 统一卡牌+技能，按权重选最优
 * 2. selectBestSkill(player, context)   - 仅技能候选
 * 3. selectBestCard(player, context)    - 仅卡牌候选
 *
 * 决策流程：
 *   1. 收集候选（技能候选 + 卡牌候选）
 *   2. 对每个候选计算权重（调 ActionWeightCalculator）
 *   3. 风险阈值过滤（按 riskLevel 分层）
 *   4. 按权重降序选 top-1
 *   5. 调 SkillRegistry.aiSelectTarget/aiSelectCard 完成选择
 *
 * 与 AIBrain 的关系：
 *   - AIBrain.decideUseSkill 优先调 selectBestSkill
 *   - AIBrain.decideUseCard  优先调 selectBestCard
 *   - 失败回退原表驱动 / 硬编码顺序（向后兼容）
 */

import { ActionWeightCalculator, ACTION_WEIGHT_CONFIG } from './ActionWeightCalculator.js';
import { CARD_TABLE, CLAMP_PRESETS } from '../../../shared/card_values.js';
import { isShaCard } from '../skills/BaseSkill.js';
import { isTargetHardBanned } from '../../../shared/target_rules.js';

// 卡牌使用阈值：weight/effectValue ≥ 1.0 才进入候选（低于1.0的卡牌如闪电/闪/被身份规则压制的桃将自然过滤）
const MIN_CARD_PLAY_FIT = 1.0;

export class ActionDecisionEngine {
    /**
     * @param {object} gameEngine - GameEngine 引用
     */
    constructor(gameEngine) {
        this.engine = gameEngine;
        this.calculator = new ActionWeightCalculator(gameEngine);
    }

    // ==================== 统一入口 ====================

    /**
     * 统一选最优动作（卡牌+技能）
     * 用于未来替换 AIBrain 的 useSkill+useCard 二选一硬顺序
     * @param {Player} player - AI 玩家
     * @param {object} context - 决策上下文
     * @returns {object|null} 决策对象 { action, skillId/cardId, targetIds, weight }
     */
    async selectBestAction(player, context = {}) {
        const skillCandidates = await this._collectSkillCandidates(player, context);
        const cardCandidates = await this._collectCardCandidates(player, context);

        const allCandidates = [...skillCandidates, ...cardCandidates];
        if (allCandidates.length === 0) return null;

        allCandidates.sort((a, b) => b.weight - a.weight);
        return allCandidates[0].decision;
    }

    /**
     * 选最优技能（AIBrain.decideUseSkill 调用）
     * @returns {object|null} { action: 'useSkill', skillId, targetIds, weight }
     */
    async selectBestSkill(player, context = {}) {
        const candidates = await this._collectSkillCandidates(player, context);
        if (candidates.length === 0) return null;
        candidates.sort((a, b) => b.weight - a.weight);
        return candidates[0].decision;
    }

    /**
     * 选最优卡牌（AIBrain.decideUseCard 调用）
     * @returns {object|null} { action: 'useCard', cardId, targetIds, weight }
     */
    async selectBestCard(player, context = {}) {
        const candidates = await this._collectCardCandidates(player, context);
        if (candidates.length === 0) return null;
        candidates.sort((a, b) => b.weight - a.weight);
        return candidates[0].decision;
    }

    // ==================== 候选收集 ====================

    /**
     * 收集所有可发动的技能候选
     */
    async _collectSkillCandidates(player, context = {}) {
        const registry = this.engine.skillRegistry;
        if (!registry) return [];

        const candidates = [];
        const activeSkills = registry.getActiveSkills(player)
            .filter(s => this._isSkillUsable(player, s.id, context));

        for (const skill of activeSkills) {
            // 1. 调 SkillRegistry.aiShouldActivate（Layer 2 钩子）
            const activation = await registry.aiShouldActivate(
                player, skill.id, context, this.engine.gameState
            );
            if (!activation.activate) continue;

            // 2. 优先用 customEvaluate（乱武/焚城/苦肉等复杂技能）
            // customEvaluate 已精确计算净收益（含代价），返回 >0 即为正收益
            const skillInstance = registry.getPlayerSkill(player, skill.id);
            let weight;
            let usedCustomEvaluate = false;
            const customWeight = skillInstance?.customEvaluate?.(player, context, this.calculator);
            if (customWeight !== null && customWeight !== undefined) {
                weight = customWeight;
                // customEvaluate 返回 ≤0 表示净收益非正（乱击/乱武 AOE 净收益 ≤0），
                // 不建议发动，直接跳过（用户硬约束：AOE 净收益 > 0 即可用）
                if (weight <= 0) continue;
                usedCustomEvaluate = true;
            } else {
                // 3. 用 getEffects 获取多效果列表，计算权重
                // 仅当 getEffects 返回非空数组时才传 effects，
                // 否则 calculateSkillWeight 会调用 _getDefaultEffects 按 effectCategory 生成默认效果
                const effects = skillInstance?.getEffects?.(player, {
                    ...context, ...activation.context
                }) || [];
                const weightContext = { ...context, ...activation.context };
                if (effects.length > 0) {
                    weightContext.effects = effects;
                }
                weight = this.calculator.calculateSkillWeight(player, skill.id, weightContext);
            }

            // 4. 风险阈值过滤（按 riskLevel 分层）
            // 仅对走 calculateSkillWeight 路径（粗略估算，未精确计算代价）的技能生效。
            // customEvaluate 已精确计算净收益（含代价/概率加权），返回 >0 即为正收益，
            // 按"只要有正收益就应触发"原则不应被风险阈值阻止。
            if (!usedCustomEvaluate) {
                const meta = this.calculator._getSkillMeta(skill.id);
                const riskLevel = meta?.riskLevel || 1;
                const threshold = ACTION_WEIGHT_CONFIG.RISK_THRESHOLDS[riskLevel] || 0;
                if (threshold > 0 && weight < threshold) {
                    continue;
                }
            }

            // 5. 构建决策对象
            const decision = await this._buildSkillDecision(player, skill, context, weight);
            if (decision) {
                candidates.push({ type: 'skill', skill, weight, decision });
            }
        }
        return candidates;
    }

    /**
     * 收集所有可使用的卡牌候选
     *
     * v6: 统一用 _getValidCardTargets 获取合法目标列表 + source 视角净收益做权重计算
     *
     * 流程：
     * 1. 复用 _getValidCardTargets 获取合法目标（距离 + 技能双重过滤）
     *    - 目标为空 → 卡牌不可用，跳过
     *    - 无目标卡牌：目标列表 = [自己]，数量 1
     *    - AOE：目标列表 = 所有存活玩家
     *    - 单目标：目标列表 = 距离+技能过滤后的玩家
     * 2. 计算权重：
     *    - AOE：Σ sourceView(所有目标)
     *    - 单目标/无目标：max(sourceView) 或 sourceView(自己)
     * 3. 正收益(>0)才加入候选，负收益(≤0)自然跳过
     */
    async _collectCardCandidates(player, context = {}) {
        const candidates = [];
        if (!player.handCards || player.handCards.length === 0) return [];

        const aiBrain = this.engine.aiBrain;
        const ctx = {
            ...context,
            evaluator: player,
            gameState: context.gameState || this.engine.getGameState?.(),
            enemies: aiBrain?.getEnemies?.(player) || [],
            allies: aiBrain?.getAllies?.(player) || [],
            lordPlayer: this.engine.players.find(p => p.role === 'lord') || null
        };

        for (const card of player.handCards) {
            // 跳过无法使用的卡
            if (!this._isCardUsable(player, card, context)) continue;

            const entry = CARD_TABLE[card.key]
                || (card.type === 'equip' && card.subtype ? CARD_TABLE[card.subtype] : undefined);
            const isAoe = entry?.isAoe === true;

            // B10 修复4（2026-07-22）：杀类卡牌注入 ignoreArmor 到评估 ctx
            //   复用 getMultiTargetConfig 统一入口，天义/青钢剑等通过 modifier 传递 ignoreArmor
            //   用户硬约束：所有无视防具效果最终通过 context.ignoreArmor 标志生效
            let multiConfig = null;
            let cardCtx = ctx;
            if (isShaCard(card)) {
                multiConfig = this.engine.getMultiTargetConfig?.(player, card);
                if (multiConfig?.ignoreArmor) {
                    cardCtx = { ...ctx, ignoreArmor: true };
                }
            }

            // 修复（2026-07-09）：跳过 onlyAsPrePlay 卡牌（如酒）
            //   酒的唯一作用是 buff 下一张杀，应通过 prePlay 机制在选杀时自动先出，
            //   不应作为独立卡牌被选中（否则可能选中酒后不使用杀，浪费酒 buff）
            if (entry?.onlyAsPrePlay === true) continue;

            // 修复（2026-07-13）：移除 requiresSourceSha 硬性检查
            //   用户硬约束：决斗规则上允许没杀时使用（博弈问题，非规则问题）
            //   AI 决策应通过净收益权重自然反映博弈风险（没杀时决斗失败概率高，权重降低）

            // 统一复用基础设施获取合法目标列表
            const validTargets = this._getValidCardTargets(player, card);
            if (validTargets.length === 0) {
                // Part B 改造：可重铸卡牌无合法目标时走重铸兜底（铁索连环）
                if (entry?.canRecast) {
                    const recastWeight = entry.effectValue || 1.0;
                    candidates.push({
                        type: 'card',
                        card,
                        weight: recastWeight,
                        decision: {
                            action: 'useCard',
                            cardId: card.id,
                            targetIds: [],
                            weight: recastWeight,
                            additionalData: { usageType: 'recast' }
                        }
                    });
                }
                continue;  // 无合法目标 → 卡牌不可用（或已走重铸）
            }

            let weight;
            let target = null;
            let extraTargetB = null;  // 依赖多目标卡牌的第二个目标（借刀杀人 targetB）
            // 额外目标列表：杀类多目标（天义/方天画戟）+ 独立多目标（铁索连环）
            const extraTargets = [];

            if (isAoe) {
                // AOE：累加所有合法目标的 source 视角净收益
                // 危险血量感知：队友 hp ≤ 2 时损失放大 ×1.5（防止误杀低血队友）
                weight = 0;
                for (const t of validTargets) {
                    let v = this._evaluateCardNetValue(card, player, t, cardCtx);
                    if (aiBrain && v < 0 && t.hp <= 2 && aiBrain.isAlly(player, t)) {
                        v *= 1.5;
                    }
                    weight += v;
                }
            } else if (card.needTarget === false || card.type === 'equip') {
                // 无目标卡牌：目标是自己（validTargets = [player]），取 sourceView(自己)
                // Bug 2 修复（2026-07-31）：自目标延时锦囊（闪电）走专用评估路径
                //   根因：闪电 effectType='debuff'，evaluateCardImpactForTarget 会做符号反转，
                //     将"对自己有 debuff 效果"翻转为负值 → _evaluateCardNetValue 返回负值 →
                //     effectiveFit < MIN_CARD_PLAY_FIT → AI 永远不选闪电。
                //   语义修正：闪电的效果是随机/延迟/可传递的，不应按"即时 debuff"评估。
                //     其战略价值由 context_rules.shandian_fewer_allies_boost 规则驱动：
                //     优势局规则不触发（finalFit=0.5 < 1.0，不使用），
                //     均势/劣势局规则触发 playBonus（finalFit >= 1.0，使用）。
                //   实现：自目标延时锦囊直接用 evaluateCardWithModifiers（含 context_rules
                //     修饰器）作为权重，跳过 evaluateCardImpactForTarget 的 debuff 符号反转。
                //   责权划分：本分支仅处理"自目标延时锦囊"的权重计算路径选择，
                //     具体提权幅度由 context_rules 统一管理（不硬编码卡牌名/数值）。
                const registry = this.engine.skillRegistry;
                if (entry?.isDelayTrick === true && registry && typeof registry.evaluateCardWithModifiers === 'function') {
                    weight = registry.evaluateCardWithModifiers(card, player, cardCtx);
                } else {
                    weight = this._evaluateCardNetValue(card, player, player, cardCtx);
                }
            } else {
                // 单目标卡牌：在合法目标中选 sourceView 最大的
                if (card.key === 'jiedao') {
                    // 借刀杀人：遍历所有有武器的目标，过滤掉无非队友 targetB 的（避免误伤队友）
                    // 同时选出最佳 targetB（targetA 攻击范围内血量最低的非队友），返回 [targetA, targetB]
                    let bestValue = -Infinity;
                    let jiedaoTargetB = null;
                    for (const t of validTargets) {
                        // 查找 targetA 攻击范围内的非队友，选血量最低的作为 targetB
                        // 修复（2026-07-22 B05）：增加 p.id !== player.id 排除自己
                        //   根因：isTeammate(traitorId, traitorId) 对内奸返回 false（GameEngine.isTeammate
                        //         L3034 traitor 分支 fallthrough 返回 false），导致内奸玩家自己通过
                        //         !isTeammate 过滤，被选为 targetB（借刀杀人目标含自己）。
                        //   修复：显式排除 player.id，不依赖 isTeammate 对自身的判断。
                        const validTargetBs = this.engine.players.filter(p =>
                            !p.isDead && p.id !== t.id && p.id !== player.id &&
                            this.engine.isInAttackRange(t, p) &&
                            !this.engine.isTeammate(player.id, p.id)
                        );
                        if (validTargetBs.length === 0) continue;
                        const v = this._evaluateCardNetValue(card, player, t, ctx);
                        if (v > bestValue) {
                            bestValue = v;
                            target = t;
                            // 复用 ImmediateTrickSystem 的 targetB 选择策略：血量最低
                            jiedaoTargetB = validTargetBs.reduce((a, b) => a.hp < b.hp ? a : b);
                        }
                    }
                    if (!target) continue;
                    weight = bestValue;
                    extraTargetB = jiedaoTargetB;
                } else {
                    // 通用单目标：遍历合法目标取 sourceView 最大值
                    let bestValue = -Infinity;
                    for (const t of validTargets) {
                        const v = this._evaluateCardNetValue(card, player, t, cardCtx);
                        if (v > bestValue) {
                            bestValue = v;
                            target = t;
                        }
                    }
                    weight = bestValue;

                    // Bug 6 修复（天义/方天画戟多目标增强）：
                    // 当杀类卡牌可指定多个目标时，选出净收益为正的额外目标加入决策。
                    // 天义胜利：extraTargets=1（最多 2 目标）；方天画戟：extraTargets=2（最多 3 目标）。
                    // 仅追加 sourceView > 0 的目标（净收益为正），避免为凑数而误伤队友；
                    // 追加目标的权重累加到总权重，反映多目标的总收益。
                    // B10 修复4：复用循环顶部已获取的 multiConfig，避免重复调用 getMultiTargetConfig
                    if (isShaCard(card) && multiConfig && multiConfig.maxTargets > 1) {
                        const extraCount = multiConfig.maxTargets - 1;
                        const selectedId = target?.id;
                        const ranked = validTargets
                            .filter(t => t.id !== selectedId)
                            .map(t => ({ t, v: this._evaluateCardNetValue(card, player, t, cardCtx) }))
                            .filter(x => x.v > 0)
                            .sort((a, b) => b.v - a.v);
                        for (let i = 0; i < extraCount && i < ranked.length; i++) {
                            extraTargets.push(ranked[i].t);
                            weight += ranked[i].v;
                        }
                    }

                    // Part B 改造（2026-07-23）：独立多目标扩展
                    // 适用卡牌：CARD_TABLE 中声明 maxTargets > 1 的非杀类卡牌（如铁索连环 maxTargets:2）
                    // 与杀类多目标（天义/方天画戟依赖技能配置）的区别：
                    //   独立多目标由卡牌表 maxTargets/minTargets 声明，目标间无依赖关系
                    //   杀类多目标依赖 getMultiTargetConfig（技能 modifier 注入 maxTargets）
                    // 选目标策略：在已选最佳目标之外，追加净收益为正的目标（最多 maxTargets-1 个）
                    if (!isShaCard(card) && entry?.maxTargets > 1 && target) {
                        const extraCount = entry.maxTargets - 1;
                        const selectedId = target.id;
                        const ranked = validTargets
                            .filter(t => t.id !== selectedId)
                            .map(t => ({ t, v: this._evaluateCardNetValue(card, player, t, cardCtx) }))
                            .filter(x => x.v > 0)
                            .sort((a, b) => b.v - a.v);
                        for (let i = 0; i < extraCount && i < ranked.length; i++) {
                            extraTargets.push(ranked[i].t);
                            weight += ranked[i].v;
                        }
                    }
                }
            }

            // Part B 改造（2026-07-23）：重铸兜底逻辑
            // 适用卡牌：CARD_TABLE 中声明 canRecast:true 的卡牌（如铁索连环）
            // 触发条件（满足任一即重铸而非使用）：
            //   (1) 无正收益目标（所有目标净收益 ≤ 0）→ 重铸（弃牌摸1张优于无效使用）
            //   (2) 仅 1 个正收益目标 + recastCondition 返回 true
            //       （单目标使用后场上横置玩家数 ≤ 1，无法形成传导链 → 重铸）
            // 用户需求 3(a)(b)：单目标场景下重铸条件由 recastCondition 函数判断
            if (entry?.canRecast) {
                const allPlayers = this.engine.players.filter(p => !p.isDead);
                // 收集正收益目标（best target 净收益 > 0 时才纳入）
                const positiveTargets = (target && weight > 0)
                    ? [target, ...extraTargets]
                    : [];

                let shouldRecast = false;
                if (positiveTargets.length === 0) {
                    // 无正收益目标 → 重铸
                    shouldRecast = true;
                } else if (positiveTargets.length === 1 && typeof entry.recastCondition === 'function') {
                    // 单目标 + 重铸条件判断
                    shouldRecast = entry.recastCondition(player, positiveTargets, allPlayers);
                }

                if (shouldRecast) {
                    // 重铸决策：无目标，设置 usageType:'recast' 标志
                    // 权重设为 effectValue（刚好通过 MIN_CARD_PLAY_FIT 阈值，低于有用卡牌）
                    const recastWeight = entry.effectValue || 1.0;
                    candidates.push({
                        type: 'card',
                        card,
                        weight: recastWeight,
                        decision: {
                            action: 'useCard',
                            cardId: card.id,
                            targetIds: [],
                            weight: recastWeight,
                            additionalData: { usageType: 'recast' }
                        }
                    });
                    continue;  // 跳过正常使用候选
                }
            }

            // 统一阈值：weight / effectValue ≥ MIN_CARD_PLAY_FIT(1.0) 才进候选
            // AOE 和单目标统一口径：effectiveFit = 净有效使用适配度
            // 火攻花色覆盖等条件由 CARD_SYNERGY_TABLE 通过 playBonus 软性调整 playFit（弃牌防浪费路径）
            const effectiveFit = weight / (entry?.effectValue || 1.0);
            if (effectiveFit < MIN_CARD_PLAY_FIT) continue;

            // 构建目标列表：主目标 + 依赖多目标 extraTargetB（借刀）+ 独立/杀类多目标 extraTargets
            const targetIds = [];
            if (target) targetIds.push(target.id);
            if (extraTargetB) targetIds.push(extraTargetB.id);
            for (const t of extraTargets) targetIds.push(t.id);

            const decision = {
                action: 'useCard',
                cardId: card.id,
                targetIds,
                weight
            };
            candidates.push({ type: 'card', card, weight, decision });
        }
        return candidates;
    }

    // ==================== 决策构建 ====================

    async _buildSkillDecision(player, skill, context, weight) {
        const decision = {
            action: 'useSkill',
            skillId: skill.id,
            targetIds: [],
            weight
        };

        // 选目标（如有）
        const meta = this.calculator._getSkillMeta(skill.id);
        const registry = this.engine.skillRegistry;
        const skillInstance = registry?.getPlayerSkill(player, skill.id);

        // 检查是否需要目标
        if (this._skillNeedsTarget(player, skill.id, meta)) {
            const candidates = this.engine.players.filter(p =>
                !p.isDead && p.id !== player.id
            );
            // 按 effectCategory 筛选目标（增益→己方，减益→敌方）
            const filtered = this.calculator.filterTargetsByEffect(
                player, skill.id, candidates, false
            );
            if (filtered.length === 0) return null;

            // 优先调技能类的 aiSelectTarget（特化逻辑）
            let target = null;
            if (skillInstance && typeof skillInstance.aiSelectTarget === 'function') {
                target = await skillInstance.aiSelectTarget(
                    player, filtered, context, this.engine.gameState
                );
            }
            // 通用兜底：按目标价值排序
            if (!target) {
                target = this._selectDefaultTarget(player, skill.id, filtered);
            }
            if (target) {
                decision.targetIds = [target.id];
            } else if (this._skillRequiresTarget(skill.id, meta)) {
                return null; // 必须有目标但没选到
            }
        }

        return decision;
    }

    // ==================== 目标选择 ====================

    /**
     * 获取卡牌的合法目标列表（统一基础设施，_selectBestCardTarget / _collectCardCandidates 共用）
     *
     * 两层合法性过滤：
     * 1. 距离合法性：GameEngine.getValidTargets（杀范围/顺手牵羊/兵粮寸断距离=1/奇才无视距离）
     * 2. 技能合法性：SkillRegistry.canBeTargetedByCard（帷幕/空城等过滤）
     *
     * 目标池确定规则：
     * - AOE 卡牌（isAoe: true）：所有存活玩家（包括自己）
     * - 无目标卡牌（needTarget===false / equip）：目标为自己
     * - 铁索连环：所有其他存活玩家（无距离限制，由 target_rules 表驱动选目标）
     * - 借刀杀人：有武器的其他存活玩家
     * - 其他单目标卡牌：getValidTargets 距离过滤后的其他玩家
     *
     * @returns {Player[]} 合法目标列表，空数组表示无合法目标（卡牌不可用）
     */
    _getValidCardTargets(player, card) {
        const registry = this.engine.skillRegistry;
        const entry = CARD_TABLE[card.key]
            || (card.type === 'equip' && card.subtype ? CARD_TABLE[card.subtype] : undefined);
        const isAoe = entry?.isAoe === true;

        // 修复（2026-07-13）：移除 requiresSourceSuitMatch 硬性阻断检查
        //   用户硬约束：火攻花色覆盖条件改为通过 CARD_CONDITIONAL_FIT_RULES 软性降低适用度
        //   不在目标筛选阶段硬性 return []，让净收益权重系统自然反映火攻成功率

        // ===== 1. 确定初始候选池 =====
        let candidates;
        if (isAoe) {
            // AOE：所有存活玩家（包括自己）
            candidates = this.engine.players.filter(p => !p.isDead);
        } else if (card.needTarget === false || card.type === 'equip') {
            // 无目标卡牌：目标是自己
            candidates = [player];
            // 架构修复（P0，2026-07-26）：自目标延时锦囊（闪电）补 hasSameDelayTrick 检查
            //   根因：闪电 needTarget=false，本分支不调用 getValidTargets，绕过了
            //   DelayTrickSystem.hasSameDelayTrick 检查，导致 AI 反复选闪电叠加失败
            //   修复：复用 DelayTrickSystem 公共方法，自身判定区已有同名延时锦囊时返回空候选
            const delaySys = this.engine.trickSystem?.delayTrickSystem;
            if (delaySys?.isDelayTrick(card.key) && delaySys.hasSameDelayTrick(player, card.key)) {
                return [];
            }
        } else if (card.key === 'tiesuo') {
            // 铁索连环：所有其他存活玩家（无距离限制）
            candidates = this.engine.players.filter(p =>
                !p.isDead && p.id !== player.id
            );
        } else if (card.key === 'jiedao') {
            // 借刀杀人：有武器的其他存活玩家
            candidates = this.engine.players.filter(p =>
                !p.isDead && p.id !== player.id && p.equipments?.weapon
            );
        } else {
            // 单目标卡牌：复用 GameEngine.getValidTargets 做距离合法性过滤
            const validTargets = (typeof this.engine.getValidTargets === 'function')
                ? this.engine.getValidTargets(player.id, card.key, card)
                : [];
            if (validTargets.length === 0) return [];
            const validTargetIds = new Set(validTargets.map(t => t.id));
            candidates = this.engine.players.filter(p =>
                !p.isDead && p.id !== player.id && validTargetIds.has(p.id)
            );
        }

        if (candidates.length === 0) return [];

        // ===== 2. 技能合法性过滤：帷幕/空城等锁定技保护 =====
        if (registry && typeof registry.canBeTargetedByCard === 'function') {
            candidates = candidates.filter(t => {
                try {
                    return registry.canBeTargetedByCard(t, card.key, card, { source: player });
                } catch (e) {
                    // 检查失败保守保留该目标（不因钩子异常误杀合法目标）
                    return true;
                }
            });
        }

        // ===== 3. 阵营安全硬过滤（P0-2 修复 2026-07-22）=====
        // 根因：target_rules 的 direct_attack_ban_ally 规则原仅用 clampMax=0.1 软钳制，
        //   当所有敌人目标都是负收益时，对队友的负值仍可能被选为"最优"。
        //   修复：复用 isTargetHardBanned 公共辅助函数，在候选收集阶段直接排除被
        //   filter:true 标记的目标（队友被杀/铁索竖置等场景），与 AIBrain.getValidShaTargets
        //   的 isAlly 硬过滤保持一致，实现"入口统一"。
        candidates = candidates.filter(t => !isTargetHardBanned(player, t, card, this.engine.players));

        // 修复（2026-07-13）：移除 requiresTargetHandCards 硬性过滤
        //   用户硬约束：其他卡牌未设此标志，火攻目标无手牌时由净收益权重自然反映（无收益则不选）
        //   执行阶段（ImmediateTrickSystem.executeHuogong）仍会校验目标手牌，失败时回滚

        return candidates;
    }

    // Part B 改造（2026-07-23）：_selectTiesuoTarget 已删除
    // 原硬编码逻辑（优先2竖置敌人/1敌人+1横置队友/单目标）已由表驱动替代：
    //   - 目标排除：target_rules.js tiesuo_ban_vertical_ally + tiesuo_ban_chained_enemy
    //   - 优先级：target_rules.js tiesuo_target_chained_ally(+1.2) > tiesuo_target_vertical_enemy(+1.0)
    //   - 低血量加成：target_rules.js tiesuo_target_low_hp(+0.3)
    //   - 多目标选择：_collectCardCandidates 通用路径 entry.maxTargets 扩展
    //   - 重铸兜底：entry.canRecast + entry.recastCondition
    //   遵循硬约束：AI 决策禁止硬编码；死代码直接删不修。

    /**
     * 计算 source 视角净收益（统一价值口径）
     *
     * 基于 evaluateCardImpactForTarget 的 target 视角带符号值，做阵营反转：
     *   敌人：sourceView = -targetView（敌人受损=收益, 敌人受益=损失）
     *   队友：sourceView = targetView（队友受益=收益, 队友受损=损失）
     *   中立：sourceView = 0（不关心）
     *
     * 语义：
     * - 正值：对 source 是收益（敌人受损/队友受益/自己受益）
     * - 负值：对 source 是损失（队友受损/敌人受益）
     * - 零：中立目标，不影响决策
     *
     * 统一覆盖：
     * - 杀→敌人：+2.9（收益）  杀→队友：-1.4（损失，自然不选）
     * - 桃园→队友：+2.0       桃园→敌人：-2.0（自然不对敌人用）
     * - 铁索→竖置敌人：+2.1   铁索→横置队友：+2.3（均正收益，选最大的）
     *
     * @returns {number} source 视角净收益，>0 表示值得用
     */
    _evaluateCardNetValue(card, source, target, context = {}) {
        const registry = this.engine.skillRegistry;
        if (!registry || typeof registry.evaluateCardImpactForTarget !== 'function') {
            // 兜底：registry 不可用时给默认值
            return 1.0;
        }
        try {
            const ctx = {
                ...context,
                evaluator: source,
                gameState: context.gameState || this.engine.getGameState?.()
            };
            // target 视角带符号值：正值=受益，负值=受损
            const targetView = registry.evaluateCardImpactForTarget(card, target, ctx);
            const aiBrain = this.engine.aiBrain;
            const isEnemy = aiBrain && aiBrain.isEnemy(source, target);
            const isAlly = aiBrain && aiBrain.isAlly(source, target);
            if (isEnemy) return -targetView;
            if (isAlly) return targetView;
            return 0;
        } catch (e) {
            console.warn(`[ActionDecisionEngine] _evaluateCardNetValue failed for ${card?.key} → ${target?.id}:`, e?.message || e);
            return 0;
        }
    }

    _selectDefaultTarget(player, skillId, candidates) {
        if (!candidates || candidates.length === 0) return null;
        const meta = this.calculator._getSkillMeta(skillId);
        const isHeal = meta?.effectCategory === 'buff_hp';
        const isDamage = meta?.effectCategory?.startsWith('debuff_') ||
                        meta?.effectCategory?.startsWith('damage_');

        if (isHeal) {
            // 治疗：选缺血最严重的队友/自己
            return candidates.sort((a, b) => a.hp - b.hp)[0];
        }
        if (isDamage) {
            // 伤害：选血量最低的敌人
            return candidates.sort((a, b) => a.hp - b.hp)[0];
        }
        // 默认：第一个
        return candidates[0];
    }

    // ==================== 辅助方法 ====================

    _isSkillUsable(player, skillId, context) {
        const registry = this.engine.skillRegistry;
        if (!registry) return false;
        // 复用 SkillRegistry.canUseSkill（含限定技限制）
        if (typeof registry.canUseSkill === 'function') {
            if (!registry.canUseSkill(skillId, player)) return false;
        }
        // 回合内已用检查
        if (this.engine.hasUsedSkillThisTurn?.(player, skillId)) return false;
        return true;
    }

    _isCardUsable(player, card, context) {
        // 转发到 GameEngine.canUseCard 统一入口
        // AI 和真实玩家共用同一套资格性检查，避免双端不一致
        const usable = this.engine.canUseCard(player, card, {
            useAs: context?.useAs || null,
            isVirtualCard: context?.isVirtualCard || false
        });
        return usable.ok;
    }

    _skillNeedsTarget(player, skillId, meta) {
        // 转换技（isConvert=true）的目标选择在 onActivateSkill 内部处理
        // （选源牌 + 选转换后卡牌的目标），不在 _buildSkillDecision 中按 effectCategory 筛选
        // 因为转换技的 effectCategory（如 buff_attack side:'self'）与"选敌人打杀"语义不符
        const registry = this.engine.skillRegistry;
        const skillInstance = registry?.getPlayerSkill(player, skillId);
        if (skillInstance?.isConvert) return false;
        // targetType 为 null/self/aoe/all/all_others/all_except_self 的技能不需要 AI 选目标：
        // - null：未指定（触发技/被动技，目标由游戏上下文决定）
        // - self：自身（如苦肉/制衡）
        // - aoe/all/all_others/all_except_self：全员/除自己外全员（如乱武/南蛮入侵），技能内部处理所有受影响者
        const tt = meta?.targetType?.toLowerCase();
        const NO_TARGET_TYPES = new Set(['self', 'aoe', 'all', 'all_others', 'all_except_self']);
        return !!tt && !NO_TARGET_TYPES.has(tt);
    }

    _skillRequiresTarget(skillId, meta) {
        // 大多数主动技必须有目标才能发动
        const noTargetSkills = new Set([
            'zhiheng', 'kurou', 'yingzi', 'luoyi', 'biyue', 'guanxing',
            'jizhi', 'lianying', 'jingce', 'xiaoji', 'luoying', 'jianxiong',
            'yiji', 'niepan', 'jiushi'
        ]);
        return !noTargetSkills.has(skillId);
    }
}
