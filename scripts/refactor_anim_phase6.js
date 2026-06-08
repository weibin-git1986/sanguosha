#!/usr/bin/env node
// 一次性完成动画系统重构（2026-06-07 阶段 6）
// 关键技术：先把 CRLF 归一化为 LF 再做正则匹配，最后写回 CRLF

const fs = require('fs');
const path = require('path');

const ROOT = 'e:/WB/CODE/kimi_sanguosha';
const CRLF = '\r\n';

function readFile(p) {
    return fs.readFileSync(p, 'utf8');
}

function writeFile(p, content) {
    // 统一用 CRLF 写回（与原文件一致）
    const normalized = content.replace(/\r?\n/g, '\r\n');
    fs.writeFileSync(p, normalized, 'utf8');
    const lines = normalized.split('\r\n').length - 1;
    console.log(`[ok] wrote ${path.relative(ROOT, p)} (${lines} lines, ${normalized.length} bytes)`);
}

// 用一个共享的 processor：read LF-normalize -> transform -> write CRLF
function transformFile(p, transforms) {
    const raw = readFile(p);
    // 先归一化为 LF（去掉 CR）做变换
    const lfContent = raw.replace(/\r\n/g, '\n');
    let newContent = lfContent;
    let totalChanges = 0;

    for (const { name, pattern, replacement, flags = '' } of transforms) {
        const regex = pattern instanceof RegExp ? pattern : new RegExp(pattern, flags);
        const before = newContent;
        newContent = newContent.replace(regex, replacement);
        if (newContent !== before) {
            const beforeCount = (before.match(regex) || []).length;
            console.log(`  [+] ${name}: ${beforeCount} 处替换`);
            totalChanges += beforeCount;
        } else {
            console.log(`  [-] ${name}: 未匹配（检查 pattern）`);
        }
    }

    writeFile(p, newContent);
    return totalChanges;
}

// =============================================================
// 1) AnimationManager.js — 完全重写为最小骨架
// =============================================================
function rewriteAnimationManager() {
    const newContent = `// 动画队列管理器（最小骨架）
// 仅负责"动画队列是否清空"的等待契约（waitForQueueEmpty）
// 以及 AI 操作延时（aiActionDelay）。具体的 dispatch 转发已废弃。

class AnimationManager {
    constructor(game) {
        this.game = game;
        this.animationQueue = [];
        this.isPlaying = false;
        this.isPaused = false;
        this.pauseCallbacks = [];
        this.defaultDelay = 300;
        this.aiActionDelay = 800;
        this.lastActionTime = 0;
    }

    /**
     * 等待动画队列清空
     * 当队列空且不在播放时立即返回；否则挂起到回调被消费
     * 7 处真实 caller：Player.js × 4、Game.js × 3（multi-target 等待点）
     */
    async waitForQueueEmpty() {
        if (this.animationQueue.length === 0 && !this.isPlaying) {
            return;
        }
        return new Promise(resolve => {
            this.pauseCallbacks.push(resolve);
        });
    }

    isQueueEmpty() {
        return this.animationQueue.length === 0 && !this.isPlaying;
    }

    _resolvePauseCallbacks() {
        while (this.pauseCallbacks.length > 0) {
            const callback = this.pauseCallbacks.shift();
            callback();
        }
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AnimationManager };
}
`;
    writeFile(path.join(ROOT, 'js/managers/AnimationManager.js'), newContent);
}

