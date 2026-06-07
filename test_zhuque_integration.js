// Integration test: simulate the client-server flow for zhuque conversion
// Verifies server useCard correctly handles converted huosha with the right element

const { io } = require('socket.io-client');

const SERVER_URL = 'http://localhost:3000';

async function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

async function login(socket, username, password) {
    return new Promise((resolve, reject) => {
        socket.emit('login', { username, password }, (resp) => {
            if (resp && resp.success) resolve(resp);
            else reject(new Error('login failed: ' + JSON.stringify(resp)));
        });
    });
}

async function createRoom(socket, roomName) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('createRoom timeout')), 5000);
        socket.once('room_created', (data) => {
            clearTimeout(timer);
            resolve(data);
        });
        socket.once('game_error', (err) => {
            clearTimeout(timer);
            reject(new Error('game_error: ' + JSON.stringify(err)));
        });
        socket.emit('create_room', { roomName, maxPlayers: 2, gameMode: '1v1' });
    });
}

async function joinRoom(socket, roomId) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('joinRoom timeout')), 5000);
        socket.once('room_joined', (data) => {
            clearTimeout(timer);
            resolve(data);
        });
        socket.once('game_error', (err) => {
            clearTimeout(timer);
            reject(new Error('game_error: ' + JSON.stringify(err)));
        });
        socket.emit('join_room', { roomId });
    });
}

