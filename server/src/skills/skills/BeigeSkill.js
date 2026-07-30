/**
 * BeigeSkill - 悲歌（蔡文姬）
 *
 * 技能描述：当一名角色受到【杀】造成的伤害后，若其存活，你可以弃置一张牌，
 *           令其进行判定：黑桃，伤害来源翻面；红桃，其回复1点体力；
 *           方块，其摸两张牌；梅花，伤害来源弃置两张牌。
 *
 * 技能类型：ActiveSkill（"可以"语义主动发动）+ 触发型
 * 触发时点：afterDamage（受到【杀】造成的伤害后时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 15 批 15.4）：
 * - 完美复刻 GameEngine 内联触发代码（line 5630-5656）+ SkillExecutor.executeBeige 旧实现（1707-1857）
 * - **官方规则完全对齐**（2026-06-12 用户硬约束审核）：
 *   - ✅ 当一名角色受到【杀】（含火杀/雷杀）造成的伤害后
 *   - ✅ 若其存活（target.isDead 守卫）
 *   - ✅ 你可以弃置一张牌（手牌或装备）
 *   - ✅ 令其进行判定：黑桃/红桃/方块/梅花 4 种效果
 *   - ✅ "可以"语义 → 询问玩家
 *   - ✅ revealBehavior = 'prompt'（与元数据一致）
 * - **P5 摸牌流程统一**（2026-06-11）：方块摸 2 张走 drawCardsAsync 触发完整 6 个时点
 *   **修复 v2 报告 P0 BUG**：旧实现走 e.deck.draw() + e.gainCardsAsync（不走 6 个时点）
 *
 * 死代码清理（已完成，2026-06-12 第 15 批）：
 * - GameEngine 中悲歌内联触发代码（line 5630-5656，26 行）完全删除
 * - 改为统一 dispatchTiming('afterDamage', context, target) 路由
 * - SkillExecutor.executeBeige (SkillExecutor.js:1707-1857) 150 行内联代码完全删除
 * - SkillExecutor.registerHandler('beige') 旧绑定 → 改为 lambda 返回错误
 * - OnlineSkillHandler.executeBeige (OnlineSkillHandler.js:157-...) 旧实现完全删除
 *
 * AI 决策（用户决定 2026-06-12：智能 AI）：
 * - 发动条件：手牌 >= 1（至少有可弃的牌）
 * - 选弃牌：价值最低的 1 张（手牌中排序：basic < trick < equip）
 * - 收益预估：方块（摸 2 张）> 红桃（回 1 血）> 梅花（弃 source 2 张）> 黑桃（source 翻面）
 * - 注意：手牌 < 2 时不发动（避免自损）
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md 第 15 批记录）：
 * - 客户端 trigger='afterDamage'（与服务端元数据一致）
 * - 客户端 GameResponseDialog.js:632 处理响应
 * - 客户端 Game_check.js:7377-7450 完整实代码
 *
 * ⚠️ 武将归属说明：shared/heroes.js 中蔡文姬的数据 key 为 'caimao'（历史遗留 pinyin 拼写），
 *    官方三国杀中【悲歌】属于蔡文姬，heroId='caimao' 指向蔡文姬数据，正确无需修改
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';

export class BeigeSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: 'active',
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['afterDamage']
        }, engine);
    }

    /**
     * 暗将状态下允许时点触发（2026-07-25 架构修复）
     * 悲歌亮将时机=任意角色受杀伤害后询问发动（onAfterDamage 内部 checkAndRevealForSkill 亮将）
     * 重写返回 true，让 _collectTimingCandidates 的 isHidden 守卫放行
     */
    shouldDispatchWhenHidden() {
        return true;
    }

    /**
     * 受到【杀】造成的伤害后时点：悲歌发动
     * @param {object} ctx - afterDamage 上下文
     *   - target: 受到伤害的角色
     *   - source: 伤害来源
     *   - damage: 伤害值
     *   - damageType: 伤害类型（'normal'/'fire'/'thunder'）
     *   - lastDamageCard: 造成伤害的牌（含 key='sha'/'huosha'/'leisha'）
     * @param {Player} self - 悲歌拥有者（蔡茂，可能等于 target）
     */
    async onAfterDamage(ctx, self) {
        if (!self || self.isDead) return;
        if (!self.hasSkill('悲歌')) return;

        const e = this.engine;
        const { target, source, damage, lastDamageCard } = ctx || {};
        if (!target || target.isDead) return;  // 守卫：目标存活

        // 1. 守卫：必须是【杀】造成的伤害（含火杀/雷杀）
        const damageCardKey = lastDamageCard?.key;
        if (damageCardKey !== 'sha' && damageCardKey !== 'huosha' && damageCardKey !== 'leisha') {
            return;
        }

        // 2. 守卫：自己有可弃置的牌（手牌或装备）
        const handCards = self.handCards || [];
        const equipCards = self.equipments ? Object.values(self.equipments).filter(eq => eq !== null) : [];
        if (handCards.length === 0 && equipCards.length === 0) return;

        // 3. 询问（"可以"语义）
        const useBeige = await e.askSkillUse(self, {
            responseType: 'beige',
            skillName: '悲歌',
            reason: `${target.name} 受到杀伤害，是否发动【悲歌】弃置一张牌令其判定？`,
            sourcePlayerId: target.id
        });
        if (!useBeige) return;

        // 4. 选 1 张牌弃置（手牌或装备）
        const cardIdResp = await e.requestPlayerChoice(self, 'beige_card', {
            emitData: {
                reason: '发动【悲歌】，请选择一张手牌或装备弃置',
                availableCardIds: [
                    ...handCards.map(c => c.id),
                    ...equipCards.map(c => c.id)
                ]
            },
            aiChoice: () => {
                // AI 选价值最低的牌（手牌优先 basic < trick < equip，装备次选）
                if (handCards.length > 0) {
                    const sorted = [...handCards].sort((a, b) => {
                        const typeOrder = { basic: 0, trick: 1, equip: 2 };
                        return (typeOrder[a.type] || 0) - (typeOrder[b.type] || 0);
                    });
                    return { cardId: sorted[0].id, isEquip: false };
                }
                return { cardId: equipCards[0].id, isEquip: true };
            }
        });
        if (!cardIdResp || !cardIdResp.cardId) return;

        let discardCard = handCards.find(c => c.id === cardIdResp.cardId);
        let isEquipCard = false;
        if (!discardCard) {
            const slot = ['weapon', 'armor', 'horseMinus', 'horsePlus'].find(s => self.equipments[s]?.id === cardIdResp.cardId);
            if (slot) {
                discardCard = self.equipments[slot];
                isEquipCard = true;
            }
        }
        if (!discardCard) return;

        // 5. 暗双将亮将
        e.checkAndRevealForSkill(self, '悲歌');

        // 6. 弃置选中的牌（先输出日志，再实际弃置 — 保证落英等 afterCardDiscarded 时点触发的日志在弃牌日志之后）
        e.log(`${e.getPlayerLogName(self)} 弃置了${Utils.formatCard(discardCard)}`, 'card', { playerId: self.id });
        await e.discardCard(self, discardCard, { reason: 'beige', from: isEquipCard ? 'equip' : 'hand', silentLog: true });

        // 7. 判定（performJudge）
        // 官方规则对齐（2026-07-09 用户确认）：悲歌"令其进行判定"中的"其"指受伤害目标
        // 所以判定执行人是 target（受伤害者），不是 self（蔡文姬）
        const beigeJudgeCard = { name: '悲歌', key: 'beige', toJSON: () => ({ name: '悲歌', key: 'beige' }) };
        const judgeCard = await e.performJudge(target, beigeJudgeCard);
        if (!judgeCard) return;

        const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;

        // 第 27 批修复（2026-07-09）：技能激活日志在效果执行之前输出（声明在前、执行在后）
        // 原实现：先 _applyBeigeEffect（含翻面日志）后输出技能激活日志 → 时序颠倒
        // 修复：按 suitName 预映射效果名，先输出技能日志，再执行效果
        const EFFECT_NAMES_BY_SUIT = { spade: '翻面', heart: '回血', diamond: '摸牌', club: '弃牌' };
        const effectName = EFFECT_NAMES_BY_SUIT[suitName] || '未知';
        e.log(`${e.getPlayerLogName(self)} 发动【悲歌】，判定为${Utils.formatSuit(suitName)}，效果：${effectName}`, 'skill', {
            playerId: self.id,
            skill: 'beige',
            targetId: target.id,
            sourceId: source?.id,
            suit: suitName
        });

        const effect = await this._applyBeigeEffect(target, source, suitName, e, damage);

        // 8. 事件
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'beige',
            targets: [target.id],
            result: { success: true, triggered: true, effect, suit: suitName, judgeCard: judgeCard.toJSON ? judgeCard.toJSON() : judgeCard },
            timestamp: Date.now()
        });
    }

    /**
     * 悲歌判定效果（4 种花色）
     * 第 31 批 P31b（2026-06-15）：改为 async 内部用 await healSystem.healAsync
     * @returns {Promise<string>} 效果描述
     */
    async _applyBeigeEffect(target, source, suitName, e, damage) {
        if (suitName === 'spade') {
            // 黑桃：伤害来源翻面
            // 修复（2026-07-27 Bug3）：原直接操作 source.flipped 绕过 FlipStateSystem 统一入口，
            //   违反"让入口尽量统一"硬约束；且不触发 beforeFlip/afterFlip 时点，
            //   订阅这些时点的技能无法响应。改为调 toggleFlipAsync（与 FangzhuSkill/DingpinSkill 一致）
            if (source && !source.isDead) {
                await e.flipStateSystem.toggleFlipAsync(source, {
                    reason: 'beige',
                    skill: 'beige',
                    source: target  // 悲歌的发动者是 target（受伤害者）
                });
            }
            return 'flip';
        } else if (suitName === 'heart') {
            // 红桃：其回复 1 点体力（统一调 HealSystem.healAsync）
            // 第 31 批 P31b（2026-06-15）：不再硬编码 target.hp = Math.min(...)
            // 第 30 批修复（2026-07-09）：移除 skipLog: true，让 HealSystem 输出回血日志
            //   原注释"保留下方统一 system 日志"但下方并无统一日志，导致回血日志缺失
            if (target.hp < target.maxHp) {
                await e.healSystem.healAsync(target, source, 1, {
                    reason: 'beige',
                    skill: 'beige'
                });
            }
            return 'heal';
        } else if (suitName === 'diamond') {
            // 方块：其摸两张牌（**走 P5 统一入口 drawCardsAsync 触发完整 6 个时点**）
            // 第 30 批修复（2026-07-09）：移除 IIFE，改为 await，确保摸牌在技能效果内完成
            //   原 IIFE 不 await 导致异步执行，可能在技能日志之前或之后输出摸牌日志，时序混乱
            await e.drawCardsAsync(target, 2, { phase: 'skill', reason: 'beige_diamond' });
            return 'draw';
        } else if (suitName === 'club') {
            // 梅花：伤害来源弃置两张牌
            if (source && !source.isDead) {
                const sourceHand = source.handCards || [];
                const sourceEquip = source.equipments ? Object.values(source.equipments).filter(eq => eq !== null) : [];
                const allSourceCards = [...sourceHand, ...sourceEquip];
                const maxDiscard = Math.min(2, allSourceCards.length);
                if (maxDiscard > 0) {
                    // 第 30 批修复（2026-07-09）：移除 IIFE，改为 await
                    //   原 IIFE 不 await 导致异步执行，requestPlayerChoice 可能在技能效果之后才完成
                    const cardIdsResp = await e.requestPlayerChoice(source, 'beige_club_discard', {
                        emitData: {
                            reason: `【悲歌】判定为梅花，请选择${maxDiscard}张牌弃置（手牌/装备）`,
                            availableCardIds: allSourceCards.map(c => c.id),
                            maxDiscard
                        },
                        aiChoice: () => {
                            // AI 选价值最低的 maxDiscard 张
                            const sorted = [...allSourceCards].sort((a, b) => {
                                const typeOrder = { basic: 0, trick: 1, equip: 2 };
                                return (typeOrder[a.type] || 0) - (typeOrder[b.type] || 0);
                            });
                            return { cardIds: sorted.slice(0, maxDiscard).map(c => c.id) };
                        }
                    });
                    if (cardIdsResp && cardIdsResp.cardIds) {
                        // 先收集要弃置的牌（不实际弃置），用于汇总日志
                        const discardInfos = [];
                        for (const cid of cardIdsResp.cardIds.slice(0, maxDiscard)) {
                            let c = sourceHand.find(cc => cc.id === cid);
                            let isEq = false;
                            if (!c) {
                                const slot = ['weapon', 'armor', 'horseMinus', 'horsePlus'].find(s => source.equipments[s]?.id === cid);
                                if (slot) {
                                    c = source.equipments[slot];
                                    isEq = true;
                                }
                            }
                            if (c) {
                                discardInfos.push({ card: c, isEq });
                            }
                        }
                        // 先输出汇总日志（保证落英等 afterCardDiscarded 时点触发的日志在弃牌日志之后）
                        if (discardInfos.length > 0) {
                            const cards = discardInfos.map(d => d.card);
                            e.log(`${e.getPlayerLogName(source)} 因【悲歌】梅花效果，弃置了${cards.length}张牌：${cards.map(c => Utils.formatCard(c)).join('、')}`, 'card', {
                                playerId: source.id,
                                cards: cards.map(c => c.toJSON ? c.toJSON() : c),
                                reason: 'beige_club'
                            });
                            // 实际弃置（silentLog: true，汇总日志已说明）
                            for (const info of discardInfos) {
                                await e.discardCard(source, info.card, { reason: 'beige', from: info.isEq ? 'equip' : 'hand', silentLog: true });
                            }
                        }
                    }
                }
            }
            return 'discard';
        }
        return 'unknown';
    }

    /**
     * AI 决策：手牌 >= 1 时考虑发动
     * 智能策略：
     *   - 只对队友（含自己）受到杀伤害时发动（不帮敌人判定）
     *   - 手牌 < 2 时不发动（避免自损），手牌 >= 2 时优先发动
     *   - 伤害来源已死亡时不发动（H2 修复：避免梅花效果无法执行导致白白弃成本牌）
     *
     * H2 修复背景：
     *   铁索连环传导伤害时，source 可能先于 target 死亡（自伤或刚烈反伤致死）。
     *   悲歌梅花效果需 source 弃 2 张牌，若 source 已死则效果无法执行，
     *   但发动者仍需弃成本牌，造成无效发动损失。
     *   修复方案 B（用户确认）：在 aiShouldActivate 增加 source 存活检查，
     *   让 AI 在 source 已死时不发动悲歌（仅 AI 场景，人类玩家仍可自行决策）。
     *
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        if (player.isDead) return { activate: false, reason: 'dead' };

        // H2 修复：伤害来源已死亡时不发动（避免梅花效果无法执行导致白白弃成本牌）
        // 注：悲歌黑桃（翻面 source）/梅花（source 弃牌）效果作用于 source，
        //     source 已死时这些效果无法执行；红桃/方块虽作用于 target，但悲歌发动前无法预知判定花色，
        //     从风险收益比考虑，source 已死时不应发动
        const source = context?.source;
        if (source && source.isDead) {
            return { activate: false, reason: 'source_dead' };
        }

        // 只对队友（含自己）受到杀伤害时才发动
        // 悲歌令受伤害者判定，对敌人发动等于帮敌人判定（可能回血），不划算
        // 修复：context.target 才是受伤害者（原代码误用 context.source）
        const injuredPlayer = context?.target;
        if (injuredPlayer && injuredPlayer.id !== player.id) {
            if (!this.isAlly(player, injuredPlayer)) {
                return { activate: false, reason: 'not_ally_injured' };
            }
        }

        const handCards = player.handCards || [];
        const equipCards = player.equipments ? Object.values(player.equipments).filter(eq => eq !== null) : [];
        if (handCards.length === 0 && equipCards.length === 0) {
            return { activate: false, reason: 'no_card' };
        }
        // 手牌 < 2 时不发动（避免自损）
        if (handCards.length < 2 && equipCards.length === 0) {
            return { activate: false, reason: 'too_few_cards' };
        }
        return { activate: true, reason: 'beige_smart' };
    }
}

export const BEIGE_META = {
    id: 'beige',
    name: '悲歌',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'ALLY',
    triggers: ['afterDamage'],
    revealBehavior: 'prompt',
    description: '当一名角色受到【杀】造成的伤害后，若其存活，你可以弃置一张牌，令其进行判定：黑桃，伤害来源翻面；红桃，其回复1点体力；方块，其摸两张牌；梅花，伤害来源弃置两张牌',
    heroId: 'caimao',  // 蔡文姬（数据 key 为 caimao，历史遗留 pinyin 拼写）
    isLordSkill: false
};
