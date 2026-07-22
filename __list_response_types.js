// 提取 onResponseRequired 中所有的 responseType 判断
const fs = require('fs');
const content = fs.readFileSync('js/network/NetworkGameMixin.js', 'utf8');
const start = content.indexOf('onResponseRequired');
const end = content.indexOf('\n    onDiscardRequired', start);
const fn = content.substring(start, end);

// 提取所有 case 'xxx':
const cases = [...fn.matchAll(/case\s+['"]([a-z_]+)['"]/g)].map(m => m[1]);
console.log('=== onResponseRequired case list ===');
console.log(cases);
console.log('=== responseType matches ===');
const matches = [...fn.matchAll(/responseType\s*===?\s*['"]([a-z_]+)['"]/g)].map(m => m[1]);
console.log(matches);
