# 三国杀网页版 - 部署指南

## 1. 环境要求

### 1.1 服务器环境
- Node.js >= 16.0.0
- npm >= 8.0.0

### 1.2 客户端环境
- 现代浏览器（Chrome, Firefox, Safari, Edge）
- 支持 WebSocket

## 2. 项目结构

```
kimi_sanguosha/
├── server/                 # 后端服务器
│   ├── src/
│   │   ├── index.js       # 服务器入口
│   │   ├── handlers/      # 消息处理器
│   │   ├── models/        # 数据模型
│   │   └── services/      # 业务服务
│   └── package.json
│
├── js/                    # 前端脚本
│   ├── config/           # 配置文件
│   ├── core/              # 核心模块
│   ├── network/          # 网络模块
│   ├── managers/         # 管理器
│   ├── ui/               # UI模块
│   └── ...
│
├── css/                   # 样式文件
├── images/                # 图片资源
├── index.html             # 前端入口
└── SPEC.md               # 架构文档
```

## 3. 服务器部署

### 3.1 安装依赖

```bash
cd server
npm install
```

### 3.2 启动服务器

开发模式（支持热重载）：
```bash
npm run dev
```

生产模式：
```bash
npm start
```

### 3.3 服务器配置

通过环境变量配置：

| 变量 | 默认值 | 说明 |
|------|--------|------|
| PORT | 3000 | 服务器端口 |
| NODE_ENV | development | 运行环境 |

示例：
```bash
PORT=8080 NODE_ENV=production npm start
```

### 3.4 验证服务器

健康检查：
```bash
curl http://localhost:3000/api/health
```

返回示例：
```json
{
  "status": "ok",
  "rooms": 0,
  "uptime": 12345
}
```

获取房间列表：
```bash
curl http://localhost:3000/api/rooms
```

## 4. 前端配置

### 4.1 网络连接

前端通过 `NetworkClient` 连接到服务器：

```javascript
const serverUrl = 'http://localhost:3000';
const adapter = new GameNetworkAdapter(game);
await adapter.connect(serverUrl);
```

### 4.2 Socket.IO客户端

前端使用服务器node_modules中的Socket.IO客户端：

```html
<script src="/socket.io/socket.io.js"></script>
```

## 5. 联机游戏流程

### 5.1 创建房间

```javascript
await adapter.createRoom({
  gameMode: 'free',      // free, identity, 2v2
  maxPlayers: 8,
  playerCount: 5
});
```

### 5.2 加入房间

```javascript
await adapter.joinRoom(roomId);
```

### 5.3 准备与开始

```javascript
await adapter.setReady(true);
await adapter.startGame();
```

### 5.4 游戏操作

```javascript
adapter.useCard(cardId, targetIds);
adapter.useSkill(skillId, targetIds);
adapter.endTurn();
```

## 6. 生产环境部署

### 6.1 Nginx配置示例

```nginx
server {
    listen 80;
    server_name your-domain.com;

    # 前端静态文件
    location / {
        root /var/www/kimi_sanguosha;
        index index.html;
        try_files $uri $uri/ /index.html;
    }

    # API代理
    location /api {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }

    # WebSocket代理
    location /socket.io {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

### 6.2 PM2进程管理

创建 `ecosystem.config.js`：

```javascript
module.exports = {
  apps: [{
    name: 'kimi-sanguosha-server',
    script: 'src/index.js',
    cwd: './server',
    instances: 1,
    autorestart: true,
    watch: false,
    max_memory_restart: '1G',
    env: {
      NODE_ENV: 'production',
      PORT: 3000
    }
  }]
};
```

启动：
```bash
npm install -g pm2
pm2 start ecosystem.config.js
pm2 save
pm2 startup
```

## 7. 故障排除

### 7.1 常见问题

**Q: WebSocket连接失败**
- 检查服务器是否正常运行
- 检查防火墙设置
- 确认端口未被占用

**Q: 房间创建失败**
- 检查是否超过最大房间数限制
- 查看服务器日志

**Q: 游戏同步异常**
- 检查网络延迟
- 确认所有客户端版本一致

### 7.2 日志查看

服务器日志输出到控制台，可使用以下方式捕获：

```bash
npm start > server.log 2>&1
```

或使用PM2：
```bash
pm2 logs kimi-sanguosha-server
```

## 8. 安全考虑

### 8.1 生产环境建议

1. 使用HTTPS/WSS
2. 配置CORS策略
3. 实现玩家认证机制
4. 添加请求频率限制
5. 实现游戏数据加密

### 8.2 CORS配置

在 `server/src/index.js` 中修改：

```javascript
const io = new Server(httpServer, {
  cors: {
    origin: 'https://your-domain.com',  // 限制为你的域名
    methods: ['GET', 'POST']
  }
});
```

## 9. 性能优化

### 9.1 服务器优化

- 使用Redis等外部存储替代内存存储
- 实现游戏状态定期保存
- 使用负载均衡支持多服务器

### 9.2 客户端优化

- 启用HTTP/2
- 压缩静态资源
- 使用CDN加速资源加载
