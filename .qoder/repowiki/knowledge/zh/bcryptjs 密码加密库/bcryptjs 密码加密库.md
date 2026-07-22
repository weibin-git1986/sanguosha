---
kind: external_dependency
name: bcryptjs 密码加密库
slug: bcryptjs
category: external_dependency
category_hints:
    - vendor_identity
scope:
    - '**'
---

### bcryptjs 密码加密库
- **角色**: 纯 JavaScript 实现的 bcrypt 密码哈希算法，用于用户密码的安全存储和验证
- **集成点**: `server/src/index.js` 导入，在用户注册/登录流程中进行密码加盐哈希处理
- **使用模式**: 异步密码哈希生成与验证，防止彩虹表攻击，配合限流机制防止暴力破解
- **安全考虑**: 成本因子配置、防 DoS 攻击的速率限制、内存保护