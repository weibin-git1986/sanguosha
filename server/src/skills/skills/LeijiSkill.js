/**
 * LeijiSkill - 雷击（张角）
 *
 * 技能描述：每当你使用或打出一张【闪】时，你可以令一名其他角色进行判定，
 *           若结果为黑桃，你对该角色造成2点雷电伤害。
 * 技能类型：主动技（type: 'active'，使用/打出闪后询问发动）
 * 触发时点：afterShanPlayed（打出闪后时点）
 * 效果：
 *   1. 询问发动
 *   2. 选一名其他角色（target）
 *   3. target 进行判定
 *   4. 若判定为黑桃（任意点数），target 受到 2 点雷电伤害
 *
 * 设计说明（方案 E：技能类化迁移）：
 * - 完美复刻 SkillExecutor.executeLeiji (SkillExecutor.js:2131-2170) + OnlineSkillHandler.executeLeiji 的完整流程
 * - **P0 BUG 修复**：官方规则是"若结果为黑桃"（任意点数），旧实现错误加了 `rank >= 2 && rank <= 9`（这是闪电的限制）
 * - 元数据 trigger 字段从 'useShan' 改为 'afterShanPlayed'（服务端时点统一）
 *
 * 时点设计：
 * - 用 afterShanPlayed（打出闪后时点）
 * - GameEngine.handleTimingAfterShanPlayed 加 skillMigration.leiji 守卫
 *
 * AI 决策（智能 AI）：
 *   - 无其他角色 → 不发动
 *   - 有敌人 → 选敌人作为目标
 *   - 全部为盟友 → 选 hp 最少的盟友
 *
 * 旧实现位置（保留作为兜底，本类通过 skillMigration.leiji 开关切换）：
 * - SkillExecutor.executeLeiji (SkillExecutor.js:2131-2170)
 * - OnlineSkillHandler.executeLeiji (OnlineSkillHandler.js:670-700)
 * - GameEngine.handleTimingAfterShanPlayed 雷击内联代码 (GameEngine.js:5805-5854)
 *
 * 双端不一致（详见 MIGRATION_CLIENT_TODO.md）：
 * - 客户端 trigger='useShan'，新类用 'afterShanPlayed'，客户端需对齐
 * - 客户端判定条件 `suitName === 'spade' && rank >= 2 && rank <= 9` 是错误的（与 闪电 混淆）
 */

import { ActiveSkill, SKILL_SOURCES, SKILL_BEHAVIORS } from '../BaseSkill.js';

export const LEIJI_META = {
    id: 'leiji',
    name: '雷击',
    heroId: 'zhangjiao',
    source: SKILL_SOURCES.HERO,
    behavior: SKILL_BEHAVIORS.ACTIVE,
    triggers: ['afterShanPlayed'],
    revealBehavior: 'prompt',
    description: '当你使用或打出【闪】时，你可以令一名其他角色进行判定，若结果为黑桃，你对该角色造成2点雷电伤害',
    isLordSkill: false
};

export class LeijiSkill extends ActiveSkill {
    constructor(meta, engine) {
        super({
            ...LEIJI_META,
            ...meta,
            source: SKILL_SOURCES.HERO,
            behavior: SKILL_BEHAVIORS.ACTIVE,
            triggers: ['afterShanPlayed']
        }, engine);
    }

