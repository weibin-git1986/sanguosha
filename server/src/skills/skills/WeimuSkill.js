/**
 * WeimuSkill - 帷幕（贾诩）
 *
 * 技能描述：锁定技，你不能成为黑色锦囊牌的目标。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发时点：beforeTargeted（成为目标前时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 12 批锁定技 + #9 emit 下沉）：
 * - 完美复刻 GameEngine.handleTimingBeforeTargeted 的帷幕处理（已下沉到本类）
 * - 通过 canBeTargetedByCard 统一查询接口判断 + onBeforeTargeted 时点处理副作用
 * - **官方规则完全对齐**："你不能成为黑色锦囊牌的目标"
 *   - **修复 v2:109 P1 bug**：旧实现错加 `isDelay` 限制（黑色延时锦囊能用，黑色普通锦囊不能用 — 与规则相反）
 *   - 正确实现：所有黑色锦囊（普通 + 延时）都不能成为目标
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 * - 不需持久化状态
 *
 * emit 下沉（2026-06-27）：
 * - 副作用（reveal/log/emit skill_activated/cancelled）从 GameEngine 下沉到本类 onBeforeTargeted
 * - GameEngine.handleTimingBeforeTargeted 改为无条件 dispatchTiming('beforeTargeted', ctx, target)
 *
 * 旧实现位置（已下沉到本类，GameEngine 内联代码已删除）：
 * - GameEngine.handleTimingBeforeTargeted (GameEngine.js, 帷幕分支)
 * - OnlineSkillHandler.executeWeimu (OnlineSkillHandler.js, 已死代码)
 * - SkillExecutor.executeWeimu (SkillExecutor.js, 已死代码)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'（UI 分类字段），无 effectCategory
 * - 元数据已统一为 LOCKED 类型
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS, isTrickCard } from '../BaseSkill.js';

export class WeimuSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: ['beforeTargeted']  // 注册 beforeTargeted 时点
        }, engine);
    }

    /**
     * 是否可以被某张卡牌选为目标（查询接口，AI 选目标用）
     * 完美复刻 官方规则"你不能成为黑色锦囊牌的目标"
     *
     * 修复（2026-07-21 Bug 2）：用 isTrickCard(card, cardKey) 替代 card.type 判断锦囊
     *   根因：转化技场景下 card.type 是原牌类型（如奇袭黑色基本牌→过河拆桥时 card.type='basic'），
     *         原实现 `card?.type === 'trick'` 漏判转化后的锦囊，导致贾诩被奇袭过河拆桥命中。
     *   修复：复用 shared 层 isTrickCard 同时检查 card.type 和 cardKey（转化后的 key），
     *         覆盖"真实锦囊"与"转化为锦囊"两种场景。
     *   花色判断仍读 card.suit（转化技保留原牌花色，黑色基本牌转化为过河拆桥后仍为黑色）。
     *
     * @param {Player} player - 待作为目标的玩家（即"自己"）
     * @param {string} cardKey - 使用的卡牌 key（转化技场景下为转化后的 key，如 useAs）
     * @param {object} card - 使用的卡牌对象（用于读花色；转化技场景下为原牌）
     * @param {object} ctx - 调用上下文（含 source 等）
     * @returns {boolean} false = 过滤掉（帷幕生效）
     */
    canBeTargetedByCard(player, cardKey, card, ctx) {
        if (player.isDead) return true;
        // 只过滤锦囊（含延时锦囊）— 用 isTrickCard 统一辅助函数判断（修复 Bug 2）
        if (!isTrickCard(card, cardKey)) return true;
        // 检查花色是否为黑色（黑桃 spade / 梅花 club）
        const suit = card?.suit?.name || card?.suit;
        const isBlack = suit === 'spade' || suit === 'club';
        if (!isBlack) return true;
        // 黑色锦囊 → 过滤
        return false;
    }

    /**
     * beforeTargeted 时点处理：副作用（reveal/log/emit + cancelled）
     * 下沉自 GameEngine.handleTimingBeforeTargeted 的帷幕分支
     *
     * @param {object} context - { source, target, cardKey, card, cancelled, cancelReason }
     * @param {Player} player - 被选为目标的玩家（即"自己"）
     */
    async onBeforeTargeted(context, player) {
        if (!context || !player || player.isDead) return;
        if (context.cancelled) return;  // 已被其他技能取消

        // 架构修复（P0）：triggerTiming 阶段2 按座次遍历所有玩家
        // 帷幕只对"被指定的目标"生效，非目标玩家的帷幕实例直接跳过
        if (!this.isOwnedBy(context.target)) return;

        const { cardKey, card } = context;
        if (this.canBeTargetedByCard(player, cardKey, card, context)) return;  // 可以成为目标 → 不处理

        const e = this.engine;
        await e.revealHiddenSkillIfNeeded(player, '帷幕');
        // Bug 17 修复（2026-07-21）：锁定技使用"生效"而非"发动"
        // 复用 LockedSkill.logLockedSkillActivation 公共方法（避免重复字符串拼接）
        this.logLockedSkillActivation(player, '不能成为黑色锦囊的目标');
        e.emit('skill_activated', { playerId: player.id, skillId: 'weimu', message: '帷幕：不能成为黑色锦囊的目标' });
        context.cancelled = true;
        context.cancelReason = '目标有帷幕，不能成为黑色锦囊的目标';
    }
}

/**
 * 帷幕技能元数据
 * 与 shared/skills.js 中的 weimu 元数据完全一致
 */
export const WEIMU_META = {
    id: 'weimu',
    name: '帷幕',
    source: SKILL_SOURCES.HERO,
    type: 'locked',
    behavior: SKILL_BEHAVIORS.PASSIVE,
    targetType: 'SELF',
    triggers: ['beforeTargeted'],
    revealBehavior: 'auto',  // 锁定技在黑色锦囊时自动亮将
    description: '锁定技，你不能成为黑色锦囊牌的目标。'
};
