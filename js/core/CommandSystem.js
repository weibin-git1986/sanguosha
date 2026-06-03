// 游戏命令系统 - 支持网络联机版操作同步

const COMMAND_TYPES = {
    USE_CARD: 'useCard',
    USE_SKILL: 'useSkill',
    RESPOND_CARD: 'respondCard',
    SELECT_TARGET: 'selectTarget',
    DISCARD_CARDS: 'discardCards',
    EXCHANGE_CARDS: 'exchangeCards',
    PASS: 'pass',
    JUDGE_RESULT: 'judgeResult'
};

class GameCommand {
    constructor(type, playerId, data = {}) {
        this.id = Utils.generateId();
        this.type = type;
        this.playerId = playerId;
        this.timestamp = Date.now();
        this.data = data;
        this.executed = false;
        this.result = null;
    }

    serialize() {
        return {
            id: this.id,
            type: this.type,
            playerId: this.playerId,
            timestamp: this.timestamp,
            data: this.data
        };
    }

    static deserialize(data) {
        const command = new GameCommand(data.type, data.playerId, data.data);
        command.id = data.id;
        command.timestamp = data.timestamp;
        return command;
    }
}

class UseCardCommand extends GameCommand {
    constructor(playerId, cardId, targetIds = []) {
        super(COMMAND_TYPES.USE_CARD, playerId, { cardId, targetIds });
        this.cardId = cardId;
        this.targetIds = targetIds;
    }
}

class UseSkillCommand extends GameCommand {
    constructor(playerId, skillId, targetIds = [], options = {}) {
        super(COMMAND_TYPES.USE_SKILL, playerId, { skillId, targetIds, options });
        this.skillId = skillId;
        this.targetIds = targetIds;
        this.options = options;
    }
}

class RespondCardCommand extends GameCommand {
    constructor(playerId, cardId, responseType) {
        super(COMMAND_TYPES.RESPOND_CARD, playerId, { cardId, responseType });
        this.cardId = cardId;
        this.responseType = responseType;
    }
}

class SelectTargetCommand extends GameCommand {
    constructor(playerId, targetIds) {
        super(COMMAND_TYPES.SELECT_TARGET, playerId, { targetIds });
        this.targetIds = targetIds;
    }
}

class DiscardCardsCommand extends GameCommand {
    constructor(playerId, cardIds) {
        super(COMMAND_TYPES.DISCARD_CARDS, playerId, { cardIds });
        this.cardIds = cardIds;
    }
}

class PassCommand extends GameCommand {
    constructor(playerId, reason = '') {
        super(COMMAND_TYPES.PASS, playerId, { reason });
        this.reason = reason;
    }
}

class CommandQueue {
    constructor() {
        this.commands = [];
        this.pendingCommands = new Map();
    }

    addCommand(command) {
        this.commands.push(command);
        return command.id;
    }

    getCommand(commandId) {
        return this.commands.find(c => c.id === commandId);
    }

    markExecuted(commandId, result = null) {
        const command = this.getCommand(commandId);
        if (command) {
            command.executed = true;
            command.result = result;
        }
    }

    getPendingCommands(playerId) {
        return this.commands.filter(c => !c.executed && c.playerId === playerId);
    }

    getExecutedCommands() {
        return this.commands.filter(c => c.executed);
    }

    getAllCommands() {
        return [...this.commands];
    }

    clear() {
        this.commands = [];
        this.pendingCommands.clear();
    }

    serialize() {
        return {
            commands: this.commands.map(c => c.serialize())
        };
    }

    static deserialize(data) {
        const queue = new CommandQueue();
        queue.commands = data.commands.map(c => GameCommand.deserialize(c));
        return queue;
    }
}

class CommandExecutor {
    constructor(game) {
        this.game = game;
        this.commandQueue = new CommandQueue();
    }

    async executeCommand(command) {
        switch (command.type) {
            case COMMAND_TYPES.USE_CARD:
                return await this.executeUseCard(command);
            case COMMAND_TYPES.USE_SKILL:
                return await this.executeUseSkill(command);
            case COMMAND_TYPES.RESPOND_CARD:
                return await this.executeRespondCard(command);
            case COMMAND_TYPES.SELECT_TARGET:
                return await this.executeSelectTarget(command);
            case COMMAND_TYPES.DISCARD_CARDS:
                return await this.executeDiscardCards(command);
            case COMMAND_TYPES.PASS:
                return await this.executePass(command);
            default:
                console.warn(`Unknown command type: ${command.type}`);
                return { success: false, error: 'unknownCommandType' };
        }
    }

    async executeUseCard(command) {
        const player = this.game.getPlayer(command.playerId);
        if (!player) return { success: false, error: 'playerNotFound' };

        const card = player.hand.find(c => c.id === command.cardId);
        if (!card) return { success: false, error: 'cardNotFound' };

        return { success: true };
    }

    async executeUseSkill(command) {
        const player = this.game.getPlayer(command.playerId);
        if (!player) return { success: false, error: 'playerNotFound' };

        return { success: true };
    }

    async executeRespondCard(command) {
        return { success: true };
    }

    async executeSelectTarget(command) {
        return { success: true };
    }

    async executeDiscardCards(command) {
        return { success: true };
    }

    async executePass(command) {
        return { success: true };
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        COMMAND_TYPES,
        GameCommand,
        UseCardCommand,
        UseSkillCommand,
        RespondCardCommand,
        SelectTargetCommand,
        DiscardCardsCommand,
        PassCommand,
        CommandQueue,
        CommandExecutor
    };
}
