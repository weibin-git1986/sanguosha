// 死亡系统 — 从 GameEngine 拆分出的独立模块
// 第 35 批 P34+P35 合并（2026-06-15）：濒死救援 + 死亡后处理 统一到 DeathSystem
// 第 35 批 P35b（2026-06-15）：命名一致性改造（与 HealSystem.healAsync / TrickSystem.executeXxx 对齐）
//
// 设计原则（参照 HealSystem / TrickSystem 命名约定）：
//   - 唯一公开接口：rescueDyingAsync / processPlayerDeath（语义化动作名 + Async 后缀）
//   - 内部时点分发：dispatchOnDyingAskCard / dispatchOnDyingAskSpecialty / dispatchOnDeath
//     （dispatch 前缀，与 SkillRegistry.dispatchTiming 一致；handle 前缀已废弃）
//   - 辅助：executeNiepanDying（execute 前缀，与 TrickSystem.executeXxx 一致）
//   - 业务/技能/装备 **不**直接调 processPlayerDeath，**必须**走 rescueDyingAsync
//   - GameEngine 顶层 rescueDyingAsync / processPlayerDeath 保留 1 行薄委托（向后兼容）
//
// 流程图（rescueDyingAsync）：
//   ┌─────────────────────────────────────────────────────────────────┐
//   │ 1. 边界检查（游戏未结束）                                          │
//   │    └─ checkAndPromptRevealHero(dying_start) 暗双将先亮将          │
//   ├─────────────────────────────────────────────────────────────────┤
//   │ 2. if (target.hp > 0) → 已被救援，return                          │
//   │    emit('player_dying')                                          │
//   │    this.engine._dyingPlayerId = target.id                        │
//   ├─────────────────────────────────────────────────────────────────┤
//   │ 3. 救援循环（按玩家顺序，每位玩家一次机会）                          │
//   │    步 a. 完杀守卫：canRescueWithTao                               │
//   │    步 b. onDyingAskCard 时点：急救/酒诗（转换救援）                 │
//   │    步 c. onDyingAskSpecialty 时点：涅槃（限定技救援）               │
//   │    步 d. 内层循环：while (target.hp <= 0 && !target.isDead)        │
//   │       - 酒诗选择 / 涅槃选择 → 跳回 hp 检查                        │
//   │       - 桃/酒/红色非桃(jijiu) → 调 useCardFromHand + healAsync    │
//   ├─────────────────────────────────────────────────────────────────┤
//   │ 4. 救援失败判定                                                  │
//   │    if (target.hp <= 0 && !target.isDead)                         │
//   │      a. checkAndPromptRevealHero(dying_end) 暗双将后亮将          │
//   │      b. if (still hp <= 0)                                       │
//   │           target.isDead = true                                   │
//   │           await this.processPlayerDeath(target, source)           │
//   └─────────────────────────────────────────────────────────────────┘
//
// 流程图（processPlayerDeath）：
//   ┌─────────────────────────────────────────────────────────────────┐
//   │ 1. 暗双将自动亮将                                                 │
//   │ 2. 日志（"X 死亡"）                                              │
//   │ 3. 清理横置/闪电（按用户规则不触发 beforeUnchain / 法恩）         │
//   │ 4. killer.killCount++                                            │
//   │ 5. 击败奖励（身份场/2v2/混战）→ drawCardsAsync（统一入口）         │
//   │ 6. 收集所有牌 → allCardsToDiscard                                 │
//   │ 7. dispatchTiming('onDeath', ctx) → 行殇/断肠                     │
//   │ 8. 剩余牌弃掉 → emit('player_death')                             │
//   │ 9. checkGameEnd() → emit('game_end') if ended                   │
//   └─────────────────────────────────────────────────────────────────┘
//
// 时点列表：
//   1. onDying            死亡前（仅占位，未来扩展）
//   2. onDyingAskCard     救援卡（急救/酒诗）
//   3. onDyingAskSpecialty 救援特殊技能（涅槃/未来限定技）
//   4. onDeath            死亡后（行殇/断肠/完杀守卫）
//
// 调用方：
//   - DamageSystem.dealDamageAsync / loseHpAsync（伤害后/失血后 hp<=0 触发）
//   - 客户端 UI / 协议层（人类玩家主动 kill）
//   - 旧实现：GameEngine.rescueDyingAsync（保留薄委托）
//
// 旧实现位置：
//   - GameEngine.js:2067-2353 rescueDyingAsync + executeNiepanDying（277+9 行）
//   - GameEngine.js:2557-2743 processPlayerDeath（187 行）
//   - GameEngine.js:4549-4611 dispatchOnDyingAskCard/Specialty/OnDeath（35 行）
//   总计 508 行
// 抽取原则：所有"濒死救援"和"死亡后处理"逻辑统一走本系统，
//           **禁止**再硬编码 `target.hp <= 0` 后直接 isDead=true

