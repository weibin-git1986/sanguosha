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
 * - "锦囊" 包含普通锦囊 + 延时锦囊，任何"提到锦囊"的场景都应使用 TRICK_KEYS / isTrickCard
 * - 杀之外的卡牌合集按需在此扩展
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

    /**
     * 锦囊牌（普通锦囊 + 延时锦囊）的 key 数组
     * 用途：TRICK_KEYS.includes(cardKey) / isTrickCard(card, cardKey)
     *
     * 包含 15 种锦囊：
     *   普通锦囊（12）：wuzhong, guohe, shunshou, juedou, nanman, wanjian, taoyuan, wugu, huogong, tiesuo, jiedao, wuxie
     *   延时锦囊（3）：lebusishu, bingliang, shandian
     */
    const TRICK_KEYS = [
        'wuzhong', 'guohe', 'shunshou', 'juedou', 'nanman', 'wanjian',
        'taoyuan', 'wugu', 'huogong', 'tiesuo', 'jiedao', 'wuxie',
        'lebusishu', 'bingliang', 'shandian'
    ];

    /**
     * 锦囊牌 key Set（频繁查询用，O(1) 查找）
     */
    const TRICK_KEYS_SET = new Set(TRICK_KEYS);

    /**
     * 判断一张牌是否为锦囊牌（含延时锦囊）
     *
     * 转化技场景兼容（修复 Bug 2，2026-07-21）：
     *   - card.type 优先（原牌是锦囊）：覆盖"用真实锦囊牌"的场景
     *   - cardKey 兜底（转化后是锦囊）：覆盖"把非锦囊牌转化为锦囊"的场景
     *     如奇袭把黑色基本牌当过河拆桥使用，card.type='basic' 但 cardKey='guohe'
     *
     * @param {object} card - 卡牌对象（读 .type / .key）
     * @param {string} [cardKey] - 转化后的卡牌 key（可选，转化技场景必传）
     * @returns {boolean}
     */
    function isTrickCard(card, cardKey) {
        if (card?.type === 'trick' || card?.type === 'delayTrick') return true;
        const key = cardKey || (card && card.key);
        return key ? TRICK_KEYS_SET.has(key) : false;
    }

    /**
     * 红色花色集合（红桃 heart / 方块 diamond）
     * 用途：isRedCard 内部判断 + 外部直接访问（如统计红色牌数量）
     */
    const RED_SUITS = new Set(['heart', 'diamond']);

    /**
     * 判断一张牌是否为红色（红桃/方块）
     *
     * 设计目的（修复 Bug 11，2026-07-21）：
     *   - 原实现 DeathSystem.L131/L192 与 JijiuSkill.canConvert 各自重复判断红色牌
     *   - DeathSystem 只检查手牌漏装备牌，导致华佗装备区有红色牌时 canSave=false
     *     根本不进入 onDyingAskCard 时点，急救被"前置短路"
     *   - 提取为公共辅助函数后，DeathSystem/JijiuSkill 共用，消除重复 + 修复漏判
     *
     * P0-2 修复（2026-07-22）：
     *   - 原实现先检查 card.color === 'red' 再检查花色，但 card.color 是卡牌模板的
     *     静态字段（Deck.js CARD_TEMPLATES 中如 guohe: { color: 'red' }），不代表
     *     实际牌实例的花色。过河拆桥 ♠Q 的 card.color 仍为 'red'，导致急救误判黑色牌为红色。
     *   - 修复：只按实际花色判断（红桃/方块 = 红色），不读取 card.color 模板字段。
     *   - 影响范围：JijiuSkill.canConvert、DeathSystem.canSave、JijiangSkill 武圣查牌
     *     全部通过此公共函数一处修复惠及。
     *
     * 兼容性：
     *   - card.suit 兼容字符串或对象两种格式（如 { name: 'heart' } 或 'heart'）
     *
     * @param {object} card - 卡牌对象
     * @returns {boolean}
     */
    function isRedCard(card) {
        if (!card) return false;
        const suit = typeof card.suit === 'object' ? card.suit?.name : card.suit;
        return RED_SUITS.has(suit);
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { SHA_KEYS, SHA_KEYS_SET, isShaCard, TRICK_KEYS, TRICK_KEYS_SET, isTrickCard, RED_SUITS, isRedCard };
    } else {
        window.SHA_KEYS = SHA_KEYS;
        window.SHA_KEYS_SET = SHA_KEYS_SET;
        window.isShaCard = isShaCard;
        window.TRICK_KEYS = TRICK_KEYS;
        window.TRICK_KEYS_SET = TRICK_KEYS_SET;
        window.isTrickCard = isTrickCard;
        window.RED_SUITS = RED_SUITS;
        window.isRedCard = isRedCard;
    }
})();
