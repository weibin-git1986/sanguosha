import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

const JWT_SECRET = process.env.JWT_SECRET || (() => {
    if (process.env.NODE_ENV === 'production') {
        throw new Error('FATAL: JWT_SECRET 环境变量未设置。生产环境必须配置 JWT_SECRET。');
    }
    console.warn('[安全警告] JWT_SECRET 未设置，使用开发默认密钥。生产环境务必配置 JWT_SECRET 环境变量。');
    return 'sanguosha-dev-secret-do-not-use-in-production';
})();
const TOKEN_EXPIRY = '24h';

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
        for (const [socketId, uid] of this.socketToUser) {
            if (uid === userId) return socketId;
        }
        return null;
    }

    disconnectSocket(socketId) {
        this.socketToUser.delete(socketId);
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
        if (updated.username !== user.username) {
            this.users.delete(user.username);
            this.users.set(updated.username, updated);
        }
        return updated;
    }

    async delete(id) {
        const user = this.users.get(id);
        if (user) {
            this.users.delete(id);
            this.users.delete(user.username);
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

    stopAutoCleanup() {
        if (this._cleanupInterval) {
            clearInterval(this._cleanupInterval);
            this._cleanupInterval = null;
        }
    }
}