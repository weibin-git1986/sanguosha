/**
 * 卡牌 key 常量定义（双端共享）
 *
 * 设计目标：
 * - 统一"杀"等卡牌合集的硬编码清单，避免在 86+ 处重复 ['sha', 'huosha', 'leisha', 'bing_sha']
 * - 服务端通过 vm sandbox 加载（参考 SkillRegistry.__loadSharedData）
 * - 客户端通过 <script> 标签加载，挂到 window
 *
 * 使用约定：
 * - "杀" 是总称，包含普通杀(sha)/火杀(huosha)/雷杀(leisha)/冰杀(bing_sha) 四种变体
 * - 任何"提到杀"的场景都应使用 SHA_KEYS 或 SHA_KEYS_SET，禁止再硬编码清单
 * - 杀之外的卡牌合集（如"延时类锦囊"）按需在此扩展
 *
 * 格式：IIFE 兼容浏览器（window）与 Node.js（module.exports）
 */
(function () {
    'use strict';

    /**
     * 杀的所有变体 key 数组
     * 用途：SHA_KEYS.includes(card.key) / handCards.filter(c => SHA_KEYS.includes(c.key))
     */
    const SHA_KEYS = ['sha', 'huosha', 'leisha', 'bing_sha'];

    /**
     * 杀的所有变体 key Set（频繁查询用，O(1) 查找）
     * 用途：SHA_KEYS_SET.has(card.key)
     */
    const SHA_KEYS_SET = new Set(SHA_KEYS);

    /**
     * 判断一张牌是否为杀（含所有变体）
     * @param {object|string} card - 卡牌对象（取 .key）或卡牌 key 字符串
     * @returns {boolean}
     */
    function isShaCard(card) {
        if (!card) return false;
        const key = typeof card === 'string' ? card : card.key;
        return SHA_KEYS_SET.has(key);
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { SHA_KEYS, SHA_KEYS_SET, isShaCard };
    } else {
        window.SHA_KEYS = SHA_KEYS;
        window.SHA_KEYS_SET = SHA_KEYS_SET;
        window.isShaCard = isShaCard;
    }
})();
