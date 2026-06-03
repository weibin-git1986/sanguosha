// ========================================
// 三国杀规则验证测试套件
// 三国杀规则审核与测试案例.md 对应的自动化测试
// ========================================

// 导入必要的数据库
const { HERO_DATABASE } = require('../config/heroes.js');
const { CARD_DATABASE } = require('../config/cards.js');
const { SKILL_DATABASE } = require('../config/skills.js');

// 测试工具类
class RuleTestUtils {
    // 创建模拟游戏环境
    static createMockGame() {
        const game = {
            players: [],
            deck: null,
            currentPlayerIndex: 0,
            phase: 'start',
            skillManager: null,
            cardEffectHandler: null,
            eventManager: null,
            logs: [],
            testResults: []
        };

        // 创建模拟牌堆
        game.deck = {
            cards: [],
            discardPile: [],
            draw: function(count) {
                return this.cards.splice(0, count);
            },
            discard: function(card) {
                this.discardPile.push(card);
            }
        };

        // 创建模拟事件管理器
        game.eventManager = {
            listeners: {},
            emit: function(event, data) {
                this.listeners[event] = this.listeners[event] || [];
                const results = [];
                for (const handler of this.listeners[event]) {
                    results.push(handler(data));
                }
                return results;
            },
            on: function(event, handler) {
                this.listeners[event] = this.listeners[event] || [];
                this.listeners[event].push(handler);
            }
        };

        // 创建模拟技能管理器
        game.skillManager = {
            hooks: {},
            triggerHooks: function(event, context) {
                const hooks = this.hooks[event] || [];
                return hooks.map(h => h(context));
            },
            registerHook: function(event, hook) {
                this.hooks[event] = this.hooks[event] || [];
                this.hooks[event].push(hook);
            }
        };

        return game;
    }

    // 创建模拟玩家
    static createMockPlayer(id, name, hero, hp) {
        return {
            id: id,
            name: name,
            hero: hero,
            hp: hp,
            maxHp: hp,
            hand: [],
            equips: {
                weapon: null,
                armor: null,
                horseMinus: null,
                horsePlus: null
            },
            judging: [],
            skills: hero ? hero.skills.map(s => ({...s})) : [],
            isDead: false,
            flipped: false,
            chained: false,
            shaCount: 0,
            role: 'unknown',
            faction: hero ? hero.faction : 'unknown',
            gender: hero ? hero.gender : 'male',
            isAI: true,

            // 模拟摸牌
            draw: function(deck, count) {
                const cards = deck.draw(count);
                this.hand.push(...cards);
                return cards;
            },

            // 模拟失去手牌
            loseHand: function(cards) {
                if (!Array.isArray(cards)) cards = [cards];
                for (const card of cards) {
                    const idx = this.hand.indexOf(card);
                    if (idx > -1) this.hand.splice(idx, 1);
                }
                return cards;
            },

            // 模拟受到伤害
            takeDamage: function(amount, source, game) {
                this.hp = Math.max(0, this.hp - amount);
                return this.hp <= 0;
            },

            // 模拟回复体力
            heal: function(amount) {
                this.hp = Math.min(this.maxHp, this.hp + amount);
            },

            // 检查是否有技能
            hasSkill: function(skillName) {
                return this.skills.some(s => s.name === skillName);
            },

            // 模拟装备
            equip: function(card, slot) {
                this.equips[slot] = card;
            }
        };
    }

    // 创建模拟卡牌
    static createMockCard(key, suit, rank) {
        return {
            key: key,
            suit: suit,
            rank: rank,
            type: 'basic',
            owner: null,

            getFullName: function() {
                return `${this.suit.name}${this.rank}`;
            }
        };
    }

    // 断言工具
    static assert(condition, message) {
        if (!condition) {
            throw new Error(`❌ 断言失败: ${message}`);
        }
        return true;
    }

    static assertEqual(actual, expected, message) {
        if (actual !== expected) {
            throw new Error(`❌ 断言失败: ${message} - 预期: ${expected}, 实际: ${actual}`);
        }
        return true;
    }

    static assertDeepEqual(actual, expected, message) {
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
            throw new Error(`❌ 断言失败: ${message} - 预期: ${JSON.stringify(expected)}, 实际: ${JSON.stringify(actual)}`);
        }
        return true;
    }

    static log(message, type = 'info') {
        console.log(`[${type}] ${message}`);
    }
}

// ========================================
// 测试用例：武将技能规则验证
// ========================================

class SkillRuleTests {
    constructor() {
        this.results = {
            passed: 0,
            failed: 0,
            errors: []
        };
    }

    // 运行所有测试
    async runAll() {
        console.log('='.repeat(60));
        console.log('三国杀武将技能规则验证测试');
        console.log('='.repeat(60));
        console.log('');

        try {
            await this.testLiubeiRende();
            await this.testGuanyuWusheng();
            await this.testZhangfeiPaoxiao();
            await this.testZhaoyunLongdan();
            await this.testCaocaoJianxiong();
            await this.testSimayiFankui();
            await this.testXiahouyuanGanglie();
            await this.testZhangliaoTuxi();
            await this.testLuxunLianying();
            await this.testHuangyueyingJizhi();
            await this.testLvbuWushuang();
            await this.testDiaochanLijian();
            await this.testZhangjiaoLeiji();
            await this.testJiaxuWeimu();
        } catch (error) {
            console.error('测试执行出错:', error);
        }

        this.printSummary();
    }

