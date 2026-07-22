export const Utils = {
    // I-3 修复：删除 randomInt/shuffle/generateId（用 Math.random()，与 secureShuffle 冲突）。
    // 之前已通过 grep 确认 server/src 全项目 0 处调用。

    // 花色映射表（公共设施，复用规则：不硬编码、不重复造轮子）
    // 统一服务端花色规范：英文键 → 中文/符号
    SUIT_TO_SYMBOL: { 'spade': '♠', 'heart': '♥', 'club': '♣', 'diamond': '♦' },
    SUIT_TO_CN: { 'heart': '红桃', 'spade': '黑桃', 'club': '梅花', 'diamond': '方块' },

    // 装备槽中文名映射（修复 Bug 14 时提取，避免各处重复硬编码）
    // 用途：死亡弃牌日志/装备区摘要等需要展示装备类型的场景
    EQUIP_SLOT_TO_CN: {
        'weapon': '武器',
        'armor': '防具',
        'horsePlus': '防御马',
        'horseMinus': '进攻马'
    },

    /**
     * 游戏活跃守卫（第 25 批 2026-07-09 新增）
     *
     * 设计目的：统一游戏结束检查，避免各处靠前置条件检查漏检导致游戏结束后继续操作
     * 调用约定：
     *   - 核心入口（dealDamageAsync/loseHpAsync/useCard/activateSkill 等）调用此方法
     *   - 时点系统（triggerTiming/dispatchTiming）调用此方法
     *   - 游戏已结束时抛出 GameEndedError，由调用方 try/catch 或让流程中断
     *
     * @param {object} engine - GameEngine 实例（需有 gameState 字段）
     * @param {string} operation - 操作名称（用于错误日志，如 'dealDamageAsync'）
     * @throws {GameEndedError} 游戏已结束时抛出
     * @returns {boolean} true = 游戏进行中，可继续操作
     */
    ensureGameActive(engine, operation = 'unknown') {
        if (!engine) return true;
        if (engine.gameState === 'ended') {
            throw new GameEndedError(`游戏已结束，${operation} 被拦截`);
        }
        return true;
    },

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    },

    /**
     * 格式化花色为中文名称（统一入口，避免各处重复硬编码映射表）
     * @param {string|object} suit - 花色（英文键 'spade'/'heart'/'club'/'diamond'，或 { name } 对象）
     * @returns {string} 中文名（红桃/黑桃/梅花/方块），未知返回原值
     */
    formatSuit(suit) {
        if (!suit) return '';
        if (typeof suit === 'object') return suit.name || '';
        const key = String(suit).toLowerCase();
        return Utils.SUIT_TO_CN[key] || suit;
    },

    formatCard(card) {
        if (!card) return '【未知牌】';

        const cardName = card.name || card.key || '未知';
        let suitSymbol = '';
        let rank = '';

        if (card.suit) {
            if (typeof card.suit === 'object') {
                suitSymbol = card.suit.name || '';
            } else if (typeof card.suit === 'string') {
                suitSymbol = Utils.SUIT_TO_SYMBOL[card.suit.toLowerCase()] || '';
            }
        }

        if (card.rank) {
            rank = typeof card.rank === 'number' ?
                (card.rank === 1 ? 'A' : card.rank === 11 ? 'J' : card.rank === 12 ? 'Q' : card.rank === 13 ? 'K' : card.rank.toString()) :
                card.rank;
        }

        if (suitSymbol && rank) {
            return `（${suitSymbol} ${rank}）【${cardName}】`;
        }

        return `【${cardName}】`;
    },

    formatCardSimple(card) {
        if (!card) return '未知';
        return card.name || card.key || '未知';
    },

    /**
     * 技能取消原因映射表（第 27 批 2026-07-09 新增）
     * 将英文 cancelReason 转换为中文，避免日志暴露英文 ID
     */
    CANCEL_REASON_TO_CN: {
        'already_used_this_turn': '本回合已使用',
        'already_used': '已使用过',
        'no_hand_cards': '无手牌',
        'player_declined': '玩家取消',
        'no_target': '无有效目标',
        'no_target_selected': '未选择目标',
        'no_target_from_client': '未收到目标',
        'target_invalid': '目标无效',
        'target_dead': '目标已阵亡',
        'target_no_hand_cards': '目标无手牌',
        'no_card_to_give': '无可给出的牌',
        'no_card_selected': '未选择牌',
        'no_diamond_cards': '无方块牌',
        'no_other_players': '无其他玩家',
        'no_lord': '无主公',
        'no_gift_card': '无可赠送牌',
        'not_enough_cards': '手牌不足',
        'not_enough_hand': '手牌不足',
        'card_not_in_hand': '牌不在手中',
        'no_valid_target': '无有效目标',
        'out_of_range': '超出距离',
        'renwang': '仁王盾生效',
        'tengjia': '藤甲生效',
        'cancelled': '已取消'
    },

    /**
     * 格式化技能取消原因为中文（避免日志暴露英文 ID）
     * @param {string} reason - 英文 cancelReason
     * @returns {string} 中文名称
     */
    formatCancelReason(reason) {
        if (!reason) return '已取消';
        return Utils.CANCEL_REASON_TO_CN[reason] || reason;
    },

    formatStateChange(player, options = {}) {
        if (!player) return '';
        const parts = [];
        if (options.handBefore !== undefined) {
            const handAfter = player.handCards ? player.handCards.length : 0;
            if (options.handBefore !== handAfter) {
                parts.push(`手牌${options.handBefore}->${handAfter}`);
            }
        }
        if (options.hpBefore !== undefined) {
            if (options.hpBefore !== player.hp) {
                parts.push(`体力${options.hpBefore}->${player.hp}`);
            }
        }
        return parts.length > 0 ? `（${parts.join('/')}）` : '';
    },

    getPlayerState(player) {
        if (!player) return { handCount: 0, hp: 0 };
        return {
            handCount: player.handCards ? player.handCards.length : 0,
            hp: player.hp
        };
    },

    PHASE_NAME_TO_CN: {
        'judge': '判定阶段',
        'draw': '摸牌阶段',
        'play': '出牌阶段',
        'discard': '弃牌阶段',
        'end': '回合结束阶段'
    },

    getPhaseCN(phase) {
        return Utils.PHASE_NAME_TO_CN[phase] || phase;
    },

    getPlayerStateSummary(player) {
        if (!player) return {};

        const handCards = player.handCards || [];
        const handCount = handCards.length;
        const handSummary = handCount > 0
            ? handCards.map(c => Utils.formatCardSimple(c)).join('、')
            : '无';

        const equipParts = [];
        if (player.equipments) {
            if (player.equipments.weapon) equipParts.push(Utils.formatCardSimple(player.equipments.weapon));
            if (player.equipments.armor) equipParts.push(Utils.formatCardSimple(player.equipments.armor));
            if (player.equipments.horsePlus) equipParts.push('+' + Utils.formatCardSimple(player.equipments.horsePlus));
            if (player.equipments.horseMinus) equipParts.push('-' + Utils.formatCardSimple(player.equipments.horseMinus));
        }
        const equipSummary = equipParts.length > 0 ? equipParts.join('、') : '无';

        const judgeCards = player.judgeCards || [];
        const judgeSummary = judgeCards.length > 0
            ? judgeCards.map(c => Utils.formatCardSimple(c)).join('、')
            : '无';

        const statusTags = [];
        if (player.flipped) statusTags.push('翻面');
        if (player.chained) statusTags.push('横置');
        if (player.jiuUsed) statusTags.push('已用酒');

        if (player.markers) {
            // 修复（2026-07-13）：原遍历 markers 所有字段，只要有值为 true/1 就显示，
            //   导致限定技 usedInGame=true、完杀 owner=1 等元数据字段被误显示为"激活状态"。
            //   改为白名单机制：只检查 'active' 字段为 true 时才显示（表示技能当前激活）。
            //   元数据字段（owner/usedInGame/used/usedCategories 等）不显示。
            const ACTIVE_FIELDS = ['active'];
            for (const [skillId, markers] of Object.entries(player.markers)) {
                if (!markers || typeof markers !== 'object') continue;
                let isActive = false;
                for (const field of ACTIVE_FIELDS) {
                    if (markers[field] === true) { isActive = true; break; }
                }
                if (isActive) {
                    const skill = player.skills?.find(s =>
                        s && (s.id === skillId || s.name === skillId)
                    );
                    // 修复（2026-07-17，Bug #1 方案 B）：暗将守卫防御层
                    //   即使 marker 因时点路径未加守卫而被设置，显示层也应跳过暗将技能，
                    //   避免泄露暗将状态给观察者（违反双暗将规则）。
                    //   注：此为防御层，根治方案在技能类本身（见 PaoxiaoSkill 2026-07-17 修正）。
                    if (skill?.hidden) continue;
                    statusTags.push(skill?.name || skillId);
                }
            }
        }

        const statusSummary = statusTags.length > 0 ? statusTags.join('、') : '无';

        return {
            hp: `${player.hp}/${player.maxHp}`,
            handCount,
            handSummary,
            equipSummary,
            judgeSummary,
            statusSummary,
            format: () =>
                `[体力${player.hp}/${player.maxHp}] [手牌${handCount}张: ${handSummary}] [装备: ${equipSummary}] [判定区: ${judgeSummary}] [状态: ${statusSummary}]`
        };
    }
};

/**
 * 游戏结束异常（第 25 批 2026-07-09 新增）
 *
 * 设计目的：游戏结束后，核心入口和时点系统抛出此异常中断后续操作
 * 调用方约定：
 *   - 外层流程（如 AIBrain.runAITurnForPlayer）应 try/catch 此异常并优雅退出
 *   - 技能类的 for 循环（如焚城/乱武）应 try/catch 此异常并 break
 *   - 不需要每个技能类都检查 gameState，由核心入口统一拦截
 *
 * 特殊设计：继承 Error 但不输出到 console.error（避免噪音日志）
 *   - 检查方式：instanceof GameEndedError
 *   - 外层捕获后应静默退出，不记录错误
 */
export class GameEndedError extends Error {
    constructor(message = '游戏已结束') {
        super(message);
        this.name = 'GameEndedError';
        this.isGameEnded = true;  // 标识字段，便于快速判断
    }
}
