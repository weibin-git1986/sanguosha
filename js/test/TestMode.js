// 测试模式系统模块

const CARD_NAME_MAP = {
    'sha': ['杀', 'sha', '杀'],
    'shan': ['闪', 'shan', '闪'],
    'tao': ['桃', 'tao', '桃'],
    'jiu': ['酒', 'jiu', '酒'],
    'huosha': ['火杀', 'huosha', '火杀'],
    'leisha': ['雷杀', 'leisha', '雷杀'],
    'bing_sha': ['冰杀', 'bingsha', '冰杀'],
    'wuzhong': ['无中生有', 'wuzhong', '无中生有'],
    'guohe': ['过河拆桥', 'guohe', '过河拆桥'],
    'shunshou': ['顺手牵羊', 'shunshou', '顺手牵羊'],
    'juedou': ['决斗', 'juedou', '决斗'],
    'nanman': ['南蛮入侵', 'nanman', '南蛮入侵'],
    'wanjian': ['万箭齐发', 'wanjian', '万箭齐发'],
    'taoyuan': ['桃园结义', 'taoyuan', '桃园结义'],
    'wugu': ['五谷丰登', 'wugu', '五谷丰登'],
    'wuxie': ['无懈可击', 'wuxie', '无懈可击'],
    'lebusishu': ['乐不思蜀', 'lebusishu', '乐不思蜀'],
    'bingliang': ['兵粮寸断', 'bingliang', '兵粮寸断'],
    'shandian': ['闪电', 'shandian', '闪电'],
    'huogong': ['火攻', 'huogong', '火攻'],
    'tiesuo': ['铁索连环', 'tiesuo', '铁索连环'],
    'zhuge': ['诸葛连弩', 'zhuge', '诸葛连弩'],
    'qinggang': ['青釭剑', 'qinggang', '青釭剑'],
    'qinglong': ['青龙偃月刀', 'qinglong', '青龙偃月刀'],
    'zhangba': ['丈八蛇矛', 'zhangba', '丈八蛇矛'],
    'guanshi': ['贯石斧', 'guanshi', '贯石斧'],
    'qilin': ['麒麟弓', 'qilin', '麒麟弓'],
    'hanbing': ['寒冰剑', 'hanbing', '寒冰剑'],
    'fangtian': ['方天画戟', 'fangtian', '方天画戟'],
    'bagua': ['八卦阵', 'bagua', '八卦阵'],
    'renwang': ['仁王盾', 'renwang', '仁王盾'],
    'tengjia': ['藤甲', 'tengjia', '藤甲'],
    'baiyin': ['白银狮子', 'baiyin', '白银狮子'],
    'chitu': ['赤兔', 'chitu', '赤兔'],
    'dawan': ['大宛', 'dawan', '大宛'],
    'zixing': ['紫骍', 'zixing', '紫骍'],
    'dilu': ['的卢', 'dilu', '的卢'],
    'zhuahuang': ['爪黄飞电', 'zhuahuang', '爪黄飞电'],
    'jueying': ['绝影', 'jueying', '绝影'],
    'cixiong': ['雌雄双股剑', 'cixiong', '雌雄双股剑'],
    'zhuque': ['朱雀羽扇', 'zhuque', '朱雀羽扇'],
    'gudingdao': ['古锭刀', 'gudingdao', '古锭刀'],
    'hualiu': ['骅骝', 'hualiu', '骅骝'],
    'jiedao': ['借刀杀人', 'jiedao', '借刀杀人']
};

class TestMode {
    constructor(game) {
        this.game = game;
        this.enabled = false;
        this.indicator = null;
        this.inputContainer = null;
        this.inputElement = null;
        this.autocompleteList = null;
        this.nameToKey = {};
        
        this._buildNameToKeyMap();
    }
    
    _buildNameToKeyMap() {
        Object.entries(CARD_NAME_MAP).forEach(([key, names]) => {
            names.forEach(name => {
                this.nameToKey[name.toLowerCase()] = key;
            });
        });
    }
    
    init() {
        this.createIndicator();
        this.bindKeyboardEvents();
        console.log('[测试模式系统] 已初始化 - 按 Ctrl+Shift+D 激活');
    }
    
