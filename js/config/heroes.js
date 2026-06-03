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
                    revealBehavior: skillData.revealBehavior || 'prompt'
                };
            }).filter(s => s !== null)
        };
    }
    return heroes;
}

const HERO_DATABASE = buildClientHeroes();
