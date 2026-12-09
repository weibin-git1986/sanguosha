// 玩家类模块

class Player {
    constructor(id, heroKeyOrKeys, isAI = true, isDualHeroMode = false, customName = null, dualHeroSubMode = null) {
        this.id = id;
        this.isAI = isAI;
        this.isDualHeroMode = isDualHeroMode;
        this.dualHeroSubMode = dualHeroSubMode; // 'mingzhu' | 'an' | null
        this.hand = [];
        this.handCards = this.hand;
        this.handCardCount = 0;
        this.equips = {
            weapon: null,
            armor: null,
            horseMinus: null,
            horsePlus: null
        };
        this.judging = [];
        this.isDead = false;
        this.shaCount = 0;
        this.skipPlayPhase = false;
        this.skipDrawPhase = false;
        this.advancedAI = null;
        this.shaking = false;
        this.role = null;
        this.team = null;
        this.roleMark = null;
        this.luoyiActive = false;
        this.lastDamageSource = null;
        this.lastDamageCard = null;
        this.jiuActive = false;
        this.jiuUsedThisTurn = false;
        this.jiuUsedInPhase = '';
        this.currentPhase = '';
        this.flipped = false;
        this.chained = false;
        this.lostAllSkills = false;
        
        this.cardsUsedThisTurn = 0;
        this.usedCardTypesThisTurn = [];
        this.discardedCardTypesThisTurn = [];
        this.dingpinUsedOnTargets = [];
        
        this.stats = {
            kills: 0,
            damageDealt: 0,
            damageTaken: 0,
            cardsUsed: 0,
            cardsDrawn: 0,
            healsGiven: 0,
            skillsUsed: 0
        };
        
        this.heroes = [];
        this.heroStatuses = [];
        
        // 设置自定义名字
        if (customName) {
            this.customName = customName;
        } else if (isDualHeroMode) {
            // 双武将模式下使用默认命名规则
            this.customName = isAI ? `AI玩家${id}` : '自己';
        }
        
        if (isDualHeroMode && Array.isArray(heroKeyOrKeys) && heroKeyOrKeys.length >= 2) {
            this._initDualHero(heroKeyOrKeys, dualHeroSubMode);
        } else {
            const heroKey = Array.isArray(heroKeyOrKeys) ? heroKeyOrKeys[0] : heroKeyOrKeys;
            this._initSingleHero(heroKey);
        }
    }
    
    _initSingleHero(heroKey) {
        if (heroKey && HERO_DATABASE[heroKey]) {
            this.hero = HERO_DATABASE[heroKey];
            this.heroData = this.hero;
            this.heroKey = heroKey;
            this.heroes = [{ 
                key: heroKey, 
                data: this.hero, 
                status: HERO_STATUS.REVEALED,
                slot: HERO_SLOT.PRIMARY 
            }];
            this.heroStatuses = [{ key: heroKey, status: HERO_STATUS.REVEALED }];
            this.name = this.hero.name;
            this.faction = this.hero.faction;
            this.gender = this.hero.gender;
            this.maxHp = this.hero.hp;
            this.hp = this.hero.hp;
            this.skills = this.hero.skills.map(s => ({...s, used: 0, heroKey: heroKey, slot: HERO_SLOT.PRIMARY}));
            this.isDualHeroMode = false;
        } else {
            this.hero = null;
            this.heroData = null;
            this.heroKey = null;
            this.heroes = [];
            this.heroStatuses = [];
            this.name = this.customName || '无名武将';
            this.faction = '未知';
            this.gender = '未知';
            this.maxHp = 4;
            this.hp = 4;
            this.skills = [];
            this.isDualHeroMode = false;
        }
    }
    
    _initDualHero(heroKeys, dualHeroSubMode) {
        const primaryHero = HERO_DATABASE[heroKeys[0]];
        const secondaryHero = HERO_DATABASE[heroKeys[1]];
        
        this.heroes = [
            { 
                key: heroKeys[0], 
                data: primaryHero, 
                status: dualHeroSubMode === 'an' ? HERO_STATUS.HIDDEN : HERO_STATUS.REVEALED,
                slot: HERO_SLOT.PRIMARY 
            },
            { 
                key: heroKeys[1], 
                data: secondaryHero, 
                status: HERO_STATUS.HIDDEN,
                slot: HERO_SLOT.SECONDARY 
            }
        ];
        
        this.heroStatuses = [
            { key: heroKeys[0], status: dualHeroSubMode === 'an' ? HERO_STATUS.HIDDEN : HERO_STATUS.REVEALED },
            { key: heroKeys[1], status: HERO_STATUS.HIDDEN }
        ];
        
        // 暗双将模式：初始武将未亮明时，不显示势力，血量按3点计算
        if (dualHeroSubMode === 'an') {
            this.hero = null;
            this.heroData = null;
            this.name = this.customName || '???/???';
            this.heroDisplayName = '???/???';
            this.faction = '未知';
            this.gender = '未知';
            this.maxHp = 3;
            this.hp = 3;
        } else {
            this.hero = primaryHero;
            this.heroData = primaryHero;
            this.name = this.customName || `${primaryHero.name}/${secondaryHero.name}`;
            this.heroDisplayName = `${primaryHero.name}/${secondaryHero.name}`;
            this.faction = primaryHero.faction;
            this.gender = primaryHero.gender;
            const heroesData = this.heroes.map(h => h.data);
            this.maxHp = calculateDualHeroHP(heroesData);
            this.hp = this.maxHp;
        }
        
        const allSkills = [];
        primaryHero.skills.forEach(s => {
            allSkills.push({...s, used: 0, heroKey: heroKeys[0], slot: HERO_SLOT.PRIMARY, hidden: dualHeroSubMode === 'an'});
        });
        secondaryHero.skills.forEach(s => {
            allSkills.push({...s, used: 0, heroKey: heroKeys[1], slot: HERO_SLOT.SECONDARY, hidden: true});
        });
        this.skills = allSkills;
        
        this.isDualHeroMode = true;
        this.dualHeroSubMode = dualHeroSubMode;
    }
    
    getPrimaryHero() {
        return this.heroes.find(h => h.slot === HERO_SLOT.PRIMARY);
    }
    
    getSecondaryHero() {
        return this.heroes.find(h => h.slot === HERO_SLOT.SECONDARY);
    }
    
    revealHero(slot, game = null) {
        const heroInfo = this.heroes.find(h => h.slot === slot);
        if (heroInfo && heroInfo.status === HERO_STATUS.HIDDEN) {
            heroInfo.status = HERO_STATUS.REVEALED;
            const statusInfo = this.heroStatuses.find(s => s.key === heroInfo.key);
            if (statusInfo) {
                statusInfo.status = HERO_STATUS.REVEALED;
            }
            this.skills.forEach(s => {
                if (s.heroKey === heroInfo.key) {
                    s.hidden = false;
                }
            });
            
            // 暗双将模式：亮主将时设置势力、性别、血量
            if (this.dualHeroSubMode === 'an' && slot === HERO_SLOT.PRIMARY) {
                this._handlePrimaryHeroReveal(heroInfo);
            }
            
            // 亮副将时调整血量上限
            if (this.dualHeroSubMode === 'an' && slot === HERO_SLOT.SECONDARY) {
                this._handleSecondaryHeroReveal(heroInfo, game);
            }
            
            return true;
        }
        return false;
    }
    
    _handlePrimaryHeroReveal(heroInfo) {
        // 联机模式下其他玩家的武将 data 可能被隐藏（data 为 null），此时跳过血量/势力计算
        if (!heroInfo || !heroInfo.data) return;
        this.hero = heroInfo.data;
        this.heroData = heroInfo.data;
        this.faction = heroInfo.data.faction;
        this.gender = heroInfo.data.gender;

        const secondaryHero = this.getSecondaryHero();
        this.name = this.customName || `${heroInfo.data.name}/${secondaryHero ? '???' : ''}`;
        this.heroDisplayName = `${heroInfo.data.name}/${secondaryHero && secondaryHero.data ? secondaryHero.data.name : '???'}`;

        let newMaxHp = heroInfo.data.hp;
        if (this.role === 'lord') newMaxHp += 1;
        this._adjustMaxHpForReveal(newMaxHp);
    }

    _handleSecondaryHeroReveal(heroInfo, game) {
        const primaryHero = this.getPrimaryHero();
        // 增加 heroInfo.data 检查：联机模式下其他玩家的 heroes 信息可能被隐藏（data 为 null）
        // 此时不应进行血量计算，避免 calculateDualHeroHP 读取 null.hp 报错
        if (!primaryHero || !primaryHero.data || !heroInfo || !heroInfo.data) return;

        const heroesData = [primaryHero.data, heroInfo.data];
        let newMaxHp = calculateDualHeroHP(heroesData);
        if (this.role === 'lord') newMaxHp += 1;

        const oldMaxHp = this.maxHp;
        this._adjustMaxHpForReveal(newMaxHp);
        const hpIncrease = newMaxHp - oldMaxHp;

        if (hpIncrease > 0 && this.hp > 0 && game) {
            const logName = (this.isDualHeroMode && this.dualHeroSubMode === 'an')
                ? (this.customName || '玩家')
                : this.name;
            game.log(`${logName} 副将登场，血量上限增加${hpIncrease}点！`, 'skill');
        }

        // 更新名字显示
        this.name = this.customName || `${primaryHero.data.name}/${heroInfo.data.name}`;
        this.heroDisplayName = `${primaryHero.data.name}/${heroInfo.data.name}`;

        if (game) {
            game.updateUI();
        }
    }

    /**
     * 亮将时调整体力上限与当前体力的公共辅助函数
     *
     * 设计机制（2026-07-30 用户确认）：亮将导致体力上限变化时，hp 始终随 maxHp 同步增减，
     * 不区分是否濒死状态。这是专门设计的"亮将脱离濒死"机制，为濒死状态提供另一条回血途径
     *（除桃/酒/技能救援之外的第四种救援方式）。
     *   - maxHp 增加：hp 同步增加（含濒死状态，hp 从 ≤0 增至 >0 可脱离濒死）
     *   - maxHp 减少：hp 按新上限截断
     *
     * @param {number} newMaxHp - 亮将后的新体力上限
     */
    _adjustMaxHpForReveal(newMaxHp) {
        const hpIncrease = newMaxHp - this.maxHp;
        this.maxHp = newMaxHp;
        if (hpIncrease > 0) {
            this.hp += hpIncrease;
        } else {
            this.hp = Math.min(this.hp, this.maxHp);
        }
    }
    
    isHeroRevealed(slot) {
        const heroInfo = this.heroes.find(h => h.slot === slot);
        return heroInfo && heroInfo.status === HERO_STATUS.REVEALED;
    }
    
    /**
     * 双武将同名技能判定：是否有任一已亮将武将持有同名技能。
     * 对齐服务端 BaseSkill.isHidden 的 Bug 4 修复（任一已亮将则视为已亮将）。
     * 场景：主将暗将、副将已亮将且两者拥有同名技能时，该技能本应可用。
     *
     * @param {string} skillName - 技能中文名
     * @returns {boolean}
     */
    hasRevealedHeroWithSkill(skillName) {
        if (!this.isDualHeroMode || !Array.isArray(this.heroes)) return false;
        return this.heroes.some(h => h.status === HERO_STATUS.REVEALED &&
            this.skills.some(s => s.heroKey === h.key && s.name === skillName));
    }

    /**
     * 判断技能在双暗将模式下是否可用。
     * 对齐服务端 BaseSkill.shouldDispatchWhenHidden 的三档守卫：
     *   档 1：锁定技（type=LOCKED）/ revealBehavior='auto' → 放行（亮将时机=触发时机）
     *   档 2：时点触发型非锁定技 → 由各入口走 askRevealForSkill 询问亮将后再放行
     *   档 3：纯主动技（trigger=phaseUse）→ 由 activateSkill 入口统一亮将
     *
     * @param {Object} skill - 技能数据对象（含 heroKey / name / hidden 等字段）
     * @returns {boolean}
     */
    canUseSkill(skill) {
        if (this.lostAllSkills) return false;
        if (!this.isDualHeroMode) return true;

        const heroInfo = this.heroes.find(h => h.key === skill.heroKey);
        if (!heroInfo) return false;

        // 已亮将 → 全部技能放行
        if (heroInfo.status === HERO_STATUS.REVEALED) return true;

        // 双武将同名技能：另一武将已亮将持有同名技能 → 技能可用（无需再亮将）
        if (this.hasRevealedHeroWithSkill(skill.name)) return true;

        // 暗将 → 三档守卫
        const skillId = typeof this.getSkillIdFromName === 'function'
            ? this.getSkillIdFromName(skill.name)
            : (skill.id || '');
        const skillMeta = typeof SKILL_DATABASE !== 'undefined' ? SKILL_DATABASE[skillId] : null;

        // 档 1：锁定技（SKILL_TYPES.LOCKED）/ revealBehavior='auto' 自动生效技 → 放行
        // 优先 type 判定（语义真相源，对齐服务端 BaseSkill.shouldDispatchWhenHidden），
        // revealBehavior 作为补充（处理完杀、救援等 type!=LOCKED 但需自动亮将的）。
        if (skillMeta) {
            if (skillMeta.type === SKILL_TYPES.LOCKED) return true;
            if (skillMeta.revealBehavior === 'auto') return true;
        }

        // 档 2/3：非锁定技统一拦截，按各自入口走亮将后补
        return false;
    }
    
    /**
     * 检查被动技能是否可以使用，如果需要登场则询问玩家
     * 复用 SkillManager.askRevealForSkill 统一亮将入口，避免逻辑重复
     * @param {string} skillName - 技能名称
     * @param {Object} game - 游戏实例
     * @returns {Promise<boolean>} - 是否可以使用该技能
     */
    async canUsePassiveSkill(skillName, game) {
        const skill = this.skills.find(s => s.name === skillName);
        if (!skill) return false;

        // 检查技能是否可以使用
        if (this.canUseSkill(skill)) {
            // 锁定技 / 自动生效技：亮将时机=触发时机，自动调 ensureSkillRevealed 亮将
            // 此前此路径直接 return true 没调 ensureSkillRevealed，导致无双/咆哮等锁定技
            // 在暗将状态下"生效了但武将没亮"（隐藏 bug！）
            if (this.isDualHeroMode && game && game.skillManager) {
                game.skillManager.ensureSkillRevealed(this, skill);
            }
            return true;
        }

        // 双武将模式下，复用 SkillManager.askRevealForSkill 统一处理亮将询问
        // 避免重复造轮子，统一单机/联机模式的亮将流程
        if (this.isDualHeroMode && game && game.skillManager) {
            return await game.skillManager.askRevealForSkill(this, skill, game);
        }

        return false;
    }
    
    getRevealedSkills() {
        return this.skills.filter(s => !s.hidden);
    }
    
    getAllSkills() {
        return this.skills;
    }

    /**
     * 判断玩家是否拥有指定技能（支持英文 id 和中文名匹配）
     * 供共用接口 getAvailableConverts(responseType, player) 内部调用
     * 注意：本方法不考虑 hidden 状态（即未亮将的暗将技能也返回 true）。
     *       转化牌收集场景需额外调用 _isSkillHidden 判断，避免绕过亮将机制。
     */
    hasSkill(skillId) {
        if (!this.skills || !skillId) return false;
        return this.skills.some(s => {
            if (typeof s === 'string') return s === skillId;
            return s.id === skillId || s.name === skillId;
        });
    }

    /**
     * 判断指定技能是否处于隐藏（未亮将）状态
     * 双将模式下未亮将的技能返回 true；单将模式或已亮将返回 false
     * 供转化牌收集逻辑使用（_collectAvailableCards / _canConvertTo），
     * 确保未亮将的转化技不会被自动收集转化牌，必须通过技能按钮触发亮将询问
     */
    _isSkillHidden(skillId) {
        if (!this.skills || !skillId || !this.isDualHeroMode) return false;
        // Bug 4 修复（2026-07-30）：双武将同名技能，任一已亮将则视为已亮将
        //   原实现：some(s => s.hidden === true) 返回 true 若任一同名技能未亮将，
        //           导致主将未亮将而副将已亮将时，已亮将的副将转化技无法自动收集转化牌。
        //   修复：所有同名技能都未亮将才视为暗将（every(s => s.hidden === true)）。
        const sameNameSkills = this.skills.filter(s =>
            (s.id === skillId || s.name === skillId)
        );
        if (sameNameSkills.length === 0) return false;
        return sameNameSkills.every(s => s.hidden === true);
    }

    /**
     * 收集所有可作为指定类型使用的牌（含转换牌：武圣红牌/龙胆闪/急救红色非桃当桃等）
     * 通过共用接口 getAvailableConverts(responseType, this) 获取转换规则，
     * 与 GameResponseDialog 的 sha/shan/qinglong_continue/tao 分支使用完全一致的统一架构
     * @param {string} responseType - 'sha' | 'shan' | 'tao'
     * @param {object} [context] - 限制上下文（如 { isNotMyTurn } 用于急救回合外判断）
     * @returns {Array<Card>} 可作为指定类型使用的牌列表
     */
    _collectAvailableCards(responseType, context = {}) {
        const cards = [];
        const hand = this.hand || this.handCards || [];

        // 1. 真牌
        if (responseType === 'sha') {
            for (const c of hand) {
                if (SHA_KEYS.includes(c.key)) cards.push(c);
            }
        } else if (responseType === 'shan') {
            for (const c of hand) {
                if (c.key === 'shan') cards.push(c);
            }
        } else if (responseType === 'tao') {
            for (const c of hand) {
                if (c.key === 'tao') cards.push(c);
            }
        }

        // 2. 转换牌：直接读取 SKILL_CONVERT_MAP 单一事实源，使用内置 hasSkill 检查
        // 不依赖 window.getAvailableConverts（它要求 player.hasSkill 是函数，联机模式可能不满足）
        if (typeof window !== 'undefined' && window.SKILL_CONVERT_MAP) {
            const rules = window.SKILL_CONVERT_MAP[responseType] || [];
            const isRed = (c) => (typeof c.isRed === 'function' ? c.isRed() : (c.color === 'red' || (c.suit && (typeof c.suit === 'object' ? c.suit.color === 'red' : (c.suit === 'heart' || c.suit === 'diamond')))));

            // restrict 检查：当前仅 isNotMyTurn（急救：回合外限制）
            const checkRestrict = (rule) => {
                if (!rule.restrict) return true;
                if (rule.restrict === 'isNotMyTurn') {
                    return !!context.isNotMyTurn;
                }
                return true;
            };

            for (const rule of rules) {
                if (rule.combine) continue; // 丈八蛇矛合牌需 cardIds，UI 单独处理
                // 重要：未亮将的暗将技能不应被自动收集转化牌（与 GameResponseDialog._collectResponseCardsWithConverts 保持一致）
                //       亮将询问由技能按钮点击触发（Game.activateSkill → askRevealForSkill）
                if (!this.hasSkill(rule.skillId) || this._isSkillHidden(rule.skillId)) continue;
                if (!checkRestrict(rule)) continue;

                if (rule.from === 'red_non_sha') {
                    // 武圣：红色非杀牌当杀
                    const redAsSha = hand.filter(c => isRed(c) && !SHA_KEYS.includes(c.key) && !cards.includes(c));
                    for (const c of redAsSha) {
                        c._convertedBy = rule.skillId;
                        c._convertTo = 'sha';
                        cards.push(c);
                    }
                } else if (rule.from === 'shan' && responseType === 'sha') {
                    // 龙胆：闪当杀
                    const shanAsSha = hand.filter(c => c.key === 'shan' && !cards.includes(c));
                    for (const c of shanAsSha) {
                        c._convertedBy = rule.skillId;
                        c._convertTo = 'sha';
                        cards.push(c);
                    }
                } else if (rule.from === 'sha' && responseType === 'shan') {
                    // 龙胆：杀当闪
                    const shaAsShan = hand.filter(c => SHA_KEYS.includes(c.key) && !cards.includes(c));
                    for (const c of shaAsShan) {
                        c._convertedBy = rule.skillId;
                        c._convertTo = 'shan';
                        cards.push(c);
                    }
                } else if (rule.from === 'red_non_tao' && responseType === 'tao') {
                    // 急救：红色非桃牌当桃（含手牌 + 装备牌，由 includeEquips 标记控制）
                    const sourceCards = rule.includeEquips
                        ? [...hand, ...(this.equips ? Object.values(this.equips).filter(e => e) : [])]
                        : hand;
                    const redAsTao = sourceCards.filter(c => isRed(c) && c.key !== 'tao' && !cards.includes(c));
                    for (const c of redAsTao) {
                        c._convertedBy = rule.skillId;
                        c._convertTo = 'tao';
                        cards.push(c);
                    }
                }
            }
        }

        return cards;
    }

    /**
     * 收集所有可作为【杀】使用的牌（含转换牌）— 向后兼容包装
     */
    _collectAvailableShaCards() {
        return this._collectAvailableCards('sha');
    }

    /**
     * 判断单张牌能否通过转换技当指定类型使用 — 数据驱动，不硬编码技能 ID
     * @param {string} responseType - 'sha' | 'shan'
     * @param {object} card - 待判断的手牌
     * @returns {object|null} 匹配的转换规则（含 skillId/name），不匹配返回 null
     */
    _canConvertTo(responseType, card) {
        if (!card || typeof window === 'undefined' || !window.SKILL_CONVERT_MAP) return null;
        const rules = window.SKILL_CONVERT_MAP[responseType] || [];
        const isRed = (c) => (typeof c.isRed === 'function' ? c.isRed() : (c.color === 'red' || (c.suit && (typeof c.suit === 'object' ? c.suit.color === 'red' : (c.suit === 'heart' || c.suit === 'diamond')))));

        for (const rule of rules) {
            if (rule.combine) continue;
            // 未亮将的暗将技能不应被自动收集转化牌（与 _collectAvailableCards 保持一致）
            if (!this.hasSkill(rule.skillId) || this._isSkillHidden(rule.skillId)) continue;
            if (rule.from === 'red_non_sha' && responseType === 'sha') {
                if (isRed(card) && !SHA_KEYS.includes(card.key)) return rule;
            } else if (rule.from === 'shan' && responseType === 'sha') {
                if (card.key === 'shan') return rule;
            } else if (rule.from === 'sha' && responseType === 'shan') {
                if (SHA_KEYS.includes(card.key)) return rule;
            } else if (rule.from === 'red_non_tao' && responseType === 'tao') {
                if (isRed(card) && card.key !== 'tao') return rule;
            }
        }
        return null;
    }
    
    getHeroInfoForDisplay(viewerIsOwner) {
        if (!this.isDualHeroMode) {
            const primaryHero = this.heroes && this.heroes[0];
            return {
                isDual: false,
                primary: {
                    key: primaryHero ? primaryHero.key : (this.heroKey || 'unknown'),
                    data: primaryHero ? primaryHero.data : (this.heroData || null),
                    revealed: true
                }
            };
        }
        
        const primaryHero = this.getPrimaryHero();
        const secondaryHero = this.getSecondaryHero();
        
        if (!primaryHero || !secondaryHero) {
            return {
                isDual: true,
                primary: {
                    key: primaryHero ? primaryHero.key : (this.heroKeys ? this.heroKeys[0] : 'unknown'),
                    data: primaryHero ? primaryHero.data : null,
                    revealed: primaryHero ? primaryHero.status === HERO_STATUS.REVEALED : false
                },
                secondary: {
                    key: secondaryHero ? secondaryHero.key : (this.heroKeys ? this.heroKeys[1] : 'unknown'),
                    data: secondaryHero ? secondaryHero.data : null,
                    revealed: false
                }
            };
        }
        
        const secondaryRevealed = secondaryHero.status === HERO_STATUS.REVEALED;
        return {
            isDual: true,
            primary: {
                key: primaryHero.key,
                data: primaryHero.data,
                revealed: primaryHero.status === HERO_STATUS.REVEALED
            },
            secondary: {
                key: secondaryHero.key,
                data: (secondaryRevealed || viewerIsOwner) ? secondaryHero.data : null,
                revealed: secondaryRevealed
            }
        };
    }
    
    initAdvancedAI() {
        this.advancedAI = new AdvancedAI(this);
        if (typeof AIDecisionEnhancer !== 'undefined') {
            this.decisionEnhancer = new AIDecisionEnhancer(this);
        }
        if (typeof AIWuxieDecisionMaker !== 'undefined') {
            this.wuxieDecisionMaker = new AIWuxieDecisionMaker(this);
        }
        if (typeof AITeamCooperationManager !== 'undefined') {
            this.teamCooperationManager = new AITeamCooperationManager(this);
        }
        if (typeof AISkillDecisionMaker !== 'undefined') {
            this.skillDecisionMaker = new AISkillDecisionMaker(this);
        }
    }
    
    draw(deck, count, game = null) {
        const cards = deck.draw(count);
        cards.forEach(card => {
            card.owner = this;
            this.hand.push(card);
        });
        this.handCardCount = this.hand.length;
        this.stats.cardsDrawn += cards.length;
        
        // 播放摸牌动画
        if (game && cards.length > 0) {
            game.animateDrawCard(this, cards.length);
        }
        
        return cards;
    }
    
    loseHand(cards) {
        if (!Array.isArray(cards)) cards = [cards];
        const lost = [];
        cards.forEach(card => {
            const idx = this.hand.indexOf(card);
            if (idx > -1) {
                this.hand.splice(idx, 1);
                lost.push(card);
            }
        });
        this.handCardCount = this.hand.length;
        return lost;
    }
    
    removeCard(card) {
        const idx = this.hand.indexOf(card);
        if (idx > -1) {
            this.hand.splice(idx, 1);
            this.handCardCount = this.hand.length;
            return true;
        }
        return false;
    }
    
    async checkAndTriggerLianying(game) {
        if (this.hand.length !== 0) return;
        if (this.isDead) return; // 死亡后不再触发连营
        
        if (typeof eventManager !== 'undefined' && typeof EVENT_TYPES !== 'undefined' && game.skillManager) {
            const context = { player: this, game };
            const results = await game.skillManager.triggerHooks(EVENT_TYPES.LOSE_LAST_HAND, context);
            for (const result of results) {
                if (result && result.canTrigger) {
                    await game.skillManager.executeLianying(game, this);
                }
            }
        } else {
            const lianying = this.skills.find(s => s.name === '连营');
            if (lianying && this.hand.length === 0) {
                // 检查连营技能是否可以使用（双武将模式下需要检查登场状态）
                const canUseLianying = await this.canUsePassiveSkill('连营', game);
                if (canUseLianying) {
                    game.log(`${this.name} 可以发动【连营】`, 'skill');
                    game.showSkillEffect(this, '连营');
                    
                    if (!this.isAI) {
                        const result = await game.askForYesNo('连营', '你已失去最后的手牌，是否摸一张牌？');
                        if (result) {
                            const oldHandCount = this.hand.length;
                            this.draw(game.deck, 1, game);
                            game.log(`${this.name} 摸了一张牌${Utils.formatStateChange(this, { handBefore: oldHandCount })}`, 'card');
                            game.updateUI();
                        }
                    } else {
                        const oldHandCount = this.hand.length;
                        this.draw(game.deck, 1, game);
                        game.log(`${this.name} 摸了一张牌${Utils.formatStateChange(this, { handBefore: oldHandCount })}`, 'card');
                        game.updateUI();
                    }
                }
            }
        }
    }
    
    async loseHandAndTrigger(cards, game) {
        const previousCount = this.hand.length;
        const lost = this.loseHand(cards);
        
        if (this.hand.length === 0 && previousCount > 0) {
            await this.checkAndTriggerLianying(game);
        }
        
        return lost;
    }
    
    async placeCardToDeck(card, game, options = {}) {
        const { position = 'top', reason = 'placeToDeck' } = options;
        
        const previousCount = this.hand.length;
        
        this.loseHand(card);
        
        if (game && game.skillManager) {
            const context = {
                player: this,
                cards: [card],
                reason,
                game
            };
            await game.skillManager.triggerHooks(EVENT_TYPES.CARD_LOST, context);
        }
        
        if (position === 'top') {
            game.deck.cards.unshift(card);
        } else {
            game.deck.cards.push(card);
        }
        game.log(`${this.name} 将一张牌置于牌堆${position === 'top' ? '顶' : '底'}`, 'card');
        
        if (this.hand.length === 0 && previousCount > 0) {
            await this.checkAndTriggerLianying(game);
        }
        
        game.updateUI();
        
        return card;
    }

    async discardCard(card, game, options = {}) {
        const { reason = 'discard', from = 'auto' } = options;

        if (!card) return null;

        let zone = from;
        if (zone === 'auto') {
            if (this.hand.includes(card)) {
                zone = 'hand';
            } else if (Object.values(this.equips).includes(card)) {
                zone = 'equip';
            } else if (this.judging.includes(card)) {
                zone = 'judge';
            } else {
                zone = 'hand';
            }
        }

        if (zone === 'hand') {
            await this.discardCardFromHand(card, game, { reason });
        } else if (zone === 'equip') {
            const slot = Object.keys(this.equips).find(key => this.equips[key] === card);
            if (slot) {
                await this.loseEquip(slot, game, reason);
                await game.deck.discard(card, { type: 'player', player: this, from: 'equip' }, reason);
            }
        } else if (zone === 'judge') {
            const index = this.judging.indexOf(card);
            if (index > -1) {
                this.judging.splice(index, 1);
                await game.deck.discard(card, { type: 'player', player: this, from: 'judge' }, reason);
            }
        }

        game.updateUI();
        return card;
    }

    async discardCardFromHand(cards, game, options = {}) {
        const { reason = 'discard' } = options;
        
        if (!Array.isArray(cards)) cards = [cards];
        
        const previousCount = this.hand.length;
        
        this.loseHand(cards);
        
        await game.deck.discard(cards, { type: 'player', player: this, from: 'hand' }, reason);
        
        if (this.hand.length === 0 && previousCount > 0) {
            await this.checkAndTriggerLianying(game);
        }
        
        game.updateUI();
        
        return cards;
    }
    
    async useCardFromHand(card, game, options = {}) {
        const { reason = 'use', toDiscardPile = true, animateDiscard = true } = options;
        
        const previousCount = this.hand.length;
        
        this.loseHand(card);
        
        if (toDiscardPile) {
            await game.deck.discard(card, { type: 'player', player: this, from: 'hand' }, reason, { animate: animateDiscard });
        }
        
        if (this.hand.length === 0 && previousCount > 0) {
            await this.checkAndTriggerLianying(game);
        }
        
        game.updateUI();
        
        return card;
    }
    
    async playCardFromHand(card, game, options = {}) {
        const { reason = 'play', toDiscardPile = true, animateDiscard = true } = options;
        
        const previousCount = this.hand.length;
        
        this.loseHand(card);
        
        if (toDiscardPile) {
            // 已播放"打出/响应"动画时传 animateDiscard:false，避免再飞一次弃牌堆看似打出两次
            await game.deck.discard(card, { type: 'player', player: this, from: 'hand' }, reason, { animate: animateDiscard });
        }
        
        if (this.hand.length === 0 && previousCount > 0) {
            await this.checkAndTriggerLianying(game);
        }
        
        game.updateUI();
        
        return card;
    }
    
