// 命令系统单元测试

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

    it('should serialize and deserialize correctly', () => {
        const command = new UseCardCommand('player1', 'card1', ['player2']);
        commandQueue.addCommand(command);

        const serialized = commandQueue.serialize();
        const deserialized = CommandQueue.deserialize(serialized);

        expect(deserialized.getAllCommands()).toHaveLength(1);
        expect(deserialized.getAllCommands()[0].cardId).toBe('card1');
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
