/**
 * 属性伤害铁索连环传导评估器（双端共享）
 *
 * 设计目的：
 * - 统一"属性伤害通过横置状态进行传导"的评估逻辑，消除焚城/属性杀/AOE 等多处的重复实现
 * - 以后新增属性伤害技能时，直接调用本文件提供的接口即可完成传导评估
 * - 遵循"不重复造轮子"硬性规则，作为公共基础设施供所有模块复用
 *
 * 提供的接口：
 *   countChainedBySide(source, players, isEnemyFn)
 *     ——统计场上横置角色按阵营分布（友方含自身）
 *   shouldAbortByChainRisk(source, players, isEnemyFn, minEnemyAdvantage)
 *     ——判断是否应因传导风险中止发动（用户硬约束：横置敌人比横置队友多至少N个才允许）
 *   evaluateChainDamageNetValue(params)
 *     ——计算传导伤害净收益（敌人正、友军负、自身负）
 *   getEffectiveElementalDamage(target, baseDamage, damageType)
 *     ——防具修正后的实际伤害值（藤甲火伤+1、白银狮子减伤1）
 *   evaluateElementalChainImpact(params)
 *     ——完整评估入口（组合上述接口，供 customEvaluate 调用）
 *
 * 双端加载方式：
 * - Node.js：module.exports
 * - 浏览器：window.CHAIN_DAMAGE_EVALUATOR
 * - SkillRegistry：通过 __loadSharedData 加载到 vm sandbox
 *
 * 依赖：
 * - 不依赖任何外部模块（阵营判断通过 isEnemyFn 回调传入）
 * - 纯计算函数，无副作用
 */
