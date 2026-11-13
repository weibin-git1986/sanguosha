/**
 * BaseSkill - 技能基类（方案 E：技能类化）
 *
 * 设计目标：
 * 1. 统一所有技能（武将/装备/标记/阵法/延时锦囊）的实现接口
 * 2. 技能可注册到多个时点（多 trigger）
 * 3. 技能自管数据生命周期（markers 嵌套 + 内部 Map）
 * 4. 技能自带 AI 决策（aiShouldActivate / aiSelectTarget / aiSelectCard）
 * 5. 技能自包含跨系统效果（getDamageBonus / getDamageReduction / canUseSha 等）
 *
 * 边界规则（参考 project_memory）：
 * - 简单 boolean/string/number → player.markers.技能名 = { field: value }（嵌套）
 * - 复杂 per-target/per-key Map → 技能类内部 this.xxx: Map<playerId, Map<targetId, X>>
 * - 跨玩家共享 Set → 保留在 GameEngine 顶层（如 shaCount/jiuUsedPlayers 等通用设施）
 *
 * 时点机制：
 * - 子类声明 triggers = ['canRespondShan', 'afterDamage', ...]
 * - 对应方法签名：onCanRespondShan(ctx) / onAfterDamage(ctx) / ...
 * - 不需要实现的方法直接省略（基类默认 no-op）
 *
 * 调用入口（GameEngine.triggerTiming 流程）：
 * 1. skillRegistry.getActiveSkills(timing) 取出所有注册到该时点的技能实例
 * 2. 对每个玩家，遍历该玩家的 skillInstances
 * 3. 若技能包含对应时点的方法，则调用
 */

// ===== 加载 shared/card_values.js（卡牌维度配置表，IIFE 格式）=====
import { readFileSync as __readFileSync } from 'fs';
import { fileURLToPath as __fileURLToPath } from 'url';
import { dirname as __dirname, join as __join } from 'path';
import vm from 'vm';

const __bsFilename = __fileURLToPath(import.meta.url);
const __bsDirname = __dirname(__bsFilename);

function __loadCardValuesData(relativePath) {
    const filePath = __join(__bsDirname, relativePath);
    const content = __readFileSync(filePath, 'utf-8');
    const sandbox = Object.create(null);
    sandbox.window = sandbox;
    const context = vm.createContext(sandbox);
    vm.runInContext(content, context, {
        filename: filePath,
        timeout: 1000,
        displayErrors: true
    });
    return sandbox;
}

const __sharedCardValues = __loadCardValuesData('../../../shared/card_values.js');
const CARD_TABLE = __sharedCardValues.CARD_TABLE || {};
const CLAMP_PRESETS = __sharedCardValues.CLAMP_PRESETS || {};
// 导出 CLAMP_PRESETS 供 SkillRegistry 等模块使用（前置组合查找的阈值判断等）
export { CLAMP_PRESETS };

// ===== 加载 shared/card_keys.js（卡牌 key 常量，IIFE 格式）=====
// 统一"杀"合集定义，避免 86+ 处硬编码 ['sha', 'huosha', 'leisha', 'bing_sha']
// 统一"锦囊"合集定义，避免在 WeimuSkill/QicaiSkill 等多处硬编码锦囊 key 清单
const __sharedCardKeys = __loadCardValuesData('../../../shared/card_keys.js');
const SHA_KEYS = Object.freeze(__sharedCardKeys.SHA_KEYS || ['sha', 'huosha', 'leisha', 'bing_sha']);
const SHA_KEYS_SET = __sharedCardKeys.SHA_KEYS_SET || new Set(SHA_KEYS);
const isShaCard = __sharedCardKeys.isShaCard || function (card) {
    if (!card) return false;
    const key = typeof card === 'string' ? card : card.key;
    return SHA_KEYS_SET.has(key);
};
// 锦囊牌合集（普通锦囊 + 延时锦囊，共 15 种）— 修复 Bug 2 时提取到 shared 层
const TRICK_KEYS = Object.freeze(__sharedCardKeys.TRICK_KEYS || []);
const TRICK_KEYS_SET = __sharedCardKeys.TRICK_KEYS_SET || new Set(TRICK_KEYS);
const isTrickCard = __sharedCardKeys.isTrickCard || function (card, cardKey) {
    if (card?.type === 'trick' || card?.type === 'delayTrick') return true;
    const key = cardKey || (card && card.key);
    return key ? TRICK_KEYS_SET.has(key) : false;
};
// 红色牌判断（红桃/方块）— 修复 Bug 11 时提取到 shared 层
// 供 DeathSystem（canSave 红色牌前置过滤）和 JijiuSkill（canConvert 转换条件）共用
// P0-2 修复（2026-07-22）：兜底实现也移除 card.color 检查，只按花色判断（与 shared 层一致）
const RED_SUITS = __sharedCardKeys.RED_SUITS || new Set(['heart', 'diamond']);
const isRedCard = __sharedCardKeys.isRedCard || function (card) {
    if (!card) return false;
    const suit = typeof card.suit === 'object' ? card.suit?.name : card.suit;
    return RED_SUITS.has(suit);
};
// 导出供所有服务端模块复用（禁止再硬编码杀/锦囊清单/红色花色判断）
export { SHA_KEYS, SHA_KEYS_SET, isShaCard, TRICK_KEYS, TRICK_KEYS_SET, isTrickCard, RED_SUITS, isRedCard };

// ===== 加载 shared/card_flow_reasons.js（卡牌流转 reason 分类，IIFE 格式）=====
// 统一"弃置"vs"使用/转化"的 reason 语义判断，供落英等"弃置触发"类技能复用
const __sharedCardFlowReasons = __loadCardValuesData('../../../shared/card_flow_reasons.js');
const isDiscardReason = __sharedCardFlowReasons.isDiscardReason || function (reason) {
    // 兜底实现：无 reason 视为弃置
    if (!reason) return true;
    // 兜底白名单（与 shared/card_flow_reasons.js 保持一致）
    return ['discard', 'phase', 'phase_timeout', 'judge', 'death', 'niepan', 'fangzhu', 'kurou', 'zhiheng', 'jieyin'].includes(reason);
};
// 导出供落英等"弃置触发"类技能复用
export { isDiscardReason };

/**
 * 有距离限制的卡牌 key 清单（供马术等距离修正技能判断是否需要亮将）
 * 规则：
 *   - 杀（含属性杀）：必须在攻击范围内
 *   - 顺手牵羊：距离必须为 1
 *   - 兵粮寸断：距离必须为 1
 *   - 过河拆桥：无距离限制（不在此清单）
 */
const DISTANCE_LIMITED_CARDS = Object.freeze([...SHA_KEYS, 'shunshou', 'bingliang']);
export { DISTANCE_LIMITED_CARDS };

export const SKILL_SOURCES = Object.freeze({
    HERO: 'hero',                    // 武将技能
    EQUIPMENT: 'equipment',          // 装备技能（武器/防具/坐骑）
    FORMATION: 'formation',          // 阵法技能（未来扩展）
    DELAYED_TRICK: 'delayed_trick',  // 延时锦囊技能（未来扩展）
    MARK: 'mark',                    // 标记牌技能（未来扩展）
    OTHER: 'other'                   // 其他
});

export const SKILL_TYPES = Object.freeze({
    NORMAL: 'active',                // 普通技（主动/被动，区分靠 behavior）
    LOCKED: 'locked',                // 锁定技
    LORD: 'lord',                    // 主公技
    LIMITED: 'limited',              // 限定技
    AWAKENING: 'awakening',          // 觉醒技
    DELAYED_TRICK: 'delayed_trick'   // 延时锦囊技
});

/**
 * 技能行为（用于区分普通技中的主动 vs 被动）
 */
export const SKILL_BEHAVIORS = Object.freeze({
    ACTIVE: 'active',                // 主动技（玩家选择发动）
    PASSIVE: 'passive',              // 被动技（满足条件时自动触发）
    TRIGGER: 'trigger'               // 触发技（满足条件时玩家选择是否触发）
});

/**
 * 技能共享范围（第 37 批新增）
 * 声明技能是否可以挂载到非拥有者的其他玩家身上
 * 例如：黄天（张角主公技）需要其他群势力角色可主动发动
 *
 * 通用机制：技能在元数据中声明 shareScope，加载时自动共享挂载到目标玩家
 */
export const SHARE_SCOPES = Object.freeze({
    NONE: null,                    // 不共享（默认，仅技能拥有者可用）
    SAME_FACTION: 'same_faction',  // 与技能拥有者同势力的其他角色
    SAME_TEAM: 'same_team',        // 与技能拥有者同阵营的其他角色
    ALL: 'all'                     // 所有其他存活角色
});

/**
 * BaseSkill - 所有技能的根基类
 *
 * 构造参数 meta（来自 SKILL_DATABASE）必须包含：
 * - id: 技能 ID（中文拼音）
 * - name: 技能中文名
 * - source: SKILL_SOURCES 之一
 * - type: SKILL_TYPES 之一
 * - behavior: SKILL_BEHAVIORS 之一（默认 ACTIVE）
 * - targetType: SKILL_TARGET_TYPES 之一（可选）
 * - revealBehavior: 'auto' | 'prompt'（暗双将模式）
 * - triggers: string[]  监听的时点列表
 * - description: 技能描述（可选）
 * - limit: 次数限制（可选，如 "once_per_turn"）
 * - manualReveal: boolean（可选，标记锁定技可由玩家在出牌阶段主动亮将，无主动效果）
 */
