/**
 * 牌堆配置（双端共享）
 *
 * 设计目标：
 *   - 统一双端牌堆数据源，避免重复维护两份 160 张牌的配置
 *   - 数据基于官方牌堆完整数据（标准版 108 张 + 军争篇 52 张 = 160 张）
 *   - 服务端通过 ES Module import 直接使用
 *   - 客户端通过 <script> 标签加载，挂到 window
 *
 * 花色约定：
 *   - 本文件统一使用小写花色字符串（'heart'/'spade'/'diamond'/'club'）
 *   - 与服务端 Utils.SUIT_TO_SYMBOL 的 key 格式一致
 *   - 客户端通过 js/config/deck_config.js 包装层转换为大写格式
 *
 * 数据来源：三国杀官方牌堆完整数据.md（2026-05-20 整理）
 *
 * 格式：IIFE 兼容浏览器（window）与 Node.js（module.exports）
 */
(function () {
    'use strict';

    /**
     * 标准版 + 军争篇 完整牌堆配置（160 张）
     * 按花色分类，每花色 40 张
     */
    const DECK_CONFIG = [
        // ==================== 红桃 heart (40张) ====================
        // A
        { cardKey: 'taoyuan', suit: 'heart', rank: 'A' },
        { cardKey: 'wanjian', suit: 'heart', rank: 'A' },
        { cardKey: 'wuxie', suit: 'heart', rank: 'A' },
        // 2
        { cardKey: 'shan', suit: 'heart', rank: '2' },
        { cardKey: 'shan', suit: 'heart', rank: '2' },
        { cardKey: 'huogong', suit: 'heart', rank: '2' },
        // 3
        { cardKey: 'tao', suit: 'heart', rank: '3' },
        { cardKey: 'wugu', suit: 'heart', rank: '3' },
        { cardKey: 'huogong', suit: 'heart', rank: '3' },
        // 4
        { cardKey: 'tao', suit: 'heart', rank: '4' },
        { cardKey: 'wugu', suit: 'heart', rank: '4' },
        { cardKey: 'huosha', suit: 'heart', rank: '4' },
        // 5
        { cardKey: 'qilin', suit: 'heart', rank: '5' },
        { cardKey: 'tao', suit: 'heart', rank: '5' },
        // 6
        { cardKey: 'tao', suit: 'heart', rank: '6' },
        { cardKey: 'lebusishu', suit: 'heart', rank: '6' },
        { cardKey: 'tao', suit: 'heart', rank: '6' },
        // 7
        { cardKey: 'tao', suit: 'heart', rank: '7' },
        { cardKey: 'wuzhong', suit: 'heart', rank: '7' },
        { cardKey: 'huosha', suit: 'heart', rank: '7' },
        // 8
        { cardKey: 'tao', suit: 'heart', rank: '8' },
        { cardKey: 'wuzhong', suit: 'heart', rank: '8' },
        { cardKey: 'shan', suit: 'heart', rank: '8' },
        // 9
        { cardKey: 'tao', suit: 'heart', rank: '9' },
        { cardKey: 'wuzhong', suit: 'heart', rank: '9' },
        { cardKey: 'shan', suit: 'heart', rank: '9' },
        // 10
        { cardKey: 'sha', suit: 'heart', rank: '10' },
        { cardKey: 'sha', suit: 'heart', rank: '10' },
        { cardKey: 'huosha', suit: 'heart', rank: '10' },
        // J
        { cardKey: 'sha', suit: 'heart', rank: 'J' },
        { cardKey: 'wuzhong', suit: 'heart', rank: 'J' },
        { cardKey: 'shan', suit: 'heart', rank: 'J' },
        // Q
        { cardKey: 'tao', suit: 'heart', rank: 'Q' },
        { cardKey: 'shandian', suit: 'heart', rank: 'Q' },
        { cardKey: 'shan', suit: 'heart', rank: 'Q' },
        // K
        { cardKey: 'shan', suit: 'heart', rank: 'K' },
        { cardKey: 'zhuahuang', suit: 'heart', rank: 'K' },
        { cardKey: 'wuxie', suit: 'heart', rank: 'K' },

        // ==================== 黑桃 spade (40张) ====================
        // A
        { cardKey: 'juedou', suit: 'spade', rank: 'A' },
        { cardKey: 'shandian', suit: 'spade', rank: 'A' },
        { cardKey: 'gudingdao', suit: 'spade', rank: 'A' },
        // 2
        { cardKey: 'cixiong', suit: 'spade', rank: '2' },
        { cardKey: 'bagua', suit: 'spade', rank: '2' },
        { cardKey: 'tengjia', suit: 'spade', rank: '2' },
        // 3
        { cardKey: 'guohe', suit: 'spade', rank: '3' },
        { cardKey: 'shunshou', suit: 'spade', rank: '3' },
        { cardKey: 'jiu', suit: 'spade', rank: '3' },
        // 4
        { cardKey: 'guohe', suit: 'spade', rank: '4' },
        { cardKey: 'shunshou', suit: 'spade', rank: '4' },
        { cardKey: 'leisha', suit: 'spade', rank: '4' },
        { cardKey: 'leisha', suit: 'spade', rank: '4' },
        // 5
        { cardKey: 'qinglong', suit: 'spade', rank: '5' },
        { cardKey: 'leisha', suit: 'spade', rank: '5' },
        { cardKey: 'leisha', suit: 'spade', rank: '5' },
        // 6
        { cardKey: 'lebusishu', suit: 'spade', rank: '6' },
        { cardKey: 'qinggang', suit: 'spade', rank: '6' },
        { cardKey: 'leisha', suit: 'spade', rank: '6' },
        { cardKey: 'leisha', suit: 'spade', rank: '6' },
        // 7
        { cardKey: 'sha', suit: 'spade', rank: '7' },
        { cardKey: 'nanman', suit: 'spade', rank: '7' },
        { cardKey: 'leisha', suit: 'spade', rank: '7' },
        { cardKey: 'leisha', suit: 'spade', rank: '7' },
        // 8
        { cardKey: 'sha', suit: 'spade', rank: '8' },
        { cardKey: 'sha', suit: 'spade', rank: '8' },
        { cardKey: 'leisha', suit: 'spade', rank: '8' },
        { cardKey: 'leisha', suit: 'spade', rank: '8' },
        // 9
        { cardKey: 'sha', suit: 'spade', rank: '9' },
        { cardKey: 'sha', suit: 'spade', rank: '9' },
        { cardKey: 'jiu', suit: 'spade', rank: '9' },
        // 10
        { cardKey: 'sha', suit: 'spade', rank: '10' },
        { cardKey: 'sha', suit: 'spade', rank: '10' },
        { cardKey: 'bingliang', suit: 'spade', rank: '10' },
        // J
        { cardKey: 'shunshou', suit: 'spade', rank: 'J' },
        { cardKey: 'wuxie', suit: 'spade', rank: 'J' },
        { cardKey: 'tiesuo', suit: 'spade', rank: 'J' },
        // Q
        { cardKey: 'guohe', suit: 'spade', rank: 'Q' },
        { cardKey: 'zhangba', suit: 'spade', rank: 'Q' },
        { cardKey: 'tiesuo', suit: 'spade', rank: 'Q' },
        // K
        { cardKey: 'nanman', suit: 'spade', rank: 'K' },
        { cardKey: 'dawan', suit: 'spade', rank: 'K' },
        { cardKey: 'wuxie', suit: 'spade', rank: 'K' },

        // ==================== 方块 diamond (40张) ====================
        // A
        { cardKey: 'zhuge', suit: 'diamond', rank: 'A' },
        { cardKey: 'juedou', suit: 'diamond', rank: 'A' },
        { cardKey: 'zhuque', suit: 'diamond', rank: 'A' },
        // 2
        { cardKey: 'shan', suit: 'diamond', rank: '2' },
        { cardKey: 'shan', suit: 'diamond', rank: '2' },
        { cardKey: 'tao', suit: 'diamond', rank: '2' },
        { cardKey: 'tao', suit: 'diamond', rank: '2' },
        // 3
        { cardKey: 'shan', suit: 'diamond', rank: '3' },
        { cardKey: 'shan', suit: 'diamond', rank: '3' },
        { cardKey: 'tao', suit: 'diamond', rank: '3' },
        { cardKey: 'tao', suit: 'diamond', rank: '3' },
        // 4
        { cardKey: 'shunshou', suit: 'diamond', rank: '4' },
        { cardKey: 'shunshou', suit: 'diamond', rank: '4' },
        { cardKey: 'huosha', suit: 'diamond', rank: '4' },
        { cardKey: 'huosha', suit: 'diamond', rank: '4' },
        // 5
        { cardKey: 'shan', suit: 'diamond', rank: '5' },
        { cardKey: 'guanshi', suit: 'diamond', rank: '5' },
        { cardKey: 'huosha', suit: 'diamond', rank: '5' },
        { cardKey: 'huosha', suit: 'diamond', rank: '5' },
        // 6
        { cardKey: 'sha', suit: 'diamond', rank: '6' },
        { cardKey: 'shan', suit: 'diamond', rank: '6' },
        { cardKey: 'shan', suit: 'diamond', rank: '6' },
        { cardKey: 'shan', suit: 'diamond', rank: '6' },
        // 7
        { cardKey: 'sha', suit: 'diamond', rank: '7' },
        { cardKey: 'shan', suit: 'diamond', rank: '7' },
        { cardKey: 'shan', suit: 'diamond', rank: '7' },
        { cardKey: 'shan', suit: 'diamond', rank: '7' },
        // 8
        { cardKey: 'sha', suit: 'diamond', rank: '8' },
        { cardKey: 'shan', suit: 'diamond', rank: '8' },
        { cardKey: 'shan', suit: 'diamond', rank: '8' },
        { cardKey: 'shan', suit: 'diamond', rank: '8' },
        // 9
        { cardKey: 'sha', suit: 'diamond', rank: '9' },
        { cardKey: 'shan', suit: 'diamond', rank: '9' },
        { cardKey: 'jiu', suit: 'diamond', rank: '9' },
        // 10
        { cardKey: 'sha', suit: 'diamond', rank: '10' },
        { cardKey: 'shan', suit: 'diamond', rank: '10' },
        { cardKey: 'shan', suit: 'diamond', rank: '10' },
        { cardKey: 'shan', suit: 'diamond', rank: '10' },
        // J
        { cardKey: 'shan', suit: 'diamond', rank: 'J' },
        { cardKey: 'shan', suit: 'diamond', rank: 'J' },
        { cardKey: 'shan', suit: 'diamond', rank: 'J' },
        { cardKey: 'shan', suit: 'diamond', rank: 'J' },
        // Q
        { cardKey: 'tao', suit: 'diamond', rank: 'Q' },
        { cardKey: 'wuxie', suit: 'diamond', rank: 'Q' },
        { cardKey: 'huogong', suit: 'diamond', rank: 'Q' },
        // K
        { cardKey: 'sha', suit: 'diamond', rank: 'K' },
        { cardKey: 'zixing', suit: 'diamond', rank: 'K' },
        { cardKey: 'hualiu', suit: 'diamond', rank: 'K' },

        // ==================== 梅花 club (40张) ====================
        // A
        { cardKey: 'juedou', suit: 'club', rank: 'A' },
        { cardKey: 'zhuge', suit: 'club', rank: 'A' },
        { cardKey: 'baiyin', suit: 'club', rank: 'A' },
        // 2
        { cardKey: 'sha', suit: 'club', rank: '2' },
        { cardKey: 'bagua', suit: 'club', rank: '2' },
        { cardKey: 'tengjia', suit: 'club', rank: '2' },
        { cardKey: 'renwang', suit: 'club', rank: '2' },
        // 3（官方：顺手牵羊 + 过河拆桥 + 酒）
        { cardKey: 'shunshou', suit: 'club', rank: '3' },
        { cardKey: 'guohe', suit: 'club', rank: '3' },
        { cardKey: 'jiu', suit: 'club', rank: '3' },
        // 4（官方：过河拆桥 + 闪电 + 兵粮寸断）
        { cardKey: 'guohe', suit: 'club', rank: '4' },
        { cardKey: 'shandian', suit: 'club', rank: '4' },
        { cardKey: 'bingliang', suit: 'club', rank: '4' },
        // 5
        { cardKey: 'sha', suit: 'club', rank: '5' },
        { cardKey: 'dilu', suit: 'club', rank: '5' },
        { cardKey: 'leisha', suit: 'club', rank: '5' },
        { cardKey: 'leisha', suit: 'club', rank: '5' },
        // 6
        { cardKey: 'sha', suit: 'club', rank: '6' },
        { cardKey: 'sha', suit: 'club', rank: '6' },
        { cardKey: 'leisha', suit: 'club', rank: '6' },
        { cardKey: 'leisha', suit: 'club', rank: '6' },
        // 7
        { cardKey: 'sha', suit: 'club', rank: '7' },
        { cardKey: 'nanman', suit: 'club', rank: '7' },
        { cardKey: 'leisha', suit: 'club', rank: '7' },
        { cardKey: 'leisha', suit: 'club', rank: '7' },
        // 8
        { cardKey: 'sha', suit: 'club', rank: '8' },
        { cardKey: 'sha', suit: 'club', rank: '8' },
        { cardKey: 'leisha', suit: 'club', rank: '8' },
        { cardKey: 'leisha', suit: 'club', rank: '8' },
        // 9
        { cardKey: 'sha', suit: 'club', rank: '9' },
        { cardKey: 'sha', suit: 'club', rank: '9' },
        { cardKey: 'jiu', suit: 'club', rank: '9' },
        // 10
        { cardKey: 'sha', suit: 'club', rank: '10' },
        { cardKey: 'sha', suit: 'club', rank: '10' },
        { cardKey: 'tiesuo', suit: 'club', rank: '10' },
        // J
        { cardKey: 'sha', suit: 'club', rank: 'J' },
        { cardKey: 'sha', suit: 'club', rank: 'J' },
        { cardKey: 'tiesuo', suit: 'club', rank: 'J' },
        // Q
        { cardKey: 'jiedao', suit: 'club', rank: 'Q' },
        { cardKey: 'wuxie', suit: 'club', rank: 'Q' },
        { cardKey: 'tiesuo', suit: 'club', rank: 'Q' },
        // K
        { cardKey: 'jiedao', suit: 'club', rank: 'K' },
        { cardKey: 'wuxie', suit: 'club', rank: 'K' },
        { cardKey: 'tiesuo', suit: 'club', rank: 'K' },
    ];

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { DECK_CONFIG };
    } else {
        window.DECK_CONFIG = DECK_CONFIG;
    }
})();
