/**
 * LuanwuSkill - 乱武（贾诩）
 *
 * 技能描述：限定技，出牌阶段，你可以令除你外的所有角色依次对与其距离最近的另一名角色使用一张【杀】；无法如此做者失去1点体力。
 * 技能类型：**限定技**（SKILL_TYPES.LIMITED，整局游戏限一次）+ 主动技
 * 触发时点：onActivateSkill（玩家主动发动技能时）
 *
 * 设计说明（方案 E：技能类化迁移，第 14 批）：
 * - 限定技：用 LimitedSkill 基类 + setMarker('usedInGame', true) 永久标记
 * - 完美复刻 SkillExecutor.executeLuanwu 的核心流程
 * - **v2:98 "全员伤错" 修复**：
 *   - 旧实现错误：把"无杀者"用 `dealDamageAsync` 当作伤害（有来源）
 *   - 官方规则："无法如此做者**失去1点体力**" → 应用 `loseHpAsync`（无来源）
 *   - 距离最近目标：平局时**由玩家选择**，不再 random
 *   - 出杀流程：调用 e.executeShaWithSource(乱武发动者, target, ...) 走标准杀流程
 *
 * 时点设计：
 * - 用 onActivateSkill（玩家主动发动技能时，与制衡/奇袭/青囊/国色/乱击共用）
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.luanwu 开关切换）：
 * - SkillExecutor.executeLuanwu (SkillExecutor.js:2226-2293, v2:98 bug)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='phaseUse'（旧版）
 * - 服务端类化用 onActivateSkill + LimitedSkill
 * - 客户端需补 limited 标识（限定技特殊 UI）
 */

import { LimitedSkill, SKILL_SOURCES, SKILL_BEHAVIORS, SHA_KEYS } from '../BaseSkill.js';
import { TIMEOUT_CONFIG } from '../../config/timeout_config.js';
import { Utils } from '../../utils/Utils.js';

// AOE 目标间展示延时（fastMode 下 sleep 自动短路为 0）
const AOE_TARGET_DELAY = TIMEOUT_CONFIG.GAME_FLOW_DELAYS.AOE_TARGET;

