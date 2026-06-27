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

        // 4. 翻面
        target.flipped = !target.flipped;
        e.emit('player_flip', { playerId: target.id, flipped: target.flipped });

        // 触发 afterFlipOrChain 时点
        await e.triggerTiming('afterFlipOrChain', { affectedPlayerId: target.id });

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

        e.log(`${e.getPlayerLogName(self)} 发动【放逐】，${e.getPlayerLogName(target)}翻面并摸${lostHp}张牌`, 'skill', {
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
            result: { success: true, triggered: true, flipped: target.flipped, drawCount: lostHp },
            timestamp: Date.now()
        });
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
