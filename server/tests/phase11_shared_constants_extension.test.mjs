// 阶段 11 烟测：8 个文件硬编码动画时长 → ANIMATION_CONFIG 共享常量（2026-06-08）
//
// 覆盖：
// 1) 8 个文件 0 处硬编码 `}, 2000);` / `}, 1500);` / `}, 2500);`（注释除外）
// 2) 8 个文件都含 ANIMATION_CONFIG.X 引用
// 3) 8 个文件替换次数 > 0
// 4) 降级值与原硬编码一致（行为不变）
// 5) Game.js 和 Game_check.js 同步替换（双副本一致）

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

const TARGET_FILES = [
    'js/core/Game.js',
    'js/core/Game_check.js',
    'js/core/Player.js',
    'js/managers/SkillManager.js',
    'js/network/NetworkGameMixin.js',
    'js/core/GameResponseDialog.js',
    'js/network/OnlineUIManager.js',
    'js/network/GameNetworkAdapter.js'
];

// 剥离注释行后再匹配（保留行号偏移 + 真实内容索引）
function stripCommentLines(code) {
    return code
        .split('\n')
        .filter((line) => {
            const trimmed = line.trim();
            return !trimmed.startsWith('//') &&
                !trimmed.startsWith('*') &&
                !trimmed.startsWith('/*');
        })
        .join('\n');
}

