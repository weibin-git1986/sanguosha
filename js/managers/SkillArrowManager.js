// 技能箭头动画管理器
// 统一管理所有指向性技能的箭头动画显示

class SkillArrowManager {
    constructor(game) {
        this.game = game;
        this.arrowContainer = null;
        this.activeArrows = new Map();
        this.arrowIdCounter = 0;
        
        // 箭头配置
        this.config = {
            // 箭头样式
            strokeColor: '#e74c3c',
            strokeWidth: 4,
            strokeDasharray: '10,5',
            opacity: 0.9,
            
            // 动画配置
            drawDuration: 500,
            fadeOutDuration: 300,
            holdDuration: 1500,
            
            // 箭头标记大小
            markerSize: 10,
            
            // 高性能模式
            highPerformanceMode: true
        };
        
        // 需要显示箭头的技能列表（基于targetType和实际逻辑）
        this.targetedSkills = {
            // 主动技 - 指向敌人
            'jijiang': { targetCount: 1, targetType: 'enemy' },      // 激将
            'fanjian': { targetCount: 1, targetType: 'enemy' },      // 反间
            'lijian': { targetCount: 2, targetType: 'enemy' },       // 离间（需要2个男性目标）
            'tuxi': { targetCount: 'multi', targetType: 'enemy' },   // 突袭（1-2个目标）
            'kurou': { targetCount: 0, targetType: 'self' },         // 苦肉（对自己）
            'guose': { targetCount: 1, targetType: 'enemy' },        // 国色
            'qingnang': { targetCount: 1, targetType: 'ally' },      // 青囊
            'leiji': { targetCount: 1, targetType: 'enemy' },        // 雷击
            'jieyin': { targetCount: 1, targetType: 'ally' },        // 结姻
            'dingpin': { targetCount: 1, targetType: 'ally' },       // 定品
            'tianyi': { targetCount: 1, targetType: 'enemy' },       // 天义
            'mieji': { targetCount: 1, targetType: 'enemy' },        // 灭计
            'juece': { targetCount: 1, targetType: 'enemy' },        // 绝策
            
            // 被动技触发时显示
            'fankui': { targetCount: 1, targetType: 'enemy' },       // 反馈
            'ganglie': { targetCount: 1, targetType: 'enemy' },      // 刚烈
            'mengjin': { targetCount: 1, targetType: 'enemy' },      // 猛进
        };
        
        this.init();
    }
    
    init() {
        this.createArrowContainer();
    }
    
    createArrowContainer() {
        // 检查是否已存在
        let container = document.getElementById('skill-arrow-container');
        if (container) {
            container.remove();
        }
        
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
        document.body.appendChild(this.arrowContainer);
    }
    
    /**
     * 显示技能指向箭头
     * @param {Player} source - 技能发动者
     * @param {Array<Player>|Player} targets - 目标（单个或数组）
     * @param {Object} options - 配置选项
     */
    async showSkillArrow(source, targets, options = {}) {
        const config = { ...this.config, ...options };
        
        // 标准化目标为数组
        const targetArray = Array.isArray(targets) ? targets : [targets];
        if (targetArray.length === 0) return;
        
        const arrowId = `skill-arrow-${++this.arrowIdCounter}`;
        
        // 创建箭头组
        const arrowGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        arrowGroup.setAttribute('id', arrowId);
        arrowGroup.setAttribute('class', 'skill-arrow-group');
        
        // 创建defs（箭头标记）
        const defs = this.createArrowMarker(arrowId, config);
        arrowGroup.appendChild(defs);
        
        // 获取源位置
        const sourcePos = this.getPlayerCenter(source);
        if (!sourcePos) return;
        
        // 为每个目标创建箭头
        const arrowLines = [];
        targetArray.forEach((target, index) => {
            const targetPos = this.getPlayerCenter(target);
            if (!targetPos) return;
            
            const line = this.createArrowLine(
                sourcePos.x, sourcePos.y,
                targetPos.x, targetPos.y,
                `${arrowId}-marker`,
                config,
                index
            );
            arrowGroup.appendChild(line);
            arrowLines.push(line);
        });
        
        this.arrowContainer.appendChild(arrowGroup);
        this.activeArrows.set(arrowId, { group: arrowGroup, lines: arrowLines });
        
        // 播放绘制动画
        await this.animateArrowDraw(arrowLines, config);
        
        // 保持显示
        await this.delay(config.holdDuration);
        
        // 淡出并清理
        await this.fadeOutAndRemove(arrowId, config);
        
        return arrowId;
    }
    
