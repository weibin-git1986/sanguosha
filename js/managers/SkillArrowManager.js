// 技能箭头动画管理器
// 统一管理所有指向性技能/卡牌的箭头动画显示
// 设计原则：
//   1. 不硬编码技能名白名单 —— 基于 targets 自动显示箭头
//   2. 阵营颜色由 source/target 关系自动判断（敌红/友绿/己蓝）
//   3. 多目标时差延时 —— 每个目标箭头按顺序出现，让人一眼看出先后
//   4. 统一入口 —— 所有箭头动画通过 playSkillArrow / showSkillArrow 调用

class SkillArrowManager {
    constructor(game) {
        this.game = game;
        this.arrowContainer = null;
        this.activeArrows = new Map();
        this.arrowIdCounter = 0;

        // 箭头默认配置
        this.config = {
            strokeColor: '#e74c3c',      // 默认红色（敌人）
            strokeWidth: 4,
            strokeDasharray: '10,5',
            opacity: 0.9,

            drawDuration: 500,           // 单条箭头绘制时长
            fadeOutDuration: 300,        // 淡出时长
            holdDuration: 1500,          // 全部绘制完成后保持时长
            targetStaggerDelay: 300,     // 多目标时差延时（每个目标间隔）

            markerSize: 10,
            highPerformanceMode: true
        };

        // 阵营颜色配置（不再按技能名硬编码，按 source/target 关系自动判断）
        this.factionColors = {
            enemy: '#e74c3c',   // 红色 - 敌方
            ally: '#27ae60',    // 绿色 - 友方
            self: '#3498db'     // 蓝色 - 自己
        };

        this.init();
    }

    init() {
        this.createArrowContainer();
    }

