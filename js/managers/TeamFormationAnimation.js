/**
 * 2V2 组队 / 分队动画（独立模块，2026-12-09）
 *
 * 背景：
 *   旧的分队动画只有几条细线和「蓝队/红队」小标签，玩家很难一眼看清
 *   “谁和谁是队友”。本模块用电影化演出重建组队画面：
 *     暗场压光 → 蓝红阵营光翼 → 四名武将头像从各自面板飞入左右队伍 →
 *     队友羁绊线点亮 → 中央 VS 冲击波 → 整体淡出。
 *   同时把真实玩家面板用队伍色高亮框环住，确保“面板 → 队伍”的对应关系直观。
 *
 * 与公共动画链路的关系：
 *   样式全部使用 tf- 前缀（css/team-formation.css），不修改
 *   SkillAnimationManager 中技能/卡牌动画的任何逻辑；仅在 Game.playTeamFormationAnimation
 *   中优先委托本模块，旧实现保留为兜底。
 *
 * 时长：
 *   所有计时都乘 AnimationSpeed.scale（联机快进约 0.35）。
 *   动画只有加速、没有跳过入口（overlay pointer-events: none）。
 */

class TeamFormationAnimation {
    constructor(game) {
        this.game = game || (typeof window !== 'undefined' ? window.game : null);
        this.root = null;
        this._members = [];
        this._timers = [];
        this._pendingResolve = null;
        // 强制横屏（body 旋转 90deg）时，动画必须挂进 body 与牌桌共用坐标系，
        // 否则画面朝向与牌桌不一致（手机上看像从横向滑入）。
        this._hostRotated = false;
        this._viewToLocal = null;
        this._rootOrigin = null;
    }

    // ------------------------------------------------------------------ 公共入口

    /**
     * 播放组队/分队动画
     * @param {Object|Array} teams - { blue: [playerId|Player], red: [...] }、
     *                               或 this.players 这样的 Player 数组（按 player.team 分组）
     * @returns {Promise<boolean>} 动画播完 resolve(true)；队伍数据不足时立即 resolve(false)
     */
    play(teams) {
        const grouped = this._resolveTeams(teams);
        if (!grouped.blue.length || !grouped.red.length) return Promise.resolve(false);

        this._reset();

        return new Promise((resolve) => {
            this._pendingResolve = resolve;
            const root = document.createElement('div');
            root.className = 'tf-overlay';
            root.style.setProperty('--tf-scale', String(this._speed()));
            this.root = root;

            const host = this._resolveHost();
            this._hostRotated = host.rotated;
            this._viewToLocal = host.inverse;
            this._rootOrigin = null;
            host.host.appendChild(root);

            this._buildScene(root, grouped);
            // 强制布局，确保后续 getBoundingClientRect 拿到最终队伍卡位置
            void root.offsetWidth;

            this._members.forEach((member, index) => this._addPanelFrame(member, index));
            this._addTeamPanelLinks('blue');
            this._addTeamPanelLinks('red');
            this._members.forEach((member, index) => {
                this._schedule(() => this._flyMember(member), 780 + index * 130);
            });

            root.classList.add('tf-active');

            // 基础总时长 3.5s（会按 --tf-scale 缩放），留足最后一帧观感
            this._schedule(() => {
                root.classList.add('tf-leaving');
                this._schedule(() => {
                    this._dispose(root);
                    resolve(true);
                }, 580);
            }, 3500);
        });
    }

    // ------------------------------------------------------------------ 工具

    _speed() {
        if (typeof AnimationSpeed !== 'undefined' &&
            typeof AnimationSpeed.scale === 'number' && AnimationSpeed.scale > 0) {
            return AnimationSpeed.scale;
        }
        return 1;
    }

    _t(ms) {
        return Math.max(40, Math.round(ms * this._speed()));
    }

    _schedule(fn, delayMs) {
        const id = setTimeout(fn, this._t(delayMs));
        this._timers.push(id);
        return id;
    }

    _reset() {
        this._timers.forEach(clearTimeout);
        this._timers = [];
        if (this.root && this.root.parentNode) this.root.parentNode.removeChild(this.root);
        this.root = null;
        this._members = [];
        this._hostRotated = false;
        this._viewToLocal = null;
        this._rootOrigin = null;
        // 若上一次动画尚未结束就被新动画接管，先释放其 Promise，避免动作队列等不到结果
        if (this._pendingResolve) {
            const resolve = this._pendingResolve;
            this._pendingResolve = null;
            resolve(false);
        }
    }

