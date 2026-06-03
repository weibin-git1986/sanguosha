// ============================================
// 资源管理器 - 统一管理图片、动画、音频等资源
// ============================================

class AssetManager {
    constructor() {
        // 资源缓存
        this.cache = {
            images: new Map(),
            audio: new Map(),
            preloaded: new Set()
        };

        // 预加载状态
        this.preloadStatus = {
            total: 0,
            loaded: 0,
            failed: 0
        };

        // 资源路径配置
        this.config = null;

        // 初始化状态
        this.initialized = false;
    }

    /**
     * 初始化资源管理器
     * @param {Object} config - 配置对象，通常是 UIStyleConfig
     */
    init(config) {
        if (this.initialized) {
            console.warn('AssetManager 已初始化');
            return;
        }

        this.config = config || window.UIStyleConfig;
        this.initialized = true;

        console.log('AssetManager 初始化成功');
    }

    // ============================================
    // 图片资源管理
    // ============================================

    /**
     * 获取武将头像路径
     * @param {string} heroId - 武将ID
     * @returns {string} 图片路径
     */
    getHeroAvatar(heroId) {
        if (!this.config) {
            console.warn('AssetManager 未初始化');
            return `images/heroes/${heroId}.jpg`;
        }
        return this.config.RESOURCES.getHeroAvatar(heroId);
    }

    /**
     * 获取卡牌图片路径
     * @param {string} cardKey - 卡牌Key
     * @returns {string} 图片路径
     */
    getCardImage(cardKey) {
        if (!this.config) {
            return `images/cards/${cardKey}.jpg`;
        }
        return this.config.RESOURCES.getCardImage(cardKey);
    }

    /**
     * 获取装备图片路径
     * @param {string} equipName - 装备名称
     * @returns {string|null} 图片路径
     */
    getEquipImage(equipName) {
        if (!this.config) {
            return `images/equip/${equipName}.jpg`;
        }
        return this.config.RESOURCES.getEquipImage(equipName);
    }

    /**
     * 获取默认暗将图片路径
     * @returns {string} 图片路径
     */
    getDefaultDarkHero() {
        if (!this.config) {
            return 'images/heroes/wujiangbeimian.jpg';
        }
        return this.config.RESOURCES.getDefaultDarkHero();
    }

    /**
     * 获取卡牌背面图片路径
     * @returns {string} 图片路径
     */
    getCardBack() {
        if (!this.config) {
            return 'images/cards/kapaibeimian.jpg';
        }
        return this.config.RESOURCES.getCardBack();
    }

    /**
     * 预加载图片
     * @param {string} url - 图片URL
     * @param {string} key - 缓存键
     * @returns {Promise<HTMLImageElement>} 图片元素
     */
    preloadImage(url, key) {
        return new Promise((resolve, reject) => {
            // 检查是否已缓存
            if (this.cache.images.has(key)) {
                resolve(this.cache.images.get(key));
                return;
            }

            const img = new Image();

            img.onload = () => {
                this.cache.images.set(key, img);
                this.preloadStatus.loaded++;
                this.cache.preloaded.add(key);
                resolve(img);
            };

            img.onerror = (err) => {
                this.preloadStatus.failed++;
                console.warn(`图片加载失败: ${url}`, err);
                reject(err);
            };

            img.src = url;
        });
    }

    /**
     * 批量预加载武将头像
     * @param {string[]} heroIds - 武将ID列表
     * @param {Function} onProgress - 进度回调
     * @returns {Promise<PromiseSettledResult<HTMLImageElement>[]>} 加载结果
     */
    async preloadHeroAvatars(heroIds, onProgress) {
        const promises = heroIds.map(heroId => {
            const url = this.getHeroAvatar(heroId);
            return this.preloadImage(url, `hero_${heroId}`);
        });

        this.preloadStatus.total = promises.length;

        return Promise.allSettled(promises).then(results => {
            results.forEach((result, index) => {
                if (onProgress) {
                    const progress = (index + 1) / results.length;
                    onProgress(progress, results[index]);
                }
            });
            return results;
        });
    }

