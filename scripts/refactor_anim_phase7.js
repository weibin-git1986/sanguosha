#!/usr/bin/env node
// 阶段 7：拼点/横置/重置 动画统一到 SkillAnimationManager
// 1) 4 个方法从 Game.js 搬到 SkillAnimationManager.js
// 2) Game.js / Game_check.js 改为 thin wrapper
// 3) 调用方零修改

const fs = require('fs');
const path = require('path');

const ROOT = 'e:/WB/CODE/kimi_sanguosha';

function readLF(p) { return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); }
function writeCRLF(p, lfContent) {
    const crlf = lfContent.replace(/\n/g, '\r\n');
    fs.writeFileSync(p, crlf, 'utf8');
    const lines = crlf.split('\r\n').length - 1;
    console.log(`[ok] ${path.relative(ROOT, p)}: ${lines} lines, ${crlf.length} bytes`);
}

function replaceLineRange(lfContent, start, end, replacement, label) {
    const lines = lfContent.split('\n');
    if (lines[start - 1] === undefined) {
        console.error(`  [ERROR] L${start} 不存在`);
        return lfContent;
    }
    if (lines[end - 1] === undefined) {
        console.error(`  [ERROR] L${end} 不存在`);
        return lfContent;
    }
    const newLines = [
        ...lines.slice(0, start - 1),
        ...replacement.split('\n'),
        ...lines.slice(end)
    ];
    console.log(`  [+] ${label}: 替换 L${start}-L${end} (${end - start + 1} 行 → ${replacement.split('\n').length} 行)`);
    return newLines.join('\n');
}

