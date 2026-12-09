// 死亡系统 — 从 GameEngine 拆分出的独立模块
// 第 35 批 P34+P35 合并（2026-06-15）：濒死救援 + 死亡后处理 统一到 DeathSystem
// 第 35 批 P35b（2026-06-15）：命名一致性改造（与 HealSystem.healAsync / TrickSystem.executeXxx 对齐）
//
// 设计原则（参照 HealSystem / TrickSystem 命名约定）：
//   - 唯一公开接口：rescueDyingAsync / processPlayerDeath（语义化动作名 + Async 后缀）
//   - 内部时点分发：dispatchOnDyingAskCard / dispatchOnDyingAskSpecialty / dispatchOnDeath
//     （dispatch 前缀，与 SkillRegistry.dispatchTiming 一致；handle 前缀已废弃）
//   - 辅助：executeNiepanDying — P35c（2026-06-15）已删除（死代码 + 错时点）
//   - 业务/技能/装备 **不**直接调 processPlayerDeath，**必须**走 rescueDyingAsync
//   - GameEngine 顶层 rescueDyingAsync / processPlayerDeath 保留 1 行薄委托（向后兼容）
//
// 流程图（rescueDyingAsync）：
//   ┌─────────────────────────────────────────────────────────────────┐
//   │ 1. 边界检查（游戏未结束）                                          │
//   │    └─ checkAndPromptRevealHero(dying_start) 暗双将先亮将          │
//   ├─────────────────────────────────────────────────────────────────┤
//   │ 2. if (target.hp > 0) → 已被救援，return                          │
//   │    emit('player_dying')                                          │
//   │    this.engine._dyingPlayerId = target.id                        │
//   ├─────────────────────────────────────────────────────────────────┤
//   │ 3. 救援循环（按玩家顺序，每位玩家一次机会）                          │
//   │    步 a. 完杀守卫：canRescueWithTao                               │
//   │    步 b. onDyingAskCard 时点：酒诗/急救（技能类化路径，统一方案 B） │
//   │    步 c. onDyingAskSpecialty 时点：涅槃（限定技救援）               │
//   │    步 d. 内层循环：while (target.hp <= 0 && !target.isDead)        │
//   │       - 酒诗选择 / 涅槃选择 → 跳回 hp 检查                        │
//   │       - 桃/酒 → 调 useCardFromHand + healAsync（急救走步 b 时点） │
//   ├─────────────────────────────────────────────────────────────────┤
//   │ 4. 救援失败判定                                                  │
//   │    if (target.hp <= 0 && !target.isDead)                         │
//   │      a. checkAndPromptRevealHero(dying_end) 暗双将后亮将          │
//   │      b. if (still hp <= 0)                                       │
//   │           target.isDead = true                                   │
//   │           await this.processPlayerDeath(target, source)           │
//   └─────────────────────────────────────────────────────────────────┘
//
// 流程图（processPlayerDeath）— 官方规则对齐（2026-07-10 用户硬约束）：
//   ┌─────────────────────────────────────────────────────────────────┐
//   │ 1. 暗双将自动亮将 + 死亡日志                                     │
//   │ 2. 清理横置/闪电（按用户规则不触发 beforeUnchain / 法恩）         │
//   │ 3. killer.killCount++                                            │
//   │ 4. checkGameEnd（官方第1步：亮身份+检测结束）→ 结束则 return      │
//   │ 5. 收集所有牌 → allCardsToDiscard                                 │
//   │ 6. dispatchTiming('onDeath', ctx)（官方第2步：行殇/断肠）         │
//   │ 7. 弃牌（官方第3步：落英在此触发 afterCardDiscarded）             │
//   │ 8. emit('player_death')                                          │
//   │ 9. 击败奖励（官方第4步：反贼摸3张 / 主公杀忠臣弃所有牌）         │
//   └─────────────────────────────────────────────────────────────────┘
//
// 关键时序（官方规则）：弃牌（含落英）必须在奖惩之前
//
// 时点列表：
//   1. onDying            死亡前（仅占位，未来扩展）
//   2. onDyingAskCard     救援卡（酒诗/急救 — 统一设计方案 B，技能类化路径）
//   3. onDyingAskSpecialty 救援特殊技能（涅槃/未来限定技）
//   4. onDeath            死亡后（行殇/断肠/完杀守卫）
//
// 调用方：
//   - DamageSystem.dealDamageAsync / loseHpAsync（伤害后/失血后 hp<=0 触发）
//   - 客户端 UI / 协议层（人类玩家主动 kill）
//   - 旧实现：GameEngine.rescueDyingAsync（保留薄委托）
//
// 旧实现位置：
//   - GameEngine.js:2067-2353 rescueDyingAsync（277 行）— executeNiepanDying P35c 已删除
//   - GameEngine.js:2557-2743 processPlayerDeath（187 行）
//   - GameEngine.js:4549-4611 dispatchOnDyingAskCard/Specialty/OnDeath（35 行）
//   总计 508 行
// 抽取原则：所有"濒死救援"和"死亡后处理"逻辑统一走本系统，
//           **禁止**再硬编码 `target.hp <= 0` 后直接 isDead=true

import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { Utils } from '../utils/Utils.js';
// 修复（2026-07-21 Bug 11）：复用 shared 层 isRedCard 公共辅助函数
//   原实现 DeathSystem.L131/L192 与 JijiuSkill.canConvert 各自重复判断红色牌，
//   且只检查 handCards 漏装备牌；JijiuSkill.getConvertibleCards 同时检查手牌+装备牌，
//   导致华佗装备区有红色牌时 canSave=false，根本不进入 onDyingAskCard 时点（前置短路）
import { isRedCard } from '../skills/BaseSkill.js';

