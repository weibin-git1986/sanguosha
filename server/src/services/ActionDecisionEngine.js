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
import { SHA_KEYS } from '../skills/BaseSkill.js';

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

            // 2. 优先用 customEvaluate（乱武/焚城等复杂技能）
            const skillInstance = registry.getPlayerSkill(player, skill.id);
            let weight;
            const customWeight = skillInstance?.customEvaluate?.(player, context, this.calculator);
            if (customWeight !== null && customWeight !== undefined) {
                weight = customWeight;
                // customEvaluate 返回 ≤0 表示净收益非正（乱击/乱武 AOE 净收益 ≤0），
                // 不建议发动，直接跳过（用户硬约束：AOE 净收益 > 0 即可用）
                if (weight <= 0) continue;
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
            const meta = this.calculator._getSkillMeta(skill.id);
            const riskLevel = meta?.riskLevel || 1;
            const threshold = ACTION_WEIGHT_CONFIG.RISK_THRESHOLDS[riskLevel] || 0;
            if (threshold > 0 && weight < threshold) {
                continue;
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
     */
    async _collectCardCandidates(player, context = {}) {
        const candidates = [];
        if (!player.handCards || player.handCards.length === 0) return [];

        for (const card of player.handCards) {
            // 跳过无法使用的卡
            if (!this._isCardUsable(player, card, context)) continue;

            // 选最优目标（合法性过滤已在 _selectBestCardTarget 内完成）
            const target = await this._selectBestCardTarget(player, card, context);

            // 合法性验证：需要目标的卡牌若无法选到合法目标，跳过（避免无效决策）
            // needTarget===false / equip 的卡牌不需要目标，target=null 是正常的
            if (card.needTarget !== false && card.type !== 'equip' && !target) {
                continue;
            }

            // 目标筛选器：增益→己方，减益→敌方（用户硬约束）
            if (target) {
                const filtered = this.calculator.filterTargetsByEffect(
                    player, card.key, [target], true
                );
                if (filtered.length === 0) continue;
            }

            const weight = this.calculator.calculateCardWeight(player, card, {
                ...context, target
            });

            // 卡牌风险阈值过滤（低风险，不设阈值）
            if (weight <= 0) continue;

            const decision = {
                action: 'useCard',
                cardId: card.id,
                targetIds: target ? [target.id] : [],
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
     * 选最优卡牌目标
     *
     * 三层处理：
     * 1. 合法性过滤（复用现有基础设施，不重复造轮子）：
     *    a. GameEngine.getValidTargets → 距离合法性（杀范围/顺手牵羊/兵粮寸断距离=1/奇才无视距离）
     *    b. SkillRegistry.canBeTargetedByCard → 技能合法性（帷幕/空城等过滤）
     * 2. 阵营过滤：filterTargetsByEffect（增益→己方，减益→敌方）
     * 3. 价值排序：evaluateCardValueForTarget（target_rules 表驱动）
     *
     * 无目标卡牌（needTarget===false / equip）：返回 null
     * 铁索连环（双目标）/ 借刀杀人（需武器）：走专用逻辑
     */
    async _selectBestCardTarget(player, card, context) {
        const aiBrain = this.engine.aiBrain;
        if (!aiBrain) return null;

        // 无目标卡牌：用卡牌自身元数据判断，不硬编码卡牌清单
        // needTarget===false 涵盖 wuzhong/tao/jiu/taoyuan/wugu/nanman/wanjian/shandian/wuxie/shan
        if (card.needTarget === false || card.type === 'equip') {
            return null;
        }

        // 铁索连环是双目标卡牌，走专用逻辑（无距离限制）
        if (card.key === 'tiesuo') {
            const candidates = this.engine.players.filter(p =>
                !p.isDead && p.id !== player.id
            );
            return this._selectTiesuoTarget(player, candidates);
        }

        // 借刀杀人需选有武器的目标，走专用逻辑（武器是硬性前置条件，不是价值排序）
        if (card.key === 'jiedao') {
            const candidates = this.engine.players.filter(p =>
                !p.isDead && p.id !== player.id && p.equipments?.weapon
            );
            return candidates[0] || null;
        }

        // ===== 单目标卡牌：先合法性过滤，再价值排序 =====
        const registry = this.engine.skillRegistry;

        // 合法性过滤层 1：复用 GameEngine.getValidTargets（距离合法性）
        // getValidTargets 内部处理：杀/火杀/雷杀攻击范围、顺手牵羊/兵粮寸断距离=1、奇才 noDistanceLimit
        const validTargets = (typeof this.engine.getValidTargets === 'function')
            ? this.engine.getValidTargets(player.id, card.key, card)
            : [];
        if (validTargets.length === 0) return null;  // 无距离合法目标
        const validTargetIds = new Set(validTargets.map(t => t.id));

        // 候选池：距离合法的玩家
        let candidates = this.engine.players.filter(p =>
            !p.isDead && p.id !== player.id && validTargetIds.has(p.id)
        );
        if (candidates.length === 0) return null;

        // 合法性过滤层 2：复用 SkillRegistry.canBeTargetedByCard（技能合法性）
        // 过滤帷幕/空城等锁定技保护的目标，避免决策层选出会被执行层拒绝的目标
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
        if (candidates.length === 0) return null;  // 距离合法但被技能过滤

        // 短路：只有 1 个合法目标时直接返回，无需评估
        if (candidates.length === 1) return candidates[0];

        // 价值排序：在合法候选池上选最优
        if (!registry || typeof registry.evaluateCardValueForTarget !== 'function') {
            // 兜底：无 registry 时选第一个敌人
            const enemies = candidates.filter(t => aiBrain.isEnemy(player, t));
            return enemies[0] || candidates[0];
        }

        const ctx = {
            evaluator: player,
            gameState: this.engine.getGameState?.()
        };
        let bestTarget = null;
        let bestValue = -Infinity;
        for (const target of candidates) {
            try {
                const value = registry.evaluateCardValueForTarget(card, player, target, ctx);
                if (value > bestValue) {
                    bestValue = value;
                    bestTarget = target;
                }
            } catch (e) {
                // 单个目标评估失败不阻塞，跳过该目标
                console.warn(`[ActionDecisionEngine] evaluateCardValueForTarget failed for ${card.key} → ${target.id}:`, e?.message || e);
            }
        }
        return bestTarget;
    }

    _selectTiesuoTarget(player, candidates) {
        const aiBrain = this.engine.aiBrain;
        // 1. 优先竖置的敌人
        const verticalEnemies = candidates.filter(t =>
            aiBrain.isEnemy(player, t) && !t.chained
        );
        if (verticalEnemies.length > 0) return verticalEnemies[0];
        // 2. 次选横置的队友/自己（解除传导）
        const chainedAllies = candidates.filter(t =>
            (!aiBrain.isEnemy(player, t) || t.id === player.id) && t.chained
        );
        if (chainedAllies.length > 0) return chainedAllies[0];
        return null;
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
        // 响应牌（闪/无懈可击）不能在出牌阶段主动使用
        if (card.usageType === 'response') return false;
        // 杀次数检查：复用 GameEngine.getAvailableShaCount 统一入口
        // 官方规则：sha/huosha/leisha/bing_sha 共享同一杀次数配额（用 SHA_KEYS 判断）
        // getAvailableShaCount = max(0, getShaLimit - getCurrentShaCount)，已含咆哮/诸葛连弩等修饰
        if (SHA_KEYS.includes(card.key)) {
            const available = this.engine.getAvailableShaCount
                ? this.engine.getAvailableShaCount(player)
                : Math.max(0, (this.engine.getShaLimit?.(player) ?? 1) - (this.engine.shaCount?.get(player.id) || 0));
            if (available <= 0) return false;
        }
        // 注意：前置组合查找（prePlayDependencies）不在此处检查
        // 前置组合是"出牌顺序优化"，不是"出牌资格过滤"，应在 AI 出牌循环中处理
        return true;
    }

    _skillNeedsTarget(player, skillId, meta) {
        // 转换技（isConvert=true）的目标选择在 onActivateSkill 内部处理
        // （选源牌 + 选转换后卡牌的目标），不在 _buildSkillDecision 中按 effectCategory 筛选
        // 因为转换技的 effectCategory（如 buff_attack side:'self'）与"选敌人打杀"语义不符
        const registry = this.engine.skillRegistry;
        const skillInstance = registry?.getPlayerSkill(player, skillId);
        if (skillInstance?.isConvert) return false;
        // 有 targetType 的技能需要目标
        return meta?.targetType && meta.targetType !== 'self';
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
