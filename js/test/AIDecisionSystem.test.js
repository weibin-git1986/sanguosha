// AI决策系统单元测试

describe('AIDecisionRegistry', () => {
    let registry;

    beforeEach(() => {
        registry = new AIDecisionRegistry();
    });

    it('should register skill decisions', () => {
        const handler = {
            execute: async (context) => ({ success: true })
        };

        registry.registerSkillDecision('rende', handler, DECISION_PRIORITIES.HIGH);
        const decision = registry.getSkillDecision('rende');

        expect(decision).toBeDefined();
        expect(decision.handler).toBe(handler);
        expect(decision.priority).toBe(DECISION_PRIORITIES.HIGH);
    });

    it('should register hero decisions', () => {
        const handler = {
            execute: async (context) => ({ success: true })
        };

        registry.registerHeroDecision('liubei', handler, DECISION_PRIORITIES.NORMAL);
        const decision = registry.getHeroDecision('liubei');

        expect(decision).toBeDefined();
        expect(decision.handler).toBe(handler);
    });

    it('should register card decisions', () => {
        const handler = {
            execute: async (context) => ({ success: true })
        };

        registry.registerCardDecision('sha', handler, DECISION_PRIORITIES.HIGH);
        const decision = registry.getCardDecision('sha');

        expect(decision).toBeDefined();
        expect(decision.handler).toBe(handler);
    });

    it('should register global decisions', () => {
        const handler = {
            execute: async (context) => ({ success: true }),
            canHandle: (cardKey, cardMeta) => cardMeta?.type === 'basic'
        };

        registry.registerGlobalDecision(DECISION_TYPES.CARD_USE, handler, DECISION_PRIORITIES.NORMAL);
        const decisions = registry.getGlobalDecisions(DECISION_TYPES.CARD_USE);

        expect(decisions).toHaveLength(1);
        expect(decisions[0].handler).toBe(handler);
    });

    it('should execute decisions', async () => {
        const handler = {
            execute: async (context) => ({ success: true, value: 100 })
        };

        registry.registerSkillDecision('testSkill', handler);
        const decision = registry.getSkillDecision('testSkill');

        const result = await registry.executeDecision(decision, {});

        expect(result.executed).toBe(true);
        expect(result.result.success).toBe(true);
    });

    it('should cache decisions', () => {
        const handler = {
            execute: async (context) => ({ success: true })
        };

        registry.registerSkillDecision('cachedSkill', handler);

        const decision1 = registry.getDecisionForSkill('cachedSkill');
        const decision2 = registry.getDecisionForSkill('cachedSkill');

        expect(decision1).toBe(decision2);
    });

    it('should invalidate cache on new registration', () => {
        const handler = {
            execute: async (context) => ({ success: true })
        };

        registry.registerSkillDecision('newSkill', handler);
        registry.getDecisionForSkill('newSkill');

        registry.registerSkillDecision('newSkill', handler, DECISION_PRIORITIES.HIGH);

        expect(registry.decisionCache.size).toBe(0);
    });

    it('should unregister decisions', () => {
        const handler = {
            execute: async (context) => ({ success: true })
        };

        registry.registerSkillDecision('toRemove', handler);
        expect(registry.getSkillDecision('toRemove')).toBeDefined();

        registry.unregisterSkillDecision('toRemove');
        expect(registry.getSkillDecision('toRemove')).toBeNull();
    });

    it('should serialize registered decisions', () => {
        const handler = {
            execute: async (context) => ({ success: true })
        };

        registry.registerSkillDecision('serializeSkill', handler);
        registry.registerHeroDecision('serializeHero', handler);
        registry.registerCardDecision('serializeCard', handler);

        const serialized = registry.serialize();

        expect(serialized.skillDecisions).toContain('serializeSkill');
        expect(serialized.heroDecisions).toContain('serializeHero');
        expect(serialized.cardDecisions).toContain('serializeCard');
    });
});

