class CardRenderer {
    constructor(game) {
        this.game = game;
        this._zoomEl = null;
        this._zoomTimer = null;
    }

    _showCardZoom(cardEl) {
        this._hideCardZoom();

        const zoom = cardEl.cloneNode(true);
        zoom.className = 'hand-card-zoom';
        zoom.removeAttribute('id');
        zoom.removeAttribute('onclick');
        zoom.style.width = getComputedStyle(cardEl).width;
        zoom.style.height = getComputedStyle(cardEl).height;
        zoom.style.background = getComputedStyle(cardEl).background;
        zoom.style.border = getComputedStyle(cardEl).border;
        zoom.style.borderRadius = getComputedStyle(cardEl).borderRadius;
        zoom.style.overflow = 'hidden';

        const rect = cardEl.getBoundingClientRect();
        const zoomW = rect.width * 2.2;
        const zoomH = rect.height * 2.2;
        let left = rect.left + rect.width / 2 - zoomW / 2;
        let bottom = window.innerHeight - rect.top + 8;

        if (left < 10) left = 10;
        if (left + zoomW > window.innerWidth - 10) left = window.innerWidth - zoomW - 10;
        if (bottom + zoomH > window.innerHeight - 10) {
            bottom = window.innerHeight - 10;
        }

        zoom.style.left = left + 'px';
        zoom.style.bottom = bottom + 'px';

        // 挂载到视觉特效层：强制横屏时 body 带 transform，rect 视觉坐标需要
        // 与容器坐标系一致（见 FxLayer.js）
        // 强制横屏：fx 层不随 body 旋转，预览牌需补转 90° 与界面朝向一致
        zoom.style.transform = (typeof FxLayer !== 'undefined' && FxLayer.orientTransform)
            ? FxLayer.orientTransform(zoom.style.transform || '')
            : (zoom.style.transform || '');
        FxLayer.get().appendChild(zoom);
        this._zoomEl = zoom;

        requestAnimationFrame(() => {
            zoom.classList.add('visible');
        });
    }

    _hideCardZoom() {
        if (this._zoomEl) {
            this._zoomEl.remove();
            this._zoomEl = null;
        }
        if (this._zoomTimer) {
            clearTimeout(this._zoomTimer);
            this._zoomTimer = null;
        }
    }

    static CARD_IMAGE_MAP = {
        'sha': 'sha.jpg',
        'shan': 'shan.jpg',
        'tao': 'tao.jpg',
        'jiu': 'jiu.jpg',
        'huosha': 'huosha.jpg',
        'leisha': 'leisha.jpg',
        'wuzhong': 'wuzhongshengyou.jpg',
        'guohe': 'guohechaiqiao.jpg',
        'shunshou': 'shunshouqianyang.jpg',
        'juedou': 'juedou.jpg',
        'nanman': 'nanmanruqin.jpg',
        'wanjian': 'wanjianqifa.jpg',
        'taoyuan': 'taoyuanjieyi.jpg',
        'wugu': 'wugufengdeng.jpg',
        'wuxie': 'wuxiekeji.jpg',
        'lebusishu': 'lebusishu.jpg',
        'bingliang': 'bingliangcundan.jpg',
        'shandian': 'shandian.jpg',
        'huogong': 'huogong.jpg',
        'tiesuo': 'tiesuolianhuan.jpg',
        'jiedao': 'jiedaosharen.jpg',
        'bing_sha': 'bingsha.jpg',
        'zhuge': 'zhugeliannu.jpg',
        'qinggang': 'qinggangjian.jpg',
        'qinglong': 'qinglongyanyuedao.jpg',
        'zhangba': 'zhangbashemao.jpg',
        'guanshi': 'guanshifu.jpg',
        'qilin': 'qilingong.jpg',
        'bagua': 'baguazhen.jpg',
        'renwang': 'renwangdun.jpg',
        'tengjia': 'tengjia.jpg',
        'hanbing': 'hanbingjian.jpg',
        'chitu': 'chitu.jpg',
        'dawan': 'dayuan.jpg',
        'zixing': 'zixing.jpg',
        'dilu': 'dilu.jpg',
        'zhuahuang': 'zhaohuangfeidian.jpg',
        'jueying': 'jueying.jpg',
        'baiyin': 'baiyinshizi.jpg',
        'fangtian': 'fangtianhuaji.jpg',
        'gudingdao': 'gudingdao.jpg',
        'cixiong': 'cixiongshuanggujian.jpg',
        'zhuque': 'zhuqueyushan.jpg',
        'hualiu': 'hualiu.jpg'
    };

