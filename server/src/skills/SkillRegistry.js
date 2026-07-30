/**
 * SkillRegistry - 技能注册表（方案 E：技能类化）
 *
 * 职责：
 * 1. 注册技能类（registerSkillClass）
 * 2. 创建技能实例（绑定到玩家）
 * 3. 时点订阅路由（getActiveSkills / getAllHandlersForTiming）
 * 4. 统一查询接口（getDamageBonuses / getDamageReductions / canUseSha / canRespondShan / getDistanceModifier）
 * 5. AI 协调入口（aiShouldActivate / aiSelectTarget / aiSelectCard）
 * 6. 回合重置路由（resetTurnState / resetPhaseState）
 *
 * 调用入口（GameEngine 流程）：
 * - 启动时：registry.bootstrap(engine)  注册所有技能类
 * - 注册新玩家：registry.attachToPlayer(player)  为该玩家创建所有相关技能实例
 * - 时点触发：GameEngine.triggerTiming(timing, ctx) → registry.dispatchTiming(timing, ctx, player)
 *   取出该玩家所有注册到该时点的技能实例，依次调用
 *
 * 关键约定：
 * - 技能实例与 player 绑定（player.skillInstances: Map<skillId, BaseSkill>）
 * - 玩家身上的技能 ID 来自 heroData.skillIds
 * - 装备技能 ID 来自 CardTemplate.skillId
 * - 主公技挂载时通过 _canPlayerOwnLordSkill 过滤（身份场仅主公，2v2场所有人）
 * - 觉醒技觉醒前/后是两个不同方法（按 isAwakened 路由）
 * - 限定技受 canUse 检查
 */

import {
    BaseSkill,
    SKILL_SOURCES,
    SKILL_TYPES,
    SKILL_BEHAVIORS,
    createSkillByType,
    CLAMP_PRESETS,
    SHA_KEYS
} from './BaseSkill.js';

// ===== v4: 加载 shared 元数据用于自动合并 AI 权重字段 =====
// shared 文件是 IIFE 格式（window/module.exports），需用 vm 隔离加载
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import vm from 'vm';

const __skillRegFilename = fileURLToPath(import.meta.url);
const __skillRegDirname = dirname(__skillRegFilename);

function __loadSharedData(relativePath, preInject = null) {
    const filePath = join(__skillRegDirname, relativePath);
    const content = readFileSync(filePath, 'utf-8');
    const sandbox = Object.create(null);
    // shared 文件是 IIFE 格式，导出走 `window.xxx = xxx` 或 `module.exports` 分支
    // 在 sandbox 中预设 window = sandbox，让 window.xxx 赋值生效到 sandbox
    // （Node.js 环境无 window 全局，不预设会抛 ReferenceError）
    sandbox.window = sandbox;
    // 预注入数据（如 CARD_TABLE 供 target_rules.js 复用 isDelayTrick 标记，避免硬编码）
    if (preInject) {
        for (const [key, value] of Object.entries(preInject)) {
            sandbox[key] = value;
        }
    }
    const context = vm.createContext(sandbox);
    vm.runInContext(content, context, {
        filename: filePath,
        timeout: 1000,
        displayErrors: true
    });
    return sandbox;
}

const __sharedSkillsData = __loadSharedData('../../../shared/skills.js');
const __sharedActionWeights = __loadSharedData('../../../shared/action_weights.js');
// card_values.js 必须先加载，再把 CARD_TABLE 预注入到 context_rules.js / target_rules.js 的 sandbox
// 修复（2026-07-29）：原加载顺序 context_rules.js 在 card_values.js 之前，
//   导致 context_rules.js 中 __CARD_TABLE 为空对象，装备替换惩罚 newEffectValue 总是 fallback=1.5
const __sharedCardValues = __loadSharedData('../../../shared/card_values.js');
const __sharedContextRules = __loadSharedData('../../../shared/context_rules.js', {
    CARD_TABLE: __sharedCardValues.CARD_TABLE
});
const __sharedCardSynergy = __loadSharedData('../../../shared/card_synergy.js');
const __sharedTargetRules = __loadSharedData('../../../shared/target_rules.js', {
    CARD_TABLE: __sharedCardValues.CARD_TABLE
});
// 属性伤害铁索连环传导评估器（公共基础设施，供焚城等属性伤害技能的 customEvaluate 调用）
const __sharedChainEvaluator = __loadSharedData('../../../shared/chain_damage_evaluator.js');
const CHAIN_DAMAGE_EVALUATOR = __sharedChainEvaluator.CHAIN_DAMAGE_EVALUATOR || {};
// 递减机制排序配置（全局默认，可通过 _getCardOrderInHand 的 sortOrder 参数覆盖）
const KEEP_DIMINISHING_SORT = __sharedCardValues.KEEP_DIMINISHING_SORT || { order: 'none' };
// shared/skills.js 在 window 分支下把数据挂到 window.SharedSkills（嵌套对象），
// shared/action_weights.js 在 window 分支下把各常量直接挂到 window.xxx，
// 因此需兼容两种结构：优先取顶层，否则从 SharedSkills 嵌套对象取
const SHARED_SKILL_DATABASE = __sharedSkillsData.SKILL_DATABASE
    || __sharedSkillsData.SharedSkills?.SKILL_DATABASE
    || {};
const SHARED_SKILL_BASE_VALUES = __sharedActionWeights.SKILL_BASE_VALUES
    || __sharedActionWeights.ACTION_WEIGHT_CONFIG?.SKILL_BASE_VALUES
    || {};
// 阶段 2：加载 3 个 shared 配置表
const CONTEXT_RULES = __sharedContextRules.CONTEXT_RULES || [];
const CARD_SYNERGY_TABLE = __sharedCardSynergy.CARD_SYNERGY_TABLE || [];
const TARGET_RULES = __sharedTargetRules.TARGET_RULES || [];

// 按 cardKey 建索引（通配 '*' 规则单独存放，每次查询都需检查）
const CONTEXT_RULES_INDEX = (() => {
    const index = new Map();  // cardKey → rule[]
    const wildcard = [];       // cardKey === '*' 的规则
    for (const rule of CONTEXT_RULES) {
        if (rule.cardKey === '*') wildcard.push(rule);
        else {
            if (!index.has(rule.cardKey)) index.set(rule.cardKey, []);
            index.get(rule.cardKey).push(rule);
        }
    }
    return { index, wildcard };
})();

const CARD_SYNERGY_INDEX = (() => {
    const index = new Map();     // cardKey → rule[]
    const wildcard = [];          // cardKey === '*' 的规则
    for (const rule of CARD_SYNERGY_TABLE) {
        if (rule.cardKey === '*') wildcard.push(rule);
        else {
            if (!index.has(rule.cardKey)) index.set(rule.cardKey, []);
            index.get(rule.cardKey).push(rule);
        }
    }
    return { index, wildcard };
})();

const TARGET_RULES_INDEX = (() => {
    const index = new Map();     // cardKey → rule[]
    const wildcard = [];          // cardKey === '*' 的规则
    for (const rule of TARGET_RULES) {
        if (rule.cardKey === '*') wildcard.push(rule);
        else {
            if (!index.has(rule.cardKey)) index.set(rule.cardKey, []);
            index.get(rule.cardKey).push(rule);
        }
    }
    return { index, wildcard };
})();

/**
 * 合并 AI 权重字段：从 shared/skills.js 补充 effectCategory/riskLevel/priority/identityMultipliers，
 * 从 shared/action_weights.js 取 baseValue（新尺度 0~10 EVU）。
 * 技能类自带 META 的字段优先级更高（可覆盖）。
 *
 * targetType 归一化：技能类 META 使用大写常量（如 'SELF'），shared/skills.js 使用小写常量（如 'self'）。
 * 此处统一转为小写，避免 ActionDecisionEngine._skillNeedsTarget 等比较逻辑因大小写不匹配而误判
 * SELF 类技能为"需要目标"（导致苦肉等自身技能被错误地选中目标）。
 */
function mergeAiWeightFields(meta) {
    const sharedMeta = SHARED_SKILL_DATABASE[meta.id] || {};
    const baseValueFromTable = SHARED_SKILL_BASE_VALUES[meta.id];

    return {
        ...meta,
        // targetType 归一化为小写（与 shared/skills.js 的 SKILL_TARGET_TYPES 常量对齐）
        targetType: meta.targetType ? meta.targetType.toLowerCase() : null,
        // AI 权重字段：shared 元数据优先，技能类 META 可覆盖
        effectCategory: meta.effectCategory || sharedMeta.effectCategory || null,
        baseValue: baseValueFromTable ?? meta.baseValue ?? sharedMeta.baseValue ?? 0,
        riskLevel: meta.riskLevel ?? sharedMeta.riskLevel ?? 1,
        priority: meta.priority ?? sharedMeta.priority ?? 3,
        identityMultipliers: meta.identityMultipliers || sharedMeta.identityMultipliers || {
            lord: 1.0, loyalist: 1.0, rebel: 1.0, traitor: 1.0
        }
    };
}

export class SkillRegistry {
    /**
     * @param {object} engine - GameEngine 引用
     */
    constructor(engine) {
        this.engine = engine;
        // 技能类注册表: skillId → Class<BaseSkill>
        this._classRegistry = new Map();
        // 技能类元数据缓存: skillId → meta
        this._metaCache = new Map();
        // 技能实例与 player 绑定: playerId → Map<skillId, BaseSkill>
        this._playerSkills = new Map();
        // 时点索引: timing → Set<skillId>（该时点订阅的技能 ID）
        this._timingIndex = new Map();
        // 默认卡牌价值评估器（玩家无技能实例时兜底，无修饰器）
        this._defaultCardEvaluator = new BaseSkill({ id: '__default_card_evaluator__' }, engine);
    }

    // ==================== 注册技能类 ====================

    /**
     * 注册技能类（启动时调用一次）
     * @param {object} meta - 技能元数据
     * @param {Class<BaseSkill>} [skillClass] - 自定义技能类（默认用 createSkillByType 创建）
     */
    registerSkillClass(meta, skillClass = null) {
        if (!meta || !meta.id) {
            throw new Error('registerSkillClass requires meta.id');
        }
        // v4: 自动合并 shared 元数据中的 AI 权重字段
        const mergedMeta = mergeAiWeightFields(meta);
        this._metaCache.set(meta.id, mergedMeta);
        if (skillClass) {
            this._classRegistry.set(meta.id, skillClass);
        }
        // 更新时点索引
        if (Array.isArray(mergedMeta.triggers)) {
            for (const timing of mergedMeta.triggers) {
                if (!this._timingIndex.has(timing)) {
                    this._timingIndex.set(timing, new Set());
                }
                this._timingIndex.get(timing).add(meta.id);
            }
        }
    }

    /**
     * 批量注册（从 SKILL_DATABASE 一次性注册）
     */
    registerFromDatabase(skillDatabase) {
        for (const [id, meta] of Object.entries(skillDatabase || {})) {
            this.registerSkillClass({ id, ...meta });
        }
    }

    /**
     * 启动注册（bootstrap）
     * 接受一个函数或元数据数组，调用 registerSkillClass 批量注册
     * @param {Function|Array|object} arg
     *   - Function: 注册函数，接收 (registry) => { ... }
     *   - Array<{meta, class?}>: 元数据 + 自定义类列表
     *   - object: SKILL_DATABASE（key=skillId, value=meta）
     */
    bootstrap(arg) {
        if (typeof arg === 'function') {
            arg(this);
        } else if (Array.isArray(arg)) {
            for (const item of arg) {
                if (item && item.meta) {
                    this.registerSkillClass(item.meta, item.class || null);
                }
            }
        } else if (arg && typeof arg === 'object') {
            this.registerFromDatabase(arg);
        }
        return this;
    }

    // ==================== 玩家技能挂载 ====================

    /**
     * 为玩家创建所有相关技能实例
     * @param {Player} player
     * @param {string[]} skillIds - 该玩家应拥有的技能 ID 列表
     */
    attachToPlayer(player, skillIds) {
        if (!player.id) {
            throw new Error('attachToPlayer requires player.id');
        }
        if (!player.markers) {
            player.markers = {};
        }
        if (!player.skillInstances) {
            player.skillInstances = new Map();
        }
        const instanceMap = new Map();
        for (const skillId of skillIds) {
            const meta = this._metaCache.get(skillId);
            if (!meta) {
                continue;
            }
            // 架构修复（M1，2026-07-27）：主公技身份过滤（自己拥有的主公技）
            //   根因：武将自带的主公技（如曹操的护驾）在初始化时直接挂载，
            //         未检查玩家身份，导致非主公玩家也拥有主公技。
            //   规则：
            //     - 身份场：只有主公才能拥有主公技
            //     - 2v2场：所有人都可拥有主公技（2v2特殊规则）
            //   数据驱动：通过 meta.type === SKILL_TYPES.LORD 判断，不硬编码技能 ID
            if (meta.type === SKILL_TYPES.LORD && !this._canPlayerOwnLordSkill(player)) {
                continue;
            }
            const instance = this._createInstance(meta);
            if (instance) {
                instanceMap.set(skillId, instance);
                if (!player.skillInstances) {
                    player.skillInstances = new Map();
                }
                player.skillInstances.set(skillId, instance);
                try {
                    instance.onAttach(player);
                } catch (e) {
                    console.error(`[SkillRegistry] onAttach failed for ${skillId}:`, e);
                }
            }
        }
        this._playerSkills.set(player.id, instanceMap);
    }

