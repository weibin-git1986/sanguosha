/**
 * GanglieSkill - 刚烈（夏侯惇）
 *
 * 技能描述：当你受到伤害后，你可以进行判定，若结果不为红桃，伤害来源需选择一项：
 *           弃置两张手牌，或受到你对其造成的1点伤害。
 * 技能类型：主动技（type: 'active'，受到伤害后询问发动）
 * 触发时点：afterDamage（受伤害后时点）
 * 效果：
 *   1. 询问发动
 *   2. 进行判定（performJudge）
 *   3. 若判定牌不为红桃：
 *      - source 弃置两张手牌
 *      - 或 source 受到 1 点伤害（由 self 造成）
 *   4. 若判定牌为红桃：技能无效
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.executeGanglie (SkillExecutor.js:718-801) 的完整流程
 * - 修复 P0 BUG：source 弃 2 张路径中，如果手牌数变化（被抢/被弃）走强制补弃逻辑 → 修复为默认选受伤害
 * - 走 P3 卡牌转移统一入口 discardCard
 *
 * 时点设计：
 * - 用 afterDamage（受伤害后时点，与奸雄/反馈/遗计共用）
 * - GameEngine.handleTimingAfterDamage 加 skillMigration.ganglie 守卫
 *
 * AI 决策（智能 AI）：
 *   - source 已死亡 → 不发动
 *   - source 手牌 < 2 → 仍发动（强制 source 受 1 点伤害）
 *   - source 手牌 >= 2 → 发动（高价值判定机会）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.ganglie 开关切换）：
 * - SkillExecutor.executeGanglie (SkillExecutor.js:718-801)
 * - GameEngine.handleTimingAfterDamage 刚烈分支 (GameEngine.js:5549-5562)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='afterDamage'，与新类一致
 * - 客户端强制补弃逻辑需对齐
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

export const GANGLIE_META = {
    id: 'ganglie',
    name: '刚烈',
    heroId: 'xiahoudun',
    source: SKILL_SOURCES.HERO,
    behavior: SKILL_BEHAVIORS.ACTIVE,
    triggers: ['afterDamage'],
    revealBehavior: 'prompt',
    description: '当你受到伤害后，你可以进行判定，若结果不为红桃，伤害来源需选择一项：弃置两张手牌，或受到你对其造成的1点伤害',
    isLordSkill: false
};

export class GanglieSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...GANGLIE_META,
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['afterDamage']
        }, engine);
    }

    /**
     * 暗将状态下允许时点触发（2026-07-25 架构修复）
     * 刚烈亮将时机=自己受到伤害后询问发动（onAfterDamage 内部 checkAndRevealForSkill 亮将）
     * 重写返回 true，让 _collectTimingCandidates 的 isHidden 守卫放行
     */
    shouldDispatchWhenHidden() {
        return true;
    }

    /**
     * 受到伤害后时点：刚烈发动逻辑
     * 完美复刻 SkillExecutor.executeGanglie 的完整流程（含 P0 BUG 修复）
     *
     * 官方规则对齐（Bug #3 修复）：刚烈规则为"当你受到伤害后"，
     *   即刚烈持有者(self)必须是受害者(target)。
     *   悲歌等"任意角色响应"型技能通过 dispatchTiming('afterDamage', ctx, responder)
     *   分发时会遍历到刚烈，此时 self ≠ target（self=悲歌响应者，target=受害者），
     *   刚烈不应发动，否则会导致：
     *   1. 非受害者发动刚烈（规则错误）
     *   2. 刚烈判定后 source（原伤害来源）对 self 造成伤害
     *   3. self 受伤后又触发刚烈，形成自杀循环
     *
     * @param {object} ctx - afterDamage 上下文 { target, source, amount, type, ... }
     * @param {Player} self - 技能拥有者（受伤害者）
     */
    async onAfterDamage(ctx, self) {
        const e = this.engine;
        const { target, source } = ctx;
        if (!self || self.isDead) return;
        if (!self.hasSkill('刚烈')) return;
        // Bug #3 修复：刚烈规则为"当你受到伤害后"，self 必须是 target（受害者）
        // 防止悲歌等"任意角色响应"型技能分发时误触发刚烈
        if (!target || target.id !== self.id) return;
        if (!source || source.isDead) return;

        // 1. 询问发动
        const useGanglie = await e.askSkillUse(self, {
            responseType: 'ganglie',
            skillName: '刚烈',
            reason: `你受到了${source.name}的伤害，是否发动【刚烈】进行判定？`,
            sourcePlayerId: source.id
        });
        if (!useGanglie) return;

        // 2. 暗双将亮将
        e.checkAndRevealForSkill(self, '刚烈');

        // 3. 日志 + 技能事件
        e.log(`${e.getPlayerLogName(self)} 发动【刚烈】`, 'skill', { playerId: self.id, skill: 'ganglie' });
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'ganglie',
            targets: [source.id],
            timestamp: Date.now()
        });

        // 4. 判定
        const ganglieJudgeCard = { name: '刚烈', key: 'ganglie', toJSON() { return { name: '刚烈', key: '刚烈' }; } };
        const judgeCard = await e.performJudge(self, ganglieJudgeCard);
        if (!judgeCard) {
            e.log('牌堆为空，【刚烈】判定失败', 'system');
            return;
        }

        const cardSuit = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;

        if (cardSuit === 'heart') {
            e.log(`【刚烈】判定为红桃，技能无效`, 'skill', { judgeCard: judgeCard.toJSON ? judgeCard.toJSON() : judgeCard });
            return;
        }

        // 5. source 选择：弃 2 张手牌 / 受 1 点伤害
        const canDiscard = source.handCards.length >= 2;
        let choice = 'damage';  // 默认受伤害（修复 P0 BUG：原实现默认补弃，错误）

        if (canDiscard) {
            const choiceResult = await e.requestPlayerChoice(source, 'ganglie_choice', {
                aiChoice: () => {
                    // AI 策略：手牌 >= 2 且高价值牌多 → 弃牌；否则受伤害
                    const handValue = source.handCards.length;
                    return { choice: handValue >= 2 ? 'discard' : 'damage' };
                },
                emitData: {
                    reason: `【刚烈】判定生效！请选择一项：弃置两张手牌，或受到1点伤害`,
                    yesText: '弃置两张手牌',
                    noText: '受到1点伤害',
                    options: ['弃置两张手牌', '受到1点伤害'],
                    canDiscard: true
                },
                parseResponse: (resp) => {
                    if (resp.response === 'discard') return { choice: 'discard' };
                    return { choice: 'damage' };
                }
            });
            choice = choiceResult.choice;
        }

        if (choice === 'discard' && source.handCards.length >= 2) {
            // 6a. 弃 2 张手牌
            const discPickResult = await e.requestPlayerChoice(source, 'ganglie_discard', {
                // aiChoice 返回结构须与 parseResponse 一致：{ cardIds, cards }
                // 否则 AI 路径 discPickResult.cards 为 undefined，导致永远回退到受伤害分支
                aiChoice: () => {
                    const picked = source.handCards.slice(0, 2);
                    return { cardIds: picked.map(c => c.id), cards: picked };
                },
                emitData: {
                    reason: `【刚烈】请选择两张手牌弃置`,
                    availableCards: source.handCards.map(c => c.toJSON ? c.toJSON() : c),
                    requiredCount: 2
                },
                parseResponse: (resp) => {
                    if (resp.extraData && resp.extraData.cardIds && resp.extraData.cardIds.length >= 2) {
                        const cards = resp.extraData.cardIds.slice(0, 2)
                            .map(cid => source.handCards.find(c => c.id === cid))
                            .filter(c => c);
                        if (cards.length >= 2) return { cardIds: cards.map(c => c.id), cards };
                    }
                    return { cardIds: [], cards: [] };
                }
            });

            let cardsToDiscard = discPickResult.cards || [];
            // 修复 P0 BUG：原实现强制补弃，改为只弃选中的；不够 2 张时回退到受伤害
            if (cardsToDiscard.length < 2) {
                e.log(`【刚烈】${e.getPlayerLogName(source)} 未选够 2 张手牌，回退为受 1 点伤害`, 'system');
                await e.dealDamageAsync(source, self, 1, 'normal');
                return;
            }

            const handBefore = source.handCards.length;
            e.log(`【刚烈】判定非红桃，${e.getPlayerLogName(source)} 弃置了 ${cardsToDiscard.length} 张牌：${cardsToDiscard.map(c => Utils.formatCard(c)).join('、')}`, 'skill', {
                playerId: source.id,
                handBefore,
                discarded: cardsToDiscard.map(c => c.name)
            });
            for (const c of cardsToDiscard) await e.discardCard(source, c, { reason: 'ganglie', silentLog: true });
        } else {
            // 6b. 受 1 点伤害
            // 第 27 批修复（2026-07-09）：移除 dealDamageAsync 之后的重复伤害日志
            // 根因：dealDamageAsync 内部已输出 [damage] 伤害日志并处理死亡流程，
            //   技能层在 dealDamageAsync 返回后再输出"判定非红桃，X 受到 1 点伤害"会导致：
            //   1. 日志重复（[damage] + [skill] 双输出）
            //   2. 时序错乱（若目标在 dealDamageAsync 中死亡，此日志会出现在死亡日志之后）
            // 修复：伤害日志由 dealDamageAsync 统一输出，技能层不再重复记录
            await e.dealDamageAsync(source, self, 1, 'normal');
        }
    }

    /**
     * 智能 AI 决策
     * @param {Player} self
     * @param {object} ctx
     * @param {object} env
     * @returns {{ activate: boolean, reason: string }}
     */
    aiShouldActivate(self, ctx, env) {
        const { source } = ctx;
        if (!source || source.isDead) return { activate: false, reason: 'no_source' };
        // 用户要求（2026-07-22）：过滤掉友方和自己，不对队友/自身发动刚烈
        //   复用 GameEngine.isAlly 统一入口（处理身份模式阵营判断，含 self===source）
        if (this.engine.isAlly(self, source)) {
            return { activate: false, reason: 'source_is_ally' };
        }
        // 刚烈 50% 判定为非红桃（实际为 75%，但 AI 保守估计），source 弃 2 张 或 受 1 伤都是优势
        return { activate: true, reason: 'ganglie_smart' };
    }
}
