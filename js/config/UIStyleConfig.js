// ============================================
// 前端UI资源统一配置管理
// 包含：势力颜色、玩家面板样式、动画配置、资源路径等
// ============================================

const UIStyleConfig = {
    // ==================== 势力颜色配置 ====================
    FACTION: {
        colors: {
            wei: {
                name: '魏',
                primary: '#2c3e50',
                secondary: '#34495e',
                accent: '#3498db',
                border: 'rgba(52, 152, 219, 0.6)',
                glow: 'rgba(52, 152, 219, 0.4)',
                text: '#ecf0f1',
                gradient: 'linear-gradient(145deg, rgba(44, 62, 80, 0.85), rgba(52, 73, 94, 0.6))'
            },
            shu: {
                name: '蜀',
                primary: '#922b21',
                secondary: '#c0392b',
                accent: '#e74c3c',
                border: 'rgba(231, 76, 60, 0.6)',
                glow: 'rgba(231, 76, 60, 0.4)',
                text: '#f1c40f',
                gradient: 'linear-gradient(145deg, rgba(146, 43, 33, 0.85), rgba(192, 57, 43, 0.6))'
            },
            wu: {
                name: '吴',
                primary: '#196f3d',
                secondary: '#27ae60',
                accent: '#2ecc71',
                border: 'rgba(46, 204, 113, 0.6)',
                glow: 'rgba(46, 204, 113, 0.4)',
                text: '#ffffff',
                gradient: 'linear-gradient(145deg, rgba(25, 111, 61, 0.85), rgba(39, 174, 96, 0.6))'
            },
            qun: {
                name: '群',
                primary: '#7f8c8d',
                secondary: '#5d6d7e',
                accent: '#95a5a6',
                border: 'rgba(127, 140, 141, 0.6)',
                glow: 'rgba(127, 140, 141, 0.4)',
                text: '#ffffff',
                gradient: 'linear-gradient(145deg, rgba(127, 140, 141, 0.85), rgba(93, 109, 126, 0.6))'
            }
        },
        
        // 获取势力颜色
        getFactionColor(faction, type = 'primary') {
            const factionData = this.colors[faction];
            return factionData ? factionData[type] : '#8b4513';
        },
        
        // 获取势力CSS样式对象
        getFactionStyle(faction) {
            const factionData = this.colors[faction];
            return factionData ? {
                backgroundColor: factionData.primary,
                borderColor: factionData.border,
                boxShadow: `0 0 10px ${factionData.glow}`,
                color: factionData.text
            } : {};
        }
    },

    // ==================== 玩家面板配置 ====================
    PLAYER_PANEL: {
        // 面板背景模式
        backgroundMode: 'hero-image', // 'hero-image' | 'solid' | 'gradient'

        // 武将图像背景配置
        heroImage: {
            // 是否启用武将图像作为背景
            enabled: true,
            // 填充方式
            fit: 'cover',
            // 透明度
            opacity: 0.25,
            // 模糊程度
            blur: 3,
            // 是否启用模糊
            blurEnabled: true,
            // 是否启用暗角叠加（增强文字可读性）
            vignetteEnabled: true,
            // 默认暗将图片
            defaultDarkHero: 'images/heroes/wujiangbeimian.jpg'
        },

        // 双武将面板配置
        dualHero: {
            // 是否均分左右两边
            splitEqual: true,
            // 左（主将）比例
            primaryRatio: 0.5,
            // 右（副将）比例
            secondaryRatio: 0.5
        },

        // 面板样式预设
        presets: {
            default: {
                backgroundColor: 'rgba(26, 15, 8, 0.92)',
                borderColor: 'rgba(139, 69, 19, 0.7)',
                borderWidth: '2px',
                borderRadius: '8px'
            },
            active: {
                borderColor: '#ffd700',
                boxShadow: '0 0 15px rgba(212, 175, 55, 0.5)'
            }
        }
    },

    // ==================== 2v2 队伍配置（Bug3 修复：分队标志边框美化） ====================
    // 设计目的：把原本硬编码在 players.css/animations.css 的队伍颜色/数值统一到此配置，
    //          作为单一数据源供 JS 查询与 CSS 变量注入。
    TEAM: {
        colors: {
            blue: {
                name: '蓝队',
                primary: '#3498db',
                secondary: '#2980b9',
                accent: '#5dade2',
                // 边框颜色（深蓝，对比度更强）
                border: '#1f6fa8',
                // 边框高亮（活跃时）
                borderActive: '#5dade2',
                // 发光颜色（rgba 用于阴影）
                glow: 'rgba(52, 152, 219, 0.55)',
                glowStrong: 'rgba(52, 152, 219, 0.85)',
                // 文字颜色
                text: '#ffffff',
                // 渐变背景（用于徽章）
                gradient: 'linear-gradient(145deg, #3498db, #1f6fa8)',
                // 队伍图标符号（用于角标）
                icon: '盾',
                // 队伍连线/SVG 颜色
                lineStroke: '#3498db'
            },
            red: {
                name: '红队',
                primary: '#e74c3c',
                secondary: '#c0392b',
                accent: '#ec7063',
                border: '#922b21',
                borderActive: '#ec7063',
                glow: 'rgba(231, 76, 60, 0.55)',
                glowStrong: 'rgba(231, 76, 60, 0.85)',
                text: '#ffffff',
                gradient: 'linear-gradient(145deg, #e74c3c, #922b21)',
                icon: '剑',
                lineStroke: '#e74c3c'
            }
        },

        // 队伍徽章配置
        badge: {
            padding: '2px 10px',
            fontSize: '11px',
            fontWeight: 'bold',
            borderRadius: '12px',
            borderWidth: '1px',
            borderStyle: 'solid'
        },

        // 队伍角标配置（玩家面板顶部小图标，增强辨识度）
            // 位置：右上角
        cornerMark: {
            size: 22,
            fontSize: '13px',
            position: 'top-right',
            offset: -6
        },

        // 队伍边框配置
        border: {
            width: '2px',
            style: 'solid',
            // 发光半径（非当前玩家）
            glowRadius: '8px',
            // 发光半径（当前玩家叠加）
            glowRadiusActive: '15px'
        },

        // 获取队伍颜色配置
        // @param {string} team - 'blue' | 'red'
        // @returns {object|null} 队伍颜色配置对象
        getTeamColor(team) {
            return this.colors[team] || null;
        },

        // 获取队伍徽章样式对象（供 JS 动态创建元素使用）
        // @param {string} team - 'blue' | 'red'
        // @returns {object} CSS 样式对象
        getTeamBadgeStyle(team) {
            const c = this.colors[team];
            if (!c) return {};
            return {
                background: c.gradient,
                color: c.text,
                border: `1px solid ${c.borderActive}`,
                boxShadow: `0 0 6px ${c.glow}`,
                padding: this.badge.padding,
                fontSize: this.badge.fontSize,
                fontWeight: this.badge.fontWeight,
                borderRadius: this.badge.borderRadius
            };
        }
    },

    // ==================== 当前玩家标志配置（Bug4 修复：当前玩家标志美化） ====================
    // 设计目的：把当前玩家标志（边框/阴影/动画/角标）统一配置，增强辨识度。
    //          原本仅有 .active 类的金色边框，辨识度不足；新增"回合"角标增强视觉。
    CURRENT_PLAYER: {
        // 边框配置
        border: {
            color: '#ffd700',
            width: '2px',
            style: 'solid'
        },
        // 阴影配置（多层叠加，更明显）
        boxShadow: '0 0 18px rgba(255, 215, 0, 0.75), 0 0 6px rgba(255, 215, 0, 0.4) inset',
        // 动画名称（对应 animations.css 中的 keyframes）
        animationName: 'pulse',
        animationDuration: '2s',
        animationIterationCount: 'infinite',
        // 当前回合角标配置（新增：让当前玩家有明显的专属标志）
        turnBadge: {
            // 是否启用角标
            enabled: true,
            // 角标文字
            text: '回合',
            // 角标位置：top-left | top-right | bottom-left | bottom-right
            position: 'top-left',
            // 角标偏移（px）
            offsetX: -8,
            offsetY: -8,
            // 角标尺寸
            width: 38,
            height: 18,
            // 字体
            fontSize: '11px',
            fontWeight: 'bold',
            // 颜色
            color: '#2c1810',
            // 背景渐变（金色渐变，更精美）
            background: 'linear-gradient(145deg, #ffd700, #d4af37)',
            // 边框
            border: '1px solid #b8860b',
            // 圆角
            borderRadius: '4px',
            // 阴影
            boxShadow: '0 2px 6px rgba(0, 0, 0, 0.6), 0 0 10px rgba(255, 215, 0, 0.6)',
            // 动画
            animationName: 'turn-badge-pulse',
            animationDuration: '1.5s'
        },
        // 获取当前玩家边框样式对象（供 JS 动态创建元素使用）
        getBorderStyle() {
            return {
                borderColor: this.border.color,
                borderWidth: this.border.width,
                borderStyle: this.border.style,
                boxShadow: this.boxShadow
            };
        }
    },

    // ==================== 选目标外框配置（Bug3 配套：统一选目标外框） ====================
    // 设计目的：把选目标外框样式与 SVG 连线颜色统一配置，
    //          确保所有模式（单机/联机/2V2/身份场）选目标外框完全一致。
    TARGET_SELECTOR: {
        // 可选目标样式
        selectable: {
            borderColor: '#3498db',
            boxShadow: '0 0 15px rgba(52, 152, 219, 0.7)',
            animationName: 'selectable-pulse',
            animationDuration: '1.5s'
        },
        // 已选目标样式
        selectedTarget: {
            borderColor: '#e74c3c',
            boxShadow: '0 0 20px rgba(231, 76, 60, 0.8)'
        },
        // SVG 连线样式（供 TargetSelector.drawTargetLines 使用）
        line: {
            // 源 → 当前卡牌 连线
            source: {
                stroke: '#3498db',
                strokeWidth: '2',
                opacity: '0.7'
            },
            // 当前卡牌 → 目标 连线
            target: {
                stroke: '#e74c3c',
                strokeWidth: '4',
                strokeDasharray: '10,5',
                opacity: '0.8'
            }
        },
        // 获取连线样式
        // @param {string} type - 'source' | 'target'
        // @returns {object} SVG line 样式对象
        getLineStyle(type) {
            return this.line[type] || this.line.target;
        }
    },

    // ==================== CSS 变量注入（让配置中心真正驱动 CSS） ====================
    // 设计目的：把 TEAM / CURRENT_PLAYER / TARGET_SELECTOR 中的关键颜色/数值注入为
    //          CSS 自定义属性（--ui-xxx），供 CSS 文件通过 var() 引用。
    //          这样 UIStyleConfig 保持单一数据源，CSS 不再硬编码重复值。
    // 调用时机：UIStyleConfig.js 加载后立即调用（由 index.html 中的内联脚本驱动）。
    injectCssVariables() {
        if (typeof document === 'undefined') return; // 非浏览器环境跳过
        const root = document.documentElement;
        const vars = {};

        // 注入 TEAM 颜色
        for (const [team, color] of Object.entries(this.TEAM.colors)) {
            vars[`--ui-team-${team}-primary`] = color.primary;
            vars[`--ui-team-${team}-border`] = color.border;
            vars[`--ui-team-${team}-border-active`] = color.borderActive;
            vars[`--ui-team-${team}-glow`] = color.glow;
            vars[`--ui-team-${team}-glow-strong`] = color.glowStrong;
            vars[`--ui-team-${team}-text`] = color.text;
            vars[`--ui-team-${team}-gradient`] = color.gradient;
        }

        // 注入 CURRENT_PLAYER 配置
        const cp = this.CURRENT_PLAYER;
        vars['--ui-current-player-border'] = cp.border.color;
        vars['--ui-current-player-shadow'] = cp.boxShadow;

        // 注入 TARGET_SELECTOR 配置
        const ts = this.TARGET_SELECTOR;
        vars['--ui-selectable-border'] = ts.selectable.borderColor;
        vars['--ui-selectable-shadow'] = ts.selectable.boxShadow;
        vars['--ui-selected-target-border'] = ts.selectedTarget.borderColor;
        vars['--ui-selected-target-shadow'] = ts.selectedTarget.boxShadow;
        vars['--ui-target-line-source'] = ts.line.source.stroke;
        vars['--ui-target-line-target'] = ts.line.target.stroke;

        // 批量写入 :root
        for (const [key, value] of Object.entries(vars)) {
            root.style.setProperty(key, value);
        }
    },

    // ==================== 选将界面配置 ====================
    HERO_SELECT: {
        // 是否显示势力边框
        showFactionBorder: true,
        // 势力边框样式
        factionBorder: {
            width: '4px',
            style: 'solid',
            position: 'left' // 'left' | 'all'
        },
        // 武将卡片悬停效果
        cardHover: {
            scale: 1.05,
            translateY: -5,
            shadowIntensity: 0.4
        }
    },

    // ==================== 动画配置 ====================
    ANIMATIONS: {
        // 持续时间（毫秒）
        durations: {
            fast: 150,
            normal: 300,
            slow: 500,
            verySlow: 800,
            skillActive: 2000,
            skillPassive: 1500,
            skillLocked: 1500,
            damageFloat: 1000,
            healFloat: 1000,
            cardFly: 800,
            chainBind: 800,
            chainUnbind: 600,
            pindian: 500,
            judge: 800,
            revealHero: 2500,
            teamFormation: 3000
        },
        // 缓动函数
        easings: {
            standard: 'cubic-bezier(0.4, 0, 0.2, 1)',
            easeOut: 'cubic-bezier(0, 0, 0.2, 1)',
            easeInOut: 'cubic-bezier(0.4, 0, 0.6, 1)',
            bounce: 'cubic-bezier(0.68, -0.55, 0.265, 1.55)',
            easeInQuart: 'cubic-bezier(0.755, 0.05, 0.855, 0.06)'
        },
        // 动画名称映射
        keyframes: {
            // 基础动画
            pulse: 'pulse',
            shake: 'shake',
            float: 'float',
            fadeIn: 'fadeIn',
            blink: 'blink',
            // 伤害/治疗
            damageFloat: 'damage-float',
            healFloat: 'heal-float',
            // 卡牌
            discardIn: 'discardIn',
            cardStay: 'cardStay',
            cardFlyToDeck: 'cardFlyToDeck',
            // 铁索连环
            chainBind: 'chain-bind',
            chainUnbind: 'chain-unbind',
            chainSurround: 'chain-surround',
            chainBreak: 'chain-break',
            chainShake: 'chain-shake',
            chainedGlow: 'chained-glow',
            chainedFlippedGlow: 'chained-flipped-glow',
            chainPulse: 'chain-pulse',
            flipPulse: 'flip-pulse',
            chainRotate: 'chain-rotate',
            // 拼点
            pindianCardFlyLeft: 'pindian-card-fly-left',
            pindianCardFlyRight: 'pindian-card-fly-right',
            vsPulse: 'vs-pulse',
            resultPop: 'result-pop',
            // 判定
            judgeWarning: 'judgeWarning',
            // 可选目标
            selectablePulse: 'selectable-pulse',
            // 丈八蛇矛
            zhangbaPulse: 'zhangba-pulse',
            // 亮将动画
            revealSlideDown: 'reveal-slide-down',
            revealSlideUp: 'reveal-slide-up',
            revealFlash: 'reveal-flash',
            revealGlowPulse: 'reveal-glow-pulse',
            revealNameGlow: 'reveal-name-glow',
            revealFadeInUp: 'reveal-fade-in-up',
            // 分队动画
            teamLineDraw: 'team-line-draw',
            teamLineGlow: 'team-line-glow',
            teamNodePulse: 'team-node-pulse',
            teamPanelGlow: 'team-panel-glow',
            teamLabelPop: 'team-label-pop'
        },
        // 动画配置
        config: {
            highPerformanceMode: true,
            autoQueue: true
        }
    },

    // ==================== 资源路径配置 ====================
    RESOURCES: {
        // 武将头像基础路径
        heroAvatarPath: 'images/heroes/',
        // 武将头像后缀
        heroAvatarSuffix: '.jpg',
        // 卡牌图片基础路径
        cardImagePath: 'images/cards/',
        // 装备动画基础路径
        equipImagePath: 'images/equip/',
        // 背景图片路径
        backgroundPath: 'images/backgrounds/',
        // 音效路径
        soundPath: 'assets/sounds/',
        // 语音路径
        voicePath: 'assets/sounds/voice/',
        
        // 资源文件名映射
        assets: {
            // 默认暗将
            defaultDarkHero: 'wujiangbeimian.jpg',
            // 卡牌背面
            cardBack: 'kapaibeimian.jpg'
        },
        
        // 装备图标映射（根据装备名称）
        equipIcons: {
            '八卦阵': 'baguazhen.jpg',
            '白银狮子': 'baiyinshizi.jpg',
            '贯石斧': 'guanshihu.jpg',
            '寒冰剑': 'hanbingjian.jpg',
            '青龙偃月刀': 'qinglongyanyuedao.jpg',
            '青釭剑': 'qinggangjian.jpg',
            '丈八蛇矛': 'zhangbasheimao.jpg',
            '朱雀羽扇': 'zhuqueyushan.jpg',
            '方天画戟': 'fangtianhuaji.jpg',
            '麒麟弓': 'qilingong.jpg',
            '藤甲': 'tengjia.jpg',
            '仁王盾': 'renwangdun.jpg'
        },
        
        // 获取武将头像路径
        getHeroAvatar(heroId) {
            return `${this.heroAvatarPath}${heroId}${this.heroAvatarSuffix}`;
        },
        
        // 获取卡牌图片路径
        getCardImage(cardKey) {
            return `${this.cardImagePath}${cardKey}.jpg`;
        },
        
        // 获取装备图片路径
        getEquipImage(equipName) {
            const iconName = this.equipIcons[equipName];
            if (iconName) {
                return `${this.equipImagePath}${iconName}`;
            }
            return null;
        },
        
        // 获取默认暗将图片
        getDefaultDarkHero() {
            return `${this.heroAvatarPath}${this.assets.defaultDarkHero}`;
        },
        
        // 获取卡牌背面图片
        getCardBack() {
            return `${this.cardImagePath}${this.assets.cardBack}`;
        }
    },

    // ==================== 主题配置 ====================
    THEME: {
        name: 'sanguosha-classic',
        colors: {
            primary: '#ffd700',
            secondary: '#d4af37',
            background: '#0a0e1a',
            surface: '#1a0f08',
            text: '#f5f5dc',
            textSecondary: '#aaa',
            danger: '#e74c3c',
            success: '#27ae60',
            warning: '#f39c12',
            info: '#3498db'
        }
    },

    // ==================== 技能动画配置 ====================
    SKILL_ANIMATIONS: {
        // 技能类型配置
        types: {
            active: {
                duration: 2000,
                showAvatar: true,
                showSkillName: true,
                showTargetArrows: true
            },
            passive: {
                duration: 1500,
                showAvatar: false,
                showSkillName: true,
                showTargetArrows: false
            },
            locked: {
                duration: 1500,
                showAvatar: false,
                showSkillName: true,
                showTargetArrows: false
            },
            limited: {
                duration: 2000,
                showAvatar: true,
                showSkillName: true,
                showTargetArrows: true
            },
            awaken: {
                duration: 2000,
                showAvatar: true,
                showSkillName: true,
                showTargetArrows: true
            },
            lord: {
                duration: 2000,
                showAvatar: true,
                showSkillName: true,
                showTargetArrows: true
            }
        },
        
        // 目标箭头配置
        targetArrow: {
            stroke: '#e74c3c',
            strokeWidth: '4',
            dashArray: '10,5',
            opacity: '0.9',
            duration: 1500
        },
        
        // 技能名称显示配置
        skillName: {
            fontSize: '32px',
            fontWeight: 'bold',
            color: '#ffd700',
            textShadow: '3px 3px 6px rgba(0,0,0,0.8)'
        }
    },

    // ==================== 音效配置 ====================
    SOUNDS: {
        // 音效类型
        types: {
            click: 'click.mp3',
            cardDraw: 'card_draw.mp3',
            cardPlay: 'card_play.mp3',
            skill: 'skill.mp3',
            damage: 'damage.mp3',
            heal: 'heal.mp3',
            pindian: 'pindian.mp3',
            judge: 'judge.mp3',
            victory: 'victory.mp3',
            defeat: 'defeat.mp3',
            chainBind: 'chain_bind.mp3',
            chainUnbind: 'chain_unbind.mp3'
        }
    }
};

// 导出为全局变量（兼容浏览器环境）
if (typeof window !== 'undefined') {
    window.UIStyleConfig = UIStyleConfig;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { UIStyleConfig };
}
