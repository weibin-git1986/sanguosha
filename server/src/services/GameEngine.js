import { Player } from '../models/Player.js';
import { Deck, Card } from '../models/Deck.js';
import { HERO_DATABASE } from '../config/heroes.js';
import { EventEmitter } from 'events';
// 第 28 批 P3.8（2026-06-14）：删除 SkillExecutor.js，SkillEffectHandler 已迁到 SkillRegistry
import { JudgeSystem } from './JudgeSystem.js';
import { TurnManager } from './TurnManager.js';
import { DamageSystem } from './DamageSystem.js';
import { ShanResponseSystem } from './ShanResponseSystem.js';
import { ShaResponseSystem } from './ShaResponseSystem.js';
import { ShaUseSystem } from './ShaUseSystem.js';
import { WuxieSystem } from './WuxieSystem.js';
import { CardFlowSystem } from './CardFlowSystem.js';
import { DrawPhaseSystem } from './DrawPhaseSystem.js';
import { FlipStateSystem } from './FlipStateSystem.js';
import { ChainStateSystem } from './ChainStateSystem.js';
import { SkillRegistry } from '../skills/SkillRegistry.js';
import { SKILL_REGISTRY_BOOTSTRAP } from '../skills/bootstrap.js';
import { Utils } from '../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { secureShuffle, secureShuffledCopy } from '../utils/SecureRandom.js';

// P1 完成版（2026-06-13）：装备技能 ID 集合
// 用于 _attachEquipmentSkill / _detachEquipmentSkill 判定是否需要挂载/卸载 skill 实例
// 与 server/src/skills/bootstrap.js 中 registerSkillClass 的 ID 一致
//
// 马匹映射（2026-06-13 修复）：
// Deck.js 中的马牌 key 是各自的名字（chitu/dawan/zixing/dilu/zhuahuang/jueying/hualiu），
// 而 SkillRegistry 中注册的是 'horseMinus' / 'horsePlus' 两个抽象技能 ID。
// _attachEquipmentSkill 通过 card.subtype 识别马匹类型，再挂载到对应的 skill 实例。
const EQUIPMENT_SKILL_KEYS = new Set([
    'zhuge',     // 诸葛连弩（武器）
    'baiyin',    // 白银狮子（防具）
    'tengjia',   // 藤甲（防具）
    'bagua',     // 八卦阵（防具）
    'fangtian',  // 方天画戟（武器）
    'zhuque',    // 朱雀羽扇（武器）
    'zhangba',   // 丈八蛇矛（武器，主动）
    'qinggang',  // 青釭剑（武器，P25 批次 1）
    'guanshi',   // 贯石斧（武器，P25 批次 2）
    'qinglong',  // 青龙偃月刀（武器，P25 批次 3）
    'hanbing',   // 寒冰剑（武器，P25 批次 2）
    'qilin',     // 麒麟弓（武器，P25 批次 2）
    'gudingdao', // 古锭刀（武器，P25 批次 1）
    'renwang',   // 仁王盾（防具，P25 批次 1）
    'horsePlus', // ＋1 马（坐骑，subtype 路由）
    'horseMinus' // -1 马（坐骑，subtype 路由）
]);