export class BaseSkill {
    /**
     * @param {object} meta - 技能元数据
     * @param {object} engine - GameEngine 引用（用于访问全局状态/触发事件）
     */
    constructor(meta, engine) {
        if (!meta || !meta.id) {
            throw new Error('BaseSkill requires meta.id');
        }
        this.meta = Object.freeze({
            id: meta.id,
            name: meta.name || meta.id,
            source: meta.source || SKILL_SOURCES.HERO,
            type: meta.type || SKILL_TYPES.NORMAL,
            behavior: meta.behavior || SKILL_BEHAVIORS.ACTIVE,
            targetType: meta.targetType || null,
            revealBehavior: meta.revealBehavior || 'prompt',
            triggers: Array.isArray(meta.triggers) ? [...meta.triggers] : [],
            description: meta.description || '',
            limit: meta.limit || null,
            // 2026-07-24 新增：标记锁定技可由玩家在出牌阶段主动亮将（如马术）
            // 此类技能无主动效果，亮将后由各自钩子（getDistanceModifier 等）自然生效
            manualReveal: meta.manualReveal || false,
            // ===== AI 权重字段（v4 新增，与 shared/skills.js 对齐）=====
            // 注意：baseValue 优先从 SKILL_BASE_VALUES 取（action_weights.js），
            //       meta.baseValue 仅作 fallback（旧死代码值，不消费）
            effectCategory: meta.effectCategory || null,
            baseValue: meta.baseValue ?? 0,
            riskLevel: meta.riskLevel ?? 1,
            priority: meta.priority ?? 3,
            identityMultipliers: meta.identityMultipliers || {
                lord: 1.0, loyalist: 1.0, rebel: 1.0, traitor: 1.0
            },
            // 第 37 批新增：技能共享范围（参见 SHARE_SCOPES）
            shareScope: meta.shareScope || null
        });
        this.engine = engine;
        // 复杂 per-target 数据存这里（不在 markers 中）
        // 子类可重写此结构
        this._internalData = new Map();
        // 第 38 批新增：父子技能关联（共享挂载机制）
        // parentOwnerId: 父技能拥有者 ID（子技能通过此字段找到父技能拥有者）
        // parentSkillId: 父技能 ID（通常等于 this.id，但保留扩展性）
        // 当 parentOwnerId 为 null 时，说明这是父技能（拥有者本人的实例）
        // 当 parentOwnerId 不为 null 时，说明这是子技能（共享挂载的镜像实例）
        this.parentOwnerId = meta.parentOwnerId || null;
        this.parentSkillId = meta.parentSkillId || null;
    }

    get id() { return this.meta.id; }
    get name() { return this.meta.name; }
    get source() { return this.meta.source; }
    get type() { return this.meta.type; }
    get behavior() { return this.meta.behavior; }
    get triggers() { return this.meta.triggers; }
    get revealBehavior() { return this.meta.revealBehavior; }
    get description() { return this.meta.description; }
    get limit() { return this.meta.limit; }
    get targetType() { return this.meta.targetType; }
    get shareScope() { return this.meta.shareScope; }
    get manualReveal() { return this.meta.manualReveal; }  // 2026-07-24: 是否可主动亮将
    get isSharedChild() { return this.parentOwnerId !== null; }  // 第 38 批：是否为共享子技能
    // ===== AI 权重字段 getter（v4 新增）=====
    get effectCategory() { return this.meta.effectCategory; }
    get baseValue() { return this.meta.baseValue; }
    get riskLevel() { return this.meta.riskLevel; }
    get priority() { return this.meta.priority; }
    get identityMultipliers() { return this.meta.identityMultipliers; }

    // ==================== 生命周期钩子 ====================

    /**
     * 技能附加到玩家时调用（玩家获得此技能时一次性调用）
     * 子类可重写以初始化数据
     */
    onAttach(player) {
        // 初始化 markers 命名空间
        if (!player.markers[this.id]) {
            player.markers[this.id] = {};
        }
        // 存储 owner 引用，供纯被动查询接口技能（如无双）在统一查询入口中触发亮将
        this._owner = player;
    }

    /**
     * 技能从玩家身上移除时调用
     */
    onDetach(player) {
        delete player.markers[this.id];
        this._owner = null;
    }

    /**
     * 检查技能是否处于暗将状态（双暗将模式下未亮将的武将技能不生效）
     *
     * 设计原则（2026-07-16 用户硬约束）：
     * - 未亮将时，武将技能不发挥作用，对方照常可以选择到这些技能拥有者
     * - 触发亮将之后（如帷幕/空城），对方对他使用的卡牌不会回滚，而是会失去效果进入弃置
     * - 查询接口（AI 决策用）由 SkillRegistry 统一守卫；时点（实际触发用）由技能类自行决定
     *
     * 复用 Player.findRevealedSkillByNameOrId / findSkillByNameOrId 公共辅助函数查询 hidden 状态
     *
     * Bug 4 修复（2026-07-30）：双武将同名技能暗将状态判定
     *   场景：双暗将模式下主将和副将可能拥有同名技能（如马超/马岱共有"马术"）。
     *   原实现：findSkillByNameOrId 返回第一个匹配项，若主将未亮将而副将已亮将，
     *           会错误返回 true（取到主将的 hidden=true），导致已亮将的副将技能不生效。
     *   修复：优先用 findRevealedSkillByNameOrId 查找已亮将的同名技能，
     *         任一武将已亮将则视为已亮将（return false）。
     *   规则对齐：双武将同名技能，任一武将已亮将则该技能视为已亮将（可生效）。
     *
     * @returns {boolean} true = 技能处于暗将状态（不生效），false = 正常生效
     */
    isHidden() {
        if (!this._owner) return false;
        if (!this._owner.isDualHeroMode || this._owner.dualHeroSubMode !== 'an') return false;
        // Bug 4 修复：优先查找已亮将的同名技能（双武将同名技能场景）
        const revealedSkill = this._owner.findRevealedSkillByNameOrId(this.id);
        if (revealedSkill) return false;  // 任一武将已亮将则视为已亮将
        const skill = this._owner.findSkillByNameOrId(this.id);
        if (!skill || typeof skill === 'string') return false;
        return !!skill.hidden;
    }

    /**
     * 检查技能拥有者是否是指定玩家（拥有者检查公共辅助函数）
     *
     * 用途（2026-07-25 架构修复）：
     * triggerTiming 阶段2 按座次逆时针遍历所有玩家，对每个玩家调用 dispatchTiming。
     * 对于"特定玩家时点"（如 canRespondShan 只有出杀者触发铁骑），
     * 技能类必须在 onXxx 方法开头调用此函数，确保只有技能拥有者才执行逻辑。
     *
     * 设计原则：
     * - 不硬编码技能名/字段名，仅比较 _owner.id 与 player.id
     * - 复用此公共函数避免每个技能类重复写 id 比较
     * - 与 CixiongSkill.onAfterTargeted 中 `source.id !== player.id` 模式统一
     *
     * @param {Player} player - 被遍历的玩家（dispatchTiming 第三参数）
     * @returns {boolean} true = 技能拥有者是该玩家
     */
    isOwnedBy(player) {
        return !!(this._owner && player && this._owner.id === player.id);
    }

    /**
     * 暗将状态下是否允许时点触发（架构统一守卫 2026-07-25）
     *
     * 设计背景：
     * _collectTimingCandidates 与查询接口（getShaUsageLimit/isShaDisabled 等 15 处）保持
     * 架构一致，统一在时点分发入口加 isHidden() 守卫，避免暗将未亮将的技能实例被错误
     * 触发（如铁骑/潜袭在未亮将时被其他玩家出杀错误触发）。
     *
     * 默认规则（2026-07-28 修复：原"非锁定技默认拦截"导致时点触发型技能遗漏亮将）：
     * - 锁定技（type=locked）：返回 true
     *   理由：锁定技的亮将时机就是触发时机（帷幕/空城/谦逊在被指定时亮将、无双在被决斗
     *         时亮将、完杀在濒死时亮将）。这些技能的 onXxx 方法内部负责"暗将时触发亮将
     *         + 已亮将时执行效果"。无 onXxx 方法的锁定技（如马术，纯查询式）不受影响
     *         （_collectTimingCandidates 因无 onXxx 方法自动跳过）。
     * - 有 triggers 时点订阅的非锁定技：返回 true
     *   理由：官方规则——双暗将模式下技能未亮将时不发挥作用，但满足触发条件时玩家可选择
     *         发动并亮将。时点触发型技能（如雷击/突袭/奸雄/遗计/涅槃/急救/激将/护驾等）
     *         的 onXxx 方法内部通过 checkAndRevealForSkill 执行亮将，需先放行时点分发。
     *         安全性保证：所有时点触发型技能的 onXxx 方法内部通过 isOwnedBy 或等价检查
     *         过滤非拥有者触发，不会误触发（2026-07-28 已对 58 个技能逐一验证）。
     * - 无 triggers 的纯主动技（phaseUse，如制衡/苦肉/反间等）：返回 false
     *   理由：纯主动技走 onActivateSkill 时点，亮将在 activateSkill 入口统一执行（P47 修复），
     *         到 _collectTimingCandidates 时玩家已亮将，isHidden() 返回 false，守卫不拦截。
     *         此默认值仅作为语义兜底，不影响实际行为。
     *
     * 子类可按需重写自定义行为（如需要更细粒度的暗将触发控制）。
     *
     * @returns {boolean} true = 暗将状态下允许触发时点；false = 暗将状态下被守卫过滤
     */
    shouldDispatchWhenHidden() {
        // 锁定技默认允许暗将触发（亮将时机=触发时机）
        if (this.type === SKILL_TYPES.LOCKED) return true;
        // 有 triggers 时点订阅的非锁定技默认允许暗将触发（官方规则：满足触发条件时亮将）
        // 2026-07-28 修复：原默认拦截导致雷击/突袭/涅槃/急救/激将/护驾等时点触发型技能
        // 在暗将状态下无法触发亮将，玩家被迫"先亮将再触发"违反官方规则
        if (this.triggers && this.triggers.length > 0) return true;
        // 无 triggers 的纯主动技默认拦截（走 onActivateSkill 入口，亮将由 activateSkill 统一处理）
        return false;
    }

    /**
     * 回合开始时调用（所有技能统一入口）
     * 子类可重写以重置回合状态
     */
    onTurnStart(player) {
        // 默认 no-op
    }

    /**
     * 回合结束时调用（所有技能统一入口）
     */
    onTurnEnd(player) {
        // 默认 no-op
    }

    /**
     * 阶段开始时调用
     */
    onPhaseBegin(player, phase) {
        // 默认 no-op
    }

    /**
     * 阶段结束时调用
     */
    onPhaseEnd(player, phase) {
        // 默认 no-op
    }

    // ==================== Markers 便捷访问器 ====================

    /**
     * 获取该技能在玩家 markers 中的命名空间对象
     */
    getMarkers(player) {
        if (!player.markers[this.id]) {
            player.markers[this.id] = {};
        }
        return player.markers[this.id];
    }

