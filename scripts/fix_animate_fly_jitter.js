#!/usr/bin/env node
// 修复 animateCardFlyFromTo(playerEl, playerEl, 900) 原地抖动 BUG
//
// BUG 分析:
//   当 fromElement === toElement (同一 DOM 元素) 时:
//   1. flying-card 在 startX/Y 位置被 append
//   2. 100ms 后, left/top 被设置到 endX/Y (与 startX/Y 相同)
//   3. 由于 .flying-card 的 CSS 有 `transition: all 0.8s`, 即便 left/top 值不变,
//      浏览器仍会触发 transition, 导致飞行卡牌先 reset transform 再尝试设置 → 视觉抖动
//   4. 然后添加 .card-highlight (box-shadow) → 又一次 style 突变
//   5. 等 duration 900ms 后, 缩放 + 淡出
//
// 修复方案:
//   在 animateCardFlyFromTo 中检测 fromElement === toElement (同元素),
//   走"原地高亮+淡出"路径: 不重复设置 left/top, 立即添加 highlight, 等待 duration 后淡出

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

// =====================================================================
// GameUI.js
// =====================================================================
console.log('===== 修复 GameUI.js animateCardFlyFromTo =====');
const uiPath = path.join(ROOT, 'js/core/GameUI.js');
let uiContent = readLF(uiPath);

const oldImpl = `    async animateCardFlyFromTo(card, fromElement, toElement, duration = 1000) {
        const g = this.game;
        return new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer || !fromElement || !toElement) {
                resolve();
                return;
            }
            
            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';
            
            flyingCard.innerHTML = this.renderCardFront(card);
            
            const fromRect = fromElement.getBoundingClientRect();
            const toRect = toElement.getBoundingClientRect();
            
            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const endX = toRect.left + toRect.width / 2 - 40;
            const endY = toRect.top + toRect.height / 2 - 56;
            
            flyingCard.style.left = \`\${startX}px\`;
            flyingCard.style.top = \`\${startY}px\`;
            
            animationLayer.appendChild(flyingCard);
            
            setTimeout(() => {
                flyingCard.style.left = \`\${endX}px\`;
                flyingCard.style.top = \`\${endY}px\`;
                flyingCard.classList.add('card-highlight');
                
                setTimeout(() => {
                    flyingCard.style.transform = 'scale(0.5)';
                    flyingCard.style.opacity = '0';
                    
                    setTimeout(() => {
                        flyingCard.remove();
                        resolve();
                    }, 600);
                }, duration);
            }, 100);
        });
    }`;

const newImpl = `    async animateCardFlyFromTo(card, fromElement, toElement, duration = 1000) {
        const g = this.game;
        return new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer || !fromElement || !toElement) {
                resolve();
                return;
            }

            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';

            flyingCard.innerHTML = this.renderCardFront(card);

            const fromRect = fromElement.getBoundingClientRect();
            const toRect = toElement.getBoundingClientRect();

            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const endX = toRect.left + toRect.width / 2 - 40;
            const endY = toRect.top + toRect.height / 2 - 56;

            // ⭐ 修复 原地抖动 BUG: 检测同元素 / 同位置, 走原地高亮路径
            // 不重复设置 left/top (会触发 .flying-card 的 transition: all 0.8s 导致视觉抖动)
            const isSameElement = fromElement === toElement;
            const isSamePosition = Math.abs(startX - endX) < 1 && Math.abs(startY - endY) < 1;

            if (isSameElement || isSamePosition) {
                // 原地高亮 + 淡出: 位置不动, 仅显示 + 高亮 + 缩放淡出
                flyingCard.style.left = \`\${startX}px\`;
                flyingCard.style.top = \`\${startY}px\`;
                // 关闭 transition 防止任何 left/top 抖动
                flyingCard.style.transition = 'none';
                animationLayer.appendChild(flyingCard);

                // 下一帧添加高亮 (避免首次渲染 + 高亮同时发生)
                requestAnimationFrame(() => {
                    flyingCard.classList.add('card-highlight');
                });

                // 等待 duration 后淡出
                setTimeout(() => {
                    // 用 transition 控制缩放+淡出
                    flyingCard.style.transition = 'transform 0.6s ease, opacity 0.6s ease';
                    flyingCard.style.transform = 'scale(0.5)';
                    flyingCard.style.opacity = '0';
                    setTimeout(() => {
                        flyingCard.remove();
                        resolve();
                    }, 600);
                }, duration);
                return;
            }

            // 正常飞行路径: 起点 → 终点 → 高亮 → 缩放淡出
            flyingCard.style.left = \`\${startX}px\`;
            flyingCard.style.top = \`\${startY}px\`;

            animationLayer.appendChild(flyingCard);

            setTimeout(() => {
                flyingCard.style.left = \`\${endX}px\`;
                flyingCard.style.top = \`\${endY}px\`;
                flyingCard.classList.add('card-highlight');

                setTimeout(() => {
                    flyingCard.style.transform = 'scale(0.5)';
                    flyingCard.style.opacity = '0';

                    setTimeout(() => {
                        flyingCard.remove();
                        resolve();
                    }, 600);
                }, duration);
            }, 100);
        });
    }`;

if (uiContent.includes(oldImpl)) {
    uiContent = uiContent.replace(oldImpl, newImpl);
    console.log('[+] animateCardFlyFromTo 修复 (同元素走原地高亮路径)');
} else {
    console.error('  [ERROR] 未找到 oldImpl');
    process.exit(1);
}

writeCRLF(uiPath, uiContent);
console.log('===== 完成 =====');
