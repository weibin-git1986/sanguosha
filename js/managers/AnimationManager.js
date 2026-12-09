// 动画队列管理器
// 职责：
//   1. 跟踪正在执行的动画 Promise（track），提供"动画队列是否清空"的等待契约（waitForQueueEmpty）
//   2. AI 操作延时（aiActionDelay）
// 设计原则：
//   - 入口统一：所有动画通过 track(promise) 注册到本管理器，便于 _processActionQueue 等待动画完成
//   - 责权明确：本类只管"动画是否在执行"，不管具体动画内容（具体动画由 SkillAnimationManager 负责）
//   - 不硬编码：延时从 ANIMATION_CONFIG 读取

class AnimationManager {
    constructor(game) {
        this.game = game;
        // 兼容旧字段（部分代码仍读取 animationQueue / isPlaying）
        this.animationQueue = [];
        this.isPlaying = false;
        this.isPaused = false;
        this.pauseCallbacks = [];
        this.defaultDelay = 300;
        // 从 ANIMATION_CONFIG 读取 AI 动作延时（单一真相源，避免硬编码）
        this.aiActionDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.AI_ACTION_DELAY) || 800;
        this.lastActionTime = 0;

        // 真实动画跟踪：存放正在执行的动画 Promise
        // 设计理由：原 animationQueue/isPlaying 永远为空/false，导致 waitForQueueEmpty 永远立即返回，
        //          _processActionQueue 中的等待检查失效，引发动画时序错乱（Bug6 根因）
        this._activeAnimations = new Set();
        this._waiters = [];
    }

    /**
     * 跟踪一个动画 Promise，使其纳入统一管理
     * 调用时机：SkillAnimationManager 等动画方法启动动画时调用
     * @param {Promise|null|undefined} promise - 动画 Promise（若非 Promise 则忽略）
     * @returns {Promise} 原始 promise（便于链式调用）
     */
    track(promise) {
        if (!promise || typeof promise.then !== 'function') {
            return promise;
        }
        this._activeAnimations.add(promise);
        // 动画完成（无论成功/失败）后从活跃集合移除，并通知等待者
        // 注意：finally 之后必须 catch，否则动画内部抛错会变成 unhandled rejection
        promise.finally(() => {
            this._activeAnimations.delete(promise);
            if (this._activeAnimations.size === 0 && this._waiters.length > 0) {
                this._notifyWaiters();
            }
        }).catch(() => {});
        return promise;
    }

    /**
     * 通知所有等待者队列已清空
     */
    _notifyWaiters() {
        while (this._waiters.length > 0) {
            const callback = this._waiters.shift();
            callback();
        }
    }

    /**
     * 等待动画队列清空
     * 当队列空且不在播放时立即返回；否则挂起直到所有跟踪的动画完成
     * 调用方：GameNetworkAdapter._processActionQueue（每个事件处理后等待）、Player.js × 4、Game.js × 3
     */
    async waitForQueueEmpty() {
        if (this._activeAnimations.size === 0 && !this.isPlaying) {
            return;
        }
        // 兜底超时：任一动画 Promise 因异常/后台标签页暂停而未 settle 时，
        // 不能让整个事件流永久阻塞（表现为界面“卡住不动”）
        const timeout = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ANIMATION_QUEUE_WAIT_TIMEOUT) || 8000;
        return new Promise(resolve => {
            let settled = false;
            const finish = () => {
                if (settled) return;
                settled = true;
                resolve();
            };
            this._waiters.push(finish);
            setTimeout(() => {
                if (this._activeAnimations.size > 0) {
                    console.warn('[AnimationManager] 等待动画队列超时，强制放行。残留动画数:', this._activeAnimations.size);
                }
                finish();
            }, timeout);
        });
    }

    /**
     * 队列是否清空
     * 兼容旧代码（_processActionQueue 中的检查）
     */
    isQueueEmpty() {
        return this._activeAnimations.size === 0 && !this.isPlaying;
    }

    _resolvePauseCallbacks() {
        while (this.pauseCallbacks.length > 0) {
            const callback = this.pauseCallbacks.shift();
            callback();
        }
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AnimationManager };
}