import { TIMEOUT_CONFIG } from '../config/timeout_config.js';

export class DeathSystem {
    constructor(engine) {
        this.engine = engine;
    }

    // ============================================================
    // 公开 API（GameEngine 薄委托调用）
    // ============================================================

    /**
     * 唯一濒死入口（语义化动作名 + Async 后缀，与 HealSystem.healAsync 一致）
     * 玩家 hp <= 0 时触发，循环救援直到 hp > 0 或 isDead
     *
     * @param {Object} target - 濒死玩家
     * @param {Object|null} source - 伤害来源（可为 null）
     */
    async rescueDyingAsync(target, source) {
        const e = this.engine;

        if (e.gameState === 'ended') return;

        await e.checkAndPromptRevealHero(target, 'dying_start');

        if (target.hp > 0) {
            e.log(`${e.getPlayerLogName(target)} 亮将后体力恢复至${target.hp}，脱离濒死状态`, 'heal', { playerId: target.id, currentHp: target.hp });
            e.emit('player_saved', { playerId: target.id, currentHp: target.hp, reason: 'reveal_hero', gameState: e.getGameState() });
            return;
        }

        e.log(`${e.getPlayerLogName(target)} 进入濒死状态，当前体力${target.hp}`, 'damage', { playerId: target.id, currentHp: target.hp, status: 'dying' });
        e.emit('player_dying', { playerId: target.id, currentHp: target.hp });

        e._dyingPlayerId = target.id;

        for (const player of e.players) {
            if (target.hp > 0) break;
            if (target.isDead) break;
            if (player.isDead) continue;

            const isSelf = player.id === target.id;

            // 完杀通过统一查询接口 canRescueWithTao 生效（P5 锁定技接口替换）
            if (e.skillRegistry && !e.skillRegistry.canRescueWithTao(player, target, { isDying: true })) {
                continue;
            }

            const hasPeach = player.handCards.some(c => c.key === 'tao');
            const hasJiu = isSelf && player.handCards.some(c => c.key === 'jiu');
            const hasJiushi = isSelf && player.hasSkill('酒诗') && !player.flipped;
            const hasJijiu = player.hasSkill('急救');
            const currentPlayer = e.getCurrentPlayer();
            const isNotPlayerTurn = currentPlayer && currentPlayer.id !== player.id;
            const hasRedCard = player.handCards.some(c => c.color === 'red' || (c.suit === 'heart' || c.suit === 'diamond'));
            const niepanSkill = isSelf ? player.skills?.find(s => (s.name === '涅槃' || s.id === 'niepan')) : null;
            const hasNiepan = isSelf && niepanSkill && (niepanSkill.used || 0) < (niepanSkill.limit || 1);

            const canSave = hasPeach || hasJiu || hasJiushi || (hasJijiu && isNotPlayerTurn && hasRedCard) || hasNiepan;

            if (!canSave) continue;

            // 第 8 批（2026-06-11 重构）：濒死救援时点分发
            //   onDyingAskCard 时点：救援卡相关技能（急救/酒诗）
            //   onDyingAskSpecialty 时点：濒死特殊技能（涅槃）
            // 这两个时点**不处理**基础桃/酒（这些走 useCardFromHand 通用流程）
            // 旧实现（line 2724-2727 协议占位）作为兜底保留
            if (
                e.skillRegistry?.hasPlayerSkill(player, 'jijiu') &&
                hasJijiu && isNotPlayerTurn && hasRedCard &&
                target.hp <= 0 && !target.isDead
            ) {
                const hpBefore = target.hp;
                const dyingCtx = {
                    player,
                    currentPlayer,
                    dyingTarget: target,
                    isSelf,
                    isNotPlayerTurn
                };
                // 触发 onDyingAskCard 时点：JijiuSkill.onDyingAskCard 会被路由调用
                await e.triggerTiming('onDyingAskCard', dyingCtx);
                if (target.hp > hpBefore) {
                    // JijiuSkill 生效，跳出本 player 循环
                    continue;
                }
                // JijiuSkill 未生效（玩家取消/无红色手牌），继续走旧流程
            }

            // 酒诗 (jiushi) — 视为使用酒（onDyingAskCard 时点，2026-06-11 第 8 批补正）
            // 酒诗仅自救 + 武将牌已翻面 + 本回合未用过酒
            if (
                e.skillRegistry?.hasPlayerSkill(player, 'jiushi') &&
                isSelf && player.flipped && !e.jiuUsedPlayers.get(player.id) &&
                target.hp <= 0 && !target.isDead
            ) {
                const hpBefore = target.hp;
                const dyingCtx = {
                    player,
                    currentPlayer,
                    dyingTarget: target,
                    isSelf: true,
                    isNotPlayerTurn
                };
                await e.triggerTiming('onDyingAskCard', dyingCtx);
                if (target.hp > hpBefore) {
                    continue;
                }
            }

            // 濒死特殊技能时点分发（涅槃/未来的特殊技能）
            if (
                e.skillRegistry?.hasPlayerSkill(target, 'niepan') &&
                hasNiepan &&
                target.hp <= 0 && !target.isDead
            ) {
                const hpBefore = target.hp;
                const niepanCtx = {
                    player: target,
                    currentPlayer,
                    dyingTarget: target,
                    isSelf: true,
                    isNotPlayerTurn
                };
                await e.triggerTiming('onDyingAskSpecialty', niepanCtx);
                if (target.hp > hpBefore || target.isDead) {
                    continue;
                }
            }

            while (target.hp <= 0 && !target.isDead) {
                const stillHasPeach = player.handCards.some(c => c.key === 'tao');
                const stillHasJiu = isSelf && player.handCards.some(c => c.key === 'jiu');
                const stillHasJiushi = isSelf && player.hasSkill('酒诗') && !player.flipped;
                const stillHasRedCard = player.handCards.some(c => c.color === 'red' || (c.suit === 'heart' || c.suit === 'diamond'));
                const currentNiepanSkill = isSelf ? player.skills?.find(s => (s.name === '涅槃' || s.id === 'niepan')) : null;
                const stillHasNiepan = isSelf && currentNiepanSkill && (currentNiepanSkill.used || 0) < (currentNiepanSkill.limit || 1);
                const canSaveAgain = stillHasPeach || stillHasJiu || stillHasJiushi || (hasJijiu && isNotPlayerTurn && stillHasRedCard) || stillHasNiepan;

                if (!canSaveAgain) break;

                const neededPeaches = 1 - target.hp;

                if (isSelf && !stillHasPeach && !stillHasJiu && !(hasJijiu && isNotPlayerTurn && stillHasRedCard)) {
                    if (stillHasJiushi && !stillHasNiepan) {
                        const useJiushi = await e.askSkillUse(player, {
                            responseType: 'jiushi',
                            skillName: '酒诗',
                            reason: `你濒死，是否发动【酒诗】自救？（还需${neededPeaches}点体力）`,
                            extraEmitData: { dyingPlayerId: target.id }
                        });

                        if (useJiushi) {
                            player.flipped = true;
                            e.jiuUsedPlayers.set(player.id, true);
                            // 第 31 批 P31b（2026-06-15）：统一调 HealSystem.healAsync
                            // 注意：JiushiSkill.onDyingAskCard 也会触发；此处为旧路径兜底
                            // 通过 SkillRegistry.hasPlayerSkill 守卫避免双重回血
                            if (!e.skillRegistry?.hasPlayerSkill(player, 'jiushi')) {
                                await e.healSystem.healAsync(target, player, 1, {
                                    reason: 'jiushi_fallback',
                                    skill: 'jiushi',
                                    isDying: true,
                                    isVirtual: true,
                                    skipLog: true
                                });
                            }
                            e.log(`${e.getPlayerLogName(player)} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】，回复1点体力`, 'skill', { playerId: player.id, skill: 'jiushi', flipped: true });
                            e.emit('skill_activated', { playerId: player.id, skillId: 'jiushi', message: '酒诗：濒死自救' });
                            e.emit('player_flip', { playerId: player.id, flipped: true });
                            continue;
                        }
                        break;
                    }

                    if (stillHasNiepan && !stillHasJiushi) {
                        const useNiepan = await e.askSkillUse(player, {
                            responseType: 'niepan',
                            skillName: '涅槃',
                            reason: `你濒死，是否发动【涅槃】？（还需${neededPeaches}点体力）`,
                            extraEmitData: { dyingPlayerId: target.id }
                        });

                        if (useNiepan) {
                            await this.executeNiepanDying(player, target);
                            break;
                        }
                        break;
                    }
                }

                const hasJijiuOption = hasJijiu && isNotPlayerTurn && stillHasRedCard;

                e.emit('response_required', {
                    playerId: player.id,
                    responseType: 'tao',
                    reason: isSelf
                        ? `你濒死，是否使用桃或酒自救？（还需${neededPeaches}点体力）`
                        : `${target.name || target.id}濒死，是否使用桃救助？（还需${neededPeaches}点体力）`,
                    dyingPlayerId: target.id,
                    hasNiepanOption: stillHasNiepan,
                    hasJiushiOption: stillHasJiushi,
                    hasJijiuOption: hasJijiuOption,
                    timeout: TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT,
                    gameState: e.getGameState(player.id)
                });

                const resp = await e.waitForResponse(player.id, 'tao', TIMEOUT_CONFIG.RESPONSE_TIMEOUTS.DEFAULT);
                if (resp.response === 'niepan') {
                    await this.executeNiepanDying(player, target);
                    break;
                } else if (resp.response === 'jiushi' || e._isJiushiVirtualResponse(resp)) {
                    // 酒诗 处理：兼容旧协议 (response='jiushi') 与新协议 (response='jiu' + virtual/viaSkill/useAs)
                    // 见 shared/network_protocol.js#VIRTUAL_CARDS.jiu
                    e.checkAndRevealForSkill(player, '酒诗');
                    const jiushiSkill = player.skills?.find(s => s.name === '酒诗' || s.id === 'jiushi');
                    if (jiushiSkill) {
                        jiushiSkill.used = (jiushiSkill.used || 0) + 1;
                    }
                    const jiushiLimit = e.getSkillLimit('jiushi');
                    if (jiushiLimit) {
                        e.recordSkillUsed(player.id, 'jiushi', jiushiLimit.scope);
                    }
                    player.flipped = true;
                    e.jiuUsedPlayers.set(player.id, true);
                    // 第 31 批 P31b（2026-06-15）：统一调 HealSystem.healAsync
                    // 通过 SkillRegistry 守卫避免与 JiushiSkill.onDyingAskCard 双重回血
                    if (!e.skillRegistry?.hasPlayerSkill(player, 'jiushi')) {
                        await e.healSystem.healAsync(target, player, 1, {
                            reason: 'jiushi_fallback',
                            skill: 'jiushi',
                            isDying: true,
                            isVirtual: true,
                            skipLog: true
                        });
                    }
                    e.log(`${e.getPlayerLogName(player)} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】，回复1点体力`, 'skill', { playerId: player.id, skill: 'jiushi', flipped: true });
                    e.emit('skill_activated', { playerId: player.id, skillId: 'jiushi', message: '酒诗：濒死自救' });
                    e.emit('player_flip', { playerId: player.id, flipped: true });
                    continue;
                } else if (resp.response === 'tao' || resp.response === 'use') {
                    const respCard = player.handCards.find(c => c.id === resp.cardId);
                    if (respCard) {
                        const isJiuCard = respCard.key === 'jiu';
                        const isRedCardNotTao = (respCard.color === 'red' || respCard.suit === 'heart' || respCard.suit === 'diamond') && respCard.key !== 'tao';

                        if (isJiuCard && !isSelf) {
                            // 酒不能救其他玩家（酒诗技能仅能自救），跳过本轮询问，交给下一名玩家
                            e.log(`${e.getPlayerLogName(player)} 试图用【酒】救助${e.getPlayerLogName(target)}，但【酒】仅能自救`, 'system', { playerId: player.id, targetId: target.id });
                            break;
                        }

                        if (isRedCardNotTao && hasJijiu && isNotPlayerTurn) {
                            e.log(`${e.getPlayerLogName(player)} 发动【急救】，将【${respCard.name}】当作【桃】使用`, 'skill', { playerId: player.id, skill: 'jijiu' });
                            e.emit('skill_activated', { playerId: player.id, skillId: 'jijiu', message: '急救' });
                        }

                        await e.useCardFromHand(player, respCard, { reason: 'use' });

                        // 第 31 批 P31a（2026-06-15）：统一调底层 HealSystem.healAsync
                        // 桃 / 酒（在濒死时回 1 点）/ 红色非桃（jijiu 视为桃）全部走同一接口
                        // 不再硬编码 target.hp += 1 + emit('heal') + log
                        await e.healSystem.healAsync(target, player, 1, {
                            reason: isJiuCard ? 'dying_jiu' : (isRedCardNotTao ? 'dying_jijiu' : 'dying_tao'),
                            cardKey: respCard.key,
                            skill: isRedCardNotTao && hasJijiu && isNotPlayerTurn ? 'jijiu' : undefined,
                            isDying: true,
                            isVirtual: isRedCardNotTao && hasJijiu && isNotPlayerTurn
                        });

                        const cardName = isJiuCard ? '酒' : (isRedCardNotTao ? '桃(急救)' : '桃');
                        e.emit('player_response', { playerId: player.id, responseType: 'tao', card: respCard.toJSON ? respCard.toJSON() : respCard, targetId: target.id, gameState: e.getGameState() });
                    } else {
                        break;
                    }
                } else {
                    break;
                }
            }
        }

        e._dyingPlayerId = null;

        if (target.hp <= 0 && !target.isDead) {
            await e.checkAndPromptRevealHero(target, 'dying_end');

            if (target.hp > 0) {
                e.log(`${e.getPlayerLogName(target)} 亮将后体力恢复至${target.hp}，脱离濒死状态`, 'heal', { playerId: target.id, currentHp: target.hp });
                e.emit('player_saved', { playerId: target.id, currentHp: target.hp, reason: 'reveal_hero', gameState: e.getGameState() });
            } else {
                target.isDead = true;
                // 必须 await: processPlayerDeath 内部需要触发 onDeath 时点(行殇),
                // 并等待行殇/断肠等技能结算完毕,才能让铁索连环传导伤害继续到下一名玩家
                await this.processPlayerDeath(target, source);
            }
        }
    }

