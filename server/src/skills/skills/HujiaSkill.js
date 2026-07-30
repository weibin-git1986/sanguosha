/**
 * HujiaSkill - 护驾（曹操 - 主公技）
 *
 * 技能描述：主公技，当你需要打出【闪】时，你可以令其他魏势力角色选择是否打出一张【闪】
 *          （视为由你打出）；若有角色打出，此【闪】视为由该角色打出。
 *
 * 技能类型：LordSkill（主公技） + TriggerSkill（触发型）
 * 触发方式：askingForShan 时点（2026-06-12 第 22 批）
 *
 * 设计说明（方案 E：技能类化迁移，第 22 批主公技）：
 * - **完全对称激将**（askingForSha 时点 → 激将）
 * - askingForShan 时点 → 护驾（求闪）
 * - 修改 context.viaSkill / context.convertedBy / context._helper
 * - **官方规则完全对齐**：
 *   - 仅曹操主公可发动
 *   - 仅魏势力其他角色响应
 *   - 第一个响应者的闪视为曹操的虚拟闪
 *   - 龙胆：杀可当闪（仅 helper 有龙胆技能时）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.hujia 开关切换）：
 * - GameEngine.handleTimingAskingForShan (GameEngine.js:6024-6149, 内联 ~120 行)
 * - GameEngine.handleTimingAskingForShan 中 dispatchTiming('askingForShan', ctx, player) 路由
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='needShan'（UI 分类字段）
 * - 元数据已统一为 LORD 类型
 */

import { BaseSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS, SHA_KEYS } from '../BaseSkill.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

