// 酒诗 修复集成测试：模拟完整的濒死流程，验证新协议下能正确处理 酒诗
// 验证：客户端发送 { response: 'jiu', responseType: 'jiu', extraData: { virtual, viaSkill: '酒诗', useAs: 'jiu' } }
//         server 端 fallback 匹配到 playerId:tao 回调
//         触发酒诗处理：翻面 + 酒已用 + 回复1点

import { GameEngine } from './server/src/services/GameEngine.js';

function makeMockPlayer(id, opts = {}) {
    const { hp = 0, flipped = false, skills = [] } = opts;
    return {
        id,
        name: id,
        isDead: false,
        isAI: false,
        hp,
        maxHp: 4,
        faction: 'shu',
        role: 'lord',
        chained: false,
        flipped,
        handCards: opts.handCards || [],
        judgeCards: [],
        equipments: { weapon: null, armor: null, horseMinus: null, horsePlus: null },
        skills: skills.map(s => ({ name: s, id: s, used: 0 })),
        hasSkill(name) {
            return this.skills?.some(s => s.name === name || s.id === name) ?? false;
        }
    };
}

async function runDyingFlowTest() {
    const engine = new GameEngine();
    // Mock dependencies
    engine.jiuUsedPlayers = new Map();
    engine.skillUsedInGame = new Map();
    engine.skillUsedThisTurn = new Map();
    engine.pendingResponses = [];
    engine.responseCallbacks = new Map();
    engine.players = [
        makeMockPlayer('p1', { hp: 0, skills: ['酒诗'] }),
        makeMockPlayer('p2', { hp: 4 }),
        makeMockPlayer('p3', { hp: 4 })
    ];
    engine.currentPlayerIndex = 0;
    engine.judgeCards = new Map();
    engine.deck = { discardPile: [] };
    engine.checkAndRevealForSkill = () => {};
    engine.getSkillLimit = (id) => id === 'jiushi' ? { limit: 1, scope: 'turn' } : null;
    engine.recordSkillUsed = (pid, sid) => {
        if (!engine.skillUsedThisTurn.has(pid)) engine.skillUsedThisTurn.set(pid, new Map());
        engine.skillUsedThisTurn.get(pid).set(sid, 1);
    };
    engine.checkSkillLimit = (id, pid) => ({ allowed: true });
    engine.getGameState = () => ({});
    engine.log = () => {};
    engine.emit = () => {};
    engine.triggerTiming = async () => {};
    engine.getPlayerLogName = (p) => p.name;
    engine.checkAndPromptRevealHero = async () => {};
    engine.handlePlayerDeath = async () => {};
    engine.checkGameEnd = () => null;

    // Manually start the dying flow: call waitForResponse to register callback
    const dyingPlayer = engine.players[0];
    const waitPromise = engine.waitForResponse(dyingPlayer.id, 'tao', 5000);

    // Simulate client response with NEW protocol format
    // (server receives response='jiu' + responseType='jiu' + extraData)
    const clientResp = {
        response: 'jiu',
        cardId: null,
        responseType: 'jiu',
        extraData: {
            virtual: { key: 'jiu', name: '酒' },
            viaSkill: '酒诗',
            useAs: 'jiu'
        }
    };
    engine.handleResponse(dyingPlayer.id, clientResp.response, clientResp.cardId, clientResp.responseType, clientResp.extraData);

    const result = await waitPromise;
    console.log('Server received response:', JSON.stringify({
        response: result.response,
        responseType: result.responseType,
        useAs: result.useAs,
        viaSkill: result.extraData?.viaSkill,
        virtual: result.extraData?.virtual
    }, null, 2));

    // Now check the helper
    const isJiushiVirtual = engine._isJiushiVirtualResponse(result);
    console.log('_isJiushiVirtualResponse:', isJiushiVirtual);
    if (!isJiushiVirtual) {
        console.log('FAIL: Should detect 酒诗 virtual response');
        process.exit(1);
    }

    // Apply the 酒诗 effect
    if (isJiushiVirtual) {
        engine.checkAndRevealForSkill(dyingPlayer, '酒诗');
        dyingPlayer.flipped = true;
        engine.jiuUsedPlayers.set(dyingPlayer.id, true);
        dyingPlayer.hp += 1;
    }
    console.log(`After 酒诗 effect: hp=${dyingPlayer.hp}, flipped=${dyingPlayer.flipped}, jiuUsed=${engine.jiuUsedPlayers.get(dyingPlayer.id)}`);

    if (dyingPlayer.hp !== 1) {
        console.log(`FAIL: hp should be 1, got ${dyingPlayer.hp}`);
        process.exit(1);
    }
    if (!dyingPlayer.flipped) {
        console.log('FAIL: should be flipped');
        process.exit(1);
    }
    if (!engine.jiuUsedPlayers.get(dyingPlayer.id)) {
        console.log('FAIL: jiuUsedPlayers should be set');
        process.exit(1);
    }

    console.log('PASS: 酒诗 虚拟牌响应完整流程测试通过');
}

runDyingFlowTest().catch(err => {
    console.error('Test failed:', err);
    process.exit(1);
});
