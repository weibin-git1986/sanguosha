// 技能处理器单元测试

describe('SkillHandler Base Classes', () => {
    class MockSkillHandler extends SkillHandler {
        async trigger(context = {}) {
            return { triggered: true, context };
        }
    }

    class MockPassiveHandler extends PassiveSkillHandler {
        async doExecute(context = {}) {
            return { triggered: true, passive: true };
        }
    }

    class MockActiveHandler extends ActiveSkillHandler {
        async canUseSkill(context = {}) {
            return this.player.hand.length > 0;
        }
        async doExecute(context = {}) {
            this.use();
            return { triggered: true, active: true };
        }
    }

    let mockPlayer;
    let mockGame;
    let mockMeta;

    beforeEach(() => {
        mockPlayer = {
            id: 'player1',
            hand: [{ key: 'sha' }],
            hp: 3,
            maxHp: 4
        };
        mockGame = {
            deck: [{ key: 'shan' }],
            discardPile: []
        };
        mockMeta = {
            id: 'testSkill',
            name: '测试技能',
            type: 'passive'
        };
    });

    describe('SkillHandler', () => {
        it('should create skill handler with meta and player', () => {
            const handler = new MockSkillHandler(mockMeta, mockPlayer, mockGame);

            expect(handler.skillId).toBe('testSkill');
            expect(handler.skillName).toBe('测试技能');
            expect(handler.player).toBe(mockPlayer);
            expect(handler.game).toBe(mockGame);
            expect(handler.enabled).toBe(true);
        });

        it('should get and set state', () => {
            const handler = new MockSkillHandler(mockMeta, mockPlayer, mockGame);

            handler.setState('key1', 'value1');
            expect(handler.getState('key1')).toBe('value1');
        });

        it('should enable and disable', () => {
            const handler = new MockSkillHandler(mockMeta, mockPlayer, mockGame);

            handler.disable();
            expect(handler.canUse()).toBe(false);

            handler.enable();
            expect(handler.canUse()).toBe(true);
        });

        it('should serialize state', () => {
            const handler = new MockSkillHandler(mockMeta, mockPlayer, mockGame);
            handler.setState('test', 'value');

            const serialized = handler.serialize();

            expect(serialized.skillId).toBe('testSkill');
            expect(serialized.state.test).toBe('value');
            expect(serialized.enabled).toBe(true);
        });
    });

    describe('PassiveSkillHandler', () => {
        it('should trigger doExecute when enabled', async () => {
            const handler = new MockPassiveHandler(mockMeta, mockPlayer, mockGame);

            const result = await handler.trigger({});

            expect(result.triggered).toBe(true);
            expect(result.passive).toBe(true);
        });

        it('should not trigger when disabled', async () => {
            const handler = new MockPassiveHandler(mockMeta, mockPlayer, mockGame);
            handler.disable();

            const result = await handler.trigger({});

            expect(result.triggered).toBe(false);
            expect(result.reason).toBe('disabled');
        });
    });

    describe('ActiveSkillHandler', () => {
        it('should track usage count', async () => {
            const activeMeta = { ...mockMeta, type: 'active', maxUses: 2 };
            const handler = new MockActiveHandler(activeMeta, mockPlayer, mockGame);

            expect(handler.canUse()).toBe(true);

            await handler.trigger({});
            expect(handler.usedCount).toBe(1);
            expect(handler.canUse()).toBe(true);

            await handler.trigger({});
            expect(handler.usedCount).toBe(2);
            expect(handler.canUse()).toBe(false);
        });

        it('should reset usage', async () => {
            const activeMeta = { ...mockMeta, type: 'active', maxUses: 1 };
            const handler = new MockActiveHandler(activeMeta, mockPlayer, mockGame);

            await handler.trigger({});
            expect(handler.canUse()).toBe(false);

            handler.reset();
            expect(handler.usedCount).toBe(0);
            expect(handler.canUse()).toBe(true);
        });
    });
});

