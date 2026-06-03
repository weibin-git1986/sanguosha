# AI技能决策升级计划

## 一、技能整理与分类

### 1.1 按效果分类的技能列表

#### 增益类技能（BUFF）

| 效果分类 | 技能名称 | 目标类型 | 触发时机 | AI决策要点 |
|---------|---------|---------|---------|-----------|
| BUFF_HP | 救援、青囊、急救、结姻、涅槃 | ALLY/SELF | 多种 | 对队友/自己使用 |
| BUFF_CARD | 仁德、奸雄、英姿、天妒、遗计、集智、闭月、枭姬、行殇、落英、精策、定品、法恩、黄天 | ALLY/SELF/ANY | 多种 | 给队友牌/自己摸牌 |
| BUFF_ATTACK | 武圣、咆哮、铁骑、裸衣、天义 | SELF | 多种 | 增强攻击能力 |
| BUFF_DEFENSE | 龙胆、护驾、空城、谦逊、流离、帷幕 | SELF | 多种 | 防御保护 |
| BUFF_RANGE | 奇才、马术 | SELF | 距离计算 | 扩大攻击范围 |
| BUFF_SPECIAL | 观星、酒诗 | SELF | 多种 | 特殊效果 |

#### 削弱类技能（DEBUFF）

| 效果分类 | 技能名称 | 目标类型 | 触发时机 | AI决策要点 |
|---------|---------|---------|---------|-----------|
| DEBUFF_HP | 潜袭 | ENEMY | 造成伤害前 | 减少敌人体力上限 |
| DEBUFF_CARD | 反馈、突袭、奇袭、断肠、猛进、灭计 | ENEMY | 多种 | 削减敌人手牌/装备 |
| DEBUFF_ACTION | 国色 | ENEMY | 出牌阶段 | 限制敌人行动 |
| DEBUFF_CONTROL | 放逐、完杀 | ENEMY/ALL | 多种 | 控制敌人行动 |

#### 伤害类技能（DAMAGE）

| 效果分类 | 技能名称 | 目标类型 | 触发时机 | AI决策要点 |
|---------|---------|---------|---------|-----------|
| DAMAGE_DIRECT | 激将、反间、刚烈、雷击、绝策 | ENEMY | 多种 | 对敌人造成伤害 |
| DAMAGE_ELEMENTAL | 雷击 | ENEMY | 使用闪时 | 属性伤害 |
| DAMAGE_AOE | 乱击、乱武、焚城 | ALL/ALL_EXCEPT_SELF | 出牌阶段 | **需评估友军风险** |

#### 控制类技能（CONTROL）

| 效果分类 | 技能名称 | 目标类型 | 触发时机 | AI决策要点 |
|---------|---------|---------|---------|-----------|
| CONTROL_TARGET | 鬼才、离间、鬼道、连环 | ANY/ENEMY | 多种 | 控制目标/判定 |

#### 中性功能类（NEUTRAL_UTILITY）

| 效果分类 | 技能名称 | 目标类型 | 触发时机 | AI决策要点 |
|---------|---------|---------|---------|-----------|
| NEUTRAL_UTILITY | 制衡、悲歌 | SELF/ALLY | 出牌阶段/受伤后 | 根据身份判断 |

### 1.2 按触发时机分类

| 触发时机 | 技能列表 | AI决策位置 |
|---------|---------|-----------|
| phaseUse（出牌阶段） | 仁德、激将、制衡、反间、离间、苦肉、青囊、乱击、天义、结姻、定品、乱武、焚城、绝策、灭计 | `aiPlayPhaseAdvanced()` |
| drawPhase（摸牌阶段） | 英姿、突袭、裸衣 | `aiThink()` 摸牌阶段 |
| afterDamage（受伤后） | 奸雄、反馈、遗计、刚烈、悲歌、放逐 | `handleXxx()` 处理器 |
| cardConvert（卡牌转换） | 武圣、龙胆、奇袭、急救、连环 | 卡牌使用时 |
| cardTarget（成为目标时） | 空城、谦逊、帷幕 | 目标过滤时 |
| beforeJudge（判定前） | 鬼才、鬼道 | 判定时 |
| afterJudge（判定后） | 天妒、颂威 | 判定后 |
| endPhase（结束阶段） | 闭月、精策、绝策 | 回合结束 |