describe('AIDecisionBase', () => {
    class MockDecisionBase extends AIDecisionBase {
        async findBestDecision(decisionType, context) {
            return {
                action: 'test',
                score: 100
            };
        }

        async executeDecision(decision, context) {
            return { executed: true, decision };
        }
    }

    let mockPlayer;
    let mockGame;
    let decisionBase;

    beforeEach(() => {
        mockPlayer = { id: 'player1', role: 'rebel', hp: 3, maxHp: 4, hand: [], skills: [] };
        mockGame = { players: [], gameMode: 'identity' };
        decisionBase = new MockDecisionBase(mockPlayer, mockGame);
    });

    it('should initialize with player and game', () => {
        expect(decisionBase.player).toBe(mockPlayer);
        expect(decisionBase.game).toBe(mockGame);
    });

    it('should build context', () => {
        const context = decisionBase.buildContext('test', { option: 'value' });

        expect(context.player).toBe(mockPlayer);
        expect(context.game).toBe(mockGame);
        expect(context.decisionType).toBe('test');
        expect(context.options.option).toBe('value');
        expect(context.timestamp).toBeDefined();
    });

    it('should check if action is valid', () => {
        const validAction = {
            requiresTarget: true,
            target: { id: 'target1' },
            minHp: 2
        };

        expect(decisionBase.isActionValid(validAction)).toBe(true);

        const invalidAction = {
            requiresTarget: true,
            minHp: 5
        };

        expect(decisionBase.isActionValid(invalidAction)).toBe(false);
    });

    it('should check if player has card', () => {
        decisionBase.player.hand = [
            { key: 'sha', type: 'basic' },
            { key: 'shan', type: 'basic' }
        ];

        expect(decisionBase.hasCard('sha')).toBe(true);
        expect(decisionBase.hasCard('tao')).toBe(false);
    });

    it('should check if player has skill', () => {
        decisionBase.player.skills = [
            { name: '武圣', id: 'wusheng' },
            { name: '咆哮', id: 'paoxiao' }
        ];

        expect(decisionBase.hasSkill('wusheng')).toBe(true);
        expect(decisionBase.hasSkill('仁德')).toBe(true);
        expect(decisionBase.hasSkill('rende')).toBe(true);
    });

    it('should get priority score', () => {
        const action = { baseScore: 50 };
        const context = {};

        const score = decisionBase.getPriorityScore(action, context);

        expect(score).toBe(50);
    });

    it('should identify allies correctly', () => {
        const lord = { id: 'lord', role: 'lord', isDead: false };
        const loyalist = { id: 'loyalist', role: 'loyalist', isDead: false };
        const rebel = { id: 'rebel', role: 'rebel', isDead: false };
        const traitor = { id: 'traitor', role: 'traitor', isDead: false };

        mockGame.players = [lord, loyalist, rebel, traitor];
        mockGame.gameMode = 'identity';
        decisionBase.player.role = 'lord';

        expect(decisionBase.isAlly(lord)).toBe(false);
        expect(decisionBase.isAlly(loyalist)).toBe(true);
        expect(decisionBase.isAlly(rebel)).toBe(false);
    });
});

describe('SkillDecisionBase', () => {
    class TestSkillDecision extends SkillDecisionBase {
        getDefaultDecision(context) {
            return {
                shouldUse: false,
                reason: 'testDefault'
            };
        }

        async executeDecision(decision, context) {
            return { executed: true, decision };
        }
    }

    let mockPlayer;
    let mockGame;
    let skillDecision;

    beforeEach(() => {
        mockPlayer = {
            id: 'player1',
            role: 'rebel',
            hp: 3,
            maxHp: 4,
            hand: [],
            skills: [{ name: '测试技能', id: 'test', type: 'passive' }]
        };
        mockGame = { players: [], gameMode: 'identity' };
        skillDecision = new TestSkillDecision(mockPlayer, mockGame);
        skillDecision.skillId = 'test';
        skillDecision.skillMeta = {
            id: 'test',
            name: '测试技能',
            type: 'passive',
            trigger: 'phaseUse'
        };
    });

    it('should evaluate skill targets', () => {
        const targets = [
            { id: 'target1', hp: 1 },
            { id: 'target2', hp: 3 }
        ];

        skillDecision.evaluateTarget = (target) => 10 - target.hp;

        const result = skillDecision.evaluateSkillTargets(targets, {});

        expect(result).toBeDefined();
        expect(result.target.id).toBe('target1');
        expect(result.score).toBe(9);
    });

    it('should return null for empty targets', () => {
        const result = skillDecision.evaluateSkillTargets([], {});

        expect(result).toBeNull();
    });

    it('should check if can use skill', () => {
        skillDecision.skillMeta.limit = 1;
        skillDecision.skillUsed = 0;

        expect(skillDecision.canUseSkill()).toBe(true);

        skillDecision.skillUsed = 1;
        expect(skillDecision.canUseSkill()).toBe(false);
    });

    it('should not allow lord skill for non-lord', () => {
        skillDecision.skillMeta.type = 'lord';
        mockPlayer.isLord = false;

        expect(skillDecision.canUseSkill()).toBe(false);
    });
});

describe('CardDecisionBase', () => {
    class TestCardDecision extends CardDecisionBase {
        getDefaultDecision(context) {
            return { shouldUse: false };
        }

        async executeDecision(decision, context) {
            return { executed: true, decision };
        }
    }

    let mockPlayer;
    let mockGame;
    let cardDecision;

    beforeEach(() => {
        mockPlayer = {
            id: 'player1',
            role: 'rebel',
            hp: 3,
            maxHp: 4,
            hand: [{ key: 'sha', type: 'basic' }]
        };
        mockGame = { players: [], gameMode: 'identity' };
        cardDecision = new TestCardDecision(mockPlayer, mockGame);
        cardDecision.cardKey = 'sha';
        cardDecision.cardMeta = {
            key: 'sha',
            name: '杀',
            type: 'basic'
        };
    });

    it('should evaluate card targets', () => {
        const targets = [
            { id: 'target1', hp: 4 },
            { id: 'target2', hp: 1 }
        ];

        cardDecision.evaluateTarget = (target) => 5 - target.hp;

        const result = cardDecision.evaluateCardTargets(targets, {});

        expect(result).toBeDefined();
        expect(result.target.id).toBe('target2');
        expect(result.score).toBe(4);
    });

    it('should check if can use card', () => {
        expect(cardDecision.canUseCard()).toBe(true);

        cardDecision.cardKey = 'tao';
        expect(cardDecision.canUseCard()).toBe(false);
    });
});
