// 杀使用系统 — 从 GameEngine 拆分出的独立模块（参考 ShanResponseSystem / ShaResponseSystem）
// 处理杀使用的完整流程：距离判定、目标验证、使用前时点、闪响应、伤害、使用后时点
// 任何"使用杀"的场景（主动出杀、借刀出杀、乱舞出杀、狂骨等）都通过本系统统一处理
//
// 时点列表（杀使用时点）：
//   1. beforeTargeted        目标验证前（共用）
//   2. onTargeted            目标验证后（共用）
//   3. afterTargeted         目标可被转移（如流离/借刀等）
//   4. beforeShaResolve      杀结算前（青钢剑/仁王盾/藤甲）
//                          注意：铁骑不在此时点（改写"能否闪"），统一在 ShanResponseSystem 的 canRespondShan 时点处理
//                          八卦阵不在此时点，统一在 ShanResponseSystem 的 producingShan 时点处理
//   5. [统一闪响应流程]      5 步时点（canRespondShan / askingForShan / producingShan / handShanPlayed / afterShanPlayed）
//   6. afterShaDodged        闪避成功后（贯石斧/青龙偃月刀/猛进）
//   7. beforeShaHit          命中伤害前（寒冰剑/潜袭）
//   8. afterShaHit           命中伤害后（麒麟弓）
//
// 设计不变量：
//   - shaCard 消耗由调用方处理（借刀先 useCardFromHand，主动出杀由 useCard 处理）
//   - 跨系统调用：executeShanResponse（闪响应） / dealDamageAsync（伤害）
//   - 时点监听器通过 ShaUseSystem.engine 注册（用 lambda 转发，让 `this` 在监听器内是 engine）

import { Utils } from '../utils/Utils.js';
import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { GAME_PHASES } from './GameEngine.js'; // 第 24 批（2026-06-12）：补 import；line 62 e.GAME_PHASES 误用修复

