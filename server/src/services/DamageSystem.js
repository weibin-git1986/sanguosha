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

        const wasChainedBeforeDeath = target.chained;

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
        e.triggerTimingSync('modifyDamageAmount', damageContext);
        amount = damageContext.amount;

        // onCausingDamage 时点（攻击方装备加成，如古锭刀）
        // 传导伤害时跳过（避免攻击方装备加成重复生效）
        if (!fromChain) {
            const onCausingCtx = { source, target, amount, type, card, skillType: 'hero' };
            await e.triggerTiming('onCausingDamage', onCausingCtx);
            if (source && source.equipments) {
                const equipCtx = { source, target, amount, type, card, skillType: 'equip' };
                await e.triggerTiming('onCausingDamage', equipCtx);
                // 装备技能（古锭刀）由 SkillRegistry dispatch
                await e.skillRegistry?.dispatchTiming('onCausingDamage', equipCtx, source);
                // 同步 dispatch 修改后的 amount 回局部变量
                amount = equipCtx.amount;
            }
        }

        await e.triggerTiming('onReceivingDamage', { target, source, amount, type, skillType: 'hero' });
        if (target && target.equipments) {
            const equipCtx = { target, source, amount, type, card, skillType: 'equip' };
            await e.triggerTiming('onReceivingDamage', equipCtx);
            // 装备技能（藤甲火伤+1）由 SkillRegistry dispatch
            await e.skillRegistry?.dispatchTiming('onReceivingDamage', equipCtx, target);
            // 同步 dispatch 修改后的 amount 回局部变量
            amount = equipCtx.amount;
        }
        await e.triggerTiming('onReceivingDamage', { target, source, amount, type, skillType: 'other' });

        const wasFlippedBeforeDamage = target.flipped;
        const damageTypeName = { normal: '普通', fire: '火焰', thunder: '雷电', poison: '毒' }[type] || '普通';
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

        e.log(`${e.getPlayerLogName(target)} 受到${source ? '来自' + e.getPlayerLogName(source) + '的' : ''}${amount}点${damageTypeName}伤害，剩余体力${target.hp}`, 'damage', {
            targetId: target.id, sourceId: source?.id, amount, type, currentHp: target.hp, fromChain
        });

        e.emit('damage', {
            targetId: target.id, sourceId: source?.id, amount, type,
            currentHp: target.hp, maxHp: target.maxHp, fromChain
        });

        e.emit('damage_after', { targetId: target.id, sourceId: source?.id, amount, type, fromChain });

        // 第 33 批修复（2026-07-10）：铁索连环传导伤害必须在死亡结算之前
        // 官方规则：当横置角色受到属性伤害（火焰/雷电）时，伤害先传导给所有其他横置角色，
        // 然后再进行死亡结算。原代码将传导放在死亡结算之后，导致：
        //   1. 死亡玩家先弃牌，然后才传导伤害（时序错误）
        //   2. 若死亡导致游戏结束，传导不会执行（逻辑错误）
        if (!fromChain && wasChainedBeforeDeath && (type === 'fire' || type === 'thunder')) {
            e.ignoreArmorInDamage.delete(source?.id);
            await this.propagateChainDamage(target, source, amount, type);
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };

        if (target.hp <= 0) {
            await e.triggerTiming('onDying', { player: target, source });
            await e.rescueDyingAsync(target, source);
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };

        // 官方规则：afterCausingDamage + afterDamage 在濒死结算之后触发
        // 如果目标死亡，不会触发这两个时点（死亡角色不触发"受到伤害后"技能）
        if (source && !source.isDead) {
            await e.triggerTiming('afterCausingDamage', { source, target, amount, type });
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };

        if (!target.isDead && target.hp > 0) {
            await e.triggerTiming('afterDamage', { target, source, amount, type, wasFlippedBeforeDamage, lastDamageCard: card });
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
        for (let i = 1; i < e.players.length; i++) {
            const idx = (originIdx - i + e.players.length) % e.players.length;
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

            // 第 19 批：解除横置走 ChainStateSystem
            await e.chainStateSystem.unchainPlayerAsync(chained, {
                reason: 'tiesuo_propagate',
                source,
                skill: 'tiesuo'
            });

            // dealDamageAsync 内部完整处理：受伤 → 铁索传导（嵌套）→ 濒死结算 → afterCausingDamage → afterDamage
            // 传导一个就结算一个，死亡不终止传导（循环继续）
            const result = await this.dealDamageAsync(
                chained, source, originalAmount, type, true, originTarget.lastDamageCard
            );
            if (result && result.cancelled) {
                // 取消时反弹横置状态 — 直接字段修改（保持原语义）
                chained.chained = true;
                e.emit('chain_change', { playerId: chained.id, chained: true, gameState: e.getGameState() });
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
            e.log(`${e.getPlayerLogName(target)} 失去${amount}点体力，剩余体力${target.hp}`, 'damage', {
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

    async loseHpAsync(target, amount, options = {}) {
        const e = this.engine;
        if (target.isDead) return { success: false, error: '目标已死亡' };
        if (e.gameState === 'ended') return { success: false, error: '游戏已结束', gameEnded: true };

        target.hp -= amount;

        // silentLog：由上层调用决定是否输出人类可读日志（与 loseCardsFromHandAsync 的 silentLog 接口对齐）
        // 上层已提供上下文日志时传 silentLog=true 避免重复
        if (!options.silentLog) {
            e.log(`${e.getPlayerLogName(target)} 失去${amount}点体力，剩余体力${target.hp}`, 'damage', {
                targetId: target.id, amount, currentHp: target.hp, type: 'loseHp'
            });
        }

        e.emit('lose_hp', { targetId: target.id, amount, currentHp: target.hp, maxHp: target.maxHp });
        e.triggerTimingSync('afterLoseHp', { target, amount });

        // 追踪目标在失去体力过程中是否死亡（供调用方判断是否继续后续逻辑）
        let died = false;
        if (target.hp <= 0) {
            await e.triggerTiming('onDying', { player: target, source: null });
            await e.rescueDyingAsync(target, null);
            died = target.isDead;
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true, died };
        return { success: true, remainingHp: target.hp, died };
    }
}
