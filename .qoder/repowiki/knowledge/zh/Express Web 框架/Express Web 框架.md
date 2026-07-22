---
kind: external_dependency
name: Express Web 框架
slug: express
category: external_dependency
category_hints:
    - vendor_identity
scope:
    - '**'
---

### Express Web 框架
- **角色**: Node.js Web 应用框架，提供 HTTP 服务器、路由处理、静态文件服务、请求体解析等基础能力
- **使用模式**: RESTful API 接口（用户认证、房间管理、健康检查）+ 静态文件服务 + Socket.IO 服务器宿主
- **安全配置**: 已实现请求体大小限制、敏感文件访问防护、安全响应头等安全措施