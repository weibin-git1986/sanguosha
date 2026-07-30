/**
 * WushengSkill - 武圣（关羽）
 *
 * 技能描述：你可以将红色牌当【杀】使用或打出。
 * 技能类型：主动技（卡牌转换协议）
 * 触发时点：onActivateSkill（玩家主动发动）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 第 3 个 isConvert=true 技能（已有 Qixi/Guose 经验）
 * - **全支持"使用或打出"**（用户决定 2026-06-10）
 * - **asCard 虚拟卡**（用户决定 2026-06-10，[v2.md:229](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L229)）
 * - 4 个标准协议接口：isConvert / canConvert / getConvertibleCards / getConvertTo
 * - 主动当杀使用：onActivateSkill 时点（与 Qixi/Guose 一致）
 * - 响应时打出（如响应南蛮入侵用红牌当杀）：由 ShanResponseSystem._askHandSha 步 4 手牌出杀
 *   流程支持，AI 走 getAIResponse 返 convertedBy='wusheng'，人类玩家走
 *   GameResponseDialog.js UI 把红牌加进响应候选。**不需要**在 producingSha 时点挂监听器
 *   （步 3 是给"出虚拟杀不消耗手牌"用的，武圣是消耗手牌的转换，走步 4）
 *   详情见 P32a 批次（2026-06-15）— 旧 TODO 标记已清理
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动，已存在 skillMigration 守卫）
 * - GameEngine.handleTimingOnActivateSkill 已支持路由
 *
 * AI 决策（默认：可用红色当杀时优先用红色当杀）
 * 旧实现：GameEngine.js:3500-3540 协议占位（仅返 canRespondWith，不真正转换）
 * 新实现：完整协议 + 主动使用路径
 *
 * 旧实现位置（保留作为兜底）：
 * - GameEngine.getAIResponse (GameEngine.js:3500-3540) 协议占位
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'，isConvert=true
 * - 服务端类化用 onActivateSkill
 * - 客户端 handleWusheng 旧实现"直接改 card.key 错"（项目审核 v2.md 标记），新类用 asCard 修复
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS, isRedCard } from '../BaseSkill.js';

export class WushengSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动
        }, engine);
    }

    /**
     * 卡牌转换协议：标记技能具备转换能力
     */
    get isConvert() { return true; }

    /**
     * 卡牌转换协议：单卡转换判断
     * 红色（红桃/方块）可当杀
     * P0-2 修复（2026-07-22）：复用 shared 层 isRedCard 公共辅助函数，消除重复 RED_SUITS
     */
    canConvert(card, player) {
        return isRedCard(card);
    }

    /**
     * 卡牌转换协议：手牌集过滤
     * 手牌 + 装备区中的红色牌均可作为源
     */
    getConvertibleCards(player) {
        if (!player) return [];
        const result = [];
        // 手牌中的红色牌
        for (const c of (player.handCards || [])) {
            if (this.canConvert(c, player)) result.push(c);
        }
        // 装备区中的红色牌
        const equips = player.equipments || {};
        for (const slot of ['weapon', 'armor', 'horseMinus', 'horsePlus']) {
            const c = equips[slot];
            if (c && this.canConvert(c, player)) result.push(c);
        }
        return result;
    }

    /**
     * 卡牌转换协议：外部获取转换目标
     * 武圣固定转杀
     */
    getConvertTo() {
        return 'sha';
    }

    /**
     * 玩家主动发动武圣（主动当杀使用）
     *
     * 复用 useCard 统一入口完成：手牌消耗 + 转换日志 + 杀效果执行 + 次数追踪，
     * 与 QixiSkill.onActivateSkill 调用 executeGuohe 的模式一致（完整执行，非仅声明转换）。
     */
    async onActivateSkill(ctx, player) {
        if (ctx.skillId !== 'wusheng') return;

        const e = this.engine;

        // 1. 检查源牌（手牌 + 装备区红色牌，与国色装备源牌支持对齐）
        // 修复（2026-07-28）：原仅过滤手牌，与 getConvertibleCards 包含装备区红色牌矛盾，
        //   且与国色（支持装备源牌，走 fromEquip 路径）不一致
        //   修复：保留全部可转换牌（手牌+装备），通过 fromEquip 标志区分消耗方式
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) {
            e.log(`${e.getPlayerLogName(player)} 没有可作为【杀】的红色牌`, 'skill', {
                playerId: player.id,
                skill: 'wusheng',
                cancelled: true
            });
            ctx.cancelled = true;
            ctx.cancelReason = 'no_red_cards';
            return;
        }

        // 2. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useWusheng = true;
        if (!ctx.additionalData?.confirmed) {
            useWusheng = await e.askSkillUse(player, {
                responseType: 'wusheng',
                skillName: '武圣',
                reason: '是否发动【武圣】将红色牌当【杀】使用？',
                additionalData: { convertibleCount: convertibleCards.length }
            });
        }
        if (!useWusheng) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 3. 选牌（ctx.additionalData.cardId 已有 → 跳过；否则 requestPlayerChoice）
        let sourceCard = null;
        if (ctx.additionalData && ctx.additionalData.cardId) {
            sourceCard = convertibleCards.find(c => c.id === ctx.additionalData.cardId);
        }
        if (!sourceCard) {
            const cardResult = await e.requestPlayerChoice(player, 'wusheng_card', {
                aiChoice: () => ({ card: this.aiSelectCard(player, convertibleCards) }),
                emitData: {
                    reason: '发动【武圣】，请选择一张红色牌作为【杀】使用',
                    options: convertibleCards.map(c => c.id),
                    sourcePlayerId: player.id
                },
                parseResponse: (resp) => {
                    const cardId = resp.extraData?.cardId || resp.cardId;
                    if (cardId) {
                        const card = convertibleCards.find(c => c.id === cardId);
                        if (card) return { card };
                    }
                    return { card: convertibleCards[0] };
                }
            });
            sourceCard = cardResult?.card;
        }
        if (!sourceCard) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_card_selected';
            return;
        }

        // 4. 选目标（杀的目标：攻击范围内的其他角色）
        let target = ctx.targets?.[0];
        // 架构修复（P0）：预选目标已死亡时取消发动（对齐 ZhangbaSkill.js:212 模板）
        //   根因：activateSkill 入口（GameEngine.js:4111）和 useCard 入口（GameEngine.js:1678）
        //   解析 targetIds 时仅过滤 null，未过滤 isDead，导致客户端传入死亡 targetId 时
        //   跳过 getValidShaTargets 的 isDead 过滤，源牌消耗后才被 ShaUseSystem 拦截，造成回滚副作用
        if (target && target.isDead) {
            ctx.cancelled = true;
            ctx.cancelReason = 'target_already_dead';
            return;
        }
        if (!target) {
            // 修复（2026-07-13）：复用 getValidShaTargets 公共辅助方法
            //   （含 canBeTargetedByCard 过滤，避免对空城诸葛亮发动后被取消）
            const validTargets = this.getValidShaTargets(player);
            if (validTargets.length === 0) {
                e.log(`${e.getPlayerLogName(player)} 攻击范围内没有可使用【杀】的目标`, 'skill', {
                    playerId: player.id, skill: 'wusheng', cancelled: true
                });
                ctx.cancelled = true;
                ctx.cancelReason = 'no_valid_target';
                return;
            }
            const targetResult = await e.requestPlayerChoice(player, 'wusheng_target', {
                aiChoice: () => {
                    const enemies = validTargets.filter(p => this.isEnemy(player, p));
                    if (enemies.length === 0) return null;
                    return { target: enemies.sort((a, b) => a.hp - b.hp)[0] };
                },
                emitData: {
                    reason: '发动【武圣】，请选择【杀】的目标',
                    availableTargets: validTargets.map(p => ({ id: p.id, name: p.name })),
                    sourcePlayerId: player.id
                },
                parseResponse: (resp) => {
                    const targetId = resp.targetId || resp.extraData?.targetId;
                    if (targetId) {
                        const t = validTargets.find(p => p.id === targetId);
                        if (t) return { target: t };
                    }
                    return { target: validTargets[0] };
                }
            });
            target = targetResult?.target;
        }
        if (!target) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_target_selected';
            return;
        }

        // 5. 复用 useCard 统一入口：消耗源牌 + 转换日志 + 执行杀效果 + 次数追踪
        //    useCard 内部：手牌查找 → useAs 转换日志 → useCardFromHand 消耗 → executeCardEffect 执行杀
        //    装备源牌：useCard 内部走 discardEquip 消耗（fromEquip=true，与国色装备源牌模式一致）
        const fromEquip = !(player.handCards || []).includes(sourceCard);
        const useResult = await e.useCard(player.id, sourceCard.id, [target.id], {
            useAs: 'sha',
            convertedBy: 'wusheng',
            fromEquip
        });

        if (!useResult || useResult.success === false) {
            ctx.cancelled = true;
            ctx.cancelReason = useResult?.error || 'useCard_failed';
            return;
        }

        // 6. 设置结果（useCard 已处理日志/emit，此处仅传结果给 activateSkill）
        ctx.result = {
            success: true,
            triggered: true,
            sourceCardId: sourceCard.id,
            asCardId: sourceCard.id,
            targetId: target.id,
            isVirtual: true,
            useCardResult: useResult
        };
    }

    _suitName(suit) {
        return { heart: '♥', diamond: '♦', spade: '♠', club: '♣' }[suit] || suit;
    }

    /**
     * AI 决策：是否有红色手牌/装备 → 发动
     */
    aiShouldActivate(player, context, gameState) {
        const convertible = this.getConvertibleCards(player);
        if (convertible.length === 0) {
            return { activate: false, reason: 'no_red_cards' };
        }
        // 迁移自 AIBrain.decideWusheng：杀使用前置条件（复用 BaseSkill._canUseShaNow）
        const shaCheck = this._canUseShaNow(player);
        if (!shaCheck.canUse) {
            return { activate: false, reason: shaCheck.reason };
        }
        // P50 修复：_canUseShaNow 只检查"有目标"（含队友），但 aiChoice 只选敌人。
        // 当攻击范围内只有队友时，激活后 aiChoice 返回 null → 取消发动。
        // 补充检查：攻击范围内必须有敌人才能对敌人出杀。
        const e = this.engine;
        if (e) {
            const hasEnemyInRange = (e.players || []).some(p =>
                p.id !== player.id && !p.isDead && e.isInAttackRange?.(player, p) &&
                this.isEnemy(player, p)
            );
            if (!hasEnemyInRange) {
                return { activate: false, reason: 'no_enemy_in_range' };
            }
        }
        return { activate: true, reason: 'have_red_cards' };
    }

    /**
     * AI 选源牌：返回第一张红色牌
     */
    aiSelectCard(player, candidateCards, context, gameState) {
        const convertible = this.getConvertibleCards(player);
        return convertible[0] || null;
    }
}

/**
 * 武圣技能元数据
 * 与 shared/skills.js 中的 wusheng 元数据完全一致
 */
export const WUSHENG_META = {
    id: 'wusheng',
    name: '武圣',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['onActivateSkill'],
    revealBehavior: 'prompt',  // 与 shared/skills.js 对齐：玩家选择是否发动
    cardConvert: true,  // 标记为卡牌转换技能
    isConvert: true,
    description: '你可以将红色牌当【杀】使用或打出。'
};
