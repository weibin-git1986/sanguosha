/**
 * GameResponseDialog - 响应对话框系统
 *
 * 从 Game.js 提取的响应弹窗相关方法。
 * 纯 DOM/视觉操作，通过 this.game 访问 Game 实例的响应状态（responseTimer, responseCallback 等）。
 */
class GameResponseDialog {
    constructor(game) {
        this.game = game;
    }

    // ========== 消息格式化 ==========

    _formatResponseMessage(message) {
        try {
            if (!message) return message || '';
            if (typeof message !== 'string') {
                console.warn('[GameResponseDialog] _formatResponseMessage: non-string input:', typeof message, message);
                return String(message);
            }

            let result = message;
            const skillNames = SKILL_DATABASE ? Object.values(SKILL_DATABASE).map(s => s.name) : [];
            const cardNames = CARD_DATABASE ? Object.values(CARD_DATABASE).map(c => c.name) : [];

            result = result.replace(/【([^】]+)】/g, (match, content) => {
                if (skillNames && skillNames.includes(content)) {
                    return `<span class="msg-skill">【${content}】</span>`;
                } else if (cardNames && cardNames.includes(content)) {
                    return `<span class="msg-card">【${content}】</span>`;
                } else {
                    return `<span class="msg-card">【${content}】</span>`;
                }
            });

            const actionWords = ['使用', '打出', '抵消', '救助', '发动', '选择', '弃置', '获得', '摸', '回复', '造成', '受到', '失去', '翻面', '横置', '重置'];
            actionWords.forEach(word => {
                const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const regex = new RegExp(`(${escaped})`, 'g');
                result = result.replace(regex, '<span class="msg-action">$1</span>');
            });

            const statusWords = ['濒死', '正面', '背面', '连环状态', '横置', '重置', '翻面'];
            statusWords.forEach(word => {
                const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const regex = new RegExp(`(${escaped})`, 'g');
                result = result.replace(regex, '<span class="msg-status">$1</span>');
            });

            const targetMarkers = ['对 ', '向 ', '给 '];
            let tempResult = result;
            targetMarkers.forEach(marker => {
                const index = tempResult.indexOf(marker);
                if (index !== -1) {
                    let rest = tempResult.substring(index + marker.length);
                    const endIndex = rest.search(/[，。？！、\s<>]/);
                    const targetName = endIndex === -1 ? rest : rest.substring(0, endIndex);
                    if (targetName && targetName.length > 1 && !targetName.includes('<') && !targetName.includes('>')) {
                        result = result.replace(marker + targetName, `${marker}<span class="msg-target">${targetName}</span>`);
                    }
                }
            });

            const firstWordMatch = result.match(/^([^\s【】，。？！<]+)/);
            if (firstWordMatch && !result.startsWith('<span')) {
                const firstWord = firstWordMatch[1];
                if (firstWord.length > 1 && !actionWords.includes(firstWord) && !firstWord.includes('【')) {
                    result = result.replace(new RegExp(`^(${firstWord})([^<])`), '<span class="msg-user">$1</span>$2');
                }
            }

            return result;
        } catch (error) {
            console.error('[GameResponseDialog] _formatResponseMessage error:', error, 'input:', message);
            return message || '';
        }
    }

    // ========== 响应弹窗 DOM 脚手架 ==========

    _ensureResponseDialogExists() {
        if (document.getElementById('response-dialog')) return;

        const dialog = document.createElement('div');
        dialog.id = 'response-dialog';
        dialog.className = 'response-dialog hidden';

        dialog.innerHTML = `
            <div class="response-title">需要响应</div>
            <div class="response-context hidden" id="response-context">
                <span class="response-context-source" id="response-context-source"></span>
                <span class="response-context-arrow">→</span>
                <span class="response-context-target" id="response-context-target"></span>
                <span class="response-context-card" id="response-context-card"></span>
            </div>
            <div class="response-message" id="response-message">请选择是否响应</div>
            <div class="response-cards" id="response-cards"></div>
            <div class="response-buttons">
                <button class="response-btn confirm" id="response-confirm" onclick="game.confirmResponse()">确定</button>
                <button class="response-btn cancel" id="response-cancel" onclick="game.cancelResponse()">取消</button>
            </div>
            <div class="response-keyboard-hint">
                <kbd>Enter</kbd> 确定<span class="hint-sep">·</span><kbd>Esc</kbd> 取消
            </div>
            <div class="response-timer" id="response-timer"></div>
        `;

        const overlay = document.getElementById('modal-overlay');
        if (overlay && overlay.parentNode) {
            overlay.parentNode.insertBefore(dialog, overlay.nextSibling);
        } else {
            const gameContainer = document.getElementById('game-container');
            if (gameContainer) {
                gameContainer.appendChild(dialog);
            } else {
                document.body.appendChild(dialog);
            }
        }
    }

    // ========== 响应弹窗 ==========

