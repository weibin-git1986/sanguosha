// 伤害系统 — 从 GameEngine 拆分出的独立模块
// 处理伤害结算、体力流失、铁索连环传导

import { Utils } from '../utils/Utils.js';

export class DamageSystem {
    constructor(engine) {
        this.engine = engine;
    }

    dealDamage(target, source, amount, type = 'normal', fromChain = false, card = null) {
        // 第 20 批（2026-06-12）：dealDamage 同步版已完全删除
        // 历史背景：早期同步实现，使用 triggerTimingSync/onDying/processPlayerDeath 等同步时点
        // 删除原因：整个同步处理链（dealDamage sync → propagateChainDamageSync → dealDamage sync）全为死代码
        //   - 外部代码 0 处调用 e.dealDamage() 同步版（全部用 dealDamageAsync — 19+ 处）
        //   - 同步版调用 processPlayerDeath（async）有 Promise 同步性问题
        //   - 同步版用 triggerTimingSync 而非 triggerTiming，与异步 Skill 化体系不兼容
        // 保留异步版 dealDamageAsync（被外部 19+ 处使用）
        // ⚠️ 不要重新引入此方法，否则会破坏"全异步化"一致性
        throw new Error('DamageSystem.dealDamage (sync) has been removed in Batch 20 (2026-06-12). Use DamageSystem.dealDamageAsync instead.');
    }