    async giveCardFromHand(card, game, target, options = {}) {
        const { reason = 'give' } = options;
        
        const previousCount = this.hand.length;
        
        this.loseHand(card);
        
        if (game && game.skillManager) {
            const context = {
                player: this,
                cards: [card],
                reason,
                game
            };
            await game.skillManager.triggerHooks(EVENT_TYPES.CARD_LOST, context);
        }
        
        if (game && game.animateCardTransfer) {
            await game.animateCardTransfer(card, this, target);
        }
        
        target.gainCards(card);
        
        if (this.hand.length === 0 && previousCount > 0) {
            await this.checkAndTriggerLianying(game);
        }
        
        game.updateUI();
        
        return card;
    }
    
    async takeCardFromHand(card, game, taker, options = {}) {
        const { reason = 'take' } = options;
        
        const previousCount = this.hand.length;
        
        this.loseHand(card);
        
        if (game && game.skillManager) {
            const context = {
                player: this,
                cards: [card],
                reason,
                game
            };
            await game.skillManager.triggerHooks(EVENT_TYPES.CARD_LOST, context);
        }
        
        if (game && game.animateCardTransfer) {
            await game.animateCardTransfer(card, this, taker);
        }
        
        taker.gainCards(card);
        
        if (this.hand.length === 0 && previousCount > 0) {
            await this.checkAndTriggerLianying(game);
        }
        
        game.updateUI();
        
        return card;
    }
    
    async takeCardFromEquip(slot, game, taker, options = {}) {
        const { reason = 'take' } = options;
        
        const equip = await this.loseEquip(slot, game, reason);
        if (!equip) return null;
        
        if (game && game.animateCardTransfer) {
            await game.animateCardTransfer(equip, this, taker);
        }
        
        taker.gainCards(equip);
        
        game.updateUI();
        
        return equip;
    }
    
    async takeCardFromJudge(card, game, taker, options = {}) {
        const { reason = 'take' } = options;

        const index = this.judging.indexOf(card);
        if (index === -1) return null;
        this.judging.splice(index, 1);

        // 修复（2026-07-29，转化牌离开判定区未恢复原属性 bug）：
        //   官方规则：转化技（国色/奇袭）把源牌当延时锦囊使用，离开判定区时应恢复为原牌属性。
        //   场景：对方判定区贴着国色转化的乐不思蜀（原方块杀），被【顺手牵羊】拿走时应变回【杀】。
        //   与服务端 GameEngine.takeCardFromJudge + Utils.restoreCardAttributes 对齐。
        if (card && card.isConvertedCard && card.convertedCards && card.convertedCards.length > 0) {
            const original = card.convertedCards[0];
            card.key = original.key;
            card.name = original.name;
            if (original.element !== undefined) card.element = original.element;
            if (original.color !== undefined) card.color = original.color;
            delete card.isConvertedCard;
            delete card.convertedBy;
            delete card.convertedCards;
            delete card.effectiveName;
            if (card.data && original.key && typeof CARD_DATABASE !== 'undefined' && CARD_DATABASE[original.key]) {
                card.data = { ...CARD_DATABASE[original.key] };
            }
        }

        if (game && game.skillManager) {
            const context = {
                player: this,
                cards: [card],
                reason,
                game
            };
            await game.skillManager.triggerHooks(EVENT_TYPES.CARD_LOST, context);
        }
        
        if (game && game.animateCardTransfer) {
            await game.animateCardTransfer(card, this, taker);
        }
        
        taker.gainCards(card);
        
        game.updateUI();
        
        return card;
    }
    
    async takeCardFromPlayer(card, game, taker, options = {}) {
        if (this.hand.includes(card)) {
            return await this.takeCardFromHand(card, game, taker, options);
        }
        
        const slot = Object.keys(this.equips).find(key => this.equips[key] === card);
        if (slot) {
            return await this.takeCardFromEquip(slot, game, taker, options);
        }
        
        if (this.judging.includes(card)) {
            return await this.takeCardFromJudge(card, game, taker, options);
        }
        
        return null;
    }
    
    gainCards(cards) {
        if (!Array.isArray(cards)) cards = [cards];
        cards.forEach(card => {
            card.owner = this;
            this.hand.push(card);
        });
        this.handCardCount = this.hand.length;
    }
    
    async equip(card, game) {
        const slot = card.subtype === 'horse' ? 
            (card.horseType === 'minus' ? 'horseMinus' : 'horsePlus') : card.subtype;
        
        if (this.equips[slot]) {
            const oldEquip = this.equips[slot];
            if (oldEquip.key === 'baiyin' && this.hp < this.maxHp) {
                if (!game || !game.isOnlineMode) {
                    await this.heal(1, this);
                    game.log(`【白银狮子】失去时回复1点体力`, 'skill');
                    game.showSkillEffect(this, '白银狮子', { equipKey: '白银狮子' });
                }
            }
            await game.deck.discard(oldEquip, { type: 'player', player: this, from: 'equip' });
            
            // 触发失去装备事件（枭姬）
            if (game && game.skillManager) {
                const context = { player: this, game, equipType: slot, reason: 'lose' };
                const results = await game.skillManager.triggerHooks(EVENT_TYPES.EQUIP_LOSE, context);
                for (const result of results) {
                    if (result && result.canTrigger) {
                        await game.skillManager.executeXiaoji(game, this);
                    }
                }
            }
        }
        
        this.equips[slot] = card;
    }
    
    async equipFromHand(card, game) {
        const hadOneCard = this.hand.length === 1;
        this.loseHand(card);
        await this.equip(card, game);
        if (hadOneCard && this.hand.length === 0) {
            await this.checkAndTriggerLianying(game);
        }
    }
    
    // 统一处理失去装备的逻辑，包括白银狮子效果
    async loseEquip(slot, game, reason = 'lose') {
        if (!this.equips[slot]) return null;

        const equip = this.equips[slot];

        // 处理白银狮子失去时的效果（死亡时不触发）
        if (equip.key === 'baiyin' && this.hp < this.maxHp && reason !== 'death') {
            if (!game || !game.isOnlineMode) {
                await this.heal(1, this);
                game.log(`【白银狮子】失去时回复1点体力`, 'skill');
                game.showSkillEffect(this, '白银狮子', { equipKey: '白银狮子' });
            }
        }
        
        // 触发枭姬技能
        if (game && game.skillManager) {
            const context = { player: this, game, equipType: slot, reason: reason };
            const results = await game.skillManager.triggerHooks(EVENT_TYPES.EQUIP_LOSE, context);
            for (const result of results) {
                if (result && result.canTrigger) {
                    await game.skillManager.executeXiaoji(game, this);
                }
            }
        }
        
        this.equips[slot] = null;
        return equip;
    }
    
    async flip() {
        this.flipped = !this.flipped;
        game.log(`${this.name} 的武将牌被${this.flipped ? '翻面' : '翻回'}`, 'system');
        game.updateUI();
        
        // 触发法恩事件（异步处理）
        if (typeof eventManager !== 'undefined' && typeof EVENT_TYPES !== 'undefined' && game.skillManager) {
            for (const p of game.players) {
                if (!p.isDead && game.skillManager.getPlayerSkill(p, 'faen')) {
                    await game.skillManager.executeFaen(game, p, this);
                }
            }
        }
    }
    
    async takeDamage(amount, source = null, card = null, element = null, isChainDamage = false) {
        let damageType = 'normal';
        if (element) {
            damageType = element;
        } else if (card && card.data && card.data.element) {
            damageType = card.data.element;
        }

        // 检查攻击方是否具有"无视防具"效果（青钢剑或天义胜利）
        // 注意：连环传导伤害不享受无视防具效果
        // 修复（2026-07-14）：天义状态读取改为通过 source.isTianyiActive/isTianyiWon 方法
        const sourceHasQinggang = source && source.equips && source.equips.weapon && source.equips.weapon.key === 'qinggang';
        const sourceHasTianyiArmor = source && typeof source.isTianyiActive === 'function' && source.isTianyiActive() && source.isTianyiWon();
        const ignoreArmor = (sourceHasQinggang || sourceHasTianyiArmor) && isShaCard(card) && !isChainDamage;

        if (damageType === 'fire' && this.equips.armor && this.equips.armor.key === 'tengjia' && !ignoreArmor) {
            amount += 1;
            game.log(`【藤甲】受到火焰伤害，伤害+1！`, 'skill');
            game.showSkillEffect(this, '藤甲', { equipKey: '藤甲' });
        }

        if (this.equips.armor && this.equips.armor.key === 'baiyin' && amount > 1 && !ignoreArmor) {
            const originalAmount = amount;
            amount = 1;
            game.log(`【白银狮子】效果：伤害从${originalAmount}点减少到${amount}点`, 'skill');
            game.showSkillEffect(this, '白银狮子', { equipKey: '白银狮子' });
        }

        this.lastDamageSource = source;
        this.lastDamageCard = card;

        const wasFlipped = this.flipped;

        const beforeEventResult = await eventManager.emit(EVENT_TYPES.DAMAGE_BEFORE, {
            target: this,
            source,
            card,
            amount,
            damageType,
            isChainDamage,
            game
        });
        
        // 检查是否有技能防止了此伤害（如潜袭）
        // beforeEventResult可能是嵌套数组，需要展平处理
        const flattenResults = (arr) => {
            const result = [];
            for (const item of arr) {
                if (item === undefined || item === null) continue;
                if (Array.isArray(item)) {
                    result.push(...flattenResults(item));
                } else {
                    result.push(item);
                }
            }
            return result;
        };
        
        const flatResults = flattenResults(beforeEventResult);
        for (const result of flatResults) {
            if (result && result.cancelled) {
                return 0;
            }
        }
        
        const beforeResult = await this.onBeforeDamage(amount, source, card, damageType);
        if (beforeResult.cancelled) {
            return 0;
        }
        if (beforeResult.transferredTo) {
            game.log(`${this.name} 的伤害被转移给 ${beforeResult.transferredTo.name}`, 'skill');
            return await beforeResult.transferredTo.takeDamage(amount, source, card, element);
        }

        const oldHp = this.hp;
        const oldHandCount = this.hand.length;
        this.hp -= amount;
        
        await eventManager.emit(EVENT_TYPES.DAMAGE_ON, {
            target: this,
            source,
            card,
            amount,
            damageType
        });
        
        await game.showDamage(this, amount);
        game.log(`${this.name} 受到${amount}点伤害${Utils.formatStateChange(this, { hpBefore: oldHp, handBefore: oldHandCount })}`, 'damage');
        
        game.updateUI();
        
        const actionDelay = game.animationManager ? game.animationManager.aiActionDelay : 500;
        await Utils.delay(actionDelay);
        
        // 统计受到伤害
        this.stats.damageTaken += amount;
        
        // 统计造成伤害
        if (source && source !== this) {
            source.stats.damageDealt += amount;
        }

        if (this.hp <= 0) {
            await this.dying(source);
        }

        const shouldPropagateChain = this.chained && (damageType === 'fire' || damageType === 'thunder') && !isChainDamage;
        if (shouldPropagateChain) {
            await this.propagateChainDamage(amount, source, card, damageType, this);
        }

        if (this.isDead) {
            return amount;
        }

        await this.onAfterDamage(amount, source, card, damageType);
        
        await eventManager.emit(EVENT_TYPES.DAMAGE_AFTER, {
            target: this,
            source,
            card,
            amount,
            damageType
        });
        
        if (source && source.isAI && source.advancedAI) {
            source.advancedAI.updateIdentityProbability(source, 'damage', this, game);
        }
        game.players.forEach(p => {
            if (p.isAI && p.advancedAI && p !== source && p !== this && source) {
                p.advancedAI.updateIdentityProbability(source, 'damage', this, game);
            }
        });

        const jiushi = this.skills.find(s => s.name === '酒诗');
        if (jiushi && wasFlipped && this.flipped) {
            // 检查酒诗技能是否可以使用（双武将模式下需要检查登场状态）
            const canUseJiushi = await this.canUsePassiveSkill('酒诗', game);
            if (canUseJiushi) {
                let useJiushi = false;

                if (!this.isAI) {
                    const result = await game.askForYesNo('酒诗', `是否发动【酒诗】，将武将牌翻回正面？`);
                    if (result) useJiushi = true;
                } else {
                    useJiushi = true;
                }

                if (useJiushi) {
                    this.flip();
                    game.log(`${this.name} 发动【酒诗】，将武将牌翻回正面`, 'skill');
                    game.showSkillEffect(this, '酒诗');
                    game.updateUI();
                }
            }
        }

        return amount;
    }

    async loseHp(amount) {
        const oldHp = this.hp;
        const oldHandCount = this.hand.length;
        this.hp -= amount;
        await game.showDamage(this, amount);
        game.log(`${this.name} 失去${amount}点体力${Utils.formatStateChange(this, { hpBefore: oldHp, handBefore: oldHandCount })}`, 'damage');

        soundManager.playLoseHp();

        if (this.hp <= 0) {
            await this.dying(null);
            if (this.isDead) {
                return amount;
            }
        }

        game.updateUI();
        return amount;
    }

    async onBeforeDamage(amount, source, card, damageType) {
        return { cancelled: false, transferredTo: null };
    }
    
    async onAfterJudge(judgeCard, judgePlayer) {
        if (typeof eventManager !== 'undefined' && typeof EVENT_TYPES !== 'undefined' && game.skillManager) {
            const context = { player: this, judgePlayer, judgeCard, game };
            const results = await game.skillManager.triggerHooks(EVENT_TYPES.JUDGE_AFTER, context);
            
            for (const result of results) {
                if (result && result.canGain) {
                    await game.skillManager.executeTiandu(game, this, judgeCard);
                }
                if (result && result.canDraw) {
                    await game.skillManager.executeSongwei(game, this);
                }
            }
        } else {
            const tiandu = this.skills.find(s => s.name === '天妒');
            if (tiandu && judgePlayer === this) {
                // 检查天妒技能是否可以使用（双武将模式下需要检查登场状态）
                const canUseTiandu = await this.canUsePassiveSkill('天妒', game);
                if (canUseTiandu) {
                    game.log(`${this.name} 发动【天妒】`, 'skill');
                    game.showSkillEffect(this, '天妒');
                    const newCard = new Card(judgeCard.key, judgeCard.suit, judgeCard.rank);
                    newCard.owner = this;
                    await game.animateCardFly(newCard, document.getElementById('center-area'), game.getPlayerElement(this), 500);
                    this.hand.push(newCard);
                    game.log(`${this.name} 获得判定牌【${judgeCard.getFullName()}】`, 'card');
                    this.handCardCount = this.hand.length;
                    game.updateUI();
                }
            }
            
            // 检查颂威技能是否可以使用（双武将模式下需要检查登场状态）
            const songwei = this.skills.find(s => s.name === '颂威' && s.isLordSkill);
            if (songwei && judgePlayer !== this) {
                const canUseSongwei = await this.canUsePassiveSkill('颂威', game);
                if (canUseSongwei && this.role === 'lord' && judgePlayer.faction === 'wei' &&
                    (judgeCard.suit === SUITS.SPADE || judgeCard.suit === SUITS.CLUB)) {
                    // AI 默认发动；人类玩家弹确认框（"可以"语义）
                    let useSongwei = true;
                    if (!this.isAI) {
                        useSongwei = await game.askForYesNo(
                            '颂威',
                            `${judgePlayer.name}的判定牌为黑色，是否发动主公技【颂威】摸一张牌？`
                        );
                    }
                    if (useSongwei) {
                        game.log(`${this.name} 的主公技【颂威】触发！`, 'skill');
                        game.showSkillEffect(this, '颂威');
                        const oldHandCount = this.hand.length;
                        this.draw(game.deck, 1, game);
                        game.log(`${this.name} 摸了一张牌${Utils.formatStateChange(this, { handBefore: oldHandCount })}`, 'card');
                        game.updateUI();
                    }
                }
            }
        }
    }

    async onAfterUseShan(shanPlayer, shanCard) {
        const leiji = this.skills.find(s => s.name === '雷击');
        if (leiji && shanPlayer === this) {
            // 检查雷击技能是否可以使用（双武将模式下需要检查登场状态）
            const canUseLeiji = await this.canUsePassiveSkill('雷击', game);
            if (!canUseLeiji) return;
            
            let validTargets = game.players.filter(p => p !== this && !p.isDead);

            if (validTargets.length > 0) {
                if (!this.isAI) {
                    const useLeiji = await game.askForYesNo('雷击', '是否发动【雷击】？');
                    if (!useLeiji) return;
                    
                    game.log(`${this.name} 发动【雷击】`, 'skill');
                    
                    return new Promise((resolve) => {
                        game.showSkillTargets(validTargets, async (target) => {
                            game.clearTargetSelection();
                            
                            if (target) {
                                game.showSkillEffect(this, '雷击', { targets: [target] });
                                game.log(`${this.name} 选择对 ${target.name} 进行雷击`, 'skill');

                                const judgeResult = await game.judge(this, null, null, '雷击');
                                if (judgeResult.suit === SUITS.SPADE) {
                                    game.log(`判定结果为黑桃！${target.name} 受到2点雷电伤害！`, 'skill');
                                    await target.takeDamage(2, this, null, 'thunder');
                                } else {
                                    game.log(`判定结果不为黑桃，雷击失败。`, 'system');
                                }
                                game.updateUI();
                            }
                            
                            game.clearSkillState();
                            resolve();
                        });
                    });
                } else {
                    let target = null;
                    const enemyTargets = validTargets.filter(p => !game.isTeammate(this, p));
                    if (enemyTargets.length > 0) {
                        enemyTargets.sort((a, b) => a.hp - b.hp);
                        target = enemyTargets[0];
                    } else {
                        target = validTargets[Utils.randomInt(0, validTargets.length - 1)];
                    }

                    if (target) {
                        game.log(`${this.name} 发动【雷击】`, 'skill');
                        game.showSkillEffect(this, '雷击', { targets: [target] });
                        game.log(`${this.name} 选择对 ${target.name} 进行雷击`, 'skill');

                        const judgeResult = await game.judge(this, null, null, '雷击');
                        if (judgeResult.suit === SUITS.SPADE) {
                            game.log(`判定结果为黑桃！${target.name} 受到2点雷电伤害！`, 'skill');
                            await target.takeDamage(2, this, null, 'thunder');
                        } else {
                            game.log(`判定结果不为黑桃，雷击失败。`, 'system');
                        }
                        game.updateUI();
                    }
                }
            }
        }
    }

