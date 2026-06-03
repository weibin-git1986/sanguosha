// 技能系统单元测试

describe('Skill Base Classes', () => {
    it('should have all skill types defined', () => {
        expect(SKILL_TYPES.ACTIVE).toBe('active');
        expect(SKILL_TYPES.PASSIVE).toBe('passive');
        expect(SKILL_TYPES.LOCKED).toBe('locked');
        expect(SKILL_TYPES.LIMITED).toBe('limited');
        expect(SKILL_TYPES.AWAKEN).toBe('awaken');
        expect(SKILL_TYPES.LORD).toBe('lord');
    });

    it('should have all skill target types defined', () => {
        expect(SKILL_TARGET_TYPES.SELF).toBe('self');
        expect(SKILL_TARGET_TYPES.ALLY).toBe('ally');
        expect(SKILL_TARGET_TYPES.ENEMY).toBe('enemy');
        expect(SKILL_TARGET_TYPES.ALL).toBe('all');
        expect(SKILL_TARGET_TYPES.ANY).toBe('any');
        expect(SKILL_TARGET_TYPES.CONDITIONAL).toBe('conditional');
    });

    it('should have all skill effect categories defined', () => {
        expect(SKILL_EFFECT_CATEGORIES.BUFF_HP).toBe('buff_hp');
        expect(SKILL_EFFECT_CATEGORIES.BUFF_CARD).toBe('buff_card');
        expect(SKILL_EFFECT_CATEGORIES.BUFF_ATTACK).toBe('buff_attack');
        expect(SKILL_EFFECT_CATEGORIES.DAMAGE_DIRECT).toBe('damage_direct');
    });
});

describe('PassiveSkill', () => {
    class TestPassiveSkill extends PassiveSkill {
        async doExecute(context) {
            return { triggered: true };
        }
    }

    it('should create a passive skill instance with meta data', () => {
        const skillMeta = {
            id: 'testSkill',
            name: '测试技能',
            heroId: 'testHero',
            type: SKILL_TYPES.PASSIVE,
            trigger: 'phaseUse'
        };

        const mockPlayer = {
            id: 'player1',
            isLord: false
        };

        const skill = new TestPassiveSkill(skillMeta, mockPlayer);

        expect(skill.id).toBe('testSkill');
        expect(skill.name).toBe('测试技能');
        expect(skill.heroId).toBe('testHero');
        expect(skill.type).toBe(SKILL_TYPES.PASSIVE);
        expect(skill.trigger).toBe('phaseUse');
        expect(skill.player).toBe(mockPlayer);
        expect(skill.used).toBe(0);
        expect(skill.enabled).toBe(true);
    });

    it('should track usage correctly for passive skill', () => {
        const skillMeta = {
            id: 'testSkill',
            name: '测试技能',
            type: SKILL_TYPES.PASSIVE,
            maxUses: 2
        };

        const mockPlayer = { id: 'player1' };
        class TestPassiveSkill extends PassiveSkill {
            async doExecute(context) { return { triggered: true }; }
        }
        const skill = new TestPassiveSkill(skillMeta, mockPlayer);

        expect(skill.canUse()).toBe(true);

        skill.use();
        expect(skill.used).toBe(1);
        expect(skill.canUse()).toBe(true);

        skill.use();
        expect(skill.used).toBe(2);
        expect(skill.canUse()).toBe(false);
    });

    it('should reset usage correctly', () => {
        const skillMeta = {
            id: 'testSkill',
            name: '测试技能',
            type: SKILL_TYPES.PASSIVE,
            maxUses: 1
        };

        const mockPlayer = { id: 'player1' };
        class TestPassiveSkill extends PassiveSkill {
            async doExecute(context) { return { triggered: true }; }
        }
        const skill = new TestPassiveSkill(skillMeta, mockPlayer);

        skill.use();
        expect(skill.canUse()).toBe(false);

        skill.reset();
        expect(skill.used).toBe(0);
        expect(skill.canUse()).toBe(true);
    });

    it('should serialize skill state correctly', () => {
        const skillMeta = {
            id: 'testSkill',
            name: '测试技能',
            type: SKILL_TYPES.PASSIVE,
            trigger: 'phaseUse',
            maxUses: 5
        };

        const mockPlayer = { id: 'player1' };
        class TestPassiveSkill extends PassiveSkill {
            async doExecute(context) { return { triggered: true }; }
        }
        const skill = new TestPassiveSkill(skillMeta, mockPlayer);
        skill.use();
        skill.state.customData = 'test';

        const serialized = skill.serialize();

        expect(serialized.id).toBe('testSkill');
        expect(serialized.name).toBe('测试技能');
        expect(serialized.used).toBe(1);
        expect(serialized.state.customData).toBe('test');
    });
});