export class HujiaSkill extends BaseSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: SKILL_TYPES.LORD,
            behavior: SKILL_BEHAVIORS.TRIGGER,
            triggers: ['askingForShan']
        }, engine);
    }

    /**
     * 闪响应流程：求闪时点
     * 与激将完全对称（askingForSha → 激将）
     *
     * @param {object} ctx - askingForShan context
     *   { player, sourcePlayer, card, responded, respondedBy, ... }
     * @param {Player} player - 当前需要闪的角色（曹操）
     */
    async onAskingForShan(ctx, player) {
        if (!ctx || !player || player.isDead) return;
        if (ctx.responded) return;  // 已有帮助者
        if (ctx.viaSkill === '护驾') return;  // 已是护驾触发的

        // 架构修复（triggerTiming 阶段2 按座次遍历所有玩家）：
        // 仅当"需要出闪的玩家"是护驾拥有者时才触发，避免主公在其他玩家需要出闪时误发动护驾
        // 与激将（onAskingForSha）对称设计
        if (!this.isOwnedBy(ctx.player)) return;

        // 仅曹操主公可发动护驾
        if (!this._isValidLord(player)) return;

        // 找其他魏势力角色
        const weiHelpers = this._findWeiHelpers(player);
        if (weiHelpers.length === 0) return;

        // 暗双将模式：主公确认发动护驾后亮将
        this.engine.checkAndRevealForSkill(player, '护驾');

        this.engine.log(`${this.engine.getPlayerLogName(player)} 发动【护驾】，请求魏国角色出闪`, 'skill', { playerId: player.id, skill: 'hujia' });
        this.engine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'hujia',
            message: '护驾：请求魏国角色出闪',
            targets: weiHelpers.map(p => p.id),
            timestamp: Date.now()
        });

        // 依次询问魏势力角色
        for (const helper of weiHelpers) {
            if (ctx.responded) break;

            // 快速跳过：没有可出的闪也没有可转换的
            if (!this._canProvideShan(helper)) continue;

            const response = await this._askHelperForShan(helper, player, ctx);
            if (response.playShan && response.shanCard) {
                // 消耗 helper 的手牌（官方规则：帮助者实际打出该牌，卡牌进入弃牌堆）
                // 修复无限循环 bug：原实现未消耗手牌（与激将同类问题）
                await this.engine.loseCardsFromHandAsync(helper, [response.shanCard], {
                    reason: 'use',
                    destination: 'discard',
                    silent: true,
                });
                // 标记 context 已响应 + 虚拟闪信息
                ctx.responded = true;
                ctx.helper = helper;
                ctx.viaSkill = '护驾';
                ctx.convertedBy = response.convertedBy || undefined;
                ctx.virtualShan = {
                    key: 'shan',
                    name: '闪',
                    type: 'basic',
                    _virtual: true,
                    _viaSkill: '护驾',
                    _helper: helper,
                    _convertedBy: response.convertedBy || undefined,
                    toJSON() {
                        return {
                            key: 'shan', name: '闪', type: 'basic',
                            _virtual: true, _viaSkill: '护驾', _helperId: helper.id
                        };
                    }
                };
                return;  // 第一个响应者即结束
            }
        }
    }

    /**
     * AI 是否应该发动护驾（v4 新增）
     *
     * 用户硬约束：被触发的 AI 玩家需判断主公是不是跟自己同一派
     * 判断逻辑：
     *   1. player 必须是曹操主公+魏势力（即"主公是否魏势力"判断）
     *   2. 场上必须有其他魏势力角色可响应
     *   3. 至少有一个 helper 能提供闪（手牌有闪 / 龙胆杀当闪）
     *
     * 注：护驾触发 askingForShan 时点，由 GameEngine 路由到本类的 onAskingForShan。
     *     aiShouldActivate 在 ActionDecisionEngine 收集候选时被调用（虽护驾为触发型，
     *     本方法主要作为文档化的判断逻辑 + 未来扩展点）。
     *
     * @param {Player} player - 当前 AI 玩家（曹操主公）
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        if (!player || player.isDead) {
            return { activate: false, reason: 'dead' };
        }
        // 1. 必须是曹操主公+魏势力
        if (!this._isValidLord(player)) {
            return { activate: false, reason: 'not_valid_lord' };
        }
        // 2. 场上必须有其他魏势力角色可响应
        const weiHelpers = this._findWeiHelpers(player);
        if (weiHelpers.length === 0) {
            return { activate: false, reason: 'no_wei_helpers' };
        }
        // 3. 至少有一个 helper 能提供闪
        const canProvideShan = weiHelpers.some(h => this._canProvideShan(h));
        if (!canProvideShan) {
            return { activate: false, reason: 'no_helper_with_shan' };
        }
        return { activate: true, reason: 'wei_lord_with_helpers' };
    }

    /**
     * 检查玩家是否是曹操主公 + 魏势力
     */
    _isValidLord(player) {
        if (!player.hasSkill?.('护驾') && !player.skills?.includes('护驾')) return false;
        if (player.role !== 'lord') return false;
        if (player.faction !== 'wei') return false;
        if (player.heroKey !== 'caocao') return false;
        return true;
    }

    /**
     * 找场上其他魏势力角色
     */
    _findWeiHelpers(player) {
        return (this.engine?.players || []).filter(p =>
            p.id !== player.id && !p.isDead && p.faction === 'wei'
        );
    }

    /**
     * 检查 helper 是否能提供闪（手牌有闪 + 可转换的）
     * 转换支持：龙胆（杀当闪）
     */
    _canProvideShan(helper) {
        const hand = helper.handCards || [];
        // 1. 直接有闪
        if (hand.some(c => c.key === 'shan')) return true;
        // 2. 龙胆：杀可当闪
        if (helper.hasSkill?.('龙胆') || helper.skills?.includes('龙胆')) {
            if (hand.some(c => SHA_KEYS.includes(c.key))) return true;
        }
        return false;
    }

    /**
     * 询问 helper 是否出闪响应护驾
     *
     * 官方规则：护驾令"其他魏势力角色选择是否打出闪"，所有魏势力角色都会被询问。
     * 但 AI 应基于身份智能决策：反贼/内奸 vs 主公 = 敌对时，应拒绝帮忙。
     *
     * @returns {Promise<{playShan: boolean, shanCard: Card|null, convertedBy: string|null}>}
     */
    async _askHelperForShan(helper, lord, ctx) {
        const hasLongdan = helper.hasSkill?.('龙胆') || helper.skills?.includes('龙胆');

        if (helper.isAI) {
            // 修复（2026-07-14，Bug 10）：AI helper 必须先判断与主公的阵营关系
            // 官方规则：所有魏势力角色都会被询问，但 AI 应基于身份智能决策
            // 反贼 vs 主公 = 敌对 → 拒绝帮忙
            // 内奸 vs 主公 = 敌对（内奸独自为战）→ 拒绝帮忙
            // 忠臣 vs 主公 = 友方 → 愿意帮忙
            const aiBrain = this.engine?.aiBrain;
            if (aiBrain && typeof aiBrain.isEnemy === 'function') {
                if (aiBrain.isEnemy(helper, lord)) {
                    return { playShan: false, shanCard: null, convertedBy: null };
                }
            }
            // AI 决策：手牌 > 1 或 hp > 1 时才帮忙出
            const shanCard = helper.handCards.find(c => c.key === 'shan');
            let possibleCard = shanCard;
            if (!possibleCard && hasLongdan) {
                const shaCard = helper.handCards.find(c => SHA_KEYS.includes(c.key));
                if (shaCard) possibleCard = shaCard;
            }
            if (possibleCard && (helper.handCards.length > 1 || helper.hp > 1)) {
                return {
                    playShan: true,
                    shanCard: possibleCard,
                    convertedBy: possibleCard.key === 'shan' ? null : 'longdan'
                };
            }
            return { playShan: false, shanCard: null, convertedBy: null };
        }

        // 人类玩家：发送响应请求
        const tc = TIMEOUT_CONFIG;
        const countdown = tc.COUNTDOWN_TIMES?.DEFAULT || 15;
        const respTimeout = tc.RESPONSE_TIMEOUTS?.DEFAULT || 15000;

        this.engine.emit('response_required', {
            playerId: helper.id,
            responseType: 'hujia_shan',
            reason: `${lord.name} 发动主公技【护驾】，是否帮忙打出【闪】？`,
            lordId: lord.id,
            sourceCard: ctx.card,
            timeout: countdown,
            gameState: this.engine.getGameState?.(helper.id)
        });

        const resp = await this.engine.waitForResponse?.(helper.id, 'hujia_shan', respTimeout);

        if (resp && (resp.response === 'shan' || resp.response === 'use' || resp.response === 'hujia_shan')) {
            let shanCard = resp.cardId ? helper.handCards.find(c => c.id === resp.cardId) : null;
            let convertedBy = null;
            if (!shanCard) shanCard = helper.handCards.find(c => c.key === 'shan');
            if (!shanCard && hasLongdan) {
                const longdanSha = helper.handCards.find(c => SHA_KEYS.includes(c.key));
                if (longdanSha) {
                    shanCard = longdanSha;
                    convertedBy = 'longdan';
                }
            }
            if (shanCard) {
                return { playShan: true, shanCard, convertedBy };
            }
        }
        return { playShan: false, shanCard: null, convertedBy: null };
    }
}

/**
 * 护驾技能元数据
 */
export const HUJIA_META = {
    id: 'hujia',
    name: '护驾',
    source: SKILL_SOURCES.HERO,
    type: SKILL_TYPES.LORD,
    behavior: SKILL_BEHAVIORS.TRIGGER,
    targetType: 'SELF',
    triggers: ['askingForShan'],
    revealBehavior: 'prompt',  // 触发时由响应者决定
    description: '主公技，当你需要打出【闪】时，你可以令其他魏势力角色选择是否打出一张【闪】（视为由你打出）。',
    heroId: 'caocao'
};
