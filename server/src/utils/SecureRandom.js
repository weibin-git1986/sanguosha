/**
 * 共享工具函数：加密学安全的 Fisher-Yates 洗牌算法
 * 使用 Node.js 的 crypto.randomInt 替代 Math.random()，
 * 防止熟悉 V8 PRNG 的玩家预测其他人的手牌或选将结果。
 */

import { randomInt } from 'crypto';

/**
 * 原地洗牌并返回同一数组。
 * 使用 crypto.randomInt 实现的 Fisher-Yates 算法。
 * @template T
 * @param {T[]} arr
 * @returns {T[]}
 */
export function secureShuffle(arr) {
    if (!Array.isArray(arr) || arr.length < 2) return arr;
    for (let i = arr.length - 1; i > 0; i--) {
        const j = randomInt(0, i + 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

/**
 * 返回数组的一个洗牌副本（不修改原数组）。
 * @template T
 * @param {readonly T[]} arr
 * @returns {T[]}
 */
export function secureShuffledCopy(arr) {
    return secureShuffle([...arr]);
}

/**
 * 安全地从数组中随机取 n 个元素（不重复）。
 * @template T
 * @param {readonly T[]} arr
 * @param {number} n
 * @returns {T[]}
 */
export function secureSample(arr, n) {
    if (!Array.isArray(arr) || n <= 0) return [];
    const copy = [...arr];
    secureShuffle(copy);
    return copy.slice(0, Math.min(n, copy.length));
}
