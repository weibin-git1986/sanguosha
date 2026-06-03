// 卡组配置文件 - 标准版+军争篇 共160张牌
// 按花色分类，每花色40张

const DECK_CONFIG = [
    // ==================== 红桃 ♥️ (40张) ====================
    // A
    { cardKey: 'taoyuan', suit: 'HEART', rank: 'A' },
    { cardKey: 'wanjian', suit: 'HEART', rank: 'A' },
    { cardKey: 'wuxie', suit: 'HEART', rank: 'A' },
    // 2
    { cardKey: 'shan', suit: 'HEART', rank: '2' },
    { cardKey: 'shan', suit: 'HEART', rank: '2' },
    { cardKey: 'huogong', suit: 'HEART', rank: '2' },
    // 3
    { cardKey: 'tao', suit: 'HEART', rank: '3' },
    { cardKey: 'wugu', suit: 'HEART', rank: '3' },
    { cardKey: 'huogong', suit: 'HEART', rank: '3' },
    // 4
    { cardKey: 'tao', suit: 'HEART', rank: '4' },
    { cardKey: 'wugu', suit: 'HEART', rank: '4' },
    { cardKey: 'huosha', suit: 'HEART', rank: '4' },
    // 5
    { cardKey: 'qilin', suit: 'HEART', rank: '5' },
    { cardKey: 'tao', suit: 'HEART', rank: '5' },
    // 6
    { cardKey: 'tao', suit: 'HEART', rank: '6' },
    { cardKey: 'lebusishu', suit: 'HEART', rank: '6' },
    { cardKey: 'tao', suit: 'HEART', rank: '6' },
    // 7
    { cardKey: 'tao', suit: 'HEART', rank: '7' },
    { cardKey: 'wuzhong', suit: 'HEART', rank: '7' },
    { cardKey: 'huosha', suit: 'HEART', rank: '7' },
    // 8
    { cardKey: 'tao', suit: 'HEART', rank: '8' },
    { cardKey: 'wuzhong', suit: 'HEART', rank: '8' },
    { cardKey: 'shan', suit: 'HEART', rank: '8' },
    // 9
    { cardKey: 'tao', suit: 'HEART', rank: '9' },
    { cardKey: 'wuzhong', suit: 'HEART', rank: '9' },
    { cardKey: 'shan', suit: 'HEART', rank: '9' },
    // 10
    { cardKey: 'sha', suit: 'HEART', rank: '10' },
    { cardKey: 'sha', suit: 'HEART', rank: '10' },
    { cardKey: 'huosha', suit: 'HEART', rank: '10' },
    // J
    { cardKey: 'sha', suit: 'HEART', rank: 'J' },
    { cardKey: 'wuzhong', suit: 'HEART', rank: 'J' },
    { cardKey: 'shan', suit: 'HEART', rank: 'J' },
    // Q
    { cardKey: 'tao', suit: 'HEART', rank: 'Q' },
    { cardKey: 'shandian', suit: 'HEART', rank: 'Q' },
    { cardKey: 'shan', suit: 'HEART', rank: 'Q' },
    // K
    { cardKey: 'shan', suit: 'HEART', rank: 'K' },
    { cardKey: 'zhuahuang', suit: 'HEART', rank: 'K' },
    { cardKey: 'wuxie', suit: 'HEART', rank: 'K' },

    // ==================== 黑桃 ♠️ (40张) ====================
    // A
    { cardKey: 'juedou', suit: 'SPADE', rank: 'A' },
    { cardKey: 'shandian', suit: 'SPADE', rank: 'A' },
    { cardKey: 'gudingdao', suit: 'SPADE', rank: 'A' },
    // 2
    { cardKey: 'cixiong', suit: 'SPADE', rank: '2' },
    { cardKey: 'bagua', suit: 'SPADE', rank: '2' },
    { cardKey: 'tengjia', suit: 'SPADE', rank: '2' },
    // 3
    { cardKey: 'guohe', suit: 'SPADE', rank: '3' },
    { cardKey: 'shunshou', suit: 'SPADE', rank: '3' },
    { cardKey: 'jiu', suit: 'SPADE', rank: '3' },
    // 4
    { cardKey: 'guohe', suit: 'SPADE', rank: '4' },
    { cardKey: 'shunshou', suit: 'SPADE', rank: '4' },
    { cardKey: 'leisha', suit: 'SPADE', rank: '4' },
    { cardKey: 'leisha', suit: 'SPADE', rank: '4' },
    // 5
    { cardKey: 'qinglong', suit: 'SPADE', rank: '5' },
    { cardKey: 'leisha', suit: 'SPADE', rank: '5' },
    { cardKey: 'leisha', suit: 'SPADE', rank: '5' },
    // 6
    { cardKey: 'lebusishu', suit: 'SPADE', rank: '6' },
    { cardKey: 'qinggang', suit: 'SPADE', rank: '6' },
    { cardKey: 'leisha', suit: 'SPADE', rank: '6' },
    { cardKey: 'leisha', suit: 'SPADE', rank: '6' },
    // 7
    { cardKey: 'sha', suit: 'SPADE', rank: '7' },
    { cardKey: 'nanman', suit: 'SPADE', rank: '7' },
    { cardKey: 'leisha', suit: 'SPADE', rank: '7' },
    { cardKey: 'leisha', suit: 'SPADE', rank: '7' },
    // 8
    { cardKey: 'sha', suit: 'SPADE', rank: '8' },
    { cardKey: 'sha', suit: 'SPADE', rank: '8' },
    { cardKey: 'leisha', suit: 'SPADE', rank: '8' },
    { cardKey: 'leisha', suit: 'SPADE', rank: '8' },
    // 9
    { cardKey: 'sha', suit: 'SPADE', rank: '9' },
    { cardKey: 'sha', suit: 'SPADE', rank: '9' },
    { cardKey: 'jiu', suit: 'SPADE', rank: '9' },
    // 10
    { cardKey: 'sha', suit: 'SPADE', rank: '10' },
    { cardKey: 'sha', suit: 'SPADE', rank: '10' },
    { cardKey: 'bingliang', suit: 'SPADE', rank: '10' },
    // J
    { cardKey: 'shunshou', suit: 'SPADE', rank: 'J' },
    { cardKey: 'wuxie', suit: 'SPADE', rank: 'J' },
    { cardKey: 'tiesuo', suit: 'SPADE', rank: 'J' },
    // Q
    { cardKey: 'guohe', suit: 'SPADE', rank: 'Q' },
    { cardKey: 'zhangba', suit: 'SPADE', rank: 'Q' },
    { cardKey: 'tiesuo', suit: 'SPADE', rank: 'Q' },
    // K
    { cardKey: 'nanman', suit: 'SPADE', rank: 'K' },
    { cardKey: 'dawan', suit: 'SPADE', rank: 'K' },
    { cardKey: 'wuxie', suit: 'SPADE', rank: 'K' },

    // ==================== 方块 ♦️ (40张) ====================
    // A
    { cardKey: 'zhuge', suit: 'DIAMOND', rank: 'A' },
    { cardKey: 'juedou', suit: 'DIAMOND', rank: 'A' },
    { cardKey: 'zhuque', suit: 'DIAMOND', rank: 'A' },
    // 2
    { cardKey: 'shan', suit: 'DIAMOND', rank: '2' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '2' },
    { cardKey: 'tao', suit: 'DIAMOND', rank: '2' },
    { cardKey: 'tao', suit: 'DIAMOND', rank: '2' },
    // 3
    { cardKey: 'shan', suit: 'DIAMOND', rank: '3' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '3' },
    { cardKey: 'tao', suit: 'DIAMOND', rank: '3' },
    { cardKey: 'tao', suit: 'DIAMOND', rank: '3' },
    // 4
    { cardKey: 'shunshou', suit: 'DIAMOND', rank: '4' },
    { cardKey: 'shunshou', suit: 'DIAMOND', rank: '4' },
    { cardKey: 'huosha', suit: 'DIAMOND', rank: '4' },
    { cardKey: 'huosha', suit: 'DIAMOND', rank: '4' },
    // 5
    { cardKey: 'shan', suit: 'DIAMOND', rank: '5' },
    { cardKey: 'guanshi', suit: 'DIAMOND', rank: '5' },
    { cardKey: 'huosha', suit: 'DIAMOND', rank: '5' },
    { cardKey: 'huosha', suit: 'DIAMOND', rank: '5' },
    // 6
    { cardKey: 'sha', suit: 'DIAMOND', rank: '6' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '6' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '6' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '6' },
    // 7
    { cardKey: 'sha', suit: 'DIAMOND', rank: '7' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '7' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '7' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '7' },
    // 8
    { cardKey: 'sha', suit: 'DIAMOND', rank: '8' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '8' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '8' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '8' },
    // 9
    { cardKey: 'sha', suit: 'DIAMOND', rank: '9' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '9' },
    { cardKey: 'jiu', suit: 'DIAMOND', rank: '9' },
    // 10
    { cardKey: 'sha', suit: 'DIAMOND', rank: '10' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '10' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '10' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: '10' },
    // J
    { cardKey: 'shan', suit: 'DIAMOND', rank: 'J' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: 'J' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: 'J' },
    { cardKey: 'shan', suit: 'DIAMOND', rank: 'J' },
    // Q
    { cardKey: 'tao', suit: 'DIAMOND', rank: 'Q' },
    { cardKey: 'wuxie', suit: 'DIAMOND', rank: 'Q' },
    { cardKey: 'huogong', suit: 'DIAMOND', rank: 'Q' },
    // K
    { cardKey: 'sha', suit: 'DIAMOND', rank: 'K' },
    { cardKey: 'zixing', suit: 'DIAMOND', rank: 'K' },
    { cardKey: 'hualiu', suit: 'DIAMOND', rank: 'K' },

    // ==================== 梅花 ♣️ (40张) ====================
    // A
    { cardKey: 'juedou', suit: 'CLUB', rank: 'A' },
    { cardKey: 'zhuge', suit: 'CLUB', rank: 'A' },
    { cardKey: 'baiyin', suit: 'CLUB', rank: 'A' },
    // 2
    { cardKey: 'sha', suit: 'CLUB', rank: '2' },
    { cardKey: 'bagua', suit: 'CLUB', rank: '2' },
    { cardKey: 'tengjia', suit: 'CLUB', rank: '2' },
    // 3
    { cardKey: 'guohe', suit: 'CLUB', rank: '3' },
    { cardKey: 'guohe', suit: 'CLUB', rank: '3' },
    { cardKey: 'jiu', suit: 'CLUB', rank: '3' },
    // 4
    { cardKey: 'guohe', suit: 'CLUB', rank: '4' },
    { cardKey: 'guohe', suit: 'CLUB', rank: '4' },
    { cardKey: 'bingliang', suit: 'CLUB', rank: '4' },
    // 5
    { cardKey: 'sha', suit: 'CLUB', rank: '5' },
    { cardKey: 'dilu', suit: 'CLUB', rank: '5' },
    { cardKey: 'leisha', suit: 'CLUB', rank: '5' },
    { cardKey: 'leisha', suit: 'CLUB', rank: '5' },
    // 6
    { cardKey: 'sha', suit: 'CLUB', rank: '6' },
    { cardKey: 'sha', suit: 'CLUB', rank: '6' },
    { cardKey: 'leisha', suit: 'CLUB', rank: '6' },
    { cardKey: 'leisha', suit: 'CLUB', rank: '6' },
    // 7
    { cardKey: 'sha', suit: 'CLUB', rank: '7' },
    { cardKey: 'nanman', suit: 'CLUB', rank: '7' },
    { cardKey: 'leisha', suit: 'CLUB', rank: '7' },
    { cardKey: 'leisha', suit: 'CLUB', rank: '7' },
    // 8
    { cardKey: 'sha', suit: 'CLUB', rank: '8' },
    { cardKey: 'sha', suit: 'CLUB', rank: '8' },
    { cardKey: 'leisha', suit: 'CLUB', rank: '8' },
    { cardKey: 'leisha', suit: 'CLUB', rank: '8' },
    // 9
    { cardKey: 'sha', suit: 'CLUB', rank: '9' },
    { cardKey: 'sha', suit: 'CLUB', rank: '9' },
    { cardKey: 'jiu', suit: 'CLUB', rank: '9' },
    // 10
    { cardKey: 'sha', suit: 'CLUB', rank: '10' },
    { cardKey: 'sha', suit: 'CLUB', rank: '10' },
    { cardKey: 'tiesuo', suit: 'CLUB', rank: '10' },
    // J
    { cardKey: 'sha', suit: 'CLUB', rank: 'J' },
    { cardKey: 'sha', suit: 'CLUB', rank: 'J' },
    { cardKey: 'tiesuo', suit: 'CLUB', rank: 'J' },
    // Q
    { cardKey: 'jiedao', suit: 'CLUB', rank: 'Q' },
    { cardKey: 'wuxie', suit: 'CLUB', rank: 'Q' },
    { cardKey: 'tiesuo', suit: 'CLUB', rank: 'Q' },
    // K
    { cardKey: 'jiedao', suit: 'CLUB', rank: 'K' },
    { cardKey: 'wuxie', suit: 'CLUB', rank: 'K' },
    { cardKey: 'tiesuo', suit: 'CLUB', rank: 'K' },
];

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { DECK_CONFIG };
}
