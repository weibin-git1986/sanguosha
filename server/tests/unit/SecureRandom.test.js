/**
 * SecureRandom 单元测试
 *
 * 覆盖：secureShuffle / secureShuffledCopy / secureSample 的：
 *  - 不可变性（shuffledCopy 不修改原数组）
 *  - 元素守恒（洗牌后元素不变）
 *  - 抽样数量边界（n <= 0、n > length、n === 0）
 *  - 分布性（1000 次抽样近似均匀）
 */
import { describe, it, expect } from 'vitest';
import { secureShuffle, secureShuffledCopy, secureSample } from '../../src/utils/SecureRandom.js';

describe('SecureRandom.secureShuffle', () => {
    it('in-place shuffle returns the same array reference', () => {
        const arr = [1, 2, 3, 4, 5];
        const result = secureShuffle(arr);
        expect(result).toBe(arr);
    });

    it('preserves all elements (multiset equality)', () => {
        const arr = [1, 2, 3, 4, 5];
        secureShuffle(arr);
        expect([...arr].sort()).toEqual([1, 2, 3, 4, 5]);
    });

    it('handles single-element array as a no-op', () => {
        const arr = [42];
        expect(secureShuffle(arr)).toEqual([42]);
    });

    it('handles empty array as a no-op', () => {
        expect(secureShuffle([])).toEqual([]);
    });

    it('does not throw on non-array input', () => {
        // 防御性：不期望业务调用非数组，但保证不崩
        expect(() => secureShuffle(null)).not.toThrow();
        expect(secureShuffle(null)).toBe(null);
    });
});

describe('SecureRandom.secureShuffledCopy', () => {
    it('does not modify the original array', () => {
        const arr = [1, 2, 3, 4, 5];
        const copy = secureShuffledCopy(arr);
        expect(arr).toEqual([1, 2, 3, 4, 5]);
        expect(copy).not.toBe(arr);
    });

    it('produces a permutation of the original elements', () => {
        const arr = [1, 2, 3, 4, 5];
        const shuffled = secureShuffledCopy(arr);
        expect([...shuffled].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    });

    it('handles single-element array', () => {
        const result = secureShuffledCopy([7]);
        expect(result).toEqual([7]);
    });

    it('handles empty array', () => {
        expect(secureShuffledCopy([])).toEqual([]);
    });
});

describe('SecureRandom.secureSample', () => {
    const pool = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

    it('returns exactly n distinct elements when n <= length', () => {
        const sample = secureSample(pool, 3);
        expect(sample).toHaveLength(3);
        expect(new Set(sample).size).toBe(3); // 不重复
    });

    it('all sampled elements come from the original pool', () => {
        const sample = secureSample(pool, 5);
        for (const x of sample) {
            expect(pool).toContain(x);
        }
    });

    it('returns empty array when n <= 0', () => {
        expect(secureSample(pool, 0)).toEqual([]);
        expect(secureSample(pool, -1)).toEqual([]);
        expect(secureSample(pool, -100)).toEqual([]);
    });

    it('returns all elements when n >= length', () => {
        const sample = secureSample(pool, 100);
        expect(sample).toHaveLength(pool.length);
        expect([...sample].sort((a, b) => a - b)).toEqual([...pool].sort((a, b) => a - b));
    });

    it('does not modify the source pool', () => {
        const before = [...pool];
        secureSample(pool, 5);
        expect(pool).toEqual(before);
    });

    it('distribution is roughly uniform over many trials', () => {
        // 1000 次抽样，每次取 1 个元素，统计每个元素出现次数应在 50~200 之间
        const counts = new Map();
        for (let i = 0; i < 1000; i++) {
            const [x] = secureSample(pool, 1);
            counts.set(x, (counts.get(x) || 0) + 1);
        }
        for (const x of pool) {
            const c = counts.get(x) || 0;
            expect(c).toBeGreaterThanOrEqual(50);
            expect(c).toBeLessThanOrEqual(200);
        }
    });
});
