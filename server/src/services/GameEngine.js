import { Player } from '../models/Player.js';
import { Deck, Card } from '../models/Deck.js';
import { HERO_DATABASE } from '../config/heroes.js';
import { EventEmitter } from 'events';
import { SkillExecutor, SkillEffectHandler } from './SkillExecutor.js';
import { OnlineSkillHandler } from './OnlineSkillHandler.js';
import { JudgeSystem } from './JudgeSystem.js';
import { TurnManager } from './TurnManager.js';
import { DamageSystem } from './DamageSystem.js';
import { ShanResponseSystem } from './ShanResponseSystem.js';
import { ShaResponseSystem } from './ShaResponseSystem.js';
import { ShaUseSystem } from './ShaUseSystem.js';
import { WuxieSystem } from './WuxieSystem.js';
import { CardFlowSystem } from './CardFlowSystem.js';
import { DrawPhaseSystem } from './DrawPhaseSystem.js';
import { Utils } from '../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { secureShuffle, secureShuffledCopy } from '../utils/SecureRandom.js';

const SUIT_NAMES = {
    heart: '♥',
    spade: '♠',
    club: '♣',
    diamond: '♦'
};

const SUIT_NAMES_CN = {
    heart: '红桃',
    spade: '黑桃',
    club: '梅花',
    diamond: '方块'
};

export const GAME_PHASES = {
    IDLE: 'idle',
    GAME_START: 'game_start',
    HERO_SELECT: 'hero_select',
    JUDGE: 'judge',
    DRAW: 'draw',
    PLAY: 'play',
    DISCARD: 'discard',
    END: 'end',
    GAME_OVER: 'game_over'
};

export const ACTION_TYPES = {
    USE: 'use',
    PLAY: 'play'
};

export const GAME_MODES = {
    FREE: 'free',
    IDENTITY: 'identity',
    MODE_2V2: '2v2'
};

export class GameEngine extends EventEmitter {
    constructor() {
        super();
        this.gameState = 'idle';
        this.players = [];
        this.deck = null;
        this.currentPlayerIndex = 0;
        this.turnCount = 1;
        this.phase = GAME_PHASES.IDLE;
        this.playerSequence = [];
        this.judgeCards = new Map();
        this.lockedPlayers = new Set();
        this.gameMode = GAME_MODES.FREE;
        this.roomId = null;
        this.pendingActions = [];
        this.responseCallbacks = new Map();
        this.timeoutTimers = new Map();
        this.luoyiPlayers = new Set();
        this.skipPlayPhasePlayers = new Set();
        this.skipDrawPhasePlayers = new Set();
        this.jiuUsedPlayers = new Map();
        this.ignoreArmorInDamage = new Set();
        this.shanCount = new Map();
        this.shaCount = new Map();
        this.isProcessingResponse = false;
        this.pendingResponses = [];
        this.gameLog = [];
        this.discardCallbacks = new Map();
        this.discardTimers = new Map();
        this.timingHandlers = {};
        this.cannotRespondPlayers = new Map();
        this.cannotPlayPlayers = new Map();
        this.skillUsedThisTurn = new Map();
        this.skillUsedInGame = new Map();
    }

    aiThinkTime(base = 800, variance = 400, min = 400) {
        const time = base + (Math.random() - 0.5) * variance * 2;
        return Math.max(time, min);
    }

    async aiWait(base = 800, variance = 400, min = 400) {
        await this.sleep(this.aiThinkTime(base, variance, min));
    }

    initGame(room, heroSelectMode = 'random') {
        this.roomId = room.id;
        this.gameMode = room.options.gameMode || GAME_MODES.FREE;
        this.heroSelectMode = heroSelectMode;
        this.heroSelectCount = room.options.heroSelectCount || 6;
        this.isDualHeroMode = room.options.isDualHeroMode || false;
        this.dualHeroSubMode = room.options.dualHeroSubMode || null;
        this.heroesPerPlayer = this.isDualHeroMode ? 2 : 1;
        console.log(`[GameEngine.initGame] isDualHeroMode=${this.isDualHeroMode}, dualHeroSubMode=${this.dualHeroSubMode}, heroesPerPlayer=${this.heroesPerPlayer}, room.options=`, JSON.stringify(room.options));
        this.players = [];
        this.deck = new Deck();
        this.turnCount = 1;
        this.currentPlayerIndex = 0;
        this.roundStartIndex = 0;
        this.phase = GAME_PHASES.IDLE;
        this.playerSequence = [];
        this.judgeCards.clear();
        this.lockedPlayers.clear();
        this.pendingActions = [];
        this.responseCallbacks.clear();
        this.luoyiPlayers.clear();
        this.skipPlayPhasePlayers.clear();
        this.skipDrawPhasePlayers.clear();
        this.jiuUsedPlayers.clear();
        this.shanCount.clear();
        this.shaCount.clear();
        this.gameLog = [];
        this.discardCallbacks.clear();
        this.discardTimers.clear();
        this.cannotRespondPlayers.clear();
        this.cannotPlayPlayers.clear();
        this.skillUsedThisTurn.clear();
        this.skillUsedInGame.clear();

        this.skillExecutor = new SkillExecutor(this);
        this.skillEffectHandler = new SkillEffectHandler(this);
        this.onlineSkillHandler = new OnlineSkillHandler(this);
        this.judgeSystem = new JudgeSystem(this);
        this.turnManager = new TurnManager(this);
        this.damageSystem = new DamageSystem(this);
        this.shanSystem = new ShanResponseSystem(this);
        this.shaSystem = new ShaResponseSystem(this);
        this.shaUseSystem = new ShaUseSystem(this);
        this.wuxieSystem = new WuxieSystem(this);
        this.cardFlowSystem = new CardFlowSystem(this);
        this.drawPhaseSystem = new DrawPhaseSystem(this);

        this.timingHandlers = {};
        this.registerTimingHandlers();

        this.heroSelectResults = new Map();
        this.heroSelectCandidates = new Map();
        this.heroSelectStep = new Map();

        for (const playerData of room.getPlayers()) {
            const player = new Player(playerData.id, playerData);
            this.players.push(player);
            this.playerSequence.push(player.id);
            this.shanCount.set(player.id, 0);
            this.shaCount.set(player.id, 1);
        }

        if (this.gameMode === GAME_MODES.IDENTITY) {
            this.assignIdentities();
        }

        if (this.gameMode === GAME_MODES.MODE_2V2) {
            if (!(this.isDualHeroMode && this.dualHeroSubMode === 'an')) {
                this.assignTeams();
            }
        }

        this.gameState = 'playing';
        this.phase = GAME_PHASES.HERO_SELECT;

        console.log(`[GameEngine.initGame] Set phase to: ${this.phase}, roomId: ${this.roomId}, mode: ${this.gameMode}`);

        this.prepareHeroSelection();

        return this.getGameState();
    }

    prepareHeroSelection() {
        const allHeroKeys = Object.keys(HERO_DATABASE);
        const candidatesPerPlayer = this.heroSelectCount || 6;
        // 选将使用加密学安全的 Fisher-Yates，防止熟悉 V8 PRNG 的玩家预测
        const shuffled = secureShuffledCopy(allHeroKeys);

        const humanPlayers = this.players.filter(p => !p.isAI);
        const aiPlayers = this.players.filter(p => p.isAI);

        let poolIndex = 0;

        const totalHumanNeeded = humanPlayers.length * candidatesPerPlayer;
        if (shuffled.length >= totalHumanNeeded) {
            for (const player of humanPlayers) {
                const candidates = [];
                while (candidates.length < candidatesPerPlayer && poolIndex < shuffled.length) {
                    candidates.push(shuffled[poolIndex++]);
                }
                this.heroSelectCandidates.set(player.id, candidates);
            }
        } else {
            const perHuman = Math.max(1, Math.floor(shuffled.length / humanPlayers.length));
            let extraRemainder = shuffled.length - perHuman * humanPlayers.length;
            for (const player of humanPlayers) {
                const count = perHuman + (extraRemainder > 0 ? 1 : 0);
                if (extraRemainder > 0) extraRemainder--;
                const candidates = [];
                while (candidates.length < count && poolIndex < shuffled.length) {
                    candidates.push(shuffled[poolIndex++]);
                }
                this.heroSelectCandidates.set(player.id, candidates);
            }
        }

        const remainingCount = shuffled.length - poolIndex;
        if (aiPlayers.length > 0 && remainingCount > 0) {
            const perAI = Math.min(candidatesPerPlayer, Math.max(1, Math.floor(remainingCount / aiPlayers.length)));
            let extraRemainder = remainingCount - perAI * aiPlayers.length;
            for (const player of aiPlayers) {
                const count = perAI + (extraRemainder > 0 ? 1 : 0);
                if (extraRemainder > 0) extraRemainder--;
                const candidates = [];
                while (candidates.length < count && poolIndex < shuffled.length) {
                    candidates.push(shuffled[poolIndex++]);
                }
                this.heroSelectCandidates.set(player.id, candidates);
            }
        } else {
            for (const player of aiPlayers) {
                this.heroSelectCandidates.set(player.id, []);
            }
        }

        const playerInfos = this.players.map(p => {
            const info = {
                id: p.id,
                name: p.name,
                isAI: p.isAI,
                candidates: this.heroSelectCandidates.get(p.id) || [],
                identity: p.role,
                team: p.team
            };
            return info;
        });

        this.emit('hero_select_start', {
            players: playerInfos,
            mode: this.heroSelectMode,
            gameMode: this.gameMode,
            heroSelectCount: candidatesPerPlayer,
            isDualHeroMode: this.isDualHeroMode,
            dualHeroSubMode: this.dualHeroSubMode,
            heroesPerPlayer: this.heroesPerPlayer
        });

        for (const player of this.players) {
            if (player.isAI) {
                setTimeout(() => {
                    this.aiSelectHero(player.id);
                }, this.aiThinkTime(3000, 2000, 2000));
            }
        }
    }

    handleHeroSelect(playerId, heroKey) {
        console.log(`[handleHeroSelect] playerId=${playerId}, heroKey=${heroKey}, isDualHeroMode=${this.isDualHeroMode}, heroesPerPlayer=${this.heroesPerPlayer}`);
        const player = this.players.find(p => p.id === playerId);
        if (!player) {
            return { success: false, error: '玩家不存在' };
        }

        const candidates = this.heroSelectCandidates.get(playerId);
        if (!player.isAI && (!candidates || !candidates.includes(heroKey))) {
            console.log(`[handleHeroSelect] Invalid hero selection: heroKey=${heroKey}, candidates=`, candidates);
            return { success: false, error: '无效的武将选择' };
        }

        if (this.isDualHeroMode) {
            return this.handleDualHeroSelect(playerId, heroKey, player, candidates);
        }

        if (this.heroSelectResults.has(playerId)) {
            return { success: false, error: '已经选择过武将' };
        }

        const selectedHeroes = [];
        for (const [, heroes] of this.heroSelectResults) {
            if (Array.isArray(heroes)) {
                selectedHeroes.push(...heroes);
            } else {
                selectedHeroes.push(heroes);
            }
        }
        if (selectedHeroes.includes(heroKey)) {
            return { success: false, error: '该武将已被其他玩家选择' };
        }

        this.heroSelectResults.set(playerId, heroKey);
        this.log(`${this.getPlayerLogName(player)} 选择了武将 ${heroKey}`, 'system');

        this.emit('hero_selected', {
            playerId,
            heroKey,
            playerName: player.nickname
        });

        this.initializePlayerHero(player, { heroKey });

        if (this.heroSelectResults.size === this.players.length) {
            this.completeHeroSelection();
        }

        return { success: true };
    }

    handleDualHeroSelect(playerId, heroKey, player, candidates) {
        const currentStep = this.heroSelectStep.get(playerId) || 0;
        let currentHeroes = this.heroSelectResults.get(playerId) || [];
        console.log(`[handleDualHeroSelect] playerId=${playerId}, heroKey=${heroKey}, currentStep=${currentStep}, heroesPerPlayer=${this.heroesPerPlayer}, currentHeroes=`, currentHeroes);

        if (!Array.isArray(currentHeroes)) {
            currentHeroes = [];
        }

        if (currentStep >= this.heroesPerPlayer) {
            return { success: false, error: '已经选择完武将' };
        }

        const allSelectedHeroes = [];
        for (const [, heroes] of this.heroSelectResults) {
            if (Array.isArray(heroes)) {
                allSelectedHeroes.push(...heroes);
            } else {
                allSelectedHeroes.push(heroes);
            }
        }
        if (allSelectedHeroes.includes(heroKey)) {
            return { success: false, error: '该武将已被其他玩家选择' };
        }

        currentHeroes.push(heroKey);
        this.heroSelectResults.set(playerId, currentHeroes);
        this.heroSelectStep.set(playerId, currentStep + 1);

        this.log(`${this.getPlayerLogName(player)} 选择了第${currentStep + 1}名武将 ${heroKey}`, 'system');

        this.emit('hero_selected', {
            playerId,
            heroKey,
            playerName: player.nickname,
            step: currentStep + 1,
            totalSteps: this.heroesPerPlayer,
            isDualHeroMode: true
        });

        if (currentStep + 1 >= this.heroesPerPlayer) {
            this.initializePlayerHero(player, { heroKeys: currentHeroes, isDualHeroMode: true, dualHeroSubMode: this.dualHeroSubMode });
        }

        const allDone = this.players.every(p => {
            const step = this.heroSelectStep.get(p.id) || 0;
            return step >= this.heroesPerPlayer;
        });

        if (allDone) {
            this.completeHeroSelection();
        }

        return { success: true, step: currentStep + 1, totalSteps: this.heroesPerPlayer, isComplete: currentStep + 1 >= this.heroesPerPlayer };
    }

    aiSelectHero(playerId) {
        const player = this.players.find(p => p.id === playerId);
        if (!player) return;

        if (this.isDualHeroMode) {
            const currentStep = this.heroSelectStep.get(playerId) || 0;
            if (currentStep >= this.heroesPerPlayer) return;
        } else {
            if (this.heroSelectResults.has(playerId)) return;
        }

        const candidates = this.heroSelectCandidates.get(playerId) || [];
        const allSelectedHeroes = [];
        for (const [, heroes] of this.heroSelectResults) {
            if (Array.isArray(heroes)) {
                allSelectedHeroes.push(...heroes);
            } else {
                allSelectedHeroes.push(heroes);
            }
        }
        let availableCandidates = candidates.filter(h => !allSelectedHeroes.includes(h));

        if (availableCandidates.length === 0) {
            const allHeroKeys = Object.keys(HERO_DATABASE);
            availableCandidates = allHeroKeys.filter(h => !allSelectedHeroes.includes(h));
        }

        if (availableCandidates.length === 0) {
            console.warn(`[aiSelectHero] AI ${playerId} has no available heroes, falling back to random`);
            const allHeroKeys = Object.keys(HERO_DATABASE);
            const randomHero = allHeroKeys[Math.floor(Math.random() * allHeroKeys.length)];
            this.handleHeroSelect(playerId, randomHero);
            return;
        }

        const randomHero = availableCandidates[Math.floor(Math.random() * availableCandidates.length)];
        this.handleHeroSelect(playerId, randomHero);

        if (this.isDualHeroMode) {
            const currentStep = this.heroSelectStep.get(playerId) || 0;
            if (currentStep < this.heroesPerPlayer) {
                setTimeout(() => {
                    this.aiSelectHero(playerId);
                }, this.aiThinkTime(1000, 500, 500));
            }
        }
    }

    completeHeroSelection() {
        console.log(`[completeHeroSelection] Starting completion. heroSelectResults.size: ${this.heroSelectResults.size}, players.length: ${this.players.length}`);
        for (const p of this.players) {
            console.log(`[completeHeroSelection] Player: id=${p.id}, name=${p.name}, isDualHeroMode=${p.isDualHeroMode}, dualHeroSubMode=${p.dualHeroSubMode}, heroKey=${p.heroKey}, heroKeys=`, p.heroKeys, `hp=${p.hp}, maxHp=${p.maxHp}`);
        }
        this.log('所有玩家已完成选将', 'system');

        this.dealInitialCards();

        if (this.gameMode === GAME_MODES.IDENTITY) {
            const lordIndex = this.players.findIndex(p => p.role === 'lord');
            if (lordIndex !== -1) {
                this.currentPlayerIndex = lordIndex;
            }
        } else {
            this.currentPlayerIndex = Math.floor(Math.random() * this.players.length);
        }

        this.roundStartIndex = this.currentPlayerIndex;

        this.phase = GAME_PHASES.JUDGE;

        console.log(`[completeHeroSelection] Emitting hero_select_complete event`);
        this.emit('hero_select_complete', {
            gameState: this.getGameState(),
            players: this.players.map(p => ({
                id: p.id,
                name: p.nickname,
                heroName: p.name !== p.nickname ? p.name : undefined,
                role: p.role,
                team: p.team,
                hp: p.hp,
                maxHp: p.maxHp,
                heroKey: p.heroKey,
                heroKeys: p.heroKeys,
                isAI: p.isAI,
                isDead: p.isDead,
                isDualHeroMode: p.isDualHeroMode,
                dualHeroSubMode: p.dualHeroSubMode,
                heroes: p.heroes ? p.heroes.map(h => ({
                    key: h.key,
                    status: h.status,
                    slot: h.slot
                })) : [],
                heroStatuses: p.heroStatuses || []
            }))
        });

        this.startTurn().catch(err => console.error('[GameEngine] startTurn error:', err));
    }

    initializePlayerHero(player, playerData) {
        const room = this.getRoom?.() || {};
        const dualHeroSubMode = room.options?.dualHeroSubMode || playerData.dualHeroSubMode || null;
        
        if (playerData.heroKey && typeof HERO_DATABASE !== 'undefined') {
            const heroData = HERO_DATABASE[playerData.heroKey];
            if (heroData) {
                player.setHero({
                    id: heroData.id,
                    hp: heroData.hp,
                    skills: heroData.skills || heroData.skillIds || []
                });
                player.name = heroData.name;
                if (player.role === 'lord') {
                    player.maxHp += 1;
                    player.hp = player.maxHp;
                }
            }
        } else if (playerData.heroKeys && playerData.heroKeys.length === 2) {
            if (typeof HERO_DATABASE !== 'undefined') {
                const primaryHeroData = HERO_DATABASE[playerData.heroKeys[0]];
                const secondaryHeroData = HERO_DATABASE[playerData.heroKeys[1]];
                if (primaryHeroData && secondaryHeroData) {
                    const primaryHero = { ...primaryHeroData, id: primaryHeroData.id || playerData.heroKeys[0], skills: primaryHeroData.skills || primaryHeroData.skillIds || [] };
                    const secondaryHero = { ...secondaryHeroData, id: secondaryHeroData.id || playerData.heroKeys[1], skills: secondaryHeroData.skills || secondaryHeroData.skillIds || [] };
                    player.setDualHeroes(primaryHero, secondaryHero, dualHeroSubMode);
                    if (dualHeroSubMode === 'an') {
                        player.name = player.nickname || `玩家${player.id.substring(0, 6)}`;
                    } else {
                        player.name = primaryHero.name;
                    }
                    if (player.role === 'lord') {
                        player.maxHp += 1;
                        player.hp = player.maxHp;
                    }
                }
            }
        }
        
        player.isDualHeroMode = playerData.isDualHeroMode || false;
        player.dualHeroSubMode = dualHeroSubMode;
    }

    assignIdentities() {
        const playerCount = this.players.length;

        const identityConfig = {
            2: { lord: 1, loyalist: 0, rebel: 1, traitor: 0 },
            3: { lord: 1, loyalist: 0, rebel: 1, traitor: 1 },
            4: { lord: 1, loyalist: 0, rebel: 2, traitor: 1 },
            5: { lord: 1, loyalist: 1, rebel: 2, traitor: 1 },
            6: { lord: 1, loyalist: 1, rebel: 3, traitor: 1 },
            7: { lord: 1, loyalist: 2, rebel: 3, traitor: 1 },
            8: { lord: 1, loyalist: 2, rebel: 4, traitor: 1 }
        };

        const config = identityConfig[playerCount] || identityConfig[5];
        const identities = [];

        for (let i = 0; i < config.lord; i++) identities.push('lord');
        for (let i = 0; i < config.loyalist; i++) identities.push('loyalist');
        for (let i = 0; i < config.rebel; i++) identities.push('rebel');
        for (let i = 0; i < config.traitor; i++) identities.push('traitor');

        for (let i = identities.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [identities[i], identities[j]] = [identities[j], identities[i]];
        }

        for (let i = 0; i < this.players.length; i++) {
            if (i < identities.length) {
                this.players[i].role = identities[i];
            }
        }

        return this.players.map(p => ({ id: p.id, role: p.role }));
    }

    dealInitialCards() {
        const cardCount = 4;
        for (const player of this.players) {
            player.drawCards(cardCount, this.deck);
        }
    }

    getGameState(viewerId = null) {
        const players = this.players.map(p => {
            const state = p.serializeState();
            if (viewerId && p.id !== viewerId) {
                state.handCardCount = state.handCards ? state.handCards.length : 0;
                state.handCards = undefined;
                delete state.handCards;

                if (p.isDualHeroMode && p.dualHeroSubMode === 'an') {
                    const hasRevealedPrimary = p.heroes.some(h => h.slot === 'primary' && h.status === 'revealed');
                    const hasRevealedSecondary = p.heroes.some(h => h.slot === 'secondary' && h.status === 'revealed');

                    if (!hasRevealedPrimary && !hasRevealedSecondary) {
                        state.heroKey = null;
                        state.heroKeys = [];
                        state.heroName = '???/???';
                        state.heroes = p.heroes.map(h => ({
                            key: null,
                            status: h.status,
                            slot: h.slot
                        }));
                        state.heroStatuses = p.heroStatuses.map(s => ({
                            key: null,
                            status: s.status
                        }));
                        state.skills = p.skills.map(s => ({
                            ...s,
                            heroKey: null,
                            hidden: true
                        }));
                    } else if (hasRevealedPrimary && !hasRevealedSecondary) {
                        state.heroKeys = [state.heroKeys[0]];
                        const revealedPrimary = p.heroes.find(h => h.slot === 'primary' && h.status === 'revealed');
                        state.heroName = revealedPrimary ? `${revealedPrimary.data?.name || '???'}/???` : '???/???';
                        state.heroes = p.heroes.map(h => ({
                            key: h.status === 'revealed' ? h.key : null,
                            status: h.status,
                            slot: h.slot
                        }));
                        state.heroStatuses = p.heroStatuses.map(s => ({
                            key: s.status === 'revealed' ? s.key : null,
                            status: s.status
                        }));
                        state.skills = p.skills.map(s => ({
                            ...s,
                            heroKey: s.slot === 'secondary' ? null : s.heroKey,
                            hidden: s.slot === 'secondary'
                        }));
                    }
                }
            }
            return state;
        });

        const state = {
            gameState: this.gameState,
            gameMode: this.gameMode,
            turnCount: this.turnCount,
            roundStartIndex: this.roundStartIndex,
            currentPlayerIndex: this.currentPlayerIndex,
            currentPlayerId: this.playerSequence[this.currentPlayerIndex],
            phase: this.phase,
            players,
            deckCount: this.deck.getRemainingCount(),
            discardCount: this.deck.getDiscardCount(),
            discardPile: this.deck.discardPile.map(c => ({
                key: c.key,
                name: c.name,
                suit: c.suit,
                rank: c.rank,
                type: c.type
            })),
            gameLog: this.gameLog
        };

        if (this.phase === GAME_PHASES.HERO_SELECT) {
            const candidatesArray = [];
            for (const [pid, candidates] of this.heroSelectCandidates.entries()) {
                candidatesArray.push({
                    playerId: pid,
                    candidates: candidates || []
                });
            }
            state.heroSelectCandidates = candidatesArray;
        }

        return state;
    }

    getPlayer(playerId) {
        return this.players.find(p => p.id === playerId);
    }

    getCurrentPlayer() {
        return this.players[this.currentPlayerIndex];
    }

    getAlivePlayers() {
        return this.players.filter(p => !p.isDead);
    }

    /**
     * 获取从指定玩家开始的逆时针（按座位顺序）存活玩家列表，不含起始玩家自身
     * @param {Player} fromPlayer - 起始玩家
     * @param {boolean} includeDead - 是否包含已死亡玩家，默认 false
     * @returns {Player[]} 按座位顺序排列的玩家列表
     */
    getCounterClockwiseTargets(fromPlayer, includeDead = false) {
        const startIndex = this.players.indexOf(fromPlayer);
        if (startIndex === -1) return [];

        const result = [];
        for (let i = 1; i < this.players.length; i++) {
            const idx = (startIndex + i) % this.players.length;
            const player = this.players[idx];
            if (includeDead || !player.isDead) {
                result.push(player);
            }
        }
        return result;
    }

    async executeZhangbaSkill(player, targets, additionalData = {}) {
        return await this.skillExecutor.executeZhangba(player, targets, additionalData);
    }

    getAdjacentPlayers(player) {
        const index = this.players.indexOf(player);
        const prevIndex = (index - 1 + this.players.length) % this.players.length;
        const nextIndex = (index + 1) % this.players.length;
        return {
            prev: this.players[prevIndex],
            next: this.players[nextIndex]
        };
    }

    calculateDistance(from, to) {
        if (from.id === to.id) return 0;

        const alivePlayers = this.players.filter(p => !p.isDead);
        const aliveFromIdx = alivePlayers.indexOf(from);
        const aliveToIdx = alivePlayers.indexOf(to);

        if (aliveFromIdx === -1 || aliveToIdx === -1) return 999;

        const count = alivePlayers.length;
        const clockwiseDist = (aliveToIdx - aliveFromIdx + count) % count;
        const counterDist = (aliveFromIdx - aliveToIdx + count) % count;
        let distance = Math.min(clockwiseDist, counterDist);

        if (from.equipments.horseMinus) distance -= 1;
        if (to.equipments.horsePlus) distance += 1;

        const distContext = { from, to, distance };
        this.triggerTimingSync('modifyDistance', distContext);
        distance = distContext.distance;

        return Math.max(1, distance);
    }

    isInAttackRange(attacker, target) {
        const distance = this.calculateDistance(attacker, target);
        let attackRange = attacker.getAttackRange();
        const rangeContext = { player: attacker, attackRange };
        this.triggerTimingSync('modifyAttackRange', rangeContext);
        attackRange = rangeContext.attackRange;
        return distance <= attackRange;
    }

    async startTurn() {
        // Guard: game has ended, stop processing turns
        if (this.gameState === 'ended') return;

        const currentPlayer = this.getCurrentPlayer();
        if (currentPlayer.isDead) {
            this.nextPlayer();
            return await this.startTurn();
        }

        if (currentPlayer.flipped) {
            currentPlayer.flipped = false;
            this.log(`${this.getPlayerLogName(currentPlayer)} 武将牌翻面，跳过本回合`, 'system');
            this.emit('player_flip', { playerId: currentPlayer.id, flipped: false, skipped: true });
            await this.triggerTiming('afterFlipOrChain', { affectedPlayerId: currentPlayer.id });
            this.nextPlayer();
            if (this.gameState === 'ended') return;
            return await this.startTurn();
        }

        for (const p of this.players) {
            this.shaCount.set(p.id, 0);
            this.shanCount.set(p.id, 0);
            this.ignoreArmorInDamage.delete(p.id);
            p.tianyiActive = false;
            p.tianyiWon = false;
            p.shaDisabled = false;
        }
        this.resetTurnLimits(currentPlayer);

        this.phase = GAME_PHASES.JUDGE;
        this.log(`${this.getPlayerLogName(currentPlayer)} 的回合开始`, 'system');

        this.emit('turn_start', {
            playerId: currentPlayer.id,
            playerName: this.getPlayerLogName(currentPlayer),
            phase: this.phase,
            turnCount: this.turnCount,
            gameState: this.getGameState()
        });

        this.emit('phase_change', {
            playerId: currentPlayer.id,
            playerName: this.getPlayerLogName(currentPlayer),
            phase: 'judge',
            turnCount: this.turnCount
        });

        // 触发回合开始时点
        await this.triggerTiming('turnStartBefore', { player: currentPlayer });
        await this.triggerTiming('turnStartOn', { player: currentPlayer });
        await this.triggerTiming('turnStartAfter', { player: currentPlayer });

        if (this.judgeCards.has(currentPlayer.id) && this.judgeCards.get(currentPlayer.id).length > 0) {
            await this.executeJudgePhase(currentPlayer);
        } else {
            await this.executeDrawPhase(currentPlayer);
        }
    }

    resetTurnLimits(player) {
        return this.turnManager.resetTurnLimits(player);
    }

    getSkillLimit(skillId) {
        const SKILL_LIMITS = {
            'jijiang': { limit: 1, scope: 'turn' },
            'zhiheng': { limit: 1, scope: 'turn' },
            'fanjian': { limit: 1, scope: 'turn' },
            'lijian': { limit: 1, scope: 'turn' },
            'qingnang': { limit: 1, scope: 'turn' },
            'jiushi': { limit: 1, scope: 'turn' },
            'tianyi': { limit: 1, scope: 'turn' },
            'jieyin': { limit: 1, scope: 'turn' },
            'mieji': { limit: 1, scope: 'turn' },
            'niepan': { limit: 1, scope: 'game' },
            'luanwu': { limit: 1, scope: 'game' },
            'fencheng': { limit: 1, scope: 'game' }
        };
        return SKILL_LIMITS[skillId] || null;
    }

    getSkillUsedCount(playerId, skillId, scope) {
        if (scope === 'game') {
            const gameKey = `${playerId}:${skillId}`;
            return this.skillUsedInGame.get(gameKey) || 0;
        }
        const turnMap = this.skillUsedThisTurn.get(playerId);
        if (!turnMap) return 0;
        return turnMap.get(skillId) || 0;
    }

