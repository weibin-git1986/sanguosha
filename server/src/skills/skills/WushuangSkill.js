/**
 * WushuangSkill - 无双（吕布）
 *
 * 技能描述：锁定技，你使用【杀】时，目标需使用两张【闪】才能抵消；
 *          与你【决斗】的角色每次需打出两张【杀】。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发方式：
 *   - 攻击方：shouldRevealForCardUse 钩子（使用杀/决斗时由 askRevealHiddenSkillsForCardUse 询问亮将）
 *   - 被指定方：onBeforeTargeted 时点（被决斗指定时亮将）
 *   - 效果：getRequiredShanCountForSha / getRequiredShaCountForJuedou 查询接口
 *
 * 设计说明（方案 E：技能类化迁移，第 12 批锁定技）：
 * - 通过统一查询接口 getRequiredShanCountForSha / getRequiredShaCountForJuedou 实现
 * - **官方规则完全对齐**：
 *   - 杀场景：目标需要 2 张闪才能抵消
 *   - 决斗场景：对方每次需要出 2 张杀
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 * - 不需持久化状态（无 marker 字段）
 *
 * 亮将时机（2026-07-16 双暗将模式）：
 * - 攻击方亮将：使用杀/决斗时由 askRevealHiddenSkillsForCardUse 询问（shouldRevealForCardUse 钩子）
 * - 被指定方亮将：被决斗指定时通过 onBeforeTargeted 时点触发
 * - 暗将状态下查询接口返回默认值 1（由 SkillRegistry 聚合接口的 isHidden 守卫统一处理）
 * - 亮将后查询接口返回实际值 2
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.wushuang 开关切换）：
 * - GameEngine.executeJuedou (GameEngine.js:2127-2149) modifyJuedouShaNeeded 时点
 * - SkillExecutor.executeWushuang (SkillExecutor.js:522-534, 已死代码)
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS, SHA_KEYS } from '../BaseSkill.js';

export class WushuangSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['beforeTargeted']  // 被决斗指定时亮将
        }, engine);
    }

    /**
     * beforeTargeted 时点处理：被决斗指定时触发亮将
     *
     * 生效条件：
     *   - 当前卡牌为决斗
     *   - target 是本技能拥有者（被决斗指定的一方）
     *   - 技能处于暗将状态
     *
     * 注意：此亮将路径仅覆盖"被决斗指定"场景；
     * "使用杀/决斗"场景由 shouldRevealForCardUse 钩子在用牌前询问亮将
     *
     * @param {object} ctx - { source, target, cardKey, card, ... }
     * @param {Player} player - 被指定的玩家
     */
    onBeforeTargeted(ctx, player) {
        if (!player || player.isDead) return;
        if (!this.isHidden()) return;
        // 仅决斗场景需要被指定方亮将（杀场景由攻击方 shouldRevealForCardUse 处理）
        if (ctx?.cardKey !== 'juedou') return;
        // 仅当 target 是本技能拥有者时亮将
        if (ctx?.target?.id !== this._owner?.id) return;
        // 触发亮将（非异步，由技能类自行管理）
        this._revealForJuedouTargeted();
    }

    /**
     * 被决斗指定时的亮将逻辑
     * 复用 checkAndRevealForSkill 公共入口
     */
    _revealForJuedouTargeted() {
        if (!this.engine) return;
        this.engine.checkAndRevealForSkill(this._owner, 'wushuang', '被决斗指定时亮将');
    }

    /**
     * 声明无双在使用杀/决斗时需要询问亮将
     * 无双对杀（含属性杀）和决斗生效
     *
     * @param {Object} card - 卡牌对象
     * @param {string} cardKey - 卡牌 key（可能是 useAs 转化后的）
     * @returns {boolean}
     */
    shouldRevealForCardUse(card, cardKey) {
        return SHA_KEYS.includes(cardKey) || cardKey === 'juedou';
    }

    /**
     * 使用【杀】时目标需要的【闪】数量
     * 完美复刻 官方规则"你使用【杀】时，目标需使用两张【闪】才能抵消"
     *
     * 第 24 批（2026-06-12）修复：增加 target.isDead 检查
     * 原实现只检查 user.isDead；无双目标已死亡时不应需要闪（杀无意义）
     * 死亡边界：user 或 target 任一死亡 → 返回 1（无双不生效）
     *
     * 暗将守卫已由 SkillRegistry.getRequiredShanCountForSha 统一处理（2026-07-16）
     *
     * @returns {number} 2（无双强制 2 张）
     */
    getRequiredShanCountForSha(user, target, card, ctx) {
        if (user.isDead || target.isDead) return 1;
        // emit skill_activated 供客户端显示技能动画（每次出杀只调用一次，无需去重）
        this._emitSkillActivated(user, target, '无双：目标需打出两张闪');
        return 2;
    }

    /**
     * 决斗中当前需要出杀的一方所需的【杀】数量
     * 官方规则："与你【决斗】的角色每次需打出两张【杀】" — 只有对方需要 2 张
     *
     * 第 36 批修复（2026-07-10）：官方规则对齐
     *   原实现总是返回 2，导致吕布自己作为 attacker（当前需要出杀的一方）时也被要求 2 张杀
     *   官方规则：吕布自己只需 1 张，对方（与吕布决斗的角色）需要 2 张
     *   修复：attacker === this._owner（吕布自己出杀）→ 返回 1（不参与 max 提升）
     *         attacker !== this._owner（对方出杀）→ 返回 2（无双生效）
     *
     * 决斗循环（ImmediateTrickSystem.executeJuedou）：
     *   let attacker = target, defender = initiator;
     *   while: 询问 attacker 出 needShaCount 张杀 → 交换 attacker/defender
     *   所以 attacker 始终是"当前需要出杀的一方"
     *
     * 第 24 批（2026-06-12）：增加 defender.isDead 检查
     * 死亡边界：attacker 或 defender 任一死亡 → 返回 1（无双不生效）
     *
     * 暗将守卫已由 SkillRegistry.getRequiredShaCountForJuedou 统一处理（2026-07-16）
     *
     * @returns {number} 1（吕布自己出杀）/ 2（对方出杀）
     */
    getRequiredShaCountForJuedou(attacker, defender, card, ctx) {
        if (attacker.isDead || defender.isDead) return 1;

        // 吕布自己作为 attacker（当前需要出杀的一方）→ 无双不影响自己，返回 1
        if (this._owner && attacker.id === this._owner.id) return 1;

        // 对方作为 attacker（与吕布决斗的角色）→ 无双生效，返回 2
        // emit skill_activated 供客户端显示技能动画
        // 决斗 while 循环中每轮都会调用，用 card.id 去重避免同一张决斗牌重复 emit
        // targets 取需要出杀的一方（attacker），playerId 取无双重叠方（this._owner）
        this._emitSkillActivated(this._owner, attacker, '无双：对方需打出两张杀', card?.id);
        return 2;
    }

    /**
     * emit skill_activated 事件供客户端显示技能动画
     * @param {Object} owner - 无双拥有者
     * @param {Object} target - 目标（需要出牌的一方）
     * @param {string} message - 提示消息
     * @param {string} [dedupCardId] - 去重用的卡牌 ID（决斗场景用）
     */
    _emitSkillActivated(owner, target, message, dedupCardId) {
        if (!this.engine?.emit || !owner) return;
        // 决斗场景去重：同一张决斗牌只 emit 一次
        if (dedupCardId !== undefined) {
            if (this._lastJuedouEmitCardId === dedupCardId) return;
            this._lastJuedouEmitCardId = dedupCardId;
        }
        this.engine.emit('skill_activated', {
            playerId: owner.id,
            skillId: 'wushuang',
            skillName: '无双',
            targets: target ? [target.id] : [],
            message
        });
        // Bug 17 修复（2026-07-21）：锁定技使用"生效"而非"发动"
        // 复用 LockedSkill.logLockedSkillActivation 公共方法（避免重复字符串拼接）
        this.logLockedSkillActivation(owner);
    }
}

/**
 * 无双技能元数据
 * 与 shared/skills.js 中的 wushuang 元数据完全一致
 */
export const WUSHUANG_META = {
    id: 'wushuang',
    name: '无双',
    source: SKILL_SOURCES.HERO,
    type: 'locked',
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: 'SELF',
    triggers: ['beforeTargeted'],  // 被决斗指定时亮将
    revealBehavior: 'prompt',  // 主动亮将：使用杀/决斗时由 askRevealHiddenSkillsForCardUse 询问（与 shared/skills.js 对齐）
    description: '锁定技，你使用【杀】时，目标需使用两张【闪】才能抵消；与你【决斗】的角色每次需打出两张【杀】。'
};
