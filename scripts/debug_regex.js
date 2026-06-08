const fs=require('fs');
const c=fs.readFileSync('js/managers/SkillAnimationManager.js','utf8').replace(/\r\n/g,'\n');
const regex = /state: 'idle'  \/\/ 动画状态（硬编码，原 this\.states\.IDLE）,\n/;
console.log('match:', c.match(regex));