    _dispose(root) {
        this._timers.forEach(clearTimeout);
        this._timers = [];
        if (root && root.parentNode) root.parentNode.removeChild(root);
        if (this.root === root) {
            this.root = null;
            this._hostRotated = false;
            this._viewToLocal = null;
            this._rootOrigin = null;
        }
        if (this._pendingResolve) {
            this._pendingResolve = null;
        }
    }

    _el(tag, className) {
        const el = document.createElement(tag);
        if (className) el.className = className;
        return el;
    }

    _getTeamConfig(team) {
        const fallback = team === 'blue'
            ? { name: '蓝队', icon: '盾', primary: '#3498db', secondary: '#2980b9', accent: '#5dade2' }
            : { name: '红队', icon: '剑', primary: '#e74c3c', secondary: '#c0392b', accent: '#ec7063' };
        if (typeof UIStyleConfig !== 'undefined' && UIStyleConfig.TEAM &&
            UIStyleConfig.TEAM.colors && UIStyleConfig.TEAM.colors[team]) {
            return Object.assign({}, fallback, UIStyleConfig.TEAM.colors[team]);
        }
        return fallback;
    }

    _hexToRgba(hex, alpha) {
        const value = String(hex || '').replace('#', '');
        const full = value.length === 3
            ? value.split('').map(ch => ch + ch).join('')
            : value;
        const num = parseInt(full, 16);
        if (Number.isNaN(num)) return `rgba(255, 255, 255, ${alpha})`;
        const r = (num >> 16) & 255;
        const g = (num >> 8) & 255;
        const b = num & 255;
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

    _applyTeamVars(el, team) {
        const cfg = this._getTeamConfig(team);
        el.style.setProperty('--tf-primary', cfg.primary || '#3498db');
        el.style.setProperty('--tf-secondary', cfg.secondary || '#2980b9');
        el.style.setProperty('--tf-accent', cfg.accent || '#5dade2');
        el.style.setProperty('--tf-tint', this._hexToRgba(cfg.primary, 0.24));
        el.style.setProperty('--tf-tint-soft', this._hexToRgba(cfg.primary, 0.08));
        el.style.setProperty('--tf-glow', this._hexToRgba(cfg.primary, 0.7));
    }

    _resolveTeams(teams) {
        const allPlayers = (this.game && Array.isArray(this.game.players))
            ? this.game.players.filter(Boolean)
            : [];
        const byId = new Map(allPlayers.map(p => [String(p.id), p]));

        if (Array.isArray(teams)) {
            return {
                blue: teams.filter(p => p && p.team === 'blue'),
                red: teams.filter(p => p && p.team === 'red')
            };
        }

        const pick = (list) => (Array.isArray(list) ? list : [])
            .map(item => {
                if (item && typeof item === 'object') {
                    return byId.get(String(item.id)) || item;
                }
                return byId.get(String(item)) || null;
            })
            .filter(Boolean);

        return {
            blue: pick(teams && teams.blue),
            red: pick(teams && teams.red)
        };
    }

    _findPanel(playerId) {
        const panels = document.querySelectorAll('.player-panel[data-player-id]');
        for (const panel of panels) {
            if (panel.dataset.playerId === String(playerId)) return panel;
        }
        return null;
    }

    /**
     * 选择动画挂载点。
     *
     * 桌面/物理横屏：挂 FxLayer（视觉坐标层，与 getBoundingClientRect 一致）。
     * 手机强制横屏：body 被 rotate(90deg)，FxLayer 在 body 外不随之旋转，
     * 动画会与牌桌差 90°。此时改挂 body，并用 body 变换矩阵的逆把面板的
     * 视觉坐标换算回 body 本地坐标，动画朝向即与牌桌完全一致。
     */
    _resolveHost() {
        const visualLayer = (typeof FxLayer !== 'undefined' && FxLayer.get)
            ? FxLayer.get()
            : document.body;
        const docEl = document.documentElement;
        if (docEl && docEl.classList.contains('force-landscape') &&
            typeof DOMMatrixReadOnly !== 'undefined' && typeof DOMPoint !== 'undefined') {
            try {
                const transform = window.getComputedStyle(document.body).transform;
                if (transform && transform !== 'none') {
                    return {
                        host: document.body,
                        rotated: true,
                        inverse: new DOMMatrixReadOnly(transform).inverse()
                    };
                }
            } catch (e) {
                // 矩阵解析失败时回退到视觉层，避免动画整体不显示
            }
        }
        return { host: visualLayer, rotated: false, inverse: null };
    }

    /** 视觉坐标（clientX/clientY）→ 动画容器本地坐标 */
    _viewPoint(clientX, clientY) {
        if (this._hostRotated && this._viewToLocal) {
            const point = this._viewToLocal.transformPoint(new DOMPoint(clientX, clientY));
            return { x: point.x, y: point.y };
        }
        if (!this._rootOrigin) {
            const rect = this.root.getBoundingClientRect();
            this._rootOrigin = { x: rect.left, y: rect.top };
        }
        return { x: clientX - this._rootOrigin.x, y: clientY - this._rootOrigin.y };
    }

    /** 元素在动画容器本地坐标系中的矩形（旋转态下取四角映射后的包围盒） */
    _localRect(el) {
        const rect = el.getBoundingClientRect();
        if (this._hostRotated && this._viewToLocal) {
            const a = this._viewPoint(rect.left, rect.top);
            const b = this._viewPoint(rect.right, rect.bottom);
            return {
                left: Math.min(a.x, b.x),
                top: Math.min(a.y, b.y),
                width: Math.abs(b.x - a.x),
                height: Math.abs(b.y - a.y)
            };
        }
        const origin = this._viewPoint(rect.left, rect.top);
        return { left: origin.x, top: origin.y, width: rect.width, height: rect.height };
    }

    _getPortrait(panel, player) {
        const avatarEl = panel
            ? panel.querySelector('.hero-avatar, .dual-hero-avatar.primary')
            : null;
        if (avatarEl) {
            const bg = avatarEl.style.backgroundImage || window.getComputedStyle(avatarEl).backgroundImage;
            const match = bg && bg.match(/url\((['"]?)(.*?)\1\)/);
            if (match && match[2]) return match[2];
        }
        let avatar = null;
        if (player) {
            if (player.hero && player.hero.avatar) avatar = player.hero.avatar;
            if (!avatar && player.heroes && player.heroes.length) {
                const slot = player.heroes.find(h => h && h.data && h.data.avatar);
                if (slot) avatar = slot.data.avatar;
            }
        }
        if (!avatar) avatar = 'images/heroes/wujiangbeimian.jpg';
        if (this.game && typeof this.game._normalizePath === 'function') {
            return this.game._normalizePath(avatar);
        }
        return avatar;
    }

    // ------------------------------------------------------------------ 场景构建

    _buildScene(root, grouped) {
        const backdrop = this._el('div', 'tf-backdrop');
        const wingBlue = this._el('div', 'tf-wing tf-wing-blue');
        const wingRed = this._el('div', 'tf-wing tf-wing-red');
        const grid = this._el('div', 'tf-grid');
        const sparks = this._el('div', 'tf-sparks');
        const scan = this._el('div', 'tf-scan');

        root.appendChild(backdrop);
        root.appendChild(wingBlue);
        root.appendChild(wingRed);
        root.appendChild(grid);
        root.appendChild(sparks);
        root.appendChild(scan);

        this._buildSparks(sparks);

        const stage = this._el('div', 'tf-stage');

        const kicker = this._el('div', 'tf-kicker');
        kicker.appendChild(this._el('span', 'tf-kicker-line'));
        const kickerText = this._el('span', '');
        kickerText.textContent = '2V2 · 阵营集结';
        kicker.appendChild(kickerText);
        kicker.appendChild(this._el('span', 'tf-kicker-line'));
        stage.appendChild(kicker);

        const row = this._el('div', 'tf-row');

        const blueSection = this._createTeamSection('blue', grouped.blue);
        const vsWrap = this._createVs();
        const redSection = this._createTeamSection('red', grouped.red);

        row.appendChild(blueSection);
        row.appendChild(vsWrap);
        row.appendChild(redSection);
        stage.appendChild(row);

        const footer = this._el('div', 'tf-footer');
        footer.textContent = '同队同心 · 荣辱与共';
        stage.appendChild(footer);

        root.appendChild(stage);
    }

    _buildSparks(wrap) {
        const count = 18;
        for (let i = 0; i < count; i++) {
            const spark = this._el('span', 'tf-spark');
            const size = 2 + Math.random() * 3;
            spark.style.left = `${(Math.random() * 100).toFixed(2)}%`;
            spark.style.top = `${(Math.random() * 100).toFixed(2)}%`;
            spark.style.width = `${size.toFixed(1)}px`;
            spark.style.height = `${size.toFixed(1)}px`;
            spark.style.animationDelay = `${this._t(Math.random() * 1400)}ms`;
            spark.style.animationDuration = `${this._t(1500 + Math.random() * 1500)}ms`;
            wrap.appendChild(spark);
        }
    }

    _createVs() {
        const wrap = this._el('div', 'tf-vs-wrap');
        wrap.innerHTML = [
            '<span class="tf-vs-ring"></span>',
            '<span class="tf-vs-burst"></span>',
            '<div class="tf-vs">VS</div>',
            '<div class="tf-vs-label">阵营对抗</div>'
        ].join('');
        return wrap;
    }

    _createTeamSection(team, players) {
        const cfg = this._getTeamConfig(team);
        const section = this._el('section', `tf-team tf-team-${team}`);
        this._applyTeamVars(section, team);
        section.style.setProperty('--tf-icon', `"${String(cfg.icon || '').replace(/"/g, '')}"`);

        const head = this._el('div', 'tf-team-head');
        const emblem = this._el('div', 'tf-emblem');
        const emblemText = this._el('span', '');
        emblemText.textContent = cfg.icon || (team === 'blue' ? '盾' : '剑');
        emblem.appendChild(emblemText);

        const title = this._el('div', 'tf-team-title');
        const name = this._el('div', 'tf-team-name');
        name.textContent = cfg.name || (team === 'blue' ? '蓝队' : '红队');
        const en = this._el('div', 'tf-team-en');
        en.textContent = `${team.toUpperCase()} TEAM`;
        title.appendChild(name);
        title.appendChild(en);

        head.appendChild(emblem);
        head.appendChild(title);
        section.appendChild(head);

        const membersWrap = this._el('div', 'tf-members');
        players.forEach((player) => {
            const member = this._createMember(player, team);
            membersWrap.appendChild(member.el);
            this._members.push(member);
        });

        const bond = this._el('div', 'tf-bond');
        const bondLine = this._el('span', 'tf-bond-line');
        const bondLabel = this._el('span', 'tf-bond-label');
        bondLabel.textContent = '队友';
        bond.appendChild(bondLine);
        bond.appendChild(bondLabel);
        membersWrap.appendChild(bond);

        section.appendChild(membersWrap);

        const motto = this._el('div', 'tf-team-motto');
        motto.textContent = team === 'blue' ? '同心协力 · 共御外敌' : '并肩而战 · 一往无前';
        section.appendChild(motto);

        return section;
    }

    _createMember(player, team) {
        const panel = this._findPanel(player.id);
        const portrait = this._getPortrait(panel, player);

        let displayName = (player.customName || player.name || '玩家');
        if (panel) {
            const info = panel.querySelector('.player-info');
            if (info && info.getAttribute('data-player-name')) {
                displayName = info.getAttribute('data-player-name');
            }
        }

        let heroName = (player.hero && player.hero.name) || '武将';
        if (panel) {
            const heroNameEl = panel.querySelector('.hero-name');
            if (heroNameEl && heroNameEl.textContent.trim()) {
                heroName = heroNameEl.textContent.trim();
            }
        }
        // 暗双将未亮将时面板显示「?」，此时不要把真实武将名泄露给对手
        if (heroName === displayName || heroName === '玩家') {
            heroName = '待亮将';
        }

        const el = this._el('div', 'tf-member');
        el.dataset.playerId = String(player.id);
        el.dataset.team = team;

        const portraitEl = this._el('div', 'tf-member-portrait');
        portraitEl.style.backgroundImage = `url("${portrait}")`;

        const nameEl = this._el('div', 'tf-member-name');
        nameEl.textContent = displayName;

        const heroEl = this._el('div', 'tf-member-hero');
        heroEl.textContent = heroName;

        const checkEl = this._el('span', 'tf-check');
        checkEl.textContent = '✓';

        el.appendChild(portraitEl);
        el.appendChild(nameEl);
        el.appendChild(heroEl);
        el.appendChild(checkEl);

        return { el, panel, player, team };
    }

    // ------------------------------------------------------------------ 真实面板高亮

    _addPanelFrame(member, index) {
        if (!this.root || !member.panel) return;
        const rect = this._localRect(member.panel);
        if (!rect.width || !rect.height) return;

        const frame = this._el('div', `tf-panel-frame tf-panel-${member.team}`);
        this._applyTeamVars(frame, member.team);
        frame.style.left = `${rect.left - 6}px`;
        frame.style.top = `${rect.top - 6}px`;
        frame.style.width = `${rect.width + 12}px`;
        frame.style.height = `${rect.height + 12}px`;

        const tag = this._el('span', 'tf-frame-tag');
        const cfg = this._getTeamConfig(member.team);
        tag.textContent = `${cfg.icon || ''} ${cfg.name || ''}`.trim();
        frame.appendChild(tag);

        this.root.appendChild(frame);

        frame.animate([
            { opacity: 0, transform: 'scale(1.12)' },
            { opacity: 1, transform: 'scale(1)', offset: 0.34 },
            { opacity: 0.74, transform: 'scale(1)', offset: 0.72 },
            { opacity: 1, transform: 'scale(1)' }
        ], {
            duration: this._t(1500),
            delay: this._t(280 + index * 110),
            easing: 'ease-out',
            fill: 'both'
        });
    }

    // ------------------------------------------------------------------ 同队面板连线

    /**
     * 在两名队友的真实面板之间画一条同队能量线，强化“谁和谁是一队”的直观关系
     */
    _addTeamPanelLinks(team) {
        if (!this.root) return;
        const sameTeam = this._members.filter(m => m.team === team && m.panel);
        if (sameTeam.length < 2) return;

        const first = this._localRect(sameTeam[0].panel);
        const second = this._localRect(sameTeam[1].panel);
        if (!first.width || !second.width) return;

        const x1 = first.left + first.width / 2;
        const y1 = first.top + first.height / 2;
        const x2 = second.left + second.width / 2;
        const y2 = second.top + second.height / 2;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const length = Math.sqrt(dx * dx + dy * dy);
        const angle = Math.atan2(dy, dx) * 180 / Math.PI;
        if (!length) return;

        const link = this._el('div', `tf-panel-link tf-panel-link-${team}`);
        this._applyTeamVars(link, team);
        link.style.left = `${x1}px`;
        link.style.top = `${y1}px`;
        link.style.width = `${length}px`;

        const label = this._el('span', 'tf-panel-link-label');
        label.textContent = '同队';
        label.style.transform = `translate(-50%, -50%) rotate(${-angle}deg)`;
        link.appendChild(label);

        this.root.appendChild(link);

        link.animate([
            { transform: `rotate(${angle}deg) scaleX(0)`, opacity: 0 },
            { opacity: 1, offset: 0.18 },
            { transform: `rotate(${angle}deg) scaleX(1)`, opacity: 1 }
        ], {
            duration: this._t(620),
            delay: this._t(960 + (team === 'red' ? 140 : 0)),
            easing: 'cubic-bezier(0.2, 0.8, 0.25, 1)',
            fill: 'both'
        });
    }

    // ------------------------------------------------------------------ 头像飞入队伍

    _flyMember(member) {
        const el = member.el;
        if (!el || !el.isConnected) return;

        const endRect = this._localRect(el);
        const panel = member.panel;
        if (!panel || !endRect.width) {
            el.style.opacity = '1';
            el.classList.add('tf-landed');
            return;
        }

        const avatarEl = panel.querySelector('.hero-avatar, .dual-hero-avatar.primary');
        const startRect = this._localRect(avatarEl || panel);
        if (!startRect.width) {
            el.style.opacity = '1';
            el.classList.add('tf-landed');
            return;
        }

        const dx = (startRect.left + startRect.width / 2) - (endRect.left + endRect.width / 2);
        const dy = (startRect.top + startRect.height / 2) - (endRect.top + endRect.height / 2);
        const scale = Math.max(0.34, Math.min(0.82, startRect.width / Math.max(endRect.width, 1)));

        const animation = el.animate([
            {
                transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
                opacity: 0,
                filter: 'blur(4px) brightness(1.8)'
            },
            {
                opacity: 1,
                filter: 'blur(0px) brightness(1.35)',
                offset: 0.22
            },
            {
                transform: `translate(${dx * 0.22}px, ${dy * 0.22}px) scale(${1 + (1 - scale) * 0.5})`,
                opacity: 1,
                filter: 'brightness(1.18)',
                offset: 0.72
            },
            {
                transform: 'translate(0px, 0px) scale(1.07)',
                opacity: 1,
                filter: 'brightness(1)',
                offset: 0.9
            },
            {
                transform: 'translate(0px, 0px) scale(1)',
                opacity: 1,
                filter: 'brightness(1)'
            }
        ], {
            duration: this._t(720),
            easing: 'cubic-bezier(0.18, 0.86, 0.25, 1)',
            fill: 'forwards'
        });

        const land = () => el.classList.add('tf-landed');
        if (animation && typeof animation.finished !== 'undefined') {
            animation.finished.then(land).catch(() => {});
        }
        // 兜底：部分浏览器 WAAPI finished 不稳定，用定时器保证落位反馈
        this._schedule(land, 760);
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { TeamFormationAnimation };
}