describe('RendeHandler', () => {
    let RendeHandler;
    let handler;
    let mockPlayer;
    let mockTarget;
    let mockGame;
    let mockMeta;

    beforeEach(() => {
        RendeHandler = RendeHandler || require('../skills/handlers/ActiveSkillHandlers').RendeHandler;

        mockPlayer = {
            id: 'player1',
            hand: [{ key: 'sha' }, { key: 'shan' }],
            hp: 3,
            maxHp: 4
        };
        mockTarget = {
            id: 'player2',
            hand: [],
            hp: 4,
            maxHp: 4,
            isDead: false
        };
        mockGame = {
            deck: [],
            discardPile: [],
            ui: null
        };
        mockMeta = {
            id: 'rende',
            name: '仁德',
            type: 'active'
        };
    });

    it('should be registered correctly', () => {
        const cls = RendeHandler?.getHandlerClass?.('rende');
        expect(cls).toBe(RendeHandler);
    });

    it('should require cards to use', async () => {
        if (!RendeHandler) return;

        const playerNoCards = { ...mockPlayer, hand: [] };
        const h = new RendeHandler(mockMeta, playerNoCards, mockGame);

        const canUse = await h.canUseSkill({});
        expect(canUse).toBe(false);
    });

    it('should give cards to target', async () => {
        if (!RendeHandler) return;

        handler = new RendeHandler(mockMeta, mockPlayer, mockGame);

        const result = await handler.doExecute({
            target: mockTarget,
            cards: mockPlayer.hand
        });

        expect(result.triggered).toBe(true);
        expect(result.count).toBe(2);
        expect(result.target).toBe(mockTarget);
        expect(mockTarget.hand.length).toBe(2);
        expect(mockPlayer.hand.length).toBe(0);
    });
});

describe('PaoxiaoHandler', () => {
    let PaoxiaoHandler;
    let handler;
    let mockPlayer;
    let mockGame;
    let mockMeta;

    beforeEach(() => {
        PaoxiaoHandler = PaoxiaoHandler || require('../skills/handlers/LockedSkillHandlers').PaoxiaoHandler;

        mockPlayer = { id: 'player1' };
        mockGame = {};
        mockMeta = { id: 'paoxiao', name: '咆哮', type: 'locked' };
    });

    it('should provide sha limit bonus for sha cards', async () => {
        if (!PaoxiaoHandler) return;

        handler = new PaoxiaoHandler(mockMeta, mockPlayer, mockGame);

        const result = await handler.doExecute({ card: { key: 'sha' } });

        expect(result.triggered).toBe(true);
        expect(result.shaLimitBonus).toBe(1);
    });

    it('should not trigger for non-sha cards', async () => {
        if (!PaoxiaoHandler) return;

        handler = new PaoxiaoHandler(mockMeta, mockPlayer, mockGame);

        const result = await handler.doExecute({ card: { key: 'shan' } });

        expect(result.triggered).toBe(false);
        expect(result.reason).toBe('notSha');
    });
});

describe('FankuiHandler', () => {
    let FankuiHandler;
    let handler;
    let mockPlayer;
    let mockSource;
    let mockGame;
    let mockMeta;

    beforeEach(() => {
        FankuiHandler = FankuiHandler || require('../skills/handlers/DamageSkillHandlers').FankuiHandler;

        mockPlayer = { id: 'player1', hand: [] };
        mockSource = {
            id: 'player2',
            hand: [{ key: 'sha' }, { key: 'shan' }],
            isDead: false
        };
        mockGame = {
            ui: null
        };
        mockMeta = { id: 'fankui', name: '反馈', type: 'passive' };
    });

    it('should take a random card from source on damage', async () => {
        if (!FankuiHandler) return;

        handler = new FankuiHandler(mockMeta, mockPlayer, mockGame);

        const result = await handler.doExecute({
            damage: 1,
            source: mockSource
        });

        expect(result.triggered).toBe(true);
        expect(result.card).toBeDefined();
        expect(mockPlayer.hand.length).toBe(1);
        expect(mockSource.hand.length).toBe(1);
    });

    it('should not trigger without damage', async () => {
        if (!FankuiHandler) return;

        handler = new FankuiHandler(mockMeta, mockPlayer, mockGame);

        const result = await handler.doExecute({
            damage: 0,
            source: mockSource
        });

        expect(result.triggered).toBe(false);
    });
});

