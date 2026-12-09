// 技能管理器模块

function getHandlerClassGlobal(skillId) {
    // 优先使用 SkillRegistry（统一注册中心）
    if (typeof skillRegistry !== 'undefined' && skillRegistry.hasHandlerClass(skillId)) {
        return skillRegistry.getHandlerClass(skillId);
    }
    // 回退到全局查找（向后兼容）
    const upperFirst = skillId.charAt(0).toUpperCase() + skillId.slice(1);
    const handlerName = upperFirst + 'Handler';
    if (typeof window !== 'undefined' && window[handlerName]) {
        return window[handlerName];
    }
    if (typeof global !== 'undefined' && global[handlerName]) {
        return global[handlerName];
    }
    return null;
}

function createHandlerAdapter(HandlerClass, skillMeta, game) {
    return async function(playerOrContext, skill, context) {
        let actualPlayer = playerOrContext;
        let actualContext = context;
        if (playerOrContext && !(playerOrContext instanceof Player) && playerOrContext.player) {
            actualPlayer = playerOrContext.player;
            actualContext = playerOrContext;
        }
        const handler = new HandlerClass(skillMeta, actualPlayer, game);
        return await handler.invoke(actualContext);
    };
}

class SkillManager {
    constructor(game) {
        this.game = game;
        this.skillHandlers = new Map();
        this.skillHooks = new Map();
        this.handlerFactory = null;
        // M-1 修复：name→id 反向索引（动态构建，避免与 SKILL_DATABASE 不同步）
        this._nameToId = new Map();
        // 确保 SkillRegistry 已注册所有 Handler 类（单一真相源）
        if (typeof skillRegistry !== 'undefined') {
            skillRegistry.registerAllHandlerClasses();
        }
        this.initDefaultHandlers();
        this._buildNameIndex();
        this.autoRegisterHooks();
    }

    /**
     * M-1 修复：从 SKILL_DATABASE 动态构建 name→id 反向索引。
     * 替代原 22 行硬编码 nameToId 对象。
     * 支持中文名、英文 id、拼音别名（SKILL_DATABASE 中存在的所有 key）。
     */
    _buildNameIndex() {
        this._nameToId = new Map();
        if (typeof SKILL_DATABASE === 'undefined') return;
        for (const skillId of Object.keys(SKILL_DATABASE)) {
            const meta = SKILL_DATABASE[skillId];
            if (!meta) continue;
            // 注册中文名
            if (meta.name) this._nameToId.set(meta.name, skillId);
            // 注册 id 自身（向后兼容）
            this._nameToId.set(skillId, skillId);
        }
    }

    initHandlerFactory() {
        if (!this.handlerFactory && typeof HandlerFactory !== 'undefined') {
            this.handlerFactory = new HandlerFactory(this.game);
        }
        return this.handlerFactory;
    }
    
    initDefaultHandlers() {
        const SKILL_META_MAP = typeof SKILL_DATABASE !== 'undefined' ? SKILL_DATABASE : {};

        const registerSkill = (skillId, handler) => {
            this.skillHandlers.set(skillId, handler);
        };

        const registerHandler = (skillId, HandlerClass) => {
            const skillMeta = SKILL_META_MAP[skillId] || { id: skillId, name: skillId };
            const adapter = createHandlerAdapter(HandlerClass, skillMeta, this.game);
            this.skillHandlers.set(skillId, adapter);
        };

        // I-6 修复：handlers 列表从 SkillRegistry 单一数据源驱动，删除 65 行硬编码。
        // 新增/删除技能只需要改 SkillRegistry.registerHandlerClass（共享 heroes.js 也已统一）。
        // cardLost 是非技能事件（卡牌丢失），独立保留。
        const specialNonSkillIds = ['cardLost'];
        const handlerEntries = (typeof skillRegistry !== 'undefined' && skillRegistry.getAllHandlerClasses)
            ? skillRegistry.getAllHandlerClasses()
            : [];
        for (const [skillId, HandlerClass] of handlerEntries) {
            if (HandlerClass) {
                registerHandler(skillId, HandlerClass);
            } else {
                const methodName = `handle${skillId.charAt(0).toUpperCase() + skillId.slice(1)}`;
                if (this[methodName]) {
                    registerSkill(skillId, this[methodName].bind(this));
                }
            }
        }
        // 注册 cardLost 等特殊事件
        for (const skillId of specialNonSkillIds) {
            const methodName = `handle${skillId.charAt(0).toUpperCase() + skillId.slice(1)}`;
            if (this[methodName]) {
                registerSkill(skillId, this[methodName].bind(this));
            }
        }

        const allRegisteredIds = new Set([
            ...handlerEntries.map(([id]) => id),
            ...specialNonSkillIds
        ]);

        const syncOnlyTriggers = ['distanceBonus'];
        for (const skillId of allRegisteredIds) {
            const skillMeta = SKILL_META_MAP[skillId];
            if (!skillMeta) continue;
            if (syncOnlyTriggers.includes(skillMeta.trigger)) {
                const methodName = `handle${skillId.charAt(0).toUpperCase() + skillId.slice(1)}`;
                if (this[methodName]) {
                    this.skillHandlers.set(skillId, this[methodName].bind(this));
                }
            }
        }
    }
    
    registerHandler(skillId, handler) {
        this.skillHandlers.set(skillId, handler);
    }
    
    getHandler(skillId) {
        return this.skillHandlers.get(skillId);
    }
    
    registerSkillHook(eventType, skillId, config) {
        if (!this.skillHooks.has(eventType)) {
            this.skillHooks.set(eventType, []);
        }
        this.skillHooks.get(eventType).push({
            skillId,
            ...config
        });
    }
    
    getHooksForEvent(eventType) {
        return this.skillHooks.get(eventType) || [];
    }
    
    playerHasSkill(player, skillId) {
        return player.skills.some(s => this.getSkillId(s.name) === skillId);
    }
    
    getPlayerSkill(player, skillId) {
        const skill = player.skills.find(s => this.getSkillId(s.name) === skillId);
        if (!skill) return null;

        if (player.isDualHeroMode) {
            if (!player.canUseSkill(skill)) {
                return null;
            }
            // 锁定技自动亮将：亮将时机=触发时机（对齐服务端 HeroStateSystem.revealHiddenSkillIfNeeded）
            this.ensureSkillRevealed(player, skill);
        }
        return skill;
    }

    /**
     * 获取玩家技能实例；若技能因暗将未亮将被 getPlayerSkill 拦截，
     * 先询问玩家是否亮将，亮将成功后再返回技能实例。
     *
     * 用于"先判定技能拥有者是否存在"的流程（如判定阶段的鬼才/鬼道）。
     * 联机模式返回 null：亮将/发动由服务端驱动，客户端不重复询问。
     *
     * @returns {Promise<Object|null>}
     */
    async getPlayerSkillWithReveal(player, skillId, game) {
        const existing = this.getPlayerSkill(player, skillId);
        if (existing) return existing;

        const g = game || this.game;
        if (!g || g.isOnlineMode || player.isRemote) return null;

        const skillObj = player.skills.find(s => this.getSkillId(s.name) === skillId);
        if (!skillObj) return null;

        const revealed = await this.askRevealForSkill(player, skillObj, g);
        return revealed ? this.getPlayerSkill(player, skillId) : null;
    }

    /**
     * 锁定技暗将自动亮将（亮将时机=触发时机）。
     * 仅当 skill 来自暗将武将且 revealBehavior='auto' 时，立即调 game.revealHeroBySlot 亮将。
     * 非锁定技（revealBehavior='prompt'）由各入口（activateSkill / askRevealForSkill）走询问流程，
     * 不走此自动路径。
     */
    ensureSkillRevealed(player, skill) {
        if (!player.isDualHeroMode || !skill) return;
        // 双武将同名技能：另一武将已亮将持有同名技能时无需再亮将
        if (typeof player.hasRevealedHeroWithSkill === 'function' && player.hasRevealedHeroWithSkill(skill.name)) return;
        const heroInfo = player.heroes.find(h => h.key === skill.heroKey);
        if (!heroInfo || heroInfo.status !== HERO_STATUS.HIDDEN) return;

        const skillMeta = typeof SKILL_DATABASE !== 'undefined'
            ? SKILL_DATABASE[this.getSkillId(skill.name)]
            : null;
        // 锁定技 / revealBehavior='auto' 自动生效技 → 自动亮将（亮将时机=触发时机）
        if (!skillMeta) return;
        const isAutoReveal = skillMeta.type === SKILL_TYPES.LOCKED || skillMeta.revealBehavior === 'auto';
        if (!isAutoReveal) return;

        if (!this.game) return;

        // 服务端对应入口：HeroStateSystem.revealHiddenSkillIfNeeded(player, skillName)
        if (this.game.isOnlineMode) {
            // 联机模式：发 reveal_hero 给服务端 + 乐观更新本地状态
            // socket.io 保证同一连接消息顺序，reveal_hero 先于后续 use_skill 到达
            if (this.game.networkAdapter && typeof this.game.networkAdapter.sendRevealHero === 'function') {
                this.game.networkAdapter.sendRevealHero(heroInfo.slot);
            }
            player.revealHero(heroInfo.slot, this.game);
        } else if (typeof this.game.revealHeroBySlot === 'function') {
            // 单机模式：revealHeroBySlot 含动画、首亮奖励、分队检查
            this.game.revealHeroBySlot(player.id, heroInfo.slot);  // 不 await，动画异步播放
        }
    }
    
