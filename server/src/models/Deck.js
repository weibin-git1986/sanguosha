import { DECK_CONFIG } from '../config/deck_config.js';
import { secureShuffle } from '../utils/SecureRandom.js';

export const CARD_TEMPLATES = {
    sha: { key: 'sha', name: '杀', type: 'basic', usageType: 'target', needTarget: true, colorBySuit: true, targetType: 'enemy', description: '出牌阶段对攻击范围内的一名角色使用，造成1点伤害', damage: 1, element: 'normal' },
    huosha: { key: 'huosha', name: '火杀', type: 'basic', usageType: 'target', needTarget: true, colorBySuit: true, targetType: 'enemy', description: '出牌阶段使用，对攻击范围内一名角色造成1点火焰伤害', damage: 1, element: 'fire' },
    leisha: { key: 'leisha', name: '雷杀', type: 'basic', usageType: 'target', needTarget: true, colorBySuit: true, targetType: 'enemy', description: '出牌阶段使用，对攻击范围内一名角色造成1点雷电伤害', damage: 1, element: 'thunder' },
    bing_sha: { key: 'bing_sha', name: '冰杀', type: 'basic', usageType: 'target', needTarget: true, colorBySuit: true, targetType: 'enemy', description: '出牌阶段使用，对攻击范围内一名角色造成1点冰霜伤害', damage: 1, element: 'ice' },
    shan: { key: 'shan', name: '闪', type: 'basic', usageType: 'response', needTarget: false, color: 'red', description: '当成为【杀】的目标时，可以打出抵消伤害' },
    tao: { key: 'tao', name: '桃', type: 'basic', usageType: 'self', needTarget: false, color: 'red', description: '出牌阶段使用回复1点体力，或在濒死时救活自己' },
    jiu: { key: 'jiu', name: '酒', type: 'basic', usageType: 'self', needTarget: false, color: 'black', description: '出牌阶段使用，本回合下一张【杀】伤害+1；或在濒死时救活自己' },
    wuzhong: { key: 'wuzhong', name: '无中生有', type: 'trick', usageType: 'self', needTarget: false, color: 'black', description: '摸两张牌' },
    guohe: { key: 'guohe', name: '过河拆桥', type: 'trick', usageType: 'target', needTarget: true, color: 'red', targetType: 'enemy', description: '弃置目标角色区域里的一张牌' },
    shunshou: { key: 'shunshou', name: '顺手牵羊', type: 'trick', usageType: 'target', needTarget: true, color: 'red', targetType: 'enemy', description: '获得距离为1的目标角色区域里的一张牌' },
    juedou: { key: 'juedou', name: '决斗', type: 'trick', usageType: 'target', needTarget: true, color: 'red', targetType: 'enemy', description: '与目标角色轮流打出【杀】，先不打出者受到1点伤害' },
    nanman: { key: 'nanman', name: '南蛮入侵', type: 'trick', usageType: 'aoe', needTarget: false, color: 'black', description: '所有其他角色需打出【杀】，否则受到1点伤害' },
    wanjian: { key: 'wanjian', name: '万箭齐发', type: 'trick', usageType: 'aoe', needTarget: false, color: 'red', description: '所有其他角色需打出【闪】，否则受到1点伤害' },
    taoyuan: { key: 'taoyuan', name: '桃园结义', type: 'trick', usageType: 'aoe', needTarget: false, color: 'red', description: '所有角色回复1点体力' },
    wugu: { key: 'wugu', name: '五谷丰登', type: 'trick', usageType: 'aoe', needTarget: false, color: 'red', description: '从牌堆顶亮出牌，每名角色选择并获得其中一张' },
    wuxie: { key: 'wuxie', name: '无懈可击', type: 'trick', usageType: 'response', needTarget: false, color: 'black', description: '抵消一张锦囊牌的效果' },
    lebusishu: { key: 'lebusishu', name: '乐不思蜀', type: 'trick', usageType: 'delay', needTarget: true, color: 'red', targetType: 'enemy', description: '判定不为红桃则跳过出牌阶段' },
    bingliang: { key: 'bingliang', name: '兵粮寸断', type: 'trick', usageType: 'delay', needTarget: true, color: 'black', targetType: 'enemy', description: '判定不为梅花则跳过摸牌阶段' },
    shandian: { key: 'shandian', name: '闪电', type: 'trick', usageType: 'delay', needTarget: false, color: 'black', description: '判定黑桃2-9则受到3点伤害' },
    huogong: { key: 'huogong', name: '火攻', type: 'trick', usageType: 'target', needTarget: true, color: 'red', targetType: 'any', description: '目标展示手牌，弃同花色手牌造成1点火焰伤害' },
    tiesuo: { key: 'tiesuo', name: '铁索连环', type: 'trick', usageType: 'target', needTarget: true, color: 'black', description: '横置一至两名角色', canRecast: true },
    jiedao: { key: 'jiedao', name: '借刀杀人', type: 'trick', usageType: 'target', needTarget: true, color: 'red', targetType: 'enemy', description: '令有武器牌的角色对另一角色使用杀，否则获得其武器' },
    zhuge: { key: 'zhuge', name: '诸葛连弩', type: 'equip', subtype: 'weapon', range: 1, needTarget: false, color: 'red', description: '攻击范围1，出牌阶段可以使用任意张【杀】' },
    qinggang: { key: 'qinggang', name: '青釭剑', type: 'equip', subtype: 'weapon', range: 2, needTarget: false, color: 'black', description: '攻击范围2，使用【杀】时无视目标防具' },
    qinglong: { key: 'qinglong', name: '青龙偃月刀', type: 'equip', subtype: 'weapon', range: 3, needTarget: false, color: 'black', description: '攻击范围3，【杀】被【闪】抵消后可继续出【杀】' },
    zhangba: { key: 'zhangba', name: '丈八蛇矛', type: 'equip', subtype: 'weapon', range: 3, needTarget: false, color: 'black', description: '攻击范围3，可将两张手牌当作【杀】使用' },
    guanshi: { key: 'guanshi', name: '贯石斧', type: 'equip', subtype: 'weapon', range: 3, needTarget: false, color: 'black', description: '攻击范围3，【杀】被【闪】抵消后可弃置两张牌强制命中' },
    qilin: { key: 'qilin', name: '麒麟弓', type: 'equip', subtype: 'weapon', range: 5, needTarget: false, color: 'black', description: '攻击范围5，使用【杀】命中可弃置目标坐骑' },
    gudingdao: { key: 'gudingdao', name: '古锭刀', type: 'equip', subtype: 'weapon', range: 2, needTarget: false, color: 'black', description: '攻击范围2，若目标没有手牌，伤害+1' },
    cixiong: { key: 'cixiong', name: '雌雄双股剑', type: 'equip', subtype: 'weapon', range: 2, needTarget: false, color: 'black', description: '攻击范围2，对异性目标使用时可令其弃牌或让你摸牌' },
    zhuque: { key: 'zhuque', name: '朱雀羽扇', type: 'equip', subtype: 'weapon', range: 4, needTarget: false, color: 'red', description: '攻击范围4，可将普通杀当火杀使用' },
    hanbing: { key: 'hanbing', name: '寒冰剑', type: 'equip', subtype: 'weapon', range: 2, needTarget: false, color: 'black', description: '攻击范围2，伤害改弃牌' },
    fangtian: { key: 'fangtian', name: '方天画戟', type: 'equip', subtype: 'weapon', range: 4, needTarget: false, color: 'black', description: '攻击范围4，最后手牌可指定三名目标' },
    bagua: { key: 'bagua', name: '八卦阵', type: 'equip', subtype: 'armor', needTarget: false, color: 'red', description: '判定红色视为打出【闪】' },
    renwang: { key: 'renwang', name: '仁王盾', type: 'equip', subtype: 'armor', needTarget: false, color: 'black', description: '黑色【杀】对你无效' },
    tengjia: { key: 'tengjia', name: '藤甲', type: 'equip', subtype: 'armor', needTarget: false, color: 'black', description: '普通【杀】无效，火焰伤害+1' },
    baiyin: { key: 'baiyin', name: '白银狮子', type: 'equip', subtype: 'armor', needTarget: false, color: 'black', description: '伤害限1，失去时回复1点体力' },
    chitu: { key: 'chitu', name: '赤兔', type: 'equip', subtype: 'horseMinus', distance: -1, needTarget: false, color: 'red', description: '距离-1' },
    dawan: { key: 'dawan', name: '大宛', type: 'equip', subtype: 'horseMinus', distance: -1, needTarget: false, color: 'black', description: '距离-1' },
    zixing: { key: 'zixing', name: '紫骍', type: 'equip', subtype: 'horseMinus', distance: -1, needTarget: false, color: 'red', description: '距离-1' },
    dilu: { key: 'dilu', name: '的卢', type: 'equip', subtype: 'horsePlus', distance: 1, needTarget: false, color: 'black', description: '被距离+1' },
    zhuahuang: { key: 'zhuahuang', name: '爪黄飞电', type: 'equip', subtype: 'horsePlus', distance: 1, needTarget: false, color: 'red', description: '被距离+1' },
    jueying: { key: 'jueying', name: '绝影', type: 'equip', subtype: 'horsePlus', distance: 1, needTarget: false, color: 'black', description: '被距离+1' },
    hualiu: { key: 'hualiu', name: '骅骝', type: 'equip', subtype: 'horsePlus', distance: 1, needTarget: false, color: 'red', description: '被距离+1' }
};