describe('LimitedSkill', () => {
    class TestLimitedSkill extends LimitedSkill {
        async doExecute(context) { return { triggered: true }; }
    }

    it('should track usage correctly', () => {
        const skillMeta = {
            id: 'testSkill',
            name: '测试技能',
            type: SKILL_TYPES.LIMITED,
            limit: 2
        };

        const mockPlayer = { id: 'player1' };
        const skill = new TestLimitedSkill(skillMeta, mockPlayer);

        expect(skill.canUse()).toBe(true);

        skill.use();
        expect(skill.used).toBe(1);
        expect(skill.canUse()).toBe(true);

        skill.use();
        expect(skill.used).toBe(2);
        expect(skill.canUse()).toBe(false);
    });

    it('should reset usage correctly', () => {
        const skillMeta = {
            id: 'testSkill',
            name: '测试技能',
            type: SKILL_TYPES.LIMITED,
            limit: 1
        };

        const mockPlayer = { id: 'player1' };
        const skill = new TestLimitedSkill(skillMeta, mockPlayer);

        skill.use();
        expect(skill.canUse()).toBe(false);

        skill.reset();
        expect(skill.used).toBe(0);
        expect(skill.usedThisPhase).toBe(0);
        expect(skill.canUse()).toBe(true);
    });
});

describe('ActiveSkill', () => {
    class TestActiveSkill extends ActiveSkill {
        async canUseSkill(context) { return true; }
        async doExecute(context) { return { triggered: true }; }
    }

    it('should create an active skill', () => {
        const skillMeta = {
            id: 'testActive',
            name: '主动技能',
            type: SKILL_TYPES.ACTIVE,
            trigger: 'phaseUse',
            targetType: SKILL_TARGET_TYPES.ENEMY,
            needTarget: true
        };

        const mockPlayer = { id: 'player1' };
        const skill = new TestActiveSkill(skillMeta, mockPlayer);

        expect(skill).toBeDefined();
        expect(skill.targetType).toBe(SKILL_TARGET_TYPES.ENEMY);
        expect(skill.needTarget).toBe(true);
    });

    it('should have higher priority than normal', () => {
        const skillMeta = {
            id: 'testActive',
            name: '主动技能',
            type: SKILL_TYPES.ACTIVE
        };

        const mockPlayer = { id: 'player1' };
        const skill = new TestActiveSkill(skillMeta, mockPlayer);

        expect(skill.getPriority()).toBeGreaterThan(HOOK_PRIORITIES.NORMAL);
    });
});

describe('LockedSkill', () => {
    class TestLockedSkill extends LockedSkill {
        async doExecute(context) { return { triggered: true }; }
    }

    it('should create a locked skill with high priority', () => {
        const skillMeta = {
            id: 'testLocked',
            name: '锁定技',
            type: SKILL_TYPES.LOCKED,
            trigger: 'shaLimit'
        };

        const mockPlayer = { id: 'player1' };
        const skill = new TestLockedSkill(skillMeta, mockPlayer);

        expect(skill).toBeDefined();
        expect(skill.getPriority()).toBe(HOOK_PRIORITIES.HIGH);
    });
});

describe('LordSkill', () => {
    class TestLordSkill extends LordSkill {
        async doExecute(context) { return { triggered: true }; }
    }

    it('should only be usable by lord players', () => {
        const skillMeta = {
            id: 'testLord',
            name: '主公技',
            type: SKILL_TYPES.LORD,
            trigger: 'lord'
        };

        const lordPlayer = { id: 'player1', isLord: true };
        const normalPlayer = { id: 'player2', isLord: false };

        const lordSkill = new TestLordSkill(skillMeta, lordPlayer);
        const normalSkill = new TestLordSkill(skillMeta, normalPlayer);

        expect(lordSkill.canUse()).toBe(true);
        expect(normalSkill.canUse()).toBe(false);
    });

    it('should have highest priority', () => {
        const skillMeta = {
            id: 'testLord',
            name: '主公技',
            type: SKILL_TYPES.LORD
        };

        const mockPlayer = { id: 'player1', isLord: true };
        const skill = new TestLordSkill(skillMeta, mockPlayer);

        expect(skill.getPriority()).toBe(HOOK_PRIORITIES.HIGH + 10);
    });
});

describe('LimitedSkill phase limit', () => {
    class TestLimitedSkill extends LimitedSkill {
        async doExecute(context) { return { triggered: true }; }
    }

    it('should respect phase limits', () => {
        const skillMeta = {
            id: 'testLimited',
            name: '限定技',
            type: SKILL_TYPES.LIMITED,
            trigger: 'phaseUse',
            phaseLimit: 1
        };

        const mockPlayer = { id: 'player1' };
        const skill = new TestLimitedSkill(skillMeta, mockPlayer);

        expect(skill.canUse()).toBe(true);

        skill.use();
        expect(skill.usedThisPhase).toBe(1);
        expect(skill.canUse()).toBe(false);

        skill.reset();
        expect(skill.canUse()).toBe(true);
        expect(skill.usedThisPhase).toBe(0);
    });
});