    /**
     * 统一的目标过滤机制
     * @param {Object} card - 使用的卡牌
     * @param {Player} source - 使用卡牌的玩家
     * @param {Array<Player>} potentialTargets - 潜在目标列表
     * @returns {Array<Player>} 过滤后的有效目标列表
     */
    filterTargets(card, source, potentialTargets) {
        if (!potentialTargets || potentialTargets.length === 0) {
            return [];
        }
        
        let filteredTargets = [...potentialTargets];
        
        // 遍历所有技能的目标过滤钩子
        const targetFilterHooks = this.getHooksForEvent(EVENT_TYPES.CARD_TARGET);
        
        for (const hook of targetFilterHooks) {
            const handler = this.getHandler(hook.skillId);
            if (!handler) continue;
            
            const result = handler({ 
                card, 
                source, 
                targets: filteredTargets,
                game: this.game 
            });
            
            if (result && result.filteredTargets) {
                filteredTargets = result.filteredTargets;
            }
            
            if (result && result.cancelled) {
                return [];
            }
        }
        
        return filteredTargets;
    }
    
    autoRegisterHooks() {
        if (typeof SKILL_DATABASE === 'undefined') return;

        // 闭月：SKILL_DATABASE 声明了 trigger='endPhase'，但该技能没有 HandlerClass。
        // 若不在此处补一个方法级 handler，autoRegisterHooks 会注册 handler=undefined 的空 hook，
        // 导致结束阶段【闭月】静默不发动（表现：技能存在但从不摸牌）。
        if (!this.skillHandlers.has('biyue') && typeof this.handleBiyue === 'function') {
            this.skillHandlers.set('biyue', this.handleBiyue.bind(this));
        }

        // 潜袭：技能实现为 SkillManager.handleQianxi 方法（不在 SkillRegistry 的 Handler 类列表中），
        // 若不在此处补注册，autoRegisterHooks 会注册 handler=undefined 的空 hook，
        // 导致单机【潜袭】静默不触发。
        if (!this.skillHandlers.has('qianxi') && typeof this.handleQianxi === 'function') {
            this.skillHandlers.set('qianxi', this.handleQianxi.bind(this));
        }
        
        const triggerToEvent = {
            'afterDamage': EVENT_TYPES.DAMAGE_AFTER,
            'beforeDamage': EVENT_TYPES.DAMAGE_BEFORE,
            // 客户端无独立 beforeShaHit 时点：Player.takeDamage 在【杀】闪避判定后、扣血前 emit DAMAGE_BEFORE，
            // 与服端 beforeShaHit 语义等价（潜袭）
            'beforeShaHit': EVENT_TYPES.DAMAGE_BEFORE,
            'drawPhase': 'game:drawOn',
            'afterJudge': EVENT_TYPES.JUDGE_AFTER,
            'beforeJudge': EVENT_TYPES.JUDGE_BEFORE,
            'startPhase': 'game:turnStartBefore',
            'endPhase': 'game:turnEndBefore',
            'cardConvert': EVENT_TYPES.CARD_CONVERT,
            'cardTarget': EVENT_TYPES.CARD_TARGET,
            'loseLastHand': EVENT_TYPES.LOSE_LAST_HAND,
            'distanceBonus': EVENT_TYPES.DISTANCE_BONUS,
            'becomeTarget': EVENT_TYPES.BECOME_TARGET,
            'useShan': EVENT_TYPES.USE_SHAN,
            'death': EVENT_TYPES.PLAYER_DIE,
            'otherDeath': EVENT_TYPES.PLAYER_DIE,
            'discardCard': EVENT_TYPES.CARD_DISCARD_BEFORE,
            'onDemand': EVENT_TYPES.ON_DEMAND,
            'shaLimit': EVENT_TYPES.SHA_LIMIT,
            'needShan': EVENT_TYPES.NEED_SHAN,
            'cardEffect': EVENT_TYPES.CARD_EFFECT,
            'distanceLimit': EVENT_TYPES.DISTANCE_LIMIT,
            'afterTarget': EVENT_TYPES.SHA_USE_BEFORE,
            'healBonus': EVENT_TYPES.HEAL_BONUS,
            'useTrick': EVENT_TYPES.USE_TRICK,
            'lord': EVENT_TYPES.LORD_SKILL,
            'phaseUse': EVENT_TYPES.PHASE_USE,
            'equipChange': EVENT_TYPES.EQUIP_LOSE,
            'flipOrChain': EVENT_TYPES.FLIP_OR_CHAIN,
            'shaDodged': EVENT_TYPES.SHA_DODGED,
            'cardLost': EVENT_TYPES.CARD_LOST,
        };
        
        Object.values(SKILL_DATABASE).forEach(skillMeta => {
            const trigger = skillMeta.trigger;
            const skillId = skillMeta.id;
            const eventType = triggerToEvent[trigger];
            
            if (eventType) {
                this.registerSkillHook(eventType, skillId, {
                    handler: this.getHandler(skillId),
                    priority: skillMeta.priority || 3
                });
            }
        });
        
        // 手动注册cardLost事件处理器（不在SKILL_DATABASE中）
        this.registerSkillHook(EVENT_TYPES.CARD_LOST, 'cardLost', {
            handler: this.getHandler('cardLost'),
            priority: 3
        });
        
        this.registerHooksToEventManager();
    }
    
    registerHooksToEventManager() {
        if (typeof eventManager === 'undefined') return;

        this.skillHooks.forEach((hooks, eventType) => {
            eventManager.on(eventType, async (context) => {
                const results = await this._dispatchHooks(eventType, hooks, context);
                return results.length > 0 ? results : undefined;
            });
        });
    }

    /**
     * 解析某个 hook 在当前时点应由哪位玩家触发，以及该玩家技能是否已可用（已亮将）。
     * @returns {{ skillCheck: boolean, skillPlayer: Object|null }}
     */
    _resolveHookSkillCheck(eventType, hook, context) {
        if (eventType === EVENT_TYPES.DISTANCE_BONUS) {
            return { skillCheck: !!(context.from && this.getPlayerSkill(context.from, hook.skillId)), skillPlayer: context.from || null };
        }
        if (eventType === EVENT_TYPES.CARD_LOST || eventType === EVENT_TYPES.CARD_DISCARD_BEFORE) {
            // 这两个时点没有固定技能拥有者，由 handler 内部自行判定
            return { skillCheck: true, skillPlayer: null };
        }
        if (eventType === EVENT_TYPES.CARD_TARGET && hook.skillId === 'qianxun') {
            return { skillCheck: !!(context.target && this.getPlayerSkill(context.target, hook.skillId)), skillPlayer: context.target || null };
        }
        if (eventType === EVENT_TYPES.DAMAGE_BEFORE && hook.skillId === 'qianxi') {
            return { skillCheck: !!(context.source && this.getPlayerSkill(context.source, hook.skillId)), skillPlayer: context.source || null };
        }
        return { skillCheck: !!(context.player && this.getPlayerSkill(context.player, hook.skillId)), skillPlayer: context.player || null };
    }

    /**
     * 档 2：时点触发型非锁定技的暗将亮将询问。
     * 官方规则——技能未亮将时不发挥作用，但满足触发条件时玩家可选择发动并亮将，
     * 因此不能像档 3（纯主动技）那样直接跳过。
     *
     * 联机模式跳过：亮将由服务端驱动（response_required / reveal_hero_prompt），
     * 客户端本地 hook 分发不做本地询问，避免与服务端重复弹窗。
     */
    async _tryRevealForHiddenSkill(skillPlayer, skillId, context) {
        if (!skillPlayer || !skillPlayer.isDualHeroMode) return false;
        const activeGame = context.game || this.game || (typeof game !== 'undefined' ? game : null);
        if (!activeGame || activeGame.isOnlineMode || skillPlayer.isRemote) return false;
        const skillObj = skillPlayer.skills.find(s => this.getSkillId(s.name) === skillId);
        if (!skillObj) return false;
        if (!this.checkNeedRevealForSkill(skillPlayer, skillObj)) return false;
        return await this.askRevealForSkill(skillPlayer, skillObj, activeGame);
    }

    /**
     * 技能 hook 统一异步分发入口。
     * eventManager 监听与 triggerHooks 共用同一实现，避免两条链路行为不一致
     * （修复：eventManager 链路缺少档 2 亮将询问，导致暗将奸雄/反馈/刚烈/遗计/雷击等
     *  时点触发型非锁定技被静默跳过，表现为"技能不触发"）。
     */
    async _dispatchHooks(eventType, hooks, context) {
        const results = [];
        const sortedHooks = [...hooks].sort((a, b) => (b.priority || 0) - (a.priority || 0));

        for (const hook of sortedHooks) {
            const { skillCheck, skillPlayer } = this._resolveHookSkillCheck(eventType, hook, context);
            let allowed = !!skillCheck;
            if (!allowed) {
                allowed = await this._tryRevealForHiddenSkill(skillPlayer, hook.skillId, context);
            }
            if (!allowed) {
                continue;
            }

            if (hook.condition && !hook.condition(context)) {
                continue;
            }

            if (hook.handler) {
                try {
                    const result = await hook.handler(context);
                    if (result !== undefined) {
                        results.push(result);
                    }
                } catch (e) {
                    console.error(`SkillManager dispatch error for ${hook.skillId}:`, e);
                }
            }
        }

        return results;
    }
    
    async triggerHooks(eventType, context) {
        return this._dispatchHooks(eventType, this.getHooksForEvent(eventType), context);
    }
    
