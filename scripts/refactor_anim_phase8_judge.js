#!/usr/bin/env node
// 阶段 8: 判定动画统一到 SkillAnimationManager
//
// 设计: 在 SkillAnimationManager.js 添加 2 个统一入口方法
//   - playJudgeAnimation(player, judgeCard, options): 标准判定动画
//   - playJudgeResultAnimation(player, card, effective, judgeEffectName): 判定结果动画
//
// options 参数:
//   - judgeEffectName: 技能名（如"定品"）
//   - flipDelay: 翻牌延迟 (默认 500)
//   - resultDelay: 显示结果延迟 (默认 1500)
//   - cleanupDelay: 清理延迟 (默认 2500)
//   - resultMessage: 自定义结果文本 (默认用花色+点数)
//   - showResult: 是否显示结果 (默认 true)
//   - withWarning: 闪电判定专用 (默认 false)
//   - warningDelay: 闪烁延迟 (默认 500)
//
// 重构 6 个调用点:
//   - Player.js:4397  executeDingpin 中 21 行直接 DOM
//   - SkillManager.js:1409  executeQianxi 中 22 行直接 DOM
//   - SkillManager.js:1555  executeDingpin 中 22 行直接 DOM
//   - Game.js:5259  judge 方法中 46 行直接 DOM
//   - Game.js:7066  executeDingpin 中 22 行直接 DOM
//   - Game.js:786   showJudgmentAnimation (44 行 → thin wrapper)
//   - NetworkGameMixin.js:883  showJudgeAnimation (47 行 → thin wrapper)
//   - NetworkGameMixin.js:954  showJudgeResultAnimation (35 行 → thin wrapper)
//   - Game_check.js: 同步 Game.js

const fs = require('fs');
const path = require('path');

const ROOT = 'e:/WB/CODE/kimi_sanguosha';

// =====================================================================
// 工具函数
// =====================================================================
function readLF(p) { return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); }
function writeCRLF(p, lfContent) {
    const crlf = lfContent.replace(/\n/g, '\r\n');
    fs.writeFileSync(p, crlf, 'utf8');
    const lines = crlf.split('\r\n').length - 1;
    console.log(`[ok] ${path.relative(ROOT, p)}: ${lines} lines, ${crlf.length} bytes`);
}

// =====================================================================
// Step 1: 添加 2 个新方法到 SkillAnimationManager.js
// =====================================================================
console.log('===== Step 1: 添加 2 个新方法到 SkillAnimationManager.js =====');

const samPath = path.join(ROOT, 'js/managers/SkillAnimationManager.js');
let samContent = readLF(samPath);
let samLines = samContent.split('\n');
console.log(`初始: ${samLines.length} lines`);

