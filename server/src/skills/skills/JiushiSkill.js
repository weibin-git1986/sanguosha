/**
 * JiushiSkill - 酒诗（曹植）
 *
 * 技能描述：当你需要使用【酒】时，若你是正面朝上，你可以翻面视为使用一张【酒】。
 * 技能类型：主动技 + 视为使用卡
 * 触发时点：
 *   1. onDyingAskCard（濒死救援卡时点）— 濒死自救：翻面视为酒，回 1 点血
 *   2. onActivateSkill（主动发动时点）— 出牌阶段主动使用：翻面视为酒，下一张杀伤害+1
 *
 * 官方规则对齐（[三国杀规则审核与测试案例.md:604-605]）：
 * - "当你需要使用【酒】时，若武将牌正面朝上，可以将武将牌翻面，视为使用一张【酒】"
 * - "当你受到伤害后，若武将牌背面朝上，可以将武将牌翻面"（此为受伤后翻面，不在本技能范围）
 * - 翻面：正面朝上(flipped=false) → 背面朝上(flipped=true)
 * - 视为使用一张【酒】→ jiuUsedPlayers.add(player.id, true)
 * - 不需要手牌
 * - 限一次/回合（TurnManager.SKILL_LIMITS['jiushi'] = { limit: 1, scope: 'turn' }）
 *
 * 两种使用场景：
 *   1. 濒死自救（onDyingAskCard）：hp<=0 时翻面视为酒自救，回 1 点血
 *   2. 出牌阶段主动使用（onActivateSkill）：翻面视为酒，下一张杀伤害+1
 *
 * 限制（项目硬约束）：
 * - 武将牌必须正面朝上（flipped === false）才能翻面
 * - 限一次/回合（checkSkillLimit / recordSkillUsed）
 *
 * Bug 修复（2026-06-28）：
 * - 之前缺少 onActivateSkill 方法，联机模式下主动使用酒诗后没有翻面和喝酒效果
 * - 根因：客户端 broadcastAction 发送 useSkill 请求 → 服务端 activateSkill →
 *   triggerTiming('onActivateSkill') → JiushiSkill 没有订阅此时点，没有任何处理
 * - 修复方案 B（用户决定走 useCard 完整流程，与武圣/龙胆一致）：
 *   添加 onActivateSkill 方法，翻面后构造虚拟酒牌，调用 useCard 走完整"使用酒"流程
 *   复用 executeJiu 核心逻辑 + 触发 beforeUseCard/afterUseCard 时点 + card_played/card_use 事件
 *
 * AI 决策（用户决定 2026-06-11）：
 * - 濒死目标是自己 + 正面朝上 + 本回合未用过酒 → 发动
 * - 不发动条件：已翻面 / 濒死目标不是自己 / 本回合已用过酒
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { VIRTUAL_CARDS } from '../../config/network_protocol.js';

export class JiushiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onDyingAskCard', 'onActivateSkill']  // 濒死救援 + 主动发动
        }, engine);
    }

    /**
     * 濒死救援卡时点：酒诗发动逻辑
     *
     * GameEngine.rescueDyingAsync 在濒死时路由调用：
     *   await this.triggerTiming('onDyingAskCard', { player, currentPlayer, dyingTarget, isSelf, isNotPlayerTurn })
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
        const useJiushi = await e.askSkillUse(player, {
            responseType: 'jiushi',
            skillName: '酒诗',
            reason: `你濒死且武将牌正面朝上，是否发动【酒诗】翻面视为使用【酒】？`
        });
        if (!useJiushi) return;

        // 6. 翻面（flipped false → true，正面朝上 → 背面朝上）
        player.flipped = true;
        e.jiuUsedPlayers.set(player.id, true);

        // 7. log + emit
        e.log(`${e.getPlayerLogName(player)} 发动【酒诗】，翻面视为使用一张【酒】（自救）`, 'skill', {
            playerId: player.id,
            skill: 'jiushi',
            targetId: player.id,
            usedAsJiu: true
        });
        e.emit('player_flip', { playerId: player.id, flipped: true });
        e.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jiushi',
            result: {
                success: true,
                triggered: true,
                isConvert: true,            // 视为使用酒
                targetId: player.id,        // 目标是自己
                convertedTo: 'jiu',
                usedAsJiu: true
            }
        });
        e.emit('jiu_used', { playerId: player.id, fromSkill: 'jiushi' });

        // 8. 回复濒死目标 1 点体力（统一调 HealSystem.healAsync）
        //    第 31 批 P31b（2026-06-15）：不再硬编码 dyingTarget.hp += 1 + emit('heal') + log
        await e.healSystem.healAsync(dyingTarget, player, 1, {
            reason: 'jiushi',
            skill: 'jiushi',
            isDying: true,
            isVirtual: true
        });

        // 9. 触发 afterFlipOrChain 时点（与旧实现一致）
        await e.triggerTiming('afterFlipOrChain', { affectedPlayerId: player.id });

        // 10. 记录技能使用（限一次/回合）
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
        player.flipped = true;
        e.emit('player_flip', { playerId: player.id, flipped: true });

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
            player.flipped = false;
            e.emit('player_flip', { playerId: player.id, flipped: false });
            ctx.cancelled = true;
            ctx.cancelReason = useResult.error || 'use_card_failed';
            e.log(`${e.getPlayerLogName(player)} 发动【酒诗】失败：${useResult.error || '使用酒流程被取消'}`, 'skill');
            return;
        }

        // 7. emit jiu_used（酒诗独有事件：客户端同步 jiuActive 喝酒效果）
        //    useCard 已 emit card_played/card_use，但不 emit jiu_used，需补齐
        e.emit('jiu_used', { playerId: player.id, fromSkill: 'jiushi' });

        // 8. 触发 afterFlipOrChain 时点（与旧实现一致）
        await e.triggerTiming('afterFlipOrChain', { affectedPlayerId: player.id });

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
     * 构造虚拟酒牌（基于 VIRTUAL_CARDS.jiu 协议）
     * 虚拟牌不消耗手牌，但具备酒牌的全部属性，供 useCard 走完整流程使用
     *
     * @param {Player} player - 发动技能的玩家
     * @returns {object} 虚拟酒牌对象
     */
    _createVirtualJiuCard(player) {
        const proto = VIRTUAL_CARDS.jiu;
        const virtualId = `virtual_jiu_${player.id}_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
        return {
            id: virtualId,
            key: proto.key,                    // 'jiu'
            name: proto.name,                  // '酒'
            type: 'basic',                     // 基本牌
            usageType: 'self',                 // 自己使用
            needTarget: false,                 // 不需要目标
            color: 'black',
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
        // 修复（2026-07-14）：askSkillUse 构建 context 时用 source 字段（= sourcePlayerId 对应的 Player），
        //   未设置 dyingTarget 字段。酒诗场景中 source 就是濒死目标，这里兼容读取。
        const dyingTarget = context?.dyingTarget || context?.source;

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
    triggers: ['onDyingAskCard', 'onActivateSkill'],  // 濒死救援 + 主动发动
    revealBehavior: 'prompt',
    isConvert: true,            // 视为使用酒
    convertTo: 'jiu',           // 转换目标：酒
    convertFilter: 'unflipped', // 转换条件：武将牌正面朝上（未翻面）
    isLordSkill: false,
    description: '当你需要使用【酒】时，若你是正面朝上，你可以翻面视为使用一张【酒】。'
};
