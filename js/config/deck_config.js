// 卡组配置文件 - 从 shared 层导入（双端共用一份数据）
// 数据源：shared/deck_config.js（基于官方牌堆完整数据，标准版+军争篇共160张牌）
//
// 花色适配说明：
//   shared 层使用小写花色（heart/spade/diamond/club），与服务端一致
//   客户端需要大写花色（HEART/SPADE/DIAMOND/CLUB）作为 SUITS 对象的 key
//   因此此处将 shared 数据的花色转为大写后赋值给全局 DECK_CONFIG
(function () {
    'use strict';

    // 从 shared 层获取数据（shared/deck_config.js 通过 <script> 标签先加载，挂到 window.DECK_CONFIG）
    // shared 数据使用小写花色，此处转换为大写以适配客户端 SUITS 对象
    const sharedDeck = (typeof window !== 'undefined' && window.DECK_CONFIG) || [];
    const DECK_CONFIG = sharedDeck.map(function (config) {
        return {
            cardKey: config.cardKey,
            suit: config.suit ? config.suit.toUpperCase() : config.suit,
            rank: config.rank
        };
    });

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { DECK_CONFIG };
    } else {
        // 覆盖 shared 层的小写花色版本，供客户端 Deck.js 使用大写花色
        window.DECK_CONFIG = DECK_CONFIG;
    }
})();
