/**
 * TengjiaSkill - 藤甲（防具装备技能）
 *
 * 技能描述：装备后，【南蛮入侵】【万箭齐发】和普通【杀】对你无效。
 * 技能类型：装备技能（被动）
 * 触发时点：beforeTargeted（成为普通【杀】/AOE 目标前时点）
 *
 * 设计说明（P1 装备技能类化迁移）：
 * - 完美复刻 GameEngine.handleShaResolve 中藤甲防具分支 (GameEngine.js:2177-2183)
 *   旧实现：
 *     const hasTengjia = target.equipments.armor && target.equipments.armor.key === 'tengjia';
 *     if (hasTengjia) { results.push({dodged: true, reason: 'tengjia'}); }
 * - 通过 EquipmentSkill.isEquipped() 自动过滤
 *
 * 官方规则：
 * - 藤甲防【南蛮入侵】【万箭齐发】+ 普通【杀】
 * - 藤甲**不防**【火杀】+【雷杀】（火杀能穿透藤甲是新版规则）
 * - 本类只处理"普通杀"路径（AOE 由 AoeSystem 单独处理）
 *
 * 时点设计：
 * - beforeTargeted 时点（已存在，GameEngine.handleShaResolve 触发）
 * - ctx = { source, target, card, cardKey, cardName, cancelled, cancelReason }
 * - 藤甲命中 → cancelled = true + cancelReason = 'tengjia'
 *
 * AI 决策：装备技能，自动触发，无需 aiShouldActivate
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - GameEngine.handleShaResolve 中的藤甲防具分支（已在 P1 阶段迁移完成）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class TengjiaSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['beforeTargeted']
        }, engine);
    }

    /**
     * 检查玩家是否装备藤甲
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.armor &&
            player.equipments.armor.key === 'tengjia'
        );
    }

    /**
     * beforeTargeted 时点：装备藤甲 → 普通【杀】/【南蛮入侵】/【万箭齐发】对其无效
     * @param {object} ctx - beforeTargeted 上下文
     *   必填字段：source, target, cardKey ('sha' / 'nanman' / 'wanjian'), card
     *   可选字段：cardName（默认从 cardKey 推断）
     * @param {Player} player - 被指定为目标的玩家（藤甲装备者）
     */
    onBeforeTargeted(ctx, player) {
        if (!ctx || !player) return;
        if (ctx.cancelled) return;

        // 仅处理 普通【杀】/【南蛮入侵】/【万箭齐发】路径
        if (ctx.cardKey !== 'sha' && ctx.cardKey !== 'nanman' && ctx.cardKey !== 'wanjian') return;

        // 藤甲不防【火杀】【雷杀】（保留旧语义，待官方规则进一步明确）
        if (ctx.card && (ctx.card.key === 'huosha' || ctx.card.key === 'leisha')) return;

        const cardName = ctx.cardName || (ctx.cardKey === 'sha' ? '杀' : (ctx.cardKey === 'nanman' ? '南蛮入侵' : '万箭齐发'));

        const e = this.engine;
        e.emit('equip_effect', {
            playerId: player.id,
            equip: '藤甲',
            message: `藤甲：【${cardName}】对${player.name}无效`
        });
        e.log(`${e.getPlayerLogName(player)} 的【藤甲】使【${cardName}】无效`, 'system');

        ctx.cancelled = true;
        ctx.cancelReason = 'tengjia';
        // 同时填充 results 条目（让 handleShaResolve / executeAOE 能直接 push）
        if (Array.isArray(ctx.results)) {
            ctx.results.push({
                targetId: player.id,
                responded: false,
                dodged: true,
                reason: 'tengjia'
            });
        }
    }
}

/**
 * 藤甲技能元数据
 */
export const TENGJIA_META = {
    id: 'tengjia',
    name: '藤甲',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['beforeTargeted'],
    revealBehavior: 'auto',
    description: '装备后，【南蛮入侵】【万箭齐发】和普通【杀】对你无效。'
};
