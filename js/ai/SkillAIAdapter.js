class SkillAIAdapter {
    constructor(player, game) {
        this.player = player;
        this.game = game;
    }

    canBeTarget(target, cardType, cardKey = null) {
        const context = {
            target,
            cardType,
            cardKey,
            attacker: this.player,
            game: this.game,
            cancelled: false
        };

        if (typeof eventManager !== 'undefined' && typeof EVENT_TYPES !== 'undefined' && this.game && this.game.skillManager) {
            const results = this.game.skillManager.triggerHooksSync(EVENT_TYPES.CARD_TARGET, context);
            for (const result of results) {
                if (result && result.cancelled) {
                    context.cancelled = true;
                    break;
                }
            }
        }

        return !context.cancelled;
    }

    canBeShaTarget(target) {
        return this.canBeTarget(target, 'sha', 'sha');
    }

    canBeTrickTarget(target, trickKey) {
        return this.canBeTarget(target, 'trick', trickKey);
    }

    getDistanceTo(target) {
        if (typeof Utils === 'undefined') {
            return 1;
        }
        
        let distance = Utils.calculateDistance(this.game, this.player, target);
        
        return Math.max(1, distance);
    }
    
    getAttackRange() {
        let range = 1;
        
        if (this.player.equips && this.player.equips.weapon) {
            const weapon = this.player.equips.weapon;
            if (weapon.range) {
                range = weapon.range;
            }
        }
        
        return range;
    }
    
    canReachTarget(target) {
        const distance = this.getDistanceTo(target);
        const range = this.getAttackRange();
        return distance <= range;
    }
    
    canUseSha() {
        const isOwnPlayPhase = this.game && this.game.phase === 'play' && this.game.players[this.game.currentPlayerIndex] === this.player;
        if (!isOwnPlayPhase) return true;

        if (this.game && this.game.skillManager) {
            const context = {
                player: this.player,
                game: this.game,
                canUse: true
            };
            
            const results = this.game.skillManager.triggerHooksSync(EVENT_TYPES.SHA_LIMIT, context);
            for (const result of results) {
                if (result && result.unlimitedSha) {
                    return true;
                }
            }
            
            return context.canUse && this.player.shaCount < 1;
        }
        
        return this.player.shaCount < 1;
    }
    
    hasSkill(skillId) {
        if (!this.player.skills) return false;

        if (typeof skillManager !== 'undefined') {
            return skillManager.playerHasSkill(this.player, skillId);
        }

        // 共享映射（来自 SKILL_ID_TO_NAME，降级到 skillId）
        const skillName = (typeof SKILL_ID_TO_NAME !== 'undefined' && SKILL_ID_TO_NAME[skillId])
            || (typeof resolveSkillName === 'function' ? resolveSkillName(skillId) : skillId);
        return this.player.skills.some(s => s.name === skillName);
    }
    
    getShaCount() {
        let count = this.player.shaCount || 0;
        const maxCount = this.canUseSha() ? (this.hasSkill('paoxiao') ? 999 : 1) : 0;
        return Math.max(0, maxCount - count);
    }
    
    isShaDisabled() {
        if (typeof skillStateManager !== 'undefined') {
            return skillStateManager.isShaDisabled(this.player.id);
        }
        // 修复（2026-07-14）：兜底改为读 markers.tianyi（与服务端对齐）
        return this.player.isShaDisabled ? this.player.isShaDisabled() : Boolean(this.player.markers?.tianyi?.shaDisabled);
    }

    isLuoyiActive() {
        if (typeof skillStateManager !== 'undefined') {
            return skillStateManager.isLuoyiActive(this.player.id);
        }
        return this.player.luoyiActive || false;
    }

    isJiuActive() {
        if (typeof skillStateManager !== 'undefined') {
            return skillStateManager.isJiuActive(this.player.id);
        }
        return this.player.jiuActive || false;
    }

    isTianyiActive() {
        if (typeof skillStateManager !== 'undefined') {
            return skillStateManager.isTianyiActive(this.player.id);
        }
        // 修复（2026-07-14）：兜底改为读 markers.tianyi（与服务端对齐）
        return this.player.isTianyiActive ? this.player.isTianyiActive() : Boolean(this.player.markers?.tianyi?.won);
    }

    isTianyiWon() {
        if (typeof skillStateManager !== 'undefined') {
            return skillStateManager.isTianyiWon(this.player.id);
        }
        // 修复（2026-07-14）：兜底改为读 markers.tianyi（与服务端对齐）
        return this.player.isTianyiWon ? this.player.isTianyiWon() : Boolean(this.player.markers?.tianyi?.won);
    }
    
    evaluateSkillValue(skillId, context = {}) {
        if (typeof SKILL_DATABASE === 'undefined') return 50;
        
        const skillMeta = SKILL_DATABASE[skillId];
        if (!skillMeta) return 50;
        
        let value = skillMeta.baseValue || 50;
        
        const role = this.player.player?.role || this.player.role;
        if (skillMeta.identityMultipliers && role) {
            value *= skillMeta.identityMultipliers[role] || 1.0;
        }
        
        if (skillMeta.effectCategory) {
            const categoryBonus = this.getEffectCategoryBonus(skillMeta.effectCategory, context);
            value *= categoryBonus;
        }
        
        if (skillMeta.selfHarm && this.player.hp <= 2) {
            value *= 0.5;
        }
        
        return value;
    }
    
    getEffectCategoryBonus(effectCategory, context) {
        let bonus = 1.0;
        const hp = this.player.hp;
        const maxHp = this.player.maxHp;
        const handCount = this.player.hand.length;
        
        const enemies = this.game.players.filter(p => 
            !p.isDead && p !== this.player && !this.isAlly(p)
        );
        const allies = this.game.players.filter(p => 
            !p.isDead && p !== this.player && this.isAlly(p)
        );
        
        switch (effectCategory) {
            case 'buff_hp':
                if (hp <= 1) bonus = 2.0;
                else if (hp <= 2) bonus = 1.5;
                else if (hp < maxHp * 0.5) bonus = 1.2;
                break;
                
            case 'buff_card':
                if (handCount <= 1) bonus = 1.5;
                else if (handCount <= 2) bonus = 1.2;
                break;
                
            case 'damage_direct':
            case 'damage_elemental':
            case 'damage_aoe':
                if (enemies.length === 0) bonus = 0;
                else {
                    const lowHpEnemies = enemies.filter(p => p.hp <= 2);
                    if (lowHpEnemies.length > 0) bonus = 1.3;
                }
                break;
                
            case 'debuff_card':
            case 'control_target':
                if (enemies.length === 0) bonus = 0;
                else {
                    const highCardEnemies = enemies.filter(p => p.hand.length >= 3);
                    if (highCardEnemies.length > 0) bonus = 1.2;
                }
                break;
        }
        
        return bonus;
    }
    
    isAlly(target) {
        if (!this.game || !this.player) return false;
        
        const myRole = this.player.player?.role || this.player.role;
        const targetRole = target.player?.role || target.role;
        
        if (myRole === 'lord' || myRole === 'loyalist') {
            return targetRole === 'lord' || targetRole === 'loyalist';
        }
        
        if (myRole === 'rebel') {
            return targetRole === 'rebel';
        }
        
        if (myRole === 'traitor') {
            const aliveCount = this.game.players.filter(p => !p.isDead).length;
            if (aliveCount > 2) {
                return targetRole === 'lord';
            }
            return false;
        }
        
        return false;
    }
    
    getBestSkillTarget(skillId, candidates) {
        if (!candidates || candidates.length === 0) return null;
        
        const skillMeta = typeof SKILL_DATABASE !== 'undefined' ? SKILL_DATABASE[skillId] : null;
        if (!skillMeta) return candidates[0];
        
        const targetType = skillMeta.targetType;
        const effectCategory = skillMeta.effectCategory;
        
        let scored = candidates.map(target => {
            let score = 0;
            
            const isAlly = this.isAlly(target);
            
            if (targetType === 'enemy' && isAlly) {
                return { target, score: -1000 };
            }
            if (targetType === 'ally' && !isAlly) {
                return { target, score: -1000 };
            }
            
            if (effectCategory === 'buff_hp') {
                score = target.maxHp - target.hp;
            } else if (effectCategory === 'damage_direct' || effectCategory === 'damage_elemental') {
                score = 10 - target.hp;
            } else if (effectCategory === 'debuff_card') {
                score = target.hand.length;
            } else if (effectCategory === 'control_target') {
                score = (target.hand.length * 2) + (target.maxHp - target.hp);
            } else {
                score = 5;
            }
            
            return { target, score };
        });
        
        scored.sort((a, b) => b.score - a.score);
        return scored[0].score >= 0 ? scored[0].target : null;
    }
    
    shouldUseSkillNow(skillId) {
        const value = this.evaluateSkillValue(skillId);
        const threshold = this.getSkillThreshold(skillId);
        return value >= threshold;
    }
    
    getSkillThreshold(skillId) {
        if (typeof SKILL_DATABASE === 'undefined') return 30;
        
        const skillMeta = SKILL_DATABASE[skillId];
        if (!skillMeta) return 30;
        
        switch (skillMeta.type) {
            case 'active': return 30;
            case 'limited': return 60;
            case 'lord': return 40;
            default: return 25;
        }
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SkillAIAdapter };
}