export class LuanwuSkill extends LimitedSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['onActivateSkill']  // 玩家主动发动技能时
        }, engine);
    }

    /**
     * 玩家主动发动技能时点：乱武发动逻辑
     * - 检查限定技是否还可使用（基类 canUse）
     * - 询问发动
     * - 标记限定技已用
     * - 遍历其他角色：
     *   - 找距离最近的目标（平局时由玩家选择）
     *   - 如手牌有杀 → 对最近目标出杀
     *   - 如手牌无杀 → 失去1点体力（loseHpAsync，无来源）
     */
    async onActivateSkill(ctx, player) {
        if (ctx.skillId !== 'luanwu') return;

        const e = this.engine;

        // 1. 检查限定技是否可用
        if (!this.canUse(player)) {
            e.log(`${e.getPlayerLogName(player)} 【乱武】本局游戏已使用过,不能再发动`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'already_used';
            return;
        }

        // 2. 检查是否还有其他角色（乱武需要至少 1 个其他角色）
        // 官方规则对齐（细则第285行）：多角色依次响应"从当前回合角色下家开始，逆时针依次结算"
        // 使用 getCounterClockwiseTargets 从发动者下家开始按座次逆时针排列（与客户端 executeLuanwu / AOETrickSystem 保持一致）
        const otherPlayers = e.getCounterClockwiseTargets(player);
        if (otherPlayers.length === 0) {
            e.log(`${e.getPlayerLogName(player)} 【乱武】没有其他角色可作用`, 'skill');
            ctx.cancelled = true;
            ctx.cancelReason = 'no_other_players';
            return;
        }

        // 3. 询问发动
        // P47 修复：客户端已收集参数并确认发动时，跳过 askSkillUse
        let useLuanwu = true;
        if (!ctx.additionalData?.confirmed) {
            useLuanwu = await e.askSkillUse(player, {
                responseType: 'luanwu',
                skillName: '乱武',
                reason: `是否发动限定技【乱武】？令除你外的所有角色依次对与其距离最近的另一名角色使用【杀】,无法出杀者失去1点体力`
            });
        }
        if (!useLuanwu) {
            ctx.cancelled = true;
            ctx.cancelReason = 'player_declined';
            return;
        }

        // 5. 标记限定技已用
        this.markUsed(player);

        e.log(`${e.getPlayerLogName(player)} 发动限定技【乱武】`, 'skill', {
            playerId: player.id,
            skill: 'luanwu',
            limited: true
        });

        // 6. 遍历其他角色
        const affectedPlayers = [];
        let isFirstLuanwuTarget = true;
        for (const p of otherPlayers) {
            // 第 25 批修复（2026-07-09）：游戏结束后立即停止后续结算
            // 原实现：主公死亡 → gameState='ended' 但循环继续对剩余角色造成伤害
            // 修复：每次循环开始检查游戏状态，若已结束则 break
            if (e.gameState === 'ended') {
                e.log(`【乱武】游戏已结束，停止后续结算`, 'skill');
                break;
            }
            if (p.isDead) continue;

            // AOE 目标间展示延时（第一个目标除外），让客户端有足够时间展示每个目标的动作
            if (!isFirstLuanwuTarget) {
                await e.sleep(AOE_TARGET_DELAY);
            }
            isFirstLuanwuTarget = false;

            // 6.1 找距离最近的目标（排除自己）
            const closestTargets = this._findClosestTargets(p, player);
            if (closestTargets.length === 0) {
                // 场上只有自己(已死) → 失去1点体力
                // silentLog=true 避免 loseHpAsync 系统日志与上下文日志重复
                // 官方规则：乱武致死击杀者为贾诩（乱武发动者），传 source: player 确保击杀关系正确
                const preHp = p.hp;
                const loseResult = await e.loseHpAsync(p, 1, { silentLog: true, source: player });
                // 修复（2026-07-17，Bug #2）：仅 !success（isDead/gameEnded 提前返回）才跳过日志
                //   扣血后致死（died=true）时仍应输出"失去1点体力"日志（确实扣血了）
                //   原逻辑把 died 也作为 continue 条件，导致致死情况下日志被抑制
                if (!loseResult.success) {
                    continue;
                }
                // L1 修复：使用 _formatLoseHpSuffix 避免日志误导（区分"直接扣血"和"濒死被救回"）
                e.log(`${e.getPlayerLogName(p)} 没有可作用的目标,失去1点体力，${this._formatLoseHpSuffix(preHp, 1, loseResult)}`, 'damage');
                affectedPlayers.push({ playerId: p.id, action: 'lose_hp', reason: 'no_target' });
                continue;
            }

            // 6.2 平局时由玩家选择（closestTargets 长度 > 1）
            // 官方规则硬性要求：必须选距离最近的角色（由 _findClosestTargets 保证）
            // 仅当距离最近的目标有多个（平局）时，才需玩家/AI 在其中二选一
            let target = closestTargets[0];
            if (closestTargets.length > 1) {
                // 修复（2026-06-29）：requestPlayerChoice 第三参数应为 { aiChoice, emitData, parseResponse }
                // 原 candidates 字段非有效选项；AI 玩家无 aiChoice 时返回 null → chosen.target 崩溃
                const chosen = await e.requestPlayerChoice(p, 'luanwu_selectTarget', {
                    emitData: {
                        reason: `【乱武】请选择对 ${e.getPlayerLogName(p)} 距离最近的目标之一`,
                        availableTargets: closestTargets.map(t => ({ id: t.id, name: t.name })),
                        timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
                    },
                    aiChoice: () => {
                        // 官方规则对齐：距离最近是硬性前提（closestTargets 已是最近目标）
                        // 仅在平局（多个最近目标）时，AI 用细化策略选择：
                        //   1. 优先敌人（符合攻击收益最大化，避免误伤盟友）
                        //   2. 在候选中选 hp 最低者（最大化收益）
                        // 修复（2026-07-13）：原只按 hp 最低选，未区分敌友，导致反贼对反贼出杀
                        let candidates = closestTargets;
                        const enemies = closestTargets.filter(t => this.isEnemy(p, t));
                        if (enemies.length > 0) candidates = enemies;
                        const minHp = Math.min(...candidates.map(t => t.hp));
                        const picked = candidates.find(t => t.hp === minHp);
                        return { target: picked || candidates[0] };
                    },
                    parseResponse: (resp) => {
                        if (resp.targetId) {
                            const t = closestTargets.find(c => c.id === resp.targetId);
                            if (t) return { target: t };
                        }
                        return { fallback: true };
                    }
                });
                target = (chosen && chosen.target) || closestTargets[0];
            }

            // 6.3 检查手牌是否有杀
            const shaCards = (p.handCards || []).filter(c => SHA_KEYS.includes(c.key));
            if (shaCards.length === 0) {
                // **官方规则：无法如此做者失去1点体力，乱武致死击杀者为贾诩（乱武发动者）**
                // silentLog=true 避免 loseHpAsync 系统日志与上下文日志重复
                // 传 source: player 确保体力流失致死时击杀关系正确归属贾诩
                const preHp = p.hp;
                const loseResult = await e.loseHpAsync(p, 1, { silentLog: true, source: player });
                // 修复（2026-07-17，Bug #2）：仅 !success（isDead/gameEnded 提前返回）才跳过日志
                //   扣血后致死（died=true）时仍应输出"失去1点体力"日志（确实扣血了）
                //   原逻辑把 died 也作为 continue 条件，导致致死情况下日志被抑制
                if (!loseResult.success) {
                    continue;
                }
                // L1 修复：使用 _formatLoseHpSuffix 避免日志误导（区分"直接扣血"和"濒死被救回"）
                e.log(`${e.getPlayerLogName(p)} 无法对 ${e.getPlayerLogName(target)} 使用【杀】,失去1点体力，${this._formatLoseHpSuffix(preHp, 1, loseResult)}`, 'damage');
                affectedPlayers.push({ playerId: p.id, action: 'lose_hp', reason: 'no_sha', targetId: target.id });
                continue;
            }

            // 6.3.5 忠臣阵营安全检查（用户硬约束 2026-07-15）
            // 乱武AI决策中，忠臣被强制对主公出杀时，根据血量关系选择自残或攻击：
            // - 主公 hp <= 2 时（危险血量）：
            //   - 忠臣血量 > 主公血量 → 忠臣选择自残（失去体力），避免击杀主公导致反贼获胜
            //   - 忠臣血量 <= 主公血量 → 攻击主公（主公更能承受伤害）
            // - 主公 hp > 2 时（健康）：正常出杀，攻击主公没问题
            if (p.role === 'loyalist' && target.role === 'lord' && target.hp <= 2 && p.hp > target.hp) {
                const preHp = p.hp;
                // 忠臣自残失去体力，乱武致死击杀者仍为贾诩（乱武发动者）
                const protectResult = await e.loseHpAsync(p, 1, { silentLog: true, source: player });
                // 修复（2026-07-17，Bug #2）：仅 !success 才跳过日志，died 时仍输出日志
                if (!protectResult.success) {
                    continue;
                }
                // L1 修复：使用 _formatLoseHpSuffix 避免日志误导（区分"直接扣血"和"濒死被救回"）
                e.log(`${e.getPlayerLogName(p)} 忠于主公，选择自残失去1点体力而非攻击主公，${this._formatLoseHpSuffix(preHp, 1, protectResult)}`, 'skill');
                affectedPlayers.push({ playerId: p.id, action: 'lose_hp', reason: 'loyalist_protect_lord', targetId: target.id });
                continue;
            }

            // 6.4 选择使用的杀牌
            // 官方规则对齐：玩家应能选择使用哪张杀（普通杀/火杀/雷杀）
            // - AI 玩家：直接选第一张（复用 aiChoice）
            // - 人类玩家多张杀：通过 luanwu_selectCard 询问（客户端复用手牌框选牌）
            // - 人类玩家单张杀：直接使用，无需弹窗
            let shaCard = shaCards[0];
            if (shaCards.length > 1 && !p.isAI) {
                const cardResp = await e.requestPlayerChoice(p, 'luanwu_selectCard', {
                    emitData: {
                        reason: `【乱武】请选择一张【杀】对 ${e.getPlayerLogName(target)} 使用`,
                        availableCardIds: shaCards.map(c => c.id),
                        targetId: target.id,
                        timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT
                    },
                    aiChoice: () => ({ cardId: shaCards[0].id }),
                    parseResponse: (resp) => {
                        if (resp.cardId) {
                            const c = shaCards.find(sc => sc.id === resp.cardId);
                            if (c) return { cardId: c.id };
                        }
                        return { fallback: true };
                    }
                });
                if (cardResp && cardResp.cardId) {
                    shaCard = shaCards.find(c => c.id === cardResp.cardId) || shaCards[0];
                }
            }

            // 6.5 出杀
            // 修复（2026-07-09）：日志格式对齐统一标准，使用 Utils.formatCard 展示花色点数
            // 原实现："X 对 Y 使用了一张【杀】"缺少花色点数，与标准"使用了（花色 点数）【杀】"不一致
            e.log(`${e.getPlayerLogName(p)} 使用了${Utils.formatCard(shaCard)}，目标：${e.getPlayerLogName(target)}`, 'card', {
                playerId: p.id, cardKey: 'sha', cardId: shaCard.id, source: 'luanwu'
            });
            affectedPlayers.push({ playerId: p.id, action: 'sha', targetId: target.id, cardId: shaCard.id });

            try {
                // 弃杀（统一入口）
                // 修复（2026-07-09）：silentLog: true
                //   上方已输出"使用了（花色 点数）【杀】，目标：XX"日志
                //   loseCardsFromHandAsync 默认输出"弃置了1张牌"会误导玩家以为牌被弃置而非使用
                await e.loseCardsFromHandAsync(p, [shaCard], {
                    reason: 'luanwu',
                    destination: 'discard',
                    silentLog: true
                });
                // 复用 e.executeSha 走标准闪/伤害流程
                // 标记 isLuanwuSha 让 GameEngine 知道这是乱武强制出杀,不会回退给"乱武发动者"作为伤害来源
                await e.executeSha(p, target, {
                    card: shaCard,
                    skipShaCount: true,
                    source: 'luanwu',  // 标记来源
                    luanwuOwnerId: player.id  // 标记乱武发动者（仅日志用）
                });
            } catch (err) {
                console.error('[LuanwuSkill] executeSha error:', err);
            }
        }

        // 7. emit
        ctx.result = {
            success: true,
            limited: true,
            affectedPlayers
        };

        return { success: true, triggered: true, affectedPlayers };
    }

    /**
     * 格式化失去体力后的状态描述（L1 修复：避免日志误导）
     *
     * 问题：loseResult.remainingHp 是救援后的 HP，直接显示会导致日志误导
     *   例如：1血角色失去1点体力 → 扣到 0 → 濒死 → 被桃救回 1
     *   原日志："失去1点体力，剩余体力1"（让人误以为直接扣到 1）
     *   修复后："失去1点体力，濒死后被救回，剩余体力1"
     *
     * @param {number} preHp - 失去体力前的 HP
     * @param {number} amount - 失去的体力值
     * @param {object} loseResult - loseHpAsync 的返回值 { success, remainingHp, died }
     * @returns {string} 状态描述后缀（如"剩余体力0"或"濒死后被救回，剩余体力1"）
     */
    _formatLoseHpSuffix(preHp, amount, loseResult) {
        if (!loseResult?.success) return '';
        // died=true：扣到 0 后死亡（未被救回）
        if (loseResult.died) return '剩余体力0';
        // 扣血后理论 HP = preHp - amount；若 ≤0 但实际 remainingHp > 0，说明被救回
        const postHp = preHp - amount;
        if (postHp <= 0 && loseResult.remainingHp > 0) {
            return `濒死后被救回，剩余体力${loseResult.remainingHp}`;
        }
        return `剩余体力${loseResult.remainingHp}`;
    }

    /**
     * 找与 p 距离最近的目标（排除 p 自己 + 排除死亡）
     * 返回所有平局目标
     *
     * 官方规则对齐（2026-07-30 修复 Bug 4/5）：
     * - 规则原文："令除你外的所有角色依次对与其距离最近的**另一名角色**使用一张【杀】"
     * - "除你外"修饰"所有角色"（指出杀者范围不含乱武发动者本人）
     * - "另一名角色"= 出杀者之外的所有角色，**包含乱武发动者**
     * - 旧实现错误地把 excludePlayer 从目标候选池排除，导致：
     *   1) 候选池缩小，平局选择逻辑无法优先选敌人
     *   2) Bug 4：忠臣邻居只有主公时被迫攻击主公（主公本该是最后选项）
     *   3) Bug 5：反贼邻居只有同阵营反贼时被迫攻击队友
     * - 修复后候选池恢复完整，平局选择逻辑（line 162-167 优先 isEnemy）可正常工作
     *   仅当出杀者攻击范围内确实只有同阵营目标时才按规则强制攻击（官方规则硬性行为）
     *
     * 参数 excludePlayer 保留（向后兼容签名，但不再用于过滤候选池）
     */
    _findClosestTargets(p, excludePlayer) {
        const e = this.engine;
        const candidates = e.players.filter(t =>
            !t.isDead && t.id !== p.id
        );
        if (candidates.length === 0) {
            // 没有可作用目标：考虑 p 对 excludePlayer 距离
            if (excludePlayer && !excludePlayer.isDead) {
                return [excludePlayer];
            }
            return [];
        }
        let minDistance = Infinity;
        let closest = [];
        for (const target of candidates) {
            const distance = e.calculateDistance(p, target);
            if (distance < minDistance) {
                minDistance = distance;
                closest = [target];
            } else if (distance === minDistance) {
                closest.push(target);
            }
        }
        return closest;
    }

    /**
     * AI 决策
     * - 限定技已用 → 不发动
     * - 其他角色 <1 → 不发动
     * - 敌对数 ≥ 1 → 发动（乱武是群体战技能）
     *
     * 注意：实际是否发动由 ActionDecisionEngine 通过 customEvaluate 的净收益
     * + riskLevel=4 阈值（5.0 EVU）双重过滤决定。这里只做基础可用性检查。
     */
    aiShouldActivate(player, context, gameState) {
        if (!this.canUse(player)) {
            return { activate: false, reason: 'already_used' };
        }
        const e = this.engine;
        const otherPlayers = e.players.filter(p => !p.isDead && p.id !== player.id);
        if (otherPlayers.length === 0) {
            return { activate: false, reason: 'no_other_players' };
        }
        // 通过基础检查即可，权重评估交给 customEvaluate
        return { activate: true, reason: 'have_targets' };
    }

    /**
     * 自定义评估函数（v4：专门评估乱武的 AOE 净收益）
     *
     * 评估逻辑（基于官方规则）：
     * - 乱武令除自己外的所有角色依次对距离最近的角色出杀，无杀则失1血
     * - 出杀：消耗1张杀牌 = 1.0 EVU 损失（出杀者）
     * - 无杀：失去1点体力 = 2.0 EVU 损失（HP_TO_CARD_RATE，无来源无连带）
     *   - hp ≤ 2 时失血损失×1.5（HP_CRITICAL_MULTIPLIER 低血加成）
     * - 敌人损失为正收益（自己净赚）
     * - 友军损失为负收益（自己净亏）
     * - 自身不参与乱武，无影响
     *
     * 简化说明：
     * - 不计算二级效果（杀的目标可能闪避/受伤），因目标可能是友军/敌军，复杂度过高
     * - 不考虑丈八蛇矛合杀（需2张牌合杀，UI 单独处理）
     * - 转换技仅考虑龙胆（闪当杀）和武圣（红牌当杀），其他转换技概率较低忽略
     *
     * 风险阈值：乱武 riskLevel=4，需 ≥1.5 EVU 才会被 ActionDecisionEngine 通过（新阈值设计：只要有正收益就触发）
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

        const HP_VALUE = 2.0;       // 1 HP = 2.0 EVU（HP_TO_CARD_RATE）
        const CARD_VALUE = 1.0;     // 1 Card = 1.0 EVU
        const LOW_HP_THRESHOLD = 2;
        const LOW_HP_MULT = 1.5;

        let netValue = 0;

        for (const p of others) {
            const isEnemy = aiBrain.isEnemy(player, p);

            // 修复（2026-07-14）：遵循"AI 手牌不可见"原则，不直接读取对手手牌内容，
            // 改为基于公开信息（手牌数量 + 已亮出技能）估算能够出杀的概率。
            // 原代码 _playerHasSha 检查 player.handCards.some(c => shaKeys.includes(c.key))，
            // 等于给了 AI 完美信息（精确知道对手是否有杀），违反原则。
            const probHasSha = this.estimateResponseProbability(p, {
                baseRate: 0.22,                                    // 杀在牌堆中约占 22%
                conversionSkillIds: ['longdan', 'wusheng'],        // 龙胆：闪当杀；武圣：红牌当杀
                conversionBonus: 0.2
            });
            const lowHpMult = p.hp <= LOW_HP_THRESHOLD ? LOW_HP_MULT : 1.0;
            // 期望损失 = P(有杀)×消耗1杀 + P(无杀)×失去1点体力（含低血加成）
            const lossValue = probHasSha * CARD_VALUE
                + (1 - probHasSha) * HP_VALUE * lowHpMult;

            // 敌人损失为正收益，友军损失为负收益
            netValue += isEnemy ? lossValue : -lossValue;
        }

        return netValue > 0 ? netValue : 0;
    }
}

/**
 * 乱武技能元数据
 */
export const LUANWU_META = {
    id: 'luanwu',
    name: '乱武',
    source: SKILL_SOURCES.HERO,
    type: 'limited',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'AOE',
    triggers: ['onActivateSkill'],
    revealBehavior: 'prompt',
    limited: true,  // 限定技标识
    description: '限定技，出牌阶段，你可以令除你外的所有角色依次对与其距离最近的另一名角色使用一张【杀】；无法如此做者失去1点体力。'
};
