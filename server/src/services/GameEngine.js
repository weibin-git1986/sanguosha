import { Player } from '../models/Player.js';
import { Deck, Card, CARD_TEMPLATES } from '../models/Deck.js';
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
// 第 31 批 P31a（2026-06-15）：导入回血系统（唯一回血入口 healAsync）
import { HealSystem } from './HealSystem.js';
// 第 32 批 P33a（2026-06-15）：导入卡牌查询服务（getTargetCards/removeCardFromTarget）
import { CardQueryService } from './CardQueryService.js';
// 第 32 批 P33b（2026-06-15）：导入锦囊系统（4 文件结构：TrickSystem + 3 子系统）
import { TrickSystem } from './TrickSystem.js';
import { FlipStateSystem } from './FlipStateSystem.js';
import { ChainStateSystem } from './ChainStateSystem.js';
import { HeroStateSystem } from './HeroStateSystem.js';
// 第 35 批 P34+P35 合并（2026-06-15）：死亡系统（濒死救援 + 死亡清理合并为单一类）
import { DeathSystem } from './DeathSystem.js';
import { SkillRegistry } from '../skills/SkillRegistry.js';
import { SHA_KEYS, isShaCard, DISTANCE_LIMITED_CARDS, isTrickCard } from '../skills/BaseSkill.js';
import { CARD_TABLE } from '../../../shared/card_values.js';
import { SKILL_REGISTRY_BOOTSTRAP } from '../skills/bootstrap.js';
import { Utils, CARD_FAILURE_TYPES } from '../utils/Utils.js';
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
    'cixiong',   // 雌雄双股剑（武器，P25 批次 3，修复 2026-07-13：原遗漏导致技能从未挂载）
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
        this.interactionRecords = new Map();
        this.interactionBacklog = [];
        this._interactionSequence = 0;
        // 死代码清理（2026-07-21 Bug 16）：luoyiPlayers 已由 LuoyiSkill 改用 player.markers.luoyi.active 自管
        this.skipPlayPhasePlayers = new Set();
        this.skipDrawPhasePlayers = new Set();
        this.jiuUsedPlayers = new Map();
        // 修复（2026-07-21 Bug 3）：新增 jiuBuffPlayers，与 jiuUsedPlayers 职责分离
        //   jiuUsedPlayers：本回合已用过酒（限次检查，canUseCard 用）
        //   jiuBuffPlayers：当前有酒 buff 待消耗（杀伤害+1，ShaUseSystem 用）
        //   原问题：jiuUsedPlayers 兼任两个语义，出杀消耗 buff 时 delete 把限次也清空，
        //           导致玩家可同回合多次用酒（违反"每回合限一次"规则）。
        this.jiuBuffPlayers = new Map();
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
        // fastMode：批量模拟/测试时禁用 aiWait 延时（不影响 AIGameRunner 自身的 delay）
        this.fastMode = false;
        // testMode：测试标志，开启后自动启用 fastMode，并在日志中输出更详细的信息
        // （武将身份、目标距离、游戏模式/身份人数等），便于审查技能/卡牌/AI 效果
        this._testMode = false;
        // 游戏胜者（未结束前为 null，自然结束时为 'lord'/'rebel'/'traitor' 等，全死局为 'none'）
        this.gameWinner = null;
        // 技能发动动画提前播报记录（key: `${playerId}|${skillId}` -> 播报时间戳）
        // 目的：确认技能发动后立即广播 skill_activated（announce=true）播放动画，
        //      技能类后续发出的正式 skill_activated 自动标记 announced=true，
        //      客户端只同步状态不重复播放动画，避免"结算完才看到发动动画"。
        this._skillAnnouncements = new Map();
        // 当前正在执行的主动技激活上下文：用于抑制"技能类内部已发正式事件 + 框架收尾再发一次"的重复动画
        // key: { playerId, skillId, emitted }
        this._skillActivationEmitState = null;
        // 同一技能正式 skill_activated 的短时去重记录（key: `${playerId}|${skillId}` -> 时间戳）
        // 覆盖触发式技能在同一次结算中重复 emit 的场景，避免客户端播放两次动画
        this._recentFormalSkillEmits = new Map();
    }

    /**
     * 技能动画提前播报：在技能"确认发动"后、效果结算前广播
     * 官方体验要求：技能发动动画先展示，再逐个结算效果
     * @param {object} player - 技能拥有者
     * @param {string} skillId - 技能ID
     * @param {Array} targets - 预选目标（Player 或 id）
     */
    announceSkillActivation(player, skillId, targets = []) {
        if (!player || !skillId || this.gameState === 'ended') return;
        const instance = this.skillRegistry?.getPlayerSkill?.(player, skillId);
        if (!instance && !this.skillRegistry?.hasPlayerSkill?.(player, skillId)) return;

        const key = `${player.id}|${skillId}`;
        const now = Date.now();
        const existing = this._skillAnnouncements.get(key);
        // 同一次发动内可能多次调用 announce（如 askSkillUse + 下游流程），短窗口内只播报一次；
        // 超过窗口视为新的发动，刷新记录并重新播报。
        if (existing && (now - existing) < 800) return;

        // 清理过期播报记录，避免技能取消后残留导致后续正式事件被误判为"已播报"
        for (const [k, at] of this._skillAnnouncements) {
            if (now - at > 10000) this._skillAnnouncements.delete(k);
        }
        this._skillAnnouncements.set(key, now);

        this.emit('skill_activated', {
            playerId: player.id,
            skillId,
            targets: (targets || []).map(t => (t && t.id !== undefined ? t.id : t)),
            announce: true
        });
    }

    /**
     * 清除技能动画提前播报记录（技能取消/失败时调用）
     */
    clearSkillAnnouncement(playerId, skillId) {
        if (!this._skillAnnouncements) return;
        this._skillAnnouncements.delete(`${playerId}|${skillId}`);
    }

    /**
     * 覆写事件发射：为"同一技能已提前播报"的正式 skill_activated 追加 announced 标记
     * 客户端据此跳过重复动画，但仍同步技能状态（使用次数/结果等）
     */
    emit(event, ...args) {
        // V10 时序统一（2026-12-08）：为所有游戏事件标注单调序列号与服务端时间戳。
        // 客户端据此测量回放滞后（replay lag），积压超阈值时进入快进模式追赶，
        // 保证玩家交互窗口与服务端计时对齐（详见 debug-online-turn-timing.md）。
        if (args.length > 0 && args[0] && typeof args[0] === 'object' && args[0]._seq === undefined) {
            if (this._eventSeq === undefined) this._eventSeq = 0;
            args[0] = { ...args[0], _seq: ++this._eventSeq, _ts: Date.now() };
        }
        if (event === 'skill_activated' && args[0] && typeof args[0] === 'object') {
            const data = args[0];
            if (!data.announce && data.skillId) {
                const key = `${data.playerId}|${data.skillId}`;
                // 1) 同一主动技激活内只允许一条正式事件：
                //    技能类在 onActivateSkill 内部 emit 后，框架收尾不再重复 emit；
                //    若技能类重复 emit，也在此丢弃，避免客户端动画播放两次。
                const activeState = this._skillActivationEmitState;
                if (activeState && activeState.playerId === data.playerId && activeState.skillId === data.skillId) {
                    if (activeState.emitted) return false;
                    activeState.emitted = true;
                } else {
                    // 2) 触发式技能没有 activateSkill 上下文：对同一技能的连续正式事件做短时去重
                    const now = Date.now();
                    const last = this._recentFormalSkillEmits.get(key);
                    if (last && (now - last) < 250) return false;
                    this._recentFormalSkillEmits.set(key, now);
                    if (this._recentFormalSkillEmits.size > 200) {
                        for (const [k, at] of this._recentFormalSkillEmits) {
                            if (now - at > 5000) this._recentFormalSkillEmits.delete(k);
                        }
                    }
                }
                const announceAt = this._skillAnnouncements && this._skillAnnouncements.get(key);
                if (announceAt && (Date.now() - announceAt) < 10000) {
                    // 保留播报记录：同一次发动中技能类可能多次 emit（如酒诗 + 转化用牌），
                    // 全部标记 announced=true，客户端只同步状态不重复播放动画。
                    args[0] = { ...data, announced: true };
                }
            }
        }
        return super.emit(event, ...args);
    }

    get testMode() {
        return this._testMode;
    }

    set testMode(value) {
        this._testMode = !!value;
        // 开启测试标志时自动启用快速模式
        if (this._testMode) {
            this.fastMode = true;
        }
    }

    aiThinkTime(base = 800, variance = 400, min = 400) {
        const time = base + (Math.random() - 0.5) * variance * 2;
        return Math.max(time, min);
    }

    async aiWait(base = 800, variance = 400, min = 400) {
        if (this.fastMode) return;
        await this.sleep(this.aiThinkTime(base, variance, min));
    }

    initGame(room, heroSelectMode = 'random') {
        this.cancelAllInteractions('game_reset');
        this.interactionBacklog = [];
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
        // 死代码清理（2026-07-21 Bug 16）：luoyiPlayers 已由 LuoyiSkill 改用 player.markers.luoyi.active 自管
        this.skipPlayPhasePlayers.clear();
        this.skipDrawPhasePlayers.clear();
        this.jiuUsedPlayers.clear();
        // 修复（2026-07-21 Bug 3）：同步清空 jiuBuffPlayers
        this.jiuBuffPlayers.clear();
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
        // 第 31 批 P31a（2026-06-15）：新建回血系统
        // - 唯一回血入口 healAsync（参照 P5 摸牌流程统一 drawCardsAsync 思路）
        // - 时点链：beforeHeal → modifyHealAmount → 实际回血 → afterHeal
        // - 13 处回血代码统一迁移（GameEngine 5 处 + 7 个技能类 + 1 个装备类）
        // - 桃园作为锦囊 AOE 处理保留在 executeTaoyuan，每目标回血调底层 healSystem
        // - 酒在濒死时回 1 点（用户确认）走 healSystem；出牌阶段酒仅设 buff
        this.healSystem = new HealSystem(this);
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
        // Bug 12（2026-07-25）：新建武将状态系统（复原武将牌公共接口）
        // - 用户决策：武将重置是规则上的操作，需抽象到合适的系统中
        // - 提供 resetHeroCardAsync 公共接口，复合 FlipStateSystem + ChainStateSystem
        // - 当前调用方：NiepanSkill（涅槃）步骤 b "复原武将牌"
        // - 未来扩展：可能用于其他觉醒技/限定技的武将牌复原场景
        // - 时点设计：未来添加 beforeResetHeroCard/afterResetHeroCard（当前不实现）
        this.heroStateSystem = new HeroStateSystem(this);
        // 第 32 批 P33a（2026-06-15）：卡牌查询服务（getTargetCards/removeCardFromTarget）
        // - 跨系统复用的卡牌查询/操作工具
        // - 供 TrickSystem（过河拆桥/顺手牵羊）、未来 CardQuery 统一入口使用
        this.cardQueryService = new CardQueryService(this);
        // 第 32 批 P33b（2026-06-15）：锦囊系统（顶层路由 + 3 子系统）
        // - 13 种锦囊（无中生有/过河拆桥/顺手牵羊/决斗/火攻/铁索连环/五谷/借刀/南蛮/万箭/桃园/乐不思蜀/兵粮寸断/闪电）
        // - 子系统：ImmediateTrickSystem / AOETrickSystem / DelayTrickSystem
        // - GameEngine.executeXxx 改为薄委托，逻辑全在子系统
        this.trickSystem = new TrickSystem(this);
        // 第 35 批 P34+P35 合并（2026-06-15）：死亡系统
        // - 合并 DyingSystem + DeathSystem 为一个类（用户决策）
        // - 濒死救援循环（rescueDyingAsync）+ 死亡清理（processPlayerDeath）
        // - 4 个时点：onDying / onDyingAskCard / onDyingAskSpecialty / onDeath
        // - GameEngine 顶层保留薄委托 rescueDyingAsync / processPlayerDeath
        // - P35b 命名一致性（2026-06-15）：与 HealSystem.healAsync / TrickSystem.executeXxx 对齐
        this.deathSystem = new DeathSystem(this);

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
                }, this.fastMode ? 0 : this.aiThinkTime(3000, 2000, 2000));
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
                }, this.fastMode ? 0 : this.aiThinkTime(1000, 500, 500));
            }
        }
    }

    completeHeroSelection() {
        console.log(`[completeHeroSelection] Starting completion. heroSelectResults.size: ${this.heroSelectResults.size}, players.length: ${this.players.length}`);
        for (const p of this.players) {
            console.log(`[completeHeroSelection] Player: id=${p.id}, name=${p.name}, isDualHeroMode=${p.isDualHeroMode}, dualHeroSubMode=${p.dualHeroSubMode}, heroKey=${p.heroKey}, heroKeys=`, p.heroKeys, `hp=${p.hp}, maxHp=${p.maxHp}`);
        }
        this.log('所有玩家已完成选将', 'system');

        // 修复（2026-07-16 Bug #3，2026-07-16 用户修正）：双暗将模式下主公开局只亮主将，emit 亮将事件通知客户端
        //   initializePlayerHero 中已调用 player.revealHero('primary') 亮明主公主将，
        //   此处补发 hero_revealed 事件，让客户端同步显示
        //   用户修正（2026-07-16）：主公只需亮主将，副将保持暗将
        if (this.isDualHeroMode && this.dualHeroSubMode === 'an') {
            const lord = this.players.find(p => p.role === 'lord');
            if (lord && lord.isDualHeroMode) {
                const heroInfo = lord.heroes.find(h => h.slot === 'primary');
                if (heroInfo && heroInfo.status === 'revealed') {
                    const heroName = heroInfo.data?.name || heroInfo.key;
                    this.log(`${this.getPlayerLogName(lord)} 亮出主将：${heroName}（主公开局明将）`, 'skill', { playerId: lord.id, heroKey: heroInfo.key, slot: 'primary', reason: 'lord_init' });
                    this.emit('hero_revealed', {
                        playerId: lord.id,
                        heroKey: heroInfo.key,
                        slot: 'primary',
                        heroName,
                        isFirstReveal: false,
                        reason: 'lord_init',
                        timing: 'lord_init',
                        gameState: this.getGameState()
                    });
                }
            }
        }

        this.dealInitialCards();

        // testMode：游戏开始时输出游戏模式与各身份/队伍人数信息
        this._logGameModeInfo('游戏开始');

        // 第 37 批新增：技能共享挂载
        // 将声明了 shareScope 的技能挂载到符合条件的其他玩家
        // 例如：黄天（张角主公技）共享给其他群势力角色，使其可主动发动
        if (this.skillRegistry && typeof this.skillRegistry.shareSkillsToPlayers === 'function') {
            this.skillRegistry.shareSkillsToPlayers();
        }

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
                    name: heroData.name,
                    hp: heroData.hp,
                    gender: heroData.gender,
                    faction: heroData.faction,
                    skills: heroData.skills || heroData.skillIds || []
                });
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
                    // 修复（2026-07-16 Bug #3，2026-07-16 用户修正）：双暗将模式下主公开局只亮主将
                    //   根因：原代码仅给主公 maxHp+1，但未亮明武将，导致主公武将状态为暗将，
                    //         maxHp 初始为 3（暗将默认值）而非正确的主将hp+1
                    //   修复：主公且双暗将模式时，调用 revealHero('primary') 亮明主将，
                    //         revealHero 内部会正确计算 maxHp（含主公+1），无需额外 maxHp+=1
                    //   用户修正（2026-07-16）：主公只需亮主将，副将保持暗将，后续按正常亮将流程触发
                    if (player.role === 'lord' && dualHeroSubMode === 'an') {
                        player.revealHero('primary');
                    } else if (player.role === 'lord') {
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
        // 游戏结束后不再做武将信息隐藏：所有玩家都应能看到对手的真实武将
        // （客户端在结算界面需要渲染所有玩家的真实头像）
        const isGameOver = this.gameState === 'ended';

        const players = this.players.map(p => {
            const state = p.serializeState();
            if (viewerId && p.id !== viewerId) {
                state.handCardCount = state.handCards ? state.handCards.length : 0;
                state.handCards = undefined;
                delete state.handCards;

                if (!isGameOver && p.isDualHeroMode && p.dualHeroSubMode === 'an') {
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
                } else if (isGameOver && p.isDualHeroMode && p.dualHeroSubMode === 'an') {
                    // 游戏结束后：暴露所有武将的真实 key/name/avatar/hp/faction/gender
                    // 用于客户端结算界面渲染未亮将的武将头像（用户硬约束：不播亮将动画，仅在结算界面展示头像）
                    state.heroes = p.heroes.map(h => ({
                        key: h.key,
                        name: h.data?.name,
                        avatar: h.data?.avatar,
                        hp: h.data?.hp,
                        faction: h.data?.faction,
                        gender: h.data?.gender,
                        status: h.status,
                        slot: h.slot
                    }));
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
            // 当前回合玩家状态快照（供 context_rules 判断"是否可用杀""是否已用酒"等）
            // 仅记录当前回合玩家的数据，非当前回合玩家不受此约束
            // 修复（2026-07-21 Bug 3）：jiuUsed 改为读 jiuBuffPlayers
            //   原读 jiuUsedPlayers.has：在出杀消耗 buff 后会变 false，但限次仍 true
            //   AI 决策关心"是否有酒 buff 待消耗"（决定是否先用酒再出杀），应读 jiuBuffPlayers
            currentPlayer: {
                id: this.getCurrentPlayer()?.id,
                shaUsed: this.shaCount.get(this.getCurrentPlayer()?.id) || 0,
                jiuUsed: this.jiuBuffPlayers.has(this.getCurrentPlayer()?.id) || false
            },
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
        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTimingSync 阶段2 统一派发
        //   原实现：triggerTimingSync('modifyDistance') + dispatchTiming('modifyDistance', from) + dispatchTiming('modifyDistance', to)
        //   问题：与阶段2 重复派发（阶段2 已遍历所有玩家，含 from 和 to）
        //         会导致 -1马/+1马 被计算两次（distance 多 -1 / 多 +1）
        //   修复：阶段2 自动按座次逆时针遍历所有玩家
        //         HorsePlusSkill.onModifyDistance 内部判断 ctx.to === self（仅 to 装备者触发）
        //         HorseMinusSkill.onModifyDistance 内部判断 ctx.from === self（仅 from 装备者触发）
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
        return this.turnManager.startTurn();
    }

    resetTurnLimits(player) {
        return this.turnManager.resetTurnLimits(player);
    }

    getHandLimit(player) {
        return this.turnManager.getHandLimit(player);
    }

    getSkillLimit(skillId) {
        return this.turnManager.getSkillLimit(skillId);
    }

    getSkillUsedCount(playerId, skillId, scope) {
        return this.turnManager.getSkillUsedCount(playerId, skillId, scope);
    }

    /**
     * 判断本回合是否已使用过某技能（布尔语义，供技能类调用）
     */
    hasUsedSkillThisTurn(playerId, skillId, scope) {
        return this.turnManager.getSkillUsedCount(playerId, skillId, scope) > 0;
    }

    recordSkillUsed(playerId, skillId, scope) {
        return this.turnManager.recordSkillUsed(playerId, skillId, scope);
    }

    checkSkillLimit(skillId, playerId) {
        return this.turnManager.checkSkillLimit(skillId, playerId);
    }

    /**
     * 标记限定技已使用（供技能类调用）
     * 语义等同 recordSkillUsed，名字更符合限定技场景
     */
    markSkillLimit(skillId, playerId) {
        return this.turnManager.recordSkillUsed(playerId, skillId);
    }

    async triggerTiming(timing, context = {}, options = {}) {
        // 第 25 批守卫（2026-07-09）：游戏结束后不再触发任何时点
        // 设计：统一在时点入口拦截，避免技能类各自检查 gameState 漏检
        if (this.gameState === 'ended') return;
        this.emit('timing', { timing, ...context });

        // ===== 阶段 1：系统级 timingHandlers（公共逻辑/占位/特殊拦截）=====
        // 这层不再负责多玩家遍历，只做系统级公共处理（如桃救援完杀拦截、聚合接口等）
        const handlers = this.timingHandlers[timing];
        if (handlers && handlers.length > 0) {
            for (const handlerInfo of [...handlers]) {
                const handler = typeof handlerInfo === 'function' ? handlerInfo : handlerInfo.handler;
                await handler.call(this, context);
                if (context && context.cancelled) return;
            }
        }

        // ===== 阶段 2：按座次逆时针遍历玩家，调 dispatchTiming（统一多玩家分发）=====
        // 官方规则对齐（2026-07-25 架构修复）：
        //   当一名角色死亡/受到伤害/进入濒死等时机，若有多名角色的技能在同一时机触发，
        //   从当前正进行回合的角色开始，按逆时针方向（座位次序）依次决定是否发动/触发技能。
        //   本架构一次实现：所有 triggerTiming 调用自动按座次遍历，未来注册新技能无需改架构。
        //   技能类内部自行判断是否触发（避免系统层硬编码技能名/条件）。
        //
        // options 参数：
        //   - includeDead: 是否包含已死亡玩家（onDeath 时为 true，包含当前死亡者）
        //   - skipPredicate: 额外跳过判断 (player) => boolean
        //   - startPlayer: 起始玩家（默认当前回合角色）
        //   - skipPlayerDispatch: 是否跳过玩家遍历（纯系统级时点用，如 onActivateSkill）
        if (options.skipPlayerDispatch) return;
        if (context && context.cancelled) return;
        if (!this.skillRegistry?.dispatchTiming) return;

        const includeDead = options.includeDead === true;
        const skipPredicate = options.skipPredicate;
        const startPlayer = options.startPlayer || this.getCurrentPlayer();
        const startIndex = startPlayer ? this.players.indexOf(startPlayer) : 0;
        const playersCount = this.players.length;

        for (let i = 0; i < playersCount; i++) {
            const idx = (startIndex + i) % playersCount;
            const p = this.players[idx];
            if (!includeDead && p.isDead) continue;
            if (typeof skipPredicate === 'function' && skipPredicate(p)) continue;
            await this.skillRegistry.dispatchTiming(timing, context, p);
            if (context && context.cancelled) return;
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
            if (SHA_KEYS.includes(c.key)) {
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
     * 用于判断 shaLimit（canUseCard 预检查 / AI 候选过滤）
     *
     * 数据源：this.shaCount（Map<playerId, number>）
     *   - 由 ShaUseSystem.execute（单目标杀）/ executeCardEffect（多目标杀）递增
     *   - 由 TurnManager.startTurn / resetTurnLimits 重置为 0
     *   - 与 ShaUseSystem.execute 内的检查读取同一字段，保证一致性
     */
    getCurrentShaCount(player) {
        return this.shaCount?.get(player.id) || 0;
    }

    /**
     * 获取玩家可以出的杀的数量
     * = max(0, getShaLimit(player) - getCurrentShaCount(player))
     */
    getAvailableShaCount(player) {
        return Math.max(0, this.getShaLimit(player) - this.getCurrentShaCount(player));
    }

    /**
     * 卡牌使用资格检查（同步、无副作用）
     *
     * 统一入口：AI（ActionDecisionEngine）和真实玩家（useCard）共用同一套资格性检查。
     * 与 SkillRegistry.canUseSkill 对称：canUseSkill 管技能，canUseCard 管卡牌。
     *
     * 设计边界：
     *   - 资格性检查（在此处）：与具体目标无关，可在选目标前判定
     *     （玩家状态/回合/response牌/杀次数/requiresHpLtMax/桃阶段）
     *   - 目标性检查（不在此处）：需要具体目标
     *     （距离/canBeTargetedByCard），由 getValidTargets/_getValidCardTargets 处理
     *   - 时点取消（不在此处）：beforeUseCard 等异步时点，由 useCard 内部处理
     *
     * @param {Player} player - 使用者
     * @param {Card} card - 卡牌
     * @param {object} options
     *   - useAs {string} 转化后的卡牌 key（武圣/龙胆/朱雀羽扇）
     *   - isVirtualCard {boolean} 是否虚拟牌（酒诗等"视为使用"）
     *   - skipPhaseCheck {boolean} 跳过回合检查（响应场景，如闪响应杀）
     * @returns {{ ok: boolean, reason?: string }}
     */
    canUseCard(player, card, options = {}) {
        const { useAs = null, isVirtualCard = false, skipPhaseCheck = false, isDying = false } = options;

        // ===== 1. 游戏状态 =====
        if (this.gameState === 'ended') return { ok: false, reason: '游戏已结束' };
        if (!player) return { ok: false, reason: '玩家不存在' };
        if (player.isDead) return { ok: false, reason: '玩家已死亡' };

        // ===== 2. 回合检查（出牌阶段主动使用时）=====
        if (!skipPhaseCheck) {
            const currentPlayer = this.getCurrentPlayer();
            if (!currentPlayer) return { ok: false, reason: '无当前回合玩家' };
            if (player.id !== currentPlayer.id && this.phase === GAME_PHASES.PLAY) {
                return { ok: false, reason: '不是你的回合' };
            }
            if (currentPlayer.isDead) return { ok: false, reason: '当前回合玩家已死亡' };
        }

        // ===== 3. 卡牌有效性 =====
        if (!isVirtualCard) {
            if (!card) return { ok: false, reason: '卡牌无效' };
        } else {
            if (!card || !card.key) return { ok: false, reason: '虚拟牌无效' };
        }

        // ===== 4. 响应牌检查（虚拟牌无 usageType，跳过）=====
        if (!isVirtualCard && card.usageType === 'response' && !useAs) {
            return { ok: false, reason: '此牌只能在被使用锦囊牌时响应使用' };
        }

        // ===== 5. 基于 effectiveKey 的检查（转化技 useAs 优先）=====
        const effectiveKey = useAs || card.key;

        // 5.1 杀次数检查（sha/huosha/leisha 共享配额）
        if (SHA_KEYS.includes(effectiveKey)) {
            // 第 30 批修复（2026-07-09）：天义拼点失败后禁止出杀
            //   原 canUseCard 不检查 shaDisabled，导致 AI 可以尝试出杀到 executeSha 才被拒
            //   应在 canUseCard 阶段拦截，避免"使用了杀→使用失败"的无意义流程
            // 修复（2026-07-14）：player.shaDisabled 迁移到 markers.tianyi.shaDisabled
            //   改走 SkillRegistry.isShaDisabled 聚合查询（与 getShaUsageLimit 风格统一）
            if (this.skillRegistry?.isShaDisabled?.(player)) {
                return { ok: false, reason: '天义拼点失败，本回合不能使用杀' };
            }
            const available = this.getAvailableShaCount(player);
            if (available <= 0) return { ok: false, reason: '杀的使用次数已用尽' };
        }

        // 5.2 数据驱动前置条件（CARD_TABLE 声明）
        // 官方规则：出牌阶段桃仅在 HP < maxHp 时可使用（满体力时无效果，不应浪费）
        // 修复（2026-07-22 B02）：濒死救援场景跳过此检查
        //   根因：canUseCard 用"使用者"的 hp 判断满血，但濒死救援时使用者（如华佗急救）可能满血，
        //         而目标（濒死角色）hp<=0。此时应跳过使用者的满血检查，让桃/急救正常使用。
        //   修复：isDying=true 时跳过 requiresHpLtMax 检查（与 HealSystem.healAsync 的 isDying 路径一致）。
        const entry = CARD_TABLE[effectiveKey];
        if (entry?.requiresHpLtMax && !isDying && player.hp >= player.maxHp) {
            return { ok: false, reason: '体力已满，无法使用桃' };
        }

        // 5.3 酒每回合限一次（官方规则：每回合限用一次）
        // 仅对"出牌阶段主动使用"生效；濒死时使用酒回血不受此限制（走 dying 路径，不经 canUseCard）
        if (effectiveKey === 'jiu' && this.jiuUsedPlayers?.has(player.id)) {
            return { ok: false, reason: '酒每回合限用一次' };
        }

        // ===== 6. 使用者自身锁定技限制（目标为自己的卡牌）=====
        // 修复（2026-07-13）：原 canUseCard 不检查使用者自身的锁定技（如帷幕），
        //   导致 executeAntiWasteStrategy 弃牌防浪费路径绕过帷幕检查，
        //   贾诩会使用黑色闪电（目标为自己），但帷幕应阻止其成为黑色锦囊的目标。
        //   官方规则：帷幕"不能成为黑色锦囊牌的目标"，闪电使用时目标为自己，故被帷幕阻止。
        //   复用 SkillRegistry.canBeTargetedByCard 统一查询接口（不重复造轮子）。
        //   主路径 _collectCardCandidates 已通过 _getValidCardTargets 检查此条件，
        //   此修复使 executeAntiWasteStrategy 路径也走同一检查（统一入口）。
        //   AOE 卡牌目标为所有玩家，不在此检查范围内（使用者自身被过滤不影响其他目标）。
        // 修复（2026-07-24 BUG-006）：转化技场景用转化后卡牌（effectiveKey）的属性判断，
        //   而非源牌属性。原实现用 card.needTarget/card.type 判断，当国色将♦闪（needTarget:false）
        //   当乐不思蜀（needTarget:true）使用时，错误地把转化技当作"目标为自己"触发自身锁定技检查。
        //   修复后：优先查 CARD_TEMPLATES[effectiveKey] 的属性，无匹配时回退源牌属性。
        if (!isVirtualCard) {
            const effectiveTemplate = CARD_TEMPLATES[effectiveKey];
            const isSelfTargeted = effectiveTemplate
                ? (effectiveTemplate.needTarget === false || effectiveTemplate.type === 'equip')
                : (card.needTarget === false || card.type === 'equip');
            const isAoeCard = entry?.isAoe === true;
            if (isSelfTargeted && !isAoeCard) {
                const registry = this.skillRegistry;
                if (registry && typeof registry.canBeTargetedByCard === 'function') {
                    try {
                        if (!registry.canBeTargetedByCard(player, effectiveKey, card, { source: player })) {
                            return { ok: false, reason: '被自身锁定技阻止' };
                        }
                    } catch (_e) {
                        // 钩子异常保守放行（不因技能查询异常误拦合法卡牌）
                    }
                }
                // 架构修复（P0，2026-07-26）：自目标延时锦囊（闪电）补 hasSameDelayTrick 检查
                //   根因：闪电 needTarget=false，canUseCard 自目标分支只查 canBeTargetedByCard，
                //   漏查 hasSameDelayTrick，导致 AI/玩家在判定区已有闪电时仍能通过 canUseCard 校验
                //   修复：复用 DelayTrickSystem 公共方法，与 getValidTargets 路径对齐
                const delaySys = this.trickSystem?.delayTrickSystem;
                if (delaySys?.isDelayTrick(effectiveKey) && delaySys.hasSameDelayTrick(player, effectiveKey)) {
                    return { ok: false, reason: '自身判定区已有相同延时锦囊，无法叠加' };
                }
            }
        }

        return { ok: true };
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
        return this.turnManager.executeJudgePhase(player);
    }

    async performJudge(player, judgeCard) {
        return this.judgeSystem.performJudge(player, judgeCard);
    }

    /**
     * 无懈可击判定（全局模式）
     * 委托给 WuxieSystem 统一处理（详见 WuxieSystem.execute）
     * @param {Object} sourcePlayer   卡牌使用者（可为 null）
     * @param {string} cardName       被抵消的卡名
     * @param {Object|null} targetPlayer  目标玩家
     * @param {Object} [options]      评估上下文（cardKey/card/futureTargets/index/total/originalContext）
     * @returns {boolean} true=无懈可击生效（卡牌被抵消）；false=无懈可击未生效（卡牌继续生效）
     */
    async askForWuxie(sourcePlayer, cardName, targetPlayer = null, options = {}) {
        return this.wuxieSystem.execute(sourcePlayer, cardName, targetPlayer, options);
    }

    /**
     * 无懈可击判定（目标模式）
     * 委托给 WuxieSystem 统一处理（详见 WuxieSystem.execute）
     * 当前实现与 askForWuxie 等价（targetPlayer 仅影响消息文案，不影响逻辑）
     * 保留为独立方法是为了调用方语义清晰 + 未来可能扩展差异
     * @param {Object} [options]      评估上下文（cardKey/card/futureTargets/index/total）
     */
    async askForWuxieForTarget(sourcePlayer, cardName, targetPlayer, options = {}) {
        return this.wuxieSystem.execute(sourcePlayer, cardName, targetPlayer, options);
    }

    async handleWuxieEffect(player, judgeCard) {
        if (judgeCard.key === 'shandian') {
            this.moveShandianToNext(player, judgeCard);
        } else {
            await this.discardCards([judgeCard], player);
        }
        // 第 31 批修复（2026-07-10）：移除冗余日志
        // 原问题：WuxieSystem 已输出"X 使用【无懈可击】抵消了【Y】对 Z 的效果"日志（含使用者和目标），
        //   此处再输出"【Y】被无懈可击抵消"是重复信息，且时序在 moveShandianToNext 之后（闪电移到下一判定区），
        //   导致"被抵消"日志出现在"移到下一判定区"之后，时序倒置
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
            this.gameWinner = 'none';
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
            // testMode：每轮开始时输出游戏模式与各身份/队伍存活人数信息
            this._logGameModeInfo(`第${this.turnCount}轮`);
        }
    }

    async executeDrawPhase(player) {
        return this.turnManager.executeDrawPhase(player);
    }

    async executePlayPhase(player) {
        return this.turnManager.executePlayPhase(player);
    }

    /**
     * 出牌阶段内玩家完成一次有效操作后重置出牌倒计时（延长出牌时间）。
     * 仅在当前玩家仍处于出牌阶段且无挂起交互时生效。
     */
    refreshPlayPhaseTimeout() {
        if (this.turnManager && typeof this.turnManager.refreshPlayPhaseTimeout === 'function') {
            this.turnManager.refreshPlayPhaseTimeout();
        }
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
        if (!isShaCard(card)) return [];

        const modifiers = [];

        // 修复（2026-07-14）：天义 modifier 迁移到 TianyiSkill.onSelectTargets_Filter
        //   通过 selectTargets_filter 时点让技能自管 push modifier（与方天画戟风格一致）
        //   原硬编码读 player.tianyiActive && player.tianyiWon 已删除

        // P1 完成版（2026-06-13）：方天画戟改为 dispatchTiming
        // FangtianSkill.onSelectTargets_Filter 处理 handCards.length === 1 判定
        // 旧内联代码已删除（GameEngine.js:1354-1362）
        // 架构统一（2026-07-25）：改为 triggerTimingSync 入口，由阶段2 统一派发
        //   原实现：直接 dispatchTiming('selectTargets_filter', filterCtx, player)
        //   问题：绕过 triggerTiming 入口，违反统一入口原则
        //   修复：改用 triggerTimingSync（FangtianSkill.onSelectTargets_Filter 是 sync 方法），
        //         阶段2 自动按座次逆时针遍历所有玩家（含 player 自己）
        //         FangtianSkill.onSelectTargets_Filter 内部判断 self === ctx.player + handCards.length === 1
        const filterCtx = { player, handCards: player.handCards, modifiers };
        this.triggerTimingSync('selectTargets_filter', filterCtx);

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
        if (SHA_KEYS.includes(cardKey)) {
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

            if (SHA_KEYS.includes(cardKey)) {
                if (!this.isInAttackRange(player, target) && !ignoreDistance) isValid = false;
            } else {
                // 数据驱动距离限制（Part A 改造 2026-07-23）
                //   原实现：硬编码 if (cardKey === 'shunshou') / if (cardKey === 'bingliang')
                //   新实现：复用 CARD_TABLE.range 字段，shunshou/bingliang 配置 range:1
                //   其他锦囊默认无 range 字段 = 无距离限制
                //   奇才技能通过 modifyCardRange 时点设置 noDistanceLimit=true 跳过限制
                const cardRange = CARD_TABLE[cardKey]?.range;
                if (typeof cardRange === 'number' && !noDistanceLimit && distance > cardRange) {
                    isValid = false;
                }
            }

            // 数据驱动目标前置条件（CARD_TABLE 声明）
            // 修复（2026-07-14，Bug 9）：火攻目标必须有手牌（官方规则：目标需展示一张手牌）
            //   客户端 targetFilter:'anyWithHandCards' 已强制此规则，服务端在此对齐
            //   复用 requiresHpLtMax 同款数据驱动模式（不硬编码卡牌名）
            if (isValid) {
                const cardEntry = CARD_TABLE[cardKey];
                if (cardEntry?.requiresTargetHandCards && (target.handCards || []).length === 0) {
                    isValid = false;
                }
            }

            // 修复（2026-07-21 Bug 10）：延时锦囊目标前置过滤
            //   根因：getValidTargets 未过滤"判定区已有同名延时锦囊"的目标，AI/玩家选到无效目标后
            //         useCard 才在 executeDelayTrick 中拒绝，造成"使用了XXX失败"冗余日志和卡牌回滚开销。
            //   修复：在目标选择阶段前置过滤，复用 DelayTrickSystem.hasSameDelayTrick 公共方法。
            //   官方规则：同一目标判定区不能有两张同名延时锦囊（含闪电）。
            if (isValid && this.trickSystem?.delayTrickSystem?.isDelayTrick(cardKey)) {
                if (this.trickSystem.delayTrickSystem.hasSameDelayTrick(target, cardKey)) {
                    isValid = false;
                }
            }

            if (isValid) {
                // 修复（2026-07-09）：接入 canBeTargetedByCard 聚合查询接口
                // 原因：空城、谦逊、帷幕等锁定技应在目标选择阶段就过滤，而非使用后拦截
                //   原实现只检查距离，未调用技能查询接口，导致空城诸葛亮被选为杀目标后
                //   先输出"使用了【杀】"日志再被空城拦截回滚，时序违反官方规则
                // 复用 SkillRegistry.canBeTargetedByCard 聚合接口（无副作用纯查询）
                const ctx = { source: player, card, cardKey };
                if (this.skillRegistry && typeof this.skillRegistry.canBeTargetedByCard === 'function') {
                    const canBeTargeted = this.skillRegistry.canBeTargetedByCard(target, cardKey, card, ctx);
                    if (!canBeTargeted) {
                        isValid = false;
                    }
                }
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
        return this.turnManager.executeDiscardPhase(player);
    }

    async useCard(playerId, cardId, targetIds = [], additionalData = {}) {
        const player = this.getPlayer(playerId);
        if (!player) return { success: false, error: '玩家不存在' };

        // 虚拟牌支持（2026-06-28）：酒诗等"视为使用卡"技能可传 additionalData.virtualCard
        // 虚拟牌不消耗手牌，但仍走 useCard 完整流程（card_played/card_use/afterUseCard/executeCardEffect）
        // 与武圣/龙胆"asCard 实牌转换"模式统一：都走 useCard，区别仅在于是否消耗源牌
        const virtualCard = additionalData.virtualCard || null;
        const isVirtualCardUse = !!virtualCard;

        // 装备源牌支持（2026-07-21）：国色/急救等转化技可将装备区牌当目标牌使用
        // 装备源牌走 discardEquip 消耗（而非 useCardFromHand），但仍走 useCard 完整流程
        // 与手牌源牌/虚拟牌模式统一：都走 useCard，区别仅在于消耗方式
        const fromEquip = additionalData.fromEquip === true;

        let card;
        if (isVirtualCardUse) {
            // 虚拟牌：由调用方构造（如酒诗的虚拟酒牌），不查手牌
            card = virtualCard;
            if (!card || !card.key) return { success: false, error: '虚拟牌无效' };
        } else if (fromEquip) {
            // 装备源牌：从装备区查找
            const equips = player.equipments || {};
            card = Object.values(equips).find(c => c && c.id === cardId);
            if (!card) return { success: false, error: '装备区不存在该牌' };
        } else {
            // 实牌：从手牌查找
            card = player.handCards.find(c => c.id === cardId);
            if (!card) return { success: false, error: '手牌不存在' };
        }

        let useAs = additionalData.useAs || null;
        let convertedBy = additionalData.convertedBy || null;
        const actionType = additionalData.actionType || ACTION_TYPES.USE;
        let cardKey = card.key;
        let effectiveCardName = card.name || cardKey;

        // 统一资格性检查（复用 canUseCard 统一入口）
        // 修复三项遗漏：单目标杀次数/requiresHpLtMax/回合检查
        // AI 和真实玩家共用同一套检查，避免双端不一致
        // 修复（2026-07-21 Bug 1）：透传 skipPhaseCheck 给 canUseCard
        //   根因：急救/酒诗等转化技在回合外场景调用 useCard 时，canUseCard 未收到 skipPhaseCheck，
        //         默认执行回合检查并拒绝（"不是你的回合"），导致急救完全失效。
        //   修复：从 additionalData 透传 skipPhaseCheck，让 canUseCard 跳过回合检查（响应场景统一）。
        // 修复（2026-07-22 B02）：透传 isDying 给 canUseCard
        //   根因：canUseCard 的 requiresHpLtMax 检查用使用者 hp 判断满血，濒死救援时使用者可能满血，
        //         导致急救/桃被拒绝（"体力已满"）。修复：透传 isDying 让 canUseCard 跳过此检查。
        const usable = this.canUseCard(player, card, {
            useAs,
            isVirtualCard: isVirtualCardUse,
            skipPhaseCheck: additionalData.skipPhaseCheck === true,
            isDying: additionalData.isDying === true
        });
        if (!usable.ok) return { success: false, error: usable.reason };

        const targets = (targetIds || []).map(tid => this.getPlayer(tid)).filter(p => p);

        // 架构修复（P0，2026-07-26）：目标存活前置校验
        //   根因：activateSkill 入口和 useCard 入口解析 targetIds 时仅过滤 null，未过滤 isDead，
        //   导致客户端/AI 传入死亡 targetId 时，源牌被 useCardFromHand 消耗后才被
        //   ShaUseSystem.execute 等子系统拦截，造成回滚副作用（卡牌属性污染、时点不可逆）
        //   修复：在源牌消耗前统一拦截，覆盖所有走 useCard 的卡牌（含转化技/未来新增）
        //   桃/急救的濒死救援场景（isDying=true）目标 hp 可能为 0 但 isDead=false，不受影响
        if (targets.length > 0 && targets.some(t => t.isDead)) {
            return { success: false, error: '目标已死亡' };
        }

        // 架构修复（H4，2026-07-27 + H1，2026-07-29）：自身使用类卡牌（usageType==='self'）目标校验
        //   H4 根因：桃、酒等自身使用卡牌的 useCard 入口缺少目标校验，
        //         AI 决策或客户端传入他人 targetId 时，会错误地对他人使用桃/酒。
        //         官方规则：桃只能对自己使用（出牌阶段），酒只能对自己使用。
        //   H1 根因（2026-07-29）：转化技（奇袭/连环/国色/武圣）源牌可能是 酒/桃/无中生有
        //         （usageType='self'），但转化后目标卡牌 usageType 是 'target'/'delay'。
        //         原校验用 card.usageType（源牌）会错误拒绝转化技（40 场测试 17 次误拒）。
        //   修复：用 effectiveKey 查询 CARD_TEMPLATES 获取转化后卡牌的 usageType。
        //         复用 CARD_TEMPLATES（Deck.js）数据驱动，不硬编码卡牌 key。
        //         与 canUseCard 第 1228-1229 行的 effectiveKey 模式对齐（统一入口统一模式）。
        //         濒死场景（isDying=true）允许对他人使用桃/急救（官方规则：濒死时桃可救任何角色）。
        const isDying = additionalData.isDying === true;
        const effectiveUsageType = (useAs && CARD_TEMPLATES[useAs]?.usageType) || card.usageType;
        if (effectiveUsageType === 'self' && targets.length > 0 && !isDying) {
            const invalidTarget = targets.find(t => t.id !== playerId);
            if (invalidTarget) {
                return { success: false, error: `${card.name || card.key}只能对自己使用` };
            }
        }

        // Bug #7 修复（2026-07-15）：AOE 卡牌使用时填充受影响目标到 targetIds
        // 原问题：AOE 卡牌 needTarget=false，调用方不传 targetIds，导致 card_use 事件 targets 字段为空
        //   （99.3% AOE 记录的 targetRoles 缺失）
        // 修复：检测 AOE 卡牌（复用 card.usageType === 'aoe' 数据驱动判断，不硬编码卡牌 key），
        //       填充所有其他存活玩家作为目标（用于事件记录/日志统计）
        //       复用 getCounterClockwiseTargets 统一入口（逆时针座次，不含使用者）
        // 注意：targets 数组不更新（const），AOE 子系统内部自行计算目标，不依赖此变量
        if (card.usageType === 'aoe' && targetIds.length === 0) {
            targetIds = this.getCounterClockwiseTargets(player).map(t => t.id);
        }

        if (!isVirtualCardUse) {
            if (card.needTarget && targets.length === 0 && card.usageType === 'target' && additionalData.usageType !== 'recast') {
                return { success: false, error: '需要选择目标' };
            }
        }

        // 双暗将模式：用牌前主动亮将询问（2026-07-16）
        // 马术/奇才/咆哮等锁定技的效果作用于距离检查/次数检查阶段，
        // 早于 beforeUseCard 时点，需在此处询问亮将，亮将后技能自然生效
        // 通过 getRevealableSkillsForCardUse 查询接口获取技能列表，不硬编码技能名
        await this.askRevealHiddenSkillsForCardUse(player, card, useAs || cardKey);

        // 目标距离合法性校验（2026-06-29 修复顺手牵羊/兵粮寸断距离 bug）
        // 规则：
        //   - 杀/火杀/雷杀：必须在攻击范围内（isInAttackRange）
        //   - 顺手牵羊：距离必须为 1
        //   - 兵粮寸断：距离必须为 1
        //   - 奇才技能：所有锦囊牌无视距离（getValidTargets 内部已处理 noDistanceLimit）
        // 复用 getValidTargets 逻辑，避免重复实现距离计算
        // DISTANCE_LIMITED_CARDS 从 BaseSkill 导入（避免硬编码卡牌 key 清单）
        const effectiveKey = useAs || cardKey;
        if (!isVirtualCardUse && DISTANCE_LIMITED_CARDS.includes(effectiveKey) && targets.length > 0) {
            const validTargets = this.getValidTargets(playerId, effectiveKey, card);
            const validTargetIds = new Set(validTargets.map(t => t.id));
            const invalidTarget = targets.find(t => !validTargetIds.has(t.id));
            if (invalidTarget) {
                const distance = this.calculateDistance(player, invalidTarget);
                return { success: false, error: `目标${invalidTarget.name}距离为${distance}，不在合法范围内` };
            }
        }

        // P1 完成版（2026-06-13）：朱雀羽扇改为 dispatchTiming
        // ZhuqueSkill.onUseShaConvert 处理 card.key === 'sha' 路径，AI/人类分支由技能类自行处理
        // 旧内联代码已删除（GameEngine.js:1534-1556）
        // 设计：通过共享 ctx 对象让技能类修改 useAs/convertedBy/zhuqueConverted
        // 架构统一（2026-07-25）：改为 triggerTiming 入口，由阶段2 统一派发
        //   原实现：直接 dispatchTiming('useShaConvert', zhuqueCtx, player)
        //   问题：绕过 triggerTiming 入口，违反统一入口原则
        //   修复：改用 triggerTiming，阶段2 自动按座次逆时针遍历所有玩家（含 player 自己）
        //         ZhuqueSkill.onUseShaConvert 内部判断 self === ctx.player + 装备朱雀羽扇
        if (!useAs && card.key === 'sha') {
            const zhuqueCtx = {
                player,
                card,
                useAs,
                convertedBy,
                zhuqueConverted: false
            };
            await this.triggerTiming('useShaConvert', zhuqueCtx);
            // 技能类若决定转化，则同步到局部变量
            if (zhuqueCtx.zhuqueConverted) {
                useAs = zhuqueCtx.useAs;
                additionalData.useAs = useAs;
                additionalData.convertedBy = zhuqueCtx.convertedBy;
                convertedBy = zhuqueCtx.convertedBy;
                // 透传 element（火杀→'fire'），由 ZhuqueSkill 设置
                // ShaUseSystem.execute 从 additionalData.element 取伤害类型
                if (zhuqueCtx.element) additionalData.element = zhuqueCtx.element;
            }
        }

        // 修复（2026-07-29，转化牌永久改变属性 bug）：
        //   官方规则：转化效果仅限一次使用，卡牌进弃牌堆后应恢复原属性。
        //   原问题：原地修改 card.key/name/element 导致卡牌永久变成转化后的属性，
        //          进弃牌堆被回收重抽后成"损坏卡"（如永久变成火杀的普通杀）；
        //          奸雄获得"造成伤害的牌"也会拿到错误的卡牌。
        //   修复：复用 Utils.createConvertedCard 公共辅助函数创建新对象 effectiveCard，
        //         原 card 保持原属性进弃牌堆；下游使用 effectiveCard（含转化后属性 + convertedCards 原始快照）。
        //   影响范围：所有单卡转化技（武圣/龙胆/奇袭/国色/连环/朱雀羽扇）
        let effectiveCard = card;  // 非转化场景默认指向原 card

        if (useAs && useAs !== cardKey) {
            cardKey = useAs;
            // 优先通过 skillRegistry 动态获取技能名（避免硬编码技能名映射）
            // 兜底：使用硬编码字典（registry 不可用时）
            const skillName = this._getSkillName(convertedBy) || convertedBy || '技能';
            const targetCardNames = {
                'guohe': '过河拆桥',
                'sha': '杀',
                'tiesuo': '铁索连环',
                'huosha': '火杀',
                'lebusishu': '乐不思蜀',
                'jiu': '酒',
                'wanjian': '万箭齐发',
                'tao': '桃'
            };
            effectiveCardName = targetCardNames[useAs] || useAs;

            const targetTemplate = CARD_TEMPLATES[useAs];
            effectiveCard = Utils.createConvertedCard(card, useAs, convertedBy, targetTemplate);

            // 修复（2026-07-09）：转化技日志补充目标信息，替代被跳过的"使用了"日志
            const convertedTargetNames = this._formatTargetsWithDistance(player, targets);
            this.log(`${this.getPlayerLogName(player)} 发动【${skillName}】，将${Utils.formatCard(card)}当【${effectiveCardName}】使用${convertedTargetNames ? '，目标：' + convertedTargetNames : ''}`, 'skill', {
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
                useAs: useAs,
                targets: targets.map(t => t.id)
            });
        }

        const beforeUseCardCtx = { player, card: effectiveCard, targets, useAs, convertedBy, cardKey };
        await this.triggerTiming('beforeUseCard', beforeUseCardCtx);
        if (beforeUseCardCtx.cancelled) {
            return { success: false, error: beforeUseCardCtx.cancelReason || '无法使用此牌' };
        }

        if (additionalData.usageType === 'recast') {
            return await this.recastCardAsync(player, card);
        }

        if (card.type === 'equip' && !useAs && !isVirtualCardUse) {
            player.removeCard(cardId);
            // 第 27 批修复（2026-07-09）：补上缺失的 await
            // 根因：executeEquip 是 async 函数，但此处调用未 await，导致装备操作异步延迟执行。
            //   装备替换日志（executeEquip 内部的"替换装备"log）会延迟到 endTurn 之后的某个 await 点才输出，
            //   表现为"回合结束后装备替换"的时序错乱。
            //   同时 equip_change 事件、_attach/_detachEquipmentSkill 也会延迟执行，导致装备技能挂载/卸载时序异常。
            // 修复：添加 await，确保装备操作在 useCard 返回前完成。
            const result = await this.executeEquip(player, card);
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
            // 修复（2026-07-13）：装备牌使用也计入 cardsUsedThisTurn
            //   原问题：装备路径提前 return，跳过 line 1687 的累加，导致精策（郭淮）条件
            //   cardsUsedThisTurn >= hp 统计偏低，精策"有时候触发有时候不触发"。
            //   官方规则："使用的牌"包括装备牌在内的所有出牌阶段使用的牌。
            player.cardsUsedThisTurn = (player.cardsUsedThisTurn || 0) + 1;
            await this.triggerTiming('afterUseCard', { player, card, targets, useAs, result: finalResult });
            return finalResult;
        }

        // 修复（2026-07-21 Bug 10）：isDelay 改用数据驱动 + DelayTrickSystem.isDelayTrick 公共方法
        //   原实现硬编码 ['lebusishu', 'bingliang', 'shandian']，违反"不硬编码"规则
        //   修复：优先用 card.usageType === 'delay'（CARD_TEMPLATES 数据驱动），兜底用 isDelayTrick
        const isDelay = !isVirtualCardUse && !fromEquip && (
            card.usageType === 'delay' ||
            (this.trickSystem?.delayTrickSystem?.isDelayTrick(cardKey) ?? false)
        );
        // 虚拟牌不消耗手牌，跳过 useCardFromHand
        // 装备源牌走 discardEquip 消耗（不走 useCardFromHand）
        if (!isVirtualCardUse && !fromEquip) {
            await this.useCardFromHand(player, card, { reason: 'use', toDiscardPile: !isDelay });
        } else if (fromEquip) {
            await this.discardEquip(player, card, 'use');
        }
        player.lastUsedCard = effectiveCard;
        player.cardsUsedThisTurn = (player.cardsUsedThisTurn || 0) + 1;

        const targetNames = this._formatTargetsWithDistance(player, targets);
        // 修复（2026-07-09）：转化技场景跳过"使用了"日志
        // 原因：转化技在第 1546 行已输出"发动【X】，将（源牌花色点数）当【目标牌】使用"完整日志
        //   此处再输出"使用了【杀】"既重复又缺少花色点数，与统一格式不一致
        // 保留 card_played 事件（下方 emit），前端/UI 依赖此事件，与日志输出解耦
        if (!convertedBy) {
            const cardDisplay = Utils.formatCard(card);
            this.log(`${this.getPlayerLogName(player)} 使用了${cardDisplay}${targetNames ? '，目标：' + targetNames : ''}`, 'card', {
                playerId,
                cardKey: cardKey,
                cardName: effectiveCardName,
                targetIds: targetIds || [],
                cardId: card.id,
                convertedBy: convertedBy
            });
        }

        this.emit('card_played', {
            playerId,
            cardId,
            card: effectiveCard.toJSON ? effectiveCard.toJSON() : effectiveCard,
            targets: targetIds,
            useAs: useAs,
            convertedBy: convertedBy,
            effectiveCardName: effectiveCardName,
            actionType: actionType,
            gameState: this.getGameState()
        });

        // Check for wuxie before executing trick effect
        // 修复（2026-07-28）：复用 shared 层 isTrickCard 公共函数，删除本地硬编码清单
        //   根因：原硬编码 13 种锦囊 key 清单与 shared/card_keys.js 的 TRICK_KEYS 重复定义，
        //   违反"不硬编码"+"不重复造轮子"规则，shared 层新增锦囊时不会自动同步
        //   修复：从 BaseSkill 导入 isTrickCard（已加载 shared 层），一处定义惠及所有调用方
        // Bug #7 修复（2026-07-15）：移除冗余的卡牌 key 硬编码，统一使用 card.usageType 数据驱动判断
        // nanman/wanjian 的 CARD_TEMPLATES 已设置 usageType:'aoe'，硬编码清单冗余且违反"不硬编码"规则
        const isAOE = card.usageType === 'aoe';
        const isMultiTarget = cardKey === 'tiesuo';
        // 调用 shared 层 isTrickCard 公共函数（替代原硬编码清单）
        const isTrickCardFlag = isTrickCard(card, cardKey);
        const needWuxie = isTrickCardFlag && cardKey !== 'wuxie' && !isAOE && !isDelay && !isMultiTarget;
        const targetPlayer = targets.length > 0 ? targets[0] : null;
        let isCancelled = false;

        if (isTrickCardFlag) {
            await this.triggerTiming('onUseTrick', { player, card, cardKey });
        }

        // 2026-07-07 流程对齐：过河拆桥/顺手牵羊的目标卡牌选择提前到无懈可击之前
        // 官方规则：使用方声明使用时即选定目标卡牌，无懈者可看到具体被针对的卡牌
        // _resolveTargetCardForGuoheShunshou 负责：
        //   - 客户端预选（additionalData.targetCardId）→ 校验合法性
        //   - 人类玩家未预选 → requestResponse 弹窗选择（联机模式由服务端驱动）
        //   - AI 玩家 → selectTargetCardForTrick 自动决策
        let wuxieTargetCard = null;
        if ((cardKey === 'guohe' || cardKey === 'shunshou') && targetPlayer) {
            wuxieTargetCard = await this._resolveTargetCardForGuoheShunshou(player, targetPlayer, cardKey, additionalData);
            if (wuxieTargetCard) {
                // 写回 additionalData，供后续 executeCardEffect 直接使用，避免重复决策
                additionalData.targetCardId = wuxieTargetCard.cardId;
            }
        }

        if (needWuxie) {
            isCancelled = await this.askForWuxie(player, effectiveCardName, targetPlayer, {
                cardKey,
                card,
                targetCard: wuxieTargetCard
            });
        }

        if (isCancelled) {
            this.emit('card_use', {
                playerId,
                cardId,
                card: effectiveCard.toJSON ? effectiveCard.toJSON() : effectiveCard,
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
        if (SHA_KEYS.includes(cardKey)) {
            const multiTargetConfig = this.getMultiTargetConfig(player, card);
            if (multiTargetConfig) {
                additionalData.multiTarget = targets.length > 1;
                additionalData.ignoreDistance = multiTargetConfig.ignoreDistance;
                additionalData.ignoreArmor = multiTargetConfig.ignoreArmor;
                additionalData.modifiers = multiTargetConfig.modifiers;
            }
        }

        const result = await this.executeCardEffect(cardKey, player, targets, additionalData, effectiveCard);

        if (result && result.error) {
            // 第 24 批修复（2026-07-09）：卡牌效果执行失败时输出说明性日志
            // 原实现：useCard 在 executeCardEffect 之前已输出"使用了XXX"日志，
            //   若延时锦囊同名检查失败等场景返回 error，日志中只看到"使用了闪电"
            //   却看不到失败原因，造成"闪电叠加"等误判
            // 修复：补充一条失败日志，明确说明使用被拒绝（通用，不硬编码特定卡牌）
            this.log(`${this.getPlayerLogName(player)} 使用${Utils.formatCard(effectiveCard)}失败：${result.error}`, 'card', {
                playerId,
                cardKey,
                cardId: card.id,
                error: result.error
            });

            // 卡牌使用失败类型区分（2026-07-26 用户需求）：
            //   - TARGET_CANCELLED（符合规则失败）：暗将亮将后帷幕/空城/谦逊等技能在 beforeTargeted
            //     时点取消目标。卡牌已使用，不回退，直接进弃牌堆。
            //   - INVALID_RULE 或未设置 failureType（不符合规则失败）：游戏逻辑完善时不应发生，
            //     发生则回退卡牌到手牌。当前处于找 bug 阶段，通过这种回退暴露问题。
            //   注：虚拟牌（转化技）本就未入弃牌堆，无需回退处理
            const isTargetCancelled = result.failureType === CARD_FAILURE_TYPES.TARGET_CANCELLED;
            if (isTargetCancelled) {
                // 符合规则的失败：卡牌进弃牌堆，不回退
                // 延时锦囊场景修复（2026-07-26）：useCardFromHand 时 destination=null（未进弃牌堆），
                //   TARGET_CANCELLED 失败时卡牌会丢失（既不在手牌也不在弃牌堆）。
                //   修复：手动将延时锦囊牌加入弃牌堆，与其他卡牌类型行为统一。
                //   非延时卡牌（杀/立刻锦囊/AOE/装备源牌）已在 useCardFromHand/discardEquip 时进弃牌堆，无需处理。
                if (isDelay && !isVirtualCardUse && !fromEquip && this.deck && typeof this.deck.discard === 'function') {
                    this.deck.discard(card);
                }
            } else if (!isVirtualCardUse) {
                // 不符合规则的失败：回退卡牌到手牌
                // 延时锦囊场景：卡牌未进弃牌堆（destination=null），findIndex 找不到，直接 push 回手牌
                // 其他场景：从弃牌堆移除并 push 回手牌
                const discardIndex = this.deck.discardPile.findIndex(c => c.id === cardId);
                if (discardIndex !== -1) {
                    this.deck.discardPile.splice(discardIndex, 1);
                }
                player.handCards.push(card);
            }
            this.emit('card_use', {
                playerId,
                cardId,
                card: effectiveCard.toJSON ? effectiveCard.toJSON() : effectiveCard,
                targets: targetIds,
                result,
                gameState: this.getGameState(),
                useAs: useAs,
                convertedBy: convertedBy,
                effectiveCardName: effectiveCardName
            });
            return { success: false, error: result.error, result };
        }

        if (isTrickCardFlag && !(result && result.cancelled)) {
            await this.triggerTiming('afterTrickUsed', { player, card: effectiveCard, cardKey });
        }

        const finalResult = { success: true, result };
        await this.triggerTiming('afterUseCard', { player, card: effectiveCard, targets, useAs, result: finalResult });

        this.emit('card_use', {
            playerId,
            cardId,
            card: effectiveCard.toJSON ? effectiveCard.toJSON() : effectiveCard,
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
        // 优先从 skillRegistry 动态获取元数据 name（避免硬编码维护负担）
        const meta = this.skillRegistry?.get?.(skillId);
        if (meta?.name) return meta.name;
        // 兜底：返回 skillId（registry 不可用时）
        return skillId;
    }

    /**
     * 获取技能显示名（与 _getSkillName 一致，统一入口）
     * 用于 log 输出，避免"发动【fencheng】"这种英文 ID 显示
     */
    _getSkillDisplayName(skillId) {
        return this._getSkillName(skillId);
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
                // P5 修复（2026-07-09）：转化场景（如朱雀羽扇）已在 useCard 第 1515 行
                // 把 additionalData.element 显式设为 'fire'，应优先采用；
                // 原顺序 card?.element || additionalData.element || 'normal' 因
                // 原 sha 卡 element='normal'（truthy）短路，错误覆盖了转化后的 'fire'。
                // 正确顺序：转化显式值 > 卡牌自带 element > 兜底 'normal'
                additionalData.element = additionalData.element || card?.element || 'normal';
                additionalData.cardColor = additionalData.cardColor || card?.color || null;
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
                    // 修复（2026-07-16）：多目标杀酒 buff 应对所有目标生效（对齐客户端 Game.js:10927-10936）
                    // 原实现给所有目标传 skipJiuConsume: true 导致酒 buff 完全失效；
                    // 现改为循环外检查并消耗酒 buff，传 jiuDamageBonus 让所有目标伤害+1
                    // 修复（2026-07-21 Bug 3）：消耗酒 buff 改为 delete jiuBuffPlayers（保留 jiuUsedPlayers 限次）
                    //   原实现 delete jiuUsedPlayers 把限次标记也清空，导致同回合可多次用酒。
                    const hasJiu = !additionalData.skipJiuConsume && this.jiuBuffPlayers?.has(player.id);
                    if (hasJiu) {
                        this.jiuBuffPlayers.delete(player.id);
                        this.log(`${this.getPlayerLogName(player)} 的【酒】效果生效，伤害+1`, 'skill');
                    }
                    const results = [];
                    for (const target of targets) {
                        if (!target.isDead) {
                            const r = await this.executeSha(player, target, {
                                ...additionalData,
                                skipShaCount: true,
                                skipJiuConsume: true,  // 已在循环外消耗，不让 ShaUseSystem 再消耗
                                jiuDamageBonus: hasJiu ? 1 : 0  // 传入酒 buff 加成值
                            }, card);
                            results.push(r);
                        }
                    }
                    return { success: true, results };
                }
                return await this.executeSha(player, targets[0], additionalData, card);
            case 'tao':
                // 修复（2026-07-21）：传 additionalData 给 executeTao，支持濒死救援场景
                //   原问题：executeTao 不接收 additionalData，无法传递 isDying 选项
                //   导致转化技（如急救）走 useCard 路径时，healAsync 不知道是濒死救援，
                //   按 maxHp 截断回血量，濒死目标 hp=0 时回血后仍 hp=0，无法脱离濒死
                //   修复：透传 additionalData（含 isDying/skill 等选项）给 executeTao → healAsync
                return this.executeTao(player, targets[0] || player, additionalData);
            case 'jiu':
                // 修复（2026-07-21 Bug 3）：透传 additionalData 给 executeJiu
                //   支持 isDying 选项区分"主动用酒（产生 buff）"vs"濒死自救酒（不产生 buff）"
                return this.executeJiu(player, additionalData);
            // 第 32 批 P33b（2026-06-15）：锦囊路由改用 trickSystem 顶层路由
            // - 顶层执行（executeCardEffect）调 trickSystem.executeCardEffect 统一分发
            // - 子系统：ImmediateTrickSystem / AOETrickSystem / DelayTrickSystem
            // - 13 种锦囊（无中生有/过河拆桥/顺手牵羊/决斗/火攻/铁索连环/五谷/借刀/南蛮/万箭/桃园/乐不思蜀/兵粮寸断/闪电）
            case 'wuzhong':
            case 'guohe':
            case 'shunshou':
            case 'juedou':
            case 'nanman':
            case 'wanjian':
            case 'taoyuan':
            case 'lebusishu':
            case 'bingliang':
            case 'shandian':
            case 'huogong':
            case 'tiesuo':
            case 'jiedao':
            case 'wugu': {
                // 桃园/无中生有/五谷：不传 targets
                if (cardKey === 'taoyuan' || cardKey === 'wuzhong' || cardKey === 'wugu') {
                    return await this.trickSystem.executeCardEffect(cardKey, player);
                }
                // AOE：传 targets 给 AOETrickSystem（虽然内部已自动过滤）
                if (cardKey === 'nanman' || cardKey === 'wanjian') {
                    return await this.trickSystem.executeCardEffect(cardKey, player, targets, card);
                }
                // 延时：传 target[0]
                if (cardKey === 'lebusishu' || cardKey === 'bingliang' || cardKey === 'shandian') {
                    // 第 25 批修复（2026-07-09）：闪电使用失败"需要目标"
                    // 官方规则：闪电放置到使用者自己的判定区，不需要选择目标
                    // 原实现：闪电传 targets[0]，AI 未传目标 → targets[0]=undefined → DelayTrickSystem 报"需要目标"
                    // 修复：闪电的目标默认为使用者自己；乐不思蜀/兵粮寸断仍需玩家选择其他角色
                    const delayTarget = (cardKey === 'shandian') ? (targets[0] || player) : targets[0];
                    return await this.trickSystem.executeCardEffect(cardKey, player, delayTarget, card);
                }
                // 借刀：传 target[0], target[1]?
                if (cardKey === 'jiedao') {
                    return await this.trickSystem.executeCardEffect(cardKey, player, targets[0], targets.length > 1 ? targets[1] : null, card);
                }
                // 铁索连环（多目标 1-2 个）：传整个 targets 数组
                if (cardKey === 'tiesuo') {
                    return await this.trickSystem.executeCardEffect(cardKey, player, targets, card);
                }
                // 其他立刻型（无中生有/过河拆桥/顺手牵羊/决斗/火攻）：传 target[0]
                // 2026-07-07 流程对齐：过河拆桥/顺手牵羊需要 additionalData.targetCardId（预选的目标卡牌）
                return await this.trickSystem.executeCardEffect(cardKey, player, targets[0], card, additionalData);
            }
            case 'wuxie':
                return { success: true };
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
            // 第 36 批修复（2026-07-10）：日志移到 discardCards 之前
            // 保证 afterCardDiscarded 时点触发的日志（如落英）在替换装备日志之后
            this.log(`${this.getPlayerLogName(player)} 替换装备${Utils.formatCard(oldEquip)}为${Utils.formatCard(card)}`, 'card', { playerId: player.id, slot, oldCard: oldEquip.key, newCard: card.key });
            await this.discardCards([oldEquip], player);
            await this.triggerTiming('afterEquipLost', { playerId: player.id, slot, lostCard: oldEquip });
            // P1+P2 合并（2026-06-13）：zhangba 装备被替换时先卸载 skill 实例
            this._detachEquipmentSkill(player, oldEquip);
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

    /**
     * 桃基础回血（委托给 HealSystem）
     * 第 31 批 P31a（2026-06-15）：统一走 healSystem.executeTao
     * - 触发完整时点链：beforeHeal → modifyHealAmount → 实际回血 → afterHeal
     * - 救援（吴势力对孙权用桃）由 modifyHealAmount 时点自动处理（JiuyuanSkill）
     */
    executeTao(player, target, options = {}) {
        return this.healSystem.executeTao(player, target, options);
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

    executeJiu(player, options = {}) {
        // 修复（2026-07-21 Bug 3）：酒限次与 buff 分离
        //   jiuUsedPlayers：本回合已用过酒（限次，canUseCard 检查）— 始终 set
        //   jiuBuffPlayers：当前酒 buff 待消耗（杀伤害+1，ShaUseSystem 消耗）— 仅非濒死时 set
        //   例外：濒死自救酒（options.isDying=true）只回血不增伤，故不 set jiuBuffPlayers
        //         主动用酒/酒诗主动发动：additionalData 无 isDying，set 两个 Map（buff 生效）
        this.jiuUsedPlayers.set(player.id, true);
        if (!options.isDying) {
            this.jiuBuffPlayers.set(player.id, true);
        }
        // 移除重复 log（useCard 入口已输出"使用了【酒】"）
        return { success: true };
    }

    async executeWuzhong(player) {
        return this.trickSystem.executeWuzhong(player);
    }

    async executeGuohe(player, target, card, additionalData = {}) {
        return this.trickSystem.executeGuohe(player, target, card, additionalData);
    }

    async executeShunshou(player, target, card, additionalData = {}) {
        return this.trickSystem.executeShunshou(player, target, card, additionalData);
    }

    /**
     * 2026-07-07 流程对齐：为过河拆桥/顺手牵羊在无懈可击询问前确定目标卡牌
     * 职责：
     *   - 客户端预选（additionalData.targetCardId）→ 校验合法性后直接返回
     *   - 人类玩家未预选 → requestResponse 弹窗选择（联机模式由服务端驱动 emit response_required）
     *   - AI 玩家 → 委托 ImmediateTrickSystem.selectTargetCardForTrick 自动决策
     *   - 校验 targetCardId 必须在目标的手牌/装备/判定区中
     * 不修改任何状态，仅返回 cardInfo 或 null；超时/未选择时取首张兜底，避免流程卡住
     * @returns {Promise<Object|null>} { card, cardId, zone, slot? }
     */
    async _resolveTargetCardForGuoheShunshou(player, target, cardKey, additionalData) {
        if (!target || target.isDead) return null;
        const available = this.getTargetCards(target);
        if (available.length === 0) return null;

        // 客户端预选：从 additionalData 读取 targetCardId
        if (additionalData.targetCardId) {
            const found = available.find(c => c.cardId === additionalData.targetCardId);
            if (found) return found;
            // 预选失效（卡牌已被技能移走等极端情况）：落入下方兜底决策
            console.warn(`[GameEngine] targetCardId=${additionalData.targetCardId} 不在目标的可拆牌范围内，落入兜底决策`);
        }

        // 未预选：人类玩家弹窗选择 / AI 玩家自动决策
        // 联机模式下客户端无法预选目标的手牌（牌 ID 不可见），故由服务端统一发起 response_required
        const responseType = cardKey === 'guohe' ? 'guohe_select' : 'shunshou_select';
        const reason = cardKey === 'guohe'
            ? `请选择要弃置 ${target.name} 的哪张牌`
            : `请选择要获得 ${target.name} 的哪张牌`;

        const resp = await this.requestResponse(player, {
            responseType,
            reason,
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
                return { card: this.trickSystem.immediateTrickSystem.selectTargetCardForTrick(player, target, cardKey, available)?.card };
            }
        });

        if (resp.cardId) {
            const found = available.find(c => c.cardId === resp.cardId);
            if (found) return found;
        }

        // 兜底：超时/未选择/响应异常 → 取首张，避免流程卡住（executeGuohe/Shunshou 仍会校验 targetCardId）
        return available[0];
    }

    // 第 32 批 P33a（2026-06-15）：getTargetCards 委托 CardQueryService
    getTargetCards(target) {
        return this.cardQueryService.getTargetCards(target);
    }

    // 第 32 批 P33a（2026-06-15）：removeCardFromTarget 委托 CardQueryService
    async removeCardFromTarget(target, cardInfo) {
        return await this.cardQueryService.removeCardFromTarget(target, cardInfo);
    }

    async executeJuedou(initiator, target, card) {
        return this.trickSystem.executeJuedou(initiator, target, card);
    }

    async executeAOE(source, targets, type, card) {
        // 顶层薄委托到 AOETrickSystem（保留旧 4 参签名）
        // targets 参数在新实现中由 AOETrickSystem 自动过滤（除 source 外所有存活角色）
        const options = type === 'nanman'
            ? { requireSha: true, damageType: 'normal', cardKey: 'nanman' }
            : { requireShan: true, damageType: 'normal', cardKey: 'wanjian' };
        return this.trickSystem.executeAOE(source, card, options);
    }

    async executeTaoyuan(source) {
        return this.trickSystem.executeTaoyuan(source);
    }

    async executeLebusishu(player, target, card) {
        return this.trickSystem.executeLebusishu(player, target, card);
    }

    async executeBingliang(player, target, card) {
        return this.trickSystem.executeBingliang(player, target, card);
    }

    executeShandian(player, card) {
        return this.trickSystem.executeShandian(player, card);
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
            return SUIT_NAMES[suit] || '?';
        });
        const suitNamesCN = selectedCards.map(c => {
            const suit = typeof c.suit === 'object' ? c.suit.name : c.suit;
            return SUIT_NAMES_CN[suit] || '?';
        });

        // 统一使用 Utils.formatCard 格式（（♠ 4）【雷杀】）
        const cardDescs = selectedCards.map(c => Utils.formatCard(c));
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
        return this.trickSystem.executeHuogong(player, target, card);
    }

    async executeTiesuo(player, targets, card) {
        return this.trickSystem.executeTiesuo(player, targets, card);
    }

    async executeWugu() {
        return this.trickSystem.executeWugu();
    }

    async executeJiedao(player, targetA, targetB, card) {
        return this.trickSystem.executeJiedao(player, targetA, targetB, card);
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

    loseHp(target, amount, options) {
        return this.damageSystem.loseHp(target, amount, options);
    }

    async loseHpAsync(target, amount, options) {
        return this.damageSystem.loseHpAsync(target, amount, options);
    }

    async rescueDyingAsync(target, source) {
        // 第 35 批 P34+P35 合并 + P35b 命名一致性（2026-06-15）：薄委托到 DeathSystem.rescueDyingAsync
        return this.deathSystem.rescueDyingAsync(target, source);
    }

    async checkAndPromptRevealHero(player, timing) {
        if (!player.isDualHeroMode || player.dualHeroSubMode !== 'an') return false;
        if (player.isDead) return false;

        // 修复（2026-07-29，Bug 4 濒死双亮将过度恢复体力）：
        //   用户确认：当脱离濒死状态之后，不应再进行第二个武将的濒死亮将
        //   根因：rescueDyingAsync 在 dying_start/dying_end 两时点各调一次本方法，
        //         每次 revealHero 若 maxHp 增加则 hp 随之增加可脱离濒死；
        //         跨多次濒死事件时玩家可亮出两个武将各回血一次（过度恢复）
        //   修复：_dyingRevealUsed 标记在 rescueDyingAsync 结束时设置（若亮将发生过且玩家存活），
        //         后续濒死事件跳过濒死亮将，避免第二次免费回血
        //   影响范围：仅暗双将模式的濒死亮将路径（dying_start/dying_end）
        if (player._dyingRevealUsed) return false;

        const hiddenHeroes = player.heroes.filter(h => h.status === 'hidden');
        if (hiddenHeroes.length === 0) return false;

        if (player.isAI) {
            const heroToReveal = hiddenHeroes[0];
            const result = await this.revealHeroForPlayer(player, heroToReveal.slot, timing);
            return result;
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
                const result = await this.revealHeroForPlayer(player, heroInfo.slot, timing);
                return result;
            }
        }
        return false;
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

        // SWAP 逻辑：玩家首次亮副将时，把副将交换为主将位置
        // 使用稳定标记 _hasSwappedHeroes 防止调试换将后重复 SWAP
        // （调试换将后 isPlayerFirstReveal 可能再次为 true，但已 SWAP 过不应再次交换）
        if (isPlayerFirstReveal && player.dualHeroSubMode === 'an' && slot === 'secondary'
            && !player._hasSwappedHeroes) {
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
                player._hasSwappedHeroes = true;
                console.log(`[revealHeroForPlayer] After swap: slot=${slot}, heroInfo.key=${heroInfo.key}, heroKeys=${JSON.stringify(player.heroKeys)}`);
            }
        }

        // 修复（2026-07-25 Bug #7）：记录亮将前后 maxHp/hp 变化，完善 maxHp 减小时的语义日志
        //   原实现仅输出"亮出主将：XXX"，当亮将导致 maxHp 减小且 hp 被截断时无任何日志
        const oldMaxHp = player.maxHp;
        const oldHp = player.hp;

        player.revealHero(slot);

        const heroName = heroInfo.data?.name || heroInfo.key;
        const slotLabel = slot === 'primary' ? '主将' : '副将';
        const logName = this.getPlayerLogName(player);
        this.log(`${logName} 亮出${slotLabel}：${heroName}`, 'skill', { playerId: player.id, heroKey: heroInfo.key, slot, reason });

        // 亮将导致 maxHp/hp 变化时补充日志
        // 注：亮将增加 maxHp 时 hp 同步增加（含濒死状态，这是专门设计的"亮将脱离濒死"机制）
        if (player.maxHp !== oldMaxHp || player.hp !== oldHp) {
            const hpChange = player.hp - oldHp;
            const maxHpChange = player.maxHp - oldMaxHp;
            let changeDesc;
            if (hpChange > 0) {
                changeDesc = `体力上限${oldMaxHp}→${player.maxHp}（+${maxHpChange}），体力${oldHp}→${player.hp}（+${hpChange}）`;
            } else if (hpChange < 0) {
                changeDesc = `体力上限${oldMaxHp}→${player.maxHp}（${maxHpChange}），体力${oldHp}→${player.hp}（${hpChange}，已截断至新上限）`;
            } else {
                changeDesc = `体力上限${oldMaxHp}→${player.maxHp}（${maxHpChange >= 0 ? '+' : ''}${maxHpChange}），体力${player.hp}（不变）`;
            }
            this.log(`${logName} 亮将后${changeDesc}`, 'system', { playerId: player.id, oldMaxHp, newMaxHp: player.maxHp, oldHp, newHp: player.hp });
        }

        this.emit('hero_revealed', {
            playerId: player.id,
            heroKey: heroInfo.key,
            slot,
            heroName,
            isFirstReveal,
            reason,
            timing: reason,  // 修复（2026-07-16 Bug #5）：添加 timing 字段，与测试脚本/客户端收集逻辑对齐
            gameState: this.getGameState()
        });

        // 仅在2V2模式中给首亮奖励（P5 摸牌流程统一，2026-06-11 走 executeDraw）
        if (isFirstReveal && reason !== 'death_auto' && this.gameMode === GAME_MODES.MODE_2V2) {
            // Bug #10 修复：先输出"首次亮将"声明日志，再执行摸牌
            //   原实现先 drawCardsAsync（内部 emit card_draw 触发摸牌日志），
            //   后输出声明日志，导致日志时序颠倒（摸牌日志先于声明日志）
            this.log(`${logName} 首次亮将，摸3张牌`, 'skill', { playerId: player.id });
            await this.drawCardsAsync(player, 3, {
                phase: 'reward',
                reason: 'first_reveal'
            });
            // 注：drawCardsAsync 内部已 emit('card_draw')，不需要再补
        }

        if (this.gameMode === GAME_MODES.MODE_2V2) {
            this.checkDynamicTeamDivision();
        }

        return true;
    }

    getPlayerLogName(player) {
        if (!player) return '???';
        let name;
        if (player.isDualHeroMode && player.dualHeroSubMode === 'an') {
            name = player.nickname || `玩家${player.id.substring(0, 6)}`;
        } else {
            name = player.name;
        }
        // testMode 下在武将名后附加身份后缀，便于日志审查
        if (this.testMode) {
            const suffix = this._getRoleSuffix(player);
            if (suffix) return `${name}${suffix}`;
        }
        return name;
    }

    /**
     * 获取玩家身份后缀（如 "(主公)"、"(反贼)"、"(蓝队)"）
     * testMode 下用于 getPlayerLogName 附加身份信息
     */
    _getRoleSuffix(player) {
        if (!player || !player.role) return '';
        const roleNames = { lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' };
        if (this.gameMode === GAME_MODES.IDENTITY) {
            const name = roleNames[player.role];
            return name ? `(${name})` : '';
        }
        if (this.gameMode === GAME_MODES.MODE_2V2) {
            if (player.team) {
                return `(${player.team === 'blue' ? '蓝队' : '红队'})`;
            }
        }
        return '';
    }

    /**
     * 格式化目标列表，testMode 下附加距离信息
     * 示例："刘备(反贼)(距离2)、孙权(忠臣)(距离1)"
     */
    _formatTargetsWithDistance(player, targets) {
        if (!targets || targets.length === 0) return '';
        return targets.map(t => {
            const name = this.getPlayerLogName(t);
            if (this.testMode && player && t && player.id !== t.id) {
                // 死亡玩家距离无意义，显示已死亡标记
                if (t.isDead) return `${name}(已死亡)`;
                const dist = this.calculateDistance(player, t);
                return `${name}(距离${dist})`;
            }
            return name;
        }).join('、');
    }

    /**
     * 输出游戏模式与各身份/队伍存活人数信息（仅 testMode 下生效）
     * @param {string} context - 触发场景标记（如 "游戏开始"、"第3轮"、"玩家死亡"）
     */
    _logGameModeInfo(context = '') {
        if (!this.testMode) return;
        const modeNames = { identity: '身份局', '2v2': '2v2对抗', free: '自由模式' };
        const modeName = modeNames[this.gameMode] || this.gameMode;
        const alivePlayers = this.players.filter(p => !p.isDead);

        let identityInfo;
        if (this.gameMode === GAME_MODES.IDENTITY) {
            const counts = { 主公: 0, 忠臣: 0, 反贼: 0, 内奸: 0 };
            const roleMap = { lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' };
            for (const p of alivePlayers) {
                const cn = roleMap[p.role];
                if (cn) counts[cn]++;
            }
            identityInfo = Object.entries(counts).map(([k, v]) => `${k}${v}`).join(' ');
        } else if (this.gameMode === GAME_MODES.MODE_2V2) {
            const blue = alivePlayers.filter(p => p.team === 'blue').length;
            const red = alivePlayers.filter(p => p.team === 'red').length;
            identityInfo = `蓝队${blue} 红队${red}`;
        } else {
            identityInfo = `存活${alivePlayers.length}人`;
        }

        const prefix = context ? `[${context}] ` : '';
        this.log(`${prefix}游戏模式：${modeName} | 玩家${this.players.length}人(存活${alivePlayers.length}人) | ${identityInfo}`, 'system');
    }

    async checkAndRevealHiddenSkill(player, skill) {
        if (!player.isDualHeroMode || player.dualHeroSubMode !== 'an') return;
        if (!skill || !skill.hidden) return;

        const skillSlot = skill.slot;
        if (!skillSlot) return;

        const heroInfo = player.heroes.find(h => h.slot === skillSlot);
        if (!heroInfo || heroInfo.status !== 'hidden') return;

        // 设计说明：此处使用 fire-and-forget 是有意为之
        // revealHeroForPlayer 内部 player.revealHero(slot) 是同步函数，
        //   会立即设置 heroInfo.status='revealed' 和 skill.hidden=false（同步生效）。
        // 异步部分（emit hero_revealed 事件、首亮奖励摸牌）不影响当前技能流程的状态判断。
        // 30+ 处技能类调用 checkAndRevealForSkill 时无需 await，保持调用简洁。
        this.revealHeroForPlayer(player, skillSlot, 'skill_trigger').catch(err => {
            console.error('[revealHeroForSkill] revealHeroForPlayer 失败:', err);
        });
    }

    async revealHiddenSkillIfNeeded(player, skillNameOrId) {
        if (!player.isDualHeroMode || player.dualHeroSubMode !== 'an') return true;
        // Bug 4 修复（2026-07-30）：双武将同名技能，任一已亮将则无需再亮将
        //   原实现：findSkillByNameOrId 返回第一个匹配项，若主将未亮将而副将已亮将，
        //           会错误地尝试亮将主将（已亮将的副将技能本应直接生效）。
        //   修复：优先用 findRevealedSkillByNameOrId 查找已亮将的同名技能。
        const revealedSkill = player.findRevealedSkillByNameOrId(skillNameOrId);
        if (revealedSkill) return true;  // 任一武将已亮将则无需再亮将
        const skill = player.findSkillByNameOrId(skillNameOrId);
        if (!skill || typeof skill === 'string') return true;
        if (!skill.hidden) return true;
        if (skill.revealBehavior && skill.revealBehavior !== 'auto') return true;
        await this.checkAndRevealHiddenSkill(player, skill);
        return !skill._skipThisTrigger;
    }

    checkAndRevealForSkill(player, skillName, reason = 'skill_trigger') {
        if (!player.isDualHeroMode || player.dualHeroSubMode !== 'an') return;
        if (!skillName) return;
        // Bug 4 修复（2026-07-30）：双武将同名技能，任一已亮将则无需再亮将
        //   原实现：findSkillByNameOrId 返回第一个匹配项，若主将未亮将而副将已亮将，
        //           会错误地尝试亮将主将（已亮将的副将技能本应直接生效）。
        //   修复：优先用 findRevealedSkillByNameOrId 查找已亮将的同名技能。
        const revealedSkill = player.findRevealedSkillByNameOrId(skillName);
        if (revealedSkill) return;  // 任一武将已亮将则无需再亮将
        // 复用 Player.findSkillByNameOrId 公共辅助函数（修复 2026-07-16 Bug #1）
        //   根因：原代码 `s.name || s.id` 短路求值，s.name（中文）永远为真值，
        //         s.id（英文）分支永不执行。而 activateSkill 入口传入的是英文 skillId，
        //         导致 '国色' === 'guose' → false → 转化技/主动技不触发亮将
        //   修复：统一使用 findSkillByNameOrId，同时匹配 s.name 和 s.id
        const skill = player.findSkillByNameOrId(skillName);
        if (!skill || typeof skill === 'string' || !skill.hidden) return;
        const slot = skill.slot || 'primary';
        // 设计说明：fire-and-forget 有意为之，详见 checkAndRevealHiddenSkill 注释
        // player.revealHero(slot) 同步设置 skill.hidden=false，不影响当前技能流程状态判断
        this.revealHeroForPlayer(player, slot, reason).catch(err => {
            console.error('[revealHiddenHeroForSkill] revealHeroForPlayer 失败:', err);
        });
    }

    /**
     * 双暗将模式：使用卡牌前主动亮将询问统一入口
     *
     * 场景：部分锁定技（马术/奇才/咆哮）的效果作用于卡牌使用流程早期阶段
     * （距离检查/次数检查），早于 beforeUseCard 时点，无法通过时点亮将。
     * 本方法在 canUseCard 通过后、距离检查前调用，让玩家主动决定是否亮将。
     *
     * 设计原则（遵循 6 条硬性规则）：
     *   - 不硬编码：通过 SkillRegistry.getRevealableSkillsForCardUse 查询接口获取技能列表
     *   - 复用基础设施：AI 走 aiShouldActivate 钩子，真人走 askSkillUse 询问
     *   - 责权明确：本方法只管"询问亮将"，技能效果由各自钩子生效
     *   - 统一入口：所有"用牌前亮将"都走此入口
     *
     * 调用位置：useCard 流程中 canUseCard 之后、距离检查之前
     *
     * @param {Player} player - 使用卡牌的玩家
     * @param {Object} card - 卡牌对象
     * @param {string} cardKey - 卡牌 key（可能是 useAs 转化后的 key）
     */
    async askRevealHiddenSkillsForCardUse(player, card, cardKey) {
        // 非双暗将模式直接返回（零开销）
        if (!player || !player.isDualHeroMode || player.dualHeroSubMode !== 'an') return;
        if (!this.skillRegistry) return;

        // 通过查询接口获取需要询问的技能（不硬编码技能名）
        const skills = this.skillRegistry.getRevealableSkillsForCardUse(player, card, cardKey);
        if (skills.length === 0) return;

        for (const skill of skills) {
            if (player.isAI) {
                // AI 决策：复用 aiShouldActivate 钩子，让技能类自行评估是否亮将
                // 锁定技默认返回 activate: true（BaseSkill.aiShouldActivate），
                // 技能类可重写以提供更精细的决策（如基于手牌/场面评估亮将收益）
                const context = {
                    card,
                    cardKey,
                    reason: 'reveal_for_card_use',
                    sourcePlayerId: player.id
                };
                const result = this.skillRegistry.aiShouldActivate(
                    player, skill.id, context, this.getGameState?.() || {}
                );
                if (result?.activate === true) {
                    // 修复（2026-07-27 C3）：checkAndRevealHiddenSkill 期望 skill 数据对象（含 hidden/slot 字段），
                    // 而此处 skill 是 BaseSkill 子类实例（无这些字段），导致 !skill.hidden 直接 return，
                    // 亮将未触发（影响无双/马术等锁定技在使用杀/决斗时的主动亮将）。
                    // 通过 player.findSkillByNameOrId 获取 skill 数据对象传入。
                    const skillData = player.findSkillByNameOrId(skill.id);
                    await this.checkAndRevealHiddenSkill(player, skillData);
                }
                continue;
            }

            // 真人玩家：复用 askSkillUse 询问（内部会触发 checkAndRevealForSkill）
            // responseType = skill.id，让客户端复用技能询问 UI
            // extraEmitData.revealAsk = true 标记这是亮将询问（供客户端区分）
            await this.askSkillUse(player, {
                responseType: skill.id,
                skillName: skill.id,
                reason: `是否亮将发动【${skill.name}】？`,
                sourcePlayerId: player.id,
                extraEmitData: {
                    cardId: card?.id,
                    cardKey,
                    revealAsk: true
                }
            });
        }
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

    async processPlayerDeath(player, killer) {
        // 第 35 批 P34+P35 合并 + P35b 命名一致性（2026-06-15）：薄委托到 DeathSystem.processPlayerDeath
        return this.deathSystem.processPlayerDeath(player, killer);
    }

    checkAndHandlePlayerDeath(player) {
        // 官方规则对齐（2026-07-10）：死亡流程统一走 DeathSystem.processPlayerDeath
        // 原问题：checkAndHandlePlayerDeath 在 TurnManager 判定区死亡兜底路径调用，
        //   重复实现 game_end emit 逻辑，且不走行殇/弃牌/奖惩，违反硬性规则 2（不重复造轮子）
        // 修复：委托 DeathSystem 统一处理（但判定区死亡通常已通过 dealDamageAsync→rescueDyingAsync→processPlayerDeath 走过，
        //   此处仅作兜底，若 isDead 已处理则 checkGameEnd 返回 null 不会重复 emit）
        if (player.isDead) {
            const gameEndResult = this.checkGameEnd();
            if (gameEndResult) {
                this.deathSystem._emitGameEnd(gameEndResult);
                return true; // game ended
            }
        }
        return false; // game continues
    }

    checkGameEnd() {
        // 第 33 批修复（2026-07-10）：游戏已结束时直接返回 null，避免重复 emit game_end
        // 原问题：processPlayerDeath 调 checkGameEnd → _emitGameEnd → gameState='ended'，
        //   之后 checkAndHandlePlayerDeath 兜底路径再次调 checkGameEnd 仍返回结果，
        //   导致 _emitGameEnd 被调用两次，输出重复的"游戏结束"日志
        if (this.gameState === 'ended') return null;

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

    /**
     * 玩家重连：取消 AI 托管并广播一次全量状态（由 socket 连接恢复触发）
     */
    handlePlayerReconnect(playerId) {
        const player = this.getPlayer(playerId);
        if (!player || this.gameState !== 'playing') return false;
        if (player.wasOriginallyAI) return false;

        // 选将阶段的断线兜底定时器：玩家已回来，取消自动选将
        const heroFallbackTimer = this._heroSelectFallbackTimers && this._heroSelectFallbackTimers.get(playerId);
        if (heroFallbackTimer) {
            clearTimeout(heroFallbackTimer);
            this._heroSelectFallbackTimers.delete(playerId);
        }

        player.isConnected = true;
        // 断线期间由 AI 托管，重连后交还真人操作
        player.isAI = false;
        this.log(`${this.getPlayerLogName(player)} 重新连接`, 'system');
        this.emit('player_reconnected', {
            playerId: player.id,
            playerName: this.getPlayerLogName(player)
        });
        return true;
    }

    /**
     * 选将阶段断线兜底：30 秒内未重连且未选将时自动选择，避免整局卡在选将
     */
    _scheduleHeroSelectFallback(player) {
        if (!this._heroSelectFallbackTimers) {
            this._heroSelectFallbackTimers = new Map();
        }
        if (this._heroSelectFallbackTimers.has(player.id)) return;
        if (this.heroSelectResults && this.heroSelectResults.has(player.id)) return;

        const timer = setTimeout(() => {
            this._heroSelectFallbackTimers.delete(player.id);
            if (this.phase !== GAME_PHASES.HERO_SELECT) return;
            const current = this.getPlayer(player.id);
            if (!current || current.isConnected) return;
            if (this.heroSelectResults && this.heroSelectResults.has(player.id)) return;
            this.log(`${this.getPlayerLogName(current)} 选将超时，自动选择武将`, 'system');
            try {
                this.aiSelectHero(player.id);
            } catch (err) {
                console.error('[GameEngine] 选将兜底自动选择失败:', err);
            }
        }, 30000);
        if (typeof timer.unref === 'function') timer.unref();
        this._heroSelectFallbackTimers.set(player.id, timer);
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
            this.gameWinner = 'none';
            this.cancelAllInteractions('all_players_disconnected');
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
        this.cancelAllInteractions('disconnect', playerId);
        this.log(`${this.getPlayerLogName(player)} 断开连接，由AI接管`, 'system');
        this.emit('player_disconnected', {
            playerId: player.id,
            playerName: this.getPlayerLogName(player),
            aiTakeover: true
        });

        // 选将阶段掉线：若一直未重连，30 秒后自动选将，避免整局卡在选将阶段
        if (this.phase === GAME_PHASES.HERO_SELECT) {
            this._scheduleHeroSelectFallback(player);
        }

        const currentPlayer = this.getCurrentPlayer();
        if (currentPlayer && currentPlayer.id === playerId && this.phase === 'play') {
            this.log(`${this.getPlayerLogName(player)}(AI接管) 自动结束出牌阶段`, 'system');
            setTimeout(() => {
                if (this.gameState === 'ended') return;
                const cp = this.getCurrentPlayer();
                // 重连成功（isAI 已复位）时不再自动结束其回合
                if (cp && cp.id === playerId && cp.isAI) {
                    this.endTurn(playerId);
                }
            }, this.fastMode ? 0 : 1000);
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

    registerInteraction({ playerId, kind, responseType, timeout = null }) {
        const interactionId = `interaction_${Date.now().toString(36)}_${++this._interactionSequence}`;
        const record = {
            interactionId,
            playerId,
            kind,
            responseType,
            status: 'emitted',
            readyReceived: false,
            readyTimer: null,
            responseTimer: null,
            resolve: null,
            timeout,
            createdAt: Date.now()
        };
        this.interactionRecords.set(interactionId, record);
        this.interactionBacklog.push(interactionId);
        return { interactionId, interactionKind: kind };
    }

    _takeEmittedInteraction(playerId, kind, responseType) {
        for (let i = 0; i < this.interactionBacklog.length; i++) {
            const record = this.interactionRecords.get(this.interactionBacklog[i]);
            if (!record || record.status !== 'emitted') continue;
            if (record.playerId !== playerId || record.kind !== kind || record.responseType !== responseType) continue;
            this.interactionBacklog.splice(i, 1);
            return record;
        }
        return null;
    }

    /**
     * 清理指定玩家同类型仍处于 'emitted'（未被 waitForResponse 认领）的僵尸交互。
     * 背景：某次 response_required 事件因流程异常未被 waitForResponse 消费时，记录会
     * 永久滞留 interactionBacklog；此后每次同类型询问 _takeEmittedInteraction 都命中
     * 最旧的僵尸记录并等待其 Ready（客户端持有的是新 interactionId，永远不会就绪），
     * Ready 看门狗超时后代答，僵尸链继续后移——表现为"连续多次不弹响应询问直接受伤"。
     * 在 GameEventRouter 下发新询问前调用，把僵尸记录取消出队。
     */
    purgeStaleEmittedInteractions(playerId, kind, responseType) {
        let purged = 0;
        for (const record of [...this.interactionRecords.values()]) {
            if (record.status === 'emitted' && record.playerId === playerId &&
                record.kind === kind && record.responseType === responseType) {
                this._cancelInteraction(record, 'stale_purge');
                purged++;
            }
        }
        if (purged > 0) {
            console.warn(`[GameEngine] 清理 ${purged} 条未消费的同类型 emitted 交互 (playerId=${playerId}, kind=${kind}, responseType=${responseType})`);
        }
        return purged;
    }

    getActiveInteraction(playerId, kind = null) {
        for (const record of this.interactionRecords.values()) {
            if (record.playerId !== playerId) continue;
            if (kind && record.kind !== kind) continue;
            if (['emitted', 'waiting_ready', 'waiting_response', 'settling'].includes(record.status)) {
                return record;
            }
        }
        return null;
    }

    hasPendingInteractions() {
        for (const record of this.interactionRecords.values()) {
            if (['emitted', 'waiting_ready', 'waiting_response', 'settling'].includes(record.status)) return true;
        }
        return false;
    }

    /**
     * V10（2026-12-08）：与 hasPendingInteractions 相同，但可排除指定类型。
     * 出牌阶段计时有效性检查用它排除 play_phase 交互本身——play_phase 交互
     * 在整个出牌阶段都处于 waiting_response，不能作为"有挂起交互"阻断出牌超时。
     */
    hasPendingInteractionsExcluding(excludeKind = null) {
        for (const record of this.interactionRecords.values()) {
            if (excludeKind && record.kind === excludeKind) continue;
            if (['emitted', 'waiting_ready', 'waiting_response', 'settling'].includes(record.status)) return true;
        }
        return false;
    }

    /**
     * V10（2026-12-08）：结算指定玩家仍活跃的 play_phase 交互并广播 interaction_cancelled，
     * 让客户端清理出牌阶段交互状态（UI 由随后的 phase_change 事件驱动）。
     * endTurn（玩家主动/超时兜底）入口必须调用。
     */
    settlePlayPhaseInteraction(playerId, reason = 'turn_end') {
        for (const record of [...this.interactionRecords.values()]) {
            if (record.playerId !== playerId || record.kind !== 'play_phase') continue;
            if (!['emitted', 'waiting_ready', 'waiting_response', 'settling'].includes(record.status)) continue;
            this._clearInteractionTimers(record);
            this._settleInteraction(record, { playerId, response: 'pass', cancelled: false, reason });
            this.emit('interaction_cancelled', {
                interactionId: record.interactionId,
                playerId,
                kind: record.kind,
                reason,
                timestamp: Date.now()
            });
            return true;
        }
        return false;
    }

    _clearInteractionTimers(record) {
        if (record.readyTimer) clearTimeout(record.readyTimer);
        if (record.responseTimer) clearTimeout(record.responseTimer);
        record.readyTimer = null;
        record.responseTimer = null;
    }

    _beginInteractionSettlement(record) {
        if (!record || record.status !== 'waiting_response') return false;
        this._clearInteractionTimers(record);
        record.status = 'settling';
        return true;
    }

    _settleInteraction(record, result) {
        if (!record || ['settled', 'cancelled'].includes(record.status)) return false;
        this._clearInteractionTimers(record);
        record.status = result?.cancelled ? 'cancelled' : 'settled';
        this.interactionRecords.delete(record.interactionId);
        this.interactionBacklog = this.interactionBacklog.filter(id => id !== record.interactionId);
        const resolve = record.resolve;
        record.resolve = null;
        if (resolve) resolve(result);
        return true;
    }

    _cancelInteraction(recordOrId, reason = 'cancelled') {
        const record = typeof recordOrId === 'string'
            ? this.interactionRecords.get(recordOrId)
            : recordOrId;
        if (!record) return false;
        const result = {
            playerId: record.playerId,
            response: 'disconnect',
            responseType: record.responseType,
            interactionId: record.interactionId,
            cancelled: true,
            reason
        };
        return this._settleInteraction(record, result);
    }

    cancelAllInteractions(reason = 'cancelled', playerId = null) {
        const records = [...this.interactionRecords.values()];
        for (const record of records) {
            if (!playerId || record.playerId === playerId) {
                this._cancelInteraction(record, reason);
            }
        }
    }

    _handleInteractionTimeout(record, stage) {
        if (!record || !['waiting_ready', 'waiting_response'].includes(record.status)) return;
        const payload = {
            playerId: record.playerId,
            responseType: record.responseType,
            interactionId: record.interactionId,
            interactionKind: record.kind,
            timeoutStage: stage,
            timestamp: Date.now()
        };
        this.emit('response_timeout', payload);
        this._settleInteraction(record, {
            ...payload,
            response: 'timeout',
            cardId: null
        });
    }

    _activateInteraction(record) {
        if (!record || record.status !== 'waiting_ready') return false;
        if (record.readyTimer) clearTimeout(record.readyTimer);
        record.readyTimer = null;
        record.status = 'waiting_response';
        this.emit('response_countdown', {
            playerId: record.playerId,
            responseType: record.responseType,
            // V10：play_phase 倒计时需要 requestType 才能驱动客户端出牌阶段倒计时 UI
            requestType: record.kind === 'play_phase' ? 'play_phase' : undefined,
            interactionId: record.interactionId,
            interactionKind: record.kind,
            timeout: Math.ceil((record.timeout || TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT) / 1000),
            timestamp: Date.now()
        });
        // V10：play_phase 交互没有 waitForResponse 等待者，出牌计时由 TurnManager
        // （_playPhaseTimer，每次出牌 refreshPlayPhaseTimeout 重置）权威管理，
        // 这里不再设置 responseTimer，避免双重计时。
        if (record.kind !== 'play_phase') {
            record.responseTimer = setTimeout(() => {
                this._handleInteractionTimeout(record, 'response');
            }, record.timeout);
        }
        return true;
    }

    _waitForRegisteredInteraction(record, timeout) {
        return new Promise(resolve => {
            record.resolve = resolve;
            record.timeout = timeout;
            record.status = 'waiting_ready';
            record.readyTimer = setTimeout(() => {
                this._handleInteractionTimeout(record, 'ready');
            }, TIMEOUT_CONFIG.INTERACTION_READY_TIMEOUT_MS);
            if (record.readyReceived) this._activateInteraction(record);
        });
    }

    handleInteractionReady(playerId, interactionId, interactionKind = null) {
        const record = this.interactionRecords.get(interactionId);
        if (!record || record.playerId !== playerId) {
            return { success: false, error: '交互不存在或已结束' };
        }
        if (interactionKind && record.kind !== interactionKind) {
            return { success: false, error: '交互类型不匹配' };
        }
        if (record.status === 'waiting_response') {
            return { success: true, duplicate: true, interactionId };
        }
        if (record.status === 'emitted') {
            record.readyReceived = true;
            if (record.kind === 'play_phase') {
                // V10：出牌阶段交互没有 waitForResponse 等待者，Ready 即激活并通知
                // TurnManager 从此刻开始 60s 出牌计时（对齐客户端 UI 挂载时刻，
                // 消除"服务端墙钟先于客户端回放"导致的出牌阶段被跳过）。
                this._activateInteraction(record);
                this.turnManager?.onPlayPhaseReady?.(record.playerId);
            }
            return { success: true, pending: true, interactionId };
        }
        if (record.status !== 'waiting_ready') {
            return { success: false, error: '交互当前不可就绪' };
        }
        this._activateInteraction(record);
        return { success: true, interactionId };
    }

    handleResponse(playerId, response, cardId = null, responseType = null, extraData = null, protocol = {}) {
        console.log(`[GameEngine] handleResponse: playerId=${playerId}, response=${response}, cardId=${cardId}, responseType=${responseType}, extraData=`, extraData);
        const resultData = { playerId, response, cardId, responseType, convertedBy: extraData?.convertedBy || null, useAs: extraData?.useAs || null, heroSlot: extraData?.heroSlot || null, targetId: extraData?.targetId || null, targetIds: extraData?.targetIds || null, cardIds: extraData?.cardIds || null, extraData };
        const interactionId = protocol.interactionId || null;

        if (protocol.strict || interactionId) {
            const record = this.interactionRecords.get(interactionId);
            if (!record || record.playerId !== playerId ||
                !['response', 'reveal_hero'].includes(record.kind) ||
                record.status !== 'waiting_response' ||
                record.responseType !== responseType) {
                console.warn(`[GameEngine] 拒绝无效或陈旧响应: playerId=${playerId}, interactionId=${interactionId}, responseType=${responseType}`);
                return false;
            }

            resultData.responseType = record.responseType;
            resultData.interactionId = interactionId;

            // 所有副作用都必须放在严格交互校验之后，旧响应不能触发转化技亮将。
            if (extraData?.convertedBy && response !== 'pass') {
                const revealPlayer = this.players.find(p => p.id === playerId);
                if (revealPlayer) {
                    this.checkAndRevealForSkill(revealPlayer, extraData.convertedBy, 'skill_response');
                }
            }
            this._settleInteraction(record, resultData);
            return true;
        }

        // 无 GameEventRouter 的纯引擎测试沿用旧回调协议。
        if (extraData?.convertedBy && response !== 'pass') {
            const revealPlayer = this.players.find(p => p.id === playerId);
            if (revealPlayer) {
                this.checkAndRevealForSkill(revealPlayer, extraData.convertedBy, 'skill_response');
            }
        }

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
                    if (originalType) resultData.responseType = originalType;
                    console.log(`[GameEngine] handleResponse: fell back to single pending callback key=${matchedKey}, responseType=${resultData.responseType}`);
                }
            }
        }

        if (callback) {
            callback(resultData);
        } else {
            this.pendingResponses.push(resultData);
        }
        return true;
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
        const kind = responseType === 'reveal_hero' ? 'reveal_hero' : 'response';
        const interaction = this._takeEmittedInteraction(playerId, kind, responseType);

        if (player && player.isAI) {
            if (interaction) this._cancelInteraction(interaction, 'ai_response');
            const aiResponse = this.getAIResponse(player, responseType);
            const thinkDelay = this.fastMode ? 0 : (this.aiThinkDelay || 1000);
            return new Promise(resolve => {
                setTimeout(() => {
                    resolve(aiResponse);
                }, thinkDelay);
            });
        }

        if (interaction) {
            return this._waitForRegisteredInteraction(interaction, timeout);
        }

        return new Promise((resolve) => {
            const pending = this.pendingResponses.find(
                r => r.playerId === playerId && r.responseType === responseType
            );
            if (pending) {
                this.pendingResponses = this.pendingResponses.filter(r => r !== pending);
                console.warn(`[waitForResponse] 从 pendingResponses 立即返回: playerId=${playerId}, responseType=${responseType}, pending.response=${pending.response}, pending.responseType=${pending.responseType}`);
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
        const interaction = this._takeEmittedInteraction(playerId, 'discard', 'discard');
        if (interaction) {
            return this._waitForRegisteredInteraction(interaction, timeout);
        }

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

    getAIResponse(player, responseType, context = {}) {
        // 2026-07-01 P1.3 重构：用 SkillRegistry 统一接口替换硬编码技能 ID
        // shan/sha/tao 分支改为复用 getAvailableShanCards/getAvailableShaCards/getAvailableTaoCards
        // 2026-07-06 wuxie 分支改为委托 AIBrain.shouldUseWuxie（价值+阈值决策）
        if (responseType === 'shan') {
            // 收集所有可用闪（真闪 + 转换闪），用 self_play 选价值最低打出
            const registry = this.skillRegistry;
            if (!registry) {
                const shanCard = player.handCards.find(c => c.key === 'shan');
                return shanCard
                    ? { playerId: player.id, response: 'shan', cardId: shanCard.id }
                    : { playerId: player.id, response: 'pass', cardId: null };
            }
            const candidates = registry.getAvailableShanCards(player).filter(it => it.card);
            const picked = this._pickSelfPlayCard(candidates, player, registry);
            if (picked) {
                const resp = { playerId: player.id, response: 'shan', cardId: picked.card.id };
                if (picked.convertedBy) resp.convertedBy = picked.convertedBy;
                return resp;
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'sha') {
            // 收集所有可用杀（真杀 + 转换杀），用 self_play 选价值最低打出
            const registry = this.skillRegistry;
            if (!registry) {
                const shaCard = player.handCards.find(c => SHA_KEYS.includes(c.key));
                return shaCard
                    ? { playerId: player.id, response: 'sha', cardId: shaCard.id }
                    : { playerId: player.id, response: 'pass', cardId: null };
            }
            const allItems = registry.getAvailableShaCards(player);
            // 优先单卡转换（武圣/龙胆/真杀），用 self_play 选价值最低
            const singleCardCandidates = allItems.filter(it => it.card);
            const picked = this._pickSelfPlayCard(singleCardCandidates, player, registry);
            if (picked) {
                const resp = { playerId: player.id, response: 'sha', cardId: picked.card.id };
                if (picked.convertedBy) resp.convertedBy = picked.convertedBy;
                return resp;
            }
            // 合牌项（丈八蛇矛）：用技能的 aiSelectCard 选 2 张
            const combineItem = allItems.find(it => it.isCombine);
            if (combineItem) {
                const zhangbaInstance = registry.getPlayerSkill?.(player, combineItem.convertedBy);
                if (zhangbaInstance && typeof zhangbaInstance.aiSelectCard === 'function') {
                    const selected = zhangbaInstance.aiSelectCard(player, player.handCards, {}, {});
                    if (selected && selected.length >= 2) {
                        return { playerId: player.id, response: 'sha', cardIds: selected.map(c => c.id), convertedBy: combineItem.convertedBy };
                    }
                }
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'tao') {
            // 修复（2026-07-13）：自救场景（player === 濒死目标）直接放行，不走 isTeammate 检查。
            //   原问题：isTeammate(self, self) 对内奸/混战模式返回 false，导致 AI 自救时直接 pass。
            //   isTeammate 的语义是"两个不同玩家是否是队友"，自己救自己不应走此判断。
            const isSelfRescue = this._dyingPlayerId === player.id;
            if (!isSelfRescue && this._dyingPlayerId && !this.isTeammate(player.id, this._dyingPlayerId)) {
                return { playerId: player.id, response: 'pass', cardId: null };
            }
            const registry = this.skillRegistry;
            const isSelf = this._dyingPlayerId === player.id;
            const candidates = [];
            // 通用 tao 弹窗只处理真桃/酒（急救走 onDyingAskCard 时点，由 JijiuSkill 处理）
            if (registry) {
                const currentPlayer = this.getCurrentPlayer();
                const isNotPlayerTurn = currentPlayer && currentPlayer.id !== player.id;
                if (isNotPlayerTurn) {
                    // 回合外：收集真桃（急救等转换牌走 onDyingAskCard 时点，不在此收集）
                    const availableTaos = registry.getAvailableTaoCards(player, { dyingPlayerId: this._dyingPlayerId });
                    for (const it of availableTaos) {
                        // 修复（2026-07-13）：过滤转换牌，避免 DeathSystem tao 响应处理拒绝非桃/酒卡牌
                        if (it.card && !it.convertedBy) candidates.push(it);
                    }
                } else {
                    // 自己回合内：仅真桃（急救不可用）
                    for (const c of player.handCards) {
                        if (c.key === 'tao') candidates.push({ card: c, convertedBy: null });
                    }
                }
            } else {
                const taoCard = player.handCards.find(c => c.key === 'tao');
                if (taoCard) candidates.push({ card: taoCard, convertedBy: null });
            }
            // 酒当桃（仅自己濒死时）— 非转换技，单独标记 respType='use'
            if (isSelf) {
                const jiuCard = player.handCards.find(c => c.key === 'jiu');
                if (jiuCard) candidates.push({ card: jiuCard, convertedBy: null, useAs: 'tao', _isJiuAsTao: true });
            }
            // 用 self_play 选价值最低打出（优先消耗酒等低价值牌，保留真桃）
            const picked = this._pickSelfPlayCard(candidates, player, registry);
            if (picked) {
                const isJiuAsTao = picked._isJiuAsTao === true;
                const resp = {
                    playerId: player.id,
                    response: isJiuAsTao ? 'use' : 'tao',
                    cardId: picked.card.id
                };
                if (picked.convertedBy) resp.convertedBy = picked.convertedBy;
                if (picked.useAs) resp.useAs = picked.useAs;
                return resp;
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        if (responseType === 'wuxie') {
            const wuxieCard = player.handCards.find(c => c.key === 'wuxie');
            if (!wuxieCard) {
                return { playerId: player.id, response: 'pass', cardId: null };
            }
            // 委托 AIBrain.shouldUseWuxie 做价值+阈值决策（统一入口）
            // AIBrain 实例间逻辑共享（都委托 gameEngine.gameMode），用 this.aiBrain 即可
            let shouldUse = false;
            const aiBrain = this.aiBrain;
            if (aiBrain && typeof aiBrain.shouldUseWuxie === 'function') {
                try {
                    shouldUse = aiBrain.shouldUseWuxie(player, context || {});
                } catch (err) {
                    console.warn('[getAIResponse] shouldUseWuxie 失败，保守不出:', err?.message || err);
                    // P0-4 修复（2026-07-22）：异常时保守不出无懈，避免随机保护敌方
                    shouldUse = false;
                }
            } else {
                // P0-4 修复（2026-07-22）：AIBrain 不可用时保守不出无懈
                shouldUse = false;
            }
            if (shouldUse) {
                return { playerId: player.id, response: 'use', cardId: wuxieCard.id };
            }
            return { playerId: player.id, response: 'pass', cardId: null };
        }

        // P1.1 清理：以下 responseType 已被 P0 修复覆盖（askSkillUse/askAndPick/requestPlayerChoice/requestResponse
        // 在 AI 分支提前 return，永不进入 getAIResponse），属于死代码，已删除：
        // jiushi/niepan/huogong_show/huogong_match/guicai/guidao/leiji/leiji_target/
        // fangzhu_ask/fangzhu/guohe_select/shunshou_select/hanbing_choice/ganglie_choice/ganglie_discard

        return { playerId: player.id, response: 'pass', cardId: null };
    }

    /**
     * self_play 场景选牌辅助：从候选牌中选价值最低的打出（保留高价值手牌）
     *
     * 统一入口：复用 SkillRegistry.pickBestCardsForAction，scenario='self_play' 默认 pick='low'
     * 用于 shan/sha/tao 等"卡牌响应"场景的 AI 选牌。
     *
     * @param {Array<{card, convertedBy?, useAs?, _isJiuAsTao?}>} candidates - 候选牌列表（wrapped 格式）
     * @param {Player} player - AI 玩家（既是评估者也是响应者）
     * @param {Object} registry - SkillRegistry 实例
     * @returns {{card, convertedBy?, useAs?, _isJiuAsTao?}|null} 选中的候选项，或 null
     */
    _pickSelfPlayCard(candidates, player, registry) {
        if (!candidates || candidates.length === 0 || !registry) return null;
        // 过滤掉没有 card 字段的项（防御性）
        const valid = candidates.filter(it => it && it.card);
        if (valid.length === 0) return null;
        // 调用统一选牌入口：self_play 场景默认 pick='low'，走 player 自己的技能修饰器
        const picked = registry.pickBestCardsForAction(valid, {
            scenario: 'self_play',
            target: player,
            count: 1,
            context: { evaluator: player, gameState: this.getGameState() }
        });
        if (!picked || picked.length === 0) return null;
        // pickBestCardsForAction 对 wrapped 格式原样返回（sort 浅拷贝，元素引用不变），
        // convertedBy/useAs/_isJiuAsTao 等额外字段保留
        return picked[0];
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
            // P0 修复：若 responseType 对应玩家拥有的技能，先问 aiShouldActivate
            if (responseType && this.skillRegistry?.hasPlayerSkill?.(player, responseType)) {
                const context = { sourcePlayerId, targetPlayerId, dyingPlayerId, ...extraEmitData };
                // 修复（2026-07-09 Bug 6）：AI 决策用完整 gameState（不传 viewerId，详见 askSkillUse 注释）
                const actResult = this.skillRegistry.aiShouldActivate(player, responseType, context, this.getGameState?.() || {});
                if (!actResult?.activate) {
                    return { response: 'pass', cardId: null, cardIds: null, virtual: null, viaSkill: null, useAs: null, convertedBy: null, raw: null };
                }
            }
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
            // P0 修复：通过 aiShouldActivate 钩子决策，而非无条件 return true
            // responseType 即 skillId（如 'fankui'/'ganglie' 等）
            // 守卫：仅当 responseType 对应玩家拥有的技能时才走钩子，否则 fallback 到原 return true
            if (responseType && this.skillRegistry?.hasPlayerSkill?.(player, responseType)) {
                // 统一将 sourcePlayerId/targetId 转换为 source/target Player 对象
                // 供技能类 aiShouldActivate(ctx) 直接使用（避免每个技能类重复 getPlayer 查询）
                const source = sourcePlayerId ? this.getPlayer(sourcePlayerId) : null;
                const targetId = extraEmitData?.targetId;
                const target = targetId ? this.getPlayer(targetId) : null;
                // 修复（2026-07-21 Bug 11 P2）：统一从 extraEmitData.dyingPlayerId 解析 dyingTarget
                //   原实现：context 不含 dyingTarget 字段，JijiuSkill/JiushiSkill 通过
                //     `context?.dyingTarget || context?.source` 兼容读取（hack 而非根本解决）
                //   修复：askSkillUse 作为统一入口负责构建完整 context，技能类只读不补
                //   责权明确：通用询问方法构建完整 context，技能类只读不补
                const dyingPlayerId = extraEmitData?.dyingPlayerId;
                const dyingTarget = dyingPlayerId ? this.getPlayer(dyingPlayerId) : null;
                const context = { sourcePlayerId, source, targetId, target, reason, ...(dyingTarget ? { dyingTarget } : {}), ...extraEmitData };
                // 修复（2026-07-09 Bug 6）：AI 决策必须使用完整游戏状态，不传 viewerId。
                //   原实现传 getGameState(player.id)（客户端显示视图），会隐藏其他玩家 handCards，
                //   导致 QixiSkill/TuxiSkill 等技能的 aiShouldActivate 检查 p.handCards.length 时失败，
                //   与 ActionDecisionEngine._collectSkillCandidates（传 this.engine.gameState 字符串，
                //   技能回退到 this.engine.players 拿到完整数据）的决策结果不一致，
                //   造成"第一次决策发动 → 第二次决策取消 → 取消发动"的噪音日志。
                //   getGameState(viewerId) 仅供客户端显示，AI 是服务端决策，应有完整信息。
                const result = this.skillRegistry.aiShouldActivate(player, responseType, context, this.getGameState?.() || {});
                if (result?.activate === true) {
                    // 技能动画提前：AI 确认发动后立即播报，再进入技能效果结算
                    this.announceSkillActivation(player, responseType, extraEmitData?.targetIds || []);
                    return true;
                }
                return false;
            }
            // responseType 非技能标识（如卡牌响应）→ 不播报技能动画
            return true;
        }
        // 安全校验：timeout 单位为毫秒，若传入值 < 1000 则很可能是误用了 COUNTDOWN_TIMES（秒）
        if (typeof timeout === 'number' && timeout > 0 && timeout < 1000) {
            console.warn(`[askSkillUse] timeout=${timeout}ms 过小，疑似误用 COUNTDOWN_TIMES（秒）作为 timeout（毫秒），已自动修正为 RESPONSE_TIMEOUTS.DEFAULT (${TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT}ms)。responseType=${responseType}`);
            timeout = TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT;
        }
        // 清理残留的 pendingResponses：防止上一轮同类型过期响应导致本轮 waitForResponse 立即返回
        const staleCount = this.pendingResponses.length;
        this.pendingResponses = this.pendingResponses.filter(
            r => !(r.playerId === player.id && r.responseType === responseType)
        );
        if (this.pendingResponses.length < staleCount) {
            console.warn(`[askSkillUse] 清理了 ${staleCount - this.pendingResponses.length} 条残留 pendingResponse (playerId=${player.id}, responseType=${responseType})`);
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
            // 技能动画提前：玩家确认发动后立即播报，再进入技能效果结算
            this.announceSkillActivation(player, responseType, extraEmitData?.targetIds || []);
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
            maxPick = 1,  // 2026-07-01 新增：选牌数量（1=单卡，2=合牌）
            aiPick = null
        } = options;

        const emptyResult = () => ({ used: false, targetId: null, targetIds: null, cardId: null, cardIds: null, raw: null });

        if (!player) return emptyResult();

        // AI 玩家
        if (player.isAI) {
            // P0 修复：先问 aiShouldActivate，再问 aiPick
            if (responseType && this.skillRegistry?.hasPlayerSkill?.(player, responseType)) {
                const context = { sourcePlayerId, ...extraEmitData };
                // 修复（2026-07-09 Bug 6）：AI 决策用完整 gameState（不传 viewerId，详见 askSkillUse 注释）
                const actResult = this.skillRegistry.aiShouldActivate(player, responseType, context, this.getGameState?.() || {});
                if (!actResult?.activate) return emptyResult();
            }
            if (aiPick) {
                const decision = await aiPick();
                if (!decision) return emptyResult();
                // 技能动画提前：AI 确认发动后立即播报
                this.announceSkillActivation(player, responseType, decision.targetIds || (decision.targetId ? [decision.targetId] : []));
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
                // 使用统一卡牌价值评估系统：选价值最高的 1 张
                // 走 player 自己的技能修饰器（self_use 场景）
                const c = this._pickAvailCardForAI(player, availCards, 1)[0];
                result.cardId = c.cardId || c.id || c;
            } else if (pickFrom === 'cards' && availCards.length > 0) {
                // 合牌模式：选 maxPick 张价值最高的牌
                const maxPick = extraEmitData.maxPick || 1;
                const picked = this._pickAvailCardForAI(player, availCards, maxPick);
                result.cardIds = picked.map(c => c.cardId || c.id || c);
            }
            // 技能动画提前：AI 默认推断路径确认发动后立即播报（目标尚未确定，先播横幅）
            this.announceSkillActivation(player, responseType, result.targetIds || (result.targetId ? [result.targetId] : []));
            return result;
        }

        // 人类玩家
        // 清理残留的 pendingResponses：防止上一轮同类型过期响应导致本轮 waitForResponse 立即返回
        const staleCountAP = this.pendingResponses.length;
        this.pendingResponses = this.pendingResponses.filter(
            r => !(r.playerId === player.id && r.responseType === responseType)
        );
        if (this.pendingResponses.length < staleCountAP) {
            console.warn(`[askAndPick] 清理了 ${staleCountAP - this.pendingResponses.length} 条残留 pendingResponse (playerId=${player.id}, responseType=${responseType})`);
        }

        const emitPayload = {
            playerId: player.id,
            responseType,
            reason,
            sourcePlayerId,
            timeout: countdownMs,
            ...extraEmitData
        };
        // 2026-07-01 合牌模式：通知客户端需要选 maxPick 张牌
        if (maxPick > 1) {
            emitPayload.maxPick = maxPick;
        }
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

        // 技能动画提前：玩家确认发动后立即播报，再进入技能效果结算
        this.announceSkillActivation(player, responseType, resp.targetIds || (resp.targetId ? [resp.targetId] : []));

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
     * AI 通用卡牌选择辅助方法（askAndPick 内部调用）
     *
     * 优先走统一卡牌价值评估系统（SkillRegistry.pickBestCardsForAction），
     * 无 registry 或 availCards 格式不支持时退化为随机选。
     *
     * @param {Player} player - AI 玩家
     * @param {Array} availCards - 候选牌（Card 对象或 {cardId, ...} 包装）
     * @param {number} count - 选出数量
     * @returns {Array} 排序后的前 N 张牌（与输入格式一致）
     */
    _pickAvailCardForAI(player, availCards, count) {
        if (!availCards || availCards.length === 0 || count <= 0) return [];
        const registry = this.skillRegistry;
        if (registry && typeof registry.pickBestCardsForAction === 'function') {
            // 检测格式：纯 Card 对象（有 key 字段）或 {cardId, ...} 包装
            const isCardObj = availCards.length > 0 && availCards[0].key;
            if (isCardObj) {
                const ctx = { evaluator: player, scenario: 'self_use', gameState: this.getGameState?.() };
                return registry.pickBestCardsForAction(availCards, {
                    target: player,
                    scenario: 'self_use',
                    count,
                    pick: 'high',
                    context: ctx
                });
            }
            // {cardId, ...} 包装格式：无法评估价值，按原顺序取前 N 张
            return availCards.slice(0, Math.min(count, availCards.length));
        }
        // 兜底：随机选
        const shuffled = [...availCards].sort(() => Math.random() - 0.5);
        return shuffled.slice(0, Math.min(count, shuffled.length));
    }

    /**
     * P3.3 助手：通用玩家选择接口（统一弹窗 + AI 兜底）
     */
    async requestPlayerChoice(player, responseType, { aiChoice, emitData = {}, parseResponse, timeout, fallbackOnTimeout = true } = {}) {
        if (player.isAI) {
            // P0 修复：若 responseType 对应玩家拥有的技能，先问 aiShouldActivate
            if (responseType && this.skillRegistry?.hasPlayerSkill?.(player, responseType)) {
                // 修复（2026-07-09 Bug 6）：AI 决策用完整 gameState（不传 viewerId，详见 askSkillUse 注释）
                const actResult = this.skillRegistry.aiShouldActivate(player, responseType, { ...emitData }, this.getGameState?.() || {});
                if (!actResult?.activate) return null;
            }
            return await (aiChoice ? aiChoice() : null);
        }

        // 清理残留的 pendingResponses：防止上一轮同类型过期响应导致本轮 waitForResponse 立即返回
        const staleCountRPC = this.pendingResponses.length;
        this.pendingResponses = this.pendingResponses.filter(
            r => !(r.playerId === player.id && r.responseType === responseType)
        );
        if (this.pendingResponses.length < staleCountRPC) {
            console.warn(`[requestPlayerChoice] 清理了 ${staleCountRPC - this.pendingResponses.length} 条残留 pendingResponse (playerId=${player.id}, responseType=${responseType})`);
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

    async discardCardsByIds(playerId, cardIds, protocol = {}) {
        const interactionId = protocol.interactionId || null;
        let interaction = null;
        if (protocol.strict || interactionId) {
            interaction = this.interactionRecords.get(interactionId);
            if (!interaction || interaction.playerId !== playerId ||
                interaction.kind !== 'discard' || interaction.status !== 'waiting_response') {
                return { success: false, error: '弃牌交互不存在、已结束或不匹配' };
            }
        }

        const player = this.getPlayer(playerId);
        if (!player) return { success: false, error: '玩家不存在' };

        if (!cardIds || !Array.isArray(cardIds) || cardIds.length === 0) {
            return { success: false, error: '无效的弃牌数据' };
        }

        // 第 29 批重构（2026-07-09）：改用统一入口 loseCardsFromHandAsync
        //   旧实现：player.removeCards + discardCards 老接口，绕过统一入口
        //   新实现：loseCardsFromHandAsync 统一处理 splice + 时点 + 日志 + emit
        //   - reason='phase' → silentLog 默认 false（输出"弃置了N张牌"日志），避免重复
        //   - destination='discard' → 内部移到弃牌堆 + 触发 afterCardDiscarded + emit cards_discarded
        //   - 内部自动触发 cardLost_after（连营可正确触发）、handCardsChanged、afterHandCardLost
        //   - 保留 callback/timer 清理逻辑（waitForDiscard 的 Promise resolve 依赖此机制）
        const cardsToRemove = [];
        for (const cid of cardIds) {
            const card = player.handCards.find(c => c.key === cid || c.id === cid);
            if (card) cardsToRemove.push(card);
        }
        if (cardsToRemove.length === 0) {
            return { success: false, error: '没有找到要弃置的牌' };
        }

        // 在任何移牌副作用之前完成协议校验并锁定交互，防止重复提交并发移牌。
        if (interaction) this._beginInteractionSettlement(interaction);

        let removed;
        try {
            removed = await this.loseCardsFromHandAsync(player, cardsToRemove, {
                reason: 'phase',
                destination: 'discard'
            });
        } catch (error) {
            if (interaction) {
                this._settleInteraction(interaction, {
                    playerId,
                    response: 'disconnect',
                    responseType: 'discard',
                    interactionId,
                    cancelled: true,
                    reason: 'discard_error'
                });
            }
            throw error;
        }

        if (interaction) {
            this._settleInteraction(interaction, {
                playerId,
                response: 'discard',
                responseType: 'discard',
                cardIds,
                interactionId
            });
        } else {
            // 无 Router 的纯引擎路径保留原 callback/timer 清理逻辑。
            const callback = this.discardCallbacks.get(playerId);
            if (callback) {
                this.discardCallbacks.delete(playerId);
                const timer = this.discardTimers.get(playerId);
                if (timer) clearTimeout(timer);
                this.discardTimers.delete(playerId);
                callback();
            }
        }

        return {
            success: true,
            removed: removed.map(c => c.toJSON ? c.toJSON() : c),
            removedCount: player.handCards.length
        };
    }

    async endTurn(playerId) {
        return this.turnManager.endTurn(playerId);
    }

    sleep(ms) {
        if (this.fastMode) return Promise.resolve();
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    getHandLimit(player) {
        return this.turnManager.getHandLimit(player);
    }

    aiSelectDiscard(player, count) {
        return this.turnManager.aiSelectDiscard(player, count);
    }

    async executeEndPhase(player) {
        return this.turnManager.executeEndPhase(player);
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
            // 第 37 批修复：检查是否通过共享挂载获得了该技能
            // 例如：黄天（主公技）通过 shareScope 共享给同势力角色
            const hasSharedSkill = this.skillRegistry?.hasPlayerSkill(player, skillId);
            if (!hasSharedSkill) {
                return { success: false, error: '你没有该技能' };
            }
        }

        const limitCheck = this.checkSkillLimit(skillId, playerId);
        if (!limitCheck.allowed) {
            return { success: false, error: limitCheck.reason };
        }

        const targets = (targetIds || []).map(tid => this.getPlayer(tid)).filter(p => p);

        // 2026-07-24 新增：可主动亮将的锁定技（如马术）仅亮将，不触发 onActivateSkill 时点
        // 设计原则：
        //   - 不硬编码技能名：通过 SkillRegistry 查询技能实例的 canRevealManually() 钩子判定
        //   - 复用基础设施：走 checkAndRevealForSkill 统一亮将入口
        //   - 责权明确：本入口只管"亮将"，技能效果由各自钩子（getDistanceModifier 等）生效
        //   - 入口统一：客户端 activateSkill 调用统一走此入口，不绕过
        const manualRevealSkill = this.skillRegistry?.getPlayerSkill(player, skillId);
        if (manualRevealSkill && typeof manualRevealSkill.canRevealManually === 'function'
            && manualRevealSkill.canRevealManually()) {
            // 仅亮将，不执行任何效果
            this.checkAndRevealForSkill(player, skillId, 'manual_reveal');
            this.log(`${this.getPlayerLogName(player)} 主动亮将【${this._getSkillDisplayName(skillId)}】`, 'skill', {
                playerId, skillId, reason: 'manual_reveal'
            });
            this.emit('skill_activated', {
                playerId,
                skillId,
                targetIds: [],
                additionalData: { manualReveal: true }
            });
            return { success: true, message: `${skillId} 已亮将`, manualReveal: true };
        }

        // 第 24 批 P1+P2 合并（2026-06-13）：zhangba 已迁移到 ZhangbaSkill 类
        // 走统一的 onActivateSkill 时点 + dispatchTiming，不再走 skillExecutor.executeSkill 旧路径
        const activateCtx = {
            player,
            skillId,
            targets,
            additionalData,
            source: this._lastDamageSource
        };
        // P47 修复（2026-07-29 修正）：亮将移到"技能执行成功后"
        //   原实现：checkAndRevealForSkill 在 triggerTiming 之前调用（入口亮将），
        //     当技能因 shaCount 超限/无目标/玩家取消等原因失败时，亮将已不可撤销执行，
        //     同时触发暗双将 maxHp/hp 重算副作用（用户可见血量变化）。
        //   官方规则：亮将只有在技能能发动成功时才触发。
        //   修复：移到 cancelled 检查之后，确保仅技能成功时才亮将。
        //   保留 P47 核心精神：亮将统一在 activateSkill 内处理，不散落在各技能类内部。

        // testMode：技能执行前输出预选目标（Bug 14 2026-07-25 日志完善）
        //   原日志在 await 之后输出，导致伤害/死亡日志混入；提前到 triggerTiming 之前保证顺序
        //   去除 [测试] 前缀（testMode 本身已是测试输出，前缀冗余污染日志）
        if (this.testMode && targets.length > 0) {
            const targetDistInfo = this._formatTargetsWithDistance(player, targets);
            this.log(`${this.getPlayerLogName(player)} 发动【${this._getSkillDisplayName(skillId)}】预选目标：${targetDistInfo}`, 'skill', {
                playerId, skillId, targetIds: targets.map(t => t.id)
            });
        }

        // Bug 3 修复（2026-07-30）：暗将主动技需先亮将才能发动
        // 官方规则：暗将的武将技能不发挥作用，主动技需先亮将
        // 根因：服务端 activateSkill 入口缺少暗将守卫，AI 通过 AIBrain → activateSkill
        //   路径直接调用时，暗将技能会被 triggerTiming('onActivateSkill') 执行，
        //   亮将发生在技能执行之后（P47 修复后），违反"暗将技能不发挥作用"的官方规则。
        //   客户端 Game.activateSkill 已有暗将询问（askRevealForSkill），但服务端无防御性守卫。
        // 修复：在 triggerTiming 之前检查暗将状态
        //   - AI：已通过 ActionDecisionEngine 决定发动技能，直接亮将（亮将是发动的前提）
        //   - 真人联机模式：客户端应已完成亮将询问，此处作为防御性检查直接拒绝
        // 设计原则：
        //   - 不硬编码技能名：通过 isHidden() 统一接口判定
        //   - 复用基础设施：走 checkAndRevealForSkill 统一亮将入口
        //   - 责权明确：本守卫只管"暗将主动技需先亮将"，技能效果由各自钩子生效
        //   - 入口统一：所有主动技发动都走 activateSkill 入口，守卫统一生效
        // 与 P47 关系：P47 修复"系统自动亮将"（非暗将技能成功后才亮将）；
        //   本守卫处理"玩家/AI 主动亮将"（暗将技能发动的必要前提），两者不冲突
        const skillInstanceForReveal = this.skillRegistry?.getPlayerSkill(player, skillId);
        if (skillInstanceForReveal && typeof skillInstanceForReveal.isHidden === 'function'
            && skillInstanceForReveal.isHidden()) {
            if (player.isAI) {
                // AI：已通过 ActionDecisionEngine.selectBestAction 决定发动技能，直接亮将
                // player.revealHero 同步设置 skill.hidden=false，checkAndRevealForSkill 内部调用
                this.checkAndRevealForSkill(player, skillId, 'skill_activation');
                // 防御性检查：亮将失败则取消发动
                if (skillInstanceForReveal.isHidden()) {
                    this.log(`${this.getPlayerLogName(player)} 暗将亮将失败，取消发动【${this._getSkillDisplayName(skillId)}】`, 'skill', {
                        playerId, skillId, reason: 'reveal_failed'
                    });
                    return { success: false, error: 'reveal_failed' };
                }
            } else {
                // 真人联机模式：客户端 Game.activateSkill 已通过 askRevealForSkill 处理亮将询问，
                //   走到此处说明客户端未正确处理或绕过了暗将检查，作为防御性检查直接拒绝
                // 单机模式下不会走到这里（客户端 activateSkill 已处理暗将询问）
                this.log(`${this.getPlayerLogName(player)} 暗将技能未亮将，拒绝发动【${this._getSkillDisplayName(skillId)}】`, 'skill', {
                    playerId, skillId, reason: 'skill_hidden'
                });
                return { success: false, error: 'skill_hidden' };
            }
        }

        // 技能发动动画提前：确认发动后立即广播动画事件，再进入效果结算
        // 判定依据：
        //   - additionalData.confirmed：联机真人已在前端完成确认（P47 参数回收方案）
        //   - player.isAI：AI 已由 ActionDecisionEngine 决策发动
        // 未能提前判定的真人旧流程由 askSkillUse 确认时统一补播（见 askSkillUse）
        if (additionalData?.confirmed === true || player.isAI) {
            this.announceSkillActivation(player, skillId, targets);
        }

        // 主动技激活上下文：技能类内部若已 emit 正式 skill_activated，框架收尾不再重复 emit
        // 使用栈式保存/恢复，兼容技能效果内部嵌套调用 activateSkill 的场景
        const previousActivationEmitState = this._skillActivationEmitState;
        const activationEmitState = { playerId, skillId, emitted: false };
        this._skillActivationEmitState = activationEmitState;

        try {
            await this.triggerTiming('onActivateSkill', activateCtx, { skipPlayerDispatch: true });
        } catch (err) {
            this._skillActivationEmitState = previousActivationEmitState;
            throw err;
        }
        // onActivateSkill 是"玩家主动发动特定技能"事件，不是"广播给所有技能"事件
        // handleTimingOnActivateSkill 内部已通过 getPlayerSkill 精准路由到 skillId 对应的技能实例
        // skipPlayerDispatch=true 跳过阶段2，避免对其他玩家做无意义的 dispatchTiming
        // P45 修复：技能可通过设置 activateCtx.cancelled = true 取消发动
        // （如限一次命中、玩家取消 askSkillUse、超时、未选牌等提前 return 路径）
        if (activateCtx.cancelled) {
            this._skillActivationEmitState = previousActivationEmitState;
            // 技能已提前播报动画但最终取消 → 清除播报记录，避免影响下次发动
            this.clearSkillAnnouncement(playerId, skillId);
            // 第 27 批修复（2026-07-09）：使用 Utils.formatCancelReason 将英文 ID 转换为中文
            const rawReason = activateCtx.cancelReason || 'cancelled';
            this.log(`${this.getPlayerLogName(player)} 取消发动【${this._getSkillDisplayName(skillId)}】(原因: ${Utils.formatCancelReason(rawReason)})`, 'skill', {
                playerId,
                skillId,
                reason: rawReason
            });
            return { success: false, error: rawReason };
        }

        // P47 修复（2026-07-29 修正）：技能执行成功后才亮将
        //   官方规则：亮将只有在能发动成功时才触发。
        //   位置说明：cancelled 检查之后、skill_activated emit 之前，
        //   确保客户端收到 skill_activated 时亮将已完成。
        this.checkAndRevealForSkill(player, skillId);

        // 技能可选择性通过 activateCtx.result 传回执行结果
        let result = activateCtx.result || { success: true, message: `技能 ${skillId} 由新类执行` };

        if (result && result.success !== false) {
            const limitInfo = this.getSkillLimit(skillId);
            if (limitInfo) {
                this.recordSkillUsed(playerId, skillId, limitInfo.scope);
            }
        }

        // 技能激活日志由技能类自行输出（含详细效果信息如目标/卡牌/手牌变化），
        // 框架不再重复输出"发动【X】"日志，避免技能层和系统层重复记录。
        // 仅保留 skill_activated 事件供客户端显示技能动画；技能类已发过则不再补发。
        if (!activationEmitState.emitted) {
            this.emit('skill_activated', {
                playerId,
                skillId,
                targets: targetIds,
                result
            });
        }
        this._skillActivationEmitState = previousActivationEmitState;

        // testMode：技能结算后输出实际目标（Bug 14 2026-07-25 日志完善）
        //   技能内部可能重选目标，预选目标与实际不一致时输出差值
        //   仅当技能通过 ctx.result.targetId 回传了实际目标，且与预选不同时输出
        //   去除 [测试] 前缀（testMode 本身已是测试输出，前缀冗余污染日志）
        // Bug7 修复（2026-07-27）：日志时序问题
        //   根因：技能执行过程中目标可能死亡，日志在技能结束后打印时显示"(已死亡)"
        //   误导审计以为"对死亡目标发动技能"。实际上技能发动时目标存活，是正常击杀
        //   修复：日志使用目标名字+ID，不调用 _formatTargetsWithDistance（会追加死亡标记）
        //   死亡状态通过 result.targetWasAlive 字段记录（技能类执行开始时的快照）
        if (this.testMode && result?.targetId) {
            const actualTarget = this.getPlayer(result.targetId);
            if (actualTarget && !targets.find(t => t.id === actualTarget.id)) {
                const targetName = this.getPlayerLogName(actualTarget);
                this.log(`${this.getPlayerLogName(player)} 发动【${this._getSkillDisplayName(skillId)}】实际目标：${targetName}`, 'skill', {
                    playerId, skillId, targetIds: [actualTarget.id]
                });
            }
        }

        return result;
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

    triggerTimingSync(timing, context, options = {}) {
        if (this.gameState === 'ended') return;
        this.emit('timing', { timing, ...context });

        // ===== 阶段 1：系统级 timingHandlers（聚合/占位/特殊处理）=====
        const handlers = this.timingHandlers[timing];
        if (handlers && handlers.length > 0) {
            for (const handlerInfo of [...handlers]) {
                const handler = typeof handlerInfo === 'function' ? handlerInfo : handlerInfo.handler;
                handler.call(this, context);
                if (context && context.cancelled) return;
            }
        }

        // ===== 阶段 2：按座次逆时针遍历玩家，调 dispatchTimingSync（统一多玩家分发）=====
        // 架构统一（2026-07-25）：与 triggerTiming 阶段2 对齐
        //   同步时点的技能方法必须是 sync（如 onModifyHealAmount/onModifyCardRange/onDying）
        //   若未来有 async 技能监听同步时点，应改用 triggerTiming（async）而非 triggerTimingSync
        //
        // options 参数（与 triggerTiming 一致）：
        //   - includeDead: 是否包含已死亡玩家
        //   - skipPredicate: 额外跳过判断 (player) => boolean
        //   - startPlayer: 起始玩家（默认当前回合角色）
        //   - skipPlayerDispatch: 是否跳过玩家遍历（纯系统级时点用）
        if (options.skipPlayerDispatch) return;
        if (context && context.cancelled) return;
        if (!this.skillRegistry?.dispatchTimingSync) return;

        const includeDead = options.includeDead === true;
        const skipPredicate = options.skipPredicate;
        const startPlayer = options.startPlayer || this.getCurrentPlayer();
        const startIndex = startPlayer ? this.players.indexOf(startPlayer) : 0;
        const playersCount = this.players.length;

        for (let i = 0; i < playersCount; i++) {
            const idx = (startIndex + i) % playersCount;
            const p = this.players[idx];
            if (!includeDead && p.isDead) continue;
            if (typeof skipPredicate === 'function' && skipPredicate(p)) continue;
            this.skillRegistry.dispatchTimingSync(timing, context, p);
            if (context && context.cancelled) return;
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
        // 架构统一（2026-07-25）：移除内部 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   原实现：registerTimingHandler('cardLost_after') 内部 dispatchTiming('cardLost_after', ctx, player)
        //   问题：与阶段2 重复派发（阶段2 已遍历所有玩家，含 player 自己）
        //   修复：阶段2 自动按座次逆时针遍历所有玩家
        //   技能类自行判断触发条件：
        //     - LianyingSkill.onCardLost_After: self === ctx.player + 手牌数 === 0（连营）
        this.registerTimingHandler('cardLost_after', (ctx) => {
            const { player } = ctx || {};
            if (!player || player.isDead) return;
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
        this.registerTimingHandler('onDyingAskCard', this.dispatchOnDyingAskCard); // 新增：濒死救援卡时点（2026-06-11 第 8 批补正）
        this.registerTimingHandler('onDyingAskSpecialty', this.dispatchOnDyingAskSpecialty); // 新增：濒死特殊技能时点（2026-06-11 第 8 批补正）
        // 注：原 registerTimingHandler('onDeath', this.dispatchOnDeath) 已移除（2026-07-25 死代码清理）
        //   onDeath 时点改由 processPlayerDeath 步骤 6 直接调用 e.triggerTiming('onDeath', ...) 统一入口
        //   阶段1 系统级 handler 无需注册，阶段2 自动按座次遍历派发到技能类
        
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
        // ⭐ producingShan 时点语义：步 3 — "出虚拟闪"（不消耗手牌）
        //   唯一监听器：八卦阵（BaguaSkill）— 装备者判定后放虚拟闪
        //   武圣/龙胆等"消耗手牌"的转换 **不**挂这里（走步 4 _askHandShan + convertedBy 字段）
        //   容易混淆点：把"出闪方式"误挂这里（武圣/龙胆不是这里）
        this.registerTimingHandler('producingShan', this.handleTimingProducingShan);   // 步 3：出闪（八卦阵）

        // 新增：杀响应流程 5 步时点（详见 ShaResponseSystem）
        this.registerTimingHandler('canRespondSha', this.handleTimingCanRespondSha);    // 步 1：是否可响应
        this.registerTimingHandler('askingForSha', this.handleTimingAskingForSha);      // 步 2：求杀（激将）
        // ⭐ producingSha 时点语义：步 3 — "出虚拟杀"（不消耗手牌）
        //   当前**无监听器**是**正确**的（P32a 批次 2026-06-15 确认）：
        //   - 武圣（红牌当杀）/龙胆（闪当杀）等"消耗手牌"的转换不挂这里
        //   - 它们走步 4 _askHandSha + convertedBy 字段
        //   - 八卦阵类"出虚拟杀不消耗手牌"未来若有新技能，再挂这里
        //   容易混淆点：把武圣误挂这里（武圣消耗手牌走步 4）
        this.registerTimingHandler('producingSha', this.handleTimingProducingSha);      // 步 3：出杀（暂无监听器）
    }

    async handleTimingAfterCardDiscarded(context) {
        const { cards } = context;
        if (!cards || !Array.isArray(cards) || cards.length === 0) return;

        // 架构统一（2026-07-25）：移除多玩家遍历 + 硬编码 luoying 守卫
        //   triggerTiming 阶段2 已按座次逆时针遍历所有玩家，对每个玩家调
        //   dispatchTiming('afterCardDiscarded', context, p)
        //   落英(LuoyingSkill.onAfterCardDiscarded) 内部自行判断 player.id !== sourcePlayer.id
        //   未来其他监听 afterCardDiscarded 的技能也无需改架构
    }

    async handleTimingAfterJudgeResolved(context) {
        // 架构统一（2026-07-25）：移除硬编码 tiandu/songwei 守卫 + 移除手动查找主公逻辑
        //   原实现：hasPlayerSkill(player, 'tiandu') + 手动查找曹丕主公 + hasPlayerSkill(lord, 'songwei')
        //   问题：硬编码技能名 + 仅派发给特定玩家，未来新技能监听同时点无法触达
        //   修复：通过 triggerTiming 派发 judgeAfter/afterJudge 时点
        //         阶段2自动按座次逆时针遍历所有玩家
        //   技能类自行判断触发条件：
        //     - TianduSkill.onJudgeAfter: 仅自己判定(player.id === self.id) + 防重复(takenByTiandu)
        //     - SongweiSkill.onAfterJudge: 仅主公(self.role==='lord') + 其他魏势力角色判定 + 黑色判定牌
        //
        // 注意：TianduSkill 注册在 judgeAfter 时点，SongweiSkill 注册在 afterJudge 时点
        //   需分别 triggerTiming 触发，让各自订阅者收到
        //   judgeAfter 时点 TurnManager 也会触发（仅含 player/judgeCard），
        //   但 TianduSkill 内部判断 resultCard 存在性，无 resultCard 时早返回，不会重复触发

        // judgeAfter: 天妒监听（自己判定获得判定牌）
        await this.triggerTiming('judgeAfter', context);
        if (context && context.cancelled) return;

        // afterJudge: 颂威监听（主公对其他魏势力黑色判定摸牌）
        await this.triggerTiming('afterJudge', context);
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
        const { player } = context;
        if (!player || player.isDead) return;
        // 架构统一（2026-07-25）：移除多玩家遍历 + 硬编码 faen 守卫
        //   triggerTiming 阶段2 已按座次逆时针遍历所有玩家，对每个玩家调
        //   dispatchTiming('afterFlip', context, p)
        //   法恩(FaenSkill.onAfterFlip) 内部自行判断 target 存活 + isAlly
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
        const { player } = context;
        if (!player || player.isDead) return;
        // 架构统一（2026-07-25）：移除多玩家遍历 + 硬编码 faen 守卫
        //   triggerTiming 阶段2 已按座次逆时针遍历所有玩家，对每个玩家调
        //   dispatchTiming('afterChain', context, p)
        //   法恩(FaenSkill.onAfterChain) 内部自行判断 target 存活 + isAlly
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

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   原实现：dispatchTiming('afterEquipLost', context, player) 仅派发给装备丢失者
        //   修复：阶段2 自动按座次逆时针遍历所有玩家（含 player 自己）
        //   技能类自行判断触发条件：
        //     - BaiyinSkill.onAfterEquipLost: lostCard.key === 'baiyin'（装备者身上触发）
        //     - XiaojiSkill.onAfterEquipLost: 装备被弃置时摸牌（装备者身上触发）
        //   注：白银狮子技能实例在 afterEquipLost 时点时仍挂载在玩家上
        //       （_detachEquipmentSkill 在 triggerTiming 之后执行），阶段2 自然能找到 BaiyinSkill
    }

    async handleTimingAfterHandCardLost(context) {
        // 连营（LianyingSkill.onCardLost_After）已通过 cardLost_after 时点统一路由
        // （见本文件 registerTimingHandler('cardLost_after', ...) 第 3557 行附近）
        // afterHandCardLost 时点当前无其他订阅者，保留方法体作为扩展占位
        const { playerId } = context;
        const player = this.players.find(p => p.id === playerId);
        if (!player || player.isDead) return;
    }

    async handleTimingBeforeTargeted(context) {
        const { target } = context;
        if (!target || target.isDead) return;

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   原实现：dispatchTiming('beforeTargeted', context, target) 仅派发给目标玩家
        //   修复：阶段2 自动按座次逆时针遍历所有玩家（含 target 自己）
        //   技能类自行判断触发条件：
        //     - QianxunSkill/KongchengSkill/WeimuSkill.onBeforeTargeted: 内部判断 self === target + 卡牌类型
        //   副作用（reveal/log/emit/cancelled）已下沉到各技能类的 onBeforeTargeted 方法
    }

    async handleTimingOnTargeted(context) {
    }

    async handleTimingAfterTargeted(context) {
        const { target } = context;
        if (!target || target.isDead) return;
        // 架构统一（2026-07-25）：移除硬编码 liuli 守卫
        //   triggerTiming 阶段2 已按座次逆时针遍历所有玩家，对每个玩家调
        //   dispatchTiming('afterTargeted', context, p)
        //   流离(LiuliSkill.onAfterTargeted) 内部通过 ctx.cardKey === 'sha' 等自行判断
    }

    async handleTimingAfterTrickUsed(context) {
        const { player, card, cardKey } = context;
        if (!player || player.isDead) return;
    }

    async handleTimingOnUseTrick(context) {
        const { player, card, cardKey } = context;
        if (!player || player.isDead) return;

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   原实现：dispatchTiming('onUseTrick', context, player) 仅派发给使用锦囊者
        //   修复：阶段2 自动按座次逆时针遍历所有玩家（含 player 自己）
        //   技能类自行判断触发条件：
        //     - JizhiSkill.onOnUseTrick: self === player + 锦囊牌使用时摸牌
        //   注：AOETrickSystem 中 onUseTrick 的补触发由各 TrickSystem 自行调用 triggerTiming('onUseTrick')
        //       走阶段1 handleTimingOnUseTrick + 阶段2 自动派发，无需在此重复调用
    }

    handleTimingModifyDistance(context) {
        const { from, to } = context;
        if (!from || from.isDead) return;

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 2026-07-16 双暗将模式修复：移除硬编码 hasPlayerSkill(from, 'mashu') 守卫
        //   - 聚合查询接口 SkillRegistry.getDistanceModifier 已包含 isHidden 守卫
        //   - 亮将逻辑由 askRevealHiddenSkillsForCardUse 在用牌前询问统一处理
        //   - 任意距离修正技能（含马术）通过聚合接口统一生效
        const modifier = this.skillRegistry?.getDistanceModifier(from, to, context) || 0;
        if (modifier !== 0) {
            context.distance += modifier;
        }
    }

    async handleTimingModifyAttackRange(context) {
        const { player } = context;
        if (!player || player.isDead) return;
    }

    handleTimingModifyCardRange(context) {
        // 架构统一（2026-07-25）：移除 dispatchTiming 调用，由 triggerTimingSync 阶段2 统一派发
        //   原实现：dispatchTiming('modifyCardRange', context, player) 仅派发给当前玩家
        //   修复：阶段2 自动按座次逆时针遍历所有玩家
        //   技能类自行判断触发条件：
        //     - QicaiSkill.onModifyCardRange: 锦囊牌设置 noDistanceLimit（内部判断 cardKey）
    }

    /**
     * 修改回复血量时点（modifyHealAmount）
     * 第 21 批（2026-06-12）：补全项目级 bug（原函数未定义）
     *
     * 架构统一（2026-07-25）：移除硬编码 jiuyuan 守卫 + 移除 dispatchTiming 调用
     *   原实现：hasPlayerSkill(target || player, 'jiuyuan') + dispatchTiming(..., target || player)
     *   问题：硬编码技能名 + 仅派发给特定玩家，未来新技能监听同时点无法触达
     *   修复：triggerTimingSync 阶段2 自动按座次逆时针遍历所有玩家
     *   技能类自行判断触发条件：
     *     - JiuyuanSkill.onModifyHealAmount: 仅孙权主公 + 吴势力其他角色用桃 + 濒死状态
     */
    handleTimingModifyHealAmount(context) {
        // 阶段2 自动 dispatchTimingSync('modifyHealAmount', context, p) 遍历所有玩家
        // JiuyuanSkill 内部通过 _canTrigger 自行判断 player.role/source.faction/hp 等条件
    }

    async handleTimingModifyShaLimit(context) {
        const { player } = context;
        if (!player || player.isDead) return;

        // 咆哮通过统一查询接口 getShaUsageLimit 生效（P5 锁定技接口替换）
        // 2026-07-16 双暗将模式修复：移除硬编码 hasPlayerSkill(player, 'paoxiao') + revealHiddenSkillIfNeeded
        //   - 聚合查询接口 SkillRegistry.getShaUsageLimit 已包含 isHidden 守卫
        //   - 亮将逻辑由 askRevealHiddenSkillsForCardUse 在用牌前询问统一处理
        const skillLimit = this.skillRegistry?.getShaUsageLimit(player, context);
        if (skillLimit > 1) {
            // P1-4 修复（2026-07-22）：咆哮返回 Infinity 表示无限制，直接透传而非降级为 999
            //   原实现 Number.isFinite(skillLimit) ? skillLimit : 999 将 Infinity 降级为 999，
            //   导致日志显示"第X/999次"。现保留 Infinity，由显示层判断 Number.isFinite 输出"无限"。
            context.shaLimit = skillLimit;
        }

        // 架构统一（2026-07-25）：移除 dispatchTiming 调用，由 triggerTimingSync 阶段2 统一派发
        //   原实现：await dispatchTiming('modifyShaLimit', context, player) 仅派发给当前玩家
        //   修复：阶段2 自动按座次逆时针遍历所有玩家
        //   技能类自行判断触发条件：
        //     - ZhugeSkill.onModifyShaLimit: 装备诸葛连弩时设置 shaLimit = Infinity
        //       (isEquipped 守卫由 _collectTimingCandidates 内部处理)
    }

    // 第 24 批（2026-06-12）：2 个空 stub 函数，消除 registerTimingHandler 引用未定义函数崩溃
    // modifyHandLimit / modifyDamageAmount 都是实代码调用点
    // （TurnManager/GameEngine/DamageSystem 真实触发）
    handleTimingModifyHandLimit(context) {
        // 占位：当前无技能修改手牌上限
    }

    /**
     * modifyDamageAmount 时点处理：聚合所有技能的伤害加成/减伤
     * 由 DamageSystem.dealDamageAsync 在伤害结算前 triggerTimingSync 触发
     * context 字段：{ source, target, amount, type, card, fromChain }
     *
     * 修复（2026-06-28）：原为空 stub，导致 LuoyiSkill.getDamageBonus 永远不被读取
     * 现在调用 SkillRegistry.modifyDamage 统一聚合攻击方加成（裸衣）和防御方减伤
     *
     * 修复（2026-06-29）：传导伤害时（fromChain=true）跳过攻击方加成
     * 官方规则：铁索连环传导"同样的伤害"（已被加成过的最终值），
     * 攻击方加成（裸衣/古锭刀等）不应重复生效，但防御方减伤（白银狮子）应独立结算
     */
    handleTimingModifyDamageAmount(context) {
        const { source, target, amount, type, card, fromChain } = context;
        if (this.skillRegistry && source) {
            // 传导伤害时跳过攻击方加成（避免裸衣/酒等重复生效）
            const skipSourceBonus = fromChain === true;
            const result = this.skillRegistry.modifyDamage(source, target, amount, type, card, skipSourceBonus);
            if (result && typeof result.damage === 'number') {
                context.amount = result.damage;
            }
        }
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

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   原实现：dispatchTiming('playPhaseBegin', context, player) 仅派发给当前回合玩家
        //   修复：阶段2 自动按座次逆时针遍历所有玩家（含 player 自己）
        //   当前无技能挂 playPhaseBegin 时点（主动发动型已改挂 onActivateSkill）
        //   保留作为扩展点
    }

    /**
     * 玩家主动发动技能时点（onActivateSkill，2026-06-10 新增）
     *
     * P50 修复（2026-07-08）：改为只调用 skillId 对应的技能实例。
     * 之前用 dispatchTiming 遍历所有订阅 onActivateSkill 的技能实例，
     * 导致未检查 ctx.skillId 守卫的技能类（如 JieyinSkill）在其他技能的
     * activateSkill 中被错误执行，设置 ctx.cancelled=true，
     * 产生"取消发动【丈八蛇矛】(原因: player_declined)"等跨技能干扰日志。
     *
     * 设计原则：
     * - onActivateSkill 是"玩家主动发动特定技能"事件，不是"广播给所有技能"事件
     * - 只调用 skillId 对应的技能实例的 onActivateSkill 方法
     * - 技能类不再需要在 onActivateSkill 开头检查 ctx.skillId（但保留守卫作为防御性编程）
     */
    async handleTimingOnActivateSkill(context) {
        const { player, skillId } = context;
        if (!player || player.isDead) return;
        if (!skillId) return;

        const skill = this.skillRegistry?.getPlayerSkill(player, skillId);
        if (!skill || typeof skill.onActivateSkill !== 'function') return;
        await skill.onActivateSkill(context, player);
    }

    async handleTimingPlayAfter(context) {
        const { player } = context;
        if (!player || player.isDead) return;
        // 架构统一（2026-07-25）：移除硬编码 jingce 守卫
        //   triggerTiming 阶段2 已按座次逆时针遍历所有玩家，对每个玩家调
        //   dispatchTiming('playAfter', context, p)
        //   精策(JingceSkill.onPlayAfter) 内部通过 cardsUsedThisTurn >= player.hp 自行判断
    }

    async handleTimingTurnEndBefore(context) {
        const { player } = context;
        if (!player || player.isDead) return;

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   原实现：dispatchTiming('turnEndBefore', context, player) 仅派发给当前回合玩家
        //   修复：阶段2 自动按座次逆时针遍历所有玩家（含 player 自己）
        //   技能类自行判断触发条件：
        //     - BiyueSkill.onTurnEndBefore: self === player（仅回合玩家自己）
        //     - JueceSkill.onTurnEndBefore: self !== currentPlayer（其他玩家）
    }

    async handleTimingTurnEndOn(context) {
        const { player } = context;
        if (!player || player.isDead) return;
        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   阶段2 自动按座次逆时针遍历所有玩家，触发 onTurnEndOn 钩子
    }

    async handleTimingTurnEndAfter(context) {
        const { player } = context;
        if (!player || player.isDead) return;
        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   阶段2 自动按座次逆时针遍历所有玩家
        //   受影响技能：咆哮/完杀/黄天/灭计 等依赖 onTurnEndAfter 清除状态的技能
    }

    // 第 23 批（2026-06-12）：观星守卫 + 旧实现已完全迁移到 GuanxingSkill
    async handleTimingTurnStartOn(context) {
        const { player } = context;
        if (!player || player.isDead) return;
        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   阶段2 自动按座次逆时针遍历所有玩家
        //   技能类自行判断触发条件：
        //     - GuanxingSkill.onTurnStartOn: self === player（仅回合玩家自己）
        //     - LuoshenSkill.onTurnStartOn: self === player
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
        // 2026-07-20 修复：QianxiSkill 已迁移到 beforeShaHit 时点（与寒冰剑对齐），
        //   不再监听 beforeDamage（避免被万箭齐发/南蛮入侵/火攻/决斗等非杀伤害误触发）。
        //   beforeDamage 时点当前无任何技能订阅，保留空实现作为扩展点。
    }

    async handleTimingOnDamage(context) {
        const { target, source, amount, type } = context;
        if (!target || target.isDead) return;
    }

    async handleTimingAfterDamage(context) {
        const { target } = context;
        if (!target || target.isDead) return;
        // 架构统一（2026-07-25）：移除显式 dispatch + 多玩家遍历 + 硬编码 beige 守卫
        //   triggerTiming 阶段2 已按座次逆时针遍历所有玩家（含 target 自己），对每个玩家调
        //   dispatchTiming('afterDamage', context, p)
        //   悲歌(BeigeSkill.onAfterDamage) 内部自行判断：
        //     - ctx.target.lastDamageCard.key 是否为 sha/huosha/leisha
        //     - self.id !== ctx.target.id（蔡文姬 != 受伤者时才作为"响应者"发动）
        //     - self 有可弃的牌
        //   target 自己有悲歌时也会被分发到（self === target），技能类内部守卫处理
        //   第 36 批"跳过 target 自身避免重复触发"的问题已由技能类内部守卫解决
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
        const { player } = context;
        if (!player) return;
        // 架构统一（2026-07-25）：移除多玩家遍历
        //   triggerTiming 阶段2 已按座次逆时针遍历所有存活玩家，对每个玩家调
        //   dispatchTiming('onDying', context, p)
        //   完杀(WanshaSkill.onDying) 内部通过 this._owner + 回合判断自行过滤
        //   完杀拥有者可能是任意玩家（不一定是濒死角色），阶段2 自动覆盖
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
    async dispatchOnDyingAskCard(context) {
        // 第 35 批 P34+P35 合并 + P35b 命名一致性（2026-06-15）：薄委托到 DeathSystem.dispatchOnDyingAskCard
        return this.deathSystem.dispatchOnDyingAskCard(context);
    }

    async dispatchOnDyingAskSpecialty(context) {
        // 第 35 批 P34+P35 合并 + P35b 命名一致性（2026-06-15）：薄委托到 DeathSystem.dispatchOnDyingAskSpecialty
        return this.deathSystem.dispatchOnDyingAskSpecialty(context);
    }

    // 注：原 dispatchOnDeath 薄委托已删除（2026-07-25 死代码清理）
    //   原因：DeathSystem.dispatchOnDeath 已删除，onDeath 时点改由 processPlayerDeath 步骤 6
    //         直接调用 e.triggerTiming('onDeath', ...) 统一入口处理。
    //   registerTimingHandler('onDeath', ...) 也已移除，避免引用不存在的方法。

    // ==================== 卡牌和装备相关时点处理函数 ====================
    
    async handleTimingBeforeUseCard(context) {
        const { player, card, targets, useAs, cardKey } = context;
        if (!player || player.isDead) return;

        // 2026-07-16 双暗将模式修复：清理完杀硬编码 + revealHiddenSkillIfNeeded
        //   - 完杀亮将逻辑由 onDying 时点触发（WanshaSkill.onOnDying）
        //   - 完杀效果通过 canRescueWithTao 聚合查询接口生效（isHidden 守卫统一处理）
        //   - 以下保留桃救援拦截逻辑，但移除硬编码 wanshaOwner 查询和 revealHiddenSkillIfNeeded
        if ((cardKey === 'tao' || useAs === 'tao') && this.skillRegistry) {
            const dyingPlayer = this.players.find(p => p.id === this._dyingPlayerId);
            if (dyingPlayer && !this.skillRegistry.canRescueWithTao(player, dyingPlayer, context)) {
                context.cancelled = true;
                context.cancelReason = '完杀生效，只有濒死角色才能使用桃';
            }
        }

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   原实现：dispatchTiming('beforeUseCard', context, player) 仅派发给用牌玩家
        //   修复：阶段2 自动按座次逆时针遍历所有玩家（含 player 自己）
        //   技能类自行判断触发条件：
        //     - WushuangSkill.onBeforeUseCard: self === player + 卡牌为杀/决斗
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
        const { player } = context;
        if (!player || player.isDead) return;
        // 架构统一（2026-07-25）：移除硬编码 leiji 守卫
        //   triggerTiming 阶段2 已按座次逆时针遍历所有玩家，对每个玩家调
        //   dispatchTiming('afterShanPlayed', context, p)
        //   雷击(LeijiSkill.onAfterShanPlayed) 内部通过 self === ctx.player 自行判断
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
        const { sourcePlayer } = context;
        if (!sourcePlayer || sourcePlayer.isDead) return;
        if (context.responded === false) return; // 已被前面的监听器拒绝

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   原实现：dispatchTiming('canRespondShan', context, sourcePlayer) 仅派发给出杀者
        //   修复：阶段2 自动按座次逆时针遍历所有玩家（含 sourcePlayer 自己）
        //   技能类自行判断触发条件：
        //     - TiejiSkill.onCanRespondShan: self === sourcePlayer + 装备铁骑 + 判定红色
        //   注：铁骑拥有者是 sourcePlayer（出杀者），技能效果作用于目标能否响应闪
        //       TiejiSkill.onCanRespondShan 通过 context.player 获取目标
    }

    /**
     * 闪响应时点：求闪（步 2）
     * 当前唯一监听器：主公技【护驾】
     * - 仅当 player 是魏势力主公时触发
     * - 依次询问其他魏势力角色是否帮忙出闪
     * - 第一个响应的角色出的闪 → 视为 player 出的虚拟闪
     */
    async handleTimingAskingForShan(context) {
        const { player } = context;
        if (context.responded) return; // 已有帮助者
        if (!player || player.isDead) return;
        // 架构统一（2026-07-25）：移除硬编码 hujia 守卫
        //   triggerTiming 阶段2 已按座次逆时针遍历所有玩家，对每个玩家调
        //   dispatchTiming('askingForShan', context, p)
        //   护驾(HujiaSkill.onAskingForShan) 内部通过 _isValidLord 自行判断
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

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   原实现：dispatchTiming('producingShan', context, player) 仅派发给求闪者
        //   修复：阶段2 自动按座次逆时针遍历所有玩家（含 player 自己）
        //   技能类自行判断触发条件：
        //     - BaguaSkill.onProducingShan: self === player + 装备八卦阵 + 判定红色视为出闪
        //   八卦阵技能实例仅在装备时挂载（isEquipped 守卫由 _collectTimingCandidates 处理）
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

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   原实现：dispatchTiming('askingForSha', context, player) 仅派发给求杀者
        //   修复：阶段2 自动按座次逆时针遍历所有玩家（含 player 自己）
        //   技能类自行判断触发条件：
        //     - JijiangSkill.onAskingForSha: self === player + 蜀势力主公 + 询问其他蜀势力角色出杀
    }

    /**
     * ⭐ producingSha 时点处理器（P32a 批次 2026-06-15 加强注释）
     *
     * 【时点语义】
     * - 时点名：producingSha
     * - 触发场景：玩家需要出杀响应南蛮/决斗时，步 3 — 检查"出虚拟杀"（不消耗手牌）
     * - 与"手牌出杀"的区别：
     *   步 3（这里）：出虚拟杀 → 不消耗手牌 → 给"装备/技能提供杀"用（当前无实例）
     *   步 4（_askHandSha）：消耗手牌出杀 → 武圣"红牌当杀"/龙胆"闪当杀"走这里
     *     + convertedBy='wusheng'/'longdan'
     *
     * 【当前状态 — 暂无监听器是正确的】
     * - P32a 批次（2026-06-15）确认：当前没有"出虚拟杀不消耗手牌"的技能/装备
     * - 武圣/龙胆的"响应时打出" **不**挂这里（它们消耗手牌走步 4）
     * - 未来若有"装备/技能提供虚拟杀"再挂这里
     *
     * 【容易混淆点 — 请勿挂这里】
     * - 武圣（红牌当杀）/龙胆（闪当杀）等"消耗手牌"的转换 **不要**挂这里
     * - 这是反模式：把"消耗手牌的转换"误挂 producingSha 会导致手牌不消耗
     *
     * 此方法保留为扩展点
     */
    async handleTimingProducingSha(context) {
        // 当前无监听器实现（P32a 确认是正确状态，不是遗漏）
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
        // 架构修复（M5，2026-07-27）：afterEquipLost 时点必须在卸载技能之前触发
        //   根因：_detachEquipmentSkill 先于 triggerTiming 执行，
        //         导致白银狮子等"失去装备时触发"的装备技能已被卸载，无法响应时点。
        //   修复：先触发 afterEquipLost 时点，再卸载技能实例，
        //         与 executeEquip 替换装备路径的顺序保持一致。
        await this.triggerTiming('afterEquipLost', { playerId: player.id, slot, lostCard: card });
        this._detachEquipmentSkill(player, card);
        return true;
    }

    async recastCardAsync(player, card) {
        const playerId = player.id;
        const cardId = card.id;

        // 委托给 CardFlowSystem.recastCard 统一入口（弃牌+摸牌+重铸时点）
        // CardFlowSystem 内部复用 executeDiscard + executeDraw，确保走完整时点流程
        const recastResult = await this.cardFlowSystem.recastCard(player, card);

        if (!recastResult.success) {
            return { success: false, error: recastResult.reason };
        }

        const drawnCard = recastResult.drawnCard;

        this.log(`${this.getPlayerLogName(player)} 重铸了${Utils.formatCard(card)}，摸了一张牌`, 'card', {
            playerId,
            cardKey: card.key,
            cardName: card.name,
            cardId: card.id,
            recast: true
        });

        // emit 事件供客户端同步（actionType: 'recast' 标记重铸，客户端据此跳过原卡牌语音）
        this.emit('card_played', {
            playerId,
            cardId,
            card: card.toJSON ? card.toJSON() : card,
            targets: [],
            actionType: 'recast',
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
        const { reason = 'discard', from = 'auto', silentLog } = options;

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

        // 第 28 批修复（2026-07-09）：透传 silentLog 给 discardCardFromHand
        // 修复架构根因：此前只透传 reason，导致调用方传入的 silentLog 被丢弃
        // 影响：MengjinSkill/BeigeSkill 梅花分支的 silentLog: false 完全无效，弃牌日志缺失
        if (zone === 'hand') {
            await this.discardCardFromHand(player, card, { reason, silentLog });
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
        // 第 28 批修复（2026-07-09）：透传 silentLog 给 loseCardsFromHandAsync
        //   修复架构根因：此前只透传 reason，silentLog 被丢弃
        const { reason = 'discard', silentLog } = options;

        if (!Array.isArray(cards)) cards = [cards];

        return await this.loseCardsFromHandAsync(player, cards, {
            reason,
            destination: 'discard',
            silentLog
        });
    }

    async useCardFromHand(player, card, options = {}) {
        const { reason = 'use', toDiscardPile = true } = options;

        const previousCount = player.handCards.length;

        // 第 5 批 Step 3（2026-06-10）卡牌转移系统：走 loseCardsFromHandAsync 统一入口
        // 使用中的牌由 card_played/card_used 事件负责播放"使用"动画；
        // 此处静默 cards_discarded，避免客户端同时播放"弃置"动画（看起来像打出两次）
        const lost = await this.loseCardsFromHandAsync(player, [card], {
            reason,
            destination: toDiscardPile ? 'discard' : null,
            silent: true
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
        // 响应打出的牌由 card_played/player_response 事件负责播放"打出"动画；
        // 此处静默 cards_discarded，避免客户端再播放一次"弃置"动画
        const lost = await this.loseCardsFromHandAsync(player, [card], {
            reason,
            destination: toDiscardPile ? 'discard' : null,
            silent: true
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
     *   - silentLog: bool（默认 = reason 不在弃牌类中）=true 时不输出人类可读日志
     *     * 只有 reason 为 'discard'/'phase'/'phase_timeout'（真正"弃牌"）时默认输出"[Game card] xxx 弃置了N张牌"
     *     * 使用/打出/给牌/夺牌（reason='use'/'play'/'give'/'take'）默认不输出
     *     * 调用方可用 silentLog: true/false 显式覆盖（技能已有自己的日志时传 true 避免重复）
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
            silent = (destination !== 'discard'),
            // silentLog：控制人类可读日志（this.log）
            //   默认基于 reason 判断：只有 'discard'/'phase'/'phase_timeout'（真正"弃牌"）时输出
            //   使用/打出/给牌/夺牌（reason='use'/'play'/'give'/'take'/'lose' 等）默认不输出
            //   调用方可用 silentLog: true/false 显式覆盖
            silentLog = !['discard', 'phase', 'phase_timeout'].includes(reason)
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

            // 6.5 人类可读日志 — 除非显式静默
            //    默认只有 destination='discard'（真正"弃牌"）时输出
            //    技能调用方若已有自己的"发动【xx】..."日志，传 silentLog: true 避免重复
            if (!silentLog) {
                this.log(`${this.getPlayerLogName(player)} 弃置了${lost.length}张牌：${lost.map(c => Utils.formatCard(c)).join('、')}`, 'card', {
                    playerId: player.id,
                    cardCount: lost.length,
                    cardIds: lost.map(c => c.id),
                    cardNames: lost.map(c => c.name),
                    reason,
                    destination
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

        // 架构修复（M5，2026-07-27）：afterEquipLost 时点必须在卸载技能之前触发
        //   根因：_detachEquipmentSkill 先于 triggerTiming 执行，
        //         导致白银狮子等"失去装备时触发"的装备技能已被卸载，无法响应时点。
        //   修复：先触发 afterEquipLost 时点，再卸载技能实例，
        //         与 executeEquip 替换装备路径的顺序保持一致。
        await this.triggerTiming('afterEquipLost', { playerId: target.id, slot, lostCard: equip });
        this._detachEquipmentSkill(target, equip);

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

        // 修复（2026-07-29，转化牌离开判定区未恢复原属性 bug）：
        //   官方规则：转化技（国色/奇袭）把源牌当延时锦囊使用，离开判定区时应恢复为原牌属性。
        //   场景：对方判定区贴着国色转化的乐不思蜀（原方块杀），被【顺手牵羊】拿走时应变回【杀】。
        //   根因：takeCardFromJudge 直接转移 card 对象，未调用 restoreCardAttributes。
        //   修复：转移前复用 Utils.restoreCardAttributes 公共辅助函数还原原属性，与 JudgeSystem 判定后弃置对齐。
        Utils.restoreCardAttributes(card);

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

        // 等待客户端拼点开场横幅动画完成（与客户端 ANIMATION_CONFIG.PINDIAN_START_DURATION 1500ms 对齐）
        // 确保动画完成后才 emit response_required（选牌弹窗）+ 启动超时计时器，
        // 这样客户端弹窗出现时与服务端超时计时器同步启动，玩家拥有完整的超时时间操作。
        const PINDIAN_START_ANIMATION_DELAY = 1500;
        await this.sleep(PINDIAN_START_ANIMATION_DELAY);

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

        // 先输出拼点牌日志，再弃置 — 保证 afterCardDiscarded 时点触发的日志在弃牌日志之后
        // 第 35 批修复（2026-07-10）：日志移到 discardCard 之前
        this.log(`${this.getPlayerLogName(initiator)} 拼点牌：${SUIT_NAMES[initiatorCard.suit] || initiatorCard.suit}${initiatorCard.rank}（点数${initiatorRank}）`, 'battle');
        this.log(`${this.getPlayerLogName(target)} 拼点牌：${SUIT_NAMES[targetCard.suit] || targetCard.suit}${targetCard.rank}（点数${targetRank}）`, 'battle');

        await this.discardCard(initiator, initiatorCard, { reason: 'pindian', silentLog: true });
        await this.discardCard(target, targetCard, { reason: 'pindian', silentLog: true });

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

    /**
     * P47 修复：调试模式切换武将后重新挂载技能实例
     * detachFromPlayer 清理旧武将的技能实例（含 onDetach 钩子），
     * attachToPlayer 用新 player.skills 重新创建实例（含 onAttach 钩子）。
     * 避免旧武将的技能实例残留在 _playerSkills 中，导致新武将主动技不执行。
     */
    _reattachSkillInstances(player) {
        if (!this.skillRegistry || !player) return;
        this.skillRegistry.detachFromPlayer(player);
        const skillIds = (player.skills || [])
            .map(s => (typeof s === 'string' ? s : s.id || s.skillId || null))
            .filter(Boolean);
        if (skillIds.length > 0) {
            this.skillRegistry.attachToPlayer(player, skillIds);
        }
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

        // P47 修复：调试模式切换武将后，必须重新挂载技能实例到 SkillRegistry
        // 否则 hasPlayerSkill 仍返回旧武将的技能实例，导致新武将的主动技不执行
        this._reattachSkillInstances(player);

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
        // 调试整体换将：重置为初始状态（不保留亮将状态）
        // setDualHeroes 内部已处理暗双将模式下的 lord +1，外层仅在非暗双将模式补 +1
        player.setDualHeroes(primaryHero, secondaryHero, dualHeroSubMode);
        if (wasLord && dualHeroSubMode !== 'an') {
            player.maxHp += 1;
            player.hp = player.maxHp;
        }

        // P47 修复：调试模式切换武将后，必须重新挂载技能实例到 SkillRegistry
        this._reattachSkillInstances(player);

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
        // 调试换将：调进来的武将状态跟随原武将状态（用户硬约束）
        // preserveRevealStatus=true 让 setDualHeroes 按原 heroes 的 status 恢复
        player.setDualHeroes(heroData, secondaryHero, subMode, { preserveRevealStatus: true });
        if (wasLord && subMode !== 'an') {
            player.maxHp += 1;
            player.hp = player.maxHp;
        }

        // P47 修复：调试模式切换武将后，必须重新挂载技能实例到 SkillRegistry
        this._reattachSkillInstances(player);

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
        // 调试换将：调进来的武将状态跟随原武将状态（用户硬约束）
        player.setDualHeroes(primaryHero, heroData, subMode, { preserveRevealStatus: true });
        if (wasLord && subMode !== 'an') {
            player.maxHp += 1;
            player.hp = player.maxHp;
        }

        // P47 修复：调试模式切换武将后，必须重新挂载技能实例到 SkillRegistry
        this._reattachSkillInstances(player);

        this.log(`[调试] ${this.getPlayerLogName(player)} 副将变更为 ${heroData.name}`, 'system');
        return { success: true };
    }

}

