// 游戏 UI 渲染 — 从 Game.js 拆分出的渲染层
// 纯 DOM/视觉操作，不修改游戏状态

class GameUI {
    constructor(game) {
        this.game = game;
    }

    // ========== 卡牌渲染 ==========

    renderCardFront(card) {
        // 委托给 CardRenderer 生成与手牌一致的 HTML（使用 .card-front-inner 等类），
        // 避免单独维护另一套无样式的 .card-front 结构。
        if (typeof CardRenderer !== 'undefined' && CardRenderer.renderFront) {
            return CardRenderer.renderFront(card);
        }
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
    showCancelButton(onCancel) {
        const g = this.game;
        // 创建一个取消按钮
        const cancelBtn = document.createElement('button');
        cancelBtn.id = 'tuxi-cancel-btn';
        cancelBtn.textContent = '取消';
        cancelBtn.style.cssText = `
            position: fixed;
            bottom: 150px;
            left: 50%;
            transform: translateX(-50%);
            padding: 10px 30px;
            background: rgba(139, 69, 19, 0.9);
            border: 2px solid #ffd700;
            border-radius: 10px;
            color: white;
            font-size: 16px;
            cursor: pointer;
            z-index: 1000;
        `;
        cancelBtn.onclick = () => {
            cancelBtn.remove();
            onCancel();
        };
        document.body.appendChild(cancelBtn);
        
        // 保存引用以便清理
        g.tuxiCancelBtn = cancelBtn;
    }

    async animateCardFly(card, fromElement, toElement, stayDuration = 1000, targetPlayers = [], sourcePlayer = null) {
        const g = this.game;
        return new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer || !fromElement) {
                resolve();
                return;
            }
            
            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';
            
            flyingCard.innerHTML = this.renderCardFront(card);
            
            const fromRect = fromElement.getBoundingClientRect();
            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const centerX = window.innerWidth / 2 - 40;
            const centerY = window.innerHeight / 2 - 56;
            
            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;
            
            animationLayer.appendChild(flyingCard);
            
            let animationFrameId;
            const updateLines = () => {
                const rect = flyingCard.getBoundingClientRect();
                const currentX = rect.left + rect.width / 2;
                const currentY = rect.top + rect.height / 2;
                g.drawTargetLines(sourcePlayer, targetPlayers, currentX, currentY);
                animationFrameId = requestAnimationFrame(updateLines);
            };
            animationFrameId = requestAnimationFrame(updateLines);
            
            setTimeout(() => {
                flyingCard.style.left = `${centerX}px`;
                flyingCard.style.top = `${centerY}px`;
                flyingCard.classList.add('card-highlight');
                
                setTimeout(() => {
                    if (toElement) {
                        const toRect = toElement.getBoundingClientRect();
                        const endX = toRect.left + toRect.width / 2 - 40;
                        const endY = toRect.top + toRect.height / 2 - 56;
                        
                        flyingCard.style.left = `${endX}px`;
                        flyingCard.style.top = `${endY}px`;
                        flyingCard.style.transform = 'scale(0.5)';
                        flyingCard.style.opacity = '0';
                    }
                    
                    setTimeout(() => {
                        cancelAnimationFrame(animationFrameId);
                        flyingCard.remove();
                        g.clearTargetLines();
                        resolve();
                    }, 600);
                }, 300);
            }, 100);
        });
    }

    async animateCardFlyFromTo(card, fromElement, toElement, duration = 1000) {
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
            
            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;
            
            animationLayer.appendChild(flyingCard);
            
            setTimeout(() => {
                flyingCard.style.left = `${endX}px`;
                flyingCard.style.top = `${endY}px`;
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
    }

    animateDiscardCard(card, playerOrElement, duration = 800) {
        const g = this.game;
        if (!card) return;
        const animationLayer = document.getElementById('card-animation-layer');
        const discardArea = document.getElementById('discard-area');
        if (!animationLayer || !discardArea) return;

        let playerElement;
        if (playerOrElement instanceof HTMLElement) {
            playerElement = playerOrElement;
        } else if (playerOrElement && typeof playerOrElement === 'object') {
            playerElement = g.getPlayerElement(playerOrElement);
        }

        if (!playerElement) return;

        const flyingCard = document.createElement('div');
        flyingCard.className = 'flying-card';

        const cardData = card.suit
            ? { name: card.name || card.key || '?', suit: typeof card.suit === 'string' ? { name: card.suit, color: { spade: '#333', club: '#333', heart: '#c44', diamond: '#c44' }[card.suit] || '#888' } : (card.suit || { name: '?', color: '#888' }), rank: card.rank || '?' }
            : card;

        flyingCard.innerHTML = this.renderCardFront(cardData);

        const fromRect = playerElement.getBoundingClientRect();
        const discardRect = discardArea.getBoundingClientRect();

        const startX = fromRect.left + fromRect.width / 2 - 40;
        const startY = fromRect.top + fromRect.height / 2 - 56;
        const endX = discardRect.left + discardRect.width / 2 - 40;
        const endY = discardRect.top + discardRect.height / 2 - 56;

        flyingCard.style.left = `${startX}px`;
        flyingCard.style.top = `${startY}px`;

        animationLayer.appendChild(flyingCard);

        requestAnimationFrame(() => {
            flyingCard.style.transition = `all ${duration}ms ease-in`;
            flyingCard.style.left = `${endX}px`;
            flyingCard.style.top = `${endY}px`;
            flyingCard.style.opacity = '0.3';
            flyingCard.style.transform = 'scale(0.4)';

            setTimeout(() => {
                if (flyingCard.parentNode) flyingCard.remove();
            }, duration + 100);
        });
    }

    async animateCardTransfer(card, fromPlayer, toPlayer) {
        const g = this.game;
        return new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer) {
                resolve();
                return;
            }
            
            const fromElement = g.getPlayerElement(fromPlayer);
            const toElement = g.getPlayerElement(toPlayer);
            
            if (!fromElement || !toElement) {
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
            
            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;
            
            animationLayer.appendChild(flyingCard);
            
            setTimeout(() => {
                flyingCard.style.left = `${endX}px`;
                flyingCard.style.top = `${endY}px`;
                flyingCard.classList.add('card-highlight');
                
                setTimeout(() => {
                    flyingCard.style.transform = 'scale(0.5)';
                    flyingCard.style.opacity = '0';

                    setTimeout(() => {
                        flyingCard.remove();
                        resolve();
                    }, 500);
                }, 800);
            }, 100);
        });
    }

    async animateCardTransferFaceDown(card, fromPlayer, toPlayer) {
        const g = this.game;
        return new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer) {
                resolve();
                return;
            }

            const fromElement = g.getPlayerElement(fromPlayer);
            const toElement = g.getPlayerElement(toPlayer);

            if (!fromElement || !toElement) {
                resolve();
                return;
            }

            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';

            flyingCard.innerHTML = g.renderCardBack();

            const fromRect = fromElement.getBoundingClientRect();
            const toRect = toElement.getBoundingClientRect();

            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const endX = toRect.left + toRect.width / 2 - 40;
            const endY = toRect.top + toRect.height / 2 - 56;

            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;

            animationLayer.appendChild(flyingCard);

            setTimeout(() => {
                flyingCard.style.left = `${endX}px`;
                flyingCard.style.top = `${endY}px`;
                flyingCard.classList.add('card-highlight');

                setTimeout(() => {
                    flyingCard.style.transform = 'scale(0.5)';
                    flyingCard.style.opacity = '0';

                    setTimeout(() => {
                        flyingCard.remove();
                        resolve();
                    }, 500);
                }, 800);
            }, 100);
        });
    }

    async showCardUseAnimation(card, playerElement) {
        const g = this.game;
        return g.animateCardFly(card, playerElement, null, 1000);
    }

    async showCardToDiscardAnimation(card, fromElement) {
        const g = this.game;
        const discardArea = document.getElementById('discard-area');
        return g.animateCardFly(card, fromElement, discardArea, 1000);
    }

    async animateResponseCard(card, sourcePlayer) {
        const g = this.game;
        const playerElement = g.getPlayerElement(sourcePlayer);
        
        if (!playerElement) return;
        
        const enrichedCard = g._enrichCardForAnimation(card);
        await g.animateCardFly(enrichedCard, playerElement, null, 1000, [], sourcePlayer);
        g.clearTargetLines();
    }

    renderOpponentHand(player) {
        const g = this.game;
        const handCount = player.handCardCount !== undefined ? player.handCardCount : (player.hand ? player.hand.length : 0);

        if (handCount === 0) {
            return `
                <div class="opponent-hand"></div>
                <div class="opponent-card-count">手牌: 0</div>
            `;
        }

        if (g.testMode) {
            const displayCount = Math.min(player.hand ? player.hand.length : 0, 10);
            let cardsHtml = '';
            for (let i = 0; i < displayCount; i++) {
                const card = player.hand[i];
                const suitColor = card.suit.color;
                cardsHtml += `<div class="opponent-card-front" style="background: rgba(245,240,220,0.9); border: none; color: ${suitColor}; font-size: 10px; display: flex; flex-direction: column; justify-content: center; align-items: center; line-height: 1.2;">
                    <span style="font-size: 9px;">${card.suit.name}${card.rank}</span>
                    <span style="font-weight: bold;">${card.name}</span>
                </div>`;
            }
            if (handCount > 10) {
                cardsHtml += `<div class="opponent-card-front" style="background: rgba(245,240,220,0.9); border: none; color: #8b4513; font-size: 10px; display: flex; justify-content: center; align-items: center;">+${handCount - 10}</div>`;
            }
            return `
                <div class="opponent-hand test-mode">
                    ${cardsHtml}
                </div>
                <div class="opponent-card-count" style="color: #ffa500;">[测试] 手牌: ${handCount}</div>
            `;
        }

        const displayCount = Math.min(handCount, 10);
        let cardsHtml = '';
        for (let i = 0; i < displayCount; i++) {
            cardsHtml += '<div class="opponent-card-back"></div>';
        }

        return `
            <div class="opponent-hand">
                ${cardsHtml}
            </div>
            <div class="opponent-card-count">手牌: ${handCount}</div>
        `;
    }

    _buildHeroBackgroundHtml(player, isSelf) {
        const g = this.game;
        const config = GAME_CONSTANTS.PLAYER_PANEL_STYLE;
        const defaultHero = config.defaultDarkHero || 'images/heroes/wujiangbeimian.jpg';

        if (!config.heroImageEnabled) {
            return '';
        }

        const factionClass = player.faction ? `faction-${player.faction}` : '';
        const opacity = config.heroImageOpacity || 0.5;

        if (player.isDualHeroMode) {
            const heroInfo = player.getHeroInfoForDisplay(isSelf);
            const primaryHero = heroInfo.primary;
            const secondaryHero = heroInfo.secondary;

            const primaryImg = g._normalizePath(
                (primaryHero.revealed || isSelf) && primaryHero.data && primaryHero.data.avatar
                    ? primaryHero.data.avatar
                    : defaultHero
            );
            const secondaryImg = g._normalizePath(
                (secondaryHero.revealed || isSelf) && secondaryHero.data && secondaryHero.data.avatar
                    ? secondaryHero.data.avatar
                    : defaultHero
            );



            const html = `<div class="hero-background-layer" style="position:absolute;top:0;left:0;right:0;bottom:0;display:flex;z-index:0;pointer-events:none;opacity:${opacity};"><div class="hero-bg-primary ${primaryHero.revealed || isSelf ? '' : 'hero-background-default'}" style="flex:1;background-image:url('${primaryImg}');background-size:cover;background-position:center;background-repeat:no-repeat;"></div><div class="hero-bg-secondary ${secondaryHero.revealed || isSelf ? '' : 'hero-background-default'}" style="flex:1;background-image:url('${secondaryImg}');background-size:cover;background-position:center;background-repeat:no-repeat;"></div></div><div class="faction-gradient-layer ${factionClass}" style="position:absolute;top:0;left:0;right:0;bottom:0;z-index:1;pointer-events:none;opacity:0.15;"></div><div class="hero-vignette-layer" style="position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(ellipse at center,transparent 40%,rgba(0,0,0,0.5) 100%);z-index:1;pointer-events:none;"></div>`;
            return html;
        } else {
            const heroAvatar = g._normalizePath(player.hero && player.hero.avatar ? player.hero.avatar : defaultHero);

            const html = `<div class="hero-background-layer" style="position:absolute;top:0;left:0;right:0;bottom:0;background-image:url('${heroAvatar}');background-size:cover;background-position:center;background-repeat:no-repeat;opacity:${opacity};z-index:0;pointer-events:none;"></div><div class="faction-gradient-layer ${factionClass}" style="position:absolute;top:0;left:0;right:0;bottom:0;z-index:1;pointer-events:none;opacity:0.15;"></div><div class="hero-vignette-layer" style="position:absolute;top:0;left:0;right:0;bottom:0;background:radial-gradient(ellipse at center,transparent 40%,rgba(0,0,0,0.5) 100%);z-index:1;pointer-events:none;"></div>`;
            return html;
        }
    }

    _buildEquipsHtml(player, isSelf) {
        const g = this.game;
        let equipsHtml = '';
        ['weapon', 'armor', 'horseMinus', 'horsePlus'].forEach((slot) => {
            const equip = player.equips[slot];
            const slotName = { weapon: '武', armor: '防', horseMinus: '-1', horsePlus: '+1' }[slot];
            
            const isHumanPlayer = g.humanPlayer && player.id === g.humanPlayer.id;
            const canUseZhangba = equip && equip.key === 'zhangba' && isHumanPlayer &&
                                  g.phase === 'play' && player.hand.length >= 2 && player.canUseSha();
            
            if (equip) {
                let equipClasses = 'equip-slot filled';
                let onclick = '';
                let clickHandler = '';
                if (equip.key === 'zhangba' && isHumanPlayer && g.phase === 'play') {
                    if (canUseZhangba) {
                        equipClasses += ' zhangba-active';
                        onclick = ` onclick="game.useZhangba('${player.id}')"`;
                    } else {
                        equipClasses += ' zhangba-inactive';
                        clickHandler = ` onclick="game.showEquipDetail('${player.id}', '${slot}')"`;
                    }
                } else {
                    clickHandler = ` onclick="game.showEquipDetail('${player.id}', '${slot}')"`;
                }
                equipsHtml += `<div class="${equipClasses}" title="${equip.name || '未知'}"${onclick}${clickHandler}>${(equip.name || '?')[0]}</div>`;
            } else {
                equipsHtml += `<div class="equip-slot">${slotName}</div>`;
            }
        });
        return equipsHtml;
    }

    _buildJudgingHtml(player) {
        const g = this.game;
        if (!player.judging || player.judging.length === 0) return '';
        let judgingHtml = '<div class="judging-area">';
        player.judging.forEach(card => {
            if (!card) return;
            let cardClass = 'judging-card';
            let cardText = card.name ? card.name[0] : '?';
            const suitName = card.suit && typeof card.suit === 'object' ? card.suit.name : '';
            const rank = card.rank || '';
            const suitRankText = suitName && rank ? `${suitName}${rank}` : '';
            
            if (card.key === 'lebusishu') {
                cardClass += ' judging-lebusishu';
            } else if (card.key === 'bingliang') {
                cardClass += ' judging-bingliang';
            } else if (card.key === 'shandian') {
                cardClass += ' judging-shandian';
                cardText = '闪电';
            }
            
            const titleParts = [card.name || '未知'];
            if (suitRankText) titleParts.push(suitRankText);
            const titleText = titleParts.join(' ');
            judgingHtml += `<div class="${cardClass}" title="${titleText}">${suitRankText ? `<span class="judging-card-suitrank">${suitRankText}</span>` : ''}<span class="judging-card-name">${cardText}</span></div>`;
        });
        judgingHtml += '</div>';
        return judgingHtml;
    }

    _buildSkillsHtml(player, isSelf) {
        const g = this.game;
        const displaySkills = player.isDualHeroMode ? player.getRevealedSkills() : player.skills;
        if (displaySkills.length === 0) return '';
        
        let primarySkills = [];
        let secondarySkills = [];
        
        if (player.isDualHeroMode) {
            displaySkills.forEach((skill) => {
                const originalIndex = player.skills.indexOf(skill);
                if (skill.slot === HERO_SLOT.SECONDARY) {
                    secondarySkills.push({ skill, index: originalIndex });
                } else {
                    primarySkills.push({ skill, index: originalIndex });
                }
            });
        } else {
            player.skills.forEach((skill, index) => {
                primarySkills.push({ skill, index });
            });
        }
        
        const renderSkillItem = (skill, skillIndex) => {
            if (!skill) return '';
            const skillType = skill.type || 'passive';
            const skillTrigger = skill.trigger || '';
            
            const canActivate = skillTrigger === 'phaseUse' && !player.isAI;
            const isUsed = skill.used >= (skill.limit || Infinity);
            const isLimited = skillType === 'limited';
            
            let btnText = isLimited ? '限定' : '发动';
            let usedLabel = '';
            if (isUsed) {
                usedLabel = `<span class="used-label">已使用</span>`;
            }
            
            let skillHiddenClass = '';
            if (player.isDualHeroMode && skill.hidden) {
                skillHiddenClass = ' skill-hidden';
            }
            
            let skillUsedClass = isUsed ? ' skill-used' : '';
            let skillLimitedClass = isLimited ? ' skill-limited' : '';
            
            if (canActivate && !isUsed) {
                return `
                    <div class="skill-item ${skillType} skill-activatable${skillLimitedClass}${skillHiddenClass}" title="${skill.description}" onclick="event.stopPropagation(); game.activateSkill('${player.id}', ${skillIndex})">
                        <span class="skill-name">${skill.name}</span>
                        <span class="skill-action">${btnText}</span>
                    </div>
                `;
            } else {
                return `
                    <div class="skill-item ${skillType}${skillUsedClass}${skillLimitedClass}${skillHiddenClass}" title="${skill.description}">
                        <span class="skill-name">${skill.name}${usedLabel}</span>
                        ${canActivate ? `<span class="skill-action used">${isUsed ? (isLimited ? '已用' : '已用') : btnText}</span>` : ''}
                    </div>
                `;
            }
        };
        
        let skillsHtml = '';
        if (player.isDualHeroMode && (primarySkills.length > 0 || secondarySkills.length > 0)) {
            skillsHtml = `<div class="skill-area dual-hero-skills">`;
            skillsHtml += `<div class="skill-column primary-skills">`;
            primarySkills.forEach(({ skill, index }) => {
                skillsHtml += renderSkillItem(skill, index);
            });
            skillsHtml += `</div>`;
            if (secondarySkills.length > 0) {
                skillsHtml += `<div class="skill-column secondary-skills">`;
                secondarySkills.forEach(({ skill, index }) => {
                    skillsHtml += renderSkillItem(skill, index);
                });
                skillsHtml += `</div>`;
            }
            skillsHtml += `</div>`;
        } else {
            skillsHtml = `<div class="skill-area">`;
            primarySkills.forEach(({ skill, index }) => {
                skillsHtml += renderSkillItem(skill, index);
            });
            skillsHtml += `</div>`;
        }
        return skillsHtml;
    }

    _buildRoleBadgeHtml(player, isSelf) {
        const g = this.game;
        if (g.gameMode === '2v2' && player.role && player.team) {
            const teamClass = player.team === 'blue' ? 'team-blue' : 'team-red';
            const teamName = player.team === 'blue' ? '蓝队' : '红队';
            return ` <span class="role-badge-team ${teamClass}">${teamName}</span>`;
        } else if (g.gameMode === 'identity' && player.role) {
            const roleNames = {
                lord: '主公',
                loyalist: '忠臣',
                rebel: '反贼',
                traitor: '内奸'
            };
            const roleClasses = {
                lord: 'role-lord',
                loyalist: 'role-loyalist',
                rebel: 'role-rebel',
                traitor: 'role-traitor'
            };
            const showRole = player.role === 'lord' || player.isDead || g.gameState === 'ended' || g.testMode || isSelf;
            if (showRole) {
                return ` <span class="role-badge ${roleClasses[player.role]}">${roleNames[player.role]}</span>`;
            } else if (player.roleMark) {
                return ` <span class="role-badge ${roleClasses[player.roleMark]} role-badge-mark" onclick="game.showRoleMarkSelector('${player.id}', event)" title="点击修改身份标记">${roleNames[player.roleMark]}</span>`;
            } else {
                return ` <span class="role-badge-unknown" onclick="game.showRoleMarkSelector('${player.id}', event)" title="点击标记身份">?</span>`;
            }
        }
        return '';
    }

    renderGameOverScreen(title, message, isVictory, winners, roleNames = null) {
        const g = this.game;
        if (isVictory) {
            soundManager.playVictory();
        } else if (g.humanPlayer && g.humanPlayer.isDead) {
            soundManager.playDefeat();
        }
        
        const mvp = g.calculateMVP();
        const hasMvp = mvp && mvp.player;
        
        // 辅助函数：获取玩家头像HTML（支持单双武将模式）
        const getAvatarHtml = (player, className) => {
            // 双武将模式
            if (player.isDualHeroMode && player.heroes && player.heroes.length >= 2) {
                const primaryHero = player.getPrimaryHero();
                const secondaryHero = player.getSecondaryHero();
                
                const primaryAvatar = primaryHero && primaryHero.data && primaryHero.data.avatar ? primaryHero.data.avatar : null;
                const secondaryAvatar = secondaryHero && secondaryHero.data && secondaryHero.data.avatar ? secondaryHero.data.avatar : null;
                
                const primaryName = primaryHero && primaryHero.data ? primaryHero.data.name : player.name[0];
                const secondaryName = secondaryHero && secondaryHero.data ? secondaryHero.data.name : '?';
                
                // 双武将头像容器
                return `
                    <div class="${className} dual-hero-avatar-gameover">
                        <div class="dual-hero-primary">
                            ${primaryAvatar ? 
                                `<img src="${primaryAvatar}" alt="${primaryName}" onerror="g.style.display='none'; g.nextElementSibling.style.display='flex';"><div class="avatar-fallback" style="display:none;">${primaryName[0]}</div>` : 
                                `<div class="avatar-fallback">${primaryName[0]}</div>`
                            }
                        </div>
                        <div class="dual-hero-secondary">
                            ${secondaryAvatar ? 
                                `<img src="${secondaryAvatar}" alt="${secondaryName}" onerror="g.style.display='none'; g.nextElementSibling.style.display='flex';"><div class="avatar-fallback" style="display:none;">${secondaryName[0]}</div>` : 
                                `<div class="avatar-fallback">${secondaryName[0]}</div>`
                            }
                        </div>
                    </div>
                `;
            }
            
            // 单武将模式
            const avatarUrl = player.hero && player.hero.avatar ? player.hero.avatar : null;
            if (avatarUrl) {
                return `<img src="${avatarUrl}" class="${className}" alt="${player.name}" onerror="g.style.display='none'; g.nextElementSibling.style.display='flex';"><div class="${className} avatar-fallback" style="display:none; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); align-items:center; justify-content:center; color:white; font-weight:bold;">${player.name[0]}</div>`;
            }
            return `<div class="${className}" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); display:flex; align-items:center; justify-content:center; color:white; font-weight:bold;">${player.name[0]}</div>`;
        };
        
        // 生成获胜者展示区
        const winnersShowcaseHtml = (winners || []).filter(w => w).map(w => {
            const roleLabel = roleNames ? roleNames[w.role] : (w.role || g.getFactionName(w.faction));
            const avatarHtml = getAvatarHtml(w, 'winner-showcase-avatar');
            return `
                <div class="winner-showcase-item">
                    ${avatarHtml}
                    <div class="winner-showcase-name">${w.name}</div>
                    <div class="winner-showcase-role">${roleLabel}</div>
                </div>
            `;
        }).join('');
        
        // 生成玩家结果列表
        const resultsHtml = g.players.map(p => {
            const isWinner = winners.some(w => w === p);
            const winnerClass = isWinner ? 'winner' : '';
            const deadClass = p.isDead ? 'dead' : '';
            const roleLabel = roleNames ? roleNames[p.role] : (p.role || g.getFactionName(p.faction));
            const avatarHtml = getAvatarHtml(p, 'player-result-avatar');
            const stats = p.stats || { kills: 0, damageDealt: 0, cardsUsed: 0 };
            
            return `
                <div class="player-result-row ${winnerClass} ${deadClass}">
                    <div class="player-result-info">
                        ${avatarHtml}
                        <span class="player-result-name">${p.name}</span>
                        <span class="player-result-role">${roleLabel}</span>
                    </div>
                    <div class="player-result-stats">
                        ${stats.kills > 0 ? `<span>⚔️ ${stats.kills}</span>` : ''}
                        <span>💔 ${stats.damageDealt}</span>
                        <span>🎴 ${stats.cardsUsed}</span>
                    </div>
                </div>
            `;
        }).join('');
        
        // 生成MVP展示区
        const mvpRoleLabel = hasMvp ? (roleNames ? roleNames[mvp.player.role] : (mvp.player.role || g.getFactionName(mvp.player.faction))) : '';
        const mvpAvatarHtml = hasMvp ? getAvatarHtml(mvp.player, 'mvp-avatar') : '';
        
        // 计算游戏总结数据
        const totalRounds = g.turnCount;
        const totalKills = g.players.reduce((sum, p) => sum + ((p.stats && p.stats.kills) || 0), 0);
        const totalDamage = g.players.reduce((sum, p) => sum + ((p.stats && p.stats.damageDealt) || 0), 0);
        
        let screen = document.getElementById('game-over-screen');
        if (!screen) {
            screen = document.createElement('div');
            screen.id = 'game-over-screen';
            document.body.appendChild(screen);
        }
        
        const titleClass = isVictory ? 'victory' : (g.humanPlayer && g.humanPlayer.isDead ? 'defeat' : '');
        
        screen.innerHTML = `
            <div class="game-over-container">
                <div class="game-over-title ${titleClass}">${title}</div>
                <div class="winner-display">${message}</div>
                
                <div class="winners-showcase">
                    ${winnersShowcaseHtml}
                </div>
                
                <div class="mvp-section">
                    ${hasMvp ? `
                    <div class="mvp-title">🏆 本场 MVP</div>
                    <div class="mvp-content">
                        ${mvpAvatarHtml}
                        <div class="mvp-info">
                            <div class="mvp-name">${mvp.player.name}</div>
                            <div class="mvp-role">${mvpRoleLabel}</div>
                            <div class="mvp-score">${mvp.score} 分</div>
                            <div class="mvp-stats">
                                <span>⚔️ ${mvp.player.stats.kills}</span>
                                <span>💔 ${mvp.player.stats.damageDealt}</span>
                                <span>🎴 ${mvp.player.stats.cardsUsed}</span>
                            </div>
                        </div>
                    </div>
                </div>
                ` : ''}
                
                <div class="game-over-results">
                    ${resultsHtml}
                </div>
                
                <div class="game-over-summary">
                    <div class="summary-item">
                        <span class="label">轮</span>
                        <span class="value">${totalRounds}</span>
                    </div>
                    <div class="summary-item">
                        <span class="label">击杀</span>
                        <span class="value">${totalKills}</span>
                    </div>
                    <div class="summary-item">
                        <span class="label">伤害</span>
                        <span class="value">${totalDamage}</span>
                    </div>
                </div>
                
                <button class="restart-btn" onclick="location.reload()">重新开始</button>
            </div>
        `;
        
        screen.style.display = 'flex';
        g.updateUI();
    }

    calculateMVP() {
        const g = this.game;
        // MVP评分规则：
        // 击杀：30分/个
        // 造成伤害：2分/点
        // 使用卡牌：3分/张
        // 摸牌数：1分/张
        // 治疗量：5分/点
        
        let maxScore = 0;
        let mvpPlayer = null;
        
        g.players.forEach(p => {
            const score = 
                p.stats.kills * 30 +
                p.stats.damageDealt * 2 +
                p.stats.cardsUsed * 3 +
                p.stats.cardsDrawn * 1 +
                p.stats.healsGiven * 5;
            
            if (score > maxScore) {
                maxScore = score;
                mvpPlayer = p;
            }
        });
        
        return { player: mvpPlayer, score: maxScore };
    }

    async showDamage(player, amount, damageType) {
        const g = this.game;
        if (player.isDead) return;
        
        soundManager.playDamage();
        
        player.shaking = true;
        
        const panel = g.getPlayerElement(player);
        
        if (!panel) return;

        const typeColors = {
            'fire': '#ff6600',
            'thunder': '#9b59b6',
            'poison': '#27ae60'
        };
        const color = typeColors[damageType] || '#e74c3c';
        
        const anim = document.createElement('div');
        anim.className = 'damage-animation';
        anim.textContent = `-${amount}`;
        anim.style.left = '50%';
        anim.style.top = '50%';
        anim.style.color = color;
        panel.appendChild(anim);
        
        const avatar = panel.querySelector('.player-header');
        if (avatar) {
            avatar.classList.add('shake');
        }
        
        await new Promise(resolve => {
            setTimeout(() => {
                player.shaking = false;
                if (avatar) {
                    avatar.classList.remove('shake');
                }
                resolve();
            }, 500);
        });
        
        setTimeout(() => anim.remove(), 1000);
    }

    showHeal(player, amount) {
        const g = this.game;
        soundManager.playHeal();
        
        const panel = g.getPlayerElement(player);
        
        if (!panel) return;
        
        const anim = document.createElement('div');
        anim.className = 'heal-animation';
        anim.textContent = `+${amount}`;
        anim.style.left = '50%';
        anim.style.top = '50%';
        panel.appendChild(anim);
        
        setTimeout(() => anim.remove(), 1000);
    }

    showCardDisplay(options = {}) {
        const g = this.game;
        const {
            cards = [],
            title = '卡牌展示',
            cardOwners = {},
            currentPlayerId = null,
            isMyTurn = false,
            onCardSelect = null,
            onConfirm = null,
            mode = 'select',
            autoAssignedPlayerId = null
        } = options;

        let displayArea = document.getElementById('card-display-area');

        if (!displayArea) {
            displayArea = document.createElement('div');
            displayArea.id = 'card-display-area';
            displayArea.className = 'card-display-area';
            document.body.appendChild(displayArea);
        }

        // 取消上一轮关闭动画的延时（如果存在），保证重开能立即可见
        if (displayArea._closeTimeout) {
            clearTimeout(displayArea._closeTimeout);
            displayArea._closeTimeout = null;
        }

        displayArea.innerHTML = '';
        displayArea._cards = cards;
        displayArea._selectedCard = null;
        displayArea._onConfirm = onConfirm;
        displayArea._onCardSelect = onCardSelect;

        const titleEl = document.createElement('div');
        titleEl.className = 'card-display-title';
        titleEl.textContent = title;
        displayArea.appendChild(titleEl);

        const statusEl = document.createElement('div');
        statusEl.className = 'card-display-status';
        if (isMyTurn) {
            statusEl.textContent = '请选择一张卡牌';
            statusEl.style.color = '#ffd700';
        } else if (currentPlayerId) {
            const player = g.players.find(p => p && p.id === currentPlayerId);
            statusEl.textContent = player ? `等待 ${player.name} 选择...` : '等待其他玩家选择...';
            statusEl.style.color = '#aaa';
        } else {
            statusEl.textContent = '等待中...';
            statusEl.style.color = '#aaa';
        }
        displayArea.appendChild(statusEl);

        const cardsContainer = document.createElement('div');
        cardsContainer.className = 'card-display-cards';
        displayArea.appendChild(cardsContainer);

        cards.forEach((card, index) => {
            const cardEl = document.createElement('div');
            const ownerId = cardOwners[card.id];
            const owner = ownerId ? g.players.find(p => p && (p.id === ownerId || p.id === ownerId.id)) : null;
            const isAutoAssigned = autoAssignedPlayerId && ownerId === autoAssignedPlayerId;
            const isSelected = !!ownerId;

            cardEl.className = `card-display-card ${card.suit?.class || ''} ${isSelected ? 'selected' : ''} ${isMyTurn && !isSelected ? 'selectable' : ''}`;
            cardEl.dataset.cardId = card.id;
            cardEl.style.animationDelay = `${index * 0.1}s`;

            let ownerLabel = '';
            if (owner) {
                ownerLabel = `<div class="card-display-card-owner ${isAutoAssigned ? 'auto-assigned' : ''}">${owner.name}${isAutoAssigned ? '(自动)' : ''}</div>`;
            }

            cardEl.innerHTML = this.renderCardFront(card) + ownerLabel;

            if (isMyTurn && !isSelected && onCardSelect) {
                cardEl.onclick = () => {
                    cardsContainer.querySelectorAll('.card-display-card').forEach(el => {
                        el.classList.remove('highlighted');
                    });
                    cardEl.classList.add('highlighted');
                    displayArea._selectedCard = card;
                    onCardSelect(card);
                    const confirmBtn = displayArea.querySelector('.card-display-confirm-btn');
                    if (confirmBtn) {
                        confirmBtn.disabled = false;
                        confirmBtn.classList.add('active');
                    }
                };
            }

            cardsContainer.appendChild(cardEl);
        });

        if (mode === 'select' && isMyTurn) {
            const confirmBtn = document.createElement('button');
            confirmBtn.className = 'card-display-confirm-btn';
            confirmBtn.textContent = '确认选择';
            confirmBtn.disabled = true;
            confirmBtn.onclick = () => {
                if (displayArea._selectedCard && displayArea._onConfirm) {
                    displayArea._onConfirm(displayArea._selectedCard);
                }
            };
            displayArea.appendChild(confirmBtn);
        }

        displayArea.style.display = 'flex';
        setTimeout(() => {
            displayArea.classList.add('show');
        }, 50);

        return displayArea;
    }

    updateCardDisplay(options = {}) {
        const g = this.game;
        const {
            cardOwners = {},
            currentPlayerId = null,
            statusMessage = null,
            isMyTurn = false,
            onCardSelect = null,
            onConfirm = null,
            autoAssignedPlayerId = null
        } = options;

        const displayArea = document.getElementById('card-display-area');
        if (!displayArea) return;

        // 取消上一轮关闭延时并确保元素处于可见状态（与 closeCardDisplay 配对）
        if (displayArea._closeTimeout) {
            clearTimeout(displayArea._closeTimeout);
            displayArea._closeTimeout = null;
        }
        displayArea.style.display = 'flex';
        displayArea.classList.add('show');

        const cards = displayArea._cards || [];

        const statusEl = displayArea.querySelector('.card-display-status');
        if (statusEl) {
            if (statusMessage) {
                statusEl.textContent = statusMessage;
                statusEl.style.color = '#aaa';
            } else if (isMyTurn) {
                statusEl.textContent = '请选择一张卡牌';
                statusEl.style.color = '#ffd700';
            } else if (currentPlayerId) {
                const player = g.players.find(p => p && p.id === currentPlayerId);
                statusEl.textContent = player ? `等待 ${player.name} 选择...` : '等待其他玩家选择...';
                statusEl.style.color = '#aaa';
            }
        }

        const cardsContainer = displayArea.querySelector('.card-display-cards');
        if (cardsContainer) {
            cardsContainer.innerHTML = '';
            cards.forEach((card, index) => {
                const cardEl = document.createElement('div');
                const ownerId = cardOwners[card.id];
                const owner = ownerId ? g.players.find(p => p && (p.id === ownerId || p.id === ownerId.id)) : null;
                const isAutoAssigned = autoAssignedPlayerId && ownerId === autoAssignedPlayerId;
                const isSelected = !!ownerId;

                cardEl.className = `card-display-card ${card.suit?.class || ''} ${isSelected ? 'selected' : ''} ${isMyTurn && !isSelected ? 'selectable' : ''}`;
                cardEl.dataset.cardId = card.id;

                let ownerLabel = '';
                if (owner) {
                    ownerLabel = `<div class="card-display-card-owner ${isAutoAssigned ? 'auto-assigned' : ''}">${owner.name}${isAutoAssigned ? '(自动)' : ''}</div>`;
                }

                cardEl.innerHTML = this.renderCardFront(card) + ownerLabel;

                if (isMyTurn && !isSelected && onCardSelect) {
                    cardEl.onclick = () => {
                        cardsContainer.querySelectorAll('.card-display-card').forEach(el => {
                            el.classList.remove('highlighted');
                        });
                        cardEl.classList.add('highlighted');
                        displayArea._selectedCard = card;
                        onCardSelect(card);
                        const confirmBtn = displayArea.querySelector('.card-display-confirm-btn');
                        if (confirmBtn) {
                            confirmBtn.disabled = false;
                            confirmBtn.classList.add('active');
                        }
                    };
                }

                cardsContainer.appendChild(cardEl);
            });
        }

        let confirmBtn = displayArea.querySelector('.card-display-confirm-btn');
        if (isMyTurn && onConfirm) {
            displayArea._onConfirm = onConfirm;
            if (!confirmBtn) {
                confirmBtn = document.createElement('button');
                confirmBtn.className = 'card-display-confirm-btn';
                confirmBtn.textContent = '确认选择';
                confirmBtn.disabled = true;
                confirmBtn.onclick = () => {
                    if (displayArea._selectedCard && displayArea._onConfirm) {
                        displayArea._onConfirm(displayArea._selectedCard);
                    }
                };
                displayArea.appendChild(confirmBtn);
            } else {
                confirmBtn.style.display = '';
                confirmBtn.disabled = true;
                confirmBtn.classList.remove('active');
            }
        } else if (confirmBtn) {
            confirmBtn.style.display = 'none';
        }
    }

    closeCardDisplay() {
        const g = this.game;
        const displayArea = document.getElementById('card-display-area');
        if (displayArea) {
            // 取消之前可能存在的关闭延时，避免与即将到来的 showCardDisplay 冲突
            if (displayArea._closeTimeout) {
                clearTimeout(displayArea._closeTimeout);
                displayArea._closeTimeout = null;
            }
            displayArea.classList.remove('show');
            displayArea._closeTimeout = setTimeout(() => {
                displayArea.style.display = 'none';
                displayArea.innerHTML = '';
                displayArea._cards = null;
                displayArea._selectedCard = null;
                displayArea._onConfirm = null;
                displayArea._onCardSelect = null;
                displayArea._closeTimeout = null;
            }, 300);
        }
    }

    enableCardDisplayConfirm() {
        const g = this.game;
        const displayArea = document.getElementById('card-display-area');
        if (displayArea) {
            const confirmBtn = displayArea.querySelector('.card-display-confirm-btn');
            if (confirmBtn) {
                confirmBtn.disabled = false;
                confirmBtn.classList.add('active');
            }
        }
    }

    showEquipDetail(playerId, slot) {
        const g = this.game;
        if (typeof playerId === 'string' && !isNaN(Number(playerId))) {
            playerId = parseInt(playerId);
        }
        const player = g.players.find(p => p.id === playerId);
        if (!player) return;
        
        const equip = player.equips[slot];
        if (!equip) return;
        
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0,0,0,0.7);
            display: flex;
            justify-content: center;
            align-items: center;
            z-index: 2000;
        `;
        
        const dialog = document.createElement('div');
        dialog.style.cssText = `
            background: linear-gradient(145deg, #2c1810, #1a0f08);
            border: 3px solid #d4af37;
            border-radius: 15px;
            padding: 25px;
            min-width: 280px;
            max-width: 350px;
            text-align: center;
        `;
        
        const slotNames = {
            weapon: '武器',
            armor: '防具',
            horseMinus: '进攻马 (-1马)',
            horsePlus: '防御马 (+1马)'
        };
        
        const suitColors = {
            'spade': '#2c3e50',
            'heart': '#e74c3c',
            'club': '#2c3e50',
            'diamond': '#e74c3c'
        };
        
        const title = document.createElement('div');
        title.textContent = slotNames[slot] || '装备';
        title.style.cssText = `
            color: #ffd700;
            font-size: 16px;
            font-weight: bold;
            margin-bottom: 15px;
            padding-bottom: 10px;
            border-bottom: 1px solid #d4af37;
        `;
        dialog.appendChild(title);
        
        const cardDisplay = document.createElement('div');
        cardDisplay.style.cssText = `
            background: linear-gradient(145deg, #f5f5dc, #e8dcc0);
            border: 2px solid #8b4513;
            border-radius: 10px;
            padding: 20px;
            margin-bottom: 15px;
            text-align: left;
        `;
        
        const cardHeader = document.createElement('div');
        cardHeader.style.cssText = `
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 10px;
            padding-bottom: 10px;
            border-bottom: 1px solid #8b4513;
        `;
        
        const cardName = document.createElement('span');
        cardName.textContent = equip.name;
        cardName.style.cssText = `
            font-size: 22px;
            font-weight: bold;
            color: #2c1810;
        `;
        
        const cardSuitRank = document.createElement('span');
        cardSuitRank.textContent = `${equip.suit.name}${equip.rank}`;
        const equipSuitCssColor = equip.suit.color === 'red' ? '#e74c3c' : '#2c3e50';
        cardSuitRank.style.cssText = `
            font-size: 18px;
            color: ${equipSuitCssColor};
            font-weight: bold;
        `;
        
        cardHeader.appendChild(cardName);
        cardHeader.appendChild(cardSuitRank);
        cardDisplay.appendChild(cardHeader);
        
        const cardDesc = document.createElement('div');
        cardDesc.textContent = equip.data.description;
        cardDesc.style.cssText = `
            font-size: 14px;
            color: #5c4033;
            line-height: 1.6;
        `;
        cardDisplay.appendChild(cardDesc);
        
        if (slot === 'weapon' && equip.data.range) {
            const rangeInfo = document.createElement('div');
            rangeInfo.textContent = `攻击范围: ${equip.data.range}`;
            rangeInfo.style.cssText = `
                margin-top: 10px;
                padding-top: 10px;
                border-top: 1px dashed #8b4513;
                font-size: 14px;
                color: #8b4513;
                font-weight: bold;
            `;
            cardDisplay.appendChild(rangeInfo);
        }
        
        if (slot === 'horseMinus' || slot === 'horsePlus') {
            const distanceInfo = document.createElement('div');
            distanceInfo.textContent = slot === 'horseMinus' ? '与其他角色计算距离时-1' : '其他角色与你计算距离时+1';
            distanceInfo.style.cssText = `
                margin-top: 10px;
                padding-top: 10px;
                border-top: 1px dashed #8b4513;
                font-size: 14px;
                color: #8b4513;
                font-weight: bold;
            `;
            cardDisplay.appendChild(distanceInfo);
        }
        
        dialog.appendChild(cardDisplay);
        
        const closeBtn = document.createElement('button');
        closeBtn.textContent = '关闭';
        closeBtn.style.cssText = `
            padding: 10px 30px;
            border: 2px solid #d4af37;
            background: linear-gradient(145deg, #8b4513, #5c2e0c);
            color: #ffd700;
            border-radius: 8px;
            cursor: pointer;
            font-size: 14px;
            font-weight: bold;
            transition: all 0.2s;
        `;
        closeBtn.onmouseover = () => {
            closeBtn.style.background = 'linear-gradient(145deg, #a0522d, #8b4513)';
        };
        closeBtn.onmouseout = () => {
            closeBtn.style.background = 'linear-gradient(145deg, #8b4513, #5c2e0c)';
        };
        closeBtn.onclick = () => {
            overlay.remove();
        };
        dialog.appendChild(closeBtn);
        
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);
        
        overlay.onclick = (e) => {
            if (e.target === overlay) {
                overlay.remove();
            }
        };
    }

    clearTip() {
        const g = this.game;
        const tip = document.getElementById('game-tip');
        if (tip) tip.style.display = 'none';
    }

    updateLogUI(entry) {
        const g = this.game;
        if (!entry || !entry.message) return;

        const logContent = document.getElementById('log-content');
        const logModalContent = document.getElementById('log-modal-content');
        const logPreview = document.getElementById('log-preview');

        const time = new Date(entry.timestamp).toLocaleTimeString('zh-CN', { hour12: false });
        let icon = '';

        switch(entry.type) {
            case 'battle': icon = '⚔️'; break;
            case 'skill': icon = '✨'; break;
            case 'card': icon = '🃏'; break;
            case 'system': icon = 'ℹ️'; break;
            case 'damage': icon = '💔'; break;
            case 'heal': icon = '❤️'; break;
        }

        // Check if this entry already exists in UI
        if (logContent) {
            const existingEntries = Array.from(logContent.children);
            const alreadyExists = existingEntries.some(el =>
                el.textContent.includes(entry.message) &&
                el.querySelector('.log-time')?.textContent === `[${time}]`
            );
            if (alreadyExists) return;
        }

        const entryEl = document.createElement('div');
        entryEl.className = `log-entry log-${entry.type || 'system'}`;
        entryEl.innerHTML = `<span class="log-time">[${time}]</span> ${icon} ${entry.message}`;

        if (logContent) {
            if (logContent.firstChild) {
                logContent.insertBefore(entryEl.cloneNode(true), logContent.firstChild);
            } else {
                logContent.appendChild(entryEl.cloneNode(true));
            }
            while (logContent.children.length > 50) {
                logContent.removeChild(logContent.lastChild);
            }
        }

        if (logModalContent) {
            const modalEntry = document.createElement('div');
            modalEntry.className = `log-entry log-${entry.type || 'system'}`;
            modalEntry.innerHTML = `<span class="log-time">[${time}]</span> ${icon} ${entry.message}`;

            if (logModalContent.firstChild) {
                logModalContent.insertBefore(modalEntry, logModalContent.firstChild);
            } else {
                logModalContent.appendChild(modalEntry);
            }
            while (logModalContent.children.length > 200) {
                logModalContent.removeChild(logModalContent.lastChild);
            }
        }

        if (logPreview) {
            logPreview.textContent = entry.message;
        }
    }

    showLogModal() {
        const g = this.game;
        const logModal = document.getElementById('log-modal');
        if (logModal) {
            logModal.classList.remove('hidden');
        }
    }

    closeLogModal() {
        const g = this.game;
        const logModal = document.getElementById('log-modal');
        if (logModal) {
            logModal.classList.add('hidden');
        }
    }

    renderHandCards() {
        const g = this.game;
        const handArea = document.getElementById('hand-area');
        handArea.innerHTML = '';
        
        if (!g.humanPlayer) return;
        
        let inner = handArea.querySelector('.hand-area-inner');
        if (!inner) {
            inner = document.createElement('div');
            inner.className = 'hand-area-inner';
            handArea.appendChild(inner);
        } else {
            inner.innerHTML = '';
        }
        
        g.humanPlayer.hand.forEach((card, index) => {
            if (!card) return;
            
            const cardEl = document.createElement('div');
            
            const isZhangbaSelected = g.activeSkill && g.activeSkill.type === 'zhangba' && 
                                      g.zhangbaSelectedCards && g.zhangbaSelectedCards.some(c => c.id === card.id);
            
            cardEl.className = `hand-card${isZhangbaSelected ? ' selected' : ''}`;
            cardEl.style.pointerEvents = 'auto';
            cardEl.style.cursor = 'pointer';
            
            let usageHint = '';
        const cardData = card.data || CARD_DATABASE[card.key];
        switch(cardData ? cardData.usageType : null) {
                case CARD_USAGE_TYPES.SELF:
                    usageHint = '自我使用';
                    break;
                case CARD_USAGE_TYPES.TARGET:
                    usageHint = '选择目标';
                    break;
                case CARD_USAGE_TYPES.AOE:
                    usageHint = '群体效果';
                    break;
                case CARD_USAGE_TYPES.RESPONSE:
                    usageHint = '响应使用';
                    break;
                case CARD_USAGE_TYPES.DELAY:
                    usageHint = '延时锦囊';
                    break;
            }
            
            const description = cardData ? cardData.description : '';
            cardEl.title = `${card.name} [${usageHint}]\n${description}`;
            
            const cardFrontHtml = g.renderCardFront(card);
            cardEl.innerHTML = cardFrontHtml;
            
            cardEl.onclick = () => g.selectCard(cardEl, card);
            inner.appendChild(cardEl);
        });
        
        if (g.activeSkill && g.activeSkill.type === 'zhangba') {
            const allHandCards = inner.querySelectorAll('.hand-card');
            allHandCards.forEach(el => {
                el.style.pointerEvents = 'auto';
                el.style.cursor = 'pointer';
                el.style.opacity = '1';
            });
        }
    }

    renderPlayerPanel(container, player, isActive) {
        const g = this.game;
        const existingPanel = container.querySelector('.player-panel');
        const isSelf = g.humanPlayer && player.id === g.humanPlayer.id;
        
        if (existingPanel && container._lastRenderedPlayerId === player.id) {
            g._updatePlayerPanelInPlace(existingPanel, player, isActive, isSelf, container);
            return;
        }
        
        const reason = !existingPanel ? '首次渲染' : `玩家ID变更(${container._lastRenderedPlayerId}→${player.id})`;
        // 全量重建玩家面板
        g._buildPlayerPanelFull(container, player, isActive, isSelf);
        
        if (g.isOnlineMode && g.playerSlotMap && g.playerSlotMap[player.id] !== undefined) {
            const slotIndex = g.playerSlotMap[player.id];
            g._ensureSlotPositionClass(container, slotIndex, g.players.length);
        }
    }

    _updatePlayerPanelInPlace(panel, player, isActive, isSelf, container) {
        const g = this.game;
        
        panel.classList.toggle('active', isActive);
        panel.classList.toggle('dead', !!player.isDead);
        panel.classList.toggle('chained', !!(player.chained && !player.isDead));
        panel.classList.toggle('flipped', !!(player.flipped && !player.isDead));
        
        // 2v2模式：更新队伍边框
        if (g.gameMode === '2v2' && player.team) {
            panel.classList.toggle('team-blue', player.team === 'blue');
            panel.classList.toggle('team-red', player.team === 'red');
        } else {
            panel.classList.remove('team-blue', 'team-red');
        }
        
        // 更新双武将模式标记
        panel.classList.toggle('has-dual-hero', !!player.isDualHeroMode);
        
        // 确保面板有hero-image-mode类
        if (!panel.classList.contains('hero-image-mode')) {
            panel.classList.add('hero-image-mode');
        }

        // 确保内容层元素有内联z-index样式（CSS选择器可能不生效）
        const contentZIndex = 'position:relative;z-index:2;';
        const playerHeader = panel.querySelector('.player-header');
        if (playerHeader && (!playerHeader.style.zIndex || playerHeader.style.zIndex === '')) {
            playerHeader.style.cssText = contentZIndex;
        }
        const playerInfoEl = panel.querySelector('.player-info');
        if (playerInfoEl && (!playerInfoEl.style.zIndex || playerInfoEl.style.zIndex === '')) {
            playerInfoEl.style.cssText = contentZIndex;
        }
        const hpBarEl = panel.querySelector('.hp-bar');
        if (hpBarEl && (!hpBarEl.style.zIndex || hpBarEl.style.zIndex === '')) {
            hpBarEl.style.cssText = contentZIndex;
        }
        const equipAreaEl = panel.querySelector('.equip-area');
        if (equipAreaEl && (!equipAreaEl.style.zIndex || equipAreaEl.style.zIndex === '')) {
            equipAreaEl.style.cssText = contentZIndex;
        }
        const skillAreaEl = panel.querySelector('.skill-area');
        if (skillAreaEl && (!skillAreaEl.style.zIndex || skillAreaEl.style.zIndex === '')) {
            skillAreaEl.style.cssText = contentZIndex;
        }

        // 更新头像图片（而不是移除）
        const existingAvatar = panel.querySelector('.hero-avatar');
        const existingDualContainer = panel.querySelector('.dual-hero-avatar-container');
        
        if (player.isDualHeroMode) {
            // 双武将模式
            const heroInfo = player.getHeroInfoForDisplay(isSelf);
            const primaryHero = heroInfo.primary;
            const secondaryHero = heroInfo.secondary;
            
            const primaryImg = (primaryHero.revealed || isSelf) && primaryHero.data && primaryHero.data.avatar
                ? g._normalizePath(primaryHero.data.avatar)
                : g._normalizePath('images/heroes/wujiangbeimian.jpg');
            const secondaryImg = (secondaryHero.revealed || isSelf) && secondaryHero.data && secondaryHero.data.avatar
                ? g._normalizePath(secondaryHero.data.avatar)
                : g._normalizePath('images/heroes/wujiangbeimian.jpg');
            
            if (existingDualContainer) {
                const primaryEl = existingDualContainer.querySelector('.dual-hero-avatar.primary');
                const secondaryEl = existingDualContainer.querySelector('.dual-hero-avatar.secondary');
                if (primaryEl) primaryEl.style.backgroundImage = `url('${primaryImg}')`;
                if (secondaryEl) secondaryEl.style.backgroundImage = `url('${secondaryImg}')`;
            } else {
                // 单武将头像存在，需要替换为双武将头像
                if (existingAvatar) existingAvatar.remove();
                const headerEl = panel.querySelector('.player-header');
                if (headerEl) {
                    const primaryName = (primaryHero.revealed || isSelf) && primaryHero.data ? primaryHero.data.name : '?';
                    const secondaryName = (secondaryHero.revealed || isSelf) && secondaryHero.data ? secondaryHero.data.name : '?';
                    const dualHtml = `<div class="dual-hero-avatar-container"><div class="dual-hero-avatar primary" style="background-image:url('${primaryImg}');background-size:cover;background-position:center;cursor:pointer;" onclick="game.showHeroInfo('${player.id}', '${HERO_SLOT.PRIMARY}')"><span style="display:none;">${primaryName[0]}</span></div><div class="dual-hero-avatar secondary" style="background-image:url('${secondaryImg}');background-size:cover;background-position:center;cursor:pointer;" onclick="game.showHeroInfo('${player.id}', '${HERO_SLOT.SECONDARY}')"><span style="display:none;">${secondaryName[0]}</span></div></div>`;
                    headerEl.insertAdjacentHTML('afterbegin', dualHtml);
                }
            }
        } else {
            // 单武将模式
            const heroAvatar = g._normalizePath(player.hero && player.hero.avatar ? player.hero.avatar : 'images/heroes/wujiangbeimian.jpg');
            
            if (existingAvatar) {
                existingAvatar.style.backgroundImage = `url('${heroAvatar}')`;
            } else if (existingDualContainer) {
                existingDualContainer.remove();
                const headerEl = panel.querySelector('.player-header');
                if (headerEl) {
                    const heroName = player.hero && player.hero.name ? player.hero.name : (player.name || '?');
                    const avatarHtml = `<div class="hero-avatar" style="background-image:url('${heroAvatar}');background-size:cover;background-position:center;cursor:pointer;" onclick="game.showHeroInfo('${player.id}', null)"><span style="display:none;">${heroName[0]}</span></div>`;
                    headerEl.insertAdjacentHTML('afterbegin', avatarHtml);
                }
            }
        }
        
        // 清理残留的 selectable/selected-target 类（这些类不在增量更新中管理，
        // 如果在目标选择后被 updateUI 调用，需要确保清除）
        // 但如果当前正在选择卡牌目标或技能目标，则保留这些类
        const isCardTarget = g.cardTargetIds && g.cardTargetIds.includes(player.id);
        const isSkillTarget = g.skillTargetIds && g.skillTargetIds.includes(player.id);
        if (!isCardTarget && !isSkillTarget) {
            panel.classList.remove('selectable', 'selected-target');
            panel.removeAttribute('data-skill-target');
        }
        
        // 3. 更新横置指示器可见性
        const chainEl = panel.querySelector('.chain-indicator');
        if (chainEl) chainEl.style.display = (player.chained && !player.isDead) ? 'block' : 'none';
        
        // 3.5 更新翻面指示器可见性
        const flipEl = panel.querySelector('.flip-indicator');
        if (flipEl) flipEl.style.display = (player.flipped && !player.isDead) ? 'block' : 'none';
        
        // 3. 更新计时器可见性
        const timerEl = panel.querySelector('.turn-timer');
        if (timerEl) timerEl.style.display = isActive ? 'block' : 'none';
        
        // 4. 更新HP条
        const hpBar = panel.querySelector('.hp-bar');
        const isAnDualHero = (player.isDualHeroMode && player.dualHeroSubMode === 'an') || 
                             (g.isDualHeroMode && g.dualHeroSubMode === 'an');
        const effectiveMaxHp = player.maxHp > 0 ? player.maxHp : (isAnDualHero ? 3 : 4);
        const effectiveHp = (player.hp !== undefined && player.hp !== null) ? Math.max(0, player.hp) : effectiveMaxHp;
        if (hpBar && (container._lastRenderedHp !== effectiveHp || container._lastRenderedMaxHp !== effectiveMaxHp)) {

            let hpHtml = '';
            for (let i = 0; i < effectiveMaxHp; i++) {
                hpHtml += `<div class="hp-point ${i >= effectiveHp ? 'lost' : ''}"></div>`;
            }
            hpBar.innerHTML = hpHtml;
        }
        
        // 5. 更新装备区域
        const equipArea = panel.querySelector('.equip-area');
        if (equipArea) {
            const lastEquipsKey = container._lastRenderedEquipsKey || '';
            const currentEquipsKey = g._getEquipsKey(player);
            if (lastEquipsKey !== currentEquipsKey) {
                equipArea.innerHTML = g._buildEquipsHtml(player, isSelf);
            }
        }
        
        // 6. 更新对手手牌
        const handCount = player.handCardCount !== undefined ? player.handCardCount : (player.hand ? player.hand.length : 0);
        if (!player.isDead) {
            let handArea = panel.querySelector('.opponent-hand');
            let handCountEl = panel.querySelector('.opponent-card-count');
            
            // 如果手牌区域不存在（可能之前手牌为0或已死亡），需要创建
            if (!handArea) {
                const equipAreaEl = panel.querySelector('.equip-area');
                if (equipAreaEl) {
                    equipAreaEl.insertAdjacentHTML('afterend', g.renderOpponentHand(player));
                    handArea = panel.querySelector('.opponent-hand');
                    handCountEl = panel.querySelector('.opponent-card-count');
                }
            }
            
            if (handCountEl) {
                handCountEl.textContent = `手牌: ${handCount}`;
            }
            if (handArea && !g.testMode) {
                const displayCount = Math.min(handCount, 10);
                let cardsHtml = '';
                for (let i = 0; i < displayCount; i++) {
                    cardsHtml += '<div class="opponent-card-back"></div>';
                }
                handArea.innerHTML = cardsHtml;
            }
        } else {
            // 玩家已死亡，移除手牌显示
            const handArea = panel.querySelector('.opponent-hand');
            const handCountEl = panel.querySelector('.opponent-card-count');
            if (handArea) handArea.remove();
            if (handCountEl) handCountEl.remove();
        }
        
        // 7. 更新判定区域
        const lastJudgingKey = container._lastRenderedJudgingKey || '';
        const currentJudgingKey = g._getJudgingKey(player);
        if (lastJudgingKey !== currentJudgingKey) {
            // 移除旧的判定区域
            const oldJudging = panel.querySelector('.judging-area');
            if (oldJudging) oldJudging.remove();
            // 添加新的判定区域（如果有）
            const judgingHtml = g._buildJudgingHtml(player);
            if (judgingHtml) {
                // 插入到chain-indicator之后（如果存在），否则panel开头
                const chainIndicator = panel.querySelector('.chain-indicator');
                if (chainIndicator) {
                    chainIndicator.insertAdjacentHTML('afterend', judgingHtml);
                } else {
                    panel.insertAdjacentHTML('afterbegin', judgingHtml);
                }
            }
        }
        
        // 8. 更新技能区域
        const lastSkillsKey = container._lastRenderedSkillsKey || '';
        const currentSkillsKey = g._getSkillsKey(player);
        if (lastSkillsKey !== currentSkillsKey) {
            const oldSkillArea = panel.querySelector('.skill-area');
            if (oldSkillArea) oldSkillArea.remove();
            const skillsHtml = g._buildSkillsHtml(player, isSelf);
            if (skillsHtml) {
                panel.insertAdjacentHTML('beforeend', skillsHtml);
                const newSkillArea = panel.querySelector('.skill-area');
                if (newSkillArea) {
                    newSkillArea.style.cssText = 'position:relative;z-index:2;';
                }
            }
        }
        
        // 9. 更新玩家名称/阵营（名称变化很少，但保险起见检查）
        const heroNameEl = panel.querySelector('.hero-name');
        if (heroNameEl) {
            const displayName = g._getPlayerDisplayName(player, isSelf);
            if (heroNameEl.textContent !== displayName) {
                heroNameEl.textContent = displayName;
            }
        }
        
        // 10. 更新身份/阵营徽章（死亡揭示身份等场景）
        const lastRoleKey = container._lastRenderedRoleKey || '';
        const currentRoleKey = g._getRoleKey(player, isSelf);
        if (lastRoleKey !== currentRoleKey) {
            const heroNameRow = panel.querySelector('.hero-name-row');
            if (heroNameRow) {
                // 移除旧的徽章
                heroNameRow.querySelectorAll('.role-badge, .role-badge-team, .role-badge-unknown, .role-badge-mark').forEach(el => el.remove());
                // 添加新徽章
                const badgeHtml = g._buildRoleBadgeHtml(player, isSelf);
                if (badgeHtml) {
                    heroNameRow.insertAdjacentHTML('beforeend', badgeHtml);
                }
            }
        }
        
        // 11. 更新头像区域（heroKey变化时重建头像）
        const lastHeroKey = container._lastRenderedHeroKey || '';
        const currentHeroKey = player.heroKey || '';
        const lastDualHeroState = container._lastRenderedDualHeroState || '';
        const currentDualHeroState = player.isDualHeroMode
            ? (player.heroes || []).map(h => `${h.key}:${h.status}`).join(',')
            : '';
        if (lastHeroKey !== currentHeroKey || lastDualHeroState !== currentDualHeroState) {
            const headerEl = panel.querySelector('.player-header');
            if (headerEl) {
                const oldRevealBtns = headerEl.querySelectorAll('.reveal-hero-btn');
                oldRevealBtns.forEach(btn => btn.remove());

                if (player.isDualHeroMode && isSelf) {
                    let revealHtml = '';
                    if (player.dualHeroSubMode === 'an') {
                        const hiddenHeroes = player.heroes.filter(h => h.status === HERO_STATUS.HIDDEN);
                        for (const hh of hiddenHeroes) {
                            const slotLabel = hh.slot === HERO_SLOT.PRIMARY ? '主将' : '副将';
                            const heroName = hh.data ? hh.data.name : slotLabel;
                            revealHtml += `<button class="reveal-hero-btn" onclick="event.stopPropagation(); game.requestRevealHero('${player.id}', '${hh.slot}')">亮出${slotLabel}：${heroName}</button>`;
                        }
                    } else {
                        const heroInfo = player.getHeroInfoForDisplay(isSelf);
                        const secondaryHero = heroInfo.secondary;
                        if (!secondaryHero.revealed) {
                            revealHtml += `<button class="reveal-hero-btn" onclick="event.stopPropagation(); game.revealSecondaryHero('${player.id}')">登场副将</button>`;
                        }
                    }
                    if (revealHtml) {
                        headerEl.insertAdjacentHTML('afterbegin', revealHtml);
                    }
                }
            }
        }
        
        // 每次增量更新都刷新武将背景层 - 确保与当前player状态完全一致
        const oldBgLayers = panel.querySelectorAll('.hero-background-layer, .faction-gradient-layer, .hero-vignette-layer');
        oldBgLayers.forEach(el => el.remove());
        
        const heroBackgroundHtml = g._buildHeroBackgroundHtml(player, isSelf);
        if (heroBackgroundHtml) {
            panel.insertAdjacentHTML('afterbegin', heroBackgroundHtml);
        }
        
        // 更新阵营徽章
        const factionBadge = panel.querySelector('.faction-badge');
        if (factionBadge) {
            const newFactionClass = player.faction ? `faction-${player.faction}` : 'faction-unknown';
            const newFactionName = { wei: '魏', shu: '蜀', wu: '吴', qun: '群' }[player.faction] || '未选择';
            factionBadge.className = `faction-badge ${newFactionClass}`;
            factionBadge.textContent = newFactionName;
        }
        
        // 更新缓存
        container._lastRenderedHp = effectiveHp;
        container._lastRenderedMaxHp = effectiveMaxHp;
        container._lastRenderedActive = isActive;
        container._lastRenderedDead = player.isDead;
        container._lastRenderedChained = player.chained;
        container._lastRenderedHandCount = handCount;
        container._lastRenderedEquipsKey = g._getEquipsKey(player);
        container._lastRenderedJudgingKey = currentJudgingKey;
        container._lastRenderedSkillsKey = currentSkillsKey;
        container._lastRenderedRoleKey = currentRoleKey;
        container._lastRenderedHeroKey = currentHeroKey;
        container._lastRenderedDualHeroState = currentDualHeroState;
    }

    _buildPlayerPanelFull(container, player, isActive, isSelf) {
        const g = this.game;

        const savedPositionClasses = [];
        if (container.classList.contains('player-position')) {
            container.classList.forEach(cls => {
                if (cls !== 'player-position' && cls !== 'player-panel') {
                    savedPositionClasses.push(cls);
                }
            });
        }
        
        const hasAvatarShake = !player.isDead && player.shaking;
        
        const factionClass = player.faction ? `faction-${player.faction}` : 'faction-unknown';
        const factionName = { wei: '魏', shu: '蜀', wu: '吴', qun: '群' }[player.faction] || '未选择';
        
        let hpHtml = '';
        const isAnDualHero = (player.isDualHeroMode && player.dualHeroSubMode === 'an') || 
                             (g.isDualHeroMode && g.dualHeroSubMode === 'an');
        const effectiveMaxHp = player.maxHp > 0 ? player.maxHp : (isAnDualHero ? 3 : 4);
        const effectiveHp = (player.hp !== undefined && player.hp >= 0) ? player.hp : effectiveMaxHp;
        for (let i = 0; i < effectiveMaxHp; i++) {
            hpHtml += `<div class="hp-point ${i >= effectiveHp ? 'lost' : ''}"></div>`;
        }
        
        const equipsHtml = g._buildEquipsHtml(player, isSelf);
        const judgingHtml = g._buildJudgingHtml(player);
        const skillsHtml = g._buildSkillsHtml(player, isSelf);
        const roleTeamBadge = g._buildRoleBadgeHtml(player, isSelf);
        
        let extraClasses = '';
        if (player.flipped && !player.isDead) extraClasses += ' flipped';
        if (player.chained && !player.isDead) extraClasses += ' chained';
        
        // 2v2模式：添加队伍边框类
        if (g.gameMode === '2v2' && player.team) {
            extraClasses += player.team === 'blue' ? ' team-blue' : ' team-red';
        }
        
        let avatarHtml = '';
        const displayName = g._getPlayerDisplayName(player, isSelf);
        
        if (player.isDualHeroMode) {
            const heroInfo = player.getHeroInfoForDisplay(isSelf);
            const primaryHero = heroInfo.primary;
            const secondaryHero = heroInfo.secondary;
            
            // 双武将模式：显示两个头像
            const primaryImg = (primaryHero.revealed || isSelf) && primaryHero.data && primaryHero.data.avatar
                ? g._normalizePath(primaryHero.data.avatar)
                : g._normalizePath('images/heroes/wujiangbeimian.jpg');
            const secondaryImg = (secondaryHero.revealed || isSelf) && secondaryHero.data && secondaryHero.data.avatar
                ? g._normalizePath(secondaryHero.data.avatar)
                : g._normalizePath('images/heroes/wujiangbeimian.jpg');
            const primaryName = (primaryHero.revealed || isSelf) && primaryHero.data ? primaryHero.data.name : '?';
            const secondaryName = (secondaryHero.revealed || isSelf) && secondaryHero.data ? secondaryHero.data.name : '?';
            
            avatarHtml = `<div class="dual-hero-avatar-container"><div class="dual-hero-avatar primary" style="background-image:url('${primaryImg}');background-size:cover;background-position:center;cursor:pointer;" onclick="game.showHeroInfo('${player.id}', '${HERO_SLOT.PRIMARY}')"><span style="display:none;">${primaryName[0]}</span></div><div class="dual-hero-avatar secondary" style="background-image:url('${secondaryImg}');background-size:cover;background-position:center;cursor:pointer;" onclick="game.showHeroInfo('${player.id}', '${HERO_SLOT.SECONDARY}')"><span style="display:none;">${secondaryName[0]}</span></div></div>`;
            
            if (isSelf && player.dualHeroSubMode === 'an') {
                const hiddenHeroes = player.heroes.filter(h => h.status === HERO_STATUS.HIDDEN);
                if (hiddenHeroes.length > 0) {
                    if (hiddenHeroes.length === 2) {
                        // 两个武将都未亮将，显示一个按钮弹出选择
                        avatarHtml += `
                            <button class="reveal-hero-btn" onclick="event.stopPropagation(); game.showRevealHeroChoice('${player.id}')">
                                亮出武将
                            </button>
                        `;
                    } else {
                        // 只有一个武将未亮将，直接显示该按钮
                        for (const hh of hiddenHeroes) {
                            const slotLabel = hh.slot === HERO_SLOT.PRIMARY ? '主将' : '副将';
                            const heroName = hh.data ? hh.data.name : slotLabel;
                            avatarHtml += `
                                <button class="reveal-hero-btn" onclick="event.stopPropagation(); game.requestRevealHero('${player.id}', '${hh.slot}')">
                                    亮出${slotLabel}：${heroName}
                                </button>
                            `;
                        }
                    }
                }
            } else if (isSelf) {
                if (!secondaryHero.revealed) {
                    avatarHtml += `
                        <button class="reveal-hero-btn" onclick="event.stopPropagation(); game.revealSecondaryHero('${player.id}')">
                            登场副将
                        </button>
                    `;
                }
            }
        } else {
            // 单武将模式
            const heroAvatar = g._normalizePath(player.hero && player.hero.avatar ? player.hero.avatar : 'images/heroes/wujiangbeimian.jpg');
            const heroName = player.hero && player.hero.name ? player.hero.name : (player.name || '?');
            avatarHtml = `<div class="hero-avatar" style="background-image:url('${heroAvatar}');background-size:cover;background-position:center;cursor:pointer;" onclick="game.showHeroInfo('${player.id}', null)"><span style="display:none;">${heroName[0]}</span></div>`;
        }

        // 横置状态指示器 - 始终渲染但通过CSS控制可见性，避免高度跳动
        const chainIndicatorHtml = '<div class="chain-indicator" title="铁索连环" style="display:' + (player.chained && !player.isDead ? 'block' : 'none') + ';"></div>';
        
        // 翻面状态指示器 - 始终渲染但通过CSS控制可见性
        const flipIndicatorHtml = '<div class="flip-indicator" title="翻面" style="display:' + (player.flipped && !player.isDead ? 'block' : 'none') + ';"></div>';
        
        // 当前玩家回合计时器 - 始终渲染但通过CSS控制可见性
        const timerHtml = `<div class="turn-timer normal" id="turn-timer-${player.id}" style="display:${isActive ? 'block' : 'none'};">⏱</div>`;
        
        const heroBackgroundHtml = g._buildHeroBackgroundHtml(player, isSelf);


        container.innerHTML = `
            <div class="player-panel hero-image-mode ${isActive ? 'active' : ''} ${player.isDead ? 'dead' : ''}${extraClasses}${player.isDualHeroMode ? ' has-dual-hero' : ''}" data-player-id="${player.id}">
                ${heroBackgroundHtml}
                ${chainIndicatorHtml}
                ${judgingHtml}
                ${timerHtml}
                <div class="player-header" style="position:relative;z-index:2;">
                    ${avatarHtml}
                    ${flipIndicatorHtml}
                    <div class="player-info" data-player-name="${player.customName || player.name}" style="position:relative;z-index:2;">
                        <div class="hero-name-row">
                            <div class="hero-name">${displayName}</div>
                            <span class="faction-badge ${factionClass}">${factionName}</span>
                            ${roleTeamBadge}
                        </div>
                        <div class="hp-bar" style="position:relative;z-index:2;">${hpHtml}</div>
                    </div>
                </div>
                <div class="equip-area" style="position:relative;z-index:2;">${equipsHtml}</div>
                ${!player.isDead ? g.renderOpponentHand(player) : ''}
                ${skillsHtml}
            </div>
        `;
        
        // 防御性恢复：确保 innerHTML 替换后容器的位置类仍然存在
        // （正常情况下 innerHTML 不影响容器自身的类，但做防御性检查以防万一）
        if (savedPositionClasses.length > 0) {
            if (!container.classList.contains('player-position')) {
                container.classList.add('player-position');
            }
            for (const cls of savedPositionClasses) {
                if (!container.classList.contains(cls)) {
                    container.classList.add(cls);
                }
            }
        }
        
        // 缓存渲染状态用于增量更新
        container._lastRenderedPlayerId = player.id;
        container._lastRenderedHp = effectiveHp;
        container._lastRenderedMaxHp = effectiveMaxHp;
        container._lastRenderedActive = isActive;
        container._lastRenderedDead = player.isDead;
        container._lastRenderedChained = player.chained;
        container._lastRenderedHandCount = player.handCardCount !== undefined ? player.handCardCount : (player.hand ? player.hand.length : 0);
        container._lastRenderedEquipsKey = g._getEquipsKey(player);
        container._lastRenderedJudgingKey = g._getJudgingKey(player);
        container._lastRenderedSkillsKey = g._getSkillsKey(player);
        container._lastRenderedRoleKey = g._getRoleKey(player, isSelf);
        container._lastRenderedHeroKey = player.heroKey || '';
        container._lastRenderedDualHeroState = player.isDualHeroMode
            ? (player.heroes || []).map(h => `${h.key}:${h.status}`).join(',')
            : '';
        
        if (g.testMode && player.isAI && !player.isDead) {
            const panelEl = container.querySelector('.player-panel');
            if (panelEl) {
                panelEl.style.cursor = 'pointer';
                panelEl.addEventListener('click', (e) => {
                    if (e.target.closest('.skill-btn') || e.target.closest('.equip-slot') || e.target.closest('.role-badge') || e.target.closest('.reveal-hero-btn')) {
                        return;
                    }
                    g.outputAIStrategy(player);
                });
            }
        }
    }

    _verifyPositionClasses(panel, playerIndex) {
        const g = this.game;
        if (!g.positionMap || !g.playerLayouts) return;
        
        const count = g.players.length;
        const layout = g.gameMode === 'identity' ? g.playerLayouts[count] : 
                       (g.playerLayouts[count] || g.playerLayouts[Math.min(count, 8)]);
        if (!layout || playerIndex >= layout.length) return;
        
        const expectedPositionClass = layout[playerIndex];
        
        // 检查是否包含 player-position 基类
        if (!panel.classList.contains('player-position')) {
            panel.classList.add('player-position');
        }
        
        // 检查是否包含正确的位置类
        if (!panel.classList.contains(expectedPositionClass)) {
            // 移除所有可能的位置类
            const allPositionClasses = ['bottom', 'top', 'left', 'right', 'top-left', 'top-right', 
                'top-center-left', 'top-center-right', 'bottom-left', 'bottom-right', 
                'left-top', 'left-bottom', 'right-top', 'right-bottom'];
            allPositionClasses.forEach(cls => panel.classList.remove(cls));
            // 添加正确的位置类
            panel.classList.add(expectedPositionClass);
        }
    }

    _ensureSlotPositionClass(panel, slotIndex, playerCount) {
        const g = this.game;
        const simpleLayouts = {
            2: ['bottom', 'top'],
            3: ['bottom', 'right', 'top'],
            4: ['bottom', 'right', 'top', 'left']
        };
        const layout = simpleLayouts[playerCount] || g.playerLayouts[playerCount];
        if (!layout || slotIndex >= layout.length) return;
        
        const expectedClass = layout[slotIndex];
        
        if (!panel.classList.contains('player-position')) {
            panel.classList.add('player-position');
        }
        if (!panel.classList.contains(expectedClass)) {
            const allPositionClasses = ['bottom', 'top', 'left', 'right', 'top-left', 'top-right', 
                'top-center-left', 'top-center-right', 'bottom-left', 'bottom-right', 
                'left-top', 'left-bottom', 'right-top', 'right-bottom'];
            allPositionClasses.forEach(cls => panel.classList.remove(cls));
            panel.classList.add(expectedClass);
        }
    }

    _getEquipsKey(player) {
        const g = this.game;
        const slots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        return slots.map(s => {
            const e = player.equips[s];
            return e ? `${s}:${e.key}:${e.name}` : `${s}:empty`;
        }).join('|');
    }

    _getJudgingKey(player) {
        const g = this.game;
        if (!player.judging || player.judging.length === 0) return 'none';
        return player.judging.map(c => c ? c.key : 'null').join('|');
    }

    _getSkillsKey(player) {
        const g = this.game;
        const displaySkills = player.isDualHeroMode ? player.getRevealedSkills() : player.skills;
        if (displaySkills.length === 0) return 'none';
        return displaySkills.map(s => `${s.name}:${s.type}:${s.used || 0}:${s.hidden ? 'h' : 'v'}`).join('|');
    }

    _getPlayerDisplayName(player, isSelf) {
        const g = this.game;
        if (player.isDualHeroMode) {
            const heroInfo = player.getHeroInfoForDisplay(isSelf);
            const primaryHero = heroInfo.primary;
            const secondaryHero = heroInfo.secondary;
            const isAnMode = player.dualHeroSubMode === 'an';

            let primaryName;
            if (isAnMode && !primaryHero.revealed && !isSelf) {
                primaryName = '???';
            } else {
                primaryName = primaryHero.data ? primaryHero.data.name : '?';
            }

            let secondaryName;
            if (secondaryHero.revealed || isSelf) {
                secondaryName = secondaryHero.data ? secondaryHero.data.name : '?';
            } else {
                secondaryName = '?';
            }

            return `${primaryName}/${secondaryName}`;
        }
        return player.name;
    }

    _getRoleKey(player, isSelf) {
        const g = this.game;
        if (g.gameMode === '2v2' && player.role && player.team) return `2v2:${player.role}:${player.team}`;
        if (g.gameMode === 'identity' && player.role) {
            const showRole = player.role === 'lord' || player.isDead || g.gameState === 'ended' || g.testMode || isSelf;
            if (showRole) return `id:${player.role}:shown`;
            if (player.roleMark) return `id:${player.roleMark}:mark`;
            return 'id:unknown';
        }
        return 'none';
    }

    showGuanxingArrangeDialog() {
        const g = this.game;
        if (!g._guanxingData) {
            console.error('[Game] showGuanxingArrangeDialog: no guanxing data');
            return;
        }

        const { cards, player } = g._guanxingData;
        
        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('card-select-dialog');
        const titleEl = document.getElementById('card-select-title');
        const messageEl = document.getElementById('card-select-message');
        const cardsContainer = document.getElementById('card-select-cards');

        if (!dialog || !titleEl || !messageEl || !cardsContainer) {
            console.warn('[Game] card-select-dialog elements missing, recreating...');
            g._ensureCardSelectDialogExists();
            setTimeout(() => g.showGuanxingArrangeDialog(), 100);
            return;
        }

        titleEl.textContent = '【观星】';
        messageEl.textContent = '拖拽卡牌到不同区域或调换顺序，点击确认完成';
        
        const bottomPileCards = [];
        const allCards = [...cards];
        
        let draggedCard = null;
        let draggedFromLocation = null;
        
        const renderGuanxingUI = () => {
            cardsContainer.innerHTML = `
                <div style="margin-bottom: 20px;">
                    <div style="font-size: 14px; color: #aaa; margin-bottom: 10px; text-align: center; border-bottom: 1px solid #666; padding-bottom: 5px;">牌堆顶部（左侧先摸，点击移到下方）</div>
                    <div id="guanxing-hand" style="min-height: 110px; display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; padding: 10px; background: rgba(0,0,0,0.2); border-radius: 10px; border: 2px dashed #666;"></div>
                </div>
                
                <div style="margin-bottom: 20px;">
                    <div style="font-size: 14px; color: #aaa; margin-bottom: 10px; text-align: center; border-bottom: 1px solid #666; padding-bottom: 5px;">牌堆底部（后摸，点击移回上方）</div>
                    <div id="guanxing-bottom" style="min-height: 110px; display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; padding: 10px; background: rgba(0,0,0,0.2); border-radius: 10px; border: 2px dashed #666;"></div>
                </div>
            `;
            
            const setupDropZone = (container, location) => {
                container.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    if (draggedCard && draggedFromLocation !== location) {
                        container.style.borderColor = '#ffd700';
                        container.style.backgroundColor = 'rgba(255, 215, 0, 0.1)';
                    }
                });
                
                container.addEventListener('dragleave', () => {
                    container.style.borderColor = '#666';
                    container.style.backgroundColor = 'rgba(0,0,0,0.2)';
                });
                
                container.addEventListener('drop', (e) => {
                    e.preventDefault();
                    container.style.borderColor = '#666';
                    container.style.backgroundColor = 'rgba(0,0,0,0.2)';
                    
                    if (draggedCard && draggedFromLocation !== location) {
                        moveCard(draggedCard, draggedFromLocation, location);
                    }
                });
            };
            
            const renderCardInLocation = (card, location, index) => {
                const cardEl = document.createElement('div');
                cardEl.className = `response-card-option`;
                cardEl.dataset.index = allCards.indexOf(card);
                cardEl.dataset.location = location;
                cardEl.dataset.cardIndex = index;
                cardEl.innerHTML = this.renderCardFront(card);
                cardEl.style.cursor = 'pointer';
                cardEl.draggable = true;
                
                cardEl.onclick = () => {
                    const currentLocation = cardEl.dataset.location;
                    let targetLocation;
                    
                    if (currentLocation === 'bottom') {
                        targetLocation = 'hand';
                    } else {
                        targetLocation = 'bottom';
                    }
                    
                    moveCard(card, currentLocation, targetLocation);
                };
                
                cardEl.addEventListener('dragstart', (e) => {
                    draggedCard = card;
                    draggedFromLocation = location;
                    cardEl.style.opacity = '0.5';
                    e.dataTransfer.effectAllowed = 'move';
                });
                
                cardEl.addEventListener('dragend', () => {
                    cardEl.style.opacity = '1';
                    draggedCard = null;
                    draggedFromLocation = null;
                });
                
                cardEl.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (draggedCard && draggedCard !== card && draggedFromLocation === location) {
                        cardEl.style.border = '3px solid #ffd700';
                    }
                });
                
                cardEl.addEventListener('dragleave', () => {
                    cardEl.style.border = '';
                });
                
                cardEl.addEventListener('drop', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    cardEl.style.border = '';
                    
                    if (draggedCard && draggedCard !== card && draggedFromLocation === location) {
                        swapCardsInSameLocation(card, draggedCard, location);
                    }
                });
                
                return cardEl;
            };
            
            const moveCard = (card, fromLocation, toLocation) => {
                if (fromLocation === 'bottom') {
                    const idx = bottomPileCards.indexOf(card);
                    if (idx > -1) bottomPileCards.splice(idx, 1);
                }
                
                if (toLocation === 'bottom') {
                    bottomPileCards.push(card);
                }
                
                renderGuanxingUI();
            };
            
            const swapCardsInSameLocation = (card1, card2, location) => {
                let cardArray;
                if (location === 'bottom') {
                    cardArray = bottomPileCards;
                    const idx1 = cardArray.indexOf(card1);
                    const idx2 = cardArray.indexOf(card2);
                    if (idx1 > -1 && idx2 > -1) {
                        const temp = cardArray[idx1];
                        cardArray[idx1] = cardArray[idx2];
                        cardArray[idx2] = temp;
                    }
                } else {
                    const idx1 = allCards.indexOf(card1);
                    const idx2 = allCards.indexOf(card2);
                    if (idx1 > -1 && idx2 > -1) {
                        const temp = allCards[idx1];
                        allCards[idx1] = allCards[idx2];
                        allCards[idx2] = temp;
                    }
                }
                
                renderGuanxingUI();
            };
            
            const remainingHandCards = allCards.filter(c => !bottomPileCards.includes(c));
            remainingHandCards.forEach((card, i) => {
                document.getElementById('guanxing-hand').appendChild(renderCardInLocation(card, 'hand', i));
            });
            
            setupDropZone(document.getElementById('guanxing-hand'), 'hand');
            
            bottomPileCards.forEach((card, i) => {
                document.getElementById('guanxing-bottom').appendChild(renderCardInLocation(card, 'bottom', i));
            });
            
            setupDropZone(document.getElementById('guanxing-bottom'), 'bottom');
        };
        
        renderGuanxingUI();
        
        overlay.classList.remove('hidden');
        overlay.style.display = '';
        dialog.classList.remove('hidden');
        dialog.style.display = '';
        
        const confirmGuanxing = () => {
            document.getElementById('card-select-confirm').onclick = null;
            document.getElementById('card-select-cancel').onclick = null;
            
            overlay.classList.add('hidden');
            overlay.style.display = 'none';
            dialog.classList.add('hidden');
            dialog.style.display = 'none';
            
            const bottomCardIds = bottomPileCards.map(c => c.id);
            const remainingHandCards = allCards.filter(c => !bottomPileCards.includes(c));
            const topCardIds = remainingHandCards.map(c => c.id);
            
            if (g.networkAdapter) {
                g.networkAdapter.sendResponse('confirm', null, { bottomCardIds, topCardIds, responseType: 'guanxing_arrange' });
            }
            
            g.log(`${player.name} 完成【观星】`, 'skill');
            g._guanxingData = null;
        };
        
        const cancelGuanxing = () => {
            document.getElementById('card-select-confirm').onclick = null;
            document.getElementById('card-select-cancel').onclick = null;
            
            overlay.classList.add('hidden');
            overlay.style.display = 'none';
            dialog.classList.add('hidden');
            dialog.style.display = 'none';
            
            if (g.networkAdapter) {
                g.networkAdapter.sendResponse('pass', null, { responseType: 'guanxing_arrange' });
            }
            
            g.log(`${player.name} 取消【观星】`, 'skill');
            g._guanxingData = null;
        };
        
        document.getElementById('card-select-confirm').onclick = confirmGuanxing;
        document.getElementById('card-select-cancel').onclick = cancelGuanxing;
    }

    async showRevealCardDialog(options = {}) {
        const g = this.game;
        const {
            player,
            cards = [],
            title: customTitle,
            subtitle,
            hint,
            context,
            showConfirmButton = true,
            autoCloseMs = 0,
            onConfirm
        } = options;

        if (!player || cards.length === 0) return;

        const contextLabelMap = {
            huogong: '火攻',
            fanjian: '反间',
            pindian: '拼点',
            guanxing: '观星',
            zhiheng: '制衡'
        };

        const suitDisplayMap = { heart: '♥', diamond: '♦', club: '♣', spade: '♠', '♥': '♥', '♦': '♦', '♣': '♣', '♠': '♠' };
        const suitChineseMap = { heart: '红桃', diamond: '方块', club: '梅花', spade: '♠', '♥': '红桃', '♦': '方块', '♣': '梅花', '♠': '黑桃' };

        const overlay = document.createElement('div');
        overlay.className = 'reveal-card-dialog-overlay';

        const dialog = document.createElement('div');
        dialog.className = 'reveal-card-dialog';

        if (context && contextLabelMap[context]) {
            const badge = document.createElement('div');
            badge.className = 'reveal-card-dialog-context-badge';
            badge.textContent = contextLabelMap[context];
            dialog.appendChild(badge);
        }

        const title = document.createElement('div');
        title.className = 'reveal-card-dialog-title';
        title.textContent = customTitle || `${player.name} 展示的牌`;
        dialog.appendChild(title);

        if (subtitle) {
            const subtitleEl = document.createElement('div');
            subtitleEl.className = 'reveal-card-dialog-subtitle';
            subtitleEl.textContent = subtitle;
            dialog.appendChild(subtitleEl);
        }

        const cardsContainer = document.createElement('div');
        cardsContainer.className = 'reveal-card-dialog-cards';

        cards.forEach(card => {
            const cardEl = document.createElement('div');
            cardEl.className = 'reveal-card-dialog-card';

            const nameEl = document.createElement('div');
            nameEl.className = 'reveal-card-dialog-card-name';
            nameEl.textContent = card.name;
            cardEl.appendChild(nameEl);

            const suitName = typeof card.suit === 'object' ? card.suit.name : card.suit;
            const suitColor = typeof card.suit === 'object' ? card.suit.color : (card.suit === 'heart' || card.suit === 'diamond' || card.color === 'red' ? 'red' : 'black');
            const suitDisplay = suitDisplayMap[suitName] || suitName;

            const suitEl = document.createElement('div');
            suitEl.className = `reveal-card-dialog-card-suit ${suitColor === 'red' ? 'red' : 'black'}`;
            suitEl.textContent = `${suitDisplay}${card.rank || ''}`;
            cardEl.appendChild(suitEl);

            cardsContainer.appendChild(cardEl);
        });
        dialog.appendChild(cardsContainer);

        if (hint) {
            const hintEl = document.createElement('div');
            hintEl.className = 'reveal-card-dialog-hint';
            hintEl.textContent = hint;
            dialog.appendChild(hintEl);
        }

        let autoCloseBarInner = null;

        if (autoCloseMs > 0) {
            const autoCloseBar = document.createElement('div');
            autoCloseBar.className = 'reveal-card-dialog-auto-close-bar';
            autoCloseBarInner = document.createElement('div');
            autoCloseBarInner.className = 'reveal-card-dialog-auto-close-bar-inner';
            autoCloseBarInner.style.width = '100%';
            autoCloseBar.appendChild(autoCloseBarInner);
            dialog.appendChild(autoCloseBar);
        }

        if (showConfirmButton) {
            const confirmBtn = document.createElement('button');
            confirmBtn.className = 'reveal-card-dialog-confirm-btn';
            confirmBtn.textContent = '确认';
            dialog.appendChild(confirmBtn);
        }

        overlay.appendChild(dialog);
        document.body.appendChild(overlay);

        requestAnimationFrame(() => {
            overlay.classList.add('visible');
        });

        return new Promise(resolve => {
            let resolved = false;

            const close = () => {
                if (resolved) return;
                resolved = true;
                overlay.classList.remove('visible');
                setTimeout(() => {
                    if (document.body.contains(overlay)) {
                        overlay.remove();
                    }
                    resolve();
                }, 400);
            };

            if (showConfirmButton) {
                const confirmBtn = dialog.querySelector('.reveal-card-dialog-confirm-btn');
                if (confirmBtn) {
                    confirmBtn.onclick = () => {
                        if (onConfirm) onConfirm();
                        close();
                    };
                }
            }

            if (autoCloseMs > 0) {
                if (autoCloseBarInner) {
                    autoCloseBarInner.style.transitionDuration = `${autoCloseMs}ms`;
                    requestAnimationFrame(() => {
                        autoCloseBarInner.style.width = '0%';
                    });
                }
                setTimeout(() => {
                    close();
                }, autoCloseMs);
            }
        });
    }


}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GameUI };
}