// 2 个新方法（追加到 class 闭合前）
const newMethods = `
    // ==================== 判定动画（统一入口，从 Game.js / Player.js / SkillManager.js / NetworkGameMixin.js 移入，2026-06-07 阶段 8）====================
    /**
     * 播放判定动画（统一入口）
     * @param {Object} player - 玩家对象
     * @param {Object} judgeCard - 判定牌
     * @param {Object} options - 配置
     *   - judgeEffectName {string}: 技能名（如"定品"），null则显示"X 进行判定"
     *   - flipDelay {number}: 翻牌延迟 ms（默认 500）
     *   - resultDelay {number}: 显示判定结果延迟 ms（默认 1500）
     *   - cleanupDelay {number}: 清理延迟 ms（默认 2500）
     *   - resultMessage {string}: 自定义结果文本，null则用花色+点数
     *   - showResult {boolean}: 是否显示判定结果（默认 true）
     *   - withWarning {boolean}: 闪电判定专用：额外闪烁动画（默认 false）
     *   - warningDelay {number}: 闪烁持续 ms（默认 500）
     */
    async playJudgeAnimation(player, judgeCard, options = {}) {
        return new Promise((resolve) => {
            const {
                judgeEffectName = null,
                flipDelay = 500,
                resultDelay = 1500,
                cleanupDelay = 2500,
                resultMessage = null,
                showResult = true,
                withWarning = false,
                warningDelay = 500
            } = options;

            const container = document.getElementById('judge-animation-container');
            const judgeCardFront = document.getElementById('judge-card-front');
            const judgeInfo = document.getElementById('judge-info');
            const judgeCardEl = document.getElementById('judge-card');
            const judgeResult = document.getElementById('judge-result');

            if (!container || !judgeCardFront) {
                resolve();
                return;
            }

            if (judgeInfo) {
                if (judgeEffectName) {
                    judgeInfo.textContent = \`\${player.name} 正在进行【\${judgeEffectName}】判定\`;
                } else {
                    judgeInfo.textContent = \`\${player.name} 进行判定\`;
                }
                judgeInfo.style.display = 'block';
            }

            judgeCardFront.innerHTML = this.game.renderCardFront(judgeCard);
            if (judgeCardEl) judgeCardEl.classList.remove('flipped');
            if (judgeResult) judgeResult.style.display = 'none';
            container.classList.add('show');

            setTimeout(() => {
                if (judgeCardEl) judgeCardEl.classList.add('flipped');
            }, flipDelay);

            if (showResult) {
                setTimeout(() => {
                    if (judgeResult) {
                        if (resultMessage) {
                            judgeResult.innerHTML = resultMessage;
                        } else {
                            const suitColor = (typeof judgeCard.suit === 'object' ? judgeCard.suit.color : null) === 'red' ? '#e74c3c' : '#2c3e50';
                            const suitSymbol = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
                            const rank = judgeCard.rank || '';
                            judgeResult.innerHTML = \`<span class="judge-suit-color" style="color:\${suitColor}">\${suitSymbol}\${rank}</span>\`;
                        }
                        judgeResult.className = 'judge-result judge-show-suit';
                        judgeResult.style.display = 'block';
                    }
                }, resultDelay);
            }

            if (withWarning) {
                setTimeout(() => {
                    if (judgeCardEl) judgeCardEl.classList.add('warning');
                }, resultDelay + warningDelay);
                setTimeout(() => {
                    if (judgeCardEl) judgeCardEl.classList.remove('warning');
                }, resultDelay + warningDelay * 2);
            }

            const finalCleanup = withWarning ? resultDelay + warningDelay * 2 + 500 : cleanupDelay;
            setTimeout(() => {
                container.classList.remove('show');
                if (judgeCardEl) judgeCardEl.classList.remove('flipped');
                if (judgeResult) judgeResult.style.display = 'none';
                if (judgeInfo) judgeInfo.style.display = 'none';
                resolve();
            }, finalCleanup);
        });
    }

    /**
     * 播放判定结果动画（统一入口）
     * 用于"判定生效/失效"的最终结果展示
     * @param {Object} player - 玩家对象
     * @param {Object} card - 判定牌
     * @param {boolean} effective - 是否生效
     * @param {string} judgeEffectName - 技能名（默认 null）
     */
    async playJudgeResultAnimation(player, card, effective, judgeEffectName = null) {
        return new Promise((resolve) => {
            const container = document.getElementById('judge-animation-container');
            const judgeCardFront = document.getElementById('judge-card-front');
            const judgeInfo = document.getElementById('judge-info');
            const judgeCardEl = document.getElementById('judge-card');
            const judgeResult = document.getElementById('judge-result');

            if (!container) {
                resolve();
                return;
            }

            if (judgeInfo) {
                judgeInfo.textContent = \`\${player?.name || '?'} 【\${judgeEffectName || '?'}】判定\${effective ? '生效' : '失效'}\`;
                judgeInfo.style.display = 'block';
            }

            if (judgeCardFront) judgeCardFront.innerHTML = this.game.renderCardFront(card);
            if (judgeCardEl) judgeCardEl.classList.add('flipped');

            if (judgeResult) {
                const suitSymbol = (typeof card.suit === 'object' ? card.suit.name : card.suit) || '';
                const rank = card.rank || card.number || '';
                judgeResult.textContent = \`\${suitSymbol}\${rank} \${effective ? '✓ 生效' : '✗ 失效'}\`;
                judgeResult.className = \`judge-result \${effective ? 'effective' : 'ineffective'}\`;
                judgeResult.style.display = 'block';
            }

            container.classList.add('show');

            setTimeout(() => {
                container.classList.remove('show');
                if (judgeCardEl) judgeCardEl.classList.remove('flipped');
                if (judgeResult) judgeResult.style.display = 'none';
                if (judgeInfo) judgeInfo.style.display = 'none';
                resolve();
            }, 2500);
        });
    }
`;

// 找 class 闭合位置: `^}\n` 后跟 `if (typeof module)`
let classCloseIdx = -1;
for (let i = 0; i < samLines.length - 2; i++) {
    if (samLines[i] === '}' && samLines[i+1] === '' && samLines[i+2] && samLines[i+2].startsWith('if (typeof module')) {
        classCloseIdx = i;  // 0-based
        break;
    }
}
if (classCloseIdx < 0) {
    console.error('未找到 class 闭合位置');
    process.exit(1);
}
console.log(`class 闭合在 L${classCloseIdx + 1}`);

samLines.splice(classCloseIdx, 0, ...newMethods.split('\n'));
samContent = samLines.join('\n');
writeCRLF(samPath, samContent);