## 二、AI决策逻辑审视结果

### 2.1 已修复的AI决策问题

根据开发经验文档第九章，以下问题已修复：

1. **身份感知问题**：威胁计算、目标选择、救援响应已增加身份判断
2. **弃牌问题**：降低卡牌价值阈值，添加fallback机制
3. **技能使用优化**：模块化技能执行系统，局势感知评估
4. **桃使用规则**：回合内只能对自己使用
5. **悲歌技能**：队友受伤时优先发动
6. **突袭技能**：只选择敌人作为目标

### 2.2 需要审视的AI决策

#### A. 主动技能（phaseUse）

| 技能 | 当前状态 | 问题 | 修复方案 |
|-----|---------|-----|---------|
| 仁德 | 需检查 | 目标选择是否优先队友 | 增加身份判断选择队友 |
| 激将 | 需检查 | 主公技，需确认蜀势力队友 | 检查势力匹配 |
| 制衡 | ✓ | 自身技能，无目标问题 | - |
| 反间 | 需检查 | 目标选择是否优先敌人 | 增加身份判断选择敌人 |
| 离间 | 需检查 | 两名男性目标选择 | 选择两名敌人或敌人和中立 |
| 苦肉 | 需检查 | 自残技能，需安全检查 | 检查HP和是否有桃 |
| 青囊 | 需检查 | 目标选择是否优先队友 | 增加身份判断选择受伤队友 |
| 乱击 | 需检查 | AOE技能，需评估友军风险 | 评估敌友比例 |
| 天义 | 需检查 | 拼点目标选择 | 选择敌人拼点 |
| 结姻 | 需检查 | 男性目标选择 | 选择受伤男性队友 |
| 定品 | 需检查 | 受伤目标选择 | 选择受伤队友 |
| 乱武 | 需检查 | AOE限定技，高风险 | 评估局势后决定 |
| 焚城 | 需检查 | AOE限定技，高风险 | 评估局势后决定 |
| 灭计 | 需检查 | 目标选择 | 选择敌人 |

#### B. 摸牌阶段技能（drawPhase）

| 技能 | 当前状态 | 问题 | 修复方案 |
|-----|---------|-----|---------|
| 英姿 | ✓ | 自身增益，无目标 | - |
| 突袭 | ✓已修复 | 目标选择 | 已修复：只选择敌人 |
| 裸衣 | 需检查 | 是否有杀/决斗 | 检查手牌是否有杀/决斗 |

#### C. 被动技能（afterDamage等）

| 技能 | 当前状态 | 问题 | 修复方案 |
|-----|---------|-----|---------|
| 奸雄 | ✓ | 自身增益 | - |
| 反馈 | 需检查 | 获得伤害来源的牌 | 检查伤害来源是否为敌人 |
| 遗计 | 需检查 | 分配牌给队友 | 优先给队友 |
| 刚烈 | 需检查 | 反击伤害来源 | 检查伤害来源身份 |
| 悲歌 | ✓已修复 | 受伤者身份判断 | 已修复 |
| 放逐 | 需检查 | 翻面目标选择 | 选择敌人翻面 |

## 三、可复用AI决策框架设计

### 3.1 核心设计原则

1. **身份优先原则**：所有目标选择必须先判断身份关系
2. **风险评估原则**：AOE技能必须评估友军风险
3. **收益最大化原则**：根据技能效果类型选择最佳目标
4. **安全检查原则**：自残类技能需要多重安全检查
5. **函数可复用原则**：抽取通用逻辑，避免重复代码

### 3.2 可复用函数设计

#### 3.2.1 统一的目标选择函数

