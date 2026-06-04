// 技能注册中心 - 支持运行时注册新技能和处理器

class SkillRegistry {
    constructor() {
        this.skills = new Map();
        this.skillClasses = new Map();
        this.hookManager = null;
        this.game = null;
        this._handlerClasses = new Map();
    }

    setHookManager(hookManager) {
        this.hookManager = hookManager;
    }

    setGame(game) {
        this.game = game;
    }

    registerSkill(skillMeta, skillClass = null) {
        if (!skillMeta || !skillMeta.id) {
            throw new Error('Invalid skill metadata: missing id');
        }

        this.skills.set(skillMeta.id, {
            ...skillMeta,
            skillClass: skillClass
        });

        if (skillClass) {
            this.skillClasses.set(skillMeta.id, skillClass);
        }

        return true;
    }

    registerSkillClass(skillId, skillClass) {
        const meta = this.skills.get(skillId);
        if (meta) {
            meta.skillClass = skillClass;
            this.skillClasses.set(skillId, skillClass);
        }
    }

    registerHandlerClass(skillId, handlerClass) {
        this._handlerClasses.set(skillId, handlerClass);
    }

    getHandlerClass(skillId) {
        return this._handlerClasses.get(skillId) || null;
    }

    hasHandlerClass(skillId) {
        return this._handlerClasses.has(skillId);
    }

    getAllHandlerClassIds() {
        return Array.from(this._handlerClasses.keys());
    }

    // I-6 修复：返回所有 [skillId, HandlerClass] 列表，让 SkillManager 作为单数据源驱动
    getAllHandlerClasses() {
        return Array.from(this._handlerClasses.entries());
    }

    getSkillMeta(skillId) {
        return this.skills.get(skillId);
    }

    getSkillClass(skillId) {
        return this.skillClasses.get(skillId);
    }

    hasSkill(skillId) {
        return this.skills.has(skillId);
    }

    getAllSkillIds() {
        return Array.from(this.skills.keys());
    }

    createSkill(skillId, player) {
        const meta = this.skills.get(skillId);
        const SkillClass = this.skillClasses.get(skillId);

        if (!meta) {
            console.warn(`Skill metadata not found: ${skillId}`);
            return null;
        }

        if (SkillClass) {
            return new SkillClass(meta, player);
        }

        const type = meta.type || SKILL_TYPES.PASSIVE;
        let SkillTypeClass = Skill;

        switch (type) {
            case SKILL_TYPES.ACTIVE:
                SkillTypeClass = ActiveSkill;
                break;
            case SKILL_TYPES.LOCKED:
                SkillTypeClass = LockedSkill;
                break;
            case SKILL_TYPES.LIMITED:
                SkillTypeClass = LimitedSkill;
                break;
            case SKILL_TYPES.LORD:
                SkillTypeClass = LordSkill;
                break;
            default:
                SkillTypeClass = PassiveSkill;
        }

        return new SkillTypeClass(meta, player);
    }

    createSkillHandler(skillId, player, game) {
        const HandlerClass = this._handlerClasses.get(skillId);

        if (HandlerClass) {
            const meta = this.skills.get(skillId) || { id: skillId, name: skillId };
            return new HandlerClass(meta, player, game);
        }

        if (!this.game) {
            console.warn(`No handler class found for skill: ${skillId}`);
            return null;
        }

        return this._createLegacyHandler(skillId, player, game);
    }

    _createLegacyHandler(skillId, player, game) {
        const meta = this.skills.get(skillId);

        if (!meta) {
            return null;
        }

        const handler = {
            skillId: skillId,
            skillName: meta.name || skillId,
            player: player,
            game: game,
            state: {},
            enabled: true,

            getSkillId() {
                return this.skillId;
            },

            getSkillName() {
                return this.skillName;
            },

            canUse() {
                return this.enabled;
            },

            enable() {
                this.enabled = true;
            },

            disable() {
                this.enabled = false;
            },

            async trigger(context = {}) {
                return { triggered: false, reason: 'notImplemented' };
            },

            getState(key) {
                return this.state[key];
            },

            setState(key, value) {
                this.state[key] = value;
            },

            clearState() {
                this.state = {};
            }
        };

        return handler;
    }

    registerAllFromDatabase() {
        if (typeof SKILL_DATABASE === 'undefined') {
            console.warn('SKILL_DATABASE not found');
            return;
        }

        for (const [skillId, skillMeta] of Object.entries(SKILL_DATABASE)) {
            this.registerSkill(skillMeta);
        }
    }