// =====================================================================
// Step 2: 重构 Game.js
// =====================================================================
console.log('\n===== Step 2: 重构 Game.js =====');

const gamePath = path.join(ROOT, 'js/core/Game.js');
let gameContent = readLF(gamePath);
const origGameLen = gameContent.length;

// --- 2.1 替换 showJudgmentAnimation (L786-828) 为 thin wrapper ---
const oldShowJudgment = `    showJudgmentAnimation(player, judgeCard, resultCard) {
        const container = document.getElementById('judge-animation-container');
        const judgeCardFront = document.getElementById('judge-card-front');
        const judgeInfo = document.getElementById('judge-info');
        const judgeCardEl = document.getElementById('judge-card');
        const judgeResult = document.getElementById('judge-result');

        if (!container || !judgeCardFront) return;

        const card = resultCard || judgeCard;
        if (!card) return;

        judgeInfo.textContent = \`\${player.name} 进行判定\`;
        judgeInfo.style.display = 'block';

        judgeCardFront.innerHTML = this.renderCardFront(card);

        if (judgeCardEl) judgeCardEl.classList.remove('flipped');
        if (judgeResult) judgeResult.style.display = 'none';

        container.classList.add('show');

        setTimeout(() => {
            if (judgeCardEl) judgeCardEl.classList.add('flipped');
        }, 500);

        setTimeout(() => {
            if (judgeResult) {
                const suitColor = (typeof card.suit === 'object' ? card.suit.color : null) === 'red' ? '#e74c3c' : '#2c3e50';
                const suitSymbol = typeof card.suit === 'object' ? card.suit.name : card.suit;
                const rank = card.rank || '';
                judgeResult.innerHTML = \`<span class="judge-suit-color" style="color:\${suitColor}">\${suitSymbol}\${rank}</span>\`;
                judgeResult.className = 'judge-result judge-show-suit';
                judgeResult.style.display = 'block';
            }
        }, 1300);

        setTimeout(() => {
            container.classList.remove('show');
            if (judgeCardEl) judgeCardEl.classList.remove('flipped');
            if (judgeResult) judgeResult.style.display = 'none';
        }, 2500);
    }`;

const newShowJudgment = `    showJudgmentAnimation(player, judgeCard, resultCard) {
        const card = resultCard || judgeCard;
        if (!card) return;
        return this.skillAnimationManager.playJudgeAnimation(player, card);
    }`;

if (gameContent.includes(oldShowJudgment)) {
    gameContent = gameContent.replace(oldShowJudgment, newShowJudgment);
    console.log(`[+] showJudgmentAnimation → thin wrapper`);
} else {
    console.error('  [ERROR] 未找到 oldShowJudgment');
    process.exit(1);
}

// --- 2.2 替换 judge 方法中的判定动画部分 (L5259-5304) ---
const oldJudgeDom = `        const container = document.getElementById('judge-animation-container');
        const judgeCard = document.getElementById('judge-card');
        const judgeCardFront = document.getElementById('judge-card-front');
        const judgeResult = document.getElementById('judge-result');
        const judgeInfo = document.getElementById('judge-info');
        
        // 显示判定信息（玩家和效果名称）
        if (judgeEffectName) {
            judgeInfo.textContent = \`\${player.name} 正在进行【\${judgeEffectName}】判定\`;
            judgeInfo.style.display = 'block';
        } else {
            judgeInfo.style.display = 'none';
        }
        
        judgeCardFront.innerHTML = this.renderCardFront(card);
        
        judgeCard.classList.remove('flipped');
        judgeResult.style.display = 'none';
        
        container.classList.add('show');
        
        await Utils.delay(500);
        
        judgeCard.classList.add('flipped');
        
        await Utils.delay(2500);
        
        let finalResultMessage = resultMessage;
        if (!finalResultMessage) {
            const suitColor = (typeof card.suit === 'object' ? card.suit.color : null) === 'red' ? '#e74c3c' : '#2c3e50';
            const suitSymbol = typeof card.suit === 'object' ? card.suit.name : card.suit;
            finalResultMessage = \`<span class="judge-suit-color" style="color:\${suitColor}">\${suitSymbol}\${card.rank}</span>\`;
        }
        
        judgeResult.innerHTML = finalResultMessage;
        judgeResult.className = 'judge-result judge-show-suit';
        judgeResult.style.display = 'block';
        
        await Utils.delay(500);
        
        judgeCard.classList.add('warning');
        await Utils.delay(500);
        judgeCard.classList.remove('warning');
        judgeResult.style.display = 'none';

        container.classList.remove('show');

        this.log(\`判定结果：（\${card.suit.name} \${card.rank}）【\${card.name}】\`, 'system');`;

