/**
 * JijiangSkill - 激将（刘备 - 主公技）
 *
 * 技能描述：主公技，当你需要使用或打出一张【杀】时，你可以令其他蜀势力角色
 *          选择是否打出一张【杀】（视为由你使用或打出）；
 *          若有角色打出，此【杀】视为由该角色使用或打出。
 *
 * 技能类型：LordSkill（主公技） + TriggerSkill（触发型）
 * 触发方式：askingForSha 时点（2026-06-11 第 13 批）
 *
 * 设计说明（方案 E：技能类化迁移，第 13 批主公技）：
 * - **完全对称护驾**（askingForShan 时点 → 护驾）
 * - askingForSha 时点 → 激将（求杀）
 * - 修改 context.viaSkill / context.convertedBy / context._helper
 * - 与无双/咆哮/完杀/咆哮/定品等迁移一致
 * - **官方规则完全对齐**：
 *   - 仅蜀势力 + 仅刘备主公 + 仅自己需要杀时
 *   - 依次询问其他蜀势力角色
 *   - 第一个响应者的杀视为刘备的虚拟杀
 *   - 龙胆/武圣转换：闪/红色当杀
 *
 * 旧实现位置（已完全删除，2026-06-11 第 13 批）：
 * - SkillExecutor.executeJijiang (SkillExecutor.js:1737-1742, stub 保留以防反射调用)
 * - SkillExecutor.registerHandler('jijiang') 旧绑定 → 改为 lambda 返回错误
 * - GameEngine.handleTimingAskingForSha (GameEngine.js:6208, 已路由到 SkillRegistry)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'（UI 分类字段）
 * - 元数据已统一为 LORD 类型
 */

import { BaseSkill, SKILL_SOURCES, SKILL_TYPES, SKILL_BEHAVIORS, SHA_KEYS, isRedCard } from '../BaseSkill.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

