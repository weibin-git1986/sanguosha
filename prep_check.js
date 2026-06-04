const fs = require('fs');
const content = fs.readFileSync('e:\\WB\\CODE\\kimi_sanguosha\\js\\core\\Game.js', 'utf-8');
const stubbed = content
  .replace(/typeof\s+module\s*!==\s*'undefined'/g, 'false')
  .replace(/typeof\s+module\s*!==\s*"undefined"/g, 'false');
fs.writeFileSync('e:\\WB\\CODE\\kimi_sanguosha\\js\\core\\Game_check.js', stubbed);
