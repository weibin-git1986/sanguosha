import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const JWT_SECRET = process.env.JWT_SECRET || (() => {
    if (process.env.NODE_ENV === 'production') {
        throw new Error('FATAL: JWT_SECRET 环境变量未设置。生产环境必须配置 JWT_SECRET。');
    }
    console.warn('[安全警告] JWT_SECRET 未设置，使用开发默认密钥。生产环境务必配置 JWT_SECRET 环境变量。');
    return 'sanguosha-dev-secret-do-not-use-in-production';
})();
const TOKEN_EXPIRY = '24h';

// 持久化文件路径
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const DATA_DIR = join(__dirname, '../../data');
const USERS_FILE = join(DATA_DIR, 'users.json');

if (!existsSync(DATA_DIR)) {
    try {
        mkdirSync(DATA_DIR, { recursive: true });
    } catch (e) {
        console.warn('[Auth] 无法创建 data 目录，将仅在内存中存储用户:', e.message);
    }
}

export class AuthHandler {
    constructor(io, userStore) {
        this.io = io;
        this.userStore = userStore || new InMemoryUserStore();
        this.socketToUser = new Map();
        this.authenticatedSockets = new Set();
    }

    async register(username, password) {
        if (!username || !password) {
            return { success: false, error: '用户名和密码不能为空' };
        }

        if (username.length < 3 || username.length > 20) {
            return { success: false, error: '用户名长度必须在3-20个字符之间' };
        }

        if (password.length < 8) {
            return { success: false, error: '密码长度至少8个字符' };
        }
        if (!/[A-Z]/.test(password) && !/[a-z]/.test(password)) {
            return { success: false, error: '密码必须包含至少一个字母' };
        }
        if (!/[0-9]/.test(password)) {
            return { success: false, error: '密码必须包含至少一个数字' };
        }

        const existingUser = await this.userStore.findByUsername(username);
        if (existingUser) {
            return { success: false, error: '用户名已存在' };
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const user = await this.userStore.create({
            username,
            password: hashedPassword,
            createdAt: Date.now()
        });

        const token = this.generateToken(user);

        return {
            success: true,
            user: this.sanitizeUser(user),
            token
        };
    }

    async login(username, password) {
        if (!username || !password) {
            return { success: false, error: '用户名和密码不能为空' };
        }

        const user = await this.userStore.findByUsername(username);
        if (!user) {
            return { success: false, error: '用户名或密码错误' };
        }

        const isValid = await bcrypt.compare(password, user.password);
        if (!isValid) {
            return { success: false, error: '用户名或密码错误' };
        }

        const token = this.generateToken(user);

        return {
            success: true,
            user: this.sanitizeUser(user),
            token
        };
    }

    verifyToken(token) {
        try {
            return jwt.verify(token, JWT_SECRET);
        } catch (error) {
            return null;
        }
    }

    generateToken(user) {
        return jwt.sign(
            {
                userId: user.id,
                username: user.username
            },
            JWT_SECRET,
            { expiresIn: TOKEN_EXPIRY }
        );
    }

    async authenticateSocket(socket, token) {
        if (!token) {
            return { success: false, error: '未提供认证令牌' };
        }

        const decoded = this.verifyToken(token);
        if (!decoded) {
            return { success: false, error: '无效或过期的令牌' };
        }

        const user = await this.userStore.findById(decoded.userId);
        if (!user) {
            return { success: false, error: '用户不存在' };
        }

        this.socketToUser.set(socket.id, user.id);
        this.userToSocket.set(user.id, socket.id);  // I-4 修复
        this.authenticatedSockets.add(socket.id);

        return {
            success: true,
            user: this.sanitizeUser(user)
        };
    }

    isAuthenticated(socketId) {
        return this.authenticatedSockets.has(socketId);
    }

    getUserId(socketId) {
        return this.socketToUser.get(socketId);
    }

    getSocketId(userId) {
        // I-4 修复：O(1) Map 查表替代原 O(n) for 扫描
        return this.userToSocket.get(userId) || null;
    }

    disconnectSocket(socketId) {
        // I-4 修复：同步清理反向索引
        const userId = this.socketToUser.get(socketId);
        this.socketToUser.delete(socketId);
        if (userId) this.userToSocket.delete(userId);
        this.authenticatedSockets.delete(socketId);
    }

    sanitizeUser(user) {
        return {
            id: user.id,
            username: user.username,
            createdAt: user.createdAt
        };
    }

    middleware() {
        return (socket, next) => {
            const token = socket.handshake.auth.token ||
                         socket.handshake.query.token;

            if (!token) {
                return next(new Error('Authentication required'));
            }

            const decoded = this.verifyToken(token);
            if (!decoded) {
                return next(new Error('Invalid or expired token'));
            }

            socket.userId = decoded.userId;
            socket.username = decoded.username;
            next();
        };
    }
}

class InMemoryUserStore {
    constructor() {
        this.users = new Map();
        this.nextId = 1;
        this._dirty = false;
        this._saveTimer = null;
        this._load();
        this._scheduleAutoSave();
    }

