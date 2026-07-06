/**
 * 无懈可击决策场景测试
 *
 * 覆盖 4 个经典场景，验证 AIBrain.shouldUseWuxie 的决策逻辑：
 *   场景 5：无懈针对延时锦囊（阵营判断）
 *   场景 6：无懈针对 AOE 多目标留存（阈值机制 + 危险血量）
 *   场景 7：反无懈场景（链式反无懈 + originalContext）
 *   场景 8：无懈留存优先级（多机会阈值 + 当前收益纳入总池）
 *
 * 设计原则：
 *   - 严格对齐官方规则（身份场敌友关系、无懈可结算时机）
 *   - mock SkillRegistry.evaluateCardImpactForTarget 返回预设影响值
 *   - 直接测试 AIBrain.shouldUseWuxie 决策入口
 */
import { describe, it, expect } from 'vitest';
import { AIBrain } from '../../src/services/AIBrain.js';

function makeCard({ key, name, id }) {
    return {
        key, name,
        id: id || `${key}_${Math.random().toString(36).slice(2)}`,
        type: 'trick',
        toJSON() { return { key, name, id: this.id, type: 'trick' }; }
    };
}

function makePlayer({ id, name, role, team, hp = 4, handCards = [], judgeCards = [] }) {
    return {
        id, name, role, team, hp,
        handCards, judgeCards,
        isDead: false,
        markers: {}
    };
}

/**
 * 构造 mock SkillRegistry
 * 仅实现 evaluateCardImpactForTarget，返回预设影响值
 * @param {Object} impactMap - { 'cardKey:targetId' => 影响值（带符号，>0 受益/<0 受损） }
 */
function makeMockRegistry(impactMap = {}) {
    return {
        evaluateCardImpactForTarget: (cardKeyOrCard, target) => {
            if (!target) return 0;
            const cardKey = typeof cardKeyOrCard === 'string'
                ? cardKeyOrCard
                : cardKeyOrCard?.key;
            return impactMap[`${cardKey}:${target.id}`] ?? 0;
        }
    };
}

function makeMockEngine({ players, gameMode = 'identity', registry }) {
    return {
        players,
        gameMode,
        skillRegistry: registry,
        getGameState: () => ({})
    };
}