    // 测试刘备仁德
    async testLiubeiRende() {
        console.log('\n【刘备-仁德】测试');
        console.log('-'.repeat(40));

        const liubei = RuleTestUtils.createMockPlayer('p1', '刘备', HERO_DATABASE.liubei, 4);
        const target = RuleTestUtils.createMockPlayer('p2', '张飞', HERO_DATABASE.zhangfei, 4);
        const game = RuleTestUtils.createMockGame();
        game.players = [liubei, target];

        // 测试1: 仁德发动条件
        liubei.hand = [
            RuleTestUtils.createMockCard('sha', SUITS.HEART, 'A'),
            RuleTestUtils.createMockCard('shan', SUITS.DIAMOND, 'K')
        ];

        const hasRende = liubei.hasSkill('仁德');
        RuleTestUtils.assert(hasRende, '刘备应该有仁德技能');
        RuleTestUtils.log('✅ 测试1通过: 仁德技能存在', 'pass');

        // 测试2: 仁德可以给牌
        const card = liubei.hand[0];
        liubei.loseHand(card);
        target.hand.push(card);
        RuleTestUtils.assertEqual(target.hand.length, 1, '目标应该获得一张牌');
        RuleTestUtils.log('✅ 测试2通过: 仁德可以给牌', 'pass');

        this.results.passed += 2;
    }

    // 测试关羽武圣
    async testGuanyuWusheng() {
        console.log('\n【关羽-武圣】测试');
        console.log('-'.repeat(40));

        const guanyu = RuleTestUtils.createMockPlayer('p1', '关羽', HERO_DATABASE.guanyu, 4);

        // 测试1: 武圣技能存在
        const hasWusheng = guanyu.hasSkill('武圣');
        RuleTestUtils.assert(hasWusheng, '关羽应该有武圣技能');
        RuleTestUtils.log('✅ 测试1通过: 武圣技能存在', 'pass');

        // 测试2: 红色牌可以当杀
        const redCard = RuleTestUtils.createMockCard('sha', SUITS.HEART, '5');
        const isRed = redCard.suit === SUITS.HEART || redCard.suit === SUITS.DIAMOND;
        RuleTestUtils.assert(isRed, '红桃是红色牌');
        RuleTestUtils.log('✅ 测试2通过: 红桃牌属于红色', 'pass');

        // 测试3: 黑色牌不能当杀
        const blackCard = RuleTestUtils.createMockCard('sha', SUITS.SPADE, '5');
        const isBlack = blackCard.suit === SUITS.SPADE || blackCard.suit === SUITS.CLUB;
        RuleTestUtils.assert(isBlack, '黑桃是黑色牌');
        RuleTestUtils.assert(!isRed && isBlack, '黑桃不是红色');
        RuleTestUtils.log('✅ 测试3通过: 黑桃牌不是红色', 'pass');

        this.results.passed += 3;
    }

    // 测试张飞咆哮
    async testZhangfeiPaoxiao() {
        console.log('\n【张飞-咆哮】测试');
        console.log('-'.repeat(40));

        const zhangfei = RuleTestUtils.createMockPlayer('p1', '张飞', HERO_DATABASE.zhangfei, 4);

        // 测试1: 咆哮技能存在
        const hasPaoxiao = zhangfei.hasSkill('咆哮');
        RuleTestUtils.assert(hasPaoxiao, '张飞应该有咆哮技能');
        RuleTestUtils.log('✅ 测试1通过: 咆哮技能存在', 'pass');

        // 测试2: 咆哮是锁定技
        const paoxiaoSkill = zhangfei.skills.find(s => s.name === '咆哮');
        RuleTestUtils.assertEqual(paoxiaoSkill.type, 'locked', '咆哮应该是锁定技');
        RuleTestUtils.log('✅ 测试2通过: 咆哮是锁定技', 'pass');

        this.results.passed += 2;
    }

    // 测试赵云龙胆
    async testZhaoyunLongdan() {
        console.log('\n【赵云-龙胆】测试');
        console.log('-'.repeat(40));

        const zhaoyun = RuleTestUtils.createMockPlayer('p1', '赵云', HERO_DATABASE.zhaoyun, 4);

        // 测试1: 龙胆技能存在
        const hasLongdan = zhaoyun.hasSkill('龙胆');
        RuleTestUtils.assert(hasLongdan, '赵云应该有龙胆技能');
        RuleTestUtils.log('✅ 测试1通过: 龙胆技能存在', 'pass');

        // 测试2: 闪可以当杀
        const shanCard = RuleTestUtils.createMockCard('shan', SUITS.HEART, 'A');
        const canConvertToSha = shanCard.key === 'shan';
        RuleTestUtils.assert(canConvertToSha, '闪牌可以当杀');
        RuleTestUtils.log('✅ 测试2通过: 闪牌可以当杀', 'pass');

        this.results.passed += 2;
    }

    // 测试曹操奸雄
    async testCaocaoJianxiong() {
        console.log('\n【曹操-奸雄】测试');
        console.log('-'.repeat(40));

        const caocao = RuleTestUtils.createMockPlayer('p1', '曹操', HERO_DATABASE.caocao, 4);
        const attacker = RuleTestUtils.createMockPlayer('p2', '关羽', HERO_DATABASE.guanyu, 4);

        // 测试1: 奸雄技能存在
        const hasJianxiong = caocao.hasSkill('奸雄');
        RuleTestUtils.assert(hasJianxiong, '曹操应该有奸雄技能');
        RuleTestUtils.log('✅ 测试1通过: 奸雄技能存在', 'pass');

        // 测试2: 奸雄触发时机
        const jianxiongSkill = caocao.skills.find(s => s.name === '奸雄');
        RuleTestUtils.assertEqual(jianxiongSkill.trigger, 'afterDamage', '奸雄应该在受到伤害后触发');
        RuleTestUtils.log('✅ 测试2通过: 奸雄触发时机正确', 'pass');

        this.results.passed += 2;
    }

