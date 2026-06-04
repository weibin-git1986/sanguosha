// 技能动画管理器模块
// 负责管理所有技能动画的播放、状态控制和生命周期

class SkillAnimationManager {
    constructor(game) {
        this.game = game;
        this.animationQueue = [];
        this.isPlaying = false;
        this.currentAnimation = null;
        this.animationContainer = null;
        this.targetArrowContainer = null;
        
        // 动画配置
        this.config = {
            // 主动技能动画持续时间
            activeSkillDuration: 2000,
            // 目标箭头动画持续时间
            targetArrowDuration: 1500,
            // 技能名称显示持续时间
            skillNameDisplayDuration: 1500,
            // 动画缓动函数
            easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
            // 是否启用高性能模式
            highPerformanceMode: true
        };
        
        // 动画状态
        this.states = {
            IDLE: 'idle',
            PLAYING: 'playing',
            PAUSED: 'paused',
            COMPLETED: 'completed'
        };
        this.currentState = this.states.IDLE;
        
        // 回调函数存储
        this.callbacks = new Map();
        
        // 最近播放的动画记录（用于去重）
        this.recentAnimations = new Map();
        this.dedupWindow = 500;
        
        this.init();
    }
    
    init() {
        this.createAnimationContainer();
        this.createTargetArrowContainer();
    }
    
    // 创建动画容器
    createAnimationContainer() {
        this.animationContainer = document.createElement('div');
        this.animationContainer.id = 'skill-animation-container';
        this.animationContainer.className = 'skill-animation-container';
        document.body.appendChild(this.animationContainer);
    }
    
