// E1: CardEffectHandler - table-driven binding (re-read file to get exact bytes)
const fs = require('fs');
const filePath = 'e:\\WB\\CODE\\kimi_sanguosha\\js\\managers\\CardEffectHandler.js';
let content = fs.readFileSync(filePath, 'utf8');
const before = content.length;

// Find the initDefaultHandlers block
const startMarker = 'initDefaultHandlers() {';
const startIdx = content.indexOf(startMarker);
if (startIdx === -1) {
    console.error('startMarker not found');
    process.exit(1);
}

// Find the matching closing brace by counting depth from the { after the method name
let i = content.indexOf('{', startIdx);
let depth = 1;
i++;
while (i < content.length && depth > 0) {
    if (content[i] === '{') depth++;
    else if (content[i] === '}') depth--;
    i++;
}
// i is now just after the closing }
const blockEnd = i;

const oldBlock = content.substring(startIdx, blockEnd);
console.log('Old block length:', oldBlock.length);
console.log('Old block first 80 chars:', JSON.stringify(oldBlock.substring(0, 80)));
console.log('Old block last 80 chars:', JSON.stringify(oldBlock.substring(oldBlock.length - 80)));

// Replace with the new table-driven version (preserve the leading whitespace)
const indent = '    ';
const newBlock = `initDefaultHandlers() {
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

// Replace the substring from 'initDefaultHandlers()' through the closing '    }'
// Find the '    initDefaultHandlers() {' and replace through the '    }' closing it
const fullStart = content.lastIndexOf('    initDefaultHandlers()', startIdx);
console.log('fullStart:', fullStart);
const newContent = content.substring(0, fullStart) + indent + newBlock + content.substring(blockEnd);

console.log('E1: cardEffectHandler.js bytes', before, '->', newContent.length);
fs.writeFileSync(filePath, newContent);
console.log('E1 written');

// Verify
const verify = fs.readFileSync(filePath, 'utf8');
console.log('Verify - handlers count:', (verify.match(/this\.handlers\.set/g) || []).length);
console.log('Verify - HANDLER_TABLE present:', verify.includes('HANDLER_TABLE'));