```javascript
// 在 AdvancedAI.js 或新建 SkillAIAdapter.js 中

/**
 * 根据技能目标类型获取有效目标列表
 * @param {Object} skillMeta - 技能元数据
 * @param {Game} game - 游戏实例
 * @param {Object} options - 额外选项
 * @returns {Array<Player>} 有效目标列表
 */
getValidSkillTargets(skillMeta, game, options = {}) {
    const targetType = skillMeta.targetType;
    const alivePlayers = game.players.filter(p => !p.isDead && p !== this.player);
    
    switch (targetType) {
        case SKILL_TARGET_TYPES.SELF:
            return [this.player];
            
        case SKILL_TARGET_TYPES.ALLY:
            return this.getAllies(game, options);
            
        case SKILL_TARGET_TYPES.ENEMY:
            return this.getEnemies(game, options);
            
        case SKILL_TARGET_TYPES.ALL:
            return alivePlayers;
            
        case SKILL_TARGET_TYPES.ANY:
            return alivePlayers;
            
        case SKILL_TARGET_TYPES.CONDITIONAL:
            return this.getConditionalTargets(skillMeta, game, options);
            
        default:
            return alivePlayers;
    }
}

/**
 * 获取盟友列表（可复用）
 * @param {Game} game - 游戏实例
 * @param {Object} options - 筛选选项
 * @returns {Array<Player>} 盟友列表
 */
getAllies(game, options = {}) {
    const { excludeSelf = true, requireInjured = false, requireMale = false, requireFaction = null } = options;
    
    return game.players.filter(p => {
        if (p.isDead) return false;
        if (excludeSelf && p === this.player) return false;
        if (!this.isAlly(game, p)) return false;
        if (requireInjured && p.hp >= p.maxHp) return false;
        if (requireMale && p.gender !== 'male') return false;
        if (requireFaction && p.faction !== requireFaction) return false;
        return true;
    });
}

/**
 * 获取敌人列表（可复用）
 * @param {Game} game - 游戏实例
 * @param {Object} options - 筛选选项
 * @returns {Array<Player>} 敌人列表
 */
getEnemies(game, options = {}) {
    const { requireHand = false, requireEquip = false, requireMale = false, inAttackRange = false } = options;
    
    return game.players.filter(p => {
        if (p.isDead) return false;
        if (p === this.player) return false;
        if (this.isAlly(game, p)) return false;
        if (requireHand && p.hand.length === 0) return false;
        if (requireEquip && !this.hasEquip(p)) return false;
        if (requireMale && p.gender !== 'male') return false;
        if (inAttackRange && !Utils.isInAttackRange(game, this.player, p)) return false;
        return true;
    });
}
```

#### 3.2.2 统一的目标优先级排序函数

```javascript
/**
 * 根据技能效果类型对目标进行优先级排序（可复用）
 * @param {Array<Player>} targets - 目标列表
 * @param {Object} skillMeta - 技能元数据
 * @param {Game} game - 游戏实例
 * @returns {Array<Player>} 排序后的目标列表
 */
sortTargetsByPriority(targets, skillMeta, game) {
    const effectCategory = skillMeta.effectCategory;
    
    const sortedTargets = [...targets];
    
    switch (effectCategory) {
        case SKILL_EFFECT_CATEGORIES.BUFF_HP:
            // 治疗类：优先低血量队友
            sortedTargets.sort((a, b) => {
                const aNeed = a.maxHp - a.hp;
                const bNeed = b.maxHp - b.hp;
                return bNeed - aNeed; // 血量差越大越优先
            });
            break;
            
        case SKILL_EFFECT_CATEGORIES.DEBUFF_CARD:
            // 削牌类：优先手牌多的敌人
            sortedTargets.sort((a, b) => b.hand.length - a.hand.length);
            break;
            
        case SKILL_EFFECT_CATEGORIES.DAMAGE_DIRECT:
        case SKILL_EFFECT_CATEGORIES.DAMAGE_ELEMENTAL:
            // 伤害类：优先低血量敌人（容易击杀）
            sortedTargets.sort((a, b) => a.hp - b.hp);
            break;
            
        case SKILL_EFFECT_CATEGORIES.DEBUFF_CONTROL:
            // 控制类：优先威胁大的敌人
            sortedTargets.sort((a, b) => {
                const aThreat = this.calculateThreat(game, a);
                const bThreat = this.calculateThreat(game, b);
                return bThreat - aThreat;
            });
            break;
            
        default:
            // 默认：按血量排序
            sortedTargets.sort((a, b) => a.hp - b.hp);
    }
    
    return sortedTargets;
}
```

