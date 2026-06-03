// 技能处理器导出模块 - 浏览器版本

function toHandlerName(skillId) {
    if (!skillId) return null;
    const upperFirst = skillId.charAt(0).toUpperCase() + skillId.slice(1);
    return upperFirst + 'Handler';
}

function getHandlerClass(skillId) {
    const handlerName = toHandlerName(skillId);
    if (typeof window !== 'undefined' && window[handlerName]) {
        return window[handlerName];
    }
    if (typeof global !== 'undefined' && global[handlerName]) {
        return global[handlerName];
    }
    return null;
}

function createHandler(skillId, skillMeta, player, game) {
    const HandlerClass = getHandlerClass(skillId);
    if (!HandlerClass) return null;
    return new HandlerClass(skillMeta, player, game);
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        getHandlerClass,
        createHandler
    };
}

if (typeof window !== 'undefined') {
    window.getHandlerClass = getHandlerClass;
    window.createHandler = createHandler;
}