    showResponseDialog(title, message, cards, timeout = (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30), hasJiushi = false, hasNiepan = false, context = null) {
        const g = this.game;
        if (g.responseTimer) {
            clearInterval(g.responseTimer);
            g.responseTimer = null;
        }
        this.closeResponseDialog();

        return new Promise((resolve) => {
            let overlay = document.getElementById('modal-overlay');
            let dialog = document.getElementById('response-dialog');
            let messageEl = document.getElementById('response-message');
            let cardsEl = document.getElementById('response-cards');
            let timerEl = document.getElementById('response-timer');

            if (!dialog) {
                console.warn('[GameResponseDialog] showResponseDialog: response-dialog element not found, recreating...');
                this._ensureResponseDialogExists();
                dialog = document.getElementById('response-dialog');
                overlay = document.getElementById('modal-overlay');
                messageEl = document.getElementById('response-message');
                cardsEl = document.getElementById('response-cards');
                timerEl = document.getElementById('response-timer');
            }

            if (!dialog) {
                console.error('[GameResponseDialog] showResponseDialog: failed to recreate response-dialog, auto-passing');
                resolve({ confirmed: false, card: null });
                return;
            }

            g.responseCallback = resolve;
            g.responseSelectedCard = null;
            g.isYesNoMode = false;

            const confirmBtn = document.getElementById('response-confirm');
            const cancelBtn = document.getElementById('response-cancel');
            if (confirmBtn) {
                confirmBtn.textContent = '确定';
                confirmBtn.onclick = () => this.confirmResponse();
            }
            if (cancelBtn) {
                cancelBtn.textContent = '取消';
                cancelBtn.onclick = () => this.cancelResponse();
            }

            const titleEl = dialog.querySelector('.response-title');
            if (titleEl) {
                // P41 防御性检查：title 必须是 string，否则 DOM 渲染为 [object Object]
                if (typeof title !== 'string' || !title.trim()) {
                    console.warn('[GameResponseDialog] showResponseDialog: title is not a valid string, got:', title);
                    title = '需要响应';
                }
                titleEl.textContent = title;
            }
            if (messageEl) messageEl.innerHTML = this._formatResponseMessage(message);

            // 显示/隐藏上下文面板（源 → 目标 + 关联卡牌），用于无懈可击等场景
            const contextEl = document.getElementById('response-context');
            if (contextEl) {
                const hasContext = context && (context.sourcePlayerName || context.targetPlayerName || context.cardName);
                if (hasContext) {
                    const sourceEl = document.getElementById('response-context-source');
                    const targetEl = document.getElementById('response-context-target');
                    const cardEl = document.getElementById('response-context-card');
                    if (sourceEl) {
                        sourceEl.textContent = context.sourcePlayerName || '';
                        sourceEl.style.display = context.sourcePlayerName ? '' : 'none';
                    }
                    if (targetEl) {
                        targetEl.textContent = context.targetPlayerName || '';
                        targetEl.style.display = context.targetPlayerName ? '' : 'none';
                    }
                    if (cardEl) {
                        cardEl.textContent = context.cardName ? `【${context.cardName}】` : '';
                        cardEl.style.display = context.cardName ? '' : 'none';
                    }
                    const arrowEl = contextEl.querySelector('.response-context-arrow');
                    if (arrowEl) {
                        arrowEl.style.display = (context.sourcePlayerName && context.targetPlayerName) ? '' : 'none';
                    }
                    contextEl.classList.remove('hidden');
                } else {
                    contextEl.classList.add('hidden');
                }
            }

            if (cardsEl) {
                cardsEl.innerHTML = '';
                cardsEl.style.display = '';
            }
            if (cards && cards.length > 0 && cardsEl) {
                // 分离正常响应牌和转化牌（带 _convertedBy 标记的牌）
                const normalCards = cards.filter(c => !c._convertedBy);
                const convertedCards = cards.filter(c => c._convertedBy);

                // 渲染正常响应牌（默认可选）
                normalCards.forEach((card, index) => {
                    const cardEl = document.createElement('div');
                    cardEl.className = 'response-card-option';
                    cardEl.dataset.index = index;
                    cardEl.dataset.key = card.key;
                    cardEl.dataset.cardId = card.id || '';
                    cardEl.innerHTML = g.renderCardFront(card);
                    cardEl.onclick = () => this.selectResponseCard(cardEl, card);
                    cardsEl.appendChild(cardEl);
                });

                // 渲染转化牌（默认不可选，需点击技能按钮激活）
                convertedCards.forEach((card, index) => {
                    const cardEl = document.createElement('div');
                    cardEl.className = 'response-card-option response-card-convert convert-inactive';
                    cardEl.dataset.index = normalCards.length + index;
                    cardEl.dataset.key = card.key;
                    cardEl.dataset.cardId = card.id || '';
                    cardEl.dataset.convertBy = card._convertedBy || '';
                    cardEl.innerHTML = g.renderCardFront(card);
                    cardEl.onclick = () => this.selectResponseCard(cardEl, card);
                    cardsEl.appendChild(cardEl);
                });

                // 为每个转化技能添加切换按钮
                if (convertedCards.length > 0) {
                    const skillGroups = {};
                    for (const card of convertedCards) {
                        const skillId = card._convertedBy;
                        if (!skillId) continue;
                        if (!skillGroups[skillId]) {
                            skillGroups[skillId] = { convertTo: card._convertTo, cards: [] };
                        }
                        skillGroups[skillId].cards.push(card);
                    }

                    for (const [skillId, group] of Object.entries(skillGroups)) {
                        const skillName = (g._getSkillName) ? g._getSkillName(skillId) : skillId;
                        const convertToName = group.convertTo ? ((g._getCardName) ? g._getCardName(group.convertTo) : group.convertTo) : '';

                        const btn = document.createElement('button');
                        btn.className = 'convert-skill-btn';
                        btn.dataset.skillId = skillId;
                        btn.innerHTML = `发动【${skillName}】${convertToName ? `<span class="convert-hint">（${convertToName}→响应）</span>` : ''}`;
                        btn.style.cssText = `
                            display: block;
                            width: 100%;
                            margin-top: 10px;
                            padding: 8px 16px;
                            background: linear-gradient(145deg, #8e44ad, #6c3483);
                            color: #fff;
                            border: 2px solid #ffd700;
                            border-radius: 8px;
                            cursor: pointer;
                            font-size: 14px;
                            font-weight: bold;
                            transition: all 0.2s;
                        `;

                        btn.onclick = () => {
                            const isActive = btn.classList.toggle('active');
                            // 切换该技能对应的转化牌可选状态
                            const skillCardEls = cardsEl.querySelectorAll(`[data-convert-by="${skillId}"]`);
                            skillCardEls.forEach(el => {
                                el.classList.toggle('convert-inactive', !isActive);
                                el.classList.toggle('convert-active', isActive);
                            });
                            // 更新按钮文本
                            btn.innerHTML = isActive
                                ? `取消【${skillName}】${convertToName ? `<span class="convert-hint">（已激活）</span>` : ''}`
                                : `发动【${skillName}】${convertToName ? `<span class="convert-hint">（${convertToName}→响应）</span>` : ''}`;
                            btn.style.background = isActive
                                ? 'linear-gradient(145deg, #c0392b, #96281b)'
                                : 'linear-gradient(145deg, #8e44ad, #6c3483)';
                            // 如果取消激活，且当前选中的牌属于该技能，清除选中
                            if (!isActive && g.responseSelectedCard && g.responseSelectedCard._convertedBy === skillId) {
                                g.responseSelectedCard = null;
                                cardsEl.querySelectorAll('.response-card-option.selected').forEach(el => el.classList.remove('selected'));
                            }
                        };

                        cardsEl.appendChild(btn);
                    }
                }
            }

            const existingJiushiBtn = document.getElementById('jiushi-btn');
            if (existingJiushiBtn) {
                existingJiushiBtn.remove();
            }

            if (hasJiushi && cardsEl) {
                const jiushiBtn = document.createElement('button');
                jiushiBtn.id = 'jiushi-btn';
                jiushiBtn.textContent = '发动【酒诗】';
                jiushiBtn.style.cssText = `
                    margin-top: 10px;
                    padding: 8px 20px;
                    background: linear-gradient(145deg, #27ae60, #229954);
                    color: white;
                    border: 2px solid #ffd700;
                    border-radius: 8px;
                    cursor: pointer;
                    font-size: 14px;
                    font-weight: bold;
                `;
                jiushiBtn.onclick = () => {
                    // Bug1/Bug2 修复（方案B）：先 resolve 再 close
                    resolve({ confirmed: false, card: null, jiushi: true });
                    this.closeResponseDialog();
                };
                cardsEl.appendChild(jiushiBtn);
            }

            const existingNiepanBtn = document.getElementById('niepan-btn');
            if (existingNiepanBtn) {
                existingNiepanBtn.remove();
            }

            if (hasNiepan && cardsEl) {
                const niepanBtn = document.createElement('button');
                niepanBtn.id = 'niepan-btn';
                niepanBtn.textContent = '发动【涅槃】';
                niepanBtn.style.cssText = `
                    margin-top: 10px;
                    margin-left: 10px;
                    padding: 8px 20px;
                    background: linear-gradient(145deg, #e67e22, #d35400);
                    color: white;
                    border: 2px solid #ffd700;
                    border-radius: 8px;
                    cursor: pointer;
                    font-size: 14px;
                    font-weight: bold;
                `;
                niepanBtn.onclick = () => {
                    // Bug1/Bug2 修复（方案B）：先 resolve 再 close
                    resolve({ confirmed: false, card: null, niepan: true });
                    this.closeResponseDialog();
                };
                cardsEl.appendChild(niepanBtn);
            }

            if (overlay) {
                overlay.classList.remove('hidden');
                overlay.style.display = '';
            }
            dialog.classList.remove('hidden');
            dialog.style.display = '';

            const useServerCountdown = !!g.networkAdapter?.getActiveInteractionId?.('response');
            if (timerEl) timerEl.style.display = useServerCountdown ? 'none' : 'block';
            if (!useServerCountdown) {
                let timeLeft = timeout;
                if (timerEl) {
                    timerEl.textContent = `剩余时间: ${timeLeft}秒`;
                    timerEl.classList.remove('urgent');
                }

                g.responseTimer = setInterval(() => {
                    timeLeft--;
                    if (timerEl) timerEl.textContent = `剩余时间: ${timeLeft}秒`;

                    if (timeLeft <= 5 && timerEl) {
                        timerEl.classList.add('urgent');
                    }

                    if (timeLeft <= 0) {
                        // Bug1/Bug2 修复（方案B）：先 resolve 再 close，避免 closeResponseDialog 抢先用 cancelled resolve
                        resolve({ confirmed: false, card: null, timeout: true });
                        this.closeResponseDialog();
                    }
                }, 1000);
            }
        });
    }