describe('HookSystem.test HookTypes', () => {
    it('should have all required hook types', () => {
        expect(HOOK_TYPES).toBeDefined();
        expect(typeof HOOK_TYPES).toBe('object');
    });

    it('should have TRIGGER_TO_HOOK_MAPPING', () => {
        expect(TRIGGER_TO_HOOK_MAPPING).toBeDefined();
        expect(TRIGGER_TO_HOOK_MAPPING['afterDamage']).toBe(HOOK_TYPES.DAMAGE_AFTER);
        expect(TRIGGER_TO_HOOK_MAPPING['drawPhase']).toBe(HOOK_TYPES.DRAW_ON);
        expect(TRIGGER_TO_HOOK_MAPPING['phaseUse']).toBe(HOOK_TYPES.PHASE_USE);
    });
});

describe('GameCommand', () => {
    it('should create a basic command', () => {
        const command = new GameCommand(COMMAND_TYPES.USE_CARD, 'player1', { cardId: 'card1' });

        expect(command).toBeDefined();
        expect(command.type).toBe(COMMAND_TYPES.USE_CARD);
        expect(command.playerId).toBe('player1');
        expect(command.data.cardId).toBe('card1');
        expect(command.executed).toBe(false);
        expect(command.result).toBeNull();
    });

    it('should serialize and deserialize correctly', () => {
        const command = new GameCommand(COMMAND_TYPES.USE_CARD, 'player1', { cardId: 'card1' });

        const serialized = command.serialize();
        const deserialized = GameCommand.deserialize(serialized);

        expect(deserialized.type).toBe(command.type);
        expect(deserialized.playerId).toBe(command.playerId);
        expect(deserialized.data.cardId).toBe(command.data.cardId);
    });
});

describe('UseCardCommand', () => {
    it('should create a use card command', () => {
        const command = new UseCardCommand('player1', 'sha123', ['player2']);

        expect(command).toBeDefined();
        expect(command.cardId).toBe('sha123');
        expect(command.targetIds).toEqual(['player2']);
        expect(command.type).toBe(COMMAND_TYPES.USE_CARD);
    });
});

describe('UseSkillCommand', () => {
    it('should create a use skill command', () => {
        const command = new UseSkillCommand('player1', 'rende', ['player2'], { cardCount: 2 });

        expect(command).toBeDefined();
        expect(command.skillId).toBe('rende');
        expect(command.targetIds).toEqual(['player2']);
        expect(command.options.cardCount).toBe(2);
        expect(command.type).toBe(COMMAND_TYPES.USE_SKILL);
    });
});

describe('CommandQueue', () => {
    let commandQueue;

    beforeEach(() => {
        commandQueue = new CommandQueue();
    });

    it('should add commands', () => {
        const command = new GameCommand(COMMAND_TYPES.USE_CARD, 'player1', {});
        commandQueue.addCommand(command);

        expect(commandQueue.getAllCommands()).toHaveLength(1);
    });

    it('should mark commands as executed', () => {
        const command = new GameCommand(COMMAND_TYPES.USE_CARD, 'player1', {});
        commandQueue.addCommand(command);

        expect(commandQueue.getCommand(command.id).executed).toBe(false);

        commandQueue.markExecuted(command.id, { success: true });

        expect(commandQueue.getCommand(command.id).executed).toBe(true);
        expect(commandQueue.getCommand(command.id).result.success).toBe(true);
    });

    it('should get pending commands for a player', () => {
        const cmd1 = new GameCommand(COMMAND_TYPES.USE_CARD, 'player1', {});
        const cmd2 = new GameCommand(COMMAND_TYPES.USE_SKILL, 'player2', {});

        commandQueue.addCommand(cmd1);
        commandQueue.addCommand(cmd2);

        const pendingPlayer1 = commandQueue.getPendingCommands('player1');
        expect(pendingPlayer1).toHaveLength(1);
        expect(pendingPlayer1[0].type).toBe(COMMAND_TYPES.USE_CARD);
    });

    it('should clear all commands', () => {
        const cmd1 = new GameCommand(COMMAND_TYPES.USE_CARD, 'player1', {});
        const cmd2 = new GameCommand(COMMAND_TYPES.USE_SKILL, 'player2', {});

        commandQueue.addCommand(cmd1);
        commandQueue.addCommand(cmd2);

        expect(commandQueue.getAllCommands()).toHaveLength(2);

        commandQueue.clear();

        expect(commandQueue.getAllCommands()).toHaveLength(0);
    });
});

describe('Command Types', () => {
    it('should have all command types defined', () => {
        expect(COMMAND_TYPES.USE_CARD).toBe('useCard');
        expect(COMMAND_TYPES.USE_SKILL).toBe('useSkill');
        expect(COMMAND_TYPES.RESPOND_CARD).toBe('respondCard');
        expect(COMMAND_TYPES.SELECT_TARGET).toBe('selectTarget');
        expect(COMMAND_TYPES.DISCARD_CARDS).toBe('discardCards');
        expect(COMMAND_TYPES.EXCHANGE_CARDS).toBe('exchangeCards');
        expect(COMMAND_TYPES.PASS).toBe('pass');
        expect(COMMAND_TYPES.JUDGE_RESULT).toBe('judgeResult');
    });
});