    recordSkillUsed(playerId, skillId, scope) {
        if (scope === 'game') {
            const gameKey = `${playerId}:${skillId}`;
            this.skillUsedInGame.set(gameKey, (this.skillUsedInGame.get(gameKey) || 0) + 1);
        } else {
            if (!this.skillUsedThisTurn.has(playerId)) {
                this.skillUsedThisTurn.set(playerId, new Map());
            }
            const turnMap = this.skillUsedThisTurn.get(playerId);
            turnMap.set(skillId, (turnMap.get(skillId) || 0) + 1);
        }
        
        // 同时更新 Player 对象上的技能 used 属性，以便 serializeState 能返回正确的值
        const player = this.getPlayer(playerId);
        if (player) {
            const skill = player.skills.find(s => {
                const id = s.id || s.name;
                return id === skillId || s.name === skillId;
            });
            if (skill && typeof skill === 'object') {
                skill.used = this.getSkillUsedCount(playerId, skillId, scope);
            }
        }
    }

    checkSkillLimit(skillId, playerId) {
        const limitInfo = this.getSkillLimit(skillId);
        if (!limitInfo) return { allowed: true };
        const usedCount = this.getSkillUsedCount(playerId, skillId, limitInfo.scope);
        if (usedCount >= limitInfo.limit) {
            const scopeText = limitInfo.scope === 'game' ? '本局' : '本回合';
            return { allowed: false, reason: `${scopeText}已发动过此技能！` };
        }
        return { allowed: true };
    }

    async triggerTiming(timing, context = {}) {
        this.emit('timing', { timing, ...context });

        const handlers = this.timingHandlers[timing];
        if (!handlers || handlers.length === 0) return;
        
        // 根据上下文进行座次排序（仅针对有 playerId 的 handlers）
        const sortedHandlers = [...handlers];
        if (context && context.source) {
            const currentPlayerIndex = this.currentPlayerIndex;
            
            sortedHandlers.sort((a, b) => {
                // 优先执行有 playerId 的 handlers
                if (a.playerId && !b.playerId) return -1;
                if (!a.playerId && b.playerId) return 1;
                
                // 如果都有 playerId，按逆时针顺序排序
                if (a.playerId && b.playerId) {
                    const playerA = this.players.find(p => p.id === a.playerId);
                    const playerB = this.players.find(p => p.id === b.playerId);
                    
                    if (!playerA || !playerB) return 0;
                    
                    const indexA = this.players.indexOf(playerA);
                    const indexB = this.players.indexOf(playerB);
                    
                    // 计算到当前回合角色的逆时针距离
                    const distA = (currentPlayerIndex - indexA + this.players.length) % this.players.length;
                    const distB = (currentPlayerIndex - indexB + this.players.length) % this.players.length;
                    
                    return distA - distB;
                }
                
                return 0;
            });
        }
        
        for (const handlerInfo of sortedHandlers) {
            const handler = typeof handlerInfo === 'function' ? handlerInfo : handlerInfo.handler;
            await handler.call(this, context);
            if (context && context.cancelled) break;
        }
    }

    getShaLimit(player) {
        const context = { player, shaLimit: 1 };
        this.triggerTimingSync('modifyShaLimit', context);
        return context.shaLimit;
    }

    async executeJudgePhase(player) {
        if (this.gameState === 'ended') return;

        const judgeList = this.judgeCards.get(player.id) || [];
        if (judgeList.length === 0) {
            await this.executeDrawPhase(player);
            return;
        }

        const judgeCard = judgeList[0];
        this.phase = GAME_PHASES.JUDGE;

        await this.triggerTiming('judgeBefore', { player, judgeCard });

        const isCancelled = await this.askForWuxie(null, judgeCard.name, player);

        if (isCancelled) {
            this.handleWuxieEffect(player, judgeCard);
        } else {
            const result = await this.performJudge(player, judgeCard);
            await this.applyJudgeResult(player, judgeCard, result);
        }

        judgeList.shift();
        this.judgeCards.set(player.id, judgeList);
        player.judgeCards = player.judgeCards.filter(c => (c.id || c.key) !== (judgeCard.id || judgeCard.key));

        await this.triggerTiming('judgeAfter', { player, judgeCard });

        if (player.isDead) {
            this.checkAndHandlePlayerDeath(player);
            if (this.gameState === 'ended') return;
            this.nextPlayer();
            await this.startTurn();
            return;
        }

        const remainingJudge = this.judgeCards.get(player.id) || [];
        if (remainingJudge.length > 0) {
            await this.executeJudgePhase(player);
        } else {
            await this.executeDrawPhase(player);
        }
    }

    async performJudge(player, judgeCard) {
        return this.judgeSystem.performJudge(player, judgeCard);
    }

    /**
     * 无懈可击判定（全局模式）
     * 委托给 WuxieSystem 统一处理（详见 WuxieSystem.execute）
     * @returns {boolean} true=无懈可击生效（卡牌被抵消）；false=无懈可击未生效（卡牌继续生效）
     */
    async askForWuxie(sourcePlayer, cardName, targetPlayer = null) {
        return this.wuxieSystem.execute(sourcePlayer, cardName, targetPlayer);
    }

    /**
     * 无懈可击判定（目标模式）
     * 委托给 WuxieSystem 统一处理（详见 WuxieSystem.execute）
     * 当前实现与 askForWuxie 等价（targetPlayer 仅影响消息文案，不影响逻辑）
     * 保留为独立方法是为了调用方语义清晰 + 未来可能扩展差异
     */
    async askForWuxieForTarget(sourcePlayer, cardName, targetPlayer) {
        return this.wuxieSystem.execute(sourcePlayer, cardName, targetPlayer);
    }

    async handleWuxieEffect(player, judgeCard) {
        if (judgeCard.key === 'shandian') {
            this.moveShandianToNext(player, judgeCard);
        } else {
            await this.discardCards([judgeCard], player);
        }
        this.log(`【${judgeCard.name}】被无懈可击抵消`, 'system');
    }

    async moveShandianToNext(player, shandianCard = null) {
        return this.judgeSystem.moveShandianToNext(player, shandianCard);
    }

    hasShandian(player) {
        return this.judgeSystem.hasShandian(player);
    }

    async applyJudgeResult(player, judgeCard, result) {
        return this.judgeSystem.applyJudgeResult(player, judgeCard, result);
    }

    checkJudgeEffectiveness(judgeCard, result) {
        return this.judgeSystem.checkJudgeEffectiveness(judgeCard, result);
    }

    getRankNumber(rank) {
        return this.judgeSystem.getRankNumber(rank);
    }

    nextPlayer() {
        const wasRoundEnd = this.currentPlayerIndex === this.roundStartIndex;
        // S-6 修复：全死局保护——所有玩家都死亡时直接结束游戏，避免 do/while 死循环
        const aliveCount = this.players.filter(p => !p.isDead).length;
        if (aliveCount === 0) {
            this.log('所有玩家已阵亡，游戏结束', 'system');
            this.gameState = 'ended';
            this.phase = GAME_PHASES.IDLE;
            return;
        }

        // S-6 修复：do/while 改为带迭代上限的 for 循环（极端死局下也安全）
        const n = this.players.length;
        let guard = 0;
        do {
            this.currentPlayerIndex = (this.currentPlayerIndex + 1) % n;
            guard++;
        } while (this.players[this.currentPlayerIndex].isDead && guard < n);

        if (wasRoundEnd) {
            this.turnCount++;
            this.emit('round_end', {
                roundCount: this.turnCount,
                nextPlayerId: this.players[this.currentPlayerIndex]?.id,
                nextPlayerName: this.players[this.currentPlayerIndex]?.name,
                gameState: this.getGameState()
            });
            this.emit('round_start', {
                roundCount: this.turnCount,
                playerId: this.players[this.currentPlayerIndex]?.id,
                playerName: this.players[this.currentPlayerIndex]?.name,
                gameState: this.getGameState()
            });
        }
    }

    async executeDrawPhase(player) {
        // 摸牌阶段调度委托给 DrawPhaseSystem
        // DrawPhaseSystem 内部：drawPhaseBegin → beforeDrawPhase → CardFlowSystem.executeDraw → afterDrawPhase → drawPhaseEnd
        return this.drawPhaseSystem.executeDrawPhase(player);
    }

    async executePlayPhase(player) {
        if (this.gameState === 'ended') return;

        if (player.isDead) {
            this.nextPlayer();
            if (this.gameState === 'ended') return;
            await this.startTurn();
            return;
        }

        if (this.skipPlayPhasePlayers.has(player.id)) {
            this.skipPlayPhasePlayers.delete(player.id);
            this.log(`${this.getPlayerLogName(player)} 跳过出牌阶段`, 'system', { playerId: player.id, skipped: 'play' });
            if (this.gameState === 'ended') return;
            await this.executeDiscardPhase(player);
            return;
        }

        this.phase = GAME_PHASES.PLAY;

        await this.triggerTiming('playBefore', { player });

        this.emit('phase_change', {
            playerId: player.id,
            phase: 'play',
            gameState: this.getGameState()
        });

        this.emit('response_required', {
            playerId: player.id,
            requestType: 'play_phase',
            canUseSkills: this.getUsableSkills(player),
            canUseCards: this.getUsableCards(player),
            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
        });
    }

    getUsableSkills(player) {
        if (this.skillExecutor) {
            return this.skillExecutor.getActiveSkills(player).filter(s => this.skillEffectHandler.canUseSkill(s.id, player) !== false);
        }
        const skills = [];
        const activeSkills = ['rende', 'zhiheng', 'tuxi', 'luoyi', 'ganglie', 'wusheng', 'jizhi', 'jiuchi', 'qingnang', 'kurou', 'guose', 'lianhuan', 'fanjian', 'lijian', 'jijiang', 'jiushi', 'shuangxiong', 'luanji'];
        for (const skill of player.skills) {
            const skillName = typeof skill === 'string' ? skill : (skill.id || skill.name);
            if (activeSkills.includes(skillName)) {
                skills.push({ id: skillName, name: skillName });
            }
        }
        return skills;
    }

    getShaTargetModifiers(player, card) {
        if (!card || !player) return [];
        const isShaCard = ['sha', 'huosha', 'leisha', 'bing_sha'].includes(typeof card === 'string' ? card : card.key);
        if (!isShaCard) return [];

        const modifiers = [];

        if (player.tianyiActive && player.tianyiWon) {
            modifiers.push({
                id: 'tianyi',
                effectName: '天义',
                extraTargets: 1,
                ignoreDistance: true,
                ignoreArmor: true
            });
        }

        if (player.equips && player.equips.weapon && player.equips.weapon.key === 'fangtian' && player.handCards.length === 1) {
            modifiers.push({
                id: 'fangtian',
                effectName: '方天画戟',
                extraTargets: 2,
                ignoreDistance: false,
                ignoreArmor: false
            });
        }

        return modifiers;
    }

    getMultiTargetConfig(player, card) {
        if (!card || !player) return null;
        const cardKey = typeof card === 'string' ? card : card.key;

        const shaModifiers = this.getShaTargetModifiers(player, card);
        if (shaModifiers.length > 0) {
            let maxTargets = 1;
            let ignoreDistance = false;
            let ignoreArmor = false;
            const effectNames = [];

            for (const mod of shaModifiers) {
                maxTargets += mod.extraTargets;
                if (mod.ignoreDistance) ignoreDistance = true;
                if (mod.ignoreArmor) ignoreArmor = true;
                effectNames.push(mod.effectName);
            }

            const primaryMod = shaModifiers[0];
            return {
                mode: primaryMod.id,
                minTargets: 1,
                maxTargets: maxTargets,
                effectName: effectNames.join('、'),
                cardCategory: 'sha',
                ignoreDistance: ignoreDistance,
                ignoreArmor: ignoreArmor,
                canRecast: false,
                modifiers: shaModifiers
            };
        }

        if (cardKey === 'tiesuo') {
            return { mode: 'tiesuo', minTargets: 1, maxTargets: 2, effectName: '铁索连环', cardCategory: 'trick', ignoreDistance: false, ignoreArmor: false, canRecast: true, modifiers: [] };
        }

        return null;
    }

    getValidTargets(playerId, cardKey, card) {
        const player = this.getPlayer(playerId);
        if (!player) return [];

        const cardRangeContext = { player, cardKey, card, noDistanceLimit: false, distanceModifier: 0 };
        this.triggerTimingSync('modifyCardRange', cardRangeContext);
        const noDistanceLimit = cardRangeContext.noDistanceLimit;

        // 使用统一流程获取杀的目标配置
        let ignoreDistance = false;
        if (['sha', 'huosha', 'leisha', 'bing_sha'].includes(cardKey)) {
            const multiTargetConfig = this.getMultiTargetConfig(player, card);
            if (multiTargetConfig) {
                ignoreDistance = multiTargetConfig.ignoreDistance;
            }
        }

        const validTargets = [];
        for (const target of this.players) {
            if (target.isDead || target.id === playerId) continue;

            const distance = this.calculateDistance(player, target);
            let isValid = true;

            if (['sha', 'huosha', 'leisha', 'bing_sha'].includes(cardKey)) {
                if (!this.isInAttackRange(player, target) && !ignoreDistance) isValid = false;
            } else if (cardKey === 'shunshou') {
                if (!noDistanceLimit && distance !== 1) isValid = false;
            } else if (cardKey === 'bingliang') {
                if (!noDistanceLimit && distance !== 1) isValid = false;
            }

            if (isValid) {
                validTargets.push({ id: target.id, name: target.name, distance });
            }
        }

        return validTargets;
    }

    getUsableCards(player) {
        return player.handCards
            .filter(c => c.needTarget !== false || c.usageType === 'self')
            .map(c => c.toJSON ? c.toJSON() : c);
    }

    async executeDiscardPhase(player) {
        if (this.gameState === 'ended') return;

        if (player.isDead) {
            this.nextPlayer();
            if (this.gameState === 'ended') return;
            await this.startTurn();
            return;
        }

        this.phase = GAME_PHASES.DISCARD;

        this.emit('phase_change', { playerId: player.id, phase: GAME_PHASES.DISCARD, gameState: this.getGameState() });

        const handLimit = this.getHandLimit(player);
        const excess = player.handCards.length - handLimit;

        if (excess > 0) {
            if (player.isAI) {
                await this.aiWait(1200, 600, 600);
                const toDiscard = this.aiSelectDiscard(player, excess);
                // 弃牌流程委托给 CardFlowSystem（含 discardBefore/After + 弃牌堆 + afterCardDiscarded + afterHandCardLost）
                await this.cardFlowSystem.executeDiscard(player, toDiscard, { reason: 'phase' });
            } else {
                this.emit('discard_required', {
                    playerId: player.id,
                    handCardCount: player.handCards.length,
                    handLimit,
                    discardCount: excess
                });

                await this.waitForDiscard(player.id, excess);

                const afterExcess = player.handCards.length - handLimit;
                if (afterExcess > 0) {
                    const autoDiscard = this.aiSelectDiscard(player, afterExcess);
                    this.log(`${this.getPlayerLogName(player)} 超时自动弃置了 ${autoDiscard.length} 张牌`, 'system');
                    // 弃牌流程委托给 CardFlowSystem
                    await this.cardFlowSystem.executeDiscard(player, autoDiscard, { reason: 'phase_timeout' });
                }
            }
        }

        if (this.gameState === 'ended') return;
        await this.executeEndPhase(player);
    }

    async useCard(playerId, cardId, targetIds = [], additionalData = {}) {
        if (this.gameState === 'ended') return { success: false, error: '游戏已结束' };

        const player = this.getPlayer(playerId);
        if (!player) return { success: false, error: '玩家不存在' };

        if (player.isDead) {
            return { success: false, error: '玩家已死亡' };
        }

        const currentPlayer = this.getCurrentPlayer();
        if (playerId !== currentPlayer.id && this.phase === GAME_PHASES.PLAY) {
            return { success: false, error: '不是你的回合' };
        }

        if (currentPlayer.isDead) {
            return { success: false, error: '当前回合玩家已死亡' };
        }

        const card = player.handCards.find(c => c.id === cardId);
        if (!card) return { success: false, error: '手牌不存在' };

        let useAs = additionalData.useAs || null;
        let convertedBy = additionalData.convertedBy || null;
        const actionType = additionalData.actionType || ACTION_TYPES.USE;
        let cardKey = card.key;
        let effectiveCardName = card.name;

        if (card.usageType === 'response' && !useAs) {
            return { success: false, error: '此牌只能在被使用锦囊牌时响应使用' };
        }

        const targets = (targetIds || []).map(tid => this.getPlayer(tid)).filter(p => p);

        if (card.needTarget && targets.length === 0 && card.usageType === 'target' && additionalData.usageType !== 'recast') {
            return { success: false, error: '需要选择目标' };
        }

        // 朱雀羽扇效果：将普通杀当火杀使用
        if (!useAs && card.key === 'sha' && player.equipments && player.equipments.weapon && player.equipments.weapon.key === 'zhuque') {
            if (!player.isAI) {
                this.emit('response_required', {
                    playerId: player.id,
                    responseType: 'zhuque_convert',
                    reason: '装备【朱雀羽扇】，是否将【杀】当作【火杀】使用？',
                    timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.MEDIUM
                });
                const resp = await this.waitForResponse(player.id, 'zhuque_convert', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.MEDIUM);
                if (resp.response === 'convert') {
                    useAs = 'huosha';
                    additionalData.useAs = 'huosha';
                    additionalData.convertedBy = 'zhuque';
                    convertedBy = 'zhuque';
                }
            } else {
                useAs = 'huosha';
                additionalData.useAs = 'huosha';
                additionalData.convertedBy = 'zhuque';
                convertedBy = 'zhuque';
            }
        }

        if (useAs && useAs !== cardKey) {
            cardKey = useAs;
            const skillNames = {
                'qixi': '奇袭',
                'wusheng': '武圣',
                'longdan': '龙胆',
                'lianhuan': '连环',
                'zhuque': '朱雀羽扇'
            };
            const targetCardNames = {
                'guohe': '过河拆桥',
                'sha': '杀',
                'tiesuo': '铁索连环',
                'huosha': '火杀'
            };
            const skillName = skillNames[convertedBy] || convertedBy || '技能';
            effectiveCardName = targetCardNames[useAs] || useAs;
            card.isConvertedCard = true;
            card.convertedBy = convertedBy;
            card.convertedCards = [{ id: card.id, key: card.key, name: card.name, suit: card.suit, rank: card.rank }];
            this.log(`${this.getPlayerLogName(player)} 发动【${skillName}】，将${Utils.formatCard(card)}当【${effectiveCardName}】使用`, 'skill', {
                playerId,
                skillId: convertedBy,
                originalCardKey: card.key,
                useAs: useAs
            });
            this.emit('skill_activated', {
                playerId,
                skillId: convertedBy,
                skillName,
                cardId: card.id,
                originalCardKey: card.key,
                useAs: useAs
            });
        }

        const beforeUseCardCtx = { player, card, targets, useAs, convertedBy, cardKey };
        await this.triggerTiming('beforeUseCard', beforeUseCardCtx);
        if (beforeUseCardCtx.cancelled) {
            return { success: false, error: beforeUseCardCtx.cancelReason || '无法使用此牌' };
        }

        if (additionalData.usageType === 'recast') {
            return await this.recastCardAsync(player, card);
        }

        if (card.type === 'equip' && !useAs) {
            player.removeCard(cardId);
            const result = this.executeEquip(player, card);
            this.emit('card_played', {
                playerId,
                cardId,
                card: card.toJSON ? card.toJSON() : card,
                targets: targetIds,
                actionType: actionType,
                gameState: this.getGameState()
            });
            this.emit('card_use', {
                playerId,
                cardId,
                card: card.toJSON ? card.toJSON() : card,
                targets: targetIds,
                result,
                gameState: this.getGameState()
            });
            
            const finalResult = { success: true, result };
            await this.triggerTiming('afterUseCard', { player, card, targets, useAs, result: finalResult });
            return finalResult;
        }

        const isDelay = card.usageType === 'delay' || ['lebusishu', 'bingliang', 'shandian'].includes(cardKey);
        await this.useCardFromHand(player, card, { reason: 'use', toDiscardPile: !isDelay });
        player.lastUsedCard = card;
        player.cardsUsedThisTurn = (player.cardsUsedThisTurn || 0) + 1;

        const targetNames = targets.map(t => this.getPlayerLogName(t)).join('、');
        this.log(`${this.getPlayerLogName(player)} 使用了【${effectiveCardName}】${targetNames ? '，目标：' + targetNames : ''}`, 'card', {
            playerId,
            cardKey: cardKey,
            cardName: effectiveCardName,
            targetIds: targetIds || [],
            cardId: card.id,
            convertedBy: convertedBy
        });

        this.emit('card_played', {
            playerId,
            cardId,
            card: card.toJSON ? card.toJSON() : card,
            targets: targetIds,
            useAs: useAs,
            convertedBy: convertedBy,
            effectiveCardName: effectiveCardName,
            actionType: actionType,
            gameState: this.getGameState()
        });

        // Check for wuxie before executing trick effect
        const isTrickCard = card.type === 'trick' || ['guohe', 'shunshou', 'juedou', 'wuzhong', 'huogong', 'jiedao', 'nanman', 'wanjian', 'lebusishu', 'bingliang', 'shandian', 'tiesuo', 'taoyuan', 'wuxie'].includes(cardKey);
        const isAOE = card.usageType === 'aoe' || ['nanman', 'wanjian'].includes(cardKey);
        const isMultiTarget = cardKey === 'tiesuo';
        const needWuxie = isTrickCard && cardKey !== 'wuxie' && !isAOE && !isDelay && !isMultiTarget;
        const targetPlayer = targets.length > 0 ? targets[0] : null;
        let isCancelled = false;

        if (isTrickCard) {
            await this.triggerTiming('onUseTrick', { player, card, cardKey });
        }

        if (needWuxie) {
            isCancelled = await this.askForWuxie(player, effectiveCardName, targetPlayer);
        }

        if (isCancelled) {
            this.emit('card_use', {
                playerId,
                cardId,
                card: card.toJSON ? card.toJSON() : card,
                targets: targetIds,
                result: { cancelled: true },
                gameState: this.getGameState(),
                useAs: useAs,
                convertedBy: convertedBy,
                effectiveCardName: effectiveCardName
            });
            return { success: true, result: { cancelled: true } };
        }

        // 使用统一流程设置杀的 additionalData 配置
        if (['sha', 'huosha', 'leisha', 'bing_sha'].includes(cardKey)) {
            const multiTargetConfig = this.getMultiTargetConfig(player, card);
            if (multiTargetConfig) {
                additionalData.multiTarget = targets.length > 1;
                additionalData.ignoreDistance = multiTargetConfig.ignoreDistance;
                additionalData.ignoreArmor = multiTargetConfig.ignoreArmor;
                additionalData.modifiers = multiTargetConfig.modifiers;
            }
        }

        const result = await this.executeCardEffect(cardKey, player, targets, additionalData, card);

        if (result && result.error) {
            const discardIndex = this.deck.discardPile.findIndex(c => c.id === cardId);
            if (discardIndex !== -1) {
                this.deck.discardPile.splice(discardIndex, 1);
            }
            player.handCards.push(card);
            this.emit('card_use', {
                playerId,
                cardId,
                card: card.toJSON ? card.toJSON() : card,
                targets: targetIds,
                result,
                gameState: this.getGameState(),
                useAs: useAs,
                convertedBy: convertedBy,
                effectiveCardName: effectiveCardName
            });
            return { success: false, error: result.error, result };
        }

        if (isTrickCard && !(result && result.cancelled)) {
            await this.triggerTiming('afterTrickUsed', { player, card, cardKey });
        }

        const finalResult = { success: true, result };
        await this.triggerTiming('afterUseCard', { player, card, targets, useAs, result: finalResult });

        this.emit('card_use', {
            playerId,
            cardId,
            card: card.toJSON ? card.toJSON() : card,
            targets: targetIds,
            result,
            gameState: this.getGameState(),
            useAs: useAs,
            convertedBy: convertedBy,
            effectiveCardName: effectiveCardName
        });

        return finalResult;
    }

    _getSkillName(skillId) {
        const nameMap = {
            // 转换技能
            'wusheng': '武圣', 'longdan': '龙胆', 'qixi': '奇袭',
            'guose': '国色', 'lianhuan': '连环', 'luanji': '乱击',
            'zhuque': '朱雀羽扇',
            // 主动技能
            'guanxing': '观星', 'luoyi': '裸衣', 'rende': '仁德',
            'zhiheng': '制衡', 'fanjian': '反间', 'lijian': '离间',
            'tuxi': '突袭', 'kurou': '苦肉', 'qingnang': '青囊',
            'jizhi': '集智', 'luoying': '落英', 'luoyi': '裸衣',
            'tianyi': '天义', 'jieyin': '结姻', 'xiaoji': '枭姬',
            'qianxi': '潜袭', 'jingce': '精策', 'dingpin': '定品',
            // 触发/锁定技
            'lianying': '连营', 'biyue': '闭月', 'juece': '绝策',
            'guicai': '鬼才', 'tiandu': '天妒', 'guidao': '鬼道',
            'huangtian': '黄天', 'kongcheng': '空城', 'mengjin': '猛进',
            'jianxiong': '奸雄', 'hujia': '护驾', 'fankui': '反馈',
            'ganglie': '刚烈', 'qiaobian': '巧变', 'jiuyuan': '救援',
            'keji': '克己', 'duoshi': '度势', 'yiji': '遗计',
            'qingguo': '倾国', 'shensu': '神速', 'zhiyu': '智愚',
            'paoxiao': '咆哮', 'wushuang': '无双', 'yingzi': '英姿',
            'liuli': '流离', 'qicai': '奇才', 'mashu': '马术',
            'jijiu': '急救', 'jiushi': '酒诗', 'beige': '悲歌',
            'duanchang': '断肠', 'hangshang': '行殇', 'songwei': '颂威',
            'faen': '法恩', 'niepan': '涅槃', 'wansha': '完杀',
            'weimu': '帷幕', 'shuangxiong': '双雄', 'jijiang': '激将',
            'neizhi': '内志', 'guhuo': '蛊惑'
        };
        return nameMap[skillId] || skillId;
    }

    /**
     * 护驾（曹操主公技）：当曹操需要打出【闪】时，其他魏势力角色可以打出一张【闪】（视为曹操打出）
     * @returns {Promise<{helper: Player, shanCard: Card} | null>}
     */
    /**
     * 兼容旧调用：handleHujiaShanResponse 已迁移为 handleTimingAskingForShan 时点监听器
     * 现在通过 executeShanResponse → triggerTiming('askingForShan') 自动触发护驾
     * 此方法保留为 no-op 以防外部旧引用
     */
    async handleHujiaShanResponse(target, attacker) {
        return null;
    }

    async executeCardEffect(cardKey, player, targets, additionalData = {}, card = null) {
        // Ensure additionalData is always an object
        if (!additionalData || typeof additionalData !== 'object') {
            additionalData = {};
        }

        switch (cardKey) {
            case 'sha':
            case 'huosha':
            case 'leisha':
            case 'bing_sha':
                additionalData.element = card?.element || additionalData.element || 'normal';
                additionalData.cardColor = card?.color || additionalData.cardColor || null;
                const isMultiTargetSha = additionalData.multiTarget || additionalData.tianyiWon || additionalData.fangtianEffect;
                if (isMultiTargetSha && targets.length > 1) {
                    const isOwnPlayPhase = (this.phase === GAME_PHASES.PLAY && this.getCurrentPlayer().id === player.id);
                    if (isOwnPlayPhase) {
                        const shaLimit = this.getShaLimit(player);
                        const currentShaCount = this.shaCount.get(player.id) || 0;
                        if (currentShaCount >= shaLimit) {
                            return { success: false, error: '杀的使用次数已用尽' };
                        }
                        this.shaCount.set(player.id, currentShaCount + 1);
                    }
                    const results = [];
                    for (const target of targets) {
                        if (!target.isDead) {
                            const r = await this.executeSha(player, target, { ...additionalData, skipShaCount: true, skipJiuConsume: true }, card);
                            results.push(r);
                        }
                    }
                    this.jiuUsedPlayers.delete(player.id);
                    return { success: true, results };
                }
                return await this.executeSha(player, targets[0], additionalData, card);
            case 'tao':
                return this.executeTao(player, targets[0] || player);
            case 'jiu':
                return this.executeJiu(player);
            case 'wuzhong':
                return await this.executeWuzhong(player);
            case 'guohe':
                return await this.executeGuohe(player, targets[0], card);
            case 'shunshou':
                return await this.executeShunshou(player, targets[0], card);
            case 'juedou':
                return await this.executeJuedou(player, targets[0], card);
            case 'nanman':
                return await this.executeAOE(player, targets, 'nanman', card);
            case 'wanjian':
                return await this.executeAOE(player, targets, 'wanjian', card);
            case 'taoyuan':
                return await this.executeTaoyuan(player);
            case 'wuxie':
                return { success: true };
            case 'lebusishu':
                return await this.executeLebusishu(player, targets[0], card);
            case 'bingliang':
                return await this.executeBingliang(player, targets[0], card);
            case 'shandian':
                return this.executeShandian(player, card);
            case 'huogong':
                return await this.executeHuogong(player, targets[0], card);
            case 'tiesuo':
                return await this.executeTiesuo(player, targets, card);
            case 'jiedao':
                return await this.executeJiedao(player, targets[0], targets.length > 1 ? targets[1] : null, card);
            case 'wugu':
                return await this.executeWugu();
            default:
                return { success: true };
        }
    }

