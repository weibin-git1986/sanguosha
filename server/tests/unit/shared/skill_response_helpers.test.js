/**
 * skill_response_helpers.test.js
 *
 * P42 架构改造：为 shared/skill_response_helpers.js 提供单元测试
 * - isYesNoSkillResponseType: 客户端 yesNo 弹窗逻辑数据驱动判断
 * - getSkillIdByName: 客户端/服务端 skillId 查找（替代硬编码 nameToId）
 *
 * 关键验证点：
 * 1. 主动技（type='active'）+ 不需要选目标（needTarget !== true）= yesNo
 * 2. 需要选目标（needTarget=true）= 不是 yesNo
 * 3. 子选择型（xxx_select/xxx_target/xxx_choice）+ 装备/锦囊类 在黑名单中
 * 4. SKILL_DATABASE 中不存在的 = 不是 yesNo
 * 5. getSkillIdByName 支持 id 精确匹配 + 中文名匹配
 */

import { describe, it, expect } from 'vitest';
import {
    YESNO_BLACKLIST,
    isYesNoSkillResponseType,
    getSkillIdByName
} from '../../../../shared/skill_response_helpers.js';

// ==================== 测试夹具：模拟 SKILL_DATABASE 子集 ====================
const MOCK_DB = {
    // 主动技 + needTarget=false（yesNo 弹窗）
    kurou: { id: 'kurou', name: '苦肉', type: 'active', needTarget: false },
    zhiheng: { id: 'zhiheng', name: '制衡', type: 'active', needTarget: false },
    jianxiong: { id: 'jianxiong', name: '奸雄', type: 'active', needTarget: false },
    wusheng: { id: 'wusheng', name: '武圣', type: 'active', needTarget: false },
    longdan: { id: 'longdan', name: '龙胆', type: 'active', needTarget: false },
    guose: { id: 'guose', name: '国色', type: 'active', needTarget: false },
    qixi: { id: 'qixi', name: '奇袭', type: 'active', needTarget: false },
    qingnang: { id: 'qingnang', name: '青囊', type: 'active', needTarget: false },
    lianhuan: { id: 'lianhuan', name: '连环', type: 'active', needTarget: false },
    lijian: { id: 'lijian', name: '离间', type: 'active', needTarget: false },
    jieyin: { id: 'jieyin', name: '结姻', type: 'active', needTarget: false },
    rende: { id: 'rende', name: '仁德', type: 'active', needTarget: false },
    tianyi: { id: 'tianyi', name: '天义', type: 'active', needTarget: false },
    qianxi: { id: 'qianxi', name: '潜袭', type: 'active', needTarget: false },
    xiaoji: { id: 'xiaoji', name: '枭姬', type: 'active', needTarget: false },
    mengjin: { id: 'mengjin', name: '猛进', type: 'active', needTarget: false },
    fanjian: { id: 'fanjian', name: '反间', type: 'active', needTarget: false },
    luanji: { id: 'luanji', name: '乱击', type: 'active', needTarget: false },
    jueding: { id: 'jueding', name: '绝决', type: 'active', needTarget: false },
    // 主动技 + needTarget=true（不是 yesNo）
    tuxi: { id: 'tuxi', name: '突袭', type: 'active', needTarget: true },
    jieyin_needtgt: { id: 'jieyin_needtgt', name: '结姻需目标', type: 'active', needTarget: true },
    // 锁定技/被动技（不是 yesNo）
    paoxiao: { id: 'paoxiao', name: '咆哮', type: 'locked', needTarget: false },
    mashu: { id: 'mashu', name: '马术', type: 'locked', needTarget: false },
    hujia: { id: 'hujia', name: '护驾', type: 'locked', needTarget: false },
    // 子选择型（黑名单中）
    // 注：黑名单检查不依赖 DB，单独测试
};

