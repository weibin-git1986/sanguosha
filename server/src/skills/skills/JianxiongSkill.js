/**
 * JianxiongSkill - 奸雄（曹操）
 *
 * 技能描述：当你受到伤害后，你可以获得对你造成伤害的牌。
 * 技能类型：主动技（受伤害后询问发动）
 * 触发时点：afterDamage（受伤害后时点）
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.executeJianxiong (SkillExecutor.js:826-)
 * - **无颜色限制**（[三国杀技能规则对齐审核报告_v2.md:100](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L100)）
 * - 按"一次伤害事件"为单位：单次伤害取 1 张；转化牌（如乱击）取多张
 *   范围解读（2026-06-10 用户决定）：
 *   - 一次伤害事件造成伤害的牌：如果原始是单张（如杀）→ 拿 1 张
 *   - 如果是转化牌组（如乱击 2 张同花色当万箭齐发）→ 拿 2 张转化牌
 *   - 不取"本回合中所有造成伤害的牌"（那是项目细则 [三国杀规则流程细则.md:159](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀规则流程细则.md#L159) 的错误描述）
 * - 复用 GameEngine.gainCardsAsync 获得牌（从弃牌堆取 → 找不到直接给）
 *
 * 时点设计：
 * - 用 afterDamage（受伤害后时点，已存在）
 * - GameEngine.handleTimingAfterDamage 加 skillMigration.jianxiong 守卫
 *
 * AI 决策（用户决定 2026-06-10：保持现状=总是发动）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.jianxiong 开关切换）：
 * - SkillExecutor.executeJianxiong (SkillExecutor.js:826-)
 * - GameEngine.executeJianxiong (GameEngine.js:4239)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='afterDamage'
 * - 服务端类化用 afterDamage
 * - 客户端 handler 错加 isBlack 限制（项目审核 v2.md 标记），新类无需该限制
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

export class JianxiongSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['afterDamage']  // 受伤害后时点
        }, engine);
    }

    /**
     * 暗将状态下允许时点触发（2026-07-25 架构修复）
     * 奸雄亮将时机=自己受到伤害后询问发动（onAfterDamage 内部 checkAndRevealForSkill 亮将）
     * 重写返回 true，让 _collectTimingCandidates 的 isHidden 守卫放行
     */
    shouldDispatchWhenHidden() {
        return true;
    }

    /**
     * 受到伤害后时点：奸雄发动逻辑
     * 完美复刻 SkillExecutor.executeJianxiong 的完整流程
     *
     * @param {object} ctx - afterDamage 上下文 { target, source, amount, type, ... }
     * @param {Player} player - 受到伤害的玩家（target）
     */
    async onAfterDamage(ctx, player) {
        // 仅处理奸雄（订阅该时点的还有遗计/反馈/放逐等，未来还会扩展）
        if (!this._shouldHandleJianxiong(ctx, player)) return;

        const e = this.engine;
        // ctx.target 即是 player，但保留 ctx 引用以备扩展
        const target = ctx.target || player;

        // 1. 检查是否有造成伤害的牌
        const damageCard = target.lastDamageCard;
        if (!damageCard) return;

        // 2. 虚拟卡牌检查（2026-07-28 用户硬约束 bug 修复）
        //    官方规则：奸雄获得"对玩家造成伤害的牌"，必须是实际存在的卡牌
        //    - 实体卡牌（如杀/决斗/南蛮入侵）→ 可获得
        //    - 转化牌（如武圣红牌当杀、乱击2张同花色当万箭齐发）→ 取 convertedCards 中的源牌
        //    - 虚拟卡牌无关联牌（如离间虚拟决斗、酒诗虚拟酒）→ 不可获得（无实际造成伤害的牌）
        //    离间弃置的牌是 cost（发动代价），不是转化牌的源牌，故虚拟决斗无 convertedCards
        //    原实现未检查此场景，会走兜底分支凭空生成虚拟决斗牌给曹操（bug）
        const isVirtualWithoutSource = (damageCard.isVirtual || damageCard.isConvertedCard)
            && (!damageCard.convertedCards || damageCard.convertedCards.length === 0);

        // 3. 计算"造成这次伤害的牌"（按一次伤害事件为单位）
        //    - damageCard.convertedCards: 转化牌的原始牌列表（如乱击 2 张同花色当万箭齐发）
        //    - target.lastDamageSourceCards: 备用字段（兼容其他伤害路径）
        //    - 虚拟卡牌无关联牌 → 不可获得（如离间虚拟决斗）
        //    - 都不是 → 单张 damageCard
        const convertedCards = damageCard.convertedCards
            || (target.lastDamageSourceCards && target.lastDamageSourceCards.length > 0
                ? target.lastDamageSourceCards
                : null);

        // 虚拟卡牌无关联牌 → 奸雄无法获得（无实际造成伤害的牌可取）
        if (isVirtualWithoutSource) {
            e.log(`${e.getPlayerLogName(target)} 无法发动【奸雄】：造成伤害的${Utils.formatCardSimple(damageCard)}是虚拟卡牌（无关联实体牌）`, 'skill', {
                playerId: target.id,
                skill: 'jianxiong',
                damageCardKey: damageCard.key,
                damageCardName: damageCard.name,
                reason: 'virtual_card_without_source'
            });
            return;
        }

        // 4. 询问发动
        const useJianxiong = await e.askSkillUse(target, {
            responseType: 'jianxiong',
            skillName: '奸雄',
            reason: `你受到了伤害，是否发动【奸雄】获得造成伤害的牌？`,
            sourcePlayerId: ctx.source?.id
        });
        if (!useJianxiong) return;

        // 5. 暗双将亮将
        e.checkAndRevealForSkill(target, '奸雄');

        const handBefore = target.handCards.length;

        if (convertedCards && convertedCards.length > 0) {
            // 6a. 转化牌场景：取所有转化牌
            const gainedCards = [];
            for (const srcCard of convertedCards) {
                const gained = await this._gainCardFromDiscardOrDirect(target, srcCard);
                if (gained) gainedCards.push(gained);
            }
            target.lastDamageSourceCards = null;
            // 日志完善（2026-07-28）：记录具体获得的卡牌名称
            const gainedCardsDesc = gainedCards.map(c => Utils.formatCard(c)).join('、');
            e.log(`${e.getPlayerLogName(target)} 发动【奸雄】，获得造成伤害的${gainedCards.length}张牌：${gainedCardsDesc}`, 'skill', {
                playerId: target.id,
                skill: 'jianxiong',
                handBefore,
                gainedCount: gainedCards.length,
                gainedCardNames: gainedCards.map(c => c.name || c.key)
            });
            e.emit('skill_activated', {
                playerId: target.id,
                skillId: 'jianxiong',
                result: {
                    success: true,
                    triggered: true,
                    cardCount: gainedCards.length
                }
            });
            e.emit('card_transfer', {
                fromId: 'discard',
                toId: target.id,
                cards: gainedCards.map(c => c.toJSON ? c.toJSON() : c),
                reason: 'jianxiong'
            });
        } else {
            // 6b. 单张伤害牌场景：取 damageCard
            const gained = await this._gainCardFromDiscardOrDirect(target, damageCard);
            // 日志完善（2026-07-28）：记录具体获得的卡牌名称
            const gainedCardDesc = gained ? Utils.formatCard(gained) : '无';
            e.log(`${e.getPlayerLogName(target)} 发动【奸雄】，获得造成伤害的牌：${gainedCardDesc}`, 'skill', {
                playerId: target.id,
                skill: 'jianxiong',
                handBefore,
                gainedCardId: gained ? gained.id : null,
                gainedCardName: gained ? (gained.name || gained.key) : null
            });
            e.emit('skill_activated', {
                playerId: target.id,
                skillId: 'jianxiong',
                result: {
                    success: true,
                    triggered: true,
                    cardCount: gained ? 1 : 0
                }
            });
            e.emit('card_transfer', {
                fromId: 'discard',
                toId: target.id,
                cards: gained ? [gained.toJSON ? gained.toJSON() : gained] : [],
                reason: 'jianxiong'
            });
        }
    }

    /**
     * 是否应处理奸雄触发（防多技能误触发 + 目标存活检查）
     */
    _shouldHandleJianxiong(ctx, player) {
        if (!ctx) return false;
        const target = ctx.target || player;
        if (!target || target.isDead) return false;
        // Bug #3 同类修复：奸雄规则为"当你受到伤害后"，player 必须是 target（受害者）
        // 防止悲歌等"任意角色响应"型技能分发时误触发奸雄
        if (!player || target.id !== player.id) return false;
        // 必须有造成伤害的来源
        if (!ctx.source) return false;
        // 必须有造成伤害的牌
        if (!target.lastDamageCard) return false;
        return true;
    }

    /**
     * 从弃牌堆找牌，找到则拿出并加入手牌；找不到直接给 player
     * 复用 executeJianxiong 的逻辑
     *
     * 第 28 批修复（2026-07-09）：
     *   - 改用统一入口 gainCardsToHandAsync（旧 gainCardsAsync 已 deprecated 别名）
     *   - 补充 await（原代码异步操作未等待，可能导致后续逻辑提前执行）
     *   - 补充 options（reason/source 用于触发完整时点）
     */
    async _gainCardFromDiscardOrDirect(player, card) {
        const e = this.engine;
        if (!card) return null;
        // 先在弃牌堆找
        if (e.deck && Array.isArray(e.deck.discardPile)) {
            const idx = e.deck.discardPile.findIndex(c => c.id === card.id);
            if (idx !== -1) {
                const found = e.deck.discardPile[idx];
                e.deck.discardPile.splice(idx, 1);
                await e.gainCardsToHandAsync(player, [found], {
                    reason: 'jianxiong',
                    source: 'discard'
                });
                return found;
            }
        }
        // 弃牌堆找不到，直接给
        await e.gainCardsToHandAsync(player, [card], {
            reason: 'jianxiong'
        });
        return card;
    }

    /**
     * AI 决策（用户决定 2026-06-10：保持现状=总是发动）
     * 旧 executeJianxiong 没有 AI 决策，奸雄总是发动（无颜色限制）
     *
     * 修复（2026-07-28）：虚拟卡牌无关联牌时不发动（如离间虚拟决斗、酒诗虚拟酒）
     *   原实现：只要有 damageCard 就发动，导致 AI 在虚拟卡牌场景下也走询问流程
     *   修正：检查 isVirtual/isConvertedCard 且无 convertedCards → 不发动
     */
    aiShouldActivate(player, context, gameState) {
        const damageCard = player.lastDamageCard;
        if (!damageCard) {
            return { activate: false, reason: 'no_damage_card' };
        }
        // 虚拟卡牌无关联牌 → 无法获得，AI 不发动
        const isVirtualWithoutSource = (damageCard.isVirtual || damageCard.isConvertedCard)
            && (!damageCard.convertedCards || damageCard.convertedCards.length === 0);
        if (isVirtualWithoutSource) {
            return { activate: false, reason: 'virtual_card_without_source' };
        }
        return { activate: true, reason: 'have_damage_card' };
    }
}

/**
 * 奸雄技能元数据
 * 与 shared/skills.js 中的 jianxiong 元数据完全一致
 */
export const JIANXIONG_META = {
    id: 'jianxiong',
    name: '奸雄',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: null,
    triggers: ['afterDamage'],  // 受伤害后时点
    revealBehavior: 'prompt',  // 与 shared/skills.js 对齐：玩家选择是否发动
    description: '当你受到伤害后，你可以获得对你造成伤害的牌。'
};
