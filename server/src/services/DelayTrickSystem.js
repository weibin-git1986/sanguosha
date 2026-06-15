// 延时锦囊系统 — 处理"放置到判定区，判定后结算"的锦囊
// 第 32 批 P33b4（2026-06-15）：从 GameEngine 抽取
//
// 涵盖 3 种延时锦囊：
//   - 乐不思蜀 (lebusishu) — 判定：♥/♦则跳过出牌阶段
//   - 兵粮寸断 (bingliang)  — 判定：♠/♣则跳过摸牌阶段
//   - 闪电 (shandian)       — 判定：♠2-9则目标受 3 点雷电伤害（自伤/转移）
//
// 抽取原则：
//   - 延时锦囊的"放置到判定区"流程（executeDelayTrick）保留在本系统
//   - 判定流程（performJudge）由 JudgeSystem 负责
//   - 判定结果应用（applyJudgeResult）由 JudgeSystem 负责
//   - 跨系统调用走 GameEngine 顶层代理方法

export class DelayTrickSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 延时锦囊统一执行入口
     * @param {Object} player  使用者
     * @param {Object} target  放置到目标判定区
     * @param {Object} card    延时锦囊牌
     * @param {string} cardKey lebusishu / bingliang / shandian
     */
    async executeDelayTrick(player, target, card, cardKey) {
        const e = this.engine;
        if (!target) return { success: false, error: '需要目标' };

        const beforeTargetCtx = { source: player, target, cardKey, card, cancelled: false };
        await e.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        // 放置到目标判定区
        const judgeList = e.judgeCards.get(target.id) || [];
        judgeList.push({ ...card, ownerId: target.id });
        e.judgeCards.set(target.id, judgeList);
        target.judgeCards = judgeList;

        e.log(`${e.getPlayerLogName(player)} 对 ${e.getPlayerLogName(target)} 使用【${this._getCardName(cardKey)}】`, 'card', { playerId: player.id, targetId: target.id, cardKey });
        e.emit('judge_placed', { playerId: player.id, targetId: target.id, cardKey, card: card.toJSON ? card.toJSON() : card, gameState: e.getGameState() });

        return { success: true };
    }

    async executeLebusishu(player, target, card) {
        return this.executeDelayTrick(player, target, card, 'lebusishu');
    }

    async executeBingliang(player, target, card) {
        return this.executeDelayTrick(player, target, card, 'bingliang');
    }

    async executeShandian(player, target, card) {
        return this.executeDelayTrick(player, target, card, 'shandian');
    }

    _getCardName(cardKey) {
        const map = { lebusishu: '乐不思蜀', bingliang: '兵粮寸断', shandian: '闪电' };
        return map[cardKey] || cardKey;
    }
}
