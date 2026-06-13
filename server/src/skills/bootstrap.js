/**
 * 技能注册启动器
 *
 * 启动 GameEngine 时调用，把所有"已迁移到技能类体系"的技能元数据注册到 SkillRegistry。
 *
 * 当前状态：所有技能仍走旧 SkillExecutor，此 bootstrap 暂为空函数。
 * 技能迁移时把对应元数据 + class 加入此文件。
 *
 * 使用示例：
 * ```javascript
 * import { LuoyiSkill } from './skills/LuoyiSkill.js';
 *
 * export const SKILL_REGISTRY_BOOTSTRAP = (registry) => {
 *     registry.registerSkillClass(LUOYI_META, LuoyiSkill);
 *     // ... 其他技能
 * };
 * ```
 */

import { LUOYI_META, LuoyiSkill } from './skills/LuoyiSkill.js';
import { YINGZI_META, YingziSkill } from './skills/YingziSkill.js';
import { TUXI_META, TuxiSkill } from './skills/TuxiSkill.js';
import { MASHU_META, MashuSkill } from './skills/MashuSkill.js';
import { TIEJI_META, TiejiSkill } from './skills/TiejiSkill.js';
import { JINGCE_META, JingceSkill } from './skills/JingceSkill.js';
import { KUROU_META, KurouSkill } from './skills/KurouSkill.js';
import { QIXI_META, QixiSkill } from './skills/QixiSkill.js';
import { QINGNANG_META, QingnangSkill } from './skills/QingnangSkill.js';
import { RENDE_META, RendeSkill } from './skills/RendeSkill.js';
import { ZHIHENG_META, ZhihengSkill } from './skills/ZhihengSkill.js';
import { GUOSE_META, GuoseSkill } from './skills/GuoseSkill.js';
import { FANJIAN_META, FanjianSkill } from './skills/FanjianSkill.js';
import { LIJIAN_META, LijianSkill } from './skills/LijianSkill.js';
import { JIANXIONG_META, JianxiongSkill } from './skills/JianxiongSkill.js';
import { BIYUE_META, BiyueSkill } from './skills/BiyueSkill.js';
import { GUANXING_META, GuanxingSkill } from './skills/GuanxingSkill.js';
import { WUSHENG_META, WushengSkill } from './skills/WushengSkill.js';
import { LONGDAN_META, LongdanSkill } from './skills/LongdanSkill.js';
import { GUICAI_META, GuicaiSkill } from './skills/GuicaiSkill.js';
import { TIANDU_META, TianduSkill } from './skills/TianduSkill.js';
import { GUIDAO_META, GuidaoSkill } from './skills/GuidaoSkill.js';
import { LIANHUAN_META, LianhuanSkill } from './skills/LianhuanSkill.js';
import { JIJIU_META, JijiuSkill } from './skills/JijiuSkill.js';
import { JIUSHI_META, JiushiSkill } from './skills/JiushiSkill.js';
import { NIEPAN_META, NiepanSkill } from './skills/NiepanSkill.js';
import { JIZHI_META, JizhiSkill } from './skills/JizhiSkill.js';
import { LIANYING_META, LianyingSkill } from './skills/LianyingSkill.js';
import { XIAOJI_META, XiaojiSkill } from './skills/XiaojiSkill.js';
import { LUOYING_META, LuoyingSkill } from './skills/LuoyingSkill.js';
import { TIANYI_META, TianyiSkill } from './skills/TianyiSkill.js';
import { QIANXI_META, QianxiSkill } from './skills/QianxiSkill.js';
import { MENGJIN_META, MengjinSkill } from './skills/MengjinSkill.js';
import { DINGPIN_META, DingpinSkill } from './skills/DingpinSkill.js';
import { WUSHUANG_META, WushuangSkill } from './skills/WushuangSkill.js';
import { KONGCHENG_META, KongchengSkill } from './skills/KongchengSkill.js';
import { PAOXIAO_META, PaoxiaoSkill } from './skills/PaoxiaoSkill.js';
import { WEIMU_META, WeimuSkill } from './skills/WeimuSkill.js';
import { WANSHA_META, WanshaSkill } from './skills/WanshaSkill.js';
import { HUANGTIAN_META, HuangtianSkill } from './skills/HuangtianSkill.js';
import { JIJIANG_META, JijiangSkill } from './skills/JijiangSkill.js';
import { LUANJI_META, LuanjiSkill } from './skills/LuanjiSkill.js';
import { LUANWU_META, LuanwuSkill } from './skills/LuanwuSkill.js';
import { MIEJI_META, MiejiSkill } from './skills/MiejiSkill.js';
import { SONGWEI_META, SongweiSkill } from './skills/SongweiSkill.js';
import { JIEYIN_META, JieyinSkill } from './skills/JieyinSkill.js';
import { JUECE_META, JueceSkill } from './skills/JueceSkill.js';
import { BEIGE_META, BeigeSkill } from './skills/BeigeSkill.js';
import { FANKUI_META, FankuiSkill } from './skills/FankuiSkill.js';
import { GANGLIE_META, GanglieSkill } from './skills/GanglieSkill.js';
import { LEIJI_META, LeijiSkill } from './skills/LeijiSkill.js';
import { YIJI_META, YijiSkill } from './skills/YijiSkill.js';
import { DUANCHANG_META, DuanchangSkill } from './skills/DuanchangSkill.js';
import { HANGSHANG_META, HangshangSkill } from './skills/HangshangSkill.js';
import { FANGZHU_META, FangzhuSkill } from './skills/FangzhuSkill.js';
import { FAEN_META, FaenSkill } from './skills/FaenSkill.js';
import { FENCHENG_META, FenchengSkill } from './skills/FenchengSkill.js';
import { JIUYUAN_META, JiuyuanSkill } from './skills/JiuyuanSkill.js';
import { QICAI_META, QicaiSkill } from './skills/QicaiSkill.js';
import { QIANXUN_META, QianxunSkill } from './skills/QianxunSkill.js';
import { HUJIA_META, HujiaSkill } from './skills/HujiaSkill.js';
import { LIULI_META, LiuliSkill } from './skills/LiuliSkill.js';
// 装备技能类统一放 equipment/ 子目录（与武将技能 skills/ 平级，避免混淆）
import { ZHUGE_META, ZhugeSkill } from './equipment/ZhugeSkill.js';
import { BAIYIN_META, BaiyinSkill } from './equipment/BaiyinSkill.js';
import { HORSE_PLUS_META, HORSE_MINUS_META, HorsePlusSkill, HorseMinusSkill } from './equipment/HorseSkill.js';
import { TENGJIA_META, TengjiaSkill } from './equipment/TengjiaSkill.js';
import { BAGUA_META, BaguaSkill } from './equipment/BaguaSkill.js';
import { FANGTIAN_META, FangtianSkill } from './equipment/FangtianSkill.js';
import { ZHUQUE_META, ZhuqueSkill } from './equipment/ZhuqueSkill.js';
import { ZHANGBA_META, ZhangbaSkill } from './equipment/ZhangbaSkill.js';
// P25 批次 1（2026-06-13）：3 个纯被动装备技能
// - qinggang/renwang：beforeShaResolve 时点（青釭剑 attacker 视角 / 仁王盾 target 视角）
// - gudingdao：onCausingDamage 时点（古锭刀 source 视角，目标无手牌伤害+1）
import { QINGGANG_META, QinggangSkill } from './equipment/QinggangSkill.js';
import { RENWANG_META, RenwangSkill } from './equipment/RenwangSkill.js';
import { GUDINGDAO_META, GudingdaoSkill } from './equipment/GudingdaoSkill.js';
// P25 批次 2（2026-06-13）：2 个半主动装备技能（玩家选择触发）
// - hanbing：beforeShaHit 时点（attacker 视角，询问是否改弃2张牌代替伤害）
// - qilin：afterShaHit 时点（attacker 视角，询问是否弃置目标坐骑）
import { HANBING_META, HanbingSkill } from './equipment/HanbingSkill.js';
import { QILIN_META, QilinSkill } from './equipment/QilinSkill.js';
// P25 批次 3（2026-06-13）：3 个半主动装备技能
// - cixiong：afterTargeted 时点（attacker 视角 dispatch，目标选弃手牌/让摸牌）
// - guanshi：afterShaDodged 时点（attacker 视角，询问是否弃2张牌强制命中）
// - qinglong：afterShaDodged 时点（attacker 视角，询问是否续杀+选哪张杀）
import { CIXIONG_META, CixiongSkill } from './equipment/CixiongSkill.js';
import { GUANSHI_META, GuanshiSkill } from './equipment/GuanshiSkill.js';
import { QINGLONG_META, QinglongSkill } from './equipment/QinglongSkill.js';

