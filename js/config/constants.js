// 游戏常量配置模块

const CONFIG = {
    PLAYER_COUNT: 4,
    INITIAL_HP: 4,
    INITIAL_CARDS: 4,
    MAX_HAND_CARDS: 20
};

const SUITS = {
    SPADE: { name: '♠', color: 'black', class: 'spade' },
    HEART: { name: '♥', color: 'red', class: 'heart' },
    CLUB: { name: '♣', color: 'black', class: 'club' },
    DIAMOND: { name: '♦', color: 'red', class: 'diamond' }
};

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

const CARD_TYPES = {
    BASIC: 'basic',
    EQUIP: 'equip',
    TRICK: 'trick'
};

const CARD_USAGE_TYPES = {
    SELF: 'self',
    TARGET: 'target',
    RESPONSE: 'response',
    AOE: 'aoe',
    DELAY: 'delay'
};

// 指向性卡牌 key 列表（使用时需要显示指向箭头的卡牌）
// 包括：杀类（4 种）、单目标锦囊、AOE 锦囊
const TARGETED_CARD_KEYS = [
    'sha', 'huosha', 'leisha', 'bing_sha',  // 杀类
    'juedou', 'huogong', 'jiedao', 'tiesuo', // 单目标即时锦囊
    'shunshou', 'guohe',                      // 顺手牵羊/过河拆桥
    'nanman', 'wanjian', 'taoyuan', 'wugu'    // AOE 锦囊
];

const CARD_EFFECT_CATEGORIES = {
    DIRECT_DAMAGE: 'direct_damage',
    ELEMENTAL_DAMAGE: 'elemental_damage',
    DEFENSE: 'defense',
    HEAL: 'heal',
    CONTROL: 'control',
    DRAW_CARDS: 'draw_cards',
    AOE_DAMAGE: 'aoe_damage',
    AOE_HEAL: 'aoe_heal',
    RESPONSE: 'response',
    DELAY_TRICK: 'delay_trick',
    WEAPON: 'weapon',
    ARMOR: 'armor',
    HORSE_MINUS: 'horse_minus',
    HORSE_PLUS: 'horse_plus'
};

const CARD_TARGET_TYPES = {
    ENEMY: 'enemy',
    ALLY: 'ally',
    SELF: 'self',
    ALL: 'all',
    ALL_EXCEPT_SELF: 'all_except_self',
    ANY: 'any',
    ONE_OR_TWO: 'one_or_two'
};

