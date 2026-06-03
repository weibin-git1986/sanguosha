# 三国杀技能动画系统接口文档

## 概述

技能动画系统为三国杀游戏提供了一套完整的技能发动动画解决方案，支持主动技能、被动技能和锁定技的动画效果，包含目标指向箭头系统和完整的生命周期管理。

## 系统架构

```
SkillAnimationManager
├── 动画队列管理
├── 主动技能动画 (Active)
├── 被动技能动画 (Passive)
├── 锁定技动画 (Locked)
├── 目标指向箭头系统
└── 状态控制 (播放/暂停/停止)
```

## 核心接口

### 1. 初始化技能动画参数

```javascript
/**
 * 初始化技能动画参数
 * @param {Object} params - 动画参数
 * @param {string} params.skillId - 技能ID
 * @param {string} params.skillName - 技能名称
 * @param {Player} params.source - 技能发动者
 * @param {Array<Player>} params.targets - 技能目标列表（可选）
 * @param {string} params.animationType - 动画类型 ('active'|'passive'|'locked')
 * @param {Object} params.options - 额外选项
 * @returns {Object} 动画数据对象
 */
initSkillAnimation(params)
```

**使用示例：**
```javascript
const animationData = game.skillAnimationManager.initSkillAnimation({
    skillId: 'rende',
    skillName: '仁德',
    source: player,
    targets: [targetPlayer1, targetPlayer2],
    animationType: 'active',
    options: {
        showAvatar: true,
        showSkillName: true,
        duration: 2000
    }
});
```

### 2. 触发技能动画播放

```javascript
/**
 * 触发技能动画播放
 * @param {Object} animationData - 动画数据（由initSkillAnimation生成）
 * @returns {Promise} 动画完成后的Promise
 */
playSkillAnimation(animationData)
```

**使用示例：**
```javascript
await game.skillAnimationManager.playSkillAnimation(animationData);
// 动画播放完成后继续执行
```

### 3. 设置技能目标对象

```javascript
/**
 * 设置技能目标对象
 * @param {Object} animationData - 动画数据
 * @param {Array<Player>} targets - 目标列表
 */
setSkillTargets(animationData, targets)
```

**使用示例：**
```javascript
game.skillAnimationManager.setSkillTargets(animationData, [targetPlayer]);
```

### 4. 注册动画完成回调

```javascript
/**
 * 注册动画完成回调
 * @param {string} animationId - 动画ID
 * @param {Function} callback - 回调函数
 */
onAnimationComplete(animationId, callback)
```

**使用示例：**
```javascript
game.skillAnimationManager.onAnimationComplete(animationData.id, (animation) => {
    console.log(`动画 ${animation.skillName} 播放完成`);
});
```

## 便捷接口（Game类）

### showSkillEffect 方法（已升级）

```javascript
/**
 * 显示技能效果（使用新的动画系统）
 * @param {Player} player - 发动技能的玩家
 * @param {string} skillName - 技能名称
 * @param {Object} options - 选项
 * @param {Array<Player>} options.targets - 目标列表
 * @param {string} options.animationType - 强制指定动画类型
 * @param {Object} options.animationOptions - 动画详细选项
 * @param {boolean} options.useNewAnimation - 是否使用新动画系统（默认true）
 */
showSkillEffect(player, skillName, options)
```

**使用示例：**
```javascript
// 基础使用（自动识别技能类型）
game.showSkillEffect(player, '仁德');

// 带目标的技能
game.showSkillEffect(player, '离间', {
    targets: [target1, target2]
});

// 强制指定动画类型
game.showSkillEffect(player, '特殊技能', {
    animationType: 'active',
    animationOptions: {
        duration: 3000,
        showAvatar: true
    }
});

// 使用旧版效果（回退）
game.showSkillEffect(player, '技能', {
    useNewAnimation: false
});
```

## 动画类型说明

### 主动技能 (active)
- **视觉效果**：武将头像放大显示 + 技能名称金色高亮
- **适用场景**：玩家主动发动的技能（如仁德、制衡、离间等）
- **动画时长**：默认2000ms
- **特点**：
  - 武将头像从发动者位置放大弹出
  - 技能名称显示在头像下方，带金色发光效果
  - 支持多目标指向箭头

### 被动技能 (passive)
- **视觉效果**：蓝色浮动文字提示
- **适用场景**：满足条件自动触发的技能（如反馈、刚烈等）
- **动画时长**：1500ms
- **特点**：
  - 简洁的浮动提示
  - 从玩家面板向上浮动消失

### 锁定技 (locked)
- **视觉效果**：紫色发光效果 + 锁定图标
- **适用场景**：强制发动的技能（如咆哮、空城等）
- **动画时长**：1500ms
- **特点**：
  - 带锁定图标🔒的提示
  - 玩家面板边框紫色发光

## 目标指向箭头系统