export class ShaUseSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 杀使用统一入口（代理方法，与 GameEngine.executeSha 行为完全一致）
     * @param {Object} attacker            出杀者
     * @param {Object} target              目标
     * @param {Object} additionalData      扩展选项
     *   - liuliRedirected: true=已被流离重定向
     *   - ignoreDistance: true=忽略距离
     *   - skipShaCount:   true=不增加 shaCount（如借刀）
     *   - skipJiuConsume: true=不消耗酒buff
     *   - viaJiedao:      true=通过借刀出杀
     *   - card:           杀牌
     * @param {Object} card                杀牌（与 additionalData.card 二选一）
     */
    async execute(attacker, target, additionalData = {}, card = null) {
        const e = this.engine;

        if (!target) return { success: false, error: '需要目标' };
        if (target.isDead) return { success: false, error: '目标已死亡' };

        const shaCard = card || additionalData.card || null;

        if (attacker.shaDisabled) {
            return { success: false, error: '本回合不能使用杀（天义拼点失败）' };
        }

        if (!additionalData.liuliRedirected && !additionalData.ignoreDistance && !e.isInAttackRange(attacker, target)) {
            return { success: false, error: '距离过远' };
        }

        if (!additionalData.liuliRedirected && !additionalData.skipShaCount) {
            const shaLimit = e.getShaLimit(attacker);
            const currentShaCount = e.shaCount.get(attacker.id) || 0;
            const isOwnPlayPhase = (e.phase === GAME_PHASES.PLAY && e.getCurrentPlayer().id === attacker.id);
            if (isOwnPlayPhase && currentShaCount >= shaLimit) {
                return { success: false, error: '杀的使用次数已用尽' };
            }

            const beforeTargetCtx = { source: attacker, target, cardKey: 'sha', card: additionalData.card, cancelled: false };
            await e.triggerTiming('beforeTargeted', beforeTargetCtx);
            // P25 设计决策（2026-06-13）：
            // ShaUseSystem.execute **不** dispatch beforeTargeted 给 target。
            // beforeTargeted 时点 = 通用"被目标前"，适用于 AOE/锦囊/杀
            // 但 ShaUseSystem 路径的 tengjia 防护已迁移到 beforeShaResolve（更贴合"杀是否有效"语义）
            // AOE 路径的 tengjia 防护由 GameEngine.executeAOE 单独 dispatch beforeTargeted 给 target
            if (beforeTargetCtx.cancelled) {
                return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
            }

            await e.triggerTiming('onTargeted', { source: attacker, target, cardKey: 'sha', card: additionalData.card });

            const afterTargetCtx = { source: attacker, target, cardKey: 'sha', card: additionalData.card, redirected: false, newTarget: null };
            await e.triggerTiming('afterTargeted', afterTargetCtx);

            e.shaCount.set(attacker.id, currentShaCount + 1);

            if (afterTargetCtx.redirected && afterTargetCtx.newTarget) {
                return await e.executeSha(attacker, afterTargetCtx.newTarget, { ...additionalData, liuliRedirected: true }, shaCard);
            }
        }

        // 雌雄双股剑效果：异性目标选择弃手牌或让攻击者摸牌
        if (attacker.equipments.weapon && attacker.equipments.weapon.key === 'cixiong') {
            if (attacker.gender !== undefined && target.gender !== undefined && attacker.gender !== target.gender) {
                e.log(`${e.getPlayerLogName(attacker)} 装备【雌雄双股剑】，触发效果！`, 'skill');

                let choice = null;
                if (!target.isAI) {
                    e.emit('response_required', {
                        playerId: target.id,
                        responseType: 'cixiong',
                        reason: `${attacker.name} 对你发动【雌雄双股剑】，请选择一项：弃置一张手牌，或让对方摸一张牌`,
                        yesText: '弃置一张手牌',
                        noText: '让对方摸一张牌',
                        timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.MEDIUM
                    });
                    const resp = await e.waitForResponse(target.id, 'cixiong', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.MEDIUM);
                    choice = resp.response === 'discard' ? 'discard' : 'draw';
                } else {
                    choice = target.handCards && target.handCards.length > 0 ? 'discard' : 'draw';
                }

                if (choice === 'discard') {
                    if (target.handCards && target.handCards.length > 0) {
                        let discardCard = null;
                        const cixiongResp = await e.requestResponse(target, {
                            responseType: 'cixiong_discard',
                            reason: `雌雄双股剑效果：请选择一张手牌弃置`,
                            extraEmitData: { handCardIds: target.handCards.map(c => c.id) },
                            aiDecide: async () => ({ card: target.handCards[Math.floor(Math.random() * target.handCards.length)] })
                        });
                        if (cixiongResp.cardId) {
                            discardCard = target.handCards.find(c => c.id === cixiongResp.cardId);
                        }
                        if (!discardCard) {
                            discardCard = target.handCards[0];
                        }

                        if (discardCard) {
                            await e.discardCard(target, discardCard, { reason: 'cixiong' });
                            e.log(`${e.getPlayerLogName(target)} 弃置了【${discardCard.name}】`, 'card');
                        }
                    }
                } else {
                    const handBefore = attacker.handCards.length;
                    attacker.drawCards(1, e.deck);
                    e.log(`${e.getPlayerLogName(target)} 选择让${e.getPlayerLogName(attacker)}摸一张牌${Utils.formatStateChange(attacker, { handBefore })}`, 'card');
                }
            }
        }

        // 触发时点：杀结算前
        // 第 24 批（2026-06-12）：无双改造
        // 改调统一查询接口 e.skillRegistry.getRequiredShanCountForSha(attacker, target, card)
        // 替代原来的 triggerTimingSync('modifyShaNeeded')（0 个技能监听，无双永远不触发）
        // 见 MIGRATION_CLIENT_TODO.md:2227 P2 任务
        const shanNeeded = e.skillRegistry?.getRequiredShanCountForSha(attacker, target, shaCard) || 1;

        const beforeShaCtx = {
            attacker,
            target,
            card: shaCard,
            cardColor: additionalData.cardColor,
            damageElement: additionalData.element || 'normal',
            ignoreArmor: false,
            unblockable: false,
            autoDodged: false
        };
        await e.triggerTiming('beforeShaResolve', beforeShaCtx);

        if (beforeShaCtx.cancelled) {
            return { success: true, dodged: true, reason: beforeShaCtx.cancelReason };
        }

        // 计算伤害值（酒buff）
        let damage = 1;
        if (!additionalData.skipJiuConsume && e.jiuUsedPlayers && e.jiuUsedPlayers.get && e.jiuUsedPlayers.get(attacker.id)) {
            damage = 2;
            e.jiuUsedPlayers.delete(attacker.id);
            e.log(`${e.getPlayerLogName(attacker)} 的【酒】效果生效，伤害+1`, 'skill');
        }
        const damageElement = beforeShaCtx.damageElement;

        // 触发统一闪响应流程
        let dodged = false;
        if (beforeShaCtx.unblockable) {
            const reasonName = beforeShaCtx.unblockableReason === 'tieqi' ? '铁骑' : '技能';
            e.log(`${e.getPlayerLogName(target)} 因【${reasonName}】效果无法使用【闪】`, 'skill', { playerId: attacker.id, skill: beforeShaCtx.unblockableReason });
        } else {
            const shanResult = await e.executeShanResponse(target, attacker, shaCard, {
                shanNeeded,
                autoDodged: beforeShaCtx.autoDodged,
                cardColor: additionalData.cardColor
            });
            dodged = shanResult.dodged;
            if (!dodged && shanResult.reason === 'game_ended') {
                return { success: false, dodged: false, reason: 'game_ended' };
            }
        }

        if (dodged) {
            // 闪避后时点（关兴/张飞/青龙偃月刀/猛进）
            const afterShaCtx = { attacker, target, card: shaCard, damageElement, forceHit: false, continueSha: false, continueShaCardId: null };
            await e.triggerTiming('afterShaDodged', afterShaCtx);

            if (afterShaCtx.forceHit) {
                // 贯石斧强制命中
                const beforeHitCtx = { attacker, target, damage, damageElement };
                await e.triggerTiming('beforeShaHit', beforeHitCtx);
                if (!beforeHitCtx.skipDamage) {
                    damage = beforeHitCtx.damage;
                    const hasIgnoreArmor = beforeShaCtx.ignoreArmor || (afterShaCtx.forceHit && additionalData.ignoreArmor);
                    if (hasIgnoreArmor) e.ignoreArmorInDamage.add(attacker.id);
                    try {
                        await e.dealDamageAsync(target, attacker, damage, damageElement, false, shaCard);
                    } finally {
                        e.ignoreArmorInDamage.delete(attacker.id);
                    }
                    await e.triggerTiming('afterShaHit', { attacker, target, damage, element: damageElement });
                }
                return { success: true, dodged: true, forceHit: true };
            }

            if (afterShaCtx.continueSha && afterShaCtx.continueShaCardId) {
                // 青龙偃月刀继续出杀
                const continueCard = attacker.handCards.find(c => c.id === afterShaCtx.continueShaCardId);
                if (continueCard) {
                    await e.useCardFromHand(attacker, continueCard, { reason: 'use' });
                    e.log(`${e.getPlayerLogName(attacker)} 发动【青龙偃月刀】继续出杀！`, 'skill');
                    e.emit('equip_effect', { playerId: attacker.id, equip: '青龙偃月刀', message: '青龙偃月刀：继续出杀' });
                }
            }

            return { success: true, dodged: true };
        }

        // 没闪避 → 命中伤害前
        const beforeHitCtx = { attacker, target, damage, damageElement };
        await e.triggerTiming('beforeShaHit', beforeHitCtx);
        if (beforeHitCtx.skipDamage) {
            return { success: true, dodged: false, hanbingDiscard: true };
        }
        damage = beforeHitCtx.damage;

        const hasIgnoreArmor = beforeShaCtx.ignoreArmor;
        if (hasIgnoreArmor) e.ignoreArmorInDamage.add(attacker.id);
        let damageResult;
        try {
            damageResult = await e.dealDamageAsync(target, attacker, damage, damageElement, false, shaCard);
        } finally {
            e.ignoreArmorInDamage.delete(attacker.id);
        }

        await e.triggerTiming('afterShaHit', { attacker, target, damage, element: damageElement });

        return { success: true, damage, dodged: false, element: damageElement };
    }

    // ===== 杀使用时点监听器 =====

    /**
     * 杀结算前时点
     * 监听器：青釭剑/仁王盾/藤甲（已全部迁移到 EquipmentSkill，统一通过 SkillRegistry dispatch）
     * P25 批次 1（2026-06-13）：
     *   - 青釭剑：QinggangSkill.onBeforeShaResolve（attacker 视角，ctx.ignoreArmor = true）
     *   - 仁王盾：RenwangSkill.onBeforeShaResolve（target 视角，黑色杀 → ctx.cancelled = true）
     *   - 藤甲：TengjiaSkill.onBeforeTargeted（target 视角，普通杀 → ctx.cancelled = true）
     *     - 藤甲走的是 beforeTargeted 时点，在杀流程更早的"被目标前"位置触发
     *     - 此处不再处理（避免重复触发）
     * 注意：
     *  - 铁骑不在此时点处理，铁骑改写的是"目标能否响应闪"，应在闪响应流程的 canRespondShan 时点处理
     *  - 八卦阵不在此时点处理，统一在 ShanResponseSystem 的 producingShan 时点处理
     */
    async handleTimingBeforeShaResolve(context) {
        const e = this.engine;
        const { attacker, target } = context;
        if (!attacker || attacker.isDead) return;

        // P25 批次 1：装备技能（青釭剑/仁王盾）由 SkillRegistry dispatch
        // - attacker 视角：青釭剑（attacker 装备）
        // - target 视角：仁王盾（target 装备）
        // 藤甲不走此时点（已迁移到 beforeTargeted）
        if (e.skillRegistry) {
            await e.skillRegistry.dispatchTiming('beforeShaResolve', context, attacker);
            if (target && !target.isDead && target !== attacker) {
                await e.skillRegistry.dispatchTiming('beforeShaResolve', context, target);
            }
        }

        // 八卦阵：不在此时点触发。八卦阵是"出闪时"装备效果，应在 producingShan 时点处理（详见 GameEngine.handleTimingProducingShan）
        // 否则会与闪响应流程中的八卦阵判定重复触发。
    }

    /**
     * 出闪后时点
     * 默认行为：无（雷击等基于"出闪后"的技能由 ShanResponseSystem 的 afterShanPlayed 处理）
     */
    async handleTimingAfterShanPlayed(context) {
        // 此方法在 GameEngine 里有多个监听器，由对应 system 负责
        // ShaUseSystem 不主动注册（保留为空）
    }

    /**
     * 闪避成功后时点
     * 监听器：贯石斧/青龙偃月刀/猛进
     */
    async handleTimingAfterShaDodged(context) {
        const e = this.engine;
        const { attacker, target, card, damageElement } = context;
        if (!attacker || attacker.isDead) return;

        if (attacker.equipments.weapon && attacker.equipments.weapon.key === 'guanshi' && attacker.handCards.length >= 2) {
            const useGuanshi = await e.skillExecutor.askSkillUse(attacker, {
                responseType: 'guanshi_activate',
                skillName: '贯石斧',
                reason: '贯石斧：是否弃置两张牌强制造成伤害？',
                extraEmitData: { targetId: target.id }
            });

            if (useGuanshi) {
                const luoyingCards = [];
                const handCardsCopy = [...attacker.handCards];
                for (let i = 0; i < 2 && handCardsCopy.length > 0; i++) {
                    const idx = Math.floor(Math.random() * handCardsCopy.length);
                    luoyingCards.push(handCardsCopy.splice(idx, 1)[0]);
                }
                const discarded = luoyingCards.map(c => c.toJSON ? c.toJSON() : c);
                for (const c of luoyingCards) {
                    await e.discardCard(attacker, c, { reason: 'guanshi' });
                }
                e.log(`${e.getPlayerLogName(attacker)} 发动【贯石斧】强制命中！`, 'skill');
                e.emit('equip_effect', { playerId: attacker.id, equip: '贯石斧', message: '贯石斧：弃置两张牌强制命中', discarded });
                context.forceHit = true;
                return;
            }
        }

        if (attacker.equipments.weapon && attacker.equipments.weapon.key === 'qinglong') {
            const shaCards = attacker.handCards.filter(c => ['sha', 'huosha', 'leisha', 'bing_sha'].includes(c.key));
            if (shaCards.length > 0) {
                const qinglongResp = await e.skillExecutor.askAndPick(attacker, {
                    responseType: 'qinglong_continue',
                    skillName: '青龙偃月刀',
                    reason: '青龙偃月刀：是否继续出杀？',
                    extraEmitData: {
                        targetId: target.id,
                        availableCards: shaCards.map(c => c.toJSON ? c.toJSON() : c)
                    },
                    pickFrom: 'card',
                    aiPick: () => ({ used: true, cardId: shaCards[0].id })
                });
                const continueSha = qinglongResp.used && qinglongResp.cardId;
                const continueShaCardId = qinglongResp.cardId || null;

                if (continueSha) {
                    context.continueSha = true;
                    context.continueShaCardId = continueShaCardId;
                }
            }
        }

        // 第 10 批（2026-06-11）：猛进 MengjinSkill.onAfterShaDodged 路由
        // 第 23 批（2026-06-12）：移除 skillMigration 守卫，直接走 SkillRegistry
        if (e.skillRegistry?.hasPlayerSkill(attacker, 'mengjin')) {
            await e.skillRegistry.dispatchTiming('afterShaDodged', context, attacker);
            return;
        }

        // 旧逻辑（保留作为兜底）
        if (attacker.hasSkill('猛进')) {
            const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
            const targetCards = [
                ...(target.handCards || []),
                ...equipSlots.map(slot => target.equipments?.[slot]).filter(c => c)
            ];
            if (targetCards.length > 0) {
                const availableCards = targetCards.map(c => {
                    const isHand = target.handCards?.includes(c);
                    const slot = isHand ? null : equipSlots.find(s => target.equipments?.[s] === c);
                    return {
                        cardId: c.id,
                        card: c.toJSON ? c.toJSON() : c,
                        zone: isHand ? 'hand' : 'equip',
                        slot: slot
                    };
                });
                const mengjinResp = await e.requestResponse(attacker, {
                    responseType: 'mengjin_select',
                    reason: `发动【猛进】弃置${target.name}的一张牌`,
                    extraEmitData: {
                        targetId: target.id,
                        availableCards: availableCards
                    },
                    aiDecide: async () => {
                        const idx = Math.floor(Math.random() * targetCards.length);
                        return { card: targetCards[idx] };
                    }
                });
                const useMengjin = mengjinResp.response !== 'pass' && mengjinResp.response !== 'timeout';
                if (useMengjin) {
                    let c = null;
                    if (mengjinResp.cardId) {
                        c = targetCards.find(card => card.id === mengjinResp.cardId);
                    }
                    if (!c) {
                        c = targetCards[Math.floor(Math.random() * targetCards.length)];
                    }
                    e.emit('skill_activated', { playerId: attacker.id, skillId: 'mengjin', targets: [target.id], message: '猛进：弃置目标一张牌', discardedCard: c.toJSON ? c.toJSON() : c });
                    if (target.handCards?.includes(c)) {
                        target.removeCard(c.id);
                        await e.discardCards([c], target);
                    } else {
                        await e.discardCard(target, c, { from: 'equip' });
                    }
                    e.emit('cards_discarded', {
                        playerId: target.id,
                        cards: [c.toJSON ? c.toJSON() : c],
                        reason: 'mengjin',
                        timestamp: Date.now()
                    });
                    if (target.handCards.length === 0) {
                        await e.triggerTiming('afterHandCardLost', { playerId: target.id, lostCount: 1 });
                    }
                }
            }
        }
    }

    /**
     * 命中伤害前时点
     * 监听器：寒冰剑（改弃牌）/潜袭
     */
    async handleTimingBeforeShaHit(context) {
        const e = this.engine;
        const { attacker, target, damage, damageElement } = context;
        if (!attacker || attacker.isDead) return;

        if (attacker.equipments.weapon && attacker.equipments.weapon.key === 'hanbing') {
            const targetCards = e.getTargetCards(target);
            if (targetCards.length > 0) {
                const useHanbing = await e.skillExecutor.askSkillUse(attacker, {
                    responseType: 'hanbing_choice',
                    skillName: '寒冰剑',
                    reason: '是否使用【寒冰剑】效果，改为弃置目标2张牌而非造成伤害？',
                    extraEmitData: {
                        targetId: target.id,
                        availableCards: targetCards.map(c => ({
                            cardId: c.cardId,
                            card: c.card.toJSON ? c.card.toJSON() : c.card,
                            zone: c.zone,
                            slot: c.slot
                        }))
                    }
                });

                if (useHanbing) {
                    const discarded = [];
                    for (let i = 0; i < 2 && targetCards.length > 0; i++) {
                        const idx = Math.floor(Math.random() * targetCards.length);
                        const cardInfo = targetCards.splice(idx, 1)[0];
                        await e.removeCardFromTarget(target, cardInfo);
                        discarded.push(cardInfo.card.toJSON ? cardInfo.card.toJSON() : cardInfo.card);
                    }
                    e.emit('equip_effect', { playerId: attacker.id, equip: '寒冰剑', message: '寒冰剑：弃置目标两张牌代替伤害', discarded });
                    context.skipDamage = true;
                }
            }
        }

        // 第 10 批（2026-06-11）：潜袭已完全迁移到 QianxiSkill.onBeforeDamage
        // 触发位置：DamageSystem.dealDamageAsync 中的 beforeDamage 时点（line 100）
        // 旧 SkillExecutor.executeQianxi 死代码已完全删除
    }

    /**
     * 命中伤害后时点
     * 监听器：麒麟弓（弃置目标坐骑）
     */
    async handleTimingAfterShaHit(context) {
        const e = this.engine;
        const { attacker, target, damage, element } = context;
        if (!attacker || attacker.isDead) return;

        if (attacker.equipments.weapon && attacker.equipments.weapon.key === 'qilin') {
            const hasHorse = target.equipments.horseMinus || target.equipments.horsePlus;
            if (hasHorse) {
                let discardHorse = null;
                if (!attacker.isAI) {
                    const horses = [];
                    if (target.equipments.horseMinus) horses.push({ slot: 'horseMinus', card: target.equipments.horseMinus });
                    if (target.equipments.horsePlus) horses.push({ slot: 'horsePlus', card: target.equipments.horsePlus });

                    e.emit('response_required', {
                        playerId: attacker.id,
                        responseType: 'qilin_discard',
                        reason: '麒麟弓：是否弃置目标一张坐骑？',
                        targetId: target.id,
                        availableHorses: horses.map(h => ({ slot: h.slot, card: h.card.toJSON ? h.card.toJSON() : h.card })),
                        timeout: 15000
                    });
                    const resp = await e.waitForResponse(attacker.id, 'qilin_discard', 15000);
                    if (resp.response === 'use' || resp.response === 'qilin_discard') {
                        if (resp.slot) {
                            discardHorse = { slot: resp.slot, card: target.equipments[resp.slot] };
                        } else {
                            discardHorse = horses[0];
                        }
                    }
                } else {
                    if (target.equipments.horseMinus) {
                        discardHorse = { slot: 'horseMinus', card: target.equipments.horseMinus };
                    } else {
                        discardHorse = { slot: 'horsePlus', card: target.equipments.horsePlus };
                    }
                }

                if (discardHorse && discardHorse.card) {
                    await e.discardCard(target, discardHorse.card, { from: 'equip' });
                    e.log(`${e.getPlayerLogName(attacker)} 发动【麒麟弓】弃置了 ${e.getPlayerLogName(target)} 的【${discardHorse.card.name}】`, 'skill');
                    e.emit('equip_effect', { playerId: attacker.id, equip: '麒麟弓', message: '麒麟弓：弃置目标坐骑', discardedHorse: discardHorse.card.toJSON ? discardHorse.card.toJSON() : discardHorse.card });
                }
            }
        }
    }
}
