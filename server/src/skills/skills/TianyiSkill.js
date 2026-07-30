/**
 * TianyiSkill - 天义（太史慈）
 *
 * 技能描述：出牌阶段限一次，你可以与一名其他角色进行拼点。
 *   若你赢，你获得以下技能直到回合结束：
 *   1) 你使用【杀】可额外选择一个目标
 *   2) 你使用【杀】无视距离
 *   3) 你使用【杀】无视防具
 *   若你没赢，本回合你不能使用【杀】。
 *
 * 技能类型：主动技（出牌阶段限一次）
 * 触发时点：onActivateSkill（玩家主动发动技能时点）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.js:2246-2322 的 executeTianyi 实现
 * - **官方规则修复**：[v2:82](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L82) 旧 doExecute 摸 2 错 — 实际效果是设状态，不应该摸牌
 * - **状态设计**（修复 2026-07-14：状态归一到 player.markers.tianyi 命名空间）：
 *   - 胜者：`player.markers.tianyi.won = true`（合并原 tianyiActive + tianyiWon 冗余字段）
 *   - 败者：`player.markers.tianyi.shaDisabled = true`（替代 player.shaDisabled 裸字段）
 *   - 限次：`player.markers.tianyi.usedThisPhase = true`（原已有，bug：从未清理 → 已通过 onTurnEndAfter 修复）
 *   - 胜者效果通过 onSelectTargets_Filter 时点 push modifier（与方天画戟风格一致）
 *   - 败者效果通过 isShaDisabled 钩子 + SkillRegistry 聚合查询（替代 GameEngine/ShaUseSystem 硬编码读取）
 * - **回合失效保护**：拼点结束后检查 `currentPlayer/turnCount/phase` 是否变更（防异步）— 旧实现保留
 * - **限次**：出牌阶段限 1 次 → 用 `player.markers.tianyi.usedThisPhase` 标记
 * - **执行依赖**：调用 GameEngine.executePindian（拼点基础设施已存在 GameEngine.js:6890）
 *
 * 时点修正（2026-06-11 第 10→11 批）：
 * - 原 phaseUse 时点与 shared/skills.js trigger='phaseUse' UI 分类字段冲突，重命名 playPhaseBegin
 * - 但 playPhaseBegin 是"出牌阶段开始时一次性触发"，与天义"玩家主动发动"语义不符
 * - 改挂 onActivateSkill 时点（出牌阶段内玩家点技能按钮触发）
 * - GameEngine 中 playPhaseBegin 触发点保留在 executePlayPhase 开头（无技能挂）
 *
 * AI 决策（默认：手牌多时主动拼点）
 * - 天义是高风险高收益：胜者可多杀/无视距离/无视防具
 * - AI 应评估：手牌数 vs 目标手牌数 + 是否需要多杀突破
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.tianyi 开关切换）：
 * - SkillExecutor.executeTianyi (SkillExecutor.js:2246)
 * - **不重写 GameEngine.handleTimingPlayPhaseBegin 中旧逻辑**（旧实现是直接调用 skillExecutor.askSkillUse，非 triggerTiming 路径）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'（UI 分类字段，与服务端时点无关），无 effectCategory
 * - 服务端类化用 onActivateSkill 时点
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class TianyiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            // 修复（2026-07-14）：
            // - 增加 turnEndAfter：清理 markers（替代 TurnManager 5 处硬编码清理）
            // - 增加 selectTargets_filter：杀目标修饰符迁移（与方天画戟风格一致）
            triggers: ['onActivateSkill', 'selectTargets_filter', 'turnEndAfter']
        }, engine);
    }

    /**
     * 主动发动时点：天义发动逻辑
     * 完美复刻 SkillExecutor.executeTianyi 的核心逻辑
     *
     * @param {object} ctx - onActivateSkill 上下文 { player, turnCount, phase }
     * @param {Player} player - 当前回合玩家
     */
    async onActivateSkill(ctx, player) {
        // 1. 必传字段检查
        if (!player || player.isDead) return;
        const e = this.engine;

        // 2. **限次检查**：出牌阶段限 1 次
        if (player.markers?.tianyi?.usedThisPhase) {
            ctx.cancelled = true;
            ctx.cancelReason = 'already_used_this_phase';
            return;
        }

        // 3. 暗双将亮将（phaseUse 通用接口，亮将检查在询问时再做）
        //    注意：天义是 prompt 类技能，亮将在玩家确认发动时做

        // 4. 选择目标（其他角色）
        const otherPlayers = e.players.filter(p => p.id !== player.id && !p.isDead);
        if (otherPlayers.length === 0) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_other_players';
            return;
        }

        // 5. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useTianyi = true;
        if (!ctx.additionalData?.confirmed) {
            useTianyi = await e.askSkillUse(player, {
                responseType: 'tianyi',
                skillName: '天义',
                reason: '是否发动【天义】与一名其他角色拼点？'
            });
        }
        if (!useTianyi) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 6. 选择目标（pick 1 from otherPlayers）
        // P47 修复：客户端已收集目标时，直接用 ctx.targets?.[0]
        let tianyiTarget = ctx.targets?.[0];
        if (!tianyiTarget) {
            // 修复（2026-06-29）：emitData 中 candidates 应为 availableTargets（与客户端对齐）
            const target = await e.requestPlayerChoice(player, 'tianyi_target', {
                aiChoice: () => {
                    // 修复 P0：原取 otherPlayers[0]，未过滤敌我
                    // AI 策略：优先选敌人中手牌数最少且血量最低的（拼点更可能赢 + 击杀收益）
                    const enemies = otherPlayers.filter(p => this.isEnemy(player, p));
                    if (enemies.length === 0) return { target: null };
                    const sorted = [...enemies].sort((a, b) => {
                        // 手牌少优先（拼点更可能赢）+ 血量低优先
                        const handDiff = (a.handCards?.length || 0) - (b.handCards?.length || 0);
                        if (handDiff !== 0) return handDiff;
                        return a.hp - b.hp;
                    });
                    return { target: sorted[0] };
                },
                emitData: {
                    reason: '请选择拼点目标',
                    availableTargets: otherPlayers.map(p => ({ id: p.id, name: p.name }))
                },
                parseResponse: (resp) => {
                    // 客户端通过 _showPlayerPanelTargetSelect 发送 { targetIds: [...] }
                    const ids = resp.targetIds && resp.targetIds.length > 0
                        ? resp.targetIds
                        : (resp.targetId ? [resp.targetId] : []);
                    if (ids.length > 0) {
                        const t = otherPlayers.find(p => p.id === ids[0]);
                        if (t) return { target: t };
                    }
                    return { fallback: true };
                }
            });
            if (!target?.target) {
                ctx.cancelled = true;
                ctx.cancelReason = 'no_target_selected';
                return;
            }
            tianyiTarget = target.target;
        }

        // 7. 必传字段：手牌检查
        if (player.handCards.length === 0) {
            e.log(`${e.getPlayerLogName(player)} 没有手牌，无法发动天义`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'no_hand_cards';
            return;
        }
        if (tianyiTarget.handCards.length === 0) {
            e.log(`${tianyiTarget.name} 没有手牌，无法拼点`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'target_no_hand_cards';
            return;
        }

        // 8. 记下发动时的回合状态（防异步）
        // P47 修复：暗双将亮将已由 activateSkill 入口统一处理，此处不再调用 checkAndRevealForSkill
        const turnCountWhenUsed = e.turnCount;
        const playerIdWhenUsed = player.id;

        // 9. log
        //    P45 修复：不再直接 emit skill_activated，改由 GameEngine.activateSkill 统一 emit
        e.log(`${player.name} 发动【天义】`, 'skill', { playerId: player.id, skill: 'tianyi' });

        // 10. 标记限次
        if (!player.markers.tianyi) player.markers.tianyi = {};
        player.markers.tianyi.usedThisPhase = true;

        // 11. 调 executePindian
        const pindianResult = await e.executePindian(player, tianyiTarget, {
            skillName: '天义',
            initiatorPrompt: `【${tianyiTarget.name}】对你发起【天义】拼点，请选择一张手牌`,
            targetPrompt: `【${player.name}】对你发起【天义】拼点，请选择一张手牌`
        });
        if (!pindianResult.success) {
            ctx.result = {
                success: true,
                triggered: true,
                pindianFailed: true,
                targetId: tianyiTarget.id
            };
            return;
        }

        // 12. **回合失效保护**（拼点异步后）
        const currentPlayer = e.getCurrentPlayer();
        if (currentPlayer.id !== playerIdWhenUsed || e.turnCount !== turnCountWhenUsed || e.phase !== 'play') {
            e.log(`${player.name} 天义拼点${pindianResult.winner === player ? '胜利' : '失败'}，但回合已变更，效果失效`, 'skill');
            ctx.result = {
                success: true,
                triggered: true,
                expired: true,
                targetId: tianyiTarget.id
            };
            return ctx.result;
        }

        // 13. 设置胜/败状态（修复 2026-07-14：状态归一到 player.markers.tianyi 命名空间）
        if (pindianResult.winner === player) {
            e.log(`${player.name} 天义拼点胜利！本回合使用【杀】可额外选择一个目标、无视距离、无视防具`, 'skill');
            // won 同时表示"激活"和"胜利"两个语义（原 tianyiActive + tianyiWon 冗余）
            player.markers.tianyi.won = true;
            e.emit('tianyi_win', {
                playerId: player.id,
                targetId: tianyiTarget.id,
                timestamp: Date.now()
            });
        } else {
            e.log(`${player.name} 天义拼点失败！本回合不能使用【杀】`, 'skill');
            player.markers.tianyi.shaDisabled = true;
            e.emit('tianyi_lose', {
                playerId: player.id,
                targetId: tianyiTarget.id,
                timestamp: Date.now()
            });
        }

        ctx.result = {
            success: true,
            triggered: true,
            targetId: tianyiTarget.id,
            pindianResult: {
                winnerId: pindianResult.winner ? pindianResult.winner.id : null,
                initiatorRank: pindianResult.initiatorRank,
                targetRank: pindianResult.targetRank,
                isTie: pindianResult.isTie
            },
            tianyiWon: pindianResult.winner === player
        };
        return ctx.result;
    }

    /**
     * AI 决策：手牌数 ≥ 2 时倾向发动（拼点胜率 = 自身手牌数 / (自身 + 目标)）
     * - 简化策略：自己手牌 ≥ 目标手牌数 → 发动
     * - 自己手牌 < 目标手牌数 → 谨慎
     */
    aiShouldActivate(player, context, gameState) {
        // 出牌阶段限 1 次
        if (player.markers?.tianyi?.usedThisPhase) {
            return { activate: false, reason: 'already_used_this_phase' };
        }
        // 至少要有手牌
        if (player.handCards.length === 0) {
            return { activate: false, reason: 'no_hand_cards' };
        }
        // 有可用目标（其他角色有手牌）才考虑
        const validTargets = (this.engine.players || []).filter(p =>
            p.id !== player.id && !p.isDead && p.handCards.length > 0
        );
        if (validTargets.length === 0) {
            return { activate: false, reason: 'no_valid_targets' };
        }
        // AI 策略：手牌多时倾向发动
        if (player.handCards.length >= 3) {
            return { activate: true, reason: 'have_enough_cards' };
        }
        return { activate: true, reason: 'try_pindian' };
    }

    /**
     * AI 选择目标：有手牌的敌人中手牌最少者（拼点胜率更高）
     *
     * P50 修复：_buildSkillDecision 会调此方法预选目标。
     * 之前缺少 aiSelectTarget，_buildSkillDecision 用通用兜底选目标（可能选到无手牌玩家），
     * 传给 onActivateSkill 后因"没有手牌，无法拼点"而 cancel。
     *
     * @returns {Player|null} 有手牌的目标，null = 无合法目标
     */
    aiSelectTarget(player, candidates, context, gameState) {
        const alivePlayers = this.engine?.players || gameState?.players || [];
        // 拼点要求目标有手牌
        const validTargets = alivePlayers.filter(p =>
            !p.isDead && p.id !== player.id && p.handCards.length > 0
        );
        if (validTargets.length === 0) return null;
        // 优先选敌人中手牌最少者（拼点胜率更高）
        const enemies = validTargets.filter(p => this.isEnemy(player, p));
        if (enemies.length > 0) {
            return enemies.sort((a, b) => a.handCards.length - b.handCards.length)[0];
        }
        // 无敌人时选手牌最少的其他玩家
        return validTargets.sort((a, b) => a.handCards.length - b.handCards.length)[0];
    }

    /**
     * selectTargets_filter 时点：天义胜利时为杀添加 modifier
     * 修复（2026-07-14）：与方天画戟风格统一，从 GameEngine.getShaTargetModifiers 硬编码分支迁移
     * 官方规则：天义胜利后，本回合使用【杀】可额外选择一个目标 + 无视距离 + 无视防具
     * @param {object} ctx - { player, handCards, modifiers }
     */
    onSelectTargets_Filter(ctx, player) {
        if (!ctx || !player) return;
        if (!Array.isArray(ctx.modifiers)) return;
        if (!player.markers?.tianyi?.won) return;

        ctx.modifiers.push({
            id: 'tianyi',
            effectName: '天义',
            extraTargets: 1,
            ignoreDistance: true,
            ignoreArmor: true
        });
    }

    /**
     * 跨系统效果接口：是否禁出杀（拼点失败的惩罚）
     * 修复（2026-07-14）：替代 GameEngine.canUseCard / ShaUseSystem.executeSha 中
     *   直接读 player.shaDisabled 的硬编码方式，由 SkillRegistry.isShaDisabled 聚合查询
     * @param {Player} player
     * @returns {boolean}
     */
    isShaDisabled(player) {
        return Boolean(player?.markers?.tianyi?.shaDisabled);
    }

    /**
     * 回合结束后清理（避免跨回合状态泄露）
     * 修复（2026-07-14）：
     *   - 替代 TurnManager 中 5 处天义硬编码清理（startTurn / executeEndPhase 当前玩家 + 所有玩家 / resetTurnLimits）
     *   - 顺带修复 usedThisPhase 从未被清理的 bug（clearMarkers 清空整个命名空间）
     * @param {object} ctx - turnEndAfter 上下文
     * @param {Player} player - 当前回合玩家
     */
    onTurnEndAfter(ctx, player) {
        if (!player) return;
        // 架构修复（P2）：triggerTiming 阶段2 按座次遍历所有玩家
        // 天义只对"当前回合玩家"生效，非回合玩家的天义实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;
        this.clearMarkers(player);
    }
}

/**
 * 天义技能元数据
 * 与 shared/skills.js 中的 tianyi 元数据完全一致
 */
export const TIANYI_META = {
    id: 'tianyi',
    name: '天义',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['onActivateSkill', 'selectTargets_filter', 'turnEndAfter'],
    revealBehavior: 'prompt',
    maxUses: 1,
    description: '出牌阶段限一次，你可以与一名其他角色进行拼点。若你赢，你获得以下技能直到回合结束：你使用【杀】可额外选择一个目标，你使用【杀】无视距离，你使用【杀】无视防具。若你没赢，本回合你不能使用【杀】。'
};