// 马匹 subtype → 抽象 skill ID 映射（P25 修复）
// Deck.js 中马牌 subtype 已是 'horsePlus' / 'horseMinus'，可直接路由
const HORSE_SUBTYPE_TO_SKILL = {
    'horsePlus': 'horsePlus',
    'horseMinus': 'horseMinus'
};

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

        // 第 28 批 P3.8（2026-06-14）：删除 skillExecutor/skillEffectHandler 字段
        // modifyDamage/canUseSkill 已迁到 SkillRegistry（统一入口）
        this.judgeSystem = new JudgeSystem(this);
        this.turnManager = new TurnManager(this);
        this.damageSystem = new DamageSystem(this);
        this.shanSystem = new ShanResponseSystem(this);
        this.shaSystem = new ShaResponseSystem(this);
        this.shaUseSystem = new ShaUseSystem(this);
        this.wuxieSystem = new WuxieSystem(this);
        this.cardFlowSystem = new CardFlowSystem(this);
        this.drawPhaseSystem = new DrawPhaseSystem(this);
        // 第 11 批（2026-06-11）：新建翻面状态系统
        // - 解决 v2 报告 56 行 P2 任务"翻面/横置/连环状态事件 — 状态联动缺失"
        // - 为定品（陈群）等使用"翻面"效果的技能提供共用入口
        // - 最小可行版：新建 FlipStateSystem + 4 接口（flipPlayerAsync/unflipPlayerAsync/toggleFlipAsync/isFlipped）
        //   + 2 个新时点（beforeFlip/afterFlip），不替换现有 14+ 处零散翻面逻辑
        this.flipStateSystem = new FlipStateSystem(this);
        // 第 19 批（2026-06-12）：新建横置状态系统（对齐 FlipStateSystem）
        // - 用户决策：翻面/横置是两种不同状态，需各自单独时点
        // - 4 个接口：chainPlayerAsync / unchainPlayerAsync / toggleChainAsync / isChained
        // - 4 个新时点：beforeChain / afterChain / beforeUnchain / afterUnchain
        // - 触发源：executeTiesuo（铁索连环）、NiepanSkill（涅盘重置）、DamageSystem（传导重置）
        // - **不**经本系统：玩家死亡清理横置（按用户规则：死亡不触发"解除横置"时点）
        this.chainStateSystem = new ChainStateSystem(this);

        // ==================== 方案 E：技能类化 ====================
        // SkillRegistry 是新技能类体系的入口
        // 流程：bootstrap() 注册技能类 → attachToPlayer() 玩家上场时挂载
        // 默认所有技能都走 SkillRegistry（新类）
        this.skillRegistry = new SkillRegistry(this);
        this.skillRegistry.bootstrap?.(SKILL_REGISTRY_BOOTSTRAP);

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

        // 方案 E：武将选好后挂载技能实例
        // 从 player.skills 中提取技能 ID（兼容单武将/双武将/暗双将）
        const skillIds = (player.skills || [])
            .map(s => (typeof s === 'string' ? s : s.id || s.skillId || null))
            .filter(Boolean);
        if (skillIds.length > 0) {
            this.skillRegistry.attachToPlayer(player, skillIds);
        }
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

        // P1 完成版（2026-06-13）：＋1/-1 马改为 dispatchTiming
        //   horsePlus（+1 马）：to = 装备者时，距离 +1（HorsePlusSkill.onModifyDistance 处理）
        //   horseMinus（-1 马）：from = 装备者时，距离 -1（HorseMinusSkill.onModifyDistance 处理）
        //   旧内联代码已删除
        // 调用方同时 dispatch from 和 to，让两个方向的坐骑技能都能被检查
        const distContext = { from, to, distance };
        this.triggerTimingSync('modifyDistance', distContext);
        // dispatchTiming 需要传入具体的 player 参数，让 SkillRegistry 找到该玩家的技能实例
        // horsePlus 仅在 to 上触发（ctx.to === player），horseMinus 仅在 from 上触发（ctx.from === player）
        // 不会造成 double counting
        this.skillRegistry?.dispatchTiming('modifyDistance', distContext, from);
        this.skillRegistry?.dispatchTiming('modifyDistance', distContext, to);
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

    // ============================================
    // 基础查询接口（2026-06-11 第 8 批补正：基础接口全集）
    // 设计原则：跨技能/跨系统复用的判定逻辑集中到 GameEngine，避免重复内联
    // 客户端对应实现：js/core/Game.js 或 js/core/Player.js 需同步
    // ============================================

    /**
     * 判断两个角色是否同一方（身份派系 + team + 兜底）
     * - identity 模式：基于 role（lord/loyalist/rebel/traitor）
     *   - lord vs loyalist → 友方
     *   - lord vs rebel/traitor → 敌对
     *   - loyalist vs lord/loyalist → 友方（主公是同阵营核心）
     *   - loyalist vs rebel/traitor → 敌对
     *   - rebel vs rebel → 友方
     *   - rebel vs lord/loyalist/traitor → 敌对
     *   - traitor → 全部视为敌对（内奸独自为战）
     * - 2v2 模式：基于 team
     * - 其他模式：id 不同即敌对
     *
     * @param {Player} player1
     * @param {Player} player2
     * @returns {boolean} 是否同一方
     */
    isAlly(player1, player2) {
        if (!player1 || !player2) return false;
        if (player1.id === player2.id) return true;  // 自己永远是自己人
        if (this.gameMode === '2v2') {
            if (!player1.team || !player2.team) return player1.id === player2.id;
            return player1.team === player2.team;
        }
        if (this.gameMode !== 'identity') {
            return player1.id === player2.id;
        }
        const role1 = player1.role;
        const role2 = player2.role;
        if (role1 === 'lord') {
            return role2 === 'lord' || role2 === 'loyalist';
        }
        if (role1 === 'loyalist') {
            return role2 === 'lord' || role2 === 'loyalist';
        }
        if (role1 === 'rebel') {
            return role2 === 'rebel';
        }
        if (role1 === 'traitor') {
            return false;  // 内奸无友方（甚至不与其他内奸结盟）
        }
        return player1.id === player2.id;
    }

    /**
     * 判断两个角色是否敌对
     * - 默认 = !isAlly
     */
    isEnemy(player1, player2) {
        return !this.isAlly(player1, player2);
    }

    /**
     * 判断一张牌是否属性伤害牌（火/雷/冰）
     * 覆盖：
     *   - card.element in ['fire', 'thunder', 'ice']
     *   - card.key in ['huosha', 'leisha', 'icesha', 'bing_sha', 'huogong']
     *   - 注：juedou（决斗）非属性伤害但会触发连环传导？不，**决斗不触发连环传导**
     *     （只有火/雷/冰/普通属性伤害才触发），这里只返回严格属性伤害
     *
     * @param {Card} card
     * @returns {boolean}
     */
    isElementDamage(card) {
        if (!card) return false;
        if (card.element && ['fire', 'thunder', 'ice', 'normal'].includes(card.element)) {
            return card.element !== 'normal';  // normal = 普通伤害
        }
        const elementKeys = ['huosha', 'leisha', 'icesha', 'bing_sha', 'huogong'];
        return elementKeys.includes(card.key);
    }

    /**
     * 判断玩家手牌中是否有可造成属性伤害的牌
     *
     * @param {Player} player
     * @returns {boolean}
     */
    hasElementDamage(player) {
        if (!player || !player.handCards) return false;
        return player.handCards.some(c => this.isElementDamage(c));
    }

    /**
     * 获取手牌中所有可作为【杀】使用的牌
     * 覆盖：
     *   - 基础杀（key === 'sha'）
     *   - 火杀（key === 'huosha'）
     *   - 雷杀（key === 'leisha'）
     *   - 冰杀（key === 'icesha' / 'bing_sha'）
     *   - 虚拟杀卡（isVirtual && isSha）
     *   - 转化杀卡（isConvertedCard && convertedTo === 'sha'）
     *   - 关键：火杀/雷杀通常 key === 'huosha'/'leisha'，但**也可能是 key === 'sha' + element === 'fire'/'thunder'**
     *     （取决于卡牌数据库的 key 命名）
     *
     * @param {Player} player
     * @returns {Card[]}
     */
    getShaCards(player) {
        if (!player || !player.handCards) return [];
        return player.handCards.filter(c => {
            if (!c) return false;
            if (c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha' || c.key === 'icesha' || c.key === 'bing_sha') {
                return true;
            }
            if (c.isVirtual && c.isSha) return true;
            if (c.isConvertedCard && c.convertedTo === 'sha') return true;
            // 兼容：c.key 是 'sha' 但 c.element 是 fire/thunder/ice
            if (c.key === 'sha' && c.element && c.element !== 'normal') return true;
            return false;
        });
    }

    /**
     * 获取玩家当前回合已出杀数
     * 用于判断 shaLimit
     */
    getCurrentShaCount(player) {
        // 优先用 shaLimit 修饰器或本地状态
        if (this.shaUsageThisTurn?.has?.(player.id)) {
            return this.shaUsageThisTurn.get(player.id);
        }
        if (this._shaUsageThisTurn instanceof Map && this._shaUsageThisTurn.has(player.id)) {
            return this._shaUsageThisTurn.get(player.id);
        }
        return 0;
    }

    /**
     * 获取玩家可以出的杀的数量
     * = max(0, getShaLimit(player) - getCurrentShaCount(player))
     */
    getAvailableShaCount(player) {
        return Math.max(0, this.getShaLimit(player) - this.getCurrentShaCount(player));
    }

    /**
     * 判断一张牌是否判定区牌（延时锦囊：乐不思蜀/闪电/兵粮寸断 等）
     * 通过 key 前缀判断（与"普通延时锦囊"匹配）
     *
     * @param {Card} card
     * @returns {boolean}
     */
    isJudgementCard(card) {
        if (!card) return false;
        if (card.type === 'delay_trick') return true;
        const judgementKeys = ['lebusishu', 'shandian', 'bingliang'];
        return judgementKeys.includes(card.key);
    }

    /**
     * 获取某玩家判定区所有牌
     * 数据来源：player.judgeCards（数组）
     *
     * @param {Player} player
     * @returns {Card[]}
     */
    getJudgementCards(player) {
        if (!player || !player.judgeCards) return [];
        return [...player.judgeCards];
    }

    /**
     * 判断某玩家判定区是否有某种判定牌
     * - 不传 key：判断判定区是否有任何牌
     * - 传 key：判断判定区是否有该 key 的牌
     *
     * @param {Player} player
     * @param {string} [key] - 可选，卡牌 key（如 'shandian'/'lebusishu'）
     * @returns {boolean}
     */
    hasJudgement(player, key = null) {
        const cards = this.getJudgementCards(player);
        if (cards.length === 0) return false;
        if (!key) return true;
        return cards.some(c => (c.key === key || c.name === key));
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

        // 第 10+11 批（2026-06-11）：出牌阶段时点（playPhaseBegin = 出牌阶段开始时，camelCase 普通阶段时点）
        // - 原名 phaseUse 有歧义（与 shared/skills.js trigger='phaseUse' UI 分类字段冲突），重命名
        // - 触发位置：executePlayPhase 开头（出牌阶段开始时一次性触发）
        // - 用途：留给"出牌阶段开始时自动触发的技能"（如集智的"出牌阶段内每用一次锦囊摸一张"前序）
        // - "出牌阶段内玩家主动发动"的技能（天义/定品/双雄/烈刃/乱击/结姻 等）应改挂 onActivateSkill 时点
        await this.triggerTiming('playPhaseBegin', { player });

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
        if (this.skillRegistry) {
            // P3.5：从 SkillRegistry 查询主动技（统一入口）
            return this.skillRegistry.getActiveSkills(player).filter(s => this.skillRegistry.canUseSkill(s.id, player) !== false);
        }
        const skills = [];
        const activeSkills = ['rende', 'zhiheng', 'tuxi', 'luoyi', 'ganglie', 'wusheng', 'jizhi', 'qingnang', 'kurou', 'guose', 'lianhuan', 'fanjian', 'lijian', 'jijiang', 'jiushi', 'luanji'];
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

        // P1 完成版（2026-06-13）：方天画戟改为 dispatchTiming
        // FangtianSkill.onSelectTargets_Filter 处理 handCards.length === 1 判定
        // 旧内联代码已删除（GameEngine.js:1354-1362）
        // 该时点是项目 P3 3.3 之前沿用的 modifier 列表模式，dispatch 接收 { player, handCards, modifiers }
        const filterCtx = { player, handCards: player.handCards, modifiers };
        this.skillRegistry?.dispatchTiming('selectTargets_filter', filterCtx, player);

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

        // P1 完成版（2026-06-13）：朱雀羽扇改为 dispatchTiming
        // ZhuqueSkill.onUseShaConvert 处理 card.key === 'sha' 路径，AI/人类分支由技能类自行处理
        // 旧内联代码已删除（GameEngine.js:1534-1556）
        // 设计：通过共享 ctx 对象让技能类修改 useAs/convertedBy/zhuqueConverted
        if (!useAs && card.key === 'sha') {
            const zhuqueCtx = {
                player,
                card,
                useAs,
                convertedBy,
                zhuqueConverted: false
            };
            await this.skillRegistry?.dispatchTiming('useShaConvert', zhuqueCtx, player);
            // 技能类若决定转化，则同步到局部变量
            if (zhuqueCtx.zhuqueConverted) {
                useAs = zhuqueCtx.useAs;
                additionalData.useAs = useAs;
                additionalData.convertedBy = zhuqueCtx.convertedBy;
                convertedBy = zhuqueCtx.convertedBy;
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
            // P1+P2 合并（2026-06-13）：zhangba 装备被替换时先卸载 skill 实例
            this._detachEquipmentSkill(player, oldEquip);
            this.log(`${this.getPlayerLogName(player)} 替换装备${Utils.formatCard(oldEquip)}为${Utils.formatCard(card)}`, 'card', { playerId: player.id, slot, oldCard: oldEquip.key, newCard: card.key });
        } else {
            this.log(`${this.getPlayerLogName(player)} 装备了${Utils.formatCard(card)}`, 'card', { playerId: player.id, slot, cardKey: card.key, cardName: card.name });
        }

        player.equipments[slot] = card;

        // P1+P2 合并（2026-06-13）：zhangba 是主动装备技能，挂载到玩家后才能被 dispatchTiming('onActivateSkill') 路由
        this._attachEquipmentSkill(player, card);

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
     * P1+P2 合并（2026-06-13）→ 装备技能完整迁移（2026-06-13 二次提交）：
     * 装备技能挂载/卸载辅助方法
     *
     * 处理所有 8 个装备技能（P1 完成版）：
     * - 主动技能（1）：zhangba（丈八蛇矛，onActivateSkill 时点）
     * - 被动技能（7）：
     *   - zhuge（诸葛连弩，modifyShaLimit 时点）
     *   - baiyin（白银狮子，afterEquipLost 时点）
     *   - horsePlus / horseMinus（＋1/-1 马，modifyDistance 时点）
     *   - tengjia（藤甲，beforeShaResolve 时点）
     *   - bagua（八卦阵，producingShan 时点）
     *   - fangtian（方天画戟，selectTargets_filter 时点）
     *   - zhuque（朱雀羽扇，useShaConvert 时点）
     *
     * 设计：
     * - _attachEquipmentSkill：装备上后挂载 skill 实例，让 dispatchTiming 能找到
     * - _detachEquipmentSkill：装备丢失后卸载 skill 实例，避免泄漏
     * - 旧 SkillExecutor.executeZhangba 已删除，新流程：GameEngine.activateSkill → onActivateSkill → ZhangbaSkill.onActivateSkill
     * - 7 个被动技能的内联代码在本批任务中替换为 dispatch（详见各时点处理器）
     */
    _attachEquipmentSkill(player, card) {
        if (!this.skillRegistry || !player || !card) return;
        // 装备技能 ID 解析（2026-06-13 P25 修复）：
        // - 武器/防具：card.key === 抽象 skill ID（zhuge/baiyin/.../qinggang/.../renwang）
        // - 马匹：card.key 是马匹名（chitu/dilujueying/hualiu/...），
        //   card.subtype 才是 'horsePlus' / 'horseMinus'，需通过 HORSE_SUBTYPE_TO_SKILL 路由
        let skillId = null;
        if (EQUIPMENT_SKILL_KEYS.has(card.key)) {
            skillId = card.key;
        } else if (card.subtype && HORSE_SUBTYPE_TO_SKILL[card.subtype]) {
            skillId = HORSE_SUBTYPE_TO_SKILL[card.subtype];
        }
        if (skillId) {
            this.skillRegistry.addSkillToPlayer(player, skillId);
        }
    }

    _detachEquipmentSkill(player, card) {
        if (!this.skillRegistry || !player || !card) return;
        let skillId = null;
        if (EQUIPMENT_SKILL_KEYS.has(card.key)) {
            skillId = card.key;
        } else if (card.subtype && HORSE_SUBTYPE_TO_SKILL[card.subtype]) {
            skillId = HORSE_SUBTYPE_TO_SKILL[card.subtype];
        }
        if (skillId) {
            this.skillRegistry.removeSkillFromPlayer(player, skillId);
        }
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

        // 第 21 批（2026-06-12）：补全 source 字段供救援判断"用桃者"是否吴势力
        const healContext = { player, target, healAmount, source: player };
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

    /**
     * ⭐ 上层"摸牌"统一入口（P5 摸牌流程统一，2026-06-11）
     *
     * 所有"技能摸牌 / 卡牌效果摸牌 / 阶段奖励摸牌"都必须走本入口，
     * 由本入口内部走 CardFlowSystem.executeDraw → 触发完整 6 个时点：
     *   drawBefore → modifyDrawCount → modifyDrawSource → drawOn → drawAfter → handCardsChanged
     *
     * 设计原则：
     * - **不**走时点的场景（保留 player.drawCards / deck.draw）：
     *   - 初始化发牌（dealInitialCards）
     *   - 调试代码（debugAddCard）
     *   - 事务回滚（useCard 异常回滚到 handCards）
     *   - 看牌/展示中间态（观星看 N 张、五谷丰登亮出 N 张）
     * - **走**时点的场景（本入口）：
     *   - 技能摸牌（制衡/英姿/闭月/遗计/集智/苦肉/精策/颂威/法恩/放逐/连营/枭姬/天义/放逐/洛神/受伤后摸牌）
     *   - 卡牌效果摸牌（无中生有/五谷丰登"亮出被拿走"）
     *   - 阶段奖励摸牌（击杀奖励/亮将奖励/烈刃奖励）
     *   - 兜底摸牌（诸葛亮连破奖励等）
     *
     * @param {Player} player 摸牌玩家
     * @param {number} count 摸牌数量
     * @param {Object} options 扩展选项（透传给 executeDraw）
     *   - phase:        'draw' | 'skill' | 'card' | 'reward' | ...
     *   - reason:       'wuzhong' | 'zhiheng' | 'yiji' | ... （仅日志标记）
     *   - skipCheck:    boolean
     *   - skipCardDrawEmit: boolean 是否跳过 emit('card_draw')（默认 false）
     * @returns {Object} { drawn, cards, source, skipped }
     */
    async drawCardsAsync(player, count, options = {}) {
        if (!player || player.isDead || count <= 0) {
            return { drawn: 0, cards: [], source: 'top', skipped: true, reason: 'invalid_input' };
        }
        if (this.gameState === 'ended') {
            return { drawn: 0, cards: [], source: 'top', skipped: true, reason: 'game_ended' };
        }

        // 委托给 CardFlowSystem.executeDraw（触发完整时点）
        const result = await this.cardFlowSystem.executeDraw(player, count, {
            phase: options.phase || 'skill',
            ...options
        });

        // 保持向后兼容：emit('card_draw') 让客户端能监听摸牌事件
        // （executeDraw 内部只触发时点，不 emit 事件；为了不破坏现有客户端代码，
        //   在这里统一补一个 emit 出口，由 options.skipCardDrawEmit 控制跳过）
        if (!options.skipCardDrawEmit && result.cards && result.cards.length > 0) {
            this.emit('card_draw', {
                playerId: player.id,
                cards: result.cards.map(c => c.toJSON ? c.toJSON() : c),
                cardCount: result.cards.length,
                source: result.source,
                phase: options.phase || 'skill',
                reason: options.reason,
                skipped: result.skipped
            });
        }

        return result;
    }

    executeJiu(player) {
        this.jiuUsedPlayers.set(player.id, true);
        this.log(`${this.getPlayerLogName(player)} 使用了【酒】，下一张杀伤害+1`, 'card', { playerId: player.id, cardKey: 'jiu' });
        return { success: true };
    }

    async executeWuzhong(player) {
        const result = await this.drawCardsAsync(player, 2, {
            phase: 'card',
            reason: 'wuzhong'
        });
        const cards = result.cards;
        this.log(`${this.getPlayerLogName(player)} 使用【无中生有】，摸${cards.length}张牌`, 'card', { playerId: player.id, cardKey: 'wuzhong', drawCount: cards.length });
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
                const oldEquip = target.equipments[slot];
                target.equipments[slot] = null;
                await this.discardCards([cardInfo.card], target);
                this.emit('equip_change', { playerId: target.id, slot, card: null, timestamp: Date.now() });
                await this.triggerTiming('afterEquipLost', { playerId: target.id, slot, lostCard: cardInfo.card });
                // P1+P2 合并（2026-06-13）：zhangba 装备被卸下时移除 skill 实例
                this._detachEquipmentSkill(target, oldEquip || cardInfo.card);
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

            // 第 24 批（2026-06-12）：无双改造
            // 改调统一查询接口 e.skillRegistry.getRequiredShaCountForJuedou(attacker, defender, card)
            // 替代原来的 triggerTimingSync('modifyJuedouShaNeeded')（0 个技能监听，无双永远不触发）
            // 见 MIGRATION_CLIENT_TODO.md:2225 P2 任务
            const needShaCount = this.skillRegistry?.getRequiredShaCountForJuedou(attacker, defender, card) || 1;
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
            // P1 完成版（2026-06-13）：藤甲（AOE 路径）改为 dispatchTiming
            // TengjiaSkill.onBeforeTargeted 处理 cardKey='nanman'/'wanjian' 路径
            await this.skillRegistry?.dispatchTiming('beforeTargeted', beforeTargetCtx, target);
            if (beforeTargetCtx.cancelled) {
                results.push({ targetId: target.id, responded: false, dodged: true, reason: beforeTargetCtx.cancelReason || '目标不可被指定' });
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
            // 第 19 批（2026-06-12）：铁索连环 toggle 横置改用 ChainStateSystem
            // 旧实现：直接 `target.chained = !target.chained` + emit('chain_change')
            //   + 仅 chained=true 时触发 afterFlipOrChain（与官方规则不符）
            // 新实现：toggleChainAsync — 自动触发 beforeChain / afterChain / beforeUnchain / afterUnchain 时点
            //   + emit('player_chain' + 旧事件向后兼容) + log 统一
            await this.chainStateSystem.toggleChainAsync(target, {
                reason: 'tiesuo',
                source: player,
                skill: 'tiesuo'
            });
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

                // 第 5 批 Step 3（2026-06-10）卡牌转移系统：走 gainCardsToHandAsync 统一入口
                await this.gainCardsToHandAsync(player, [selectedCard], {
                    reason: autoAssigned ? 'wugu_auto' : 'wugu',
                    source: 'judge'
                });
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
        // 第 5 批 Step 3（2026-06-10）卡牌转移系统：走 gainCardsToHandAsync 统一入口
        await this.gainCardsToHandAsync(player, [weapon], {
            reason: 'jiedao',
            source: 'equip',
            fromPlayer: targetA
        });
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
        // 第 20 批（2026-06-12）：GameEngine.dealDamage 同步版转发方法已完全删除
        // 删除原因：转发到 damageSystem.dealDamage（已删除），且外部 0 处调用
        throw new Error('GameEngine.dealDamage (sync) has been removed in Batch 20 (2026-06-12). Use GameEngine.dealDamageAsync instead.');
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
        // 第 20 批（2026-06-12）：GameEngine.propagateChainDamageSync 同步版转发方法已完全删除
        // 删除原因：转发到 damageSystem.propagateChainDamageSync（已删除），且外部 0 处调用
        throw new Error('GameEngine.propagateChainDamageSync has been removed in Batch 20 (2026-06-12). Use GameEngine.propagateChainDamage (async) instead.');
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

        for (const player of this.players) {
            if (target.hp > 0) break;
            if (target.isDead) break;
            if (player.isDead) continue;

            const isSelf = player.id === target.id;

            // 完杀通过统一查询接口 canRescueWithTao 生效（P5 锁定技接口替换）
            if (this.skillRegistry && !this.skillRegistry.canRescueWithTao(player, target, { isDying: true })) {
                continue;
            }

            const hasPeach = player.handCards.some(c => c.key === 'tao');
            const hasJiu = isSelf && player.handCards.some(c => c.key === 'jiu');
            const hasJiushi = isSelf && player.hasSkill('酒诗') && !player.flipped;
            const hasJijiu = player.hasSkill('急救');
            const currentPlayer = this.getCurrentPlayer();
            const isNotPlayerTurn = currentPlayer && currentPlayer.id !== player.id;
            const hasRedCard = player.handCards.some(c => c.color === 'red' || (c.suit === 'heart' || c.suit === 'diamond'));
            const niepanSkill = isSelf ? player.skills?.find(s => (s.name === '涅槃' || s.id === 'niepan')) : null;
            const hasNiepan = isSelf && niepanSkill && (niepanSkill.used || 0) < (niepanSkill.limit || 1);

            const canSave = hasPeach || hasJiu || hasJiushi || (hasJijiu && isNotPlayerTurn && hasRedCard) || hasNiepan;

            if (!canSave) continue;

            // 第 8 批（2026-06-11 重构）：濒死救援时点分发
            //   onDyingAskCard 时点：救援卡相关技能（急救/酒诗）
            //   onDyingAskSpecialty 时点：濒死特殊技能（涅槃）
            // 这两个时点**不处理**基础桃/酒（这些走 useCardFromHand 通用流程）
            // 旧实现（line 2724-2727 协议占位）作为兜底保留
            if (
                this.skillRegistry?.hasPlayerSkill(player, 'jijiu') &&
                hasJijiu && isNotPlayerTurn && hasRedCard &&
                target.hp <= 0 && !target.isDead
            ) {
                const hpBefore = target.hp;
                const dyingCtx = {
                    player,
                    currentPlayer,
                    dyingTarget: target,
                    isSelf,
                    isNotPlayerTurn
                };
                // 触发 onDyingAskCard 时点：JijiuSkill.onDyingAskCard 会被路由调用
                await this.triggerTiming('onDyingAskCard', dyingCtx);
                if (target.hp > hpBefore) {
                    // JijiuSkill 生效，跳出本 player 循环
                    continue;
                }
                // JijiuSkill 未生效（玩家取消/无红色手牌），继续走旧流程
            }

            // 酒诗 (jiushi) — 视为使用酒（onDyingAskCard 时点，2026-06-11 第 8 批补正）
            // 酒诗仅自救 + 武将牌已翻面 + 本回合未用过酒
            if (
                this.skillRegistry?.hasPlayerSkill(player, 'jiushi') &&
                isSelf && player.flipped && !this.jiuUsedPlayers.get(player.id) &&
                target.hp <= 0 && !target.isDead
            ) {
                const hpBefore = target.hp;
                const dyingCtx = {
                    player,
                    currentPlayer,
                    dyingTarget: target,
                    isSelf: true,
                    isNotPlayerTurn
                };
                await this.triggerTiming('onDyingAskCard', dyingCtx);
                if (target.hp > hpBefore) {
                    continue;
                }
            }

            // 濒死特殊技能时点分发（涅槃/未来的特殊技能）
            if (
                this.skillRegistry?.hasPlayerSkill(target, 'niepan') &&
                hasNiepan &&
                target.hp <= 0 && !target.isDead
            ) {
                const hpBefore = target.hp;
                const niepanCtx = {
                    player: target,
                    currentPlayer,
                    dyingTarget: target,
                    isSelf: true,
                    isNotPlayerTurn
                };
                await this.triggerTiming('onDyingAskSpecialty', niepanCtx);
                if (target.hp > hpBefore || target.isDead) {
                    continue;
                }
            }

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
                        const useJiushi = await this.askSkillUse(player, {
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
                        const useNiepan = await this.askSkillUse(player, {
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
        // 第 23 批（2026-06-12）：完全走 SkillRegistry（NiepanSkill 已在 afterDeath/濒死时点处理）
        // executeNiepanDying 旧实现已删除，由 NiepanSkill 在濒死时点统一处理
        if (this.skillRegistry?.hasPlayerSkill(player, 'niepan')) {
            // 触发涅槃逻辑：通过死信号触发 NiepanSkill 监听
            const ctx = { player, target, reason: 'niepan_dying' };
            await this.skillRegistry.dispatchTiming('onDeath', ctx, player);
        }
    }

    async checkAndPromptRevealHero(player, timing) {
        if (!player.isDualHeroMode || player.dualHeroSubMode !== 'an') return;
        if (player.isDead) return;

        const hiddenHeroes = player.heroes.filter(h => h.status === 'hidden');
        if (hiddenHeroes.length === 0) return;

        if (player.isAI) {
            const heroToReveal = hiddenHeroes[0];
            await this.revealHeroForPlayer(player, heroToReveal.slot, timing);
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
                await this.revealHeroForPlayer(player, heroInfo.slot, timing);
            }
        }
    }

    async revealHeroForPlayer(player, slot, reason) {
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

        // 仅在2V2模式中给首亮奖励（P5 摸牌流程统一，2026-06-11 走 executeDraw）
        if (isFirstReveal && reason !== 'death_auto' && this.gameMode === GAME_MODES.MODE_2V2) {
            await this.drawCardsAsync(player, 3, {
                phase: 'reward',
                reason: 'first_reveal'
            });
            this.log(`${logName} 首次亮将，摸3张牌`, 'skill', { playerId: player.id });
            // 注：drawCardsAsync 内部已 emit('card_draw')，不需要再补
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

        this.revealHeroForPlayer(player, skillSlot, 'skill_trigger').catch(err => {
            console.error('[revealHeroForSkill] revealHeroForPlayer 失败:', err);
        });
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
        this.revealHeroForPlayer(player, slot, reason).catch(err => {
            console.error('[revealHiddenHeroForSkill] revealHeroForPlayer 失败:', err);
        });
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
                    await this.revealHeroForPlayer(player, 'primary', 'death_auto');
                }
            }
            const hasRevealedSecondary = player.heroes.some(h => h.slot === 'secondary' && h.status === 'revealed');
            if (!hasRevealedSecondary) {
                const secondaryHero = player.heroes.find(h => h.slot === 'secondary');
                if (secondaryHero && secondaryHero.status === 'hidden') {
                    await this.revealHeroForPlayer(player, 'secondary', 'death_auto');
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

        // 第 19 批（2026-06-12）：玩家死亡清理横置 — 按用户规则**不**经 ChainStateSystem
        // 官方规则（用户 2026-06-12 提供）：
        //   "当角色死亡时，其武将牌会被移出游戏。因此，该角色身上的"横置"状态会随武将牌一同被彻底清理，
        //    不再存在于场上。"
        //   "由于"横置"本身是一种状态，而非一个主动的动作，因此不存在"角色死亡导致解除横置"
        //    从而触发"横置/重置后"相关技能（如陈群的【法恩】）的情况。"
        //   → **直接字段修改，不触发 beforeUnchain / afterUnchain 时点，不触发法恩**
        //   → 死亡本身**清理**横置状态（无时点）
        player.chained = false;
        if (this.judgeCards.has(player.id)) {
            this.judgeCards.set(player.id, this.judgeCards.get(player.id).filter(c => c.key !== 'shandian'));
        }
        player.judgeCards = player.judgeCards.filter(c => c.key !== 'shandian');

        if (killer) {
            if (!killer.killCount) killer.killCount = 0;
            killer.killCount++;
        }

        // === 处理击败奖励（P5 摸牌流程统一，2026-06-11 走 executeDraw）===
        if (killer && killer !== player && !killer.isDead) {
            // 1. 身份场击败奖励
            if (this.gameMode === GAME_MODES.IDENTITY) {
                if (player.role === 'rebel') {
                    this.log(`${this.getPlayerLogName(player)} 是反贼，${this.getPlayerLogName(killer)} 获得3张牌`, 'system');
                    await this.drawCardsAsync(killer, 3, {
                        phase: 'reward',
                        reason: 'kill_rebel'
                    });
                    // 注：drawCardsAsync 内部已 emit('card_draw')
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
                        await this.drawCardsAsync(teammate, 1, {
                            phase: 'reward',
                            reason: 'teammate_death_2v2'
                        });
                        // 注：drawCardsAsync 内部已 emit('card_draw')
                    }
                }
            }
            // 3. 混战模式击败奖励
            else if (this.gameMode === GAME_MODES.FREE) {
                this.log(`${this.getPlayerLogName(killer)} 杀死了${this.getPlayerLogName(player)}，获得1张牌`, 'system');
                await this.drawCardsAsync(killer, 1, {
                    phase: 'reward',
                    reason: 'kill_reward_free'
                });
                // 注：drawCardsAsync 内部已 emit('card_draw')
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
            if (this.skillRegistry) {
                // P3.5：从 SkillRegistry 查询转换技
                const convertSkills = this.skillRegistry.getConvertSkills(player);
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
            if (this.skillRegistry) {
                const convertSkills = this.skillRegistry.getConvertSkills(player);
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

    // ==================== P3.3 助手下放（2026-06-13，从 SkillExecutor 迁入） ====================

    /**
     * P3.3 助手：询问玩家是否发动技能
     * AI 默认发动；人类玩家通过 emit + waitForResponse 走完流程
     */
    async askSkillUse(player, { responseType, skillName, reason, sourcePlayerId, extraEmitData = {}, timeout = TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT } = {}) {
        if (!player) return false;
        if (player.isAI) {
            return true;
        }
        this.emit('response_required', {
            playerId: player.id,
            responseType,
            reason,
            sourcePlayerId,
            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
            ...extraEmitData
        });
        const resp = await this.waitForResponse(player.id, responseType, timeout);
        if (resp.response === 'use' || resp.response === responseType) {
            this.checkAndRevealForSkill(player, skillName);
            return true;
        }
        return false;
    }

    /**
     * P3.3 助手：问玩家是否发动技能 + 选 X 二合一模式
     * 统一"是否发动+选目标/选牌"弹窗（单次）
     */
    async askAndPick(player, options = {}) {
        const {
            responseType,
            skillName,
            reason,
            sourcePlayerId = null,
            extraEmitData = {},
            timeout = TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT,
            countdownMs = TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
            pickFrom = 'card',
            aiPick = null
        } = options;

        const emptyResult = () => ({ used: false, targetId: null, targetIds: null, cardId: null, cardIds: null, raw: null });

        if (!player) return emptyResult();

        // AI 玩家
        if (player.isAI) {
            if (aiPick) {
                const decision = await aiPick();
                if (!decision) return emptyResult();
                return {
                    used: decision.used !== false,
                    targetId: decision.targetId || null,
                    targetIds: decision.targetIds || null,
                    cardId: decision.cardId || null,
                    cardIds: decision.cardIds || null,
                    raw: decision
                };
            }
            // 默认 AI 智能推断
            const result = { used: true, targetId: null, targetIds: null, cardId: null, cardIds: null, raw: null };
            const availTargets = extraEmitData.availableTargets || [];
            const availCards = extraEmitData.availableCards || [];
            if (pickFrom === 'target' && availTargets.length > 0) {
                result.targetId = availTargets[0].id || availTargets[0];
            } else if (pickFrom === 'targets' && availTargets.length > 0) {
                result.targetIds = availTargets.map(t => t.id || t);
            } else if (pickFrom === 'card' && availCards.length > 0) {
                const idx = Math.floor(Math.random() * availCards.length);
                const c = availCards[idx];
                result.cardId = c.cardId || c.id || c;
            } else if (pickFrom === 'cards' && availCards.length > 0) {
                const idx = Math.floor(Math.random() * availCards.length);
                const c = availCards[idx];
                result.cardIds = [c.cardId || c.id || c];
            }
            return result;
        }

        // 人类玩家
        const emitPayload = {
            playerId: player.id,
            responseType,
            reason,
            sourcePlayerId,
            timeout: countdownMs,
            ...extraEmitData
        };
        this.emit('response_required', emitPayload);
        const resp = await this.waitForResponse(player.id, responseType, timeout);

        if (!resp || resp.response === 'pass' || resp.response === 'disconnect' || resp.response === 'timeout') {
            return { ...emptyResult(), raw: resp };
        }

        const used = resp.response === 'use' || resp.response === responseType;
        if (!used) {
            return { ...emptyResult(), raw: resp };
        }

        this.checkAndRevealForSkill(player, skillName);

        const result = { used: true, targetId: null, targetIds: null, cardId: null, cardIds: null, raw: resp };
        if (pickFrom === 'target') {
            result.targetId = resp.targetId || null;
        } else if (pickFrom === 'targets') {
            result.targetIds = resp.targetIds || (resp.targetId ? [resp.targetId] : null);
        } else if (pickFrom === 'card') {
            result.cardId = resp.cardId || null;
        } else if (pickFrom === 'cards') {
            result.cardIds = resp.cardIds || (resp.cardId ? [resp.cardId] : null);
        }
        return result;
    }

    /**
     * P3.3 助手：通用玩家选择接口（统一弹窗 + AI 兜底）
     */
    async requestPlayerChoice(player, responseType, { aiChoice, emitData = {}, parseResponse, timeout, fallbackOnTimeout = true } = {}) {
        if (player.isAI) {
            return await (aiChoice ? aiChoice() : null);
        }

        this.emit('response_required', {
            playerId: player.id,
            responseType,
            timeout: timeout || TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
            gameState: this.getGameState(player.id),
            ...emitData
        });

        const resp = await this.waitForResponse(
            player.id,
            responseType,
            timeout || TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT
        );

        if (resp.response === 'disconnect') {
            return fallbackOnTimeout && aiChoice ? await aiChoice() : null;
        }

        const result = parseResponse ? parseResponse(resp) : resp;

        if ((!result || (result.fallback && fallbackOnTimeout)) && aiChoice) {
            return await aiChoice();
        }

        return result;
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

        // 第 24 批 P1+P2 合并（2026-06-13）：zhangba 已迁移到 ZhangbaSkill 类
        // 走统一的 onActivateSkill 时点 + dispatchTiming，不再走 skillExecutor.executeSkill 旧路径
        const activateCtx = {
            player,
            skillId,
            targets,
            additionalData,
            source: this._lastDamageSource
        };
        await this.triggerTiming('onActivateSkill', activateCtx);
        // handleTimingOnActivateSkill 内部已路由到 skillRegistry.dispatchTiming
        let result = { success: true, message: `技能 ${skillId} 由新类执行` };

        if (result && result.success !== false) {
            const limitInfo = this.getSkillLimit(skillId);
            if (limitInfo) {
                this.recordSkillUsed(playerId, skillId, limitInfo.scope);
            }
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
        // 第 11 批（2026-06-11）：新建翻面时点
        // - 替代 afterFlipOrChain 中的"翻面"部分（横置仍由 afterFlipOrChain 处理）
        // - FlipStateSystem 内部触发（flipPlayerAsync/unflipPlayerAsync）
        // - 保留 afterFlipOrChain 触发（向后兼容 + 法恩/横置联动）
        this.registerTimingHandler('beforeFlip', this.handleTimingBeforeFlip); // 新增：翻面前
        this.registerTimingHandler('afterFlip', this.handleTimingAfterFlip); // 新增：翻面后（替代 afterFlipOrChain 中的"翻面"部分）
        // 第 19 批（2026-06-12）：横置时点（独立于翻面时点）
        this.registerTimingHandler('beforeChain', this.handleTimingBeforeChain); // 横置前
        this.registerTimingHandler('afterChain', this.handleTimingAfterChain); // 横置后
        this.registerTimingHandler('beforeUnchain', this.handleTimingBeforeUnchain); // 解除横置前
        this.registerTimingHandler('afterUnchain', this.handleTimingAfterUnchain); // 解除横置后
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
        this.registerTimingHandler('modifyJuedouShaNeeded', this.handleTimingModifyJuedouShaNeeded); // 新增：修改决斗sha限制时
        this.registerTimingHandler('modifyDamageAmount', this.handleTimingModifyDamageAmount); // 新增：修改伤害血量时
        this.registerTimingHandler('modifyHealAmount', this.handleTimingModifyHealAmount); // 新增：修改回复血量时  
        // 第 24 批（2026-06-12）：删除 modifyShanNeeded 死代码 register
        // 原 line 4607 引用不存在的 handleTimingModifyShanNeeded
        // 全项目 grep 确认 0 处 triggerTimingSync('modifyShanNeeded') 调用
        
        // 新增：回合流程相关时点
        // 第 24 批（2026-06-12）：删除 3 个死代码 registerTimingHandler
        // 原 turnStartBefore / turnStartAfter / judgeBefore 引用了 3 个从未定义的函数
        // （handleTimingTurnStartBefore/After + handleTimingJudgeBefore）
        // 导致 handler 存为 {handler: undefined}，触发 triggerTiming line 929 崩溃
        // 删除后 triggerTiming 调用走 line 894 早返回，安全
        this.registerTimingHandler('turnStartOn', this.handleTimingTurnStartOn); // 新增：回合开始时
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

        // 第 5 批 Step 1（2026-06-10）：卡牌转移系统 5 个新时点注册
        // - cardTransfer_before: 转移开始前（拦截/取消）
        // - cardLost_before / cardLost_after: 牌离开手牌前后（行殇/刚烈/连营等可监听 lost_after）
        // - cardGain_before / cardGain_after: 牌进入手牌前后（鬼才/奇袭/颂威/鬼道等可监听 gain_after）
        // 当前为占位注册，后续 gainCardsToHandAsync / loseCardsFromHandAsync / moveCardAsync 会触发
        this.registerTimingHandler('cardTransfer_before', () => {}); // 占位
        this.registerTimingHandler('cardLost_before', () => {});     // 占位
        // 方案 E：技能类化迁移（第 9 批 2026-06-11）
        // cardLost_after 时点真实路由到 SkillRegistry，连营(LianyingSkill.onCardLostAfter) 等技能挂这里
        // 第 23 批（2026-06-12）：移除 skillMigration 守卫，直接路由
        this.registerTimingHandler('cardLost_after', (ctx) => {
            if (!this.skillRegistry) return;
            const { player } = ctx || {};
            if (!player || player.isDead) return;
            return this.skillRegistry.dispatchTiming('cardLost_after', ctx, player);
        });
        this.registerTimingHandler('cardGain_before', () => {});     // 占位
        this.registerTimingHandler('cardGain_after', () => {});      // 占位

        // 摸牌阶段时点（4 个委托给 DrawPhaseSystem）
        this.registerTimingHandler('drawPhaseBegin', (ctx) => this.drawPhaseSystem.handleTimingDrawPhaseBegin(ctx));
        this.registerTimingHandler('beforeDrawPhase', (ctx) => this.drawPhaseSystem.handleTimingBeforeDrawPhase(ctx)); // 阶段绑定技能监听点（突袭/英姿/裸衣）
        this.registerTimingHandler('afterDrawPhase', (ctx) => this.drawPhaseSystem.handleTimingAfterDrawPhase(ctx));
        this.registerTimingHandler('drawPhaseEnd', (ctx) => this.drawPhaseSystem.handleTimingDrawPhaseEnd(ctx));

        this.registerTimingHandler('playBefore', this.handleTimingPlayBefore);
        this.registerTimingHandler('playAfter', this.handleTimingPlayAfter);
        this.registerTimingHandler('onActivateSkill', this.handleTimingOnActivateSkill); // 新增：玩家主动发动技能时（2026-06-10）
        this.registerTimingHandler('turnEndBefore', this.handleTimingTurnEndBefore); // 新增：回合结束前
        this.registerTimingHandler('turnEndOn', this.handleTimingTurnEndOn); // 新增：回合结束时
        this.registerTimingHandler('turnEndAfter', this.handleTimingTurnEndAfter); // 新增：回合结束后

        // 第 10+11 批（2026-06-11）：新建 playPhaseBegin 时点（原名 phaseUse 因与 shared/skills.js trigger='phaseUse' UI 分类字段冲突重命名）
        // - executePlayPhase 开头 triggerTiming('playPhaseBegin', { player })
        // - 留给"出牌阶段开始时自动触发的技能"（当前无技能挂这里）
        // - 主动发动型（天义/定品/双雄/烈刃/乱击/结姻 等）已改挂 onActivateSkill 时点
        this.registerTimingHandler('playPhaseBegin', this.handleTimingPlayPhaseBegin);
        
        // 新增：伤害和回复相关时点
        this.registerTimingHandler('beforeDamage', this.handleTimingBeforeDamage); // 新增：伤害前
        this.registerTimingHandler('onDamage', this.handleTimingOnDamage); // 新增：伤害时
        this.registerTimingHandler('afterDamage', this.handleTimingAfterDamage); // 新增：伤害后
        this.registerTimingHandler('beforeHeal', this.handleTimingBeforeHeal); // 新增：回复前
        this.registerTimingHandler('afterHeal', this.handleTimingAfterHeal); // 新增：回复后
        this.registerTimingHandler('onDying', this.handleTimingOnDying); // 新增：死亡前
        this.registerTimingHandler('onDyingAskCard', this.handleTimingOnDyingAskCard); // 新增：濒死救援卡时点（2026-06-11 第 8 批补正）
        this.registerTimingHandler('onDyingAskSpecialty', this.handleTimingOnDyingAskSpecialty); // 新增：濒死特殊技能时点（2026-06-11 第 8 批补正）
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

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 落英(LuoyingSkill.onAfterCardDiscarded) 内部自动遍历所有"非自己弃"的落英持有者
        if (!this.skillRegistry) return;
        for (const p of this.players) {
            if (p.isDead || p.id === player?.id) continue;
            if (!this.skillRegistry.hasPlayerSkill(p, 'luoying')) continue;
            await this.skillRegistry.dispatchTiming('afterCardDiscarded', context, p);
        }
    }

    async handleTimingAfterJudgeResolved(context) {
        const { judgeCard, resultCard, player, takenByTiandu } = context;

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 天妒(TianduSkill.onJudgeAfter) 路由到 dispatchTiming('judgeAfter')
        if (this.skillRegistry?.hasPlayerSkill(player, 'tiandu')) {
            await this.skillRegistry.dispatchTiming('judgeAfter', context, player);
        }

        // 第 15 批（2026-06-12）：颂威迁移到 SongweiSkill.onAfterJudge
        // 完全删除旧颂威内联代码（line 4988-5020）
        // 新流程：判定牌为黑 + 玩家是魏势力 → 找曹丕主公 → dispatchTiming('afterJudge', ctx, lord)
        // SongweiSkill.onAfterJudge 内部完成所有守卫 + 询问 + 摸牌流程
        const isBlack = resultCard.suit === 'spade' || resultCard.suit === 'club';
        if (isBlack && player.faction === 'wei') {
            const lord = this.players.find(p =>
                !p.isDead && p.hasSkill('颂威') && p.id !== player.id && p.role === 'lord'
            );
            if (lord && this.skillRegistry?.hasPlayerSkill(lord, 'songwei')) {
                await this.skillRegistry.dispatchTiming('afterJudge', context, lord);
            }
        }

        if (!context.takenByTiandu) {
            await this.triggerTiming('afterCardDiscarded', { cards: [resultCard], player, reason: 'judge' });
        }
    }

    async handleTimingAfterFlipOrChain(context) {
        // 第 19 批（2026-06-12）：法恩已迁移到 afterFlip + afterChain（独立时点）
        // 此函数保留作为向后兼容兜底（项目里仍有 7+ 处触发 afterFlipOrChain：翻面/横置/酒诗/定品等）
        // 未来如需"翻面或横置"通用联动技能可在此实现
        // 当前无具体逻辑（法恩已拆分）
    }

    /**
     * 第 11 批（2026-06-11）：新建翻面时点 - beforeFlip
     * 由 FlipStateSystem.flipPlayerAsync/unflipPlayerAsync 触发
     * 当前为空实现（保留作为占位/可扩展点）— 项目里没有"拦截翻面"的技能
     */
    async handleTimingBeforeFlip(context) {
        // 当前无技能拦截翻面（无双雄/无指定拦截技能）
        // 保留作为占位以消除项目级 bug（之前是 undefined 引用）
        // 未来如需"防翻面"技能可在此实现
    }

    /**
     * 第 11 批（2026-06-11）：新建翻面时点 - afterFlip
     * 由 FlipStateSystem.flipPlayerAsync/unflipPlayerAsync 触发
     * 第 19 批（2026-06-12）：法恩迁移 — 改挂 afterFlip
     */
    async handleTimingAfterFlip(context) {
        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 法恩(FaenSkill.onAfterFlip) 路由到 dispatchTiming('afterFlip', context, p)
        const { player } = context;
        if (!player || player.isDead) return;
        if (!this.skillRegistry) return;
        for (const p of this.players) {
            if (p.isDead || !p.hasSkill('法恩')) continue;
            if (this.skillRegistry.hasPlayerSkill(p, 'faen')) {
                await this.skillRegistry.dispatchTiming('afterFlip', context, p);
                break; // 法恩只有 1 个（陈群），发动后即结束
            }
        }
    }

    /**
     * 第 19 批（2026-06-12）：新建横置时点 - beforeChain
     * 由 ChainStateSystem.chainPlayerAsync 触发
     * 当前为空实现（保留作为占位/可扩展点）— 项目里没有"拦截横置"的技能
     */
    async handleTimingBeforeChain(context) {
        // 当前无技能拦截横置
        // 保留作为占位/可扩展点
    }

    /**
     * 第 19 批（2026-06-12）：新建横置时点 - afterChain
     * 由 ChainStateSystem.chainPlayerAsync 触发
     * **法恩迁移**：陈群在任意其他角色横置后可令其摸 1 张
     */
    async handleTimingAfterChain(context) {
        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 法恩(FaenSkill.onAfterChain) 路由到 dispatchTiming('afterChain', context, p)
        const { player } = context;
        if (!player || player.isDead) return;
        if (!this.skillRegistry) return;
        for (const p of this.players) {
            if (p.isDead || !p.hasSkill('法恩')) continue;
            if (this.skillRegistry.hasPlayerSkill(p, 'faen')) {
                await this.skillRegistry.dispatchTiming('afterChain', context, p);
                break; // 法恩只有 1 个（陈群），发动后即结束
            }
        }
    }

    /**
     * 第 19 批（2026-06-12）：新建横置时点 - beforeUnchain
     * 由 ChainStateSystem.unchainPlayerAsync 触发
     * 当前为空实现（保留作为占位/可扩展点）— 项目里没有"拦截解除横置"的技能
     */
    async handleTimingBeforeUnchain(context) {
        // 当前无技能拦截解除横置
        // 保留作为占位/可扩展点
    }

    /**
     * 第 19 批（2026-06-12）：新建横置时点 - afterUnchain
     * 由 ChainStateSystem.unchainPlayerAsync 触发
     * 当前为空实现 — 按官方规则，"解除横置"不触发法恩（法恩仅"翻面或横置"时触发）
     * 涅盘重置连环、传导伤害重置等场景会触发，但目前无技能监听
     */
    async handleTimingAfterUnchain(context) {
        // 当前无技能监听"解除横置"
        // 保留作为占位/可扩展点
    }

    async handleTimingAfterEquipLost(context) {
        const { playerId, slot, lostCard } = context;
        const player = this.players.find(p => p.id === playerId);
        if (!player || player.isDead) return;

        // P1 完成版（2026-06-13）：
        // 1. 白银狮子改为 dispatchTiming（BaiyinSkill.onAfterEquipLost 处理 lostCard.key === 'baiyin' 判断）
        // 2. 枭姬保持 dispatchTiming 路径
        // 3. 其他 afterEquipLost 监听者也可通过 dispatchTiming 统一路由
        // 注意：白银狮子技能实例在 afterEquipLost 时点时仍挂载在玩家上（_detachEquipmentSkill 在 triggerTiming 之后执行）
        // 所以 dispatchTiming 自然能找到 BaiyinSkill
        await this.skillRegistry?.dispatchTiming('afterEquipLost', context, player);
    }

    async handleTimingAfterHandCardLost(context) {
        const { playerId } = context;
        const player = this.players.find(p => p.id === playerId);
        if (!player || player.isDead) return;

        if (player.hasSkill('连营') && player.handCards.length === 0) {
            const useLianying = await this.askSkillUse(player, {
                responseType: 'lianying',
                skillName: '连营',
                reason: `是否发动【连营】摸一张牌？`
            });
            if (useLianying) {
                this.checkAndRevealForSkill(player, '连营');
                const card = this.deck.draw();
                if (card) {
                    // 第 5 批 Step 3（2026-06-10）卡牌转移系统：走 gainCardsToHandAsync 统一入口
                    await this.gainCardsToHandAsync(player, [card], {
                        reason: 'lianying',
                        source: 'deck'
                    });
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

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫）
        // 谦逊(QianxunSkill) 通过 canBeTargetedByCard 统一接口判断
        if (this.skillRegistry?.hasPlayerSkill(target, 'qianxun')) {
            const skill = this.skillRegistry.getPlayerSkill(target, 'qianxun');
            if (skill && !skill.canBeTargetedByCard(target, cardKey, card, context)) {
                await this.revealHiddenSkillIfNeeded(target, '谦逊');
                const cardName = cardKey === 'shunshou' ? '顺手牵羊' : '乐不思蜀';
                this.log(`${this.getPlayerLogName(target)} 发动【谦逊】，不能成为${cardName}的目标`, 'skill', { playerId: target.id, skill: 'qianxun' });
                this.emit('skill_activated', { playerId: target.id, skillId: 'qianxun', message: `谦逊：不能成为${cardName}的目标` });
                context.cancelled = true;
                context.cancelReason = `目标有谦逊，不能成为${cardName}的目标`;
                return;
            }
        }

        // 旧逻辑（保留作为兜底）
        if (this.skillRegistry?.hasPlayerSkill(target, 'kongcheng')) {
            const skill = this.skillRegistry.getPlayerSkill(target, 'kongcheng');
            if (skill && !skill.canBeTargetedByCard(target, cardKey, card, context)) {
                await this.revealHiddenSkillIfNeeded(target, '空城');
                const cardName = cardKey === 'sha' ? '杀' : '决斗';
                this.log(`${this.getPlayerLogName(target)} 发动【空城】，手牌为空时不可成为【${cardName}】的目标`, 'skill', { playerId: target.id, skill: 'kongcheng' });
                this.emit('skill_activated', { playerId: target.id, skillId: 'kongcheng', message: `空城：不可被${cardName}` });
                context.cancelled = true;
                context.cancelReason = `目标空城，不可被${cardName}`;
                return;
            }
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

        if (this.skillRegistry?.hasPlayerSkill(target, 'weimu')) {
            const skill = this.skillRegistry.getPlayerSkill(target, 'weimu');
            if (skill && !skill.canBeTargetedByCard(target, cardKey, card, context)) {
                await this.revealHiddenSkillIfNeeded(target, '帷幕');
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

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 流离(LiuliSkill.onAfterTargeted) 路由到 dispatchTiming('afterTargeted', context, target)
        if (this.skillRegistry?.hasPlayerSkill(target, 'liuli')) {
            await this.skillRegistry.dispatchTiming('afterTargeted', context, target);
        }
    }

    async handleTimingAfterTrickUsed(context) {
        const { player, card, cardKey } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingOnUseTrick(context) {
        const { player, card, cardKey } = context;
        if (!player || player.isDead) return;

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 集智(JizhiSkill.onUseTrick) 路由到 dispatchTiming('onUseTrick', context, player)
        if (this.skillRegistry?.hasPlayerSkill(player, 'jizhi')) {
            await this.skillRegistry.dispatchTiming('onUseTrick', context, player);
        }
    }

    handleTimingModifyDistance(context) {
        const { from, to } = context;
        if (!from || from.isDead) return;

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 马术(MashuSkill) 通过聚合查询 getDistanceModifier 生效
        if (this.skillRegistry?.hasPlayerSkill(from, 'mashu')) {
            const modifier = this.skillRegistry.getDistanceModifier(from, to, context);
            if (modifier !== 0) {
                context.distance += modifier;
                this.revealHiddenSkillIfNeeded(from, '马术');
            }
        }
    }

    async handleTimingModifyAttackRange(context) {
        const { player } = context;
        if (!player || player.isDead) return;
    }

    handleTimingModifyCardRange(context) {
        const { player, cardKey, card } = context;
        if (!player || player.isDead) return;

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 奇才(QicaiSkill) 通过 hasPlayerSkill 判断后生效
        if (this.skillRegistry?.hasPlayerSkill(player, 'qicai')) {
            const isTrickCard = card?.type === 'trick' || ['guohe', 'shunshou', 'juedou', 'wuzhong', 'huogong', 'jiedao', 'nanman', 'wanjian', 'lebusishu', 'bingliang', 'shandian', 'tiesuo', 'taoyuan', 'wuxie'].includes(cardKey);
            if (isTrickCard) {
                context.noDistanceLimit = true;
            }
            this.revealHiddenSkillIfNeeded(player, '奇才');
        }
    }

    /**
     * 修改回复血量时点（modifyHealAmount）
     * 第 21 批（2026-06-12）：补全项目级 bug + skillMigration.jiuyuan 守卫
     * - 旧代码 registerTimingHandler 引用本函数但**未定义**（项目级 bug）
     * - 修复：补全函数实现 + 路由到 SkillRegistry
     * - 当前唯一监听器：主公技【救援】
     *   - 仅孙权主公 + 仅吴势力其他角色对孙权用桃 + 仅濒死时
     *   - 触发时 +1 体力
     */
    handleTimingModifyHealAmount(context) {
        const { player, target, healAmount, source } = context;
        if (!player || player.isDead) return;

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫）
        // 救援(JiuyuanSkill) 路由到 dispatchTiming('modifyHealAmount')
        if (this.skillRegistry?.hasPlayerSkill(target || player, 'jiuyuan')) {
            this.skillRegistry.dispatchTiming('modifyHealAmount', context, target || player);
        }
        // 未来其他 modifyHealAmount 类型技能可在此处加守卫（暗合白银狮子等）
    }

    async handleTimingModifyShaLimit(context) {
        const { player } = context;
        if (!player || player.isDead) return;

        // 咆哮通过统一查询接口 getShaUsageLimit 生效（P5 锁定技接口替换）
        const skillLimit = this.skillRegistry?.getShaUsageLimit(player, context);
        if (skillLimit > 1) {
            context.shaLimit = Number.isFinite(skillLimit) ? skillLimit : 999;
        }
        if (this.skillRegistry?.hasPlayerSkill(player, 'paoxiao') && player.markers?.paoxiao?.active) {
            this.revealHiddenSkillIfNeeded(player, '咆哮');
        }

        // P1 完成版（2026-06-13）：诸葛连弩改为 dispatchTiming
        // 通过 ZhugeSkill.onModifyShaLimit 触发（旧内联代码已删除）
        // 注意：仅当玩家装备诸葛连弩时，_attachEquipmentSkill 才会挂载 ZhugeSkill 实例
        // 所以 dispatchTiming 自然只对装备者生效，无需在此处再做装备判断
        await this.skillRegistry?.dispatchTiming('modifyShaLimit', context, player);
    }

    // 第 24 批（2026-06-12）：2 个空 stub 函数，消除 registerTimingHandler 引用未定义函数崩溃
    // modifyHandLimit / modifyDamageAmount 都是实代码调用点
    // （TurnManager/GameEngine/DamageSystem 真实触发），但全项目 0 个技能监听此时点
    // 当前保留空实现，未来加技能时按统一查询接口（getXxxBonus）模式扩展
    handleTimingModifyHandLimit(context) {
        // 占位：当前无技能修改手牌上限
    }

    handleTimingModifyDamageAmount(context) {
        // 占位：当前无技能修改伤害量
    }

    async handleTimingPlayBefore(context) {
        const { player } = context;
        if (!player || player.isDead) return;
    }

    // 第 10+11 批（2026-06-11）：playPhaseBegin 时点处理函数（出牌阶段开始时通用接口）
    // - 由 executePlayPhase 开头 triggerTiming('playPhaseBegin', { player }) 触发
    // - 留给"出牌阶段开始时自动触发的技能"（当前无技能挂这里）
    // - 主动发动型（天义/定品/双雄/烈刃/乱击/结姻 等）已改挂 onActivateSkill 时点
    async handleTimingPlayPhaseBegin(context) {
        const { player } = context;
        if (!player || player.isDead) return;

        // 路由到 SkillRegistry：调用所有挂在 playPhaseBegin 时点的技能
        if (this.skillRegistry) {
            await this.skillRegistry.dispatchTiming('playPhaseBegin', context, player);
        }
    }

    /**
     * 玩家主动发动技能时点（onActivateSkill，2026-06-10 新增）
     * 路由到 SkillRegistry.dispatchTiming，由订阅该时点的技能类（如 KurouSkill）处理
     *
     * 设计原则：
     * - 这是"玩家主动发动技能"通用事件流，**不**区分具体技能
     * - 订阅了该时点的技能类都会被调用，类内部判断 ctx.skillId 决定是否处理
     * - 未来其他出牌阶段主动技（仁德/制衡/反间/离间/奇袭/青囊/集智/天义/结姻/枭姬）可挂此同一时点
     */
    async handleTimingOnActivateSkill(context) {
        // 第 24 批（2026-06-12）：修复 this.engine 误用
        // 原 const e = this.engine; — GameEngine 类实例上没有 engine 属性（engine 是其他子系统存的反向引用）
        // 改为直接 this.skillRegistry
        const { player, skillId } = context;
        if (!player || player.isDead) return;
        if (!skillId) return;

        // 路由到 SkillRegistry：只让订阅了 onActivateSkill 且拥有该技能实例的类处理
        if (this.skillRegistry?.hasPlayerSkill(player, skillId)) {
            await this.skillRegistry.dispatchTiming('onActivateSkill', context, player);
        }
    }

    async handleTimingPlayAfter(context) {
        // 第 24 批（2026-06-12）：修复 this.engine 误用（同上）
        const { player } = context;
        if (!player || player.isDead) return;

        // ==================== 精策：阶段结束触发型主动技 ====================
        // 精策（郭淮/孙资）：出牌阶段结束时，若本回合使用牌数 >= 体力值，可摸两张牌
        // 时点设计：playAfter（出牌阶段结束时点，已存在）
        // 不需要玩家主动发动，是"阶段结束自动检测 + 条件满足时询问"
        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 精策(JingceSkill.onPlayAfter) 路由到 dispatchTiming('playAfter', context, player)
        if (this.skillRegistry?.hasPlayerSkill(player, 'jingce')) {
            await this.skillRegistry.dispatchTiming('playAfter', context, player);
        }
    }

    async handleTimingTurnEndBefore(context) {
        const { player } = context;
        if (!player || player.isDead) return;

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 闭月(BiyueSkill.onTurnEndBefore) + 绝策(JueceSkill.onTurnEndBefore) 路由到 dispatchTiming
        if (!this.skillRegistry) return;
        await this.skillRegistry.dispatchTiming('turnEndBefore', context, player);
    }

    async handleTimingTurnEndOn(context) {
        const { player } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingTurnEndAfter(context) {
        const { player } = context;
        if (!player || player.isDead) return;
    }

    // 第 23 批（2026-06-12）：观星守卫 + 旧实现已完全迁移到 GuanxingSkill
    // 走 SkillRegistry.dispatchTiming('turnStartOn', context, player) 路由
    async handleTimingTurnStartOn(context) {
        const { player } = context;
        if (!player || player.isDead) return;
        if (!this.skillRegistry) return;
        await this.skillRegistry.dispatchTiming('turnStartOn', context, player);
    }

    // 第 5 批（2026-06-10）：handleTimingJudgeAfter 函数补加
    // registerTimingHandler 引用了它但实际未定义（项目级 bug）
    // 此函数处理 judgeAfter 时点（判定完成后）
    async handleTimingJudgeAfter(context) {
        const { player, judgeCard, resultCard } = context;
        if (!player || player.isDead) return;

        // 第 5 批：天妒 skillMigration 守卫（2026-06-10）
        // 注意：实际的天妒触发在 handleTimingAfterJudgeResolved（afterJudgeResolved 时点）中
        // 这里 judgeAfter 仅作为新天妒时点（如果未来要迁移到 judgeAfter）
        // 当前保留空实现以消除项目级 bug
    }

    // ==================== 伤害和回复相关时点处理函数 ====================
    
    async handleTimingBeforeDamage(context) {
        const { target, source, amount, type } = context;
        if (!target || target.isDead) return;

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫）
        // QianxiSkill 在 beforeDamage 时点监听
        if (source && !source.isDead && this.skillRegistry?.hasPlayerSkill(source, 'qianxi')) {
            await this.skillRegistry.dispatchTiming('beforeDamage', context, source);
        }
    }

    async handleTimingOnDamage(context) {
        const { target, source, amount, type } = context;
        if (!target || target.isDead) return;
    }

    async handleTimingAfterDamage(context) {
        const { target, source, amount, type } = context;
        if (!target || target.isDead) return;

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧 switch 循环）
        // dispatchTiming 内部自动遍历该玩家所有监听 afterDamage 的技能（fankui/ganglie/jianxiong/yiji/fangzhu/jiushi）
        if (this.skillRegistry) {
            await this.skillRegistry.dispatchTiming('afterDamage', context, target);
        }

        // 悲歌：遍历所有玩家检查是否有"任意角色响应"型技能
        if (this.skillRegistry && (target.lastDamageCard?.key === 'sha' || target.lastDamageCard?.key === 'huosha' || target.lastDamageCard?.key === 'leisha')) {
            for (const p of this.players) {
                if (p.isDead) continue;
                if (p.handCards.length === 0 && Object.values(p.equipments || {}).filter(e => e !== null).length === 0) continue;
                if (!this.skillRegistry.hasPlayerSkill(p, 'beige')) continue;
                await this.skillRegistry.dispatchTiming('afterDamage', { ...context, responder: p }, p);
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

    /**
     * onDyingAskCard 时点（2026-06-11 第 8 批补正）
     *
     * 濒死时点中"询问救援卡牌"的统一入口，挂在此时点的技能：
     *   - 急救 (jijiu) — 红色手牌当桃使用
     *   - 酒诗 (jiushi) — 翻面视为使用酒
     *   - 未来：其他救援型技能
     *
     * 与 onActivateSkill 的区别：
     *   - onActivateSkill = 玩家主动发动技能时（出牌阶段）
     *   - onDyingAskCard = 濒死时点 GameEngine 主动分发（任何阶段）
     *
     * 注意：本时点**不处理**基础桃/酒（这些走 useCardFromHand 通用流程）
     * 仅处理"替代/转化/特殊条件"的救援技能
     */
    async handleTimingOnDyingAskCard(context) {
        const { player, currentPlayer, dyingTarget, isSelf, isNotPlayerTurn } = context;
        if (!player || !dyingTarget) return;
        if (this.skillRegistry && typeof this.skillRegistry.dispatchTiming === 'function') {
            await this.skillRegistry.dispatchTiming('onDyingAskCard', context, player);
        }
    }

    /**
     * onDyingAskSpecialty 时点（2026-06-11 第 8 批补正）
     *
     * 濒死时点中"询问特殊技能"的统一入口，挂在此时点的技能：
     *   - 涅槃 (niepan) — 限定技，弃置所有牌 + 摸3张 + 体力回复至3
     *   - 未来：其他濒死特殊技能（悲歌、护驾 等）
     *
     * 与 onDyingAskCard 的区别：
     *   - onDyingAskCard = 救援卡（桃/酒/红色手牌当桃）
     *   - onDyingAskSpecialty = 救援技能（限定技/觉醒技/特殊机制）
     */
    async handleTimingOnDyingAskSpecialty(context) {
        const { player, currentPlayer, dyingTarget, isSelf, isNotPlayerTurn } = context;
        if (!player || !dyingTarget) return;
        if (this.skillRegistry && typeof this.skillRegistry.dispatchTiming === 'function') {
            await this.skillRegistry.dispatchTiming('onDyingAskSpecialty', context, player);
        }
    }

    async handleTimingOnDeath(context) {
        const { player, killer, allCardsToDiscard } = context;
        if (!player) return;

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 行殇(HangshangSkill.onDeath) 路由到 dispatchTiming('onDeath', context, p)
        if (this.skillRegistry) {
            for (const p of this.players) {
                if (p.isDead || !p.hasSkill('行殇') || p.id === player.id) continue;
                await this.skillRegistry.dispatchTiming('onDeath', context, p);
                // 行殇已拿走所有牌，清空 allCardsToDiscard（避免后续弃牌堆重复处理）
                if (Array.isArray(allCardsToDiscard) && allCardsToDiscard.length === 0) break;
            }
        }

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 断肠(DuanchangSkill.onDeath) 路由到 dispatchTiming('onDeath', context, player)
        if (this.skillRegistry && player.hasSkill('断肠') && killer && killer !== player && !killer.isDead) {
            await this.skillRegistry.dispatchTiming('onDeath', context, player);
        }
    }

    // ==================== 卡牌和装备相关时点处理函数 ====================
    
    async handleTimingBeforeUseCard(context) {
        const { player, card, targets, useAs, cardKey } = context;
        if (!player || player.isDead) return;

        // 完杀通过统一查询接口 canRescueWithTao 生效（P5 锁定技接口替换）
        if ((cardKey === 'tao' || useAs === 'tao') && this.skillRegistry) {
            const dyingPlayer = this.players.find(p => p.id === this._dyingPlayerId);
            if (dyingPlayer && !this.skillRegistry.canRescueWithTao(player, dyingPlayer, context)) {
                const wanshaOwner = this.players.find(p => p.markers?.wansha?.active);
                if (wanshaOwner) {
                    await this.revealHiddenSkillIfNeeded(wanshaOwner, '完杀');
                }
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

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫）
        // 雷击(LeijiSkill.onAfterShanPlayed) 路由到 dispatchTiming
        if (this.skillRegistry?.hasPlayerSkill(player, 'leiji')) {
            await this.skillRegistry.dispatchTiming('afterShanPlayed', context, player);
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

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 铁骑(TiejiSkill.onCanRespondShan) — 注意铁骑拥有者是 sourcePlayer 不是 player
        if (this.skillRegistry?.hasPlayerSkill(sourcePlayer, 'tieji')) {
            const tiejiInstance = this.skillRegistry.getPlayerSkill(sourcePlayer, 'tieji');
            if (tiejiInstance) {
                await tiejiInstance.onCanRespondShan(context, player);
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

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 护驾(HujiaSkill.onAskingForShan) 路由到 dispatchTiming('askingForShan', context, player)
        if (this.skillRegistry?.hasPlayerSkill(player, 'hujia')) {
            await this.skillRegistry.dispatchTiming('askingForShan', context, player);
        }
    }

    /**
     * 闪响应时点：出闪（步 3）
     * 当前唯一监听器：装备【八卦阵】
     * - 仅当 player 装备八卦阵时触发
     * - 询问是否发动，判定红色视为出闪
     * - 判定成功 → 视为 player 出的虚拟闪
     *
     * P1 完成版（2026-06-13）：八卦阵改为 dispatchTiming
     * 旧内联代码已删除，由 BaguaSkill.onProducingShan 处理
     */
    async handleTimingProducingShan(context) {
        if (context.responded) return;
        const { player } = context;
        if (!player || player.isDead) return;

        // 八卦阵技能实例仅在装备时挂载，dispatchTiming 自然只对装备者生效
        await this.skillRegistry?.dispatchTiming('producingShan', context, player);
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
     * 当前唯一监听器：主公技【激将】（与护驾完全对称：护驾挂 askingForShan）
     * - 仅当 player 是蜀势力主公（刘备）时触发
     * - 依次询问其他蜀势力角色是否帮忙出杀
     * - 第一个响应的角色出的杀 → 视为 player 出的虚拟杀
     *   修改 context.viaSkill='激将' / context._helper / context._virtualSha
     */
    async handleTimingAskingForSha(context) {
        const { player } = context;
        if (!player || player.isDead) return;
        if (context.responded) return;  // 已有响应者

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫）
        // 激将(JijiangSkill) 路由到 dispatchTiming('askingForSha', context, player)
        if (this.skillRegistry) {
            await this.skillRegistry.dispatchTiming('askingForSha', context, player);
        }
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
        // P1+P2 合并（2026-06-13）：zhangba 装备被弃置时移除 skill 实例
        this._detachEquipmentSkill(player, card);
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
            // 第 5 批 Step 3（2026-06-10）卡牌转移系统：走 gainCardsToHandAsync 统一入口
            await this.gainCardsToHandAsync(player, [drawnCard], {
                reason: 'recast',
                source: 'deck'
            });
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
        // 第 5 批 Step 3（2026-06-10）卡牌转移系统：
        //   委托给 loseCardsFromHandAsync(destination='discard') — 内部自动移到弃牌堆 + 触发 afterCardDiscarded
        //   **不**再单独调 e.discardCards（避免重复 emit cards_discarded 和 afterCardDiscarded）
        const { reason = 'discard' } = options;

        if (!Array.isArray(cards)) cards = [cards];

        return await this.loseCardsFromHandAsync(player, cards, {
            reason,
            destination: 'discard'
        });
    }

    async useCardFromHand(player, card, options = {}) {
        const { reason = 'use', toDiscardPile = true } = options;

        const previousCount = player.handCards.length;

        // 第 5 批 Step 3（2026-06-10）卡牌转移系统：走 loseCardsFromHandAsync 统一入口
        const lost = await this.loseCardsFromHandAsync(player, [card], {
            reason,
            destination: toDiscardPile ? 'discard' : null
        });
        if (lost.length > 0) {
            card = lost[0];
        }

        if (player.handCards.length === 0 && previousCount > 0) {
            await this.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: 1 });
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

        // 第 5 批 Step 3（2026-06-10）卡牌转移系统：走 loseCardsFromHandAsync 统一入口
        const lost = await this.loseCardsFromHandAsync(player, [card], {
            reason,
            destination: toDiscardPile ? 'discard' : null
        });
        if (lost.length > 0) {
            card = lost[0];
        }

        if (player.handCards.length === 0 && previousCount > 0) {
            await this.triggerTiming('afterHandCardLost', { playerId: player.id, lostCount: 1 });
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

    /**
     * 第 5 批 Step 1（2026-06-10）卡牌转移系统 — 获得侧统一入口
     *
     * 将 cards 加入 player 手牌，是"获得牌"的原子操作统一入口。
     * 涵盖：摸牌(draw) / 给予(give) / 夺取(take) / 判定替换(judge_replacement) / 主动获得(gain)
     *
     * 触发的时点（5 个时点的"获得侧"）：
     *   - cardTransfer_before: 转移开始前（拦截/取消）
     *   - cardGain_before: 牌进入手牌前
     *   - cardGain_after: 牌进入手牌后
     *   - handCardsChanged: 任意手牌变化（保留兼容）
     *
     * 不会触发 cardLost_* — 那由 loseCardsFromHandAsync（Step 2）触发
     *
     * @param {Player} player 获得方
     * @param {Card|Array<Card>} cards 要加入手牌的牌（支持单张或数组）
     * @param {object} options
     *   - reason: 'draw'|'give'|'take'|'gain'|'judge_replacement'|'discard_replacement' 等
     *   - source: 'deck'|'hand'|'equip'|'judge'|'discard'|null（源位置，null=外部）
     *   - fromPlayer: Player|null（源失去方，null=无失去方）
     *   - skipTransferBefore: bool（默认 false）=true 时跳过 cardTransfer_before
     *   - skipHandCardsChanged: bool（默认 false）=true 时跳过 handCardsChanged（CardFlowSystem 内部用）
     * @returns {Array<Card>} 成功加入的牌（被取消的牌会从结果中剔除）
     */
    async gainCardsToHandAsync(player, cards, options = {}) {
        const {
            reason = 'gain',
            source = null,
            fromPlayer = null,
            skipTransferBefore = false,
            skipHandCardsChanged = false
        } = options;
        if (!player) return [];
        if (!cards) return [];
        if (!Array.isArray(cards)) cards = [cards];
        if (cards.length === 0) return [];

        const validCards = cards.filter(c => c != null);
        if (validCards.length === 0) return [];

        // 统一 ctx 字段（addedCards/removedCards/delta 取并集，CardFlowSystem 兼容）
        const cardsJson = validCards.map(c => c.toJSON ? c.toJSON() : c);
        const transferCtx = {
            playerId: player.id,
            player,
            fromPlayerId: fromPlayer?.id || null,
            fromPlayer: fromPlayer || null,
            cards: cardsJson,
            addedCards: cardsJson,
            removedCards: [],
            delta: cardsJson.length,
            source,
            reason,
            direction: 'to_hand',
            timestamp: Date.now()
        };

        // 1. cardTransfer_before 时点（可拦截）
        if (!skipTransferBefore) {
            await this.triggerTiming('cardTransfer_before', transferCtx);
        }

        // 2. cardGain_before 时点（可拦截/修改 cards）
        const beforeCtx = {
            playerId: player.id,
            player,
            cards: cardsJson,
            addedCards: cardsJson,
            removedCards: [],
            delta: cardsJson.length,
            source,
            reason,
            timestamp: Date.now()
        };
        await this.triggerTiming('cardGain_before', beforeCtx);

        // 3. 实际加入手牌
        const gained = [];
        for (const card of validCards) {
            try {
                card.owner = player;
                player.handCards.push(card);
                gained.push(card);
            } catch (err) {
                // 跳过失败的单张牌
            }
        }

        if (gained.length > 0) {
            const gainedJson = gained.map(c => c.toJSON ? c.toJSON() : c);

            // 4. cardGain_after 时点（可监听触发式技能）
            await this.triggerTiming('cardGain_after', {
                playerId: player.id,
                player,
                cards: gainedJson,
                addedCards: gainedJson,
                removedCards: [],
                delta: gainedJson.length,
                source,
                reason,
                timestamp: Date.now()
            });

            // 5. handCardsChanged 时点（保留兼容）— 除非显式跳过
            if (!skipHandCardsChanged) {
                await this.triggerTiming('handCardsChanged', {
                    playerId: player.id,
                    player,
                    changeType: 'gain',
                    cards: gainedJson,
                    addedCards: gainedJson,
                    removedCards: [],
                    delta: gainedJson.length,
                    reason,
                    source,
                    timestamp: Date.now()
                });
            }

            // 6. emit card_gained（保留向后兼容）
            for (const card of gained) {
                this.emit('card_gained', {
                    playerId: player.id,
                    card: card.toJSON ? card.toJSON() : card,
                    reason,
                    source,
                    timestamp: Date.now()
                });
            }
        }

        return gained;
    }

    /**
     * 第 5 批 Step 1（2026-06-10）：gainCardsAsync 保留为向后兼容 wrapper
     * @deprecated 推荐使用 gainCardsToHandAsync(player, cards, options) 替代
     */
    async gainCardsAsync(player, card, options = {}) {
        return await this.gainCardsToHandAsync(player, card, options);
    }

    /**
     * 第 5 批 Step 2（2026-06-10）卡牌转移系统 — 失去侧统一入口
     *
     * 将 cards 从 player 手牌移除，是"失去牌"的原子操作统一入口。
     * 涵盖：弃置(discard) / 给予(give) / 夺取(take) / 打出(use) / 主动失去(lose)
     *
     * 触发的时点（5 个时点的"失去侧"）：
     *   - cardTransfer_before: 转移开始前（拦截/取消）
     *   - cardLost_before: 牌离开手牌前
     *   - cardLost_after: 牌离开手牌后（行殇/刚烈/连营等可监听）
     *   - handCardsChanged: 任意手牌变化（保留兼容）
     *
     * 不会触发 cardGain_* — 那由 gainCardsToHandAsync 触发
     *
     * @param {Player} player 失去方
     * @param {Card|Array<Card>} cards 要从手牌移除的牌（支持单张或数组）
     * @param {object} options
     *   - reason: 'discard'|'give'|'take'|'use'|'lose'|'play' 等
     *   - destination: 'discard'|'hand'|'equip'|'judge'|'deck'|null（牌去往哪里）
     *     * 'discard'：内部把牌移到弃牌堆 + 触发 afterCardDiscarded（**不**调 e.discardCards，避免重复 emit）
     *     * 'hand' + toPlayer：内部触发 toPlayer 走 gainCardsToHandAsync
     *     * 'equip'/'judge'/'deck'：仅做标记，转移由调用方负责
     *     * null：仅移除，不转移
     *   - toPlayer: Player|null（接收方，仅 give/take 用）
     *   - skipTransferBefore: bool（默认 false）=true 时跳过 cardTransfer_before
     *   - skipHandCardsChanged: bool（默认 false）=true 时跳过 handCardsChanged（特殊场景如连环"换位"）
     *   - silent: bool（默认 false）=true 时不 emit cards_discarded 事件
     * @returns {Array<Card>} 成功移除的牌（被取消的牌会从结果中剔除）
     */
    async loseCardsFromHandAsync(player, cards, options = {}) {
        const {
            reason = 'lose',
            destination = null,
            toPlayer = null,
            skipTransferBefore = false,
            skipHandCardsChanged = false,
            // 第 5 批 Step 3（2026-06-10）卡牌转移系统：
            //   silent 默认值 = (destination !== 'discard')
            //   即只有 destination='discard' 时默认 emit cards_discarded
            //   其他情况（destination='hand'/'equip'/'judge'/'deck'/null）默认不 emit
            //   调用方可用 silent: true/false 显式覆盖
            silent = (destination !== 'discard')
        } = options;

        if (!player) return [];
        if (!cards) return [];
        if (!Array.isArray(cards)) cards = [cards];
        if (cards.length === 0) return [];

        // 过滤 null/undefined
        const validCards = cards.filter(c => c != null);
        if (validCards.length === 0) return [];

        // 按 id 或引用查找实际在 handCards 中的牌
        const cardsInHand = validCards.map(card => {
            if (player.handCards && player.handCards.includes(card)) return card;
            if (card.id && player.handCards) {
                return player.handCards.find(c => c.id === card.id);
            }
            return null;
        }).filter(c => c != null);

        if (cardsInHand.length === 0) return [];

        // 统一 ctx 字段（addedCards/removedCards/delta 取并集，CardFlowSystem 兼容）
        const cardsJson = cardsInHand.map(c => c.toJSON ? c.toJSON() : c);
        const transferCtx = {
            playerId: player.id,
            player,
            toPlayerId: toPlayer?.id || null,
            toPlayer: toPlayer || null,
            cards: cardsJson,
            addedCards: [],
            removedCards: cardsJson,
            delta: -cardsJson.length,
            destination,
            reason,
            direction: 'from_hand',
            timestamp: Date.now()
        };

        // 1. cardTransfer_before 时点（可拦截）
        if (!skipTransferBefore) {
            await this.triggerTiming('cardTransfer_before', transferCtx);
        }

        // 2. cardLost_before 时点（可拦截/修改 cards）
        const beforeCtx = {
            playerId: player.id,
            player,
            cards: cardsJson,
            addedCards: [],
            removedCards: cardsJson,
            delta: -cardsJson.length,
            destination,
            reason,
            timestamp: Date.now()
        };
        await this.triggerTiming('cardLost_before', beforeCtx);

        // 3. 实际从手牌移除
        const lost = [];
        for (const card of cardsInHand) {
            const idx = player.handCards.indexOf(card);
            if (idx > -1) {
                player.handCards.splice(idx, 1);
                lost.push(card);
            }
        }

        if (lost.length > 0) {
            const lostJson = lost.map(c => c.toJSON ? c.toJSON() : c);

            // 4. cardLost_after 时点（可监听触发式技能）
            await this.triggerTiming('cardLost_after', {
                playerId: player.id,
                player,
                cards: lostJson,
                addedCards: [],
                removedCards: lostJson,
                delta: -lostJson.length,
                destination,
                reason,
                timestamp: Date.now()
            });

            // 5. handCardsChanged 时点（保留兼容）— 除非显式跳过
            if (!skipHandCardsChanged) {
                await this.triggerTiming('handCardsChanged', {
                    playerId: player.id,
                    player,
                    changeType: 'lose',
                    cards: lostJson,
                    addedCards: [],
                    removedCards: lostJson,
                    delta: -lostJson.length,
                    reason,
                    destination,
                    timestamp: Date.now()
                });
            }

            // 6. emit cards_discarded 事件（保留向后兼容）— 除非显式静默
            if (!silent) {
                this.emit('cards_discarded', {
                    playerId: player.id,
                    cards: lostJson,
                    reason,
                    count: lost.length,
                    destination,
                    timestamp: Date.now()
                });
            }

            // 7. lostCardsThisTurn 计数
            if (typeof player.lostCardsThisTurn !== 'undefined') {
                player.lostCardsThisTurn += lost.length;
            }

            // 8. 整手牌丢光时触发 afterHandCardLost
            if (player.handCards.length === 0) {
                await this.triggerTiming('afterHandCardLost', {
                    playerId: player.id,
                    lostCount: lost.length
                });
            }

            // 9. destination 真正生效（Step 3 增强）：
            //    destination='discard' → 把牌移到弃牌堆（**不**调 e.discardCards，避免重复 emit cards_discarded）
            //    destination='hand' + toPlayer → 触发 toPlayer 走 gainCardsToHandAsync
            if (destination === 'discard' && this.deck && typeof this.deck.discard === 'function') {
                for (const card of lost) {
                    this.deck.discard(card);
                }
                // 触发 afterCardDiscarded 时点（与 e.discardCards 行为一致）
                await this.triggerTiming('afterCardDiscarded', {
                    cards: lost,
                    player,
                    reason
                });
            } else if (destination === 'hand' && toPlayer && toPlayer !== player) {
                // 把牌给接收方（触发 gainCardsToHandAsync 完整流程）
                await this.gainCardsToHandAsync(toPlayer, lost, {
                    reason,
                    source: 'hand',
                    fromPlayer: player
                });
            }
        }

        return lost;
    }

    async giveCardFromHand(player, card, target, options = {}) {
        // 第 5 批 Step 3（2026-06-10）卡牌转移系统：
        //   走 loseCardsFromHandAsync(destination='hand') — 内部自动调 gainCardsToHandAsync(target)
        //   silent=true 避免误触发 cards_discarded（give 不是弃牌）
        const { reason = 'give' } = options;

        const lost = await this.loseCardsFromHandAsync(player, [card], {
            reason,
            destination: 'hand',
            toPlayer: target,
            silent: true
        });

        if (lost.length === 0) return null;
        const lostCard = lost[0];

        // 保留 card_given_from_hand 事件（向后兼容）
        this.emit('card_given_from_hand', {
            fromId: player.id,
            toId: target.id,
            card: lostCard.toJSON ? lostCard.toJSON() : lostCard,
            reason,
            timestamp: Date.now()
        });

        return lostCard;
    }

    async takeCardFromHand(target, card, taker, options = {}) {
        // 第 5 批 Step 3（2026-06-10）卡牌转移系统：
        //   走 loseCardsFromHandAsync(target, destination='hand') — 内部自动调 gainCardsToHandAsync(taker)
        //   silent=true 避免误触发 cards_discarded
        const { reason = 'take' } = options;

        const lost = await this.loseCardsFromHandAsync(target, [card], {
            reason,
            destination: 'hand',
            toPlayer: taker,
            silent: true
        });

        if (lost.length === 0) return null;
        const lostCard = lost[0];

        // 保留 card_taken_from_hand 事件
        this.emit('card_taken_from_hand', {
            fromId: target.id,
            toId: taker.id,
            card: lostCard.toJSON ? lostCard.toJSON() : lostCard,
            reason,
            timestamp: Date.now()
        });

        return lostCard;
    }

    async takeCardFromEquip(target, slot, taker, options = {}) {
        const { reason = 'take' } = options;

        const equip = target.equipments[slot];
        if (!equip) return null;

        target.equipments[slot] = null;

        // P1+P2 合并（2026-06-13）：zhangba 装备被夺走时移除 skill 实例
        this._detachEquipmentSkill(target, equip);

        await this.triggerTiming('afterEquipLost', { playerId: target.id, slot, lostCard: equip });

        // 第 5 批 Step 3（2026-06-10）卡牌转移系统：走 gainCardsToHandAsync 统一入口
        await this.gainCardsToHandAsync(taker, [equip], {
            reason,
            source: 'equip',
            fromPlayer: target
        });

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

        // 第 5 批 Step 3（2026-06-10）卡牌转移系统：走 gainCardsToHandAsync 统一入口
        await this.gainCardsToHandAsync(taker, [card], {
            reason,
            source: 'judge',
            fromPlayer: target
        });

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