/**
 * 辅助：判断玩家是否有可作为急救源牌的红色牌（手牌 + 装备牌）
 *
 * 复用 isRedCard 公共辅助函数，与 JijiuSkill.getConvertibleCards 范围保持一致：
 *   - 急救允许使用手牌 + 装备区的红色非桃非酒牌
 *   - DeathSystem.canSave 前置过滤时必须覆盖同样范围，否则会"前置短路"
 *
 * 注：本函数仅做"是否有红色牌"的快速判断，不排除桃/酒（桃本身也是红色，
 *     但 DeathSystem 已通过 hasPeach 单独检查，急救分支只需"有可转换的红色牌"，
 *     即使全是红色桃也能进入 onDyingAskCard 时点让 JijiuSkill 做精确筛选）
 *
 * @param {Object} player - 玩家
 * @returns {boolean}
 */
function hasRedCardForJijiu(player) {
    if (!player) return false;
    const handCards = player.handCards || [];
    if (handCards.some(c => isRedCard(c))) return true;
    const equipCards = player.equipments ? Object.values(player.equipments).filter(e => e) : [];
    return equipCards.some(c => isRedCard(c));
}

export class DeathSystem {
    constructor(engine) {
        this.engine = engine;
    }

    // ============================================================
    // 公开 API（GameEngine 薄委托调用）
    // ============================================================

