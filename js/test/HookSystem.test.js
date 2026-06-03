// Hook系统单元测试

describe('HookTypes', () => {
    it('should have all required hook types', () => {
        expect(HOOK_TYPES).toBeDefined();
        expect(typeof HOOK_TYPES).toBe('object');
    });

    it('should have damage related hooks', () => {
        expect(HOOK_TYPES.DAMAGE_BEFORE).toBe('damage:before');
        expect(HOOK_TYPES.DAMAGE_ON).toBe('damage:on');
        expect(HOOK_TYPES.DAMAGE_AFTER).toBe('damage:after');
    });

    it('should have heal related hooks', () => {
        expect(HOOK_TYPES.HEAL_BEFORE).toBe('heal:before');
        expect(HOOK_TYPES.HEAL_ON).toBe('heal:on');
        expect(HOOK_TYPES.HEAL_AFTER).toBe('heal:after');
    });

    it('should have draw related hooks', () => {
        expect(HOOK_TYPES.DRAW_BEFORE).toBe('draw:before');
        expect(HOOK_TYPES.DRAW_ON).toBe('draw:on');
        expect(HOOK_TYPES.DRAW_AFTER).toBe('draw:after');
    });

    it('should have turn related hooks', () => {
        expect(HOOK_TYPES.TURN_START_BEFORE).toBe('turnStartBefore');
        expect(HOOK_TYPES.TURN_START_ON).toBe('turnStartOn');
        expect(HOOK_TYPES.TURN_END_BEFORE).toBe('turnEndBefore');
    });

    it('should have card related hooks', () => {
        expect(HOOK_TYPES.CARD_USE).toBe('card:use');
        expect(HOOK_TYPES.CARD_CONVERT).toBe('card:convert');
        expect(HOOK_TYPES.CARD_TARGET).toBe('card:target');
        expect(HOOK_TYPES.CARD_EFFECT).toBe('card:effect');
    });

    it('should have judge related hooks', () => {
        expect(HOOK_TYPES.JUDGE_BEFORE).toBe('judge:before');
        expect(HOOK_TYPES.JUDGE_AFTER).toBe('judge:after');
    });

    it('should have sha related hooks', () => {
        expect(HOOK_TYPES.SHA_LIMIT).toBe('sha:limit');
        expect(HOOK_TYPES.SHA_USE_BEFORE).toBe('sha:use:before');
        expect(HOOK_TYPES.SHA_DODGED).toBe('sha:dodged');
    });

    it('should have distance related hooks', () => {
        expect(HOOK_TYPES.DISTANCE_CALC).toBe('distance:calc');
        expect(HOOK_TYPES.DISTANCE_BONUS).toBe('distance:bonus');
        expect(HOOK_TYPES.DISTANCE_LIMIT).toBe('distance:limit');
    });

    it('should have TRIGGER_TO_HOOK_MAPPING', () => {
        expect(TRIGGER_TO_HOOK_MAPPING).toBeDefined();
        expect(TRIGGER_TO_HOOK_MAPPING['afterDamage']).toBe(HOOK_TYPES.DAMAGE_AFTER);
        expect(TRIGGER_TO_HOOK_MAPPING['drawPhase']).toBe(HOOK_TYPES.DRAW_ON);
        expect(TRIGGER_TO_HOOK_MAPPING['phaseUse']).toBe(HOOK_TYPES.PHASE_USE);
    });
});