    /**
     * 收集响应牌（含转换牌）— 数据驱动，不硬编码技能 ID
     * 通过共用接口 getAvailableConverts(responseType, player) 获取转换规则，
     * 基于 SKILL_CONVERT_MAP 单一事实源处理，与决斗等场景使用完全一致的统一架构
     * @param {string} responseType - 'sha' | 'shan'
     * @param {object} player - 本地玩家
     * @returns {Array<Card>} 可用的响应牌列表（转换牌带 _convertedBy/_convertTo 标记）
     */
    _collectResponseCardsWithConverts(responseType, player, context = {}) {
        const cards = [];
        const hand = player.hand || player.handCards || [];

        // 清理上次调用残留的转化标记，避免跨响应场景污染
        for (const c of hand) {
            if (c._convertedBy) { delete c._convertedBy; delete c._convertTo; }
        }
        // 装备区牌也可能被急救标记为转化牌，必须一并清理，避免上一次响应的标记污染后续判断
        if (player.equips) {
            for (const c of Object.values(player.equips)) {
                if (c && c._convertedBy) { delete c._convertedBy; delete c._convertTo; }
            }
        }

        // 1. 真牌
        if (responseType === 'sha') {
            for (const c of hand) {
                if (isShaCard(c)) cards.push(c);
            }
        } else if (responseType === 'shan') {
            for (const c of hand) {
                if (c.key === 'shan') cards.push(c);
            }
        } else if (responseType === 'tao') {
            for (const c of hand) {
                if (c.key === 'tao') cards.push(c);
            }
        }

        // 2. 转换牌：直接读取 SKILL_CONVERT_MAP 单一事实源
        // 不依赖 window.getAvailableConverts（它要求 player.hasSkill 是函数，联机模式可能不满足）
        const hasMap = typeof window !== 'undefined' && !!window.SKILL_CONVERT_MAP;

        if (hasMap) {
            const rules = window.SKILL_CONVERT_MAP[responseType] || [];

            const isRed = (c) => (typeof c.isRed === 'function' ? c.isRed() : (c.color === 'red' || (c.suit && (typeof c.suit === 'object' ? c.suit.color === 'red' : (c.suit === 'heart' || c.suit === 'diamond')))));

            // hasSkill 检查：优先使用 context.hasSkill（如 skillManager.getPlayerSkill，支持双将模式）
            // 回退到内置检查（兼容 Player 实例和普通对象）
            // 重要：必须加入 !s.hidden 检查，未亮将的暗将技能不应被自动收集转化牌
            //       否则玩家可绕过亮将机制直接使用未亮将的转化技（违反暗将规则）
            //       亮将询问由技能按钮点击触发（Game.activateSkill → askRevealForSkill）
            const hasSkill = context.hasSkill || ((skillId) => {
                if (!skillId) return false;
                const matchList = (list) => Array.isArray(list) && list.some(s => {
                    if (!s) return false;
                    if (typeof s === 'string') return s === skillId;
                    return (s.id === skillId || s.name === skillId) && !s.hidden;
                });
                if (matchList(player.skills)) return true;
                // 双武将：副将技能可能只挂在 heroes[].data.skills 上，
                // 未合并会导致决斗/响应时收集不到副将转化牌（如武圣红牌当杀、龙胆闪当杀）
                const heroes = Array.isArray(player.heroes) ? player.heroes : [];
                for (const hero of heroes) {
                    if (!hero) continue;
                    const heroSkills = (hero.data && hero.data.skills) || hero.skills;
                    if (matchList(heroSkills)) return true;
                }
                return false;
            });

            // restrict 检查：当前仅 isNotMyTurn（急救：回合外限制）
            const checkRestrict = (rule) => {
                if (!rule.restrict) return true;
                if (rule.restrict === 'isNotMyTurn') {
                    return !!context.isNotMyTurn;
                }
                return true;
            };

            for (const rule of rules) {
                if (rule.combine) {
                    continue; // 丈八蛇矛合牌需 cardIds，UI 单独处理
                }
                if (!hasSkill(rule.skillId)) continue;
                if (!checkRestrict(rule)) continue;

                if (rule.from === 'red_non_sha') {
                    // 武圣：红色非杀牌当杀
                    const redAsSha = hand.filter(c => isRed(c) && !isShaCard(c) && !cards.includes(c));
                    for (const c of redAsSha) {
                        c._convertedBy = rule.skillId;
                        c._convertTo = 'sha';
                        cards.push(c);
                    }
                } else if (rule.from === 'shan' && responseType === 'sha') {
                    // 龙胆：闪当杀
                    const shanAsSha = hand.filter(c => c.key === 'shan' && !cards.includes(c));
                    for (const c of shanAsSha) {
                        c._convertedBy = rule.skillId;
                        c._convertTo = 'sha';
                        cards.push(c);
                    }
                } else if (rule.from === 'sha' && responseType === 'shan') {
                    // 龙胆：杀当闪
                    const shaAsShan = hand.filter(c => isShaCard(c) && !cards.includes(c));
                    for (const c of shaAsShan) {
                        c._convertedBy = rule.skillId;
                        c._convertTo = 'shan';
                        cards.push(c);
                    }
                } else if (rule.from === 'red_non_tao' && responseType === 'tao') {
                    // 急救：红色非桃牌当桃（含手牌 + 装备牌，由 includeEquips 标记控制）
                    // 红色酒牌也可通过急救当桃使用（规则：任何红色牌均可）
                    const sourceCards = rule.includeEquips
                        ? [...hand, ...(player.equips ? Object.values(player.equips).filter(e => e) : [])]
                        : hand;
                    const redAsTao = sourceCards.filter(c => isRed(c) && c.key !== 'tao' && !cards.includes(c));
                    for (const c of redAsTao) {
                        c._convertedBy = rule.skillId;
                        c._convertTo = 'tao';
                        cards.push(c);
                    }
                }
            }
        }

        return cards;
    }

    /**
     * 从转化牌标记中生成提示文本（数据驱动，不硬编码技能名）
     * 读取 SKILL_DATABASE 获取技能中文名，读取 SKILL_CONVERT_MAP 获取 from 描述
     *
     * @param {Array} cards - 收集到的响应牌（含 _convertedBy 标记）
     * @param {string} responseType - 响应类型
     * @returns {{ titleSuffix: string, messageSuffix: string } | null}
     */
    _buildConvertHints(cards, responseType) {
        const convertedCards = cards.filter(c => c._convertedBy);
        if (convertedCards.length === 0) return null;

        // 按技能分组
        const skillGroups = {};
        for (const c of convertedCards) {
            const sid = c._convertedBy;
            if (!skillGroups[sid]) skillGroups[sid] = [];
            skillGroups[sid].push(c);
        }

        const g = this.game;
        const hints = [];
        for (const [skillId, group] of Object.entries(skillGroups)) {
            // 复用已有的 _getSkillName / _getCardName 基础设施
            const skillName = (g._getSkillName) ? g._getSkillName(skillId) : skillId;
            const convertTo = group[0]._convertTo || responseType;
            const convertToName = (g._getCardName) ? g._getCardName(convertTo) : convertTo;
            hints.push({ skillName, convertToName });
        }

        if (hints.length === 0) return null;

        const titleSuffix = '（' + hints.map(h => `可用【${h.skillName}】`).join('、') + '）';
        const messageSuffix = '（' + hints.map(h => `你可以发动【${h.skillName}】将牌当【${h.convertToName}】使用`).join('；') + '）';

        return { titleSuffix, messageSuffix };
    }

    /**
     * 合牌出杀弹窗（丈八蛇矛：2 张手牌当杀）
     *
     * 用于：
     * - 借刀杀人 responseType='sha' 无单卡可用时
     * - 青龙偃月刀续杀 responseType='qinglong_continue' 合牌模式
     *
     * 发送协议：sendResponse('sha', null, { cardIds: [id1, id2], convertedBy: 'zhangba' })
     *
     * @param {object} g - Game 实例
     * @param {string} responseType - 响应类型
     * @param {object} localPlayer - 本地玩家
     * @param {number} timeout - 超时时间
     * @param {string} title - 弹窗标题
     * @param {string} message - 提示信息
     */
    _showCombineShaDialog(g, responseType, localPlayer, timeout, title, message) {
        const handCards = localPlayer.handCards || [];
        if (handCards.length < 2) {
            g.log(`你的手牌不足两张，无法发动【丈八蛇矛】`, 'system');
            if (g.networkAdapter) {
                g.networkAdapter.sendResponse('pass', null);
            }
            return;
        }

        g.openMultiCardSelectDialog(
            title || '丈八蛇矛',
            message || '请选择两张手牌当【杀】使用（丈八蛇矛）',
            handCards,
            2,
            (result) => {
                if (g.onlineUI) {
                    g.onlineUI.stopResponseTimer();
                }
                if (result.confirmed && result.cards && result.cards.length === 2) {
                    const cardNames = result.cards.map(c => `【${c.name || c.key}】`).join('+');
                    g.log(`你发动【丈八蛇矛】将${cardNames}当【杀】使用`, 'skill');
                    if (g.networkAdapter) {
                        g.networkAdapter.sendResponse('sha', null, {
                            cardIds: result.cards.map(c => c.id),
                            convertedBy: 'zhangba'
                        });
                    }
                    g.animateResponseCard({ key: 'sha', name: '杀' }, localPlayer);
                } else {
                    g.log(`你选择不响应`, 'system');
                    if (g.networkAdapter) {
                        g.networkAdapter.sendResponse('pass', null);
                    }
                }
            }
        );
    }

    selectResponseCard(cardEl, card) {
        // 未激活的转化牌不可选择
        if (cardEl.classList.contains('convert-inactive')) {
            const skillId = cardEl.dataset.convertBy;
            const skillName = (this.game._getSkillName) ? this.game._getSkillName(skillId) : skillId;
            this.game.showTip(`请先点击“发动【${skillName}】”按钮激活转化牌`);
            return;
        }

        if (typeof soundManager !== 'undefined') soundManager.playSelect();

        document.querySelectorAll('.response-card-option').forEach(el => {
            el.classList.remove('selected');
        });

        cardEl.classList.add('selected');
        this.game.responseSelectedCard = card;
    }

    confirmResponse() {
        const g = this.game;
        if (typeof soundManager !== 'undefined') soundManager.playConfirm();

        const callback = g.responseCallback;
        const selectedCard = g.responseSelectedCard;
        const isYesNoMode = g.isYesNoMode || false;

        if (!isYesNoMode && !selectedCard) {
            g.showTip('请先选择一张卡牌！');
            return;
        }

        // Bug1/Bug2 修复（方案B）：先 resolve Promise 再 close，避免 closeResponseDialog
        //   抢先用 cancelled resolve 导致玩家点"是"却返回 cancelled 的回归
        if (callback) {
            if (isYesNoMode) {
                callback(true);
            } else {
                callback({
                    confirmed: true,
                    card: selectedCard,
                    timeout: false
                });
            }
        }

        this.closeResponseDialog();
    }