const newJudgeDom = `        // 统一判定动画入口（包含闪电 warning 动画）
        const _judgeResultMessage = resultMessage || (() => {
            const suitColor = (typeof card.suit === 'object' ? card.suit.color : null) === 'red' ? '#e74c3c' : '#2c3e50';
            const suitSymbol = typeof card.suit === 'object' ? card.suit.name : card.suit;
            return \`<span class="judge-suit-color" style="color:\${suitColor}">\${suitSymbol}\${card.rank}</span>\`;
        })();
        await this.skillAnimationManager.playJudgeAnimation(player, card, {
            judgeEffectName,
            flipDelay: 500,
            resultDelay: 2500,
            cleanupDelay: 0,  // playJudgeAnimation 内部会处理 cleanup, 这里不再重复
            resultMessage: _judgeResultMessage,
            showResult: true,
            withWarning: true,
            warningDelay: 500
        });

        this.log(\`判定结果：（\${card.suit.name} \${card.rank}）【\${card.name}】\`, 'system');`;

if (gameContent.includes(oldJudgeDom)) {
    gameContent = gameContent.replace(oldJudgeDom, newJudgeDom);
    console.log(`[+] judge() 中判定动画 → 统一入口（带 warning）`);
} else {
    console.error('  [ERROR] 未找到 oldJudgeDom');
    process.exit(1);
}

// --- 2.3 替换 executeDingpin 中判定动画 (L7066-7087) ---
const oldGameDingpinDom = `        const container = document.getElementById('judge-animation-container');
        const judgeCardEl = document.getElementById('judge-card');
        const judgeCardFront = document.getElementById('judge-card-front');
        const judgeResult = document.getElementById('judge-result');
        const judgeInfo = document.getElementById('judge-info');
        
        if (container && judgeCardEl && judgeCardFront) {
            // 设置判定信息
            if (judgeInfo) {
                judgeInfo.textContent = \`\${player.name} 正在进行【定品】判定\`;
                judgeInfo.style.display = 'block';
            }
            
            judgeCardFront.innerHTML = this.renderCardFront(judgeCard);
            judgeCardEl.classList.remove('flipped');
            if (judgeResult) judgeResult.style.display = 'none';
            container.classList.add('show');
            
            await Utils.delay(500);
            judgeCardEl.classList.add('flipped');
            await Utils.delay(1500);
        }
        
        this.log(\`判定牌为【\${judgeCard.getFullName()}】\`, 'card');`;

const newGameDingpinDom = `        await this.skillAnimationManager.playJudgeAnimation(player, judgeCard, {
            judgeEffectName: '定品',
            showResult: false,
            flipDelay: 500,
            cleanupDelay: 2000
        });

        this.log(\`判定牌为【\${judgeCard.getFullName()}】\`, 'card');`;

if (gameContent.includes(oldGameDingpinDom)) {
    gameContent = gameContent.replace(oldGameDingpinDom, newGameDingpinDom);
    console.log(`[+] Game.js executeDingpin 判定动画 → 统一入口`);
} else {
    console.error('  [ERROR] 未找到 oldGameDingpinDom');
    process.exit(1);
}

// --- 2.4 executeDingpin 末尾的 `if (container) container.classList.remove('show');` 清理 ---
// 统一入口已经清理了, 删掉这行
const oldGameDingpinCleanup = `        
        if (container) container.classList.remove('show');
        this.clearSkillState();
        this.updateUI();
    }

    async activateLuanwu(player, skill) {`;

const newGameDingpinCleanup = `
        this.clearSkillState();
        this.updateUI();
    }

    async activateLuanwu(player, skill) {`;

if (gameContent.includes(oldGameDingpinCleanup)) {
    gameContent = gameContent.replace(oldGameDingpinCleanup, newGameDingpinCleanup);
    console.log(`[+] Game.js executeDingpin 末尾清理 → 移除 (统一入口已清理)`);
} else {
    console.error('  [ERROR] 未找到 oldGameDingpinCleanup');
    process.exit(1);
}

writeCRLF(gamePath, gameContent);

// =====================================================================
// Step 3: 同步 Game_check.js
// =====================================================================
console.log('\n===== Step 3: 同步 Game_check.js =====');
const gameCheckPath = path.join(ROOT, 'js/core/Game_check.js');
let gcContent = readLF(gameCheckPath);

if (gcContent.includes(oldShowJudgment)) {
    gcContent = gcContent.replace(oldShowJudgment, newShowJudgment);
    console.log(`[+] showJudgmentAnimation → thin wrapper`);
} else {
    console.error('  [ERROR] Game_check.js 未找到 oldShowJudgment');
    process.exit(1);
}