const GAME_CONSTANTS = {
    UI: {
        PHASE_DISPLAY_DURATION: 3000,
        CARD_ANIMATION_DURATION: 800,
        DELAY_AFTER_DRAW: 1500,
        DELAY_AFTER_ACTION: 500,
        AI_THINK_DELAY: 2000,
        AI_ACTION_DELAY: 1500,
        JUDGE_DELAY: 800,
        JUDGE_FLIP_DELAY: 1500,
        JUDGE_RESULT_DELAY: 2000
    },
    
    CARD_SIZES: {
        HAND_CARD: { width: 65, height: 91 },
        DISCARD_CARD: { width: 60, height: 84 },
        OPPONENT_CARD_BACK: { width: 20, height: 28 },
        JUDGE_CARD: { width: 30, height: 40 },
        YIJI_CARD: { width: 70, height: 98 },
        RESPONSE_CARD: { width: 90, height: 126 },
        AVATAR: { width: 90, height: 90 }
    },
    
    CARD_POSITIONS: {
        SUIT_RANK: { top: 3, left: 3 },
        CARD_NAME_CENTER: { top: '50%', left: '50%' },
        TYPE_ICON: { bottom: 3, right: 3 },
        SPECIAL_DISPLAY: { bottom: 8, left: 18 },
        HAND_CARD_MARGIN_LEFT: -16,
        HAND_CARD_HOVER_OFFSET: -15,
        HAND_CARD_SELECTED_OFFSET: -20,
        HAND_CARD_HOVER_SCALE: 1.05,
        HAND_CARD_SELECTED_SCALE: 1.1
    },
    
    RULES: {
        DEFAULT_PLAYER_COUNT: 4,
        DEFAULT_INITIAL_HP: 4,
        DEFAULT_INITIAL_CARDS: 4,
        DEFAULT_MAX_HAND_CARDS: 20,
        LORD_HP_BONUS: 1,
        MIN_PLAYERS: 2,
        MAX_PLAYERS: 8,
        GUANXING_MAX_CARDS: 5
    },
    
    COLORS: {
        RED_SUIT: '#e74c3c',
        BLACK_SUIT: '#2c3e50',
        GOLD: '#ffd700',
        BROWN: '#8b4513',
        DARK_BROWN: '#2c1810'
    },
    
    PHASES: {
        START: { icon: '🌅', text: '回合开始' },
        JUDGE: { icon: '⚖️', text: '判定阶段' },
        DRAW: { icon: '🎴', text: '摸牌阶段' },
        PLAY: { icon: '⚔️', text: '出牌阶段' },
        DISCARD: { icon: '🗑️', text: '弃牌阶段' },
        END: { icon: '🌙', text: '回合结束' }
    },
    
    CARD_TYPE_ICONS: {
        BASIC: '⚔️',
        TRICK: '✨',
        EQUIP: '🛡️'
    },
    
    CARD_TYPE_LABELS: {
        BASIC: '基',
        TRICK: '锦',
        EQUIP: '装'
    },
    
    ELEMENT_NAMES: {
        fire: '火焰',
        thunder: '雷电',
        ice: '冰霜'
    },
    
    FACTION_NAMES: {
        shu: '蜀',
        wei: '魏',
        wu: '吴',
        qun: '群'
    },
    
    FACTION_COLORS: {
        shu: {
            name: '蜀',
            primary: '#922b21',
            secondary: '#c0392b',
            accent: '#e74c3c',
            border: 'rgba(231, 76, 60, 0.6)',
            glow: 'rgba(231, 76, 60, 0.4)',
            text: '#f1c40f',
            gradient: 'linear-gradient(145deg, rgba(146, 43, 33, 0.85), rgba(192, 57, 43, 0.6))'
        },
        wei: {
            name: '魏',
            primary: '#2c3e50',
            secondary: '#34495e',
            accent: '#3498db',
            border: 'rgba(52, 152, 219, 0.6)',
            glow: 'rgba(52, 152, 219, 0.4)',
            text: '#ecf0f1',
            gradient: 'linear-gradient(145deg, rgba(44, 62, 80, 0.85), rgba(52, 73, 94, 0.6))'
        },
        wu: {
            name: '吴',
            primary: '#196f3d',
            secondary: '#27ae60',
            accent: '#2ecc71',
            border: 'rgba(46, 204, 113, 0.6)',
            glow: 'rgba(46, 204, 113, 0.4)',
            text: '#ffffff',
            gradient: 'linear-gradient(145deg, rgba(25, 111, 61, 0.85), rgba(39, 174, 96, 0.6))'
        },
        qun: {
            name: '群',
            primary: '#7f8c8d',
            secondary: '#5d6d7e',
            accent: '#95a5a6',
            border: 'rgba(127, 140, 141, 0.6)',
            glow: 'rgba(127, 140, 141, 0.4)',
            text: '#ffffff',
            gradient: 'linear-gradient(145deg, rgba(127, 140, 141, 0.85), rgba(93, 109, 126, 0.6))'
        }
    },
    
    PLAYER_PANEL_STYLE: {
        heroImageEnabled: true,
        heroImageOpacity: 0.55,
        heroImageBlur: 3,
        defaultDarkHero: 'images/heroes/wujiangbeimian.jpg'
    }
};

const HERO_STATUS = {
    HIDDEN: 'hidden',
    REVEALED: 'revealed'
};

const HERO_SLOT = {
    PRIMARY: 'primary',
    SECONDARY: 'secondary'
};

const DUAL_HERO_CONFIG = {
    RANDOM_HERO_OPTIONS_COUNT: 5,
    SELECT_HERO_COUNT: 2,
    SPECIAL_HP_RULE: { heroCount: 2, bothHp4: 4, resultHp: 5 }
};

function calculateDualHeroHP(heroes) {
    if (!heroes || heroes.length === 0) return 4;
    if (heroes.length === 1) return heroes[0]?.hp ?? 4;

    if (heroes.length === 2) {
        // 防御性 null 检查：联机模式下其他玩家的 heroes[i].data 可能被隐藏为 null
        // 任一武将 hp 缺失时，返回已知的那个或默认 4，避免读取 null.hp 报错
        const hp1 = heroes[0]?.hp;
        const hp2 = heroes[1]?.hp;
        if (hp1 == null && hp2 == null) return 4;
        if (hp1 == null) return hp2;
        if (hp2 == null) return hp1;
        const maxHp = Math.max(hp1, hp2);
        if (hp1 === hp2 && maxHp >= 4) {
            return maxHp + 1;
        }
        return maxHp;
    }
    
    const totalHp = heroes.reduce((sum, h) => sum + (h?.hp ?? 0), 0);
    return Math.round(totalHp / heroes.length);
}

// 辅助函数
function getElementName(element) {
    return GAME_CONSTANTS.ELEMENT_NAMES[element] || '';
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        CONFIG,
        SUITS,
        RANKS,
        CARD_TYPES,
        CARD_USAGE_TYPES,
        CARD_EFFECT_CATEGORIES,
        CARD_TARGET_TYPES,
        TARGETED_CARD_KEYS,
        GAME_CONSTANTS,
        HERO_STATUS,
        HERO_SLOT,
        DUAL_HERO_CONFIG,
        calculateDualHeroHP
    };
}
