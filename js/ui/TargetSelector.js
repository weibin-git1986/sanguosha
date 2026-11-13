// 目标选择器模块

class TargetSelector {
    constructor(game) {
        this.game = game;
        this.selectedTargets = [];
        this.targetLineElements = [];
        this.skillTargetIds = null;
        this.skillTargetCallback = null;
        this.skillTargetClickHandler = null;
    }

    selectTarget(player, panel) {
        const game = this.game;
        const effectiveCard = game.selectedEffectiveCard || game.selectedCard;
        
        if (game.multiTargetConfig) {
            game.handleMultiTargetSelect(player, panel, game.multiTargetConfig);
            return;
        }
        
        document.querySelectorAll('.player-panel').forEach(el => el.classList.remove('selected-target'));
        panel.classList.add('selected-target');
        game.selectedTarget = player;
        document.getElementById('btn-confirm').style.display = 'inline-block';
        game.showTip(`已选择 ${player.name}，点击"确定"使用`);
    }

    clearTargetSelection() {
        document.querySelectorAll('.player-panel').forEach(el => {
            el.classList.remove('selectable', 'selected-target');
            el.removeAttribute('data-skill-target');
            el.onclick = null;
        });
        this.game.selectedTarget = null;
        this.skillTargetIds = null;
        this.skillTargetCallback = null;
        if (this.skillTargetClickHandler) {
            const mainArea = document.getElementById('main-area');
            if (mainArea) {
                mainArea.removeEventListener('click', this.skillTargetClickHandler);
            }
            this.skillTargetClickHandler = null;
        }
        document.getElementById('btn-confirm').style.display = 'none';
        document.getElementById('btn-recast').style.display = 'none';
    }

    drawTargetLines(sourcePlayer, targetPlayers, currentCardX, currentCardY) {
        const linesLayer = document.getElementById('target-lines-layer');
        if (!linesLayer) return;

        // Bug3 修复（2026-07-31）：从 UIStyleConfig.TARGET_SELECTOR 读取连线样式
        //   原因：原代码硬编码 stroke='#3498db' / '#e74c3c'，违反"不硬编码"规则。
        //   修复：统一从 UIStyleConfig.TARGET_SELECTOR.line 读取，单一数据源。
        //   复用：UIStyleConfig 是项目已有的 UI 配置中心，直接复用其 getLineStyle 接口。
        const styleConfig = (typeof UIStyleConfig !== 'undefined' && UIStyleConfig.TARGET_SELECTOR) || null;
        const sourceStyle = styleConfig ? styleConfig.getLineStyle('source') : { stroke: '#3498db', strokeWidth: '2', opacity: '0.7' };
        const targetStyle = styleConfig ? styleConfig.getLineStyle('target') : { stroke: '#e74c3c', strokeWidth: '4', strokeDasharray: '10,5', opacity: '0.8' };

        let lineIdx = 0;

        if (sourcePlayer) {
            const sourceEl = this.game.getPlayerElement(sourcePlayer);

            if (sourceEl) {
                const sourceRect = sourceEl.getBoundingClientRect();
                const sourceX = sourceRect.left + sourceRect.width / 2;
                const sourceY = sourceRect.top + sourceRect.height / 2;

                let sourceLine = this.targetLineElements[0];
                if (!sourceLine) {
                    sourceLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                    sourceLine.setAttribute('stroke', sourceStyle.stroke);
                    sourceLine.setAttribute('stroke-width', sourceStyle.strokeWidth);
                    sourceLine.setAttribute('opacity', sourceStyle.opacity);
                    this.targetLineElements[0] = sourceLine;
                    linesLayer.appendChild(sourceLine);
                }

                sourceLine.setAttribute('x1', sourceX);
                sourceLine.setAttribute('y1', sourceY);
                sourceLine.setAttribute('x2', currentCardX);
                sourceLine.setAttribute('y2', currentCardY);

                lineIdx = 1;
            }
        }

        if (targetPlayers && targetPlayers.length > 0) {
            targetPlayers.forEach((player, idx) => {
                const playerEl = this.game.getPlayerElement(player);

                if (!playerEl) return;

                const playerRect = playerEl.getBoundingClientRect();
                const targetX = playerRect.left + playerRect.width / 2;
                const targetY = playerRect.top + playerRect.height / 2;

                const actualLineIdx = lineIdx + idx;
                let line = this.targetLineElements[actualLineIdx];
                if (!line) {
                    line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                    line.setAttribute('stroke', targetStyle.stroke);
                    line.setAttribute('stroke-width', targetStyle.strokeWidth);
                    if (targetStyle.strokeDasharray) {
                        line.setAttribute('stroke-dasharray', targetStyle.strokeDasharray);
                    }
                    line.setAttribute('opacity', targetStyle.opacity);
                    this.targetLineElements[actualLineIdx] = line;
                    linesLayer.appendChild(line);
                }

                line.setAttribute('x1', currentCardX);
                line.setAttribute('y1', currentCardY);
                line.setAttribute('x2', targetX);
                line.setAttribute('y2', targetY);
            });
        }

        const totalLines = 1 + (targetPlayers ? targetPlayers.length : 0);
        for (let i = totalLines; i < this.targetLineElements.length; i++) {
            if (this.targetLineElements[i]) {
                this.targetLineElements[i].remove();
                this.targetLineElements[i] = null;
            }
        }
    }

