// Handler工厂类 - 统一管理所有技能Handler实例
// 为渐进式迁移设计：支持Handler类和旧方法并存

const { getHandlerClass } = require('./handlers/index.js');

class HandlerFactory {
    constructor(game) {
        this.game = game;
        this.handlers = new Map();
        this.methodHandlers = new Map();
    }

    registerMethodHandler(skillId, method) {
        this.methodHandlers.set(skillId, method);
    }

    getHandler(skillId, player) {
        if (!player) return null;

        const key = `${skillId}_${player.id}`;

        if (this.handlers.has(key)) {
            return this.handlers.get(key);
        }

        const HandlerClass = getHandlerClass(skillId);
        if (HandlerClass) {
            const skillMeta = this.getSkillMeta(skillId);
            const handler = new HandlerClass(skillMeta, player, this.game);
            this.handlers.set(key, handler);
            return handler;
        }

        return null;
    }

    getMethodHandler(skillId) {
        return this.methodHandlers.get(skillId) || null;
    }

    hasHandlerClass(skillId) {
        return getHandlerClass(skillId) !== null;
    }

    hasMethodHandler(skillId) {
        return this.methodHandlers.has(skillId);
    }

    getHandlerOrMethod(skillId, player) {
        const handler = this.getHandler(skillId, player);
        if (handler) {
            return {
                type: 'class',
                handler: handler,
                invoke: (context) => handler.invoke(context)
            };
        }

        const method = this.getMethodHandler(skillId);
        if (method) {
            return {
                type: 'method',
                handler: method,
                invoke: (player, skill, context) => method.call(this, player, skill, context)
            };
        }

        return null;
    }

    getSkillMeta(skillId) {
        if (typeof SKILL_DATABASE !== 'undefined' && SKILL_DATABASE[skillId]) {
            return SKILL_DATABASE[skillId];
        }
        return { id: skillId, name: skillId };
    }

    resetPlayerHandlers(playerId) {
        for (const [key, handler] of this.handlers) {
            if (key.endsWith(`_${playerId}`)) {
                if (typeof handler.reset === 'function') {
                    handler.reset();
                }
            }
        }
    }

    resetAllHandlers() {
        for (const handler of this.handlers.values()) {
            if (typeof handler.reset === 'function') {
                handler.reset();
            }
        }
    }

    clear() {
        this.handlers.clear();
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { HandlerFactory };
}
