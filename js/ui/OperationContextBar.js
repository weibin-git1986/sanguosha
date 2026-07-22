// 操作上下文持久提示条 — 在手牌框上方显示当前操作流程的持久文字提示
//
// 设计原则：
//   1. 责权单一：仅负责显隐与文案渲染，不参与业务逻辑（业务逻辑在 Game 中）
//   2. 不自动消失：与瞬时 showTip 不同，提示一旦显示就持续到调用方主动 hide
//   3. 入口统一：业务方通过 Game.setOperationTip / clearOperationTip 间接调用
//   4. 复用 CSS 变量：定位/颜色全部走 main.css 设计 token，不硬编码
//   5. 联动按钮布局：通过 body class 通知 #action-buttons 上移，避免直接耦合
//
// 与现有 showTip 的边界：
//   - showTip（瞬时）：错误/拒绝类提示（如"不是你的回合"），2s 自动淡出
//   - OperationContextBar（持久）：流程进行中提示（如"请选择目标"），直到流程结束

class OperationContextBar {
    constructor() {
        this._el = null;
        this._textEl = null;
        this._subtextEl = null;
        this._visible = false;
        this._ensureElement();
    }

    /**
     * 确保提示条 DOM 已存在（仅创建一次骨架）
     * 真正的显隐通过 .hidden class 控制，避免反复创建/销毁
     *
     * 注意：插入到 document.body 而非 #game-container 内部，
     * 因为 #game-container 在开始屏幕下 display:none，
     * 而 OperationContextBar 用 position:fixed 独立定位，不受父容器显隐影响。
     */
    _ensureElement() {
        if (this._el) return;
        let bar = document.getElementById('operation-context-bar');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'operation-context-bar';
            bar.className = 'operation-context-bar hidden';
            bar.setAttribute('role', 'status');
            bar.setAttribute('aria-live', 'polite');
            bar.innerHTML = `
                <span class="op-bar-icon"></span>
                <span class="op-bar-text"></span>
                <span class="op-bar-subtext"></span>
            `;
            document.body.appendChild(bar);
        }
        this._el = bar;
        this._iconEl = bar.querySelector('.op-bar-icon');
        this._textEl = bar.querySelector('.op-bar-text');
        this._subtextEl = bar.querySelector('.op-bar-subtext');
    }

    /**
     * 显示持久提示
     * @param {string} text - 主提示文案
     * @param {Object} [options]
     * @param {string} [options.subtext] - 副提示文案（小字）
     * @param {string} [options.icon] - 图标 emoji（保持与项目其它 UI 一致风格）
     * @param {string} [options.tone] - 视觉语调：'info' | 'warn' | 'skill'，对应不同边框色
     */
    show(text, options = {}) {
        this._ensureElement();
        if (!this._el) return;

        if (this._textEl) this._textEl.textContent = text || '';
        if (this._subtextEl) {
            this._subtextEl.textContent = options.subtext || '';
            this._subtextEl.style.display = options.subtext ? '' : 'none';
        }
        if (this._iconEl) {
            this._iconEl.textContent = options.icon || '';
            this._iconEl.style.display = options.icon ? '' : 'none';
        }

        // 视觉语调：通过 class 切换不同边框/文字色
        this._el.classList.remove('tone-info', 'tone-warn', 'tone-skill');
        const tone = options.tone || 'info';
        this._el.classList.add(`tone-${tone}`);

        this._el.classList.remove('hidden');
        this._visible = true;

        // 通知 body 联动 #action-buttons 上移（CSS 选择器消费）
        document.body.classList.add('has-operation-tip');
    }

    /**
     * 隐藏持久提示
     */
    hide() {
        if (!this._el) return;
        this._el.classList.add('hidden');
        this._visible = false;
        document.body.classList.remove('has-operation-tip');
    }

    /**
     * 仅更新文案，不改变显隐状态
     * 用于选目标计数等动态文案更新
     */
    update(text, options = {}) {
        if (!this._visible) {
            this.show(text, options);
            return;
        }
        if (this._textEl) this._textEl.textContent = text || '';
        if (this._subtextEl && options.subtext !== undefined) {
            this._subtextEl.textContent = options.subtext || '';
            this._subtextEl.style.display = options.subtext ? '' : 'none';
        }
    }

    /**
     * 当前是否可见
     */
    isVisible() {
        return this._visible;
    }
}

// 导出到全局
if (typeof window !== 'undefined') {
    window.OperationContextBar = OperationContextBar;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = OperationContextBar;
}
