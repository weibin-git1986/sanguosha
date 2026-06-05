import { mkdtempSync, rmSync, existsSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { InMemoryUserStore } from './src/handlers/AuthHandler.js';

const dir = mkdtempSync(join(tmpdir(), 'sgs-'));
const file = join(dir, 'users.json');
const s1 = new InMemoryUserStore({ dataDir: dir, usersFile: file, disableAutoSave: true });
await s1.create({ username: 'p1', password: 'h' });
await s1.create({ username: 'p2', password: 'h' });
s1._save();
console.log('After save, file exists:', existsSync(file));
console.log('File content:', readFileSync(file, 'utf-8').slice(0, 300));
console.log('s1.users size:', s1.users.size);
console.log('s1.nextId:', s1.nextId);

const s2 = new InMemoryUserStore({ dataDir: dir, usersFile: file, disableAutoSave: true });
console.log('s2.users size:', s2.users.size);
console.log('s2.nextId:', s2.nextId);
rmSync(dir, { recursive: true, force: true });
