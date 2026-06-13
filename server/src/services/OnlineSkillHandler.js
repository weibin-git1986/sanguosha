import { TIMEOUT_CONFIG } from '../config/timeout_config.js';

export class OnlineSkillHandler {
    constructor(gameEngine) {
        this.gameEngine = gameEngine;
        this.skillStates = new Map();
    }

    getOrCreateSkillState(playerId, skillId) {
        const key = `${playerId}_${skillId}`;
        if (!this.skillStates.has(key)) {
            this.skillStates.set(key, {
                used: false,
                usedThisTurn: false,
                triggered: false,
                data: {}
            });
        }
        return this.skillStates.get(key);
    }

    resetSkillStates() {
        this.skillStates.clear();
    }

    resetTurnSkillStates(playerId) {
        for (const [key, state] of this.skillStates.entries()) {
            if (key.startsWith(playerId)) {
                state.usedThisTurn = false;
            }
        }
    }

    emitSkillAnimation(playerId, skillId, targets = []) {
        this.gameEngine.emit('skill_activated', {
            playerId,
            skillId,
            targets: targets.map(t => t.id),
            timestamp: Date.now()
        });
    }

    emitJudgeResult(playerId, card, result) {
        this.gameEngine.emit('judge_result', {
            playerId,
            judgeCard: card,
            result: result,
            timestamp: Date.now()
        });
    }

    emitDamage(playerId, targetId, amount, type = 'normal') {
        this.gameEngine.emit('damage', {
            playerId: targetId,
            sourceId: playerId,
            amount,
            damageType: type,
            timestamp: Date.now()
        });
    }

    emitHeal(playerId, amount) {
        this.gameEngine.emit('heal', {
            playerId,
            amount,
            timestamp: Date.now()
        });
    }

    emitCardDraw(playerId, cards) {
        this.gameEngine.emit('card_draw', {
            playerId,
            cards: cards.map(c => this.serializeCard(c)),
            cardCount: cards.length,
            timestamp: Date.now()
        });
    }

    emitCardDiscard(playerId, cards) {
        this.gameEngine.emit('cards_discarded', {
            playerId,
            cards: cards.map(c => this.serializeCard(c)),
            timestamp: Date.now()
        });
    }

    emitPlayerFlip(playerId, flipped) {
        this.gameEngine.emit('player_flip', {
            playerId,
            flipped,
            timestamp: Date.now()
        });
    }

    emitChainBind(playerId, targetIds) {
        this.gameEngine.emit('chain_bind', {
            playerId,
            targetIds,
            timestamp: Date.now()
        });
    }

    emitCardTransfer(fromId, toId, cards) {
        this.gameEngine.emit('card_transfer', {
            fromId,
            toId,
            cards: cards.map(c => this.serializeCard(c)),
            timestamp: Date.now()
        });
    }

    serializeCard(card) {
        if (!card) return null;
        return {
            id: card.id || card._id,
            key: card.key,
            suit: typeof card.suit === 'object' ? card.suit.name : card.suit,
            rank: card.rank,
            name: card.name || card.key
        };
    }

    getPlayer(playerId) {
        return this.gameEngine.players.find(p => p.id === playerId);
    }

    getAlivePlayers() {
        return this.gameEngine.players.filter(p => !p.isDead);
    }

    getPlayerById(playerId) {
        const player = this.getPlayer(playerId);
        return player && !player.isDead ? player : null;
    }

    /**
     * 摸牌统一入口（P5 摸牌流程统一，2026-06-11）
     * 内部委托给 GameEngine.drawCardsAsync，触发完整 6 个时点：
     *   drawBefore → modifyDrawCount → modifyDrawSource → drawOn → drawAfter → handCardsChanged
     * 同时内部已 emit('card_draw')，调用方不要再 emitCardDraw
     */
    async drawCardsAsync(player, count, options = {}) {
        const result = await this.gameEngine.drawCardsAsync(player, count, options);
        return result.cards || [];
    }

