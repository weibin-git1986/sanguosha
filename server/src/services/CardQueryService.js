// 卡牌查询服务 — 跨系统复用的卡牌查询/操作工具
// 第 32 批 P33a（2026-06-15）：从 GameEngine 抽取
//
// 职责：
//   - getTargetCards(target)        — 列出目标手牌+装备+判定的全部可弃/可拿卡牌
//   - removeCardFromTarget(...)     — 从目标移除一张卡（手牌/装备/判定区）
//
// 抽取原则：
//   - 纯查询/操作辅助，不含业务逻辑（过河拆桥/顺手牵羊的"选哪张"决策在 TrickSystem）
//   - 通过 this.engine 访问 deck/judgeCards/players/skillRegistry 等共享状态
//   - 维持 GameEngine.getTargetCards / GameEngine.removeCardFromTarget 委托方法
//     保证旧代码（executeGuohe/executeShunshou/test mock）的兼容性

import { Utils } from '../utils/Utils.js';

export class CardQueryService {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 列出目标玩家可被"过河拆桥/顺手牵羊"选中的全部卡牌
     * 覆盖：手牌 + 装备区 + 判定区
     *
     * 官方规则对齐（2026-07-14 用户纠正）：
     *   - 过河拆桥：可弃置手牌/装备/判定区牌
     *   - 顺手牵羊：可获得手牌/装备/判定区牌（与过河拆桥一致，均可作用于判定区）
     *   注：原以为顺手牵羊不可获得判定区牌是错误的，官方规则两者均可作用于判定区。
     *
     * @param {Object} target - 目标玩家
     * @returns {Array<{card, cardId, zone, slot?}>}
     */
    getTargetCards(target) {
        const e = this.engine;
        const cards = [];

        for (const c of target.handCards) {
            cards.push({ card: c, cardId: c.id, zone: 'hand' });
        }

        for (const [slot, equip] of Object.entries(target.equipments)) {
            if (equip) cards.push({ card: equip, cardId: equip.id, zone: 'equip', slot });
        }

        // 过河拆桥/顺手牵羊均可作用于判定区（如乐不思蜀/闪电/兵粮寸断）
        const judgeList = e.judgeCards.get(target.id) || [];
        for (const jc of judgeList) {
            cards.push({ card: jc, cardId: jc.id || jc.key, zone: 'judge' });
        }

        return cards;
    }

    /**
     * 从目标移除一张卡（手牌/装备/判定区）
     * 内部处理：触发 afterHandCardLost / afterEquipLost 时点
     *
     * 第 29 批重构（2026-07-09）：
     *   - 手牌区改用统一入口 loseCardsFromHandAsync（触发完整时点：cardLost_after 等，连营可正确触发）
     *   - 装备/判定区保留手动处理（loseCardsFromHandAsync 只处理手牌，装备区有额外副作用需保留）
     *   - silentLog: true 避免与上层调用方日志重复（过河拆桥/寒冰剑已有自己的汇总日志）
     *   - silent: true 避免 emit cards_discarded（上层调用方已 emit card_removed/equip_effect）
     *
     * @param {Object} target - 目标玩家
     * @param {Object} cardInfo - { card, cardId, zone, slot? }
     */
    async removeCardFromTarget(target, cardInfo) {
        const e = this.engine;

        if (!cardInfo.card) {
            if (cardInfo.zone === 'hand') {
                target.handCards = target.handCards.filter(c => c.id !== cardInfo.cardId);
            } else if (cardInfo.zone === 'equip') {
                target.equipments[cardInfo.slot] = null;
            } else if (cardInfo.zone === 'judge') {
                const judgeList = e.judgeCards.get(target.id) || [];
                e.judgeCards.set(target.id, judgeList.filter(c => (c.id || c.key) !== cardInfo.cardId));
                target.judgeCards = target.judgeCards.filter(c => (c.id || c.key) !== cardInfo.cardId);
            }
            return;
        }

        if (cardInfo.zone === 'hand') {
            // 手牌区：走统一入口 loseCardsFromHandAsync
            await e.loseCardsFromHandAsync(target, [cardInfo.card], {
                reason: 'discard',
                destination: 'discard',
                silentLog: true,  // 上层（过河拆桥/寒冰剑）已有自己的汇总日志
                silent: true      // 上层已 emit card_removed/equip_effect，避免重复
            });
        } else if (cardInfo.zone === 'equip') {
            // 装备区：保留手动处理（装备区有额外副作用：equip_change + afterEquipLost + _detachEquipmentSkill）
            const slot = cardInfo.slot || Object.keys(target.equipments).find(key =>
                target.equipments[key] && target.equipments[key].id === cardInfo.card.id);
            if (slot) {
                const oldEquip = target.equipments[slot];
                target.equipments[slot] = null;
                await e.discardCards([cardInfo.card], target);
                e.emit('equip_change', { playerId: target.id, slot, card: null, timestamp: Date.now() });
                await e.triggerTiming('afterEquipLost', { playerId: target.id, slot, lostCard: cardInfo.card });
                // P1+P2 合并（2026-06-13）：zhangba 装备被卸下时移除 skill 实例
                e._detachEquipmentSkill(target, oldEquip || cardInfo.card);
            }
        } else if (cardInfo.zone === 'judge') {
            // 判定区：保留手动处理（判定区不走 loseCardsFromHandAsync）
            const judgeList = e.judgeCards.get(target.id) || [];
            e.judgeCards.set(target.id, judgeList.filter(c => (c.id || c.key) !== cardInfo.cardId));
            target.judgeCards = target.judgeCards.filter(c => (c.id || c.key) !== cardInfo.cardId);
            // 修复（2026-07-29，转化牌离开判定区未恢复原属性 bug）：
            //   场景：过河拆桥弃置对方判定区由国色转化的乐不思蜀（原方块杀），进弃牌堆前需还原为【杀】。
            //   复用 Utils.restoreCardAttributes 公共辅助函数，与 takeCardFromJudge / JudgeSystem 对齐。
            Utils.restoreCardAttributes(cardInfo.card);
            await e.discardCards([cardInfo.card], target);
        }
    }
}