    /**
     * 设置 marker 字段
     */
    setMarker(player, key, value) {
        const markers = this.getMarkers(player);
        markers[key] = value;
    }

    /**
     * 读取 marker 字段
     */
    getMarker(player, key, defaultValue = undefined) {
        const markers = this.getMarkers(player);
        return markers[key] !== undefined ? markers[key] : defaultValue;
    }

    /**
     * 清除该技能的所有 markers（重置）
     */
    clearMarkers(player) {
        player.markers[this.id] = {};
    }

    // ==================== 跨系统效果接口（默认 no-op，子类按需重写） ====================

    /**
     * 造成伤害时附加的伤害加成
     * @param {Player} player - 伤害来源
     * @param {Player} target - 伤害目标
     * @param {object} ctx - { amount, type, card, source }
     * @returns {number} 伤害加成（0 = 无加成）
     */
    getDamageBonus(player, target, ctx) {
        return 0;
    }

    /**
     * 受到伤害时的减伤
     * @returns {number} 减伤值（0 = 无减伤）
     */
    getDamageReduction(player, target, ctx) {
        return 0;
    }

    /**
     * 是否可以对该目标使用【杀】
     * @returns {boolean}
     */
    canUseSha(player, target, ctx) {
        return true;
    }

    /**
     * 是否禁出杀（本回合不能使用杀的惩罚效果）
     * 修复（2026-07-14）：为天义拼点失败新增的钩子，未来其他禁出杀技能可复用
     * 默认 false（允许出杀）；SkillRegistry.isShaDisabled 会聚合所有技能实例查询
     * @param {Player} player
     * @returns {boolean}
     */
    isShaDisabled(player) {
        return false;
    }

    /**
     * 是否可以使用【闪】响应【杀】
     * @returns {boolean}
     */
    canRespondShan(player, target, ctx) {
        return true;
    }

    /**
     * 距离修正
     * @param {Player} from - 起点玩家
     * @param {Player} to - 终点玩家
     * @param {object} ctx - { phase, ... }
     * @returns {number} 距离修正值（+1 = 距离+1，-1 = 距离-1）
     */
    getDistanceModifier(from, to, ctx) {
        return 0;
    }

    /**
     * 是否可以被某张卡牌选为目标（统一目标过滤接口）
     * 默认 true（无过滤）
     * 子类重写：空城/帷幕等锁定技过滤特定目标
     *
     * @param {object} player - 待作为目标的玩家（即"自己"）
     * @param {string} cardKey - 使用的卡牌 key（'sha' / 'juedou' / 'guohe' / 'wuzhong' 等）
     * @param {object} card - 使用的卡牌对象（可读花色）
     * @param {object} ctx - { source, useCardType, ... }
     * @returns {boolean} true = 合法目标，false = 过滤掉
     */
    canBeTargetedByCard(player, cardKey, card, ctx) {
        return true;
    }

    /**
     * 杀的使用次数上限（出牌阶段内）
     * 默认 1（标准）
     * 子类重写：咆哮 → Infinity（无限制）
     *
     * @param {Player} player - 使用杀的玩家
     * @param {object} ctx - { phase, ... }
     * @returns {number} 使用次数上限
     */
    getShaUsageLimit(player, ctx) {
        return 1;
    }

    /**
     * 使用【杀】时目标需要多少张【闪】才能抵消
     * 默认 1（标准）
     * 子类重写：无双（杀场景） → 2
     *
     * @param {Player} user - 杀的使用者
     * @param {Player} target - 杀的目标
     * @param {object} card - 使用的杀
     * @param {object} ctx - { ... }
     * @returns {number} 闪的数量
     */
    getRequiredShanCountForSha(user, target, card, ctx) {
        return 1;
    }

    /**
     * 决斗中对方需要多少张【杀】才能抵消一次
     * 默认 1（标准）
     * 子类重写：无双（决斗场景） → 2
     *
     * @param {Player} attacker - 当前轮次需要出杀的玩家
     * @param {Player} defender - 决斗的反方
     * @param {object} card - 决斗卡
     * @param {object} ctx - { ... }
     * @returns {number} 杀的数量
     */
    getRequiredShaCountForJuedou(attacker, defender, card, ctx) {
        return 1;
    }

    /**
     * 濒死状态时该玩家能否用【桃】救援濒死角色
     * 默认 true
     * 子类重写：完杀 → 非自己/非濒死角色不能救援
     *
     * @param {Player} player - 当前被询问使用桃的玩家
     * @param {Player} dyingPlayer - 濒死状态的角色
     * @param {object} ctx - { wanshaOwner, ... }
     * @returns {boolean} true = 可以使用桃
     */
    canRescueWithTao(player, dyingPlayer, ctx) {
        return true;
    }

    /**
     * 声明本技能在玩家使用指定卡牌时是否需要询问亮将
     *
     * 双暗将模式下，部分锁定技（马术/奇才/咆哮等）在暗将状态下不生效，
     * 但其效果作用于卡牌使用流程的早期阶段（距离检查/次数检查），
     * 早于 beforeUseCard 时点，无法通过时点亮将。
     *
     * 本钩子由 GameEngine.askRevealHiddenSkillsForCardUse 统一入口调用：
     *   - 在 canUseCard 通过后、距离检查前，遍历玩家暗将状态技能
     *   - 技能类重写此钩子返回 true 时，触发亮将询问
     *   - 亮将后 isHidden() 返回 false，后续距离/次数检查中技能自然生效
     *
     * 默认返回 false（不触发），子类按需重写。
     *
     * @param {Object} card - 卡牌对象
     * @param {string} cardKey - 卡牌 key（可能是 useAs 转化后的 key）
     * @returns {boolean} true 表示此卡牌使用时需要询问亮将
     */
    shouldRevealForCardUse(card, cardKey) {
        return false;
    }

    /**
     * 是否可由玩家在出牌阶段主动亮将（无主动效果，仅亮将）
     *
     * 2026-07-24 新增：针对马术等锁定技的特殊亮将路径。
     * 场景：马术原通过 shouldRevealForCardUse 在用牌前自动询问亮将，
     *      但对距离1的目标出杀也会触发询问，体验差且不符合官方规则。
     *      改为玩家在出牌阶段主动点击马术按钮亮将，亮将后距离修正自然生效。
     *
     * 设计原则：
     *   - 默认返回 false（普通锁定技不显示主动亮将按钮）
     *   - 子类重写返回 true 时，UI 会渲染"亮将"按钮，点击走 activateSkill 入口
     *   - activateSkill 入口识别此标记后仅亮将，不触发 onActivateSkill 时点
     *
     * @returns {boolean} true 表示此技能可由玩家主动亮将
     */
    canRevealManually() {
        return false;
    }

    // ==================== AI 决策接口（默认实现，子类按需重写） ====================

    /**
     * AI 是否应该发动此技能
     * @param {Player} player - 当前 AI 玩家
     * @param {object} context - 触发时点的上下文
     * @param {object} gameState - 简化游戏状态（players, phase, etc.）
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        // 默认：被动技发动，主公/锁定/觉醒技也发动，普通主动技不自动发动
        if (this.behavior === SKILL_BEHAVIORS.PASSIVE || this.type === SKILL_TYPES.LOCKED) {
            return { activate: true, reason: 'passive/locked' };
        }
        return { activate: false, reason: 'no_ai_default' };
    }

    /**
     * AI 选择技能目标
     * @returns {Player|null} null = 不选目标（取消发动）
     */
    aiSelectTarget(player, candidates, context, gameState) {
        return null;
    }

    // ============================================
    // AI 权重计算钩子（v4 新增）
    // ============================================
    // 这两个钩子由 ActionWeightCalculator / ActionDecisionEngine 消费，
    // 用于支持多目标多效果（如仁德给牌+自己回血）和复杂技能自定义评估（如乱武/焚城）。
    // ============================================

    /**
     * 返回技能的效果列表（用于 AI 权重计算）
     *
     * 默认实现：根据 meta.effectCategory 从 EFFECT_CATEGORY_REGISTRY 生成单效果。
     * 技能类可重写以支持多目标多效果。
     *
     * @param {Player} player - 发动者
     * @param {object} context - 决策上下文（含 target、amount 等）
     * @returns {Array<{type: string, amount: number, target: Player, controlSubtype?: string}>}
     *          效果列表，type ∈ {'heal','damage','draw','discard','control','fixed'}
     *          control 类需提供 controlSubtype（见 CONTROL_SUBTYPE_VALUES）
     *
     * @example 仁德重写示例（多目标多效果）
     * getEffects(player, context) {
     *     return [
     *         { type: 'draw', amount: 2, target: context.target },  // 队友获2张牌
     *         { type: 'heal', amount: 1, target: player }           // 自己回1血
     *     ];
     * }
     */
    getEffects(player, context = {}) {
        // 默认返回空数组，交由 ActionWeightCalculator._getDefaultEffects
        // 按 meta.effectCategory 从 EFFECT_CATEGORY_REGISTRY 查询正确的 effectType/amount
        // （修复：原实现固定返回 heal，与 effectCategory 语义不符）
        return [];
    }

    /**
     * 自定义评估函数（用于乱武/焚城等复杂限定技）
     *
     * 技能类可重写以覆盖默认权重计算。
     * ActionDecisionEngine 会优先调用此方法，返回非 null 则直接用作权重。
     *
     * @param {Player} player - 发动者
     * @param {object} context - 决策上下文
     * @param {object} calculator - ActionWeightCalculator 实例（可调用其辅助方法）
     * @returns {number|null} 权重分数（EVU），返回 null 表示用默认计算
     *
     * @example 乱武重写示例
     * customEvaluate(player, context, calculator) {
     *     const enemies = calculator.engine.aiBrain.getEnemies(player);
     *     let value = 0;
     *     for (const e of enemies) {
     *         // 遵循"AI 手牌不可见"原则：不读取对手手牌内容，
     *         // 改为基于公开信息（手牌数量 + 已亮出技能）估算响应概率
     *         const probHasSha = this.estimateResponseProbability(e, {
     *             baseRate: 0.22,
     *             conversionSkillIds: ['longdan', 'wusheng'],
     *             conversionBonus: 0.2
     *         });
     *         value += probHasSha * 1.0 + (1 - probHasSha) * 2.4;
     *     }
     *     return value > 4.0 ? value + 5.0 : 0;
     * }
     */
    customEvaluate(player, context, calculator) {
        return null; // 默认返回 null，表示用默认计算
    }

