// 回血系统 — 从 GameEngine 拆分出的独立模块
// 唯一回血入口（参照 P5 摸牌流程统一 drawCardsAsync 思路）
//
// ⚠️ 重要：HealSystem 只提供底层"回复体力"原子操作（统一接口）
//   - **不**包含锦囊牌业务（桃园 AOE 目标选择、无懈可击、判定等）
//   - **不**包含技能业务（出牌阶段限一次、目标选择、限次等）
//   - **不**包含装备业务（白银狮子丢失时点、距离等）
// 任何上层调用方（卡牌/技能/装备/濒死流程）都必须走 healAsync，
// 由本系统统一处理 hp 修改 + emit('heal') + 4 个时点。
//
// 流程图：
//   healAsync(target, source, amount, options):
//     ┌────────────────────────────────────────────────────────────┐
//     │ 1. 边界检查（目标有效、未死亡）                                │
//     ├────────────────────────────────────────────────────────────┤
//     │ 2. beforeHeal 时点 — 拦截/取消回血                          │
//     │    └─ cancelled: true → 直接返回                            │
//     ├────────────────────────────────────────────────────────────┤
//     │ 3. modifyHealAmount 时点 — 救援等技能改写 amount              │
//     │    └─ 救援：amount += 1                                     │
//     ├────────────────────────────────────────────────────────────┤
//     │ 4. 实际回血（Math.min 自动截断到 maxHp）                       │
//     │    └─ 若 actualHealed <= 0 → 返回 success: false            │
//     ├────────────────────────────────────────────────────────────┤
//     │ 5. log（统一格式）+ emit('heal') 事件                          │
//     ├────────────────────────────────────────────────────────────┤
//     │ 6. afterHeal 时点 — 回血后效果（如未来"回血时摸牌"类技能）     │
//     └────────────────────────────────────────────────────────────┘
//
// 时点列表：
//   1. beforeHeal        回血前（已注册 stub → 现在真正触发）
//   2. modifyHealAmount  救援等技能改写回血量（已存在）
//   3. afterHeal         回血后（已注册 stub → 现在真正触发）
//
// 调用方（13 处）：
//   - GameEngine.executeTao               桃
//   - GameEngine.executeTaoyuan           桃园（保留 AOE 业务，每目标调 healAsync）
//   - GameEngine.rescueDyingAsync    濒死救援（桃/酒/急救）
//   - QingnangSkill                       青囊
//   - JijiuSkill                          急救
//   - JiushiSkill                         酒诗
//   - JieyinSkill                         结姻（2 处）
//   - RendeSkill                          仁德
//   - BeigeSkill                          悲歌
//   - NiepanSkill                         涅槃（特殊 amount）
//   - BaiyinSkill                         白银狮子
//
// 旧实现位置：
//   - GameEngine.js 散落 5 处（target.hp += N + emit('heal') + log）
//   - 7 个技能类 + 1 个装备类 散落 9 处
// 抽取原则：所有"回复体力"逻辑统一走本系统，**禁止**再硬编码 `target.hp += N`

import { Utils } from '../utils/Utils.js';

