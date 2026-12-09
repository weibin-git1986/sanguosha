/**
 * TouchEnhancer - 移动端触控交互增强
 * 功能：长按卡牌放大、武将详情弹窗、触屏设备 hover 禁用
 */
class TouchEnhancer {
    constructor(game) {
        this.game = game;
        this._longPressTimer = null;
        this._longPressTriggered = false;
        this._touchStartX = 0;
        this._touchStartY = 0;
        this._isTouchDevice = this._detectTouchDevice();

        if (this._isTouchDevice) {
            this._init();
        }
    }

    _detectTouchDevice() {
        return ('ontouchstart' in window) ||
               (navigator.maxTouchPoints > 0) ||
               (navigator.msMaxTouchPoints > 0);
    }

    _init() {
        this._enhanceHandCards();
        this._enhanceResponseCards();
        this._enhanceHeroCards();
        this._disableHoverOnTouch();
        this._addViewportMetaFix();
    }

    /* ========== 手牌长按放大 ========== */
    _enhanceHandCards() {
        // 手牌容器实际 id 为 hand-area（index.html），原 hand-cards 不存在导致长按放大完全失效
        const handArea = document.getElementById('hand-area');
        if (!handArea) return;

        handArea.addEventListener('touchstart', (e) => {
            const cardEl = e.target.closest('.hand-card');
            if (!cardEl) return;

            this._touchStartX = e.touches[0].clientX;
            this._touchStartY = e.touches[0].clientY;
            this._longPressTriggered = false;

            this._longPressTimer = setTimeout(() => {
                this._longPressTriggered = true;
                this._showCardZoomPopup(cardEl);
            }, 500);
        }, { passive: true });

        handArea.addEventListener('touchmove', (e) => {
            if (this._longPressTimer) {
                const dx = Math.abs(e.touches[0].clientX - this._touchStartX);
                const dy = Math.abs(e.touches[0].clientY - this._touchStartY);
                if (dx > 10 || dy > 10) {
                    clearTimeout(this._longPressTimer);
                    this._longPressTimer = null;
                }
            }
        }, { passive: true });

        handArea.addEventListener('touchend', () => {
            clearTimeout(this._longPressTimer);
            this._longPressTimer = null;
            // 长按已触发放大弹窗时不在此关闭：否则弹窗在松手瞬间即被关闭（闪现），
            // 用户根本看不清内容，且 overlay 的"点击关闭"逻辑永远无法触发。
            // 改为由 overlay 的 touchstart 关闭（用户点弹窗外的遮罩才关闭）。
            if (!this._longPressTriggered) {
                this._hideCardZoomPopup();
            }
        }, { passive: true });
    }

    /* ========== 响应选项卡牌长按 ========== */
    _enhanceResponseCards() {
        document.addEventListener('touchstart', (e) => {
            const cardEl = e.target.closest('.response-card-option');
            if (!cardEl) return;

            this._longPressTriggered = false;
            this._longPressTimer = setTimeout(() => {
                this._longPressTriggered = true;
                this._showCardZoomPopup(cardEl);
            }, 500);
        }, { passive: true });

        document.addEventListener('touchend', () => {
            clearTimeout(this._longPressTimer);
            this._longPressTimer = null;
            // 同手牌长按：弹窗存在期间不随松手关闭，点击遮罩才关闭
            if (!this._longPressTriggered) {
                this._hideCardZoomPopup();
            }
        }, { passive: true });
    }

    /* ========== 选将界面卡牌长按 ========== */
    _enhanceHeroCards() {
        document.addEventListener('touchstart', (e) => {
            const cardEl = e.target.closest('.hero-card-optimized');
            if (!cardEl) return;

            this._longPressTriggered = false;
            this._longPressTimer = setTimeout(() => {
                this._longPressTriggered = true;
                this._showHeroDetailPopup(cardEl);
            }, 600);
        }, { passive: true });

        document.addEventListener('touchend', () => {
            clearTimeout(this._longPressTimer);
            this._longPressTimer = null;
            // 同手牌长按：弹窗存在期间不随松手关闭，点击遮罩才关闭
            if (!this._longPressTriggered) {
                this._hideHeroDetailPopup();
            }
        }, { passive: true });
    }

    /* ========== 卡牌放大弹窗 ========== */
    _showCardZoomPopup(cardEl) {
        this._hideCardZoomPopup();

        const clone = cardEl.cloneNode(true);
        clone.className = 'card-zoom-popup';
        clone.removeAttribute('id');
        clone.removeAttribute('onclick');

        const overlay = document.createElement('div');
        overlay.className = 'card-zoom-overlay';
        overlay.addEventListener('touchstart', (e) => {
            e.preventDefault();
            this._hideCardZoomPopup();
        }, { passive: false });

        document.body.appendChild(overlay);
        document.body.appendChild(clone);

        requestAnimationFrame(() => {
            overlay.classList.add('visible');
            clone.classList.add('visible');
        });

        this._cardZoomPopup = clone;
        this._cardZoomOverlay = overlay;
    }

