---
kind: external_dependency
name: CORS 跨域资源共享中间件
slug: cors
category: external_dependency
category_hints:
    - vendor_identity
scope:
    - '**'
---

### CORS 跨域资源共享中间件
- **角色**: 处理浏览器跨域请求的中间件，允许前端页面从不同域名访问后端 API
- **使用模式**: 生产环境严格限制允许的源（CORS_ORIGIN），开发环境允许所有来源；支持凭证传递和预检请求处理
- **安全配置**: 环境变量控制、生产环境默认拒绝跨域、方法白名单限制