export class JijiangSkill extends BaseSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: SKILL_TYPES.LORD,
            behavior: SKILL_BEHAVIORS.TRIGGER,
            triggers: ['askingForSha']
        }, engine);
    }

    /**
     * 杀响应流程：求杀时点
     * 与护驾完全对称（askingForShan → 护驾）
     *
     * @param {object} ctx - askingForSha context
     *   { player, sourcePlayer, card, responded, respondedBy, ... }
     * @param {Player} player - 当前需要杀的角色（刘备）
     */
    async onAskingForSha(ctx, player) {
        if (!ctx || !player || player.isDead) return;
        if (ctx.responded) return;  // 已有帮助者
        if (ctx.viaSkill === '激将') return;  // 已是激将触发的

        // 架构修复（triggerTiming 阶段2 按座次遍历所有玩家）：
        // 仅当"需要出杀的玩家"是激将拥有者时才触发，避免主公在其他玩家需要出杀时误发动激将
        if (!this.isOwnedBy(ctx.player)) return;

        // 仅刘备主公可发动激将
        if (!this._isValidLord(player)) return;

        // 找其他蜀势力角色
        const shuHelpers = this._findShuHelpers(player);
        if (shuHelpers.length === 0) return;

        // 暗双将模式：主公确认发动激将后亮将
        this.engine.checkAndRevealForSkill(player, '激将');

        this.engine.log(`${player.name} 发动【激将】，请求蜀国角色出杀`, 'skill', { playerId: player.id, skill: 'jijiang' });
        this.engine.emit('skill_activated', {
            playerId: player.id,
            skillId: 'jijiang',
            message: '激将：请求蜀国角色出杀',
            targets: shuHelpers.map(p => p.id),
            timestamp: Date.now()
        });

        // 依次询问蜀势力角色
        for (const helper of shuHelpers) {
            if (ctx.responded) break;

            // 快速跳过：没有可出的杀也没有可转换的
            if (!this._canProvideSha(helper)) continue;

            const response = await this._askHelperForSha(helper, player, ctx);
            if (response.playSha && response.shaCard) {
                // 消耗 helper 的手牌（官方规则：帮助者实际打出该牌，卡牌进入弃牌堆）
                // 修复无限循环 bug：原实现未消耗手牌，导致 helper 永远有杀可出，
                //   决斗 while(true) 循环无限交替（日志显示激将触发 38 万次）
                await this.engine.loseCardsFromHandAsync(helper, [response.shaCard], {
                    reason: 'use',
                    destination: 'discard',
                    silent: true,
                });
                // 标记 context 已响应 + 虚拟杀信息
                ctx.responded = true;
                ctx.respondedBy = helper.id;
                ctx.viaSkill = '激将';
                ctx.convertedBy = response.convertedBy || undefined;
                // 第 25 批修复（2026-07-09）：字段名与 ShaResponseSystem 对齐
                // 原代码用 _helper/_virtualSha（带下划线），但 ShaResponseSystem 读取 helper/virtualSha
                //   导致日志"??? 帮忙出【杀】"——helper 为 null，getPlayerLogName 返回 ???
                ctx.helper = helper;
                ctx.virtualSha = {
                    key: 'sha',
                    name: '杀',
                    type: 'basic',
                    _virtual: true,
                    _viaSkill: '激将',
                    _helperId: helper.id,
                    _convertedBy: response.convertedBy || undefined,
                    toJSON() {
                        return {
                            key: 'sha', name: '杀', type: 'basic',
                            _virtual: true, _viaSkill: '激将', _helperId: helper.id
                        };
                    }
                };
                return;  // 第一个响应者即结束
            }
        }
    }

    /**
     * AI 是否应该发动激将（v4 新增）
     *
     * 用户硬约束：被触发的 AI 玩家需判断主公是不是跟自己同一派
     * 判断逻辑：
     *   1. player 必须是刘备主公+蜀势力（即"主公是否蜀势力"判断）
     *   2. 场上必须有其他蜀势力角色可响应
     *   3. 至少有一个 helper 能提供杀（手牌有杀 / 龙胆闪当杀 / 武圣红牌当杀）
     *
     * 注：激将触发 askingForSha 时点，由 GameEngine 路由到本类的 onAskingForSha。
     *     aiShouldActivate 在 ActionDecisionEngine 收集候选时被调用（虽激将为触发型，
     *     本方法主要作为文档化的判断逻辑 + 未来扩展点）。
     *
     * @param {Player} player - 当前 AI 玩家（刘备主公）
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        if (!player || player.isDead) {
            return { activate: false, reason: 'dead' };
        }
        // 1. 必须是刘备主公+蜀势力
        if (!this._isValidLord(player)) {
            return { activate: false, reason: 'not_valid_lord' };
        }
        // 2. 场上必须有其他蜀势力角色可响应
        const shuHelpers = this._findShuHelpers(player);
        if (shuHelpers.length === 0) {
            return { activate: false, reason: 'no_shu_helpers' };
        }
        // 3. 至少有一个 helper 能提供杀
        const canProvideSha = shuHelpers.some(h => this._canProvideSha(h));
        if (!canProvideSha) {
            return { activate: false, reason: 'no_helper_with_sha' };
        }
        // 4. 迁移自 AIBrain.decideJijiang：杀使用前置条件（复用 BaseSkill._canUseShaNow）
        //    有有效杀目标 + 未达杀次数 + 手牌无杀（有杀时不需要激将）
        const shaCheck = this._canUseShaNow(player);
        if (!shaCheck.canUse) {
            return { activate: false, reason: shaCheck.reason };
        }
        return { activate: true, reason: 'shu_lord_with_helpers' };
    }

    /**
     * 检查玩家是否是刘备主公 + 蜀势力
     */
    _isValidLord(player) {
        if (!player.hasSkill?.('激将') && !player.skills?.includes('激将')) return false;
        if (player.role !== 'lord') return false;
        if (player.faction !== 'shu') return false;
        if (player.heroKey !== 'liubei') return false;
        return true;
    }

    /**
     * 找场上其他蜀势力角色
     */
    _findShuHelpers(player) {
        return (this.engine?.players || []).filter(p =>
            p.id !== player.id && !p.isDead && p.faction === 'shu'
        );
    }

    /**
     * 检查 helper 是否能提供杀（手牌有杀 + 可转换的）
     */
    _canProvideSha(helper) {
        const hand = helper.handCards || [];
        // 1. 直接有杀
        if (hand.some(c => SHA_KEYS.includes(c.key))) return true;
        // 2. 龙胆：闪可当杀
        if (helper.hasSkill?.('龙胆') || helper.skills?.includes('龙胆')) {
            if (hand.some(c => c.key === 'shan')) return true;
        }
        // 3. 武圣：红色可当杀
        if (helper.hasSkill?.('武圣') || helper.skills?.includes('武圣')) {
            // P0-2 修复（2026-07-22）：复用 isRedCard 公共辅助函数，消除内联重复
            //   原内联检查 c.color === 'red' 有同 isRedCard 一样的模板色字段 bug
            if (hand.some(c => isRedCard(c))) return true;
        }
        return false;
    }

    /**
     * 询问 helper 是否出杀响应激将
     * @returns {Promise<{playSha: boolean, shaCard: Card|null, convertedBy: string|null}>}
     */
    async _askHelperForSha(helper, lord, ctx) {
        const hasLongdan = helper.hasSkill?.('龙胆') || helper.skills?.includes('龙胆');
        const hasWusheng = helper.hasSkill?.('武圣') || helper.skills?.includes('武圣');

        if (helper.isAI) {
            // AI 决策：优先直接出杀 > 龙胆 > 武圣
            const aiResp = this.engine.getAIResponse(helper, 'sha');
            if (aiResp && aiResp.response === 'sha' && aiResp.cardId) {
                const shaCard = helper.handCards.find(c => c.id === aiResp.cardId);
                if (shaCard) {
                    return { playSha: true, shaCard, convertedBy: aiResp.convertedBy || null };
                }
            }
            return { playSha: false, shaCard: null, convertedBy: null };
        }

        // 人类玩家：发送响应请求
        const tc = TIMEOUT_CONFIG;
        const countdown = tc.COUNTDOWN_TIMES?.DEFAULT || 15;
        const respTimeout = tc.RESPONSE_TIMEOUTS?.DEFAULT || 15000;

        this.engine.emit('response_required', {
            playerId: helper.id,
            responseType: 'jijiang_sha',
            reason: `${lord.name} 发动主公技【激将】，是否帮忙打出【杀】？`,
            lordId: lord.id,
            sourceCard: ctx.card,
            timeout: countdown,
            gameState: this.engine.getGameState?.(helper.id)
        });

        const resp = await this.engine.waitForResponse?.(helper.id, 'jijiang_sha', respTimeout);

        if (resp && (resp.response === 'sha' || resp.response === 'use' || resp.response === 'jijiang_sha')) {
            let shaCard = resp.cardId ? helper.handCards.find(c => c.id === resp.cardId) : null;
            let convertedBy = null;
            if (!shaCard) shaCard = helper.handCards.find(c => SHA_KEYS.includes(c.key));
            if (!shaCard && hasLongdan) {
                const shanCard = helper.handCards.find(c => c.key === 'shan');
                if (shanCard) { shaCard = shanCard; convertedBy = 'longdan'; }
            }
            if (!shaCard && hasWusheng) {
                // P0-2 修复（2026-07-22）：复用 isRedCard 公共辅助函数
                const redCard = helper.handCards.find(c => isRedCard(c));
                if (redCard) { shaCard = redCard; convertedBy = 'wusheng'; }
            }
            if (shaCard) {
                return { playSha: true, shaCard, convertedBy };
            }
        }
        return { playSha: false, shaCard: null, convertedBy: null };
    }
}

/**
 * 激将技能元数据
 */
export const JIJIANG_META = {
    id: 'jijiang',
    name: '激将',
    source: SKILL_SOURCES.HERO,
    type: SKILL_TYPES.LORD,
    behavior: SKILL_BEHAVIORS.TRIGGER,
    targetType: 'SELF',
    triggers: ['askingForSha'],
    revealBehavior: 'prompt',  // 触发时由响应者决定
    description: '主公技，当你需要使用或打出一张【杀】时，你可以令其他蜀势力角色选择是否打出一张【杀】（视为由你使用或打出）。',
    heroId: 'liubei'
};