if (gcContent.includes(oldJudgeDom)) {
    gcContent = gcContent.replace(oldJudgeDom, newJudgeDom);
    console.log(`[+] judge() 中判定动画 → 统一入口`);
} else {
    console.error('  [ERROR] Game_check.js 未找到 oldJudgeDom');
    process.exit(1);
}

if (gcContent.includes(oldGameDingpinDom)) {
    gcContent = gcContent.replace(oldGameDingpinDom, newGameDingpinDom);
    console.log(`[+] Game_check.js executeDingpin 判定动画 → 统一入口`);
} else {
    console.error('  [ERROR] Game_check.js 未找到 oldGameDingpinDom');
    process.exit(1);
}

if (gcContent.includes(oldGameDingpinCleanup)) {
    gcContent = gcContent.replace(oldGameDingpinCleanup, newGameDingpinCleanup);
    console.log(`[+] Game_check.js executeDingpin 末尾清理 → 移除`);
} else {
    console.error('  [ERROR] Game_check.js 未找到 oldGameDingpinCleanup');
    process.exit(1);
}

writeCRLF(gameCheckPath, gcContent);

// =====================================================================
// Step 4: 重构 NetworkGameMixin.js
// =====================================================================
console.log('\n===== Step 4: 重构 NetworkGameMixin.js =====');
const ngmPath = path.join(ROOT, 'js/network/NetworkGameMixin.js');
let ngmContent = readLF(ngmPath);

const oldShowJudge = `    showJudgeAnimation(player, judgeCard, resultCard, judgeEffectName = null) {
        const container = document.getElementById('judge-animation-container');
        const judgeCardFront = document.getElementById('judge-card-front');
        const judgeInfo = document.getElementById('judge-info');
        const judgeCardEl = document.getElementById('judge-card');
        const judgeResult = document.getElementById('judge-result');

        if (!container || !judgeCardFront) return;

        const card = resultCard || judgeCard;
        if (!card) return;

        if (judgeEffectName) {
            judgeInfo.textContent = \`\${player.name} 正在进行【\${judgeEffectName}】判定\`;
            judgeInfo.style.display = 'block';
        } else {
            judgeInfo.textContent = \`\${player.name} 进行判定\`;
            judgeInfo.style.display = 'block';
        }

        judgeCardFront.innerHTML = this.game.renderCardFront(card);

        if (judgeCardEl) judgeCardEl.classList.remove('flipped');
        if (judgeResult) judgeResult.style.display = 'none';

        container.classList.add('show');

        setTimeout(() => {
            if (judgeCardEl) judgeCardEl.classList.add('flipped');
        }, 500);

        setTimeout(() => {
            if (judgeResult) {
                const suitSymbol = this._getSuitSymbol(card.suit);
                const rank = card.rank || card.number || '';
                judgeResult.textContent = \`\${suitSymbol}\${rank}\`;
                judgeResult.className = 'judge-result';
                judgeResult.style.display = 'block';
            }
        }, 1500);

        setTimeout(() => {
            container.classList.remove('show');
            if (judgeCardEl) judgeCardEl.classList.remove('flipped');
            if (judgeResult) judgeResult.style.display = 'none';
        }, 3500);
    }`;

const newShowJudge = `    showJudgeAnimation(player, judgeCard, resultCard, judgeEffectName = null) {
        const card = resultCard || judgeCard;
        if (!card) return;
        return this.game.skillAnimationManager.playJudgeAnimation(player, card, { judgeEffectName });
    }`;

if (ngmContent.includes(oldShowJudge)) {
    ngmContent = ngmContent.replace(oldShowJudge, newShowJudge);
    console.log(`[+] showJudgeAnimation → thin wrapper`);
} else {
    console.error('  [ERROR] 未找到 oldShowJudge');
    process.exit(1);
}

const oldShowJudgeResult = `    showJudgeResultAnimation(player, card, effective, judgeEffectName = null) {
        const container = document.getElementById('judge-animation-container');
        const judgeCardFront = document.getElementById('judge-card-front');
        const judgeInfo = document.getElementById('judge-info');
        const judgeCardEl = document.getElementById('judge-card');
        const judgeResult = document.getElementById('judge-result');

        if (!container) return;

        if (judgeEffectName) {
            judgeInfo.textContent = \`\${player?.name || '?'} 【\${judgeEffectName}】判定\${effective ? '生效' : '失效'}\`;
            judgeInfo.style.display = 'block';
        }

        judgeCardFront.innerHTML = this.game.renderCardFront(card);

        if (judgeCardEl) judgeCardEl.classList.add('flipped');

        if (judgeResult) {
            const suitSymbol = this._getSuitSymbol(card.suit);
            const rank = card.rank || card.number || '';
            judgeResult.textContent = \`\${suitSymbol}\${rank} \${effective ? '✓ 生效' : '✗ 失效'}\`;
            judgeResult.className = \`judge-result \${effective ? 'effective' : 'ineffective'}\`;
            judgeResult.style.display = 'block';
        }

        container.classList.add('show');

        setTimeout(() => {
            container.classList.remove('show');
            if (judgeCardEl) judgeCardEl.classList.remove('flipped');
            if (judgeResult) judgeResult.style.display = 'none';
            if (judgeInfo) judgeInfo.style.display = 'none';
        }, 2500);
    }`;

