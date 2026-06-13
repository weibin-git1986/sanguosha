import { TIMEOUT_CONFIG } from '../config/timeout_config.js';
import { SKILL_DATABASE } from '../config/heroes.js';
import { t } from '../i18n.js';

/**
 * 第 27 批 P3.3 助手下放（2026-06-13）：
 * - 删除 6 个助手方法，全部下放到 GameEngine（统一入口）：
 *   - 2 个 discardEquip 重复定义（死代码，GameEngine 版本更完整）
 *   - requestCard（死代码，0 调用）
 *   - askSkillUse（60 调用，下放）
 *   - askAndPick（10 调用，下放）
 *   - requestPlayerChoice（2 调用，下放）
 * - 调用方 e.skillExecutor.xxx 改为 e.xxx（Step B 处理）
 * - 测试 mock 同步修改（Step C 处理）
 *
 * 历史变更：
 * - 第 24 批 P1+P2 合并（2026-06-13）— zhangba 完全迁出
 *   - 8 个装备技能全部迁移到 SkillRegistry（新类）
 *   - 1 个主动装备技能（zhangba）— ZhangbaSkill.onActivateSkill
 *   - 7 个被动装备技能（zhuge/baiyin/horse/tengjia/bagua/fangtian/zhuque）— 对应 EquipmentSkill 子类
 *   - registerDefaultHandlers / registerHandler / executeSkill / skillHandlers 全部删除
 * - P3 阶段 3.1 死代码清理：
 *   findResponseCard / hasHandler / checkSkillTrigger / TRIGGER_ALIASES / registerModifier
 * - P2 简化删除 stub 装备技能：
 *   executeJiuchi / executeKeji / executeShuangxiong
 * - P1+P2 合并删除 executeZhangba：迁移到 ZhangbaSkill.js
 *
 * 当前文件结构（精简后）：
 * - constructor(gameEngine)
 * - getActiveSkills — P3 阶段 3.5 整合到 SkillRegistry
 * - getConvertSkills — P3 阶段 3.5 整合到 SkillRegistry
 * - SkillEffectHandler 类 — P3 阶段 3.6 处理
 *
 * 最终目标（P3 阶段 3.8）：彻底删除本文件
 */
export class SkillExecutor {
    constructor(gameEngine) {
        this.gameEngine = gameEngine;
    }

    // ==================== 静态方法与查询 ====================

    getActiveSkills(player) {
        const activeSkills = [];

        for (const skill of player.skills) {
            const skillId = typeof skill === 'string' ? skill : (skill.id || skill.name);

            // 从技能数据获取 trigger 与 type
            const skillData = SKILL_DATABASE[skillId];
            if (!skillData) continue;

            // phaseUse trigger 或 active 类型的技能即为主动技
            if (skillData.trigger === 'phaseUse' || skillData.type === 'active') {
                activeSkills.push({
                    id: skillId,
                    name: skillData.name || skillId,
                    type: skillData.type || 'active'
                });
            }
        }

        return activeSkills;
    }

    getConvertSkills(player) {
        const converts = [];
        const convertMap = {
            'wusheng': { convertTo: 'sha', filter: 'red' },
            'longdan': { convertTo: 'sha_or_shan', filter: 'all' },
            'qixi': { convertTo: 'guohe', filter: 'black' },
            'guose': { convertTo: 'lebusishu', filter: 'diamond' },
            'lianhuan': { convertTo: 'tiesuo', filter: 'club' },
            'luanji': { convertTo: 'wanjian', filter: 'same_suit_pair' },
            'zhangba': { convertTo: 'sha', filter: 'any_two' },
            'tianyi': { convertTo: 'sha', filter: 'pin', extraTarget: true },
            'xiaoji': { convertTo: 'draw', filter: 'equip' },
            'jieyin': { convertTo: 'heal', filter: 'pair' },
            'dingpin': { convertTo: 'judge', filter: 'any' },
            'niepan': { convertTo: 'revive', filter: 'limited' },
            'luanwu': { convertTo: 'aoe', filter: 'limited' },
            'fencheng': { convertTo: 'aoe', filter: 'limited' },
            'jijiu': { convertTo: 'tao', filter: 'red' },
            'leiji': { convertTo: 'damage', filter: 'sha' },
            'qicai': { convertTo: 'nocardlimit', filter: 'trick' }
        };

        for (const skill of player.skills) {
            const skillId = typeof skill === 'string' ? skill : (skill.id || skill.name);
            if (convertMap[skillId]) {
                converts.push({ skillId, ...convertMap[skillId] });
            }
        }

        return converts;
    }
}

export class SkillEffectHandler {
    constructor(gameEngine) {
        this.gameEngine = gameEngine;
        this.effectModifiers = new Map();
    }

    modifyDamage(source, target, baseDamage, damageType) {
        let modifiedDamage = baseDamage;

        const luoyiActive = this.gameEngine.luoyiPlayers.has(source.id);
        if (luoyiActive) {
            modifiedDamage += 1;
        }

        const modifiers = [];
        for (const [skillId, modifier] of this.effectModifiers) {
            const result = modifier(source, target, modifiedDamage, damageType);
            if (result.modified) {
                modifiedDamage = result.damage;
                modifiers.push(skillId);
            }
        }

        return {
            damage: modifiedDamage,
            modifiers
        };
    }

    canUseSkill(skillId, player) {
        const limitCheck = this.gameEngine.checkSkillLimit(skillId, player.id);
        if (!limitCheck.allowed) return false;

        switch (skillId) {
            case 'tuxi':
                return this.gameEngine.getAlivePlayers().filter(p => p.id !== player.id && p.handCards.length > 0).length > 0;
            case 'luoyi':
                return player.handCards.length > 0;
            case 'guanxing':
                return this.gameEngine.getAlivePlayers().length >= 2;
            case 'qingnang':
                return this.gameEngine.getAlivePlayers().some(p => p.hp < p.maxHp);
            case 'kurou':
                return player.hp > 1;
            case 'rende':
                return player.handCards.length > 0;
            case 'zhiheng':
                return player.handCards.length > 0;
            case 'jieyin':
                return player.handCards.length >= 2 && this.gameEngine.getAlivePlayers().some(p => p.id !== player.id && p.hp < p.maxHp && p.gender === 'male');
            case 'niepan':
                return player.hp <= 0;
            case 'dingpin':
                return player.handCards.length > 0 && this.gameEngine.getAlivePlayers().some(p => p.hp < p.maxHp);
            case 'fencheng':
                return true;
            case 'luanwu':
                return true;
            case 'tianyi':
                return player.handCards.length > 0;
            case 'jijiu':
                return player.handCards.some(c => c.isRed || c.suit?.color === 'red' || c.color === 'red');
            case 'leiji':
                return player.handCards.some(c => c.key === 'sha' || c.key === 'huosha' || c.key === 'leisha');
            case 'jiushi':
                return !player.flipped && !this.gameEngine.jiuUsedPlayers.get(player.id);
            default:
                return true;
        }
    }
}
