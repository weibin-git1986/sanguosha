import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function loadSharedData(relativePath, dataKey) {
    const filePath = join(__dirname, relativePath);
    const content = readFileSync(filePath, 'utf-8');
    const sandbox = {};
    const fn = new Function('window', 'globalThis', content);
    fn(sandbox, sandbox);
    return sandbox[dataKey] || sandbox;
}

const sharedSkills = loadSharedData('../../../shared/skills.js', '_sharedSkillsData');
const sharedHeroes = loadSharedData('../../../shared/heroes.js', '_sharedHeroesData');
const sharedActionConcepts = loadSharedData('../../../shared/action_concepts.js', '_sharedActionConceptsData');

const SKILL_DATABASE = sharedSkills.SKILL_DATABASE;
const SharedHeroData = sharedHeroes.HERO_DATABASE;
const ACTION_CONCEPTS = sharedActionConcepts.ACTION_CONCEPTS;
const ACTION_CONCEPT_CATEGORIES = sharedActionConcepts.ACTION_CONCEPT_CATEGORIES;

function buildServerHeroes() {
    const HERO_DATABASE = {};
    for (const [heroId, hero] of Object.entries(SharedHeroData)) {
        HERO_DATABASE[heroId] = {
            id: hero.id,
            name: hero.name,
            faction: hero.faction,
            gender: hero.gender,
            hp: hero.hp,
            skills: hero.skillIds.map(skillId => {
                const skillData = SKILL_DATABASE[skillId];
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
    return HERO_DATABASE;
}

export const HERO_DATABASE = buildServerHeroes();
export { ACTION_CONCEPTS, ACTION_CONCEPT_CATEGORIES, SKILL_DATABASE };
