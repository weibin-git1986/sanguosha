// 伤害系统 — 从 GameEngine 拆分出的独立模块
// 处理伤害结算、体力流失、铁索连环传导

import { Utils } from '../utils/Utils.js';

export class DamageSystem {
    constructor(engine) {
        this.engine = engine;
    }

    dealDamage(target, source, amount, type = 'normal', fromChain = false, card = null) {
        const e = this.engine;
        if (target.isDead) return { success: false, error: '目标已死亡' };
        if (e.gameState === 'ended') return { success: false, error: '游戏已结束' };

        const wasChainedBeforeDeath = target.chained;

        const beforeContext = { target, source, amount, type, cancelled: false };
        e.triggerTimingSync('beforeDamage', beforeContext);
        if (beforeContext.cancelled) return { success: true, cancelled: true };

        const damageContext = { source, target, amount, type, card };
        e.triggerTimingSync('modifyDamageAmount', damageContext);
        amount = damageContext.amount;

        e.triggerTimingSync('onCausingDamage', { source, target, amount, type, skillType: 'hero' });
        if (source && source.equipments) {
            e.triggerTimingSync('onCausingDamage', { source, target, amount, type, skillType: 'equip' });
        }

        e.triggerTimingSync('onReceivingDamage', { target, source, amount, type, skillType: 'hero' });
        if (target && target.equipments) {
            e.triggerTimingSync('onReceivingDamage', { target, source, amount, type, skillType: 'equip' });
        }
        e.triggerTimingSync('onReceivingDamage', { target, source, amount, type, skillType: 'other' });

        const damageTypeName = { normal: '普通', fire: '火焰', thunder: '雷电', poison: '毒' }[type] || '普通';
        const hpBefore = target.hp;
        const handBefore = target.handCards ? target.handCards.length : 0;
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

        e.triggerTimingSync('onDamage', { target, source, amount, type });

        e.log(`${e.getPlayerLogName(target)} 受到${source ? '来自' + e.getPlayerLogName(source) + '的' : ''}${amount}点${damageTypeName}伤害${Utils.formatStateChange(target, { hpBefore, handBefore })}`, 'damage', {
            targetId: target.id, sourceId: source?.id, amount, type, currentHp: target.hp, fromChain
        });

        e.emit('damage', {
            targetId: target.id, sourceId: source?.id, amount, type,
            currentHp: target.hp, maxHp: target.maxHp, gameState: e.getGameState(), fromChain
        });

        e.emit('damage_after', { targetId: target.id, sourceId: source?.id, amount, type, fromChain });

        if (target.hp <= 0) {
            e.triggerTimingSync('onDying', { player: target, source });
            target.isDead = true;
            // handlePlayerDeath 是 async,这里同步调用会立即返回 Promise (truthy)
            // 修复: 不要用其返回值判断游戏结束(永远 truthy 会导致铁索连环传导被截断)
            // 改为: 仅调用,然后在传导/propagateChainDamageSync 中通过 gameState 判断
            e.handlePlayerDeath(target, source);
            if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };

        if (source && !source.isDead) {
            e.triggerTimingSync('afterCausingDamage', { source, target, amount, type });
        }

        if (!target.isDead && target.hp > 0) {
            e.triggerTimingSync('afterDamage', { target, source, amount, type });
        }

        if (!fromChain && wasChainedBeforeDeath && (type === 'fire' || type === 'thunder')) {
            e.ignoreArmorInDamage.delete(source?.id);
            this.propagateChainDamageSync(target, source, amount, type);
        }

        return { success: true, remainingHp: target.hp };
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

        const damageContext = { source, target, amount, type, card };
        e.triggerTimingSync('modifyDamageAmount', damageContext);
        amount = damageContext.amount;

        await e.triggerTiming('onCausingDamage', { source, target, amount, type, skillType: 'hero' });

        if (source && source.equipments) {
            await e.triggerTiming('onCausingDamage', { source, target, amount, type, skillType: 'equip' });
            if (source.equipments.weapon && source.equipments.weapon.key === 'gudingdao') {
                if (target && target.handCards && target.handCards.length === 0) {
                    amount += 1;
                    e.log(`${e.getPlayerLogName(source)} 装备【古锭刀】，目标无手牌，伤害+1`, 'skill');
                }
            }
        }

        await e.triggerTiming('onReceivingDamage', { target, source, amount, type, skillType: 'hero' });
        if (target && target.equipments) {
            await e.triggerTiming('onReceivingDamage', { target, source, amount, type, skillType: 'equip' });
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

        if (target.hp <= 0) {
            await e.triggerTiming('onDying', { player: target, source });
            await e.handleDyingAsync(target, source);
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };

        if (source && !source.isDead) {
            await e.triggerTiming('afterCausingDamage', { source, target, amount, type });
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };

        if (!target.isDead && target.hp > 0) {
            await e.triggerTiming('afterDamage', { target, source, amount, type, wasFlippedBeforeDamage });
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };

        if (!fromChain && wasChainedBeforeDeath && (type === 'fire' || type === 'thunder')) {
            e.ignoreArmorInDamage.delete(source?.id);
            await this.propagateChainDamage(target, source, amount, type);
        }

        return { success: true, remainingHp: target.hp };
    }

    async propagateChainDamage(originTarget, source, originalAmount, type) {
        const e = this.engine;
        e.log('【铁索连环】传导伤害！', 'skill');

        if (originTarget.chained) {
            originTarget.chained = false;
            e.emit('chain_unbind', { playerId: originTarget.id, gameState: e.getGameState() });
            e.log(`${e.getPlayerLogName(originTarget)} 解除连环状态`, 'system');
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

        for (const chained of orderedChained) {
            if (e.gameState === 'ended') return;
            if (chained.isDead) continue;

            chained.chained = false;
            e.emit('chain_unbind', { playerId: chained.id, gameState: e.getGameState() });

            const result = await this.dealDamageAsync(chained, source, originalAmount, type, true, originTarget.lastDamageCard);
            if (result && result.cancelled) {
                chained.chained = true;
                e.emit('chain_change', { playerId: chained.id, chained: true, gameState: e.getGameState() });
            }
        }
    }

    propagateChainDamageSync(originTarget, source, originalAmount, type) {
        const e = this.engine;
        e.log('【铁索连环】传导伤害！', 'skill');

        if (originTarget.chained) {
            originTarget.chained = false;
            e.emit('chain_unbind', { playerId: originTarget.id, gameState: e.getGameState() });
            e.log(`${e.getPlayerLogName(originTarget)} 解除连环状态`, 'system');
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

        for (const chained of orderedChained) {
            if (e.gameState === 'ended') return;
            if (chained.isDead) continue;

            chained.chained = false;
            e.emit('chain_unbind', { playerId: chained.id, gameState: e.getGameState() });

            const result = this.dealDamage(chained, source, originalAmount, type, true, originTarget.lastDamageCard);
            if (result && result.cancelled) {
                chained.chained = true;
                e.emit('chain_change', { playerId: chained.id, chained: true, gameState: e.getGameState() });
            }
        }
    }

    loseHp(target, amount) {
        const e = this.engine;
        if (target.isDead) return { success: false, error: '目标已死亡' };
        if (e.gameState === 'ended') return { success: false, error: '游戏已结束' };

        target.hp -= amount;

        e.log(`${e.getPlayerLogName(target)} 失去${amount}点体力，剩余体力${target.hp}`, 'damage', {
            targetId: target.id, amount, currentHp: target.hp, type: 'loseHp'
        });

        e.emit('lose_hp', { targetId: target.id, amount, currentHp: target.hp, maxHp: target.maxHp });
        e.triggerTimingSync('afterLoseHp', { target, amount });

        if (target.hp <= 0) {
            e.triggerTimingSync('onDying', { player: target, source: null });
            target.isDead = true;
            // handlePlayerDeath 是 async,这里同步调用会立即返回 Promise (truthy)
            // 修复: 不要用其返回值判断游戏结束(永远 truthy)
            e.handlePlayerDeath(target, null);
            if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };
        }

        return { success: true, remainingHp: target.hp };
    }

    async loseHpAsync(target, amount) {
        const e = this.engine;
        if (target.isDead) return { success: false, error: '目标已死亡' };
        if (e.gameState === 'ended') return { success: false, error: '游戏已结束' };

        target.hp -= amount;

        e.log(`${e.getPlayerLogName(target)} 失去${amount}点体力，剩余体力${target.hp}`, 'damage', {
            targetId: target.id, amount, currentHp: target.hp, type: 'loseHp'
        });

        e.emit('lose_hp', { targetId: target.id, amount, currentHp: target.hp, maxHp: target.maxHp });
        e.triggerTimingSync('afterLoseHp', { target, amount });

        if (target.hp <= 0) {
            await e.triggerTiming('onDying', { player: target, source: null });
            await e.handleDyingAsync(target, null);
        }

        if (e.gameState === 'ended') return { success: true, remainingHp: target.hp, gameEnded: true };
        return { success: true, remainingHp: target.hp };
    }
}
