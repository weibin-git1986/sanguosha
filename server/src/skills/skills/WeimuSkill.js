/**
 * WeimuSkill - 帷幕（贾诩）
 *
 * 技能描述：锁定技，你不能成为黑色锦囊牌的目标。
 *
 * 技能类型：锁定技（type: 'locked'）
 * 触发方式：纯被动（统一查询接口，不监听时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 12 批锁定技）：
 * - 完美复刻 GameEngine.handleTimingBeforeTargeted (GameEngine.js:5211-5216) 的帷幕处理
 * - 通过统一查询接口 canBeTargetedByCard 实现
 * - **官方规则完全对齐**："你不能成为黑色锦囊牌的目标"
 *   - **修复 v2:109 P1 bug**：旧实现错加 `isDelay` 限制（黑色延时锦囊能用，黑色普通锦囊不能用 — 与规则相反）
 *   - 正确实现：所有黑色锦囊（普通 + 延时）都不能成为目标
 * - 锁定技永远发动（aiShouldActivate 默认返回 true）
 * - 不需持久化状态
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.weimu 开关切换）：
 * - GameEngine.handleTimingBeforeTargeted (GameEngine.js:5204-5216)
 * - OnlineSkillHandler.executeWeimu (OnlineSkillHandler.js:606-608, 已死代码)
 * - SkillExecutor.executeWeimu (SkillExecutor.js:640-647, 已死代码)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'（UI 分类字段），无 effectCategory
 * - 元数据已统一为 LOCKED 类型
 */

import { LockedSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class WeimuSkill extends LockedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.PASSIVE,
            triggers: []  // 纯被动，用统一查询接口
        }, engine);
    }

    /**
     * 是否可以被某张卡牌选为目标
     * 完美复刻 官方规则"你不能成为黑色锦囊牌的目标"
     *
     * @param {Player} player - 待作为目标的玩家（即"自己"）
     * @param {string} cardKey - 使用的卡牌 key
     * @param {object} card - 使用的卡牌对象（用于读花色）
     * @returns {boolean} false = 过滤掉（帷幕生效）
     */
    canBeTargetedByCard(player, cardKey, card, ctx) {
        if (player.isDead) return true;
        // 只过滤锦囊（非 basic/equip）
        const isTrick = card?.type === 'trick' || card?.type === 'delayTrick';
        if (!isTrick) return true;
        // 检查花色是否为黑色（黑桃 spade / 梅花 club）
        const suit = card?.suit?.name || card?.suit;
        const isBlack = suit === 'spade' || suit === 'club';
        if (!isBlack) return true;
        // 黑色锦囊 → 过滤
        return false;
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
    triggers: [],
    revealBehavior: 'auto',  // 锁定技在黑色锦囊时自动亮将
    description: '锁定技，你不能成为黑色锦囊牌的目标。'
};
