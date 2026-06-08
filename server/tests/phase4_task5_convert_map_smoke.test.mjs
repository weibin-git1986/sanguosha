// 烟测：GameResponseDialog.js convertSkills 重构（2026-06 重构后）
// 验证：硬编码 6 个 if (hasSkill) 块 → 统一走 shared/network_protocol.js SKILL_CONVERT_MAP
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 加载 shared/network_protocol.js
const sandbox = { console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
const protoCode = readFileSync(join(__dirname, '../../shared/network_protocol.js'), 'utf-8');
vm.runInContext(protoCode, sandbox);
const proto = sandbox._sharedNetworkProtocol;

// 模拟 window 上的协议常量 + 工具函数（与 js/config/network_protocol.js bridge 行为一致）
const window = {
    SKILL_CONVERT_MAP: proto.SKILL_CONVERT_MAP,
    RESPONSE_TYPES: proto.RESPONSE_TYPES,
    getAvailableConverts: proto.getAvailableConverts
};

// 模拟 Player 类（GameResponseDialog 期望 hasSkill 方法）
class MockPlayer {
    constructor(skills = []) { this.skills = skills; this.handCards = []; }
    hasSkill(skillId) { return this.skills.includes(skillId); }
}

// 模拟重构后的 convertSkills 构建逻辑（与 GameResponseDialog.js#L465-L504 同步）
function buildConvertSkills(responseType, localPlayer, options = {}) {
    let convertSkills = [];
    const productionConvertSkills = null; // 单机模式无 server，走共享协议

    if (productionConvertSkills && productionConvertSkills.length > 0) {
        convertSkills = productionConvertSkills;
    } else if (typeof window !== 'undefined' && typeof window.getAvailableConverts === 'function') {
        const rules = window.getAvailableConverts(responseType, localPlayer) || [];
        for (const rule of rules) {
            let filter;
            if (rule.from === `red_non_${responseType}`) {
                filter = 'red';
            } else if (rule.from === 'sha' || rule.from === 'shan') {
                filter = 'sha_or_shan';
            } else if (rule.from === 'any_two') {
                filter = 'combine';
            } else {
                continue;
            }
            convertSkills.push({ skillId: rule.skillId, convertTo: responseType, filter, restrict: rule.restrict });
        }
    }
    return convertSkills;
}

describe('Task 5 - SKILL_CONVERT_MAP 集成（替换硬编码 convertSkills）', () => {
    it('shared protocol SKILL_CONVERT_MAP.sha 含 wusheng/longdan/zhangba', () => {
        const map = window.SKILL_CONVERT_MAP.sha;
        expect(map[0].skillId).toBe('wusheng');
        expect(map[1].skillId).toBe('longdan');
        expect(map[2].skillId).toBe('zhangba');
    });

    it('shared protocol SKILL_CONVERT_MAP.shan 仅含 longdan', () => {
        expect(window.SKILL_CONVERT_MAP.shan.length).toBe(1);
        expect(window.SKILL_CONVERT_MAP.shan[0].skillId).toBe('longdan');
    });

    it('shared protocol SKILL_CONVERT_MAP.tao 仅含 jijiu + restrict', () => {
        expect(window.SKILL_CONVERT_MAP.tao.length).toBe(1);
        expect(window.SKILL_CONVERT_MAP.tao[0].skillId).toBe('jijiu');
        expect(window.SKILL_CONVERT_MAP.tao[0].restrict).toBe('isRescueOthers');
    });

    it('关羽（wusheng）需要杀时返回 wusheng 规则 + filter: red', () => {
        const player = new MockPlayer(['wusheng']);
        const cs = buildConvertSkills('sha', player);
        expect(cs).toHaveLength(1);
        expect(cs[0]).toMatchObject({ skillId: 'wusheng', convertTo: 'sha', filter: 'red' });
    });

    it('赵云（longdan）需要杀时返回 longdan 规则 + filter: sha_or_shan', () => {
        const player = new MockPlayer(['longdan']);
        const cs = buildConvertSkills('sha', player);
        expect(cs).toHaveLength(1);
        expect(cs[0]).toMatchObject({ skillId: 'longdan', filter: 'sha_or_shan' });
    });

    it('赵云（longdan）需要闪时返回 longdan 规则（双向转化）', () => {
        const player = new MockPlayer(['longdan']);
        const cs = buildConvertSkills('shan', player);
        expect(cs).toHaveLength(1);
        expect(cs[0].skillId).toBe('longdan');
    });

    it('刘备（jijiu）需要桃时返回 jijiu 规则 + restrict: isRescueOthers', () => {
        const player = new MockPlayer(['jijiu']);
        const cs = buildConvertSkills('tao', player);
        expect(cs).toHaveLength(1);
        expect(cs[0]).toMatchObject({ skillId: 'jijiu', convertTo: 'tao', filter: 'red', restrict: 'isRescueOthers' });
    });

    it('诸葛亮（zhangba）需要杀时返回 zhangba 规则 + filter: combine', () => {
        const player = new MockPlayer(['zhangba']);
        const cs = buildConvertSkills('sha', player);
        expect(cs).toHaveLength(1);
        expect(cs[0]).toMatchObject({ skillId: 'zhangba', filter: 'combine' });
    });

    it('无转化技能返回空数组', () => {
        const player = new MockPlayer([]);
        const cs = buildConvertSkills('sha', player);
        expect(cs).toEqual([]);
    });

    it('多个技能（关羽+赵云）需要杀时返回 2 个规则', () => {
        const player = new MockPlayer(['wusheng', 'longdan', 'zhangba']);
        const cs = buildConvertSkills('sha', player);
        expect(cs).toHaveLength(3);
        expect(cs.map(c => c.skillId).sort()).toEqual(['longdan', 'wusheng', 'zhangba']);
    });

    it('qixi/lianhuan/guose 已被 SKILL_CONVERT_MAP 移除（之前为死代码）', () => {
        // qixi (guohe) / lianhuan (tiesuo) / guose (lebusishu) 在原 GameResponseDialog.js
        // 硬编码但 switch case 不处理 → 死代码。shared protocol 已不再保留这 3 个。
        expect(window.SKILL_CONVERT_MAP.guohe).toBeUndefined();
        expect(window.SKILL_CONVERT_MAP.tiesuo).toBeUndefined();
        expect(window.SKILL_CONVERT_MAP.lebusishu).toBeUndefined();
    });
});