    discardCard(card) {
        if (card) {
            this.gameEngine.deck.discard(card);
        }
    }

    calculateDistance(from, to) {
        return this.gameEngine.calculateDistance(from, to);
    }

    // executeBeige 死代码已完全删除（2026-06-12 第 15 批）
    // 迁移到 BeigeSkill.onAfterDamage（bootstrap.js 注册）
    // 旧 P0 bug 修复：方块摸 2 张原实现绕过时点，新实现走 drawCardsAsync
    // 4 花色效果：黑桃(翻面source)/红桃(+1hp target)/方块(摸2张 target)/梅花(弃 source 2张)
    async executeBeige() {
        return { success: false, error: 'BeigeSkill has been migrated to skill class. Use skillRegistry.dispatchTiming("afterDamage", ctx, player) instead.' };
    }

    async executeDuanchang(player, killer) {
        if (!killer || killer.isDead) {
            return { success: false, error: '没有击杀者' };
        }

        this.gameEngine.log(`${player.name} 发动【断肠】，${killer.name}失去所有武将技能`, 'skill');
        this.emitSkillAnimation(player.id, 'duanchang', [killer]);

        killer.skills = [];
        killer.lostAllSkills = true;

        return {
            success: true,
            triggered: true,
            killerId: killer.id
        };
    }

    async executeHangshang(player, deadPlayer, deadCards) {
        if (!deadPlayer || deadPlayer.isDead) {
            return { success: false, error: '无效的死亡角色' };
        }

        this.gameEngine.log(`${player.name} 发动【行殇】`, 'skill');
        this.emitSkillAnimation(player.id, 'hangshang', [deadPlayer]);

        const gainedCards = [];
        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        const equipCards = equipSlots.map(slot => deadPlayer.equipments?.[slot]).filter(c => c);
        const allCards = [
            ...(deadPlayer.handCards || []),
            ...equipCards,
            ...(deadPlayer.judgeCards || [])
        ];

        for (const card of allCards) {
            if (deadPlayer.handCards?.includes(card)) {
                deadPlayer.handCards.splice(deadPlayer.handCards.indexOf(card), 1);
            }
            const slot = equipSlots.find(s => deadPlayer.equipments?.[s] === card);
            if (slot) {
                deadPlayer.equipments[slot] = null;
            }
            if (deadPlayer.judgeCards?.includes(card)) {
                deadPlayer.judgeCards.splice(deadPlayer.judgeCards.indexOf(card), 1);
            }
            player.handCards.push(card);
            gainedCards.push(card);
        }

        if (gainedCards.length > 0) {
            this.emitCardTransfer(deadPlayer.id, player.id, gainedCards);
        }

        this.gameEngine.log(`${player.name} 获得了${gainedCards.length}张牌`, 'card');

        return {
            success: true,
            triggered: true,
            gainedCards: gainedCards.map(c => this.serializeCard(c)),
            count: gainedCards.length
        };
    }

    // 第 18 批（2026-06-12）：executeFangzhu 已迁移到 FangzhuSkill.onAfterDamage
    // 旧实现完全删除（OnlineSkillHandler.js:229-259, 30 行内联代码）
    async executeFangzhu(player, target) {
        return { success: false, error: 'FangzhuSkill has been migrated to skill class. Use skillRegistry.dispatchTiming("afterDamage", ctx, player) instead.' };
    }

    // 第 15 批（2026-06-12）：executeSongwei 已迁移到 SongweiSkill.onAfterJudge
    // 旧实现完全删除（OnlineSkillHandler.js:364-394, 31 行内联代码）

    // 第 9 批（2026-06-11）：executeLuoying 已迁移到 LuoyingSkill.onAfterCardDiscarded，死代码完全删除
    // 旧 P0 bug（line 401 旧实现 `card.suit.name !== 'club' && card.suit !== 'club'`）已被新类彻底规避

