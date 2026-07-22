// 转化牌技能公共辅助函数
// 设计目标：
//   1. 不硬编码：转化条件由技能元数据 (SKILL_DATABASE) 的 convertFilter 字段驱动
//   2. 复用基础设施：复用 CARD_DATABASE、SUITS、SHA_KEYS 等已有常量
//   3. 责权清晰：本模块只负责"转化协议"相关的纯函数，不涉及 UI/网络
//   4. 入口统一：所有转化牌技能（武圣/龙胆/奇袭/连环）的转化逻辑都通过本模块查询
//
// 使用方式：
//   import { getConvertibleCards, createEffectiveCard, getValidConvertTargets, getMaxTargetsFor } from './SkillConvertHelper.js'
//   或在浏览器环境下通过 window.SkillConvertHelper 访问
//
// 关联：shared/skills.js 中的 activatable/isConvert/convertTo/convertFilter/convertSourceLabel/convertRecastable 字段

// ==================== 转化过滤函数注册表 ====================
// key 对应 SKILL_DATABASE 中 skillMeta.convertFilter 的值
// 新增转化牌技能时，只需在 SKILL_DATABASE 添加元数据 + 在此处添加过滤函数即可
// 无需修改 Game.selectCard / GameUI / continueActivateSkill 等业务代码

const CONVERT_FILTER_FUNCTIONS = {
    // 武圣：红色牌（红桃/方块）
    'red': (card) => {
        if (!card) return false;
        if (typeof card.isRed === 'function') return card.isRed();
        return card.suit && card.suit.color === 'red';
    },
    // 奇袭：黑色牌（黑桃/梅花）
    'black': (card) => {
        if (!card) return false;
        if (typeof card.isBlack === 'function') return card.isBlack();
        return card.suit && card.suit.color === 'black';
    },
    // 连环：梅花牌
    'club': (card) => {
        if (!card || !card.suit) return false;
        // 兼容 SUITS.CLUB 对象 或 suit.name === '♣' 两种格式
        if (typeof SUITS !== 'undefined' && card.suit === SUITS.CLUB) return true;
        return card.suit.name === '♣' || card.suit === 'club';
    },
    // 龙胆：闪牌（出牌阶段仅 闪→杀）
    'shan': (card) => {
        return card && card.key === 'shan';
    },
    // 国色：方块牌（♦ diamond）
    'diamond': (card) => {
        if (!card || !card.suit) return false;
        if (typeof SUITS !== 'undefined' && card.suit === SUITS.DIAMOND) return true;
        return card.suit.name === '♦' || card.suit === 'diamond';
    },
    // 丈八蛇矛：合牌（任意手牌均可，2 张组合校验由调用方处理）
    // 单卡过滤恒 true，getConvertibleCards 返回所有手牌；选 2 张的组合逻辑由调用方负责
    'combine': (card) => {
        return !!card;
    },
    // 酒诗：无源牌虚拟牌（不消耗手牌，翻面视为使用酒）
    // 单卡过滤恒 false，getConvertibleCards 返回 []；客户端应跳过选牌步骤直接发动
    'unflipped': (card) => {
        return false;
    },
    // 乱击：2 张同花色手牌（单卡过滤恒 true，2 张同花色校验由调用方处理）
    'same_suit_pair': (card) => {
        return !!card;
    },
    // 急救：红色且非桃（回合外将红色牌当桃使用）
    'red_non_tao': (card) => {
        if (!card) return false;
        if (card.key === 'tao') return false;
        if (typeof card.isRed === 'function') return card.isRed();
        return card.suit && card.suit.color === 'red';
    }
};

// ==================== 公共辅助函数 ====================

/**
 * 获取转化过滤函数
 * @param {string} filterKey - SKILL_DATABASE 中 skillMeta.convertFilter 的值
 * @returns {Function|null} 过滤函数 (card) => boolean，未知 key 返回 null
 */
function getConvertFilterFn(filterKey) {
    return CONVERT_FILTER_FUNCTIONS[filterKey] || null;
}

/**
 * 获取玩家手牌中可被某转化牌技能转化的牌
 * @param {Object} player - 玩家对象（客户端 Player）
 * @param {Object} skillMeta - 技能元数据（SKILL_DATABASE 中的条目）
 * @returns {Array} 可转化的手牌数组
 */
function getConvertibleCards(player, skillMeta) {
    if (!player || !player.hand || !skillMeta || !skillMeta.convertFilter) return [];
    const filterFn = getConvertFilterFn(skillMeta.convertFilter);
    if (!filterFn) return [];
    return player.hand.filter(c => filterFn(c));
}

