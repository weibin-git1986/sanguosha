/**
 * LianhuanSkill - 连环（庞统）
 *
 * 技能描述：你可以将一张梅花牌当【铁索连环】使用或重铸。
 * 技能类型：主动技 + **卡牌转换技能**（isConvert=true，第 5 个 isConvert 技能）
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 * 转换协议：
 *   - canConvert: 梅花牌（♣ club）
 *   - getConvertTo: 'tiesuo'（铁索连环，CARD_TEMPLATES 实际 key）
 *   - getConvertibleCards: 手牌中梅花牌
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复用 e.executeTiesuo 实现铁索连环效果（1-2 名角色横置/解除横置）
 * - 完美复用 e.recastCardAsync 实现重铸（弃铁索连环+摸1张）
 * - 旧实现 executeLianhuan 是**协议占位**（返回 convertTo='tiesuo'），
 *   实际铁索连环效果在客户端 UI / GameEngine.executeTiesuo 完成
 * - 新类化后**完整执行**铁索连环效果（不依赖客户端）
 * - 卡牌转换协议 3 个接口全部重写（isConvert=true, canConvert, getConvertibleCards, getConvertTo）
 * - AI 决策完美复刻 AIBrain.decideLianhuan（≥2 个未连环的敌对 + 火属性牌时优先）
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动技能时，与苦肉/制衡/反间/奇袭/青囊/仁德/国色共用）
 * - 客户端 trigger 字段是 'cardConvert'（保留给 UI 用）
 * - 服务端类化用 onActivateSkill
 *
 * 重铸 vs 使用的选择：
 * - AI / 玩家可在 ctx.additionalData.actionType 中指定 'recast' 或 'use'
 * - 缺省：根据场上未连环敌对角色数自动判断（≥2 优先 use）
 *
 * 旧实现位置（已删，本类替换）：
 * - SkillExecutor.executeLianhuan (SkillExecutor.js:1448-1473, 协议占位 → 删)
 * - OnlineSkillHandler.executeLianhuan
 * - AIBrain.decideLianhuan (AIBrain.js:882-897)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='cardConvert' 是给 UI 用的，保留
 * - 服务端类化用 onActivateSkill
 * - 客户端需补 ♣ 过滤（v2.md:112 旧实现缺此过滤）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

export class LianhuanSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动技能时
        }, engine);

        // 卡牌转换协议：连环是卡牌转换技能
        this._isConvert = true;
    }

    // ============================================
    // 卡牌转换协议（2026-06-10 设计）
    // ============================================

    /** 标记此技能为卡牌转换技能 */
    get isConvert() {
        return this._isConvert;
    }

    /** 连环转换条件：梅花牌（♣ club） */
    canConvert(card, player) {
        if (!card) return false;
        // 官方规则对齐（2026-07-09 用户确认）：连环本身规则就支持将梅花铁索连环当铁索连环使用
        // 不在基础接口过滤；如需避免 AI 浪费转换，应在 AI 决策（aiSelectCard）中过滤
        const suit = card.suit;
        // 兼容 suit 为字符串或对象两种情况
        const suitName = typeof suit === 'object' ? suit.name : suit;
        return suitName === 'club';
    }

    /** 获取该玩家手牌中可被连环转换的牌（梅花牌） */
    getConvertibleCards(player) {
        if (!player || !player.handCards) return [];
        return player.handCards.filter(c => this.canConvert(c, player));
    }

    /** 转换目标：铁索连环（CARD_TEMPLATES key = 'tiesuo'） */
    getConvertTo() {
        return 'tiesuo';
    }

    /**
     * 玩家主动发动技能时点：连环发动逻辑
     * 完美复用 e.executeTiesuo（使用）/ e.recastCardAsync（重铸）
     *
     * @param {object} ctx - 激活上下文 { player, skillId, targets, additionalData, sourceCard, ... }
     * @param {Player} player - 当前回合玩家
     */
    async onActivateSkill(ctx, player) {
        // 仅处理连环
        if (ctx.skillId !== 'lianhuan') return;

        const e = this.engine;

        // 1. 检查是否有梅花牌
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) {
            e.log(`${e.getPlayerLogName(player)} 没有梅花牌可发动【连环】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'no_club_cards';
            return;
        }

        // 2. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useLianhuan = true;
        if (!ctx.additionalData?.confirmed) {
            useLianhuan = await e.askSkillUse(player, {
                responseType: 'lianhuan',
                skillName: '连环',
                reason: `是否发动【连环】？将一张梅花牌当【铁索连环】使用或重铸`
            });
        }
        if (!useLianhuan) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 3. 选一张梅花手牌（ctx.sourceCard 已选 或 客户端 additionalData 已选 或 玩家再选）
        // 客户端 activateConvertSkill 通过 useSkill.additionalData.cardId 上报已选源牌，
        // 若无 fallback 会重复弹 lianhuan_selectCard，且客户端此时已清空技能状态 → 超时
        const providedCardId = ctx.additionalData?.cardId
            || (Array.isArray(ctx.additionalData?.cardIds) ? ctx.additionalData.cardIds[0] : null);
        let selectedCard = ctx.sourceCard
            || (providedCardId ? convertibleCards.find(c => c.id === providedCardId) : null);
        if (!selectedCard || !this.canConvert(selectedCard, player)) {
            e.emit('response_required', {
                playerId: player.id,
                responseType: 'lianhuan_selectCard',
                reason: '请选择一张梅花牌当【铁索连环】使用或重铸',
                availableCards: convertibleCards.map(c => ({ id: c.id, suit: c.suit, rank: c.rank, name: c.name })),
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const cardResp = await e.waitForResponse(player.id, 'lianhuan_selectCard', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            selectedCard = convertibleCards.find(c => c.id === cardResp.cardId) || convertibleCards[0];
        }
        if (!selectedCard) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_card_selected';
            return;
        }

        // 4. 选择动作：使用 / 重铸
        //   - 默认决策：≥2 个未连环的敌对 → 使用；否则 → 重铸
        //   - 玩家可选：ctx.additionalData.actionType
        // 修复（2026-07-09 Bug 6）：enemiesUnchained 必须用 aiBrain.isEnemy 过滤真实敌对角色，
        //   与 aiShouldActivate / aiSelectTarget 保持一致。
        //   原实现取所有其他玩家，当所有敌人均已横置但队友未横置时，
        //   enemiesUnchained（含队友）≥2 → defaultAction='use'，
        //   但 aiSelectTarget 用 isEnemy 过滤后无 verticalEnemies → 返回 null → 取消发动。
        const aiBrainDef = e?.aiBrain;
        const enemiesUnchained = e.players.filter(p =>
            !p.isDead && p.id !== player.id && !p.chained &&
            aiBrainDef && aiBrainDef.isEnemy(player, p)
        );
        const defaultAction = enemiesUnchained.length >= 2 ? 'use' : 'recast';

        let actionType = ctx.additionalData?.actionType || defaultAction;

        if (!ctx.additionalData?.actionType) {
            // 让玩家选择（使用 / 重铸，两者都可行）
            // P50 修复：改用 requestPlayerChoice 统一入口
            //   - requestPlayerChoice 对 AI 玩家直接调 aiChoice 回调返回，不走 waitForResponse
            //   - 对人类玩家走 emit('response_required') + waitForResponse + parseResponse
            //   - 之前直接 emit + waitForResponse 绕过了统一入口，AI 玩家不响应导致 actionType=undefined
            const actionResp = await e.requestPlayerChoice(player, 'lianhuan_selectAction', {
                emitData: {
                    reason: '【连环】：选择动作（使用 / 重铸）',
                    options: [
                        { id: 'use', label: '使用（对 1-2 名角色横置/解除横置）' },
                        { id: 'recast', label: '重铸（弃此牌+摸1张）' }
                    ],
                    default: defaultAction
                },
                aiChoice: () => {
                    // AI 策略：沿用 defaultAction（由 enemiesUnchained 数量决定）
                    return { action: defaultAction };
                },
                parseResponse: (resp) => {
                    const action = resp.action || resp.response;
                    if (action === 'use' || action === 'recast') return { action };
                    return { action: defaultAction, fallback: true };
                }
            });
            actionType = actionResp?.action || defaultAction;
        }

        if (actionType === 'recast') {
            // ========== 重铸分支 ==========
            await this._handleRecast(player, selectedCard, ctx, e);
        } else {
            // ========== 使用分支 ==========
            await this._handleUse(player, selectedCard, ctx, e);
        }
    }

    /**
     * 重铸分支：弃铁索连环 + 摸1张牌
     *
     * 语义说明：
     *   - 重铸是"弃此牌 + 摸1张"的简单动作，无需选目标
     *   - 走 e.recastCardAsync 统一入口（内部处理弃牌 + 摸牌 + 事件）
     *   - 不需要 requestPlayerChoice（无目标选择）
     */
    async _handleRecast(player, selectedCard, ctx, e) {
        e.log(`${e.getPlayerLogName(player)} 发动【连环】重铸${Utils.formatCard(selectedCard)}`, 'skill', {
            playerId: player.id,
            skill: 'lianhuan',
            actionType: 'recast',
            sourceCard: { id: selectedCard.id, name: selectedCard.name, suit: selectedCard.suit, rank: selectedCard.rank }
        });

        // 复用 e.recastCardAsync（已经是统一入口）
        const recastResult = await e.recastCardAsync(player, selectedCard);

        // P45 修复：不再直接 emit skill_activated，改由 GameEngine.activateSkill 统一 emit
        ctx.result = {
            success: true,
            actionType: 'recast',
            sourceCard: { id: selectedCard.id, name: selectedCard.name },
            recastResult
        };
    }

    /**
     * 使用分支：选 1-2 名角色横置/解除横置
     *
     * 改造（2026-07-XX）：复用 useCard 统一入口完成完整流程（与武圣/奇袭一致）
     *   原实现：手动 loseCardsFromHandAsync + executeTiesuo，绕过 useCard 入口
     *   问题：(a) 缺失 beforeUseCard/afterUseCard 时点 (b) 缺失 card_played/card_use 事件中
     *           useAs/convertedBy 字段 (c) 缺失无懈可击询问（铁索连环是 needWuxie=false，
     *           useCard 内部 isMultiTarget 判断会跳过无懈，行为一致）
     *   修复：useCard 内部完成 useAs 转换日志 → beforeUseCard → useCardFromHand 消耗源牌
     *         → executeCardEffect('tiesuo') → executeTiesuo → card_played/card_use → afterUseCard
     *
     * 目标选择流程：
     *   1. 若 ctx.targets 已有（客户端预选 / AI 决策引擎预选）→ 直接用
     *   2. 否则走 requestPlayerChoice 统一入口选目标
     */
    async _handleUse(player, selectedCard, ctx, e) {
        // 1. 选 1-2 名目标
        let targets = ctx.targets?.filter(t => !t.isDead) || [];

        if (targets.length === 0) {
            // 修复（2026-07-28）：复用 getValidTrickTargets 公共方法预过滤锁定技（帷幕等）
            //   根因：原用 `e.players.filter(p => !p.isDead)` 绕过 canBeTargetedByCard，
            //   可选中帷幕目标，后续 useCard 阶段兜底拒绝，导致源牌已消耗但目标无效
            //   修复：走 getValidTrickTargets（内部含 canBeTargetedByCard 过滤），与奇袭/国色对齐
            //   注意：铁索连环可对自己使用，需把自身加入候选（getValidTrickTargets 默认排除自身）
            const trickValidTargets = this.getValidTrickTargets(player, 'tiesuo', selectedCard);
            const validTargets = player.isDead ? trickValidTargets : [player, ...trickValidTargets];
            if (validTargets.length === 0) {
                e.log(`${e.getPlayerLogName(player)} 没有可使用【连环】的目标`, 'skill');
                ctx.cancelled = true;
                ctx.cancelReason = 'no_target';
                return;
            }
            // P50 修复：改用 requestPlayerChoice 统一入口（AI 走 aiChoice，人类走 waitForResponse）
            const targetResp = await e.requestPlayerChoice(player, 'lianhuan_selectTargets', {
                emitData: {
                    reason: '【连环】：选择 1-2 名角色（横置/解除横置，可对自己）',
                    availableTargets: validTargets.map(p => ({
                        id: p.id, name: p.name,
                        chained: p.chained, isSelf: p.id === player.id
                    })),
                    min: 1,
                    max: 2
                },
                aiChoice: () => {
                    // AI 策略：用 aiSelectTarget 选 1-2 个目标
                    // 第一目标：竖置敌人优先（横置传导伤害） / 次选横置队友（解除）
                    const first = this.aiSelectTarget(player, validTargets, ctx, e.getGameState?.(player.id) || {});
                    if (!first) return { targetIds: [] };
                    const targetIds = [first.id];
                    // 第二目标：在剩余目标中再选一个（连环可选 1-2 名角色）
                    const remaining = validTargets.filter(p => p.id !== first.id);
                    if (remaining.length > 0) {
                        const second = this.aiSelectTarget(player, remaining, ctx, e.getGameState?.(player.id) || {});
                        if (second && second.id !== first.id) {
                            targetIds.push(second.id);
                        }
                    }
                    return { targetIds };
                },
                parseResponse: (resp) => {
                    const targetIds = resp.targetIds || (resp.targetId ? [resp.targetId] : []);
                    if (targetIds.length === 0) return { fallback: true };
                    return { targetIds };
                }
            });
            const targetIds = targetResp?.targetIds || [];
            targets = validTargets.filter(p => targetIds.includes(p.id));
        }

        if (targets.length === 0) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_target_selected';
            return;
        }

        // 2. 复用 useCard 统一入口完成完整流程（与武圣/奇袭一致）
        //    useCard 内部完成：useAs 转换日志（自动设置 isConvertedCard/convertedBy/convertedCards）
        //    → beforeUseCard 时点 → useCardFromHand 消耗源牌 → executeCardEffect('tiesuo') → executeTiesuo
        //    → card_played/card_use 事件（含 useAs/convertedBy 字段）→ afterUseCard 时点
        const useResult = await e.useCard(player.id, selectedCard.id, targets.map(t => t.id), {
            useAs: 'tiesuo',
            convertedBy: 'lianhuan'
        });

        if (!useResult || useResult.success === false) {
            ctx.cancelled = true;
            ctx.cancelReason = useResult?.error || 'useCard_failed';
            return;
        }

        ctx.result = {
            success: true,
            actionType: 'use',
            targetIds: targets.map(t => t.id),
            sourceCard: { id: selectedCard.id, name: selectedCard.name, suit: selectedCard.suit, rank: selectedCard.rank },
            tiesuoResult: useResult.result,
            useCardResult: useResult
        };
    }

    /**
     * AI 决策（2026-06-11 第 8 批补正：基础接口复用 + 完善）
     *  基础策略（与旧 AIBrain 一致）：
     *   - ≥2 个未连环的敌对角色 且 手牌有属性伤害：发动（使用）
     *   - 否则：可选重铸
     *  完善点（用户决定 2026-06-11）：
     *   - 属性伤害判断走 `GameEngine.hasElementDamage(player)` 基础接口（**新增**）
     *     旧内联 `c.element === 'fire' || c.key === 'juedou'` 不准（漏了 leisha/huogong）
     *   - 自己无属性伤害 + 队友有属性伤害 + 多目标未连环 → 也应该 use
     *     （为队友的火杀/雷杀/火攻做铺垫）
     *   - 自己手牌有火攻/南蛮入侵/万箭齐发 → 应该 use（连环+锦囊配合）
     */
    aiShouldActivate(player, context, gameState) {
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) {
            return { activate: false, reason: 'no_club_card' };
        }
        const e = this.engine;
        // 修复（2026-07-09 Bug 6）：enemies 必须用 aiBrain.isEnemy 过滤实际敌对角色，
        //   与 aiSelectTarget 保持一致。原实现用 `p.id !== player.id` 取所有其他玩家，
        //   导致队友被计入 unchainedEnemies → aiShouldActivate 返回 'use'，
        //   但 aiSelectTarget 用 isEnemy 过滤后无 verticalEnemies → 返回 null → 取消发动。
        const aiBrain = e?.aiBrain;
        const enemies = e.players.filter(p =>
            !p.isDead && p.id !== player.id && aiBrain && aiBrain.isEnemy(player, p)
        );
        const unchainedEnemies = enemies.filter(p => !p.chained);
        if (unchainedEnemies.length < 2) {
            return { activate: true, reason: 'recast_only', actionType: 'recast' };
        }
        // 1. 自己有属性伤害（基础策略）
        // 2026-06-11 补正：用基础接口 hasElementDamage（覆盖 huosha/leisha/icesha/huogong 等）
        if (e.hasElementDamage(player)) {
            return { activate: true, reason: 'self_has_element_damage', actionType: 'use' };
        }
        // 2. 完善（2026-06-11）：队友有属性伤害（为队友火杀/雷杀做铺垫）
        const alliesWithElementDamage = e.players.filter(p =>
            !p.isDead && p.id !== player.id && e.isAlly(player, p) && e.hasElementDamage(p)
        );
        if (alliesWithElementDamage.length > 0) {
            return { activate: true, reason: 'ally_has_element_damage', actionType: 'use' };
        }
        // 3. 玩家手牌有锦囊牌（火攻/南蛮入侵/万箭齐发）- 这些与连环配合能产生多面攻击
        const trickKeys = ['huogong', 'nanman', 'wanjian'];
        const hasTrick = player.handCards.some(c => trickKeys.includes(c.key));
        if (hasTrick) {
            return { activate: true, reason: 'has_trick_for_chain', actionType: 'use' };
        }
        // 4. 没有合适的配合 → 不发动
        return { activate: false, reason: 'no_damage_to_chain' };
    }

    /**
     * AI 选择卡牌
     * 官方规则对齐（2026-07-09 用户确认）：基础接口不过滤铁索连环，但 AI 决策应避免浪费转换
     * 策略：优先选非铁索连环的梅花牌；若全是铁索连环则取首张（规则允许）
     */
    aiSelectCard(player, candidates, context, gameState) {
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length === 0) return null;
        // 优先选非铁索连环的梅花牌（避免浪费转换）
        const nonTiesuo = convertibleCards.filter(c => c.key !== 'tiesuo');
        if (nonTiesuo.length > 0) return nonTiesuo[0];
        // 兜底：全是铁索连环时取首张（规则允许，但 AI 不应主动发动此场景）
        return convertibleCards[0];
    }

    /**
     * AI 选择目标（v4：用户硬约束 — 优先竖置敌人，次选横置队友/自己）
     *
     * 策略：
     *  1. 优先：竖置的敌人（chained=false 的敌人）→ 横置他们以传导伤害
     *     - 选 hp 最低的敌人（更容易被传导伤害击杀）
     *  2. 次选：横置的队友/自己（chained=true）→ 解除横置以停止传导
     *     - 优先解除自己的横置，其次解除 hp 最低的队友
     *  3. 兜底：null（不选目标）
     *
     * 注意：ActionDecisionEngine 期望 aiSelectTarget 返回单个 Player（与 BaseSkill 接口一致）。
     * 连环实际可选 1-2 名角色，AI 决策时选1个最优目标；
     * 如需选2个目标，可在 onActivateSkill 流程中通过 ctx.additionalData 补充。
     *
     * @returns {Player|null} 单个目标玩家，null = 不选目标
     */
    aiSelectTarget(player, candidates, context, gameState) {
        const e = this.engine;
        if (!e?.aiBrain) return null;
        const aiBrain = e.aiBrain;
        const allTargets = (candidates?.length > 0 ? candidates : e.players).filter(p => !p.isDead);
        if (allTargets.length === 0) return null;

        // 1. 优先：竖置的敌人（chained=false 的敌人，横置他们以传导伤害）
        const verticalEnemies = allTargets.filter(p =>
            p.id !== player.id && aiBrain.isEnemy(player, p) && !p.chained
        );
        if (verticalEnemies.length > 0) {
            // 选 hp 最低的敌人（更容易被传导伤害击杀）
            return verticalEnemies.sort((a, b) => a.hp - b.hp)[0];
        }

        // 2. 次选：横置的队友/自己（chained=true，解除他们的横置以停止传导）
        const chainedAllies = allTargets.filter(p =>
            (p.id === player.id || !aiBrain.isEnemy(player, p)) && p.chained
        );
        if (chainedAllies.length > 0) {
            // 优先解除自己的横置，其次解除 hp 最低的队友
            const self = chainedAllies.find(p => p.id === player.id);
            if (self) return self;
            return chainedAllies.sort((a, b) => a.hp - b.hp)[0];
        }

        // 3. 兜底：null（不选目标）
        return null;
    }
}

/**
 * 连环技能元数据
 * 与 shared/skills.js 中的 lianhuan 元数据完全一致
 */
export const LIANHUAN_META = {
    id: 'lianhuan',
    name: '连环',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'ANY',
    triggers: ['onActivateSkill'],  // 玩家主动发动技能时
    revealBehavior: 'prompt',
    isConvert: true,  // 卡牌转换技能
    convertTo: 'tiesuo',  // 转换目标：铁索连环（CARD_TEMPLATES key）
    convertFilter: 'club',  // 转换过滤：梅花牌
    description: '你可以将一张梅花牌当【铁索连环】使用或重铸。'
};