    _hideCardZoomPopup() {
        if (this._cardZoomPopup) {
            this._cardZoomPopup.classList.remove('visible');
            this._cardZoomOverlay.classList.remove('visible');
            setTimeout(() => {
                this._cardZoomPopup?.remove();
                this._cardZoomOverlay?.remove();
                this._cardZoomPopup = null;
                this._cardZoomOverlay = null;
            }, 300);
        }
    }

    /* ========== 武将详情弹窗 ========== */
    _showHeroDetailPopup(cardEl) {
        this._hideHeroDetailPopup();

        const nameEl = cardEl.querySelector('.hero-name-optimized');
        const avatarEl = cardEl.querySelector('.hero-avatar-optimized');
        const skillsEl = cardEl.querySelector('.hero-skills-optimized');
        const descEl = cardEl.querySelector('.hero-description');

        const overlay = document.createElement('div');
        overlay.className = 'hero-detail-overlay';

        const popup = document.createElement('div');
        popup.className = 'hero-detail-popup';

        if (nameEl) {
            const title = document.createElement('div');
            title.style.cssText = 'font-size:24px;color:#ffd700;font-weight:bold;text-align:center;margin-bottom:12px;';
            title.textContent = nameEl.textContent;
            popup.appendChild(title);
        }

        if (avatarEl) {
            const avatarClone = avatarEl.cloneNode(true);
            avatarClone.style.cssText = 'width:80px;height:80px;margin:0 auto 16px;font-size:36px;';
            popup.appendChild(avatarClone);
        }

        if (skillsEl) {
            const skillsClone = skillsEl.cloneNode(true);
            popup.appendChild(skillsClone);
        }

        if (descEl) {
            const desc = document.createElement('div');
            desc.style.cssText = 'margin-top:12px;font-size:13px;color:#aaa;line-height:1.6;';
            desc.textContent = descEl.textContent;
            popup.appendChild(desc);
        }

        overlay.appendChild(popup);
        overlay.addEventListener('touchstart', (e) => {
            e.preventDefault();
            this._hideHeroDetailPopup();
        }, { passive: false });

        document.body.appendChild(overlay);

        requestAnimationFrame(() => {
            overlay.classList.add('visible');
            popup.classList.add('visible');
        });

        this._heroDetailOverlay = overlay;
    }

    _hideHeroDetailPopup() {
        if (this._heroDetailOverlay) {
            this._heroDetailOverlay.classList.remove('visible');
            setTimeout(() => {
                this._heroDetailOverlay?.remove();
                this._heroDetailOverlay = null;
            }, 350);
        }
    }

    /* ========== 禁用触屏设备 hover 效果 ========== */
    _disableHoverOnTouch() {
        const style = document.createElement('style');
        style.id = 'touch-hover-disable';
        style.textContent = `
            @media (hover: none), (pointer: coarse) {
                .hand-card:hover,
                .response-card-option:hover,
                .hero-card-optimized:hover,
                .player-panel:hover,
                .action-btn:hover,
                .skill-btn:hover,
                .pile-area:hover {
                    transform: none !important;
                    box-shadow: none !important;
                    border-color: inherit !important;
                }
                .hand-card:hover .card-suit,
                .hand-card:hover .card-rank {
                    transform: none !important;
                }
            }
        `;
        document.head.appendChild(style);
    }

    /* ========== Viewport Meta 修复 ========== */
    _addViewportMetaFix() {
        // 仅在 meta 缺失时补建：HTML 已声明的 viewport（含 viewport-fit=cover、maximum-scale=5.0）
        // 不得强制覆盖——覆盖会丢失刘海屏/手势区适配（viewport-fit=cover），违反项目移动端适配规则
        const meta = document.querySelector('meta[name="viewport"]');
        if (!meta) {
            const m = document.createElement('meta');
            m.name = 'viewport';
            m.setAttribute('content',
                'width=device-width, initial-scale=1.0, maximum-scale=3.0, user-scalable=yes, viewport-fit=cover'
            );
            document.head.appendChild(m);
        }
    }

    destroy() {
        clearTimeout(this._longPressTimer);
        this._hideCardZoomPopup();
        this._hideHeroDetailPopup();
        const style = document.getElementById('touch-hover-disable');
        if (style) style.remove();
    }
}

window.TouchEnhancer = TouchEnhancer;