    /**
     * 涅槃辅助（濒死救援循环中调用）
     * 第 23 批（2026-06-12）：完全走 SkillRegistry（NiepanSkill 已在濒死时点处理）
     * 旧实现已删除，由 NiepanSkill 在濒死时点统一处理
     */
    async executeNiepanDying(player, target) {
        const e = this.engine;
        if (e.skillRegistry?.hasPlayerSkill(player, 'niepan')) {
            // 触发涅槃逻辑：通过死信号触发 NiepanSkill 监听
            const ctx = { player, target, reason: 'niepan_dying' };
            await e.skillRegistry.dispatchTiming('onDeath', ctx, player);
        }
    }

    /**
     * 唯一死亡清理入口（语义化动作名，与 handleXxx 前缀彻底分离）
     * 救援失败/特殊死亡 → 清理横置/闪电 + 击败奖励 + 弃牌 + 触发行殇/断肠 + 游戏结束检查
     *
     * @param {Object} player - 死亡玩家
     * @param {Object|null} killer - 击杀者（可为 null，如绝杀/自己濒死）
     */
    async processPlayerDeath(player, killer) {
        const e = this.engine;

        if (player.isDualHeroMode && player.dualHeroSubMode === 'an') {
            const hasRevealedPrimary = player.heroes.some(h => h.slot === 'primary' && h.status === 'revealed');
            if (!hasRevealedPrimary) {
                const primaryHero = player.heroes.find(h => h.slot === 'primary');
                if (primaryHero && primaryHero.status === 'hidden') {
                    await e.revealHeroForPlayer(player, 'primary', 'death_auto');
                }
            }
            const hasRevealedSecondary = player.heroes.some(h => h.slot === 'secondary' && h.status === 'revealed');
            if (!hasRevealedSecondary) {
                const secondaryHero = player.heroes.find(h => h.slot === 'secondary');
                if (secondaryHero && secondaryHero.status === 'hidden') {
                    await e.revealHeroForPlayer(player, 'secondary', 'death_auto');
                }
            }
        }

        const roleNames = { lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' };
        const roleSuffix = e.gameMode === 'identity' && player.role ? `（${roleNames[player.role] || player.role}）` : '';
        e.log(`${e.getPlayerLogName(player)}${roleSuffix} 死亡${killer ? '，击杀者是' + e.getPlayerLogName(killer) : ''}`, 'system', {
            playerId: player.id,
            killerId: killer?.id,
            role: player.role
        });

        // 第 19 批（2026-06-12）：玩家死亡清理横置 — 按用户规则**不**经 ChainStateSystem
        // 官方规则（用户 2026-06-12 提供）：
        //   "当角色死亡时，其武将牌会被移出游戏。因此，该角色身上的"横置"状态会随武将牌一同被彻底清理，
        //    不再存在于场上。"
        //   "由于"横置"本身是一种状态，而非一个主动的动作，因此不存在"角色死亡导致解除横置"
        //    从而触发"横置/重置后"相关技能（如陈群的【法恩】）的情况。"
        //   → **直接字段修改，不触发 beforeUnchain / afterUnchain 时点，不触发法恩**
        //   → 死亡本身**清理**横置状态（无时点）
        player.chained = false;
        if (e.judgeCards.has(player.id)) {
            e.judgeCards.set(player.id, e.judgeCards.get(player.id).filter(c => c.key !== 'shandian'));
        }
        player.judgeCards = player.judgeCards.filter(c => c.key !== 'shandian');

        if (killer) {
            if (!killer.killCount) killer.killCount = 0;
            killer.killCount++;
        }

        // === 处理击败奖励（P5 摸牌流程统一，2026-06-11 走 executeDraw）===
        if (killer && killer !== player && !killer.isDead) {
            // 1. 身份场击败奖励
            if (e.gameMode === 'identity') {
                if (player.role === 'rebel') {
                    e.log(`${e.getPlayerLogName(player)} 是反贼，${e.getPlayerLogName(killer)} 获得3张牌`, 'system');
                    await e.drawCardsAsync(killer, 3, {
                        phase: 'reward',
                        reason: 'kill_rebel'
                    });
                    // 注：drawCardsAsync 内部已 emit('card_draw')
                }

                if (player.role === 'loyalist' && killer.role === 'lord') {
                    e.log(`${e.getPlayerLogName(killer)} 杀死了忠臣${e.getPlayerLogName(player)}，弃置所有牌！`, 'system');
                    const discardedCards = [];
                    const luoyingCards = [];

                    const handCards = [...killer.handCards];
                    for (const card of handCards) {
                        discardedCards.push({ ...card, zone: 'hand' });
                        luoyingCards.push(card);
                    }
                    killer.handCards = [];

                    const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
                    for (const slot of equipSlots) {
                        const equip = killer.equipments[slot];
                        if (equip) {
                            discardedCards.push({ ...equip, zone: 'equip', slot });
                            await e.discardCard(killer, equip, { from: 'equip' });
                        }
                    }

                    e.emit('player_discard', {
                        playerId: killer.id,
                        cards: discardedCards
                    });
                }
            }
            // 2. 2v2场击败奖励
            else if (e.gameMode === '2v2') {
                const deadTeam = player.team;
                if (deadTeam) {
                    const teammates = e.players.filter(p => !p.isDead && p.team === deadTeam && p.id !== player.id);
                    for (const teammate of teammates) {
                        e.log(`${e.getPlayerLogName(teammate)} 的队友${e.getPlayerLogName(player)}死亡，${e.getPlayerLogName(teammate)}获得1张牌`, 'system');
                        await e.drawCardsAsync(teammate, 1, {
                            phase: 'reward',
                            reason: 'teammate_death_2v2'
                        });
                        // 注：drawCardsAsync 内部已 emit('card_draw')
                    }
                }
            }
            // 3. 混战模式击败奖励
            else if (e.gameMode === 'free') {
                e.log(`${e.getPlayerLogName(killer)} 杀死了${e.getPlayerLogName(player)}，获得1张牌`, 'system');
                await e.drawCardsAsync(killer, 1, {
                    phase: 'reward',
                    reason: 'kill_reward_free'
                });
                // 注：drawCardsAsync 内部已 emit('card_draw')
            }
        }

        const allCardsToDiscard = [];

        const handCards = [...player.handCards];
        for (const card of handCards) {
            allCardsToDiscard.push({ card, zone: 'hand' });
        }
        player.handCards = [];

        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        for (const slot of equipSlots) {
            const equip = player.equipments[slot];
            if (equip) {
                allCardsToDiscard.push({ card: equip, zone: 'equip', slot });
                await e.discardCard(player, equip, { from: 'equip' });
            }
        }

        const judgeCards = [...player.judgeCards];
        for (const card of judgeCards) {
            allCardsToDiscard.push({ card, zone: 'judge' });
        }
        player.judgeCards = [];

        // 检查行殇技能
        await e.triggerTiming('onDeath', { player, killer, allCardsToDiscard });

        // 剩下的牌才正常弃掉
        const discardedCards = [];
        const luoyingCards = [];
        for (const item of allCardsToDiscard) {
            discardedCards.push({ ...item.card, zone: item.zone, slot: item.slot });
            luoyingCards.push(item.card);
        }

        if (luoyingCards.length > 0) {
            await e.discardCards(luoyingCards, player);
        }

        e.emit('player_death', {
            playerId: player.id,
            killerId: killer?.id,
            role: player.role,
            discardedCards
        });

        const gameEndResult = e.checkGameEnd();
        if (gameEndResult) {
            e.gameState = 'ended';
            e.log(`游戏结束！${gameEndResult.reason}`, 'system', { winner: gameEndResult.winner, reason: gameEndResult.reason });
            // 增强结算数据，包含完整玩家信息
            const playerResults = e.players.map(p => ({
                id: p.id,
                name: p.name,
                role: p.role,
                team: p.team,
                isDead: p.isDead,
                faction: p.faction,
                hero: p.hero ? { key: p.hero.key, name: p.hero.name, avatar: p.hero.avatar } : null,
                heroes: p.heroes ? p.heroes.map(h => h && h.data ? { key: h.data.key, name: h.data.name, avatar: h.data.avatar } : null) : null,
                isDualHeroMode: p.isDualHeroMode || false,
                stats: {
                    kills: p.killCount || 0,
                    damageDealt: p.damageDealt || 0,
                    cardsUsed: p.cardsUsedThisTurn || 0,
                    cardsDrawn: 0,
                    healsGiven: 0
                }
            }));
            gameEndResult.players = playerResults;
            gameEndResult.gameMode = e.gameMode;
            gameEndResult.turnCount = e.turnCount;
            e.emit('game_end', gameEndResult);
            return true; // game ended
        }
        return false; // game continues
    }

    // ============================================================
    // 时点分发（GameEngine.registerTimingHandler 薄委托调用）
    // ============================================================

    /**
     * onDyingAskCard 时点（2026-06-11 第 8 批补正）
     * 濒死时点中"询问救援卡牌"的统一入口
     * 挂在此时点的技能：急救 (jijiu) / 酒诗 (jiushi)
     * 注意：本时点**不处理**基础桃/酒（这些走 useCardFromHand 通用流程）
     */
    async dispatchOnDyingAskCard(context) {
        const { player, dyingTarget } = context;
        if (!player || !dyingTarget) return;
        if (this.engine.skillRegistry && typeof this.engine.skillRegistry.dispatchTiming === 'function') {
            await this.engine.skillRegistry.dispatchTiming('onDyingAskCard', context, player);
        }
    }

    /**
     * onDyingAskSpecialty 时点（2026-06-11 第 8 批补正）
     * 濒死时点中"询问特殊技能"的统一入口
     * 挂在此时点的技能：涅槃 (niepan) / 未来其他濒死特殊技能
     */
    async dispatchOnDyingAskSpecialty(context) {
        const { player, dyingTarget } = context;
        if (!player || !dyingTarget) return;
        if (this.engine.skillRegistry && typeof this.engine.skillRegistry.dispatchTiming === 'function') {
            await this.engine.skillRegistry.dispatchTiming('onDyingAskSpecialty', context, player);
        }
    }

    /**
     * onDeath 时点（薄分发到 SkillRegistry）
     * - 行殇：所有存活玩家广播（除了死亡者自己）
     * - 断肠：死亡者自己（如果有断肠技能）触发 killer 失去技能效果
     */
    async dispatchOnDeath(context) {
        const e = this.engine;
        const { player, allCardsToDiscard } = context;
        if (!player) return;

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 行殇(HangshangSkill.onDeath) 路由到 dispatchTiming('onDeath', context, p)
        if (e.skillRegistry) {
            for (const p of e.players) {
                if (p.isDead || !p.hasSkill('行殇') || p.id === player.id) continue;
                await e.skillRegistry.dispatchTiming('onDeath', context, p);
                // 行殇已拿走所有牌，清空 allCardsToDiscard（避免后续弃牌堆重复处理）
                if (Array.isArray(allCardsToDiscard) && allCardsToDiscard.length === 0) break;
            }
        }

        // 第 23 批（2026-06-12）：完全走 SkillRegistry（移除 skillMigration 守卫 + 旧实现）
        // 断肠(DuanchangSkill.onDeath) 路由到 dispatchTiming('onDeath', context, player)
        const { killer } = context;
        if (e.skillRegistry && player.hasSkill('断肠') && killer && killer !== player && !killer.isDead) {
            await e.skillRegistry.dispatchTiming('onDeath', context, player);
        }
    }
}
