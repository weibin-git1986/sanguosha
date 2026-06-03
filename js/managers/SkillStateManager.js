class SkillStateManager {
    constructor() {
        this.playerStates = new Map();
    }
    
    initPlayerState(playerId, skills) {
        const states = {};
        if (skills) {
            skills.forEach(skill => {
                const skillId = typeof skill === 'string' ? skill : (skill.id || skill.name);
                states[skillId] = this.getDefaultState(skillId);
            });
        }
        this.playerStates.set(playerId, states);
    }
    
    getState(playerId, skillId) {
        const playerStates = this.playerStates.get(playerId);
        if (!playerStates) return {};
        return playerStates[skillId] || {};
    }
    
    setState(playerId, skillId, state) {
        let playerStates = this.playerStates.get(playerId);
        if (!playerStates) {
            playerStates = {};
            this.playerStates.set(playerId, playerStates);
        }
        playerStates[skillId] = { ...playerStates[skillId], ...state };
    }
    
    resetTurnStates(playerId) {
        const playerStates = this.playerStates.get(playerId);
        if (playerStates) {
            Object.keys(playerStates).forEach(skillId => {
                const defaultState = this.getDefaultState(skillId);
                if (defaultState.resetOnTurn !== false) {
                    playerStates[skillId] = { ...defaultState };
                }
            });
        }
    }
    
    resetPhaseStates(playerId) {
        const playerStates = this.playerStates.get(playerId);
        if (playerStates) {
            Object.keys(playerStates).forEach(skillId => {
                const defaultState = this.getDefaultState(skillId);
                if (defaultState.resetOnPhase) {
                    playerStates[skillId] = { ...defaultState };
                }
            });
        }
    }
    
    clearPlayerState(playerId) {
        this.playerStates.delete(playerId);
    }
    
    getDefaultState(skillId) {
        const defaults = {
            'tianyi': { active: false, won: false, shaDisabled: false, resetOnTurn: true },
            'luoyi': { active: false, resetOnTurn: true },
            'jiu': { active: false, resetOnTurn: true },
            'rende': { used: 0, resetOnTurn: true },
            'zhiheng': { used: 0, resetOnTurn: true },
            'fanjian': { used: 0, resetOnTurn: true },
            'lijian': { used: 0, resetOnTurn: true },
            'kurou': { used: 0, resetOnTurn: true },
            'guose': { used: 0, resetOnTurn: true },
            'tianyi': { used: 0, active: false, won: false, shaDisabled: false, resetOnTurn: true },
            'qingnang': { used: 0, resetOnTurn: true },
            'luanji': { used: 0, resetOnTurn: true },
            'huangtian': { used: 0, resetOnTurn: true },
            'guanxing': { used: 0, resetOnTurn: true },
        };
        return defaults[skillId] || { used: 0, resetOnTurn: true };
    }
    
    isShaDisabled(playerId) {
        const tianyiState = this.getState(playerId, 'tianyi');
        return tianyiState.shaDisabled === true;
    }
    
    isLuoyiActive(playerId) {
        const luoyiState = this.getState(playerId, 'luoyi');
        return luoyiState.active === true;
    }
    
    isJiuActive(playerId) {
        const jiuState = this.getState(playerId, 'jiu');
        return jiuState.active === true;
    }
    
    isTianyiActive(playerId) {
        const tianyiState = this.getState(playerId, 'tianyi');
        return tianyiState.active === true;
    }
    
    isTianyiWon(playerId) {
        const tianyiState = this.getState(playerId, 'tianyi');
        return tianyiState.won === true;
    }
    
    setShaDisabled(playerId, disabled) {
        this.setState(playerId, 'tianyi', { shaDisabled: disabled });
    }
    
    setLuoyiActive(playerId, active) {
        this.setState(playerId, 'luoyi', { active: active });
    }
    
    setJiuActive(playerId, active) {
        this.setState(playerId, 'jiu', { active: active });
    }
    
    setTianyiState(playerId, active, won) {
        this.setState(playerId, 'tianyi', { active: active, won: won });
    }
}

const skillStateManager = new SkillStateManager();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SkillStateManager, skillStateManager };
}