    /**
     * 唯一濒死入口（语义化动作名 + Async 后缀，与 HealSystem.healAsync 一致）
     * 玩家 hp <= 0 时触发，循环救援直到 hp > 0 或 isDead
     *
     * @param {Object} target - 濒死玩家
     * @param {Object|null} source - 伤害来源（可为 null）
     */
    async rescueDyingAsync(target, source) {
        const e = this.engine;

        if (e.gameState === 'ended') return;

        // Bug3 修复（方案C）：每次濒死事件重置 _dyingRevealUsed，保证每次濒死都能亮一个暗将。
        //   原实现设置后永不重置，导致第一次濒死亮将后整局游戏永远阻断濒死亮将，
        //   庞统+黄盖组合第二次濒死时黄盖无法亮将，hp=1 仍判死亡。
        //   用户规则：一次濒死最多亮一个暗将，亮完直接进入后续流程；每次濒死独立计算。
        target._dyingRevealUsed = false;
        let dyingRevealHappened = false;

        const revealedAtStart = await e.checkAndPromptRevealHero(target, 'dying_start');
        if (revealedAtStart) dyingRevealHappened = true;

        if (target.hp > 0) {
            // 设计机制（2026-07-30 用户确认）：亮将导致 maxHp 增加，hp 同步增加可脱离濒死状态。
            //   这是专门设计的"亮将脱离濒死"机制，为濒死状态提供除桃/酒/技能救援外的第四种回血途径。
            //   标记 _dyingRevealUsed 防止本次濒死事件重复触发濒死亮将（dying_end 不再亮将）。
            if (dyingRevealHappened) target._dyingRevealUsed = true;
            e.log(`${e.getPlayerLogName(target)} 亮将后体力上限变化，体力恢复至${target.hp}，脱离濒死状态`, 'heal', { playerId: target.id, currentHp: target.hp, reason: 'reveal_hero' });
            e.emit('player_saved', { playerId: target.id, currentHp: target.hp, reason: 'reveal_hero', gameState: e.getGameState() });
            return;
        }

        e.log(`${e.getPlayerLogName(target)} 进入濒死状态，当前体力${target.hp}`, 'damage', { playerId: target.id, currentHp: target.hp, status: 'dying' });
        e.emit('player_dying', { playerId: target.id, currentHp: target.hp });

        e._dyingPlayerId = target.id;

        for (const player of e.players) {
            if (target.hp > 0) break;
            if (target.isDead) break;
            if (player.isDead) continue;
            // 修复（2026-07-14，Bug 3 防御性）：跳过自身濒死但尚未结算的玩家（不跳过自救）
            //   铁索传导场景：原始目标 hp=0 但濒死结算已提前到传导之前（主修复），
            //   此处为防御性检查，防止类似场景下濒死角色参与他人救援循环
            if (player !== target && player.hp <= 0) continue;

            const isSelf = player.id === target.id;

            // 完杀通过统一查询接口 canRescueWithTao 生效（P5 锁定技接口替换）
            if (e.skillRegistry && !e.skillRegistry.canRescueWithTao(player, target, { isDying: true })) {
                continue;
            }

            const hasPeach = player.handCards.some(c => c.key === 'tao');
            const hasJiu = isSelf && player.handCards.some(c => c.key === 'jiu');
            const hasJiushi = isSelf && player.hasSkill('酒诗') && !player.flipped;
            const hasJijiu = player.hasSkill('急救');
            const currentPlayer = e.getCurrentPlayer();
            const isNotPlayerTurn = currentPlayer && currentPlayer.id !== player.id;
            // 修复（2026-07-21 Bug 11）：复用 hasRedCardForJijiu，覆盖手牌+装备区
            //   原实现只检查 handCards，漏装备牌，导致华佗装备区有红色牌时 canSave=false，
            //   根本不进入 onDyingAskCard 时点（前置短路）
            const hasRedCard = hasRedCardForJijiu(player);
            // 修复：player.skills 存储 { name: 'niepan' }（英文ID），原检查 s.name === '涅槃' 永不匹配
            // 改用 player.hasSkill() 统一接口 + SkillRegistry 的 LimitedSkill.canUse() 检查限定技次数
            const niepanInstance = isSelf && typeof e.skillRegistry?.getPlayerSkill === 'function'
                ? e.skillRegistry.getPlayerSkill(player, 'niepan') : null;
            const hasNiepan = isSelf && player.hasSkill('niepan') &&
                (!niepanInstance || (typeof niepanInstance.canUse === 'function' && niepanInstance.canUse(player)));

            const canSave = hasPeach || hasJiu || hasJiushi || (hasJijiu && isNotPlayerTurn && hasRedCard) || hasNiepan;

            if (!canSave) continue;

            // 统一设计方案 B（2026-06-28）：onDyingAskCard 时点统一处理酒诗 + 急救
            //   - 酒诗（jiushi）：仅自救 + 武将牌正面朝上(flipped=false) + 本回合未用过酒
            //   - 急救（jijiu）：回合外 + 有红色手牌（可救友方/自救）
            //   两者都走技能类化路径（JiushiSkill.onDyingAskCard / JijiuSkill.onDyingAskCard）
            //   通用 tao 弹窗（协议 C）只处理基础桃/酒，不再内联急救逻辑
            //
            // 官方规则：酒诗正面朝上才能翻面视为使用酒（[三国杀规则审核与测试案例.md:604-605]）
            const hasJiushiForTiming = isSelf && e.skillRegistry?.hasPlayerSkill(player, 'jiushi') && !player.flipped && !e.jiuUsedPlayers.get(player.id);
            const hasJijiuForTiming = e.skillRegistry?.hasPlayerSkill(player, 'jijiu') && isNotPlayerTurn && hasRedCard;

            if ((hasJiushiForTiming || hasJijiuForTiming) && target.hp <= 0 && !target.isDead) {
                const hpBefore = target.hp;
                const dyingCtx = {
                    player,
                    currentPlayer,
                    dyingTarget: target,
                    isSelf,
                    isNotPlayerTurn
                };
                await e.triggerTiming('onDyingAskCard', dyingCtx);
                if (target.hp > hpBefore) {
                    continue;
                }
            }

            // 濒死特殊技能时点分发（涅槃/未来的特殊技能）
            if (
                e.skillRegistry?.hasPlayerSkill(target, 'niepan') &&
                hasNiepan &&
                target.hp <= 0 && !target.isDead
            ) {
                const hpBefore = target.hp;
                const niepanCtx = {
                    player: target,
                    currentPlayer,
                    dyingTarget: target,
                    isSelf: true,
                    isNotPlayerTurn
                };
                await e.triggerTiming('onDyingAskSpecialty', niepanCtx);
                if (target.hp > hpBefore || target.isDead) {
                    continue;
                }
            }

            while (target.hp <= 0 && !target.isDead) {
                const stillHasPeach = player.handCards.some(c => c.key === 'tao');
                const stillHasJiu = isSelf && player.handCards.some(c => c.key === 'jiu');
                // 修复（2026-07-22 B01）：移除 stillHasJiushi（酒诗由 onDyingAskCard 时点完整处理，
                //   进入 while 循环时酒诗已询问过，不应再作为可救援选项，否则会无限循环：
                //   canSaveAgain=true → emit response_required → 客户端无酒诗按钮 → 超时 → 循环）
                // 修复（2026-07-21 Bug 11）：同上，复用 hasRedCardForJijiu 覆盖装备区
                const stillHasRedCard = hasRedCardForJijiu(player);
                // 修复（2026-07-29）：移除 stillHasNiepan（涅槃由 onDyingAskSpecialty 时点完整处理，
                //   进入 while 循环时涅槃已询问过，玩家取消则不应再作为可救援选项）。
                //   与 stillHasJiushi 移除原因对称：避免"canSaveAgain=true → emit response_required →
                //   客户端无涅槃按钮 → 超时 → 循环"的无意义等待，以及"hasNiepanOption=true →
                //   客户端显示涅槃按钮 → 重复询问"的双重询问 bug。
                //   涅盘分支已于 P35c 删除，真实逻辑在 onDyingAskSpecialty 时点由 NiepanSkill 处理。
                const canSaveAgain = stillHasPeach || stillHasJiu || (hasJijiu && isNotPlayerTurn && stillHasRedCard);

                if (!canSaveAgain) break;

                const neededPeaches = 1 - target.hp;

                // 修复（2026-07-22 B01）：删除酒诗旧路径兜底分支（死代码）
                //   根因：酒诗已由 JiushiSkill.onDyingAskCard 在 L192 triggerTiming('onDyingAskCard')
                //         完整接管（翻面+视为酒+healAsync 回血+记录限次）。若 JiushiSkill 成功回血，
                //         L193 `if (target.hp > hpBefore) continue` 已跳到下一名玩家，不会进入 while 循环。
                //         若进入 while 循环说明酒诗已被询问过（玩家拒绝或条件不满足），此处再询问属于
                //         "双重询问"bug。且 healAsync 被 `!hasPlayerSkill('jiushi')` 守卫拦截（始终 false），
                //         导致只 emit 假日志"回复1点体力"但不实际回血。
                //   涅盘分支已于 P35c 删除，真实逻辑在 onDyingAskSpecialty 时点由 NiepanSkill 处理。

                // 统一设计方案 B（2026-06-28）：急救走 onDyingAskCard 时点，通用 tao 弹窗不再处理急救
                // hasJijiuOption 始终为 false（保留字段兼容客户端，但急救不再通过此入口）
                const hasJijiuOption = false;

                e.emit('response_required', {
                    playerId: player.id,
                    responseType: 'tao',
                    reason: isSelf
                        ? `你濒死，是否使用桃或酒自救？（还需${neededPeaches}点体力）`
                        : `${target.name || target.id}濒死，是否使用桃救助？（还需${neededPeaches}点体力）`,
                    dyingPlayerId: target.id,
                    // 修复（2026-07-29）：hasNiepanOption 置 false（涅槃由 onDyingAskSpecialty 时点
                    //   完整处理，通用 tao 弹窗不再显示涅槃按钮，避免重复询问）。
                    //   与 hasJiushiOption: false 对称设计（P35c 已删除 while 循环中的涅槃处理逻辑）。
                    hasNiepanOption: false,
                    // 修复（2026-07-22 B01）：hasJiushiOption 置 false（酒诗由 onDyingAskCard 时点
                    //   完整处理，通用 tao 弹窗不再显示酒诗按钮，避免客户端发送酒诗响应后服务端无处理导致死循环）
                    hasJiushiOption: false,
                    hasJijiuOption: hasJijiuOption,
                    timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
                    gameState: e.getGameState(player.id)
                });

                const resp = await e.waitForResponse(player.id, 'tao', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
                // 修复（2026-07-22 B01）：删除酒诗响应处理死代码
                //   根因：酒诗已由 JiushiSkill.onDyingAskCard（L192 triggerTiming('onDyingAskCard')）完整接管，
                //         包括翻面+视为酒+healAsync 回血+记录限次。此处旧代码的 healAsync 被
                //         `!hasPlayerSkill('jiushi')` 守卫拦截（始终 false，因为玩家确实有酒诗技能），
                //         导致只 emit 假日志"回复1点体力"但不实际回血。
                //   酒诗响应协议（resp.response='jiushi' / 'jiu'+virtual）也不再由客户端发送，
                //         因为 hasJiushiOption 已置 false（见下方 response_required），客户端不显示酒诗按钮。
                //   涅盘响应分支已于 P35c 删除，真实逻辑在 onDyingAskSpecialty 时点由 NiepanSkill 处理。
                if (resp.response === 'tao' || resp.response === 'use') {
                    const respCard = player.handCards.find(c => c.id === resp.cardId);
                    if (respCard) {
                        const isJiuCard = respCard.key === 'jiu';
                        const isTaoCard = respCard.key === 'tao';

                        // 第 36 批修复（2026-07-10）：通用 tao 弹窗只处理桃/酒
                        //   原问题：缺少卡牌类型检查，AI 可能返回非桃/酒卡牌（如闪、借刀杀人）导致违规救援
                        //   修复：只接受桃/酒，非桃/酒卡牌跳过（急救走 onDyingAskCard 时点）
                        if (!isTaoCard && !isJiuCard) {
                            // 非桃/酒卡牌不能用于救援，跳过本轮询问
                            break;
                        }

                        if (isJiuCard && !isSelf) {
                            // 酒不能救其他玩家（酒诗技能仅能自救），跳过本轮询问，交给下一名玩家
                            e.log(`${e.getPlayerLogName(player)} 试图用【酒】救助${e.getPlayerLogName(target)}，但【酒】仅能自救`, 'system', { playerId: player.id, targetId: target.id });
                            break;
                        }

                        // 统一设计方案 B（2026-06-28）：急救走 onDyingAskCard 时点，通用 tao 弹窗只处理桃/酒
                        // 红色非桃的急救转换逻辑已移至 JijiuSkill.onDyingAskCard
                        await e.useCardFromHand(player, respCard, { reason: 'use' });

                        // 第 30 批修复（2026-07-10）：补充桃/酒使用日志
                        // 原问题：濒死救援路径绕过 useCard 统一入口，useCardFromHand 默认 silentLog=true，
                        //   导致回复体力日志出现但"谁使用了哪张桃"的 [card] 日志缺失
                        e.log(`${e.getPlayerLogName(player)} 使用了${Utils.formatCard(respCard)}救援${e.getPlayerLogName(target)}`, 'card', {
                            playerId: player.id,
                            cardKey: respCard.key,
                            cardName: respCard.name,
                            targetId: target.id,
                            cardId: respCard.id
                        });

                        // 第 31 批 P31a（2026-06-15）：统一调底层 HealSystem.healAsync
                        // 桃 / 酒（在濒死时回 1 点）走同一接口
                        await e.healSystem.healAsync(target, player, 1, {
                            reason: isJiuCard ? 'dying_jiu' : 'dying_tao',
                            cardKey: respCard.key,
                            isDying: true,
                            isVirtual: false
                        });

                        const cardName = isJiuCard ? '酒' : '桃';
                        e.emit('player_response', { playerId: player.id, responseType: 'tao', card: respCard.toJSON ? respCard.toJSON() : respCard, targetId: target.id, gameState: e.getGameState() });
                    } else {
                        break;
                    }
                } else {
                    break;
                }
            }
        }

        e._dyingPlayerId = null;

        if (target.hp <= 0 && !target.isDead) {
            const revealedAtEnd = await e.checkAndPromptRevealHero(target, 'dying_end');
            if (revealedAtEnd) dyingRevealHappened = true;

            if (target.hp > 0) {
                // 设计机制（2026-07-30 用户确认）：亮将导致 maxHp 增加，hp 同步增加可脱离濒死状态。
                //   这是专门设计的"亮将脱离濒死"机制，为濒死状态提供除桃/酒/技能救援外的第四种回血途径。
                if (dyingRevealHappened) target._dyingRevealUsed = true;
                e.log(`${e.getPlayerLogName(target)} 亮将后体力上限变化，体力恢复至${target.hp}，脱离濒死状态`, 'heal', { playerId: target.id, currentHp: target.hp, reason: 'reveal_hero' });
                e.emit('player_saved', { playerId: target.id, currentHp: target.hp, reason: 'reveal_hero', gameState: e.getGameState() });
            } else {
                target.isDead = true;
                // 必须 await: processPlayerDeath 内部需要触发 onDeath 时点(行殇),
                // 并等待行殇/断肠等技能结算完毕,才能让铁索连环传导伤害继续到下一名玩家
                await this.processPlayerDeath(target, source);
            }
        } else if (target.hp > 0 && dyingRevealHappened) {
            // Bug 4 修复：救援循环中脱离濒死状态（如桃/酒救援），且本次濒死事件发生过濒死亮将
            //   → 标记已用，后续濒死事件不再触发濒死亮将
            target._dyingRevealUsed = true;
        }
    }

    /**
     * 涅槃辅助 — P35c（2026-06-15）已删除
     * 原因：executeNiepanDying 内部触发 onDeath 时点，但 NiepanSkill 监听的是
     *      onDyingAskSpecialty（[NiepanSkill.js:51](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/NiepanSkill.js#L51)），
     *      因此这是死代码 — 涅盘实际效果在 L194 triggerTiming 已生效。
     * 涅盘唯一生效路径：rescueDyingAsync L180-198 步 c → triggerTiming('onDyingAskSpecialty')
     *                → NiepanSkill.onDyingAskSpecialty（完整实现）
     */
    // async executeNiepanDying(player, target) { ... }  ← 已删除（P35c 2026-06-15）

    /**
     * 唯一死亡清理入口（语义化动作名，与 handleXxx 前缀彻底分离）
     * 救援失败/特殊死亡 → 清理横置/闪电 + 击败奖励 + 弃牌 + 触发行殇/断肠 + 游戏结束检查
     *
     * 官方规则对齐（2026-07-10 用户硬约束）：
     *   1. 亮身份 + 检测游戏结束条件
     *   2. 死亡时技能（行殇/断肠）
     *   3. 弃置所有牌（落英触发）
     *   4. 奖惩（反贼摸3张 / 主公杀忠臣弃所有牌）
     *
     * @param {Object} player - 死亡玩家
     * @param {Object|null} killer - 击杀者（可为 null，如绝杀/自己濒死）
     */
    async processPlayerDeath(player, killer) {
        const e = this.engine;

        // === 步骤 1：暗双将自动亮将 + 死亡日志 ===
        if (player.isDualHeroMode && player.dualHeroSubMode === 'an') {
            const hasRevealedPrimary = player.heroes.some(h => h.slot === 'primary' && h.status === 'revealed');
            if (!hasRevealedPrimary) {
                const primaryHero = player.heroes.find(h => h.slot === 'primary');
                if (primaryHero && primaryHero.status === 'hidden') {
                    await e.revealHeroForPlayer(player, 'primary', 'death_auto');
                }
            }
            const hasRevealedSecondary = player.heroes.some(h => h.slot === 'secondary' && h.status === 'revealed');
            if (!hasRevealedSecondary) {
                const secondaryHero = player.heroes.find(h => h.slot === 'secondary');
                if (secondaryHero && secondaryHero.status === 'hidden') {
                    await e.revealHeroForPlayer(player, 'secondary', 'death_auto');
                }
            }

            // Bug3 修复（方案C）：death_auto 亮将可能导致 hp 恢复到正数（maxHp 增加 → hp 同步增加）。
            //   若 hp > 0，说明亮将救活了玩家，应撤销死亡判定，不执行后续死亡处理。
            //   原实现不检查 hp，导致 hp=1 仍判死亡的严重 bug。
            if (player.hp > 0) {
                player.isDead = false;
                e.log(`${e.getPlayerLogName(player)} 亮将后体力上限变化，体力恢复至${player.hp}，脱离濒死状态`, 'heal', { playerId: player.id, currentHp: player.hp, reason: 'reveal_hero' });
                e.emit('player_saved', { playerId: player.id, currentHp: player.hp, reason: 'reveal_hero', gameState: e.getGameState() });
                return;
            }
        }

        const roleNames = { lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' };
        // testMode 下 getPlayerLogName 已附加身份后缀，此处不再重复添加 roleSuffix
        const roleSuffix = (!e.testMode && e.gameMode === 'identity' && player.role) ? `（${roleNames[player.role] || player.role}）` : '';
        e.log(`${e.getPlayerLogName(player)}${roleSuffix} 死亡${killer ? '，击杀者是' + e.getPlayerLogName(killer) : ''}`, 'system', {
            playerId: player.id,
            killerId: killer?.id,
            role: player.role
        });

        // testMode：玩家死亡后输出当前游戏模式与各身份/队伍存活人数（玩家人数变化）
        if (e.testMode && typeof e._logGameModeInfo === 'function') {
            e._logGameModeInfo('玩家死亡');
        }

        // 第 19 批（2026-06-12）：玩家死亡清理横置 — 按用户规则**不**经 ChainStateSystem
        // 官方规则（用户 2026-06-12 提供）：
        //   "当角色死亡时，其武将牌会被移出游戏。因此，该角色身上的"横置"状态会随武将牌一同被彻底清理，
        //    不再存在于场上。"
        //   "由于"横置"本身是一种状态，而非一个主动的动作，因此不存在"角色死亡导致解除横置"
        //    从而触发"横置/重置后"相关技能（如陈群的【法恩】）的情况。"
        //   → **直接字段修改，不触发 beforeUnchain / afterUnchain 时点，不触发法恩**
        //   → 死亡本身**清理**横置状态（无时点）

        // === 步骤 2：清理横置状态 ===
        // 第 19 批（2026-06-12）：玩家死亡清理横置 — 按用户规则**不**经 ChainStateSystem
        //   直接字段修改，不触发 beforeUnchain / afterUnchain 时点，不触发法恩
        // 第 36 批修复（2026-07-10）：闪电不再在此处直接过滤掉
        //   原问题：步骤 2 直接从 player.judgeCards 过滤掉闪电但不放入弃牌堆，导致闪电"消失"
        //   修复：闪电保留在判定区，在步骤 5 被收集到 allCardsToDiscard，在步骤 7 被弃置到弃牌堆
        //   官方规则：死亡角色弃置所有牌（手牌+装备区+判定区），包括闪电
        player.chained = false;

        // === 步骤 3：killer.killCount++ ===
        // 修复（2026-07-14）：原仅 if (killer) 判空，缺少自杀和击杀者已死检查
        //   与同文件 _executeKillReward（593 行）和 onDeath dispatch（742 行）的检查惯例对齐：
        //   - killer === player：自杀场景（如铁索连环传导回源致死、火攻自己致死），不应给死者自己 +1
        //   - killer.isDead：击杀者已死亡（如连环传导先后致死，A 已死后 B 死亡但 killer=A），不应给死人 +1
        //   官方规则：击杀关系仅在击杀者存活且非自杀时计入；奖罚在 _executeKillReward 已有三重检查
        if (killer && killer !== player && !killer.isDead) {
            if (!killer.killCount) killer.killCount = 0;
            killer.killCount++;
        }

        // === 步骤 4：checkGameEnd（官方第1步：亮身份+检测结束）===
        // 官方规则：角色死亡 → 亮出身份牌 → 检测游戏结束条件
        // 若游戏结束（如主公死亡），不再执行后续行殇/弃牌/奖惩
        // Bug #8 修复（2026-07-15）：补充"亮出身份牌"日志
        //   原问题：第 1 步（亮身份+检测游戏结束）未输出亮身份日志，日志中未见"亮出身份牌"记录
        //   修复：在 checkGameEnd 前输出亮身份日志，复用已有 roleNames 映射（line 407），不硬编码身份名称
        if (e.gameMode === 'identity' && player.role) {
            const roleName = roleNames[player.role] || player.role;
            e.log(`${e.getPlayerLogName(player)} 亮出身份牌：${roleName}`, 'system', {
                playerId: player.id,
                role: player.role
            });
        }
        const gameEndResult = e.checkGameEnd();
        if (gameEndResult) {
            // 修复（2026-07-13）：原直接 return 跳过 emit('player_death')，导致审计汇总
            //   死亡计数少 1（触发游戏结束的最后一次死亡未被计入）。
            //   官方规则：游戏结束时不再执行行殇/弃牌/奖惩，但死亡事件本身应被通知
            //   （供 UI 高亮、统计收集器等使用）。在 return 前补发 player_death 事件。
            e.emit('player_death', {
                playerId: player.id,
                killerId: killer?.id,
                role: player.role,
                discardedCards: [],
                gameEnded: true
            });
            this._emitGameEnd(gameEndResult);
            return true; // game ended
        }

        // === 步骤 5：收集所有牌 → allCardsToDiscard ===
        const allCardsToDiscard = [];

        const handCards = [...player.handCards];
        for (const card of handCards) {
            allCardsToDiscard.push({ card, zone: 'hand' });
        }
        player.handCards = [];

        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        for (const slot of equipSlots) {
            const equip = player.equipments[slot];
            if (equip) {
                allCardsToDiscard.push({ card: equip, zone: 'equip', slot });
                // 第 33 批修复（2026-07-10）：只清理装备槽 + 解绑技能实例 + emit equip_change（UI）
                //   不调用 discardCard（会在此时触发 afterCardDiscarded，导致落英在步骤 5 提前触发）
                //   统一在步骤 7 弃置所有牌，保证落英在正确的时序触发
                player.equipments[slot] = null;
                e._detachEquipmentSkill(player, equip);
                e.emit('equip_change', { playerId: player.id, slot, card: null, timestamp: Date.now() });
            }
        }

        const judgeCards = [...player.judgeCards];
        for (const card of judgeCards) {
            allCardsToDiscard.push({ card, zone: 'judge' });
        }
        player.judgeCards = [];
        // 第 36 批修复（2026-07-10）：同步清理 e.judgeCards Map
        //   原步骤 2 直接过滤闪电导致 e.judgeCards 未同步；现闪电在步骤 5 统一收集弃置
        if (e.judgeCards.has(player.id)) {
            e.judgeCards.delete(player.id);
        }

        // === 步骤 6：onDeath 时点（官方第2步：行殇/断肠）===
        // 架构统一（2026-07-25）：由 triggerTiming 阶段2 统一按座次逆时针遍历
        //   - includeDead: true（包含当前死亡玩家，断肠触发）
        //   - skipPredicate: 跳过其他已死亡玩家（非当前死亡者，其技能不触发）
        //   技能类自行判断触发条件（行殇/断肠/挥泪等）
        await e.triggerTiming('onDeath', { player, killer, allCardsToDiscard }, {
            includeDead: true,
            skipPredicate: (p) => p.id !== player.id && p.isDead
        });

        // === 步骤 6.5：清理死亡角色派生的共享子技能（第 38 批新增）===
        // 用户硬约束：父技能拥有者死亡后，派生的子技能应全部失去
        // 子技能是镜像，不是真正拥有的技能；父技能拥有者死亡后子技能应从其他玩家身上移除
        // 注意：只移除派生子技能，不清理死亡角色自己的技能实例和 player.skills 数组
        //       （死亡角色的技能列表在 UI 上仍需显示，isDead 检查会阻止时点触发）
        if (e.skillRegistry) {
            const deathSkillEntries = [...(player.skills || [])];
            for (const s of deathSkillEntries) {
                const skillId = typeof s === 'string' ? s : (s.id || s.name);
                if (!skillId) continue;
                // 移除派生的共享子技能（如黄天子技能）
                e.skillRegistry.removeSharedSkillsFromOwner(player.id, skillId);
            }
        }

        // === 步骤 7：弃牌（官方第3步：落英在此触发 afterCardDiscarded）===
        // 第 33 批修复（2026-07-10）：装备牌也加入统一弃置
        //   原问题：装备牌在步骤 5 通过 discardCard 提前弃置（触发 afterCardDiscarded），
        //   手牌/判定牌在步骤 7 弃置，导致落英触发时序不一致（装备 ♣ 牌先于手牌 ♣ 牌触发）
        //   修复：步骤 5 只清理装备槽，所有牌统一在步骤 7 通过 discardCards 弃置
        const discardedCards = [];
        const cardsToDispose = [];
        for (const item of allCardsToDiscard) {
            discardedCards.push({ ...item.card, zone: item.zone, slot: item.slot });
            cardsToDispose.push(item.card);
        }

        // 第 32 批修复（2026-07-10）：补充死亡玩家弃牌日志
        // 原问题：e.discardCards 是底层方法，只将牌放入弃牌堆+触发时点，不输出人类可读日志
        //   导致死亡玩家的弃牌日志缺失，无法从日志判断死亡玩家弃了哪些牌
        // 修复（2026-07-21 Bug 14）：按区域分组显示（手牌/装备区/判定区）
        //   原实现：所有牌混在一起输出，无法区分区域，影响审计（特别是判定区闪电的弃置）
        //   修复：复用 allCardsToDiscard 的 zone 字段分组，装备区追加槽位中文名
        //   复用 Utils.formatCard + Utils.EQUIP_SLOT_TO_CN 公共设施
        if (cardsToDispose.length > 0) {
            // 按区域分组
            const handGroup = allCardsToDiscard.filter(it => it.zone === 'hand');
            const equipGroup = allCardsToDiscard.filter(it => it.zone === 'equip');
            const judgeGroup = allCardsToDiscard.filter(it => it.zone === 'judge');

            const parts = [];
            if (handGroup.length > 0) {
                parts.push(`手牌${handGroup.length}张：${handGroup.map(it => Utils.formatCard(it.card)).join('、')}`);
            }
            if (equipGroup.length > 0) {
                const equipStr = equipGroup.map(it => {
                    const slotCn = Utils.EQUIP_SLOT_TO_CN[it.slot] || it.slot || '装备';
                    return `${Utils.formatCard(it.card)}(${slotCn})`;
                }).join('、');
                parts.push(`装备区${equipGroup.length}张：${equipStr}`);
            }
            if (judgeGroup.length > 0) {
                parts.push(`判定区${judgeGroup.length}张：${judgeGroup.map(it => Utils.formatCard(it.card)).join('、')}`);
            }

            e.log(`${e.getPlayerLogName(player)} 死亡弃牌：${parts.join('；')}`, 'card', {
                playerId: player.id,
                reason: 'death_discard',
                handCards: handGroup.map(it => it.card.toJSON ? it.card.toJSON() : it.card),
                equipCards: equipGroup.map(it => ({
                    card: it.card.toJSON ? it.card.toJSON() : it.card,
                    slot: it.slot,
                    slotCn: Utils.EQUIP_SLOT_TO_CN[it.slot] || it.slot
                })),
                judgeCards: judgeGroup.map(it => it.card.toJSON ? it.card.toJSON() : it.card),
                cardCount: cardsToDispose.length
            });
            await e.discardCards(cardsToDispose, player);
        }

        // === 步骤 8：emit('player_death') ===
        e.emit('player_death', {
            playerId: player.id,
            killerId: killer?.id,
            role: player.role,
            discardedCards
        });

        // === 步骤 9：击败奖励（官方第4步：反贼摸3张 / 主公杀忠臣弃所有牌）===
        await this._executeKillReward(player, killer);

        return false; // game continues
    }

    /**
     * 游戏结束事件发射辅助方法（公共设施，避免重复）
     * 提取原因：checkGameEnd 在多处调用，game_end 事件组装逻辑一致（硬性规则 5：提取公共辅助函数）
     */
    _emitGameEnd(gameEndResult) {
        const e = this.engine;
        e.gameState = 'ended';
        e.gameWinner = gameEndResult.winner;
        e.log(`游戏结束！${gameEndResult.reason}`, 'system', { winner: gameEndResult.winner, reason: gameEndResult.reason });
        // 增强结算数据，包含完整玩家信息
        // 游戏结束后暴露所有武将的真实 key/name/avatar（与 getGameState isGameOver 逻辑一致）
        // 确保结算界面能渲染所有未亮将的武将头像
        const playerResults = e.players.map(p => ({
            id: p.id,
            name: p.name,
            role: p.role,
            team: p.team,
            isDead: p.isDead,
            faction: p.faction,
            hero: p.hero ? { key: p.hero.key, name: p.hero.name, avatar: p.hero.avatar } : null,
            heroes: p.heroes ? p.heroes.map(h => ({
                key: h ? h.key : null,
                name: h && h.data ? h.data.name : undefined,
                avatar: h && h.data ? h.data.avatar : undefined,
                hp: h && h.data ? h.data.hp : undefined,
                faction: h && h.data ? h.data.faction : undefined,
                gender: h && h.data ? h.data.gender : undefined,
                status: h ? h.status : undefined,
                slot: h ? h.slot : undefined
            })) : null,
            isDualHeroMode: p.isDualHeroMode || false,
            stats: {
                kills: p.killCount || 0,
                damageDealt: p.damageDealt || 0,
                cardsUsed: p.cardsUsedThisTurn || 0,
                cardsDrawn: 0,
                healsGiven: 0
            }
        }));
        gameEndResult.players = playerResults;
        gameEndResult.gameMode = e.gameMode;
        gameEndResult.turnCount = e.turnCount;
        e.cancelAllInteractions?.('game_end');
        e.emit('game_end', gameEndResult);
    }

    /**
     * 击败奖励辅助方法（官方第4步）
     * 提取原因：击败奖励是独立职责，从 processPlayerDeath 提取使主流程更清晰（硬性规则 3：责权区分明确）
     * 统一入口：摸牌走 drawCardsAsync（P5 硬约束）
     */
    async _executeKillReward(player, killer) {
        const e = this.engine;
        if (!killer || killer === player || killer.isDead) return;

        // 1. 身份场击败奖励
        if (e.gameMode === 'identity') {
            if (player.role === 'rebel') {
                e.log(`${e.getPlayerLogName(player)} 是反贼，${e.getPlayerLogName(killer)} 获得3张牌`, 'system');
                await e.drawCardsAsync(killer, 3, {
                    phase: 'reward',
                    reason: 'kill_rebel'
                });
                // 注：drawCardsAsync 内部已 emit('card_draw')
            }

            if (player.role === 'loyalist' && killer.role === 'lord') {
                // 第 36 批修复（2026-07-10）：
                //   1. 添加弃牌清单日志（符合"多目标卡牌日志必须包含完整目标对象"规范）
                //   2. 手牌走 loseCardsFromHandAsync 统一入口（触发完整时点，如 afterCardDiscarded/落英）
                //   3. 日志在弃置之前输出（保证 afterCardDiscarded 时点触发的日志在弃牌日志之后）
                const handCardsToDiscard = [...killer.handCards];
                const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
                const equipCardsToDiscard = [];
                for (const slot of equipSlots) {
                    const equip = killer.equipments[slot];
                    if (equip) {
                        equipCardsToDiscard.push({ card: equip, slot });
                    }
                }

                const allCardsToDiscard = [...handCardsToDiscard, ...equipCardsToDiscard.map(e => e.card)];

                if (allCardsToDiscard.length > 0) {
                    const cardsDisplay = allCardsToDiscard.map(c => Utils.formatCard(c)).join('、');
                    e.log(`${e.getPlayerLogName(killer)} 杀死了忠臣${e.getPlayerLogName(player)}，弃置所有牌：${cardsDisplay}`, 'system');
                } else {
                    e.log(`${e.getPlayerLogName(killer)} 杀死了忠臣${e.getPlayerLogName(player)}，弃置所有牌！`, 'system');
                }

                // 手牌走统一入口 loseCardsFromHandAsync
                if (handCardsToDiscard.length > 0) {
                    await e.loseCardsFromHandAsync(killer, handCardsToDiscard, {
                        reason: 'lord_kill_loyalist',
                        destination: 'discard',
                        silentLog: true
                    });
                }

                // 装备走 discardCard
                const discardedCards = handCardsToDiscard.map(c => ({ ...c, zone: 'hand' }));
                for (const { card, slot } of equipCardsToDiscard) {
                    discardedCards.push({ ...card, zone: 'equip', slot });
                    await e.discardCard(killer, card, { from: 'equip', silentLog: true });
                }

                e.emit('player_discard', {
                    playerId: killer.id,
                    cards: discardedCards
                });
            }
        }
        // 2. 2v2场击败奖励
        else if (e.gameMode === '2v2') {
            const deadTeam = player.team;
            if (deadTeam) {
                const teammates = e.players.filter(p => !p.isDead && p.team === deadTeam && p.id !== player.id);
                for (const teammate of teammates) {
                    e.log(`${e.getPlayerLogName(teammate)} 的队友${e.getPlayerLogName(player)}死亡，${e.getPlayerLogName(teammate)}获得1张牌`, 'system');
                    await e.drawCardsAsync(teammate, 1, {
                        phase: 'reward',
                        reason: 'teammate_death_2v2'
                    });
                    // 注：drawCardsAsync 内部已 emit('card_draw')
                }
            }
        }
        // 3. 混战模式击败奖励
        else if (e.gameMode === 'free') {
            e.log(`${e.getPlayerLogName(killer)} 杀死了${e.getPlayerLogName(player)}，获得1张牌`, 'system');
            await e.drawCardsAsync(killer, 1, {
                phase: 'reward',
                reason: 'kill_reward_free'
            });
            // 注：drawCardsAsync 内部已 emit('card_draw')
        }
    }

    // ============================================================
    // 时点分发（GameEngine.registerTimingHandler 薄委托调用）
    // ============================================================

    /**
     * onDyingAskCard 时点（2026-06-11 第 8 批补正）
     * 濒死时点中"询问救援卡牌"的统一入口
     * 挂在此时点的技能：急救 (jijiu) / 酒诗 (jiushi)
     * 注意：本时点**不处理**基础桃/酒（这些走 useCardFromHand 通用流程）
     */
    async dispatchOnDyingAskCard(context) {
        const { player, dyingTarget } = context;
        if (!player || !dyingTarget) return;
        if (this.engine.skillRegistry && typeof this.engine.skillRegistry.dispatchTiming === 'function') {
            await this.engine.skillRegistry.dispatchTiming('onDyingAskCard', context, player);
        }
    }

    /**
     * onDyingAskSpecialty 时点（2026-06-11 第 8 批补正）
     * 濒死时点中"询问特殊技能"的统一入口
     * 挂在此时点的技能：涅槃 (niepan) / 未来其他濒死特殊技能
     */
    async dispatchOnDyingAskSpecialty(context) {
        const { player, dyingTarget } = context;
        if (!player || !dyingTarget) return;
        if (this.engine.skillRegistry && typeof this.engine.skillRegistry.dispatchTiming === 'function') {
            await this.engine.skillRegistry.dispatchTiming('onDyingAskSpecialty', context, player);
        }
    }

    // 注：原 dispatchOnDeath 方法已删除（2026-07-25 死代码清理）
    //   原因：processPlayerDeath 步骤 6 已改用 e.triggerTiming('onDeath', ...) 统一入口，
    //         由 triggerTiming 阶段2 按座次逆时针遍历所有玩家，dispatchOnDeath 不再被生产代码调用。
    //   语义等价：triggerTiming('onDeath', ctx, { includeDead: true, skipPredicate: (p) => p.id !== player.id && p.isDead })
    //   覆盖原 dispatchOnDeath 的所有功能（含座次遍历 + 包含死亡者 + 跳过其他已死亡者）。
}