describe('HookManager', () => {
    let hookManager;

    beforeEach(() => {
        hookManager = new HookManager();
    });

    it('should be creatable', () => {
        expect(hookManager).toBeDefined();
        expect(hookManager instanceof HookManager).toBe(true);
    });

    it('should register hooks', () => {
        const mockHandler = {
            skillId: 'testSkill',
            trigger: async (context) => ({ success: true })
        };

        const hookId = hookManager.register(HOOK_TYPES.DAMAGE_AFTER, mockHandler, HOOK_PRIORITIES.NORMAL);
        expect(hookId).toBeDefined();
        expect(hookManager.getHookCount(HOOK_TYPES.DAMAGE_AFTER)).toBe(1);
    });

    it('should unregister hooks', () => {
        const mockHandler = {
            skillId: 'testSkill',
            trigger: async (context) => ({ success: true })
        };

        const hookId = hookManager.register(HOOK_TYPES.DAMAGE_AFTER, mockHandler);
        expect(hookManager.getHookCount(HOOK_TYPES.DAMAGE_AFTER)).toBe(1);

        hookManager.unregister(HOOK_TYPES.DAMAGE_AFTER, 'testSkill');
        expect(hookManager.getHookCount(HOOK_TYPES.DAMAGE_AFTER)).toBe(0);
    });

    it('should trigger hooks in priority order', async () => {
        const callOrder = [];

        const lowPriorityHandler = {
            skillId: 'lowPriority',
            trigger: async (context) => {
                callOrder.push('low');
                return { success: true };
            }
        };

        const highPriorityHandler = {
            skillId: 'highPriority',
            trigger: async (context) => {
                callOrder.push('high');
                return { success: true };
            }
        };

        hookManager.register(HOOK_TYPES.DAMAGE_AFTER, lowPriorityHandler, HOOK_PRIORITIES.LOW);
        hookManager.register(HOOK_TYPES.DAMAGE_AFTER, highPriorityHandler, HOOK_PRIORITIES.HIGH);

        await hookManager.trigger(HOOK_TYPES.DAMAGE_AFTER, {});

        expect(callOrder[0]).toBe('high');
        expect(callOrder[1]).toBe('low');
    });

    it('should stop propagation when stopPropagation is returned', async () => {
        let secondCalled = false;

        const firstHandler = {
            skillId: 'first',
            trigger: async (context) => {
                return { stopPropagation: true };
            }
        };

        const secondHandler = {
            skillId: 'second',
            trigger: async (context) => {
                secondCalled = true;
                return { success: true };
            }
        };

        hookManager.register(HOOK_TYPES.DAMAGE_AFTER, firstHandler, HOOK_PRIORITIES.HIGH);
        hookManager.register(HOOK_TYPES.DAMAGE_AFTER, secondHandler, HOOK_PRIORITIES.LOW);

        const results = await hookManager.trigger(HOOK_TYPES.DAMAGE_AFTER, {});

        expect(secondCalled).toBe(false);
        expect(results).toHaveLength(1);
    });

    it('should clear all hooks when clear is called', () => {
        const mockHandler = {
            skillId: 'testSkill',
            trigger: async (context) => ({ success: true })
        };

        hookManager.register(HOOK_TYPES.DAMAGE_AFTER, mockHandler);
        hookManager.register(HOOK_TYPES.DRAW_ON, mockHandler);

        expect(hookManager.getAllHooks()).toHaveLength(2);

        hookManager.clear();

        expect(hookManager.getAllHooks()).toHaveLength(0);
    });

    it('should check if active hooks exist', () => {
        const mockHandler = {
            skillId: 'testSkill',
            trigger: async (context) => ({ success: true })
        };

        expect(hookManager.hasActiveHook(HOOK_TYPES.DAMAGE_AFTER)).toBe(false);

        hookManager.register(HOOK_TYPES.DAMAGE_AFTER, mockHandler);

        expect(hookManager.hasActiveHook(HOOK_TYPES.DAMAGE_AFTER)).toBe(true);
    });
});

describe('Hook Priorities', () => {
    it('should have correct priority values', () => {
        expect(HOOK_PRIORITIES.HIGH).toBe(100);
        expect(HOOK_PRIORITIES.NORMAL).toBe(50);
        expect(HOOK_PRIORITIES.LOW).toBe(10);
    });

    it('should order hooks correctly by priority', () => {
        expect(HOOK_PRIORITIES.HIGH).toBeGreaterThan(HOOK_PRIORITIES.NORMAL);
        expect(HOOK_PRIORITIES.NORMAL).toBeGreaterThan(HOOK_PRIORITIES.LOW);
    });
});
