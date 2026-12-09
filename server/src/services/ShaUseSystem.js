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

import { Utils, CARD_FAILURE_TYPES, makeCardFailureResult } from '../utils/Utils.js';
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

        // 修复（2026-07-14）：player.shaDisabled 迁移到 markers.tianyi.shaDisabled
        //   改走 SkillRegistry.isShaDisabled 聚合查询（与 GameEngine.canUseCard 风格统一）
        if (e.skillRegistry?.isShaDisabled?.(attacker)) {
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
                // 符合规则的失败（Type 2）：暗将亮将后帷幕/空城等技能在 beforeTargeted 时点取消目标
                // 卡牌已使用，不回退手牌，直接进弃牌堆
                return makeCardFailureResult(CARD_FAILURE_TYPES.TARGET_CANCELLED, beforeTargetCtx.cancelReason || '目标不可被指定');
            }

            await e.triggerTiming('onTargeted', { source: attacker, target, cardKey: 'sha', card: additionalData.card });

            const afterTargetCtx = { source: attacker, target, cardKey: 'sha', card: additionalData.card, redirected: false, newTarget: null };
            await e.triggerTiming('afterTargeted', afterTargetCtx);

            e.shaCount.set(attacker.id, currentShaCount + 1);

            // B16（2026-07-22）：补充杀次数日志，便于审计追踪
            // P1-4 修复（2026-07-22）：shaLimit 为 Infinity（诸葛连弩/咆哮）时显示"无限"而非"Infinity"
            const shaLimitDisplay = Number.isFinite(shaLimit) ? shaLimit : '无限';
            e.log(`${e.getPlayerLogName(attacker)} 使用杀（本回合第${currentShaCount + 1}/${shaLimitDisplay}次）`, 'card', {
                playerId: attacker.id, shaCount: currentShaCount + 1, shaLimit
            });

            if (afterTargetCtx.redirected && afterTargetCtx.newTarget) {
                return await e.executeSha(attacker, afterTargetCtx.newTarget, { ...additionalData, liuliRedirected: true }, shaCard);
            }

            // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用
            //   原实现：在第 84 行 triggerTiming('afterTargeted') 之后又显式 dispatchTiming 给 attacker
            //   问题：与阶段2 重复派发，导致 CixiongSkill.onAfterTargeted 被调用两次
            //   修复：阶段2 已自动按座次逆时针遍历所有玩家（含 attacker 自己）
            //   技能类自行判断触发条件：
            //     - CixiongSkill.onAfterTargeted: self === ctx.source（attacker 视角）+ 卡牌为杀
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
            // 修复（2026-07-09）：伤害类型推导与 executeCardEffect（GameEngine.js:1820）对齐
            //   顺序：转化显式值(additionalData.element) > 卡牌自带 element(shaCard.element) > 兜底 'normal'
            //   原实现仅 additionalData.element || 'normal'，导致绕过 executeCardEffect 直接调
            //   executeSha 的路径（乱武 LuanwuSkill / 借刀杀人 ImmediateTrickSystem）丢失火杀/雷杀类型
            damageElement: additionalData.element || shaCard?.element || 'normal',
            // 修复（2026-07-25）：天义无视防具未生效
            //   原实现硬编码 false，未读取 additionalData.ignoreArmor，导致天义/贯石斧等
            //   通过 getMultiTargetConfig → useCard → additionalData.ignoreArmor 传递的
            //   无视防具效果在正常命中路径（行304）完全失效
            //   修复：从 additionalData.ignoreArmor 读取，与 ignoreDistance 同源
            ignoreArmor: additionalData.ignoreArmor || false,
            unblockable: false,
            autoDodged: false
        };
        await e.triggerTiming('beforeShaResolve', beforeShaCtx);

        if (beforeShaCtx.cancelled) {
            return { success: true, dodged: true, reason: beforeShaCtx.cancelReason };
        }

        // 计算伤害值（酒buff）
        // 修复（2026-07-16）：新增 jiuDamageBonus 字段处理多目标杀场景
        // 多目标杀时 GameEngine 在循环外统一消耗酒 buff，通过 jiuDamageBonus 传入加成值
        // 修复（2026-07-21 Bug 3）：消耗酒 buff 改为 delete jiuBuffPlayers（保留 jiuUsedPlayers 限次）
        //   原实现 delete jiuUsedPlayers 把限次标记也清空，导致同回合可多次用酒。
        let damage = 1;
        if (additionalData.jiuDamageBonus > 0) {
            // 多目标杀：酒 buff 加成已由 GameEngine 调用方消耗，直接应用加成值
            damage = 1 + additionalData.jiuDamageBonus;
        } else if (!additionalData.skipJiuConsume && e.jiuBuffPlayers && e.jiuBuffPlayers.get && e.jiuBuffPlayers.get(attacker.id)) {
            damage = 2;
            e.jiuBuffPlayers.delete(attacker.id);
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
                cardColor: additionalData.cardColor,
                ignoreArmor: beforeShaCtx.ignoreArmor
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
                    // 修复（2026-07-25）：beforeShaCtx.ignoreArmor 已在入口读取 additionalData.ignoreArmor
                    //   原兜底 (afterShaCtx.forceHit && additionalData.ignoreArmor) 已冗余，简化为统一来源
                    const hasIgnoreArmor = beforeShaCtx.ignoreArmor;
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

            if (afterShaCtx.continueSha && afterShaCtx.continueShaIsCombine && afterShaCtx.continueShaCardIds) {
                // 2026-07-01 青龙偃月刀合牌续杀（丈八蛇矛 2 张手牌当杀）
                const continueCardIds = afterShaCtx.continueShaCardIds;
                if (continueCardIds.length >= 2) {
                    const continueCards = continueCardIds
                        .map(id => attacker.handCards.find(c => c.id === id))
                        .filter(Boolean);
                    if (continueCards.length >= 2) {
                        const convertedBy = afterShaCtx.continueShaConvertedBy || null;
                        const skillInstance = convertedBy ? e.skillRegistry?.getPlayerSkill(attacker, convertedBy) : null;
                        const skillName = skillInstance?.name || convertedBy || '合牌';

                        e.log(`${e.getPlayerLogName(attacker)} 发动【青龙偃月刀】继续出杀！目标：${e.getPlayerLogName(target)}`, 'skill');
                        e.emit('equip_effect', { playerId: attacker.id, equip: '青龙偃月刀', message: '青龙偃月刀：合牌续杀' });

                        if (convertedBy) {
                            e.log(`${e.getPlayerLogName(attacker)} 发动【${skillName}】，将${continueCards.map(c => Utils.formatCard(c)).join('+')}当【杀】使用`, 'skill', {
                                playerId: attacker.id, skillId: convertedBy, useAs: 'sha'
                            });
                            e.emit('skill_activated', {
                                playerId: attacker.id, skillId: convertedBy, skillName,
                                cardIds: continueCards.map(c => c.id), useAs: 'sha'
                            });
                        }

                        // 构造虚拟杀（合牌）
                        // 修复（2026-07-28）：花色点数继承对齐官方规则，复用 Utils.deriveVirtualCardAttributes
                        // 原实现：suit='special', rank=0（全部丢失）— 违反官方规则
                        // 修正：2 张源牌 → 按规则推导（同花色→继承，同点数→继承，同颜色→继承，不同→null）
                        const qinglongAttrs = Utils.deriveVirtualCardAttributes(continueCards);
                        const virtualSha = {
                            key: 'sha',
                            name: '杀',
                            type: 'basic',
                            suit: qinglongAttrs.suit,     // 按规则推导
                            rank: qinglongAttrs.rank,     // 按规则推导
                            color: qinglongAttrs.color,   // 按规则推导
                            id: 'qinglong_combine_sha_' + Date.now(),
                            isConvertedCard: true,
                            convertedBy,
                            convertedCards: continueCards.map(c => ({
                                id: c.id, key: c.key, name: c.name, suit: c.suit, rank: c.rank
                            }))
                        };

                        // 从手牌中移除 2 张源牌并进弃牌堆（走统一入口 loseCardsFromHandAsync）
                        // 第 29 批重构（2026-07-09）：改用统一入口，触发完整时点（连营可正确触发）
                        //   - silent:true 避免 emit cards_discarded（"使用"场景，非真正"弃牌"）
                        //   - silentLog 默认 true（reason='use'），与上层技能日志不重复
                        await e.loseCardsFromHandAsync(attacker, continueCards, {
                            reason: 'use',
                            destination: 'discard',
                            silent: true
                        });

                        // 续杀走完整杀结算流程
                        await e.executeSha(attacker, target, {
                            skipShaCount: true,
                            skipJiuConsume: true,
                            element: 'normal',
                            cardColor: null
                        }, virtualSha);
                    }
                }
            } else if (afterShaCtx.continueSha && afterShaCtx.continueShaCardId) {
                // 青龙偃月刀继续出杀 — 走完整杀结算流程（修复：原仅 useCardFromHand 不触发杀结算）
                const continueCard = attacker.handCards.find(c => c.id === afterShaCtx.continueShaCardId);
                if (continueCard) {
                    const convertedBy = afterShaCtx.continueShaConvertedBy || null;

                    e.log(`${e.getPlayerLogName(attacker)} 发动【青龙偃月刀】继续出杀！目标：${e.getPlayerLogName(target)}`, 'skill');
                    e.emit('equip_effect', { playerId: attacker.id, equip: '青龙偃月刀', message: '青龙偃月刀：继续出杀' });

                    // 如果有转换（convertedBy 来自 QinglongSkill 通过 getAvailableShaCards 反查），
                    // 标记转换字段 — 与 useCard 中的转换标记逻辑一致，技能名称通过 SkillRegistry 查询
                    if (convertedBy) {
                        const skillInstance = e.skillRegistry?.getPlayerSkill(attacker, convertedBy);
                        const skillName = skillInstance?.name || convertedBy;
                        continueCard.isConvertedCard = true;
                        continueCard.convertedBy = convertedBy;
                        continueCard.convertedCards = [{ id: continueCard.id, key: continueCard.key, name: continueCard.name, suit: continueCard.suit, rank: continueCard.rank }];
                        // P1-3 修复（2026-07-22）：设置 effectiveName 供下游 ShanResponseSystem 响应日志使用
                        // 与 GameEngine.executeUseCard (L1740) / ImmediateTrickSystem 借刀杀人 (L687) 约定一致
                        // 原问题：转换牌（如铁索连环→杀）未设 effectiveName，导致闪响应日志显示"响应【铁索连环】"而非"响应【杀】"
                        continueCard.effectiveName = '杀';
                        e.log(`${e.getPlayerLogName(attacker)} 发动【${skillName}】，将${Utils.formatCard(continueCard)}当【杀】使用`, 'skill', {
                            playerId: attacker.id, skillId: convertedBy, originalCardKey: continueCard.key, useAs: 'sha'
                        });
                        // 青龙续杀走 useCardFromHand（不会经过 useCard 的转换播报），
                        // 因此这里手动发出 skill_activated 是该次转换唯一的技能动画来源。
                        e.emit('skill_activated', {
                            playerId: attacker.id, skillId: convertedBy, skillName,
                            cardId: continueCard.id, originalCardKey: continueCard.key, useAs: 'sha'
                        });
                    }

                    // 先从手牌中移除续杀牌（并弃置到弃牌堆）
                    await e.useCardFromHand(attacker, continueCard, { reason: 'use' });

                    // 续杀走完整杀结算流程（官方规则：追加的杀不计入出杀次数限制）
                    await e.executeSha(attacker, target, {
                        skipShaCount: true,    // 青龙偃月刀续杀不计入杀次数
                        skipJiuConsume: true,  // 续杀不消耗酒buff（酒buff只在第一张杀生效）
                        element: continueCard.element || 'normal',
                        cardColor: continueCard.color || null
                    }, continueCard);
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
     *   - 藤甲：TengjiaSkill.onBeforeShaResolve（target 视角，普通杀 → ctx.cancelled = true）
     * P37 防错（2026-06-16）：
     *   - 修复"attacker 装备藤甲/仁王盾 → 错误取消杀"bug
     *   - 修复"target 装备青釭剑 → 错误无视防具"bug
     *   - 防御性判断放在 3 个技能类内部（onBeforeShaResolve 头部检查 player === ctx.target/attacker）
     *   - 这里仍保持"双 dispatch"（attacker + target）→ 由各技能类内部按 perspective 过滤
     * 注意：
     *  - 铁骑不在此时点处理，铁骑改写的是"目标能否响应闪"，应在闪响应流程的 canRespondShan 时点处理
     *  - 八卦阵不在此时点处理，统一在 ShanResponseSystem 的 producingShan 时点处理
     */
    async handleTimingBeforeShaResolve(context) {
        const { attacker } = context;
        if (!attacker || attacker.isDead) return;

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   原实现：dispatchTiming('beforeShaResolve', ctx, attacker) + dispatchTiming('beforeShaResolve', ctx, target)
        //   问题：与阶段2 重复派发（阶段2 已遍历所有玩家，含 attacker 和 target）
        //   修复：阶段2 自动按座次逆时针遍历所有玩家
        //   技能类自行判断触发条件：
        //     - QinggangSkill.onBeforeShaResolve: self === ctx.attacker + 装备青釭剑
        //     - RenwangSkill.onBeforeShaResolve: self === ctx.target + 装备仁王盾
        //     - TengjiaSkill.onBeforeShaResolve: self === ctx.target + 装备藤甲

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
        const { attacker } = context;
        if (!attacker || attacker.isDead) return;

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用 + 硬编码技能名守卫
        //   原实现：hasPlayerSkill(attacker, 'guanshi') + hasPlayerSkill(attacker, 'qinglong') + dispatchTiming
        //   问题1：硬编码技能名违反规则 #1（不硬编码）
        //   问题2：与阶段2 重复派发
        //   修复：阶段2 自动按座次逆时针遍历所有玩家（含 attacker 自己）
        //   技能类自行判断触发条件：
        //     - GuanshiSkill.onAfterShaDodged: self === ctx.attacker + 装备贯石斧 + 询问是否强制命中
        //     - QinglongSkill.onAfterShaDodged: self === ctx.attacker + 装备青龙偃月刀 + 询问是否追加杀
        //     - MengjinSkill.onAfterShaDodged: self === ctx.attacker + 神吕蒙 + 弃置目标牌
        //   注：贯石斧的 forceHit 短路逻辑由 GuanshiSkill.onAfterShaDodged 内部设置 ctx.forceHit，
        //       后续技能类自行检查 ctx.forceHit 跳过（或由调用方在 triggerTiming 后判断）
    }

    /**
     * 命中伤害前时点
     * 监听器：寒冰剑（已迁移到 EquipmentSkill，统一通过 SkillRegistry dispatch）
     * P25 批次 2（2026-06-13）：
     *   - 寒冰剑：HanbingSkill.onBeforeShaHit（attacker 视角，ctx.skipDamage = true + 弃2张目标牌）
     *   - 旧 SkillExecutor.askSkillUse 依赖已删除
     */
    async handleTimingBeforeShaHit(context) {
        const { attacker } = context;
        if (!attacker || attacker.isDead) return;

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   技能类自行判断触发条件：
        //     - HanbingSkill.onBeforeShaHit: self === ctx.attacker + 装备寒冰剑 + ctx.skipDamage = true + 弃2张目标牌
    }

    /**
     * 命中伤害后时点
     * 监听器：麒麟弓（已迁移到 EquipmentSkill，统一通过 SkillRegistry dispatch）
     * P25 批次 2（2026-06-13）：
     *   - 麒麟弓：QilinSkill.onAfterShaHit（attacker 视角，弃置目标坐骑）
     */
    async handleTimingAfterShaHit(context) {
        const { attacker } = context;
        if (!attacker || attacker.isDead) return;

        // 架构统一（2026-07-25）：移除显式 dispatchTiming 调用，由 triggerTiming 阶段2 统一派发
        //   技能类自行判断触发条件：
        //     - QilinSkill.onAfterShaHit: self === ctx.attacker + 装备麒麟弓 + 弃置目标坐骑
    }
}
