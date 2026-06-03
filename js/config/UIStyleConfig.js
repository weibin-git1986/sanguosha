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
