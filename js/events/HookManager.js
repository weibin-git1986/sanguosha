// Hook管理器 - 统一管理技能触发点

class HookManager {
    constructor() {
        this.hooks = new Map();
        this.eventManager = null;
        this.skillManager = null;
    }

    setEventManager(eventManager) {
        this.eventManager = eventManager;
    }

    setSkillManager(skillManager) {
        this.skillManager = skillManager;
    }

    register(triggerType, skillHandler, priority = HOOK_PRIORITIES.NORMAL) {
        if (!this.hooks.has(triggerType)) {
            this.hooks.set(triggerType, []);
        }
        const hooks = this.hooks.get(triggerType);

        const hookEntry = {
            id: Utils.generateId(),
            skillId: skillHandler.skillId,
            handler: skillHandler,
            priority: priority,
            enabled: true
        };

        hooks.push(hookEntry);
        hooks.sort((a, b) => b.priority - a.priority);

        return hookEntry.id;
    }

    registerOnce(triggerType, skillHandler, priority = HOOK_PRIORITIES.NORMAL) {
        const hookId = this.register(triggerType, skillHandler, priority);
        const hooks = this.hooks.get(triggerType);
        const hook = hooks.find(h => h.id === hookId);
        if (hook) {
            hook.once = true;
        }
        return hookId;
    }

    unregister(triggerType, skillId) {
        if (!this.hooks.has(triggerType)) return false;

        const hooks = this.hooks.get(triggerType);
        const index = hooks.findIndex(h => h.skillId === skillId);

        if (index > -1) {
            hooks.splice(index, 1);
            return true;
        }
        return false;
    }

    unregisterById(hookId) {
        for (const [triggerType, hooks] of this.hooks) {
            const index = hooks.findIndex(h => h.id === hookId);
            if (index > -1) {
                hooks.splice(index, 1);
                return true;
            }
        }
        return false;
    }

    disable(hookId) {
        for (const hooks of this.hooks.values()) {
            const hook = hooks.find(h => h.id === hookId);
            if (hook) {
                hook.enabled = false;
                return true;
            }
        }
        return false;
    }

    enable(hookId) {
        for (const hooks of this.hooks.values()) {
            const hook = hooks.find(h => h.id === hookId);
            if (hook) {
                hook.enabled = true;
                return true;
            }
        }
        return false;
    }

    getHooks(triggerType) {
        return this.hooks.get(triggerType) || [];
    }

    getAllHooks() {
        const all = [];
        for (const [triggerType, hooks] of this.hooks) {
            for (const hook of hooks) {
                all.push({ triggerType, ...hook });
            }
        }
        return all;
    }

    clear(triggerType = null) {
        if (triggerType) {
            this.hooks.delete(triggerType);
        } else {
            this.hooks.clear();
        }
    }

    async trigger(triggerType, context) {
        const hooks = this.hooks.get(triggerType) || [];
        const results = [];

        for (let i = 0; i < hooks.length; i++) {
            const hook = hooks[i];

            if (!hook.enabled) continue;

            try {
                const result = await hook.handler.trigger(context);

                if (result) {
                    results.push({
                        skillId: hook.skillId,
                        hookId: hook.id,
                        result: result
                    });

                    if (result.stopPropagation) {
                        break;
                    }
                }

                if (hook.once) {
                    hooks.splice(i, 1);
                    i--;
                }
            } catch (error) {
                console.error(`Hook trigger error [${triggerType}][${hook.skillId}]:`, error);
            }
        }

        return results;
    }

    triggerSync(triggerType, context) {
        const hooks = this.hooks.get(triggerType) || [];
        const results = [];

        for (let i = 0; i < hooks.length; i++) {
            const hook = hooks[i];

            if (!hook.enabled) continue;

            try {
                const result = hook.handler.trigger(context);

                if (result) {
                    results.push({
                        skillId: hook.skillId,
                        hookId: hook.id,
                        result: result
                    });

                    if (result.stopPropagation) {
                        break;
                    }
                }
            } catch (error) {
                console.error(`Hook triggerSync error [${triggerType}][${hook.skillId}]:`, error);
            }
        }

        return results;
    }

    hasActiveHook(triggerType) {
        const hooks = this.hooks.get(triggerType) || [];
        return hooks.some(h => h.enabled);
    }

    getHookCount(triggerType) {
        return this.hooks.get(triggerType)?.length || 0;
    }
}

const hookManager = new HookManager();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { HookManager, hookManager };
}