    static _getCardImagePath(cardKey) {
        const filename = CardRenderer.CARD_IMAGE_MAP[cardKey];
        if (filename) return `images/cards/${filename}`;
        return `images/cards/${cardKey}.jpg`;
    }

    static _buildCardFrontHtml(card) {
        if (!card) return '';

        let suitObj = card.suit;
        if (typeof suitObj === 'string') {
            const suitMap = { spade: { name: '♠', color: 'black' }, heart: { name: '♥', color: 'red' }, club: { name: '♣', color: 'black' }, diamond: { name: '♦', color: 'red' } };
            suitObj = suitMap[suitObj] || { name: suitObj, color: 'black' };
        }
        const suitColorClass = suitObj?.color === 'red' ? 'red-suit' : 'black-suit';

        const suitSymbols = {
            heart: '♥', diamond: '♦', club: '♣', spade: '♠',
            '♥': '♥', '♦': '♦', '♣': '♣', '♠': '♠'
        };
        const suitSymbol = suitSymbols[suitObj?.name || ''] || suitObj?.name || '';

        const typeKey = (card.type || 'basic').toUpperCase();
        const typeIcon = GAME_CONSTANTS.CARD_TYPE_ICONS[typeKey] || '';
        const typeLabel = GAME_CONSTANTS.CARD_TYPE_LABELS[typeKey] || '';

        const subtype = card.subtype || card.data?.subtype;
        const horseType = card.horseType || card.data?.horseType;

        let specialDisplay = '';
        if (card.type === CARD_TYPES.EQUIP) {
            if (subtype === 'horse' && horseType === 'minus') {
                specialDisplay = `<div class="card-special-display">-1</div>`;
            } else if (subtype === 'horse' && horseType === 'plus') {
                specialDisplay = `<div class="card-special-display">+1</div>`;
            } else if (subtype === 'weapon' && (card.range || card.data?.range)) {
                specialDisplay = `<div class="card-special-display">攻${card.range || card.data.range}</div>`;
            }
        }

        const cardKey = card.key || '';
        const element = card.data?.element || card.element || '';
        let elementClass = '';
        if (element === 'fire') elementClass = 'card-element-fire';
        else if (element === 'thunder') elementClass = 'card-element-thunder';
        else if (element === 'ice') elementClass = 'card-element-ice';

        const hasMappedImage = !!CardRenderer.CARD_IMAGE_MAP[cardKey];

        return `
            <div class="card-front-inner${hasMappedImage ? ' card-has-image' : ''}">
                <div class="card-suit ${suitColorClass}">${suitSymbol}</div>
                <div class="card-rank ${suitColorClass}">${card.rank || ''}</div>
                <div class="card-image-area ${elementClass}">
                    <img class="card-image" src="${CardRenderer._getCardImagePath(cardKey)}" alt="${card.name || ''}" onerror="this.style.display='none';this.closest('.card-front-inner')?.classList.remove('card-has-image')">
                </div>
                <div class="card-name card-text-overlay">${card.name || '未知'}</div>
                <div class="card-type-icon card-text-overlay" title="${typeLabel}">${typeIcon}</div>
                ${specialDisplay ? specialDisplay.replace('card-special-display', 'card-special-display card-text-overlay') : ''}
            </div>
        `;
    }

    renderFront(card) {
        return CardRenderer._buildCardFrontHtml(card);
    }

    renderBack() {
        return `
            <div class="card-back-image"></div>
        `;
    }

    renderCardFront(card) {
        return this.renderFront(card);
    }

    renderCardBack() {
        return this.renderBack();
    }

    renderHandCardElement(card, isSelected = false) {
        if (!card) return document.createElement('div');
        const cardEl = document.createElement('div');
        cardEl.className = `hand-card card-${card.type || 'basic'}`;
        cardEl.dataset.cardId = card.id;

        if (isSelected) {
            cardEl.classList.add('selected');
        }

        cardEl.innerHTML = this.renderFront(card);
        return cardEl;
    }