    // 创建目标箭头容器
    createTargetArrowContainer() {
        this.targetArrowContainer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        this.targetArrowContainer.setAttribute('id', 'skill-target-arrow-container');
        this.targetArrowContainer.setAttribute('class', 'skill-target-arrow-container');
        this.targetArrowContainer.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            pointer-events: none;
            z-index: 2500;
        `;
        document.body.appendChild(this.targetArrowContainer);
    }
    
    // ==================== 核心接口方法 ====================
    
    /**
     * 初始化技能动画参数
     * @param {Object} params - 动画参数
     * @param {string} params.skillId - 技能ID
     * @param {string} params.skillName - 技能名称
     * @param {Player} params.source - 技能发动者
     * @param {Array<Player>} params.targets - 技能目标列表
     * @param {string} params.animationType - 动画类型 (active/passive/locked)
     * @param {string} params.heroKey - 技能所属武将的key
     * @param {string} params.equipKey - 装备技能时使用的装备key（优先级高于heroKey）
     * @param {Object} params.options - 额外选项
     */
    initSkillAnimation(params) {
        return {
            skillId: params.skillId,
            skillName: params.skillName,
            source: params.source,
            targets: params.targets || [],
            animationType: params.animationType || 'active',
            heroKey: params.heroKey || null,
            equipKey: params.equipKey || null,
            options: {
                showAvatar: true,
                showSkillName: true,
                showTargetArrows: params.targets && params.targets.length > 0,
                duration: this.config.activeSkillDuration,
                ...params.options
            },
            state: this.states.IDLE,
            startTime: null,
            endTime: null
        };
    }
    
    /**
     * 触发技能动画播放（队列模式）
     * @param {Object} animationData - 动画数据
     * @returns {Promise} 动画完成后的Promise
     */
    async playSkillAnimation(animationData) {
        return new Promise((resolve, reject) => {
            const animation = {
                ...animationData,
                resolve,
                reject,
                id: this.generateAnimationId()
            };

            this.animationQueue.push(animation);

            if (!this.isPlaying) {
                this.processQueue();
            }
        });
    }

    /**
     * 立即播放技能动画（不经过队列，用于需要即时反馈的场景）
     * @param {Object} animationData - 动画数据
     */
    playSkillAnimationImmediate(animationData) {
        const animation = {
            ...animationData,
            id: this.generateAnimationId(),
            resolve: () => {},
            reject: () => {}
        };

        // 直接执行动画，不加入队列
        this.executeAnimation(animation).catch(error => {
            console.error('Skill animation error:', error);
        });
    }
    
    /**
     * 设置技能目标对象
     * @param {Object} animationData - 动画数据
     * @param {Array<Player>} targets - 目标列表
     */
    setSkillTargets(animationData, targets) {
        if (animationData) {
            animationData.targets = targets;
            animationData.options.showTargetArrows = targets && targets.length > 0;
        }
    }
    
    /**
     * 注册动画完成回调
     * @param {string} animationId - 动画ID
     * @param {Function} callback - 回调函数
     */
    onAnimationComplete(animationId, callback) {
        this.callbacks.set(animationId, callback);
    }
    
    // ==================== 动画队列处理 ====================
    
    async processQueue() {
        if (this.animationQueue.length === 0) {
            this.isPlaying = false;
            this.currentState = this.states.IDLE;
            return;
        }
        
        this.isPlaying = true;
        this.currentState = this.states.PLAYING;
        
        const animation = this.animationQueue.shift();
        this.currentAnimation = animation;
        
        try {
            await this.executeAnimation(animation);
            animation.state = this.states.COMPLETED;
            
            // 执行回调
            if (this.callbacks.has(animation.id)) {
                const callback = this.callbacks.get(animation.id);
                callback(animation);
                this.callbacks.delete(animation.id);
            }
            
            animation.resolve(animation);
        } catch (error) {
            console.error('Skill animation error:', error);
            animation.reject(error);
        }
        
        this.currentAnimation = null;
        this.processQueue();
    }
    
    async executeAnimation(animation) {
        animation.startTime = Date.now();
        
        // 去重检查：同一玩家在同一时间内发动同一技能，只显示一次
        const { source, skillName } = animation;
        const dedupKey = `${source.id}_${skillName}`;
        const now = Date.now();
        const lastPlayed = this.recentAnimations.get(dedupKey);
        if (lastPlayed && (now - lastPlayed) < this.dedupWindow) {
            animation.endTime = now;
            return;
        }
        this.recentAnimations.set(dedupKey, now);
        
        // 清理过期的去重记录
        for (const [key, timestamp] of this.recentAnimations.entries()) {
            if ((now - timestamp) > this.dedupWindow) {
                this.recentAnimations.delete(key);
            }
        }
        
        switch (animation.animationType) {
            case 'active':
            case 'limited':
            case 'awaken':
            case 'lord':
                // 主动技、限定技、觉醒技、主公技都使用主动技能动画
                await this.playActiveSkillAnimation(animation);
                break;
            case 'passive':
                await this.playPassiveSkillAnimation(animation);
                break;
            case 'locked':
                await this.playLockedSkillAnimation(animation);
                break;
            default:
                // 默认使用主动技能动画
                await this.playActiveSkillAnimation(animation);
        }
        
        animation.endTime = Date.now();
    }
    
    // ==================== 主动技能动画 ====================
    
    async playActiveSkillAnimation(animation) {
        const { source, skillName, targets, options } = animation;
        

        // 播放音效
        if (typeof soundManager !== 'undefined') {
            soundManager.playSkill();
        }
        
        // 创建主动技能动画元素
        const animationEl = this.createActiveSkillElement(animation);
        
        // 如果无法创建动画元素（如玩家元素不存在），则跳过动画
        if (!animationEl) {
            console.warn(`无法创建技能动画: ${skillName} - 玩家元素不存在`);
            return;
        }
        
        this.animationContainer.appendChild(animationEl);
        
        // 显示目标指向箭头
        if (options.showTargetArrows && targets && targets.length > 0) {
            this.drawTargetArrows(source, targets);
        }
        
        // 等待动画完成
        await this.waitForAnimation(animationEl, options.duration || this.config.activeSkillDuration);
        
        // 清理
        this.cleanupAnimation(animationEl);
        this.clearTargetArrows();
    }
    
    createActiveSkillElement(animation) {
        const { source, skillName, heroKey, equipKey, options = {} } = animation;
        const sourceEl = this.game.getPlayerElement(source);
        if (!sourceEl) return null;
        
        const rect = sourceEl.getBoundingClientRect();
        let centerX, centerY;
        if (rect.width > 0 && rect.height > 0) {
            centerX = rect.left + rect.width / 2;
            centerY = rect.top + rect.height / 2;
        } else {
            centerX = window.innerWidth / 2;
            centerY = window.innerHeight / 2;
        }
        
        const wrapper = document.createElement('div');
        wrapper.className = 'skill-active-animation-wrapper';
        wrapper.style.cssText = `
            position: fixed;
            left: ${centerX}px;
            top: ${centerY}px;
            transform: translate(-50%, -50%);
            z-index: 2600;
            pointer-events: none;
        `;
        
        // 创建武将头像容器
        const avatarContainer = document.createElement('div');
        avatarContainer.className = 'skill-active-avatar-container';
        
        // 获取武将头像 - 支持单武将和双武将模式
        let heroAvatar = null;
        let heroAvatarUrl = null;
        let heroNameText = null;
        let isEquipSkill = false;
        
        // 0. 如果提供了equipKey，优先使用装备图标（预留扩展）
        if (equipKey && typeof EQUIP_DATABASE !== 'undefined' && EQUIP_DATABASE[equipKey]) {
            const equipData = EQUIP_DATABASE[equipKey];
            heroAvatarUrl = equipData.icon || null;
            heroNameText = equipData.name ? equipData.name[0] : null;
            isEquipSkill = true;
        }
        
        // 1. 如果提供了heroKey，优先从HERO_DATABASE获取武将信息
        if (!heroAvatarUrl && heroKey && typeof HERO_DATABASE !== 'undefined' && HERO_DATABASE[heroKey]) {
            const heroData = HERO_DATABASE[heroKey];
            heroAvatarUrl = heroData.avatar;
            heroNameText = heroData.name ? heroData.name[0] : null;
        }
        
        // 2. 尝试从DOM获取头像
        const dualHeroContainer = sourceEl.querySelector('.dual-hero-avatar-container');
        if (dualHeroContainer) {
            if (heroKey) {
                // 如果有heroKey，尝试找到对应的武将头像
                heroAvatar = dualHeroContainer.querySelector(`.dual-hero-avatar[data-hero-key="${heroKey}"]`);
            }
            // 如果没有找到对应heroKey的头像（或未提供heroKey），默认使用主将头像
            if (!heroAvatar) {
                heroAvatar = dualHeroContainer.querySelector('.dual-hero-avatar.primary');
            }
        }
        
        // 3. 如果没有找到，尝试获取单武将模式的头像
        if (!heroAvatar && !heroAvatarUrl) {
            heroAvatar = sourceEl.querySelector('.hero-avatar');
        }
        
        if (options.showAvatar !== false) {
            // 创建头像元素 - 使用背景图片样式而不是克隆节点
            const avatarImg = document.createElement('div');
            avatarImg.className = 'skill-active-avatar' + (isEquipSkill ? ' equip-skill-avatar' : '');
            
            // 优先使用从HERO_DATABASE或EQUIP_DATABASE获取的头像URL
            if (heroAvatarUrl) {
                avatarImg.style.backgroundImage = `url('${heroAvatarUrl}')`;
                avatarImg.style.backgroundSize = 'cover';
                avatarImg.style.backgroundPosition = 'center';
                avatarImg.style.backgroundRepeat = 'no-repeat';
            } else if (heroAvatar) {
                // 复制背景图片样式
                const heroStyle = heroAvatar.getAttribute('style');
                if (heroStyle) {
                    avatarImg.setAttribute('style', heroStyle);
                }
                
                // 如果有文字内容也复制
                if (heroAvatar.textContent && !heroStyle?.includes('background-image')) {
                    avatarImg.textContent = heroAvatar.textContent;
                    avatarImg.style.display = 'flex';
                    avatarImg.style.alignItems = 'center';
                    avatarImg.style.justifyContent = 'center';
                    avatarImg.style.background = 'linear-gradient(145deg, #8b4513, #a0522d)';
                    avatarImg.style.color = '#ffd700';
                    avatarImg.style.fontSize = '48px';
                    avatarImg.style.fontWeight = 'bold';
                }
            } else if (heroNameText) {
                // 使用武将或装备名称首字母作为备选
                avatarImg.textContent = heroNameText;
                avatarImg.style.display = 'flex';
                avatarImg.style.alignItems = 'center';
                avatarImg.style.justifyContent = 'center';
                avatarImg.style.background = isEquipSkill 
                    ? 'linear-gradient(145deg, #4a4a4a, #2d2d2d)' // 装备使用深灰色背景
                    : 'linear-gradient(145deg, #8b4513, #a0522d)';
                avatarImg.style.color = '#ffd700';
                avatarImg.style.fontSize = '48px';
                avatarImg.style.fontWeight = 'bold';
            } else {
                // 使用默认头像占位
                avatarImg.textContent = source.name ? source.name[0] : '?';
                avatarImg.style.display = 'flex';
                avatarImg.style.alignItems = 'center';
                avatarImg.style.justifyContent = 'center';
                avatarImg.style.background = 'linear-gradient(145deg, #8b4513, #a0522d)';
                avatarImg.style.color = '#ffd700';
                avatarImg.style.fontSize = '48px';
                avatarImg.style.fontWeight = 'bold';
            }
            
            avatarContainer.appendChild(avatarImg);
        } else {
            // 使用默认头像占位
            const placeholder = document.createElement('div');
            placeholder.className = 'skill-active-avatar-placeholder';
            placeholder.textContent = source.name ? source.name[0] : '?';
            avatarContainer.appendChild(placeholder);
        }
        
        // 创建技能名称文本
        const skillNameEl = document.createElement('div');
        skillNameEl.className = 'skill-active-name';
        const displaySkillName = (skillName && skillName.trim()) ? skillName : (equipKey ? equipKey : (animation.skillId && animation.skillId !== 'unknown' ? animation.skillId : '未知技能'));
        skillNameEl.textContent = displaySkillName;
        

        wrapper.appendChild(avatarContainer);
        wrapper.appendChild(skillNameEl);
        
        // 触发动画
        requestAnimationFrame(() => {
            wrapper.classList.add('skill-active-animation-playing');
        });
        
        return wrapper;
    }
    
    // ==================== 被动技能动画 ====================
    
    async playPassiveSkillAnimation(animation) {
        const { source, skillName } = animation;
        
        // 被动技能使用简单的提示动画
        const panel = this.game.getPlayerElement(source);
        if (!panel) return;
        
        const effect = document.createElement('div');
        effect.className = 'skill-passive-effect';
        effect.textContent = `【${skillName}】`;
        panel.appendChild(effect);
        
        await this.waitForAnimation(effect, 1500);
        effect.remove();
    }
    
    // ==================== 锁定技动画 ====================
    
    async playLockedSkillAnimation(animation) {
        const { source, skillName } = animation;
        
        // 锁定技使用特殊的视觉效果
        const panel = this.game.getPlayerElement(source);
        if (!panel) return;
        
        const effect = document.createElement('div');
        effect.className = 'skill-locked-effect';
        effect.innerHTML = `<span class="locked-icon">🔒</span>【${skillName}】`;
        panel.appendChild(effect);
        
        // 添加锁定技边框效果
        const panelInner = panel.querySelector('.player-panel');
        if (panelInner) {
            panelInner.classList.add('skill-locked-glow');
        }
        
        await this.waitForAnimation(effect, 1500);
        
        effect.remove();
        if (panelInner) {
            panelInner.classList.remove('skill-locked-glow');
        }
    }
    
    // ==================== 目标指向箭头系统 ====================
    
    drawTargetArrows(source, targets) {
        this.clearTargetArrows();
        
        const sourceEl = this.game.getPlayerElement(source);
        if (!sourceEl) return;
        
        const sourceRect = sourceEl.getBoundingClientRect();
        const sourceX = sourceRect.left + sourceRect.width / 2;
        const sourceY = sourceRect.top + sourceRect.height / 2;
        
        targets.forEach((target, index) => {
            const targetEl = this.game.getPlayerElement(target);
            if (!targetEl) return;
            
            const targetRect = targetEl.getBoundingClientRect();
            const targetX = targetRect.left + targetRect.width / 2;
            const targetY = targetRect.top + targetRect.height / 2;
            
            this.createArrowLine(sourceX, sourceY, targetX, targetY, index);
        });
    }
    
    createArrowLine(x1, y1, x2, y2, index) {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', x1);
        line.setAttribute('y1', y1);
        line.setAttribute('x2', x2);
        line.setAttribute('y2', y2);
        line.setAttribute('stroke', '#e74c3c');
        line.setAttribute('stroke-width', '4');
        line.setAttribute('stroke-dasharray', '10,5');
        line.setAttribute('opacity', '0.9');
        line.classList.add('skill-target-arrow');
        
        // 添加箭头标记
        const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
        marker.setAttribute('id', `arrowhead-${index}`);
        marker.setAttribute('markerWidth', '10');
        marker.setAttribute('markerHeight', '7');
        marker.setAttribute('refX', '9');
        marker.setAttribute('refY', '3.5');
        marker.setAttribute('orient', 'auto');
        
        const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        polygon.setAttribute('points', '0 0, 10 3.5, 0 7');
        polygon.setAttribute('fill', '#e74c3c');
        marker.appendChild(polygon);
        
        const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        defs.appendChild(marker);
        this.targetArrowContainer.appendChild(defs);
        
        line.setAttribute('marker-end', `url(#arrowhead-${index})`);
        this.targetArrowContainer.appendChild(line);
        
        // 添加动画
        this.animateArrowLine(line);
    }
    
    animateArrowLine(line) {
        const length = Math.sqrt(
            Math.pow(parseFloat(line.getAttribute('x2')) - parseFloat(line.getAttribute('x1')), 2) +
            Math.pow(parseFloat(line.getAttribute('y2')) - parseFloat(line.getAttribute('y1')), 2)
        );
        
        line.style.strokeDasharray = length;
        line.style.strokeDashoffset = length;
        line.style.animation = 'skill-arrow-draw 0.5s ease-out forwards';
    }
    
    clearTargetArrows() {
        this.targetArrowContainer.innerHTML = '';
    }
    
    // ==================== 工具方法 ====================
    
    waitForAnimation(element, duration) {
        return new Promise(resolve => {
            setTimeout(() => {
                resolve();
            }, duration);
        });
    }
    
    cleanupAnimation(element) {
        if (element && element.parentNode) {
            element.classList.add('skill-animation-fading');
            setTimeout(() => {
                if (element.parentNode) {
                    element.parentNode.removeChild(element);
                }
            }, 300);
        }
    }
    
    generateAnimationId() {
        return `skill-anim-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
    }
    
    // ==================== 状态控制方法 ====================
    
    pause() {
        if (this.currentState === this.states.PLAYING) {
            this.currentState = this.states.PAUSED;
            this.animationContainer.classList.add('paused');
        }
    }
    
    resume() {
        if (this.currentState === this.states.PAUSED) {
            this.currentState = this.states.PLAYING;
            this.animationContainer.classList.remove('paused');
        }
    }
    
    stop() {
        this.animationQueue = [];
        this.clearTargetArrows();
        
        if (this.animationContainer) {
            this.animationContainer.innerHTML = '';
        }
        
        this.currentState = this.states.IDLE;
        this.isPlaying = false;
        this.currentAnimation = null;
    }
    
    // ==================== 配置方法 ====================
    
    updateConfig(newConfig) {
        this.config = { ...this.config, ...newConfig };
    }
    
    getConfig() {
        return { ...this.config };
    }

    // ==================== 双武将动画 ====================

    /**
     * 播放亮将动画
     * @param {Object} player - 玩家对象
     * @param {Object} hero - 武将数据
     * @param {string} heroType - 武将类型 'primary' 或 'secondary'
     */
    async playRevealHeroAnimation(player, hero, heroType) {
        return new Promise((resolve) => {
            const container = document.createElement('div');
            container.className = 'reveal-hero-container';
            
            const overlay = document.createElement('div');
            overlay.className = 'reveal-hero-overlay';
            container.appendChild(overlay);
            
            const content = document.createElement('div');
            content.className = 'reveal-hero-content';
            
            const imageWrapper = document.createElement('div');
            imageWrapper.className = 'reveal-hero-image-wrapper';
            
            const heroImage = document.createElement('img');
            heroImage.className = 'reveal-hero-image';
            heroImage.src = hero.avatar || `images/heroes/${hero.id}.jpg`;
            heroImage.alt = hero.name;
            heroImage.onload = () => {
                heroImage.classList.add('reveal-slide-down');
            };
            imageWrapper.appendChild(heroImage);
            
            const flashEffect = document.createElement('div');
            flashEffect.className = 'reveal-hero-flash';
            imageWrapper.appendChild(flashEffect);
            
            content.appendChild(imageWrapper);
            
            const title = document.createElement('div');
            title.className = 'reveal-hero-title';
            title.textContent = `${player.name} 亮出了${heroType === 'primary' ? '主将' : '副将'}`;
            title.classList.add('reveal-fade-in');
            content.appendChild(title);
            
            const heroName = document.createElement('div');
            heroName.className = 'reveal-hero-name';
            heroName.textContent = hero.name;
            content.appendChild(heroName);
            
            if (hero.faction) {
                const faction = document.createElement('div');
                faction.className = 'reveal-hero-faction';
                const factionNames = { wei: '魏国', shu: '蜀国', wu: '吴国', qun: '群雄' };
                faction.textContent = factionNames[hero.faction] || hero.faction;
                content.appendChild(faction);
            }
            
            container.appendChild(content);
            document.body.appendChild(container);
            
            setTimeout(() => {
                imageWrapper.classList.add('reveal-glow');
            }, 300);
            
            setTimeout(() => {
                heroName.classList.add('reveal-glow');
            }, 600);
            
            setTimeout(() => {
                flashEffect.classList.add('active');
            }, 800);
            
            setTimeout(() => {
                container.classList.add('fade-out');
                setTimeout(() => {
                    if (container.parentNode) {
                        container.parentNode.removeChild(container);
                    }
                    resolve();
                }, 600);
            }, 2500);
        });
    }

    /**
     * 播放分队动画
     * @param {Object} teams - 队伍数据 { blue: [playerIds], red: [playerIds] }
     */
    async playTeamFormationAnimation(teams) {
        return new Promise((resolve) => {
            const container = document.createElement('div');
            container.className = 'team-formation-container';
            document.body.appendChild(container);
            
            const createPanelHighlight = (playerId, color) => {
                const playerElement = document.getElementById(`player-panel-${playerId}`) || 
                                      document.querySelector(`[data-player-id="${playerId}"]`);
                if (!playerElement) return null;
                
                const rect = playerElement.getBoundingClientRect();
                const highlight = document.createElement('div');
                highlight.className = `team-formation-panel-highlight ${color}`;
                highlight.style.left = `${rect.left - 5}px`;
                highlight.style.top = `${rect.top - 5}px`;
                highlight.style.width = `${rect.width + 10}px`;
                highlight.style.height = `${rect.height + 10}px`;
                
                return { highlight, rect, playerId };
            };
            
            const blueHighlights = (teams.blue || []).map(id => createPanelHighlight(id, 'blue'));
            const redHighlights = (teams.red || []).map(id => createPanelHighlight(id, 'red'));
            
            const validBlueHighlights = blueHighlights.filter(h => h !== null);
            const validRedHighlights = redHighlights.filter(h => h !== null);
            
            const createLine = (fromRect, toRect, color, delay) => {
                const dx = toRect.left + toRect.width / 2 - (fromRect.left + fromRect.width / 2);
                const dy = toRect.top + toRect.height / 2 - (fromRect.top + fromRect.height / 2);
                const length = Math.sqrt(dx * dx + dy * dy);
                const angle = Math.atan2(dy, dx) * 180 / Math.PI;
                
                const line = document.createElement('div');
                line.className = `team-formation-line ${color}`;
                line.style.left = `${fromRect.left + fromRect.width / 2}px`;
                line.style.top = `${fromRect.top + fromRect.height / 2}px`;
                line.style.width = `${length}px`;
                line.style.transform = `rotate(${angle}deg)`;
                line.style.transformOrigin = 'left center';
                
                setTimeout(() => {
                    line.classList.add('drawing');
                    setTimeout(() => {
                        line.classList.add('glow');
                    }, 800);
                }, delay);
                
                return line;
            };
            
            const createNode = (rect, color, delay) => {
                const node = document.createElement('div');
                node.className = `team-formation-node ${color}`;
                node.style.left = `${rect.left + rect.width / 2 - 12}px`;
                node.style.top = `${rect.top + rect.height / 2 - 12}px`;
                
                setTimeout(() => {
                    node.classList.add('appear');
                }, delay);
                
                return node;
            };
            
            const createLabel = (text, color, position) => {
                const label = document.createElement('div');
                label.className = `team-formation-label ${color}`;
                label.textContent = text;
                label.style.left = `${position.x}px`;
                label.style.top = `${position.y}px`;
                
                return label;
            };
            
            validBlueHighlights.forEach((h, index) => {
                setTimeout(() => {
                    h.highlight.classList.add('active');
                    container.appendChild(h.highlight);
                }, index * 200);
            });
            
            validRedHighlights.forEach((h, index) => {
                setTimeout(() => {
                    h.highlight.classList.add('active');
                    container.appendChild(h.highlight);
                }, index * 200 + 500);
            });
            
            if (validBlueHighlights.length >= 2) {
                const line = createLine(validBlueHighlights[0].rect, validBlueHighlights[1].rect, 'blue', 300);
                container.appendChild(line);
                
                validBlueHighlights.forEach((h, i) => {
                    const node = createNode(h.rect, 'blue', 400 + i * 100);
                    container.appendChild(node);
                });
            }
            
            if (validRedHighlights.length >= 2) {
                setTimeout(() => {
                    const line = createLine(validRedHighlights[0].rect, validRedHighlights[1].rect, 'red', 300);
                    container.appendChild(line);
                    
                    validRedHighlights.forEach((h, i) => {
                        const node = createNode(h.rect, 'red', 400 + i * 100);
                        container.appendChild(node);
                    });
                }, 700);
            }
            
            if (validBlueHighlights.length >= 2) {
                const midX = (validBlueHighlights[0].rect.left + validBlueHighlights[1].rect.left) / 2;
                const midY = Math.min(validBlueHighlights[0].rect.top, validBlueHighlights[1].rect.top) - 50;
                const blueLabel = createLabel('蓝队', 'blue', { x: midX - 40, y: midY });
                setTimeout(() => {
                    blueLabel.classList.add('pop');
                }, 1200);
                container.appendChild(blueLabel);
            }
            
            if (validRedHighlights.length >= 2) {
                const midX = (validRedHighlights[0].rect.left + validRedHighlights[1].rect.left) / 2;
                const midY = Math.min(validRedHighlights[0].rect.top, validRedHighlights[1].rect.top) - 50;
                const redLabel = createLabel('红队', 'red', { x: midX - 40, y: midY });
                setTimeout(() => {
                    redLabel.classList.add('pop');
                }, 1900);
                container.appendChild(redLabel);
            }
            
            setTimeout(() => {
                container.classList.add('fade-out');
                setTimeout(() => {
                    if (container.parentNode) {
                        container.parentNode.removeChild(container);
                    }
                    resolve();
                }, 600);
            }, 3000);
        });
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SkillAnimationManager };
}