    _load() {
        if (!existsSync(USERS_FILE)) return;
        try {
            const raw = readFileSync(USERS_FILE, 'utf-8');
            const data = JSON.parse(raw);
            if (data && data.users && Array.isArray(data.users)) {
                for (const u of data.users) {
                    if (!u || !u.id || !u.username) continue;
                    this.users.set(u.id, u);
                    this.users.set(u.username, u);
                    const match = u.id.match(/^user_(\d+)$/);
                    if (match) {
                        const n = parseInt(match[1], 10);
                        if (n >= this.nextId) this.nextId = n + 1;
                    }
                }
                console.log(`[Auth] 已从 ${USERS_FILE} 加载 ${data.users.length} 个用户`);
            }
        } catch (e) {
            console.error('[Auth] 加载用户数据失败:', e.message);
        }
    }

    _scheduleAutoSave() {
        if (this._saveTimer) return;
        this._saveTimer = setInterval(() => {
            if (this._dirty) this._save();
        }, 5000);
        // unref 以避免进程退出时挂起
        if (this._saveTimer.unref) this._saveTimer.unref();
    }

    _save() {
        if (!existsSync(DATA_DIR)) {
            try { mkdirSync(DATA_DIR, { recursive: true }); } catch (_) {}
        }
        try {
            const arr = [];
            const seen = new Set();
            for (const u of this.users.values()) {
                if (typeof u === 'string' || !u || !u.id) continue;
                if (seen.has(u.id)) continue;
                seen.add(u.id);
                arr.push({
                    id: u.id,
                    username: u.username,
                    password: u.password,
                    createdAt: u.createdAt
                });
            }
            writeFileSync(USERS_FILE, JSON.stringify({ users: arr }, null, 2), 'utf-8');
            this._dirty = false;
        } catch (e) {
            console.error('[Auth] 保存用户数据失败:', e.message);
        }
    }

    async create(userData) {
        const id = `user_${this.nextId++}`;
        const user = {
            id,
            username: userData.username,
            password: userData.password,
            createdAt: userData.createdAt || Date.now()
        };
        this.users.set(id, user);
        this.users.set(user.username, user);
        this._dirty = true;
        return user;
    }

    async findById(id) {
        return this.users.get(id);
    }

    async findByUsername(username) {
        return this.users.get(username);
    }

    async update(id, updates) {
        const user = this.users.get(id);
        if (!user) return null;

        const updated = { ...user, ...updates };
        this.users.set(id, updated);
        // S-7 修复：始终让 username key 指向最新对象，避免双键索引不一致。
        // 旧实现中只更新了 id key，username key 仍指向旧 user 对象（带旧 passwordHash），
        // 导致 findByUsername 用旧 hash 校验登录。
        if (updated.username !== user.username) {
            this.users.delete(user.username);
        }
        this.users.set(updated.username, updated);
        this._dirty = true;
        return updated;
    }

    async delete(id) {
        const user = this.users.get(id);
        if (user) {
            this.users.delete(id);
            this.users.delete(user.username);
            this._dirty = true;
        }
        return true;
    }
}

export class RateLimiter {
    constructor(options = {}) {
        this.maxRequests = options.maxRequests || 100;
        this.windowMs = options.windowMs || 60000;
        this.requests = new Map();
    }

    isAllowed(identifier) {
        const now = Date.now();
        const windowStart = now - this.windowMs;

        if (!this.requests.has(identifier)) {
            this.requests.set(identifier, []);
        }

        const userRequests = this.requests.get(identifier);
        const recentRequests = userRequests.filter(time => time > windowStart);

        if (recentRequests.length >= this.maxRequests) {
            return false;
        }

        recentRequests.push(now);
        this.requests.set(identifier, recentRequests);
        return true;
    }

    cleanup() {
        const windowStart = Date.now() - this.windowMs;
        for (const [identifier, times] of this.requests) {
            const recentRequests = times.filter(time => time > windowStart);
            if (recentRequests.length === 0) {
                this.requests.delete(identifier);
            } else {
                this.requests.set(identifier, recentRequests);
            }
        }
    }

    startAutoCleanup(intervalMs = 60000) {
        if (this._cleanupInterval) return;
        this._cleanupInterval = setInterval(() => this.cleanup(), intervalMs);
    }

    /**
     * 立即释放某个 socket/user 的限流记录，避免内存中堆积已断开的条目
     */
    release(identifier) {
        this.requests.delete(identifier);
    }

    stopAutoCleanup() {
        if (this._cleanupInterval) {
            clearInterval(this._cleanupInterval);
            this._cleanupInterval = null;
        }
    }
}