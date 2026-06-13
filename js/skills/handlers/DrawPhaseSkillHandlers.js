// 摸牌阶段技能和卡牌转换技能处理器

class YingziHandler extends PassiveSkillHandler {
    constructor(skillMeta, player, game) {
        super(skillMeta, player, game);
        this.state.drawBonus = 2;
    }

    async doExecute(context = {}) {
        const { phase } = context;

        if (phase === 'draw') {
            return {
                triggered: true,
                drawBonus: 1
            };
        }

        return { triggered: false, reason: 'notDrawPhase' };
    }

    static getHandlerClass(skillId) {
        if (skillId === 'yingzi') return YingziHandler;
        return null;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        YingziHandler
    };
}

if (typeof window !== 'undefined') {
    window.YingziHandler = YingziHandler;
}