export const SKILL_REGISTRY_BOOTSTRAP = (registry) => {
    // 第 1 批：裸衣（2026-06-09 首个迁移样板）
    registry.registerSkillClass(LUOYI_META, LuoyiSkill);

    // 第 1 批：英姿 / 突袭 / 马术 / 铁骑（2026-06-09 阶段绑定技能）
    registry.registerSkillClass(YINGZI_META, YingziSkill);
    registry.registerSkillClass(TUXI_META, TuxiSkill);
    registry.registerSkillClass(MASHU_META, MashuSkill);
    registry.registerSkillClass(TIEJI_META, TiejiSkill);

    // 第 2 批：精策（2026-06-10 阶段结束触发型主动技）
    registry.registerSkillClass(JINGCE_META, JingceSkill);

    // 第 2 批：苦肉（2026-06-10 玩家主动发动型主动技，新建 onActivateSkill 时点）
    registry.registerSkillClass(KUROU_META, KurouSkill);

    // 第 2 批：奇袭（2026-06-10 玩家主动发动 + 卡牌转换协议，首个 isConvert=true 技能）
    registry.registerSkillClass(QIXI_META, QixiSkill);

    // 第 2 批：青囊（2026-06-10 玩家主动发动型主动技，限一次）
    registry.registerSkillClass(QINGNANG_META, QingnangSkill);

    // 第 3 批：仁德（2026-06-10 玩家主动发动型主动技，不限次+累计回复）
    registry.registerSkillClass(RENDE_META, RendeSkill);

    // 第 3 批：制衡（2026-06-10 玩家主动发动型主动技，限一次+弃等量摸等量）
    registry.registerSkillClass(ZHIHENG_META, ZhihengSkill);

    // 第 3 批：国色（2026-06-10 玩家主动发动 + 卡牌转换协议，第 2 个 isConvert=true 技能）
    registry.registerSkillClass(GUOSE_META, GuoseSkill);

    // 第 3 批：反间（2026-06-10 玩家主动发动 + 限一次 + 选花色 + 造成伤害）
    registry.registerSkillClass(FANJIAN_META, FanjianSkill);

    // 第 3 批：离间（2026-06-10 玩家主动发动 + 限一次 + 弃牌 + 两男决斗）
    registry.registerSkillClass(LIJIAN_META, LijianSkill);

    // 第 4 批：奸雄（2026-06-10 受伤害后时点 + 获得造成伤害的牌）
    registry.registerSkillClass(JIANXIONG_META, JianxiongSkill);

    // 第 4 批：闭月（2026-06-10 回合结束前时点 + 摸 1 张牌）
    registry.registerSkillClass(BIYUE_META, BiyueSkill);

    // 第 4 批：观星（2026-06-10 回合开始时点 + 观看 X 张 + 关键牌置顶/废牌置底 AI）
    registry.registerSkillClass(GUANXING_META, GuanxingSkill);

    // 第 4 批：武圣（2026-06-10 玩家主动发动 + 卡牌转换协议，第 3 个 isConvert=true 技能 + 红色当杀 + asCard 虚拟卡）
    registry.registerSkillClass(WUSHENG_META, WushengSkill);

    // 第 4 批：龙胆（2026-06-10 玩家主动发动 + 卡牌转换协议，第 4 个 isConvert=true 技能 + 杀闪互转 + asCard 虚拟卡）
    registry.registerSkillClass(LONGDAN_META, LongdanSkill);

    // 第 5 批：鬼才（2026-06-10 判定进行时时点 + 手牌替换判定牌 + 任意角色）
    registry.registerSkillClass(GUICAI_META, GuicaiSkill);

    // 第 5 批：天妒（2026-06-10 判定完成后时点 + 获得自己的判定牌 + 防重复触发）
    registry.registerSkillClass(TIANDU_META, TianduSkill);

    // 第 5 批：鬼道（2026-06-10 判定进行时时点 + 黑色牌（手牌+装备区）替换判定牌 + 获得被换下的判定牌【官方解释对齐修复】）
    registry.registerSkillClass(GUIDAO_META, GuidaoSkill);

    // 第 8 批：连环（2026-06-11 玩家主动发动 + 卡牌转换协议，第 5 个 isConvert=true 技能 + ♣ 当铁索连环 + executeTiesuo/recastCardAsync 复用）
    registry.registerSkillClass(LIANHUAN_META, LianhuanSkill);

    // 第 8 批：急救（2026-06-11 玩家主动发动 + 卡牌转换协议 + 回合外 + 濒死时点路由 + AI 只救友方/自己）
    registry.registerSkillClass(JIJIU_META, JijiuSkill);

    // 第 8 批：酒诗（2026-06-11 玩家主动发动 + 视为使用酒 + onDyingAskCard 时点 + 限一次/回合 + 翻面技能）
    registry.registerSkillClass(JIUSHI_META, JiushiSkill);

    // 第 8 批：涅槃（2026-06-11 限定技 + 濒死特殊技能 + onDyingAskSpecialty 时点 + 弃所有牌/摸3张/回血/翻面/重置连环）
    registry.registerSkillClass(NIEPAN_META, NiepanSkill);

    // 第 9 批：集智（2026-06-11 出锦囊摸牌 + 普通锦囊限制 v2:227 P1 bug 修复 + onUseTrick 时点）
    registry.registerSkillClass(JIZHI_META, JizhiSkill);

    // 第 9 批：连营（2026-06-11 失去最后一张手牌摸牌 + cardLost_after 时点统一路由）
    registry.registerSkillClass(LIANYING_META, LianyingSkill);

    // 第 9 批：枭姬（2026-06-11 失去装备摸 2 张 + afterEquipLost 时点 + 天然规避 v2:281 P0 bug）
    registry.registerSkillClass(XIAOJI_META, XiaojiSkill);

    // 第 9 批：落英（2026-06-11 弃牌阶段获梅花牌 + afterCardDiscarded 时点 + v2:228 P1 bug 修复）
    registry.registerSkillClass(LUOYING_META, LuoyingSkill);

    // 第 10+11 批：天义（2026-06-11 拼点赢/输状态设置 + onActivateSkill 主动发动时点 + v2:82 P1 bug 修复）
    // 2026-06-11 时点修正：原 phaseUse → playPhaseBegin → onActivateSkill
    // - phaseUse 与 shared/skills.js trigger='phaseUse' UI 分类字段冲突，重命名 playPhaseBegin
    // - playPhaseBegin 是"出牌阶段开始时一次性触发"，与天义"主动发动"语义不符
    // - 最终天义改挂 onActivateSkill 时点
    registry.registerSkillClass(TIANYI_META, TianyiSkill);

    // 第 10 批：潜袭（2026-06-11 距离1目标防伤+扣体力上限 + beforeDamage 时点 + v2:122 P1 bug 修复）
    registry.registerSkillClass(QIANXI_META, QianxiSkill);

    // 第 10 批：猛进（2026-06-11 杀被闪抵消弃target 1 牌 + afterShaDodged 时点 + v2:95 P1 bug 修复）
    registry.registerSkillClass(MENGJIN_META, MengjinSkill);

    // 第 11 批：定品（2026-06-11 弃牌+判定+摸牌/翻面 + onActivateSkill 主动发动时点 + 5 个 P0/P1 bug 修复）
    // 2026-06-11 时点修正：原 phaseUse → playPhaseBegin → onActivateSkill（与天义同步）
    // 5 个 bug 修复：
    //   P0 受伤检查 / P0 弃类别差异 / P0 已发动目标查 / P0 弃牌类别追踪 / P1 翻面语义
    // 复用 FlipStateSystem（2026-06-11 第 11 批新建）做翻面，避免直接 toggle
    registry.registerSkillClass(DINGPIN_META, DingpinSkill);

    // 第 12 批：锁定技 A 组（2026-06-11 纯被动统一查询接口迁移）
    // 5 个锁定技（无双/空城/咆哮/帷幕/完杀）全部为 LockedSkill + 纯被动
    // 不监听时点，通过 BaseSkill 新增的 5 个统一查询接口实现：
    //   - canBeTargetedByCard（空城 + 帷幕）
    //   - getShaUsageLimit（咆哮）
    //   - getRequiredShanCountForSha（无双·杀）
    //   - getRequiredShaCountForJuedou（无双·决斗）
    //   - canRescueWithTao（完杀）
    // GameEngine / ShaUseSystem 仍使用原 hasSkill 判断，P2 任务可逐步替换为统一接口
    registry.registerSkillClass(WUSHUANG_META, WushuangSkill);
    registry.registerSkillClass(KONGCHENG_META, KongchengSkill);
    registry.registerSkillClass(PAOXIAO_META, PaoxiaoSkill);
    registry.registerSkillClass(WEIMU_META, WeimuSkill);
    registry.registerSkillClass(WANSHA_META, WanshaSkill);

    // 第 13 批：主公技（2026-06-11 与第 12 批模式一致）
    // 2 个主公技（黄天/激将）：
    //   - 黄天：LordSkill + ActiveSkill + onActivateSkill 时点（主动发动） + markers.huangtian.used
    //   - 激将：LordSkill + TriggerSkill + askingForSha 时点（与护驾对称，护驾挂 askingForShan）
    // 修复官方规则对齐（2026-06-11 用户硬约束审核）：
    //   ✅ 黄天支持【闪】+【闪电】（官方规则："交给你一张【闪】或【闪电】"）
    //   ✅ 黄天缺可交牌则不能发动
    //   ✅ 黄天本阶段限一次
    //   ✅ 黄天仅群势力 + 仅张角主公 + 张角存活
    //   ✅ 激将仅刘备主公 + 仅蜀势力 + 仅自己需要杀时
    //   ✅ 激将龙胆/武圣转换：闪/红色当杀
    // 死代码清理：
    //   - SkillExecutor.executeHuangtian 旧函数体已删除（仅留 stub 防反射）
    //   - SkillExecutor.executeJijiang 旧函数体（163 行）已完全删除
    //   - SkillExecutor.registerHandler 旧绑定改为 lambda 返回错误
    registry.registerSkillClass(HUANGTIAN_META, HuangtianSkill);
    registry.registerSkillClass(JIJIANG_META, JijiangSkill);

    // 第 14 批：群势力三技能（2026-06-11 修复 v2 报告 3 个 P0 bug）
    // 3 个技能（乱击/乱武/灭计）：
    //   - 乱击：ActiveSkill + 卡牌转换协议（第 6 个 isConvert=true 技能）+ onActivateSkill + 2 张同花色 → wanjian
    //     **修复 v2:211 P0 "只弃 1" bug**：强制同花色对子（修复旧实现 `cards = player.handCards.slice(0,2)` 不检查花色）
    //   - 乱武：LimitedSkill + ActiveSkill + onActivateSkill + 出牌阶段限定技 + 距离最近→出杀→不能则 loseHpAsync
    //     **修复 v2:98 P0 "全员伤错" bug**：旧实现用 dealDamageAsync（有来源）→ 官方规则是 loseHp（无来源）
    //     距离最近平局时由玩家选择,不再 random
    //   - 灭计：ActiveSkill + onActivateSkill + 黑色锦囊置顶 + target 自己弃 1 + 玩家获得
    //     **修复 v2:94 P0 "全员弃错" bug**：旧实现让 player 选 target 的哪张牌 → 官方规则是 target 自己选
    //     无黑色锦囊过滤 → 强制黑色锦囊过滤（suit spade/club + type trick）
    // 死代码清理（待做）：
    //   - SkillExecutor.executeLuanji / executeLuanwu / executeMieji 旧函数体
    //   - SkillExecutor.registerHandler 旧绑定 → lambda 返回错误
    registry.registerSkillClass(LUANJI_META, LuanjiSkill);
    registry.registerSkillClass(LUANWU_META, LuanwuSkill);
    registry.registerSkillClass(MIEJI_META, MiejiSkill);

    // 第 15 批：颂威（2026-06-12 曹丕主公技）
    // 1 个主公技（颂威）：
    //   - 颂威：LordSkill + ActiveSkill + afterJudge 时点（与 shared/skills.js trigger 字段一致）
    //     + 主公自己判定不触发 + 仅其他魏势力 + 黑色判定牌
    //     + 询问（"可以"语义）+ checkAndRevealForSkill + drawCardsAsync
    // 死代码清理（已完成）：
    //   - SkillExecutor.executeSongwei 旧函数体（42 行）完全删除
    //   - SkillExecutor.registerHandler('songwei') 旧绑定 → 改为 lambda 返回错误
    //   - OnlineSkillHandler.executeSongwei 旧函数体（31 行）完全删除
    //   - GameEngine.handleTimingAfterJudgeResolved 中 2 处颂威内联代码（约 80 行）完全删除
    //     改为统一 dispatchTiming('afterJudge', ctx, lord)
    registry.registerSkillClass(SONGWEI_META, SongweiSkill);

    // 第 15 批：主公/主动技（2026-06-12，Group D 4 个技能中的剩余 3 个）
    // 3 个主动技（结姻/绝策/悲歌）：
    //   - 结姻：ActiveSkill + onActivateSkill + 出牌阶段限一次（limit=1）
    //     + 弃 2 张手牌 + 你和一名已受伤男性角色各 +1 hp
    //     **修复 v2 报告 P0 BUG**：旧实现未检查 gender='male' + target.hp<maxHp
    //   - 绝策：ActiveSkill + turnEndBefore 时点（与 shared/skills.js trigger='endPhase' 一致）
    //     + 本回合失去过牌的其他角色 + dealDamageAsync 1 点伤害
    //     **重做完整逻辑**：旧实现是 stub（只返回 message）
    //   - 悲歌：ActiveSkill + afterDamage 时点 + 【杀】造成的伤害过滤（含火/雷杀）
    //     + 弃 1 张（手牌/装备）+ 判定 + 4 种花色效果
    //     **修复 v2 报告 P0 BUG**：方块摸牌走 drawCardsAsync（不走 6 个时点 → 走完整 6 个时点）
    // 死代码清理（已完成）：
    //   - SkillExecutor.executeJieyin 旧函数体（80 行）完全删除
    //   - SkillExecutor.executeJuece stub（3 行）完全删除
    //   - SkillExecutor.executeBeige 旧函数体（150 行）完全删除
    //   - SkillExecutor.registerHandler 旧绑定 → 改为 lambda 返回错误
    //   - OnlineSkillHandler.executeJieyin/executeJuece/executeBeige 旧实现完全删除
    //   - GameEngine.handleTimingTurnEndBefore 中绝策内联代码（30 行）完全删除
    //   - GameEngine.afterDamage 中悲歌内联触发代码（26 行）完全删除
    // AI 策略（用户决定 2026-06-12：智能 AI）：
    //   - 结姻：手牌 >= 2 + (自己受伤 或 存在已受伤男性队友) → 选 hp 最少者
    //   - 绝策：存在本回合失去过牌的其他角色 → 选 hp 最少者
    //   - 悲歌：手牌 >= 2 或有装备 → 选价值最低的牌弃置
    registry.registerSkillClass(JIEYIN_META, JieyinSkill);
    registry.registerSkillClass(JUECE_META, JueceSkill);
    registry.registerSkillClass(BEIGE_META, BeigeSkill);

    // ==================== 第 16 批：Group E 反馈/刚烈/雷击（3 个） ====================
    // 2026-06-12：伤害响应/闪响应时点触发型技能
    //   - 反馈：ActiveSkill + afterDamage 时点（与奸雄/刚烈/遗计共用）
    //     + 获得伤害来源一张牌（手牌或装备）
    //   - 刚烈：ActiveSkill + afterDamage 时点
    //     + 判定不为红桃 → source 弃 2 张手牌 或 受 1 点伤害
    //     **修复 P0 BUG**：弃牌路径强制补弃 → 修复为回退受伤害
    //   - 雷击：ActiveSkill + afterShanPlayed 时点
    //     + 判定为黑桃（任意点数，**修复 P0 BUG**：旧实现 `rank >= 2 && rank <= 9` 是闪电的限制）
    //     + target 受到 2 点雷电伤害
    //     **trigger 字段修复**：shared/skills.js trigger='useShan' → 'afterShanPlayed'（服务端时点统一）
    // 死代码清理（已完成）：
    //   - SkillExecutor.executeFankui 旧函数体（59 行）完全删除
    //   - SkillExecutor.executeGanglie 旧函数体（84 行）完全删除
    //   - SkillExecutor.executeLeiji 旧函数体（40 行）完全删除
    //   - SkillExecutor.registerHandler 旧绑定 → 改为 lambda 返回错误
    //   - OnlineSkillHandler.executeLeiji 旧实现（31 行）完全删除
    //   - GameEngine.handleTimingAfterDamage 反馈/刚烈分支（30 行）完全删除
    //   - GameEngine.handleTimingAfterShanPlayed 雷击内联代码（50 行）完全删除
    // AI 策略（用户决定 2026-06-12：智能 AI）：
    //   - 反馈：source 有牌 → 发动
    //   - 刚烈：source 存活 → 发动
    //   - 雷击：有其他角色 → 发动
    registry.registerSkillClass(FANKUI_META, FankuiSkill);
    registry.registerSkillClass(GANGLIE_META, GanglieSkill);
    registry.registerSkillClass(LEIJI_META, LeijiSkill);
    // 第 17 批（2026-06-12）：遗计/断肠/行殇迁移
    // - 遗计：ActiveSkill + afterDamage 时点（玩家受伤害后摸 2*damage 张，可分配给任意存活角色）
    // - 断肠：LockedSkill + onDeath 时点（自己死亡时击杀者失去所有武将技能）
    // - 行殇：ActiveSkill + onDeath 时点（其他角色死亡时可获得其所有牌）
    registry.registerSkillClass(YIJI_META, YijiSkill);
    registry.registerSkillClass(DUANCHANG_META, DuanchangSkill);
    registry.registerSkillClass(HANGSHANG_META, HangshangSkill);
    // 第 18 批（2026-06-12）：放逐/法恩/焚城迁移
    // - 放逐：ActiveSkill + afterDamage 时点（曹丕受伤害后翻面+摸 lostHp 张）
    // - 法恩：ActiveSkill + afterFlipOrChain 时点（陈群触发翻面/横置后令目标摸 1 张）
    // - 焚城：LimitedSkill + onActivateSkill 时点（李儒限定技，所有其他角色依次弃 X/受 2 火伤）
    registry.registerSkillClass(FANGZHU_META, FangzhuSkill);
    registry.registerSkillClass(FAEN_META, FaenSkill);
    registry.registerSkillClass(FENCHENG_META, FenchengSkill);

    // ==================== 第 21 批：Group G 主公救治 + 纯被动锁定技（2026-06-12） ====================
    // 3 个技能（救援/奇才/谦逊）：
    //   - 救援：LordSkill + PassiveSkill + modifyHealAmount 时点（与原内联时点一致）
    //     + 仅孙权主公 + 仅吴势力其他角色 + **仅濒死时**（用户决策 2026-06-12）
    //     + 额外回复1点体力（healAmount += 1）
    //     + **项目级 bug 修复**：补全 handleTimingModifyHealAmount 函数（registerTimingHandler 引用未定义）
    //   - 奇才：LockedSkill + getDistanceModifier 统一接口
    //     + 仅对锦囊牌生效 + 返回 -Infinity（= 无距离限制）
    //   - 谦逊：LockedSkill + canBeTargetedByCard 统一接口
    //     + 仅过滤顺手牵羊 + 乐不思蜀
    // 死代码清理（无旧实现，全新 Skill 类）：
    //   - 服务端无 executeJiuyuan/executeQicai/executeQianxun
    //   - 旧 GameEngine.handleTimingModifyCardRange (奇才 7 行) + handleTimingBeforeTargeted (谦逊 9 行) 保留作为兜底
    registry.registerSkillClass(JIUYUAN_META, JiuyuanSkill);
    registry.registerSkillClass(QICAI_META, QicaiSkill);
    registry.registerSkillClass(QIANXUN_META, QianxunSkill);

    // ==================== 第 22 批：Group H 主公闪响应 + 主动转移技能（2026-06-12） ====================
    // 2 个技能（护驾/流离）：
    //   - 护驾：LordSkill + TriggerSkill + askingForShan 时点
    //     + 与激将完全对称（askingForSha → 激将）
    //     + 仅曹操主公 + 仅魏势力其他角色 + 龙胆转换（杀当闪）
    //     + 第一个响应者的闪视为曹操的虚拟闪
    //   - 流离：ActiveSkill + afterTargeted 时点
    //     + 仅大乔 + 弃 1 张牌（手牌/装备）+ 攻击范围内其他角色
    //     + 连续转移支持（用户决策 2026-06-12 "不限制"）
    //     + 智能 AI：发动条件 / 目标选择（hp 最少）/ 弃牌选择（价值最低）
    // 死代码清理（无旧实现，全新 Skill 类）：
    //   - 服务端无 executeHujia/executeLiuli
    //   - 旧 GameEngine.handleTimingAskingForShan (护驾 ~120 行) + handleTimingAfterTargeted (流离 ~60 行) 保留作为兜底
    registry.registerSkillClass(HUJIA_META, HujiaSkill);
    registry.registerSkillClass(LIULI_META, LiuliSkill);

    // ==================== P1+P2 合并：8 个装备技能类化（2026-06-13） ====================
    // 7 个被动装备技能（zhuge/baiyin/horse/tengjia/bagua/fangtian/zhuque）
    // 1 个主动装备技能（zhangba — onActivateSkill 时点）
    // 设计：
    //   - 通过 SkillRegistry.addSkillToPlayer + EquipmentSkill.isEquipped() 实现动态挂载
    //   - 玩家装备/卸下装备时由 GameEngine 维护 skillInstance 生命周期
    //   - 旧 inline 效果已替换为 dispatchTiming（详见 GameEngine.js 修改点）
    // 旧 SkillExecutor.executeZhangba 已删除（详见 SkillExecutor.js 修改点）
    registry.registerSkillClass(ZHUGE_META, ZhugeSkill);
    registry.registerSkillClass(BAIYIN_META, BaiyinSkill);
    registry.registerSkillClass(HORSE_PLUS_META, HorsePlusSkill);
    registry.registerSkillClass(HORSE_MINUS_META, HorseMinusSkill);
    registry.registerSkillClass(TENGJIA_META, TengjiaSkill);
    registry.registerSkillClass(BAGUA_META, BaguaSkill);
    registry.registerSkillClass(FANGTIAN_META, FangtianSkill);
    registry.registerSkillClass(ZHUQUE_META, ZhuqueSkill);
    registry.registerSkillClass(ZHANGBA_META, ZhangbaSkill);

    // ==================== P25 批次 1（2026-06-13）：3 个纯被动装备技能 ====================
    // 3 个时点：beforeShaResolve（qinggang/renwang）+ onCausingDamage（gudingdao）
    // 时点设计：
    //   - beforeShaResolve（attacker 视角） → QinggangSkill
    //   - beforeShaResolve（target 视角） → RenwangSkill
    //   - onCausingDamage（source 视角） → GudingdaoSkill
    // 死代码清理（已完成）：
    //   - ShaUseSystem.handleTimingBeforeShaResolve 中 qinggang/renwang/tengjia 内联代码（22 行）完全删除
    //   - DamageSystem.dealDamageAsync 中 gudingdao 内联代码（6 行）完全删除
    // 马匹 bug 修复（已完成）：
    //   - _attachEquipmentSkill / _detachEquipmentSkill 改用 card.subtype 识别马匹（HORSE_SUBTYPE_TO_SKILL 映射）
    //   - 旧实现中 EQUIPMENT_SKILL_KEYS.has(card.key) 永远 false（马牌 key 是 chitu/dilujueying/hualiu/...），导致 horsePlus/horseMinus skill 从未被挂载
    registry.registerSkillClass(QINGGANG_META, QinggangSkill);
    registry.registerSkillClass(RENWANG_META, RenwangSkill);
    registry.registerSkillClass(GUDINGDAO_META, GudingdaoSkill);

    // ==================== P25 批次 2（2026-06-13）：2 个半主动装备技能 ====================
    // 2 个时点：beforeShaHit（hanbing）+ afterShaHit（qilin）
    // 时点设计：
    //   - beforeShaHit（attacker 视角） → HanbingSkill（玩家选是否发动）
    //   - afterShaHit（attacker 视角） → QilinSkill（玩家选是否发动 + 选哪匹坐骑）
    // 死代码清理（已完成）：
    //   - ShaUseSystem.handleTimingBeforeShaHit 中 hanbing 内联代码（30 行）完全删除
    //   - ShaUseSystem.handleTimingAfterShaHit 中 qilin 内联代码（40 行）完全删除
    // askSkillUse 依赖解除（已完成）：
    //   - 旧实现自写 emit+waitForResponse（依赖 SkillExecutor 内部）
    //   - 新实现用 e.skillExecutor.askSkillUse / askAndPick（统一接口，与贯石斧/八卦阵/青囊同模式）
    registry.registerSkillClass(HANBING_META, HanbingSkill);
    registry.registerSkillClass(QILIN_META, QilinSkill);

    // P25 批次 3 装备技能：
    //   - cixiong（CixiongSkill）：afterTargeted 时点（attacker 视角 dispatch）
    //   - guanshi（GuanshiSkill）：afterShaDodged 时点（attacker 视角 dispatch）
    //   - qinglong（QinglongSkill）：afterShaDodged 时点（attacker 视角 dispatch）
    // 死代码清理（已完成）：
    //   - ShaUseSystem.executeSha 中雌雄双股剑内联代码（49 行）完全删除
    //   - ShaUseSystem.handleTimingAfterShaDodged 中贯石斧内联代码（25 行）完全删除
    //   - ShaUseSystem.handleTimingAfterShaDodged 中青龙偃月刀内联代码（23 行）完全删除
    // 统一接口：雌雄双股剑用 e.requestResponse（与 LiuliSkill 选牌同模式）
    //          贯石斧用 e.skillExecutor.askSkillUse（与原内联代码同模式）
    //          青龙偃月刀用 e.skillExecutor.askAndPick（与原内联代码同模式）
    registry.registerSkillClass(CIXIONG_META, CixiongSkill);
    registry.registerSkillClass(GUANSHI_META, GuanshiSkill);
    registry.registerSkillClass(QINGLONG_META, QinglongSkill);
};

