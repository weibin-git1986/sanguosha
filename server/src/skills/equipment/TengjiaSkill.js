/**
 * TengjiaSkill - 藤甲（防具装备技能）
 *
 * 技能描述：装备后，【南蛮入侵】【万箭齐发】和普通【杀】对你无效；你受到火焰伤害时，伤害+1。
 * 技能类型：装备技能（被动）
 * 触发时点：beforeShaResolve（杀路径）+ beforeTargeted（AOE 路径）+ onReceivingDamage（火伤+1）
 *
 * 设计说明（P25 修复 — 2026-06-13）：
 * - P1+P2 迁移时只触发 beforeTargeted 时点，但 ShaUseSystem 路径下 ctx.cancelled=true
 *   会导致 result.success=false, error='tengjia'，**不**走 dodged=true 路径
 * - 这破坏了 ShaUseSystem 的语义（杀被防具抵消 = dodged=true, reason='tengjia'）
 * - 修复：TengjiaSkill 监听**两个时点**，按 ctx.cardKey 路由：
 *   - sha 路径 → onBeforeShaResolve（走 ShaUseSystem.handleTimingBeforeShaResolve 的 dispatch）
 *   - AOE 路径 → onBeforeTargeted（走 GameEngine.executeAOE 的 dispatch）
 *
 * 火伤+1 修复（2026-06-27）：
 * - 旧实现只监听 beforeShaResolve + beforeTargeted，缺失"火焰伤害+1"
 * - 客户端 Player.js:854 已实现火伤+1，服务端完全缺失，导致联机模式双端不一致
 * - 修复：新增 onReceivingDamage 时点监听，火焰伤害+1
 * - 同时 DamageSystem.dealDamageAsync 补充 skillRegistry.dispatchTiming('onReceivingDamage', ...)
 *   让装备技能能收到该时点（原只有 triggerTiming，装备技能不会响应）
 *
 * 官方规则：
 * - 藤甲防【南蛮入侵】【万箭齐发】+ 普通【杀】
 * - 藤甲**不防**【火杀】+【雷杀】（火杀能穿透藤甲是新版规则）
 * - 藤甲受到火焰伤害时，伤害+1（火杀、火攻等所有火属性伤害源）
 *
 * 时点设计：
 * - beforeShaResolve 时点（已存在，ShaUseSystem.handleTimingBeforeShaResolve 触发）
 *   ctx = { attacker, target, card, cardColor, damageElement, ignoreArmor, cancelled, ... }
 *   藤甲命中 → ctx.cancelled = true + ctx.cancelReason = 'tengjia'（走 dodged 路径）
 * - beforeTargeted 时点（已存在，GameEngine.executeAOE 触发）
 *   ctx = { source, target, cardKey, cancelled, ... }
 *   藤甲命中 → ctx.cancelled = true + ctx.cancelReason = 'tengjia'（AOE 防具路径）
 * - onReceivingDamage 时点（DamageSystem.dealDamageAsync 触发，装备视角）
 *   ctx = { target, source, amount, type, card, ... }
 *   火焰伤害 → ctx.amount += 1（修改伤害金额）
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
            // 三个时点：杀路径 + AOE 路径 + 火伤+1
            triggers: ['beforeShaResolve', 'beforeTargeted', 'onReceivingDamage']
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

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 藤甲只对"被指定的目标"生效，非目标玩家的藤甲实例直接跳过
        if (!this.isOwnedBy(ctx.target)) return;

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

    /**
     * onReceivingDamage 时点（伤害结算路径）：装备藤甲 → 受到火焰伤害时伤害+1
     * @param {object} ctx - onReceivingDamage 上下文
     *   关键字段：target, source, amount, type ('normal' | 'fire' | 'thunder' | 'poison'), card
     * @param {Player} player - 藤甲装备者（受到伤害的目标）
     *
     * 规则：
     * - 仅对火焰伤害（type='fire'）生效
     * - 青釭剑无视防具时跳过（ignoreArmorInDamage 含 source.id）
     * - 修改 ctx.amount（DamageSystem 会读取该值作为最终伤害）
     */
    async onReceivingDamage(ctx, player) {
        if (!ctx || !player) return;
        // 仅火焰伤害触发
        if (ctx.type !== 'fire') return;
        // 防御性判断：仅 target 视角生效（藤甲装备者受到伤害）
        if (ctx.target !== player) return;

        const e = this.engine;

        // 青釭剑无视防具（与 onBeforeShaResolve 保持一致）
        if (e.ignoreArmorInDamage?.has(ctx.source?.id)) return;

        ctx.amount += 1;
        e.emit('equip_effect', {
            playerId: player.id,
            equip: '藤甲',
            message: `藤甲：受到火焰伤害，伤害+1`
        });
        e.log(`${e.getPlayerLogName(player)} 的【藤甲】受到火焰伤害，伤害+1`, 'skill', {
            playerId: player.id,
            equip: 'tengjia',
            originalAmount: ctx.amount - 1,
            newAmount: ctx.amount
        });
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
    triggers: ['beforeShaResolve', 'beforeTargeted', 'onReceivingDamage'],
    revealBehavior: 'auto',
    description: '装备后，【南蛮入侵】【万箭齐发】和普通【杀】对你无效；你受到火焰伤害时，伤害+1。'
};