### 特性
- **箭头样式**：红色虚线箭头，带箭头标记
- **绘制动画**：线条从起点向终点绘制
- **多目标支持**：支持同时指向多个目标
- **自动清理**：动画结束后自动清除

### 视觉效果
```css
- 线条颜色: #e74c3c (红色)
- 线条宽度: 4px
- 线条样式: 虚线 (10px实线 + 5px间隔)
- 箭头标记: 红色三角形
- 发光效果: 红色阴影
```

## 状态控制方法

### 暂停动画
```javascript
game.skillAnimationManager.pause();
```

### 恢复动画
```javascript
game.skillAnimationManager.resume();
```

### 停止所有动画
```javascript
game.skillAnimationManager.stop();
```

## 配置选项

### 全局配置
```javascript
// 更新配置
game.skillAnimationManager.updateConfig({
    activeSkillDuration: 2000,      // 主动技能动画时长
    targetArrowDuration: 1500,      // 目标箭头显示时长
    skillNameDisplayDuration: 1500, // 技能名称显示时长
    easing: 'cubic-bezier(0.4, 0, 0.2, 1)', // 缓动函数
    highPerformanceMode: true       // 高性能模式
});

// 获取当前配置
const config = game.skillAnimationManager.getConfig();
```

### 动画状态常量
```javascript
SkillAnimationManager.states = {
    IDLE: 'idle',           // 空闲
    PLAYING: 'playing',     // 播放中
    PAUSED: 'paused',       // 暂停
    COMPLETED: 'completed'  // 完成
};
```

## 技能数据库支持

系统会自动从 `SKILL_DATABASE` 中读取技能类型信息：

```javascript
// SKILL_DATABASE 中的技能类型映射
SKILL_TYPES = {
    ACTIVE: 'active',    // 主动技
    PASSIVE: 'passive',  // 被动技
    LOCKED: 'locked',    // 锁定技
    LIMITED: 'active',   // 限定技（按主动技处理）
    AWAKEN: 'active',    // 觉醒技（按主动技处理）
    LORD: 'active'       // 主公技（按主动技处理）
}
```

## 响应式适配

系统支持不同屏幕尺寸的自动适配：

| 屏幕宽度 | 头像尺寸 | 技能名称字号 |
|---------|---------|-------------|
| > 768px | 120px   | 32px        |
| 480-768px| 80px   | 20px        |
| < 480px | 60px    | 16px        |

## 性能优化

1. **will-change属性**：对动画元素启用GPU加速
2. **backface-visibility**：防止闪烁问题
3. **动画队列**：避免多个动画同时播放造成卡顿
4. **requestAnimationFrame**：确保流畅的动画帧率
5. **prefers-reduced-motion**：尊重用户的减少动画偏好设置

## 扩展指南

### 添加新的动画类型

1. 在 `executeAnimation` 方法中添加新的case：
```javascript
async executeAnimation(animation) {
    switch (animation.animationType) {
        // ... 现有类型
        case 'custom':
            await this.playCustomSkillAnimation(animation);
            break;
    }
}
```

2. 实现动画方法：
```javascript
async playCustomSkillAnimation(animation) {
    const { source, skillName } = animation;
    // 实现自定义动画逻辑
}
```

3. 添加对应的CSS样式到 `skill-animations.css`

### 替换资源机制

系统预留了资源替换接口，可通过修改 `createActiveSkillElement` 方法实现：

```javascript
createActiveSkillElement(source, skillName, options = {}) {
    // 当前：使用武将头像
    const heroAvatar = sourceEl.querySelector('.hero-avatar');
    
    // 可替换为：使用专用技能图片
    // const skillImage = getSkillImage(skillName);
}
```

## 注意事项

1. **动画队列**：动画按先进先出顺序播放，避免同时触发过多动画
2. **内存管理**：动画元素会自动清理，无需手动移除
3. **兼容性**：旧代码调用 `showSkillEffect` 会自动使用新系统
4. **错误处理**：动画播放失败会静默处理，不影响游戏流程

## 示例代码

### 完整的技能发动流程
```javascript
// 在SkillManager中
async executeRende(game, player, target) {
    // 1. 显示技能动画
    await game.showSkillEffect(player, '仁德', {
        targets: [target]
    });
    
    // 2. 执行技能逻辑
    // ... 给予卡牌等操作
    
    // 3. 更新UI
    game.updateUI();
    return { success: true };
}
```

### 多目标技能
```javascript
// 离间技能
async executeLijian(game, player, target1, target2) {
    await game.showSkillEffect(player, '离间', {
        targets: [target1, target2],
        animationOptions: {
            duration: 2500  // 延长动画时间
        }
    });
    
    // 执行决斗逻辑
    // ...
}
```

---

**文档版本**: 1.0  
**最后更新**: 2026-03-09  
**作者**: AI Assistant
