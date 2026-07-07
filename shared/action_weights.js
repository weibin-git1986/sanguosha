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
     * 数值换算规则表（用户硬约束 2026-07-07）
     *
     * 统一所有卡牌 / 装备 / 技能的价值换算口径，作为 baseValue 计算的唯一准绳。
     * 计算目标：以赚卡数值为结果导向的预期净收益。
     *
     * ===== 一、基础常数 =====
     *   卡牌消耗        = 0.5 EVU（使用/打出/转换一张卡牌的固有代价）
     *   基础效果        = 0.5 EVU（一张牌自带的基础效果价值）
     *   卡牌标准价值    = 1.0 EVU（消耗 0.5 + 基础效果 0.5 = 1.0）
     *   1 HP            = 2.0 EVU（1 血 = 2 牌，与 HP_TO_CARD_RATE 一致）
     *
     * ===== 二、效果价值（纯效果，不含阵营加成）=====
     *   摸 1 张牌       = +1.0 EVU
     *   回 1 HP         = +2.0 EVU
     *   造成 1 伤害     = +2.0 EVU（阵营加成留给运行时 target_rules 钩子）
     *   敌方弃 1 牌     = +1.0 EVU
     *   获得/窃取 1 牌  = +1.0 EVU（己方收益；敌方对应 -1.0 由 target_rules 处理）
     *   控制效果        = 按 CONTROL_SUBTYPE_VALUES（翻面 5.0 / 横置 1.0 / 跳摸 2.0 / 跳出 3.0）
     *
     * ===== 三、卡牌基本价值公式（赚卡预期）=====
     *   单一用法：基本价值 = 效果期望 - 卡牌消耗(0.5)
     *     例：无中生有 = 摸2(2.0) - 消耗(0.5) = 1.5
     *   多种用法：基本价值 = (用法1期望 + 用法2期望) / 1.5
     *     例：酒 主动期望=1.0，濒死期望=1.3 → (1.0+1.3)/1.5 = 1.53 ≈ 1.5
     *   注：技能 baseValue 不扣卡牌消耗（技能本身非卡牌）；技能转换/消耗卡牌的代价
     *       由 riskLevel 风险折扣处理，不进入 baseValue。
     *
     * ===== 四、修饰符（主要适用于装备/技能效果）=====
     *   攻击距离价值    = 0.8 EVU（基础），每 +1 距离再 +0.1
     *     例：range 2 武器 = 0.8 + 0.1 = 0.9；range 5 = 0.8 + 0.4 = 1.2
     *   防御距离价值    = 1.0 EVU（+1马 / 距离增益类）
     *   距离价值        = 1.0 EVU（-1马适用，与攻击距离叠加）
     *   +1 次出牌机会   = +1.0 EVU（如额外出一杀）
     *   多出牌机会     = +1.5 EVU（如诸葛连弩/咆哮/武圣等无限或多次出杀）
     *   条件触发        = -0.2 EVU/个（如濒死、异性、拼点赢、用牌≥体力、距离1 等限制性条件）
     *     注：常见触发（受伤/回合结束/使用锦囊）不算限制性条件，不扣 0.2
     *   无视能力        = +1.0 EVU（如贯石斧/青钢剑/天义 等无视闪/防具/距离）
     *   暴露手牌信息    = +0.2 EVU（己方获得对方手牌信息）/ -0.2 EVU（己方暴露给对方）
     *   防御属性        = +1.0 EVU（防具、+1马适用）
     *   限制卡牌        = +1.0 EVU（使对方不出或出了无效，如仁王盾、藤甲）
     *   负面效果        = -0.5 EVU，减半后 -0.25 EVU（如藤甲火焰伤害+1）
     *
     * ===== 五、概率处理 =====
     *   判定/猜花色等固有概率：baseValue = P(成功) × 效果总值
     *     例：反间 P(猜错)=0.75 → 0.75 × 2.0 = 1.5
     *         雷击 P(黑桃)=0.25 → 0.25 × 4.0 = 1.0
     *         刚烈 P(非红桃)=0.75 → 0.75 × 2.0 = 1.5
     *   外部概率（目标是否出闪等）：不进入 baseValue，由卡牌系统 effectValue 自身处理
     *
     * ===== 六、阵营加成处理 =====
     *   baseValue 一律为纯效果值，不含阵营加成（ENEMY_DEBUFF_BONUS 1.2 / ALLY_BUFF_BONUS 0.9）。
     *   阵营加成留给运行时 target_rules 钩子处理，与 card_values.js 口径一致。
     *   旧表伤害类含 1.2 倍（如造1伤=2.4）已废弃，统一改为纯值（造1伤=2.0）。
     */
    const VALUE_COMPOSITION_RULES = {
        // 基础常数
        CARD_CONSUMPTION: 0.5,
        BASE_EFFECT: 0.5,
        CARD_STANDARD_VALUE: 1.0,
        HP_VALUE: 2.0,

        // 效果价值（纯值）
        DRAW_ONE: 1.0,
        HEAL_ONE: 2.0,
        DAMAGE_ONE: 2.0,
        DISCARD_ONE: 1.0,
        STEAL_ONE: 1.0,

        // 修饰符
        ATTACK_DISTANCE_BASE: 0.8,
        ATTACK_DISTANCE_PER_POINT: 0.1,
        DEFENSE_DISTANCE: 1.0,
        DISTANCE_VALUE: 1.0,
        EXTRA_PLAY_ONE: 1.0,
        MULTI_PLAY: 1.5,
        CONDITION_TRIGGER_PENALTY: -0.2,
        PIERCE_BONUS: 1.0,
        REVEAL_INFO_GAIN: 0.2,
        REVEAL_INFO_LOSS: -0.2,
        DEFENSE_ATTRIBUTE: 1.0,
        CARD_RESTRICTION: 1.0,
        NEGATIVE_EFFECT: -0.5,
        NEGATIVE_EFFECT_HALF: -0.25,

        // 多用法归一化除数
        MULTI_USE_DIVISOR: 1.5,

        // 判定概率参考（标准 52 张牌堆）
        JUDGE_PROBABILITIES: {
            spade: 0.25,     // 黑桃
            heart: 0.25,     // 红桃
            club: 0.25,      // 梅花
            diamond: 0.25,   // 方块
            red: 0.50,       // 红色
            black: 0.50      // 黑色
        }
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
     * 技能 baseValue 重算表（单位 EVU，2026-07-07 按 VALUE_COMPOSITION_RULES 重算）
     *
     * 计算口径：
     *   - 纯效果值，不含阵营加成（阵营加成留给运行时 target_rules 钩子）
     *   - 判定/猜花色等固有概率：baseValue = P(成功) × 效果总值
     *   - 常见触发（受伤/回合结束/使用锦囊）不扣条件触发 -0.2
     *   - 限制性条件（濒死/异性/拼点赢/距离1/需特定势力盟友等）扣 -0.2
     *   - 多用法：(用法1期望 + 用法2期望) / 1.5
     *   - HP损失 / 弃牌激活代价不扣（由 riskLevel 风险折扣处理）
     *
     * 估值依据（纯值）：
     *   摸1张=1.0 / 回1血=2.0 / 造1伤=2.0 / 弃敌1牌=1.0 / 窃取1牌=1.0
     *   翻面=5.0 / 横置=1.0 / 跳摸=2.0 / 跳出=3.0
     *   攻击距离=0.8+0.1/range / 防御距离=1.0 / +1出牌=1.0 / 多出牌=1.5
     *   无视能力=1.0 / 条件触发=-0.2 / 暴露信息=±0.2
     */
    const SKILL_BASE_VALUES = {
        // === 摸牌类（draw N = N × 1.0）===
        jizhi: 1.0,           // 用锦囊摸1张 = 1.0
        lianying: 1.0,        // 空手牌摸1张 = 1.0
        biyue: 1.0,           // 回合结束摸1张 = 1.0
        songwei: 1.0,         // 魏判定黑则摸1（触发即摸1，判定概率属触发条件不计）
        luoying: 1.0,         // 收弃牌中的梅花 = 摸1 = 1.0
        yingzi: 1.0,          // 摸牌阶段+1 = 1.0
        jianxiong: 1.0,       // 受伤后获伤害牌 = 获1 = 1.0
        huangtian: 1.0,       // 收群势力闪/闪电 = 获1 = 1.0（主公技，势力盟友属常规配置）
        jingce: 1.8,          // 用牌≥体力摸2张 = 2.0 - 0.2(限制性条件)
        xiaoji: 2.0,          // 失装备摸2张 = 2.0（失装备属常见触发）
        yiji: 2.0,            // 受伤摸2张 = 2.0（受伤属常见触发）
        rende: 2.0,           // 给牌+回1血 = 回1血 2.0（给牌为团队内转移，净值为0）
        zhiheng: 2.0,         // 弃牌换等量 = 摸2 = 2.0（弃牌代价由 riskLevel 处理）
        kurou: 2.0,           // 失1血摸2张 = 摸2 = 2.0（HP代价由 riskLevel 处理）
        niepan: 9.0,          // 3血(6.0)+3牌(3.0) = 9.0

        // === 回血类（heal N = N × 2.0）===
        qingnang: 2.0,        // 弃1回1血 = 2.0
        jieyin: 4.0,          // 双方回1血 = 2×2.0 = 4.0
        jijiu: 2.0,           // 红牌当桃 = 回1血 = 2.0（转换消耗属桃的代价）
        jiuyuan: 2.0,         // 吴桃+1 = 额外回1血 = 2.0

        // === 伤害类（damage N = N × 2.0，含固有概率）===
        fanjian: 1.3,         // 弃1+给牌，猜错造1伤：0.75×2.0=1.5，-0.2(暴露手牌) = 1.3
        ganglie: 1.5,         // 受伤判定非红桃：0.75×2.0(弃2或受1伤) = 1.5
        juece: 2.0,           // 结束对失牌者造1伤 = 2.0（失牌为常见场景）
        leiji: 1.0,           // 出闪判定黑桃2雷伤：0.25×4.0 = 1.0

        // === 弃牌类（discard/steal N = N × 1.0）===
        tuxi: 2.0,            // 取2敌人各1张 = 2.0（己方收益）
        fankui: 1.0,          // 受伤获来源1张 = 1.0
        mengjin: 0.8,         // 杀被闪后弃1牌 = 1.0 - 0.2(需目标出闪) = 0.8
        qixi: 1.0,            // 黑牌当过河拆桥 = 弃敌1 = 1.0

        // === 控制类（按 CONTROL_SUBTYPE_VALUES）===
        guose: 3.0,           // 方块当乐不思蜀 = skip_play 3.0
        lianhuan: 1.0,         // 梅花当铁索连环 = chain 1.0
        fangzhu: 3.0,         // 受伤令翻面+摸X补偿 = flip 5.0 - 补偿2.0(平均X=2) = 3.0

        // === AOE 类（动态计算，baseValue 占位）===
        luanji: 0,            // 同花色2张当万箭（customEvaluate）
        luanwu: 0,            // 限定令互杀或失1血（customEvaluate）
        fencheng: 0,          // 限定令弃X或受2火伤（customEvaluate）

        // === 攻击/防御增益 ===
        wusheng: 1.5,         // 红牌当杀 = 多出牌机会 1.5（转换=多出杀，用户规则）
        paoxiao: 1.5,         // 杀无次数限制 = 多出牌机会 1.5
        jijiang: 1.8,         // 求蜀势力杀 = 2.0(造1伤) - 0.2(需蜀盟友) = 1.8
        longdan: 2.0,         // 杀闪互转 = (1.5+1.5)/1.5 = 2.0（两用法各=多出牌1.5）
        kongcheng: 1.8,       // 空手牌免杀/决斗 = 2.0(免1伤) - 0.2(需空手) = 1.8
        qianxun: 2.0,         // 免顺手(1.0)/乐(3.0) 平均 ≈ 2.0
        weimu: 2.0,           // 免黑锦囊 = 2.0（黑色占50%，触发即免1锦囊）
        hujia: 1.8,           // 求魏势力闪 = 2.0(免1伤) - 0.2(需魏盟友) = 1.8

        // === 特殊/中性 ===
        guanxing: 2.5,        // 看顶牌排列（战略价值，无法直接量化）
        jiushi: 1.5,          // 翻面当酒 = 酒价值 1.5（翻面代价由 riskLevel）
        tianyi: 2.8,          // 拼点赢：+1目标(1.0)+无视距离(1.0)+无视防具(1.0) - 0.2(需赢) = 2.8
        mieji: 2.0,           // 弃黑锦囊令弃牌取一 = 弃1(1.0)+取1(1.0) = 2.0
        dingpin: 1.0,         // 弃牌令判定：0.5×摸X(2.0) = 1.0（翻面风险由 riskLevel）
        faen: 1.0,            // 翻面/横置时摸1张 = 1.0
        hangshang: 3.0,       // 收死者所有牌 = 平均获3张 = 3.0
        duanchang: 3.0,       // 死亡令杀者失去技能（战略价值）

        // === 判定改判类 ===
        guicai: 2.0,          // 打1牌改判定（改判战略价值，1牌代价由 riskLevel）
        guidao: 2.0,          // 替换判定牌（类似鬼才）
        tiandu: 1.0,          // 获得判定牌 = 摸1 = 1.0

        // === 其他主动技 ===
        lijian: 1.8,          // 弃1令两男决斗 = 2.0(造1伤) - 0.2(需男性) = 1.8
        tieji: 2.5,           // 杀命中判定红不可闪 = 2.0(杀伤) + 0.5(期望pierce=0.5×1.0) = 2.5
        luoyi: 2.0,           // 少摸1牌本回合杀+1伤 = 2.0(+1伤，摸牌代价由 riskLevel）
        liuli: 1.8,           // 弃1转移杀目标 = 2.0(免1伤) - 0.2(需范围内目标) = 1.8
        beige: 2.8,           // 弃牌判定：0.25×(翻面5+回血2+摸2+弃2) = 2.75 ≈ 2.8
        qianxi: 1.3,          // 杀距离1目标，非红桃减体力上限：0.75×2.0 - 0.2(距离1) = 1.3

        // === 新增（原表缺失）===
        wushuang: 2.0,        // 杀需2闪/决斗需2杀 = 增强 杀 ≈ 2.0（半穿透价值）
        qicai: 1.0,           // 锦囊无距离限制 = 无视距离 1.0
        mashu: 0.9,           // 距离-1 = 攻击距离 0.8+0.1 = 0.9
        wansha: 2.0           // 回合内限濒死者用桃 = 限制敌方回血 ≈ 2.0
    };

    // 导出（兼容 Node.js 和浏览器环境）
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            ACTION_WEIGHT_CONFIG,
            CONTROL_SUBTYPE_VALUES,
            VALUE_COMPOSITION_RULES,
            EFFECT_CATEGORY_REGISTRY,
            CARD_EFFECT_MAP,
            SKILL_BASE_VALUES
        };
    } else {
        window.ACTION_WEIGHT_CONFIG = ACTION_WEIGHT_CONFIG;
        window.CONTROL_SUBTYPE_VALUES = CONTROL_SUBTYPE_VALUES;
        window.VALUE_COMPOSITION_RULES = VALUE_COMPOSITION_RULES;
        window.EFFECT_CATEGORY_REGISTRY = EFFECT_CATEGORY_REGISTRY;
        window.CARD_EFFECT_MAP = CARD_EFFECT_MAP;
        window.SKILL_BASE_VALUES = SKILL_BASE_VALUES;
    }
})();