    async dealDamageAsync(target, source, amount, type = 'normal', fromChain = false, card = null) {
        const e = this.engine;
        if (target.isDead) return { success: false, error: '目标已死亡' };
        if (e.gameState === 'ended') return { success: false, error: '游戏已结束' };

        // 修复（2026-07-29）：传导判定改为"受伤时"横置状态，而非"dealDamageAsync 入口"状态
        //   官方规则：只有受伤害者在"受到伤害的瞬间"处于横置状态，才触发铁索传导。
        //   原实现：在 dealDamageAsync 最入口缓存 wasChainedBeforeDeath = target.chained，
        //     但 beforeDamage / modifyDamageAmount / onCausingDamage / onReceivingDamage 等
        //     时点可能改变 target.chained，导致"入口横置但受伤时已不横置"时仍错误传导。
        //   修复：延迟到实际扣血前（target.hp -= amount）才捕获横置状态，
        //     确保严格对齐"受伤瞬间"的横置判定。
        let wasChainedWhenDamaged = false;

        const beforeContext = { target, source, amount, type, cancelled: false };
        await e.triggerTiming('beforeDamage', beforeContext);
        if (beforeContext.cancelled) return { success: true, cancelled: true };

        const beforeResult = e.emit('damage_before', {
            targetId: target.id, sourceId: source?.id, amount, type, cancelled: false, fromChain
        });
        if (beforeResult && beforeResult.cancelled) return { success: true, cancelled: true };

        // 修复（2026-06-29）：传导伤害时（fromChain=true）跳过攻击方加成
        // 官方规则：铁索连环传导的是"同样的伤害"（已被加成过的最终值），
        // 攻击方加成（裸衣/古锭刀等）不应重复生效，但防御方减伤（白银狮子）和
        // 防御方防具效果（藤甲火伤+1）应独立结算
        const damageContext = { source, target, amount, type, card, fromChain };
        // 架构统一（2026-07-25）：modifyDamageAmount 是聚合查询型时点
        //   阶段1 handleTimingModifyDamageAmount 调用 SkillRegistry.modifyDamage 聚合接口
        //   （getDamageBonuses + getDamageReductions），不走事件派发
        //   skipPlayerDispatch: true 跳过阶段2，避免无技能订阅时冗余遍历
        e.triggerTimingSync('modifyDamageAmount', damageContext, { skipPlayerDispatch: true });
        amount = damageContext.amount;

        // onCausingDamage 时点（攻击方装备加成，如古锭刀）
        // 传导伤害时跳过（避免攻击方装备加成重复生效）
        if (!fromChain) {
            // Bug1 修复（2026-07-27）：合并为单次 triggerTiming 调用
            //   根因：阶段2（triggerTiming 第 999-1027 行）已自动按座次逆时针遍历所有玩家
            //   （含 source 自己），装备技能（古锭刀）通过 isOwnedBy(ctx.source) 自行判断触发
            //   原3次调用（skillType: 'hero'/'equip'/'other'）导致同一技能被触发3次
            //   （无技能检查 skillType 字段，全局搜索确认）
            //   修复：单次调用即可，amount 通过 ctx 引用同步修改
            const onCausingCtx = { source, target, amount, type, card };
            await e.triggerTiming('onCausingDamage', onCausingCtx);
            amount = onCausingCtx.amount;
        }

        // onReceivingDamage 时点（防御方装备效果，如藤甲火伤+1、白银狮子减伤）
        // Bug1 修复（2026-07-27）：合并为单次 triggerTiming 调用
        //   阶段2 自动遍历所有玩家（含 target 自己），装备技能通过 isOwnedBy(ctx.target)
        //   或 ctx.target === player 自行判断触发，无需按 skillType 分发
        const onReceivingCtx = { target, source, amount, type, card };
        await e.triggerTiming('onReceivingDamage', onReceivingCtx);
        amount = onReceivingCtx.amount;

        const wasFlippedBeforeDamage = target.flipped;
        const damageTypeName = { normal: '普通', fire: '火焰', thunder: '雷电', poison: '毒' }[type] || '普通';
        // 修复（2026-07-29）：在实际扣血前捕获横置状态（对齐"受伤瞬间"语义）
        wasChainedWhenDamaged = target.chained;
        target.hp -= amount;
        target.lastDamageSource = source;
        target.lastDamageCard = card;
        if (card && card.convertedCards && card.convertedCards.length > 0) {
            target.lastDamageSourceCards = card.convertedCards;
        } else {
            target.lastDamageSourceCards = null;
        }
        target.damageTaken += amount;
        if (source) source.damageDealt += amount;

        await e.triggerTiming('onDamage', { target, source, amount, type });

        // 修复（2026-07-21 Bug 13/15）：伤害日志增加卡牌来源信息
        //   原实现：日志仅输出 target/source/amount/type/hp，未包含造成伤害的卡牌
        //   导致审计时无法从伤害日志直接判断伤害是由哪张牌造成的（杀/决斗/闪电/南蛮/万箭等）
        //   修复：当存在 card 参数时追加"（来自【XX】）"信息，同步更新 emit('damage') 元数据
        //   复用 Utils.formatCardSimple 公共方法（不硬编码卡牌名）
        //   无 card 参数时（如体力流失）保持原格式不变
        const cardDesc = card ? `（来自${Utils.formatCardSimple(card)}）` : '';
        e.log(`${e.getPlayerLogName(target)} 受到${source ? '来自' + e.getPlayerLogName(source) + '的' : ''}${amount}点${damageTypeName}伤害${cardDesc}，剩余体力${target.hp}`, 'damage', {
            targetId: target.id, sourceId: source?.id, amount, type, currentHp: target.hp, fromChain,
            cardId: card?.id || null,
            cardName: card?.name || null,
            cardKey: card?.key || null
        });

        e.emit('damage', {
            targetId: target.id, sourceId: source?.id, amount, type,
            currentHp: target.hp, maxHp: target.maxHp, fromChain,
            cardId: card?.id || null,
            cardName: card?.name || null,
            cardKey: card?.key || null
        });

        e.emit('damage_after', { targetId: target.id, sourceId: source?.id, amount, type, fromChain });

        // 修复（2026-07-14，Bug 3）：调整铁索传导与濒死结算的顺序
        //   原实现（第 33 批 2026-07-10，基于错误规则理解）：先传导后濒死结算
        //     → 原始目标 hp=0 后濒死结算被延迟到传导结束后
        //     → 传导过程中其他角色濒死时，原始目标（hp=0, isDead=false）能参与救援
        //   官方规则（2026-07-14 用户纠正）：铁索连环传导一个结算一个（含濒死/死亡结算），
        //     但死亡不终止传导。正确顺序：原始目标先濒死结算 → 然后传导 → 每个传导目标也即时濒死结算
        //   修复：将原始目标的濒死结算提前到传导之前
        if (target.hp <= 0) {
            await e.triggerTiming('onDying', { player: target, source });
            await e.rescueDyingAsync(target, source);
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };

        // 修复（2026-07-22 B13）：afterCausingDamage + afterDamage 移到链传导之前
        //   原实现：先传导后触发 afterCausingDamage/afterDamage
        //     → 原始目标的"受到伤害后"技能（如反间/烈弓等）延迟到传导结束才触发
        //   官方规则：原始目标先完整结算（濒死 + afterCausingDamage + afterDamage），
        //     然后再传导给横置角色
        if (source && !source.isDead) {
            await e.triggerTiming('afterCausingDamage', { source, target, amount, type });
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };

        if (!target.isDead && target.hp > 0) {
            await e.triggerTiming('afterDamage', { target, source, amount, type, wasFlippedBeforeDamage, lastDamageCard: card });
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };

        // 铁索传导：在原始目标完整结算（濒死 + afterCausingDamage + afterDamage）之后
        // 官方规则：即使原始目标死亡，传导仍继续；每个传导目标受伤害后也即时濒死结算
        if (!fromChain && wasChainedWhenDamaged && (type === 'fire' || type === 'thunder')) {
            e.ignoreArmorInDamage.delete(source?.id);
            await this.propagateChainDamage(target, source, amount, type);
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };

        return { success: true, remainingHp: target.hp };
    }