/**
 * 构造转化后的 effectiveCard
 * 复用现有 askForConversion 中的构造逻辑，但由元数据驱动
 * @param {Object} sourceCard - 源牌（被转化的手牌）
 * @param {Object} skillMeta - 技能元数据
 * @returns {Object} 转化后的 effectiveCard（可直接传给 processNormalCardSelect）
 */
function createEffectiveCard(sourceCard, skillMeta) {
    if (!sourceCard || !skillMeta || !skillMeta.convertTo) return sourceCard;

    const targetKey = skillMeta.convertTo;
    const targetData = (typeof CARD_DATABASE !== 'undefined' && CARD_DATABASE[targetKey]) || {};
    const originalCardInfo = {
        id: sourceCard.id,
        key: sourceCard.key,
        name: sourceCard.name,
        suit: sourceCard.suit,
        rank: sourceCard.rank
    };

    return {
        ...sourceCard,
        key: targetKey,
        name: targetData.name || targetKey,
        type: targetData.type || 'basic',
        data: { ...targetData },
        isConvertedCard: true,
        convertedBy: skillMeta.id,
        convertedCards: [originalCardInfo],
        _convertedBy: skillMeta.id
    };
}

/**
 * 获取转化后卡牌的有效目标（联机模式下用于 showSkillTargets 高亮）
 * 单机模式下不需要调用此函数（processNormalCardSelect → showValidTargets 会自动处理）
 * @param {Object} effectiveCard - 转化后的卡牌（createEffectiveCard 的返回值）
 * @param {Object} player - 发动者（当前回合玩家）
 * @param {Object} game - Game 实例（用于计算距离等）
 * @returns {Array} 有效目标玩家数组
 */
function getValidConvertTargets(effectiveCard, player, game) {
    if (!effectiveCard || !effectiveCard.data || !player || !game) return [];
    const targetFilter = effectiveCard.data.targetFilter;
    const players = game.players || [];

    return players.filter(p => {
        if (p.isDead) return false;

        switch (targetFilter) {
            case 'enemyInRange':
                // 杀：攻击范围内的其他角色
                if (p === player) return false;
                return typeof Utils !== 'undefined' && Utils.isInAttackRange(game, player, p);

            case 'enemyWithCards':
                // 过河拆桥：有牌（手牌/装备/判定区）的其他角色
                if (p === player) return false;
                const hasHand = p.hand && p.hand.length > 0;
                const hasEquips = p.equips && Object.values(p.equips).some(e => e);
                const hasJudges = p.judging && p.judging.length > 0;
                return hasHand || hasEquips || hasJudges;

            case 'anyPlayer':
                // 铁索连环：所有存活角色（包括自己，1-2 个目标）
                return true;

            default:
                return false;
        }
    });
}

/**
 * 获取转化后卡牌的最大目标数
 * @param {string} convertTo - 转化目标卡牌 key（skillMeta.convertTo）
 * @returns {number} 最大目标数
 */
function getMaxTargetsFor(convertTo) {
    switch (convertTo) {
        case 'sha':
        case 'huosha':
        case 'leisha':
        case 'bing_sha':
            return 1;  // 杀：单目标
        case 'guohe':
            return 1;  // 过河拆桥：单目标
        case 'tiesuo':
            return 2;  // 铁索连环：1-2 个目标
        default:
            return 1;
    }
}

/**
 * 判断一个技能是否"未亮将但可触发亮将询问"的转化技
 * 双暗将模式下，未亮将的转化技按钮需要显示（高亮）并支持点击触发亮将询问
 * 用于 UI 渲染（GameUI.renderSkillItem）和逻辑判断（Game.activateSkill 响应分支）
 *
 * @param {Object} player - 玩家对象（需有 isDualHeroMode/skills 字段）
 * @param {Object} skill - 技能对象（需有 hidden/isConvert/activatable 字段）
 * @returns {boolean} true=未亮将的转化技（需亮将询问）；false=已亮将或非转化技
 */
function isConvertSkillRevealable(player, skill) {
    return !!(player && player.isDualHeroMode && skill
        && skill.hidden === true
        && skill.isConvert === true
        && skill.activatable === true);
}

// ==================== 导出 ====================

if (typeof window !== 'undefined') {
    window.SkillConvertHelper = {
        CONVERT_FILTER_FUNCTIONS,
        getConvertFilterFn,
        getConvertibleCards,
        createEffectiveCard,
        getValidConvertTargets,
        getMaxTargetsFor,
        isConvertSkillRevealable
    };
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        CONVERT_FILTER_FUNCTIONS,
        getConvertFilterFn,
        getConvertibleCards,
        createEffectiveCard,
        getValidConvertTargets,
        getMaxTargetsFor,
        isConvertSkillRevealable
    };
}
