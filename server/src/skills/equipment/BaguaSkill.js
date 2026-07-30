/**
 * BaguaSkill - 八卦阵（防具装备技能）
 *
 * 技能描述：装备后，当你需要使用或打出【闪】时，可以进行判定，若为红色，视为你使用或打出了一张【闪】。
 * 技能类型：装备技能（被动，需要时点询问）
 * 触发时点：producingShan（出闪时点 - 步 3）
 *
 * 设计说明（P1 装备技能类化迁移）：
 * - 完美复刻 GameEngine.handleTimingProducingShan 中的八卦阵逻辑 (GameEngine.js:5382-5450)
 *   旧实现：
 *     1. 装备检查（装备自动路由，无分支 if）
 *     2. askSkillUse 询问发动
 *     3. performJudge 判定
 *     4. 判定红 → 构造 virtualShan + 设置 context.responded = true
 *     5. 判定黑 → 仍然需要出闪
 * - 通过 EquipmentSkill.isEquipped() 自动过滤
 *
 * 官方规则：
 * - 装备八卦阵 → 需要出闪时，可判定 → 红桃/方块成功 → 视为出闪
 * - 一次响应仅能触发一次（responded = true 后不再触发）
 *
 * 时点设计：
 * - producingShan 时点（已存在，GameEngine.handleTimingProducingShan 触发）
 * - ctx = { player, responded, shan, source, ... }
 * - 八卦阵命中 → 设置 responded = true + shan = virtualShan
 *
 * AI 决策：
 * - 红桃概率 1/2，黑桃/梅花/方块各 1/4
 * - 装备八卦阵且需要出闪 → AI 几乎总是发动（白拿）
 *
 * 旧实现位置（保留作为兜底，本类通过 SkillRegistry dispatch 替代）：
 * - GameEngine.handleTimingProducingShan 中的八卦阵分支（已在 P1 阶段迁移完成）
 */

import { EquipmentSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class BaguaSkill extends EquipmentSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            type: SKILL_TYPES.NORMAL,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['producingShan']
        }, engine);
    }

    /**
     * 检查玩家是否装备八卦阵
     */
    isEquipped(player) {
        return Boolean(
            player && player.equipments && player.equipments.armor &&
            player.equipments.armor.key === 'bagua'
        );
    }

    /**
     * producingShan 时点：装备八卦阵 → 可判定代替闪
     * @param {object} ctx - producingShan 上下文 { player, responded, shan, ignoreArmor, ... }
     * @param {Player} player - 需要出闪的玩家
     *
     * 青釭剑无视防具（2026-07-15 修复）：
     *   - 攻击者装备青釭剑时，ignoreArmor=true 由 ShaUseSystem → ShanResponseSystem 传递
     *   - 八卦阵是防具技能，应被青釭剑无视，直接跳过不触发判定
     *   - 与 RenwangSkill/TengjiaSkill 在 beforeShaResolve 时点检查 ignoreArmor 保持一致
     */
    async onProducingShan(ctx, player) {
        if (!ctx || !player || player.isDead) return;
        if (ctx.responded) return;

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 八卦阵只对"需要出闪的玩家"生效，非出闪玩家的八卦阵实例直接跳过
        if (!this.isOwnedBy(ctx.player)) return;

        // 青釭剑无视防具 → 八卦阵不触发
        if (ctx.ignoreArmor) return;

        const e = this.engine;

        const useBagua = await e.askSkillUse(player, {
            responseType: 'bagua',
            skillName: '八卦阵',
            reason: '是否发动【八卦阵】进行判定？若判定为红色则视为打出【闪】。'
        });

        if (!useBagua) return;

        const baguaJudgeCard = {
            name: '八卦阵',
            key: 'bagua',
            toJSON() { return { name: '八卦阵', key: 'bagua' }; }
        };
        const judgeCard = await e.performJudge(player, baguaJudgeCard);
        if (!judgeCard) return;

        const isRed = judgeCard.suit === 'heart' || judgeCard.suit === 'diamond';
        e.emit('equip_effect', { playerId: player.id, equip: '八卦阵', message: '八卦阵：进行判定' });

        if (!isRed) {
            // 修复（2026-07-09）：JudgeSystem.performJudge 已输出"【八卦阵】判定结果：未通过"
            // 此处不再重复判定结果，且"需要打出【闪】"是默认行为无需额外说明
            return;
        }

        // 修复（2026-07-09）：JudgeSystem 已输出"判定结果：通过"，此处只输出效果
        e.log(`${e.getPlayerLogName(player)} 【八卦阵】视为打出【闪】`, 'system');
        await e.sleep(800);

        // 构造虚拟闪：归属 player（被响应者）
        const virtualShan = {
            key: 'shan',
            name: '闪',
            type: 'basic',
            _virtual: true,
            _viaSkill: '八卦阵',
            toJSON() {
                return {
                    key: 'shan',
                    name: '闪',
                    type: 'basic',
                    _virtual: true,
                    _viaSkill: '八卦阵'
                };
            }
        };

        // 标记 ctx：八卦阵出闪成功
        // 字段约定：ctx.virtualShan（ShanResponseSystem 读取此字段） + ctx.viaSkill
        ctx.responded = true;
        ctx.virtualShan = virtualShan;
        ctx.responderId = player.id;
        ctx.viaSkill = 'bagua';
    }

    /**
     * AI 决策：装备八卦阵 + 需要出闪 → 几乎总是发动（白拿，50% 概率）
     * 仅当 AI 玩家手牌充裕（≥3 张）时不发动（保留手牌）
     */
    aiShouldActivate(player, context) {
        const handSize = (player.handCards || []).length;
        if (handSize >= 3) {
            return { activate: false, reason: 'preserve_hand' };
        }
        return { activate: true, reason: 'free_50_percent' };
    }

    /**
     * 判定生效判定钩子（第 25 批 2026-07-09）
     *
     * 八卦阵规则：判定结果为红色（红桃/方块）→ 生效（视为出闪）
     *
     * @param {object} judgeCard - 判定牌对象（含 key/name）
     * @param {object} resultCard - 判定结果牌
     * @returns {boolean|null} true=红色生效 / false=黑色未生效 / null=非八卦阵判定
     */
    checkJudgeEffectiveness(judgeCard, resultCard) {
        if (judgeCard?.key !== 'bagua') return null;
        return resultCard?.suit === 'heart' || resultCard?.suit === 'diamond';
    }
}

/**
 * 八卦阵技能元数据
 */
export const BAGUA_META = {
    id: 'bagua',
    name: '八卦阵',
    source: SKILL_SOURCES.EQUIPMENT,
    type: SKILL_TYPES.NORMAL,
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: null,
    triggers: ['producingShan'],
    revealBehavior: 'auto',
    description: '装备后，当你需要使用或打出【闪】时，可以进行判定，若为红色，视为你使用或打出了一张【闪】。'
};
