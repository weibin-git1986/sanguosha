/**
 * TengjiaSkill - 藤甲（防具装备技能）
 *
 * 技能描述：装备后，【南蛮入侵】【万箭齐发】和普通【杀】对你无效。
 * 技能类型：装备技能（被动）
 * 触发时点：beforeShaResolve（杀路径）+ beforeTargeted（AOE 路径）
 *
 * 设计说明（P25 修复 — 2026-06-13）：
 * - P1+P2 迁移时只触发 beforeTargeted 时点，但 ShaUseSystem 路径下 ctx.cancelled=true
 *   会导致 result.success=false, error='tengjia'，**不**走 dodged=true 路径
 * - 这破坏了 ShaUseSystem 的语义（杀被防具抵消 = dodged=true, reason='tengjia'）
 * - 修复：TengjiaSkill 监听**两个时点**，按 ctx.cardKey 路由：
 *   - sha 路径 → onBeforeShaResolve（走 ShaUseSystem.handleTimingBeforeShaResolve 的 dispatch）
 *   - AOE 路径 → onBeforeTargeted（走 GameEngine.executeAOE 的 dispatch）
 *
 * 官方规则：
 * - 藤甲防【南蛮入侵】【万箭齐发】+ 普通【杀】
 * - 藤甲**不防**【火杀】+【雷杀】（火杀能穿透藤甲是新版规则）
 *
 * 时点设计：
 * - beforeShaResolve 时点（已存在，ShaUseSystem.handleTimingBeforeShaResolve 触发）
 *   ctx = { attacker, target, card, cardColor, damageElement, ignoreArmor, cancelled, ... }
 *   藤甲命中 → ctx.cancelled = true + ctx.cancelReason = 'tengjia'（走 dodged 路径）
 * - beforeTargeted 时点（已存在，GameEngine.executeAOE 触发）
 *   ctx = { source, target, cardKey, cancelled, ... }
 *   藤甲命中 → ctx.cancelled = true + ctx.cancelReason = 'tengjia'（AOE 防具路径）
 *
 * AI 决策：装备技能，自动触发，无需 aiShouldActivate
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - ShaUseSystem.handleTimingBeforeShaResolve 中 tengjia 分支（已在 P25 批次 1 迁移完成）
 * - GameEngine.executeAOE 中 tengjia 防具分支
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class TengjiaSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            // P25 修复：监听两个时点（杀路径 + AOE 路径）
            triggers: ['beforeShaResolve', 'beforeTargeted']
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
     * beforeShaResolve 时点（杀路径）：装备藤甲 → 普通【杀】对自己无效
     * @param {object} ctx - beforeShaResolve 上下文
     *   关键字段：card (含 key), damageElement ('normal' | 'fire' | 'thunder'), ignoreArmor, cancelled
     * @param {Player} player - 藤甲装备者（成为杀目标的玩家）
     *
     * 防错（P37 修复 — 2026-06-16）：
     * - ShaUseSystem.handleTimingBeforeShaResolve 会**双 dispatch**（attacker + target），
     *   仅靠 isEquipped(player) 过滤会出现"attacker 装备藤甲 → 杀被自己取消"的错误
     * - 防御：藤甲是"防具"，仅 target 视角生效
     *   → 如果 player === ctx.attacker（不是被杀的人），直接 return
     */
    onBeforeShaResolve(ctx, player) {
        if (!ctx || !player) return;
        if (ctx.cancelled) return;

        // 防御性判断（P37）：藤甲仅对 target 生效
        // beforeShaResolve 时点会 dispatch 给 attacker 和 target 双方
        // attacker 装备的藤甲不应该影响"自己使用的杀"对别人的效果
        if (player !== ctx.target) return;

        // 藤甲不防【火杀】【雷杀】
        if (ctx.damageElement && ctx.damageElement !== 'normal') return;
        // 保险：检查 card.key
        if (ctx.card && (ctx.card.key === 'huosha' || ctx.card.key === 'leisha' || ctx.card.key === 'bing_sha')) return;

        // 藤甲防具内不需要关心 ignoreArmor（防具本来就被青釭剑无视）
        // 但青釭剑已经走了 ctx.ignoreArmor = true 防具路径，这里需要尊重
        if (ctx.ignoreArmor) return;

        const e = this.engine;
        e.emit('equip_effect', {
            playerId: player.id,
            equip: '藤甲',
            message: `藤甲：对${player.name}的普通杀无效`
        });
        e.log(`${e.getPlayerLogName(player)} 的【藤甲】使普通【杀】无效`, 'system');

        ctx.cancelled = true;
        ctx.cancelReason = 'tengjia';
    }

    /**
     * beforeTargeted 时点（AOE 路径）：装备藤甲 → 【南蛮入侵】/【万箭齐发】对自己无效
     * @param {object} ctx - beforeTargeted 上下文
     *   关键字段：cardKey ('nanman' | 'wanjian'), cancelled, results
     * @param {Player} player - 藤甲装备者（AOE 目标）
     */
    onBeforeTargeted(ctx, player) {
        if (!ctx || !player) return;
        if (ctx.cancelled) return;

        // 仅处理 AOE 路径（南蛮入侵 / 万箭齐发），杀路径走 onBeforeShaResolve
        if (ctx.cardKey !== 'nanman' && ctx.cardKey !== 'wanjian') return;

        const e = this.engine;
        const cardName = ctx.cardKey === 'nanman' ? '南蛮入侵' : '万箭齐发';

        e.emit('equip_effect', {
            playerId: player.id,
            equip: '藤甲',
            message: `藤甲：【${cardName}】对${player.name}无效`
        });
        e.log(`${e.getPlayerLogName(player)} 的【藤甲】使【${cardName}】无效`, 'system');

        ctx.cancelled = true;
        ctx.cancelReason = 'tengjia';
        // 同时填充 results 条目（让 executeAOE 能直接 push）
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
    triggers: ['beforeShaResolve', 'beforeTargeted'],
    revealBehavior: 'auto',
    description: '装备后，【南蛮入侵】【万箭齐发】和普通【杀】对你无效。'
};
