/**
 * WushuangSkill - 无双（吕布）
 *
 * 技能描述：锁定技，你使用【杀】时，目标需使用两张【闪】才能抵消；
 *          与你【决斗】的角色每次需打出两张【杀】。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发方式：纯被动（统一查询接口，不监听时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 12 批锁定技）：
 * - 完美复刻 GameEngine.executeJuedou (GameEngine.js:2130-2134) 的 modifyJuedouShaNeeded 时点处理
 * - 通过统一查询接口 getRequiredShanCountForSha / getRequiredShaCountForJuedou 实现
 * - **官方规则完全对齐**：
 *   - 杀场景：目标需要 2 张闪才能抵消
 *   - 决斗场景：对方每次需要出 2 张杀
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 * - 不需持久化状态（无 marker 字段）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.wushuang 开关切换）：
 * - GameEngine.executeJuedou (GameEngine.js:2127-2149) modifyJuedouShaNeeded 时点
 * - SkillExecutor.executeWushuang (SkillExecutor.js:522-534, 已死代码)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端无独立的 executeWushuang，由 trigger='phaseUse' 决定（但实际是杀/决斗时被动）
 * - 元数据已统一为 LOCKED 类型
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class WushuangSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: []  // 纯被动，用统一查询接口
        }, engine);
    }

    /**
     * 使用【杀】时目标需要的【闪】数量
     * 完美复刻 官方规则"你使用【杀】时，目标需使用两张【闪】才能抵消"
     *
     * 第 24 批（2026-06-12）修复：增加 target.isDead 检查
     * 原实现只检查 user.isDead；无双目标已死亡时不应需要闪（杀无意义）
     * 死亡边界：user 或 target 任一死亡 → 返回 1（无双不生效）
     *
     * @returns {number} 2（无双强制 2 张）
     */
    getRequiredShanCountForSha(user, target, card, ctx) {
        if (user.isDead || target.isDead) return 1;
        // 暗双将模式：无双生效时自动亮将（revealBehavior='auto'，fire-and-forget）
        // user 即无双重叠方（SkillRegistry 仅查询 user 的技能实例）
        if (this.engine?.revealHiddenSkillIfNeeded) {
            this.engine.revealHiddenSkillIfNeeded(this._owner || user, '无双').catch(err => {
                console.error('[WushuangSkill] revealHiddenSkillIfNeeded 失败:', err);
            });
        }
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
     * @returns {number} 1（吕布自己出杀）/ 2（对方出杀）
     */
    getRequiredShaCountForJuedou(attacker, defender, card, ctx) {
        if (attacker.isDead || defender.isDead) return 1;

        // 吕布自己作为 attacker（当前需要出杀的一方）→ 无双不影响自己，返回 1
        if (this._owner && attacker.id === this._owner.id) return 1;

        // 对方作为 attacker（与吕布决斗的角色）→ 无双生效，返回 2
        // 暗双将模式：无双生效时自动亮将（revealBehavior='auto'，fire-and-forget）
        if (this.engine?.revealHiddenSkillIfNeeded && this._owner) {
            this.engine.revealHiddenSkillIfNeeded(this._owner, '无双').catch(err => {
                console.error('[WushuangSkill] revealHiddenSkillIfNeeded 失败:', err);
            });
        }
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
        this.engine.log(`${this.engine.getPlayerLogName(owner)} 发动【无双】`, 'skill', { playerId: owner.id, skill: 'wushuang' });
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
    triggers: [],  // 纯被动，用统一查询接口
    revealBehavior: 'auto',  // 锁定技在杀/决斗时自动亮将
    description: '锁定技，你使用【杀】时，目标需使用两张【闪】才能抵消；与你【决斗】的角色每次需打出两张【杀】。'
};