    async executeJiushi(player) {
        if (player.flipped) {
            return { success: false, error: '武将牌已翻面，无法发动酒诗' };
        }

        if (this.gameEngine.jiuUsedPlayers.get(player.id)) {
            return { success: false, error: '本回合已经使用过酒' };
        }

        player.flipped = true;
        this.gameEngine.jiuUsedPlayers.set(player.id, true);
        this.gameEngine.log(`${player.name} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】`, 'skill');
        this.emitSkillAnimation(player.id, 'jiushi', []);
        this.emitPlayerFlip(player.id, true);
        this.emitSkillAnimation(player.id, 'jiushi_jiu', []);
        await this.gameEngine.triggerTiming('afterFlipOrChain', { affectedPlayerId: player.id });
        return { success: true, usedAsJiu: true, flipped: true };
    }

    async executeTianyi(player, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【天义】`, 'skill');
        this.emitSkillAnimation(player.id, 'tianyi', [target]);

        // P5 摸牌流程统一（2026-06-11）：走 executeDraw 触发完整时点
        const drawnCards = await this.drawCardsAsync(player, 2, {
            phase: 'skill',
            reason: 'tianyi'
        });
        this.gameEngine.log(`${player.name} 摸了2张牌`, 'card');

        return {
            success: true,
            triggered: true,
            drawCount: 2,
            drawnCards: drawnCards.map(c => this.serializeCard(c))
        };
    }

    // 第 9 批（2026-06-11）：executeXiaoji 已迁移到 XiaojiSkill.onAfterEquipLost，死代码完全删除

    // executeJieyin 死代码已完全删除（2026-06-12 第 15 批）
    // 迁移到 JieyinSkill.onActivateSkill（bootstrap.js 注册）
    // 旧 P0 bug 修复：原实现缺少 target.gender='male' 和 target.hp<maxHp 检查
    // 新实现走 loseCardsFromHandAsync 统一失去入口
    async executeJieyin() {
        return { success: false, error: 'JieyinSkill has been migrated to skill class. Use skillRegistry.dispatchTiming("onActivateSkill", ctx, player) instead.' };
    }

    // executeDingpin 死代码已完全删除（2026-06-11 第 11 批）
    // 迁移到 DingpinSkill.onActivateSkill（bootstrap.js 注册）
    // 旧实现 5 个 P0/P1 bug：未检查受伤、未检查类别差异、未查 usedOnTargets、无类别追踪、翻面 toggle 错
    async executeDingpin() {
        return { success: false, error: 'DingpinSkill has been migrated to skill class. Use skillRegistry.dispatchTiming("onActivateSkill", ctx, player) instead.' };
    }

    // 第 18 批（2026-06-12）：executeFaen 已迁移到 FaenSkill.onAfterFlipOrChain
    // 旧实现完全删除（OnlineSkillHandler.js:326-347, 21 行内联代码）
    async executeFaen(player, target) {
        return { success: false, error: 'FaenSkill has been migrated to skill class. Use skillRegistry.dispatchTiming("afterFlipOrChain", ctx, player) instead.' };
    }

    async executeNiepan(player) {
        const state = this.getOrCreateSkillState(player.id, 'niepan');
        if (state.used) {
            return { success: false, error: '涅槃已使用' };
        }

        if (player.hp > 0) {
            return { success: false, error: '未处于濒死状态' };
        }

        this.gameEngine.log(`${player.name} 发动【涅槃】`, 'skill');
        this.emitSkillAnimation(player.id, 'niepan', []);

        const discardedAll = [];
        const lostEquips = [];

        if (player.handCards && player.handCards.length > 0) {
            const handCardsToDiscard = [...player.handCards];
            discardedAll.push(...handCardsToDiscard);
            for (const c of handCardsToDiscard) await this.gameEngine.discardCard(player, c, { reason: 'niepan' });
        }

        for (const slot of ['weapon', 'armor', 'horsePlus', 'horseMinus']) {
            const card = player.equipments ? player.equipments[slot] : null;
            if (card) {
                await this.gameEngine.discardCard(player, card, { reason: 'niepan', from: 'equip' });
                discardedAll.push(card);
            }
        }

        if (player.judgeCards && player.judgeCards.length > 0) {
            for (const card of [...player.judgeCards]) {
                const idx = player.judgeCards.indexOf(card);
                if (idx > -1) {
                    player.judgeCards.splice(idx, 1);
                    discardedAll.push(card);
                    this.discardCard(card);
                }
            }
        }

        if (discardedAll.length > 0) {
            this.emitCardDiscard(player.id, discardedAll);
        }

        for (const { slot, card } of lostEquips) {
            await this.gameEngine.triggerTiming('afterEquipLost', { playerId: player.id, slot, lostCard: card });
        }

        if (player.flipped) {
            player.flipped = false;
            this.emitPlayerFlip(player.id, false);
        }

        player.chained = false;

        // P5 摸牌流程统一（2026-06-11）：走 executeDraw 触发完整时点
        const drawnCards = await this.drawCardsAsync(player, 3, {
            phase: 'skill',
            reason: 'niepan'
        });
        this.gameEngine.log(`${player.name} 摸了3张牌`, 'card');

        player.hp = 3;
        this.emitHeal(player.id, player.hp);
        this.gameEngine.log(`${player.name} 回复体力至3点`, 'heal');

        state.used = true;

        return {
            success: true,
            triggered: true,
            discardedCards: discardedAll.map(c => this.serializeCard(c)),
            drawnCards: drawnCards.map(c => this.serializeCard(c)),
            hp: player.hp,
            maxHp: player.maxHp
        };
    }

    // executeWansha 死代码已完全删除（2026-06-11 第 12 批）
    // 迁移到 WanshaSkill.canRescueWithTao（LockedSkill + 纯被动统一查询接口）
    async executeWansha() {
        return { success: false, error: 'WanshaSkill has been migrated to skill class. Use skillRegistry.canRescueWithTao instead.' };
    }

    // executeWeimu 死代码已完全删除（2026-06-11 第 12 批）
    // 迁移到 WeimuSkill.canBeTargetedByCard（LockedSkill + 纯被动统一查询接口）
    async executeWeimu() {
        return { success: false, error: 'WeimuSkill has been migrated to skill class. Use skillRegistry.canBeTargetedByCard instead.' };
    }

    async executeLuanwu(player) {
        const state = this.getOrCreateSkillState(player.id, 'luanwu');
        if (state.used) {
            return { success: false, error: '乱武已使用' };
        }

        this.gameEngine.log(`${player.name} 发动【乱武】`, 'skill');
        this.emitSkillAnimation(player.id, 'luanwu', []);

        const otherPlayers = this.gameEngine.players.filter(p => !p.isDead && p.id !== player.id);
        const affectedPlayers = [];

        for (const p of otherPlayers) {
            let minDistance = Infinity;
            let closestTargets = [];

            for (const target of this.gameEngine.players) {
                if (target !== p && !target.isDead) {
                    const distance = this.calculateDistance(p, target);
                    if (distance < minDistance) {
                        minDistance = distance;
                        closestTargets = [target];
                    } else if (distance === minDistance) {
                        closestTargets.push(target);
                    }
                }
            }

            const target = closestTargets.length > 0 ? closestTargets[0] : null;

            if (!target) {
                await this.gameEngine.dealDamageAsync(p, player, 1, 'normal');
                this.gameEngine.log(`${p.name} 没有目标，失去1点体力`, 'damage');
                affectedPlayers.push({ playerId: p.id, action: 'damage' });
                continue;
            }

            const hasSha = p.handCards?.some(c => c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha');

            if (!hasSha) {
                await this.gameEngine.dealDamageAsync(p, player, 1, 'normal');
                this.gameEngine.log(`${p.name} 没有杀，失去1点体力`, 'damage');
                affectedPlayers.push({ playerId: p.id, action: 'damage' });
            } else {
                this.gameEngine.log(`${p.name} 对${target.name}使用了一张杀`, 'card');
                affectedPlayers.push({ playerId: p.id, action: 'sha', targetId: target.id });

                const shaCard = p.handCards.find(c => c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha');
                if (shaCard) {
                    await this.gameEngine.useCardFromHand(p, shaCard, { reason: 'use' });
                    await this.gameEngine.executeSha(p, target, { card: shaCard });
                } else {
                    await this.gameEngine.dealDamageAsync(p, player, 1, 'normal');
                }
            }
        }

        state.used = true;

        return {
            success: true,
            triggered: true,
            affectedPlayers
        };
    }

    // 第 10 批（2026-06-11）：executeMengjin 已迁移到 MengjinSkill.onAfterShaDodged，死代码完全删除
    // 触发时点：afterShaDodged（已存在，2026-06-10 项目补正）；ShaUseSystem.handleTimingAfterShaDodged 加 skillMigration.mengjin 守卫

    // executeJuece 死代码已完全删除（2026-06-12 第 15 批）
    // 迁移到 JueceSkill.onTurnEndBefore（bootstrap.js 注册）
    // 旧 P0 bug 修复：原实现是空 stub，未实现本回合失去过牌过滤
    // 新实现：turnEndBefore 时点自动触发，targets 列表来自 ctx.lostCardTargets
    async executeJuece() {
        return { success: false, error: 'JueceSkill has been migrated to skill class. Use skillRegistry.dispatchTiming("turnEndBefore", ctx, player) instead.' };
    }

    async executeMieji(player, target, card) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【灭计】`, 'skill');
        this.emitSkillAnimation(player.id, 'mieji', [target]);