const newShowJudgeResult = `    showJudgeResultAnimation(player, card, effective, judgeEffectName = null) {
        return this.game.skillAnimationManager.playJudgeResultAnimation(player, card, effective, judgeEffectName);
    }`;

if (ngmContent.includes(oldShowJudgeResult)) {
    ngmContent = ngmContent.replace(oldShowJudgeResult, newShowJudgeResult);
    console.log(`[+] showJudgeResultAnimation → thin wrapper`);
} else {
    console.error('  [ERROR] 未找到 oldShowJudgeResult');
    process.exit(1);
}

writeCRLF(ngmPath, ngmContent);

// =====================================================================
// Step 5: 重构 Player.js executeDingpin
// =====================================================================
console.log('\n===== Step 5: 重构 Player.js =====');
const playerPath = path.join(ROOT, 'js/core/Player.js');
let playerContent = readLF(playerPath);

const oldPlayerDingpinDom = `        const container = document.getElementById('judge-animation-container');
        const judgeCardEl = document.getElementById('judge-card');
        const judgeCardFront = document.getElementById('judge-card-front');
        const judgeResult = document.getElementById('judge-result');
        const judgeInfo = document.getElementById('judge-info');

        if (container && judgeCardEl && judgeCardFront) {
            if (judgeInfo) {
                judgeInfo.textContent = \`\${this.name} 正在进行【定品】判定\`;
                judgeInfo.style.display = 'block';
            }

            judgeCardFront.innerHTML = game.renderCardFront(judgeCard);
            judgeCardEl.classList.remove('flipped');
            if (judgeResult) judgeResult.style.display = 'none';
            container.classList.add('show');

            await Utils.delay(500);
            judgeCardEl.classList.add('flipped');
            await Utils.delay(1500);
        }

        game.log(\`判定牌为【\${judgeCard.getFullName()}】\`, 'card');`;

const newPlayerDingpinDom = `        await game.skillAnimationManager.playJudgeAnimation(this, judgeCard, {
            judgeEffectName: '定品',
            showResult: false,
            flipDelay: 500,
            cleanupDelay: 2000
        });

        game.log(\`判定牌为【\${judgeCard.getFullName()}】\`, 'card');`;

if (playerContent.includes(oldPlayerDingpinDom)) {
    playerContent = playerContent.replace(oldPlayerDingpinDom, newPlayerDingpinDom);
    console.log(`[+] Player.js executeDingpin 判定动画 → 统一入口`);
} else {
    console.error('  [ERROR] Player.js 未找到 oldPlayerDingpinDom');
    process.exit(1);
}

// Player.js executeDingpin 末尾的 `if (container) container.classList.remove('show');` 清理
const oldPlayerDingpinCleanup = `        if (container) container.classList.remove('show');
        game.updateUI();

        if (hadOneCard) {
            await this.checkAndTriggerLianying(game);
        }

        skill.used++;
        return true;
    }`;

const newPlayerDingpinCleanup = `        game.updateUI();

        if (hadOneCard) {
            await this.checkAndTriggerLianying(game);
        }

        skill.used++;
        return true;
    }`;

if (playerContent.includes(oldPlayerDingpinCleanup)) {
    playerContent = playerContent.replace(oldPlayerDingpinCleanup, newPlayerDingpinCleanup);
    console.log(`[+] Player.js executeDingpin 末尾清理 → 移除`);
} else {
    console.error('  [ERROR] Player.js 未找到 oldPlayerDingpinCleanup');
    process.exit(1);
}

writeCRLF(playerPath, playerContent);

// =====================================================================
// Step 6: 重构 SkillManager.js (executeQianxi + executeDingpin)
// =====================================================================
console.log('\n===== Step 6: 重构 SkillManager.js =====');
const smPath = path.join(ROOT, 'js/managers/SkillManager.js');
let smContent = readLF(smPath);