// =============================================================
// 2) SkillAnimationManager.js — 删死代码（队列/状态机/未调用方法）
// =============================================================
function rewriteSkillAnimationManager() {
    const filePath = path.join(ROOT, 'js/managers/SkillAnimationManager.js');
    const transforms = [
        // 2a) 顶部注释改写
        {
            name: '顶部注释',
            pattern: /\/\/ 技能动画管理器模块\n\/\/ 负责管理所有技能动画的播放、状态控制和生命周期\n/,
            replacement: `// 技能动画管理器
// 负责：主动/被动/锁定技的视觉播放 + 亮将/分队动画
// 唯一入口：playSkillAnimationImmediate（无队列）
`
        },

        // 2b) 删 config / states / callbacks 字段
        {
            name: '删 config/states/callbacks 字段',
            pattern: /        \/\/ 动画配置\n        this\.config = \{[\s\S]*?\};\n\n        \/\/ 动画状态\n        this\.states = \{[\s\S]*?\};\n        this\.currentState = this\.states\.IDLE;\n\n        \/\/ 回调函数存储\n        this\.callbacks = new Map\(\);\n\n        \/\/ 最近播放的动画记录（用于去重）\n        this\.recentAnimations = new Map\(\);\n        this\.dedupWindow = 500;\n/,
            replacement: `        // 最近播放的动画记录（用于去重）
        this.recentAnimations = new Map();
        this.dedupWindow = 500;
`
        },

        // 2c) 删 playSkillAnimation 队列版（含前导空行 + JSDoc + 实现）
        {
            name: '删 playSkillAnimation 队列版',
            pattern: /\n    \/\*\*\n     \* 触发技能动画播放（队列模式\)[\s\S]*?if \(!this\.isPlaying\) \{\n                this\.processQueue\(\);\n            \}\n        \}\);\n    \}\n/,
            replacement: '\n'
        },

        // 2d) 删 setSkillTargets + onAnimationComplete
        {
            name: '删 setSkillTargets / onAnimationComplete',
            pattern: /\n    \/\*\*\n     \* 设置技能目标对象[\s\S]*?this\.callbacks\.delete\(animationId\);\n        \}\n    \}\n/,
            replacement: '\n'
        },

        // 2e) 删 processQueue 整段（含标题注释）
        {
            name: '删 processQueue 状态机',
            pattern: /    \/\/ ={20,} 动画队列处理 ={20,}\n\n    async processQueue\([\s\S]*?this\.processQueue\(\);\n    \}\n/,
            replacement: ''
        },

        // 2f) 简化 executeAnimation 的 switch（去掉 passive/locked case，统一走 active）
        {
            name: '简化 executeAnimation switch',
            pattern: /        switch \(animation\.animationType\) \{[\s\S]*?await this\.playActiveSkillAnimation\(animation\);\n        \}\n\n        animation\.endTime = Date\.now\(\);\n    \}\n/,
            replacement: `        // 统一走主动技能动画（passive/locked 0 caller，已删除对应方法）
        await this.playActiveSkillAnimation(animation);

        animation.endTime = Date.now();
    }
`
        },

        // 2g) 删 playPassiveSkillAnimation + 标题 + playLockedSkillAnimation + 标题
        {
            name: '删 playPassiveSkillAnimation + playLockedSkillAnimation',
            pattern: /    \/\/ ={20,} 被动技能动画 ={20,}\n\n    async playPassiveSkillAnimation\(animation\) \{[\s\S]*?effect\.remove\(\);\n    \}\n\n    \/\/ ={20,} 锁定技动画 ={20,}\n\n    async playLockedSkillAnimation\(animation\) \{[\s\S]*?panelInner\.classList\.remove\('skill-locked-glow'\);\n        \}\n    \}\n/,
            replacement: ''
        },

        // 2h) 删 pause/resume/stop + updateConfig/getConfig
        {
            name: '删 pause/resume/stop + config 方法',
            pattern: /    \/\/ ={20,} 状态控制方法 ={20,}\n\n    pause\(\) \{[\s\S]*?this\.currentAnimation = null;\n    \}\n\n    \/\/ ={20,} 配置方法 ={20,}\n\n    updateConfig[\s\S]*?return \{ \.\.\.this\.config \};\n    \}\n\n/,
            replacement: ''
        },
    ];

    transformFile(filePath, transforms);
}

