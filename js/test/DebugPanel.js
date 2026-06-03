class DebugPanel {
    constructor(game) {
        this.game = game;
        this.visible = false;
        this.container = null;
        this.IDENTITY_MAP = {
            lord: '主公',
            loyalist: '忠臣',
            rebel: '反贼',
            traitor: '内奸'
        };
        this._pendingRefresh = false;
    }

    init() {
        this.bindKeyboardEvents();
        this._listenForUpdates();
        console.log('[调试面板] 已初始化 - 按 Ctrl+Shift+H 打开');
    }

    _listenForUpdates() {
        const tryBind = () => {
            const proxy = this.game.onlineProxy;
            if (!proxy || !proxy.networkClient) {
                setTimeout(tryBind, 1000);
                return;
            }

            const nc = proxy.networkClient;
            const refreshEvents = [
                'debug_card_added', 'debug_identity_set', 'debug_hero_set',
                'debug_dual_hero_set', 'debug_primary_hero_set', 'debug_secondary_hero_set'
            ];
            for (const evt of refreshEvents) {
                nc.on(evt, () => {
                    if (this.visible) {
                        this._pendingRefresh = true;
                        setTimeout(() => {
                            if (this._pendingRefresh && this.visible) {
                                this._pendingRefresh = false;
                                this.render();
                            }
                        }, 150);
                    }
                });
            }
        };
        tryBind();
    }

    bindKeyboardEvents() {
        document.addEventListener('keydown', (e) => {
            if (e.ctrlKey && e.shiftKey && e.key === 'H') {
                e.preventDefault();
                this.toggle();
            }
            if (e.key === 'Escape' && this.visible) {
                this.hide();
            }
        });
    }

    toggle() {
        if (this.visible) {
            this.hide();
        } else {
            this.show();
        }
    }

    show() {
        if (!this.game.isOnlineMode) {
            this.game.log('[调试面板] 仅在联机模式中可用', 'system');
            return;
        }

        this.visible = true;
        this.render();
    }

    hide() {
        this.visible = false;
        if (this.container) {
            this.container.remove();
            this.container = null;
        }
    }

    _isDualHeroMode() {
        return this.game.isDualHeroMode || this.game.players?.some(p => p && p.isDualHeroMode);
    }

    render() {
        if (this.container) {
            this.container.remove();
        }

        this.container = document.createElement('div');
        this.container.id = 'debug-panel';
        this.container.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            z-index: 10003;
            display: flex;
            align-items: center;
            justify-content: center;
        `;

        const overlay = document.createElement('div');
        overlay.style.cssText = `
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0, 0, 0, 0.5);
        `;
        overlay.onclick = () => this.hide();
        this.container.appendChild(overlay);

        const panel = document.createElement('div');
        const isDual = this._isDualHeroMode();
        panel.style.cssText = `
            position: relative;
            background: linear-gradient(145deg, #2c1810, #1a0f08);
            border: 2px solid #d4af37;
            border-radius: 12px;
            padding: 20px;
            min-width: ${isDual ? 700 : 500}px;
            max-width: ${isDual ? 900 : 700}px;
            max-height: 80vh;
            overflow-y: auto;
            color: #f5f5dc;
            font-size: 14px;
        `;

        const title = document.createElement('div');
        title.style.cssText = `
            color: #ffd700;
            font-size: 18px;
            font-weight: bold;
            text-align: center;
            margin-bottom: 15px;
            padding-bottom: 10px;
            border-bottom: 1px solid #8b4513;
        `;
        title.textContent = `🔧 调试面板 - 武将 & 身份配置${isDual ? '（双武将模式）' : ''}`;
        panel.appendChild(title);

        const players = this.game.players || [];
        const identityMode = this.game.gameMode === 'identity';

        if (players.length === 0) {
            const noPlayers = document.createElement('div');
            noPlayers.style.cssText = 'text-align: center; color: #aaa; padding: 20px;';
            noPlayers.textContent = '游戏未开始，暂无玩家数据';
            panel.appendChild(noPlayers);
        } else {
            players.forEach((player, index) => {
                if (!player) return;
                const playerRow = this.createPlayerRow(player, index, identityMode, isDual);
                panel.appendChild(playerRow);
            });
        }

        const buttonArea = document.createElement('div');
        buttonArea.style.cssText = `
            display: flex;
            gap: 10px;
            margin-top: 15px;
            justify-content: center;
            padding-top: 10px;
            border-top: 1px solid #8b4513;
        `;

        const closeBtn = document.createElement('button');
        closeBtn.textContent = '关闭';
        closeBtn.style.cssText = `
            padding: 8px 24px;
            background: linear-gradient(145deg, #7f8c8d, #6c7a7d);
            color: white;
            border: 1px solid #ffd700;
            border-radius: 5px;
            cursor: pointer;
            font-size: 14px;
        `;
        closeBtn.onclick = () => this.hide();
        buttonArea.appendChild(closeBtn);

        panel.appendChild(buttonArea);
        this.container.appendChild(panel);
        document.body.appendChild(this.container);
    }

    _createHeroSelect(selectedHeroKey, label) {
        const select = document.createElement('select');
        select.style.cssText = `
            padding: 4px 8px;
            background: #1a0f08;
            color: #f5f5dc;
            border: 1px solid #8b4513;
            border-radius: 4px;
            font-size: 12px;
            cursor: pointer;
            max-width: 120px;
        `;

        const defaultOpt = document.createElement('option');
        defaultOpt.value = '';
        defaultOpt.textContent = label || '-- 武将 --';
        select.appendChild(defaultOpt);

        const factions = { shu: '蜀', wei: '魏', wu: '吴', qun: '群' };
        for (const [factionKey, factionName] of Object.entries(factions)) {
            const group = document.createElement('optgroup');
            group.label = factionName;
            for (const [heroKey, heroData] of Object.entries(HERO_DATABASE)) {
                if (heroData.faction === factionKey) {
                    const opt = document.createElement('option');
                    opt.value = heroKey;
                    opt.textContent = heroData.name;
                    if (selectedHeroKey === heroKey) opt.selected = true;
                    group.appendChild(opt);
                }
            }
            if (group.children.length > 0) {
                select.appendChild(group);
            }
        }

        return select;
    }

    createPlayerRow(player, index, identityMode, isDual) {
        const row = document.createElement('div');
        row.style.cssText = `
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 10px;
            margin-bottom: 8px;
            background: rgba(255, 255, 255, 0.05);
            border-radius: 8px;
            border: 1px solid #3a2a1a;
            flex-wrap: wrap;
        `;

        const isLocal = player.id === this.game.localPlayerId;

        const playerInfo = document.createElement('div');
        playerInfo.style.cssText = `
            min-width: 100px;
            display: flex;
            flex-direction: column;
            gap: 2px;
        `;

        const nameSpan = document.createElement('span');
        nameSpan.style.cssText = `
            color: ${isLocal ? '#ffd700' : '#f5f5dc'};
            font-weight: ${isLocal ? 'bold' : 'normal'};
            font-size: 13px;
        `;
        nameSpan.textContent = `${isLocal ? '👤 ' : ''}${player.name || player.nickname || `玩家${index + 1}`}`;
        playerInfo.appendChild(nameSpan);

        if (isDual && player.isDualHeroMode) {
            const heroSpan = document.createElement('span');
            heroSpan.style.cssText = 'color: #aaa; font-size: 11px;';
            const primaryName = player.heroes && player.heroes[0]
                ? (HERO_DATABASE[player.heroes[0].key]?.name || player.heroes[0].key)
                : '未知';
            const secondaryName = player.heroes && player.heroes[1]
                ? (HERO_DATABASE[player.heroes[1].key]?.name || player.heroes[1].key)
                : '未知';
            const subModeLabel = player.dualHeroSubMode === 'an' ? '暗' : '明';
            heroSpan.textContent = `${primaryName}/${secondaryName}（${subModeLabel}）`;
            playerInfo.appendChild(heroSpan);
        } else {
            const heroSpan = document.createElement('span');
            heroSpan.style.cssText = 'color: #aaa; font-size: 11px;';
            heroSpan.textContent = player.heroKey ? (HERO_DATABASE[player.heroKey]?.name || player.heroKey) : '未选武将';
            playerInfo.appendChild(heroSpan);
        }

        if (player.role && identityMode) {
            const identitySpan = document.createElement('span');
            identitySpan.style.cssText = 'font-size: 11px;';
            const identityColors = { lord: '#ffd700', loyalist: '#87ceeb', rebel: '#ff6b6b', traitor: '#90ee90' };
            identitySpan.style.color = identityColors[player.role] || '#aaa';
            identitySpan.textContent = this.IDENTITY_MAP[player.role] || player.role;
            playerInfo.appendChild(identitySpan);
        }

        row.appendChild(playerInfo);

        if (identityMode) {
            const identitySelect = document.createElement('select');
            identitySelect.style.cssText = `
                padding: 4px 8px;
                background: #1a0f08;
                color: #f5f5dc;
                border: 1px solid #8b4513;
                border-radius: 4px;
                font-size: 12px;
                cursor: pointer;
            `;

            const defaultOpt = document.createElement('option');
            defaultOpt.value = '';
            defaultOpt.textContent = '-- 身份 --';
            identitySelect.appendChild(defaultOpt);

            for (const [key, label] of Object.entries(this.IDENTITY_MAP)) {
                const opt = document.createElement('option');
                opt.value = key;
                opt.textContent = label;
                if (player.role === key) opt.selected = true;
                identitySelect.appendChild(opt);
            }

            identitySelect.onchange = () => {
                if (identitySelect.value) {
                    this.setIdentity(player.id, identitySelect.value);
                }
            };
            row.appendChild(identitySelect);
        }

        if (isDual && player.isDualHeroMode) {
            const primaryHeroKey = player.heroes && player.heroes[0] ? player.heroes[0].key : '';
            const secondaryHeroKey = player.heroes && player.heroes[1] ? player.heroes[1].key : '';

            const primaryLabel = document.createElement('span');
            primaryLabel.style.cssText = 'color: #ff6b6b; font-size: 11px; font-weight: bold;';
            primaryLabel.textContent = '主';
            row.appendChild(primaryLabel);

            const primarySelect = this._createHeroSelect(primaryHeroKey, '-- 主将 --');
            primarySelect.onchange = () => {
                if (primarySelect.value) {
                    this.setPrimaryHero(player.id, primarySelect.value);
                }
            };
            row.appendChild(primarySelect);

            const secondaryLabel = document.createElement('span');
            secondaryLabel.style.cssText = 'color: #3498db; font-size: 11px; font-weight: bold;';
            secondaryLabel.textContent = '副';
            row.appendChild(secondaryLabel);

            const secondarySelect = this._createHeroSelect(secondaryHeroKey, '-- 副将 --');
            secondarySelect.onchange = () => {
                if (secondarySelect.value) {
                    this.setSecondaryHero(player.id, secondarySelect.value);
                }
            };
            row.appendChild(secondarySelect);
        } else {
            const heroSelect = this._createHeroSelect(player.heroKey, '-- 武将 --');
            heroSelect.onchange = () => {
                if (heroSelect.value) {
                    this.setHero(player.id, heroSelect.value);
                }
            };
            row.appendChild(heroSelect);
        }

        const addCardBtn = document.createElement('button');
        addCardBtn.textContent = '+牌';
        addCardBtn.title = '快速添加卡牌';
        addCardBtn.style.cssText = `
            padding: 4px 10px;
            background: linear-gradient(145deg, #27ae60, #229954);
            color: white;
            border: 1px solid #ffd700;
            border-radius: 4px;
            cursor: pointer;
            font-size: 12px;
            white-space: nowrap;
        `;
        addCardBtn.onclick = () => this.showCardSelector(player.id, player.name || player.nickname);
        row.appendChild(addCardBtn);

        return row;
    }

    showCardSelector(playerId, playerName) {
        const existing = document.getElementById('debug-card-selector');
        if (existing) existing.remove();

        const modal = document.createElement('div');
        modal.id = 'debug-card-selector';
        modal.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            z-index: 10004;
            display: flex;
            align-items: center;
            justify-content: center;
        `;

        const overlay = document.createElement('div');
        overlay.style.cssText = `
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0, 0, 0, 0.4);
        `;
        overlay.onclick = () => modal.remove();
        modal.appendChild(overlay);

        const dialog = document.createElement('div');
        dialog.style.cssText = `
            position: relative;
            background: linear-gradient(145deg, #2c1810, #1a0f08);
            border: 2px solid #d4af37;
            border-radius: 10px;
            padding: 15px;
            min-width: 350px;
            max-height: 60vh;
            overflow-y: auto;
            color: #f5f5dc;
        `;

        const title = document.createElement('div');
        title.style.cssText = `
            color: #ffd700;
            font-size: 14px;
            font-weight: bold;
            text-align: center;
            margin-bottom: 10px;
        `;
        title.textContent = `向 ${playerName} 发放卡牌`;
        dialog.appendChild(title);

        const categories = {
            '基本牌': ['sha', 'huosha', 'leisha', 'shan', 'tao', 'jiu'],
            '锦囊牌': ['wuzhong', 'guohe', 'shunshou', 'juedou', 'nanman', 'wanjian', 'taoyuan', 'wuxie', 'lebusishu', 'bingliang', 'shandian', 'huogong', 'tiesuo', 'wugu', 'jiedao'],
            '装备牌': ['zhuge', 'qinggang', 'qinglong', 'zhangba', 'guanshi', 'qilin', 'hanbing', 'fangtian', 'bagua', 'renwang', 'tengjia', 'baiyin', 'chitu', 'dawan', 'zixing', 'dilu', 'zhuahuang', 'jueying', 'cixiong', 'zhuque', 'gudingdao', 'hualiu']
        };

        const CARD_NAMES = {
            sha: '杀', huosha: '火杀', leisha: '雷杀', shan: '闪', tao: '桃', jiu: '酒',
            wuzhong: '无中生有', guohe: '过河拆桥', shunshou: '顺手牵羊', juedou: '决斗',
            nanman: '南蛮入侵', wanjian: '万箭齐发', taoyuan: '桃园结义', wuxie: '无懈可击',
            lebusishu: '乐不思蜀', bingliang: '兵粮寸断', shandian: '闪电', huogong: '火攻',
            tiesuo: '铁索连环', wugu: '五谷丰登', jiedao: '借刀杀人',
            zhuge: '诸葛连弩', qinggang: '青釭剑', qinglong: '青龙偃月刀', zhangba: '丈八蛇矛',
            guanshi: '贯石斧', qilin: '麒麟弓', hanbing: '寒冰剑', fangtian: '方天画戟',
            bagua: '八卦阵', renwang: '仁王盾', tengjia: '藤甲', baiyin: '白银狮子',
            chitu: '赤兔', dawan: '大宛', zixing: '紫骍', dilu: '的卢', zhuahuang: '爪黄飞电', jueying: '绝影',
            cixiong: '雌雄双股剑', zhuque: '朱雀羽扇', gudingdao: '古锭刀', hualiu: '骅骝'
        };

        for (const [category, cards] of Object.entries(categories)) {
            const catTitle = document.createElement('div');
            catTitle.style.cssText = `
                color: #d4af37;
                font-size: 12px;
                font-weight: bold;
                margin: 8px 0 4px 0;
                padding-bottom: 2px;
                border-bottom: 1px solid #3a2a1a;
            `;
            catTitle.textContent = category;
            dialog.appendChild(catTitle);

            const cardGrid = document.createElement('div');
            cardGrid.style.cssText = `
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
            `;

            for (const cardKey of cards) {
                const btn = document.createElement('button');
                btn.textContent = CARD_NAMES[cardKey] || cardKey;
                btn.style.cssText = `
                    padding: 4px 8px;
                    background: #3a2a1a;
                    color: #f5f5dc;
                    border: 1px solid #5a4a3a;
                    border-radius: 3px;
                    cursor: pointer;
                    font-size: 11px;
                `;
                btn.onmouseover = () => btn.style.background = '#5a4a3a';
                btn.onmouseout = () => btn.style.background = '#3a2a1a';
                btn.onclick = () => {
                    this.addCard(playerId, cardKey);
                    btn.style.background = '#27ae60';
                    setTimeout(() => btn.style.background = '#3a2a1a', 300);
                };
                cardGrid.appendChild(btn);
            }

            dialog.appendChild(cardGrid);
        }

        const closeBtn = document.createElement('button');
        closeBtn.textContent = '关闭';
        closeBtn.style.cssText = `
            display: block;
            margin: 12px auto 0;
            padding: 6px 20px;
            background: linear-gradient(145deg, #7f8c8d, #6c7a7d);
            color: white;
            border: 1px solid #ffd700;
            border-radius: 5px;
            cursor: pointer;
            font-size: 13px;
        `;
        closeBtn.onclick = () => modal.remove();
        dialog.appendChild(closeBtn);

        modal.appendChild(dialog);
        document.body.appendChild(modal);
    }

    setIdentity(playerId, identity) {
        const proxy = this.game.onlineProxy;
        if (!proxy || !proxy.isConnected()) {
            this.game.log('[调试] 未连接到服务器', 'system');
            return;
        }

        proxy.networkClient.send('debug_set_identity', { playerId, identity });
        this.game.log(`[调试] 请求设置身份: ${this.IDENTITY_MAP[identity]}`, 'system');
    }

    setHero(playerId, heroKey) {
        const proxy = this.game.onlineProxy;
        if (!proxy || !proxy.isConnected()) {
            this.game.log('[调试] 未连接到服务器', 'system');
            return;
        }

        const heroName = HERO_DATABASE[heroKey]?.name || heroKey;
        proxy.networkClient.send('debug_set_hero', { playerId, heroKey });
        this.game.log(`[调试] 请求设置武将: ${heroName}`, 'system');
    }

    setPrimaryHero(playerId, heroKey) {
        const proxy = this.game.onlineProxy;
        if (!proxy || !proxy.isConnected()) {
            this.game.log('[调试] 未连接到服务器', 'system');
            return;
        }

        const heroName = HERO_DATABASE[heroKey]?.name || heroKey;
        proxy.networkClient.send('debug_set_primary_hero', { playerId, heroKey });
        this.game.log(`[调试] 请求设置主将: ${heroName}`, 'system');
    }

    setSecondaryHero(playerId, heroKey) {
        const proxy = this.game.onlineProxy;
        if (!proxy || !proxy.isConnected()) {
            this.game.log('[调试] 未连接到服务器', 'system');
            return;
        }

        const heroName = HERO_DATABASE[heroKey]?.name || heroKey;
        proxy.networkClient.send('debug_set_secondary_hero', { playerId, heroKey });
        this.game.log(`[调试] 请求设置副将: ${heroName}`, 'system');
    }

    addCard(playerId, cardKey) {
        const proxy = this.game.onlineProxy;
        if (!proxy || !proxy.isConnected()) {
            this.game.log('[调试] 未连接到服务器', 'system');
            return;
        }

        proxy.networkClient.send('debug_add_card', { playerId, cardKey });
        this.game.log(`[调试] 请求发放卡牌: ${cardKey}`, 'system');
    }
}

window.DebugPanel = DebugPanel;
