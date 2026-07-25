const SharedHeroData = window.SharedHeroes.HERO_DATABASE;

function buildClientHeroes() {
    const heroes = {};
    for (const [heroId, hero] of Object.entries(SharedHeroData)) {
        heroes[heroId] = {
            id: hero.id,
            name: hero.name,
            faction: hero.faction,
            gender: hero.gender,
            hp: hero.hp,
            avatar: hero.avatar,
            skills: hero.skillIds.map(skillId => {
                const skillData = window.SharedSkills.SKILL_DATABASE[skillId];
                if (!skillData) {
                    console.warn(`Hero ${heroId} references unknown skill: ${skillId}`);
                    return null;
                }
                return {
                    id: skillData.id,
                    name: skillData.name,
                    description: skillData.description,
                    trigger: skillData.trigger,
                    type: skillData.type,
                    isLordSkill: skillData.isLordSkill || false,
                    limit: skillData.limit || skillData.maxUses || null,
                    revealBehavior: skillData.revealBehavior || 'prompt',
                    // 转化牌技能主动发动相关字段（仅转化牌技能有值，其他技能为默认值）
                    // 用途：GameUI 据此显示"发动"按钮；Game.continueActivateSkill 据此路由到 activateConvertSkill
                    activatable: skillData.activatable || false,
                    isConvert: skillData.isConvert || false,
                    convertTo: skillData.convertTo || null,
                    convertFilter: skillData.convertFilter || null,
                    convertSourceLabel: skillData.convertSourceLabel || null,
                    convertRecastable: skillData.convertRecastable || false,
                    // 2026-07-24 新增：锁定技可主动亮将标记（如马术）
                    manualReveal: skillData.manualReveal || false
                };
            }).filter(s => s !== null)
        };
    }
    return heroes;
}

const HERO_DATABASE = buildClientHeroes();