    createIndicator() {
        if (this.indicator) return;
        
        this.indicator = document.createElement('div');
        this.indicator.id = 'test-mode-indicator';
        this.indicator.style.cssText = `
            position: fixed;
            bottom: 5px;
            left: 5px;
            width: 8px;
            height: 8px;
            background: rgba(255, 165, 0, 0.6);
            border-radius: 50%;
            z-index: 10000;
            opacity: 0;
            transition: opacity 0.3s;
            cursor: pointer;
        `;
        this.indicator.title = '测试模式已激活';
        document.body.appendChild(this.indicator);
        
        this.indicator.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggle();
        });
    }
    
    createInputContainer() {
        if (this.inputContainer) return;
        
        this.inputContainer = document.createElement('div');
        this.inputContainer.id = 'test-mode-container';
        this.inputContainer.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            z-index: 10001;
            display: none;
            flex-direction: column;
            align-items: center;
        `;
        
        const overlay = document.createElement('div');
        overlay.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background: rgba(0, 0, 0, 0.3);
            z-index: 10000;
        `;
        overlay.onclick = () => this.hideInput();
        this.inputContainer.appendChild(overlay);
        
        const dialog = document.createElement('div');
        dialog.style.cssText = `
            background: linear-gradient(145deg, #2c1810, #1a0f08);
            border: 2px solid #d4af37;
            border-radius: 10px;
            padding: 20px;
            min-width: 300px;
            z-index: 10002;
            position: relative;
        `;
        
        const title = document.createElement('div');
        title.textContent = '测试模式 - 发放卡牌';
        title.style.cssText = `
            color: #ffd700;
            font-size: 16px;
            font-weight: bold;
            margin-bottom: 15px;
            text-align: center;
        `;
        dialog.appendChild(title);
        
        this.inputElement = document.createElement('input');
        this.inputElement.type = 'text';
        this.inputElement.placeholder = '输入卡牌名称（中/英文）';
        this.inputElement.style.cssText = `
            width: 100%;
            padding: 10px;
            border: 1px solid #8b4513;
            border-radius: 5px;
            background: #1a0f08;
            color: #f5f5dc;
            font-size: 14px;
            outline: none;
            box-sizing: border-box;
        `;
        dialog.appendChild(this.inputElement);
        
        this.autocompleteList = document.createElement('div');
        this.autocompleteList.style.cssText = `
            width: 100%;
            max-height: 150px;
            overflow-y: auto;
            background: #1a0f08;
            border: 1px solid #8b4513;
            border-radius: 5px;
            margin-top: 5px;
            display: none;
        `;
        dialog.appendChild(this.autocompleteList);
        
        const buttonArea = document.createElement('div');
        buttonArea.style.cssText = `
            display: flex;
            gap: 10px;
            margin-top: 15px;
            justify-content: center;
        `;
        
        const confirmBtn = document.createElement('button');
        confirmBtn.textContent = '发放卡牌';
        confirmBtn.style.cssText = `
            padding: 8px 20px;
            background: linear-gradient(145deg, #27ae60, #229954);
            color: white;
            border: 1px solid #ffd700;
            border-radius: 5px;
            cursor: pointer;
            font-size: 14px;
        `;
        confirmBtn.onclick = () => this.handleGiveCard();
        buttonArea.appendChild(confirmBtn);
        
        const closeBtn = document.createElement('button');
        closeBtn.textContent = '关闭';
        closeBtn.style.cssText = `
            padding: 8px 20px;
            background: linear-gradient(145deg, #7f8c8d, #6c7a7d);
            color: white;
            border: 1px solid #ffd700;
            border-radius: 5px;
            cursor: pointer;
            font-size: 14px;
        `;
        closeBtn.onclick = () => this.hideInput();
        buttonArea.appendChild(closeBtn);
        
        dialog.appendChild(buttonArea);
        this.inputContainer.appendChild(dialog);
        document.body.appendChild(this.inputContainer);
        
        this.inputElement.addEventListener('input', () => this.handleAutocomplete());
        this.inputElement.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                this.handleGiveCard();
            } else if (e.key === 'Escape') {
                this.hideInput();
            }
        });
    }
    
    handleAutocomplete() {
        const input = this.inputElement.value.toLowerCase().trim();
        if (!input) {
            this.autocompleteList.style.display = 'none';
            return;
        }
        
        const matches = [];
        Object.entries(CARD_NAME_MAP).forEach(([key, names]) => {
            names.forEach(name => {
                if (name.toLowerCase().includes(input)) {
                    matches.push({ key, name: names[0] });
                }
            });
        });
        
        if (matches.length === 0) {
            this.autocompleteList.style.display = 'none';
            return;
        }
        
        this.autocompleteList.innerHTML = '';
        matches.slice(0, 5).forEach(match => {
            const item = document.createElement('div');
            item.textContent = match.name;
            item.style.cssText = `
                padding: 8px 10px;
                cursor: pointer;
                color: #f5f5dc;
                border-bottom: 1px solid #3a2a1a;
            `;
            item.onmouseover = () => item.style.background = '#3a2a1a';
            item.onmouseout = () => item.style.background = 'transparent';
            item.onclick = () => {
                this.inputElement.value = match.name;
                this.autocompleteList.style.display = 'none';
            };
            this.autocompleteList.appendChild(item);
        });
        this.autocompleteList.style.display = 'block';
    }
    
    handleGiveCard() {
        const input = this.inputElement.value.trim();
        if (!input) return;
        
        const cardKey = this.nameToKey[input.toLowerCase()];
        if (!cardKey) {
            this.game.log(`[测试模式] 未找到卡牌: ${input}`, 'system');
            return;
        }
        
        if (this.game.isOnlineMode) {
            const proxy = this.game.onlineProxy;
            if (proxy && proxy.isConnected()) {
                const playerId = this.game.localPlayerId || (this.game.humanPlayer && this.game.humanPlayer.id);
                proxy.networkClient.send('debug_add_card', { playerId, cardKey });
                this.game.log(`[测试模式] 联机模式：请求服务器发放【${input}】`, 'system');
            } else {
                this.game.log('[测试模式] 联机模式未连接，无法发放卡牌', 'system');
            }
        } else {
            const currentPlayer = this.game.humanPlayer;
            if (!currentPlayer) {
                this.game.log('[测试模式] 没有当前玩家', 'system');
                return;
            }
            
            const suits = [SUITS.SPADE, SUITS.HEART, SUITS.CLUB, SUITS.DIAMOND];
            const card = new Card(cardKey, suits[Utils.randomInt(0, 3)], RANKS[Utils.randomInt(0, 12)]);
            
            currentPlayer.gainCards([card]);
            this.game.log(`[测试模式] 向 ${currentPlayer.name} 发放了【${card.getFullName()}】`, 'system');
            
            this.game.testModeLog.push({
                time: new Date().toISOString(),
                player: currentPlayer.name,
                card: card.name,
                cardKey: cardKey
            });
            
            this.game.updateUI();
        }
        this.hideInput();
    }
    
    showInput() {
        if (!this.enabled) return;
        
        if (this.inputContainer) {
            this.inputContainer.style.display = 'flex';
            this.inputElement.value = '';
            this.inputElement.focus();
        }
    }
    
    hideInput() {
        if (this.inputContainer) {
            this.inputContainer.style.display = 'none';
        }
        this.game.testModeInputVisible = false;
    }
    
    toggle() {
        this.enabled = !this.enabled;
        this.game.testMode = this.enabled;
        
        if (this.enabled) {
            this.indicator.style.opacity = '1';
            this.game.log('[测试模式] 已激活', 'system');
            this.createInputContainer();
        } else {
            this.indicator.style.opacity = '0';
            this.hideInput();
            this.game.log('[测试模式] 已关闭', 'system');
        }
        
        this.game.updateUI();
    }
    
    bindKeyboardEvents() {
        document.addEventListener('keydown', (e) => {
            if (e.ctrlKey && e.shiftKey && e.key === 'D') {
                e.preventDefault();
                this.toggle();
            }
            
            if (e.key === 't' && this.enabled && !this.game.testModeInputVisible) {
                if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
                    e.preventDefault();
                    this.game.testModeInputVisible = true;
                    this.showInput();
                }
            }
            
            if (e.key === 'Escape' && this.game.testModeInputVisible) {
                this.hideInput();
            }
        });
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { TestMode, CARD_NAME_MAP };
}