    createArrowContainer() {
        const existing = document.getElementById('skill-arrow-container');
        if (existing) existing.remove();

        this.arrowContainer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        this.arrowContainer.setAttribute('id', 'skill-arrow-container');
        this.arrowContainer.setAttribute('class', 'skill-arrow-container');
        this.arrowContainer.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            pointer-events: none;
            z-index: 2400;
        `;
        // 挂载到视觉特效层：强制横屏时 body 带 transform，挂 body 内会导致
        // getBoundingClientRect 的视觉坐标与本层坐标系相差一次旋转（见 FxLayer.js）
        FxLayer.get().appendChild(this.arrowContainer);
    }

    /**
     * 显示技能/卡牌指向箭头（异步完整版）
     * @param {Player} source - 发动者
     * @param {Array<Player>|Player} targets - 目标（单个或数组）
     * @param {Object} options - 配置选项
     * @param {string} [options.strokeColor] - 自定义颜色（不传则按阵营自动判断）
     * @param {number} [options.targetStaggerDelay] - 多目标时差延时（ms）
     */
    async showSkillArrow(source, targets, options = {}) {
        const config = { ...this.config, ...options };

        const targetArray = Array.isArray(targets) ? targets : [targets];
        // 过滤无效目标和自己对自己（除非明确要求显示自身箭头）
        const validTargets = targetArray.filter(t => t && t.id !== source.id);
        if (validTargets.length === 0) return;

        const arrowId = `skill-arrow-${++this.arrowIdCounter}`;

        const arrowGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        arrowGroup.setAttribute('id', arrowId);
        arrowGroup.setAttribute('class', 'skill-arrow-group');

        const sourcePos = this.getPlayerCenter(source);
        if (!sourcePos) return;

        // 为每个目标创建箭头（按顺序，带时差延时）
        const arrowLines = [];
        const staggerDelay = config.targetStaggerDelay || this.config.targetStaggerDelay;

        for (let i = 0; i < validTargets.length; i++) {
            const target = validTargets[i];
            const targetPos = this.getPlayerCenter(target);
            if (!targetPos) continue;

            // 按阵营自动判断颜色（未被 options 覆盖时）
            const color = options.strokeColor || this.getFactionColor(source, target);
            const markerId = `${arrowId}-marker-${i}`;

            const defs = this.createArrowMarker(markerId, { ...config, strokeColor: color });
            arrowGroup.appendChild(defs);

            const line = this.createArrowLine(
                sourcePos.x, sourcePos.y,
                targetPos.x, targetPos.y,
                markerId,
                { ...config, strokeColor: color },
                i
            );
            // 初始隐藏，等时差延时后显示
            line.style.opacity = '0';
            arrowGroup.appendChild(line);
            arrowLines.push({ line, color, length: parseFloat(line.dataset.length) });
        }

        this.arrowContainer.appendChild(arrowGroup);
        this.activeArrows.set(arrowId, { group: arrowGroup, lines: arrowLines });

        // 按顺序播放每条箭头的绘制动画（时差延时）
        await this.animateArrowDrawStaggered(arrowLines, config, staggerDelay);

        // 保持显示
        await this.delay(config.holdDuration);

        // 淡出并清理
        await this.fadeOutAndRemove(arrowId, config);

        return arrowId;
    }

    /**
     * 根据阵营关系自动判断箭头颜色
     * @param {Player} source - 发动者
     * @param {Player} target - 目标
     * @returns {string} 颜色值
     */
    getFactionColor(source, target) {
        // 同一人 → 蓝色（理论上已在上层过滤）
        if (source.id === target.id) return this.factionColors.self;

        // 联机模式：基于 localPlayerId 判断敌友
        if (this.game.isOnlineMode && this.game.localPlayerId) {
            const isSourceAlly = this.isAlly(source.id, this.game.localPlayerId);
            const isTargetAlly = this.isAlly(target.id, this.game.localPlayerId);
            // 目标是友方 → 绿色；目标是敌方 → 红色
            return isTargetAlly ? this.factionColors.ally : this.factionColors.enemy;
        }

        // 单机模式：基于身份判断（主公/忠臣一方，反贼一方，内奸独立）
        return this.getFactionColorByIdentity(source, target);
    }

    /**
     * 联机模式阵营判断（基于队伍/身份）
     */
    isAlly(playerId1, playerId2) {
        // 简化判断：同队为友，不同队为敌
        const p1 = this.game.players.find(p => p && p.id === playerId1);
        const p2 = this.game.players.find(p => p && p.id === playerId2);
        if (!p1 || !p2) return false;
        // 基于身份：主公+忠臣 vs 反贼；内奸独立
        const lordAllies = ['lord', 'loyalist'];
        const isP1LordSide = lordAllies.includes(p1.identity);
        const isP2LordSide = lordAllies.includes(p2.identity);
        return isP1LordSide === isP2LordSide;
    }

    /**
     * 单机模式基于身份判断阵营颜色
     */
    getFactionColorByIdentity(source, target) {
        const humanPlayer = this.game.humanPlayer;
        if (!humanPlayer) return this.factionColors.enemy;

        // 以人类玩家视角判断 target 是敌是友
        const lordAllies = ['lord', 'loyalist'];
        const isTargetLordSide = lordAllies.includes(target.identity);
        const isHumanLordSide = lordAllies.includes(humanPlayer.identity);

        // 内奸视角：所有人都是"敌人"（红色）
        if (humanPlayer.identity === 'traitor') {
            return this.factionColors.enemy;
        }

        return isTargetLordSide === isHumanLordSide ? this.factionColors.ally : this.factionColors.enemy;
    }

    /**
     * 创建箭头标记
     */
    createArrowMarker(markerId, config) {
        const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');

        const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
        marker.setAttribute('id', markerId);
        marker.setAttribute('markerWidth', config.markerSize);
        marker.setAttribute('markerHeight', config.markerSize * 0.7);
        marker.setAttribute('refX', config.markerSize - 1);
        marker.setAttribute('refY', config.markerSize * 0.35);
        marker.setAttribute('orient', 'auto');

        const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        polygon.setAttribute('points', `0 0, ${config.markerSize} ${config.markerSize * 0.35}, 0 ${config.markerSize * 0.7}`);
        polygon.setAttribute('fill', config.strokeColor);
        marker.appendChild(polygon);

        defs.appendChild(marker);
        return defs;
    }

    /**
     * 创建箭头线条
     */
    createArrowLine(x1, y1, x2, y2, markerId, config, index) {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', x1);
        line.setAttribute('y1', y1);
        line.setAttribute('x2', x2);
        line.setAttribute('y2', y2);
        line.setAttribute('stroke', config.strokeColor);
        line.setAttribute('stroke-width', config.strokeWidth);
        line.setAttribute('stroke-dasharray', config.strokeDasharray);
        line.setAttribute('opacity', config.opacity);
        line.setAttribute('marker-end', `url(#${markerId})`);
        line.setAttribute('class', 'skill-arrow-line');
        line.style.filter = `drop-shadow(0 0 3px ${this.hexToRgba(config.strokeColor, 0.6)})`;

        const length = Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
        line.dataset.length = length;

        return line;
    }

    /**
     * 多目标时差绘制动画
     * 每个目标的箭头按顺序出现，间隔 staggerDelay ms
     */
    async animateArrowDrawStaggered(arrowLines, config, staggerDelay) {
        const drawPromises = arrowLines.map((item, index) => {
            return new Promise(resolve => {
                setTimeout(() => {
                    const { line, length } = item;
                    // 初始隐藏状态 → 准备绘制
                    line.style.strokeDasharray = length;
                    line.style.strokeDashoffset = length;
                    line.style.opacity = config.opacity;
                    // 触发绘制动画
                    requestAnimationFrame(() => {
                        line.style.transition = `stroke-dashoffset ${config.drawDuration}ms ease-out, opacity ${config.drawDuration}ms ease-out`;
                        line.style.strokeDashoffset = '0';
                    });
                    // 等待这条线绘制完成
                    setTimeout(() => {
                        // 画线动画需要 dasharray=全长（实线生长效果），绘制完成后
                        // 恢复 config.strokeDasharray（默认虚线 '10,5'），否则虚线配置永远不生效
                        line.style.strokeDasharray = config.strokeDasharray;
                        line.style.strokeDashoffset = '0';
                        resolve();
                    }, config.drawDuration);
                }, index * staggerDelay);
            });
        });

        await Promise.all(drawPromises);
    }

    /**
     * 淡出并移除箭头
     */
    async fadeOutAndRemove(arrowId, config) {
        const arrowData = this.activeArrows.get(arrowId);
        if (!arrowData) return;

        const { group } = arrowData;
        group.style.transition = `opacity ${config.fadeOutDuration}ms ease-out`;
        group.style.opacity = '0';

        await this.delay(config.fadeOutDuration);

        if (group.parentNode) {
            group.parentNode.removeChild(group);
        }
        this.activeArrows.delete(arrowId);
    }

    /**
     * 获取玩家中心位置
     */
    getPlayerCenter(player) {
        const element = this.game.getPlayerElement(player);
        if (!element) return null;

        // 锚点优先取头像/头部区域：整个 .player-position 还包含装备区、技能区、对手手牌，
        // 其几何中心明显低于头像视觉中心，会导致箭头"指向屏幕中点偏下"
        const anchor = element.querySelector('.dual-hero-avatar-container')
            || element.querySelector('.hero-avatar')
            || element.querySelector('.player-header')
            || element;

        const rect = anchor.getBoundingClientRect();
        const margin = 8;
        return {
            x: Math.min(Math.max(rect.left + rect.width / 2, margin), window.innerWidth - margin),
            y: Math.min(Math.max(rect.top + rect.height / 2, margin), window.innerHeight - margin)
        };
    }

    /**
     * 便捷方法：播放技能/卡牌箭头动画（立即显示，不等待完成）
     * 不再检查白名单，只要有 targets 就显示
     * @param {string} skillName - 技能/卡牌名称（用于日志，不影响是否显示）
     * @param {Player} source - 发动者
     * @param {Array<Player>|Player} targets - 目标
     * @param {Object} [options] - 额外配置
     */
    playSkillArrow(skillName, source, targets, options = {}) {
        if (!source || !targets) return;

        // 立即开始显示，不等待完成
        this.showSkillArrow(source, targets, options).catch(error => {
            console.error('[SkillArrowManager] 箭头动画错误:', error);
        });
    }

    /**
     * 清除所有箭头
     */
    clearAllArrows() {
        this.activeArrows.forEach((data) => {
            if (data.group && data.group.parentNode) {
                data.group.parentNode.removeChild(data.group);
            }
        });
        this.activeArrows.clear();
    }

    /**
     * 更新配置
     */
    updateConfig(newConfig) {
        this.config = { ...this.config, ...newConfig };
    }

    /**
     * hex 颜色转 rgba
     */
    hexToRgba(hex, alpha) {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

    /**
     * 延迟工具方法
     */
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SkillArrowManager };
}
