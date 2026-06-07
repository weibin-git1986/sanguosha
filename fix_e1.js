// E1: CardEffectHandler - table-driven binding
// Replace 22 hand-bound .handlers.set(...) calls with a single iteration over a static table
const fs = require('fs');
const filePath = 'e:\\WB\\CODE\\kimi_sanguosha\\js\\managers\\CardEffectHandler.js';
let content = fs.readFileSync(filePath, 'utf8');

const before = content.length;

const oldBlock = `    initDefaultHandlers() {
        this.handlers.set('sha', this._handleShaVariant.bind(this));
        this.handlers.set('shan', this.handleShan.bind(this));
        this.handlers.set('tao', this.handleTao.bind(this));
        this.handlers.set('jiu', this.handleJiu.bind(this));
        // 注：火杀/雷杀/冰杀变体也走 _handleShaVariant（行为一致，card.name 区分显示）
        this.handlers.set('huosha', this._handleShaVariant.bind(this));
        this.handlers.set('leisha', this._handleShaVariant.bind(this));
        this.handlers.set('bing_sha', this._handleShaVariant.bind(this));
        this.handlers.set('wuzhong', this.handleWuzhong.bind(this));
        this.handlers.set('guohe', this.handleGuohe.bind(this));
        this.handlers.set('shunshou', this.handleShunshou.bind(this));
        this.handlers.set('juedou', this.handleJuedou.bind(this));
        this.handlers.set('nanman', this.handleNanman.bind(this));
        this.handlers.set('wanjian', this.handleWanjian.bind(this));
        this.handlers.set('taoyuan', this.handleTaoyuan.bind(this));
        this.handlers.set('wuxie', this.handleWuxie.bind(this));
        this.handlers.set('lebusishu', this.handleLebusishu.bind(this));
        this.handlers.set('bingliang', this.handleBingliang.bind(this));
        this.handlers.set('shandian', this.handleShandian.bind(this));
        this.handlers.set('huogong', this.handleHuogong.bind(this));
        this.handlers.set('tiesuo', this.handleTiesuo.bind(this));
        this.handlers.set('wugu', this.handleWugu.bind(this));
        this.handlers.set('jiedao', this.handleJiedao.bind(this));
    }`;

const newBlock = `    initDefaultHandlers() {
        // 表驱动注册：cardKey -> 本类方法名
        // - 'sha' 等基础变体通过共享 _handleShaVariant 处理（card.name 区分显示）
        // - 'jiedao' 签名特殊（card, player, targetA, targetB），由 executeCard 单独分发
        const HANDLER_TABLE = [
            ['sha',       '_handleShaVariant'],
            ['huosha',    '_handleShaVariant'],
            ['leisha',    '_handleShaVariant'],
            ['bing_sha',  '_handleShaVariant'],
            ['shan',      'handleShan'],
            ['tao',       'handleTao'],
            ['jiu',       'handleJiu'],
            ['wuzhong',   'handleWuzhong'],
            ['guohe',     'handleGuohe'],
            ['shunshou',  'handleShunshou'],
            ['juedou',    'handleJuedou'],
            ['nanman',    'handleNanman'],
            ['wanjian',   'handleWanjian'],
            ['taoyuan',   'handleTaoyuan'],
            ['wuxie',     'handleWuxie'],
            ['lebusishu', 'handleLebusishu'],
            ['bingliang', 'handleBingliang'],
            ['shandian',  'handleShandian'],
            ['huogong',   'handleHuogong'],
            ['tiesuo',    'handleTiesuo'],
            ['wugu',      'handleWugu'],
            ['jiedao',    'handleJiedao']
        ];
        for (const [cardKey, methodName] of HANDLER_TABLE) {
            this.handlers.set(cardKey, this[methodName].bind(this));
        }
    }`;

if (!content.includes(oldBlock)) {
    console.error('OLD block not found verbatim - aborting');
    process.exit(1);
}

content = content.replace(oldBlock, newBlock);
console.log('E1: cardEffectHandler.js bytes', before, '->', content.length);
fs.writeFileSync(filePath, content);
console.log('E1 written');