    async handleYiji(damageAmount) {
        for (let i = 0; i < damageAmount; i++) {
            game.log(`${this.name} 发动【遗计】`, 'skill');
            game.showSkillEffect(this, '遗计');

            const cards = game.deck.draw(2);
            if (cards.length === 0) break;

            if (!this.isAI) {
                await game.handleYijiHuman(this, cards);
            } else {
                await game.handleYijiAI(this, cards);
            }

            game.updateUI();
            await Utils.delay((typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500);
        }
    }

    async onAfterDamage(amount, source, card, damageType) {
        const yiji = this.skills.find(s => s.name === '遗计');
        if (yiji) {
            const canUseYiji = await this.canUsePassiveSkill('遗计', game);
            if (canUseYiji) {
                let useYiji = false;
                if (!this.isAI) {
                    useYiji = await game.askForYesNo('遗计', `你受到了伤害，是否发动【遗计】摸牌？`);
                } else {
                    useYiji = true;
                }
                if (useYiji) {
                    await this.handleYiji(amount);
                }
            }
        }

        const jianxiong = this.skills.find(s => s.name === '奸雄');
        if (jianxiong && card) {
            // 虚拟卡牌无关联牌检查（2026-07-28 用户硬约束 bug 修复，与服务端 JianxiongSkill 对齐）
            // 官方规则：奸雄获得"对玩家造成伤害的牌"，必须是实际存在的卡牌
            // - 实体卡牌（如杀/决斗/南蛮入侵）→ 可获得
            // - 转化牌（如武圣红牌当杀、乱击2张同花色当万箭齐发）→ 取 convertedCards 中的源牌
            // - 虚拟卡牌无关联牌（如离间虚拟决斗）→ 不可获得（无实际造成伤害的牌）
            //   离间弃置的牌是 cost（发动代价），不是转化牌的源牌，故虚拟决斗无 convertedCards
            const isVirtualWithoutSource = (card.isVirtual || card.isConvertedCard)
                && (!card.convertedCards || card.convertedCards.length === 0);
            if (isVirtualWithoutSource) {
                game.log(`${this.name} 无法发动【奸雄】：造成伤害的${Utils.formatCardSimple(card)}是虚拟卡牌（无关联实体牌）`, 'skill');
                return;
            }

            const canUseJianxiong = await this.canUsePassiveSkill('奸雄', game);
            if (canUseJianxiong) {
                let useJianxiong = false;
                if (!this.isAI) {
                    useJianxiong = await game.askForYesNo('奸雄', `你受到了伤害，是否发动【奸雄】获得造成伤害的牌？`);
                } else {
                    useJianxiong = true;
                }
                if (useJianxiong) {
                    game.log(`${this.name} 发动【奸雄】`, 'skill');
                    game.showSkillEffect(this, '奸雄');

                    if (card.convertedCards && card.convertedCards.length > 0) {
                        const gainedCardsDesc = [];
                        for (const convertedCard of card.convertedCards) {
                            const cardKey = convertedCard.key || (convertedCard.data && convertedCard.data.key);
                            const cardSuit = convertedCard.suit;
                            const cardRank = convertedCard.rank;
                            const newCard = new Card(cardKey, cardSuit, cardRank);
                            newCard.owner = this;
                            await game.animateCardFly(newCard, document.getElementById('discard-area'), game.getPlayerElement(this), 500);
                            this.hand.push(newCard);
                            gainedCardsDesc.push(Utils.formatCard(newCard));
                        }
                        this.handCardCount = this.hand.length;
                        // 日志完善（2026-07-28）：记录具体获得的卡牌名称
                        game.log(`${this.name} 发动【奸雄】，获得造成伤害的${card.convertedCards.length}张牌：${gainedCardsDesc.join('、')}`, 'card');
                    } else {
                        const newCard = new Card(card.key, card.suit, card.rank);
                        newCard.owner = this;
                        await game.animateCardFly(newCard, document.getElementById('discard-area'), game.getPlayerElement(this), 500);
                        const oldHandCount = this.hand.length;
                        this.hand.push(newCard);
                        this.handCardCount = this.hand.length;
                        // 日志完善（2026-07-28）：记录具体获得的卡牌名称
                        game.log(`${this.name} 发动【奸雄】，获得造成伤害的牌：${Utils.formatCard(newCard)}${Utils.formatStateChange(this, { handBefore: oldHandCount })}`, 'card');
                    }
                }
            }
        }
        
        const ganglie = this.skills.find(s => s.name === '刚烈');
        if (ganglie && source && source !== this && !source.isDead) {
            // 检查刚烈技能是否可以使用（双武将模式下需要检查登场状态）
            const canUseGanglie = await this.canUsePassiveSkill('刚烈', game);
            if (!canUseGanglie) return;
            
            const isEnemy = this.advancedAI && !this.advancedAI.isAlly(game, source);
            if (isEnemy || !this.advancedAI) {
                // 询问是否发动刚烈
                let useGanglie = false;
                if (!this.isAI) {
                    useGanglie = await game.askForYesNo('刚烈', `你受到了${source.name}的伤害，是否发动【刚烈】？`);
                } else {
                    // AI根据手牌和体力判断
                    useGanglie = true; // 简化AI逻辑，默认发动
                }
                
                if (!useGanglie) {
                    return; // 选择不发动
                }
                
                game.log(`${this.name} 发动【刚烈】`, 'skill');
                game.showSkillEffect(this, '刚烈', { targets: [source] });

            const judgeResult = await game.judge(this, null, null, '刚烈');

            if (judgeResult.suit !== SUITS.HEART) {
                game.log(`判定结果不为红桃！${source.name} 需选择一项`, 'skill');
                
                let choice = null;
                
                if (!source.isAI) {
                    const result = await game.askForYesNo(
                        '刚烈',
                        `【刚烈】判定生效！请选择一项：`,
                        '弃置两张手牌',
                        '受到1点伤害'
                    );
                    choice = result ? 'discard' : 'damage';
                } else {
                    if (source.hand.length >= 2) {
                        choice = 'discard';
                    } else {
                        choice = 'damage';
                    }
                }
                
                if (choice === 'discard') {
                    if (source.hand.length >= 2) {
                        let toDiscard = [];
                        
                        if (!source.isAI) {
                            const result = await game.askForHandSelect({
                                title: '刚烈',
                                minCount: 2,
                                maxCount: 2
                            });
                            if (result.confirmed && result.cards.length === 2) {
                                toDiscard = result.cards;
                            } else {
                                toDiscard = source.hand.slice(0, 2);
                            }
                        } else {
                            toDiscard = source.hand.slice(0, 2);
                        }
                        
                        for (const c of toDiscard) await source.discardCard(c, game, { reason: 'ganglie' });
                        game.log(`${source.name} 弃置了两张手牌`, 'system');
                    } else if (source.hand.length === 1) {
                        await source.discardCard(source.hand[0], game, { reason: 'ganglie' });
                        await source.takeDamage(1, this);
                        game.log(`${source.name} 弃置一张手牌并受到1点伤害`, 'system');
                    } else {
                        await source.takeDamage(1, this);
                        game.log(`${source.name} 没有手牌，受到1点伤害`, 'system');
                    }
                } else {
                    await source.takeDamage(1, this);
                    game.log(`${source.name} 受到1点伤害`, 'system');
                }
            } else {
                game.log('判定结果为红桃，刚烈失效！', 'system');
            }
            game.updateUI();
            }
        }
        
        const fankui = this.skills.find(s => s.name === '反馈');
        if (fankui && source && source !== this && !source.isDead) {
            // 检查反馈技能是否可以使用（双武将模式下需要检查登场状态）
            const canUseFankui = await this.canUsePassiveSkill('反馈', game);
            if (!canUseFankui) return;
            
            const isEnemy = this.advancedAI && !this.advancedAI.isAlly(game, source);
            if ((isEnemy || !this.advancedAI) && (source.hand.length > 0 || Object.values(source.equips).some(e => e))) {
                game.log(`${this.name} 发动【反馈】`, 'skill');
                game.showSkillEffect(this, '反馈', { targets: [source] });
                
                const allCards = [];
                const handCards = [...source.hand];
                
                handCards.forEach(cardItem => {
                    allCards.push(cardItem);
                });
                
                Object.entries(source.equips).forEach(([slot, equip]) => {
                    if (equip) {
                        allCards.push(equip);
                    }
                });
                
                if (allCards.length > 0) {
                    let selectedCardOrEquip = null;
                    
                    if (!this.isAI) {
                        const result = await game.askForCardSelect(
                            '反馈',
                            `请选择要获得 ${source.name} 的哪张牌`,
                            allCards,
                            handCards
                        );
                        if (result.confirmed && result.card) {
                            selectedCardOrEquip = result.card;
                        } else {
                            selectedCardOrEquip = allCards[Utils.randomInt(0, allCards.length - 1)];
                        }
                    } else {
                        selectedCardOrEquip = allCards[Utils.randomInt(0, allCards.length - 1)];
                    }
                    
                    if (source.hand.includes(selectedCardOrEquip)) {
                        const oldHandCount = this.hand.length;
                        await source.takeCardFromHand(selectedCardOrEquip, game, this, { reason: 'fankui' });
                        game.log(`${this.name} 获得 ${source.name} 的【${selectedCardOrEquip.getFullName()}】${Utils.formatStateChange(this, { handBefore: oldHandCount })}`, 'system');
                    } else {
                        const slot = Object.keys(source.equips).find(key => source.equips[key] === selectedCardOrEquip);
                        if (slot) {
                            const oldHandCount = this.hand.length;
                            await source.takeCardFromEquip(slot, game, this, { reason: 'fankui' });
                            game.log(`${this.name} 获得 ${source.name} 的【${selectedCardOrEquip.getFullName()}】${Utils.formatStateChange(this, { handBefore: oldHandCount })}`, 'system');
                        }
                    }
                    game.updateUI();
                }
            }
        }

        if (card && SHA_KEYS.includes(card.key) && !this.isDead) {
            for (const p of game.players) {
                if (p.isDead) continue;
                const beige = p.skills.find(s => s.name === '悲歌');
                const pHandCards = p.hand || [];
                const pEquipCards = Object.values(p.equips || {}).filter(e => e !== null);
                if (beige && (pHandCards.length > 0 || pEquipCards.length > 0)) {
                    await game.handleBeige(p, this);
                }
            }
        }
        
        const fangzhu = this.skills.find(s => s.name === '放逐');
        if (fangzhu) {
            // 检查放逐技能是否可以使用（双武将模式下需要检查登场状态）
            const canUseFangzhu = await this.canUsePassiveSkill('放逐', game);
            if (canUseFangzhu) {
                const lostHp = this.maxHp - this.hp;
                if (lostHp > 0) {
                    let useFangzhu = false;
                    let target = null;
                    
                    if (!this.isAI) {
                        const validTargets = game.players.filter(p => p !== this && !p.isDead);
                        const result = await game.askForYesNo('放逐', `是否发动【放逐】，令一名其他角色翻面并摸${lostHp}张牌？`);
                        if (result) {
                            target = await game.selectFangzhuTarget(this, validTargets);
                            if (target) useFangzhu = true;
                        }
                    } else if (this.advancedAI) {
                        // 放逐可以指定任意其他角色，因此AI需要同时考虑敌方和友方
                        // 1) 优先选择威胁最大的敌方（DEBUFF_CONTROL效果：翻面使其跳过回合）
                        // 2) 没有敌方时，选择已损失体力最多的友方（让其摸lostHp张牌）
                        const allValidTargets = game.players.filter(p => p !== this && !p.isDead);
                        const enemies = this.advancedAI.getEnemies(game).filter(p => p !== this && !p.isDead);
                        if (enemies.length > 0) {
                            const sortedEnemies = this.advancedAI.sortTargetsByPriority(enemies, SKILL_DATABASE['fangzhu'], game);
                            target = sortedEnemies[0];
                            useFangzhu = true;
                        } else {
                            // 没有敌方时，尝试为已损失的友方补充手牌
                            const allies = allValidTargets.filter(p => this.advancedAI.isAlly(game, p));
                            const injuredAllies = allies.filter(p => (p.maxHp - p.hp) > 0);
                            if (injuredAllies.length > 0) {
                                injuredAllies.sort((a, b) => (b.maxHp - b.hp) - (a.maxHp - a.hp));
                                target = injuredAllies[0];
                                useFangzhu = true;
                            } else if (allies.length > 0) {
                                // 没有任何已损失体力的友方时，仍可选择一名友方
                                target = allies[0];
                                useFangzhu = true;
                            }
                        }
                    } else if (this.isAI) {
                        // 无 advancedAI 的简单 AI：随机选择一名其他角色
                        const candidates = game.players.filter(p => p !== this && !p.isDead);
                        if (candidates.length > 0) {
                            target = candidates[Math.floor(Math.random() * candidates.length)];
                            useFangzhu = true;
                        }
                    }
                    
                    if (useFangzhu && target) {
                        game.log(`${this.name} 发动【放逐】`, 'skill');
                        game.showSkillEffect(this, '放逐', { targets: [target] });
                        
                        target.flip();
                        
                        const oldHandCount = target.hand.length;
                        target.draw(game.deck, lostHp, game);
                        game.log(`${target.name} 摸了 ${lostHp} 张牌${Utils.formatStateChange(target, { handBefore: oldHandCount })}`, 'card');
                        
                        game.updateUI();
                    }
                }
            }
        }
    }
    
    async heal(amount, sourcePlayer = null) {
        await eventManager.emit(EVENT_TYPES.HEAL_BEFORE, { 
            target: this, 
            amount: amount, 
            source: sourcePlayer 
        });
        
        const beforeResult = await game.triggerTiming('beforeHeal', { 
            player: this, 
            amount: amount, 
            source: sourcePlayer 
        });
        
        let finalAmount = beforeResult.data?.modifiedAmount || amount;
        
        for (const skill of this.skills) {
            if (skill.trigger === 'healBonus' && skill.isLordSkill) {
                if (skill.name === '救援' && this.role === 'lord' && sourcePlayer && sourcePlayer.heroData && sourcePlayer.heroData.faction === 'wu') {
                    game.log(`${this.name} 的主公技【救援】触发！`, 'skill');
                    game.showSkillEffect(this, '救援');
                    finalAmount = 2;
                }
            }
        }
        
        const oldHp = this.hp;
        const oldHandCount = this.hand.length;
        this.hp = Math.min(this.hp + finalAmount, this.maxHp);
        const actualHeal = this.hp - oldHp;

        if (actualHeal > 0) {
            await eventManager.emit(EVENT_TYPES.HEAL_ON, { 
                target: this, 
                amount: actualHeal, 
                source: sourcePlayer 
            });
            
            game.log(`${this.name} 回复${actualHeal}点体力${Utils.formatStateChange(this, { hpBefore: oldHp, handBefore: oldHandCount })}`, 'heal');
            
            // 统计治疗量
            if (sourcePlayer && sourcePlayer !== this) {
                sourcePlayer.stats.healsGiven += actualHeal;
            }
        }

        await game.triggerTiming('onHeal', { 
            player: this, 
            amount: actualHeal, 
            source: sourcePlayer 
        });
        
        await eventManager.emit(EVENT_TYPES.HEAL_AFTER, { 
            target: this, 
            amount: actualHeal, 
            source: sourcePlayer 
        });
        
        await game.triggerTiming('afterHeal', { 
            player: this, 
            amount: actualHeal, 
            source: sourcePlayer 
        });
        
        if (sourcePlayer && sourcePlayer.isAI && sourcePlayer.advancedAI) {
            sourcePlayer.advancedAI.updateIdentityProbability(sourcePlayer, 'heal', this, game);
        }
        
        return actualHeal;
    }
    
    async dying(killer = null) {
        game.log(`${this.name} 进入濒死状态！`, 'battle');
        const previousState = game.gameState;
        game.gameState = 'dying';
        game.updateUI();

        try {
            // 检查是否有涅槃技能可以发动
            const niepanSkill = this.skills.find(s => s.name === '涅槃');
            if (niepanSkill && (!niepanSkill.used || niepanSkill.used < 1)) {
                // 检查涅槃技能是否可以使用（双武将模式下需要检查登场状态）
                const canUseNiepan = await this.canUsePassiveSkill('涅槃', game);
                if (canUseNiepan) {
                    let useNiepan = false;
                    if (!this.isAI) {
                        useNiepan = await game.askForYesNo('涅槃', '你处于濒死状态，是否发动【涅槃】？');
                    } else {
                        // AI逻辑：濒死时优先发动涅槃
                        useNiepan = true;
                    }
                    
                    if (useNiepan && game.skillManager) {
                        await game.skillManager.executeNiepan(game, this);
                        return;
                    }
                }
            }

            // 检查完杀技能是否激活
            const currentPlayer = game.players[game.currentPlayerIndex];
            const wanshaActive = currentPlayer && currentPlayer.skills.some(s => s.name === '完杀');

            for (let player of game.players) {
                if (this.hp > 0) break;
                if (this.isDead) break; // 如果濒死玩家已经死亡，停止询问
                if (player.isDead) continue;

                const isSelf = player === this;
                
                // 完杀：在贾诩的回合，除贾诩和濒死角色外，其他人不能使用桃
                if (wanshaActive && player !== currentPlayer && player !== this) {
                    continue;
                }

                const hasPeach = player.findCard('tao');
                const hasJiu = player.findCard('jiu');
                const hasJijiu = player.skills.some(s => s.name === '急救');
                const isNotPlayerTurn = game.players[game.currentPlayerIndex] !== player;
                const hasRedCard = player.hand.some(c => (typeof c.isRed === 'function' ? c.isRed() : c.suit?.color === 'red'));

                const hasJiushi = isSelf && player.skills.some(s => s.name === '酒诗') && !player.flipped;

                const canUseJiu = isSelf && hasJiu;
                const canSave = hasPeach || canUseJiu || hasJiushi || (hasJijiu && isNotPlayerTurn && hasRedCard);

                if (canSave) {
                    const usedPeach = await game.askForPeach(player, this);
                    if (usedPeach) {
                        while (this.hp <= 0 && !this.isDead) { // 每次循环检查是否已死亡
                            const stillHasPeach = player.findCard('tao');
                            const stillHasJiu = player.findCard('jiu');
                            const stillCanUseJiu = isSelf && stillHasJiu;
                            const stillHasJiushi = isSelf && player.skills.some(s => s.name === '酒诗') && !player.flipped;
                            const stillHasRedCard = player.hand.some(c => (typeof c.isRed === 'function' ? c.isRed() : c.suit?.color === 'red'));
                            const canSaveAgain = stillHasPeach || stillCanUseJiu || stillHasJiushi || (hasJijiu && isNotPlayerTurn && stillHasRedCard);
                            if (canSaveAgain) {
                                const useAnother = await game.askForPeach(player, this);
                                if (!useAnother) break;
                            } else {
                                break;
                            }
                        }
                    }
                }
            }

            if (this.hp <= 0) {
                await this.die(killer);
            }
        } finally {
            // 确保游戏状态总是被恢复
            game.gameState = previousState;
        }
    }
    
    async die(killer = null) {
        soundManager.playDeath();
        
        this.isDead = true;
        this.hp = 0;
        
        // 统计击杀
        if (killer && killer !== this) {
            killer.stats.kills++;
        }
        
        // 先更新UI，让头像变灰
        game.updateUI();
        
        // 添加短暂延迟，让玩家看到头像变灰的效果
        await Utils.delay((typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500);
        
        // 进行死亡清算（弃置所有牌等）
        await game.triggerOnDeath(this, killer);

        const allCardsToDiscard = [];

        // 收集手牌
        if (this.hand.length > 0) {
            allCardsToDiscard.push(...this.hand);
            this.hand = [];
            this.handCardCount = 0;
        }

        // 收集装备区所有牌
        const equipSlots = ['weapon', 'armor', 'horseMinus', 'horsePlus'];
        for (const slot of equipSlots) {
            if (this.equips[slot]) {
                const equip = await this.loseEquip(slot, game, 'death');
                if (equip) {
                    allCardsToDiscard.push(equip);
                }
            }
        }

        // 收集判定区所有牌
        if (this.judging.length > 0) {
            allCardsToDiscard.push(...this.judging);
            this.judging = [];
        }

        // 一次性弃置所有卡牌（死亡清算）
        if (allCardsToDiscard.length > 0) {
            await game.deck.discard(allCardsToDiscard, { type: 'system', reason: 'death' }, 'death');
            const roleNames = { lord: '主公', loyalist: '忠臣', rebel: '反贼', traitor: '内奸' };
            const roleSuffix = game.gameMode === 'identity' && this.role ? `（${roleNames[this.role] || this.role}）` : '';
            game.log(`${this.name}${roleSuffix} 死亡清算，弃置了 ${allCardsToDiscard.length} 张牌`, 'system');
        }
        
        game.log(`${this.name} 阵亡！`, 'battle');
        const isGameEnded = await game.checkGameEnd();

        // 如果游戏未结束，且死亡的是当前回合玩家，则结束当前回合
        if (!isGameEnded && game.players[game.currentPlayerIndex] === this) {
            await game.endTurnAndProceed();
        }
    }
    
    findCard(name) {
        return this.hand.find(c => c.key === name);
    }
    
    findCards(filter) {
        return this.hand.filter(filter);
    }
    
    resetTurnLimits() {
        this.shaCount = 0;
        // 只重置非限定技、非觉醒技的使用次数
        this.skills.forEach(s => {
            if (s.type !== 'limited' && s.type !== 'awaken') {
                s.used = 0;
            }
        });
        this.luoyiActive = false;
        this.jiuActive = false;
        this.jiuUsedInPhase = '';
        this.currentPhase = '';
        // 修复（2026-07-14）：天义字段迁移到 markers.tianyi 命名空间（与服务端对齐）
        //   原 tianyiActive/tianyiWon/shaDisabled 裸字段已删除
        //   读取通过 isShaDisabled()/isTianyiActive()/isTianyiWon() 方法
        // **C 修正**（2026-06-11，详见 MIGRATION_CLIENT_TODO.md 记录 3.1）：
        //   仁德累计给出牌数：与服务器对齐，从 `rendeCardsGiven`（顶层）→ `markers.rende.cardsGivenThisTurn`（嵌套对象）
        //   状态按 project_memory 规则存 markers（推荐嵌套对象），方便按技能名空间管理
        this.markers = {};
        this.markers.rende = { cardsGivenThisTurn: 0 };
        
        // 精策、定品相关重置
        this.cardsUsedThisTurn = 0;
        this.usedCardTypesThisTurn = [];
        this.discardedCardTypesThisTurn = [];
        this.dingpinUsedOnTargets = [];
        
        // 李儒【绝策】相关重置
        this.liruTargetsThisTurn = [];
        
        // 铁索连环目标记录重置
        this.tiesuoTargetsThisTurn = new Set();

        // 阶段跳过标记属于"本回合"状态，回合开始时必须清理，避免上回合残留
        // 导致本回合一进入就直接跳过出牌阶段（表现为"未操作却提示弃牌"）
        this.skipPlayPhase = false;
        this.skipDrawPhase = false;
        this.skipPlayPhaseReason = '';
    }
    
    getAttackRange() {
        return this.equips.weapon ? this.equips.weapon.data.range : 1;
    }

    // 修复（2026-07-14）：天义状态读取方法（替代直接读裸字段）
    //   与服务端 markers.tianyi 命名空间对齐
    isShaDisabled() {
        return Boolean(this.markers?.tianyi?.shaDisabled);
    }

    isTianyiActive() {
        return Boolean(this.markers?.tianyi?.won);
    }

    isTianyiWon() {
        return Boolean(this.markers?.tianyi?.won);
    }

    canUseSha() {
        if (this.isShaDisabled()) return false;

        const isOwnPlayPhase = game && game.phase === 'play' && game.players[game.currentPlayerIndex] === this;
        if (!isOwnPlayPhase) return true;

        if (typeof eventManager !== 'undefined' && typeof EVENT_TYPES !== 'undefined' && game.skillManager) {
            const context = { player: this, canUse: this.shaCount < 1 };
            const results = game.skillManager.triggerHooksSync(EVENT_TYPES.SHA_LIMIT, context);
            for (const result of results) {
                if (result && result.unlimitedSha) {
                    return true;
                }
            }
        } else {
            const pao = this.skills.find(s => s.name === '咆哮');
            if (pao) {
                if (this.isDualHeroMode) {
                    if (this.canUseSkill(pao)) {
                        // 锁定技：亮将时机=触发时机
                        if (typeof game !== 'undefined' && game.skillManager) {
                            game.skillManager.ensureSkillRevealed(this, pao);
                        }
                        return true;
                    }
                } else {
                    return true;
                }
            }
        }

        if (this.equips.weapon && this.equips.weapon.key === 'zhuge') {
            return true;
        }

        return this.shaCount < 1;
    }

    getCannotUseShaReason() {
        if (this.isShaDisabled()) return '天义拼点失败，本回合不能使用【杀】';
        const isOwnPlayPhase = game && game.phase === 'play' && game.players[game.currentPlayerIndex] === this;
        if (isOwnPlayPhase && this.shaCount >= 1) return '本回合已经使用过【杀】了';
        return null;
    }
    
    async aiThink() {
        if (!this.isAI || this.isDead) return;
        
        // 检查游戏是否已结束
        if (game.gameState === 'ended') {
            console.log(`[AI] ${this.name} 检测到游戏已结束，停止操作`);
            return;
        }
        
        if (!this.advancedAI) {
            this.initAdvancedAI();
        }
        
        if (this.decisionEnhancer && !this.decisionEnhancer.game) {
            this.decisionEnhancer.setGame(game);
        }
        
        await Utils.delay((typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PASSIVE_SKILL_DURATION) || 1500);
        
        if (this.isDead) return;
        
        // 再次检查游戏状态
        if (game.gameState === 'ended') {
            console.log(`[AI] ${this.name} 检测到游戏已结束，停止操作`);
            return;
        }
        
        game.phase = 'judge';
        this.currentPhase = 'judge';
        this.jiuUsedInPhase = '';
        await this.aiHandleJudge();
        if (this.isDead) return;
        
        game.phase = 'draw';
        this.currentPhase = 'draw';
        this.jiuUsedInPhase = '';
        
        if (this.skipDrawPhase) {
            this.skipDrawPhase = false;
            game.log(`${this.name} 跳过摸牌阶段`, 'system');
        } else {
            const hasTuxi = this.skills.find(s => s.name === '突袭');
            const hasLuoyi = this.skills.find(s => s.name === '裸衣');
            const hasYingzi = this.skills.find(s => s.name === '英姿');
            
            let useSkill = null;
            
            if (hasTuxi && this.canUseSkill(hasTuxi)) {
                const enemyTargets = game.players.filter(p =>
                    p !== this && !p.isDead && p.hand.length > 0 && !this.advancedAI.isAlly(game, p)
                );
                if (enemyTargets.length > 0) {
                    enemyTargets.sort((a, b) => b.hand.length - a.hand.length);
                    const totalEnemyCards = enemyTargets.reduce((sum, p) => sum + p.hand.length, 0);
                    if (totalEnemyCards >= 3 || enemyTargets.length >= 2) {
                        useSkill = 'tuxi';
                    } else if (!hasYingzi && totalEnemyCards >= 2) {
                        useSkill = 'tuxi';
                    }
                }
            }
            
            if (!useSkill && hasLuoyi && this.canUseSkill(hasLuoyi)) {
                const hasSha = this.hand.some(c => SHA_KEYS.includes(c.key));
                const hasJuedou = this.hand.some(c => c.key === 'juedou');
                const enemiesInRange = game.players.filter(p =>
                    p !== this && !p.isDead && !this.advancedAI.isAlly(game, p) &&
                    Utils.isInAttackRange(game, this, p)
                );
                if ((hasSha || hasJuedou) && enemiesInRange.length > 0) {
                    const lowHpEnemies = enemiesInRange.filter(p => p.hp <= 2);
                    if (lowHpEnemies.length > 0 || this.hand.length >= 4) {
                        useSkill = 'luoyi';
                    }
                }
            }
            
            if (useSkill === 'tuxi') {
                const enemyTargets = game.players.filter(p =>
                    p !== this && !p.isDead && p.hand.length > 0 && !this.advancedAI.isAlly(game, p)
                );

                enemyTargets.sort((a, b) => b.hand.length - a.hand.length);

                const maxTargets = Math.min(2, enemyTargets.length);
                const selectedTargets = enemyTargets.slice(0, maxTargets);

                game.log(`${this.name} 发动【突袭】`, 'skill');
                game.showSkillEffect(this, '突袭', { targets: selectedTargets });

                for (const target of selectedTargets) {
                    if (this.isDead) return;
                    if (target.hand.length > 0) {
                        const card = target.hand[Utils.randomInt(0, target.hand.length - 1)];
                        const oldHandCount = this.hand.length;
                        await target.takeCardFromHand(card, game, this, { reason: 'tuxi' });
                        game.log(`${this.name} 获得 ${target.name} 的【${card.getFullName()}】${Utils.formatStateChange(this, { handBefore: oldHandCount })}`, 'system');
                    }
                }
                if (this.isDead) return;
                
            } else if (useSkill === 'luoyi') {
                game.log(`${this.name} 发动【裸衣】`, 'skill');
                game.showSkillEffect(this, '裸衣');
                this.luoyiActive = true;
                
                const count = 1;
                const oldHandCount = this.hand.length;
                const drawn = this.draw(game.deck, count, game);
                game.log(`${this.name} 摸了 ${drawn.length} 张牌${Utils.formatStateChange(this, { handBefore: oldHandCount })}`, 'card');
                if (this.isDead) return;
                
            } else {
                let drawCount = 2;
                const yingzi = this.skills.find(s => s.name === '英姿');
                if (yingzi) {
                    drawCount = 3;
                    game.log(`${this.name} 发动【英姿】`, 'skill');
                    game.showSkillEffect(this, '英姿');
                }
                
                const oldHandCount = this.hand.length;
                const drawn = this.draw(game.deck, drawCount, game);
                game.log(`${this.name} 摸了 ${drawn.length} 张牌${Utils.formatStateChange(this, { handBefore: oldHandCount })}`, 'card');
                if (this.isDead) return;
            }
        }
        
        game.updateUI();
        await Utils.delay(1200);
        if (this.isDead) return;
        
        if (!this.skipPlayPhase) {
            game.phase = 'play';
            this.currentPhase = 'play';
            this.jiuUsedInPhase = '';
            await this.aiPlayPhaseAdvanced();
            if (this.isDead) return;
        } else {
            this.skipPlayPhase = false;
        }
        
        game.phase = 'discard';
        this.currentPhase = 'discard';
        this.jiuUsedInPhase = '';
        await this.aiDiscardPhase();
        if (this.isDead) return;

        // 修复（2026-07-29）：添加 await，确保 AI 结束阶段（含闭月）完整执行
        await game.proceedToEndPhase(this);
    }
    
    async aiHandleJudge() {
        if (this.judging.length === 0) return;
        if (this.isDead) return;
        
        // 检查游戏是否已结束
        if (game.gameState === 'ended') {
            console.log(`[AI] ${this.name} 判定阶段检测到游戏已结束，停止操作`);
            return;
        }

        while (this.judging.length > 0 && !this.isDead) {
            if (game.animationManager) {
                await game.animationManager.waitForQueueEmpty();
            }
            
            const card = this.judging[this.judging.length - 1];

            // 显示判定提示信息
            game.showTip(`${this.name} 正在进行【${card.name}】判定...`);
            game.log(`${this.name} 的【${card.name}】开始判定`, 'system');
            const delay = game.animationManager ? game.animationManager.aiActionDelay : 500;
            await Utils.delay(delay);

            const isCancelled = await game.askForWuxie(null, card.name, this);
            if (this.isDead) return;
            if (isCancelled) {
                this.judging.pop();
                game.log(`【${card.getFullName()}】被无懈可击抵消！`, 'system');

                // 闪电被无懈可击后，转移到下家判定区（而不是弃置）
                if (card.key === 'shandian') {
                    game.log('【闪电】判定被抵消，移到下家', 'system');

                    const currentIndex = game.players.indexOf(this);
                    let nextIndex = (currentIndex + 1) % game.players.length;
                    let checkedCount = 0;

                    while (checkedCount < game.players.length) {
                        const nextPlayer = game.players[nextIndex];
                        if (!nextPlayer.isDead && !nextPlayer.judging.some(c => c.key === 'shandian')) {
                            break;
                        }
                        nextIndex = (nextIndex + 1) % game.players.length;
                        checkedCount++;
                    }

                    if (checkedCount < game.players.length) {
                        const nextPlayer = game.players[nextIndex];
                        if (nextPlayer !== this) {
                            nextPlayer.judging.push(card);
                            game.log(`【闪电】移到 ${nextPlayer.name} 的判定区`, 'system');
                        } else {
                            await game.deck.discard(card, { type: 'player', player: this, from: 'judging' });
                            game.log('所有存活玩家判定区都有闪电，【闪电】被弃置', 'system');
                        }
                    } else {
                        await game.deck.discard(card, { type: 'player', player: this, from: 'judging' });
                    }
                } else {
                    // 乐不思蜀、兵粮寸断被无懈可击后直接弃置
                    await game.deck.discard(card, { type: 'player', player: this, from: 'judging' });
                }
                continue;
            }

            // 传入判定效果名称，统一显示判定提示
            const result = await game.judge(this, null, null, card.name);
            if (this.isDead) return;

            let resultMsg = '';
            if (card.key === 'lebusishu') {
                if (result.suit !== SUITS.HEART) {
                    resultMsg = '判定失败，跳过出牌阶段';
                    game.log(`${this.name} 的【乐不思蜀】判定失败，跳过出牌阶段`, 'system');
                    this.skipPlayPhase = true;
                } else {
                    resultMsg = '判定成功';
                    game.log(`${this.name} 的【乐不思蜀】判定成功`, 'system');
                }
                // 判定后立即进入弃牌堆
                await game.deck.discard(card, { type: 'player', player: this, from: 'judging' }, 'judge');
                this.judging.pop();
            } else if (card.key === 'bingliang') {
                if (result.suit !== SUITS.CLUB) {
                    resultMsg = '判定失败，跳过摸牌阶段';
                    game.log(`${this.name} 的【兵粮寸断】判定失败，跳过摸牌阶段`, 'system');
                    this.skipDrawPhase = true;
                } else {
                    resultMsg = '判定成功';
                    game.log(`${this.name} 的【兵粮寸断】判定成功`, 'system');
                }
                // 判定后立即进入弃牌堆
                await game.deck.discard(card, { type: 'player', player: this, from: 'judging' }, 'judge');
                this.judging.pop();
            } else if (card.key === 'shandian') {
                const rankNum = game.getRankNumber(result.rank);
                const isLightning = result.suit === SUITS.SPADE && rankNum >= 2 && rankNum <= 9;
                
                if (isLightning) {
                    resultMsg = '判定成功，受到3点伤害！';
                    game.log(`${this.name} 的【闪电】判定成功！`, 'skill');
                    
                    await game.deck.discard(card, { type: 'player', player: this, from: 'judging' }, 'use');
                    this.judging.pop();
                    
                    const damage = await this.takeDamage(3, null, card, 'thunder');
                    if (this.isDead) return;
                    game.updateUI();
                    game.log(`${this.name} 受到【闪电】的3点雷电伤害！`, 'battle');
                } else {
                    resultMsg = '判定失败，移到下家';
                    game.log(`${this.name} 的【闪电】判定失败，移到下家`, 'system');
                    
                    this.judging.pop();
                    
                    const currentIndex = game.players.indexOf(this);
                    let nextIndex = (currentIndex + 1) % game.players.length;
                    let checkedCount = 0;
                    
                    while (checkedCount < game.players.length) {
                        const nextPlayer = game.players[nextIndex];
                        if (!nextPlayer.isDead && !nextPlayer.judging.some(c => c.key === 'shandian')) {
                            break;
                        }
                        nextIndex = (nextIndex + 1) % game.players.length;
                        checkedCount++;
                    }
                    
                    if (checkedCount < game.players.length) {
                        const nextPlayer = game.players[nextIndex];
                        if (nextPlayer !== this) {
                            nextPlayer.judging.push(card);
                            game.log(`【闪电】移到 ${nextPlayer.name} 的判定区`, 'system');
                        } else {
                            await game.deck.discard(card, { type: 'player', player: this, from: 'judging' }, 'use');
                            game.log('所有存活玩家判定区都有闪电，【闪电】被弃置', 'system');
                        }
                    } else {
                        await game.deck.discard(card, { type: 'player', player: this, from: 'judging' }, 'use');
                    }
                }
            }

            // 底部提示已由 game.judge 方法统一显示，无需重复设置
            if (resultMsg) {
                await Utils.delay(1000);
            }
        }
    }
    
    async aiPlayPhaseAdvanced() {
        let actionCount = 0;
        let consecutivePasses = 0;
        
        while (!this.isDead && consecutivePasses < 2 && this.hand.length > 0 && actionCount < 15) {
            if (game.animationManager) {
                await game.animationManager.waitForQueueEmpty();
            }
            
            const evaluation = this.advancedAI.evaluateSituation(game);
            let success = false;
            
            if (this.decisionEnhancer) {
                success = await this.aiPlayPhaseWithEnhancer(evaluation);
            } else {
                success = await this.aiPlayPhaseFallback(evaluation);
            }
            
            if (success) {
                actionCount++;
                consecutivePasses = 0;
                const delay = game.animationManager ? game.animationManager.aiActionDelay : 500;
                await Utils.delay(delay);
            } else {
                consecutivePasses++;
            }
        }
    }
    
    // 真正纯收益卡牌列表（必须先使用）
    // 标准：无中生有、顺手牵羊、乐不思蜀、桃
    // 这些卡牌在使用时对己方一定有利
    getPureProfitCards() {
        return ['wuzhong', 'shunshou', 'lebusishu', 'tao'];
    }
    
    // 检查是否为纯收益卡牌
    isPureProfitCard(card) {
        const pureProfitCards = this.getPureProfitCards();
        return pureProfitCards.includes(card.key);
    }
    
    async antiWasteStrategy(evaluation) {
        if (this.hand.length <= this.hp) return false;
        
        let used = false;
        const excessCount = this.hand.length - this.hp;
        
        if (excessCount <= 0) return false;
        
        const trickCards = this.hand.filter(c => c.type === CARD_TYPES.TRICK);
        
        for (const card of trickCards) {
            if (this.hand.length <= this.hp) break;
            
            const cardData = card.data || CARD_DATABASE[card.key];
            if (cardData && cardData.usageType === CARD_USAGE_TYPES.RESPONSE) {
                continue;
            }
            
            const cardValue = this.advancedAI.evaluateCardValue(card, game, evaluation);
            const baseValue = CARD_DATABASE[card.key]?.strengthScore || 40;
            
            if (cardValue >= baseValue) {
                try {
                    const target = this.findBestTargetForTrick(card);
                    if (target) {
                        await this.useCard(card, target);
                    } else {
                        await this.useCard(card, null);
                    }
                    used = true;
                    await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 300);
                } catch (e) {
                    console.error(`[AI拒绝浪费] 使用卡牌失败: ${card.name}`, e);
                }
            }
        }
        
        return used;
    }
    
    findBestTargetForTrick(card) {
        if (['nanman', 'wanjian', 'taoyuan', 'wugu'].includes(card.key)) {
            return null;
        }
        
        const enemies = this.advancedAI.getEnemies(game);
        
        if (['juedou', 'huogong'].includes(card.key)) {
            const validTargets = enemies.filter(e => {
                const dist = Utils.calculateDistance(game, this, e);
                return dist <= this.getAttackRange();
            });
            if (validTargets.length > 0) {
                validTargets.sort((a, b) => a.hp - b.hp);
                return validTargets[0];
            }
            return null;
        }
        
        if (card.key === 'shunshou') {
            const validTargets = enemies.filter(e => {
                const dist = Utils.calculateDistance(game, this, e);
                return dist <= 1;
            });
            if (validTargets.length > 0) {
                validTargets.sort((a, b) => b.hand.length - a.hand.length);
                return validTargets[0];
            }
            return null;
        }
        
        if (card.key === 'guohe') {
            if (enemies.length > 0) {
                enemies.sort((a, b) => {
                    const equipA = (a.equips.weapon ? 1 : 0) + (a.equips.armor ? 1 : 0);
                    const equipB = (b.equips.weapon ? 1 : 0) + (b.equips.armor ? 1 : 0);
                    return (equipB + b.hand.length) - (equipA + a.hand.length);
                });
                return enemies[0];
            }
            return null;
        }
        
        if (['lebusishu', 'bingliang'].includes(card.key)) {
            const validTargets = enemies.filter(e => 
                !e.judging?.some(j => j.key === card.key)
            );
            if (validTargets.length > 0) {
                if (card.key === 'lebusishu') {
                    validTargets.sort((a, b) => b.hand.length - a.hand.length);
                } else {
                    validTargets.sort((a, b) => a.hand.length - b.hand.length);
                }
                return validTargets[0];
            }
            return null;
        }
        
        if (card.key === 'tiesuo') {
            const unchainedEnemies = enemies.filter(e => !e.chained);
            if (unchainedEnemies.length > 0) {
                return unchainedEnemies[0];
            }
            return null;
        }
        
        return null;
    }
    
    async aiPlayPhaseWithEnhancer(evaluation) {
        // 检查游戏是否已结束
        if (game.gameState === 'ended') {
            console.log(`[AI] ${this.name} 出牌阶段检测到游戏已结束，停止操作`);
            return false;
        }
        
        try {
            let hasActed = false;
            let maxRounds = 20;
            
            while (maxRounds > 0) {
                maxRounds--;
                
                let step1Success = false;
                
                for (const card of this.hand) {
                    if (this.isPureProfitCard(card)) {
                        const cardAction = {
                            card: card,
                            value: 200,
                            shouldUse: true
                        };
                        step1Success = await this.executeCardAction(cardAction);
                        if (step1Success) {
                            if (window.console && window.console.debug) {
                                window.console.debug(`[AI决策] ${this.name} 第一优先：使用纯收益卡牌：${card.name}`);
                            }
                            hasActed = true;
                            await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 300);
                            break;
                        }
                    }
                }
                
                if (step1Success) {
                    continue;
                }
                
                let step2Success = false;
                let skillAttempts = 0;
                const maxSkillAttempts = 3;
                
                while (skillAttempts < maxSkillAttempts) {
                    const skillAction = this.decisionEnhancer.selectBestSkillAction(evaluation);
                    if (skillAction && skillAction.shouldUse) {
                        const skillValue = skillAction.value || 0;
                        const skillThreshold = this.getSkillUsageThreshold(skillAction.skillMeta);
                        
                        if (skillValue >= skillThreshold * 0.7) {
                            step2Success = await this.executeSkillAction(skillAction);
                            if (step2Success) {
                                skillAttempts++;
                                if (window.console && window.console.debug) {
                                    window.console.debug(`[AI决策] ${this.name} 第二优先：使用技能：${skillAction.skillMeta.name}`);
                                }
                                hasActed = true;
                                await Utils.delay(400);
                                continue;
                            }
                        }
                    }
                    break;
                }
                
                if (step2Success) {
                    continue;
                }
                
                let step3Success = false;
                const cardAction = this.decisionEnhancer.selectBestCardAction(evaluation);
                if (cardAction && cardAction.shouldUse) {
                    step3Success = await this.executeCardAction(cardAction);
                    if (step3Success) {
                        if (window.console && window.console.debug) {
                            window.console.debug(`[AI决策] ${this.name} 第三优先：使用其他卡牌：${cardAction.card.name}`);
                        }
                        hasActed = true;
                        await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 300);
                        continue;
                    }
                }
                
                break;
            }
            
            if (this.hand.length > this.hp) {
                const antiWasteSuccess = await this.antiWasteStrategy(evaluation);
                if (antiWasteSuccess) {
                    hasActed = true;
                }
            }
            
            return hasActed;
        } catch (error) {
            console.error('[AI决策错误:', error);
            return await this.aiPlayPhaseFallback(evaluation);
        }
    }
    
    async aiPlayPhaseFallback(evaluation) {
        // 检查游戏是否已结束
        if (game.gameState === 'ended') {
            console.log(`[AI] ${this.name} 出牌阶段(fallback)检测到游戏已结束，停止操作`);
            return false;
        }
        
        let hasActed = false;
        let maxRounds = 20;
        const valueThreshold = this.getCardValueThreshold();
        
        while (maxRounds > 0) {
            maxRounds--;
            
            let step1Success = false;
            for (const card of this.hand) {
                if (this.isPureProfitCard(card)) {
                    step1Success = await this.tryUsePureProfitCard(card);
                    if (step1Success) {
                        if (window.console && window.console.debug) {
                            window.console.debug(`[AI决策] ${this.name} 第一优先：使用纯收益卡牌：${card.name}`);
                        }
                        hasActed = true;
                        await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 300);
                        break;
                    }
                }
            }
            
            if (step1Success) {
                continue;
            }
            
            let step2Success = false;
            step2Success = await this.aiUseSkills(evaluation);
            if (step2Success) {
                hasActed = true;
                await Utils.delay(400);
                continue;
            }
            
            let step3Success = false;
            const actions = [];
            this.hand.forEach(card => {
                const value = this.advancedAI.evaluateCardValue(card, game, evaluation);
                actions.push({ card, value });
            });
            actions.sort((a, b) => b.value - a.value);
            
            for (const action of actions) {
                if (action.value < valueThreshold) continue;
                
                const card = action.card;
                const handCountBefore = this.hand.length;
                step3Success = false;
                
                const cardData = card.data || CARD_DATABASE[card.key];
                if (cardData && cardData.usageType === CARD_USAGE_TYPES.RESPONSE) {
                    continue;
                }
                
                if (card.type === CARD_TYPES.EQUIP) {
                    await this.aiEquip(card);
                    step3Success = true;
                } else if (card.type === CARD_TYPES.TRICK) {
                    step3Success = await this.aiUseTrickAdvanced(card, evaluation);
                    if (!step3Success) {
                        step3Success = await this.aiUseTrickFallback(card, evaluation);
                    }
                } else if (SHA_KEYS.includes(card.key)) {
                    if (this.canUseSha()) {
                        let target = this.advancedAI.selectBestTarget(game, card, evaluation);
                        
                        if (target) {
                            const kongcheng = target.skills.find(s => s.name === '空城');
                            if (kongcheng && target.hand.length === 0) {
                                target = this.findAlternativeShaTarget(target);
                            }
                        }
                        
                        if (!target) {
                            target = this.findFallbackShaTarget();
                        }
                    
                    if (target && Utils.isInAttackRange(game, this, target)) {
                        await this.aiUseSha(card, target);
                        step3Success = true;
                    }
                }
            } else if (card.key === 'tao') {
                const healTarget = this.findHealTarget();
                if (healTarget) {
                    await this.useCard(card, healTarget);
                    step3Success = true;
                }
            } else if (this.skills) {
                const hasQixi = this.skills.some(s => s.name === '奇袭');

                // 通过统一接口判断当前牌能否通过转换技当杀使用（武圣红牌/龙胆闪等）
                const convertRule = this._canConvertTo('sha', card);
                if (convertRule) {
                    const hasSha = this.hand.some(c => SHA_KEYS.includes(c.key));
                    // 保留原 AI 策略：武圣仅在无真杀时用；龙胆在无真杀或已出过杀时用
                    const shouldUse = convertRule.skillId === 'longdan'
                        ? (!hasSha || this.shaCount >= 1) && this.canUseSha()
                        : !hasSha && this.canUseSha();
                    if (shouldUse) {
                        let target = this.advancedAI.selectBestTarget(game, { ...card, key: 'sha', data: CARD_DATABASE['sha'] }, evaluation);
                        if (!target) target = this.findFallbackShaTarget();
                        if (target && Utils.isInAttackRange(game, this, target)) {
                            const skillName = convertRule.name || (typeof SKILL_DATABASE !== 'undefined' && SKILL_DATABASE[convertRule.skillId]?.name) || convertRule.skillId;
                            const effectiveCard = { ...card, key: 'sha', name: '杀', data: { ...CARD_DATABASE['sha'] }, _convertedBy: convertRule.skillId };
                            game.log(`${this.name} 发动【${skillName}】，用【${card.getFullName()}】当【杀】使用`, 'skill');
                            game.showSkillEffect(this, skillName);
                            await this.aiUseSha(effectiveCard, target);
                            step3Success = true;
                        }
                    }
                } else if (hasQixi && (typeof card.isBlack === 'function' ? card.isBlack() : card.suit?.color === 'black') && card.key !== 'guohe') {
                    const enemiesWithCards = game.players.filter(p =>
                        !p.isDead && p !== this && (p.hand.length > 0 || (p.equips && (p.equips.weapon || p.equips.armor || p.equips.horsePlus || p.equips.horseMinus)))
                    );
                    const qixiTarget = enemiesWithCards.find(p => Utils.calculateDistance(game, this, p) <= 1);
                    if (qixiTarget) {
                        const effectiveCard = { ...card, key: 'guohe', name: '过河拆桥', data: { ...CARD_DATABASE['guohe'] }, _convertedBy: 'qixi' };
                        game.log(`${this.name} 发动【奇袭】，用【${card.getFullName()}】当【过河拆桥】使用`, 'skill');
                        game.showSkillEffect(this, '奇袭');
                        await this.useCard(effectiveCard, qixiTarget);
                        step3Success = true;
                    }
                }
            }
            
            if (step3Success) {
                if (window.console && window.console.debug) {
                    window.console.debug(`[AI决策] ${this.name} 第三优先：使用其他卡牌：${card.name}`);
                }
                hasActed = true;
                await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 300);
                break;
            }
        }
        
        if (step3Success) {
            hasActed = true;
            await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 300);
            continue;
        }
        
        break;
    }
    
    return hasActed;
    }

    async executeCardAction(cardAction) {
        const { card, target } = cardAction;
        const handCountBefore = this.hand.length;
        
        const cardData = card.data || CARD_DATABASE[card.key];
        if (cardData && cardData.usageType === CARD_USAGE_TYPES.RESPONSE) {
            return false;
        }
        
        if (card.type === CARD_TYPES.EQUIP) {
            await this.aiEquip(card);
            return true;
        } else if (card.type === CARD_TYPES.TRICK) {
            if (card.key === 'tiesuo' && Array.isArray(target)) {
                console.log(`[AI铁索连环] executeCardAction - 使用双目标: ${target.map(p => p.name).join(', ')}`);
                await this.useTiesuoWithTargets(card, target, game);
                return this.hand.length !== handCountBefore;
            } else if (card.key === 'jiedao' && target) {
                const targetA = target;
                const attackRange = targetA.getAttackRange();
                const validTargets = game.players.filter(p => !p.isDead && p !== targetA && Utils.calculateDistance(game, targetA, p) <= attackRange);
                if (validTargets.length === 0) {
                    return false;
                }
                const nonTeammates = validTargets.filter(p => !game.isTeammate(this, p));
                const targetB = nonTeammates.length > 0
                    ? nonTeammates.reduce((a, b) => a.hp < b.hp ? a : b)
                    : validTargets[0];
                await game.cardEffectHandler.executeCard(card, this, targetA, targetB);
                return this.hand.length !== handCountBefore;
            } else if (target) {
                await this.useCard(card, target);
                return this.hand.length !== handCountBefore;
            } else {
                await this.useCard(card, null);
                return this.hand.length !== handCountBefore;
            }
        } else if (SHA_KEYS.includes(card.key)) {
            if (target) {
                await this.aiUseSha(card, target);
                return true;
            }
        } else if (card.key === 'tao' && target) {
            await this.useCard(card, target);
            return true;
        }
        
        return false;
    }
    
    async executeSkillAction(skillAction) {
        return await this.aiUseSkills(this.advancedAI.evaluateSituation(game));
    }
    
    findAlternativeShaTarget(originalTarget) {
        const alivePlayers = game.players.filter(p => !p.isDead && p !== this);
        for (const p of alivePlayers) {
            const kc = p.skills.find(s => s.name === '空城');
            if (!kc || p.hand.length > 0) {
                if (Utils.isInAttackRange(game, this, p)) {
                    if (!this.advancedAI.isAlly(game, p)) {
                        return p;
                    }
                }
            }
        }
        return null;
    }
    
    findFallbackShaTarget() {
        const alivePlayers = game.players.filter(p => !p.isDead && p !== this);
        const inRangeTargets = alivePlayers.filter(p => Utils.isInAttackRange(game, this, p));
        
        if (inRangeTargets.length === 0) return null;
        
        // 只选择非盟友目标
        const enemyTargets = inRangeTargets.filter(p => !this.advancedAI.isAlly(game, p));
        
        if (enemyTargets.length > 0) {
            enemyTargets.sort((a, b) => a.hp - b.hp);
            return enemyTargets[0];
        }
        
        // 如果没有非盟友目标，返回null而不是攻击盟友
        console.log(`[AI] ${this.name}(${this.role}) 在攻击范围内没有非盟友目标，跳过攻击`);
        return null;
    }
    
    findHealTarget() {
        if (this.hp < this.maxHp) {
            return this;
        }
        
        return null;
    }
    
    async aiUseTrickFallback(card, evaluation) {
        switch(card.key) {
            case 'juedou':
            case 'huogong':
                const alivePlayers = game.players.filter(p => !p.isDead && p !== this);
                const enemyTargets = alivePlayers.filter(p => !this.advancedAI.isAlly(game, p));
                if (enemyTargets.length > 0) {
                    enemyTargets.sort((a, b) => a.hp - b.hp);
                    await this.useCard(card, enemyTargets[0]);
                    return true;
                }
                break;
                
            case 'lebusishu':
            case 'bingliang':
                const targets = game.players.filter(p => {
                    if (p === this || p.isDead) return false;
                    if (p.judging.some(j => j.key === card.key)) return false;
                    return !this.advancedAI.isAlly(game, p);
                });
                if (targets.length > 0) {
                    targets.sort((a, b) => a.hp - b.hp);
                    await this.useCard(card, targets[0]);
                    return true;
                }
                break;
                
            case 'guohe':
            case 'shunshou':
                const anyEnemy = game.players.find(p => 
                    !p.isDead && p !== this && !this.advancedAI.isAlly(game, p)
                );
                if (anyEnemy) {
                    await this.useCard(card, anyEnemy);
                    return true;
                }
                break;
                
            case 'tiesuo':
                // 铁索连环：优先使用，如果没有合适目标则重铸
                const tiesuoResult = await this.aiUseTiesuo(card, evaluation);
                if (tiesuoResult) {
                    return true;
                }
                break;
        }
        return false;
    }
    
    getCardValueThreshold() {
        let threshold = 3;
        
        // 有诸葛连弩时，降低阈值以优先使用杀和决斗
        const hasZhuge = this.equips.weapon && this.equips.weapon.key === 'zhuge';
        if (hasZhuge) {
            threshold = 1; // 有诸葛连弩时，几乎所有攻击牌都使用
        }
        
        if (this.role === 'loyalist') {
            threshold = 2;
            
            const lord = game.players.find(p => p.role === 'lord');
            if (lord && lord.hp <= 2) {
                threshold = 1;
            }
            
            const rebels = game.players.filter(p => p.role === 'rebel' && !p.isDead);
            if (rebels.length > 0) {
                threshold = 1;
            }
        }
        
        if (this.role === 'rebel') {
            threshold = 2;
            
            const lord = game.players.find(p => p.role === 'lord');
            if (lord && Utils.isInAttackRange(game, this, lord)) {
                threshold = 1;
            }
        }
        
        if (this.role === 'lord') {
            threshold = 3;
            
            if (this.hp <= 2) {
                threshold = 2;
            }
        }
        
        if (this.role === 'traitor') {
            const aliveCount = game.players.filter(p => !p.isDead).length;
            if (aliveCount <= 3) {
                threshold = 2;
            } else {
                threshold = 4;
            }
        }
        
        return threshold;
    }
    
    async aiUseTrickAdvanced(card, evaluation) {
        let target = null;
        
        switch(card.key) {
            case 'wuzhong':
                // 无中生有：纯收益，总是使用
                await this.useCard(card, this);
                return true;
                
            case 'guohe':
            case 'shunshou':
                target = this.advancedAI.selectTargetForGuoheShunshou(game, card, evaluation);
                if (target) {
                    await this.useCard(card, target);
                    return true;
                }
                break;
                
            case 'juedou':
                target = this.advancedAI.selectBestTarget(game, card, evaluation);
                if (target) {
                    const kongcheng = target.skills.find(s => s.name === '空城');
                    if (kongcheng && target.hand.length === 0) {
                        const alivePlayers = game.players.filter(p => !p.isDead && p !== this);
                        target = null;
                        for (const p of alivePlayers) {
                            // 跳过盟友
                            if (this.advancedAI.isAlly(game, p)) continue;
                            const kc = p.skills.find(s => s.name === '空城');
                            if (!kc || p.hand.length > 0) {
                                if (p.hp <= 2) {
                                    target = p;
                                    break;
                                }
                            }
                        }
                    }
                }
                if (target) {
                    await this.useCard(card, target);
                    return true;
                }
                break;
                
            case 'nanman':
            case 'wanjian':
                const aoeEval = this.advancedAI.evaluateAOERiskReward(game, card);
                if (aoeEval.shouldUse || aoeEval.netValue >= -15) {
                    await this.useCard(card, null);
                    return true;
                }
                break;
                
            case 'taoyuan':
                // 桃园结义：只要有受伤角色就使用（包括自己）
                const injuredPlayers = game.players.filter(p => !p.isDead && p.hp < p.maxHp);
                if (injuredPlayers.length >= 1) {
                    // 分析受益方
                    const injuredAllies = injuredPlayers.filter(p => this.advancedAI.isAlly(game, p)).length;
                    const injuredEnemies = injuredPlayers.length - injuredAllies;
                    
                    // 如果队友受益更多，或者至少自己受益，就使用
                    const selfInjured = this.hp < this.maxHp;
                    if (injuredAllies >= injuredEnemies || selfInjured) {
                        await this.useCard(card, null);
                        return true;
                    }
                }
                break;

            case 'wugu':
                // 五谷丰登：通常是有益的AOE，优先使用
                const alivePlayersForWugu = game.players.filter(p => !p.isDead).length;
                // 只要有2个或以上存活角色就考虑使用
                if (alivePlayersForWugu >= 2) {
                    // 分析受益方（五谷丰登所有人都能获得牌）
                    const allies = game.players.filter(p => !p.isDead && this.advancedAI.isAlly(game, p)).length;
                    const enemies = alivePlayersForWugu - allies;
                    
                    // 如果盟友数量大于等于敌人，或者牌堆还有足够牌
                    if (allies >= enemies || game.deck.getCount() >= alivePlayersForWugu) {
                        await this.useCard(card, null);
                        return true;
                    }
                }
                break;
                
            case 'lebusishu':
            case 'bingliang':
                target = this.advancedAI.selectBestTarget(game, card, evaluation);
                if (target) {
                    const existingCard = target.judging.find(c => c.key === card.key);
                    if (existingCard) {
                        game.log(`${this.name} 发现 ${target.name} 判定区已有【${card.name}】，跳过使用`, 'system');
                        return false;
                    }
                    await this.useCard(card, target);
                    return true;
                }
                break;
                
            case 'shandian':
                const existingShandian = this.judging.find(c => c.key === 'shandian');
                if (existingShandian) {
                    return false;
                }
                await this.useCard(card, this);
                return true;

            case 'huogong':
                target = this.advancedAI.selectBestTarget(game, card, evaluation);
                if (target && target.hand.length > 0) {
                    await this.useCard(card, target);
                    return true;
                }
                break;
                
            case 'tiesuo':
                // 铁索连环：优先使用，如果没有合适目标则重铸
                const tiesuoResult = await this.aiUseTiesuo(card, evaluation);
                if (tiesuoResult) {
                    return true;
                }
                break;
        }

        return false;
    }
    
    // AI使用铁索连环
    async aiUseTiesuo(card, evaluation) {
        // 获取所有存活玩家
        const alivePlayers = game.players.filter(p => !p.isDead);
        
        // 分析局势
        const enemies = alivePlayers.filter(p => p !== this && !this.advancedAI.isAlly(game, p));
        const allies = alivePlayers.filter(p => p !== this && this.advancedAI.isAlly(game, p));
        
        // 调试日志
        console.log(`[AI铁索连环] ${this.name}(${this.role}) 开始分析:`);
        console.log(`[AI铁索连环] 敌人: ${enemies.map(p => p.name + '(chained=' + p.chained + ')').join(', ')}`);
        console.log(`[AI铁索连环] 盟友: ${allies.map(p => p.name + '(chained=' + p.chained + ')').join(', ')}`);
        
        // 检查是否有属性伤害牌（火杀、雷杀、火攻等）
        const hasElementalDamage = this.hand.some(c => 
            ['huosha', 'leisha', 'bing_sha'].includes(c.key) || c.key === 'huogong'
        );
        console.log(`[AI铁索连环] 是否有属性伤害: ${hasElementalDamage}`);
        
        // 检查场上连环状态
        const chainedEnemies = enemies.filter(p => p.chained);
        const unchainedEnemies = enemies.filter(p => !p.chained);
        const chainedAllies = allies.filter(p => p.chained);
        const unchainedAllies = allies.filter(p => !p.chained);
        
        console.log(`[AI铁索连环] 未连环敌人: ${unchainedEnemies.map(p => p.name).join(', ')}`);
        console.log(`[AI铁索连环] 已连环敌人: ${chainedEnemies.map(p => p.name).join(', ')}`);
        
        // 记录当前回合已使用的铁索连环目标，避免重复
        if (!this.tiesuoTargetsThisTurn) {
            this.tiesuoTargetsThisTurn = new Set();
        }
        console.log(`[AI铁索连环] 本回合已针对: ${Array.from(this.tiesuoTargetsThisTurn).join(', ')}`);
        
        // 策略1：如果有属性伤害且敌人未连环，横置敌人（必须选择2个目标，否则重铸）
        if (hasElementalDamage && unchainedEnemies.length > 0) {
            // 过滤掉本回合已经针对过的目标
            const availableEnemies = unchainedEnemies.filter(p => !this.tiesuoTargetsThisTurn.has(p.id));
            console.log(`[AI铁索连环] 策略1 - 可用未连环敌人: ${availableEnemies.map(p => p.name).join(', ')}`);
            
            if (availableEnemies.length === 0) {
                console.log(`[AI铁索连环] 策略1 - 没有可用敌人，跳过`);
                // 所有敌人都已经被针对过，考虑重铸
                if (this.hand.length <= 3) {
                    await this.recastCard(card);
                    return true;
                }
                return false;
            }
            
            // 单目标收益不如重铸，必须有至少2个可用目标才使用
            if (availableEnemies.length === 1) {
                console.log(`[AI铁索连环] 策略1 - 只有一个可用敌人(${availableEnemies[0].name})，优先重铸`);
                // 只有一个可用敌人时，优先重铸
                await this.recastCard(card);
                return true;
            }
            
            // 选择敌人：优先选择未被连环且体力适中的敌人（避免总是针对同一个玩家）
            // 排序：优先选择体力较低的敌人，但避免总是选择体力最低的
            availableEnemies.sort((a, b) => {
                // 如果已经被针对过，降低优先级
                const aTargeted = this.tiesuoTargetsThisTurn.has(a.id);
                const bTargeted = this.tiesuoTargetsThisTurn.has(b.id);
                if (aTargeted !== bTargeted) return aTargeted ? 1 : -1;
                // 优先选择体力较低的敌人（更容易击杀）
                return a.hp - b.hp;
            });
            const target1 = availableEnemies[0];
            const target2 = availableEnemies[1]; // 确保有第二个目标
            console.log(`[AI铁索连环] 策略1 - 选择双目标: ${target1.name}, ${target2.name}`);
            
            // 记录目标
            this.tiesuoTargetsThisTurn.add(target1.id);
            this.tiesuoTargetsThisTurn.add(target2.id);
            
            // 使用双目标
            await this.useTiesuoWithTwoTargets(card, target1, target2);
            return true;
        }
        
        // 策略2：如果队友被连环且没有属性伤害计划，重置队友（必须选择2个目标，否则重铸）
        if (chainedAllies.length > 0 && !hasElementalDamage) {
            // 过滤掉本回合已经针对过的目标
            const availableAllies = chainedAllies.filter(p => !this.tiesuoTargetsThisTurn.has(p.id));
            
            if (availableAllies.length === 0) {
                // 所有队友都被处理过了，考虑重铸
                if (this.hand.length <= 3) {
                    await this.recastCard(card);
                    return true;
                }
                return false;
            }
            
            // 单目标收益不如重铸，必须有至少2个可用目标才使用
            if (availableAllies.length === 1) {
                // 只有一个可用队友时，优先重铸
                await this.recastCard(card);
                return true;
            }
            
            availableAllies.sort((a, b) => a.hp - b.hp); // 优先保护低血量队友
            const target1 = availableAllies[0];
            const target2 = availableAllies[1]; // 确保有第二个目标
            
            // 记录目标
            this.tiesuoTargetsThisTurn.add(target1.id);
            this.tiesuoTargetsThisTurn.add(target2.id);
            
            await this.useTiesuoWithTwoTargets(card, target1, target2);
            return true;
        }
        
        // 策略3：如果敌人已被连环且有多个敌人，继续横置更多敌人（必须选择2个目标，否则重铸）
        if (chainedEnemies.length > 0 && unchainedEnemies.length > 0 && hasElementalDamage) {
            // 过滤掉本回合已经针对过的目标
            const availableEnemies = unchainedEnemies.filter(p => !this.tiesuoTargetsThisTurn.has(p.id));
            
            if (availableEnemies.length === 0) {
                // 没有可用目标了，考虑重铸
                if (this.hand.length <= 3) {
                    await this.recastCard(card);
                    return true;
                }
                return false;
            }
            
            // 单目标收益不如重铸，必须有至少2个可用目标才使用
            if (availableEnemies.length === 1) {
                // 只有一个可用敌人时，优先重铸
                await this.recastCard(card);
                return true;
            }
            
            // 选择敌人：优先选择未被连环且体力适中的敌人（避免总是针对同一个玩家）
            availableEnemies.sort((a, b) => {
                // 如果已经被针对过，降低优先级
                const aTargeted = this.tiesuoTargetsThisTurn.has(a.id);
                const bTargeted = this.tiesuoTargetsThisTurn.has(b.id);
                if (aTargeted !== bTargeted) return aTargeted ? 1 : -1;
                // 优先选择体力较低的敌人（更容易击杀）
                return a.hp - b.hp;
            });
            const target1 = availableEnemies[0];
            const target2 = availableEnemies[1]; // 确保有第二个目标
            
            // 记录目标
            this.tiesuoTargetsThisTurn.add(target1.id);
            this.tiesuoTargetsThisTurn.add(target2.id);
            
            await this.useTiesuoWithTwoTargets(card, target1, target2);
            return true;
        }
        
        // 策略4：重铸 - 没有合适目标时，重铸铁索连环摸一张牌
        // 重铸条件：手牌较少，或者没有其他更好的使用时机
        if (this.hand.length <= 3 || !hasElementalDamage) {
            await this.recastCard(card);
            return true;
        }
        
        return false;
    }
    
    // 使用铁索连环对两个目标 - 修复后与人类玩家流程一致
    async useTiesuoWithTwoTargets(card, target1, target2) {
        if (!target1) {
            console.log(`[AI铁索连环] useTiesuoWithTwoTargets - target1为null，取消使用`);
            return false;
        }

        // 收集所有目标
        const targets = [target1];
        if (target2 && !target2.isDead) {
            targets.push(target2);
        }
        
        console.log(`[AI铁索连环] useTiesuoWithTwoTargets - 最终目标数: ${targets.length}, 目标: ${targets.map(p => p.name).join(', ')}`);

        // 使用与人类玩家一致的多目标处理方法
        await this.useTiesuoWithTargets(card, targets, game);

        return true;
    }
    
    async recastCard(card, gameRef = null) {
        const g = gameRef || game;
        if (!card) return;

        await g.triggerTiming('recast_before', { player: this, card });

        const handBefore = this.hand.length;
        await this.discardCard(card, g, { reason: 'recast' });
        g.log(`${this.name} 重铸了【${card.getFullName ? card.getFullName() : card.name}】${Utils.formatStateChange(this, { handBefore })}`, 'system');

        const drawn = this.draw(g.deck, 1, g);
        if (drawn.length > 0) {
            const drawHandBefore = this.hand.length;
            g.log(`${this.name} 摸了一张牌${Utils.formatStateChange(this, { handBefore: drawHandBefore })}`, 'system');
        }

        await g.triggerTiming('recast_on', { player: this, card, drawnCards: drawn });
        await g.triggerTiming('recast_after', { player: this, card });

        await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 300);
        g.updateUI();
    }

    async aiEquip(card) {
        await this.equipFromHand(card, game);
        game.log(`${this.name} 装备了【${card.getFullName()}】`, 'system');
        game.updateUI();
    }
    
    async aiUseSha(sha, target) {
        await this.useCard(sha, target);
    }
    
    async tryUsePureProfitCard(card) {
        try {
            if (card.key === 'wuzhong') {
                await this.useCard(card, this);
                return true;
            } else if (card.key === 'tao') {
                const healTarget = this.findHealTarget();
                if (healTarget) {
                    await this.useCard(card, healTarget);
                    return true;
                }
            } else if (card.key === 'shunshou' || card.key === 'guohe') {
                const target = this.findBestShunshouOrGuoheTarget(card);
                if (target) {
                    await this.useCard(card, target);
                    return true;
                }
            } else if (card.key === 'lebusishu') {
                const target = this.findBestLebusishuTarget();
                if (target) {
                    await this.useCard(card, target);
                    return true;
                }
            }
        } catch (e) {
            console.error(`[AI] 使用纯收益卡牌失败: ${card.name}`, e);
        }
        return false;
    }
    
    findBestShunshouOrGuoheTarget(card) {
        const enemies = this.advancedAI.getEnemies(game);
        if (enemies.length === 0) return null;
        
        enemies.sort((a, b) => {
            const aScore = this.evaluateTargetValue(a, card);
            const bScore = this.evaluateTargetValue(b, card);
            return bScore - aScore;
        });
        
        const dist = Utils.calculateDistance(game, this, enemies[0]);
        const range = card.key === 'shunshou' ? 1 : 999;
        
        if (dist <= range) {
            return enemies[0];
        }
        
        for (const enemy of enemies) {
            const d = Utils.calculateDistance(game, this, enemy);
            if (d <= range) {
                return enemy;
            }
        }
        
        return null;
    }
    
    evaluateTargetValue(target, card) {
        let score = 0;
        
        const equipCount = (target.equips.weapon ? 1 : 0) +
                          (target.equips.armor ? 1 : 0) +
                          (target.equips.horsePlus ? 1 : 0) +
                          (target.equips.horseMinus ? 1 : 0);
        score += equipCount * 30;
        
        score += target.hand.length * 20;
        
        if (target.hp <= 2) score += 20;
        
        if (target.isDying) score += 50;
        
        return score;
    }
    
    findBestLebusishuTarget() {
        const enemies = this.advancedAI.getEnemies(game);
        if (enemies.length === 0) return null;
        
        const validTargets = enemies.filter(p => !p.judging?.some(j => j.key === 'lebusishu'));
        if (validTargets.length === 0) return null;
        
        validTargets.sort((a, b) => {
            let aScore = 0;
            let bScore = 0;
            
            if (a.hand.length >= 3) aScore += 30;
            if (b.hand.length >= 3) bScore += 30;
            
            if (a.equips.weapon || a.equips.armor) aScore += 25;
            if (b.equips.weapon || b.equips.armor) bScore += 25;
            
            if (a.hp >= 3) aScore += 15;
            if (b.hp >= 3) bScore += 15;
            
            return bScore - aScore;
        });
        
        return validTargets[0];
    }
    
    async aiUseSkills(evaluation) {
        const skillsToTry = this.getAvailableSkillsForAI();
        
        for (const skillInfo of skillsToTry) {
            const { skill, skillMeta } = skillInfo;
            
            if (skill.used >= (skill.limit || Infinity)) continue;
            
            // 记录评估过程
            const shouldUse = this.evaluateSkillUsage(skill, skillMeta, evaluation);
            
            if (!shouldUse) {
                if (window.console && window.console.debug) {
                    window.console.debug(`[AI决策] ${this.name} 评估技能 ${skill.name}：不使用`);
                }
                continue;
            }
            
            if (window.console && window.console.debug) {
                window.console.debug(`[AI决策] ${this.name} 评估技能 ${skill.name}：使用！`);
            }
            
            const result = await this.executeSkillForAI(skill, skillMeta, evaluation);
            if (result) return true;
        }
        
        return false;
    }
    
    getAvailableSkillsForAI() {
        const skills = [];
        const triggerPriority = {
            'phaseUse': 1,
            'drawPhase': 2,
            'endPhase': 3,
            'onDemand': 4
        };
        
        const currentPhase = this.currentPhase;
        
        for (const skill of this.skills) {
            const skillId = this.getSkillIdFromName(skill.name);
            const skillMeta = SKILL_DATABASE[skillId];
            if (skillMeta && skillMeta.trigger && triggerPriority[skillMeta.trigger]) {
                const trigger = skillMeta.trigger;
                
                let isValidForCurrentPhase = false;
                
                if (trigger === 'phaseUse' && currentPhase === 'play') {
                    isValidForCurrentPhase = true;
                } else if (trigger === 'drawPhase' && currentPhase === 'draw') {
                    isValidForCurrentPhase = true;
                } else if (trigger === 'endPhase' && currentPhase === 'discard') {
                    isValidForCurrentPhase = true;
                }
                
                if (isValidForCurrentPhase) {
                    skills.push({ skill, skillMeta, priority: triggerPriority[trigger] });
                }
            }
        }
        
        skills.sort((a, b) => a.priority - b.priority);
        return skills;
    }
    
    getSkillIdFromName(skillName) {
        const nameToId = {
            '仁德': 'rende', '激将': 'jijiang', '武圣': 'wusheng', '咆哮': 'paoxiao',
            '龙胆': 'longdan', '奸雄': 'jianxiong', '护驾': 'hujia', '反馈': 'fankui',
            '鬼才': 'guicai', '制衡': 'zhiheng', '救援': 'jiuyuan', '英姿': 'yingzi',
            '反间': 'fanjian', '无双': 'wushuang', '离间': 'lijian', '闭月': 'biyue',
            '观星': 'guanxing', '空城': 'kongcheng', '集智': 'jizhi', '奇才': 'qicai',
            '马术': 'mashu', '铁骑': 'tieji', '裸衣': 'luoyi', '天妒': 'tiandu',
            '遗计': 'yiji', '刚烈': 'ganglie', '突袭': 'tuxi', '谦逊': 'qianxun',
            '连营': 'lianying', '奇袭': 'qixi', '苦肉': 'kurou', '国色': 'guose',
            '流离': 'liuli', '青囊': 'qingnang', '急救': 'jijiu', '雷击': 'leiji',
            '鬼道': 'guidao', '黄天': 'huangtian', '乱击': 'luanji', '悲歌': 'beige',
            '断肠': 'duanchang', '行殇': 'hangshang', '放逐': 'fangzhu', '颂威': 'songwei',
            '落英': 'luoying', '酒诗': 'jiushi', '天义': 'tianyi', '结姻': 'jieyin',
            '潜袭': 'qianxi', '精策': 'jingce', '定品': 'dingpin', '法恩': 'faen',
            '连环': 'lianhuan', '涅槃': 'niepan', '完杀': 'wansha', '乱武': 'luanwu',
            '帷幕': 'weimu', '猛进': 'mengjin', '绝策': 'juece', '灭计': 'mieji',
            '焚城': 'fencheng'
        };
        return nameToId[skillName] || skillName.toLowerCase();
    }
    
    evaluateSkillUsage(skill, skillMeta, evaluation) {
        if (!skillMeta) return false;
        
        const baseValue = skillMeta.baseValue || 50;
        const identityMultiplier = this.getIdentityMultiplierForSkill(skillMeta);
        const situationMultiplier = this.getSituationMultiplierForSkill(skillMeta, evaluation);
        
        const adjustedValue = baseValue * identityMultiplier * situationMultiplier;
        const threshold = this.getSkillUsageThreshold(skillMeta);
        
        // 初步通过阈值检查
        if (adjustedValue < threshold) {
            return false;
        }
        
        // 第二关：局势收益验证，确保使用技能确实对团队有利
        const benefitCheck = this.validateSkillNetBenefit(skill, skillMeta, evaluation);
        if (!benefitCheck.pass) {
            if (window.console && window.console.debug) {
                window.console.debug(`[AI决策] ${this.name} 放弃使用 ${skill.name}：${benefitCheck.reason}`);
            }
            return false;
        }
        
        return true;
    }
    
    validateSkillNetBenefit(skill, skillMeta, evaluation) {
        const skillId = skillMeta.id;
        const alivePlayers = game.players.filter(p => !p.isDead);
        const aliveEnemies = game.players.filter(p => 
            !p.isDead && p !== this && !this.advancedAI.isAlly(game, p)
        );
        const aliveAllies = game.players.filter(p => 
            !p.isDead && p !== this && this.advancedAI.isAlly(game, p)
        );
        
        // AOE技能特殊检查：确保收益大于风险
        if (['luanji', 'fencheng', 'luanwu'].includes(skillId)) {
            return this.validateAOENetBenefit(aliveEnemies, aliveAllies);
        }
        
        // 自残技能特殊检查：确保收益大于代价
        if (skillMeta.selfHarm || ['kurou'].includes(skillId)) {
            return this.validateSelfHarmNetBenefit();
        }
        
        // 治疗技能检查：确实有需要治疗的目标
        if (['rende', 'qingnang', 'jieyin', 'dingpin'].includes(skillId)) {
            return this.validateHealSkillBenefit(aliveAllies);
        }
        
        // 伤害技能检查：确实有可攻击的目标
        if (['fanjian', 'lijian', 'tianyi', 'mieji', 'juece'].includes(skillId)) {
            return this.validateDamageSkillBenefit(aliveEnemies);
        }
        
        // 控制技能检查：确实有需要控制的目标
        if (['guose'].includes(skillId)) {
            return this.validateControlSkillBenefit(aliveEnemies);
        }
        
        // 摸牌技能检查：摸牌确实有收益
        if (['zhiheng', 'tuxi'].includes(skillId)) {
            return this.validateDrawSkillBenefit(aliveEnemies, aliveAllies);
        }
        
        // 默认通过
        return { pass: true, reason: '默认通过' };
    }
    
    validateAOENetBenefit(aliveEnemies, aliveAllies) {
        // AOE技能使用标准：敌人数量至少大于队友，或者敌人数量多且低血
        const enemyCount = aliveEnemies.length;
        const allyCount = aliveAllies.length;
        
        // 基础条件：必须有敌人
        if (enemyCount === 0) {
            return { pass: false, reason: '没有敌人可攻击' };
        }
        
        // 严格条件：敌人数量 > 队友数量，或者敌人中有低血目标
        if (enemyCount > allyCount) {
            return { pass: true, reason: `敌人(${enemyCount})多于队友(${allyCount})` };
        }
        
        const lowHpEnemies = aliveEnemies.filter(p => p.hp <= 2);
        if (lowHpEnemies.length >= 1 && allyCount <= 1) {
            return { pass: true, reason: `有${lowHpEnemies.length}个低血敌人` };
        }
        
        // 队友风险太高
        const alliesAtRisk = aliveAllies.filter(p => p.hp <= 2);
        if (alliesAtRisk.length > 0) {
            return { pass: false, reason: `队友风险过高(${alliesAtRisk.length}个低血队友)` };
        }
        
        return { pass: false, reason: 'AOE收益小于风险' };
    }
    
    validateSelfHarmNetBenefit() {
        // 自残技能使用标准：HP>2，或者有桃/酒自救
        if (this.hp <= 1) {
            return { pass: false, reason: 'HP过低(1)，不能自残' };
        }
        
        const hasTao = this.hand.some(c => c.key === 'tao');
        const hasJiu = this.hand.some(c => c.key === 'jiu');
        
        if (this.hp === 2 && !hasTao && !hasJiu) {
            return { pass: false, reason: 'HP=2且无桃/酒，不能冒险' };
        }
        
        // 手牌丰富时可以考虑
        if (this.hand.length >= 4) {
            return { pass: true, reason: '手牌充足，自残收益高' };
        }
        
        return { pass: true, reason: '安全，使用自残技能' };
    }
    
    validateHealSkillBenefit(aliveAllies) {
        // 治疗技能：有受伤的队友或自己
        const injuredAllies = aliveAllies.filter(p => p.hp < p.maxHp);
        const selfInjured = this.hp < this.maxHp;
        
        if (injuredAllies.length === 0 && !selfInjured) {
            return { pass: false, reason: '没有需要治疗的目标' };
        }
        
        return { pass: true, reason: `有${injuredAllies.length}个受伤队友+${selfInjured ? '自己' : '无'}` };
    }
    
    validateDamageSkillBenefit(aliveEnemies) {
        // 伤害技能：有敌人可攻击
        if (aliveEnemies.length === 0) {
            return { pass: false, reason: '没有敌人可攻击' };
        }
        
        // 优先攻击低血敌人
        const lowHpEnemies = aliveEnemies.filter(p => p.hp <= 2);
        if (lowHpEnemies.length > 0) {
            return { pass: true, reason: `有${lowHpEnemies.length}个低血敌人可攻击` };
        }
        
        return { pass: true, reason: '有敌人可攻击' };
    }
    
    validateControlSkillBenefit(aliveEnemies) {
        // 控制技能：有敌人可控制，且敌人没有被乐
        if (aliveEnemies.length === 0) {
            return { pass: false, reason: '没有敌人可控制' };
        }
        
        const enemiesNotLeBusishu = aliveEnemies.filter(p => 
            !p.judging?.some(j => j.key === 'lebusishu')
        );
        
        if (enemiesNotLeBusishu.length === 0) {
            return { pass: false, reason: '所有敌人都已被乐不思蜀' };
        }
        
        return { pass: true, reason: `有${enemiesNotLeBusishu.length}个敌人可控制` };
    }
    
    validateDrawSkillBenefit(aliveEnemies, aliveAllies) {
        // 制衡：手牌>=3或有废牌
        if (this.hand.length < 2) {
            return { pass: false, reason: '手牌过少(<2)，不宜制衡' };
        }
        
        // 突袭：敌人有手牌
        if (aliveEnemies.some(p => p.hand.length > 0)) {
            return { pass: true, reason: '敌人有手牌可摸' };
        }
        
        return { pass: true, reason: '摸牌有收益' };
    }
    
    getIdentityMultiplierForSkill(skillMeta) {
        const role = this.player?.role || this.role;
        const multipliers = skillMeta.identityMultipliers || {
            lord: 1.0, loyalist: 1.0, rebel: 1.0, traitor: 1.0
        };
        return multipliers[role] || 1.0;
    }
    
    getSituationMultiplierForSkill(skillMeta, evaluation) {
        let multiplier = 1.0;
        
        const hp = this.hp;
        const maxHp = this.maxHp;
        const handCount = this.hand.length;
        const effectCategory = skillMeta.effectCategory;
        const skillId = skillMeta.id;
        
        const alivePlayers = game.players.filter(p => !p.isDead);
        const aliveEnemies = game.players.filter(p => 
            !p.isDead && p !== this && !this.advancedAI.isAlly(game, p)
        );
        const aliveAllies = game.players.filter(p => 
            !p.isDead && p !== this && this.advancedAI.isAlly(game, p)
        );
        
        if (effectCategory === SKILL_EFFECT_CATEGORIES.BUFF_HP) {
            if (hp <= 1) multiplier *= 2.5;
            else if (hp <= 2) multiplier *= 1.8;
            else if (hp < maxHp * 0.5) multiplier *= 1.3;
            
            const lowHpAllies = aliveAllies.filter(p => p.hp <= 2);
            if (lowHpAllies.length > 0) multiplier *= 1.2;
        }
        
        if (effectCategory === SKILL_EFFECT_CATEGORIES.BUFF_CARD) {
            if (handCount <= 1) multiplier *= 1.8;
            else if (handCount <= 2) multiplier *= 1.4;
            
            if (hp <= 2) multiplier *= 1.3;
            
            if (aliveEnemies.length > 0) multiplier *= 1.2;
        }
        
        if (effectCategory === SKILL_EFFECT_CATEGORIES.DAMAGE_DIRECT ||
            effectCategory === SKILL_EFFECT_CATEGORIES.DAMAGE_ELEMENTAL ||
            effectCategory === SKILL_EFFECT_CATEGORIES.DAMAGE_AOE) {
            
            if (aliveEnemies.length === 0) {
                multiplier *= 0.1;
            } else {
                const lowHpEnemies = aliveEnemies.filter(p => p.hp <= 2);
                if (lowHpEnemies.length > 0) multiplier *= 1.5;
                
                if (effectCategory === SKILL_EFFECT_CATEGORIES.DAMAGE_AOE) {
                    const alliesAtRisk = aliveAllies.filter(p => p.hp <= 2);
                    if (alliesAtRisk.length > aliveEnemies.filter(p => p.hp <= 2).length) {
                        multiplier *= 0.5;
                    }
                }
            }
        }
        
        if (effectCategory === SKILL_EFFECT_CATEGORIES.DEBUFF_CARD ||
            effectCategory === SKILL_EFFECT_CATEGORIES.CONTROL_TARGET) {
            
            if (aliveEnemies.length === 0) {
                multiplier *= 0.1;
            } else {
                const highCardEnemies = aliveEnemies.filter(p => p.hand.length >= 3);
                if (highCardEnemies.length > 0) multiplier *= 1.4;
                
                const strongEnemies = aliveEnemies.filter(p => p.hp >= 3 && p.hand.length >= 2);
                if (strongEnemies.length > 0) multiplier *= 1.2;
            }
        }
        
        if (effectCategory === SKILL_EFFECT_CATEGORIES.DEBUFF_CONTROL) {
            if (aliveEnemies.length === 0) {
                multiplier *= 0.1;
            } else {
                const dangerousEnemies = aliveEnemies.filter(p => 
                    p.hand.length >= 3 || (p.hp >= 2 && p.hand.length >= 2)
                );
                if (dangerousEnemies.length > 0) multiplier *= 1.3;
            }
        }
        
        if (skillMeta.selfHarm) {
            if (hp <= 1) multiplier *= 0.1;
            else if (hp <= 2) multiplier *= 0.3;
            else if (hp <= 3) multiplier *= 0.6;
            
            const hasTao = this.hand.some(c => c.key === 'tao');
            if (!hasTao && hp <= 2) multiplier *= 0.5;
        }
        
        if (skillId === 'kurou') {
            if (hp <= 2) multiplier *= 0.1;
            if (handCount >= 4) multiplier *= 1.5;
            if (aliveEnemies.length > aliveAllies.length) multiplier *= 1.3;
        }
        
        if (skillId === 'luanji' || skillId === 'fencheng' || skillId === 'luanwu') {
            if (aliveAllies.length >= aliveEnemies.length) {
                multiplier *= 0.5;
            }
        }
        
        if (skillId === 'jieyin') {
            const lowHpAllies = aliveAllies.filter(p => p.hp < p.maxHp);
            if (lowHpAllies.length === 0) multiplier *= 0.2;
            if (this.hp < maxHp) multiplier *= 1.3;
        }
        
        if (skillId === 'qingnang') {
            const needHealAllies = aliveAllies.filter(p => p.hp < p.maxHp);
            if (needHealAllies.length === 0 && this.hp >= maxHp) multiplier *= 0.2;
        }
        
        if (skillId === 'guose') {
            const hasHandDiamond = this.hand.some(c => c.suit === SUITS.DIAMOND);
            const hasEquipDiamond = Object.values(this.equips).some(e => e !== null && e.suit === SUITS.DIAMOND);
            if (!hasHandDiamond && !hasEquipDiamond) multiplier *= 0.1;
            
            const enemiesWithoutLebu = aliveEnemies.filter(p => 
                !p.judging.some(j => j.key === 'lebusishu')
            );
            if (enemiesWithoutLebu.length === 0) multiplier *= 0.2;
        }
        
        if (skillId === 'rende') {
            if (handCount <= 2) multiplier *= 0.3;
            if (handCount >= 5) multiplier *= 1.5;
            if (this.hp >= this.maxHp) multiplier *= 0.8;
            const injuredAllies = aliveAllies.filter(p => p.hp < p.maxHp);
            if (injuredAllies.length === 0 && this.hp >= this.maxHp) multiplier *= 0.5;
        }
        
        if (skillId === 'jijiang') {
            const shuAllies = aliveAllies.filter(p => p.faction === 'shu');
            if (shuAllies.length === 0) multiplier *= 0.2;
            const hasSha = this.hand.some(c => SHA_KEYS.includes(c.key));
            if (hasSha) multiplier *= 0.5;
            const enemiesInRange = aliveEnemies.filter(p => Utils.isInAttackRange(game, this, p));
            if (enemiesInRange.length === 0) multiplier *= 0.3;
        }
        
        if (skillId === 'fanjian') {
            if (handCount <= 1) multiplier *= 0.5;
            const lowHpEnemies = aliveEnemies.filter(p => p.hp <= 2);
            if (lowHpEnemies.length > 0) multiplier *= 1.5;
        }
        
        if (skillId === 'lijian') {
            const maleEnemies = aliveEnemies.filter(p => p.gender === 'male');
            if (maleEnemies.length < 2) multiplier *= 0.2;
            if (handCount <= 1) multiplier *= 0.5;
        }
        
        if (skillId === 'zhiheng') {
            if (handCount <= 1) multiplier *= 0.2;
            if (handCount >= 4) multiplier *= 1.5;
            const uselessCount = this.findUselessCards([...this.hand, ...Object.values(this.equips).filter(e => e)]).length;
            if (uselessCount < 2) multiplier *= 0.5;
        }
        
        if (skillId === 'tianyi') {
            const hasHighCard = this.hand.some(c => {
                const rank = game.getRankNumber(c.rank);
                return rank >= 10;
            });
            if (!hasHighCard && handCount <= 2) multiplier *= 0.3;
            const enemiesWithCards = aliveEnemies.filter(p => p.hand.length > 0);
            if (enemiesWithCards.length === 0) multiplier *= 0.2;
        }
        
        if (skillId === 'luanji') {
            const sameSuitCards = this.findSameSuitCards();
            if (sameSuitCards.length < 2) multiplier *= 0.2;
            const alliesAtRisk = aliveAllies.filter(p => p.hp <= 1);
            if (alliesAtRisk.length > 0) multiplier *= 0.3;
        }
        
        if (skillId === 'mieji') {
            const blackTricks = this.hand.filter(c => c.isBlack && c.type === CARD_TYPES.TRICK);
            if (blackTricks.length === 0) multiplier *= 0.1;
            const enemiesWithCards = aliveEnemies.filter(p => p.hand.length > 0 || this.advancedAI.hasEquip(p));
            if (enemiesWithCards.length === 0) multiplier *= 0.2;
        }
        
        if (skillId === 'juece') {
            const enemiesLostCards = aliveEnemies.filter(p =>
                this.liruTargetsThisTurn && this.liruTargetsThisTurn.includes(p.id)
            );
            if (enemiesLostCards.length === 0) multiplier *= 0.5;
        }
        
        if (skillId === 'fencheng' || skillId === 'luanwu') {
            if (aliveAllies.length >= aliveEnemies.length) multiplier *= 0.3;
            const alliesAtRisk = aliveAllies.filter(p => p.hp <= 2);
            if (alliesAtRisk.length > 0) multiplier *= 0.2;
            if (aliveEnemies.filter(p => p.hp <= 2).length >= 2) multiplier *= 1.5;
        }
        
        if (skillId === 'dingpin') {
            const injuredAllies = aliveAllies.filter(p => p.hp < p.maxHp);
            if (injuredAllies.length === 0 && this.hp >= this.maxHp) multiplier *= 0.3;
            const usedTypes = this._usedCardTypesThisTurn || new Set();
            const hasDiffTypeCard = this.hand.some(c => !usedTypes.has(c.type));
            if (!hasDiffTypeCard) multiplier *= 0.3;
        }
        
        if (skillId === 'jiushi') {
            if (this.flipped) multiplier *= 0.1;
            const hasSha = this.hand.some(c => SHA_KEYS.includes(c.key));
            if (!hasSha || !this.canUseSha()) multiplier *= 0.2;
        }
        
        if (skillId === 'luoyi') {
            const hasSha = this.hand.some(c => SHA_KEYS.includes(c.key));
            const hasJuedou = this.hand.some(c => c.key === 'juedou');
            if (!hasSha && !hasJuedou) multiplier *= 0.1;
            const enemiesInRange = aliveEnemies.filter(p => Utils.isInAttackRange(game, this, p));
            if (enemiesInRange.length === 0) multiplier *= 0.3;
        }
        
        if (skillId === 'tuxi') {
            const enemiesWithCards = aliveEnemies.filter(p => p.hand.length > 0);
            if (enemiesWithCards.length === 0) multiplier *= 0.2;
            if (enemiesWithCards.length >= 2) multiplier *= 1.3;
        }
        
        if (skillId === 'niepan') {
            if (hp > 0) multiplier *= 0.1;
        }
        
        return multiplier;
    }
    
    getSkillUsageThreshold(skillMeta) {
        const type = skillMeta.type;
        
        switch (type) {
            case SKILL_TYPES.ACTIVE:
                return 15;
            case SKILL_TYPES.LIMITED:
                return 30;
            case SKILL_TYPES.LORD:
                return 20;
            default:
                return 10;
        }
    }
    
    async executeSkillForAI(skill, skillMeta, evaluation) {
        const skillName = skill.name;
        
        switch (skillName) {
            case '制衡':
                return await this.executeZhiheng(skill);
            case '仁德':
                return await this.executeRende(skill);
            case '离间':
                return await this.executeLijian(skill);
            case '反间':
                return await this.executeFanjian(skill);
            case '天义':
                return await this.executeTianyi(skill);
            case '苦肉':
                return await this.executeKurou(skill);
            case '国色':
                return await this.executeGuose(skill);
            case '酒诗':
                return await this.executeJiushi(skill);
            case '青囊':
                return await this.executeQingnang(skill);
            case '结姻':
                return await this.executeJieyin(skill);
            case '乱击':
                return await this.executeLuanji(skill);
            case '定品':
                return await this.executeDingpin(skill);
            case '绝策':
                return await this.executeJuece(skill);
            case '灭计':
                return await this.executeMieji(skill);
            case '焚城':
                return await this.executeFencheng(skill);
            case '乱武':
                return await this.executeLuanwu(skill);
            case '突袭':
                return await this.executeTuxi(skill);
            case '裸衣':
                return await this.executeLuoyi(skill);
            case '激将':
                return await this.executeJijiang(skill);
            case '观星':
                return await this.executeGuanxing(skill);
            case '武圣':
                return await this.executeWushengForAI(skill, evaluation);
            case '龙胆':
                return await this.executeLongdanForAI(skill, evaluation);
            case '奇袭':
                return await this.executeQixiForAI(skill, evaluation);
            case '急救':
                return await this.executeJijiuForAI(skill);
            case '连环':
                return await this.executeLianhuanForAI(skill, evaluation);
            case '马术':
            case '铁骑':
            case '潜袭':
            case '马术2':
                return await this.executePassiveSkillForAI(skill);
            default:
                return false;
        }
    }
    
    async executeJijiang(skill) {
        const shuAllies = this.advancedAI.getAllies(game).filter(p => p.faction === 'shu');
        if (shuAllies.length === 0) return false;
        
        const hasSha = this.hand.some(c => SHA_KEYS.includes(c.key));
        if (hasSha) return false;
        
        const enemiesInRange = game.players.filter(p => 
            !p.isDead && p !== this && 
            !this.advancedAI.isAlly(game, p) && 
            Utils.isInAttackRange(game, this, p)
        );
        
        if (enemiesInRange.length === 0) return false;
        
        const target = this.advancedAI.selectBestTarget(game, { key: 'sha' }, evaluation);
        if (!target) return false;
        
        const shaCard = this.hand.find(c => SHA_KEYS.includes(c.key));
        if (shaCard) {
            await this.useCardFromHand(shaCard, game, { reason: 'use' });
            target.receiveSha(this, shaCard);
            game.log(`${this.name} 发动【激将】，令 ${target.name} 使用杀`, 'skill');
            game.showSkillEffect(this, '激将', { targets: [target] });
            skill.used++;
            return true;
        }
        
        return false;
    }
    
    async executeGuanxing(skill) {
        if (skill.used >= 1) return false;
        
        const topCards = game.deck.cards.slice(0, Math.min(5, game.deck.cards.length));
        if (topCards.length === 0) return false;
        
        const allies = this.advancedAI.getAllies(game);
        const enemies = this.advancedAI.getEnemies(game);
        
        let arranged = [...topCards];
        arranged.sort((a, b) => {
            const aValue = this.advancedAI.evaluateCardValue(a, game, {});
            const bValue = this.advancedAI.evaluateCardValue(b, game, {});
            
            const aIsAttack = ['sha', 'juedou', 'wanjian', 'nanman'].includes(a.key);
            const bIsAttack = ['sha', 'juedou', 'wanjian', 'nanman'].includes(b.key);
            if (aIsAttack && !bIsAttack) return -1;
            if (!aIsAttack && bIsAttack) return 1;
            
            return bValue - aValue;
        });
        
        const bottomCards = arranged.slice(0, Math.floor(arranged.length / 2));
        arranged = arranged.slice(Math.floor(arranged.length / 2));
        
        arranged.reverse();
        
        for (let i = 0; i < bottomCards.length; i++) {
            game.deck.cards.splice(game.deck.cards.indexOf(bottomCards[i]), 1);
            game.deck.cards.push(bottomCards[i]);
        }
        
        game.log(`${this.name} 发动【观星】`, 'skill');
        game.showSkillEffect(this, '观星');
        skill.used = (skill.used || 0) + 1;
        return true;
    }
    
    async executeWushengForAI(skill, evaluation) {
        if (!this.canUseSha()) return false;
        
        const redCards = this.hand.filter(c => c.isRed && c.type !== CARD_TYPES.EQUIP);
        if (redCards.length === 0) return false;
        
        const enemiesInRange = game.players.filter(p => 
            !p.isDead && p !== this && 
            !this.advancedAI.isAlly(game, p) && 
            Utils.isInAttackRange(game, this, p)
        );
        
        if (enemiesInRange.length === 0) return false;
        
        const target = this.advancedAI.selectBestTarget(game, { key: 'sha' }, evaluation);
        if (!target) return false;
        
        const redCard = redCards[0];
        await this.useCardFromHand(redCard, game, { reason: 'use' });
        target.receiveSha(this, redCard);
        game.log(`${this.name} 发动【武圣】，将【${redCard.getFullName()}】当杀使用`, 'skill');
        game.showSkillEffect(this, '武圣');
        return true;
    }
    
    async executeLongdanForAI(skill, evaluation) {
        if (!this.canUseSha()) return false;
        
        const shanCards = this.hand.filter(c => c.key === 'shan');
        if (shanCards.length === 0) return false;
        
        const enemiesInRange = game.players.filter(p => 
            !p.isDead && p !== this && 
            !this.advancedAI.isAlly(game, p) && 
            Utils.isInAttackRange(game, this, p)
        );
        
        if (enemiesInRange.length === 0) return false;
        
        const target = this.advancedAI.selectBestTarget(game, { key: 'sha' }, evaluation);
        if (!target) return false;
        
        const shanCard = shanCards[0];
        await this.useCardFromHand(shanCard, game, { reason: 'use' });
        target.receiveSha(this, shanCard);
        game.log(`${this.name} 发动【龙胆】，将【${shanCard.getFullName()}】当杀使用`, 'skill');
        game.showSkillEffect(this, '龙胆');
        return true;
    }
    
    async executeQixiForAI(skill, evaluation) {
        const blackCards = this.hand.filter(c => c.isBlack && c.type !== CARD_TYPES.EQUIP);
        if (blackCards.length === 0) return false;
        
        const enemies = this.advancedAI.getEnemies(game).filter(p => {
            const dist = Utils.calculateDistance(game, this, p);
            return dist <= 1 && (p.hand.length > 0 || this.advancedAI.hasEquip(p));
        });
        
        if (enemies.length === 0) return false;
        
        const target = this.advancedAI.selectBestTarget(game, { key: 'guochaiqian' }, evaluation);
        if (!target) return false;
        
        const blackCard = blackCards[0];
        await this.useCardFromHand(blackCard, game, { reason: 'use' });
        await this.aiDiscardTargetCards(target, 1, game);
        game.log(`${this.name} 发动【奇袭】，将【${blackCard.getFullName()}】当过河拆桥使用`, 'skill');
        game.showSkillEffect(this, '奇袭');
        return true;
    }
    
    async executeJijiuForAI(skill) {
        if (this.isMyTurn) return false;
        
        const dyingAllies = this.advancedAI.getAllies(game).filter(p => p.isDying);
        if (dyingAllies.length === 0) return false;
        
        const redCards = this.hand.filter(c => c.isRed);
        if (redCards.length === 0) return false;
        
        const target = dyingAllies[0];
        const redCard = redCards[0];
        await this.useCardFromHand(redCard, game, { reason: 'use' });
        target.hp += 1;
        game.log(`${this.name} 发动【急救】，将【${redCard.getFullName()}】当桃使用，救活了 ${target.name}`, 'skill');
        game.showSkillEffect(this, '急救', { targets: [target] });
        return true;
    }
    
    async executeLianhuanForAI(skill, evaluation) {
        const clubCards = this.hand.filter(c => c.suit === SUITS.CLUB && c.type !== CARD_TYPES.EQUIP);
        if (clubCards.length === 0) return false;
        
        const unchainedEnemies = this.advancedAI.getEnemies(game).filter(p => !p.chained);
        const chainedAllies = this.advancedAI.getAllies(game).filter(p => p.chained);
        
        if (unchainedEnemies.length < 2 && chainedAllies.length < 2) return false;
        
        const targets = unchainedEnemies.slice(0, 2);
        if (targets.length < 2 && chainedAllies.length > 0) {
            targets.push(chainedAllies[0]);
        }
        
        if (targets.length < 2) return false;
        
        const clubCard = clubCards[0];
        await this.useCardFromHand(clubCard, game, { reason: 'use' });
        
        for (const target of targets) {
            target.chained = true;
        }
        
        game.log(`${this.name} 发动【连环】，将 ${targets.map(t => t.name).join('、')} 连锁`, 'skill');
        game.showSkillEffect(this, '连环');
        return true;
    }
    
    async executePassiveSkillForAI(skill) {
        return false;
    }
    
    async executeZhiheng(skill) {
        if ((skill.used || 0) >= 1) return false;
        
        const handCards = [...this.hand];
        const equipCards = Object.values(this.equips).filter(e => e !== null);
        const allCards = [...handCards, ...equipCards];
        
        if (allCards.length < 2) return false;
        
        const uselessCards = this.findUselessCards(allCards);
        if (uselessCards.length === 0) return false;
        
        const numToDiscard = Math.min(uselessCards.length, Math.max(2, Math.floor(allCards.length / 2)));
        const toDiscard = uselessCards.slice(0, numToDiscard);
        
        const handCardsToDiscard = toDiscard.filter(c => this.hand.includes(c));
        const equipCardsToDiscard = toDiscard.filter(c => !this.hand.includes(c));
        
        // 技能动画先行：确认发动后先播动画，再结算弃牌/摸牌
        game.log(`${this.name} 发动【制衡】，弃置${toDiscard.length}张牌`, 'skill');
        await game.showSkillEffect(this, '制衡');

        for (const card of toDiscard) {
            await this.discardCard(card, game, { reason: 'zhiheng' });
        }
        
        
        const oldHandCount = this.hand.length;
        const drawn = this.draw(game.deck, toDiscard.length, game);
        game.log(`${this.name} 摸了${drawn.length}张牌${Utils.formatStateChange(this, { handBefore: oldHandCount })}`, 'card');
        game.updateUI(); // 摸牌后立即更新UI
        
        skill.used = (skill.used || 0) + 1;
        return true;
    }
    
    findUselessCards(cards) {
        const scored = cards.map(card => {
            let score = 0;
            
            if (card.type === CARD_TYPES.EQUIP) {
                const slot = Object.keys(this.equips).find(key => this.equips[key] === card);
                if (slot && this.equips[slot]) {
                    score += 30;
                }
            }
            
            if (card.key === 'sha' && !this.canUseSha()) {
                score += 20;
            }
            
            if (card.key === 'shan' && this.hand.filter(c => c.key === 'shan').length > 1) {
                score += 15;
            }
            
            if (['wuzhong', 'tao', 'juedou'].includes(card.key)) {
                score -= 20;
            }
            
            return { card, score };
        });
        
        scored.sort((a, b) => b.score - a.score);
        return scored.map(s => s.card);
    }
    
    async executeRende(skill) {
        if (skill.used >= 1) return false;
        if (this.hand.length < 2) return false;
        
        const allies = this.advancedAI.getAllies(game);
        
        let target = null;
        if (allies.length > 0) {
            allies.sort((a, b) => {
                let scoreA = 0;
                let scoreB = 0;
                if (a.hand.length <= 2) scoreA += 20;
                if (b.hand.length <= 2) scoreB += 20;
                if (a.hp <= 2) scoreA += 15;
                if (b.hp <= 2) scoreB += 15;
                const hasAttackA = a.hand.some(c => ['sha', 'juedou', 'wanjian', 'nanman'].includes(c.key));
                const hasAttackB = b.hand.some(c => ['sha', 'juedou', 'wanjian', 'nanman'].includes(c.key));
                if (hasAttackA) scoreA += 10;
                if (hasAttackB) scoreB += 10;
                return scoreB - scoreA;
            });
            target = allies[0];
        } else {
            const anyPlayer = game.players.find(p => p !== this && !p.isDead);
            if (anyPlayer) target = anyPlayer;
        }
        
        if (!target) return false;
        
        const uselessCards = this.findUselessCards(this.hand);
        if (uselessCards.length === 0) return false;
        
        const cardsToGive = this.hp < this.maxHp ? uselessCards.slice(0, 2) : uselessCards.slice(0, 1);
        const actualGive = cardsToGive.slice(0, Math.min(cardsToGive.length, this.hand.length - 1));
        
        if (actualGive.length === 0) return false;
        
        // 技能动画先行：确认发动后先播动画，再结算送牌/回复
        game.log(`${this.name} 发动【仁德】给 ${target.name} ${actualGive.length}张牌`, 'skill');
        await game.showSkillEffect(this, '仁德');

        for (const card of actualGive) {
            await this.giveCardFromHand(card, game, target, { reason: 'rende' });
        }
        
        if (actualGive.length >= 2 && this.hp < this.maxHp) {
            await this.heal(1, null);
            game.showHeal(this, 1);
        }
        
        skill.used++;
        return true;
    }
    
    async executeLijian(skill) {
        if (skill.used >= 1) return false;
        if (this.hand.length === 0) return false;
        
        const maleEnemies = this.advancedAI.getEnemies(game, { requireMale: true });
        
        if (maleEnemies.length < 2) return false;
        
        maleEnemies.sort((a, b) => {
            let scoreA = a.hand.length + (a.hp >= 3 ? 10 : 0);
            let scoreB = b.hand.length + (b.hp >= 3 ? 10 : 0);
            return scoreB - scoreA;
        });
        
        const target1 = maleEnemies[0];
        const target2 = maleEnemies[maleEnemies.length - 1];
        
        const discardCard = this.findUselessCards(this.hand)[0];

        // 技能动画先行：确认发动后先播动画，再结算弃牌/决斗
        game.log(`${this.name} 发动【离间】弃置【${discardCard.getFullName()}】`, 'skill');
        await game.showSkillEffect(this, '离间', { targets: [target1, target2] });

        await this.discardCard(discardCard, game, { reason: 'lijian' });

        if (!target1.isDead && !target2.isDead) {
            game.log(`${target1.name} 对 ${target2.name} 发起决斗`, 'battle');
            await target1.handleJuedou(target2);
        }

        skill.used++;
        return true;
    }
    
    async executeFanjian(skill) {
        if (skill.used >= 1) return false;
        if (this.hand.length === 0) return false;
        
        const enemies = this.advancedAI.getEnemies(game);
        
        if (enemies.length === 0) return false;
        
        enemies.sort((a, b) => {
            let scoreA = 0;
            let scoreB = 0;
            if (a.hp <= 2) scoreA += 20;
            if (b.hp <= 2) scoreB += 20;
            if (a.hand.length <= 2) scoreA += 15;
            if (b.hand.length <= 2) scoreB += 15;
            return scoreB - scoreA;
        });
        const target = enemies[0];
        
        const uselessCards = this.findUselessCards(this.hand);
        const card = uselessCards.length > 0 ? uselessCards[0] : this.hand[0];

        // 技能动画先行：确认发动后先播动画，再结算交牌/判定
        game.log(`${this.name} 发动【反间】`, 'skill');
        await game.showSkillEffect(this, '反间', { targets: [target] });

        await this.giveCardFromHand(card, game, target, { reason: 'fanjian' });
        
        const suitGuess = ['spade', 'heart', 'club', 'diamond'][Utils.randomInt(0, 3)];
        const isCorrect = card.suit === suitGuess;
        
        if (!isCorrect) {
            await target.takeDamage(1, this);
            game.log(`${target.name} 猜错花色，受到1点伤害`, 'battle');
        } else {
            game.log(`${target.name} 猜对花色，免受伤害`, 'system');
        }
        
        skill.used++;
        return true;
    }
    
    async executeTianyi(skill) {
        if (skill.used >= 1) return false;
        if (this.hand.length === 0) return false;
        if (this.isTianyiActive()) return false;

        const enemies = this.advancedAI.getEnemies(game, { requireHand: true });

        if (enemies.length === 0) return false;

        const hasHighCard = this.hand.some(c => {
            const rank = game.getRankNumber(c.rank);
            return rank >= 10;
        });

        if (!hasHighCard && this.hand.length <= 2) return false;

        const sortedEnemies = this.advancedAI.sortTargetsByPriority(enemies,
            SKILL_DATABASE['tianyi'], game);
        const target = sortedEnemies[0];

        // 使用Game.js中的拼点逻辑，确保双方玩家都可以自由选择卡牌
        // 注意：executeTianyi中会处理skill.used++，这里不需要重复增加
        await game.executeTianyi(this, target, skill);

        return true;
    }
    
    async executeKurou(skill) {
        const skillMeta = SKILL_DATABASE['kurou'];
        const safetyCheck = this.advancedAI.checkSelfHarmSafety(skillMeta, game);
        
        if (!safetyCheck.safe) {
            return false;
        }
        
        game.log(`${this.name} 发动【苦肉】`, 'skill');
        game.showSkillEffect(this, '苦肉');
        
        await this.loseHp(1);
        
        const drawn = this.draw(game.deck, 2, game);
        game.log(`${this.name} 摸了${drawn.length}张牌`, 'draw');
        
        skill.used++;
        return true;
    }
    
    async executeGuose(skill) {
        const handDiamondCards = this.hand.filter(c => c.suit === SUITS.DIAMOND);
        const equipDiamondCards = Object.values(this.equips).filter(e => e !== null && e.suit === SUITS.DIAMOND);
        const diamondCards = [...handDiamondCards, ...equipDiamondCards];
        if (diamondCards.length === 0) return false;
        
        const enemies = game.players.filter(p => {
            if (p === this || p.isDead) return false;
            if (p.judging.some(j => j.key === 'lebusishu')) return false;
            const qianxun = p.skills.find(s => s.name === '谦逊');
            if (qianxun) return false;
            return !this.advancedAI.isAlly(game, p);
        });
        
        if (enemies.length === 0) return false;
        
        enemies.sort((a, b) => {
            let scoreA = a.hand.length * 3 + (a.hp <= 2 ? 10 : 0);
            let scoreB = b.hand.length * 3 + (b.hp <= 2 ? 10 : 0);
            return scoreB - scoreA;
        });
        const target = enemies[0];
        
        const card = diamondCards[0];
        const originalCardInfo = { id: card.id, key: card.key, name: card.name, suit: card.suit, rank: card.rank, element: card.element, color: card.color };
        const isEquipCard = Object.values(this.equips).includes(card);
        if (isEquipCard) {
            const slot = Object.keys(this.equips).find(key => this.equips[key] === card);
            if (slot) {
                await this.loseEquip(slot, game, 'guose');
            }
        } else {
            await this.useCardFromHand(card, game, { reason: 'use', toDiscardPile: false });
        }

        card.key = 'lebusishu';
        card.name = '乐不思蜀';
        card.data = { ...CARD_DATABASE['lebusishu'] };
        card.isConvertedCard = true;
        card.convertedBy = 'guose';
        card.convertedCards = [originalCardInfo];
        
        target.judging.push(card);
        
        game.log(`${this.name} 发动【国色】，将【${card.getFullName()}】当作【乐不思蜀】对 ${target.name} 使用`, 'skill');
        game.showSkillEffect(this, '国色');
        return true;
    }
    
    async executeJiushi(skill) {
        if (this.flipped) return false;
        if (skill.used >= 1) return false;
        if (this.jiuUsedInPhase === this.currentPhase) return false;
        
        const hasSha = this.hand.some(c => SHA_KEYS.includes(c.key));
        if (!hasSha || !this.canUseSha()) return false;
        
        // 使用flip()方法翻面，以触发法恩等技能
        this.flip();
        this.jiuActive = true;
        this.jiuUsedInPhase = this.currentPhase;
        skill.used++;
        
        game.log(`${this.name} 发动【酒诗】，将武将牌翻面，视为使用一张【酒】`, 'skill');
        game.showSkillEffect(this, '酒诗');
        return true;
    }
    
    async executeQingnang(skill) {
        if (skill.used >= 1) return false;
        if (this.hand.length === 0) return false;
        
        const allies = this.advancedAI.getAllies(game, { requireInjured: true });
        
        if (allies.length === 0 && this.hp >= this.maxHp) return false;
        
        let target = null;
        if (allies.length > 0) {
            const sortedAllies = this.advancedAI.sortTargetsByPriority(allies, 
                SKILL_DATABASE['qingnang'], game);
            target = sortedAllies[0];
        } else if (this.hp < this.maxHp) {
            target = this;
        }
        
        if (!target) return false;
        
        const discardCard = this.findUselessCards(this.hand)[0];
        if (!discardCard) return false;

        // 技能动画先行：确认发动后先播动画，再结算弃牌/回复
        game.log(`${this.name} 发动【青囊】对 ${target.name} 使用`, 'skill');
        await game.showSkillEffect(this, '青囊', { targets: [target] });

        await this.discardCard(discardCard, game, { reason: 'qingnang' });
        
        const healed = await target.heal(1, this);
        game.showHeal(target, healed);
        
        skill.used++;
        return true;
    }
    
    async executeJieyin(skill) {
        if (skill.used >= 1) return false;
        if (this.hand.length < 2) return false;
        
        const allies = this.advancedAI.getAllies(game, { requireMale: true, requireInjured: true });
        
        if (allies.length === 0) return false;
        
        const sortedAllies = this.advancedAI.sortTargetsByPriority(allies, 
            SKILL_DATABASE['jieyin'], game);
        const target = sortedAllies[0];
        
        const discardCards = this.findUselessCards(this.hand).slice(0, 2);
        if (discardCards.length < 2) return false;
        
        // 技能动画先行：确认发动后先播动画，再结算弃牌/回复
        game.log(`${this.name} 发动【结姻】对 ${target.name} 使用`, 'skill');
        await game.showSkillEffect(this, '结姻', { targets: [target] });

        for (const c of discardCards) await this.discardCard(c, game, { reason: 'jieyin' });
        
        const healed1 = await this.heal(1, null);
        const healed2 = await target.heal(1, this);
        game.showHeal(this, healed1);
        game.showHeal(target, healed2);
        
        skill.used++;
        return true;
    }
    
    async executeLuanji(skill) {
        if (skill.used >= 1) return false;
        if (this.hand.length < 2) return false;

        const sameSuitCards = this.findSameSuitCards();
        if (sameSuitCards.length < 2) return false;

        const skillMeta = SKILL_DATABASE['luanji'];
        const aoeEval = this.advancedAI.evaluateAOESkill(skillMeta, game);

        if (!aoeEval.shouldUse) {
            return false;
        }

        const toDiscard = sameSuitCards.slice(0, 2);

        // 技能动画先行：确认发动后先播动画，再结算弃牌/万箭齐发
        game.log(`${this.name} 发动【乱击】`, 'skill');
        await game.showSkillEffect(this, '乱击');

        for (const c of toDiscard) await this.discardCard(c, game, { reason: 'luanji' });

        // 创建虚拟万箭齐发卡牌
        const wanjianCard = new Card('wanjian', toDiscard[0].suit, toDiscard[0].rank);
        wanjianCard.owner = this;
        wanjianCard.isConvertedCard = true;
        wanjianCard.convertedBy = 'luanji';
        wanjianCard.convertedCards = toDiscard;
        wanjianCard.data = CARD_DATABASE['wanjian'];

        // 获取AOE目标（与万箭齐发一致）
        let targetPlayers = game.players.filter(p => p !== this && !p.isDead);
        if (game.skillManager) {
            targetPlayers = game.skillManager.filterTargets(wanjianCard, this, targetPlayers);
        }

        // 高亮显示目标
        const targetElements = [];
        targetPlayers.forEach((p) => {
            const tElement = game.getPlayerElement(p);
            if (tElement) {
                targetElements.push(tElement);
                const tPanel = tElement.querySelector('.player-panel');
                if (tPanel) {
                    tPanel.classList.add('selected-target');
                }
            }
        });

        // 播放万箭齐发音效
        if (typeof soundManager !== 'undefined') {
            soundManager.playTrick();
        }

        // 显示与万箭齐发完全一致的动画（包括飞向目标和箭头线）
        const playerEl = game.getPlayerElement(this);
        if (playerEl) {
            await game.animateCardFly(wanjianCard, playerEl, null, 1000, targetPlayers, this);
        }

        // 清除目标高亮
        targetElements.forEach(el => {
            const panel = el.querySelector('.player-panel');
            if (panel) {
                panel.classList.remove('selected-target');
            }
        });

        // 使用handleAOEResponse处理万箭齐发效果（与正常万箭齐发一致）
        await this.handleAOEResponse(wanjianCard, 'shan', '闪');

        skill.used++;
        return true;
    }
    
    findSameSuitCards() {
        const suitGroups = {};
        
        for (const card of this.hand) {
            const suit = card.suit;
            if (!suitGroups[suit]) {
                suitGroups[suit] = [];
            }
            suitGroups[suit].push(card);
        }
        
        for (const suit of Object.keys(suitGroups)) {
            if (suitGroups[suit].length >= 2) {
                return suitGroups[suit];
            }
        }
        
        return [];
    }
    
    async executeDingpin(skill) {
        if (skill.used >= 1) return false;
        if (this.hand.length === 0) return false;

        const injuredTargets = game.players.filter(p =>
            !p.isDead && p.hp < p.maxHp &&
            (!this.dingpinUsedOnTargets || !this.dingpinUsedOnTargets.includes(p.id))
        );

        if (injuredTargets.length === 0) return false;

        injuredTargets.sort((a, b) => {
            const lostHpA = a.maxHp - a.hp;
            const lostHpB = b.maxHp - b.hp;
            return lostHpB - lostHpA;
        });
        const target = injuredTargets[0];

        const usedTypesThisTurn = this.usedCardTypesThisTurn || [];
        const discardedTypesThisTurn = this.discardedCardTypesThisTurn || [];
        const allUsedTypes = [...new Set([...usedTypesThisTurn, ...discardedTypesThisTurn])];

        const availableCards = this.hand.filter(card => {
            const cardType = card.type;
            return !allUsedTypes.includes(cardType);
        });

        if (availableCards.length === 0) return false;

        const discardCard = this.findUselessCards(availableCards)[0];
        if (!discardCard) return false;

        game.log(`${this.name} 发动【定品】`, 'skill');
        game.showSkillEffect(this, '定品', { targets: [target] });

        await this.discardCard(discardCard, game, { reason: 'dingpin' });

        if (!this.discardedCardTypesThisTurn) this.discardedCardTypesThisTurn = [];
        if (!this.discardedCardTypesThisTurn.includes(discardCard.type)) {
            this.discardedCardTypesThisTurn.push(discardCard.type);
        }

        game.log(`${this.name} 弃置了【${discardCard.getFullName()}】`, 'card');

        const judgeCard = game.deck.draw(1)[0];

        await game.skillAnimationManager.playJudgeAnimation(this, judgeCard, {
            judgeEffectName: '定品',
            showResult: false,
            flipDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.JUDGE_FLIP_DELAY) || 500,
            cleanupDelay: (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.ACTIVE_SKILL_DURATION) || 2000
        });

        game.log(`判定牌为【${judgeCard.getFullName()}】`, 'card');

        const isBlack = judgeCard.suit === SUITS.SPADE || judgeCard.suit === SUITS.CLUB;

        if (isBlack) {
            const lostHp = target.maxHp - target.hp;
            target.draw(game.deck, lostHp, game);
            game.log(`${target.name} 摸了${lostHp}张牌`, 'card');

            if (!this.dingpinUsedOnTargets) {
                this.dingpinUsedOnTargets = [];
            }
            this.dingpinUsedOnTargets.push(target.id);
        } else {
            this.flip();
            game.log(`${this.name} 的武将牌被翻面`, 'system');
        }

        game.updateUI();

        if (hadOneCard) {
            await this.checkAndTriggerLianying(game);
        }

        skill.used++;
        return true;
    }
    
    async executeJuece(skill) {
        const targets = game.players.filter(p =>
            !p.isDead && p !== this && !this.advancedAI.isAlly(game, p) &&
            this.liruTargetsThisTurn && this.liruTargetsThisTurn.includes(p.id)
        );

        if (targets.length === 0) return false;

        targets.sort((a, b) => a.hp - b.hp);
        const target = targets[0];
        
        game.log(`${this.name} 发动【绝策】对 ${target.name}`, 'skill');
        game.showSkillEffect(this, '绝策');
        
        await target.takeDamage(1, this);
        
        return true;
    }
    
    async executeMieji(skill) {
        if (skill.used >= 1) return false;
        if (this.hand.length === 0) return false;
        
        const blackTricks = this.hand.filter(c => 
            c.type === CARD_TYPES.TRICK && (typeof c.isBlack === 'function' ? c.isBlack() : c.suit?.color === 'black')
        );
        
        if (blackTricks.length === 0) return false;
        
        const enemies = this.advancedAI.getEnemies(game, { requireHand: true });
        
        if (enemies.length === 0) return false;
        
        enemies.sort((a, b) => {
            let scoreA = a.hand.length * 3 + (a.equipment ? a.equipment.length * 5 : 0);
            let scoreB = b.hand.length * 3 + (b.equipment ? b.equipment.length * 5 : 0);
            return scoreB - scoreA;
        });
        const target = enemies[0];
        
        const card = blackTricks[0];

        // 技能动画先行：确认发动后先播动画，再结算置顶/弃牌
        game.log(`${this.name} 发动【灭计】对 ${target.name}`, 'skill');
        await game.showSkillEffect(this, '灭计');

        await this.placeCardToDeck(card, game, { position: 'top', reason: 'mieji' });
        
        
        const discardCard = target.hand[Utils.randomInt(0, target.hand.length - 1)];
        await target.discardCard(discardCard, game, { reason: 'mieji' });
        game.log(`${target.name} 弃置了一张牌`, 'system');
        
        skill.used++;
        return true;
    }
    
    async executeFencheng(skill) {
        if (skill.used >= 1) return false;
        
        const skillMeta = SKILL_DATABASE['fencheng'];
        const aoeEval = this.advancedAI.evaluateAOESkill(skillMeta, game);
        
        if (!aoeEval.shouldUse) {
            return false;
        }
        
        // 调用SkillManager中的正确实现
        await game.skillManager.executeFencheng(game, this);
        skill.used++;
        return true;
    }
    
    async executeLuanwu(skill) {
        if (skill.used >= 1) return false;

        const skillMeta = SKILL_DATABASE['luanwu'];
        const aoeEval = this.advancedAI.evaluateAOESkill(skillMeta, game);

        if (!aoeEval.shouldUse) {
            return false;
        }

        game.log(`${this.name} 发动【乱武】`, 'skill');
        // 技能动画先行：确认发动后先播动画，再逐个玩家结算
        await game.showSkillEffect(this, '乱武');

        const currentIndex = game.players.indexOf(this);
        const orderedTargets = [];

        for (let i = 1; i < game.players.length; i++) {
            const idx = (currentIndex + i) % game.players.length;
            const p = game.players[idx];
            if (!p.isDead && p !== this) {
                orderedTargets.push(p);
            }
        }

        for (const player of orderedTargets) {
            const sha = player.hand.find(c => SHA_KEYS.includes(c.key));
            if (sha) {
                const otherPlayers = game.players.filter(p => !p.isDead && p !== player);
                if (otherPlayers.length > 0) {
                    let nearestDistance = Infinity;
                    const nearestPlayers = [];
                    for (const target of otherPlayers) {
                        const dist = Utils.calculateDistance(game, player, target);
                        if (dist < nearestDistance) {
                            nearestDistance = dist;
                            nearestPlayers.length = 0;
                            nearestPlayers.push(target);
                        } else if (dist === nearestDistance) {
                            nearestPlayers.push(target);
                        }
                    }
                    if (nearestPlayers.length > 0) {
                        let selectedTarget;
                        if (nearestPlayers.length === 1) {
                            selectedTarget = nearestPlayers[0];
                        } else {
                            if (player.isAI) {
                                selectedTarget = nearestPlayers[Utils.randomInt(0, nearestPlayers.length - 1)];
                            } else {
                                selectedTarget = await game.selectTuxiTarget(
                                    player,
                                    nearestPlayers,
                                    `${player.name}，请选择距离你最近的玩家出杀`
                                );
                                if (!selectedTarget) {
                                    game.log(`${player.name} 不想出杀，受到1点伤害`, 'battle');
                                    await player.takeDamage(1, this);
                                    continue;
                                }
                            }
                        }
                        game.log(`${player.name} 对 ${selectedTarget.name} 使用【杀】`, 'battle');
                        await player.useCard(sha, selectedTarget);
                        continue;
                    }
                }
                game.log(`${player.name} 没有可以攻击的目标，受到1点伤害`, 'battle');
                await player.takeDamage(1, this);
            } else {
                game.log(`${player.name} 没有杀，受到1点伤害`, 'battle');
                await player.takeDamage(1, this);
            }
        }

        skill.used++;
        return true;
    }
    
    async executeTuxi(skill) {
        // 突袭技能在摸牌阶段（proceedToDraw）已经处理，这里不需要重复执行
        // 此方法保留用于兼容性，但实际逻辑在 Game.js 的 proceedToDraw 和 aiThink 中处理
        return false;
    }
    
    async executeLuoyi(skill) {
        // 裸衣技能在摸牌阶段（proceedToDraw）已经处理，这里不需要重复执行
        // 此方法保留用于兼容性，但实际逻辑在 Game.js 的 proceedToDraw 中处理
        return false;
    }

    async aiDiscardPhase() {
        if (this.isDead) return;
        
        // 检查游戏是否已结束
        if (game.gameState === 'ended') {
            console.log(`[AI] ${this.name} 弃牌阶段检测到游戏已结束，停止操作`);
            return;
        }
        
        const maxHand = this.hp;
        while (!this.isDead && this.hand.length > maxHand) {
            if (game.animationManager) {
                await game.animationManager.waitForQueueEmpty();
            }
            
            let toDiscard = this.hand.find(c => c.type === CARD_TYPES.TRICK && !c.delay);
            if (!toDiscard) {
                toDiscard = this.hand.find(c => c.key === 'sha' && this.hand.filter(h => h.key === 'sha').length > 1);
            }
            if (!toDiscard) {
                toDiscard = this.hand[this.hand.length - 1];
            }

            await this.discardCard(toDiscard, game, { reason: 'discardPhase' });
            game.log(`${this.name} 弃置了【${toDiscard.getFullName()}】`, 'system');
            const delay = game.animationManager ? game.animationManager.aiActionDelay : 300;
            await Utils.delay(delay);
        }
    }
    
    async useCard(card, target, actionType = 'use') {
        const isVirtualCard = card._isVirtual;
        
        game.log(`${this.name} ${actionType === 'use' ? '使用' : '打出'}【${card.getFullName()}】${target ? '对 ' + target.name : ''}`, 'system');
        
        if (!isVirtualCard) {
            this.stats.cardsUsed++;
            
            if (actionType === 'use') {
                this.cardsUsedThisTurn = (this.cardsUsedThisTurn || 0) + 1;
                if (!this.usedCardTypesThisTurn) this.usedCardTypesThisTurn = [];
                if (!this.usedCardTypesThisTurn.includes(card.type)) {
                    this.usedCardTypesThisTurn.push(card.type);
                }
            }
        }
        
        // 播放音效
        if (card.key === 'sha') {
            soundManager.playSha();
        } else if (card.key === 'shan') {
            soundManager.playShan();
        } else if (card.key === 'tao') {
            soundManager.playTao();
        } else if (card.key === 'wuxie') {
            soundManager.playTrick();
        } else if (card.type === CARD_TYPES.TRICK) {
            soundManager.playTrick();
        } else if (card.type === CARD_TYPES.EQUIP) {
            soundManager.playEquip();
        } else {
            soundManager.playCardUse();
        }
        
        // 播放卡牌语音（杀、闪、决斗、万箭齐发、南蛮入侵、顺手牵羊、过河拆桥、无中生有、桃园结义、五谷丰登、铁索连环、无懈可击、乐不思蜀、兵粮寸断、火攻、火杀、雷杀）
        if (['sha', 'shan', 'juedou', 'wanjian', 'nanman', 'shunshou', 'guohe', 'wuzhong', 'taoyuan', 'wugu', 'tiesuo', 'wuxie', 'lebusishu', 'bingliang', 'huogong', 'huosha', 'leisha', 'bing_sha'].includes(card.key)) {
            soundManager.playCardVoice(card.key);
        }
        
        // 目标收集提前到动画之前：卡牌使用动画需要目标列表来绘制指向箭头
        let targetPlayers = [];
        if (card.data.usageType === CARD_USAGE_TYPES.AOE) {
            // 获取AOE目标，并使用目标过滤机制（帷幕等技能）
            let aoeTargets = game.players.filter(p => p !== this && !p.isDead);
            if (game.skillManager) {
                aoeTargets = game.skillManager.filterTargets(card, this, aoeTargets);
            }
            targetPlayers = aoeTargets;
        } else if (target) {
            targetPlayers = [target];
        }
        
        // 虚拟卡牌不重复失去手牌
        if (!isVirtualCard) {
            const isDelay = card.data && card.data.usageType === CARD_USAGE_TYPES.DELAY;
            const toDiscardPile = !(card.type === CARD_TYPES.EQUIP || (card.type === CARD_TYPES.TRICK && isDelay));
            // 先完成状态变更（animateDiscard: false 跳过内部弃牌动画）。
            // 卡牌使用/打出已有独立的"使用动画"，不再叠加"弃置卡牌"动画，避免看成打出两次。
            await this.useCardFromHand(card, game, { reason: 'use', toDiscardPile, animateDiscard: false });
            
            const jizhi = this.skills.find(s => s.name === '集智');
            if (jizhi && card.type === CARD_TYPES.TRICK) {
                game.log(`${this.name} 发动【集智】，摸一张牌`, 'skill');
                game.showSkillEffect(this, '集智');
                const drawn = this.draw(game.deck, 1, game);
                game.log(`${this.name} 摸了一张牌`, 'system');
                game.updateUI();
            }
        }
        
        // 并行播放：卡牌使用动画（含指向箭头）+ 进入弃牌堆动画
        // 装备牌只进入装备区，不飞向中央牌堆（会被误读为弃置）；若顶替了旧装备，
        // 旧装备在 Player.equip 中经 deck.discard 播放真实的入弃牌堆动画
        // 注意：useCardFromHand 内部会 updateUI 重建玩家面板，元素必须在动画前重新获取，
        //       否则沿用旧引用会得到已脱离文档的节点（getBoundingClientRect 为 0，动画从左上角开始）
        const animPlayerEl = game.getPlayerElement(this);
        const targetElements = targetPlayers
            .map(p => game.getPlayerElement(p))
            .filter(el => !!el);
        targetElements.forEach(el => {
            const panel = el.querySelector('.player-panel');
            if (panel) panel.classList.add('selected-target');
        });

        // 卡牌使用动画（含指向箭头）已足够表达"打出"；不再叠加进入弃牌堆的飞行动画
        const cardAnimations = [];
        if (animPlayerEl && card.type !== CARD_TYPES.EQUIP) {
            cardAnimations.push(game.animateCardFly(card, animPlayerEl, null, 1000, targetPlayers, this));
        }
        if (cardAnimations.length > 0) {
            await Promise.all(cardAnimations);
        }
        
        // 有卡牌动画时留出观看时间；无动画场景（如新装备直接进入装备区）保持简短停顿，避免"出牌后长时间无反应"
        const pauseMs = cardAnimations.length > 0
            ? (game.animationManager ? game.animationManager.aiActionDelay : 500)
            : 200;
        await Utils.delay(pauseMs);
        
        game.clearTargetLines();
        
        targetElements.forEach(el => {
            const panel = el.querySelector('.player-panel');
            if (panel) {
                panel.classList.remove('selected-target');
            }
        });
        
        const isTrick = card.type === CARD_TYPES.TRICK;
        const isAOE = card.data.usageType === CARD_USAGE_TYPES.AOE;
        const isDelayLocal = card.data.usageType === CARD_USAGE_TYPES.DELAY;
        const isMultiTarget = card.key === 'tiesuo';
        const needWuxie = isTrick && card.key !== 'wuxie' && !isAOE && !isDelayLocal && !isMultiTarget;

        // 2026-07-07 流程对齐：过河拆桥/顺手牵羊的目标卡牌选择提前到无懈可击之前
        // 官方规则：使用方声明使用时即选定目标卡牌，无懈者可看到具体被针对的卡牌
        let preselectedTargetCard = null;
        if ((card.key === 'guohe' || card.key === 'shunshou') && target && !target.isDead) {
            preselectedTargetCard = await game._resolveTargetCardForGuoheShunshou(this, target, card.key);
        }

        if (needWuxie) {
            const isCancelled = await game.askForWuxie(this, card.name, target, preselectedTargetCard);
            if (isCancelled) {
                // 卡牌已经在上面放入弃牌堆了，这里直接返回
                return;
            }
        }

        switch (card.key) {
            case 'tao':
                const healTarget = target || this;
                if (healTarget.hp < healTarget.maxHp) {
                    const healed = await healTarget.heal(1, this);
                    game.showHeal(healTarget, healed);
                }
                break;

            case 'jiu':
                if (game.gameState === 'dying' && target && target.hp <= 0) {
                    if (target !== this) {
                        game.log(`【酒】只能在濒死时救自己，不能救别人`, 'system');
                        return;
                    }
                    const healed = await target.heal(1, this);
                    game.showHeal(target, healed);
                    game.log(`${this.name} 使用【酒】救活了自己`, 'heal');
                } else {
                    if (this.jiuUsedInPhase === this.currentPhase) {
                        game.log(`${this.name} 本阶段已经使用过【酒】了`, 'system');
                        return;
                    }
                    this.jiuActive = true;
                    this.jiuUsedInPhase = this.currentPhase;
                    game.log(`${this.name} 使用【酒】，本阶段下一张【杀】伤害+1`, 'system');
                }
                break;

            case 'wuzhong':
                const drawn = this.draw(game.deck, 2, game);
                game.log(`${this.name} 摸了两张牌`, 'system');
                // 卡牌已在上方通用代码中放入弃牌堆
                break;

            case 'guohe':
                // 2026-07-07 流程对齐：目标卡牌已在无懈前预选，直接使用
                if (target && !target.isDead && preselectedTargetCard) {
                    await target.discardCard(preselectedTargetCard.card, game, { reason: 'guohe' });
                    game.log(`弃置了 ${target.name} 的【${preselectedTargetCard.card.getFullName()}】`, 'system');
                }
                // 卡牌已在上方通用代码中放入弃牌堆
                break;

            case 'shunshou':
                // 2026-07-07 流程对齐：目标卡牌已在无懈前预选，直接使用
                if (target && !target.isDead && preselectedTargetCard) {
                    const qicai = this.skills.find(s => s.name === '奇才');
                    // 暗将奇才不生效：可用时自动亮将（锁定技，亮将时机=触发时机）
                    const qicaiActive = !!qicai && this.canUseSkill(qicai);
                    if (qicaiActive && typeof game !== 'undefined' && game.skillManager) {
                        game.skillManager.ensureSkillRevealed(this, qicai);
                    }
                    if (!qicaiActive && Utils.calculateDistance(game, this, target) !== 1) {
                        game.log(`${target.name} 距离太远，无法使用【顺手牵羊】`, 'system');
                        return;
                    }
                    await target.takeCardFromPlayer(preselectedTargetCard.card, game, this, { reason: 'shunshou' });
                    game.log(`获得 ${target.name} 的【${preselectedTargetCard.card.getFullName()}】`, 'system');
                }
                // 卡牌已在上方通用代码中放入弃牌堆
                break;

            case 'taoyuan':
                // 卡牌已在上方通用代码中放入弃牌堆
                game.log(`${this.name} 使用【桃园结义】`, 'system');
                
                let taoyuanTargets = this.getCounterClockwiseTargets(this, true);
                // 使用统一的目标过滤机制
                if (game.skillManager) {
                    taoyuanTargets = game.skillManager.filterTargets(card, this, taoyuanTargets);
                }
                taoyuanTargets = taoyuanTargets.filter(p => p.hp < p.maxHp);
                
                for (const targetPlayer of taoyuanTargets) {
                    // 跳过已死亡的目标
                    if (targetPlayer.isDead) {
                        continue;
                    }

                    const isCancelled = await game.askForWuxieForTarget(this, card.name, targetPlayer);
                    if (!isCancelled) {
                        const healed = await targetPlayer.heal(1, this);
                        game.showHeal(targetPlayer, healed);
                    }
                }
                break;

            case 'wugu':
                // 卡牌已在上方通用代码中放入弃牌堆
                game.log(`${this.name} 使用【五谷丰登】`, 'system');
                await this.handleWugu(card);
                break;
                
            case 'nanman':
                // 卡牌已在上方通用代码中放入弃牌堆
                game.log(`${this.name} 使用【南蛮入侵】`, 'battle');
                await this.handleAOEResponse(card, 'sha', '杀');
                break;

            case 'wanjian':
                // 卡牌已在上方通用代码中放入弃牌堆
                game.log(`${this.name} 使用【万箭齐发】`, 'battle');
                await this.handleAOEResponse(card, 'shan', '闪');
                break;
                
            case 'lebusishu':
                if (target && !target.isDead) {
                    const existingLebusishu = target.judging.find(c => c.key === 'lebusishu');
                    if (existingLebusishu) {
                        game.log(`${target.name} 判定区已有【乐不思蜀】，无法使用`, 'system');
                        return;
                    }
                    target.judging.push(card);
                    game.log(`${this.name} 对 ${target.name} 使用【乐不思蜀】`, 'system');
                }
                break;

            case 'bingliang':
                if (target && !target.isDead) {
                    const existingBingliang = target.judging.find(c => c.key === 'bingliang');
                    if (existingBingliang) {
                        game.log(`${target.name} 判定区已有【兵粮寸断】，无法使用`, 'system');
                        return;
                    }
                    target.judging.push(card);
                    game.log(`${this.name} 对 ${target.name} 使用【兵粮寸断】`, 'system');
                }
                break;
                
            case 'shandian':
                const existingShandian = this.judging.find(c => c.key === 'shandian');
                if (existingShandian) {
                    game.log(`${this.name} 判定区已有【闪电】，无法使用`, 'system');
                    return;
                }
                this.judging.push(card);
                game.log(`${this.name} 使用【闪电】`, 'system');
                break;

            case 'huogong':
                if (target && !target.isDead) {
                    game.log(`${this.name} 对 ${target.name} 使用【火攻】`, 'battle');
                    await this.handleHuogong(target, card);
                }
                break;

            case 'tiesuo':
                if (target && !target.isDead) {
                    // 铁索连环效果：对每个目标分别询问无懈可击
                    const isCancelled = await game.askForWuxieForTarget(this, card.name, target);
                    if (isCancelled) {
                        // 该目标被无懈可击抵消，跳过此目标
                        // 卡牌已在上方通用代码中放入弃牌堆
                    } else {
                        // 播放卡牌从使用者飞向目标的动画
                        await game.animateCardTransfer(card, this, target);

                        // 该目标生效
                        const wasChained = target.chained;
                        target.chained = !target.chained;
                        
                        if (wasChained) {
                            game.log(`${this.name} 使用【铁索连环】重置了 ${target.name} 的武将牌`, 'system');
                        } else {
                            game.log(`${this.name} 使用【铁索连环】横置了 ${target.name} 的武将牌`, 'system');
                        }
                        
                        // 更新UI显示连环状态
                        const targetElement = game.getPlayerElement(target);
                        if (targetElement) {
                            const chainIndicator = targetElement.querySelector('.chain-indicator');
                            if (chainIndicator) {
                                chainIndicator.style.display = target.chained ? 'block' : 'none';
                            }
                        }
                        
                        // 播放连环动画
                        if (wasChained) {
                            await game.playChainUnbindAnimation(target);
                        } else {
                            await game.playChainBindAnimation(target);
                            
                            // 法恩只在横置时触发，重置时不触发
                            for (const p of game.players) {
                                if (!p.isDead && game.skillManager.getPlayerSkill(p, 'faen')) {
                                    await game.skillManager.executeFaen(game, p, target);
                                }
                            }
                        }
                    }
                    // 卡牌已在上方通用代码中放入弃牌堆
                }
                break;

            case 'juedou':
                if (target && !target.isDead) {
                    // 卡牌已在上方通用代码中放入弃牌堆
                    game.log(`${this.name} 对 ${target.name} 发起【决斗】`, 'battle');
                    await this.handleJuedou(target, card);
                }
                break;

            case 'sha':
                if (target && !target.isDead) {
                    if (!this.canUseSha()) {
                        const reason = this.getCannotUseShaReason();
                        game.log(`${this.name} ${reason || '本回合已经使用过【杀】了'}`, 'system');
                        return;
                    }

                    this.shaCount++;
                    game.log(`${this.name} 对 ${target.name} 使用【杀】`, 'battle');
                    await this.handleShaResponse(target, card);
                }
                break;

            case 'huosha':
                if (target && !target.isDead) {
                    if (!this.canUseSha()) {
                        const reason = this.getCannotUseShaReason();
                        game.log(`${this.name} ${reason || '本回合已经使用过【杀】了'}`, 'system');
                        return;
                    }

                    this.shaCount++;
                    game.log(`${this.name} 对 ${target.name} 使用【火杀】`, 'battle');
                    await this.handleShaResponse(target, card);
                }
                break;

            case 'leisha':
                if (target && !target.isDead) {
                    if (!this.canUseSha()) {
                        const reason = this.getCannotUseShaReason();
                        game.log(`${this.name} ${reason || '本回合已经使用过【杀】了'}`, 'system');
                        return;
                    }

                    this.shaCount++;
                    game.log(`${this.name} 对 ${target.name} 使用【雷杀】`, 'battle');
                    await this.handleShaResponse(target, card);
                }
                break;

            case 'bing_sha':
                if (target && !target.isDead) {
                    if (!this.canUseSha()) {
                        const reason = this.getCannotUseShaReason();
                        game.log(`${this.name} ${reason || '本回合已经使用过【杀】了'}`, 'system');
                        return;
                    }

                    this.shaCount++;
                    game.log(`${this.name} 对 ${target.name} 使用【冰杀】`, 'battle');
                    await this.handleShaResponse(target, card);
                }
                break;

            default:
                if (card.type === CARD_TYPES.EQUIP) {
                    await this.equipFromHand(card, game);
                    game.log(`${this.name} 装备了【${card.getFullName()}】`, 'system');
                }
        }
        
        game.updateUI();
    }
    
    // 处理铁索连环多目标使用
    async useTiesuoWithTargets(card, targets, game) {
        // 播放锦囊牌音效
        soundManager.playTrick();
        soundManager.playCardVoice('tiesuo');
        
        game.log(`${this.name} 使用【铁索连环】，对 ${targets.map(p => p.name).join('、')} 使用`, 'system');

        // 统计使用卡牌
        this.stats.cardsUsed++;
        this.cardsUsedThisTurn = (this.cardsUsedThisTurn || 0) + 1;
        if (!this.usedCardTypesThisTurn) this.usedCardTypesThisTurn = [];
        if (!this.usedCardTypesThisTurn.includes(card.type)) {
            this.usedCardTypesThisTurn.push(card.type);
        }

        // 失去手牌（进入弃牌堆动画延后到与卡牌使用动画并行播放）
        await this.useCardFromHand(card, game, { reason: 'use', animateDiscard: false });
        
        // 触发集智技能（黄月英使用锦囊牌时摸一张牌）
        const jizhi = this.skills.find(s => s.name === '集智');
        if (jizhi) {
            game.log(`${this.name} 发动【集智】，摸一张牌`, 'skill');
            game.showSkillEffect(this, '集智');
            this.draw(game.deck, 1, game);
            game.log(`${this.name} 摸了一张牌`, 'system');
            game.updateUI();
        }

        // 播放铁索连环动画
        // 单目标时：不播放飞行动画，直接执行效果（与人类玩家一致）
        // 多目标时：播放卡牌飞向所有目标的动画（带箭头线）
        console.log(`[AI铁索连环] useTiesuoWithTargets - 处理 ${targets.length} 个目标: ${targets.map(p => p.name).join(', ')}`);
        const playerElement = game.getPlayerElement(this);
        if (playerElement && targets.length > 0) {
            if (targets.length === 1) {
                // 单目标：使用统一的卡牌效果动画（不再用"弃置卡牌"动画冒充使用）
                console.log(`[AI铁索连环] useTiesuoWithTargets - 单目标模式`);
                await game.showCardEffect(this, card, { targets: [targets[0]] });
                await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 300);
            } else {
                // 多目标：只播放"使用"飞行动画（带箭头线），不再叠加弃牌堆动画
                console.log(`[AI铁索连环] useTiesuoWithTargets - 多目标模式，播放动画`);
                await game.animateCardFly(card, playerElement, null, 1000, targets, this);
                game.clearTargetLines();
            }
        }
        
        // 依次处理每个目标（询问无懈可击、执行效果）
        for (const target of targets) {
            // 跳过已死亡的目标
            if (target.isDead) {
                continue;
            }

            // 询问无懈可击
            const isCancelled = await game.askForWuxieForTarget(this, card.name, target);
            if (isCancelled) {
                game.log(`${target.name} 被【无懈可击】，免受【铁索连环】效果`, 'skill');
                continue;
            }

            // 执行铁索连环效果
            const wasChained = target.chained;
            target.chained = !target.chained;
            
            if (wasChained) {
                game.log(`${this.name} 使用【铁索连环】重置了 ${target.name} 的武将牌`, 'system');
            } else {
                game.log(`${this.name} 使用【铁索连环】横置了 ${target.name} 的武将牌`, 'system');
            }
            
            // 更新UI显示连环状态
            const targetElement = game.getPlayerElement(target);
            if (targetElement) {
                const chainIndicator = targetElement.querySelector('.chain-indicator');
                if (chainIndicator) {
                    chainIndicator.style.display = target.chained ? 'block' : 'none';
                }
            }
            
            // 播放连环动画
            if (wasChained) {
                await game.playChainUnbindAnimation(target);
            } else {
                await game.playChainBindAnimation(target);
                
                // 法恩只在横置时触发，重置时不触发
                if (game.skillManager) {
                    for (const p of game.players) {
                        if (!p.isDead && game.skillManager.getPlayerSkill(p, 'faen')) {
                            await game.skillManager.executeFaen(game, p, target);
                        }
                    }
                }
            }
        }
        
        game.updateUI();
    }
    
    async handleShaResponse(target, shaCard) {
        const shaElement = shaCard.data && shaCard.data.element ? shaCard.data.element : null;
        const isFireSha = shaElement === 'fire';

        const liuli = target.skills.find(s => s.name === '流离');
        const liuliHandCards = target.hand;
        const liuliEquipCards = Object.values(target.equips).filter(e => e !== null);
        const liuliAllCards = [...liuliHandCards, ...liuliEquipCards];
        if (liuli && liuliAllCards.length > 0) {
            const attackRange = target.getAttackRange();
            const validTargets = game.players.filter(p => 
                p !== target && 
                p !== this && 
                !p.isDead &&
                Utils.calculateDistance(game, target, p) <= attackRange
            );

            if (validTargets.length > 0) {
                let useLiuli = false;
                if (!target.isAI) {
                    useLiuli = await game.askForYesNo('流离', `是否发动【流离】，弃置一张牌将此【杀】转移给其他角色？`);
                } else {
                    useLiuli = liuliAllCards.length >= 2 && target.hp <= 2 && Math.random() > 0.3;
                }

                if (useLiuli) {
                    let discardCard;
                    if (!target.isAI) {
                        const result = await game.askForHandSelect({
                            title: '流离',
                            includeEquips: true
                        });
                        if (!result.confirmed || !result.card) {
                            useLiuli = false;
                        } else {
                            discardCard = result.card;
                        }
                    } else {
                        discardCard = liuliAllCards[Utils.randomInt(0, liuliAllCards.length - 1)];
                    }

                    if (useLiuli && discardCard) {
                        let newTarget = null;
                        if (!target.isAI) {
                            newTarget = await new Promise((resolve) => {
                                game.showTip('请选择流离的目标（点击空白处取消）');
                                game.showSkillTargets(validTargets, (selectedTarget) => {
                                    resolve(selectedTarget);
                                }, {
                                    // 底部取消按钮也必须能结束等待，否则该【杀】响应会永久挂起
                                    onCancel: () => resolve(null)
                                });

                                // 委托给 SkillAnimationManager.playCancelButtonAnimation（阶段 13 迁移）
                                game.skillAnimationManager.playCancelButtonAnimation(() => {
                                    game.clearTargetSelection();
                                    resolve(null);
                                }, {
                                    buttonId: 'liuli-cancel-btn',
                                    center: true,
                                    zIndex: 2000,
                                    gradient: true,
                                    textColor: '#ffd700',
                                    gameRefKey: 'liuliCancelBtn'
                                });
                            });

                            if (game.liuliCancelBtn && game.liuliCancelBtn.parentNode) {
                                game.liuliCancelBtn.parentNode.removeChild(game.liuliCancelBtn);
                                game.liuliCancelBtn = null;
                            }
                        } else {
                            newTarget = validTargets.sort((a, b) => a.hp - b.hp)[0];
                        }

                        if (newTarget) {
                            await target.discardCard(discardCard, game, { reason: 'liuli' });

                            game.log(`${target.name} 发动【流离】，弃置【${discardCard.getFullName()}】，将【杀】转移给 ${newTarget.name}`, 'skill');
                            game.showSkillEffect(target, '流离');

                            await this.handleShaResponse(newTarget, shaCard);
                            return;
                        } else {
                            game.showTip('取消了流离');
                        }
                    }
                }
            }
        }

        if (this.equips.weapon && this.equips.weapon.key === 'cixiong' && this.gender !== target.gender) {
            game.log('【雌雄双股剑】效果触发！', 'skill');
            game.showSkillEffect(this, '雌雄双股剑', { targets: [target], equipKey: '雌雄双股剑' });

            let choice = null;
            if (!target.isAI) {
                const chooseDiscard = await game.askForYesNo(
                    '雌雄双股剑',
                    `${this.name} 对你发动【雌雄双股剑】，请选择一项：`,
                    '弃置一张手牌',
                    '让对方摸一张牌'
                );
                choice = chooseDiscard ? 'discard' : 'draw';
            } else {
                choice = (target.hand || []).length > 0 ? 'discard' : 'draw';
            }

            if (choice === 'discard') {
                const targetHand = target.hand || [];
                if (targetHand.length > 0) {
                    let toDiscard = null;
                    if (!target.isAI) {
                        const result = await game.askForCardSelect(
                            '雌雄双股剑',
                            '请选择一张手牌弃置',
                            targetHand
                        );
                        if (result.confirmed && result.card) {
                            toDiscard = result.card;
                        }
                    } else {
                        toDiscard = targetHand[Utils.randomInt(0, targetHand.length - 1)];
                    }

                    if (toDiscard) {
                        await target.discardCard(toDiscard, game, { reason: 'cixiong' });
                        game.log(`${target.name} 选择弃置【${toDiscard.getFullName()}】`, 'system');
                    }
                }
            } else if (choice === 'draw') {
                await this.drawCards(1);
                game.log(`${target.name} 选择让${this.name}摸一张牌`, 'system');
            }
        }

        const tieqi = this.skills.find(s => s.name === '铁骑');
        let tieqiActive = false;
        if (tieqi) {
            let useTieqi = false;
            if (!this.isAI) {
                useTieqi = await game.askForYesNo(
                    '铁骑',
                    `是否发动【铁骑】进行判定？若判定为红色，${target.name} 不能使用【闪】响应此【杀】`
                );
            } else {
                useTieqi = Math.random() > 0.5;
            }

            if (useTieqi) {
                game.log(`${this.name} 发动【铁骑】`, 'skill');
                game.showSkillEffect(this, '铁骑', { targets: [target] });

                const judgeCard = await game.judge(this, null, null, '铁骑');
                await Utils.delay((typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500);

                if ((typeof judgeCard.isRed === 'function' ? judgeCard.isRed() : judgeCard.suit?.color === 'red')) {
                    game.log(`【铁骑】判定结果为红色，${target.name} 不能使用【闪】！`, 'skill');
                    tieqiActive = true;
                } else {
                    game.log(`【铁骑】判定结果为黑色，效果未触发`, 'system');
                }

                await game.deck.discard(judgeCard, { type: 'player', player: this, from: 'judging' }, 'judge');
            }
        }

        // 无双：统一走 canUsePassiveSkill（已内嵌 ensureSkillRevealed + askRevealForSkill 亮将流程）
        // 此前硬编码了"副将暗将才询问亮将"的特定逻辑，既绕过了统一入口，
        // 又导致主将无双暗将时锁定技虽放行但武将没亮（Fix 1b，2026-08-01）
        if (await this.canUsePassiveSkill('无双', game)) {
            game.log(`${this.name} 的【无双】触发，需要两张【闪】才能抵消`, 'skill');
            game.showSkillEffect(this, '无双', { targets: [target] });
            await this.handleWushuangSha(target, shaCard);
            return;
        }

        const hasQinggang = this.equips.weapon && this.equips.weapon.key === 'qinggang';
        const ignoreArmor = hasQinggang || (this.isTianyiActive() && this.isTianyiWon());

        if (!ignoreArmor) {
            if (target.equips.armor && target.equips.armor.key === 'renwang' && (typeof shaCard.isBlack === 'function' ? shaCard.isBlack() : shaCard.suit?.color === 'black')) {
                game.log(`${target.name} 的【仁王盾】使黑色【杀】无效`, 'skill');
                game.showSkillEffect(target, '仁王盾', { equipKey: '仁王盾' });
                return;
            }

            if (target.equips.armor && target.equips.armor.key === 'tengjia' && !shaElement) {
                game.log(`${target.name} 的【藤甲】使普通【杀】无效`, 'skill');
                game.showSkillEffect(target, '藤甲', { equipKey: '藤甲' });
                return;
            }
        }

        if (!ignoreArmor && target.equips.armor && target.equips.armor.key === 'bagua') {
            let useBagua = false;
            if (target.isAI) {
                useBagua = true;
            } else {
                useBagua = await game.askForYesNo('八卦阵', '是否发动【八卦阵】进行判定？若判定为红色则视为打出【闪】。');
            }

            if (useBagua) {
                game.log('【八卦阵】效果触发，进行判定！', 'skill');
                game.showSkillEffect(target, '八卦阵', { equipKey: '八卦阵' });

                const judgeCard = await game.judge(target, null, null, '八卦阵');

                if ((typeof judgeCard.isRed === 'function' ? judgeCard.isRed() : judgeCard.suit?.color === 'red')) {
                    game.log('判定结果为红色，视为打出【闪】！', 'system');
                    await game.deck.discard(judgeCard, { type: 'player', player: target, from: 'judging' }, 'judge');

                    await game.triggerAfterUseShan(target, judgeCard);

                    if (this.equips.weapon && this.equips.weapon.key === 'qinglong') {
                        game.log('【青龙偃月刀】效果触发，可继续出杀！', 'skill');
                        game.showSkillEffect(this, '青龙偃月刀', { targets: [target], equipKey: '青龙偃月刀' });

                        const availableShaCards = this.hand.filter(card => SHA_KEYS.includes(card.key));
                        if (availableShaCards.length > 0) {
                            if (!this.isAI) {
                                const result = await game.askForContinueSha(this, target);
                                if (result) {
                                    this.shaCount--;

                                    const selectedSha = await game.askForHandSelect({
                                        title: '青龙偃月刀',
                                        minCount: 1,
                                        maxCount: 1,
                                        cardFilter: (c) => availableShaCards.includes(c)
                                    });

                                    if (selectedSha.confirmed && selectedSha.card) {
                                        await this.useCard(selectedSha.card, target);
                                    }
                                }
                            } else {
                                const anotherSha = this.hand.find(card => SHA_KEYS.includes(card.key));
                                if (anotherSha && Math.random() > 0.3) {
                                    game.log(`${this.name} 发动【青龙偃月刀】继续使用【杀】`, 'skill');
                                    this.shaCount--;
                                    await this.useCard(anotherSha, target);
                                }
                            }
                        }
                    }

                    return;
                }
                game.log('判定结果为黑色，需要打出【闪】！', 'system');
                await game.deck.discard(judgeCard, { type: 'player', player: target, from: 'judging' }, 'judge');
            }
        }
        
        let response;
        let dodged = false;

        if (tieqiActive) {
            game.log(`${target.name} 因【铁骑】效果无法使用【闪】`, 'skill');
            response = { confirmed: false, noCard: true };
        } else {
            const customMessage = `${this.name} 对你使用【杀】，是否打出【闪】？`;
            // 传入skipBagua=true，因为八卦阵已经在这个函数中处理过了
            const hasBagua = target.equips.armor && target.equips.armor.key === 'bagua';
            response = await game.askForResponse(target, 'shan', '杀', this, shaCard, customMessage, 0, false, hasBagua);
        }

        if (response.confirmed && response.card) {
            let usedConversion = false;
            let conversionSkillName = '';

            // 通过 _convertedBy 标记判断转换牌，不硬编码技能 ID
            if (response.card._convertedBy) {
                usedConversion = true;
                conversionSkillName = (typeof SKILL_DATABASE !== 'undefined' && SKILL_DATABASE[response.card._convertedBy]?.name) || response.card._convertedBy;
                game.log(`${target.name} 发动【${conversionSkillName}】`, 'skill');
                game.showSkillEffect(target, conversionSkillName);
            }
            
            await game.animateResponseCard(response.card, target);
            if (typeof soundManager !== 'undefined') {
                soundManager.playShan();
                soundManager.playCardVoice('shan');
            }
            await target.playCardFromHand(response.card, game, { reason: 'play', animateDiscard: false });
            
            await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 500);
            
            if (usedConversion) {
                game.log(`${target.name} 用【杀】当【闪】使用，抵消了【杀】`, 'system');
            } else {
                game.log(`${target.name} 打出【闪】抵消了【杀】`, 'system');
            }
            
            dodged = true;

            await game.triggerAfterUseShan(target, response.card);
            
            // 触发【猛进】技能（杀被闪抵消时）
            if (game.skillManager && game.skillManager.getPlayerSkill(this, 'mengjin')) {
                const mengjinResult = game.skillManager.handleMengjin({ player: this, target, game });
                if (mengjinResult && mengjinResult.canTrigger) {
                    if (!this.isAI) {
                        const useMengjin = await game.askForYesNo('猛进', `${target.name}使用【闪】抵消了你的【杀】，是否发动【猛进】弃置其一张牌？`);
                        if (useMengjin) {
                            await game.skillManager.executeMengjin(game, this, target);
                        }
                    } else {
                        // AI自动发动
                        await game.skillManager.executeMengjin(game, this, target);
                    }
                }
            }
            
            if (dodged && this.equips.weapon && this.equips.weapon.key === 'guanshi') {
                game.log('【贯石斧】效果触发，可弃两张牌强制命中！', 'skill');
                game.showSkillEffect(this, '贯石斧', { targets: [target], equipKey: '贯石斧' });
                
                if (this.hand.length >= 2) {
                    let useGuanshi = false;
                    if (!this.isAI) {
                        const result = await game.askForHandSelect({
                            title: '贯石斧',
                            minCount: 2,
                            maxCount: 2
                        });
                        if (result.confirmed && result.cards.length === 2) {
                            useGuanshi = true;
                            for (const c of result.cards) await this.discardCard(c, game, { reason: 'guanshi' });
                        }
                    } else {
                        useGuanshi = true;
                        const toDiscard = this.hand.slice(0, 2);
                        for (const c of toDiscard) await this.discardCard(c, game, { reason: 'guanshi' });
                    }
                    
                    if (useGuanshi) {
                        game.log(`${this.name} 发动【贯石斧】强制命中！`, 'skill');
                        const guanshiElement = shaCard.data && shaCard.data.element ? getElementName(shaCard.data.element) + '属性' : '';
                        game.log(`${target.name} 受到1点${guanshiElement ? guanshiElement + '伤害' : '伤害'}`, 'battle');
                        const damage = await target.takeDamage(1, this, shaCard, shaCard.data && shaCard.data.element || null);
                        game.updateUI();
                        dodged = false;
                    }
                }
            }
        } else {
            if (response.noCard) {
                game.log(`${target.name} 没有【闪】`, 'system');
            } else if (response.timeout) {
                game.log(`${target.name} 响应超时`, 'system');
            } else {
                game.log(`${target.name} 选择不出【闪】`, 'system');
            }

            let damageAmount = 1;
            let damageElement = null;
            if (shaCard.data && shaCard.data.element) {
                damageElement = shaCard.data.element;
            }

            if (this.jiuActive) {
                damageAmount += 1;
                game.log('【酒】效果触发，伤害+1！', 'skill');
                this.jiuActive = false;
            }

            if (this.luoyiActive) {
                damageAmount += 1;
                game.log('【裸衣】效果触发，伤害+1！', 'skill');
            }

            if (this.equips.weapon && this.equips.weapon.key === 'gudingdao' && target.hand.length === 0) {
                damageAmount += 1;
                game.log('【古锭刀】效果触发，目标无手牌，伤害+1！', 'skill');
                game.showSkillEffect(this, '古锭刀', { targets: [target], equipKey: '古锭刀' });
            }

            const hasHanbing = this.equips.weapon && this.equips.weapon.key === 'hanbing';
            if (hasHanbing && damageAmount > 0) {
                game.log('【寒冰剑】效果触发！', 'skill');
                game.showSkillEffect(this, '寒冰剑', { targets: [target], equipKey: '寒冰剑' });
                
                let useHanbing = false;
                const totalCards = target.hand.length + Object.values(target.equips).filter(e => e).length;
                
                if (totalCards > 0) {
                    if (!this.isAI) {
                        const result = await game.askForYesNo(
                            '寒冰剑',
                            '是否使用【寒冰剑】效果，改为弃置目标2张牌而非造成伤害？'
                        );
                        useHanbing = result;
                    } else {
                        useHanbing = true;
                    }
                }
                
                if (useHanbing) {
                    game.log(`${this.name} 发动【寒冰剑】效果！`, 'skill');
                    const discardable = [];
                    target.hand.forEach(c => discardable.push({ card: c, type: 'hand' }));
                    Object.entries(target.equips).forEach(([slot, equip]) => {
                        if (equip) discardable.push({ card: equip, type: 'equip', slot: slot });
                    });
                    
                    const toDiscard = [];
                    for (let i = 0; i < Math.min(2, discardable.length); i++) {
                        if (!this.isAI && discardable.length > 1) {
                            const result = await game.askForCardSelect(
                                '寒冰剑',
                                `请选择要弃置的第${i + 1}张牌`,
                                discardable.filter(d => !toDiscard.includes(d)).map(d => d.card),
                                discardable.filter(d => d.type === 'hand' && !toDiscard.includes(d)).map(d => d.card)
                            );
                            if (result.confirmed && result.card) {
                                const selected = discardable.find(d => d.card === result.card);
                                if (selected) toDiscard.push(selected);
                            } else {
                                const remaining = discardable.filter(d => !toDiscard.includes(d));
                                if (remaining.length > 0) toDiscard.push(remaining[0]);
                            }
                        } else {
                            const remaining = discardable.filter(d => !toDiscard.includes(d));
                            if (remaining.length > 0) toDiscard.push(remaining[Utils.randomInt(0, remaining.length - 1)]);
                        }
                    }
                    
                    for (const d of toDiscard) {
                        if (d.type === 'hand') {
                            const hadOneCard = target.hand.length === 1;
                            target.loseHand(d.card);
                            await game.deck.discard(d.card, { type: 'player', player: target, from: d.type });
                            game.log(`${this.name} 弃置了 ${target.name} 的【${d.card.getFullName()}】`, 'system');
                            if (hadOneCard) {
                                await target.checkAndTriggerLianying(game);
                            }
                        } else if (d.type === 'equip') {
                            target.equips[d.slot] = null;
                            await game.deck.discard(d.card, { type: 'player', player: target, from: d.type });
                            game.log(`${this.name} 弃置了 ${target.name} 的【${d.card.getFullName()}】`, 'system');
                        }
                    }
                    game.updateUI();
                } else {
                    game.log(`${target.name} 受到${damageAmount}点${damageElement ? getElementName(damageElement) + '属性' : ''}伤害`, 'battle');
                    const damage = await target.takeDamage(damageAmount, this, shaCard, damageElement);
                    game.updateUI();
                }
            } else {
                game.log(`${target.name} 受到${damageAmount}点${damageElement ? getElementName(damageElement) + '属性' : ''}伤害`, 'battle');
                const damage = await target.takeDamage(damageAmount, this, shaCard, damageElement);
                game.updateUI();
            }
            
            if (this.equips.weapon && this.equips.weapon.key === 'qilin') {
                if (target.equips.horseMinus || target.equips.horsePlus) {
                    game.log('【麒麟弓】效果触发！', 'skill');
                    game.showSkillEffect(this, '麒麟弓', { targets: [target], equipKey: '麒麟弓' });
                    
                    let horseToDiscard = null;
                    if (!this.isAI) {
                        const horses = [];
                        if (target.equips.horseMinus) horses.push(target.equips.horseMinus);
                        if (target.equips.horsePlus) horses.push(target.equips.horsePlus);
                        
                        const result = await game.askForCardSelect(
                            '麒麟弓',
                            '请选择要弃置的坐骑',
                            horses,
                            []
                        );
                        if (result.confirmed && result.card) {
                            horseToDiscard = result.card;
                        } else {
                            horseToDiscard = horses[0];
                        }
                    } else {
                        if (target.equips.horseMinus) {
                            horseToDiscard = target.equips.horseMinus;
                        } else {
                            horseToDiscard = target.equips.horsePlus;
                        }
                    }
                    
                    if (horseToDiscard) {
                        await target.discardCard(horseToDiscard, game, { reason: 'qinglong' });
                        game.log(`${this.name} 弃置了 ${target.name} 的【${horseToDiscard.getFullName()}】`, 'system');
                    }
                }
            }
        }
        
        if (response.confirmed && response.card) {
            game.updateUI();
        }
        
        if (dodged && this.equips.weapon && this.equips.weapon.key === 'qinglong') {
            game.log('【青龙偃月刀】效果触发，可继续出杀！', 'skill');
            game.showSkillEffect(this, '青龙偃月刀', { targets: [target], equipKey: '青龙偃月刀' });

            // 通过共用接口获取所有可用杀牌（含转换牌：武圣红牌/龙胆闪等）
            // 与 sha 响应分支、决斗等场景使用完全一致的统一架构，避免硬编码技能 ID
            const availableShaCards = this._collectAvailableShaCards();
            if (availableShaCards.length > 0) {
                if (!this.isAI) {
                    const result = await game.askForContinueSha(this, target);
                    if (result) {
                        this.shaCount--;

                        const selectedSha = await game.askForHandSelect({
                            title: '青龙偃月刀',
                            minCount: 1,
                            maxCount: 1,
                            cardFilter: (c) => availableShaCards.includes(c)
                        });

                        if (selectedSha.confirmed && selectedSha.card) {
                            await this.useCard(selectedSha.card, target);
                        }
                    }
                } else {
                    const anotherSha = availableShaCards[0];
                    if (anotherSha && Math.random() > 0.3) {
                        game.log(`${this.name} 发动【青龙偃月刀】继续使用【杀】`, 'skill');
                        this.shaCount--;
                        await this.useCard(anotherSha, target);
                    }
                }
            }
        }
    }
    
    async handleWushuangSha(target, shaCard) {
        const shaElement = shaCard.data && shaCard.data.element ? shaCard.data.element : null;
        const isFireSha = shaElement === 'fire';
        
        const hasQinggang = this.equips.weapon && this.equips.weapon.key === 'qinggang';
        
        let dodgeCount = 0;
        
        for (let i = 1; i <= 2; i++) {
            if (!hasQinggang && target.equips.armor && target.equips.armor.key === 'bagua') {
                game.log(`【八卦阵】第${i}次判定触发！`, 'skill');
                game.showSkillEffect(target, '八卦阵', { equipKey: '八卦阵' });

                const judgeCard = await game.judge(target, null, null, `八卦阵(第${i}次)`);
                
                let resultMsg = '';
                if ((typeof judgeCard.isRed === 'function' ? judgeCard.isRed() : judgeCard.suit?.color === 'red')) {
                    resultMsg = '红色！视为打出【闪】';
                    game.log(`第${i}次判定结果为红色，视为打出【闪】！`, 'system');
                    await game.deck.discard(judgeCard, { type: 'player', player: target, from: 'judging' }, 'judge');
                    
                    const judgeResult = document.getElementById('judge-result');
                    judgeResult.textContent = `【八卦阵】第${i}次${resultMsg}`;
                    await Utils.delay(1000);
                    
                    await game.triggerAfterUseShan(target, judgeCard);
                    
                    dodgeCount++;
                    continue;
                }
                resultMsg = '黑色！需要打出【闪】';
                game.log(`第${i}次判定结果为黑色，需要打出【闪】！`, 'system');
                await game.deck.discard(judgeCard, { type: 'player', player: target, from: 'judging' }, 'judge');
                
                const judgeResult = document.getElementById('judge-result');
                judgeResult.textContent = `【八卦阵】第${i}次${resultMsg}`;
                await Utils.delay(1000);
            }
            
            const customMessage = `${this.name} 对你使用【杀】（无双第${i}张），是否打出【闪】？`;
            // 传入skipBagua=true，因为八卦阵已经在这个函数中处理过了
            const hasBagua = target.equips.armor && target.equips.armor.key === 'bagua';
            const response = await game.askForResponse(target, 'shan', `无双-杀(${i})`, this, shaCard, customMessage, 0, false, hasBagua);
            
            if (response.confirmed && response.card) {
                let usedConversion = false;
                let conversionSkillName = '';

                // 通过 _convertedBy 标记判断转换牌，不硬编码技能 ID
                if (response.card._convertedBy) {
                    usedConversion = true;
                    conversionSkillName = (typeof SKILL_DATABASE !== 'undefined' && SKILL_DATABASE[response.card._convertedBy]?.name) || response.card._convertedBy;
                    game.log(`${target.name} 发动【${conversionSkillName}】`, 'skill');
                    game.showSkillEffect(target, conversionSkillName);
                }

                await game.animateResponseCard(response.card, target);
                if (typeof soundManager !== 'undefined') {
                    soundManager.playShan();
                    soundManager.playCardVoice('shan');
                }
                await target.playCardFromHand(response.card, game, { reason: 'play', animateDiscard: false });

                // 触发 afterUseShan：闪牌或杀当闪（龙胆等转换）
                if (response.card.key === 'shan' || response.card._convertedBy) {
                    await game.triggerAfterUseShan(target, response.card);
                }
                
                if (usedConversion) {
                    game.log(`${target.name} 用【杀】当【闪】使用，打出第${i}张【闪】`, 'system');
                } else {
                    game.log(`${target.name} 打出第${i}张【闪】`, 'system');
                }
                
                dodgeCount++;
            } else {
                if (response.noCard) {
                    game.log(`${target.name} 没有第${i}张【闪】`, 'system');
                } else if (response.timeout) {
                    game.log(`${target.name} 第${i}次响应超时`, 'system');
                } else {
                    game.log(`${target.name} 选择不出第${i}张【闪】`, 'system');
                }
            }
            
            game.updateUI();
        }
        
        if (dodgeCount >= 2) {
            game.log(`${target.name} 打出两张【闪】抵消了【无双】`, 'system');
        } else {
            if (dodgeCount === 1) {
                game.log(`${target.name} 只打出一张【闪】，无法抵消【无双】`, 'system');
            } else {
                game.log(`${target.name} 没有打出【闪】`, 'system');
            }

            let damageAmount = 1;
            let damageElement = null;
            if (shaCard.data && shaCard.data.element) {
                damageElement = shaCard.data.element;
            }

            // 酒效果加成
            if (this.jiuActive) {
                damageAmount += 1;
                game.log('【酒】效果触发，伤害+1！', 'skill');
                this.jiuActive = false;
            }

            // 裸衣效果加成
            if (this.luoyiActive) {
                damageAmount += 1;
                game.log('【裸衣】效果触发，伤害+1！', 'skill');
            }

            const hasHanbing = this.equips.weapon && this.equips.weapon.key === 'hanbing';
            if (hasHanbing && damageAmount > 0) {
                game.log('【寒冰剑】效果触发！', 'skill');
                game.showSkillEffect(this, '寒冰剑', { equipKey: '寒冰剑' });
                
                let useHanbing = false;
                const totalCards = target.hand.length + Object.values(target.equips).filter(e => e).length;
                
                if (totalCards > 0) {
                    if (!this.isAI) {
                        const result = await game.askForYesNo(
                            '寒冰剑',
                            '是否使用【寒冰剑】效果，改为弃置目标2张牌而非造成伤害？'
                        );
                        useHanbing = result;
                    } else {
                        useHanbing = true;
                    }
                }
                
                if (useHanbing) {
                    game.log(`${this.name} 发动【寒冰剑】效果！`, 'skill');
                    const discardable = [];
                    target.hand.forEach(c => discardable.push({ card: c, type: 'hand' }));
                    Object.entries(target.equips).forEach(([slot, equip]) => {
                        if (equip) discardable.push({ card: equip, type: 'equip', slot: slot });
                    });
                    
                    const toDiscard = [];
                    for (let i = 0; i < Math.min(2, discardable.length); i++) {
                        const remaining = discardable.filter(d => !toDiscard.includes(d));
                        if (remaining.length > 0) toDiscard.push(remaining[Utils.randomInt(0, remaining.length - 1)]);
                    }
                    
                    for (const d of toDiscard) {
                        if (d.type === 'hand') {
                            target.loseHand(d.card);
                        } else if (d.type === 'equip') {
                            target.equips[d.slot] = null;
                        }
                        await game.deck.discard(d.card, { type: 'player', player: target, from: d.type });
                        game.log(`${this.name} 弃置了 ${target.name} 的【${d.card.getFullName()}】`, 'system');
                    }
                    game.updateUI();
                } else {
                    game.log(`${target.name} 受到【无双】的${damageAmount}点${damageElement ? getElementName(damageElement) + '属性' : ''}伤害`, 'battle');
                    const damage = await target.takeDamage(damageAmount, this, shaCard, damageElement);
                    game.updateUI();
                }
            } else {
                game.log(`${target.name} 受到【无双】的${damageAmount}点${damageElement ? getElementName(damageElement) + '属性' : ''}伤害`, 'battle');
                const damage = await target.takeDamage(damageAmount, this, shaCard, damageElement);
                game.updateUI();
            }
        }
    }
    
    async handleJuedou(target, juedouCard) {
        const targetWushuang = target.skills.find(s => s.name === '无双');
        // attackerWushuang 在此处定义但实际在下方 while 循环里每次重新查找，
        // 这里保留仅用于决斗开场日志（若 target 有双将就预查一次）
        
        // 目标无双：统一走 canUsePassiveSkill（已内嵌 ensureSkillRevealed + askRevealForSkill）
        // 此前硬编码了"副将暗将才询问亮将 + revealSecondaryHero 非通用 API"的特定逻辑，
        // 主将无双暗将时锁定技虽放行但武将没亮（Fix 1c，2026-08-01）
        let targetCanUseWushuang = false;
        if (targetWushuang) {
            targetCanUseWushuang = await target.canUsePassiveSkill('无双', game);
            if (targetCanUseWushuang) {
                game.log(`${target.name} 的【无双】触发，决斗时需要两张【杀】才能响应`, 'skill');
            }
        }
        
        let currentResponder = target;
        let currentAttacker = this;
        
        game.log(`【决斗】开始！${target.name} 需要先出【杀】`, 'battle');
        
        while (true) {
            let attackerWushuang = currentAttacker.skills.find(s => s.name === '无双');
            let needTwoSha = false;
            
            if (attackerWushuang) {
                // 统一走 canUsePassiveSkill（内嵌 ensureSkillRevealed + askRevealForSkill）
                // 此前直接用 canUseSkill，锁定技放行但武将没亮（Fix 1c-循环，2026-08-01）
                needTwoSha = await currentAttacker.canUsePassiveSkill('无双', game);
                
                if (needTwoSha) {
                    game.log(`${currentAttacker.name} 的【无双】触发，${currentResponder.name} 需要两张【杀】才能响应`, 'skill');
                }
            }
            
            const hasZhangba = currentResponder.equips.weapon && currentResponder.equips.weapon.key === 'zhangba';
            const canUseZhangba = hasZhangba && currentResponder.hand.length >= 2;

            let availableShaCards = currentResponder.hand.filter(c => SHA_KEYS.includes(c.key));
            let sha1 = availableShaCards.length > 0 ? availableShaCards[0] : null;
            let sha2 = needTwoSha && availableShaCards.length >= 2 ? availableShaCards[1] : null;
            let usedZhangba = false;

            // 通过统一接口收集所有可用杀牌（含转换牌：武圣红牌/龙胆闪等）
            let allAvailableCards = currentResponder._collectAvailableCards('sha');
            
            if (!currentResponder.isAI && allAvailableCards.length > 0) {
                const result = await game.askForHandSelect({
                    title: '决斗',
                    minCount: 1,
                    maxCount: 1,
                    cardFilter: (c) => allAvailableCards.includes(c)
                });

                if (result.confirmed && result.card) {
                    const selectedCard = result.card;

                    if (SHA_KEYS.includes(selectedCard.key)) {
                        await currentResponder.loseHandAndTrigger(selectedCard, game);
                        await game.deck.discard(selectedCard, { type: 'player', player: currentResponder, from: 'hand' }, 'use');
                        game.log(`${currentResponder.name} 打出【${selectedCard.getFullName()}】`, 'system');
                        await game.animateCardFly(selectedCard, game.getPlayerElement(currentResponder), null, 800, [], currentResponder);
                        sha1 = selectedCard;
                    } else if (selectedCard._convertedBy) {
                        // 转换牌（武圣/龙胆等）— 通过 _convertedBy 标记数据驱动，不硬编码技能 ID
                        const skillName = (typeof SKILL_DATABASE !== 'undefined' && SKILL_DATABASE[selectedCard._convertedBy]?.name) || selectedCard._convertedBy;
                        await currentResponder.loseHandAndTrigger(selectedCard, game);
                        await game.deck.discard(selectedCard, { type: 'player', player: currentResponder, from: 'hand' }, 'use');
                        game.log(`${currentResponder.name} 发动【${skillName}】，用【${selectedCard.getFullName()}】当【杀】打出`, 'skill');
                        game.showSkillEffect(currentResponder, skillName);
                        await game.animateCardFly(selectedCard, game.getPlayerElement(currentResponder), null, 800, [], currentResponder);
                        sha1 = selectedCard;
                    }

                    if (needTwoSha && sha1) {
                        // 重新收集剩余可用杀牌（含转换牌）— 统一接口
                        const remainingCards = currentResponder._collectAvailableCards('sha');

                        if (remainingCards.length > 0) {
                            const result2 = await game.askForHandSelect({
                                title: '决斗',
                                minCount: 1,
                                maxCount: 1,
                                cardFilter: (c) => remainingCards.includes(c)
                            });

                            if (result2.confirmed && result2.card) {
                                const selectedCard2 = result2.card;

                                if (SHA_KEYS.includes(selectedCard2.key)) {
                                    await currentResponder.loseHandAndTrigger(selectedCard2, game);
                                    await game.deck.discard(selectedCard2, { type: 'player', player: currentResponder, from: 'hand' }, 'use');
                                    game.log(`${currentResponder.name} 打出【${selectedCard2.getFullName()}】`, 'system');
                                    await game.animateCardFly(selectedCard2, game.getPlayerElement(currentResponder), null, 800, [], currentResponder);
                                    sha2 = selectedCard2;
                                } else if (selectedCard2._convertedBy) {
                                    // 转换牌（武圣/龙胆等）
                                    const skillName2 = (typeof SKILL_DATABASE !== 'undefined' && SKILL_DATABASE[selectedCard2._convertedBy]?.name) || selectedCard2._convertedBy;
                                    await currentResponder.loseHandAndTrigger(selectedCard2, game);
                                    await game.deck.discard(selectedCard2, { type: 'player', player: currentResponder, from: 'hand' }, 'use');
                                    game.log(`${currentResponder.name} 发动【${skillName2}】，用【${selectedCard2.getFullName()}】当【杀】打出`, 'skill');
                                    game.showSkillEffect(currentResponder, skillName2);
                                    await game.animateCardFly(selectedCard2, game.getPlayerElement(currentResponder), null, 800, [], currentResponder);
                                    sha2 = selectedCard2;
                                }
                            }
                        }
                    }
                } else {
                    sha1 = null;
                    sha2 = null;
                }
            } else if (currentResponder.isAI) {
                if (availableShaCards.length > 0) {
                    sha1 = availableShaCards[0];
                    sha2 = needTwoSha && availableShaCards.length >= 2 ? availableShaCards[1] : null;
                }

                if (sha1) {
                    const hadOneCardBeforeSha1 = currentResponder.hand.length === 1;
                    await currentResponder.loseHandAndTrigger(sha1, game);
                    await game.deck.discard(sha1, { type: 'player', player: currentResponder, from: 'hand' }, 'use');
                    game.log(`${currentResponder.name} 打出【杀】`, 'system');
                    await game.animateCardFly(sha1, game.getPlayerElement(currentResponder), null, 800, [], currentResponder);
                    await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 500);

                    if (hadOneCardBeforeSha1) {
                        await currentResponder.checkAndTriggerLianying(game);
                    }

                    if (sha2) {
                        const hadOneCardBeforeSha2 = currentResponder.hand.length === 1;
                        await currentResponder.loseHandAndTrigger(sha2, game);
                        await game.deck.discard(sha2, { type: 'player', player: currentResponder, from: 'hand' }, 'use');
                        game.log(`${currentResponder.name} 打出第二张【杀】响应【无双】`, 'system');
                        await game.animateCardFly(sha2, game.getPlayerElement(currentResponder), null, 800, [], currentResponder);
                        await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 500);

                        if (hadOneCardBeforeSha2) {
                            await currentResponder.checkAndTriggerLianying(game);
                        }
                    }
                } else {
                    // AI 无真杀牌时，通过统一接口收集转换牌（武圣红牌/龙胆闪等）
                    let alternativeCards = currentResponder._collectAvailableCards('sha').filter(c => !SHA_KEYS.includes(c.key));

                    if (alternativeCards.length > 0) {
                        const card = alternativeCards[0];
                        const hadOneCardBeforeCard = currentResponder.hand.length === 1;
                        await currentResponder.loseHandAndTrigger(card, game);
                        await game.deck.discard(card, { type: 'player', player: currentResponder, from: 'hand' }, 'use');

                        if (card._convertedBy) {
                            const skillName = (typeof SKILL_DATABASE !== 'undefined' && SKILL_DATABASE[card._convertedBy]?.name) || card._convertedBy;
                            game.log(`${currentResponder.name} 发动【${skillName}】，用【${card.getFullName()}】当【杀】打出`, 'skill');
                            game.showSkillEffect(currentResponder, skillName);
                        }
                        await game.animateCardFly(card, game.getPlayerElement(currentResponder), null, 800, [], currentResponder);

                        if (hadOneCardBeforeCard) {
                            await currentResponder.checkAndTriggerLianying(game);
                        }

                        sha1 = card;

                        if (needTwoSha && alternativeCards.length >= 2) {
                            const card2 = alternativeCards[1];
                            const hadOneCardBeforeCard2 = currentResponder.hand.length === 1;
                            await currentResponder.loseHandAndTrigger(card2, game);
                            await game.deck.discard(card2, { type: 'player', player: currentResponder, from: 'hand' }, 'use');
                            await game.animateCardFly(card2, game.getPlayerElement(currentResponder), null, 800, [], currentResponder);

                            if (hadOneCardBeforeCard2) {
                                await currentResponder.checkAndTriggerLianying(game);
                            }

                            sha2 = card2;
                        }
                    }
                }
            }
            
            const hasShaToPlay = (needTwoSha && sha1 && sha2) || (!needTwoSha && sha1);
            
            if (!hasShaToPlay) {
                let damageAmount = 1;
                
                if (currentAttacker.luoyiActive) {
                    damageAmount += 1;
                    game.log('【裸衣】效果触发，决斗伤害+1！', 'skill');
                }
                
                game.log(`${currentResponder.name} 没有【杀】，受到${damageAmount}点伤害`, 'battle');
                const damage = await currentResponder.takeDamage(damageAmount, currentAttacker, juedouCard);
                game.updateUI();
                game.log(`【决斗】结束`, 'system');
                break;
            }
            
            const temp = currentResponder;
            currentResponder = currentAttacker;
            currentAttacker = temp;
            
            game.updateUI();
            await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 500);
        }
        
        if (currentResponder.hp > 0) {
            game.updateUI();
        }
    }

    async handleHuogong(target, huogongCard) {
        if (target.hand.length === 0) {
            game.log(`${target.name} 没有手牌，【火攻】无效`, 'system');
            return;
        }

        const revealResult = await game.revealCardsAsync({
            player: target,
            source: this,
            context: 'huogong',
            title: '你是火攻的目标，请选择一张手牌展示',
            hint: '展示的手牌花色将决定火攻是否生效'
        });

        if (!revealResult.success || revealResult.cards.length === 0) {
            game.log(`${target.name} 没有展示手牌，【火攻】无效`, 'system');
            return;
        }

        const shownCard = revealResult.cards[0];
        const shownSuitName = typeof shownCard.suit === 'object' ? shownCard.suit.name : shownCard.suit;
        const suitNameCN = game._getSuitChinese(shownCard);
        const shownSuitDisplay = (typeof shownCard.suit === 'object' ? shownCard.suit.name : shownCard.suit);

        const sameSuitCards = this.hand.filter(c => {
            const cSuit = typeof c.suit === 'object' ? c.suit.name : c.suit;
            return cSuit === shownSuitName;
        });

        if (sameSuitCards.length === 0) {
            game.log(`${this.name} 没有${suitNameCN}花色的手牌，无法造成伤害`, 'system');
            return;
        }

        let selectedCard = null;

        if (!this.isAI) {
            const useHuogong = await game.askForYesNo(
                '火攻',
                `${target.name} 展示了 ${shownSuitDisplay}${shownCard.rank} ${shownCard.name}，是否弃置一张${suitNameCN}花色的手牌造成1点火焰伤害？`
            );

            if (useHuogong) {
                const result = await game.askForHandSelect({
                    title: '火攻',
                    minCount: 1,
                    maxCount: 1,
                    cardFilter: (c) => sameSuitCards.includes(c)
                });

                if (result.confirmed && result.card) {
                    selectedCard = result.card;
                }
            }
        } else {
            const evaluation = this.advancedAI.evaluateSituation(game);
            const isEnemy = !game.isTeammate(this, target);

            if (isEnemy && sameSuitCards.length > 0) {
                selectedCard = sameSuitCards.sort((a, b) => {
                    const valueA = this.advancedAI.evaluateCardValue(a, game, evaluation);
                    const valueB = this.advancedAI.evaluateCardValue(b, game, evaluation);
                    return valueA - valueB;
                })[0];
            }
        }

        if (selectedCard) {
            await this.discardCard(selectedCard, game, { reason: 'huogong' });
            game.log(`${this.name} 弃置【${selectedCard.name}】，对 ${target.name} 造成火焰伤害`, 'battle');

            // takeDamage 内部已经调用了 game.showDamage，不需要再次调用
            await target.takeDamage(1, this, huogongCard, 'fire');
            game.updateUI();
        } else {
            game.log(`${this.name} 选择不弃牌，【火攻】结束`, 'system');
        }
    }

    async propagateChainDamage(damage, source, card, damageType, originalTarget) {
        if (damageType !== 'fire' && damageType !== 'thunder') {
            return;
        }

        if (this.isPropagatingChain) {
            return;
        }

        this.isPropagatingChain = true;

        try {
            const chainedPlayers = game.players.filter(p =>
                p.chained && !p.isDead && p !== originalTarget
            );

            if (chainedPlayers.length === 0) {
                return;
            }

            game.log(`【铁索连环】传导伤害！`, 'skill');

            if (originalTarget.chained) {
                originalTarget.chained = false;
                game.log(`${originalTarget.name} 解除连环状态`, 'system');
            }

            const sourceIndex = game.players.indexOf(originalTarget);
            const orderedChained = [];
            for (let i = 1; i < game.players.length; i++) {
                const idx = (sourceIndex - i + game.players.length) % game.players.length;
                const player = game.players[idx];
                if (chainedPlayers.includes(player)) {
                    orderedChained.push(player);
                }
            }

            for (const chainedPlayer of orderedChained) {
                if (chainedPlayer.isDead) {
                    game.log(`${chainedPlayer.name} 已死亡，跳过传导`, 'system');
                    continue;
                }

                chainedPlayer.chained = false;

                game.log(`${chainedPlayer.name} 受到连环传导的${damageType === 'fire' ? '火焰' : '雷电'}伤害`, 'system');
                await chainedPlayer.takeDamage(damage, source, card, damageType, true);

                if (chainedPlayer.isDead) {
                    game.log(`${chainedPlayer.name} 死亡，跳过后续传导`, 'system');
                } else {
                    game.log(`${chainedPlayer.name} 解除连环状态`, 'system');
                }
            }
        } finally {
            this.isPropagatingChain = false;
        }

        game.updateUI();
    }

    getCounterClockwiseTargets(sourcePlayer, includeSource = false) {
        const sourceIndex = game.players.indexOf(sourcePlayer);
        const targets = [];
        const playerCount = game.players.length;
        
        for (let i = 1; i < playerCount; i++) {
            const idx = (sourceIndex + i) % playerCount;
            const player = game.players[idx];
            if (!player.isDead) {
                targets.push(player);
            }
        }
        
        if (includeSource && !sourcePlayer.isDead) {
            targets.push(sourcePlayer);
        }
        
        return targets;
    }

    async handleWugu(card) {
        const alivePlayers = game.players.filter(p => !p.isDead);
        const cardCount = alivePlayers.length;

        let revealedCards = [];
        if (game.deck.cards.length >= cardCount) {
            revealedCards = game.deck.cards.slice(-cardCount).reverse();
        } else {
            const remainingCards = [...game.deck.cards];
            game.deck.cards = [];

            if (game.deck.discardPile.length > 0) {
                game.deck.cards = Utils.shuffle(game.deck.discardPile);
                game.deck.discardPile = [];
            }

            const needMore = cardCount - remainingCards.length;
            const moreCards = game.deck.cards.slice(-needMore).reverse();
            game.deck.cards = game.deck.cards.slice(0, -needMore);

            revealedCards = [...remainingCards.reverse(), ...moreCards];
        }

        game.deck.cards = game.deck.cards.slice(0, -Math.min(cardCount, game.deck.cards.length));

        game.log(`【五谷丰登】亮出了 ${revealedCards.length} 张牌`, 'system');

        const allRevealedCards = [...revealedCards];
        const selectedCards = [];
        const cardOwners = {};

        const selectingOrder = [this, ...this.getCounterClockwiseTargets(this, false)];

        game.showCardDisplay({
            cards: allRevealedCards,
            title: '五谷丰登',
            cardOwners: {},
            currentPlayerId: null,
            isMyTurn: false,
            mode: 'select'
        });

        await new Promise(r => setTimeout(r, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500));

        for (const player of selectingOrder) {
            if (player.isDead || revealedCards.length === 0) continue;

            const isCancelled = await game.askForWuxieForTarget(this, card.name, player);
            if (isCancelled) {
                game.log(`${player.name} 被【无懈可击】，无法获得牌`, 'skill');
                game.updateCardDisplay({
                    cardOwners,
                    currentPlayerId: player.id,
                    statusMessage: `${player.name} 被无懈可击，无法获得牌`
                });
                await new Promise(r => setTimeout(r, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PINDIAN_FLIP_DELAY) || 800));
                continue;
            }

            let selectedCard = null;
            const isHumanPlayer = !player.isAI;

            if (isHumanPlayer) {
                selectedCard = await new Promise((resolve) => {
                    let tempSelectedCard = null;

                    game.updateCardDisplay({
                        cardOwners,
                        currentPlayerId: player.id,
                        isMyTurn: true,
                        onCardSelect: (card) => {
                            tempSelectedCard = card;
                        },
                        onConfirm: (card) => {
                            resolve(card);
                        }
                    });
                });
            } else {
                game.updateCardDisplay({
                    cardOwners,
                    currentPlayerId: player.id,
                    isMyTurn: false,
                    statusMessage: `等待 ${player.name} 选择...`
                });

                await new Promise(r => setTimeout(r, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.PINDIAN_FLIP_DELAY) || 800));

                selectedCard = player.selectBestCardFromWugu(revealedCards);

                await new Promise(r => setTimeout(r, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.DEDUP_WINDOW) || 500));
            }

            if (selectedCard) {
                const cardIndex = revealedCards.indexOf(selectedCard);
                if (cardIndex !== -1) {
                    revealedCards.splice(cardIndex, 1);
                }

                selectedCards.push(selectedCard);
                cardOwners[selectedCard.id] = player.id;

                player.gainCards(selectedCard);
                game.log(`${player.name} 从【五谷丰登】中获得了【${selectedCard.getFullName()}】`, 'system');

                game.updateCardDisplay({
                    cardOwners,
                    statusMessage: `${player.name} 选择了 【${selectedCard.getFullName()}】`
                });

                await game.animateCardFly(selectedCard, document.getElementById('center-area'), game.getPlayerElement(player), 800);

                game.updateUI();

                await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 300);
            } else if (isHumanPlayer && revealedCards.length > 0) {
                selectedCard = revealedCards[0];

                const cardIndex = revealedCards.indexOf(selectedCard);
                if (cardIndex !== -1) {
                    revealedCards.splice(cardIndex, 1);
                }

                selectedCards.push(selectedCard);
                cardOwners[selectedCard.id] = player.id;

                player.gainCards(selectedCard);
                game.log(`${player.name} 超时未选择，自动获得【${selectedCard.getFullName()}】`, 'system');

                game.updateCardDisplay({
                    cardOwners,
                    autoAssignedPlayerId: player.id,
                    statusMessage: `${player.name} 超时未选择，自动获得【${selectedCard.getFullName()}】`
                });

                await game.animateCardFly(selectedCard, document.getElementById('center-area'), game.getPlayerElement(player), 800);

                game.updateUI();

                await new Promise(r => setTimeout(r, (typeof ANIMATION_CONFIG !== 'undefined' && ANIMATION_CONFIG.FLOAT_REMOVE_DELAY) || 1000));
            }
        }

        if (revealedCards.length > 0) {
            for (const remainingCard of revealedCards) {
                await game.deck.discard(remainingCard, { type: 'system', player: null }, 'wugu');
            }
            game.log(`【五谷丰登】剩余的 ${revealedCards.length} 张牌进入弃牌堆`, 'system');
        }

        game.closeCardDisplay();
    }

    selectBestCardFromWugu(cards) {
        // AI选择策略：优先选择价值高的牌
        const cardValues = {
            'tao': 100,
            'jiu': 80,
            'shan': 60,
            'sha': 40,
            'huosha': 50,
            'leisha': 45,
            'wuzhong': 90,
            'guohe': 70,
            'shunshou': 75,
            'juedou': 55,
            'wuxie': 65,
            'huogong': 50,
            'tiesuo': 45
        };
        
        let bestCard = cards[0];
        let bestValue = cardValues[bestCard.key] || 30;
        
        for (const card of cards) {
            const value = cardValues[card.key] || 30;
            if (value > bestValue) {
                bestValue = value;
                bestCard = card;
            }
        }
        
        return bestCard;
    }
    
    async handleAOEResponse(card, responseCardKey, responseCardName) {
        let targets = this.getCounterClockwiseTargets(this, false);
        
        // 使用统一的目标过滤机制（帷幕等技能）
        if (game.skillManager) {
            const originalTargets = [...targets];
            targets = game.skillManager.filterTargets(card, this, targets);
            
            // 检查哪些目标被帷幕过滤掉了，显示技能效果
            for (const target of originalTargets) {
                if (!targets.includes(target)) {
                    const weimuSkill = game.skillManager.getPlayerSkill(target, 'weimu');
                    if (weimuSkill) {
                        game.log(`${target.name} 发动【帷幕】，不能成为黑色锦囊的目标`, 'skill');
                        game.showSkillEffect(target, '帷幕');
                    }
                }
            }
        }
        
        for (const target of targets) {
            if (game.animationManager) {
                await game.animationManager.waitForQueueEmpty();
            }

            if (target.equips.armor && target.equips.armor.key === 'tengjia') {
                if (card.key === 'nanman' || card.key === 'wanjian') {
                    game.log(`${target.name} 的【藤甲】使【${card.name}】无效`, 'skill');
                    game.showSkillEffect(target, '藤甲', { equipKey: '藤甲' });
                    await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 500);
                    continue;
                }
            }
            
            const isCancelled = await game.askForWuxieForTarget(this, card.name, target);
            if (isCancelled) {
                game.log(`${target.name} 被【无懈可击】，免受【${card.name}】效果`, 'skill');
                continue;
            }

            const response = await game.askForResponse(target, responseCardKey, card.name, this, card);

            if (response.bagua) {
                game.log(`${target.name} 【八卦阵】判定成功，免受【${card.name}】伤害`, 'system');
                await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 500);
                continue;
            }

            if (response.confirmed && response.card) {
                let usedConversion = false;
                let conversionSkillName = '';
                let conversionMsg = '';

                // 通过 _convertedBy 标记判断转换牌，不硬编码技能 ID
                if (response.card._convertedBy) {
                    usedConversion = true;
                    conversionSkillName = (typeof SKILL_DATABASE !== 'undefined' && SKILL_DATABASE[response.card._convertedBy]?.name) || response.card._convertedBy;
                    conversionMsg = `用【${response.card.name}】当【${responseCardName}】打出`;
                }

                if (usedConversion) {
                    game.log(`${target.name} 发动【${conversionSkillName}】`, 'skill');
                    game.showSkillEffect(target, conversionSkillName);
                }

                await game.animateResponseCard(response.card, target);
                if (responseCardKey === 'shan' && typeof soundManager !== 'undefined') {
                    soundManager.playShan();
                    soundManager.playCardVoice('shan');
                }
                await target.playCardFromHand(response.card, game, { reason: 'play', animateDiscard: false });

                // 触发 afterUseShan：闪牌或杀当闪（龙胆等转换）
                if (response.card.key === 'shan' || (response.card._convertedBy && responseCardKey === 'shan')) {
                    await game.triggerAfterUseShan(target, response.card);
                }

                if (usedConversion) {
                    game.log(`${target.name} ${conversionMsg}，响应【${card.name}】`, 'system');
                } else {
                    game.log(`${target.name} 打出【${responseCardName}】响应`, 'system');
                }
            } else {
                if (response.noCard) {
                    game.log(`${target.name} 没有【${responseCardName}】`, 'system');
                } else if (response.timeout) {
                    game.log(`${target.name} 响应超时`, 'system');
                } else {
                    game.log(`${target.name} 选择不打出【${responseCardName}】`, 'system');
                }
                
                game.log(`${target.name} 受到【${card.name}】的伤害`, 'battle');
                const damage = await target.takeDamage(1, this, card);
                game.updateUI();
            }
            
            if (response.confirmed) {
                game.updateUI();
            }
            
            await Utils.delay(game.animationManager ? game.animationManager.aiActionDelay : 500);
        }
    }
    
    shouldAIRespondToAOE(player, aoeCard) {
        if (player.hp <= 1) {
            return true;
        }
        
        if (player.hand.length > 2) {
            return true;
        }
        
        return true;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { Player };
}
