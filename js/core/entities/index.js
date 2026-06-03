// 实体模块导出

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        ...require('./StatusEffect'),
        ...require('./Equipment'),
        ...require('./HeroRegistry')
    };
}