    cancelResponse() {
        const g = this.game;
        if (typeof soundManager !== 'undefined') soundManager.playCancel();

        const callback = g.responseCallback;
        const isYesNoMode = g.isYesNoMode || false;

        // Bug1/Bug2 修复（方案B）：先 resolve Promise 再 close
        if (callback) {
            if (isYesNoMode) {
                callback(false);
            } else {
                callback({
                    confirmed: false,
                    card: null,
                    timeout: false
                });
            }
        }

        this.closeResponseDialog();
    }

    closeResponseDialog() {
        const g = this.game;
        const overlay = document.getElementById('modal-overlay');
        const dialog = document.getElementById('response-dialog');

        if (overlay) {
            overlay.classList.add('hidden');
            overlay.style.display = 'none';
        }
        if (dialog) {
            dialog.classList.add('hidden');
            dialog.style.display = 'none';
        }

        const confirmBtn = document.getElementById('response-confirm');
        const cancelBtn = document.getElementById('response-cancel');
        if (confirmBtn) {
            confirmBtn.textContent = '确定';
            // 复位为统一入口：避免上一次技能弹窗临时赋值的 onclick 闭包残留，
            // 导致后续「是/否」弹窗点击「是」时执行旧逻辑（表现为“点是没有反应/直接取消”）
            confirmBtn.onclick = () => g.confirmResponse();
        }
        if (cancelBtn) {
            cancelBtn.textContent = '取消';
            cancelBtn.onclick = () => g.cancelResponse();
        }

        const timerEl = document.getElementById('response-timer');
        if (timerEl) timerEl.style.display = 'block';

        if (g.responseTimer) {
            clearInterval(g.responseTimer);
            g.responseTimer = null;
        }

        // Bug1/Bug2 修复（方案B）：closeResponseDialog 被"外部"调用时（如新 response_required 到达、
        //   玩家死亡、askForYesNo 开头关闭前一个对话框），原实现直接置 null 吞没 Promise，
        //   导致 askRevealForSkill 的 Promise 永远 pending，continueActivateSkill 不被调用。
        //   修复：先 resolve cancelled 再置 null，让挂起的 Promise 正常 settle。
        //   confirmResponse/cancelResponse 已改为先 resolve 再 close，此时 callback 已为 null，不会重复 resolve。
        const callback = g.responseCallback;
        if (callback) {
            callback({ confirmed: false, card: null, timeout: false, cancelled: true, superseded: true });
        }

        g.responseCallback = null;
        g.responseSelectedCard = null;
        g.isYesNoMode = false;
    }

    // ========== 在线响应弹窗 (从 Game.js 提取) ==========

