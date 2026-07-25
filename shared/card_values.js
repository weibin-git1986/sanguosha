/**
 * 卡牌价值权重配置（双端共享）
 *
 * 设计依据：卡牌价值权重设计方案 v2（精简版）
 *   - 3 个核心维度：效果值（固定）+ 适用度（动态）+ 留存度（动态）
 *   - 适用度/留存度由 3 个来源调整：场上局势 + 技能适配度 + 卡牌关联度
 *   - 调整方式：加法（baseFit + Σ bonus）
 *   - 提权机制：clampMin（最大化）/ clampMax（最小化）
 *
 * 单位：EVU（1 HP = 2 Card = 2.0 EVU）
 *
 * 本文件为纯数据层，不含运行时状态依赖，可被服务端和单机端共同导入。
 * 服务端：SkillRegistry.evaluateCardWithModifiers 消费
 * 单机端：后续适配
 */
(function() {
    'use strict';

    /**
     * 钳制机制宏定义（提权用）
     *
     * 技能重写 getCardValueModifiers 时建议引用宏，不直接写数值。
     * 应用顺序：先 add 加法 → 再 clampMin 最大化 → 最后 clampMax 最小化
     */
    const CLAMP_PRESETS = Object.freeze({
        MUST_PLAY: 3.0,            // 必须出：关键击杀/必胜组合
        STRONGLY_RECOMMEND: 2.5,   // 强烈推荐：高收益联动
        ENSURE_MEDIUM: 1.5,        // 至少中等：保底价值
        AVOID: 0.3,                // 尽量不出：低收益
        BAN: 0.1                   // 禁止出：无效牌/有害牌
    });

    /**
     * 卡牌维度配置表（核心数据）
     *
     * 字段说明：
     *   - effectValue : 卡牌效果值（固定，按净收益换算 EVU）
     *   - playFit     : 基础适用度（出牌阶段使用适配，0.1-2.0）
     *   - keepFit     : 基础留存度（留作手牌适配，0.1-2.0）
     *   - prePlayDependencies : 前置组合声明（可选，声明"出我之前应先出什么牌"）
     *       {
     *         prePlay: ['jiu', ...],            // 前置牌 key 列表，AI 决定出此牌后会先在手牌中查找这些牌
     *         reason: 'sha_synergy_jiu'         // 组合原因（用于日志）
     *       }
     *       触发流程：AI 选出价值最高的牌（如杀）→ 检查 prePlayDependencies →
     *       在手牌中查找前置牌（如酒）→ 有则先出前置牌 → 再出原选中的牌
     *   - range           : 距离限制（可选，数字。如 shunshou/bingliang range:1 = 距离1内可用）
     *                       未设置 = 无距离限制。奇才技能通过 modifyCardRange 时点可跳过此限制
     *   - maxTargets      : 独立多目标上限（可选，如 tiesuo maxTargets:2 = 最多选 2 个互相独立的目标）
     *   - minTargets      : 独立多目标下限（可选，默认 1）
     *   - canRecast       : 是否支持重铸（可选，true = 弃此牌+摸1张）
     *   - recastCondition : 重铸兜底条件函数（可选，(player, selectedTargets, allPlayers) => boolean）
     *                       当正收益目标不足 maxTargets 时调用，返回 true 则执行重铸而非使用
     *
     * 估值依据（1 血 = 2 EVU）：
     *   - 杀：1 伤害 = 2 EVU，需对方无闪，期望 ≈ 1.0
     *   - 闪：抵消 1 杀 = 2 EVU 损失，被动触发，期望 ≈ 1.0
     *   - 桃：回 1 血 = 2 EVU，需受伤，期望 ≈ 1.5
     *   - 无中生有：摸 2 - 消耗 1 = 净 +1 张 = 1.5 EVU
     *   - 顺手牵羊：获得 1 张 + 对方 -1 张 = 1.2 EVU
     *   - 过河拆桥：对方 -1 张，自己不获得 = 0.8 EVU
     *   - 南蛮/万箭：AOE 对所有敌人，期望收益高 = 1.5 EVU
     *   - 装备牌：持续效果，价值高（武器 2.0-2.5，防具 2.0-2.5，坐骑 1.5）
     */
    const CARD_TABLE = {
        // ===== 基本牌 =====
        // keepDiminishing: 手牌中同 key 卡牌数量递增时 keepFit 的衰减系数（仅影响 keepFit）
        // - 第 1 张系数 1.0（原值），第 N 张系数 = 数组第 N-1 项；超出数组长度取最后一项
        // - 未配置 keepDiminishing 的卡牌不递减（如无中生有越多越好）
        // - 仅影响 self_play / self_discard / self_keep 场景，不影响 playFit / dismantle / take
        sha:      {
            effectValue: 1.0, playFit: 1.4, keepFit: 0.7, effectType: 'debuff',
            keepDiminishing: [1.0, 0.7, 0.4, 0.2],   // 杀递减较缓（多杀仍可用，丈八蛇矛/南蛮可消耗）
            // 前置组合：出杀前先查找手牌中是否有酒，有则先出酒（酒+杀=2伤害）
            prePlayDependencies: {
                prePlay: ['jiu'],
                reason: 'sha_synergy_jiu'
            }
        },
        huosha:   {
            effectValue: 1.05, playFit: 1.4, keepFit: 0.7, effectType: 'debuff',
            keepDiminishing: [1.0, 0.7, 0.4, 0.2],   // 火杀递减（同杀）
            prePlayDependencies: {
                prePlay: ['jiu'],
                reason: 'huosha_synergy_jiu'
            }
        },
        leisha:   {
            effectValue: 1.05, playFit: 1.4, keepFit: 0.7, effectType: 'debuff',
            keepDiminishing: [1.0, 0.7, 0.4, 0.2],   // 雷杀递减（同杀）
            prePlayDependencies: {
                prePlay: ['jiu'],
                reason: 'leisha_synergy_jiu'
            }
        },
        shan:     {
            effectValue: 1.1, playFit: 0.8, keepFit: 1.5,
            keepDiminishing: [1, 0.8, 0.2, 0.1]    // 闪递减剧烈：第1张高价值防御，第3张后基本无保存价值
        },
        tao:      {
            effectValue: 2, playFit: 1.3, keepFit: 1.8,
            keepDiminishing: [1, 0.6, 0.3, 0.2],   // 桃递减：第1张急救关键，多张时逐渐冗余
            playDiminishing: [1, 1.3, 2],           // 桃递增：多张时使用意愿递增(防弃牌溢出)
            requiresHpLtMax: true,                  // 官方规则：出牌阶段桃仅在 HP < maxHp 时可使用
            effectType: 'buff'                      // 桃是回血增益效果
        },
        jiu:      {
            effectValue: 1.1, playFit: 1.1, keepFit: 1.1,
            keepDiminishing: [1.0, 0.5, 0.2, 0.1],   // 酒递减：第2张后组合机会降低
            effectType: 'buff',                        // 酒是自身增益效果
            // 修复（2026-07-09）：酒仅作为【杀】的前置牌使用（prePlay 机制），
            //   不应被智能决策引擎作为独立卡牌选中（酒的唯一作用是 buff 下一张杀）。
            //   AI 出牌阶段选杀时会通过 prePlayDependencies 自动先出酒。
            //   标记 onlyAsPrePlay 后 _collectCardCandidates 跳过此卡，
            //   避免智能引擎选中酒但后续不使用杀导致酒 buff 浪费。
            onlyAsPrePlay: true
        },

        // ===== 即时锦囊 - 摸牌类 =====
        // effectType: buff=对目标有益，debuff=对目标有害；用于 wuxie 决策的阵营判断
        wuzhong:  { effectValue: 1.5, playFit: 1.5, keepFit: 1.0, effectType: 'buff' },   // 无中生有：摸2净+1

        // ===== 即时锦囊 - 获取/弃置类 =====
        shunshou: { effectValue: 1.3, playFit: 1.5, keepFit: 1.0, effectType: 'debuff', range: 1 }, // 顺手牵羊：获得对方牌（距离1）
        guohe:    { effectValue: 1.2, playFit: 1.5, keepFit: 1.0, effectType: 'debuff' }, // 过河拆桥：拆对方牌

        // ===== 即时锦囊 - 伤害类 =====
        // 修复（2026-07-13）：根据用户硬约束移除硬性前置标志，改为软性适用度调整
        //   - 决斗移除 requiresSourceSha：规则上允许没杀时出决斗（博弈问题，非规则问题）
        //   - 火攻移除 requiresSourceSuitMatch：花色覆盖条件改为通过 CARD_CONDITIONAL_FIT_RULES 软性降低适用度
        // 修复（2026-07-14，Bug 9）：恢复 requiresTargetHandCards 硬性标志
        //   用户硬约束：官方规则"火攻目标必须展示一张手牌"，无手牌玩家不可被选为火攻目标
        //   客户端 targetFilter:'anyWithHandCards' 已强制此规则，服务端需对齐
        juedou:   { effectValue: 1.0, playFit: 1.3, keepFit: 1, effectType: 'debuff' }, // 决斗：博弈型卡牌，权重由净收益计算
        huogong:  {
            effectValue: 1.0, playFit: 1.2, keepFit: 1.2, effectType: 'debuff',
            requiresTargetHandCards: true   // 官方规则：火攻目标必须有手牌（目标需展示一张手牌）
        },
        jiedao:   { effectValue: 1.1, playFit: 1.5, keepFit: 0.7, effectType: 'debuff' }, // 借刀杀人

        // ===== 即时锦囊 - AOE 类 =====
        // isAoe: true 标记为群体效果卡牌，权重计算需遍历所有玩家累加 source 视角净收益
        nanman:   {
            effectValue: 1.4, playFit: 1.2, keepFit: 0.9, effectType: 'debuff', isAoe: true,
            keepDiminishing: [1.0, 0.6, 0.3, 0.15]    // 南蛮递减：第2张后场面上杀已消耗
        }, // 南蛮入侵
        wanjian:  {
            effectValue: 1.4, playFit: 1.2, keepFit: 0.9, effectType: 'debuff', isAoe: true,
            keepDiminishing: [1.0, 0.6, 0.3, 0.15]    // 万箭递减（同南蛮）
        }, // 万箭齐发

        // ===== 即时锦囊 - 群体增益类 =====
        wugu:     { effectValue: 1.1, playFit: 1.0, keepFit: 0.8, effectType: 'buff', isAoe: true },   // 五谷丰登：双方都摸
        // 修复（2026-07-25 Bug 6）：稍微提高桃园结义初始留存度
        //   原值 keepFit=0.8 偏低，AI 倾向于不留桃园结义在手 → 关键时刻无牌可用
        //   调整为 keepFit=1.2，与无中生有(1.0)持平略高，体现群体回血的战略保留价值
        //   配合 context_rules.js 新增 taoyuan_no_ally_boost 规则（无队友时大幅提权）
        taoyuan:  { effectValue: 1, playFit: 1.0, keepFit: 1.2, effectType: 'buff', isAoe: true },   // 桃园结义：双方都回血

        // ===== 即时锦囊 - 控制/特殊类 =====
        // filterSide: 阵营过滤覆盖字段（优先于 effectType 推断）
        //   - 未设置时：_filterCardTargets 根据 effectType 推断（debuff→enemy, buff→ally, 无→self）
        //   - 'any'：跳过阵营过滤（铁索连环可横置敌人也可解除队友横置，目标由价值评估决定）
        // Part B 改造（2026-07-23）：铁索连环独立多目标 + 重铸兜底表驱动
        //   maxTargets/minTargets: 独立多目标（2 目标互相独立，与杀类多目标同构）
        //   canRecast: 支持重铸（弃此牌+摸1张）
        //   recastCondition: 单目标重铸条件函数（使用前后场上横置玩家数均 ≤ 1 → 无法形成传导链 → 重铸）
        tiesuo:   {
            effectValue: 1, playFit: 1.1, keepFit: 0.8, effectType: 'debuff', filterSide: 'any',
            maxTargets: 2, minTargets: 1, canRecast: true,
            recastCondition: (player, selectedTargets, allPlayers) => {
                // 用户需求：单目标 + 使用前后场上横置玩家数均 ≤ 1 → 重铸
                // (a) 唯一竖置敌人 + 场上横置数==0 → 使用后==1 → 重铸
                // (b) 唯一横置队友 + 场上横置数==1 → 使用后==0 → 重铸
                if (!selectedTargets || selectedTargets.length !== 1) return false;
                const alive = allPlayers.filter(p => !p.isDead);
                const chainedBefore = alive.filter(p => p.chained).length;
                const target = selectedTargets[0];
                // 铁索连环 toggle 目标横置状态：竖置→横置(+1) / 横置→竖置(-1)
                const chainedAfter = chainedBefore + (target.chained ? -1 : 1);
                return chainedBefore <= 1 && chainedAfter <= 1;
            }
        },
        wuxie:    {
            effectValue: 1.4, playFit: 0.8, keepFit: 1.6, effectType: 'buff',
            keepDiminishing: [1.0, 0.7, 0.4, 0.2]    // 无懈递减：第2张留存价值降低（机会有限）
        },   // 无懈可击：防御关键牌

        // ===== 延时锦囊 =====
        // isDelayTrick: 标记为延时类锦囊，在判定区时价值反转（正→负）
        // 用于 _evaluateCardForAction 的 dismantle/take 场景阵营感知
        // effectType: 延时锦囊对目标都是 debuff（跳阶段/伤害）
        lebusishu:{
            effectValue: 1.5, playFit: 1.5, keepFit: 1.2, isDelayTrick: true, effectType: 'debuff',
            keepDiminishing: [1.0, 0.6, 0.3, 0.15]    // 乐不思蜀递减：第2张后同目标不可叠加
        }, // 乐不思蜀：跳过出牌
        bingliang:{
            effectValue: 1.3, playFit: 1.3, keepFit: 0.9, isDelayTrick: true, effectType: 'debuff', range: 1,
            keepDiminishing: [1.0, 0.6, 0.3, 0.15]    // 兵粮寸断递减（同乐不思蜀）
        }, // 兵粮寸断：跳过摸牌（距离1）
        shandian: { effectValue: 0.5, playFit: 0.5, keepFit: 0.5, isDelayTrick: true, effectType: 'debuff' }, // 闪电：随机性强，不留手牌

        // ===== 武器装备 =====
        // effectType: 'buff' — 装备牌都是对自身增益（攻击/防御/距离）
        zhuge:    { effectValue: 2.5, playFit: 2.0, keepFit: 0.6, effectType: 'buff' },   // 诸葛连弩：攻击距离1.0+多出牌1.5=2.5
        qinglong: { effectValue: 1.8, playFit: 2.0, keepFit: 0.5, effectType: 'buff' },   // 青龙偃月刀：1.0+1.0(+1出牌)-0.2=1.8
        zhangba:  { effectValue: 1.5, playFit: 2.0, keepFit: 0.5, effectType: 'buff' },   // 丈八蛇矛：1.0+1.0(出杀)-0.5(两换一)=1.5
        guanshi:  { effectValue: 1.8, playFit: 2.0, keepFit: 0.6, effectType: 'buff' },   // 贯石斧：1.0+1.0(无视)-0.2=1.8
        qinggang: { effectValue: 1.9, playFit: 2.0, keepFit: 0.5, effectType: 'buff' },   // 青钢剑：0.9+1.0(无视防具)=1.9
        cixiong:  { effectValue: 1.7, playFit: 2.0, keepFit: 0.5, effectType: 'buff' },   // 雌雄双股剑：0.9+1.0(抽弃)-0.2=1.7
        gudingdao:{ effectValue: 1.7, playFit: 2.0, keepFit: 0.5, effectType: 'buff' },   // 古锭刀：0.9+1.0(条件增伤)-0.2=1.7
        qilin:    { effectValue: 1.7, playFit: 2.0, keepFit: 0.5, effectType: 'buff' },   // 麒麟弓：1.2+0.5(装备破坏)=1.7
        zhuque:   { effectValue: 1.6, playFit: 2.0, keepFit: 0.5, effectType: 'buff' },   // 朱雀羽扇：1.1+0.5(转化)=1.6

        // ===== 防具装备 =====
        bagua:    { effectValue: 1.75, playFit: 2.0, keepFit: 0.7, effectType: 'buff' },   // 八卦阵：1.0(防御)+0.75(期望1.5×0.5)=1.75
        renwang:  { effectValue: 2.0, playFit: 2.0, keepFit: 0.7, effectType: 'buff' },   // 仁王盾：1.0+1.0(限制卡牌)=2.0
        tengjia:  { effectValue: 1.75, playFit: 2.0, keepFit: 0.7, effectType: 'buff' },   // 藤甲：1.0+1.0(限制卡牌)-0.25(负面减半)=1.75
        baiyin:   { effectValue: 1.9, playFit: 2.0, keepFit: 0.5, effectType: 'buff' },   // 白银狮子：1.0+2.0(回血)-0.5(消耗)-0.4(非主动)-0.2(减伤条件)=1.9

        // ===== 坐骑装备 =====
        horsePlus:  { effectValue: 2.0, playFit: 2.0, keepFit: 0.5, keepDiminishing: [1, 0.5], effectType: 'buff' }, // +1马：1.0(防御)+1.0(距离相关)=2.0
        horseMinus: { effectValue: 1.9, playFit: 2.0, keepFit: 0.5, keepDiminishing: [1, 0.5], effectType: 'buff' }, // -1马：0.9(攻击距离)+1.0(距离价值)=1.9

        // ===== 默认值（未在表中登记的卡牌）=====
        _default: { effectValue: 1.0, playFit: 1.0, keepFit: 1.0 }
    };

    // ===== 递减机制排序配置 =====
    // 用于 _getCardOrderInHand：手牌中同 key 卡牌的排序方式，决定"第 N 张"的认定顺序
    // - order:
    //   'none'        默认，无排序（按手牌原顺序）
    //   'byRank'      按点数升序（A=1, ..., K=13）
    //   'bySuit'      按花色优先级（spade > heart > club > diamond）
    //   'bySuitAndRank' 花色优先，同花色按点数
    //   function(a, b) 自定义比较函数（返回负/0/正）
    // - suitPriority: 花色优先级映射（仅 bySuit / bySuitAndRank 生效）
    //   官方桥牌顺序：黑桃 > 红桃 > 梅花 > 方块
    // - rankAscending: true=点数升序，false=降序（仅 byRank / bySuitAndRank 生效）
    //   升序意味着点数小的先被认定为"第 N 张"，先递减 → 优先消耗小点数牌
    const KEEP_DIMINISHING_SORT = {
        order: 'none',
        suitPriority: { spade: 0, heart: 1, club: 2, diamond: 3 },
        rankAscending: true
    };

    // 导出（兼容 Node.js 和浏览器环境）
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            CLAMP_PRESETS,
            CARD_TABLE,
            KEEP_DIMINISHING_SORT
        };
    } else {
        window.CLAMP_PRESETS = CLAMP_PRESETS;
        window.CARD_TABLE = CARD_TABLE;
        window.KEEP_DIMINISHING_SORT = KEEP_DIMINISHING_SORT;
    }
})();
