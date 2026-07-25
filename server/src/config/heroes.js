import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import vm from 'vm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 允许加载的白名单路径前缀（防止任意文件读取）
const ALLOWED_PATH_PREFIXES = [
    join(__dirname, '../../../shared/').replace(/\\/g, '/')
];

/**
 * 安全地加载共享数据文件。
 * 使用 vm.runInNewContext 在隔离的上下文中执行 JavaScript，
 * 避免 new Function 直接访问宿主页闭包造成的代码注入风险。
 * 同时限定只能加载白名单路径下的文件。
 */
function loadSharedData(relativePath, dataKey) {
    const filePath = join(__dirname, relativePath);
    const normalizedPath = filePath.replace(/\\/g, '/');

    if (!ALLOWED_PATH_PREFIXES.some(prefix => normalizedPath.startsWith(prefix))) {
        throw new Error(`[安全] 不允许加载路径: ${relativePath}`);
    }

    const content = readFileSync(filePath, 'utf-8');
    const sandbox = Object.create(null);
    const context = vm.createContext(sandbox);
    vm.runInContext(content, context, {
        filename: filePath,
        timeout: 1000,
        displayErrors: true
    });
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
                    revealBehavior: skillData.revealBehavior || 'prompt',
                    // 转化牌技能主动发动相关字段（与客户端 js/config/heroes.js 同步）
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
    return HERO_DATABASE;
}

export const HERO_DATABASE = buildServerHeroes();
export { ACTION_CONCEPTS, ACTION_CONCEPT_CATEGORIES, SKILL_DATABASE };