    triggerHooksSync(eventType, context) {
        const hooks = this.getHooksForEvent(eventType);
        const results = [];

        const sortedHooks = [...hooks].sort((a, b) => (b.priority || 0) - (a.priority || 0));

        for (const hook of sortedHooks) {
            if (eventType === EVENT_TYPES.DISTANCE_BONUS) {
                if (!context.from || !this.getPlayerSkill(context.from, hook.skillId)) {
                    continue;
                }
            } else if (eventType === EVENT_TYPES.CARD_LOST) {
            } else if (eventType === EVENT_TYPES.CARD_TARGET) {
                if (hook.skillId === 'qianxun') {
                    if (!context.target || !this.getPlayerSkill(context.target, hook.skillId)) {
                        continue;
                    }
                } else if (context.player && !this.getPlayerSkill(context.player, hook.skillId)) {
                    continue;
                }
            } else if (context.player && !this.getPlayerSkill(context.player, hook.skillId)) {
                continue;
            }

            if (hook.condition && !hook.condition(context)) {
                continue;
            }

            if (hook.handler) {
                try {
                    const result = hook.handler(context);
                    if (result !== undefined) {
                        results.push(result);
                    }
                } catch (e) {
                    console.error(`SkillManager triggerHooksSync error for ${hook.skillId}:`, e);
                }
            }
        }

        return results;
    }
    
    canTriggerSkill(player, skill, timing, context = {}) {
        const skillMeta = SKILL_DATABASE[this.getSkillId(skill.name)];
        if (!skillMeta) return false;
        
        if (skillMeta.trigger !== timing) return false;
        
        if (skill.used > 0 && skill.limit) return false;
        
        if (player.isDualHeroMode && !player.canUseSkill(skill)) {
            // 检查是否是武将的技能且该武将未登场
            const heroInfo = player.heroes.find(h => h.key === skill.heroKey);
            if (heroInfo && heroInfo.status === HERO_STATUS.HIDDEN) {
                // 武将技能被触发，但武将未登场
                // 返回需要询问的状态，由具体技能处理逻辑来决定是否询问玩家
                return false;
            }
            return false;
        }
        
        return true;
    }
    
    /**
     * 检查技能是否需要询问玩家是否让武将登场
     * @param {Player} player - 玩家
     * @param {Object} skill - 技能对象
     * @returns {Object|null} - 如果需要询问则返回英雄信息，否则返回null
     */
    checkNeedRevealForSkill(player, skill) {
        if (!player.isDualHeroMode) return null;
        if (player.canUseSkill(skill)) return null;
        
        const heroInfo = player.heroes.find(h => h.key === skill.heroKey);
        if (heroInfo && heroInfo.status === HERO_STATUS.HIDDEN) {
            return heroInfo;
        }
        return null;
    }
    
    /**
     * 询问玩家是否让武将登场以发动技能
     * @param {Player} player - 玩家
     * @param {Object} skill - 技能对象
     * @param {Object} game - 游戏实例
     * @returns {Promise<boolean>} - 是否成功登场并可以使用技能
     */
    async askRevealForSkill(player, skill, game) {
        const heroInfo = this.checkNeedRevealForSkill(player, skill);
        if (!heroInfo) return player.canUseSkill(skill);
        
        let shouldReveal = false;
        
        if (!player.isAI) {
            const slotLabel = heroInfo.slot === HERO_SLOT.PRIMARY ? '主将' : '副将';
            const heroName = heroInfo.data ? heroInfo.data.name : slotLabel;
            const skillName = skill.name || '技能';
            shouldReveal = await game.askForYesNo(
                skillName, 
                `${slotLabel}${heroName}处于隐匿状态，是否将其切换为登场状态以发动【${skillName}】技能？`,
                '是',
                '否',
                15 // 15秒超时
            );
        } else {
            // AI 自动决定是否登场（按武将槽位判断，此前只判断副将，
            // 导致暗将主将的时点触发型技能永远不会亮将 → "技能不触发"）
            shouldReveal = game.aiShouldRevealHeroForSkill
                ? game.aiShouldRevealHeroForSkill(player, heroInfo)
                : game.aiShouldRevealSecondaryHero(player);
        }
        
        if (shouldReveal) {
            if (game.isOnlineMode) {
                // Bug 1 修复（2026-07-31）：联机模式必须发送 reveal_hero 给服务端
                //   根因：原实现仅调用 player.revealHero 更新本地状态，未发送 reveal_hero 给服务端，
                //     导致服务端 player 状态中技能仍为 hidden，activateSkill 入口防御性检查
                //     isHidden() 返回 true，直接拒绝发动【制衡】等主动技。
                //   修复：通过 networkAdapter.sendRevealHero 发送亮将消息给服务端，
                //     服务端 revealHeroForPlayer 同步更新 player.heroes/skills 状态。
                //     socket.io 保证同一连接消息顺序（reveal_hero 先于 use_skill 到达），
                //     因此服务端处理 use_skill 时 isHidden() 已返回 false。
                //   保留 player.revealHero 乐观更新本地状态（供 canUseSkill 检查和即时 UI 反馈）。
                //   首亮奖励、亮将动画、日志等由服务端通过 hero_revealed 事件同步回客户端。
                if (game.networkAdapter && typeof game.networkAdapter.sendRevealHero === 'function') {
                    game.networkAdapter.sendRevealHero(heroInfo.slot);
                }
                player.revealHero(heroInfo.slot, game);
                // 以武将实际亮将状态判定成功，避免 canUseSkill 的 heroKey 精确匹配误判
                return player.isHeroRevealed(heroInfo.slot);
            }
            // 单机模式：执行本地亮将（含首亮奖励摸牌、血量调整、动画）
            const revealed = await game.revealHeroBySlot(player.id, heroInfo.slot);
            if (revealed) {
                // 亮将动画已在 revealHeroBySlot 内 await 完成，无需额外 delay
                const isRevealed = player.isHeroRevealed(heroInfo.slot);
                if (!isRevealed) {
                    console.warn(`[askRevealForSkill] ${player.name} 亮将后状态仍为隐匿（slot=${heroInfo.slot}），技能【${skill.name}】无法发动`);
                }
                return isRevealed;
            }
        }

        return false;
    }
    
    getSkillId(skillName) {
        // M-1 修复：从动态构建的 _nameToId 索引查询（数据单一真相源：SKILL_DATABASE）
        if (this._nameToId && this._nameToId.has(skillName)) {
            return this._nameToId.get(skillName);
        }
        // 兜底：小写匹配（向后兼容未在 SKILL_DATABASE 中的临时技能）
        return skillName.toLowerCase();
    }
    
    async triggerSkill(player, skill, context = {}) {
        const skillId = this.getSkillId(skill.name);
        const handler = this.getHandler(skillId);
        
        if (handler) {
            const result = await handler(player, skill, context);
            if (result && !result.cancelled) {
                skill.used = (skill.used || 0) + 1;
                await eventManager.emit(EVENT_TYPES.SKILL_COMPLETE, { player, skill, result });
            }
            return result;
        }
        
        return null;
    }
    
    getSkillTargets(player, skill, context = {}) {
        const skillMeta = SKILL_DATABASE[this.getSkillId(skill.name)];
        if (!skillMeta) return [];
        
        const targetType = skillMeta.targetType;
        const alivePlayers = this.game.players.filter(p => !p.isDead);
        
        switch (targetType) {
            case SKILL_TARGET_TYPES.SELF:
                return [player];
            case SKILL_TARGET_TYPES.ALLY:
                return alivePlayers.filter(p => this.isAlly(player, p));
            case SKILL_TARGET_TYPES.ENEMY:
                return alivePlayers.filter(p => this.isEnemy(player, p));
            case SKILL_TARGET_TYPES.ALL:
                return alivePlayers;
            case SKILL_TARGET_TYPES.ANY:
                return alivePlayers.filter(p => p !== player);
            default:
                return alivePlayers.filter(p => p !== player);
        }
    }
    
    isAlly(player, other) {
        if (this.game.gameMode === 'identity') {
            const myRole = player.role;
            const otherRole = other.role;
            if (myRole === 'lord' || myRole === 'loyalist') {
                return otherRole === 'lord' || otherRole === 'loyalist';
            }
            if (myRole === 'rebel') {
                return otherRole === 'rebel';
            }
            return false;
        } else if (this.game.gameMode === '2v2') {
            return player.team === other.team;
        }
        return false;
    }
    
    isEnemy(player, other) {
        if (this.game.gameMode === 'identity') {
            const myRole = player.role;
            const otherRole = other.role;
            if (myRole === 'lord' || myRole === 'loyalist') {
                return otherRole === 'rebel' || otherRole === 'traitor';
            }
            if (myRole === 'rebel') {
                return otherRole === 'lord' || otherRole === 'loyalist';
            }
            return true;
        } else if (this.game.gameMode === '2v2') {
            return player.team !== other.team;
        }
        return player !== other;
    }
    
    handlePaoxiao(context) {
        const { player } = context;

        if (!player || !this.getPlayerSkill(player, 'paoxiao')) {
            return null;
        }

        return { unlimitedSha: true };
    }