    /**
     * 创建箭头标记
     */
    createArrowMarker(arrowId, config) {
        const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        
        const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
        marker.setAttribute('id', `${arrowId}-marker`);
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
        line.style.filter = 'drop-shadow(0 0 3px rgba(231, 76, 60, 0.6))';
        
        // 计算线条长度用于动画
        const length = Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
        line.dataset.length = length;
        
        return line;
    }
    
    /**
     * 箭头绘制动画
     */
    async animateArrowDraw(lines, config) {
        lines.forEach((line, index) => {
            const length = parseFloat(line.dataset.length);
            line.style.strokeDasharray = length;
            line.style.strokeDashoffset = length;
            
            // 错开多箭头的动画时间
            setTimeout(() => {
                line.style.transition = `stroke-dashoffset ${config.drawDuration}ms ease-out`;
                line.style.strokeDashoffset = '0';
            }, index * 100);
        });
        
        await this.delay(config.drawDuration + lines.length * 100);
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
        
        const rect = element.getBoundingClientRect();
        return {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2
        };
    }
    
    /**
     * 检查技能是否需要显示箭头
     */
    isTargetedSkill(skillName) {
        const skillId = this.getSkillId(skillName);
        return this.targetedSkills.hasOwnProperty(skillId);
    }
    
    /**
     * 获取技能目标配置
     */
    getSkillTargetConfig(skillName) {
        const skillId = this.getSkillId(skillName);
        return this.targetedSkills[skillId] || null;
    }
    
    /**
     * 技能名称转ID
     */
    getSkillId(skillName) {
        const nameToId = {
            '仁德': 'rende', '激将': 'jijiang', '武圣': 'wusheng', '咆哮': 'paoxiao',
            '龙胆': 'longdan', '奸雄': 'jianxiong', '护驾': 'hujia', '反馈': 'fankui',
            '鬼才': 'guicai', '制衡': 'zhiheng', '救援': 'jiuyuan', '英姿': 'yingzi',
            '反间': 'fanjian', '无双': 'wushuang', '离间': 'lijian', '闭月': 'biyue',
            '观星': 'guanxing', '空城': 'kongcheng', '集智': 'jizhi', '奇才': 'qicai',
            '马术': 'mashu', '铁骑': 'tieji', '裸衣': 'luoyi', '天妒': 'tiandu',
            '遗计': 'yiji', '刚烈': 'ganglie', '突袭': 'tuxi', '谦逊': 'qianxun',
            '连营': 'lianying', '奇袭': 'qixi', '苦肉': 'kurou', '国色': 'guose',
            '流离': 'liuli', '青囊': 'qingnang', '急救': 'jijiu', '雷击': 'leiji',
            '鬼道': 'guidao', '黄天': 'huangtian', '乱击': 'luanji', '悲歌': 'beige',
            '断肠': 'duanchang', '行殇': 'hangshang', '放逐': 'fangzhu', '颂威': 'songwei',
            '落英': 'luoying', '酒诗': 'jiushi', '天义': 'tianyi',
            '枭姬': 'xiaoji', '结姻': 'jieyin', '潜袭': 'qianxi',
            '精策': 'jingce', '定品': 'dingpin', '法恩': 'faen',
            '连环': 'lianhuan', '涅槃': 'niepan', '完杀': 'wansha',
            '乱武': 'luanwu', '帷幕': 'weimu', '猛进': 'mengjin',
            '绝策': 'juece', '灭计': 'mieji', '焚城': 'fencheng'
        };
        return nameToId[skillName] || skillName.toLowerCase();
    }
    
    /**
     * 便捷方法：播放技能箭头动画（立即显示，不等待）
     */
    playSkillArrow(skillName, source, targets) {
        if (!this.isTargetedSkill(skillName)) return;

        const config = this.targetedSkills[this.getSkillId(skillName)];

        // 根据技能类型调整箭头样式
        const options = {};
        if (config.targetType === 'ally') {
            options.strokeColor = '#27ae60'; // 绿色表示友方
        } else if (config.targetType === 'self') {
            options.strokeColor = '#3498db'; // 蓝色表示自己
        }

        // 立即开始显示，不等待完成
        this.showSkillArrow(source, targets, options).catch(error => {
            console.error('Skill arrow animation error:', error);
        });
    }
    
    /**
     * 清除所有箭头
     */
    clearAllArrows() {
        this.activeArrows.forEach((data, arrowId) => {
            if (data.group.parentNode) {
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
     * 延迟工具方法
     */
    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SkillArrowManager };
}