    async propagateChainDamage(originTarget, source, originalAmount, type) {
        const e = this.engine;

        // 第 19 批（2026-06-12）：铁索连环传导 — 解除横置改用 ChainStateSystem
        // 旧实现：直接 `originTarget.chained = false` + emit('chain_unbind')
        // 新实现：unchainPlayerAsync — 触发 beforeUnchain / afterUnchain 时点
        if (originTarget.chained) {
            await e.chainStateSystem.unchainPlayerAsync(originTarget, {
                reason: 'tiesuo_propagate',
                source,
                skill: 'tiesuo'
            });
        }

        const originIdx = e.players.indexOf(originTarget);
        const orderedChained = [];
        // 修复（2026-07-24）：传导顺序改为正向（行动顺序）
        //   原实现 originIdx - i 为反向迭代，与官方规则"按行动顺序传导"不符
        //   官方规则：从受伤害角色的下一位开始，按座位顺序正向传导
        for (let i = 1; i < e.players.length; i++) {
            const idx = (originIdx + i) % e.players.length;
            const player = e.players[idx];
            if (player.chained && !player.isDead && player !== originTarget) {
                orderedChained.push(player);
            }
        }

        // 第 27 批修复（2026-07-09）：仅当存在其他横置角色时才输出传导日志
        // 避免单一横置角色（仅 originTarget）时仍打印"传导伤害"的误导性日志
        if (orderedChained.length === 0) return;
        e.log('【铁索连环】传导伤害！', 'skill');

        // 官方规则对齐（2026-07-14 用户纠正）：
        //   铁索连环传导是"传导一个就结算一个"（包括濒死/死亡结算），
        //   但死亡不会终止传导 —— 即使某个传导目标死亡，仍继续传给下一个横置角色。
        //   原实现（先全部受伤再统一濒死结算）是错误的，已回滚。
        //   注：dealDamageAsync 内部会处理濒死/死亡结算，传导循环只需确保
        //   即使目标死亡也不 break，继续处理下一个横置角色。
        for (const chained of orderedChained) {
            // 游戏结束才终止传导（官方规则：游戏结束优先于一切）
            if (e.gameState === 'ended') return;
            // 已死亡的目标不再受伤（但传导不终止，继续下一个）
            if (chained.isDead) continue;

            // dealDamageAsync 内部完整处理：受伤 → 濒死结算 → afterCausingDamage → afterDamage
            // 传导一个就结算一个，死亡不终止传导（循环继续）
            const result = await this.dealDamageAsync(
                chained, source, originalAmount, type, true, originTarget.lastDamageCard
            );

            // 修复（2026-07-22 B12）：解除横置移到 dealDamageAsync 之后
            //   原实现：先 unchainPlayerAsync 再 dealDamageAsync
            //     → 目标在受到伤害时已是竖置状态，与官方规则"先受伤再断链"不符
            //   官方规则：铁索传导是"伤害传到 → 受伤 → 断链"，断链在受伤之后
            //   若伤害被取消（cancelled），不断链（保持横置）
            if (!(result && result.cancelled) && chained.chained) {
                await e.chainStateSystem.unchainPlayerAsync(chained, {
                    reason: 'tiesuo_propagate',
                    source,
                    skill: 'tiesuo'
                });
            }
            // 不 break：即使目标死亡，仍继续传导给下一个横置角色
        }
    }