#### 3.2.3 统一的AOE风险评估函数

```javascript
/**
 * AOE技能风险评估（可复用）
 * @param {Object} skillMeta - 技能元数据
 * @param {Game} game - 游戏实例
 * @returns {Object} 评估结果 { shouldUse, netValue, risk, reward }
 */
evaluateAOESkill(skillMeta, game) {
    const alivePlayers = game.players.filter(p => !p.isDead);
    const allies = alivePlayers.filter(p => p !== this.player && this.isAlly(game, p));
    const enemies = alivePlayers.filter(p => !this.isAlly(game, p) && p !== this.player);
    
    // 计算风险：低血量盟友数量
    const alliesAtRisk = allies.filter(p => p.hp <= 2);
    const risk = alliesAtRisk.length * 30 + allies.length * 10;
    
    // 计算收益：低血量敌人数量
    const enemiesAtRisk = enemies.filter(p => p.hp <= 2);
    const reward = enemiesAtRisk.length * 40 + enemies.length * 15;
    
    // 净收益
    const netValue = reward - risk;
    
    // 决策：净收益为正才使用
    const shouldUse = netValue > 0;
    
    return { shouldUse, netValue, risk, reward, alliesAtRisk, enemiesAtRisk };
}
```

#### 3.2.4 统一的自残类技能安全检查函数

```javascript
/**
 * 自残类技能安全检查（可复用）
 * @param {Object} skillMeta - 技能元数据
 * @param {Game} game - 游戏实例
 * @returns {Object} 检查结果 { safe, reason }
 */
checkSelfHarmSafety(skillMeta, game) {
    const hp = this.player.hp;
    const hand = this.player.hand;
    const skillId = skillMeta.id;
    
    // 通用检查：HP过低不使用
    if (hp <= 1) {
        return { safe: false, reason: 'HP过低' };
    }
    
    // 检查是否有桃可以自救
    const hasTao = hand.some(c => c.key === 'tao');
    const hasJijiu = this.player.skills.some(s => s.name === '急救') && 
                     hand.some(c => c.suit === SUITS.HEART || c.suit === SUITS.DIAMOND);
    const canSaveSelf = hasTao || hasJijiu;
    
    // 苦肉特定检查
    if (skillId === 'kurou') {
        if (hp <= 2) {
            return { safe: false, reason: 'HP<=2，苦肉风险过高' };
        }
        if (hp === 3 && !canSaveSelf) {
            return { safe: false, reason: 'HP=3且无自救手段' };
        }
    }
    
    return { safe: true, reason: null };
}
```

#### 3.2.5 统一的技能使用决策函数

```javascript
/**
 * 统一的技能使用决策（可复用）
 * @param {Object} skillMeta - 技能元数据
 * @param {Game} game - 游戏实例
 * @param {Object} evaluation - 局势评估
 * @returns {Object} 决策结果 { shouldUse, targets, value }
 */
decideSkillUsage(skillMeta, game, evaluation) {
    const skillId = skillMeta.id;
    
    // 1. AOE技能特殊处理
    if (skillMeta.effectCategory === SKILL_EFFECT_CATEGORIES.DAMAGE_AOE) {
        const aoeEval = this.evaluateAOESkill(skillMeta, game);
        if (!aoeEval.shouldUse) {
            return { shouldUse: false, reason: aoeEval.reason || 'AOE风险过高' };
        }
        return { shouldUse: true, targets: [], value: aoeEval.netValue };
    }
    
    // 2. 自残类技能安全检查
    if (skillMeta.selfHarm || skillId === 'kurou') {
        const safetyCheck = this.checkSelfHarmSafety(skillMeta, game);
        if (!safetyCheck.safe) {
            return { shouldUse: false, reason: safetyCheck.reason };
        }
    }
    
    // 3. 获取有效目标
    const validTargets = this.getValidSkillTargets(skillMeta, game);
    
    // 4. 检查是否有有效目标（针对需要目标的技能）
    if (skillMeta.targetType !== SKILL_TARGET_TYPES.SELF && validTargets.length === 0) {
        return { shouldUse: false, reason: '无有效目标' };
    }
    
    // 5. 目标排序
    const sortedTargets = this.sortTargetsByPriority(validTargets, skillMeta, game);
    
    // 6. 计算技能价值
    const baseValue = skillMeta.baseValue || 50;
    const identityMultiplier = this.getIdentityMultiplier(skillMeta);
    const situationMultiplier = this.getSituationMultiplier(skillMeta, evaluation);
    const value = baseValue * identityMultiplier * situationMultiplier;
    
    return { shouldUse: true, targets: sortedTargets, value };
}
```

