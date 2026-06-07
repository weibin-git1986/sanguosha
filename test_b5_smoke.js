// B-5 简化烟雾测试：只验证 SkillManager 的结构性变化
// 不依赖完整的 handler 注册链（避免 Node 中 class 作用域问题）

const path = require('path');
const fs = require('fs');

const ROOT = __dirname.replace(/\\/g, '/');

// 1. 准备 SKILL_DATABASE（SkillManager 构造时依赖）
global.SKILL_DATABASE = {
    paoxiao: { id: 'paoxiao', name: '咆哮' },
    mashu: { id: 'mashu', name: '马术', trigger: 'distanceBonus' },
    cardLost: { id: 'cardLost', name: '卡牌丢失' },
};
// 2. Stub SkillRegistry + 全局注册 Mock handler 类
class MockPaoxiaoHandler {
    async invoke(ctx) { return { triggered: true, skill: 'paoxiao' }; }
}
global.PaoxiaoHandler = MockPaoxiaoHandler;
global.skillRegistry = {
    registerAllHandlerClasses: () => {},
    getAllHandlerClassIds: () => ['paoxiao'],
    hasHandlerClass: (id) => id === 'paoxiao',
    getHandlerClass: (id) => id === 'paoxiao' ? MockPaoxiaoHandler : null,
};
// 3. Stub eventManager（autoRegisterHooks 需要）
global.eventManager = { on: () => {} };
global.EVENT_TYPES = new Proxy({}, { get: () => 'evt_' + Math.random() });
// 4. Stub Utils（一些方法会引用）
global.Utils = { delay: () => Promise.resolve() };

// 用 Function 构造器把脚本包成全局模块，绕过 eval 作用域问题
const skillManagerCode = fs.readFileSync(path.join(ROOT, 'js/managers/SkillManager.js'), 'utf8');
const handlerFactoryCode = fs.readFileSync(path.join(ROOT, 'js/skills/HandlerFactory.js'), 'utf8');
const handlersIndexCode = fs.readFileSync(path.join(ROOT, 'js/skills/handlers/index.js'), 'utf8');

// 把 ES class 转为全局变量声明
const wrapAsGlobal = (code, exposeList) => {
    // 把 class Xxx extends Yyy {} 包装为 global.Xxx = class Xxx extends Yyy {}
    let out = code;
    for (const name of exposeList) {
        out = out.replace(new RegExp(`\\b(class|function)\\s+${name}\\b`, 'g'), (m, kw) => `${kw} global.${name}`);
    }
    return out;
};

// SkillManager 直接以 global.* 方式定义
const skillManagerWrapped = skillManagerCode
    .replace('class SkillManager {', 'global.SkillManager = class SkillManager {')
    .replace('function getHandlerClassGlobal', 'global.getHandlerClassGlobal = function')
    .replace('function createHandlerAdapter', 'global.createHandlerAdapter = function');

const handlerFactoryWrapped = handlerFactoryCode
    .replace('class HandlerFactory {', 'global.HandlerFactory = class HandlerFactory {');

const handlersIndexWrapped = handlersIndexCode
    .replace('function getHandlerClass', 'global.getHandlerClass = function')
    .replace('function createHandler', 'global.createHandler = function')
    .replace('function toHandlerName', 'global.toHandlerName = function');

// 通过 new Function 在全局作用域执行。
// 由于 HandlerFactory.js 用了 `require('./handlers/index.js')`，提供一个 stub。
// stub 必须延迟到调用时才查找 global.getHandlerClass（因为加载顺序问题）
const fakeRequire = (modPath) => {
    if (modPath === './handlers/index.js') {
        return {
            getHandlerClass: (id) => typeof global.getHandlerClass === 'function' ? global.getHandlerClass(id) : null,
            createHandler: (...args) => typeof global.createHandler === 'function' ? global.createHandler(...args) : null,
        };
    }
    return {};
};
new Function('require', skillManagerWrapped + '\n' + handlerFactoryWrapped + '\n' + handlersIndexWrapped)(fakeRequire);

// 现在 global 上应该有 SkillManager、HandlerFactory、getHandlerClass
console.log('[SANITY] typeof SkillManager =', typeof global.SkillManager);
console.log('[SANITY] typeof HandlerFactory =', typeof global.HandlerFactory);
console.log('[SANITY] typeof getHandlerClass =', typeof global.getHandlerClass);

if (typeof global.SkillManager !== 'function') {
    throw new Error('SkillManager not loaded as global');
}
if (typeof global.HandlerFactory !== 'function') {
    throw new Error('HandlerFactory not loaded as global');
}

// 浏览器 stub
global.window = global;

const mockGame = { deck: { discardPile: [] }, players: [], log: () => {} };
const sm = new global.SkillManager(mockGame);

console.log('\n[TEST 1] skillHandlers 字段应已移除');
if ('skillHandlers' in sm) {
    throw new Error('FAIL: SkillManager.skillHandlers still exists');
}
console.log('  PASS');

console.log('[TEST 2] handlerFactory 应已初始化为 HandlerFactory 实例');
if (!(sm.handlerFactory instanceof global.HandlerFactory)) {
    throw new Error('FAIL: handlerFactory not initialized correctly');
}
console.log('  PASS');

console.log('[TEST 3] getHandler 委托给 factory.getAdapter (class-based)');
const paoxiaoHandler = sm.getHandler('paoxiao');
if (typeof paoxiaoHandler !== 'function') {
    throw new Error('FAIL: getHandler("paoxiao") should return function, got ' + typeof paoxiaoHandler);
}
console.log('  PASS - 返回 adapter 函数');

console.log('[TEST 4] getHandler 委托给 factory.getAdapter (special non-skill: cardLost)');
const cardLostHandler = sm.getHandler('cardLost');
if (typeof cardLostHandler !== 'function') {
    throw new Error('FAIL: getHandler("cardLost") should return function');
}
console.log('  PASS - 返回 method handler');

console.log('[TEST 5] getHandler 未注册的 skill 返回 null');
const ghost = sm.getHandler('nonexistent_xyz_123');
if (ghost !== null) {
    throw new Error('FAIL: getHandler for non-existent skill should return null');
}
console.log('  PASS');

console.log('[TEST 6] registerHandler 仍然能用 (委托给 factory)');
let invoked = false;
sm.registerHandler('custom_test', () => { invoked = true; });
const custom = sm.getHandler('custom_test');
custom({});
if (!invoked) {
    throw new Error('FAIL: custom handler not invoked via getHandler');
}
console.log('  PASS');

console.log('[TEST 7] HandlerFactory.getAdapter 缓存一致');
const factory = new global.HandlerFactory(mockGame);
factory.registerMethodHandler('foo', () => 'foo-result');
const foo1 = factory.getAdapter('foo');
const foo2 = factory.getAdapter('foo');
if (foo1 !== foo2) {
    throw new Error('FAIL: getAdapter should be cached (return same fn)');
}
console.log('  PASS');

console.log('[TEST 8] HandlerFactory.registerMethodHandler 清掉旧 adapter 缓存');
let v1 = false, v2 = false;
factory.registerMethodHandler('switchable', () => { v1 = true; });
const before = factory.getAdapter('switchable');
before();
console.log('  v1 after before():', v1);
factory.registerMethodHandler('switchable', () => { v2 = true; });
const after = factory.getAdapter('switchable');
console.log('  before === after?', before === after);
after();
console.log('  v2 after after():', v2);
if (!v1 || !v2) {
    throw new Error('FAIL: re-register should clear cache so new method is picked');
}
console.log('  PASS');

console.log('\n=== ALL B-5 SMOKE TESTS PASSED ===');