describe('阶段 11 共享常量扩展（8 个文件）', () => {
    // =====================================================================
    // 1) 0 处硬编码 setTimeout 2000/1500/2500
    // =====================================================================
    describe.each(TARGET_FILES)('%s 无硬编码 }, 2000); / }, 1500); / }, 2500);', (relPath) => {
        const code = stripCommentLines(read(relPath));

        it('无 }, 2000);', () => {
            const matches = code.match(/},\s*2000\)\s*;/g) || [];
            expect(matches, `应无 }, 2000); 剩余，发现 ${matches.length} 处`).toHaveLength(0);
        });

        it('无 }, 1500);', () => {
            const matches = code.match(/},\s*1500\)\s*;/g) || [];
            expect(matches, `应无 }, 1500); 剩余，发现 ${matches.length} 处`).toHaveLength(0);
        });

        it('无 }, 2500);', () => {
            const matches = code.match(/},\s*2500\)\s*;/g) || [];
            expect(matches, `应无 }, 2500); 剩余，发现 ${matches.length} 处`).toHaveLength(0);
        });
    });

    // =====================================================================
    // 2) 每个文件含 ANIMATION_CONFIG.X 引用
    // =====================================================================
    describe.each(TARGET_FILES)('%s 含 ANIMATION_CONFIG 引用', (relPath) => {
        const code = read(relPath);

        it('含 ANIMATION_CONFIG 引用', () => {
            const matches = code.match(/ANIMATION_CONFIG\.\w+/g) || [];
            expect(matches.length, `${relPath} 应至少 1 处 ANIMATION_CONFIG 引用`).toBeGreaterThan(0);
        });

        it('引用形式为 typeof ANIMATION_CONFIG !== \'undefined\' && ANIMATION_CONFIG.X', () => {
            // 至少一处安全降级写法
            const matches = code.match(/typeof ANIMATION_CONFIG\s*!==\s*['"]undefined['"]/g) || [];
            expect(matches.length, `${relPath} 应至少 1 处 typeof 安全降级`).toBeGreaterThan(0);
        });
    });

    // =====================================================================
    // 3) 每个文件被替换的次数 > 0
    // =====================================================================
    describe.each(TARGET_FILES)('%s 替换次数 > 0', (relPath) => {
        const code = read(relPath);

        it('至少 1 处 ANIMATION_CONFIG 替换', () => {
            const matches = code.match(/ANIMATION_CONFIG\.\w+/g) || [];
            expect(matches.length).toBeGreaterThan(0);
        });
    });

    // =====================================================================
    // 4) 降级值与原硬编码一致
    // =====================================================================
    describe('降级值与原硬编码一致', () => {
        it('Game.js: 2000 降级值正确', () => {
            const code = read('js/core/Game.js');
            const m = code.match(/ANIMATION_CONFIG\.ACTIVE_SKILL_DURATION\)\s*\|\|\s*2000/);
            expect(m, 'ACTIVE_SKILL_DURATION 降级值应为 2000').toBeTruthy();
        });

        it('Game.js: 1500 降级值正确', () => {
            const code = read('js/core/Game.js');
            const m = code.match(/ANIMATION_CONFIG\.PASSIVE_SKILL_DURATION\)\s*\|\|\s*1500/);
            expect(m, 'PASSIVE_SKILL_DURATION 降级值应为 1500').toBeTruthy();
        });

        it('Game.js: 2500 降级值正确', () => {
            const code = read('js/core/Game.js');
            const m = code.match(/ANIMATION_CONFIG\.JUDGE_CLEANUP_DELAY\)\s*\|\|\s*2500/);
            expect(m, 'JUDGE_CLEANUP_DELAY 降级值应为 2500').toBeTruthy();
        });

        it('Player.js: setTimeout(r, ...) 替换形式正确', () => {
            const code = read('js/core/Player.js');
            const m = code.match(/setTimeout\(r,\s*\(typeof ANIMATION_CONFIG[\s\S]{0,100}\)\)/);
            expect(m, 'Player.js 应有 setTimeout(r, ANIMATION_CONFIG.X) 形式').toBeTruthy();
        });

        it('SkillManager.js: cleanupDelay 1500 降级值正确', () => {
            const code = read('js/managers/SkillManager.js');
            const m = code.match(/ANIMATION_CONFIG\.PASSIVE_SKILL_DURATION\)\s*\|\|\s*1500/);
            expect(m, 'PASSIVE_SKILL_DURATION 降级值应为 1500').toBeTruthy();
        });

        it('GameNetworkAdapter.js: _animationDelay 600 降级值正确', () => {
            const code = read('js/network/GameNetworkAdapter.js');
            const m = code.match(/_animationDelay\s*=\s*\(typeof ANIMATION_CONFIG[\s\S]{0,100}\)\s*\|\|\s*600/);
            expect(m, '_animationDelay 降级值应为 600').toBeTruthy();
        });

        it('NetworkGameMixin.js: CSS transition 0.8s 替换正确', () => {
            const code = read('js/network/NetworkGameMixin.js');
            const m = code.match(/ANIMATION_CONFIG\.TRANSITION_REVEAL\)\s*\|\|\s*'opacity 0\.8s ease-out, filter 0\.8s ease-out'/);
            expect(m, 'TRANSITION_REVEAL 降级字符串应为原 CSS 字符串').toBeTruthy();
        });

        it('SkillAnimationManager.js: pindianStartPulse 0.8s 替换正确（阶段 12 从 OnlineUIManager 迁入）', () => {
            const code = read('js/managers/SkillAnimationManager.js');
            const m = code.match(/animation:\s*pindianStartPulse\s+\$\{[\s\S]{0,200}\}ms ease-in-out/);
            expect(m, 'pindianStartPulse 0.8s 应在 SkillAnimationManager.js 用模板字符串').toBeTruthy();
        });
    });

    // =====================================================================
    // 5) Game.js 和 Game_check.js 同步替换
    // =====================================================================
    describe('Game.js 和 Game_check.js 双副本一致', () => {
        const gameCode = read('js/core/Game.js');
        const checkCode = read('js/core/Game_check.js');

        it('两文件 ANIMATION_CONFIG 引用次数一致', () => {
            const gameCount = (gameCode.match(/ANIMATION_CONFIG\.\w+/g) || []).length;
            const checkCount = (checkCode.match(/ANIMATION_CONFIG\.\w+/g) || []).length;
            expect(gameCount, `Game.js: ${gameCount}, Game_check.js: ${checkCount}`).toBe(checkCount);
        });

        it('两文件 ANIMATION_CONFIG 引用类型集合一致', () => {
            const gameKeys = new Set((gameCode.match(/ANIMATION_CONFIG\.\w+/g) || []).map(s => s.split('.')[1]));
            const checkKeys = new Set((checkCode.match(/ANIMATION_CONFIG\.\w+/g) || []).map(s => s.split('.')[1]));
            const onlyInGame = [...gameKeys].filter(k => !checkKeys.has(k));
            const onlyInCheck = [...checkKeys].filter(k => !gameKeys.has(k));
            expect(onlyInGame, `Game.js 独有: ${onlyInGame.join(',')}`).toEqual([]);
            expect(onlyInCheck, `Game_check.js 独有: ${onlyInCheck.join(',')}`).toEqual([]);
        });
    });

    // =====================================================================
    // 6) ANIMATION_CONFIG 来源：js/config/animation-constants.js 未破坏
    // =====================================================================
    describe('ANIMATION_CONFIG 配置文件未破坏', () => {
        it('animation-constants.js 仍导出 ANIMATION_CONFIG', () => {
            const code = read('js/config/animation-constants.js');
            expect(code).toContain('const ANIMATION_CONFIG');
            expect(code).toContain('module.exports');
        });

        it('index.html 仍引入 animation-constants.js', () => {
            const code = read('index.html');
            expect(code).toContain('js/config/animation-constants.js');
        });
    });
});