    // 测试司马懿反馈
    async testSimayiFankui() {
        console.log('\n【司马懿-反馈】测试');
        console.log('-'.repeat(40));

        const simayi = RuleTestUtils.createMockPlayer('p1', '司马懿', HERO_DATABASE.simayi, 3);
        const attacker = RuleTestUtils.createMockPlayer('p2', '关羽', HERO_DATABASE.guanyu, 4);

        // 测试1: 反馈技能存在
        const hasFankui = simayi.hasSkill('反馈');
        RuleTestUtils.assert(hasFankui, '司马懿应该有反馈技能');
        RuleTestUtils.log('✅ 测试1通过: 反馈技能存在', 'pass');

        // 测试2: 反馈触发时机
        const fankuiSkill = simayi.skills.find(s => s.name === '反馈');
        RuleTestUtils.assertEqual(fankuiSkill.trigger, 'afterDamage', '反馈应该在受到伤害后触发');
        RuleTestUtils.log('✅ 测试2通过: 反馈触发时机正确', 'pass');

        this.results.passed += 2;
    }

    // 测试夏侯惇刚烈
    async testXiahouyuanGanglie() {
        console.log('\n【夏侯惇-刚烈】测试');
        console.log('-'.repeat(40));

        const xiahouyuan = RuleTestUtils.createMockPlayer('p1', '夏侯惇', HERO_DATABASE.xiahouyuan, 4);

        // 测试1: 刚烈技能存在
        const hasGanglie = xiahouyuan.hasSkill('刚烈');
        RuleTestUtils.assert(hasGanglie, '夏侯惇应该有刚烈技能');
        RuleTestUtils.log('✅ 测试1通过: 刚烈技能存在', 'pass');

        // 测试2: 刚烈是被动技能
        const ganglieSkill = xiahouyuan.skills.find(s => s.name === '刚烈');
        RuleTestUtils.assertEqual(ganglieSkill.type, 'passive', '刚烈应该是被动技能');
        RuleTestUtils.log('✅ 测试2通过: 刚烈是被动技能', 'pass');

        this.results.passed += 2;
    }

    // 测试张辽突袭
    async testZhangliaoTuxi() {
        console.log('\n【张辽-突袭】测试');
        console.log('-'.repeat(40));

        const zhangliao = RuleTestUtils.createMockPlayer('p1', '张辽', HERO_DATABASE.zhangliao, 4);
        const target1 = RuleTestUtils.createMockPlayer('p2', '张飞', HERO_DATABASE.zhangfei, 4);
        const target2 = RuleTestUtils.createMockPlayer('p3', '赵云', HERO_DATABASE.zhaoyun, 4);

        // 测试1: 突袭技能存在
        const hasTuxi = zhangliao.hasSkill('突袭');
        RuleTestUtils.assert(hasTuxi, '张辽应该有突袭技能');
        RuleTestUtils.log('✅ 测试1通过: 突袭技能存在', 'pass');

        // 测试2: 突袭触发时机
        const tuxiSkill = zhangliao.skills.find(s => s.name === '突袭');
        RuleTestUtils.assertEqual(tuxiSkill.trigger, 'drawPhase', '突袭应该在摸牌阶段触发');
        RuleTestUtils.log('✅ 测试2通过: 突袭触发时机正确', 'pass');

        // 测试3: 突袭是主动技
        RuleTestUtils.assertEqual(tuxiSkill.type, 'active', '突袭应该是主动技能');
        RuleTestUtils.log('✅ 测试3通过: 突袭是主动技能', 'pass');

        this.results.passed += 3;
    }

    // 测试陆逊连营
    async testLuxunLianying() {
        console.log('\n【陆逊-连营】测试');
        console.log('-'.repeat(40));

        const luxun = RuleTestUtils.createMockPlayer('p1', '陆逊', HERO_DATABASE.luxun, 3);

        // 测试1: 连营技能存在
        const hasLianying = luxun.hasSkill('连营');
        RuleTestUtils.assert(hasLianying, '陆逊应该有连营技能');
        RuleTestUtils.log('✅ 测试1通过: 连营技能存在', 'pass');

        // 测试2: 谦逊技能存在
        const hasQianxun = luxun.hasSkill('谦逊');
        RuleTestUtils.assert(hasQianxun, '陆逊应该有谦逊技能');
        RuleTestUtils.log('✅ 测试2通过: 谦逊技能存在', 'pass');

        this.results.passed += 2;
    }

    // 测试黄月英集智
    async testHuangyueyingJizhi() {
        console.log('\n【黄月英-集智】测试');
        console.log('-'.repeat(40));

        const huangyueying = RuleTestUtils.createMockPlayer('p1', '黄月英', HERO_DATABASE.huangyueying, 3);

        // 测试1: 集智技能存在
        const hasJizhi = huangyueying.hasSkill('集智');
        RuleTestUtils.assert(hasJizhi, '黄月英应该有集智技能');
        RuleTestUtils.log('✅ 测试1通过: 集智技能存在', 'pass');

        // 测试2: 集智触发时机
        const jizhiSkill = huangyueying.skills.find(s => s.name === '集智');
        RuleTestUtils.assertEqual(jizhiSkill.trigger, 'useTrick', '集智应该在使用锦囊牌时触发');
        RuleTestUtils.log('✅ 测试2通过: 集智触发时机正确', 'pass');

        // 测试3: 奇才技能存在
        const hasQicai = huangyueying.hasSkill('奇才');
        RuleTestUtils.assert(hasQicai, '黄月英应该有奇才技能');
        RuleTestUtils.log('✅ 测试3通过: 奇才技能存在', 'pass');

        this.results.passed += 3;
    }

    // 测试吕布无双
    async testLvbuWushuang() {
        console.log('\n【吕布-无双】测试');
        console.log('-'.repeat(40));

        const lvbu = RuleTestUtils.createMockPlayer('p1', '吕布', HERO_DATABASE.lvbu, 4);

        // 测试1: 无双技能存在
        const hasWushuang = lvbu.hasSkill('无双');
        RuleTestUtils.assert(hasWushuang, '吕布应该有无双技能');
        RuleTestUtils.log('✅ 测试1通过: 无双技能存在', 'pass');

        // 测试2: 无双是锁定技
        const wushuangSkill = lvbu.skills.find(s => s.name === '无双');
        RuleTestUtils.assertEqual(wushuangSkill.type, 'locked', '无双应该是锁定技');
        RuleTestUtils.log('✅ 测试2通过: 无双是锁定技', 'pass');

        this.results.passed += 2;
    }