(function() {
    'use strict';

    // ===== 核心汇率常量（与 SKILL.md 用户硬约束一致）=====
    var HP_TO_CARD_RATE = 2.0;       // 1 血 = 2.0 EVU
    var CARD_VALUE_UNIT = 1.0;       // 1 牌 = 1.0 EVU
    var HP_CRITICAL_THRESHOLD = 2;   // 危险血量阈值
    var HP_CRITICAL_MULTIPLIER = 1.5; // 危险血量损失放大倍率

    /**
     * 统计场上横置角色按阵营分布
     *
     * 友方横置包含使用者自身（自身横置时也会被属性杀传导）。
     * 阵营判断通过回调函数传入，兼容 AIBrain.isEnemy 和 identity_utils 两种来源。
     *
     * @param {Player} source - 发动者/评估者
     * @param {Player[]} players - 所有存活玩家列表（含友军和敌人）
     * @param {Function} isEnemyFn - (source, target) => boolean 阵营判断回调
     * @returns {{ ally: number, enemy: number }} 友方横置数（含自身）和敌方横置数
     */
    function countChainedBySide(source, players, isEnemyFn) {
        if (!source) return { ally: 0, enemy: 0 };
        var ally = 0, enemy = 0;
        // 使用者自身横置也算友方横置
        if (source.chained) ally++;
        var list = players || [];
        for (var i = 0; i < list.length; i++) {
            var p = list[i];
            if (!p || p.isDead || p.id === source.id || !p.chained) continue;
            if (isEnemyFn && isEnemyFn(source, p)) {
                enemy++;
            } else {
                ally++;
            }
        }
        return { ally: ally, enemy: enemy };
    }

    /**
     * 判断是否应因铁索连环传导风险而中止发动
     *
     * 用户硬约束（焚城）：只有当横置的敌人数量比横置队友多至少 N 个时，才允许发动。
     * 此函数将此判断提取为通用接口，N 可通过 minEnemyAdvantage 参数配置。
     *
     * @param {Player} source - 发动者
     * @param {Player[]} players - 所有存活玩家列表
     * @param {Function} isEnemyFn - (source, target) => boolean 阵营判断回调
     * @param {number} minEnemyAdvantage - 横置敌人需比横置队友多至少几个（默认 0 = 不限制）
     * @returns {boolean} true 表示应中止发动
     */
    function shouldAbortByChainRisk(source, players, isEnemyFn, minEnemyAdvantage) {
        if (minEnemyAdvantage <= 0) return false;
        var counts = countChainedBySide(source, players, isEnemyFn);
        // 横置敌人 - 横置队友 < minEnemyAdvantage → 风险过大，应中止
        return (counts.enemy - counts.ally) < minEnemyAdvantage;
    }

    /**
     * 计算防具修正后的实际属性伤害值
     *
     * 官方规则对齐：
     * - 藤甲（tengjia）：受到火焰伤害时，伤害 +1
     * - 白银狮子（bailishi）：每次受到伤害时，伤害 -1（最低 0）
     * - 其他防具：不修正
     *
     * @param {Player} target - 受伤目标
     * @param {number} baseDamage - 基础伤害值
     * @param {string} damageType - 伤害类型 ('fire'/'thunder'/'normal')
     * @returns {number} 防具修正后的实际伤害值
     */
    function getEffectiveElementalDamage(target, baseDamage, damageType) {
        var damage = baseDamage;
        var armor = target && target.equipments ? target.equipments.armor : null;
        if (!armor) return damage;

        // 藤甲：受到火焰伤害时，伤害 +1
        if (armor.key === 'tengjia' && damageType === 'fire') {
            damage += 1;
        }
        // 白银狮子：受到伤害时，若伤害 > 1 则伤害 -1（官方规则 2026-07-15）
        if (armor.key === 'baiyin') {
            if (damage > 1) damage -= 1;
        }
        return damage;
    }

    /**
     * 计算属性伤害通过铁索连环传导的净收益
     *
     * 官方规则：属性伤害沿铁索连环传导，每个横置角色依次受伤害（一个结算一个，死亡不终止传导）。
     * 本函数计算传导到所有横置角色（不含直接受伤的原始目标）的伤害净收益。
     *
     * @param {object} params - 参数
     *   @param {Player} params.source - 发动者
     *   @param {Player} params.originTarget - 直接受属性伤害的原始目标（已计入主循环，不重复计算）
     *   @param {Player[]} params.players - 所有存活玩家列表
     *   @param {number} params.baseDamage - 基础伤害值
     *   @param {string} params.damageType - 伤害类型 ('fire'/'thunder'/'normal')
     *   @param {Function} params.isEnemyFn - (source, target) => boolean 阵营判断回调
     *   @param {number} [params.hpValue] - 1 HP 的 EVU 价值（默认 2.0）
     *   @param {number} [params.lowHpThreshold] - 低血阈值（默认 2）
     *   @param {number} [params.lowHpMult] - 低血倍率（默认 1.5）
     * @returns {number} 传导伤害净收益（敌人正、友军负、自身负）
     */
    function evaluateChainDamageNetValue(params) {
        var source = params.source;
        var originTarget = params.originTarget;
        var players = params.players || [];
        var baseDamage = params.baseDamage;
        var damageType = params.damageType || 'fire';
        var isEnemyFn = params.isEnemyFn;
        var hpValue = params.hpValue != null ? params.hpValue : HP_TO_CARD_RATE;
        var lowHpThreshold = params.lowHpThreshold != null ? params.lowHpThreshold : HP_CRITICAL_THRESHOLD;
        var lowHpMult = params.lowHpMult != null ? params.lowHpMult : HP_CRITICAL_MULTIPLIER;

        var chainNetValue = 0;

        // 遍历所有横置角色（不含原始目标，已计入主循环）
        // 同时跳过 source —— 自身横置的传导自损在循环后单独处理，避免 players 含 source 时重复计算
        for (var i = 0; i < players.length; i++) {
            var p = players[i];
            if (!p || p.isDead) continue;
            if (originTarget && p.id === originTarget.id) continue;
            if (p.id === source.id) continue;
            if (!p.chained) continue;

            // 传导伤害同样受防具修正
            var effectiveDamage = getEffectiveElementalDamage(p, baseDamage, damageType);
            var lowHpMult = p.hp <= lowHpThreshold ? lowHpMult : 1.0;
            var lossValue = effectiveDamage * hpValue * lowHpMult;

            // 敌人损失为正收益，友军损失为负收益
            var isEnemy = isEnemyFn ? isEnemyFn(source, p) : (p.id !== source.id);
            chainNetValue += isEnemy ? lossValue : -lossValue;
        }

        // 使用者自身横置时也会被传导（若自身不是直接受伤的原始目标）
        if (source.chained && (!originTarget || source.id !== originTarget.id)) {
            var selfDamage = getEffectiveElementalDamage(source, baseDamage, damageType);
            var selfLowHpMult = source.hp <= lowHpThreshold ? lowHpMult : 1.0;
            var selfLossValue = selfDamage * hpValue * selfLowHpMult;
            // 自身受传导伤害为负收益（自损）
            chainNetValue -= selfLossValue;
        }

        return chainNetValue;
    }

    /**
     * 完整的属性伤害传导评估入口（供 customEvaluate 调用）
     *
     * 组合 countChainedBySide + shouldAbortByChainRisk + evaluateChainDamageNetValue，
     * 提供一站式评估接口。焚城等限定技的 customEvaluate 可直接调用此函数。
     *
     * @param {object} params - 参数
     *   @param {Player} params.source - 发动者
     *   @param {Player[]} params.players - 所有存活玩家列表
     *   @param {Player[]} params.directTargets - 直接受属性伤害的目标列表（AOE 场景为多个）
     *   @param {number} params.baseDamage - 基础伤害值
     *   @param {string} params.damageType - 伤害类型 ('fire'/'thunder'/'normal')
     *   @param {Function} params.isEnemyFn - (source, target) => boolean 阵营判断回调
     *   @param {number} [params.minEnemyAdvantage] - 发动条件：横置敌人需比横置队友多至少N个（默认 0 = 不限制）
     *   @param {number} [params.hpValue] - 1 HP 的 EVU 价值（默认 2.0）
     *   @param {number} [params.lowHpThreshold] - 低血阈值（默认 2）
     *   @param {number} [params.lowHpMult] - 低血倍率（默认 1.5）
     * @returns {object} 评估结果
     *   - shouldAbort: boolean 是否应中止发动
     *   - allyChained: number 友方横置数（含自身）
     *   - enemyChained: number 敌方横置数
     *   - chainNetValue: number 传导伤害净收益（所有直接目标的传导累加）
     */
    function evaluateElementalChainImpact(params) {
        var source = params.source;
        var players = params.players || [];
        var isEnemyFn = params.isEnemyFn;
        var minEnemyAdvantage = params.minEnemyAdvantage || 0;

        // 1. 统计横置角色按阵营分布
        var counts = countChainedBySide(source, players, isEnemyFn);

        // 2. 判断是否应中止
        var shouldAbort = shouldAbortByChainRisk(source, players, isEnemyFn, minEnemyAdvantage);

        // 3. 计算传导伤害净收益（遍历所有直接受伤目标，累加传导到其他横置角色的净收益）
        var chainNetValue = 0;
        if (!shouldAbort) {
            var directTargets = params.directTargets || [];
            for (var i = 0; i < directTargets.length; i++) {
                var target = directTargets[i];
                if (!target || !target.chained) continue;
                chainNetValue += evaluateChainDamageNetValue({
                    source: source,
                    originTarget: target,
                    players: players,
                    baseDamage: params.baseDamage,
                    damageType: params.damageType,
                    isEnemyFn: isEnemyFn,
                    hpValue: params.hpValue,
                    lowHpThreshold: params.lowHpThreshold,
                    lowHpMult: params.lowHpMult
                });
            }
        }

        return {
            shouldAbort: shouldAbort,
            allyChained: counts.ally,
            enemyChained: counts.enemy,
            chainNetValue: chainNetValue
        };
    }

    // ===== 导出 =====
    var CHAIN_DAMAGE_EVALUATOR = {
        // 常量
        HP_TO_CARD_RATE: HP_TO_CARD_RATE,
        CARD_VALUE_UNIT: CARD_VALUE_UNIT,
        HP_CRITICAL_THRESHOLD: HP_CRITICAL_THRESHOLD,
        HP_CRITICAL_MULTIPLIER: HP_CRITICAL_MULTIPLIER,
        // 接口
        countChainedBySide: countChainedBySide,
        shouldAbortByChainRisk: shouldAbortByChainRisk,
        getEffectiveElementalDamage: getEffectiveElementalDamage,
        evaluateChainDamageNetValue: evaluateChainDamageNetValue,
        evaluateElementalChainImpact: evaluateElementalChainImpact
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = CHAIN_DAMAGE_EVALUATOR;
    } else {
        window.CHAIN_DAMAGE_EVALUATOR = CHAIN_DAMAGE_EVALUATOR;
    }
})();
