// 锦囊系统顶层路由 — 13 种锦囊的集中入口
// 第 32 批 P33b1（2026-06-15）：从 GameEngine 抽取
//
// 子系统结构：
//   - ImmediateTrickSystem — 立刻型（无中生有/过河拆桥/顺手牵羊/决斗/火攻/铁索连环/五谷/借刀）
//   - AOETrickSystem       — AOE（南蛮入侵/万箭齐发/桃园结义）
//   - DelayTrickSystem     — 延时（乐不思蜀/兵粮寸断/闪电）
//
// 设计原则：
//   - 顶层路由：executeCardEffect(cardKey) 统一分发给 3 个子系统
//   - 保持 GameEngine.executeXxx 顶层薄委托（旧调用方+测试 mock 不变）
//   - 跨系统调用：immediateTrickSystem.executeWuzhong 等
//   - GameEngine.trickSystem 引用顶层

export class TrickSystem {
    constructor(engine) {
        this.engine = engine;
        // 延迟加载避免循环依赖
        this._immediate = null;
        this._aoe = null;
        this._delay = null;
    }

    get immediateTrickSystem() {
        if (!this._immediate) {
            // 动态 import 会引发异步问题，改用同步 require 模式
            const { ImmediateTrickSystem } = require('./ImmediateTrickSystem.js');
            this._immediate = new ImmediateTrickSystem(this.engine);
        }
        return this._immediate;
    }

    get aoeTrickSystem() {
        if (!this._aoe) {
            const { AOETrickSystem } = require('./AOETrickSystem.js');
            this._aoe = new AOETrickSystem(this.engine);
        }
        return this._aoe;
    }

    get delayTrickSystem() {
        if (!this._delay) {
            const { DelayTrickSystem } = require('./DelayTrickSystem.js');
            this._delay = new DelayTrickSystem(this.engine);
        }
        return this._delay;
    }

    /**
     * 顶层锦囊路由：executeCardEffect(cardKey, ...)
     * 调用方：GameEngine.useCard
     * @param {string} cardKey 锦囊 key
     */
    async executeCardEffect(cardKey, ...args) {
        const e = this.engine;
        switch (cardKey) {
            // 立刻型
            case 'wuzhong':
                return await this.immediateTrickSystem.executeWuzhong(...args);
            case 'guohe':
                return await this.immediateTrickSystem.executeGuohe(...args);
            case 'shunshou':
                return await this.immediateTrickSystem.executeShunshou(...args);
            case 'juedou':
                return await this.immediateTrickSystem.executeJuedou(...args);
            case 'huogong':
                return await this.immediateTrickSystem.executeHuogong(...args);
            case 'tiesuo':
                return await this.immediateTrickSystem.executeTiesuo(...args);
            case 'wugu':
                return await this.immediateTrickSystem.executeWugu(...args);
            case 'jiedao':
                return await this.immediateTrickSystem.executeJiedao(...args);

            // AOE
            case 'nanman':
                return await this.aoeTrickSystem.executeAOE(args[0], args[1], { requireSha: true, damageType: 'normal', cardKey: 'nanman' });
            case 'wanjian':
                return await this.aoeTrickSystem.executeAOE(args[0], args[1], { requireShan: true, damageType: 'normal', cardKey: 'wanjian' });
            case 'taoyuan':
                return await this.aoeTrickSystem.executeTaoyuan(...args);

            // 延时
            case 'lebusishu':
                return await this.delayTrickSystem.executeLebusishu(...args);
            case 'bingliang':
                return await this.delayTrickSystem.executeBingliang(...args);
            case 'shandian':
                return await this.delayTrickSystem.executeShandian(...args);

            default:
                return { success: false, error: `未知锦囊: ${cardKey}` };
        }
    }

    // ===== 顶层薄委托方法（保持 GameEngine.executeXxx 兼容性）=====
    async executeWuzhong(player) { return this.immediateTrickSystem.executeWuzhong(player); }
    async executeGuohe(player, target, card) { return this.immediateTrickSystem.executeGuohe(player, target, card); }
    async executeShunshou(player, target, card) { return this.immediateTrickSystem.executeShunshou(player, target, card); }
    async executeJuedou(initiator, target, card) { return this.immediateTrickSystem.executeJuedou(initiator, target, card); }
    async executeHuogong(player, target, card) { return this.immediateTrickSystem.executeHuogong(player, target, card); }
    async executeTiesuo(player, targets, card) { return this.immediateTrickSystem.executeTiesuo(player, targets, card); }
    async executeWugu() { return this.immediateTrickSystem.executeWugu(); }
    async executeJiedao(player, targetA, targetB, card) { return this.immediateTrickSystem.executeJiedao(player, targetA, targetB, card); }

    async executeAOE(player, card, options) { return this.aoeTrickSystem.executeAOE(player, card, options); }
    async executeTaoyuan(player) { return this.aoeTrickSystem.executeTaoyuan(player); }

    async executeLebusishu(player, target, card) { return this.delayTrickSystem.executeLebusishu(player, target, card); }
    async executeBingliang(player, target, card) { return this.delayTrickSystem.executeBingliang(player, target, card); }
    async executeShandian(player, target, card) { return this.delayTrickSystem.executeShandian(player, target, card); }
}
