// 单元测试框架

class TestRunner {
    constructor() {
        this.tests = [];
        this.results = {
            passed: 0,
            failed: 0,
            errors: []
        };
    }

    addTest(name, testFn) {
        this.tests.push({ name, testFn });
    }

    async run() {
        console.log('🧪 开始运行测试...\n');

        for (const test of this.tests) {
            try {
                await test.testFn();
                this.results.passed++;
                console.log(`✅ ${test.name}`);
            } catch (error) {
                this.results.failed++;
                this.results.errors.push({ name: test.name, error });
                console.log(`❌ ${test.name}`);
                console.log(`   Error: ${error.message}\n`);
            }
        }

        this.printSummary();
        return this.results;
    }

    printSummary() {
        console.log('\n========================================');
        console.log(`测试结果: ${this.results.passed} 通过, ${this.results.failed} 失败`);
        console.log('========================================\n');

        if (this.results.errors.length > 0) {
            console.log('失败的测试:');
            this.results.errors.forEach(e => {
                console.log(`  - ${e.name}: ${e.error.message}`);
            });
        }
    }

    assert(condition, message = 'Assertion failed') {
        if (!condition) {
            throw new Error(message);
        }
    }

    assertEqual(actual, expected, message = '') {
        if (actual !== expected) {
            throw new Error(`${message} Expected ${expected}, got ${actual}`);
        }
    }

    assertDeepEqual(actual, expected, message = '') {
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
            throw new Error(`${message} Objects are not equal`);
        }
    }

    async assertThrows(asyncFn, message = 'Expected function to throw') {
        try {
            await asyncFn();
            throw new Error(message);
        } catch (e) {
            if (e.message === message) {
                throw e;
            }
        }
    }
}

const testRunner = new TestRunner();

function describe(name, fn) {
    console.log(`\n📦 ${name}`);
    fn();
}

function it(name, fn) {
    testRunner.addTest(name, fn);
}

function assert(condition, message) {
    testRunner.assert(condition, message);
}

function expect(actual) {
    return {
        toBe: (expected) => assert(actual === expected, `Expected ${expected}, got ${actual}`),
        toEqual: (expected) => assert(JSON.stringify(actual) === JSON.stringify(expected), 'Objects are not equal'),
        toBeTruthy: () => assert(actual, 'Expected truthy value'),
        toBeFalsy: () => assert(!actual, 'Expected falsy value'),
        toBeNull: () => assert(actual === null, `Expected null, got ${actual}`),
        toBeUndefined: () => assert(actual === undefined, `Expected undefined, got ${actual}`),
        toContain: (item) => assert(actual.includes(item), `Expected to contain ${item}`),
        toHaveLength: (len) => assert(actual.length === len, `Expected length ${len}, got ${actual.length}`),
        toBeDefined: () => assert(actual !== undefined, 'Expected value to be defined'),
        toBeGreaterThan: (expected) => assert(actual > expected, `Expected ${actual} to be greater than ${expected}`),
        toBeLessThan: (expected) => assert(actual < expected, `Expected ${actual} to be less than ${expected}`),
        toBeGreaterThanOrEqual: (expected) => assert(actual >= expected, `Expected ${actual} to be >= ${expected}`),
        toBeLessThanOrEqual: (expected) => assert(actual <= expected, `Expected ${actual} to be <= ${expected}`),
        toThrow: async () => {
            try {
                if (typeof actual === 'function') {
                    await actual();
                } else {
                    throw new Error('Expected function to throw');
                }
                throw new Error('Expected function to throw');
            } catch (e) {
                if (e.message === 'Expected function to throw') throw e;
            }
        },
        not: {
            toBe: (expected) => assert(actual !== expected, `Expected ${actual} not to be ${expected}`),
            toEqual: (expected) => assert(JSON.stringify(actual) !== JSON.stringify(expected), 'Expected not to equal'),
            toBeTruthy: () => assert(!actual, 'Expected falsy value'),
            toBeFalsy: () => assert(actual, 'Expected truthy value'),
            toBeNull: () => assert(actual !== null, `Expected not null, got ${actual}`),
            toBeUndefined: () => assert(actual !== undefined, `Expected not undefined, got ${actual}`),
            toContain: (item) => assert(!actual.includes(item), `Expected not to contain ${item}`),
            toBeDefined: () => assert(actual === undefined, 'Expected value not to be defined')
        }
    };
}

global.describe = describe;
global.it = it;
global.assert = assert;
global.expect = expect;
global.testRunner = testRunner;

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { TestRunner, testRunner, describe, it, assert, expect };
}