    propagateChainDamageSync(originTarget, source, originalAmount, type) {
        // 第 20 批（2026-06-12）：propagateChainDamageSync 同步版已完全删除
        // 历史背景：早期 dealDamage 同步版内部递归调用
        // 删除原因：整个同步处理链（dealDamage sync → propagateChainDamageSync → dealDamage sync）全为死代码
        //   - 外部代码 0 处调用 e.dealDamage() 同步版（全部用 dealDamageAsync）
        //   - propagateChainDamageSync 同步版 0 处外部调用
        //   - 同步版用 triggerTimingSync 而非 triggerTiming，与异步 Skill 化体系不兼容
        // 保留异步版 propagateChainDamage（被 propagateChainDamageSync 同步版调用 — 删除后也无外部调用，但保留作为 API）
        // ⚠️ 不要重新引入此方法，否则会破坏"全异步化"一致性
        throw new Error('DamageSystem.propagateChainDamageSync has been removed in Batch 20 (2026-06-12). Use DamageSystem.propagateChainDamage (async) instead.');
    }

    loseHp(target, amount, options = {}) {
        const e = this.engine;
        if (target.isDead) return { success: false, error: '目标已死亡' };
        if (e.gameState === 'ended') return { success: false, error: '游戏已结束', gameEnded: true };

        target.hp -= amount;

        // silentLog：由上层调用决定是否输出人类可读日志（与 loseCardsFromHandAsync 的 silentLog 接口对齐）
        // 上层已提供上下文日志时传 silentLog=true 避免重复
        if (!options.silentLog) {
            e.log(`${e.getPlayerLogName(target)} 失去${amount}点体力，剩余体力${target.hp}`, 'hpLost', {
                targetId: target.id, amount, currentHp: target.hp, type: 'loseHp'
            });
        }

        e.emit('lose_hp', { targetId: target.id, amount, currentHp: target.hp, maxHp: target.maxHp });
        e.triggerTimingSync('afterLoseHp', { target, amount });

        if (target.hp <= 0) {
            e.triggerTimingSync('onDying', { player: target, source: null });
            target.isDead = true;
            // processPlayerDeath 是 async,这里同步调用会立即返回 Promise (truthy)
            // 修复: 不要用其返回值判断游戏结束(永远 truthy)
            e.processPlayerDeath(target, null);
            if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };
        }

        return { success: true, remainingHp: target.hp };
    }

    /**
     * 失去体力（体力流失，非伤害）
     *
     * @param {Object} target - 失去体力的角色
     * @param {number} amount - 失去体力值
     * @param {Object} options
     *   - silentLog: 是否抑制系统日志（由上层决定）
     *   - source: 体力流失的来源（用于濒死/死亡时判定击杀者）
     *             官方规则：体力流失"无伤害来源"，但需要记录"导致体力流失的角色"
     *             以便死亡时正确触发击杀关系（如乱武体力流失致死 → 击杀者为贾诩）
     * @returns {Promise<{success, remainingHp, gameEnded?, died?}>}
     */
    async loseHpAsync(target, amount, options = {}) {
        const e = this.engine;
        if (target.isDead) return { success: false, error: '目标已死亡' };
        if (e.gameState === 'ended') return { success: false, error: '游戏已结束', gameEnded: true };

        // 修复（2026-07-14）：原硬编码 source: null，导致乱武等体力流失致死时击杀者为 null
        //   官方规则：体力流失无"伤害来源"，但"导致体力流失的角色"应作为击杀者传入死亡流程
        //   乱武：贾诩发动乱武 → 其他角色因无法出杀失去体力致死 → 击杀者为贾诩
        const source = options.source || null;

        target.hp -= amount;

        // silentLog：由上层调用决定是否输出人类可读日志（与 loseCardsFromHandAsync 的 silentLog 接口对齐）
        // 上层已提供上下文日志时传 silentLog=true 避免重复
        if (!options.silentLog) {
            e.log(`${e.getPlayerLogName(target)} 失去${amount}点体力，剩余体力${target.hp}`, 'hpLost', {
                targetId: target.id, amount, currentHp: target.hp, type: 'loseHp'
            });
        }

        e.emit('lose_hp', { targetId: target.id, amount, currentHp: target.hp, maxHp: target.maxHp });
        e.triggerTimingSync('afterLoseHp', { target, amount, source });

        // 追踪目标在失去体力过程中是否死亡（供调用方判断是否继续后续逻辑）
        let died = false;
        if (target.hp <= 0) {
            await e.triggerTiming('onDying', { player: target, source });
            await e.rescueDyingAsync(target, source);
            died = target.isDead;
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true, died };
        return { success: true, remainingHp: target.hp, died };
    }
}
