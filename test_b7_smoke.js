// B-7 烟雾测试：验证 Utils.{randomInt, shuffle, generateId} 重写后行为正确

const path = require('path');
const fs = require('fs');

const ROOT = __dirname.replace(/\\/g, '/');

// Node 19+ 内置 webcrypto，Node 22 也有 globalThis.crypto
// 但 Utils.js 检测 `typeof crypto !== 'undefined'`，所以需要 global.crypto
// Node 22 中 crypto 默认未挂到 global，需要显式挂载
const { webcrypto } = require('crypto');
global.crypto = webcrypto;

const code = fs.readFileSync(path.join(ROOT, 'js/utils/Utils.js'), 'utf8');
// 用 vm 在受控沙箱里执行脚本，并提取 Utils 变量
const vm = require('vm');
const sandbox = { crypto: webcrypto, console, module: { exports: {} } };
sandbox.global = sandbox;
vm.createContext(sandbox);
vm.runInContext(code + '\n;module.exports = Utils;', sandbox);
const Utils = sandbox.module.exports;
if (!Utils) {
    throw new Error('Utils not defined in Utils.js');
}

console.log('[TEST 1] randomInt 返回 [min, max] 闭区间整数');
for (let i = 0; i < 1000; i++) {
    const v = Utils.randomInt(5, 10);
    if (!Number.isInteger(v) || v < 5 || v > 10) {
        throw new Error('FAIL: randomInt out of range: ' + v);
    }
}
console.log('  PASS - 1000 次抽样均在 [5, 10]');

console.log('[TEST 2] randomInt(min, max) 边界正确（min === max）');
const same = Utils.randomInt(7, 7);
if (same !== 7) {
    throw new Error('FAIL: randomInt(7,7) should be 7, got ' + same);
}
console.log('  PASS - 边界 min === max 返回 min');

console.log('[TEST 3] randomInt 分布近似均匀（5000 次抽样）');
const counts = {};
for (let i = 0; i < 5000; i++) {
    const v = Utils.randomInt(0, 4);
    counts[v] = (counts[v] || 0) + 1;
}
const expected = 1000;
for (let k = 0; k < 5; k++) {
    if (Math.abs(counts[k] - expected) > expected * 0.15) {
        throw new Error('FAIL: distribution skewed, count[' + k + '] = ' + counts[k] + ' (expected ~' + expected + ')');
    }
}
console.log('  PASS - 分布均匀', counts);

console.log('[TEST 4] shuffle 不修改原数组');
const orig = [1, 2, 3, 4, 5];
const origStr = orig.join(',');
const shuffled = Utils.shuffle(orig);
if (orig.join(',') !== origStr) {
    throw new Error('FAIL: shuffle modified original array');
}
if (shuffled.length !== orig.length) {
    throw new Error('FAIL: shuffle length changed');
}
if ([...shuffled].sort().join(',') !== origStr) {
    throw new Error('FAIL: shuffle lost elements');
}
console.log('  PASS - 原数组未修改');

console.log('[TEST 5] shuffle 100 次几乎必出现乱序');
let allSame = true;
for (let i = 0; i < 100; i++) {
    const result = Utils.shuffle([1, 2, 3, 4, 5]);
    if (result.join(',') !== '1,2,3,4,5') {
        allSame = false;
        break;
    }
}
if (allSame) {
    throw new Error('FAIL: shuffle 100 次全部相同，可能用了非随机源');
}
console.log('  PASS - 至少出现一次乱序');

console.log('[TEST 6] shuffle([1]) 返回 [1]');
const single = Utils.shuffle([1]);
if (single[0] !== 1) {
    throw new Error('FAIL: shuffle([1]) should be [1]');
}
console.log('  PASS');

console.log('[TEST 7] shuffle([]) 返回 []');
const empty = Utils.shuffle([]);
if (empty.length !== 0) {
    throw new Error('FAIL: shuffle([]) should be []');
}
console.log('  PASS');

console.log('[TEST 8] generateId 返回字符串且唯一');
const ids = new Set();
for (let i = 0; i < 1000; i++) {
    const id = Utils.generateId();
    if (typeof id !== 'string' || id.length === 0) {
        throw new Error('FAIL: generateId returned invalid: ' + id);
    }
    if (ids.has(id)) {
        throw new Error('FAIL: generateId collision in 1000 calls');
    }
    ids.add(id);
}
console.log('  PASS - 1000 次无碰撞，长度样本：', Array.from(ids).slice(0, 3).map(x => x.length));

console.log('[TEST 9] generateId 长度 ≥ 10（兼容原 Math.random 路径）');
const sampleId = Utils.generateId();
if (sampleId.length < 10) {
    throw new Error('FAIL: generateId too short: ' + sampleId);
}
console.log('  PASS - 长度 =', sampleId.length);

console.log('\n=== ALL B-7 SMOKE TESTS PASSED ===');
