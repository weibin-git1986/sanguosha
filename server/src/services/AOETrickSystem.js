// AOE 锦囊系统 — 处理"对多个目标结算"的锦囊
// 第 32 批 P33b3（2026-06-15）：从 GameEngine 抽取
//
// 涵盖 3 种 AOE 锦囊：
//   - 南蛮入侵 (nanman) — 每个其他角色可出【杀】否则受 1 点伤害
//   - 万箭齐发 (wanjian) — 每个其他角色可出【闪】否则受 1 点伤害
//   - 桃园结义 (taoyuan) — 每个角色（含自己）回复 1 点体力
//
// 抽取原则：
//   - 桃园 AOE 业务（每目标 healAsync）保留在本系统
//   - 跨系统调用走 GameEngine 顶层代理方法
//   - AOE 系统保留作为独立子系统，便于规则扩展（重做南蛮等）

import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { CARD_FAILURE_TYPES, makeCardFailureResult } from '../utils/Utils.js';

// AOE 目标间展示延时（fastMode 下 sleep 自动短路为 0）
const AOE_TARGET_DELAY = TIMEOUT_CONFIG.GAME_FLOW_DELAYS.AOE_TARGET;

export class AOETrickSystem {
    constructor(engine) {
        this.engine = engine;
    }

    /**
     * AOE 锦囊（南蛮入侵/万箭齐发）统一流程
     * 使用者对每个其他角色依次结算：
     *   1. beforeTargeted 时点（被选定过滤）
     *   2. askForWuxieForTarget（无懈可击针对该目标）
     *   3. 响应/伤害
     * @param {Object} player  使用者
     * @param {Object} card    锦囊牌（nanman / wanjian）
     * @param {Object} options { requireShan: true（万箭）, requireSha: true（南蛮）, damageType }
     */
    async executeAOE(player, card, options) {
        const e = this.engine;
        const { requireShan, requireSha, damageType = 'normal', cardKey = 'aoe' } = options || {};
        const cardName = requireShan ? '万箭齐发' : (requireSha ? '南蛮入侵' : 'AOE');

        // 官方规则对齐（细则第285行）：AOE 响应"从当前回合角色下家开始，逆时针依次结算"
        // getCounterClockwiseTargets 返回从 player 下家开始按座次逆时针排列的存活玩家列表（不含 player 自身）
        const otherPlayers = e.getCounterClockwiseTargets(player);

        // beforeTargeted 过滤（被帷幕/空城/谦逊防住的目标跳过）
        const filteredTargets = [];
        for (const t of otherPlayers) {
            const beforeTargetCtx = { source: player, target: t, cardKey, card, cancelled: false };
            await e.triggerTiming('beforeTargeted', beforeTargetCtx);
            if (!beforeTargetCtx.cancelled) {
                filteredTargets.push(t);
            }
        }
        // 符合规则的失败（Type 2）：所有目标都被帷幕/空城/谦逊等技能过滤
        // 卡牌已使用，不回退手牌，直接进弃牌堆
        if (filteredTargets.length === 0) return makeCardFailureResult(CARD_FAILURE_TYPES.TARGET_CANCELLED, '没有可作用的目标');

        // 移除重复 log（useCard 入口已输出"使用了【X】"）

        const totalTargets = filteredTargets.length;
        for (let tIdx = 0; tIdx < totalTargets; tIdx++) {
            const target = filteredTargets[tIdx];
            // AOE 目标间展示延时（第一个目标除外），让客户端有足够时间展示每个目标的响应/伤害
            if (tIdx > 0) {
                await e.sleep(AOE_TARGET_DELAY);
            }
            // 无懈可击针对该目标（透传 futureTargets/index/total/cardKey 供 AI 决策）
            const isWuxieCancelled = await e.askForWuxieForTarget(player, cardName, target, {
                cardKey: card.key,
                card,
                futureTargets: filteredTargets,
                index: tIdx,
                total: totalTargets
            });
            if (isWuxieCancelled) {
                // 第 31 批修复（2026-07-10）：移除冗余日志
                // WuxieSystem 已输出"X 使用【无懈可击】抵消了【Y】对 Z 的效果"日志（含使用者），此处不再重复
                await e.sleep(800);
                continue;
            }

            if (requireShan) {
                // 万箭齐发：目标出闪（isAoe 传 card.key 供响应系统生成正确提示文字）
                const shanResult = await e.executeShanResponse(target, player, card, { isAoe: card.key });
                if (!shanResult.dodged) {
                    await e.dealDamageAsync(target, player, 1, damageType, false, card);
                }
            } else if (requireSha) {
                // 南蛮入侵：目标出杀（isAoe 传 card.key 供响应系统生成正确提示文字）
                const shaResult = await e.executeShaResponse(target, player, card, { isAoe: card.key });
                if (!shaResult.dodged) {
                    await e.dealDamageAsync(target, player, 1, damageType, false, card);
                }
            } else {
                // 兜底：直接 1 点伤害（理论不会走到这里）
                await e.dealDamageAsync(target, player, 1, damageType, false, card);
            }
        }

        return { success: true };
    }

    // ===== 桃园结义 =====
    /**
     * 桃园结义 AOE：每个角色（含自己）回复 1 点体力
     * 业务（无懈不可针对+目标列表）保留在本系统
     * 底层回血走 HealSystem.healAsync
     */
    async executeTaoyuan(player) {
        const e = this.engine;
        const targets = e.players.filter(p => !p.isDead);
        const taoyuanCard = { key: 'taoyuan', name: '桃园结义', type: 'trick' };

        // 移除重复 log（useCard 入口已输出"使用了【桃园结义】"）

        const totalTargets = targets.length;
        for (let tIdx = 0; tIdx < totalTargets; tIdx++) {
            const target = targets[tIdx];
            // AOE 目标间展示延时（第一个目标除外），让客户端有足够时间展示每个目标的治疗
            if (tIdx > 0) {
                await e.sleep(AOE_TARGET_DELAY);
            }
            const isWuxieCancelled = await e.askForWuxieForTarget(player, '桃园结义', target, {
                cardKey: 'taoyuan',
                card: taoyuanCard,
                futureTargets: targets,
                index: tIdx,
                total: totalTargets
            });
            if (isWuxieCancelled) {
                // 第 31 批修复（2026-07-10）：移除冗余日志（同万箭齐发/南蛮入侵）
                await e.sleep(800);
                continue;
            }
            // 桃园走底层 HealSystem（P31a 设计：桃园 AOE 业务在 AOETrickSystem，回血走底层）
            await e.healSystem.healAsync(target, player, 1, {
                reason: 'taoyuan',
                cardKey: 'taoyuan'
            });
        }

        return { success: true };
    }
}
