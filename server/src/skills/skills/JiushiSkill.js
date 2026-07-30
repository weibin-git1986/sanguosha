/**
 * JiushiSkill - 酒诗（曹植）
 *
 * 技能描述：当你需要使用【酒】时，若你是正面朝上，你可以翻面视为使用一张【酒】；
 *          当你受到伤害后，若武将牌背面朝上，你可以将武将牌翻面。
 * 技能类型：主动技 + 视为使用卡 + 受伤后触发
 * 触发时点：
 *   1. onDyingAskCard（濒死救援卡时点）— 濒死自救：翻面视为酒，回 1 点血
 *   2. onActivateSkill（主动发动时点）— 出牌阶段主动使用：翻面视为酒，下一张杀伤害+1
 *   3. afterDamage（受到伤害后时点）— 受伤翻回正面：背面朝上时翻回正面
 *
 * 官方规则对齐（[三国杀规则审核与测试案例.md:604-605]）：
 * - "当你需要使用【酒】时，若武将牌正面朝上，可以将武将牌翻面，视为使用一张【酒】"
 * - "当你受到伤害后，若武将牌背面朝上，可以将武将牌翻面"（受伤后翻回正面，不限次）
 * - 翻面：正面朝上(flipped=false) → 背面朝上(flipped=true)
 * - 视为使用一张【酒】→ jiuUsedPlayers.add(player.id, true)
 * - 不需要手牌
 * - 限一次/回合（TurnManager.SKILL_LIMITS['jiushi'] = { limit: 1, scope: 'turn' }）
 *   注意：限次仅约束"视为使用酒"（onDyingAskCard/onActivateSkill），
 *         "受伤翻回正面"（afterDamage）不限次，每次受伤均可触发
 *
 * 三种使用场景：
 *   1. 濒死自救（onDyingAskCard）：hp<=0 时翻面视为酒自救，回 1 点血
 *   2. 出牌阶段主动使用（onActivateSkill）：翻面视为酒，下一张杀伤害+1
 *   3. 受伤翻回正面（afterDamage）：背面朝上时受到伤害，翻回正面（不视为使用酒，不限次）
 *
 * 限制（项目硬约束）：
 * - "视为使用酒"：武将牌必须正面朝上（flipped === false）才能翻面，限一次/回合
 * - "受伤翻回正面"：武将牌必须背面朝上（flipped === true）才能翻回正面，不限次
 *
 * Bug 修复（2026-06-28）：
 * - 之前缺少 onActivateSkill 方法，联机模式下主动使用酒诗后没有翻面和喝酒效果
 * - 根因：客户端 broadcastAction 发送 useSkill 请求 → 服务端 activateSkill →
 *   triggerTiming('onActivateSkill') → JiushiSkill 没有订阅此时点，没有任何处理
 * - 修复方案 B（用户决定走 useCard 完整流程，与武圣/龙胆一致）：
 *   添加 onActivateSkill 方法，翻面后构造虚拟酒牌，调用 useCard 走完整"使用酒"流程
 *   复用 executeJiu 核心逻辑 + 触发 beforeUseCard/afterUseCard 时点 + card_played/card_use 事件
 *
 * Bug 修复（2026-07-23）：
 * - 之前缺少 onAfterDamage 方法，联机模式下酒诗翻面状态受伤时没有翻回正面
 * - 根因：服务端 JiushiSkill 未订阅 afterDamage 时点，仅客户端 Player.js 有单机逻辑
 * - 修复：添加 onAfterDamage 方法，走 FlipStateSystem.unflipPlayerAsync 统一入口
 *
 * AI 决策（用户决定 2026-06-11）：
 * - 濒死目标是自己 + 正面朝上 + 本回合未用过酒 → 发动
 * - 不发动条件：已翻面 / 濒死目标不是自己 / 本回合已用过酒
 * - 受伤翻回正面：背面朝上时自动发动（翻回正面总是有益）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { VIRTUAL_CARDS } from '../../config/network_protocol.js';

export class JiushiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onDyingAskCard', 'onActivateSkill', 'afterDamage']  // 濒死救援 + 主动发动 + 受伤翻回正面
        }, engine);
    }

    /**
     * 暗将状态下允许时点触发（2026-07-25 架构修复）
     * 酒诗亮将时机=濒死自救/受伤翻回正面时询问发动（onDyingAskCard/onAfterDamage 内部 checkAndRevealForSkill 亮将）
     * 重写返回 true，让 _collectTimingCandidates 的 isHidden 守卫放行
     * 注意：onActivateSkill 时点由玩家主动点击发动，亮将由 activateSkill 入口统一处理，不依赖此钩子
     */
    shouldDispatchWhenHidden() {
        return true;
    }

    /**
     * 濒死救援卡时点：酒诗发动逻辑
     *
     * GameEngine.rescueDyingAsync 在濒死时路由调用：
     *   await this.triggerTiming('onDyingAskCard', { player, currentPlayer, dyingTarget, isSelf, isNotPlayerTurn })
     *
     * 修复（2026-07-21 B2）：对齐转化技统一模式，走 useCard 完整流程
     *   原实现：手动 flipped + jiuUsedPlayers.set + emit + healAsync
     *     缺失 beforeUseCard/afterUseCard 时点、card_played/card_use 事件、useAs 转换日志
     *   修复：翻面 → 构造虚拟酒牌 → useCard 走完整"使用酒"流程 → 手动 healAsync 回血
     *     - useCard 内部完成：beforeUseCard → executeCardEffect('jiu') → executeJiu（设置 jiuUsedPlayers）
     *       → card_played/card_use 事件 → afterUseCard
     *     - useCard 不回血（executeJiu 只设置 jiuUsedPlayers），需手动调 healAsync
     *     - 与 onActivateSkill 流程一致，区别仅在于濒死自救需额外回血
     *
     * @param {object} ctx - 激活上下文
     *   - player: 发动技能的玩家
     *   - currentPlayer: 当前回合玩家
     *   - dyingTarget: 濒死角色
     *   - isSelf: 发动者是否是濒死角色
     * @param {Player} player - 发动技能的玩家
     */
    async onDyingAskCard(ctx, player) {
        const e = this.engine;
        const currentPlayer = ctx.currentPlayer || e.getCurrentPlayer();
        const dyingTarget = ctx.dyingTarget || ctx.target;

        if (!dyingTarget || dyingTarget.isDead || dyingTarget.hp > 0) {
            return; // 濒死已解除
        }

        // 1. 限制：仅限濒死目标自己（酒诗只能自救）
        const isSelf = player.id === dyingTarget.id;
        if (!isSelf) return;

        // 2. 限制：武将牌必须正面朝上（flipped === false）才能翻面
        if (player.flipped) return;

        // 3. 限次检查：本回合未用过酒
        if (e.jiuUsedPlayers?.get?.(player.id)) return;

        // 4. 暗双将亮将
        e.checkAndRevealForSkill(player, '酒诗');

        // 5. 询问发动
        // 修复（2026-07-21 Bug 11 P2）：传 sourcePlayerId + extraEmitData.dyingPlayerId
        //   让 askSkillUse 自动注入 context.dyingTarget，aiShouldActivate 只读不补
        const useJiushi = await e.askSkillUse(player, {
            responseType: 'jiushi',
            skillName: '酒诗',
            reason: `你濒死且武将牌正面朝上，是否发动【酒诗】翻面视为使用【酒】？`,
            sourcePlayerId: dyingTarget.id,
            extraEmitData: { dyingPlayerId: dyingTarget.id }
        });
        if (!useJiushi) return;

        // 6. 翻面（flipped false → true，正面朝上 → 背面朝上）
        // 修复（2026-07-27 Bug4）：原直接操作 player.flipped 绕过 FlipStateSystem 统一入口，
        //   违反"让入口尽量统一"硬约束；且不触发 beforeFlip/afterFlip 时点。
        //   改为调 flipPlayerAsync（与 onAfterDamage 的 unflipPlayerAsync 对称）
        await e.flipStateSystem.flipPlayerAsync(player, {
            reason: 'jiushi_dying',
            skill: 'jiushi'
        });

        // P1-5 修复（2026-07-22）：补充技能激活日志
        // 原问题：useCard 虚拟酒牌分支（card.key='jiu' 且无 useAs）不进入转化日志块（L1718 条件 false），
        //   且 onDyingAskCard 不走 activateSkill 框架，导致"发动【酒诗】"日志完全缺失。
        // 按项目约定（GameEngine.activateSkill L4080：技能激活日志由技能类自行输出）补齐。
        e.log(`${e.getPlayerLogName(player)} 发动【酒诗】，翻面视为使用【酒】（濒死自救）`, 'skill', {
            playerId: player.id,
            skillId: 'jiushi'
        });

        // 7. 构造虚拟酒牌（基于 VIRTUAL_CARDS.jiu 协议，与 onActivateSkill 一致）
        const virtualJiu = this._createVirtualJiuCard(player);

        // 8. 走 useCard 统一入口（与 onActivateSkill 一致）
        //    useCard 内部完成：beforeUseCard → executeCardEffect('jiu') → executeJiu（设置 jiuUsedPlayers）
        //      → card_played/card_use 事件 → afterUseCard
        //    useCard 转化分支输出"发动【酒诗】，将XX当【酒】使用"日志 + emit skill_activated
        //    注意：useCard 不回血（executeJiu 只设置 jiuUsedPlayers），需手动调 healAsync
        // 修复（2026-07-21 Bug 3）：传 isDying: true 让 executeJiu 不产生攻击 buff
        //   自救酒只回血不增伤，不应 set jiuBuffPlayers（否则玩家自救后出杀会误消耗 buff）。
        // 修复（2026-07-22 B01）：增加 skipPhaseCheck: true
        //   根因：酒诗是濒死时点触发的自救技，与是否本人回合无关。但 useCard 内部调 canUseCard
        //   时默认执行回合检查（player.id !== currentPlayer.id 时拒绝"不是你的回合"），
        //   导致酒诗在其他玩家回合的濒死救援被拦截。
        //   修复：透传 skipPhaseCheck: true 跳过回合检查（与 JijiuSkill.onDyingAskCard L195 一致）。
        const useResult = await e.useCard(player.id, virtualJiu.id, [], {
            virtualCard: virtualJiu,
            convertedBy: 'jiushi',
            actionType: 'use',
            isDying: true,
            skipPhaseCheck: true
        });

        if (useResult && useResult.success === false) {
            // useCard 失败（如 beforeUseCard 被取消），回滚翻面
            // 修复（2026-07-27 Bug4）：走 unflipPlayerAsync 统一入口回滚翻面
            await e.flipStateSystem.unflipPlayerAsync(player, {
                reason: 'jiushi_dying_rollback',
                skill: 'jiushi'
            });
            e.log(`${e.getPlayerLogName(player)} 发动【酒诗】失败：${useResult.error || '使用酒流程被取消'}`, 'skill');
            return;
        }

        // 9. emit skill_activated（与 onActivateSkill 通过 ctx.result 触发的格式一致）
        //    onDyingAskCard 不走 activateSkill 框架，需手动 emit 供客户端显示技能动画
        //    useCard 虚拟牌分支不触发转化分支（virtualCard.key==='jiu'，无 useAs），
        //    所以 skill_activated 不会由 useCard 自动 emit，必须在此手动补齐
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jiushi',
            skillName: '酒诗',
            targets: [],
            result: {
                success: true,
                triggered: true,
                isConvert: true,
                convertedTo: 'jiu',
                usedAsJiu: true,
                virtualCardId: virtualJiu.id,
                message: '酒诗：翻面视为使用酒'
            }
        });

        // 10. emit jiu_used（酒诗独有事件：客户端同步 jiuActive 喝酒效果）
        e.emit('jiu_used', { playerId: player.id, fromSkill: 'jiushi' });

        // 11. 回复濒死目标 1 点体力（useCard 不回血，需手动调 healAsync）
        //     isDying: true 让 healAsync 按"应急救濒死"模式回血（不按 maxHp 截断到 0）
        await e.healSystem.healAsync(dyingTarget, player, 1, {
            reason: 'jiushi',
            skill: 'jiushi',
            isDying: true,
            isVirtual: true
        });

        // 12. afterFlip 时点已由 FlipStateSystem.flipPlayerAsync 内部触发（无需重复触发 afterFlipOrChain）
        //    修复（2026-07-27 Bug4）：原手动翻面后触发 afterFlipOrChain，改走 FlipStateSystem 后
        //    系统内部自动触发 afterFlip（新时点），不再需要冗余的 afterFlipOrChain（旧时点）

        // 13. 记录技能使用（限一次/回合）
        const limit = e.getSkillLimit('jiushi');
        if (limit) {
            e.recordSkillUsed(player.id, 'jiushi', limit.scope);
        }
    }

    /**
     * 主动发动时点：出牌阶段主动使用酒诗
     *
     * GameEngine.activateSkill 在玩家点击"发动酒诗"按钮后路由调用：
     *   await this.triggerTiming('onActivateSkill', { player, skillId, targets, additionalData, ... })
     *
     * 方案 B（2026-06-28，用户决定走 useCard 完整流程，与武圣/龙胆一致）：
     *   1. 守卫：仅处理 jiushi
     *   2. 守卫：武将牌正面朝上（flipped === false）
     *   3. 守卫：本回合未用过酒（jiuUsedPlayers）
     *   4. 翻面（flipped false → true）
     *   5. 构造虚拟酒牌（基于 VIRTUAL_CARDS.jiu 协议，避免硬编码）
     *   6. 调用 e.useCard(..., { virtualCard, convertedBy: 'jiushi' }) 走完整使用酒流程：
     *      - beforeUseCard 时点
     *      - executeCardEffect('jiu') → executeJiu(player) 复用核心逻辑（jiuUsedPlayers.set + log）
     *      - card_played / card_use 事件
     *      - afterUseCard 时点
     *   7. emit player_flip + jiu_used（酒诗独有事件，客户端同步翻面+喝酒效果）
     *   8. 触发 afterFlipOrChain 时点
     *   9. 设置 ctx.result
     *
     * 注意：主动使用酒诗不回血（只是增加下一张杀的伤害），
     *       濒死自救才回血（走 onDyingAskCard 时点）。
     *
     * @param {object} ctx - 激活上下文 { player, skillId, targets, additionalData, ... }
     * @param {Player} player - 发动技能的玩家
     */
    async onActivateSkill(ctx, player) {
        // 1. 仅处理酒诗
        if (ctx.skillId !== 'jiushi') return;

        const e = this.engine;

        // 2. 限制：武将牌必须正面朝上（flipped === false）才能翻面
        if (player.flipped) {
            ctx.cancelled = true;
            ctx.cancelReason = 'already_flipped';
            e.log(`${e.getPlayerLogName(player)} 武将牌已翻面，无法发动【酒诗】`, 'skill');
            return;
        }

        // 3. 限制：本回合未用过酒
        if (e.jiuUsedPlayers?.get?.(player.id)) {
            ctx.cancelled = true;
            ctx.cancelReason = 'jiu_used_this_turn';
            e.log(`${e.getPlayerLogName(player)} 本回合已用过酒，无法发动【酒诗】`, 'skill');
            return;
        }

        // 4. 翻面（flipped false → true，正面朝上 → 背面朝上）
        // 修复（2026-07-27 Bug4）：原直接操作 player.flipped 绕过 FlipStateSystem 统一入口，
        //   改为调 flipPlayerAsync（与 onDyingAskCard 一致）
        await e.flipStateSystem.flipPlayerAsync(player, {
            reason: 'jiushi_activate',
            skill: 'jiushi'
        });

        // P1-5 修复（2026-07-22）：补充技能激活日志
        // 与 onDyingAskCard 一致，按项目约定由技能类自行输出激活日志。
        e.log(`${e.getPlayerLogName(player)} 发动【酒诗】，翻面视为使用【酒】`, 'skill', {
            playerId: player.id,
            skillId: 'jiushi'
        });

        // 5. 构造虚拟酒牌（基于 VIRTUAL_CARDS.jiu 协议，与 shared/network_protocol.js 统一）
        //    虚拟牌不消耗手牌，但走 useCard 完整流程（与武圣/龙胆"实牌转换"模式统一）
        const virtualJiu = this._createVirtualJiuCard(player);

        // 6. 调用 useCard 走完整"使用酒"流程：
        //    useCard 虚拟牌分支 → executeCardEffect('jiu') → executeJiu(player)
        //    executeJiu 内部完成 jiuUsedPlayers.set + log "使用了【酒】"
        //    useCard 还会触发 beforeUseCard/afterUseCard 时点 + card_played/card_use 事件
        const useResult = await e.useCard(player.id, virtualJiu.id, [], {
            virtualCard: virtualJiu,
            convertedBy: 'jiushi',
            actionType: 'use'
        });

        if (useResult && useResult.success === false) {
            // useCard 失败（如 beforeUseCard 被取消），回滚翻面
            // 修复（2026-07-27 Bug4）：走 unflipPlayerAsync 统一入口回滚翻面
            await e.flipStateSystem.unflipPlayerAsync(player, {
                reason: 'jiushi_activate_rollback',
                skill: 'jiushi'
            });
            ctx.cancelled = true;
            ctx.cancelReason = useResult.error || 'use_card_failed';
            e.log(`${e.getPlayerLogName(player)} 发动【酒诗】失败：${useResult.error || '使用酒流程被取消'}`, 'skill');
            return;
        }

        // 7. emit jiu_used（酒诗独有事件：客户端同步 jiuActive 喝酒效果）
        //    useCard 已 emit card_played/card_use，但不 emit jiu_used，需补齐
        e.emit('jiu_used', { playerId: player.id, fromSkill: 'jiushi' });

        // 8. afterFlip 时点已由 FlipStateSystem.flipPlayerAsync 内部触发（无需重复触发 afterFlipOrChain）
        //    修复（2026-07-27 Bug4）：与 onDyingAskCard 一致，移除冗余的 afterFlipOrChain 触发

        // 9. 设置 ctx.result（activateSkill 会根据 result 记录技能使用 + emit skill_activated）
        ctx.result = {
            success: true,
            triggered: true,
            isConvert: true,
            convertedTo: 'jiu',
            usedAsJiu: true,
            virtualCardId: virtualJiu.id,
            message: '酒诗：翻面视为使用酒'
        };
    }

    /**
     * 受到伤害后时点：酒诗翻回正面逻辑
     *
     * 官方规则：当你受到伤害后，若武将牌背面朝上，可以将武将牌翻面（翻回正面）
     * - 不视为使用酒（不设置 jiuUsedPlayers）
     * - 不限次（每次受伤均可触发，与"视为使用酒"的限一次/回合独立）
     * - 走 FlipStateSystem.unflipPlayerAsync 统一入口（符合硬性规则"让入口尽量统一"）
     *
     * 官方规则严格对齐（2026-07-24 用户硬约束）：
     * - "受伤后翻回正面"必须要求曹植在受到伤害时武将牌是背面朝上的
     * - 若曹植正面朝上时受到伤害→濒死→酒诗翻面自救（onDyingAskCard 将 flipped 设为 true），
     *   此时同一次伤害的 afterDamage 不应触发"翻回正面"，否则刚翻面就立即被翻回，逻辑矛盾
     * - 守卫：必须同时满足 ctx.wasFlippedBeforeDamage === true（受伤前已是背面）和 player.flipped（当前仍背面）
     *
     * @param {object} ctx - afterDamage 上下文 { target, source, amount, type, wasFlippedBeforeDamage, ... }
     * @param {Player} player - 受到伤害的玩家（target）
     */
    async onAfterDamage(ctx, player) {
        const e = this.engine;

        // 架构修复（P1）：triggerTiming 阶段2 按座次遍历所有玩家
        // 酒诗只对"受到伤害的 target"生效，非 target 玩家的酒诗实例直接跳过
        if (!this.isOwnedBy(ctx.target)) return;

        // 1. 守卫：受伤前武将牌必须背面朝上（官方规则：受到伤害时背面朝上才可翻回正面）
        //    ctx.wasFlippedBeforeDamage 由 DamageSystem 在受伤前记录，避免酒诗濒死自救翻面后被同一次伤害错误翻回
        if (!ctx.wasFlippedBeforeDamage) return;

        // 2. 守卫：当前武将牌仍背面朝上（防御性检查，正常情况下 wasFlippedBeforeDamage=true 时 flipped 也为 true）
        if (!player.flipped) return;

        // 3. 守卫：玩家已死亡则跳过
        if (player.isDead) return;

        // 4. 暗双将亮将
        e.checkAndRevealForSkill(player, '酒诗');

        // 5. 询问发动（"可以"=可选，AI 自动发动）
        let useJiushi = false;
        if (player.isAI) {
            // AI 决策：背面朝上时受伤，翻回正面总是有益的
            useJiushi = true;
        } else {
            useJiushi = await e.askSkillUse(player, {
                responseType: 'jiushi',
                skillName: '酒诗',
                reason: `你受到伤害后武将牌背面朝上，是否发动【酒诗】将武将牌翻回正面？`,
                sourcePlayerId: ctx.source?.id
            });
        }
        if (!useJiushi) return;

        // 5. 翻回正面（走 FlipStateSystem 统一入口，不手动 set flipped）
        await e.flipStateSystem.unflipPlayerAsync(player, {
            reason: 'jiushi_damage',
            skill: 'jiushi',
            source: ctx.source
        });

        // 6. 输出技能激活日志
        e.log(`${e.getPlayerLogName(player)} 发动【酒诗】，将武将牌翻回正面`, 'skill', {
            playerId: player.id,
            skillId: 'jiushi'
        });

        // 7. emit skill_activated（供客户端显示技能动画）
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jiushi',
            skillName: '酒诗',
            targets: [],
            result: {
                success: true,
                triggered: true,
                message: '酒诗：受伤后翻回正面'
            }
        });

        // 注意：不调用 recordSkillUsed，"受伤翻回正面"不限次
        // 注意：不设置 jiuUsedPlayers，"受伤翻回正面"不视为使用酒
    }

    /**
     * 构造虚拟酒牌（基于 VIRTUAL_CARDS.jiu 协议）
     * 虚拟牌不消耗手牌，但具备酒牌的全部属性，供 useCard 走完整流程使用
     *
     * @param {Player} player - 发动技能的玩家
     * @returns {object} 虚拟酒牌对象
     */
    _createVirtualJiuCard(player) {
        const proto = VIRTUAL_CARDS.jiu;
        const virtualId = `virtual_jiu_${player.id}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
        // 修复（2026-07-28）：color 改为 null（虚拟牌无源牌 → 无色），与离间虚拟决斗对齐
        //   原硬编码 color:'black' 违反"虚拟牌应表示无色"的架构一致性
        //   酒是基本牌，帷幕/仁王盾/藤甲等颜色过滤技能都不适用于酒，故无功能性影响
        return {
            id: virtualId,
            key: proto.key,                    // 'jiu'
            name: proto.name,                  // '酒'
            type: 'basic',                     // 基本牌
            usageType: 'self',                 // 自己使用
            needTarget: false,                 // 不需要目标
            suit: null,                        // 虚拟牌无花色来源 → null
            rank: null,                        // 虚拟牌无点数的来源 → null
            color: null,                       // 虚拟牌无颜色来源 → null（无色）
            isVirtual: true,                   // 标记为虚拟牌
            fromSkill: 'jiushi',               // 来源技能
            element: proto.element || 'normal',
            description: proto.description,
            // toJSON 供 emit 事件序列化使用
            toJSON() {
                return {
                    id: this.id,
                    key: this.key,
                    name: this.name,
                    type: this.type,
                    usageType: this.usageType,
                    suit: this.suit,
                    rank: this.rank,
                    color: this.color,
                    isVirtual: true,
                    fromSkill: 'jiushi',
                    element: this.element,
                    description: this.description
                };
            }
        };
    }

    /**
     * AI 决策（用户决定 2026-06-11）：
     * - 濒死目标是自己 + 正面朝上 + 本回合未用过酒 → 发动
     */
    aiShouldActivate(player, context, gameState) {
        const e = this.engine;
        // 修复（2026-07-21 Bug 11 P2）：直接读 context.dyingTarget（askSkillUse 已统一注入）
        //   原实现：`context?.dyingTarget || context?.source` 兼容读取（hack）
        //   修复：onDyingAskCard 调 askSkillUse 时已传 extraEmitData.dyingPlayerId，
        //     askSkillUse 自动解析注入 context.dyingTarget，技能类只读不补
        const dyingTarget = context?.dyingTarget;

        // 1. 濒死目标检查
        if (!dyingTarget || dyingTarget.isDead || dyingTarget.hp > 0) {
            return { activate: false, reason: 'no_dying_target' };
        }

        // 2. 仅限自救
        if (dyingTarget.id !== player.id) {
            return { activate: false, reason: 'not_self_rescue' };
        }

        // 3. 武将牌必须正面朝上（未翻面）
        if (player.flipped) {
            return { activate: false, reason: 'already_flipped' };
        }

        // 4. 本回合未用过酒
        if (e.jiuUsedPlayers?.get?.(player.id)) {
            return { activate: false, reason: 'jiu_used_this_turn' };
        }

        return { activate: true, reason: 'self_rescue_via_jiushi' };
    }

    // ============ 转化协议 4 接口（修复 B1+D4：消除 5 处 isConvert 定义不一致） ============
    // 酒诗是"无源牌虚拟牌"转化技：不消耗手牌，翻面视为使用一张酒
    // 与武圣/龙胆（消耗手牌转化）不同，canConvert 返回 false、getConvertibleCards 返回 []
    // 仅用 isConvert=true 标记身份，让 SkillRegistry 数据驱动路径能识别酒诗为转化技

    /** 标记为转化类技能（覆盖 BaseSkill 默认 false） */
    get isConvert() { return true; }

    /**
     * 酒诗不消耗手牌（无源牌），不支持"将某张牌转化为酒"
     * 仅在 onDyingAskCard/onActivateSkill 时点通过 _createVirtualJiuCard 构造虚拟酒
     * @returns {boolean} 始终 false（不接受外部卡牌转化请求）
     */
    canConvert(cardOrCards, player) {
        return false;
    }

    /**
     * 无可转化卡牌（酒诗不消耗手牌）
     * @returns {Array} 空数组
     */
    getConvertibleCards(player) {
        return [];
    }

    /**
     * 转化目标卡牌 key
     * @returns {string} 'jiu'
     */
    getConvertTo() {
        return 'jiu';
    }
}

/**
 * 酒诗技能元数据
 * 与 shared/skills.js 中的 jiushi 元数据完全一致
 */
export const JIUSHI_META = {
    id: 'jiushi',
    name: '酒诗',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'dying_self',
    triggers: ['onDyingAskCard', 'onActivateSkill', 'afterDamage'],  // 濒死救援 + 主动发动 + 受伤翻回正面
    revealBehavior: 'prompt',
    isConvert: true,            // 视为使用酒
    convertTo: 'jiu',           // 转换目标：酒
    convertFilter: 'unflipped', // 转换条件：武将牌正面朝上（未翻面）
    isLordSkill: false,
    description: '当你需要使用【酒】时，若你是正面朝上，你可以翻面视为使用一张【酒】；当你受到伤害后，若武将牌背面朝上，你可以将武将牌翻面。'
};