// =============================================================
// 1) SkillAnimationManager.js — 插入 4 个新方法（在 class 闭合前）
// =============================================================
function addMethodsToSkillAnimationManager() {
    const filePath = path.join(ROOT, 'js/managers/SkillAnimationManager.js');
    let content = readLF(filePath);
    let lines = content.split('\n');
    console.log(`  当前总行数: ${lines.length}`);

    // 校验：class 闭合
    // 先找 class close 位置：playTeamFormationAnimation 方法结束 + 4 空格 } + 空行 + module.exports
    let classCloseIdx = -1;
    for (let i = 0; i < lines.length; i++) {
        if (lines[i] === '}' && lines[i+1] === '' && lines[i+2] && lines[i+2].startsWith('if (typeof module')) {
            classCloseIdx = i + 1;  // 1-based L = 0-based i + 1
            break;
        }
    }
    if (classCloseIdx < 0) {
        console.error('  [ERROR] 未找到 class 闭合位置');
        return;
    }
    console.log(`  class 闭合在 L${classCloseIdx}`);
    // 插入位置：classCloseIdx 之前（即 L${classCloseIdx-1} 之后）
    const insertBefore = classCloseIdx - 1;  // 0-based

    // 4 个新方法（移自 Game.js 7403-7513, 11142-11260）
    // 修改要点：
    // 1. playPindianAnimation / showPindianResult：使用全局 SUITS, GAME_CONSTANTS, soundManager
    // 2. playChainBindAnimation / playChainUnbindAnimation：使用 this.game.getPlayerElement(player)
    const newMethods = `
    // ==================== 拼点动画（从 Game.js 移入，2026-06-07 阶段 7）====================
    async playPindianAnimation(initiator, target, initiatorCard, targetCard, skillName) {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'pindian-overlay';
            document.body.appendChild(overlay);

            const container = document.createElement('div');
            container.className = 'pindian-container';

            const suitMap = {
                'spade': SUITS.SPADE,
                'heart': SUITS.HEART,
                'club': SUITS.CLUB,
                'diamond': SUITS.DIAMOND
            };

            const initiatorSuit = suitMap[initiatorCard.suit] || SUITS.SPADE;
            const targetSuit = suitMap[targetCard.suit] || SUITS.SPADE;

            const initiatorArea = document.createElement('div');
            initiatorArea.className = 'pindian-player';
            const initiatorTypeKey = (initiatorCard.type || 'basic').toUpperCase();
            const initiatorTypeIcon = GAME_CONSTANTS.CARD_TYPE_ICONS[initiatorTypeKey] || '';
            initiatorArea.innerHTML = \`
                <div class="pindian-player-name">\${initiator.name}</div>
                <div class="pindian-card left" id="pindian-card-initiator">
                    <div class="pindian-card-front">
                        <div class="pindian-card-suit \${initiatorSuit.color}">\${initiatorSuit.name}</div>
                        <div class="pindian-card-rank">\${initiatorCard.rank}</div>
                        <div class="pindian-card-name">\${initiatorCard.name}</div>
                        <div class="pindian-card-type">\${initiatorTypeIcon}</div>
                    </div>
                    <div class="pindian-card-back" style="background: url('images/cards/kapaibeimian.jpg') center/cover; border-radius: 10px;"></div>
                </div>
            \`;

            const vsArea = document.createElement('div');
            vsArea.className = 'pindian-vs';
            vsArea.textContent = 'VS';

            const targetArea = document.createElement('div');
            targetArea.className = 'pindian-player';
            const targetTypeKey = (targetCard.type || 'basic').toUpperCase();
            const targetTypeIcon = GAME_CONSTANTS.CARD_TYPE_ICONS[targetTypeKey] || '';
            targetArea.innerHTML = \`
                <div class="pindian-player-name">\${target.name}</div>
                <div class="pindian-card right" id="pindian-card-target">
                    <div class="pindian-card-front">
                        <div class="pindian-card-suit \${targetSuit.color}">\${targetSuit.name}</div>
                        <div class="pindian-card-rank">\${targetCard.rank}</div>
                        <div class="pindian-card-name">\${targetCard.name}</div>
                        <div class="pindian-card-type">\${targetTypeIcon}</div>
                    </div>
                    <div class="pindian-card-back" style="background: url('images/cards/kapaibeimian.jpg') center/cover; border-radius: 10px;"></div>
                </div>
            \`;

            container.appendChild(initiatorArea);
            container.appendChild(vsArea);
            container.appendChild(targetArea);
            document.body.appendChild(container);

            soundManager.playSkill();

            setTimeout(() => {
                const initiatorCardEl = document.getElementById('pindian-card-initiator');
                const targetCardEl = document.getElementById('pindian-card-target');
                if (initiatorCardEl) initiatorCardEl.classList.add('flipped');
                if (targetCardEl) targetCardEl.classList.add('flipped');

                soundManager.playConfirm();
            }, 800);

            setTimeout(() => {
                overlay.remove();
                container.remove();
                resolve(true);
            }, 2500);
        });
    }

    async showPindianResult(winner, isTie, initiator, target) {
        return new Promise((resolve) => {
            const resultEl = document.createElement('div');
            resultEl.className = 'pindian-result';

            if (isTie) {
                resultEl.classList.add('tie');
                resultEl.textContent = '平局！';
            } else if (winner && initiator && winner.name === initiator.name) {
                resultEl.classList.add('win');
                resultEl.textContent = \`\${initiator.name} 胜！\`;
            } else {
                resultEl.classList.add('lose');
                resultEl.textContent = \`\${target.name} 胜！\`;
            }

            document.body.appendChild(resultEl);

            if (isTie) {
                soundManager.playCancel();
            } else {
                soundManager.playVictory();
            }

            setTimeout(() => {
                resultEl.remove();
                resolve(true);
            }, 1500);
        });
    }

    // ==================== 横置/重置 动画（从 Game.js 移入，2026-06-07 阶段 7）====================
    async playChainBindAnimation(player) {
        return new Promise((resolve) => {
            const panel = this.game.getPlayerElement(player);
            if (!panel) {
                resolve();
                return;
            }

            const avatar = panel.querySelector('.player-header');
            if (!avatar) {
                resolve();
                return;
            }

            const chainOverlay = document.createElement('div');
            chainOverlay.className = 'chain-bind-overlay';
            chainOverlay.innerHTML = '⛓';
            chainOverlay.style.cssText = \`
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%) scale(3);
                font-size: 60px;
                color: #ff5722;
                text-shadow: 0 0 20px rgba(255, 87, 34, 0.8);
                z-index: 100;
                pointer-events: none;
                opacity: 0;
                animation: chain-bind 0.8s ease-out forwards;
            \`;

            avatar.style.position = 'relative';
            avatar.appendChild(chainOverlay);

            soundManager.playSkill();

            setTimeout(() => {
                if (chainOverlay.parentNode) {
                    chainOverlay.remove();
                }
                resolve();
            }, 800);
        });
    }

    async playChainUnbindAnimation(player) {
        return new Promise((resolve) => {
            const panel = this.game.getPlayerElement(player);
            if (!panel) {
                resolve();
                return;
            }

            const avatar = panel.querySelector('.player-header');
            if (!avatar) {
                resolve();
                return;
            }

            const unbindEffect = document.createElement('div');
            unbindEffect.className = 'chain-unbind-effect';
            unbindEffect.innerHTML = '⛓💥';
            unbindEffect.style.cssText = \`
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%) scale(1);
                font-size: 40px;
                z-index: 100;
                pointer-events: none;
                opacity: 1;
                animation: chain-unbind 0.6s ease-in forwards;
            \`;

            avatar.style.position = 'relative';
            avatar.appendChild(unbindEffect);

            for (let i = 0; i < 4; i++) {
                const fragment = document.createElement('div');
                fragment.innerHTML = '⛓';
                fragment.style.cssText = \`
                    position: absolute;
                    top: 50%;
                    left: 50%;
                    font-size: 20px;
                    color: #ff5722;
                    z-index: 99;
                    pointer-events: none;
                    opacity: 1;
                    transform: translate(-50%, -50%);
                \`;
                avatar.appendChild(fragment);

                const angle = (i * 90) * Math.PI / 180;
                const distance = 50 + Math.random() * 30;
                const tx = Math.cos(angle) * distance;
                const ty = Math.sin(angle) * distance;

                fragment.animate([
                    { transform: 'translate(-50%, -50%) scale(1) rotate(0deg)', opacity: 1 },
                    { transform: \`translate(calc(-50% + \${tx}px), calc(-50% + \${ty}px)) scale(0.5) rotate(\${Math.random() * 360}deg)\`, opacity: 0 }
                ], {
                    duration: 800,
                    easing: 'ease-out',
                    fill: 'forwards'
                });
            }

            soundManager.playCancel();

            setTimeout(() => {
                if (unbindEffect.parentNode) {
                    unbindEffect.remove();
                }
                avatar.querySelectorAll('.chain-unbind-effect').forEach(el => el.remove());
                resolve();
            }, 800);
        });
    }
`;

    // 插入位置：classCloseIdx 之前（0-based splice index = classCloseIdx - 1 = insertBefore）
    lines.splice(insertBefore, 0, ...newMethods.split('\n'));
    content = lines.join('\n');
    writeCRLF(filePath, content);
}