    showOnlineResponseDialog(options) {
        const g = this.game;
        this.closeResponseDialog();
        if (g.closeYesNoDialog) {
            g.closeYesNoDialog();
        }
        if (g.closeCardSelectDialog) {
            g.closeCardSelectDialog();
        }
        // 关闭五谷丰登牌展示区，避免z-index冲突遮挡响应弹窗
        if (g.closeCardDisplay) {
            g.closeCardDisplay();
        }

        let { responseType, reason, sourcePlayerId, title, message, shownCard, timeout, yesText, noText, virtualOptions, targetPlayerId, dyingPlayerId } = options;

        // 同步当前 responseType 到 networkAdapter，确保 sendResponse 发送正确的 type
        if (g.networkAdapter && g.networkAdapter.setCurrentResponseType) {
            g.networkAdapter.setCurrentResponseType(responseType);
        }

        // 协议层虚拟牌选项（2026-06 重构）：如果 server 通过 virtualOptions 传入了虚拟牌元数据，
        // 缓存到 localPlayer 临时字段，UI 层（showResponseDialog）可读取决定是否渲染"虚拟牌"按钮
        // 见 shared/network_protocol.js VIRTUAL_CARDS
        if (virtualOptions && g.localPlayer) {
            g.localPlayer._pendingVirtualOptions = virtualOptions;
        } else if (g.localPlayer) {
            g.localPlayer._pendingVirtualOptions = null;
        }

        // 兼容处理：如果 timeout > 60，视为毫秒值，转换为秒
        if (timeout && timeout > 60) {
            timeout = Math.ceil(timeout / 1000);
        }

        // 确保获取最新的 humanPlayer 引用 - 总是从 players 数组中重新获取
        if (g.localPlayerId) {
            const freshPlayer = g.players.find(p => p && p.id === g.localPlayerId);
            if (freshPlayer) {
                if (g.humanPlayer !== freshPlayer) {
                    console.log('[Game] showOnlineResponseDialog: refreshed humanPlayer reference');
                }
                g.humanPlayer = freshPlayer;
            }
        }

        const localPlayer = g.humanPlayer;
        if (!localPlayer) {
            console.error('[Game] showOnlineResponseDialog: humanPlayer is null, auto-passing. localPlayerId:', g.localPlayerId, 'players:', g.players.map(p => p?.id));
            if (g.networkAdapter) {
                g.networkAdapter.sendResponse('pass', null);
            }
            return;
        }

        if (!localPlayer.handCards || !Array.isArray(localPlayer.handCards)) {
            if (localPlayer.hand && Array.isArray(localPlayer.hand)) {
                localPlayer.handCards = localPlayer.hand;
            } else {
                console.error('[Game] showOnlineResponseDialog: handCards missing, auto-passing. handCards:', localPlayer.handCards);
                if (g.networkAdapter) {
                    g.networkAdapter.sendResponse('pass', null);
                }
                return;
            }
        }

        let cards = [];
        let canUseJijiu = false;

        // 协议层技能转化检测（2026-06 重构）：从 shared/network_protocol.js 的 SKILL_CONVERT_MAP
        // 单一事实源读取可用的转化技能；优先 server 端 getConvertSkills（生产路径），
        // 回退本地 getAvailableConverts（单机/离线）。删除之前 6 个硬编码的 if (hasSkill(...)) 块。
        // SKILL_CONVERT_MAP 已通过 js/config/network_protocol.js 桥接暴露到 window.SKILL_CONVERT_MAP
        // 注意：convertSkills 变量已不再被 switch 语句使用（sha/shan/qinglong_continue 改用
        // _collectResponseCardsWithConverts），这里仅保留用于 tao 分支的 canUseJijiu 判断
        let convertSkills = [];
        try {
            const productionConvertSkills = (g.onlineProxy
                && g.onlineProxy.adapter
                && g.onlineProxy.adapter.skillExecutor
                && g.onlineProxy.adapter.skillExecutor.getConvertSkills)
                ? g.onlineProxy.adapter.skillExecutor.getConvertSkills(localPlayer)
                : null;

            if (productionConvertSkills && productionConvertSkills.length > 0) {
                // 生产路径：server 端权威（已对齐 shared protocol）
                convertSkills = productionConvertSkills;
            } else if (typeof window !== 'undefined' && typeof window.getAvailableConverts === 'function') {
                // 本地路径：shared protocol 单一事实源
                const rules = window.getAvailableConverts(responseType, localPlayer) || [];
                // 急救（jijiu）仅在救援他人时可用；与 server 端 restrict 判定对齐
                // （canUseJijiu 在 tao 分支内会再次校验，这里先放行让规则进入 convertSkills）
                for (const rule of rules) {
                    let filter;
                    if (rule.from === `red_non_${responseType}`) {
                        // 红色非该类型牌（武圣/jijiu）
                        filter = 'red';
                    } else if (rule.from === 'sha' || rule.from === 'shan') {
                        // 指定类型牌（龙胆双向：sha↔shan）
                        filter = 'sha_or_shan';
                    } else if (rule.from === 'any_two') {
                        // 丈八蛇矛合牌（合牌需要 cardIds，UI 单独处理）
                        filter = 'combine';
                    } else {
                        continue;
                    }
                    convertSkills.push({ skillId: rule.skillId, convertTo: responseType, filter, restrict: rule.restrict });
                }
            }
        } catch (e) {
            console.warn('[GameResponseDialog] convertSkills build failed, continuing with empty list:', e?.message || e);
        }

        console.log(`[Game] showOnlineResponseDialog: responseType=${responseType}, handCards count=${localPlayer.handCards?.length || 0}, handCards keys=${localPlayer.handCards?.map(c => c.key).join(',') || 'none'}`);

        switch (responseType) {
            case 'shan':
                // 闪响应：复用共用接口 getAvailableConverts('shan', player) 获取转换规则
                // 与 sha/qinglong_continue 分支使用完全一致的统一架构，避免硬编码技能 ID
                cards = this._collectResponseCardsWithConverts('shan', localPlayer);
                break;
            case 'sha':
                // 杀响应：复用共用接口 getAvailableConverts('sha', player) 获取转换规则
                // 与 shan/qinglong_continue 分支使用完全一致的统一架构，避免硬编码技能 ID
                cards = this._collectResponseCardsWithConverts('sha', localPlayer);
                // 合牌检测：无单卡可用 + 装备丈八蛇矛 + 手牌>=2 → 走多选弹窗
                if (cards.length === 0) {
                    const hasZhangba = localPlayer.equips && localPlayer.equips.weapon &&
                        localPlayer.equips.weapon.key === 'zhangba';
                    if (hasZhangba && (localPlayer.handCards || []).length >= 2) {
                        return this._showCombineShaDialog(g, responseType, localPlayer, timeout, title || '出杀', reason);
                    }
                }
                break;
            case 'tao':
                // 桃 响应：真桃 + 酒诗(酒当桃自救) + 急救(红色非桃当桃，回合外)
                // 复用统一接口 _collectResponseCardsWithConverts('tao', ...) 处理真桃 + 急救转换
                // 酒诗的酒当桃是特殊虚拟牌逻辑，不走 SKILL_CONVERT_MAP，单独处理
                const dyingPlayerIdForTao = options.dyingPlayerId;
                const isDyingSelfForTao = dyingPlayerIdForTao === localPlayer.id;
                const isNotMyTurnForTao = g.players[g.currentPlayerIndex] !== localPlayer;
                cards = this._collectResponseCardsWithConverts('tao', localPlayer, { isNotMyTurn: isNotMyTurnForTao });
                if (isDyingSelfForTao) {
                    // 酒诗：自身濒死时，酒可当桃自救（虚拟牌，不走转换协议）
                    const jiuCards = localPlayer.handCards.filter(c => c.key === 'jiu' && !cards.includes(c));
                    for (const c of jiuCards) cards.push(c);
                }
                // canUseJijiu 兼容字段：供 auto-pass 判断使用（有急救转换牌即不为空）
                canUseJijiu = cards.some(c => c._convertedBy === 'jijiu');
                break;
            case 'jijiu':
                // 急救专用选牌弹窗（服务端 askAndPick 二合一选牌）
                // 复用统一接口 _collectResponseCardsWithConverts('tao', ...) 获取真桃 + 急救转换牌
                // 与 sha/shan 分支使用完全一致的统一架构
                const isNotMyTurnForJijiu = g.players[g.currentPlayerIndex] !== localPlayer;
                cards = this._collectResponseCardsWithConverts('tao', localPlayer, { isNotMyTurn: isNotMyTurnForJijiu });
                break;
            case 'jiushi':
                cards = [];
                break;
            case 'guicai':
                cards = [...localPlayer.handCards];
                break;
            case 'guidao':
                cards = localPlayer.handCards.filter(c => {
                    if (c.suit && typeof c.suit === 'object') {
                        return c.suit.color === 'black';
                    }
                    return c.suit === 'spade' || c.suit === 'club' || c.color === 'black';
                });
                const equipBlackCards = Object.values(localPlayer.equips || {}).filter(e => e && (() => {
                    if (e.suit && typeof e.suit === 'object') return e.suit.color === 'black';
                    return e.suit === 'spade' || e.suit === 'club' || e.color === 'black';
                })());
                for (const ec of equipBlackCards) {
                    ec._fromEquip = true;
                    cards.push(ec);
                }
                break;
            case 'huogong_show':
                cards = localPlayer.handCards.slice();
                break;
            case 'huogong_match':
                if (shownCard && shownCard.suit) {
                    const targetSuit = typeof shownCard.suit === 'object' ? shownCard.suit.name : shownCard.suit;
                    cards = localPlayer.handCards.filter(c => {
                        const cardSuit = typeof c.suit === 'object' ? c.suit.name : c.suit;
                        return cardSuit === targetSuit;
                    });
                } else {
                    cards = localPlayer.handCards.slice();
                }
                break;
            case 'wuxie':
                cards = localPlayer.handCards.filter(c => c.key === 'wuxie');
                break;
            case 'ganglie':
            case 'fankui':
            case 'jianxiong':
            case 'yiji':
            case 'fangzhu_ask':
            case 'jizhi':
            case 'tiandu':
            case 'guanxing':
            case 'biyue':
            case 'lianying':
            case 'xiaoji':
            case 'jingce':
            case 'hangshang':
            case 'mengjin':
            case 'luoying':
            case 'faen':
            case 'songwei':
            case 'qianxi':
            case 'yingzi':
            case 'liuli':
                cards = [];
                break;
            case 'beige':
                cards = [...localPlayer.handCards, ...Object.values(localPlayer.equips || {}).filter(e => e !== null)];
                break;
            case 'mengjin_select':
                cards = (options.availableCards || []).map(ac => ac.card || ac).filter(c => c);
                break;
            case 'fankui_select':
                cards = (options.availableCards || []).map(ac => ac.card || ac).filter(c => c);
                break;
            case 'guidao':
                // 鬼道：使用服务端 emit 的 availableCards（手牌+装备区黑色牌）
                cards = (options.availableCards || []).map(ac => ac.card || ac).filter(c => c);
                break;
            case 'qinglong_continue':
                // 青龙偃月刀续杀：复用 'sha' 的转换规则（武圣红牌/龙胆闪/丈八蛇矛合牌）
                // 与 sha/shan 分支使用完全一致的统一架构
                cards = this._collectResponseCardsWithConverts('sha', localPlayer);
                // 合牌检测：服务端 maxPick > 1 表示合牌模式（仅丈八蛇矛）
                if (options.maxPick > 1 && cards.length === 0) {
                    return this._showCombineShaDialog(g, responseType, localPlayer, timeout, '青龙偃月刀', '请选择两张手牌当【杀】续杀（丈八蛇矛）');
                }
                break;
            case 'discard':
                cards = localPlayer.handCards.slice();
                break;
            default:
                cards = localPlayer.handCards.slice();
                break;
        }

        const sourcePlayer = g.players.find(p => p && p.id === sourcePlayerId);
        const sourceName = sourcePlayer ? sourcePlayer.name : '对方';

        // P42 改造：isYesNoType 改为数据驱动，优先从 SKILL_DATABASE 判断
        // 规则：主动技（type='active'）+ 不需要选目标（needTarget !== true）= yesNo 弹窗
        // 黑名单：子选择型（xxx_select/xxx_target/xxx_choice）+ 转换型 + 装备/锦囊类
        // 注：lianhuan 和 beige 已从黑名单移除（2026-06-18 P42c）— 服务端用 responseType 询问 yesNo
        // 鬼才（guicai）加入黑名单（2026-06-27）：服务端用 askAndPick 二合一选牌，客户端走通用选牌弹窗
        // 鬼道（guidao）加入黑名单（2026-06-28）：同鬼才，服务端用 askAndPick 二合一选牌，客户端走通用选牌弹窗
        // 急救（jijiu）加入黑名单（2026-06-29）：同鬼才/鬼道，服务端用 askAndPick 二合一选牌，客户端走通用选牌弹窗
        const YESNO_BLACKLIST = new Set(['bagua', 'cixiong', 'zhuque_convert', 'ganglie_choice', 'fangzhu_ask', 'guicai', 'guidao', 'jijiu',
            'lianhuan_selectCard', 'lianhuan_selectAction', 'lianhuan_selectTargets',
            'tianyi_target', 'jieyin_target', 'juece_target', 'leiji_target', 'lijian_selectTargets',
            'tuxi_target', 'rende_selectTarget', 'rende_selectCards', 'zhiheng_selectCards',
            'fanjian_selectTarget', 'qingnang_selectTarget', 'qingnang_selectCard', 'guose_selectCard',
            'guose_selectTarget', 'qixi_selectCard', 'qixi_selectTarget', 'luanji_selectFirstCard',
            'luanji_selectSecondCard', 'mieji_selectCard', 'mieji_selectTarget', 'mieji_target_discard',
            'hujia_shan', 'jijiang_sha', 'jiedao_target_b', 'pindian_select', 'qilin_choose',
            'qinglong_continue', 'guanshi_activate', 'mengjin_card', 'mengjin_select',
            'hanbing_choice', 'huogong_show', 'huogong_match', 'wugu_select',
            'guohe_select', 'shunshou_select', 'jijiu_selectCard', 'sha', 'shan', 'tao', 'wuxie',
            'beige_club_discard', 'fankui_select', 'liuli_target', 'liuli_card']);
        const isYesNoByDb = (() => {
            if (YESNO_BLACKLIST.has(responseType)) return false;
            if (typeof window === 'undefined' || !window.SharedSkills) return false;
            const db = window.SharedSkills.SKILL_DATABASE || {};
            const meta = db[responseType];
            if (!meta) return false;
            return meta.type === 'active' && !meta.needTarget;
        })();

        // 50 字符串兜底白名单（防御性保留，向后兼容）
        // guicai 已移除（2026-06-27）：改走通用选牌弹窗（服务端 askAndPick 二合一选牌）
        // guidao 已移除（2026-06-28）：同 guicai，改走通用选牌弹窗（服务端 askAndPick 二合一选牌）
        // jijiu 已移除（2026-06-29）：同 guicai/guidao，改走通用选牌弹窗（服务端 askAndPick 二合一选牌）
        const isYesNoByFallback = ['ganglie', 'ganglie_choice', 'cixiong', 'zhuque_convert', 'fankui', 'jianxiong', 'tieji', 'tuxi', 'luoyi', 'leiji', 'yiji', 'fangzhu_ask', 'jizhi', 'tiandu', 'guanxing', 'biyue', 'lianying', 'xiaoji', 'jingce', 'hangshang', 'mengjin', 'luoying', 'faen', 'songwei', 'qianxi', 'yingzi', 'jiushi', 'niepan', 'bagua', 'zhiheng', 'tianyi', 'wusheng', 'longdan', 'guose', 'kurou', 'rende', 'qixi', 'lianhuan', 'lijian', 'jieyin', 'qingnang', 'luanji', 'luanwu', 'beige', 'fencheng', 'fanjian', 'juece', 'mieji', 'liuli'].includes(responseType);

        const isYesNoType = isYesNoByDb || isYesNoByFallback;

        const jiushiSkillForAutoPass = responseType === 'tao' ? localPlayer.skills?.find(s => (s.id || s.name) === 'jiushi' || s.name === '酒诗') : null;
        const niepanSkillForAutoPass = responseType === 'tao' ? localPlayer.skills?.find(s => (s.id || s.name) === 'niepan' || s.name === '涅槃') : null;
        const dyingPlayerIdForAutoPass = options.dyingPlayerId;
        const isDyingSelfForAutoPass = dyingPlayerIdForAutoPass === localPlayer.id;
        const hasJiushiOption = jiushiSkillForAutoPass && isDyingSelfForAutoPass && !localPlayer.flipped;
        const hasNiepanOption = (niepanSkillForAutoPass && isDyingSelfForAutoPass && (niepanSkillForAutoPass.used || 0) < (niepanSkillForAutoPass.limit || 1)) || options.hasNiepanOption;

        const hasJijiuOption = canUseJijiu || options.hasJijiuOption;

        const isCardSelectType = ['fankui_select', 'mengjin_select', 'pindian_select'].includes(responseType);

        if (cards.length === 0 && !isYesNoType && !hasJiushiOption && !hasNiepanOption && !hasJijiuOption && !isCardSelectType) {
            console.log(`[Game] showOnlineResponseDialog: no available cards for responseType=${responseType}, auto-passing`);
            g.log(`你没有可出的【${responseType === 'sha' ? '杀' : responseType === 'shan' ? '闪' : responseType === 'tao' ? '桃' : '牌'}】，自动跳过`, 'system');
            if (g.networkAdapter) {
                g.networkAdapter.sendResponse('pass', null);
            }
            return;
        }

        g.log(message || reason, 'system');

        const dialogTitle = title || '需要响应';
        const dialogMessage = message || reason || '请选择是否响应';

        if (isYesNoType) {
            let yesBtnText = '是';
            let noBtnText = '否';
            let yesResponse = 'use';
            let noResponse = 'pass';
            let yesLog = `你选择发动【${dialogTitle}】`;
            let noLog = '你选择不发动';

            if (responseType === 'cixiong') {
                yesBtnText = options.yesText || '弃置一张手牌';
                noBtnText = options.noText || '让对方摸一张牌';
                yesResponse = 'discard';
                noResponse = 'draw';
                yesLog = '你选择弃置一张手牌';
                noLog = '你选择让对方摸一张牌';
            } else if (responseType === 'ganglie_choice') {
                yesBtnText = options.yesText || '弃置两张手牌';
                noBtnText = options.noText || '受到1点伤害';
                yesResponse = 'discard';
                noResponse = 'damage';
                yesLog = '你选择弃置两张手牌';
                noLog = '你选择受到1点伤害';
            } else if (responseType === 'zhuque_convert') {
                yesBtnText = '当作火杀使用';
                noBtnText = '使用普通杀';
                yesResponse = 'convert';
                noResponse = 'pass';
                yesLog = '你选择将【杀】当作【火杀】使用';
                noLog = '你选择使用普通【杀】';
            }

            g.showYesNoDialog({
                responseType: responseType,
                title: dialogTitle,
                message: dialogMessage,
                timeout: timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30),
                yesText: yesBtnText,
                noText: noBtnText,
                onYes: () => {
                    if (g.onlineUI) {
                        g.onlineUI.stopResponseTimer();
                    }
                    g.log(yesLog, 'skill');
                    if (g.networkAdapter) {
                        g.networkAdapter.sendResponse(yesResponse, null);
                    }
                },
                onNo: () => {
                    if (g.onlineUI) {
                        g.onlineUI.stopResponseTimer();
                    }
                    g.log(noLog, 'system');
                    if (g.networkAdapter) {
                        g.networkAdapter.sendResponse(noResponse, null);
                    }
                }
            });
        } else if (responseType === 'fangzhu') {
            const availableTargets = options.availableTargets || [];
            const lostHp = options.lostHp || 1;

            if (availableTargets.length === 0) {
                g.log(`没有可选的目标`, 'system');
                if (g.networkAdapter) {
                    g.networkAdapter.sendResponse('pass', null);
                }
                return;
            }

            const validTargetPlayers = availableTargets.map(t => g.players.find(p => p && p.id === t.id)).filter(p => p);

            g.showTip(`【放逐】请选择一名角色翻面并摸${lostHp}张牌`);
            g.showSkillTargets(validTargetPlayers, (target) => {
                if (g.onlineUI) {
                    g.onlineUI.stopResponseTimer();
                }
                g.clearTargetSelection();
                g.clearTip();
                if (target) {
                    g.log(`你发动【放逐】，选择${target.name}翻面并摸${lostHp}张牌`, 'skill');
                    if (g.networkAdapter) {
                        g.networkAdapter.sendResponse('fangzhu', null, { targetId: target.id });
                    }
                } else {
                    g.log(`你选择不发动【放逐】`, 'system');
                    if (g.networkAdapter) {
                        g.networkAdapter.sendResponse('pass', null);
                    }
                }
            });

            g.skillCancelCallback = () => {
                if (g.onlineUI) {
                    g.onlineUI.stopResponseTimer();
                }
                g.clearTargetSelection();
                g.clearTip();
                g.log(`你选择不发动【放逐】`, 'system');
                if (g.networkAdapter) {
                    g.networkAdapter.sendResponse('pass', null);
                }
            };
        } else if (responseType === 'ganglie_discard') {
            const handCards = localPlayer.handCards || [];

            if (handCards.length < 2) {
                g.log(`你的手牌不足两张，无法弃置`, 'system');
                if (g.networkAdapter) {
                    g.networkAdapter.sendResponse('pass', null);
                }
                return;
            }

            g.openMultiCardSelectDialog(
                '刚烈',
                '请选择两张手牌弃置',
                handCards,
                2,
                (result) => {
                    if (g.onlineUI) {
                        g.onlineUI.stopResponseTimer();
                    }
                    if (result.confirmed && result.cards && result.cards.length === 2) {
                        const cardNames = result.cards.map(c => c.getFullName ? c.getFullName() : `【${c.name || c.key}】`).join('、');
                        g.log(`你选择弃置${cardNames}`, 'skill');
                        if (g.networkAdapter) {
                            g.networkAdapter.sendResponse('ganglie_discard', null, { cardIds: result.cards.map(c => c.id) });
                        }
                    } else {
                        g.log(`你未选择足够的牌`, 'system');
                        if (g.networkAdapter) {
                            g.networkAdapter.sendResponse('pass', null);
                        }
                    }
                }
            );
        } else if (responseType === 'beige') {
            const handCards = localPlayer.handCards || [];
            const equipCards = Object.values(localPlayer.equips || {}).filter(e => e !== null);
            const allCards = [...handCards, ...equipCards];

            if (allCards.length === 0) {
                g.log(`你没有可弃置的牌，无法发动【悲歌】`, 'system');
                if (g.networkAdapter) {
                    g.networkAdapter.sendResponse('pass', null);
                }
                return;
            }

            g.openCardSelectDialog(dialogTitle, dialogMessage + '（选择一张牌弃置，或取消不发动）', allCards, [], (result) => {
                if (g.onlineUI) {
                    g.onlineUI.stopResponseTimer();
                }
                if (result.confirmed && result.card) {
                    g.log(`你发动【悲歌】，弃置${result.card.getFullName ? result.card.getFullName() : `【${result.card.name || result.card.key}】`}`, 'skill');
                    if (g.networkAdapter) {
                        g.networkAdapter.sendResponse('beige', result.card.id);
                    }
                } else {
                    g.log(`你选择不发动【悲歌】`, 'system');
                    if (g.networkAdapter) {
                        g.networkAdapter.sendResponse('pass', null);
                    }
                }
            });
        } else if (responseType === 'mengjin_select') {
            const rawAvailable = options.availableCards || [];
            const faceUpCards = [];
            const faceDownCards = [];
            for (const ac of rawAvailable) {
                const card = ac.card || ac;
                const zone = ac._zone || ac.zone;
                if (ac._slot) card._slot = ac._slot;
                if (zone === 'hand') {
                    faceDownCards.push(card);
                } else {
                    faceUpCards.push(card);
                }
            }
            const allCards = [...faceUpCards, ...faceDownCards];

            if (allCards.length === 0) {
                g.log(`没有可弃置的牌`, 'system');
                if (g.networkAdapter) {
                    g.networkAdapter.sendResponse('pass', null);
                }
                return;
            }

            g.openCardSelectDialog(dialogTitle, dialogMessage, allCards, faceDownCards, (result) => {
                if (g.onlineUI) {
                    g.onlineUI.stopResponseTimer();
                }
                if (result.confirmed && result.card) {
                    g.log(`你选择弃置【${result.card.name || '暗牌'}】`, 'card');
                    if (g.networkAdapter) {
                        g.networkAdapter.sendResponse('mengjin_select', result.card.id);
                    }
                } else {
                    g.log(`你选择不发动【猛进】`, 'system');
                    if (g.networkAdapter) {
                        g.networkAdapter.sendResponse('pass', null);
                    }
                }
            });
        } else if (responseType === 'fankui_select') {
            const rawAvailable = options.availableCards || [];
            const faceDownCount = options.faceDownCount || 0;
            const faceUpCards = [];
            const faceDownCards = [];
            for (let i = 0; i < rawAvailable.length; i++) {
                const card = rawAvailable[i];
                if (i < faceDownCount) {
                    faceDownCards.push(card);
                } else {
                    faceUpCards.push(card);
                }
            }
            const allCards = [...faceUpCards, ...faceDownCards];

            if (allCards.length === 0) {
                g.log(`没有可获取的牌`, 'system');
                if (g.networkAdapter) {
                    g.networkAdapter.sendResponse('pass', null);
                }
                return;
            }

            g.openCardSelectDialog(dialogTitle, dialogMessage, allCards, faceDownCards, (result) => {
                if (g.onlineUI) {
                    g.onlineUI.stopResponseTimer();
                }
                if (result.confirmed && result.card) {
                    g.log(`你选择获得【${result.card.name || '暗牌'}】`, 'card');
                    if (g.networkAdapter) {
                        g.networkAdapter.sendResponse('fankui_select', result.card.id);
                    }
                } else {
                    const randomCard = allCards[Math.floor(Math.random() * allCards.length)];
                    g.log(`你选择获得【${randomCard.name || '暗牌'}】`, 'card');
                    if (g.networkAdapter) {
                        g.networkAdapter.sendResponse('fankui_select', randomCard.id);
                    }
                }
            });
        } else {
            const jiushiSkill = localPlayer.skills?.find(s => (s.id || s.name) === 'jiushi' || s.name === '酒诗');
            const niepanSkill = localPlayer.skills?.find(s => (s.id || s.name) === 'niepan' || s.name === '涅槃');
            const dyingPlayerId = options.dyingPlayerId;
            const isDyingSelf = dyingPlayerId === localPlayer.id;
            const hasJiushiForTao = responseType === 'tao' && isDyingSelf && jiushiSkill && !localPlayer.flipped;
            const hasNiepanForTao = responseType === 'tao' && ((isDyingSelf && niepanSkill && (niepanSkill.used || 0) < (niepanSkill.limit || 1)) || options.hasNiepanOption);

            // 组装上下文数据（用于无懈可击等场景显示 源 → 目标 + 关联卡牌）
            const context = (options.sourcePlayerName || options.targetPlayerName || options.cardName) ? {
                sourcePlayerName: options.sourcePlayerName || null,
                targetPlayerName: options.targetPlayerName || null,
                cardName: options.cardName || null
            } : null;

            this.showResponseDialog(dialogTitle, dialogMessage, cards, timeout || (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30), hasJiushiForTao, hasNiepanForTao, context).then(result => {
            if (g.onlineUI) {
                g.onlineUI.stopResponseTimer();
            }

            console.log(`[Game] showOnlineResponseDialog result:`, result);
            if (result.niepan) {
                // 修复（2026-07-29）：删除假阳性日志"你发动【涅槃】..."，
                //   涅槃的实际发动由服务端 onDyingAskSpecialty 时点处理，
                //   客户端仅发送响应，等服务端确认后再显示技能发动日志。
                if (g.networkAdapter) {
                    g.networkAdapter.sendResponse('niepan', null);
                }
            } else if (result.jiushi) {
                g.log(`你发动【酒诗】，将武将牌翻面，视为使用一张【酒】`, 'skill');
                if (g.networkAdapter) {
                    // 协议层标准化（2026-06 重构）：虚拟牌响应必须带 virtual + viaSkill + useAs，
                    // server 端 requestResponse 才能正确推断为 useAs='jiu' 触发酒加成。
                    // 见 shared/network_protocol.js VIRTUAL_CARDS.jiu
                    const jiuVirtual = (window.VIRTUAL_CARDS && window.VIRTUAL_CARDS.jiu) || { key: 'jiu', name: '酒' };
                    g.networkAdapter.sendResponse(jiuVirtual.key, null, {
                        virtual: { key: jiuVirtual.key, name: jiuVirtual.name },
                        viaSkill: '酒诗',
                        useAs: jiuVirtual.key
                    });
                }
            } else if (result.confirmed && result.card) {
                const convertedBy = result.card._convertedBy;
                const convertTo = result.card._convertTo;
                console.log(`[Game] Sending response: responseType=${convertTo || responseType}, cardId=${result.card.id}, cardName=${result.card.name}`);
                if (responseType === 'mengjin_select') {
                    g.log(`你选择弃置【${result.card.name}】`, 'card');
                } else if (convertedBy) {
                    g.log(`你发动【${g._getSkillName(convertedBy)}】将【${result.card.name}】当【${g._getCardName(convertTo)}】使用`, 'skill');
                } else if (responseType === 'pindian_select') {
                    g.log(`你选择了拼点牌【${result.card.name}】`, 'card');
                } else {
                    g.log(`你打出了【${result.card.name}】`, 'card');
                }
                if (g.networkAdapter) {
                    const extraData = {};
                    if (convertedBy) {
                        extraData.convertedBy = convertedBy;
                        extraData.useAs = convertTo;
                    }
                    // 急救专用选牌弹窗：服务端 askAndPick(responseType='jijiu') 期望 resp.response === 'jijiu'
                    // 因此 responseType='jijiu' 时强制发送 'jijiu'，不发 convertTo（'tao'）
                    const sendResponseType = responseType === 'jijiu' ? responseType : (convertTo || responseType);
                    g.networkAdapter.sendResponse(sendResponseType, result.card.id, Object.keys(extraData).length > 0 ? extraData : null);
                }
                if (responseType !== 'pindian_select' && responseType !== 'mengjin_select') {
                    let animCard = result.card;
                    if (convertTo) {
                        animCard = { ...result.card, key: convertTo };
                    }
                    g.animateResponseCard(animCard, localPlayer);
                }
            } else if (result.superseded) {
                // Bug1/Bug2 修复（方案B）：对话框被外部 closeResponseDialog 取消（如新 response_required 到达），
                //   不发送 pass，避免陈旧响应干扰服务端状态。服务端会自行超时处理。
                console.log('[Game] Response dialog superseded, skipping sendResponse');
            } else {
                g.log(`你选择不响应`, 'system');
                if (g.networkAdapter) {
                    g.networkAdapter.sendResponse('pass', null);
                }
            }
        });
        }
    }

    async askForResponse(player, responseType, reason, sourcePlayer = null, sourceCard = null, customMessage = null, neededPeaches = 0, hasJiushi = false, skipBagua = false) {
        const g = this.game;
        if (!g.skillManager) {
            return { confirmed: false, card: null, noCard: true };
        }

        const lordSkill = await g.checkLordSkill(player, responseType, reason, sourcePlayer);
        if (lordSkill && lordSkill.confirmed) {
            return lordSkill;
        }

        // 八卦阵判定：当需要打出闪时（万箭齐发或杀），询问是否发动八卦阵
        // skipBagua参数用于避免在handleShaResponse中重复触发八卦阵
        if (!skipBagua && responseType === 'shan' && player.equips.armor && player.equips.armor.key === 'bagua') {
            const isAOE = sourceCard && (sourceCard.key === 'wanjian');
            const isSha = sourceCard && isShaCard(sourceCard.key);

            if (isAOE || isSha) {
                let useBagua = false;
                if (player.isAI) {
                    useBagua = true;
                } else {
                    useBagua = await g.askForYesNo('八卦阵', '是否发动【八卦阵】进行判定？若判定为红色则视为打出【闪】。');
                }

                if (useBagua) {
                    g.log('【八卦阵】效果触发，进行判定！', 'skill');
                    g.showSkillEffect(player, '八卦阵', { equipKey: '八卦阵' });

                    const judgeCard = await g.judge(player, null, null, '八卦阵');

                    const judgeResultEl = document.getElementById('judge-result');
                    const container = document.getElementById('judge-animation-container');

                    if (typeof judgeCard.isRed === 'function' ? judgeCard.isRed() : judgeCard.suit?.color === 'red') {
                        const resultMsg = '红色！视为打出【闪】';
                        g.log('判定结果为红色，视为打出【闪】！', 'system');

                        if (judgeResultEl) {
                            const suitColor = (typeof judgeCard.suit === 'object' ? judgeCard.suit.color : null) === 'red' ? '#e74c3c' : '#2c3e50';
                            const suitSymbol = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
                            judgeResultEl.innerHTML = `【八卦阵】<span class="judge-suit-color" style="color:${suitColor}">${suitSymbol}${judgeCard.rank}</span> ${resultMsg}`;
                            judgeResultEl.className = 'judge-result judge-show-suit';
                        }
                        if (container) {
                            container.classList.add('show');
                        }
                        await Utils.delay((typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500);
                        if (container) {
                            container.classList.remove('show');
                        }

                        await g.discardJudgeCard(judgeCard, player, 'judge');
                        await Utils.delay(200);
                        await g.triggerAfterUseShan(player, judgeCard);

                        g.log(`${player.name} 【八卦阵】判定成功，视为打出【闪】`, 'system');
                        return { confirmed: true, card: null, bagua: true };
                    } else {
                        const resultMsg = '黑色！需要打出【闪】';
                        g.log('判定结果为黑色，需要打出【闪】！', 'system');

                        if (judgeResultEl) {
                            const suitColor = (typeof judgeCard.suit === 'object' ? judgeCard.suit.color : null) === 'red' ? '#e74c3c' : '#2c3e50';
                            const suitSymbol = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
                            judgeResultEl.innerHTML = `【八卦阵】<span class="judge-suit-color" style="color:${suitColor}">${suitSymbol}${judgeCard.rank}</span> ${resultMsg}`;
                            judgeResultEl.className = 'judge-result judge-show-suit';
                        }
                        if (container) {
                            container.classList.add('show');
                        }
                        await Utils.delay((typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500);
                        if (container) {
                            container.classList.remove('show');
                        }

                        await g.discardJudgeCard(judgeCard, player, 'judge');
                        await Utils.delay(200);
                    }
                }
            }
        }

        if (player.isAI) {
            return g.aiAutoResponse(player, responseType, reason, sourcePlayer, sourceCard, hasJiushi);
        }

        const isNotPlayerTurn = g.players[g.currentPlayerIndex] !== player;
        // 统一使用 skillManager 作为权威技能检查（支持双将模式 canUseSkill 判定）
        const skillCheckFn = g.skillManager
            ? (skillId) => !!g.skillManager.getPlayerSkill(player, skillId)
            : undefined;

        let cards = [];
        let title = '';
        let message = '';

        switch (responseType) {
            case 'shan':
                // 复用统一接口，从 SKILL_CONVERT_MAP 读取转化规则（龙胆杀当闪等）
                cards = this._collectResponseCardsWithConverts('shan', player, { hasSkill: skillCheckFn });
                title = '需要打出【闪】';
                if (customMessage) {
                    message = customMessage;
                } else {
                    message = `${sourcePlayer ? sourcePlayer.name : '有人'} 对你使用【杀】，是否打出【闪】？`;
                }
                break;

            case 'sha':
                // 复用统一接口，从 SKILL_CONVERT_MAP 读取转化规则（龙胆闪当杀、武圣红牌当杀等）
                cards = this._collectResponseCardsWithConverts('sha', player, { hasSkill: skillCheckFn });
                title = '需要打出【杀】';
                if (customMessage) {
                    message = customMessage;
                } else {
                    message = `【${reason}】效果，是否打出【杀】？`;
                }
                break;
                
            case 'tao': {
                const isSavingSelf = player.name === reason;
                // 复用统一接口，从 SKILL_CONVERT_MAP 读取转化规则（急救红牌当桃等）
                cards = this._collectResponseCardsWithConverts('tao', player, {
                    hasSkill: skillCheckFn,
                    isNotMyTurn: isNotPlayerTurn
                });
                // 酒当桃自救：酒诗是特殊虚拟牌逻辑，不走 SKILL_CONVERT_MAP
                if (isSavingSelf) {
                    const hand = player.hand || player.handCards || [];
                    const jiuCards = hand.filter(c => c.key === 'jiu' && !cards.includes(c));
                    for (const c of jiuCards) cards.push(c);
                }
                title = isSavingSelf ? '是否使用【桃】或【酒】' : '是否使用【桃】';

                const peachInfo = neededPeaches > 0 ? `（还需要${neededPeaches}个【桃】才能救活）` : '';
                if (customMessage) {
                    message = customMessage + peachInfo;
                } else {
                    message = `${reason} 处于濒死状态${peachInfo}，是否使用${isSavingSelf ? '【桃】或【酒】' : '【桃】'}救助？`;
                }
                break;
            }
                
            case 'wuxie':
                cards = (player.hand || player.handCards || []).filter(c => c.key === 'wuxie');
                title = '是否使用【无懈可击】';
                if (customMessage) {
                    message = customMessage;
                } else {
                    message = `${sourcePlayer ? sourcePlayer.name : '有人'} 使用【${reason}】，是否使用【无懈可击】抵消？`;
                }
                break;
                
            default:
                return { confirmed: false, card: null };
        }

        // 从转化牌标记中生成提示文本（数据驱动，不硬编码技能名）
        const convertHints = this._buildConvertHints(cards, responseType);
        if (convertHints) {
            title += convertHints.titleSuffix;
            message += convertHints.messageSuffix;
        }

        // 检查是否有未亮将的可转化技（如龙胆杀当闪/武圣红牌当杀等）
        // 复用 Game._collectRevealableConverts 公共辅助函数，与 askForResponseHandSelect 共享同一逻辑
        // 若存在可亮将转化技，即使无实牌也需进入响应选牌模式（让玩家点击技能按钮触发亮将）
        const revealableConverts = g._collectRevealableConverts
            ? g._collectRevealableConverts(responseType, player, { isNotMyTurn: isNotPlayerTurn })
            : {};
        const hasRevealableConverts = Object.keys(revealableConverts).length > 0;

        if (cards.length === 0 && !hasJiushi && !hasRevealableConverts) {
            // 诊断：记录响应牌收集为空时的实际手牌，便于定位"有杀/闪却无法响应"的问题
            console.warn(`[Response] 无可用响应牌: responseType=${responseType}, playerId=${player?.id}, hand=${(player?.hand || player?.handCards || []).map(c => `${c.key}#${c.id}`).join(',')}`);
            return { confirmed: false, card: null, noCard: true };
        }

        // 统一走手牌区选牌模式（替代弹窗，复用技能面板按钮 + HandAreaModeManager）
        const extraButtons = [];
        if (hasJiushi) {
            extraButtons.push({ id: 'jiushi', label: '发动【酒诗】', className: 'extra-btn-jiushi' });
        }

        const responseResult = await g.askForResponseHandSelect({
            responseType,
            title,
            message,
            timeout: (window.TIMEOUT_CONFIG ? window.TIMEOUT_CONFIG.COUNTDOWN_TIMES.DEFAULT : 30),
            player,
            hasSkill: skillCheckFn,
            context: { isNotMyTurn: isNotPlayerTurn },
            preCollectedCards: cards,
            extraButtons
        });

        // 映射结果格式（兼容已有调用方期望的返回结构）
        if (responseResult.timeout) {
            return { confirmed: false, card: null, timeout: true };
        }
        if (responseResult.extraAction === 'jiushi') {
            return { confirmed: false, card: null, jiushi: true };
        }
        if (responseResult.confirmed && responseResult.card) {
            return { confirmed: true, card: responseResult.card, convertInfo: responseResult.convertInfo };
        }
        return { confirmed: false, card: null };
    }
    }

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GameResponseDialog };
}