// =============================================================
// 3) Game.js / Game_check.js — 3 处修改
// =============================================================
function fixGameFile(filePath) {
    const transforms = [
        // 3a) showSkillEffect: 加 skipAnimation 早退 + 简化 if
        {
            name: 'showSkillEffect 修 BUG（读 skipAnimation + 删死 else）',
            pattern: /    showSkillEffect\(player, skillName, options = \{\}\) \{\n        if \(this\.skillArrowManager && options\.targets && options\.targets\.length > 0\) \{\n            this\.skillArrowManager\.playSkillArrow\(skillName, player, options\.targets\);\n        \}\n\n        if \(this\.skillAnimationManager && options\.useNewAnimation !== false\) \{/,
            replacement: `    showSkillEffect(player, skillName, options = {}) {
        // 跳过动画：网络事件中的翻面/天义/重置等场景只切换状态，不需要 2 秒头部动画
        if (options.skipAnimation) return;

        if (this.skillArrowManager && options.targets && options.targets.length > 0) {
            this.skillArrowManager.playSkillArrow(skillName, player, options.targets);
        }

        if (this.skillAnimationManager) {`
        },

        // 3a-2) 删 showSkillEffect 末尾的 else fallback（死代码）
        {
            name: 'showSkillEffect 删 else 死分支',
            pattern: /        \} else \{\n            \/\/ 回退到旧的简单效果\n            soundManager\.playSkill\(\);\n\n            const panel = this\.getPlayerElement\(player\);\n            if \(!panel\) return;\n\n            const effect = document\.createElement\('div'\);\n            effect\.className = 'skill-activated';\n            effect\.textContent = \`【\$\{skillName\}】\`;\n            panel\.appendChild\(effect\);\n\n            setTimeout\(\(\) => effect\.remove\(\), 2000\);\n        \}\n    \}/,
            replacement: `    }`
        },

        // 3b) handleRemoteChainBind: isChained → chained
        {
            name: 'handleRemoteChainBind 修字段名（isChained → chained）',
            pattern: /    handleRemoteChainBind\(data\) \{\n        console\.log\('\[Game\] Remote chain bind:', data\);\n        const \{ playerId \} = data;\n        const player = this\.players\.find\(p => p && p\.id === playerId\);\n        if \(player\) \{\n            player\.isChained = true;\n            this\.showSkillEffect\(player, '铁索', \{ skillName: '铁索连环' \}\);\n        \}/,
            replacement: `    handleRemoteChainBind(data) {
        console.log('[Game] Remote chain bind:', data);
        const { playerId } = data;
        const player = this.players.find(p => p && p.id === playerId);
        if (player) {
            // 修复：字段名应为 chained（Player.js:36 初始化 this.chained = false）
            // 原 isChained 是 typo，chainIndicator / 横置传导判定都读 chained
            player.chained = true;
            this.showSkillEffect(player, '铁索', { skillName: '铁索连环' });
        }`
        },

        // 3c) 删 playRevealHeroAnimation 的 else if (this.animationManager) 分支
        {
            name: '删 playRevealHeroAnimation 的 else if (this.animationManager) fallback',
            pattern: /    async playRevealHeroAnimation\(player, hero, heroType\) \{\n        console\.log\('\[Game\] playRevealHeroAnimation called:', player\.name, hero\.name, heroType\);\n\n        if \(this\.skillAnimationManager && typeof this\.skillAnimationManager\.playRevealHeroAnimation === 'function'\) \{\n            await this\.skillAnimationManager\.playRevealHeroAnimation\(player, hero, heroType\);\n        \} else if \(this\.animationManager\) \{\n            await this\.animationManager\.playAnimation\('revealHero', \{[\s\S]*?\}\);\n        \}\n    \}/,
            replacement: `    async playRevealHeroAnimation(player, hero, heroType) {
        console.log('[Game] playRevealHeroAnimation called:', player.name, hero.name, heroType);
        if (this.skillAnimationManager && typeof this.skillAnimationManager.playRevealHeroAnimation === 'function') {
            await this.skillAnimationManager.playRevealHeroAnimation(player, hero, heroType);
        }
    }`
        },

        // 3d) 删 playTeamFormationAnimation 的 else if (this.animationManager) 分支
        {
            name: '删 playTeamFormationAnimation 的 else if (this.animationManager) fallback',
            pattern: /    async playTeamFormationAnimation\(teams\) \{\n        console\.log\('\[Game\] playTeamFormationAnimation called:', teams\);\n        \n        if \(this\.skillAnimationManager && typeof this\.skillAnimationManager\.playTeamFormationAnimation === 'function'\) \{\n            await this\.skillAnimationManager\.playTeamFormationAnimation\(teams\);\n        \} else if \(this\.animationManager\) \{\n            await this\.animationManager\.playAnimation\('teamFormation', \{[\s\S]*?\}\);\n        \}\n    \}/,
            replacement: `    async playTeamFormationAnimation(teams) {
        console.log('[Game] playTeamFormationAnimation called:', teams);
        if (this.skillAnimationManager && typeof this.skillAnimationManager.playTeamFormationAnimation === 'function') {
            await this.skillAnimationManager.playTeamFormationAnimation(teams);
        }
    }`
        },
    ];

    return transformFile(filePath, transforms);
}

// =============================================================
// 主流程
// =============================================================
console.log('===== 阶段 6：动画系统重构 =====\n');
console.log('--- 1) AnimationManager.js 完整重写 ---');
rewriteAnimationManager();

console.log('\n--- 2) SkillAnimationManager.js 瘦身 ---');
rewriteSkillAnimationManager();

console.log('\n--- 3) Game.js 修改 ---');
const gameChanges = fixGameFile(path.join(ROOT, 'js/core/Game.js'));
console.log(`  [total] ${gameChanges} 处修改`);

console.log('\n--- 4) Game_check.js 修改 ---');
const gameCheckChanges = fixGameFile(path.join(ROOT, 'js/core/Game_check.js'));
console.log(`  [total] ${gameCheckChanges} 处修改`);

console.log('\n===== 完成 =====');
