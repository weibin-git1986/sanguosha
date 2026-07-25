/**
 * 卡牌流转 reason 分类（双端共享）
 *
 * 设计目标：
 * - 统一"弃置"vs"使用/转化"的 reason 语义判断，避免落英等"弃置触发"类技能
 *   在各调用点重复硬编码 reason 黑名单
 * - 服务端通过 vm sandbox 加载（参考 SkillRegistry.__loadSharedData）
 * - 客户端通过 <script> 标签加载，挂到 window
 *
 * 背景：
 * - loseCardsFromHandAsync / discardCards 等 API 的 reason 字段由调用方传入，
 *   取值包括 'discard'/'phase'/'use'/'play'/'luanji'/'jieyin'/'guose'/'lianhuan' 等
 * - 落英规则："其他角色**弃置**的牌中的梅花牌"——"弃置"是主动丢弃行为，
 *   不包括转化技的代价牌（乱击/国色/连环/奇袭等将手牌当其他牌**使用**）
 * - 同理延时锦囊使用完进入弃牌堆也不属于"弃置"
 *
 * 分类原则（官方规则对齐）：
 * - DISCARD_REASONS：主动弃牌（弃牌阶段/技能弃牌/死亡弃牌/判定牌进弃牌堆）
 * - USE_REASONS：使用/打出/转化使用（杀/闪/无懈/乱击/国色/连环/奇袭等）
 *
 * 使用约定：
 * - 落英、未来其他"弃置触发"类技能应调用 isDiscardReason(reason) 判断
 * - 新增技能时，若 reason 不在以下分类中，应在此文件扩展并补充注释
 *
 * 格式：IIFE 兼容浏览器（window）与 Node.js（module.exports）
 */
(function () {
    'use strict';

    /**
     * 弃置类 reason：牌作为"弃置"行为进入弃牌堆
     * 落英等"弃置触发"类技能应对这些 reason 触发
     *
     * 通用弃置：
     * - discard：主动弃牌（如过河拆桥弃置装备、技能弃牌）
     * - phase：弃牌阶段弃牌
     * - phase_timeout：弃牌阶段超时自动弃牌
     * - judge：判定牌进入弃牌堆（落英可获得，用户已确认）
     * - death：死亡弃所有牌
     *
     * 技能弃置（技能效果是"弃牌"而非"转化使用"）：
     * - niepan：涅槃弃所有牌
     * - fangzhu：放逐翻面弃牌
     * - kurou：苦肉弃牌
     * - zhiheng：制衡弃牌
     * - jieyin：结姻弃两张手牌（官方规则是"弃置"，非转化使用）
     */
    const DISCARD_REASONS = new Set([
        'discard',
        'phase',
        'phase_timeout',
        'judge',
        'death',
        'niepan',
        'fangzhu',
        'kurou',
        'zhiheng',
        'jieyin'
    ]);

    /**
     * 使用/转化类 reason：牌作为"使用"或"转化使用"的代价进入弃牌堆
     * 落英等"弃置触发"类技能不应对这些 reason 触发
     *
     * 基础使用：
     * - use：使用卡牌（杀/无懈/桃等）
     * - play：打出卡牌（闪响应/杀响应等）
     *
     * 转化技（将手牌当其他牌使用，代价牌属于"使用"而非"弃置"）：
     * - luanji：乱击将2张手牌当万箭齐发使用
     * - guose：国色将锦囊当乐不思蜀使用
     * - lianhuan：连环将梅花牌当铁索连环使用
     * - qixi：奇袭将黑色牌当过河拆桥使用
     * - wusheng：武圣将红色牌当杀使用
     * - longdan：龙胆将闪当杀/杀当闪使用
     *
     * 游戏机制清理（不属于任何玩家"弃置"，落英不触发）：
     * - wugu_remaining：五谷丰登无人选的剩余牌进弃牌堆
     */
    const USE_REASONS = new Set([
        'use',
        'play',
        'luanji',
        'guose',
        'lianhuan',
        'qixi',
        'wusheng',
        'longdan'
    ]);

    /**
     * 判断 reason 是否属于"弃置"语义
     * 用于落英等"弃置触发"类技能过滤非弃置场景
     *
     * @param {string} reason - loseCardsFromHandAsync / discardCards 的 reason 字段
     * @returns {boolean} true 表示是"弃置"行为（落英可触发）
     */
    function isDiscardReason(reason) {
        if (!reason) return true; // 默认无 reason 视为弃置（兼容旧调用）
        return DISCARD_REASONS.has(reason);
    }

    /**
     * 判断 reason 是否属于"使用/转化"语义
     *
     * @param {string} reason
     * @returns {boolean} true 表示是"使用/转化"行为（落英不应触发）
     */
    function isUseReason(reason) {
        if (!reason) return false;
        return USE_REASONS.has(reason);
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { DISCARD_REASONS, USE_REASONS, isDiscardReason, isUseReason };
    } else {
        window.DISCARD_REASONS = DISCARD_REASONS;
        window.USE_REASONS = USE_REASONS;
        window.isDiscardReason = isDiscardReason;
        window.isUseReason = isUseReason;
    }
})();
