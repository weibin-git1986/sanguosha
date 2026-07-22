// 动画队列管理器（最小骨架）
// 仅负责"动画队列是否清空"的等待契约（waitForQueueEmpty）
// 以及 AI 操作延时（aiActionDelay）。具体的 dispatch 转发已废弃。

class AnimationManager {
    constructor(game) {
        this.game = game;
        this.animationQueue = [];
        this.isPlaying = false;
        this.isPaused = false;
        this.pauseCallbacks = [];
        this.defaultDelay = 300;
        // 从 ANIMATION_CONFIG 读取 AI 动作延时（单一真相源，避免硬编码）
        this.aiActionDelay = (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.AI_ACTION_DELAY) || 800;
        this.lastActionTime = 0;
    }

    /**
     * 等待动画队列清空
     * 当队列空且不在播放时立即返回；否则挂起到回调被消费
     * 7 处真实 caller：Player.js × 4、Game.js × 3（multi-target 等待点）
     */
    async waitForQueueEmpty() {
        if (this.animationQueue.length === 0 && !this.isPlaying) {
            return;
        }
        return new Promise(resolve => {
            this.pauseCallbacks.push(resolve);
        });
    }

    isQueueEmpty() {
        return this.animationQueue.length === 0 && !this.isPlaying;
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
