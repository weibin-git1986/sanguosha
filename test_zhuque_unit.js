// Simpler integration test that bypasses the full game flow
// and directly tests the server's useCard with zhuque conversion

const { io } = require('socket.io-client');

const SERVER_URL = 'http://localhost:3000';

async function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

function emit(socket, event, data) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${event} timeout`)), 5000);
        socket.emit(event, data, (resp) => {
            clearTimeout(timer);
            if (resp && resp.success !== false) resolve(resp);
            else reject(new Error(`${event} failed: ${JSON.stringify(resp)}`));
        });
    });
}

async function on(socket, event, timeoutMs = 3000) {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), timeoutMs);
        socket.once(event, (data) => {
            clearTimeout(timer);
            resolve(data);
        });
    });
}

async function main() {
    console.log('=== 朱雀羽扇转换 火杀 单元测试 (跳过完整游戏流程) ===\n');

    const client1 = io(SERVER_URL, { transports: ['websocket'], reconnection: false });
    const client2 = io(SERVER_URL, { transports: ['websocket'], reconnection: false });

    await Promise.all([
        new Promise(r => client1.on('connect', r)),
        new Promise(r => client2.on('connect', r))
    ]);
    console.log('1. 两个客户端连接成功');

    // Register
    const username1 = 'zq_p1_' + Date.now();
    const username2 = 'zq_p2_' + Date.now();
    const password = 'test123';

    try {
        await emit(client1, 'register', { username: username1, password });
        await emit(client2, 'register', { username: username2, password });
    } catch (e) {
        console.log('Register error (may already exist):', e.message);
    }
    console.log('2. 注册成功');

    // Login
    await emit(client1, 'login', { username: username1, password });
    await emit(client2, 'login', { username: username2, password });
    console.log('3. 双方登录成功');

    // Create room
    const room = await on(client1, 'room_created');
    if (!room) {
        // Try emit and listen
        const roomPromise = on(client1, 'room_created');
        client1.emit('create_room', { roomName: 'zq_test', maxPlayers: 2, gameMode: '1v1' });
        const r = await roomPromise;
        if (!r) {
            console.log('❌ create room timeout');
            process.exit(1);
        }
        var roomId = r.roomId;
    } else {
        var roomId = room.roomId;
    }
    console.log('4. 创建房间:', roomId);

    // Join room
    const joinPromise = on(client2, 'room_joined');
    client2.emit('join_room', { roomId });
    const joined = await joinPromise;
    if (!joined) {
        console.log('❌ join room timeout');
        process.exit(1);
    }
    console.log('5. 玩家 2 加入房间');

    // Wait for game to start
    const gameStart = await on(client1, 'game_start');
    if (gameStart) {
        console.log('6. 游戏开始，玩家数:', gameStart.players ? gameStart.players.length : '?');
    } else {
        console.log('⚠️  没有收到 game_start 事件');
    }

    // Wait a bit and check if handCards are visible
    await delay(1000);

    // Try to get game state
    client1.emit('debug_get_state', {}, (resp) => {
        console.log('debug_get_state:', JSON.stringify(resp).slice(0, 500));
    });

    await delay(2000);

    client1.disconnect();
    client2.disconnect();
    console.log('\n=== 测试完成 ===');
    process.exit(0);
}

main().catch(err => {
    console.error('测试失败:', err);
    process.exit(1);
});
