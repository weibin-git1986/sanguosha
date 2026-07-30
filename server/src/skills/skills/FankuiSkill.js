/**
 * FankuiSkill - 反馈（司马懿）
 *
 * 技能描述：当你受到伤害后，你可以获得伤害来源的一张牌。
 * 技能类型：主动技（type: 'active'，受到伤害后询问发动）
 * 触发时点：afterDamage（受伤害后时点）
 * 效果：
 *   1. 询问发动
 *   2. 选 source 的一张手牌或装备
 *   3. 获得该牌
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.executeFankui (SkillExecutor.js:658-716) 的完整流程
 * - 走 P3 卡牌转移统一入口（takeCardFromHand / takeCardFromEquip）
 * - 不限次（maxUses: null），不需要 getSkillLimit 检查
 *
 * 时点设计：
 * - 用 afterDamage（受伤害后时点，与奸雄/刚烈/遗计共用）
 * - GameEngine.handleTimingAfterDamage 加 skillMigration.fankui 守卫
 *
 * AI 决策（智能 AI）：
 *   - source 无牌 → 不发动
 *   - source 有手牌 → 获得价值最低的手牌
 *   - source 无手牌但有装备 → 获得第一个装备
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.fankui 开关切换）：
 * - SkillExecutor.executeFankui (SkillExecutor.js:658-716)
 * - GameEngine.handleTimingAfterDamage 反馈分支 (GameEngine.js:5534-5548)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='afterDamage'，与新类一致
 * - 客户端无 takeCardFromEquip 统一入口，需对齐
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

export const FANKUI_META = {
    id: 'fankui',
    name: '反馈',
    heroId: 'simayi',
    source: SKILL_SOURCES.HERO,
    behavior: SKILL_BEHAVIORS.ACTIVE,
    triggers: ['afterDamage'],
    revealBehavior: 'prompt',
    description: '当你受到伤害后，你可以获得伤害来源一张牌',
    isLordSkill: false
};

export class FankuiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...FANKUI_META,
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['afterDamage']
        }, engine);
    }

    /**
     * 暗将状态下允许时点触发（2026-07-25 架构修复）
     * 反馈亮将时机=自己受到伤害后询问发动（onAfterDamage 内部 checkAndRevealForSkill 亮将）
     * 重写返回 true，让 _collectTimingCandidates 的 isHidden 守卫放行
     */
    shouldDispatchWhenHidden() {
        return true;
    }

    /**
     * 受到伤害后时点：反馈发动逻辑
     * 完美复刻 SkillExecutor.executeFankui 的完整流程
     *
     * @param {object} ctx - afterDamage 上下文 { target, source, amount, type, ... }
     * @param {Player} self - 技能拥有者（受伤害者）
     */
    async onAfterDamage(ctx, self) {
        const e = this.engine;
        const { target, source } = ctx;
        if (!self || self.isDead) return;
        if (!self.hasSkill('反馈')) return;
        // Bug #3 同类修复：反馈规则为"当你受到伤害后"，self 必须是 target（受害者）
        // 防止悲歌等"任意角色响应"型技能分发时误触发反馈
        if (!target || target.id !== self.id) return;
        if (!source || source.isDead) return;

        // 修复（2026-07-13）：铁索连环传导伤害时，伤害来源沿用原始来源（火杀使用者）。
        //   当传导链路回到使用者自身时，形成"self 受到来自 self 的伤害"。
        //   官方规则：反馈只能从"伤害来源"获得牌，自身不能成为自身的伤害来源。
        //   守卫：source === self 时直接 return，避免反馈自身牌
        if (source === self) return;

        // 1. 守卫：source 是否有牌（手牌或装备）
        const sourceHandCards = source.handCards || [];
        const sourceEquipEntries = Object.entries(source.equipments || {}).filter(([, equip]) => equip);
        if (sourceHandCards.length === 0 && sourceEquipEntries.length === 0) return;

        // 2. 询问发动
        const useFankui = await e.askSkillUse(self, {
            responseType: 'fankui',
            skillName: '反馈',
            reason: `你受到了${source.name}的伤害，是否发动【反馈】获得其一张牌？`,
            sourcePlayerId: source.id
        });
        if (!useFankui) return;

        // 3. 暗双将亮将
        e.checkAndRevealForSkill(self, '反馈');

        // 4. 选 source 一张牌
        const pickResult = await e.requestPlayerChoice(self, 'fankui_select', {
            aiChoice: () => {
                // 使用通用辅助函数：获取对方 1 张牌，选价值最高（take 场景）
                // 自动考虑持有者 + 获取者的技能修饰器
                const allSourceCards = [...sourceHandCards, ...sourceEquipEntries.map(([, eq]) => eq)];
                const best = this.pickBestCardsForAction(allSourceCards, {
                    target: source,
                    taker: self,
                    scenario: 'take',
                    count: 1,
                    pick: 'high',
                    context: { evaluator: self, gameState: this.engine?.getGameState?.() }
                });
                const card = best[0] || allSourceCards[0];
                if (!card) return { card: null };
                // 判断是手牌还是装备
                const equipEntry = sourceEquipEntries.find(([, eq]) => eq.id === card.id);
                if (equipEntry) {
                    return { card, cardType: 'equip', equipSlot: equipEntry[0] };
                }
                return { card, cardType: 'hand', equipSlot: null };
            },
            emitData: {
                reason: `发动【反馈】，请选择获取${source.name}的哪张牌`,
                targetPlayerId: source.id,
                targetHandCardCount: sourceHandCards.length,
                availableCards: [...sourceHandCards, ...sourceEquipEntries.map(([, eq]) => eq)].map(c => c.toJSON ? c.toJSON() : c),
                faceDownCount: sourceHandCards.length
            },
            parseResponse: (resp) => {
                if (!resp.cardId) return null;
                let card = sourceHandCards.find(c => c.id === resp.cardId);
                if (card) return { card, cardType: 'hand', equipSlot: null };
                for (const [slot, equip] of sourceEquipEntries) {
                    if (equip && equip.id === resp.cardId) return { card: equip, cardType: 'equip', equipSlot: slot };
                }
                return null;
            }
        });

        if (!pickResult) {
            e.log(`${e.getPlayerLogName(self)} 放弃选择反馈目标牌`, 'system');
            return;
        }

        const { card, cardType, equipSlot } = pickResult;

        // 5. 日志 + 技能事件
        e.log(`${e.getPlayerLogName(self)} 发动【反馈】，获得${e.getPlayerLogName(source)}的${Utils.formatCard(card)}`, 'skill', {
            playerId: self.id,
            skill: 'fankui',
            sourceId: source.id,
            cardName: card.name || card.key
        });
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'fankui',
            targets: [source.id],
            card: e.serializeCard ? e.serializeCard(card) : card,
            timestamp: Date.now()
        });

        // 6. 获得该牌（手牌走 takeCardFromHand，装备走 takeCardFromEquip）
        if (cardType === 'equip' && equipSlot) {
            await e.takeCardFromEquip(source, equipSlot, self, { reason: 'fankui' });
        } else {
            await e.takeCardFromHand(source, card, self, { reason: 'fankui' });
        }

        e.emit('card_stolen', {
            sourceId: self.id,
            targetId: source.id,
            card: e.serializeCard ? e.serializeCard(card) : card,
            reason: 'fankui',
            timestamp: Date.now()
        });
    }

    /**
     * 智能 AI 决策
     * @param {Player} self
     * @param {object} ctx
     * @param {object} env
     * @returns {{ activate: boolean, reason: string }}
     */
    aiShouldActivate(self, ctx, env) {
        const { source } = ctx;
        if (!source || source.isDead) return { activate: false, reason: 'no_source' };
        const hasHand = (source.handCards || []).length > 0;
        const hasEquip = Object.values(source.equipments || {}).some(e => e);
        if (!hasHand && !hasEquip) return { activate: false, reason: 'source_no_card' };
        return { activate: true, reason: 'fankui_smart' };
    }
}