    async executeEquip(player, card) {
        const slot = card.subtype;
        if (!['weapon', 'armor', 'horseMinus', 'horsePlus'].includes(slot)) {
            return { success: false, error: '未知装备类型' };
        }

        const beforeContext = { player, card, slot, cancelled: false };
        await this.triggerTiming('beforeEquip', beforeContext);
        if (beforeContext.cancelled) {
            return { success: false, error: '装备被取消' };
        }

        const oldEquip = player.equipments[slot];
        if (oldEquip) {
            await this.discardCards([oldEquip], player);
            await this.triggerTiming('afterEquipLost', { playerId: player.id, slot, lostCard: oldEquip });
            this.log(`${this.getPlayerLogName(player)} 替换装备${Utils.formatCard(oldEquip)}为${Utils.formatCard(card)}`, 'card', { playerId: player.id, slot, oldCard: oldEquip.key, newCard: card.key });
        } else {
            this.log(`${this.getPlayerLogName(player)} 装备了${Utils.formatCard(card)}`, 'card', { playerId: player.id, slot, cardKey: card.key, cardName: card.name });
        }

        player.equipments[slot] = card;

        await this.triggerTiming('afterEquip', { player, card, slot, oldEquip });

        this.emit('equip_change', {
            playerId: player.id,
            slot,
            card: card.toJSON ? card.toJSON() : card,
            oldEquip: oldEquip ? (oldEquip.toJSON ? oldEquip.toJSON() : oldEquip) : null
        });

        return { success: true, slot, oldEquip };
    }

    /**
     * 杀使用统一入口（委托给 ShaUseSystem，详见 ShaUseSystem.execute）
     * 时点：beforeTargeted / onTargeted / afterTargeted / beforeShaResolve / [闪响应] / afterShaDodged / beforeShaHit / afterShaHit
     */
    async executeSha(attacker, target, additionalData = {}, card = null) {
        return await this.shaUseSystem.execute(attacker, target, additionalData, card);
    }

    executeTao(player, target) {
        let healAmount = 1;

        const healContext = { player, target, healAmount };
        this.triggerTimingSync('modifyHealAmount', healContext);
        healAmount = healContext.healAmount;

        if (!target.isDead) {
            const hpBefore = target.hp;
            target.hp = Math.min(target.hp + healAmount, target.maxHp);
            this.log(`${this.getPlayerLogName(target)} 使用【桃】，回复${healAmount}点体力${Utils.formatStateChange(target, { hpBefore })}`, 'heal', { playerId: target.id, amount: healAmount, currentHp: target.hp });
            return { success: true, healed: healAmount };
        }
        return { success: false, error: '无法使用桃' };
    }

    executeJiu(player) {
        this.jiuUsedPlayers.set(player.id, true);
        this.log(`${this.getPlayerLogName(player)} 使用了【酒】，下一张杀伤害+1`, 'card', { playerId: player.id, cardKey: 'jiu' });
        return { success: true };
    }

    async executeWuzhong(player) {
        const cards = player.drawCards(2, this.deck);
        this.log(`${this.getPlayerLogName(player)} 使用【无中生有】，摸2张牌`, 'card', { playerId: player.id, cardKey: 'wuzhong', drawCount: cards.length });
        this.emit('card_draw', {
            playerId: player.id,
            cards: cards.map(c => c.toJSON ? c.toJSON() : c),
            cardCount: cards.length
        });
        return { success: true, cards: cards.map(c => c.toJSON ? c.toJSON() : c) };
    }

    async executeGuohe(player, target, card) {
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: player, target, cardKey: 'guohe', card, cancelled: false };
        await this.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        const available = this.getTargetCards(target);
        if (available.length === 0) return { success: true };

        const guoheResp = await this.requestResponse(player, {
            responseType: 'guohe_select',
            reason: `请选择要弃置 ${target.name} 的哪张牌`,
            extraEmitData: {
                targetId: target.id,
                availableCards: available.map(c => ({
                    cardId: c.cardId,
                    card: c.card.toJSON ? c.card.toJSON() : c.card,
                    zone: c.zone,
                    slot: c.slot
                }))
            },
            aiDecide: async () => {
                await this.aiWait(800, 400, 400);
                return { card: available[Math.floor(Math.random() * available.length)] };
            }
        });