describe('P42 skill_response_helpers', () => {
    describe('YESNO_BLACKLIST', () => {
        it('应包含子选择型（xxx_select/xxx_target/xxx_choice）', () => {
            expect(YESNO_BLACKLIST.has('zhiheng_selectCards')).toBe(true);
            expect(YESNO_BLACKLIST.has('tianyi_target')).toBe(true);
            expect(YESNO_BLACKLIST.has('ganglie_choice')).toBe(true);
            expect(YESNO_BLACKLIST.has('rende_selectTarget')).toBe(true);
            expect(YESNO_BLACKLIST.has('rende_selectCards')).toBe(true);
            expect(YESNO_BLACKLIST.has('fanjian_selectTarget')).toBe(true);
            expect(YESNO_BLACKLIST.has('qingnang_selectCard')).toBe(true);
            expect(YESNO_BLACKLIST.has('qingnang_selectTarget')).toBe(true);
        });

        it('应包含装备/锦囊类', () => {
            expect(YESNO_BLACKLIST.has('bagua')).toBe(true);
            expect(YESNO_BLACKLIST.has('cixiong')).toBe(true);
            expect(YESNO_BLACKLIST.has('zhuque_convert')).toBe(true);
            // lianhuan 在 P42c 修复中已从黑名单移除（它是主动技，type=active && needTarget=false）
            // lianhuan_selectCard / lianhuan_selectAction / lianhuan_selectTargets 仍在黑名单（子选择型）
            expect(YESNO_BLACKLIST.has('lianhuan_selectCard')).toBe(true);
            expect(YESNO_BLACKLIST.has('lianhuan_selectAction')).toBe(true);
            expect(YESNO_BLACKLIST.has('lianhuan_selectTargets')).toBe(true);
            expect(YESNO_BLACKLIST.has('guohe_select')).toBe(true);
            expect(YESNO_BLACKLIST.has('shunshou_select')).toBe(true);
        });

        it('应包含基础卡牌', () => {
            expect(YESNO_BLACKLIST.has('sha')).toBe(true);
            expect(YESNO_BLACKLIST.has('shan')).toBe(true);
            expect(YESNO_BLACKLIST.has('tao')).toBe(true);
            expect(YESNO_BLACKLIST.has('wuxie')).toBe(true);
        });

        it('应包含响应时打出类（hujia_shan/jijiang_sha）', () => {
            expect(YESNO_BLACKLIST.has('hujia_shan')).toBe(true);
            expect(YESNO_BLACKLIST.has('jijiang_sha')).toBe(true);
        });
    });

    describe('isYesNoSkillResponseType', () => {
        describe('主动技 + 不需要目标 → 是 yesNo', () => {
            const yesNoSkills = ['kurou', 'zhiheng', 'jianxiong', 'wusheng', 'longdan',
                'guose', 'qixi', 'qingnang', 'lianhuan', 'lijian', 'jieyin', 'rende',
                'tianyi', 'qianxi', 'xiaoji', 'mengjin', 'fanjian', 'luanji', 'jueding'];

            it.each(yesNoSkills)('%s 应当是 yesNo', (skillId) => {
                expect(isYesNoSkillResponseType(skillId, MOCK_DB)).toBe(true);
            });
        });

        describe('主动技 + 需要目标 → 不是 yesNo', () => {
            it('tuxi（突袭，需要选2个目标）不是 yesNo', () => {
                expect(isYesNoSkillResponseType('tuxi', MOCK_DB)).toBe(false);
            });

            it('jieyin_needtgt（需要目标）不是 yesNo', () => {
                expect(isYesNoSkillResponseType('jieyin_needtgt', MOCK_DB)).toBe(false);
            });
        });

        describe('锁定/被动技 → 不是 yesNo', () => {
            it('paoxiao（咆哮，锁定技）不是 yesNo', () => {
                expect(isYesNoSkillResponseType('paoxiao', MOCK_DB)).toBe(false);
            });

            it('mashu（马术，锁定技）不是 yesNo', () => {
                expect(isYesNoSkillResponseType('mashu', MOCK_DB)).toBe(false);
            });
        });

        describe('黑名单 → 不是 yesNo（即使 DB 中是主动技也不影响）', () => {
            it('bagua 在黑名单中 → false', () => {
                expect(isYesNoSkillResponseType('bagua', MOCK_DB)).toBe(false);
            });

            it('cixiong 在黑名单中 → false', () => {
                expect(isYesNoSkillResponseType('cixiong', MOCK_DB)).toBe(false);
            });

            it('zhiheng_selectCards 在黑名单中 → false（即使 DB 无记录）', () => {
                expect(isYesNoSkillResponseType('zhiheng_selectCards', MOCK_DB)).toBe(false);
            });
        });

        describe('DB 中不存在 → 不是 yesNo', () => {
            it('不存在的 skillId → false', () => {
                expect(isYesNoSkillResponseType('nonexistent_skill_xyz', MOCK_DB)).toBe(false);
            });

            it('空字符串 → false', () => {
                expect(isYesNoSkillResponseType('', MOCK_DB)).toBe(false);
            });

            it('null → false', () => {
                expect(isYesNoSkillResponseType(null, MOCK_DB)).toBe(false);
            });

            it('undefined → false', () => {
                expect(isYesNoSkillResponseType(undefined, MOCK_DB)).toBe(false);
            });

            it('非字符串 → false', () => {
                expect(isYesNoSkillResponseType(123, MOCK_DB)).toBe(false);
                expect(isYesNoSkillResponseType({}, MOCK_DB)).toBe(false);
                expect(isYesNoSkillResponseType([], MOCK_DB)).toBe(false);
            });
        });

        describe('DB 为空/未传入 → 走兜底', () => {
            it('空 DB + 不在黑名单 → false（无元数据可判断）', () => {
                expect(isYesNoSkillResponseType('kurou', {})).toBe(false);
            });

            it('空 DB + 在黑名单 → false', () => {
                expect(isYesNoSkillResponseType('bagua', {})).toBe(false);
            });

            it('不传 DB（依赖 window.SharedSkills） → 不抛异常', () => {
                // 在 Node 环境 window 不存在,应安全返回 false
                expect(() => isYesNoSkillResponseType('kurou')).not.toThrow();
                expect(isYesNoSkillResponseType('kurou')).toBe(false);
            });
        });
    });

    describe('getSkillIdByName', () => {
        it('应通过 id 精确匹配（小写拼音）', () => {
            expect(getSkillIdByName('kurou', MOCK_DB)).toBe('kurou');
            expect(getSkillIdByName('zhiheng', MOCK_DB)).toBe('zhiheng');
            expect(getSkillIdByName('jianxiong', MOCK_DB)).toBe('jianxiong');
        });

        it('应通过中文名匹配', () => {
            expect(getSkillIdByName('苦肉', MOCK_DB)).toBe('kurou');
            expect(getSkillIdByName('制衡', MOCK_DB)).toBe('zhiheng');
            expect(getSkillIdByName('奸雄', MOCK_DB)).toBe('jianxiong');
            expect(getSkillIdByName('武圣', MOCK_DB)).toBe('wusheng');
            expect(getSkillIdByName('龙胆', MOCK_DB)).toBe('longdan');
        });

        it('id 优先于中文名匹配（如果两者都存在）', () => {
            const dbWithBoth = {
                kurou: { id: 'kurou', name: '苦肉' }
            };
            expect(getSkillIdByName('kurou', dbWithBoth)).toBe('kurou');
            expect(getSkillIdByName('苦肉', dbWithBoth)).toBe('kurou');
        });

        describe('找不到 → null', () => {
            it('DB 中不存在的 id → null', () => {
                expect(getSkillIdByName('nonexistent', MOCK_DB)).toBe(null);
            });

            it('DB 中不存在的 name → null', () => {
                expect(getSkillIdByName('不存在的技能', MOCK_DB)).toBe(null);
            });

            it('空字符串 → null', () => {
                expect(getSkillIdByName('', MOCK_DB)).toBe(null);
            });

            it('null → null', () => {
                expect(getSkillIdByName(null, MOCK_DB)).toBe(null);
            });

            it('undefined → null', () => {
                expect(getSkillIdByName(undefined, MOCK_DB)).toBe(null);
            });

            it('非字符串 → null', () => {
                expect(getSkillIdByName(123, MOCK_DB)).toBe(null);
                expect(getSkillIdByName({}, MOCK_DB)).toBe(null);
            });
        });

        describe('空 DB 兜底', () => {
            it('空 DB → null', () => {
                expect(getSkillIdByName('苦肉', {})).toBe(null);
            });

            it('不传 DB（依赖 window.SharedSkills） → 不抛异常', () => {
                expect(() => getSkillIdByName('苦肉')).not.toThrow();
                expect(getSkillIdByName('苦肉')).toBe(null);
            });
        });
    });

    describe('集成：isYesNoSkillResponseType + getSkillIdByName', () => {
        it('应能通过中文名查到 id 并判断 yesNo', () => {
            const skillName = '苦肉';
            const skillId = getSkillIdByName(skillName, MOCK_DB);
            expect(skillId).toBe('kurou');
            expect(isYesNoSkillResponseType(skillId, MOCK_DB)).toBe(true);
        });

        it('应能通过中文名查到 id 并判断不是 yesNo（needTarget=true）', () => {
            const skillName = '突袭';
            const skillId = getSkillIdByName(skillName, MOCK_DB);
            expect(skillId).toBe('tuxi');
            expect(isYesNoSkillResponseType(skillId, MOCK_DB)).toBe(false);
        });
    });
});
