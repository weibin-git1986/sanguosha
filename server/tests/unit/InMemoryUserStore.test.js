/**
 * InMemoryUserStore 单元测试
 *
 * 覆盖：
 *  - 双键一致性（id / username 都指向同一个 user 对象，update 时不会脱钩）
 *  - S-7 修复：update 后 findByUsername 返回的对象 password 已更新（旧 hash 不会再被命中）
 *  - 持久化：save → 新实例 + load 后能取回数据
 *  - 持久化：nextId 续编（user_5 创建后，新实例 nextId=6）
 *  - delete 同时清理 id 和 username 两个键
 *  - 自动 save timer（autoSaveMs 配置）
 *  - disableAutoSave 时不启动 timer
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { InMemoryUserStore } from '../../src/handlers/AuthHandler.js';

/**
 * 为每次测试创建一个独立的临时目录和 users.json 路径。
 * 测试结束自动清理。
 */
function makeTempStore(options = {}) {
    // 如果调用方显式传入 dataDir，则复用已有目录；否则创建新临时目录。
    const dir = options.dataDir || mkdtempSync(join(tmpdir(), 'sgs-users-'));
    const file = options.usersFile || join(dir, 'users.json');
    const store = new InMemoryUserStore({
        dataDir: dir,
        usersFile: file,
        disableAutoSave: true, // 避免 5s timer 跑满
        ...options,
    });
    return {
        store,
        cleanup: () => {
            if (store._saveTimer) clearInterval(store._saveTimer);
            // 仅当目录是本次测试创建时才删（用 options.dataDir 缺失判断）
            if (!options.dataDir && existsSync(dir)) {
                rmSync(dir, { recursive: true, force: true });
            }
        },
    };
}

describe('InMemoryUserStore.create', () => {
    let t;
    beforeEach(() => {
        t = makeTempStore();
    });
    afterEach(() => t.cleanup());

    it('assigns user_N id and stores in both id and username keys', async () => {
        const u = await t.store.create({ username: 'alice', password: 'hash1' });
        expect(u.id).toBe('user_1');
        expect(u.username).toBe('alice');

        // 双键一致性
        expect(await t.store.findById('user_1')).toBe(u);
        expect(await t.store.findByUsername('alice')).toBe(u);
    });

    it('increments nextId for each new user', async () => {
        const u1 = await t.store.create({ username: 'a', password: 'p1' });
        const u2 = await t.store.create({ username: 'b', password: 'p2' });
        expect(u1.id).toBe('user_1');
        expect(u2.id).toBe('user_2');
    });

    it('sets _dirty=true after create', async () => {
        expect(t.store._dirty).toBe(false);
        await t.store.create({ username: 'x', password: 'p' });
        expect(t.store._dirty).toBe(true);
    });
});

describe('InMemoryUserStore.update (S-7 double-key consistency)', () => {
    let t;
    beforeEach(() => {
        t = makeTempStore();
    });
    afterEach(() => t.cleanup());

    it('updates password via findByUsername after update(id, { password })', async () => {
        const u = await t.store.create({ username: 'bob', password: 'oldHash' });
        await t.store.update('user_1', { password: 'newHash' });

        // S-7 修复：username 键必须指向更新后的对象
        const byUsername = await t.store.findByUsername('bob');
        expect(byUsername.password).toBe('newHash');

        // id 键也指向同一个对象
        const byId = await t.store.findById('user_1');
        expect(byId.password).toBe('newHash');
        expect(byId).toBe(byUsername); // 引用相等
    });

    it('updates username and migrates the old username key', async () => {
        await t.store.create({ username: 'oldname', password: 'p' });
        await t.store.update('user_1', { username: 'newname' });

        expect(await t.store.findByUsername('oldname')).toBeUndefined();
        expect(await t.store.findByUsername('newname')).toBeTruthy();
        expect(await t.store.findById('user_1').then((u) => u.username)).toBe('newname');
    });

    it('update on non-existent id returns null', async () => {
        const result = await t.store.update('user_999', { password: 'x' });
        expect(result).toBeNull();
    });
});

describe('InMemoryUserStore.delete', () => {
    let t;
    beforeEach(() => {
        t = makeTempStore();
    });
    afterEach(() => t.cleanup());

    it('removes both id and username keys', async () => {
        await t.store.create({ username: 'charlie', password: 'p' });
        await t.store.delete('user_1');

        expect(await t.store.findById('user_1')).toBeUndefined();
        expect(await t.store.findByUsername('charlie')).toBeUndefined();
    });

    it('delete on non-existent id returns true (idempotent)', async () => {
        const result = await t.store.delete('user_999');
        expect(result).toBe(true);
    });
});

describe('InMemoryUserStore persistence', () => {
    let t;
    beforeEach(() => {
        t = makeTempStore();
    });
    afterEach(() => t.cleanup());

    it('save writes JSON to disk and is parseable', async () => {
        await t.store.create({ username: 'dave', password: 'h1' });
        await t.store.create({ username: 'eve', password: 'h2' });
        t.store._save();

        expect(existsSync(t.store._usersFile)).toBe(true);
        const data = JSON.parse(readFileSync(t.store._usersFile, 'utf-8'));
        expect(data.users).toHaveLength(2);
        expect(data.users.map((u) => u.username).sort()).toEqual(['dave', 'eve']);
    });

    it('new instance loads existing users with nextId continued', async () => {
        // 共用一个临时目录：先创建 2 个用户 save，再开第二个实例验证 nextId 续编
        const dir = mkdtempSync(join(tmpdir(), 'sgs-shared-'));
        const file = join(dir, 'users.json');
        try {
            const s1 = new InMemoryUserStore({ dataDir: dir, usersFile: file, disableAutoSave: true });
            await s1.create({ username: 'p1', password: 'h' });
            await s1.create({ username: 'p2', password: 'h' });
            s1._save();
            expect(s1.nextId).toBe(3);

            // 新实例指向同一文件
            const s2 = new InMemoryUserStore({ dataDir: dir, usersFile: file, disableAutoSave: true });
            expect(s2.users.size).toBe(4); // 2 个 user × 2 键（id + username）
            const u3 = await s2.create({ username: 'p3', password: 'h' });
            expect(u3.id).toBe('user_3'); // nextId 应续编到 3
        } finally {
            if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
        }
    });

    it('save does not write stale entries (deduplication by id)', async () => {
        await t.store.create({ username: 'foo', password: 'h' });
        // 手动模拟脏数据：双键指向同一对象
        // 内部 _save 用 seen 集合去重，验证只输出 1 条
        t.store._save();
        const data = JSON.parse(readFileSync(t.store._usersFile, 'utf-8'));
        expect(data.users).toHaveLength(1);
    });
});

describe('InMemoryUserStore options', () => {
    it('disableAutoSave=true does not start the interval', () => {
        const t = makeTempStore({ disableAutoSave: true });
        try {
            expect(t.store._saveTimer).toBeNull();
        } finally {
            t.cleanup();
        }
    });

    it('autoSaveMs customizes the interval', () => {
        // 仅在禁用默认 timer 时才有意义；这里验证 _autoSaveMs 字段被正确设置
        const t = makeTempStore({ autoSaveMs: 1000 });
        try {
            expect(t.store._autoSaveMs).toBe(1000);
        } finally {
            t.cleanup();
        }
    });
});
