/**
 * LuanjiSkill - 乱击（袁绍）
 *
 * 技能描述：出牌阶段，你可以将两张相同花色的手牌当【万箭齐发】使用。
 * 技能类型：主动技 + **卡牌转换技能**（isConvert=true，第 6 个 isConvert 技能）
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 * 转换协议：
 *   - canConvert: 该卡是否在手牌中存在同花色配对（同一花色≥2张）
 *   - getConvertTo: 'wanjian'（万箭齐发，CARD_TEMPLATES 实际 key）
 *   - getConvertibleCards: 手牌中**可参与配对**的牌（去重）
 *
 * 设计说明（方案 E：技能类化迁移，第 14 批）：
 * - 完美复用 e.executeAOE（万箭齐发效果：全员需出闪）
 * - 转换协议 4 个标准接口全部重写
 * - 源牌 2 张：同花色对子（修复 v2:211 "只弃 1" bug）
 * - AI 决策：手牌有 2 张同花色对子 + ≥2 个敌对 → 发动
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动技能时，与制衡/奇袭/青囊/国色/连环共用）
 * - 客户端 trigger 字段是 'cardConvert'（保留给 UI 用）
 * - 服务端类化用 onActivateSkill
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.luanji 开关切换）：
 * - SkillExecutor.executeLuanji (SkillExecutor.js:1493-1552, v2:211 bug)
 *   - **bug**: 兜底 `cards = player.handCards.slice(0, 2)` 不检查同花色
 *   - **修复**: 强制要求同花色对子
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='cardConvert' 是给 UI 用的，保留
 * - 服务端类化用 onActivateSkill
 * - 客户端需补【同花色对子】过滤（v2:211 旧实现缺此过滤）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';
import { Utils } from '../../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';

export class LuanjiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动技能时
        }, engine);

        // 卡牌转换协议：乱击是卡牌转换技能
        this._isConvert = true;
    }

    // ============================================
    // 卡牌转换协议（2026-06-10 设计）
    // ============================================

    /** 标记此技能为卡牌转换技能 */
    get isConvert() {
        return this._isConvert;
    }

    /**
     * 乱击转换条件：当前手牌中是否有同花色配对
     * 方案 D（2026-06-11）：支持多态参数 cardOrCards
     * - 单卡（card）：返回该卡是否"能找到同花色另一张"配对
     * - 数组（cards）：返回该数组是否能组成同花色对子
     *   - 2 张：必须同花色 + 都在手牌中
     *   - 其它长度：false
     */
    canConvert(cardOrCards, player) {
        if (!cardOrCards || !player || !player.handCards) return false;
        const cards = Array.isArray(cardOrCards) ? cardOrCards : [cardOrCards];
        if (cards.length === 0) return false;

        // 多卡：必须正好 2 张,且同花色 + 都在手牌中
        if (cards.length === 2) {
            const [a, b] = cards;
            if (!a || !b) return false;
            if (!player.handCards.some(h => h.id === a.id)) return false;
            if (!player.handCards.some(h => h.id === b.id)) return false;
            if (a.id === b.id) return false;  // 同一张牌不能配对
            return this._getSuitName(a) === this._getSuitName(b);
        }

        // 其它长度：false（乱击必须正好 2 张）
        if (cards.length !== 1) return false;

        // 单卡：返回该卡是否"能找到同花色另一张"配对
        const card = cards[0];
        if (!card) return false;
        const suit = this._getSuitName(card);
        if (!suit) return false;
        // 同一花色≥2 张(且至少有 1 张 ≠ 当前卡)
        return player.handCards.filter(c => c.id !== card.id && this._getSuitName(c) === suit).length >= 1;
    }

    /**
     * 获取该玩家手牌中可被乱击转换的牌（手牌中所有"可参与同花色配对"的牌）
     * - 同一花色≥2 张：返回所有该花色的牌（不重复）
     * - 同一花色 <2 张：不返回该花色的牌
     */
    getConvertibleCards(player) {
        if (!player || !player.handCards) return [];
        const suitGroups = {};
        for (const c of player.handCards) {
            const suit = this._getSuitName(c);
            if (!suit) continue;
            (suitGroups[suit] = suitGroups[suit] || []).push(c);
        }
        // 仅返回有配对的花色的所有牌
        return Object.values(suitGroups).filter(g => g.length >= 2).flat();
    }

    /**
     * 方案 D 新增：获取所有【同花色对子】组合
     * - 返回 [[c1, c2], [c3, c4], ...] 形式
     * - 同一花色 N 张 → C(N,2) = N*(N-1)/2 个组合
     * - 用于客户端 UI 展示"可发动的所有配对" + 服务端快速选择
     */
    getConvertibleGroups(player) {
        if (!player || !player.handCards) return [];
        const suitGroups = {};
        for (const c of player.handCards) {
            const suit = this._getSuitName(c);
            if (!suit) continue;
            (suitGroups[suit] = suitGroups[suit] || []).push(c);
        }
        const groups = [];
        for (const cards of Object.values(suitGroups)) {
            if (cards.length < 2) continue;
            // 枚举所有 2 张组合
            for (let i = 0; i < cards.length - 1; i++) {
                for (let j = i + 1; j < cards.length; j++) {
                    groups.push([cards[i], cards[j]]);
                }
            }
        }
        return groups;
    }

    /** 转换目标：万箭齐发 */
    getConvertTo() {
        return 'wanjian';
    }

    /**
     * 询问是否可以转化牌（新增接口）
     * 乱击：存在至少 1 组同花色对子即可转化
     */
    canConvertCards(player) {
        return this.getConvertibleGroups(player).length > 0;
    }

    /**
     * 由一张牌在其余手牌中匹配可组合的牌（新增接口）
     * 乱击：返回同花色的其他手牌
     */
    findMatchCards(player, card) {
        if (!player || !player.handCards || !card) return [];
        const suit = this._getSuitName(card);
        if (!suit) return [];
        return player.handCards.filter(c => c.id !== card.id && this._getSuitName(c) === suit);
    }

    /** 工具：获取花色名（兼容 string 或 {name} 两种格式） */
    _getSuitName(card) {
        if (!card || !card.suit) return null;
        return typeof card.suit === 'object' ? card.suit.name : card.suit;
    }

    /**
     * 玩家主动发动技能时点：乱击发动逻辑
     * - 选 2 张同花色手牌
     * - 弃 2 张手牌（loseCardsFromHandAsync + destination='discard'）
     * - 构造虚拟万箭齐发（含 convertedCards 关联弃置源卡牌）
     * - 走 e.useCard 统一入口（自动触发 onUseTrick 时点 → 集智等技能自然触发）
     */
    async onActivateSkill(ctx, player) {
        if (ctx.skillId !== 'luanji') return;

        const e = this.engine;

        // 1. 检查是否可发动（手牌中有同花色对子）
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length < 2) {
            e.log(`${e.getPlayerLogName(player)} 没有同花色对子可发动【乱击】`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'no_pair';
            return;
        }

        // 2. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useLuanji = true;
        if (!ctx.additionalData?.confirmed) {
            useLuanji = await e.askSkillUse(player, {
                responseType: 'luanji',
                skillName: '乱击',
                reason: `是否发动【乱击】？将两张相同花色的手牌当【万箭齐发】使用`
            });
        }
        if (!useLuanji) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 3. 选 2 张同花色手牌
        const selectedCards = await this._selectPair(player, ctx);
        if (!selectedCards || selectedCards.length !== 2) {
            ctx.cancelled = true;
            ctx.cancelReason = 'no_cards_selected';
            return;
        }
        // 二次校验：同花色
        if (this._getSuitName(selectedCards[0]) !== this._getSuitName(selectedCards[1])) {
            e.log(`${e.getPlayerLogName(player)} 【乱击】选择的两张牌花色不同,取消发动`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'different_suits';
            return;
        }

        // 5. 先输出技能声明日志（在弃置之前）
        //    第 35 批修复（2026-07-10）：日志移到 loseCardsFromHandAsync 之前，保证 afterCardDiscarded 时点触发的日志在弃牌日志之后
        const handBefore = player.handCards.length;
        e.log(`${e.getPlayerLogName(player)} 发动【乱击】，将${Utils.formatCard(selectedCards[0])}+${Utils.formatCard(selectedCards[1])}当【万箭齐发】使用${e.getFormatStateChange ? e.getFormatStateChange(player, { handBefore }) : ''}`, 'skill', {
            playerId: player.id,
            skill: 'luanji',
            sourceCards: selectedCards.map(c => ({ id: c.id, name: c.name, suit: c.suit, rank: c.rank })),
            convertedTo: 'wanjian'
        });

        // 弃 2 张手牌（统一入口）
        await e.loseCardsFromHandAsync(player, selectedCards, {
            reason: 'luanji',
            destination: 'discard',
            silentLog: true
        });

        // 6. 构造虚拟万箭齐发
        //    修复（2026-07-28）：花色点数继承对齐官方规则，复用 Utils.deriveVirtualCardAttributes
        //    原实现：suit 取第一张花色，rank 固定为 0（点数丢失）— 违反"多张关联牌点数不同则点数为空"规则
        //    修正：两张同花色手牌 → 花色相同则继承，点数相同则继承否则为 null，颜色由花色决定
        //    注：乱击要求两张同花色，故花色必然相同；点数可能不同 → 点数按规则推导
        const convertedAttrs = Utils.deriveVirtualCardAttributes(selectedCards);
        const virtualCard = {
            key: 'wanjian',
            name: '万箭齐发',
            type: 'trick',
            usageType: 'aoe',              // 标记为AOE，useCard按AOE流程处理（无懈走AOETrickSystem内部每目标判定）
            suit: convertedAttrs.suit,     // 按规则推导（同花色→继承，不同→null）
            rank: convertedAttrs.rank,     // 按规则推导（同点数→继承，不同→null）
            color: convertedAttrs.color,   // 按规则推导（同颜色→继承，不同→null）
            id: 'luanji_wanjian_' + Date.now(),
            isConvertedCard: true,
            convertedBy: 'luanji',
            convertedCards: selectedCards.map(c => ({ id: c.id, key: c.key, name: c.name, suit: c.suit, rank: c.rank }))
        };

        // 7. 走 useCard 统一入口使用虚拟万箭齐发
        //    virtualCard 携带 convertedCards（弃置的源卡牌作为关联卡牌）
        //    useCard 自动触发 onUseTrick 时点（L1793），集智等监听 onUseTrick 的技能自然触发
        //    调用链：useCard → executeCardEffect → TrickSystem → AOETrickSystem.executeAOE
        const aoeResult = await e.useCard(player.id, null, [], {
            virtualCard: virtualCard,
            skipJiuConsume: true,
            convertedBy: 'luanji',
            useAs: 'wanjian'
        });

        // 8. emit
        //     P45 修复：不再直接 emit skill_activated，改由 GameEngine.activateSkill 统一 emit
        ctx.result = {
            success: true,
            discardedCards: selectedCards.map(c => e.serializeCard?.(c) || { id: c.id, name: c.name }),
            aoeResult
        };

        return { success: true, luanjiSuccess: true, aoeResult };
    }

    /**
     * 选 2 张同花色手牌
     * - ctx.additionalData.cardIds 已有 → 直接用
     * - 否则：emit 选 1 张花色，再自动选该花色另一张（避免 2 次选牌）
     *   实际上：选第 1 张后，从同花色配对中选第 2 张
     */
    async _selectPair(player, ctx) {
        const e = this.engine;
        const convertibleCards = this.getConvertibleCards(player);

        // 路径 1：ctx 已提供 cardIds → 严格校验（v2:211 P0 修复）
        if (ctx.additionalData?.cardIds && ctx.additionalData.cardIds.length >= 2) {
            const cards = ctx.additionalData.cardIds
                .map(id => convertibleCards.find(c => c.id === id))
                .filter(c => c);
            // 严格校验:必须 2 张都找到 + 必须同花色
            if (cards.length === 2 && this._getSuitName(cards[0]) === this._getSuitName(cards[1])) {
                return cards;
            }
            // ctx 数据不合法(数量不足或花色不同)→ 取消发动,不退回 emit 选牌
            e.log(`${e.getPlayerLogName(player)} 【乱击】ctx 数据不合法(${cards.length}/2 张合格,花色检查失败),取消发动`, 'skill');
            return null;
        }

        // 路径 1.5：AI 智能选牌 — 复用 pickBestCardsForAction 选价值最低的同花色对子
        // 修复（2026-07-14）：原 AI 走 emit → waitForResponse → getAIResponse 默认返回 pass，
        // 回退到 convertibleCards[0]（首张），可能转化高价值牌（杀/闪/桃）。
        // 改为：按花色分组，每组用 pickBestCardsForAction 选 2 张最低价值牌，取总价值最低的对子。
        if (player.isAI) {
            const registry = e.skillRegistry;
            if (registry && typeof registry.pickBestCardsForAction === 'function') {
                // 按花色分组
                const suitGroups = new Map();
                for (const c of convertibleCards) {
                    const suit = this._getSuitName(c);
                    if (!suitGroups.has(suit)) suitGroups.set(suit, []);
                    suitGroups.get(suit).push(c);
                }
                // 对每个花色组（>=2 张）选 2 张最低价值牌
                let bestPair = null;
                let bestScore = Infinity;
                for (const [, group] of suitGroups.entries()) {
                    if (group.length < 2) continue;
                    const wrapped = group.map(c => ({ card: c, cardId: c.id, zone: 'hand' }));
                    const picked = registry.pickBestCardsForAction(wrapped, {
                        scenario: 'self_play',
                        target: player,
                        count: 2,
                        context: { evaluator: player, gameState: e.getGameState() }
                    });
                    if (picked && picked.length >= 2) {
                        // 取前 2 张（pickBestCardsForAction 已排序，前 2 张为最低价值）
                        const pair = [picked[0].card, picked[1].card];
                        // 简单用 rank 作为价值估算（A=1, J=11, Q=12, K=13）
                        const score = pair.reduce((s, c) => s + (c.rank || 0), 0);
                        if (score < bestScore) {
                            bestScore = score;
                            bestPair = pair;
                        }
                    }
                }
                if (bestPair) return bestPair;
            }
            // 兜底：取第一组同花色前 2 张
            for (const [, group] of convertibleCards.reduce((m, c) => {
                const s = this._getSuitName(c);
                if (!m.has(s)) m.set(s, []);
                m.get(s).push(c);
                return m;
            }, new Map()).entries()) {
                if (group.length >= 2) return [group[0], group[1]];
            }
            return null;
        }

        // 路径 2：emit 选第 1 张
        e.emit('response_required', {
            playerId: player.id,
            responseType: 'luanji_selectFirstCard',
            reason: '【乱击】请选择第一张手牌（将选同花色另一张配对）',
            availableCards: convertibleCards.map(c => ({ id: c.id, name: c.name, suit: c.suit, rank: c.rank })),
            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
        });
        const resp1 = await e.waitForResponse(player.id, 'luanji_selectFirstCard', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
        const firstCard = convertibleCards.find(c => c.id === resp1.cardId) || convertibleCards[0];
        if (!firstCard) return null;

        // 路径 3：自动选该花色另一张
        const firstSuit = this._getSuitName(firstCard);
        const candidates = player.handCards.filter(c =>
            c.id !== firstCard.id && this._getSuitName(c) === firstSuit
        );
        if (candidates.length === 0) return null;
        if (candidates.length === 1) {
            return [firstCard, candidates[0]];
        }

        // 多张同花色 → emit 选第 2 张
        e.emit('response_required', {
            playerId: player.id,
            responseType: 'luanji_selectSecondCard',
            reason: `【乱击】请选择与${Utils.formatCard(firstCard)}(花色${Utils.formatSuit(firstSuit)}) 配对的第二张手牌`,
            availableCards: candidates.map(c => ({ id: c.id, name: c.name, suit: c.suit, rank: c.rank })),
            timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
        });
        const resp2 = await e.waitForResponse(player.id, 'luanji_selectSecondCard', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
        const secondCard = candidates.find(c => c.id === resp2.cardId) || candidates[0];
        if (!secondCard) return null;
        return [firstCard, secondCard];
    }

    /**
     * AI 决策
     * - 没有同花色对子 → 不发动
     * - 至少 2 个其他角色（万箭齐发需要多个目标） → 发动
     * - 否则 → 不发动
     *
     * 注意：实际是否发动由 ActionDecisionEngine 通过 customEvaluate 的净收益决定
     * （乱击 riskLevel=1，无阈值，净收益>0 即可用 — 用户硬约束）
     */
    aiShouldActivate(player, context, gameState) {
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length < 2) {
            return { activate: false, reason: 'no_pair' };
        }
        const e = this.engine;
        const enemies = e.players.filter(p => !p.isDead && p.id !== player.id);
        if (enemies.length < 2) {
            return { activate: false, reason: 'not_enough_targets' };
        }
        return { activate: true, reason: 'have_pair_and_targets' };
    }

    /**
     * 自定义评估函数（v4：专门评估乱击的 AOE 净收益）
     *
     * 评估逻辑（基于官方规则）：
     * - 乱击消耗2张同花色手牌，当【万箭齐发】使用
     * - 万箭齐发：所有其他角色需出闪，否则受1点伤害
     *
     * 净收益计算：
     * - 自身消耗2张手牌 = -实际成本（P1-6 修复 2026-07-22）
     *   用户硬约束："先把高价值卡牌使用掉之后才发动乱击技能"
     *   改为按实际被消耗的2张最低 keepFit 同花色牌计算成本：
     *   - 手牌中高价值牌多（桃1.8/无懈1.6/闪1.5）→ 消耗成本高 → 乱击净收益低 → 自然延迟发动
     *   - 手牌中只剩低价值牌（装备0.5/铁索0.8/五谷0.8）→ 消耗成本低 → 乱击净收益高 → 可以发动
     * - 对每个其他角色：
     *   - 有闪：消耗1张闪 = 1.0 EVU 损失
     *   - 无闪：受1点伤害 = 2.0 EVU 损失（hp≤2 时×1.5 低血加成）
     * - 敌人损失为正收益（自己净赚）
     * - 友军损失为负收益（自己净亏）
     *
     * 简化说明：
     * - 不考虑龙胆杀当闪（极少见，且杀当闪会消耗攻击资源，二级效果复杂）
     * - 不考虑八卦阵（装备技，概率较低）
     *
     * 风险阈值：乱击 riskLevel=1，无阈值，净收益>0 即可用（用户硬约束）
     *
     * @param {Player} player - 发动者
     * @param {object} context - 决策上下文
     * @param {object} calculator - ActionWeightCalculator 实例
     * @returns {number} 净收益权重（EVU），≤0 返回 0（不建议发动）
     */
    customEvaluate(player, context, calculator) {
        const aiBrain = this.engine?.aiBrain;
        if (!aiBrain) return 0;

        const others = this.engine.players.filter(p => !p.isDead && p.id !== player.id);
        if (others.length === 0) return 0;

        // 主公安全检查（用户硬约束 2026-07-15）：
        // 乱击是 AOE（万箭齐发，1点伤害），只要不会把主公杀死就可以接受。
        // 主公 hp <= 1 时乱击可能直接击杀主公导致反贼获胜 → 不发动
        if (player.role === 'loyalist') {
            const lord = others.find(p => p.role === 'lord');
            if (lord && lord.hp <= 1) {
                return 0;
            }
        }

        const HP_VALUE = 2.0;       // 1 HP = 2.0 EVU（HP_TO_CARD_RATE）
        const CARD_VALUE = 1.0;     // 1 Card = 1.0 EVU
        const LOW_HP_THRESHOLD = 2;
        const LOW_HP_MULT = 1.5;

        // P1-6 修复（2026-07-22）：用户要求"先把高价值卡牌使用掉之后才发动乱击技能"
        // 改为按实际被消耗的2张最低 keepFit 同花色牌计算成本（复用 evaluateCardValue 基础设施）
        const actualCost = this._estimateLuanjiCost(player);

        // 自身消耗2张手牌（负收益）
        let netValue = -actualCost;

        for (const p of others) {
            const isEnemy = aiBrain.isEnemy(player, p);

            // 修复（2026-07-14）：遵循"AI 手牌不可见"原则，不直接读取对手手牌内容，
            // 改为基于公开信息（手牌数量 + 已亮出技能）估算能够出闪的概率。
            // 原代码 _playerHasShan 检查 player.handCards.some(c => c.key === 'shan')，
            // 等于给了 AI 完美信息（精确知道对手是否有闪），违反原则。
            const probHasShan = this.estimateResponseProbability(p, {
                baseRate: 0.15,                    // 闪在牌堆中约占 15%
                conversionSkillIds: ['longdan'],   // 龙胆：杀可当闪
                conversionBonus: 0.2
            });
            const lowHpMult = p.hp <= LOW_HP_THRESHOLD ? LOW_HP_MULT : 1.0;
            // 期望损失 = P(有闪)×消耗1闪 + P(无闪)×受1点伤害（含低血加成）
            const lossValue = probHasShan * CARD_VALUE
                + (1 - probHasShan) * HP_VALUE * lowHpMult;

            // 敌人损失为正收益，友军损失为负收益
            netValue += isEnemy ? lossValue : -lossValue;
        }

        return netValue > 0 ? netValue : 0;
    }

    /**
     * 估算乱击消耗2张同花色手牌的实际成本（P1-6 修复 2026-07-22）
     *
     * 用户硬约束："先把高价值卡牌使用掉之后才发动乱击技能"
     * 按 keepFit（留存价值）评估，选择价值最低的同花色对子作为消耗成本。
     *
     * 复用 evaluateCardValue（BaseSkill 基础设施）查询 CARD_TABLE，不硬编码卡牌价值。
     *
     * 效果：
     * - 手牌中高价值牌多（桃 keepFit=1.8 / 无懈 1.6 / 闪 1.5）→ 消耗成本高 → 乱击净收益低
     * - 手牌中只剩低价值牌（装备 0.5 / 铁索 0.8 / 五谷 0.8）→ 消耗成本低 → 乱击净收益高
     *
     * @param {Player} player - 发动者
     * @returns {number} 消耗2张最低 keepFit 同花色牌的价值总和（EVU）；无法配对时返回默认 2.0
     */
    _estimateLuanjiCost(player) {
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length < 2) return 2.0;  // 无法配对，用默认成本

        // 按花色分组（复用 _getSuitName，与 _selectPair 一致）
        const suitGroups = new Map();
        for (const c of convertibleCards) {
            const suit = this._getSuitName(c);
            if (!suit) continue;
            if (!suitGroups.has(suit)) suitGroups.set(suit, []);
            suitGroups.get(suit).push(c);
        }

        // 对每个花色组（>=2 张）找 2 张 keepFit 最低的，取总价值最低的对子
        let minCost = Infinity;
        for (const [, group] of suitGroups.entries()) {
            if (group.length < 2) continue;
            const sorted = group.map(c => ({
                card: c,
                keepFit: this.evaluateCardValue(c, player, null).keepFit
            })).sort((a, b) => a.keepFit - b.keepFit);
            const cost = sorted[0].keepFit + sorted[1].keepFit;
            if (cost < minCost) minCost = cost;
        }

        return minCost === Infinity ? 2.0 : minCost;
    }

    /**
     * AI 选择 2 张同花色手牌
     * - 默认：取可配对的第 1 组对子（同花色 2 张）
     */
    aiSelectCard(player, candidates, context, gameState) {
        const convertibleCards = this.getConvertibleCards(player);
        if (convertibleCards.length < 2) return null;
        // 取第 1 张和同花色第 2 张
        const first = convertibleCards[0];
        const sameSuit = convertibleCards.filter(c => this._getSuitName(c) === this._getSuitName(first) && c.id !== first.id);
        return sameSuit.length > 0 ? [first, sameSuit[0]] : [first, convertibleCards[1]];
    }
}

/**
 * 乱击技能元数据
 */
export const LUANJI_META = {
    id: 'luanji',
    name: '乱击',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'AOE',
    triggers: ['onActivateSkill'],  // 玩家主动发动技能时
    revealBehavior: 'prompt',
    isConvert: true,  // 卡牌转换技能
    convertTo: 'wanjian',  // 转换目标：万箭齐发
    convertFilter: 'same_suit_pair',  // 转换过滤：同花色对子
    description: '出牌阶段，你可以将两张相同花色的手牌当【万箭齐发】使用。'
};