    /**
     * 判断玩家是否可以拥有主公技（自己武将自带的主公技）
     *
     * 规则：
     * - 身份场：只有主公才能拥有主公技
     * - 2v2场：所有人都可拥有主公技（2v2特殊规则）
     * - 其他模式：默认所有人都可拥有
     *
     * @param {object} player - 玩家对象
     * @returns {boolean} 是否可以拥有主公技
     */
    _canPlayerOwnLordSkill(player) {
        const gameMode = this.engine?.gameMode;
        if (gameMode === 'identity') {
            return player.role === 'lord';
        }
        return true;
    }

    /**
     * 从玩家身上移除所有技能实例
     */
    detachFromPlayer(player) {
        const instances = this._playerSkills.get(player.id);
        if (instances) {
            for (const [skillId, instance] of instances.entries()) {
                try {
                    instance.onDetach(player);
                } catch (e) {
                    console.error(`[SkillRegistry] onDetach failed for ${skillId}:`, e);
                }
            }
        }
        this._playerSkills.delete(player.id);
        if (player.skillInstances) {
            player.skillInstances.clear();
        }
    }

    /**
     * 技能共享挂载（第 37 批新增）
     *
     * 通用机制：将声明了 shareScope 的技能挂载到符合条件的其他玩家
     * 在所有玩家武将选好、技能挂载完成后调用（completeHeroSelection 中）
     *
     * 设计原则（用户硬约束）：
     * - 不局限于主公技，任何技能都可以通过声明 shareScope 实现共享
     * - 保持统一的架构设计，技能加载时自动处理共享
     * - 复用 addSkillToPlayer 已有基础设施
     *
     * 典型场景：
     * - 黄天（张角主公技）：shareScope=SAME_FACTION，其他群势力角色可发动
     * - 未来扩展：普通技也可声明 shareScope 让其他玩家触发
     */
    shareSkillsToPlayers() {
        // 收集所有需要共享的技能
        const sharedSkills = [];
        for (const [ownerId, instanceMap] of this._playerSkills.entries()) {
            for (const [skillId, instance] of instanceMap.entries()) {
                if (instance.shareScope) {
                    sharedSkills.push({ ownerId, skillId, shareScope: instance.shareScope });
                }
            }
        }
        // 将共享技能挂载到目标玩家
        for (const { ownerId, skillId, shareScope } of sharedSkills) {
            const owner = this.engine?.players?.find(p => p.id === ownerId);
            if (!owner) continue;

            // 架构修复（M1，2026-07-27）：共享主公技身份过滤，复用 _canPlayerOwnLordSkill 统一规则
            //   原问题：硬编码 owner.role !== 'lord' 判断，未考虑 2v2 场特殊规则
            //   修复：统一走 _canPlayerOwnLordSkill，确保身份场/2v2场规则一致
            const meta = this._metaCache.get(skillId);
            if (meta?.type === SKILL_TYPES.LORD && !this._canPlayerOwnLordSkill(owner)) continue;

            const targets = this._getShareTargets(owner, shareScope);
            for (const target of targets) {
                // 跳过已拥有该技能的玩家（避免覆盖拥有者自己的实例）
                const targetMap = this._playerSkills.get(target.id);
                if (targetMap?.has(skillId)) continue;
                // 复用 addSkillToPlayer 挂载技能实例
                const instance = this.addSkillToPlayer(target, skillId);
                // 第 38 批新增：设置父子关系（子技能记录父技能拥有者）
                // 子技能是镜像，不是真正拥有的技能；父技能失效时子技能也失效
                if (instance) {
                    instance.parentOwnerId = ownerId;
                    instance.parentSkillId = skillId;
                }
            }
        }
    }

    /**
     * 根据 shareScope 获取共享目标玩家
     * @param {Player} owner - 技能拥有者
     * @param {string} shareScope - 共享范围（SHARE_SCOPES 值）
     * @returns {Player[]} 目标玩家列表（不含拥有者自己）
     */
    _getShareTargets(owner, shareScope) {
        const players = this.engine?.players || [];
        const filterAlive = p => !p.isDead && p.id !== owner.id;
        switch (shareScope) {
            case 'same_faction':
                return players.filter(p => filterAlive(p) && p.faction === owner.faction);
            case 'same_team':
                return players.filter(p => filterAlive(p) && typeof this.engine.isTeammate === 'function' && this.engine.isTeammate(owner.id, p.id));
            case 'all':
                return players.filter(filterAlive);
            default:
                return [];
        }
    }

    /**
     * 移除某拥有者派生的所有共享子技能（第 38 批新增）
     *
     * 当父技能拥有者失去技能（断肠/死亡等）时调用
     * 子技能是镜像，父技能失效时子技能也应全部移除
     *
     * @param {string} ownerId - 父技能拥有者 ID
     * @param {string} skillId - 技能 ID
     */
    removeSharedSkillsFromOwner(ownerId, skillId) {
        for (const [playerId, instanceMap] of this._playerSkills.entries()) {
            if (playerId === ownerId) continue;
            const instance = instanceMap.get(skillId);
            if (instance && instance.parentOwnerId === ownerId) {
                const target = this.engine?.players?.find(p => p.id === playerId);
                if (target) {
                    this.removeSkillFromPlayer(target, skillId);
                }
            }
        }
    }

    /**
     * 获取技能的父技能拥有者（第 38 批新增）
     *
     * 对于子技能（isSharedChild），返回 parentOwnerId 对应的玩家
     * 对于父技能（非子技能），返回 null
     *
     * @param {BaseSkill} instance - 技能实例
     * @returns {Player|null} 父技能拥有者
     */
    getSkillOwner(instance) {
        if (!instance || !instance.parentOwnerId) return null;
        return this.engine?.players?.find(p => p.id === instance.parentOwnerId) || null;
    }