    // ============================================
    // 判定生效判定钩子（第 25 批 2026-07-09 新增）
    // ============================================
    // 设计目的：消除 JudgeSystem.checkJudgeEffectiveness 中的硬编码 switch-case，
    //   让判定型技能（如铁骑/八卦阵/雷击）在自己类中实现判定生效逻辑，
    //   符合"不硬编码 + 责权明确 + 技能类自管理"原则。
    // 调用约定：
    //   - JudgeSystem.performJudge 在 checkJudgeEffectiveness 时，
    //     先遍历技能实例调用本钩子；任一返回 boolean 即采用，跳过内置规则
    //   - 返回 null = 未识别，走 JudgeSystem 内置规则（判定型锦囊：乐不思蜀/兵粮寸断/闪电）
    //
    // ⚠️ 适用范围（避免混用）：
    //   - 本钩子仅适用于"二元判定"技能：判定结果分"生效/未生效"两种
    //     例：铁骑（红色=生效，黑色=未生效）、八卦阵（红色=生效，黑色=未生效）、
    //         雷击（黑桃=生效，非黑桃=未生效）
    //   - **不适用**于"多分支判定"技能：判定结果有多种效果，全部"生效"
    //     例：悲歌（4 种花色都生效，只是效果不同）、鬼才/鬼道（改判，不判定生效）
    //   - 多分支判定技能应直接读取判定牌的 suit，在自己的方法中分支处理效果
    // ============================================

    /**
     * 判定生效判定钩子（仅适用于"二元判定"技能）
     *
     * 默认实现返回 null，表示本技能不参与判定生效判定。
     * 二元判定型技能（如铁骑/八卦阵/雷击）应重写此方法返回 true/false。
     *
     * ⚠️ 不要用于多分支判定技能（如悲歌 4 花色效果、鬼才改判），
     *    这类技能应直接读取 resultCard.suit 在自己的方法中分支处理。
     *
     * @param {object} judgeCard - 判定牌对象（含 key/name）
     * @param {object} resultCard - 判定结果牌
     * @returns {boolean|null} true=生效 / false=未生效 / null=本技能不参与
     */
    checkJudgeEffectiveness(judgeCard, resultCard) {
        return null;
    }

    // ============================================
    // AI 决策辅助方法（供子类复用，避免重复造轮子）
    // ============================================

    /**
     * 获取当前玩家可对其使用【杀】的有效目标列表（公共辅助方法）
     *
     * 过滤规则：
     *   1. 存活的其他玩家
     *   2. 在当前玩家的攻击范围内
     *   3. 通过 SkillRegistry.canBeTargetedByCard 过滤空城/帷幕等锁定技
     *
     * 修复（2026-07-13）：
     *   - 原丈八蛇矛/武圣/龙胆等转换技在 onActivateSkill 内部选目标时
     *     只用"存活 + 距离"过滤，不调用 canBeTargetedByCard，
     *     导致对空城诸葛亮发动丈八蛇矛，消耗 2 张手牌后被空城取消。
     *   - 提取为公共辅助方法，规则 5（提取公共函数）+ 规则 6b（辅助函数级修复）。
     *
     * @param {Player} player - 当前玩家（杀的使用者）
     * @returns {Player[]} 合法杀目标列表（已过滤空城/帷幕等锁定技）
     */
    getValidShaTargets(player) {
        const engine = this.engine;
        if (!engine || !player) return [];
        const registry = engine.skillRegistry;
        const candidates = (engine.players || []).filter(p =>
            !p.isDead && p.id !== player.id && engine.isInAttackRange(player, p)
        );
        if (candidates.length === 0) return [];
        // P0-2 修复（2026-07-22）：增加 isAlly 硬过滤，与 AIBrain.getValidShaTargets 对齐
        //   根因：BaseSkill.getValidShaTargets 被丈八蛇矛/武圣/龙胆等技能共用，
        //   原实现缺少阵营过滤，忠臣可能对主公出杀。
        //   复用 BaseSkill.isAlly（包装 aiBrain.isTeammate），不硬编码身份判断。
        const filtered = candidates.filter(p => !this.isAlly(player, p));
        if (filtered.length === 0) return [];
        // 通过锁定技聚合接口过滤（空城/帷幕等）
        if (!registry || typeof registry.canBeTargetedByCard !== 'function') {
            return filtered;
        }
        return filtered.filter(p =>
            registry.canBeTargetedByCard(p, 'sha', null, { source: player, useCardType: 'basic' })
        );
    }

    /**
     * 获取当前玩家可对其使用指定锦囊的有效目标列表（公共辅助方法）
     *
     * 过滤规则（复用 GameEngine.getValidTargets 统一入口）：
     *   1. 存活的其他玩家
     *   2. 距离合法性（基于 CARD_TABLE[cardKey].range 数据驱动）
     *   3. 通过 SkillRegistry.canBeTargetedByCard 过滤空城/帷幕/谦逊等锁定技
     *   4. 延时锦囊同名过滤（hasSameDelayTrick）
     *   5. 卡牌特定前置条件（如火攻目标必须有手牌）
     *
     * Bug2 修复（2026-07-27）：提取锦囊类目标过滤公共方法
     *   根因：奇袭（转过河拆桥）/国色（转乐不思蜀）在 onActivateSkill 内部
     *   选目标时仅用 `!p.isDead && p.id !== player.id` 过滤，绕过 canBeTargetedByCard
     *   公共设施，导致目标选择阶段选到应被锁定技保护的目标，useCard 阶段才兜底拒绝
     *   产生回滚开销和"已选目标 → 被拒"的不良体验。
     *   修复：提取公共方法复用 GameEngine.getValidTargets（已含全部过滤），
     *   与 getValidShaTargets 形成对称设计（杀类 vs 锦囊类）。
     *   规则 2（复用已有基础设施）+ 规则 3（责权明确）+ 规则 5（提取公共函数）。
     *
     * @param {Player} player - 当前玩家（锦囊使用者）
     * @param {string} cardKey - 锦囊卡牌 key（如 'guohe'/'shunshou'/'lebusishu'）
     * @param {object} [card] - 卡牌对象（可选，用于 canBeTargetedByCard 上下文）
     * @returns {Player[]} 合法锦囊目标列表（已过滤锁定技 + 距离 + 延时同名）
     */
    getValidTrickTargets(player, cardKey, card = null) {
        const engine = this.engine;
        if (!engine || !player || !cardKey) return [];
        // 复用 GameEngine.getValidTargets 统一入口（已含距离+锁定技+延时同名过滤）
        // 该方法是所有单目标卡牌的目标过滤基础设施，ActionDecisionEngine._getValidCardTargets 也复用
        if (typeof engine.getValidTargets !== 'function') return [];
        const validTargets = engine.getValidTargets(player.id, cardKey, card);
        if (!validTargets || validTargets.length === 0) return [];
        // getValidTargets 返回 { id, name, distance }，转换为 Player 对象
        return validTargets
            .map(t => engine.getPlayer(t.id))
            .filter(p => p && !p.isDead && p.id !== player.id);
    }

    /**
     * 杀使用前置条件检查（通用，不含"手牌中是否有杀"判断）
     *
     * 适用场景：
     *   - 任何"需要出杀"的技能（含装备转换技丈八蛇矛）
     *   - 不区分"有杀时直接出"还是"无杀时转换出"
     *
     * 检查内容：
     *   1. 攻击范围内有有效目标（其他存活玩家，且可被杀指定 — 空城等锁定技过滤）
     *   2. 当前出牌阶段未达杀次数上限
     *
     * @param {Player} player - 当前玩家
     * @returns {{ canUse: boolean, reason: string }}
     *   - canUse=true 时 reason='ok'
     *   - canUse=false 时 reason 为具体阻塞原因
     */
    _checkShaPrerequisites(player) {
        const engine = this.engine;
        if (!engine) return { canUse: false, reason: 'no_engine' };

        // 1. 有有效杀目标（攻击范围内有其他玩家，且可被杀指定）
        //    修复（2026-07-13）：原代码只检查攻击范围内有存活玩家，未检查空城/帷幕等锁定技，
        //    导致 AI 对空城诸葛亮发动丈八蛇矛，消耗 2 张手牌后被空城取消，无谓弃牌。
        //    修复：复用 getValidShaTargets 公共辅助方法（含 canBeTargetedByCard 过滤）。
        const validTargets = this.getValidShaTargets(player);
        if (validTargets.length === 0) return { canUse: false, reason: 'no_valid_sha_target' };

        // 2. 未达杀次数上限
        const shaCount = engine.shaCount?.get(player.id) || 0;
        const shaLimit = engine.getShaLimit?.(player) || 1;
        if (shaCount >= shaLimit) return { canUse: false, reason: 'sha_limit_reached' };

        return { canUse: true, reason: 'ok' };
    }

    /**
     * 检查当前是否可以使用杀（供武圣/龙胆/激将等"无杀时转换"技能复用）
     *
     * 语义说明：
     *   - 本方法专为"无杀时才需要转换"的主动转换技设计
     *   - 第 3 条检查"手牌中无真杀"是这类技能的语义约束：
     *     玩家有真杀时直接用真杀，无需转换
     *   - 不适用于丈八蛇矛等"合牌出杀"装备技（玩家可能即便有杀
     *     也想用丈八蛇矛合牌出杀，比如保留真杀做防御）
     *
     * 检查内容（三重前置检查）：
     *   1. 攻击范围内有有效目标（复用 _checkShaPrerequisites）
     *   2. 未达杀次数上限（复用 _checkShaPrerequisites）
     *   3. 手牌中无真杀（含火杀/雷杀/冰杀等变种，有杀时不需要转换）
     *
     * @param {Player} player - 当前玩家
     * @returns {{ canUse: boolean, reason: string }}
     */
    _canUseShaNow(player) {
        // 复用通用前置条件检查（目标 + 杀次数）
        const prereq = this._checkShaPrerequisites(player);
        if (!prereq.canUse) return prereq;

        // 3. 手牌中无真杀（含杀变种：huosha/leisha/bing_sha 等）
        //    有真杀时直接用真杀，不需要转换技
        const hasSha = (player.handCards || []).some(c => isShaCard(c.key));
        if (hasSha) return { canUse: false, reason: 'already_has_sha' };

        return { canUse: true, reason: 'ok' };
    }

