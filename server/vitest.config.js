/**
 * vitest 配置
 *
 * - 单元测试放 tests/unit/，覆盖 utils / models / services
 * - 端到端集成测试放 tests/integration/（按需启用）
 * - 默认排除 tests/ 根目录下的旧 verify_*.mjs 脚本
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        globals: false, // 强制显式 import { describe, it, expect }，避免隐式全局污染
        environment: 'node',
        include: ['tests/**/*.test.{js,mjs}'],
        exclude: [
            'node_modules/**',
            'dist/**',
            'data/**',
            // 旧式手工测试脚本：使用自己的 assert/test helper，末尾调用 process.exit()，
            // 违反 vitest 沙箱规则。保留供 npm run test 之外的 ad-hoc 验证。
            'tests/judge_system.test.js',
        ],
        testTimeout: 10000,
        reporters: ['default'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'html'],
            include: ['src/**/*.js'],
            exclude: [
                'src/index.js', // 入口文件，依赖网络/IO，不纳入单测覆盖
                'src/config/**', // 静态配置，由类型保证
            ],
        },
    },
});
