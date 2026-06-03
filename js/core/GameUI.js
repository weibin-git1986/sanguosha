// 游戏 UI 渲染 — 从 Game.js 拆分出的渲染层
// 纯 DOM/视觉操作，不修改游戏状态

class GameUI {
    constructor(game) {
        this.game = game;
    }

    // ========== 卡牌渲染 ==========

    renderCardFront(card) {
        if (!card) return '<div class="card-placeholder">?</div>';
        const suitSymbols = { heart: '♥', spade: '♠', club: '♣', diamond: '♦' };
        const suitColors = { heart: 'red', diamond: 'red', spade: 'black', club: 'black' };
        const suitSymbol = suitSymbols[card.suit] || '?';
        const suitColor = suitColors[card.suit] || 'black';
        const rank = card.rank || '?';
        const name = card.name || '未知';
        const displayName = name.length > 4 ? name.substring(0, 3) + '...' : name;

        return `
            <div class="card-front">
                <div class="card-corner top-left ${suitColor}">
                    <span class="card-rank">${rank}</span>
                    <span class="card-suit">${suitSymbol}</span>
                </div>
                <div class="card-center ${suitColor}">
                    <div class="card-center-suit">${suitSymbol}</div>
                    <div class="card-name">${displayName}</div>
                </div>
                <div class="card-corner bottom-right ${suitColor}">
                    <span class="card-rank">${rank}</span>
                    <span class="card-suit">${suitSymbol}</span>
                </div>
            </div>`;
    }

    renderCardBack() {
        return `<div class="card-back" style="background: url('images/cards/kapaibeimian.jpg') center/cover;"></div>`;
    }

    // ========== 动画 ==========

    animateDrawCard(player, count) {
        const deckArea = document.getElementById('deck-area');
        const playerElement = this._getPlayerElement(player);
        if (!deckArea || !playerElement) return;

        const deckRect = deckArea.getBoundingClientRect();
        const playerRect = playerElement.getBoundingClientRect();

        for (let i = 0; i < count; i++) {
            setTimeout(() => {
                const flyingCard = document.createElement('div');
                flyingCard.className = 'card-draw-flying';
                const startX = deckRect.left + deckRect.width / 2 - 40;
                const startY = deckRect.top + deckRect.height / 2 - 56;
                const endX = playerRect.left + playerRect.width / 2 - 40;
                const endY = playerRect.top + playerRect.height / 2 - 56;

                flyingCard.style.cssText = `
                    position: fixed; width: 80px; height: 112px;
                    background: linear-gradient(145deg, #f5f5dc, #e8dcc0);
                    border: 2px solid #8b4513; border-radius: 8px;
                    z-index: 1000; pointer-events: none;
                    left: ${startX}px; top: ${startY}px;
                    transition: all 0.6s ease-in-out;
                    box-shadow: 0 5px 20px rgba(0,0,0,0.4);
                `;
                flyingCard.innerHTML = `<div style="width:100%;height:100%;background:url('images/cards/kapaibeimian.jpg') center/cover;border-radius:6px;"></div>`;
                document.body.appendChild(flyingCard);

                requestAnimationFrame(() => {
                    flyingCard.style.left = `${endX}px`;
                    flyingCard.style.top = `${endY}px`;
                    flyingCard.style.transform = 'scale(0.8)';
                    flyingCard.style.opacity = '0';
                });

                setTimeout(() => {
                    if (flyingCard.parentNode) flyingCard.remove();
                }, 700);
            }, i * 150);
        }
    }

    animateCardToDeck(card, playerIndex) {
        const playerEl = document.querySelector(`.player-area[data-index="${playerIndex}"]`);
        const deckArea = document.getElementById('deck-area');
        if (!playerEl || !deckArea) return;

        const fromRect = playerEl.getBoundingClientRect();
        const toRect = deckArea.getBoundingClientRect();
        const flyingCard = document.createElement('div');
        flyingCard.className = 'flying-card';
        flyingCard.innerHTML = this.renderCardFront(card);
        flyingCard.style.cssText = `
            position: fixed; left: ${fromRect.left + fromRect.width/2 - 40}px;
            top: ${fromRect.top + fromRect.height/2 - 56}px;
            z-index: 1000; pointer-events: none;
            transition: all 0.5s ease-in-out;
        `;
        document.body.appendChild(flyingCard);

        requestAnimationFrame(() => {
            flyingCard.style.left = `${toRect.left + toRect.width/2 - 40}px`;
            flyingCard.style.top = `${toRect.top + toRect.height/2 - 56}px`;
            flyingCard.style.transform = 'scale(0.5)';
            flyingCard.style.opacity = '0';
        });

        setTimeout(() => { if (flyingCard.parentNode) flyingCard.remove(); }, 600);
    }

    // ========== 提示和阶段显示 ==========

    showTip(message) {
        const existing = document.getElementById('game-tip');
        if (existing) existing.remove();

        const tip = document.createElement('div');
        tip.id = 'game-tip';
        tip.textContent = message;
        tip.style.cssText = `
            position: fixed; top: 20%; left: 50%; transform: translate(-50%, -50%);
            background: rgba(0,0,0,0.85); color: #ffd700;
            padding: 12px 24px; border-radius: 8px;
            font-size: 18px; z-index: 2000;
            animation: tipFadeIn 0.3s ease-out;
            pointer-events: none;
        `;
        document.body.appendChild(tip);
        setTimeout(() => {
            tip.style.opacity = '0';
            tip.style.transition = 'opacity 0.5s';
            setTimeout(() => { if (tip.parentNode) tip.remove(); }, 500);
        }, 2000);
    }

    showPhase(phase, player) {
        const existing = document.querySelector('.phase-indicator');
        if (existing) existing.remove();

        const phaseNames = {
            judge: '判定阶段', draw: '摸牌阶段', play: '出牌阶段',
            discard: '弃牌阶段', end: '回合结束阶段', idle: '等待中'
        };
        const indicator = document.createElement('div');
        indicator.className = 'phase-indicator';
        indicator.textContent = `${player ? player.name + ' - ' : ''}${phaseNames[phase] || phase}`;
        indicator.style.cssText = `
            position: fixed; top: 10px; left: 50%; transform: translateX(-50%);
            background: rgba(0,0,0,0.75); color: #fff;
            padding: 6px 20px; border-radius: 4px;
            font-size: 14px; z-index: 1500;
            animation: tipFadeIn 0.3s ease-out;
            pointer-events: none;
        `;
        document.body.appendChild(indicator);

        setTimeout(() => {
            indicator.style.opacity = '0';
            indicator.style.transition = 'opacity 0.5s';
            setTimeout(() => { if (indicator.parentNode) indicator.remove(); }, 500);
        }, 2500);
    }

    // ========== 工具方法 ==========

    _getPlayerElement(player) {
        if (!player) return null;
        const idx = Array.isArray(this.game.players)
            ? this.game.players.findIndex(p => p.id === player.id)
            : -1;
        if (idx < 0) return null;
        return document.querySelector(`.player-area[data-index="${idx}"]`);
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GameUI };
}