    /**
     * 估算玩家能够响应某类卡牌的概率（基于公开信息，不读取手牌内容）
     *
     * 遵循"AI 手牌不可见"原则（2026-07-14 用户硬约束）：
     *   AI 决策不能直接读取对手手牌的具体内容（如 c.key === 'shan'），
     *   只能基于公开信息估算：手牌数量（可见）、已亮出技能（公开）、装备（公开）。
     *
     * 适用场景：
     *   - AOE 卡牌（南蛮入侵/万箭齐发）的期望收益评估
     *   - 乱武/乱击等"全员响应"型技能的 customEvaluate
     *   - 任何需要预测对手能否响应的 AI 决策
     *
     * 估算模型：
     *   P(至少一张响应牌) = 1 - (1-rate)^handCount
     *   - rate = baseRate + 转换技能加成（龙胆/武圣等，技能本身是公开信息）
     *   - handCount = 手牌数量（公开信息）
     *
     * @param {Player} player - 被评估的玩家（非 AI 自身）
     * @param {object} options
     * @param {number} options.baseRate - 单张手牌为目标响应牌的先验概率（如闪≈0.15, 杀≈0.22）
     * @param {string[]} [options.conversionSkillIds=[]] - 可转换响应的技能ID列表（如['longdan']）
     * @param {number} [options.conversionBonus=0.2] - 拥有转换技能时的概率加成
     * @returns {number} 0~1 概率值
     */
    estimateResponseProbability(player, options) {
        const {
            baseRate = 0.15,
            conversionSkillIds = [],
            conversionBonus = 0.2
        } = options || {};

        const handCount = player?.handCards?.length || 0;
        if (handCount === 0) return 0;  // 空手必无响应（手牌数量是公开信息）

        let rate = baseRate;
        // 转换技能提升响应概率（技能拥有本身是公开信息，不读取手牌内容）
        for (const skillId of conversionSkillIds) {
            const hasSkill = typeof player.hasSkill === 'function'
                ? player.hasSkill(skillId)
                : player.skillInstances?.has(skillId);
            if (hasSkill) {
                rate += conversionBonus;
                break;  // 只加一次
            }
        }
        rate = Math.min(rate, 0.8);  // 上限 80%，避免过度乐观

        // P(至少一张响应牌) = 1 - (1-rate)^handCount
        return 1 - Math.pow(1 - rate, handCount);
    }

    // ============================================
    // 卡牌转换协议（2026-06-10 设计 / 2026-06-11 方案 D 升级）
    // ============================================
    // 适用技能：可将"某种卡牌"转换为"另一种卡牌使用"的技能
    //   - 奇袭：将黑色牌当【过河拆桥】使用
    //   - 武圣：将红色牌当【杀】使用或打出（已走另一路径，这里指"主动转换"）
    //   - 闪电/兵粮：作为延时锦囊由系统创建，不适用此协议
    //
    // 协议 4 + 1 个标准接口（方案 D：兼容单卡与多卡转换）：
    //   1. isConvert (getter) — 标记技能是否具备转换协议
    //   2. canConvert(cardOrCards, player) — 单卡 OR 多张卡判断（多态）
    //   3. getConvertibleCards(player) — 单卡集过滤（手牌 + 装备区均可）
    //   4. getConvertTo() — 外部获取转换目标类型
    //   5. getConvertibleGroups(player) — 转换"组合"列表（每组 = 一组可被转换的源牌）
    //       - 默认实现：每张可转换的牌单独一组 [card]
    //       - 子类按需重写：乱击返回所有【同花色对子】[[c1, c2], [c3, c4], ...]
    //
    // 子类若希望成为"卡牌转换技能"，应：
    //   1. 在 constructor 中设 this.isConvert = true
    //   2. 重写 canConvert(cardOrCards, player) — 支持单卡和多张（多态）
    //   3. 重写 getConvertibleCards(player) — 单卡集过滤
    //   4. 重写 getConvertTo() — 转换目标
    //   5. 按需重写 getConvertibleGroups(player) — 转换"组合"列表
    // ============================================

    /**
     * 是否为卡牌转换技能
     * 默认 false
     * 子类重写时需设为 true
     */
    get isConvert() {
        return false;
    }

    /**
     * 判断某张或多张手牌能否被此技能转换（多态接口，方案 D）
     * - 默认实现：支持 cardOrCards（单卡 OR 数组）
     *   - 单卡传入：仅判断该卡是否在玩家手牌中（不做业务过滤）
     *   - 数组传入：判断每张卡是否在玩家手牌中（且数组非空）
     * - 默认实现仅做"卡牌是否在玩家手牌中"的最弱检查
     * - 子类必须重写做业务过滤（花色/类别/对子/装备区等）
     *
     * @param {object|Array<object>} cardOrCards - 待判断的卡牌（单卡）或卡牌数组
     * @param {object} player - 当前玩家
     * @returns {boolean} 是否可被转换
     */
    canConvert(cardOrCards, player) {
        if (!cardOrCards || !player || !player.handCards) return false;
        const cards = Array.isArray(cardOrCards) ? cardOrCards : [cardOrCards];
        if (cards.length === 0) return false;
        // 默认：仅判断所有卡牌是否都在玩家手牌中
        return cards.every(c => c && player.handCards.some(h => h.id === c.id));
    }

    /**
     * 获取该玩家手牌中可被此技能转换的所有牌
     * 默认返回 []（无）
     * 子类重写：filter(canConvert)
     *
     * 用于：
     *   - 客户端 UI 高亮可选的牌
     *   - 服务端 useCard 流程中过滤可转换的源牌
     *
     * @param {object} player - 当前玩家
     * @returns {Array<object>} 可被转换的手牌列表
     */
    getConvertibleCards(player) {
        if (!player || !player.handCards) return [];
        return [];
    }

    /**
     * 获取该玩家可被此技能转换的所有"组合"（方案 D 新增）
     * - 默认实现：每张可转换的牌单独一组 [card]
     * - 子类按需重写：乱击返回所有【同花色对子】[[c1, c2], [c3, c4], ...]
     *   - 武圣/国色/奇袭/连环 等单卡转换技能无需重写（默认实现即正确）
     *
     * @param {object} player - 当前玩家
     * @returns {Array<Array<object>>} 组合列表（每组为可被一次转换使用的源牌数组）
     */
    getConvertibleGroups(player) {
        return this.getConvertibleCards(player).map(c => [c]);
    }

    /**
     * 询问是否可以转化牌（2026-07-01 新增接口）
     *
     * 用于"需要打出/使用某牌"的场景快速判断是否有可转化的源牌（含合牌）。
     * - 单卡转换技：getConvertibleCards(player).length > 0
     * - 合牌技：getConvertibleGroups(player).length > 0（或手牌数 >= 最小消耗）
     *
     * 默认实现：基于 getConvertibleCards 判断（单卡转换技直接复用）
     * 合牌技子类应重写为基于 getConvertibleGroups 判断。
     *
     * @param {object} player - 当前玩家
     * @returns {boolean} 是否有可转化的源牌
     */
    canConvertCards(player) {
        return this.getConvertibleCards(player).length > 0;
    }

    /**
     * 由一张牌在其余手牌中匹配可组合的牌（2026-07-01 新增接口）
     *
     * 用于合牌技：玩家/AI 选了第一张牌后，查找可与之组合成合牌的其他手牌。
     * - 单卡转换技：返回 []（不需要匹配，单卡即可转化）
     * - 丈八蛇矛：返回 player.handCards 中除 card 外的所有牌（任意 2 张可合）
     * - 乱击：返回同花色的其他手牌
     *
     * 默认实现：返回 []（单卡转换技不需要匹配）
     *
     * @param {object} player - 当前玩家
     * @param {object} card - 玩家选定的第一张牌
     * @returns {Array<object>} 可与之组合的其他手牌列表
     */
    findMatchCards(player, card) {
        return [];
    }

    /**
     * 获取转换目标卡牌的 key
     * 默认返回 null（无转换）
     * 子类重写：返回 'guohe' / 'sha' / 'shan' 等
     *
     * @returns {string|null} 转换目标卡牌 key
     */
    getConvertTo() {
        return null;
    }

    /**
     * AI 选择卡牌（手牌/装备）
     * @returns {object|null}
     */
    aiSelectCard(player, candidates, context, gameState) {
        return null;
    }

    // ============================================
    // AI 辅助方法（v4 新增，供技能类复用）
    // ============================================
    // 统一封装阵营判定和卡牌价值评估，避免各技能类重复实现。
    // 包装 AIBrain 已有基础设施，单点修改即可影响所有技能类。
    // ============================================

    /**
     * 判断 target 是否为 player 的敌人
     * 包装 AIBrain.isEnemy，供技能类统一调用
     * @param {Player} player - 发动者
     * @param {Player} target - 待判断目标
     * @returns {boolean}
     */
    isEnemy(player, target) {
        const aiBrain = this.engine?.aiBrain;
        if (!aiBrain || typeof aiBrain.isEnemy !== 'function') {
            // 兜底：无 aiBrain 时按 id 判断（非自己即敌人）
            return player.id !== target?.id;
        }
        return aiBrain.isEnemy(player, target);
    }

    /**
     * 判断 target 是否为 player 的友军（含自己）
     * 包装 AIBrain.isTeammate，供技能类统一调用
     * @param {Player} player - 发动者
     * @param {Player} target - 待判断目标
     * @returns {boolean}
     */
    isAlly(player, target) {
        const aiBrain = this.engine?.aiBrain;
        if (!aiBrain || typeof aiBrain.isTeammate !== 'function') {
            // 兜底：无 aiBrain 时按 id 判断（自己是友军）
            return player.id === target?.id;
        }
        return aiBrain.isTeammate(player, target);
    }

