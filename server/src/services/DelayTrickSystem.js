// 延时锦囊系统 — 处理"放置到判定区，判定后结算"的锦囊
// 第 32 批 P33b4（2026-06-15）：从 GameEngine 抽取
//
// 涵盖 3 种延时锦囊：
//   - 乐不思蜀 (lebusishu) — 判定：非♥则跳过出牌阶段（红桃=失效）
//   - 兵粮寸断 (bingliang)  — 判定：非梅花则跳过摸牌阶段（梅花=失效）
//   - 闪电 (shandian)       — 判定：♠2-9则目标受 3 点雷电伤害（自伤/转移）
//
// 抽取原则：
//   - 延时锦囊的"放置到判定区"流程（executeDelayTrick）保留在本系统
//   - 判定流程（performJudge）由 JudgeSystem 负责
//   - 判定结果应用（applyJudgeResult）由 JudgeSystem 负责
//   - 跨系统调用走 GameEngine 顶层代理方法

// 修复（2026-07-21 Bug 10）：提取 DELAY_TRICK_KEYS 常量，避免在 GameEngine/DelayTrickSystem 等多处硬编码
// 复用原则：所有"判断是否延时锦囊"的场景都应使用此常量，禁止再硬编码 ['lebusishu', 'bingliang', 'shandian']
export const DELAY_TRICK_KEYS = ['lebusishu', 'bingliang', 'shandian'];
const DELAY_TRICK_KEYS_SET = new Set(DELAY_TRICK_KEYS);

export class DelayTrickSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 判断卡牌 key 是否为延时锦囊
     * 供 GameEngine.useCard/getValidTargets 等多处复用，避免硬编码延时锦囊清单
     * @param {string} cardKey - 卡牌 key
     * @returns {boolean}
     */
    isDelayTrick(cardKey) {
        return DELAY_TRICK_KEYS_SET.has(cardKey);
    }

    /**
     * 判断目标判定区是否已有同名延时锦囊
     * 供 GameEngine.getValidTargets（AI/玩家选目标阶段前置过滤）和 executeDelayTrick（执行时校验）复用
     *
     * 官方规则（2026-07-09 用户确认）：
     *   - 同一目标判定区不能有两张同名延时锦囊（含闪电）
     *   - 场上可以存在多张闪电，仅同一角色判定区不能同时存在两张
     *
     * @param {Object} target - 目标玩家
     * @param {string} cardKey - 延时锦囊 key
     * @returns {boolean} true = 已有同名（不可再放）
     */
    hasSameDelayTrick(target, cardKey) {
        if (!target || !cardKey) return false;
        const existingList = this.engine.judgeCards.get(target.id) || [];
        return existingList.some(c => c.key === cardKey);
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

        // 官方规则对齐（2026-07-09 用户确认）：
        //   - 同一目标判定区不能有两张同名延时锦囊（含闪电）
        //   - 场上可以存在多张闪电，仅同一角色判定区不能同时存在两张
        //   - 原"全局唯一闪电"检查已移除（违反规则）
        // 修复（2026-07-21 Bug 10）：复用 hasSameDelayTrick 公共方法（消除重复）
        //   GameEngine.getValidTargets 也调用此方法做前置过滤，避免 AI/玩家选到无效目标
        if (this.hasSameDelayTrick(target, cardKey)) {
            // 第 27 批修复（2026-07-09）：移除冗余日志
            // GameEngine.useCard 入口已输出"使用了...失败：目标判定区已有相同延时锦囊，无法叠加"完整日志
            return { success: false, error: '目标判定区已有相同延时锦囊，无法叠加' };
        }

        const beforeTargetCtx = { source: player, target, cardKey, card, cancelled: false };
        await e.triggerTiming('beforeTargeted', beforeTargetCtx);
        if (beforeTargetCtx.cancelled) {
            return { success: false, error: beforeTargetCtx.cancelReason || '目标不可被指定' };
        }

        // 放置到目标判定区
        // 修复（2026-07-21）：转化技场景下源牌 key 不是 cardKey（如国色用方块闪当乐不思蜀，
        //   源牌 key='shan'）。若直接 push 源牌，JudgeSystem.performJudge 按 judgeCard.key
        //   判定时无法识别为乐不思蜀/兵粮寸断/闪电，导致判定失效。
        //   根因：useCard 转化分支只修改 card.isConvertedCard/convertedBy/convertedCards/
        //   effectiveName，未修改 card.key。装备源牌分支同样存在此问题。
        // 修复方案：push 时以 cardKey 为准构造判定区牌，覆盖源牌 key/name，
        //   保留源牌的花色/点数/转化标记，确保判定逻辑正确。
        const judgeList = e.judgeCards.get(target.id) || [];
        const isConverted = card.isConvertedCard === true || card.key !== cardKey;
        const judgeCard = {
            ...card,
            key: cardKey,                              // 以 cardKey 为准（转化场景覆盖源牌 key）
            name: this._getCardName(cardKey),          // 以 cardKey 对应牌名为准
            ownerId: target.id,
            isConvertedCard: isConverted,
            convertedBy: card.convertedBy || null,
            originalKey: isConverted ? card.key : undefined
        };
        judgeList.push(judgeCard);
        e.judgeCards.set(target.id, judgeList);
        target.judgeCards = judgeList;

        // 使用日志由 useCard 统一输出（含花色点数），此处不再重复记录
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
