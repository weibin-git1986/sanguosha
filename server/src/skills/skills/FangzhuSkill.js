/**
 * FangzhuSkill - 放逐（曹丕）
 *
 * 技能描述：当你受到伤害后，可以令一名其他角色翻面，然后该角色摸X张牌（X为你已损失的体力值）。
 *
 * 技能类型：ActiveSkill（"可以"语义主动发动）+ 触发型
 * 触发时点：afterDamage（受到伤害后时点）
 *
 * 设计说明（方案 E：技能类化迁移，第 18 批 18.1）：
 * - 完美复刻 SkillExecutor.executeFangzhu 旧实现（SkillExecutor.js:863-948, 85 行）
 * - **官方规则完全对齐**（2026-06-12 用户硬约束审核）：
 *   - ⚠️ 三国杀完整规则.md + 三国杀规则流程细则.md **无放逐记录**（官方主文档空缺）
 *   - ✅ 三国杀规则审核与测试案例.md:540-557（**仅作参考**）："受到伤害后翻面+摸X张（已损失体力）"
 *   - ✅ 用户决策（2026-06-12）：保留"翻面+摸 lostHp 张"机制
 *   - ✅ 触发范围：受任意伤害后
 *   - ✅ revealBehavior = 'prompt'（与元数据一致）
 * - **P5 摸牌流程统一**（2026-06-11）：摸 lostHp 张走 drawCardsAsync 触发完整 6 个时点
 *
 * 死代码清理（已完成，2026-06-12 第 18 批）：
 * - SkillExecutor.executeFangzhu (SkillExecutor.js:863-948) 85 行旧函数体完全删除
 * - SkillExecutor.registerHandler('fangzhu') 旧绑定 → 改为 lambda 返回错误 stub
 * - GameEngine.handleTimingAfterDamage 中 fangzhu case 块（GameEngine.js 内联代码）完全删除
 * - 改为统一 dispatchTiming('afterDamage', context, target) 路由 + skillMigration.fangzhu 守卫
 *
 * AI 决策（用户决定 2026-06-12：智能 AI）：
 * - 发动条件：场上至少 1 名其他存活玩家
 * - 目标选择：优先选未翻面且不在同阵营的血量最少敌人
 * - 选无受伤敌人：选己方受伤最重的友方
 * - 兜底：随机选一名
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md 第 18 批记录）：
 * - 客户端 trigger='afterDamage'（与服务端元数据一致）
 * - 客户端 responseType='fangzhu' 需对齐（已记录在 clientMemory）
 * - 客户端 `handleFangzhu` 联机分支调旧 executeFangzhu，需走 SkillRegistry
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export class FangzhuSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...meta,
            source: SKILL_SOURCES.HERO,
            type: 'active',
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['afterDamage']
        }, engine);
    }

    /**
     * 暗将状态下允许时点触发（2026-07-25 架构修复）
     * 放逐亮将时机=自己受到伤害后询问发动（onAfterDamage 内部 checkAndRevealForSkill 亮将）
     * 重写返回 true，让 _collectTimingCandidates 的 isHidden 守卫放行
     */
    shouldDispatchWhenHidden() {
        return true;
    }

    /**
     * 受到伤害后时点：放逐发动
     * @param {object} ctx - afterDamage 上下文
     *   - target: 受到伤害的角色（放逐拥有者）
     *   - source: 伤害来源
     *   - damage: 伤害值
     * @param {Player} self - 放逐拥有者（曹丕）
     */
    async onAfterDamage(ctx, self) {
        if (!self || self.isDead) return;
        if (!self.hasSkill('放逐')) return;
        if (ctx.target?.id !== self.id) return;  // 仅自己受到伤害触发

        const e = this.engine;
        const validTargets = e.players.filter(p => !p.isDead && p.id !== self.id);
        if (validTargets.length === 0) return;

        const lostHp = self.maxHp - self.hp;
        if (lostHp <= 0) return;  // 未损失体力不发动

        // 1. 询问是否发动（"可以"语义：两步流程，与客户端 _handleSkillResponseWithRevealCheck 对齐）
        //    客户端收到 responseType='fangzhu_ask' → 走 yes/no 弹窗 + 亮将检查
        const useFangzhu = await e.askSkillUse(self, {
            responseType: 'fangzhu_ask',
            skillName: '放逐',
            reason: `你受到伤害，是否发动【放逐】令一名其他角色翻面+摸牌？`,
            sourcePlayerId: ctx.source?.id
        });
        if (!useFangzhu) return;

        // 2. 暗双将亮将（玩家已确认发动）
        e.checkAndRevealForSkill(self, '放逐');

        // 3. 选目标（客户端收到 responseType='fangzhu' + availableTargets + lostHp → _handleFangzhuResponse）
        const targetResp = await e.requestPlayerChoice(self, 'fangzhu', {
            emitData: {
                reason: `【放逐】请选择一名其他角色（翻面+摸${lostHp}张牌）`,
                availableTargets: validTargets.map(p => ({ id: p.id, name: p.name, flipped: p.flipped, hp: p.hp, maxHp: p.maxHp })),
                lostHp,
                sourcePlayerId: ctx.source?.id
            },
            aiChoice: () => {
                // 第 37 批修复（2026-07-10）：复用 aiSelectTarget 统一目标选择逻辑
                // 原内联 aiChoice 只按血量排序选敌人，不检查 flipped 状态，
                // 会导致对已翻面敌人再次放逐（toggle 翻回正面，反而帮助敌人）
                // aiSelectTarget 正确实现"正面敌人翻背面 / 背面队友翻正面"策略
                const target = this.aiSelectTarget(self, validTargets, { source: ctx.source }, e.getGameState?.() || {});
                if (target) return { targetId: target.id };
                // 兜底：aiSelectTarget 返回 null 时（如 isEnemy 不可用）走原逻辑
                const enemies = validTargets.filter(p => !e.isTeammate(self.id, p.id));
                if (enemies.length > 0) {
                    enemies.sort((a, b) => a.hp - b.hp);
                    return { targetId: enemies[0].id };
                }
                const allies = validTargets.filter(p => e.isTeammate(self.id, p.id));
                const injuredAllies = allies.filter(p => (p.maxHp - p.hp) > 0);
                if (injuredAllies.length > 0) {
                    injuredAllies.sort((a, b) => (b.maxHp - b.hp) - (a.maxHp - a.hp));
                    return { targetId: injuredAllies[0].id };
                }
                if (allies.length > 0) return { targetId: allies[0].id };
                return { targetId: validTargets[Math.floor(Math.random() * validTargets.length)].id };
            },
            parseResponse: (resp) => ({ targetId: resp.targetId || null })
        });

        if (!targetResp || !targetResp.targetId) return;

        const target = e.getPlayer(targetResp.targetId);
        if (!target || target.isDead || target.id === self.id) return;

        // 第 30 批修复（2026-07-10）：技能声明日志在效果之前输出（与 JizhiSkill 第 27 批修复一致）
        // 摸牌细节由 drawCardsAsync 内部统一输出，翻面在声明后执行
        e.log(`${e.getPlayerLogName(self)} 发动【放逐】，令${e.getPlayerLogName(target)}翻面`, 'skill', {
            playerId: self.id,
            skill: 'fangzhu',
            targetId: target.id,
            lostHp,
            drawCount: lostHp
        });

        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'fangzhu',
            targets: [target.id],
            result: { success: true, triggered: true, flipped: !target.flipped, drawCount: lostHp },
            timestamp: Date.now()
        });

        // 4. 翻面（走 FlipStateSystem 统一入口，与 DingpinSkill 一致）
        // 第 37 批修复（2026-07-10）：原直接操作 target.flipped 字段绕过统一入口，
        // 违反"让入口尽量统一"硬约束；改为调 toggleFlipAsync 触发完整时点流程
        if (e.flipStateSystem) {
            await e.flipStateSystem.toggleFlipAsync(target, {
                reason: 'fangzhu',
                source: self,
                skill: 'fangzhu'
            });
        } else {
            // 兜底：旧 toggle 语义（与 DingpinSkill 保持一致）
            target.flipped = !target.flipped;
            e.emit('player_flip', { playerId: target.id, flipped: target.flipped });
            await e.triggerTiming('afterFlipOrChain', { affectedPlayerId: target.id });
        }

        // 5. 摸 lostHp 张牌（走 P5 统一入口 drawCardsAsync）
        if (lostHp > 0) {
            const drawResult = await e.drawCardsAsync(target, lostHp, {
                phase: 'skill',
                reason: 'fangzhu'
            });
            const drawnCards = drawResult.cards;

            e.emit('card_transfer', {
                fromId: null,
                toId: target.id,
                cards: drawnCards.map(c => c.toJSON ? c.toJSON() : c),
                reason: 'fangzhu',
                timestamp: Date.now()
            });
        }
    }

    /**
     * AI 决策：受到伤害后默认发动（控制型技能）
     * @returns {{ activate: boolean, reason?: string }}
     */
    aiShouldActivate(player, context, gameState) {
        if (player.isDead) return { activate: false, reason: 'dead' };
        const validTargets = (gameState?.players || []).filter(p => !p.isDead && p.id !== player.id);
        if (validTargets.length === 0) return { activate: false, reason: 'no_targets' };
        return { activate: true, reason: 'fangzhu_smart' };
    }

    /**
     * AI 选择放逐目标（v4 新增）
     *
     * 用户硬约束：放逐筛选的目标是正面的敌人让他们翻到背面，背面的队友让他们翻到正面
     *
     * 选择优先级：
     *   1. 优先：正面（flipped=false）的敌人 → 翻到背面（失去摸牌+出牌，5.0 EVU）
     *      选血量最少的正面敌人（最易击杀）
     *   2. 次选：背面（flipped=true）的队友 → 翻到正面（恢复摸牌+出牌，5.0 EVU）
     *      选血量最少的背面队友（最需要恢复出牌能力自保）
     *   3. 兜底：无合适目标返回 null（让 ActionDecisionEngine 走通用兜底）
     *
     * 注：放逐还会让目标摸 lostHp 张牌（补偿），但目标选择按翻面效果最大化。
     *
     * @param {Player} player - 当前 AI 玩家（曹丕）
     * @param {Player[]} candidates - 候选目标列表（已过滤存活 + 非自己）
     * @returns {Player|null} 单个目标
     */
    aiSelectTarget(player, candidates, context, gameState) {
        if (!candidates || candidates.length === 0) return null;
        const e = this.engine;
        if (!e?.isEnemy) return null;

        // 1. 优先：正面敌人翻背面（flipped=false 的敌人）
        const uprightEnemies = candidates.filter(p =>
            e.isEnemy(player, p) && !p.flipped
        );
        if (uprightEnemies.length > 0) {
            // 选血量最少的正面敌人（补刀优先）
            return uprightEnemies.sort((a, b) => a.hp - b.hp)[0];
        }

        // 2. 次选：背面队友翻正面（flipped=true 的队友）
        const flippedAllies = candidates.filter(p =>
            !e.isEnemy(player, p) && p.flipped
        );
        if (flippedAllies.length > 0) {
            // 选血量最少的背面队友（最需要恢复出牌能力自保）
            return flippedAllies.sort((a, b) => a.hp - b.hp)[0];
        }

        // 3. 兜底：无合适目标
        return null;
    }
}

export const FANGZHU_META = {
    id: 'fangzhu',
    name: '放逐',
    source: SKILL_SOURCES.HERO,
    type: 'active',
    behavior: SKILL_BEHAVIORS.ACTIVE,
    targetType: 'ENEMY',
    triggers: ['afterDamage'],
    revealBehavior: 'prompt',
    description: '当你受到伤害后，可以令一名其他角色翻面，然后该角色摸X张牌（X为你已损失的体力值）。',
    heroId: 'caopi',
    isLordSkill: false
};
