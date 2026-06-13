// 回合管理 — 回合限制、技能计数等辅助方法
// 复杂的阶段流程（startTurn/executeDrawPhase等）保留在 GameEngine 中

export class TurnManager {
    constructor(engine) {
        this.engine = engine;
    }

    resetTurnLimits(player) {
        const e = this.engine;
        e.shanCount.set(player.id, 0);
        e.shaCount.set(player.id, 0);
        e.jiuUsedPlayers.delete(player.id);
        e.luoyiPlayers.delete(player.id);
        e.ignoreArmorInDamage.delete(player.id);
        player.shaDisabled = false;
        player.tianyiWon = false;
        player.tianyiActive = false;
        // 仁德状态重置：迁出到 markers.rende.cardsGivenThisTurn
        if (player.markers && player.markers.rende) {
            player.markers.rende.cardsGivenThisTurn = 0;
        }
        player.lostCardsThisTurn = 0;
        player.resetTurnState();
        player.cardsUsedThisTurn = 0;
        e.skillUsedThisTurn.delete(player.id);

        player.skills.forEach(skill => {
            if (typeof skill === 'object' && skill.used !== undefined) {
                skill.used = 0;
            }
        });
    }

    getSkillLimit(skillId) {
        const SKILL_LIMITS = {
            'jijiang': { limit: 1, scope: 'turn' },
            'zhiheng': { limit: 1, scope: 'turn' },
            'fanjian': { limit: 1, scope: 'turn' },
            'lijian': { limit: 1, scope: 'turn' },
            'qingnang': { limit: 1, scope: 'turn' },
            'jiushi': { limit: 1, scope: 'turn' },
            'tianyi': { limit: 1, scope: 'turn' },
            'jieyin': { limit: 1, scope: 'turn' },
            'mieji': { limit: 1, scope: 'turn' },
            'niepan': { limit: 1, scope: 'game' },
            'luanwu': { limit: 1, scope: 'game' },
            'fencheng': { limit: 1, scope: 'game' }
        };
        return SKILL_LIMITS[skillId] || null;
    }

    getSkillUsedCount(playerId, skillId, scope) {
        const e = this.engine;
        if (scope === 'game') {
            const gameKey = `${playerId}:${skillId}`;
            return e.skillUsedInGame.get(gameKey) || 0;
        }
        const turnMap = e.skillUsedThisTurn.get(playerId);
        if (!turnMap) return 0;
        return turnMap.get(skillId) || 0;
    }

    recordSkillUsed(playerId, skillId, scope) {
        const e = this.engine;
        if (scope === 'game') {
            const gameKey = `${playerId}:${skillId}`;
            e.skillUsedInGame.set(gameKey, (e.skillUsedInGame.get(gameKey) || 0) + 1);
        } else {
            if (!e.skillUsedThisTurn.has(playerId)) {
                e.skillUsedThisTurn.set(playerId, new Map());
            }
            const turnMap = e.skillUsedThisTurn.get(playerId);
            turnMap.set(skillId, (turnMap.get(skillId) || 0) + 1);
        }

        const player = e.getPlayer(playerId);
        if (player) {
            const skill = player.skills.find(s => {
                const id = s.id || s.name;
                return id === skillId || e.getPlayerLogName({name: id}) === skillId;
            });
            if (skill) {
                skill.used = (skill.used || 0) + 1;
            }
        }
    }

    checkSkillLimit(skillId, playerId) {
        const limit = this.getSkillLimit(skillId);
        if (!limit) return { allowed: true };

        const usedCount = this.getSkillUsedCount(playerId, skillId, limit.scope);
        if (usedCount >= limit.limit) {
            const skillName = skillId;
            return { allowed: false, reason: `${skillName}本${limit.scope === 'game' ? '局' : '回合'}已使用${limit.limit}次`, limit: limit.limit, used: usedCount };
        }
        return { allowed: true };
    }

    getShaLimit(player) {
        let limit = 1;
        const e = this.engine;
        if (player.hasSkill('咆哮')) limit = 999;
        if (e._shaLimitModifier) limit += e._shaLimitModifier;
        if (player.equipments && player.equipments.weapon) {
            const weapon = player.equipments.weapon;
            if (weapon.key === 'zhugeliannu') limit = 999;
        }
        return limit;
    }

    getHandLimit(player) {
        let limit = player.hp;
        const e = this.engine;
        e.triggerTimingSync('modifyHandLimit', { player, limit });
        return limit;
    }

    aiSelectDiscard(player, count) {
        if (!player.isAI || player.handCards.length === 0) return [];
        const sorted = [...player.handCards].sort((a, b) => {
            const rankA = this.engine.judgeSystem.getRankNumber(a.rank);
            const rankB = this.engine.judgeSystem.getRankNumber(b.rank);
            return rankA - rankB;
        });
        return sorted.slice(0, count).map(c => c.id);
    }
}