        if (card) {
            await this.gameEngine.placeCardToDeck(player, card, { position: 'top', reason: 'mieji' });
        }

        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        const allTargetCards = [
            ...(target.handCards || []),
            ...equipSlots.map(slot => target.equipments?.[slot]).filter(c => c)
        ];

        let discardedCard = null;
        if (allTargetCards.length > 0) {
            discardedCard = allTargetCards[Math.floor(Math.random() * allTargetCards.length)];

            await this.gameEngine.discardCard(target, discardedCard, { reason: 'mieji' });

            this.emitCardDiscard(target.id, [discardedCard]);
            this.gameEngine.log(`${target.name} 弃置了【${discardedCard?.name || '牌'}】`, 'card');

            player.handCards.push(discardedCard);
            this.emitCardTransfer(target.id, player.id, [discardedCard]);
            this.gameEngine.log(`${player.name} 获得了【${discardedCard?.name || '牌'}】`, 'card');
        }

        return {
            success: true,
            triggered: true,
            topCard: this.serializeCard(card),
            gainedCard: this.serializeCard(discardedCard)
        };
    }

    // 第 18 批（2026-06-12）：executeFencheng 已迁移到 FenchengSkill.onActivateSkill
    // 旧实现完全删除（OnlineSkillHandler.js:557-618, 61 行内联代码）
    // **修复 P0 BUG**：旧实现用 state.used 简易标志限定技，新 Skill 类改用 checkSkillLimit
    async executeFencheng(player) {
        return { success: false, error: 'FenchengSkill has been migrated to skill class. Use skillRegistry.dispatchTiming("onActivateSkill", ctx, player) instead.' };
    }

    async executeQicai(player) {
        return {
            success: true,
            passive: true,
            noDistanceLimit: true,
            message: '奇才生效，锦囊牌无距离限制'
        };
    }

    async executeLiuli(player, source, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【流离】`, 'skill');
        this.emitSkillAnimation(player.id, 'liuli', [source, target]);

        const handCards = player.handCards || [];
        const equipCards = Object.values(player.equipments || {}).filter(e => e !== null);
        const allCards = [...handCards, ...equipCards];
        if (allCards.length > 0) {
            const card = allCards[allCards.length - 1];
            await this.gameEngine.discardCard(player, card, { reason: 'liuli' });
        }

        return {
            success: true,
            triggered: true,
            deflectFrom: source.id,
            deflectTo: target.id
        };
    }

    async executeTieji(player, target) {
        // ⚠️ 死代码 + Bug（2026-06-09 审核发现）
        // 真实执行路径：GameEngine.handleTimingCanRespondShan:5283-5318（与服务端同源，联机模式走同一时点）
        // 旧实现是简化版：直接 cannotBeDodged=true 跳过判定，这是规则级严重 bug（铁骑必须判定红色才生效）。
        // 联机模式不会真的走到这里，但保留旧入口会导致回归风险。
        // 任何调用方都会立即报错，便于发现遗漏的迁移点。
        throw new Error(
            '[OnlineSkillHandler.executeTieji] 死代码 + Bug：铁骑已由 handleTimingCanRespondShan 统一处理（联机/单机同源），请使用 SkillRegistry 而非本入口。'
        );
    }

    // executeJijiu 已于 2026-06-11 第 8 批迁移中清理
    // 旧实现：OnlineSkillHandler.executeJijiu (OnlineSkillHandler.js:948-972) 协议占位
    // 新实现：JijiuSkill.js（isConvert=true + onActivateSkill + GameEngine.handleDyingAsync 路由）
    // 死代码处理：用户决定 2026-06-11 "不保留（旧实现作死代码清理）"
    // → 完全删除函数体

    // executeLeiji 死代码已完全删除（2026-06-12 第 16 批）
    // 迁移到 LeijiSkill.onAfterShanPlayed（bootstrap.js 注册）
    // 旧 P0 bug 修复：判定 `rank >= 2 && rank <= 9` 是闪电的限制，官方规则雷击只判花色 = 黑桃
    async executeLeiji() {
        return { success: false, error: 'LeijiSkill has been migrated to skill class. Use skillRegistry.dispatchTiming("afterShanPlayed", ctx, player) instead.' };
    }

    async executeGuidao(player, target) {
        if (!target || target.isDead) {
            return { success: false, error: '无效的目标' };
        }

        this.gameEngine.log(`${player.name} 发动【鬼道】`, 'skill');
        this.emitSkillAnimation(player.id, 'guidao', [target]);

        return {
            success: true,
            triggered: true,
            canModify: true,
            message: '可以选择一张黑色牌替换判定牌'
        };
    }

    // executeLianhuan 已于 2026-06-11 第 8 批迁移中清理
    // 旧实现：OnlineSkillHandler.executeLianhuan (OnlineSkillHandler.js:1022-1030) 协议占位（返回 convertTo='tiesuo'）
    // 新实现：LianhuanSkill.js（isConvert=true + onActivateSkill + executeTiesuo/recastCardAsync 复用）
    // 死代码处理：用户决定 2026-06-11 "不保留（旧实现作死代码清理）"
    // → 完全删除函数体

    async executeBuqu(player, damageCard) {
        this.gameEngine.log(`${player.name} 发动【不屈】`, 'skill');
        this.emitSkillAnimation(player.id, 'buqu', []);

        const sameRankCards = player.handCards?.filter(c => c.rank === damageCard?.rank) || [];

        if (sameRankCards.length > 0) {
            for (const c of sameRankCards) await this.gameEngine.discardCard(player, c, { reason: 'buqu' });

            player.maxHp = Math.min(5, player.maxHp + 1);
            player.hp = Math.min(player.maxHp, player.hp + 1);
            this.emitHeal(player.id, 1);
            this.gameEngine.log(`${player.name} 体力上限+1，当前体力${player.hp}/${player.maxHp}`, 'system');

            return {
                success: true,
                triggered: true,
                removedCards: sameRankCards.map(c => this.serializeCard(c)),
                hpBonus: 1
            };
        }

        return {
            success: true,
            triggered: false
        };
    }

    async executeTianshu(player) {
        this.gameEngine.log(`${player.name} 发动【天书】`, 'skill');
        this.emitSkillAnimation(player.id, 'tianshu', []);

        return {
            success: true,
            triggered: true,
            judgeAgain: true,
            message: '进行额外判定'
        };
    }
}

export const onlineSkillHandler = null;