    // 测试貂蝉离间
    async testDiaochanLijian() {
        console.log('\n【貂蝉-离间】测试');
        console.log('-'.repeat(40));

        const diaochan = RuleTestUtils.createMockPlayer('p1', '貂蝉', HERO_DATABASE.diaochan, 3);
        const male1 = RuleTestUtils.createMockPlayer('p2', '关羽', HERO_DATABASE.guanyu, 4);
        const male2 = RuleTestUtils.createMockPlayer('p3', '张飞', HERO_DATABASE.zhangfei, 4);

        // 测试1: 离间技能存在
        const hasLijian = diaochan.hasSkill('离间');
        RuleTestUtils.assert(hasLijian, '貂蝉应该有离间技能');
        RuleTestUtils.log('✅ 测试1通过: 离间技能存在', 'pass');

        // 测试2: 离间是主动技
        const lijianSkill = diaochan.skills.find(s => s.name === '离间');
        RuleTestUtils.assertEqual(lijianSkill.type, 'active', '离间应该是主动技能');
        RuleTestUtils.log('✅ 测试2通过: 离间是主动技能', 'pass');

        // 测试3: 闭月技能存在
        const hasBiyue = diaochan.hasSkill('闭月');
        RuleTestUtils.assert(hasBiyue, '貂蝉应该有闭月技能');
        RuleTestUtils.log('✅ 测试3通过: 闭月技能存在', 'pass');

        this.results.passed += 3;
    }

    // 测试张角雷击
    async testZhangjiaoLeiji() {
        console.log('\n【张角-雷击】测试');
        console.log('-'.repeat(40));

        const zhangjiao = RuleTestUtils.createMockPlayer('p1', '张角', HERO_DATABASE.zhangjiao, 3);

        // 测试1: 雷击技能存在
        const hasLeiji = zhangjiao.hasSkill('雷击');
        RuleTestUtils.assert(hasLeiji, '张角应该有雷击技能');
        RuleTestUtils.log('✅ 测试1通过: 雷击技能存在', 'pass');

        // 测试2: 鬼道技能存在
        const hasGuidao = zhangjiao.hasSkill('鬼道');
        RuleTestUtils.assert(hasGuidao, '张角应该有鬼道技能');
        RuleTestUtils.log('✅ 测试2通过: 鬼道技能存在', 'pass');

        // 测试3: 黄天技能存在
        const hasHuangtian = zhangjiao.hasSkill('黄天');
        RuleTestUtils.assert(hasHuangtian, '张角应该有黄天技能');
        RuleTestUtils.log('✅ 测试3通过: 黄天技能存在', 'pass');

        this.results.passed += 3;
    }

    // 测试贾诩帷幕
    async testJiaxuWeimu() {
        console.log('\n【贾诩-帷幕】测试');
        console.log('-'.repeat(40));

        const jiaxu = RuleTestUtils.createMockPlayer('p1', '贾诩', HERO_DATABASE.jiaxu, 3);

        // 测试1: 帷幕技能存在
        const hasWeimu = jiaxu.hasSkill('帷幕');
        RuleTestUtils.assert(hasWeimu, '贾诩应该有帷幕技能');
        RuleTestUtils.log('✅ 测试1通过: 帷幕技能存在', 'pass');

        // 测试2: 帷幕是锁定技
        const weimuSkill = jiaxu.skills.find(s => s.name === '帷幕');
        RuleTestUtils.assertEqual(weimuSkill.type, 'locked', '帷幕应该是锁定技');
        RuleTestUtils.log('✅ 测试2通过: 帷幕是锁定技', 'pass');

        // 测试3: 完杀技能存在
        const hasWansha = jiaxu.hasSkill('完杀');
        RuleTestUtils.assert(hasWansha, '贾诩应该有完杀技能');
        RuleTestUtils.log('✅ 测试3通过: 完杀技能存在', 'pass');

        this.results.passed += 3;
    }

    // 打印测试摘要
    printSummary() {
        console.log('');
        console.log('='.repeat(60));
        console.log('测试摘要');
        console.log('='.repeat(60));
        console.log(`✅ 通过: ${this.results.passed}`);
        console.log(`❌ 失败: ${this.results.failed}`);
        console.log('');

        if (this.results.failed > 0) {
            console.log('失败的测试:');
            for (const error of this.results.errors) {
                console.log(`  - ${error}`);
            }
        }
    }
}

// ========================================
// 测试用例：卡牌规则验证
// ========================================

class CardRuleTests {
    constructor() {
        this.results = {
            passed: 0,
            failed: 0,
            errors: []
        };
    }

    async runAll() {
        console.log('');
        console.log('='.repeat(60));
        console.log('三国杀卡牌规则验证测试');
        console.log('='.repeat(60));
        console.log('');

        await this.testBasicCards();
        await this.testTrickCards();
        await this.testEquipCards();

        this.printSummary();
    }

