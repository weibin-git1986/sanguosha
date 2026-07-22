---
kind: external_dependency
name: Vitest 单元测试框架
slug: vitest
category: external_dependency
category_hints:
    - vendor_identity
scope:
    - '**'
---

### Vitest 单元测试框架
- **角色**: 基于 Vite 的高性能 JavaScript 测试框架，用于服务端代码的单元测试和集成测试
- **集成点**: `server/package.json` 中定义测试脚本，`server/vitest.config.js` 配置文件，`server/tests/` 目录下存放测试用例
- **使用模式**: 支持异步测试、模拟对象、覆盖率统计、watch 模式开发；与 Node.js ESM 模块系统兼容
- **测试生态**: 内置断言库、mock 功能、并行执行、增量测试