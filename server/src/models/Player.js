export class Player {
    constructor(id, info = {}) {
        this.id = id;
        this.socketId = id;
        this.name = info.name || `玩家${id.substring(0, 6)}`;
        this.nickname = this.name;
        this.heroKey = info.heroKey || null;
        this.heroKeys = info.heroKeys || [];
        this.isAI = info.isAI || false;
        this.wasOriginallyAI = info.isAI || false;
        this.isConnected = true;
        this.isReady = false;
        this.team = info.team || null;
        this.role = null;
        this.isDualHeroMode = info.isDualHeroMode || false;
        this.dualHeroSubMode = info.dualHeroSubMode || null; // 'mingzhu' | 'an' | null

        this.hp = 0;
        this.maxHp = 0;
        this.handCards = [];
        this.equipments = {
            weapon: null,
            armor: null,
            horseMinus: null,
            horsePlus: null
        };
        this.judgeCards = [];
        this.skills = [];
        this.isDead = false;
        this.faceUp = true;
        this.chained = false;
        this.flipped = false;
        this.lastDamageSource = null;
        this.lastDamageCard = null;
        this.damageDealt = 0;
        this.damageTaken = 0;
        this.shaCount = 0;
        this.shanCount = 0;
        this.jiuUsed = false;
        this.luoyiActive = false;
        this.cardsUsedThisTurn = 0;
        this.lostCardsThisTurn = 0;
        // 仁德状态迁出到 markers.rende.cardsGivenThisTurn（见下方 markers）

        // 双武将模式相关状态
        this.heroDisplayName = null;
        this.heroes = [];
        this.heroStatuses = [];

        // ==================== 方案 E：技能类化 ====================
        // 玩家身上的技能级状态统一存到 markers（按技能 ID 嵌套）
        // 旧字段（luoyiActive/tianyiActive/...）将逐步迁出
        this.markers = {};

        // 技能实例表（由 SkillRegistry.attachToPlayer 填充）
        // Map<skillId, BaseSkill> — 自管数据生命周期
        this.skillInstances = new Map();
    }

    // ==================== Markers 便捷访问器 ====================

    /**
     * 获取该技能在 markers 中的命名空间
     * @param {string} skillId - 技能 ID
     * @returns {object} markers 命名空间对象
     */
    getSkillMarkers(skillId) {
        if (!this.markers[skillId]) {
            this.markers[skillId] = {};
        }
        return this.markers[skillId];
    }

    /**
     * 设置技能 marker 字段
     */
    setSkillMarker(skillId, key, value) {
        const markers = this.getSkillMarkers(skillId);
        markers[key] = value;
    }

    /**
     * 读取技能 marker 字段
     */
    getSkillMarker(skillId, key, defaultValue = undefined) {
        const markers = this.markers[skillId] || {};
        return markers[key] !== undefined ? markers[key] : defaultValue;
    }

    /**
     * 清除该技能的所有 markers
     */
    clearSkillMarkers(skillId) {
        this.markers[skillId] = {};
    }

    setHero(heroData) {
        this.heroKey = heroData.id;
        this.maxHp = heroData.hp;
        this.hp = heroData.hp;
        // 统一在 setHero 入口设置武将基础属性（性别/势力/名称）
        // 修复：原实现遗漏 gender/faction，导致结姻/离间/雌雄双股剑等依赖性别的技能全部失效
        this.name = heroData.name || this.name;
        this.gender = heroData.gender;
        this.faction = heroData.faction;
        this.skills = (heroData.skills || []).map(s => {
            if (typeof s === 'string') {
                return { name: s, used: 0, type: 'passive', description: '' };
            }
            return { ...s, used: 0 };
        });
    }

    setDualHeroes(primaryHero, secondaryHero, dualHeroSubMode = null, options = {}) {
        // options.preserveRevealStatus: 调试换将时保留原亮将状态（调进来的武将跟随原武将状态）
        // options.primaryRevealed: 显式指定主将是否已亮
        // options.secondaryRevealed: 显式指定副将是否已亮
        const preserveRevealStatus = options.preserveRevealStatus === true;
        const primaryRevealed = preserveRevealStatus
            ? (options.primaryRevealed !== undefined ? options.primaryRevealed
                : (this.heroes && this.heroes.find(h => h.slot === 'primary')?.status === 'revealed'))
            : (dualHeroSubMode !== 'an');
        const secondaryRevealed = preserveRevealStatus
            ? (options.secondaryRevealed !== undefined ? options.secondaryRevealed
                : (this.heroes && this.heroes.find(h => h.slot === 'secondary')?.status === 'revealed'))
            : false;

        this.heroKeys = [primaryHero.id, secondaryHero.id];
        this.heroKey = dualHeroSubMode === 'an' ? (primaryRevealed ? primaryHero.id : null) : primaryHero.id;
        this.isDualHeroMode = true;
        this.dualHeroSubMode = dualHeroSubMode;

        // 初始化武将状态（根据 preserveRevealStatus 决定是否保留原亮将状态）
        this.heroes = [
            {
                key: primaryHero.id,
                data: primaryHero,
                status: primaryRevealed ? 'revealed' : 'hidden',
                slot: 'primary'
            },
            {
                key: secondaryHero.id,
                data: secondaryHero,
                status: secondaryRevealed ? 'revealed' : 'hidden',
                slot: 'secondary'
            }
        ];

        this.heroStatuses = [
            { key: primaryHero.id, status: primaryRevealed ? 'revealed' : 'hidden' },
            { key: secondaryHero.id, status: secondaryRevealed ? 'revealed' : 'hidden' }
        ];

        // 暗双将模式：根据亮将状态决定血量
        if (dualHeroSubMode === 'an') {
            if (primaryRevealed && secondaryRevealed) {
                // 双亮：按完整双将血量计算
                const hp1 = primaryHero.hp;
                const hp2 = secondaryHero.hp;
                const maxHp = Math.max(hp1, hp2);
                this.maxHp = (hp1 === hp2 && maxHp >= 4) ? maxHp + 1 : maxHp;
                if (this.role === 'lord') this.maxHp += 1;
                this.hp = this.maxHp;
                this.heroDisplayName = `${primaryHero.name}/${secondaryHero.name}`;
                this.faction = primaryHero.faction;
                this.gender = primaryHero.gender;
            } else if (primaryRevealed && !secondaryRevealed) {
                // 仅主将亮：按主将血量计算
                this.maxHp = primaryHero.hp;
                if (this.role === 'lord') this.maxHp += 1;
                this.hp = this.maxHp;
                this.heroDisplayName = `${primaryHero.name}/???`;
                this.faction = primaryHero.faction;
                this.gender = primaryHero.gender;
            } else {
                // 全未亮：3点血
                this.maxHp = 3;
                this.hp = 3;
                this.heroDisplayName = '???/???';
                // 修复（2026-07-28）：全未亮时仍需设置 faction/gender（服务端游戏状态）
                //   根因：原代码在全未亮分支不设置 faction，导致 shareSkillsToPlayers
                //         无法找到同势力玩家（黄天无法共享给其他群势力角色），
                //         以及 JiuyuanSkill 等依赖 source.faction 的技能无法触发
                //   设计原则：faction 是服务端游戏状态，由主将势力决定（官方规则），
                //             不受亮将状态影响；serializeState 不包含 faction，无信息泄露
                //   责权划分：势力判定归 Player（setDualHeroes/revealHero），
                //             客户端可见性归 GameEngine.getGameState
                this.faction = primaryHero.faction;
                this.gender = primaryHero.gender;
            }
        } else {
            const hp1 = primaryHero.hp;
            const hp2 = secondaryHero.hp;
            const maxHp = Math.max(hp1, hp2);
            this.maxHp = (hp1 === hp2 && maxHp >= 4) ? maxHp + 1 : maxHp;
            this.hp = this.maxHp;
            this.heroDisplayName = `${primaryHero.name}/${secondaryHero.name}`;
        }

        // 合并主将和副将的技能数组，创建新数组赋值给玩家的skills
        const allSkills = [];
        primaryHero.skills.forEach(s => {
            allSkills.push({...s, used: 0, heroKey: primaryHero.id, slot: 'primary', hidden: !primaryRevealed && dualHeroSubMode === 'an'});
        });
        secondaryHero.skills.forEach(s => {
            allSkills.push({...s, used: 0, heroKey: secondaryHero.id, slot: 'secondary', hidden: !secondaryRevealed});
        });
        this.skills = allSkills;

        // SWAP 标记：若主将已亮（不论是否换将），认为已 SWAP 过，避免 revealHeroForPlayer 重复 SWAP
        // 调试换将时，若主将原已亮，换将后仍保持 _hasSwappedHeroes=true
        if (!this._hasSwappedHeroes) {
            this._hasSwappedHeroes = primaryRevealed;
        }
    }
    
    revealHero(slot) {
        const heroInfo = this.heroes.find(h => h.slot === slot);
        if (heroInfo && heroInfo.status === 'hidden') {
            heroInfo.status = 'revealed';
            const statusInfo = this.heroStatuses.find(s => s.key === heroInfo.key);
            if (statusInfo) {
                statusInfo.status = 'revealed';
            }
            this.skills.forEach(s => {
                if (s.heroKey === heroInfo.key) {
                    s.hidden = false;
                }
            });

            // 暗双将模式：亮主将时设置血量等属性
            if (this.dualHeroSubMode === 'an' && slot === 'primary') {
                this.heroKey = heroInfo.key;
                let newMaxHp = heroInfo.data.hp;
                if (this.role === 'lord') newMaxHp += 1;
                this._adjustMaxHpForReveal(newMaxHp);
                this.faction = heroInfo.data.faction;
                this.gender = heroInfo.data.gender;
                const secondaryHero = this.heroes.find(h => h.slot === 'secondary');
                const secondaryName = secondaryHero && secondaryHero.status === 'revealed' && secondaryHero.data ? secondaryHero.data.name : '???';
                this.heroDisplayName = `${heroInfo.data.name}/${secondaryName}`;
            }

            // 暗双将模式：亮副将时调整血量
            if (this.dualHeroSubMode === 'an' && slot === 'secondary') {
                const primaryHero = this.heroes.find(h => h.slot === 'primary');
                if (primaryHero && primaryHero.data) {
                    const hp1 = primaryHero.data.hp;
                    const hp2 = heroInfo.data.hp;
                    const maxHp = Math.max(hp1, hp2);
                    let newMaxHp = (hp1 === hp2 && maxHp >= 4) ? maxHp + 1 : maxHp;
                    if (this.role === 'lord') newMaxHp += 1;
                    this._adjustMaxHpForReveal(newMaxHp);
                    this.heroDisplayName = `${primaryHero.data.name}/${heroInfo.data.name}`;
                }
            }

            return true;
        }
        return false;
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
            // maxHp 增加：hp 同步增加（含濒死状态，设计机制）
            this.hp += hpIncrease;
        } else {
            // maxHp 减少或不变：截断到新上限
            this.hp = Math.min(this.hp, this.maxHp);
        }
    }
    
    isHeroRevealed(slot) {
        const heroInfo = this.heroes.find(h => h.slot === slot);
        return heroInfo && heroInfo.status === 'revealed';
    }
    
    canUseSkill(skill) {
        if (!this.isDualHeroMode) return true;
        
        const heroInfo = this.heroes.find(h => h.key === skill.heroKey);
        if (!heroInfo) return false;
        
        return heroInfo.status === 'revealed';
    }

    drawCards(count, deck) {
        const drawn = [];
        for (let i = 0; i < count; i++) {
            const card = deck.draw();
            if (card) {
                this.handCards.push(card);
                drawn.push(card);
            }
        }
        return drawn;
    }

    hasCard(cardKey) {
        return this.handCards.some(c => c.key === cardKey);
    }

    removeCard(cardKey) {
        const index = this.handCards.findIndex(c => c.key === cardKey || c.id === cardKey);
        if (index !== -1) {
            return this.handCards.splice(index, 1)[0];
        }
        return null;
    }

    removeCards(cardKeys) {
        const removed = [];
        for (const key of cardKeys) {
            const card = this.removeCard(key);
            if (card) removed.push(card);
        }
        return removed;
    }

    getAttackRange() {
        let range = 1;
        if (this.equipments.weapon) {
            range = this.equipments.weapon.range || 1;
        }
        return range;
    }

    /**
     * 检查玩家是否装备了指定装备
     *
     * 支持两种查询方式：
     * 1. 按槽位：hasEquipment('weapon') / hasEquipment('armor') / hasEquipment('horseMinus') / hasEquipment('horsePlus')
     * 2. 按卡牌 key：hasEquipment('zhuge') / hasEquipment('renwang') / hasEquipment('tengjia') 等
     *
     * @param {string} key - 装备槽位名 或 装备卡牌 key
     * @returns {boolean}
     */
    hasEquipment(key) {
        if (!this.equipments || !key) return false;
        // 按槽位查询
        if (key in this.equipments) return Boolean(this.equipments[key]);
        // 按卡牌 key 查询
        for (const slot of Object.values(this.equipments)) {
            if (slot && slot.key === key) return true;
        }
        return false;
    }

    /**
     * 按技能名或 ID 查找玩家技能对象（公共辅助函数，统一匹配逻辑）
     * 兼容 skillId（英文 ID 如 'tianyi'）和 name（中文如 '天义'）两种格式，
     * 同时兼容 s 为字符串和对象两种数据结构。
     * @param {string} skillNameOrId - 技能 ID 或中文名
     * @returns {object|string|undefined} 匹配的技能对象/字符串，未找到返回 undefined
     */
    findSkillByNameOrId(skillNameOrId) {
        if (!skillNameOrId) return undefined;
        return this.skills.find(s => {
            if (typeof s === 'string') return s === skillNameOrId;
            return s.id === skillNameOrId || s.name === skillNameOrId;
        });
    }

    /**
     * 按技能名或 ID 查找已亮将（hidden=false）的技能对象
     *
     * Bug 4 修复（2026-07-30）：双武将同名技能暗将状态判定
     *   场景：双暗将模式下，主将和副将可能拥有同名技能（如马超/马岱/庞德共有"马术"）。
     *   问题：findSkillByNameOrId 返回第一个匹配项，若主将未亮将而副将已亮将，
     *         isHidden() 会错误返回 true（取到主将的 hidden=true），导致已亮将的副将技能不生效。
     *   修复：新增此方法返回第一个已亮将（hidden=false）的同名技能，供暗将相关判定使用。
     *   规则对齐：双武将同名技能，任一武将已亮将则该技能视为已亮将（可生效）。
     *
     * @param {string} skillNameOrId - 技能 ID 或中文名
     * @returns {object|undefined} 已亮将的技能对象，未找到返回 undefined
     */
    findRevealedSkillByNameOrId(skillNameOrId) {
        if (!skillNameOrId) return undefined;
        return this.skills.find(s => {
            if (typeof s === 'string') return false;  // 字符串形式无 hidden 字段
            return (s.id === skillNameOrId || s.name === skillNameOrId) && !s.hidden;
        });
    }

    hasSkill(skillId) {
        return !!this.findSkillByNameOrId(skillId);
    }

    resetTurnState() {
        this.shaCount = 0;
        this.shanCount = 0;
        this.jiuUsed = false;
        this.luoyiActive = false;
        this.cardsUsedThisTurn = 0;
        // 重置技能使用次数
        this.skills.forEach(s => {
            if (typeof s !== 'string' && s.used !== undefined) {
                s.used = 0;
            }
        });
    }

    toJSON() {
        return {
            id: this.id,
            name: this.nickname,
            heroName: this.heroDisplayName || (this.name !== this.nickname ? this.name : undefined),
            heroKey: this.heroKey,
            heroKeys: this.heroKeys,
            isAI: this.isAI,
            isReady: this.isReady,
            team: this.team,
            role: this.role,
            hp: this.hp,
            maxHp: this.maxHp,
            handCardCount: this.handCards.length,
            isDead: this.isDead,
            skills: this.skills.map(s => s.name || s)
        };
    }

    serializeState() {
        return {
            id: this.id,
            name: this.nickname,
            heroName: this.heroDisplayName || (this.name !== this.nickname ? this.name : undefined),
            heroKey: this.heroKey,
            heroKeys: this.heroKeys,
            isDualHeroMode: this.isDualHeroMode,
            dualHeroSubMode: this.dualHeroSubMode,
            heroes: this.heroes.map(h => ({
                key: h.key,
                status: h.status,
                slot: h.slot
            })),
            heroStatuses: this.heroStatuses,
            hp: this.hp,
            maxHp: this.maxHp,
            handCards: this.handCards.map(c => c.toJSON ? c.toJSON() : c),
            equipments: {
                weapon: this.equipments.weapon?.toJSON ? this.equipments.weapon.toJSON() : this.equipments.weapon,
                armor: this.equipments.armor?.toJSON ? this.equipments.armor.toJSON() : this.equipments.armor,
                horseMinus: this.equipments.horseMinus?.toJSON ? this.equipments.horseMinus.toJSON() : this.equipments.horseMinus,
                horsePlus: this.equipments.horsePlus?.toJSON ? this.equipments.horsePlus.toJSON() : this.equipments.horsePlus
            },
            judgeCards: this.judgeCards.map(c => c.toJSON ? c.toJSON() : c),
            skills: this.skills.map(s => {
                if (typeof s === 'string') {
                    return { id: s, name: s, type: 'passive', description: '' };
                }
                return {
                    id: s.id || s.name || '',
                    name: s.name || '',
                    description: s.description || '',
                    trigger: s.trigger || '',
                    type: s.type || 'passive',
                    limit: s.limit || undefined,
                    isLordSkill: s.isLordSkill || false,
                    used: s.used || 0,
                    heroKey: s.heroKey,
                    slot: s.slot,
                    hidden: s.hidden || false,
                    // 转化技字段：客户端 _buildSkillsHtml 依赖 activatable/isConvert 判断
                    // 未亮将的转化技是否显示为"发动"按钮（联机暗将模式必须返回，否则技能不显示）
                    activatable: s.activatable || false,
                    isConvert: s.isConvert || false,
                    convertTo: s.convertTo || null,
                    convertFilter: s.convertFilter || null,
                    convertSourceLabel: s.convertSourceLabel || null,
                    convertRecastable: s.convertRecastable || false,
                    revealBehavior: s.revealBehavior || 'prompt',
                    // 2026-07-25 修复：锁定技可主动亮将标记（如马术）
                    //   客户端 _buildSkillsHtml 依赖此字段判断是否显示"亮将"按钮
                    //   buildServerHeroes 已包含此字段，但 serializeState 遗漏导致联机模式下丢失
                    manualReveal: s.manualReveal || false
                };
            }),
            isDead: this.isDead,
            faceUp: this.faceUp,
            flipped: this.flipped,
            chained: this.chained,
            role: this.role,
            team: this.team
        };
    }
}