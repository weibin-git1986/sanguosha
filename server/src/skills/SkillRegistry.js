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
 * - 主公技仅主公/忠臣生效（isLordSkillActive 检查）
 * - 觉醒技觉醒前/后是两个不同方法（按 isAwakened 路由）
 * - 限定技受 canUse 检查
 */

import {
    BaseSkill,
    SKILL_SOURCES,
    SKILL_TYPES,
    SKILL_BEHAVIORS,
    createSkillByType
} from './BaseSkill.js';

// ===== v4: 加载 shared 元数据用于自动合并 AI 权重字段 =====
// shared 文件是 IIFE 格式（window/module.exports），需用 vm 隔离加载
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import vm from 'vm';

const __skillRegFilename = fileURLToPath(import.meta.url);
const __skillRegDirname = dirname(__skillRegFilename);

function __loadSharedData(relativePath) {
    const filePath = join(__skillRegDirname, relativePath);
    const content = readFileSync(filePath, 'utf-8');
    const sandbox = Object.create(null);
    // shared 文件是 IIFE 格式，导出走 `window.xxx = xxx` 或 `module.exports` 分支
    // 在 sandbox 中预设 window = sandbox，让 window.xxx 赋值生效到 sandbox
    // （Node.js 环境无 window 全局，不预设会抛 ReferenceError）
    sandbox.window = sandbox;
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
// shared/skills.js 在 window 分支下把数据挂到 window.SharedSkills（嵌套对象），
// shared/action_weights.js 在 window 分支下把各常量直接挂到 window.xxx，
// 因此需兼容两种结构：优先取顶层，否则从 SharedSkills 嵌套对象取
const SHARED_SKILL_DATABASE = __sharedSkillsData.SKILL_DATABASE
    || __sharedSkillsData.SharedSkills?.SKILL_DATABASE
    || {};
const SHARED_SKILL_BASE_VALUES = __sharedActionWeights.SKILL_BASE_VALUES
    || __sharedActionWeights.ACTION_WEIGHT_CONFIG?.SKILL_BASE_VALUES
    || {};

/**
 * 合并 AI 权重字段：从 shared/skills.js 补充 effectCategory/riskLevel/priority/identityMultipliers，
 * 从 shared/action_weights.js 取 baseValue（新尺度 0~10 EVU）。
 * 技能类自带 META 的字段优先级更高（可覆盖）。
 */
function mergeAiWeightFields(meta) {
    const sharedMeta = SHARED_SKILL_DATABASE[meta.id] || {};
    const baseValueFromTable = SHARED_SKILL_BASE_VALUES[meta.id];

    return {
        ...meta,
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
                // 未注册的技能 ID（可能在新设计之前已存在的旧技能）
                continue;
            }
            const instance = this._createInstance(meta);
            if (instance) {
                instanceMap.set(skillId, instance);
                // 同步到 player.skillInstances（双向引用）
                if (!player.skillInstances) {
                    player.skillInstances = new Map();
                }
                player.skillInstances.set(skillId, instance);
                // 调用生命周期钩子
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
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return [];
        const methodName = this._timingToMethodName(timing);
        const results = [];

        // P26 官方规则对齐（2026-06-13）：
        // 同一时点、同一角色下多技能触发时，按来源类型排序：战法 > 武将技能 > 装备技能
        // 1. 先收集所有监听该 timing 的 skill 实例
        // 2. 按 source 优先级排序（FORMATION > HERO > EQUIPMENT > 其他）
        // 3. 按排序后顺序调用
        // 同一 source 类型内保留原始注册顺序（与官方规则"同来源由该角色自己决定"对齐）
        const candidates = [];
        for (const [skillId, instance] of instanceMap.entries()) {
            if (typeof instance[methodName] !== 'function') continue;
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
                return player.handCards.length >= 2 && this.engine.getAlivePlayers().some(p => p.id !== player.id && p.hp < p.maxHp && p.gender === 'male');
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
            if (typeof instance.canUseSha === 'function' && !instance.canUseSha(player, target, ctx)) {
                return false;
            }
        }
        return true;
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
     */
    canBeTargetedByCard(player, cardKey, card, ctx) {
        const instanceMap = this._playerSkills.get(player.id);
        if (!instanceMap) return true;
        for (const instance of instanceMap.values()) {
            if (instance.source === SKILL_SOURCES.EQUIPMENT) {
                if (typeof instance.isEquipped === 'function' && !instance.isEquipped(player)) continue;
            }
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
                if (typeof instance.canRescueWithTao === 'function' &&
                    !instance.canRescueWithTao(player, dyingPlayer, ctx)) {
                    return false;
                }
            }
        }
        return true;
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
     * 调用方：BaseSkill.evaluateCardValueWithModifiers
     *
     * @param {Player} player - 持有者（决定走谁的技能修饰器）
     * @param {Card} card - 卡牌对象
     * @param {object} [context] - 评估上下文（见 BaseSkill.getCardValueModifiers 的参数说明）
     * @returns {Array<{type: 'add'|'multiply', value: number, reason: string}>} 修饰器列表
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
     * 评估卡牌价值（带技能/环境修饰器）— 核心实现
     *
     * 流程：
     * 1. 用默认评估器获取基础价值（BaseSkill.evaluateCardValue 分值表）
     * 2. 收集玩家所有技能的修饰器（collectCardValueModifiers）
     * 3. 按顺序应用修饰器（先 add 后 multiply）
     *
     * BaseSkill.evaluateCardValueWithModifiers 为薄转发，方便技能类用 this. 调用。
     *
     * @param {Card} card - 卡牌对象
     * @param {Player} player - 持有者（走该玩家的技能修饰器）
     * @param {object} [context] - 评估上下文（见 BaseSkill.getCardValueModifiers 的参数说明）
     * @returns {number} 最终卡牌价值（EVU）
     */
    evaluateCardWithModifiers(card, player, context) {
        if (!card || !player) return 0;
        const ctx = this._normalizeContext(context);
        const baseValue = this._defaultCardEvaluator.evaluateCardValue(card, player, ctx.gameState);

        const modifiers = this.collectCardValueModifiers(player, card, ctx);
        if (!modifiers || modifiers.length === 0) {
            return baseValue;
        }

        // 按类型分组应用：先所有 add，再所有 multiply
        let value = baseValue;
        for (const mod of modifiers) {
            if (mod.type === 'add') value += mod.value;
        }
        for (const mod of modifiers) {
            if (mod.type === 'multiply') value *= mod.value;
        }
        return value;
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
    evaluateCardForTarget(card, target, context) {
        if (!card || !target) return 0;
        const ctx = context ? { ...context, scenario: context.scenario || 'give_to_target', target }
                            : { scenario: 'give_to_target', target };
        return this.evaluateCardWithModifiers(card, target, ctx);
    }

    /**
     * 通用卡牌智能选择 — 核心实现
     *
     * 统一处理卡牌价值排序，支持弃置/获取/给牌等场景：
     * - dismantle（弃置对方牌）：只走持有者（target）的技能修饰器，选价值最高弃置
     * - take（获取对方牌）：同时考虑持有者（target）和获取者（taker）的技能修饰器，取最大价值
     * - self_discard（自己弃牌）：走自己的技能修饰器，选价值最低弃置
     * - give_to_target（给牌）：走接收方的技能修饰器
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
     * @param {string} [options.scenario='dismantle'] - 场景类型（dismantle/take/self_discard/give_to_target）
     * @param {number} [options.count=1] - 选出数量
     * @param {'high'|'low'} [options.pick='high'] - 选最高还是最低价值
     * @param {boolean} [options.handHidden=false] - 是否未展示手牌（true 则用默认值，不走修饰器）
     * @param {object} [options.context] - 额外评估上下文（evaluator/gameState 等）
     * @returns {Card[]|Array<{card, zone, slot}>} 排序后的卡牌列表（前 N 张，格式与输入一致）
     */
    pickBestCardsForAction(candidates, options = {}) {
        if (!candidates || candidates.length === 0) return [];
        const {
            target = null,
            taker = null,
            scenario = 'dismantle',
            count = 1,
            pick = 'high',
            handHidden = false,
            context = null
        } = options;

        const ctx = this._normalizeContext(context);

        // 检测候选格式：纯 Card[] 或 [{card, zone, ...}]
        const isWrapped = candidates.length > 0 && candidates[0].card;

        const sorted = [...candidates].sort((a, b) => {
            const cardA = isWrapped ? a.card : a;
            const cardB = isWrapped ? b.card : b;
            const zoneA = isWrapped ? a.zone : null;
            const zoneB = isWrapped ? b.zone : null;

            const valueA = this._evaluateCardForAction(cardA, zoneA, target, taker, scenario, handHidden, ctx);
            const valueB = this._evaluateCardForAction(cardB, zoneB, target, taker, scenario, handHidden, ctx);
            return pick === 'high' ? valueB - valueA : valueA - valueB;
        });

        return sorted.slice(0, Math.min(count, sorted.length));
    }

    /**
     * 评估卡牌在动作场景下的价值（内部辅助方法）
     * @private
     */
    _evaluateCardForAction(card, zone, holder, taker, scenario, handHidden, ctx) {
        // 未展示手牌：用默认值，不走修饰器
        if (handHidden || zone === 'hand') {
            return this._defaultCardEvaluator.evaluateCardValueHidden(card);
        }

        // 弃置/自己弃牌场景：只走持有者修饰器
        if (scenario === 'dismantle' || scenario === 'self_discard') {
            return this.evaluateCardWithModifiers(card, holder, { ...ctx, scenario });
        }

        // 获取场景：走持有者 + 获取者修饰器，取最大值
        // （持有者角度 = 拆掉对方的收益；获取者角度 = 拿到手的收益）
        if (scenario === 'take') {
            const valueFromHolder = this.evaluateCardWithModifiers(card, holder, { ...ctx, scenario: 'dismantle_from_target', target: holder });
            const valueFromTaker = taker
                ? this.evaluateCardWithModifiers(card, taker, { ...ctx, scenario: 'self_use', target: taker })
                : this._defaultCardEvaluator.evaluateCardValue(card, holder, ctx.gameState);
            return Math.max(valueFromHolder, valueFromTaker);
        }

        // 给牌场景：走接收方修饰器
        if (scenario === 'give_to_target') {
            return this.evaluateCardForTarget(card, holder, ctx);
        }

        // 默认：走持有者修饰器
        return this.evaluateCardWithModifiers(card, holder, ctx);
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
            const isActivatableType = instance.type === SKILL_TYPES.NORMAL
                || instance.type === SKILL_TYPES.LIMITED;
            if (isActivatableType && instance.behavior === SKILL_BEHAVIORS.ACTIVE) {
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
        const shaKeys = ['sha', 'huosha', 'leisha', 'bing_sha'];

        // 1. 真杀 + 杀变种
        for (const c of (player.handCards || [])) {
            if (shaKeys.includes(c.key)) {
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