    /**
     * 打出闪后时点：雷击发动逻辑
     * 完美复刻 SkillExecutor.executeLeiji 的完整流程（含 P0 BUG 修复）
     *
     * @param {object} ctx - afterShanPlayed 上下文 { player, card, ... }
     * @param {Player} self - 技能拥有者（出闪者）
     */
    async onAfterShanPlayed(ctx, self) {
        const e = this.engine;
        if (!self || self.isDead) return;
        if (!self.hasSkill('雷击')) return;

        // 1. 守卫：有可作为目标的其他角色
        const leijiTargets = e.players.filter(p => !p.isDead && p.id !== self.id);
        if (leijiTargets.length === 0) return;

        // 2. 询问发动
        const useLeiji = await e.askSkillUse(self, {
            responseType: 'leiji',
            skillName: '雷击',
            reason: `你使用了【闪】，是否发动【雷击】对一名其他角色进行判定？`
        });
        if (!useLeiji) return;

        // 3. 暗双将亮将
        e.checkAndRevealForSkill(self, '雷击');

        // 4. 选目标
        let leijiTarget = null;
        if (leijiTargets.length === 1) {
            leijiTarget = leijiTargets[0];
        } else {
            const leijiResp = await e.askAndPick(self, {
                responseType: 'leiji_target',
                skillName: '雷击',
                reason: '【雷击】请选择一名角色作为目标',
                extraEmitData: { availableTargets: leijiTargets.map(p => ({ id: p.id, name: p.name })) },
                pickFrom: 'target',
                aiPick: () => {
                    // 修复 P0：原用 Math.random() 随机选，与注释"敌人优先"不符
                    // 策略：敌人优先，敌人为空时选 hp 最低的友军（25%概率可能劈到自己，保留自保能力）
                    const enemies = leijiTargets.filter(p => this.isEnemy(self, p));
                    const pool = enemies.length > 0 ? enemies : leijiTargets;
                    // 选 hp 最低者（最大化击杀收益 / 最小化友军误伤）
                    const sorted = [...pool].sort((a, b) => a.hp - b.hp);
                    return { used: true, targetId: sorted[0].id };
                }
            });
            if (leijiResp.used && leijiResp.targetId) {
                leijiTarget = leijiTargets.find(p => p.id === leijiResp.targetId) || null;
            }
        }

        if (!leijiTarget) return;

        // 5. 日志 + 技能事件
        e.log(`${e.getPlayerLogName(self)} 发动【雷击】，对${e.getPlayerLogName(leijiTarget)}进行判定`, 'skill', {
            playerId: self.id,
            skill: 'leiji',
            targetId: leijiTarget.id
        });
        e.emit('skill_activated', {
            playerId: self.id,
            skillId: 'leiji',
            targets: [leijiTarget.id],
            message: '雷击：进行判定',
            timestamp: Date.now()
        });

        // 6. 判定
        // 第 25 批修复（2026-07-09）：performJudge 第一个参数应是被判定者（leijiTarget）
        //   原代码传 self（雷击拥有者），导致日志显示"张角 进行【雷击】判定"，应为"张辽 进行"
        //   雷击规则：对目标进行判定，判定牌在目标判定区
        const leijiJudgeCard = { name: '雷击', key: 'leiji', toJSON() { return { name: '雷击', key: 'leiji' }; } };
        const judgeCard = await e.performJudge(leijiTarget, leijiJudgeCard);
        if (!judgeCard) {
            e.log('牌堆为空，【雷击】判定失败', 'system');
            return;
        }

        const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;

        // 7. 修复 P0 BUG：官方规则为"若为黑桃"（任意点数），不限制 2-9
        // 修复（2026-07-09）：
        //   - 黑桃时：dealDamageAsync 内部已输出 [damage] 伤害日志，此处不再重复输出
        //     （原日志在 dealDamageAsync 之后输出，导致死亡日志出现在伤害结论之前，时序错乱）
        //   - 非黑桃时：JudgeSystem.performJudge 已输出"【雷击】判定结果：未通过"，此处不再重复
        if (suitName === 'spade') {
            await e.dealDamageAsync(leijiTarget, self, 2, 'thunder');
        }
    }

    /**
     * 智能 AI 决策
     * @param {Player} self
     * @param {object} ctx
     * @param {object} env
     * @returns {{ activate: boolean, reason: string }}
     */
    aiShouldActivate(self, ctx, env) {
        const e = this.engine;
        const leijiTargets = e.players.filter(p => !p.isDead && p.id !== self.id);
        if (leijiTargets.length === 0) return { activate: false, reason: 'no_target' };
        // 有可作用目标 + 25% 概率黑桃判定 → 净收益正
        return { activate: true, reason: 'leiji_smart' };
    }

    /**
     * 判定生效判定钩子（第 25 批 2026-07-09）
     *
     * 雷击规则：判定结果为黑桃（任意点数）→ 生效（造成2点雷电伤害）
     * 注：P0 BUG 修复时已明确"任意点数"，不限制 2-9（那是闪电的规则）
     *
     * @param {object} judgeCard - 判定牌对象（含 key/name）
     * @param {object} resultCard - 判定结果牌
     * @returns {boolean|null} true=黑桃生效 / false=非黑桃未生效 / null=非雷击判定
     */
    checkJudgeEffectiveness(judgeCard, resultCard) {
        if (judgeCard?.key !== 'leiji') return null;
        return resultCard?.suit === 'spade';
    }
}
