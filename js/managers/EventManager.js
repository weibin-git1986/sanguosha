// 事件管理器模块
class EventManager {
    constructor() {
        this.listeners = new Map();
        this.onceListeners = new Map();
    }
    
    on(event, callback, priority = 0) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, []);
        }
        const listeners = this.listeners.get(event);
        listeners.push({ callback, priority });
        listeners.sort((a, b) => b.priority - a.priority);
        return () => this.off(event, callback);
    }
    
    off(event, callback) {
        if (this.listeners.has(event)) {
            const listeners = this.listeners.get(event);
            const index = listeners.findIndex(l => l.callback === callback);
            if (index > -1) {
                listeners.splice(index, 1);
            }
        }
    }
    
    async emit(event, data = {}) {
        const results = [];
        
        if (this.listeners.has(event)) {
            for (const listener of this.listeners.get(event)) {
                try {
                    const result = await listener.callback(data);
                    if (result !== undefined) {
                        results.push(result);
                    }
                } catch (e) {
                    console.error(`EventManager emit error for ${event}:`, e);
                }
            }
        }
        
        if (this.onceListeners.has(event)) {
            const onceListeners = this.onceListeners.get(event);
            this.onceListeners.delete(event);
            for (const listener of onceListeners) {
                try {
                    await listener(data);
                } catch (e) {
                    console.error(`EventManager once emit error for ${event}:`, e);
                }
            }
        }
        
        return results;
    }
    
    emitSync(event, data = {}) {
        const results = [];
        
        if (this.listeners.has(event)) {
            for (const listener of this.listeners.get(event)) {
                try {
                    const result = listener.callback(data);
                    if (result !== undefined) {
                        results.push(result);
                    }
                } catch (e) {
                    console.error(`EventManager emitSync error for ${event}:`, e);
                }
            }
        }
        
        return results;
    }
    
    once(event, callback) {
        if (!this.onceListeners.has(event)) {
            this.onceListeners.set(event, []);
        }
        this.onceListeners.get(event).push(callback);
    }
    
    clear(event) {
        if (event) {
            this.listeners.delete(event);
            this.onceListeners.delete(event);
        } else {
            this.listeners.clear();
            this.onceListeners.clear();
        }
    }
}

const eventManager = new EventManager();

const EVENT_TYPES = {
    DAMAGE_BEFORE: 'damage:before',
    DAMAGE_ON: 'damage:on',
    DAMAGE_AFTER: 'damage:after',
    HEAL_BEFORE: 'heal:before',
    HEAL_ON: 'heal:on',
    HEAL_AFTER: 'heal:after',
    CARD_USE: 'card:use',
    CARD_DISCARD: 'card:discard',
    CARD_DRAW: 'card:draw',
    SKILL_TRIGGER: 'skill:trigger',
    SKILL_COMPLETE: 'skill:complete',
    TURN_START: 'turn:start',
    TURN_END: 'turn:end',
    PHASE_CHANGE: 'phase:change',
    PLAYER_DIE: 'player:die',
    PLAYER_DYING: 'player:dying',
    JUDGE_BEFORE: 'judge:before',
    JUDGE_AFTER: 'judge:after',
    EQUIP_CHANGE: 'equip:change',
    EQUIP_LOSE: 'equip:lose',
    HAND_CHANGE: 'hand:change',

    PHASE_USE: 'phase:use',
    CARD_CONVERT: 'card:convert',
    CARD_TARGET: 'card:target',
    CARD_EFFECT: 'card:effect',
    CARD_DISCARD_BEFORE: 'card:discard:before',
    SHA_LIMIT: 'sha:limit',
    SHA_USE_BEFORE: 'sha:use:before',
    DISTANCE_BONUS: 'distance:bonus',
    DISTANCE_LIMIT: 'distance:limit',
    NEED_SHAN: 'need:shan',
    USE_SHAN: 'use:shan',
    NEED_SHA: 'need:sha',
    BECOME_TARGET: 'become:target',
    LOSE_LAST_HAND: 'lose:lastHand',
    HEAL_BONUS: 'heal:bonus',
    USE_TRICK: 'use:trick',
    ON_DEMAND: 'on:demand',
    LORD_SKILL: 'lord:skill',
    FLIP_OR_CHAIN: 'flipOrChain',
    PLAY_PHASE_END: 'playPhase:end',
    SHA_DODGED: 'sha:dodged',
    CARD_LOST: 'card:lost'
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { EventManager, eventManager, EVENT_TYPES };
}
