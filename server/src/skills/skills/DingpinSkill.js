/**
 * DingpinSkill - 陈群【定品】
 *
 * 官方规则（v2 报告 107 行 + 完整规则 221 行 + 规则审核案例 638-660 行）：
 *   出牌阶段，你可以弃置一张与你本回合使用或弃置的牌类别均不同的手牌，
 *   然后令一名已受伤的角色进行一次判定，若结果为黑色，该角色摸X张牌
 *   (X为该角色已损失的体力值)，然后你本回合不能再对其发动定品；
 *   若结果为红色，你将武将牌翻面。
 *
 * 时点：phaseUse（出牌阶段内通用接口，第 10 批新建）
 *
 * 旧实现 v2 报告 5 个 P0/P1 bug 修复（2026-06-11）：
 *   1. 【P0】旧实现未检查"target 必须是已受伤角色"（hp < maxHp）— 修复
 *   2. 【P0】旧实现未检查"弃置的牌类别与本回合使用/弃置的牌类别均不同" — 修复
 *   3. 【P0】旧实现 push 到 dingpinUsedOnTargets 但使用前未检查 — 修复
 *   4. 【P0】旧实现无弃牌类别追踪（usedCategories）— 修复
 *   5. 【状态】旧实现 player.flipped = !player.flipped 走裸字段 — 改系统化
 *      改为调 FlipStateSystem.toggleFlipAsync（toggle 是官方规则"翻面"语义，详见流程细则:229）
 *      注意：v2 报告原评"toggle 错"是误判（按官方三国杀游戏行为，酒诗/放逐/定品都是 toggle）
 *
 * 状态管理（player.markers.dingpin 嵌套对象）：
 *   - usedCategories: Set<string>    本回合已使用/弃置的牌类别（'basic'/'equip'/'trick'/'delayTrick'）
 *   - usedOnTargets: Set<string>     本回合已对哪个 target 发动过
 *
 *   注：类别追踪范围"本回合使用或弃置的牌类别"包含：
 *      - useCard 路径：executeUseCard 中的所有 use* 方法
 *      - 弃牌路径：loseCardsFromHandAsync + 主动弃置
 *      - 当前追踪通过 GameEngine.recordCardCategoryUsed() 接口（计划中，P2 任务）
 *   本次实现：onActivateSkill 入口处从 player.markers.dingpin.usedCategories 读取（如未设置则空）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md 记录 11.1）：
 *   - 客户端无定品 doExecute 实现
 *   - 客户端 trigger 已是 'phaseUse'（对齐）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

export const DINGPIN_META = {
    id: 'dingpin',
    name: '定品',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    // 修复（2026-07-14）：原用 turnEndAfter（回合结束）清理，但定品效果描述是"出牌阶段"，
    //   标志生存期应与效果描述一致：出牌阶段开始时初始化 + 出牌阶段结束时重置
    //   改用 playPhaseBegin（出牌阶段开始）+ playAfter（出牌阶段结束）时点
    triggers: ['onActivateSkill', 'playPhaseBegin', 'playAfter'],
    revealBehavior: 'prompt',
    maxUses: 0,  // 出牌阶段不限次
    needTarget: true,
    // 修复（2026-07-14，Bug D）：原 ALLY 与技能实际行为不一致
    //   定品可对任意已受伤角色发动（含敌人），不限于友军
    targetType: 'ANY',
    heroId: 'chenqun',
    description: '出牌阶段，你可以弃置一张与你本回合使用或弃置的牌类别均不同的手牌，然后令一名已受伤的角色进行一次判定，若结果为黑色，该角色摸X张牌(X为该角色已损失的体力值)，然后你本回合不能再对其发动定品；若结果为红色，你将武将牌翻面'
};

export class DingpinSkill extends ActiveSkill {
    constructor(meta, engine) {
        super(meta, engine);
    }

    /**
     * 初始化本回合状态（出牌阶段开始时）
     * 实际上 DingpinSkill.onPhaseUse 在每次 phaseUse 时点都会被调用（出牌阶段可能多次）
     * 状态初始化在出牌阶段外的某个时点（drawPhaseBegin/turnStartOn）更合适
     * 出于最小改动考虑：在 onPhaseUse 入口处保证状态存在
     */
    _ensureTurnState(player) {
        if (!player.markers.dingpin) {
            player.markers.dingpin = {
                usedCategories: new Set(),
                usedOnTargets: new Set()
            };
            return;
        }
        // 防御性检查：子字段可能因状态同步/序列化丢失（Set 不可 JSON 序列化）
        if (!(player.markers.dingpin.usedOnTargets instanceof Set)) {
            player.markers.dingpin.usedOnTargets = new Set(
                Array.isArray(player.markers.dingpin.usedOnTargets)
                    ? player.markers.dingpin.usedOnTargets
                    : []
            );
        }
        if (!(player.markers.dingpin.usedCategories instanceof Set)) {
            player.markers.dingpin.usedCategories = new Set(
                Array.isArray(player.markers.dingpin.usedCategories)
                    ? player.markers.dingpin.usedCategories
                    : []
            );
        }
    }

    /**
     * 重置出牌阶段状态（自管入口，由 onPlayAfter 调用）
     * 修复（2026-07-14）：原方法已定义但从未被调用（迁移半成品），
     *   现通过 triggers:['playAfter'] + onPlayAfter 钩子自动触发
     *   清理 usedOnTargets / usedCategories，避免跨出牌阶段状态泄露
     */
    resetTurnState(player) {
        player.markers.dingpin = {
            usedCategories: new Set(),
            usedOnTargets: new Set()
        };
    }

    /**
     * 出牌阶段开始时：主动初始化状态
     * 修复（2026-07-14）：原 _ensureTurnState 是延迟初始化（onActivateSkill 入口时检查），
     *   按用户要求改为出牌阶段开始时主动初始化，标志生存期与效果描述一致
     * @param {object} ctx - playPhaseBegin 上下文
     * @param {Player} player - 当前回合玩家
     */
    onPlayPhaseBegin(ctx, player) {
        if (!player) return;
        // 架构修复（P2）：triggerTiming 阶段2 按座次遍历所有玩家
        // 定品只对"当前回合玩家"生效，非回合玩家的定品实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;
        this.resetTurnState(player);
    }

    /**
     * 出牌阶段结束后清理（避免跨出牌阶段状态泄露）
     * 修复（2026-07-14）：原用 turnEndAfter（回合结束），但定品效果描述是"出牌阶段"，
     *   改用 playAfter（出牌阶段结束）时点，标志生存期与效果描述一致
     * 复用已有 resetTurnState 方法，符合"不重复造轮子"原则
     * @param {object} ctx - playAfter 上下文
     * @param {Player} player - 当前回合玩家
     */
    onPlayAfter(ctx, player) {
        if (!player) return;
        // 架构修复（P2）：triggerTiming 阶段2 按座次遍历所有玩家
        // 定品只对"当前回合玩家"生效，非回合玩家的定品实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;
        this.resetTurnState(player);
    }

    /**
     * 记录本回合使用/弃置的牌类别（外部接口 — 由 useCard/discard 路径调用）
     * @param {Player} player
     * @param {string} category - 'basic' | 'equip' | 'trick' | 'delayTrick'
     */
    recordCategoryUsed(player, category) {
        if (!player.markers.dingpin) {
            player.markers.dingpin = {
                usedCategories: new Set(),
                usedOnTargets: new Set()
            };
        }
        player.markers.dingpin.usedCategories.add(category);
    }

    /**
     * 获取定品可弃置的手牌（与 usedCategories 都不同）
     * @returns {Array<Card>}
     */
    _getDiscardableCards(player) {
        const used = player.markers.dingpin?.usedCategories || new Set();
        return (player.handCards || []).filter(card => {
            const category = this._getCardCategory(card);
            return !used.has(category);
        });
    }

    _getCardCategory(card) {
        if (!card) return 'unknown';
        if (card.type === 'basic' || card.key === 'sha' || card.key === 'shan' || card.key === 'tao' || card.key === 'jiu') {
            return 'basic';
        }
        if (card.type === 'equip' || ['weapon', 'armor', 'horseMinus', 'horsePlus'].includes(card.equipSlot)) {
            return 'equip';
        }
        if (card.type === 'trick') {
            if (card.key && ['lebu', 'bingliang', 'shandian'].includes(card.key)) {
                return 'delayTrick';
            }
            return 'trick';
        }
        return 'unknown';
    }

    /**
     * 主动发动时点：定品发动逻辑
     */
    async onActivateSkill(context, player) {
        if (!player || player.isDead) return;
        this._ensureTurnState(player);

        const e = this.engine;
        const otherPlayers = e.players.filter(p => p.id !== player.id && !p.isDead);
        if (otherPlayers.length === 0) {
            context.cancelled = true;
            context.cancelReason = 'no_other_players';
            return;
        }

        // 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useSkill = true;
        if (!context.additionalData?.confirmed) {
            useSkill = await e.askSkillUse(player, 'dingpin', {
                reason: '是否发动【定品】？'
            });
        }
        if (!useSkill) {
            context.cancelled = true;
            context.cancelReason = 'player_declined';
            return;
        }

        // 过滤可弃置的手牌（与本回合已用类别都不同）
        const discardable = this._getDiscardableCards(player);
        if (discardable.length === 0) {
            if (e.log) e.log(`${player.name} 没有可弃置的手牌（与本回合已用类别都不同）`, 'system');
            context.cancelled = true;
            context.cancelReason = 'no_discardable';
            return;
        }

        // 选受伤目标（排除本回合已对其发动过定品的目标）
        const injuredTargets = otherPlayers.filter(p =>
            p.hp < p.maxHp && !player.markers.dingpin.usedOnTargets.has(p.id)
        );
        if (injuredTargets.length === 0) {
            if (e.log) e.log(`${player.name} 想发动【定品】但没有可用的已受伤角色（均已对其发动过或无人受伤）`, 'system');
            context.cancelled = true;
            context.cancelReason = 'no_injured_targets';
            return;
        }

        // P47 修复：客户端已收集目标时，直接用 ctx.targets?.[0]
        // P50 修复：验证预选目标是否在可用列表中（排除已对其发动过定品的目标）
        let target = context.targets?.[0];
        if (target && !injuredTargets.find(p => p.id === target.id)) {
            // 预选目标不可用（已对其发动过定品），清空以走 requestPlayerChoice 选其他目标
            target = null;
        }
        if (!target) {
            // 修复（2026-06-29）：requestPlayerChoice 第三参数应为 { aiChoice, emitData, parseResponse }
            // 原 reason/candidates 为顶层字段非有效选项；AI 玩家无 aiChoice 时返回 null
            const choiceResult = await e.requestPlayerChoice(player, 'dingpin_target', {
                emitData: {
                    reason: '选择定品目标（已受伤角色）',
                    availableTargets: injuredTargets.map(p => ({ id: p.id, name: p.name }))
                },
                aiChoice: () => {
                    // 修复（2026-07-14，Bug D）：复用 aiSelectTarget，消除"框架预选 vs 技能内选"双轨制
                    //   原此处按 minHp 独立选，与框架预选（_selectDefaultTarget）逻辑不一致
                    //   现统一：框架预选 + 技能内 aiChoice 都走 aiSelectTarget，保证一致
                    const picked = this.aiSelectTarget(player, injuredTargets, {}, {});
                    return { target: picked || injuredTargets[0] };
                },
                parseResponse: (resp) => {
                    if (resp.targetId) {
                        const t = injuredTargets.find(x => x.id === resp.targetId);
                        if (t) return { target: t };
                    }
                    return { fallback: true };
                }
            });
            target = choiceResult?.target;
        }
        if (!target) {
            if (e.log) e.log(`${player.name} 取消选择定品目标`, 'system');
            context.cancelled = true;
            context.cancelReason = 'no_target';
            return;
        }

        // P0 修复 #3：本回合不能再对其发动定品
        if (player.markers.dingpin.usedOnTargets.has(target.id)) {
            if (e.log) e.log(`${player.name} 本回合已对 ${target.name} 发动过定品，不能再发动`, 'system');
            context.cancelled = true;
            context.cancelReason = 'already_used_on_target';
            return;
        }

        // 选弃置的手牌
        // P47 修复：客户端已收集卡牌时，直接用 ctx.additionalData.cardIds
        let discardCard = null;
        const ctxCardIds = context.additionalData?.cardIds || (context.additionalData?.cardId ? [context.additionalData.cardId] : []);
        if (ctxCardIds.length > 0) {
            discardCard = discardable.find(c => c.id === ctxCardIds[0]);
        }
        if (!discardCard) {
            // 修复（2026-06-29）：同上，requestPlayerChoice 第三参数格式修正
            const cardChoice = await e.requestPlayerChoice(player, 'dingpin_discard', {
                emitData: {
                    reason: '选择弃置的手牌（与本回合已用类别都不同）',
                    availableCards: discardable.map(c => c.toJSON ? c.toJSON() : c)
                },
                aiChoice: () => {
                    // AI 策略：选第一张可弃牌
                    return { card: discardable[0] };
                },
                parseResponse: (resp) => {
                    if (resp.cardId) {
                        const c = discardable.find(x => x.id === resp.cardId);
                        if (c) return { card: c };
                    }
                    return { fallback: true };
                }
            });
            discardCard = (cardChoice && cardChoice.card) || discardable[0];
        }
        if (!discardCard) {
            context.cancelled = true;
            context.cancelReason = 'no_discard_card';
            return;
        }

        // 发动技能 + 弃牌
        // 第 27 批修复（2026-07-09）：
        //   1. 汇总日志含弃牌明细（原日志缺卡牌名称）
        //   2. 弃牌传 silentLog: true（汇总日志已说明，避免重复）
        //   3. 移除手动 splice 兜底（discardCard 已封装完善：自动从 handCards 移除 + 触发时点）
        e.log(`${e.getPlayerLogName(player)} 发动【定品】，弃置${Utils.formatCard(discardCard)}`, 'skill', {
            playerId: player.id,
            skill: 'dingpin'
        });

        await e.discardCard(player, discardCard, { reason: 'dingpin', silentLog: true });
        // 记录本回合已用类别
        const category = this._getCardCategory(discardCard);
        player.markers.dingpin.usedCategories.add(category);

        // 判定（target 判定）
        const dingpinJudgeCard = { name: '定品', key: 'dingpin', toJSON() { return { name: '定品', key: 'dingpin' }; } };
        const judgeCard = await e.performJudge(target, dingpinJudgeCard);
        if (!judgeCard) {
            if (e.log) e.log('牌堆为空，定品判定失败', 'system');
            context.result = { success: true, judgeFailed: true, targetId: target.id };
            return;
        }
        // 第 25 批修复（2026-07-09）：移除重复日志
        // JudgeSystem.performJudge 已输出"X 进行【定品】判定，判定牌为（花色点数）【牌名】"
        // 此处再输出"X 的判定牌为【牌名】"是重复且缺花色点数

        const suitName = judgeCard?.suit?.name || judgeCard?.suit;
        const isBlack = suitName === 'spade' || suitName === 'club';

        if (isBlack) {
            // 摸 X = 已损失体力值
            const lostHp = target.maxHp - target.hp;
            if (lostHp > 0) {
                // 第 27 批修复（2026-07-09）：移除重复摸牌日志
                // drawCardsAsync 内部已统一输出摸牌日志，技能层不应重复输出
                await e.drawCardsAsync(target, lostHp, {
                    phase: 'skill',
                    reason: 'dingpin'
                });
            }
            // 记录本回合已对 target 发动过
            player.markers.dingpin.usedOnTargets.add(target.id);

            if (e.emit) e.emit('dingpin_judged', {
                playerId: player.id,
                targetId: target.id,
                result: 'black',
                drawCount: lostHp
            });
        } else {
            // 翻面：调 FlipStateSystem（保留 toggle 语义，向后兼容）
            if (e.flipStateSystem) {
                await e.flipStateSystem.toggleFlipAsync(player, {
                    reason: 'dingpin_red',
                    source: player,
                    skill: 'dingpin'
                });
            } else {
                // 兜底：旧 toggle 语义
                player.flipped = !player.flipped;
                if (e.emit) e.emit('player_flip', { playerId: player.id, flipped: player.flipped });
                if (typeof e.triggerTiming === 'function') {
                    await e.triggerTiming('afterFlipOrChain', { affectedPlayerId: player.id });
                }
            }
            if (e.emit) e.emit('dingpin_judged', {
                playerId: player.id,
                targetId: target.id,
                result: 'red',
                flipped: player.flipped
            });
        }

        context.result = {
            success: true,
            targetId: target.id,
            judgeResult: isBlack ? 'black' : 'red'
        };
    }

    /**
     * AI 选择技能目标
     *
     * 修复（2026-07-14，Bug D）：原未重写 aiSelectTarget，框架走 _selectDefaultTarget 兜底
     *   按 targetType: ALLY 选友军，但定品的真实目标是"已受伤角色"（含敌人），导致：
     *   1. 框架预选目标（传入 ctx.targets[0]）可能与技能内 aiChoice（按 min HP）选的不一致
     *   2. 若预选目标恰好是受伤角色，技能直接用预选目标，跳过 min HP 策略
     *
     * 策略（与 onActivateSkill 内 aiChoice 一致）：选 hp 最低的已受伤角色（最大化摸牌收益）
     * 候选范围：所有已受伤角色（含敌人），不限于友军（targetType 已修正为 ANY）
     *
     * @param {Player} player - 发动者
     * @param {Player[]} candidates - 框架过滤后的候选（可能基于 targetType=ANY 的全角色）
     * @param {object} context - 决策上下文
     * @returns {Player|null} 选中的目标，null = 不选
     */
    aiSelectTarget(player, candidates, context, gameState) {
        if (!player || player.isDead) return null;
        this._ensureTurnState(player);

        const e = this.engine;
        // 自行从全场重新过滤（不依赖 candidates，确保过滤条件完整）
        // 条件：非自己 + 存活 + 已受伤（hp < maxHp）+ 本回合未对其发动过定品
        const injuredTargets = (e?.players || []).filter(p =>
            p.id !== player.id && !p.isDead && p.hp < p.maxHp &&
            !player.markers.dingpin.usedOnTargets.has(p.id)
        );
        if (injuredTargets.length === 0) return null;

        // 选 hp 最低者（最大化摸牌收益：已损失体力值越大摸得越多）
        const minHp = Math.min(...injuredTargets.map(p => p.hp));
        const picked = injuredTargets.find(p => p.hp === minHp);
        return picked || injuredTargets[0];
    }

    /**
     * AI 决策
     */
    aiShouldActivate(player, context = {}) {
        if (!player || player.isDead) {
            return { activate: false, reason: 'dead_player' };
        }
        this._ensureTurnState(player);

        const e = this.engine;
        const injuredTargets = (e?.players || []).filter(p =>
            p.id !== player.id && !p.isDead && p.hp < p.maxHp
        );
        if (injuredTargets.length === 0) {
            return { activate: false, reason: 'no_injured_target' };
        }

        const discardable = this._getDiscardableCards(player);
        if (discardable.length === 0) {
            return { activate: false, reason: 'no_discardable_card' };
        }

        // 过滤已发动过的 target
        const validTargets = injuredTargets.filter(t =>
            !player.markers.dingpin.usedOnTargets.has(t.id)
        );
        if (validTargets.length === 0) {
            return { activate: false, reason: 'all_targets_used' };
        }

        // 倾向发动（避免无谓丢弃手牌：只在有"高价值"目标时发动）
        const maxLostHp = Math.max(...validTargets.map(t => t.maxHp - t.hp));
        if (maxLostHp < 1) {
            return { activate: false, reason: 'no_target_lost_hp' };
        }

        return {
            activate: true,
            reason: 'has_valid_target',
            targetId: validTargets[0]?.id,
            cardId: discardable[0]?.id
        };
    }
}