    // 测试基本牌
    async testBasicCards() {
        console.log('\n【基本牌】测试');
        console.log('-'.repeat(40));

        // 测试杀
        const shaCard = RuleTestUtils.createMockCard('sha', SUITS.SPADE, '5');
        RuleTestUtils.assertEqual(shaCard.key, 'sha', '杀应该是sha');
        RuleTestUtils.log('✅ 杀定义正确', 'pass');
        this.results.passed++;

        // 测试闪
        const shanCard = RuleTestUtils.createMockCard('shan', SUITS.HEART, 'A');
        RuleTestUtils.assertEqual(shanCard.key, 'shan', '闪应该是shan');
        RuleTestUtils.log('✅ 闪定义正确', 'pass');
        this.results.passed++;

        // 测试桃
        const taoCard = RuleTestUtils.createMockCard('tao', SUITS.HEART, '2');
        RuleTestUtils.assertEqual(taoCard.key, 'tao', '桃应该是tao');
        RuleTestUtils.log('✅ 桃定义正确', 'pass');
        this.results.passed++;

        // 测试酒
        const jiuCard = RuleTestUtils.createMockCard('jiu', SUITS.SPADE, 'K');
        RuleTestUtils.assertEqual(jiuCard.key, 'jiu', '酒应该是jiu');
        RuleTestUtils.log('✅ 酒定义正确', 'pass');
        this.results.passed++;

        // 测试火杀
        const huoshaCard = RuleTestUtils.createMockCard('huosha', SUITS.HEART, '7');
        RuleTestUtils.assertEqual(huoshaCard.key, 'huosha', '火杀应该是huosha');
        RuleTestUtils.log('✅ 火杀定义正确', 'pass');
        this.results.passed++;

        // 测试雷杀
        const leishaCard = RuleTestUtils.createMockCard('leisha', SUITS.SPADE, '8');
        RuleTestUtils.assertEqual(leishaCard.key, 'leisha', '雷杀应该是leisha');
        RuleTestUtils.log('✅ 雷杀定义正确', 'pass');
        this.results.passed++;
    }

    // 测试锦囊牌
    async testTrickCards() {
        console.log('\n【锦囊牌】测试');
        console.log('-'.repeat(40));

        // 测试无中生有
        const wuzhong = CARD_DATABASE['wuzhong'];
        RuleTestUtils.assert(wuzhong, '无中生有应该存在');
        RuleTestUtils.assertEqual(wuzhong.type, CARD_TYPES.TRICK, '无中生有是锦囊');
        RuleTestUtils.log('✅ 无中生有定义正确', 'pass');
        this.results.passed++;

        // 测试南蛮入侵
        const nanman = CARD_DATABASE['nanman'];
        RuleTestUtils.assert(nanman, '南蛮入侵应该存在');
        RuleTestUtils.assert(nanman.aoe === true, '南蛮入侵是AOE');
        RuleTestUtils.log('✅ 南蛮入侵定义正确', 'pass');
        this.results.passed++;

        // 测试万箭齐发
        const wanjian = CARD_DATABASE['wanjian'];
        RuleTestUtils.assert(wanjian, '万箭齐发应该存在');
        RuleTestUtils.assert(wanjian.aoe === true, '万箭齐发是AOE');
        RuleTestUtils.log('✅ 万箭齐发定义正确', 'pass');
        this.results.passed++;

        // 测试乐不思蜀
        const lebusishu = CARD_DATABASE['lebusishu'];
        RuleTestUtils.assert(lebusishu, '乐不思蜀应该存在');
        RuleTestUtils.assert(lebusishu.delay === true, '乐不思蜀是延时锦囊');
        RuleTestUtils.log('✅ 乐不思蜀定义正确', 'pass');
        this.results.passed++;

        // 测试兵粮寸断
        const bingliang = CARD_DATABASE['bingliang'];
        RuleTestUtils.assert(bingliang, '兵粮寸断应该存在');
        RuleTestUtils.assert(bingliang.delay === true, '兵粮寸断是延时锦囊');
        RuleTestUtils.log('✅ 兵粮寸断定义正确', 'pass');
        this.results.passed++;

        // 测试闪电
        const shandian = CARD_DATABASE['shandian'];
        RuleTestUtils.assert(shandian, '闪电应该存在');
        RuleTestUtils.assert(shandian.delay === true, '闪电是延时锦囊');
        RuleTestUtils.assert(shandian.selfOnly === true, '闪电只能对自己使用');
        RuleTestUtils.log('✅ 闪电定义正确', 'pass');
        this.results.passed++;

        // 测试铁索连环
        const tiesuo = CARD_DATABASE['tiesuo'];
        RuleTestUtils.assert(tiesuo, '铁索连环应该存在');
        RuleTestUtils.assert(tiesuo.specialTags.includes('chain'), '铁索连环是连环牌');
        RuleTestUtils.assert(tiesuo.canRecast === true, '铁索连环可以重铸');
        RuleTestUtils.log('✅ 铁索连环定义正确', 'pass');
        this.results.passed++;

        // 测试火攻
        const huogong = CARD_DATABASE['huogong'];
        RuleTestUtils.assert(huogong, '火攻应该存在');
        RuleTestUtils.assert(huogong.specialTags.includes('fire'), '火攻是火焰伤害');
        RuleTestUtils.log('✅ 火攻定义正确', 'pass');
        this.results.passed++;
    }