// --- 6.1 executeQianxi ---
const oldQianxiDom = `        // 展示判定动画
        const container = document.getElementById('judge-animation-container');
        const judgeCardEl = document.getElementById('judge-card');
        const judgeCardFront = document.getElementById('judge-card-front');
        const judgeResult = document.getElementById('judge-result');
        const judgeInfo = document.getElementById('judge-info');
        
        if (container && judgeCardEl && judgeCardFront) {
            // 设置判定信息
            if (judgeInfo) {
                judgeInfo.textContent = \`\${source.name} 正在进行【潜袭】判定\`;
                judgeInfo.style.display = 'block';
            }
            
            judgeCardFront.innerHTML = game.renderCardFront(judgeCard);
            judgeCardEl.classList.remove('flipped');
            if (judgeResult) judgeResult.style.display = 'none';
            container.classList.add('show');
            
            await Utils.delay(500);
            judgeCardEl.classList.add('flipped');
            await Utils.delay(1000);
        }
        
        game.log(\`\${source.name} 的判定牌为【\${judgeCard.getFullName()}】\`, 'card');`;

const newQianxiDom = `        await this.game.skillAnimationManager.playJudgeAnimation(source, judgeCard, {
            judgeEffectName: '潜袭',
            showResult: false,
            flipDelay: 500,
            cleanupDelay: 1500
        });

        game.log(\`\${source.name} 的判定牌为【\${judgeCard.getFullName()}】\`, 'card');`;

if (smContent.includes(oldQianxiDom)) {
    smContent = smContent.replace(oldQianxiDom, newQianxiDom);
    console.log(`[+] executeQianxi 判定动画 → 统一入口`);
} else {
    console.error('  [ERROR] SkillManager.js 未找到 oldQianxiDom');
    process.exit(1);
}

// Qianxi 中的 container / judgeResult 后续使用 (在条件分支里) 需删除
// Qianxi 用了 `container` 和 `judgeResult` 在后续的 `if (judgeResult) { ... }` 中
// 改造: 把这些清理代码也移除
const oldQianxiResult = `        // 判定结果不为红桃则减体力上限并防止伤害
        if (judgeCard.suit !== SUITS.HEART) {
            target.maxHp = Math.max(1, target.maxHp - 1);
            if (target.hp > target.maxHp) {
                target.hp = target.maxHp;
            }
            game.log(\`\${target.name} 的体力上限减1，当前体力上限为\${target.maxHp}\`, 'damage');
            
            if (judgeResult) {
                judgeResult.textContent = '判定成功！体力上限减1';
                judgeResult.style.display = 'block';
                await Utils.delay(1500);
            }
            
            if (container) container.classList.remove('show');
            game.updateUI();
            // 返回cancelled: true表示防止此伤害
            return { success: true, reducedMaxHp: true, cancelled: true };
        } else {
            game.log('判定结果为红桃，【潜袭】失效', 'info');
            
            if (judgeResult) {
                judgeResult.textContent = '判定失败！红桃';
                judgeResult.style.display = 'block';
                await Utils.delay(1500);
            }
            
            if (container) container.classList.remove('show');
            return { success: false };
        }
    }`;

// 把结果展示也用统一入口，但用 setTimeout 模拟更快
const newQianxiResult = `        // 判定结果展示（用统一入口的 resultMessage 选项）
        const _qianxiResultMsg = judgeCard.suit !== SUITS.HEART
            ? '判定成功！体力上限减1'
            : '判定失败！红桃';
        await this.game.skillAnimationManager.playJudgeAnimation(source, judgeCard, {
            judgeEffectName: '潜袭',
            showResult: true,
            flipDelay: 0,         // 立即翻牌 (已经翻过了)
            resultDelay: 0,        // 立即显示结果
            cleanupDelay: 1500,
            resultMessage: _qianxiResultMsg
        });

        // 判定结果不为红桃则减体力上限并防止伤害
        if (judgeCard.suit !== SUITS.HEART) {
            target.maxHp = Math.max(1, target.maxHp - 1);
            if (target.hp > target.maxHp) {
                target.hp = target.maxHp;
            }
            game.log(\`\${target.name} 的体力上限减1，当前体力上限为\${target.maxHp}\`, 'damage');
            game.updateUI();
            // 返回cancelled: true表示防止此伤害
            return { success: true, reducedMaxHp: true, cancelled: true };
        } else {
            game.log('判定结果为红桃，【潜袭】失效', 'info');
            return { success: false };
        }
    }`;

if (smContent.includes(oldQianxiResult)) {
    smContent = smContent.replace(oldQianxiResult, newQianxiResult);
    console.log(`[+] executeQianxi 判定结果展示 → 统一入口`);
} else {
    console.error('  [ERROR] SkillManager.js 未找到 oldQianxiResult');
    process.exit(1);
}