describe('SkillRegistry Handler Integration', () => {
    let registry;

    beforeEach(() => {
        registry = new SkillRegistry();
        registry.registerSkill({ id: 'testSkill', name: '测试技能', type: 'passive' });
        registry.registerHandlerClass('testSkill', class extends PassiveSkillHandler {
            async doExecute(context = {}) {
                return { triggered: true, custom: true };
            }
        });
    });

    it('should register handler class', () => {
        const HandlerClass = registry.getHandlerClass('testSkill');
        expect(HandlerClass).toBeDefined();
    });

    it('should create handler instance', () => {
        const player = { id: 'player1' };
        const game = {};

        const handler = registry.createSkillHandler('testSkill', player, game);

        expect(handler).toBeDefined();
        expect(handler.skillId).toBe('testSkill');
    });

    it('should trigger handler', async () => {
        const player = { id: 'player1' };
        const game = {};

        const handler = registry.createSkillHandler('testSkill', player, game);
        const result = await handler.trigger({});

        expect(result.triggered).toBe(true);
        expect(result.custom).toBe(true);
    });
});

describe('FangzhuHandler (放逐)', () => {
    let FangzhuHandler;
    let handler;
    let mockPlayer;
    let mockAlly;
    let mockEnemy;
    let mockGame;
    let mockMeta;
    let mockDeck;

    beforeEach(() => {
        if (typeof FangzhuHandler === 'undefined' || !FangzhuHandler) {
            try {
                FangzhuHandler = require('../skills/handlers/LordSkillHandlers').FangzhuHandler;
            } catch (e) {
                FangzhuHandler = null;
            }
        }

        // 曹丕 1/4 体力（已损失 3）
        mockPlayer = {
            id: 'caopi',
            name: '曹丕',
            hp: 1,
            maxHp: 4,
            isAI: false,
            flipped: false,
            hand: [],
            async flip() { this.flipped = !this.flipped; return this.flipped; },
            gainCards: function() { this.hand.push(...arguments); }
        };
        mockAlly = {
            id: 'ally',
            name: '友军',
            hp: 2,
            maxHp: 4,
            isDead: false,
            flipped: false,
            hand: [],
            async flip() { this.flipped = !this.flipped; return this.flipped; },
            gainCards: function() { this.hand.push(...arguments); }
        };
        mockEnemy = {
            id: 'enemy',
            name: '敌军',
            hp: 3,
            maxHp: 4,
            isDead: false,
            flipped: false,
            hand: [],
            async flip() { this.flipped = !this.flipped; return this.flipped; },
            gainCards: function() { this.hand.push(...arguments); }
        };
        mockDeck = {
            discardPile: [],
            draw: function(n) {
                const cards = [];
                for (let i = 0; i < n; i++) cards.push({ key: 'heart' });
                return cards;
            }
        };
        mockGame = {
            players: [mockPlayer, mockAlly, mockEnemy],
            deck: mockDeck,
            ui: null
        };
        mockMeta = { id: 'fangzhu', name: '放逐', type: 'passive' };
    });

    it('should not trigger when no lost hp', async () => {
        if (!FangzhuHandler) return;
        const fullHpPlayer = { ...mockPlayer, hp: mockPlayer.maxHp };
        handler = new FangzhuHandler(mockMeta, fullHpPlayer, mockGame);
        const result = await handler.doExecute({ target: mockEnemy });
        expect(result.triggered).toBe(false);
        expect(result.reason).toBe('noLostHp');
    });

    it('should flip the player-selected target and let target draw lostHp cards', async () => {
        if (!FangzhuHandler) return;
        handler = new FangzhuHandler(mockMeta, mockPlayer, mockGame);

        const result = await handler.doExecute({ target: mockEnemy });

        expect(result.triggered).toBe(true);
        expect(result.target).toBe(mockEnemy);
        expect(result.lostHp).toBe(3);
        expect(mockEnemy.flipped).toBe(true);
        expect(mockEnemy.hand.length).toBe(3);
    });

    it('should let human player choose ally as target (自主选择任意角色)', async () => {
        if (!FangzhuHandler) return;
        handler = new FangzhuHandler(mockMeta, mockPlayer, mockGame);

        const result = await handler.doExecute({ target: mockAlly });

        expect(result.triggered).toBe(true);
        expect(result.target).toBe(mockAlly);
        expect(mockAlly.flipped).toBe(true);
        expect(mockAlly.hand.length).toBe(3);
    });

    it('should not return noTarget when targets exist', async () => {
        if (!FangzhuHandler) return;
        handler = new FangzhuHandler(mockMeta, mockPlayer, mockGame);

        const result = await handler.doExecute({});

        expect(result.triggered).toBe(true);
        expect(result.target).toBeDefined();
    });
});
