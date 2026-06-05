/**
 * SkillExecutor 单元测试
 *
 * 重点覆盖：
 *  - S-1 修复：executeZhiheng 不再因 lostEquips 未定义而崩；显式 emit equip_change
 *  - M-3 修复：executeJijiu 不再调用不存在的 player.isMyTurn，改用 gameEngine.getCurrentPlayer()
 *  - 未知技能返回 success:false（M-2 修复）
 */
import { describe, it, expect, vi } from 'vitest';
import { SkillExecutor } from '../../src/services/SkillExecutor.js';

/**
 * 构造一个最小可用的 mock player + mock gameEngine。
 * SkillExecutor 大部分 execute 方法只用到 gameEngine.log/emit/discardCard/drawCards/discardCards
 * 和 player.handCards/equipments/drawCards 等少数方法。
 */
function makeMocks({ currentPlayerId = 'p1', isMyTurnShouldError = false } = {}) {
    const emitted = [];
    const discarded = [];

    const player = {
        id: 'p1',
        name: 'TestPlayer',
        handCards: [],
        equipments: {},
        hp: 4,
        maxHp: 4,
        // Player 模型本身没有 isMyTurn（这里让它显式报错以便回归测试）
        isMyTurn: isMyTurnShouldError ? () => { throw new Error('Player.isMyTurn should not be called'); } : undefined,
        drawCards(n, deck) { return []; },
        serializeState() { return { id: this.id, name: this.name, isDead: false }; },
    };

    const gameEngine = {
        currentPlayerId,
        deck: { draw: () => [] },
        log: () => {},
        emit: (event, data) => emitted.push({ event, data }),
        discardCard: async (_p, card, _opts) => { discarded.push(card); },
        getCurrentPlayer: () => ({ id: currentPlayerId }),
    };

    return { player, gameEngine, emitted, discarded };
}

describe('SkillExecutor.executeZhiheng (S-1 修复)', () => {
    it('空手牌 + 空装备时返回 success:false，不抛 ReferenceError', async () => {
        const { player, gameEngine } = makeMocks();
        const executor = new SkillExecutor(gameEngine);
        const result = await executor.executeZhiheng(player, [], { cardIds: [] });
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/没有牌/);
    });

    it('执行时不再 ReferenceError: lostEquips is not defined', async () => {
        const { player, gameEngine } = makeMocks();
        // 放一张手牌进去
        player.handCards = [{ id: 'h1', name: '杀' }];
        const executor = new SkillExecutor(gameEngine);
        await expect(
            executor.executeZhiheng(player, [], { cardIds: ['h1'] })
        ).resolves.toBeDefined();
    });

    it('显式发 equip_change 事件（即使没有装备）', async () => {
        const { player, gameEngine, emitted } = makeMocks();
        player.handCards = [{ id: 'h1', name: '杀' }];
        const executor = new SkillExecutor(gameEngine);
        await executor.executeZhiheng(player, [], { cardIds: ['h1'] });
        const equipChangeEvents = emitted.filter((e) => e.event === 'equip_change');
        expect(equipChangeEvents).toHaveLength(1);
        expect(equipChangeEvents[0].data.playerId).toBe('p1');
        expect(equipChangeEvents[0].data.card).toBeNull();
    });

    it('弃置装备时收集 lostEquips，emit 的 oldEquip 包含被弃置装备', async () => {
        const { player, gameEngine, emitted } = makeMocks();
        // 装备一张武器
        const equipCard = { id: 'e1', name: '诸葛连弩', toJSON() { return { id: this.id, name: this.name }; } };
        player.equipments = { weapon: equipCard };
        const executor = new SkillExecutor(gameEngine);
        await executor.executeZhiheng(player, [], { cardIds: ['e1'] });

        const equipChangeEvents = emitted.filter((e) => e.event === 'equip_change');
        expect(equipChangeEvents).toHaveLength(1);
        expect(equipChangeEvents[0].data.oldEquip).toEqual({ id: 'e1', name: '诸葛连弩' });
        expect(equipChangeEvents[0].data.slot).toBe('weapon');
    });

    it('同时弃手牌和装备：只 emit 一次 equip_change', async () => {
        const { player, gameEngine, emitted } = makeMocks();
        player.handCards = [{ id: 'h1', name: '杀' }];
        const equipCard = { id: 'e1', name: '诸葛连弩', toJSON() { return { id: this.id, name: this.name }; } };
        player.equipments = { weapon: equipCard };

        const executor = new SkillExecutor(gameEngine);
        await executor.executeZhiheng(player, [], { cardIds: ['h1', 'e1'] });

        const equipChangeEvents = emitted.filter((e) => e.event === 'equip_change');
        expect(equipChangeEvents).toHaveLength(1);
    });
});

describe('SkillExecutor.executeJijiu (M-3 修复)', () => {
    it('回合内发动急救 → 返回 success:false（不在自己回合才能发动）', async () => {
        const { player, gameEngine } = makeMocks({ currentPlayerId: 'p1' });
        const card = { id: 'tao1', name: '桃', suit: { color: 'red' }, color: 'red' };
        const executor = new SkillExecutor(gameEngine);
        const result = await executor.executeJijiu(player, [], { card });
        expect(result.success).toBe(false);
        expect(result.error).toBe('回合外才能发动急救');
    });

    it('回合外发动急救 + 红色牌 → success:true 并 emit heal', async () => {
        const { player, gameEngine, emitted } = makeMocks({ currentPlayerId: 'p2' });
        player.hp = 3; // 受伤状态才能触发 heal
        const card = { id: 'tao1', name: '桃', color: 'red' };
        const executor = new SkillExecutor(gameEngine);
        const result = await executor.executeJijiu(player, [], { card });
        expect(result.success).toBe(true);

        const healEvents = emitted.filter((e) => e.event === 'heal');
        expect(healEvents).toHaveLength(1);
        expect(healEvents[0].data.playerId).toBe('p1');
    });

    it('回合外 + 黑色牌 → success:false（红色牌才能当桃）', async () => {
        const { player, gameEngine } = makeMocks({ currentPlayerId: 'p2' });
        const card = { id: 'sha1', name: '杀', color: 'black' };
        const executor = new SkillExecutor(gameEngine);
        const result = await executor.executeJijiu(player, [], { card });
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/红色牌/);
    });

    it('M-3 修复后：永远不应再调用 player.isMyTurn', async () => {
        const { player, gameEngine } = makeMocks({ currentPlayerId: 'p1', isMyTurnShouldError: true });
        const card = { id: 'tao1', name: '桃', color: 'red' };
        const executor = new SkillExecutor(gameEngine);
        // 即便 isMyTurn 被显式设置为抛错函数，原 executeJijiu 也不会触发它
        // （旧实现中 `if (player.isMyTurn && player.isMyTurn())` 就会触发抛错）
        await expect(
            executor.executeJijiu(player, [], { card })
        ).resolves.toBeDefined();
    });
});

describe('SkillExecutor.executeUnknown (M-2 修复)', () => {
    it('调用未注册技能时返回 success:false，error 给出技能名', async () => {
        const { gameEngine } = makeMocks();
        const executor = new SkillExecutor(gameEngine);
        // 注入一个不存在的 skill
        const result = await executor.executeSkill('nonexistent_skill', { id: 'p1', handCards: [] }, [], {});
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/未知技能/);
    });
});
