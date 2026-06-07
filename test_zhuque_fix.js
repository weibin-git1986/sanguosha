// Test the zhuque conversion flow to verify the fix

const CARD_DATABASE = {
    'sha': {
        name: '杀', type: 'basic', usageType: 'target',
        targetFilter: 'enemyInRange', element: 'normal', damage: 1
    },
    'huosha': {
        name: '火杀', type: 'basic', usageType: 'target',
        targetFilter: 'enemyInRange', element: 'fire', damage: 1
    }
};

// Simulate original sha card
const originalCard = {
    id: 'card_1', key: 'sha', name: '杀', type: 'basic',
    suit: { name: '黑桃', color: 'black' }, rank: 7,
    element: 'normal',
    data: { ...CARD_DATABASE['sha'] }
};

// Simulate askForConversion's effectiveCard creation
const originalCardInfo = { id: originalCard.id, key: originalCard.key, name: originalCard.name, suit: originalCard.suit, rank: originalCard.rank };
const effectiveCard = {
    ...originalCard,
    key: 'huosha', name: '火杀',
    type: CARD_DATABASE['huosha'].type || 'basic',
    data: { ...CARD_DATABASE['huosha'] },
    _convertedBy: 'zhuque', isConvertedCard: true,
    convertedBy: 'zhuque', convertedCards: [originalCardInfo]
};

// ===== Simulate client (Game.js confirmAction 联机模式) =====
function clientConfirmActionOld(effectiveCard) {
    const additionalData = {};
    if (['sha', 'huosha', 'leisha', 'bing_sha'].includes(effectiveCard.key)) {
        additionalData.element = effectiveCard.element || 'normal'; // OLD (buggy)
        additionalData.cardColor = effectiveCard.color || null;
    }
    return additionalData;
}

function clientConfirmActionFixed(effectiveCard) {
    const additionalData = {};
    if (['sha', 'huosha', 'leisha', 'bing_sha'].includes(effectiveCard.key)) {
        const elementFromTemplate = (effectiveCard.data && effectiveCard.data.element) || effectiveCard.element || 'normal';
        additionalData.element = elementFromTemplate; // NEW (fixed)
        additionalData.cardColor = effectiveCard.color || null;
    }
    return additionalData;
}

// ===== Simulate server (GameEngine.js executeCardEffect) =====
function serverExecuteCardEffectOld(cardKey, card, additionalDataFromClient) {
    const additionalData = { ...additionalDataFromClient };
    if (['sha', 'huosha', 'leisha', 'bing_sha'].includes(cardKey)) {
        additionalData.element = card?.element || additionalData.element || 'normal'; // OLD (buggy)
        additionalData.cardColor = card?.color || additionalData.cardColor || null;
    }
    return additionalData;
}

function serverExecuteCardEffectFixed(cardKey, card, additionalDataFromClient) {
    const additionalData = { ...additionalDataFromClient };
    if (['sha', 'huosha', 'leisha', 'bing_sha'].includes(cardKey)) {
        additionalData.element = additionalData.element || card?.element || 'normal'; // NEW (fixed)
        additionalData.cardColor = additionalData.cardColor || card?.color || null;
    }
    return additionalData;
}

console.log('=================================================');
console.log('Test: 朱雀羽扇把普通杀转化为火杀的 element 传递');
console.log('=================================================\n');

console.log('【原 sha 卡牌】');
console.log('  key:', originalCard.key);
console.log('  element:', originalCard.element);
console.log('  data.element:', originalCard.data.element);
console.log('  期望: element=normal, data.element=normal\n');

console.log('【转换后 effectiveCard（火杀）】');
console.log('  key:', effectiveCard.key);
console.log('  element:', effectiveCard.element, '← 来自 spread 原 sha');
console.log('  data.element:', effectiveCard.data.element, '← 来自 huosha 模板');
console.log('  _convertedBy:', effectiveCard._convertedBy, '\n');

console.log('=================================================');
console.log('联机模式 end-to-end 测试');
console.log('=================================================\n');

// OLD flow
const oldClientAd = clientConfirmActionOld(effectiveCard);
const oldServerAd = serverExecuteCardEffectOld('huosha', originalCard, oldClientAd);
console.log('【OLD 客户端+服务端】');
console.log('  客户端 additionalData.element =', oldClientAd.element);
console.log('  服务端 additionalData.element =', oldServerAd.element, '(被 card.element 覆盖!)');
console.log('  damageElement 实际值:', oldServerAd.element);
console.log('  期望 fire，❌ BUG: 实际为', oldServerAd.element, '\n');

// NEW flow
const newClientAd = clientConfirmActionFixed(effectiveCard);
const newServerAd = serverExecuteCardEffectFixed('huosha', originalCard, newClientAd);
console.log('【FIXED 客户端+服务端】');
console.log('  客户端 additionalData.element =', newClientAd.element);
console.log('  服务端 additionalData.element =', newServerAd.element, '(信任客户端)');
console.log('  damageElement 实际值:', newServerAd.element);
console.log('  期望 fire，✅ 通过\n');

console.log('=================================================');
console.log('回归测试：普通杀（非转换）应该保持 normal');
console.log('=================================================\n');

const normalSha = { id: 'sha_2', key: 'sha', element: 'normal', data: { ...CARD_DATABASE['sha'] } };
const normalShaClientAd = clientConfirmActionFixed(normalSha);
const normalShaServerAd = serverExecuteCardEffectFixed('sha', normalSha, normalShaClientAd);
console.log('【普通杀（非转换）】');
console.log('  客户端 element =', normalShaClientAd.element);
console.log('  服务端 element =', normalShaServerAd.element);
console.log('  期望 normal，✅ 通过\n');

console.log('=================================================');
console.log('回归测试：原生火杀（不通过朱雀）应该保持 fire');
console.log('=================================================\n');

const nativeHuosha = { id: 'hs_1', key: 'huosha', element: 'fire', data: { ...CARD_DATABASE['huosha'] } };
const nativeHuoshaClientAd = clientConfirmActionFixed(nativeHuosha);
const nativeHuoshaServerAd = serverExecuteCardEffectFixed('huosha', nativeHuosha, nativeHuoshaClientAd);
console.log('【原生火杀（手牌直接是火杀）】');
console.log('  客户端 element =', nativeHuoshaClientAd.element);
console.log('  服务端 element =', nativeHuoshaServerAd.element);
console.log('  期望 fire，✅ 通过\n');

console.log('=================================================');
console.log('最终验证');
console.log('=================================================\n');

const tests = [
    { name: '联机：朱雀转换 sha→huosha', actual: newServerAd.element, expected: 'fire' },
    { name: '联机：原生 sha', actual: normalShaServerAd.element, expected: 'normal' },
    { name: '联机：原生 huosha', actual: nativeHuoshaServerAd.element, expected: 'fire' },
];

let allPass = true;
for (const t of tests) {
    const pass = t.actual === t.expected;
    console.log(`  ${pass ? '✅' : '❌'} ${t.name}: actual=${t.actual}, expected=${t.expected}`);
    if (!pass) allPass = false;
}

console.log('\n' + (allPass ? '🎉 全部通过' : '❌ 有失败'));
process.exit(allPass ? 0 : 1);