/**
 * 根据花色推导卡牌颜色（C2 修复：统一按 suit 推导，避免 template.color 与 suit 冲突）
 *
 * 修复背景：
 *   旧实现优先使用 template.color，导致部分卡牌（如闪电模板 color:'black' 但
 *   存在 ♥Q 红色花色实例）的 color 字段与 suit 字段矛盾。武圣将 ♥Q 闪电当杀
 *   使用时，isRedCard 看 suit 判定为红色（允许转换），但仁王盾看 card.color
 *   判定为黑色（错误阻挡），造成转化杀颜色不一致的 bug。
 *
 * 修复方案（用户确认方案 A）：
 *   所有卡牌一律按实际花色推导颜色，不再使用模板硬编码的 color 字段。
 *   红桃花色/方块花色 → 'red'；黑桃/梅花 → 'black'。
 *
 * 影响范围：
 *   - 非杀类卡牌（锦囊/装备等）的 color 字段会随实际花色变化
 *   - 依赖 card.color 的逻辑（仁王盾、藤甲、武圣转化等）将获得一致的颜色信息
 *   - 不影响 colorBySuit 字段本身（仍保留用于标识"是否按花色决定颜色"的语义）
 *
 * @param {string} suit - 花色：heart/diamond/spade/club
 * @param {object} template - 卡牌模板（保留参数兼容性，但不再使用其 color 字段）
 * @returns {string} 'red' 或 'black'
 */