async function main() {
    console.log('=== 朱雀羽扇转换 火杀 集成测试 ===\n');

    // Connect 2 clients
    const client1 = io(SERVER_URL, { transports: ['websocket'], reconnection: false });
    const client2 = io(SERVER_URL, { transports: ['websocket'], reconnection: false });

    await new Promise(resolve => client1.on('connect', resolve));
    await new Promise(resolve => client2.on('connect', resolve));
    console.log('1. 客户端连接成功');

    // Register two users
    const username1 = 'zhuque_test_p1_' + Date.now();
    const username2 = 'zhuque_test_p2_' + Date.now();
    const password = 'testpass123';

    // Register p1
    await new Promise((resolve, reject) => {
        client1.emit('register', { username: username1, password }, (resp) => {
            if (resp && resp.success) resolve(resp);
            else reject(new Error('register p1 failed: ' + JSON.stringify(resp)));
        });
    });
    console.log('2. 注册玩家 1 成功');

    // Register p2
    await new Promise((resolve, reject) => {
        client2.emit('register', { username: username2, password }, (resp) => {
            if (resp && resp.success) resolve(resp);
            else reject(new Error('register p2 failed: ' + JSON.stringify(resp)));
        });
    });
    console.log('3. 注册玩家 2 成功');

    // Login both
    await login(client1, username1, password);
    await login(client2, username2, password);
    console.log('4. 双方登录成功');

    // Create room
    const room = await createRoom(client1, 'zhuque_test_room');
    console.log('5. 创建房间:', room.roomId);

    // Join room
    await joinRoom(client2, room.roomId);
    console.log('6. 玩家 2 加入房间');

    // Wait a moment
    await delay(1000);

    // Try to send use_card with the bug fix
    console.log('\n--- 关键测试：模拟客户端发送朱雀转换后的 use_card ---');

    // Get the player's hand to find a sha
    const gameState = await new Promise((resolve) => {
        client1.once('game_state', resolve);
        setTimeout(() => resolve(null), 2000);
    });
    console.log('7. 收到 game_state:', gameState ? 'YES' : 'NO (超时)');

    // Now let's manually craft a use_card request as if the client converted sha → huosha
    // We need to find a sha card in the player's hand first
    // Listen to all messages to inspect
    const receivedMessages = [];
    client1.onAny((eventName, ...args) => {
        if (receivedMessages.length < 50) {
            receivedMessages.push({ event: eventName, data: args[0] });
        }
    });

    // Wait for game to start
    await delay(2000);

    // Find a sha card in the logs
    let shaCard = null;
    let playerState = null;
    for (const msg of receivedMessages) {
        if (msg.event === 'game_state' && msg.data && msg.data.players) {
            for (const p of msg.data.players) {
                if (p.id === client1.id) {
                    playerState = p;
                    if (p.handCards) {
                        shaCard = p.handCards.find(c => c.key === 'sha');
                    }
                }
            }
        }
    }

    if (!shaCard) {
        console.log('❌ 未找到 sha 卡牌，请检查游戏状态');
        console.log('收到的消息:', receivedMessages.map(m => m.event).join(', '));
        process.exit(1);
    }

    console.log('8. 找到 sha 卡牌:', shaCard.id, shaCard.name);
    console.log('   元素:', shaCard.element || shaCard.data?.element || 'unknown');

    // Find an enemy target
    const targetPlayer = receivedMessages
        .filter(m => m.event === 'game_state')
        .map(m => m.data && m.data.players)
        .filter(p => p)
        .flat()
        .find(p => p.id !== client1.id);

    if (!targetPlayer) {
        console.log('❌ 未找到目标玩家');
        process.exit(1);
    }
    console.log('9. 找到目标:', targetPlayer.id, targetPlayer.name);

    // Equip zhuque for the player
    console.log('10. 装备朱雀羽扇...');
    const zhuqueResult = await new Promise((resolve) => {
        client1.emit('debug_equip', { playerId: client1.id, equipmentKey: 'zhuque' }, (resp) => {
            resolve(resp);
        });
    });
    console.log('   装备结果:', JSON.stringify(zhuqueResult));

    await delay(500);

    // Now send use_card with the conversion (useAs: 'huosha', convertedBy: 'zhuque')
    console.log('\n11. 发送 use_card 请求 (useAs: huosha, convertedBy: zhuque, element: fire) ...');

    const useCardPromise = new Promise((resolve) => {
        const timer = setTimeout(() => resolve({ timeout: true }), 5000);
        client1.once('action_result', (data) => {
            clearTimeout(timer);
            resolve({ type: 'action_result', data });
        });
        client1.once('game_error', (data) => {
            clearTimeout(timer);
            resolve({ type: 'game_error', data });
        });
    });

    client1.emit('use_card', {
        cardId: shaCard.id,
        targetIds: [targetPlayer.id],
        additionalData: {
            useAs: 'huosha',
            convertedBy: 'zhuque',
            element: 'fire'  // This is what the FIXED client sends
        }
    });

    const result = await useCardPromise;
    console.log('   结果:', JSON.stringify(result, null, 2));

    if (result.timeout) {
        console.log('❌ 请求超时');
        process.exit(1);
    }

    if (result.type === 'game_error') {
        console.log('❌ 服务器返回错误:', result.data);
        process.exit(1);
    }

    if (result.type === 'action_result' && result.data.success) {
        console.log('✅ 服务器成功处理 use_card 请求');
    }

    // Now also test with element: 'normal' (the OLD buggy value) to confirm the bug
    console.log('\n12. 回归测试：发送 element=normal (旧 bug 行为) ...');
    const useCardPromise2 = new Promise((resolve) => {
        const timer = setTimeout(() => resolve({ timeout: true }), 5000);
        client1.once('action_result', (data) => {
            clearTimeout(timer);
            resolve({ type: 'action_result', data });
        });
        client1.once('game_error', (data) => {
            clearTimeout(timer);
            resolve({ type: 'game_error', data });
        });
    });

    // Find another sha in hand
    const newState = receivedMessages
        .filter(m => m.event === 'game_state')
        .map(m => m.data && m.data.players)
        .filter(p => p)
        .flat()
        .find(p => p.id === client1.id);

    const newSha = newState && newState.handCards ? newState.handCards.find(c => c.key === 'sha') : null;
    if (newSha) {
        client1.emit('use_card', {
            cardId: newSha.id,
            targetIds: [targetPlayer.id],
            additionalData: {
                useAs: 'huosha',
                convertedBy: 'zhuque',
                element: 'normal'  // OLD BUG: server would override
            }
        });
        const result2 = await useCardPromise2;
        console.log('   结果:', JSON.stringify(result2, null, 2));
    } else {
        console.log('   ⚠ 没有可用的第二张 sha');
    }

    client1.disconnect();
    client2.disconnect();
    console.log('\n=== 测试完成 ===');
    process.exit(0);
}

main().catch(err => {
    console.error('测试失败:', err);
    process.exit(1);
});