    handleTuxi(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'tuxi')) {
            return null;
        }

        const validTargets = game.players.filter(p => p !== player && !p.isDead && p.hand.length > 0);
        if (validTargets.length === 0) {
            return null;
        }

        return { canTrigger: true, validTargets };
    }

    handleLuoyi(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'luoyi')) {
            return null;
        }

        const hasSha = player.hand.some(c => isShaCard(c));
        const hasJuedou = player.hand.some(c => c.key === 'juedou');

        if (!hasSha && !hasJuedou) {
            return null;
        }

        return { canTrigger: true };
    }

    handleBiyue(context) {
        const { player, game } = context;

        if (!player || player.isDead || !this.getPlayerSkill(player, 'biyue')) {
            return null;
        }

        // 时点触发型技能：hook 分发前已处理暗将亮将询问，这里执行实际效果。
        // 原实现只返回 { drawBonus: 1 }，没有任何消费方，等于结束阶段永远不摸牌。
        if (game) {
            if (typeof game.log === 'function') {
                game.log(`${player.name} 发动【闭月】摸一张牌`, 'skill');
            }
            if (typeof game.showSkillEffect === 'function') {
                game.showSkillEffect(player, '闭月');
            }
            if (game.deck && typeof player.draw === 'function') {
                player.draw(game.deck, 1, game);
            }
            if (typeof game.updateUI === 'function') {
                game.updateUI();
            }
        }

        return { drawBonus: 1 };
    }

    handleKongcheng(context) {
        const { target, cardType, game } = context;

        if (!target || !this.getPlayerSkill(target, 'kongcheng')) {
            return null;
        }

        if (target.hand.length !== 0) {
            return null;
        }

        if (isShaCard(cardType) || cardType === 'juedou') {
            return { cancelled: true };
        }

        return null;
    }

    handleQianxun(context) {
        const { target, cardKey, game } = context;

        if (!target || !this.getPlayerSkill(target, 'qianxun')) {
            return null;
        }

        if (cardKey === 'lebusishu' || cardKey === 'shunshou') {
            return { cancelled: true };
        }

        return null;
    }

    handleLeiji(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'leiji')) {
            return null;
        }

        return { canTrigger: true };
    }

    handleFankui(context) {
        const { player, source, game } = context;

        if (!player || !this.getPlayerSkill(player, 'fankui')) {
            return null;
        }

        if (!source || source === player || source.isDead) {
            return null;
        }

        const hasCards = source.hand.length > 0 || 
                        (source.equips.weapon) || 
                        (source.equips.armor) || 
                        (source.equips.horsePlus) || 
                        (source.equips.horseMinus);
        
        if (!hasCards) {
            return null;
        }

        return { canTrigger: true };
    }

    handleBeige(context) {
        const { player, victim, card, game } = context;

        if (!player || !this.getPlayerSkill(player, 'beige')) {
            return null;
        }

        if (!card || card.key !== 'sha') {
            return null;
        }

        return { canTrigger: true };
    }

    handleFangzhu(context) {
        const { player, amount, game } = context;

        if (!player || !this.getPlayerSkill(player, 'fangzhu')) {
            return null;
        }

        return { canTrigger: true, damageAmount: amount };
    }

    handleJizhi(context) {
        const { player, card, game } = context;

        if (!player || !this.getPlayerSkill(player, 'jizhi')) {
            return null;
        }

        if (!card || card.type !== CARD_TYPES.TRICK) {
            return null;
        }

        // 官方规则：集智仅在"使用普通锦囊"时触发（[v2:227](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L227)）
        // 排除延时锦囊（乐不思蜀/兵粮寸断/闪电）
        // 客户端 CARD_DATABASE 用 `delay: true` 标记延时锦囊，无 `trickType` 字段
        // 兼容两种判定：直接 `delay: true` 字段 或 `usageType: CARD_USAGE_TYPES.DELAY`
        const delayCardKeys = ['lebusishu', 'bingliang', 'shandian'];
        if (delayCardKeys.includes(card.key) || card.delay === true
            || card.usageType === CARD_USAGE_TYPES.DELAY) {
            return null;
        }

        return { canDraw: true };
    }

    handleQicai(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'qicai')) {
            return null;
        }

        return { noDistanceLimit: true };
    }

    handleLiuli(context) {
        const { target, game } = context;

        if (!target || !this.getPlayerSkill(target, 'liuli')) {
            return null;
        }

        const handCards = target.hand || [];
        const equipCards = Object.values(target.equips || {}).filter(e => e !== null);
        const allCards = [...handCards, ...equipCards];
        if (allCards.length === 0) {
            return null;
        }

        const otherPlayers = game.players.filter(p =>
            p !== target &&
            !p.isDead &&
            Utils.calculateDistance(game, target, p) <= target.getAttackRange()
        );

        if (otherPlayers.length === 0) {
            return null;
        }

        return { canTrigger: true, validTargets: otherPlayers, availableCards: allCards };
    }
    handleTieji(context) {
        const { player, target, game } = context;

        if (!player || !this.getPlayerSkill(player, 'tieji')) {
            return null;
        }

        return { canTrigger: true };
    }

    handleWushuang(context) {
        const { player, cardType, game } = context;

        if (!player || !this.getPlayerSkill(player, 'wushuang')) {
            return null;
        }

        if (cardType === 'sha') {
            return { needTwoShan: true };
        }

        if (cardType === 'juedou') {
            return { needTwoSha: true };
        }

        return null;
    }

    handleJijiu(context) {
        const { player, card, game } = context;

        if (!player || !this.getPlayerSkill(player, 'jijiu')) {
            return null;
        }

        const redCards = player.hand.filter(c => c.suit === SUITS.HEART || c.suit === SUITS.DIAMOND);
        if (redCards.length === 0) {
            return null;
        }

        return { canConvert: true, redCards };
    }

    handleWusheng(context) {
        const { player, needType, game } = context;

        if (!player || !this.getPlayerSkill(player, 'wusheng')) {
            return null;
        }

        if (needType !== 'sha') {
            return null;
        }

        const redCards = player.hand.filter(c => c.suit === SUITS.HEART || c.suit === SUITS.DIAMOND);
        if (redCards.length === 0) {
            return null;
        }

        return { canConvert: true, redCards };
    }

    handleLongdan(context) {
        const { player, needType, game } = context;

        if (!player || !this.getPlayerSkill(player, 'longdan')) {
            return null;
        }

        if (needType === 'sha') {
            const shanCards = player.hand.filter(c => c.key === 'shan');
            if (shanCards.length === 0) {
                return null;
            }
            return { canConvert: true, convertCards: shanCards, toType: 'sha' };
        }

        if (needType === 'shan') {
            const shaCards = player.hand.filter(c => isShaCard(c));
            if (shaCards.length === 0) {
                return null;
            }
            return { canConvert: true, convertCards: shaCards, toType: 'shan' };
        }

        return null;
    }

    handleQixi(context) {
        const { player, needType, game } = context;

        if (!player || !this.getPlayerSkill(player, 'qixi')) {
            return null;
        }

        const blackCards = player.hand.filter(c => c.suit === SUITS.SPADE || c.suit === SUITS.CLUB);
        if (blackCards.length === 0) {
            return null;
        }
        
        return { canConvert: true, blackCards };
    }
    
    handleJiushi(context) {
        const { player, game } = context;
        if (!player || !this.getPlayerSkill(player, 'jiushi')) {
            return null;
        }

        if (!player.flipped) {
            if (game && game.isOnlineMode) {
                return { canTrigger: true };
            }
            if (player.jiuUsedInPhase !== player.currentPhase) {
                return { canTrigger: true };
            }
        }

        return null;
    }

    handleTianyi(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'tianyi')) {
            return null;
        }

        return { canTrigger: true };
    }

    handleZhiheng(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'zhiheng')) {
            return null;
        }

        return { canTrigger: true };
    }

    handleRende(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'rende')) {
            return null;
        }

        return { canTrigger: true };
    }

    handleLijian(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'lijian')) {
            return null;
        }

        // **D 修正**（2026-06-11，详见 MIGRATION_CLIENT_TODO.md 记录 3.5）：
        //   官方规则：离间"令**两名男性角色**进行【决斗】"（[三国杀完整规则.md:246](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀完整规则.md#L246)）
        //   客户端旧实现 `p.gender !== 'female'` 错把"未知性别"也算成有效目标
        //   修复：对齐服务端 LijianSkill（[LijianSkill.js:115](file:///e:/WB/CODE/kimi_sanguosha/server/src/skills/skills/LijianSkill.js#L115)），严格用 `p.gender === 'male'`
        //   避免联机时客户端选错目标，服务器拒绝 → 通信失败/双端状态不一致
        const maleTargets = game.players.filter(p =>
            p !== player &&
            !p.isDead &&
            p.gender === 'male'
        );

        if (maleTargets.length < 2) {
            return null;
        }

        return { canTrigger: true, maleTargets };
    }

    handleFanjian(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'fanjian')) {
            return null;
        }

        return { canTrigger: true };
    }

    handleKurou(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'kurou')) {
            return null;
        }

        return { canTrigger: true };
    }

    handleGuose(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'guose')) {
            return null;
        }

        const handDiamondCards = player.hand.filter(c => c.suit === SUITS.DIAMOND);
        const equipDiamondCards = Object.values(player.equips || {}).filter(e => e !== null && e.suit === SUITS.DIAMOND);
        const diamondCards = [...handDiamondCards, ...equipDiamondCards];
        if (diamondCards.length === 0) {
            return null;
        }

        return { canTrigger: true, diamondCards };
    }

    handleMashu(context) {
        const { from, to, game } = context;

        if (!from || !this.getPlayerSkill(from, 'mashu')) {
            return null;
        }

        return { bonus: -1 };
    }

    handleLianying(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'lianying')) {
            return null;
        }

        if (player.hand.length !== 0) {
            return null;
        }

        return { canTrigger: true };
    }

    async executeLianying(game, player) {
        game.log(`${player.name} 可以发动【连营】`, 'skill');
        game.showSkillEffect(player, '连营');
        
        if (!player.isAI) {
            const result = await game.askForYesNo('连营', '你已失去最后的手牌，是否摸一张牌？');
            if (result) {
                player.draw(game.deck, 1, game);
                game.log(`${player.name} 摸了一张牌`, 'card');
                game.updateUI();
                return { success: true };
            }
        } else {
            player.draw(game.deck, 1, game);
            game.log(`${player.name} 摸了一张牌`, 'card');
            game.updateUI();
            return { success: true };
        }
        return { success: false };
    }
    
    handleTiandu(context) {
        const { player, judgePlayer, judgeCard, game } = context;

        if (!player || !this.getPlayerSkill(player, 'tiandu')) {
            return null;
        }

        if (judgePlayer !== player) {
            return null;
        }

        return { canGain: true };
    }

    async executeTiandu(game, player, judgeCard) {
        game.log(`${player.name} 发动【天妒】`, 'skill');
        game.showSkillEffect(player, '天妒');
        const newCard = new Card(judgeCard.key, judgeCard.suit, judgeCard.rank);
        await game.animateCardFly(newCard, document.getElementById('center-area'), game.getPlayerElement(player), 500);
        player.gainCards(newCard);
        game.log(`${player.name} 获得判定牌【${judgeCard.getFullName()}】`, 'card');
        game.updateUI();
        return { success: true };
    }

    handleSongwei(context) {
        const { player, judgePlayer, judgeCard, game } = context;

        if (!player || !this.getPlayerSkill(player, 'songwei')) {
            return null;
        }

        const skill = this.getPlayerSkill(player, 'songwei');
        if (!skill || !skill.isLordSkill) {
            return null;
        }

        if (player.role !== 'lord') {
            return null;
        }

        if (judgePlayer === player) {
            return null;
        }

        if (judgePlayer.faction !== 'wei') {
            return null;
        }

        if (judgeCard.suit !== SUITS.SPADE && judgeCard.suit !== SUITS.CLUB) {
            return null;
        }

        return { canDraw: true };
    }
    
    async executeSongwei(game, player) {
        game.log(`${player.name} 的主公技【颂威】触发！`, 'skill');
        game.showSkillEffect(player, '颂威');
        player.draw(game.deck, 1, game);
        game.log(`${player.name} 摸了一张牌`, 'card');
        game.updateUI();
        return { success: true };
    }
    
    handleYiji(context) {
        const { player, amount, game } = context;

        if (!player || !this.getPlayerSkill(player, 'yiji')) {
            return null;
        }

        return { canDistribute: true, cardsToDistribute: amount };
    }

    handleJianxiong(context) {
        const { player, card, game } = context;

        if (!player || !this.getPlayerSkill(player, 'jianxiong')) {
            return null;
        }

        if (!card) {
            return null;
        }

        return { canGain: true };
    }
    
    async executeJianxiong(game, player, card) {
        game.log(`${player.name} 发动【奸雄】`, 'skill');
        game.showSkillEffect(player, '奸雄');

        if (card.convertedCards && card.convertedCards.length > 0) {
            for (const convertedCard of card.convertedCards) {
                const cardKey = convertedCard.key || (convertedCard.data && convertedCard.data.key);
                const cardSuit = convertedCard.suit;
                const cardRank = convertedCard.rank;
                const cardName = convertedCard.name || (convertedCard.getFullName ? convertedCard.getFullName() : cardKey);
                const newCard = new Card(cardKey, cardSuit, cardRank);
                await game.animateCardFly(newCard, document.getElementById('discard-area'), game.getPlayerElement(player), 500);
                player.gainCards(newCard);
                game.log(`${player.name} 获得【${cardName}】`, 'card');
            }
        } else {
            const newCard = new Card(card.key, card.suit, card.rank);
            await game.animateCardFly(newCard, document.getElementById('discard-area'), game.getPlayerElement(player), 500);
            player.gainCards(newCard);
            game.log(`${player.name} 获得【${card.getFullName()}】`, 'card');
        }
        game.updateUI();
        return { success: true };
    }
    
    handleGanglie(context) {
        const { player, source, game } = context;

        if (!player || !this.getPlayerSkill(player, 'ganglie')) {
            return null;
        }

        if (!source || source === player || source.isDead) {
            return null;
        }

        return { canTrigger: true };
    }

    handleLuoying(context) {
        const { card, source, reason, game } = context;

        // **P1 bug 修复**：[v2:228](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L228)
        //   旧实现 `card.suit !== SUITS.CLUB` 不处理 `suit` 是对象 `{name:'club'}` 情况
        //   修复：suit 兼容字符串 'club' 和对象 {name:'club'} 两种格式
        //   与服务端 LuoyingSkill._normalizeSuit 对齐
        if (!card || this._normalizeSuit(card.suit) !== 'club') {
            return { taken: false };
        }

        // 落英触发条件：
        // 1. 不能是因"使用"或"打出"而进入弃牌堆（只有"弃置"才触发落英）
        // 2. 不能是自己的牌
        // 3. 不能是延时锦囊本身（乐不思蜀、兵粮寸断、闪电）
        // 4. 其他角色的梅花判定牌可以触发落英

        if (reason === 'use' || reason === 'play') {
            return { taken: false };
        }

        const sourcePlayer = source && source.player ? source.player : null;

        if (!sourcePlayer) {
            return { taken: false };
        }

        // 延时锦囊（乐不思蜀、兵粮寸断、闪电）不能触发落英
        // 这些是放置在判定区的延时锦囊本身，不是判定牌
        const delayCardKeys = ['lebusishu', 'bingliang', 'shandian'];
        if (delayCardKeys.includes(card.key)) {
            return { taken: false };
        }

        // 其他角色的梅花判定牌可以触发落英
        const luoyingPlayers = game.players.filter(p => {
            if (p.isDead) return false;
            if (!this.getPlayerSkill(p, 'luoying')) return false;
            if (p === sourcePlayer) return false;
            return true;
        });

        return {
            taken: false,
            luoyingPlayers,
            canTake: true
        };
    }

    /**
     * suit 字段兼容：可能是字符串 'club' 也可能是对象 {name:'club'}
     * 修复 v2 报告 P1 bug（[v2:228](file:///e:/WB/CODE/kimi_sanguosha/.trae/documents/三国杀技能规则对齐审核报告_v2.md#L228)）
     * 与服务端 LuoyingSkill._normalizeSuit 对齐
     */
    _normalizeSuit(suit) {
        if (!suit) return null;
        if (typeof suit === 'string') return suit;
        if (typeof suit === 'object' && suit.name) return suit.name;
        // SUITS.CLUB 形式（{name:'♣', color:'black', class:'club'}）的 class 字段
        if (typeof suit === 'object' && suit.class) return suit.class;
        return null;
    }
    
    async executeLuoying(game, player, card) {
        let useLuoying = false;
        if (!player.isAI) {
            useLuoying = await game.askForYesNo('落英', `是否发动【落英】，获得这张【${card.name}】？`);
        } else {
            useLuoying = true;
        }
        
        if (useLuoying) {
            // 技能动画先行：确认发动后先播动画，再结算获得牌
            game.log(`${player.name} 发动【落英】，获得了【${card.getFullName()}】`, 'skill');
            await game.showSkillEffect(player, '落英');
            player.gainCards(card);
            game.updateUI();
            return true;
        }
        return false;
    }

    // 执行酒诗技能（出牌阶段主动发动）
    async executeJiushi(game, player) {
        game.log(`${player.name} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】`, 'skill');
        game.showSkillEffect(player, '酒诗');
        
        // 使用flip()方法翻面，以触发法恩等技能
        player.flip();
        player.jiuActive = true;
        player.jiuUsedInPhase = player.currentPhase;
        
        game.updateUI();
        return { success: true };
    }

    // 枭姬 - 当你失去装备区里的一张牌后，你可以摸两张牌
    handleXiaoji(context) {
        const { player, game, equipType, reason } = context;

        if (!player || !this.getPlayerSkill(player, 'xiaoji')) {
            return null;
        }

        // 枭姬在装备区的装备牌离开装备区时触发（任何原因）
        return { canTrigger: true };
    }

    async executeXiaoji(game, player) {
        game.log(`${player.name} 发动【枭姬】`, 'skill');
        game.showSkillEffect(player, '枭姬');

        // 等待动画显示
        await Utils.delay((typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500);

        if (!player.isAI) {
            const result = await game.askForYesNo('枭姬', '你失去了装备区里的一张牌，是否摸两张牌？');
            if (result) {
                player.draw(game.deck, 2, game);
                game.log(`${player.name} 摸了两张牌`, 'card');
                game.updateUI();
                return { success: true };
            }
        } else {
            player.draw(game.deck, 2, game);
            game.log(`${player.name} 摸了两张牌`, 'card');
            game.updateUI();
            return { success: true };
        }
        return { success: false };
    }

    // 结姻 - 出牌阶段限一次，你可以弃置两张手牌，令你和一名已受伤的男性角色各回复1点体力
    handleJieyin(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'jieyin')) {
            return null;
        }

        // 需要至少2张手牌
        if (player.hand.length < 2) {
            return null;
        }

        // 需要存在已受伤的男性角色
        const validTargets = game.players.filter(p =>
            p !== player &&
            !p.isDead &&
            p.gender === 'male' &&
            p.hp < p.maxHp
        );

        if (validTargets.length === 0) {
            return null;
        }

        return { canTrigger: true, validTargets };
    }
    
    async executeJieyin(game, player, target) {
        game.log(`${player.name} 发动【结姻】`, 'skill');
        game.showSkillEffect(player, '结姻', { targets: [target] });
        
        // 弃置两张手牌
        let discardedCards = [];
        if (!player.isAI) {
            // 玩家选择两张手牌弃置
            discardedCards = await game.selectCardsFromHand(player, 2, '请选择两张手牌弃置');
        } else {
            // AI随机选择两张手牌
            discardedCards = player.hand.slice(0, 2);
        }
        
        for (const c of discardedCards) await player.discardCard(c, game, { reason: 'jieyin' });
        game.log(`${player.name} 弃置了两张手牌`, 'card');
        
        // 回复体力
        if (player.hp < player.maxHp) {
            await player.heal(1, player);
            game.log(`${player.name} 回复1点体力`, 'heal');
        }
        
        if (target.hp < target.maxHp) {
            await target.heal(1, player);
            game.log(`${target.name} 回复1点体力`, 'heal');
        }
        
        game.updateUI();
        return { success: true };
    }
    
    // 潜袭 - 当你使用【杀】对距离为1的目标角色造成伤害时，你可以进行判定...
    async handleQianxi(context) {
        const { source, target, card, game, player, isChainDamage } = context;
        
        // 在DAMAGE_BEFORE事件中，source是伤害来源，target是伤害目标
        // 潜袭是伤害来源（马岱）发动的技能
        const qianxiPlayer = source || player;
        const qianxiTarget = target;

        if (!qianxiPlayer || !this.getPlayerSkill(qianxiPlayer, 'qianxi')) {
            return null;
        }

        // 必须是使用【杀】
        if (!card || !isShaCard(card)) {
            return null;
        }
        
        // 潜袭只对直接目标生效，不对传导伤害生效
        if (isChainDamage) {
            return null;
        }
        
        // 目标距离必须为1
        const distance = Utils.calculateDistance(game, qianxiPlayer, qianxiTarget);
        if (distance !== 1) {
            return null;
        }
        
        // 询问是否发动潜袭
        let useQianxi = false;
        if (!qianxiPlayer.isAI) {
            useQianxi = await game.askForYesNo('潜袭', `是否发动【潜袭】，进行判定防止此伤害并令${qianxiTarget.name}减1点体力上限？`);
        } else {
            // AI逻辑：与服务端 QianxiSkill.aiShouldActivate 对齐
            // - maxHp > 2：倾向发动（减 1 后仍可存活）
            // - maxHp === 2：按 0.3 概率发动
            // - maxHp <= 1：不发动（已是最小体力上限，收益极低）
            if (qianxiTarget.maxHp <= 1) {
                useQianxi = false;
            } else if (qianxiTarget.maxHp > 2) {
                useQianxi = true;
            } else {
                useQianxi = Math.random() > 0.3;
            }
        }
        
        if (!useQianxi) {
            return null;
        }
        
        // 执行潜袭
        return await this.executeQianxi(game, qianxiPlayer, qianxiTarget);
    }
    
    async executeQianxi(game, source, target) {
        game.log(`${source.name} 发动【潜袭】`, 'skill');
        game.showSkillEffect(source, '潜袭', { targets: [target] });

        // 统一判定入口：包含判定动画、判定结果日志、鬼才/鬼道改判、afterJudge 时点
        const judgeCard = await game.judge(source, null, null, '潜袭');
        // 判定牌进入弃牌堆（转化牌在此还原原始属性）
        await game.discardJudgeCard(judgeCard, source, 'judge');

        const suitName = typeof judgeCard.suit === 'object' ? judgeCard.suit.name : judgeCard.suit;

        // 判定结果不为红桃则减体力上限并防止伤害
        if (suitName !== 'heart') {
            target.maxHp = Math.max(1, target.maxHp - 1);
            if (target.hp > target.maxHp) {
                target.hp = target.maxHp;
            }
            game.log(`【潜袭】判定结果不为红桃，${target.name} 体力上限减1，当前体力上限为${target.maxHp}`, 'skill');
            game.updateUI();
            // 返回cancelled: true表示防止此伤害
            return { success: true, reducedMaxHp: true, cancelled: true };
        } else {
            game.log('判定结果为红桃，【潜袭】失效', 'info');
            return { success: false };
        }
    }
    
    handleJingce(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'jingce')) {
            return null;
        }

        const cardsUsed = player.cardsUsedThisTurn || 0;

        if (cardsUsed < player.hp) {
            return null;
        }

        return { canTrigger: true, cardsUsed };
    }
    
    async executeJingce(game, player) {
        game.log(`${player.name} 发动【精策】`, 'skill');
        game.showSkillEffect(player, '精策');
        
        if (!player.isAI) {
            const result = await game.askForYesNo('精策', `本回合使用了${player.cardsUsedThisTurn || 0}张牌，当前体力${player.hp}，是否摸两张牌？`);
            if (result) {
                player.draw(game.deck, 2, game);
                game.log(`${player.name} 摸了两张牌`, 'card');
                game.updateUI();
                return { success: true };
            }
        } else {
            player.draw(game.deck, 2, game);
            game.log(`${player.name} 摸了两张牌`, 'card');
            game.updateUI();
            return { success: true };
        }
        return { success: false };
    }
    
    handleDingpin(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'dingpin')) {
            return null;
        }

        if (player.hand.length === 0) {
            return null;
        }

        const injuredTargets = game.players.filter(p =>
            !p.isDead && p.hp < p.maxHp
        );

        if (injuredTargets.length === 0) {
            return null;
        }

        const usedTypesThisTurn = player.usedCardTypesThisTurn || [];
        const discardedTypesThisTurn = player.discardedCardTypesThisTurn || [];
        const allUsedTypes = [...new Set([...usedTypesThisTurn, ...discardedTypesThisTurn])];

        const availableCards = player.hand.filter(card => {
            const cardType = card.type;
            return !allUsedTypes.includes(cardType);
        });
        
        if (availableCards.length === 0) {
            return null;
        }
        
        const validTargets = injuredTargets.filter(target => {
            return !player.dingpinUsedOnTargets || !player.dingpinUsedOnTargets.includes(target.id);
        });
        
        if (validTargets.length === 0) {
            return null;
        }
        
        return { canTrigger: true, availableCards, validTargets };
    }
    
    async executeDingpin(game, player, target, card) {
        game.log(`${player.name} 发动【定品】`, 'skill');
        game.showSkillEffect(player, '定品', { targets: [target] });
        
        await player.discardCard(card, game, { reason: 'dingpin' });
        game.log(`${player.name} 弃置了【${card.getFullName()}】`, 'card');
        
        const judgeCard = game.deck.draw(1)[0];
        
        await this.game.skillAnimationManager.playJudgeAnimation(player, judgeCard, {
            judgeEffectName: '定品',
            showResult: false,
            flipDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_FLIP_DELAY) || 500,
            cleanupDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500
        });

        game.log(`判定牌为【${judgeCard.getFullName()}】`, 'card');
        
        const isBlack = judgeCard.suit === SUITS.SPADE || judgeCard.suit === SUITS.CLUB;
        
        if (isBlack) {
            const lostHp = target.maxHp - target.hp;
            target.draw(game.deck, lostHp, game);
            game.log(`${target.name} 摸了${lostHp}张牌`, 'card');

            if (!player.dingpinUsedOnTargets) {
                player.dingpinUsedOnTargets = [];
            }
            player.dingpinUsedOnTargets.push(target.id);

            // 判定结果展示（用统一入口的 resultMessage）
            await this.game.skillAnimationManager.playJudgeAnimation(player, judgeCard, {
                judgeEffectName: '定品',
                showResult: true,
                flipDelay: 0,
                resultDelay: 0,
                cleanupDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500,
                resultMessage: `判定成功！${target.name}摸${lostHp}张牌`
            });
        } else {
            player.flip();
            game.log(`${player.name} 的武将牌被翻面`, 'system');

            await this.game.skillAnimationManager.playJudgeAnimation(player, judgeCard, {
                judgeEffectName: '定品',
                showResult: true,
                flipDelay: 0,
                resultDelay: 0,
                cleanupDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500,
                resultMessage: '判定失败！翻面'
            });
        }

        game.updateUI();
        return { success: true };
    }
    
    handleFaen(context) {
        const { player, target, game, flipOrChainType } = context;

        if (!player || !this.getPlayerSkill(player, 'faen')) {
            return null;
        }

        return { canTrigger: true, target };
    }

    async executeFaen(game, player, target) {
        game.log(`${player.name} 发动【法恩】`, 'skill');
        game.showSkillEffect(player, '法恩', { targets: [target] });

        if (!player.isAI) {
            const result = await game.askForYesNo('法恩', `${target.name}的武将牌翻面或横置，是否令其摸一张牌？`);
            if (result) {
                target.draw(game.deck, 1, game);
                game.log(`${target.name} 摸了一张牌`, 'card');
                game.updateUI();
                return { success: true };
            }
        } else {
            target.draw(game.deck, 1, game);
            game.log(`${target.name} 摸了一张牌`, 'card');
            game.updateUI();
            return { success: true };
        }
        return { success: false };
    }

    // 连环 - 你可以将一张梅花手牌当【铁索连环】使用或重铸
    handleLianhuan(context) {
        const { player, needType, game } = context;

        if (!player || !this.getPlayerSkill(player, 'lianhuan')) {
            return null;
        }

        if (needType !== 'tiesuolianhuan') {
            return null;
        }

        const clubCards = player.hand.filter(c => c.suit === SUITS.CLUB);
        if (clubCards.length === 0) {
            return null;
        }

        return { canConvert: true, clubCards };
    }

    // 涅槃 - 限定技，濒死时可以弃置所有牌，复原武将牌，摸三张牌，回复至3点体力
    handleNiepan(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'niepan')) {
            return null;
        }

        const skill = this.getPlayerSkill(player, 'niepan');
        if (skill && skill.used >= 1) {
            return null;
        }

        return { canTrigger: true };
    }
    
    async executeNiepan(game, player) {
        game.log(`${player.name} 发动【涅槃】`, 'skill');
        game.showSkillEffect(player, '涅槃');
        
        // 弃置区域里的所有牌
        const allCards = [...player.hand];
        for (const c of allCards) await player.discardCard(c, game, { reason: 'niepan' });
        game.log(`${player.name} 弃置了所有手牌`, 'card');
        
        for (const slot of ['weapon', 'armor', 'horsePlus', 'horseMinus']) {
            if (player.equips[slot]) {
                await player.discardCard(player.equips[slot], game, { reason: 'niepan', from: 'equip' });
            }
        }
        
        if (player.judging && player.judging.length > 0) {
            for (const card of [...player.judging]) {
                await player.discardCard(card, game, { reason: 'niepan', from: 'judge' });
            }
        }
        
        // 复原武将牌（解除连环状态）
        if (player.chained) {
            player.chained = false;
            game.log(`${player.name} 解除了连环状态`, 'system');
        }
        
        // 摸三张牌
        player.draw(game.deck, 3, game);
        game.log(`${player.name} 摸了三张牌`, 'card');
        
        // 回复体力至3点
        player.hp = 3;
        game.log(`${player.name} 回复体力至3点`, 'heal');
        
        // 标记技能已使用
        const skill = this.getPlayerSkill(player, 'niepan');
        if (skill) {
            skill.used = (skill.used || 0) + 1;
        }
        
        game.updateUI();
        return { success: true };
    }
    
    // 完杀 - 锁定技，在你的回合，除你以外，只有处于濒死状态的角色才能使用【桃】
    handleWansha(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'wansha')) {
            return null;
        }

        // 检查是否是贾诩的回合
        const currentPlayer = game.players[game.currentPlayerIndex];
        if (currentPlayer !== player) {
            return null;
        }

        return { wanshaActive: true };
    }

    // 乱武 - 限定技，出牌阶段，令除你外的所有角色依次对与其距离最近的另一名角色使用一张【杀】
    handleLuanwu(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'luanwu')) {
            return null;
        }

        const skill = this.getPlayerSkill(player, 'luanwu');
        if (skill && skill.used >= 1) {
            return null;
        }
        
        // 需要有其他存活角色
        const otherPlayers = game.players.filter(p => p !== player && !p.isDead);
        if (otherPlayers.length === 0) {
            return null;
        }
        
        return { canTrigger: true };
    }
    
    async executeLuanwu(game, player) {
        // 动画时序：应由调用方（Game.activateLuanwu）在"确认发动"后、结算前统一播放，
        // 此处不再重复播放，避免同一技能出现二次发动动画。
        game.log(`${player.name} 发动【乱武】`, 'skill');
        
        // 标记技能已使用
        const skill = this.getPlayerSkill(player, 'luanwu');
        if (skill) {
            skill.used = (skill.used || 0) + 1;
        }
        
        // 从贾诩的下一位玩家开始，按座次顺序获取其他存活角色
        const playerIndex = game.players.indexOf(player);
        const otherPlayers = [];
        for (let i = 1; i < game.players.length; i++) {
            const idx = (playerIndex + i) % game.players.length;
            const p = game.players[idx];
            if (!p.isDead) {
                otherPlayers.push(p);
            }
        }
        
        for (const p of otherPlayers) {
            if (p.isDead) continue;
            
            // 找到距离最近的角色
            let minDistance = Infinity;
            let closestTargets = [];
            
            for (const target of game.players) {
                if (target !== p && !target.isDead) {
                    const distance = Utils.calculateDistance(game, p, target);
                    if (distance < minDistance) {
                        minDistance = distance;
                        closestTargets = [target];
                    } else if (distance === minDistance) {
                        closestTargets.push(target);
                    }
                }
            }
            
            if (closestTargets.length === 0) {
                // 没有目标，失去1点体力
                await p.loseHp(1);
                game.log(`${p.name} 没有目标，失去1点体力`, 'damage');
                continue;
            }
            
            // 选择目标（AI或玩家）
            let target = null;
            if (closestTargets.length === 1) {
                target = closestTargets[0];
            } else {
                // 多个距离相同的目标，需要选择
                if (!p.isAI) {
                    target = await game.selectLuanwuTarget(p, closestTargets);
                } else {
                    // AI优先选择敌人
                    const enemies = closestTargets.filter(t => !game.isTeammate(p, t));
                    if (enemies.length > 0) {
                        target = enemies[0];
                    } else {
                        target = closestTargets[0];
                    }
                }
            }
            
            if (!target) {
                await p.loseHp(1);
                game.log(`${p.name} 没有目标，失去1点体力`, 'damage');
                continue;
            }
            
            // 检查是否有【杀】
            const shaCards = p.hand.filter(c => isShaCard(c));
            
            if (shaCards.length === 0) {
                // 没有【杀】，失去1点体力
                await p.loseHp(1);
                game.log(`${p.name} 无法使用【杀】，失去1点体力`, 'damage');
            } else {
                // 使用【杀】
                let shaCard = null;
                if (!p.isAI) {
                    const result = await game.askForYesNo('乱武', `是否对${target.name}使用一张【杀】？（否则失去1点体力）`);
                    if (result && shaCards.length > 0) {
                        shaCard = shaCards[0];
                    }
                } else {
                    // AI逻辑：优先对敌人使用
                    if (!game.isTeammate(p, target)) {
                        shaCard = shaCards[0];
                    } else if (shaCards.length > 1) {
                        // 有多个杀时，对队友也使用
                        shaCard = shaCards[0];
                    }
                }
                
                if (shaCard) {
                    // 使用正常的出杀流程，包含动画、音效和杀的效果处理
                    // useCard 方法会自动调用 handleShaResponse 处理杀的效果
                    await p.useCard(shaCard, target);
                } else {
                    await p.loseHp(1);
                    game.log(`${p.name} 选择不使用【杀】，失去1点体力`, 'damage');
                }
            }
            
            game.updateUI();
            await Utils.delay((typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500);
        }
        
        return { success: true };
    }
    
    // 帷幕 - 锁定技，你不能成为黑色锦囊的目标
    handleWeimu(context) {
        const { card, source, targets, game } = context;

        if (!card || card.type !== CARD_TYPES.TRICK) {
            return null;
        }

        // 检查是否是黑色牌
        const isBlackCard = card.suit === SUITS.SPADE || card.suit === SUITS.CLUB;
        if (!isBlackCard) {
            return null;
        }

        // 过滤掉有帷幕技能且可以使用的角色
        const filteredTargets = targets.filter(t => {
            const weimuSkill = this.getPlayerSkill(t, 'weimu');
            return !weimuSkill;
        });

        return { filteredTargets };
    }
    
    // ==================== 庞德技能 ====================
    
    // CARD_LOST事件处理器：追踪失去牌的角色（用于绝策）
    async handleCardLost(context) {
        const { player, cards, game } = context;

        if (!player || !cards || cards.length === 0) return null;

        // 找到李儒（绝策技能拥有者）
        const liruPlayer = game.players.find(p => !p.isDead && this.getPlayerSkill(p, 'juece'));
        if (!liruPlayer) return null;

        // 只有当其他角色在李儒的回合内失去牌时才记录
        const currentPlayer = game.players[game.currentPlayerIndex];
        if (currentPlayer !== liruPlayer) return null;

        // 不记录李儒自己失去牌
        if (player === liruPlayer) return null;

        // 记录失去牌的角色
        if (!liruPlayer.liruTargetsThisTurn) {
            liruPlayer.liruTargetsThisTurn = [];
        }

        if (!liruPlayer.liruTargetsThisTurn.includes(player.id)) {
            liruPlayer.liruTargetsThisTurn.push(player.id);
            game.log(`${player.name} 本回合失去过牌，可被【绝策】选为目标`, 'info');
        }

        return null;
    }

    // 猛进 - 当你使用的【杀】被目标角色使用【闪】抵消时，你可以弃置其一张牌
    handleMengjin(context) {
        const { player, target, game } = context;

        if (!player || !this.getPlayerSkill(player, 'mengjin')) {
            return null;
        }

        if (!target || target.isDead) {
            return null;
        }

        // 目标需要有牌才能弃置
        if (target.hand.length === 0 && !target.equips.weapon && !target.equips.armor && !target.equips.horsePlus && !target.equips.horseMinus) {
            return null;
        }

        return { canTrigger: true, target };
    }
    
    async executeMengjin(game, player, target) {
        game.log(`${player.name} 发动【猛进】`, 'skill');
        game.showSkillEffect(player, '猛进');
        
        let discardedCard = null;
        
        if (!player.isAI) {
            // 玩家选择弃置目标的一张牌
            const allCards = [];
            target.hand.forEach(c => allCards.push(c));
            if (target.equips.weapon) allCards.push(target.equips.weapon);
            if (target.equips.armor) allCards.push(target.equips.armor);
            if (target.equips.horsePlus) allCards.push(target.equips.horsePlus);
            if (target.equips.horseMinus) allCards.push(target.equips.horseMinus);
            
            if (allCards.length > 0) {
                const result = await game.askForCardSelect(
                    '猛进',
                    `请选择弃置${target.name}的一张牌`,
                    allCards,
                    target.hand
                );
                if (result.confirmed && result.card) {
                    discardedCard = result.card;
                    await target.discardCard(discardedCard, game, { reason: 'mengjin' });
                }
            }
        } else {
            // AI逻辑：优先弃置装备，其次随机手牌
            if (target.equips.weapon || target.equips.armor || target.equips.horsePlus || target.equips.horseMinus) {
                const equips = [];
                if (target.equips.weapon) equips.push(target.equips.weapon);
                if (target.equips.armor) equips.push(target.equips.armor);
                if (target.equips.horsePlus) equips.push(target.equips.horsePlus);
                if (target.equips.horseMinus) equips.push(target.equips.horseMinus);
                discardedCard = equips[Math.floor(Math.random() * equips.length)];
                await target.discardCard(discardedCard, game, { reason: 'mengjin' });
            } else if (target.hand.length > 0) {
                discardedCard = target.hand[Math.floor(Math.random() * target.hand.length)];
                await target.discardCard(discardedCard, game, { reason: 'mengjin' });
            }
        }
        
        if (discardedCard) {
            game.log(`${player.name} 弃置了${target.name}的【${discardedCard.getFullName()}】`, 'card');
        }
        
        return { success: true };
    }
    
    // ==================== 李儒技能 ====================

    // 绝策 - 结束阶段，你可以对一名本回合失去过牌的其他角色造成1点伤害
    handleJuece(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'juece')) {
            return null;
        }

        // 获取本回合失去过牌的其他角色
        const validTargets = game.players.filter(p => {
            if (p === player || p.isDead) return false;
            // 检查该角色本回合是否失去过牌
            return player.liruTargetsThisTurn && player.liruTargetsThisTurn.includes(p.id);
        });

        if (validTargets.length === 0) {
            return null;
        }

        return { canTrigger: true, validTargets };
    }
    
    async executeJuece(game, player, target) {
        game.log(`${player.name} 发动【绝策】`, 'skill');
        game.showSkillEffect(player, '绝策');
        
        await target.takeDamage(1, player, null, 'normal');
        game.log(`${target.name} 受到1点伤害`, 'damage');
        game.updateUI();
        
        return { success: true };
    }
    
    // 灭计 - 出牌阶段限一次，将一张黑色锦囊牌置于牌堆顶，并选择一名有牌的其他角色，其弃置一张牌，然后你获得其中一张弃置的牌
    handleMieji(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'mieji')) {
            return null;
        }

        // 需要有黑色锦囊牌
        const blackTrickCards = player.hand.filter(c =>
            c.type === CARD_TYPES.TRICK &&
            (c.suit === SUITS.SPADE || c.suit === SUITS.CLUB)
        );

        if (blackTrickCards.length === 0) {
            return null;
        }

        // 需要有牌的其他角色
        const validTargets = game.players.filter(p =>
            p !== player && !p.isDead &&
            (p.hand.length > 0 || p.equips.weapon || p.equips.armor || p.equips.horsePlus || p.equips.horseMinus)
        );

        if (validTargets.length === 0) {
            return null;
        }

        return { canTrigger: true, blackTrickCards, validTargets };
    }
    
    async executeMieji(game, player, target, card) {
        game.log(`${player.name} 发动【灭计】`, 'skill');
        // 动画由上层统一入口（Game.executeMieji / 服务端 skill_activated）播放，此处不再重复
        
        await player.placeCardToDeck(card, game, { position: 'top', reason: 'mieji' });
        
        // 目标弃置一张牌
        let discardedCard = null;
        if (!target.isAI) {
            const allCards = [];
            target.hand.forEach(c => allCards.push(c));
            if (target.equips.weapon) allCards.push(target.equips.weapon);
            if (target.equips.armor) allCards.push(target.equips.armor);
            if (target.equips.horsePlus) allCards.push(target.equips.horsePlus);
            if (target.equips.horseMinus) allCards.push(target.equips.horseMinus);
            
            if (allCards.length > 0) {
                const result = await game.askForCardSelect(
                    '灭计',
                    `请选择${target.name}要弃置的一张牌`,
                    allCards,
                    target.hand
                );
                if (result.confirmed && result.card) {
                    discardedCard = result.card;
                    await target.discardCard(discardedCard, game, { reason: 'mieji' });
                }
            }
        } else {
            // AI随机弃置
            if (target.hand.length > 0) {
                discardedCard = target.hand[Math.floor(Math.random() * target.hand.length)];
                await target.discardCard(discardedCard, game, { reason: 'mieji' });
            } else {
                const equips = [];
                if (target.equips.weapon) equips.push(target.equips.weapon);
                if (target.equips.armor) equips.push(target.equips.armor);
                if (target.equips.horsePlus) equips.push(target.equips.horsePlus);
                if (target.equips.horseMinus) equips.push(target.equips.horseMinus);
                if (equips.length > 0) {
                    discardedCard = equips[Math.floor(Math.random() * equips.length)];
                    await target.discardCard(discardedCard, game, { reason: 'mieji' });
                }
            }
        }
        
        if (discardedCard) {
            game.log(`${target.name} 弃置了【${discardedCard.getFullName()}】`, 'card');
            
            let gainCard = false;
            if (!player.isAI) {
                gainCard = await game.askForYesNo('灭计', `是否获得${target.name}弃置的【${discardedCard.getFullName()}】？`);
            } else {
                gainCard = true;
            }
            
            if (gainCard) {
                const idx = game.deck.discardPile.indexOf(discardedCard);
                if (idx > -1) game.deck.discardPile.splice(idx, 1);
                player.gainCards(discardedCard);
                game.log(`${player.name} 获得了【${discardedCard.getFullName()}】`, 'card');
            }
        }
        
        game.updateUI();
        return { success: true };
    }
    
    // 焚城 - 限定技，出牌阶段，令所有其他角色依次选择一项：1.弃置至少X张牌（X为其上家弃置的牌数+1）；2.受到2点火焰伤害
    handleFencheng(context) {
        const { player, game } = context;

        if (!player || !this.getPlayerSkill(player, 'fencheng')) {
            return null;
        }

        // 检查是否已使用过
        const skill = this.getPlayerSkill(player, 'fencheng');
        if (skill && skill.used >= 1) {
            return null;
        }

        // 需要有其他存活角色
        const otherPlayers = game.players.filter(p => p !== player && !p.isDead);
        if (otherPlayers.length === 0) {
            return null;
        }

        return { canTrigger: true };
    }
    
    async executeFencheng(game, player) {
        game.log(`${player.name} 发动【焚城】`, 'skill');
        // 动画由上层统一入口（Game.activateFencheng）播放，此处不再重复
        
        // 标记技能已使用
        const skill = this.getPlayerSkill(player, 'fencheng');
        if (skill) {
            skill.used = (skill.used || 0) + 1;
        }
        
        // 按座位顺序获取其他角色
        const currentIndex = game.players.indexOf(player);
        const otherPlayers = [];
        for (let i = 1; i < game.players.length; i++) {
            const idx = (currentIndex + i) % game.players.length;
            if (!game.players[idx].isDead) {
                otherPlayers.push(game.players[idx]);
            }
        }
        
        let lastDiscardCount = 0; // 上家弃置的牌数，初始为0
        
        for (const target of otherPlayers) {
            if (target.isDead) continue;
            
            const minDiscard = lastDiscardCount + 1; // 最少需要弃置的牌数
            const canDiscard = target.hand.length >= minDiscard;
            
            let choice = null; // 'discard' 或 'damage'
            let discardedCount = 0;
            
            if (!target.isAI) {
                // 玩家选择
                if (canDiscard) {
                    // 询问玩家选择
                    const options = [
                        { value: 'discard', label: `弃置至少${minDiscard}张牌` },
                        { value: 'damage', label: '受到2点火焰伤害' }
                    ];
                    choice = await game.askForChoice('焚城', `${target.name}，请选择：`, options);
                    
                    if (choice === 'discard') {
                        // 让玩家选择弃置多少张牌（至少minDiscard张，最多全部手牌）
                        const result = await game.askForMultiCardSelect(
                            '焚城',
                            `请选择至少${minDiscard}张牌弃置`,
                            [...target.hand]
                        );
                        
                        if (result.confirmed && result.cards && result.cards.length >= minDiscard) {
                            for (const c of result.cards) await target.discardCard(c, game, { reason: 'fencheng' });
                            discardedCount = result.cards.length;
                            game.log(`${target.name} 弃置了${discardedCount}张牌`, 'card');
                        } else {
                            // 没有选择足够的牌，视为选择受到伤害
                            choice = 'damage';
                        }
                    }
                } else {
                    // 手牌不足，只能选受到伤害
                    choice = 'damage';
                    game.log(`${target.name} 手牌不足，无法弃置${minDiscard}张牌`, 'info');
                }
            } else {
                // AI逻辑：根据体力值和手牌情况选择
                if (canDiscard) {
                    // 计算最优弃牌数量
                    // 如果体力值较低，选择弃牌；如果手牌充足，也选择弃牌
                    if (target.hp <= 2 || target.hand.length >= minDiscard + 2) {
                        choice = 'discard';
                        // AI选择弃置最少需要的牌数
                        const cardsToDiscard = target.hand.slice(0, minDiscard);
                        for (const c of cardsToDiscard) await target.discardCard(c, game, { reason: 'fencheng' });
                        discardedCount = minDiscard;
                        game.log(`${target.name} 弃置了${discardedCount}张牌`, 'card');
                    } else {
                        choice = 'damage';
                    }
                } else {
                    choice = 'damage';
                }
            }
            
            if (choice === 'damage') {
                // 受到2点火焰伤害
                await target.takeDamage(2, player, null, 'fire');
                game.log(`${target.name} 受到2点火焰伤害`, 'damage');
                // 上一家没有弃置牌，按照0张处理
                lastDiscardCount = 0;
            } else {
                // 更新上一家弃置的牌数
                lastDiscardCount = discardedCount;
            }
            
            game.updateUI();
            await Utils.delay((typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500);
        }
        
        return { success: true };
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SkillManager };
}