    clearTargetLines() {
        const linesLayer = document.getElementById('target-lines-layer');
        if (linesLayer) {
            linesLayer.innerHTML = '';
        }
        this.targetLineElements = [];
    }

    highlightValidTargets(players) {
        this.game.players.forEach((player, index) => {
            if (player.isDead) return;
            
            const container = this.game.getPlayerElement(player);
            const panel = container ? container.querySelector('.player-panel') : null;
            
            if (players.includes(player)) {
                if (panel) {
                    panel.classList.add('selectable');
                    panel.onclick = () => this.selectTarget(player, panel);
                }
            }
        });
    }

    showTargetSelectionUI(validTargets, callback) {
        this.showSkillTargets(validTargets, callback);
    }

    showSkillTargets(players, callback) {
        const targetIds = players.map(p => p.id);
        
        this.skillTargetIds = targetIds;
        this.skillTargetCallback = callback;
        
        this.game.players.forEach((player, index) => {
            if (player.isDead) return;
            
            const container = this.game.getPlayerElement(player);
            const panel = container ? container.querySelector('.player-panel') : null;
            
            if (targetIds.includes(player.id)) {
                if (panel) {
                    panel.classList.add('selectable');
                    panel.setAttribute('data-skill-target', 'true');
                }
            }
        });
        
        if (!this.skillTargetClickHandler) {
            this.skillTargetClickHandler = (e) => {
                const panel = e.target.closest('.player-panel[data-skill-target="true"]');
                if (panel && this.skillTargetCallback) {
                    const playerId = parseInt(panel.getAttribute('data-player-id'));
                    const player = this.game.players.find(p => p.id === playerId);
                    if (player && this.skillTargetIds && this.skillTargetIds.includes(playerId)) {
                        this.skillTargetCallback(player);
                    }
                }
            };
            document.getElementById('main-area').addEventListener('click', this.skillTargetClickHandler);
        }
    }

    async askForTargetSelect(validTargets, tipMessage = '请选择目标') {
        return new Promise((resolve) => {
            this.game.showTip(tipMessage);
            this.showSkillTargets(validTargets, (target) => {
                this.clearTargetSelection();
                resolve(target);
            });
        });
    }

    async selectTargetAsync(player, validTargets, options = {}) {
        if (validTargets.length === 0) return null;
        if (validTargets.length === 1 && options.autoSelect !== false) {
            return validTargets[0];
        }
        
        if (player.isAI) {
            return this.selectTargetForAI(player, validTargets, options);
        }
        
        return await this.askForTargetSelect(validTargets, options.tipMessage);
    }

    selectTargetForAI(player, validTargets, options) {
        if (options.preferLowHp) {
            return validTargets.sort((a, b) => a.hp - b.hp)[0];
        }
        if (options.preferHighThreat) {
            if (player.advancedAI) {
                return player.advancedAI.getBiggestThreat(validTargets, options.forShaOrJuedou, this.game);
            }
        }
        return validTargets[Utils.randomInt(0, validTargets.length - 1)];
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { TargetSelector };
}