// --- 6.2 executeDingpin ---
const oldSmDingpinDom = `        const container = document.getElementById('judge-animation-container');
        const judgeCardEl = document.getElementById('judge-card');
        const judgeCardFront = document.getElementById('judge-card-front');
        const judgeResult = document.getElementById('judge-result');
        const judgeInfo = document.getElementById('judge-info');
        
        if (container && judgeCardEl && judgeCardFront) {
            // 设置判定信息
            if (judgeInfo) {
                judgeInfo.textContent = \`\${player.name} 正在进行【定品】判定\`;
                judgeInfo.style.display = 'block';
            }
            
            judgeCardFront.innerHTML = game.renderCardFront(judgeCard);
            judgeCardEl.classList.remove('flipped');
            if (judgeResult) judgeResult.style.display = 'none';
            container.classList.add('show');
            
            await Utils.delay(500);
            judgeCardEl.classList.add('flipped');
            await Utils.delay(1000);
        }
        
        game.log(\`判定牌为【\${judgeCard.getFullName()}】\`, 'card');`;

const newSmDingpinDom = `        await this.game.skillAnimationManager.playJudgeAnimation(player, judgeCard, {
            judgeEffectName: '定品',
            showResult: false,
            flipDelay: 500,
            cleanupDelay: 1500
        });

        game.log(\`判定牌为【\${judgeCard.getFullName()}】\`, 'card');`;

if (smContent.includes(oldSmDingpinDom)) {
    smContent = smContent.replace(oldSmDingpinDom, newSmDingpinDom);
    console.log(`[+] executeDingpin (SkillManager) 判定动画 → 统一入口`);
} else {
    console.error('  [ERROR] SkillManager.js 未找到 oldSmDingpinDom');
    process.exit(1);
}

// SkillManager.js executeDingpin 末尾的清理 + 结果展示
const oldSmDingpinResult = `        if (isBlack) {
            const lostHp = target.maxHp - target.hp;
            target.draw(game.deck, lostHp, game);
            game.log(\`\${target.name} 摸了\${lostHp}张牌\`, 'card');
            
            if (!player.dingpinUsedOnTargets) {
                player.dingpinUsedOnTargets = [];
            }
            player.dingpinUsedOnTargets.push(target.id);
            
            if (judgeResult) {
                judgeResult.textContent = \`判定成功！\${target.name}摸\${lostHp}张牌\`;
                judgeResult.style.display = 'block';
                await Utils.delay(1500);
            }
        } else {
            player.flip();
            game.log(\`\${player.name} 的武将牌被翻面\`, 'system');
            
            if (judgeResult) {
                judgeResult.textContent = '判定失败！翻面';
                judgeResult.style.display = 'block';
                await Utils.delay(1500);
            }
        }
        
        if (container) container.classList.remove('show');
        game.updateUI();
        return { success: true };
    }`;

const newSmDingpinResult = `        if (isBlack) {
            const lostHp = target.maxHp - target.hp;
            target.draw(game.deck, lostHp, game);
            game.log(\`\${target.name} 摸了\${lostHp}张牌\`, 'card');

            if (!player.dingpinUsedOnTargets) {
                player.dingpinUsedOnTargets = [];
            }
            player.dingpinUsedOnTargets.push(target.id);

            // 判定结果展示（用统一入口的 resultMessage）
            await this.game.skillAnimationManager.playJudgeAnimation(player, judgeCard, {
                judgeEffectName: '定品',
                showResult: true,
                flipDelay: 0,
                resultDelay: 0,
                cleanupDelay: 1500,
                resultMessage: \`判定成功！\${target.name}摸\${lostHp}张牌\`
            });
        } else {
            player.flip();
            game.log(\`\${player.name} 的武将牌被翻面\`, 'system');

            await this.game.skillAnimationManager.playJudgeAnimation(player, judgeCard, {
                judgeEffectName: '定品',
                showResult: true,
                flipDelay: 0,
                resultDelay: 0,
                cleanupDelay: 1500,
                resultMessage: '判定失败！翻面'
            });
        }

        game.updateUI();
        return { success: true };
    }`;

if (smContent.includes(oldSmDingpinResult)) {
    smContent = smContent.replace(oldSmDingpinResult, newSmDingpinResult);
    console.log(`[+] executeDingpin (SkillManager) 判定结果展示 → 统一入口`);
} else {
    console.error('  [ERROR] SkillManager.js 未找到 oldSmDingpinResult');
    process.exit(1);
}

writeCRLF(smPath, smContent);

console.log('\n===== 全部完成 =====');
