// 技能动画管理器
// 负责：主动技的视觉播放 + 亮将/分队 + 拼点 + 横置/重置
// 唯一入口：playSkillAnimationImmediate（无队列）

class SkillAnimationManager {
    constructor(game) {
        this.game = game;
        this.animationQueue = [];
        this.isPlaying = false;
        this.currentAnimation = null;
        this.animationContainer = null;


        // 最近播放的动画记录（用于去重）
        this.recentAnimations = new Map();
        this.dedupWindow = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500;

        this.init();
    }

    init() {
        this.createAnimationContainer();
    }

    // 创建动画容器
    createAnimationContainer() {
        this.animationContainer = document.createElement('div');
        this.animationContainer.id = 'skill-animation-container';
        this.animationContainer.className = 'skill-animation-container';
        document.body.appendChild(this.animationContainer);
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
                duration: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000,
                // 主动技能默认 2000ms（来自 ANIMATION_CONFIG.ACTIVE_SKILL_DURATION）,
                ...params.options
            },
            state: 'idle',
            // 硬编码为 'idle'（已删除 this.states 字段）,
            startTime: null,
            endTime: null
        };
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
        
        // 统一走主动技能动画（passive/locked 0 caller，已删除对应方法）
        await this.playActiveSkillAnimation(animation);

        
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
        
        // 显示目标指向箭头（委托给统一的 SkillArrowManager，避免重复实现）
        if (options.showTargetArrows && targets && targets.length > 0) {
            // 委托给 SkillArrowManager，它负责阵营颜色判断和多目标时差延时
            if (this.game.skillArrowManager) {
                this.game.skillArrowManager.playSkillArrow(animation.skillName || '', source, targets);
            }
        }

        // 等待动画完成
        const _activeDuration = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000;
        await this.waitForAnimation(animationEl, options.duration || _activeDuration);

        // 清理（箭头由 SkillArrowManager 自行管理生命周期）
        this.cleanupAnimation(animationEl);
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
            }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.REVEAL_GLOW_DELAY) || 300);

            setTimeout(() => {
                heroName.classList.add('reveal-glow');
            }, 600);

            setTimeout(() => {
                flashEffect.classList.add('active');
            }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.REVEAL_FLASH_DELAY) || 800);

            setTimeout(() => {
                container.classList.add('fade-out');
                setTimeout(() => {
                    if (container.parentNode) {
                        container.parentNode.removeChild(container);
                    }
                    resolve();
                }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.REVEAL_FADE_OUT) || 600);
            }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.REVEAL_HERO_DURATION) || 2500);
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

    // ==================== 拼点动画（从 Game.js 移入，2026-06-07 阶段 7）====================
    async playPindianAnimation(initiator, target, initiatorCard, targetCard, skillName) {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'pindian-overlay';
            document.body.appendChild(overlay);

            const container = document.createElement('div');
            container.className = 'pindian-container';

            const suitMap = {
                'spade': SUITS.SPADE,
                'heart': SUITS.HEART,
                'club': SUITS.CLUB,
                'diamond': SUITS.DIAMOND
            };

            const initiatorSuit = suitMap[initiatorCard.suit] || SUITS.SPADE;
            const targetSuit = suitMap[targetCard.suit] || SUITS.SPADE;

            const initiatorArea = document.createElement('div');
            initiatorArea.className = 'pindian-player';
            const initiatorTypeKey = (initiatorCard.type || 'basic').toUpperCase();
            const initiatorTypeIcon = GAME_CONSTANTS.CARD_TYPE_ICONS[initiatorTypeKey] || '';
            initiatorArea.innerHTML = `
                <div class="pindian-player-name">${initiator.name}</div>
                <div class="pindian-card left" id="pindian-card-initiator">
                    <div class="pindian-card-front">
                        <div class="pindian-card-suit ${initiatorSuit.color}">${initiatorSuit.name}</div>
                        <div class="pindian-card-rank">${initiatorCard.rank}</div>
                        <div class="pindian-card-name">${initiatorCard.name}</div>
                        <div class="pindian-card-type">${initiatorTypeIcon}</div>
                    </div>
                    <div class="pindian-card-back" style="background: url('images/cards/kapaibeimian.jpg') center/cover; border-radius: 10px;"></div>
                </div>
            `;

            const vsArea = document.createElement('div');
            vsArea.className = 'pindian-vs';
            vsArea.textContent = 'VS';

            const targetArea = document.createElement('div');
            targetArea.className = 'pindian-player';
            const targetTypeKey = (targetCard.type || 'basic').toUpperCase();
            const targetTypeIcon = GAME_CONSTANTS.CARD_TYPE_ICONS[targetTypeKey] || '';
            targetArea.innerHTML = `
                <div class="pindian-player-name">${target.name}</div>
                <div class="pindian-card right" id="pindian-card-target">
                    <div class="pindian-card-front">
                        <div class="pindian-card-suit ${targetSuit.color}">${targetSuit.name}</div>
                        <div class="pindian-card-rank">${targetCard.rank}</div>
                        <div class="pindian-card-name">${targetCard.name}</div>
                        <div class="pindian-card-type">${targetTypeIcon}</div>
                    </div>
                    <div class="pindian-card-back" style="background: url('images/cards/kapaibeimian.jpg') center/cover; border-radius: 10px;"></div>
                </div>
            `;

            container.appendChild(initiatorArea);
            container.appendChild(vsArea);
            container.appendChild(targetArea);
            document.body.appendChild(container);

            soundManager.playSkill();

            setTimeout(() => {
                const initiatorCardEl = document.getElementById('pindian-card-initiator');
                const targetCardEl = document.getElementById('pindian-card-target');
                if (initiatorCardEl) initiatorCardEl.classList.add('flipped');
                if (targetCardEl) targetCardEl.classList.add('flipped');

                soundManager.playConfirm();
            }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PINDIAN_FLIP_DELAY) || 800);

            setTimeout(() => {
                overlay.remove();
                container.remove();
                resolve(true);
            }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PINDIAN_TOTAL_DURATION) || 2500);
        });
    }

    async showPindianResult(winner, isTie, initiator, target) {
        return new Promise((resolve) => {
            const resultEl = document.createElement('div');
            resultEl.className = 'pindian-result';

            if (isTie) {
                resultEl.classList.add('tie');
                resultEl.textContent = '平局！';
            } else if (winner && initiator && winner.name === initiator.name) {
                resultEl.classList.add('win');
                resultEl.textContent = `${initiator.name} 胜！`;
            } else {
                resultEl.classList.add('lose');
                resultEl.textContent = `${target.name} 胜！`;
            }

            document.body.appendChild(resultEl);

            if (isTie) {
                soundManager.playCancel();
            } else {
                soundManager.playVictory();
            }

            setTimeout(() => {
                resultEl.remove();
                resolve(true);
            }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PINDIAN_RESULT_DURATION) || 1500);
        });
    }

    // ==================== 横置/重置 动画（从 Game.js 移入，2026-06-07 阶段 7）====================
    async playChainBindAnimation(player) {
        return new Promise((resolve) => {
            const panel = this.game.getPlayerElement(player);
            if (!panel) {
                resolve();
                return;
            }

            const avatar = panel.querySelector('.player-header');
            if (!avatar) {
                resolve();
                return;
            }

            const chainOverlay = document.createElement('div');
            chainOverlay.className = 'chain-bind-overlay';
            chainOverlay.innerHTML = '⛓';
            chainOverlay.style.cssText = `
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%) scale(3);
                font-size: 60px;
                color: #ff5722;
                text-shadow: 0 0 20px rgba(255, 87, 34, 0.8);
                z-index: 100;
                pointer-events: none;
                opacity: 0;
                animation: chain-bind 0.8s ease-out forwards;
            `;

            avatar.style.position = 'relative';
            avatar.appendChild(chainOverlay);

            soundManager.playSkill();

            setTimeout(() => {
                if (chainOverlay.parentNode) {
                    chainOverlay.remove();
                }
                resolve();
            }, 800);
        });
    }

    async playChainUnbindAnimation(player) {
        return new Promise((resolve) => {
            const panel = this.game.getPlayerElement(player);
            if (!panel) {
                resolve();
                return;
            }

            const avatar = panel.querySelector('.player-header');
            if (!avatar) {
                resolve();
                return;
            }

            const unbindEffect = document.createElement('div');
            unbindEffect.className = 'chain-unbind-effect';
            unbindEffect.innerHTML = '⛓💥';
            unbindEffect.style.cssText = `
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%) scale(1);
                font-size: 40px;
                z-index: 100;
                pointer-events: none;
                opacity: 1;
                animation: chain-unbind 0.6s ease-in forwards;
            `;

            avatar.style.position = 'relative';
            avatar.appendChild(unbindEffect);

            for (let i = 0; i < 4; i++) {
                const fragment = document.createElement('div');
                fragment.innerHTML = '⛓';
                fragment.style.cssText = `
                    position: absolute;
                    top: 50%;
                    left: 50%;
                    font-size: 20px;
                    color: #ff5722;
                    z-index: 99;
                    pointer-events: none;
                    opacity: 1;
                    transform: translate(-50%, -50%);
                `;
                avatar.appendChild(fragment);

                const angle = (i * 90) * Math.PI / 180;
                const distance = 50 + Math.random() * 30;
                const tx = Math.cos(angle) * distance;
                const ty = Math.sin(angle) * distance;

                fragment.animate([
                    { transform: 'translate(-50%, -50%) scale(1) rotate(0deg)', opacity: 1 },
                    { transform: `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px)) scale(0.5) rotate(${Math.random() * 360}deg)`, opacity: 0 }
                ], {
                    duration: 800,
                    easing: 'ease-out',
                    fill: 'forwards'
                });
            }

            soundManager.playCancel();

            setTimeout(() => {
                if (unbindEffect.parentNode) {
                    unbindEffect.remove();
                }
                avatar.querySelectorAll('.chain-unbind-effect').forEach(el => el.remove());
                resolve();
            }, 800);
        });
    }


    // ==================== 判定动画（统一入口，从 Game.js / Player.js / SkillManager.js / NetworkGameMixin.js 移入，2026-06-07 阶段 8）====================
    /**
     * 播放判定动画（统一入口）
     * @param {Object} player - 玩家对象
     * @param {Object} judgeCard - 判定牌
     * @param {Object} options - 配置
     *   - judgeEffectName {string}: 技能名（如"定品"），null则显示"X 进行判定"
     *   - flipDelay {number}: 翻牌延迟 ms（默认 500）
     *   - resultDelay {number}: 显示判定结果延迟 ms（默认 1500）
     *   - cleanupDelay {number}: 清理延迟 ms（默认 2500）
     *   - resultMessage {string}: 自定义结果文本，null则用花色+点数
     *   - showResult {boolean}: 是否显示判定结果（默认 true）
     *   - withWarning {boolean}: 闪电判定专用：额外闪烁动画（默认 false）
     *   - warningDelay {number}: 闪烁持续 ms（默认 500）
     */
    async playJudgeAnimation(player, judgeCard, options = {}) {
        // Bug 修复：注册到 AnimationManager 统一管理
        //   联机路径 handleRemoteJudge 为 fire-and-forget 调用，原实现未追踪，
        //   动作队列不等待判定动画即推进后续事件（时序错乱）
        const p = new Promise((resolve) => {
            const {
                judgeEffectName = null,
                flipDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_FLIP_DELAY) || 500,
                resultDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_RESULT_DELAY) || 1500,
                cleanupDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY) || 2500,
                resultMessage = null,
                showResult = true,
                withWarning = false,
                warningDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_WARNING_DURATION) || 500
            } = options;

            const container = document.getElementById('judge-animation-container');
            const judgeCardFront = document.getElementById('judge-card-front');
            const judgeInfo = document.getElementById('judge-info');
            const judgeCardEl = document.getElementById('judge-card');
            const judgeResult = document.getElementById('judge-result');

            if (!container || !judgeCardFront) {
                resolve();
                return;
            }

            if (judgeInfo) {
                if (judgeEffectName) {
                    judgeInfo.textContent = `${player.name} 正在进行【${judgeEffectName}】判定`;
                } else {
                    judgeInfo.textContent = `${player.name} 进行判定`;
                }
                judgeInfo.style.display = 'block';
            }

            judgeCardFront.innerHTML = this.game.renderCardFront(judgeCard);
            if (judgeCardEl) judgeCardEl.classList.remove('flipped');
            if (judgeResult) judgeResult.style.display = 'none';
            container.classList.add('show');

            setTimeout(() => {
                if (judgeCardEl) judgeCardEl.classList.add('flipped');
            }, flipDelay);

            if (showResult) {
                setTimeout(() => {
                    if (judgeResult) {
                        if (resultMessage) {
                            judgeResult.innerHTML = resultMessage;
                        } else {
                            const suitColor = (typeof judgeCard.suit === 'object' ? judgeCard.suit.color : null) === 'red' ? '#e74c3c' : '#2c3e50';
                            const suitSymbol = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;
                            const rank = judgeCard.rank || '';
                            judgeResult.innerHTML = `<span class="judge-suit-color" style="color:${suitColor}">${suitSymbol}${rank}</span>`;
                        }
                        judgeResult.className = 'judge-result judge-show-suit';
                        judgeResult.style.display = 'block';
                    }
                }, resultDelay);
            }

            if (withWarning) {
                setTimeout(() => {
                    if (judgeCardEl) judgeCardEl.classList.add('warning');
                }, resultDelay + warningDelay);
                setTimeout(() => {
                    if (judgeCardEl) judgeCardEl.classList.remove('warning');
                }, resultDelay + warningDelay * 2);
            }

            const finalCleanup = withWarning ? resultDelay + warningDelay * 2 + 500 : cleanupDelay;
            setTimeout(() => {
                container.classList.remove('show');
                if (judgeCardEl) judgeCardEl.classList.remove('flipped');
                if (judgeResult) judgeResult.style.display = 'none';
                if (judgeInfo) judgeInfo.style.display = 'none';
                resolve();
            }, finalCleanup);
        });
        return this._trackAnimation(p);
    }

    /**
     * 播放判定结果动画（统一入口）
     * 用于"判定生效/失效"的最终结果展示
     * @param {Object} player - 玩家对象
     * @param {Object} card - 判定牌
     * @param {boolean} effective - 是否生效
     * @param {string} judgeEffectName - 技能名（默认 null）
     */
    async playJudgeResultAnimation(player, card, effective, judgeEffectName = null) {
        // Bug 修复：注册到 AnimationManager 统一管理（与 playJudgeAnimation 同模式）
        const p = new Promise((resolve) => {
            const container = document.getElementById('judge-animation-container');
            const judgeCardFront = document.getElementById('judge-card-front');
            const judgeInfo = document.getElementById('judge-info');
            const judgeCardEl = document.getElementById('judge-card');
            const judgeResult = document.getElementById('judge-result');

            if (!container) {
                resolve();
                return;
            }

            if (judgeInfo) {
                judgeInfo.textContent = `${player?.name || '?'} 【${judgeEffectName || '?'}】判定${effective ? '生效' : '失效'}`;
                judgeInfo.style.display = 'block';
            }

            if (judgeCardFront) judgeCardFront.innerHTML = this.game.renderCardFront(card);
            if (judgeCardEl) judgeCardEl.classList.add('flipped');

            if (judgeResult) {
                const suitSymbol = (typeof card.suit === 'object' ? card.suit.name : card.suit) || '';
                const rank = card.rank || card.number || '';
                judgeResult.textContent = `${suitSymbol}${rank} ${effective ? '✓ 生效' : '✗ 失效'}`;
                judgeResult.className = `judge-result ${effective ? 'effective' : 'ineffective'}`;
                judgeResult.style.display = 'block';
            }

            container.classList.add('show');

            setTimeout(() => {
                container.classList.remove('show');
                if (judgeCardEl) judgeCardEl.classList.remove('flipped');
                if (judgeResult) judgeResult.style.display = 'none';
                if (judgeInfo) judgeInfo.style.display = 'none';
                resolve();
            }, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_CLEANUP_DELAY) || 2500);
        });
        return this._trackAnimation(p);
    }

    // ==================== 通用 UI 动画（从 GameUI.js 移入，2026-06-07 阶段 10）====================
    // 共享：所有 ANIMATION_CONFIG 引用统一带降级
    _anim(name, fallback) {
        return (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG[name] !== undefined)
            ? ANIMATION_CONFIG[name]
            : fallback;
    }

    /**
     * 将动画 Promise 注册到 AnimationManager 统一管理
     * 设计理由（Bug6 修复）：原 AnimationManager 为空骨架，waitForQueueEmpty 永远立即返回，
     *   导致 _processActionQueue 中的等待检查失效，回血/去血/卡牌飞行动画顺序错乱。
     *   提取此公共辅助避免每个动画方法重复实现注册逻辑（硬性规则 5：可提取的公共辅助必须提取）。
     * 调用约定：动画方法返回 Promise 前调用 this._trackAnimation(promise)；
     *   若 animationManager 不存在则原样返回（向后兼容单机/测试场景）。
     * @param {Promise|null|undefined} promise - 动画 Promise
     * @returns {Promise|null|undefined} 原始 promise
     */
    _trackAnimation(promise) {
        const am = this.game && this.game.animationManager;
        if (!am || !promise || typeof promise.then !== 'function') {
            return promise;
        }
        return am.track(promise);
    }

    /**
     * 摸牌动画（多张 stagger 飞行 deck → 玩家）
     * @param {Object} player - 玩家对象
     * @param {number} count - 摸几张
     */
    playDrawCardAnimation(player, count = 1) {
        // Bug 修复：包装为 Promise 并注册到 AnimationManager 统一管理
        //   原实现同步 fire-and-forget，动作队列（_processActionQueue）不会等待摸牌动画，
        //   导致后续事件动画与摸牌飞行重叠（时序错乱）
        const p = new Promise((resolve) => {
            this._playDrawCardAnimationInner(player, count, resolve);
        });
        return this._trackAnimation(p);
    }

    _playDrawCardAnimationInner(player, count, resolve) {
        // 防护：count <= 0 时无动画可播，直接 resolve（避免 Promise 永不完成导致队列死锁）
        if (!count || count < 1) { resolve(); return; }
        const deckArea = document.getElementById('deck-area');
        const playerElement = this.game.getPlayerElement ? this.game.getPlayerElement(player) : this._resolvePlayerElement(player);
        if (!deckArea || !playerElement) { resolve(); return; }

        const deckRect = deckArea.getBoundingClientRect();
        const playerRect = playerElement.getBoundingClientRect();

        const stagger = this._anim('DRAW_CARD_STAGGER', 150);
        const flyDuration = this._anim('DRAW_CARD_FLY_DURATION', 700);
        const transition = this._anim('DRAW_CARD_TRANSITION', 'all 0.6s ease-in-out');

        for (let i = 0; i < count; i++) {
            setTimeout(() => {
                const flyingCard = document.createElement('div');
                flyingCard.className = 'card-draw-flying';
                const startX = deckRect.left + deckRect.width / 2 - 40;
                const startY = deckRect.top + deckRect.height / 2 - 56;
                const endX = playerRect.left + playerRect.width / 2 - 40;
                const endY = playerRect.top + playerRect.height / 2 - 56;

                flyingCard.style.cssText = `
                    position: fixed; width: 80px; height: 112px;
                    background: linear-gradient(145deg, #f5f5dc, #e8dcc0);
                    border: 2px solid #8b4513; border-radius: 8px;
                    z-index: 1000; pointer-events: none;
                    left: ${startX}px; top: ${startY}px;
                    transition: ${transition};
                    box-shadow: 0 5px 20px rgba(0,0,0,0.4);
                `;
                flyingCard.innerHTML = `<div style="width:100%;height:100%;background:url('images/cards/kapaibeimian.jpg') center/cover;border-radius:6px;"></div>`;
                document.body.appendChild(flyingCard);

                requestAnimationFrame(() => {
                    flyingCard.style.left = `${endX}px`;
                    flyingCard.style.top = `${endY}px`;
                    flyingCard.style.transform = 'scale(0.8)';
                    flyingCard.style.opacity = '0';
                });

                setTimeout(() => {
                    if (flyingCard.parentNode) flyingCard.remove();
                    if (i === count - 1) resolve();
                }, flyDuration);
            }, i * stagger);
        }
    }

    /**
     * 卡牌回牌堆（玩家 → deck）
     * @param {Object} card - 卡牌
     * @param {number} playerIndex - 玩家索引
     */
    playCardToDeckAnimation(card, playerIndex) {
        // Bug 修复：包装为 Promise 并注册到 AnimationManager 统一管理（与 playDrawCardAnimation 同模式）
        const p = new Promise((resolve) => {
            const playerEl = document.querySelector(`.player-area[data-index="${playerIndex}"]`);
            const deckArea = document.getElementById('deck-area');
            if (!playerEl || !deckArea) { resolve(); return; }

            const fromRect = playerEl.getBoundingClientRect();
            const toRect = deckArea.getBoundingClientRect();
            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';
            flyingCard.innerHTML = (this.game.renderCardFront ? this.game.renderCardFront(card) : '');
            const transition = this._anim('CARD_TO_DECK_TRANSITION', 'all 0.5s ease-in-out');
            const fadeOut = this._anim('CARD_TO_DECK_FADE_OUT', 600);

            flyingCard.style.cssText = `
                position: fixed; left: ${fromRect.left + fromRect.width/2 - 40}px;
                top: ${fromRect.top + fromRect.height/2 - 56}px;
                z-index: 1000; pointer-events: none;
                transition: ${transition};
            `;
            document.body.appendChild(flyingCard);

            requestAnimationFrame(() => {
                flyingCard.style.left = `${toRect.left + toRect.width/2 - 40}px`;
                flyingCard.style.top = `${toRect.top + toRect.height/2 - 56}px`;
                flyingCard.style.transform = 'scale(0.5)';
                flyingCard.style.opacity = '0';
            });

            setTimeout(() => {
                if (flyingCard.parentNode) flyingCard.remove();
                resolve();
            }, fadeOut);
        });
        return this._trackAnimation(p);
    }

    /**
     * 提示框（顶部居中短暂显示）
     * @param {string} message - 提示内容
     */
    playTipAnimation(message) {
        const existing = document.getElementById('game-tip');
        if (existing) existing.remove();

        const tip = document.createElement('div');
        tip.id = 'game-tip';
        tip.textContent = message;
        const tipDuration = this._anim('TIP_DURATION', 2000);
        const tipFade = this._anim('TIP_FADE_OUT', 500);
        tip.style.cssText = `
            position: fixed; top: 20%; left: 50%; transform: translate(-50%, -50%);
            background: rgba(0,0,0,0.85); color: #ffd700;
            padding: 12px 24px; border-radius: 8px;
            font-size: 18px; z-index: 2000;
            animation: tipFadeIn 0.3s ease-out;
            pointer-events: none;
        `;
        document.body.appendChild(tip);
        setTimeout(() => {
            tip.style.opacity = '0';
            tip.style.transition = `opacity ${tipFade}ms`;
            setTimeout(() => { if (tip.parentNode) tip.remove(); }, tipFade);
        }, tipDuration);
    }

    /**
     * 阶段指示器（顶部居中显示当前阶段）
     * @param {string} phase - 阶段 key
     * @param {Object} player - 玩家对象
     */
    playPhaseIndicator(phase, player = null) {
        const existing = document.querySelector('.phase-indicator');
        if (existing) existing.remove();

        const phaseNames = {
            judge: '判定阶段', draw: '摸牌阶段', play: '出牌阶段',
            discard: '弃牌阶段', end: '回合结束阶段', idle: '等待中'
        };
        const indicator = document.createElement('div');
        indicator.className = 'phase-indicator';
        indicator.textContent = `${player ? player.name + ' - ' : ''}${phaseNames[phase] || phase}`;
        const phaseDuration = this._anim('PHASE_DURATION', 2500);
        const tipFade = this._anim('TIP_FADE_OUT', 500);
        indicator.style.cssText = `
            position: fixed; top: 10px; left: 50%; transform: translateX(-50%);
            background: rgba(0,0,0,0.75); color: #fff;
            padding: 6px 20px; border-radius: 4px;
            font-size: 14px; z-index: 1500;
            animation: tipFadeIn 0.3s ease-out;
            pointer-events: none;
        `;
        document.body.appendChild(indicator);

        setTimeout(() => {
            indicator.style.opacity = '0';
            indicator.style.transition = `opacity ${tipFade}ms`;
            setTimeout(() => { if (indicator.parentNode) indicator.remove(); }, tipFade);
        }, phaseDuration);
    }

    /**
     * 弃牌动画（玩家 → 弃牌堆）
     * @param {Object} card - 卡牌
     * @param {Object|HTMLElement} playerOrElement - 玩家或玩家元素
     * @param {number} duration - 飞行时长 ms
     */
    playDiscardAnimation(card, playerOrElement, duration = 800, faceDown = false) {
        // Bug 修复：包装为 Promise 并注册到 AnimationManager 统一管理
        //   原实现同步 fire-and-forget，动作队列不会等待弃牌动画，导致时序错乱
        // faceDown 参数：背面弃牌（如手牌被弃/阵亡弃手牌），统一原 Game.animateDiscardCardFaceDown 裸 DOM 实现
        const p = new Promise((resolve) => {
            if (!card) { resolve(); return; }
            const animationLayer = document.getElementById('card-animation-layer');
            const discardArea = document.getElementById('discard-area');
            if (!animationLayer || !discardArea) { resolve(); return; }

            let playerElement;
            if (playerOrElement instanceof HTMLElement) {
                playerElement = playerOrElement;
            } else if (playerOrElement && typeof playerOrElement === 'object' && this.game.getPlayerElement) {
                playerElement = this.game.getPlayerElement(playerOrElement);
            }
            if (!playerElement) { resolve(); return; }

            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';

            if (faceDown) {
                flyingCard.innerHTML = (this.game.renderCardBack ? this.game.renderCardBack() : '');
            } else {
                const cardData = card.suit
                    ? {
                        name: card.name || card.key || '?',
                        suit: typeof card.suit === 'string'
                            ? { name: card.suit, color: { spade: '#333', club: '#333', heart: '#c44', diamond: '#c44' }[card.suit] || '#888' }
                            : (card.suit || { name: '?', color: '#888' }),
                        rank: card.rank || '?'
                    }
                    : card;

                if (this.game.renderCardFront) {
                    flyingCard.innerHTML = this.game.renderCardFront(cardData);
                }
            }

            const fromRect = playerElement.getBoundingClientRect();
            const discardRect = discardArea.getBoundingClientRect();
            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const endX = discardRect.left + discardRect.width / 2 - 40;
            const endY = discardRect.top + discardRect.height / 2 - 56;
            const prefix = this._anim('DISCARD_TRANSITION_PREFIX', 'all');
            const buffer = this._anim('DISCARD_FADE_OUT_BUFFER', 100);

            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;
            animationLayer.appendChild(flyingCard);

            requestAnimationFrame(() => {
                flyingCard.style.transition = `${prefix} ${duration}ms ease-in`;
                flyingCard.style.left = `${endX}px`;
                flyingCard.style.top = `${endY}px`;
                flyingCard.style.opacity = '0.3';
                flyingCard.style.transform = 'scale(0.4)';

                setTimeout(() => {
                    if (flyingCard.parentNode) flyingCard.remove();
                    resolve();
                }, duration + buffer);
            });
        });
        return this._trackAnimation(p);
    }

    /**
     * 卡牌转移（玩家 → 玩家，正面）
     * @param {Object} card - 卡牌
     * @param {Object} fromPlayer - 来源玩家
     * @param {Object} toPlayer - 目标玩家
     */
    async playCardTransferAnimation(card, fromPlayer, toPlayer) {
        const p = new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer || !this.game.getPlayerElement) {
                resolve();
                return;
            }

            const fromElement = this.game.getPlayerElement(fromPlayer);
            const toElement = this.game.getPlayerElement(toPlayer);
            if (!fromElement || !toElement) {
                resolve();
                return;
            }

            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';
            if (this.game.renderCardFront) {
                flyingCard.innerHTML = this.game.renderCardFront(card);
            }

            const fromRect = fromElement.getBoundingClientRect();
            const toRect = toElement.getBoundingClientRect();
            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const endX = toRect.left + toRect.width / 2 - 40;
            const endY = toRect.top + toRect.height / 2 - 56;
            const launchDelay = this._anim('CARD_FLY_LAUNCH_DELAY', 100);
            const highlightDelay = this._anim('TRANSFER_HIGHLIGHT_DELAY', 800);
            const fadeOut = this._anim('TRANSFER_FADE_OUT', 500);

            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;
            animationLayer.appendChild(flyingCard);

            setTimeout(() => {
                flyingCard.style.left = `${endX}px`;
                flyingCard.style.top = `${endY}px`;
                flyingCard.classList.add('card-highlight');

                setTimeout(() => {
                    flyingCard.style.transition = `transform ${fadeOut}ms ease, opacity ${fadeOut}ms ease`;
                    flyingCard.style.transform = 'scale(0.5)';
                    flyingCard.style.opacity = '0';

                    setTimeout(() => {
                        flyingCard.remove();
                        resolve();
                    }, fadeOut);
                }, highlightDelay);
            }, launchDelay);
        });
        // Bug6 修复：注册到 AnimationManager 统一管理
        return this._trackAnimation(p);
    }

    /**
     * 卡牌转移（玩家 → 玩家，背面）
     * @param {Object} card - 卡牌
     * @param {Object} fromPlayer - 来源玩家
     * @param {Object} toPlayer - 目标玩家
     */
    async playCardTransferFaceDownAnimation(card, fromPlayer, toPlayer) {
        const p = new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer || !this.game.getPlayerElement) {
                resolve();
                return;
            }

            const fromElement = this.game.getPlayerElement(fromPlayer);
            const toElement = this.game.getPlayerElement(toPlayer);
            if (!fromElement || !toElement) {
                resolve();
                return;
            }

            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';
            if (this.game.renderCardBack) {
                flyingCard.innerHTML = this.game.renderCardBack();
            }

            const fromRect = fromElement.getBoundingClientRect();
            const toRect = toElement.getBoundingClientRect();
            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const endX = toRect.left + toRect.width / 2 - 40;
            const endY = toRect.top + toRect.height / 2 - 56;
            const launchDelay = this._anim('CARD_FLY_LAUNCH_DELAY', 100);
            const highlightDelay = this._anim('TRANSFER_HIGHLIGHT_DELAY', 800);
            const fadeOut = this._anim('TRANSFER_FADE_OUT', 500);

            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;
            animationLayer.appendChild(flyingCard);

            setTimeout(() => {
                flyingCard.style.left = `${endX}px`;
                flyingCard.style.top = `${endY}px`;
                flyingCard.classList.add('card-highlight');

                setTimeout(() => {
                    flyingCard.style.transition = `transform ${fadeOut}ms ease, opacity ${fadeOut}ms ease`;
                    flyingCard.style.transform = 'scale(0.5)';
                    flyingCard.style.opacity = '0';

                    setTimeout(() => {
                        flyingCard.remove();
                        resolve();
                    }, fadeOut);
                }, highlightDelay);
            }, launchDelay);
        });
        // Bug6 修复：注册到 AnimationManager 统一管理
        return this._trackAnimation(p);
    }

    /**
     * 伤害浮动 + 玩家震动
     * @param {Object} player - 玩家
     * @param {number} amount - 伤害值
     * @param {string} damageType - 伤害类型 'fire'/'thunder'/'poison'/其他
     */
    async playDamageAnimation(player, amount, damageType) {
        if (!player || player.isDead) return;
        const panel = this.game.getPlayerElement ? this.game.getPlayerElement(player) : null;
        if (!panel) return;

        const typeColors = {
            'fire': '#ff6600',
            'thunder': '#9b59b6',
            'poison': '#27ae60'
        };
        const color = typeColors[damageType] || '#e74c3c';
        const shakeDuration = this._anim('DAMAGE_SHAKE_DURATION', 500);
        const removeDelay = this._anim('FLOAT_REMOVE_DELAY', 1000);

        player.shaking = true;

        const anim = document.createElement('div');
        anim.className = 'damage-animation';
        anim.textContent = `-${amount}`;
        anim.style.left = '50%';
        anim.style.top = '50%';
        anim.style.color = color;
        panel.appendChild(anim);

        const avatar = panel.querySelector('.player-header');
        if (avatar) {
            avatar.classList.add('shake');
        }

        // Bug6 修复：将浮动数字的完整生命周期（震动 + 移除）纳入同一个 Promise，
        //   并通过 _trackAnimation 注册到 AnimationManager 统一管理。
        //   原实现 await 只等 shakeDuration，浮动数字 remove 在 setTimeout 之外，
        //   导致调用方 await 完成时浮动数字尚未移除，与后续动画视觉重叠。
        const p = new Promise((resolve) => {
            setTimeout(() => {
                player.shaking = false;
                if (avatar) {
                    avatar.classList.remove('shake');
                }
                setTimeout(() => {
                    anim.remove();
                    resolve();
                }, Math.max(removeDelay - shakeDuration, 0));
            }, shakeDuration);
        });
        return this._trackAnimation(p);
    }

    /**
     * 治疗浮动
     * Bug6 修复：改为 async 返回 Promise，并通过 _trackAnimation 注册到 AnimationManager 统一管理。
     *   原同步实现不返回 Promise，导致 _onHeal 等调用方无法 await，回血动画与卡牌动画顺序错乱。
     *   现在等待浮动数字动画完成（FLOAT_REMOVE_DELAY）后再 resolve，调用方可 await 确保时序。
     * @param {Object} player - 玩家
     * @param {number} amount - 治疗值
     */
    async playHealAnimation(player, amount) {
        if (!player) return;
        const panel = this.game.getPlayerElement ? this.game.getPlayerElement(player) : null;
        if (!panel) return;
        const removeDelay = this._anim('FLOAT_REMOVE_DELAY', 1000);

        const anim = document.createElement('div');
        anim.className = 'heal-animation';
        anim.textContent = `+${amount}`;
        anim.style.left = '50%';
        anim.style.top = '50%';
        panel.appendChild(anim);

        const p = new Promise(resolve => {
            setTimeout(() => {
                anim.remove();
                resolve();
            }, removeDelay);
        });
        return this._trackAnimation(p);
    }

    /**
     * 降级到 GameUI._getPlayerElement 的逻辑（无 game.getPlayerElement 时）
     */
    _resolvePlayerElement(player) {
        if (!player) return null;
        const idx = Array.isArray(this.game.players)
            ? this.game.players.findIndex(p => p.id === player.id)
            : -1;
        if (idx < 0) return null;
        return document.querySelector(`.player-area[data-index="${idx}"]`);
    }

    // ==================== 剩余 UI 动画（从 GameUI.js 移入，2026-06-07 阶段 11）====================

    /**
     * 显示取消按钮（突袭等多目标选择取消）
     * @param {Function} onCancel - 取消回调
     * @param {Object} [options] - 可选配置
     * @param {string} [options.buttonId='tuxi-cancel-btn'] - 按钮 DOM id
     * @param {boolean} [options.center=false] - true: 垂直居中（流离），false: 底部 (突袭)
     * @param {number} [options.zIndex=1000] - z-index
     * @param {boolean} [options.gradient=false] - true: linear-gradient 渐变背景（流离）
     * @param {string} [options.textColor='white'] - 文字颜色
     * @param {string} [options.gameRefKey='tuxiCancelBtn'] - 引用键名（保存到 game 对象）
     */
    playCancelButtonAnimation(onCancel, options = {}) {
        const g = this.game;
        const bottom = this._anim('CANCEL_BUTTON_BOTTOM', 150);
        const cfg = Object.assign({
            buttonId: 'tuxi-cancel-btn',
            center: false,
            zIndex: 1000,
            gradient: false,
            textColor: 'white',
            gameRefKey: 'tuxiCancelBtn'
        }, options);
        const cancelBtn = document.createElement('button');
        cancelBtn.id = cfg.buttonId;
        cancelBtn.textContent = '取消';
        const bg = cfg.gradient
            ? 'background: linear-gradient(145deg, #8b4513, #654321);'
            : `background: rgba(139, 69, 19, 0.9);`;
        cancelBtn.style.cssText = `
            position: fixed;
            ${cfg.center ? 'bottom: 50%;' : `bottom: ${bottom}px;`}
            left: 50%;
            transform: translateX(-50%);
            padding: 10px 30px;
            ${bg}
            border: 2px solid #ffd700;
            border-radius: 10px;
            color: ${cfg.textColor};
            font-size: 16px;
            cursor: pointer;
            z-index: ${cfg.zIndex};
        `;
        cancelBtn.onclick = () => {
            cancelBtn.remove();
            if (typeof onCancel === 'function') onCancel();
        };
        document.body.appendChild(cancelBtn);
        // 保存引用以便清理
        if (g) g[cfg.gameRefKey] = cancelBtn;
    }

    /**
     * 复杂飞牌（南蛮/万箭专用，带目标线）
     * @param {Object} card - 卡牌
     * @param {HTMLElement} fromElement - 起点元素
     * @param {HTMLElement} toElement - 终点元素
     * @param {number} stayDuration - 居中停留时长 ms
     * @param {Array} targetPlayers - 目标玩家列表
     * @param {Object} sourcePlayer - 源玩家
     */
    async playCardFlyAnimation(card, fromElement, toElement, stayDuration = 1000, targetPlayers = [], sourcePlayer = null) {
        const g = this.game;
        const p = new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer || !fromElement) {
                resolve();
                return;
            }

            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';
            if (g && typeof g.renderCardFront === 'function') {
                flyingCard.innerHTML = g.renderCardFront(card);
            }

            const fromRect = fromElement.getBoundingClientRect();
            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const centerX = window.innerWidth / 2 - 40;
            const centerY = window.innerHeight / 2 - 56;

            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;

            animationLayer.appendChild(flyingCard);

            const launchDelay = this._anim('CARD_FLY_LAUNCH_DELAY', 100);
            const highlightDelay = stayDuration || this._anim('TRANSFER_HIGHLIGHT_DELAY', 800);
            const fadeOut = this._anim('CARD_FADE_OUT_DURATION', 600);

            let animationFrameId;
            const updateLines = () => {
                const rect = flyingCard.getBoundingClientRect();
                const currentX = rect.left + rect.width / 2;
                const currentY = rect.top + rect.height / 2;
                if (g && typeof g.drawTargetLines === 'function') {
                    g.drawTargetLines(sourcePlayer, targetPlayers, currentX, currentY);
                }
                animationFrameId = requestAnimationFrame(updateLines);
            };
            animationFrameId = requestAnimationFrame(updateLines);

            setTimeout(() => {
                flyingCard.style.left = `${centerX}px`;
                flyingCard.style.top = `${centerY}px`;
                flyingCard.classList.add('card-highlight');

                setTimeout(() => {
                    if (toElement) {
                        const toRect = toElement.getBoundingClientRect();
                        const endX = toRect.left + toRect.width / 2 - 40;
                        const endY = toRect.top + toRect.height / 2 - 56;

                        flyingCard.style.left = `${endX}px`;
                        flyingCard.style.top = `${endY}px`;
                        flyingCard.style.transform = 'scale(0.5)';
                        flyingCard.style.opacity = '0';
                    }

                    setTimeout(() => {
                        cancelAnimationFrame(animationFrameId);
                        flyingCard.remove();
                        if (g && typeof g.clearTargetLines === 'function') {
                            g.clearTargetLines();
                        }
                        resolve();
                    }, fadeOut);
                }, highlightDelay);
            }, launchDelay);
        });
        // Bug6 修复：注册到 AnimationManager 统一管理，确保 _processActionQueue 能等待飞牌动画完成
        return this._trackAnimation(p);
    }

    /**
     * 关闭卡片展示区（300ms 淡出）
     * @param {HTMLElement} [displayArea] - 可选展示区元素（默认按 id 查找）
     */
    playCardDisplayCloseAnimation(displayArea = null) {
        const area = displayArea || document.getElementById('card-display-area');
        if (!area) return;
        const delay = this._anim('CARD_DISPLAY_CLOSE_DELAY', 300);
        // 取消之前可能存在的关闭延时，避免与即将到来的 showCardDisplay 冲突
        if (area._closeTimeout) {
            clearTimeout(area._closeTimeout);
            area._closeTimeout = null;
        }
        area.classList.remove('show');
        area._closeTimeout = setTimeout(() => {
            area.style.display = 'none';
            area.innerHTML = '';
            area._cards = null;
            area._selectedCard = null;
            area._onConfirm = null;
            area._onCardSelect = null;
            area._closeTimeout = null;
        }, delay);
    }

    /**
     * 显示/隐藏日志弹窗
     * @param {boolean} show - true 显示，false 隐藏
     */
    playLogModalAnimation(show) {
        const logModal = document.getElementById('log-modal');
        if (!logModal) return;
        if (show) {
            logModal.classList.remove('hidden');
        } else {
            logModal.classList.add('hidden');
        }
    }

    // ==================== 通用飞牌动画（从 GameUI.js 移入，2026-06-08 阶段 13）====================

    /**
     * 飞牌动画（HTMLElement → HTMLElement）
     * 处理原地抖动 BUG：fromElement === toElement 或同位置时走原地高亮路径
     * @param {Object} card - 卡牌
     * @param {HTMLElement} fromElement - 起点元素
     * @param {HTMLElement} toElement - 终点元素
     * @param {number} duration - 飞牌时长 ms
     */
    async playCardFlyFromToAnimation(card, fromElement, toElement, duration = 1000) {
        const g = this.game;
        const p = new Promise((resolve) => {
            const animationLayer = document.getElementById('card-animation-layer');
            if (!animationLayer || !fromElement || !toElement) {
                resolve();
                return;
            }

            const flyingCard = document.createElement('div');
            flyingCard.className = 'flying-card';
            if (g && typeof g.renderCardFront === 'function') {
                flyingCard.innerHTML = g.renderCardFront(card);
            }

            const fromRect = fromElement.getBoundingClientRect();
            const toRect = toElement.getBoundingClientRect();
            const startX = fromRect.left + fromRect.width / 2 - 40;
            const startY = fromRect.top + fromRect.height / 2 - 56;
            const endX = toRect.left + toRect.width / 2 - 40;
            const endY = toRect.top + toRect.height / 2 - 56;

            // 原地抖动 BUG 修复：检测同元素 / 同位置走原地高亮路径
            const isSameElement = fromElement === toElement;
            const isSamePosition = Math.abs(startX - endX) < 1 && Math.abs(startY - endY) < 1;

            const fadeOut = this._anim('CARD_FADE_OUT_DURATION', 600);
            const launchDelay = this._anim('CARD_FLY_LAUNCH_DELAY', 100);

            if (isSameElement || isSamePosition) {
                // 原地高亮 + 淡出：位置不动, 仅显示 + 高亮 + 缩放淡出
                flyingCard.style.left = `${startX}px`;
                flyingCard.style.top = `${startY}px`;
                flyingCard.style.transition = 'none';
                animationLayer.appendChild(flyingCard);
                requestAnimationFrame(() => {
                    flyingCard.classList.add('card-highlight');
                });
                setTimeout(() => {
                    flyingCard.style.transition = `transform ${fadeOut}ms ease, opacity ${fadeOut}ms ease`;
                    flyingCard.style.transform = 'scale(0.5)';
                    flyingCard.style.opacity = '0';
                    setTimeout(() => {
                        flyingCard.remove();
                        resolve();
                    }, fadeOut);
                }, duration);
                return;
            }

            // 正常飞行路径
            flyingCard.style.left = `${startX}px`;
            flyingCard.style.top = `${startY}px`;
            animationLayer.appendChild(flyingCard);

            setTimeout(() => {
                flyingCard.style.left = `${endX}px`;
                flyingCard.style.top = `${endY}px`;
                flyingCard.classList.add('card-highlight');
                setTimeout(() => {
                    flyingCard.style.transition = `transform ${fadeOut}ms ease, opacity ${fadeOut}ms ease`;
                    flyingCard.style.transform = 'scale(0.5)';
                    flyingCard.style.opacity = '0';
                    setTimeout(() => {
                        flyingCard.remove();
                        resolve();
                    }, fadeOut);
                }, duration);
            }, launchDelay);
        });
        // Bug6 修复：注册到 AnimationManager 统一管理，确保 _processActionQueue 能等待卡牌转移动画完成
        return this._trackAnimation(p);
    }

    // ==================== 联机 UI 动画（从 OnlineUIManager.js 移入，2026-06-08 阶段 12）====================

    /**
     * 阶段切换弹窗（联机模式阶段切换瞬间的高亮弹窗，3 段 scale + opacity 动画）
     * 与 playPhaseIndicator（顶部状态条）不同：这是临时弹窗
     * @param {string} phase - 阶段 key (judge/draw/play/discard/end/hero_select)
     * @param {string} playerName - 玩家名（显示在弹窗底部）
     */
    playPhaseTransitionAnimation(phase, playerName) {
        const phaseConfig = {
            'judge': { icon: '⚖️', name: '判定阶段', color: '#9b59b6' },
            'draw': { icon: '🃏', name: '摸牌阶段', color: '#3498db' },
            'play': { icon: '⚔️', name: '出牌阶段', color: '#e74c3c' },
            'discard': { icon: '🗑️', name: '弃牌阶段', color: '#f39c12' },
            'end': { icon: '🏁', name: '回合结束', color: '#2ecc71' },
            'hero_select': { icon: '🎭', name: '选将阶段', color: '#e67e22' }
        };

        const config = phaseConfig[phase];
        if (!config) return;

        const transition = document.createElement('div');
        transition.className = 'online-phase-transition';
        transition.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%) scale(0.5);
            background: linear-gradient(145deg, rgba(44,24,16,0.95), rgba(26,15,8,0.95));
            border: 2px solid ${config.color};
            border-radius: 15px;
            padding: 20px 40px;
            z-index: 10002;
            text-align: center;
            opacity: 0;
            transition: all 0.3s ease;
            box-shadow: 0 0 30px ${config.color}33;
        `;
        transition.innerHTML = `
            <div style="font-size:32px;margin-bottom:8px;">${config.icon}</div>
            <div style="font-size:18px;color:${config.color};font-weight:bold;">${config.name}</div>
            <div style="font-size:13px;color:#aaa;margin-top:4px;">${playerName || ''}</div>
        `;
        document.body.appendChild(transition);

        const duration = this._anim('PHASE_TRANSITION_DURATION', 1200);
        const fadeOut = this._anim('PHASE_TRANSITION_FADE_OUT', 300);

        requestAnimationFrame(() => {
            transition.style.opacity = '1';
            transition.style.transform = 'translate(-50%, -50%) scale(1)';
        });

        setTimeout(() => {
            transition.style.opacity = '0';
            transition.style.transform = 'translate(-50%, -50%) scale(1.2)';
            setTimeout(() => transition.remove(), fadeOut);
        }, duration);
    }

    /**
     * 拼点开场横幅（"X 对 Y 发起拼点"，金色边框 + pindianStartPulse 动画）
     * @param {Object} data - { skillName, initiatorName, targetName }
     */
    playPindianStart(data) {
        const skillName = (data && data.skillName) || '拼点';
        const overlay = document.createElement('div');
        overlay.className = 'pindian-overlay';
        document.body.appendChild(overlay);

        const banner = document.createElement('div');
        const flipDelay = this._anim('PINDIAN_START_FLIP_DELAY', 800);
        banner.className = 'pindian-start-banner';
        banner.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            font-size: 36px;
            font-weight: bold;
            color: #ffd700;
            text-shadow: 0 0 20px rgba(255, 215, 0, 0.8), 0 0 40px rgba(255, 215, 0, 0.4);
            background: linear-gradient(145deg, rgba(44,24,16,0.95), rgba(26,15,8,0.95));
            padding: 20px 50px;
            border: 3px solid #d4af37;
            border-radius: 15px;
            z-index: 3001;
            animation: pindianStartPulse ${flipDelay}ms ease-in-out;
        `;
        const initiatorName = (data && data.initiatorName) || '?';
        const targetName = (data && data.targetName) || '?';
        banner.textContent = `${initiatorName} 对 ${targetName} 发起${skillName}`;
        document.body.appendChild(banner);

        // 动态注入 pindianStartPulse @keyframes（幂等：先删除后追加）
        const existingStyle = document.getElementById('pindian-start-style');
        if (existingStyle) existingStyle.remove();
        const style = document.createElement('style');
        style.id = 'pindian-start-style';
        style.textContent = `
            @keyframes pindianStartPulse {
                0% { transform: translate(-50%, -50%) scale(0.5); opacity: 0; }
                50% { transform: translate(-50%, -50%) scale(1.1); opacity: 1; }
                100% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
            }
        `;
        document.head.appendChild(style);

        const duration = this._anim('PINDIAN_START_DURATION', 1500);
        // 返回 Promise，让调用方可以 await 动画完成
        // 联机模式下 _onPindianStart handler 会 await 此 Promise，
        // 确保开场横幅动画完成后才处理后续 response_required（选牌弹窗），避免视觉重叠
        return new Promise(resolve => {
            setTimeout(() => {
                overlay.remove();
                banner.remove();
                const startStyle = document.getElementById('pindian-start-style');
                if (startStyle) startStyle.remove();
                resolve();
            }, duration);
        });
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SkillAnimationManager };
}
