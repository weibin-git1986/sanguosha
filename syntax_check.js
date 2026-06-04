const fs = require('fs');
const files = [
  'e:\\WB\\CODE\\kimi_sanguosha\\js\\core\\GameResponseDialog.js',
  'e:\\WB\\CODE\\kimi_sanguosha\\js\\core\\GameUI.js',
  'e:\\WB\\CODE\\kimi_sanguosha\\js\\core\\Game.js'
];
for (const f of files) {
  const content = fs.readFileSync(f, 'utf-8');
  // Replace browser-only globals with stubs for syntax check
  const stubbed = content
    .replace(/typeof\s+module\s*!==\s*'undefined'/g, 'false')
    .replace(/typeof\s+module\s*!==\s*"undefined"/g, 'false');
  try {
    new Function(stubbed);
    console.log('OK:', f);
  } catch (e) {
    console.log('FAIL:', f, '-', e.message);
  }
}