    registerAllHandlerClasses() {
        const handlerModules = [
            { skillId: 'fankui', classRef: FankuiHandler },
            { skillId: 'ganglie', classRef: GanglieHandler },
            { skillId: 'yiji', classRef: YijiHandler },
            { skillId: 'leiji', classRef: LeijiHandler },
            { skillId: 'guidao', classRef: GuidaoHandler },
            { skillId: 'huangtian', classRef: HuangtianHandler },
            { skillId: 'jiushi', classRef: JiushiHandler },
            { skillId: 'niepan', classRef: NiepanHandler },
            { skillId: 'rende', classRef: RendeHandler },
            { skillId: 'zhiheng', classRef: ZhihengHandler },
            { skillId: 'fanjian', classRef: FanjianHandler },
            { skillId: 'tuxi', classRef: TuxiHandler },
            { skillId: 'jieyin', classRef: JieyinHandler },
            { skillId: 'xunlei', classRef: XunleiHandler },
            { skillId: 'fuji', classRef: FujiHandler },
            { skillId: 'luanwu', classRef: LuanwuHandler },
            { skillId: 'paoxiao', classRef: PaoxiaoHandler },
            { skillId: 'kongcheng', classRef: KongchengHandler },
            { skillId: 'wushuang', classRef: WushuangHandler },
            { skillId: 'mashu', classRef: MashuHandler },
            { skillId: 'tieji', classRef: TiejiHandler },
            { skillId: 'luoyi', classRef: LuoyiHandler },
            { skillId: 'tianshu', classRef: TianshuHandler },
            { skillId: 'buqu', classRef: BuquHandler },
            { skillId: 'weimu', classRef: WeimuHandler },
            { skillId: 'wansha', classRef: WanshaHandler },
            { skillId: 'lijian', classRef: LijianHandler },
            { skillId: 'yingzi', classRef: YingziHandler },
            { skillId: 'jijiang', classRef: JijiangHandler },
            { skillId: 'wusheng', classRef: WushengHandler },
            { skillId: 'longdan', classRef: LongdanHandler },
            { skillId: 'jianxiong', classRef: JianxiongHandler },
            { skillId: 'hujia', classRef: HujiaHandler },
            { skillId: 'guicai', classRef: GuicaiHandler },
            { skillId: 'tiandu', classRef: TianduHandler },
            { skillId: 'duanchang', classRef: DuanchangHandler },
            { skillId: 'fangzhu', classRef: FangzhuHandler },
            { skillId: 'songwei', classRef: SongweiHandler },
            { skillId: 'luoying', classRef: LuoyingHandler },
            { skillId: 'tianyi', classRef: TianyiHandler },
            { skillId: 'xiaoji', classRef: XiaojiHandler },
            { skillId: 'jingce', classRef: JingceHandler },
            { skillId: 'dingpin', classRef: DingpinHandler },
            { skillId: 'faen', classRef: FaenHandler },
            { skillId: 'lianhuan', classRef: LianhuanHandler },
            { skillId: 'mengjin', classRef: MengjinHandler },
            { skillId: 'juece', classRef: JueceHandler },
            { skillId: 'mieji', classRef: MiejiHandler },
            { skillId: 'fencheng', classRef: FenchengHandler }
        ];

        for (const { skillId, classRef } of handlerModules) {
            if (classRef) {
                this.registerHandlerClass(skillId, classRef);
            }
        }
    }

    unregisterSkill(skillId) {
        const meta = this.skills.get(skillId);
        if (meta && this.hookManager && meta.skillClass) {
            const skill = { skillId };
            this.hookManager.unregister(skillId, skillId);
        }

        this.skills.delete(skillId);
        this.skillClasses.delete(skillId);
        this._handlerClasses.delete(skillId);
    }

    getSkillsByTrigger(trigger) {
        const result = [];

        for (const [skillId, meta] of this.skills) {
            if (meta.trigger === trigger) {
                result.push(meta);
            }
        }

        return result;
    }

    getSkillsByHero(heroId) {
        const result = [];

        for (const [skillId, meta] of this.skills) {
            if (meta.heroId === heroId) {
                result.push(meta);
            }
        }

        return result;
    }

    getSkillsByType(type) {
        const result = [];

        for (const [skillId, meta] of this.skills) {
            if (meta.type === type) {
                result.push(meta);
            }
        }

        return result;
    }

    serialize() {
        const data = {};

        for (const [skillId, meta] of this.skills) {
            data[skillId] = {
                ...meta
            };
            if (data[skillId].skillClass) {
                data[skillId].skillClass = data[skillId].skillClass.name;
            }
        }

        return data;
    }
}

const skillRegistry = new SkillRegistry();

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { SkillRegistry, skillRegistry };
}