    // ============================================
    // 目标选择统一入口（2026-07-13 新增）
    // ============================================
    // 解决问题：原各技能用 emit + waitForResponse 选目标，AI 玩家不响应
    // *_selectTarget 事件类型（getAIResponse 仅处理 shan/sha/tao/wuxie），
    // fallback 到 candidates[0] 可能选错阵营（如奇袭对盟友使用过河拆桥）。
    //
    // 统一入口行为（包装 requestPlayerChoice）：
    // - AI 玩家：调用 aiChoice 回调 → 内部走 aiSelectTarget（已含敌我过滤）
    // - 人类玩家：emit('response_required') + waitForResponse + parseResponse
    // ============================================

    /**
     * 选择单个技能目标（统一走 requestPlayerChoice 入口）
     *
     * 调用方应保证 candidates 已做合法性过滤（非死亡 / 非自己 / 有牌 / 满足技能特殊条件等），
     * 敌我阵营过滤由 AI 路径的 aiSelectTarget 负责（与 aiShouldActivate 一致）。
     *
     * @param {Player} player - 发动玩家
     * @param {object} ctx - 激活上下文（读取 ctx.targets[0] 预选）
     * @param {string} responseType - 事件类型（如 'qixi_selectTarget'）
     * @param {Player[]} candidates - 候选目标列表（已做合法性过滤）
     * @param {object} [options] - 额外选项
     * @param {string} [options.reason] - 提示语（默认 '请选择目标'）
     * @param {function} [options.extraFields] - 附加 emit 字段，签名 (player) => object
     * @returns {Promise<Player|null>} 选中的目标，或 null（无选择 / AI 无有效敌我目标）
     */
    async selectSkillTarget(player, ctx, responseType, candidates, options = {}) {
        const e = this.engine;
        if (!e || typeof e.requestPlayerChoice !== 'function') {
            // 兜底：无 requestPlayerChoice 设施时退化为 candidates[0]
            return candidates[0] || null;
        }

        // 路径 1：ctx.targets 已有目标（客户端预选 / AI 决策引擎预选）
        if (ctx.targets?.[0]) {
            const t = candidates.find(c => c.id === ctx.targets[0].id);
            if (t) return t;
        }

        // 候选为空 → null（调用方应已检查，此处兜底）
        if (candidates.length === 0) return null;
        // 唯一候选 → 直接返回（无需 emit）
        if (candidates.length === 1) return candidates[0];

        // 路径 2：requestPlayerChoice 统一入口
        const targetResp = await e.requestPlayerChoice(player, responseType, {
            emitData: {
                reason: options.reason || '请选择目标',
                availableTargets: candidates.map(p => ({
                    id: p.id, name: p.name,
                    ...(options.extraFields ? options.extraFields(p) : {})
                }))
            },
            aiChoice: () => {
                // AI 策略：调用技能类的 aiSelectTarget（已含敌我过滤）
                // 注意：aiSelectTarget 默认返回 null，技能类必须重写才能选出目标
                const target = this.aiSelectTarget(
                    player, candidates, ctx,
                    e.getGameState?.(player.id) || {}
                );
                return target ? { targetId: target.id } : { targetId: null };
            },
            parseResponse: (resp) => {
                const targetId = resp.targetId || resp.extraData?.targetId;
                if (!targetId) return { fallback: true };
                return { targetId };
            }
        });
        const targetId = targetResp?.targetId;
        return candidates.find(p => p.id === targetId) || null;
    }

    /**
     * 评估卡牌基础价值（3 核心维度，从 shared/card_values.js 取值）
     *
     * 返回结构化对象，供 SkillRegistry.evaluateCardWithModifiers 按新公式计算：
     *   最终价值 = effectValue × (baseFit + Σ bonus)，先加法 → 再 clampMin → 最后 clampMax
     *
     * 3 个维度：
     * - effectValue: 效果值（固定 EVU，1 血 = 2 牌 = 2.0 EVU）
     * - playFit: 基础适用度（出牌场景系数）
     * - keepFit: 基础留存度（留牌/弃牌场景系数）
     *
     * 动态调整（hp/手牌数/场上局势/技能联动）不在基础价值中体现，
     * 由 getCardValueModifiers 钩子 + context_rules（阶段 2）负责。
     *
     * @param {Card} card - 卡牌对象
     * @param {Player} [player] - 持有者（保留参数兼容旧调用，基础价值不依赖）
     * @param {object} [gameState] - 场面状态（保留参数兼容旧调用，基础价值不依赖）
     * @returns {{effectValue: number, playFit: number, keepFit: number, keepDiminishing?: number[]}} 卡牌基础维度
     */
    evaluateCardValue(card, player, gameState) {
        if (!card) return { effectValue: 0, playFit: 0, keepFit: 0 };
        const key = card.key || card.name;
        if (!key) return { ...CARD_TABLE._default };

        // 修复（2026-07-13）：马匹等装备牌在 CARD_TABLE 中按 subtype（horsePlus/horseMinus）
        //   登记，而非按卡牌 key（dawan/dilu/zhuahuang 等）登记。
        //   原代码直接查找 CARD_TABLE[key] 失败后 fall through 到装备兜底 { effectType: null }，
        //   被 evaluateCardImpactForTarget 中 `effectType || 'debuff'` 误判为 debuff，
        //   导致 targetView = -sourceView（负值），AI 认为装备马匹对自己有害而从不装备。
        //   修复：优先用 subtype 查找 CARD_TABLE，复用已有的 horsePlus/horseMinus 条目。
        let entry = CARD_TABLE[key];
        if (!entry && card.type === 'equip' && card.subtype) {
            entry = CARD_TABLE[card.subtype];
        }
        if (entry) {
            return {
                effectValue: entry.effectValue,
                playFit: entry.playFit,
                keepFit: entry.keepFit,
                keepDiminishing: entry.keepDiminishing || null,
                isDelayTrick: entry.isDelayTrick || false,
                effectType: entry.effectType || null
            };
        }

        // 装备牌通用兜底（CARD_TABLE 未定义的装备）
        // 修复（2026-07-13）：effectType 从 null 改为 'buff'，所有装备牌对自身都是增益，
        //   避免 evaluateCardImpactForTarget 中 `effectType || 'debuff'` 误判为 debuff。
        if (card.type === 'equip') {
            return { effectValue: 1.5, playFit: 2.0, keepFit: 0.3, keepDiminishing: null, isDelayTrick: false, effectType: 'buff' };
        }

        // 默认兜底
        return { ...CARD_TABLE._default, keepDiminishing: null };
    }

    /**
     * 获取卡牌的前置组合声明
     *
     * 从 CARD_TABLE 读取 prePlayDependencies 字段，声明"出此牌之前应先出什么牌"。
     * 子类可重写以提供技能定制的前置组合。
     *
     * 触发时机：AI 选出价值最高的牌（如杀）后、实际执行前，
     *           调用此方法检查是否有前置牌（如酒），有则先出前置牌。
     *
     * @param {object} card - 卡牌对象
     * @returns {object|null} 前置组合声明，null 表示无前置组合
     *   {
     *     prePlay: ['jiu', ...],            // 前置牌 key 列表
     *     reason: 'sha_synergy_jiu'         // 组合原因（用于日志）
     *   }
     */
    getPrePlayDependencies(card) {
        if (!card) return null;
        const key = card.key || card.name;
        if (!key) return null;
        const entry = CARD_TABLE[key];
        return entry?.prePlayDependencies || null;
    }

    /**
     * 评估未展示手牌的默认价值
     *
     * 当对方手牌未展示时（如过河拆桥/顺手牵羊的目标手牌），
     * 不能假设知道卡牌内容，应以统一的默认值计算。
     *
     * 默认 1.0 EVU（1 张牌 = 1 EVU 基准），子类可重写以提供更精细的默认值。
     *
     * @param {Card} card - 卡牌对象（可能仅知 id，不知 key）
     * @returns {number} 默认价值（EVU）
     */
    evaluateCardValueHidden(card) {
        if (!card) return 0;
        // 未展示手牌：统一默认值，不假设知道卡牌内容
        return 1.0;
    }