        if (guoheResp.cardId) {
            const cardInfo = available.find(c => c.cardId === guoheResp.cardId);
            if (cardInfo) {
                await this.removeCardFromTarget(target, cardInfo);
                this.log(`${this.getPlayerLogName(player)} 对 ${this.getPlayerLogName(target)} 使用【过河拆桥】弃置了${cardInfo.zone === 'hand' ? '手牌' : cardInfo.zone === 'equip' ? '装备' : '判定牌'}${Utils.formatCard(cardInfo.card)}`, 'card');
                this.emit('card_removed', { targetId: target.id, cardId: cardInfo.cardId, card: cardInfo.card.toJSON ? cardInfo.card.toJSON() : cardInfo.card, zone: cardInfo.zone, gameState: this.getGameState() });
                return { success: true, discarded: cardInfo.card.toJSON ? cardInfo.card.toJSON() : cardInfo.card };
            }
        }
        return { success: true };
    }

    async executeShunshou(player, target, card) {
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: player, target, cardKey: 'shunshou', card, cancelled: false };
        await this.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        const available = this.getTargetCards(target);
        if (available.length === 0) return { success: true };

        const shunshouResp = await this.requestResponse(player, {
            responseType: 'shunshou_select',
            reason: `请选择要获得 ${target.name} 的哪张牌`,
            extraEmitData: {
                targetId: target.id,
                availableCards: available.map(c => ({
                    cardId: c.cardId,
                    card: c.card.toJSON ? c.card.toJSON() : c.card,
                    zone: c.zone,
                    slot: c.slot
                }))
            },
            aiDecide: async () => {
                await this.aiWait(800, 400, 400);
                return { card: available[Math.floor(Math.random() * available.length)] };
            }
        });

        if (shunshouResp.cardId) {
            const cardInfo = available.find(c => c.cardId === shunshouResp.cardId);
            if (cardInfo) {
                await this.takeCardFromPlayer(target, cardInfo.card, player, { reason: 'shunshou' });
                this.log(`${this.getPlayerLogName(player)} 对 ${this.getPlayerLogName(target)} 使用【顺手牵羊】获得了${cardInfo.zone === 'hand' ? '手牌' : cardInfo.zone === 'equip' ? '装备' : '判定牌'}${Utils.formatCard(cardInfo.card)}`, 'card');
                this.emit('card_stolen', { sourceId: player.id, targetId: target.id, cardId: cardInfo.cardId, zone: cardInfo.zone, gameState: this.getGameState() });
                return { success: true, gained: cardInfo.card.toJSON ? cardInfo.card.toJSON() : cardInfo.card };
            }
        }
        return { success: true };
    }

    getTargetCards(target) {
        const cards = [];
        for (const c of target.handCards) {
            cards.push({ card: c, cardId: c.id, zone: 'hand' });
        }
        for (const [slot, equip] of Object.entries(target.equipments)) {
            if (equip) cards.push({ card: equip, cardId: equip.id, zone: 'equip', slot });
        }
        const judgeList = this.judgeCards.get(target.id) || [];
        for (const jc of judgeList) {
            cards.push({ card: jc, cardId: jc.id || jc.key, zone: 'judge' });
        }
        return cards;
    }

    async removeCardFromTarget(target, cardInfo) {
        if (!cardInfo.card) {
            if (cardInfo.zone === 'hand') {
                target.handCards = target.handCards.filter(c => c.id !== cardInfo.cardId);
            } else if (cardInfo.zone === 'equip') {
                target.equipments[cardInfo.slot] = null;
            } else if (cardInfo.zone === 'judge') {
                const judgeList = this.judgeCards.get(target.id) || [];
                this.judgeCards.set(target.id, judgeList.filter(c => (c.id || c.key) !== cardInfo.cardId));
                target.judgeCards = target.judgeCards.filter(c => (c.id || c.key) !== cardInfo.cardId);
            }
            return;
        }

        if (cardInfo.zone === 'hand') {
            const previousCount = target.handCards.length;
            target.handCards = target.handCards.filter(c => c.id !== cardInfo.cardId);
            await this.discardCards([cardInfo.card], target);
            if (target.handCards.length === 0 && previousCount > 0) {
                await this.triggerTiming('afterHandCardLost', { playerId: target.id, lostCount: 1 });
            }
        } else if (cardInfo.zone === 'equip') {
            const slot = cardInfo.slot || Object.keys(target.equipments).find(key => target.equipments[key] && target.equipments[key].id === cardInfo.card.id);
            if (slot) {
                target.equipments[slot] = null;
                await this.discardCards([cardInfo.card], target);
                this.emit('equip_change', { playerId: target.id, slot, card: null, timestamp: Date.now() });
                await this.triggerTiming('afterEquipLost', { playerId: target.id, slot, lostCard: cardInfo.card });
            }
        } else if (cardInfo.zone === 'judge') {
            const judgeList = this.judgeCards.get(target.id) || [];
            this.judgeCards.set(target.id, judgeList.filter(c => (c.id || c.key) !== cardInfo.cardId));
            target.judgeCards = target.judgeCards.filter(c => (c.id || c.key) !== cardInfo.cardId);
            await this.discardCards([cardInfo.card], target);
        }
    }

    async executeJuedou(initiator, target, card) {
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: initiator, target, cardKey: 'juedou', card, cancelled: false };
        await this.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        this.log(`${this.getPlayerLogName(initiator)} 对 ${this.getPlayerLogName(target)} 使用【决斗】`, 'card', { playerId: initiator.id, targetId: target.id, cardKey: 'juedou' });

        let attacker = target;
        let defender = initiator;

        while (true) {
            if (this.gameState === 'ended') return { success: true, gameEnded: true };

            const juedouShaCtx = { initiator, responder: attacker, defender, shaNeeded: 1 };
            this.triggerTimingSync('modifyJuedouShaNeeded', juedouShaCtx);
            const needShaCount = juedouShaCtx.shaNeeded;
            const wushuangActive = needShaCount > 1;
            const extraReason = wushuangActive ? '（无双效果：需打出两张杀）' : '';

            // 统一杀响应流程：canRespondSha → askingForSha（激将）→ producingSha → 手牌出杀 → afterShaPlayed
            const shaResult = await this.executeShaResponse(attacker, defender, card, {
                shaNeeded: needShaCount,
                extraReason
            });

            if (!shaResult.dodged) {
                this.log(`${this.getPlayerLogName(attacker)} 未打出足够的【杀】（需要${needShaCount}张，打出${shaResult.playedCount || 0}张），决斗失败`, 'damage', { playerId: attacker.id, responseTo: 'juedou', failed: true });
                await this.dealDamageAsync(attacker, defender, 1, 'normal', false, card);
                return { success: true, loser: attacker.id };
            }

            [attacker, defender] = [defender, attacker];
        }
    }

    async executeAOE(source, targets, type, card) {
        const responseType = type === 'nanman' ? 'sha' : 'shan';
        const responseName = type === 'nanman' ? '杀' : '闪';
        const cardName = type === 'nanman' ? '南蛮入侵' : '万箭齐发';

        const results = [];
        const aoeTargets = this.getCounterClockwiseTargets(source, false);
        for (const target of aoeTargets) {
            if (this.gameState === 'ended') break;

            const beforeTargetCtx = { source, target, cardKey: type, card, cancelled: false };
            await this.triggerTiming('beforeTargeted', beforeTargetCtx);
            if (beforeTargetCtx.cancelled) {
                results.push({ targetId: target.id, responded: false, dodged: true, reason: beforeTargetCtx.cancelReason || '目标不可被指定' });
                continue;
            }

            const hasTengjia = target.equipments.armor && target.equipments.armor.key === 'tengjia';
            if (hasTengjia) {
                this.emit('equip_effect', { playerId: target.id, equip: '藤甲', message: `藤甲：【${cardName}】对${target.name}无效` });
                this.log(`${this.getPlayerLogName(target)} 的【藤甲】使【${cardName}】无效`, 'system');
                results.push({ targetId: target.id, responded: false, dodged: true, reason: 'tengjia' });
                continue;
            }

            // 检查是否无法响应
            if (this.isCannotRespond(target.id, 'aoe') || this.isCannotRespond(target.id, 'all')) {
                this.log(`${this.getPlayerLogName(target)} 无法响应【${cardName}】，受到伤害`, 'damage', { playerId: target.id, responseTo: type, failed: true });
                await this.dealDamageAsync(target, source, 1, 'normal', false, card);
                results.push({ targetId: target.id, responded: false, damaged: true, reason: 'cannotRespond' });
                continue;
            }

            const isWuxieCancelled = await this.askForWuxieForTarget(source, cardName, target);
            if (isWuxieCancelled) {
                this.log(`【${cardName}】对 ${this.getPlayerLogName(target)} 的效果被无懈可击抵消`, 'system');
                results.push({ targetId: target.id, responded: false, dodged: true, reason: 'wuxie' });
                await this.sleep(800);
                continue;
            }

            // 万箭齐发时调用统一闪响应流程；八卦阵由 producingShan 时点监听器处理（杀/AOE 都生效）
            if (type === 'wanjian') {
                const shanResult = await this.executeShanResponse(target, source, card, {
                    isAoe: 'wanjian',
                    shanNeeded: 1
                });
                if (shanResult.dodged) {
                    this.log(`${this.getPlayerLogName(target)} 成功响应【万箭齐发】`, 'card', { playerId: target.id, cardKey: 'shan', responseTo: 'wanjian' });
                    results.push({ targetId: target.id, responded: true });
                } else {
                    this.log(`${this.getPlayerLogName(target)} 未打出【闪】，受到【万箭齐发】伤害`, 'damage', { playerId: target.id, responseTo: 'wanjian', failed: true });
                    await this.dealDamageAsync(target, source, 1, 'normal', false, card);
                    results.push({ targetId: target.id, responded: false, damaged: true });
                }
                if (!target.isAI) await this.sleep(800);
                else await this.aiWait(1000, 500, 600);
                continue;
            }

            // 南蛮入侵：调用统一杀响应流程
            if (type === 'nanman') {
                const shaResult = await this.executeShaResponse(target, source, card, {
                    isAoe: 'nanman',
                    shaNeeded: 1
                });
                if (shaResult.dodged) {
                    this.log(`${this.getPlayerLogName(target)} 成功响应【南蛮入侵】`, 'card', { playerId: target.id, cardKey: 'sha', responseTo: 'nanman' });
                    results.push({ targetId: target.id, responded: true });
                } else {
                    this.log(`${this.getPlayerLogName(target)} 未打出【杀】，受到【南蛮入侵】伤害`, 'damage', { playerId: target.id, responseTo: 'nanman', failed: true });
                    await this.dealDamageAsync(target, source, 1, 'normal', false, card);
                    results.push({ targetId: target.id, responded: false, damaged: true });
                }
                if (!target.isAI) await this.sleep(800);
                else await this.aiWait(1000, 500, 600);
                continue;
            }

            // 保留旧版出杀响应逻辑（理论上不会走到这里）
        }

        return { success: true, results };
    }

    async executeTaoyuan(source) {
        this.log(`【${this.getPlayerLogName(source)}】使用【桃园结义】`, 'card', { cardKey: 'taoyuan' });
        
        const taoyuanTargets = [...this.getCounterClockwiseTargets(source, true)];
        if (!source.isDead) {
            taoyuanTargets.unshift(source);
        }
        for (const p of taoyuanTargets) {
            if (!p.isDead && p.hp < p.maxHp) {
                const isWuxieCancelled = await this.askForWuxieForTarget(source, '桃园结义', p);
                if (isWuxieCancelled) {
                    this.log(`【桃园结义】对 ${this.getPlayerLogName(p)} 的效果被无懈可击抵消`, 'system');
                    await this.sleep(800);
                    continue;
                }
                p.hp = Math.min(p.hp + 1, p.maxHp);
                this.log(`${this.getPlayerLogName(p)} 回复1点体力`, 'heal', { playerId: p.id, amount: 1, currentHp: p.hp, source: 'taoyuan' });
                this.emit('heal', { playerId: p.id, amount: 1, currentHp: p.hp, gameState: this.getGameState() });
                await this.sleep(800);
            }
        }
        return { success: true };
    }

    async executeLebusishu(player, target, card) {
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: player, target, cardKey: 'lebusishu', card, cancelled: false };
        await this.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        if (!this.judgeCards.has(target.id)) {
            this.judgeCards.set(target.id, []);
        }

        const judgeList = this.judgeCards.get(target.id);
        if (judgeList.some(c => c.key === 'lebusishu')) {
            return { success: false, error: '目标判定区已有乐不思蜀' };
        }

        const judgeCard = card || { key: 'lebusishu', name: '乐不思蜀', id: 'lebusishu_' + Date.now() };
        judgeList.push(judgeCard);
        if (!target.judgeCards.some(c => c.key === 'lebusishu')) {
            target.judgeCards.push(judgeCard);
        }

        return { success: true };
    }

    async executeBingliang(player, target, card) {
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: player, target, cardKey: 'bingliang', card, cancelled: false };
        await this.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        if (!this.judgeCards.has(target.id)) {
            this.judgeCards.set(target.id, []);
        }

        const judgeList = this.judgeCards.get(target.id);
        if (judgeList.some(c => c.key === 'bingliang')) {
            return { success: false, error: '目标判定区已有兵粮寸断' };
        }

        const judgeCard = card || { key: 'bingliang', name: '兵粮寸断', id: 'bingliang_' + Date.now() };
        judgeList.push(judgeCard);
        if (!target.judgeCards.some(c => c.key === 'bingliang')) {
            target.judgeCards.push(judgeCard);
        }

        return { success: true };
    }

    executeShandian(player, card) {
        if (this.judgeCards.has(player.id)) {
            const judgeList = this.judgeCards.get(player.id);
            if (judgeList.some(c => c.key === 'shandian')) {
                return { success: false, error: '你判定区已有闪电' };
            }
        } else {
            this.judgeCards.set(player.id, []);
        }

        const judgeCard = card || { key: 'shandian', name: '闪电', id: 'shandian_' + Date.now() };
        this.judgeCards.get(player.id).push(judgeCard);
        if (!player.judgeCards.some(c => c.key === 'shandian')) {
            player.judgeCards.push(judgeCard);
        }

        return { success: true };
    }

    async revealCardsAsync(options = {}) {
        const {
            player,
            cards: preselectedCards = null,
            cardCount = 1,
            source = null,
            context = '',
            responseType = 'reveal_card',
            reason = '',
            forceSelect = true
        } = options;

        if (!player || player.handCards.length === 0) {
            this.log(`${this.getPlayerLogName(player)} 没有手牌可展示`, 'system');
            return { success: false, cards: [] };
        }

        let selectedCards = [];

        if (preselectedCards && preselectedCards.length > 0) {
            selectedCards = preselectedCards;
        } else if (player.isAI) {
            await this.aiWait(800, 300, 300);
            for (let i = 0; i < Math.min(cardCount, player.handCards.length); i++) {
                selectedCards.push(player.handCards[Math.floor(Math.random() * player.handCards.length)]);
            }
        } else {
            this.emit('response_required', {
                playerId: player.id,
                responseType: responseType,
                reason: reason || `请选择${cardCount > 1 ? cardCount + '张' : '一张'}手牌展示`,
                sourcePlayerId: source ? source.id : null,
                context: context,
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
                gameState: this.getGameState(player.id)
            });
            const response = await this.waitForResponse(player.id, responseType, TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            if ((response.response === 'play' || response.response === responseType) && response.cardId) {
                const card = player.handCards.find(c => c.id === response.cardId);
                if (card) {
                    selectedCards.push(card);
                }
            }
            if (selectedCards.length === 0 && forceSelect) {
                selectedCards.push(player.handCards[Math.floor(Math.random() * player.handCards.length)]);
            }
        }

        if (selectedCards.length === 0) {
            return { success: false, cards: [] };
        }

        const cardDataList = selectedCards.map(c => c.toJSON ? c.toJSON() : c);
        const suitNames = selectedCards.map(c => {
            const suit = typeof c.suit === 'object' ? c.suit.name : c.suit;
            return SUIT_NAMES[suit] || suit;
        });
        const suitNamesCN = selectedCards.map(c => {
            const suit = typeof c.suit === 'object' ? c.suit.name : c.suit;
            return SUIT_NAMES_CN[suit] || suit;
        });

        const cardDescs = selectedCards.map((c, i) => `${suitNames[i]}${c.rank || ''} ${c.name}`);
        this.log(`${this.getPlayerLogName(player)} 展示了${cardDescs.join('、')}`, 'card');

        this.emit('card_shown', {
            playerId: player.id,
            targetId: source ? source.id : null,
            cards: cardDataList,
            suits: suitNames,
            suitsCN: suitNamesCN,
            context: context,
            message: `${player.name} 展示了${cardDescs.join('、')}`
        });

        return { success: true, cards: selectedCards };
    }

    async executeHuogong(player, target, card) {
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: player, target, cardKey: 'huogong', card, cancelled: false };
        await this.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        this.log(`${this.getPlayerLogName(player)} 对 ${this.getPlayerLogName(target)} 使用【火攻】`, 'card', { playerId: player.id, targetId: target.id, cardKey: 'huogong' });

        if (target.handCards.length === 0) {
            this.log(`${this.getPlayerLogName(target)} 没有手牌，火攻无效`, 'system');
            return { success: true, effective: false };
        }

        const revealResult = await this.revealCardsAsync({
            player: target,
            source: player,
            context: 'huogong',
            responseType: 'huogong_show',
            reason: '火攻：请展示一张手牌'
        });

        if (!revealResult.success || revealResult.cards.length === 0) {
            this.log(`${this.getPlayerLogName(target)} 没有手牌展示，火攻无效`, 'system');
            return { success: true, effective: false };
        }

        const shownCard = revealResult.cards[0];
        const shownSuit = typeof shownCard.suit === 'object' ? shownCard.suit.name : shownCard.suit;
        const suitIcon = SUIT_NAMES[shownSuit] || shownSuit;
        const suitNameCN = SUIT_NAMES_CN[shownSuit] || shownSuit;
        const shownCardData = shownCard.toJSON ? shownCard.toJSON() : shownCard;

        let matchCard = null;

        const huogongResp = await this.requestResponse(player, {
            responseType: 'huogong_match',
            reason: `火攻：${target.name}展示了${suitIcon}花色，是否弃置一张${suitNameCN}花色手牌？`,
            extraEmitData: {
                sourcePlayerId: target.id,
                shownCard: shownCardData
            },
            aiDecide: async () => {
                await this.aiWait(1000, 500, 500);
                const found = player.handCards.find(c => {
                    const cardSuit = typeof c.suit === 'object' ? c.suit.name : c.suit;
                    return cardSuit === shownSuit;
                });
                return found ? { card: found } : null;
            }
        });

        if (huogongResp.cardId) {
            const selectedCard = player.handCards.find(c => c.id === huogongResp.cardId);
            if (selectedCard) {
                const selectedSuit = typeof selectedCard.suit === 'object' ? selectedCard.suit.name : selectedCard.suit;
                if (selectedSuit === shownSuit) {
                    matchCard = selectedCard;
                }
            }
        }

        if (matchCard) {
            await this.discardCard(player, matchCard, { reason: 'huogong' });
            this.log(`${this.getPlayerLogName(player)} 弃置了${suitNameCN}花色手牌，火攻生效`, 'card');
            await this.dealDamageAsync(target, player, 1, 'fire', false, card);
            return { success: true, effective: true };
        } else {
            this.log(`${this.getPlayerLogName(player)} 未弃置${suitNameCN}花色手牌，火攻无效`, 'card');
            return { success: true, effective: false };
        }
    }

    async executeTiesuo(player, targets, card) {
        const validTargets = (targets || []).filter(t => !t.isDead);
        if (validTargets.length === 0) return { success: false, error: '需要目标' };

        const filteredTargets = [];
        for (const t of validTargets) {
            const beforeTargetCtx = { source: player, target: t, cardKey: 'tiesuo', card, cancelled: false };
            await this.triggerTiming('beforeTargeted', beforeTargetCtx);
            if (!beforeTargetCtx.cancelled) {
                filteredTargets.push(t);
            }
        }
        if (filteredTargets.length === 0) return { success: false, error: '目标不可被指定' };

        const targetNames = filteredTargets.map(t => t.name).join('、');
        for (const target of filteredTargets) {
            const isWuxieCancelled = await this.askForWuxieForTarget(player, '铁索连环', target);
            if (isWuxieCancelled) {
                this.log(`【铁索连环】对 ${this.getPlayerLogName(target)} 的效果被无懈可击抵消`, 'system');
                await this.sleep(800);
                continue;
            }
            target.chained = !target.chained;
            this.log(`${this.getPlayerLogName(target)} ${target.chained ? '被横置' : '解除横置'}`, 'card', { playerId: target.id, chained: target.chained, cardKey: 'tiesuo' });
            this.emit('chain_change', { playerId: target.id, chained: target.chained, gameState: this.getGameState() });
            if (target.chained) {
                await this.triggerTiming('afterFlipOrChain', { affectedPlayerId: target.id });
            }
        }

        this.log(`${this.getPlayerLogName(player)} 使用【铁索连环】，目标：${targetNames}`, 'card', { playerId: player.id, targetIds: validTargets.map(t => t.id), cardKey: 'tiesuo' });
        return { success: true };
    }

    async executeWugu() {
        const alivePlayers = this.players.filter(p => !p.isDead);
        const count = alivePlayers.length;
        const wuguCards = [];

        for (let i = 0; i < count; i++) {
            const card = this.deck.draw();
            if (card) wuguCards.push(card);
        }

        this.log(`使用【五谷丰登】，亮出 ${wuguCards.length} 张牌`, 'card', { cardKey: 'wugu', playerCount: count });

        const revealedCards = [...wuguCards];
        const selectedCards = [];
        const cardOwners = {};

        const currentPlayer = this.getCurrentPlayer();
        const selectingOrder = [currentPlayer, ...this.getCounterClockwiseTargets(currentPlayer, false)];

        this.emit('wugu_reveal', { cards: wuguCards.map(c => c.toJSON ? c.toJSON() : c), selectingOrder: selectingOrder.map(p => p.id), gameState: this.getGameState() });

        for (const player of selectingOrder) {
            if (player.isDead || revealedCards.length === 0) continue;

            this.emit('wugu_selecting', { playerId: player.id, cardOwners: Object.fromEntries(Object.entries(cardOwners)), gameState: this.getGameState() });

            const isWuxieCancelled = await this.askForWuxieForTarget(currentPlayer, '五谷丰登', player);
            if (isWuxieCancelled) {
                this.log(`【五谷丰登】对 ${this.getPlayerLogName(player)} 的效果被无懈可击抵消`, 'system');
                await this.sleep(800);
                continue;
            }

            let selectedCard = null;

            const cardValues = {
                'sha': 3, 'shan': 2, 'juedou': 3, 'nanman': 3, 'wanjian': 3,
                'wugu': 2, 'taoyuan': 2, 'guohe': 2, 'shunshou': 3, 'wuxie': 4,
                'lebusishu': 2, 'bingliang': 2, 'shandian': 1, 'huogong': 2, 'jiedao': 2
            };
            const pickBestCard = () => {
                let bestCard = revealedCards[0];
                let bestValue = 0;
                for (const card of revealedCards) {
                    const value = cardValues[card.key] || 1;
                    if (value > bestValue) {
                        bestValue = value;
                        bestCard = card;
                    }
                }
                return bestCard;
            };

            const wuguResp = await this.requestResponse(player, {
                responseType: 'wugu_select',
                reason: '五谷丰登：请选择一张牌',
                extraEmitData: {
                    revealedCards: revealedCards.map(c => c.toJSON ? c.toJSON() : c),
                    cardOwners: cardOwners,
                    selectedCards: selectedCards.map(c => c.id)
                },
                aiDecide: async () => {
                    await this.aiWait(1500, 800, 800);
                    return { card: pickBestCard() };
                }
            });

            let autoAssigned = false;
            if (wuguResp.cardId) {
                selectedCard = revealedCards.find(c => c.id === wuguResp.cardId);
            }
            if (!selectedCard) {
                selectedCard = revealedCards[0];
                autoAssigned = true;
            }

            if (selectedCard) {
                const cardIndex = revealedCards.indexOf(selectedCard);
                if (cardIndex !== -1) {
                    revealedCards.splice(cardIndex, 1);
                }

                selectedCards.push(selectedCard);
                cardOwners[selectedCard.id] = player.id;

                player.handCards.push(selectedCard);
                this.log(`${this.getPlayerLogName(player)} ${autoAssigned ? '超时未选择，自动获得' : '从五谷丰登中选择了'}【${selectedCard.name}】`, 'card', { playerId: player.id, cardKey: selectedCard.key, cardName: selectedCard.name, source: autoAssigned ? 'wugu_auto' : 'wugu' });
                this.emit('wugu_selected', {
                    playerId: player.id,
                    cardId: selectedCard.id,
                    card: selectedCard.toJSON ? selectedCard.toJSON() : selectedCard,
                    remainingCards: revealedCards.map(c => c.toJSON ? c.toJSON() : c),
                    cardOwners,
                    autoAssigned,
                    gameState: this.getGameState()
                });
                this.emit('card_transfer', {
                    fromId: null,
                    toId: player.id,
                    cards: [selectedCard.toJSON ? selectedCard.toJSON() : selectedCard],
                    reason: autoAssigned ? 'wugu_auto' : 'wugu',
                    timestamp: Date.now()
                });
            }
        }

        if (revealedCards.length > 0) {
            await this.discardCards(revealedCards, null);
            this.log(`【五谷丰登】剩余 ${revealedCards.length} 张牌进入弃牌堆`, 'system');
        }

        this.emit('wugu_complete', { cardOwners, discardedCount: revealedCards.length, gameState: this.getGameState() });

        return { success: true, cards: wuguCards.map(c => c.toJSON ? c.toJSON() : c), cardOwners };
    }

    async executeJiedao(player, targetA, targetB, card) {
        if (!targetA) return { success: false, error: '需要目标' };
        if (!targetA.equipments.weapon) return { success: false, error: '目标没有武器' };

        const beforeTargetCtx = { source: player, target: targetA, cardKey: 'jiedao', card, cancelled: false };
        await this.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        if (!targetB) {
            const attackRange = this.getAttackRange(targetA);
            const validTargets = this.players.filter(p => !p.isDead && p.id !== targetA.id && this.isInAttackRange(targetA, p));
            if (validTargets.length === 0) {
                return { success: false, error: '目标攻击范围内没有其他角色' };
            }
            if (player.isAI) {
                const nonTeammates = validTargets.filter(p => !this.isTeammate(player, p));
                targetB = nonTeammates.length > 0 
                    ? nonTeammates.reduce((a, b) => a.hp < b.hp ? a : b)
                    : validTargets[0];
            } else {
                this.emit('response_required', {
                    playerId: player.id,
                    responseType: 'jiedao_target_b',
                    reason: `请选择 ${targetA.name} 攻击范围内的目标`,
                    targetAId: targetA.id,
                    validTargetIds: validTargets.map(p => p.id),
                    timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
                });
                const resp = await this.waitForResponse(player.id, 'jiedao_target_b', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
                if (resp.targetId) {
                    targetB = this.players.find(p => p.id === resp.targetId);
                }
                if (!targetB) {
                    return { success: false, error: '未选择攻击目标' };
                }
            }
        }

        this.log(`${this.getPlayerLogName(player)} 对 ${this.getPlayerLogName(targetA)} 使用【借刀杀人】，指定 ${this.getPlayerLogName(targetB)} 为攻击目标`, 'card', { playerId: player.id, targetId: targetA.id, cardKey: 'jiedao' });

        // 统一路径：让 targetA 出杀（AI 自动选/人类弹窗）
        // targetA 出的杀是"使用杀流程"（executeSha），不是"响应杀流程"（executeShaResponse）
        // 之后 targetB 需走完整的 executeShanResponse 闪响应流程
        const jiedaoResult = await this._promptAndPlayJiedaoSha(targetA, player, targetB);
        if (jiedaoResult.used) {
            return { success: true, usedWeapon: true, usedSha: jiedaoResult.card };
        }

        // targetA 未出杀 → 武器归 player
        return this._transferJiedaoWeapon(targetA, player);
    }

    /**
     * 借刀：让 targetA 对 targetB 使用【杀】
     * AI 自动选第一张杀；人类弹窗 emit('response_required', 'sha')
     * @returns {Object} { used: boolean, card?, convertedBy? }
     */
    async _promptAndPlayJiedaoSha(targetA, player, targetB) {
        const e = this;
        const shaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];

        let shaCard = null;
        let convertedBy = null;

        if (targetA.isAI) {
            // AI：找到第一张杀（不查转换——借刀借的是真杀，不走技能转换）
            shaCard = targetA.handCards.find(c => shaKeys.includes(c.key));
        } else {
            // 人类：弹窗让 targetA 选牌或放弃
            e.emit('response_required', {
                playerId: targetA.id,
                responseType: 'sha',
                reason: `【${player.name}】借刀杀人，请对 ${targetB.name} 使用【杀】或放弃（武器归对方）`,
                sourcePlayerId: player.id,
                targetPlayerId: targetB.id,
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const response = await e.waitForResponse(targetA.id, 'sha', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            if ((response.response === 'play' || response.response === 'sha') && response.cardId) {
                shaCard = targetA.handCards.find(c => c.id === response.cardId);
            }
        }

        if (!shaCard) {
            return { used: false };
        }

        // 消耗 shaCard（从手牌移除 + 进弃牌堆）
        await e.useCardFromHand(targetA, shaCard, { reason: 'use' });
        e.emit('card_played', {
            playerId: targetA.id,
            cardId: shaCard.id,
            card: shaCard.toJSON ? shaCard.toJSON() : shaCard,
            targets: [targetB.id],
            useAs: convertedBy ? 'sha' : undefined,
            convertedBy: convertedBy || undefined,
            effectiveCardName: convertedBy ? '杀' : undefined,
            actionType: ACTION_TYPES.USE,
            gameState: e.getGameState()
        });
        e.log(`${e.getPlayerLogName(targetA)} 对 ${e.getPlayerLogName(targetB)} 使用【杀】（借刀杀人）`, 'card');

        // 调用 executeSha 走完整的"使用杀流程"：杀使用时点 + 闪响应（targetB 走 executeShanResponse）+ 杀抵消后时点 + 伤害
        // skipShaCount=true 避免受 attacker.shaCount 限制（借刀是强制的）
        // skipJiuConsume=true 避免消耗 attacker 酒buff（酒buff是 attacker 自己的，借刀不消耗）
        await e.executeSha(targetA, targetB, {
            skipShaCount: true,
            skipJiuConsume: true,
            card: shaCard,
            viaJiedao: true
        }, shaCard);

        return { used: true, card: shaCard, convertedBy };
    }

    /**
     * 借刀：targetA 未出杀 → 武器归 player
     * @returns {Object} { success: true, usedWeapon: false, gainedWeapon }
     */
    async _transferJiedaoWeapon(targetA, player) {
        const weapon = targetA.equipments.weapon;
        if (!weapon) {
            return { success: true, usedWeapon: false };
        }
        targetA.equipments.weapon = null;
        player.handCards.push(weapon);
        await this.triggerTiming('afterEquipLost', { playerId: targetA.id, slot: 'weapon', lostCard: weapon });
        this.log(`${this.getPlayerLogName(targetA)} 未出杀，武器归 ${this.getPlayerLogName(player)}`, 'card');
        this.emit('equip_change', { playerId: targetA.id, slot: 'weapon', card: null, oldEquip: weapon.toJSON ? weapon.toJSON() : weapon });
        this.emit('card_transfer', {
            fromId: targetA.id,
            toId: player.id,
            cards: [weapon.toJSON ? weapon.toJSON() : weapon],
            reason: 'jiedao',
            timestamp: Date.now()
        });
        return { success: true, usedWeapon: false, gainedWeapon: weapon.toJSON ? weapon.toJSON() : weapon };
    }

    dealDamage(target, source, amount, type = 'normal', fromChain = false, card = null) {
        return this.damageSystem.dealDamage(target, source, amount, type, fromChain, card);
    }

    async dealDamageAsync(target, source, amount, type = 'normal', fromChain = false, card = null) {
        return this.damageSystem.dealDamageAsync(target, source, amount, type, fromChain, card);
    }

    /**
     * 闪响应统一入口（代理方法，详见 ShanResponseSystem.execute）
     * 调用方：杀流程、万箭齐发、决斗（出杀响应）等任何需要"目标对某张牌响应闪"的场景
     * @param {Object} player        被响应者（出闪者）
     * @param {Object} sourcePlayer  杀/万箭齐发的使用者
     * @param {Object} card          杀/万箭齐发牌
     * @param {Object} options       扩展选项（isAoe / shanNeeded / autoDodged / cardColor）
     */
    async executeShanResponse(player, sourcePlayer, card, options = {}) {
        return this.shanSystem.execute(player, sourcePlayer, card, options);
    }

    /**
     * 杀响应统一入口（代理方法，详见 ShaResponseSystem.execute）
     * 调用方：南蛮入侵、决斗（出杀响应）等任何需要"目标对某张牌响应杀"的场景
     * @param {Object} player        被响应者（出杀者）
     * @param {Object} sourcePlayer  决斗/南蛮入侵的使用者
     * @param {Object} card          决斗/南蛮入侵牌
     * @param {Object} options       扩展选项（isAoe / shaNeeded / extraReason）
     */
    async executeShaResponse(player, sourcePlayer, card, options = {}) {
        return this.shaSystem.execute(player, sourcePlayer, card, options);
    }

    async propagateChainDamage(originTarget, source, originalAmount, type) {
        return this.damageSystem.propagateChainDamage(originTarget, source, originalAmount, type);
    }

    propagateChainDamageSync(originTarget, source, originalAmount, type) {
        return this.damageSystem.propagateChainDamageSync(originTarget, source, originalAmount, type);
    }

    loseHp(target, amount) {
        return this.damageSystem.loseHp(target, amount);
    }

    async loseHpAsync(target, amount) {
        return this.damageSystem.loseHpAsync(target, amount);
    }

    async handleDyingAsync(target, source) {
        if (this.gameState === 'ended') return;

        await this.checkAndPromptRevealHero(target, 'dying_start');

        if (target.hp > 0) {
            this.log(`${this.getPlayerLogName(target)} 亮将后体力恢复至${target.hp}，脱离濒死状态`, 'heal', { playerId: target.id, currentHp: target.hp });
            this.emit('player_saved', { playerId: target.id, currentHp: target.hp, reason: 'reveal_hero', gameState: this.getGameState() });
            return;
        }

        this.log(`${this.getPlayerLogName(target)} 进入濒死状态，当前体力${target.hp}`, 'damage', { playerId: target.id, currentHp: target.hp, status: 'dying' });
        this.emit('player_dying', { playerId: target.id, currentHp: target.hp });

        this._dyingPlayerId = target.id;

        const currentPlayer = this.getCurrentPlayer();
        const wanshaActive = currentPlayer && currentPlayer.hasSkill('完杀');

        for (const player of this.players) {
            if (target.hp > 0) break;
            if (target.isDead) break;
            if (player.isDead) continue;

            const isSelf = player.id === target.id;

            if (wanshaActive && player.id !== currentPlayer.id && player.id !== target.id) {
                continue;
            }

            const hasPeach = player.handCards.some(c => c.key === 'tao');
            const hasJiu = isSelf && player.handCards.some(c => c.key === 'jiu');
            const hasJiushi = isSelf && player.hasSkill('酒诗') && !player.flipped;
            const hasJijiu = player.hasSkill('急救');
            const isNotPlayerTurn = currentPlayer && currentPlayer.id !== player.id;
            const hasRedCard = player.handCards.some(c => c.color === 'red' || (c.suit === 'heart' || c.suit === 'diamond'));
            const niepanSkill = isSelf ? player.skills?.find(s => (s.name === '涅槃' || s.id === 'niepan')) : null;
            const hasNiepan = isSelf && niepanSkill && (niepanSkill.used || 0) < (niepanSkill.limit || 1);

            const canSave = hasPeach || hasJiu || hasJiushi || (hasJijiu && isNotPlayerTurn && hasRedCard) || hasNiepan;

            if (!canSave) continue;

            while (target.hp <= 0 && !target.isDead) {
                const stillHasPeach = player.handCards.some(c => c.key === 'tao');
                const stillHasJiu = isSelf && player.handCards.some(c => c.key === 'jiu');
                const stillHasJiushi = isSelf && player.hasSkill('酒诗') && !player.flipped;
                const stillHasRedCard = player.handCards.some(c => c.color === 'red' || (c.suit === 'heart' || c.suit === 'diamond'));
                const currentNiepanSkill = isSelf ? player.skills?.find(s => (s.name === '涅槃' || s.id === 'niepan')) : null;
                const stillHasNiepan = isSelf && currentNiepanSkill && (currentNiepanSkill.used || 0) < (currentNiepanSkill.limit || 1);
                const canSaveAgain = stillHasPeach || stillHasJiu || stillHasJiushi || (hasJijiu && isNotPlayerTurn && stillHasRedCard) || stillHasNiepan;

                if (!canSaveAgain) break;

                const neededPeaches = 1 - target.hp;

                if (isSelf && !stillHasPeach && !stillHasJiu && !(hasJijiu && isNotPlayerTurn && stillHasRedCard)) {
                    if (stillHasJiushi && !stillHasNiepan) {
                        const useJiushi = await this.skillExecutor.askSkillUse(player, {
                            responseType: 'jiushi',
                            skillName: '酒诗',
                            reason: `你濒死，是否发动【酒诗】自救？（还需${neededPeaches}点体力）`,
                            extraEmitData: { dyingPlayerId: target.id }
                        });

                        if (useJiushi) {
                            player.flipped = true;
                            this.jiuUsedPlayers.set(player.id, true);
                            target.hp += 1;
                            this.log(`${this.getPlayerLogName(player)} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】，回复1点体力`, 'skill', { playerId: player.id, skill: 'jiushi', flipped: true });
                            this.emit('skill_activated', { playerId: player.id, skillId: 'jiushi', message: '酒诗：濒死自救' });
                            this.emit('player_flip', { playerId: player.id, flipped: true });
                            this.emit('heal', { playerId: target.id, amount: 1, currentHp: target.hp });
                            continue;
                        }
                        break;
                    }

                    if (stillHasNiepan && !stillHasJiushi) {
                        const useNiepan = await this.skillExecutor.askSkillUse(player, {
                            responseType: 'niepan',
                            skillName: '涅槃',
                            reason: `你濒死，是否发动【涅槃】？（还需${neededPeaches}点体力）`,
                            extraEmitData: { dyingPlayerId: target.id }
                        });

                        if (useNiepan) {
                            await this.executeNiepanDying(player, target);
                            break;
                        }
                        break;
                    }
                }

                const hasJijiuOption = hasJijiu && isNotPlayerTurn && stillHasRedCard;

                this.emit('response_required', {
                    playerId: player.id,
                    responseType: 'tao',
                    reason: isSelf
                        ? `你濒死，是否使用桃或酒自救？（还需${neededPeaches}点体力）`
                        : `${target.name || target.id}濒死，是否使用桃救助？（还需${neededPeaches}点体力）`,
                    dyingPlayerId: target.id,
                    hasNiepanOption: stillHasNiepan,
                    hasJiushiOption: stillHasJiushi,
                    hasJijiuOption: hasJijiuOption,
                    timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
                    gameState: this.getGameState(player.id)
                });

                const resp = await this.waitForResponse(player.id, 'tao', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
                if (resp.response === 'niepan') {
                    await this.executeNiepanDying(player, target);
                    break;
                } else if (resp.response === 'jiushi' || this._isJiushiVirtualResponse(resp)) {
                    // 酒诗 处理：兼容旧协议 (response='jiushi') 与新协议 (response='jiu' + virtual/viaSkill/useAs)
                    // 见 shared/network_protocol.js#VIRTUAL_CARDS.jiu
                    this.checkAndRevealForSkill(player, '酒诗');
                    const jiushiSkill = player.skills?.find(s => s.name === '酒诗' || s.id === 'jiushi');
                    if (jiushiSkill) {
                        jiushiSkill.used = (jiushiSkill.used || 0) + 1;
                    }
                    const jiushiLimit = this.getSkillLimit('jiushi');
                    if (jiushiLimit) {
                        this.recordSkillUsed(player.id, 'jiushi', jiushiLimit.scope);
                    }
                    player.flipped = true;
                    this.jiuUsedPlayers.set(player.id, true);
                    target.hp += 1;
                    this.log(`${this.getPlayerLogName(player)} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】，回复1点体力`, 'skill', { playerId: player.id, skill: 'jiushi', flipped: true });
                    this.emit('skill_activated', { playerId: player.id, skillId: 'jiushi', message: '酒诗：濒死自救' });
                    this.emit('player_flip', { playerId: player.id, flipped: true });
                    this.emit('heal', { playerId: target.id, amount: 1, currentHp: target.hp });
                    continue;
                } else if (resp.response === 'tao' || resp.response === 'use') {
                    const respCard = player.handCards.find(c => c.id === resp.cardId);
                    if (respCard) {
                        const isJiuCard = respCard.key === 'jiu';
                        const isRedCardNotTao = (respCard.color === 'red' || respCard.suit === 'heart' || respCard.suit === 'diamond') && respCard.key !== 'tao';

                        if (isJiuCard && !isSelf) {
                            // 酒不能救其他玩家（酒诗技能仅能自救），跳过本轮询问，交给下一名玩家
                            this.log(`${this.getPlayerLogName(player)} 试图用【酒】救助${this.getPlayerLogName(target)}，但【酒】仅能自救`, 'system', { playerId: player.id, targetId: target.id });
                            break;
                        }

                        if (isRedCardNotTao && hasJijiu && isNotPlayerTurn) {
                            this.log(`${this.getPlayerLogName(player)} 发动【急救】，将【${respCard.name}】当作【桃】使用`, 'skill', { playerId: player.id, skill: 'jijiu' });
                            this.emit('skill_activated', { playerId: player.id, skillId: 'jijiu', message: '急救' });
                        }

                        await this.useCardFromHand(player, respCard, { reason: 'use' });
                        target.hp += 1;

                        const cardName = isJiuCard ? '酒' : (isRedCardNotTao ? '桃(急救)' : '桃');
                        this.log(`${this.getPlayerLogName(player)} 使用【${cardName}】${isSelf ? '自救' : `救助${this.getPlayerLogName(target)}`}，回复1点体力`, 'heal', { playerId: player.id, targetId: target.id, amount: 1, currentHp: target.hp });
                        this.emit('player_response', { playerId: player.id, responseType: 'tao', card: respCard.toJSON ? respCard.toJSON() : respCard, targetId: target.id, gameState: this.getGameState() });
                        this.emit('heal', { playerId: target.id, amount: 1, currentHp: target.hp });
                    } else {
                        break;
                    }
                } else {
                    break;
                }
            }
        }

        this._dyingPlayerId = null;

        if (target.hp <= 0 && !target.isDead) {
            await this.checkAndPromptRevealHero(target, 'dying_end');

            if (target.hp > 0) {
                this.log(`${this.getPlayerLogName(target)} 亮将后体力恢复至${target.hp}，脱离濒死状态`, 'heal', { playerId: target.id, currentHp: target.hp });
                this.emit('player_saved', { playerId: target.id, currentHp: target.hp, reason: 'reveal_hero', gameState: this.getGameState() });
            } else {
                target.isDead = true;
                // 必须 await: handlePlayerDeath 内部需要触发 onDeath 时点(行殇),
                // 并等待行殇/断肠等技能结算完毕,才能让铁索连环传导伤害继续到下一名玩家
                await this.handlePlayerDeath(target, source);
            }
        }
    }

    async executeNiepanDying(player, target) {
        return await this.skillExecutor.executeNiepan(player, [target], { target });
    }

    async checkAndPromptRevealHero(player, timing) {
        if (!player.isDualHeroMode || player.dualHeroSubMode !== 'an') return;
        if (player.isDead) return;

        const hiddenHeroes = player.heroes.filter(h => h.status === 'hidden');
        if (hiddenHeroes.length === 0) return;

        if (player.isAI) {
            const heroToReveal = hiddenHeroes[0];
            this.revealHeroForPlayer(player, heroToReveal.slot, timing);
            return;
        }

        this.emit('reveal_hero_prompt', {
            playerId: player.id,
            hiddenHeroes: hiddenHeroes.map(h => ({ key: h.key, slot: h.slot, name: h.data?.name || h.key })),
            timing,
            gameState: this.getGameState()
        });

        const resp = await this.waitForResponse(player.id, 'reveal_hero', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
        if (resp.response === 'reveal_hero' && resp.heroSlot) {
            const heroInfo = player.heroes.find(h => h.slot === resp.heroSlot && h.status === 'hidden');
            if (heroInfo) {
                this.revealHeroForPlayer(player, heroInfo.slot, timing);
            }
        }
    }

    revealHeroForPlayer(player, slot, reason) {
        let heroInfo = player.heroes.find(h => h.slot === slot);
        if (!heroInfo || heroInfo.status !== 'hidden') return false;

        // 判断是否为全场首亮（全场都还没亮过将）
        const isAnyPlayerRevealed = this.players.some(p => p.isDualHeroMode && p.dualHeroSubMode === 'an' && p.heroes.some(h => h.status === 'revealed'));
        const isFirstReveal = !isAnyPlayerRevealed;
        
        // 判断该玩家是否自己第一次亮将
        const isPlayerFirstReveal = !player.heroes.some(h => h.status === 'revealed');
        
        console.log(`[revealHeroForPlayer] player=${player.id}, slot=${slot}, isFirstReveal=${isFirstReveal}, isPlayerFirstReveal=${isPlayerFirstReveal}, dualHeroSubMode=${player.dualHeroSubMode}, heroes=${JSON.stringify(player.heroes.map(h => ({key: h.key, slot: h.slot, status: h.status})))}`);

        if (isPlayerFirstReveal && player.dualHeroSubMode === 'an' && slot === 'secondary') {
            const primaryHero = player.heroes.find(h => h.slot === 'primary');
            console.log(`[revealHeroForPlayer] SWAP condition met: primaryHero=${primaryHero ? primaryHero.key : 'null'}, heroInfo=${heroInfo.key}`);
            if (primaryHero) {
                primaryHero.slot = 'secondary';
                heroInfo.slot = 'primary';
                player.heroKeys = [heroInfo.key, primaryHero.key];
                player.skills.forEach(s => {
                    if (s.heroKey === heroInfo.key) s.slot = 'primary';
                    if (s.heroKey === primaryHero.key) s.slot = 'secondary';
                });
                slot = 'primary';
                heroInfo = player.heroes.find(h => h.slot === 'primary');
                console.log(`[revealHeroForPlayer] After swap: slot=${slot}, heroInfo.key=${heroInfo.key}, heroKeys=${JSON.stringify(player.heroKeys)}`);
            }
        }

        player.revealHero(slot);

        const heroName = heroInfo.data?.name || heroInfo.key;
        const slotLabel = slot === 'primary' ? '主将' : '副将';
        const logName = this.getPlayerLogName(player);
        this.log(`${logName} 亮出${slotLabel}：${heroName}`, 'skill', { playerId: player.id, heroKey: heroInfo.key, slot, reason });

        this.emit('hero_revealed', {
            playerId: player.id,
            heroKey: heroInfo.key,
            slot,
            heroName,
            isFirstReveal,
            reason,
            gameState: this.getGameState()
        });

        // 仅在2V2模式中给首亮奖励
        if (isFirstReveal && reason !== 'death_auto' && this.gameMode === GAME_MODES.MODE_2V2) {
            const drawn = player.drawCards(3, this.deck);
            this.log(`${logName} 首次亮将，摸3张牌`, 'skill', { playerId: player.id });
            this.emit('card_draw', {
                playerId: player.id,
                cards: drawn.map(c => c.toJSON ? c.toJSON() : c),
                cardCount: drawn.length,
                reason: 'first_reveal',
                gameState: this.getGameState()
            });
        }

        if (this.gameMode === GAME_MODES.MODE_2V2) {
            this.checkDynamicTeamDivision();
        }

        return true;
    }

    getPlayerLogName(player) {
        if (!player) return '???';
        if (player.isDualHeroMode && player.dualHeroSubMode === 'an') {
            return player.nickname || `玩家${player.id.substring(0, 6)}`;
        }
        return player.name;
    }

    async checkAndRevealHiddenSkill(player, skill) {
        if (!player.isDualHeroMode || player.dualHeroSubMode !== 'an') return;
        if (!skill || !skill.hidden) return;

        const skillSlot = skill.slot;
        if (!skillSlot) return;

        const heroInfo = player.heroes.find(h => h.slot === skillSlot);
        if (!heroInfo || heroInfo.status !== 'hidden') return;

        this.revealHeroForPlayer(player, skillSlot, 'skill_trigger');
    }

    async revealHiddenSkillIfNeeded(player, skillNameOrId) {
        if (!player.isDualHeroMode || player.dualHeroSubMode !== 'an') return true;
        const skill = player.skills.find(s => {
            const name = typeof s === 'string' ? s : (s.name || s.id);
            return name === skillNameOrId && s.hidden;
        });
        if (!skill) return true;
        if (skill.revealBehavior && skill.revealBehavior !== 'auto') return true;
        await this.checkAndRevealHiddenSkill(player, skill);
        return !skill._skipThisTrigger;
    }

    checkAndRevealForSkill(player, skillName, reason = 'skill_trigger') {
        if (!player.isDualHeroMode || player.dualHeroSubMode !== 'an') return;
        if (!skillName) return;
        const skill = player.skills.find(s => s.name === skillName);
        if (!skill || !skill.hidden) return;
        const slot = skill.slot || 'primary';
        this.revealHeroForPlayer(player, slot, reason);
    }

    checkDynamicTeamDivision() {
        if (this.gameMode !== GAME_MODES.MODE_2V2) return;
        if (!this.isDualHeroMode || this.dualHeroSubMode !== 'an') return;

        const alreadyAssigned = this.players.filter(p => p.team !== null);
        if (alreadyAssigned.length === this.players.length) return;

        const playersWithFaction = this.players.filter(p => {
            const revealedPrimary = p.heroes.find(h => h.slot === 'primary' && h.status === 'revealed');
            return revealedPrimary && revealedPrimary.data;
        });

        if (playersWithFaction.length < 2) return;

        const factionGroups = {};
        for (const p of playersWithFaction) {
            const primaryHero = p.heroes.find(h => h.slot === 'primary' && h.status === 'revealed');
            const faction = primaryHero.data.faction;
            if (!factionGroups[faction]) factionGroups[faction] = [];
            factionGroups[faction].push(p);
        }

        const factionsWithMultiple = Object.entries(factionGroups).filter(([_, players]) => players.length >= 2);

        if (factionsWithMultiple.length > 0) {
            const [teamFaction, teamPlayers] = factionsWithMultiple.sort((a, b) => b[1].length - a[1].length)[0];
            const blueTeamPlayers = teamPlayers.slice(0, 2);
            const blueTeamIds = new Set(blueTeamPlayers.map(p => p.id));
            for (const p of this.players) {
                if (blueTeamIds.has(p.id)) {
                    p.team = 'blue';
                    p.role = 'loyalist';
                } else {
                    p.team = 'red';
                    p.role = 'rebel';
                }
            }
        } else if (playersWithFaction.length === this.players.length) {
            const firstTwo = playersWithFaction.slice(0, 2);
            const firstTwoIds = new Set(firstTwo.map(p => p.id));
            for (const p of this.players) {
                if (firstTwoIds.has(p.id)) {
                    p.team = 'blue';
                    p.role = 'loyalist';
                } else {
                    p.team = 'red';
                    p.role = 'rebel';
                }
            }
        } else {
            return;
        }

        const allAssigned = this.players.every(p => p.team !== null);
        if (!allAssigned) return;

        this.log('暗双将模式：势力已明朗，动态分队完成', 'system');
        this.emit('teams_assigned', {
            teams: this.players.map(p => ({ playerId: p.id, team: p.team })),
            gameState: this.getGameState()
        });
    }

    async handlePlayerDeath(player, killer) {
        if (player.isDualHeroMode && player.dualHeroSubMode === 'an') {
            const hasRevealedPrimary = player.heroes.some(h => h.slot === 'primary' && h.status === 'revealed');
            if (!hasRevealedPrimary) {
                const primaryHero = player.heroes.find(h => h.slot === 'primary');
                if (primaryHero && primaryHero.status === 'hidden') {
                    this.revealHeroForPlayer(player, 'primary', 'death_auto');
                }
            }
            const hasRevealedSecondary = player.heroes.some(h => h.slot === 'secondary' && h.status === 'revealed');
            if (!hasRevealedSecondary) {
                const secondaryHero = player.heroes.find(h => h.slot === 'secondary');
                if (secondaryHero && secondaryHero.status === 'hidden') {
                    this.revealHeroForPlayer(player, 'secondary', 'death_auto');
                }
            }
        }

        const roleNames = { lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' };
        const roleSuffix = this.gameMode === GAME_MODES.IDENTITY && player.role ? `（${roleNames[player.role] || player.role}）` : '';
        this.log(`${this.getPlayerLogName(player)}${roleSuffix} 死亡${killer ? '，击杀者是' + this.getPlayerLogName(killer) : ''}`, 'system', {
            playerId: player.id,
            killerId: killer?.id,
            role: player.role
        });

        player.chained = false;
        if (this.judgeCards.has(player.id)) {
            this.judgeCards.set(player.id, this.judgeCards.get(player.id).filter(c => c.key !== 'shandian'));
        }
        player.judgeCards = player.judgeCards.filter(c => c.key !== 'shandian');

        if (killer) {
            if (!killer.killCount) killer.killCount = 0;
            killer.killCount++;
        }

        // === 处理击败奖励 ===
        if (killer && killer !== player && !killer.isDead) {
            // 1. 身份场击败奖励
            if (this.gameMode === GAME_MODES.IDENTITY) {
                if (player.role === 'rebel') {
                    this.log(`${this.getPlayerLogName(player)} 是反贼，${this.getPlayerLogName(killer)} 获得3张牌`, 'system');
                    const cards = killer.drawCards(3, this.deck);
                    this.emit('card_draw', {
                        playerId: killer.id,
                        cards: cards.map(c => c.toJSON ? c.toJSON() : c),
                        cardCount: cards.length
                    });
                }
                
                if (player.role === 'loyalist' && killer.role === 'lord') {
                    this.log(`${this.getPlayerLogName(killer)} 杀死了忠臣${this.getPlayerLogName(player)}，弃置所有牌！`, 'system');
                    const discardedCards = [];
                    const luoyingCards = [];
                    
                    const handCards = [...killer.handCards];
                    for (const card of handCards) {
                        discardedCards.push({ ...card, zone: 'hand' });
                        luoyingCards.push(card);
                    }
                    killer.handCards = [];
                    
                    const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
                    for (const slot of equipSlots) {
                        const equip = killer.equipments[slot];
                        if (equip) {
                            discardedCards.push({ ...equip, zone: 'equip', slot });
                            await this.discardCard(killer, equip, { from: 'equip' });
                        }
                    }
                    
                    this.emit('player_discard', {
                        playerId: killer.id,
                        cards: discardedCards
                    });
                }
            }
            // 2. 2v2场击败奖励
            else if (this.gameMode === GAME_MODES.MODE_2V2) {
                const deadTeam = player.team;
                if (deadTeam) {
                    const teammates = this.players.filter(p => !p.isDead && p.team === deadTeam && p.id !== player.id);
                    for (const teammate of teammates) {
                        this.log(`${this.getPlayerLogName(teammate)} 的队友${this.getPlayerLogName(player)}死亡，${this.getPlayerLogName(teammate)}获得1张牌`, 'system');
                        const cards = teammate.drawCards(1, this.deck);
                        this.emit('card_draw', {
                            playerId: teammate.id,
                            cards: cards.map(c => c.toJSON ? c.toJSON() : c),
                            cardCount: cards.length
                        });
                    }
                }
            }
            // 3. 混战模式击败奖励
            else if (this.gameMode === GAME_MODES.FREE) {
                this.log(`${this.getPlayerLogName(killer)} 杀死了${this.getPlayerLogName(player)}，获得1张牌`, 'system');
                const cards = killer.drawCards(1, this.deck);
                this.emit('card_draw', {
                    playerId: killer.id,
                    cards: cards.map(c => c.toJSON ? c.toJSON() : c),
                    cardCount: cards.length
                });
            }
        }

        const allCardsToDiscard = [];

        const handCards = [...player.handCards];
        for (const card of handCards) {
            allCardsToDiscard.push({ card, zone: 'hand' });
        }
        player.handCards = [];

        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        for (const slot of equipSlots) {
            const equip = player.equipments[slot];
            if (equip) {
                allCardsToDiscard.push({ card: equip, zone: 'equip', slot });
                await this.discardCard(player, equip, { from: 'equip' });
            }
        }

        const judgeCards = [...player.judgeCards];
        for (const card of judgeCards) {
            allCardsToDiscard.push({ card, zone: 'judge' });
        }
        player.judgeCards = [];

        // 检查行殇技能
        await this.triggerTiming('onDeath', { player, killer, allCardsToDiscard });

        // 剩下的牌才正常弃掉
        const discardedCards = [];
        const luoyingCards = [];
        for (const item of allCardsToDiscard) {
            discardedCards.push({ ...item.card, zone: item.zone, slot: item.slot });
            luoyingCards.push(item.card);
        }

        if (luoyingCards.length > 0) {
            await this.discardCards(luoyingCards, player);
        }

        this.emit('player_death', {
            playerId: player.id,
            killerId: killer?.id,
            role: player.role,
            discardedCards
        });

        const gameEndResult = this.checkGameEnd();
        if (gameEndResult) {
            this.gameState = 'ended';
            this.log(`游戏结束！${gameEndResult.reason}`, 'system', { winner: gameEndResult.winner, reason: gameEndResult.reason });
            // 增强结算数据，包含完整玩家信息
            const playerResults = this.players.map(p => ({
                id: p.id,
                name: p.name,
                role: p.role,
                team: p.team,
                isDead: p.isDead,
                faction: p.faction,
                hero: p.hero ? { key: p.hero.key, name: p.hero.name, avatar: p.hero.avatar } : null,
                heroes: p.heroes ? p.heroes.map(h => h && h.data ? { key: h.data.key, name: h.data.name, avatar: h.data.avatar } : null) : null,
                isDualHeroMode: p.isDualHeroMode || false,
                stats: {
                    kills: p.killCount || 0,
                    damageDealt: p.damageDealt || 0,
                    cardsUsed: p.cardsUsedThisTurn || 0,
                    cardsDrawn: 0,
                    healsGiven: 0
                }
            }));
            gameEndResult.players = playerResults;
            gameEndResult.gameMode = this.gameMode;
            gameEndResult.turnCount = this.turnCount;
            this.emit('game_end', gameEndResult);
            return true; // game ended
        }
        return false; // game continues
    }

    checkAndHandlePlayerDeath(player) {
        if (player.isDead) {
            const gameEndResult = this.checkGameEnd();
            if (gameEndResult) {
                this.gameState = 'ended';
                const playerResults = this.players.map(p => ({
                    id: p.id,
                    name: p.name,
                    role: p.role,
                    team: p.team,
                    isDead: p.isDead,
                    faction: p.faction,
                    hero: p.hero ? { key: p.hero.key, name: p.hero.name, avatar: p.hero.avatar } : null,
                    heroes: p.heroes ? p.heroes.map(h => h && h.data ? { key: h.data.key, name: h.data.name, avatar: h.data.avatar } : null) : null,
                    isDualHeroMode: p.isDualHeroMode || false,
                    stats: {
                        kills: p.killCount || 0,
                        damageDealt: p.damageDealt || 0,
                        cardsUsed: p.cardsUsedThisTurn || 0,
                        cardsDrawn: 0,
                        healsGiven: 0
                    }
                }));
                gameEndResult.players = playerResults;
                gameEndResult.gameMode = this.gameMode;
                gameEndResult.turnCount = this.turnCount;
                this.emit('game_end', gameEndResult);
                return true; // game ended
            }
        }
        return false; // game continues
    }

    checkGameEnd() {
        const alivePlayers = this.players.filter(p => !p.isDead);

        if (this.gameMode === GAME_MODES.IDENTITY) {
            const aliveLord = alivePlayers.find(p => p.role === 'lord');
            if (!aliveLord) {
                const aliveTraitor = alivePlayers.find(p => p.role === 'traitor');
                if (aliveTraitor && alivePlayers.length === 1) {
                    return { winner: 'traitor', reason: '内奸存活到最后获胜' };
                }
                return { winner: 'rebel', reason: '主公死亡，反贼获胜' };
            }

            const aliveRebels = alivePlayers.filter(p => p.role === 'rebel');
            const aliveTraitors = alivePlayers.filter(p => p.role === 'traitor');
            if (aliveRebels.length === 0 && aliveTraitors.length === 0) {
                return { winner: 'lord', reason: '所有反贼和内奸被消灭，主公和忠臣获胜' };
            }

            if (alivePlayers.length === 1 && alivePlayers[0].role === 'traitor') {
                return { winner: 'traitor', reason: '内奸存活到最后获胜' };
            }

            return null;
        }

        if (this.gameMode === GAME_MODES.MODE_2V2) {
            if (this.isDualHeroMode && this.dualHeroSubMode === 'an') {
                const teamsAssigned = this.players.some(p => p.team !== null);
                if (!teamsAssigned) {
                    return null;
                }
            }
            const blueAlive = alivePlayers.filter(p => p.team === 'blue');
            const redAlive = alivePlayers.filter(p => p.team === 'red');

            if (blueAlive.length === 0) {
                return { winner: 'red', reason: '红队获胜' };
            }
            if (redAlive.length === 0) {
                return { winner: 'blue', reason: '蓝队获胜' };
            }
            return null;
        }

        if (this.gameMode === GAME_MODES.FREE) {
            if (alivePlayers.length <= 1) {
                return { winner: alivePlayers[0]?.id || 'none', reason: '最后存活者获胜' };
            }
            return null;
        }

        return null;
    }

    assignTeams() {
        for (let i = 0; i < this.players.length; i++) {
            this.players[i].team = (i % 2 === 0) ? 'blue' : 'red';
            this.players[i].role = (i % 2 === 0) ? 'loyalist' : 'rebel';
        }
    }

    isTeammate(player1Id, player2Id) {
        const p1 = this.getPlayer(player1Id);
        const p2 = this.getPlayer(player2Id);
        if (!p1 || !p2) return false;

        if (this.gameMode === GAME_MODES.MODE_2V2) {
            if (!p1.team || !p2.team) return false;
            return p1.team === p2.team;
        }

        if (this.gameMode === GAME_MODES.IDENTITY) {
            if (p1.role === 'lord' || p1.role === 'loyalist') {
                return p2.role === 'lord' || p2.role === 'loyalist';
            }
            if (p1.role === 'rebel') {
                return p2.role === 'rebel';
            }
            return false;
        }

        return false;
    }

    handlePlayerDisconnect(playerId) {
        const player = this.getPlayer(playerId);
        if (!player) return;

        player.isConnected = false;

        if (player.isDead) return;

        if (this.gameState !== 'playing') return;

        const humanPlayers = this.players.filter(p => !p.wasOriginallyAI);
        const connectedHumans = humanPlayers.filter(p => p.isConnected && !p.isDead);

        if (connectedHumans.length === 0) {
            this.gameState = 'ended';
            this.log('所有玩家已断开连接，游戏结束', 'system');

            this.responseCallbacks.forEach((callback, pid) => {
                this.responseCallbacks.delete(pid);
                callback({ playerId: pid, response: 'timeout', cardId: null });
            });
            this.discardCallbacks.forEach((callback, pid) => {
                this.discardCallbacks.delete(pid);
                const timer = this.discardTimers.get(pid);
                if (timer) {
                    clearTimeout(timer);
                    this.discardTimers.delete(pid);
                }
                callback();
            });
            this.timeoutTimers.forEach((timer, pid) => {
                clearTimeout(timer);
            });
            this.timeoutTimers.clear();

            this.emit('game_end', {
                winner: 'none',
                reason: '所有玩家已断开连接',
                gameMode: this.gameMode,
                turnCount: this.turnCount,
                players: this.players.map(p => ({
                    id: p.id,
                    name: p.name,
                    role: p.role,
                    team: p.team,
                    isDead: p.isDead,
                    faction: p.faction,
                    hero: p.hero ? { key: p.hero.key, name: p.hero.name, avatar: p.hero.avatar } : null,
                    heroes: p.heroes ? p.heroes.map(h => h && h.data ? { key: h.data.key, name: h.data.name, avatar: h.data.avatar } : null) : null,
                    isDualHeroMode: p.isDualHeroMode || false
                }))
            });
            return;
        }

        player.isAI = true;
        this.log(`${this.getPlayerLogName(player)} 断开连接，由AI接管`, 'system');
        this.emit('player_disconnected', {
            playerId: player.id,
            playerName: this.getPlayerLogName(player),
            aiTakeover: true
        });

        const currentPlayer = this.getCurrentPlayer();
        if (currentPlayer && currentPlayer.id === playerId && this.phase === 'play') {
            this.log(`${this.getPlayerLogName(player)}(AI接管) 自动结束出牌阶段`, 'system');
            setTimeout(() => {
                if (this.gameState === 'ended') return;
                const cp = this.getCurrentPlayer();
                if (cp && cp.id === playerId) {
                    this.endTurn(playerId);
                }
            }, 1000);
        }

        const callback = this.responseCallbacks.get(playerId);
        if (callback) {
            this.responseCallbacks.delete(playerId);
            callback({ playerId, response: 'disconnect', cardId: null });
        }

        // 清理该玩家的所有相关回调（处理 playerId:responseType 复合键）
        for (const [key, cb] of this.responseCallbacks) {
            if (key.startsWith(playerId + ':')) {
                this.responseCallbacks.delete(key);
                cb({ playerId, response: 'disconnect', cardId: null });
            }
        }

        const discardCallback = this.discardCallbacks.get(playerId);
        if (discardCallback) {
            this.discardCallbacks.delete(playerId);
            const timer = this.discardTimers.get(playerId);
            if (timer) {
                clearTimeout(timer);
                this.discardTimers.delete(playerId);
            }
            discardCallback();
        }
    }

    handleResponse(playerId, response, cardId = null, responseType = null, extraData = null) {
        console.log(`[GameEngine] handleResponse: playerId=${playerId}, response=${response}, cardId=${cardId}, responseType=${responseType}, extraData=`, extraData);
        const resultData = { playerId, response, cardId, responseType, convertedBy: extraData?.convertedBy || null, useAs: extraData?.useAs || null, heroSlot: extraData?.heroSlot || null, targetId: extraData?.targetId || null, targetIds: extraData?.targetIds || null, extraData };

        let callback = null;
        let matchedKey = null;
        if (responseType) {
            const compoundKey = `${playerId}:${responseType}`;
            callback = this.responseCallbacks.get(compoundKey);
            if (callback) {
                this.responseCallbacks.delete(compoundKey);
                matchedKey = compoundKey;
            }
        }
        if (!callback) {
            callback = this.responseCallbacks.get(playerId);
            if (callback) {
                this.responseCallbacks.delete(playerId);
                matchedKey = playerId;
            }
        }

        // 兜底：客户端对确认型响应（use/pass/弃/摸 等）会发送 action 作为 responseType，
        // 导致与服务端用原始 responseType 注册的复合 key 不匹配。
        // 当该玩家仅存在一个挂起的回调时，按"该玩家唯一的待处理响应"匹配，保证技能可正常触发。
        if (!callback) {
            const prefix = `${playerId}:`;
            const matchingKeys = [];
            for (const key of this.responseCallbacks.keys()) {
                if (key === playerId || key.startsWith(prefix)) {
                    matchingKeys.push(key);
                }
            }
            if (matchingKeys.length === 1) {
                matchedKey = matchingKeys[0];
                callback = this.responseCallbacks.get(matchedKey);
                if (callback) {
                    this.responseCallbacks.delete(matchedKey);
                    const originalType = matchedKey.includes(':') ? matchedKey.split(':').slice(1).join(':') : null;
                    if (originalType) {
                        resultData.responseType = originalType;
                    }
                    console.log(`[GameEngine] handleResponse: fell back to single pending callback key=${matchedKey}, responseType=${resultData.responseType}`);
                }
            }
        }

        if (callback) {
            callback(resultData);
        } else {
            this.pendingResponses.push(resultData);
        }
    }

    /**
     * 检测响应是否为新协议下的"酒诗视为【酒】"虚拟牌响应。
     *
     * 新协议（2026-06 重构）：客户端不再发送 response='jiushi'，
     * 而是发送 response='jiu' 并附带 extraData:
     *   { virtual: { key, name, element? }, viaSkill: '酒诗', useAs: 'jiu' }
     *
     * 见 shared/network_protocol.js#VIRTUAL_CARDS.jiu
     */
    _isJiushiVirtualResponse(resp) {
        if (!resp) return false;
        const extra = resp.extraData || {};
        const isJiushiViaSkill = extra.viaSkill === '酒诗' || extra.viaSkill === 'jiushi';
        const isJiuVirtual = (resp.useAs === 'jiu') ||
            (extra.virtual && extra.virtual.key === 'jiu') ||
            resp.response === 'jiu';
        return isJiushiViaSkill && isJiuVirtual;
    }

    waitForResponse(playerId, responseType, timeout = TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT) {
        const player = this.getPlayer(playerId);

        if (player && player.isAI) {
            const aiResponse = this.getAIResponse(player, responseType);
            const thinkDelay = this.aiThinkDelay || 1000;
            return new Promise(resolve => {
                setTimeout(() => {
                    resolve(aiResponse);
                }, thinkDelay);
            });
        }

        return new Promise((resolve) => {
            const pending = this.pendingResponses.find(
                r => r.playerId === playerId && r.responseType === responseType
            );
            if (pending) {
                this.pendingResponses = this.pendingResponses.filter(r => r !== pending);
                resolve(pending);
                return;
            }

            this.emit('response_countdown', {
                playerId,
                responseType,
                timeout: Math.ceil(timeout / 1000),
                timestamp: Date.now()
            });

            const callbackKey = `${playerId}:${responseType}`;
            const timer = setTimeout(() => {
                this.responseCallbacks.delete(callbackKey);
                this.emit('response_timeout', {
                    playerId,
                    responseType,
                    timestamp: Date.now()
                });
                resolve({ playerId, response: 'timeout', cardId: null });
            }, timeout);

            this.responseCallbacks.set(callbackKey, (result) => {
                clearTimeout(timer);
                resolve(result);
            });
        });
    }

    waitForDiscard(playerId, excess, timeout = TIMEOUT_CONFIG.GAME_FLOW_TIMEOUTS.DISCARD) {
        return new Promise((resolve) => {
            this.discardCallbacks.set(playerId, resolve);

            const timer = setTimeout(() => {
                this.discardCallbacks.delete(playerId);
                this.discardTimers.delete(playerId);
                resolve();
            }, timeout);

            this.discardTimers.set(playerId, timer);
        });
    }

    getAIResponse(player, responseType) {
        const shaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];
        if (responseType === 'shan') {
            const shanCard = player.handCards.find(c => c.key === 'shan');
            if (shanCard) {
                return { playerId: player.id, response: 'shan', cardId: shanCard.id };
            }
            if (this.skillExecutor) {
                const convertSkills = this.skillExecutor.getConvertSkills(player);
                const longdanSkill = convertSkills.find(s => s.skillId === 'longdan');
                if (longdanSkill) {
                    const shaCard = player.handCards.find(c => shaKeys.includes(c.key));
                    if (shaCard) {
                        return { playerId: player.id, response: 'shan', cardId: shaCard.id, convertedBy: 'longdan' };
                    }
                }
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'sha') {
            const shaCard = player.handCards.find(c => shaKeys.includes(c.key));
            if (shaCard) {
                return { playerId: player.id, response: 'sha', cardId: shaCard.id };
            }
            if (this.skillExecutor) {
                const convertSkills = this.skillExecutor.getConvertSkills(player);
                const wushengSkill = convertSkills.find(s => s.skillId === 'wusheng');
                if (wushengSkill) {
                    const redCard = player.handCards.find(c => c.color === 'red');
                    if (redCard) {
                        return { playerId: player.id, response: 'sha', cardId: redCard.id, convertedBy: 'wusheng' };
                    }
                }
                const longdanSkill = convertSkills.find(s => s.skillId === 'longdan');
                if (longdanSkill) {
                    const shanCard = player.handCards.find(c => c.key === 'shan');
                    if (shanCard) {
                        return { playerId: player.id, response: 'sha', cardId: shanCard.id, convertedBy: 'longdan' };
                    }
                }
                const zhangbaSkill = convertSkills.find(s => s.skillId === 'zhangba');
                if (zhangbaSkill && player.handCards.length >= 2) {
                    const cards = player.handCards.slice(0, 2);
                    return { playerId: player.id, response: 'sha', cardIds: cards.map(c => c.id), convertedBy: 'zhangba' };
                }
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'tao') {
            const taoCard = player.handCards.find(c => c.key === 'tao');
            if (taoCard) {
                if (this._dyingPlayerId && !this.isTeammate(player.id, this._dyingPlayerId)) {
                    return { playerId: player.id, response: 'pass', cardId: null };
                }
                return { playerId: player.id, response: 'tao', cardId: taoCard.id };
            }
            const isSelf = this._dyingPlayerId === player.id;
            if (isSelf) {
                const jiuCard = player.handCards.find(c => c.key === 'jiu');
                if (jiuCard) {
                    return { playerId: player.id, response: 'use', cardId: jiuCard.id };
                }
            }
            const hasJijiu = player.hasSkill('急救');
            const currentPlayer = this.getCurrentPlayer();
            const isNotPlayerTurn = currentPlayer && currentPlayer.id !== player.id;
            if (hasJijiu && isNotPlayerTurn) {
                const redCard = player.handCards.find(c => c.color === 'red' || c.suit === 'heart' || c.suit === 'diamond');
                if (redCard) {
                    if (this._dyingPlayerId && !this.isTeammate(player.id, this._dyingPlayerId)) {
                        return { playerId: player.id, response: 'pass', cardId: null };
                    }
                    return { playerId: player.id, response: 'tao', cardId: redCard.id, convertedBy: 'jijiu', useAs: 'tao' };
                }
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'jiushi') {
            return { playerId: player.id, response: 'jiushi', cardId: null };
        }

        if (responseType === 'niepan') {
            return { playerId: player.id, response: 'niepan', cardId: null };
        }

        if (responseType === 'wuxie') {
            const wuxieCard = player.handCards.find(c => c.key === 'wuxie');
            if (wuxieCard && Math.random() > 0.5) { // 50% chance to use wuxie
                return { playerId: player.id, response: 'use', cardId: wuxieCard.id };
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'huogong_show') {
            if (player.handCards.length > 0) {
                const card = player.handCards[Math.floor(Math.random() * player.handCards.length)];
                return { playerId: player.id, response: 'huogong_show', cardId: card.id };
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'huogong_match') {
            if (player.handCards.length > 0) {
                const card = player.handCards[Math.floor(Math.random() * player.handCards.length)];
                return { playerId: player.id, response: 'huogong_match', cardId: card.id };
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'guicai') {
            const redCard = player.handCards.find(c => c.suit === 'heart' || c.suit === 'diamond');
            if (redCard) {
                return { playerId: player.id, response: 'guicai', cardId: redCard.id };
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'guidao') {
            const handBlackCard = player.handCards.find(c => c.suit === 'spade' || c.suit === 'club');
            const equipBlackCard = Object.values(player.equipments).find(e => e && (e.suit === 'spade' || e.suit === 'club'));
            const blackCard = handBlackCard || equipBlackCard;
            if (blackCard) {
                return { playerId: player.id, response: 'guidao', cardId: blackCard.id };
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'leiji') {
            return { playerId: player.id, response: 'use', cardId: null };
        }

        if (responseType === 'leiji_target') {
            const targets = this.players.filter(p => !p.isDead && p.id !== player.id);
            if (targets.length > 0) {
                const target = targets[Math.floor(Math.random() * targets.length)];
                return { playerId: player.id, response: 'leiji_target', cardId: null, targetId: target.id };
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'fangzhu_ask') {
            return { playerId: player.id, response: 'use', cardId: null };
        }

        if (responseType === 'fangzhu') {
            const targets = this.players.filter(p => !p.isDead && p.id !== player.id);
            if (targets.length > 0) {
                const allies = targets.filter(p => this.isTeammate(player.id, p.id));
                const target = allies.length > 0 ? allies[Math.floor(Math.random() * allies.length)] : targets[Math.floor(Math.random() * targets.length)];
                return { playerId: player.id, response: 'fangzhu', cardId: null, targetId: target.id };
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'guohe_select' || responseType === 'shunshou_select') {
            if (player.handCards.length > 0) {
                const card = player.handCards[Math.floor(Math.random() * player.handCards.length)];
                return { playerId: player.id, response: responseType, cardId: card.id };
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'hanbing_choice') {
            return { playerId: player.id, response: 'use', cardId: null };
        }

        if (responseType === 'ganglie_choice') {
            if (player.handCards.length >= 2) {
                return { playerId: player.id, response: 'discard', cardId: null };
            }
            return { playerId: player.id, response: 'damage', cardId: null };
        }

        if (responseType === 'ganglie_discard') {
            const cards = player.handCards.slice(0, 2);
            return { playerId: player.id, response: 'ganglie_discard', cardId: null, extraData: { cardIds: cards.map(c => c.id) } };
        }

        return { playerId: player.id, response: 'pass', cardId: null };
    }

    /**
     * P3 助手：统一"AI vs 人类响应分发"
     * AI 玩家调用 aiDecide 取决策；人类玩家 emit + waitForResponse
     * @param {object} player 玩家
     * @param {object} options { responseType, reason, sourcePlayerId, targetPlayerId, dyingPlayerId, extraEmitData, virtualOptions, aiDecide, timeoutMs, countdownMs }
     * @returns {Promise<object>} { response, cardId, cardIds?, virtual?, viaSkill?, useAs?, convertedBy?, raw }
     */
    async requestResponse(player, options = {}) {
        const {
            responseType,
            reason,
            sourcePlayerId,
            targetPlayerId,
            dyingPlayerId,
            extraEmitData = {},
            virtualOptions = null,
            aiDecide = null,
            timeoutMs = TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT,
            countdownMs = TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
        } = options;

        if (!player) {
            return { response: 'pass', cardId: null, cardIds: null, virtual: null, viaSkill: null, useAs: null, convertedBy: null, raw: null };
        }

        // AI 玩家：调用 aiDecide 取决策
        if (player.isAI && aiDecide) {
            const decision = await aiDecide();
            if (!decision) {
                return { response: 'pass', cardId: null, cardIds: null, virtual: null, viaSkill: null, useAs: null, convertedBy: null, raw: null };
            }
            if (decision.virtual) {
                return {
                    response: responseType,
                    cardId: null,
                    cardIds: null,
                    virtual: decision.virtual,
                    viaSkill: decision.viaSkill || null,
                    useAs: decision.virtual.key || null,
                    convertedBy: decision.convertedBy || null,
                    raw: decision
                };
            }
            return {
                response: responseType,
                cardId: decision.card?.id || null,
                cardIds: decision.cardIds || (decision.extraCards ? [decision.card.id, ...decision.extraCards.map(c => c.id)] : null),
                virtual: null,
                viaSkill: null,
                useAs: null,
                convertedBy: decision.convertedBy || null,
                raw: decision
            };
        }

        // 人类玩家：emit + waitForResponse
        const emitPayload = {
            playerId: player.id,
            responseType,
            reason,
            sourcePlayerId,
            targetPlayerId,
            dyingPlayerId,
            timeout: countdownMs,
            ...extraEmitData
        };
        if (virtualOptions) {
            emitPayload.virtualOptions = virtualOptions;
        }
        this.emit('response_required', emitPayload);
        const resp = await this.waitForResponse(player.id, responseType, timeoutMs);

        if (!resp || resp.response === 'pass' || resp.response === 'disconnect' || resp.response === 'timeout') {
            return {
                response: resp?.response || 'pass',
                cardId: null,
                cardIds: null,
                virtual: null,
                viaSkill: null,
                useAs: null,
                convertedBy: null,
                raw: resp
            };
        }

        // 智能检测 isVirtualUse：resp.response 不等于 responseType，且不是 'use'/'pass'
        const isVirtual = (resp.response !== responseType && resp.response !== 'use' && resp.virtual) || resp.viaSkill;
        if (isVirtual) {
            return {
                response: resp.response,
                cardId: null,
                cardIds: null,
                virtual: resp.virtual,
                viaSkill: resp.viaSkill || null,
                useAs: resp.virtual?.key || resp.useAs || null,
                convertedBy: null,
                raw: resp
            };
        }

        return {
            response: resp.response,
            cardId: resp.cardId || null,
            cardIds: resp.cardIds || null,
            virtual: null,
            viaSkill: null,
            useAs: resp.useAs || null,
            convertedBy: resp.convertedBy || null,
            raw: resp
        };
    }

    setCannotRespond(playerId, responseType) {
        if (!this.cannotRespondPlayers.has(playerId)) {
            this.cannotRespondPlayers.set(playerId, new Set());
        }
        this.cannotRespondPlayers.get(playerId).add(responseType);
        this.emit('status_changed', {
            playerId,
            type: 'cannotRespond',
            responseType,
            value: true
        });
    }

    clearCannotRespond(playerId, responseType) {
        if (this.cannotRespondPlayers.has(playerId)) {
            const set = this.cannotRespondPlayers.get(playerId);
            if (responseType) {
                set.delete(responseType);
            } else {
                set.clear();
            }
            if (set.size === 0) {
                this.cannotRespondPlayers.delete(playerId);
            }
            this.emit('status_changed', {
                playerId,
                type: 'cannotRespond',
                responseType,
                value: false
            });
        }
    }

    isCannotRespond(playerId, responseType) {
        if (this.cannotRespondPlayers.has(playerId)) {
            const set = this.cannotRespondPlayers.get(playerId);
            return set.has(responseType) || set.has('all');
        }
        return false;
    }

    setCannotPlay(playerId, cardKey) {
        if (!this.cannotPlayPlayers.has(playerId)) {
            this.cannotPlayPlayers.set(playerId, new Set());
        }
        this.cannotPlayPlayers.get(playerId).add(cardKey);
        this.emit('status_changed', {
            playerId,
            type: 'cannotPlay',
            cardKey,
            value: true
        });
    }

    clearCannotPlay(playerId, cardKey) {
        if (this.cannotPlayPlayers.has(playerId)) {
            const set = this.cannotPlayPlayers.get(playerId);
            if (cardKey) {
                set.delete(cardKey);
            } else {
                set.clear();
            }
            if (set.size === 0) {
                this.cannotPlayPlayers.delete(playerId);
            }
            this.emit('status_changed', {
                playerId,
                type: 'cannotPlay',
                cardKey,
                value: false
            });
        }
    }

    isCannotPlay(playerId, cardKey) {
        if (this.cannotPlayPlayers.has(playerId)) {
            const set = this.cannotPlayPlayers.get(playerId);
            return set.has(cardKey);
        }
        return false;
    }

    async discardCardsByIds(playerId, cardIds) {
        const player = this.getPlayer(playerId);
        if (!player) return { success: false, error: '玩家不存在' };

        if (!cardIds || !Array.isArray(cardIds) || cardIds.length === 0) {
            return { success: false, error: '无效的弃牌数据' };
        }

        const removed = player.removeCards(cardIds);
        if (!removed || removed.length === 0) {
            return { success: false, error: '没有找到要弃置的牌' };
        }
        await this.discardCards(removed, player);

        this.log(`${this.getPlayerLogName(player)} 弃置了${removed.length}张牌`, 'card', {
            playerId,
            cardCount: removed.length,
            cardIds: removed.map(c => c.id),
            cardNames: removed.map(c => c.name)
        });
        this.emit('cards_discarded', {
            playerId: player.id,
            cardIds: removed.map(c => c.id),
            cards: removed.map(c => ({ key: c.key, name: c.name, suit: c.suit, rank: c.rank }))
        });

        if (player.handCards.length === 0) {
            await this.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: removed.length });
        }

        const callback = this.discardCallbacks.get(playerId);
        if (callback) {
            this.discardCallbacks.delete(playerId);
            const timer = this.discardTimers.get(playerId);
            if (timer) clearTimeout(timer);
            this.discardTimers.delete(playerId);
            callback();
        }

        return {
            success: true,
            removed: removed.map(c => c.toJSON ? c.toJSON() : c),
            removedCount: player.handCards.length
        };
    }

    async endTurn(playerId) {
        if (this.gameState === 'ended') return { success: false, error: '游戏已结束' };

        const currentPlayer = this.getCurrentPlayer();
        if (currentPlayer.id !== playerId) {
            return { success: false, error: '不是你的回合' };
        }

        await this.triggerTiming('playAfter', { player: currentPlayer });

        const handLimit = this.getHandLimit(currentPlayer);
        const excess = currentPlayer.handCards.length - handLimit;
        const pendingDiscard = excess > 0 && !currentPlayer.isAI;

        await this.executeDiscardPhase(currentPlayer);

        return { success: true, pendingDiscard };
    }

    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    getHandLimit(player) {
        const context = { player, handLimit: player.hp };
        this.triggerTimingSync('modifyHandLimit', context);
        return Math.max(0, context.handLimit);
    }

    aiSelectDiscard(player, count) {
        const sorted = [...player.handCards].sort((a, b) => {
            const priority = { basic: 0, trick: 1, equip: 2 };
            return (priority[a.category] || 0) - (priority[b.category] || 0);
        });
        const toDiscard = sorted.slice(0, count);
        return toDiscard;
    }

    async executeEndPhase(player) {
        if (this.gameState === 'ended') return;

        if (player.isDead) {
            this.nextPlayer();
            if (this.gameState === 'ended') return;
            await this.startTurn();
            return;
        }

        this.shaCount.set(player.id, 0);
        this.shanCount.set(player.id, 0);
        this.jiuUsedPlayers.delete(player.id);
        this.ignoreArmorInDamage.clear();
        player.tianyiActive = false;
        player.tianyiWon = false;
        player.shaDisabled = false;

        for (const p of this.players) {
            p.tianyiActive = false;
            p.tianyiWon = false;
            p.shaDisabled = false;
        }

        this.phase = GAME_PHASES.END;
        this.log(`${this.getPlayerLogName(player)} 的回合结束（第${this.turnCount}轮）`, 'system', { playerId: player.id, phase: GAME_PHASES.END, turnCount: this.turnCount });
        this.emit('phase_change', { playerId: player.id, phase: GAME_PHASES.END, gameState: this.getGameState() });

        await this.triggerTiming('turnEndBefore', { player });
        await this.triggerTiming('turnEndOn', { player });
        await this.triggerTiming('turnEndAfter', { player });


        // Check if game ended during end-phase timings (e.g., a skill triggered a death)
        if (this.gameState === 'ended') return;

        this.luoyiPlayers.delete(player.id);

        this.emit('turn_end', {
            playerId: player.id,
            turnCount: this.turnCount,
            gameState: this.getGameState()
        });

        this.nextPlayer();
        if (this.gameState === 'ended') return;
        await this.startTurn();
    }

    async activateSkill(skillId, playerId, targetIds = [], additionalData = {}) {
        const player = this.getPlayer(playerId);
        if (!player) return { success: false, error: '玩家不存在' };

        if (player.isDead) {
            return { success: false, error: '玩家已死亡' };
        }

        const currentPlayer = this.getCurrentPlayer();
        if (playerId !== currentPlayer.id) {
            return { success: false, error: '不是你的回合' };
        }

        if (currentPlayer.isDead) {
            return { success: false, error: '当前回合玩家已死亡' };
        }

        // 检查是否在出牌阶段
        if (this.phase !== GAME_PHASES.PLAY) {
            return { success: false, error: '只能在出牌阶段发动技能' };
        }

        // 检查玩家是否拥有该技能
        const skill = player.skills.find(s => {
            const id = typeof s === 'string' ? s : (s.id || s.name);
            return id === skillId;
        });

        // 丈八蛇矛是武器技能，检查装备而非武将技能
        if (!skill && skillId === 'zhangba') {
            if (!player.equipments.weapon || player.equipments.weapon.key !== 'zhangba') {
                return { success: false, error: '你没有装备丈八蛇矛' };
            }
        } else if (!skill) {
            return { success: false, error: '你没有该技能' };
        }

        const limitCheck = this.checkSkillLimit(skillId, playerId);
        if (!limitCheck.allowed) {
            return { success: false, error: limitCheck.reason };
        }

        const targets = (targetIds || []).map(tid => this.getPlayer(tid)).filter(p => p);

        let result;
        if (skillId === 'zhangba') {
            result = await this.executeZhangbaSkill(player, targets, additionalData);
            if (result && result.success !== false) {
                const limitInfo = this.getSkillLimit(skillId);
                if (limitInfo) {
                    this.recordSkillUsed(playerId, skillId, limitInfo.scope);
                }
            }
        } else if (this.skillExecutor && this.skillExecutor.hasHandler(skillId)) {
            result = await this.skillExecutor.executeSkill(skillId, player, targets, { 
                source: this._lastDamageSource,
                ...additionalData 
            });
            if (result && result.success !== false) {
                const limitInfo = this.getSkillLimit(skillId);
                if (limitInfo) {
                    this.recordSkillUsed(playerId, skillId, limitInfo.scope);
                }
            }
        } else {
            result = { success: true, message: `技能 ${skillId} 被动生效` };
        }

        this.log(`${this.getPlayerLogName(player)} 发动【${skillId}】`, 'skill', {
            playerId,
            skillId,
            targetIds: targetIds || [],
            result: result || {}
        });

        this.emit('skill_activated', {
            playerId,
            skillId,
            targets: targetIds,
            result
        });

        return result;
    }

    async executeTuxi(player, targets) {
        if (targets.length === 0) return { success: false, error: '需要选择目标' };
        if (targets.length > 2) return { success: false, error: '最多选择两个目标' };

        const stolenCards = [];
        const targetNames = targets.map(t => t.name).join('、');
        
        this.emit('skill_activated', {
            playerId: player.id,
            skillId: 'tuxi',
            targets: targets.map(t => t.id),
            result: { success: true, triggered: true }
        });

        for (const target of targets) {
            if (target.handCards.length > 0) {
                const randomIndex = Math.floor(Math.random() * target.handCards.length);
                const card = target.handCards[randomIndex];
                await this.takeCardFromHand(target, card, player, { reason: 'tuxi' });
                stolenCards.push(card);
                this.log(`${this.getPlayerLogName(player)} 从${this.getPlayerLogName(target)}处获得${Utils.formatCard(card)}`, 'skill', { playerId: player.id, targetId: target.id, cardKey: card.key, skill: 'tuxi' });
            }
        }

        this.log(`${this.getPlayerLogName(player)} 发动【突袭】，目标：${targetNames}，共获得${stolenCards.length}张牌`, 'skill', { playerId: player.id, skill: 'tuxi', targetIds: targets.map(t => t.id), stolenCount: stolenCards.length });
        return { success: true, stolenCards: stolenCards.map(c => c.toJSON ? c.toJSON() : c) };
    }

    executeLuoyi(player) {
        this.luoyiPlayers.add(player.id);
        this.log(`${this.getPlayerLogName(player)} 发动【裸衣】，本回合杀和决斗伤害+1`, 'skill', { playerId: player.id, skill: 'luoyi' });
        return { success: true };
    }

    executeRende(player, targets) {
        if (targets.length !== 1) return { success: false, error: '需要选择一个目标' };

        const target = targets[0];
        const cardsToGive = player.handCards.slice(0, Math.min(2, player.handCards.length));

        this.emit('skill_activated', {
            playerId: player.id,
            skillId: 'rende',
            targets: [target.id],
            result: { success: true, triggered: true }
        });

        for (const card of cardsToGive) {
            this.giveCardFromHand(player, card, target, { reason: 'rende' });
        }

        this.log(`${this.getPlayerLogName(player)} 发动【仁德】，交给${this.getPlayerLogName(target)} ${cardsToGive.length}张牌`, 'skill', { playerId: player.id, targetId: target.id, skill: 'rende', cardCount: cardsToGive.length });
        return { success: true, givenCards: cardsToGive.map(c => c.toJSON ? c.toJSON() : c) };
    }

    async executeZhiheng(player) {
        const discardCount = player.handCards.length;
        if (discardCount === 0) return { success: false, error: '没有手牌可以制衡' };

        this.emit('skill_activated', {
            playerId: player.id,
            skillId: 'zhiheng',
            result: { success: true, triggered: true }
        });

        const discarded = [...player.handCards];
        for (const card of discarded) {
            player.removeCard(card.id);
        }
        await this.discardCards(discarded, player, 'use');

        const drawn = player.drawCards(discardCount, this.deck);
        this.log(`${this.getPlayerLogName(player)} 发动【制衡】弃置${discardCount}张牌并摸${discardCount}张牌`, 'skill', { playerId: player.id, skill: 'zhiheng', discardCount, drawCount: drawn.length });

        if (drawn.length > 0) {
            this.emit('card_transfer', {
                fromId: null,
                toId: player.id,
                cards: drawn.map(c => c.toJSON ? c.toJSON() : c),
                reason: 'zhiheng',
                timestamp: Date.now()
            });
        }

        return { success: true, discarded: discarded.map(c => c.toJSON ? c.toJSON() : c), drawnCards: drawn.map(c => c.toJSON ? c.toJSON() : c) };
    }

    async executeGanglie(player, source) {
        return await this.skillExecutor.executeGanglie(player, [source], { source });
    }

    executeWusheng(player) {
        const shaCards = player.handCards.filter(c => c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha');
        if (shaCards.length === 0) return { success: false, error: '没有杀可以当闪使用' };

        this.log(`${this.getPlayerLogName(player)} 发动【武圣】将红色牌当杀使用`, 'skill', { playerId: player.id, skill: 'wusheng' });
        return { success: true, canUse: true };
    }

    executeKongcheng(player) {
        if (player.handCards.length > 0) return { success: false, error: '手牌不为空，空城无效' };
        this.log(`${this.getPlayerLogName(player)} 发动【空城】，手牌为空时不可成为杀的目标`, 'skill', { playerId: player.id, skill: 'kongcheng' });
        return { success: true };
    }

    async executeJiuchi(player) {
        if (player.flipped) {
            return { success: false, error: '武将牌已翻面，无法发动酒诗' };
        }

        if (this.jiuUsedPlayers.get(player.id)) {
            return { success: false, error: '本回合已经使用过酒' };
        }

        player.flipped = true;
        this.jiuUsedPlayers.set(player.id, true);
        this.log(`${this.getPlayerLogName(player)} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】`, 'skill', { playerId: player.id, skill: 'jiuchi', flipped: true });
        this.emit('player_flip', { playerId: player.id, flipped: true });
        this.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jiushi',
            result: { success: true, triggered: true }
        });
        await this.triggerTiming('afterFlipOrChain', { affectedPlayerId: player.id });
        return { success: true, usedAsJiu: true };
    }

    async executeFankui(player, source) {
        return await this.skillExecutor.executeFankui(player, [source], { source });
    }

    executeJianxiong(player, source) {
        return this.skillExecutor.executeJianxiong(player, [source], { source });
    }

    async executeYiji(player, source, amount) {
        return await this.skillExecutor.executeYiji(player, [source], { source, amount });
    }

    async executeFangzhu(player, source) {
        return await this.skillExecutor.executeFangzhu(player, [source], { source });
    }

    /**
     * 按座次顺序触发技能（逆时针方向）
     * @param {string} timing - 时点名称
     * @param {object} context - 上下文对象
     * @param {string} playerIdKey - 上下文中包含玩家ID的键名（如 'source' 或 'target'）
     */
    async triggerTimingBySeatOrder(timing, context, playerIdKey = 'source') {
        this.emit('timing', { timing, ...context });
        
        const handlers = this.timingHandlers[timing];
        if (!handlers || handlers.length === 0) return;
        
        const currentPlayerIndex = this.currentPlayerIndex;
        const sourcePlayer = context[playerIdKey];
        
        const relevantHandlers = handlers.filter(h => {
            if (!h.playerId) return true;
            const player = this.players.find(p => p.id === h.playerId);
            return player && !player.isDead;
        });
        
        const sortedHandlers = [...relevantHandlers];
        sortedHandlers.sort((a, b) => {
            if (a.playerId && !b.playerId) return -1;
            if (!a.playerId && b.playerId) return 1;
            
            if (a.playerId && b.playerId) {
                const playerA = this.players.find(p => p.id === a.playerId);
                const playerB = this.players.find(p => p.id === b.playerId);
                
                if (!playerA || !playerB) return 0;
                
                const indexA = this.players.indexOf(playerA);
                const indexB = this.players.indexOf(playerB);
                
                const distA = (currentPlayerIndex - indexA + this.players.length) % this.players.length;
                const distB = (currentPlayerIndex - indexB + this.players.length) % this.players.length;
                
                return distA - distB;
            }
            
            return 0;
        });
        
        for (const handlerInfo of sortedHandlers) {
            const handler = typeof handlerInfo === 'function' ? handlerInfo : handlerInfo.handler;
            await handler.call(this, context);
            if (context && context.cancelled) break;
        }
    }
    
    registerTimingHandler(timing, handler, options = {}) {
        if (!this.timingHandlers[timing]) {
            this.timingHandlers[timing] = [];
        }
        
        const handlerInfo = {
            handler,
            sourceType: options.sourceType || 'other',
            priority: options.priority || 50,
            playerId: options.playerId || null
        };
        
        this.timingHandlers[timing].push(handlerInfo);
        
        this.timingHandlers[timing].sort((a, b) => {
            const sourceTypeOrder = { hero: 0, equip: 1, other: 2 };
            if (sourceTypeOrder[a.sourceType] !== sourceTypeOrder[b.sourceType]) {
                return sourceTypeOrder[a.sourceType] - sourceTypeOrder[b.sourceType];
            }
            
            if (a.priority !== b.priority) {
                return a.priority - b.priority;
            }
            
            return 0;
        });
    }

    triggerTimingSync(timing, context) {
        this.emit('timing', { timing, ...context });
        const handlers = this.timingHandlers[timing];
        if (!handlers || handlers.length === 0) return;
        
        // 根据上下文进行座次排序（仅针对有 playerId 的 handlers）
        const sortedHandlers = [...handlers];
        if (context && context.source) {
            const currentPlayerIndex = this.currentPlayerIndex;
            
            sortedHandlers.sort((a, b) => {
                // 优先执行有 playerId 的 handlers
                if (a.playerId && !b.playerId) return -1;
                if (!a.playerId && b.playerId) return 1;
                
                // 如果都有 playerId，按逆时针顺序排序
                if (a.playerId && b.playerId) {
                    const playerA = this.players.find(p => p.id === a.playerId);
                    const playerB = this.players.find(p => p.id === b.playerId);
                    
                    if (!playerA || !playerB) return 0;
                    
                    const indexA = this.players.indexOf(playerA);
                    const indexB = this.players.indexOf(playerB);
                    
                    // 计算到当前回合角色的逆时针距离
                    const distA = (currentPlayerIndex - indexA + this.players.length) % this.players.length;
                    const distB = (currentPlayerIndex - indexB + this.players.length) % this.players.length;
                    
                    return distA - distB;
                }
                
                return 0;
            });
        }
        
        for (const handlerInfo of sortedHandlers) {
            const handler = typeof handlerInfo === 'function' ? handlerInfo : handlerInfo.handler;
            handler.call(this, context);
            if (context && context.cancelled) break;
        }
    }

    registerTimingHandlers() {
        // 已有处理函数的时点
        this.registerTimingHandler('afterCardDiscarded', this.handleTimingAfterCardDiscarded); // 新增：牌被弃后
        this.registerTimingHandler('afterJudgeResolved', this.handleTimingAfterJudgeResolved); // 新增：判断被解决后
        this.registerTimingHandler('afterFlipOrChain', this.handleTimingAfterFlipOrChain); // 新增：翻牌或链后
        this.registerTimingHandler('afterEquipLost', this.handleTimingAfterEquipLost); // 新增：装备被丢失后
        this.registerTimingHandler('afterHandCardLost', this.handleTimingAfterHandCardLost); // 新增：手牌被丢失后
        this.registerTimingHandler('beforeTargeted', this.handleTimingBeforeTargeted); // 新增：被目标前
        this.registerTimingHandler('onTargeted', this.handleTimingOnTargeted); // 新增：被目标时
        this.registerTimingHandler('afterTargeted', this.handleTimingAfterTargeted); // 新增：被目标后  
        this.registerTimingHandler('afterTrickUsed', this.handleTimingAfterTrickUsed); // 新增：使用锦囊牌后
        this.registerTimingHandler('onUseTrick', this.handleTimingOnUseTrick); // 新增：使用锦囊牌时  
        this.registerTimingHandler('modifyDistance', this.handleTimingModifyDistance); // 新增：修改距离时
        this.registerTimingHandler('modifyAttackRange', this.handleTimingModifyAttackRange); // 新增：修改攻击范围时
        this.registerTimingHandler('modifyCardRange', this.handleTimingModifyCardRange); // 新增：修改牌范围时  
        this.registerTimingHandler('modifyShaLimit', this.handleTimingModifyShaLimit); // 新增：修改sha限制时
        this.registerTimingHandler('modifyHandLimit', this.handleTimingModifyHandLimit); // 新增：修改手牌限制时
        this.registerTimingHandler('modifyShanNeeded', this.handleTimingModifyShanNeeded); // 新增：修改shan限制时
        this.registerTimingHandler('modifyJuedouShaNeeded', this.handleTimingModifyJuedouShaNeeded); // 新增：修改决斗sha限制时
        this.registerTimingHandler('modifyDamageAmount', this.handleTimingModifyDamageAmount); // 新增：修改伤害血量时
        this.registerTimingHandler('modifyHealAmount', this.handleTimingModifyHealAmount); // 新增：修改回复血量时  
        
        // 新增：回合流程相关时点
        this.registerTimingHandler('turnStartBefore', this.handleTimingTurnStartBefore); // 新增：回合开始前
        this.registerTimingHandler('turnStartOn', this.handleTimingTurnStartOn); // 新增：回合开始时
        this.registerTimingHandler('turnStartAfter', this.handleTimingTurnStartAfter); // 新增：回合开始后
        this.registerTimingHandler('judgeBefore', this.handleTimingJudgeBefore); // 新增：判断前
        this.registerTimingHandler('judgeAfter', this.handleTimingJudgeAfter); // 新增：判断后
        // 摸牌/弃牌流程时点（8 个委托给 CardFlowSystem）
        this.registerTimingHandler('drawBefore', (ctx) => this.cardFlowSystem.handleTimingDrawBefore(ctx));
        this.registerTimingHandler('modifyDrawCount', (ctx) => this.cardFlowSystem.handleTimingModifyDrawCount(ctx));
        this.registerTimingHandler('modifyDrawSource', (ctx) => this.cardFlowSystem.handleTimingModifyDrawSource(ctx)); // 摸牌源修正
        this.registerTimingHandler('drawOn', (ctx) => this.cardFlowSystem.handleTimingDrawOn(ctx));
        this.registerTimingHandler('drawAfter', (ctx) => this.cardFlowSystem.handleTimingDrawAfter(ctx));
        this.registerTimingHandler('handCardsChanged', (ctx) => this.cardFlowSystem.handleTimingHandCardsChanged(ctx)); // 新增：手牌改变时点（draw+discard 都触发）
        this.registerTimingHandler('discardBefore', (ctx) => this.cardFlowSystem.handleTimingDiscardBefore(ctx));
        this.registerTimingHandler('discardAfter', (ctx) => this.cardFlowSystem.handleTimingDiscardAfter(ctx));

        // 摸牌阶段时点（4 个委托给 DrawPhaseSystem）
        this.registerTimingHandler('drawPhaseBegin', (ctx) => this.drawPhaseSystem.handleTimingDrawPhaseBegin(ctx));
        this.registerTimingHandler('beforeDrawPhase', (ctx) => this.drawPhaseSystem.handleTimingBeforeDrawPhase(ctx)); // 阶段绑定技能监听点（突袭/英姿/裸衣）
        this.registerTimingHandler('afterDrawPhase', (ctx) => this.drawPhaseSystem.handleTimingAfterDrawPhase(ctx));
        this.registerTimingHandler('drawPhaseEnd', (ctx) => this.drawPhaseSystem.handleTimingDrawPhaseEnd(ctx));

        this.registerTimingHandler('playBefore', this.handleTimingPlayBefore);
        this.registerTimingHandler('playAfter', this.handleTimingPlayAfter);
        this.registerTimingHandler('turnEndBefore', this.handleTimingTurnEndBefore); // 新增：回合结束前
        this.registerTimingHandler('turnEndOn', this.handleTimingTurnEndOn); // 新增：回合结束时
        this.registerTimingHandler('turnEndAfter', this.handleTimingTurnEndAfter); // 新增：回合结束后
        
        // 新增：伤害和回复相关时点
        this.registerTimingHandler('beforeDamage', this.handleTimingBeforeDamage); // 新增：伤害前
        this.registerTimingHandler('onDamage', this.handleTimingOnDamage); // 新增：伤害时
        this.registerTimingHandler('afterDamage', this.handleTimingAfterDamage); // 新增：伤害后
        this.registerTimingHandler('beforeHeal', this.handleTimingBeforeHeal); // 新增：回复前
        this.registerTimingHandler('afterHeal', this.handleTimingAfterHeal); // 新增：回复后
        this.registerTimingHandler('onDying', this.handleTimingOnDying); // 新增：死亡前
        this.registerTimingHandler('onDeath', this.handleTimingOnDeath); // 新增：死亡后
        
        // 新增：卡牌和装备相关时点
        this.registerTimingHandler('beforeUseCard', this.handleTimingBeforeUseCard); // 新增：使用牌前
        this.registerTimingHandler('afterUseCard', this.handleTimingAfterUseCard); // 新增：使用牌后
        this.registerTimingHandler('beforeEquip', this.handleTimingBeforeEquip); // 新增：装备前
        this.registerTimingHandler('afterEquip', this.handleTimingAfterEquip); // 新增：装备后
        this.registerTimingHandler('beforeGainCard', this.handleTimingBeforeGainCard); // 新增：获得牌前
        this.registerTimingHandler('afterGainCard', this.handleTimingAfterGainCard); // 新增：获得牌后
        // 杀使用时点（4 个委托给 ShaUseSystem；afterShanPlayed 保留在 GameEngine 处理雷击）
        this.registerTimingHandler('beforeShaResolve', (ctx) => this.shaUseSystem.handleTimingBeforeShaResolve(ctx));
        this.registerTimingHandler('afterShanPlayed', this.handleTimingAfterShanPlayed); // 出闪后时点（雷击）— 保留在 GameEngine
        this.registerTimingHandler('afterShaDodged', (ctx) => this.shaUseSystem.handleTimingAfterShaDodged(ctx));
        this.registerTimingHandler('beforeShaHit', (ctx) => this.shaUseSystem.handleTimingBeforeShaHit(ctx));
        this.registerTimingHandler('afterShaHit', (ctx) => this.shaUseSystem.handleTimingAfterShaHit(ctx));

        // 新增：闪响应流程 5 步时点（详见 ShanResponseSystem）
        this.registerTimingHandler('canRespondShan', this.handleTimingCanRespondShan); // 步 1：是否可响应
        this.registerTimingHandler('askingForShan', this.handleTimingAskingForShan);   // 步 2：求闪（护驾）
        this.registerTimingHandler('producingShan', this.handleTimingProducingShan);   // 步 3：出闪（八卦阵）

        // 新增：杀响应流程 5 步时点（详见 ShaResponseSystem）
        this.registerTimingHandler('canRespondSha', this.handleTimingCanRespondSha);    // 步 1：是否可响应
        this.registerTimingHandler('askingForSha', this.handleTimingAskingForSha);      // 步 2：求杀（激将）
        this.registerTimingHandler('producingSha', this.handleTimingProducingSha);      // 步 3：出杀（暂无监听器）
    }

    async handleTimingAfterCardDiscarded(context) {
        const { cards, player, reason } = context;
        if (!cards || !Array.isArray(cards) || cards.length === 0) return;
        if (reason === 'use' || reason === 'play') return;

        const delayCardKeys = ['lebusishu', 'bingliang', 'shandian'];

        for (const p of this.players) {
            if (p.isDead || !p.hasSkill('落英') || p.id === player?.id) continue;

            const clubCards = cards.filter(card => {
                if (card.suit !== 'club') return false;
                if (delayCardKeys.includes(card.key)) return false;
                return true;
            });
            if (clubCards.length === 0) continue;

            const useLuoying = await this.skillExecutor.askSkillUse(player, {
                responseType: 'luoying',
                skillName: '落英',
                reason: `是否发动【落英】获得之？`
            });

            if (useLuoying) {
                this.checkAndRevealForSkill(p, '落英');
                for (const card of clubCards) {
                    const foundCard = this.deck.discardPile.find(c => c.id === card.id);
                    if (foundCard) {
                        this.deck.discardPile = this.deck.discardPile.filter(c => c.id !== card.id);
                        p.handCards.push(foundCard);
                        this.log(`${this.getPlayerLogName(p)} 发动【落英】，获得${player ? this.getPlayerLogName(player) : '弃牌堆'}的梅花牌`, 'skill', {
                            playerId: p.id,
                            skill: '落英',
                            card: foundCard.toJSON ? foundCard.toJSON() : foundCard
                        });
                    }
                }

                this.emit('skill_activated', {
                    playerId: p.id,
                    skillId: 'luoying',
                    result: { success: true, triggered: true, acquiredCards: clubCards.map(c => ({ ...c })) }
                });

                if (clubCards.length > 0) {
                    this.emit('card_transfer', {
                        fromId: player?.id || null,
                        toId: p.id,
                        cards: clubCards.map(c => c.toJSON ? c.toJSON() : c),
                        reason: 'luoying',
                        timestamp: Date.now()
                    });
                }
            }
        }
    }

    async handleTimingAfterJudgeResolved(context) {
        const { judgeCard, resultCard, player, takenByTiandu } = context;

        if (!takenByTiandu && player.hasSkill('天妒') && !player.isDead) {
            const foundCard = this.deck.discardPile.find(c => c.id === resultCard.id);
            if (foundCard) {
                const useTiandu = await this.skillExecutor.askSkillUse(player, {
                    responseType: 'tiandu',
                    skillName: '天妒',
                    reason: `判定牌为${SUIT_NAMES[resultCard.suit] || resultCard.suit}${resultCard.rank}，是否发动【天妒】获得此牌？`
                });
                if (useTiandu) {
                    this.checkAndRevealForSkill(player, '天妒');
                    this.deck.discardPile = this.deck.discardPile.filter(c => c.id !== resultCard.id);
                    player.handCards.push(foundCard);
                    this.emit('skill_activated', { playerId: player.id, skillId: 'tiandu', message: '天妒：获得判定牌' });
                    this.emit('card_transfer', {
                        fromId: null,
                        toId: player.id,
                        cards: [foundCard.toJSON ? foundCard.toJSON() : foundCard],
                        reason: 'tiandu',
                        timestamp: Date.now()
                    });
                    context.takenByTiandu = true;
                }
            }
        }

        const isBlack = resultCard.suit === 'spade' || resultCard.suit === 'club';
        if (isBlack && player.faction === 'wei') {
            for (const p of this.players) {
                if (p.isDead || !p.hasSkill('颂威') || p.id === player.id) continue;
                if (p.role !== 'lord') continue;
                const useSongwei = await this.skillExecutor.askSkillUse(player, {
                    responseType: 'songwei',
                    skillName: '颂威',
                    reason: `是否发动主公技【颂威】摸一张牌？`
                });
                if (useSongwei) {
                    this.checkAndRevealForSkill(p, '颂威');
                    const drawn = p.drawCards(1, this.deck);
                    this.log(`${this.getPlayerLogName(p)} 发动主公技【颂威】，摸一张牌`, 'skill', {
                        playerId: p.id,
                        skill: 'songwei'
                    });
                    this.emit('skill_activated', {
                        playerId: p.id,
                        skillId: 'songwei',
                        result: { success: true, triggered: true, drawnCards: drawn.map(c => c.toJSON ? c.toJSON() : c) }
                    });
                    this.emit('card_draw', {
                        playerId: p.id,
                        cards: drawn.map(c => c.toJSON ? c.toJSON() : c),
                        cardCount: drawn.length
                    });
                }
                break;
            }
        }

        if (!context.takenByTiandu) {
            await this.triggerTiming('afterCardDiscarded', { cards: [resultCard], player, reason: 'judge' });
        }
    }

    async handleTimingAfterFlipOrChain(context) {
        const { affectedPlayerId } = context;
        const affectedPlayer = this.players.find(p => p.id === affectedPlayerId);
        if (!affectedPlayer || affectedPlayer.isDead) return;

        for (const player of this.players) {
            if (player.isDead || !player.hasSkill('法恩') || player.id === affectedPlayerId) continue;

            const useFaen = await this.skillExecutor.askSkillUse(player, {
                responseType: 'faen',
                skillName: '法恩',
                reason: `${affectedPlayer.name}的武将牌被翻面或横置，是否发动【法恩】令其摸一张牌？`,
                extraEmitData: { targetId: affectedPlayerId }
            });

            if (useFaen) {
                this.checkAndRevealForSkill(player, '法恩');
                const drawn = affectedPlayer.drawCards(1, this.deck);
                this.log(`${this.getPlayerLogName(player)} 发动【法恩】，${this.getPlayerLogName(affectedPlayer)}摸一张牌`, 'skill', {
                    playerId: player.id,
                    skill: 'faen',
                    targetId: affectedPlayer.id
                });
                this.emit('skill_activated', {
                    playerId: player.id,
                    skillId: 'faen',
                    result: { success: true, triggered: true }
                });
                this.emit('card_draw', {
                    playerId: affectedPlayer.id,
                    cards: drawn.map(c => c.toJSON ? c.toJSON() : c),
                    cardCount: drawn.length
                });
            }
            break;
        }
    }

    async handleTimingAfterEquipLost(context) {
        const { playerId, slot, lostCard } = context;
        const player = this.players.find(p => p.id === playerId);
        if (!player || player.isDead) return;

        if (lostCard && lostCard.key === 'baiyin' && player.hp < player.maxHp) {
            player.hp = Math.min(player.hp + 1, player.maxHp);
            this.log(`${this.getPlayerLogName(player)} 失去【白银狮子】，回复1点体力`, 'heal', { playerId: player.id, amount: 1, currentHp: player.hp });
            this.emit('heal', { playerId: player.id, amount: 1, currentHp: player.hp, reason: 'baiyin' });
        }

        if (player.hasSkill('枭姬')) {
            const useXiaoji = await this.skillExecutor.askSkillUse(player, {
                responseType: 'xiaoji',
                skillName: '枭姬',
                reason: `是否发动【枭姬】摸两张牌？`
            });
            if (useXiaoji) {
                this.checkAndRevealForSkill(player, '枭姬');
                const drawnCards = [];
                for (let i = 0; i < 2; i++) {
                    const card = this.deck.draw();
                    if (card) {
                        drawnCards.push(card);
                        player.handCards.push(card);
                    }
                }
                this.log(`${this.getPlayerLogName(player)} 发动【枭姬】，摸2张牌`, 'skill', {
                    playerId: player.id,
                    skill: 'xiaoji'
                });
                this.emit('skill_activated', {
                    playerId: player.id,
                    skillId: 'xiaoji',
                    result: { success: true, triggered: true, drawnCards: drawnCards.map(c => c.toJSON ? c.toJSON() : c) }
                });
                this.emit('card_draw', {
                    playerId: player.id,
                    cards: drawnCards.map(c => c.toJSON ? c.toJSON() : c),
                    cardCount: drawnCards.length
                });
            }
        }
    }

    async handleTimingAfterHandCardLost(context) {
        const { playerId } = context;
        const player = this.players.find(p => p.id === playerId);
        if (!player || player.isDead) return;

        if (player.hasSkill('连营') && player.handCards.length === 0) {
            const useLianying = await this.skillExecutor.askSkillUse(player, {
                responseType: 'lianying',
                skillName: '连营',
                reason: `是否发动【连营】摸一张牌？`
            });
            if (useLianying) {
                this.checkAndRevealForSkill(player, '连营');
                const card = this.deck.draw();
                if (card) {
                    player.handCards.push(card);
                    this.log(`${this.getPlayerLogName(player)} 发动【连营】，摸一张牌`, 'skill', {
                        playerId: player.id,
                        skill: 'lianying'
                    });
                    this.emit('skill_activated', {
                        playerId: player.id,
                        skillId: 'lianying',
                        result: { success: true, triggered: true }
                    });
                    this.emit('card_draw', {
                        playerId: player.id,
                        cards: [card.toJSON ? card.toJSON() : card],
                        cardCount: 1
                    });
                }
            }
        }
    }

    async handleTimingBeforeTargeted(context) {
        const { source, target, cardKey, card } = context;
        if (!target || target.isDead) return;

        if (target.hasSkill('空城') && target.handCards.length === 0 && (cardKey === 'sha' || cardKey === 'juedou')) {
            await this.revealHiddenSkillIfNeeded(target, '空城');
            const cardName = cardKey === 'sha' ? '杀' : '决斗';
            this.log(`${this.getPlayerLogName(target)} 发动【空城】，手牌为空时不可成为【${cardName}】的目标`, 'skill', { playerId: target.id, skill: 'kongcheng' });
            this.emit('skill_activated', { playerId: target.id, skillId: 'kongcheng', message: `空城：不可被${cardName}` });
            context.cancelled = true;
            context.cancelReason = `目标空城，不可被${cardName}`;
            return;
        }

        if (target.hasSkill('谦逊') && (cardKey === 'shunshou' || cardKey === 'lebusishu')) {
            await this.revealHiddenSkillIfNeeded(target, '谦逊');
            const cardName = cardKey === 'shunshou' ? '顺手牵羊' : '乐不思蜀';
            this.log(`${this.getPlayerLogName(target)} 发动【谦逊】，不能成为${cardName}的目标`, 'skill', { playerId: target.id, skill: 'qianxun' });
            this.emit('skill_activated', { playerId: target.id, skillId: 'qianxun', message: `谦逊：不能成为${cardName}的目标` });
            context.cancelled = true;
            context.cancelReason = `目标有谦逊，不能成为${cardName}的目标`;
            return;
        }

        if (target.hasSkill('帷幕')) {
            await this.revealHiddenSkillIfNeeded(target, '帷幕');
            const isTrickCard = card?.type === 'trick' || ['guohe', 'shunshou', 'juedou', 'wuzhong', 'huogong', 'jiedao', 'nanman', 'wanjian', 'lebusishu', 'bingliang', 'shandian', 'tiesuo', 'taoyuan', 'wuxie'].includes(cardKey);
            const isBlackCard = card && (card.suit === 'spade' || card.suit === 'club');
            if (isTrickCard && isBlackCard) {
                this.log(`${this.getPlayerLogName(target)} 发动【帷幕】，不能成为黑色锦囊的目标`, 'skill', { playerId: target.id, skill: 'weimu' });
                this.emit('skill_activated', { playerId: target.id, skillId: 'weimu', message: '帷幕：不能成为黑色锦囊的目标' });
                context.cancelled = true;
                context.cancelReason = '目标有帷幕，不能成为黑色锦囊的目标';
                return;
            }
        }
    }

    async handleTimingOnTargeted(context) {
    }

    async handleTimingAfterTargeted(context) {
        const { source, target, cardKey } = context;
        if (!target || target.isDead) return;

        if (target.hasSkill('流离') && cardKey === 'sha') {
            const liuliHandCards = target.handCards || [];
            const liuliEquipCards = Object.values(target.equipments || {}).filter(e => e !== null);
            const liuliAllCards = [...liuliHandCards, ...liuliEquipCards];
            if (liuliAllCards.length === 0) return;
            const liuliTargets = this.players.filter(p =>
                !p.isDead &&
                p.id !== target.id &&
                p.id !== source.id &&
                this.isInAttackRange(target, p)
            );

            if (liuliTargets.length === 0) return;

            const liuliResp = await this.skillExecutor.askAndPick(target, {
                responseType: 'liuli',
                skillName: '流离',
                reason: `是否发动【流离】将杀转移给其他角色？`,
                extraEmitData: {
                    availableTargets: liuliTargets.map(p => ({ id: p.id, name: p.name })),
                    sourcePlayerId: source.id
                },
                pickFrom: 'target',
                aiPick: () => ({ used: true, targetId: liuliTargets[Math.floor(Math.random() * liuliTargets.length)].id })
            });

            let newTarget = null;
            let discardCard = null;

            if (liuliResp.used && liuliResp.targetId) {
                const liuliTargetIds = liuliTargets.map(p => p.id);
                if (liuliTargetIds.includes(liuliResp.targetId)) {
                    newTarget = this.getPlayer(liuliResp.targetId);
                } else {
                    this.log(`【流离】目标不在合法范围内，忽略`, 'system');
                }
                if (liuliResp.raw?.cardId) {
                    discardCard = target.handCards.find(c => c.id === liuliResp.raw.cardId);
                    if (!discardCard) {
                        discardCard = liuliEquipCards.find(c => c.id === liuliResp.raw.cardId);
                    }
                }
            }

            if (liuliResp.used && newTarget && !newTarget.isDead) {
                if (!discardCard) {
                    discardCard = liuliAllCards[Math.floor(Math.random() * liuliAllCards.length)];
                }
                if (discardCard) {
                    const isEquipCard = liuliEquipCards.includes(discardCard);
                    await this.discardCard(target, discardCard, { reason: 'liuli' });
                    this.log(`${this.getPlayerLogName(target)} 发动【流离】，弃置【${discardCard.name}】，将杀转移给 ${this.getPlayerLogName(newTarget)}`, 'skill');
                    this.emit('skill_activated', {
                        playerId: target.id,
                        skillId: 'liuli',
                        targets: [source.id, newTarget.id],
                        discardedCard: discardCard.toJSON ? discardCard.toJSON() : discardCard
                    });
                    if (!isEquipCard && target.handCards.length === 0) {
                        await this.triggerTiming('afterHandCardLost', { playerId: target.id, lostCount: 1 });
                    }
                    context.redirected = true;
                    context.newTarget = newTarget;
                }
            }
        }
    }

    async handleTimingAfterTrickUsed(context) {
        const { player, card, cardKey } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingOnUseTrick(context) {
        const { player, card, cardKey } = context;
        if (!player || player.isDead) return;

        if (player.hasSkill('集智')) {
            const isTrick = card?.type === 'trick' || ['guohe', 'shunshou', 'juedou', 'wuzhong', 'huogong', 'jiedao', 'nanman', 'wanjian', 'lebusishu', 'bingliang', 'shandian', 'tiesuo', 'taoyuan', 'wuxie'].includes(cardKey);
            if (isTrick) {
                const useJizhi = await this.skillExecutor.askSkillUse(player, {
                    responseType: 'jizhi',
                    skillName: '集智',
                    reason: `是否发动【集智】摸一张牌？`
                });
                if (useJizhi) {
                    this.checkAndRevealForSkill(player, '集智');
                    const drawnCard = this.deck.draw();
                    if (drawnCard) {
                        player.handCards.push(drawnCard);
                        this.log(`${this.getPlayerLogName(player)} 发动【集智】，摸一张牌`, 'skill', { playerId: player.id, skill: 'jizhi' });
                        this.emit('skill_activated', { playerId: player.id, skillId: 'jizhi', message: '集智：摸一张牌' });
                        this.emit('card_draw', { playerId: player.id, cards: [drawnCard.toJSON ? drawnCard.toJSON() : drawnCard], cardCount: 1 });
                    }
                }
            }
        }
    }

    handleTimingModifyDistance(context) {
        const { from, to } = context;
        if (!from || from.isDead) return;

        if (from.hasSkill('马术')) {
            context.distance -= 1;
            this.revealHiddenSkillIfNeeded(from, '马术');
        }
    }

    async handleTimingModifyAttackRange(context) {
        const { player } = context;
        if (!player || player.isDead) return;
    }

    handleTimingModifyCardRange(context) {
        const { player, cardKey, card } = context;
        if (!player || player.isDead) return;

        if (player.hasSkill('奇才')) {
            const isTrickCard = card?.type === 'trick' || ['guohe', 'shunshou', 'juedou', 'wuzhong', 'huogong', 'jiedao', 'nanman', 'wanjian', 'lebusishu', 'bingliang', 'shandian', 'tiesuo', 'taoyuan', 'wuxie'].includes(cardKey);
            if (isTrickCard) {
                context.noDistanceLimit = true;
            }
            this.revealHiddenSkillIfNeeded(player, '奇才');
        }
    }

    handleTimingModifyShaLimit(context) {
        const { player } = context;
        if (!player || player.isDead) return;

        if (player.hasSkill('咆哮')) {
            context.shaLimit = 999;
            this.revealHiddenSkillIfNeeded(player, '咆哮');
        }
        if (player.equipments.weapon && player.equipments.weapon.key === 'zhuge') {
            context.shaLimit = 999;
        }
    }

    async handleTimingPlayBefore(context) {
        const { player } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingPlayAfter(context) {
        const { player } = context;
        if (!player || player.isDead) return;

        if (player.hasSkill('精策') && !player.isDead) {
            const cardsUsedThisTurn = player.cardsUsedThisTurn || 0;
            if (cardsUsedThisTurn >= player.hp) {
                const useJingce = await this.skillExecutor.askSkillUse(player, {
                    responseType: 'jingce',
                    skillName: '精策',
                    reason: `是否发动【精策】摸两张牌？`
                });
                if (useJingce) {
                    this.checkAndRevealForSkill(player, '精策');
                    const drawn = player.drawCards(2, this.deck);
                    this.log(`${this.getPlayerLogName(player)} 发动【精策】，摸两张牌（本回合使用${cardsUsedThisTurn}张牌，体力${player.hp}）`, 'skill', {
                        playerId: player.id,
                        skill: 'jingce',
                        cardsUsed: cardsUsedThisTurn
                    });
                    this.emit('skill_activated', {
                        playerId: player.id,
                        skillId: 'jingce',
                        result: { success: true, triggered: true, drawCount: 2, drawnCards: drawn.map(c => c.toJSON ? c.toJSON() : c) }
                    });
                    this.emit('card_draw', {
                        playerId: player.id,
                        cards: drawn.map(c => c.toJSON ? c.toJSON() : c),
                        cardCount: drawn.length
                    });
                }
            }
        }
    }

    async handleTimingTurnEndBefore(context) {
        const { player } = context;
        if (!player || player.isDead) return;
        
        if (player.hasSkill('闭月')) {
            const useBiyue = await this.skillExecutor.askSkillUse(player, {
                responseType: 'biyue',
                skillName: '闭月',
                reason: '是否发动【闭月】摸一张牌？'
            });
            if (useBiyue) {
                this.checkAndRevealForSkill(player, '闭月');
                const card = this.deck.draw();
                if (card) {
                    player.handCards.push(card);
                    this.emit('skill_activated', { playerId: player.id, skillId: 'biyue', message: '闭月：摸一张牌' });
                    this.emit('card_draw', { playerId: player.id, cards: [card.toJSON ? card.toJSON() : card], cardCount: 1, gameState: this.getGameState() });
                }
            }
        }
        if (player.hasSkill('绝策')) {
            const lostCardTargets = this.players.filter(p =>
                !p.isDead && p.id !== player.id && p.lostCardsThisTurn > 0
            );
            if (lostCardTargets.length > 0) {
                const jueceResp = await this.skillExecutor.askAndPick(player, {
                    responseType: 'juece_target',
                    skillName: '绝策',
                    reason: '请选择一名本回合失去过牌的角色，发动【绝策】对其造成1点伤害',
                    extraEmitData: { availableTargets: lostCardTargets.map(p => ({ id: p.id, name: p.name })) },
                    pickFrom: 'target'
                });
                const jueceTarget = jueceResp.used && jueceResp.targetId
                    ? lostCardTargets.find(p => p.id === jueceResp.targetId)
                    : null;
                if (jueceTarget) {
                    this.log(`${this.getPlayerLogName(player)} 发动【绝策】，对${this.getPlayerLogName(jueceTarget)}造成1点伤害`, 'skill', {
                        playerId: player.id,
                        skill: 'juece',
                        targetId: jueceTarget.id
                    });
                    this.emit('skill_activated', {
                        playerId: player.id,
                        skillId: 'juece',
                        targets: [jueceTarget.id],
                        message: '绝策：造成1点伤害'
                    });
                    await this.dealDamageAsync(jueceTarget, player, 1, 'normal');
                }
            }
        }
    }

    async handleTimingTurnEndOn(context) {
        const { player } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingTurnEndAfter(context) {
        const { player } = context;
        if (!player || player.isDead) return;
    }

    // ==================== 伤害和回复相关时点处理函数 ====================
    
    async handleTimingBeforeDamage(context) {
        const { target, source, amount, type } = context;
        if (!target || target.isDead) return;
    }

    async handleTimingOnDamage(context) {
        const { target, source, amount, type } = context;
        if (!target || target.isDead) return;
    }

    async handleTimingAfterDamage(context) {
        const { target, source, amount, type } = context;
        if (!target || target.isDead) return;

        for (const skill of target.skills) {
            const skillName = typeof skill === 'string' ? skill : (skill.name || skill.id);
            const trigger = typeof skill === 'string' ? null : skill.trigger;

            if (trigger !== 'afterDamage') continue;

            switch (skillName) {
                case '反馈':
                    if (source && !source.isDead && (source.handCards.length > 0 || Object.values(source.equipments || {}).some(e => e))) {
                        const useFankui = await this.skillExecutor.askSkillUse(target, {
                            responseType: 'fankui',
                            skillName: '反馈',
                            reason: `你受到了${source.name}的伤害，是否发动【反馈】获得其一张牌？`,
                            sourcePlayerId: source.id,
                        });
                        if (useFankui) {
                            this.checkAndRevealForSkill(target, '反馈');
                            this.executeFankui(target, source);
                        }
                    }
                    break;
                case '刚烈':
                    if (source && !source.isDead) {
                        const useGanglie = await this.skillExecutor.askSkillUse(target, {
                            responseType: 'ganglie',
                            skillName: '刚烈',
                            reason: `你受到了${source.name}的伤害，是否发动【刚烈】？`,
                            sourcePlayerId: source.id,
                        });
                        if (useGanglie) {
                            this.checkAndRevealForSkill(target, '刚烈');
                            await this.executeGanglie(target, source);
                        }
                    }
                    break;
                case '奸雄':
                    if (target.lastDamageCard) {
                        const useJianxiong = await this.skillExecutor.askSkillUse(target, {
                            responseType: 'jianxiong',
                            skillName: '奸雄',
                            reason: `你受到了伤害，是否发动【奸雄】获得造成伤害的牌？`,
                            sourcePlayerId: source?.id,
                        });
                        if (useJianxiong) {
                            this.checkAndRevealForSkill(target, '奸雄');
                            this.executeJianxiong(target, source);
                        }
                    }
                    break;
                case '遗计':
                    const useYiji = await this.skillExecutor.askSkillUse(target, {
                        responseType: 'yiji',
                        skillName: '遗计',
                        reason: `你受到了伤害，是否发动【遗计】摸牌？`,
                        sourcePlayerId: source?.id,
                    });
                    if (useYiji) {
                        this.checkAndRevealForSkill(target, '遗计');
                        await this.executeYiji(target, source, amount);
                    }
                    break;
                case '放逐':
                    const useFangzhu = await this.skillExecutor.askSkillUse(target, {
                        responseType: 'fangzhu',
                        skillName: '放逐',
                        reason: `你受到了伤害，是否发动【放逐】令一名角色翻面？`,
                        sourcePlayerId: source?.id,
                    });
                    if (useFangzhu) {
                        this.checkAndRevealForSkill(target, '放逐');
                        await this.executeFangzhu(target, source);
                    }
                    break;
            }
        }

        if (target.lastDamageCard?.key === 'sha' || target.lastDamageCard?.key === 'huosha' || target.lastDamageCard?.key === 'leisha') {
            for (const p of this.players) {
                const pHandCards = p.handCards || [];
                const pEquipCards = p.equipments ? Object.values(p.equipments).filter(e => e !== null) : [];
                const pAllCards = [...pHandCards, ...pEquipCards];
                if (p.isDead || !p.hasSkill('悲歌') || pAllCards.length === 0) continue;

                const beigeResp = await this.skillExecutor.askAndPick(p, {
                    responseType: 'beige',
                    skillName: '悲歌',
                    reason: `${target.name} 受到杀伤害，是否发动【悲歌】弃置一张牌令其判定？`,
                    extraEmitData: { targetId: target.id },
                    pickFrom: 'card',
                    // 复刻 executeBeige 内部 aiChoice 策略（手牌优先/装备兜底）
                    aiPick: () => {
                        if (pHandCards.length > 0) {
                            return { used: true, cardId: pHandCards[Math.floor(Math.random() * pHandCards.length)].id };
                        }
                        return { used: true, cardId: pEquipCards[Math.floor(Math.random() * pEquipCards.length)].id };
                    }
                });

                if (beigeResp.used) {
                    await this.skillExecutor.executeSkill('beige', p, [target], { source, damage: amount, cardId: beigeResp.cardId });
                }
            }
        }

        if (target.hasSkill('酒诗') && target.flipped && !target.isDead && context.wasFlippedBeforeDamage) {
            const useJiushi = await this.skillExecutor.askSkillUse(target, {
                responseType: 'jiushi',
                skillName: '酒诗',
                reason: `是否发动【酒诗】，将武将牌翻回正面？`,
            });
            if (useJiushi) {
                this.checkAndRevealForSkill(target, '酒诗');
                target.flipped = false;
                this.log(`${this.getPlayerLogName(target)} 发动【酒诗】，受到伤害后将武将牌翻回正面`, 'skill', { playerId: target.id, skill: 'jiushi', flipped: false });
                this.emit('player_flip', { playerId: target.id, flipped: false });
                this.emit('skill_activated', { playerId: target.id, skillId: 'jiushi', message: '酒诗：翻回正面' });
                await this.triggerTiming('afterFlipOrChain', { affectedPlayerId: target.id });
            }
        }
    }

    async handleTimingBeforeHeal(context) {
        const { player, amount } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingAfterHeal(context) {
        const { player, amount } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingOnDying(context) {
        const { player, source } = context;
        if (!player) return;
    }

    async handleTimingOnDeath(context) {
        const { player, killer, allCardsToDiscard } = context;
        if (!player) return;

        for (const p of this.players) {
            if (p.isDead || !p.hasSkill('行殇') || p.id === player.id) continue;

            const useHangshang = await this.skillExecutor.askSkillUse(player, {
                responseType: 'hangshang',
                skillName: '行殇',
                reason: `是否发动【行殇】获得其所有牌？`
            });

            if (useHangshang) {
                this.checkAndRevealForSkill(p, '行殇');
                for (const item of allCardsToDiscard) {
                    p.handCards.push(item.card);
                }

                this.log(`${this.getPlayerLogName(p)} 发动【行殇】，获得 ${this.getPlayerLogName(player)} 的所有牌`, 'skill', {
                    playerId: p.id,
                    skill: 'hangshang',
                    targetId: player.id
                });

                this.emit('skill_activated', {
                    playerId: p.id,
                    skillId: 'hangshang',
                    result: { success: true, triggered: true }
                });

                this.emit('card_transfer', {
                    fromId: player.id,
                    toId: p.id,
                    cards: allCardsToDiscard.map(item => item.card.toJSON ? item.card.toJSON() : item.card),
                    reason: 'hangshang',
                    timestamp: Date.now()
                });

                allCardsToDiscard.length = 0;
            }
            break;
        }

        if (player.hasSkill('断肠') && killer && killer !== player && !killer.isDead) {
            await this.revealHiddenSkillIfNeeded(player, '断肠');
            this.log(`${this.getPlayerLogName(player)} 发动【断肠】，${this.getPlayerLogName(killer)}失去所有武将技能`, 'skill', { playerId: player.id, skill: 'duanchang' });
            this.emit('skill_activated', {
                playerId: player.id,
                skillId: 'duanchang',
                targets: [killer.id],
                message: '断肠：击杀者失去所有武将技能'
            });
            killer.skills = [];
            killer.lostAllSkills = true;
        }
    }

    // ==================== 卡牌和装备相关时点处理函数 ====================
    
    async handleTimingBeforeUseCard(context) {
        const { player, card, targets, useAs, cardKey } = context;
        if (!player || player.isDead) return;

        const currentPlayer = this.getCurrentPlayer();
        if (currentPlayer && currentPlayer.hasSkill('完杀') && player.id !== currentPlayer.id && (cardKey === 'tao' || useAs === 'tao')) {
            await this.revealHiddenSkillIfNeeded(currentPlayer, '完杀');
            if (player.hp > 0) {
                context.cancelled = true;
                context.cancelReason = '完杀生效，只有濒死角色才能使用桃';
            }
        }
    }

    async handleTimingAfterUseCard(context) {
        const { player, card, targets, useAs, result } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingBeforeEquip(context) {
        const { player, card, slot } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingAfterEquip(context) {
        const { player, card, slot } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingBeforeGainCard(context) {
        const { player, cards, source } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingAfterGainCard(context) {
        const { player, cards, source } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingAfterShanPlayed(context) {
        const { player, card } = context;
        if (!player || player.isDead) return;

        if (player.hasSkill('雷击')) {
            const useLeiji = await this.skillExecutor.askSkillUse(player, {
                responseType: 'leiji',
                skillName: '雷击',
                reason: `是否发动【雷击】？`
            });

            if (useLeiji) {
                const leijiTargets = this.players.filter(p => !p.isDead && p.id !== player.id);
                if (leijiTargets.length > 0) {
                    let leijiTarget = null;
                    if (leijiTargets.length === 1) {
                        // 单目标时直接取，保持原 UX（不弹窗）
                        leijiTarget = leijiTargets[0];
                    } else {
                        const leijiResp = await this.skillExecutor.askAndPick(player, {
                            responseType: 'leiji_target',
                            skillName: '雷击',
                            reason: '【雷击】请选择一名角色作为目标',
                            extraEmitData: { availableTargets: leijiTargets.map(p => ({ id: p.id, name: p.name })) },
                            pickFrom: 'target',
                            aiPick: () => ({ used: true, targetId: leijiTargets[Math.floor(Math.random() * leijiTargets.length)].id })
                        });
                        if (leijiResp.used && leijiResp.targetId) {
                            leijiTarget = leijiTargets.find(p => p.id === leijiResp.targetId) || null;
                        }
                    }

                    if (leijiTarget) {
                        this.log(`${this.getPlayerLogName(player)} 发动【雷击】，对${this.getPlayerLogName(leijiTarget)}进行判定`, 'skill', { playerId: player.id, skill: 'leiji' });
                        this.emit('skill_activated', { playerId: player.id, skillId: 'leiji', targets: [leijiTarget.id], message: '雷击：进行判定' });

                        const leijiJudgeCard = { name: '雷击', key: 'leiji', toJSON() { return { name: '雷击', key: 'leiji' }; } };
                        const judgeCard = await this.performJudge(player, leijiJudgeCard);
                        if (judgeCard) {
                            const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
                            const rank = judgeCard.rank || 0;
                            const isSpade2to9 = suitName === 'spade' && rank >= 2 && rank <= 9;

                            if (isSpade2to9) {
                                this.log(`判定结果为黑桃2~9，${this.getPlayerLogName(leijiTarget)} 受到2点雷电伤害！`, 'skill', { playerId: player.id, skill: 'leiji' });
                                await this.dealDamageAsync(leijiTarget, player, 2, 'thunder');
                            } else {
                                this.log(`判定结果不为黑桃2~9，雷击失败`, 'system');
                            }
                        }
                    }
                }
            }
        }
    }

    /**
     * 闪响应时点：是否可响应闪（步 1）
     * 当前唯一监听器：武将技能【铁骑】
     * - 仅当 sourcePlayer（出杀者）装备铁骑时触发
     * - 询问 sourcePlayer 是否发动铁骑
     * - 判定为红色 → 设置 context.responded = false，reason = 'tieqi'
     * - 此时点只关心"目标能否响应闪"，不关心"杀是否有效"
     */
    async handleTimingCanRespondShan(context) {
        const { player, sourcePlayer, card } = context;
        if (!sourcePlayer || sourcePlayer.isDead) return;
        if (context.responded === false) return; // 已被前面的监听器拒绝

        // 铁骑：判定红色 → 目标不可响应闪
        if (sourcePlayer.hasSkill && sourcePlayer.hasSkill('铁骑')) {
            const useTieqi = await this.skillExecutor.askSkillUse(sourcePlayer, {
                responseType: 'tieji',
                skillName: '铁骑',
                reason: `是否发动【铁骑】进行判定？若判定为红色，${player.name} 不能使用【闪】响应此${card?.name || '牌'}`,
                extraEmitData: { targetId: player.id }
            });

            if (useTieqi) {
                this.checkAndRevealForSkill(sourcePlayer, '铁骑');
                this.log(`${this.getPlayerLogName(sourcePlayer)} 发动【铁骑】`, 'skill', { playerId: sourcePlayer.id, skill: 'tieji' });
                this.emit('skill_activated', { playerId: sourcePlayer.id, skillId: 'tieji', targets: [player.id], message: '铁骑：进行判定' });

                const tieqiJudgeCard = { name: '铁骑', key: 'tieji', toJSON() { return { name: '铁骑', key: 'tieji' }; } };
                const judgeCard = await this.performJudge(sourcePlayer, tieqiJudgeCard);
                if (judgeCard) {
                    const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
                    const isRed = suitName === 'heart' || suitName === 'diamond';

                    if (isRed) {
                        context.responded = false;
                        context.reason = 'tieqi';
                        this.log(`【铁骑】判定结果为红色，${this.getPlayerLogName(player)} 不能使用【闪】！`, 'skill', { playerId: sourcePlayer.id, skill: 'tieqi' });
                    } else {
                        this.log(`【铁骑】判定结果为黑色，效果未触发`, 'system');
                    }
                }
            }
        }
    }

    /**
     * 闪响应时点：求闪（步 2）
     * 当前唯一监听器：主公技【护驾】
     * - 仅当 player 是魏势力主公时触发
     * - 依次询问其他魏势力角色是否帮忙出闪
     * - 第一个响应的角色出的闪 → 视为 player 出的虚拟闪
     */
    async handleTimingAskingForShan(context) {
        const { player, sourcePlayer, card } = context;
        if (context.responded) return; // 已有帮助者
        if (!player || player.isDead) return;

        // 仅当 player 是魏势力主公时触发护驾
        if (!player.hasSkill('护驾') || player.role !== 'lord' || player.faction !== 'wei') {
            return;
        }

        const weiHelpers = this.players.filter(p =>
            p.id !== player.id && !p.isDead && p.faction === 'wei'
        );
        if (weiHelpers.length === 0) return;

        for (const helper of weiHelpers) {
            if (context.responded) break;
            if (!helper.handCards || helper.handCards.find(c => c.key === 'shan') == null) {
                continue;
            }

            let playShan = false;
            let shanCardId = null;
            let convertedBy = null;

            if (helper.isAI) {
                const shanCard = helper.handCards.find(c => c.key === 'shan');
                let possibleCard = shanCard;
                if (!possibleCard && helper.hasSkill && helper.hasSkill('龙胆')) {
                    const shaCard = helper.handCards.find(c => ['sha', 'huosha', 'leisha', 'bing_sha'].includes(c.key));
                    if (shaCard) {
                        possibleCard = shaCard;
                        convertedBy = 'longdan';
                    }
                }
                if (possibleCard) {
                    const willHelp = helper.handCards.length > 1 || helper.hp > 1;
                    if (willHelp) {
                        playShan = true;
                        shanCardId = possibleCard.id;
                    }
                }
            } else {
                const hujiaResp = await this.skillExecutor.askAndPick(helper, {
                    responseType: 'hujia_shan',
                    skillName: '护驾',
                    reason: `${player.name} 发动主公技【护驾】，是否帮忙打出【闪】？`,
                    extraEmitData: {
                        sourcePlayerId: sourcePlayer?.id,
                        lordId: player.id
                    },
                    pickFrom: 'card',
                    aiPick: () => {
                        const shan = helper.handCards.find(c => c.key === 'shan');
                        let possible = shan;
                        if (!possible && helper.hasSkill && helper.hasSkill('龙胆')) {
                            const shaCard = helper.handCards.find(c => ['sha', 'huosha', 'leisha', 'bing_sha'].includes(c.key));
                            if (shaCard) possible = shaCard;
                        }
                        if (possible && (helper.handCards.length > 1 || helper.hp > 1)) {
                            return { used: true, cardId: possible.id };
                        }
                        return { used: false };
                    }
                });

                let shanCard = hujiaResp.cardId ? helper.handCards.find(c => c.id === hujiaResp.cardId) : null;
                if (!shanCard) shanCard = helper.handCards.find(c => c.key === 'shan');
                if (!shanCard && helper.hasSkill && helper.hasSkill('龙胆')) {
                    const longdanSha = helper.handCards.find(c => ['sha', 'huosha', 'leisha', 'bing_sha'].includes(c.key));
                    if (longdanSha) {
                        shanCard = longdanSha;
                        convertedBy = 'longdan';
                    }
                }
                if (hujiaResp.used && shanCard) {
                    playShan = true;
                    shanCardId = shanCard.id;
                }
            }

            if (playShan && shanCardId) {
                const shanCard = helper.handCards.find(c => c.id === shanCardId);
                if (!shanCard) continue;

                await this.playCardFromHand(helper, shanCard, { reason: 'play' });

                if (convertedBy === 'longdan') {
                    this.log(`${this.getPlayerLogName(helper)} 发动【龙胆】将【${shanCard.name}】当【闪】响应【护驾】`, 'skill');
                } else {
                    this.log(`${this.getPlayerLogName(helper)} 响应【护驾】打出【闪】`, 'skill', {
                        playerId: helper.id,
                        skill: 'hujia'
                    });
                }

                this.emit('skill_activated', {
                    playerId: player.id,
                    skillId: 'hujia',
                    targets: [helper.id, player.id],
                    result: { helperId: helper.id, shanCardId, convertedBy: convertedBy || undefined }
                });

                // 构造虚拟闪：归属 player（被响应者）
                const virtualShan = {
                    key: 'shan',
                    name: '闪',
                    type: 'basic',
                    _virtual: true,
                    _viaSkill: '护驾',
                    _helper: helper,
                    _convertedBy: convertedBy || undefined,
                    toJSON() {
                        return { key: 'shan', name: '闪', type: 'basic', _virtual: true, _viaSkill: '护驾', _helperId: helper.id };
                    }
                };

                context.responded = true;
                context.helper = helper;
                context.virtualShan = virtualShan;
                context.viaSkill = '护驾';
                context.convertedBy = convertedBy || undefined;
                return;
            }
        }
    }

    /**
     * 闪响应时点：出闪（步 3）
     * 当前唯一监听器：装备【八卦阵】
     * - 仅当 player 装备八卦阵时触发
     * - 询问是否发动，判定红色视为出闪
     * - 判定成功 → 视为 player 出的虚拟闪
     */
    async handleTimingProducingShan(context) {
        const { player } = context;
        if (context.responded) return;
        if (!player || player.isDead) return;

        // 仅当 player 装备八卦阵时触发
        if (!player.equipments?.armor || player.equipments.armor.key !== 'bagua') {
            return;
        }

        const useBagua = await this.skillExecutor.askSkillUse(player, {
            responseType: 'bagua',
            skillName: '八卦阵',
            reason: '是否发动【八卦阵】进行判定？若判定为红色则视为打出【闪】。'
        });

        if (!useBagua) return;

        const baguaJudgeCard = { name: '八卦阵', key: 'bagua', toJSON() { return { name: '八卦阵', key: 'bagua' }; } };
        const judgeCard = await this.performJudge(player, baguaJudgeCard);
        if (!judgeCard) return;

        const isRed = judgeCard.suit === 'heart' || judgeCard.suit === 'diamond';
        this.emit('equip_effect', { playerId: player.id, equip: '八卦阵', message: '八卦阵：进行判定' });

        if (!isRed) {
            this.log(`${this.getPlayerLogName(player)} 八卦阵判定失败，需要打出【闪】`, 'system');
            return;
        }

        this.log(`${this.getPlayerLogName(player)} 八卦阵判定成功，视为打出【闪】`, 'system');
        await this.sleep(800);

        // 构造虚拟闪：归属 player（被响应者）
        const virtualShan = {
            key: 'shan',
            name: '闪',
            type: 'basic',
            _virtual: true,
            _viaSkill: '八卦阵',
            toJSON() {
                return { key: 'shan', name: '闪', type: 'basic', _virtual: true, _viaSkill: '八卦阵' };
            }
        };

        context.responded = true;
        context.virtualShan = virtualShan;
        context.viaSkill = '八卦阵';
    }

    /**
     * 杀响应时点：是否可响应（步 1）
     * 默认放行；特定技能可挂靠此时点短路
     */
    async handleTimingCanRespondSha(context) {
        // 默认行为：可响应。子类或时点监听器可在此短路
    }

    /**
     * 杀响应时点：求杀（步 2）
     * 当前暂无被动监听器（激将现状为主动技能，保留 executeJijiang）
     * 此方法保留为扩展点，为未来被动"求杀"技能预留（如双武将激将规则改写时）
     */
    async handleTimingAskingForSha(context) {
        // 当前无监听器实现
    }

    /**
     * 杀响应时点：出杀（步 3）
     * 当前暂无监听器（无类似八卦阵的"判定出杀"机制）
     * 此方法保留为扩展点
     */
    async handleTimingProducingSha(context) {
        // 当前无监听器实现
    }

    async discardEquip(player, card, reason = 'discard') {
        const slot = Object.keys(player.equipments).find(key => player.equipments[key] && player.equipments[key].id === card.id);
        if (!slot) return false;
        player.equipments[slot] = null;
        await this.discardCards([card], player, reason);
        this.emit('equip_change', {
            playerId: player.id,
            slot,
            card: null,
            timestamp: Date.now()
        });
        await this.triggerTiming('afterEquipLost', { playerId: player.id, slot, lostCard: card });
        return true;
    }

    async recastCardAsync(player, card) {
        const playerId = player.id;
        const cardId = card.id;

        await this.triggerTiming('recast_before', { player, card });

        player.removeCard(cardId);
        await this.discardCards([card], player, 'recast');

        const drawnCard = this.deck.draw();
        if (drawnCard) {
            player.handCards.push(drawnCard);
        }

        this.log(`${this.getPlayerLogName(player)} 重铸了${Utils.formatCard(card)}，摸了一张牌`, 'card', {
            playerId,
            cardKey: card.key,
            cardName: card.name,
            cardId: card.id,
            recast: true
        });

        this.emit('card_played', {
            playerId,
            cardId,
            card: card.toJSON ? card.toJSON() : card,
            targets: [],
            actionType: 'recast',
            gameState: this.getGameState()
        });
        this.emit('card_draw', {
            playerId,
            cards: drawnCard ? [drawnCard.toJSON ? drawnCard.toJSON() : drawnCard] : [],
            cardCount: drawnCard ? 1 : 0,
            gameState: this.getGameState()
        });
        this.emit('card_use', {
            playerId,
            cardId,
            card: card.toJSON ? card.toJSON() : card,
            targets: [],
            result: { success: true, recast: true },
            gameState: this.getGameState()
        });

        await this.triggerTiming('recast_on', { player, card, drawnCards: drawnCard ? [drawnCard] : [] });
        await this.triggerTiming('recast_after', { player, card });

        const result = { success: true, result: { recast: true } };
        await this.triggerTiming('afterUseCard', { player, card, targets: [], useAs: null, result });
        return result;
    }

    async discardCards(cards, player, reason) {
        if (!cards || cards.length === 0) return;
        for (const card of cards) {
            this.deck.discard(card);
        }
        if (player && typeof player.lostCardsThisTurn !== 'undefined') {
            player.lostCardsThisTurn += cards.length;
        }
        await this.triggerTiming('afterCardDiscarded', { cards, player, reason: reason || 'discard' });
    }

    async placeCardToDeck(player, card, options = {}) {
        const { position = 'top', reason = 'placeToDeck' } = options;

        const previousCount = player.handCards.length;

        const idx = player.handCards.indexOf(card);
        if (idx > -1) {
            player.handCards.splice(idx, 1);
        } else {
            const cardById = player.handCards.find(c => c.id === (card.id || card));
            if (cardById) {
                player.handCards.splice(player.handCards.indexOf(cardById), 1);
                card = cardById;
            }
        }

        if (player.handCards.length === 0 && previousCount > 0) {
            await this.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: 1 });
        }

        if (position === 'top') {
            this.deck.cards.unshift(card);
        } else {
            this.deck.cards.push(card);
        }
        this.log(`${player.name} 将一张牌置于牌堆${position === 'top' ? '顶' : '底'}`, 'card');

        if (typeof player.lostCardsThisTurn !== 'undefined') {
            player.lostCardsThisTurn += 1;
        }

        this.emit('card_placed_to_deck', {
            playerId: player.id,
            card: card.toJSON ? card.toJSON() : card,
            position,
            reason,
            timestamp: Date.now()
        });

        return card;
    }

    /**
     * M-4 修复：discardCard 是"通用牌移动到弃牌堆"函数，不仅是弃牌。
     * 来源可以是手牌、装备区、判定区（options.from 区分）。
     * 名称保留是为了向后兼容 50+ 处调用；新代码建议使用 moveCardToDiscard 别名。
     */
    async discardCard(player, card, options = {}) {
        const { reason = 'discard', from = 'auto' } = options;

        if (!card) return null;

        let zone = from;
        if (zone === 'auto') {
            if (player.handCards && player.handCards.some(c => c.id === card.id)) {
                zone = 'hand';
            } else if (player.equipments && Object.values(player.equipments).some(e => e && e.id === card.id)) {
                zone = 'equip';
            } else if (player.judgeCards && player.judgeCards.some(c => (c.id || c.key) === (card.id || card.key))) {
                zone = 'judge';
            } else {
                zone = 'hand';
            }
        }

        if (zone === 'hand') {
            await this.discardCardFromHand(player, card, { reason });
        } else if (zone === 'equip') {
            await this.discardEquip(player, card, reason);
        } else if (zone === 'judge') {
            const idx = player.judgeCards.findIndex(c => (c.id || c.key) === (card.id || card.key));
            if (idx > -1) {
                player.judgeCards.splice(idx, 1);
                const judgeList = this.judgeCards.get(player.id) || [];
                this.judgeCards.set(player.id, judgeList.filter(c => (c.id || c.key) !== (card.id || card.key)));
                await this.discardCards([card], player, reason);
            }
        }

        return card;
    }

    // M-4 修复：discardCard 的语义化别名。语义即"把一张牌从任意区域移动到弃牌堆"。
    // 保留 discardCard 是为了不破坏 50+ 处调用；新代码建议使用此别名。
    async moveCardToDiscard(player, card, options = {}) {
        return this.discardCard(player, card, options);
    }

    async discardCardFromHand(player, cards, options = {}) {
        const { reason = 'discard' } = options;

        if (!Array.isArray(cards)) cards = [cards];

        const previousCount = player.handCards.length;

        const removed = [];
        for (const card of cards) {
            const idx = player.handCards.indexOf(card);
            if (idx > -1) {
                player.handCards.splice(idx, 1);
                removed.push(card);
            } else {
                const cardById = player.handCards.find(c => c.id === (card.id || card));
                if (cardById) {
                    player.handCards.splice(player.handCards.indexOf(cardById), 1);
                    removed.push(cardById);
                }
            }
        }

        await this.discardCards(removed, player, reason);

        if (player.handCards.length === 0 && previousCount > 0) {
            await this.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: removed.length });
        }

        this.emit('cards_discarded', {
            playerId: player.id,
            cards: removed.map(c => c.toJSON ? c.toJSON() : c),
            reason,
            count: removed.length,
            timestamp: Date.now()
        });

        return removed;
    }

    async useCardFromHand(player, card, options = {}) {
        const { reason = 'use', toDiscardPile = true } = options;

        const previousCount = player.handCards.length;

        const idx = player.handCards.indexOf(card);
        if (idx > -1) {
            player.handCards.splice(idx, 1);
        } else {
            const cardById = player.handCards.find(c => c.id === (card.id || card));
            if (cardById) {
                player.handCards.splice(player.handCards.indexOf(cardById), 1);
                card = cardById;
            }
        }

        if (toDiscardPile) {
            await this.discardCards([card], player, reason);
        }

        if (player.handCards.length === 0 && previousCount > 0) {
            await this.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: 1 });
        }

        if (typeof player.lostCardsThisTurn !== 'undefined') {
            player.lostCardsThisTurn += 1;
        }

        this.emit('card_used_from_hand', {
            playerId: player.id,
            card: card.toJSON ? card.toJSON() : card,
            reason,
            toDiscardPile,
            timestamp: Date.now()
        });

        return card;
    }
    
    async playCardFromHand(player, card, options = {}) {
        const { reason = 'play', toDiscardPile = true } = options;

        const previousCount = player.handCards.length;

        const idx = player.handCards.indexOf(card);
        if (idx > -1) {
            player.handCards.splice(idx, 1);
        } else {
            const cardById = player.handCards.find(c => c.id === (card.id || card));
            if (cardById) {
                player.handCards.splice(player.handCards.indexOf(cardById), 1);
                card = cardById;
            }
        }

        if (toDiscardPile) {
            await this.discardCards([card], player, reason);
        }

        if (player.handCards.length === 0 && previousCount > 0) {
            await this.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: 1 });
        }

        if (typeof player.lostCardsThisTurn !== 'undefined') {
            player.lostCardsThisTurn += 1;
        }

        this.emit('card_played_from_hand', {
            playerId: player.id,
            card: card.toJSON ? card.toJSON() : card,
            reason,
            toDiscardPile,
            timestamp: Date.now()
        });

        return card;
    }

    async gainCardsAsync(player, card, options = {}) {
        const { reason = 'gain' } = options;

        if (!card) return null;

        card.owner = player;
        player.handCards.push(card);

        this.emit('card_gained', {
            playerId: player.id,
            card: card.toJSON ? card.toJSON() : card,
            reason,
            timestamp: Date.now()
        });

        return card;
    }

    async giveCardFromHand(player, card, target, options = {}) {
        const { reason = 'give' } = options;

        const previousCount = player.handCards.length;

        const idx = player.handCards.indexOf(card);
        if (idx > -1) {
            player.handCards.splice(idx, 1);
        } else {
            const cardById = player.handCards.find(c => c.id === (card.id || card));
            if (cardById) {
                player.handCards.splice(player.handCards.indexOf(cardById), 1);
                card = cardById;
            }
        }

        if (player.handCards.length === 0 && previousCount > 0) {
            await this.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: 1 });
        }

        target.handCards.push(card);

        if (typeof player.lostCardsThisTurn !== 'undefined') {
            player.lostCardsThisTurn += 1;
        }

        this.emit('card_given_from_hand', {
            fromId: player.id,
            toId: target.id,
            card: card.toJSON ? card.toJSON() : card,
            reason,
            timestamp: Date.now()
        });

        return card;
    }

    async takeCardFromHand(target, card, taker, options = {}) {
        const { reason = 'take' } = options;

        const previousCount = target.handCards.length;

        const idx = target.handCards.indexOf(card);
        if (idx > -1) {
            target.handCards.splice(idx, 1);
        } else {
            const cardById = target.handCards.find(c => c.id === (card.id || card));
            if (cardById) {
                target.handCards.splice(target.handCards.indexOf(cardById), 1);
                card = cardById;
            }
        }

        if (target.handCards.length === 0 && previousCount > 0) {
            await this.triggerTiming('afterHandCardLost', { playerId: target.id, lostCount: 1 });
        }

        taker.handCards.push(card);

        if (typeof target.lostCardsThisTurn !== 'undefined') {
            target.lostCardsThisTurn += 1;
        }

        this.emit('card_taken_from_hand', {
            fromId: target.id,
            toId: taker.id,
            card: card.toJSON ? card.toJSON() : card,
            reason,
            timestamp: Date.now()
        });

        return card;
    }

    async takeCardFromEquip(target, slot, taker, options = {}) {
        const { reason = 'take' } = options;

        const equip = target.equipments[slot];
        if (!equip) return null;

        target.equipments[slot] = null;

        await this.triggerTiming('afterEquipLost', { playerId: target.id, slot, lostCard: equip });

        taker.handCards.push(equip);

        this.emit('equip_change', {
            playerId: target.id,
            slot,
            card: null,
            timestamp: Date.now()
        });

        this.emit('card_taken_from_equip', {
            fromId: target.id,
            toId: taker.id,
            card: equip.toJSON ? equip.toJSON() : equip,
            slot,
            reason,
            timestamp: Date.now()
        });

        return equip;
    }

    async takeCardFromJudge(target, card, taker, options = {}) {
        const { reason = 'take' } = options;

        const judgeList = this.judgeCards.get(target.id) || [];
        this.judgeCards.set(target.id, judgeList.filter(c => (c.id || c.key) !== (card.id || card.key)));
        target.judgeCards = target.judgeCards.filter(c => (c.id || c.key) !== (card.id || card.key));

        taker.handCards.push(card);

        this.emit('card_taken_from_judge', {
            fromId: target.id,
            toId: taker.id,
            card: card.toJSON ? card.toJSON() : card,
            reason,
            timestamp: Date.now()
        });

        return card;
    }

    async takeCardFromPlayer(target, card, taker, options = {}) {
        const handIdx = target.handCards.findIndex(c => c.id === card.id);
        if (handIdx > -1) {
            return await this.takeCardFromHand(target, card, taker, options);
        }

        const slot = Object.keys(target.equipments).find(key => target.equipments[key] && target.equipments[key].id === card.id);
        if (slot) {
            return await this.takeCardFromEquip(target, slot, taker, options);
        }

        const judgeList = this.judgeCards.get(target.id) || [];
        if (judgeList.some(c => (c.id || c.key) === (card.id || card.key))) {
            return await this.takeCardFromJudge(target, card, taker, options);
        }

        return null;
    }

    log(message, type = 'system', data = null) {
        const logEntry = {
            timestamp: Date.now(),
            message,
            type,
            data
        };
        this.gameLog.push(logEntry);
        // M-6 修复：gameLog 限长 FIFO 截断，避免长对局内存无限增长 + 序列化大对象传输
        const MAX_GAME_LOG = 200;
        if (this.gameLog.length > MAX_GAME_LOG) {
            this.gameLog.splice(0, this.gameLog.length - MAX_GAME_LOG);
        }
        console.log(`[Game ${type}]`, message);
        this.emit('game_log', { message, type, timestamp: logEntry.timestamp, data });
    }

    getGameLog() {
        return this.gameLog;
    }

    clearGameLog() {
        this.gameLog = [];
    }

    async executePindian(initiator, target, options = {}) {
        const {
            skillName = '拼点',
            initiatorPrompt = '请选择一张手牌进行拼点',
            targetPrompt = '请选择一张手牌进行拼点'
        } = options;

        if (!initiator || !target || initiator.isDead || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        if (initiator.handCards.length === 0) {
            return { success: false, error: '发起者没有手牌' };
        }

        if (target.handCards.length === 0) {
            return { success: false, error: '目标没有手牌' };
        }

        this.log(`${this.getPlayerLogName(initiator)} 对 ${this.getPlayerLogName(target)} 发起${skillName}`, 'skill', {
            playerId: initiator.id,
            targetId: target.id,
            skill: skillName.toLowerCase()
        });

        this.emit('pindian_start', {
            initiatorId: initiator.id,
            initiatorName: initiator.name,
            targetId: target.id,
            targetName: target.name,
            skillName,
            gameState: this.getGameState(),
            timestamp: Date.now()
        });

        let initiatorCard = null;
        let targetCard = null;

        if (initiator.isAI) {
            initiatorCard = this.selectPindianCardAI(initiator);
        } else {
            this.emit('response_required', {
                playerId: initiator.id,
                responseType: 'pindian_select',
                reason: initiatorPrompt,
                sourcePlayerId: target.id,
                context: { skillName, role: 'initiator' },
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const response = await this.waitForResponse(initiator.id, 'pindian_select', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            if (response.response === 'pindian_select' && response.cardId) {
                initiatorCard = initiator.handCards.find(c => c.id === response.cardId);
            }
        }

        if (!initiatorCard) {
            initiatorCard = initiator.handCards[Math.floor(Math.random() * initiator.handCards.length)];
        }

        if (target.isAI) {
            targetCard = this.selectPindianCardAI(target);
        } else {
            this.emit('response_required', {
                playerId: target.id,
                responseType: 'pindian_select',
                reason: targetPrompt,
                sourcePlayerId: initiator.id,
                context: { skillName, role: 'target' },
                timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
            });
            const response = await this.waitForResponse(target.id, 'pindian_select', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
            if (response.response === 'pindian_select' && response.cardId) {
                targetCard = target.handCards.find(c => c.id === response.cardId);
            }
        }

        if (!targetCard) {
            targetCard = target.handCards[Math.floor(Math.random() * target.handCards.length)];
        }

        const initiatorRank = this.getRankNumber(initiatorCard.rank);
        const targetRank = this.getRankNumber(targetCard.rank);

        this.emit('pindian_cards_selected', {
            initiatorId: initiator.id,
            initiatorName: initiator.name,
            targetId: target.id,
            targetName: target.name,
            initiatorCard: initiatorCard.toJSON ? initiatorCard.toJSON() : initiatorCard,
            targetCard: targetCard.toJSON ? targetCard.toJSON() : targetCard,
            initiatorRank,
            targetRank,
            skillName,
            gameState: this.getGameState(),
            timestamp: Date.now()
        });

        let winner = null;
        let isTie = false;

        if (initiatorRank > targetRank) {
            winner = initiator;
        } else if (targetRank > initiatorRank) {
            winner = target;
        } else {
            isTie = true;
        }

        await this.discardCard(initiator, initiatorCard, { reason: 'pindian' });
        await this.discardCard(target, targetCard, { reason: 'pindian' });

        this.log(`${this.getPlayerLogName(initiator)} 拼点牌：${SUIT_NAMES[initiatorCard.suit] || initiatorCard.suit}${initiatorCard.rank}（点数${initiatorRank}）`, 'battle');
        this.log(`${this.getPlayerLogName(target)} 拼点牌：${SUIT_NAMES[targetCard.suit] || targetCard.suit}${targetCard.rank}（点数${targetRank}）`, 'battle');

        if (isTie) {
            this.log(`${skillName}：双方点数相同，平局！`, 'system');
        } else if (winner === initiator) {
            this.log(`${this.getPlayerLogName(initiator)} ${skillName}胜利！`, 'skill');
        } else {
            this.log(`${this.getPlayerLogName(target)} ${skillName}胜利！`, 'skill');
        }

        this.emit('pindian_result', {
            initiatorId: initiator.id,
            initiatorName: initiator.name,
            targetId: target.id,
            targetName: target.name,
            initiatorCard: initiatorCard.toJSON ? initiatorCard.toJSON() : initiatorCard,
            targetCard: targetCard.toJSON ? targetCard.toJSON() : targetCard,
            initiatorRank,
            targetRank,
            winnerId: winner ? winner.id : null,
            winnerName: winner ? winner.name : null,
            isTie,
            skillName,
            gameState: this.getGameState(),
            timestamp: Date.now()
        });

        return {
            success: true,
            initiator,
            target,
            initiatorCard,
            targetCard,
            initiatorRank,
            targetRank,
            winner,
            isTie
        };
    }

    selectPindianCardAI(player) {
        let bestCard = player.handCards[0];
        let bestRank = this.getRankNumber(bestCard.rank);
        for (const card of player.handCards) {
            const rank = this.getRankNumber(card.rank);
            if (rank > bestRank) {
                bestRank = rank;
                bestCard = card;
            }
        }
        return bestCard;
    }

    debugSetPlayerIdentity(playerId, identity) {
        const player = this.getPlayer(playerId);
        if (!player) return { success: false, error: '玩家不存在' };

        if (player.role === 'lord') {
            player.maxHp -= 1;
            player.hp = Math.min(player.hp, player.maxHp);
        }

        player.role = identity;

        if (identity === 'lord') {
            player.maxHp += 1;
            player.hp = player.maxHp;
        }

        this.log(`[调试] ${this.getPlayerLogName(player)} 身份变更为 ${identity}`, 'system');
        return { success: true };
    }

    debugSetPlayerHero(playerId, heroKey) {
        const player = this.getPlayer(playerId);
        if (!player) return { success: false, error: '玩家不存在' };

        const heroData = HERO_DATABASE[heroKey];
        if (!heroData) return { success: false, error: '未知武将: ' + heroKey };

        const wasLord = player.role === 'lord';
        player.setHero(heroData);
        if (wasLord) {
            player.maxHp += 1;
            player.hp = player.maxHp;
        }

        this.log(`[调试] ${this.getPlayerLogName(player)} 武将变更为 ${heroData.name}`, 'system');
        return { success: true };
    }

    debugAddCardToPlayer(playerId, cardKey) {
        const player = this.getPlayer(playerId);
        if (!player) return { success: false, error: '玩家不存在' };

        const card = Deck.createCardFromKey(cardKey);
        if (!card) return { success: false, error: '未知卡牌: ' + cardKey };

        player.handCards.push(card);
        this.log(`[调试] 向 ${this.getPlayerLogName(player)} 发放了【${card.name}】`, 'system');
        return { success: true, card: card.toJSON() };
    }

    debugSetDualHero(playerId, primaryHeroKey, secondaryHeroKey, dualHeroSubMode = 'mingzhu') {
        const player = this.getPlayer(playerId);
        if (!player) return { success: false, error: '玩家不存在' };

        const primaryHero = HERO_DATABASE[primaryHeroKey];
        const secondaryHero = HERO_DATABASE[secondaryHeroKey];
        if (!primaryHero) return { success: false, error: '未知主将: ' + primaryHeroKey };
        if (!secondaryHero) return { success: false, error: '未知副将: ' + secondaryHeroKey };

        const wasLord = player.role === 'lord';
        player.setDualHeroes(primaryHero, secondaryHero, dualHeroSubMode);
        if (wasLord) {
            player.maxHp += 1;
            player.hp = player.maxHp;
        }

        this.log(`[调试] ${this.getPlayerLogName(player)} 武将变更为 ${primaryHero.name}/${secondaryHero.name}（${dualHeroSubMode === 'an' ? '暗双将' : '明双将'}）`, 'system');
        return { success: true };
    }

    debugSetPrimaryHero(playerId, heroKey) {
        const player = this.getPlayer(playerId);
        if (!player) return { success: false, error: '玩家不存在' };

        const heroData = HERO_DATABASE[heroKey];
        if (!heroData) return { success: false, error: '未知武将: ' + heroKey };

        if (!player.isDualHeroMode) {
            return this.debugSetPlayerHero(playerId, heroKey);
        }

        const secondaryHeroKey = player.heroKeys[1];
        const secondaryHero = HERO_DATABASE[secondaryHeroKey];
        if (!secondaryHero) return { success: false, error: '副将数据异常' };

        const wasLord = player.role === 'lord';
        const subMode = player.dualHeroSubMode || 'mingzhu';
        player.setDualHeroes(heroData, secondaryHero, subMode);
        if (wasLord) {
            player.maxHp += 1;
            player.hp = player.maxHp;
        }

        this.log(`[调试] ${this.getPlayerLogName(player)} 主将变更为 ${heroData.name}`, 'system');
        return { success: true };
    }

    debugSetSecondaryHero(playerId, heroKey) {
        const player = this.getPlayer(playerId);
        if (!player) return { success: false, error: '玩家不存在' };

        const heroData = HERO_DATABASE[heroKey];
        if (!heroData) return { success: false, error: '未知武将: ' + heroKey };

        if (!player.isDualHeroMode) {
            return this.debugSetPlayerHero(playerId, heroKey);
        }

        const primaryHeroKey = player.heroKeys[0];
        const primaryHero = HERO_DATABASE[primaryHeroKey];
        if (!primaryHero) return { success: false, error: '主将数据异常' };

        const wasLord = player.role === 'lord';
        const subMode = player.dualHeroSubMode || 'mingzhu';
        player.setDualHeroes(primaryHero, heroData, subMode);
        if (wasLord) {
            player.maxHp += 1;
            player.hp = player.maxHp;
        }

        this.log(`[调试] ${this.getPlayerLogName(player)} 副将变更为 ${heroData.name}`, 'system');
        return { success: true };
    }

}