function getCardColor(suit, template) {
    // 统一按实际花色推导颜色，不再使用模板硬编码的 color 字段
    return (suit === 'heart' || suit === 'diamond') ? 'red' : 'black';
}

export class Card {
    constructor(data = {}) {
        this.id = data.id || this.generateId();
        this.key = data.key || data.cardKey || 'unknown';
        this.name = data.name || '未知卡牌';
        this.type = data.type || 'basic';
        this.subtype = data.subtype || null;
        this.suit = data.suit || 'spade';
        this.rank = data.rank || 'A';
        this.usageType = data.usageType || 'target';
        this.color = data.color || 'red';
        this.targetType = data.targetType || 'enemy';
        this.needTarget = data.needTarget !== undefined ? data.needTarget : true;
        this.description = data.description || '';
        this.element = data.element || null;
        this.range = data.range || null;
        this.damage = data.damage || null;
        this.distance = data.distance || null;
        this.canRecast = data.canRecast !== undefined ? data.canRecast : false;
        this.colorBySuit = data.colorBySuit !== undefined ? data.colorBySuit : false;
    }

    generateId() {
        return 'card_' + Date.now() + '_' + Math.random().toString(36).substring(2, 11);
    }

    toJSON() {
        return {
            id: this.id,
            key: this.key,
            name: this.name,
            type: this.type,
            subtype: this.subtype,
            suit: this.suit,
            rank: this.rank,
            usageType: this.usageType,
            color: this.color,
            targetType: this.targetType,
            needTarget: this.needTarget,
            description: this.description,
            element: this.element,
            range: this.range,
            damage: this.damage,
            distance: this.distance,
            canRecast: this.canRecast,
            colorBySuit: this.colorBySuit
        };
    }

    static fromJSON(json) {
        return new Card(json);
    }
}

export class Deck {
    constructor() {
        this.cards = [];
        this.discardPile = [];
        this.init();
    }

    init() {
        this.cards = [];
        this.discardPile = [];
        this.buildDeck();
        this.shuffle();
    }

    buildDeck() {
        let cardId = 0;

        for (const config of DECK_CONFIG) {
            const template = CARD_TEMPLATES[config.cardKey];
            if (!template) {
                console.warn(`未知卡牌类型: ${config.cardKey}`);
                continue;
            }

            this.cards.push(new Card({
                ...template,
                id: `card_${cardId++}`,
                suit: config.suit,
                rank: config.rank,
                color: getCardColor(config.suit, template)
            }));
        }
    }

    shuffle() {
        secureShuffle(this.cards);
    }

    draw() {
        if (this.cards.length === 0) {
            this.reshuffleDiscard();
        }
        return this.cards.pop();
    }

    drawMultiple(count) {
        const cards = [];
        for (let i = 0; i < count; i++) {
            const card = this.draw();
            if (card) cards.push(card);
        }
        return cards;
    }

    discard(card) {
        this.discardPile.push(card);
    }

    discardMultiple(cards) {
        this.discardPile.push(...cards);
    }

    reshuffleDiscard() {
        if (this.discardPile.length === 0) return;
        this.cards.push(...this.discardPile);
        this.discardPile = [];
        this.shuffle();
    }

    getRemainingCount() {
        return this.cards.length;
    }

    getDiscardCount() {
        return this.discardPile.length;
    }

    static createCardFromKey(cardKey, suit = null, rank = null) {
        const template = CARD_TEMPLATES[cardKey];
        if (!template) return null;

        if (!suit) {
            const suits = ['spade', 'heart', 'club', 'diamond'];
            suit = suits[Math.floor(Math.random() * suits.length)];
        }
        if (!rank) {
            const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
            rank = ranks[Math.floor(Math.random() * ranks.length)];
        }

        return new Card({
            ...template,
            suit,
            rank,
            color: getCardColor(suit, template)
        });
    }
}