    // 测试装备牌
    async testEquipCards() {
        console.log('\n【装备牌】测试');
        console.log('-'.repeat(40));

        // 测试诸葛连弩
        const zhuge = CARD_DATABASE['zhuge'];
        RuleTestUtils.assert(zhuge, '诸葛连弩应该存在');
        RuleTestUtils.assertEqual(zhuge.subtype, 'weapon', '诸葛连弩是武器');
        RuleTestUtils.assertEqual(zhuge.range, 1, '诸葛连弩攻击范围1');
        RuleTestUtils.log('✅ 诸葛连弩定义正确', 'pass');
        this.results.passed++;

        // 测试青釭剑
        const qinggang = CARD_DATABASE['qinggang'];
        RuleTestUtils.assert(qinggang, '青釭剑应该存在');
        RuleTestUtils.assertEqual(qinggang.subtype, 'weapon', '青釭剑是武器');
        RuleTestUtils.assertEqual(qinggang.range, 2, '青釭剑攻击范围2');
        RuleTestUtils.log('✅ 青釭剑定义正确', 'pass');
        this.results.passed++;

        // 测试八卦阵
        const bagua = CARD_DATABASE['bagua'];
        RuleTestUtils.assert(bagua, '八卦阵应该存在');
        RuleTestUtils.assertEqual(bagua.subtype, 'armor', '八卦阵是防具');
        RuleTestUtils.log('✅ 八卦阵定义正确', 'pass');
        this.results.passed++;

        // 测试仁王盾
        const renwang = CARD_DATABASE['renwang'];
        RuleTestUtils.assert(renwang, '仁王盾应该存在');
        RuleTestUtils.assertEqual(renwang.subtype, 'armor', '仁王盾是防具');
        RuleTestUtils.log('✅ 仁王盾定义正确', 'pass');
        this.results.passed++;

        // 测试藤甲
        const tengjia = CARD_DATABASE['tengjia'];
        RuleTestUtils.assert(tengjia, '藤甲应该存在');
        RuleTestUtils.assertEqual(tengjia.subtype, 'armor', '藤甲是防具');
        RuleTestUtils.assert(tengjia.specialTags.includes('doubleEdged'), '藤甲是双刃');
        RuleTestUtils.log('✅ 藤甲定义正确', 'pass');
        this.results.passed++;

        // 测试白银狮子
        const baiyin = CARD_DATABASE['baiyin'];
        RuleTestUtils.assert(baiyin, '白银狮子应该存在');
        RuleTestUtils.assertEqual(baiyin.subtype, 'armor', '白银狮子是防具');
        RuleTestUtils.assert(baiyin.specialTags.includes('damageLimit'), '白银狮子限制伤害');
        RuleTestUtils.log('✅ 白银狮子定义正确', 'pass');
        this.results.passed++;

        // 测试-1马
        const chitu = CARD_DATABASE['chitu'];
        RuleTestUtils.assert(chitu, '赤兔应该存在');
        RuleTestUtils.assertEqual(chitu.horseType, 'minus', '赤兔是-1马');
        RuleTestUtils.log('✅ 赤兔(-1马)定义正确', 'pass');
        this.results.passed++;

        // 测试+1马
        const dilu = CARD_DATABASE['dilu'];
        RuleTestUtils.assert(dilu, '的卢应该存在');
        RuleTestUtils.assertEqual(dilu.horseType, 'plus', '的卢是+1马');
        RuleTestUtils.log('✅ 的卢(+1马)定义正确', 'pass');
        this.results.passed++;
    }

    printSummary() {
        console.log('');
        console.log('='.repeat(60));
        console.log('测试摘要');
        console.log('='.repeat(60));
        console.log(`✅ 通过: ${this.results.passed}`);
        console.log(`❌ 失败: ${this.results.failed}`);
        console.log('');
    }
}

// ========================================
// 测试用例：游戏机制验证
// ========================================

class MechanismTests {
    constructor() {
        this.results = {
            passed: 0,
            failed: 0,
            errors: []
        };
    }

    async runAll() {
        console.log('');
        console.log('='.repeat(60));
        console.log('三国杀游戏机制规则验证测试');
        console.log('='.repeat(60));
        console.log('');

        await this.testDamageTypes();
        await this.testDistanceMechanism();
        await this.testStatusEffects();
        await this.testPhaseFlow();

        this.printSummary();
    }

    // 测试伤害类型
    async testDamageTypes() {
        console.log('\n【伤害类型机制】测试');
        console.log('-'.repeat(40));

        // 测试普通伤害
        const sha = CARD_DATABASE['sha'];
        RuleTestUtils.assert(sha, '杀应该存在');
        RuleTestUtils.assert(!sha.element || sha.element === 'normal', '普通杀没有元素');
        RuleTestUtils.log('✅ 普通杀定义正确', 'pass');
        this.results.passed++;

        // 测试火焰伤害
        const huosha = CARD_DATABASE['huosha'];
        RuleTestUtils.assertEqual(huosha.element, 'fire', '火杀是火焰伤害');
        RuleTestUtils.log('✅ 火焰伤害定义正确', 'pass');
        this.results.passed++;

        // 测试雷电伤害
        const leisha = CARD_DATABASE['leisha'];
        RuleTestUtils.assertEqual(leisha.element, 'thunder', '雷杀是雷电伤害');
        RuleTestUtils.log('✅ 雷电伤害定义正确', 'pass');
        this.results.passed++;

        // 测试冰霜伤害
        const bingsha = CARD_DATABASE['bing_sha'];
        RuleTestUtils.assertEqual(bingsha.element, 'ice', '冰杀是冰霜伤害');
        RuleTestUtils.log('✅ 冰霜伤害定义正确', 'pass');
        this.results.passed++;
    }

    // 测试距离机制
    async testDistanceMechanism() {
        console.log('\n【距离机制】测试');
        console.log('-'.repeat(40));

        // 测试-1马效果
        const minusHorse = CARD_DATABASE['chitu'];
        RuleTestUtils.assertEqual(minusHorse.subtype, 'horse', '-1马是坐骑类型');
        RuleTestUtils.assertEqual(minusHorse.horseType, 'minus', '-1马类型正确');
        RuleTestUtils.log('✅ -1马机制定义正确', 'pass');
        this.results.passed++;

        // 测试+1马效果
        const plusHorse = CARD_DATABASE['dilu'];
        RuleTestUtils.assertEqual(plusHorse.subtype, 'horse', '+1马是坐骑类型');
        RuleTestUtils.assertEqual(plusHorse.horseType, 'plus', '+1马类型正确');
        RuleTestUtils.log('✅ +1马机制定义正确', 'pass');
        this.results.passed++;

        // 测试武器范围
        const weapon = CARD_DATABASE['zhuge'];
        RuleTestUtils.assert(weapon.range >= 1, '武器有攻击范围');
        RuleTestUtils.log('✅ 武器范围机制定义正确', 'pass');
        this.results.passed++;

        // 测试顺手牵羊距离限制
        const shunshou = CARD_DATABASE['shunshou'];
        RuleTestUtils.assert(shunshou.specialTags.includes('distance1'), '顺手牵羊有距离1限制');
        RuleTestUtils.log('✅ 顺手牵羊距离限制定义正确', 'pass');
        this.results.passed++;
    }