export class HealSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * 唯一回血入口（所有回血路径必须走这里）
     * 触发时点链：beforeHeal → modifyHealAmount → 实际回血 → afterHeal
     *
     * @param {Object} target - 目标玩家（被回血者）
     * @param {Object|null} source - 救援者/技能发动者/卡牌使用者（可为 null）
     * @param {number} amount - 基础回血量（受救援等 modifyHealAmount 影响）
     * @param {Object} options - 扩展选项
     *   - reason:        'tao' | 'jiu' | 'qingnang' | 'jieyin' | 'rende' | 'beige' | 'niepan' | 'jiushi' | 'jijiu' | 'taoyuan' | 'baiyin' | 'dying_rescue' | ...
     *   - card:          触发回血的卡牌（可空）
     *   - skill:         触发回血的技能ID（可空）
     *   - isDying:       是否在濒死救援中（true 时不回满也尝试）
     *   - isVirtual:     是否虚拟牌（如酒诗视为酒、急救视为桃）
     *   - skipLog:       是否跳过日志（默认 false）
     *   - skipEmit:      是否跳过 emit（默认 false）
     * @returns {{ success: boolean, healed?: number, currentHp?: number, cancelled?: boolean, error?: string }}
     */
    async healAsync(target, source, amount = 1, options = {}) {
        const e = this.engine;

        // 1. 边界检查
        if (!target) return { success: false, error: '目标无效' };
        if (target.isDead) return { success: false, error: '目标已死亡' };
        if (amount <= 0) return { success: false, error: '回血量无效' };

        // 2. beforeHeal 时点（已注册 stub → 现在真正触发）
        const beforeCtx = { target, source, amount, options, cancelled: false };
        await e.triggerTiming('beforeHeal', beforeCtx);
        if (beforeCtx.cancelled) {
            return { success: false, cancelled: true, reason: beforeCtx.cancelReason };
        }
        // 允许 beforeHeal 修改 amount
        if (typeof beforeCtx.amount === 'number' && beforeCtx.amount !== amount) {
            amount = beforeCtx.amount;
        }

        // 3. modifyHealAmount 时点（救援等技能改写 amount）
        //    路由到 SkillRegistry 监听器（如 JiuyuanSkill 救援）
        const modifyCtx = { player: source, target, healAmount: amount, source, options };
        e.triggerTimingSync('modifyHealAmount', modifyCtx);
        amount = modifyCtx.healAmount;

        // 4. 实际回血
        //    - 普通模式：截断到 maxHp（桃/桃园等非濒死回血不能超过 maxHp）
        //    - 濒死模式（isDying=true）：不截断到 maxHp，但最多回 1 点（应急救濒死）
        //      原因：濒死目标 hp<=0，必须回血脱离濒死；maxHp 可能因初始化/重置异常为 0
        const hpBefore = target.hp;
        let expectedHp;
        if (options.isDying) {
            // 濒死救援：maxHp <= 0 时视为 maxHp=1（应急救濒死）；否则仍按 maxHp 截断
            const effectiveMaxHp = (target.maxHp && target.maxHp > 0) ? target.maxHp : 1;
            expectedHp = Math.min(target.hp + amount, effectiveMaxHp);
        } else {
            expectedHp = Math.min(target.hp + amount, target.maxHp);
        }
        const actualHealed = expectedHp - target.hp;
        if (actualHealed <= 0 && !options.isDying) {
            // 普通模式满体力不算错误
            return { success: false, error: '目标已满体力', currentHp: target.hp };
        }
        target.hp = expectedHp;

        // 5. 日志（统一格式）
        if (!options.skipLog) {
            e.log(
                `${e.getPlayerLogName(target)} 回复${actualHealed}点体力${Utils.formatStateChange(target, { hpBefore })}`,
                'heal',
                {
                    playerId: target.id,
                    amount: actualHealed,
                    currentHp: target.hp,
                    reason: options.reason,
                    fromSkill: options.skill,
                    fromCard: options.card?.key
                }
            );
        }

        // 6. 事件（保留向后兼容 + 统一字段）
        if (!options.skipEmit) {
            e.emit('heal', {
                playerId: target.id,
                amount: actualHealed,
                currentHp: target.hp,
                source: source?.id,
                sourceSkill: options.skill,
                reason: options.reason,
                fromSkill: options.skill,
                fromCard: options.card?.key,
                isDying: options.isDying || false,
                isVirtual: options.isVirtual || false,
                gameState: e.getGameState()
            });
        }

        // 7. afterHeal 时点
        await e.triggerTiming('afterHeal', {
            target,
            source,
            amount: actualHealed,
            hpBefore,
            options
        });

        return { success: true, healed: actualHealed, currentHp: target.hp };
    }

    /**
     * 桃基础回血（单目标）
     * 出牌阶段 → 自己；濒死 → 任意濒死角色
     * 委托给 healAsync
     */
    async executeTao(player, target, options = {}) {
        // 修复（2026-07-21）：接受 options 参数，支持 isDying/skill 等选项透传
        //   原问题：executeTao 只接受 (player, target)，无法传递 isDying 选项
        //   导致转化技（如急救）走 useCard → executeTao 路径时，healAsync 不知道是濒死救援
        //   修复：合并 options 到 healAsync 调用，保留 reason/cardKey 默认值
        return await this.healAsync(target || player, player, 1, {
            reason: 'tao',
            cardKey: 'tao',
            ...options
        });
    }
}