    /**
     * 给玩家添加单个技能（动态获得技能时使用，如观星获得牌等）
     */
    addSkillToPlayer(player, skillId) {
        const meta = this._metaCache.get(skillId);
        if (!meta) return null;
        let instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) {
            instanceMap = new Map();
            this._playerSkills.set(player.id, instanceMap);
        }
        if (instanceMap.has(skillId)) return instanceMap.get(skillId);
        const instance = this._createInstance(meta);
        if (instance) {
            instanceMap.set(skillId, instance);
            // 同步到 player.skillInstances（双向引用）
            if (!player.skillInstances) {
                player.skillInstances = new Map();
            }
            player.skillInstances.set(skillId, instance);
            instance.onAttach(player);
        }
        return instance;
    }

    /**
     * 从玩家身上移除单个技能
     */
    removeSkillFromPlayer(player, skillId) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return;
        const instance = instanceMap.get(skillId);
        if (instance) {
            try {
                instance.onDetach(player);
            } catch (e) {
                console.error(`[SkillRegistry] onDetach failed for ${skillId}:`, e);
            }
            instanceMap.delete(skillId);
        }
        if (player.skillInstances) {
            player.skillInstances.delete(skillId);
        }
    }

    /**
     * 移除玩家身上的所有技能（包括派生的共享子技能）
     *
     * 修复（2026-07-14）：断肠失去所有武将技能时，原代码遍历 killer.skills（中文名），
     * 但 _playerSkills 用技能 ID（拼音）作 key，导致移除失败。
     * 此方法从 _playerSkills 直接获取正确的技能 ID，确保正确移除。
     *
     * 调用方：断肠（DuanchangSkill）、死亡流程等需要清空技能的场景
     *
     * @param {Player} player - 需要移除所有技能的玩家
     */
    removeAllSkillsFromPlayer(player) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return;
        // 复制 key 列表（避免遍历时修改 Map）
        const skillIds = Array.from(instanceMap.keys());
        for (const skillId of skillIds) {
            // 先移除派生的共享子技能（如黄天子技能）
            this.removeSharedSkillsFromOwner(player.id, skillId);
            // 再移除玩家自己的技能实例
            this.removeSkillFromPlayer(player, skillId);
        }
    }

    /**
     * 仅移除玩家身上的武将技能（保留装备技能）
     *
     * 新增（2026-07-15，Bug #5）：断肠官方规则为"失去所有武将技能"，不含装备技能。
     *   removeAllSkillsFromPlayer 会移除所有技能（含装备），此方法按 source === HERO 过滤，
     *   仅移除武将技能实例，保留装备技能实例。
     *   复用 removeAllSkillsFromPlayer 的派生子技能清理逻辑。
     *
     * @param {Player} player - 需要移除武将技能的玩家
     */
    removeHeroSkillsFromPlayer(player) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return;
        // 复制 key 列表（避免遍历时修改 Map）
        const skillIds = Array.from(instanceMap.keys());
        for (const skillId of skillIds) {
            const instance = instanceMap.get(skillId);
            if (!instance) continue;
            // 仅移除武将技能（source === HERO），保留装备/其他技能
            if (instance.source !== SKILL_SOURCES.HERO) continue;
            // 先移除派生的共享子技能（如黄天子技能）
            this.removeSharedSkillsFromOwner(player.id, skillId);
            // 再移除玩家自己的技能实例
            this.removeSkillFromPlayer(player, skillId);
        }
    }

    _createInstance(meta) {
        const SkillClass = this._classRegistry.get(meta.id);
        if (SkillClass) {
            return new SkillClass(meta, this.engine);
        }
        return createSkillByType(meta, this.engine);
    }

    // ==================== 时点路由 ====================

    /**
     * 获取某时点的所有订阅技能 ID
     */
    getSubscribedSkillIds(timing) {
        return Array.from(this._timingIndex.get(timing) || []);
    }

    /**
     * 时点分发（由 GameEngine.triggerTiming 调用）
     * 取出该玩家所有订阅该时点的技能实例，依次调用 onXxx 方法
     * @param {string} timing - 时点名（如 'canRespondShan'）
     * @param {object} context - 时点上下文
     * @param {Player} player - 触发玩家
     * @returns {Promise<Array>} 各技能实例的返回值
     */
    async dispatchTiming(timing, context, player) {
        if (!player) return [];
        // 第 25 批守卫（2026-07-09）：游戏结束后不再 dispatch 任何时点
        // 设计：统一在时点入口拦截，避免技能类各自检查 gameState 漏检
        if (this.engine?.gameState === 'ended') return [];
        const candidates = this._collectTimingCandidates(timing, player);
        if (candidates.length === 0) return [];
        const methodName = this._timingToMethodName(timing);
        const results = [];

        for (const { skillId, instance } of candidates) {
            try {
                const result = await instance[methodName](context, player);
                results.push({ skillId, result });
            } catch (e) {
                console.error(`[SkillRegistry] ${skillId}.${methodName} failed:`, e);
                results.push({ skillId, result: null, error: e });
                // P47 修复：技能类抛异常时设置 context.cancelled，让 activateSkill 返回失败
                // 否则 activateSkill 会用默认 { success: true } 返回，客户端不回滚 skill.used
                if (context && !context.cancelled) {
                    context.cancelled = true;
                    context.cancelReason = `skill_exception: ${skillId} - ${e?.message || e}`;
                }
            }
        }
        return results;
    }

    /**
     * 同步版本 dispatchTimingSync（架构统一 2026-07-25）
     *
     * 用途：triggerTimingSync 阶段2 按座次遍历时调用
     * 与 dispatchTiming 区别：不 await 技能方法，适合同步时点（modifyXxx/onDying 等）
     *
     * 设计原则：
     * - 同步时点的技能方法必须是 sync（如 onModifyHealAmount/onModifyCardRange/onDying）
     * - 若未来有 async 技能监听同步时点，应改用 triggerTiming（async）而非 triggerTimingSync
     * - 异常处理与 dispatchTiming 一致（设置 context.cancelled）
     *
     * @param {string} timing - 时点名
     * @param {object} context - 时点上下文
     * @param {Player} player - 触发玩家
     * @returns {Array} 各技能实例的返回值
     */
    dispatchTimingSync(timing, context, player) {
        if (!player) return [];
        if (this.engine?.gameState === 'ended') return [];
        const candidates = this._collectTimingCandidates(timing, player);
        if (candidates.length === 0) return [];
        const methodName = this._timingToMethodName(timing);
        const results = [];

        for (const { skillId, instance } of candidates) {
            try {
                const result = instance[methodName](context, player);
                results.push({ skillId, result });
            } catch (e) {
                console.error(`[SkillRegistry] ${skillId}.${methodName} (sync) failed:`, e);
                results.push({ skillId, result: null, error: e });
                if (context && !context.cancelled) {
                    context.cancelled = true;
                    context.cancelReason = `skill_exception: ${skillId} - ${e?.message || e}`;
                }
            }
        }
        return results;
    }

    /**
     * 收集该玩家所有订阅该时点的技能实例（公共辅助函数，架构统一 2026-07-25）
     * 被 dispatchTiming 和 dispatchTimingSync 复用，避免重复造轮子
     *
     * P26 官方规则对齐（2026-06-13）：
     * 同一时点、同一角色下多技能触发时，按来源类型排序：战法 > 武将技能 > 装备技能
     * 同一 source 类型内保留原始注册顺序（与官方规则"同来源由该角色自己决定"对齐）
     *
     * @param {string} timing - 时点名
     * @param {Player} player - 触发玩家
     * @returns {Array<{skillId, instance}>} 排序后的候选技能实例
     */
    _collectTimingCandidates(timing, player) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return [];
        const methodName = this._timingToMethodName(timing);
        const candidates = [];

        for (const [skillId, instance] of instanceMap.entries()) {
            if (typeof instance[methodName] !== 'function') continue;
            // 暗将状态守卫（架构统一 2026-07-25）：
            // 与查询接口（getShaUsageLimit/isShaDisabled 等 15 处）保持一致，
            // 统一在时点分发入口过滤暗将未亮将的技能实例。
            // 修复 bug：双暗将模式下，未亮将的铁骑/潜袭被其他玩家出杀错误触发
            // （根因：triggerTiming 阶段2 遍历所有玩家，_collectTimingCandidates 无 isHidden 守卫
            //  导致暗将技能实例被收集为候选并调用 onXxx 方法）
            // 逃生机制：锁定技默认 shouldDispatchWhenHidden=true（亮将时机=触发时机），
            //          主动技需重写返回 true（如铁骑/潜袭/流离/猛进）
            if (typeof instance.isHidden === 'function' && instance.isHidden() &&
                !(typeof instance.shouldDispatchWhenHidden === 'function' && instance.shouldDispatchWhenHidden())) {
                continue;
            }
            // 装备技能需检查是否装备
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) {
                    continue;
                }
            }
            // 觉醒技觉醒前/后路由
            if (instance.type === SKILL_TYPES.AWAKENING) {
                if (!this._shouldCallAwakeningMethod(instance, methodName, player)) {
                    continue;
                }
            }
            // 限定技限制检查
            if (instance.type === SKILL_TYPES.LIMITED) {
                if (typeof instance.canUse === 'function' && !instance.canUse(player)) {
                    continue;
                }
            }
            candidates.push({ skillId, instance });
        }

        // 按 source 优先级排序
        candidates.sort((a, b) => {
            return this._getSourcePriority(a.instance.source) - this._getSourcePriority(b.instance.source);
        });

        return candidates;
    }

    /**
     * 来源类型优先级（数字越小优先级越高）
     * - FORMATION (战法) 优先于 HERO (武将技能) 优先于 EQUIPMENT (装备技能)
     * - 官方规则："战法 > 武将技能 > 装备技能"
     * 同一 source 类型内保留注册顺序（由 sort 稳定性保证）
     */
    _getSourcePriority(source) {
        switch (source) {
            case SKILL_SOURCES.FORMATION: return 0;
            case SKILL_SOURCES.HERO: return 1;
            case SKILL_SOURCES.EQUIPMENT: return 2;
            case SKILL_SOURCES.DELAYED_TRICK: return 3;
            case SKILL_SOURCES.MARK: return 4;
            case SKILL_SOURCES.OTHER:
            default: return 5;
        }
    }

    /**
     * 时点名 → 方法名转换
     * - 'canRespondShan' → 'onCanRespondShan'
     * - 'afterDamage' → 'onAfterDamage'
     * - 'turnEnd' → 'onTurnEnd'
     * - 'beforeDraw_skipPhase' → 'onBeforeDraw_SkipPhase'（下划线分隔体现流程节点）
     * - 'selectTargets_filter' → 'onSelectTargets_Filter'
     *
     * 设计原则：时点名用下划线分隔"阶段"和"动作/节点"，方法名保留下划线
     * 让代码读起来就知道这是流程节点时点，而非普通阶段时点
     */
    _timingToMethodName(timing) {
        // 已经是 'onXxx' 形式
        if (timing.startsWith('on')) return timing;
        // 按下划线拆分（如果有），对每段首字母大写，保留下划线分隔
        if (timing.includes('_')) {
            return 'on' + timing
                .split('_')
                .map(s => s.charAt(0).toUpperCase() + s.slice(1))
                .join('_');
        }
        // 'camelCase' → 'onCamelCase'（按大写字母切分）
        const parts = timing.split(/(?=[A-Z])/);
        return 'on' + parts.map(s => s.charAt(0).toUpperCase() + s.slice(1)).join('');
    }

    _shouldCallAwakeningMethod(instance, methodName, player) {
        // 觉醒技觉醒前调用 beforeXxx，觉醒后调用 afterXxx（子类可重写）
        // 默认实现：已觉醒则调用原方法，未觉醒则跳过
        if (typeof instance.isAwakened !== 'function') return true;
        return instance.isAwakened(player);
    }

    // ==================== 统一查询接口（跨系统效果聚合） ====================

    /**
     * P3.6 整合：伤害聚合（从 SkillEffectHandler 迁入）
     *
     * 计算某次伤害的最终值（聚合所有相关技能）：
     * 1. 各技能的 getDamageBonus（聚合，如 LuoyiSkill 读自身 marker + 判断 card.key）
     * 2. 各技能的 getDamageReduction（聚合）
     *
     * 重构（2026-06-27）：删除 luoyiPlayers 硬编码分支，完全依赖 getDamageBonuses 统一接口
     * LuoyiSkill.getDamageBonus 已实现，读 player.markers.luoyi.active
     * 修复（2026-06-28）：增加 card 参数透传，让 getDamageBonus 可按官方规则判断
     *   "仅作用于杀和决斗"（裸衣）—— 裸衣只对 sha/huosha/leisha/bing_sha/juedou +1
     * 修复（2026-06-29）：增加 skipSourceBonus 参数，传导伤害时跳过攻击方加成
     *   官方规则：铁索连环传导"同样的伤害"（已被加成过的最终值），
     *   攻击方加成不应重复生效，但防御方减伤应独立结算
     *
     * @param {object} source - 伤害来源
     * @param {object} target - 伤害目标
     * @param {number} baseDamage - 基础伤害
     * @param {string} damageType - 伤害类型
     * @param {object} [card] - 造成伤害的牌（可选，用于技能判断限制条件）
     * @param {boolean} [skipSourceBonus=false] - 是否跳过攻击方加成（传导伤害时为 true）
     * @returns {{damage: number, modifiers: string[]}}
     */
    modifyDamage(source, target, baseDamage, damageType, card, skipSourceBonus = false) {
        let modifiedDamage = baseDamage;
        const modifiers = [];
        const ctx = { damageType, card };

        // 1) 攻击方技能加成（统一通过 getDamageBonus 接口聚合）
        // 传导伤害时跳过（避免裸衣/古锭刀等重复生效）
        if (source && !skipSourceBonus) {
            modifiedDamage += this.getDamageBonuses(source, target, ctx);
            const bonuses = this._getDamageBonusIds(source, target, ctx);
            modifiers.push(...bonuses);
        }

        // 2) 防御方技能减伤（传导伤害时仍独立结算）
        if (target) {
            modifiedDamage -= this.getDamageReductions(target, source, ctx);
            const reductions = this._getDamageReductionIds(target, source, ctx);
            if (reductions.length > 0) {
                modifiers.push(...reductions);
            }
        }

        return {
            damage: modifiedDamage,
            modifiers
        };
    }

    /**
     * 辅助：获取某玩家造成伤害时实际生效的技能 ID 列表（用于 modifiers 字段）
     */
    _getDamageBonusIds(player, target, ctx) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return [];
        const ids = [];
        for (const instance of instanceMap.values()) {
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) continue;
            }
            // 暗将守卫（2026-07-16）：未亮将的武将技能不生效
            if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
            if (typeof instance.getDamageBonus === 'function') {
                const bonus = instance.getDamageBonus(player, target, ctx);
                if (bonus && bonus > 0 && instance.id) ids.push(instance.id);
            }
        }
        return ids;
    }

    /**
     * 辅助：获取某玩家受到伤害时实际生效的减伤技能 ID 列表
     */
    _getDamageReductionIds(player, target, ctx) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return [];
        const ids = [];
        for (const instance of instanceMap.values()) {
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) continue;
            }
            // 暗将守卫（2026-07-16）：未亮将的武将技能不生效
            if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
            if (typeof instance.getDamageReduction === 'function') {
                const reduction = instance.getDamageReduction(player, target, ctx);
                if (reduction && reduction > 0 && instance.id) ids.push(instance.id);
            }
        }
        return ids;
    }

    /**
     * P3.6 整合：主动技可用性判定（从 SkillEffectHandler 迁入）
     *
     * 17 个 case 硬编码条件：tuxi/luoyi/guanxing/qingnang/kurou/rende/zhiheng/jieyin/niepan/
     *                       dingpin/fencheng/luanwu/tianyi/jijiu/leiji/jiushi
     *
     * 注意：限定技限制由 checkSkillLimit 统一处理（GameEngine.js:913）
     * 默认（不在列表中）返回 true
     *
     * @param {string} skillId
     * @param {object} player
     * @returns {boolean}
     */
    canUseSkill(skillId, player) {
        if (!skillId || !player) return false;

        // 限定技限制
        if (this.engine && typeof this.engine.checkSkillLimit === 'function') {
            const limitCheck = this.engine.checkSkillLimit(skillId, player.id);
            if (!limitCheck.allowed) return false;
        }

        switch (skillId) {
            case 'tuxi':
                return this.engine.getAlivePlayers().filter(p => p.id !== player.id && p.handCards.length > 0).length > 0;
            case 'luoyi':
                return player.handCards.length > 0;
            case 'guanxing':
                return this.engine.getAlivePlayers().length >= 2;
            case 'qingnang':
                return this.engine.getAlivePlayers().some(p => p.hp < p.maxHp);
            case 'kurou':
                return player.hp > 1;
            case 'rende':
                return player.handCards.length > 0;
            case 'zhiheng':
                return player.handCards.length > 0;
            case 'jieyin':
                // 结姻可治疗自己（自己受伤）或已受伤的男性角色
                return player.handCards.length >= 2 &&
                    (player.hp < player.maxHp ||
                     this.engine.getAlivePlayers().some(p => p.id !== player.id && p.hp < p.maxHp && p.gender === 'male'));
            case 'niepan':
                return player.hp <= 0;
            case 'dingpin':
                return player.handCards.length > 0 && this.engine.getAlivePlayers().some(p => p.hp < p.maxHp);
            case 'fencheng':
                return true;
            case 'luanwu':
                return true;
            case 'tianyi':
                return player.handCards.length > 0;
            case 'leiji':
                return player.handCards.some(c => c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha');
            case 'jiushi':
                return !player.flipped && !(this.engine.jiuUsedPlayers && this.engine.jiuUsedPlayers.get(player.id));
            default:
                break;
        }

        // 统一转换技资源约束：所有 isConvert=true 的技能必须有可转换的源牌
        // （覆盖 wusheng/longdan/qixi/guose/lianhuan/luanji/jijiu 等，避免逐个 case 硬编码）
        const skillInstance = this.getPlayerSkill(player, skillId);
        if (skillInstance?.isConvert) {
            const convertibleCards = typeof skillInstance.getConvertibleCards === 'function'
                ? skillInstance.getConvertibleCards(player)
                : [];
            return convertibleCards.length > 0;
        }

        return true;
    }

    /**
     * 聚合某玩家造成伤害时的所有伤害加成
     */
    getDamageBonuses(player, target, ctx) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return 0;
        let total = 0;
        for (const instance of instanceMap.values()) {
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) continue;
            }
            // 暗将守卫（2026-07-16）：未亮将的武将技能不生效
            if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
            if (typeof instance.getDamageBonus === 'function') {
                total += instance.getDamageBonus(player, target, ctx) || 0;
            }
        }
        return total;
    }

    /**
     * 聚合某玩家受到伤害时的所有减伤
     */
    getDamageReductions(player, target, ctx) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return 0;
        let total = 0;
        for (const instance of instanceMap.values()) {
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) continue;
            }
            // 暗将守卫（2026-07-16）：未亮将的武将技能不生效
            if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
            if (typeof instance.getDamageReduction === 'function') {
                total += instance.getDamageReduction(player, target, ctx) || 0;
            }
        }
        return total;
    }

    /**
     * 检查玩家能否对该目标使用【杀】
     * 任一技能返回 false 即不可用
     */
    canUseSha(player, target, ctx) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return true;
        for (const instance of instanceMap.values()) {
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) continue;
            }
            // 暗将守卫（2026-07-16）：未亮将的武将技能不生效
            if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
            if (typeof instance.canUseSha === 'function' && !instance.canUseSha(player, target, ctx)) {
                return false;
            }
        }
        return true;
    }

    /**
     * 检查玩家是否被禁出杀（本回合不能使用杀的惩罚效果）
     * 修复（2026-07-14）：为天义拼点失败新增的聚合入口，未来其他禁出杀技能可复用
     * 任一技能返回 true 即禁出杀
     * @param {Player} player
     * @returns {boolean}
     */
    isShaDisabled(player) {
        if (!player) return false;
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return false;
        for (const instance of instanceMap.values()) {
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) continue;
            }
            // 暗将守卫（2026-07-16）：未亮将的武将技能不生效
            if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
            if (typeof instance.isShaDisabled === 'function' && instance.isShaDisabled(player)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 检查玩家能否使用【闪】响应【杀】
     */
    canRespondShan(player, target, ctx) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return true;
        for (const instance of instanceMap.values()) {
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) continue;
            }
            // 暗将守卫（2026-07-16）：未亮将的武将技能不生效
            if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
            if (typeof instance.canRespondShan === 'function' && !instance.canRespondShan(player, target, ctx)) {
                return false;
            }
        }
        return true;
    }

    /**
     * 聚合距离修正
     */
    getDistanceModifier(from, to, ctx) {
        let total = 0;
        for (const instanceMap of this._playerSkills.values()) {
            for (const instance of instanceMap.values()) {
                if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                    // 装备技能的距离修正需要 from 装备
                    if (typeof instance.isEquipped === 'function' && !instance.isEquipped(from)) continue;
                }
                // 暗将守卫（2026-07-16）：未亮将的武将技能不生效（马术/奇才等）
                if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
                if (typeof instance.getDistanceModifier === 'function') {
                    total += instance.getDistanceModifier(from, to, ctx) || 0;
                }
            }
        }
        return total;
    }

    /**
     * 聚合 canBeTargetedByCard：任一技能返回 false 即过滤
     * 用于 handleTimingBeforeTargeted 等场景
     *
     * 注意（2026-07-16）：暗将守卫让 AI 决策时不预先"知道"隐藏的帷幕/空城/谦逊，
     * 对方照常可以选中这些玩家；实际选中后由 onBeforeTargeted 时点触发亮将+取消目标
     */
    canBeTargetedByCard(player, cardKey, card, ctx) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return true;
        for (const instance of instanceMap.values()) {
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) continue;
            }
            // 暗将守卫（2026-07-16）：未亮将的武将技能不生效（帷幕/空城/谦逊等）
            if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
            if (typeof instance.canBeTargetedByCard === 'function' &&
                !instance.canBeTargetedByCard(player, cardKey, card, ctx)) {
                return false;
            }
        }
        return true;
    }

    /**
     * 聚合杀使用次数上限：取 max（咆哮 = Infinity）
     */
    getShaUsageLimit(player, ctx) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return 1;
        let max = 1;
        for (const instance of instanceMap.values()) {
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) continue;
            }
            // 暗将守卫（2026-07-16）：未亮将的武将技能不生效（咆哮等）
            if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
            if (typeof instance.getShaUsageLimit === 'function') {
                const limit = instance.getShaUsageLimit(player, ctx);
                if (typeof limit === 'number' && limit > max) max = limit;
            }
        }
        return max;
    }

    /**
     * 聚合使用【杀】时目标需要的【闪】数量：取 max（无双 = 2）
     */
    getRequiredShanCountForSha(user, target, card, ctx) {
        const instanceMap = this._playerSkills.get(user.id);
        if (!instanceMap) return 1;
        let max = 1;
        for (const instance of instanceMap.values()) {
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(user)) continue;
            }
            // 暗将守卫（2026-07-16）：未亮将的武将技能不生效（无双等）
            if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
            if (typeof instance.getRequiredShanCountForSha === 'function') {
                const count = instance.getRequiredShanCountForSha(user, target, card, ctx);
                if (typeof count === 'number' && count > max) max = count;
            }
        }
        return max;
    }

    /**
     * 聚合决斗需要的【杀】数量：取 max（无双 = 2）
     * 决斗双方都可能有无双，所以扫描 attacker 和 defender 双方的技能
     */
    getRequiredShaCountForJuedou(attacker, defender, card, ctx) {
        let max = 1;
        for (const player of [attacker, defender]) {
            const instanceMap = this._playerSkills.get(player.id);
            if (!instanceMap) continue;
            for (const instance of instanceMap.values()) {
                if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                    if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) continue;
                }
                // 暗将守卫（2026-07-16）：未亮将的武将技能不生效（无双等）
                if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
                if (typeof instance.getRequiredShaCountForJuedou === 'function') {
                    const count = instance.getRequiredShaCountForJuedou(attacker, defender, card, ctx);
                    if (typeof count === 'number' && count > max) max = count;
                }
            }
        }
        return max;
    }

    /**
     * 聚合 canRescueWithTao：任一技能返回 false 即不能使用桃（完杀）
     * 注意：扫描的是场上所有玩家的技能（完杀是他人技能限制当前玩家）
     */
    canRescueWithTao(player, dyingPlayer, ctx) {
        for (const instanceMap of this._playerSkills.values()) {
            for (const instance of instanceMap.values()) {
                if (instance.source === SKILL_SOURCES.EQUIPMENT) continue;  // 装备不参与完杀
                // 暗将守卫（2026-07-16）：未亮将的武将技能不生效（完杀等）
                if (typeof instance.isHidden === 'function' && instance.isHidden()) continue;
                if (typeof instance.canRescueWithTao === 'function' &&
                    !instance.canRescueWithTao(player, dyingPlayer, ctx)) {
                    return false;
                }
            }
        }
        return true;
    }

    /**
     * 聚合查询：玩家在使用指定卡牌时，可主动亮将的暗将技能列表
     *
     * 双暗将模式下，部分锁定技（马术/奇才/咆哮）的效果作用于卡牌使用流程早期阶段
     * （距离检查/次数检查），早于 beforeUseCard 时点，无法通过时点亮将。
     * 本接口提供统一查询入口，由 GameEngine.askRevealHiddenSkillsForCardUse 调用，
     * 在 canUseCard 通过后、距离检查前遍历暗将技能，触发亮将询问。
     *
     * 设计原则：
     *   - 纯查询接口（无副作用）
     *   - 不硬编码技能名，由各技能类通过 shouldRevealForCardUse 钩子自行声明
     *   - 复用 isHidden() 公共守卫判断暗将状态
     *
     * @param {Player} player - 使用卡牌的玩家
     * @param {Object} card  - 卡牌对象
     * @param {string} cardKey - 卡牌 key（可能是 useAs 转化后的 key）
     * @returns {Array<BaseSkill>} 需要询问亮将的技能实例列表
     */
    getRevealableSkillsForCardUse(player, card, cardKey) {
        const result = [];
        if (!player) return result;

        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return result;

        for (const instance of instanceMap.values()) {
            // 装备技能不走此路径（装备技不暗将）
            if (instance.source === SKILL_SOURCES.EQUIPMENT) continue;
            // 必须是暗将状态（已亮将的技能不需要询问）
            if (typeof instance.isHidden !== 'function' || !instance.isHidden()) continue;
            // 技能类自行声明是否对此卡牌感兴趣
            if (typeof instance.shouldRevealForCardUse !== 'function') continue;
            if (instance.shouldRevealForCardUse(card, cardKey)) {
                result.push(instance);
            }
        }
        return result;
    }

    // ==================== AI 协调入口 ====================

    /**
     * AI 是否应发动此技能
     */
    aiShouldActivate(player, skillId, context, gameState) {
        const instance = this.getPlayerSkill(player, skillId);
        if (!instance || typeof instance.aiShouldActivate !== 'function') {
            return { activate: false, reason: 'no_skill_instance' };
        }
        return instance.aiShouldActivate(player, context, gameState);
    }

    /**
     * AI 选择技能目标
     */
    aiSelectTarget(player, skillId, candidates, context, gameState) {
        const instance = this.getPlayerSkill(player, skillId);
        if (!instance || typeof instance.aiSelectTarget !== 'function') {
            return null;
        }
        return instance.aiSelectTarget(player, candidates, context, gameState);
    }

    /**
     * AI 选择卡牌
     */
    aiSelectCard(player, skillId, candidates, context, gameState) {
        const instance = this.getPlayerSkill(player, skillId);
        if (!instance || typeof instance.aiSelectCard !== 'function') {
            return null;
        }
        return instance.aiSelectCard(player, candidates, context, gameState);
    }

    // ==================== 卡牌价值修饰器协调 ====================

    /**
     * 收集玩家所有技能的卡牌价值修饰器
     *
     * 遍历玩家身上的所有技能实例，调用每个技能的 getCardValueModifiers 方法，
     * 收集所有修饰器并合并返回。支持多个技能同时作用。
     *
     * 修饰器格式（v2，加法 + clamp 提权）：
     *   { playBonus?: number, keepBonus?: number, clampMin?: number, clampMax?: number, reason: string }
     *
     * 调用方：BaseSkill.evaluateCardValueWithModifiers
     *
     * @param {Player} player - 持有者（决定走谁的技能修饰器）
     * @param {Card} card - 卡牌对象
     * @param {object} [context] - 评估上下文（见 BaseSkill.getCardValueModifiers 的参数说明）
     * @returns {Array<{playBonus?: number, keepBonus?: number, clampMin?: number, clampMax?: number, reason: string}>} 修饰器列表
     */
    collectCardValueModifiers(player, card, context) {
        if (!player) return [];
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return [];

        const allModifiers = [];
        for (const [skillId, instance] of instanceMap.entries()) {
            if (typeof instance.getCardValueModifiers !== 'function') continue;
            // 装备技能需检查是否装备
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) {
                    continue;
                }
            }
            try {
                const mods = instance.getCardValueModifiers(card, player, context);
                if (Array.isArray(mods) && mods.length > 0) {
                    allModifiers.push(...mods);
                }
            } catch (e) {
                console.error(`[SkillRegistry] ${skillId}.getCardValueModifiers failed:`, e);
            }
        }
        return allModifiers;
    }

    /**
     * 收集场上局势修饰器（全局规则 + 技能钩子）
     *
     * 两个来源并行，统一格式：
     * 1. 全局 CONTEXT_RULES（shared/context_rules.js）—— 纯数据规则
     * 2. 技能钩子 getContextModifier（技能定制局势调整）
     *
     * @param {Player} player - 持有者
     * @param {Card} card - 卡牌对象
     * @param {object} [context] - 评估上下文（含 gameState）
     * @returns {Array<{playBonus?: number, keepBonus?: number, clampMin?: number, clampMax?: number, reason: string}>} 修饰器列表
     */
    collectContextRuleModifiers(player, card, context) {
        if (!player || !card) return [];
        const ctx = context && (context.scenario || context.phase || context.target || context.gameState
            || context.evaluator || context.existingCards) ? context : { gameState: context };
        const gameState = ctx.gameState;
        const allModifiers = [];

        // L1+M1/M2 修复（2026-07-29）：老装备+新装备完整价值评估（用户方案）
        // 新老装备都完整走规则算价值（含 context_rules + 技能钩子 + 卡牌关联度），用于比较
        // 仅在：装备牌 + 槽位已占用 + 非递归评估 + 有 evaluateCardWithModifiers 时触发
        // 评估时注入 _skipEquipPenalty=true（避免递归）+ isEquipped=false（评估固有价值，非替换场景）
        // 由本方法统一注入 ctx.oldEquipFullValue 和 ctx.newEquipFullValue，供 equip_slot_occupied_penalty 消费：
        //   - 升级（新>老）：不扣减，让新装备自然通过阈值
        //   - 降级/同级（新<=老）：扣减老装备完整价值，使净收益为 0 或负
        if (card.type === 'equip' && card.subtype &&
            player.equipments?.[card.subtype] &&
            !ctx._skipEquipPenalty &&
            typeof this.evaluateCardWithModifiers === 'function') {
            const oldEquip = player.equipments[card.subtype];
            try {
                ctx.oldEquipFullValue = this.evaluateCardWithModifiers(oldEquip, player, {
                    ...ctx,
                    _skipEquipPenalty: true,
                    isEquipped: false,      // 评估老装备固有价值，非替换场景
                    scenario: 'self_use'
                });
                ctx.newEquipFullValue = this.evaluateCardWithModifiers(card, player, {
                    ...ctx,
                    _skipEquipPenalty: true,
                    isEquipped: false,      // 评估新装备固有价值，非替换场景
                    scenario: 'self_use'
                });
            } catch (e) {
                console.error('[SkillRegistry] evaluate equip fullValue failed:', e);
            }
        }

        // 1. 全局 CONTEXT_RULES（按 cardKey 索引查询 + 通配规则）
        const cardRules = CONTEXT_RULES_INDEX.index.get(card.key);
        const rules = cardRules ? [...cardRules, ...CONTEXT_RULES_INDEX.wildcard] : CONTEXT_RULES_INDEX.wildcard;
        if (rules.length > 0) {
            const ctxWithCard = { ...ctx, card };
            // 装备牌评估时注入"装备后攻击距离内是否有敌人"（供 context_rules 判断）
            // 修复（2026-07-14，Bug I 方案 2）：诸葛连弩 range=1 很短，
            //   若攻击距离内无敌人则装了也用不了，应降权
            //   注入通用字段 hasEnemyInEquipRange，不硬编码任何装备名
            //   仅服务端注入（有 this.engine.calculateDistance 时），客户端不注入则 condition 跳过
            if (card.type === 'equip' && typeof card.range === 'number' && this.engine?.calculateDistance) {
                const enemies = ctx.enemies || [];
                ctxWithCard.hasEnemyInEquipRange = enemies.some(e =>
                    !e.isDead && this.engine.calculateDistance(player, e) <= card.range
                );
            }
            for (const rule of rules) {
                try {
                    if (rule.condition && !rule.condition(gameState, player, ctxWithCard)) continue;
                    const mod = rule.modifier ? rule.modifier(gameState, player, ctxWithCard) : null;
                    if (mod) allModifiers.push(mod);
                } catch (e) {
                    console.error(`[SkillRegistry] CONTEXT_RULE ${rule.id} failed:`, e);
                }
            }
        }

        // 2. 技能钩子 getContextModifier
        const instanceMap = this._playerSkills.get(player.id);
        if (instanceMap) {
            for (const [skillId, instance] of instanceMap.entries()) {
                if (typeof instance.getContextModifier !== 'function') continue;
                if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                    if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) {
                        continue;
                    }
                }
                try {
                    const mods = instance.getContextModifier(card, player, ctx);
                    if (Array.isArray(mods) && mods.length > 0) {
                        allModifiers.push(...mods);
                    }
                } catch (e) {
                    console.error(`[SkillRegistry] ${skillId}.getContextModifier failed:`, e);
                }
            }
        }

        return allModifiers;
    }

    /**
     * 收集卡牌关联度修饰器（全局规则）
     *
     * 来源：全局 CARD_SYNERGY_TABLE（shared/card_synergy.js）
     * 根据 owner 手牌中关联牌的存在情况调整价值
     *
     * @param {Player} player - 持有者
     * @param {Card} card - 卡牌对象
     * @param {object} [context] - 评估上下文
     * @returns {Array<{playBonus?: number, keepBonus?: number, clampMin?: number, clampMax?: number, reason: string}>} 修饰器列表
     */
    collectSynergyModifiers(player, card, context) {
        if (!player || !card) return [];
        const ctx = context && (context.scenario || context.phase || context.target || context.gameState
            || context.evaluator || context.existingCards) ? context : { gameState: context };
        const allModifiers = [];

        // 按 cardKey 索引查询 + 通配规则
        const cardRules = CARD_SYNERGY_INDEX.index.get(card.key);
        const rules = cardRules ? [...cardRules, ...CARD_SYNERGY_INDEX.wildcard] : CARD_SYNERGY_INDEX.wildcard;
        if (rules.length === 0) return allModifiers;

        const ctxWithCard = { ...ctx, card };
        const handCards = player.handCards;

        for (const rule of rules) {
            try {
                // 检查关联牌是否在手牌中
                if (Array.isArray(rule.synergyWith) && rule.synergyWith.length > 0) {
                    let hasSynergy = false;
                    for (const skey of rule.synergyWith) {
                        if (handCards && handCards.some(c => c.key === skey)) {
                            hasSynergy = true;
                            break;
                        }
                    }
                    if (!hasSynergy) continue;
                }
                // 额外条件
                if (rule.condition && !rule.condition(player, ctxWithCard)) continue;
                const mod = rule.modifier ? rule.modifier(player, ctxWithCard) : null;
                if (mod) allModifiers.push(mod);
            } catch (e) {
                console.error(`[SkillRegistry] SYNERGY ${rule.id} failed:`, e);
            }
        }

        return allModifiers;
    }

    /**
     * 收集目标价值修饰器（全局规则 + 技能钩子）
     *
     * 两个来源并行，统一格式：
     * 1. 全局 TARGET_RULES（shared/target_rules.js）—— 纯数据规则
     * 2. 技能钩子 getTargetModifier（技能定制目标价值调整）
     *
     * @param {Card} card - 使用的卡牌对象
     * @param {Player} target - 目标玩家
     * @param {object} [context] - 评估上下文（含 owner/gameState）
     * @returns {Array<{playBonus?: number, keepBonus?: number, clampMin?: number, clampMax?: number, reason: string}>} 修饰器列表
     */
    collectTargetModifiers(card, target, context) {
        if (!card || !target) return [];
        const ctx = context && (context.scenario || context.phase || context.target || context.gameState
            || context.evaluator || context.existingCards || context.owner) ? context : { gameState: context };
        const gameState = ctx.gameState;
        const allModifiers = [];

        // 1. 全局 TARGET_RULES（按 cardKey 索引查询 + 通配规则）
        const cardRules = TARGET_RULES_INDEX.index.get(card.key);
        const rules = cardRules ? [...cardRules, ...TARGET_RULES_INDEX.wildcard] : TARGET_RULES_INDEX.wildcard;
        if (rules && rules.length > 0) {
            const ctxWithCard = { ...ctx, card };
            for (const rule of rules) {
                try {
                    if (rule.condition && !rule.condition(target, gameState, ctxWithCard)) continue;
                    const mod = rule.modifier ? rule.modifier(target, gameState, ctxWithCard) : null;
                    if (mod) allModifiers.push(mod);
                } catch (e) {
                    console.error(`[SkillRegistry] TARGET_RULE ${rule.id} failed:`, e);
                }
            }
        }

        // 2. 技能钩子 getTargetModifier（走 owner 的技能）
        const owner = ctx.owner;
        if (owner) {
            const instanceMap = this._playerSkills.get(owner.id);
            if (instanceMap) {
                for (const [skillId, instance] of instanceMap.entries()) {
                    if (typeof instance.getTargetModifier !== 'function') continue;
                    if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                        if (typeof instance.isEquipped === 'function' && !instance.isEquipped(owner)) {
                            continue;
                        }
                    }
                    try {
                        const mods = instance.getTargetModifier(card, target, ctx);
                        if (Array.isArray(mods) && mods.length > 0) {
                            allModifiers.push(...mods);
                        }
                    } catch (e) {
                        console.error(`[SkillRegistry] ${skillId}.getTargetModifier failed:`, e);
                    }
                }
            }
        }

        return allModifiers;
    }

    /**
     * 评估卡牌价值（带技能/环境修饰器）— 核心实现
     *
     * 新公式（v2，加法 + clamp 提权）：
     *   最终价值 = effectValue × (baseFit + Σ bonus)，先加法 → 再 clampMin → 最后 clampMax
     *
     * 流程：
     * 1. 用默认评估器获取基础维度 {effectValue, playFit, keepFit}
     * 2. 根据 scenario 选择 baseFit（keep 场景用 keepFit，其他用 playFit）
     * 3. 收集所有修饰器来源（统一格式，统一合并）：
     *    - 技能修饰器（collectCardValueModifiers）
     *    - 场上局势（collectContextRuleModifiers，含全局规则 + 技能钩子）
     *    - 卡牌关联度（collectSynergyModifiers）
     * 4. 加法：baseFit + Σ(playBonus 或 keepBonus)
     * 5. clampMin：取所有 clampMin 的最大值，提权最终系数
     * 6. clampMax：取所有 clampMax 的最小值，钳制最终系数
     * 7. 返回 effectValue × 最终系数
     *
     * BaseSkill.evaluateCardValueWithModifiers 为薄转发，方便技能类用 this. 调用。
     *
     * @param {Card} card - 卡牌对象
     * @param {Player} player - 持有者（走该玩家的技能修饰器）
     * @param {object} [context] - 评估上下文（见 BaseSkill.getCardValueModifiers 的参数说明）
     * @returns {number} 最终卡牌价值（EVU）
     */
    evaluateCardWithModifiers(card, player, context) {
        return this._evaluateCardInternal(card, player, context).value;
    }

    /**
     * 评估卡牌的适用度/留存度系数（finalFit，不含 effectValue）
     *
     * 用于前置组合查找等需要直接比较系数档位的场景。
     * scenario='self_use' 返回 playFit，scenario='self_keep' 返回 keepFit。
     *
     * @param {Card} card - 卡牌对象
     * @param {Player} player - 持有者
     * @param {object} [context] - 评估上下文（含 scenario 等）
     * @returns {number} finalFit 系数（已含修饰器调整 + clamp）
     */
    evaluateCardFit(card, player, context) {
        return this._evaluateCardInternal(card, player, context).finalFit;
    }

    /**
     * 获取卡牌在手牌中同 key 卡牌的序号（用于递减机制）
     *
     * 排序方式由 KEEP_DIMINISHING_SORT 全局配置或 sortOrder 参数决定：
     *   - 'none'          默认，无排序（按手牌原顺序）
     *   - 'byRank'        按点数排序（rankAscending 控制升降序）
     *   - 'bySuit'        按花色优先级排序（suitPriority 映射）
     *   - 'bySuitAndRank' 花色优先，同花色按点数
     *   - function(a,b)   自定义比较函数（返回负/0/正）
     *
     * 排序目的：决定哪张牌被认定为"第 1 张"（保留价值最高）、"第 N 张"（优先消耗）。
     * 例如按点数升序时，小点数牌排在前 → 先递减 → 优先消耗小点数牌。
     *
     * @param {Player} player - 持有者
     * @param {Card} card - 待评估卡牌
     * @param {string|Function} [sortOrder] - 排序方式覆盖（不传用全局 KEEP_DIMINISHING_SORT.order）
     * @returns {number} 序号（0-based），手牌中无此卡返回 0
     */
    _getCardOrderInHand(player, card, sortOrder) {
        if (!player?.handCards || !card?.id) return 0;
        const sameKeyCards = player.handCards.filter(c => c.key === card.key);
        if (sameKeyCards.length <= 1) return 0;

        const order = sortOrder !== undefined ? sortOrder : KEEP_DIMINISHING_SORT.order;

        // 默认或 'none'：保持手牌原顺序
        if (!order || order === 'none') {
            return sameKeyCards.findIndex(c => c.id === card.id);
        }

        // 自定义比较函数
        if (typeof order === 'function') {
            const sorted = [...sameKeyCards].sort(order);
            return sorted.findIndex(c => c.id === card.id);
        }

        // 预设排序方式
        const suitPriority = KEEP_DIMINISHING_SORT.suitPriority || {};
        const rankAsc = KEEP_DIMINISHING_SORT.rankAscending !== false;
        const rankDiff = (a, b) => (a.rank || 0) - (b.rank || 0);
        const suitDiff = (a, b) => (suitPriority[a.suit] ?? 99) - (suitPriority[b.suit] ?? 99);

        let sorted;
        if (order === 'byRank') {
            sorted = [...sameKeyCards].sort((a, b) => rankAsc ? rankDiff(a, b) : -rankDiff(a, b));
        } else if (order === 'bySuit') {
            sorted = [...sameKeyCards].sort(suitDiff);
        } else if (order === 'bySuitAndRank') {
            sorted = [...sameKeyCards].sort((a, b) => {
                const sd = suitDiff(a, b);
                if (sd !== 0) return sd;
                return rankAsc ? rankDiff(a, b) : -rankDiff(a, b);
            });
        } else {
            // 未知 order，回退无排序
            return sameKeyCards.findIndex(c => c.id === card.id);
        }

        return sorted.findIndex(c => c.id === card.id);
    }

    /**
     * 卡牌价值评估内部方法（返回 finalFit 和 value）
     *
     * evaluateCardWithModifiers / evaluateCardFit 的共同实现，
     * 避免逻辑重复。
     *
     * @returns {{ finalFit: number, value: number }}
     */
    _evaluateCardInternal(card, player, context) {
        if (!card || !player) return { finalFit: 0, value: 0 };
        const ctx = this._normalizeContext(context);

        // 装备牌评估时注入"目标槽位是否已占用"（2026-07-29 用户方案）
        // 供枭姬等技能钩子和 equip_slot_occupied_penalty 区分初次装备/替换场景
        // 复用 hasEnemyInEquipRange 注入模式，统一在 ctx 上注入
        // 尊重外部传入的 isEquipped（评估老装备时强制 false，算固有价值）
        if (card.type === 'equip' && card.subtype && player.equipments) {
            if (ctx.isEquipped === undefined) {
                ctx.isEquipped = !!player.equipments[card.subtype];
            }
        }

        const base = this._defaultCardEvaluator.evaluateCardValue(card, player, ctx.gameState);

        // 根据 scenario 选择基础系数
        // - self_discard / self_keep：只用 keepFit（衡量手牌保留价值，选最低弃置/消耗）
        // - self_play（响应打出）：用 keepFit + playFit
        //   设计理由：响应场景下，"打出"意味着该牌离开手牌进入效果结算。
        //   keepFit 反映"留作手牌的价值"，playFit 反映"作为响应牌打出的使用价值"，
        //   两者相加才能准确反映"该不该用它响应"——避免误用纯防御牌（如闪 keepFit 高
        //   但 playFit 极低）作为响应牌打出，也避免误用纯攻击牌（如杀 playFit 高但
        //   留作攻击更重要）作为响应牌。
        //   value = effectValue × (keepFit + playFit)
        const isKeepScenario = ctx.scenario === 'self_discard' || ctx.scenario === 'self_keep';
        const isSelfPlay = ctx.scenario === 'self_play';

        // 递减机制：手牌中同 key 卡牌数量递增时 keepFit 衰减（仅影响 keep 场景）
        // - 第 1 张系数 1.0，第 N 张系数 = keepDiminishing[N-1]；超出数组取最后一项
        // - 未配置 keepDiminishing 的卡牌不递减
        // - 仅影响 keepFit，不影响 playFit（第 2 张闪当闪打出的价值与第 1 张相同）
        // - 排序按 card.id（稳定且确定性），保证同一时刻同 key 卡牌序号固定
        let adjustedKeepFit = base.keepFit;
        if ((isKeepScenario || isSelfPlay) && Array.isArray(base.keepDiminishing) && base.keepDiminishing.length > 0) {
            const orderIndex = this._getCardOrderInHand(player, card);
            const factors = base.keepDiminishing;
            const factor = orderIndex < factors.length
                ? factors[orderIndex]
                : factors[factors.length - 1];
            adjustedKeepFit = base.keepFit * factor;
        }

        // playDiminishing：多张同 key 牌时 playFit 递增（USE 场景，仅影响 playFit）
        // - 第 1 张系数 1.0，第 N 张系数 = playDiminishing[N-1]；超出数组取最后一项
        // - 未配置 playDiminishing 的卡牌不递增
        // - 与 keepDiminishing 互斥：USE 走 playDiminishing，KEEP 走 keepDiminishing
        let adjustedPlayFit = base.playFit;
        if (!isKeepScenario && !isSelfPlay && Array.isArray(base.playDiminishing) && base.playDiminishing.length > 0) {
            const orderIndex = this._getCardOrderInHand(player, card);
            const factors = base.playDiminishing;
            const factor = orderIndex < factors.length
                ? factors[orderIndex]
                : factors[factors.length - 1];
            adjustedPlayFit = base.playFit * factor;
        }

        const baseFit = isSelfPlay
            ? adjustedKeepFit + base.playFit
            : (isKeepScenario ? adjustedKeepFit : adjustedPlayFit);

        // 收集所有修饰器来源（统一格式，统一合并）
        const cardMods = this.collectCardValueModifiers(player, card, ctx);
        const ctxMods = this.collectContextRuleModifiers(player, card, ctx);
        const synMods = this.collectSynergyModifiers(player, card, ctx);
        const modifiers = [...cardMods, ...ctxMods, ...synMods];

        if (modifiers.length === 0) {
            return { finalFit: baseFit, value: base.effectValue * baseFit };
        }

        // 加法：baseFit + Σ(keepBonus / playBonus)
        // self_play 场景合并 keep + play 两个维度的 bonus（与 baseFit 口径一致）
        let bonus = 0;
        let clampMin = -Infinity;
        let clampMax = Infinity;

        for (const mod of modifiers) {
            if (isSelfPlay) {
                if (typeof mod.keepBonus === 'number') bonus += mod.keepBonus;
                if (typeof mod.playBonus === 'number') bonus += mod.playBonus;
            } else if (isKeepScenario) {
                if (typeof mod.keepBonus === 'number') bonus += mod.keepBonus;
            } else {
                if (typeof mod.playBonus === 'number') bonus += mod.playBonus;
            }
            // clampMin 取最大值（提权）
            if (typeof mod.clampMin === 'number') {
                clampMin = Math.max(clampMin, mod.clampMin);
            }
            // clampMax 取最小值（钳制）
            if (typeof mod.clampMax === 'number') {
                clampMax = Math.min(clampMax, mod.clampMax);
            }
        }

        let finalFit = baseFit + bonus;
        // clampMin（提权：最终系数不低于此值）
        if (clampMin !== -Infinity) {
            finalFit = Math.max(finalFit, clampMin);
        }
        // clampMax（钳制：最终系数不高于此值）
        if (clampMax !== Infinity) {
            finalFit = Math.min(finalFit, clampMax);
        }

        return { finalFit, value: base.effectValue * finalFit };
    }

    /**
     * 评估卡牌针对特定目标的价值（用于选目标场景）
     *
     * 在基础价值上叠加目标价值修饰器（TARGET_RULES + 技能钩子 getTargetModifier）。
     * 与 evaluateCardWithModifiers 并行，独立计算目标增量。
     *
     * @param {Card} card - 使用的卡牌对象
     * @param {Player} player - 使用者（决定走谁的技能 getTargetModifier）
     * @param {Player} target - 目标玩家
     * @param {object} [context] - 评估上下文（含 gameState 等）
     * @returns {number} 卡牌对目标的价值（EVU）
     */
    evaluateCardValueForTarget(card, player, target, context) {
        if (!card || !player || !target) return 0;
        const ctx = this._normalizeContext(context);
        // 注入 owner 到 context（供 collectTargetModifiers 走 owner 的技能钩子）
        const ctxWithOwner = { ...ctx, owner: player };

        // 基础价值（持有者角度，出牌场景）
        const base = this._defaultCardEvaluator.evaluateCardValue(card, player, ctx.gameState);
        const baseFit = base.playFit;

        // 收集目标价值修饰器
        const targetMods = this.collectTargetModifiers(card, target, ctxWithOwner);

        // 同时收集持有者自身的技能/局势/关联度修饰器（保持与 evaluateCardWithModifiers 一致）
        const ownerMods = [
            ...this.collectCardValueModifiers(player, card, ctxWithOwner),
            ...this.collectContextRuleModifiers(player, card, ctxWithOwner),
            ...this.collectSynergyModifiers(player, card, ctxWithOwner)
        ];

        const allMods = [...ownerMods, ...targetMods];
        if (allMods.length === 0) {
            return base.effectValue * baseFit;
        }

        // 目标价值场景固定用 playBonus（选目标是为了出牌）
        let bonus = 0;
        let clampMin = -Infinity;
        let clampMax = Infinity;

        for (const mod of allMods) {
            if (typeof mod.playBonus === 'number') bonus += mod.playBonus;
            if (typeof mod.clampMin === 'number') {
                clampMin = Math.max(clampMin, mod.clampMin);
            }
            if (typeof mod.clampMax === 'number') {
                clampMax = Math.min(clampMax, mod.clampMax);
            }
        }

        let finalFit = baseFit + bonus;
        if (clampMin !== -Infinity) {
            finalFit = Math.max(finalFit, clampMin);
        }
        if (clampMax !== Infinity) {
            finalFit = Math.min(finalFit, clampMax);
        }

        return base.effectValue * finalFit;
    }

    /**
     * 评估卡牌对目标的影响（target 视角，用于 wuxie 决策）
     *
     * 与 evaluateCardValueForTarget 的区别：
     * - evaluateCardValueForTarget：source 视角（source 选 target 是为了自己获利），返回正值
     * - evaluateCardImpactForTarget：target 视角（target 被影响是受益还是受损），带符号
     *   * value > 0：target 受益（buff 效果，如桃园回血）
     *   * value < 0：target 受损（debuff 效果，如杀/南蛮/过河拆桥）
     *
     * 符号转换规则：
     * 1. 基础转换：debuff 卡 → 符号取反；buff 卡 → 符号不变
     * 2. 反转规则修正：若 target_rules 中 invertForTarget 标记命中，再次取反
     *    （如过河拆桥拆友方判定区的乐不思蜀，从 debuff 反转为 buff）
     *
     * 复用基础设施：
     * - 复用 evaluateCardValueForTarget 计算 source 视角价值
     * - 复用 collectTargetModifiers 收集 target_rules（含 invertForTarget 标记）
     * - 复用 card_values.effectType 字段判断 buff/debuff
     *
     * @param {string|object} cardKeyOrCard - 卡牌 key 或卡牌对象
     * @param {Player} target - 被影响的目标
     * @param {object} [context] - 评估上下文（含 evaluator/source/gameState 等）
     * @returns {number} 带符号的影响值（>0 受益，<0 受损）
     */
    evaluateCardImpactForTarget(cardKeyOrCard, target, context) {
        if (!cardKeyOrCard || !target) return 0;
        const card = typeof cardKeyOrCard === 'string'
            ? { key: cardKeyOrCard, name: cardKeyOrCard, type: 'trick' }
            : cardKeyOrCard;
        const ctx = this._normalizeContext(context);
        // evaluator 作为虚拟 source（用于走 source 视角的 evaluateCardValueForTarget）
        const source = ctx.evaluator || ctx.source || ctx.owner || target;

        // 1. 计算 source 视角价值（复用现有方法）
        const sourceView = this.evaluateCardValueForTarget(card, source, target, ctx);
        if (sourceView === 0) return 0;

        // 2. 读取 effectType（buff/debuff）
        const base = this._defaultCardEvaluator.evaluateCardValue(card, null, null);
        const effectType = base.effectType || 'debuff';

        // 3. 基础符号转换：debuff → 取反，buff → 不变
        let targetView = (effectType === 'debuff') ? -sourceView : sourceView;

        // 4. 反转规则修正：检查 target_rules 是否命中 invertForTarget
        const ctxWithOwner = { ...ctx, owner: source };
        const mods = this.collectTargetModifiers(card, target, ctxWithOwner);
        if (mods.some(m => m && m.invertForTarget === true)) {
            targetView = -targetView;
        }

        return targetView;
    }

    /**
     * 评估卡牌对所有目标的影响（通用辅助方法，用于 wuxie AOE 决策）
     *
     * 遍历候选目标列表，对每个目标调用 evaluateCardImpactForTarget，
     * 返回带符号的影响值列表。
     *
     * 适用场景：
     * - wuxie AOE 决策：预先感知所有目标的影响值，选最高价值目标出无懈
     * - 未来扩展：任何需要"卡牌对所有目标影响"的场景
     *
     * @param {string|object} cardKeyOrCard - 卡牌 key 或卡牌对象
     * @param {Player[]} candidateTargets - 候选目标列表
     * @param {object} [context] - 评估上下文
     * @returns {Array<{target: Player, value: number, effectType: string}>} 影响值列表
     */
    evaluateCardImpactForAllTargets(cardKeyOrCard, candidateTargets, context) {
        if (!cardKeyOrCard || !Array.isArray(candidateTargets) || candidateTargets.length === 0) {
            return [];
        }
        const card = typeof cardKeyOrCard === 'string'
            ? { key: cardKeyOrCard, name: cardKeyOrCard, type: 'trick' }
            : cardKeyOrCard;
        const base = this._defaultCardEvaluator.evaluateCardValue(card, null, null);
        const effectType = base.effectType || 'debuff';

        const results = [];
        for (const target of candidateTargets) {
            if (!target || target.isDead) continue;
            const value = this.evaluateCardImpactForTarget(card, target, context);
            results.push({ target, value, effectType });
        }
        return results;
    }

    /**
     * 查找卡牌的前置组合牌
     *
     * 从 CARD_TABLE.prePlayDependencies 读取前置组合声明（prePlay 字段），
     * 在玩家手牌中按 prePlay 数组顺序查找匹配的前置牌。
     *
     * 阈值过滤：前置牌需同时满足
     *   - 适用度（playFit）≥ ENSURE_MEDIUM（至少中等，值得出）
     *   - 留存度（keepFit）< STRONGLY_RECOMMEND（低于建议留存档，不值得留）
     * 不满足则跳过该前置牌，AI 按原顺序执行。
     *
     * 性能优化：playFit 走完整评估（需动态判断能否出杀等），keepFit 用 CARD_TABLE
     * 基础值（前置牌的 keepFit 不受 context_rules 影响）。
     *
     * 排序：按 prePlay 数组顺序返回（表内声明顺序即为优先级，不在代码中重排）。
     *
     * 触发时机：AI 选出价值最高的牌（如杀）后、实际执行前调用。
     * 若返回非空数组，AI 应先出数组中的前置牌（如酒），再出原选中的牌。
     *
     * @param {Player} player - 出牌玩家
     * @param {Card} card - AI 选中的待出卡牌
     * @param {object} options - 可选参数
     *   - enemies: 敌方玩家列表（由 AIBrain 注入，供 context_rules 判断敌友）
     *   - allies: 友方玩家列表（由 AIBrain 注入，供 context_rules 判断敌友）
     *   - gameState: 游戏状态快照（供 context_rules 判断局势）
     * @returns {Array<{card: Card, reason: string}>} 需要先出的前置牌列表，空数组表示无前置
     */
    findPrePlayCards(player, card, options = {}) {
        if (!player || !card) return [];
        const deps = this._defaultCardEvaluator.getPrePlayDependencies(card);
        if (!deps || !Array.isArray(deps.prePlay) || deps.prePlay.length === 0) {
            return [];
        }
        // 阈值：适用度≥中等，留存度<建议留存档（比中档高一档）
        const PLAY_FIT_MIN = CLAMP_PRESETS.ENSURE_MEDIUM;        // 1.5
        const KEEP_FIT_MAX = CLAMP_PRESETS.STRONGLY_RECOMMEND;   // 2.5

        // 构建评估 context（注入 enemies/allies/gameState 供 context_rules 使用）
        const evalContext = {
            scenario: 'self_use',
            enemies: options.enemies,
            allies: options.allies,
            gameState: options.gameState
        };

        // 按 prePlay 数组顺序查找手牌中匹配的牌
        const result = [];
        for (const preKey of deps.prePlay) {
            for (const handCard of player.handCards) {
                const cardKey = handCard.key || handCard.name;
                if (cardKey !== preKey) continue;
                // 评估前置牌的适用度（动态，走完整修饰器收集）
                const playFit = this.evaluateCardFit(handCard, player, evalContext);
                // 留存度用 CARD_TABLE 基础值（性能优化，前置牌 keepFit 不受局势规则影响）
                const baseEntry = this._defaultCardEvaluator.evaluateCardValue(handCard, player, null);
                const keepFit = baseEntry?.keepFit ?? 1.0;
                if (playFit >= PLAY_FIT_MIN && keepFit < KEEP_FIT_MAX) {
                    result.push({ card: handCard, reason: deps.reason || 'pre_play_dependency' });
                }
                break;  // 每个 preKey 只取第一张匹配的牌
            }
        }
        return result;
    }

    /**
     * 评估目标玩家的卡牌价值（用于过河拆桥/顺手牵羊等选对方牌场景）
     *
     * 装备/判定区的牌是展示的，走持有者修饰器（用实际价值 + 技能加成）；
     * 手牌未展示，用默认值计算（不假设知道卡牌内容，不走修饰器）。
     *
     * @param {Card} card - 卡牌对象
     * @param {string} zone - 卡牌所在区域（'hand' / 'equip' / 'judge'）
     * @param {Player} targetOwner - 牌的持有者
     * @param {object} [context] - 评估上下文（见 BaseSkill.getCardValueModifiers 的参数说明）
     * @returns {number} 卡牌价值（EVU）
     */
    evaluateTargetCardValue(card, zone, targetOwner, context) {
        if (!card) return 0;
        // 手牌未展示，用默认值计算（不走修饰器）
        if (zone === 'hand') {
            return this._defaultCardEvaluator.evaluateCardValueHidden(card);
        }
        // 装备/判定区的牌是展示的，走持有者修饰器
        const ctx = context ? { ...context, scenario: context.scenario || 'dismantle_from_target' }
                            : { scenario: 'dismantle_from_target' };
        return this.evaluateCardWithModifiers(card, targetOwner, ctx);
    }

    /**
     * 评估给目标玩家的卡牌价值（用于仁德/节义等给牌场景）
     *
     * 走接收方的技能修饰器。例如：
     * - 给关羽红牌时，武圣会让红牌价值 +1.0
     * - 给司马懿黑牌时，鬼道会让黑牌价值 +0.8
     *
     * @param {Card} card - 卡牌对象
     * @param {Player} target - 接收方（走 target 的技能修饰器）
     * @param {object} [context] - 评估上下文，可含 evaluator（给牌者）、gameState 等
     * @returns {number} 卡牌对目标的价值（EVU）
     */
    evaluateCardForGive(card, target, context) {
        if (!card || !target) return 0;
        const ctx = context ? { ...context, scenario: context.scenario || 'give_to_target', target }
                            : { scenario: 'give_to_target', target };
        return this.evaluateCardWithModifiers(card, target, ctx);
    }

    /**
     * 通用卡牌智能选择 — 核心实现
     *
     * 统一处理卡牌价值排序，支持弃置/获取/给牌/响应等场景：
     * - dismantle（弃置对方牌）：只走持有者（target）的技能修饰器，选价值最高弃置
     * - take（获取对方牌）：同时考虑持有者（target）和获取者（taker）的技能修饰器，取最大价值
     * - self_discard（自己弃牌）：走自己的技能修饰器，选价值最低弃置
     * - give_to_target（给牌）：走接收方的技能修饰器
     * - self_play（自己响应）：走自己的技能修饰器，用于卡牌响应（respond）场景的卡牌选择
     *
     * 未展示的手牌（handHidden=true 或 zone='hand'）用默认值计算，不走修饰器。
     *
     * BaseSkill.pickBestCardsForAction 为薄转发，方便技能类用 this. 调用。
     *
     * @param {Card[]|Array<{card, zone, slot}>} candidates - 候选牌列表
     *        支持两种格式：纯 Card[] 或带元数据的对象数组（自动识别）
     * @param {object} options - 选项
     * @param {Player} [options.target] - 牌的持有者（被拆/被获取方）
     * @param {Player} [options.taker] - 获取者（仅 take 场景需要）
     * @param {string} [options.scenario='dismantle'] - 场景类型（dismantle/take/self_discard/give_to_target/self_play）
     * @param {number} [options.count=1] - 选出数量
     * @param {'high'|'low'} [options.pick='high'] - 选最高还是最低价值
     * @param {boolean} [options.handHidden=false] - 是否未展示手牌（true 则用默认值，不走修饰器）
     * @param {object} [options.context] - 额外评估上下文（evaluator/gameState 等）
     * @returns {Card[]|Array<{card, zone, slot}>} 排序后的卡牌列表（前 N 张，格式与输入一致）
     */
    pickBestCardsForAction(candidates, options = {}) {
        if (!candidates || candidates.length === 0) return [];
        // self_play 场景默认 pick='low'：响应打出时选价值最低的牌打出，保留价值高的手牌
        const defaultPick = options.scenario === 'self_play' ? 'low' : 'high';
        const {
            target = null,
            taker = null,
            scenario = 'dismantle',
            count = 1,
            pick = defaultPick,
            handHidden = false,
            context = null
        } = options;

        const ctx = this._normalizeContext(context);

        // ===== 阵营感知：dismantle/take 场景根据使用者与目标的阵营关系自动切换 pick =====
        // 队友 → pick='low'（选最低价值，避免伤友；配合判定区负面牌价值反转可优先拆除）
        // 敌人 → pick='high'（选最高价值，最大化削弱）
        // 注意：价值反转在 _evaluateCardForAction 内部完成，此处只负责 pick 方向
        let effectivePick = pick;
        if ((scenario === 'dismantle' || scenario === 'take') && target && ctx.evaluator) {
            const aiBrain = this.engine?.aiBrain;
            if (aiBrain && typeof aiBrain.isEnemy === 'function') {
                const isEnemy = aiBrain.isEnemy(ctx.evaluator, target);
                effectivePick = isEnemy ? 'high' : 'low';
            }
        }

        // 检测候选格式：纯 Card[] 或 [{card, zone, ...}]
        const isWrapped = candidates.length > 0 && candidates[0].card;

        const sorted = [...candidates].sort((a, b) => {
            const cardA = isWrapped ? a.card : a;
            const cardB = isWrapped ? b.card : b;
            const zoneA = isWrapped ? a.zone : null;
            const zoneB = isWrapped ? b.zone : null;

            const valueA = this._evaluateCardForAction(cardA, zoneA, target, taker, scenario, handHidden, ctx);
            const valueB = this._evaluateCardForAction(cardB, zoneB, target, taker, scenario, handHidden, ctx);
            return effectivePick === 'high' ? valueB - valueA : valueA - valueB;
        });

        return sorted.slice(0, Math.min(count, sorted.length));
    }

    /**
     * 评估卡牌在动作场景下的价值（内部辅助方法）
     *
     * 价值反转规则（所有场景统一执行，不区分场景）：
     * - 延时类锦囊（isDelayTrick=true）在判定区（zone='judge'）时，价值取负
     * - 语义：乐不思蜀在手牌里=正价值（对使用者有益），在判定区=负价值（对持有者有害）
     * - 配合 pickBestCardsForAction 的阵营感知 pick 切换：
     *   * 拆队友的乐不思蜀：负价值 + pick=low → 选中（优先拆除）
     *   * 拆队友的装备：正价值 + pick=low → 不选（避免伤友）
     *   * 拆敌人的乐不思蜀：负价值 + pick=high → 不选（不帮敌人）
     *   * 拆敌人的装备：正价值 + pick=high → 选中（削弱敌人）
     *
     * @private
     */
    _evaluateCardForAction(card, zone, holder, taker, scenario, handHidden, ctx) {
        let value;

        // 未展示手牌：用默认值，不走修饰器
        if (handHidden || zone === 'hand') {
            value = this._defaultCardEvaluator.evaluateCardValueHidden(card);
        } else if (scenario === 'dismantle' || scenario === 'self_discard' || scenario === 'self_play') {
            // 弃置/自己弃牌/自己响应场景：只走持有者修饰器
            value = this.evaluateCardWithModifiers(card, holder, { ...ctx, scenario });
        } else if (scenario === 'take') {
            // 获取场景：走持有者 + 获取者修饰器，取最大值
            // （持有者角度 = 拆掉对方的收益；获取者角度 = 拿到手的收益）
            const valueFromHolder = this.evaluateCardWithModifiers(card, holder, { ...ctx, scenario: 'dismantle_from_target', target: holder });
            const valueFromTaker = taker
                ? this.evaluateCardWithModifiers(card, taker, { ...ctx, scenario: 'self_use', target: taker })
                : (() => {
                    // 兜底：无 taker 时用基础维度按出牌场景计算
                    const base = this._defaultCardEvaluator.evaluateCardValue(card, holder, ctx.gameState);
                    return base.effectValue * base.playFit;
                })();
            value = Math.max(valueFromHolder, valueFromTaker);
        } else if (scenario === 'give_to_target') {
            // 给牌场景：走接收方修饰器
            value = this.evaluateCardForGive(card, holder, ctx);
        } else {
            // 默认：走持有者修饰器
            value = this.evaluateCardWithModifiers(card, holder, ctx);
        }

        // 价值反转：所有场景统一执行，不区分场景
        // 延时类锦囊在判定区时价值取负（正→负）
        return this._maybeInvertDelayTrickValue(value, card, zone);
    }

    /**
     * 延时类锦囊在判定区时价值反转（正→负）
     * 复用 card_values.js 的 isDelayTrick 标记字段，不硬编码卡牌清单
     * @private
     */
    _maybeInvertDelayTrickValue(value, card, zone) {
        if (zone !== 'judge' || !card) return value;
        const base = this._defaultCardEvaluator.evaluateCardValue(card, null, null);
        if (base.isDelayTrick) {
            return -value;
        }
        return value;
    }

    /**
     * 规范化 context（兼容旧式 gameState 参数）
     * 若传入的是 gameState（无 scenario/phase/target 等字段），包装为 { gameState }
     * @private
     */
    _normalizeContext(context) {
        if (!context) return {};
        if (context.scenario || context.phase || context.target || context.gameState
            || context.evaluator || context.existingCards) {
            return context;
        }
        return { gameState: context };
    }

    // ==================== 生命周期路由 ====================

    /**
     * 回合开始时调用所有相关技能
     */
    onTurnStart(player) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return;
        for (const instance of instanceMap.values()) {
            try {
                instance.onTurnStart(player);
            } catch (e) {
                console.error(`[SkillRegistry] ${instance.id}.onTurnStart failed:`, e);
            }
        }
    }

    /**
     * 回合结束时调用所有相关技能
     */
    onTurnEnd(player) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return;
        for (const instance of instanceMap.values()) {
            try {
                instance.onTurnEnd(player);
            } catch (e) {
                console.error(`[SkillRegistry] ${instance.id}.onTurnEnd failed:`, e);
            }
        }
    }

    /**
     * 阶段开始时调用
     */
    onPhaseBegin(player, phase) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return;
        for (const instance of instanceMap.values()) {
            try {
                instance.onPhaseBegin(player, phase);
            } catch (e) {
                console.error(`[SkillRegistry] ${instance.id}.onPhaseBegin failed:`, e);
            }
        }
    }

    /**
     * 阶段结束时调用
     */
    onPhaseEnd(player, phase) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return;
        for (const instance of instanceMap.values()) {
            try {
                instance.onPhaseEnd(player, phase);
            } catch (e) {
                console.error(`[SkillRegistry] ${instance.id}.onPhaseEnd failed:`, e);
            }
        }
    }

    // ==================== 通用查询 ====================

    has(skillId) {
        return this._metaCache.has(skillId);
    }

    get(skillId) {
        return this._metaCache.get(skillId) || null;
    }

    getPlayerSkill(player, skillId) {
        const instanceMap = this._playerSkills.get(player.id);
        return instanceMap?.get(skillId) || null;
    }

    hasPlayerSkill(player, skillId) {
        const instanceMap = this._playerSkills.get(player.id);
        return instanceMap?.has(skillId) || false;
    }

    /**
     * 获取玩家所有技能实例
     */
    getPlayerSkills(player) {
        return Array.from(this._playerSkills.get(player.id)?.values() || []);
    }

    /**
     * 按来源查询技能
     */
    getSkillsBySource(player, source) {
        return this.getPlayerSkills(player).filter(s => s.source === source);
    }

    /**
     * 按类型查询技能
     */
    getSkillsByType(player, type) {
        return this.getPlayerSkills(player).filter(s => s.type === type);
    }

    // ==================== 属性伤害传导评估（公共基础设施） ====================

    /**
     * 属性伤害铁索连环传导评估入口
     *
     * 新增（2026-07-15）：提取为公共基础设施，供焚城等属性伤害技能的 customEvaluate 调用。
     * 后续新增属性伤害技能时，直接调用此接口即可完成传导评估，无需重复实现。
     * 评估逻辑定义在 shared/chain_damage_evaluator.js（双端共享）。
     *
     * @param {object} params - 评估参数（详见 chain_damage_evaluator.js 的 evaluateElementalChainImpact）
     * @returns {object} 评估结果 { shouldAbort, allyChained, enemyChained, chainNetValue }
     */
    evaluateElementalChainImpact(params) {
        return CHAIN_DAMAGE_EVALUATOR.evaluateElementalChainImpact(params);
    }

    /**
     * 获取防具修正后的实际属性伤害值
     */
    getEffectiveElementalDamage(target, baseDamage, damageType) {
        return CHAIN_DAMAGE_EVALUATOR.getEffectiveElementalDamage(target, baseDamage, damageType);
    }

    /**
     * 统计场上横置角色按阵营分布
     */
    countChainedBySide(source, players, isEnemyFn) {
        return CHAIN_DAMAGE_EVALUATOR.countChainedBySide(source, players, isEnemyFn);
    }

    /**
     * 判断是否应因铁索连环传导风险而中止发动
     */
    shouldAbortByChainRisk(source, players, isEnemyFn, minEnemyAdvantage) {
        return CHAIN_DAMAGE_EVALUATOR.shouldAbortByChainRisk(source, players, isEnemyFn, minEnemyAdvantage);
    }

    /**
     * 计算属性伤害通过铁索连环传导的净收益
     */
    evaluateChainDamageNetValue(params) {
        return CHAIN_DAMAGE_EVALUATOR.evaluateChainDamageNetValue(params);
    }

    /**
     * P3.5 整合：主动技查询
     *
     * 出牌阶段弹窗用。返回该玩家可主动发动的技能列表（带技能元数据 + 转换信息）。
     *
     * 主动技判定：type ∈ {NORMAL, LIMITED} 且 behavior=ACTIVE（玩家选择发动）
     * 与原 SkillExecutor.getActiveSkills 等价：原条件是 trigger='phaseUse' || type='active'。
     * 当前类化设计下：trigger 已统一到 triggers[]，type/behavior 才是稳定标识。
     * 限定技（LIMITED）也是出牌阶段可主动发动的，只是只能用一次（canUseSkill 会拦截已用的）。
     *
     * @param {object} player
     * @returns {Array<{id, name, type, behavior}>}
     */
    getActiveSkills(player) {
        if (!player) return [];
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return [];
        const result = [];
        for (const [skillId, instance] of instanceMap.entries()) {
            // 第 37 批修复：包含 LORD 类型（共享挂载的主公技可被同势力角色主动发动）
            const isActivatableType = instance.type === SKILL_TYPES.NORMAL
                || instance.type === SKILL_TYPES.LIMITED
                || instance.type === SKILL_TYPES.LORD;
            if (isActivatableType && instance.behavior === SKILL_BEHAVIORS.ACTIVE) {
                // 只返回注册了 onActivateSkill 时点的技能（可在出牌阶段主动发动）
                // trigger-only 技能（如闭月/集智/反馈等）只在特定时点触发，不应在出牌阶段主动发动
                if (!instance.triggers.includes('onActivateSkill')) continue;
                result.push({
                    id: skillId,
                    name: instance.meta.name || skillId,
                    type: instance.type,
                    behavior: instance.behavior
                });
            }
        }
        return result;
    }

    /**
     * P3.5 整合：转换技查询
     *
     * AI 决策时用。返回该玩家所有卡牌转换技能（convertTo 信息）。
     *
     * 优先级：
     * 1. 类内实现（isConvert=true 的技能） → getConvertTo() / getConvertibleCards() 接口
     * 2. 元数据级（meta.isConvert=true） → meta.convertTo / meta.convertFilter
     * 3. 无 isConvert → 不返回
     *
     * 返回值统一为 { skillId, convertTo, convertFilter, convertibleCount? }
     * 兼容原 SkillExecutor.getConvertSkills 的 [{ skillId, convertTo, filter }] 格式。
     *
     * @param {object} player
     * @returns {Array}
     */
    getConvertSkills(player) {
        if (!player) return [];
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return [];
        const result = [];
        for (const [skillId, instance] of instanceMap.entries()) {
            // 1) 类内实现：isConvert getter / canConvert
            if (typeof instance.isConvert !== 'undefined' && instance.isConvert) {
                let convertTo = null;
                if (typeof instance.getConvertTo === 'function') {
                    const c = instance.getConvertTo();
                    if (typeof c === 'string') convertTo = c;
                    else if (c && c.convertTo) convertTo = c.convertTo;
                }
                let convertFilter = null;
                // 类内 filter 可能在 meta 或实例属性
                if (instance.meta && instance.meta.convertFilter) {
                    convertFilter = instance.meta.convertFilter;
                }
                let convertibleCount = null;
                if (typeof instance.getConvertibleCards === 'function') {
                    try {
                        convertibleCount = instance.getConvertibleCards(player).length;
                    } catch (e) {
                        // 忽略（部分技能 require 玩家手牌状态完整）
                    }
                }
                if (convertTo) {
                    result.push({
                        skillId,
                        convertTo,
                        filter: convertFilter,
                        convertibleCount
                    });
                }
            }
            // 2) 元数据级（仅 isConvert=true 标志，无类方法）
            else if (instance.meta && instance.meta.isConvert) {
                result.push({
                    skillId,
                    convertTo: instance.meta.convertTo || null,
                    filter: instance.meta.convertFilter || null
                });
            }
        }
        return result;
    }

    /**
     * 获取玩家所有可用的杀牌（含转换牌）— 数据驱动，不硬编码技能 ID
     *
     * 用于"需要打出/使用杀"的场景（青龙偃月刀续杀、借刀杀人等），
     * 与客户端 getAvailableConverts('sha', player) + SKILL_CONVERT_MAP.sha 对应。
     *
     * 实现：遍历所有 isConvert=true 的技能实例，对每个技能的候选牌
     * 用 getConvertTo(card) 检查能否转成 'sha'，能转的加入结果。
     *
     * @param {object} player
     * @returns {Array<{card: Card, convertedBy: string|null}>}
     *   - convertedBy=null 表示真杀（含火杀/雷杀/冰杀变种）
     *   - convertedBy=<skillId> 表示转换杀（龙胆闪→杀、武圣红牌→杀等）
     */
    getAvailableShaCards(player) {
        if (!player) return [];
        const result = [];

        // 1. 真杀 + 杀变种
        for (const c of (player.handCards || [])) {
            if (SHA_KEYS.includes(c.key)) {
                result.push({ card: c, convertedBy: null });
            }
        }

        // 2. 转换技：遍历所有 isConvert=true 的技能
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return result;

        for (const [skillId, instance] of instanceMap.entries()) {
            if (!instance.isConvert) continue;
            if (typeof instance.getConvertibleCards !== 'function') continue;

            // 先用 getConvertTo() 不带参数判断"该技能是否固定转 sha"
            // - WushengSkill/ZhangbaSkill：固定返回 'sha'
            // - LongdanSkill：返回 null（双向转换，需带参数判断）
            let fixedConvertTo = null;
            try {
                fixedConvertTo = typeof instance.getConvertTo === 'function'
                    ? instance.getConvertTo()
                    : null;
            } catch (e) {
                // 某些技能 getConvertTo 可能要求参数，try-catch 兜底
                fixedConvertTo = null;
            }

            // 判断是否为合牌技：getConvertibleGroups 返回的组长 > 1
            let isCombine = false;
            try {
                const groups = typeof instance.getConvertibleGroups === 'function'
                    ? instance.getConvertibleGroups(player)
                    : [];
                if (groups.length > 0 && groups[0].length > 1) {
                    isCombine = true;
                }
            } catch (e) {
                // ignore
            }

            // 该技能能转 sha 的两种情况：
            // 1. fixedConvertTo === 'sha'（固定转 sha）
            // 2. fixedConvertTo === null（双向转换技），需遍历候选牌用 getConvertTo(c) 判断
            const convertsToSha = (fixedConvertTo === 'sha') || (fixedConvertTo === null);
            if (!convertsToSha) continue;

            // 检查是否有可转化的源牌（用新接口 canConvertCards，兼容单卡和合牌）
            let canConvert = false;
            try {
                canConvert = typeof instance.canConvertCards === 'function'
                    ? instance.canConvertCards(player)
                    : instance.getConvertibleCards(player).length > 0;
            } catch (e) {
                continue;
            }
            if (!canConvert) continue;

            if (isCombine && fixedConvertTo === 'sha') {
                // 合牌技（固定转 sha）：返回特殊合牌项（card=null，标记 isCombine）
                // 调用方识别 isCombine 后切换为"选 2 张牌"模式
                result.push({ card: null, convertedBy: skillId, isCombine: true });
            } else {
                // 单卡转换技：遍历候选牌逐个加入
                let convertibleCards = [];
                try {
                    convertibleCards = instance.getConvertibleCards(player);
                } catch (e) {
                    continue;
                }
                for (const c of convertibleCards) {
                    // 对双向转换技（fixedConvertTo === null），需用 getConvertTo(c) 判断该牌是否转 sha
                    let cardConvertTo = fixedConvertTo;
                    if (fixedConvertTo === null) {
                        try {
                            cardConvertTo = instance.getConvertTo(c);
                        } catch (e) {
                            cardConvertTo = null;
                        }
                    }
                    if (cardConvertTo !== 'sha') continue;
                    // 去重：避免同一张牌被多个技能重复加入
                    if (!result.find(x => x.card && x.card.id === c.id)) {
                        result.push({ card: c, convertedBy: skillId });
                    }
                }
            }
        }

        return result;
    }

    /**
     * 获取玩家所有可用的闪牌（含转换牌）— 数据驱动，不硬编码技能 ID
     *
     * 与 getAvailableShaCards 对称，用于"需要打出/使用闪"的场景（杀响应等），
     * 与客户端 getAvailableConverts('shan', player) + SKILL_CONVERT_MAP.shan 对应。
     *
     * @param {object} player
     * @returns {Array<{card: Card, convertedBy: string|null}>}
     *   - convertedBy=null 表示真闪
     *   - convertedBy=<skillId> 表示转换闪（龙胆杀→闪）
     */
    getAvailableShanCards(player) {
        if (!player) return [];
        const result = [];

        // 1. 真闪
        for (const c of (player.handCards || [])) {
            if (c.key === 'shan') {
                result.push({ card: c, convertedBy: null });
            }
        }

        // 2. 转换技：遍历所有 isConvert=true 的技能
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return result;

        for (const [skillId, instance] of instanceMap.entries()) {
            if (!instance.isConvert) continue;
            if (typeof instance.getConvertibleCards !== 'function') continue;

            let convertibleCards = [];
            try {
                convertibleCards = instance.getConvertibleCards(player);
            } catch (e) {
                continue;
            }

            for (const c of convertibleCards) {
                const convertTo = typeof instance.getConvertTo === 'function'
                    ? instance.getConvertTo(c)
                    : null;
                if (convertTo === 'shan') {
                    if (!result.find(x => x.card.id === c.id)) {
                        result.push({ card: c, convertedBy: skillId });
                    }
                }
            }
        }

        return result;
    }

    /**
     * 获取玩家所有可用的桃牌（含转换牌）— 数据驱动，不硬编码技能 ID
     *
     * 与 getAvailableShaCards 对称，用于"需要打出/使用桃"的场景（濒死求桃等），
     * 与客户端 getAvailableConverts('tao', player) + SKILL_CONVERT_MAP.tao 对应。
     *
     * @param {object} player
     * @param {object} [context] - 上下文（如 dyingPlayerId 用于急救友方判断）
     * @returns {Array<{card: Card, convertedBy: string|null, useAs?: string}>}
     *   - convertedBy=null 表示真桃
     *   - convertedBy=<skillId> 表示转换桃（急救红牌→桃）
     *   - useAs 表示转换后的使用类型（如 'tao'）
     */
    getAvailableTaoCards(player, context = {}) {
        if (!player) return [];
        const result = [];

        // 1. 真桃
        for (const c of (player.handCards || [])) {
            if (c.key === 'tao') {
                result.push({ card: c, convertedBy: null });
            }
        }

        // 2. 转换技：遍历所有 isConvert=true 的技能
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return result;

        for (const [skillId, instance] of instanceMap.entries()) {
            if (!instance.isConvert) continue;
            if (typeof instance.getConvertibleCards !== 'function') continue;

            let convertibleCards = [];
            try {
                convertibleCards = instance.getConvertibleCards(player);
            } catch (e) {
                continue;
            }

            for (const c of convertibleCards) {
                const convertTo = typeof instance.getConvertTo === 'function'
                    ? instance.getConvertTo(c)
                    : null;
                if (convertTo === 'tao') {
                    if (!result.find(x => x.card.id === c.id)) {
                        result.push({ card: c, convertedBy: skillId, useAs: 'tao' });
                    }
                }
            }
        }

        return result;
    }

    /**
     * 获取所有已注册的技能 ID
     */
    getAllRegisteredIds() {
        return Array.from(this._metaCache.keys());
    }

    /**
     * 清空（游戏重置时）
     */
    clear() {
        this._classRegistry.clear();
        this._metaCache.clear();
        this._playerSkills.clear();
        this._timingIndex.clear();
    }
}