// =============================================================
// 2) Game.js / Game_check.js — 4 个方法替换为 thin wrapper
// =============================================================
function fixGameFile(filePath) {
    let content = readLF(filePath);
    const lines = content.split('\n');
    console.log(`  当前总行数: ${lines.length}`);

    // 校验锚点
    function check(lineNo, expectedSubstr) {
        const actual = lines[lineNo - 1];
        if (!actual || !actual.includes(expectedSubstr)) {
            console.error(`  [ERROR] L${lineNo} 不含 "${expectedSubstr}": ${actual}`);
            return false;
        }
        return true;
    }

    let ok = true;
    ok &= check(7403, 'async playPindianAnimation(initiator, target, initiatorCard, targetCard, skillName) {');
    ok &= check(7482, '}');  // close of playPindianAnimation function (4-space)
    ok &= check(7484, 'async showPindianResult(winner, isTie, initiator, target) {');
    ok &= check(7513, '}');  // close of showPindianResult function (4-space)
    ok &= check(11142, 'async playChainBindAnimation(player) {');
    ok &= check(11185, '}');  // close of playChainBindAnimation function (4-space)
    ok &= check(11187, 'async playChainUnbindAnimation(player) {');
    ok &= check(11260, '}');  // close of playChainUnbindAnimation function (4-space)
    if (!ok) {
        console.error('行号校验失败，中止');
        return;
    }

    // Thin wrapper templates
    const wrapperPindian = `    async playPindianAnimation(initiator, target, initiatorCard, targetCard, skillName) {
        return this.skillAnimationManager.playPindianAnimation(initiator, target, initiatorCard, targetCard, skillName);
    }`;

    const wrapperPindianResult = `    async showPindianResult(winner, isTie, initiator, target) {
        return this.skillAnimationManager.showPindianResult(winner, isTie, initiator, target);
    }`;

    const wrapperChainBind = `    async playChainBindAnimation(player) {
        return this.skillAnimationManager.playChainBindAnimation(player);
    }`;

    const wrapperChainUnbind = `    async playChainUnbindAnimation(player) {
        return this.skillAnimationManager.playChainUnbindAnimation(player);
    }`;

    // 从大到小替换（避免行号偏移）
    content = replaceLineRange(content, 11187, 11260, wrapperChainUnbind, 'playChainUnbindAnimation');
    content = replaceLineRange(content, 11142, 11185, wrapperChainBind, 'playChainBindAnimation');
    content = replaceLineRange(content, 7484, 7513, wrapperPindianResult, 'showPindianResult');
    content = replaceLineRange(content, 7403, 7482, wrapperPindian, 'playPindianAnimation');

    writeCRLF(filePath, content);
}

// =============================================================
// 主流程
// =============================================================
console.log('===== 阶段 7：拼点/横置/重置 动画统一 =====\n');
console.log('--- 1) SkillAnimationManager.js 添加 4 个方法 ---');
addMethodsToSkillAnimationManager();

console.log('\n--- 2) Game.js 替换为 thin wrapper ---');
fixGameFile(path.join(ROOT, 'js/core/Game.js'));

console.log('\n--- 3) Game_check.js 替换为 thin wrapper ---');
fixGameFile(path.join(ROOT, 'js/core/Game_check.js'));

console.log('\n===== 完成 =====');
