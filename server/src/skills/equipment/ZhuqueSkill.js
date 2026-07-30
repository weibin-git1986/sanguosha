/**
 * ZhuqueSkill - 朱雀羽扇（武器装备技能）
 *
 * 技能描述：装备后，你可以将普通【杀】当【火杀】使用。
 * 技能类型：装备技能（主动，使用杀时可选择转化）
 * 触发时点：useShaConvert（朱雀羽扇专用 - 玩家主动转化时点）
 *
 * 设计说明（P1 装备技能类化迁移 — 批次 1 修复版）：
 * - 复用 skillExecutor.askSkillUse 统一接口（与贯石斧/八卦阵/青囊/寒冰剑同模式）
 * - 修复问题：原实现自行 emit response_required + waitForResponse，未走统一路径
 *
 * 官方规则：
 * - 装备朱雀羽扇 → 使用普通【杀】时可当【火杀】使用
 * - AI 玩家默认转化（白拿属性加成）
 * - 人类玩家自己选择
 *
 * 时点设计：
 * - useShaConvert 时点（已存在）
 * - **特殊处理**：因为该技能需要修改 useCard 的 local useAs 变量，无法纯走 dispatchTiming
 *   采用"显式调用"模式：useCard 检查 `this.skillRegistry.hasPlayerSkill(player, 'zhuque')` 后调用本类
 *   这种混合模式保证：技能类化 + 不破坏现有 useCard 流程
 * - ctx = { player, card, additionalData, zhuqueConverted, useAs, convertedBy }
 *
 * 玩家交互：复用 e.askSkillUse 统一接口
 *   - AI 默认 true（白拿火属性加成，askSkillUse 内部处理）
 *   - 玩家：emit('response_required') + waitForResponse（统一封装）
 *
 * 旧实现位置（保留作为兜底，本类替代后删除）：
 * - GameEngine.useCard 中的朱雀羽扇分支（约 22 行）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class ZhuqueSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['useShaConvert']
        }, engine);
    }

    /**
     * 检查玩家是否装备朱雀羽扇
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.weapon &&
            player.equipments.weapon.key === 'zhuque'
        );
    }

    /**
     * useShaConvert 时点：装备朱雀羽扇 → 可将杀当火杀使用
     * 复用 askSkillUse 统一接口
     *
     * **注意**：本方法**只设置 ctx 标记**，实际 useAs 修改在 GameEngine.useCard 中读取 ctx.zhuqueConverted 后执行
     * 这种"显式 + 隐式"混合模式是 P1 阶段的折中方案，保留在 useCard 的局部变量修改能力
     *
     * @param {object} ctx - useShaConvert 上下文 { player, card, additionalData, zhuqueConverted }
     * @param {Player} player - 使用杀的玩家
     */
    async onUseShaConvert(ctx, player) {
        if (!ctx || !player || player.isDead) return;

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 朱雀羽扇只对"出杀的玩家"生效，非出杀玩家的朱雀羽扇实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;

        // 只处理普通【杀】→ 火杀
        if (!ctx.card || ctx.card.key !== 'sha') return;

        const e = this.engine;

        // 复用 askSkillUse 统一接口（与贯石斧/八卦阵/青囊/寒冰剑同模式）
        const convert = await e.askSkillUse(player, {
            responseType: 'zhuque_convert',
            skillName: '朱雀羽扇',
            reason: '装备【朱雀羽扇】，是否将【杀】当作【火杀】使用？'
        });

        if (convert) {
            ctx.zhuqueConverted = true;
            ctx.useAs = 'huosha';
            ctx.convertedBy = 'zhuque';
            // 转化为火杀后必须传递 element='fire'，否则 ShaUseSystem.execute
            // 会从 additionalData.element || 'normal' 默认取 'normal'，导致火杀造成普通伤害
            ctx.element = 'fire';
        }
    }

    /**
     * AI 决策：默认转化（白拿火属性加成）
     */
    aiShouldActivate(player, context) {
        return { activate: true, reason: 'free_fire_attack' };
    }
}

/**
 * 朱雀羽扇技能元数据
 */
export const ZHUQUE_META = {
    id: 'zhuque',
    name: '朱雀羽扇',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['useShaConvert'],
    revealBehavior: 'auto',
    description: '装备后，你可以将普通【杀】当【火杀】使用。'
};
