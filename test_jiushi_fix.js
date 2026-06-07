// 酒诗 修复烟测：验证 _isJiushiVirtualResponse 在新协议下能正确识别虚拟牌响应
// 模拟客户端发送的新协议结构

// 模拟 handleResponse 构造的 resultData
function makeOldProtocolResp() {
    return { response: 'jiushi', cardId: null, responseType: 'jiushi', useAs: null, extraData: {} };
}

function makeNewProtocolResp() {
    // 这是客户端通过 sendResponse('jiu', null, { virtual, viaSkill: '酒诗', useAs: 'jiu' }) 发送后
    // 在 server 端 handleResponse 中构造的 resultData
    return {
        response: 'jiu',
        cardId: null,
        responseType: 'tao',  // 被 fallback 覆盖为 tao
        useAs: 'jiu',          // 从 extraData.useAs 提取
        extraData: {
            virtual: { key: 'jiu', name: '酒' },
            viaSkill: '酒诗',
            useAs: 'jiu'
        }
    };
}

function makeTaoResp() {
    return {
        response: 'tao',
        cardId: 'card-1',
        responseType: 'tao',
        useAs: null,
        extraData: {}
    };
}

function makeJiuRealCardResp() {
    return {
        response: 'jiu',
        cardId: 'card-2',
        responseType: 'tao',
        useAs: 'jiu',
        extraData: {}
    };
}

function _isJiushiVirtualResponse(resp) {
    if (!resp) return false;
    const extra = resp.extraData || {};
    const isJiushiViaSkill = extra.viaSkill === '酒诗' || extra.viaSkill === 'jiushi';
    const isJiuVirtual = (resp.useAs === 'jiu') ||
        (extra.virtual && extra.virtual.key === 'jiu') ||
        resp.response === 'jiu';
    return isJiushiViaSkill && isJiuVirtual;
}

// 测试
const cases = [
    { name: '旧协议 response=jiushi', resp: makeOldProtocolResp(), expected: false },  // 旧协议不走 _isJiushiVirtualResponse
    { name: '新协议 virtual 酒诗', resp: makeNewProtocolResp(), expected: true },
    { name: '普通 桃响应', resp: makeTaoResp(), expected: false },
    { name: '真实 酒 牌响应（无 viaSkill）', resp: makeJiuRealCardResp(), expected: false },  // 没有 viaSkill='酒诗'，不是虚拟牌
];

let pass = 0, fail = 0;
for (const c of cases) {
    const result = _isJiushiVirtualResponse(c.resp);
    const ok = result === c.expected;
    console.log(`${ok ? '✓' : '✗'} ${c.name}: _isJiushiVirtualResponse=${result} (expected=${c.expected})`);
    if (ok) pass++;
    else fail++;
}

console.log(`\n${pass}/${pass + fail} tests passed`);
process.exit(fail > 0 ? 1 : 0);