    /**
     * 获取卡牌价值修饰器（钩子方法，供技能类重写）
     *
     * 技能类可重写此方法，根据技能效果、游戏阶段、场景和目标返回修饰器，
     * 用于调整卡牌的实际价值。多个技能的修饰器会叠加应用。
     *
     * 新格式（v2，加法 + clamp 提权）：
     *   { playBonus?: number, keepBonus?: number, clampMin?: number, clampMax?: number, reason: string }
     * - playBonus: 出牌场景加成（加到 playFit）
     * - keepBonus: 留牌场景加成（加到 keepFit）
     * - clampMin: 最小值提权（最终系数不低于此值，多个修饰器取最大值）
     * - clampMax: 最大值钳制（最终系数不高于此值，多个修饰器取最小值）
     *
     * 应用公式：最终价值 = effectValue × (baseFit + Σ bonus)
     * 应用顺序：先加法（baseFit + Σ bonus）→ 再 clampMin → 最后 clampMax
     *
     * 建议使用 CLAMP_PRESETS 宏定义变量设置 clamp：
     *   CLAMP_PRESETS.MUST_PLAY(3.0) / STRONGLY_RECOMMEND(2.5) / ENSURE_MEDIUM(1.5)
     *   CLAMP_PRESETS.AVOID(0.3) / BAN(0.1)
     *
     * @param {Card} card - 卡牌对象
     * @param {Player} owner - 牌的持有者（决定走谁的技能修饰器）
     * @param {object} [context] - 评估上下文
     *   @param {string} [context.phase] - 当前阶段（'play'/'discard'/'draw'/'judge'等）
     *   @param {string} [context.scenario] - 场景类型：
     *        'self_discard'   - 自己弃牌（弃牌阶段/制衡/苦肉等）→ 用 keepBonus
     *        'self_keep'      - 自己保留（默认场景）→ 用 keepBonus
     *        'self_use'       - 自己使用（出牌阶段打牌）→ 用 playBonus
     *        'give_to_target' - 给牌给目标（仁德/节义等）→ 用 playBonus（接收方角度）
     *        'take_from_target'- 从目标获取（顺手牵羊/突袭等）→ 用 playBonus
     *        'dismantle_from_target' - 拆目标牌（过河拆桥/寒冰剑等）→ 用 playBonus（持有者角度）
     *   @param {Player} [context.target] - 相关目标玩家（给牌时的接收方、拆牌时的被拆方）
     *   @param {Player} [context.evaluator] - 发起评估的玩家（如刘备仁德时 evaluator=刘备）
     *   @param {Card[]} [context.existingCards] - 持有者已有的同类牌（用于多张递减，如多张闪）
     *   @param {object} [context.gameState] - 场面状态（players/phase 等）
     * @returns {Array<{playBonus?: number, keepBonus?: number, clampMin?: number, clampMax?: number, reason: string}>} 修饰器列表
     *
     * @example 苦肉增强连弩（黄盖+连弩联动，clampMin 提权）
     * getCardValueModifiers(card, owner, context) {
     *     if (card.key === 'zhuge') {
     *         return [{ playBonus: 1.0, clampMin: CLAMP_PRESETS.STRONGLY_RECOMMEND, reason: 'kurou_zhuge_combo' }];
     *     }
     *     return [];
     * }
     *
     * @example 关羽武圣：仁德给关羽时红牌价值更高（可转化为杀）
     * // 在 WushengSkill 中重写
     * getCardValueModifiers(card, owner, context) {
     *     if (context?.scenario === 'give_to_target' && context?.target === owner) {
     *         if (card.color === 'red') {
     *             return [{ playBonus: 1.0, reason: 'wusheng_red_card_value' }];
     *         }
     *     }
     *     return [];
     * }
     *
     * @example 鬼道：给司马懿黑牌价值更高（可用于改判）
     * // 在 GuidaoSkill 中重写
     * getCardValueModifiers(card, owner, context) {
     *     if (context?.scenario === 'give_to_target' && context?.target === owner) {
     *         if (card.color === 'black') {
     *             return [{ playBonus: 0.8, reason: 'guidao_black_card_value' }];
     *         }
     *     }
     *     return [];
     * }
     *
     * @example 观星：弃牌阶段减少弃牌权重（尽量保留手牌）
     * getCardValueModifiers(card, owner, context) {
     *     if (context?.scenario === 'self_discard' && context?.phase === 'discard') {
     *         return [{ keepBonus: 0.3, reason: 'guanxing_keep_hand' }];
     *     }
     *     return [];
     * }
     */
    getCardValueModifiers(card, owner, context) {
        return []; // 默认无修饰
    }

    /**
     * 获取场上局势修饰器（钩子方法，供技能类重写）
     *
     * 与全局 CONTEXT_RULES 并行的技能定制层。技能可基于 gameState 定制局势调整，
     * 例如：鬼道技能看到判定区有黑桃牌时提升黑牌价值。
     *
     * 返回格式与 getCardValueModifiers 一致：
     *   { playBonus?, keepBonus?, clampMin?, clampMax?, reason }
     *
     * @param {Card} card - 卡牌对象
     * @param {Player} owner - 牌的持有者
     * @param {object} [context] - 评估上下文（含 gameState/scenario 等）
     * @returns {Array<{playBonus?: number, keepBonus?: number, clampMin?: number, clampMax?: number, reason: string}>} 修饰器列表
     */
    getContextModifier(card, owner, context) {
        return []; // 默认无修饰
    }

    /**
     * 获取目标价值修饰器（钩子方法，供技能类重写）
     *
     * 与全局 TARGET_RULES 并行的技能定制层。技能可基于目标定制价值调整，
     * 例如：武圣技能对关羽给红牌时提升红牌价值（可转化为杀）。
     *
     * 返回格式与 getCardValueModifiers 一致：
     *   { playBonus?, keepBonus?, clampMin?, clampMax?, reason }
     *
     * @param {Card} card - 使用的卡牌对象
     * @param {Player} target - 目标玩家
     * @param {object} [context] - 评估上下文（含 owner/gameState 等）
     * @returns {Array<{playBonus?: number, keepBonus?: number, clampMin?: number, clampMax?: number, reason: string}>} 修饰器列表
     */
    getTargetModifier(card, target, context) {
        return []; // 默认无修饰
    }

    /**
     * 评估卡牌价值（带技能/环境修饰器）
     *
     * 流程：
     * 1. 调用 evaluateCardValue 获取基础维度 {effectValue, playFit, keepFit}
     * 2. 通过 SkillRegistry 收集玩家所有技能的修饰器
     * 3. 应用新公式：effectValue × (baseFit + Σ bonus)，先加法 → clampMin → clampMax
     *
     * @param {Card} card - 卡牌对象
     * @param {Player} owner - 牌的持有者（决定走谁的技能修饰器）
     * @param {object} [context] - 评估上下文（见 getCardValueModifiers 的参数说明）
     * @returns {number} 最终卡牌价值（EVU）
     */
    evaluateCardValueWithModifiers(card, owner, context) {
        const registry = this.engine?.skillRegistry;
        if (!registry || typeof registry.evaluateCardWithModifiers !== 'function') {
            // 兜底：无 registry 时用基础维度按出牌场景计算
            const base = this.evaluateCardValue(card, owner, context?.gameState || context);
            return base.effectValue * base.playFit;
        }
        return registry.evaluateCardWithModifiers(card, owner, context);
    }

    /**
     * 评估给目标玩家的卡牌价值（用于仁德/节义等给牌场景）— 薄转发到 SkillRegistry
     *
     * @param {Card} card - 卡牌对象
     * @param {Player} target - 接收方（走 target 的技能修饰器）
     * @param {object} [context] - 评估上下文
     * @returns {number} 卡牌对目标的价值（EVU）
     */
    evaluateCardForGive(card, target, context) {
        const registry = this.engine?.skillRegistry;
        if (!registry || typeof registry.evaluateCardForGive !== 'function') {
            // 兜底：无 registry 时用基础维度按出牌场景计算
            const base = this.evaluateCardValue(card, target, context?.gameState || context);
            return base.effectValue * base.playFit;
        }
        return registry.evaluateCardForGive(card, target, context);
    }

    /**
     * 评估卡牌针对特定目标的价值（用于选目标场景）— 薄转发到 SkillRegistry
     *
     * 在基础价值上叠加目标价值修饰器（TARGET_RULES + 技能钩子 getTargetModifier）。
     * 与 evaluateCardValueWithModifiers 并行，独立计算目标增量。
     *
     * @param {Card} card - 使用的卡牌对象
     * @param {Player} target - 目标玩家
     * @param {object} [context] - 评估上下文（含 gameState 等，会自动注入 owner=player）
     * @returns {number} 卡牌对目标的价值（EVU）
     */
    evaluateCardValueForTarget(card, target, context) {
        const registry = this.engine?.skillRegistry;
        // 注意：此方法签名是 (card, target, context)，SkillRegistry 需要的是 (card, player, target, context)
        // 这里 this 是技能实例（owner），但选目标场景的 owner 是卡牌使用者，需从 context 传入
        // 简化：调用方应直接用 registry.evaluateCardValueForTarget(card, player, target, context)
        // 此薄转发仅为兼容旧调用习惯，owner 从 context.owner 取，无则用 target 兜底
        const player = context?.owner || context?.evaluator || target;
        if (!registry || typeof registry.evaluateCardValueForTarget !== 'function') {
            // 兜底：无 registry 时用基础维度按出牌场景计算
            const base = this.evaluateCardValue(card, player, context?.gameState || context);
            return base.effectValue * base.playFit;
        }
        return registry.evaluateCardValueForTarget(card, player, target, context);
    }

    /**
     * 通用卡牌智能选择辅助函数
     *
     * 统一处理卡牌价值排序，支持弃置/获取/给牌等场景：
     * - dismantle（弃置对方牌）：只走持有者（target）的技能修饰器，选价值最高弃置
     * - take（获取对方牌）：同时考虑持有者（target）和获取者（taker）的技能修饰器，取最大价值
     * - self_discard（自己弃牌）：走自己的技能修饰器，选价值最低弃置
     * - give_to_target（给牌）：走接收方的技能修饰器
     *
     * 未展示的手牌（handHidden=true 或 zone='hand'）用默认值计算，不走修饰器。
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
     *
     * @example 猛进弃对方装备（dismantle 场景）
     * const best = this.pickBestCardsForAction(equipCards, {
     *     target, scenario: 'dismantle', count: 1, pick: 'high',
     *     context: { evaluator: source, gameState: e.getGameState() }
     * });
     *
     * @example 反馈获取对方牌（take 场景，自动考虑 taker 修饰器）
     * const best = this.pickBestCardsForAction(allCards, {
     *     target: source, taker: self, scenario: 'take', count: 1, pick: 'high',
     *     context: { evaluator: self, gameState: e.getGameState() }
     * });
     *
     * @example 寒冰剑弃对方牌（带 zone 信息的包装格式）
     * const best = this.pickBestCardsForAction(targetCards, {
     *     target, scenario: 'dismantle', count: 2, pick: 'high',
     *     context: { evaluator: player, gameState: e.getGameState() }
     * });
     */
    pickBestCardsForAction(candidates, options = {}) {
        const registry = this.engine?.skillRegistry;
        if (!registry || typeof registry.pickBestCardsForAction !== 'function') {
            // 兜底：无 registry 时按基础价值排序
            return this._pickCardsFallback(candidates, options);
        }
        return registry.pickBestCardsForAction(candidates, options);
    }

    /**
     * 无 registry 时的兜底排序（按基础价值，无修饰器）
     * @private
     */
    _pickCardsFallback(candidates, options = {}) {
        if (!candidates || candidates.length === 0) return [];
        const { count = 1, pick = 'high', scenario = 'dismantle' } = options;
        const isKeepScenario = scenario === 'self_discard' || scenario === 'self_keep';
        const isWrapped = candidates.length > 0 && candidates[0].card;
        const sorted = [...candidates].sort((a, b) => {
            const cardA = isWrapped ? a.card : a;
            const cardB = isWrapped ? b.card : b;
            const baseA = this.evaluateCardValue(cardA, null, null);
            const baseB = this.evaluateCardValue(cardB, null, null);
            // 兜底按场景选择 playFit 或 keepFit
            const fitA = isKeepScenario ? baseA.keepFit : baseA.playFit;
            const fitB = isKeepScenario ? baseB.keepFit : baseB.playFit;
            const valueA = baseA.effectValue * fitA;
            const valueB = baseB.effectValue * fitB;
            return pick === 'high' ? valueB - valueA : valueA - valueB;
        });
        return sorted.slice(0, Math.min(count, sorted.length));
    }