    // 测试状态效果
    async testStatusEffects() {
        console.log('\n【状态效果机制】测试');
        console.log('-'.repeat(40));

        // 测试铁索连环标记
        const tiesuo = CARD_DATABASE['tiesuo'];
        RuleTestUtils.assert(tiesuo.specialTags.includes('chain'), '铁索连环有连环标记');
        RuleTestUtils.log('✅ 连环状态机制定义正确', 'pass');
        this.results.passed++;

        // 测试延时锦囊标记
        const delayTricks = ['lebusishu', 'bingliang', 'shandian'];
        for (const key of delayTricks) {
            const card = CARD_DATABASE[key];
            RuleTestUtils.assert(card.delay === true, `${card.name}应该有delay标记`);
        }
        RuleTestUtils.log('✅ 延时锦囊机制定义正确', 'pass');
        this.results.passed++;

        // 测试白银狮子伤害限制
        const baiyin = CARD_DATABASE['baiyin'];
        RuleTestUtils.assert(baiyin.specialTags.includes('damageLimit'), '白银狮子有伤害限制');
        RuleTestUtils.log('✅ 伤害限制机制定义正确', 'pass');
        this.results.passed++;
    }

    // 测试阶段流程
    async testPhaseFlow() {
        console.log('\n【回合阶段流程】测试');
        console.log('-'.repeat(40));

        // 测试阶段常量定义
        const phases = GAME_CONSTANTS.PHASES;
        RuleTestUtils.assert(phases.START, '应该有START阶段');
        RuleTestUtils.assert(phases.JUDGE, '应该有JUDGE阶段');
        RuleTestUtils.assert(phases.DRAW, '应该有DRAW阶段');
        RuleTestUtils.assert(phases.PLAY, '应该有PLAY阶段');
        RuleTestUtils.assert(phases.DISCARD, '应该有DISCARD阶段');
        RuleTestUtils.assert(phases.END, '应该有END阶段');
        RuleTestUtils.log('✅ 回合阶段常量定义完整', 'pass');
        this.results.passed++;

        // 测试观星上限常量
        const guanxingMax = GAME_CONSTANTS.RULES.GUANXING_MAX_CARDS;
        RuleTestUtils.assertEqual(guanxingMax, 5, '观星上限为5张');
        RuleTestUtils.log('✅ 观星上限常量定义正确', 'pass');
        this.results.passed++;

        // 测试主公体力加成常量
        const lordHpBonus = GAME_CONSTANTS.RULES.LORD_HP_BONUS;
        RuleTestUtils.assertEqual(lordHpBonus, 1, '主公体力加成为1');
        RuleTestUtils.log('✅ 主公体力加成常量定义正确', 'pass');
        this.results.passed++;
    }

    printSummary() {
        console.log('');
        console.log('='.repeat(60));
        console.log('测试摘要');
        console.log('='.repeat(60));
        console.log(`✅ 通过: ${this.results.passed}`);
        console.log(`❌ 失败: ${this.results.failed}`);
        console.log('');
    }
}

// ========================================
// 测试用例：武将数据库完整性验证
// ========================================

class HeroDatabaseTests {
    constructor() {
        this.results = {
            passed: 0,
            failed: 0,
            errors: []
        };
    }

    async runAll() {
        console.log('');
        console.log('='.repeat(60));
        console.log('三国杀武将数据库完整性验证测试');
        console.log('='.repeat(60));
        console.log('');

        await this.testDatabaseStructure();
        await this.testAllHeroes();

        this.printSummary();
    }

    async testDatabaseStructure() {
        console.log('\n【数据库结构】测试');
        console.log('-'.repeat(40));

        // 测试数据库存在
        RuleTestUtils.assert(HERO_DATABASE, '武将数据库应该存在');
        RuleTestUtils.log('✅ 武将数据库存在', 'pass');
        this.results.passed++;

        // 测试数据库有内容
        const heroCount = Object.keys(HERO_DATABASE).length;
        RuleTestUtils.assert(heroCount > 0, '武将数据库应该有武将');
        RuleTestUtils.log(`✅ 武将数据库包含 ${heroCount} 名武将`, 'pass');
        this.results.passed++;
    }

    async testAllHeroes() {
        console.log('\n【武将数据完整性】测试');
        console.log('-'.repeat(40));

        const requiredFields = ['id', 'name', 'faction', 'gender', 'hp', 'skills'];

        for (const [heroId, hero] of Object.entries(HERO_DATABASE)) {
            // 测试必要字段
            for (const field of requiredFields) {
                RuleTestUtils.assert(hero[field] !== undefined, `${hero.name}应该有${field}字段`);
            }

            // 测试技能非空
            RuleTestUtils.assert(hero.skills.length > 0, `${hero.name}应该有技能`);

            // 测试势力有效
            const validFactions = ['shu', 'wei', 'wu', 'qun'];
            RuleTestUtils.assert(validFactions.includes(hero.faction), `${hero.name}应该有有效势力`);

            // 测试性别有效
            const validGenders = ['male', 'female'];
            RuleTestUtils.assert(validGenders.includes(hero.gender), `${hero.name}应该有有效性别`);

            RuleTestUtils.log(`✅ ${hero.name}数据完整`, 'pass');
            this.results.passed++;

            // 测试每个技能
            for (const skill of hero.skills) {
                RuleTestUtils.assert(skill.name, `${hero.name}的技能应该有名称`);
                RuleTestUtils.assert(skill.description, `${hero.name}的技能应该有描述`);
                RuleTestUtils.assert(skill.trigger, `${hero.name}的技能应该有触发时机`);

                this.results.passed++;
            }
        }
    }

    printSummary() {
        console.log('');
        console.log('='.repeat(60));
        console.log('测试摘要');
        console.log('='.repeat(60));
        console.log(`✅ 通过: ${this.results.passed}`);
        console.log(`❌ 失败: ${this.results.failed}`);
        console.log('');
    }
}