describe('无懈可击决策场景', () => {

    // ============================================================
    // 场景 5：无懈针对延时锦囊（阵营判断）
    // ============================================================
    // 官方规则：乐不思蜀是延时锦囊，使用时（放置到判定区）可被无懈抵消
    // 敌方对友方使用乐不思蜀 → 我方应阻止
    // ============================================================
    describe('场景 5：敌方对友方使用乐不思蜀 → 应使用无懈', () => {
        it('刘备(主公)应使用无懈阻止张飞(反贼)对关羽(忠臣)的乐不思蜀', () => {
            const wuxie = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            const liubei = makePlayer({ id: 'liubei', name: '刘备', role: 'lord', hp: 4, handCards: [wuxie] });
            const guanyu = makePlayer({ id: 'guanyu', name: '关羽', role: 'loyalist', hp: 4, judgeCards: [] });
            const zhangfei = makePlayer({ id: 'zhangfei', name: '张飞', role: 'rebel', hp: 4 });

            // 乐不思蜀对关羽是 debuff（跳过出牌阶段）→ 影响值 -1.5
            const registry = makeMockRegistry({ 'lebusishu:guanyu': -1.5 });
            const engine = makeMockEngine({ players: [liubei, guanyu, zhangfei], registry });
            const aiBrain = new AIBrain(engine);

            const result = aiBrain.shouldUseWuxie(liubei, {
                source: zhangfei,
                target: guanyu,
                cardKey: 'lebusishu',
                card: { key: 'lebusishu', name: '乐不思蜀' }
            });

            // 期望：使用无懈（友方受损 + 无其他高价值机会需保留）
            expect(result).toBe(true);
        });

        it('反向验证：友方对敌方使用乐不思蜀 → 不应阻止（敌方受益于被阻止）', () => {
            const wuxie = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            const liubei = makePlayer({ id: 'liubei', name: '刘备', role: 'lord', hp: 4, handCards: [wuxie] });
            const caocao = makePlayer({ id: 'caocao', name: '曹操', role: 'rebel', hp: 4, judgeCards: [] });
            const guanyu = makePlayer({ id: 'guanyu', name: '关羽', role: 'loyalist', hp: 4 });

            // 关羽(友方)对曹操(敌方)用乐不思蜀，曹操判定区将放入乐不思蜀
            // 乐不思蜀对曹操是 debuff → 影响值 -1.5
            // 刘备视角：target=曹操(敌方)，value<0 → 敌方受损 → 不应阻止（阻止=帮敌方）
            const registry = makeMockRegistry({ 'lebusishu:caocao': -1.5 });
            const engine = makeMockEngine({ players: [liubei, caocao, guanyu], registry });
            const aiBrain = new AIBrain(engine);

            const result = aiBrain.shouldUseWuxie(liubei, {
                source: guanyu,      // 友方关羽使用
                target: caocao,      // 目标是敌方曹操
                cardKey: 'lebusishu',
                card: { key: 'lebusishu', name: '乐不思蜀' }
            });

            // 期望：不使用无懈（敌方受损，不应阻止）
            expect(result).toBe(false);
        });
    });

    // ============================================================
    // 场景 6：无懈针对 AOE 多目标留存（阈值机制 + 危险血量）
    // ============================================================
    // 官方规则：南蛮入侵逐目标结算，每个目标可单独被无懈
    // AI 应识别"自己最危险"并留存无懈给自己，而非为血多的队友消耗
    // ============================================================
    describe('场景 6：AOE 多目标 → 留存无懈给最危险的目标', () => {
        const setup = () => {
            const wuxie = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            // 刘备 hp=2（危险血量），关羽/张飞 hp=4
            const liubei = makePlayer({ id: 'liubei', name: '刘备', role: 'lord', hp: 2, handCards: [wuxie] });
            const guanyu = makePlayer({ id: 'guanyu', name: '关羽', role: 'loyalist', hp: 4 });
            const zhangfei = makePlayer({ id: 'zhangfei', name: '张飞', role: 'loyalist', hp: 4 });
            const caocao = makePlayer({ id: 'caocao', name: '曹操', role: 'rebel', hp: 4 });

            // 南蛮入侵影响值（target 视角，带符号）：
            // 关羽 -1.5（普通损失），张飞 -1.5，刘备 -2.25（hp=2 危险倍率 ×1.5）
            const registry = makeMockRegistry({
                'nanman:guanyu': -1.5,
                'nanman:zhangfei': -1.5,
                'nanman:liubei': -2.25
            });
            const engine = makeMockEngine({ players: [liubei, guanyu, zhangfei, caocao], registry });
            const aiBrain = new AIBrain(engine);
            // 目标顺序：关羽 → 张飞 → 刘备
            const futureTargets = [guanyu, zhangfei, liubei];
            return { aiBrain, liubei, guanyu, zhangfei, liubei, caocao, futureTargets };
        };

        it('index=0（关羽 hp=4）→ 不使用无懈（保留给刘备 hp=2）', () => {
            const { aiBrain, liubei, guanyu, caocao, futureTargets } = setup();
            const result = aiBrain.shouldUseWuxie(liubei, {
                source: caocao,
                cardKey: 'nanman',
                card: { key: 'nanman', name: '南蛮入侵' },
                target: guanyu,
                futureTargets,
                index: 0,
                total: 3
            });
            // 关羽阻止收益=1.5，但刘备(未来)阻止收益=2.25 更高 → 保留
            expect(result).toBe(false);
        });

        it('index=1（张飞 hp=4）→ 不使用无懈（仍保留给刘备 hp=2）', () => {
            const { aiBrain, liubei, zhangfei, caocao, futureTargets } = setup();
            const result = aiBrain.shouldUseWuxie(liubei, {
                source: caocao,
                cardKey: 'nanman',
                card: { key: 'nanman', name: '南蛮入侵' },
                target: zhangfei,
                futureTargets,
                index: 1,
                total: 3
            });
            // 张飞阻止收益=1.5，刘备(未来)阻止收益=2.25 更高 → 保留
            expect(result).toBe(false);
        });

        it('index=2（刘备 hp=2 最危险）→ 使用无懈（最后机会，自己最危险）', () => {
            const { aiBrain, liubei, caocao, futureTargets } = setup();
            const result = aiBrain.shouldUseWuxie(liubei, {
                source: caocao,
                cardKey: 'nanman',
                card: { key: 'nanman', name: '南蛮入侵' },
                target: liubei,
                futureTargets,
                index: 2,
                total: 3
            });
            // 刘备阻止收益=2.25，无未来机会 → threshold=0 → 使用
            expect(result).toBe(true);
        });
    });

    // ============================================================
    // 场景 7：反无懈场景（链式反无懈 + originalContext）
    // ============================================================
    // 官方规则：无懈可击可被另一张无懈抵消（链式反无懈）
    // 友方锦囊被敌方无懈 → 我方应反无懈让原锦囊生效
    // ============================================================
    describe('场景 7：敌方无懈抵消友方锦囊 → 应反无懈', () => {
        it('关羽(忠臣)用无中生有，曹操(反贼)出无懈，刘备(主公)应反无懈', () => {
            const wuxie = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            const liubei = makePlayer({ id: 'liubei', name: '刘备', role: 'lord', hp: 4, handCards: [wuxie] });
            const guanyu = makePlayer({ id: 'guanyu', name: '关羽', role: 'loyalist', hp: 4 });
            const caocao = makePlayer({ id: 'caocao', name: '曹操', role: 'rebel', hp: 4 });

            // 无中生有对关羽是 buff（摸2张）→ 影响值 +1.5
            const registry = makeMockRegistry({ 'wuzhong:guanyu': 1.5 });
            const engine = makeMockEngine({ players: [liubei, guanyu, caocao], registry });
            const aiBrain = new AIBrain(engine);

            const result = aiBrain.shouldUseWuxie(liubei, {
                source: caocao,             // 出无懈的是曹操（敌方）
                cardName: '无懈可击',
                cardKey: 'wuxie',
                target: null,               // 反无懈场景 target 为 null
                originalContext: {
                    source: guanyu,         // 原锦囊使用者
                    target: guanyu,         // 原锦囊目标（无中生有目标=使用者自己）
                    cardKey: 'wuzhong',
                    cardName: '无中生有'
                }
            });

            // 期望：使用反无懈（友方关羽受益于无中生有，希望原锦囊生效）
            expect(result).toBe(true);
        });

        it('反向验证：敌方锦囊被友方无懈抵消 → 不应反无懈', () => {
            const wuxie = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            const liubei = makePlayer({ id: 'liubei', name: '刘备', role: 'lord', hp: 4, handCards: [wuxie] });
            const caocao = makePlayer({ id: 'caocao', name: '曹操', role: 'rebel', hp: 4 });
            const guanyu = makePlayer({ id: 'guanyu', name: '关羽', role: 'loyalist', hp: 4 });

            // 曹操(敌方)用顺手牵羊，关羽(友方)出无懈抵消
            // 刘备视角：原锦囊对曹操是 buff（获得牌）→ origValue>0
            // 但 origTarget=曹操(敌方)，origIsAlly=false
            // wantOrigActive = (!origIsAlly && origValue<0) → false（敌方受益不应让生效）
            // → 不应反无懈
            const registry = makeMockRegistry({ 'shunshou:caocao': 1.2 });
            const engine = makeMockEngine({ players: [liubei, caocao, guanyu], registry });
            const aiBrain = new AIBrain(engine);

            const result = aiBrain.shouldUseWuxie(liubei, {
                source: guanyu,             // 出无懈的是关羽（友方）
                cardName: '无懈可击',
                cardKey: 'wuxie',
                target: null,
                originalContext: {
                    source: caocao,         // 原锦囊使用者（敌方）
                    target: caocao,         // 原锦囊目标（敌方曹操，顺手牵羊目标=敌方自己拿牌）
                    cardKey: 'shunshou',
                    cardName: '顺手牵羊'
                }
            });

            // 期望：不使用反无懈（原锦囊对敌方是 buff，不应让生效）
            expect(result).toBe(false);
        });
    });

    // ============================================================
    // 场景 8：无懈留存优先级（多机会阈值 + 当前收益纳入总池）
    // ============================================================
    // 官方规则：每张无懈只能阻止一个机会
    // 当前机会(顺手牵羊偷装备) vs 未来机会(乐不思蜀跳过出牌)
    // 应保留无懈给高价值的未来机会
    // ============================================================
    describe('场景 8：当前机会(顺手牵羊) vs 未来机会(乐不思蜀) → 应保留给高价值机会', () => {
        it('关羽判定区有乐不思蜀，张飞对关羽用顺手牵羊 → 刘备应保留无懈给乐不思蜀', () => {
            const wuxie = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            const liubei = makePlayer({ id: 'liubei', name: '刘备', role: 'lord', hp: 4, handCards: [wuxie] });
            const lebusishuCard = makeCard({ key: 'lebusishu', name: '乐不思蜀', id: 'lbs1' });
            const guanyu = makePlayer({
                id: 'guanyu', name: '关羽', role: 'loyalist', hp: 4,
                judgeCards: [lebusishuCard]  // 判定区已有乐不思蜀
            });
            const zhangfei = makePlayer({ id: 'zhangfei', name: '张飞', role: 'rebel', hp: 4 });

            // 顺手牵羊对关羽：被偷装备 → -1.2（中等损失）
            // 乐不思蜀对关羽：跳过出牌阶段 → -1.5（高损失，整回合）
            const registry = makeMockRegistry({
                'shunshou:guanyu': -1.2,
                'lebusishu:guanyu': -1.5
            });
            const engine = makeMockEngine({ players: [liubei, guanyu, zhangfei], registry });
            const aiBrain = new AIBrain(engine);

            const result = aiBrain.shouldUseWuxie(liubei, {
                source: zhangfei,
                target: guanyu,
                cardKey: 'shunshou',
                card: { key: 'shunshou', name: '顺手牵羊' }
            });

            // 期望：不使用无懈（保留给下回合乐不思蜀判定，价值更高）
            // 总机会池 = [当前顺手牵羊 1.2, 未来乐不思蜀 1.5]
            // wuxieCount=1，Top1 = 乐不思蜀(1.5)
            // threshold = 1.5，当前收益 1.2 < 1.5 → 不用
            expect(result).toBe(false);
        });

        it('反向验证：若顺手牵羊价值更高(偷诸葛连弩) → 应使用无懈', () => {
            const wuxie = makeCard({ key: 'wuxie', name: '无懈可击', id: 'wx1' });
            const liubei = makePlayer({ id: 'liubei', name: '刘备', role: 'lord', hp: 4, handCards: [wuxie] });
            const lebusishuCard = makeCard({ key: 'lebusishu', name: '乐不思蜀', id: 'lbs1' });
            const guanyu = makePlayer({
                id: 'guanyu', name: '关羽', role: 'loyalist', hp: 4,
                judgeCards: [lebusishuCard]
            });
            const zhangfei = makePlayer({ id: 'zhangfei', name: '张飞', role: 'rebel', hp: 4 });

            // 顺手牵羊偷诸葛连弩(关键装备) → -2.5（高损失）
            // 乐不思蜀 → -1.5
            const registry = makeMockRegistry({
                'shunshou:guanyu': -2.5,
                'lebusishu:guanyu': -1.5
            });
            const engine = makeMockEngine({ players: [liubei, guanyu, zhangfei], registry });
            const aiBrain = new AIBrain(engine);

            const result = aiBrain.shouldUseWuxie(liubei, {
                source: zhangfei,
                target: guanyu,
                cardKey: 'shunshou',
                card: { key: 'shunshou', name: '顺手牵羊' }
            });

            // 期望：使用无懈（当前顺手牵羊 2.5 > 未来乐不思蜀 1.5，当前在 Top1 内）
            expect(result).toBe(true);
        });
    });

});