    /**
     * 从候选牌中选出价值最低的 N 张（用于自己弃牌/制衡/苦肉等场景）
     *
     * 包装 pickBestCardsForAction（self_discard 场景，走自己修饰器，选最低价值）。
     *
     * @param {Card[]} candidates - 候选牌列表
     * @param {Player} player - 持有者
     * @param {number} count - 需要选出的数量
     * @param {object} [context] - 评估上下文
     * @returns {Card[]} 价值最低的 N 张牌（升序排列）
     */
    pickLowestValueCards(candidates, player, count, context) {
        return this.pickBestCardsForAction(candidates, {
            target: player,
            scenario: 'self_discard',
            count,
            pick: 'low',
            context
        });
    }

    /**
     * 从候选牌中选出价值最高的 N 张（用于拆对方牌/弃对方牌场景）
     *
     * 包装 pickBestCardsForAction（dismantle 场景，走持有者修饰器，选最高价值）。
     *
     * @param {Card[]|Array<{card, zone, slot}>} candidates - 候选牌列表
     * @param {number} count - 需要选出的数量
     * @param {object} [options] - 选项
     * @param {boolean} [options.handHidden=false] - 是否为未展示的手牌
     * @param {Player} [options.owner] - 牌的持有者（展示牌场景下走持有者修饰器）
     * @param {object} [options.context] - 评估上下文
     * @param {Player} [options.taker] - 获取者（传入则切换为 take 场景）
     * @returns {Card[]|Array<{card, zone, slot}>} 价值最高的 N 张牌（降序排列）
     */
    pickHighestValueCards(candidates, count, options = {}) {
        const { handHidden = false, owner = null, context = null, taker = null } = options;
        const scenario = taker ? 'take' : 'dismantle';
        return this.pickBestCardsForAction(candidates, {
            target: owner,
            taker,
            scenario,
            count,
            pick: 'high',
            handHidden,
            context
        });
    }

    /**
     * 从候选牌中为指定目标选出价值最低的 N 张（用于给牌场景）
     *
     * 包装 pickBestCardsForAction（give_to_target 场景，走接收方修饰器，选最低价值）。
     *
     * @param {Card[]} candidates - 候选牌列表
     * @param {Player} target - 接收方
     * @param {number} count - 需要选出的数量
     * @param {object} [context] - 评估上下文
     * @returns {Card[]} 对目标价值最低的 N 张牌（升序排列）
     */
    pickLowestValueCardsForTarget(candidates, target, count, context) {
        return this.pickBestCardsForAction(candidates, {
            target,
            scenario: 'give_to_target',
            count,
            pick: 'low',
            context
        });
    }

    // ==================== 序列化 ====================

    toJSON() {
        return {
            id: this.meta.id,
            name: this.meta.name,
            source: this.meta.source,
            type: this.meta.type
        };
    }
}

/**
 * ActiveSkill - 主动技（玩家选择发动）
 */
export class ActiveSkill extends BaseSkill {
    constructor(meta, engine) {
        super({ ...meta, behavior: meta.behavior || SKILL_BEHAVIORS.ACTIVE }, engine);
    }
}

/**
 * PassiveSkill - 被动技（满足条件自动触发）
 */
export class PassiveSkill extends BaseSkill {
    constructor(meta, engine) {
        super({ ...meta, behavior: SKILL_BEHAVIORS.PASSIVE }, engine);
    }
}

/**
 * LockedSkill - 锁定技
 *
 * 锁定技特性：
 * - 永远发动（无法取消）
 * - 不计入"出牌阶段限一次"等限制
 * - 通常 revealBehavior = 'auto'
 */
export class LockedSkill extends BaseSkill {
    constructor(meta, engine) {
        super({ ...meta, type: SKILL_TYPES.LOCKED }, engine);
    }

    aiShouldActivate(player, context, gameState) {
        return { activate: true, reason: 'locked' };
    }

    /**
     * 锁定技日志统一入口（Bug 17 修复，2026-07-21）
     *
     * 设计目的：锁定技自动触发，应使用"生效"而非"发动"术语
     *   - "发动"用于主动技（玩家主动选择释放，如急救/酒诗/苦肉等）
     *   - "生效"用于锁定技（满足条件自动触发，如空城/帷幕/谦逊等）
     *   - 官方规则对齐：锁定技术语规范
     *
     * 复用原则（硬性规则 5）：5 个锁定技（无双/空城/谦逊/帷幕/断肠）日志模式相同，
     *   提取为公共辅助方法，避免各处重复 `${getPlayerLogName(owner)} 发动【XXX】` 字符串拼接
     *
     * 责权划分（硬性规则 3）：日志规范由锁定技基类统一管理，技能子类只提供效果描述
     *
     * @param {object} owner - 技能拥有者（玩家对象）
     * @param {string} [effectDesc] - 效果描述（可空，如"不能成为黑色锦囊的目标"）
     * @param {object} [extraMeta] - 额外的 log meta 字段（如 targetId 等）
     */
    logLockedSkillActivation(owner, effectDesc = '', extraMeta = {}) {
        const e = this.engine;
        if (!e || !owner) return;
        const prefix = `${e.getPlayerLogName(owner)} 的【${this.name}】生效`;
        const message = effectDesc ? `${prefix}，${effectDesc}` : prefix;
        e.log(message, 'skill', {
            playerId: owner.id,
            skill: this.id,
            ...extraMeta
        });
    }
}

/**
 * LordSkill - 主公技
 *
 * 主公技特性：
 * - 身份场：仅主公才能拥有（挂载时通过 SkillRegistry._canPlayerOwnLordSkill 过滤）
 * - 2v2场：所有人都可以拥有主公技（2v2特殊规则）
 */
export class LordSkill extends BaseSkill {
    constructor(meta, engine) {
        super({ ...meta, type: SKILL_TYPES.LORD }, engine);
    }

    onAttach(player) {
        super.onAttach(player);
        // 主公技不需要通用 markers 初始化（按需子类重写）
    }
}

/**
 * LimitedSkill - 限定技
 *
 * 限定技特性：
 * - 整局游戏仅可使用一次
 * - 跨时点重置（无回合重置）
 */
export class LimitedSkill extends BaseSkill {
    constructor(meta, engine) {
        super({ ...meta, type: SKILL_TYPES.LIMITED }, engine);
    }

    onAttach(player) {
        super.onAttach(player);
        // 初始化"已使用"标记（整局游戏）
        this.setMarker(player, 'usedInGame', false);
    }

    /**
     * 检查限定技是否还可使用
     */
    canUse(player) {
        return !this.getMarker(player, 'usedInGame', false);
    }

    /**
     * 标记限定技已使用
     *
     * 注意：本方法仅设置玩家 marker（用于 canUse 判断）。
     * 全局使用计数由 GameEngine.activateSkill → recordSkillUsed 统一维护
     * （TurnManager.recordSkillUsed 使用 skillUsedInGame Map 的 .set() 记录次数）。
     * 此处不再重复操作 skillUsedInGame，避免与 activateSkill 的 recordSkillUsed 双重记录。
     */
    markUsed(player) {
        this.setMarker(player, 'usedInGame', true);
    }
}

/**
 * AwakeningSkill - 觉醒技
 *
 * 觉醒技特性：
 * - 满足特定条件时强制觉醒（修改技能状态）
 * - 觉醒前 / 觉醒后是两个不同的技能
 * - 一旦觉醒不可逆
 */
export class AwakeningSkill extends BaseSkill {
    constructor(meta, engine) {
        super({ ...meta, type: SKILL_TYPES.AWAKENING }, engine);
    }

    onAttach(player) {
        super.onAttach(player);
        // 初始化觉醒状态
        this.setMarker(player, 'awakened', false);
    }

    /**
     * 检查是否满足觉醒条件
     * 子类必须重写
     */
    checkAwakeningCondition(player, context) {
        return false;
    }

    /**
     * 触发觉醒效果
     * 子类必须重写
     */
    onAwaken(player, context) {
        this.setMarker(player, 'awakened', true);
    }

    /**
     * 是否已觉醒
     */
    isAwakened(player) {
        return this.getMarker(player, 'awakened', false);
    }
}

/**
 * EquipmentSkill - 装备技能
 *
 * 装备技能特性：
 * - 装备时才生效（无装备时不能触发）
 * - 不触发亮将（revealBehavior 固定 'auto'，且不实际亮将）
 * - source 固定为 EQUIPMENT
 */
export class EquipmentSkill extends BaseSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.EQUIPMENT,
            revealBehavior: 'auto'
        }, engine);
    }

    /**
     * 检查玩家是否装备了对应的装备
     * 子类必须重写
     */
    isEquipped(player) {
        return false;
    }
}

/**
 * DelayedTrickSkill - 延时锦囊技
 *
 * 延时锦囊技特性：
 * - 判定后触发
 * - 不属于武将/装备
 */
export class DelayedTrickSkill extends BaseSkill {
    constructor(meta, engine) {
        super({ ...meta, source: SKILL_SOURCES.DELAYED_TRICK }, engine);
    }
}

/**
 * 根据元数据自动选择合适的技能类
 * @param {object} meta - 技能元数据
 * @param {object} engine - GameEngine 引用
 * @returns {BaseSkill} 技能实例
 */
export function createSkillByType(meta, engine) {
    switch (meta.type) {
        case SKILL_TYPES.LOCKED:
            return new LockedSkill(meta, engine);
        case SKILL_TYPES.LORD:
            return new LordSkill(meta, engine);
        case SKILL_TYPES.LIMITED:
            return new LimitedSkill(meta, engine);
        case SKILL_TYPES.AWAKENING:
            return new AwakeningSkill(meta, engine);
        case SKILL_TYPES.DELAYED_TRICK:
            return new DelayedTrickSkill(meta, engine);
        case SKILL_TYPES.NORMAL:
        default:
            if (meta.behavior === SKILL_BEHAVIORS.PASSIVE) {
                return new PassiveSkill(meta, engine);
            }
            return new ActiveSkill(meta, engine);
    }
}
