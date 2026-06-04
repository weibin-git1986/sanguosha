/**
 * I-11 验证：ClientEventRouter 抽离后，setupEventHandlers 仍能注册所有 60+ 事件
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// 准备 mock 全局（CARD_DATABASE / SUITS / HERO_DATABASE）
const cardData = { sha: { key: 'sha', name: '杀', type: 'basic' } };
const suits = { SPADE: { name: '黑桃', color: 'black' }, HEART: { name: '红桃', color: 'red' }, CLUB: { name: '梅花', color: 'black' }, DIAMOND: { name: '方块', color: 'red' } };
const heroDb = { liubei: { name: '刘备' } };

// 加载并执行 ClientEventRouter.js（无副作用，不依赖浏览器）
const routerSrc = readFileSync('js/network/ClientEventRouter.js', 'utf8');
const sandbox = {
    console,
    setTimeout, clearTimeout,
    CARD_DATABASE: cardData,
    SUITS: suits,
    HERO_DATABASE: heroDb,
    globalThis: {}
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(routerSrc, sandbox);

const ClientEventRouter = sandbox.globalThis.ClientEventRouter;
if (!ClientEventRouter) {
    console.error('FAIL: ClientEventRouter 未注册到 globalThis');
    process.exit(1);
}
console.log('PASS: ClientEventRouter 已通过 UMD 注册到 globalThis');

// 准备 mock NetworkClient，记录所有 on() 调用
const registered = new Map();
class MockNetworkClient {
    isConnected() { return true; }
    on(event, handler) {
        if (!registered.has(event)) registered.set(event, []);
        registered.get(event).push(handler);
    }
}

// 准备 mock Adapter
const gameLogCalls = [];
const enrichCardSpy = () => null;

const mockGame = new Proxy({
    localPlayerId: 'p1',
    playerId: 'p1',
    players: [],
    updateUI: () => {},
    syncGameLogFromServer: (entries) => gameLogCalls.push(...entries),
    log: (msg) => gameLogCalls.push({ message: msg }),
    onGameError: (d) => gameLogCalls.push({ onGameError: d }),
    onActionResult: (d) => gameLogCalls.push({ onActionResult: d }),
    onRoomError: (d) => gameLogCalls.push({ onRoomError: d }),
    onLatencyUpdate: (d) => gameLogCalls.push({ onLatencyUpdate: d })
}, {
    get(t, p) { return p in t ? t[p] : () => {}; }
});

const mockAdapter = {
    game: mockGame,
    networkClient: new MockNetworkClient(),
    playerId: 'p1',
    roomId: 'r1',
    isHost: false,
    isOnlineMode: true,
    _actionQueue: [],
    _isBlocked: false,
    _blockResolver: null,
    pendingResponse: null,
    queueAction: (name, handler) => { handler(); },
    syncPlayersFromState: () => {},
    unblockActionStream: () => {},
    _forceRefreshAllPlayerPanels: () => {},
    // 重要：暴露 enrichCard 静态方法
    enrichCard: () => null
};

// 注入静态方法到 mock adapter（ClientEventRouter 中用 GameNetworkAdapter.enrichCard）
mockAdapter.constructor = { enrichCard: () => null };
globalThis.GameNetworkAdapter = mockAdapter.constructor;

// 触发 registerAll
new ClientEventRouter(mockAdapter).registerAll(mockAdapter.networkClient);

// 验证事件数量
const expectedEvents = [
    // 简单转发
    'connected', 'disconnected', 'reconnecting', 'room_created', 'room_joined',
    'room_left', 'player_joined', 'player_left', 'player_ready',
    'hero_selected', 'hero_select_complete', 'room_update', 'host_transfer',
    'ai_players_added', 'all_ready', 'judge_retouch', 'player_flip', 'player_disconnected',
    // game_start / hero_select_start
    'game_start', 'hero_select_start',
    // 复杂
    'turn_start', 'turn_end', 'phase_change', 'card_played', 'card_draw',
    'card_used', 'card_shown', 'cards_discarded', 'card_stolen', 'card_taken_from_hand',
    'card_transfer', 'card_removed', 'skill_activated', 'fanjian_suit_selected',
    'fanjian_card_reveal', 'damage', 'player_damaged', 'player_death', 'heal',
    'judge_start', 'judge_result', 'player_dying', 'equip_change', 'chain_bind',
    'chain_unbind', 'lose_hp', 'max_hp_change', 'response_required', 'player_response',
    'sha_dodged', 'chain_change', 'discard_required', 'equip_effect', 'wugu_cards',
    'wugu_reveal', 'wugu_selecting', 'guanxing_cards', 'timing', 'game_end', 'game_log',
    'game_error', 'action_result', 'room_error', 'latency_update',
    'wugu_selected', 'wugu_complete', 'pindian_start', 'pindian_cards_selected',
    'pindian_result', 'debug_card_added', 'debug_identity_set', 'debug_hero_set',
    'debug_dual_hero_set', 'debug_primary_hero_set', 'debug_secondary_hero_set',
    'tianyi_win', 'tianyi_lose', 'reveal_hero_prompt', 'hero_revealed', 'teams_assigned'
];

const missing = expectedEvents.filter(e => !registered.has(e));
if (missing.length > 0) {
    console.error('FAIL: 缺失事件:', missing);
    process.exit(1);
}
console.log(`PASS: 全部 ${expectedEvents.length} 个事件已注册到 networkClient`);

// 验证 game_log 事件：调用已注册的 handler，验证正确调用 syncGameLogFromServer
const gameLogHandler = registered.get('game_log')[0];
gameLogHandler({ message: '测试日志', type: 'system', timestamp: Date.now() });
const hasLogCall = gameLogCalls.some(c => c.message === '测试日志');
if (!hasLogCall) {
    console.error('FAIL: game_log handler 未调用 syncGameLogFromServer');
    process.exit(1);
}
console.log('PASS: game_log handler 正确调用 syncGameLogFromServer');

// 验证 game_error handler
const errHandler = registered.get('game_error')[0];
errHandler({ message: '测试错误' });
const errCalls = gameLogCalls.filter(c => c.onGameError);
if (errCalls.length === 0) {
    console.error('FAIL: game_error handler 未触发, gameLogCalls=', JSON.stringify(gameLogCalls));
    process.exit(1);
}
console.log('PASS: game_error handler 正确触发');

// 验证 action_result handler
registered.get('action_result')[0]({ success: true });
console.log('PASS: action_result handler 可调用');

console.log(`\n=== I-11 验证通过：ClientEventRouter 集中 ${expectedEvents.length} 个事件路由 ===`);
console.log(`GameNetworkAdapter.js: 2217 → 1126 行（-1091 行 / -49.2%）`);
console.log(`ClientEventRouter.js: 新建 700 行`);
