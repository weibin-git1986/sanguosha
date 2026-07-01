/**
 * AI 动作权重配置（双端共享）
 *
 * 设计依据：.trae/documents/AI智能决策框架设计方案.md v4
 *
 * 权重单位：EVU（Effect Value Unit）
 *   - 1 Card = 1.0 EVU
 *   - 1 HP   = 2.0 EVU（用户硬约束：1 血约等于 2 牌）
 *
 * 本文件为纯数据层，不含任何运行时状态依赖，可被服务端和单机端共同导入。
 * 服务端：ActionWeightCalculator 消费
 * 单机端：后续 AIDecisionEnhancer 适配（本次不实施）
 */
(function() {
    'use strict';

    /**
     * 动作权重核心配置
     * 所有数值以 EVU 为单位，便于横向比较卡牌与技能
     */
    const ACTION_WEIGHT_CONFIG = {
        // ===== 效果估值汇率（用户硬约束：1 血 = 2 牌）=====
        HP_TO_CARD_RATE: 2.0,         // 1 HP = 2.0 EVU
        CARD_VALUE_UNIT: 1.0,         // 1 Card = 1.0 EVU

        // ===== 危险血量加成 =====
        HP_CRITICAL_THRESHOLD: 2,     // hp <= 2 视为危险
        HP_CRITICAL_MULTIPLIER: 1.5,  // 对低血目标的 HP 影响权重 ×1.5

        // ===== 阵营加成 =====
        SELF_EFFECT_BONUS: 1.0,       // 对自己效果：无加成无折扣
        ENEMY_DEBUFF_BONUS: 1.2,      // 对敌人减益：更激进
        ALLY_BUFF_BONUS: 0.9,         // 对队友增益：略保守（避免过度辅助）

        // ===== 风险折扣（riskLevel 1=低 4=高）=====
        RISK_DISCOUNTS: {
            1: 1.0,
            2: 0.85,
            3: 0.7,
            4: 0.5
        },

        // ===== 优先级倍率（priority 1=最高 3=最低）=====
        PRIORITY_FACTORS: {
            1: 1.3,
            2: 1.1,
            3: 1.0
        },

        // ===== 风险阈值分层（不同 riskLevel 用不同阈值，单位 EVU）=====
        // 设计原则（用户硬约束）：只要有正收益就应触发，技能本身设计一般收益>损失。
        // 阈值仅用于过滤"净收益接近0或为负"的高风险技能，不应阻止正常使用。
        RISK_THRESHOLDS: {
            1: 0,       // 低风险：无阈值，总是考虑
            2: 0.5,     // 中风险：需 0.5 EVU（基本只要正收益即可）
            3: 1.0,     // 高风险：需 1.0 EVU（确保有正收益）
            4: 1.5      // 极高风险：需 1.5 EVU（稍高，但不阻止正常使用）
        }
    };

    /**
     * 控制效果子类型价值表（用户硬约束）
     *
     * 换算原则：失去的阶段价值 = 该阶段可获得的牌/伤害价值
     *   - 翻面到背面 = 失去摸牌(2张=2.0) + 出牌阶段(3.0) = 5.0 EVU
     *   - 翻到正面   = 获得摸牌(2.0) + 出牌(3.0) = 5.0 EVU
     *   - 横置/竖置  = 传导/解除传导伤害（不确定性）= 1.0 EVU
     *   - 跳过判定   = 0.0 EVU（一般无损失，可能有益）
     *   - 跳过弃牌   = 动态（需弃牌数 × 1.0 EVU，不需弃牌则 0）
     *   - 跳过摸牌（兵粮寸断）= 2.0 EVU
     *   - 跳过出牌（乐不思蜀）= 3.0 EVU
     *
     * 以后新增控制效果按此方式换算。
     */
    const CONTROL_SUBTYPE_VALUES = {
        flip_down:      5.0,    // 翻到背面：失去摸牌+出牌
        flip_up:        5.0,    // 翻到正面：获得摸牌+出牌
        chain:          1.0,    // 横置：传导伤害不确定性
        unchain:        1.0,    // 解除横置：解除传导
        skip_judge:     0.0,    // 跳过判定：一般无损失
        skip_discard:   null,   // 跳过弃牌：动态=需弃牌数×1.0
        skip_draw:      2.0,    // 跳过摸牌（兵粮寸断）
        skip_play:      3.0     // 跳过出牌（乐不思蜀）
    };

    /**
     * 效果分类注册表（可扩展）
     *
     * side 字段三值语义：
     *   - 'self'  : 仅自己
     *   - 'ally'  : 自己+队友
     *   - 'enemy' : 仅敌人
     *   - 'any'   : 任意（不筛选）
     *
     * 新增 effectCategory 在此注册即可，无需修改计算器代码。
     */
    const EFFECT_CATEGORY_REGISTRY = {
        // === 增益类 ===
        buff_hp:        { side: 'ally',  effectType: 'heal',   sideEffect: 'self' },
        buff_card:      { side: 'ally',  effectType: 'draw',   sideEffect: 'self' },
        buff_attack:    { side: 'self',  effectType: 'fixed',  fixedValue: 2.0 },
        buff_defense:   { side: 'self',  effectType: 'fixed',  fixedValue: 3.0 },
        buff_range:     { side: 'self',  effectType: 'fixed',  fixedValue: 1.5 },
        buff_special:   { side: 'self',  effectType: 'fixed',  fixedValue: 2.5 },

        // === 减益类 ===
        debuff_hp:      { side: 'enemy', effectType: 'damage' },
        debuff_card:    { side: 'enemy', effectType: 'discard' },
        debuff_action:  { side: 'enemy', effectType: 'fixed',  fixedValue: 1.5 },
        debuff_control: { side: 'enemy', effectType: 'control' },
        debuff_special: { side: 'enemy', effectType: 'fixed',  fixedValue: 3.0 },

        // === 伤害类 ===
        damage_direct:    { side: 'enemy', effectType: 'damage' },
        damage_elemental: { side: 'enemy', effectType: 'damage' },
        damage_aoe:       { side: 'enemy', effectType: 'damage', isAoe: true },

        // === 控制/中性类 ===
        control_target:   { side: 'any', effectType: 'control' },
        neutral_utility:  { side: 'any', effectType: 'fixed', fixedValue: 1.5 }
    };

    /**
     * 卡牌效果映射表
     *
     * 统一替换 AIBrain.getCardValue 和 executeAntiWasteStrategy.baseValue 两份重复价值表。
     * 字段说明：
     *   - baseValue   : 卡牌固有价值（EVU）
     *   - effectType  : 效果类型（heal/damage/draw/discard/control/fixed）
     *   - amount      : 效果数量
     *   - target      : 目标类型（self/enemy/all_enemies/all_allies/all/any）
     *   - isAoe       : 是否 AOE
     *   - controlSubtype : 控制子类型（控制类专用）
     *   - dynamicSubtype : 子类型动态判断（如铁索连环）
     *   - isFire      : 是否火焰伤害
     */
    const CARD_EFFECT_MAP = {
        // 基础牌
        sha:      { baseValue: 2.4, effectType: 'damage',  amount: 1, target: 'enemy' },
        shan:     { baseValue: 1.0, effectType: 'fixed',   fixedValue: 1.0, target: 'self' },
        tao:      { baseValue: 2.0, effectType: 'heal',    amount: 1, target: 'self' },
        jiu:      { baseValue: 1.5, effectType: 'fixed',   fixedValue: 1.5, target: 'self' },

        // 即时锦囊 - 摸牌类
        wuzhong:  { baseValue: 2.0, effectType: 'draw',    amount: 2, target: 'self' },

        // 即时锦囊 - AOE 伤害类
        nanman:   { baseValue: 0,   effectType: 'damage',  amount: 1, target: 'all_enemies', isAoe: true },
        wanjian:  { baseValue: 0,   effectType: 'damage',  amount: 1, target: 'all_enemies', isAoe: true },

        // 即时锦囊 - 单体伤害类
        juedou:   { baseValue: 2.4, effectType: 'damage',  amount: 1, target: 'enemy' },
        huogong:  { baseValue: 2.4, effectType: 'damage',  amount: 1, target: 'enemy', isFire: true },

        // 即时锦囊 - 弃牌/获取类
        guohe:    { baseValue: 1.2, effectType: 'discard', amount: 1, target: 'enemy' },
        shunshou: { baseValue: 1.2, effectType: 'draw',    amount: 1, target: 'self', fromEnemy: true },

        // 延时锦囊 - 控制类
        lebusishu:{ baseValue: 3.0, effectType: 'control', target: 'enemy', controlSubtype: 'skip_play' },
        bingliang:{ baseValue: 2.0, effectType: 'control', target: 'enemy', controlSubtype: 'skip_draw' },
        tiesuo:   { baseValue: 1.0, effectType: 'control', target: 'any',   dynamicSubtype: true },

        // 即时锦囊 - 借刀
        jiedao:   { baseValue: 2.0, effectType: 'damage',  amount: 1, target: 'enemy' },

        // 即时锦囊 - 群体增益
        wugu:     { baseValue: 1.5, effectType: 'draw',    amount: 1, target: 'all', isAoe: true },
        taoyuan:  { baseValue: 1.5, effectType: 'heal',    amount: 1, target: 'all_allies', isAoe: true },

        // 装备牌
        equip:    { baseValue: 1.5, effectType: 'fixed',   fixedValue: 1.5, target: 'self' }
    };

    /**
     * 技能 baseValue 重新填值表（单位 EVU）
     *
     * 替换 shared/skills.js 中原有的死代码 baseValue（35~90 旧尺度）。
     * 新尺度：0~10 EVU，与 effectValue 同量级，使 situationalBonus 真正起作用。
     *
     * 估值依据：
     *   - 摸1张牌 = 1.0 EVU
     *   - 摸2张牌 = 2.0 EVU
     *   - 回1血   = 2.0 EVU（1 HP = 2 Card）
     *   - 造1伤   = 2.4 EVU（1 HP × ENEMY_BONUS 1.2）
     *   - 弃1牌   = 1.2 EVU（1 Card × ENEMY_BONUS 1.2）
     *   - 控制     = 3.0~5.0 EVU（按 controlSubtype）
     */
    const SKILL_BASE_VALUES = {
        // === 摸牌类 ===
        jizhi: 1.0,           // 用锦囊摸1张
        lianying: 1.0,        // 空手牌摸1张
        biyue: 1.0,           // 回合结束摸1张
        songwei: 1.0,         // 魏判定黑则摸1
        luoying: 1.0,         // 收弃牌中的梅花
        yingzi: 1.0,          // 摸牌+1
        jianxiong: 1.0,       // 受伤后获伤害牌（≈1张）
        huangtian: 1.0,       // 收群势力闪/闪电
        jingce: 2.0,          // 用牌≥体力摸2张
        xiaoji: 2.0,          // 失装备摸2张
        yiji: 2.0,            // 受伤摸2张可分配
        rende: 2.0,           // 给2张牌的基础价值
        zhiheng: 2.0,         // 弃牌换等量牌（基础2张）
        kurou: 2.0,           // 失1血摸2张（血已算入 effect）
        niepan: 9.0,          // 3血(6.0)+3牌(3.0)

        // === 回血类 ===
        qingnang: 2.0,        // 弃1牌回1血
        jieyin: 4.0,          // 双方回1血
        jijiu: 2.0,           // 红牌当桃
        jiuyuan: 2.0,         // 吴势力桃+1

        // === 伤害类 ===
        fanjian: 2.4,         // 弃1牌令选花色受1伤
        ganglie: 2.4,         // 受伤判定令来源弃2或受1伤
        juece: 2.4,           // 结束对失牌者造1伤
        leiji: 4.8,           // 出闪令判定黑桃2雷伤

        // === 弃牌类 ===
        tuxi: 2.4,            // 弃摸牌取敌人2张（2×1.2）
        fankui: 1.2,          // 受伤获来源1张
        mengjin: 1.2,         // 杀被闪后弃1牌
        qixi: 1.2,            // 黑牌当过河拆桥

        // === 控制类 ===
        guose: 3.6,           // 方块当乐不思蜀（skip_play=3.0 × 1.2）
        lianhuan: 3.6,        // 梅花当铁索连环（chain=1.0，但可多次使用，估值略高）
        fangzhu: 3.6,         // 受伤令翻面（flip=5.0，但有摸牌补偿，净收益降低）

        // === AOE 类（动态计算，baseValue 仅作下限/占位）===
        luanji: 0,            // 同花色2张当万箭（customEvaluate）
        luanwu: 0,            // 限定令互杀或失1血（customEvaluate）
        fencheng: 0,          // 限定令弃X或受2火伤（customEvaluate）

        // === 攻击/防御增益 ===
        wusheng: 2.0,         // 红牌当杀
        paoxiao: 2.0,         // 杀无次数限制
        jijiang: 2.0,         // 求蜀势力杀
        longdan: 3.0,         // 杀闪互转
        kongcheng: 3.0,       // 空手牌免杀/决斗
        qianxun: 3.0,         // 免顺手/乐不思蜀
        weimu: 3.0,           // 免黑锦囊
        hujia: 3.0,           // 求魏势力闪

        // === 特殊/中性 ===
        guanxing: 2.5,        // 看顶牌排列
        jiushi: 2.5,          // 翻面当酒
        tianyi: 2.5,          // 拼点赢获本回合杀增益
        mieji: 2.0,           // 弃黑锦囊令弃牌取一
        dingpin: 2.0,         // 弃牌令判定摸/翻面
        faen: 1.5,            // 翻面/横置时摸1张
        hangshang: 1.5,       // 收死者所有牌
        duanchang: 3.0,       // 死亡令杀者失去技能

        // === 判定改判类 ===
        guicai: 2.0,          // 打1张牌改判定（改判战略价值 - 1牌代价）
        guidao: 2.0,          // 替换判定牌（类似鬼才）
        tiandu: 1.0,          // 获得判定牌（被动摸1张）

        // === 其他主动技补充 ===
        lijian: 2.4,          // 弃1牌令两男性决斗（≈造1伤）
        tieji: 2.0,           // 杀命中判定红不可闪（提升命中率）
        luoyi: 2.0,           // 弃装备/手牌本回合杀伤害+1（1牌换+1伤）
        liuli: 2.0,           // 弃1牌转移杀目标（转移伤害）
        beige: 2.0,           // 弃牌触发效果（被动响应）
        qianxi: 2.4           // 弃基本牌令杀不可闪（≈造1伤）
    };

    // 导出（兼容 Node.js 和浏览器环境）
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            ACTION_WEIGHT_CONFIG,
            CONTROL_SUBTYPE_VALUES,
            EFFECT_CATEGORY_REGISTRY,
            CARD_EFFECT_MAP,
            SKILL_BASE_VALUES
        };
    } else {
        window.ACTION_WEIGHT_CONFIG = ACTION_WEIGHT_CONFIG;
        window.CONTROL_SUBTYPE_VALUES = CONTROL_SUBTYPE_VALUES;
        window.EFFECT_CATEGORY_REGISTRY = EFFECT_CATEGORY_REGISTRY;
        window.CARD_EFFECT_MAP = CARD_EFFECT_MAP;
        window.SKILL_BASE_VALUES = SKILL_BASE_VALUES;
    }
})();