    /**
     * 从缓存获取图片
     * @param {string} key - 缓存键
     * @returns {HTMLImageElement|undefined} 图片元素
     */
    getCachedImage(key) {
        return this.cache.images.get(key);
    }

    // ============================================
    // 动画资源管理
    // ============================================

    /**
     * 获取动画持续时间
     * @param {string} animationType - 动画类型
     * @returns {number} 持续时间(毫秒)
     */
    getAnimationDuration(animationType) {
        if (!this.config) return 300;

        const durations = this.config.ANIMATIONS.durations;
        return durations[animationType] || durations.normal || 300;
    }

    /**
     * 获取动画缓动函数
     * @param {string} easingType - 缓动类型
     * @returns {string} CSS 缓动函数
     */
    getEasing(easingType) {
        if (!this.config) return 'ease-out';

        const easings = this.config.ANIMATIONS.easings;
        return easings[easingType] || easings.standard || 'ease-out';
    }

    /**
     * 获取动画关键帧名称
     * @param {string} animationKey - 动画键
     * @returns {string} CSS 关键帧名称
     */
    getAnimationKeyframe(animationKey) {
        if (!this.config) return animationKey;

        const keyframes = this.config.ANIMATIONS.keyframes;
        return keyframes[animationKey] || animationKey;
    }

    /**
     * 播放元素动画
     * @param {HTMLElement} element - DOM元素
     * @param {string} animationName - 动画名称
     * @param {number} duration - 持续时间(毫秒)
     * @returns {Promise<void>} 动画完成 Promise
     */
    playElementAnimation(element, animationName, duration) {
        return new Promise((resolve) => {
            const keyframe = this.getAnimationKeyframe(animationName);
            const animDuration = duration || this.getAnimationDuration(animationName);

            element.style.animation = `${keyframe} ${animDuration}ms ${this.getEasing('easeOut')} forwards`;

            const handler = (event) => {
                if (event.target === element) {
                    element.removeEventListener('animationend', handler);
                    element.style.animation = '';
                    resolve();
                }
            };
            element.addEventListener('animationend', handler);
        });
    }

    // ============================================
    // 势力颜色管理
    // ============================================

    /**
     * 获取势力颜色
     * @param {string} faction - 势力
     * @param {string} type - 颜色类型
     * @returns {string} 颜色值
     */
    getFactionColor(faction, type = 'primary') {
        if (!this.config) {
            const colors = {
                shu: '#922b21',
                wei: '#2c3e50',
                wu: '#196f3d',
                qun: '#6c3483'
            };
            return colors[faction] || '#8b4513';
        }
        return this.config.FACTION.getFactionColor(faction, type);
    }

    /**
     * 获取势力样式对象
     * @param {string} faction - 势力
     * @returns {Object} CSS 样式对象
     */
    getFactionStyle(faction) {
        if (!this.config) {
            return {
                backgroundColor: this.getFactionColor(faction),
                color: '#fff'
            };
        }
        return this.config.FACTION.getFactionStyle(faction);
    }

    // ============================================
    // 资源清理
    // ============================================

    /**
     * 清理所有缓存
     */
    clearCache() {
        this.cache.images.clear();
        this.cache.audio.clear();
        this.cache.preloaded.clear();
        this.preloadStatus = {
            total: 0,
            loaded: 0,
            failed: 0
        };
        console.log('AssetManager 缓存已清理');
    }

    /**
     * 获取预加载状态
     * @returns {Object} 状态信息
     */
    getPreloadStatus() {
        return {
            ...this.preloadStatus,
            percent: this.preloadStatus.total > 0
                ? Math.round((this.preloadStatus.loaded / this.preloadStatus.total) * 100)
                : 0
        };
    }
}

// 导出为全局变量（兼容浏览器环境）
const assetManager = new AssetManager();

if (typeof window !== 'undefined') {
    window.AssetManager = AssetManager;
    window.assetManager = assetManager;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AssetManager, assetManager };
}
