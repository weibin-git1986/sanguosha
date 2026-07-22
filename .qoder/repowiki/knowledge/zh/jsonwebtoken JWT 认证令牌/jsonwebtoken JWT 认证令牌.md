---
kind: external_dependency
name: jsonwebtoken JWT 认证令牌
slug: jsonwebtoken
category: external_dependency
category_hints:
    - vendor_identity
scope:
    - '**'
---

### jsonwebtoken JWT 认证令牌
- **角色**: JSON Web Token 的生成、签名和验证，用于无状态的用户身份认证和会话管理
- **集成点**: `server/src/index.js` 导入，在用户认证成功后签发 JWT token，后续请求通过 token 进行身份验证
- **使用模式**: 基于 token 的认证机制，支持 token 刷新、过期处理、客户端本地存储恢复
- **安全特性**: 数字签名验证、token 过期控制、客户端自动重认证机制