### 3.3 需要修改的文件

1. **js/ai/AdvancedAI.js** 或新建 **js/ai/SkillAIAdapter.js**
   - 添加上述可复用函数
   - 完善目标选择逻辑

2. **js/core/Player.js**
   - `aiPlayPhaseAdvanced()` - 调用可复用函数
   - `aiThink()` - 摸牌阶段技能调用

3. **js/managers/SkillManager.js**
   - 各技能处理器调用可复用函数
   - `executeXxx()` 方法使用统一逻辑

4. **js/core/Game.js**
   - 被动技能触发时调用可复用函数

### 3.4 技能AI决策升级清单

#### 高优先级（影响游戏体验）

- [ ] 仁德 - 使用 `getAllies()` 获取队友，优先给牌
- [ ] 青囊 - 使用 `getAllies({ requireInjured: true })` 获取受伤队友
- [ ] 结姻 - 使用 `getAllies({ requireInjured: true, requireMale: true })`
- [ ] 反间 - 使用 `getEnemies()` 获取敌人
- [ ] 离间 - 使用 `getEnemies({ requireMale: true })` 获取两名男性
- [ ] 苦肉 - 使用 `checkSelfHarmSafety()` 安全检查
- [ ] 乱击 - 使用 `evaluateAOESkill()` 风险评估
- [ ] 乱武 - 使用 `evaluateAOESkill()` 风险评估
- [ ] 焚城 - 使用 `evaluateAOESkill()` 风险评估
- [ ] 天义 - 使用 `getEnemies()` 获取拼点目标

#### 中优先级（优化AI行为）

- [ ] 反馈 - 使用 `isAlly()` 确认伤害来源为敌人
- [ ] 遗计 - 使用 `getAllies()` 优先给队友分配牌
- [ ] 刚烈 - 使用 `isAlly()` 确认伤害来源为敌人
- [ ] 放逐 - 使用 `getEnemies()` 获取翻面目标
- [ ] 定品 - 使用 `getAllies({ requireInjured: true })`
- [ ] 灭计 - 使用 `getEnemies()` 获取目标
- [ ] 裸衣 - 检查手牌是否有杀/决斗

#### 低优先级（已有基础实现）

- [ ] 激将 - 主公技检查
- [ ] 国色 - 目标选择
- [ ] 连环 - 目标选择

## 四、测试验证计划

### 4.1 测试场景

1. **身份模式测试**
   - 主公/忠臣技能使用是否正确
   - 反贼技能使用是否正确
   - 内奸技能使用是否正确

2. **技能组合测试**
   - 多个技能同时可用时的优先级
   - 技能与卡牌使用的协调

3. **边缘情况测试**
   - 濒死状态下的技能使用
   - 无目标可用时的处理

### 4.2 验证标准

- AI不对队友使用伤害/削弱技能
- AI优先对队友使用增益技能
- AOE技能使用前评估友军风险
- 自残类技能有安全检查
- 可复用函数被正确调用

## 五、实施时间表

| 阶段 | 内容 | 预计工作量 |
|-----|------|-----------|
| 阶段1 | 创建可复用函数框架 | 基础工作 |
| 阶段2 | 高优先级技能升级 | 主要工作 |
| 阶段3 | 中优先级技能升级 | 次要工作 |
| 阶段4 | 低优先级技能优化 | 收尾工作 |
| 阶段5 | 测试验证 | 验证工作 |
| 阶段6 | 更新开发经验文档 | 文档工作 |