    renderOpponentHand(player) {
        if (player.hand.length === 0) {
            return '<div class="opponent-hand"></div>';
        }

        if (this.game && this.game.testMode) {
            const displayCount = Math.min(player.hand.length, 10);
            let cardsHtml = '';
            for (let i = 0; i < displayCount; i++) {
                const card = player.hand[i];
                const suitColorClass = card.suit.color === 'red' ? 'red-suit' : 'black-suit';
                cardsHtml += `<div class="opponent-card-front ${suitColorClass}">
                    <span class="opp-card-suit">${card.suit.name}${card.rank}</span>
                    <span class="opp-card-name">${card.name}</span>
                </div>`;
            }
            if (player.hand.length > 10) {
                cardsHtml += `<div class="opponent-card-front more-cards">+${player.hand.length - 10}</div>`;
            }
            return `
                <div class="opponent-hand test-mode">
                    ${cardsHtml}
                </div>
                <div class="opponent-card-count" style="color: #ffa500;">[测试] 手牌: ${player.hand.length}</div>
            `;
        }

        const displayCount = Math.min(player.hand.length, 10);
        let cardsHtml = '';
        for (let i = 0; i < displayCount; i++) {
            cardsHtml += '<div class="opponent-card-back"></div>';
        }

        return `
            <div class="opponent-hand">
                ${cardsHtml}
            </div>
            <div class="opponent-card-count">手牌: ${player.hand.length}</div>
        `;
    }

    renderHandCards() {
        this._hideCardZoom();
        const handArea = document.getElementById('hand-area');
        handArea.innerHTML = '';

        if (!this.game || !this.game.humanPlayer) return;

        let inner = handArea.querySelector('.hand-area-inner');
        if (!inner) {
            inner = document.createElement('div');
            inner.className = 'hand-area-inner';
            handArea.appendChild(inner);
        } else {
            inner.innerHTML = '';
        }

        this.game.humanPlayer.hand.forEach((card, index) => {
            if (!card) return;

            const wrapper = document.createElement('div');
            wrapper.className = 'hand-card-wrapper';

            const cardEl = document.createElement('div');

            cardEl.className = 'hand-card';

            let usageHint = '';
            const usageType = card.data?.usageType || card.usageType;
            switch(usageType) {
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

            const description = card.data?.description || card.description || '';
            cardEl.title = CardRenderer.buildCardTooltip(card, usageHint, description);

            const cardFrontHtml = this.renderFront(card);
            cardEl.innerHTML = cardFrontHtml;

            const nameLabel = document.createElement('div');
            nameLabel.className = 'hand-card-name';
            nameLabel.textContent = card.name || '未知';

            wrapper.appendChild(cardEl);
            wrapper.appendChild(nameLabel);

            cardEl.onclick = () => {
                if (this.game) {
                    this.game.selectCard(cardEl, card);
                }
            };

            wrapper.addEventListener('mouseenter', () => {
                this._zoomTimer = setTimeout(() => {
                    this._showCardZoom(cardEl);
                }, 200);
            });
            wrapper.addEventListener('mouseleave', () => {
                this._hideCardZoom();
            });

            inner.appendChild(wrapper);
        });

        if (this.game && this.game.activeSkill && this.game.activeSkill.type === 'zhangba') {
            const allHandCards = inner.querySelectorAll('.hand-card');
            allHandCards.forEach(el => {
                el.classList.add('zhangba-active');
            });
        }
    }

    renderEquipCard(card, slot) {
        if (!card) return document.createElement('div');
        const cardEl = document.createElement('div');
        cardEl.className = `equip-card card-${card.type || 'equip'}`;
        cardEl.dataset.cardId = card.id;
        cardEl.dataset.slot = slot;
        cardEl.innerHTML = this.renderFront(card);
        return cardEl;
    }

    renderJudgingCard(card) {
        if (!card) return document.createElement('div');
        const cardEl = document.createElement('div');
        cardEl.className = `judging-card card-${card.type || 'trick'}`;
        cardEl.dataset.cardId = card.id;
        cardEl.innerHTML = this.renderFront(card);
        return cardEl;
    }

    static renderFront(card) {
        return CardRenderer._buildCardFrontHtml(card);
    }

    /**
     * 构造卡牌 tooltip 文本（花色+点数+名称+[用法]+描述+附加说明）
     * 公共辅助函数：供 CardRenderer.renderHandCards 和 GameUI 渲染装备/选牌等场景复用
     * @param {Object} card - 卡牌对象
     * @param {string} usageHint - 用法提示（如"选择目标"/"装备区"）
     * @param {string} description - 卡牌描述
     * @param {string} [suffix=''] - 附加后缀（如不可用原因）
     * @returns {string} tooltip 文本
     */
    static buildCardTooltip(card, usageHint, description, suffix = '') {
        const suitName = card?.suit?.name || '';
        const rank = card?.rank || '';
        const suitRank = suitName && rank ? `${suitName}${rank} ` : '';
        const name = card?.name || '未知';
        return `${suitRank}${name} [${usageHint}]\n${description || ''}${suffix}`;
    }

    static renderBack() {
        return `
            <div class="card-back-image"></div>
        `;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CardRenderer };
}