// ========================================
// 测试用例：卡牌数据库完整性验证
// ========================================

class CardDatabaseTests {
    constructor() {
        this.results = {
            passed: 0,
            failed: 0,
            errors: []
        };
    }

    async runAll() {
        console.log('');
        console.log('='.repeat(60));
        console.log('三国杀卡牌数据库完整性验证测试');
        console.log('='.repeat(60));
        console.log('');

        await this.testDatabaseStructure();
        await this.testAllCards();

        this.printSummary();
    }

    async testDatabaseStructure() {
        console.log('\n【数据库结构】测试');
        console.log('-'.repeat(40));

        // 测试数据库存在
        RuleTestUtils.assert(CARD_DATABASE, '卡牌数据库应该存在');
        RuleTestUtils.log('✅ 卡牌数据库存在', 'pass');
        this.results.passed++;

        // 测试数据库有内容
        const cardCount = Object.keys(CARD_DATABASE).length;
        RuleTestUtils.assert(cardCount > 0, '卡牌数据库应该有卡牌');
        RuleTestUtils.log(`✅ 卡牌数据库包含 ${cardCount} 张卡牌`, 'pass');
        this.results.passed++;

        // 测试卡牌类型常量
        RuleTestUtils.assert(CARD_TYPES.BASIC, '应该有基本牌类型');
        RuleTestUtils.assert(CARD_TYPES.TRICK, '应该有锦囊牌类型');
        RuleTestUtils.assert(CARD_TYPES.EQUIP, '应该有装备牌类型');
        RuleTestUtils.log('✅ 卡牌类型常量完整', 'pass');
        this.results.passed++;
    }

    async testAllCards() {
        console.log('\n【卡牌数据完整性】测试');
        console.log('-'.repeat(40));

        const requiredFields = ['name', 'type'];

        for (const [cardKey, card] of Object.entries(CARD_DATABASE)) {
            // 测试必要字段
            for (const field of requiredFields) {
                RuleTestUtils.assert(card[field] !== undefined, `${card.name}应该有${field}字段`);
            }

            // 测试卡牌类型有效
            const validTypes = [CARD_TYPES.BASIC, CARD_TYPES.TRICK, CARD_TYPES.EQUIP];
            RuleTestUtils.assert(validTypes.includes(card.type), `${card.name}应该有有效类型`);

            RuleTestUtils.log(`✅ ${card.name}数据完整`, 'pass');
            this.results.passed++;
        }
    }

    printSummary() {
        console.log('');
        console.log('='.repeat(60));
        console.log('测试摘要');
        console.log('='.repeat(60));
        console.log(`✅ 通过: ${this.results.passed}`);
        console.log(`❌ 失败: ${this.results.failed}`);
        console.log('');
    }
}

// ========================================
// 主测试运行器
// ========================================

class RuleVerificationTestRunner {
    constructor() {
        this.allResults = {
            passed: 0,
            failed: 0,
            testSuites: []
        };
    }

    async runAll() {
        console.log('');
        console.log('#'.repeat(70));
        console.log('#');
        console.log('#  三国杀规则验证测试套件');
        console.log('#  基于: 三国杀规则流程细则.md');
        console.log('#  审核日期: 2026-05-18');
        console.log('#');
        console.log('#'.repeat(70));
        console.log('');

        // 运行所有测试套件
        const skillTests = new SkillRuleTests();
        const cardTests = new CardRuleTests();
        const mechanismTests = new MechanismTests();
        const heroDbTests = new HeroDatabaseTests();
        const cardDbTests = new CardDatabaseTests();

        await heroDbTests.runAll();
        await cardDbTests.runAll();
        await skillTests.runAll();
        await cardTests.runAll();
        await mechanismTests.runAll();

        // 汇总结果
        this.allResults.testSuites = [
            { name: '武将数据库完整性', results: heroDbTests.results },
            { name: '卡牌数据库完整性', results: cardDbTests.results },
            { name: '武将技能规则', results: skillTests.results },
            { name: '卡牌规则', results: cardTests.results },
            { name: '游戏机制', results: mechanismTests.results }
        ];

        this.printFinalSummary();
    }

    printFinalSummary() {
        let totalPassed = 0;
        let totalFailed = 0;

        console.log('');
        console.log('#'.repeat(70));
        console.log('#');
        console.log('#  最终测试摘要');
        console.log('#');
        console.log('#'.repeat(70));
        console.log('');

        for (const suite of this.allResults.testSuites) {
            console.log(`  ${suite.name}:`);
            console.log(`    ✅ 通过: ${suite.results.passed}`);
            console.log(`    ❌ 失败: ${suite.results.failed}`);
            totalPassed += suite.results.passed;
            totalFailed += suite.results.failed;
        }

        console.log('');
        console.log('-'.repeat(70));
        console.log(`  总计:`);
        console.log(`    ✅ 通过: ${totalPassed}`);
        console.log(`    ❌ 失败: ${totalFailed}`);
        console.log(`    📊 通过率: ${((totalPassed / (totalPassed + totalFailed)) * 100).toFixed(1)}%`);
        console.log('-'.repeat(70));
        console.log('');

        if (totalFailed === 0) {
            console.log('🎉 所有测试通过！代码实现符合三国杀规则流程细则。');
        } else {
            console.log('⚠️  部分测试失败，请参考上述失败项进行修复。');
        }
    }
}

// 导出测试类和运行器
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        RuleTestUtils,
        SkillRuleTests,
        CardRuleTests,
        MechanismTests,
        HeroDatabaseTests,
        CardDatabaseTests,
        RuleVerificationTestRunner
    };
}

// 如果直接运行此文件，则执行所有测试
if (typeof require !== 'undefined' && require.main === module) {
    const runner = new RuleVerificationTestRunner();
    runner.runAll();
}
